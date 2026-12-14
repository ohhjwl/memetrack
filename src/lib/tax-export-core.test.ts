import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeDisposals,
  csvCell,
  disposalsCsv,
  isLongTerm,
  paperLedger,
  summarize,
  summaryCsv,
  taxYears,
  tradesCsv,
  walletLedger,
  type LedgerFill,
} from "./tax-export-core.ts";

const DAY = 86_400_000;
const T0 = Date.UTC(2025, 0, 10, 12);

let n = 0;
const fill = (side: "buy" | "sell", time: number, qty: number, usd: number, extra: Partial<LedgerFill> = {}): LedgerFill => ({
  id: `f${(n += 1)}`,
  source: "wallet",
  wallet: "W1",
  time,
  side,
  tokenId: "solana:AAA",
  symbol: "AAA",
  qty,
  price: usd / qty,
  usd,
  feeUsd: 0,
  feeKnown: true,
  ...extra,
});

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test("FIFO sells the oldest coins first", () => {
  const ledger = [fill("buy", T0, 100, 100), fill("buy", T0 + DAY, 100, 300), fill("sell", T0 + 2 * DAY, 100, 250)];
  const { disposals, open } = computeDisposals(ledger, "fifo");
  assert.equal(disposals.length, 1);
  near(disposals[0].cost, 100);
  near(disposals[0].gain, 150);
  assert.equal(open.length, 1);
  near(open[0].cost, 300);
});

test("HIFO sells the dearest coins first", () => {
  const ledger = [fill("buy", T0, 100, 100), fill("buy", T0 + DAY, 100, 300), fill("sell", T0 + 2 * DAY, 100, 250)];
  const { disposals, open } = computeDisposals(ledger, "hifo");
  near(disposals[0].cost, 300);
  near(disposals[0].gain, -50);
  near(open[0].cost, 100);
});

test("average cost uses the pool's average and keeps it for what's left", () => {
  const ledger = [fill("buy", T0, 100, 100), fill("buy", T0 + DAY, 100, 300), fill("sell", T0 + 2 * DAY, 100, 250), fill("sell", T0 + 3 * DAY, 100, 100)];
  const { disposals, open } = computeDisposals(ledger, "average");
  near(disposals[0].cost, 200);
  near(disposals[1].cost, 200);
  near(disposals[1].gain, -100);
  assert.equal(open.length, 0);
});

test("fees: buy fee adds to cost, sell fee comes off proceeds", () => {
  const ledger = [fill("buy", T0, 10, 100, { feeUsd: 1 }), fill("sell", T0 + DAY, 10, 200, { feeUsd: 2 })];
  const [row] = computeDisposals(ledger).disposals;
  near(row.cost, 101);
  near(row.proceeds, 198);
  near(row.gain, 97);
});

test("a sell with no known buy is kept apart as missing basis", () => {
  const ledger = [fill("buy", T0, 50, 50), fill("sell", T0 + DAY, 100, 300)];
  const [row] = computeDisposals(ledger).disposals;
  near(row.cost, 50);
  near(row.gain, 100); // half the proceeds (150) minus 50
  near(row.missingQty, 50);
  near(row.missingProceeds, 150);
  const csv = disposalsCsv([row], { tz: "utc" });
  assert.match(csv, /UNKNOWN/);
  assert.match(csv, /Add your cost basis/);
});

test("selling a bit more than held (price rounding) closes the position with no missing basis", () => {
  const ledger = [fill("buy", T0, 100, 100), fill("sell", T0 + DAY, 103, 200)];
  const { disposals, open } = computeDisposals(ledger);
  assert.equal(disposals[0].missingProceeds, 0);
  near(disposals[0].proceeds, 200);
  near(disposals[0].gain, 100);
  assert.equal(open.length, 0);
});

test("basis is per wallet: a buy in one wallet doesn't cover a sell in another", () => {
  const ledger = [fill("buy", T0, 100, 100, { wallet: "W1" }), fill("sell", T0 + DAY, 100, 200, { wallet: "W2" })];
  const [row] = computeDisposals(ledger).disposals;
  assert.equal(row.parts.length, 0);
  near(row.missingProceeds, 200);
});

test("holding period: more than a year is long term, and a sell can split", () => {
  assert.equal(isLongTerm(T0, T0 + 365 * DAY), false);
  assert.equal(isLongTerm(T0, T0 + 367 * DAY), true);
  const ledger = [fill("buy", T0, 100, 100), fill("buy", T0 + 300 * DAY, 100, 100), fill("sell", T0 + 400 * DAY, 200, 400)];
  const [row] = computeDisposals(ledger).disposals;
  assert.equal(row.parts.length, 2);
  near(row.longGain, 100);
  near(row.shortGain, 100);
  const csv = disposalsCsv([row], { tz: "utc" });
  assert.match(csv, /,Long,/);
  assert.match(csv, /,Short,/);
});

