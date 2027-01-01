import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import type { Token } from "@/lib/market";
import {
  DEFAULT_EXPIRY_DAYS,
  EXPIRY_CHOICES,
  MIN_ORDER_USD,
  distancePct,
  orderLabel,
  orderProblem,
  parseAmount,
  triggerPriceOf,
  type OrderKind,
  type OrderMetric,
  type OrderSide,
  type PaperOrder,
} from "@/lib/orders-core";
import type { TriggerOrder } from "@/lib/jupiter";
import type { WalletStop } from "@/lib/orders-client";
import { TRAIL_CHOICES, trailTrigger, walletOrderLabel, type WalletOrder } from "@/lib/wallet-orders-core";
import { SWAP_FEE_LABEL as PLATFORM_FEE_LABEL } from "@/lib/swap-fee";
import { cn, money, pct, price } from "@/lib/utils";

export type OrderMode = "market" | "limit" | "stop";

export type PaperOrderInput = {
  side: OrderSide;
  kind: OrderKind;
  metric: OrderMetric;
  target: number;
  usd: number;
  fraction: number;
  stop: { metric: OrderMetric; target: number } | null;
  /** Sell stops: trail this % under the high instead of using `target`. */
  trailPct?: number | null;
  expiresDays: number;
};

export type WalletOrderInput = {
  /** "chain": Jupiter on-chain limit order (fills by itself, no fee). "watch": MemeTrack watches it and you approve the swap when it hits. */
  mode: "chain" | "watch";
  side: OrderSide;
  kind: OrderKind;
  metric: OrderMetric;
  target: number;
  triggerPrice: number;
  /** Buys: SOL to spend. */
  sol: number;
  /** Sells: share of the wallet balance. */
  fraction: number;
  /** Trailing stop distance in percent (watched stop losses), else null. */
  trailPct: number | null;
  /** Stop loss placed with a watched take profit (one cancels the other). */
  stop: { metric: OrderMetric; target: number; triggerPrice: number } | null;
  expiresDays: number;
};

const SELL_PCTS = [25, 50, 75, 100];

/** Preset moves for the trigger, as % from the current price, by side and kind. */
function presetsFor(side: OrderSide, kind: OrderKind) {
  if (side === "buy") return kind === "limit" ? [-10, -25, -50] : [10, 25, 50];
  return kind === "limit" ? [50, 100, 300] : [-15, -30, -50];
}

function presetLabel(move: number, side: OrderSide, kind: OrderKind) {
  if (side === "sell" && kind === "limit" && move >= 100) return `${(1 + move / 100).toFixed(0)}x`;
  return `${move > 0 ? "+" : ""}${move}%`;
}

