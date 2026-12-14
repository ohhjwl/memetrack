import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type { RugReport, Token } from "@/lib/market";
import type { LaunchCheck } from "@/lib/launch-check-core";
import { hasSafety, safetyKey, scoreRug, toneOf, useRugReport, type Safety } from "@/lib/safety";
import { useLaunchCheck } from "@/lib/launch-check";
import { LIVE_MS, ROW_MS, useRugWatch } from "@/lib/rug-watch";
import { ago, liquidityDrain, readFunding, readWatch, type DevMove, type GroupNow, type RugWatch } from "@/lib/rug-watch-core";
import { useHolders } from "@/lib/holders";
import { cn } from "@/lib/utils";

/** Flags from the live rug watch, shown in red with a pulse wherever they appear. */
const LIVE_FLAGS = ["Liquidity drained", "Dev selling", "Dev moving coins", "Dev sold out", "Bundle dumping", "Snipers dumping"];
const isLiveFlag = (flag: string) => LIVE_FLAGS.includes(flag) || flag.startsWith("Insiders hold");

const TONE_TEXT = { up: "text-up", hot: "text-hot", down: "text-down", faint: "text-faint" } as const;
const TONE_BG = { up: "bg-up", hot: "bg-hot", down: "bg-down", faint: "bg-faint" } as const;
const TONE_PILL = {
  up: "bg-up/12 text-up ring-up/25",
  hot: "bg-hot/12 text-hot ring-hot/25",
  down: "bg-down/12 text-down ring-down/25",
  faint: "bg-chip/60 text-faint ring-line",
} as const;

