/**
 * Public rug-watch track record (pure rules). Every flag the live rug watch raises is saved with the
 * coin's price and liquidity at that moment; a day later the coin is looked at again and the flag
 * is graded. The page shows the share of flags that were followed by a real drop, so people can see
 * how far to trust a red flag. Nothing here knows about users.
 */

export type FlagKind = "dev-sell" | "dev-transfer" | "drain" | "bundle-dump";
export type Outcome = "pending" | "rugged" | "dumped" | "held" | "unknown";

export const FLAG_KINDS: FlagKind[] = ["dev-sell", "dev-transfer", "drain", "bundle-dump"];

export const KIND_LABEL: Record<FlagKind, string> = {
  "dev-sell": "Dev sold",
  "dev-transfer": "Dev moved coins",
  drain: "Liquidity drained",
  "bundle-dump": "Bundle dumping",
};

/** A flag is graded once it is this old. */
export const GRADE_AFTER_MS = 24 * 3_600_000;
/** A flag nobody could grade within this long is closed as "unknown". */
export const GIVE_UP_MS = 72 * 3_600_000;

/** Price down this much by grading time counts as "dumped"; liquidity down 70%+ or price down 80%+ is "rugged". */
export const DUMPED_PRICE = -0.5;
export const RUGGED_PRICE = -0.8;
export const RUGGED_LIQ = -0.7;

export function isFlagKind(value: unknown): value is FlagKind {
  return typeof value === "string" && (FLAG_KINDS as string[]).includes(value);
}

export type Snapshot = { price: number | null; liq: number | null };

/** Change as a fraction (-0.5 = down half), null when either side is missing or the base is 0. */
export function change(before: number | null | undefined, after: number | null | undefined): number | null {
  if (typeof before !== "number" || typeof after !== "number" || !(before > 0) || !(after >= 0)) return null;
  return after / before - 1;
}

/**
 * Grade a flag from what the coin looked like when it was raised and a day later. `after` null = the
 * coin could not be found again (unknown, never counted for or against the flag).
 */
export function gradeFlag(at: Snapshot, after: Snapshot | null): Exclude<Outcome, "pending"> {
  if (!after) return "unknown";
  const price = change(at.price, after.price);
  const liq = change(at.liq, after.liq);
  if (price == null && liq == null) return "unknown";
  if ((liq != null && liq <= RUGGED_LIQ) || (price != null && price <= RUGGED_PRICE)) return "rugged";
  if ((price != null && price <= DUMPED_PRICE) || (liq != null && liq <= DUMPED_PRICE)) return "dumped";
  return "held";
}

export type FlagRow = {
  kind: string;
  outcome: string;
  /** Price change after a day as a fraction, null when unknown. */
  priceChange: number | null;
};

export type KindStats = { kind: FlagKind; flags: number; graded: number; hits: number; rate: number | null };

export type TrackSummary = {
  flags: number;
  graded: number;
  pending: number;
  unknown: number;
  /** Graded flags followed by a 50%+ price drop or a 70%+ liquidity drop within a day. */
  hits: number;
  rugged: number;
  /** hits / graded, as a whole percent, null when nothing is graded yet. */
  rate: number | null;
  /** Median price change a day after a flag, as a fraction. */
  medianChange: number | null;
  byKind: KindStats[];
};

function pctOf(hits: number, graded: number) {
  return graded > 0 ? Math.round((hits / graded) * 100) : null;
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function summarize(rows: FlagRow[]): TrackSummary {
  const graded = rows.filter((row) => row.outcome === "rugged" || row.outcome === "dumped" || row.outcome === "held");
  const hits = graded.filter((row) => row.outcome !== "held").length;
  const byKind = FLAG_KINDS.map((kind): KindStats => {
    const mine = graded.filter((row) => row.kind === kind);
    const kindHits = mine.filter((row) => row.outcome !== "held").length;
    return { kind, flags: rows.filter((row) => row.kind === kind).length, graded: mine.length, hits: kindHits, rate: pctOf(kindHits, mine.length) };
  });
  return {
    flags: rows.length,
    graded: graded.length,
    pending: rows.filter((row) => row.outcome === "pending").length,
    unknown: rows.filter((row) => row.outcome === "unknown").length,
    hits,
    rugged: graded.filter((row) => row.outcome === "rugged").length,
    rate: pctOf(hits, graded.length),
    medianChange: median(graded.map((row) => row.priceChange).filter((value): value is number => value != null)),
    byKind,
  };
}

/** Too few graded flags to say anything about a rate. */
export const MIN_GRADED = 10;

export function enoughData(summary: Pick<TrackSummary, "graded">) {
  return summary.graded >= MIN_GRADED;
}

export function outcomeLabel(outcome: string) {
  // "Crashed", not "Rugged": the grade is about the price and pool, never a claim about anyone's intent.
  return outcome === "rugged"
    ? "Crashed 80%+"
    : outcome === "dumped"
      ? "Dumped 50%+"
      : outcome === "held"
        ? "Held up"
        : outcome === "unknown"
          ? "Couldn't re-check"
          : "Checking after 24h";
}

/** "-62%" / "+8%" for a fraction. */
export function changeText(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "n/a";
  const pct = Math.round(value * 100);
  return `${pct > 0 ? "+" : ""}${pct}%`;
}
