import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/controls";
import { cn, money, price } from "@/lib/utils";
import { MOVE_WINDOWS, type AlertPrefs, type AlertSetup } from "@/lib/alerts/shared";
import { getWatchAlerts, removeWatchAlert } from "@/lib/watch-alerts";
import { describeWatchRule, type WatchAlertRule } from "@/lib/watch-alerts-core";
import { checkTelegramLink, getAlertSetup, removeAlertTarget, saveAlertPrefs, sendTestAlert, startTelegramLink, unlinkTelegram } from "@/lib/alerts/api";
import { LAUNCH_ALERT_CAPS, LAUNCH_ALERT_FRESH_MIN, LIQ_STEPS, SCORE_STEPS, liqLabel } from "@/lib/launches-core";
import { NARRATIVES } from "@/lib/narratives-core";
import { hourLabel, localHourForUtc, utcHourForLocal } from "@/lib/digest-core";
import { NARRATIVE_HEAT_STEPS, NARRATIVE_WINDOWS } from "@/lib/narrative-alerts-core";
import { currentPushEndpoint, disablePush, enablePush, needsHomeScreen, pushSupported } from "@/lib/alerts/client";

const MOVE_PCTS = [10, 15, 25, 50];
const GRAD_PCTS = [80, 90, 95];
/** Vercel calls /api/alerts/run every 15 minutes, up to 15 minutes late. Older than this reads as stopped. */
const STALE_MS = 35 * 60_000;

function agoText(iso: string | null, now = Date.now()) {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  const secs = Math.max(0, Math.round((now - at) / 1000));
  if (secs < 90) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 90) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/** Settings card for server-sent alerts: web push on this device, Telegram, and the rules. */
