import { useEffect, useId, useRef, useState } from "react";
import { Crosshair, Pause, Play, Plus, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { useModal } from "@/lib/a11y";
import { Segmented } from "@/components/controls";
import { NumField, ToggleRow } from "@/components/copy-desk";
import { SWAP_FEE_LABEL } from "@/lib/swap-fee";
import {
  HOURLY_STEPS,
  INSIDER_STEPS,
  MAX_AGE_STEPS,
  MAX_SNIPE_RULES,
  SNIPE_PROMPT_TTL_MS,
  defaultSnipeRule,
  ruleName,
  ruleSummary,
  unitText,
  type SnipeBuy,
  type SnipeMode,
  type SnipeRule,
  type SnipeRuleInput,
  type SnipeVenue,
} from "@/lib/sniper-core";
import type { Sniper } from "@/lib/sniper-client";
import { cn, money } from "@/lib/utils";

// ---------------------------------------------------------------- strip on the Launches tab

/** One line above the Launches feed: is auto-buy on, how much of today's cap is used, and a way in. */
export function SniperBar({ sniper, signedIn, onOpen }: { sniper: Sniper; signedIn: boolean; onOpen: () => void }) {
  const on = sniper.rules.filter((rule) => rule.enabled);
  const paper = on.filter((rule) => rule.mode === "paper");
  const wallet = on.filter((rule) => rule.mode === "wallet");
  const used = (list: SnipeRule[]) => list.reduce((sum, rule) => sum + (sniper.usage[rule.id]?.spentToday ?? 0), 0);
  const cap = (list: SnipeRule[]) => list.reduce((sum, rule) => sum + rule.dailyCap, 0);
  const today = new Date().setUTCHours(0, 0, 0, 0);
  const bought = sniper.buys.filter((buy) => (buy.status === "filled" || buy.status === "sent") && buy.createdAt >= today).length;
  const spend = [
    paper.length ? `${unitText("paper", used(paper))} of ${unitText("paper", cap(paper))}` : "",
    wallet.length ? `${unitText("wallet", used(wallet))} of ${unitText("wallet", cap(wallet))}` : "",
  ].filter(Boolean);

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-raise/40 px-3 py-2">
      <span className={cn("grid size-6 place-items-center rounded-full", on.length ? "bg-hot/15 text-hot" : "bg-chip text-faint")}>
        <Crosshair className="size-3.5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 text-xs">
        <span className="font-semibold">Auto-buy</span>{" "}
        {!signedIn ? (
          <span className="text-faint">· sign in to snipe new launches that pass your safety filters</span>
        ) : on.length ? (
          <span className="text-muted">
            · {on.length} on · {spend.join(" + ")} today · {bought} bought
            {sniper.pending.length ? <span className="font-semibold text-hot"> · {sniper.pending.length} waiting for you</span> : null}
          </span>
        ) : (
          <span className="text-faint">· off. Buy launches that pass your safety score, with a hard daily limit.</span>
        )}
      </span>
      {signedIn && on.length ? (
        <button
          type="button"
          onClick={() =>
            void sniper
              .setAll(false)
              .then(() => toast("All snipers stopped", { description: "Open buys keep their stop loss and take profit." }))
              .catch(() => toast("Couldn't stop them. Try again."))
          }
          className="h-7 rounded-full border border-down/40 px-2.5 text-[0.6875rem] font-semibold text-down hover:bg-down/10"
        >
          Stop all
        </button>
      ) : null}
      <button type="button" onClick={onOpen} className="h-7 rounded-full bg-hot px-3 text-[0.6875rem] font-semibold text-bg">
        {sniper.rules.length ? "Manage" : "Set up"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- manager (list + editor)

const STATUS_TEXT: Record<SnipeBuy["status"], string> = {
  filled: "Bought",
  skipped: "Skipped",
  failed: "Failed",
  pending: "Waiting for you",
  sent: "Bought from wallet",
  dismissed: "You skipped",
  expired: "Expired",
};

export function SniperManager({
  sniper,
  signedIn,
  walletConnected,
  onOpenCoin,
  onClose,
}: {
  sniper: Sniper;
  signedIn: boolean;
  walletConnected: boolean;
  onOpenCoin: (buy: SnipeBuy) => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [editing, setEditing] = useState<SnipeRuleInput | null>(null);
  useModal(panelRef, true, () => (editing ? setEditing(null) : onClose()));
  const [busy, setBusy] = useState<string | null>(null);
  const [showSkips, setShowSkips] = useState(false);
  const activity = sniper.buys.filter((buy) => buy.status !== "pending" && (showSkips || buy.status !== "skipped")).slice(0, 60);
  const skips = sniper.buys.filter((buy) => buy.status === "skipped").length;

  useEffect(() => {
    // First visit with nothing set up: go straight to the editor.
    if (signedIn && sniper.ready && sniper.rules.length === 0) setEditing({ ...defaultSnipeRule("paper") });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sniper.ready]);

  async function toggle(rule: SnipeRule) {
    setBusy(rule.id);
    const result = await sniper.save({ ...rule, enabled: !rule.enabled });
    setBusy(null);
    if (!result.ok) toast(result.reason);
  }

  async function remove(rule: SnipeRule, index: number) {
    setBusy(rule.id);
    try {
      await sniper.remove(rule.id);
      toast(`Deleted ${ruleName(rule, index)}`, { description: "Open buys keep their stop loss and take profit." });
    } catch {
      toast("Couldn't delete it. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid h-dvh w-full place-items-end bg-bg/70 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:place-items-center" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="shadow-pop max-h-[min(100dvh-1.5rem,52rem)] w-full max-w-xl overflow-y-auto rounded-2xl border border-line bg-panel p-5 outline-none"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-2xl font-bold tracking-[-0.03em]">
              {editing ? (editing.id ? "Edit sniper" : "New sniper") : "Launch sniper"}
            </h2>
            <p className="text-sm text-muted">Auto-buy brand-new Solana launches that pass your safety filters, never past your daily limit.</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="tap grid size-9 shrink-0 place-items-center rounded-full text-lg text-muted hover:bg-raise hover:text-fg">
            <span aria-hidden>×</span>
          </button>
        </div>

        {!signedIn ? (
          <p className="mt-4 rounded-xl border border-line bg-raise px-3.5 py-3 text-sm text-muted">
            Sign in to use auto-buy. Snipers run on your account, so paper snipers keep working with MemeTrack closed.
          </p>
        ) : editing ? (
          <SniperEditor
            key={editing.id ?? "new"}
            initial={editing}
            walletConnected={walletConnected}
            onSave={async (input) => {
              const result = await sniper.save(input);
              if (result.ok) {
                toast(input.id ? "Sniper saved" : "Sniper on", {
                  description: input.mode === "wallet" ? "You'll be asked to approve each buy with your wallet." : "Paper buys run on their own, even with MemeTrack closed.",
                });
                setEditing(null);
              }
              return result;
            }}
            onCancel={() => (sniper.rules.length ? setEditing(null) : onClose())}
          />
        ) : (
          <div className="mt-4 flex flex-col gap-4">
            <section aria-label="Your snipers" className="rounded-2xl border border-line">
              {sniper.rules.length === 0 ? (
                <p className="px-4 py-5 text-sm text-muted">No snipers yet.</p>
              ) : (
                <ul>
                  {sniper.rules.map((rule, index) => {
                    const use = sniper.usage[rule.id] ?? { spentToday: 0, lastHour: 0, open: 0 };
                    const pct = rule.dailyCap > 0 ? Math.min(100, (use.spentToday / rule.dailyCap) * 100) : 0;
                    return (
                      <li key={rule.id} className="border-t border-line px-4 py-3 first:border-t-0">
                        <div className="flex items-center gap-2">
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold">{ruleName(rule, index)}</span>
                              <span className={cn("rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold", rule.mode === "wallet" ? "bg-up/15 text-up" : "bg-chip text-muted")}>
                                {rule.mode === "wallet" ? "Wallet" : "Paper"}
                              </span>
                              {!rule.enabled ? <span className="rounded-full bg-chip px-2 py-0.5 text-[0.6875rem] font-semibold text-faint">Paused</span> : null}
                            </span>
                            <span className="block text-xs text-faint">{ruleSummary(rule)}</span>
                          </span>
                          <button
                            type="button"
                            disabled={busy === rule.id}
                            aria-label={rule.enabled ? `Pause ${ruleName(rule, index)}` : `Resume ${ruleName(rule, index)}`}
                            onClick={() => void toggle(rule)}
                            className="tap grid size-8 place-items-center rounded-full text-muted hover:bg-raise hover:text-fg"
                          >
                            {rule.enabled ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditing({ ...rule })}
                            className="h-8 rounded-full border border-line px-3 text-xs font-semibold text-muted hover:bg-raise hover:text-fg"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy === rule.id}
                            aria-label={`Delete ${ruleName(rule, index)}`}
                            onClick={() => void remove(rule, index)}
                            className="tap grid size-8 place-items-center rounded-full text-muted hover:bg-down/10 hover:text-down"
                          >
                            <Trash2 className="size-4" aria-hidden />
                          </button>
                        </div>
                        <div className="mt-2 flex items-center gap-2 text-[0.6875rem] tabular-nums text-faint">
                          <div
                            role="meter"
                            aria-label="Spent today"
                            aria-valuemin={0}
                            aria-valuemax={rule.dailyCap}
                            aria-valuenow={use.spentToday}
                            className="h-1.5 flex-1 overflow-hidden rounded-full bg-chip"
                          >
                            <div className={cn("h-full rounded-full", pct >= 100 ? "bg-down" : "bg-hot")} style={{ width: `${pct}%` }} />
                          </div>
                          <span>
                            {unitText(rule.mode, use.spentToday)} / {unitText(rule.mode, rule.dailyCap)} today · {use.lastHour}/{rule.maxPerHour} this hour · {use.open}
                            {rule.maxOpen > 0 ? `/${rule.maxOpen}` : ""} open
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {sniper.rules.length < MAX_SNIPE_RULES ? (
                <button
                  type="button"
                  onClick={() => setEditing({ ...defaultSnipeRule("paper") })}
                  className="flex w-full items-center justify-center gap-1.5 border-t border-line px-4 py-2.5 text-sm font-semibold text-hot hover:bg-raise"
                >
                  <Plus className="size-4" aria-hidden /> New sniper
                </button>
              ) : null}
            </section>

            <section aria-labelledby="snipe-activity">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 id="snipe-activity" className="text-sm font-semibold">
                  Activity, last 2 days
                </h3>
                {skips ? (
                  <button type="button" onClick={() => setShowSkips((v) => !v)} aria-pressed={showSkips} className="text-xs font-medium text-muted hover:text-fg">
                    {showSkips ? "Hide skipped" : `Show ${skips} skipped`}
                  </button>
                ) : null}
              </div>
              {activity.length === 0 ? (
                <p className="rounded-2xl border border-line px-4 py-5 text-sm text-muted">
                  {sniper.rules.some((rule) => rule.enabled)
                    ? "Watching. Buys show here, and coins that passed your market filters but failed the safety check show as skipped with the reason."
                    : "Turn a sniper on to start."}
                </p>
              ) : (
                <ul className="rounded-2xl border border-line">
                  {activity.map((buy) => {
                    const good = buy.status === "filled" || buy.status === "sent";
                    return (
                      <li key={buy.id} className="flex items-center gap-3 border-t border-line/60 px-4 py-2.5 first:border-t-0">
                        <button type="button" onClick={() => onOpenCoin(buy)} className="min-w-0 flex-1 text-left">
                          <span className="block truncate text-sm font-semibold">
                            {buy.symbol}
                            {buy.score != null ? <span className="font-normal text-faint"> · safety {buy.score}</span> : null}
                            {buy.marketCap > 0 ? <span className="font-normal text-faint"> · MC {money(buy.marketCap)}</span> : null}
                          </span>
                          <span className={cn("block truncate text-xs", good ? "text-muted" : "text-faint")}>
                            {STATUS_TEXT[buy.status]}
                            {buy.reason ? `: ${buy.reason}` : ""}
                            {good && buy.mode === "paper" && buy.usd > 0 ? ` · ${money(buy.usd)}` : ""}
                            {good && buy.mode === "wallet" && buy.sol > 0 ? ` · ${buy.sol} SOL` : ""}
                          </span>
                        </button>
                        <span className="w-16 shrink-0 text-right text-xs tabular-nums text-faint">
                          {buy.signature ? (
                            <a href={`https://solscan.io/tx/${buy.signature}`} target="_blank" rel="noreferrer" className="hover:text-fg">
                              Solscan
                            </a>
                          ) : (
                            ago(buy.createdAt)
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <p className="text-xs text-faint">
              How it works: snipers check the Launches feed every few seconds while your desk is open, and every run of the scheduler otherwise. Each coin is bought at most
              once per sniper. The safety score is a quick read, not a guarantee: most new launches go to zero.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function SniperEditor({
  initial,
  walletConnected,
  onSave,
  onCancel,
}: {
  initial: SnipeRuleInput;
  walletConnected: boolean;
  onSave: (input: SnipeRuleInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<SnipeRuleInput>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wallet = form.mode === "wallet";
  const unit = wallet ? "SOL" : "$";
  const set = (patch: Partial<SnipeRuleInput>) => setForm((current) => ({ ...current, ...patch }));

  function switchMode(mode: SnipeMode) {
    if (mode === form.mode) return;
    const base = defaultSnipeRule(mode);
    set({ mode, amount: base.amount, dailyCap: base.dailyCap });
  }

  async function submit() {
    setBusy(true);
    setError("");
    const result = await onSave(form);
    setBusy(false);
    if (!result.ok) setError(result.reason);
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      <label className="block text-xs text-faint">
        Name
        <input
          value={form.label}
          maxLength={24}
          onChange={(event) => set({ label: event.target.value })}
          placeholder="e.g. Safe pump.fun"
          className="mt-1 h-9 w-full rounded-xl border border-line bg-raise px-3 text-sm text-fg outline-none placeholder:text-faint"
        />
      </label>

      <div>
        <p className="mb-1.5 text-xs text-faint">Buy with</p>
        <Segmented<SnipeMode>
          label="Buy with"
          value={form.mode}
          onChange={switchMode}
          options={[
            { id: "paper", label: "Paper money", hint: "Automatic, 24/7" },
            { id: "wallet", label: "My wallet", hint: "You approve each" },
          ]}
        />
        <p className="mt-2 text-xs text-faint">
          {wallet ? (
            <>
              Real SOL from your connected wallet. MemeTrack never holds your keys, so it can't buy for you: when a launch passes, you get a prompt here (and by push or
              Telegram if alerts are on) and your wallet signs it. Prompts expire after {Math.round(SNIPE_PROMPT_TTL_MS / 60_000)} minutes. Swaps carry the{" "}
              {SWAP_FEE_LABEL} MemeTrack fee.{walletConnected ? "" : " Connect a wallet before you approve."}
            </>
          ) : (
            <>Paper buys fill on the server at the live price, even with MemeTrack closed, and count on your paper P&amp;L and the Traders board.</>
          )}
        </p>
      </div>

      <div>
        <p className="mb-1.5 text-xs text-faint">Spend</p>
        <div className="grid grid-cols-2 items-end gap-2">
          <NumField label={`Per buy (${unit})`} value={form.amount} step={wallet ? 0.01 : 5} onChange={(amount) => set({ amount })} />
          <NumField label={`Daily limit (${unit})`} hint="required" value={form.dailyCap} step={wallet ? 0.1 : 50} onChange={(dailyCap) => set({ dailyCap })} />
          <SelectField
            label="Buys per hour, at most"
            value={form.maxPerHour}
            options={HOURLY_STEPS.map((n) => ({ id: n, text: String(n) }))}
            onChange={(maxPerHour) => set({ maxPerHour })}
          />
          <NumField label="Max open coins" hint="0 = no cap" value={form.maxOpen} step={1} onChange={(maxOpen) => set({ maxOpen: Math.round(maxOpen) })} />
        </div>
        <p className="mt-2 text-xs text-faint">
          The daily limit is a hard stop: once {form.dailyCap > 0 ? unitText(form.mode, form.dailyCap) : "it"} is spent (UTC day), this sniper buys nothing more until
          tomorrow. Wallet prompts waiting for you count toward it.
        </p>
      </div>

      <div>
        <p className="mb-1.5 text-xs text-faint">Safety</p>
        <SelectField
          label="Safety score at least"
          value={form.minScore}
          options={[0, 40, 50, 60, 70, 75, 85].map((n) => ({ id: n, text: n === 0 ? "Any (still needs a report)" : `${n}+` }))}
          onChange={(minScore) => set({ minScore })}
        />
        <div className="mt-3">
          <ToggleRow
            title="Wait for the launch check"
            note="Also read the coin's first trades and the dev's past coins. Skip bundled, sniper-heavy and serial-rug launches. Slower by a few seconds."
            on={form.deepCheck}
            onChange={(deepCheck) => set({ deepCheck })}
          />
        </div>
        <div className="mt-3">
          <ToggleRow
            title="Live rug watch"
            note="Check the dev, bundle and sniper wallets right before buying. Skip if the dev is selling or moving coins, or the bundle or snipers are dumping."
            on={form.liveWatch}
            onChange={(liveWatch) => set({ liveWatch })}
          />
        </div>
        <div className="mt-3">
          <SelectField
            label="Dev + bundle + snipers hold at most"
            value={form.maxInsiderPct}
            options={INSIDER_STEPS.map((n) => ({ id: n, text: n === 0 ? "Any" : `${n}% of supply` }))}
            onChange={(maxInsiderPct) => set({ maxInsiderPct })}
          />
        </div>
        <p className="mt-2 text-xs text-faint">Coins with freeze or mint authority still on, or already rugged, are always skipped.</p>
      </div>

      <div>
        <p className="mb-1.5 text-xs text-faint">Which launches</p>
        <div className="mb-2">
          <Segmented<SnipeVenue>
            label="Venue"
            value={form.venue}
            onChange={(venue) => set({ venue })}
            options={[
              { id: "all", label: "Any" },
              { id: "pump", label: "pump.fun" },
              { id: "migrated", label: "Migrated", hint: "New PumpSwap pools, where a pump.fun coin goes once its curve fills" },
              { id: "dex", label: "Other dex" },
            ]}
          />
        </div>
        <div className="grid grid-cols-2 items-end gap-2">
          <SelectField
            label="Younger than"
            value={form.maxAgeMin}
            options={MAX_AGE_STEPS.map((n) => ({ id: n, text: n < 60 ? `${n} min` : "1 hour" }))}
            onChange={(maxAgeMin) => set({ maxAgeMin })}
          />
          <NumField label="Liquidity at least ($)" value={form.minLiquidity} step={1000} onChange={(minLiquidity) => set({ minLiquidity })} />
          <NumField label="Market cap at least ($)" hint="0 = any" value={form.minMcap} step={10000} onChange={(minMcap) => set({ minMcap })} />
          <NumField label="Market cap at most ($)" hint="0 = any" value={form.maxMcap} step={50000} onChange={(maxMcap) => set({ maxMcap })} />
          <NumField label="Buys in last 5 min, at least" hint="0 = any" value={form.minBuys5} step={5} onChange={(minBuys5) => set({ minBuys5: Math.round(minBuys5) })} />
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-xs text-faint">Exits on each buy</p>
        <div className="grid grid-cols-2 items-end gap-2">
          <NumField label="Stop loss %" hint="0 = off" value={form.stopLossPct} step={5} onChange={(stopLossPct) => set({ stopLossPct })} />
          <NumField label="Take profit %" hint="0 = off" value={form.takeProfitPct} step={10} onChange={(takeProfitPct) => set({ takeProfitPct })} />
        </div>
        {wallet ? <p className="mt-2 text-xs text-faint">Wallet exits are watched by the open desk, which asks your wallet to approve the sell when one is hit.</p> : null}
      </div>

      <ToggleRow title="Sniper on" note="Pause to stop new buys. Open buys keep their exits." on={form.enabled} onChange={(enabled) => set({ enabled })} />

      {error ? (
        <p role="alert" className="rounded-xl border border-down/40 bg-down/10 px-3 py-2 text-sm text-down">
          {error}
        </p>
      ) : null}

      <p className="text-xs text-faint">Not advice. Brand-new coins are the riskiest thing on the desk; many are built to trap snipers. Only use money you can lose.</p>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-10 rounded-full border border-line px-4 text-sm font-semibold text-muted hover:bg-raise hover:text-fg">
          Cancel
        </button>
        <button type="button" disabled={busy} onClick={() => void submit()} className="h-10 rounded-full bg-hot px-5 text-sm font-semibold text-bg disabled:opacity-60">
          {busy ? "Saving…" : form.id ? "Save" : "Start sniper"}
        </button>
      </div>
    </div>
  );
}

function SelectField<T extends number>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; text: string }[]; onChange: (value: T) => void }) {
  return (
    <label className="block text-xs text-faint">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(Number(event.target.value) as T)}
        className="mt-1 h-9 w-full rounded-xl border border-line bg-raise px-3 text-sm tabular-nums text-fg outline-none"
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.text}
          </option>
        ))}
      </select>
    </label>
  );
}

// ---------------------------------------------------------------- wallet prompts

/** Wallet snipes waiting for approval, shown over the desk wherever you are. */
export function SnipePrompts({
  pending,
  rules,
  busyId,
  walletConnected,
  offset,
  onApprove,
  onSkip,
}: {
  pending: SnipeBuy[];
  rules: SnipeRule[];
  busyId: string | null;
  walletConnected: boolean;
  /** Copy prompts showing too: sit above them. */
  offset: number;
  onApprove: (buy: SnipeBuy) => void;
  onSkip: (buy: SnipeBuy) => void;
}) {
  const now = useNow(pending.length > 0);
  const live = pending.filter((buy) => !buy.expiresAt || buy.expiresAt > now).slice(0, 3);
  if (!live.length) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 px-3 lg:bottom-6 lg:items-end lg:px-6"
      style={offset > 0 ? { marginBottom: `${Math.min(offset, 3) * 8.25}rem` } : undefined}
      aria-live="polite"
    >
      {live.map((buy) => {
        const index = rules.findIndex((item) => item.id === buy.ruleId);
        const rule = rules[index];
        const left = buy.expiresAt ? Math.max(0, Math.ceil((buy.expiresAt - now) / 1000)) : 0;
        const busy = busyId === buy.id;
        return (
          <div key={buy.id} role="group" aria-label={`Snipe ${buy.symbol}`} className="shadow-pop pointer-events-auto w-full max-w-sm rounded-2xl border border-hot/40 bg-panel p-3.5">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-hot/15 text-hot">
                <Crosshair className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">
                  New launch: {buy.symbol}
                  {buy.score != null ? <span className="font-normal text-muted"> · safety {buy.score}</span> : null}
                </p>
                <p className="text-xs text-muted">
                  {rule ? ruleName(rule, index) : "Sniper"} · buy {buy.sol} SOL{buy.usd > 0 ? ` (~${money(buy.usd)})` : ""} ·{" "}
                  <span className="tabular-nums">{left > 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : `${left}s`} left</span>
                </p>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={busy} onClick={() => onSkip(buy)} className="h-9 flex-1 rounded-full border border-line text-sm font-semibold text-muted hover:bg-raise hover:text-fg disabled:opacity-60">
                Skip
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onApprove(buy)}
                className="flex h-9 flex-[2] items-center justify-center gap-1.5 rounded-full bg-hot text-sm font-semibold text-bg disabled:opacity-60"
              >
                <Wallet className="size-4" aria-hidden />
                {busy ? "Check your wallet…" : walletConnected ? "Approve buy" : "Connect & approve"}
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

function ago(time: number) {
  const s = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
