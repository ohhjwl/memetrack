import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_CONTROLS, buildControls, cleanLine, cleanLink, noticeId, parseControls, pauseMessage } from "./site-controls-core.ts";

test("clean line", () => {
  assert.equal(cleanLine("  hi\n<b>there</b>  ", 50), "hi b there /b");
  assert.equal(cleanLine("x".repeat(300), 10), "x".repeat(10));
  assert.equal(cleanLine(5, 10), "");
});

test("clean link", () => {
  assert.equal(cleanLink("https://x.com/memetrack"), "https://x.com/memetrack");
  assert.equal(cleanLink("/pricing?x=1"), "/pricing?x=1");
  assert.equal(cleanLink("//evil.com"), "");
  assert.equal(cleanLink("javascript:alert(1)"), "");
  assert.equal(cleanLink("http://plain.com"), "");
  assert.equal(cleanLink(""), "");
});

test("round trip", () => {
  const raw = buildControls({ text: "Launch day! Free $10k paper", tone: "good", link: "/pricing", walletPaused: true, pauseReason: "Jupiter is down" }, new Date("2026-12-10T00:00:00Z"));
  const c = parseControls(raw);
  assert.equal(c.notice?.text, "Launch day! Free $10k paper");
  assert.equal(c.notice?.tone, "good");
  assert.equal(c.notice?.link, "/pricing");
  assert.equal(c.notice?.id, noticeId("Launch day! Free $10k paper", "good"));
  assert.equal(c.walletPaused, true);
  assert.equal(c.updatedAt, "2026-12-10T00:00:00.000Z");
  assert.equal(pauseMessage(c), "Wallet trading is paused: Jupiter is down");
});

test("empty and bad values", () => {
  assert.deepEqual(parseControls(undefined), NO_CONTROLS);
  assert.deepEqual(parseControls("{nope"), NO_CONTROLS);
  const c = parseControls(buildControls({ text: "   ", tone: "loud", walletPaused: "yes" }));
  assert.equal(c.notice, null);
  assert.equal(c.walletPaused, false);
  assert.equal(pauseMessage(c), "Wallet trading is paused for a moment");
  assert.equal(parseControls(JSON.stringify({ notice: { text: "x", tone: "loud" } })).notice?.tone, "info");
});

test("notice id follows text", () => {
  assert.notEqual(noticeId("a", "info"), noticeId("b", "info"));
  assert.notEqual(noticeId("a", "info"), noticeId("a", "warn"));
  assert.equal(noticeId("a", "info"), noticeId("a", "info"));
});
