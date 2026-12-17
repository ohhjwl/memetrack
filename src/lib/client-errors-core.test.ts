import { test } from "node:test";
import assert from "node:assert/strict";
import { ReportGate, cleanUrl, fingerprint, normalizeFrame, parseReport, parseCspReport, scrub, shouldIgnore, toReport, MAX_PER_PAGE } from "./client-errors-core.ts";

test("ignores noise", () => {
  assert.equal(shouldIgnore("ResizeObserver loop completed with undelivered notifications."), true);
  assert.equal(shouldIgnore("Script error."), true);
  assert.equal(shouldIgnore("User rejected the request."), true);
  assert.equal(shouldIgnore("TypeError: Failed to fetch"), true);
  assert.equal(shouldIgnore("x is undefined", "at foo (chrome-extension://abc/x.js:1:2)"), true);
  assert.equal(shouldIgnore(""), true);
  assert.equal(shouldIgnore("Cannot read properties of undefined (reading 'price')"), false);
});

test("urls keep the path only", () => {
  assert.equal(cleanUrl("https://www.memetrack.lol/app?coin=solana:abc#x"), "/app");
  assert.equal(cleanUrl("nonsense"), "");
});

test("scrubs personal data", () => {
  assert.equal(scrub("bad user a.b+c@mail.com wallet 0x" + "a".repeat(40), 200), "bad user <email> wallet <0x>");
  assert.equal(scrub("mint EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm broke", 200), "mint <addr> broke");
});

test("fingerprints group across builds and numbers", () => {
  const a = { message: "Cannot read 'x' of row 12", stack: "TypeError\n    at render (https://www.memetrack.lol/assets/discover-AbC123xy.js:10:200)" };
  const b = { message: "Cannot read 'y' of row 99", stack: "TypeError\n    at render (https://www.memetrack.lol/assets/discover-ZZz987qq.js:11:5)" };
  const c = { message: "Something else", stack: a.stack };
  assert.equal(fingerprint(a), fingerprint(b));
  assert.notEqual(fingerprint(a), fingerprint(c));
  assert.match(fingerprint(a), /^[0-9a-f]{16}$/);
  assert.equal(normalizeFrame("at f (https://h/assets/x-AbC123xy.js?v=2:1:2)"), "at f (/assets/x.js)");
});

test("parse report validates", () => {
  assert.equal(parseReport(null), null);
  assert.equal(parseReport({ message: "Script error." }), null);
  const r = parseReport({ message: "Boom", stack: "s", source: "weird", url: "/app?x=1", release: "abc<>123" });
  assert.deepEqual(r, { message: "Boom", stack: "s", source: "error", url: "/app", release: "abc123" });
});

test("toReport and the per-page gate", () => {
  const r = toReport(new TypeError("bad"), "rejection", "https://h/app?q=1", "v1");
  assert.equal(r.message, "TypeError: bad");
  assert.equal(r.url, "/app");
  assert.equal(toReport({ a: 1 }, "error", "", "").message, '{"a":1}');
  const gate = new ReportGate();
  assert.equal(gate.allow(r), true);
  assert.equal(gate.allow(r), false);
  for (let i = 0; i < 10; i++) gate.allow({ ...r, message: `distinct ${"z".repeat(i + 1)}` });
  assert.equal(gate.allow({ ...r, message: "another one" }), false);
  assert.ok(MAX_PER_PAGE >= 3);
});

test("CSP violation reports in both browser formats", () => {
  const old = parseCspReport({
    "csp-report": {
      "document-uri": "https://www.memetrack.lol/app?coin=solana:abc",
      "violated-directive": "script-src-elem",
      "effective-directive": "script-src-elem",
      "blocked-uri": "https://evil.example/x.js?y=1",
      "source-file": "https://www.memetrack.lol/assets/main-abc123.js",
    },
  });
  assert.equal(old?.source, "csp");
  assert.equal(old?.message, "CSP would block script-src-elem: evil.example");
  assert.equal(old?.url, "/app");
  const modern = parseCspReport([{ type: "csp-violation", body: { documentURL: "https://www.memetrack.lol/", effectiveDirective: "script-src-elem", blockedURL: "inline", sample: "alert(1)" } }]);
  assert.equal(modern?.message, "CSP would block script-src-elem: inline");
  assert.match(modern?.stack ?? "", /sample alert\(1\)/);
  assert.equal(parseCspReport({ "csp-report": { "effective-directive": "script-src", "blocked-uri": "chrome-extension://abc/inject.js" } }), null);
  assert.equal(parseCspReport({ nope: 1 }), null);
  assert.equal(parseCspReport([{ type: "deprecation", body: {} }]), null);
  // The same blocked host groups together whatever page it was on.
  const a = parseCspReport({ "csp-report": { "effective-directive": "connect-src", "blocked-uri": "http://x.io/a", "document-uri": "https://m.lol/a" } })!;
  const b = parseCspReport({ "csp-report": { "effective-directive": "connect-src", "blocked-uri": "http://x.io/b", "document-uri": "https://m.lol/b" } })!;
  assert.equal(fingerprint(a), fingerprint(b));
});
