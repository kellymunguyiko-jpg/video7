// VidGrab API client example in C++ (uses libcurl).
//
// VidGrab's backend is a set of HTTP endpoints (Next.js API routes). ANY app —
// including a C++ desktop app — can call them over HTTP. This file shows how.
//
// Build (Linux):  g++ cpp_download.cpp -o vgrab -lcurl
// Build (Windows): use vcpkg to install curl, then link against it.
//
// Point BASE_URL at your deployed VidGrab site, e.g.:
//   https://videoyt.onrender.com   or   https://vvbnf.netlify.app
//
// NOTE: VidGrab itself is NOT C++ — it is Next.js/TypeScript. The Electron
// desktop wrapper bundles that same backend locally, so you normally don't
// need this file. Use it only if you are integrating VidGrab's HTTP API into
// your own native (C++) program.

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <curl/curl.h>

static const char* BASE_URL = "https://videoyt.onrender.com";

// Collect response body into a std::string.
static size_t write_cb(char* ptr, size_t size, size_t nmemb, void* userdata) {
    auto* out = static_cast<std::string*>(userdata);
    out->append(ptr, size * nmemb);
    return size * nmemb;
}

// Send a request and return the response body. method = "GET" or "POST".
static std::string request(const std::string& url, const std::string& method,
                           const std::string& json_body) {
    CURL* curl = curl_easy_init();
    if (!curl) return "";

    std::string resp;
    curl_easy_setopt(curl, CURLOPT_URL, url.c_str());
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, write_cb);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, &resp);
    curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, 1L);
    curl_easy_setopt(curl, CURLOPT_TIMEOUT, 60L);

    struct curl_slist* headers = nullptr;
    headers = curl_slist_append(headers, "Content-Type: application/json");
    headers = curl_slist_append(headers, "Accept: application/json");
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);

    if (method == "POST") {
        curl_easy_setopt(curl, CURLOPT_POSTFIELDS, json_body.c_str());
    }

    CURLcode rc = curl_easy_perform(curl);
    if (rc != CURLE_OK) {
        fprintf(stderr, "curl error: %s\n", curl_easy_strerror(rc));
    }
    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);
    return resp;
}

int main(int argc, char** argv) {
    const char* yt_url =
        (argc > 1) ? argv[1] : "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

    // 1) Get metadata + download options.
    std::string body = std::string("{\"url\":\"") + yt_url + "\"}";
    std::string meta =
        request(std::string(BASE_URL) + "/api/download", "POST", body);
    printf("METADATA:\n%s\n\n", meta.c_str());

    // 2) The metadata JSON contains downloadLinks[].url — each is a stream URL
    //    (e.g. /api/stream?url=...&quality=720). Follow one to get the file.
    //    Here we just print it; in a real app, parse JSON (nlohmann/json) and
    //    download the chosen link with another GET, writing bytes to a file.

    // 3) Example: list a channel's videos.
    std::string ch = std::string("{\"url\":\"https://www.youtube.com/@speedDeep\"}");
    std::string list = request(std::string(BASE_URL) + "/api/channel", "POST", ch);
    printf("CHANNEL:\n%s\n", list.c_str());
    return 0;
}

// ---------------------------------------------------------------------------
// VidGrab HTTP API reference (call these from any language):
//
//   POST /api/download    body: {"url":"<youtube url>"}
//       -> { title, channel, thumbnail, videoUrl, downloadLinks:[{quality,url,format,size}] }
//
//   GET  /api/stream?url=<encoded yt url>&quality=720|480|360|1080&mode=video|audio
//       -> binary MP4 (or MP3 if mode=audio). On serverless hosts this may
//          302-redirect to a direct download link.
//
//   POST /api/channel     body: {"url":"<channel url or @handle>"}
//       -> { channel, count, videos:[{id,title,url,thumbnail}] }
//
//   GET  /api/channel-zip?url=<encoded channel>&count=10&height=720
//       -> application/zip containing the downloaded videos
//
//   GET  /api/health      -> { ok: true }
// ---------------------------------------------------------------------------
