import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanNews, cleanNewsPath, cooldownLeft, hoursLabel, newsProblem, parseNewsLast, NEWS_BODY_MAX, NEWS_COOLDOWN_MS } from "./news-core.ts";

test("paths stay on site", () => {
  assert.equal(cleanNewsPath("/app?tab=portfolio"), "/app?tab=portfolio");
  assert.equal(cleanNewsPath("//evil.example"), "/app");
  assert.equal(cleanNewsPath("https://evil.example"), "/app");
  assert.equal(cleanNewsPath("/\\evil"), "/app");
  assert.equal(cleanNewsPath(""), "/app");
});

test("cleanNews squeezes lines and caps length", () => {
  const d = cleanNews({ title: "  Big\nnews\u0007 ", body: "x".repeat(400), path: "/seasons" });
  assert.equal(d.title, "Big news");
  assert.equal(d.body.length, NEWS_BODY_MAX);
  assert.equal(d.path, "/seasons");
});

test("newsProblem", () => {
  assert.equal(newsProblem(cleanNews({ title: "", body: "hello there" })), "Add a title.");
  assert.equal(newsProblem(cleanNews({ title: "Live", body: "hi" })), "Add a short message.");
  assert.equal(newsProblem(cleanNews({ title: "Live", body: "We're live!" })), "");
});

test("cooldown", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(cooldownLeft(null, now), 0);
  assert.equal(cooldownLeft({ id: "a", at: "2026-12-10T11:00:00Z", title: "" }, now), NEWS_COOLDOWN_MS - 3_600_000);
  assert.equal(cooldownLeft({ id: "a", at: "2026-12-08T11:00:00Z", title: "" }, now), 0);
  assert.equal(hoursLabel(NEWS_COOLDOWN_MS - 3_600_000), "23 hours");
  assert.equal(hoursLabel(1000), "1 hour");
});

test("parseNewsLast", () => {
  assert.deepEqual(parseNewsLast('{"id":"n1","at":"2026-12-10T00:00:00Z","title":"Hi"}'), { id: "n1", at: "2026-12-10T00:00:00Z", title: "Hi" });
  assert.equal(parseNewsLast("nope"), null);
  assert.equal(parseNewsLast('{"id":1}'), null);
  assert.equal(parseNewsLast(null), null);
});
