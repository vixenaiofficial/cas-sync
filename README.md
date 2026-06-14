# DNTech CAS.AI Sync — Render Deployment Guide

## What this is
A backend proxy that logs into your CAS.AI account and exposes your mediation data as an API,
plus a beautiful single-file frontend dashboard.

---

## Step 1: Push to GitHub

Create a new GitHub repo and push this entire folder:

```bash
git init
git add .
git commit -m "initial"
git remote add origin https://github.com/YOUR_USERNAME/cas-sync.git
git push -u origin main
```

---

## Step 2: Deploy Backend on Render (free)

1. Go to https://render.com → New → **Web Service**
2. Connect your GitHub repo
3. Settings:
   - **Name:** `cas-sync-backend`
   - **Root directory:** `backend`
   - **Runtime:** Node
   - **Build command:** `npm install`
   - **Start command:** `node server.js`
   - **Plan:** Free
4. Add environment variable:
   - `FRONTEND_URL` → your frontend URL (or `*` to allow all)
5. Click **Deploy**
6. Wait ~2 min. Your backend URL will be something like:
   `https://cas-sync-backend.onrender.com`

---

## Step 3: Host Frontend

**Option A — Render Static Site (free)**
1. New → Static Site
2. Root directory: `frontend`
3. Build command: _(leave blank)_
4. Publish directory: `.`
5. Deploy → get your URL

**Option B — Just open `frontend/index.html` in your browser locally**
No hosting needed — works as a local file too.

---

## Step 4: Use the Dashboard

1. Open your frontend URL
2. Enter your **CAS.AI email + password**
3. Enter your **backend URL** (from Step 2)
4. Click **Sign in & sync data**

Your real CAS.AI data loads in seconds. Use "Sync now" to refresh anytime.

---

## How it works (under the hood)

```
Your Browser → Your Render Backend → CAS.AI b2b API
                    ↕ (proxies the request, returns clean JSON)
```

- Your CAS.AI credentials go from browser → YOUR backend (not stored anywhere)
- Backend logs into CAS.AI, gets a token, fetches your mediation data
- Returns clean JSON to your dashboard
- Session token cached in memory for 50 minutes, then re-auth

---

## Troubleshooting

**"Login failed"** → Double check your CAS.AI email/password. Make sure Render is deployed and running.

**"Token expired"** → Just sign in again. Tokens last 50 min.

**"CORS error"** → Set `FRONTEND_URL` env var on Render to your exact frontend URL.

**No chart data** → CAS.AI's daily endpoint path may differ. Check Render logs for the exact error.
If `/api/mediation/daily` returns 404, inspect Network tab on b2b.cas.ai to find the real endpoint.

---

## Finding CAS.AI's real API endpoints

If the data doesn't load, do this:
1. Open b2b.cas.ai in Chrome
2. DevTools → Network → XHR/Fetch
3. Navigate to Mediation tab
4. Look for API calls (e.g. `/api/mediation/...`)
5. Copy the real paths and update `server.js`
