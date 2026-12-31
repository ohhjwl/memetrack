/**
 * Coin comparison (Compare tab): which coins are picked, the rows of the table and the shared
 * chart. Pure, tested in coin-compare-core.test.ts. Safety, holder and market numbers come from
 * the same rules the coin page uses, so a coin never reads differently here than on its own page.
 */
import { isDeskChain, isEvmAddress } from "./chains.ts";
import type { Candle, FrameId } from "./chart-core.ts";
import { flowRows, keyFigures, shareText, WINDOWS } from "./coin-detail-core.ts";
import { readBoard, type HolderBoard } from "./holders-core.ts";
import type { LaunchCheck } from "./launch-check-core.ts";
import type { RugReport, Token, WindowKey } from "./market.ts";
import type { Safety } from "./safety.ts";
import { money, price } from "./utils.ts";

/* ---------- the picked coins ---------- */

export const MAX_COMPARE = 3;
export const COMPARE_KEY = "mt-compare";

/** `hue` is the coin's colour slot. It stays with the coin when another one is removed. */
export type Picked = { id: string; hue: number };

/** One colour per place, apart for every common kind of colour blindness and clear of the up/down colours. */
export const HUES = ["#3987e5", "#c98500", "#d55181"];

const SOLANA = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** A "chain:address" id the comparison can read. Coins made on MemeTrack have no safety or holder data. */
export function isComparable(id: string): boolean {
  const at = id.indexOf(":");
  const chain = id.slice(0, at);
  const address = id.slice(at + 1);
  if (at < 1 || !isDeskChain(chain)) return false;
  return chain === "solana" ? SOLANA.test(address) : isEvmAddress(address);
}

const same = (a: string, b: string) => a === b || (a.includes(":0x") && a.toLowerCase() === b.toLowerCase());
export const isPicked = (list: readonly Picked[], id: string) => list.some((row) => same(row.id, id));

/** Adds a coin. When all places are taken the oldest pick makes room and is returned as `dropped`. */
export function addPick(list: readonly Picked[], id: string): { list: Picked[]; dropped: string | null } {
  if (!isComparable(id) || isPicked(list, id)) return { list: [...list], dropped: null };
  const full = list.length >= MAX_COMPARE;
  const kept = full ? list.slice(list.length - MAX_COMPARE + 1) : [...list];
  const used = new Set(kept.map((row) => row.hue));
  let hue = 0;
  while (used.has(hue)) hue += 1;
  return { list: [...kept, { id, hue }], dropped: full ? list[0].id : null };
}

export const removePick = (list: readonly Picked[], id: string): Picked[] => list.filter((row) => !same(row.id, id));

function fromIds(ids: unknown[]): Picked[] {
  let list: Picked[] = [];
  for (const id of ids) {
    if (list.length >= MAX_COMPARE) break;
    if (typeof id === "string") list = addPick(list, id).list;
  }
  return list;
}

/** Saved picks, read defensively. */
export function parsePicks(raw: string | null): Picked[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const rows = value.filter((row): row is Picked => Boolean(row) && typeof row === "object" && typeof (row as Picked).id === "string");
    const list = fromIds(rows.map((row) => row.id));
    const hues = list.map((item) => rows.find((row) => row.id === item.id)?.hue ?? -1);
    const good = new Set(hues).size === hues.length && hues.every((hue) => Number.isInteger(hue) && hue >= 0 && hue < MAX_COMPARE);
    return good ? list.map((item, i) => ({ ...item, hue: hues[i] })) : list;
  } catch {
    return [];
  }
}

/** `coins` of a shared link: /app?tab=compare&coins=solana:abc,base:0x… */
export const picksFromLink = (param: string | null): Picked[] => (param ? fromIds(param.slice(0, 400).split(",")) : []);
export const compareLink = (origin: string, ids: readonly string[]) => `${origin}/app?tab=compare&coins=${ids.join(",")}`;

/* ---------- the table ---------- */

export type CoinFacts = {
  token: Token;
  safety: Safety;
  rug: RugReport | null;
  check: LaunchCheck | null;
  board: HolderBoard | null;
  /** Still on their way: the row says so instead of showing a dash. */
  pending: { rug: boolean; check: boolean; board: boolean };
};

export type Tone = "up" | "down" | "hot";
export type Cell = { text: string; tone?: Tone; pending?: boolean };
export type CompareRow = { id: string; label: string; hint?: string; cells: Cell[]; /** Index of the coin that is ahead, when one clearly is. */ best: number | null };
export type CompareGroup = { id: "safety" | "holders" | "volume" | "market"; title: string; rows: CompareRow[] };

