import { useMemo, useState, type ReactNode } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import type { Book } from "@/lib/paper";
import { START_CASH, summarize } from "@/lib/paper";
import type { Token } from "@/lib/market";
import { downloadPnlCard } from "@/lib/pnl-card";
import { ShareCardButton, ShareResultsButton } from "@/components/share-card";
import { PnlCalendar } from "@/components/pnl-calendar";
import { PortfolioAnalytics } from "@/components/portfolio-analytics";
import { BookBreakdown, EquityFacts, FillLog, PositionFacts } from "@/components/portfolio-detail";
import { positionDetails, type StopAt } from "@/lib/position-detail-core";
import { TaxReport } from "@/components/tax-report";
import { TradeJournal } from "@/components/trade-journal";
import { fillKey, paperTrades } from "@/lib/portfolio-analytics-core";
import { csvCell } from "@/lib/tax-export-core";
import { fillTargets, type JournalTarget } from "@/lib/trade-journal-core";
import type { JournalApi } from "@/lib/use-trade-journal";
import type { LiveFill } from "@/lib/live-fills";
import { WalletHistoryCard } from "@/components/wallet-history-card";
import { CombinedWallets, type CombinedCoinPick } from "@/components/combined-wallets";
import type { WalletHistory } from "@/lib/use-wallet-history";
import { cn, money, pnl, price } from "@/lib/utils";
import { distancePct, orderLabel, type PaperOrder } from "@/lib/orders-core";

