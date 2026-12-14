import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Bell, BellOff, BellRing, Download, Star, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useModal } from "@/lib/a11y";
import type { Token } from "@/lib/market";
import { Segmented, Switch } from "@/components/controls";
import { InstallSheet } from "@/components/install-app";
import { getAlertSetup } from "@/lib/alerts/api";
import { needsHomeScreen } from "@/lib/alerts/client";
import { deviceKind, promptInstall, useInstallState, type DeviceKind } from "@/lib/pwa";
import {
  compactUsd,
  defaultWatchRule,
  describeWatchRule,
  MOVE_PCTS,
  ruleActive,
  VOL_MINS,
  VOL_MULTS,
  volumeRatio,
  type WatchAlertRule,
  type WatchMoveWindow,
  type WatchVolWindow,
} from "@/lib/watch-alerts-core";

type Sort = "added" | "move" | "volume";
const SORT_KEY = "mt-watch-sort";

const pctText = (n: number) => `${n >= 0 ? "+" : ""}${Math.abs(n) >= 100 ? n.toFixed(0) : n.toFixed(1)}%`;

/** Volume now vs the coin's 24 h pace (1 h window), or null when unknown. */
function heat(token: Token) {
  if (!token.volumes) return null;
  return volumeRatio({ volume: { m5: token.volumes.m5, h1: token.volumes.h1, h24: token.volumes.h24 } }, "h1");
}

/**
 * Desk panel "Watchlist": every starred coin (trending or not) with price
 * moves, volume and a bell for that coin's own alert rule.
 */