/** The one coin that is ahead. Null when fewer than two are known, or the leaders read the same on screen. */
export function bestOf(values: readonly (number | null)[], cells: readonly Cell[], better: "high" | "low"): number | null {
  const known = values.flatMap((value, i) => (value != null && Number.isFinite(value) ? [{ value, i }] : []));
  if (known.length < 2) return null;
  known.sort((a, b) => (better === "high" ? b.value - a.value : a.value - b.value));
  return cells[known[0].i].text === cells[known[1].i].text ? null : known[0].i;
}

const percent = (value: number) => shareText(value / 100);
const signed = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(Math.abs(value) >= 100 ? 0 : 1)}%`;
const moveTone = (value: number): Tone | undefined => (Math.abs(value) < 0.05 ? undefined : value > 0 ? "up" : "down");
const scoreTone = (score: number): Tone => (score >= 75 ? "up" : score >= 40 ? "hot" : "down");

export function ageText(created: number | undefined, now: number): string {
  if (!created || created <= 0) return "—";
  const hours = Math.max(0, now - created) / 3_600_000;
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${Math.round(hours)}h`;
  return hours < 24 * 365 ? `${Math.round(hours / 24)}d` : `${(hours / 24 / 365).toFixed(1)}y`;
}

const DEV_TEXT: Record<HolderBoard["dev"]["state"], { text: string; tone?: Tone } | null> = {
  holding: { text: "Holding" },
  buying: { text: "Buying", tone: "up" },
  selling: { text: "Selling", tone: "down" },
  moved: { text: "Moving coins", tone: "down" },
  "sold-out": { text: "Sold out", tone: "hot" },
  launchpad: { text: "Launchpad" },
  unknown: null,
};

type Spec = {
  id: string;
  label: string;
  hint?: string;
  value: (coin: CoinFacts) => number | null;
  /** How the row reads. Left out when `cell` builds it. */
  show?: (value: number) => string;
  tone?: (value: number) => Tone | undefined;
  cell?: (coin: CoinFacts) => { text: string; tone?: Tone } | null;
  better?: "high" | "low";
  waits?: keyof CoinFacts["pending"];
};

function build(coins: CoinFacts[], spec: Spec): CompareRow {
  const values = coins.map(spec.value);
  const cells = coins.map((coin, i): Cell => {
    const value = values[i];
    const made = spec.cell ? spec.cell(coin) : value != null && Number.isFinite(value) ? { text: spec.show!(value), tone: spec.tone?.(value) } : null;
    return made ?? { text: "—", pending: spec.waits ? coin.pending[spec.waits] : false };
  });
  return { id: spec.id, label: spec.label, hint: spec.hint, cells, best: spec.better ? bestOf(values, cells, spec.better) : null };
}

const part = (id: Safety["parts"][number]["id"], label: string, hint: string, waits: keyof CoinFacts["pending"]): Spec => ({
  id: `part-${id}`,
  label,
  hint,
  value: (coin) => coin.safety.parts.find((row) => row.id === id)?.score ?? null,
  show: (n) => `${n}/100`,
  tone: scoreTone,
  better: "high",
  waits,
});

/** Something the contract can still do to holders: no is good, yes is a warning. */
const power = (id: string, label: string, read: (rug: RugReport) => boolean | null): Spec => ({
  id,
  label,
  value: () => null,
  cell: ({ rug }) => {
    const on = rug ? read(rug) : null;
    return on == null ? null : on ? { text: "Yes", tone: "down" } : { text: "No", tone: "up" };
  },
  waits: "rug",
});

