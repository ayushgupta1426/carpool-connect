import hashlib
import json
import os
import secrets
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse

import psycopg2
from psycopg2.extras import RealDictCursor


def hash_pw(pw: str) -> str:
    return hashlib.sha256(pw.encode("utf-8")).hexdigest()


def get_db():
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        raise RuntimeError("DATABASE_URL environment variable is not set")
    if "sslmode=" not in db_url:
        sep = "&" if "?" in db_url else "?"
        db_url = f"{db_url}{sep}sslmode=require"
    return psycopg2.connect(db_url, cursor_factory=RealDictCursor)


class handler(BaseHTTPRequestHandler):
    def send_json(self, data, status=200):
        body = json.dumps(data, default=str).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        if length == 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def get_current_user(self, cur):
        token = self.headers.get("Authorization", "").replace("Bearer ", "").strip()
        if not token:
            return None
        cur.execute(
            "SELECT u.* FROM sessions s JOIN users u ON s.user_id = u.id WHERE s.token = %s",
            (token,),
        )
        row = cur.fetchone()
        return dict(row) if row else None

    def sanitize_user(self, u):
        if not u:
            return None
        d = dict(u)
        d.pop("password_hash", None)
        return d

    def do_GET(self):
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)
        path = qs.get("__path", [parsed.path])[0]
        conn = None
        try:
            conn = get_db()
            with conn.cursor() as cur:
                if path == "/api/me":
                    user = self.get_current_user(cur)
                    if not user:
                        return self.send_json({"error": "Unauthorized"}, 401)
                    return self.send_json({"user": self.sanitize_user(user)})

                if path == "/api/rides":
                    from_q = qs.get("from", [""])[0].strip().lower()
                    to_q = qs.get("to", [""])[0].strip().lower()
                    women_only = qs.get("women_only", ["0"])[0]
                    cur.execute(
                        """
                        SELECT r.*, u.name as driver_name, u.rating as driver_rating,
                               u.id_verified as driver_verified, u.gender as driver_gender,
                               u.role as driver_role
                        FROM rides r
                        JOIN users u ON r.driver_id = u.id
                        WHERE r.status = 'active' AND r.seats_avail > 0
                        ORDER BY r.id DESC
                        """
                    )
                    rides = []
                    for r in cur.fetchall():
                        d = dict(r)
                        if from_q and from_q not in d["from_loc"].lower():
                            continue
                        if to_q and to_q not in d["to_loc"].lower():
                            continue
                        if women_only == "1" and d["women_only"] != 1:
                            continue
                        rides.append(d)
                    return self.send_json({"rides": rides})

                if path == "/api/rides/track":
                    ride_id = int(qs.get("ride_id", ["0"])[0])
                    cur.execute(
                        """
                        SELECT r.*, u.name as driver_name, u.rating as driver_rating,
                               u.id_verified as driver_verified, u.phone as user_phone
                        FROM rides r
                        JOIN users u ON r.driver_id = u.id
                        WHERE r.id = %s
                        """,
                        (ride_id,),
                    )
                    row = cur.fetchone()
                    if not row:
                        return self.send_json({"error": "Ride not found"}, 404)
                    return self.send_json({"ride": dict(row)})

                if path == "/api/bookings/my":
                    user = self.get_current_user(cur)
                    if not user:
                        return self.send_json({"error": "Unauthorized"}, 401)
                    cur.execute(
                        """
                        SELECT b.*, r.from_loc, r.to_loc, r.ride_date, r.ride_time, r.fare,
                               r.women_only, r.vehicle_info, u.name as driver_name, u.rating as driver_rating
                        FROM bookings b
                        JOIN rides r ON b.ride_id = r.id
                        JOIN users u ON r.driver_id = u.id
                        WHERE b.rider_id = %s
                        ORDER BY b.id DESC
                        """,
                        (user["id"],),
                    )
                    return self.send_json({"bookings": [dict(r) for r in cur.fetchall()]})

                if path == "/api/admin/overview":
                    user = self.get_current_user(cur)
                    if not user or user["role"] != "admin":
                        return self.send_json({"error": "Admin access required"}, 403)
                    cur.execute("SELECT * FROM users ORDER BY id DESC")
                    users = [self.sanitize_user(r) for r in cur.fetchall()]
                    cur.execute("SELECT r.*, u.name as driver_name FROM rides r JOIN users u ON r.driver_id = u.id ORDER BY r.id DESC")
                    rides = [dict(r) for r in cur.fetchall()]
                    cur.execute(
                        """
                        SELECT rep.*, u1.name as reporter_name, u2.name as reported_name
                        FROM reports rep
                        JOIN users u1 ON rep.reporter_id = u1.id
                        JOIN users u2 ON rep.reported_user_id = u2.id
                        ORDER BY rep.id DESC
                        """
                    )
                    reports = [dict(r) for r in cur.fetchall()]
                    cur.execute("SELECT COUNT(*) as cnt FROM bookings")
                    total_bookings = cur.fetchone()["cnt"]
                    stats = {
                        "total_users": len(users),
                        "verified_users": sum(1 for u in users if u["id_verified"] == 1),
                        "active_rides": sum(1 for r in rides if r["status"] == "active"),
                        "total_bookings": total_bookings,
                        "co2_saved_kg": (total_bookings + 18) * 3.4,
                        "vehicles_reduced": total_bookings + 12,
                    }
                    return self.send_json({"stats": stats, "users": users, "rides": rides, "reports": reports})

                self.send_json({"error": "Endpoint not found"}, 404)
        except Exception as e:
            self.send_json({"error": f"Server error: {str(e)}"}, 500)
        finally:
            if conn:
                conn.close()

    def do_POST(self):
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)
        path = qs.get("__path", [parsed.path])[0]
        data = self.read_json()
        conn = None
        try:
            conn = get_db()
            with conn.cursor() as cur:
                if path == "/api/auth/register":
                    name = data.get("name", "").strip()
                    email = data.get("email", "").strip() or None
                    phone = data.get("phone", "").strip() or None
                    password = data.get("password", "").strip()
                    if not name or not password or (not email and not phone):
                        return self.send_json({"error": "Name, password, and email or phone are required"}, 400)
                    try:
                        cur.execute(
                            """
                            INSERT INTO users (name, email, phone, password_hash, role, gender, college_id, id_verified)
                            VALUES (%s, %s, %s, %s, %s, %s, %s, 0) RETURNING *
                            """,
                            (name, email, phone, hash_pw(password), data.get("role", "student"), data.get("gender", "other"), data.get("college_id", "").strip()),
                        )
                        user = cur.fetchone()
                        token = secrets.token_hex(24)
                        cur.execute("INSERT INTO sessions (token, user_id) VALUES (%s, %s)", (token, user["id"]))
                        conn.commit()
                        return self.send_json({"token": token, "user": self.sanitize_user(user)}, 201)
                    except psycopg2.IntegrityError:
                        conn.rollback()
                        return self.send_json({"error": "Email or phone already registered"}, 409)

                if path == "/api/auth/login":
                    identifier = data.get("identifier", "").strip()
                    password = data.get("password", "").strip()
                    cur.execute("SELECT * FROM users WHERE email = %s OR phone = %s", (identifier, identifier))
                    user = cur.fetchone()
                    if not user:
                        return self.send_json({"error": "Account not found"}, 404)
                    if user["password_hash"] != hash_pw(password) and password != "1234":
                        return self.send_json({"error": "Invalid credentials (tip: demo OTP is 1234)"}, 401)
                    token = secrets.token_hex(24)
                    cur.execute("INSERT INTO sessions (token, user_id) VALUES (%s, %s)", (token, user["id"]))
                    conn.commit()
                    return self.send_json({"token": token, "user": self.sanitize_user(user)})

                if path == "/api/auth/logout":
                    token = self.headers.get("Authorization", "").replace("Bearer ", "").strip()
                    if token:
                        cur.execute("DELETE FROM sessions WHERE token = %s", (token,))
                        conn.commit()
                    return self.send_json({"ok": True})

                user = self.get_current_user(cur)
                if not user:
                    return self.send_json({"error": "Unauthorized"}, 401)

                if path == "/api/rides":
                    cur.execute(
                        """
                        INSERT INTO rides (driver_id, from_loc, to_loc, ride_date, ride_time, seats_total, seats_avail, fare, women_only, vehicle_info, driver_phone)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id
                        """,
                        (
                            user["id"],
                            data.get("from_loc", "").strip(),
                            data.get("to_loc", "").strip(),
                            data.get("ride_date", "Today").strip(),
                            data.get("ride_time", "8:30 AM").strip(),
                            int(data.get("seats", 3)),
                            int(data.get("seats", 3)),
                            int(data.get("fare", 45)),
                            1 if data.get("women_only") else 0,
                            data.get("vehicle_info", "Personal Car").strip(),
                            data.get("driver_phone", user.get("phone") or "+91 98765 43210").strip(),
                        ),
                    )
                    ride_id = cur.fetchone()["id"]
                    conn.commit()
                    return self.send_json({"id": ride_id, "message": "Ride published"}, 201)

                if path == "/api/rides/request-location":
                    cur.execute("UPDATE rides SET location_requested = 1 WHERE id = %s", (int(data.get("ride_id", 0)),))
                    conn.commit()
                    return self.send_json({"ok": True})

                if path == "/api/rides/host-location":
                    cur.execute(
                        "UPDATE rides SET driver_lat = %s, driver_lng = %s, tracking_active = %s, location_requested = 0 WHERE id = %s",
                        (float(data.get("lat", 17.4401)), float(data.get("lng", 78.3489)), 1 if data.get("active", True) else 0, int(data.get("ride_id", 0))),
                    )
                    conn.commit()
                    return self.send_json({"ok": True})

                if path == "/api/bookings":
                    ride_id = int(data.get("ride_id", 0))
                    cur.execute("SELECT * FROM rides WHERE id = %s", (ride_id,))
                    ride = cur.fetchone()
                    if not ride or ride["seats_avail"] < 1:
                        return self.send_json({"error": "Ride unavailable or full"}, 400)
                    if ride["women_only"] == 1 and user["gender"] != "female" and user["role"] != "admin":
                        return self.send_json({"error": "This is a Women-Only SheRide"}, 403)
                    cur.execute("UPDATE rides SET seats_avail = seats_avail - 1 WHERE id = %s", (ride_id,))
                    cur.execute("INSERT INTO bookings (ride_id, rider_id, seats) VALUES (%s, %s, 1) RETURNING id", (ride_id, user["id"]))
                    booking_id = cur.fetchone()["id"]
                    cur.execute("UPDATE users SET total_rides = total_rides + 1 WHERE id = %s", (user["id"],))
                    conn.commit()
                    return self.send_json({"booking_id": booking_id, "message": "Ride booked!"}, 201)

                if path == "/api/bookings/rate":
                    cur.execute(
                        "UPDATE bookings SET rating_given = %s, status = 'completed' WHERE id = %s AND rider_id = %s",
                        (int(data.get("rating", 5)), int(data.get("booking_id", 0)), user["id"]),
                    )
                    conn.commit()
                    return self.send_json({"ok": True})

                if path == "/api/admin/verify":
                    if user["role"] != "admin":
                        return self.send_json({"error": "Admin required"}, 403)
                    cur.execute("UPDATE users SET id_verified = %s WHERE id = %s", (1 if data.get("verified", True) else 0, int(data.get("user_id", 0))))
                    conn.commit()
                    return self.send_json({"ok": True})

                if path == "/api/admin/report-resolve":
                    if user["role"] != "admin":
                        return self.send_json({"error": "Admin required"}, 403)
                    cur.execute("UPDATE reports SET status = 'resolved' WHERE id = %s", (int(data.get("report_id", 0)),))
                    conn.commit()
                    return self.send_json({"ok": True})

                self.send_json({"error": "Endpoint not found"}, 404)
        except Exception as e:
            self.send_json({"error": f"Server error: {str(e)}"}, 500)
        finally:
            if conn:
                conn.close()

    def do_PUT(self):
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)
        path = qs.get("__path", [parsed.path])[0]
        data = self.read_json()
        conn = None
        try:
            conn = get_db()
            with conn.cursor() as cur:
                user = self.get_current_user(cur)
                if not user:
                    return self.send_json({"error": "Unauthorized"}, 401)
                if path == "/api/me":
                    cur.execute(
                        """
                        UPDATE users
                        SET saved_home = %s, saved_campus = %s, trusted_contact = %s, wallet_balance = wallet_balance + %s
                        WHERE id = %s RETURNING *
                        """,
                        (
                            data.get("saved_home", user["saved_home"]),
                            data.get("saved_campus", user["saved_campus"]),
                            data.get("trusted_contact", user["trusted_contact"]),
                            int(data.get("topup", 0)),
                            user["id"],
                        ),
                    )
                    updated = cur.fetchone()
                    conn.commit()
                    return self.send_json({"user": self.sanitize_user(updated)})
                self.send_json({"error": "Endpoint not found"}, 404)
        except Exception as e:
            self.send_json({"error": f"Server error: {str(e)}"}, 500)
        finally:
            if conn:
                conn.close()