export function PaperDesk({
  book,
  tokens,
  onClose,
  paperOn = true,
  onEnablePaper,
  onQuickBuy,
  onGuides,
  onSell,
  onReset,
  onCopySize,
  onStops,
  mission,
  wallet,
  orders,
  recurring,
  liveFills,
  walletHistory,
  walletNames = [],
  onOpenCoin,
  onOpenWallet,
  journal,
  onJournal,
}: {
  book: Book;
  tokens: Token[];
  onClose: () => void;
  /** Paper trading switch: the empty-book card offers to turn it on. */
  paperOn?: boolean;
  onEnablePaper?: () => void;
  /** Opens the quick buy sheet (the empty-book guide points at it). */
  onQuickBuy?: () => void;
  onGuides?: () => void;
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
  /** The Recurring buys card (signed in). */
  recurring?: ReactNode;
  /** Real wallet swaps: the saved wallets' on-chain history plus swaps logged on this device. */
  liveFills?: LiveFill[];
  /** On-chain history read of the saved wallets. */
  walletHistory?: WalletHistory;
  walletNames?: { address: string; label: string }[];
  /** Open a coin from the combined wallets list. */
  onOpenCoin?: (coin: CombinedCoinPick) => void;
  /** Open a wallet in the wallet tracker. */
  onOpenWallet?: (address: string) => void;
  journal: JournalApi;
  /** Open the journal editor on a fill. */
  onJournal: (target: JournalTarget) => void;
}) {
  const [confirmReset, setConfirmReset] = useState(false);
  const mark = (tokenId: string) =>
    tokens.find((token) => token.id === tokenId)?.price ?? book.fills.find((fill) => fill.tokenId === tokenId)?.price ?? 0;
  const stats = summarize(book, mark);
  const curve = book.equity.map((point) => ({ t: point.t, v: point.v }));
  const details = positionDetails(book.lots, book.fills, book.cash, mark);
  const stops = stopLevels(book, orders?.list);
  const targets = useMemo(() => {
    const list = fillTargets("paper", book.fills, paperTrades(book.fills));
    return new Map(book.fills.map((fill, index) => [fill.id, list[index]]));
  }, [book.fills]);
  const noteOn = (tokenId: string) => {
    const fill = book.fills.find((item) => item.tokenId === tokenId && journal.entries[fillKey("paper", item)]?.note);
    return fill ? journal.entries[fillKey("paper", fill)].note : "";
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Portfolio</h2>
            <p className="text-sm text-muted">Paper book plus all your wallets in one view. Paper fills are not real orders.</p>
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
        <CombinedWallets
          wallets={walletNames}
          connected={wallet?.address ?? null}
          sol={wallet ? { sol: wallet.sol, solUsd: wallet.solUsd } : undefined}
          fills={liveFills ?? []}
          onOpenCoin={onOpenCoin}
          onOpenWallet={onOpenWallet}
        />
        {book.lots.length === 0 && book.fills.length === 0 ? <StartHere paperOn={paperOn} onEnablePaper={onEnablePaper} onQuickBuy={onQuickBuy} onGuides={onGuides} /> : null}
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
          <EquityFacts curve={curve} />
        </section>
        <BookBreakdown rows={details} names={Object.fromEntries(book.lots.map((lot) => [lot.tokenId, lot.symbol]))} cash={book.cash} stops={stops} />
        <WalletHistoryCard history={walletHistory} wallets={walletNames} fills={liveFills ?? []} />
        <PnlCalendar fills={book.fills} liveFills={liveFills} />
        <PortfolioAnalytics fills={book.fills} liveFills={liveFills} />
        <TradeJournal fills={book.fills} liveFills={liveFills} journal={journal} onOpen={onJournal} />
        <TaxReport fills={book.fills} liveFills={liveFills} wallets={walletNames} />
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
            const detail = details.find((row) => row.tokenId === lot.tokenId);
            return (
              <div key={lot.tokenId} className="border-t border-line px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{lot.symbol}</span>
                    <span className="block text-xs text-faint">
                      {[lot.name, lot.tpPct ? `TP +${lot.tpPct}%` : "", lot.slPct ? `SL -${lot.slPct}%` : ""].filter(Boolean).join(" · ")}
                    </span>
                    {noteOn(lot.tokenId) ? <span className="mt-1 line-clamp-2 break-words text-xs text-muted">{noteOn(lot.tokenId)}</span> : null}
                  </span>
                  <span className={cn("text-sm font-semibold tabular-nums", open >= 0 ? "text-up" : "text-down")}>{pnl(open)}</span>
                  <ShareCardButton
                    target={{ kind: "position", tokenId: lot.tokenId, symbol: lot.symbol }}
                    fallback={() =>
                      downloadPnlCard({
                        symbol: lot.symbol,
                        entry: avg,
                        mark: px || avg,
                        pnlUsd: open,
                        pct: change,
                        label: "Open",
                      })
                    }
                  />
                  <button
                    type="button"
                    onClick={() => onSell(lot.tokenId, 1)}
                    className="h-8 rounded-full bg-down px-2.5 text-xs font-semibold text-fg"
                  >
                    Close
                  </button>
                </div>
                {detail ? <PositionFacts row={detail} chain={lot.chain} /> : null}
                {orders ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1">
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
                <div className="mt-2.5 flex flex-wrap gap-1">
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
        {recurring}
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
        <FillLog fills={book.fills} journal={{ entries: journal.entries, targets, onOpen: onJournal }} />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              const header = "time,side,symbol,usd,price,pnl,tags,note";
              const rows = book.fills.map((fill) => {
                const entry = journal.entries[fillKey("paper", fill)];
                // Prices of tiny coins need every digit, which csvCell would round away.
                return [new Date(fill.time).toISOString(), fill.side, csvCell(fill.symbol), fill.usd, fill.price, fill.pnl, csvCell(entry?.tags.join("; ")), csvCell(entry?.note)].join(",");
              });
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

/** Where each position's stop loss sits: the server order when there is one, else the on-device percent. */
function stopLevels(book: Book, orders: PaperOrder[] = []): Record<string, StopAt | undefined> {
  const out: Record<string, StopAt | undefined> = {};
  for (const lot of book.lots) {
    if (lot.slPct && lot.qty > 0) out[lot.tokenId] = { price: (lot.cost / lot.qty) * (1 - Math.min(100, lot.slPct) / 100), fraction: 1 };
    const own = orders.filter((order) => order.tokenId === lot.tokenId && order.status === "open" && order.side === "sell" && order.kind === "stop");
    // With several, the highest one fires first.
    const first = own.sort((a, b) => b.triggerPrice - a.triggerPrice)[0];
    if (first) out[lot.tokenId] = { price: first.triggerPrice, fraction: first.fraction };
  }
  return out;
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

/** Shown on an untouched paper book: three steps and the buttons to start them. */
function StartHere({
  paperOn,
  onEnablePaper,
  onQuickBuy,
  onGuides,
}: {
  paperOn: boolean;
  onEnablePaper?: () => void;
  onQuickBuy?: () => void;
  onGuides?: () => void;
}) {
  const steps = [
    ["Pick a coin", "Open one from the Coins list, or press / to search."],
    ["Buy $100 of paper money", "Nothing real moves. Your $10,000 starter balance is free."],
    ["Set a stop loss", "Decide where you would get out before you get in."],
  ];
  return (
    <section aria-labelledby="start-here-title" className="rounded-2xl border border-hot/30 bg-hot/5 p-4">
      <h3 id="start-here-title" className="font-display text-lg font-bold tracking-[-0.02em]">Start here</h3>
      <p className="mt-0.5 text-sm text-muted">This book is empty. Your first paper trade takes about a minute.</p>
      <ol className="mt-3 grid gap-2 sm:grid-cols-3">
        {steps.map(([title, body], index) => (
          <li key={title} className="rounded-xl border border-line bg-panel p-3">
            <span className="grid size-6 place-items-center rounded-full bg-hot text-xs font-bold text-bg" aria-hidden>
              {index + 1}
            </span>
            <p className="mt-2 text-sm font-semibold">{title}</p>
            <p className="mt-0.5 text-xs text-muted">{body}</p>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!paperOn && onEnablePaper ? (
          <button type="button" onClick={onEnablePaper} className="h-9 rounded-full bg-hot px-4 text-sm font-semibold text-bg">
            Turn on paper trading
          </button>
        ) : onQuickBuy ? (
          <button type="button" onClick={onQuickBuy} className="h-9 rounded-full bg-hot px-4 text-sm font-semibold text-bg">
            Quick buy
          </button>
        ) : null}
        {onGuides ? (
          <button type="button" onClick={onGuides} className="h-9 rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
            Guides
          </button>
        ) : null}
        <span className="hidden text-xs text-faint sm:inline">
          Tip: press <kbd className="rounded border border-line px-1">B</kbd> any time to quick buy.
        </span>
      </div>
    </section>
  );
}
