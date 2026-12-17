import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { PricingBoard } from "@/components/pricing-board";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { confirmCardCheckout, getBilling, openBillingPortal, type Billing } from "@/lib/billing";
import { PLANS, TERMS, moneyExact } from "@/lib/pricing";
import { LegalLinks } from "@/components/legal";

type Search = { paid?: string; session_id?: string; canceled?: string };

export const Route = createFileRoute("/pricing")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    paid: typeof search.paid === "string" ? search.paid : undefined,
    session_id: typeof search.session_id === "string" ? search.session_id : undefined,
    canceled: search.canceled !== undefined ? "1" : undefined,
  }),
  component: PlansPage,
});

function day(iso: string) {
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function PlansPage() {
  const search = Route.useSearch();
  const { user, isPending } = useCurrentUserState();
  const [billing, setBilling] = useState<Billing | null>(null);
  const load = useServerFn(getBilling);
  const confirm = useServerFn(confirmCardCheckout);
  const portal = useServerFn(openBillingPortal);
  const navigate = useNavigate();
  const handled = useRef("");

  const refresh = useCallback(() => {
    void load()
      .then(setBilling)
      .catch((err: unknown) => {
        console.error("[billing]", err);
        setBilling(null);
      });
  }, [load]);

  useEffect(() => {
    if (!user) return;
    refresh();
  }, [user, refresh]);

  // Back from Stripe: confirm right away so the plan shows even before the webhook lands.
  useEffect(() => {
    if (!user || search.paid !== "card" || !search.session_id || handled.current === search.session_id) return;
    handled.current = search.session_id;
    void confirm({ data: search.session_id })
      .then((result) => {
        toast(result.granted || result.until ? "Card payment confirmed. Your plan is active." : "Payment received. Your plan will show in a moment.");
        refresh();
      })
      .catch(() => toast("Payment received. Your plan will show in a moment."));
    void navigate({ to: "/pricing", search: {}, replace: true });
  }, [user, search.paid, search.session_id, confirm, refresh, navigate]);

  useEffect(() => {
    if (!search.canceled) return;
    toast("Checkout cancelled. You were not charged.");
    void navigate({ to: "/pricing", search: {}, replace: true });
  }, [search.canceled, navigate]);

  function manage() {
    void portal()
      .then((result) => window.location.assign(result.url))
      .catch(() => toast("Could not open billing"));
  }

  const planName = billing ? (PLANS.find((p) => p.id === billing.plan)?.name ?? "Free") : "";

  return (
    <main id="main" className="min-h-dvh bg-bg px-4 py-8 text-fg sm:px-6 sm:py-12">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-between gap-3">
          <Link to="/app" className="text-sm text-muted hover:text-fg">
            ← Back to the desk
          </Link>
          {!isPending && !user ? (
            <Link to="/login" className="text-sm font-medium text-fg">
              Sign in
            </Link>
          ) : null}
        </div>
        <h1 className="mt-6 font-display text-4xl font-bold tracking-[-0.03em] sm:text-5xl">Plans</h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          The desk, paper trading, the rug check and the tape are free. Plans unlock the full Learn course: eight modules with quizzes, flashcards and
          paper drills. The first 30 minutes are free.{" "}
          <a href="/app?tab=learn" className="font-medium text-fg underline hover:text-hot">
            Open the course
          </a>
        </p>

        {billing ? (
          <section className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-line bg-panel p-4">
            <div>
              <p className="eyebrow">Your plan</p>
              <p className="mt-1 text-lg font-semibold">{planName}</p>
              <p className="text-xs text-faint">
                {billing.plan === "free"
                  ? "No paid plan yet."
                  : billing.source === "admin"
                    ? "Admin account or granted by an admin. No payment needed."
                    : billing.source === "stripe"
                      ? `Card plan · renews or ends around ${day(billing.until)}`
                      : billing.source === "referral"
                        ? `Free days from invites · active until ${day(billing.until)}`
                        : `Paid in crypto · active until ${day(billing.until)}`}
              </p>
            </div>
            {billing.cardSubscription ? (
              <button type="button" onClick={manage} className="h-10 rounded-full border border-line px-4 text-sm font-medium hover:bg-raise">
                Manage or cancel card plan
              </button>
            ) : null}
          </section>
        ) : null}

        <div className="mt-6">
          <PricingBoard surface="app" cardReady={billing ? billing.cardReady : true} cryptoReady={billing ? Boolean(billing.cryptoRecipient) : true} onPaid={refresh} />
        </div>

        <section className="mt-6 rounded-2xl border border-line bg-panel px-4 py-3.5 text-xs leading-relaxed text-muted">
          <p>
            <span className="font-medium text-fg">Card plans</span> are billed by Stripe and renew automatically each term until you cancel. Cancel any time
            here; you keep access until the paid term ends. <span className="font-medium text-fg">SOL and USDC plans</span> are one-time and do not renew.
            Payments are non-refundable except for mistaken or duplicate charges, as set out in the{" "}
            <Link to="/terms" className="underline hover:text-fg">
              Terms
            </Link>
            . Plans unlock the Learn course only. Nothing here is financial advice.
          </p>
          <LegalLinks className="mt-2.5" />
        </section>

        {billing && billing.payments.length > 0 ? (
          <section className="mt-8">
            <p className="eyebrow">Payments</p>
            <ul className="mt-2 divide-y divide-line rounded-2xl border border-line bg-panel text-sm">
              {billing.payments.map((p) => (
                <li key={p.ref} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <span>
                    {PLANS.find((x) => x.id === p.plan)?.name ?? p.plan} · {TERMS.find((t) => t.id === p.term)?.label ?? p.term}
                  </span>
                  <span className="text-xs text-faint tabular-nums">
                    {p.provider === "stripe" ? `${moneyExact(p.amountUsd)} card` : `${p.amountNative} ${p.currency.toUpperCase()}`} · {day(p.at)}
                    {p.ref.startsWith("sol:") ? (
                      <>
                        {" · "}
                        <a className="underline" href={`https://solscan.io/tx/${p.ref.slice(4)}`} target="_blank" rel="noreferrer">
                          Solscan
                        </a>
                      </>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </main>
  );
}
