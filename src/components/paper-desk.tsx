import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import type { Book } from "@/lib/paper";
import { START_CASH, summarize } from "@/lib/paper";
import type { Token } from "@/lib/market";
import { downloadPnlCard } from "@/lib/pnl-card";
import { ShareResultsButton } from "@/components/share-card";
import { cn, money, pnl, price } from "@/lib/utils";
import { distancePct, orderLabel, type PaperOrder } from "@/lib/orders-core";

export function PaperDesk({
  book,
  tokens,
  onClose,
  onSell,
  onReset,
  onCopySize,
  onStops,
  mission,
  wallet,
  orders,
}: {
  book: Book;
  tokens: Token[];
  onClose: () => void;
  onSell: (tokenId: string, fraction: number) => void;
  onReset: () => void;
  onCopySize: (usd: number) => void;
  onStops: (tokenId: string, tp: number | null, sl: number | null) => void;
  mission?: string;
  wallet?: { address: string | null; sol: number; solUsd: number };
  /** Server-side paper orders. Without it (signed out) the old on-device TP/SL chips are used. */
  orders?: {
    list: PaperOrder[];
    onCancel: (id: string) => void;
    onCancelAll: () => void;
    onQuick: (tokenId: string, kind: "tp" | "sl", pct: number) => void;
  };
}) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const mark = (tokenId: string) =>
    tokens.find((token) => token.id === tokenId)?.price ?? book.fills.find((fill) => fill.tokenId === tokenId)?.price ?? 0;
  const stats = summarize(book, mark);
  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleString(undefined, { month: "long", year: "numeric" });
  const cells = useMemo(() => monthCells(cursor.year, cursor.month), [cursor.year, cursor.month]);
  let monthPnl = 0;
  for (const day of cells) {
    if (day) monthPnl += stats.byDay.get(`${cursor.year}-${cursor.month}-${day}`) ?? 0;
  }
  const curve = book.equity.map((point) => ({ t: point.t, v: point.v }));

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Portfolio</h2>
            <p className="text-sm text-muted">Paper book plus the connected wallet. Paper fills are not real orders.</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ShareResultsButton label="Share" />
            <button type="button" className="h-8 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
        {mission ? <p className="rounded-xl bg-raise px-3 py-2 text-sm text-muted">{mission}</p> : null}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <Card label="Equity" value={pnl(stats.equity - START_CASH)} hint={money(stats.equity)} tone={stats.equity - START_CASH} />
          <Card label="Cash" value={money(book.cash)} hint="available" />
          <Card label="Open PnL" value={pnl(stats.unrealized)} hint="unrealized" tone={stats.unrealized} />
          <Card label="Closed PnL" value={pnl(stats.realized)} hint="realized" tone={stats.realized} />
          <Card label="Today" value={pnl(stats.today)} hint={`${stats.wins}/${stats.sells || 0} wins`} tone={stats.today} />
        </div>
        <section className="rounded-2xl border border-line bg-panel px-3 py-3">
          <h3 className="text-sm font-semibold tracking-tight">Connected wallet</h3>
          {wallet?.address ? (
            <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="font-mono text-sm">{wallet.address.slice(0, 4)}…{wallet.address.slice(-4)}</p>
                <p className="text-xs text-faint">Signs every real swap. Keys stay in the browser wallet.</p>
              </div>
              <div className="text-right">
                <p className="text-lg font-semibold tabular-nums">{wallet.sol.toFixed(4)} SOL</p>
                <p className="text-xs text-faint">{wallet.solUsd > 0 ? money(wallet.sol * wallet.solUsd) : "SOL price loading"}</p>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">No wallet connected. Real SOL holdings show here after you connect.</p>
          )}
        </section>
        <section className="rounded-2xl border border-line bg-panel p-3">
          <h3 className="text-sm font-semibold tracking-tight">Equity</h3>
          {curve.length < 2 ? (
            <p className="mt-2 text-sm text-muted">The curve starts after the next price refresh.</p>
          ) : (
            <div className="mt-2 h-36">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={curve}>
                  <YAxis hide domain={["auto", "auto"]} />
                  <Tooltip
                    formatter={(value) => money(Number(value))}
                    labelFormatter={(label) => new Date(Number(label)).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                    contentStyle={{
                      background: "var(--color-panel)",
                      border: "1px solid var(--color-line)",
                      borderRadius: 12,
                      color: "var(--color-fg)",
                    }}
                  />
                  <Area type="monotone" dataKey="v" stroke="var(--color-up)" fill="var(--color-up)" fillOpacity={0.15} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
        <section className="rounded-2xl border border-line bg-panel p-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold tracking-tight">Realized calendar</h3>
            <div className="flex items-center gap-2 text-sm">
              <span className={cn("hidden tabular-nums sm:inline", monthPnl >= 0 ? "text-up" : "text-down")}>{pnl(monthPnl)}</span>
              <button type="button" className="tap grid size-7 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg" onClick={() => shift(setCursor, -1)} aria-label="Previous month">
                ‹
              </button>
              <span className="text-muted">{monthLabel}</span>
              <button type="button" className="tap grid size-7 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg" onClick={() => shift(setCursor, 1)} aria-label="Next month">
                ›
              </button>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs text-faint">
            {["S", "M", "T", "W", "T", "F", "S"].map((day, index) => (
              <span key={`${day}-${index}`}>{day}</span>
            ))}
            {cells.map((day, index) => {
              const value = day ? stats.byDay.get(`${cursor.year}-${cursor.month}-${day}`) : undefined;
              return (
                <div
                  key={`${cursor.year}-${cursor.month}-${index}`}
                  className={cn(
                    "flex min-h-12 flex-col items-center justify-center rounded-lg",
                    day ? "border border-line/50 bg-raise/60" : "",
                    value !== undefined && value > 0 && "bg-up/15 text-up",
                    value !== undefined && value < 0 && "bg-down/15 text-down",
                  )}
                >
                  {day ? <span className="text-xs text-faint">{day}</span> : null}
                  {value !== undefined ? <span className="text-xs font-semibold tabular-nums">{pnl(value)}</span> : null}
                </div>
              );
            })}
          </div>
        </section>
        <section className="rounded-2xl border border-line bg-panel">
          <div className="flex items-center justify-between px-3 py-2">
            <h3 className="text-sm font-semibold tracking-tight">Positions</h3>
            <label className="flex items-center gap-2 text-xs text-faint">
              Copy size
              <input
                type="number"
                min={5}
                max={5000}
                value={book.copySize}
                onChange={(event) => onCopySize(Number(event.target.value))}
                className="h-8 w-20 rounded-full border border-line bg-raise px-2 text-sm text-fg outline-none"
              />
            </label>
          </div>
          {book.lots.length === 0 ? <p className="px-3 pb-3 text-sm text-muted">No open paper positions yet.</p> : null}
          {book.lots.map((lot) => {
            const px = mark(lot.tokenId);
            const avg = lot.cost / lot.qty;
            const open = px > 0 ? lot.qty * px - lot.cost : 0;
            const change = px > 0 ? ((px - avg) / avg) * 100 : 0;
            return (
              <div key={lot.tokenId} className="border-t border-line px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{lot.symbol}</span>
                    <span className="block text-xs text-faint">
                      {price(px || avg)} · avg {price(avg)}
                      {lot.tpPct ? ` · TP +${lot.tpPct}%` : ""}
                      {lot.slPct ? ` · SL -${lot.slPct}%` : ""}
                    </span>
                    {book.fills.find((fill) => fill.tokenId === lot.tokenId && fill.note)?.note ? (
                      <span className="mt-1 block text-xs text-muted">{book.fills.find((fill) => fill.tokenId === lot.tokenId && fill.note)?.note}</span>
                    ) : null}
                  </span>
                  <span className={cn("text-sm font-semibold tabular-nums", open >= 0 ? "text-up" : "text-down")}>{pnl(open)}</span>
                  <button
                    type="button"
                    onClick={() =>
                      downloadPnlCard({
                        symbol: lot.symbol,
                        entry: avg,
                        mark: px || avg,
                        pnlUsd: open,
                        pct: change,
                        label: "Open",
                      })
                    }
                    className="h-8 rounded-full border border-line px-3 text-xs font-medium hover:bg-raise"
                  >
                    Card
                  </button>
                  <button
                    type="button"
                    onClick={() => onSell(lot.tokenId, 1)}
                    className="h-8 rounded-full bg-down px-2.5 text-xs font-semibold text-fg"
                  >
                    Close
                  </button>
                </div>
                {orders ? (
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {orders.list
                      .filter((order) => order.tokenId === lot.tokenId && order.status === "open")
                      .map((order) => (
                        <span
                          key={order.id}
                          className={cn(
                            "inline-flex h-8 items-center gap-1 rounded-full pl-2.5 pr-1 text-xs font-medium",
                            order.side === "sell" && order.kind === "stop" ? "bg-down/10 text-down" : "bg-up/10 text-up",
                          )}
                        >
                          {orderLabel(order)} {order.metric === "mcap" ? `${money(order.target)} MC` : price(order.triggerPrice)}
                          {order.side === "sell" && order.fraction < 0.999 ? ` · ${Math.round(order.fraction * 100)}%` : ""}
                          <button
                            type="button"
                            onClick={() => orders.onCancel(order.id)}
                            aria-label={`Cancel ${orderLabel(order).toLowerCase()} on ${lot.symbol}`}
                            className="grid size-6 place-items-center rounded-full hover:bg-raise"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    {[100, 200].map((tp) => (
                      <button
                        key={tp}
                        type="button"
                        onClick={() => orders.onQuick(lot.tokenId, "tp", tp)}
                        className="h-8 rounded-full border border-line px-2.5 text-xs font-medium text-muted hover:text-fg"
                      >
                        + TP {(1 + tp / 100).toFixed(0)}x
                      </button>
                    ))}
                    {[25, 50].map((sl) => (
                      <button
                        key={sl}
                        type="button"
                        onClick={() => orders.onQuick(lot.tokenId, "sl", sl)}
                        className="h-8 rounded-full border border-line px-2.5 text-xs font-medium text-muted hover:text-fg"
                      >
                        + SL -{sl}%
                      </button>
                    ))}
                  </div>
                ) : (
                <div className="mt-1 flex flex-wrap gap-1">
                  {[50, 100].map((tp) => (
                    <button
                      key={tp}
                      type="button"
                      onClick={() => onStops(lot.tokenId, lot.tpPct === tp ? null : tp, lot.slPct)}
                      className={cn("h-8 rounded-full px-2.5 text-xs font-medium", lot.tpPct === tp ? "bg-up text-bg" : "border border-line text-muted hover:text-fg")}
                    >
                      TP +{tp}%
                    </button>
                  ))}
                  {[20, 35].map((sl) => (
                    <button
                      key={sl}
                      type="button"
                      onClick={() => onStops(lot.tokenId, lot.tpPct, lot.slPct === sl ? null : sl)}
                      className={cn("h-8 rounded-full px-2.5 text-xs font-medium", lot.slPct === sl ? "bg-down text-white" : "border border-line text-muted hover:text-fg")}
                    >
                      SL -{sl}%
                    </button>
                  ))}
                </div>
                )}
              </div>
            );
          })}
        </section>
        {orders && orders.list.some((order) => order.status === "open") ? (
          <section aria-label="Open orders" className="rounded-2xl border border-line bg-panel">
            <div className="flex items-center justify-between px-3 py-2">
              <h3 className="text-sm font-semibold tracking-tight">Open orders</h3>
              <button type="button" onClick={orders.onCancelAll} className="h-8 rounded-full px-2.5 text-xs font-medium text-muted hover:bg-raise hover:text-fg">
                Cancel all
              </button>
            </div>
            {orders.list
              .filter((order) => order.status === "open")
              .map((order) => {
                const now = mark(order.tokenId);
                const away = now > 0 ? distancePct(order.triggerPrice, now) : null;
                return (
                  <div key={order.id} className="flex items-center gap-2 border-t border-line px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {order.symbol} <span className="font-normal text-muted">{orderLabel(order)}</span>
                      </span>
                      <span className="block text-xs tabular-nums text-faint">
                        {order.metric === "mcap" ? `${money(order.target)} MC` : price(order.triggerPrice)}
                        {away != null ? ` · ${away >= 0 ? "+" : ""}${away.toFixed(1)}% away` : ""}
                        {" · "}
                        {order.side === "buy" ? money(order.usd) : `${Math.round(order.fraction * 100)}% of bag`}
                        {order.groupId ? " · OCO" : ""}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => orders.onCancel(order.id)}
                      className="h-8 rounded-full border border-line px-3 text-xs font-medium hover:bg-raise"
                    >
                      Cancel
                    </button>
                  </div>
                );
              })}
          </section>
        ) : null}
        {book.alerts.length > 0 ? (
          <section className="rounded-2xl border border-line bg-panel">
            <h3 className="px-3 py-2 text-sm font-semibold tracking-tight">Price alerts</h3>
            {book.alerts.map((alert) => (
              <div key={alert.id} className="flex items-center gap-2 border-t border-line px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{alert.symbol}</span>
                <span className="text-xs text-faint">{alert.above ? "at or above" : "at or below"}</span>
                <span className="tabular-nums">{price(alert.target)}</span>
                <span className={cn("text-xs", alert.fired ? "text-up" : "text-muted")}>{alert.fired ? "Hit" : "Armed"}</span>
              </div>
            ))}
          </section>
        ) : null}
        <section className="rounded-2xl border border-line bg-panel">
          <h3 className="px-3 py-2 text-sm font-semibold tracking-tight">Fills</h3>
          {book.fills.length === 0 ? <p className="px-3 pb-3 text-sm text-muted">Buys and sells land here.</p> : null}
          {book.fills.slice(0, 12).map((fill) => {
            const entry = fill.qty > 0 ? (fill.side === "sell" ? (fill.usd - fill.pnl) / fill.qty : fill.price) : fill.price;
            const change = entry > 0 && fill.side === "sell" ? ((fill.price - entry) / entry) * 100 : 0;
            return (
              <div key={fill.id} className="flex items-center gap-2 border-t border-line px-3 py-2 text-sm">
                <span className={cn("w-10 text-xs font-semibold", fill.side === "buy" ? "text-up" : "text-down")}>{fill.side}</span>
                <span className="min-w-0 flex-1 truncate">{fill.symbol}</span>
                <span className="text-xs text-faint">{fill.source}</span>
                <span className="tabular-nums">{money(fill.usd)}</span>
                {fill.side === "sell" ? (
                  <span className={cn("tabular-nums", fill.pnl >= 0 ? "text-up" : "text-down")}>{pnl(fill.pnl)}</span>
                ) : null}
                {fill.side === "sell" ? (
                  <button
                    type="button"
                    onClick={() =>
                      downloadPnlCard({
                        symbol: fill.symbol,
                        entry,
                        mark: fill.price,
                        pnlUsd: fill.pnl,
                        pct: change,
                        label: "Closed",
                      })
                    }
                    className="h-8 rounded-full border border-line px-3 text-xs font-medium hover:bg-raise"
                  >
                    Card
                  </button>
                ) : null}
              </div>
            );
          })}
        </section>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              const header = "time,side,symbol,usd,price,pnl,note";
              const rows = book.fills.map((fill) =>
                [new Date(fill.time).toISOString(), fill.side, fill.symbol, fill.usd, fill.price, fill.pnl, (fill.note || "").replaceAll(",", " ")].join(","),
              );
              const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv" });
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = "memetrack-paper.csv";
              link.click();
              URL.revokeObjectURL(url);
            }}
            className="h-10 rounded-full border border-line px-4 text-sm font-medium hover:bg-raise"
          >
            Export CSV
          </button>
          {confirmReset ? (
            <>
              <button type="button" onClick={onReset} className="h-10 rounded-full bg-down px-4 text-sm font-semibold text-fg">
                Confirm reset
              </button>
              <button type="button" onClick={() => setConfirmReset(false)} className="h-10 rounded-full border border-line px-4 text-sm text-muted hover:bg-raise hover:text-fg">
                Cancel
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmReset(true)} className="h-10 rounded-full border border-line px-4 text-sm text-muted hover:border-down/50 hover:text-down">
              Reset paper account
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Card({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: number }) {
  return (
    <div className="rounded-2xl border border-line bg-panel px-4 py-3.5">
      <div className="eyebrow">{label}</div>
      <div className={cn("mt-1.5 text-xl font-semibold tracking-tight tabular-nums", tone !== undefined && (tone >= 0 ? "text-up" : "text-down"))}>{value}</div>
      {hint ? <div className="mt-0.5 text-xs text-faint">{hint}</div> : null}
    </div>
  );
}

function shift(setCursor: Dispatch<SetStateAction<{ year: number; month: number }>>, delta: number) {
  setCursor((current) => {
    const date = new Date(current.year, current.month + delta, 1);
    return { year: date.getFullYear(), month: date.getMonth() };
  });
}

function monthCells(year: number, month: number) {
  const first = new Date(year, month, 1).getDay();
  const count = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = Array.from({ length: first }, () => null);
  for (let day = 1; day <= count; day += 1) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}
