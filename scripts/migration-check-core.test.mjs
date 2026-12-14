import { test } from "node:test";
import assert from "node:assert/strict";
import { migrationProblems } from "./migration-check-core.mjs";

const sql = "create table x (id int);";

test("clean list passes", () => {
  assert.deepEqual(
    migrationProblems([
      { name: "0001_auth.sql", body: sql },
      { name: "0002_profiles.sql", body: sql },
    ]),
    [],
  );
});

test("duplicate number fails", () => {
  const p = migrationProblems([
    { name: "0031_charts.sql", body: sql },
    { name: "0031_orders.sql", body: sql },
  ]);
  assert.equal(p.length, 1);
  assert.match(p[0], /0031 is already used by 0031_charts\.sql/);
});

test("bad name and empty file fail", () => {
  const p = migrationProblems([
    { name: "31-orders.sql", body: sql },
    { name: "0040_empty.sql", body: "-- nothing yet\n" },
  ]);
  assert.equal(p.length, 2);
});

test("dotfiles are ignored", () => {
  assert.deepEqual(migrationProblems([{ name: ".DS_Store", body: "" }]), []);
});
