/**
 * Create a coin: rules shared by the form and the server. Pure, tested in coin-maker-core.test.ts.
 *
 * Paper coins live on chain id "paper" and are priced by a bonding curve shaped like pump.fun's:
 * v_usd x v_tokens stays constant, a buy adds dollars and takes coins, a sell does the reverse.
 * Nobody gets free coins, the maker included, and there are no fees.
 */
import type { Token } from "./market";
import { nameProblem, bioProblem } from "./identity-guard-core.ts";
import { isSafeAvatar } from "./security-core.ts";

export const PAPER_CHAIN = "paper";
/** Dollars the curve starts with (virtual: they set the first price, nobody can take them out). */
export const START_V_USD = 4_500;
/** The curve starts with a little more than the supply, as pump.fun's does (1.073B for a 1B coin). */
export const CURVE_FACTOR = 1.073;
/** Share of the supply sold when a coin graduates (793.1M of 1B on pump.fun). */
export const GRADUATE_AT = 0.7931;
/** The last sliver of supply never sells, so the price can't run away to infinity. */
export const MAX_SOLD = 0.995;

export const SUPPLIES = [1_000_000, 100_000_000, 1_000_000_000, 100_000_000_000] as const;
export const DEFAULT_SUPPLY = 1_000_000_000;

export const NAME_MAX = 32;
export const SYMBOL_MAX = 10;
export const DESCRIPTION_MAX = 280;
export const LINK_MAX = 120;
/** Length of the picture's data URL (the form shrinks pictures to fit). */
export const IMAGE_MAX = 160_000;
export const COINS_PER_DAY = 5;
export const LAUNCHES_PER_DAY = 10;
/** What one account can have invested in made coins at once. */
export const MADE_COIN_CASH = 10_000;
export const MIN_BUY = 5;

export type CoinDraft = {
  name: string;
  symbol: string;
  description: string;
  image: string;
  website: string;
  xUrl: string;
  telegram: string;
  supply: number;
};

export const EMPTY_DRAFT: CoinDraft = { name: "", symbol: "", description: "", image: "", website: "", xUrl: "", telegram: "", supply: DEFAULT_SUPPLY };

function line(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return (
    value
      // Control, bidi-override and zero-width characters can disguise a name.
      // eslint-disable-next-line no-control-regex -- stripping them is the point
      .replace(/[\u0000-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max)
      .trim()
  );
}

export function cleanSymbol(value: unknown): string {
  return typeof value === "string" ? value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, SYMBOL_MAX) : "";
}

/** An https link, "" when empty, or null when it can't be used. "x.com/me" gets https:// added. */
export function cleanUrl(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return "";
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "https:" || !url.hostname.includes(".") || url.username || url.password) return null;
    const out = url.toString();
    return out.length <= LINK_MAX ? out : null;
  } catch {
    return null;
  }
}

export type DraftField = "name" | "symbol" | "description" | "image" | "website" | "xUrl" | "telegram" | "supply";
export type DraftProblems = Partial<Record<DraftField, string>>;

/** Clean what was typed and say what's wrong with it, field by field. Used by the form and the server. */
export function checkDraft(input: Partial<Record<keyof CoinDraft, unknown>>, kind: "paper" | "real"): { draft: CoinDraft; problems: DraftProblems } {
  const problems: DraftProblems = {};
  const name = line(input.name, NAME_MAX);
  const symbol = cleanSymbol(input.symbol);
  const description = line(input.description, DESCRIPTION_MAX);
  const image = typeof input.image === "string" ? input.image : "";
  const supply = kind === "real" ? DEFAULT_SUPPLY : Number(input.supply);

  if (name.length < 2) problems.name = "Give it a name (2 characters or more).";
  else if (new TextEncoder().encode(name).length > NAME_MAX) problems.name = "That name is too long. Emoji count as several characters.";
  else if (nameProblem(name)) problems.name = nameProblem(name);
  if (symbol.length < 2) problems.symbol = "Pick a ticker: 2 to 10 letters or numbers.";
  else if (nameProblem(symbol)) problems.symbol = nameProblem(symbol);
  if (bioProblem(description)) problems.description = "Descriptions can't mention seed phrases or private keys.";
  if (image && !isSafeAvatar(image, IMAGE_MAX)) problems.image = "Use a PNG, JPG, WebP or GIF picture.";
  else if (!image && kind === "real") problems.image = "A real coin needs a picture.";
  if (!(SUPPLIES as readonly number[]).includes(supply)) problems.supply = "Pick one of the supplies.";

  const links = { website: cleanUrl(input.website), xUrl: cleanUrl(input.xUrl), telegram: cleanUrl(input.telegram) };
  for (const key of ["website", "xUrl", "telegram"] as const) if (links[key] === null) problems[key] = "Use a normal https link.";
  const host = (url: string | null) => (url ? new URL(url).hostname.replace(/^(www|mobile)\./, "") : "");
  if (links.xUrl && !["x.com", "twitter.com"].includes(host(links.xUrl))) problems.xUrl = "That isn't an X link.";
  if (links.telegram && !["t.me", "telegram.me"].includes(host(links.telegram))) problems.telegram = "That isn't a Telegram link.";

  return {
    draft: { name, symbol, description, image, website: links.website ?? "", xUrl: links.xUrl ?? "", telegram: links.telegram ?? "", supply },
    problems,
  };
}

