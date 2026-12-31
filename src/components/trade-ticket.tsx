import { useEffect, useRef, useState } from "react";
import { ShareCardButton } from "@/components/share-card";
import { RugWarning } from "@/components/safety-badge";
import { Settings } from "lucide-react";
import { toast } from "sonner";
import type { Token } from "@/lib/market";
import type { Safety } from "@/lib/paper";
import { cn, money, price } from "@/lib/utils";
import { feeAccountStatus, PLATFORM_FEE_BPS, PLATFORM_FEE_LABEL } from "@/lib/jupiter";
import { OrderForm, type OrderMode, type PaperOrderInput, type WalletOrderInput } from "@/components/order-ticket";
import { RecurringForm, type RecurringInput } from "@/components/recurring-buys";
import { SwapPrefsControls, SwapStatusCard, swapFinished, type SwapPrefs, type SwapRun } from "@/components/swap-status";
import type { SwapPreview } from "@/lib/jupiter";
import { EvmSwapPanel } from "@/components/evm-swap-panel";
import { EVM_SWAPS_ON } from "@/lib/evm-swap";
import { isEvmChain } from "@/lib/chains";
import { curveAt, isPaperToken, quoteBuy, quoteSell } from "@/lib/coin-maker-core";
import { compactAmount, impactLevel, priorityLabel, slippageLabel, AUTO_SLIPPAGE } from "@/lib/swap-core";

/** The real-wallet side of the ticket, filled in by the desk. */
export type TicketLive = {
  connected: boolean;
  sol: number;
  solUsd: number;
  holding: number;
  busy: boolean;
  onConnect: () => void;
  onTrade: (side: "buy" | "sell", usd: number) => void;
  onBuySol?: (sol: number) => void;
  /** The swap in flight or just finished, for the status card. */
  run?: SwapRun | null;
  onRetry?: () => void;
  onDismiss?: () => void;
  /** Quote before signing: buy = SOL amount, sell = percent of the bag. */
  preview?: (side: "buy" | "sell", amount: number, signal: AbortSignal) => Promise<SwapPreview | null>;
  /** Slippage Auto works out for this coin at this dollar size. */
  autoSlippage?: (sizeUsd: number) => number;
  prefs?: SwapPrefs;
};

const DOLLAR_PRESETS = [10, 100, 500, 1000];
const SOL_PRESETS = [0.01, 0.1, 1, 10];
const SELL_PRESETS = [25, 50, 75, 100];

