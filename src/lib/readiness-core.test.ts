import { test } from "node:test";
import assert from "node:assert/strict";
import { envChecks, legalChecks, migrationCheck, runnerCheck, summary } from "./readiness-core.ts";

const SOL = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const EVM = "0x" + "ab".repeat(20);

const good = {
  DATABASE_URL: "postgresql://user:pw@host/db",
  BETTER_AUTH_SECRET: "x".repeat(40),
  BETTER_AUTH_URL: "https://www.memetrack.lol",
  VITE_AUTH_ENABLED: "true",
  VITE_JUPITER_FEE_WALLET: SOL,
  VITE_EVM_FEE_WALLET: EVM,
  STRIPE_SECRET_KEY: "sk_live_secret999",
  STRIPE_WEBHOOK_SECRET: "whsec_secret888",
  VAPID_PUBLIC_KEY: "BPubKeyValue123",
  VAPID_PRIVATE_KEY: "privKeyValue456",
  CRON_SECRET: "c".repeat(24),
  RESEND_API_KEY: "re_secret777",
  EMAIL_FROM: "MemeTrack <hello@memetrack.lol>",
  TELEGRAM_BOT_TOKEN: "t",
  SOLANA_RPC_URL: "https://rpc",
  JUPITER_API_KEY: "j",
  SOLANA_TRACKER_API_KEY: "s",
  COPYTOP_API_KEY: "ct_x",
};

const byId = (checks: ReturnType<typeof envChecks>) => Object.fromEntries(checks.map((c) => [c.id, c]));

test("a fully set env has no problems", () => {
  const checks = envChecks(good, "https://www.memetrack.lol");
  assert.deepEqual(checks.filter((c) => c.level !== "ok"), []);
});

test("checks never echo secret values", () => {
  const text = JSON.stringify(envChecks(good));
  for (const key of ["DATABASE_URL", "BETTER_AUTH_SECRET", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "CRON_SECRET", "RESEND_API_KEY", "VAPID_PRIVATE_KEY"] as const) {
    assert.ok(!text.includes(good[key]), key);
  }
});

test("empty env fails the core checks", () => {
  const c = byId(envChecks({}));
  assert.equal(c["db-url"].level, "fail");
  assert.equal(c["auth-secret"].level, "fail");
  assert.equal(c["auth-url"].level, "fail");
  assert.equal(c["fee-wallet"].level, "fail");
  assert.equal(c["evm-fee"].level, "warn");
  assert.equal(c["cron-secret"].level, "fail");
  assert.ok(summary(envChecks({})).fail > 0);
});

test("password reset emails need both keys and a real sender", () => {
  const level = (extra: Record<string, string>) => byId(envChecks({ ...good, ...extra })).email.level;
  assert.equal(level({}), "ok");
  assert.equal(level({ RESEND_API_KEY: "", EMAIL_FROM: "" }), "warn");
  assert.equal(level({ EMAIL_FROM: "" }), "fail");
  assert.equal(level({ RESEND_API_KEY: "nope" }), "fail");
  assert.equal(level({ EMAIL_FROM: "memetrack" }), "fail");
});

test("site address rules", () => {
  assert.equal(byId(envChecks({ ...good, BETTER_AUTH_URL: "https://www.memetrack.lol/" }))["auth-url"].level, "fail");
  assert.equal(byId(envChecks({ ...good, BETTER_AUTH_URL: "https://memetrack.vercel.app" }))["auth-url"].level, "warn");
  assert.equal(byId(envChecks(good, "https://memetrack.lol"))["auth-url"].level, "warn");
  // preview deployments are fine
  assert.equal(byId(envChecks(good, "https://memetrack-git-x.vercel.app"))["auth-url"].level, "ok");
});

test("fee off makes the fee wallets informational", () => {
  const c = byId(envChecks({ ...good, VITE_SWAP_FEE_BPS: "0", VITE_JUPITER_FEE_WALLET: "", VITE_EVM_FEE_WALLET: "" }));
  assert.equal(c["fee-wallet"].level, "info");
  assert.equal(c["evm-fee"].level, "info");
});

test("bad addresses and stripe states", () => {
  const c = byId(envChecks({ ...good, VITE_JUPITER_FEE_WALLET: "0OIl", VITE_EVM_FEE_WALLET: "0x12" }));
  assert.equal(c["fee-wallet"].level, "fail");
  assert.equal(c["evm-fee"].level, "fail");
  assert.equal(byId(envChecks({ ...good, STRIPE_WEBHOOK_SECRET: "" })).stripe.level, "fail");
  assert.equal(byId(envChecks({ ...good, STRIPE_SECRET_KEY: "sk_test_x" })).stripe.level, "warn");
  assert.equal(byId(envChecks({ ...good, STRIPE_SECRET_KEY: "" })).stripe.level, "warn");
});

test("old fee env name still counts", () => {
  const c = byId(envChecks({ ...good, VITE_JUPITER_FEE_WALLET: "", VITE_JUPITER_FEE_ACCOUNT: SOL }));
  assert.equal(c["fee-wallet"].level, "ok");
});

test("legal placeholders", () => {
  assert.equal(legalChecks({ operator: "the operator of MemeTrack", governingLaw: "the place where the operator lives", contactEmail: "" })[0].level, "warn");
  assert.equal(legalChecks({ operator: "Acme LLC", governingLaw: "Texas, USA", contactEmail: "hi@x.test" })[0].level, "ok");
});

test("runner freshness", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(runnerCheck(null, now).level, "fail");
  assert.equal(runnerCheck("2026-12-10T11:58:00Z", now).level, "ok");
  assert.equal(runnerCheck("2026-12-10T11:40:00Z", now).level, "warn");
  assert.equal(runnerCheck("2026-12-09T11:40:00Z", now).level, "fail");
});

test("migrations", () => {
  assert.equal(migrationCheck(["0001_a.sql", "0002_b.sql"], ["0001_a.sql", "0002_b.sql", "old.sql"]).level, "ok");
  const m = migrationCheck(["0001_a.sql", "0002_b.sql"], ["0001_a.sql"]);
  assert.equal(m.level, "fail");
  assert.match(m.detail, /0002_b\.sql/);
  assert.equal(migrationCheck(["0001_a.sql"], null).level, "warn");
});
