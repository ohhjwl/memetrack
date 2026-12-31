import { test } from "node:test";
import assert from "node:assert/strict";
import { fillKey, paperTrades, walletTrades } from "./portfolio-analytics-core.ts";
import {
  cleanEntry,
  cleanTag,
  cleanTags,
  customTags,
  editedEntry,
  fillTargets,
  habitStats,
  headlines,
  isBlank,
  journalRows,
  matchesSearch,
  mergeEntries,
  missingSnapshots,
  spotHabits,
  type JournalEntries,
  type JournalEntry,
} from "./trade-journal-core.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 11, 1, 12);
const utcHour = (time: number) => new Date(time).getUTCHours();

const fill = (id: string, side: "buy" | "sell", time: number, qty: number, usd: number, pnl = 0, tokenId = "sol:a", source = "quick") => ({
  id, side, time, tokenId, symbol: tokenId.slice(4).toUpperCase(), price: usd / qty, usd, qty, pnl, source,
});
const entry = (key: string, tags: string[], note = "", at = 1): JournalEntry => ({ key, tags, note, trade: null, at });
const book = (...rows: JournalEntry[]): JournalEntries => Object.fromEntries(rows.map((row) => [row.key, row]));

test("tags are tidied, de-duplicated and capped", () => {
  assert.equal(cleanTag("  #fomo "), "FOMO");
  assert.equal(cleanTag("my   setup"), "my setup");
  assert.equal(cleanTag(5), "");
  assert.deepEqual(cleanTags(["fomo", "FOMO", "", "x"]), ["FOMO", "x"]);
  assert.equal(cleanTags(Array.from({ length: 20 }, (_, i) => `t${i}`)).length, 8);
});

test("entries from outside are checked", () => {
  assert.equal(cleanEntry({ key: "nope" }), null);
  assert.equal(cleanEntry({ key: "p:a b" }), null);
  const row = cleanEntry({ key: "p:1", tags: "x", note: "a".repeat(2000), at: NaN, trade: { side: "sell", tokenId: "sol:a", time: 5, pnl: Infinity, buys: ["p:0", 4], spotted: ["oversize", "bogus"] } });
  assert.equal(row?.note.length, 1000);
  assert.equal(row?.at, 0);
  assert.equal(row?.trade?.pnl, null);
  assert.deepEqual(row?.trade?.buys, ["p:0"]);
  assert.deepEqual(row?.trade?.spotted, ["oversize"]);
});

test("a wallet swap keeps its key when the chain copy replaces the device copy", () => {
  assert.equal(fillKey("wallet", { id: "123-abc", signature: "SIG" }), fillKey("wallet", { id: "c:SIG", signature: "SIG" }));
});

test("a sell carries the tags of the buys it sold, and only those", () => {
  const trades = paperTrades([
    fill("b1", "buy", T0, 100, 100),
    fill("s1", "sell", T0 + HOUR, 100, 50, -50),
    fill("b2", "buy", T0 + 2 * HOUR, 100, 100),
    fill("s2", "sell", T0 + 3 * HOUR, 100, 150, 50),
  ]);
  const rows = journalRows(trades, book(entry("p:b1", ["FOMO"], "chased"), entry("p:s1", ["fomo", "Panic sold"])));
  assert.deepEqual(rows.map((row) => row.key), ["p:s2", "p:s1"]);
  assert.deepEqual(rows[0].tags, []);
  assert.deepEqual(rows[1].tags, ["fomo", "Panic sold"]); // no repeat of FOMO
  assert.deepEqual(rows[1].buyNotes, ["chased"]);
});

test("wallet sells link to their buys too", () => {
  const w = (id: string, side: "buy" | "sell", time: number, price: number, usd: number) => ({ id, side, time, wallet: "W", tokenId: "sol:a", symbol: "A", price, usd, signature: `sig${id}` });
  const rows = journalRows(walletTrades([w("1", "buy", T0, 1, 100), w("2", "sell", T0 + HOUR, 2, 200)]), book(entry("w:sig1", ["Planned"])));
  assert.deepEqual(rows[0].tags, ["Planned"]);
  assert.equal(rows[0].trade.pnl, 100);
});

test("journaled trades survive without the fills", () => {
  const trades = paperTrades([fill("b1", "buy", T0, 100, 100), fill("s1", "sell", T0 + HOUR, 100, 50, -50)]);
  const entries = book(entry("p:b1", ["FOMO"]));
  const saved = missingSnapshots(journalRows(trades, entries), entries);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].at, T0 + HOUR); // older than any real edit
  assert.equal(isBlank(saved[0]), false);
  const later = { ...entries, ...book(...saved) };
  assert.deepEqual(missingSnapshots(journalRows(trades, later), later), []);
  const rows = journalRows([], later);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].trade.pnl, -50);
  assert.deepEqual(rows[0].tags, ["FOMO"]);
  // the buy's words are gone: the leftover snapshot stays quiet
  assert.equal(journalRows([], book(...saved)).length, 0);
});

test("spots buying after a loss, averaging down and time of day", () => {
  const trades = paperTrades([
    fill("b1", "buy", T0, 100, 100),
    fill("s1", "sell", T0 + HOUR, 100, 50, -50),
    fill("b2", "buy", T0 + HOUR + 10 * MIN, 100, 100, 0, "sol:b"),
    fill("b3", "buy", T0 + 2 * HOUR, 100, 60, 0, "sol:b"),
    fill("s2", "sell", T0 + 8 * HOUR, 200, 100, -60, "sol:b", "sl"),
    fill("b4", "buy", T0 + 9 * HOUR, 100, 100, 0, "sol:c", "copy"),
    fill("s3", "sell", T0 + 10 * HOUR, 100, 120, 20, "sol:c", "tp"),
  ]);
  const found = spotHabits(trades, utcHour);
  assert.deepEqual(found.get("p:s1"), ["afternoon"]);
  assert.deepEqual(found.get("p:s2"), ["after-loss", "avg-down", "afternoon", "stopped"]);
  assert.deepEqual(found.get("p:s3"), ["copied", "evening", "took-profit"]);
});

