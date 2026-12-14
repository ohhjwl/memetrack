import { test } from "node:test";
import assert from "node:assert/strict";
import { compactUsd, pathFromChanges, toPreviewRows } from "./landing-live-core.ts";

const tok = (over: Record<string, unknown> = {}) =>
  ({
    id: "x",
    chain: "solana",
    address: "Addr1",
    pair: "p",
    symbol: "WIF",
    name: "dogwifhat",
    price: 2,
    change: { m5: 0, h1: 0, h6: 0, h24: 100 },
    volume: 1,
    liquidity: 1e6,
    marketCap: 2e9,
    url: "",
    dex: "raydium",
    buys24: 0,
    sells24: 0,
    buys5: 0,
    sells5: 0,
    ...over,
  }) as never;

test("compact usd", () => {
  assert.equal(compactUsd(2e9), "$2.0B");
  assert.equal(compactUsd(4_200_000), "$4.2M");
  assert.equal(compactUsd(410_000_000), "$410M");
  assert.equal(compactUsd(812_000), "$812K");
  assert.equal(compactUsd(0), "");
});

test("price path", () => {
  assert.deepEqual(pathFromChanges(2, { m5: 0, h1: 0, h6: 0, h24: 100 }), [1, 2, 2, 2, 2]);
  assert.deepEqual(pathFromChanges(1, { m5: NaN, h1: -100, h6: 0, h24: 0 }), [1, 1, 1, 1, 1]);
});

test("rows filter and shape", () => {
  const rows = toPreviewRows([
    tok(),
    tok({ symbol: "wif" }),
    tok({ symbol: "LOWLIQ", liquidity: 1000 }),
    tok({ symbol: "TINY", marketCap: 5000 }),
    tok({ symbol: "http://scam.io", name: "x" }),
    tok({ symbol: "CRAZY", change: { m5: 0, h1: 0, h6: 0, h24: 99999 } }),
    tok({ symbol: "BONK", name: "Bonk", address: "B2", marketCap: 1.5e9, change: { m5: 1, h1: 2, h6: 3, h24: -4.26 } }),
  ]);
  assert.deepEqual(
    rows.map((r) => r.sym),
    ["WIF", "BONK"],
  );
  assert.equal(rows[0].name, "dogwifhat · $2.0B");
  assert.equal(rows[0].coin, "solana:Addr1");
  assert.equal(rows[1].ch, -4.3);
  assert.equal(rows[1].pts.length, 5);
  assert.equal(toPreviewRows([tok(), tok({ symbol: "B" }), tok({ symbol: "C" })], 2).length, 2);
});