/** Breakdown shared by the list popover and the coin page card. */
export function SafetyBreakdown({ safety, loading, chain }: { safety: Safety; loading?: boolean; chain: string }) {
  if (!hasSafety(chain)) {
    return <p className="text-xs leading-relaxed text-muted">Safety scores cover Solana, Ethereum, Base, BNB, Arbitrum and Avalanche coins.</p>;
  }
  const source = chain === "solana" ? "RugCheck" : "GoPlus";
  if (safety.score == null) {
    return (
      <p className="text-xs leading-relaxed text-muted">
        {loading ? `Checking ${source}…` : `${source} has no report for this coin yet. Very new coins can take a few minutes.`}
      </p>
    );
  }
  return (
    <div className="space-y-2.5">
      {safety.parts.map((part) => {
        const tone = toneOf(part.score);
        return (
          <div key={part.id}>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-medium text-fg">{part.title}</span>
              <span className={cn("font-semibold tabular-nums", TONE_TEXT[tone])}>{part.score ?? "—"}</span>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-chip">
              <div className={cn("h-full rounded-full", TONE_BG[tone])} style={{ width: `${part.score ?? 0}%` }} />
            </div>
            {part.notes.length > 0 ? (
              <ul className="mt-1 space-y-0.5 text-[0.6875rem] leading-snug text-faint">
                {part.notes.slice(0, 3).map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** `seen`: has been on screen once (stays true). `visible`: on screen now (for live polling). */
function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const on = entries.some((entry) => entry.isIntersecting);
        setVisible(on);
        if (on) setSeen(true);
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, seen, visible] as const;
}

/**
 * Compact score pill for token rows. Loads its RugCheck report only once the row scrolls into view.
 * Hover (mouse) or tap (touch) opens the breakdown. Clicks never reach the row underneath.
 */
export function SafetyBadge({
  token,
  className,
  compact = false,
  deep = false,
}: {
  token: Pick<Token, "address" | "chain" | "symbol">;
  className?: string;
  /** Icon only, for tight tiles. The number shows in the breakdown. "phone" = icon only below `sm`. */
  compact?: boolean | "phone";
  /** Also run the on-chain launch check (bundles, snipers, dev history) once on screen. Off for long
   * lists, which still use a check this device already has. */
  deep?: boolean;
}) {
  const solana = token.chain === "solana";
  const graded = hasSafety(token.chain);
  const [ref, seen, visible] = useOnScreen<HTMLSpanElement>();
  const { report, loading } = useRugReport(safetyKey(token), seen);
  const { check } = useLaunchCheck(solana ? token.address : null, deep && seen);
  // Deep badges also keep the live rug watch fresh while on screen; others read what this tab has.
  const { watch } = useRugWatch(solana ? token.address : null, deep && visible && check?.scan ? ROW_MS : 0);
  const safety = scoreRug(report, check, watch);
  const tone = toneOf(safety.score);
  const liveAlarm = safety.flags.some((flag) => LIVE_FLAGS.includes(flag));
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [spot, setSpot] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const box = ref.current.getBoundingClientRect();
    const width = 256;
    const left = Math.min(Math.max(8, box.left + box.width / 2 - width / 2), window.innerWidth - width - 8);
    const up = box.bottom + 260 > window.innerHeight && box.top > 260;
    setSpot({ top: up ? box.top - 6 : box.bottom + 6, left, up });
  }, [open, ref]);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      const target = event.target as Node | null;
      if (target && (ref.current?.contains(target) || popRef.current?.contains(target))) return;
      setOpen(false);
      setPinned(false);
    };
    const onScroll = () => {
      setOpen(false);
      setPinned(false);
    };
    document.addEventListener("pointerdown", close, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open, ref]);

  const label = !graded ? "n/a" : safety.score != null ? String(safety.score) : loading || !seen ? "…" : "?";
  const title = !graded
    ? "Safety score: Solana and the EVM chains on the desk only"
    : safety.score != null
      ? `Safety ${safety.score}/100 · ${safety.grade}`
      : "Safety score";

  const stop = (event: MouseEvent | KeyboardEvent) => event.stopPropagation();
  const toggle = () => {
    if (open && pinned) {
      setOpen(false);
      setPinned(false);
    } else {
      setOpen(true);
      setPinned(true);
    }
  };

  return (
    <>
      {/* A span, not a button: it sits inside rows and tiles that are buttons themselves. */}
      <span
        ref={ref}
        role="button"
        tabIndex={0}
        aria-label={title}
        aria-expanded={open}
        onClick={(event) => {
          stop(event);
          toggle();
        }}
        onKeyDown={(event) => {
          stop(event);
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            toggle();
          } else if (event.key === "Escape") {
            setOpen(false);
            setPinned(false);
          }
        }}
        onPointerEnter={(event) => {
          if (event.pointerType !== "mouse") return;
          if (hoverTimer.current) clearTimeout(hoverTimer.current);
          hoverTimer.current = setTimeout(() => setOpen(true), 120);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== "mouse") return;
          if (hoverTimer.current) clearTimeout(hoverTimer.current);
          if (!pinned) hoverTimer.current = setTimeout(() => setOpen(false), 150);
        }}
        className={cn(
          "inline-flex h-[18px] shrink-0 items-center gap-0.5 rounded-full text-[0.625rem] font-bold tabular-nums ring-1 ring-inset transition-colors",
          compact === "phone" ? "w-[18px] justify-center sm:w-auto sm:px-1.5" : compact ? "w-[18px] justify-center" : "px-1.5",
          TONE_PILL[tone],
          !graded && "opacity-60",
          className,
        )}
      >
        <ShieldCheck className="size-3" strokeWidth={2.4} />
        {compact === "phone" ? <span className="hidden sm:inline">{label}</span> : compact ? null : label}
        {liveAlarm ? <span aria-hidden className="live-dot -mr-0.5 ml-0.5 size-1.5 rounded-full bg-down" /> : null}
      </span>
      {open && spot && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popRef}
              role="dialog"
              aria-label={`${token.symbol} safety`}
              onPointerEnter={() => {
                if (hoverTimer.current) clearTimeout(hoverTimer.current);
              }}
              onPointerLeave={(event) => {
                if (event.pointerType === "mouse" && !pinned) setOpen(false);
              }}
              onClick={(event) => event.stopPropagation()}
              className="shadow-pop fixed z-[80] w-64 rounded-2xl border border-line bg-panel p-3 text-left"
              style={{ top: spot.top, left: spot.left, transform: spot.up ? "translateY(-100%)" : undefined }}
            >
              <SafetyHead safety={safety} symbol={token.symbol} solana={graded} />
              <FlagChips flags={safety.flags} className="mt-2" />
              <div className="mt-2.5">
                <SafetyBreakdown safety={safety} loading={loading} chain={token.chain} />
              </div>
              <p className="mt-2.5 border-t border-line/60 pt-2 text-[0.625rem] leading-snug text-faint">
                {solana
                  ? "From RugCheck, the coin's first trades and a live watch of the dev, bundle and sniper wallets."
                  : "From GoPlus contract checks: honeypot, taxes, owner powers, LP lock and holders."}{" "}
                A quick read, not a guarantee. Open the coin for the full picture.
              </p>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function SafetyHead({ safety, symbol, solana }: { safety: Safety; symbol: string; solana: boolean }) {
  const tone = toneOf(safety.score);
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="eyebrow">Safety</p>
        <p className="truncate text-sm font-semibold">{symbol}</p>
      </div>
      {solana && safety.score != null ? (
        <div className="text-right">
          <span className={cn("text-xl font-semibold tabular-nums", TONE_TEXT[tone])}>{safety.score}</span>
          <span className="text-xs text-faint">/100</span>
          <p className={cn("text-[0.6875rem] font-semibold", TONE_TEXT[tone])}>{safety.grade}</p>
        </div>
      ) : null}
    </div>
  );
}

/** Coin page card: score, grade, flags and the three-part breakdown, always open. */
export function SafetyCard({ token, rug, loading }: { token: Pick<Token, "chain" | "symbol" | "address">; rug: RugReport | null; loading: boolean }) {
  const solana = token.chain === "solana";
  const { check, loading: checking } = useLaunchCheck(solana ? token.address : null, true);
  // The coin page keeps the live watch fresh every 15 s once the launch check has found the wallets.
  const live = useRugWatch(solana ? token.address : null, check ? LIVE_MS : 0);
  const safety = scoreRug(rug, check, live.watch);
  useDevMoveToasts(token.symbol, live.watch);
  return (
    <div className="mx-3 mt-3 rounded-xl border border-line/70 bg-raise/50 p-3">
      <SafetyHead safety={safety} symbol={token.symbol} solana={hasSafety(token.chain)} />
      <FlagChips flags={safety.flags} className="mt-2" />
      <div className="mt-2.5">
        <SafetyBreakdown safety={safety} loading={loading} chain={token.chain} />
      </div>
      {solana && check ? <LiveWatch watch={live.watch} loading={live.loading} updatedAt={live.updatedAt} /> : null}
      {solana && safety.score != null ? <LaunchWallets check={check} checking={checking} /> : null}
    </div>
  );
}

function FlagChips({ flags, className }: { flags: string[]; className?: string }) {
  if (flags.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {flags.map((flag) => (
        <span
          key={flag}
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium ring-1 ring-inset",
            isLiveFlag(flag) ? "bg-down/20 text-down ring-down/40" : "bg-down/10 text-down ring-down/20",
          )}
        >
          {LIVE_FLAGS.includes(flag) ? <span aria-hidden className="live-dot size-1.5 rounded-full bg-down" /> : null}
          {flag}
        </span>
      ))}
    </div>
  );
}

