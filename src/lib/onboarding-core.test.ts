import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STEP_IDS,
  advance,
  currentStep,
  freshState,
  guideLot,
  markRead,
  markStep,
  pickStarterCoin,
  progress,
  readOnboarding,
  shouldWelcome,
  type GuideFacts,
} from "./onboarding-core.ts";
import { GUIDES, GUIDE_ACTIONS } from "./guides.ts";

const T0 = 1_000_000;
const none: GuideFacts = { fills: [], lots: [], orderTokens: [], coinOpen: false, portfolioOpen: false };

test("welcome shows only on a device with no onboarding record and no paper fills", () => {
  assert.equal(shouldWelcome(null, 0), true);
  assert.equal(shouldWelcome(null, 3), false);
  assert.equal(shouldWelcome(freshState(T0), 0), false);
});

test("readOnboarding tolerates junk and drops unknown steps", () => {
  assert.equal(readOnboarding(null), null);
  assert.equal(readOnboarding("not json"), null);
  assert.equal(readOnboarding("42"), null);
  const row = readOnboarding(JSON.stringify({ status: "weird", startedAt: "x", done: ["buy", "nope", "buy"], read: ["a", 3], folded: true }));
  assert.ok(row);
  assert.equal(row.status, "guide");
  assert.equal(row.startedAt, 0);
  assert.deepEqual(row.done, ["buy"]);
  assert.deepEqual(row.read, ["a"]);
  assert.equal(row.folded, true);
  assert.equal(readOnboarding(JSON.stringify({ status: "skipped" }))?.status, "skipped");
});

test("steps run in order and the current step is the first not done", () => {
  let state = freshState(T0);
  assert.equal(currentStep(state), "claim");
  state = markStep(state, "claim");
  assert.equal(currentStep(state), "open");
  assert.deepEqual(progress(state), { done: 1, total: STEP_IDS.length });
});

test("opening a coin, buying, protecting, viewing Portfolio and selling tick off in turn", () => {
  let state = markStep(freshState(T0), "claim");
  state = advance(state, { ...none, coinOpen: true });
  assert.equal(currentStep(state), "buy");

  const buy = { side: "buy" as const, time: T0 + 10, tokenId: "sol:abc" };
  state = advance(state, { ...none, fills: [buy], lots: [{ tokenId: "sol:abc", qty: 5, tpPct: null, slPct: null }] });
  assert.equal(currentStep(state), "protect");

  // A server stop order on the held coin counts as protection.
  state = advance(state, { ...none, fills: [buy], lots: [{ tokenId: "sol:abc", qty: 5, tpPct: null, slPct: null }], orderTokens: ["sol:abc"] });
  assert.equal(currentStep(state), "portfolio");

  state = advance(state, { ...none, fills: [buy], portfolioOpen: true });
  assert.equal(currentStep(state), "sell");

  state = advance(state, { ...none, fills: [buy, { side: "sell", time: T0 + 99, tokenId: "sol:abc" }] });
  assert.equal(currentStep(state), null);
  assert.deepEqual(progress(state), { done: 6, total: 6 });
});

test("a device stop loss counts, and steps stay done after the coin is sold", () => {
  let state = markStep(freshState(T0), "claim");
  const buy = { side: "buy" as const, time: T0 + 1, tokenId: "x" };
  state = advance(state, { ...none, fills: [buy], lots: [{ tokenId: "x", qty: 1, tpPct: null, slPct: 20 }] });
  assert.ok(state.done.includes("protect"));
  state = advance(state, { ...none, fills: [buy], lots: [] });
  assert.ok(state.done.includes("protect"), "sticky");
});

test("fills from before the guide started don't count", () => {
  const state = advance(markStep(freshState(T0), "claim"), {
    ...none,
    fills: [
      { side: "buy", time: T0 - 5, tokenId: "old" },
      { side: "sell", time: T0 - 1, tokenId: "old" },
    ],
  });
  assert.equal(state.done.includes("buy"), false);
  assert.equal(state.done.includes("sell"), false);
});

test("Portfolio only counts once there is a buy to look at", () => {
  const state = advance(freshState(T0), { ...none, portfolioOpen: true });
  assert.equal(state.done.includes("portfolio"), false);
});

test("advance returns the same object when nothing changed, and leaves finished guides alone", () => {
  const state = freshState(T0);
  assert.equal(advance(state, none), state);
  const skipped = { ...state, status: "skipped" as const };
  assert.equal(advance(skipped, { ...none, coinOpen: true }), skipped);
});

test("markRead adds once", () => {
  const once = markRead(freshState(T0), "safety");
  assert.deepEqual(once.read, ["safety"]);
  assert.equal(markRead(once, "safety"), once);
});

test("starter coin: liquid Solana coin first, not one in free fall", () => {
  const coin = (id: string, chain: string, liquidity: number, marketCap: number, h24 = 0) => ({ id, chain, price: 1, liquidity, marketCap, change: { h24 } });
  const picked = pickStarterCoin([
    coin("thin", "solana", 5_000, 50_000),
    coin("eth-big", "ethereum", 900_000, 50_000_000),
    coin("sol-big", "solana", 800_000, 20_000_000),
    coin("sol-dump", "solana", 2_000_000, 30_000_000, -70),
  ]);
  assert.equal(picked?.id, "sol-big");
  assert.equal(pickStarterCoin([]), null);
  assert.equal(pickStarterCoin([coin("only-thin", "solana", 1_000, 10_000)])?.id, "only-thin");
  assert.equal(pickStarterCoin([{ ...coin("unpriced", "solana", 1e6, 1e7), price: 0 }]), null);
});

test("guideLot is the newest guide buy still held", () => {
  const state = freshState(T0);
  const lots = [
    { tokenId: "a", qty: 1 },
    { tokenId: "b", qty: 2 },
    { tokenId: "c", qty: 0 },
  ];
  const fills = [
    { side: "buy" as const, time: T0 + 1, tokenId: "a" },
    { side: "buy" as const, time: T0 + 5, tokenId: "c" },
    { side: "buy" as const, time: T0 + 3, tokenId: "b" },
  ];
  assert.equal(guideLot(state, fills, lots)?.tokenId, "b");
  assert.equal(guideLot(state, [], lots)?.tokenId, "a");
  assert.equal(guideLot(state, fills, []), null);
});

test("guides catalog: unique ids, known actions, short steps", () => {
  const ids = new Set<string>();
  for (const guide of GUIDES) {
    assert.ok(!ids.has(guide.id), `duplicate ${guide.id}`);
    ids.add(guide.id);
    assert.ok(GUIDE_ACTIONS.includes(guide.action.kind), `${guide.id} action`);
    assert.ok(guide.steps.length >= 3 && guide.steps.length <= 6, `${guide.id} steps`);
    for (const step of guide.steps) assert.ok(step.length <= 160, `${guide.id} step too long: ${step}`);
  }
  assert.equal(GUIDES[0].action.kind, "tour");
});
