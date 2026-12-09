import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addSnap,
  addressTopic,
  baseSnap,
  buildBoard,
  evmDevMoves,
  mergeActivity,
  readBoard,
  readDev,
  tagFromName,
  tagHolders,
  TRANSFER_TOPIC,
  type HolderBoard,
  type RawHolder,
} from "./holders-core.ts";

const NOW = 1_800_000_000_000;
const MIN = 60_000;

test("names map to pool, exchange, locker and burn tags", () => {
  assert.equal(tagFromName("Raydium Authority V4"), "pool");
  assert.equal(tagFromName("Pump Fun Bonding Curve"), "pool");
  assert.equal(tagFromName("UniswapV2"), "pool");
  assert.equal(tagFromName("Binance 14"), "exchange");
  assert.equal(tagFromName("UNCX Network Security : Token Vesting"), "locker");
  assert.equal(tagFromName("Null address burn"), "burn");
  assert.equal(tagFromName("Some trader"), null);
  assert.equal(tagFromName(""), null);
});

test("holders are tagged from the launch check, rug watch and names, and merged by wallet", () => {
  const raw: RawHolder[] = [
    { address: "Pool1", pct: 30, program: true, name: "Pump Fun AMM" },
    { address: "Dev", pct: 5, program: false },
    { address: "B1", pct: 4, program: false },
    { address: "B1", pct: 1, program: false },
    { address: "S1", pct: 3, program: false },
    { address: "F1", pct: 2, program: false },
    { address: "Rando", pct: 1, program: false, insider: true },
    { address: "Unnamed", pct: 0.5, program: true },
    { address: "1nc1nerator11111111111111111111111111111111", pct: 2, program: false },
  ];
  const rows = tagHolders(raw, { dev: "Dev", bundle: ["B1"], snipers: ["S1"], devFunded: ["F1"] });
  const by = Object.fromEntries(rows.map((row) => [row.address, row]));
  assert.deepEqual(by.Pool1.tags, ["pool"]);
  assert.equal(by.Pool1.person, false);
  assert.deepEqual(by.Dev.tags, ["dev"]);
  assert.equal(by.B1.pct, 5);
  assert.deepEqual(by.B1.tags, ["bundle"]);
  assert.deepEqual(by.S1.tags, ["sniper"]);
  assert.deepEqual(by.F1.tags, ["dev-funded"]);
  assert.deepEqual(by.Rando.tags, ["insider"]);
  assert.deepEqual(by.Unnamed.tags, ["pool"]);
  assert.equal(by["1nc1nerator11111111111111111111111111111111"].person, false);
  assert.equal(rows[0].address, "Pool1");
});

test("EVM: unnamed contracts stay contracts, not people; addresses match without case", () => {
  const rows = tagHolders(
    [
      { address: "0xAbC0000000000000000000000000000000000001", pct: 10, program: true },
      { address: "0x000000000000000000000000000000000000dEaD", pct: 20, program: false },
      { address: "0xdef0000000000000000000000000000000000002", pct: 3, program: false, locked: true },
    ],
    { dev: "0xabc0000000000000000000000000000000000001" },
  );
  const by = Object.fromEntries(rows.map((row) => [row.address.toLowerCase(), row]));
  assert.deepEqual(by["0x000000000000000000000000000000000000dead"].tags, ["burn"]);
  assert.deepEqual(by["0xdef0000000000000000000000000000000000002"].tags, ["locker"]);
  // A contract that is the dev is still the dev and counts as a person.
  assert.deepEqual(by["0xabc0000000000000000000000000000000000001"].tags, ["dev"]);
  assert.equal(by["0xabc0000000000000000000000000000000000001"].person, true);
});

test("snapshots: one per 5 min for the last hour, thinner after, 6 h kept", () => {
  let snaps = [] as ReturnType<typeof addSnap>;
  for (let t = 0; t <= 7 * 60; t += 1) snaps = addSnap(snaps, [{ address: "A", pct: t / 100 }], NOW + t * MIN);
  const end = NOW + 7 * 60 * MIN;
  assert.ok(snaps.every((row) => end - row.at < 6 * 60 * MIN));
  const lastHour = snaps.filter((row) => end - row.at <= 60 * MIN);
  assert.ok(lastHour.length >= 11 && lastHour.length <= 14, `got ${lastHour.length}`);
  assert.ok(snaps.length < 30);
  assert.equal(snaps[snaps.length - 1].pcts.A, 4.2);
});

test("baseSnap needs history at least a third of the window old", () => {
  const snaps = [{ at: NOW - 10 * MIN, pcts: {} }];
  assert.equal(baseSnap(snaps, 60 * MIN, NOW), null);
  const older = [{ at: NOW - 40 * MIN, pcts: {} }, ...snaps];
  assert.equal(baseSnap(older, 60 * MIN, NOW)?.at, NOW - 40 * MIN);
});

