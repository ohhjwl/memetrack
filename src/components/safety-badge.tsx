import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { ShieldCheck } from "lucide-react";
import type { RugReport, Token } from "@/lib/market";
import type { LaunchCheck } from "@/lib/launch-check-core";
import { hasSafety, safetyKey, scoreRug, toneOf, useRugReport, type Safety } from "@/lib/safety";
import { useLaunchCheck } from "@/lib/launch-check";
import { cn } from "@/lib/utils";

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
    return <p className="text-xs leading-relaxed text-muted">Safety scores cover Solana, Base and BNB coins.</p>;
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

function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [seen]);
  return [ref, seen] as const;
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
  /** Icon only, for tight tiles. The number shows in the breakdown. */
  compact?: boolean;
  /** Also run the on-chain launch check (bundles, snipers, dev history) once on screen. Off for long
   * lists, which still use a check this device already has. */
  deep?: boolean;
}) {
  const solana = token.chain === "solana";
  const graded = hasSafety(token.chain);
  const [ref, seen] = useOnScreen<HTMLSpanElement>();
  const { report, loading } = useRugReport(safetyKey(token), seen);
  const { check } = useLaunchCheck(solana ? token.address : null, deep && seen);
  const safety = scoreRug(report, check);
  const tone = toneOf(safety.score);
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
    ? "Safety score: Solana, Base and BNB only"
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
          compact ? "w-[18px] justify-center" : "px-1.5",
          TONE_PILL[tone],
          !graded && "opacity-60",
          className,
        )}
      >
        <ShieldCheck className="size-3" strokeWidth={2.4} />
        {compact ? null : label}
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
              <div className="mt-2.5">
                <SafetyBreakdown safety={safety} loading={loading} chain={token.chain} />
              </div>
              <p className="mt-2.5 border-t border-line/60 pt-2 text-[0.625rem] leading-snug text-faint">
                {solana ? "From RugCheck and the coin's first trades on chain." : "From GoPlus contract checks: honeypot, taxes, owner powers, LP lock and holders."} A quick read, not a guarantee. Open the coin for the full picture.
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
  const safety = scoreRug(rug, check);
  return (
    <div className="mx-3 mt-3 rounded-xl border border-line/70 bg-raise/50 p-3">
      <SafetyHead safety={safety} symbol={token.symbol} solana={hasSafety(token.chain)} />
      {safety.flags.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {safety.flags.map((flag) => (
            <span key={flag} className="rounded-full bg-down/10 px-2 py-0.5 text-[0.6875rem] font-medium text-down ring-1 ring-inset ring-down/20">
              {flag}
            </span>
          ))}
        </div>
      ) : null}
      <div className="mt-2.5">
        <SafetyBreakdown safety={safety} loading={loading} chain={token.chain} />
      </div>
      {solana && safety.score != null ? <LaunchWallets check={check} checking={checking} /> : null}
    </div>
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
