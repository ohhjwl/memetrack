import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { renderSVG } from "uqr";
import { Copy, Download, KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { getSecurityEvents } from "@/lib/security-events";
import { deviceLabel, groupEvents, type SecurityEvent } from "@/lib/security-events-core";
import { cn } from "@/lib/utils";

/**
 * Settings > Account > Security: optional two-step sign-in (authenticator app + one-time backup
 * codes), change password, and sign out of other devices. Everything goes through Better Auth's
 * own endpoints (twoFactor plugin), which ask for the password again before any change.
 */

const input = "h-10 w-full rounded-xl border border-line bg-panel px-3 text-sm outline-none placeholder:text-faint focus:border-hot";
const primary = "inline-flex h-10 items-center justify-center gap-2 rounded-full bg-hot px-4 text-sm font-bold text-bg hover:brightness-105 disabled:opacity-50";
const secondary = "inline-flex h-10 items-center justify-center gap-2 rounded-full border border-line px-4 text-sm font-semibold hover:bg-raise disabled:opacity-50";

type Step =
  | { kind: "idle" }
  | { kind: "password"; action: "enable" | "disable" | "codes" }
  | { kind: "scan"; uri: string; codes: string[] }
  | { kind: "codes"; codes: string[] };

function errorText(err: unknown, fallback: string) {
  const message = err instanceof Error ? err.message : typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message) : "";
  if (/invalid password|password/i.test(message)) return "That password isn't right.";
  if (/too many|rate/i.test(message)) return "Too many tries. Wait a minute and try again.";
  return message || fallback;
}

function secretOf(uri: string) {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}

function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section data-find={title} className="rounded-2xl border border-line bg-panel p-5">
      <h3 className="font-display text-[1.5rem] font-bold leading-tight tracking-[-0.03em]">{title}</h3>
      {note ? <p className="mt-1 text-sm text-muted">{note}</p> : null}
      <div className="mt-4 flex flex-col gap-4">{children}</div>
    </section>
  );
}

