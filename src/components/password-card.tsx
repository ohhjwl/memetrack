import { useState } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth/client";
import { MIN_PASSWORD, passwordProblem } from "@/lib/password-reset-core";

/** Settings > Account: change your password (Better Auth /change-password). */
export function PasswordCard() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function reset() {
    setCurrent("");
    setNext("");
    setConfirm("");
    setError("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const problem = !current ? "Type your current password" : passwordProblem(next, confirm) || (next === current ? "Pick a password you haven't used here" : "");
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: signOutOthers });
      if (result.error) {
        const message = result.error.message || "";
        setError(/invalid|incorrect|wrong/i.test(message) ? "Your current password isn't right" : message || "Could not change the password");
        return;
      }
      reset();
      setOpen(false);
      toast(signOutOthers ? "Password changed. Other devices are signed out." : "Password changed");
    } catch {
      setError("Could not change the password. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const input = "h-11 w-full rounded-xl border border-line bg-raise px-3 text-sm outline-none focus:border-faint";

  return (
    <section data-find="Password" className="rounded-2xl border border-line bg-panel p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-display text-[1.5rem] font-bold leading-tight tracking-[-0.03em]">Password</h3>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen((value) => !value);
            reset();
          }}
          className="h-10 shrink-0 rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg"
        >
          {open ? "Cancel" : "Change"}
        </button>
      </div>
      <p className="mt-1 text-sm text-muted">Use {MIN_PASSWORD}+ characters you don't use anywhere else.</p>
      {open ? (
        <form onSubmit={submit} className="mt-4 grid gap-2.5">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">Current password</span>
            <input type="password" value={current} onChange={(event) => setCurrent(event.target.value)} autoComplete="current-password" required className={input} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">New password</span>
            <input type="password" value={next} onChange={(event) => setNext(event.target.value)} autoComplete="new-password" minLength={MIN_PASSWORD} required className={input} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">New password again</span>
            <input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" minLength={MIN_PASSWORD} required className={input} />
          </label>
          <label className="flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={signOutOthers} onChange={(event) => setSignOutOthers(event.target.checked)} className="size-4 accent-[var(--color-hot)]" />
            Sign out my other devices
          </label>
          {error ? (
            <p role="alert" className="rounded-xl bg-down/10 px-3 py-2 text-sm text-down">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={busy} className="mt-1 h-11 rounded-full bg-fg px-5 text-sm font-semibold text-bg disabled:opacity-40">
            {busy ? "Saving…" : "Save new password"}
          </button>
        </form>
      ) : null}
    </section>
  );
}
