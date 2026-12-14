import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanRow, deletePlan, deleteProblem, exportFileName, ownerColumns, safeIdent } from "./account-data-core.ts";

test("safe identifiers", () => {
  assert.equal(safeIdent("paper_trades"), true);
  assert.equal(safeIdent("Paper"), false);
  assert.equal(safeIdent('x"; drop table y'), false);
  assert.equal(safeIdent("1abc"), false);
});

test("owner columns from information_schema", () => {
  const cols = ownerColumns([
    { table_name: "paper_trades", column_name: "user_id" },
    { table_name: "follows", column_name: "follower_id" },
    { table_name: "follows", column_name: "following_id" },
    { table_name: "_migrations", column_name: "user_id" },
    { table_name: "Weird", column_name: "user_id" },
    { table_name: "paper_trades", column_name: "user_id" },
    { table_name: "profiles", column_name: "user_id" },
    { table_name: "payments", column_name: "user_id" },
  ]);
  assert.deepEqual(cols.map((c) => `${c.table}.${c.column}`), ["follows.follower_id", "paper_trades.user_id", "payments.user_id", "profiles.user_id"]);
  assert.deepEqual(deletePlan(cols).map((c) => c.table), ["follows", "paper_trades", "profiles"]);
});

test("clean rows", () => {
  const at = new Date("2026-01-02T03:04:05Z");
  assert.deepEqual(cleanRow({ user_id: "u", p256dh: "k", auth: "a", endpoint: "e", n: 5n, at }), { user_id: "u", n: "5", at: "2026-01-02T03:04:05.000Z" });
});

test("delete form", () => {
  assert.match(deleteProblem({}), /password/);
  assert.match(deleteProblem({ password: "x", phrase: "delet" }), /DELETE/);
  assert.equal(deleteProblem({ password: "x", phrase: " delete " }), "");
});

test("file name", () => {
  assert.equal(exportFileName(new Date("2026-12-10T12:00:00Z")), "memetrack-my-data-2026-12-10.json");
});