export function TradeTicket({
  token,
  venueLabel,
  venueHref,
  onSwap,
  onAlert,
  onCopy,
  paper,
  live,
  quick,
  onQuick,
  quickSizes,
  seedSol,
  preferPaper = false,
  orders,
}: {
  token: Token;
  venueLabel: string;
  venueHref: string;
  onSwap: (usd: number) => void;
  onAlert: (target: number) => void;
  onCopy: () => void;
  paper?: {
    on: boolean;
    cash: number;
    qty: number;
    tp: number | null;
    sl: number | null;
    safety: Safety | null;
    onBuy: (usd: number) => void;
    onSell: (fraction: number) => void;
    onStops: (tp: number | null, sl: number | null) => void;
    onCard: () => void;
  };
  live?: TicketLive;
  quick?: boolean;
  onQuick?: (on: boolean) => void;
  quickSizes?: number[];
  seedSol?: number | null;
  /** The first-trade guide is on: open on Paper instead of Wallet. */
  preferPaper?: boolean;
  orders?: {
    signedIn: boolean;
    onPaper: (input: PaperOrderInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
    onWallet: (input: WalletOrderInput) => Promise<boolean>;
    /** Buys on a schedule (Buy side only). */
    onRecurring?: (input: RecurringInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
  };
}) {
  const [picked, setMode] = useState<OrderMode | "recurring">("market");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  // Only buys repeat: on Sell the ticket falls back to Market.
  const modes = (["market", "limit", "stop", "recurring"] as const).filter((item) => item !== "recurring" || (side === "buy" && orders?.onRecurring));
  const mode = modes.includes(picked) ? picked : "market";
  const [amount, setAmount] = useState("");
  const [localQuick, setLocalQuick] = useState(false);
  const [gear, setGear] = useState(false);
  const [alertAt, setAlertAt] = useState("");
  const [fill, setFill] = useState<"wallet" | "paper">(token.chain === "solana" && !preferPaper ? "wallet" : "paper");
  const quickOn = quick ?? localQuick;
  const setQuick = (next: boolean) => {
    if (onQuick) onQuick(next);
    else setLocalQuick(next);
  };
  const buySizes = (quickSizes?.length === 4 ? quickSizes : DOLLAR_PRESETS).map((n) => Math.round(n));
  useEffect(() => {
    setFill(token.chain === "solana" && !preferPaper ? "wallet" : "paper");
    setAmount("");
    // preferPaper is read when the coin changes, so turning the guide off mid-ticket doesn't flip the switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token.id, token.chain]);
  useEffect(() => {
    if (!(seedSol && seedSol > 0) || token.chain !== "solana") return;
    setFill("wallet");
    setSide("buy");
    setAmount(trim(seedSol));
  }, [seedSol, token.id, token.chain]);

  const walletFill = fill === "wallet" && token.chain === "solana";
  // EVM wallet swaps (KyberSwap: Ethereum, Base, BNB, Arbitrum, Avalanche) have their own panel inside the ticket.
  const evmSwaps = EVM_SWAPS_ON && isEvmChain(token.chain);
  const evmWallet = fill === "wallet" && evmSwaps;
  const walletLive = walletFill && Boolean(live?.connected);
  // Whether real swaps will carry the platform fee. Null while unknown; the label only changes when
  // the fee account is known to be missing, so the trader is never told a fee is taken when it is not.
  const [feeOn, setFeeOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!walletLive) return;
    let alive = true;
    void feeAccountStatus().then((status) => {
      if (alive) setFeeOn(status.state === "ready" ? true : status.state === "unknown" ? null : false);
    });
    return () => {
      alive = false;
    };
  }, [walletLive]);
  const walletBuy = walletFill && side === "buy";
  const walletSell = walletFill && side === "sell";
  const raw = Number(amount);
  const solUsd = live?.solUsd ?? 0;
  const spend = walletSell
    ? raw > 0 && live && token.price > 0
      ? live.holding * token.price * Math.min(1, raw / 100)
      : 0
    : walletBuy
      ? raw > 0
        ? raw
        : 0
      : Number.isFinite(raw) && raw > 0
        ? raw
        : 0;
  const usdOut = walletBuy ? (solUsd > 0 && raw > 0 ? raw * solUsd : 0) : spend;
  const qtyOut = token.price > 0 && (walletBuy ? usdOut : spend) > 0 ? (walletBuy ? usdOut : spend) / token.price : 0;
  // Coins made on MemeTrack fill along their curve, so the size itself moves the price.
  const made = isPaperToken(token);
  const curve = made && token.price > 0 ? curveAt(token.price, token.marketCap / token.price) : null;
  const madeQuote = curve && spend > 0 ? (side === "buy" ? quoteBuy(curve, spend) : quoteSell(curve, Math.min(qtyOut, paper?.qty ?? 0))) : null;
  const presets = walletSell ? SELL_PRESETS : walletBuy ? SOL_PRESETS : buySizes;

  // Live quote for wallet swaps, so the trader sees what they get before the wallet pops up.
  const [quote, setQuote] = useState<{ key: string; result: SwapPreview | null } | null>(null);
  const [quoting, setQuoting] = useState(false);
  // The desk passes a new function every render; keep the latest in a ref so the quote only
  // refetches when the coin, side, amount or slippage changes.
  const previewRef = useRef(live?.preview);
  previewRef.current = live?.preview;
  const previewFn = Boolean(live?.preview);
  const quoteKey = walletLive && raw > 0 && mode === "market" ? `${token.id}:${side}:${raw}` : "";
  useEffect(() => {
    if (!quoteKey || !previewFn) {
      setQuote(null);
      setQuoting(false);
      return;
    }
    const ctrl = new AbortController();
    setQuoting(true);
    const timer = window.setTimeout(() => {
      const fetchQuote = previewRef.current;
      if (!fetchQuote) return;
      void fetchQuote(side, raw, ctrl.signal)
        .then((result) => {
          if (!ctrl.signal.aborted) setQuote({ key: quoteKey, result });
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setQuoting(false);
        });
    }, 450);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteKey, previewFn, live?.prefs?.slippage]);
  const shown = quote && quote.key === quoteKey ? quote.result : null;
  const impact = shown?.ok ? shown.view.impactPct : 0;
  const level = impactLevel(impact);
  // A big price impact needs a second press, so a thin pool can't eat a fat-fingered size.
  const [impactOk, setImpactOk] = useState("");
  const needsImpactOk = walletFill && level === "high" && impactOk !== quoteKey;
  const impactArmed = walletFill && level === "high" && impactOk === quoteKey;
  const run = live?.run && live.run.tokenId === token.id ? live.run : null;
  const autoBps = live?.autoSlippage && (usdOut > 0 || spend > 0) ? live.autoSlippage(walletBuy ? usdOut : spend) : live?.autoSlippage?.(0);

  const goRef = useRef<(which: "buy" | "sell", next: number) => void>(() => {});
  goRef.current = (which, next) => {
    if (!(next > 0)) return;
    if (walletFill) {
      if (!live?.connected) {
        live?.onConnect();
        return;
      }
      if (which === "buy") {
        if (next > live.sol + 0.000001) {
          toast("Not enough SOL in the active wallet");
          return;
        }
        if (live.onBuySol) live.onBuySol(next);
        else if (solUsd > 0) live.onTrade("buy", next * solUsd);
        else toast("SOL price is still loading");
        return;
      }
      if (!(live.holding > 0) || !(token.price > 0)) {
        toast("No tokens in this wallet to sell");
        return;
      }
      live.onTrade("sell", live.holding * token.price * Math.min(1, next / 100));
      return;
    }
    if (which === "sell") {
      if (!paper?.on) {
        toast("Turn on paper, or switch this fill to Wallet");
        return;
      }
      if (!(paper.qty > 0) || !(token.price > 0)) {
        toast("No paper position to sell");
        return;
      }
      paper.onSell(Math.min(1, next / (paper.qty * token.price)));
      return;
    }
    if (paper?.on) paper.onBuy(next);
    else if (made) toast("Turn on paper trade in Settings to trade this coin");
    else if (token.chain === "solana") onSwap(next);
    else window.open(venueHref, "_blank", "noopener,noreferrer");
  };

  function apply(next: number, forced?: "buy" | "sell") {
    const which = forced ?? side;
    setAmount(trim(next));
    if (forced) setSide(forced);
    if (!quickOn && !forced) return;
    goRef.current(which, next);
  }

  function confirm() {
    if (walletFill && !live?.connected) {
      live?.onConnect();
      return;
    }
    if (!(raw > 0)) return;
    if (needsImpactOk) {
      setImpactOk(quoteKey);
      toast(`Price impact is ${impact.toFixed(1)}%`, { description: "Press Confirm to send it anyway, or use a smaller size." });
      return;
    }
    goRef.current(side, raw);
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "b" || event.key === "B") setSide("buy");
      else if (event.key === "s" || event.key === "S") setSide("sell");
      const index = Number(event.key) - 1;
      if (index >= 0 && index < presets.length) {
        event.preventDefault();
        const next = presets[index];
        setAmount(trim(next));
        if (quickOn) goRef.current(side, next);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [presets, quickOn, side]);

  const action =
    walletFill && !live?.connected
      ? "Connect wallet"
      : live?.busy
        ? run && !swapFinished(run) && run.stage === "sign"
          ? "Approve in wallet…"
          : "Sending…"
        : impactArmed && raw > 0
          ? `Confirm ${side === "buy" ? "buy" : "sell"} at ${impact.toFixed(1)}% impact`
          : side === "buy"
            ? "Buy"
            : "Sell";
  const prefs = live?.prefs;

  return (
    <div data-tour-target="ticket" className="shrink-0 border-b border-line p-3">
      <div className="mb-2 flex items-center justify-between text-xs text-faint">
        <span>MC {money(token.marketCap)}</span>
        <span>Liq {money(token.liquidity)}</span>
      </div>
      <div className="flex items-center gap-2">
        <div className="grid h-11 flex-1 grid-cols-2 rounded-xl border border-line bg-raise p-1">
          <button type="button" aria-pressed={side === "buy"} onClick={() => { setSide("buy"); setAmount(""); }} className={cn("rounded-lg text-sm font-semibold", side === "buy" ? "bg-up text-bg shadow-sm" : "text-muted hover:text-fg")}>
            Buy
          </button>
          <button type="button" aria-pressed={side === "sell"} onClick={() => { setSide("sell"); setAmount(""); }} className={cn("rounded-lg text-sm font-semibold", side === "sell" ? "bg-down text-bg shadow-sm" : "text-muted hover:text-fg")}>
            Sell
          </button>
        </div>
        <button
          type="button"
          aria-pressed={quickOn}
          title="Size chips trade immediately"
          onClick={() => setQuick(!quickOn)}
          className={cn("h-11 rounded-xl border px-3 text-xs font-semibold", quickOn ? "border-up/40 bg-up/15 text-up" : "border-line bg-raise text-muted hover:text-fg")}
        >
          Quick
        </button>
        <button
          type="button"
          aria-label="Order settings"
          aria-expanded={gear}
          onClick={() => setGear((open) => !open)}
          className={cn("grid size-11 place-items-center rounded-xl border", gear ? "border-fg bg-fg text-bg" : "border-line bg-raise text-muted hover:text-fg")}
        >
          <Settings aria-hidden className="size-4" />
        </button>
      </div>

      {token.chain === "solana" || evmSwaps ? (
        <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl border border-line p-1">
          <button type="button" aria-pressed={fill === "wallet"} onClick={() => setFill("wallet")} className={cn("h-8 rounded-lg text-xs font-semibold", fill === "wallet" ? "bg-pay/15 text-pay ring-1 ring-inset ring-pay/40" : "text-muted hover:bg-raise hover:text-fg")}>
            Wallet
          </button>
          <button type="button" aria-pressed={fill === "paper"} onClick={() => setFill("paper")} className={cn("h-8 rounded-lg text-xs font-semibold", fill === "paper" ? "bg-fg/10 text-fg ring-1 ring-inset ring-fg/30" : "text-muted hover:bg-raise hover:text-fg")}>
            Paper
          </button>
        </div>
      ) : null}

      {orders && !evmWallet ? (
        <div role="tablist" aria-label="Order type" className="mt-2 flex gap-1">
          {modes.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={mode === item}
              onClick={() => setMode(item)}
              className={cn(
                "h-8 flex-1 rounded-lg text-xs font-semibold",
                mode === item ? "bg-chip text-fg ring-1 ring-inset ring-faint/40" : "text-muted hover:bg-raise hover:text-fg",
              )}
            >
              {item === "market" ? "Market" : item === "recurring" ? "Recurring" : item === "limit" ? (side === "sell" ? "Take profit" : "Limit") : side === "sell" ? "Stop loss" : "Breakout"}
            </button>
          ))}
        </div>
      ) : null}

      {evmWallet ? (
        <EvmSwapPanel token={token} side={side} quick={quickOn} />
      ) : orders?.onRecurring && mode === "recurring" ? (
        <RecurringForm
          token={token}
          fill={walletFill ? "wallet" : "paper"}
          signedIn={orders.signedIn}
          paperOn={paper?.on ?? false}
          wallet={live ? { connected: live.connected, onConnect: live.onConnect } : undefined}
          onCreate={orders.onRecurring}
        />
      ) : orders && mode !== "market" && mode !== "recurring" ? (
        <OrderForm
          token={token}
          side={side}
          kind={mode}
          fill={walletFill ? "wallet" : "paper"}
          signedIn={orders.signedIn}
          paper={paper ? { on: paper.on, cash: paper.cash, qty: paper.qty } : undefined}
          wallet={live ? { connected: live.connected, sol: live.sol, solUsd: live.solUsd, holding: live.holding, onConnect: live.onConnect } : undefined}
          onPaper={orders.onPaper}
          onWallet={orders.onWallet}
        />
      ) : (
      <>
      <label className="mt-2 flex items-center rounded-2xl border border-line bg-raise px-4 py-4 focus-within:border-faint">
        {walletSell || walletBuy ? null : <span className="text-3xl font-medium tabular-nums text-faint">$</span>}
        <input
          value={amount}
          onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, "").slice(0, 12))}
          inputMode="decimal"
          placeholder="0"
          aria-label={walletSell ? "Percent of the bag to sell" : walletBuy ? "Order amount in SOL" : "Order amount in dollars"}
          className="w-full min-w-0 bg-transparent text-3xl font-medium tracking-tight tabular-nums text-fg outline-none placeholder:text-faint focus-visible:shadow-none"
        />
        <span className="shrink-0 text-sm text-faint">
          {walletBuy ? "SOL" : amount === "" ? (walletSell ? "%" : "Enter amount") : walletSell ? "%" : ""}
        </span>
      </label>

      <div className="mt-2 grid grid-cols-4 gap-2">
        {presets.map((preset) => (
          <button key={preset} type="button" onClick={() => apply(preset)} className="h-10 rounded-xl border border-line bg-raise text-sm font-medium tabular-nums text-fg hover:border-faint hover:bg-chip">
            {walletSell ? `${preset}%` : walletBuy ? String(preset) : `$${preset >= 1000 ? preset.toLocaleString() : preset}`}
          </button>
        ))}
      </div>
      {walletBuy && live?.connected && live.sol > 0 ? (
        <div className="mt-2 grid grid-cols-3 gap-2">
          {[0.25, 0.5, 0.9].map((fraction) => (
            <button
              key={fraction}
              type="button"
              onClick={() => apply(Math.max(0.001, Math.floor(live.sol * fraction * 1000) / 1000))}
              className="h-8 rounded-lg border border-line/70 text-xs font-medium text-muted hover:bg-raise hover:text-fg"
            >
              {Math.round(fraction * 100)}% SOL
            </button>
          ))}
        </div>
      ) : null}
      {!walletFill && paper?.on && side === "buy" ? (
        <div className="mt-2 grid grid-cols-3 gap-2">
          {[0.25, 0.5, 1].map((fraction) => (
            <button key={fraction} type="button" onClick={() => apply(Math.max(1, Math.floor(paper.cash * fraction)))} className="h-8 rounded-lg border border-line/70 text-xs font-medium text-muted hover:bg-raise hover:text-fg">
              {fraction * 100}% cash
            </button>
          ))}
        </div>
      ) : null}
      {!walletFill && paper?.on && side === "sell" && paper.qty > 0 && token.price > 0 ? (
        <div className="mt-2 grid grid-cols-3 gap-2">
          {[0.25, 0.5, 1].map((fraction) => (
            <button
              key={fraction}
              type="button"
              onClick={() => {
                const usd = Math.max(1, Math.floor(paper.qty * token.price * fraction));
                setAmount(String(usd));
                if (quickOn) paper.onSell(fraction);
              }}
              className="h-8 rounded-lg border border-line/70 text-xs font-medium text-muted hover:bg-raise hover:text-fg"
            >
              {fraction === 1 ? "All" : `${fraction * 100}%`}
            </button>
          ))}
        </div>
      ) : null}

      <p className="px-1 pt-2 text-sm tabular-nums text-faint">
        {walletBuy ? (usdOut > 0 ? `≈ ${money(usdOut)}` : solUsd > 0 ? "$0" : "SOL price loading") : walletSell && spend > 0 ? `≈ ${money(spend)}` : `$${spend ? spend.toLocaleString(undefined, { maximumFractionDigits: 2 }) : "0"}`}
      </p>
      {qtyOut > 0 && !made && !(walletLive && quoteKey && previewFn) ? (
        <p className="px-1 text-xs tabular-nums text-muted">
          ≈ {qtyOut < 1 ? qtyOut.toPrecision(3) : qtyOut.toFixed(2)} {token.symbol}
          {walletFill && live && live.holding > 0 ? ` · bag ${live.holding < 1 ? live.holding.toPrecision(3) : live.holding.toFixed(2)}` : ""}
        </p>
      ) : null}

      {madeQuote ? (
        <p className="px-1 text-xs tabular-nums text-muted" aria-live="polite">
          {madeQuote.ok ? (
            <>
              You get about {side === "buy" ? `${compactAmount(madeQuote.qty)} ${token.symbol}` : money(madeQuote.usd)}. Moves the price{" "}
              <span className={madeQuote.impactPct >= 10 ? "font-semibold text-down" : ""}>{madeQuote.impactPct < 0.1 ? "<0.1" : madeQuote.impactPct.toFixed(1)}%</span>.
            </>
          ) : side === "buy" ? (
            "That's more than what's left of the supply."
          ) : (
            "You don't hold any yet."
          )}
        </p>
      ) : null}

      {walletLive && quoteKey ? (
        <div className="mt-2 rounded-xl border border-line/70 px-3 py-2 text-xs tabular-nums" aria-live="polite">
          {shown?.ok ? (
            <>
              <div className="flex justify-between gap-2">
                <span className="text-faint">You get about</span>
                <span className="font-semibold text-fg">
                  {walletBuy ? `${compactAmount(shown.view.out)} ${token.symbol}` : `${shown.view.out.toFixed(4)} SOL`}
                </span>
              </div>
              <div className="mt-1 flex justify-between gap-2">
                <span className="text-faint">At least ({slippageLabel(shown.slippageBps)} slippage)</span>
                <span className="text-muted">{walletBuy ? compactAmount(shown.view.minOut) : shown.view.minOut.toFixed(4)}</span>
              </div>
              <div className="mt-1 flex justify-between gap-2">
                <span className="text-faint">Price impact</span>
                <span className={cn(level === "high" ? "font-semibold text-down" : level === "warn" ? "text-hot" : "text-muted")}>
                  {impact < 0.01 ? "<0.01" : impact.toFixed(2)}%
                </span>
              </div>
              {shown.view.route.length ? (
                <div className="mt-1 flex justify-between gap-2">
                  <span className="text-faint">Route</span>
                  <span className="truncate text-muted">{shown.view.route.slice(0, 3).join(" → ")}</span>
                </div>
              ) : null}
              {level !== "ok" ? (
                <p className={cn("mt-1.5 leading-relaxed", level === "high" ? "text-down" : "text-hot")}>
                  {level === "high" ? "This size moves the price a lot in this pool. You'll pay much more than the chart shows." : "This size moves the price. A smaller size fills closer to the chart."}
                </p>
              ) : null}
            </>
          ) : shown && !shown.ok ? (
            <p className="leading-relaxed text-down">
              <span className="font-semibold">{shown.error.title}.</span> <span className="text-muted">{shown.error.detail}</span>
            </p>
          ) : (
            <p className="text-faint">{quoting ? "Getting the best price…" : "Enter an amount to see a quote"}</p>
          )}
        </div>
      ) : null}

      <RugWarning token={token} side={side} />
      <button
        type="button"
        onClick={confirm}
        disabled={live?.busy || (!(walletFill && !live?.connected) && !(spend > 0 || (walletBuy && raw > 0) || (walletSell && raw > 0)))}
        className={cn(
          "mt-3 h-12 w-full rounded-xl text-[0.9375rem] font-semibold shadow-sm hover:brightness-105 disabled:opacity-40",
          impactArmed && raw > 0 && live?.connected && !live.busy
            ? "bg-hot text-bg"
            : side === "sell" && !(walletFill && !live?.connected)
              ? "bg-down text-bg"
              : "bg-pay text-bg",
        )}
      >
        {quickOn && live?.connected ? `Quick ${action.toLowerCase()}` : action}
      </button>
      {run ? <SwapStatusCard run={run} onRetry={live?.onRetry} onDismiss={live?.onDismiss} className="mt-3" /> : null}
      {walletFill && live?.connected && prefs ? (
        <button
          type="button"
          onClick={() => setGear((open) => !open)}
          aria-expanded={gear}
          className="mt-2 flex w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-lg px-1 py-1 text-xs text-faint hover:bg-raise hover:text-fg"
        >
          <span>
            Slippage <span className="font-semibold text-muted">{prefs.slippage === AUTO_SLIPPAGE ? `Auto${autoBps ? ` ${slippageLabel(autoBps)}` : ""}` : slippageLabel(prefs.slippage)}</span>
          </span>
          <span aria-hidden>·</span>
          <span>
            Priority <span className="font-semibold text-muted">{priorityLabel(prefs.priority)}</span>
          </span>
          <span aria-hidden>·</span>
          <span>{feeOn === false || PLATFORM_FEE_BPS <= 0 ? "no platform fee" : `${PLATFORM_FEE_LABEL} fee`}</span>
          <span aria-hidden>·</span>
          <span className="tabular-nums">{live.sol.toFixed(3)} SOL</span>
        </button>
      ) : null}
      <p className="mt-1 text-center text-xs leading-relaxed text-faint">
        {walletFill
          ? live?.connected
            ? prefs
              ? ""
              : `${feeOn === false || PLATFORM_FEE_BPS <= 0 ? "no platform fee" : `${PLATFORM_FEE_LABEL} fee in SOL`} · ${live.sol.toFixed(3)} SOL.`
            : "Connect a wallet to buy and sell this coin here."
          : paper?.on
            ? `Paper cash ${money(paper.cash)}. Nothing is charged.`
            : made
              ? "Turn on paper trade in Settings to trade this coin."
              : `Opens ${venueLabel}. Nothing is charged.`}
        {quickOn ? " Presets trade immediately." : " Presets only fill the box."}
      </p>
      {paper?.safety && paper.safety.reasons.length > 0 && !walletFill ? (
        <p className="mt-1 text-center text-xs text-muted">{paper.safety.reasons.join(" · ")}. Buy is still open.</p>
      ) : null}
      </>
      )}

      {gear ? (
        <div className="mt-3 space-y-2.5 rounded-2xl border border-line bg-raise p-3">
          {prefs ? <SwapPrefsControls prefs={prefs} autoBps={autoBps} compact /> : null}
          {!walletFill && paper?.on && paper.qty > 0 ? (
            <div className="flex flex-wrap gap-1">
              <ShareCardButton
                target={{ kind: "position", tokenId: token.id, symbol: token.symbol }}
                fallback={paper.onCard}
                label="PnL card"
                className="h-9 rounded-xl border-0 bg-panel hover:bg-chip"
              />
            </div>
          ) : null}
          {made ? null : (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const target = Number(alertAt);
              if (target > 0) onAlert(target);
            }}
          >
            <input value={alertAt} onChange={(event) => setAlertAt(event.target.value)} inputMode="decimal" placeholder="Price or MC" className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-panel px-3 text-sm outline-none placeholder:text-faint" />
            <button type="submit" className="h-10 rounded-xl bg-fg px-3.5 text-xs font-semibold text-bg hover:opacity-90">
              Arm
            </button>
          </form>
          )}
          <div className={cn("flex gap-2", made && "hidden")}>
            <a href={venueHref} target="_blank" rel="noreferrer" className="grid h-10 flex-1 place-items-center rounded-xl border border-line bg-panel text-sm font-medium hover:bg-chip">
              Open {venueLabel}
            </a>
            <button type="button" onClick={onCopy} className="h-10 flex-1 rounded-xl border border-line bg-panel text-sm font-medium hover:bg-chip">
              Copy CA
            </button>
          </div>
          <p className="text-xs text-faint">Now {price(token.price)}. Keys 1–4 hit the size chips.{made ? "" : " Wallet swaps are non-custodial."}</p>
        </div>
      ) : null}
    </div>
  );
}

function trim(value: number) {
  if (value >= 100) return String(Math.round(value));
  return String(Number(value.toFixed(4)));
}
