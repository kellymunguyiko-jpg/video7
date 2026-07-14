# Fixing "Could not fetch this video" (Netlify)

## Why it happens on Netlify

VidGrab downloads videos using **yt-dlp (Python)** and **ffmpeg**, which run as
server processes. **Netlify serverless functions do NOT provide Python, ffmpeg,
child processes, or long timeouts.** So on Netlify:

- ✅ The site + PWA load fine
- ❌ Every download fails with **"Could not fetch this video"**

**This cannot be fixed with code — it's a hard Netlify limitation.**

## The Fix: Deploy on a host that supports Docker

Use **Render** (free, easiest) or **Railway**. Both run the included
`Dockerfile`, which has Node + Python + yt-dlp + ffmpeg. Everything works there:
downloads, 1080p, MP3, and channel `.zip`.

### Option A — Render (recommended, free)

1. Push your repo to GitHub (already done: `kellymunguyiko-jpg/video2`).
2. Go to **https://dashboard.render.com** → sign in.
3. Click **New → Blueprint**.
4. Connect your GitHub repo. Render detects `render.yaml` automatically.
5. Click **Apply**.
6. Wait ~3–5 min for the first build. Your app goes live at
   `https://vidgrab.onrender.com` (or similar) — **downloads will work!**

> Note: On the free plan the service sleeps after inactivity; the first request
> after sleeping takes ~30s to wake up. That's normal.

### Option B — Railway

1. Go to **https://railway.app** → New Project → **Deploy from GitHub repo**.
2. Select your repo. Railway auto-detects the `Dockerfile`.
3. Click **Deploy**. Live in a few minutes with all features.

## What about Netlify?

Keep Netlify only if you want a **frontend/PWA showcase** (no working
downloads). For a fully working app, use Render or Railway above.

## What about EdgeOne (Tencent)?

EdgeOne Pages **does** offer a Python 3.10 runtime (better than Netlify), but it
still can't run VidGrab's downloads because:

- ❌ **No ffmpeg binary** → 720p/1080p merging fails
- ❌ **6 MB response-body limit** → almost every video is bigger than 6 MB, so
  the file can't be sent to the user
- ⚠️ 120s max timeout

So EdgeOne can host the frontend/PWA, but **downloads will not work** there
either.

## Summary

| Host | Site loads | Downloads work | Why |
| --- | --- | --- | --- |
| Netlify | ✅ | ❌ | No Python / ffmpeg, 26s timeout |
| EdgeOne | ✅ | ❌ | No ffmpeg, 6 MB response limit |
| **Render (Docker)** | ✅ | ✅ | Full Node + Python + ffmpeg |
| **Railway (Docker)** | ✅ | ✅ | Full Node + Python + ffmpeg |
| **Fly.io (Docker)** | ✅ | ✅ | Full Node + Python + ffmpeg |
