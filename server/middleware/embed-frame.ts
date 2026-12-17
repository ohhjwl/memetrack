/**
 * Widget pages under /embed/ are made to sit in other sites' iframes. The site-wide route rule
 * (vite.config.ts) refuses framing everywhere, so the desk, which asks wallets to sign, can't be
 * clickjacked; this lifts that for /embed/ only. Those pages show public numbers and links that
 * open in a new tab, nothing to sign or type.
 *
 * Route-rule headers are merged over the handler's response at the very end (h3's
 * prepareResponse), so they are changed here, on the event, after the handler ran.
 */
interface EmbedEvent {
  url: URL;
  res: { headers: Headers };
}

export default async function embedFrame(event: EmbedEvent, next: () => unknown) {
  const result = await next();
  if (event.url.pathname.startsWith("/embed/")) {
    event.res.headers.delete("x-frame-options");
    event.res.headers.set("content-security-policy", "frame-ancestors *; base-uri 'self'; object-src 'none'");
    // The site-wide report-only policy says frame-ancestors 'none', which would report every
    // widget a site embeds. Widgets don't run the desk's scripts, so they go without it.
    event.res.headers.delete("content-security-policy-report-only");
  }
  return result;
}
