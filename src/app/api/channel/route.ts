import { listChannelVideos, YOUTUBE_CHANNEL_REGEX } from "@/lib/cobalt";
import { ytdlpListChannel } from "@/lib/ytdlp-fallback";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

interface Vid {
  id: string;
  title: string;
  url: string;
}

export async function POST(request: Request) {
  try {
    const { url } = await request.json();

    if (!url) {
      return Response.json({ error: "Channel URL is required" }, { status: 400 });
    }
    if (!YOUTUBE_CHANNEL_REGEX.test(url)) {
      return Response.json(
        {
          error:
            "Please provide a valid YouTube channel URL (e.g., https://youtube.com/@name).",
        },
        { status: 400 }
      );
    }

    let channel = "Channel";
    let channelUrl = url;
    let videos: Vid[] = [];

    // Fast path: give yt-dlp a few seconds to return ALL videos; if it's slow
    // (big channel / serverless), fall back to the always-fast RSS feed so the
    // request never hangs and the client never sees a "network error".
    const YT_BUDGET_MS = 7000;
    let full: Awaited<ReturnType<typeof ytdlpListChannel>> = null;
    try {
      full = await Promise.race([
        ytdlpListChannel(url, 200),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), YT_BUDGET_MS)),
      ]);
    } catch {
      full = null;
    }

    if (full && full.videos.length > 0) {
      channel = full.channel;
      channelUrl = full.channelUrl;
      videos = full.videos;
    } else {
      const info = await listChannelVideos(url);
      if ("error" in info) {
        return Response.json({ error: info.error }, { status: 422 });
      }
      channel = info.channel;
      channelUrl = info.channelUrl;
      videos = info.videos;
    }

    if (videos.length === 0) {
      return Response.json(
        { error: "No videos found on this channel." },
        { status: 404 }
      );
    }

    return Response.json({
      channel,
      channelUrl,
      thumbnail: null,
      count: videos.length,
      videos: videos.map((v) => ({
        id: v.id,
        title: v.title,
        url: v.url,
        thumbnail: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
      })),
    });
  } catch (error) {
    console.error("channel error:", error);
    return Response.json(
      { error: "An unexpected error occurred. Please try again." },
      { status: 500 }
    );
  }
}
