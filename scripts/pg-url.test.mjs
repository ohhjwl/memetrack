import { test } from "node:test";
import assert from "node:assert/strict";
import { pgConnectionString } from "./pg-url.mjs";

test("Neon's sslmode=require becomes verify-full (what pg already does)", () => {
  assert.equal(
    pgConnectionString("postgresql://u:p@ep-x.neon.tech/db?sslmode=require&channel_binding=require"),
    "postgresql://u:p@ep-x.neon.tech/db?sslmode=verify-full&channel_binding=require",
  );
  assert.equal(pgConnectionString("postgres://h/db?a=1&sslmode=prefer"), "postgres://h/db?a=1&sslmode=verify-full");
  assert.equal(pgConnectionString("postgres://h/db?sslmode=verify-ca"), "postgres://h/db?sslmode=verify-full");
});

test("leaves other strings alone", () => {
  assert.equal(pgConnectionString(undefined), undefined);
  assert.equal(pgConnectionString(""), "");
  assert.equal(pgConnectionString("postgres://h/db"), "postgres://h/db");
  assert.equal(pgConnectionString("postgres://h/db?sslmode=disable"), "postgres://h/db?sslmode=disable");
  assert.equal(pgConnectionString("postgres://h/db?sslmode=verify-full"), "postgres://h/db?sslmode=verify-full");
  assert.equal(pgConnectionString("postgres://h/db?uselibpqcompat=true&sslmode=require"), "postgres://h/db?uselibpqcompat=true&sslmode=require");
});
