import { useMemo, useState } from "react";
import type { LiveFill } from "@/lib/live-fills";
import { walletClosed } from "@/lib/pnl-calendar-core";
import { statusText } from "@/lib/wallet-history-core";
import type { WalletHistory } from "@/lib/use-wallet-history";
import { cn, pnl } from "@/lib/utils";

/**
 * Portfolio card: each saved wallet's on-chain trade history, how far the read has got, and the
 * realized P&L it gives. The same fills feed the P&L calendar and the chart's wallet entry line.
 */
export function WalletHistoryCard({
  history,
  wallets,
  fills,
}: {
  history?: WalletHistory;
  wallets: { address: string; label: string }[];
  fills: LiveFill[];
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const rows = useMemo(
    () =>
      wallets.map((wallet) => {
        const mine = fills.filter((fill) => fill.wallet === wallet.address);
        const closed = walletClosed(mine);
        const realized = closed.reduce((sum, trade) => sum + trade.pnl, 0);
        const wins = closed.filter((trade) => trade.pnl > 0).length;
        const first = mine.reduce((min, fill) => Math.min(min, fill.time), Infinity);
        return { ...wallet, realized, closed: closed.length, wins, first: Number.isFinite(first) ? first : 0 };
      }),
    [wallets, fills],
  );

  return (
    <section className="rounded-2xl border border-line bg-panel px-3 py-3" aria-labelledby="wallet-history-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="wallet-history-title" className="text-sm font-semibold tracking-tight">
          Wallet trade history
        </h3>
        <p className="text-xs text-faint">Read from the Solana chain, every swap from any app</p>
      </div>
      {!history?.enabled ? (
        <p className="mt-2 text-sm text-muted">
          {wallets.length
            ? "Sign in to read your saved wallets' full trade history from the chain. Until then wallet P&L only counts swaps made here on this device."
            : "Save a wallet (Wallets in the header) to read its full trade history from the chain."}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {rows.map((row) => {
            const status = history.status[row.address];
            const reading = !status || !status.done;
            return (
              <li key={row.address} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {row.label || "Wallet"}{" "}
                    <span className="font-mono text-xs text-faint">
                      {row.address.slice(0, 4)}…{row.address.slice(-4)}
                    </span>
                  </p>
                  <p className={cn("text-xs", status?.error && !status.done ? "text-down" : "text-faint")} aria-live="polite">
                    {reading && !status?.error ? <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-hot align-middle" aria-hidden /> : null}
                    {statusText(status)}
                    {row.first ? ` · since ${new Date(row.first).toLocaleDateString(undefined, { month: "short", year: "numeric" })}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className={cn("text-sm font-semibold tabular-nums", row.realized > 0 ? "text-up" : row.realized < 0 ? "text-down" : "")}>
                      {row.closed ? pnl(row.realized) : "–"}
                    </p>
                    <p className="text-xs text-faint">{row.closed ? `${row.wins}/${row.closed} sells in profit` : "no closed trades yet"}</p>
                  </div>
                  <button
                    type="button"
                    className="tap h-8 rounded-full border border-line px-3 text-xs font-medium text-muted hover:bg-raise hover:text-fg disabled:opacity-50"
                    disabled={busy === row.address}
                    onClick={async () => {
                      setBusy(row.address);
                      try {
                        await history.rescan(row.address);
                      } finally {
                        setBusy(null);
                      }
                    }}
                    title="Forget what was read for this wallet and read its history again"
                  >
                    Read again
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 text-xs leading-relaxed text-faint">
        Realized P&amp;L uses average cost per coin. SOL is valued at that day's SOL price. Coins that arrived by transfer, and coin-for-coin swaps, have no known cost and are left out.
      </p>
    </section>
  );
}
