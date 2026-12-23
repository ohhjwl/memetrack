import { test } from "node:test";
import assert from "node:assert/strict";
import { callBoard, filterCalls, parseCalls, scoreCall } from "./callouts-stats-core.ts";

const token = (id: string, marketCap: number) => ({ id, chain: id.split(":")[0], address: id, symbol: id.slice(-3), name: id, marketCap, price: 1, volume: marketCap, change: { m5: 0, h1: 5, h6: 0, h24: 0 } });
const call = (id: string, at: number, mcAt: number, now: number, extra = {}) => ({ id, at, mcAt, token: token(id, now), ...extra });

test("reads the original record, the longer one, and junk", () => {
  assert.deepEqual(parseCalls("{"), []);
  assert.deepEqual(parseCalls('{"a":1}'), []);
  const rows = parseCalls(JSON.stringify([call("solana:aaa", 5, 100, 120), call("solana:aaa", 9, 100, 120, { key: "solana:aaa@9", peakMc: 300 }), null, { id: 4 }, call("solana:aaa", 5, 100, 120)]));
  assert.deepEqual(rows.map((row) => row.key), ["solana:aaa@5", "solana:aaa@9"]);
  assert.equal(rows[1].peakMc, 300);
});

test("scores against the call and prefers the live price", () => {
  const [row] = parseCalls(JSON.stringify([call("solana:aaa", 5, 100, 120, { peakMc: 300, lowMc: 80 })]));
  assert.deepEqual([scoreCall(row).since, scoreCall(row).best, scoreCall(row).worst], [20, 200, -20]);
  assert.equal(scoreCall(row, token("solana:aaa", 50) as never).since, -50);
  assert.equal(scoreCall({ ...row, mcAt: 0 }).since, null, "no market cap at the call means no score");
});

test("scoreboard adds up", () => {
  const rows = parseCalls(JSON.stringify([call("solana:aaa", 1, 100, 200), call("solana:bbb", 2, 100, 50), call("base:ccc", 3, 100, 110), call("base:ddd", 4, 0, 110)])).map((row) => scoreCall(row));
  const board = callBoard(rows);
  assert.deepEqual([board.calls, board.scored, board.up, board.ran50], [4, 3, 2, 1]);
  assert.equal(board.median, 10);
  assert.equal(Math.round(board.average!), 20);
  assert.deepEqual(board.evenStake, { put: 300, now: 360 });
  assert.equal(callBoard([]).hitRate, null);
  const pick = (show: "all" | "up" | "down" | "starred", sort: "newest" | "best" | "worst") => filterCalls(rows, { show, sort, query: "", chain: "all", starred: new Set(["solana:bbb"]) }).map((row) => row.token.symbol);
  assert.deepEqual(pick("all", "best"), ["aaa", "ccc", "bbb", "ddd"]);
  assert.deepEqual(pick("all", "worst").slice(0, 1), ["bbb"]);
  assert.deepEqual(pick("starred", "newest"), ["bbb"]);
});