/** Small red chip for list rows (Launches): the most urgent live flag this tab knows for the coin. */
export function LiveRugChip({ address, chain }: { address: string; chain: string }) {
  const { watch } = useRugWatch(chain === "solana" ? address : null, 0);
  const flag = readWatch(watch).flags.find((name) => LIVE_FLAGS.includes(name));
  if (!flag) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-down/15 px-1 text-[0.625rem] font-semibold text-down" title="Live rug watch">
      <span aria-hidden className="live-dot size-1.5 rounded-full bg-down" />
      {flag}
    </span>
  );
}

/** A toast for each dev sell or transfer that lands while the coin is open. */
function useDevMoveToasts(symbol: string, watch: RugWatch | null) {
  const known = useRef<{ mint: string; sigs: Set<string> } | null>(null);
  useEffect(() => {
    if (!watch) return;
    const sigs = new Set(watch.dev.moves.map((move) => move.sig));
    const prev = known.current;
    known.current = { mint: watch.mint, sigs };
    // The first read of a coin is history, not news.
    if (!prev || prev.mint !== watch.mint) return;
    for (const move of watch.dev.moves) {
      if (prev.sigs.has(move.sig) || move.kind === "buy") continue;
      if (move.at != null && Date.now() - move.at > 10 * 60_000) continue;
      toast.warning(move.kind === "sell" ? `${symbol} dev sold ${pctText(move.pct)} of supply` : `${symbol} dev sent ${pctText(move.pct)} to another wallet`, {
        description: move.sol ? `${move.sol.toFixed(2)} SOL · live rug watch` : "Live rug watch",
        action: { label: "Solscan", onClick: () => window.open(`https://solscan.io/tx/${move.sig}`, "_blank", "noopener") },
      });
    }
  }, [symbol, watch]);
}