function BackupCodes({ codes }: { codes: string[] }) {
  const text = codes.join("\n");
  function copy() {
    void navigator.clipboard?.writeText(text).then(
      () => toast.success("Backup codes copied"),
      () => toast.error("Couldn't copy. Select them and copy by hand."),
    );
  }
  function download() {
    const blob = new Blob([`MemeTrack backup codes\nEach code signs you in once if you lose your authenticator.\n\n${text}\n`], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "memetrack-backup-codes.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="rounded-xl border border-line bg-bg/40 p-4">
      <p className="text-sm font-semibold">Backup codes</p>
      <p className="mt-1 text-xs text-muted">
        Save these somewhere safe. Each one signs you in once if you lose your phone. MemeTrack has no password reset by email, so these are your way back in.
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-sm" aria-label="Backup codes">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={copy} className={secondary}>
          <Copy className="size-4" aria-hidden />
          Copy
        </button>
        <button type="button" onClick={download} className={secondary}>
          <Download className="size-4" aria-hidden />
          Download
        </button>
      </div>
    </div>
  );
}

function TwoFactorBlock() {
  const session = authClient.useSession();
  const sessionOn = Boolean((session.data?.user as { twoFactorEnabled?: boolean | null } | undefined)?.twoFactorEnabled);
  // The session cookie is cached for a few minutes, so the card keeps its own copy after a change.
  const [override, setOverride] = useState<boolean | null>(null);
  const enabled = override ?? sessionOn;
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const qr = useMemo(() => (step.kind === "scan" ? renderSVG(step.uri, { pixelSize: 5, whiteColor: "#ffffff", blackColor: "#07070a" }) : ""), [step]);

  function reset() {
    setStep({ kind: "idle" });
    setPassword("");
    setCode("");
    setError("");
  }

  async function withPassword(event: FormEvent) {
    event.preventDefault();
    if (step.kind !== "password") return;
    setBusy(true);
    setError("");
    try {
      if (step.action === "enable") {
        const res = await authClient.twoFactor.enable({ password });
        if (res.error) throw res.error;
        // Better Auth 1.7 can also answer with an email-code method; this app only turns on authenticator codes.
        if (!("totpURI" in res.data)) throw new Error("Authenticator setup was not available. Try again.");
        setStep({ kind: "scan", uri: res.data.totpURI, codes: res.data.backupCodes });
      } else if (step.action === "disable") {
        const res = await authClient.twoFactor.disable({ password });
        if (res.error) throw res.error;
        setOverride(false);
        reset();
        toast.success("Two-step sign-in is off");
      } else {
        const res = await authClient.twoFactor.generateBackupCodes({ password });
        if (res.error) throw res.error;
        setStep({ kind: "codes", codes: res.data.backupCodes });
      }
      setPassword("");
    } catch (err) {
      setError(errorText(err, "That didn't work. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function confirmCode(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s+/g, "") });
      if (res.error) throw res.error;
      setOverride(true);
      setCode("");
      if (step.kind === "scan") setStep({ kind: "codes", codes: step.codes });
      toast.success("Two-step sign-in is on");
      void session.refetch?.();
    } catch (err) {
      setError(errorText(err, "That code didn't work. Check the time on your phone and try the next code."));
    } finally {
      setBusy(false);
    }
  }

  const status = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className={cn("grid size-9 place-items-center rounded-full", enabled ? "bg-hot/15 text-hot" : "bg-raise text-muted")} aria-hidden>
          <ShieldCheck className="size-4" />
        </span>
        <div>
          <p className="text-sm font-semibold">Two-step sign-in is {enabled ? "on" : "off"}</p>
          <p className="text-xs text-muted">{enabled ? "Logging in asks for a code from your authenticator app." : "Add a code from an authenticator app (Google Authenticator, 1Password, Authy...) to every login."}</p>
        </div>
      </div>
      {step.kind === "idle" ? (
        enabled ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} onClick={() => setStep({ kind: "password", action: "codes" })}>
              New backup codes
            </button>
            <button type="button" className={secondary} onClick={() => setStep({ kind: "password", action: "disable" })}>
              Turn off
            </button>
          </div>
        ) : (
          <button type="button" className={primary} onClick={() => setStep({ kind: "password", action: "enable" })}>
            Turn on
          </button>
        )
      ) : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      {status}
      {step.kind === "password" ? (
        <form onSubmit={withPassword} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label htmlFor="mt-2fa-password" className="sr-only">
            Your password
          </label>
          <input
            id="mt-2fa-password"
            type="password"
            autoComplete="current-password"
            required
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={step.action === "enable" ? "Your password, to start setup" : "Your password, to confirm"}
            className={input}
          />
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !password} className={primary}>
              {busy ? "Checking…" : step.action === "disable" ? "Turn off" : "Continue"}
            </button>
            <button type="button" onClick={reset} className={secondary}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
      {step.kind === "scan" ? (
        <div className="flex flex-col gap-4 rounded-xl border border-line bg-bg/40 p-4">
          <p className="text-sm font-semibold">1. Scan this with your authenticator app</p>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="w-44 shrink-0 overflow-hidden rounded-lg bg-white p-2 [&>svg]:h-auto [&>svg]:w-full" role="img" aria-label="QR code for your authenticator app" dangerouslySetInnerHTML={{ __html: qr }} />
            <div className="min-w-0 text-xs text-muted">
              <p>Can't scan? Add an account by hand with this key:</p>
              <p className="mt-1 select-all break-all font-mono text-sm text-fg">{secretOf(step.uri)}</p>
            </div>
          </div>
          <form onSubmit={confirmCode} className="flex flex-col gap-2">
            <label htmlFor="mt-2fa-setup-code" className="text-sm font-semibold">
              2. Enter the 6-digit code it shows
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="mt-2fa-setup-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={7}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="123 456"
                className={cn(input, "font-mono tracking-[0.3em] sm:max-w-[12rem]")}
              />
              <div className="flex gap-2">
                <button type="submit" disabled={busy || code.replace(/\s+/g, "").length < 6} className={primary}>
                  {busy ? "Checking…" : "Turn on"}
                </button>
                <button type="button" onClick={reset} className={secondary}>
                  Cancel
                </button>
              </div>
            </div>
          </form>
          <p className="text-xs text-muted">Two-step sign-in only turns on once the code checks out. Until then, nothing changes.</p>
        </div>
      ) : null}
      {step.kind === "codes" ? (
        <>
          <BackupCodes codes={step.codes} />
          <button type="button" onClick={reset} className={cn(secondary, "self-start")}>
            I saved them
          </button>
        </>
      ) : null}
      {error ? <p className="rounded-xl bg-down/10 px-3 py-2 text-sm text-down" role="alert">{error}</p> : null}
    </div>
  );
}

function PasswordBlock() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [others, setOthers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) {
      setCurrent("");
      setNext("");
      setAgain("");
      setError("");
    }
  }, [open]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (next.length < 8) return setError("Use 8 or more characters.");
    if (next !== again) return setError("The new passwords don't match.");
    setBusy(true);
    setError("");
    try {
      const res = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: others });
      if (res.error) throw res.error;
      toast.success(others ? "Password changed. Other devices are signed out." : "Password changed");
      setOpen(false);
    } catch (err) {
      setError(errorText(err, "Couldn't change the password."));
    } finally {
      setBusy(false);
    }
  }

  async function signOutOthers() {
    setBusy(true);
    try {
      const res = await authClient.revokeOtherSessions();
      if (res.error) throw res.error;
      toast.success("Signed out everywhere else");
    } catch (err) {
      toast.error(errorText(err, "Couldn't sign out other devices."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondary} aria-expanded={open} onClick={() => setOpen(!open)}>
          <KeyRound className="size-4" aria-hidden />
          Change password
        </button>
        <button type="button" className={secondary} disabled={busy} onClick={signOutOthers}>
          <LogOut className="size-4" aria-hidden />
          Sign out other devices
        </button>
      </div>
      {open ? (
        <form onSubmit={submit} className="grid gap-2 sm:max-w-md">
          <label className="sr-only" htmlFor="mt-pw-current">Current password</label>
          <input id="mt-pw-current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="Current password" className={input} />
          <label className="sr-only" htmlFor="mt-pw-new">New password</label>
          <input id="mt-pw-new" type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} placeholder="New password (8+)" className={input} />
          <label className="sr-only" htmlFor="mt-pw-again">New password again</label>
          <input id="mt-pw-again" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} placeholder="New password again" className={input} />
          <label className="flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={others} onChange={(e) => setOthers(e.target.checked)} className="size-4 accent-[var(--color-hot)]" />
            Sign out my other devices
          </label>
          {error ? <p className="rounded-xl bg-down/10 px-3 py-2 text-sm text-down" role="alert">{error}</p> : null}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={primary}>
              {busy ? "Saving…" : "Change password"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className={secondary}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

type DeviceSession = { id: string; token: string; userAgent: string | null; createdAt: string | Date; current: boolean };

function ago(value: string | Date) {
  const sec = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000));
  if (sec < 90) return "just now";
  if (sec < 5400) return `${Math.round(sec / 60)} min ago`;
  if (sec < 129600) return `${Math.round(sec / 3600)} h ago`;
  return `${Math.round(sec / 86400)} days ago`;
}

/** Where the account is signed in (with a sign-out per device) and its recent security activity. */
function ActivityBlock() {
  const [sessions, setSessions] = useState<DeviceSession[] | null>(null);
  const [events, setEvents] = useState<SecurityEvent[] | null>(null);
  const [busy, setBusy] = useState("");

  async function load() {
    try {
      const [list, current, log] = await Promise.all([authClient.listSessions(), authClient.getSession(), getSecurityEvents()]);
      const here = current.data?.session?.token ?? "";
      const rows = ((list.data ?? []) as { id: string; token: string; userAgent?: string | null; createdAt: string | Date }[]).map((row) => ({
        id: row.id,
        token: row.token,
        userAgent: row.userAgent ?? null,
        createdAt: row.createdAt,
        current: row.token === here,
      }));
      setSessions(rows.sort((a, b) => Number(b.current) - Number(a.current) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
      setEvents(log);
    } catch {
      setSessions([]);
      setEvents([]);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function signOutDevice(row: DeviceSession) {
    setBusy(row.token);
    try {
      const res = await authClient.revokeSession({ token: row.token });
      if (res.error) throw res.error;
      toast.success("That device is signed out");
      await load();
    } catch (err) {
      toast.error(errorText(err, "Couldn't sign that device out."));
    } finally {
      setBusy("");
    }
  }

  const grouped = useMemo(() => groupEvents(events ?? []).slice(0, 10), [events]);
  if (sessions === null) return <p className="text-sm text-muted">Loading devices…</p>;
  return (
    <div className="grid gap-4">
      <div>
        <p className="text-sm font-semibold">Where you're signed in</p>
        <ul className="mt-2 grid gap-2" aria-label="Signed-in devices">
          {sessions.length === 0 ? <li className="text-sm text-muted">Couldn't load your devices.</li> : null}
          {sessions.slice(0, 8).map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-semibold">{deviceLabel(row.userAgent)}</span>
                {row.current ? <span className="ml-2 rounded-full bg-hot/15 px-2 py-0.5 text-xs font-semibold text-hot">This device</span> : null}
                <span className="block text-xs text-muted">Signed in {ago(row.createdAt)}</span>
              </span>
              {row.current ? null : (
                <button type="button" onClick={() => void signOutDevice(row)} disabled={busy === row.token} className={cn(secondary, "h-9 shrink-0 px-3 text-xs")}>
                  <LogOut className="size-3.5" aria-hidden />
                  Sign out
                </button>
              )}
            </li>
          ))}
          {sessions.length > 8 ? <li className="text-xs text-muted">and {sessions.length - 8} older devices. "Sign out other devices" above ends all of them.</li> : null}
        </ul>
      </div>
      {grouped.length ? (
        <div>
          <p className="text-sm font-semibold">Recent activity</p>
          <p className="text-xs text-muted">See something you don't recognise? Change your password and sign out the other devices.</p>
          <ul className="mt-2 grid gap-1" aria-label="Recent security activity">
            {grouped.map((row) => (
              <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className={row.kind === "sign_in_failed" ? "text-down" : ""}>
                  {row.label}
                  {row.count > 1 ? ` (${row.count} times)` : ""}
                </span>
                <span className="text-xs text-muted">
                  {row.device}
                  {row.ip ? ` · ${row.ip}` : ""} · {ago(row.at)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function SecurityCard() {
  return (
    <Section title="Security" note="Protect the account that holds your paper record, saved wallets, copy rules and plan.">
      <TwoFactorBlock />
      <PasswordBlock />
      <ActivityBlock />
    </Section>
  );
}
