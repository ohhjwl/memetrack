import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowRight, BookOpen, ChartCandlestick, Check, ChevronDown, ChevronLeft, ChevronUp, Clock, ShieldCheck, Sparkles, Wallet, X } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { useModal } from "@/lib/a11y";
import { cn, money, pnl } from "@/lib/utils";
import { GUIDES, type Guide, type GuideAction } from "@/lib/guides";
import { STEPS, currentStep, progress, type OnboardingState, type StepId } from "@/lib/onboarding-core";

/* ---------- Welcome sheet ---------- */

/**
 * First visit on a device that has never traded: the $10,000 starter balance and
 * two ways in. Either button claims the balance; only the first starts the guide.
 */
export function WelcomeSheet({ open, startCash, onStart, onSkip }: { open: boolean; startCash: number; onStart: () => void; onSkip: () => void }) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, open, onSkip);
  if (!open) return null;
  const cashLabel = `$${startCash.toLocaleString("en-US")}`;

  const points = [
    { icon: ChartCandlestick, title: "Find coins early", body: "Trending, new launches and narratives, live." },
    { icon: ShieldCheck, title: "Check before you buy", body: "Every coin gets a 0 to 100 safety score." },
    { icon: Wallet, title: "Paper first, wallet when ready", body: "Real swaps are signed by your own wallet." },
  ];

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-bg/75 backdrop-blur-sm sm:items-center sm:p-4">
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="shadow-pop pb-safe guide-in max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-line bg-panel p-5 outline-none sm:max-w-md sm:rounded-3xl sm:p-6"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-3">
          <LogoMark size={40} className="shrink-0 rounded-xl" />
          <button type="button" aria-label="Close" onClick={onSkip} className="tap grid size-9 place-items-center rounded-full text-faint hover:bg-raise hover:text-fg">
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <h2 id={titleId} className="mt-4 font-display text-[2rem] font-bold leading-[1.05] tracking-[-0.03em]">
          Welcome to MemeTrack
        </h2>
        <p className="mt-1.5 text-sm text-muted">Learn the memecoin desk with practice money, then trade for real when you're ready.</p>

        <div className="mt-5 rounded-2xl border border-hot/40 bg-hot/10 p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-hot">Your starter balance</p>
          <p className="mt-1 font-display text-[2.75rem] font-bold leading-none tracking-[-0.04em] tabular-nums">{cashLabel}</p>
          <p className="mt-2 text-sm text-muted">Paper money with live prices. Nothing to deposit, and your trades count on the leaderboard.</p>
        </div>

        <ul className="mt-5 space-y-3">
          {points.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-raise text-hot">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{title}</span>
                <span className="block text-sm text-muted">{body}</span>
              </span>
            </li>
          ))}
        </ul>

        <button
          type="button"
          data-autofocus
          onClick={onStart}
          className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-hot text-[0.9375rem] font-bold text-bg shadow-sm hover:brightness-105"
        >
          Claim {cashLabel} and make my first trade
          <ArrowRight className="size-4" aria-hidden />
        </button>
        <button type="button" onClick={onSkip} className="mt-2 h-11 w-full rounded-full text-sm font-semibold text-muted hover:bg-raise hover:text-fg">
          I'll explore on my own
        </button>
        <p className="mt-2 text-center text-xs text-faint">Guides live under the ? button and in Settings.</p>
      </div>
    </div>
  );
}

/* ---------- First-trade guide card ---------- */

export type GuideLotView = { symbol: string; qty: number; value: number; pnl: number; tpPct: number | null; slPct: number | null };