const pctText = (value: number) => (value >= 10 ? `${value.toFixed(0)}%` : value >= 1 ? `${value.toFixed(1)}%` : `${value.toFixed(2)}%`);

function GroupRow({ name, now, launch, note }: { name: string; now: number | null; launch: number; note?: string }) {
  const top = Math.max(launch, now ?? 0, 0.0001);
  const tone = now == null ? "faint" : launch > 0 && now < launch * 0.5 ? "up" : now >= 10 ? "down" : "hot";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-muted">{name}</span>
        <span className="tabular-nums">
          <span className={cn("font-semibold", TONE_TEXT[tone])}>{now == null ? "—" : pctText(now)}</span>
          <span className="text-faint"> now · {pctText(launch)} at launch</span>
        </span>
      </div>
      <div className="relative mt-1 h-1 overflow-hidden rounded-full bg-chip">
        <div className="absolute inset-y-0 left-0 rounded-full bg-line" style={{ width: `${(launch / top) * 100}%` }} />
        <div className={cn("absolute inset-y-0 left-0 rounded-full", TONE_BG[tone])} style={{ width: `${((now ?? 0) / top) * 100}%` }} />
      </div>
      {note ? <p className="mt-0.5 text-faint">{note}</p> : null}
    </div>
  );
}

function groupNote(group: GroupNow) {
  return group.wallets > 0 ? `${group.exited} of ${group.wallets} wallet${group.wallets === 1 ? "" : "s"} sold out` : undefined;
}

const MOVE_TEXT: Record<DevMove["kind"], string> = { sell: "Sold", transfer: "Sent", buy: "Bought" };

