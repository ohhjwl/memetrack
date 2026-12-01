import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { GROK_PROVIDERS, authClient, signIn, signOut } from "@/lib/auth/client";
import { InstagramSupport } from "@/components/ig-support";
import { LogoMark } from "@/components/logo";
import { LegalLinks } from "@/components/legal";
import { PENDING_REF_KEY, lookupInvite } from "@/lib/referrals";
import { cleanRefCode } from "@/lib/referrals-core";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { ref?: string } => {
    const ref = cleanRefCode(search.ref);
    return ref ? { ref } : {};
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
    return localStorage.getItem("mt-ig-support") === "1";
  } catch {
    return false;
  }
}

function grokHost() {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return host.endsWith(".grok-sandbox.com") || host.endsWith(".grok.me") || host === "localhost" || host === "127.0.0.1";
}

function Login() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const inviter = useInvite(search.ref);
  const [mode, setMode] = useState<"create" | "enter">(() =>
    typeof window !== "undefined" && sessionStorage.getItem("mt-just-created") === "1" ? "enter" : "create",
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState(() =>
    typeof window !== "undefined" && sessionStorage.getItem("mt-just-created") === "1" ? "Account created. Log in to open the desk." : "",
  );
  const [busy, setBusy] = useState(false);
  const [igOpen, setIgOpen] = useState(() => !seenInstagram());
  const [showSocial] = useState(grokHost);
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

  return (
    <main className="landing grid min-h-dvh place-items-center px-4 py-10">
      <div className="landing-stars" />
      <div className="landing-glow" />
      <InstagramSupport open={igOpen} onDismiss={dismissIg} onFollow={followIg} />
      <div className="relative z-10 w-full max-w-[25rem]">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
          <LogoMark size={24} className="shrink-0" />
          MemeTrack
        </Link>
        <div className="landing-card mt-8 p-6 sm:p-8">
        <h1 className="font-display text-[2.25rem] font-normal leading-tight tracking-[-0.02em]">{creating ? "Create an account" : "Welcome back"}</h1>
        <p className="mt-2 text-sm leading-relaxed text-white/60">
          {showSocial ? "Paper, the rug check, and the tape are waiting." : "Use email and a password. Google and X only work on the Grok preview."}
        </p>
        <form onSubmit={submit} className="mt-7 space-y-2.5">
          {creating ? (
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Name" autoComplete="name" className="landing-input" />
          ) : null}
          <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" required placeholder="Email" autoComplete="email" className="landing-input" />
          <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" required minLength={8} placeholder="Password (8+)" autoComplete={creating ? "new-password" : "current-password"} className="landing-input" />
          {inviter && creating && !note ? (
            <p className="rounded-xl bg-white/5 px-3 py-2 text-sm text-white/80">
              Invited by <span className="font-semibold text-white">{inviter}</span>. Make your account to join them.
            </p>
          ) : null}
          {note ? <p className="rounded-xl bg-white/5 px-3 py-2 text-sm text-white/80">{note}</p> : null}
          {error ? <p className="rounded-xl bg-red-400/10 px-3 py-2 text-sm text-red-300">{error}</p> : null}
          <button type="submit" disabled={busy} className="landing-cta !mt-4 w-full disabled:opacity-40">
            {busy ? "Working…" : creating ? "Create account" : "Log in"}
          </button>
          <p className="pt-1 text-center text-xs leading-relaxed text-white/45">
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
          className="mt-4 w-full text-center text-sm text-white/60 hover:text-white"
        >
          {creating ? "Already have an account? Log in" : "Need an account? Create one"}
        </button>
        {showSocial ? (
          <div className="mt-6 space-y-2 border-t border-white/10 pt-6">
            {GROK_PROVIDERS.map((provider) => (
              <button
                key={provider.providerId}
                type="button"
                onClick={() => signIn(provider.providerId, { callbackURL: "/app" })}
                className="h-11 w-full rounded-full border border-white/15 text-sm"
              >
                Continue with {provider.label}
              </button>
            ))}
          </div>
        ) : null}
        </div>
        <p className="mt-6 text-center text-xs text-white/40">Non-custodial. MemeTrack never holds your keys.</p>
        <LegalLinks tone="dark" className="mt-3 justify-center" />
      </div>
    </main>
  );
}
