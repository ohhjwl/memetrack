import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/controls";
import { cn, money, price } from "@/lib/utils";
import { MOVE_WINDOWS, type AlertPrefs, type AlertSetup } from "@/lib/alerts/shared";
import { checkTelegramLink, getAlertSetup, removeAlertTarget, saveAlertPrefs, sendTestAlert, startTelegramLink, unlinkTelegram } from "@/lib/alerts/api";
import { currentPushEndpoint, disablePush, enablePush, needsHomeScreen, pushSupported } from "@/lib/alerts/client";

const MOVE_PCTS = [10, 15, 25, 50];
const GRAD_PCTS = [80, 90, 95];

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
              ? "Linked. Alerts arrive in your chat with the MemeTrack bot."
              : tgPending
                ? "Press Start in the Telegram chat that just opened, then tap Done."
                : "Get the same alerts in a Telegram chat."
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
        <p className="text-xs text-faint">{anyChannel ? "Checked every minute or two." : "Turn on push or Telegram to get these."}</p>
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
