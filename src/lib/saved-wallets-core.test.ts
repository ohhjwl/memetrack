import { test } from "node:test";
import assert from "node:assert/strict";
import { base58Length, checkAddress, cleanLabel, cleanWalletList, defaultLabel, mergeWallets, MAX_WALLETS } from "./saved-wallets-core.ts";

const A = "So11111111111111111111111111111111111111112";
const B = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const C = "6RYTtX8A4ysNvzwiN8kZX3kxC7M3uCEeoZaM8KUtAY88";
// 64 bytes of base58, the shape of an exported Phantom private key (made up, not a real key).
const FAKE_SECRET = "5".repeat(87) + "1";

test("public addresses pass", () => {
  for (const address of [A, B, C, "11111111111111111111111111111111"]) {
    const check = checkAddress(`  ${address} `);
    assert.equal(check.ok, true, address);
    if (check.ok) assert.equal(check.address, address);
  }
  assert.equal(base58Length("11111111111111111111111111111111"), 32);
});

test("private keys and seed phrases are refused as secrets", () => {
  assert.equal(base58Length(FAKE_SECRET) >= 64, true);
  const key = checkAddress("4".repeat(88));
  assert.equal(key.ok, false);
  const phrase = checkAddress("abandon ".repeat(11) + "about");
  assert.deepEqual(phrase.ok === false && phrase.secret, true);
  const bytes = checkAddress(`[${Array.from({ length: 64 }, (_, i) => i).join(",")}]`);
  assert.deepEqual(bytes.ok === false && bytes.secret, true);
});

test("junk is refused without the secret warning", () => {
  for (const bad of ["", "hello", "0x52908400098527886E0F7030069857D2E4169EE7", A.slice(0, 20), `${A}0`, "two words"]) {
    const check = checkAddress(bad);
    assert.equal(check.ok, false, bad);
    if (!check.ok) assert.equal(check.secret, false, bad);
  }
});

test("labels are trimmed and capped", () => {
  assert.equal(cleanLabel("  Main\n  bag  "), "Main bag");
  assert.equal(cleanLabel(""), "Wallet");
  assert.equal(cleanLabel("x".repeat(40)).length, 24);
});

test("lists drop bad rows, duplicates, and extras", () => {
  const rows = [{ address: A, label: "a" }, { address: A, label: "dup" }, { address: "nope" }, null, { address: B, source: "connect" }];
  assert.deepEqual(cleanWalletList(rows), [
    { address: A, label: "a", source: "paste" },
    { address: B, label: "Wallet", source: "connect" },
  ]);
  const many = Array.from({ length: 20 }, () => ({ address: A }));
  assert.equal(cleanWalletList(many).length, 1);
});

test("merge keeps the account list first and fills from the device", () => {
  const account = [{ address: A, label: "Main", source: "paste" as const }];
  const device = [
    { address: A, label: "Other name", source: "paste" as const },
    { address: B, label: "Phone", source: "connect" as const },
  ];
  assert.deepEqual(mergeWallets(account, device), [account[0], device[1]]);
  const full = Array.from({ length: MAX_WALLETS }, (_, i) => ({ address: `${i}`, label: "x", source: "paste" as const }));
  assert.equal(mergeWallets(full, device).length, MAX_WALLETS);
});

test("default names", () => {
  assert.equal(defaultLabel([], "connect", "Phantom"), "Phantom");
  assert.equal(defaultLabel([{ address: A, label: "Phantom", source: "connect" }], "connect", "Phantom"), "Phantom 2");
  assert.equal(defaultLabel([], "paste"), "Wallet 1");
});
