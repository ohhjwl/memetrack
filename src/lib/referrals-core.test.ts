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

import { badgeFor, badgeProgress, INVITE_BADGES, joinRate, limeName, rankInviters, type InviterInput } from "./referrals-core.ts";

test("badges follow active friends", () => {
  assert.equal(badgeFor(0), null);
  assert.equal(badgeFor(1)?.id, "scout");
  assert.equal(badgeFor(2)?.id, "scout");
  assert.equal(badgeFor(3)?.id, "recruiter");
  assert.equal(badgeFor(10)?.id, "ambassador");
  assert.equal(badgeFor(49)?.id, "captain");
  assert.equal(badgeFor(500)?.id, "legend");
  for (let i = 1; i < INVITE_BADGES.length; i += 1) assert.ok(INVITE_BADGES[i].at > INVITE_BADGES[i - 1].at);
  assert.equal(limeName("scout"), false);
  assert.equal(limeName("ambassador"), true);
  assert.equal(limeName(null), false);
});

test("badge progress counts toward the next tier", () => {
  assert.deepEqual({ ...badgeProgress(0), current: null, next: badgeProgress(0).next?.id }, { current: null, next: "scout", need: 1, pct: 0 });
  const two = badgeProgress(2);
  assert.equal(two.current?.id, "scout");
  assert.equal(two.next?.id, "recruiter");
  assert.equal(two.need, 1);
  assert.equal(two.pct, 0.5);
  const top = badgeProgress(80);
  assert.equal(top.next, null);
  assert.equal(top.pct, 1);
});

function person(over: Partial<InviterInput>): InviterInput {
  return { userId: "u", id: "aaaaaaaaaaaa", name: "A", hidden: false, active: 0, joined: 0, lastAt: 0, activeAll: 0, ...over };
}

test("inviters rank by active friends, then joined, then who got there first", () => {
  const board = rankInviters(
    [
      person({ userId: "a", id: "a00000000000", active: 2, joined: 5, lastAt: 10, activeAll: 2 }),
      person({ userId: "b", id: "b00000000000", active: 4, joined: 4, lastAt: 50, activeAll: 12 }),
      person({ userId: "c", id: "c00000000000", active: 2, joined: 5, lastAt: 5, activeAll: 3 }),
      person({ userId: "d", id: "d00000000000", active: 0, joined: 9, lastAt: 0 }),
      person({ userId: "e", id: "e00000000000", active: 9, joined: 9, lastAt: 1, hidden: true, activeAll: 30 }),
    ],
    "30d",
    "e",
  );
  assert.deepEqual(board.rows.map((r) => r.id), ["b00000000000", "c00000000000", "a00000000000"]);
  assert.deepEqual(board.rows.map((r) => r.rank), [1, 2, 3]);
  assert.equal(board.rows[0].badge, "ambassador");
  assert.equal(board.rows[1].badge, "recruiter");
  // Hidden viewer still sees their own standing, unranked.
  assert.deepEqual(board.mine, { rank: null, active: 9, joined: 9, hidden: true, badge: "captain" });
});

test("the viewer's rank is found past the row limit", () => {
  const people = Array.from({ length: 5 }, (_, i) => person({ userId: `u${i}`, id: `${i}`.padStart(12, "0"), active: 10 - i, joined: 10 - i }));
  const board = rankInviters(people, "all", "u4", 2);
  assert.equal(board.rows.length, 2);
  assert.equal(board.mine?.rank, 5);
  assert.equal(rankInviters(people, "all", "nobody").mine, null);
});

test("join rate", () => {
  assert.equal(joinRate(0, 0), null);
  assert.equal(joinRate(40, 10), 25);
  assert.equal(joinRate(3, 9), 100);
});
