import { test } from "node:test";
import assert from "node:assert/strict";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { GITHUB_AUDIENCE, GITHUB_ISSUER, GITHUB_REPOSITORY_ID } from "./github-run-core.ts";
import { verifyGithubRun } from "./github-run.server.ts";

const github = await generateKeyPair("RS256");
const stranger = await generateKeyPair("RS256");
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(github.publicKey)), kid: "k", alg: "RS256" }] });

const good = {
  repository_id: GITHUB_REPOSITORY_ID,
  ref: "refs/heads/main",
  workflow_ref: "ohhjwl/memetrack/.github/workflows/alerts.yml@refs/heads/main",
  event_name: "schedule",
};

type Options = { key?: CryptoKey; issuer?: string; audience?: string; expires?: string | number };

function sign(claims: Record<string, unknown>, o: Options = {}) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "k" })
    .setIssuer(o.issuer ?? GITHUB_ISSUER)
    .setAudience(o.audience ?? GITHUB_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(o.expires ?? "5m")
    .sign(o.key ?? github.privateKey);
}

test("accepts the Alerts workflow on main, scheduled or started by hand", async () => {
  assert.equal(await verifyGithubRun(await sign(good), keys), true);
  assert.equal(await verifyGithubRun(await sign({ ...good, event_name: "workflow_dispatch" }), keys), true);
});

test("refuses other repositories, branches, workflows and events", async () => {
  const bad = [
    { repository_id: "1" },
    { repository_id: undefined },
    { ref: "refs/heads/other" },
    { ref: "refs/pull/9/merge", event_name: "pull_request" },
    { workflow_ref: "ohhjwl/memetrack/.github/workflows/ci.yml@refs/heads/main" },
    { workflow_ref: "ohhjwl/memetrack/.github/workflows/alerts.yml@refs/heads/other" },
    { event_name: "pull_request_target" },
  ];
  for (const change of bad) {
    assert.equal(await verifyGithubRun(await sign({ ...good, ...change }), keys), false, JSON.stringify(change));
  }
});

test("refuses a forged, expired or misdirected token", async () => {
  assert.equal(await verifyGithubRun(await sign(good, { key: stranger.privateKey }), keys), false);
  assert.equal(await verifyGithubRun(await sign(good, { expires: Math.floor(Date.now() / 1000) - 60 }), keys), false);
  assert.equal(await verifyGithubRun(await sign(good, { audience: "someone-else" }), keys), false);
  assert.equal(await verifyGithubRun(await sign(good, { issuer: "https://example.com" }), keys), false);
  assert.equal(await verifyGithubRun("", keys), false);
  assert.equal(await verifyGithubRun("a.b.c", keys), false);
});
