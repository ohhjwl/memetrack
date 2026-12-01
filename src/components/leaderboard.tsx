import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { followTrader, getLeaderboard, getLeaderboardPrivacy, setLeaderboardHidden, type Board, type BoardWindow, type LeaderRow } from "@/lib/leaderboard";
import { cn, pnl } from "@/lib/utils";

/** Loads the paper-trading leaderboard and refreshes it every minute. */
export function useLeaderboard(ready: boolean) {
  const load = useServerFn(getLeaderboard);
  const [range, setRange] = useState<BoardWindow>("all");
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const ask = useRef(0);

  const refresh = useCallback(() => {
    if (!ready) return;
    const ticket = ++ask.current;
    setLoading(true);
    void load({ data: range })
      .then((next) => {
        if (ticket !== ask.current) return;
        setBoard(next);
        setError("");
      })
      .catch(() => {
        if (ticket === ask.current) setError("Couldn't load the board. Try again in a moment.");
      })
      .finally(() => {
        if (ticket === ask.current) setLoading(false);
      });
  }, [load, ready, range]);

  useEffect(() => {
    refresh();
    if (!ready) return;
    const id = globalThis.setInterval(refresh, 60_000);
    return () => globalThis.clearInterval(id);
  }, [refresh, ready]);

  return { board: board?.window === range ? board : null, range, setRange, refresh, loading, error };
}

export function searchBoard(rows: readonly LeaderRow[], query: string) {
  const q = query.trim().toLowerCase().replace(/^@/, "");
  if (!q) return [];
  return rows.filter((row) => row.name.toLowerCase().includes(q)).slice(0, 8);
}

function Face({ name }: { name: string }) {
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold ring-1 ring-inset ring-fg/10">
      {(name || "?").slice(0, 1).toUpperCase()}
    </span>
  );
}

