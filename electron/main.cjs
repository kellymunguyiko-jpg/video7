// Electron main process for VidGrab desktop app.
//
// It starts the Next.js production server (next start) as a child process,
// waits until it's ready, then opens a native window pointing at it.
//
// How to run (on your machine):
//   1) npm install -D electron electron-builder
//   2) npm run build            # build the Next.js app first
//   3) npx electron electron/main.cjs
//
// To package installers (.exe / .dmg / .AppImage), see ELECTRON.md.

const { app, BrowserWindow, shell, Menu } = require("electron");
const path = require("path");
const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");

const PORT = process.env.PORT || 3099;
const HOST = "127.0.0.1";
let serverProc = null;
let mainWindow = null;

function startNextServer() {
  const root = path.join(__dirname, "..");
  const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
  const env = { ...process.env, PORT: String(PORT), NODE_ENV: "production" };

  // Preferred: run the Next.js CLI directly with node (works on every OS,
  // avoids the Windows `npx.cmd` spawn EINVAL problem).
  if (fs.existsSync(nextBin)) {
    serverProc = spawn(
      process.execPath,
      [nextBin, "start", "-p", String(PORT), "-H", HOST],
      { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] }
    );
  } else {
    // Fallback: use npx with a shell so .cmd files run on Windows.
    const cmd = process.platform === "win32" ? "npx.cmd" : "npx";
    serverProc = spawn(cmd, ["next", "start", "-p", String(PORT), "-H", HOST], {
      cwd: root,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      shell: true,
    });
  }

  serverProc.stdout.on("data", (d) => process.stdout.write("[next] " + d));
  serverProc.stderr.on("data", (d) => process.stderr.write("[next] " + d));
  serverProc.on("exit", (code) => {
    console.log("[next] server exited with code", code);
    serverProc = null;
  });
}

function waitForServer(timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get({ host: HOST, port: PORT, path: "/api/health" }, (res) => {
        res.resume();
        resolve();
      });
      req.on("error", () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error("Next.js server did not start in time"));
        } else {
          setTimeout(tick, 500);
        }
      });
      req.setTimeout(1000, () => req.destroy());
    };
    tick();
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 480,
    minHeight: 640,
    title: "VidGrab",
    icon: path.join(__dirname, "..", "public", "icons", "icon-512.png"),
    backgroundColor: "#f0fdf4",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadURL(`http://${HOST}:${PORT}`);

  // Open external links (e.g. YouTube) in the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://${HOST}`)) return { action: "allow" };
    shell.openExternal(url);
    return { action: "deny" };
  });

  // Simple native menu.
  const template = [
    {
      label: "VidGrab",
      submenu: [
        { role: "about" },
        { type: "separator" },
        { role: "quit", label: "Quit VidGrab" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "zoomin" },
        { role: "zoomout" },
        { role: "resetzoom" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  startNextServer();
  try {
    await waitForServer();
  } catch (e) {
    console.error(e.message);
  }
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (serverProc) {
    try {
      serverProc.kill();
    } catch {
      /* noop */
    }
    serverProc = null;
  }
  if (process.platform !== "darwin") app.quit();
});
