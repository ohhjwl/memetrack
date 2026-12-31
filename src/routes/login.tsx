import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { authClient, signOut } from "@/lib/auth/client";
import { InstagramSupport } from "@/components/ig-support";
import { Wordmark } from "@/components/landing";
import { Check } from "lucide-react";
import { LegalLinks } from "@/components/legal";
import { PENDING_REF_KEY, lookupInvite } from "@/lib/referrals";
import { cleanRefCode } from "@/lib/referrals-core";
import { INSTAGRAM_URL } from "@/lib/instagram";
import { requestResetLink, resetByEmailOn } from "@/lib/password-reset";
import { EMAIL_RESET_MINUTES } from "@/lib/password-reset-core";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { ref?: string; mode?: "login"; forgot?: true } => {
    const ref = cleanRefCode(search.ref);
    return { ...(ref ? { ref } : {}), ...(search.mode === "login" ? { mode: "login" as const } : {}), ...(search.forgot ? { forgot: true as const } : {}) };
  },
  component: Login,
});

/** Invite code from ?ref= or an earlier /r/<code> visit, kept until the new account claims it. */
function useInvite(fromUrl: string | undefined) {
  const lookup = useServerFn(lookupInvite);
  const [inviter, setInviter] = useState("");
  useEffect(() => {
    let code = cleanRefCode(fromUrl);
    try {
      if (code) localStorage.setItem(PENDING_REF_KEY, code);
      else code = cleanRefCode(localStorage.getItem(PENDING_REF_KEY));
    } catch {
      // Storage blocked: nothing to remember.
    }
    if (!code) return;
    void lookup({ data: code })
      .then((res) => setInviter(res.name))
      .catch(() => setInviter(""));
  }, [fromUrl, lookup]);
  return inviter;
}

function seenInstagram() {
  try {
    // Followed for good, or "Not now" earlier this visit.
    return localStorage.getItem("mt-ig-support") === "1" || sessionStorage.getItem("mt-ig-seen") === "1";
  } catch {
    return false;
  }
}

/**
 * Sits inside the login form, so it uses a plain button (no nested form) and the email typed above.
 * Falls back to asking on Instagram while reset emails are off.
 */