test("summary groups by month or quarter, fills empty periods for a year, splits by wallet", () => {
  const ledger = [
    fill("buy", Date.UTC(2025, 0, 2), 100, 100),
    fill("sell", Date.UTC(2025, 1, 2), 50, 100),
    fill("sell", Date.UTC(2025, 4, 2), 50, 20, { feeUsd: 1 }),
    fill("buy", Date.UTC(2026, 0, 2), 10, 10, { wallet: "W2", feeUsd: 0.5 }),
    fill("sell", Date.UTC(2026, 0, 3), 10, 30, { wallet: "W2" }),
  ];
  const { disposals } = computeDisposals(ledger);
  assert.deepEqual(taxYears(disposals, "utc"), [2026, 2025]);
  const year = summarize(disposals, ledger, { year: 2025, group: "month", tz: "utc" });
  assert.equal(year.periods.length, 12);
  assert.equal(year.totals.sells, 2);
  near(year.totals.gain, 50 + (19 - 50));
  assert.equal(year.totals.wins, 1);
  assert.equal(year.totals.losses, 1);
  near(year.totals.fees, 1);
  const quarters = summarize(disposals, ledger, { year: 2025, group: "quarter", tz: "utc" });
  assert.deepEqual(
    quarters.periods.map((p) => p.label),
    ["Q1 2025", "Q2 2025", "Q3 2025", "Q4 2025"],
  );
  near(quarters.periods[0].gain, 50);
  const all = summarize(disposals, ledger, { year: null, group: "quarter", tz: "utc", walletLabel: (a) => `name-${a}` });
  assert.equal(all.byWallet.length, 2);
  assert.ok(all.byWallet.some((row) => row.label === "name-W2"));
  near(all.totals.fees, 1.5);
  assert.match(summaryCsv(all, { method: "fifo", year: null, group: "quarter" }), /All time/);
});

test("wallet ledger joins fees by signature and drops duplicates", () => {
  const rows = walletLedger(
    [
      { id: "c1", time: T0, side: "buy", wallet: "W1", tokenId: "solana:AAA", symbol: "AAA", price: 2, usd: 100, signature: "sig1" },
      { id: "d1", time: T0, side: "buy", wallet: "W1", tokenId: "solana:AAA", symbol: "AAA", price: 2, usd: 100, signature: "sig1" },
      { id: "c2", time: T0 + DAY, side: "sell", wallet: "W1", tokenId: "solana:AAA", symbol: "AAA", price: 3, usd: 150, signature: "sig2" },
    ],
    [{ signature: "sig1", platformFeeUsd: 0.5, networkFeeUsd: 0.01 }],
  );
  assert.equal(rows.length, 2);
  near(rows[0].feeUsd, 0.51);
  assert.equal(rows[0].feeKnown, true);
  assert.equal(rows[1].feeKnown, false);
  near(rows[0].qty, 50);
});

test("paper ledger uses the fill qty and has no fees", () => {
  const rows = paperLedger([
    { id: "b", time: T0, side: "buy", tokenId: "solana:AAA", symbol: "AAA", price: 1, usd: 100, qty: 100 },
    { id: "bad", time: 0, side: "buy", tokenId: "solana:AAA", symbol: "AAA", price: 1, usd: 100, qty: 100 },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, "paper");
  assert.equal(rows[0].feeKnown, true);
});

test("trades CSV lists every fill with realized P&L on sells, escaped", () => {
  const ledger = [fill("buy", T0, 100, 100, { symbol: 'A,"B' }), fill("sell", T0 + DAY, 100, 150, { symbol: 'A,"B', feeKnown: false })];
  const { disposals } = computeDisposals(ledger);
  const out = tradesCsv(ledger, disposals, { tz: "utc", walletLabel: () => "Main" }).trim().split("\n");
  assert.equal(out.length, 3);
  assert.match(out[1], /"A,""B"/);
  assert.match(out[2], /,sell,/);
  assert.match(out[2], /,100,50,/);
});

test("csv cells guard against spreadsheet formulas", () => {
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell(-5), "-5");
  assert.equal(csvCell(null), "");
});

test("printable report escapes names and lists sells", async () => {
  const { reportHtml } = await import("./tax-export-core.ts");
  const ledger = [fill("buy", T0, 100, 100, { symbol: "<b>X" }), fill("sell", T0 + DAY, 100, 150, { symbol: "<b>X" })];
  const { disposals } = computeDisposals(ledger);
  const summary = summarize(disposals, ledger, { year: 2025, group: "quarter", tz: "utc" });
  const html = reportHtml(summary, disposals, { method: "fifo", year: 2025, group: "quarter", source: "wallet", tz: "utc", now: T0 });
  assert.match(html, /&lt;b&gt;X/);
  assert.ok(!html.includes("<b>X"));
  assert.match(html, /\+\$50\.00/);
});
