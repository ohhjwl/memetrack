import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanCardParam,
  emptySeasonCard,
  seasonCardImagePath,
  seasonCardPath,
  seasonCardText,
  topPercentText,
} from "./season-card-core.ts";

test("topPercentText rounds up and hides when there is nothing to brag about", () => {
  assert.equal(topPercentText(1, 100), "Top 1%");
  assert.equal(topPercentText(13, 100), "Top 13%");
  assert.equal(topPercentText(7, 50), "Top 14%");
  assert.equal(topPercentText(50, 50), "");
  assert.equal(topPercentText(0, 50), "");
  assert.equal(topPercentText(60, 50), "");
});

test("paths and the t parameter", () => {
  assert.equal(seasonCardPath("abcdef012345", 4), "/seasons/4?t=abcdef012345");
  assert.equal(seasonCardImagePath("abcdef012345", 4), "/api/share-image/season/abcdef012345/4");
  assert.equal(seasonCardImagePath("abcdef012345", 4, 9), "/api/share-image/season/abcdef012345/4?v=9");
  assert.equal(cleanCardParam("abcdef012345"), "abcdef012345");
  assert.equal(cleanCardParam("ABCDEF012345"), "");
  assert.equal(cleanCardParam("<script>"), "");
  assert.equal(cleanCardParam(undefined), "");
});

test("seasonCardText names a podium place or the rank", () => {
  const base = { season: 3, entrants: 40, returnPct: 12.34 };
  assert.equal(seasonCardText({ ...base, rank: 2, place: 2 }), "Finished 2nd in MemeTrack Season 3, +12.3% on a $10,000 paper book.");
  assert.equal(seasonCardText({ ...base, rank: 9, place: 0 }), "Finished #9 of 40 in MemeTrack Season 3, +12.3% on a $10,000 paper book.");
});

test("emptySeasonCard is not found and reveals nothing", () => {
  const card = emptySeasonCard("abcdef012345", "2026-12-07");
  assert.equal(card.found, false);
  assert.equal(card.season, 2);
  assert.equal(card.name, "");
});
