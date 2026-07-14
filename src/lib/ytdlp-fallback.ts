import { spawn } from "node:child_process";

// Optional yt-dlp fallback. Used only when it's available on the host
// (Docker / Render / sandbox). On pure serverless hosts (Netlify) this simply
// reports "unavailable" and the app relies on Cobalt instead.

let toolsReady: Promise<boolean> | null = null;

// Detect if we're on a serverless host (Netlify/Vercel) where Python and
// long-running installs are impossible — skip yt-dlp entirely there.
function isServerless(): boolean {
  return Boolean(
    process.env.NETLIFY ||
      process.env.VERCEL ||
      process.env.RENDER ||
      process.env.RENDER_SERVICE_ID ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.LAMBDA_TASK_ROOT
  );
}

// Check (and try to install) yt-dlp. Returns true only if usable quickly.
export function ensureYtDlp(): Promise<boolean> {
  if (isServerless()) return Promise.resolve(false);

  if (!toolsReady) {
    toolsReady = new Promise<boolean>((resolve) => {
      // Quick check with a short timeout so serverless never hangs here.
      const check = spawn("python3", ["-m", "yt_dlp", "--version"]);
      const checkTimer = setTimeout(() => {
        check.kill("SIGKILL");
        resolve(false);
      }, 5000);

      check.on("close", (code) => {
        clearTimeout(checkTimer);
        if (code === 0) {
          resolve(true);
          return;
        }
        // Try a single install attempt (only useful on container hosts).
        const install = spawn("pip3", [
          "install",
          "--break-system-packages",
          "--quiet",
          "yt-dlp",
          "imageio-ffmpeg",
        ]);
        const installTimer = setTimeout(() => {
          install.kill("SIGKILL");
          resolve(false);
        }, 60000);
        install.on("close", () => {
          clearTimeout(installTimer);
          const recheck = spawn("python3", ["-m", "yt_dlp", "--version"]);
          recheck.on("close", (c) => resolve(c === 0));
          recheck.on("error", () => resolve(false));
        });
        install.on("error", () => {
          clearTimeout(installTimer);
          resolve(false);
        });
      });
      check.on("error", () => {
        clearTimeout(checkTimer);
        resolve(false);
      });
    });
  }
  return toolsReady;
}

function ffmpegPath(): Promise<string | null> {
  return new Promise((resolve) => {
    const sys = spawn("ffmpeg", ["-version"]);
    sys.on("close", (c) => {
      if (c === 0) {
        resolve("ffmpeg");
        return;
      }
      const p = spawn("python3", [
        "-c",
        "import imageio_ffmpeg,sys;sys.stdout.write(imageio_ffmpeg.get_ffmpeg_exe())",
      ]);
      let out = "";
      p.stdout.on("data", (d) => (out += d.toString()));
      p.on("close", (code) => resolve(code === 0 && out.trim() ? out.trim() : null));
      p.on("error", () => resolve(null));
    });
    sys.on("error", () => {
      const p = spawn("python3", [
        "-c",
        "import imageio_ffmpeg,sys;sys.stdout.write(imageio_ffmpeg.get_ffmpeg_exe())",
      ]);
      let out = "";
      p.stdout.on("data", (d) => (out += d.toString()));
      p.on("close", (code) => resolve(code === 0 && out.trim() ? out.trim() : null));
      p.on("error", () => resolve(null));
    });
  });
}

const CLIENTS = ["android", "tv", "default"];

export interface FlatVideo {
  id: string;
  title: string;
  url: string;
}

export interface FlatChannel {
  channel: string;
  channelUrl: string;
  videos: FlatVideo[];
}

