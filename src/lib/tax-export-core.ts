/**
 * Trade export and a simple tax report (realized gains per period). Pure, no imports, so
 * node --test can load it directly.
 *
 * - The ledger is every paper fill or every wallet swap, one row each, oldest first.
 * - Cost basis is kept per wallet + coin (paper is its own "wallet"), the way tax rules that track
 *   basis wallet by wallet expect. Method FIFO (oldest coins sold first), HIFO (most expensive first)
 *   or average cost. Holding period is always counted from the lots a sell used up (FIFO dates for
 *   average cost), and a lot held more than a year is long term.
 * - Known fees count: a buy's fee is added to its cost, a sell's fee comes off its proceeds.
 * - A sell of coins with no known buy (bought elsewhere, received by transfer) is still listed, but
 *   the part without a basis is kept apart ("missing basis") and left out of gains.
 * - Coin-for-coin swaps have no dollar value and never reach here (see wallet-history-core).
 */

export type TaxMethod = "fifo" | "hifo" | "average";
export type LedgerSource = "paper" | "wallet";

export type LedgerFill = {
  id: string;
  source: LedgerSource;
  /** Wallet address for wallet swaps. */
  wallet?: string;
  time: number;
  side: "buy" | "sell";
  tokenId: string;
  symbol: string;
  qty: number;
  price: number;
  usd: number;
  /** Known fees on this fill, in dollars (platform + network). 0 when none or unknown. */
  feeUsd: number;
  /** True when the fee for this fill is known (paper is always known: it's free). */
  feeKnown: boolean;
  signature?: string;
  note?: string;
};

export type PaperFillIn = {
  id: string;
  time: number;
  side: "buy" | "sell";
  tokenId: string;
  symbol: string;
  price: number;
  usd: number;
  qty: number;
  note?: string;
};

export type WalletFillIn = {
  id: string;
  time: number;
  side: "buy" | "sell";
  wallet: string;
  tokenId: string;
  symbol: string;
  price: number;
  usd: number;
  signature?: string;
  platformFeeUsd?: number;
  networkFeeUsd?: number;
};

type FeeLike = { signature?: string; platformFeeUsd?: number; networkFeeUsd?: number };

const finite = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : 0);

export function paperLedger(fills: PaperFillIn[]): LedgerFill[] {
  const out: LedgerFill[] = [];
  for (const fill of fills) {
    if (!(fill.time > 0) || !(fill.usd > 0)) continue;
    const qty = fill.qty > 0 ? fill.qty : fill.price > 0 ? fill.usd / fill.price : 0;
    if (!(qty > 0)) continue;
    out.push({
      id: `p:${fill.id}`,
      source: "paper",
      time: fill.time,
      side: fill.side,
      tokenId: fill.tokenId,
      symbol: fill.symbol,
      qty,
      price: fill.usd / qty,
      usd: fill.usd,
      feeUsd: 0,
      feeKnown: true,
      note: fill.note,
    });
  }
  return out.sort((a, b) => a.time - b.time);
}

/**
 * Wallet swaps as ledger rows. Chain-read swaps carry no fee, so the fee is looked up in the
 * device log by signature (same join as the analytics card).
 */
