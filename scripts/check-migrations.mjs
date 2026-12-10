#!/usr/bin/env node
// @ts-check
/**
 * Guard the migrations folder before a deploy.
 *
 * Feature PRs are built in parallel and each reserves a migration number, so
 * two branches can land files with the same numeric prefix. The migrator keys
 * files by basename, so both would still run, but in an order that depends on
 * the rest of the name. That is a silent bug waiting to happen, so CI fails it.
 *
 * Checks: every top-level file is `NNNN_name.sql`, no number is used twice,
 * and no file is empty.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrationProblems } from "./migration-check-core.mjs";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const files = readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile());
const problems = migrationProblems(
  files.map((name) => ({ name, body: readFileSync(join(dir, name), "utf8") })),
);
if (problems.length) {
  for (const p of problems) console.error(`[migrations] ${p}`);
  process.exit(1);
}
console.log(`[migrations] ${files.length} files OK`);