// List ALL videos of a channel via yt-dlp (flat playlist). Covers /videos and
// /shorts tabs. Returns null if yt-dlp isn't available on the host.
export async function ytdlpListChannel(
  channelUrl: string,
  limit = 200
): Promise<FlatChannel | null> {
  const ok = await ensureYtDlp();
  if (!ok) return null;

  // Normalize to a base handle/channel URL (strip trailing tab).
  const base = channelUrl.replace(/\/(videos|shorts|streams|featured)\/?$/, "");

  const collect = (target: string): Promise<FlatChannel | null> =>
    new Promise((resolve) => {
      const args = [
        "-m",
        "yt_dlp",
        "--flat-playlist",
        "--no-warnings",
        "--extractor-args",
        "youtube:player_client=android",
        "--playlist-end",
        String(limit),
        "-J",
        target,
      ];
      const proc = spawn("python3", args);
      let out = "";
      const timer = setTimeout(() => {
        proc.kill("SIGKILL");
        resolve(null);
      }, 60000);
      proc.stdout.on("data", (d) => (out += d.toString()));
      proc.stderr.on("data", () => {});
      proc.on("error", () => {
        clearTimeout(timer);
        resolve(null);
      });
      proc.on("close", (code) => {
        clearTimeout(timer);
        if (code !== 0 || !out.trim()) {
          resolve(null);
          return;
        }
        try {
          const data = JSON.parse(out.trim());
          const videos: FlatVideo[] = [];
          const walk = (items: unknown[]) => {
            for (const raw of items) {
              const it = raw as {
                id?: string;
                title?: string;
                entries?: unknown[];
              };
              if (it?.entries) walk(it.entries);
              else if (it?.id && /^[\w-]{11}$/.test(it.id)) {
                videos.push({
                  id: it.id,
                  title: it.title || "Untitled",
                  url: `https://www.youtube.com/watch?v=${it.id}`,
                });
              }
            }
          };
          walk(Array.isArray(data.entries) ? data.entries : []);
          resolve({
            channel: data.channel || data.title || data.uploader || "Channel",
            channelUrl: data.channel_url || data.uploader_url || base,
            videos,
          });
        } catch {
          resolve(null);
        }
      });
    });

  // Gather from both /videos and /shorts, then de-dupe.
  const [vids, shorts] = await Promise.all([
    collect(`${base}/videos`),
    collect(`${base}/shorts`),
  ]);

  const rootFallback =
    !vids && !shorts ? await collect(base) : null;

  const merged = new Map<string, FlatVideo>();
  for (const src of [vids, shorts, rootFallback]) {
    if (src) for (const v of src.videos) merged.set(v.id, v);
  }
  if (merged.size === 0) return null;

  const name =
    vids?.channel || shorts?.channel || rootFallback?.channel || "Channel";
  const cUrl =
    vids?.channelUrl || shorts?.channelUrl || rootFallback?.channelUrl || base;

  return {
    channel: name,
    channelUrl: cUrl,
    videos: Array.from(merged.values()),
  };
}

// Spawn yt-dlp and stream the resulting file bytes to a callback via stdout.
// Returns a ReadableStream of the media, or null if it can't start.
export async function ytdlpStream(
  url: string,
  opts: { audio?: boolean; height?: number }
): Promise<ReadableStream<Uint8Array> | null> {
  const ok = await ensureYtDlp();
  if (!ok) return null;
  const ffmpeg = await ffmpegPath();

  const formatSel = opts.audio
    ? "bestaudio[ext=m4a]/bestaudio"
    : `best[ext=mp4][height<=${opts.height || 720}][acodec!=none][vcodec!=none]/best[acodec!=none][vcodec!=none]/best`;

  for (const client of CLIENTS) {
    const args = [
      "-m",
      "yt_dlp",
      "--no-warnings",
      "--no-playlist",
      "--no-check-certificate",
      "--extractor-args",
      `youtube:player_client=${client}`,
      "-f",
      formatSel,
      "-o",
      "-",
      url,
    ];
    if (ffmpeg) args.splice(args.length - 3, 0, "--ffmpeg-location", ffmpeg);

    // Probe quickly: if the process errors immediately, try next client.
    const proc = spawn("python3", args);
    let started = false;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        proc.stdout.on("data", (chunk: Buffer) => {
          started = true;
          try {
            controller.enqueue(new Uint8Array(chunk));
          } catch {
            /* closed */
          }
        });
        proc.stdout.on("end", () => {
          try {
            controller.close();
          } catch {
            /* noop */
          }
        });
        proc.on("error", () => {
          try {
            controller.error(new Error("yt-dlp failed"));
          } catch {
            /* noop */
          }
        });
        proc.stderr.on("data", () => {});
      },
      cancel() {
        proc.kill("SIGKILL");
      },
    });

    // Give it a brief moment to confirm it produced data.
    const good = await new Promise<boolean>((resolve) => {
      const t = setTimeout(() => resolve(started), 8000);
      proc.stdout.once("data", () => {
        clearTimeout(t);
        resolve(true);
      });
      proc.once("close", (code) => {
        clearTimeout(t);
        resolve(started || code === 0);
      });
    });

    if (good) return stream;
    proc.kill("SIGKILL");
  }
  return null;
}
