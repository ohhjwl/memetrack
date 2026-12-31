import { test } from "node:test";
import assert from "node:assert/strict";
import { EMAIL_RESET_PREFIX, cleanEmail, expiresIn, isExpired, looksLikeToken, passwordProblem, resetEmailBlock, resetIdentifier, resetPath, RESET_PREFIX } from "./password-reset-core.ts";

test("token shape", () => {
  assert.equal(looksLikeToken("a".repeat(43)), true);
  assert.equal(looksLikeToken("A-_9".repeat(10) + "abc"), true);
  assert.equal(looksLikeToken("a".repeat(42)), false);
  assert.equal(looksLikeToken("a".repeat(42) + "="), false);
  assert.equal(looksLikeToken("../" + "a".repeat(40)), false);
  assert.equal(looksLikeToken(undefined), false);
});

test("identifier and path", () => {
  assert.equal(resetIdentifier("abc"), `${RESET_PREFIX}abc`);
  assert.equal(resetIdentifier("abc", EMAIL_RESET_PREFIX), `${EMAIL_RESET_PREFIX}abc`);
  assert.equal(resetPath("tok"), "/reset/tok");
});

test("password rules", () => {
  assert.match(passwordProblem("short"), /at least 8/);
  assert.match(passwordProblem(123), /at least 8/);
  assert.match(passwordProblem("x".repeat(129)), /at most 128/);
  assert.match(passwordProblem("         "), /not only spaces/);
  assert.match(passwordProblem("goodpass1", "goodpass2"), /don't match/);
  assert.equal(passwordProblem("goodpass1", "goodpass1"), "");
  assert.equal(passwordProblem("goodpass1"), "");
});

test("expiry", () => {
  const now = 1_000_000_000_000;
  assert.equal(isExpired(now - 1, now), true);
  assert.equal(isExpired(now + 1, now), false);
  assert.equal(isExpired("nonsense", now), true);
  assert.equal(expiresIn(now + 24 * 3600_000, now), "in 24 h");
  assert.equal(expiresIn(now + 40 * 60_000, now), "in 40 min");
  assert.equal(expiresIn(now + 10_000, now), "in 1 min");
  assert.equal(expiresIn(now - 1, now), "expired");
});

test("typed emails are cleaned", () => {
  assert.equal(cleanEmail("  Jo@Example.COM "), "jo@example.com");
  for (const bad of ["", "jo", "jo@x", "a b@x.co", "Jo <jo@x.co>", "a@x.co\nb@x.co", `${"a".repeat(260)}@x.co`, null]) assert.equal(cleanEmail(bad), null);
});

test("reset email limits", () => {
  assert.equal(resetEmailBlock({ emailCount: 3, networkCount: 10 }), "");
  assert.match(resetEmailBlock({ emailCount: 4, networkCount: 1 }), /an hour/);
  assert.match(resetEmailBlock({ emailCount: 1, networkCount: 11 }), /an hour/);
});
