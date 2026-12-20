/**
 * Shareable season result cards (pure): the data a season card shows, its text,
 * and its public paths. A card is one trader's finished season: rank, P&L,
 * return, closed trades and win rate. Same privacy rule as every other card:
 * hidden or banned traders never resolve for anyone else.
 */
import { signedPct, signedUsd, ordinalRank, xIntentUrl } from "./share-card-core.ts";
import { seasonNumber } from "./season-core.ts";
import { placeLabel } from "./contest-core.ts";

export { xIntentUrl };

export type SeasonCard = {
  /** False when there is no such result, or the trader is hidden / banned (for anyone but them). */
  found: boolean;
  /** Opaque 12-hex board id. */
  id: string;
  name: string;
  week: string;
  season: number;
  rank: number;
  entrants: number;
  pnl: number;
  returnPct: number;
  sells: number;
  winRate: number | null;
  /** Prize place 1-based, 0 = none. */
  place: number;
  /** True when the trader hides from the board: the public link is off. */
  hidden: boolean;
};

export function emptySeasonCard(id = "", week = ""): SeasonCard {
  return { found: false, id, name: "", week, season: seasonNumber(week), rank: 0, entrants: 0, pnl: 0, returnPct: 0, sells: 0, winRate: null, place: 0, hidden: false };
}

/** "Top 12%" for a rank among entrants, rounded up so nobody is flattered. */
export function topPercentText(rank: number, entrants: number) {
  if (!(rank >= 1) || !(entrants >= 1) || rank > entrants) return "";
  const pct = Math.max(1, Math.ceil((rank * 100) / entrants - 1e-9));
  return pct >= 100 ? "" : `Top ${pct}%`;
}

/** Page a season card link opens: the season's standings, with this card as the preview image. */
export function seasonCardPath(id: string, season: number | string) {
  return `/seasons/${season}?t=${id}`;
}

export function seasonCardImagePath(id: string, season: number | string, version = 0) {
  return `/api/share-image/season/${id}/${season}${version ? `?v=${version}` : ""}`;
}

/** Only a plain 12-hex board id may ride in the `t` query of a season page. */
export function cleanCardParam(value: unknown): string {
  const raw = String(value ?? "");
  return /^[a-f0-9]{12}$/.test(raw) ? raw : "";
}

/** Post text for X and the native share sheet. */
export function seasonCardText(card: Pick<SeasonCard, "season" | "rank" | "entrants" | "returnPct" | "place">) {
  const lead =
    card.place >= 1 && card.place <= 3
      ? `Finished ${placeLabel(card.place)} in MemeTrack Season ${card.season}`
      : `Finished ${ordinalRank(card.rank)} of ${card.entrants} in MemeTrack Season ${card.season}`;
  return `${lead}, ${signedPct(card.returnPct)} on a $10,000 paper book.`;
}

/** What the card's headline figure says, e.g. "+$1,240.50". */
export function seasonCardPnl(card: Pick<SeasonCard, "pnl">) {
  return signedUsd(card.pnl);
}
