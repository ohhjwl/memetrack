import assert from "node:assert/strict";
import { test } from "node:test";
import { readLogMessage, swapRow, tradesFromLogs, watchedAddress } from "./live-trades-core.ts";
import { mergeTape, tapeFlow, type TapeRow } from "./pro-tape-core.ts";
import { encodeBase58 } from "./solana-rpc-core.ts";
import { coinLinks, xHandle, xViews } from "./x-links-core.ts";

// Real log lines from Solana (2026-12-31).
const PUMP = "Program data: vdt/007mYe6sGRplH40u0tw4LL0lEQEjnG25nMa5kakFKheWHFRFn/ZZFwAAAAAARyFv4AMAAAAAb5x1uQPVHux809Rsgr3HrbdypY7i2PmgSJ4XtbnLezkNvjZrAAAAADIIDqoMAAAA2ZAuAT8aAgAyXOqtBQAAANn4G7WtGwEAw44Jbsj2HvWIWzhpXdYSfBrstudxo6i8QYxpAEQ1zbxfAAAAAAAAAA==";
const AMM = "Program data: Pi83CqUD3CoNvjZrAAAAACFXBAAAAAAAFBJ4MQQAAAAhVwQAAAAAAAAAAAAAAAAAVlAnb/EAAACTcEpoNET2AH4SXm0EAAAAGQAAAAAAAADuWtUCAAAAAAUAAAAAAAAAMBKRAAAAAACQt4hqBAAAAGCl92kEAAAAZaViGtqySywpiauXuokvpix2PIZr3hui8lWpZvy0y7HDcfZcnBzqLsPOQxlZ0sWHz5ZL2El4dRlES/ghxD2/cpgjwNR1/JQKEf7uXbgGaFy38VzZDz3u3R05RrOFFyNozlPR0yAoSI9KVbSoahUVZRB1vSIxIE/IlgkRKpupXA==";
const key = (line: string, at: number) => encodeBase58(Buffer.from(line.slice(14), "base64").subarray(at, at + 32));

test("a pump.fun trade reads straight from the log", () => {
  const coin = { address: key(PUMP, 8), pair: "curve", price: 1.4e-5, solUsd: 150 };
  const { rows, unsure } = tradesFromLogs(["Program log: hi", PUMP], "sig", coin);
  assert.equal(unsure, false);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].side, "sell");
  assert.equal(rows[0].wallet, key(PUMP, 57));
  assert.ok(Math.abs(rows[0].amount - 16650.281287) < 1e-6);
  assert.ok(Math.abs(rows[0].usd - 0.001530358 * 150) < 1e-9);
  assert.equal(new Date(rows[0].at).getUTCFullYear(), 2026);
  assert.deepEqual(tradesFromLogs([PUMP], "sig", { ...coin, address: "other" }).rows, []);
  assert.deepEqual(tradesFromLogs([PUMP], "sig", { ...coin, solUsd: 0 }).rows, []);
  assert.deepEqual(tradesFromLogs(["Program data: %%%", "Program data: AAAA"], "sig", coin).rows, []);
});

test("a PumpSwap price far from the market is never shown", () => {
  const coin = { address: "mint", pair: key(AMM, 120), price: 1, solUsd: 150 };
  assert.deepEqual(tradesFromLogs([AMM], "sig", { ...coin, price: 1e-9 }), { rows: [], unsure: true });
  const fair = 19.014750846 * 150 / 0.284449;
  const { rows } = tradesFromLogs([AMM], "sig", { ...coin, price: fair });
  assert.deepEqual([rows[0].side, rows[0].wallet, rows[0].amount], ["sell", key(AMM, 152), 0.284449]);
});

