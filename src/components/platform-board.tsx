import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { BoardStats, ResultBar } from "@/components/board-stats";
import { RowButton } from "@/components/controls";
import { PLATFORM_LABEL, PLATFORMS, type PlatformBoard, type PlatformId, type PlatformRow, type PlatformWindow } from "@/lib/platform-board-core";
import { usePlatformBoard } from "@/lib/platform-board";
import { refKey } from "@/lib/platform-profile-core";
import { cn } from "@/lib/utils";

/** $3.6M, $24.3K, $812 with a sign. Platform boards run into the millions. */
export function compactPnl(n: number) {
  const sign = n >= 0 ? "+" : "-";
  const abs = Math.abs(n);
  const body =
    abs >= 1e9 ? `${(abs / 1e9).toFixed(2)}B` : abs >= 1e6 ? `${(abs / 1e6).toFixed(2)}M` : abs >= 1e4 ? `${(abs / 1e3).toFixed(1)}K` : abs.toFixed(0);
  return `${sign}$${body}`;
}

function pct(fraction: number) {
  const value = fraction * 100;
  return `${value >= 0 ? "+" : ""}${value.toFixed(Math.abs(value) >= 100 ? 0 : 1)}%`;
}

function Face({ name, platform }: { name: string; platform: PlatformId }) {
  return (
    <span
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold ring-1 ring-inset ring-fg/10",
        platform === "pumpfun" ? "bg-up/15 text-up" : platform === "axiom" || platform === "hyperliquid" ? "bg-chip text-fg" : "bg-hot/15 text-hot",
      )}
    >
      {(name || "?")
        .replace(/^[^\p{L}\p{N}]+/u, "")
        .slice(0, 1)
        .toUpperCase() || "?"}
    </span>
  );
}

