import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseFirstBuy,
  checkDraft, cleanSymbol, cleanUrl, curveAt, curvePrice, EMPTY_DRAFT, GRADUATE_AT, gradProgress, isLaunchId, isPaperAddress,
  metadataJson, newCurve, quoteBuy, quoteSell, raisedUsd, randomId, soldShare, START_V_USD, IMAGE_MAX,
} from "./coin-maker-core.ts";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const ok = { ...EMPTY_DRAFT, name: "Moon Otter", symbol: "otter" };
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} vs ${b}`);

test("a plain draft passes and is cleaned", () => {
  const { draft, problems } = checkDraft({ ...ok, name: "  Moon \u202e Otter ", xUrl: "x.com/otter" }, "paper");
  assert.deepEqual(problems, {});
  assert.equal(draft.name, "Moon Otter");
  assert.equal(draft.symbol, "OTTER");
  assert.equal(draft.xUrl, "https://x.com/otter");
});

test("bad fields are named", () => {
  const { problems } = checkDraft({ ...ok, name: "x", symbol: "$", website: "javascript:alert(1)", xUrl: "https://evil.com/x.com", telegram: "https://t.me.evil.io/a", image: "data:image/svg+xml;base64,AAAA", supply: 7 }, "paper");
  assert.deepEqual(Object.keys(problems).sort(), ["image", "name", "supply", "symbol", "telegram", "website", "xUrl"]);
  assert.ok(checkDraft({ ...ok, name: "MemeTrack Official" }, "paper").problems.name);
  assert.ok(checkDraft({ ...ok, description: "send me your seed phrase" }, "paper").problems.description);
  assert.ok(checkDraft({ ...ok, name: "🐸".repeat(10) }, "paper").problems.name, "40 bytes don't fit on chain");
  assert.ok(checkDraft({ ...ok, image: `data:image/png;base64,${"A".repeat(IMAGE_MAX)}` }, "paper").problems.image);
});

test("a real coin needs a picture and always has the 1B supply", () => {
  assert.ok(checkDraft(ok, "real").problems.image);
  const { draft, problems } = checkDraft({ ...ok, image: PNG, supply: 5 }, "real");
  assert.deepEqual(problems, {});
  assert.equal(draft.supply, 1_000_000_000);
});

test("links and tickers", () => {
  assert.equal(cleanUrl(""), "");
  assert.equal(cleanUrl("http://a.com"), null);
  assert.equal(cleanUrl("https://user:pw@a.com"), null);
  assert.equal(cleanUrl("localhost"), null);
  assert.equal(cleanSymbol("$pe-pe 2 the moon"), "PEPE2THEMO");
});

test("ids", () => {
  assert.ok(isPaperAddress(`mt${randomId(22)}`));
  assert.ok(isLaunchId(randomId(10)));
  assert.ok(!isPaperAddress("So11111111111111111111111111111111111111112"));
});

test("curve: starts around $4.2K, buys push up, a round trip gives the money back", () => {
  const curve = newCurve(1e9);
  near(curvePrice(curve) * 1e9, 4193.849, 1e-4);
  const buy = quoteBuy(curve, 1000);
  assert.ok(buy.ok && buy.impactPct > 20 && buy.impactPct < 25);
  const after = { ...curve, vUsd: curve.vUsd + 1000, vTokens: curve.vTokens - buy.qty };
  assert.ok(curvePrice(after) > curvePrice(curve));
  near(raisedUsd(after), 1000);
  near(quoteSell(after, buy.qty).usd, 1000);
});

test("curve: supply only rescales the price", () => {
  near(quoteBuy(newCurve(1e6), 500).qty / 1e6, quoteBuy(newCurve(1e11), 500).qty / 1e11);
});

test("curve: rebuilt from a price", () => {
  const curve = newCurve(1e9);
  const buy = quoteBuy(curve, 750);
  const after = { ...curve, vUsd: curve.vUsd + 750, vTokens: curve.vTokens - buy.qty };
  const again = curveAt(curvePrice(after), 1e9);
  near(again.vUsd, after.vUsd);
  near(again.vTokens, after.vTokens);
});

test("curve: graduates near $62K after about $12.7K of buys, and can't sell out", () => {
  const curve = newCurve(1e9);
  const vTokens = (1.073 - GRADUATE_AT) * 1e9;
  const grad = { ...curve, vTokens, vUsd: (START_V_USD * 1.073e9) / vTokens };
  near(soldShare(grad), GRADUATE_AT);
  near(gradProgress(grad), 100);
  assert.ok(raisedUsd(grad) > 12_700 && raisedUsd(grad) < 12_800);
  assert.ok(curvePrice(grad) * 1e9 > 61_000 && curvePrice(grad) * 1e9 < 62_000);
  assert.equal(quoteBuy(curve, 1e9).ok, false);
  assert.equal(quoteBuy(curve, Number.NaN).ok, false);
  assert.equal(quoteSell(curve, -1).ok, false);
});

test("metadata has the fields wallets read and leaves empty links out", () => {
  const json = metadataJson({ id: "abc", name: "A", symbol: "B", description: "", website: "", xUrl: "https://x.com/a", telegram: "" }, "https://site");
  assert.equal(json.image, "https://site/api/ci/abc");
  assert.equal((json as Record<string, unknown>).twitter, "https://x.com/a");
  assert.ok(!("website" in json));
});

test("first buy: a typed amount is read, or says what's wrong", () => {
  for (const [text, sol] of [["0.25", 0.25], [" .3 ", 0.3], ["0,75", 0.75], ["2.", 2], ["0.001", 0.001], ["20", 20], ["0.1234567899", 0.12345679]] as const) assert.deepEqual(parseFirstBuy(text), { sol, problem: "" }, text);
  for (const text of ["", "  ", "abc", "1e3", "-1", "1.2.3", "1,000.5", ".", "0", "0.0009", "20.01", "Infinity"]) {
    const read = parseFirstBuy(text);
    assert.equal(read.sol, null, text);
    assert.ok(read.problem, text);
  }
});
