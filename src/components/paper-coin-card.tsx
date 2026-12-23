import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getPaperCoinDetail, removePaperCoin } from "@/lib/paper-coins";
import { agoLabel as ago, type PaperCoinDetail } from "@/lib/coin-maker-core";
import type { Token } from "@/lib/market";
import { cn, money } from "@/lib/utils";

/** What the desk hands the coin screen for coins made on MemeTrack. */
export type MadeCoinActions = {
  onTrader: (boardId: string) => void;
  /** Admins can take any paper coin down. */
  canRemove: boolean;
  onRemoved: (tokenId: string) => void;
};

/** Sits where the safety and holder cards go on real coins: who made it, how far along it is, who holds it. */
export function PaperCoinCard({ token, actions }: { token: Token; actions?: MadeCoinActions }) {
  const [detail, setDetail] = useState<PaperCoinDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let stop = false;
    setDetail(null);
    const pull = () => {
      if (document.hidden) return;
      void getPaperCoinDetail({ data: { id: token.address } })
        .then((next) => {
          if (stop) return;
          setDetail(next);
          setFailed(next === null);
        })
        .catch(() => !stop && setFailed(true));
    };
    pull();
    const timer = window.setInterval(pull, 8_000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [token.address]);

  async function remove() {
    setAsking(false);
    const result = await removePaperCoin({ data: { id: token.address } }).catch(() => ({ ok: false as const, reason: "Couldn't take it down. Try again." }));
    if (!result.ok) return void toast(result.reason);
    toast(`${token.symbol} was taken down`);
    actions?.onRemoved(token.id);
  }

  const who = (person: { name: string; boardId: string | null }) =>
    person.boardId && actions ? (
      <button type="button" onClick={() => person.boardId && actions.onTrader(person.boardId)} className="min-w-0 truncate font-medium text-fg underline-offset-2 hover:underline">
        {person.name}
      </button>
    ) : (
      <span className="min-w-0 truncate font-medium text-fg">{person.name}</span>
    );

  return (
    <section aria-label={`About ${token.symbol}`} className="border-b border-line p-3 text-sm">
      <p className="rounded-xl bg-hot/10 px-3 py-2 text-xs text-muted">
        <span className="font-semibold text-hot">Paper coin.</span> Made on MemeTrack and pretend. It isn't on any blockchain and can't be bought with real money.
      </p>
      {detail ? (
        <>
          {detail.removed ? <p className="mt-2 text-xs text-down">This coin was taken down. You can still sell what you hold.</p> : null}
          <p className="mt-3 flex min-w-0 items-baseline gap-1 text-xs text-faint">
            Made by {who(detail.creator)}
            {token.created ? <span className="shrink-0">· {ago(token.created)}</span> : null}
          </p>
          {detail.description ? <p className="mt-2 whitespace-pre-line break-words text-muted">{detail.description}</p> : null}
          {detail.links.length ? (
            <p className="mt-2 flex flex-wrap gap-3 text-xs">
              {detail.links.map((link) => (
                <a key={link.label} href={link.url} target="_blank" rel="noreferrer nofollow ugc" className="font-medium text-muted underline underline-offset-2 hover:text-fg">
                  {link.label}
                </a>
              ))}
            </p>
          ) : null}
          <div className="mt-3">
            <div className="flex justify-between text-xs">
              <span className="text-faint">{detail.graduated ? "Graduated" : "On its way to graduating"}</span>
              <span className="tabular-nums text-muted">{(detail.sold * 100).toFixed(1)}% sold · {money(detail.raised)} in</span>
            </div>
            <div
              role="progressbar"
              aria-label="Progress to graduation"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(detail.graduated ? 100 : detail.progress)}
              className="mt-1.5 h-2 overflow-hidden rounded-full bg-chip"
            >
              <div className="h-full rounded-full bg-hot" style={{ width: `${detail.graduated ? 100 : detail.progress}%` }} />
            </div>
          </div>
          <p className="eyebrow mt-4">Holders · {detail.holders.toLocaleString("en-US")}</p>
          {detail.top.length ? (
            <ul className="mt-1.5 space-y-1.5 text-xs">
              {detail.top.map((row, index) => (
                <li key={`${row.boardId ?? "private"}-${index}`} className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    {who(row)}
                    {row.creator ? <span className="shrink-0 rounded-full bg-chip px-1.5 text-[0.625rem] text-muted">Maker</span> : null}
                  </span>
                  <span className={cn("tabular-nums", row.pct >= 10 ? "text-down" : "text-muted")}>{row.pct < 0.1 ? "<0.1" : row.pct.toFixed(1)}%</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-faint">Nobody holds it yet.</p>
          )}
          {detail.trades.length ? (
            <>
              <p className="eyebrow mt-4">Latest trades</p>
              <ul className="mt-1.5 space-y-1.5 text-xs">
                {detail.trades.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-muted">
                      <span className={row.side === "buy" ? "text-up" : "text-down"}>{row.side === "buy" ? "Buy" : "Sell"}</span> {row.name}
                    </span>
                    <span className="shrink-0 tabular-nums text-faint">
                      {money(row.usd)} · {ago(row.at)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {actions?.canRemove && !detail.removed ? (
            <div className="mt-4 flex gap-2">
              {asking ? (
                <>
                  <button type="button" onClick={() => void remove()} className="h-8 rounded-full bg-down px-3 text-xs font-semibold text-bg">
                    Take down
                  </button>
                  <button type="button" onClick={() => setAsking(false)} className="h-8 rounded-full border border-line px-3 text-xs font-medium">
                    Keep
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setAsking(true)} className="h-8 rounded-full border border-line px-3 text-xs font-medium text-muted hover:text-fg">
                  Take down (admin)
                </button>
              )}
            </div>
          ) : null}
        </>
      ) : (
        <p className="mt-3 text-xs text-faint">{failed ? "Couldn't load this coin's details. Trying again." : "Loading…"}</p>
      )}
    </section>
  );
}
