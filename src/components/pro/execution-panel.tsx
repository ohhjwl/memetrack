import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/controls";
import { EvmSwapPanel } from "@/components/evm-swap-panel";
import { OrderForm, type PaperOrderInput, type WalletOrderInput } from "@/components/order-ticket";
import { chip, GoButton, NumberField, Row, Tabs } from "@/components/pro/pro-parts";
import { RecurringForm, type RecurringInput } from "@/components/recurring-buys";
import { RugWarning } from "@/components/safety-badge";
import { SwapStatusCard, type SwapPrefs } from "@/components/swap-status";
import type { TicketLive } from "@/components/trade-ticket";
import { SIGN_IN_PATH } from "@/lib/auth/gates";
import { bracketLegs, bracketOutcome, bracketProblem, DEFAULT_BRACKET, leftover, MAX_TIERS, type Bracket } from "@/lib/bracket-core";
import { chainLabel, isEvmChain } from "@/lib/chains";
import { tradeDepth } from "@/lib/coin-detail-core";
import { isPaperToken } from "@/lib/coin-maker-core";
import type { ProFill } from "@/lib/desk-mode-core";
import { EVM_SWAPS_ON } from "@/lib/evm-swap";
import { DCA_EVERY, DCA_FOR, dcaProblem, dcaTurns, type DcaPlan } from "@/lib/fast-dca-core";
import { cleanTip, JITO_TIPS, MAX_JITO_TIP } from "@/lib/jito-core";
import { PLATFORM_FEE_BPS, PLATFORM_FEE_LABEL, feeAccountStatus } from "@/lib/jupiter";
import type { Token } from "@/lib/market";
import { parseAmount } from "@/lib/orders-core";
import { defaultSnipeRule, type SnipeVenue } from "@/lib/sniper-core";
import type { Sniper } from "@/lib/sniper-client";
import { AUTO_SLIPPAGE, compactAmount, impactLevel, parsePrioritySol, parseSlippagePercent, priorityLabel, slippageLabel } from "@/lib/swap-core";
import type { FastDca } from "@/lib/use-fast-dca";
import { useSwapQuote } from "@/lib/use-swap-quote";
import { cn, money, price } from "@/lib/utils";

export type ExecTab = "market" | "limit" | "exits" | "dca" | "sniper";
const TABS: { id: ExecTab; label: string }[] = [
  { id: "market", label: "Market" },
  { id: "limit", label: "Limit" },
  { id: "exits", label: "TP / SL" },
  { id: "dca", label: "DCA" },
  { id: "sniper", label: "Sniper" },
];

const SOL_PRESETS = [0.1, 0.5, 1, 5];
const SELL_PRESETS = [25, 50, 75, 100];

type Done = { ok: true } | { ok: false; reason: string };

export type ExecProps = {
  token: Token;
  tab: ExecTab;
  onTab: (tab: ExecTab) => void;
  fill: ProFill;
  onFill: (fill: ProFill) => void;
  signedIn: boolean;
  live: TicketLive;
  /** `avg`: average entry price of each bag, 0 when unknown. */
  paper: { on: boolean; cash: number; qty: number; avg: number; onEnable: () => void; onBuy: (usd: number) => boolean; onSell: (fraction: number) => void };
  walletAvg: number;
  /** One click trading: a preset trades straight away. Same setting as Lite's Quick. */
  quick: boolean;
  onQuick: (on: boolean) => void;
  quickSizes: number[];
  jito: { on: boolean; tip: number; onChange: (patch: { jito?: boolean; jitoTip?: number }) => void };
  orders: {
    onPaper: (input: PaperOrderInput) => Promise<Done>;
    onWallet: (input: WalletOrderInput) => Promise<boolean>;
    onRecurring: (input: RecurringInput) => Promise<Done>;
    /** `size` 0 = put the exits on what's already held. */
    onBracket: (fill: ProFill, bracket: Bracket, size: number, entry: number) => Promise<Done>;
  };
  dca: FastDca;
  sniper: Sniper;
  onSniperDesk: () => void;
};

