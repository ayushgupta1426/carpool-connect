let currentUser = null;
let authMode = 'login';
let token = localStorage.getItem('cc_token') || '';

// --- 1. Interactive Premium Cursor ---
(function initCursor() {
  const dot = document.getElementById('cursorDot');
  const ring = document.getElementById('cursorRing');
  const glow = document.getElementById('cursorGlow');
  if (!dot || !ring || !glow) return;

  let mx = window.innerWidth / 2, my = window.innerHeight / 2;
  let rx = mx, ry = my;

  document.addEventListener('mousemove', (e) => {
    mx = e.clientX;
    my = e.clientY;
    dot.style.left = mx + 'px';
    dot.style.top = my + 'px';
    glow.style.left = mx + 'px';
    glow.style.top = my + 'px';
  });

  function animateRing() {
    rx += (mx - rx) * 0.22;
    ry += (my - ry) * 0.22;
    ring.style.left = rx + 'px';
    ring.style.top = ry + 'px';
    requestAnimationFrame(animateRing);
  }
  animateRing();

  document.addEventListener('mouseover', (e) => {
    if (e.target.closest('button, a, input, select, .interactive, .ride-card')) {
      ring.classList.add('hovering');
    } else {
      ring.classList.remove('hovering');
    }
  });
})();

// --- 2. 4-Theme Switcher ---
function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('cc_theme', theme);
  document.querySelectorAll('.theme-dot').forEach((d) => {
    d.classList.toggle('active', d.dataset.themeBtn === theme);
  });
}
setTheme(localStorage.getItem('cc_theme') || 'campus');

// --- 3. Toast & Modals ---
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3000);
}

function openAuthModal() {
  if (currentUser) {
    switchView('profile');
    return;
  }
  document.getElementById('authModal').classList.add('open');
}

function openOfferModal(womenOnly = false) {
  if (!currentUser) {
    showToast('Please sign in first to offer a ride');
    openAuthModal();
    return;
  }
  document.getElementById('offerWomenOnly').checked = womenOnly;
  document.getElementById('offerModal').classList.add('open');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

// --- 4. API Helper ---
async function api(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch(url, { ...options, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// --- 5. Auth (Email & Phone) ---
function setAuthMode(mode) {
  authMode = mode;
  document.getElementById('tabLogin').classList.toggle('active', mode === 'login');
  document.getElementById('tabRegister').classList.toggle('active', mode === 'register');
  document.getElementById('registerFields').style.display = mode === 'register' ? 'block' : 'none';
  document.getElementById('identifierLabel').textContent = mode === 'register' ? 'Email Address' : 'Email or Phone Number';
  document.getElementById('authSubmitBtn').textContent = mode === 'register' ? 'Create Account' : 'Sign In';
  document.getElementById('authError').textContent = '';
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const errEl = document.getElementById('authError');
  errEl.textContent = '';
  const identifier = document.getElementById('authIdentifier').value.trim();
  const password = document.getElementById('authPassword').value.trim();

  try {
    let res;
    if (authMode === 'login') {
      res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
    } else {
      res = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('authName').value.trim(),
          email: identifier.includes('@') ? identifier : '',
          phone: document.getElementById('authRegPhone').value.trim(),
          password,
          role: document.getElementById('authRole').value,
          gender: document.getElementById('authGender').value,
          college_id: document.getElementById('authCollegeId').value.trim(),
        }),
      });
    }
    token = res.token;
    localStorage.setItem('cc_token', token);
    currentUser = res.user;
    updateAuthUI();
    closeModal('authModal');
    showToast(`Welcome, ${currentUser.name}!`);
    filterRides();
  } catch (err) {
    errEl.textContent = err.message;
  }
}

function quickLogin(identifier, password) {
  setAuthMode('login');
  document.getElementById('authIdentifier').value = identifier;
  document.getElementById('authPassword').value = password;
  handleAuthSubmit(new Event('submit'));
}

