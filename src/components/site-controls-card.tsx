import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { applySiteControls, getSiteControls, saveSiteControls } from "@/lib/site-controls";
import { NOTICE_MAX, REASON_MAX, type LaunchAccess, type NoticeTone } from "@/lib/site-controls-core";
import { Segmented, Switch } from "@/components/controls";

/** Admin desk: site banner and the wallet trading pause. */
export function SiteControlsCard() {
  const read = useServerFn(getSiteControls);
  const save = useServerFn(saveSiteControls);
  const [text, setText] = useState("");
  const [tone, setTone] = useState<NoticeTone>("info");
  const [link, setLink] = useState("");
  const [paused, setPaused] = useState(false);
  const [reason, setReason] = useState("");
  const [launch, setLaunch] = useState<LaunchAccess>("admin");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void read()
      .then((c) => {
        setText(c.notice?.text ?? "");
        setTone(c.notice?.tone ?? "info");
        setLink(c.notice?.link ?? "");
        setPaused(c.walletPaused);
        setReason(c.pauseReason);
        setLaunch(c.realLaunch);
      })
      .finally(() => setLoaded(true));
  }, [read]);

  async function commit(next: { text: string; tone: NoticeTone; link: string; walletPaused: boolean; pauseReason: string; realLaunch: LaunchAccess }, message: string) {
    setBusy(true);
    try {
      const saved = await save({ data: next });
      applySiteControls(saved);
      toast(message);
    } catch {
      toast("Could not save. Nothing changed for visitors.");
    } finally {
      setBusy(false);
    }
  }

  const input = "h-10 w-full rounded-xl border border-line bg-raise px-3 text-sm outline-none focus:border-faint";
  const current = { text, tone, link, walletPaused: paused, pauseReason: reason, realLaunch: launch };

  return (
    <section className="rounded-2xl border border-line bg-panel p-4">
      <h3 className="font-display text-xl font-bold tracking-[-0.02em]">Site controls</h3>
      <p className="mt-0.5 text-xs text-muted">Changes reach open desks within about a minute. No redeploy needed.</p>

      <div className="mt-3 rounded-xl border border-line bg-raise/50 p-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Pause wallet trading</p>
            <p className="text-xs text-muted">Stops new wallet swaps and on-chain orders from the desk. Paper trading keeps working.</p>
          </div>
          <Switch
            on={paused}
            disabled={!loaded || busy}
            label="Pause wallet trading"
            onChange={(on) => {
              setPaused(on);
              void commit({ ...current, walletPaused: on }, on ? "Wallet trading paused" : "Wallet trading back on");
            }}
          />
        </div>
        <label className="mt-2 block">
          <span className="mb-1 block text-xs font-medium text-muted">Reason shown to traders (optional)</span>
          <input value={reason} maxLength={REASON_MAX} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Jupiter is having trouble" className={input} />
        </label>
      </div>

      <div className="mt-3 rounded-xl border border-line bg-raise/50 p-3">
        <p className="text-sm font-semibold">Real coin launches</p>
        <p className="mb-2 text-xs text-muted">Who can launch a real pump.fun coin from Create coin. Launch one yourself on Admins only before opening it to everyone.</p>
        <Segmented
          label="Real coin launches"
          value={launch}
          onChange={(next) => {
            if (!loaded || busy) return;
            setLaunch(next);
            void commit({ ...current, realLaunch: next }, next === "all" ? "Real launches are open to everyone" : next === "admin" ? "Only admins can launch real coins" : "Real launches are off");
          }}
          options={[
            { id: "off", label: "Off" },
            { id: "admin", label: "Admins only" },
            { id: "all", label: "Everyone" },
          ]}
        />
      </div>

      <div className="mt-3 grid gap-2">
        <label className="block">
          <span className="mb-1 flex justify-between text-xs font-medium text-muted">
            <span>Banner on the desk</span>
            <span className="tabular-nums text-faint" aria-hidden>
              {text.length}/{NOTICE_MAX}
            </span>
          </span>
          <input value={text} maxLength={NOTICE_MAX} onChange={(event) => setText(event.target.value)} placeholder="Empty = no banner" className={input} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Link (optional, https:// or /page)</span>
          <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="/pricing" className={input} />
        </label>
        <Segmented
          label="Banner colour"
          value={tone}
          onChange={setTone}
          options={[
            { id: "info", label: "Plain" },
            { id: "good", label: "Lime" },
            { id: "warn", label: "Warning" },
          ]}
        />
        <div className="mt-1 flex flex-wrap gap-2">
          <button type="button" disabled={!loaded || busy} onClick={() => void commit(current, text.trim() ? "Banner and reason saved" : "Saved. No banner showing.")} className="h-9 rounded-full bg-fg px-4 text-xs font-semibold text-bg disabled:opacity-40">
            Save
          </button>
          {text ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setText("");
                void commit({ ...current, text: "" }, "Banner removed");
              }}
              className="h-9 rounded-full border border-line px-4 text-xs font-medium text-muted hover:bg-raise hover:text-fg"
            >
              Remove banner
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