/** The right-hand column of the terminal: one tab per kind of order, one Paper / Wallet switch over all of them. */
export function ExecutionPanel(props: ExecProps) {
  const { token, tab, onTab, live, paper } = props;
  const made = isPaperToken(token);
  const evm = isEvmChain(token.chain);
  const walletOk = token.chain === "solana" || (evm && EVM_SWAPS_ON);
  const fill: ProFill = walletOk || tab === "sniper" ? props.fill : "paper";
  const evmWallet = fill === "wallet" && evm;
  const run = live.run && live.run.tokenId === token.id ? live.run : null;
  const inner = { ...props, fill };

  return (
    <section aria-label="Trade" data-tour-target="ticket" className="flex min-h-0 flex-1 flex-col bg-panel">
      <div className="flex shrink-0 items-center gap-2 border-b border-line p-2">
        <div role="group" aria-label="Trade with" className="grid h-8 flex-1 grid-cols-2 rounded bg-raise p-0.5">
          {(["paper", "wallet"] as const).map((id) => (
            <button key={id} type="button" aria-pressed={fill === id} disabled={id === "wallet" && !walletOk && tab !== "sniper"} onClick={() => props.onFill(id)} className={cn("rounded text-xs font-semibold disabled:opacity-40", fill === id ? "bg-chip text-fg" : "text-muted hover:text-fg")}>
              {id === "paper" ? "Paper" : "Wallet"}
            </button>
          ))}
        </div>
        <span className="shrink-0 text-xs tabular-nums text-muted">{fill === "paper" ? money(paper.cash) : live.connected ? `${live.sol.toFixed(3)} SOL` : "Not connected"}</span>
      </div>
      <Tabs label="Order type" tabs={TABS} value={tab} onChange={onTab} />
      <div role="tabpanel" aria-label={TABS.find((row) => row.id === tab)?.label} className="min-h-0 flex-1 overflow-y-auto p-3">
        {fill === "paper" && !paper.on ? (
          <Notice text="Paper trading is off." action="Turn it on" onClick={paper.onEnable} />
        ) : tab === "sniper" ? (
          <SniperTab {...inner} />
        ) : tab === "market" ? (
          <MarketTab key={`${token.id}:${fill}`} {...inner} />
        ) : made ? (
          <p className="text-sm text-muted">Coins made on MemeTrack only trade at market for now.</p>
        ) : evmWallet ? (
          <p className="text-sm leading-relaxed text-muted">On {chainLabel(token.chain)}, a wallet can only trade at market here. These orders work on Paper, or with a Solana coin.</p>
        ) : tab === "dca" ? (
          <DcaTab key={token.id} {...inner} />
        ) : !props.signedIn && !(tab === "limit" && fill === "wallet") ? (
          <SignIn text="Sign in so these orders keep running after you close MemeTrack." />
        ) : tab === "limit" ? (
          <LimitTab {...inner} />
        ) : (
          <ExitsTab key={`${token.id}:${fill}`} {...inner} />
        )}
        {run && tab !== "market" && fill === "wallet" ? <SwapStatusCard run={run} onRetry={live.onRetry} onDismiss={live.onDismiss} className="mt-3" /> : null}
      </div>
    </section>
  );
}

function Notice({ text, action, onClick }: { text: string; action: string; onClick: () => void }) {
  return (
    <div className="space-y-2 text-sm text-muted">
      <p>{text}</p>
      <button type="button" onClick={onClick} className="h-9 rounded bg-fg px-3 text-xs font-semibold text-bg">
        {action}
      </button>
    </div>
  );
}

function SignIn({ text }: { text: string }) {
  return (
    <div className="space-y-2 text-sm leading-relaxed text-muted">
      <p>{text}</p>
      <a href={SIGN_IN_PATH} className="inline-grid h-9 place-items-center rounded bg-fg px-3 text-xs font-semibold text-bg">
        Sign in
      </a>
    </div>
  );
}

function SideSwitch({ side, onSide }: { side: "buy" | "sell"; onSide: (side: "buy" | "sell") => void }) {
  return (
    <div role="group" aria-label="Side" className="grid h-9 grid-cols-2 rounded bg-raise p-0.5">
      <button type="button" aria-pressed={side === "buy"} onClick={() => onSide("buy")} className={cn("rounded text-sm font-semibold", side === "buy" ? "bg-up/15 text-up shadow-[inset_0_0_0_1px_var(--color-up)]" : "text-muted hover:text-fg")}>
        Buy
      </button>
      <button type="button" aria-pressed={side === "sell"} onClick={() => onSide("sell")} className={cn("rounded text-sm font-semibold", side === "sell" ? "bg-down/15 text-down shadow-[inset_0_0_0_1px_var(--color-down)]" : "text-muted hover:text-fg")}>
        Sell
      </button>
    </div>
  );
}

/* ---------- Market ---------- */

