import { useState } from "react";
import { ResetPerps } from "@/components/pro/perps-panels";
import { chip, GoButton, NumberField, Row, Tabs } from "@/components/pro/pro-parts";
import { SIGN_IN_PATH } from "@/lib/auth/gates";
import { parseAmount } from "@/lib/orders-core";
import { accountValue, MAKER_FEE, PERP_START_CASH, perpPrice, planOrder, TAKER_FEE, unrealized, type OrderBook, type PerpInput, type PerpMarket, type PerpSide } from "@/lib/perps-core";
import type { PerpAccount } from "@/lib/use-perps";
import { cn, money, pnl } from "@/lib/utils";

const SHARES = [10, 25, 50, 100];

/** Long / short order form. The preview runs the same rules as the server, which has the last word. */
export function PerpsTicket({ market, marks, levels, account, signedIn, onPlace }: { market: PerpMarket; marks: Record<string, number>; levels: OrderBook | null; account: PerpAccount; signedIn: boolean; onPlace: (input: PerpInput) => Promise<boolean> }) {
  const [type, setType] = useState<"market" | "limit">("market");
  const [side, setSide] = useState<PerpSide>("long");
  const [margin, setMargin] = useState("");
  const [wantLev, setWantLev] = useState(3);
  const [limit, setLimit] = useState("");
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");
  const [exits, setExits] = useState(false);

  const book = account.state?.book ?? null;
  const cash = book?.cash ?? PERP_START_CASH;
  const leverage = Math.min(wantLev, market.maxLev);
  const input: PerpInput = {
    coin: market.coin,
    side,
    type,
    margin: parseAmount(margin),
    leverage,
    price: type === "limit" ? parseAmount(limit) || null : null,
    tp: exits ? parseAmount(tp) || null : null,
    sl: exits ? parseAmount(sl) || null : null,
  };
  const held = book?.positions.find((row) => row.coin === market.coin) ?? null;
  const result = planOrder(input, market, levels, held);
  const plan = result.ok ? result.plan : null;
  const cost = plan ? plan.margin + plan.fee : 0;
  const problem = !(input.margin > 0) ? "" : !result.ok ? result.reason : cost > cash ? "Not enough free paper cash for that margin and its fee" : "";
  const value = book ? accountValue(book, marks) : PERP_START_CASH;
  const open = book?.positions.reduce((sum, row) => sum + unrealized(row, marks[row.coin] ?? row.entry), 0) ?? 0;
  const chips = [...new Set([1, 2, 3, 5, 10, 20, market.maxLev])].filter((n) => n <= market.maxLev).sort((a, b) => a - b);

  // Leaves room for the fee and a little slippage, so "Max" goes through.
  const fill = (share: number) => setMargin(String(Math.floor(((cash * share) / 100 / (1 + leverage * TAKER_FEE)) * (share === 100 ? 0.995 : 1) * 100) / 100));

  return (
    <section aria-label="Trade perps" className="flex min-h-0 flex-1 flex-col bg-panel">
      <div className="shrink-0 space-y-1 border-b border-line p-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="rounded bg-hot/15 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-hot">Paper money</span>
          <span className="text-lg font-bold tabular-nums">${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
        </div>
        <Row label="Free to use">${cash.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Row>
        <Row label="Open P&L">
          <span className={open >= 0 ? "text-up" : "text-down"}>{pnl(open)}</span>
        </Row>
      </div>
      <Tabs label="Order type" tabs={[{ id: "market", label: "Market" }, { id: "limit", label: "Limit" }]} value={type} onChange={setType} />
      <div role="tabpanel" aria-label={type === "market" ? "Market" : "Limit"} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <div role="group" aria-label="Direction" className="grid h-10 grid-cols-2 gap-1 rounded-lg bg-raise p-1">
          {(["long", "short"] as const).map((id) => (
            <button key={id} type="button" aria-pressed={side === id} onClick={() => setSide(id)} className={cn("rounded-md text-sm font-bold", side === id ? (id === "long" ? "bg-up text-bg" : "bg-down text-bg") : "text-muted hover:text-fg")}>
              {id === "long" ? "Long" : "Short"}
            </button>
          ))}
        </div>

        {type === "limit" ? <NumberField label={side === "long" ? "Buy when the price falls to" : "Sell when the price rises to"} value={limit} onChange={setLimit} unit="$" placeholder={perpPrice(market.mark).slice(1)} /> : null}

        <div>
          <NumberField label="Margin (the most you can lose, plus fees)" value={margin} onChange={setMargin} unit="$" placeholder="0" />
          <div className="mt-1.5 grid grid-cols-4 gap-1.5">
            {SHARES.map((share) => (
              <button key={share} type="button" onClick={() => fill(share)} className={chip(false, "bg-raise")}>
                {share === 100 ? "Max" : `${share}%`}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs text-muted">
            <span className="flex justify-between">
              <span>Leverage</span>
              <span className="font-semibold tabular-nums text-fg">{leverage}x</span>
            </span>
            <input type="range" min={1} max={market.maxLev} step={1} value={leverage} onChange={(event) => setWantLev(Number(event.target.value))} aria-valuetext={`${leverage}x`} className={cn("mt-2 w-full", side === "long" ? "accent-up" : "accent-down")} />
          </label>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {chips.map((n) => (
              <button key={n} type="button" aria-pressed={leverage === n} onClick={() => setWantLev(n)} className={chip(leverage === n)}>
                {n}x
              </button>
            ))}
          </div>
        </div>

        <div>
          <button type="button" aria-expanded={exits} onClick={() => setExits(!exits)} className={chip(exits, "bg-raise")}>
            Take profit / stop loss
          </button>
          {exits ? (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <NumberField label="Take profit price" value={tp} onChange={setTp} placeholder="None" />
              <NumberField label="Stop loss price" value={sl} onChange={setSl} placeholder="None" />
            </div>
          ) : null}
        </div>

        <div className="space-y-1" aria-live="polite">
          <Row label="Position size">{plan ? money(plan.notional) : "—"}</Row>
          <Row label={type === "market" ? "Fills about" : "Fills at"}>{plan ? perpPrice(plan.price) : "—"}</Row>
          <Row label="Liquidation price">{plan ? <span className="font-semibold text-down">{plan.liq == null ? "None" : perpPrice(plan.liq)}</span> : "—"}</Row>
          <Row label={`Fee (${((type === "limit" ? MAKER_FEE : TAKER_FEE) * 100).toFixed(3)}%)`}>{plan ? `$${plan.fee.toFixed(2)}` : "—"}</Row>
          {plan?.liq != null ? (
            <p className="pt-1 text-xs leading-relaxed text-muted">
              A {(Math.abs(plan.liq / plan.price - 1) * 100).toFixed(1)}% {side === "long" ? "drop" : "rise"} would take all of this {held ? "position's" : ""} margin.
            </p>
          ) : null}
        </div>

        {problem ? (
          <p role="alert" className="text-xs text-down">
            {problem}.
          </p>
        ) : null}
        {signedIn ? (
          <GoButton
            tone={side === "long" ? "up" : "down"}
            disabled={!plan || Boolean(problem) || account.busy || !book}
            onClick={() =>
              void onPlace(input).then((ok) => {
                if (!ok) return;
                setMargin("");
                setTp("");
                setSl("");
              })
            }
          >
            {account.busy ? "Placing…" : `${type === "limit" ? "Place" : "Open"} ${leverage}x ${side} on ${market.coin}`}
          </GoButton>
        ) : (
          <a href={SIGN_IN_PATH} className="grid h-11 w-full place-items-center rounded-lg bg-fg text-sm font-bold text-bg">
            Sign in to practise with $10,000
          </a>
        )}
        <p className="text-xs leading-relaxed text-faint">
          Practice only. Nothing is sent to an exchange and no wallet is used. Prices, funding and order books are Hyperliquid's. These results don't count on the leaderboard or in contests.
        </p>
        {signedIn && book ? <ResetPerps account={account} /> : null}
      </div>
    </section>
  );
}
