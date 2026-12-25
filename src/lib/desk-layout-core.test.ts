import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addMyLayout,
  parseMyLayouts,
  MY_LAYOUTS_MAX,
  DESK_PANELS,
  LAYOUT_PRESETS,
  WIDTH_MAX,
  WIDTH_MIN,
  defaultLayout,
  fluidColumn,
  matchPreset,
  movePanel,
  normalizeLayout,
  phonePanels,
  nudgePanel,
  resizePair,
  sanitizeStoredLayout,
  setShown,
  setWidth,
  visibleIn,
  type PanelDef,
} from "./desk-layout-core.ts";

function allIds(layout: ReturnType<typeof defaultLayout>) {
  return [...layout.columns.left, ...layout.columns.center, ...layout.columns.right].sort();
}

test("default layout puts every panel in its home column once", () => {
  const layout = defaultLayout();
  assert.deepEqual(allIds(layout), DESK_PANELS.map((p) => p.id).sort());
  assert.deepEqual(visibleIn(layout, "center"), ["tokens"]);
  assert.deepEqual(layout.hidden, DESK_PANELS.filter((p) => p.startHidden).map((p) => p.id));
});

test("normalize handles junk", () => {
  assert.deepEqual(normalizeLayout(null), defaultLayout());
  assert.deepEqual(normalizeLayout("x"), defaultLayout());
  assert.deepEqual(normalizeLayout({ columns: 5, widths: "a" }), defaultLayout());
});

test("normalize drops unknown and duplicate ids and clamps numbers", () => {
  const layout = normalizeLayout({
    columns: { left: ["tokens", "nope", "tokens"], center: ["hot"], right: [] },
    hidden: ["hot", "ghost"],
    widths: { left: 5, right: 99999 },
    sizes: { tokens: 100, hot: -1 },
  });
  assert.deepEqual(layout.columns.left.slice(0, 1), ["tokens"]);
  assert.equal(layout.columns.left.filter((id) => id === "tokens").length, 1);
  assert.deepEqual(allIds(layout), DESK_PANELS.map((p) => p.id).sort());
  assert.deepEqual(layout.hidden, ["hot", ...DESK_PANELS.filter((p) => p.startHidden).map((p) => p.id)]);
  assert.equal(layout.widths.left, WIDTH_MIN);
  assert.equal(layout.widths.right, WIDTH_MAX);
  assert.equal(layout.sizes.tokens, 6);
  assert.equal(layout.sizes.hot, 0.15);
});

test("a new panel in the catalog slots into its home column of an old saved layout", () => {
  const catalog: PanelDef[] = [
    ...DESK_PANELS,
    { id: "pnl-calendar", title: "P&L calendar", blurb: "", column: "right", size: 1, pane: "feed" },
    { id: "beta", title: "Beta", blurb: "", column: "left", size: 1, pane: "hot", startHidden: true },
  ];
  const saved = movePanel(defaultLayout(), "tokens", "left", 0);
  const layout = normalizeLayout(saved, catalog);
  assert.equal(layout.columns.right.at(-1), "pnl-calendar");
  assert.deepEqual(layout.columns.left.slice(0, 1), ["tokens"]);
  assert.ok(layout.hidden.includes("beta"));
  assert.ok(!layout.hidden.includes("pnl-calendar"));
});

test("show, hide, move and nudge", () => {
  // Panels that start hidden sit at the end of the column and aren't part of this test.
  const PARKED = DESK_PANELS.filter((p) => p.startHidden).map((p) => p.id);
  let layout = setShown(defaultLayout(), "hot", false);
  assert.deepEqual(visibleIn(layout, "left"), ["narratives", "traders"]);
  layout = setShown(layout, "hot", true);
  assert.deepEqual(visibleIn(layout, "left"), ["hot", "narratives", "traders"]);
  layout = movePanel(layout, "callouts", "left", 0);
  assert.deepEqual(layout.columns.left.filter((id) => !PARKED.includes(id)), ["callouts", "hot", "narratives", "traders"]);
  assert.ok(!layout.columns.right.includes("callouts"));
  layout = nudgePanel(layout, "callouts", 1);
  assert.deepEqual(layout.columns.left.filter((id) => !PARKED.includes(id)), ["hot", "callouts", "narratives", "traders"]);
  // Nudge skips hidden panels.
  layout = setShown(layout, "callouts", false);
  layout = setShown(layout, "narratives", false);
  layout = nudgePanel(layout, "traders", -1);
  assert.deepEqual(layout.columns.left.filter((id) => !PARKED.includes(id)), ["traders", "callouts", "narratives", "hot"]);
  assert.equal(nudgePanel(layout, "traders", -1), layout);
});