function Row({ row, rows, platform, onOpen, onWallet }: { row: PlatformRow; rows: { pnl: number }[]; platform: PlatformId; onOpen: (id: string) => void; onWallet?: (address: string) => void }) {
  const stats = [
    row.winRate != null ? `${Math.round(row.winRate * 100)}% win` : null,
    row.trades != null ? `${row.trades.toLocaleString()} ${platform === "axiom" ? "trades" : "closed"}` : null,
  ].filter(Boolean);
  return (
    <div className="relative flex w-full items-center gap-2.5 border-b border-line/60 px-3 py-2.5 hover:bg-raise">
      <RowButton label={`${row.name}, rank ${row.rank}, ${compactPnl(row.realized)}. Open profile`} onClick={() => onOpen(refKey({ platform, id: row.id }))} />
      <span className="w-5 shrink-0 text-center text-[0.6875rem] tabular-nums text-faint">{row.rank}</span>
      <Face name={row.name} platform={platform} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[0.8125rem] font-medium">{row.name}</span>
          {row.tag ? <span className="shrink-0 rounded-full bg-chip px-1.5 text-[0.625rem] font-medium text-muted">{row.tag}</span> : null}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-[0.6875rem] tabular-nums">
          <span className={cn("font-semibold", row.realized >= 0 ? "text-up" : "text-down")}>{compactPnl(row.realized)}</span>
          {row.roi != null ? <span className="text-faint">{pct(row.roi)}</span> : null}
          {stats.length ? <span className="truncate text-faint">· {stats.join(" · ")}</span> : null}
        </span>
        <ResultBar pnl={row.realized} rows={rows} />
      </span>
      {row.wallet && onWallet ? (
        <button
          type="button"
          onClick={() => onWallet(row.wallet!)}
          className="tap relative z-10 grid size-7 shrink-0 place-items-center rounded-full border border-line text-muted hover:border-faint hover:text-fg"
          aria-label={`Track ${row.name}'s wallet`}
          title="Open in the wallet tracker"
        >
          <Wallet className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

/** The list part of a pump.fun / Fomo / Axiom / Hyperliquid board. Header and tabs live in TraderBoard. */
export function PlatformBoardList({
  platform,
  board,
  loading,
  error,
  onOpen,
  onWallet,
}: {
  platform: PlatformId;
  board: PlatformBoard | null;
  loading: boolean;
  error: string;
  /** Open a trader's profile, as "platform:id". */
  onOpen: (id: string) => void;
  onWallet?: (address: string) => void;
}) {
  const label = PLATFORM_LABEL[platform];
  const results = (board?.rows ?? []).map((row) => ({ pnl: row.realized, winRate: row.winRate, trades: row.trades }));
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!board && loading ? (
          Array.from({ length: 6 }).map((_, index) => <div key={index} className="mx-3 my-2 h-10 animate-pulse rounded-xl bg-raise" />)
        ) : error && !board ? (
          <p className="px-3 py-4 text-sm text-muted">{error}</p>
        ) : board?.status === "needs-key" ? (
          <div className="px-3 py-5 text-sm text-muted">
            <p className="font-medium text-fg">{label} board isn&apos;t switched on yet.</p>
            <p className="mt-1">
              {label} has no public leaderboard API, so this board reads Solana Tracker&apos;s on-chain {label} rankings. It needs a free Solana Tracker API key
              on the server (<code className="text-fg">SOLANA_TRACKER_API_KEY</code>).
            </p>
          </div>
        ) : board?.status === "unavailable" ? (
          <p className="px-3 py-4 text-sm text-muted">The {label} board isn&apos;t answering right now. Try again in a few minutes.</p>
        ) : !board || board.rows.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted">No {label} traders for this window yet.</p>
        ) : (
          <>
            <BoardStats rows={results} />
            {board.rows.map((row) => (
              <Row key={`${row.rank}:${row.url}`} row={row} rows={results} platform={platform} onOpen={onOpen} onWallet={onWallet} />
            ))}
          </>
        )}
      </div>
      {board && board.status === "ok" ? (
        <p className="border-t border-line px-3 py-2 text-[0.625rem] leading-snug text-faint">
          {board.note ? `${board.note} ` : ""}Data from{" "}
          <a href={board.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-fg">
            {board.source}
          </a>
          , not MemeTrack accounts.
        </p>
      ) : null}
    </>
  );
}

const PANEL_KEY = "mt-platform-panel";

/**
 * Desk panel: one pump.fun / Fomo / Axiom / Hyperliquid board on its own, so it can sit next to
 * the MemeTrack Traders board. The pick is remembered on this device.
 */
export function PlatformPanel({ onOpen, onWallet }: { onOpen: (id: string) => void; onWallet?: (address: string) => void }) {
  const [platform, setPlatform] = useState<PlatformId>(PLATFORMS[0]);
  const [range, setRange] = useState<PlatformWindow>("7d");
  useEffect(() => {
    try {
      const saved = globalThis.localStorage?.getItem(PANEL_KEY);
      if (PLATFORMS.includes(saved as PlatformId)) setPlatform(saved as PlatformId);
    } catch {
      /* private mode */
    }
  }, []);
  const pick = (next: PlatformId) => {
    setPlatform(next);
    try {
      globalThis.localStorage?.setItem(PANEL_KEY, next);
    } catch {
      /* private mode */
    }
  };
  const external = usePlatformBoard(platform, range);
  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight">Platform traders</h2>
          <p className="truncate text-[0.6875rem] text-faint">
            {PLATFORM_LABEL[platform]} {platform === "hyperliquid" ? "account" : "realized"} P&amp;L, {range === "7d" ? "7 days" : "30 days"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {(
            [
              ["7d", "7D"],
              ["30d", "30D"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={range === id}
              onClick={() => setRange(id)}
              className={cn("h-7 rounded-full px-2.5 text-xs font-medium", range === id ? "bg-chip text-fg" : "text-faint hover:bg-raise hover:text-fg")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div role="tablist" aria-label="Platform" className="no-scrollbar flex items-center gap-0.5 overflow-x-auto border-b border-line px-1.5 py-1.5">
        {PLATFORMS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={platform === id}
            onClick={() => pick(id)}
            className={cn("h-7 shrink-0 rounded-full px-2 text-xs font-medium", platform === id ? "bg-hot text-bg" : "text-muted hover:bg-raise hover:text-fg")}
          >
            {PLATFORM_LABEL[id]}
          </button>
        ))}
      </div>
      <PlatformBoardList platform={platform} board={external.board} loading={external.loading} error={external.error} onOpen={onOpen} onWallet={onWallet} />
    </>
  );
}