export function FirstTradeGuide({
  state,
  coinOpen,
  cash,
  lot,
  lastSell,
  protect,
  onClaim,
  onPickCoin,
  onPortfolio,
  onSell,
  onFold,
  onHide,
  onFinish,
  onGuides,
}: {
  state: OnboardingState;
  coinOpen: boolean;
  cash: number;
  lot: GuideLotView | null;
  lastSell: { symbol: string; pnl: number } | null;
  /** One-tap exits on the guide's coin, with their labels (they differ signed in / out). */
  protect: { sl: string; tp: string; onSl: () => void; onTp: () => void };
  onClaim: () => void;
  onPickCoin: () => void;
  onPortfolio: () => void;
  onSell: (fraction: number) => void;
  onFold: (folded: boolean) => void;
  onHide: () => void;
  onFinish: () => void;
  onGuides: () => void;
}) {
  const [list, setList] = useState(false);
  const titleId = useId();
  const step = currentStep(state);
  const { done, total } = progress(state);
  const meta = STEPS.find((item) => item.id === step);

  // Nudge the eye when a new step comes up while folded.
  const [flash, setFlash] = useState(false);
  const prevStep = useRef(step);
  useEffect(() => {
    if (prevStep.current === step) return;
    prevStep.current = step;
    setFlash(true);
    const t = window.setTimeout(() => setFlash(false), 1600);
    return () => window.clearTimeout(t);
  }, [step]);

  // On a phone the open coin's ticket fills the screen, so the buy step shrinks to the pill
  // (the lit-up ticket says what to do) instead of covering the Buy button.
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const autoFold = narrow && coinOpen && step === "buy";

  const place = "fixed z-[45] inset-x-3 bottom-[calc(var(--bottom-nav-h)+0.75rem)] sm:inset-x-auto sm:left-4 sm:bottom-14 sm:w-[23rem]";

  if (autoFold) {
    return (
      <p
        role="status"
        className="shadow-pop pointer-events-none fixed z-[45] right-3 bottom-[calc(var(--bottom-nav-h)+0.75rem)] flex h-10 items-center gap-2 rounded-full border border-hot/50 bg-panel pl-2 pr-3.5 text-sm font-semibold"
      >
        <ProgressRing done={done} total={total} />
        Paper → $100 → Buy
      </p>
    );
  }

  if (state.folded && step) {
    return (
      <button
        type="button"
        onClick={() => onFold(false)}
        aria-label={`First trade guide, step ${done + 1} of ${total}: ${meta?.title ?? ""}. Open`}
        className={cn(
          "shadow-pop fixed z-[45] right-3 bottom-[calc(var(--bottom-nav-h)+0.75rem)] flex h-11 items-center gap-2 rounded-full border border-line bg-panel pl-2 pr-3.5 text-sm font-semibold sm:right-auto sm:left-4 sm:bottom-14",
          flash && "ring-2 ring-hot",
        )}
      >
        <ProgressRing done={done} total={total} />
        <span className="max-w-[12rem] truncate">{meta?.title}</span>
        <ChevronUp className="size-4 text-faint" aria-hidden />
      </button>
    );
  }

  if (!step) {
    return (
      <section aria-labelledby={titleId} className={cn(place, "shadow-pop guide-in rounded-2xl border border-hot/40 bg-panel p-4")}>
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-hot text-bg">
            <Sparkles className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="font-display text-xl font-bold leading-tight tracking-[-0.02em]">
              First trade done
            </h2>
            <p className="mt-1 text-sm text-muted">
              {lastSell ? (
                <>
                  You closed {lastSell.symbol} for <span className={cn("font-semibold tabular-nums", lastSell.pnl >= 0 ? "text-up" : "text-down")}>{pnl(lastSell.pnl)}</span>.{" "}
                </>
              ) : null}
              That's the whole loop: find, check, buy, protect, sell. {money(cash)} paper cash left.
            </p>
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={onGuides} className="flex h-10 flex-1 items-center justify-center gap-2 rounded-full border border-line text-sm font-semibold hover:bg-raise">
            <BookOpen className="size-4" aria-hidden />
            Next guides
          </button>
          <button type="button" onClick={onFinish} className="h-10 flex-1 rounded-full bg-hot text-sm font-bold text-bg hover:brightness-105">
            Done
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby={titleId} className={cn(place, "shadow-pop guide-in rounded-2xl border border-line bg-panel")}>
      <div className="flex items-center gap-2 px-4 pt-2 sm:pt-3">
        <ProgressRing done={done} total={total} />
        <h2 id={titleId} className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-[0.08em] text-faint">
          First trade · {done}/{total}
        </h2>
        <button type="button" aria-label="Fold the guide" onClick={() => onFold(true)} className="tap grid size-8 place-items-center rounded-full text-faint hover:bg-raise hover:text-fg">
          <ChevronDown className="size-4" aria-hidden />
        </button>
        <button type="button" aria-label="Close the guide" onClick={onHide} className="tap grid size-8 place-items-center rounded-full text-faint hover:bg-raise hover:text-fg">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="mx-4 mt-2 hidden h-1 overflow-hidden rounded-full bg-raise sm:block" aria-hidden>
        <div className="h-full rounded-full bg-hot transition-[width] duration-500" style={{ width: `${(done / total) * 100}%` }} />
      </div>

      {meta ? (
        <div className="px-4 pb-3 pt-1.5 sm:pb-4 sm:pt-3" aria-live="polite">
          <p className="font-display text-lg font-bold leading-tight tracking-[-0.02em] sm:text-xl">{meta.title}</p>
          <p className="mt-1 text-[0.8125rem] leading-snug sm:text-sm">{stepBody(step, coinOpen, meta.body)}</p>
          {/* Phones keep the card short so it doesn't cover the list it points at. */}
          <p className="mt-1 hidden text-xs text-faint sm:block">{meta.why}</p>
          {lot && (step === "protect" || step === "portfolio" || step === "sell") ? (
            <p className="mt-2 flex items-center justify-between rounded-xl bg-raise px-3 py-2 text-xs">
              <span className="font-semibold">{lot.symbol}</span>
              <span className="tabular-nums text-muted">
                {money(lot.value)} · <span className={lot.pnl >= 0 ? "text-up" : "text-down"}>{pnl(lot.pnl)}</span>
              </span>
            </p>
          ) : null}
          <StepActions step={step} coinOpen={coinOpen} lot={lot} protect={protect} onClaim={onClaim} onPickCoin={onPickCoin} onPortfolio={onPortfolio} onSell={onSell} />
        </div>
      ) : null}

      <div className="hidden border-t border-line sm:block">
        <button
          type="button"
          aria-expanded={list}
          onClick={() => setList((open) => !open)}
          className="flex h-10 w-full items-center justify-between px-4 text-xs font-semibold text-muted hover:text-fg"
        >
          All steps
          {list ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
        </button>
        {list ? (
          <ol className="space-y-1.5 px-4 pb-3">
            {STEPS.map((item, index) => {
              const ok = state.done.includes(item.id);
              const now = item.id === step;
              return (
                <li key={item.id} className={cn("flex items-center gap-2.5 text-sm", ok ? "text-faint" : now ? "font-semibold text-fg" : "text-muted")}>
                  <span
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-full text-[0.625rem] font-bold",
                      ok ? "bg-hot text-bg" : now ? "ring-2 ring-hot text-hot" : "bg-raise text-faint",
                    )}
                  >
                    {ok ? <Check className="size-3" aria-hidden /> : index + 1}
                  </span>
                  <span className={ok ? "line-through" : undefined}>{item.title}</span>
                  <span className="sr-only">{ok ? "(done)" : now ? "(current)" : ""}</span>
                </li>
              );
            })}
          </ol>
        ) : null}
      </div>
    </section>
  );
}

