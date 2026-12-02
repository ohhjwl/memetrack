import { test } from "node:test";
import assert from "node:assert/strict";
import { exportDeviceSettings, importDeviceSettings, resetDeviceSettings, searchSettings } from "./settings-tools.ts";

function memory(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  };
}

test("search finds by label and by terms, best first", () => {
  assert.equal(searchSettings("")[0], undefined);
  assert.equal(searchSettings("slip")[0].label, "Slippage");
  assert.equal(searchSettings("telegram")[0].label, "Phone and Telegram alerts");
  assert.equal(searchSettings("phantom")[0].tab, "wallets");
  assert.ok(searchSettings("export").some((entry) => entry.label === "Backup and reset"));
  assert.deepEqual(searchSettings("zzzz"), []);
});

test("export only carries settings, import restores them", () => {
  const source = memory({
    "mt-theme": '{"bg":"#000000"}',
    "mt-desk-layout:u1": "{}",
    "mt-paper": "big book",
    "mt-saved-wallets": "[]",
    other: "x",
  });
  const backup = exportDeviceSettings(source, new Date("2026-12-02T00:00:00Z"));
  assert.deepEqual(Object.keys(backup.values).sort(), ["mt-desk-layout:u1", "mt-theme"]);
  const target = memory();
  assert.equal(importDeviceSettings(target, JSON.stringify(backup)), 2);
  assert.equal(target.getItem("mt-theme"), '{"bg":"#000000"}');
});

test("import refuses junk and keys it doesn't own", () => {
  const target = memory();
  assert.throws(() => importDeviceSettings(target, "nope"), /isn't a MemeTrack/);
  assert.throws(() => importDeviceSettings(target, '{"app":"x"}'), /isn't a MemeTrack/);
  assert.throws(
    () => importDeviceSettings(target, JSON.stringify({ app: "memetrack", kind: "settings", version: 1, values: { "mt-paper": "x", evil: "y" } })),
    /no settings/,
  );
  assert.equal(target.length, 0);
});

test("reset clears settings but keeps the paper book and wallets", () => {
  const store = memory({ "mt-theme": "a", "mt-desk-layout": "b", "mt-paper": "c", "mt-saved-wallets": "d" });
  assert.equal(resetDeviceSettings(store), 2);
  assert.deepEqual([...store.map.keys()].sort(), ["mt-paper", "mt-saved-wallets"]);
});
