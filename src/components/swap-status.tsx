import { useEffect, useState } from "react";
import { AlertTriangle, Check, ExternalLink, Loader2, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  AUTO_SLIPPAGE,
  nextPriority,
  nextSlippage,
  parsePrioritySol,
  parseSlippagePercent,
  priorityLabel,
  PRIORITY_PRESETS,
  SLIPPAGE_PRESETS,
  slippageLabel,
  stageHeadline,
  stepStates,
  SWAP_STEPS,
  type PrioritySetting,
  type SwapError,
  type SwapFix,
  type SwapStage,
} from "@/lib/swap-core";

/** One real swap as the desk tracks it, from "finding a price" to "confirmed" or failed. */
export type SwapRun = {
  id: string;
  side: "buy" | "sell";
  symbol: string;
  tokenId: string;
  /** What was asked, like "0.1 SOL" or "50% of the bag". */
  amount: string;
  stage: SwapStage;
  /** The step that was running when it failed. */
  failedAt?: SwapStage;
  startedAt: number;
  endedAt?: number;
  signature?: string;
  error?: SwapError;
  slippageBps?: number;
  priority?: PrioritySetting;
  /** What landed, like "Got 1.23M BONK for 0.105 SOL". */
  got?: string;
  feeTaken?: boolean;
};

export type SwapPrefs = {
  /** 0 = Auto. */
  slippage: number;
  priority: PrioritySetting;
  onSlippage: (bps: number) => void;
  onPriority: (setting: PrioritySetting) => void;
};

const FINISHED: SwapStage[] = ["done", "failed", "expired", "unknown"];

export function swapFinished(run: SwapRun | null | undefined) {
  return Boolean(run && FINISHED.includes(run.stage));
}

/** Label for the retry button that fixes this failure, or null when retrying won't help. */
export function retryLabel(run: SwapRun): string | null {
  const fix: SwapFix | undefined = run.error?.fix ?? (run.stage === "expired" ? "priority" : undefined);
  if (fix === "slippage") return `Try again at ${slippageLabel(nextSlippage(run.slippageBps ?? 300))}`;
  if (fix === "priority") return `Try again with ${priorityLabel(nextPriority(run.priority ?? "auto"))} priority`;
  if (fix === "retry") return "Try again";
  return null;
}

function useElapsed(run: SwapRun) {
  const [now, setNow] = useState(() => Date.now());
  const live = !swapFinished(run);
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [live]);
  const end = run.endedAt ?? now;
  return Math.max(0, Math.round((end - run.startedAt) / 1000));
}

/**
 * The status card under the ticket's Buy button: four steps, what's happening now in plain words,
 * the Solscan link once there is a signature, and a one-tap fix when a retry would help.
 */