export function firstProblem(problems: DraftProblems): string {
  return Object.values(problems).find(Boolean) ?? "";
}

/** "just now", "5m ago", "3h ago", "2d ago". */
export function agoLabel(at: number, now = Date.now()): string {
  const mins = Math.floor((now - at) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  return mins < 1440 ? `${Math.floor(mins / 60)}h ago` : `${Math.floor(mins / 1440)}d ago`;
}

/* ---------- ids ---------- */

/** Paper coin address: "mt" plus 22 lowercase letters and digits, so it can't pass for a real mint. */
export function isPaperAddress(value: unknown): value is string {
  return typeof value === "string" && /^mt[a-z0-9]{22}$/.test(value);
}

export function isLaunchId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9]{10}$/.test(value);
}

const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

export function randomId(length: number): string {
  let out = "";
  while (out.length < length) {
    // 252 = 7 x 36, so every character is equally likely.
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) if (byte < 252 && out.length < length) out += ID_CHARS[byte % 36];
  }
  return out;
}

/* ---------- curve ---------- */

export type Curve = { vUsd: number; vTokens: number; supply: number };

export function newCurve(supply: number): Curve {
  return { vUsd: START_V_USD, vTokens: supply * CURVE_FACTOR, supply };
}

export function curvePrice(curve: Curve): number {
  return curve.vTokens > 0 ? curve.vUsd / curve.vTokens : 0;
}

/** The curve behind a price, for quoting on the ticket without another request. */
export function curveAt(price: number, supply: number): Curve {
  const k = START_V_USD * supply * CURVE_FACTOR;
  const vUsd = Math.sqrt(k * price);
  return { vUsd, vTokens: vUsd > 0 ? k / vUsd : 0, supply };
}

export type CurveQuote = { ok: boolean; qty: number; usd: number; avg: number; impactPct: number };
const NO_QUOTE: CurveQuote = { ok: false, qty: 0, usd: 0, avg: 0, impactPct: 0 };

/** Fewest coins the curve may be left with. */
export function curveFloor(supply: number): number {
  return supply * (CURVE_FACTOR - MAX_SOLD);
}

export function quoteBuy(curve: Curve, usd: number): CurveQuote {
  if (!(usd > 0) || !(curve.vTokens > 0)) return NO_QUOTE;
  const after = (curve.vUsd * curve.vTokens) / (curve.vUsd + usd);
  if (after < curveFloor(curve.supply)) return NO_QUOTE;
  const qty = curve.vTokens - after;
  const avg = usd / qty;
  return { ok: true, qty, usd, avg, impactPct: (avg / curvePrice(curve) - 1) * 100 };
}

export function quoteSell(curve: Curve, qty: number): CurveQuote {
  if (!(qty > 0) || !(curve.vTokens > 0)) return NO_QUOTE;
  const usd = curve.vUsd - (curve.vUsd * curve.vTokens) / (curve.vTokens + qty);
  const avg = usd / qty;
  return { ok: true, qty, usd, avg, impactPct: (1 - avg / curvePrice(curve)) * 100 };
}

/** Share of the supply people hold, 0 to 1. */
export function soldShare(curve: Curve): number {
  return Math.min(1, Math.max(0, CURVE_FACTOR - curve.vTokens / curve.supply));
}

/** Progress to graduation, 0 to 100. */
export function gradProgress(curve: Curve): number {
  return Math.min(100, (soldShare(curve) / GRADUATE_AT) * 100);
}

/** Paper dollars people have in the coin. */
export function raisedUsd(curve: Curve): number {
  return Math.max(0, curve.vUsd - START_V_USD);
}