export function WatchlistPanel({
  tokens,
  loading,
  rules,
  signedIn,
  mark,
  onPick,
  onUnstar,
  onBell,
}: {
  tokens: Token[];
  loading: boolean;
  rules: Record<string, WatchAlertRule>;
  signedIn: boolean;
  mark: (token: Token) => ReactNode;
  onPick: (token: Token) => void;
  onUnstar: (token: Token) => void;
  onBell: (token: Token) => void;
}) {
  const [sort, setSort] = useState<Sort>("added");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SORT_KEY);
      if (saved === "move" || saved === "volume" || saved === "added") setSort(saved);
    } catch {
      // Storage blocked: default sort.
    }
  }, []);
  const pick = (next: Sort) => {
    setSort(next);
    try {
      localStorage.setItem(SORT_KEY, next);
    } catch {
      // ignore
    }
  };

  const rows = useMemo(() => {
    const list = [...tokens];
    if (sort === "move") list.sort((a, b) => Math.abs(b.change.h1) - Math.abs(a.change.h1));
    if (sort === "volume") list.sort((a, b) => (heat(b)?.ratio ?? 0) - (heat(a)?.ratio ?? 0));
    return list;
  }, [tokens, sort]);
  const alertCount = tokens.filter((token) => ruleActive(rules[token.id])).length;

  return (
    <>
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <h2 className="text-sm font-semibold tracking-tight">
          Watchlist
          {tokens.length ? <span className="ml-1.5 text-xs font-normal text-faint tabular-nums">{tokens.length}</span> : null}
        </h2>
        {tokens.length > 1 ? (
          <div role="radiogroup" aria-label="Sort watchlist" className="flex rounded-full border border-line p-0.5 text-[0.6875rem]">
            {(["added", "move", "volume"] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={sort === id}
                onClick={() => pick(id)}
                className={cn("rounded-full px-2 py-0.5 font-medium text-faint hover:text-fg", sort === id && "bg-chip text-fg")}
              >
                {id === "added" ? "Added" : id === "move" ? "1h move" : "Volume"}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {tokens.length === 0 ? (
        <div className="mx-3 mb-3 rounded-xl border border-dashed border-line px-3 py-4 text-center">
          {loading ? (
            <p className="text-xs text-faint">Loading your starred coins…</p>
          ) : (
            <>
              <p className="text-sm font-medium">Star coins to watch them here</p>
              <p className="mt-1 text-xs text-faint">Tap the star on any coin. Each one can get its own price move and volume spike alerts.</p>
            </>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="watchlist-rows">
          {rows.map((token) => {
            const rule = rules[token.id];
            const spike = heat(token);
            const hot = spike && spike.ratio >= 3 && spike.vol >= 5_000;
            return (
              <div key={token.id} className="group flex items-center gap-1.5 border-t border-line/60 px-3 py-2 hover:bg-raise">
                <button type="button" onClick={() => onPick(token)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                  {mark(token)}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{token.symbol}</span>
                    <span className="flex min-w-0 items-center gap-1.5 text-[0.6875rem] text-faint tabular-nums">
                      {hot ? (
                        <span className="shrink-0 rounded-full bg-hot/15 px-1.5 text-[0.625rem] font-semibold text-hot" title="1h volume vs its 24h pace">
                          {spike.ratio >= 10 ? Math.round(spike.ratio) : spike.ratio.toFixed(1)}x vol
                        </span>
                      ) : null}
                      <span className="truncate">
                        MC {compactUsd(token.marketCap)} · Vol {compactUsd(token.volume)}
                      </span>
                    </span>
                  </span>
                  <span className="text-right tabular-nums">
                    <span className={cn("block text-xs font-medium", token.change.h1 >= 0 ? "text-up" : "text-down")}>{pctText(token.change.h1)}</span>
                    <span className={cn("block text-[0.6875rem]", token.change.h24 >= 0 ? "text-up/80" : "text-down/80")}>{pctText(token.change.h24)} 24h</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onBell(token)}
                  aria-label={`Alerts for ${token.symbol}${rule ? `: ${describeWatchRule(rule)}` : ""}`}
                  title={rule ? describeWatchRule(rule) : signedIn ? "Set alerts for this coin" : "Sign in to set alerts"}
                  className={cn(
                    "tap -mr-1 grid size-8 shrink-0 place-items-center rounded-full text-faint hover:bg-chip hover:text-fg",
                    ruleActive(rule) && "text-hot",
                  )}
                >
                  {rule?.muted ? <BellOff className="size-4" aria-hidden /> : ruleActive(rule) ? <BellRing className="size-4" aria-hidden /> : <Bell className="size-4" aria-hidden />}
                </button>
                <button
                  type="button"
                  onClick={() => onUnstar(token)}
                  aria-label={`Unstar ${token.symbol}`}
                  className="tap -mr-1 grid size-8 shrink-0 place-items-center rounded-full text-hot hover:bg-chip"
                >
                  <Star className="size-3.5" fill="currentColor" aria-hidden />
                </button>
              </div>
            );
          })}
          {alertCount ? (
            <p className="border-t border-line/60 px-3 py-2 text-[0.6875rem] text-faint">
              {alertCount} coin{alertCount === 1 ? " has" : "s have"} its own alert. The rest use Settings › Alerts.
            </p>
          ) : null}
        </div>
      )}
    </>
  );
}

const MOVE_WINDOWS: { id: WatchMoveWindow; label: string }[] = [
  { id: "m5", label: "5m" },
  { id: "h1", label: "1h" },
  { id: "h6", label: "6h" },
  { id: "h24", label: "24h" },
];
const VOL_WINDOWS: { id: WatchVolWindow; label: string }[] = [
  { id: "m5", label: "Last 5 min" },
  { id: "h1", label: "Last hour" },
];

type Delivery = "loading" | "on" | "off" | "unknown";

/**
 * Alert rule editor for one coin, as a bottom sheet on phones and a dialog on
 * wider screens. Saving stars the coin. On an iPhone that hasn't installed the
 * app it offers Add to Home Screen, since iOS only delivers push to the app.
 */
export function WatchAlertSheet({
  token,
  rule,
  signedIn,
  starred,
  onSave,
  onRemove,
  onClose,
  onOpenAlerts,
  onSignIn,
}: {
  token: Pick<Token, "id" | "symbol" | "price" | "marketCap" | "change">;
  rule: WatchAlertRule | null;
  signedIn: boolean;
  starred: boolean;
  onSave: (rule: WatchAlertRule) => Promise<void>;
  onRemove: () => Promise<void>;
  onClose: () => void;
  onOpenAlerts: () => void;
  onSignIn: () => void;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, true, onClose);
  const [draft, setDraft] = useState<WatchAlertRule>(() => rule ?? defaultWatchRule(token.id, token.symbol));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [delivery, setDelivery] = useState<Delivery>(signedIn ? "loading" : "unknown");
  const [homeScreen, setHomeScreen] = useState(false);
  const [kind, setKind] = useState<DeviceKind>("other");
  const [installSheet, setInstallSheet] = useState(false);
  const { canPrompt } = useInstallState();

  useEffect(() => {
    setHomeScreen(needsHomeScreen());
    setKind(deviceKind());
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    let stop = false;
    getAlertSetup()
      .then((setup) => !stop && setDelivery(setup.prefs.pushOn || setup.prefs.tgOn ? "on" : "off"))
      .catch(() => !stop && setDelivery("unknown"));
    return () => {
      stop = true;
    };
  }, [signedIn]);

  const set = (patch: Partial<WatchAlertRule>) => setDraft((current) => ({ ...current, ...patch, symbol: token.symbol }));

  async function save() {
    setBusy(true);
    setError("");
    try {
      await onSave({ ...draft, symbol: token.symbol });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    setError("");
    try {
      await onRemove();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const live = token.change[draft.moveWindow] ?? 0;

  return (
    <>
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-bg/70 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="watch-alert-sheet"
        className="shadow-pop pb-safe max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-line bg-panel p-5 outline-none sm:max-w-md sm:rounded-2xl sm:pb-5"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" aria-hidden />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="font-display text-2xl font-bold tracking-[-0.03em]">
              {token.symbol} alerts
            </h2>
            <p className="mt-0.5 text-xs text-muted">Push and Telegram, checked every minute, even with MemeTrack closed.</p>
          </div>
          <button
            data-autofocus
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="grid size-9 shrink-0 place-items-center rounded-full text-faint hover:bg-raise hover:text-fg"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {!signedIn ? (
          <div className="mt-4 rounded-xl border border-line bg-raise px-3.5 py-3">
            <p className="text-sm">Sign in to get alerts on {token.symbol}. Your watchlist and alerts follow you to every device.</p>
            <button type="button" onClick={onSignIn} className="mt-2.5 h-9 rounded-full bg-fg px-4 text-sm font-semibold text-bg">
              Sign in
            </button>
          </div>
        ) : (
          <>
            {delivery === "off" ? (
              <div className="mt-4 flex items-center gap-3 rounded-xl border border-hot/40 bg-hot/10 px-3.5 py-3">
                <p className="min-w-0 flex-1 text-sm">Alerts are off on this account. Turn on push or Telegram so these can reach you.</p>
                <button type="button" onClick={onOpenAlerts} className="h-9 shrink-0 rounded-full bg-fg px-3.5 text-xs font-semibold text-bg">
                  Turn on
                </button>
              </div>
            ) : null}
            {homeScreen ? (
              <div className="mt-3 flex items-center gap-3 rounded-xl border border-line bg-raise px-3.5 py-3" data-testid="watch-install-hint">
                <Download className="size-4 shrink-0 text-hot" aria-hidden />
                <p className="min-w-0 flex-1 text-sm">iPhone only shows alerts from the installed app. Add MemeTrack to your Home Screen first.</p>
                <button
                  type="button"
                  onClick={() => (canPrompt ? void promptInstall() : setInstallSheet(true))}
                  className="h-9 shrink-0 rounded-full border border-line px-3.5 text-xs font-semibold hover:bg-chip"
                >
                  How
                </button>
              </div>
            ) : null}

            <fieldset className="mt-4 rounded-xl border border-line/60 bg-raise px-3.5 py-3" disabled={draft.muted}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <legend className="text-sm font-semibold">Price move</legend>
                  <p className="text-xs text-muted">
                    Up or down this much. Now {pctText(live)} in {MOVE_WINDOWS.find((w) => w.id === draft.moveWindow)?.label}.
                  </p>
                </div>
                <Switch label="Price move alert" on={draft.moveOn} onChange={(on) => set({ moveOn: on })} disabled={draft.muted} />
              </div>
              {draft.moveOn ? (
                <div className="mt-2.5 space-y-2">
                  <Segmented
                    label="Move size"
                    columns={3}
                    options={MOVE_PCTS.map((n) => ({ id: n as number, label: `${n}%` }))}
                    value={(MOVE_PCTS as readonly number[]).includes(draft.movePct) ? draft.movePct : 15}
                    onChange={(n) => set({ movePct: n })}
                  />
                  <Segmented label="Move window" options={MOVE_WINDOWS} value={draft.moveWindow} onChange={(id) => set({ moveWindow: id })} />
                </div>
              ) : null}
            </fieldset>

            <fieldset className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3" disabled={draft.muted}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <legend className="text-sm font-semibold">Volume spike</legend>
                  <p className="text-xs text-muted">Trading this many times faster than its own 24h pace.</p>
                </div>
                <Switch label="Volume spike alert" on={draft.volOn} onChange={(on) => set({ volOn: on })} disabled={draft.muted} />
              </div>
              {draft.volOn ? (
                <div className="mt-2.5 space-y-2">
                  <Segmented
                    label="Spike size"
                    options={VOL_MULTS.map((n) => ({ id: n as number, label: `${n}x` }))}
                    value={(VOL_MULTS as readonly number[]).includes(draft.volMult) ? draft.volMult : 3}
                    onChange={(n) => set({ volMult: n })}
                  />
                  <Segmented label="Spike window" options={VOL_WINDOWS} value={draft.volWindow} onChange={(id) => set({ volWindow: id })} />
                  <div>
                    <p className="mb-1 text-[0.6875rem] text-faint">At least this much traded in the window</p>
                    <Segmented
                      label="Minimum volume"
                      options={VOL_MINS.map((n) => ({ id: n as number, label: compactUsd(n) }))}
                      value={(VOL_MINS as readonly number[]).includes(draft.volMin) ? draft.volMin : 5_000}
                      onChange={(n) => set({ volMin: n })}
                    />
                  </div>
                </div>
              ) : null}
            </fieldset>

            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold">Mute {token.symbol}</p>
                <p className="text-xs text-muted">No move or volume alerts for this coin. Price targets and rug warnings still come.</p>
              </div>
              <Switch label={`Mute ${token.symbol}`} on={draft.muted} onChange={(on) => set({ muted: on })} />
            </div>

            <p className="mt-3 text-xs text-faint">
              For an exact price or market cap, use the bell on the chart. {starred ? "" : "Saving also stars this coin."}
            </p>
            {error ? (
              <p role="alert" className="mt-2 text-sm text-down">
                {error}
              </p>
            ) : null}
            <div className="mt-4 flex gap-2">
              {rule ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void reset()}
                  className="h-11 rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg disabled:opacity-60"
                >
                  Use default
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy}
                onClick={() => void save()}
                className="h-11 flex-1 rounded-full bg-hot px-4 text-sm font-semibold text-bg disabled:opacity-60"
              >
                {busy ? "Saving…" : "Save alerts"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
    {installSheet ? <InstallSheet kind={kind} onClose={() => setInstallSheet(false)} /> : null}
    </>
  );
}