async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch (_) {}
  token = '';
  currentUser = null;
  localStorage.removeItem('cc_token');
  updateAuthUI();
  switchView('home');
  showToast('Signed out');
}

function updateAuthUI() {
  const btn = document.getElementById('authBtn');
  if (currentUser) {
    btn.textContent = currentUser.name.split(' ')[0] + ' · Profile';
  } else {
    btn.textContent = 'Sign In';
  }
}

// --- 6. Navigation ---
function switchView(viewName) {
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById('view-' + viewName).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === viewName);
  });

  if (viewName === 'home') filterRides();
  if (viewName === 'women') loadWomenRides();
  if (viewName === 'profile') loadProfile();
  if (viewName === 'admin') loadAdminData();
}

// --- 7. Rides & Booking ---
function renderRideCard(r) {
  const initials = r.driver_name.split(' ').map((n) => n[0]).join('').slice(0, 2);
  return `
    <div class="ride-card interactive">
      <div class="ride-top">
        <div class="driver-info">
          <div class="avatar">${initials}</div>
          <div>
            <strong>${r.driver_name}</strong>
            <div class="muted-text">★ ${r.driver_rating} · ${r.driver_role}</div>
          </div>
        </div>
        <div>
          ${r.driver_verified ? '<span class="badge-verified">ID Verified</span>' : ''}
          ${r.women_only ? '<span class="badge-women">SheRide</span>' : ''}
        </div>
      </div>
      <div class="ride-route">${r.from_loc} → ${r.to_loc}</div>
      <div class="ride-meta">
        <span>${r.ride_date} · ${r.ride_time}</span>
        <span>${r.seats_avail} seats left</span>
      </div>
      <div class="muted-text" style="margin-bottom:12px;font-size:0.78rem;">${r.vehicle_info}</div>
      <div class="ride-bottom">
        <span class="fare-tag">₹${r.fare}</span>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-outline btn-sm interactive" onclick="openTrackModal(${r.id})">Track / Map</button>
          <button class="btn btn-primary btn-sm interactive" onclick="bookRide(${r.id})">Book Ride</button>
        </div>
      </div>
    </div>
  `;
}

async function filterRides() {
  const from = document.getElementById('searchFrom').value;
  const to = document.getElementById('searchTo').value;
  const womenOnly = document.getElementById('searchWomenOnly').value;
  const data = await api(`/api/rides?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&women_only=${womenOnly}`);
  document.getElementById('rideCount').textContent = `${data.rides.length} rides available`;
  document.getElementById('ridesGrid').innerHTML = data.rides.map(renderRideCard).join('') || '<p class="muted-text">No matching rides found.</p>';
}

async function loadWomenRides() {
  const data = await api('/api/rides?women_only=1');
  document.getElementById('womenRidesGrid').innerHTML = data.rides.map(renderRideCard).join('') || '<p class="muted-text">No women-only rides right now.</p>';
}

