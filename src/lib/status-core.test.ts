import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BUCKET_MS,
  ago,
  bucketOf,
  dailyHistory,
  overall,
  probeHealth,
  runnerHealth,
  uptimeLabel,
  worse,
  type Sample,
} from "./status-core.ts";

test("probeHealth", () => {
  assert.equal(probeHealth(true, 300), "up");
  assert.equal(probeHealth(true, 4000), "slow");
  assert.equal(probeHealth(false, 100, 429), "limited");
  assert.equal(probeHealth(false, 100, 503), "down");
  assert.equal(probeHealth(false, 100), "down");
});

test("runnerHealth by age of the last run", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  assert.equal(runnerHealth(null, now, false).health, "unknown");
  assert.equal(runnerHealth(null, now, true).health, "down");
  assert.equal(runnerHealth("2026-12-03T11:58:00Z", now, true).health, "up");
  assert.equal(runnerHealth("2026-12-03T11:51:00Z", now, true).health, "up");
  assert.equal(runnerHealth("2026-12-03T11:30:00Z", now, true).health, "slow");
  assert.equal(runnerHealth("2026-12-03T11:20:00Z", now, true).health, "down");
  assert.equal(runnerHealth("2026-12-03T11:00:00Z", now, true).health, "down");
  assert.equal(runnerHealth("2026-12-03T11:58:00Z", now, true).note, "Last run 2 min ago");
});

test("ago", () => {
  assert.equal(ago(5_000), "5s ago");
  assert.equal(ago(3 * 60_000), "3 min ago");
  assert.equal(ago(5 * 3600_000), "5 h ago");
  assert.equal(ago(3 * 86_400_000), "3 days ago");
});

test("overall headline", () => {
  assert.equal(overall([{ id: "site", health: "up" }, { id: "rugcheck", health: "unknown" }]), "operational");
  assert.equal(overall([{ id: "site", health: "up" }, { id: "rugcheck", health: "down" }]), "degraded");
  assert.equal(overall([{ id: "dexscreener", health: "limited" }]), "degraded");
  assert.equal(overall([{ id: "jupiter", health: "down" }, { id: "site", health: "up" }]), "outage");
});

test("buckets and worse", () => {
  assert.equal(bucketOf(BUCKET_MS * 3 + 1234), BUCKET_MS * 3);
  assert.equal(worse("up", "slow"), "slow");
  assert.equal(worse("down", "limited"), "down");
  assert.equal(worse("unknown", "up"), "up");
});

test("dailyHistory colours days and computes uptime", () => {
  const day = 86_400_000;
  const now = Date.parse("2026-12-03T12:00:00Z");
  const today = Math.floor(now / day) * day;
  const samples: Sample[] = [];
  const add = (at: number, health: Sample["health"]) => samples.push({ at, component: "jupiter", health });
  // Today: 10 good buckets and one blip.
  for (let i = 0; i < 10; i += 1) add(today + i * BUCKET_MS, "up");
  add(today + 11 * BUCKET_MS, "down");
  // Yesterday: an outage of 3 buckets.
  for (let i = 0; i < 7; i += 1) add(today - day + i * BUCKET_MS, "up");
  for (let i = 0; i < 3; i += 1) add(today - day + (10 + i) * BUCKET_MS, "down");
  // Two days ago: rate limited a while.
  add(today - 2 * day, "limited");
  add(today - 2 * day + BUCKET_MS, "up");
  // Another component never counts.
  samples.push({ at: today, component: "site", health: "down" });

  const { cells, uptime } = dailyHistory(samples, "jupiter", now, 7);
  assert.equal(cells.length, 7);
  assert.equal(cells[6].day, "2026-12-03");
  assert.equal(cells[6].health, "slow");
  assert.equal(cells[5].health, "down");
  assert.equal(cells[4].health, "limited");
  assert.equal(cells[0].health, "unknown");
  assert.equal(cells[0].uptime, null);
  assert.equal(cells[5].uptime, 0.7);
  // A day with only a couple of checks, both down, is down.
  const fewDown = dailyHistory([{ at: today, component: "jupiter", health: "down" }], "jupiter", now, 1);
  assert.equal(fewDown.cells[0].health, "down");
  // 23 samples, 4 down.
  assert.equal(uptime, 19 / 23);
});

test("uptimeLabel never rounds an outage up to 100%", () => {
  assert.equal(uptimeLabel(null), "—");
  assert.equal(uptimeLabel(1), "100%");
  assert.equal(uptimeLabel(0.99999), "99.99%");
  assert.equal(uptimeLabel(0.9), "90.0%");
});