function MarketTab({ token, fill, live, paper, quick, onQuick, quickSizes, jito }: ExecProps) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [agreed, setAgreed] = useState("");
  const [feeOn, setFeeOn] = useState(true);
  const wallet = fill === "wallet";
  const raw = Number(amount) || 0;
  const held = wallet ? live.holding : paper.qty;
  const usd = side === "sell" ? (held * token.price * Math.min(100, raw)) / 100 : wallet ? raw * live.solUsd : raw;
  const presets = side === "sell" ? SELL_PRESETS : wallet ? SOL_PRESETS : quickSizes;
  const unit = side === "sell" ? "%" : wallet ? "SOL" : "$";
  const quoteKey = wallet && live.connected && raw > 0 && token.chain === "solana" ? `${token.id}:${side}:${raw}` : "";
  const { quote, quoting } = useSwapQuote(live, quoteKey, side, raw);
  const impact = quote?.ok ? quote.view.impactPct : wallet ? 0 : (tradeDepth(token.liquidity, [usd])[0]?.cost ?? 0) * 100;
  const level = impactLevel(impact);
  const askTwice = wallet && level === "high" && agreed !== quoteKey;
  const run = live.run && live.run.tokenId === token.id ? live.run : null;

  useEffect(() => {
    if (!wallet || !live.connected) return;
    let alive = true;
    void feeAccountStatus().then((status) => alive && setFeeOn(status.state === "ready" || status.state === "unknown"));
    return () => {
      alive = false;
    };
  }, [wallet, live.connected]);

  if (wallet && isEvmChain(token.chain))
    return (
      <>
        <SideSwitch side={side} onSide={setSide} />
        <EvmSwapPanel token={token} side={side} quick={quick} />
      </>
    );

  function send(which: "buy" | "sell", size: number) {
    if (!(size > 0)) return;
    if (wallet) {
      if (!live.connected) return live.onConnect();
      if (which === "buy") {
        if (size > live.sol) return void toast("Not enough SOL in the active wallet");
        live.onBuySol?.(size);
      } else if (!(live.holding > 0)) toast("No tokens in this wallet to sell");
      else live.onTrade("sell", (live.holding * token.price * Math.min(100, size)) / 100);
    } else if (which === "buy") paper.onBuy(size);
    else if (!(paper.qty > 0)) toast("No paper position to sell");
    else paper.onSell(Math.min(1, size / 100));
  }

  return (
    <div className="space-y-3">
      <SideSwitch
        side={side}
        onSide={(next) => {
          setSide(next);
          setAmount("");
        }}
      />
      <div className="flex items-center gap-2">
        <label className="flex h-11 min-w-0 flex-1 items-center rounded border border-line bg-raise px-3 focus-within:border-faint">
          <input
            value={amount}
            inputMode="decimal"
            placeholder="0"
            aria-label={side === "sell" ? "Percent of the bag to sell" : `Amount in ${wallet ? "SOL" : "dollars"}`}
            onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, "").slice(0, 12))}
            className="w-full min-w-0 bg-transparent text-lg font-semibold tabular-nums outline-none placeholder:text-faint focus-visible:shadow-none"
          />
          <span className="text-sm text-faint">{unit}</span>
        </label>
        <button type="button" aria-pressed={quick} title="Presets trade straight away" onClick={() => onQuick(!quick)} className={cn("h-11 shrink-0 rounded px-3 text-xs font-semibold", quick ? "bg-up/15 text-up ring-1 ring-inset ring-up/40" : "bg-raise text-muted hover:text-fg")}>
          1-click
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {presets.map((n) => (
          <button
            key={n}
            type="button"
            disabled={live.busy && wallet}
            onClick={() => {
              setAmount(String(n));
              if (quick) send(side, n);
            }}
            className={cn("h-8 rounded border text-xs font-semibold tabular-nums disabled:opacity-40", side === "buy" ? "border-line hover:border-up hover:text-up" : "border-line hover:border-down hover:text-down")}
          >
            {side === "sell" ? `${n}%` : wallet ? n : `$${n.toLocaleString()}`}
          </button>
        ))}
      </div>

      <div className="space-y-1" aria-live="polite">
        {side === "sell" ? <Row label="You hold">{held > 0 ? `${compactAmount(held)} ${token.symbol} (${money(held * token.price)})` : "None"}</Row> : null}
        {raw > 0 && usd > 0 ? <Row label="Size">{money(usd)}</Row> : null}
        {quoteKey ? (
          quote?.ok ? (
            <>
              <Row label="You get about">{side === "buy" ? `${compactAmount(quote.view.out)} ${token.symbol}` : `${quote.view.out.toFixed(4)} SOL`}</Row>
              <Row label="At least">{side === "buy" ? compactAmount(quote.view.minOut) : `${quote.view.minOut.toFixed(4)} SOL`}</Row>
            </>
          ) : quote ? (
            <p className="text-xs text-down">
              {quote.error.title}. {quote.error.detail}
            </p>
          ) : (
            <p className="text-xs text-faint">{quoting ? "Getting the best price…" : "No quote yet"}</p>
          )
        ) : raw > 0 && side === "buy" && token.price > 0 ? (
          <Row label="You get about">
            {compactAmount(usd / token.price)} {token.symbol}
          </Row>
        ) : null}
        {impact > 0 ? (
          <Row label={wallet ? "Price impact" : "Price impact in a real pool"}>
            <span className={level === "high" ? "font-semibold text-down" : level === "warn" ? "text-hot" : ""}>{impact < 0.01 ? "<0.01" : impact.toFixed(2)}%</span>
          </Row>
        ) : null}
      </div>
      <RugWarning token={token} side={side} className="mt-0" />
      <GoButton
        tone={wallet && !live.connected ? "up" : askTwice && raw > 0 ? "warn" : side === "buy" ? "up" : "down"}
        disabled={wallet ? live.busy || (live.connected && !(raw > 0)) : !(raw > 0)}
        onClick={() => {
          if (wallet && !live.connected) return live.onConnect();
          if (askTwice) return setAgreed(quoteKey);
          send(side, raw);
        }}
      >
        {wallet && !live.connected ? "Connect wallet" : wallet && live.busy ? "Working…" : askTwice && raw > 0 ? `${impact.toFixed(1)}% price impact. Press to continue` : `${side === "buy" ? "Buy" : "Sell"} ${token.symbol}${wallet ? "" : " on paper"}`}
      </GoButton>
      {run && wallet ? <SwapStatusCard run={run} onRetry={live.onRetry} onDismiss={live.onDismiss} /> : null}
      {wallet && live.prefs ? (
        <SwapRules prefs={live.prefs} jito={jito} autoBps={live.autoSlippage?.(usd)} />
      ) : (
        <p className="text-xs leading-relaxed text-faint">Paper fills at the live price, with no fee or slippage. Slippage, priority fee and Anti-MEV show up on Wallet.</p>
      )}
      {wallet ? <p className="text-xs text-faint">{PLATFORM_FEE_BPS > 0 && feeOn ? `${PLATFORM_FEE_LABEL} fee in SOL.` : "No platform fee."} Your wallet approves every trade.</p> : null}
    </div>
  );
}

