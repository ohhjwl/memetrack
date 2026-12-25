import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { RowButton, Switch } from "@/components/controls";
import { followTrader, getLeaderboard, getLeaderboardPrivacy, setLeaderboardHidden, type Board, type BoardWindow, type LeaderRow } from "@/lib/leaderboard";
import { cn, pnl } from "@/lib/utils";
import { BoardStats, ResultBar } from "@/components/board-stats";
import { PlatformBoardList } from "@/components/platform-board";
import { PLATFORM_LABEL, PLATFORMS, type PlatformId, type PlatformWindow } from "@/lib/platform-board-core";
import { usePlatformBoard } from "@/lib/platform-board";
import { InviteBadgeChip } from "@/components/invite-badge";
import { getInviterBoard, type InviterBoard, type InviterWindow } from "@/lib/referrals";
import { INVITE_BADGES, limeName } from "@/lib/referrals-core";

/** Which board the Traders panel shows: MemeTrack paper traders, top inviters, or pump.fun / Fomo / Axiom / Hyperliquid. */
type BoardSource = "memetrack" | "inviters" | PlatformId;
const SOURCE_KEY = "mt-trader-source";
const SOURCES: readonly BoardSource[] = ["memetrack", "inviters", ...PLATFORMS];

/** Top inviters, loaded only while that tab is open. */
function useInviterBoard(on: boolean) {
  const load = useServerFn(getInviterBoard);
  const [range, setRange] = useState<InviterWindow>("30d");
  const [board, setBoard] = useState<InviterBoard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const ask = useRef(0);
  useEffect(() => {
    if (!on) return;
    const run = () => {
      const ticket = ++ask.current;
      setLoading(true);
      void load({ data: range })
        .then((next) => {
          if (ticket !== ask.current) return;
          setBoard(next);
          setError("");
        })
        .catch(() => {
          if (ticket === ask.current) setError("Couldn't load top inviters. Sign in, or try again in a moment.");
        })
        .finally(() => {
          if (ticket === ask.current) setLoading(false);
        });
    };
    run();
    const id = globalThis.setInterval(run, 120_000);
    return () => globalThis.clearInterval(id);
  }, [load, on, range]);
  return { board: board?.window === range ? board : null, range, setRange, loading, error };
}

function sourceLabel(id: BoardSource) {
  if (id === "memetrack") return "MemeTrack";
  if (id === "inviters") return "Inviters";
  return PLATFORM_LABEL[id];
}

function readSource(): BoardSource {
  try {
    const saved = globalThis.localStorage?.getItem(SOURCE_KEY);
    return SOURCES.includes(saved as BoardSource) ? (saved as BoardSource) : "memetrack";
  } catch {
    return "memetrack";
  }
}

