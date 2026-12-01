import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ATA_PROGRAM, SYSTEM_PROGRAM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from "./solana-programs.ts";

// v3 shipped a mistyped Associated Token program id, so the swap fee account could never open.
test("program ids are the canonical ones", () => {
  assert.equal(ATA_PROGRAM, "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
  assert.equal(TOKEN_PROGRAM, "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
  assert.equal(TOKEN_2022_PROGRAM, "TokenzQdBNbLqP7VpwQoCh9Q8WVuLc3kPpn6uiqAaKs");
  assert.equal(SYSTEM_PROGRAM, "11111111111111111111111111111111");
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test("no other file types its own program id", () => {
  const root = new URL("..", import.meta.url).pathname;
  const offenders = files(root).filter(
    (path) => !/solana-programs(\.test)?\.ts$/.test(path) && /"(ATokenGP|Tokenkeg|Tokenz)[1-9A-HJ-NP-Za-km-z]+"/.test(readFileSync(path, "utf8")),
  );
  assert.deepEqual(offenders, []);
});
