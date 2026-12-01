import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { checkCryptoPayment, startCardCheckout, startCryptoCheckout } from "@/lib/billing";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { PLANS, TERMS, moneyExact, periodPrice, type TermId } from "@/lib/pricing";
import { hasBrowserWallet, payFromWallet, solanaPayUrl } from "@/lib/payments/wallet-pay";
import type { CryptoCurrency } from "@/lib/payments/shared";
import { cn } from "@/lib/utils";

type PlanKey = (typeof PLANS)[number]["id"];

type Checkout = {
  id: string;
  currency: CryptoCurrency;
  amountRaw: string;
  amountUi: string;
  amountUsd: number;
  recipient: string;
  reference: string;
  expiresAt: string;
  plan: string;
  term: string;
};

export function PricingBoard({
  surface = "dark",
  cardReady = true,
  cryptoReady = true,
  onPaid,
}: {
  surface?: "dark" | "app";
  cardReady?: boolean;
  cryptoReady?: boolean;
  onPaid?: () => void;
}) {
  const [termId, setTermId] = useState<TermId>("month");
  const [busy, setBusy] = useState("");
  const [crypto, setCrypto] = useState<PlanKey | null>(null);
  const term = TERMS.find((item) => item.id === termId) ?? TERMS[0];
  const { user, isPending } = useCurrentUserState();
  const card = useServerFn(startCardCheckout);
  const navigate = useNavigate();
  const dark = surface === "dark";

  function needUser() {
    if (isPending) return true;
    if (!user) {
      void navigate({ to: "/login" });
      return true;
    }
    return false;
  }

  function payCard(plan: PlanKey) {
    if (needUser() || busy) return;
    setBusy(`card:${plan}`);
    void card({ data: { plan, term: term.id } })
      .then((result) => {
        if (!result.url) throw new Error("no url");
        if (result.portal) toast("You already have a card plan. Change or cancel it in billing.");
        window.location.assign(result.url);
      })
      .catch((err: unknown) => {
        setBusy("");
        toast(err instanceof Error && err.message ? err.message : "Could not open card checkout");
      });
  }

  return (
    <div>
      <div className="flex flex-wrap justify-center gap-1">
        {TERMS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTermId(item.id)}
            className={cn(
              "h-9 rounded-full px-3 text-xs font-medium",
              termId === item.id
                ? dark
                  ? "bg-white text-black"
                  : "bg-fg text-bg"
                : dark
                  ? "bg-white/10 text-white/70"
                  : "bg-chip text-muted",
            )}
          >
            {item.label}
            {item.off ? ` · ${Math.round(item.off * 100)}% off` : ""}
          </button>
        ))}
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {PLANS.map((plan) => {
          const total = periodPrice(plan.monthly, term);
          const per = Math.round((total / term.months) * 100) / 100;
          return (
            <article
              key={plan.id}
              className={cn(
                "flex flex-col rounded-3xl border p-4 text-left",
                dark ? "border-white/15 bg-white/[0.04]" : "border-line bg-panel",
              )}
            >
              <p
                className={cn(
                  "text-xs uppercase tracking-[0.16em]",
                  dark ? "text-white/45" : "text-faint",
                )}
              >
                {plan.limit}
              </p>
              <h3 className="mt-1 text-xl font-semibold">{plan.name}</h3>
              <p className="mt-3 text-4xl font-semibold tabular-nums">{moneyExact(total)}</p>
              <p className={cn("text-xs", dark ? "text-white/55" : "text-faint")}>
                {term.months === 1
                  ? "per month"
                  : `${moneyExact(per)} / mo · billed every ${term.months} months`}
                {term.off
                  ? ` · save ${moneyExact(Math.round((plan.monthly * term.months - total) * 100) / 100)}`
                  : ""}
              </p>
              <ul
                className={cn(
                  "mt-4 flex-1 space-y-2 text-sm",
                  dark ? "text-white/75" : "text-muted",
                )}
              >
                {plan.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
              <div className="mt-5 grid gap-2">
                {cardReady ? (
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => payCard(plan.id)}
                    className={cn(
                      "h-11 rounded-full text-sm font-semibold disabled:opacity-60",
                      dark ? "landing-cta" : "bg-hot text-bg",
                    )}
                  >
                    {busy === `card:${plan.id}`
                      ? "Opening checkout…"
                      : `Get ${plan.name} with card`}
                  </button>
                ) : null}
                {cryptoReady ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!needUser()) setCrypto(crypto === plan.id ? null : plan.id);
                    }}
                    className={cn(
                      "h-11 rounded-full text-sm font-semibold",
                      cardReady
                        ? dark
                          ? "border border-white/20 text-white/85"
                          : "border border-line text-fg hover:bg-raise"
                        : dark
                          ? "landing-cta"
                          : "bg-hot text-bg",
                    )}
                  >
                    Pay with SOL or USDC
                  </button>
                ) : null}
                {!cardReady && !cryptoReady ? (
                  <p className={cn("text-center text-xs", dark ? "text-white/55" : "text-faint")}>
                    Checkout opens soon.
                  </p>
                ) : null}
              </div>
              {crypto === plan.id ? (
                <CryptoPay
                  plan={plan.id}
                  termId={term.id}
                  dark={dark}
                  onPaid={onPaid}
                  onClose={() => setCrypto(null)}
                />
              ) : null}
            </article>
          );
        })}
      </div>
      <p
        className={cn(
          "mt-3 text-center text-xs leading-relaxed",
          dark ? "text-white/40" : "text-faint",
        )}
      >
        Card plans renew automatically and can be cancelled any time. SOL and USDC payments buy the
        period you pick, with no renewal. Paper trading, the rug check, and the live tape stay free.
      </p>
    </div>
  );
}