test("dev states: selling, moved, sold out, balance drop, holding, launchpad, unknown", () => {
  const sell = { sig: "s", at: NOW - 5 * MIN, kind: "sell" as const, pct: 2, native: 3, to: null };
  const send = { sig: "t", at: NOW - 5 * MIN, kind: "transfer" as const, pct: 1, native: null, to: "W" };
  assert.equal(readDev({ address: "D", nowPct: 3, moves: [sell], now: NOW }).state, "selling");
  assert.match(readDev({ address: "D", nowPct: 3, moves: [sell], now: NOW }).headline, /sold 2\.0% .* holds 3\.0%/);
  assert.equal(readDev({ address: "D", nowPct: 3, moves: [send], now: NOW }).state, "moved");
  assert.equal(readDev({ address: "D", nowPct: 0, moves: [{ ...sell, at: NOW - 3 * 3_600_000 }], now: NOW }).state, "sold-out");
  assert.equal(readDev({ address: "D", nowPct: 2, change: -1.5, now: NOW }).state, "selling");
  assert.equal(readDev({ address: "D", nowPct: 4, change: 1, now: NOW }).state, "buying");
  assert.equal(readDev({ address: "D", nowPct: 4, moves: [{ ...sell, at: NOW - 3 * 3_600_000 }], now: NOW }).state, "holding");
  assert.equal(readDev({ address: "D", nowPct: 0, now: NOW }).headline, "Dev holds none of it");
  assert.equal(readDev({ address: "F", nowPct: null, launchpad: true, now: NOW }).state, "launchpad");
  assert.equal(readDev({ address: null, nowPct: null, now: NOW }).state, "unknown");
  // Start share counts what left as well as what is held.
  assert.equal(readDev({ address: "D", nowPct: 1, moves: [{ ...sell, at: NOW - 3 * 3_600_000 }], now: NOW }).startPct, 3);
});

function board(prev: HolderBoard | null, holders: RawHolder[], at: number, devNow: number | null = 5) {
  return buildBoard({
    chain: "solana",
    address: "Mint",
    source: "chain",
    holders,
    ctx: { dev: "Dev" },
    totalHolders: 500,
    prev,
    dev: { address: "Dev", nowPct: devNow },
    now: at,
  });
}

const people = (scale: number): RawHolder[] => [
  { address: "Pool", pct: 40, program: true, name: "Raydium" },
  { address: "Dev", pct: 5 * scale, program: false },
  ...Array.from({ length: 10 }, (_, i) => ({ address: `W${i}`, pct: 3 * scale, program: false })),
];

test("board: change per holder and a 'Top holders selling' flag once there is history", () => {
  const first = board(null, people(1), NOW - 50 * MIN);
  assert.equal(first.window, 0);
  assert.ok(first.rows.every((row) => row.change == null));
  const second = board(first, people(0.5), NOW, 2.5);
  assert.equal(second.window, 50 * MIN);
  const w0 = second.rows.find((row) => row.address === "W0");
  assert.equal(w0?.change, -1.5);
  assert.equal(second.dev.change, -2.5);
  assert.equal(second.dev.state, "selling");
  const read = readBoard(second);
  assert.ok(read.flags.includes("Top holders selling"));
  assert.ok(read.flags.includes("Dev selling"));
  assert.match(read.notes[0], /Top 10 sold/);
  // Pools are left out of the top 10 share.
  assert.ok(Math.abs(readBoard(first).top10Pct - 32) < 1e-9);
  assert.equal(readBoard(first).parkedPct, 40);
});

test("board: a big wallet that wasn't there an hour ago is tagged new", () => {
  const first = board(null, people(1), NOW - 45 * MIN);
  const second = board(first, [...people(1), { address: "Whale", pct: 4, program: false }], NOW);
  assert.ok(second.rows.find((row) => row.address === "Whale")?.tags.includes("new"));
});

test("board from a report only keeps the old history untouched", () => {
  const first = board(null, people(1), NOW - 45 * MIN);
  const second = buildBoard({ chain: "solana", address: "Mint", source: "report", holders: people(1), ctx: { dev: "Dev" }, totalHolders: null, prev: first, dev: { address: "Dev", nowPct: 5 }, now: NOW });
  assert.equal(second.snaps, first.snaps);
});

test("EVM transfer logs: sends to contracts are sells, to people transfers, to 0xdead burns", () => {
  const dev = "0x1111111111111111111111111111111111111111";
  const pool = "0x2222222222222222222222222222222222222222";
  const friend = "0x3333333333333333333333333333333333333333";
  const supply = 1_000_000n * 10n ** 18n;
  const amount = (n: bigint) => `0x${(n * 10n ** 18n).toString(16).padStart(64, "0")}`;
  const log = (hash: string, to: string, n: bigint, block: number) => ({
    transactionHash: hash,
    blockNumber: `0x${block.toString(16)}`,
    topics: [TRANSFER_TOPIC, addressTopic(dev), addressTopic(to)],
    data: amount(n),
  });
  const moves = evmDevMoves(
    [log("0xa", pool, 20_000n, 100), log("0xb", friend, 10_000n, 101), log("0xc", "0x000000000000000000000000000000000000dEaD", 5_000n, 102), log("0xd", friend, 1n, 103)],
    { dev, supplyRaw: supply, isContract: (a) => a === pool, blockTime: (b) => NOW - (110 - b) * 1000 },
  );
  assert.deepEqual(
    moves.map((m) => [m.sig, m.kind, m.pct]),
    [
      ["0xc", "burn", 0.5],
      ["0xb", "transfer", 1],
      ["0xa", "sell", 2],
    ],
  );
  assert.equal(moves[1].to, friend);
  assert.equal(mergeActivity(moves, [{ ...moves[0], pct: 9 }]).length, 3);
});
