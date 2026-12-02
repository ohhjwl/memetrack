import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { Book, CopyFilter } from "@/lib/paper";
import type { WalletEvent } from "@/lib/wallets";
import { lookupWallet, moreWalletTrades } from "@/lib/wallet-tracker";
import { getAlertSetup } from "@/lib/alerts/api";
import { MAX_FOLLOWS, isWalletAddress, solText, type FollowedWallet, type WalletProfile, type WalletTrade } from "@/lib/wallet-tracker-core";
import { cn, money, pct, shortAddr } from "@/lib/utils";

/** A coin to open on the desk from a holding, trade or feed row. */
export type WalletCoin = {
  mint: string;
  symbol: string;
  name: string;
  image?: string;
  price: number;
  marketCap: number;
  liquidity: number;
  pair: string;
};

type Tab = "holdings" | "trades";
const MIN_USD = [0, 100, 500, 1000, 5000];
const REFRESH_MS = 30_000;

export function WalletDesk({
  book,
  events,
  rules,
  signedIn,
  openAddress,
  onClose,
  onFollow,
  onUnfollow,
  onRule,
  onToggleCopy,
  onFilter,
  onPick,
  onSettings,
}: {
  book: Book;
  events: Record<string, WalletEvent[]>;
  /** Alert rules saved on the account, by address. */
  rules: Record<string, FollowedWallet>;
  signedIn: boolean;
  /** Wallet to open first (from a /app?wallet= link). */
  openAddress?: string;
  onClose: () => void;
  onFollow: (address: string, label: string) => void;
  onUnfollow: (address: string) => void;
  onRule: (address: string, patch: Partial<Omit<FollowedWallet, "address">>) => void;
  onToggleCopy: (address: string) => void;
  onFilter: (address: string, patch: Partial<CopyFilter>) => void;
  onPick: (coin: WalletCoin) => void;
  onSettings: () => void;
}) {
  const [query, setQuery] = useState(openAddress ?? "");
  const [active, setActive] = useState(openAddress ?? book.wallets[0]?.address ?? "");
  const [profile, setProfile] = useState<WalletProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("holdings");
  const [showDust, setShowDust] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [alertsOn, setAlertsOn] = useState<boolean | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);

  const followed = book.wallets.find((wallet) => wallet.address === active);

  const load = useCallback(async (address: string, quiet = false) => {
    if (!quiet) {
      setLoading(true);
      setError("");
    }
    try {
      const next = await lookupWallet({ data: { address } });
      setProfile((current) => {
        // Keep older trades the user paged in when a background refresh lands.
        if (quiet && current?.address === address && current.trades.length > next.trades.length) {
          const fresh = new Set(next.trades.map((trade) => trade.id));
          return { ...next, trades: [...next.trades, ...current.trades.filter((trade) => !fresh.has(trade.id))], more: current.more };
        }
        return next;
      });
      setError("");
    } catch {
      if (!quiet) {
        setProfile(null);
        setError("Couldn't read this wallet right now. Try again in a moment.");
      }
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  // Load the open wallet, then keep it fresh while the desk is open.
  useEffect(() => {
    if (!active) return;
    void load(active);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(active, true);
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [active, load]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!signedIn) {
      setAlertsOn(null);
      return;
    }
    getAlertSetup()
      .then((setup) => setAlertsOn(setup.prefs.pushOn || setup.prefs.tgOn))
      .catch(() => setAlertsOn(null));
  }, [signedIn]);

  function open(address: string) {
    const clean = address.trim();
    if (!isWalletAddress(clean)) {
      toast("That doesn't look like a Solana wallet");
      inputRef.current?.focus();
      return;
    }
    setQuery(clean);
    setShowDust(false);
    if (clean === active) void load(clean);
    else {
      setProfile(null);
      setActive(clean);
    }
  }

  async function loadMore() {
    if (!profile?.more) return;
    setLoadingMore(true);
    try {
      const next = await moreWalletTrades({ data: { address: profile.address, before: profile.more } });
      setProfile((current) =>
        current && current.address === profile.address
          ? { ...current, trades: [...current.trades, ...next.trades.filter((trade) => !current.trades.some((row) => row.id === trade.id))], more: next.more }
          : current,
      );
    } catch {
      toast("Couldn't load older trades");
    } finally {
      setLoadingMore(false);
    }
  }

  const feed = useMemo(() => {
    const labels = new Map(book.wallets.map((wallet) => [wallet.address, wallet.label]));
    return Object.entries(events)
      .filter(([address]) => labels.has(address))
      .flatMap(([address, rows]) => rows.map((row) => ({ ...row, wallet: address, label: labels.get(address) || shortAddr(address) })))
      .sort((a, b) => b.time - a.time)
      .slice(0, 15);
  }, [events, book.wallets]);

  const shown = profile && profile.address === active ? profile : null;
  const holdings = shown ? (showDust ? shown.holdings : shown.holdings.filter((row) => row.usd >= 1)) : [];
  const dust = shown ? shown.holdings.length - shown.holdings.filter((row) => row.usd >= 1).length : 0;
  const rule = active ? rules[active] : undefined;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Wallet tracker</h2>
            <p className="text-sm text-muted">Paste any Solana wallet to see what it holds and trades. Follow it to get an alert when it buys.</p>
          </div>
          <button
            type="button"
            className="h-8 shrink-0 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg"
            onClick={onClose}
          >
            Done
          </button>
        </div>

        <form
          role="search"
          className="flex gap-2 rounded-2xl border border-line bg-panel p-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            open(query);
          }}
        >
          <label htmlFor="wallet-lookup" className="sr-only">
            Solana wallet address
          </label>
          <input
            id="wallet-lookup"
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onPaste={(event) => {
              const text = event.clipboardData.getData("text").trim();
              if (isWalletAddress(text)) {
                event.preventDefault();
                open(text);
              }
            }}
            placeholder="Paste a Solana wallet address"
            autoComplete="off"
            spellCheck={false}
            className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-raise px-3 font-mono text-sm outline-none placeholder:font-sans placeholder:text-faint"
          />
          <button type="submit" className="h-10 shrink-0 rounded-full bg-fg px-4 text-sm font-semibold text-bg disabled:opacity-60" disabled={loading}>
            {loading ? "Loading…" : "Look up"}
          </button>
        </form>

        {book.wallets.length > 0 ? (
          <nav aria-label="Wallets you follow" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 no-scrollbar">
            {book.wallets.map((wallet) => (
              <button
                key={wallet.address}
                type="button"
                onClick={() => open(wallet.address)}
                aria-current={wallet.address === active ? "true" : undefined}
                className={cn(
                  "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold",
                  wallet.address === active ? "bg-fg text-bg" : "border border-line bg-panel text-muted hover:text-fg",
                )}
              >
                {rules[wallet.address]?.alertBuys !== false ? <BellIcon /> : null}
                {wallet.label || shortAddr(wallet.address)}
              </button>
            ))}
          </nav>
        ) : null}

        {!active ? (
          <EmptyState />
        ) : (
          <section aria-busy={loading} className="rounded-2xl border border-line bg-panel">
            <div className="flex flex-wrap items-center gap-3 px-4 pb-3 pt-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="truncate text-lg font-semibold tracking-tight">{followed?.label || shortAddr(active)}</h3>
                  {followed ? <span className="rounded-full bg-chip px-2 py-0.5 text-[0.6875rem] font-semibold text-muted">Following</span> : null}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint">
                  <button
                    type="button"
                    className="font-mono hover:text-fg"
                    onClick={() =>
                      navigator.clipboard.writeText(active).then(
                        () => toast("Address copied"),
                        () => toast("Couldn't copy the address"),
                      )
                    }
                    aria-label="Copy wallet address"
                    title={active}
                  >
                    {shortAddr(active)} · copy
                  </button>
                  <a className="hover:text-fg" href={`https://solscan.io/account/${active}`} target="_blank" rel="noreferrer">
                    Solscan ↗
                  </a>
                  {shown ? <span aria-live="polite">Updated {ago(shown.checkedAt, now)}</span> : null}
                  <button type="button" className="hover:text-fg" onClick={() => void load(active)} disabled={loading}>
                    Refresh
                  </button>
                </div>
              </div>
              {followed ? (
                <button
                  type="button"
                  onClick={() => onUnfollow(active)}
                  className="h-9 rounded-full border border-line px-4 text-sm font-semibold text-muted hover:bg-raise hover:text-fg"
                >
                  Unfollow
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (book.wallets.length >= MAX_FOLLOWS) toast(`You can follow up to ${MAX_FOLLOWS} wallets`);
                    else onFollow(active, "");
                  }}
                  className="h-9 rounded-full bg-fg px-4 text-sm font-semibold text-bg"
                >
                  Follow
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 border-t border-line">
              <Stat label="Value" value={shown ? money(shown.totalUsd) : "—"} />
              <Stat label="SOL" value={shown ? solText(shown.sol) : "—"} sub={shown && shown.solUsd > 0 ? money(shown.sol * shown.solUsd) : undefined} />
              <Stat label="Coins" value={shown ? String(shown.holdings.length) : "—"} sub={shown?.unpriced ? `+${shown.unpriced} unpriced` : undefined} />
            </div>

            {followed ? (
              <FollowSettings
                key={active}
                label={followed.label}
                signedIn={signedIn}
                alertsOn={alertsOn}
                rule={rule}
                onRule={(patch) => onRule(active, patch)}
                onSettings={onSettings}
                copy={followed.copy}
                filter={followed.filter}
                onToggleCopy={() => onToggleCopy(active)}
                onFilter={(patch) => onFilter(active, patch)}
              />
            ) : null}

            <div role="tablist" aria-label="Wallet details" className="flex gap-1 border-t border-line px-3 pt-3">
              {(["holdings", "trades"] as const).map((id) => (
                <button
                  key={id}
                  role="tab"
                  type="button"
                  id={`wallet-tab-${id}`}
                  aria-selected={tab === id}
                  aria-controls={`wallet-panel-${id}`}
                  onClick={() => setTab(id)}
                  className={cn("h-8 rounded-full px-3.5 text-xs font-semibold", tab === id ? "bg-hot text-bg" : "text-muted hover:bg-raise hover:text-fg")}
                >
                  {id === "holdings" ? "Holdings" : "Trades"}
                  {shown ? <span className="ml-1 tabular-nums opacity-70">{id === "holdings" ? holdings.length : shown.trades.length}</span> : null}
                </button>
              ))}
            </div>

            <div role="tabpanel" id={`wallet-panel-${tab}`} aria-labelledby={`wallet-tab-${tab}`} className="pb-1 pt-2">
              {loading && !shown ? (
                <Skeleton />
              ) : error ? (
                <p className="px-4 py-6 text-sm text-muted">{error}</p>
              ) : !shown ? null : tab === "holdings" ? (
                <>
                  {holdings.length === 0 ? (
                    <p className="px-4 py-6 text-sm text-muted">{shown.holdings.length ? "Only dust here." : "No priced coins in this wallet."}</p>
                  ) : (
                    <div>
                      <div className="hidden grid-cols-[minmax(0,1fr)_7rem_6rem_6rem] gap-3 px-4 pb-1 text-[0.6875rem] font-medium uppercase tracking-wide text-faint sm:grid">
                        <span>Coin</span>
                        <span className="text-right">Amount</span>
                        <span className="text-right">MC</span>
                        <span className="text-right">Value</span>
                      </div>
                      {holdings.map((row) => (
                        <button
                          key={row.mint}
                          type="button"
                          onClick={() => onPick(row)}
                          className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-line/60 px-4 py-2.5 text-left hover:bg-raise sm:grid-cols-[minmax(0,1fr)_7rem_6rem_6rem]"
                        >
                          <CoinCell image={row.image} symbol={row.symbol} name={row.name} />
                          <span className="hidden text-right text-sm tabular-nums text-muted sm:block">{amount(row.qty)}</span>
                          <span className="hidden text-right text-sm tabular-nums text-muted sm:block">{row.marketCap ? money(row.marketCap) : "—"}</span>
                          <span className="text-right">
                            <span className="block text-sm font-semibold tabular-nums">{money(row.usd)}</span>
                            <span className={cn("block text-xs tabular-nums", row.change24 >= 0 ? "text-up" : "text-down")}>{pct(row.change24)} 24h</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {dust > 0 ? (
                    <button type="button" onClick={() => setShowDust(!showDust)} className="w-full border-t border-line/60 px-4 py-2.5 text-left text-xs font-medium text-faint hover:text-fg">
                      {showDust ? "Hide coins under $1" : `Show ${dust} coin${dust === 1 ? "" : "s"} under $1`}
                    </button>
                  ) : null}
                </>
              ) : (
                <>
                  {shown.trades.length === 0 ? (
                    <p className="px-4 py-6 text-sm text-muted">No swaps in this wallet's latest transactions.</p>
                  ) : (
                    shown.trades.map((trade) => <TradeRow key={trade.id} trade={trade} now={now} onPick={() => onPick(trade)} />)
                  )}
                  {shown.more ? (
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => void loadMore()}
                      className="w-full border-t border-line/60 px-4 py-2.5 text-left text-xs font-medium text-faint hover:text-fg disabled:opacity-60"
                    >
                      {loadingMore ? "Loading…" : "Load older trades"}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </section>
        )}

        {feed.length > 0 ? (
          <section className="rounded-2xl border border-line bg-panel">
            <div className="flex items-baseline justify-between px-4 pb-2 pt-3">
              <h3 className="text-sm font-semibold tracking-tight">Latest from wallets you follow</h3>
              <span className="text-xs text-faint">Checks every 25 s</span>
            </div>
            {feed.map((row) => (
              <div key={`${row.wallet}:${row.id}`} className="flex items-center gap-3 border-t border-line/60 px-4 py-2.5">
                <button type="button" onClick={() => open(row.wallet)} className="w-24 shrink-0 truncate text-left text-xs font-semibold text-muted hover:text-fg sm:w-32">
                  {row.label}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onPick({ mint: row.address, symbol: row.symbol, name: row.name, price: row.price, marketCap: row.marketCap, liquidity: row.liquidity, pair: row.pair })
                  }
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <SidePill side={row.side} />
                  <span className="truncate text-sm font-medium">{row.symbol}</span>
                  <span className="ml-auto shrink-0 text-sm tabular-nums">{row.usd > 0 ? money(row.usd) : "—"}</span>
                </button>
                <span className="w-14 shrink-0 text-right text-xs text-faint">{ago(row.time, now)}</span>
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </div>
  );
}

function FollowSettings({
  label,
  signedIn,
  alertsOn,
  rule,
  onRule,
  onSettings,
  copy,
  filter,
  onToggleCopy,
  onFilter,
}: {
  label: string;
  signedIn: boolean;
  alertsOn: boolean | null;
  rule?: FollowedWallet;
  onRule: (patch: Partial<Omit<FollowedWallet, "address">>) => void;
  onSettings: () => void;
  copy: boolean;
  filter: CopyFilter;
  onToggleCopy: () => void;
  onFilter: (patch: Partial<CopyFilter>) => void;
}) {
  const [name, setName] = useState(label);
  const [copyOpen, setCopyOpen] = useState(copy);
  const alertBuys = rule?.alertBuys ?? true;
  const minUsd = rule?.minUsd ?? 0;

  return (
    <div className="flex flex-col gap-3 border-t border-line px-4 py-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 text-xs text-faint">
          Name
          <input
            value={name}
            maxLength={24}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => name.trim() !== label && onRule({ label: name.trim() })}
            onKeyDown={(event) => {
              if (event.key === "Enter") (event.target as HTMLInputElement).blur();
            }}
            placeholder="e.g. Smart money 1"
            className="mt-1 h-9 w-full rounded-xl border border-line bg-raise px-3 text-sm text-fg outline-none placeholder:text-faint"
          />
        </label>
        <div className="flex items-center gap-2">
          <span id="buy-alert-label" className="text-sm font-medium">
            Alert me when it buys
          </span>
          <Toggle on={alertBuys} labelledBy="buy-alert-label" disabled={!signedIn} onClick={() => onRule({ alertBuys: !alertBuys })} />
        </div>
      </div>

      {signedIn && alertBuys ? (
        <div>
          <p className="text-xs text-faint">Only buys of at least</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Smallest buy to alert on">
            {MIN_USD.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={minUsd === value}
                onClick={() => onRule({ minUsd: value })}
                className={cn(
                  "h-8 rounded-full px-3 text-xs font-semibold tabular-nums",
                  minUsd === value ? "bg-fg text-bg" : "border border-line bg-raise text-muted hover:text-fg",
                )}
              >
                {value === 0 ? "Any size" : money(value)}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <Note>
        {!signedIn ? (
          <>Sign in to get buy alerts on your phone or Telegram. Wallets you follow while signed out stay on this device.</>
        ) : alertsOn === false && alertBuys ? (
          <>
            Alerts are off.{" "}
            <button type="button" onClick={onSettings} className="font-semibold text-fg underline underline-offset-2">
              Turn on push or Telegram in Settings
            </button>{" "}
            so buys reach you when MemeTrack is closed.
          </>
        ) : alertBuys ? (
          <>Buys arrive by push and Telegram within a couple of minutes, even when MemeTrack is closed.</>
        ) : (
          <>No alerts for this wallet. It still shows in your feed.</>
        )}
      </Note>

      <div className="rounded-xl border border-line/60 bg-raise">
        <button
          type="button"
          aria-expanded={copyOpen}
          onClick={() => setCopyOpen(!copyOpen)}
          className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left"
        >
          <span>
            <span className="block text-sm font-semibold">Paper copy trading</span>
            <span className="block text-xs text-faint">{copy ? "On. New buys become paper trades." : "Off. Turn on to mirror its buys with paper money."}</span>
          </span>
          <span aria-hidden className={cn("text-faint transition-transform", copyOpen && "rotate-180")}>
            ▾
          </span>
        </button>
        {copyOpen ? (
          <div className="border-t border-line/60 px-3.5 py-3">
            <div className="flex items-center justify-between gap-3">
              <span id="copy-label" className="text-sm">
                Copy buys into paper
              </span>
              <Toggle on={copy} labelledBy="copy-label" onClick={onToggleCopy} />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Field label="Min MC $" value={filter.minMcap} onChange={(value) => onFilter({ minMcap: value })} />
              <Field label="Min liquidity $" value={filter.minLiq} onChange={(value) => onFilter({ minLiq: value })} />
              <Field label="Max age (h)" value={filter.maxAgeH} onChange={(value) => onFilter({ maxAgeH: value })} />
              <Field label="Size $" value={filter.size} onChange={(value) => onFilter({ size: value })} />
            </div>
            <label className="mt-2 block text-xs text-faint">
              Skip these coins
              <input
                value={filter.blacklist}
                onChange={(event) => onFilter({ blacklist: event.target.value })}
                placeholder="symbol or mint, comma separated"
                className="mt-1 h-9 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg outline-none placeholder:text-faint"
              />
            </label>
            <p className="mt-2 text-xs text-faint">Blank means no limit. Size blank uses your paper copy size from Portfolio.</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TradeRow({ trade, now, onPick }: { trade: WalletTrade; now: number; onPick: () => void }) {
  const paid = trade.sol > 0 ? `${solText(trade.sol)} SOL` : trade.stable > 0 ? money(trade.stable) : "";
  return (
    <div className="flex items-center gap-3 border-t border-line/60 px-4 py-2.5">
      <SidePill side={trade.side} />
      <button type="button" onClick={onPick} className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <CoinCell image={trade.image} symbol={trade.symbol} name={trade.marketCap ? `MC ${money(trade.marketCap)}` : trade.name} />
      </button>
      <span className="text-right">
        <span className="block text-sm font-semibold tabular-nums">{trade.usd > 0 ? money(trade.usd) : "—"}</span>
        <span className="block text-xs tabular-nums text-faint">{paid || amount(trade.qty)}</span>
      </span>
      <a
        href={`https://solscan.io/tx/${trade.id}`}
        target="_blank"
        rel="noreferrer"
        className="w-14 shrink-0 text-right text-xs text-faint hover:text-fg"
        aria-label={`View ${trade.side} of ${trade.symbol} on Solscan`}
      >
        {ago(trade.time, now)}
      </a>
    </div>
  );
}

function CoinCell({ image, symbol, name }: { image?: string; symbol: string; name: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {image ? (
        <img src={image} alt="" loading="lazy" className="size-8 shrink-0 rounded-full bg-raise object-cover" />
      ) : (
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold text-muted">
          {symbol.slice(0, 2).toUpperCase()}
        </span>
      )}
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{symbol}</span>
        <span className="block truncate text-xs text-faint">{name}</span>
      </span>
    </span>
  );
}

function SidePill({ side }: { side: "buy" | "sell" }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 w-11 shrink-0 items-center justify-center rounded-full text-[0.6875rem] font-bold uppercase",
        side === "buy" ? "bg-up/15 text-up" : "bg-down/15 text-down",
      )}
    >
      {side}
    </span>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="border-r border-line px-4 py-3 last:border-r-0">
      <div className="text-[0.6875rem] font-medium uppercase tracking-wide text-faint">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
      {sub ? <div className="text-xs tabular-nums text-faint">{sub}</div> : null}
    </div>
  );
}

function Toggle({ on, disabled, labelledBy, onClick }: { on: boolean; disabled?: boolean; labelledBy: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelledBy}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "h-8 min-w-14 shrink-0 rounded-full px-3 text-xs font-semibold disabled:opacity-50",
        on ? "bg-fg text-bg" : "border border-line text-muted hover:text-fg",
      )}
    >
      {on ? "On" : "Off"}
    </button>
  );
}

function Field({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="text-xs text-faint">
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={0}
        value={value || ""}
        placeholder="—"
        onChange={(event) => onChange(Math.max(0, Number(event.target.value) || 0))}
        className="mt-1 h-9 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg outline-none placeholder:text-faint"
      />
    </label>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-faint">{children}</p>;
}

function EmptyState() {
  return (
    <section className="rounded-2xl border border-dashed border-line px-5 py-10 text-center">
      <p className="text-sm font-semibold">Look up any wallet</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted">
        Copy a wallet address from Solscan, a trader's profile or a coin's top holders and paste it above. You'll see its coins, recent buys and sells,
        and can follow it for buy alerts.
      </p>
    </section>
  );
}

function Skeleton() {
  return (
    <div aria-label="Loading wallet" className="flex flex-col">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-3 border-t border-line/60 px-4 py-3">
          <span className="size-8 animate-pulse rounded-full bg-raise" />
          <span className="h-3 w-32 animate-pulse rounded bg-raise" />
          <span className="ml-auto h-3 w-16 animate-pulse rounded bg-raise" />
        </div>
      ))}
    </div>
  );
}

function BellIcon() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-3" fill="currentColor">
      <path d="M8 1.5a4 4 0 0 0-4 4v2.6L2.6 10.5a.6.6 0 0 0 .5.9h9.8a.6.6 0 0 0 .5-.9L12 8.1V5.5a4 4 0 0 0-4-4Zm-1.8 11a1.8 1.8 0 0 0 3.6 0H6.2Z" />
    </svg>
  );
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
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