/** Coin page: what the dev, bundle and snipers hold right now, and the dev's latest moves. */
function LiveWatch({ watch, loading, updatedAt }: { watch: RugWatch | null; loading: boolean; updatedAt: number | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 5_000);
    return () => clearInterval(timer);
  }, []);
  if (!watch) {
    return <p className="mt-2.5 border-t border-line/60 pt-2 text-[0.6875rem] text-faint">{loading ? "Starting the live rug watch…" : "Live rug watch unavailable right now."}</p>;
  }
  const moves = watch.dev.moves.slice(0, 5);
  return (
    <section aria-label="Live rug watch" className="mt-2.5 space-y-2 border-t border-line/60 pt-2 text-[0.6875rem]">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow inline-flex items-center gap-1.5">
          <span aria-hidden className="live-dot size-1.5 rounded-full bg-up" />
          Live rug watch
        </p>
        {updatedAt ? <span className="text-faint">updated {ago(Date.now() - Math.min(updatedAt, watch.checkedAt + 15_000))}</span> : null}
      </div>
      <LiquidityRow watch={watch} />
      <GroupRow name="Dev" now={watch.dev.nowPct} launch={watch.dev.launchPct} note={watch.deployer ? undefined : "Deployer not known"} />
      {watch.bundle.wallets > 0 ? <GroupRow name={`Bundle (${watch.bundle.wallets})`} now={watch.bundle.nowPct} launch={watch.bundle.launchPct} note={groupNote(watch.bundle)} /> : null}
      {watch.snipers.wallets > 0 ? <GroupRow name={`Snipers (${watch.snipers.wallets})`} now={watch.snipers.nowPct} launch={watch.snipers.launchPct} note={groupNote(watch.snipers)} /> : null}
      <div>
        <p className="text-muted">Dev activity</p>
        {moves.length === 0 ? (
          <p className="mt-0.5 text-faint">No dev sells or transfers seen.</p>
        ) : (
          <ul className="mt-0.5 space-y-0.5">
            {moves.map((move) => (
              <li key={move.sig} className="flex items-center justify-between gap-2">
                <a
                  href={`https://solscan.io/tx/${move.sig}`}
                  target="_blank"
                  rel="noreferrer"
                  className={cn("underline-offset-2 hover:underline", move.kind === "buy" ? "text-up" : "text-down")}
                >
                  {MOVE_TEXT[move.kind]} {pctText(move.pct)}
                  {move.sol ? ` · ${move.sol.toFixed(2)} SOL` : ""}
                  {move.kind === "transfer" && move.to ? ` → ${short(move.to)}` : ""}
                </a>
                <span className="shrink-0 tabular-nums text-faint">{move.at ? ago(Date.now() - move.at) : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <FundingRows watch={watch} />
      <p className="text-faint">Read from these wallets on chain every 15 s. % of total supply.</p>
    </section>
  );
}

const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

/** Coin page: the actual bundle and sniper wallets and the deployer, each opening Solscan. */
function LaunchWallets({ check, checking }: { check: LaunchCheck | null; checking: boolean }) {
  if (!check) {
    return checking ? <p className="mt-2.5 text-[0.6875rem] text-faint">Reading the launch on chain…</p> : null;
  }
  const scan = check.scan;
  const groups = [
    { title: "Bundle wallets", rows: scan?.bundle ?? [] },
    { title: "Snipers", rows: scan?.snipers ?? [] },
  ].filter((group) => group.rows.length > 0);
  const deployer = check.dev?.deployer ?? scan?.deployer ?? null;
  if (groups.length === 0 && !deployer) return null;
  return (
    <details className="mt-2.5 border-t border-line/60 pt-2 text-[0.6875rem]">
      <summary className="cursor-pointer select-none font-medium text-muted hover:text-fg">Launch wallets</summary>
      <div className="mt-1.5 space-y-2">
        {deployer ? (
          <p className="text-faint">
            Deployer{" "}
            <a className="font-mono text-muted underline-offset-2 hover:text-fg hover:underline" href={`https://solscan.io/account/${deployer}`} target="_blank" rel="noreferrer">
              {short(deployer)}
            </a>
            {check.dev && check.dev.total > 0 ? ` · ${check.dev.total} coin${check.dev.total === 1 ? "" : "s"} before this` : ""}
          </p>
        ) : null}
        {groups.map((group) => (
          <div key={group.title}>
            <p className="eyebrow">{group.title}</p>
            <ul className="mt-0.5 grid grid-cols-2 gap-x-3 gap-y-0.5">
              {group.rows.slice(0, 8).map((row) => (
                <li key={row.owner} className="flex justify-between gap-2">
                  <a className="font-mono text-muted underline-offset-2 hover:text-fg hover:underline" href={`https://solscan.io/account/${row.owner}`} target="_blank" rel="noreferrer">
                    {short(row.owner)}
                  </a>
                  <span className="tabular-nums text-faint">{row.pct >= 10 ? row.pct.toFixed(0) : row.pct.toFixed(1)}%</span>
                </li>
              ))}
            </ul>
            {group.rows.length > 8 ? <p className="mt-0.5 text-faint">+{group.rows.length - 8} more</p> : null}
          </div>
        ))}
        <p className="text-faint">Bought in the first trading slot (bundle) or the next ~2 s (snipers). % of supply at launch.</p>
      </div>
    </details>
  );
}

/** Flags that earn a warning above the Buy button. */
const TICKET_FLAGS = ["Liquidity drained", "Dev selling", "Dev moving coins", "Bundle dumping", "Dev-funded wallets"];

/**
 * Buy ticket: a red note when the live rug watch has an urgent flag on this coin. Informational only:
 * it never blocks the trade. Reads the watch the coin page keeps fresh.
 */
export function RugWarning({ token, side, className }: { token: Pick<Token, "address" | "chain">; side: "buy" | "sell"; className?: string }) {
  const { watch } = useRugWatch(token.chain === "solana" ? token.address : null, 0);
  // Base / BNB: the holders card on the coin page follows the creator wallet.
  const { board } = useHolders(token.chain, token.chain === "solana" ? null : token.address, 0);
  if (side !== "buy") return null;
  let flags: string[] = [];
  let note: string | undefined;
  if (watch) {
    const read = readWatch(watch);
    flags = read.flags.filter((flag) => TICKET_FLAGS.includes(flag));
    note = read.notes.find((line) => /^(Liquidity fell|Dev sold|Dev sent|Bundle sold|\d+ early wallets? (was|were) funded)/.test(line));
  } else if (board && (board.dev.state === "selling" || board.dev.state === "moved")) {
    flags = [board.dev.state === "selling" ? "Dev selling" : "Dev moving coins"];
    note = board.dev.headline;
  }
  if (flags.length === 0) return null;
  return (
    <div role="note" className={cn("mt-3 rounded-xl bg-down/10 px-3 py-2 text-xs ring-1 ring-inset ring-down/30", className)}>
      <p className="flex items-center gap-1.5 font-semibold text-down">
        <span aria-hidden className="live-dot size-1.5 rounded-full bg-down" />
        Rug warning: {flags.join(" · ")}
      </p>
      {note ? <p className="mt-0.5 text-muted">{note}. You can still buy.</p> : null}
    </div>
  );
}

const usdShort = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`);

function LiquidityRow({ watch }: { watch: RugWatch }) {
  if (watch.liquidity == null) return null;
  const drain = liquidityDrain(watch.points, Date.now());
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-muted">Liquidity</span>
      <span className="tabular-nums">
        <span className={cn("font-semibold", drain ? "text-down" : "text-fg")}>{usdShort(watch.liquidity)}</span>
        {drain ? <span className="text-down"> · down {Math.round(drain.share * 100)}% from {usdShort(drain.peak)} in 15 min</span> : null}
      </span>
    </div>
  );
}

/** Who funded the early wallets: the dev, one shared funder, brand-new wallets. */
function FundingRows({ watch }: { watch: RugWatch }) {
  const links = readFunding(watch.funding ?? null, watch.deployer, watch.holdings);
  if (links.checked === 0) return null;
  const biggest = links.clusters[0];
  const lines: { text: string; bad: boolean; href?: string }[] = [];
  if (links.devFunded.length > 0) lines.push({ text: `${links.devFunded.length} funded by the dev`, bad: true });
  if (biggest) lines.push({ text: `${biggest.owners.length} share one funder (${short(biggest.funder)})`, bad: true, href: `https://solscan.io/account/${biggest.funder}` });
  lines.push({ text: `${links.fresh} brand new (first transaction within 3 days of launch)`, bad: links.checked >= 4 && links.fresh / links.checked >= 0.6 });
  return (
    <div>
      <p className="text-muted">Who funded the {links.checked} biggest early wallets</p>
      <ul className="mt-0.5 space-y-0.5">
        {lines.map((line) => (
          <li key={line.text} className={line.bad ? "text-down" : "text-faint"}>
            {line.href ? (
              <a href={line.href} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
                {line.text}
              </a>
            ) : (
              line.text
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
