/**
 * Pure helpers for robots.txt and sitemap.xml (tests in seo-core.test.ts).
 * The site keeps the trading desk, settings and API out of search; the landing page,
 * plans, docs, status, legal pages and public trader profiles are listed.
 */

export type SitemapEntry = { path: string; changefreq?: "hourly" | "daily" | "weekly" | "monthly"; priority?: number; lastmod?: string };

/** Public pages, in the order search engines should see them. */
export const PUBLIC_PAGES: SitemapEntry[] = [
  { path: "/", changefreq: "daily", priority: 1 },
  { path: "/app", changefreq: "hourly", priority: 0.9 },
  { path: "/pricing", changefreq: "weekly", priority: 0.7 },
  { path: "/developers", changefreq: "weekly", priority: 0.6 },
  { path: "/status", changefreq: "hourly", priority: 0.4 },
  { path: "/terms", changefreq: "monthly", priority: 0.2 },
  { path: "/privacy", changefreq: "monthly", priority: 0.2 },
  { path: "/risk", changefreq: "monthly", priority: 0.2 },
];

/** Paths crawlers should skip: private, per-user or machine endpoints. */
export const DISALLOW = ["/api/", "/login", "/r/", "/embed/"];

export function cleanOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, "");
}

export function robotsTxt(origin: string): string {
  const lines = ["User-agent: *", "Allow: /", ...DISALLOW.map((p) => `Disallow: ${p}`), "", `Sitemap: ${cleanOrigin(origin)}/sitemap.xml`, ""];
  return lines.join("\n");
}

const XML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };

export function xmlEscape(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch]);
}

/** Public trader profile ids are 12 hex characters (same rule as `isPublicId`); anything else is dropped. */
export function traderEntries(ids: string[], max = 200): SitemapEntry[] {
  const seen = new Set<string>();
  const out: SitemapEntry[] = [];
  for (const id of ids) {
    if (!/^[0-9a-f]{12}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ path: `/s/${id}`, changefreq: "daily", priority: 0.5 });
    if (out.length >= max) break;
  }
  return out;
}

export function sitemapXml(origin: string, entries: SitemapEntry[]): string {
  const base = cleanOrigin(origin);
  const urls = entries.map((e) => {
    const parts = [`<loc>${xmlEscape(base + e.path)}</loc>`];
    if (e.lastmod) parts.push(`<lastmod>${xmlEscape(e.lastmod)}</lastmod>`);
    if (e.changefreq) parts.push(`<changefreq>${e.changefreq}</changefreq>`);
    if (e.priority != null) parts.push(`<priority>${Math.min(1, Math.max(0, e.priority)).toFixed(1)}</priority>`);
    return `  <url>${parts.join("")}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