function CryptoPay({
  plan,
  termId,
  dark,
  onPaid,
  onClose,
}: {
  plan: PlanKey;
  termId: TermId;
  dark: boolean;
  onPaid?: () => void;
  onClose: () => void;
}) {
  const [currency, setCurrency] = useState<CryptoCurrency>("usdc");
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [state, setState] = useState<"idle" | "opening" | "signing" | "checking" | "paid">("idle");
  const [note, setNote] = useState("");
  const open = useServerFn(startCryptoCheckout);
  const check = useServerFn(checkCryptoPayment);
  const polling = useRef(0);

  // Price is locked per checkout, so a new currency or period needs a new one.
  useEffect(() => {
    setCheckout(null);
    setNote("");
    setState("idle");
  }, [currency, termId]);

  useEffect(() => () => window.clearTimeout(polling.current), []);

  async function ensureCheckout() {
    if (checkout) return checkout;
    setState("opening");
    const next = (await open({ data: { plan, term: termId, currency } })) as Checkout;
    setCheckout(next);
    setState("idle");
    return next;
  }

  function poll(c: Checkout, signature?: string, tries = 0) {
    setState("checking");
    void check({ data: { id: c.id, signature } })
      .then((result) => {
        if (result.status === "paid") {
          setState("paid");
          setNote("");
          toast("Payment confirmed. Your plan is active.");
          onPaid?.();
          return;
        }
        if (result.status === "expired" || result.status === "missing") {
          setState("idle");
          setCheckout(null);
          setNote(result.message ?? "Start a new checkout.");
          return;
        }
        if (tries < 20) {
          setNote(
            signature
              ? "Waiting for the network to confirm…"
              : (result.message ?? "Waiting for your payment…"),
          );
          polling.current = window.setTimeout(() => poll(c, signature, tries + 1), 3000);
        } else {
          setState("idle");
          setNote("Not confirmed yet. If you sent it, press “I sent it” again in a minute.");
        }
      })
      .catch(() => {
        setState("idle");
        setNote("Could not check the payment. Try “I sent it” again.");
      });
  }

  async function payNow() {
    try {
      const c = await ensureCheckout();
      if (!hasBrowserWallet()) {
        setNote(
          "Open the Solana Pay link in Phantom, Solflare or Backpack on your phone, then press “I sent it”. A plain transfer to the address can't be matched to your account.",
        );
        return;
      }
      setState("signing");
      const sent = await payFromWallet(c);
      if (!sent.ok) {
        setState("idle");
        setNote(sent.reason);
        return;
      }
      poll(c, sent.signature);
    } catch (err) {
      setState("idle");
      setNote(err instanceof Error && err.message ? err.message : "Could not start the payment.");
    }
  }

  const muted = dark ? "text-white/55" : "text-faint";
  const chip = (on: boolean) =>
    cn(
      "h-8 rounded-full px-3 text-xs font-medium",
      on
        ? dark
          ? "bg-white text-black"
          : "bg-fg text-bg"
        : dark
          ? "bg-white/10 text-white/70"
          : "bg-chip text-muted",
    );

  if (state === "paid") {
    return (
      <p className="mt-3 rounded-2xl bg-up/10 p-3 text-sm text-up">
        Paid. Your plan is active now.
      </p>
    );
  }

  return (
    <div
      className={cn(
        "mt-3 rounded-2xl border p-3 text-sm",
        dark ? "border-white/15" : "border-line bg-bg",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1">
          <button
            type="button"
            className={chip(currency === "usdc")}
            onClick={() => setCurrency("usdc")}
          >
            USDC
          </button>
          <button
            type="button"
            className={chip(currency === "sol")}
            onClick={() => setCurrency("sol")}
          >
            SOL
          </button>
        </div>
        <button type="button" onClick={onClose} className={cn("text-xs", muted)}>
          Close
        </button>
      </div>
      {checkout ? (
        <div className="mt-3 space-y-1">
          <p className="text-base font-semibold tabular-nums">
            {checkout.amountUi} {checkout.currency.toUpperCase()}
          </p>
          <p className={cn("text-xs", muted)}>
            {moneyExact(checkout.amountUsd)} · price held until{" "}
            {new Date(checkout.expiresAt).toLocaleTimeString([], {
              hour: "numeric",
              minute: "2-digit",
            })}
          </p>
          <p className={cn("break-all text-xs", muted)}>To {checkout.recipient}</p>
          <a
            href={solanaPayUrl({ ...checkout, label: "MemeTrack plan" })}
            className={cn("inline-block text-xs underline", muted)}
          >
            Open in a phone wallet (Solana Pay)
          </a>
        </div>
      ) : (
        <p className={cn("mt-2 text-xs", muted)}>
          {currency === "sol"
            ? "SOL is priced at the live rate and held for 20 minutes."
            : "Exact dollar amount in USDC."}{" "}
          Pays for this period once, with no renewal.
        </p>
      )}
      <div className="mt-3 grid gap-2">
        <button
          type="button"
          disabled={state !== "idle"}
          onClick={() => void payNow()}
          className={cn(
            "h-10 rounded-full text-sm font-semibold disabled:opacity-60",
            dark ? "landing-cta" : "bg-hot text-bg",
          )}
        >
          {state === "opening"
            ? "Pricing…"
            : state === "signing"
              ? "Confirm in your wallet…"
              : state === "checking"
                ? "Checking payment…"
                : hasBrowserWallet()
                  ? "Pay from my wallet"
                  : "Get payment details"}
        </button>
        {checkout && state === "idle" ? (
          <button
            type="button"
            onClick={() => poll(checkout)}
            className={cn("h-9 rounded-full text-xs font-medium", dark ? "bg-white/10" : "bg-chip")}
          >
            I sent it
          </button>
        ) : null}
      </div>
      {note ? <p className={cn("mt-2 text-xs", muted)}>{note}</p> : null}
    </div>
  );
}
