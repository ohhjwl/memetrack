import { test } from "node:test";
import assert from "node:assert/strict";
import { PUBLIC_PAGES, robotsTxt, sitemapXml, traderEntries, xmlEscape } from "./seo-core.ts";

test("robots points at the sitemap and hides private paths", () => {
  const txt = robotsTxt("https://www.memetrack.lol/");
  assert.match(txt, /^User-agent: \*$/m);
  assert.match(txt, /^Disallow: \/api\/$/m);
  assert.match(txt, /^Sitemap: https:\/\/www\.memetrack\.lol\/sitemap\.xml$/m);
});

test("sitemap lists pages with absolute urls", () => {
  const xml = sitemapXml("https://x.test", PUBLIC_PAGES);
  assert.match(xml, /^<\?xml version="1.0"/);
  assert.match(xml, /<loc>https:\/\/x\.test\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/x\.test\/pricing<\/loc>/);
  assert.equal((xml.match(/<url>/g) ?? []).length, PUBLIC_PAGES.length);
});

test("priority is clamped and formatted", () => {
  const xml = sitemapXml("https://x.test", [{ path: "/a", priority: 3 }]);
  assert.match(xml, /<priority>1\.0<\/priority>/);
});

test("trader entries drop bad and repeated ids and cap the list", () => {
  const out = traderEntries(["0123456789ab", "0123456789ab", "../x", "<script>", "ABCDEF012345", "fedcba987654", "aaaaaaaaaaaa"], 2);
  assert.deepEqual(out.map((e) => e.path), ["/s/0123456789ab", "/s/fedcba987654"]);
});

test("xml escaping", () => {
  assert.equal(xmlEscape(`a&b<c>"d'`), "a&amp;b&lt;c&gt;&quot;d&apos;");
});