test("oversize compares with earlier positions only, counting partial sells once", () => {
  const fills: ReturnType<typeof fill>[] = [];
  for (let i = 0; i < 5; i += 1) {
    fills.push(fill(`b${i}`, "buy", T0 + i * 24 * HOUR, 100, 100, 0, `sol:${i}`), fill(`s${i}`, "sell", T0 + i * 24 * HOUR + HOUR, 100, 110, 10, `sol:${i}`));
  }
  fills.push(fill("big", "buy", T0 + 200 * HOUR, 100, 250, 0, "sol:big"));
  fills.push(fill("x1", "sell", T0 + 201 * HOUR, 50, 130, 5, "sol:big"), fill("x2", "sell", T0 + 202 * HOUR, 50, 130, 5, "sol:big"));
  const found = spotHabits(paperTrades(fills), utcHour);
  assert.ok(found.get("p:x1")?.includes("oversize"));
  assert.ok(found.get("p:x2")?.includes("oversize"));
  assert.ok(!found.get("p:s4")?.includes("oversize"));
});

test("habit totals, and headlines that need enough trades", () => {
  const fills: ReturnType<typeof fill>[] = [];
  const entries: JournalEntries = {};
  const add = (id: string, pnl: number, tag?: string) => {
    fills.push(fill(`b${id}`, "buy", T0, 100, 100, 0, `sol:${id}`), fill(`s${id}`, "sell", T0 + HOUR, 100, 100 + pnl, pnl, `sol:${id}`));
    if (tag) entries[`p:s${id}`] = entry(`p:s${id}`, [tag]);
  };
  add("1", -20, "FOMO"); add("2", -30, "FOMO"); add("3", 5, "FOMO");
  add("4", 40, "Planned"); add("5", 50, "Planned"); add("6", -10, "Planned");
  add("7", 500, "Lucky");
  const stats = habitStats(journalRows(paperTrades(fills), entries), "tag");
  assert.deepEqual(stats.map((row) => row.label), ["Lucky", "Planned", "FOMO"]);
  const fomo = stats[2];
  assert.equal(fomo.trades, 3);
  assert.equal(fomo.pnl, -45);
  assert.equal(fomo.avg, -15);
  assert.equal(fomo.others, 145);
  assert.equal(Math.round(fomo.winRate), 33);
  const { best, worst } = headlines(stats);
  assert.equal(worst?.label, "FOMO");
  assert.equal(best, null); // one lucky trade is too few, and Planned does worse than the rest
});

test("stop losses are never the headline", () => {
  const stats = habitStats([], "tag");
  assert.deepEqual(headlines(stats), { best: null, worst: null });
  const base = { id: "stopped", label: "Stop loss hit", kind: "spotted" as const, outcome: true, trades: 9, wins: 0, winRate: 0, pnl: -90, avg: -10, others: 5 };
  assert.equal(headlines([base]).worst, null);
});

test("merge keeps unsent edits, takes newer ones, and drops what was removed elsewhere", () => {
  const local = { entries: book(entry("p:1", ["mine"], "", 10), entry("p:2", ["old"], "", 1), entry("p:3", ["gone"], "", 1)), pending: ["p:1", "p:2"] };
  const out = mergeEntries([entry("p:1", ["theirs"], "", 5), entry("p:2", ["newer"], "", 9)], local);
  assert.deepEqual(out.entries["p:1"].tags, ["mine"]);
  assert.deepEqual(out.entries["p:2"].tags, ["newer"]);
  assert.equal(out.entries["p:3"], undefined);
  assert.deepEqual(out.pending, ["p:1"]);
});

test("clearing an entry leaves nothing, unless its buy still has a tag", () => {
  const fills = [fill("s1", "sell", T0 + HOUR, 100, 50, -50), fill("b1", "buy", T0, 100, 100)];
  const [sell, buy] = fillTargets("paper", fills, paperTrades(fills));
  assert.equal(sell.trade.pnl, -50);
  assert.equal(buy.trade.side, "buy");
  assert.equal(isBlank(editedEntry(sell, [], " ", {})), true);
  assert.equal(isBlank(editedEntry(sell, [], "", book(entry("p:b1", ["FOMO"])))), false);
  assert.equal(isBlank(editedEntry(sell, ["x"], "", {})), false);
});

test("custom tags and search", () => {
  const entries = book(entry("p:1", ["FOMO", "scalp"]), entry("p:2", ["Scalp", "news"]));
  assert.deepEqual(customTags(entries), ["scalp", "news"]);
  const [row] = journalRows(paperTrades([fill("1", "sell", T0, 1, 1, 1)]), entries);
  assert.ok(matchesSearch(row, "SCAL"));
  assert.ok(!matchesSearch(row, "zzz"));
});

test("rounding dust from one trade doesn't pass its tags to the next", () => {
  const trades = paperTrades([
    fill("b1", "buy", T0, 100, 100),
    fill("s1", "sell", T0 + HOUR, 99.9999999, 50, -50),
    fill("b2", "buy", T0 + 2 * HOUR, 100, 100),
    fill("s2", "sell", T0 + 3 * HOUR, 100, 150, 50),
  ]);
  assert.deepEqual(trades[1].buys.map((buy) => buy.fill), ["p:b2"]);
});