/* ---------- shapes sent to the desk ---------- */

export type PaperCoin = {
  id: string;
  name: string;
  symbol: string;
  hasImage: boolean;
  description: string;
  supply: number;
  vUsd: number;
  vTokens: number;
  created: number;
  graduated: boolean;
  removed: boolean;
  change: Token["change"];
  volumes: Token["change"];
  buys24: number;
  sells24: number;
  buys5: number;
  sells5: number;
};

export function paperToken(coin: PaperCoin): Token {
  const curve = { vUsd: coin.vUsd, vTokens: coin.vTokens, supply: coin.supply };
  const price = curvePrice(curve);
  return {
    id: `${PAPER_CHAIN}:${coin.id}`,
    chain: PAPER_CHAIN,
    address: coin.id,
    // The chart polls by pair; a paper coin is its own pair.
    pair: coin.id,
    symbol: coin.symbol,
    name: coin.name,
    image: coin.hasImage ? `/api/ci/${coin.id}` : undefined,
    price,
    change: coin.change,
    volume: coin.volumes.h24,
    volumes: coin.volumes,
    liquidity: raisedUsd(curve),
    marketCap: price * coin.supply,
    url: `/app?coin=${PAPER_CHAIN}:${coin.id}`,
    dex: "memetrack",
    created: coin.created,
    buys24: coin.buys24,
    sells24: coin.sells24,
    buys5: coin.buys5,
    sells5: coin.sells5,
    description: coin.description || undefined,
  };
}

export function isPaperToken(token: { chain: string }): boolean {
  return token.chain === PAPER_CHAIN;
}

export type PaperCoinDetail = {
  creator: { name: string; boardId: string | null };
  description: string;
  links: { label: string; url: string }[];
  sold: number;
  progress: number;
  raised: number;
  graduated: boolean;
  removed: boolean;
  holders: number;
  top: { name: string; boardId: string | null; pct: number; creator: boolean }[];
  trades: { id: number; name: string; side: "buy" | "sell"; usd: number; at: number }[];
};

export type PaperFill = { side: "buy" | "sell"; clientId: string; price: number; qty: number; usd: number; at: number };
export type MadeTradeResult = { ok: true; fill: PaperFill; coin: PaperCoin } | { ok: false; reason: string };

export type MyLaunch = { id: string; name: string; symbol: string; mint: string; signature: string; status: LaunchStatus; at: number };
export type LaunchStatus = "draft" | "sent" | "live" | "failed";
export type MyCoins = {
  paper: PaperCoin[];
  launches: MyLaunch[];
  /** Paper dollars this account can still put into created coins. */
  cash: number;
  /** Why this account can't launch a real coin right now, "" when it can. */
  realBlock: string;
};

/** The JSON a real coin's on-chain link points to, in the layout wallets and pump.fun read. */
export function metadataJson(row: { id: string; name: string; symbol: string; description: string; website: string; xUrl: string; telegram: string }, origin: string) {
  return {
    name: row.name,
    symbol: row.symbol,
    description: row.description,
    image: `${origin}/api/ci/${row.id}`,
    showName: true,
    createdOn: origin,
    ...(row.xUrl ? { twitter: row.xUrl } : {}),
    ...(row.telegram ? { telegram: row.telegram } : {}),
    ...(row.website ? { website: row.website } : {}),
  };
}

/* ---------- real coins: the maker's first buy ---------- */

export const MIN_FIRST_BUY_SOL = 0.001;
/** Kept low on purpose: this is a first buy on your own coin. */
export const MAX_FIRST_BUY_SOL = 20;

/** A typed SOL amount ("0.25", ".25" or "0,25"), or what's wrong with it. */
export function parseFirstBuy(text: string): { sol: number; problem: "" } | { sol: null; problem: string } {
  const typed = text.trim().replace(",", ".");
  if (!typed) return { sol: null, problem: "Type an amount in SOL, or pick None." };
  if (!/^(\d+\.?\d*|\.\d+)$/.test(typed)) return { sol: null, problem: "Use numbers only, like 0.25." };
  const sol = Math.round(Number(typed) * 1e9) / 1e9;
  if (sol < MIN_FIRST_BUY_SOL) return { sol: null, problem: `The smallest first buy is ${MIN_FIRST_BUY_SOL} SOL.` };
  if (sol > MAX_FIRST_BUY_SOL) return { sol: null, problem: `The biggest first buy is ${MAX_FIRST_BUY_SOL} SOL.` };
  return { sol, problem: "" };
}
