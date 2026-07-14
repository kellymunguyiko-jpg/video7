# VidGrab Desktop App (Electron) ️

Run VidGrab as a native desktop app on **Windows, macOS, and Linux**.

The Electron wrapper starts the Next.js server locally and opens it in a native
window. Downloads work out of the box via the Cobalt API (no extra setup). For
the full engine (1080p merge, Shorts, channel .zip), install `yt-dlp` + `ffmpeg`
on your machine (optional — see below).

---

## 1) Prerequisites

- **Node.js 20+** and **npm** installed
- The project built once: `npm install` then `npm run build`

## 2) Install Electron (on your machine)

```bash
npm install -D electron electron-builder
```

> This installs Electron locally as a dev dependency. (The sandbox forbids
> editing `package.json`, so add these yourself with the command above.)

## 3) Run the desktop app (development)

```bash
npm run build                  # build the web app first
npx electron electron/main.cjs # launches the desktop window
```

A window opens pointing at the local Next.js server. When you close it, the
server stops automatically.

## 4) Build installers (.exe / .dmg / .AppImage)

```bash
npx electron-builder --config electron-builder.yml
```

Outputs go to the `release/` folder:

| OS | File |
| --- | --- |
| Windows | `release/VidGrab-Setup.exe` (installer) + `VidGrab-Portable.exe` |
| macOS | `release/VidGrab.dmg` |
| Linux | `release/VidGrab.AppImage` + `VidGrab.deb` |

Distribute these files — users double-click to install VidGrab like any app.

---

## Optional: full download engine (yt-dlp + ffmpeg)

The desktop app uses the **Cobalt API** by default (works everywhere). For
maximum reliability (Shorts, 1080p merging, channel .zip), install on the host
machine:

- **yt-dlp**: https://github.com/yt-dlp/yt-dlp#installation
- **ffmpeg**: https://ffmpeg.org/download.html

Put both on your system `PATH`. VidGrab detects them automatically and uses them
first, falling back to Cobalt otherwise.

---

## Notes

- The desktop window keeps the Next.js API routes working locally, so all
  features (single download, channel .zip, PWA-style UI) work exactly like the
  web version.
- External links (YouTube, etc.) open in your system browser.
- The app icon is `public/icons/icon-512.png`.
