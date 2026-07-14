// Pure browser-side helpers — NO backend needed for single-video downloads.
// Uses Cobalt (CORS open) for media + YouTube oEmbed (CORS open) for metadata.

import JSZip from "jszip";
import { COBALT_INSTANCES, extractVideoId } from "@/lib/cobalt";

export interface VideoMeta {
  title: string;
  channel: string;
  channelUrl: string | null;
  thumbnail: string | null;
  videoId: string | null;
}

// Metadata via YouTube oEmbed (title + author). Thumbnail from video id.
export async function fetchVideoMeta(url: string): Promise<VideoMeta> {
  const videoId = extractVideoId(url);
  let title = "YouTube Video";
  let channel = "YouTube";
  let channelUrl: string | null = null;
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`
    );
    if (res.ok) {
      const d = await res.json();
      title = d.title || title;
      channel = d.author_name || channel;
      channelUrl = d.author_url || null;
    }
  } catch {
    /* keep defaults */
  }
  return {
    title,
    channel,
    channelUrl,
    thumbnail: videoId ? `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg` : null,
    videoId,
  };
}

interface CobaltReq {
  url: string;
  videoQuality?: string;
  downloadMode?: "auto" | "audio";
  audioFormat?: string;
}

// Resolve a direct media URL via Cobalt (tries instances in order).
export async function cobaltResolveClient(
  body: CobaltReq
): Promise<{ url: string; filename: string }> {
  let lastErr = "";
  for (const instance of COBALT_INSTANCES) {
    try {
      const res = await fetch(`${instance}/`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          filenameStyle: "basic",
          youtubeVideoCodec: "h264",
          ...body,
        }),
      });
      if (!res.ok) {
        lastErr = `HTTP ${res.status}`;
        continue;
      }
      const d = await res.json();
      // Only accept a single direct URL. "local-processing" returns two
      // separate streams (video+audio) that can't be saved as one file, so
      // skip it here — the server fallback handles those cases.
      const ok =
        (d.status === "tunnel" || d.status === "redirect" || d.status === "stream") &&
        d.url;
      if (ok) return { url: d.url, filename: d.filename || "video" };
      lastErr = d.error?.code || d.status || "error";
    } catch (e) {
      lastErr = e instanceof Error ? e.message : "failed";
    }
  }
  throw new Error(lastErr || "All download services are busy");
}

// Trigger a browser download from a URL (Cobalt files are CORS-open).
export function triggerDownload(url: string, filename: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export interface DownloadItem {
  url: string; // Cobalt direct url
  name: string;
}

// Build a .zip in the browser from a list of {url,name} and download it.
export async function buildZipAndDownload(
  items: DownloadItem[],
  zipName: string,
  onProgress?: (done: number, total: number) => void
): Promise<{ ok: number; failed: number }> {
  const zip = new JSZip();
  let ok = 0;
  let failed = 0;
  for (let i = 0; i < items.length; i++) {
    try {
      const res = await fetch(items[i].url);
      if (!res.ok) throw new Error("fetch failed");
      const blob = await res.blob();
      zip.file(items[i].name, blob);
      ok++;
    } catch {
      failed++;
    }
    onProgress?.(i + 1, items.length);
  }
  if (ok === 0) return { ok, failed };
  const content = await zip.generateAsync({ type: "blob" });
  const obj = URL.createObjectURL(content);
  triggerDownload(obj, zipName);
  setTimeout(() => URL.revokeObjectURL(obj), 10000);
  return { ok, failed };
}
