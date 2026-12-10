import { test } from "node:test";
import assert from "node:assert/strict";
import { agentLabel, cleanMessage, cleanPage, feedbackProblem, isFeedbackKind, isFeedbackStatus, kindLabel, FEEDBACK_MAX } from "./feedback-core.ts";

test("kinds and statuses", () => {
  assert.ok(isFeedbackKind("bug"));
  assert.ok(!isFeedbackKind("spam"));
  assert.ok(isFeedbackStatus("done"));
  assert.ok(!isFeedbackStatus("deleted"));
  assert.equal(kindLabel("idea"), "Idea");
  assert.equal(kindLabel("nope"), "Other");
});

test("cleanMessage strips control characters and extra blank lines", () => {
  assert.equal(cleanMessage("  hi\u0000 there\r\n\r\n\r\n\r\nbye\t! "), "hi there\n\nbye\t!");
});

test("feedbackProblem checks length after cleaning", () => {
  assert.equal(feedbackProblem("   ok \u0007 "), "Write a few words first.");
  assert.equal(feedbackProblem("The chart froze"), "");
  assert.match(feedbackProblem("x".repeat(FEEDBACK_MAX + 1)), /under 2,000/);
});

test("cleanPage keeps only the path", () => {
  assert.equal(cleanPage("/app?coin=solana:abc#x"), "/app");
  assert.equal(cleanPage("https://evil.example/app"), null);
  assert.equal(cleanPage(42), null);
});

test("agentLabel gives browser and device only", () => {
  assert.equal(agentLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120 Mobile/15E148 Safari/604.1"), "Chrome on iPhone");
  assert.equal(agentLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"), "Safari on Mac");
  assert.equal(agentLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36 Edg/120"), "Edge on Windows");
  assert.equal(agentLabel(""), null);
});