/** Every row of the table, grouped. `window` sets the volume and trade rows. */
export function compareGroups(coins: CoinFacts[], window: WindowKey, now = Date.now()): CompareGroup[] {
  const flows = new Map(coins.map((coin) => [coin, flowRows(coin.token, now).find((row) => row.id === window)!]));
  const reads = new Map(coins.map((coin) => [coin, coin.board && coin.board.rows.length ? readBoard(coin.board) : null]));
  const flow = (coin: CoinFacts) => flows.get(coin)!;
  const read = (coin: CoinFacts) => reads.get(coin) ?? null;
  const long = WINDOWS.find((item) => item.id === window)!.label;

  const taxed = coins.some((coin) => coin.rug?.tax);
  const scanned = coins.some((coin) => coin.token.chain === "solana");
  const safety: (Spec | null)[] = [
    { id: "score", label: "Safety score", value: (coin) => coin.safety.score, show: (n) => `${n}/100`, tone: scoreTone, better: "high", waits: "rug" },
    {
      id: "flags",
      label: "Warnings",
      value: () => null,
      cell: (coin) => (coin.safety.score == null ? null : coin.safety.flags.length ? { text: coin.safety.flags.join(", "), tone: "down" } : { text: "None found" }),
      waits: "rug",
    },
    part("rug", "Contract check", "From RugCheck or GoPlus", "rug"),
    part("dev", "Dev wallet", "What they hold, and their past coins", "rug"),
    scanned ? part("launch", "Launch", "Bundles and snipers, Solana only", "check") : null,
    power("mint", "More can be minted", (rug) => rug.mintOn),
    power("freeze", "Wallets can be frozen", (rug) => rug.freezeOn),
    { id: "locked", label: "Liquidity locked", value: (coin) => coin.rug?.locked ?? null, show: percent, tone: (n) => (n < 50 ? "down" : undefined), better: "high", waits: "rug" },
    taxed
      ? {
          id: "tax",
          label: "Buy / sell tax",
          value: () => null,
          cell: ({ rug }) => {
            if (!rug?.tax || (rug.tax.buy == null && rug.tax.sell == null)) return null;
            const side = (n: number | null) => (n == null ? "?" : `${Number(n.toFixed(1))}%`);
            return { text: `${side(rug.tax.buy)} / ${side(rug.tax.sell)}`, tone: Math.max(rug.tax.buy ?? 0, rug.tax.sell ?? 0) >= 10 ? "down" : undefined };
          },
          waits: "rug",
        }
      : null,
  ];
  const holders: Spec[] = [
    { id: "count", label: "Holders", value: (coin) => coin.board?.totalHolders ?? coin.rug?.totalHolders ?? null, show: (n) => Math.round(n).toLocaleString("en-US"), better: "high", waits: "board" },
    { id: "top10", label: "Top 10 hold", hint: "Pools and burns not counted", value: (coin) => read(coin)?.top10Pct ?? null, show: percent, tone: (n) => (n >= 50 ? "down" : undefined), better: "low", waits: "board" },
    { id: "biggest", label: "Biggest wallet", value: (coin) => (read(coin) ? (coin.board!.rows.find((row) => row.person)?.pct ?? null) : null), show: percent, tone: (n) => (n >= 20 ? "down" : undefined), better: "low", waits: "board" },
    { id: "insiders", label: "Insiders hold", hint: "Dev, bundle and sniper wallets", value: (coin) => read(coin)?.insiderPct ?? null, show: percent, tone: (n) => (n >= 15 ? "down" : undefined), better: "low", waits: "board" },
    { id: "dev", label: "Dev holds", value: (coin) => coin.board?.dev.nowPct ?? null, show: percent, better: "low", waits: "board" },
    { id: "devstate", label: "Dev is", value: () => null, cell: (coin) => (coin.board ? DEV_TEXT[coin.board.dev.state] : null), waits: "board" },
  ];
  const volume: Spec[] = [
    { id: "volume", label: `Volume, ${long}`, value: (coin) => flow(coin).volume, show: money, better: "high" },
    { id: "change", label: `Price, ${long}`, value: (coin) => coin.token.change[window], show: signed, tone: moveTone },
    { id: "trades", label: `Trades, ${long}`, value: (coin) => (flow(coin).buys == null ? null : flow(coin).buys! + (flow(coin).sells ?? 0)), show: (n) => n.toLocaleString("en-US"), better: "high" },
    { id: "buys", label: "Share that are buys", value: (coin) => flow(coin).buyShare, show: (n) => `${Math.round(n * 100)}%` },
    { id: "avg", label: "Average trade, 24h", value: (coin) => keyFigures(coin.token, now).avgTrade, show: money },
    { id: "turnover", label: "Volume / liquidity, 24h", value: (coin) => keyFigures(coin.token, now).turnover, show: (n) => `${n.toFixed(n >= 10 ? 0 : 1)}x` },
  ];
  const market: Spec[] = [
    { id: "cap", label: "Market cap", value: (coin) => coin.token.marketCap || null, show: money },
    { id: "price", label: "Price", value: (coin) => coin.token.price || null, show: price },
    { id: "liquidity", label: "Liquidity", value: (coin) => coin.token.liquidity || null, show: money, better: "high" },
    { id: "depth", label: "Liquidity / market cap", hint: "Under 3% is thin", value: (coin) => keyFigures(coin.token, now).depth, show: shareText, tone: (n) => (n < 0.03 ? "down" : undefined), better: "high" },
    { id: "age", label: "Pool age", value: () => null, cell: (coin) => ({ text: ageText(coin.token.created, now) }) },
  ];
  const rows = (specs: (Spec | null)[]) => specs.filter((spec) => spec !== null).map((spec) => build(coins, spec));
  return [
    { id: "safety", title: "Safety", rows: rows(safety) },
    { id: "holders", title: "Holders", rows: rows(holders) },
    { id: "volume", title: "Volume and trades", rows: rows(volume) },
    { id: "market", title: "Size", rows: rows(market) },
  ];
}