/** Slippage, priority fee and private sending. Slippage and priority are the same settings Lite uses. */
function SwapRules({ prefs, jito, autoBps }: { prefs: SwapPrefs; jito: ExecProps["jito"]; autoBps?: number }) {
  const presets = [AUTO_SLIPPAGE, 50, 100, 500, 1_000];
  const [slip, setSlip] = useState(presets.includes(prefs.slippage) ? "" : String(prefs.slippage / 100));
  const [fee, setFee] = useState(typeof prefs.priority === "number" ? String(prefs.priority / 1e9) : "");
  const [tip, setTip] = useState(JITO_TIPS.some((row) => row.lamports === jito.tip) ? "" : String(jito.tip / 1e9));
  const box = "h-7 w-full min-w-0 rounded border border-line bg-raise px-2 text-xs tabular-nums outline-none placeholder:text-faint";
  return (
    <div className="space-y-3 border-t border-line pt-3">
      <fieldset>
        <legend className="text-xs font-semibold">
          Slippage <span className="font-normal text-faint">{prefs.slippage === AUTO_SLIPPAGE ? (autoBps ? `Auto, ${slippageLabel(autoBps)} here` : "Auto") : slippageLabel(prefs.slippage)}</span>
        </legend>
        <div className="mt-1.5 grid grid-cols-6 gap-1">
          {presets.map((bps) => (
            <button
              key={bps}
              type="button"
              aria-pressed={prefs.slippage === bps}
              onClick={() => {
                setSlip("");
                prefs.onSlippage(bps);
              }}
              className={chip(prefs.slippage === bps, "px-0")}
            >
              {bps === AUTO_SLIPPAGE ? "Auto" : `${bps / 100}%`}
            </button>
          ))}
          <input
            value={slip}
            inputMode="decimal"
            placeholder="%"
            aria-label="Custom slippage in percent, up to 50"
            onChange={(event) => {
              const text = event.target.value.replace(/[^0-9.]/g, "").slice(0, 5);
              setSlip(text);
              const bps = parseSlippagePercent(text);
              if (bps != null) prefs.onSlippage(bps);
            }}
            className={box}
          />
        </div>
        {prefs.slippage >= 1_000 ? <p className="mt-1 text-xs text-down">High slippage lets bots fill you badly. {jito.on ? "" : "Anti-MEV helps."}</p> : null}
      </fieldset>

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold">Anti-MEV (Jito)</p>
          <p className="text-xs text-faint">Sends the swap privately, so sandwich bots can't see it first.</p>
        </div>
        <Switch on={jito.on} onChange={(on) => jito.onChange({ jito: on })} label="Anti-MEV through Jito" />
      </div>

      {jito.on ? (
        <fieldset>
          <legend className="text-xs font-semibold">
            Jito tip <span className="font-normal text-faint">{+(jito.tip / 1e9).toFixed(6)} SOL, instead of a priority fee</span>
          </legend>
          <div className="mt-1.5 grid grid-cols-3 gap-1">
            {JITO_TIPS.map((row) => (
              <button
                key={row.id}
                type="button"
                aria-pressed={jito.tip === row.lamports}
                onClick={() => {
                  setTip("");
                  jito.onChange({ jitoTip: row.lamports });
                }}
                className={chip(jito.tip === row.lamports)}
              >
                {row.label}
              </button>
            ))}
            <input
              value={tip}
              inputMode="decimal"
              placeholder="Custom SOL"
              aria-label={`Custom Jito tip in SOL, up to ${MAX_JITO_TIP / 1e9}`}
              onChange={(event) => {
                const text = event.target.value.replace(/[^0-9.]/g, "").slice(0, 9);
                setTip(text);
                const lamports = cleanTip(Number(text) * 1e9);
                if (lamports) jito.onChange({ jitoTip: lamports });
              }}
              className={box}
            />
          </div>
        </fieldset>
      ) : (
        <fieldset>
          <legend className="text-xs font-semibold">
            Priority fee <span className="font-normal text-faint">{priorityLabel(prefs.priority)}</span>
          </legend>
          <div className="mt-1.5 grid grid-cols-5 gap-1">
            {(["off", "auto", "fast", "turbo"] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={prefs.priority === id}
                onClick={() => {
                  setFee("");
                  prefs.onPriority(id);
                }}
                className={chip(prefs.priority === id, "px-0 capitalize")}
              >
                {id}
              </button>
            ))}
            <input
              value={fee}
              inputMode="decimal"
              placeholder="SOL"
              aria-label="Custom priority fee in SOL"
              onChange={(event) => {
                const text = event.target.value.replace(/[^0-9.]/g, "").slice(0, 9);
                setFee(text);
                const lamports = parsePrioritySol(text);
                if (lamports != null) prefs.onPriority(lamports);
              }}
              className={box}
            />
          </div>
        </fieldset>
      )}
    </div>
  );
}

