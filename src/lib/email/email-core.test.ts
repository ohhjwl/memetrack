import { test } from "node:test";
import assert from "node:assert/strict";
import { esc, explainEmailError, isFromAddress, passwordChangedEmail, resetPasswordEmail } from "./email-core.ts";

const site = "https://www.memetrack.lol";

test("the reset email carries the link in both versions", () => {
  const url = `${site}/reset/${"a".repeat(43)}`;
  const mail = resetPasswordEmail({ site, url, minutes: 60 });
  assert.ok(mail.html.includes(`href="${url}"`));
  assert.ok(mail.text.includes(url));
  assert.match(mail.text, /60 minutes/);
});

test("the changed email links to a new reset", () => {
  assert.ok(passwordChangedEmail({ site }).text.includes("/login?mode=login&forgot=1"));
});

test("html is escaped", () => {
  assert.equal(esc(`<a href="x">'&`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
});

test("send errors say what to fix", () => {
  assert.match(explainEmailError(403, "The memetrack.lol domain is not verified. Please, add and verify your domain"), /DNS records/);
  assert.match(explainEmailError(403, "You can only send testing emails to your own email address"), /until a domain is verified/);
  assert.match(explainEmailError(401, "API key is invalid"), /RESEND_API_KEY/);
  assert.match(explainEmailError(422, "Invalid `from` field."), /EMAIL_FROM/);
  assert.match(explainEmailError(429, "You have reached your daily email sending quota"), /limit/);
  assert.match(explainEmailError(500, ""), /500/);
});

test("from address shapes", () => {
  assert.equal(isFromAddress("MemeTrack <hello@memetrack.lol>"), true);
  assert.equal(isFromAddress("hello@memetrack.lol"), true);
  assert.equal(isFromAddress("MemeTrack hello@memetrack.lol"), false);
  assert.equal(isFromAddress("memetrack.lol"), false);
});
