-- Run this in Supabase SQL Editor (https://supabase.com/dashboard -> SQL Editor)

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE,
    phone TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT DEFAULT 'student',
    gender TEXT DEFAULT 'other',
    college_id TEXT,
    id_verified INTEGER DEFAULT 0,
    rating REAL DEFAULT 4.8,
    total_rides INTEGER DEFAULT 0,
    wallet_balance INTEGER DEFAULT 250,
    saved_home TEXT DEFAULT 'Hostel Block A',
    saved_campus TEXT DEFAULT 'Woxsen University Main Gate',
    trusted_contact TEXT DEFAULT '+91 98765 00000',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rides (
    id SERIAL PRIMARY KEY,
    driver_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    from_loc TEXT NOT NULL,
    to_loc TEXT NOT NULL,
    ride_date TEXT NOT NULL,
    ride_time TEXT NOT NULL,
    seats_total INTEGER NOT NULL,
    seats_avail INTEGER NOT NULL,
    fare INTEGER NOT NULL,
    women_only INTEGER DEFAULT 0,
    vehicle_info TEXT DEFAULT 'Swift Dzire · TS 09 EF 4821',
    driver_phone TEXT DEFAULT '+91 98765 43210',
    driver_lat REAL DEFAULT 17.4401,
    driver_lng REAL DEFAULT 78.3489,
    location_requested INTEGER DEFAULT 0,
    tracking_active INTEGER DEFAULT 0,
    status TEXT DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bookings (
    id SERIAL PRIMARY KEY,
    ride_id INTEGER NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
    rider_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seats INTEGER DEFAULT 1,
    status TEXT DEFAULT 'confirmed',
    rating_given INTEGER,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reports (
    id SERIAL PRIMARY KEY,
    reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reported_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    status TEXT DEFAULT 'open',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Seed Woxsen University Demo Users (password123 / admin123 SHA-256 hashes)
INSERT INTO users (name, email, phone, password_hash, role, gender, college_id, id_verified, rating, total_rides, wallet_balance, saved_home, saved_campus, trusted_contact)
VALUES
('Rahul Sharma', 'rahul@woxsen.edu.in', '9876543210', 'ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f', 'student', 'male', 'WXU2024001', 1, 4.8, 24, 420, 'Hostel Block B', 'Woxsen Campus', '+91 98220 11223'),
('Ananya Reddy', 'ananya@woxsen.edu.in', '9876543211', 'ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f', 'student', 'female', 'WXU2024042', 1, 4.7, 19, 350, 'Jubilee Hills', 'Woxsen Campus', '+91 98111 44556'),
('Dr. Priya Nair', 'priya@woxsen.edu.in', '9876543212', 'ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f', 'faculty', 'female', 'WXF2021008', 1, 4.9, 52, 800, 'Banjara Hills', 'Woxsen Campus', '+91 99000 77889'),
('Kiran Kumar', 'kiran@woxsen.edu.in', '9876543213', 'ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f', 'student', 'male', 'WXU2024099', 0, 4.6, 5, 150, 'Gachibowli', 'Woxsen Campus', '+91 98440 22334'),
('Woxsen Admin', 'admin@woxsen.edu.in', '9000000000', '240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9', 'admin', 'other', 'WXADMIN01', 1, 5.0, 0, 0, 'Admin Block', 'Woxsen Campus', '+91 90000 00000')
ON CONFLICT DO NOTHING;

INSERT INTO rides (driver_id, from_loc, to_loc, ride_date, ride_time, seats_total, seats_avail, fare, women_only, vehicle_info, driver_phone)
VALUES
(1, 'Hostel / Main Gate', 'Woxsen Campus', 'Today', '8:20 AM', 3, 2, 45, 0, 'Honda City · TS 09 EX 1024', '+91 98765 43210'),
(2, 'Jubilee Hills', 'Woxsen Campus', 'Today', '8:35 AM', 3, 1, 65, 1, 'Hyundai i20 · TS 08 GH 7742', '+91 98765 43211'),
(3, 'Banjara Hills', 'Woxsen Campus', 'Today', '8:45 AM', 4, 3, 60, 1, 'Tata Nexon EV · TS 09 EV 3310', '+91 98765 43212'),
(4, 'Gachibowli', 'Woxsen Campus', 'Tomorrow', '8:30 AM', 3, 3, 55, 0, 'Maruti Baleno · TS 07 JK 9012', '+91 98765 43213');
