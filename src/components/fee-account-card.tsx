import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  confirmSignature,
  feeAccountStatus,
  openFeeAccount,
  PLATFORM_FEE_LABEL,
  type FeeAccountStatus,
} from "@/lib/jupiter";

function short(address: string) {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

/** Admin-only card: is the swap fee actually being collected, and a button to fix it if not. */
export function FeeAccountCard() {
  const [status, setStatus] = useState<FeeAccountStatus | null>(null);
  const [busy, setBusy] = useState(false);

  function check() {
    void feeAccountStatus(true).then(setStatus);
  }

  useEffect(check, []);

  async function open() {
    setBusy(true);
    const result = await openFeeAccount();
    if (!result.ok) {
      setBusy(false);
      toast(result.reason);
      return;
    }
    // A signature only means it was sent; wait for the chain before saying it worked.
    toast("Sent. Waiting for Solana to confirm…");
    const outcome = await confirmSignature(result.signature);
    setBusy(false);
    if (outcome === "failed") toast("The transaction failed on chain. Nothing was opened. Try again.");
    else if (outcome === "unknown") toast("Not confirmed yet. Press Check again in a minute.");
    else toast("Fee account opened.");
    check();
  }

  const pct = PLATFORM_FEE_LABEL;
  return (
    <article className="rounded-2xl border border-line bg-panel p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">Swap fee ({pct} in SOL)</p>
        <p
          className={
            status?.state === "ready"
              ? "text-xs font-medium text-up"
              : "text-xs font-medium text-down"
          }
        >
          {status === null
            ? "Checking…"
            : status.state === "ready"
              ? "Collecting"
              : "Not collecting"}
        </p>
      </div>
      {status && status.state !== "off" ? (
        <p className="mt-1 break-all text-xs text-muted">
          Fee wallet {status.wallet}
          {status.state === "ready" || status.state === "missing"
            ? ` · wrapped SOL account ${short(status.account)}`
            : ""}
        </p>
      ) : null}
      {status?.state === "ready" ? (
        <p className="mt-1 text-sm">
          Fees arrive as wrapped SOL in that account. Unwrap them in Phantom or Solflare to see
          plain SOL.
        </p>
      ) : null}
      {status?.state === "missing" ? (
        <>
          <p className="mt-1 text-sm">
            Jupiter can only pay the fee into the wallet's wrapped SOL account, and that account
            does not exist yet. Until it does, swaps go through with no fee. Opening it is a
            one-time transaction of about 0.002 SOL, paid by whichever wallet you connect.
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void open()}
              className="h-8 rounded-full bg-fg px-3.5 text-xs font-medium text-bg disabled:opacity-50"
            >
              {busy ? "Waiting for wallet…" : "Open fee account"}
            </button>
            <button
              type="button"
              onClick={check}
              className="h-8 rounded-full border border-line px-3.5 text-xs font-medium hover:bg-raise"
            >
              Check again
            </button>
          </div>
        </>
      ) : null}
      {status?.state === "off" ? <p className="mt-1 text-sm">{status.reason}</p> : null}
      {status?.state === "invalid" || status?.state === "unknown" ? (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <p className="text-sm">{status.reason}</p>
          <button
            type="button"
            onClick={check}
            className="h-8 rounded-full border border-line px-3.5 text-xs font-medium hover:bg-raise"
          >
            Check again
          </button>
        </div>
      ) : null}
    </article>
  );
}
