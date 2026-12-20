/**
 * Daily digest (pure rules): when it is due, and the text it sends. The digest is a once-a-day push /
 * Telegram note for people who switched it on: biggest moves on the watchlist, rug flags on coins they
 * follow, the paper book's day and when the season ends. Built from data the server already has.
 */

/** Hours after the chosen hour that a late scheduler can still send it (once per day, by key). */
export const DIGEST_WINDOW_HOURS = 2;

export const DEFAULT_DIGEST_HOUR = 13;

export function cleanDigestHour(value: unknown, fallback = DEFAULT_DIGEST_HOUR): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 0 && n <= 23 ? n : fallback;
}

/** True when `now` is inside the send window that starts at `hour` UTC. */
export function digestDue(hour: number, now: number): boolean {
  const utcHour = new Date(now).getUTCHours();
  const since = (utcHour - cleanDigestHour(hour) + 24) % 24;
  return since <= DIGEST_WINDOW_HOURS;
}

/** One key per send window, so a run at 13:05 and one at 14:30 can't both send. Window start decides the date. */
export function digestKey(hour: number, now: number): string {
  const utcHour = new Date(now).getUTCHours();
  const since = (utcHour - cleanDigestHour(hour) + 24) % 24;
  const start = new Date(now - since * 3_600_000);
  return `digest:${start.toISOString().slice(0, 10)}`;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

/**
 * UTC hour that is `localHour` on a clock `offsetMinutes` behind UTC (Date#getTimezoneOffset). Half-hour
 * zones round down (7:00 in India sends at 6:30), so `localHourForUtc` reads back the same hour that was picked.
 */
export function utcHourForLocal(localHour: number, offsetMinutes: number): number {
  return mod(Math.floor((localHour * 60 + offsetMinutes) / 60), 24);
}

export function localHourForUtc(utcHour: number, offsetMinutes: number): number {
  return mod(Math.round((utcHour * 60 - offsetMinutes) / 60), 24);
}

export function hourLabel(hour: number): string {
  const h = mod(Math.round(hour), 24);
  const suffix = h < 12 ? "AM" : "PM";
  return `${h % 12 === 0 ? 12 : h % 12}:00 ${suffix}`;
}

export type DigestMover = { symbol: string; change: number };
export type DigestFlag = { symbol: string; kind: string };

export type DigestInput = {
  /** 24h change of each starred coin we could price. */
  movers: DigestMover[];
  /** How many coins the user stars. */
  watchCount: number;
  /** Rug flags raised in the last day on coins the user stars or holds. */
  flags: DigestFlag[];
  paper: { equity: number; realized24h: number; sells24h: number; open: number } | null;
  /** Live season number and ms left, null when unknown. */
  season: { number: number; msLeft: number } | null;
};

const FLAG_TEXT: Record<string, string> = {
  "dev-sell": "dev sold",
  "dev-transfer": "dev moved coins",
  drain: "liquidity drained",
  "bundle-dump": "bundle dumping",
};

function pct(value: number) {
  const digits = Math.abs(value) >= 100 ? 0 : 1;
  return `${value >= 0 ? "+" : "-"}${Math.abs(value).toFixed(digits)}%`;
}

function usd(value: number) {
  return `${value < 0 ? "-" : ""}$${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

function signedUsd(value: number) {
  return `${value >= 0 ? "+" : "-"}$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function left(ms: number) {
  if (ms <= 0) return "ending now";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 24) return `${Math.max(1, hours)}h`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** The note, or null when there is nothing personal to say (no stars, no paper book, no flags). */
export function buildDigest(input: DigestInput): { title: string; body: string } | null {
  const lines: string[] = [];
  const movers = input.movers.filter((m) => Number.isFinite(m.change));
  if (movers.length) {
    const top = [...movers].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 3);
    lines.push(`Watchlist: ${top.map((m) => `${m.symbol} ${pct(m.change)}`).join(", ")} (24h)`);
  } else if (input.watchCount > 0) {
    lines.push(`Watchlist: ${input.watchCount} ${input.watchCount === 1 ? "coin" : "coins"}, no prices right now`);
  }
  if (input.flags.length) {
    const seen = new Set<string>();
    const parts: string[] = [];
    for (const flag of input.flags) {
      const text = `${flag.symbol} ${FLAG_TEXT[flag.kind] ?? "flagged"}`;
      if (seen.has(text)) continue;
      seen.add(text);
      parts.push(text);
    }
    lines.push(`Rug flags (24h): ${parts.slice(0, 4).join(", ")}${parts.length > 4 ? ` +${parts.length - 4} more` : ""}`);
  }
  if (input.paper) {
    const { equity, realized24h, sells24h, open } = input.paper;
    const day = sells24h > 0 ? `closed ${signedUsd(realized24h)} (${sells24h} ${sells24h === 1 ? "sell" : "sells"})` : "no closed trades";
    lines.push(`Paper book: ${usd(equity)} · ${day} · ${open} open`);
  }
  if (lines.length === 0) return null;
  if (input.season) lines.push(`Season ${input.season.number} ends in ${left(input.season.msLeft)}`);
  return { title: "Your MemeTrack daily digest", body: lines.join("\n") };
}
