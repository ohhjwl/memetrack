import assert from "node:assert/strict";
import test from "node:test";
import { filterCommands, parseRecent, pushRecent, rankCoins, scoreMatch, type PaletteCommand } from "./command-palette-core.ts";

const commands: PaletteCommand[] = [
  { id: "paper", label: "Portfolio", group: "Go to", keywords: "paper pnl positions", shortcut: "P" },
  { id: "wallets", label: "Wallets", group: "Go to", keywords: "wallet tracker" },
  { id: "settings", label: "Settings", group: "Go to" },
  { id: "layout", label: "Customize layout", group: "Actions", shortcut: "L" },
];

test("scoreMatch orders whole, prefix, word start, inside and in-order matches", () => {
  const whole = scoreMatch("wif", "WIF");
  const prefix = scoreMatch("wi", "WIF");
  const word = scoreMatch("cat", "Big Cat");
  const inside = scoreMatch("ig", "Big Cat");
  const order = scoreMatch("pfl", "Portfolio");
  assert.ok(whole > prefix && prefix > word && word > inside && inside > order && order > 0);
  assert.equal(scoreMatch("xyz", "Portfolio"), 0);
  assert.equal(scoreMatch("zz", "Portfolio"), 0);
  assert.equal(scoreMatch("", "anything") > 0, true);
});

test("scoreMatch ignores case and accents", () => {
  assert.ok(scoreMatch("PEPE", "pépé") > 0);
});

test("filterCommands matches labels and keywords and keeps order for an empty query", () => {
  assert.deepEqual(filterCommands(commands, "").map((c) => c.id), ["paper", "wallets", "settings", "layout"]);
  assert.deepEqual(filterCommands(commands, "pnl").map((c) => c.id), ["paper"]);
  assert.equal(filterCommands(commands, "set")[0].id, "settings");
  assert.deepEqual(filterCommands(commands, "nothing here"), []);
});

const coins = [
  { id: "solana:a", symbol: "WIF", name: "dogwifhat", marketCap: 2_000_000_000 },
  { id: "solana:b", symbol: "WIFI", name: "Wifi Coin", marketCap: 50_000 },
  { id: "base:c", symbol: "BRETT", name: "Brett", marketCap: 900_000_000 },
  { id: "solana:d", symbol: "CAT", name: "Big Cat", marketCap: 10_000 },
];

test("rankCoins puts the exact ticker first and accepts a leading $", () => {
  assert.equal(rankCoins(coins, "wif", [])[0].id, "solana:a");
  assert.equal(rankCoins(coins, "$wif", [])[0].id, "solana:a");
  assert.deepEqual(rankCoins(coins, "wif", []).map((c) => c.id), ["solana:a", "solana:b"]);
});

test("rankCoins matches names and lifts recently opened coins", () => {
  assert.deepEqual(rankCoins(coins, "cat", []).map((c) => c.id), ["solana:d"]);
  // Same text score, the recent one wins over the bigger market cap.
  const twins = [
    { id: "x1", symbol: "DOGE1", name: "a", marketCap: 9e9 },
    { id: "x2", symbol: "DOGE2", name: "b", marketCap: 1 },
  ];
  assert.equal(rankCoins(twins, "doge", ["x2"])[0].id, "x2");
});

test("rankCoins with no query lists recent coins newest first and skips ones that are gone", () => {
  assert.deepEqual(rankCoins(coins, "", ["base:c", "gone", "solana:a"]).map((c) => c.id), ["base:c", "solana:a"]);
  assert.deepEqual(rankCoins(coins, "  ", []), []);
  assert.equal(rankCoins(coins, "", ["base:c", "solana:a", "solana:b"], 2).length, 2);
});

test("pushRecent moves a coin to the front without repeats and caps the list", () => {
  assert.deepEqual(pushRecent(["a", "b", "c"], "b"), ["b", "a", "c"]);
  assert.deepEqual(pushRecent(["a", "b", "c"], "d", 3), ["d", "a", "b"]);
  assert.deepEqual(pushRecent(["a"], ""), ["a"]);
});

test("parseRecent survives bad storage", () => {
  assert.deepEqual(parseRecent(null), []);
  assert.deepEqual(parseRecent("nope"), []);
  assert.deepEqual(parseRecent('{"a":1}'), []);
  assert.deepEqual(parseRecent('["a",3,"","b"]'), ["a", "b"]);
  assert.equal(parseRecent(JSON.stringify(Array.from({ length: 30 }, (_, i) => `c${i}`))).length, 8);
});

test("palette commands have unique ids", async () => {
  const { PALETTE_COMMANDS } = await import("./command-palette-core.ts");
  assert.equal(new Set(PALETTE_COMMANDS.map((c) => c.id)).size, PALETTE_COMMANDS.length);
});