/** The four answers people came for, each naming the coin ahead (null: too close, or not known). */
export function headlines(groups: CompareGroup[]): { id: string; label: string; best: number | null; value: string; pending: boolean }[] {
  const pick = (group: CompareGroup["id"], row: string, label: string) => {
    const found = groups.find((item) => item.id === group)?.rows.find((item) => item.id === row);
    const best = found?.best ?? null;
    return { id: row, label, best, value: best == null || !found ? "" : found.cells[best].text, pending: Boolean(found?.cells.some((cell) => cell.pending)) };
  };
  return [pick("safety", "score", "Best safety score"), pick("holders", "top10", "Least held by the top 10"), pick("volume", "volume", "Most volume"), pick("market", "liquidity", "Deepest pool")];
}

/* ---------- the chart ---------- */

export type SpanId = "1h" | "6h" | "24h" | "7d" | "30d";
export const SPANS: { id: SpanId; label: string; long: string; frame: FrameId; seconds: number; step: number }[] = [
  { id: "1h", label: "1H", long: "1 hour", frame: "1m", seconds: 3600, step: 60 },
  { id: "6h", label: "6H", long: "6 hours", frame: "5m", seconds: 6 * 3600, step: 300 },
  { id: "24h", label: "24H", long: "24 hours", frame: "15m", seconds: 86_400, step: 900 },
  { id: "7d", label: "7D", long: "7 days", frame: "1H", seconds: 7 * 86_400, step: 3600 },
  { id: "30d", label: "30D", long: "30 days", frame: "4H", seconds: 30 * 86_400, step: 4 * 3600 },
];

/** Shared time grid (UTC seconds), on round steps so it only moves when a new one starts. The last point is "now". */
export function gridTimes(span: { seconds: number; step: number }, nowSeconds: number): number[] {
  const last = Math.floor(nowSeconds / span.step) * span.step;
  const out: number[] = [];
  for (let at = last - span.seconds; at <= last; at += span.step) out.push(at);
  return nowSeconds > last ? [...out, nowSeconds] : out;
}

export type RelativeLine = {
  /** Price at each grid time as a share of the starting price (1 = unchanged); null before trading began. */
  ratios: (number | null)[];
  /** Set when the coin has no price at the left edge: its line starts here instead. */
  startsAt: number | null;
};

/**
 * One coin's line, starting from 1 at the left edge, so coins at any price share one axis. Quiet
 * stretches have no candles, so the last price carries over. `live` ends the line at the price shown in the table.
 */
export function relativeLine(candles: readonly Candle[], times: readonly number[], step: number, live: number): RelativeLine {
  const rows = candles.filter((row) => row.close > 0 && row.open > 0).sort((a, b) => a.time - b.time);
  let next = 0;
  let last: number | null = null;
  const prices = times.map((at, i) => {
    // A candle counts once it has closed. One that opens right here gives its opening price.
    while (next < rows.length && rows[next].time + step <= at) last = rows[next++].close;
    if (i === times.length - 1 && live > 0) return rows.length ? live : null;
    const open = rows[next];
    return last ?? (open && open.time <= at ? open.open : null);
  });
  const first = prices.findIndex((value) => value != null);
  if (first < 0) return { ratios: prices, startsAt: null };
  const base = prices[first]!;
  return { ratios: prices.map((value) => (value == null ? null : value / base)), startsAt: first > 0 ? times[first] : null };
}

/** Memecoins can be 50x apart. Past this spread a normal axis would flatten the others, so the chart goes logarithmic. */
export function needsLog(lines: readonly RelativeLine[]): boolean {
  const all = lines.flatMap((line) => line.ratios.filter((value): value is number => value != null && value > 0));
  return all.length > 0 && Math.max(...all) / Math.min(...all) > 6;
}

export const ratioText = (ratio: number) => signed((ratio - 1) * 100);