/* ---------- Limit ---------- */

function LimitTab({ token, fill, live, paper, signedIn, orders }: ExecProps) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  return (
    <div>
      <SideSwitch side={side} onSide={setSide} />
      <p className="mt-2 text-xs leading-relaxed text-faint">
        {side === "buy" ? "Buy the dip: fills when the coin falls to your market cap or price." : "Take profit: sells when the coin rises to your market cap or price."}
        {fill === "paper" ? " Checked every few seconds while MemeTrack is open, about every 15 minutes while it's closed." : ""}
      </p>
      <OrderForm
        token={token}
        side={side}
        kind="limit"
        fill={fill}
        signedIn={signedIn}
        paper={{ on: paper.on, cash: paper.cash, qty: paper.qty }}
        wallet={{ connected: live.connected, sol: live.sol, solUsd: live.solUsd, holding: live.holding, onConnect: live.onConnect }}
        onPaper={orders.onPaper}
        onWallet={orders.onWallet}
      />
    </div>
  );
}

/* ---------- Take profits and stop loss ---------- */

const TIER_GAINS = [50, 100, 200, 300, 500, 1_000];

function ExitsTab({ token, fill, live, paper, walletAvg, orders, onFill }: ExecProps) {
  const wallet = fill === "wallet";
  const held = wallet ? live.holding : paper.qty;
  const [on, setOn] = useState<"buy" | "hold">(held > 0 ? "hold" : "buy");
  const [bracket, setBracket] = useState<Bracket>(DEFAULT_BRACKET);
  const [size, setSize] = useState(wallet ? "0.1" : "100");
  const [busy, setBusy] = useState(false);
  const avg = wallet ? walletAvg : paper.avg;
  const entry = on === "hold" && avg > 0 ? avg : token.price;
  // A trailing stop always starts from the price now; everything else is measured from the entry.
  const legs = bracketLegs(bracket, entry, wallet).map((leg) => (leg.trailPct ? { ...leg, price: token.price * (1 - leg.trailPct / 100) } : leg));
  const late = on === "hold" ? legs.find((leg) => (leg.kind === "limit" ? leg.price <= token.price : leg.price >= token.price)) : undefined;
  const amount = Number(size) || 0;
  const sizeText = wallet ? `${amount} SOL` : money(amount);
  const problem =
    bracketProblem(bracket) ||
    (late ? (late.kind === "limit" ? "The price is already past one of your take profits. Raise it or sell now." : "The price is already under your stop loss. Lower it or use a trailing stop.") : "") ||
    (on === "hold" ? (held > 0 ? "" : `You don't hold any ${token.symbol} ${wallet ? "in this wallet" : "on paper"} yet`) : amount >= (wallet ? 0.01 : 5) ? "" : `The smallest buy is ${wallet ? "0.01 SOL" : "$5"}`);
  const { best, worst } = bracketOutcome(bracket);
  const supply = token.price > 0 ? token.marketCap / token.price : 0;
  const at = (px: number) => (supply > 0 ? `${money(px * supply)} MC` : price(px));
  const setTier = (index: number, patch: Partial<Bracket["tiers"][number]>) => setBracket((cur) => ({ ...cur, tiers: cur.tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)) }));

  async function go() {
    if (wallet && !live.connected) return live.onConnect();
    setBusy(true);
    try {
      const result = await orders.onBracket(fill, bracket, on === "buy" ? amount : 0, entry);
      if (!result.ok && result.reason) toast(result.reason);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Put these exits on" className="grid h-9 grid-cols-2 gap-1 rounded bg-raise p-1">
        {(["buy", "hold"] as const).map((id) => (
          <button key={id} type="button" aria-pressed={on === id} onClick={() => setOn(id)} className={cn("rounded text-xs font-semibold", on === id ? "bg-chip text-fg" : "text-muted hover:text-fg")}>
            {id === "buy" ? "With a new buy" : "On what I hold"}
          </button>
        ))}
      </div>
      {on === "buy" ? <NumberField label="Buy now" value={size} onChange={setSize} unit={wallet ? "SOL" : "$"} /> : <Row label="Your average entry">{avg > 0 ? at(avg) : `Not known, using ${at(token.price)}`}</Row>}

      <fieldset>
        <legend className="text-xs font-semibold">Take profits</legend>
        <div className="mt-1.5 space-y-1.5">
          {bracket.tiers.map((tier, index) => (
            <div key={index} className="flex items-center gap-1.5 text-xs text-muted">
              <span className="shrink-0">Sell</span>
              <TierInput label={`Take profit ${index + 1}: percent of the bag to sell`} value={tier.share} onChange={(share) => setTier(index, { share })} />
              <span className="shrink-0">at</span>
              <TierInput label={`Take profit ${index + 1}: gain in percent`} value={tier.gain} plus onChange={(gain) => setTier(index, { gain })} />
              <button type="button" aria-label={`Remove take profit ${index + 1}`} onClick={() => setBracket((cur) => ({ ...cur, tiers: cur.tiers.filter((_, i) => i !== index) }))} className="tap grid size-7 shrink-0 place-items-center rounded text-faint hover:bg-raise hover:text-fg">
                <Trash2 aria-hidden className="size-3.5" />
              </button>
            </div>
          ))}
          {bracket.tiers.length < MAX_TIERS ? (
            <button
              type="button"
              onClick={() => setBracket((cur) => ({ ...cur, tiers: [...cur.tiers, { gain: TIER_GAINS.find((gain) => gain > Math.max(0, ...cur.tiers.map((tier) => tier.gain))) ?? 2_000, share: Math.min(25, leftover(cur)) || 25 }] }))}
              className="flex h-7 items-center gap-1 rounded px-1.5 text-xs font-semibold text-muted hover:bg-raise hover:text-fg"
            >
              <Plus aria-hidden className="size-3.5" /> Add a take profit
            </button>
          ) : null}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-xs font-semibold">Stop loss</legend>
        <div className="mt-1.5 grid grid-cols-3 gap-1">
          {(["trail", "fixed", "none"] as const).map((kind) => (
            <button key={kind} type="button" aria-pressed={bracket.stop.kind === kind} onClick={() => setBracket((cur) => ({ ...cur, stop: kind === "none" ? { kind } : { kind, pct: cur.stop.kind === "none" ? 15 : cur.stop.pct } }))} className={chip(bracket.stop.kind === kind)}>
              {kind === "trail" ? "Trailing" : kind === "fixed" ? "Fixed" : "None"}
            </button>
          ))}
        </div>
        {bracket.stop.kind !== "none" ? (
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted">
            <span className="shrink-0">Sell all if it drops</span>
            <TierInput label="Stop loss distance in percent" value={bracket.stop.pct} onChange={(pct) => setBracket((cur) => (cur.stop.kind === "none" ? cur : { ...cur, stop: { ...cur.stop, pct } }))} />
            <span className="shrink-0">{bracket.stop.kind === "trail" ? "from its high" : "from entry"}</span>
          </div>
        ) : null}
      </fieldset>

      {legs.length ? (
        <div className="space-y-1 border-t border-line pt-2">
          {legs.map((leg, index) => (
            <Row key={`${leg.kind}:${index}`} label={leg.kind === "limit" ? `Take profit ${index + 1}` : leg.trailPct ? "Trailing stop starts at" : "Stop loss"}>
              {at(leg.price)}
            </Row>
          ))}
          {bracket.tiers.length ? <Row label="If every take profit fills">{best.toFixed(2)}x what you paid</Row> : null}
          {bracket.stop.kind !== "none" ? <Row label="If the stop hits first">{worst.toFixed(2)}x what you paid</Row> : null}
        </div>
      ) : null}
      {problem ? <p className="text-xs text-down">{problem}</p> : null}
      <GoButton tone="up" disabled={busy || (wallet && live.busy) || (Boolean(problem) && !(wallet && !live.connected))} onClick={() => void go()}>
        {wallet && !live.connected ? "Connect wallet" : busy ? "Working…" : on === "buy" ? `Buy ${sizeText} with exits` : `Set ${legs.length} exit${legs.length === 1 ? "" : "s"}`}
      </GoButton>
      {wallet ? (
        <p className="text-xs leading-relaxed text-faint">
          MemeTrack can't sell from your wallet by itself. When one of these hits you get an alert and approve the sell. On{" "}
          <button type="button" className="underline hover:text-fg" onClick={() => onFill("paper")}>
            Paper
          </button>{" "}
          they fill by themselves.
        </p>
      ) : (
        <p className="text-xs leading-relaxed text-faint">Exits cover your whole {token.symbol} bag and fill by themselves: checked every few seconds while MemeTrack is open, about every 15 minutes while it's closed.</p>
      )}
    </div>
  );
}