export function SwapStatusCard({
  run,
  onRetry,
  onDismiss,
  className,
}: {
  run: SwapRun;
  onRetry?: () => void;
  onDismiss?: () => void;
  className?: string;
}) {
  const seconds = useElapsed(run);
  const steps = stepStates(run.stage, run.failedAt);
  const finished = swapFinished(run);
  // Cancelling in the wallet is a choice, not an error: shown calm, not red.
  const cancelled = run.stage === "failed" && run.failedAt === "sign" && run.error?.fix === "none";
  const bad = (run.stage === "failed" || run.stage === "expired") && !cancelled;
  const retry = finished && bad ? retryLabel(run) : null;
  const headline = run.stage === "failed" && run.error ? run.error.title : stageHeadline(run.stage, run.side);
  const detail =
    run.stage === "done"
      ? (run.got ?? `${run.side === "buy" ? "Bought" : "Sold"} ${run.symbol}.`) + (run.feeTaken === false ? " No platform fee was taken." : "")
      : run.stage === "expired"
        ? "Solana was busy and it timed out before landing. Nothing was swapped and no SOL left your wallet."
        : run.stage === "unknown"
          ? "Solana hasn't confirmed it after 90 seconds. It may still land: check Solscan before trying again."
          : run.stage === "failed"
            ? (run.error?.detail ?? "Nothing was swapped.")
            : run.stage === "sign"
              ? `${run.side === "buy" ? "Buy" : "Sell"} ${run.amount} of ${run.symbol}. Check the amounts in the wallet popup.`
              : `${run.side === "buy" ? "Buying" : "Selling"} ${run.amount} of ${run.symbol}${run.slippageBps ? ` · ${slippageLabel(run.slippageBps)} slippage` : ""}${run.priority ? ` · ${priorityLabel(run.priority)} priority` : ""}`;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "rounded-2xl border p-3 text-sm",
        run.stage === "done" ? "border-up/40 bg-up/10" : bad ? "border-down/40 bg-down/10" : run.stage === "unknown" ? "border-hot/40 bg-hot/10" : "border-line bg-raise",
        className,
      )}
    >
      <div className="flex items-start gap-2">
        <span
          aria-hidden
          className={cn(
            "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full",
            run.stage === "done" ? "bg-up text-bg" : bad ? "bg-down text-bg" : "text-hot",
          )}
        >
          {run.stage === "done" ? <Check className="size-3.5" /> : bad ? <AlertTriangle className="size-3" /> : cancelled ? <X className="size-4 text-faint" /> : <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">{headline}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">{detail}</p>
        </div>
        <span className="shrink-0 text-xs tabular-nums text-faint">{seconds}s</span>
        {finished && onDismiss ? (
          <button type="button" onClick={onDismiss} aria-label="Hide swap status" className="tap -m-1 grid size-6 shrink-0 place-items-center rounded-md text-faint hover:text-fg">
            <X aria-hidden className="size-3.5" />
          </button>
        ) : null}
      </div>
      <ol className="mt-3 grid grid-cols-4 gap-1" aria-label="Swap steps">
        {SWAP_STEPS.map((step, i) => (
          <li key={step.id} className="min-w-0">
            <span
              aria-hidden
              className={cn(
                "block h-1 rounded-full",
                steps[i] === "done" ? "bg-up" : steps[i] === "active" ? "animate-pulse bg-hot motion-reduce:animate-none" : steps[i] === "error" ? "bg-down" : "bg-line",
              )}
            />
            <span className={cn("mt-1 block truncate text-[0.6875rem]", steps[i] === "todo" ? "text-faint" : steps[i] === "error" ? "text-down" : "text-muted")}>
              <span className="sr-only">{steps[i] === "done" ? "Done: " : steps[i] === "active" ? "Now: " : steps[i] === "error" ? "Failed: " : "Next: "}</span>
              {step.label}
            </span>
          </li>
        ))}
      </ol>
      {retry || run.signature ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {retry && onRetry ? (
            <button type="button" onClick={onRetry} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-fg px-3 text-xs font-semibold text-bg hover:opacity-90">
              <RotateCcw aria-hidden className="size-3.5" />
              {retry}
            </button>
          ) : null}
          {run.signature ? (
            <a
              href={`https://solscan.io/tx/${run.signature}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-medium text-muted hover:text-fg"
            >
              Solscan
              <ExternalLink aria-hidden className="size-3" />
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Slippage and priority pickers. Presets as chips plus a "Custom" box for each. Used in the
 * ticket's gear and in Settings > Trading, so both always show the same choices.
 */
export function SwapPrefsControls({ prefs, autoBps, compact }: { prefs: SwapPrefs; autoBps?: number; compact?: boolean }) {
  const customSlip = !SLIPPAGE_PRESETS.some((row) => row.id === prefs.slippage);
  const customTip = typeof prefs.priority === "number";
  const [slipText, setSlipText] = useState(customSlip ? String(prefs.slippage / 100) : "");
  const [tipText, setTipText] = useState(customTip ? String(Number(((prefs.priority as number) / 1e9).toFixed(6))) : "");
  const chip = (on: boolean) =>
    cn("h-8 rounded-lg px-2 text-xs font-semibold tabular-nums", on ? "bg-fg text-bg" : compact ? "bg-panel text-muted hover:text-fg" : "bg-raise text-muted hover:text-fg");
  const slipHint = SLIPPAGE_PRESETS.find((row) => row.id === prefs.slippage)?.hint;
  const tipHint = typeof prefs.priority === "number" ? "Fixed tip on every swap" : PRIORITY_PRESETS.find((row) => row.id === prefs.priority)?.hint;

  return (
    <div className="space-y-3">
      <fieldset data-find="Slippage">
        <legend className={compact ? "eyebrow" : "text-sm font-semibold"}>Slippage</legend>
        <div className="mt-1.5 grid grid-cols-3 gap-1 sm:grid-cols-6" role="radiogroup" aria-label="Slippage">
          {SLIPPAGE_PRESETS.map((row) => (
            <button key={row.id} type="button" role="radio" aria-checked={prefs.slippage === row.id} title={row.hint} onClick={() => { setSlipText(""); prefs.onSlippage(row.id); }} className={chip(prefs.slippage === row.id)}>
              {row.label}
            </button>
          ))}
        </div>
        <label className="mt-1.5 flex items-center gap-2 text-xs text-muted">
          <span className="shrink-0">Custom</span>
          <input
            value={slipText}
            inputMode="decimal"
            placeholder="e.g. 2.5"
            aria-label="Custom slippage in percent"
            onChange={(event) => {
              const text = event.target.value.replace(/[^0-9.]/g, "").slice(0, 5);
              setSlipText(text);
              const bps = parseSlippagePercent(text);
              if (bps != null) prefs.onSlippage(bps);
            }}
            className={cn("h-8 w-20 rounded-lg border bg-panel px-2 text-xs tabular-nums text-fg outline-none placeholder:text-faint", customSlip ? "border-fg" : "border-line")}
          />
          <span>%</span>
        </label>
        <p className="mt-1.5 text-xs leading-relaxed text-faint">
          {prefs.slippage === AUTO_SLIPPAGE
            ? `Auto${autoBps ? ` is ${slippageLabel(autoBps)} for this coin and size` : " picks 1% to 15% per swap"}: wider for thin pools, big sizes, fast moves and new launches.`
            : `${slipHint ?? "Custom"}. If the price moves more than ${slippageLabel(prefs.slippage)} before the swap lands, it fails and only the network fee is spent.`}
          {prefs.slippage >= 1_000 ? " High slippage lets bots fill you badly." : ""}
        </p>
      </fieldset>

      <fieldset data-find="Priority fee">
        <legend className={compact ? "eyebrow" : "text-sm font-semibold"}>Priority fee</legend>
        <div className="mt-1.5 grid grid-cols-4 gap-1" role="radiogroup" aria-label="Priority fee">
          {PRIORITY_PRESETS.map((row) => (
            <button key={row.id} type="button" role="radio" aria-checked={prefs.priority === row.id} title={row.hint} onClick={() => { setTipText(""); prefs.onPriority(row.id); }} className={chip(prefs.priority === row.id)}>
              {row.label}
            </button>
          ))}
        </div>
        <label className="mt-1.5 flex items-center gap-2 text-xs text-muted">
          <span className="shrink-0">Custom</span>
          <input
            value={tipText}
            inputMode="decimal"
            placeholder="e.g. 0.001"
            aria-label="Custom priority fee in SOL"
            onChange={(event) => {
              const text = event.target.value.replace(/[^0-9.]/g, "").slice(0, 9);
              setTipText(text);
              const lamports = parsePrioritySol(text);
              if (lamports != null) prefs.onPriority(lamports);
            }}
            className={cn("h-8 w-24 rounded-lg border bg-panel px-2 text-xs tabular-nums text-fg outline-none placeholder:text-faint", customTip ? "border-fg" : "border-line")}
          />
          <span>SOL</span>
        </label>
        <p className="mt-1.5 text-xs leading-relaxed text-faint">
          {tipHint}. A tip to Solana validators so the swap lands sooner when the network is busy. It's paid even if the swap fails on chain. MemeTrack keeps none of it.
        </p>
      </fieldset>
    </div>
  );
}