export function walletLedger(fills: WalletFillIn[], deviceLog: FeeLike[] = []): LedgerFill[] {
  const bySig = new Map<string, FeeLike>();
  for (const row of deviceLog) if (row.signature) bySig.set(row.signature, row);
  const seen = new Set<string>();
  const out: LedgerFill[] = [];
  for (const fill of fills) {
    if (!(fill.time > 0) || !(fill.usd > 0) || !(fill.price > 0)) continue;
    const dedupe = fill.signature ? `${fill.wallet}|${fill.signature}|${fill.tokenId}|${fill.side}` : `id:${fill.id}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const own = fill.platformFeeUsd != null || fill.networkFeeUsd != null;
    const src = own ? fill : fill.signature ? bySig.get(fill.signature) : undefined;
    const feeKnown = Boolean(src && (src.platformFeeUsd != null || src.networkFeeUsd != null));
    const feeUsd = feeKnown ? Math.max(0, finite(src?.platformFeeUsd)) + Math.max(0, finite(src?.networkFeeUsd)) : 0;
    out.push({
      id: `w:${fill.id}`,
      source: "wallet",
      wallet: fill.wallet,
      time: fill.time,
      side: fill.side,
      tokenId: fill.tokenId,
      symbol: fill.symbol,
      qty: fill.usd / fill.price,
      price: fill.price,
      usd: fill.usd,
      feeUsd,
      feeKnown,
      signature: fill.signature,
    });
  }
  return out.sort((a, b) => a.time - b.time);
}

export type Term = "short" | "long";

/** One holding-period slice of a sell (a sell can use lots on both sides of the one-year line). */
export type DisposalPart = {
  term: Term;
  qty: number;
  proceeds: number;
  cost: number;
  gain: number;
  /** Earliest and latest buy dates of the lots in this part. */
  acquiredFirst: number;
  acquiredLast: number;
};

export type Disposal = {
  id: string;
  source: LedgerSource;
  wallet?: string;
  tokenId: string;
  symbol: string;
  soldAt: number;
  qty: number;
  /** Proceeds net of the sell fee (whole sell). */
  proceeds: number;
  /** Cost of the part with a known basis (buy fees included). */
  cost: number;
  /** Gain on the part with a known basis. */
  gain: number;
  shortGain: number;
  longGain: number;
  feeUsd: number;
  parts: DisposalPart[];
  /** Coins sold with no known buy, and what they brought in. */
  missingQty: number;
  missingProceeds: number;
  signature?: string;
};

export type OpenLot = { key: string; source: LedgerSource; wallet?: string; tokenId: string; symbol: string; qty: number; cost: number; acquiredAt: number };

type Lot = { qty: number; unit: number; time: number };

const YEAR_MS = 365 * 86_400_000;

/** Held more than a year: sold after the first anniversary of the buy (calendar, UTC). */
export function isLongTerm(acquired: number, sold: number) {
  const date = new Date(acquired);
  const anniversary = Date.UTC(date.getUTCFullYear() + 1, date.getUTCMonth(), date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds());
  return Number.isFinite(anniversary) ? sold > anniversary : sold - acquired > YEAR_MS;
}

/** A remainder this small (share of what was held) is rounding dust: the position is closed. */
const DUST = 0.005;
/** Wallet qty is usd / price, and a device-logged price can be a few % off the fill: a sell up to
 *  this much over what is held is treated as selling all of it, not as coins with no known buy. */
const SELL_OVER = 0.05;

export const bookKey = (fill: Pick<LedgerFill, "source" | "wallet" | "tokenId">) =>
  fill.source === "paper" ? `paper|${fill.tokenId}` : `${fill.wallet ?? ""}|${fill.tokenId}`;

/**
 * Walk the ledger and match every sell to earlier buys of the same coin in the same wallet.
 * Returns one disposal per sell and the lots still held at the end.
 */
export function computeDisposals(ledger: LedgerFill[], method: TaxMethod = "fifo"): { disposals: Disposal[]; open: OpenLot[] } {
  const books = new Map<string, { lots: Lot[]; symbol: string; source: LedgerSource; wallet?: string; tokenId: string }>();
  const disposals: Disposal[] = [];
  for (const fill of [...ledger].sort((a, b) => a.time - b.time)) {
    if (!(fill.qty > 0)) continue;
    const key = bookKey(fill);
    const book = books.get(key) ?? { lots: [], symbol: fill.symbol, source: fill.source, wallet: fill.wallet, tokenId: fill.tokenId };
    books.set(key, book);
    book.symbol = fill.symbol || book.symbol;
    if (fill.side === "buy") {
      book.lots.push({ qty: fill.qty, unit: (fill.usd + fill.feeUsd) / fill.qty, time: fill.time });
      continue;
    }

    const held = book.lots.reduce((sum, lot) => sum + lot.qty, 0);
    let want = fill.qty;
    // Selling a bit more than held is price rounding: treat it as all of it.
    const clamped = held > 0 && want > held && want <= held * (1 + SELL_OVER);
    if (clamped) want = held;
    const netProceeds = Math.max(0, fill.usd - fill.feeUsd);
    const perUnit = netProceeds / want;
    const avgUnit = held > 0 ? book.lots.reduce((sum, lot) => sum + lot.qty * lot.unit, 0) / held : 0;

    // Pick lots: FIFO / average use the oldest first (average only for dates), HIFO the dearest.
    const order = method === "hifo" ? [...book.lots].sort((a, b) => b.unit - a.unit || a.time - b.time) : book.lots;
    const used: Array<{ qty: number; unit: number; time: number }> = [];
    let left = want;
    for (const lot of order) {
      if (left <= 0) break;
      const take = Math.min(lot.qty, left);
      if (take <= 0) continue;
      used.push({ qty: take, unit: method === "average" ? avgUnit : lot.unit, time: lot.time });
      lot.qty -= take;
      left -= take;
    }
    book.lots = book.lots.filter((lot) => lot.qty > 0);
    const after = book.lots.reduce((sum, lot) => sum + lot.qty, 0);
    if (held > 0 && after > 0 && after < held * DUST) book.lots = [];
    // Average cost: what's left keeps the pool's average.
    if (method === "average") for (const lot of book.lots) lot.unit = avgUnit;

    const matched = used.reduce((sum, lot) => sum + lot.qty, 0);
    const missingQty = clamped ? 0 : Math.max(0, fill.qty - matched);
    const parts: DisposalPart[] = [];
    for (const term of ["short", "long"] as Term[]) {
      const lots = used.filter((lot) => isLongTerm(lot.time, fill.time) === (term === "long"));
      if (!lots.length) continue;
      const qty = lots.reduce((sum, lot) => sum + lot.qty, 0);
      const cost = lots.reduce((sum, lot) => sum + lot.qty * lot.unit, 0);
      const proceeds = qty * perUnit;
      parts.push({
        term,
        qty,
        proceeds,
        cost,
        gain: proceeds - cost,
        acquiredFirst: Math.min(...lots.map((lot) => lot.time)),
        acquiredLast: Math.max(...lots.map((lot) => lot.time)),
      });
    }
    const cost = parts.reduce((sum, part) => sum + part.cost, 0);
    const knownProceeds = parts.reduce((sum, part) => sum + part.proceeds, 0);
    const missingProceeds = missingQty > fill.qty * DUST ? missingQty * perUnit : 0;
    disposals.push({
      id: fill.id,
      source: fill.source,
      wallet: fill.wallet,
      tokenId: fill.tokenId,
      symbol: fill.symbol,
      soldAt: fill.time,
      qty: fill.qty,
      proceeds: netProceeds,
      cost,
      gain: knownProceeds - cost,
      shortGain: parts.filter((part) => part.term === "short").reduce((sum, part) => sum + part.gain, 0),
      longGain: parts.filter((part) => part.term === "long").reduce((sum, part) => sum + part.gain, 0),
      feeUsd: fill.feeUsd,
      parts,
      missingQty: missingProceeds > 0 ? missingQty : 0,
      missingProceeds,
      signature: fill.signature,
    });
  }

  const open: OpenLot[] = [];
  for (const [key, book] of books) {
    const qty = book.lots.reduce((sum, lot) => sum + lot.qty, 0);
    if (!(qty > 0)) continue;
    open.push({
      key,
      source: book.source,
      wallet: book.wallet,
      tokenId: book.tokenId,
      symbol: book.symbol,
      qty,
      cost: book.lots.reduce((sum, lot) => sum + lot.qty * lot.unit, 0),
      acquiredAt: Math.min(...book.lots.map((lot) => lot.time)),
    });
  }
  return { disposals, open };
}

// ---------------------------------------------------------------- periods

export type TimeZone = "local" | "utc";
export type Grouping = "month" | "quarter";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

function parts(time: number, tz: TimeZone) {
  const date = new Date(time);
  return tz === "utc"
    ? { year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate() }
    : { year: date.getFullYear(), month: date.getMonth(), day: date.getDate() };
}

export function yearOf(time: number, tz: TimeZone = "local") {
  return parts(time, tz).year;
}

/** "YYYY-MM-DD" in the given zone. */
export function dayKey(time: number, tz: TimeZone = "local") {
  const p = parts(time, tz);
  return `${p.year}-${pad(p.month + 1)}-${pad(p.day)}`;
}

export function periodOf(time: number, group: Grouping, tz: TimeZone = "local") {
  const p = parts(time, tz);
  if (group === "quarter") {
    const q = Math.floor(p.month / 3) + 1;
    return { key: `${p.year}-Q${q}`, label: `Q${q} ${p.year}` };
  }
  return { key: `${p.year}-${pad(p.month + 1)}`, label: `${MONTHS[p.month]} ${p.year}` };
}

/** Years that have at least one sell, newest first. */
export function taxYears(disposals: Disposal[], tz: TimeZone = "local") {
  return [...new Set(disposals.map((row) => yearOf(row.soldAt, tz)))].sort((a, b) => b - a);
}

export type Totals = {
  sells: number;
  wins: number;
  losses: number;
  proceeds: number;
  cost: number;
  gain: number;
  shortGain: number;
  longGain: number;
  /** Sum of gains of winning sells and of losing sells. */
  gains: number;
  lossesUsd: number;
  fees: number;
  missingSells: number;
  missingProceeds: number;
};

export type PeriodRow = Totals & { key: string; label: string };
export type GroupRow = Totals & { key: string; label: string };

const emptyTotals = (): Totals => ({
  sells: 0,
  wins: 0,
  losses: 0,
  proceeds: 0,
  cost: 0,
  gain: 0,
  shortGain: 0,
  longGain: 0,
  gains: 0,
  lossesUsd: 0,
  fees: 0,
  missingSells: 0,
  missingProceeds: 0,
});

function add(totals: Totals, row: Disposal) {
  totals.sells += 1;
  totals.proceeds += row.proceeds - row.missingProceeds;
  totals.cost += row.cost;
  totals.gain += row.gain;
  totals.shortGain += row.shortGain;
  totals.longGain += row.longGain;
  totals.fees += row.feeUsd;
  if (row.parts.length) {
    if (row.gain > 0) {
      totals.wins += 1;
      totals.gains += row.gain;
    } else if (row.gain < 0) {
      totals.losses += 1;
      totals.lossesUsd += row.gain;
    }
  }
  if (row.missingProceeds > 0) {
    totals.missingSells += 1;
    totals.missingProceeds += row.missingProceeds;
  }
}

export type TaxSummary = {
  totals: Totals;
  periods: PeriodRow[];
  byWallet: GroupRow[];
  byCoin: GroupRow[];
  /** Buy fees in the window (sell fees are in totals.fees through the disposals). */
  buyFees: number;
  /** Swaps in the window whose fee isn't known (made outside MemeTrack or on another device). */
  feesUnknown: number;
  fills: number;
};

/**
 * Totals, a row per month or quarter (every period of the year, empty ones too, when a year is
 * picked), and splits by wallet and coin.
 */
export function summarize(
  disposals: Disposal[],
  ledger: LedgerFill[],
  opts: { year: number | null; group: Grouping; tz?: TimeZone; walletLabel?: (key: string) => string },
): TaxSummary {
  const tz = opts.tz ?? "local";
  const inYear = (time: number) => opts.year == null || yearOf(time, tz) === opts.year;
  const rows = disposals.filter((row) => inYear(row.soldAt)).sort((a, b) => a.soldAt - b.soldAt);
  const totals = emptyTotals();
  const periods = new Map<string, PeriodRow>();
  if (opts.year != null) {
    const count = opts.group === "quarter" ? 4 : 12;
    for (let i = 0; i < count; i += 1) {
      const month = opts.group === "quarter" ? i * 3 : i;
      const time = tz === "utc" ? Date.UTC(opts.year, month, 15) : new Date(opts.year, month, 15).getTime();
      const p = periodOf(time, opts.group, tz);
      periods.set(p.key, { ...emptyTotals(), ...p });
    }
  }
  const wallets = new Map<string, GroupRow>();
  const coins = new Map<string, GroupRow>();
  const label = opts.walletLabel ?? ((key: string) => key);
  for (const row of rows) {
    add(totals, row);
    const p = periodOf(row.soldAt, opts.group, tz);
    const period = periods.get(p.key) ?? { ...emptyTotals(), ...p };
    periods.set(p.key, period);
    add(period, row);
    const walletKey = row.source === "paper" ? "paper" : row.wallet ?? "";
    const wallet = wallets.get(walletKey) ?? { ...emptyTotals(), key: walletKey, label: walletKey === "paper" ? "Paper" : label(walletKey) };
    wallets.set(walletKey, wallet);
    add(wallet, row);
    const coin = coins.get(row.tokenId) ?? { ...emptyTotals(), key: row.tokenId, label: row.symbol };
    coins.set(row.tokenId, coin);
    add(coin, row);
  }
  let buyFees = 0;
  let feesUnknown = 0;
  let fills = 0;
  for (const fill of ledger) {
    if (!inYear(fill.time)) continue;
    fills += 1;
    if (!fill.feeKnown) feesUnknown += 1;
    if (fill.side === "buy") buyFees += fill.feeUsd;
  }
  totals.fees += buyFees;
  return {
    totals,
    periods: [...periods.values()].sort((a, b) => a.key.localeCompare(b.key)),
    byWallet: [...wallets.values()].sort((a, b) => b.gain - a.gain),
    byCoin: [...coins.values()].sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain)),
    buyFees,
    feesUnknown,
    fills,
  };
}

// ---------------------------------------------------------------- CSV

export function csvCell(value: unknown) {
  if (value == null) return "";
  const text = typeof value === "number" ? (Number.isFinite(value) ? String(round(value)) : "") : String(value);
  // Spreadsheet formula injection: a cell starting with = + - @ is run as a formula.
  const safe = /^[=+\-@\t\r]/.test(text) && typeof value !== "number" ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function round(n: number) {
  if (n === 0) return 0;
  const abs = Math.abs(n);
  const digits = abs >= 1 ? 6 : Math.min(12, 6 - Math.floor(Math.log10(abs)));
  return Number(n.toFixed(Math.max(0, digits)));
}

const csv = (rows: unknown[][]) => rows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n";

const chainOf = (tokenId: string) => (tokenId.includes(":") ? tokenId.split(":")[0] : "solana");
const addressOf = (tokenId: string) => (tokenId.includes(":") ? tokenId.slice(tokenId.indexOf(":") + 1) : tokenId);
const iso = (time: number) => new Date(time).toISOString();

const METHOD_LABEL: Record<TaxMethod, string> = { fifo: "FIFO", hifo: "HIFO", average: "Average cost" };
export const methodLabel = (method: TaxMethod) => METHOD_LABEL[method];

/** Every fill, one row each, with the realized P&L of sells under the chosen method. */
export function tradesCsv(ledger: LedgerFill[], disposals: Disposal[], opts: { tz?: TimeZone; walletLabel?: (address: string) => string; year?: number | null } = {}) {
  const tz = opts.tz ?? "local";
  const byId = new Map(disposals.map((row) => [row.id, row]));
  const label = opts.walletLabel ?? ((address: string) => address);
  const rows: unknown[][] = [
    ["date_utc", "date", "source", "wallet_name", "wallet", "chain", "coin", "token_address", "side", "quantity", "price_usd", "value_usd", "fee_usd", "cost_basis_usd", "realized_pnl_usd", "tx_signature", "note"],
  ];
  for (const fill of ledger) {
    if (opts.year != null && yearOf(fill.time, tz) !== opts.year) continue;
    const sold = fill.side === "sell" ? byId.get(fill.id) : undefined;
    rows.push([
      iso(fill.time),
      dayKey(fill.time, tz),
      fill.source,
      fill.source === "paper" ? "Paper" : label(fill.wallet ?? ""),
      fill.wallet ?? "",
      chainOf(fill.tokenId),
      fill.symbol,
      addressOf(fill.tokenId),
      fill.side,
      fill.qty,
      fill.price,
      fill.usd,
      fill.feeKnown ? fill.feeUsd : "",
      sold && sold.parts.length ? sold.cost : "",
      sold && sold.parts.length ? sold.gain : "",
      fill.signature ?? "",
      fill.note ?? "",
    ]);
  }
  return csv(rows);
}

/**
 * One row per sell and holding period, laid out like IRS Form 8949 (description, acquired, sold,
 * proceeds, cost, gain). Coins with no known buy get their own row with an empty basis.
 */
export function disposalsCsv(disposals: Disposal[], opts: { tz?: TimeZone; walletLabel?: (address: string) => string; year?: number | null } = {}) {
  const tz = opts.tz ?? "local";
  const label = opts.walletLabel ?? ((address: string) => address);
  const rows: unknown[][] = [
    ["description", "date_acquired", "date_sold", "proceeds_usd", "cost_basis_usd", "gain_loss_usd", "term", "coin", "token_address", "quantity", "source", "wallet_name", "wallet", "tx_signature", "note"],
  ];
  const qtyText = (qty: number) => (qty >= 1000 ? Math.round(qty).toLocaleString("en-US") : String(round(qty)));
  for (const row of [...disposals].sort((a, b) => a.soldAt - b.soldAt)) {
    if (opts.year != null && yearOf(row.soldAt, tz) !== opts.year) continue;
    const common = [chainOf(row.tokenId) === "solana" ? row.symbol : `${row.symbol} (${chainOf(row.tokenId)})`, addressOf(row.tokenId)];
    const who = [row.source, row.source === "paper" ? "Paper" : label(row.wallet ?? ""), row.wallet ?? "", row.signature ?? ""];
    for (const part of row.parts) {
      const acquired = dayKey(part.acquiredFirst, tz) === dayKey(part.acquiredLast, tz) ? dayKey(part.acquiredFirst, tz) : "VARIOUS";
      rows.push([
        `${qtyText(part.qty)} ${row.symbol}`,
        acquired,
        dayKey(row.soldAt, tz),
        part.proceeds,
        part.cost,
        part.gain,
        part.term === "long" ? "Long" : "Short",
        ...common,
        part.qty,
        ...who,
        row.source === "paper" ? "Paper trade, not a real sale" : "",
      ]);
    }
    if (row.missingProceeds > 0) {
      rows.push([
        `${qtyText(row.missingQty)} ${row.symbol}`,
        "UNKNOWN",
        dayKey(row.soldAt, tz),
        row.missingProceeds,
        "",
        "",
        "Unknown",
        ...common,
        row.missingQty,
        ...who,
        "No known buy: bought elsewhere or received by transfer. Add your cost basis.",
      ]);
    }
  }
  return csv(rows);
}

/** Period totals as CSV, with a total line. */
export function summaryCsv(summary: TaxSummary, opts: { method: TaxMethod; year: number | null; group: Grouping }) {
  const rows: unknown[][] = [["period", "sells", "proceeds_usd", "cost_basis_usd", "gain_loss_usd", "short_term_usd", "long_term_usd", "fees_usd", "no_basis_sells", "no_basis_proceeds_usd"]];
  const line = (name: string, t: Totals) => [name, t.sells, t.proceeds, t.cost, t.gain, t.shortGain, t.longGain, t.fees, t.missingSells, t.missingProceeds];
  for (const period of summary.periods) rows.push(line(period.label, period));
  rows.push(line(opts.year == null ? "All time" : `Total ${opts.year}`, summary.totals));
  rows.push([]);
  rows.push([`Method: ${methodLabel(opts.method)}. Cost basis per wallet and coin. Estimates, not tax advice.`]);
  return csv(rows);
}

/** File name stem like "memetrack-wallets-2026-fifo". */
export function exportName(kind: string, source: LedgerSource, year: number | null, method?: TaxMethod) {
  return ["memetrack", source === "paper" ? "paper" : "wallets", kind, year == null ? "all" : String(year), method].filter(Boolean).join("-");
}

// ---------------------------------------------------------------- printable report

const esc = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (n: number) => (n > 0 ? `+${usd(n)}` : usd(n));

/**
 * A plain, printable HTML page (Print / Save as PDF): totals, the period table, wallets and
 * every sell. Light background so it prints well.
 */
export function reportHtml(
  summary: TaxSummary,
  disposals: Disposal[],
  opts: { method: TaxMethod; year: number | null; group: Grouping; source: LedgerSource; tz?: TimeZone; walletLabel?: (address: string) => string; now?: number },
) {
  const tz = opts.tz ?? "local";
  const label = opts.walletLabel ?? ((address: string) => address);
  const t = summary.totals;
  const title = `MemeTrack ${opts.source === "paper" ? "paper trading" : "wallet"} gains report, ${opts.year ?? "all time"}`;
  const rows = disposals.filter((row) => opts.year == null || yearOf(row.soldAt, tz) === opts.year).sort((a, b) => a.soldAt - b.soldAt);
  const tone = (n: number) => (n > 0 ? "up" : n < 0 ? "down" : "");
  const periodRows = summary.periods
    .map(
      (p) =>
        `<tr><td>${esc(p.label)}</td><td>${p.sells}</td><td>${usd(p.proceeds)}</td><td>${usd(p.cost)}</td><td class="${tone(p.gain)}">${signed(p.gain)}</td><td>${signed(p.shortGain)}</td><td>${signed(p.longGain)}</td><td>${usd(p.fees)}</td></tr>`,
    )
    .join("");
  const walletRows = summary.byWallet
    .map((w) => `<tr><td>${esc(w.label)}</td><td>${w.sells}</td><td>${usd(w.proceeds)}</td><td>${usd(w.cost)}</td><td class="${tone(w.gain)}">${signed(w.gain)}</td></tr>`)
    .join("");
  const sellRows = rows
    .flatMap((row) => {
      const who = row.source === "paper" ? "Paper" : label(row.wallet ?? "");
      const out = row.parts.map((part) => {
        const acquired = dayKey(part.acquiredFirst, tz) === dayKey(part.acquiredLast, tz) ? dayKey(part.acquiredFirst, tz) : "Various";
        return `<tr><td>${esc(row.symbol)}</td><td>${esc(who)}</td><td>${acquired}</td><td>${dayKey(row.soldAt, tz)}</td><td>${usd(part.proceeds)}</td><td>${usd(part.cost)}</td><td class="${tone(part.gain)}">${signed(part.gain)}</td><td>${part.term === "long" ? "Long" : "Short"}</td></tr>`;
      });
      if (row.missingProceeds > 0)
        out.push(
          `<tr class="miss"><td>${esc(row.symbol)}</td><td>${esc(who)}</td><td>Unknown</td><td>${dayKey(row.soldAt, tz)}</td><td>${usd(row.missingProceeds)}</td><td>—</td><td>—</td><td>No known buy</td></tr>`,
        );
      return out;
    })
    .join("");
  const generated = new Date(opts.now ?? Date.now()).toISOString().slice(0, 16).replace("T", " ");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
body{font:13px/1.45 Inter,system-ui,-apple-system,Segoe UI,sans-serif;color:#0b0d10;margin:32px;max-width:980px}
h1{font-size:22px;margin:0 0 4px;letter-spacing:-.02em}h2{font-size:15px;margin:28px 0 8px}
.sub{color:#555b66;margin:0 0 18px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.tile{border:1px solid #dde1e6;border-radius:10px;padding:10px 12px}.tile b{display:block;font-size:17px;margin-top:2px}
.eyebrow{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#555b66}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #e8ebef}
th{font-size:11px;color:#555b66;font-weight:600}td:nth-child(n+3),th:nth-child(n+3){text-align:right}
.up{color:#15803d}.down{color:#b91c1c}.miss td{color:#8a5a00}.note{color:#555b66;font-size:12px;margin-top:24px}
.brand{display:inline-block;background:#0b0d10;color:#c8f169;border-radius:6px;padding:2px 8px;font-weight:700;margin-bottom:12px}
@media print{body{margin:12mm}.tile{break-inside:avoid}tr{break-inside:avoid}}
</style></head><body>
<div class="brand">MemeTrack</div>
<h1>${esc(title)}</h1>
<p class="sub">Cost basis: ${methodLabel(opts.method)}, per wallet and coin. Dates in ${tz === "utc" ? "UTC" : "local time"}. Made ${generated} UTC.</p>
<div class="grid">
<div class="tile"><span class="eyebrow">Net gain / loss</span><b class="${tone(t.gain)}">${signed(t.gain)}</b></div>
<div class="tile"><span class="eyebrow">Short term</span><b>${signed(t.shortGain)}</b></div>
<div class="tile"><span class="eyebrow">Long term</span><b>${signed(t.longGain)}</b></div>
<div class="tile"><span class="eyebrow">Sells</span><b>${t.sells}</b></div>
<div class="tile"><span class="eyebrow">Proceeds</span><b>${usd(t.proceeds)}</b></div>
<div class="tile"><span class="eyebrow">Cost basis</span><b>${usd(t.cost)}</b></div>
<div class="tile"><span class="eyebrow">Fees counted</span><b>${usd(t.fees)}</b></div>
<div class="tile"><span class="eyebrow">No known cost</span><b>${t.missingSells ? `${t.missingSells} · ${usd(t.missingProceeds)}` : "None"}</b></div>
</div>
<h2>By ${opts.group}</h2>
<table><thead><tr><th>Period</th><th>Sells</th><th>Proceeds</th><th>Cost</th><th>Gain / loss</th><th>Short</th><th>Long</th><th>Fees</th></tr></thead><tbody>${periodRows || `<tr><td colspan="8">No sells.</td></tr>`}</tbody></table>
${summary.byWallet.length > 1 ? `<h2>By wallet</h2><table><thead><tr><th>Wallet</th><th>Sells</th><th>Proceeds</th><th>Cost</th><th>Gain / loss</th></tr></thead><tbody>${walletRows}</tbody></table>` : ""}
<h2>Every sell</h2>
<table><thead><tr><th>Coin</th><th>Wallet</th><th>Acquired</th><th>Sold</th><th>Proceeds</th><th>Cost</th><th>Gain / loss</th><th>Term</th></tr></thead><tbody>${sellRows || `<tr><td colspan="8">No sells.</td></tr>`}</tbody></table>
<p class="note">${
    opts.source === "paper"
      ? "Paper trades are practice with play money. They are not real sales and are not taxable."
      : "Estimates from your MemeTrack wallet history, for your records. Not tax advice. Coin-for-coin swaps, coins received by transfer, airdrops and the SOL spent on network fees are not included. Sells with no known buy are listed without a cost: add your basis or check with a tax professional."
  }</p>
</body></html>`;
}
