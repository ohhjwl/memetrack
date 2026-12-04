import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Switch } from "@/components/controls";
import type { LiveFill } from "@/lib/live-fills";
import { holdingsCsv, walletsToRead, type CombinedCoin } from "@/lib/multi-wallet-core";
import { useWalletPortfolio } from "@/lib/use-wallet-portfolio";
import { cn, money, pct, pnl, price } from "@/lib/utils";

export type CombinedCoinPick = Pick<CombinedCoin, "mint" | "symbol" | "name" | "image" | "price" | "marketCap" | "liquidity" | "pair">;

/** Wallet colours for the share bar and the dots beside each wallet. Ink & Lime, light to deep. */
const SWATCH = ["#c8f169", "#7dd3c0", "#f2c46d", "#b59cf5", "#f08a8a", "#8ab4f8", "#e6e6a1", "#9aa3b2"];

const SHOW = 10;

function usd(n: number) {
  return n.toLocaleString(undefined, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function amount(n: number) {
  const v = Math.abs(n);
  if (v >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  if (v >= 1) return n.toFixed(2);
  return n.toPrecision(3);
}

function ago(time: number, now: number) {
  const s = Math.max(0, Math.round((now - time) / 1000));
  if (s < 60) return s < 10 ? "just now" : `${s}s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`;
}

const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

/**
 * Portfolio card: every saved wallet (plus the connected one) read from the chain and merged
 * into one portfolio. Total value, 24h move, open P&L where the cost is known, each wallet's
 * share, and coins held across wallets with the split per wallet.
 */
export function CombinedWallets({
  wallets,
  connected,
  sol,
  fills,
  onOpenCoin,
  onOpenWallet,
}: {
  wallets: { address: string; label: string }[];
  /** Wallet signing swaps right now (may not be saved yet). */
  connected: string | null;
  /** Connected wallet's live SOL balance, shown while the first read is in flight. */
  sol?: { sol: number; solUsd: number };
  fills: LiveFill[];
  onOpenCoin?: (coin: CombinedCoinPick) => void;
  onOpenWallet?: (address: string) => void;
}) {
  const addresses = useMemo(() => walletsToRead(wallets, connected), [wallets, connected]);
  const book = useWalletPortfolio(addresses, fills, true);
  const { portfolio } = book;
  const [now, setNow] = useState(() => Date.now());
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const titleId = useId();

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const label = (address: string) => wallets.find((row) => row.address === address)?.label || (address === connected ? "Connected" : "Wallet");
  const color = (address: string) => SWATCH[Math.max(0, addresses.indexOf(address)) % SWATCH.length];
  const coins = portfolio.coins.filter((coin) => coin.usd >= 1 || all);
  const shown = all ? coins : coins.slice(0, SHOW);
  const hidden = portfolio.coins.length - shown.length;
  const first = book.pending.length === addresses.length;

  if (addresses.length === 0) {
    return (
      <section className="rounded-2xl border border-line bg-panel px-3 py-3" aria-labelledby={titleId}>
        <h3 id={titleId} className="text-sm font-semibold tracking-tight">
          Wallets
        </h3>
        <p className="mt-2 text-sm text-muted">
          No wallet yet. Connect one, or paste any public address under Wallets in the header. Add up to 8 and their coins show here as one portfolio.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-line bg-panel" aria-labelledby={titleId} aria-busy={book.loading}>
      <div className="flex items-start justify-between gap-3 px-3 pt-3">
        <div className="min-w-0">
          <h3 id={titleId} className="text-sm font-semibold tracking-tight">
            {addresses.length > 1 ? "All wallets" : "Wallet"}
          </h3>
          <p className="text-xs text-faint" aria-live="polite">
            {portfolio.counted} of {addresses.length} wallet{addresses.length === 1 ? "" : "s"} counted
            {portfolio.checkedAt ? ` · updated ${ago(portfolio.checkedAt, now)}` : ""}
            {book.loading ? " · reading…" : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={portfolio.counted === 0}
            onClick={() => {
              const blob = new Blob([holdingsCsv(portfolio, label)], { type: "text/csv" });
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = "memetrack-wallets.csv";
              link.click();
              URL.revokeObjectURL(url);
            }}
            className="tap h-8 rounded-full border border-line px-3 text-xs font-medium text-muted hover:bg-raise hover:text-fg disabled:opacity-50"
          >
            CSV
          </button>
          <button
            type="button"
            disabled={book.loading}
            onClick={() => void book.refresh()}
            className="tap h-8 rounded-full border border-line px-3 text-xs font-medium text-muted hover:bg-raise hover:text-fg disabled:opacity-50"
          >
            {book.loading ? "Reading…" : "Refresh"}
          </button>
        </div>
      </div>

      <div className="px-3 pt-3">
        {first && book.loading ? (
          <div>
            <div className="h-9 w-48 animate-pulse rounded-lg bg-raise" aria-hidden />
            {sol && connected ? (
              <p className="mt-2 text-xs text-faint">
                Connected wallet: {sol.sol.toFixed(4)} SOL{sol.solUsd > 0 ? ` (${money(sol.sol * sol.solUsd)})` : ""}. Reading coins…
              </p>
            ) : null}
          </div>
        ) : portfolio.counted === 0 && portfolio.wallets.some((row) => row.error) ? (
          <p className="text-sm text-muted">Couldn't read your wallets just now. Try Refresh in a moment.</p>
        ) : (
          <>
            <p className="font-display text-[2rem] font-bold leading-none tracking-[-0.03em] tabular-nums">{usd(portfolio.totalUsd)}</p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              <Chip tone={portfolio.change24Usd}>
                {pnl(portfolio.change24Usd)} ({pct(portfolio.change24Pct)}) 24h
              </Chip>
              {portfolio.costKnown > 0 ? (
                <Chip tone={portfolio.openPnl} title={`On ${portfolio.costKnown} coin${portfolio.costKnown === 1 ? "" : "s"} with a known cost (${money(portfolio.openCost)} in)`}>
                  {pnl(portfolio.openPnl)} open
                </Chip>
              ) : null}
              <Chip>
                {portfolio.sol.toFixed(portfolio.sol >= 100 ? 0 : 3)} SOL · {money(portfolio.solValue)}
              </Chip>
              <Chip>
                {portfolio.coins.length} coin{portfolio.coins.length === 1 ? "" : "s"} · {money(portfolio.coinsUsd)}
              </Chip>
            </div>
          </>
        )}
        {book.error ? <p className="mt-2 text-xs text-down">{book.error}</p> : null}
      </div>

      {addresses.length > 1 && portfolio.totalUsd > 0 ? (
        <div className="mx-3 mt-3 flex h-2 overflow-hidden rounded-full bg-raise" role="img" aria-label={`Split: ${portfolio.wallets.filter((row) => row.included).map((row) => `${label(row.address)} ${Math.round(row.share * 100)}%`).join(", ")}`}>
          {portfolio.wallets
            .filter((row) => row.included && row.share > 0)
            .map((row) => (
              <span key={row.address} style={{ width: `${row.share * 100}%`, background: color(row.address) }} className="h-full border-r border-panel last:border-r-0" />
            ))}
        </div>
      ) : null}

      <ul className="mt-2 divide-y divide-line border-t border-line" aria-label="Wallets in this portfolio">
        {addresses.map((address) => {
          const row = portfolio.wallets.find((item) => item.address === address);
          const off = book.excluded.includes(address);
          const switchId = `${titleId}-${address}`;
          return (
            <li key={address} className={cn("flex items-center gap-3 px-3 py-2", off && "opacity-60")}>
              <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: color(address) }} />
              <div className="min-w-0 flex-1">
                <p id={switchId} className="truncate text-sm font-medium">
                  {label(address)}{" "}
                  {onOpenWallet ? (
                    <button type="button" onClick={() => onOpenWallet(address)} className="font-mono text-xs text-faint underline-offset-2 hover:text-fg hover:underline" title="Open in the wallet tracker">
                      {short(address)}
                    </button>
                  ) : (
                    <span className="font-mono text-xs text-faint">{short(address)}</span>
                  )}
                </p>
                <p className={cn("text-xs", row?.error ? "text-down" : "text-faint")}>
                  {!row
                    ? "Reading…"
                    : row.error
                      ? row.usd > 0
                        ? `${row.error} · last read shown`
                        : row.error
                      : `${row.sol.toFixed(3)} SOL · ${row.coins} coin${row.coins === 1 ? "" : "s"}${off ? " · not counted" : ""}`}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold tabular-nums">{row && !row.error ? money(row.usd) : row?.usd ? money(row.usd) : "–"}</p>
                {addresses.length > 1 ? <p className="text-xs tabular-nums text-faint">{row?.included ? `${Math.round(row.share * 100)}%` : "–"}</p> : null}
              </div>
              {addresses.length > 1 ? <Switch on={!off} onChange={() => book.toggle(address)} label={`Count ${label(address)} in the total`} /> : null}
            </li>
          );
        })}
      </ul>

      <div className="border-t border-line">
        <div className="flex items-center justify-between px-3 py-2">
          <h4 className="text-sm font-semibold tracking-tight">Coins across wallets</h4>
          <span className="text-xs text-faint">{portfolio.unpriced ? `${portfolio.unpriced} without a price not shown` : "Value · 24h · open P&L"}</span>
        </div>
        {portfolio.counted > 0 && portfolio.coins.length === 0 ? <p className="px-3 pb-3 text-sm text-muted">{portfolio.unpriced ? "No coins with a market price right now." : "Only SOL in these wallets."}</p> : null}
        <ul>
          {shown.map((coin) => {
            const expanded = open === coin.mint;
            return (
              <li key={coin.mint} className="border-t border-line/60">
                <div className="flex items-center gap-2 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => onOpenCoin?.(coin)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    title={`Open ${coin.symbol}`}
                  >
                    {coin.image ? (
                      <img src={coin.image} alt="" loading="lazy" className="size-8 shrink-0 rounded-full bg-raise object-cover" />
                    ) : (
                      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold text-muted">
                        {coin.symbol.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{coin.symbol}</span>
                      <span className="block truncate text-xs tabular-nums text-faint">
                        {amount(coin.qty)} · {price(coin.price)}
                      </span>
                    </span>
                  </button>
                  <span className="text-right">
                    <span className="block text-sm font-semibold tabular-nums">{money(coin.usd)}</span>
                    <span className={cn("block text-xs tabular-nums", coin.change24 >= 0 ? "text-up" : "text-down")}>{pct(coin.change24)}</span>
                  </span>
                  <span className={cn("hidden w-20 text-right text-xs tabular-nums sm:block", coin.openPnl == null ? "text-faint" : coin.openPnl >= 0 ? "text-up" : "text-down")} title={coin.openPnl == null ? "No known cost: bought outside the swaps MemeTrack has read" : `Cost ${money(coin.cost)}`}>
                    {coin.openPnl == null ? "–" : pnl(coin.openPnl)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpen(expanded ? null : coin.mint)}
                    aria-expanded={expanded}
                    aria-label={`${coin.symbol}: ${coin.wallets.length} wallet${coin.wallets.length === 1 ? "" : "s"}. Show split`}
                    className="tap inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-line px-2 text-xs font-medium text-muted hover:bg-raise hover:text-fg"
                  >
                    <span className="flex -space-x-1" aria-hidden>
                      {coin.wallets.slice(0, 3).map((split) => (
                        <span key={split.address} className="size-2.5 rounded-full ring-2 ring-panel" style={{ background: color(split.address) }} />
                      ))}
                    </span>
                    {coin.wallets.length}
                  </button>
                </div>
                {expanded ? (
                  <ul className="mx-3 mb-2 rounded-xl bg-raise px-3 py-1.5 text-xs">
                    {coin.wallets.map((split) => (
                      <li key={split.address} className="flex items-center gap-2 py-1">
                        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color(split.address) }} />
                        <span className="min-w-0 flex-1 truncate">{label(split.address)}</span>
                        <span className="tabular-nums text-faint">{amount(split.qty)}</span>
                        <span className="w-16 text-right font-medium tabular-nums">{money(split.usd)}</span>
                        <span className="w-10 text-right tabular-nums text-faint">{coin.usd > 0 ? `${Math.round((split.usd / coin.usd) * 100)}%` : ""}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
        {hidden > 0 || all ? (
          <button type="button" onClick={() => setAll(!all)} className="w-full border-t border-line/60 px-3 py-2.5 text-left text-xs font-medium text-faint hover:text-fg">
            {all ? "Show top coins only" : `Show all ${portfolio.coins.length} coins`}
          </button>
        ) : null}
      </div>
      <p className="border-t border-line px-3 py-2 text-xs leading-relaxed text-faint">
        Read from the Solana chain, priced on DexScreener. Open P&amp;L counts only coins bought through swaps MemeTrack has read, at average cost per wallet.
      </p>
    </section>
  );
}

function Chip({ children, tone, title }: { children: ReactNode; tone?: number; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-7 items-center rounded-full px-2.5 font-medium tabular-nums",
        tone === undefined ? "bg-raise text-muted" : tone >= 0 ? "bg-up/10 text-up" : "bg-down/10 text-down",
      )}
    >
      {children}
    </span>
  );
}
