import { test } from "node:test";
import assert from "node:assert/strict";
import { claimMessage, cleanRefCode, daysToCreditUsd, emailIdentity, newRefCode, upgradeRewardDays, UPGRADE_MAX_DAYS, UPGRADE_MIN_DAYS } from "./referrals-core.ts";

test("invite codes are 8 safe characters and survive cleaning", () => {
  for (let i = 0; i < 50; i += 1) {
    const code = newRefCode();
    assert.match(code, /^[a-hjkmnp-z2-9]{8}$/);
    assert.equal(cleanRefCode(code), code);
  }
  assert.equal(cleanRefCode(" AbCd2345 "), "abcd2345");
  assert.equal(cleanRefCode("x'; drop"), "");
  assert.equal(cleanRefCode(undefined), "");
});

test("upgrade reward is half the payment as days on the reward plan", () => {
  assert.equal(upgradeRewardDays(10, 10), 15); // Desk month, inviter on Desk
  assert.equal(upgradeRewardDays(20, 5), 60); // Unlimited month, inviter on Starter
  assert.equal(upgradeRewardDays(5, 20), UPGRADE_MIN_DAYS); // floor
  assert.equal(upgradeRewardDays(192, 10), UPGRADE_MAX_DAYS); // cap
  assert.equal(upgradeRewardDays(0, 10), 0);
});

test("paying for a fake friend never earns more than it costs", () => {
  for (const paid of [5, 10, 13.5, 20, 48, 96, 192]) {
    for (const monthly of [5, 10, 20]) {
      const value = daysToCreditUsd(upgradeRewardDays(paid, monthly), monthly);
      assert.ok(value < paid, `paid ${paid} on ${monthly}/mo earned ${value}`);
    }
  }
});

test("email identity folds Gmail dots and plus tags", () => {
  assert.equal(emailIdentity("Jo.Doe+alt@gmail.com"), "jodoe@gmail.com");
  assert.equal(emailIdentity("jodoe@googlemail.com"), "jodoe@gmail.com");
  assert.equal(emailIdentity("jo.doe+x@proton.me"), "jo.doe@proton.me");
  assert.notEqual(emailIdentity("a@x.com"), emailIdentity("b@x.com"));
});

test("claim messages name the inviter", () => {
  assert.match(claimMessage("claimed", "@sam"), /@sam/);
  assert.match(claimMessage("self", ""), /own/);
});
