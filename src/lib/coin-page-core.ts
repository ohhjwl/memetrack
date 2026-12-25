/**
 * Public coin pages (`/c/<chain>/<address>`): pure helpers, tested in coin-page-core.test.ts.
 * A page anyone can open without signing in, with a link-preview image, so a coin shared from
 * MemeTrack (or found on Google) shows its price card instead of a sign-in wall.
 */

export const COIN_PAGE_CHAINS = ["solana", "base", "bsc", "ethereum"] as const;
export type CoinPageChain = (typeof COIN_PAGE_CHAINS)[number];

/** Short names people type: /c/sol/<mint>, /c/bnb/0x…, /c/eth/0x…. */
const ALIASES: Record<string, CoinPageChain> = { sol: "solana", bnb: "bsc", eth: "ethereum" };

const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function parseCoinPage(chain: unknown, address: unknown): { chain: CoinPageChain; address: string } | null {
  if (typeof chain !== "string" || typeof address !== "string") return null;
  const lower = chain.toLowerCase();
  const name = (ALIASES[lower] ?? lower) as CoinPageChain;
  if (!COIN_PAGE_CHAINS.includes(name)) return null;
  const raw = address.trim().replace(/\.png$/, "");
  if (name === "solana") return SOLANA_ADDRESS.test(raw) ? { chain: name, address: raw } : null;
  return EVM_ADDRESS.test(raw) ? { chain: name, address: raw.toLowerCase() } : null;
}

export function coinPagePath(chain: string, address: string) {
  return `/c/${encodeURIComponent(chain)}/${encodeURIComponent(address)}`;
}

export function coinImagePath(chain: string, address: string, version = "") {
  const base = `/api/share-image/coin/${encodeURIComponent(chain)}/${encodeURIComponent(address)}.png`;
  return version ? `${base}?v=${version}` : base;
}

/** Changes every 5 minutes so X and Telegram fetch a fresh price card now and then. */
export function coinImageVersion(now = Date.now()) {
  return Math.floor(now / 300_000).toString(36);
}

export const CHAIN_LABEL: Record<string, string> = { solana: "Solana", base: "Base", bsc: "BNB Chain", ethereum: "Ethereum" };

export type CoinPageData = {
  id: string;
  chain: string;
  address: string;
  symbol: string;
  name: string;
  image: string | null;
  price: number;
  marketCap: number;
  liquidity: number;
  volume: number;
  change: { m5: number; h1: number; h6: number; h24: number };
  volumes?: Record<"m5" | "h1" | "h6" | "h24", number>;
  trades?: Record<"m5" | "h1" | "h6" | "h24", { buys: number; sells: number }>;
  buys24: number;
  sells24: number;
  dex: string;
  pairUrl: string;
  created: number | null;
};

const UNITS: [number, string][] = [
  [1e12, "T"],
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "K"],
];

export function compact(value: number) {
  if (!(value > 0) || !Number.isFinite(value)) return "—";
  for (let i = 0; i < UNITS.length; i += 1) {
    const [size, unit] = UNITS[i];
    if (value >= size) {
      const n = value / size;
      const text = n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2);
      // 999,999.5 rounds to "1000K": say "1.00M" instead.
      if (Number(text) >= 1000 && i > 0) return `$${(value / UNITS[i - 1][0]).toFixed(2)}${UNITS[i - 1][1]}`;
      return `$${text}${unit}`;
    }
  }
  return `$${value.toFixed(0)}`;
}

export function priceText(value: number) {
  if (!(value > 0) || !Number.isFinite(value)) return "—";
  if (value >= 1) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  const digits = Math.min(12, Math.max(2, 3 - Math.floor(Math.log10(value))));
  return `$${Number(value.toPrecision(4)).toFixed(digits)}`;
}

export function pctText(value: number) {
  if (!Number.isFinite(value)) return "0%";
  const digits = Math.abs(value) >= 100 ? 0 : 1;
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${Math.abs(value).toFixed(digits)}%`;
}

export function ageText(created: number | null, now = Date.now()) {
  if (!created || !(created > 0)) return "—";
  const mins = Math.max(0, (now - created) / 60_000);
  if (mins < 60) return `${Math.max(1, Math.round(mins))}m`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)}h`;
  if (mins < 60 * 24 * 60) return `${Math.round(mins / 1440)}d`;
  return `${Math.round(mins / 43_200)}mo`;
}

/** Keep coin names to plain printable text (token metadata is set by anyone). */
export function cleanText(text: string, max: number) {
  let clean = "";
  for (const ch of String(text ?? "")) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === "<" || ch === ">") continue;
    clean += code < 32 || code === 127 ? " " : ch;
  }
  clean = clean.split(/\s+/).join(" ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function coinTitle(coin: CoinPageData | null) {
  if (!coin) return "Coin not found · MemeTrack";
  return `$${cleanText(coin.symbol, 16)} price ${priceText(coin.price)} · MC ${compact(coin.marketCap)} · MemeTrack`;
}

export function coinDescription(coin: CoinPageData | null) {
  if (!coin) return "Track memecoins, check rug risk and paper trade free on MemeTrack.";
  return [
    `${cleanText(coin.name, 40)} ($${cleanText(coin.symbol, 16)}) on ${CHAIN_LABEL[coin.chain] ?? coin.chain}:`,
    `${pctText(coin.change.h24)} in 24h,`,
    `market cap ${compact(coin.marketCap)}, liquidity ${compact(coin.liquidity)}, 24h volume ${compact(coin.volume)}.`,
    "Live chart, rug check and free paper trading on MemeTrack.",
  ].join(" ");
}

export function explorerUrl(chain: string, address: string) {
  if (chain === "solana") return `https://solscan.io/token/${address}`;
  if (chain === "base") return `https://basescan.org/token/${address}`;
  if (chain === "bsc") return `https://bscscan.com/token/${address}`;
  return `https://etherscan.io/token/${address}`;
}