function signedPct(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(Math.abs(value) >= 100 ? 0 : 1)}%`;
}

export function TraderBoard({
  board,
  range,
  onRange,
  loading,
  error,
  followed,
  followOnly,
  onFollowOnly,
  onOpen,
  onFollow,
}: {
  board: Board | null;
  range: BoardWindow;
  onRange: (range: BoardWindow) => void;
  loading: boolean;
  error: string;
  followed: string[];
  followOnly: boolean;
  onFollowOnly: () => void;
  onOpen: (id: string) => void;
  onFollow: (id: string) => void;
}) {
  const follow = useServerFn(followTrader);
  const rows = (board?.rows ?? []).filter((row) => !followOnly || followed.includes(row.id));
  const mine = board?.mine ?? null;
  const showMine = mine && !(mine.rank && rows.some((row) => row.me));

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight">Traders</h2>
          <p className="truncate text-[11px] text-faint" title="Ranked by paper-trading results on MemeTrack. Every account starts with $10,000 of paper cash.">
            {range === "all" ? "Paper P&L, all time" : "Closed paper P&L, 7 days"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {(
            [
              ["all", "All"],
              ["7d", "7D"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onRange(id)}
              className={cn("h-7 rounded-full px-2.5 text-xs font-medium", range === id ? "bg-chip text-fg" : "text-faint hover:bg-raise hover:text-fg")}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={onFollowOnly}
            className={cn("h-7 rounded-full px-2.5 text-xs font-medium", followOnly ? "bg-fg text-bg" : "text-faint hover:bg-raise hover:text-fg")}
          >
            Following
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!board && loading ? (
          Array.from({ length: 6 }).map((_, index) => <div key={index} className="mx-3 my-2 h-10 animate-pulse rounded-xl bg-raise" />)
        ) : error && !board ? (
          <p className="px-3 py-4 text-sm text-muted">{error}</p>
        ) : rows.length === 0 ? (
          <div className="px-3 py-5 text-sm text-muted">
            {followOnly ? (
              <p>None of the traders you follow are on this board yet.</p>
            ) : range === "7d" ? (
              <p>No one has closed a paper trade in the last 7 days yet. Sell a paper position to get on this board.</p>
            ) : (
              <>
                <p className="font-medium text-fg">The board is empty for now.</p>
                <p className="mt-1">Make a paper trade and you&apos;ll show up here. Everyone starts with $10,000 of paper cash.</p>
              </>
            )}
          </div>
        ) : (
          rows.map((row) => {
            const on = followed.includes(row.id);
            return (
              <div
                key={row.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpen(row.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") onOpen(row.id);
                }}
                className={cn("group flex w-full cursor-pointer items-center gap-2.5 border-b border-line/60 px-3 py-2.5 text-left hover:bg-raise", row.me && "bg-raise/60")}
              >
                <span className="w-5 shrink-0 text-center text-[11px] tabular-nums text-faint">{row.rank}</span>
                <Face name={row.name} />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-[13px] font-medium">{row.name}</span>
                    {row.me ? <span className="shrink-0 rounded-full bg-chip px-1.5 text-[10px] font-semibold text-muted">You</span> : null}
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] tabular-nums">
                    <span className={cn("font-semibold", row.pnl >= 0 ? "text-up" : "text-down")}>{pnl(row.pnl)}</span>
                    <span className="text-faint">{signedPct(row.returnPct)}</span>
                  </span>
                </span>
                {row.me ? null : (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onFollow(row.id);
                      // Mirror to the account so the trader's follower count is real.
                      void follow({ data: { id: row.id, on: !on } }).catch(() => {});
                    }}
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium",
                      on ? "bg-fg text-bg" : "border border-line text-muted hover:border-faint hover:text-fg",
                    )}
                  >
                    {on ? "Following" : "Follow"}
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
      {showMine ? (
        <div className="flex items-center gap-2.5 border-t border-line px-3 py-2 text-[11px]">
          <span className="font-semibold text-fg">You</span>
          <span className="min-w-0 flex-1 truncate text-faint">
            {mine.hidden ? "Hidden from the board" : mine.rank ? `Rank ${mine.rank}` : "Not ranked yet"} · {mine.trades}{" "}
            {mine.trades === 1 ? "trade" : "trades"}
          </span>
          <span className={cn("font-semibold tabular-nums", mine.pnl >= 0 ? "text-up" : "text-down")}>{pnl(mine.pnl)}</span>
        </div>
      ) : null}
    </>
  );
}

/** Settings card: show or hide yourself on the leaderboard. */
export function LeaderboardPrivacyCard({ nameKey }: { nameKey: string }) {
  const load = useServerFn(getLeaderboardPrivacy);
  const save = useServerFn(setLeaderboardHidden);
  const [state, setState] = useState<{ hidden: boolean; named: boolean; shownAs: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void load()
      .then(setState)
      .catch(() => setState(null));
  }, [load, nameKey]);

  if (!state) return null;
  return (
    <section className="mx-auto mt-3 w-full max-w-xl rounded-2xl border border-line bg-panel p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight">Trader leaderboard</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            {state.hidden ? (
              "You're hidden. Your paper trades still count, but other people can't see your name, results or trades."
            ) : (
              <>
                Others see you as <span className="font-semibold text-fg">{state.shownAs}</span> with your paper P&amp;L, win
                rate and recent paper trades. Your email, account name and real wallets are never shown.{" "}
                {state.named ? "Change the name with Display name above." : "Set a Display name above to use a name of your own."}
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={!state.hidden}
          aria-label="Show me on the leaderboard"
          disabled={busy}
          onClick={() => {
            const hidden = !state.hidden;
            setBusy(true);
            void save({ data: hidden })
              .then((next) => {
                setState({ ...state, hidden: next.hidden });
                toast(next.hidden ? "Hidden from the leaderboard" : "Showing on the leaderboard");
              })
              .catch(() => toast("Couldn't save that. Try again."))
              .finally(() => setBusy(false));
          }}
          className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", state.hidden ? "bg-line" : "bg-up")}
        >
          <span className={cn("absolute top-0.5 size-5 rounded-full bg-bg shadow transition-[left]", state.hidden ? "left-0.5" : "left-[1.375rem]")} />
        </button>
      </div>
    </section>
  );
}