function TierInput({ label, value, onChange, plus }: { label: string; value: number; onChange: (value: number) => void; plus?: boolean }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText((cur) => (Number(cur) === value ? cur : value > 0 ? String(value) : cur)), [value]);
  return (
    <span className="flex h-7 min-w-0 flex-1 items-center rounded border border-line bg-raise px-2 text-fg focus-within:border-faint">
      {plus ? <span className="text-faint">+</span> : null}
      <input
        value={text}
        inputMode="decimal"
        aria-label={label}
        onChange={(event) => {
          const next = event.target.value.replace(/[^0-9.]/g, "").slice(0, 6);
          setText(next);
          onChange(Number(next) || 0);
        }}
        className="w-full min-w-0 bg-transparent text-xs tabular-nums outline-none focus-visible:shadow-none"
      />
      <span className="text-faint">%</span>
    </span>
  );
}

/* ---------- DCA ---------- */

const gapText = (sec: number) => (sec < 60 ? `${sec}s` : `${sec / 60}m`);
const spanText = (min: number) => (min < 60 ? `${min}m` : `${min / 60}h`);

function DcaTab({ token, fill, live, paper, signedIn, orders, dca }: ExecProps) {
  const wallet = fill === "wallet";
  const [speed, setSpeed] = useState<"fast" | "slow">("fast");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [buySize, setBuySize] = useState("");
  const [sellSize, setSellSize] = useState("50");
  const [everySec, setEvery] = useState<number>(30);
  const [forMin, setFor] = useState<number>(10);
  const [minMc, setMin] = useState("");
  const [maxMc, setMax] = useState("");
  const buyText = buySize || (wallet ? "0.2" : "20");
  const plan: DcaPlan = { side, fill, size: Number(side === "sell" ? sellSize : buyText) || 0, everySec, forMin, minMc: parseAmount(minMc), maxMc: parseAmount(maxMc) };
  const turns = dcaTurns(plan);
  const held = wallet ? live.holding : paper.qty;
  const problem = dcaProblem(plan) || (side === "sell" && !(held > 0) ? `You don't hold any ${token.symbol} yet` : "");
  const total = side === "sell" ? `${plan.size}% of the bag in ${turns} parts` : wallet ? `${+(plan.size * turns).toFixed(3)} SOL in ${turns} buys` : `${money(plan.size * turns)} in ${turns} buys`;
  const run = dca.run;
  const active = run && (run.status === "running" || run.status === "paused");

  return (
    <div className="space-y-3">
      <div role="group" aria-label="DCA speed" className="grid h-9 grid-cols-2 gap-1 rounded bg-raise p-1">
        {(["fast", "slow"] as const).map((id) => (
          <button key={id} type="button" aria-pressed={speed === id} onClick={() => setSpeed(id)} className={cn("rounded text-xs font-semibold", speed === id ? "bg-chip text-fg" : "text-muted hover:text-fg")}>
            {id === "fast" ? "Seconds to minutes" : "Hours to months"}
          </button>
        ))}
      </div>
      {speed === "slow" ? (
        signedIn ? (
          <RecurringForm token={token} fill={fill} signedIn={signedIn} paperOn={paper.on} wallet={{ connected: live.connected, onConnect: live.onConnect }} onCreate={orders.onRecurring} />
        ) : (
          <SignIn text="Sign in so scheduled buys keep running after you close MemeTrack." />
        )
      ) : active ? (
        <RunCard dca={dca} />
      ) : (
        <>
          {run ? <RunCard dca={dca} /> : null}
          <SideSwitch side={side} onSide={setSide} />
          {side === "buy" ? <NumberField label="Each buy" value={buySize} placeholder={buyText} onChange={setBuySize} unit={wallet ? "SOL" : "$"} /> : <NumberField label="Sell over the whole run" value={sellSize} onChange={setSellSize} unit="% of the bag" />}
          <Picks label="Every" values={DCA_EVERY} value={everySec} text={gapText} onPick={setEvery} />
          <Picks label="For" values={DCA_FOR} value={forMin} text={spanText} onPick={setFor} />
          <div className="grid grid-cols-2 gap-2">
            <NumberField label="Only above MC" value={minMc} onChange={setMin} placeholder="Any" />
            <NumberField label="Only below MC" value={maxMc} onChange={setMax} placeholder="Any" />
          </div>
          <Row label="In total">{total}</Row>
          {problem ? <p className="text-xs text-down">{problem}</p> : null}
          <GoButton
            tone={side === "buy" ? "up" : "down"}
            disabled={wallet && !live.connected ? false : Boolean(problem)}
            onClick={() => (wallet && !live.connected ? live.onConnect() : dca.start(plan, token))}
          >
            {wallet && !live.connected ? "Connect wallet" : `Start: ${side} every ${gapText(everySec)}`}
          </GoButton>
          <p className="text-xs leading-relaxed text-faint">
            {wallet ? "Your wallet asks you to approve each order, because MemeTrack never holds your keys. Cancel one and the run pauses." : "Paper orders fill by themselves."} It runs while MemeTrack is open and stops if you close or reload the page.
          </p>
        </>
      )}
    </div>
  );
}