test("other pools are read from the whole transaction", () => {
  const bal = (uiAmount: number) => [{ accountIndex: 1, mint: "MINT", owner: "me", uiTokenAmount: { uiAmount } }];
  const tx = { blockTime: 100, meta: { fee: 0, preBalances: [3e9], postBalances: [1e9], preTokenBalances: bal(0), postTokenBalances: bal(400) }, transaction: { message: { accountKeys: [{ pubkey: "me" }] } } };
  const coin = { address: "MINT", pair: "p", price: 1, solUsd: 200 };
  assert.deepEqual(swapRow(tx, "s", coin), { id: "live:s:0", tx: "s", at: 100_000, side: "buy", usd: 400, price: 1, amount: 400, wallet: "me" });
  assert.equal(swapRow(tx, "s", { ...coin, address: "ELSE" }), null);
  assert.equal(swapRow(null, "s", coin), null);
  assert.equal(watchedAddress({ dex: "raydium", address: "a", pair: "p" }), "p");
  assert.equal(watchedAddress({ dex: "pumpswap", address: "a", pair: "p" }), "a");
});

test("socket messages: failed transactions and junk are dropped", () => {
  const message = (err: unknown) => JSON.stringify({ params: { result: { value: { signature: "s", err, logs: ["x", 1] } } } });
  assert.deepEqual(readLogMessage(message(null)), { signature: "s", logs: ["x"] });
  assert.equal(readLogMessage(message({ InstructionError: [] })), null);
  assert.equal(readLogMessage("nope"), null);
  assert.equal(readLogMessage('{"jsonrpc":"2.0","result":5,"id":1}'), null);
});

const row = (id: string, tx: string, at: number, over: Partial<TapeRow> = {}): TapeRow => ({ id, tx, at, side: "buy", usd: 10, price: 1, amount: 10, wallet: "w", ...over });

test("one swap from two sources shows once, whichever came first", () => {
  const live = [row("live:a:0", "a", 5), row("live:a:1", "a", 5)];
  assert.deepEqual(mergeTape([], [...live, live[0]]).length, 2);
  assert.deepEqual(mergeTape(live, [row("g1", "a", 5), row("g2", "b", 6)]).map((r) => r.id), ["g2", "live:a:0", "live:a:1"]);
  const old = [row("g1", "a", 5)];
  assert.equal(mergeTape(old, live), old);
});

test("flow counts wallets once and says when the list is too short", () => {
  const rows = [row("1", "1", 100_000), row("2", "2", 90_000), row("3", "3", 80_000, { side: "sell", usd: 5, wallet: "x" })];
  const flow = tapeFlow(rows, 60_000, 100_000, false);
  assert.deepEqual([flow.buys, flow.buyers, flow.sells, flow.net, flow.full], [2, 1, 1, 15, false]);
  assert.equal(tapeFlow(rows, 15_000, 100_000, false).full, true);
  assert.equal(tapeFlow(rows, 60_000, 100_000, true).full, true);
});

test("coin links must be https and go where they say", () => {
  assert.deepEqual(coinLinks({ websites: [{ url: "javascript:alert(1)" }], socials: [{ type: "twitter", url: "https://x.com.evil.io/a" }, { type: "telegram", url: "https://t.me/room" }] }), { telegram: "https://t.me/room" });
  assert.equal(coinLinks(undefined), undefined);
  assert.equal(xHandle("https://x.com/some_one/status/1"), "some_one");
  assert.equal(xHandle("https://x.com/i/communities/1"), null);
  assert.equal(xHandle("way_too_long_a_name"), null);
});

test("X views: contract first, callers in one search", () => {
  const views = xViews({ symbol: "WIF", address: "MINT", links: { x: "https://x.com/wif" } }, ["a", "b"]);
  assert.deepEqual(views.map((v) => v.id), ["callers", "contract", "ticker", "account", "both"]);
  assert.equal(new URL(views[0].url).searchParams.get("q"), "from:a OR from:b");
  assert.deepEqual(xViews({ symbol: "火", address: "MINT" }, []).map((v) => v.id), ["contract"]);
  assert.deepEqual(xViews(null, []), []);
});
