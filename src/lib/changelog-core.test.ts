import { test } from "node:test";
import assert from "node:assert/strict";
import { CHANGELOG, changelogProblems, formatDay, whatsNew, type ChangelogEntry } from "./changelog-core.ts";

const e = (id: string, date: string): ChangelogEntry => ({ id, date, title: id, points: ["x"] });
const list = [e("c", "2026-12-10"), e("b", "2026-12-05"), e("a", "2026-12-01")];

test("the real changelog is valid", () => {
  assert.deepEqual(changelogProblems(CHANGELOG), []);
});

test("first visit shows nothing", () => {
  assert.deepEqual(whatsNew(list, null), { show: null, count: 0, latest: "c" });
});

test("up to date shows nothing", () => {
  assert.equal(whatsNew(list, "c").show, null);
});

test("behind shows the newest with a count", () => {
  const r = whatsNew(list, "a");
  assert.equal(r.show?.id, "c");
  assert.equal(r.count, 2);
});

test("unknown seen id is treated as up to date", () => {
  assert.equal(whatsNew(list, "zzz").show, null);
});

test("problems are caught", () => {
  assert.deepEqual(changelogProblems([e("a", "2026-12-01"), e("a", "2026-12-05")]), ["duplicate id a", "not newest first: a"]);
  assert.deepEqual(changelogProblems([{ ...e("x", "2026-1-1"), path: "//evil" }]), ["bad date x", "bad path x"]);
});

test("formatDay", () => {
  assert.equal(formatDay("2026-12-09"), "December 9, 2026");
});