function Picks({ label, values, value, text, onPick }: { label: string; values: readonly number[]; value: number; text: (n: number) => string; onPick: (n: number) => void }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1">
      <span className="w-10 shrink-0 text-xs text-muted">{label}</span>
      {values.map((n) => (
        <button key={n} type="button" aria-pressed={value === n} onClick={() => onPick(n)} className={chip(value === n, "flex-1 px-0")}>
          {text(n)}
        </button>
      ))}
    </div>
  );
}

function RunCard({ dca }: { dca: FastDca }) {
  const run = dca.run;
  const [, tick] = useState(0);
  const running = run?.status === "running";
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 1_000);
    return () => window.clearInterval(timer);
  }, [running]);
  if (!run) return null;
  const wait = Math.max(0, Math.ceil((run.nextAt - Date.now()) / 1000));
  const button = "h-8 flex-1 rounded bg-chip text-xs font-semibold hover:brightness-125";
  return (
    <div className="space-y-2 rounded border border-line p-3" aria-live="polite">
      <p className="flex justify-between text-sm font-semibold">
        <span>
          {run.plan.side === "buy" ? "Buying" : "Selling"} {run.symbol} <span className="font-normal text-faint">({run.plan.fill})</span>
        </span>
        <span className="tabular-nums">
          {run.turn}/{run.total}
        </span>
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-raise">
        <div className={cn("h-full", run.plan.side === "buy" ? "bg-up" : "bg-down")} style={{ width: `${(run.turn / run.total) * 100}%` }} />
      </div>
      <p className="text-xs text-muted">
        {run.status === "done" ? `Finished: ${run.filled} filled, ${run.skipped} skipped.` : run.note}
        {running && run.turn > 0 ? <span className="tabular-nums"> · {wait > 0 ? `next in ${wait}s` : "trading now"}</span> : ""}
      </p>
      <div className="flex gap-2">
        {running ? (
          <button type="button" onClick={dca.pause} className={button}>
            Pause
          </button>
        ) : run.status === "paused" ? (
          <button type="button" onClick={dca.resume} className={button}>
            Resume
          </button>
        ) : null}
        <button type="button" onClick={running || run.status === "paused" ? dca.stop : dca.clear} className={button}>
          {running || run.status === "paused" ? "Stop" : "Clear"}
        </button>
      </div>
    </div>
  );
}

