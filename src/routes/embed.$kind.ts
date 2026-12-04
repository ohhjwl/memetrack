import { createFileRoute } from "@tanstack/react-router";
import { parseWidget, type WidgetOptions } from "@/lib/public-api-core";

/**
 * `/embed/coin?coin=solana:<mint>`, `/embed/leaderboard?rows=5&window=7d`, `/embed/trending`:
 * a bare page holding one widget, for sites that can only paste an <iframe>. It loads the same
 * /embed.js as the script snippet. These pages (and only these) may be framed by any site:
 * they show public numbers and links, never a wallet prompt (see server/middleware/embed-frame.ts).
 */

function esc(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function page(options: WidgetOptions | null) {
  const attrs = options
    ? [
        `data-memetrack="${options.kind}"`,
        options.coin ? `data-coin="${esc(options.coin)}"` : "",
        `data-rows="${options.rows}"`,
        `data-window="${options.window}"`,
        `data-theme="${options.theme}"`,
      ]
        .filter(Boolean)
        .join(" ")
    : "";
  const body = options
    ? `<div ${attrs}></div>\n<script src="/embed.js" async></script>`
    : `<p style="font:14px Inter,system-ui,sans-serif;color:#858d9b;padding:16px">Unknown widget. See <a style="color:#c8f169" href="/developers" target="_blank" rel="noopener">memetrack.lol/developers</a>.</p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>MemeTrack widget</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Bricolage+Grotesque:opsz,wght@12..96,700&display=swap">
<style>html,body{margin:0;padding:0;background:transparent}[data-memetrack]{max-width:none}</style>
</head>
<body>
${body}
</body>
</html>`;
}

export const Route = createFileRoute("/embed/$kind")({
  server: {
    handlers: {
      GET: ({ request, params }) => {
        const url = new URL(request.url);
        const options = parseWidget(String(params.kind ?? ""), url.searchParams);
        return new Response(page(options), {
          status: options ? 200 : 404,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "public, max-age=300",
            "Vercel-CDN-Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
          },
        });
      },
    },
  },
});
