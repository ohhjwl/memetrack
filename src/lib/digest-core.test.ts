import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDigest, cleanDigestHour, digestDue, digestKey, hourLabel, localHourForUtc, utcHourForLocal } from "./digest-core.ts";

const at = (iso: string) => Date.parse(iso);

test("digestDue covers the chosen hour and two after, nothing before", () => {
  assert.equal(digestDue(13, at("2026-12-20T12:59:00Z")), false);
  assert.equal(digestDue(13, at("2026-12-20T13:00:00Z")), true);
  assert.equal(digestDue(13, at("2026-12-20T15:59:00Z")), true);
  assert.equal(digestDue(13, at("2026-12-20T16:00:00Z")), false);
});

test("digestDue and digestKey wrap past midnight and keep one key per window", () => {
  assert.equal(digestDue(23, at("2026-12-21T01:30:00Z")), true);
  assert.equal(digestKey(23, at("2026-12-20T23:10:00Z")), "digest:2026-12-20");
  assert.equal(digestKey(23, at("2026-12-21T01:30:00Z")), "digest:2026-12-20");
  assert.equal(digestKey(13, at("2026-12-21T13:00:00Z")), "digest:2026-12-21");
});

test("cleanDigestHour", () => {
  assert.equal(cleanDigestHour(8), 8);
  assert.equal(cleanDigestHour("9"), 9);
  assert.equal(cleanDigestHour(24), 13);
  assert.equal(cleanDigestHour(-1), 13);
  assert.equal(cleanDigestHour("x", 7), 7);
});

test("local and UTC hours convert both ways (Chicago winter = UTC-6, offset +360)", () => {
  assert.equal(utcHourForLocal(8, 360), 14);
  assert.equal(localHourForUtc(14, 360), 8);
  assert.equal(utcHourForLocal(20, 360), 2);
  assert.equal(localHourForUtc(2, 360), 20);
  assert.equal(utcHourForLocal(9, -60), 8);
});

test("hourLabel", () => {
  assert.equal(hourLabel(0), "12:00 AM");
  assert.equal(hourLabel(13), "1:00 PM");
  assert.equal(hourLabel(12), "12:00 PM");
});

test("buildDigest returns null when there is nothing personal", () => {
  assert.equal(buildDigest({ movers: [], watchCount: 0, flags: [], paper: null, season: { number: 3, msLeft: 1000 } }), null);
});

test("buildDigest lists top movers, flags, the book and the season", () => {
  const note = buildDigest({
    movers: [
      { symbol: "WIF", change: 12.04 },
      { symbol: "BONK", change: -31.2 },
      { symbol: "POPCAT", change: 3 },
      { symbol: "MEW", change: 0.5 },
    ],
    watchCount: 4,
    flags: [
      { symbol: "RUGGY", kind: "drain" },
      { symbol: "RUGGY", kind: "drain" },
      { symbol: "DEVX", kind: "dev-sell" },
    ],
    paper: { equity: 10432.4, realized24h: 120.5, sells24h: 3, open: 4 },
    season: { number: 3, msLeft: 2 * 86_400_000 + 4 * 3_600_000 },
  });
  assert.ok(note);
  assert.equal(note.title, "Your MemeTrack daily digest");
  assert.deepEqual(note.body.split("\n"), [
    "Watchlist: BONK -31.2%, WIF +12.0%, POPCAT +3.0% (24h)",
    "Rug flags (24h): RUGGY liquidity drained, DEVX dev sold",
    "Paper book: $10,432 · closed +$120.50 (3 sells) · 4 open",
    "Season 3 ends in 2d 4h",
  ]);
});

test("buildDigest handles an unpriced watchlist and a quiet book", () => {
  const note = buildDigest({ movers: [], watchCount: 2, flags: [], paper: { equity: 10000, realized24h: 0, sells24h: 0, open: 0 }, season: null });
  assert.ok(note);
  assert.equal(note.body, "Watchlist: 2 coins, no prices right now\nPaper book: $10,000 · no closed trades · 0 open");
});

test("half-hour time zones read back the hour that was picked", () => {
  for (const offset of [-330, -345, 210, -570]) {
    for (const hour of [7, 8, 9, 12, 18, 21]) assert.equal(localHourForUtc(utcHourForLocal(hour, offset), offset), hour, `offset ${offset} hour ${hour}`);
  }
});