/* ---------- Sniper ---------- */

function SniperTab({ fill, signedIn, sniper, onSniperDesk, live, jito }: ExecProps) {
  const wallet = fill === "wallet";
  const [venue, setVenue] = useState<SnipeVenue>("migrated");
  const [amount, setAmount] = useState("");
  const [cap, setCap] = useState("");
  const [maxMc, setMaxMc] = useState("");
  const [minLiq, setMinLiq] = useState("10k");
  const [stop, setStop] = useState("40");
  const [take, setTake] = useState("100");
  const [busy, setBusy] = useState(false);
  if (!signedIn) return <SignIn text="Sign in to set up a sniper. It keeps watching new pools for you." />;
  const base = defaultSnipeRule(wallet ? "wallet" : "paper");
  const rules = sniper.rules.filter((rule) => rule.mode === base.mode);

  async function create() {
    setBusy(true);
    const result = await sniper.save({
      ...base,
      venue,
      label: venue === "migrated" ? "Migrations" : "",
      amount: Number(amount) || base.amount,
      dailyCap: Number(cap) || base.dailyCap,
      maxMcap: parseAmount(maxMc),
      minLiquidity: parseAmount(minLiq),
      stopLossPct: Number(stop) || 0,
      takeProfitPct: Number(take) || 0,
    });
    setBusy(false);
    toast(result.ok ? "Sniper is on" : result.reason);
  }

  return (
    <div className="space-y-3">
      <div role="group" aria-label="What to snipe" className="grid grid-cols-3 gap-1">
        {(
          [
            ["migrated", "Migrations"],
            ["pump", "pump.fun"],
            ["all", "Any launch"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={venue === id} onClick={() => setVenue(id)} className={chip(venue === id, "h-8 px-1")}>
            {label}
          </button>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-faint">{venue === "migrated" ? "New PumpSwap pools, which is where a pump.fun coin goes when its curve fills." : venue === "pump" ? "New pump.fun coins, on the curve or just migrated." : "Every new Solana pool, Raydium included."}</p>
      <div className="grid grid-cols-2 gap-2">
        <NumberField label="Buy" value={amount} onChange={setAmount} placeholder={String(base.amount)} unit={wallet ? "SOL" : "$"} />
        <NumberField label="Daily limit" value={cap} onChange={setCap} placeholder={String(base.dailyCap)} unit={wallet ? "SOL" : "$"} />
        <NumberField label="Highest MC" value={maxMc} onChange={setMaxMc} placeholder="Any" />
        <NumberField label="Lowest liquidity" value={minLiq} onChange={setMinLiq} placeholder="Any" />
        <NumberField label="Stop loss" value={stop} onChange={setStop} placeholder="Off" unit="%" />
        <NumberField label="Take profit" value={take} onChange={setTake} placeholder="Off" unit="%" />
      </div>
      {wallet && live.prefs ? <Row label="Tip on the swap">{jito.on ? `Jito ${+(jito.tip / 1e9).toFixed(6)} SOL` : priorityLabel(live.prefs.priority)}</Row> : null}
      <GoButton tone="up" disabled={busy} onClick={() => void create()}>
        {busy ? "Saving…" : "Start this sniper"}
      </GoButton>
      <p className="text-xs leading-relaxed text-faint">
        {wallet ? "When a coin passes, you get 2 minutes to approve the buy in your wallet. It can't buy by itself, because MemeTrack never holds your keys." : "Paper buys by itself."} New pools are checked about every 6 seconds while MemeTrack is open and every 15 minutes while it's closed, so this isn't a first-block sniper. Coins that fail the safety check are skipped.
      </p>
      {rules.length ? (
        <ul className="divide-y divide-line border-y border-line">
          {rules.map((rule) => (
            <li key={rule.id} className="flex items-center gap-2 py-2 text-xs">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{rule.label || (rule.venue === "migrated" ? "Migrations" : rule.venue === "pump" ? "pump.fun" : rule.venue === "dex" ? "Other dex" : "Any launch")}</span>
                <span className="text-faint">
                  {wallet ? `${rule.amount} SOL` : money(rule.amount)} a coin, {wallet ? `${rule.dailyCap} SOL` : money(rule.dailyCap)} a day
                </span>
              </span>
              <Switch on={rule.enabled} label={`Run ${rule.label || "this sniper"}`} onChange={(enabled) => void sniper.save({ ...rule, enabled }).then((result) => !result.ok && toast(result.reason))} />
            </li>
          ))}
        </ul>
      ) : null}
      <button type="button" onClick={onSniperDesk} className="text-xs font-semibold text-muted underline hover:text-fg">
        All filters and activity
      </button>
    </div>
  );
}
