require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');

const app = express();
app.use(express.json());
app.use(cors({
  origin: process.env.FRONTEND_URL || '*',
  credentials: true
}));

const CAS_BASE = 'https://b2b.cas.ai';

// In-memory token cache (per user session)
const tokenCache = new Map();

// ─── Auth ───────────────────────────────────────────────────────────────────

async function casLogin(email, password) {
  const res = await fetch(`${CAS_BASE}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
      'Origin': CAS_BASE,
      'Referer': `${CAS_BASE}/login`
    },
    body: JSON.stringify({ email, password })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`CAS.AI login failed (${res.status}): ${text}`);
  }

  const data = await res.json();

  // CAS.AI returns token in various shapes — handle all
  const token =
    data.token ||
    data.access_token ||
    data.accessToken ||
    data?.data?.token ||
    data?.data?.access_token;

  if (!token) {
    throw new Error('No token in CAS.AI login response: ' + JSON.stringify(data));
  }

  return token;
}

// GET /api/login — client sends their CAS credentials, we return a session key
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'email and password required' });

  try {
    const token = await casLogin(email, password);
    // Use email as session key (simple, good enough for personal use)
    tokenCache.set(email, { token, at: Date.now() });
    res.json({ ok: true, session: Buffer.from(email).toString('base64') });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(401).json({ error: err.message });
  }
});

// Middleware: resolve session → CAS token
function requireSession(req, res, next) {
  const session = req.headers['x-cas-session'];
  if (!session) return res.status(401).json({ error: 'No session' });

  try {
    const email = Buffer.from(session, 'base64').toString();
    const cached = tokenCache.get(email);
    if (!cached) return res.status(401).json({ error: 'Session expired, please re-login' });

    // Refresh token if older than 50 minutes
    const age = (Date.now() - cached.at) / 1000 / 60;
    if (age > 50) {
      tokenCache.delete(email);
      return res.status(401).json({ error: 'Session expired', code: 'TOKEN_EXPIRED' });
    }

    req.casToken = cached.token;
    req.casEmail = email;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid session' });
  }
}

// ─── CAS.AI API helper ───────────────────────────────────────────────────────

async function casGet(token, path) {
  const res = await fetch(`${CAS_BASE}/api${path}`, {
    headers: {
      'Authorization': `Bearer ${token}`,
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
      'Accept': 'application/json',
      'Origin': CAS_BASE,
      'Referer': `${CAS_BASE}/mediation`
    }
  });

  if (res.status === 401) throw Object.assign(new Error('Token expired'), { code: 401 });
  if (!res.ok) throw new Error(`CAS API ${path} failed: ${res.status}`);
  return res.json();
}

// ─── Routes ──────────────────────────────────────────────────────────────────

// GET /api/mediation?days=30
// Returns: { revenue, impressions, ecpm, apps[], dailySeries[] }
app.get('/api/mediation', requireSession, async (req, res) => {
  const { days = 30 } = req.query;
  const token = req.casToken;

  try {
    // Fetch summary stats and app breakdown in parallel
    const [summary, apps] = await Promise.all([
      casGet(token, `/mediation/stats?period=${days}`),
      casGet(token, `/mediation/apps?period=${days}`)
    ]);

    // Normalise — CAS.AI field names may vary, map the common shapes
    const normalize = (raw) => ({
      revenue: raw.revenue ?? raw.estimated_revenue ?? raw.est_revenue ?? 0,
      impressions: raw.impressions ?? raw.total_impressions ?? 0,
      ecpm: raw.ecpm ?? raw.eCPM ?? 0,
      fillRate: raw.fill_rate ?? raw.fillRate ?? null
    });

    const stats = normalize(Array.isArray(summary) ? summary[0] : summary?.data ?? summary);

    const normalizeApp = (a) => ({
      name: a.name ?? a.app_name ?? a.title ?? 'Unknown',
      packageId: a.package_id ?? a.bundle_id ?? a.app_id ?? '',
      impressions: a.impressions ?? 0,
      ecpm: a.ecpm ?? a.eCPM ?? 0,
      earnings: a.revenue ?? a.estimated_revenue ?? a.earnings ?? 0
    });

    const appList = Array.isArray(apps)
      ? apps.map(normalizeApp)
      : (apps?.data ?? []).map(normalizeApp);

    res.json({ ok: true, stats, apps: appList, period: days });
  } catch (err) {
    if (err.code === 401) return res.status(401).json({ error: 'Token expired', code: 'TOKEN_EXPIRED' });
    console.error('Mediation fetch error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/mediation/chart?days=30
// Returns daily series for the chart
app.get('/api/mediation/chart', requireSession, async (req, res) => {
  const { days = 30 } = req.query;
  const token = req.casToken;

  try {
    const data = await casGet(token, `/mediation/daily?period=${days}`);

    // Normalise daily rows
    const rows = Array.isArray(data) ? data : (data?.data ?? data?.rows ?? []);
    const series = rows.map(row => ({
      date: row.date ?? row.day ?? row.timestamp ?? '',
      ecpm: row.ecpm ?? row.eCPM ?? 0,
      revenue: row.revenue ?? row.estimated_revenue ?? 0,
      impressions: row.impressions ?? 0
    }));

    res.json({ ok: true, series });
  } catch (err) {
    if (err.code === 401) return res.status(401).json({ error: 'Token expired', code: 'TOKEN_EXPIRED' });
    res.status(500).json({ error: err.message });
  }
});

// Health check
app.get('/health', (_, res) => res.json({ ok: true, ts: new Date().toISOString() }));

// ─── Start ───────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`CAS sync backend running on :${PORT}`));
