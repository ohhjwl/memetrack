import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Wordmark } from "@/components/landing";
import { LegalLinks } from "@/components/legal";
import { applyResetLink, checkResetLink } from "@/lib/password-reset";
import { MIN_PASSWORD, passwordProblem } from "@/lib/password-reset-core";

/** One-time password reset link, emailed or made by an admin: memetrack.lol/reset/<token>. */
export const Route = createFileRoute("/reset/$token")({
  head: () => ({
    meta: [{ title: "Set a new password · MemeTrack" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" }],
  }),
  component: ResetPage,
});

function ResetPage() {
  const { token } = Route.useParams();
  const check = useServerFn(checkResetLink);
  const apply = useServerFn(applyResetLink);
  const [state, setState] = useState<"checking" | "ready" | "bad" | "done">("checking");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void check({ data: { token } })
      .then((res) => {
        if (!live) return;
        if (res.ok) {
          setName(res.name);
          setState("ready");
        } else setState("bad");
      })
      .catch(() => live && setState("bad"));
    return () => {
      live = false;
    };
  }, [check, token]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const problem = passwordProblem(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await apply({ data: { token, password } });
      if (res.ok) setState("done");
      else setError(res.reason);
    } catch {
      setError("Could not save the password. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main" className="landing grid min-h-dvh place-items-center px-4 py-10">
      <div className="landing-glow" aria-hidden="true" />
      <div className="relative z-10 w-full max-w-[25rem]">
        <Link to="/" className="inline-flex" aria-label="MemeTrack home">
          <Wordmark />
        </Link>
        <div className="landing-card mt-8 p-6 sm:p-8">
          {state === "checking" ? <p className="text-sm text-[var(--land-muted)]">Checking your link…</p> : null}
          {state === "bad" ? (
            <>
              <h1 className="font-display text-[2rem] font-bold leading-tight tracking-[-0.035em]">Link not working</h1>
              <p className="mt-2 text-sm leading-relaxed text-[var(--land-muted)]">
                This reset link has expired or was already used. Each link works once. Ask for a new one below.
              </p>
              <Link to="/login" search={{ mode: "login", forgot: true }} className="landing-cta mt-6 flex w-full items-center justify-center">
                Get a new link
              </Link>
            </>
          ) : null}
          {state === "ready" ? (
            <>
              <h1 className="font-display text-[2rem] font-bold leading-tight tracking-[-0.035em]">Set a new password</h1>
              <p className="mt-2 text-sm leading-relaxed text-[var(--land-muted)]">
                {name ? `For ${name}'s account. ` : ""}You'll be signed out on every device, then log in with the new password.
              </p>
              <form onSubmit={submit} className="mt-6 space-y-2.5">
                <label className="block">
                  <span className="sr-only">New password</span>
                  <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" required minLength={MIN_PASSWORD} placeholder={`New password (${MIN_PASSWORD}+)`} autoComplete="new-password" className="landing-input" />
                </label>
                <label className="block">
                  <span className="sr-only">Type it again</span>
                  <input value={confirm} onChange={(event) => setConfirm(event.target.value)} type="password" required minLength={MIN_PASSWORD} placeholder="Type it again" autoComplete="new-password" className="landing-input" />
                </label>
                {error ? (
                  <p role="alert" className="rounded-xl bg-[#ff5470]/10 px-3 py-2 text-sm text-[#ffa3b2]">
                    {error}
                  </p>
                ) : null}
                <button type="submit" disabled={busy} className="landing-cta !mt-4 w-full disabled:opacity-40">
                  {busy ? "Saving…" : "Save password"}
                </button>
              </form>
            </>
          ) : null}
          {state === "done" ? (
            <>
              <h1 className="font-display text-[2rem] font-bold leading-tight tracking-[-0.035em]">Password saved</h1>
              <p className="mt-2 text-sm leading-relaxed text-[var(--land-muted)]">You're signed out everywhere. Log in with your new password.</p>
              <Link to="/login" search={{ mode: "login" }} className="landing-cta mt-6 flex w-full items-center justify-center">
                Log in
              </Link>
            </>
          ) : null}
        </div>
        <LegalLinks tone="dark" className="mt-6 justify-center" />
      </div>
    </main>
  );
}
