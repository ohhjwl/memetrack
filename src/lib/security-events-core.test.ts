import { test } from "node:test";
import assert from "node:assert/strict";
import { addressFrom, deviceLabel, eventForPath, groupEvents, maskAddress, type SecurityEvent } from "./security-events-core.ts";

test("only the calls that matter are recorded", () => {
  assert.equal(eventForPath("/sign-in/email", true), "sign_in");
  assert.equal(eventForPath("/sign-in/email", false), "sign_in_failed");
  assert.equal(eventForPath("/sign-up/email", false), null);
  assert.equal(eventForPath("/change-password", true), "password_changed");
  assert.equal(eventForPath("/two-factor/verify-totp", true), "sign_in");
  assert.equal(eventForPath("/two-factor/verify-totp", false), null);
  assert.equal(eventForPath("/get-session", true), null);
});

test("address comes from the platform header and must look like an address", () => {
  const h = (map: Record<string, string>) => ({ get: (k: string) => map[k] ?? null });
  assert.equal(addressFrom(h({ "x-real-ip": "203.0.113.9" })), "203.0.113.9");
  assert.equal(addressFrom(h({ "x-forwarded-for": "198.51.100.2, 10.0.0.1" })), "198.51.100.2");
  assert.equal(addressFrom(h({ "x-real-ip": "<script>" })), "");
  assert.equal(addressFrom(null), "");
});

test("device label is short and never the raw string", () => {
  assert.equal(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36"), "Chrome on Windows");
  assert.equal(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17 Safari/604.1"), "Safari on iOS");
  assert.equal(deviceLabel(""), "Unknown device");
});

test("addresses are masked", () => {
  assert.equal(maskAddress("203.0.113.42"), "203.0.113.x");
  assert.equal(maskAddress("2001:db8:1:2::3"), "2001:db8:1:x");
  assert.equal(maskAddress(""), "");
});

test("a run of wrong passwords reads as one line", () => {
  const ev = (id: string, kind: SecurityEvent["kind"]): SecurityEvent => ({ id, kind, label: kind, device: "d", ip: "", at: "" });
  const rows = groupEvents([ev("1", "sign_in_failed"), ev("2", "sign_in_failed"), ev("3", "sign_in"), ev("4", "sign_in_failed")]);
  assert.deepEqual(rows.map((r) => [r.id, r.count]), [["1", 2], ["3", 1], ["4", 1]]);
});
