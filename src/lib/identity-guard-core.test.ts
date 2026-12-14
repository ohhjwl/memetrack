import { test } from "node:test";
import assert from "node:assert/strict";
import { bioProblem, nameProblem, squash } from "./identity-guard-core.ts";

test("squash undoes look-alikes", () => {
  assert.equal(squash("M3m3Tr4ck_0fficial"), "memetrackofficial");
  assert.equal(squash("Mémé Track"), "memetrack");
});

test("our own name is reserved in any form", () => {
  for (const n of ["MemeTrack", "memetrack_support", "M3METRACK", "Meme Track Team", "real_memetracker", "memetrak"]) {
    assert.notEqual(nameProblem(n), "", n);
  }
});

test("bare staff words are reserved", () => {
  for (const n of ["admin", "Support", "MOD", "official", "help_desk"]) assert.notEqual(nameProblem(n), "", n);
});

test("brand plus staff word is refused", () => {
  for (const n of ["Phantom Support", "phantom_admin", "JupiterTeam", "SolanaOfficial", "Binance Care", "dexscreener_mod", "PumpFunDev"]) {
    assert.notEqual(nameProblem(n), "", n);
  }
});

test("ordinary traders pass", () => {
  for (const n of ["degenking", "Solana Sam", "phantom_of_the_pump", "moddy", "devon", "help_me_win", "Jupiter Rising", "careful_carl", "trader42", "Teamwork Tom", "BonkBull"]) {
    assert.equal(nameProblem(n), "", n);
  }
  assert.equal(nameProblem(""), "");
});

test("bios asking for secrets are refused", () => {
  assert.notEqual(bioProblem("DM me your seed phrase to verify"), "");
  assert.notEqual(bioProblem("send private key for airdrop"), "");
  assert.notEqual(bioProblem("enter your 12 words here"), "");
  assert.equal(bioProblem("Sol degen since 2021. Charts and memes."), "");
  assert.equal(bioProblem("I sell keyboards"), "");
});
