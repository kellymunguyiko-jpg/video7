// Cobalt API client — resolves YouTube (and more) download links WITHOUT any
// local yt-dlp/ffmpeg. This lets the app run on serverless hosts like Netlify.
//
// We use public Cobalt instances (no API key, no limits). Multiple instances
// are tried in order for resilience. Cobalt merges video+audio on its own
// servers and returns a single direct "tunnel" URL.

// Public Cobalt instances (fallback order). See https://cobalt.directory
// Only instances confirmed alive & CORS-open. Dead ones are removed so the
// resolver doesn't waste time on timeouts.
export const COBALT_INSTANCES = [
  "https://co.otomir23.me",
  "https://co.eepy.today",
];

// Matches any YouTube video URL form (watch/embed/shorts/live/youtu.be, incl.
// m. and music. subdomains and arbitrary query params), plus a bare video ID.
// The actual 11-char id is pulled out by extractVideoId().
export const YOUTUBE_VIDEO_REGEX =
  /^(https?:\/\/)?((www|m|music)\.)?(youtube\.com\/(watch|embed|v|shorts|live)|youtu\.be\/)|^[\w-]{11}$/i;

// Extract an 11-char video id from any YouTube URL form, or return the input
// itself if it's already a bare id. Handles ?v=, ?si=...&v=, youtu.be, shorts,
// embed, live, music subdomain, and bare ids.
export function extractVideoId(input: string): string | null {
  const s = input.trim();
  // Bare 11-char id?
  if (/^[\w-]{11}$/.test(s)) return s;
  const patterns = [
    /[?&]v=([\w-]{11})/,
    /youtu\.be\/([\w-]{11})/,
    /youtube\.com\/(?:embed|v|shorts|live)\/([\w-]{11})/,
  ];
  for (const p of patterns) {
    const m = s.match(p);
    if (m) return m[1];
  }
  return null;
}

export const YOUTUBE_CHANNEL_REGEX =
  /^(https?:\/\/)?(www\.)?(m\.)?youtube\.com\/(@[\w.-]+|channel\/[\w-]+|c\/[\w.-]+|user\/[\w.-]+)|^@?[\w.-]{2,}$/;

export interface CobaltRequest {
  url: string;
  videoQuality?: string; // "360" | "480" | "720" | "1080" | "max"
  downloadMode?: "auto" | "audio" | "mute";
  audioFormat?: string; // "mp3" | "m4a" | "best"
  filenameStyle?: string;
  youtubeVideoCodec?: string; // "h264" | "av1" | "vp9"
}

export interface CobaltResult {
  status: string;
  url?: string;
  filename?: string;
  tunnel?: string[];
  error?: { code?: string };
}

/**
 * Call Cobalt across instances until one returns a usable direct link.
 * Returns { url, filename } on success.
 */
export async function cobaltResolve(
  body: CobaltRequest
): Promise<{ url: string; filename: string } | { error: string }> {
  let lastError = "";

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
        signal: AbortSignal.timeout(30000),
      });

      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        continue;
      }

      const data: CobaltResult = await res.json();

      // Direct link / stream ready.
      if (
        (data.status === "tunnel" ||
          data.status === "redirect" ||
          data.status === "stream") &&
        data.url
      ) {
        return { url: data.url, filename: data.filename || "video" };
      }

      // Newer "local-processing" responses provide tunnel URLs. Use the first
      // as a direct link (works for single-stream; good enough for most).
      if (data.status === "local-processing" && data.tunnel?.length) {
        return { url: data.tunnel[0], filename: data.filename || "video" };
      }

      if (data.status === "error") {
        lastError = data.error?.code || "cobalt error";
        // Some errors are instance-specific — keep trying other instances.
        continue;
      }

      lastError = `unexpected status: ${data.status}`;
    } catch (e) {
      lastError = e instanceof Error ? e.message : "request failed";
      continue;
    }
  }

  return { error: lastError || "All download services are busy" };
}

export interface ChannelVideo {
  id: string;
  title: string;
  url: string;
}

export interface ChannelInfo {
  channel: string;
  channelUrl: string;
  videos: ChannelVideo[];
}

// Resolve a channel's videos using YouTube's public RSS feed (no API key).
// RSS returns up to ~15 most recent uploads.
export async function listChannelVideos(
  channelUrl: string
): Promise<ChannelInfo | { error: string }> {
  try {
    // 1) Find the channel ID from the channel page HTML.
    let channelId = channelUrl.match(/channel\/(UC[\w-]+)/)?.[1] || null;
    if (!channelId) {
      const page = await fetch(channelUrl, {
        headers: { "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(20000),
      });
      const html = await page.text();
      channelId =
        html.match(/"channelId":"(UC[\w-]+)"/)?.[1] ||
        html.match(/channel\/(UC[\w-]+)/)?.[1] ||
        null;
    }
    if (!channelId) return { error: "Could not find this channel" };

    // 2) Fetch the RSS feed.
    const rss = await fetch(
      `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
      { signal: AbortSignal.timeout(20000) }
    );
    if (!rss.ok) return { error: "Could not load channel feed" };
    const xml = await rss.text();

    const channelName =
      xml.match(/<title>([^<]*)<\/title>/)?.[1] || "Channel";

    // Parse <entry> blocks for id + title.
    const videos: ChannelVideo[] = [];
    const entries = xml.split("<entry>").slice(1);
    for (const entry of entries) {
      const id = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
      const title = entry.match(/<title>([^<]*)<\/title>/)?.[1];
      if (id) {
        videos.push({
          id,
          title: decodeXml(title || "Untitled"),
          url: `https://www.youtube.com/watch?v=${id}`,
        });
      }
    }

    if (videos.length === 0) return { error: "No videos found on this channel" };

    return {
      channel: decodeXml(channelName),
      channelUrl: `https://www.youtube.com/channel/${channelId}`,
      videos,
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Failed to load channel" };
  }
}

function decodeXml(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}


