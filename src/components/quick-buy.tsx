import { chainLabel } from "@/lib/chains";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, LineChart, Search, X } from "lucide-react";
import { searchTokens, type Token } from "@/lib/market";
import type { Lot } from "@/lib/paper";
import { SafetyBadge } from "@/components/safety-badge";
import { useModal } from "@/lib/a11y";
import { SwapStatusCard, type SwapRun } from "@/components/swap-status";
import { cn, money, pct, price } from "@/lib/utils";

type Mode = "paper" | "wallet";
type Prefs = { mode: Mode; usd: number; sol: number };

const PREFS_KEY = "mt-quick-buy";
const SOL_SIZES = [0.05, 0.1, 0.25, 0.5];

function readPrefs(): Prefs {
  const base: Prefs = { mode: "paper", usd: 100, sol: 0.1 };
  if (typeof window === "undefined") return base;
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "null") as Partial<Prefs> | null;
    if (!raw || typeof raw !== "object") return base;
    return {
      mode: raw.mode === "wallet" ? "wallet" : "paper",
      usd: typeof raw.usd === "number" && raw.usd > 0 ? Math.min(100_000, raw.usd) : base.usd,
      sol: typeof raw.sol === "number" && raw.sol > 0 ? Math.min(1_000, raw.sol) : base.sol,
    };
  } catch {
    return base;
  }
}

function hueOf(text: string) {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) % 360;
  return h;
}

