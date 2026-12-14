import { useEffect, useState } from "react";
import { ShieldAlert, Target, Wallet } from "lucide-react";
import { walletOrderLabel, type WalletOrder } from "@/lib/wallet-orders-core";
import { price, shortAddr } from "@/lib/utils";

/**
 * Approve cards for watched wallet orders that hit. MemeTrack can't sign, so a
 * stop loss, take profit or limit that hit waits here (and in a push / Telegram
 * alert) until the owner approves the swap in their wallet or skips it.
 */
export function WalletOrderPrompts({
  awaiting,
  activeWallet,
  busyId,
  offset,
  onApprove,
  onSkip,
}: {
  awaiting: WalletOrder[];
  activeWallet: string | null;
  busyId: string | null;
  /** Other prompt stacks showing (copy, snipe): sit above them. */
  offset: number;
  onApprove: (order: WalletOrder) => void;
  onSkip: (order: WalletOrder) => void;
}) {
  const now = useNow(awaiting.length > 0);
  const live = awaiting.filter((order) => !order.promptUntil || order.promptUntil > now).slice(0, 3);
  if (!live.length) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 px-3 lg:bottom-6 lg:items-end lg:px-6"
      style={offset > 0 ? { marginBottom: `${Math.min(offset, 3) * 8.25}rem` } : undefined}
      aria-live="assertive"
    >
      {live.map((order) => {
        const label = walletOrderLabel(order);
        const left = order.promptUntil ? Math.max(0, Math.ceil((order.promptUntil - now) / 1000)) : 0;
        const busy = busyId === order.id || order.status === "sending";
        const sell = order.side === "sell";
        const stop = sell && order.kind === "stop";
        const otherWallet = activeWallet != null && activeWallet !== order.wallet;
        const Icon = stop ? ShieldAlert : Target;
        return (
          <div
            key={order.id}
            role="group"
            aria-label={`${label} hit on ${order.symbol}`}
            className={`shadow-pop pointer-events-auto w-full max-w-sm rounded-2xl border bg-panel p-3.5 ${stop ? "border-down/50" : "border-hot/40"}`}
          >
            <div className="flex items-start gap-2.5">
              <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full ${stop ? "bg-down/15 text-down" : "bg-hot/15 text-hot"}`}>
                <Icon className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">
                  {label} hit: {order.symbol}
                  {order.hitPrice ? <span className="font-normal text-muted"> · {price(order.hitPrice)}</span> : null}
                </p>
                <p className="text-xs text-muted">
                  {sell ? `Sell ${Math.round(order.fraction * 100)}% of the bag` : `Buy ${order.sol} SOL`} from {shortAddr(order.wallet)} ·{" "}
                  <span className="tabular-nums">{left > 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : `${left}s`} left</span>
                </p>
                {order.reason && order.status === "triggered" ? <p className="mt-0.5 text-xs text-down">Last try: {order.reason}</p> : null}
                {otherWallet ? <p className="mt-0.5 text-xs text-faint">Switch to that wallet to approve.</p> : null}
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => onSkip(order)}
                className="h-9 flex-1 rounded-full border border-line text-sm font-semibold text-muted hover:bg-raise hover:text-fg disabled:opacity-60"
              >
                {sell ? "Keep" : "Skip"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onApprove(order)}
                className={`flex h-9 flex-[2] items-center justify-center gap-1.5 rounded-full text-sm font-semibold disabled:opacity-60 ${stop ? "bg-down text-fg" : "bg-hot text-bg"}`}
              >
                <Wallet className="size-4" aria-hidden />
                {busy ? "Check your wallet…" : activeWallet == null ? "Connect & approve" : sell ? "Approve sell" : "Approve buy"}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [on]);
  return now;
}