function stepBody(step: StepId, coinOpen: boolean, fallback: string) {
  if (step === "open" && coinOpen) return "Nice. Look over the chart, market cap and liquidity.";
  if (step === "buy" && !coinOpen) return "Open a coin first, then use its ticket: Paper, $100, Buy.";
  return fallback;
}

function StepActions({
  step,
  coinOpen,
  lot,
  protect,
  onClaim,
  onPickCoin,
  onPortfolio,
  onSell,
}: {
  step: StepId;
  coinOpen: boolean;
  lot: GuideLotView | null;
  protect: { sl: string; tp: string; onSl: () => void; onTp: () => void };
  onClaim: () => void;
  onPickCoin: () => void;
  onPortfolio: () => void;
  onSell: (fraction: number) => void;
}) {
  const primary = "flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-hot px-3 text-sm font-bold text-bg hover:brightness-105";
  const secondary = "flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-line px-3 text-sm font-semibold hover:bg-raise";
  let body: ReactNode = null;
  if (step === "claim") {
    body = (
      <button type="button" onClick={onClaim} className={primary}>
        Claim $10,000
      </button>
    );
  } else if (step === "open" || (step === "buy" && !coinOpen)) {
    body = coinOpen ? null : (
      <button type="button" onClick={onPickCoin} className={primary}>
        Pick a coin for me
        <ArrowRight className="size-4" aria-hidden />
      </button>
    );
  } else if (step === "buy") {
    body = <p className="text-xs font-semibold text-hot">The ticket is lit up. Paper → $100 → Buy.</p>;
  } else if (step === "protect") {
    body = lot ? (
      <>
        <button type="button" onClick={protect.onSl} className={primary}>
          {protect.sl}
        </button>
        <button type="button" onClick={protect.onTp} className={secondary}>
          {protect.tp}
        </button>
      </>
    ) : (
      <button type="button" onClick={onPickCoin} className={secondary}>
        Buy a coin first
      </button>
    );
  } else if (step === "portfolio") {
    body = (
      <button type="button" onClick={onPortfolio} className={primary}>
        Open Portfolio
      </button>
    );
  } else if (step === "sell") {
    body = lot ? (
      <>
        <button type="button" onClick={() => onSell(0.5)} className={secondary}>
          Sell half
        </button>
        <button type="button" onClick={() => onSell(1)} className={primary}>
          Sell all
        </button>
      </>
    ) : (
      <button type="button" onClick={onPortfolio} className={secondary}>
        Open Portfolio
      </button>
    );
  }
  if (!body) return null;
  return <div className="mt-3 flex gap-2">{body}</div>;
}