async function bookRide(rideId) {
  if (!currentUser) {
    showToast('Please sign in to book a ride');
    openAuthModal();
    return;
  }
  try {
    await api('/api/bookings', { method: 'POST', body: JSON.stringify({ ride_id: rideId }) });
    showToast('Ride booked! Check My Profile for details.');
    filterRides();
    loadWomenRides();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleOfferRide(e) {
  e.preventDefault();
  try {
    await api('/api/rides', {
      method: 'POST',
      body: JSON.stringify({
        from_loc: document.getElementById('offerFrom').value,
        to_loc: document.getElementById('offerTo').value,
        ride_date: document.getElementById('offerDate').value,
        ride_time: document.getElementById('offerTime').value,
        seats: document.getElementById('offerSeats').value,
        fare: document.getElementById('offerFare').value,
        vehicle_info: document.getElementById('offerVehicle').value,
        driver_phone: document.getElementById('offerDriverPhone').value,
        women_only: document.getElementById('offerWomenOnly').checked,
      }),
    });
    closeModal('offerModal');
    showToast('Ride published to Woxsen Carpool!');
    filterRides();
    loadWomenRides();
  } catch (err) {
    showToast(err.message);
  }
}

function triggerSOS() {
  const contact = currentUser?.trusted_contact || 'Woxsen Campus Security (+91 90000 00000)';
  showToast(`SOS Triggered! Live location sent to ${contact}`);
}

// --- 8. Ola / Uber Style Profile ---
async function loadProfile() {
  const container = document.getElementById('profileContent');
  if (!currentUser) {
    container.innerHTML = `
      <div class="profile-main" style="grid-column:1/-1;text-align:center;padding:48px;">
        <h3>Sign in to view your Ola/Uber-style Carpool Profile</h3>
        <p class="muted-text" style="margin:10px 0 20px;">Access your Woxsen ID badge, Carpool Wallet, Saved Places, and Ride History.</p>
        <button class="btn btn-primary interactive" onclick="openAuthModal()">Sign In / Register</button>
      </div>
    `;
    return;
  }

  const { bookings } = await api('/api/bookings/my');
  const initials = currentUser.name.split(' ').map((n) => n[0]).join('').slice(0, 2);

  container.innerHTML = `
    <div class="profile-sidebar">
      <div class="profile-header">
        <div class="avatar avatar-lg">${initials}</div>
        <div>
          <h3>${currentUser.name}</h3>
          <div class="muted-text">★ ${currentUser.rating} · ${currentUser.total_rides} rides</div>
          <span class="badge-verified">${currentUser.id_verified ? 'Woxsen ID Verified' : 'Verification Pending'}</span>
        </div>
      </div>

      <div class="wallet-box">
        <div>
          <small style="opacity:0.85;">Carpool Wallet (UPI)</small>
          <div style="font-size:1.5rem;font-weight:800;">₹${currentUser.wallet_balance}</div>
        </div>
        <button class="btn btn-sm" style="background:#fff;color:#0b2545;" onclick="topupWallet()">+ ₹100</button>
      </div>

      <h4 style="margin-bottom:10px;">Saved Places</h4>
      <div class="saved-places-list">
        <div class="place-item"><strong>Home / Hostel:</strong> ${currentUser.saved_home}</div>
        <div class="place-item"><strong>Campus:</strong> ${currentUser.saved_campus}</div>
        <div class="place-item"><strong>Trusted Contact:</strong> ${currentUser.trusted_contact}</div>
      </div>

      <button class="btn btn-outline btn-full interactive" style="margin-top:18px;" onclick="logout()">Sign Out</button>
    </div>

    <div class="profile-main">
      <h3 style="margin-bottom:14px;">My Upcoming &amp; Past Trips</h3>
      ${bookings.length === 0 ? '<p class="muted-text">No rides booked yet. Find a ride from the Home tab!</p>' : bookings.map((b) => `
        <div class="ride-card" style="margin-bottom:12px;">
          <div class="ride-top">
            <strong>${b.from_loc} → ${b.to_loc}</strong>
            <span class="badge-verified">${b.status.toUpperCase()}</span>
          </div>
          <div class="ride-meta">
            <span>Driver: ${b.driver_name} (★ ${b.driver_rating})</span>
            <span>${b.ride_date} · ${b.ride_time} · ₹${b.fare}</span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            ${b.rating_given ? `<span class="muted-text">You rated: ★ ${b.rating_given}</span>` : `<button class="btn btn-sm btn-outline interactive" onclick="rateBooking(${b.id}, 5)">★ Rate 5</button>`}
            <button class="btn btn-sm btn-outline interactive" onclick="showToast('Live trip link copied!')">Share Trip</button>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

async function topupWallet() {
  const res = await api('/api/me', { method: 'PUT', body: JSON.stringify({ topup: 100 }) });
  currentUser = res.user;
  loadProfile();
  showToast('₹100 added to Carpool Wallet via UPI');
}

async function rateBooking(bookingId, rating) {
  await api('/api/bookings/rate', { method: 'POST', body: JSON.stringify({ booking_id: bookingId, rating }) });
  showToast('Thanks for rating your ride!');
  loadProfile();
}

// --- 9. Admin Portal ---
async function loadAdminData() {
  const container = document.getElementById('adminContent');
  if (!currentUser || currentUser.role !== 'admin') {
    container.innerHTML = `
      <div class="profile-main" style="text-align:center;padding:42px;">
        <h3>Admin Access Required</h3>
        <p class="muted-text" style="margin:10px 0 18px;">Please sign in with an authorized Woxsen University Admin account to manage verifications and safety reports.</p>
        <button class="btn btn-primary interactive" onclick="openAuthModal()">Sign In as Admin</button>
      </div>
    `;
    return;
  }

  const data = await api('/api/admin/overview');
  const { stats, users, reports } = data;

  container.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><strong>${stats.total_users}</strong><span class="muted-text">Total Campus Users</span></div>
      <div class="kpi-card"><strong>${stats.verified_users}</strong><span class="muted-text">Verified College IDs</span></div>
      <div class="kpi-card"><strong>${stats.vehicles_reduced}</strong><span class="muted-text">Vehicles Reduced</span></div>
      <div class="kpi-card"><strong>${stats.co2_saved_kg.toFixed(1)} kg</strong><span class="muted-text">CO₂ Saved</span></div>
    </div>

    <h3 style="margin-bottom:10px;">College ID Verification Queue</h3>
    <table class="admin-table">
      <thead><tr><th>Name</th><th>Role</th><th>College ID</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>
        ${users.map((u) => `
          <tr>
            <td>${u.name}</td>
            <td>${u.role}</td>
            <td>${u.college_id || '—'}</td>
            <td>${u.id_verified ? '<span class="badge-verified">Verified</span>' : 'Pending'}</td>
            <td>
              <button class="btn btn-sm btn-outline interactive" onclick="toggleVerify(${u.id}, ${!u.id_verified})">
                ${u.id_verified ? 'Revoke' : 'Verify ID'}
              </button>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <h3 style="margin-bottom:10px;">Safety &amp; Incident Reports</h3>
    <table class="admin-table">
      <thead><tr><th>Reporter</th><th>Reported User</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>
        ${reports.map((rep) => `
          <tr>
            <td>${rep.reporter_name}</td>
            <td>${rep.reported_name}</td>
            <td>${rep.reason}</td>
            <td>${rep.status}</td>
            <td>
              ${rep.status === 'open' ? `<button class="btn btn-sm btn-primary interactive" onclick="resolveReport(${rep.id})">Resolve</button>` : 'Closed'}
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

async function toggleVerify(userId, verified) {
  await api('/api/admin/verify', { method: 'POST', body: JSON.stringify({ user_id: userId, verified }) });
  showToast('User verification updated');
  loadAdminData();
}

async function resolveReport(reportId) {
  await api('/api/admin/report-resolve', { method: 'POST', body: JSON.stringify({ report_id: reportId }) });
  showToast('Report marked resolved');
  loadAdminData();
}

// --- 10. Live Maps & Location Tracking ---
let activeTrackRideId = null;
let trackPollTimer = null;
let hostShareTimer = null;
let simStep = 0;

async function openTrackModal(rideId) {
  activeTrackRideId = rideId;
  document.getElementById('trackModal').classList.add('open');
  await refreshTrackData();
  if (trackPollTimer) clearInterval(trackPollTimer);
  trackPollTimer = setInterval(refreshTrackData, 2500);
}

function closeTrackModal() {
  document.getElementById('trackModal').classList.remove('open');
  if (trackPollTimer) clearInterval(trackPollTimer);
  if (hostShareTimer) {
    clearInterval(hostShareTimer);
    hostShareTimer = null;
    document.getElementById('hostLocBtn').textContent = 'Host My Location (Driver)';
  }
}

async function refreshTrackData() {
  if (!activeTrackRideId) return;
  try {
    const { ride } = await api(`/api/rides/track?ride_id=${activeTrackRideId}`);
    document.getElementById('trackTitle').textContent = `${ride.from_loc} → ${ride.to_loc}`;
    document.getElementById('trackDriverCard').innerHTML = `
      <div>
        <strong>${ride.driver_name}</strong> · <span class="muted-text">${ride.driver_phone || ride.user_phone || 'N/A'}</span>
        <div class="muted-text" style="font-size:0.78rem;">${ride.vehicle_info}</div>
      </div>
      <span class="badge-verified">${ride.driver_verified ? 'ID Verified' : 'Pending'}</span>
    `;

    const badge = document.getElementById('trackStatusBadge');
    if (ride.tracking_active) {
      badge.innerHTML = '<span class="pulse-dot green"></span> Live GPS Active';
    } else if (ride.location_requested) {
      badge.innerHTML = '<span class="pulse-dot"></span> Location Requested';
    } else {
      badge.innerHTML = '<span class="pulse-dot green"></span> Standby';
    }

    const lat = Number(ride.driver_lat || 17.4401).toFixed(4);
    const lng = Number(ride.driver_lng || 78.3489).toFixed(4);
    document.getElementById('trackCoords').textContent = `GPS: ${lat}, ${lng}`;
    document.getElementById('gmapsLink').href = `https://maps.google.com/?q=${lat},${lng}`;

    // Move SVG driver pin smoothly between (80, 145) and (315, 60)
    const progress = Math.min(1, Math.max(0, (Number(lat) - 17.4401) / 0.04));
    const px = 80 + progress * 235;
    const py = 145 - progress * 85;
    const pin = document.getElementById('driverPin');
    if (pin) pin.setAttribute('transform', `translate(${px.toFixed(1)}, ${py.toFixed(1)})`);
  } catch (_) {}
}

async function askDriverLocation() {
  if (!currentUser) {
    showToast('Please sign in to request driver location');
    openAuthModal();
    return;
  }
  await api('/api/rides/request-location', {
    method: 'POST',
    body: JSON.stringify({ ride_id: activeTrackRideId }),
  });
  showToast('Location request sent to driver!');
  refreshTrackData();
}

function toggleHostLocation() {
  if (!currentUser) {
    showToast('Please sign in as driver to host location');
    openAuthModal();
    return;
  }
  const btn = document.getElementById('hostLocBtn');
  if (hostShareTimer) {
    clearInterval(hostShareTimer);
    hostShareTimer = null;
    btn.textContent = 'Host My Location (Driver)';
    api('/api/rides/host-location', {
      method: 'POST',
      body: JSON.stringify({ ride_id: activeTrackRideId, active: false }),
    });
    showToast('Stopped hosting live location');
    refreshTrackData();
    return;
  }

  btn.textContent = 'Stop Hosting Location';
  showToast('Starting live GPS location...');

  if (navigator.geolocation) {
    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        await api('/api/rides/host-location', {
          method: 'POST',
          body: JSON.stringify({
            ride_id: activeTrackRideId,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            active: true,
          }),
        });
        refreshTrackData();
      },
      () => {
        showToast('GPS permission denied; using route coordinates');
      },
      { enableHighAccuracy: true, maximumAge: 2000 }
    );
    hostShareTimer = { clear: () => navigator.geolocation.clearWatch(watchId) };
  }
}

// --- 11. Init ---
(async function init() {
  if (token) {
    try {
      const res = await api('/api/me');
      currentUser = res.user;
      updateAuthUI();
    } catch (_) {
      token = '';
      localStorage.removeItem('cc_token');
    }
  }
  filterRides();
})();