function compact(n: number) {
  if (n >= 1e9) return `${+(n / 1e9).toFixed(3)}b`;
  if (n >= 1e6) return `${+(n / 1e6).toFixed(3)}m`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(2)}k`;
  return String(+n.toPrecision(4));
}

/**
 * The Limit / Stop half of the trade ticket. Paper orders run on the server. Wallet
 * orders are either Jupiter on-chain limit orders (limit buy, take profit; fill by
 * themselves, no fee) or watched orders: MemeTrack watches the price around the
 * clock and, when one hits, alerts you and your wallet approves the swap. Signed
 * out, a wallet stop loss is watched by this desk only.
 */
export function OrderForm({
  token,
  side,
  kind,
  fill,
  signedIn,
  paper,
  wallet,
  onPaper,
  onWallet,
}: {
  token: Token;
  side: OrderSide;
  kind: OrderKind;
  fill: "wallet" | "paper";
  signedIn: boolean;
  paper?: { on: boolean; cash: number; qty: number };
  wallet?: { connected: boolean; sol: number; solUsd: number; holding: number; onConnect: () => void };
  onPaper: (input: PaperOrderInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
  onWallet: (input: WalletOrderInput) => Promise<boolean>;
}) {
  const hasMc = token.marketCap > 0 && token.price > 0;
  const [metric, setMetric] = useState<OrderMetric>(hasMc ? "mcap" : "price");
  const [trigger, setTrigger] = useState("");
  const [size, setSize] = useState("");
  const [sellPct, setSellPct] = useState(100);
  const [bracket, setBracket] = useState(false);
  const [stopAt, setStopAt] = useState("");
  const [days, setDays] = useState<number>(DEFAULT_EXPIRY_DAYS);
  const [fillMode, setFillMode] = useState<"chain" | "watch">("chain");
  const [trail, setTrail] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setTrigger("");
    setStopAt("");
    setError("");
    setBracket(false);
    setTrail(null);
  }, [token.id, side, kind, fill]);
  useEffect(() => {
    setSize("");
  }, [token.id, side, fill]);
  useEffect(() => {
    if (!hasMc) setMetric("price");
  }, [hasMc]);

  const isWallet = fill === "wallet" && token.chain === "solana";
  const now = metric === "mcap" ? token.marketCap : token.price;
  const target = parseAmount(trigger);
  const triggerPrice = triggerPriceOf(metric, target, token.price, token.marketCap);
  const move = distancePct(triggerPrice, token.price);
  const stopTarget = parseAmount(stopAt);
  const stopPrice = triggerPriceOf(metric, stopTarget, token.price, token.marketCap);
  const usd = !isWallet && side === "buy" ? parseAmount(size) : 0;
  const sol = isWallet && side === "buy" ? parseAmount(size) : 0;
  const fraction = side === "sell" ? sellPct / 100 : 0;
  const label = orderLabel({ side, kind });
  // Stops and breakouts can only be watched; limits pick on-chain or watched. Watched orders need an account.
  const mode: "chain" | "watch" = isWallet ? (kind === "stop" || bracket ? "watch" : fillMode) : "watch";
  const watched = isWallet && mode === "watch";
  const walletStopBuy = isWallet && side === "buy" && kind === "stop" && !signedIn;
  const trailing = watched && side === "sell" && kind === "stop" && trail != null && signedIn;
  const trailPrice = trailing ? trailTrigger(token.price, trail ?? 0) : 0;

  function preset(movePct: number) {
    const base = metric === "mcap" ? token.marketCap : token.price;
    if (!(base > 0)) return;
    setTrigger(compact(base * (1 + movePct / 100)));
    setError("");
  }

  function check(): string {
    if (walletStopBuy) return "Sign in to place a wallet breakout buy";
    if (watched && !signedIn && !(side === "sell" && kind === "stop")) return "Sign in so MemeTrack can watch this order";
    if (trailing) {
      if (!(fraction > 0)) return "Pick how much of the bag to sell";
      if (wallet && !(wallet.holding > 0)) return "No tokens in this wallet to sell";
      return "";
    }
    if (!isWallet && !signedIn) return "Sign in to place paper orders";
    if (!isWallet && paper && !paper.on) return "Turn on paper trading in Settings";
    if (isWallet && side === "buy" && !(sol >= 0.01)) return "Minimum is 0.01 SOL";
    const sizeCheck = isWallet && side === "buy" ? { usd: Math.max(sol * (wallet?.solUsd ?? 0), MIN_ORDER_USD), fraction } : { usd, fraction };
    const problem = orderProblem(side, kind, triggerPrice, token.price, sizeCheck);
    if (problem) return problem;
    if (!isWallet && side === "buy" && paper && usd > paper.cash + 0.001) return "That's more than your paper cash";
    if (!isWallet && side === "sell" && paper && !(paper.qty > 0)) return "No paper position to sell";
    if (isWallet && side === "sell" && wallet && !(wallet.holding > 0)) return "No tokens in this wallet to sell";
    if (isWallet && side === "buy" && wallet && sol > wallet.sol + 0.000001) return "Not enough SOL in the active wallet";
    if (bracket && stopTarget > 0) {
      const stopProblem = orderProblem("sell", "stop", stopPrice, token.price, { usd: 0, fraction });
      if (stopProblem) return stopProblem.replace("A stop loss", "The stop loss");
    }
    return "";
  }

  async function submit() {
    if (isWallet && !wallet?.connected) {
      wallet?.onConnect();
      return;
    }
    const problem = check();
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      if (isWallet) {
        const ok = await onWallet({
          mode,
          side,
          kind,
          metric,
          target: trailing ? 0 : target,
          triggerPrice: trailing ? trailPrice : triggerPrice,
          sol,
          fraction,
          trailPct: trailing ? trail : null,
          stop: bracket && stopTarget > 0 ? { metric, target: stopTarget, triggerPrice: stopPrice } : null,
          expiresDays: days,
        });
        if (ok) {
          setTrigger("");
          setStopAt("");
        }
        return;
      }
      const result = await onPaper({
        side,
        kind,
        metric,
        target,
        usd,
        fraction,
        stop: bracket && stopTarget > 0 ? { metric, target: stopTarget } : null,
        expiresDays: days,
      });
      if (result.ok) {
        setTrigger("");
        setStopAt("");
      } else setError(result.reason);
    } finally {
      setBusy(false);
    }
  }

  const unit = metric === "mcap" ? "MC" : "USD";
  const blurb = isWallet
    ? watched
      ? signedIn
        ? `MemeTrack watches this around the clock, even with the site closed. When it hits you get a push or Telegram alert and an Approve card here, and your wallet signs the ${side === "buy" ? "buy" : "sell"} (${PLATFORM_FEE_LABEL} fee). Nothing moves without your approval, so on a fast move it can fill past your level.`
        : "Signed out, this stop is watched by this desk only, while it's open. Sign in and MemeTrack watches it around the clock and alerts you when it hits."
      : "On-chain Jupiter limit order. Your " +
        (side === "buy" ? "SOL" : token.symbol) +
        " waits in Jupiter's order account until it fills or you cancel, even with MemeTrack closed. Triggers on the SOL rate, so the dollar level moves a little with SOL. No MemeTrack fee."
    : "Paper order. Runs on our server around the clock and fills at the live DexScreener price when it triggers, which can be past your level on a fast move.";

  return (
    <div className="mt-2 space-y-2">
      {isWallet && kind === "limit" ? (
        <div role="radiogroup" aria-label="How the order fills" className="grid grid-cols-2 gap-1 rounded-2xl border border-line p-1">
          {(
            [
              ["chain", "Fills by itself", "On-chain · no fee"],
              ["watch", "Approve when hit", signedIn ? `Alert + 1 tap · ${PLATFORM_FEE_LABEL} fee` : "Sign in to use"],
            ] as const
          ).map(([value, title, sub]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mode === value}
              onClick={() => {
                setFillMode(value);
                if (value === "chain") setBracket(false);
                setError("");
              }}
              className={cn("rounded-xl px-2.5 py-1.5 text-left", mode === value ? "bg-fg text-bg" : "text-muted hover:bg-raise hover:text-fg")}
            >
              <span className="block text-xs font-semibold">{title}</span>
              <span className={cn("block text-[0.6875rem]", mode === value ? "text-bg/70" : "text-faint")}>{sub}</span>
            </button>
          ))}
        </div>
      ) : null}
      {isWallet && side === "sell" && kind === "stop" && signedIn ? (
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted">Type</span>
          <div role="group" aria-label="Stop type" className="flex flex-1 gap-1">
            <button
              type="button"
              aria-pressed={trail == null}
              onClick={() => setTrail(null)}
              className={cn("h-7 flex-1 rounded-lg text-[0.6875rem] font-semibold", trail == null ? "bg-fg text-bg" : "bg-raise text-muted hover:text-fg")}
            >
              Fixed
            </button>
            {TRAIL_CHOICES.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={trail === item}
                aria-label={`Trailing stop ${item}% below the high`}
                onClick={() => {
                  setTrail(item);
                  setError("");
                }}
                className={cn("h-7 flex-1 rounded-lg text-[0.6875rem] font-semibold tabular-nums", trail === item ? "bg-fg text-bg" : "bg-raise text-muted hover:text-fg")}
              >
                Trail {item}%
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {trailing ? (
        <div className="rounded-2xl border border-line bg-raise px-3 py-2.5">
          <p className="text-xs font-medium text-muted">Sell if it drops {trail}% from its high</p>
          <p className="mt-1 text-2xl font-medium tracking-tight tabular-nums">{price(trailPrice)}</p>
          <p className="mt-0.5 text-xs text-faint">
            Starts {pct(-(trail ?? 0))} from now ({price(token.price)}) and moves up as the price makes new highs. It never moves down.
          </p>
        </div>
      ) : (
      <div className="rounded-2xl border border-line bg-raise px-3 pb-2 pt-2.5 focus-within:border-faint">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="order-trigger" className="text-xs font-medium text-muted">
            {side === "sell" ? (kind === "limit" ? "Sell when it reaches" : "Sell if it falls to") : kind === "limit" ? "Buy if it falls to" : "Buy if it breaks"}
          </label>
          {hasMc ? (
            <div role="group" aria-label="Trigger unit" className="flex rounded-full border border-line p-0.5">
              {(["mcap", "price"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={metric === item}
                  onClick={() => {
                    setMetric(item);
                    setTrigger("");
                    setStopAt("");
                  }}
                  className={cn("h-6 rounded-full px-2 text-[0.6875rem] font-semibold", metric === item ? "bg-fg text-bg" : "text-muted hover:text-fg")}
                >
                  {item === "mcap" ? "MC" : "Price"}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="mt-1 flex items-center gap-1">
          <span className="text-2xl font-medium text-faint">$</span>
          <input
            id="order-trigger"
            value={trigger}
            onChange={(event) => {
              setTrigger(event.target.value.replace(/[^0-9.kmbKMB]/g, "").slice(0, 16));
              setError("");
            }}
            inputMode="decimal"
            placeholder={now > 0 ? compact(now) : "0"}
            className="w-full min-w-0 bg-transparent text-2xl font-medium tracking-tight tabular-nums text-fg outline-none placeholder:text-faint focus-visible:shadow-none"
          />
          <span className="shrink-0 text-xs text-faint">{unit}</span>
        </div>
        <p className="mt-0.5 text-xs tabular-nums text-faint">
          Now {metric === "mcap" ? money(token.marketCap) : price(token.price)}
          {triggerPrice > 0 ? (
            <>
              {" · "}
              <span className={move >= 0 ? "text-up" : "text-down"}>{pct(move)} away</span>
            </>
          ) : null}
        </p>
      </div>
      )}
      {trailing ? null : (
      <div className="grid grid-cols-3 gap-2">
        {presetsFor(side, kind).map((item) => (
          <button key={item} type="button" onClick={() => preset(item)} className="h-9 rounded-xl border border-line bg-raise text-xs font-medium tabular-nums hover:border-faint hover:bg-chip">
            {presetLabel(item, side, kind)}
          </button>
        ))}
      </div>
      )}

      {side === "buy" ? (
        <label className="flex items-center rounded-2xl border border-line bg-raise px-3 py-2.5 focus-within:border-faint">
          <span className="text-xs font-medium text-muted">Spend</span>
          <input
            value={size}
            onChange={(event) => setSize(event.target.value.replace(/[^0-9.]/g, "").slice(0, 12))}
            inputMode="decimal"
            placeholder={isWallet ? "0.1" : "100"}
            aria-label={isWallet ? "SOL to spend when it fills" : "Dollars to spend when it fills"}
            className="ml-2 w-full min-w-0 bg-transparent text-right text-lg font-medium tabular-nums outline-none placeholder:text-faint focus-visible:shadow-none"
          />
          <span className="ml-1.5 shrink-0 text-xs text-faint">{isWallet ? "SOL" : "USD"}</span>
        </label>
      ) : (
        <div>
          <p className="mb-1 text-xs font-medium text-muted">How much of the bag</p>
          <div role="group" aria-label="Share of the position to sell" className="grid grid-cols-4 gap-2">
            {SELL_PCTS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={sellPct === item}
                onClick={() => setSellPct(item)}
                className={cn("h-9 rounded-xl border text-xs font-semibold tabular-nums", sellPct === item ? "border-fg bg-fg text-bg" : "border-line bg-raise text-muted hover:text-fg")}
              >
                {item}%
              </button>
            ))}
          </div>
        </div>
      )}
      {side === "buy" ? (
        <div className="grid grid-cols-4 gap-2">
          {(isWallet ? [0.05, 0.1, 0.5, 1] : [25, 100, 250, 1000]).map((item) => (
            <button key={item} type="button" onClick={() => setSize(String(item))} className="h-8 rounded-lg border border-line/70 text-xs font-medium tabular-nums text-muted hover:bg-raise hover:text-fg">
              {isWallet ? item : `$${item}`}
            </button>
          ))}
        </div>
      ) : null}

      {side === "sell" && kind === "limit" && (!isWallet || (signedIn && mode === "watch")) ? (
        <div className="rounded-2xl border border-line p-2.5">
          <label className="flex items-center gap-2 text-xs font-medium text-muted">
            <input type="checkbox" checked={bracket} onChange={(event) => setBracket(event.target.checked)} className="size-4 accent-current" />
            Add a stop loss (one cancels the other)
          </label>
          {bracket ? (
            <div className="mt-2 flex items-center gap-2">
              <input
                value={stopAt}
                onChange={(event) => setStopAt(event.target.value.replace(/[^0-9.kmbKMB]/g, "").slice(0, 16))}
                inputMode="decimal"
                placeholder={now > 0 ? compact(now * 0.7) : "0"}
                aria-label={`Stop loss ${unit}`}
                className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-raise px-3 text-sm tabular-nums outline-none placeholder:text-faint"
              />
              <span className="text-xs text-faint">{unit}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {!(isWallet && kind === "stop" && !signedIn) ? (
        <div className="flex items-center gap-2">
          <span className="text-xs text-faint">Expires</span>
          <div role="group" aria-label="Order expiry" className="flex flex-1 gap-1">
            {EXPIRY_CHOICES.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={days === item}
                onClick={() => setDays(item)}
                className={cn("h-7 flex-1 rounded-lg text-[0.6875rem] font-semibold", days === item ? "bg-fg text-bg" : "bg-raise text-muted hover:text-fg")}
              >
                {item}d
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-xl bg-down/10 px-3 py-2 text-xs font-medium text-down">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => void submit()}
        disabled={busy || walletStopBuy}
        className={cn(
          "h-12 w-full rounded-xl text-[0.9375rem] font-semibold shadow-sm hover:brightness-105 disabled:opacity-40",
          side === "sell" ? "bg-down text-fg" : "bg-pay text-bg",
        )}
      >
        {isWallet && !wallet?.connected ? "Connect wallet" : busy ? "Placing…" : `Place ${label.toLowerCase()}`}
      </button>
      <p className="text-center text-xs leading-relaxed text-faint">
        {walletStopBuy ? "Sign in to place a wallet breakout buy, or use Paper." : blurb}
        {!isWallet && side === "buy" ? ` Min $${MIN_ORDER_USD}.` : ""}
      </p>
    </div>
  );
}

/** Every open order on one coin: paper, on-chain wallet limits, and wallet stops. */
export function OrdersList({
  token,
  paper,
  wallet,
  stops,
  signedIn,
  onCancelPaper,
  onCancelAllPaper,
  onCancelWallet,
  onCancelStop,
  watched = [],
  onCancelWatched,
  onApproveWatched,
}: {
  token: Token;
  paper: PaperOrder[];
  wallet: { order: TriggerOrder; side: OrderSide; triggerPrice: number; sizeText: string }[];
  stops: WalletStop[];
  /** Watched wallet orders on this coin (all states; finished ones show under Recent). */
  watched?: WalletOrder[];
  signedIn: boolean;
  onCancelWatched?: (id: string) => void;
  onApproveWatched?: (order: WalletOrder) => void;
  onCancelPaper: (id: string) => void;
  onCancelAllPaper: () => void;
  onCancelWallet: (key: string) => void;
  onCancelStop: (id: string) => void;
}) {
  const open = paper.filter((order) => order.status === "open");
  const recent = paper.filter((order) => order.status !== "open").slice(0, 4);
  const armed = stops.filter((stop) => stop.state === "armed");
  const liveWatched = watched.filter((order) => order.status === "armed" || order.status === "triggered" || order.status === "sending");
  const doneWatched = watched.filter((order) => !liveWatched.includes(order)).slice(0, 4);
  if (!open.length && !recent.length && !wallet.length && !armed.length && !liveWatched.length && !doneWatched.length) return null;
  const at = (triggerPrice: number, metric: OrderMetric, target: number) =>
    metric === "mcap" ? `${money(target)} MC` : price(triggerPrice);
  return (
    <section aria-label="Orders on this coin" className="border-b border-line px-3 py-2.5">
      <div className="mb-1.5 flex items-center justify-between">
        <h3 className="text-sm font-semibold tracking-tight">Orders</h3>
        {open.length > 1 && signedIn ? (
          <button type="button" onClick={onCancelAllPaper} className="text-xs font-medium text-muted hover:text-fg">
            Cancel all paper
          </button>
        ) : null}
      </div>
      <ul className="space-y-1">
        {open.map((order) => (
          <OrderRow
            key={order.id}
            tone={order.side === "buy" ? "up" : order.kind === "stop" ? "down" : "up"}
            tag="Paper"
            label={orderLabel(order)}
            trigger={at(order.triggerPrice, order.metric, order.target)}
            move={distancePct(order.triggerPrice, token.price)}
            size={order.side === "buy" ? money(order.usd) : `${Math.round(order.fraction * 100)}% bag`}
            note={order.groupId ? "OCO" : order.expiresAt ? `till ${new Date(order.expiresAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""}
            onCancel={() => onCancelPaper(order.id)}
          />
        ))}
        {wallet.map((row) => (
          <OrderRow
            key={row.order.key}
            tone="up"
            tag="Wallet"
            label={row.side === "buy" ? "Limit buy" : "Take profit"}
            trigger={price(row.triggerPrice)}
            move={distancePct(row.triggerPrice, token.price)}
            size={row.sizeText}
            note="on-chain"
            onCancel={() => onCancelWallet(row.order.key)}
          />
        ))}
        {liveWatched.map((order) => {
          const label = walletOrderLabel(order);
          const hit = order.status === "triggered" || order.status === "sending";
          return (
            <OrderRow
              key={order.id}
              tone={order.side === "buy" || order.kind === "limit" ? "up" : "down"}
              tag="Wallet"
              label={label}
              trigger={order.trailPct ? `${price(order.triggerPrice)} (trail ${order.trailPct}%)` : at(order.triggerPrice, order.metric, order.target)}
              move={distancePct(order.triggerPrice, token.price)}
              size={order.side === "buy" ? `${+order.sol.toFixed(4)} SOL` : `${Math.round(order.fraction * 100)}% bag`}
              note={hit ? "hit · approve" : order.groupId ? "OCO · watched" : "watched 24/7"}
              action={
                hit && onApproveWatched ? (
                  <button
                    type="button"
                    disabled={order.status === "sending"}
                    onClick={() => onApproveWatched(order)}
                    className="h-7 shrink-0 rounded-full bg-hot px-3 text-[0.6875rem] font-semibold text-bg disabled:opacity-60"
                  >
                    {order.status === "sending" ? "Sending…" : "Approve"}
                  </button>
                ) : null
              }
              onCancel={() => onCancelWatched?.(order.id)}
            />
          );
        })}
        {armed.map((stop) => (
          <OrderRow
            key={stop.id}
            tone="down"
            tag="Wallet"
            label="Stop loss"
            trigger={at(stop.triggerPrice, stop.metric, stop.target)}
            move={distancePct(stop.triggerPrice, token.price)}
            size={`${Math.round(stop.fraction * 100)}% bag`}
            note="desk-watched"
            onCancel={() => onCancelStop(stop.id)}
          />
        ))}
      </ul>
      {recent.length || doneWatched.length ? (
        <ul className="mt-2 space-y-0.5 border-t border-line pt-2">
          {doneWatched.map((order) => (
            <li key={order.id} className="flex items-center gap-2 text-xs text-faint">
              <span className="min-w-0 flex-1 truncate">
                Wallet {walletOrderLabel(order).toLowerCase()} at {order.trailPct ? price(order.triggerPrice) : at(order.triggerPrice, order.metric, order.target)}
              </span>
              <span className={cn("font-medium", order.status === "filled" ? "text-up" : order.status === "missed" || order.status === "failed" ? "text-down" : "")}>
                {order.status === "filled"
                  ? order.signature
                    ? <a href={`https://solscan.io/tx/${order.signature}`} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">Sent{order.fillPrice ? ` at ${price(order.fillPrice)}` : ""}</a>
                    : "Sent"
                  : order.status === "missed"
                    ? `Missed: ${order.reason ?? ""}`
                    : order.status === "expired"
                      ? "Expired"
                      : order.reason === "cancelled by you"
                        ? "Cancelled"
                        : `Cancelled: ${order.reason ?? ""}`}
              </span>
            </li>
          ))}
          {recent.map((order) => (
            <li key={order.id} className="flex items-center gap-2 text-xs text-faint">
              <span className="min-w-0 flex-1 truncate">
                {orderLabel(order)} at {at(order.triggerPrice, order.metric, order.target)}
              </span>
              <span className={cn("font-medium", order.status === "filled" ? "text-up" : order.status === "failed" ? "text-down" : "")}>
                {order.status === "filled"
                  ? `Filled ${price(order.fillPrice ?? 0)}${order.side === "sell" && order.fillPnl != null ? ` · ${order.fillPnl >= 0 ? "+" : "-"}$${Math.abs(order.fillPnl).toFixed(2)}` : ""}`
                  : order.status === "failed"
                    ? `Failed: ${order.reason ?? ""}`
                    : order.status === "expired"
                      ? "Expired"
                      : order.reason === "cancelled by you"
                        ? "Cancelled"
                        : `Cancelled: ${order.reason ?? ""}`}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function OrderRow({
  tone,
  tag,
  label,
  trigger,
  move,
  size,
  note,
  action,
  onCancel,
}: {
  action?: ReactNode;
  tone: "up" | "down";
  tag: string;
  label: string;
  trigger: string;
  move: number;
  size: string;
  note: string;
  onCancel: () => void;
}) {
  return (
    <li className="flex items-center gap-2 rounded-xl bg-raise px-2.5 py-1.5">
      <span className={cn("h-6 w-1 shrink-0 rounded-full", tone === "up" ? "bg-up" : "bg-down")} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold">
          {label} <span className="font-normal text-faint">· {tag}</span>
        </span>
        <span className="block truncate text-[0.6875rem] tabular-nums text-muted">
          {trigger} <span className={move >= 0 ? "text-up" : "text-down"}>({pct(move)})</span> · {size}
          {note ? ` · ${note}` : ""}
        </span>
      </span>
      {action}
      <button
        type="button"
        onClick={onCancel}
        aria-label={`Cancel ${label.toLowerCase()} at ${trigger}`}
        className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-chip hover:text-fg"
      >
        <X className="size-4" />
      </button>
    </li>
  );
}