/** The picked board, remembered on this device. */
function useBoardSource() {
  const [source, setSource] = useState<BoardSource>("memetrack");
  useEffect(() => setSource(readSource()), []);
  const pick = useCallback((next: BoardSource) => {
    setSource(next);
    try {
      globalThis.localStorage?.setItem(SOURCE_KEY, next);
    } catch {
      /* private mode: the choice just isn't remembered */
    }
  }, []);
  return [source, pick] as const;
}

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
  onWallet,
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
  /** Open a wallet from a platform board in the wallet tracker. */
  onWallet?: (address: string) => void;
}) {
  const follow = useServerFn(followTrader);
  const [source, setSource] = useBoardSource();
  const [platformRange, setPlatformRange] = useState<PlatformWindow>("7d");
  const inviters = source === "inviters";
  const platform = source === "memetrack" || source === "inviters" ? null : source;
  const external = usePlatformBoard(platform, platformRange);
  const invites = useInviterBoard(inviters);
  const rows = (board?.rows ?? []).filter((row) => !followOnly || followed.includes(row.id));
  const mine = board?.mine ?? null;
  const showMine = mine && !(mine.rank && rows.some((row) => row.me));

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight">Traders</h2>
          {inviters ? (
            <p className="truncate text-[0.6875rem] text-faint" title="Ranked by friends who joined with their invite link and made 3+ paper trades.">
              Top inviters, {invites.range === "30d" ? "30 days" : "all time"}
            </p>
          ) : platform ? (
            <p className="truncate text-[0.6875rem] text-faint" title={`Top ${PLATFORM_LABEL[platform]} traders by profit, from public data providers.`}>
              {PLATFORM_LABEL[platform]} {platform === "hyperliquid" ? "account" : "realized"} P&amp;L, {platformRange === "7d" ? "7 days" : "30 days"}
            </p>
          ) : (
            <p className="truncate text-[0.6875rem] text-faint" title="Ranked by paper-trading results on MemeTrack. Every account starts with $10,000 of paper cash.">
              {range === "all" ? "Paper P&L, all time" : "Closed paper P&L, 7 days"}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {(inviters
            ? ([
                ["30d", "30D"],
                ["all", "All"],
              ] as const)
            : platform
            ? ([
                ["7d", "7D"],
                ["30d", "30D"],
              ] as const)
            : ([
                ["all", "All"],
                ["7d", "7D"],
              ] as const)
          ).map(([id, label]) => {
            const on = inviters ? invites.range === id : platform ? platformRange === id : range === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  inviters ? invites.setRange(id as InviterWindow) : platform ? setPlatformRange(id as PlatformWindow) : onRange(id as BoardWindow)
                }
                className={cn("h-7 rounded-full px-2.5 text-xs font-medium", on ? "bg-chip text-fg" : "text-faint hover:bg-raise hover:text-fg")}
              >
                {label}
              </button>
            );
          })}
          {platform || inviters ? null : (
            <button
              type="button"
              aria-pressed={followOnly}
              onClick={onFollowOnly}
              className={cn("h-7 rounded-full px-2.5 text-xs font-medium", followOnly ? "bg-fg text-bg" : "text-faint hover:bg-raise hover:text-fg")}
            >
              Following
            </button>
          )}
        </div>
      </div>
      <div role="tablist" aria-label="Leaderboard" className="no-scrollbar flex items-center gap-0.5 overflow-x-auto border-b border-line px-1.5 py-1.5">
        {SOURCES.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={source === id}
            onClick={() => setSource(id)}
            className={cn("h-7 shrink-0 rounded-full px-2 text-xs font-medium", source === id ? "bg-hot text-bg" : "text-muted hover:bg-raise hover:text-fg")}
          >
            {sourceLabel(id)}
          </button>
        ))}
      </div>
      {inviters ? (
        <InviterBoardList board={invites.board} loading={invites.loading} error={invites.error} onOpen={onOpen} />
      ) : platform ? (
        <PlatformBoardList platform={platform} board={external.board} loading={external.loading} error={external.error} onOpen={onOpen} onWallet={onWallet} />
      ) : (
        <>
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
          <>
          <BoardStats rows={rows.map((row) => ({ pnl: row.pnl, winRate: row.winRate == null ? null : row.winRate / 100, trades: row.trades }))} />
          {rows.map((row) => {
            const on = followed.includes(row.id);
            return (
              <div
                key={row.id}
                className={cn("group relative flex w-full items-center gap-2.5 border-b border-line/60 px-3 py-2.5 text-left hover:bg-raise", row.me && "bg-raise/60")}
              >
                <RowButton label={`${row.name}, rank ${row.rank}, ${pnl(row.pnl)}. Open profile`} onClick={() => onOpen(row.id)} />
                <span className="w-5 shrink-0 text-center text-[0.6875rem] tabular-nums text-faint">{row.rank}</span>
                <Face name={row.name} />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className={cn("truncate text-[0.8125rem] font-medium", limeName(row.badge) && "text-hot")}>{row.name}</span>
                    <InviteBadgeChip id={row.badge} compact />
                    {row.me ? <span className="shrink-0 rounded-full bg-chip px-1.5 text-[0.625rem] font-semibold text-muted">You</span> : null}
                  </span>
                  <span className="flex items-center gap-1.5 text-[0.6875rem] tabular-nums">
                    <span className={cn("font-semibold", row.pnl >= 0 ? "text-up" : "text-down")}>{pnl(row.pnl)}</span>
                    <span className="text-faint">{signedPct(row.returnPct)}</span>
                    <span className="truncate text-faint">
                      {[row.winRate != null ? `${Math.round(row.winRate)}% win` : "", `${row.trades.toLocaleString()} ${row.trades === 1 ? "trade" : "trades"}`].filter(Boolean).map((part) => `· ${part}`).join(" ")}
                    </span>
                  </span>
                  <ResultBar pnl={row.pnl} rows={rows} />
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
                      "relative z-10 shrink-0 rounded-full px-2.5 py-1 text-[0.6875rem] font-medium",
                      on ? "bg-fg text-bg" : "border border-line text-muted hover:border-faint hover:text-fg",
                    )}
                  >
                    {on ? "Following" : "Follow"}
                  </button>
                )}
              </div>
            );
          })}
          </>
        )}
      </div>
      {showMine ? (
        <div className="flex items-center gap-2.5 border-t border-line px-3 py-2 text-[0.6875rem]">
          <span className="font-semibold text-fg">You</span>
          <span className="min-w-0 flex-1 truncate text-faint">
            {mine.hidden ? "Hidden from the board" : mine.rank ? `Rank ${mine.rank}` : "Not ranked yet"} · {mine.trades}{" "}
            {mine.trades === 1 ? "trade" : "trades"}
          </span>
          <span className={cn("font-semibold tabular-nums", mine.pnl >= 0 ? "text-up" : "text-down")}>{pnl(mine.pnl)}</span>
        </div>
      ) : null}
        </>
      )}
    </>
  );
}