export function AlertsCard() {
  const [setup, setSetup] = useState<AlertSetup | null>(null);
  const [failed, setFailed] = useState(false);
  const [deviceOn, setDeviceOn] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [tgPending, setTgPending] = useState(false);

  async function refresh() {
    try {
      const next = await getAlertSetup();
      setSetup(next);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }

  useEffect(() => {
    void refresh();
    currentPushEndpoint()
      .then((endpoint) => setDeviceOn(Boolean(endpoint) && typeof Notification !== "undefined" && Notification.permission === "granted"))
      .catch(() => undefined);
  }, []);

  async function save(patch: Partial<AlertPrefs>) {
    if (!setup) return;
    setSetup({ ...setup, prefs: { ...setup.prefs, ...patch } });
    try {
      const prefs = await saveAlertPrefs({ data: patch });
      setSetup((current) => (current ? { ...current, prefs } : current));
    } catch {
      toast("Couldn't save alert settings");
      void refresh();
    }
  }

  async function toggleDevice() {
    if (!setup) return;
    setBusy("push");
    try {
      if (deviceOn) {
        await disablePush();
        setDeviceOn(false);
        toast("Push alerts off on this device");
      } else {
        const result = await enablePush(setup.vapidKey);
        if (result === "ok") {
          setDeviceOn(true);
          toast("Push alerts on for this device");
        } else if (result === "denied") {
          toast("Notifications are blocked. Allow them for memetrack.lol in your browser settings.");
        } else if (result === "unsupported") {
          toast(needsHomeScreen() ? "On iPhone, add MemeTrack to your Home Screen first, then turn this on there." : "This browser can't receive push alerts.");
        } else {
          toast("Couldn't turn on push alerts. Try again.");
        }
      }
    } finally {
      setBusy(null);
      void refresh();
    }
  }

  async function linkTelegram() {
    setBusy("tg");
    // Open the tab first so popup blockers allow it, then point it at the bot.
    const tab = window.open("about:blank", "_blank");
    try {
      const res = await startTelegramLink();
      if (!res.ok) {
        tab?.close();
        toast("Telegram isn't set up yet");
        return;
      }
      if (tab) tab.location.href = res.url;
      else window.location.href = res.url;
      setTgPending(true);
    } finally {
      setBusy(null);
    }
  }

  async function confirmTelegram() {
    setBusy("tg");
    try {
      const res = await checkTelegramLink();
      if (res.linked) {
        setTgPending(false);
        toast("Telegram linked");
      } else {
        toast("Not linked yet. Press Start in the Telegram chat, then try again.");
      }
    } finally {
      setBusy(null);
      void refresh();
    }
  }

  async function test() {
    setBusy("test");
    try {
      const res = await sendTestAlert();
      toast(res.sent > 0 ? "Test alert sent" : "Nothing to send to. Turn on push or link Telegram first.");
    } catch {
      toast("Couldn't send a test alert");
    } finally {
      setBusy(null);
    }
  }

  if (failed) {
    return (
      <section className="rounded-2xl border border-line bg-panel p-5">
        <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Phone and Telegram alerts</h2>
        <p className="mt-1 text-sm text-muted">Couldn't load alert settings. Sign in, then reopen Settings.</p>
      </section>
    );
  }
  if (!setup) {
    return (
      <section className="rounded-2xl border border-line bg-panel p-5">
        <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Phone and Telegram alerts</h2>
        <p className="mt-1 text-sm text-muted">Loading…</p>
      </section>
    );
  }

  const { prefs } = setup;
  const anyChannel = (deviceOn && prefs.pushOn) || prefs.tgOn;
  const lastRunText = agoText(setup.lastRun);
  const stale = !setup.lastRun || Date.now() - Date.parse(setup.lastRun) > STALE_MS;
  const pushNote = !setup.pushReady
    ? "Push isn't set up on the server yet."
    : !pushSupported()
      ? needsHomeScreen()
        ? "On iPhone, add MemeTrack to your Home Screen, then turn this on from there."
        : "This browser can't receive push alerts."
      : setup.devices > 1
        ? `On for ${setup.devices} devices.`
        : "Arrives on this device even when MemeTrack is closed.";

  return (
    <section className="rounded-2xl border border-line bg-panel p-5">
      <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Phone and Telegram alerts</h2>
      <p className="mt-1 text-sm text-muted">Sent from our server, so they reach you when the app is closed. Saved to your account.</p>

      <Row title="Push on this device" note={pushNote}>
        <Toggle label="Push on this device" on={deviceOn} disabled={!setup.pushReady || busy === "push"} onClick={() => void toggleDevice()} />
      </Row>

      <Row
        title="Telegram"
        note={
          !setup.telegramReady
            ? "Telegram isn't set up on the server yet."
            : prefs.tgLinked
              ? "Linked. Alerts arrive in your chat with the MemeTrack bot. It also answers /price, /trending, /portfolio and paper /buy and /sell. Send /stop to pause alerts."
              : tgPending
                ? "Press Start in the Telegram chat that just opened, then tap Done."
                : "Get the same alerts in a Telegram chat, plus prices and paper trades from the bot."
        }
      >
        {!setup.telegramReady ? null : prefs.tgLinked ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" onClick={() => void unlinkTelegram().then(refresh)} className="h-8 rounded-full px-2.5 text-xs font-medium text-faint hover:text-fg">
              Unlink
            </button>
            <Toggle label="Telegram alerts" on={prefs.tgOn} onClick={() => void save({ tgOn: !prefs.tgOn })} />
          </div>
        ) : tgPending ? (
          <button type="button" disabled={busy === "tg"} onClick={() => void confirmTelegram()} className="h-8 shrink-0 rounded-full bg-fg px-3.5 text-xs font-semibold text-bg disabled:opacity-60">
            Done
          </button>
        ) : (
          <button type="button" disabled={busy === "tg"} onClick={() => void linkTelegram()} className="h-8 shrink-0 rounded-full border border-line px-3.5 text-xs font-semibold text-muted hover:text-fg disabled:opacity-60">
            Link Telegram
          </button>
        )}
      </Row>

      <div className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Starred coin moves</p>
            <p className="text-xs text-faint">
              When a starred coin moves this much. {prefs.watchCount ? `${prefs.watchCount} starred.` : "Star a coin to watch it."}
            </p>
          </div>
          <Toggle label="Starred coin moves" on={prefs.moveOn} onClick={() => void save({ moveOn: !prefs.moveOn })} />
        </div>
        {prefs.moveOn ? (
          <>
            <Chips label="Move size" options={MOVE_PCTS.map((value) => ({ id: value, label: `±${value}%` }))} value={prefs.movePct} onPick={(movePct) => void save({ movePct })} />
            <Chips label="Time window" options={MOVE_WINDOWS.map((item) => ({ id: item.id, label: `in ${item.label}` }))} value={prefs.moveWindow} onPick={(moveWindow) => void save({ moveWindow })} />
          </>
        ) : null}
        <CoinRules />
      </div>

      <div className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">About to graduate</p>
            <p className="text-xs text-faint">When a pump.fun coin's bonding curve is nearly full. Estimated from market cap.</p>
          </div>
          <Toggle label="About to graduate" on={prefs.gradOn} onClick={() => void save({ gradOn: !prefs.gradOn })} />
        </div>
        {prefs.gradOn ? (
          <>
            <Chips label="Bonding curve progress" options={GRAD_PCTS.map((value) => ({ id: value, label: `${value}% full` }))} value={prefs.gradPct} onPick={(gradPct) => void save({ gradPct })} />
            <Chips
              label="Which coins"
              options={[
                { id: "watch" as const, label: "Starred coins" },
                { id: "all" as const, label: "All trending bonding coins" },
              ]}
              value={prefs.gradScope}
              onPick={(gradScope) => void save({ gradScope })}
            />
          </>
        ) : null}
      </div>

      <div className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">New launches</p>
            <p className="text-xs text-faint">
              Brand-new Solana coins from the Launches feed, under {LAUNCH_ALERT_FRESH_MIN} minutes old, that pass your rule.
            </p>
          </div>
          <Toggle label="New launches" on={prefs.launchOn} onClick={() => void save({ launchOn: !prefs.launchOn })} />
        </div>
        {prefs.launchOn ? (
          <>
            <Chips
              label="Minimum safety score"
              options={SCORE_STEPS.map((value) => ({ id: value as number, label: value === 0 ? "Any safety" : `Safety ${value}+` }))}
              value={prefs.launchMinScore}
              onPick={(launchMinScore) => void save({ launchMinScore })}
            />
            <Chips
              label="Minimum liquidity"
              options={LIQ_STEPS.map((value) => ({ id: value as number, label: value === 0 ? "Any liquidity" : `${liqLabel(value)}+ liq` }))}
              value={prefs.launchMinLiq}
              onPick={(launchMinLiq) => void save({ launchMinLiq })}
            />
            <Chips
              label="Where"
              options={[
                { id: "all" as const, label: "Every dex" },
                { id: "pump" as const, label: "pump.fun only" },
                { id: "dex" as const, label: "Not pump.fun" },
              ]}
              value={prefs.launchVenue}
              onPick={(launchVenue) => void save({ launchVenue })}
            />
            <Chips
              label="Most per hour"
              options={LAUNCH_ALERT_CAPS.map((value) => ({ id: value as number, label: `${value} an hour max` }))}
              value={prefs.launchCap}
              onPick={(launchCap) => void save({ launchCap })}
            />
            {prefs.launchMinScore > 0 ? (
              <p className="mt-2 text-xs text-faint">A coin is sent once RugCheck has a report on it, which can take a few minutes.</p>
            ) : null}
          </>
        ) : null}
      </div>

      <div data-find="Narrative heat" className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Narratives heating up</p>
            <p className="text-xs text-faint">
              When a theme like Dogs, AI or Politics climbs past this heat on the Narratives panel (50 is flat). One alert per theme every{" "}
              {prefs.narrWindow === "h1" ? "6 hours" : "day"} at most.
            </p>
          </div>
          <Toggle label="Narratives heating up" on={prefs.narrOn} onClick={() => void save({ narrOn: !prefs.narrOn })} />
        </div>
        {prefs.narrOn ? (
          <>
            <Chips
              label="Heat"
              options={NARRATIVE_HEAT_STEPS.map((value) => ({ id: value as number, label: value >= 70 ? `Heat ${value}+ (hot)` : `Heat ${value}+` }))}
              value={prefs.narrHeat}
              onPick={(narrHeat) => void save({ narrHeat })}
            />
            <Chips label="Heat window" options={NARRATIVE_WINDOWS} value={prefs.narrWindow} onPick={(narrWindow) => void save({ narrWindow })} />
            <div role="group" aria-label="Which themes" className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={prefs.narrThemes.length === 0}
                onClick={() => void save({ narrThemes: [] })}
                className={cn(
                  "h-9 shrink-0 rounded-full px-3 text-xs font-semibold",
                  prefs.narrThemes.length === 0 ? "bg-fg text-bg" : "border border-line bg-panel text-muted hover:text-fg",
                )}
              >
                Every theme
              </button>
              {NARRATIVES.map((theme) => {
                const on = prefs.narrThemes.includes(theme.id);
                return (
                  <button
                    key={theme.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => void save({ narrThemes: on ? prefs.narrThemes.filter((id) => id !== theme.id) : [...prefs.narrThemes, theme.id] })}
                    className={cn("h-9 shrink-0 rounded-full px-3 text-xs font-semibold", on ? "bg-hot text-bg" : "border border-line bg-panel text-muted hover:text-fg")}
                  >
                    <span aria-hidden>{theme.emoji}</span> {theme.label}
                  </button>
                );
              })}
            </div>
          </>
        ) : null}
      </div>

      <div className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Rug warnings</p>
            <p className="text-xs text-faint">
              When the dev of a coin you starred or hold sells or moves coins, its liquidity is drained, or its bundle wallets dump.
            </p>
          </div>
          <Toggle label="Rug warnings" on={prefs.rugOn} onClick={() => void save({ rugOn: !prefs.rugOn })} />
        </div>
      </div>

      <div className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Daily digest</p>
            <p className="text-xs text-faint">
              One note a day: your biggest watchlist moves, rug flags on coins you follow, your paper book and when the season ends. Off until you turn it on.
            </p>
          </div>
          <Toggle label="Daily digest" on={prefs.digestOn} onClick={() => void save({ digestOn: !prefs.digestOn })} />
        </div>
        {prefs.digestOn ? (
          <>
            <p className="mt-2 text-xs text-faint">Send it around (your local time)</p>
            <Chips
              label="Digest time"
              options={DIGEST_LOCAL_HOURS.map((hour) => ({ id: hour, label: hourLabel(hour) }))}
              value={localHourForUtc(prefs.digestHour, new Date().getTimezoneOffset())}
              onPick={(hour) => void save({ digestHour: utcHourForLocal(hour, new Date().getTimezoneOffset()) })}
            />
          </>
        ) : null}
      </div>

      <div className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">MemeTrack news</p>
            <p className="text-xs text-faint">Rare notes from the team about big new features. At most one a day.</p>
          </div>
          <Toggle label="MemeTrack news" on={prefs.newsOn} onClick={() => void save({ newsOn: !prefs.newsOn })} />
        </div>
      </div>

      <div className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
        <p className="text-sm font-semibold">Followed wallet buys</p>
        <p className="text-xs text-faint">Follow a wallet in the Wallets view and keep "Alert me when it buys" on. Sent here when it buys.</p>
      </div>

      {setup.targets.length > 0 ? (
        <div className="mt-3 overflow-hidden rounded-xl border border-line/60 bg-raise">
          <p className="px-3.5 pt-3 text-sm font-semibold">Armed targets</p>
          <p className="px-3.5 text-xs text-faint">Armed with the Price or MC box under the gear on a coin's trade ticket.</p>
          <div className="mt-2">
            {setup.targets.map((target) => (
              <div key={target.id} className="flex items-center gap-2 border-t border-line/60 px-3.5 py-2 text-sm">
                <span className="font-medium">{target.symbol}</span>
                <span className="text-muted">
                  {target.above ? "above" : "below"} {target.metric === "mcap" ? `${money(target.target)} MC` : price(target.target)}
                </span>
                {target.firedAt ? <span className="text-xs text-faint">sent</span> : null}
                <button
                  type="button"
                  aria-label={`Remove ${target.symbol} alert`}
                  onClick={() => void removeAlertTarget({ data: { id: target.id } }).then(refresh)}
                  className="tap ml-auto grid size-8 place-items-center rounded-full text-base leading-none text-faint hover:bg-panel hover:text-fg"
                >
                  <span aria-hidden>×</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex items-center justify-between gap-3">
        <p className={cn("text-xs", stale && anyChannel ? "text-down" : "text-faint")}>
          {!anyChannel
            ? "Turn on push or Telegram to get these."
            : !lastRunText
              ? "The alert checker hasn't run yet. Alerts start once it does."
              : stale
                ? `The alert checker last ran ${lastRunText}. Alerts are paused until it runs again.`
                : `Checked every minute or two. Last check ${lastRunText}.`}
        </p>
        <button
          type="button"
          disabled={!anyChannel || busy === "test"}
          onClick={() => void test()}
          className="h-8 shrink-0 rounded-full border border-line px-3.5 text-xs font-semibold text-muted hover:text-fg disabled:opacity-50"
        >
          Send test
        </button>
      </div>
    </section>
  );
}

function Row({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-faint">{note}</p>
      </div>
      {children}
    </div>
  );
}

/** Local hours offered for the daily digest. */
const DIGEST_LOCAL_HOURS = [7, 8, 9, 12, 18, 21];

function Toggle({ on, disabled, onClick, label }: { on: boolean; disabled?: boolean; onClick: () => void; label: string }) {
  return <Switch on={on} disabled={disabled} onChange={() => onClick()} label={label} />;
}

function Chips<T extends string | number>({ options, value, onPick, label }: { options: { id: T; label: string }[]; value: T; onPick: (id: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="mt-2 flex flex-wrap gap-1.5">
      {options.map((option) => (
        <button
          key={String(option.id)}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          onClick={() => onPick(option.id)}
          className={cn(
            "h-9 shrink-0 rounded-full px-3 text-xs font-semibold tabular-nums",
            value === option.id ? "bg-fg text-bg" : "border border-line bg-panel text-muted hover:text-fg",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Coins with their own rule (set from the Watchlist bell or the coin header).
 * Those coins skip the account-wide move setting above.
 */
function CoinRules() {
  const [rules, setRules] = useState<WatchAlertRule[] | null>(null);
  useEffect(() => {
    getWatchAlerts()
      .then((res) => setRules(res.rules))
      .catch(() => setRules([]));
  }, []);
  if (!rules) return null;
  return (
    <div className="mt-3 border-t border-line/60 pt-3" data-find="Per-coin alerts">
      <p className="text-xs font-semibold">Per-coin alerts</p>
      {rules.length === 0 ? (
        <p className="mt-0.5 text-xs text-faint">
          Tap the bell on a coin in your Watchlist to give it its own move size or a volume spike alert.
        </p>
      ) : (
        <ul className="mt-1.5 space-y-1">
          {rules.map((rule) => (
            <li key={rule.tokenId} className="flex items-center gap-2 text-xs">
              <span className="w-16 shrink-0 truncate font-semibold">{rule.symbol}</span>
              <span className="min-w-0 flex-1 truncate text-faint">{describeWatchRule(rule)}</span>
              <button
                type="button"
                onClick={() => {
                  setRules((current) => (current ?? []).filter((item) => item.tokenId !== rule.tokenId));
                  removeWatchAlert({ data: { tokenId: rule.tokenId } }).catch(() => setRules((current) => [...(current ?? []), rule]));
                }}
                className="tap h-7 shrink-0 rounded-full border border-line px-2.5 text-[0.6875rem] font-medium text-muted hover:text-fg"
                aria-label={`Remove ${rule.symbol}'s own alert`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