test("widths clamp", () => {
  assert.equal(setWidth(defaultLayout(), "left", 10).widths.left, WIDTH_MIN);
  assert.equal(setWidth(defaultLayout(), "right", 400.4).widths.right, 400);
});

test("resizePair keeps the pair's total weight and honours the minimum", () => {
  const base = defaultLayout();
  const before = base.sizes.hot + base.sizes.traders;
  const next = resizePair(base, "hot", "traders", [200, 400], 100);
  assert.ok(Math.abs(next.sizes.hot + next.sizes.traders - before) < 0.01);
  assert.ok(next.sizes.hot > base.sizes.hot);
  const squeezed = resizePair(base, "hot", "traders", [200, 400], -1000, 96);
  assert.ok(Math.abs(squeezed.sizes.hot / (squeezed.sizes.hot + squeezed.sizes.traders) - 96 / 600) < 0.01);
});

test("fluid column falls back when the middle is empty", () => {
  let layout = defaultLayout();
  assert.equal(fluidColumn(layout), "center");
  layout = setShown(layout, "tokens", false);
  assert.equal(fluidColumn(layout), "right");
  for (const id of ["positions", "tape", "callouts"]) layout = setShown(layout, id, false);
  assert.equal(fluidColumn(layout), "left");
  for (const id of ["hot", "narratives", "traders"]) layout = setShown(layout, id, false);
  assert.equal(fluidColumn(layout), null);
});

test("presets are valid and recognised", () => {
  for (const preset of LAYOUT_PRESETS) {
    const layout = normalizeLayout(preset.build());
    assert.deepEqual(allIds(layout), DESK_PANELS.map((p) => p.id).sort(), preset.id);
    assert.equal(matchPreset(layout), preset.id);
  }
  assert.equal(matchPreset(setWidth(defaultLayout(), "left", 400)), null);
});

test("server sanitize keeps unknown ids but caps junk", () => {
  assert.equal(sanitizeStoredLayout(null), null);
  assert.equal(sanitizeStoredLayout({}), null);
  const stored = sanitizeStoredLayout({
    columns: { left: ["future-panel", "hot", "hot", "Bad Id!"], center: ["tokens"], right: "x" },
    hidden: ["future-panel", 3],
    widths: { left: 1e9 },
    sizes: { "future-panel": 2, "bad id": 1, hot: "x" },
  });
  assert.ok(stored);
  assert.deepEqual(stored.columns.left, ["future-panel", "hot"]);
  assert.deepEqual(stored.columns.right, []);
  assert.deepEqual(stored.hidden, ["future-panel"]);
  assert.equal(stored.widths.left, WIDTH_MAX);
  assert.deepEqual(stored.sizes, { "future-panel": 2 });
});

test("phones follow show/hide but never show an empty tab", () => {
  let layout = defaultLayout();
  assert.deepEqual(phonePanels(layout, "traders"), ["traders"]);
  assert.deepEqual(phonePanels(layout, "feed"), ["positions", "tape", "callouts"]);
  layout = setShown(layout, "calendar", true);
  assert.deepEqual(phonePanels(layout, "feed"), ["positions", "tape", "callouts", "calendar"]);
  layout = setShown(layout, "tokens", false);
  assert.deepEqual(phonePanels(layout, "tokens"), ["tokens"]);
});

test("your own layouts: saved by name, replaced on a repeat, capped, junk dropped", () => {
  const base = defaultLayout();
  let list = addMyLayout([], "  My   desk ", base)!;
  assert.equal(list[0].name, "My desk");
  list = addMyLayout(list, "my DESK", setShown(base, "hot", false))!;
  assert.equal(list.length, 1);
  assert.ok(list[0].layout.hidden.includes("hot"));
  assert.equal(addMyLayout(list, "   ", base), null);
  for (let i = 1; i < MY_LAYOUTS_MAX; i += 1) list = addMyLayout(list, `L${i}`, base)!;
  assert.equal(addMyLayout(list, "one more", base), null);
  assert.equal(parseMyLayouts(JSON.stringify(list)).length, MY_LAYOUTS_MAX);
  assert.deepEqual(parseMyLayouts("nope"), []);
  assert.deepEqual(parseMyLayouts(JSON.stringify([{ name: "x" }, null, { name: "", layout: {} }, 4])), []);
});