/** Top inviters list (Traders board "Inviters" tab). Rows open the trader profile. */
function InviterBoardList({
  board,
  loading,
  error,
  onOpen,
}: {
  board: InviterBoard | null;
  loading: boolean;
  error: string;
  onOpen: (id: string) => void;
}) {
  const rows = board?.rows ?? [];
  const mine = board?.mine ?? null;
  const showMine = mine && !rows.some((row) => row.me);
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!board && loading ? (
          Array.from({ length: 6 }).map((_, index) => <div key={index} className="mx-3 my-2 h-10 animate-pulse rounded-xl bg-raise" />)
        ) : error && !board ? (
          <p className="px-3 py-4 text-sm text-muted">{error}</p>
        ) : rows.length === 0 ? (
          <div className="px-3 py-5 text-sm text-muted">
            <p className="font-medium text-fg">No inviters on the board yet.</p>
            <p className="mt-1">
              Share your invite link from Settings. When a friend joins and makes 3 paper trades, you show up here and earn the{" "}
              {INVITE_BADGES[0].label} badge.
            </p>
          </div>
        ) : (
          rows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => onOpen(row.id)}
              className={cn("flex w-full cursor-pointer items-center gap-2.5 border-b border-line/60 px-3 py-2.5 text-left hover:bg-raise", row.me && "bg-raise/60")}
            >
              <span className="w-5 shrink-0 text-center text-[0.6875rem] tabular-nums text-faint">{row.rank}</span>
              <Face name={row.name} />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className={cn("truncate text-[0.8125rem] font-medium", limeName(row.badge) && "text-hot")}>{row.name}</span>
                  {row.me ? <span className="shrink-0 rounded-full bg-chip px-1.5 text-[0.625rem] font-semibold text-muted">You</span> : null}
                </span>
                <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[0.6875rem] tabular-nums text-faint">
                  <InviteBadgeChip id={row.badge} />
                  <span className="truncate">{row.joined} joined</span>
                </span>
              </span>
              <span className="w-11 shrink-0 text-right">
                <span className="block text-[0.8125rem] font-semibold tabular-nums text-fg">{row.active}</span>
                <span className="block text-[0.625rem] text-faint">active</span>
              </span>
            </button>
          ))
        )}
      </div>
      {showMine ? (
        <div className="flex items-center gap-2.5 border-t border-line px-3 py-2 text-[0.6875rem]">
          <span className="font-semibold text-fg">You</span>
          <span className="min-w-0 flex-1 truncate text-faint">
            {mine.hidden ? "Hidden from the board" : mine.rank ? `Rank ${mine.rank}` : "Not ranked yet"} · {mine.joined} joined
          </span>
          <InviteBadgeChip id={mine.badge} compact />
          <span className="font-semibold tabular-nums">{mine.active} active</span>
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
    <section className="w-full rounded-2xl border border-line bg-panel p-5">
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
                {state.named ? "Change it with Display name under Account." : "Set a Display name under Account to use a name of your own."}
              </>
            )}
          </p>
        </div>
        <Switch
          on={!state.hidden}
          label="Show me on the leaderboard"
          disabled={busy}
          onChange={() => {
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
        />
      </div>
    </section>
  );
}
