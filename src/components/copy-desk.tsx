import { useEffect, useId, useRef, useState } from "react";
import { Copy as CopyIcon, Pause, Play, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { useModal } from "@/lib/a11y";
import { Segmented, Switch } from "@/components/controls";
import { CopyByWallet, FeedChip } from "@/components/copy-feed-note";
import { feedText } from "@/lib/copy-feed-core";
import { useFeedClock } from "@/lib/use-feed-clock";
import { SWAP_FEE_LABEL } from "@/lib/swap-fee";
import {
  MAX_RULES,
  PROMPT_TTL_MS,
  defaultRule,
  sizeText,
  sourceKindText,
  sourceText,
  walletFromText,
  type CopyMode,
  type CopyRule,
  type CopySizeKind,
  type CopySourceKind,
  type CopyTrade,
  type RuleInput,
} from "@/lib/copy-trade-core";
import type { CopyTrading } from "@/lib/copy-trade-client";
import { cn, money, shortAddr } from "@/lib/utils";

export type CopySource = { kind: CopySourceKind; id: string; label: string };

// ---------------------------------------------------------------- rule editor

/**
 * Set up (or change) copying one source. Paper copies are filled by the server
 * around the clock; wallet copies ask the user's wallet to approve each one.
 */
export function CopyRuleEditor({
  source,
  rule,
  signedIn,
  walletConnected,
  onSave,
  onDelete,
  onClose,
}: {
  source: CopySource;
  rule?: CopyRule;
  signedIn: boolean;
  walletConnected: boolean;
  onSave: (input: RuleInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModal(panelRef, true, onClose);
  const [form, setForm] = useState<RuleInput>(() =>
    rule
      ? { ...rule }
      : { ...defaultRule("paper"), sourceKind: source.kind, sourceId: source.id, label: source.label.slice(0, 24) },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wallet = form.mode === "wallet";
  const unit = wallet ? "SOL" : "$";
  const set = (patch: Partial<RuleInput>) => setForm((current) => ({ ...current, ...patch }));

  function switchMode(mode: CopyMode) {
    if (mode === form.mode) return;
    // Sizes are in different units, so switching mode resets them to that mode's defaults.
    const base = defaultRule(mode);
    set({ mode, amount: base.amount, maxPerTrade: base.maxPerTrade, dailyCap: base.dailyCap });
  }

  async function submit() {
    setBusy(true);
    setError("");
    const result = await onSave(form);
    setBusy(false);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    toast(rule ? "Copy settings saved" : `Copying ${form.label || sourceText({ ...form })}`, {
      description: wallet ? "You'll be asked to approve each copy with your wallet." : "New buys are copied on paper, even with MemeTrack closed.",
    });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 grid h-dvh w-full place-items-end bg-bg/70 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:place-items-center" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="shadow-pop max-h-[min(100dvh-1.5rem,48rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-panel p-5 outline-none"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-2xl font-bold tracking-[-0.03em]">
              {rule ? "Copy settings" : "Copy trade"}
            </h2>
            <p className="truncate text-sm text-muted">
              {sourceKindText({ sourceKind: source.kind, sourceId: source.id })} · {source.label || (source.kind === "wallet" ? shortAddr(source.id) : source.id)}
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="tap grid size-9 place-items-center rounded-full text-lg text-muted hover:bg-raise hover:text-fg">
            <span aria-hidden>×</span>
          </button>
        </div>

        {!signedIn ? (
          <p className="mt-4 rounded-xl border border-line bg-raise px-3.5 py-3 text-sm text-muted">Sign in to copy trade. Copies run on your account, so they keep working with MemeTrack closed.</p>
        ) : (
          <div className="mt-4 flex flex-col gap-4">
            <label className="block text-xs text-faint">
              Name
              <input
                value={form.label}
                maxLength={24}
                onChange={(event) => set({ label: event.target.value })}
                placeholder="e.g. Smart money 1"
                className="mt-1 h-9 w-full rounded-xl border border-line bg-raise px-3 text-sm text-fg outline-none placeholder:text-faint"
              />
            </label>

            <div>
              <p className="mb-1.5 text-xs text-faint">Copy with</p>
              <Segmented<CopyMode>
                label="Copy with"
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
                    Real SOL from your connected wallet. MemeTrack never holds your keys, so it can't trade for you: when they buy, you get a prompt here (and by push or
                    Telegram if alerts are on) and your wallet signs it. Prompts expire after {Math.round(PROMPT_TTL_MS / 60_000)} minutes. Swaps carry the {SWAP_FEE_LABEL}{" "}
                    MemeTrack fee.{walletConnected ? "" : " Connect a wallet before you approve."}
                  </>
                ) : (
                  <>Paper copies fill on the server at the live price, even with MemeTrack closed, and count on your paper P&amp;L and the Traders board.</>
                )}
              </p>
            </div>

            <div>
              <p className="mb-1.5 text-xs text-faint">Size per copy</p>
              <Segmented<CopySizeKind>
                label="Size per copy"
                value={form.sizeKind}
                onChange={(sizeKind) => set({ sizeKind })}
                options={[
                  { id: "fixed", label: wallet ? "Fixed SOL" : "Fixed $" },
                  { id: "ratio", label: "% of their buy" },
                ]}
              />
              <div className="mt-2 grid grid-cols-2 items-end gap-2">
                {form.sizeKind === "fixed" ? (
                  <NumField label={`Amount (${unit})`} value={form.amount} step={wallet ? 0.01 : 5} onChange={(amount) => set({ amount })} />
                ) : (
                  <NumField label="% of their buy" value={form.ratio} step={1} onChange={(ratio) => set({ ratio })} />
                )}
                <NumField label={`Max per copy (${unit})`} hint="0 = no cap" value={form.maxPerTrade} step={wallet ? 0.05 : 10} onChange={(maxPerTrade) => set({ maxPerTrade })} />
                <NumField label={`Daily limit (${unit})`} hint="0 = no cap" value={form.dailyCap} step={wallet ? 0.1 : 50} onChange={(dailyCap) => set({ dailyCap })} />
                <NumField label="Max open coins" hint="0 = no cap" value={form.maxOpen} step={1} onChange={(maxOpen) => set({ maxOpen: Math.round(maxOpen) })} />
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs text-faint">Exits on each copy</p>
              <div className="grid grid-cols-2 items-end gap-2">
                <NumField label="Stop loss %" hint="0 = off" value={form.stopLossPct} step={5} onChange={(stopLossPct) => set({ stopLossPct })} />
                <NumField label="Take profit %" hint="0 = off" value={form.takeProfitPct} step={10} onChange={(takeProfitPct) => set({ takeProfitPct })} />
              </div>
              {wallet ? (
                <p className="mt-2 text-xs text-faint">Wallet exits are watched by the open desk, which asks your wallet to approve the sell when one is hit.</p>
              ) : null}
            </div>

            <div>
              <p className="mb-1.5 text-xs text-faint">Only copy buys with</p>
              <div className="grid grid-cols-2 items-end gap-2">
                <NumField label="Their buy at least ($)" value={form.minSourceUsd} step={25} onChange={(minSourceUsd) => set({ minSourceUsd })} />
                <NumField label="Liquidity at least ($)" value={form.minLiquidity} step={1000} onChange={(minLiquidity) => set({ minLiquidity })} />
                <NumField label="Market cap at least ($)" hint="0 = any" value={form.minMcap} step={10000} onChange={(minMcap) => set({ minMcap })} />
                <NumField label="Market cap at most ($)" hint="0 = any" value={form.maxMcap} step={100000} onChange={(maxMcap) => set({ maxMcap })} />
              </div>
            </div>

            <ToggleRow title="Copy their sells" note={source.kind === "platform" ? "When they sell any of a coin, sell your whole copy of it." : "When they sell, sell the same share of your copy."} on={form.copySells} onChange={(copySells) => set({ copySells })} />
            <ToggleRow title="One buy per coin" note="Skip their extra buys of a coin you already copied." on={form.oncePerCoin} onChange={(oncePerCoin) => set({ oncePerCoin })} />
            <ToggleRow title="Copying on" note="Pause to stop new copies. Open copies keep their exits." on={form.enabled} onChange={(enabled) => set({ enabled })} />

            {error ? (
              <p role="alert" className="rounded-xl border border-down/40 bg-down/10 px-3 py-2 text-sm text-down">
                {error}
              </p>
            ) : null}

            <p className="text-xs text-faint">
              Copying is not advice. A copy fills after their trade, usually at a worse price, and memecoins can go to zero.
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {onDelete ? (
                <button type="button" onClick={onDelete} className="mr-auto h-10 rounded-full px-4 text-sm font-semibold text-down hover:bg-down/10">
                  Stop copying
                </button>
              ) : null}
              <button type="button" onClick={onClose} className="h-10 rounded-full border border-line px-4 text-sm font-semibold text-muted hover:bg-raise hover:text-fg">
                Cancel
              </button>
              <button type="button" disabled={busy} onClick={() => void submit()} className="h-10 rounded-full bg-hot px-5 text-sm font-semibold text-bg disabled:opacity-60">
                {busy ? "Saving…" : rule ? "Save" : "Start copying"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function NumField({ label, hint, value, step, onChange }: { label: string; hint?: string; value: number; step: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    if (Number(text) !== value) setText(String(value));
    // Only follow outside changes (mode switch), not every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <label className="block text-xs text-faint">
      {label}
      {hint ? <span className="text-faint/80"> · {hint}</span> : null}
      <input
        inputMode="decimal"
        type="number"
        min={0}
        step={step}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          const n = Number(event.target.value);
          onChange(Number.isFinite(n) && n > 0 ? n : 0);
        }}
        className="mt-1 h-9 w-full rounded-xl border border-line bg-raise px-3 text-sm tabular-nums text-fg outline-none"
      />
    </label>
  );
}

export function ToggleRow({ title, note, on, onChange }: { title: string; note: string; on: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0">
        <span id={id} className="block text-sm font-medium">
          {title}
        </span>
        <span className="block text-xs text-faint">{note}</span>
      </span>
      <Switch on={on} labelledBy={id} onChange={onChange} />
    </div>
  );
}

// ---------------------------------------------------------------- wallet prompts

/**
 * Wallet copies waiting for approval. Shown over the desk wherever you are;
 * Approve asks the wallet to sign, Skip lets it go.
 */
export function CopyPrompts({
  pending,
  rules,
  busyId,
  walletConnected,
  onApprove,
  onSkip,
}: {
  pending: CopyTrade[];
  rules: CopyRule[];
  busyId: string | null;
  walletConnected: boolean;
  onApprove: (trade: CopyTrade) => void;
  onSkip: (trade: CopyTrade) => void;
}) {
  const now = useNow(pending.length > 0);
  const live = pending.filter((trade) => !trade.expiresAt || trade.expiresAt > now).slice(0, 3);
  if (!live.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 px-3 lg:bottom-6 lg:items-end lg:px-6" aria-live="polite">
      {live.map((trade) => {
        const rule = rules.find((item) => item.id === trade.ruleId);
        const who = rule ? sourceText(rule) : "A source";
        const left = trade.expiresAt ? Math.max(0, Math.ceil((trade.expiresAt - now) / 1000)) : 0;
        const busy = busyId === trade.id;
        return (
          <div key={trade.id} role="group" aria-label={`Copy ${trade.side} of ${trade.symbol}`} className="shadow-pop pointer-events-auto w-full max-w-sm rounded-2xl border border-hot/40 bg-panel p-3.5">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-hot/15 text-hot">
                <CopyIcon className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">
                  {who} {trade.side === "buy" ? "bought" : "sold"} {trade.symbol}
                </p>
                <p className="text-xs text-muted">
                  {trade.side === "buy"
                    ? `Copy with ${trade.sol} SOL${trade.usd > 0 ? ` (~${money(trade.usd)})` : ""}`
                    : `Sell ${trade.sourceFraction >= 0.95 ? "all" : `${Math.round(trade.sourceFraction * 100)}%`} of your ${trade.symbol}`}
                  {" · "}
                  <span className="tabular-nums">{left > 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : `${left}s`} left</span>
                </p>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={busy} onClick={() => onSkip(trade)} className="h-9 flex-1 rounded-full border border-line text-sm font-semibold text-muted hover:bg-raise hover:text-fg disabled:opacity-60">
                Skip
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onApprove(trade)}
                className="flex h-9 flex-[2] items-center justify-center gap-1.5 rounded-full bg-hot text-sm font-semibold text-bg disabled:opacity-60"
              >
                <Wallet className="size-4" aria-hidden />
                {busy ? "Check your wallet…" : walletConnected ? `Approve ${trade.side}` : "Connect & approve"}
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

// ---------------------------------------------------------------- the Copy view

const STATUS_TEXT: Record<CopyTrade["status"], string> = {
  filled: "Copied",
  skipped: "Skipped",
  failed: "Failed",
  pending: "Waiting for you",
  sent: "Sent from wallet",
  dismissed: "You skipped",
  expired: "Expired",
};

export function CopyDesk({
  copy,
  signedIn,
  walletConnected,
  onEdit,
  onAddWallet,
  onOpenWallet,
  onOpenTrader,
  onOpenCoin,
  onClose,
}: {
  copy: CopyTrading;
  signedIn: boolean;
  walletConnected: boolean;
  onEdit: (source: CopySource, rule?: CopyRule) => void;
  onAddWallet: () => void;
  onOpenWallet: (address: string) => void;
  onOpenTrader: (id: string) => void;
  onOpenCoin: (tokenId: string) => void;
  onClose: () => void;
}) {
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const now = useFeedClock();
  const followsPlatform = copy.rules.some((rule) => rule.sourceKind === "platform" && rule.enabled);
  const activity = copy.trades.filter((trade) => trade.status !== "pending").slice(0, 60);
  const copied = copy.trades.filter((trade) => trade.status === "filled" || trade.status === "sent");

  async function togglePause(rule: CopyRule) {
    setBusy(rule.id);
    const result = await copy.save({ ...rule, enabled: !rule.enabled });
    setBusy(null);
    if (!result.ok) toast(result.reason);
  }

  async function remove(rule: CopyRule) {
    setBusy(rule.id);
    try {
      await copy.remove(rule.id);
      toast(`Stopped copying ${sourceText(rule)}`, { description: "Open copies keep their stop loss and take profit." });
    } catch {
      toast("Couldn't remove it. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Copy trading</h2>
            <p className="text-sm text-muted">
              Follow a wallet, a MemeTrack trader or a pump.fun / Fomo trader and mirror their buys with your own size, limits and stop loss. Paper copies run on their own; wallet copies wait for your
              approval.
            </p>
          </div>
          <button type="button" className="h-8 shrink-0 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg" onClick={onClose}>
            Done
          </button>
        </div>

        {!signedIn ? (
          <p className="rounded-2xl border border-line bg-panel px-4 py-6 text-sm text-muted">Sign in to copy trade. Copies live on your account so they keep running with MemeTrack closed.</p>
        ) : (
          <>
            <section className="grid gap-2 sm:grid-cols-3" aria-label="Summary">
              <Stat label="Sources" value={`${copy.rules.filter((rule) => rule.enabled).length} on · ${copy.rules.length}/${MAX_RULES}`} />
              <Stat label="Copies, last 3 days" value={String(copied.filter((trade) => trade.side === "buy").length)} />
              <Stat
                label="Paper copy P&L, last 3 days"
                value={(() => {
                  const total = copied.reduce((sum, trade) => sum + (trade.fillPnl ?? 0), 0);
                  return `${total >= 0 ? "+" : "-"}$${Math.abs(total).toFixed(2)}`;
                })()}
              />
            </section>

            {copy.pending.length ? (
              <p className="rounded-2xl border border-hot/40 bg-hot/10 px-4 py-3 text-sm">
                {copy.pending.length} wallet {copy.pending.length === 1 ? "copy is" : "copies are"} waiting for your approval (bottom of the screen).
              </p>
            ) : null}

            <section className="rounded-2xl border border-line bg-panel" aria-labelledby="copy-sources">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <h3 id="copy-sources" className="text-sm font-semibold">
                  Who you copy
                </h3>
                <form
                  className="flex min-w-0 flex-1 justify-end gap-2 sm:flex-none"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const address = walletFromText(paste);
                    if (!address) {
                      toast("Paste a Solana wallet address, or a pump.fun or Solscan link that has it");
                      return;
                    }
                    setPaste("");
                    onEdit({ kind: "wallet", id: address, label: "" });
                  }}
                >
                  <label className="sr-only" htmlFor="copy-paste">
                    Wallet address to copy
                  </label>
                  <input
                    id="copy-paste"
                    value={paste}
                    onChange={(event) => setPaste(event.target.value)}
                    placeholder="Paste a wallet to copy"
                    className="h-9 w-full min-w-0 rounded-full border border-line bg-raise px-3.5 text-sm outline-none placeholder:text-faint sm:w-64"
                  />
                  <button type="submit" className="h-9 shrink-0 rounded-full bg-hot px-4 text-sm font-semibold text-bg">
                    Copy
                  </button>
                </form>
              </div>
              {copy.rules.length === 0 ? (
                <div className="border-t border-line px-4 py-5 text-sm text-muted">
                  Nobody yet. Paste a wallet above, press <span className="font-semibold text-fg">Copy trade</span> on a wallet in the{" "}
                  <button type="button" onClick={onAddWallet} className="font-semibold text-fg underline underline-offset-2">
                    wallet tracker
                  </button>
                  , or on a trader's profile from the Traders board.
                </div>
              ) : (
                <ul>
                  {copy.rules.map((rule) => (
                    <li key={rule.id} className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3">
                      <button
                        type="button"
                        onClick={() => (rule.sourceKind === "wallet" ? onOpenWallet(rule.sourceId) : onOpenTrader(rule.sourceId))}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold">{sourceText(rule)}</span>
                          <span className={cn("rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold", rule.mode === "wallet" ? "bg-up/15 text-up" : "bg-chip text-muted")}>
                            {rule.mode === "wallet" ? "Wallet" : "Paper"}
                          </span>
                          {rule.enabled && rule.sourceKind === "platform" ? <FeedChip feed={copy.feed} now={now} /> : null}
                          {!rule.enabled ? <span className="rounded-full bg-chip px-2 py-0.5 text-[0.6875rem] font-semibold text-faint">Paused</span> : null}
                        </span>
                        <span className="block truncate text-xs text-faint">
                          {rule.sourceKind === "wallet" ? shortAddr(rule.sourceId) : sourceKindText(rule)} · {sizeText(rule)}
                          {rule.stopLossPct > 0 ? ` · SL -${rule.stopLossPct}%` : ""}
                          {rule.takeProfitPct > 0 ? ` · TP +${rule.takeProfitPct}%` : ""}
                          {rule.dailyCap > 0 ? ` · ${rule.mode === "wallet" ? `${rule.dailyCap} SOL` : money(rule.dailyCap)}/day` : ""}
                        </span>
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busy === rule.id}
                          aria-label={rule.enabled ? `Pause copying ${sourceText(rule)}` : `Resume copying ${sourceText(rule)}`}
                          onClick={() => void togglePause(rule)}
                          className="tap grid size-8 place-items-center rounded-full text-muted hover:bg-raise hover:text-fg"
                        >
                          {rule.enabled ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onEdit({ kind: rule.sourceKind, id: rule.sourceId, label: rule.label }, rule)}
                          className="h-8 rounded-full border border-line px-3 text-xs font-semibold text-muted hover:bg-raise hover:text-fg"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy === rule.id}
                          aria-label={`Stop copying ${sourceText(rule)}`}
                          onClick={() => void remove(rule)}
                          className="tap grid size-8 place-items-center rounded-full text-muted hover:bg-down/10 hover:text-down"
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-line bg-panel px-4 py-3.5" aria-labelledby="copy-feed">
              <div className="flex items-center justify-between gap-3">
                <h3 id="copy-feed" className="text-sm font-semibold">
                  pump.fun and Fomo traders
                </h3>
                {copy.feed.status === "off" || followsPlatform ? (
                  <FeedChip feed={copy.feed} now={now} />
                ) : (
                  <span className="rounded-full bg-chip px-2 py-0.5 text-[0.6875rem] font-semibold text-muted">Ready</span>
                )}
              </div>
              <p className="mt-1 text-sm text-muted" role="status">
                {copy.feed.status === "off" || followsPlatform
                  ? feedText(copy.feed, now).detail
                  : "You can copy them. Open one from the pump.fun or Fomo tab of the Traders board and press Start copying."}
              </p>
              {copy.feed.status === "off" ? (
                <>
                  <p className="mt-2 text-sm text-muted">Copying by wallet works now: paste the Solana wallet they trade with, and MemeTrack follows it on the chain.</p>
                  <CopyByWallet id="copy-feed-wallet" label="" onCopy={(source) => onEdit(source)} />
                </>
              ) : null}
            </section>

            <section className="rounded-2xl border border-line bg-panel" aria-labelledby="copy-activity">
              <h3 id="copy-activity" className="px-4 py-3 text-sm font-semibold">
                Activity
              </h3>
              {activity.length === 0 ? (
                <p className="border-t border-line px-4 py-5 text-sm text-muted">
                  {copy.rules.length ? "Nothing yet. Copies and skipped trades (with the reason) show here as they happen." : "Copies show here once you follow someone."}
                </p>
              ) : (
                <ul>
                  {activity.map((trade) => {
                    const rule = copy.rules.find((item) => item.id === trade.ruleId);
                    const good = trade.status === "filled" || trade.status === "sent";
                    return (
                      <li key={trade.id} className="flex items-center gap-3 border-t border-line/60 px-4 py-2.5">
                        <span className={cn("w-10 shrink-0 rounded-full py-0.5 text-center text-[0.6875rem] font-bold uppercase", trade.side === "buy" ? "bg-up/15 text-up" : "bg-down/15 text-down")}>
                          {trade.side}
                        </span>
                        <button type="button" onClick={() => onOpenCoin(trade.tokenId)} className="min-w-0 flex-1 text-left">
                          <span className="block truncate text-sm font-semibold">
                            {trade.symbol} <span className="font-normal text-faint">· {rule ? sourceText(rule) : "removed source"}</span>
                          </span>
                          <span className={cn("block truncate text-xs", good ? "text-muted" : "text-faint")}>
                            {STATUS_TEXT[trade.status]}
                            {trade.reason ? `: ${trade.reason}` : ""}
                            {good && trade.mode === "paper" && trade.usd > 0 ? ` · ${money(trade.usd)}` : ""}
                            {good && trade.mode === "wallet" && trade.sol > 0 ? ` · ${trade.sol} SOL` : ""}
                          </span>
                        </button>
                        <span className="w-16 shrink-0 text-right text-xs tabular-nums text-faint">
                          {trade.fillPnl != null && trade.side === "sell" ? (
                            <span className={trade.fillPnl >= 0 ? "text-up" : "text-down"}>
                              {trade.fillPnl >= 0 ? "+" : "-"}${Math.abs(trade.fillPnl).toFixed(2)}
                            </span>
                          ) : trade.signature ? (
                            <a href={`https://solscan.io/tx/${trade.signature}`} target="_blank" rel="noreferrer" className="hover:text-fg">
                              Solscan
                            </a>
                          ) : (
                            ago(trade.createdAt)
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <p className="text-xs text-faint">
              How it works: MemeTrack reads wallets about every 15 seconds and pump.fun / Fomo traders about every 30 seconds while your desk is open, and every run of the scheduler otherwise. A copy fills after their trade,
              usually at a slightly different price. Wallet copies never move funds without your wallet's approval, and no keys are stored.
              {walletConnected ? "" : " Connect a wallet to approve wallet copies."}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <p className="eyebrow text-faint">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function ago(time: number) {
  const s = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
