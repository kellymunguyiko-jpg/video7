import { cobaltResolve, YOUTUBE_VIDEO_REGEX } from "@/lib/cobalt";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Lightweight server fallback used when the browser can't reach Cobalt
// directly. It resolves a Cobalt link server-side (no CORS problem) and
// redirects the browser straight to the media file.
//
// Query params: url, quality ("360".."1080"), mode ("audio")
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const url = searchParams.get("url");
  const quality = searchParams.get("quality") || "720";
  const mode = searchParams.get("mode") || "video";

  if (!url) return new Response("Missing url", { status: 400 });
  if (!YOUTUBE_VIDEO_REGEX.test(url)) {
    return new Response("Invalid URL", { status: 400 });
  }

  const isAudio = mode === "audio";
  const resolved = await cobaltResolve(
    isAudio
      ? { url, downloadMode: "audio", audioFormat: "mp3" }
      : { url, videoQuality: quality }
  );

  if ("error" in resolved) {
    return new Response(resolved.error, { status: 502 });
  }

  // Send the browser straight to the media file.
  return Response.redirect(resolved.url, 302);
}