function Coin({ token, className }: { token: Pick<Token, "symbol" | "image">; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!token.image || failed) {
    const hue = hueOf(token.symbol || "?");
    return (
      <span
        aria-hidden
        style={{ backgroundImage: `linear-gradient(135deg, hsl(${hue} 70% 60% / 0.34), hsl(${(hue + 50) % 360} 60% 50% / 0.16))` }}
        className={cn("grid shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold ring-1 ring-inset ring-fg/10", className)}
      >
        {(token.symbol || "?").slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return <img src={token.image} alt="" onError={() => setFailed(true)} className={cn("shrink-0 rounded-full object-cover ring-1 ring-fg/10", className)} />;
}

function Change({ label, value }: { label: string; value: number }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-raise px-2 py-0.5 text-[0.6875rem] tabular-nums">
      <span className="text-faint">{label}</span>
      <span className={value >= 0 ? "text-up" : "text-down"}>{pct(value)}</span>
    </span>
  );
}

/**
 * Phone-first quick buy: pick a coin, pick a size, one big button. Paper buys
 * in dollars, wallet buys in SOL through the same Jupiter path as the ticket.
 * Paper positions can be trimmed from here too; wallet sells stay on the chart
 * ticket, where the holding and slippage are shown.
 */
export function QuickBuy({
  open,
  tokens,
  lots,
  paperOn,
  cash,
  usdSizes,
  wallet,
  start,
  onClose,
  onPaperBuy,
  onPaperSell,
  onWalletBuy,
  onChart,
}: {
  open: boolean;
  tokens: Token[];
  lots: Lot[];
  paperOn: boolean;
  cash: number;
  usdSizes: number[];
  wallet: {
    connected: boolean;
    sol: number | null;
    busy: boolean;
    onConnect: () => void;
    run?: SwapRun | null;
    onRetry?: () => void;
    onDismiss?: () => void;
    /** "Slippage Auto · Priority Fast", shown under the size picker. */
    prefsLabel?: string;
  };
  /** Coin to start on (for example the one on screen when Buy was tapped). */
  start?: Token | null;
  onClose: () => void;
  onPaperBuy: (token: Token, usd: number) => boolean;
  onPaperSell: (tokenId: string, fraction: number) => void;
  onWalletBuy: (token: Token, sol: number) => void;
  onChart: (token: Token) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, open, onClose);
  const [prefs, setPrefs] = useState<Prefs>(readPrefs);
  const [picked, setPicked] = useState<Token | null>(start ?? null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Token[]>([]);
  const [searching, setSearching] = useState(false);
  const [custom, setCustom] = useState("");
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPicked(start ?? null);
      setDone(null);
    }
  }, [open, start]);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* private mode */
    }
  }, [prefs]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    let live = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchTokens(q)
        .then((rows) => live && setHits(rows))
        .catch(() => live && setHits([]))
        .finally(() => live && setSearching(false));
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  // Keep the picked coin's price fresh from the desk's list when it updates.
  const coin = useMemo(() => (picked ? tokens.find((t) => t.id === picked.id) ?? picked : null), [picked, tokens]);
  const hot = useMemo(() => [...tokens].sort((a, b) => b.volume - a.volume).slice(0, 12), [tokens]);
  const lotPrice = (lot: Lot) => tokens.find((t) => t.id === lot.tokenId)?.price ?? 0;
  const held = coin ? lots.find((lot) => lot.tokenId === coin.id && lot.qty > 0) : undefined;

  const mode: Mode = prefs.mode;
  const isWallet = mode === "wallet";
  const sizes = isWallet ? SOL_SIZES : usdSizes.length ? usdSizes.slice(0, 4) : [10, 100, 500, 1000];
  const customNum = Number(custom.replace(/[$,\s]/g, ""));
  const amount = custom && customNum > 0 ? customNum : isWallet ? prefs.sol : prefs.usd;
  const amountLabel = isWallet ? `${amount} SOL` : money(amount);
  const tooMuch = !isWallet ? amount > cash : wallet.sol != null && amount > wallet.sol;

  function pickSize(value: number) {
    setCustom("");
    setPrefs((current) => (isWallet ? { ...current, sol: value } : { ...current, usd: value }));
  }

  function buy() {
    if (!coin || !(amount > 0)) return;
    if (isWallet) {
      if (!wallet.connected) {
        wallet.onConnect();
        return;
      }
      onWalletBuy(coin, amount);
      setDone(null);
      return;
    }
    if (onPaperBuy(coin, amount)) setDone(`Paper bought ${amountLabel} of ${coin.symbol}.`);
  }

  if (!open) return null;

  const list = query.trim().length >= 2 ? hits : hot;

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label="Quick buy"
      tabIndex={-1}
      className="pt-safe pb-safe px-safe fixed inset-0 z-40 flex flex-col bg-bg text-fg outline-none"
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-2">
        <button type="button" onClick={onClose} aria-label="Close quick buy" className="tap grid size-10 place-items-center rounded-full hover:bg-raise">
          <ArrowLeft aria-hidden className="size-5" />
        </button>
        <h2 className="font-display text-xl font-bold tracking-[-0.02em]">Quick buy</h2>
        <div role="radiogroup" aria-label="Buy with" className="ml-auto flex rounded-full bg-raise p-0.5">
          {(["paper", "wallet"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={mode === id}
              onClick={() => {
                setCustom("");
                setDone(null);
                setPrefs((current) => ({ ...current, mode: id }));
              }}
              className={cn("h-8 rounded-full px-3.5 text-xs font-semibold", mode === id ? "bg-hot text-bg" : "text-muted")}
            >
              {id === "paper" ? "Paper" : "Wallet"}
            </button>
          ))}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {coin ? (
          <div className="flex flex-col gap-4 p-4">
            <section aria-label={`${coin.symbol} summary`} className="rounded-2xl border border-line bg-panel p-4">
              <div className="flex items-center gap-3">
                <Coin token={coin} className="size-11 text-sm" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2">
                    <span className="truncate font-display text-lg font-bold">{coin.symbol}</span>
                    <SafetyBadge token={coin} compact />
                  </p>
                  <p className="truncate text-xs text-faint">
                    {coin.name} · {chainLabel(coin.chain)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPicked(null);
                    setDone(null);
                  }}
                  className="h-9 rounded-full border border-line px-3 text-xs font-medium text-muted hover:text-fg"
                >
                  Change
                </button>
              </div>
              <div className="mt-3 flex items-end justify-between gap-3">
                <div>
                  <p className="text-[0.6875rem] text-faint">Market cap</p>
                  <p className="font-display text-2xl font-bold tabular-nums">{money(coin.marketCap)}</p>
                  <p className="text-xs text-faint tabular-nums">{price(coin.price)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onChart(coin)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-raise px-3 text-xs font-medium hover:bg-chip"
                >
                  <LineChart aria-hidden className="size-3.5" />
                  Chart
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Change label="5m" value={coin.change.m5} />
                <Change label="1h" value={coin.change.h1} />
                <Change label="24h" value={coin.change.h24} />
                <span className="inline-flex items-center rounded-full bg-raise px-2 py-0.5 text-[0.6875rem] text-faint">
                  Liq <span className="ml-1 text-fg tabular-nums">{money(coin.liquidity)}</span>
                </span>
              </div>
            </section>

            <section aria-label="Amount">
              <div className="mb-2 flex items-baseline justify-between">
                <h3 className="text-sm font-semibold">Amount</h3>
                <p className="text-xs text-faint tabular-nums">
                  {isWallet
                    ? wallet.connected
                      ? `${wallet.sol == null ? "…" : wallet.sol.toFixed(3)} SOL in wallet`
                      : "No wallet connected"
                    : `${money(cash)} paper cash`}
                </p>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {sizes.map((value) => {
                  const on = !custom && (isWallet ? prefs.sol === value : prefs.usd === value);
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => pickSize(value)}
                      className={cn(
                        "h-12 rounded-xl border text-sm font-semibold tabular-nums",
                        on ? "border-hot bg-hot/15 text-fg" : "border-line bg-panel text-muted hover:text-fg",
                      )}
                    >
                      {isWallet ? value : `$${value >= 1000 ? `${value / 1000}k` : value}`}
                    </button>
                  );
                })}
              </div>
              <label className="mt-2 flex h-12 items-center gap-2 rounded-xl border border-line bg-panel px-3 focus-within:border-faint">
                <span className="text-sm text-faint">{isWallet ? "SOL" : "$"}</span>
                <input
                  value={custom}
                  onChange={(event) => setCustom(event.target.value.slice(0, 10))}
                  inputMode="decimal"
                  placeholder="Other amount"
                  aria-label={isWallet ? "Other amount in SOL" : "Other amount in dollars"}
                  className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-faint"
                />
              </label>
              {isWallet ? (
                <p className="mt-2 text-xs text-faint">
                  Real swap through Jupiter. Your wallet asks you to approve it.{wallet.prefsLabel ? ` ${wallet.prefsLabel}.` : ""}
                </p>
              ) : !paperOn ? (
                <p className="mt-2 text-xs text-down">Paper trading is off. Turn it on in Settings &gt; Trading.</p>
              ) : null}
            </section>

            {held && !isWallet ? (
              <section aria-label="Your paper position" className="rounded-2xl border border-line bg-panel p-4">
                {(() => {
                  const mark = lotPrice(held) || coin.price;
                  const value = held.qty * mark;
                  const gain = value - held.cost;
                  return (
                    <div className="flex items-baseline justify-between">
                      <p className="text-sm">
                        You hold <span className="font-semibold tabular-nums">{money(value)}</span> on paper
                      </p>
                      <p className={cn("text-sm font-semibold tabular-nums", gain >= 0 ? "text-up" : "text-down")}>
                        {gain >= 0 ? "+" : "-"}
                        {money(Math.abs(gain))}
                      </p>
                    </div>
                  );
                })()}
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {[
                    [0.25, "Sell 25%"],
                    [0.5, "Sell 50%"],
                    [1, "Sell all"],
                  ].map(([fraction, label]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        onPaperSell(coin.id, fraction as number);
                        setDone(`Paper sold ${fraction === 1 ? "all" : `${(fraction as number) * 100}%`} of ${coin.symbol}.`);
                      }}
                      className="h-11 rounded-xl bg-down/15 text-sm font-semibold text-down hover:bg-down/25"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-3 p-4">
            <label className="flex h-12 items-center gap-2 rounded-full border border-line bg-panel px-4 focus-within:border-faint">
              <Search aria-hidden className="size-4 text-faint" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search a coin or paste an address"
                aria-label="Search coins"
                className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-faint"
              />
              {query ? (
                <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="tap grid size-8 place-items-center rounded-full text-faint">
                  <X aria-hidden className="size-4" />
                </button>
              ) : null}
            </label>

            {lots.length > 0 && query.trim().length < 2 ? (
              <section aria-label="Your paper bags">
                <h3 className="eyebrow mb-2 px-1">Your bags</h3>
                <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
                  {lots.slice(0, 12).map((lot) => {
                    const token = tokens.find((t) => t.id === lot.tokenId);
                    return (
                      <button
                        key={lot.tokenId}
                        type="button"
                        onClick={() => token && setPicked(token)}
                        disabled={!token}
                        className="flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-panel pr-3.5 pl-1.5 text-sm font-semibold disabled:opacity-50"
                      >
                        <Coin token={token ?? { symbol: lot.symbol }} className="size-7" />
                        {lot.symbol}
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}

            <section aria-label={query.trim().length >= 2 ? "Search results" : "Hot coins"}>
              <h3 className="eyebrow mb-1 px-1">{query.trim().length >= 2 ? (searching ? "Searching…" : "Results") : "Hot right now"}</h3>
              {list.length === 0 ? (
                <p className="px-1 py-8 text-center text-sm text-faint">
                  {query.trim().length >= 2 ? (searching ? "Looking…" : "No coins found.") : "Loading coins…"}
                </p>
              ) : (
                <ul className="divide-y divide-line/60 overflow-hidden rounded-2xl border border-line bg-panel">
                  {list.map((token) => (
                    <li key={token.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setPicked(token);
                          setQuery("");
                          setDone(null);
                        }}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-raise"
                      >
                        <Coin token={token} className="size-9" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{token.symbol}</span>
                          <span className="block truncate text-xs text-faint">{token.name}</span>
                        </span>
                        <span className="text-right">
                          <span className="block text-sm tabular-nums">{money(token.marketCap)}</span>
                          <span className={cn("block text-xs tabular-nums", token.change.h1 >= 0 ? "text-up" : "text-down")}>
                            {pct(token.change.h1)} 1h
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>

      {coin ? (
        <footer className="shrink-0 border-t border-line bg-bg p-3">
          {isWallet && wallet.run && wallet.run.tokenId === coin.id ? (
            <SwapStatusCard run={wallet.run} onRetry={wallet.onRetry} onDismiss={wallet.onDismiss} className="mb-2" />
          ) : null}
          {done ? (
            <p role="status" className="mb-2 flex items-center gap-1.5 text-xs text-up">
              <Check aria-hidden className="size-3.5" />
              {done}
            </p>
          ) : null}
          <button
            type="button"
            onClick={buy}
            disabled={!(amount > 0) || (isWallet && wallet.busy) || (!isWallet && (!paperOn || tooMuch))}
            className="h-14 w-full rounded-2xl bg-hot text-base font-bold text-bg shadow-sm hover:opacity-90 disabled:opacity-40"
          >
            {isWallet && !wallet.connected
              ? "Connect wallet to buy"
              : isWallet && wallet.busy
                ? "Waiting for wallet…"
                : tooMuch
                  ? isWallet
                    ? "Not enough SOL"
                    : "Not enough paper cash"
                  : `Buy ${amountLabel} of ${coin.symbol}`}
          </button>
        </footer>
      ) : null}
    </div>
  );
}
