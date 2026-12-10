import { test } from "node:test";
import assert from "node:assert/strict";
import { accountWhere, likePattern, pageLabel, parseAccountQuery } from "./account-search-core.ts";

test("parse query", () => {
  assert.deepEqual(parseAccountQuery(undefined), { q: "", filter: "all", offset: 0 });
  assert.deepEqual(parseAccountQuery({ q: "  bob   smith ", filter: "paid", offset: "50" }), { q: "bob smith", filter: "paid", offset: 50 });
  assert.equal(parseAccountQuery({ filter: "drop table" }).filter, "all");
  assert.equal(parseAccountQuery({ offset: -5 }).offset, 0);
  assert.equal(parseAccountQuery({ q: "x".repeat(200) }).q.length, 80);
});

test("like pattern escapes wildcards", () => {
  assert.equal(likePattern("Bob"), "%bob%");
  assert.equal(likePattern("50%_off"), "%50\\%\\_off%");
});

test("where clause uses params only", () => {
  const w = accountWhere({ q: "@Bob'; drop", filter: "banned" });
  assert.deepEqual(w.params, ["%@bob'; drop%", "%bob'; drop%", "@Bob'; drop"]);
  assert.ok(!w.sql.includes("drop"));
  assert.match(w.sql, /p\.banned = true/);
  assert.deepEqual(accountWhere({ q: "", filter: "all" }), { sql: "", params: [] });
  assert.match(accountWhere({ q: "", filter: "new" }).sql, /7 days/);
});

test("page label", () => {
  assert.equal(pageLabel(0, 0, 0), "No accounts");
  assert.equal(pageLabel(0, 1, 1), "1 account");
  assert.equal(pageLabel(0, 50, 1234), "1–50 of 1,234");
  assert.equal(pageLabel(50, 50, 1234), "51–100 of 1,234");
});