function ForgotPassword({ email }: { email: string }) {
  const status = useServerFn(resetByEmailOn);
  const request = useServerFn(requestResetLink);
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let live = true;
    void status()
      .then((res) => live && setOn(res.on))
      .catch(() => live && setOn(false));
    return () => {
      live = false;
    };
  }, [status]);

  async function send() {
    setBusy(true);
    setProblem("");
    setSentTo("");
    try {
      const res = await request({ data: { email } });
      if (res.ok) setSentTo(email.trim());
      else setProblem(res.reason);
    } catch {
      setProblem("Couldn't ask for a link. Wait a minute and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (on === null) return <p className="rounded-xl bg-white/5 px-3 py-2 text-sm text-white/80">Loading…</p>;
  return (
    <div className="rounded-xl bg-white/5 px-3 py-3 text-sm leading-relaxed text-white/80">
      {on ? (
        <>
          <p>Type your account email above and we'll send a link to set a new password.</p>
          <button type="button" onClick={() => void send()} disabled={busy} className="mt-2.5 h-10 w-full rounded-full border border-white/20 px-4 font-semibold text-white hover:bg-white/10 disabled:opacity-40">
            {busy ? "Sending…" : sentTo ? "Send another link" : "Email me a reset link"}
          </button>
          <div role="status">
            {sentTo ? (
              <p className="mt-2.5 text-[#9cf0c4]">
                If {sentTo} has an account, a link is on its way. It works for {EMAIL_RESET_MINUTES} minutes. Check spam if you don't see it.
              </p>
            ) : null}
          </div>
          {problem ? (
            <p role="alert" className="mt-2.5 text-[#ffa3b2]">
              {problem}
            </p>
          ) : null}
        </>
      ) : null}
      <p className={on ? "mt-2.5 text-xs text-[var(--land-muted)]" : ""}>
        {on ? "Can't open that inbox? Message" : "Message"} MemeTrack on{" "}
        <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" className="underline hover:text-white">
          Instagram
        </a>{" "}
        with your account email. We'll check it's you and send a one-time link{on ? "" : " to set a new password"}.
      </p>
    </div>
  );
}

function Login() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const inviter = useInvite(search.ref);
  // Server-safe first render (no storage reads), then the browser's own state below,
  // so the server HTML and the first client render match (no hydration error).
  const [mode, setMode] = useState<"create" | "enter">(search.mode === "login" ? "enter" : "create");
  const [forgotOpen, setForgotOpen] = useState(search.forgot === true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Second step for accounts with two-factor sign-in on.
  const [twoStep, setTwoStep] = useState(false);
  const [code, setCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const [trustDevice, setTrustDevice] = useState(false);
  const [igOpen, setIgOpen] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem("mt-just-created") === "1") {
        setMode("enter");
        setNote("Account created. Log in to open the desk.");
      }
    } catch {
      // Storage blocked: keep the defaults.
    }
    setIgOpen(!seenInstagram());
    // Already signed in (a bookmark, the Back button): go straight to the desk.
    let live = true;
    authClient
      .getSession()
      .then((result) => {
        if (live && result.data?.user) void navigate({ to: "/app", replace: true });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [navigate]);
  const creating = mode === "create";

  function dismissIg() {
    sessionStorage.setItem("mt-ig-seen", "1");
    setIgOpen(false);
  }

  function followIg() {
    localStorage.setItem("mt-ig-support", "1");
    sessionStorage.setItem("mt-ig-seen", "1");
    setIgOpen(false);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (creating) {
        const result = await authClient.signUp.email({ email, password, name: name || email.split("@")[0] || "Trader" });
        if (result.error) throw new Error(result.error.message || "Could not create the account");
        sessionStorage.setItem("mt-just-created", "1");
        await signOut("/login");
        return;
      } else {
        const result = await authClient.signIn.email({ email, password });
        if (result.error) throw new Error(result.error.message || "Could not sign in");
        if ((result.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
          setTwoStep(true);
          setCode("");
          setPassword("");
          return;
        }
      }
      await navigate({ to: "/app" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not sign in";
      if (/database|relation|connect|ECONNREFUSED|timeout/i.test(message)) {
        setError("Database is not connected. Set DATABASE_URL on Vercel and redeploy.");
      } else if (/origin|forbidden|csrf/i.test(message)) {
        setError("Site URL mismatch. Set BETTER_AUTH_URL to this exact address and redeploy.");
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const clean = useBackup ? code.trim() : code.replace(/\s+/g, "");
      const result = useBackup
        ? await authClient.twoFactor.verifyBackupCode({ code: clean, trustDevice })
        : await authClient.twoFactor.verifyTotp({ code: clean, trustDevice });
      if (result.error) throw new Error(result.error.message || "That code didn't work");
      await navigate({ to: "/app" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "That code didn't work";
      setError(/cookie|unauthorized/i.test(message) ? "That sign-in timed out. Enter your email and password again." : message);
      if (/cookie|unauthorized/i.test(message)) setTwoStep(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="landing grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="landing-glow" aria-hidden="true" />
      <div className="landing-grain" aria-hidden="true" />
      <aside className="relative z-10 hidden flex-col justify-between border-r border-[var(--land-line)] p-12 lg:flex">
        <Link to="/" className="inline-flex" aria-label="MemeTrack home">
          <Wordmark />
        </Link>
        <div>
          <p className="font-display text-6xl font-extrabold leading-[0.95] tracking-[-0.045em]">
            Buy and sell
            <br />
            <span className="lime-text">without leaving.</span>
          </p>
          <ul className="mt-10 space-y-3 text-[var(--land-muted)]">
            {["A free $10,000 paper book", "Rug check on every coin", "Solana swaps through Jupiter. You sign every one."].map((line) => (
              <li key={line} className="flex items-center gap-3">
                <span className="grid size-6 place-items-center rounded-full bg-[#c8f169]/15 text-[#c8f169]" aria-hidden>
                  <Check className="size-3.5" />
                </span>
                {line}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-[var(--land-faint)]">Non-custodial. MemeTrack never holds your keys.</p>
      </aside>
      <div className="relative z-10 grid place-items-center px-4 py-10">
      <div className="w-full max-w-[25rem]">
        <Link to="/" className="inline-flex lg:hidden" aria-label="MemeTrack home">
          <Wordmark />
        </Link>
        <div className="landing-card mt-8 p-6 sm:p-8 lg:mt-0">
        {twoStep ? (
          <>
            <h1 className="font-display text-[2.25rem] font-bold leading-tight tracking-[-0.035em]">Two-step check</h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--land-muted)]">
              {useBackup ? "Enter one of your backup codes. Each one works once." : "Enter the 6-digit code from your authenticator app."}
            </p>
            <form onSubmit={submitCode} className="mt-7 space-y-2.5">
              <label htmlFor="mt-2fa-code" className="sr-only">
                {useBackup ? "Backup code" : "Authenticator code"}
              </label>
              <input
                id="mt-2fa-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                required
                autoFocus
                inputMode={useBackup ? "text" : "numeric"}
                autoComplete="one-time-code"
                pattern={useBackup ? undefined : "[0-9 ]{6,7}"}
                maxLength={useBackup ? 32 : 7}
                placeholder={useBackup ? "Backup code" : "123 456"}
                className="landing-input text-center font-mono tracking-[0.3em]"
              />
              <label className="flex items-center gap-2 px-1 py-1 text-sm text-[var(--land-muted)]">
                <input type="checkbox" checked={trustDevice} onChange={(event) => setTrustDevice(event.target.checked)} className="size-4 accent-[#c8f169]" />
                Trust this device for 30 days
              </label>
              {error ? <p className="rounded-xl bg-[#ff5470]/10 px-3 py-2 text-sm text-[#ffa3b2]">{error}</p> : null}
              <button type="submit" disabled={busy} className="landing-cta !mt-4 w-full disabled:opacity-40">
                {busy ? "Checking…" : "Verify and log in"}
              </button>
            </form>
            <button
              type="button"
              onClick={() => {
                setUseBackup(!useBackup);
                setCode("");
                setError("");
              }}
              className="mt-4 w-full text-center text-sm text-[var(--land-muted)] hover:text-white"
            >
              {useBackup ? "Use my authenticator app instead" : "Lost your phone? Use a backup code"}
            </button>
            <button
              type="button"
              onClick={() => {
                setTwoStep(false);
                setCode("");
                setError("");
              }}
              className="mt-2 w-full text-center text-sm text-[var(--land-faint)] hover:text-white"
            >
              Back
            </button>
          </>
        ) : (
        <>
        <h1 className="font-display text-[2.25rem] font-bold leading-tight tracking-[-0.035em]">{creating ? "Create an account" : "Welcome back"}</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--land-muted)]">
          Paper, the rug check, and the tape are waiting.
        </p>
        <form onSubmit={submit} className="mt-7 space-y-2.5">
          {creating ? (
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Name" autoComplete="name" className="landing-input" />
          ) : null}
          <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" required placeholder="Email" autoComplete="email" className="landing-input" />
          <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" required minLength={8} placeholder="Password (8+)" autoComplete={creating ? "new-password" : "current-password"} className="landing-input" />
          {inviter && creating && !note ? (
            <p className="rounded-xl bg-[#c8f169]/10 px-3 py-2 text-sm text-white/85">
              Invited by <span className="font-semibold text-white">{inviter}</span>. Make your account to join them.
            </p>
          ) : null}
          {!creating ? (
            <div className="text-right">
              <button type="button" onClick={() => setForgotOpen((open) => !open)} aria-expanded={forgotOpen} className="text-xs text-[var(--land-muted)] underline-offset-2 hover:text-white hover:underline">
                Forgot password?
              </button>
            </div>
          ) : null}
          {!creating && forgotOpen ? <ForgotPassword email={email} /> : null}
          {note ? <p className="rounded-xl bg-[#3ee08f]/10 px-3 py-2 text-sm text-[#9cf0c4]">{note}</p> : null}
          {error ? <p className="rounded-xl bg-[#ff5470]/10 px-3 py-2 text-sm text-[#ffa3b2]">{error}</p> : null}
          <button type="submit" disabled={busy} className="landing-cta !mt-4 w-full disabled:opacity-40">
            {busy ? "Working…" : creating ? "Create account" : "Log in"}
          </button>
          <p className="pt-1 text-center text-xs leading-relaxed text-[var(--land-faint)]">
            {creating ? "By creating an account you" : "By logging in you"} agree to the{" "}
            <Link to="/terms" className="underline hover:text-white">
              Terms
            </Link>{" "}
            and{" "}
            <Link to="/privacy" className="underline hover:text-white">
              Privacy Policy
            </Link>
            , and confirm you are 18+ and have read the{" "}
            <Link to="/risk" className="underline hover:text-white">
              Risk disclosure
            </Link>
            . Not financial advice.
          </p>
        </form>
        <button
          type="button"
          onClick={() => {
            setMode(creating ? "enter" : "create");
            setError("");
            setNote("");
            sessionStorage.removeItem("mt-just-created");
          }}
          className="mt-4 w-full text-center text-sm text-[var(--land-muted)] hover:text-white"
        >
          {creating ? "Already have an account? Log in" : "Need an account? Create one"}
        </button>
        </>
        )}
        </div>
        {/* Under the form, not over it: a floating card covered the submit button on phones. */}
        <InstagramSupport inline open={igOpen} onDismiss={dismissIg} onFollow={followIg} />
        <p className="mt-6 text-center text-xs text-[var(--land-faint)] lg:hidden">Non-custodial. MemeTrack never holds your keys.</p>
        <LegalLinks tone="dark" className="mt-3 justify-center" />
      </div>
      </div>
    </main>
  );
}
