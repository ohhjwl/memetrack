import { useEffect, useState } from "react";
import { Pause, Play, Repeat, Trash2, Wallet } from "lucide-react";
import { Segmented } from "@/components/controls";
import { RugWarning } from "@/components/safety-badge";
import type { Token } from "@/lib/market";
import {
  EVERY_CHOICES,
  MAX_BUYS_CAP,
  amountText,
  monthlySpend,
  recurringProblem,
  scheduleText,
  type NewRecurring,
  type RecurringEvery,
  type RecurringPlan,
  type RecurringRun,
} from "@/lib/recurring-core";
import { SWAP_FEE_LABEL as PLATFORM_FEE_LABEL } from "@/lib/swap-fee";
import { cn, money, pct, price, shortAddr } from "@/lib/utils";

export type RecurringInput = Pick<NewRecurring, "mode" | "usd" | "sol" | "every" | "startAt" | "tz" | "maxBuys">;

const deviceTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** A time as the value of a datetime-local input, on this device's clock. */
function localInput(at: number) {
  const date = new Date(at);
  return new Date(at - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** "Today 9:00 AM", "Mon, Jan 4, 9:00 AM". */
function whenText(at: number) {
  const date = new Date(at);
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString() ? `today ${time}` : `${date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}, ${time}`;
}

/** The Recurring tab of the buy ticket. */
export function RecurringForm({
  token,
  fill,
  signedIn,
  paperOn,
  wallet,
  onCreate,
}: {
  token: Token;
  fill: "wallet" | "paper";
  signedIn: boolean;
  paperOn: boolean;
  wallet?: { connected: boolean; onConnect: () => void };
  onCreate: (input: RecurringInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
}) {
  const [size, setSize] = useState("");
  const [every, setEvery] = useState<RecurringEvery>("week");
  const [first, setFirst] = useState<"now" | "later">("now");
  const [startAt, setStartAt] = useState("");
  const [maxText, setMaxText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isWallet = fill === "wallet";

  useEffect(() => {
    setSize("");
    setError("");
  }, [token.id, fill]);

  const amount = Number(size) || 0;
  const start = first === "later" && startAt ? new Date(startAt).getTime() : null;
  const input: RecurringInput = {
    mode: fill,
    usd: isWallet ? 0 : amount,
    sol: isWallet ? amount : 0,
    every,
    startAt: start,
    tz: deviceTz(),
    maxBuys: Number(maxText) > 0 ? Math.min(MAX_BUYS_CAP, Math.round(Number(maxText))) : null,
  };
  const month = monthlySpend(input);

  async function submit() {
    if (isWallet && !wallet?.connected) {
      wallet?.onConnect();
      return;
    }
    const problem = !signedIn
      ? "Sign in to set up recurring buys"
      : !isWallet && !paperOn
        ? "Turn on paper trading in Settings"
        : first === "later" && !start
          ? "Pick the time of the first buy"
          : recurringProblem(input, Date.now());
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const result = await onCreate(input);
      if (result.ok) {
        setSize("");
        setMaxText("");
        setFirst("now");
      } else setError(result.reason);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-2">
      <label className="flex items-center rounded-2xl border border-line bg-raise px-3 py-2.5 focus-within:border-faint">
        <span className="shrink-0 text-xs font-medium text-muted">Each buy</span>
        <input
          value={size}
          onChange={(event) => {
            setSize(event.target.value.replace(/[^0-9.]/g, "").slice(0, 12));
            setError("");
          }}
          inputMode="decimal"
          placeholder={isWallet ? "0.1" : "50"}
          aria-label={isWallet ? "SOL to spend on each buy" : "Dollars to spend on each buy"}
          className="ml-2 w-full min-w-0 bg-transparent text-right text-2xl font-medium tabular-nums outline-none placeholder:text-faint focus-visible:shadow-none"
        />
        <span className="ml-1.5 shrink-0 text-xs text-faint">{isWallet ? "SOL" : "USD"}</span>
      </label>
      <div className="grid grid-cols-4 gap-2">
        {(isWallet ? [0.05, 0.1, 0.25, 0.5] : [10, 25, 50, 100]).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => {
              setSize(String(item));
              setError("");
            }}
            className="h-9 rounded-xl border border-line bg-raise text-xs font-medium tabular-nums hover:border-faint hover:bg-chip"
          >
            {isWallet ? item : `$${item}`}
          </button>
        ))}
      </div>

      <div>
        <p className="mb-1 text-xs font-medium text-muted">Buy every</p>
        <Segmented label="How often to buy" options={EVERY_CHOICES} value={every} onChange={setEvery} columns={3} />
      </div>

      <div>
        <p className="mb-1 text-xs font-medium text-muted">First buy</p>
        <Segmented
          label="When the first buy happens"
          options={[
            { id: "now", label: "Now" },
            { id: "later", label: "Pick a time" },
          ]}
          value={first}
          onChange={(next: "now" | "later") => {
            setFirst(next);
            // Start the picker on the next full hour.
            if (next === "later" && !startAt) setStartAt(localInput(Math.ceil((Date.now() + 60_000) / 3_600_000) * 3_600_000));
          }}
          columns={2}
        />
        {first === "later" ? (
          <input
            type="datetime-local"
            value={startAt}
            min={localInput(Date.now())}
            onChange={(event) => {
              setStartAt(event.target.value);
              setError("");
            }}
            aria-label="Date and time of the first buy"
            className="mt-2 h-10 w-full min-w-0 rounded-xl border border-line bg-raise px-3 text-sm tabular-nums outline-none [color-scheme:dark]"
          />
        ) : null}
      </div>

      <label className="flex items-center gap-2 text-xs font-medium text-muted">
        <span className="flex-1">Stop after</span>
        <input
          value={maxText}
          onChange={(event) => setMaxText(event.target.value.replace(/\D/g, "").slice(0, 3))}
          inputMode="numeric"
          placeholder="no limit"
          aria-label="Stop after this many buys (blank = no limit)"
          className="h-9 w-24 rounded-xl border border-line bg-raise px-3 text-right text-sm tabular-nums text-fg outline-none placeholder:text-faint"
        />
        buys
      </label>

      {amount > 0 ? (
        <p className="rounded-xl bg-raise px-3 py-2 text-xs leading-relaxed text-muted" aria-live="polite">
          Buys <span className="font-semibold text-fg">{amountText(input)}</span> of {token.symbol} {scheduleText({ every, startAt: start ?? Date.now(), tz: input.tz })}
          {input.maxBuys ? `, ${input.maxBuys} time${input.maxBuys === 1 ? "" : "s"}` : ""}. Up to {isWallet ? `${+month.toFixed(2)} SOL` : money(month)} a month.
        </p>
      ) : null}
      <RugWarning token={token} side="buy" />
      {error ? (
        <p role="alert" className="rounded-xl bg-down/10 px-3 py-2 text-xs font-medium text-down">
          {error}
        </p>
      ) : null}
      <button type="button" onClick={() => void submit()} disabled={busy} className="h-12 w-full rounded-xl bg-pay text-[0.9375rem] font-semibold text-bg shadow-sm hover:brightness-105 disabled:opacity-40">
        {isWallet && !wallet?.connected ? "Connect wallet" : busy ? "Setting up…" : "Start recurring buy"}
      </button>
      <p className="text-center text-xs leading-relaxed text-faint">
        {isWallet
          ? `When a buy is due you get an alert and an Approve card here, and your wallet signs it (${PLATFORM_FEE_LABEL} fee). Nothing is bought without your approval. Alerts need push or Telegram on in Settings, and can come up to 15 minutes late.`
          : "Paper buys fill by themselves on our server at the live price, up to 15 minutes late while MemeTrack is closed."}
      </p>
    </div>
  );
}

const RUN_TEXT: Record<RecurringRun["status"], string> = {
  filling: "Buying…",
  due: "Waiting for you",
  sending: "In your wallet",
  filled: "Bought",
  missed: "Missed",
  skipped: "Skipped",
  failed: "Failed",
  unsure: "Check your wallet",
};

/** Plans with their progress and controls. Used on a coin's page (its own plans) and in Portfolio (all of them). */
export function RecurringList({
  plans,
  runs,
  marks,
  showCoin = false,
  onOpen,
  onEdit,
  className,
}: {
  plans: RecurringPlan[];
  runs: RecurringRun[];
  /** Live price of a coin, 0 when unknown. */
  marks: (tokenId: string) => number;
  showCoin?: boolean;
  onOpen?: (plan: RecurringPlan) => void;
  onEdit: (id: string, action: "pause" | "resume" | "delete") => void;
  className?: string;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  if (!plans.length && !showCoin) return null;
  return (
    <section aria-label="Recurring buys" className={className}>
      <h3 className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold tracking-tight">
        <Repeat className="size-3.5 text-muted" aria-hidden />
        Recurring buys
      </h3>
      {!plans.length ? (
        <p className="border-t border-line px-3 py-3 text-xs text-muted">Buy a coin a little at a time. Open any coin, press Buy, then Recurring.</p>
      ) : null}
      {plans.map((plan) => {
        const now = marks(plan.tokenId);
        const change = now > 0 && plan.avgPrice > 0 ? ((now - plan.avgPrice) / plan.avgPrice) * 100 : null;
        const history = runs.filter((run) => run.planId === plan.id).slice(0, 3);
        const on = plan.status === "active";
        return (
          <div key={plan.id} className="border-t border-line px-3 py-2.5">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {showCoin ? (
                    <button type="button" onClick={() => onOpen?.(plan)} className="hover:underline">
                      {plan.symbol}
                    </button>
                  ) : null}{" "}
                  {amountText(plan)} <span className="font-normal text-muted">· {plan.mode === "paper" ? "Paper" : shortAddr(plan.wallet ?? "")}</span>
                </p>
                <p className="text-xs text-muted">{scheduleText(plan)}</p>
                <p className={cn("text-xs tabular-nums", on ? "text-faint" : plan.status === "done" ? "text-up" : "text-hot")}>
                  {on ? `Next ${whenText(plan.nextAt)}` : plan.status === "done" ? "Finished" : `Paused${plan.reason && plan.reason !== "paused by you" ? `: ${plan.reason}` : ""}`}
                  {" · "}
                  {plan.buys}
                  {plan.maxBuys ? ` of ${plan.maxBuys}` : ""} {plan.buys === 1 && !plan.maxBuys ? "buy" : "buys"}
                </p>
                {plan.avgPrice > 0 ? (
                  <p className="text-xs tabular-nums text-faint">
                    {money(plan.spentUsd)} spent · average {price(plan.avgPrice)}
                    {change != null ? <span className={change >= 0 ? "text-up" : "text-down"}> ({pct(change)} since)</span> : null}
                  </p>
                ) : null}
              </div>
              {plan.status !== "done" ? (
                <button
                  type="button"
                  onClick={() => onEdit(plan.id, on ? "pause" : "resume")}
                  aria-label={`${on ? "Pause" : "Resume"} recurring buy of ${plan.symbol}`}
                  className="grid size-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-raise hover:text-fg"
                >
                  {on ? <Pause className="size-4" /> : <Play className="size-4" />}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setAsking(asking === plan.id ? null : plan.id)}
                aria-label={`Delete recurring buy of ${plan.symbol}`}
                aria-expanded={asking === plan.id}
                className="grid size-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-raise hover:text-fg"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
            {asking === plan.id ? (
              <div className="mt-2 flex items-center gap-2 text-xs">
                <span className="flex-1 text-muted">Delete this plan? Coins you bought stay yours.</span>
                <button type="button" onClick={() => setAsking(null)} className="h-8 rounded-full border border-line px-3 font-medium hover:bg-raise">
                  Keep
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAsking(null);
                    onEdit(plan.id, "delete");
                  }}
                  className="h-8 rounded-full bg-down px-3 font-semibold text-fg"
                >
                  Delete
                </button>
              </div>
            ) : null}
            {history.length ? (
              <ul className="mt-1.5 space-y-0.5">
                {history.map((run) => (
                  <li key={run.id} className="flex gap-2 text-xs text-faint">
                    <span className="shrink-0 tabular-nums">{whenText(run.dueAt)}</span>
                    <span className={cn("min-w-0 flex-1 truncate text-right", run.status === "filled" ? "text-up" : run.status === "skipped" ? "" : run.status === "due" || run.status === "unsure" ? "text-hot" : run.status === "missed" || run.status === "failed" ? "text-down" : "")}>
                      {run.signature ? (
                        <a href={`https://solscan.io/tx/${run.signature}`} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
                          {RUN_TEXT[run.status]}
                        </a>
                      ) : (
                        RUN_TEXT[run.status]
                      )}
                      {run.status === "filled" && run.price ? ` at ${price(run.price)}` : run.reason && (run.status === "failed" || run.status === "missed") ? `: ${run.reason}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

/** Approve cards for wallet buys that are due. */
export function RecurringPrompts({
  awaiting,
  activeWallet,
  busyId,
  offset,
  onApprove,
  onSkip,
  onOpen,
}: {
  awaiting: RecurringRun[];
  activeWallet: string | null;
  busyId: string | null;
  /** Other prompt stacks showing: sit above them. */
  offset: number;
  onApprove: (run: RecurringRun) => void;
  onSkip: (run: RecurringRun) => void;
  onOpen: (run: RecurringRun) => void;
}) {
  const live = awaiting.slice(0, 2);
  if (!live.length) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 px-3 lg:bottom-6 lg:items-end lg:px-6"
      style={offset > 0 ? { marginBottom: `${Math.min(offset, 3) * 8.25}rem` } : undefined}
      aria-live="polite"
    >
      {live.map((run) => {
        const busy = busyId === run.id || run.status === "sending";
        const otherWallet = activeWallet != null && activeWallet !== run.wallet;
        return (
          <div key={run.id} role="group" aria-label={`Recurring buy of ${run.symbol} is due`} className="shadow-pop pointer-events-auto w-full max-w-sm rounded-2xl border border-hot/40 bg-panel p-3.5">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-hot/15 text-hot">
                <Repeat className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">
                  Recurring buy due:{" "}
                  <button type="button" onClick={() => onOpen(run)} className="underline decoration-faint underline-offset-2 hover:decoration-fg">
                    {run.symbol}
                  </button>
                </p>
                <p className="text-xs text-muted">
                  Buy {+run.sol.toFixed(6)} SOL from {shortAddr(run.wallet ?? "")}
                  {run.promptUntil ? ` · open until ${whenText(run.promptUntil)}` : ""}
                </p>
                {run.reason && run.status === "due" ? <p className="mt-0.5 text-xs text-down">Last try: {run.reason}</p> : null}
                {otherWallet ? <p className="mt-0.5 text-xs text-faint">Switch to that wallet to approve.</p> : null}
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={busy} onClick={() => onSkip(run)} className="h-9 flex-1 rounded-full border border-line text-sm font-semibold text-muted hover:bg-raise hover:text-fg disabled:opacity-60">
                Skip
              </button>
              <button type="button" disabled={busy} onClick={() => onApprove(run)} className="flex h-9 flex-[2] items-center justify-center gap-1.5 rounded-full bg-hot text-sm font-semibold text-bg disabled:opacity-60">
                <Wallet className="size-4" aria-hidden />
                {busy ? "Check your wallet…" : activeWallet == null ? "Connect & approve" : "Approve buy"}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