function ProgressRing({ done, total }: { done: number; total: number }) {
  const r = 9;
  const c = 2 * Math.PI * r;
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden className="shrink-0 -rotate-90">
      <circle cx="12" cy="12" r={r} fill="none" stroke="var(--color-raise)" strokeWidth="3" />
      <circle cx="12" cy="12" r={r} fill="none" stroke="var(--color-hot)" strokeWidth="3" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - done / total)} />
    </svg>
  );
}

/* ---------- Guides sheet ---------- */

export function GuidesSheet({
  open,
  read,
  guideActive,
  onClose,
  onRead,
  onAction,
}: {
  open: boolean;
  read: string[];
  /** The first-trade guide is running right now. */
  guideActive: boolean;
  onClose: () => void;
  onRead: (id: string) => void;
  onAction: (kind: GuideAction) => void;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  useModal(ref, open, () => (openId ? setOpenId(null) : onClose()));
  useEffect(() => {
    if (!open) setOpenId(null);
  }, [open]);
  useEffect(() => {
    ref.current?.scrollTo({ top: 0 });
  }, [openId]);
  if (!open) return null;

  const guide = openId ? GUIDES.find((item) => item.id === openId) : undefined;
  const start = GUIDES.filter((item) => item.level === "start");
  const next = GUIDES.filter((item) => item.level === "next");

  function show(item: Guide) {
    setOpenId(item.id);
    onRead(item.id);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-bg/70 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="shadow-pop pb-safe max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl border border-line bg-panel outline-none sm:max-w-lg sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-panel px-5 py-3.5">
          {guide ? (
            <button type="button" aria-label="Back to all guides" onClick={() => setOpenId(null)} className="tap -ml-2 grid size-9 place-items-center rounded-full text-muted hover:bg-raise hover:text-fg">
              <ChevronLeft className="size-5" aria-hidden />
            </button>
          ) : null}
          <h2 id={titleId} className="min-w-0 flex-1 truncate font-display text-2xl font-bold tracking-[-0.03em]">
            {guide ? guide.title : "Guides"}
          </h2>
          <button type="button" data-autofocus aria-label="Close guides" onClick={onClose} className="tap grid size-9 place-items-center rounded-full text-faint hover:bg-raise hover:text-fg">
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {guide ? (
          <div className="px-5 pb-5 pt-4">
            <p className="flex items-center gap-1.5 text-xs text-faint">
              <Clock className="size-3.5" aria-hidden />
              {guide.minutes} min read
            </p>
            <p className="mt-2 text-sm text-muted">{guide.blurb}</p>
            <ol className="mt-4 space-y-3">
              {guide.steps.map((text, index) => (
                <li key={index} className="flex gap-3 text-sm leading-relaxed">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-hot/15 text-xs font-bold text-hot">{index + 1}</span>
                  <span className="min-w-0 pt-0.5">{text}</span>
                </li>
              ))}
            </ol>
            {guide.tip ? <p className="mt-4 rounded-xl border border-line bg-raise px-3.5 py-3 text-sm text-muted">{guide.tip}</p> : null}
            <button
              type="button"
              onClick={() => onAction(guide.action.kind)}
              className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-hot text-[0.9375rem] font-bold text-bg hover:brightness-105"
            >
              {guide.action.kind === "tour" && guideActive ? "Back to the guide" : guide.action.label}
              <ArrowRight className="size-4" aria-hidden />
            </button>
          </div>
        ) : (
          <div className="px-5 pb-5 pt-4">
            <p className="text-sm text-muted">Short how-tos for the desk. Each one ends with a button that takes you there.</p>
            <GuideList title="Start here" items={start} read={read} onPick={show} />
            <GuideList title="Next up" items={next} read={read} onPick={show} />
            <section className="mt-5 hidden sm:block" aria-label="Keyboard shortcuts">
              <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-faint">Keyboard shortcuts</h3>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-2xl border border-line px-3.5 py-3 text-sm">
                {SHORTCUTS.map(([keys, what]) => (
                  <div key={keys} className="flex items-center justify-between gap-2">
                    <dt className="text-muted">{what}</dt>
                    <dd>
                      <kbd className="rounded-md border border-line bg-raise px-1.5 font-sans text-xs text-faint">{keys}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
            <p className="mt-5 text-xs text-faint">Press ? on the desk to open this again. Nothing here is financial advice.</p>
          </div>
        )}
      </div>
    </div>
  );
}

const SHORTCUTS: ReadonlyArray<readonly [string, string]> = [
  ["Ctrl/Cmd K", "Command palette"],
  ["/", "Search"],
  ["B", "Quick buy"],
  ["P", "Portfolio"],
  ["L", "Desk layout"],
  ["?", "This sheet"],
  ["Esc", "Close"],
];

function GuideList({ title, items, read, onPick }: { title: string; items: Guide[]; read: string[]; onPick: (guide: Guide) => void }) {
  return (
    <section className="mt-5">
      <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-faint">{title}</h3>
      <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl border border-line">
        {items.map((item) => {
          const seen = read.includes(item.id);
          return (
            <li key={item.id}>
              <button type="button" onClick={() => onPick(item)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left hover:bg-raise">
                <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", seen ? "bg-raise text-faint" : "bg-hot/15 text-hot")}>
                  {seen ? <Check className="size-4" aria-hidden /> : <BookOpen className="size-4" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{item.title}</span>
                  <span className="block truncate text-xs text-muted">{item.blurb}</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-faint">
                  {item.minutes} min<span className="sr-only">{seen ? ", read" : ""}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
