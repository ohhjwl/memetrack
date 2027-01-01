import { test } from "node:test";
import assert from "node:assert/strict";
import { indexToTime, measureText, moveDrawing, nearestLevel, readDrawings, timeToIndex, zoomRange, type DrawItem } from "./draw-core.ts";

const times = [100, 160, 220, 400];

test("times and bar positions convert both ways, between bars, over gaps and past the ends", () => {
  assert.equal(timeToIndex(times, 160, 60), 1);
  assert.equal(timeToIndex(times, 190, 60), 1.5);
  assert.equal(timeToIndex(times, 310, 60), 2.5);
  assert.equal(timeToIndex(times, 460, 60), 4);
  assert.equal(timeToIndex(times, 40, 60), -1);
  for (const index of [-2, 0, 0.25, 1.5, 2.75, 3, 5.5]) assert.ok(Math.abs(timeToIndex(times, indexToTime(times, index, 60), 60) - index) < 1e-9, String(index));
});

test("saved drawings: Lite's old rows still load, broken ones are dropped", () => {
  const old = { id: "a", kind: "line", color: "up", a: { time: 1, price: 2 }, b: { time: 3, price: 4 } };
  const rows = [old, { ...old, b: undefined }, { ...old, kind: "laser" }, { ...old, kind: "text", a: { time: 1, price: null } }, null, { ...old, kind: "brush", pts: [{ time: 1, price: "x" }] }];
  assert.deepEqual(readDrawings(JSON.stringify(rows)), [old]);
  assert.deepEqual(readDrawings("{oops"), []);
  assert.deepEqual(readDrawings(null), []);
});

test("moving a drawing shifts every point, and never to a price below zero", () => {
  const item: DrawItem = { id: "a", kind: "line", color: "up", a: { time: 10, price: 5 }, b: { time: 20, price: 8 } };
  const moved = moveDrawing(item, { time: 0, price: 1 }, { time: 5, price: 2 });
  assert.deepEqual([moved.a, moved.b], [{ time: 15, price: 6 }, { time: 25, price: 9 }]);
  assert.equal(moveDrawing(item, { time: 0, price: 9 }, { time: 0, price: 1 }), item);
});

test("magnet, ruler and zoom", () => {
  assert.equal(nearestLevel({ open: 10, high: 14, low: 8, close: 12 }, 13.2), 14);
  assert.equal(measureText({ time: 0, price: 1 }, { time: 12_000, price: 1.5 }), "+50.0%, 3h 20m");
  assert.equal(measureText({ time: 60, price: 2 }, { time: 0, price: 1.9 }), "-5.00%, 1m");
  assert.equal(measureText({ time: 0, price: 1 }, { time: 86_400, price: 25 }), "25.0x, 1d");
  assert.deepEqual(zoomRange({ from: 0, to: 100 }, 0.5), { from: 25, to: 75 });
  assert.deepEqual(zoomRange({ from: 0, to: 100 }, 0.5, 1), { from: 50, to: 100 });
  assert.deepEqual(zoomRange({ from: 0, to: 100 }, 0.01, 0.5, 10), { from: 45, to: 55 });
});
