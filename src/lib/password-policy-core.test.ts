import { test } from "node:test";
import assert from "node:assert/strict";
import { weakPasswordProblem } from "./password-policy-core.ts";

test("length rules", () => {
  assert.match(weakPasswordProblem("short"), /at least 8/);
  assert.match(weakPasswordProblem(undefined), /at least 8/);
  assert.match(weakPasswordProblem("a".repeat(129) + "Zz9"), /128/);
});

test("common passwords and their dressed-up versions are refused", () => {
  for (const pw of ["password", "Password123", "12345678", "qwertyuiop", "MemeTrack123", "iloveyou", "Password1!", "Qwerty12", "Welcome2026"]) {
    assert.notEqual(weakPasswordProblem(pw), "", pw);
  }
});

test("repeats and runs are refused", () => {
  assert.notEqual(weakPasswordProblem("aaaaaaaaaa"), "");
  assert.notEqual(weakPasswordProblem("abcdefghij"), "");
  assert.notEqual(weakPasswordProblem("987654321"), "");
});

test("numbers only is refused when short, allowed when long", () => {
  assert.notEqual(weakPasswordProblem("48201937"), "");
  assert.equal(weakPasswordProblem("4820193746582019"), "");
});

test("plain passphrases and mixed passwords pass", () => {
  for (const pw of ["correct horse battery staple", "Tr1ck-Lime-Ink-77", "xk3#Vm9!qLw2", "my dog loves password manager"]) {
    assert.equal(weakPasswordProblem(pw), "", pw);
  }
});

test("not built from the email or name", () => {
  assert.notEqual(weakPasswordProblem("jwlcrypto1", { email: "jwlcrypto@example.com" }), "");
  assert.notEqual(weakPasswordProblem("Jane Smith", { name: "janesmith" }), "");
  assert.equal(weakPasswordProblem("jwlcrypto and a long unrelated tail", { email: "jwlcrypto@example.com" }), "");
});
