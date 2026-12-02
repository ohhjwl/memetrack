import { test } from "node:test";
import assert from "node:assert/strict";
import {
  asFraction,
  BOARD_SIZE,
  cleanPlatformInput,
  copyTopUrl,
  parseCopyTop,
  parseTracker,
  safeProfileUrl,
  trackerUrl,
} from "./platform-board-core.ts";

const W1 = "3azG8rmtPnNUz77a6UqBKt1ykpk3JQpLLNTaoXW31b34";
const W2 = "2dn92eAZjD1sBqA5kGbxqqqZ6r3wpWtjymLMzP6itzqD";

// Shape copied from a real copy.top /v1/traders answer (2026-12-02).
const copyTop = {
  window: "7d",
  sort: "total",
  traders: [
    {
      handle: "kinggogo",
      name: "kevin888",
      platforms: ["fomo"],
      pnl: 63512,
      realized: 63512,
      unrealized: 0,
      roi: 0.114,
      winRate: 0.36,
      closed: 95,
      badges: [{ label: "flipper", tone: "loss" }],
      url: "https://copy.top/t/kinggogo?utm_source=mcp&utm_campaign=get_leaderboard",
    },
    {
      handle: "pf_f9045ce29171",
      name: "nevets7x",
      platforms: ["pumpfun"],
      pnl: 79606,
      realized: 24281,
      unrealized: 55325,
      roi: 0.323,
      winRate: 0.37,
      closed: 575,
      badges: [],
      url: "https://copy.top/t/pf_f9045ce29171",
    },
    { handle: "both", name: "", platforms: ["fomo", "pumpfun"], realized: 90000, url: "https://evil.example/t/both" },
    { handle: "nope", platforms: ["pumpfun"], realized: "x" },
  ],
};

test("copy.top rows split by platform and rank by realized P&L", () => {
  const pump = parseCopyTop(copyTop, "pumpfun");
  assert.deepEqual(
    pump.map((row) => [row.rank, row.name, row.realized]),
    [
      [1, "both", 90000],
      [2, "nevets7x", 24281],
    ],
  );
  assert.equal(pump[1].total, 79606);
  assert.equal(pump[1].trades, 575);
  assert.equal(pump[1].wallet, null);
  // Off-site links are replaced with the copy.top profile.
  assert.equal(pump[0].url, "https://copy.top/t/both");

  const fomo = parseCopyTop(copyTop, "fomo");
  assert.deepEqual(
    fomo.map((row) => row.name),
    ["both", "kevin888"],
  );
  assert.equal(fomo[1].tag, "flipper");
  assert.equal(fomo[1].url, "https://copy.top/t/kinggogo", "tracking params dropped");
  assert.equal(parseCopyTop(copyTop, "axiom").length, 0);
  assert.equal(parseCopyTop(null, "fomo").length, 0);
});

test("Solana Tracker rows keep wallets and work out ROI from invested", () => {
  const rows = parseTracker({
    traders: [
      { wallet: W2, period: { realized: 1200 }, invested: 10000, winRate: 55, counts: { trades: 40 }, identity: null },
      { wallet: W1, period: { realized: 3630000, roi: 7 }, winRate: 0.81, counts: { trades: 549500 }, identity: { name: "Big wallet" } },
      { wallet: "not-a-wallet", period: { realized: 9e9 } },
      { wallet: W1, period: { realized: 1 } },
    ],
  });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, "Big wallet");
  assert.equal(rows[0].wallet, W1);
  assert.equal(rows[0].roi, 0.07);
  assert.equal(rows[0].winRate, 0.81);
  assert.equal(rows[1].name, "2dn9…tzqD");
  assert.equal(rows[1].roi, 0.12);
  assert.equal(rows[1].winRate, 0.55);
  assert.equal(rows[1].url, `https://www.solanatracker.io/wallet/${W2}`);
});

test("boards are capped", () => {
  const traders = Array.from({ length: 80 }, (_, i) => ({ handle: `t${i}`, platforms: ["fomo"], realized: i }));
  const rows = parseCopyTop({ traders }, "fomo");
  assert.equal(rows.length, BOARD_SIZE);
  assert.equal(rows[0].realized, 79);
});

test("inputs and urls", () => {
  assert.deepEqual(cleanPlatformInput({ platform: "axiom", window: "30d" }), { platform: "axiom", window: "30d" });
  assert.deepEqual(cleanPlatformInput({ platform: "gmgn", window: "1y" }), { platform: "pumpfun", window: "7d" });
  assert.deepEqual(cleanPlatformInput(null), { platform: "pumpfun", window: "7d" });
  assert.match(copyTopUrl("fomo", "30d", true), /platform=fomo/);
  assert.doesNotMatch(copyTopUrl("fomo", "30d", false), /platform=/);
  assert.match(trackerUrl("30d"), /platform=axiom.*days=30/);
  assert.equal(asFraction(37), 0.37);
  assert.equal(asFraction(0.37), 0.37);
  assert.equal(asFraction("x"), null);
  assert.equal(safeProfileUrl("javascript:alert(1)", "copy.top", "f"), "f");
  assert.equal(safeProfileUrl("http://copy.top/t/a", "copy.top", "f"), "f");
});
