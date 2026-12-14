import { useCallback, useEffect, useState } from "react";
import { walletPauseMessage } from "@/lib/site-controls";
import { toast } from "sonner";
import type { Token } from "@/lib/market";
import { CHAINS, explorerTx, type EvmChainId } from "@/lib/chains";
import { compactAmount, impactLevel } from "@/lib/swap-core";
import { evmAutoSlippageBps, explainEvmError, fromUnits, gasWarningPct, shareOf, toUnits, type EvmQuoteView } from "@/lib/evm-swap-core";
import {
  connectEvm,
  EVM_FEE,
  evmAccountsQuiet,
  evmProvider,
  evmWalletName,
  forgetEvm,
  nativeBalance,
  quoteEvm,
  savedEvmAccount,
  sendEvmSwap,
  tokenBalance,
  tokenDecimals,
  type EvmQuote,
  type EvmStage,
} from "@/lib/evm-swap";
import { SWAP_FEE_LABEL } from "@/lib/swap-fee";
import { cn, shortAddr } from "@/lib/utils";

const SELL_PRESETS = [25, 50, 75, 100];
const SLIPPAGES = [0, 100, 300, 500, 1000]; // 0 = Auto

const STAGE_TEXT: Record<EvmStage, string> = {
  approve: "Approve the coin in your wallet…",
  sign: "Confirm the swap in your wallet…",
  confirm: "Waiting for the chain…",
};

function trim(value: number) {
  return String(Number(value.toFixed(6)));
}

/**
 * Wallet buy / sell for a coin on an EVM chain (Ethereum, Base, BNB, Arbitrum, Avalanche), inside
 * the trade ticket. Self-contained: connects
 * an EVM wallet, reads balances, shows a live KyberSwap quote and sends the swap. The platform
 * fee is taken in the native coin by the router.
 */
export function EvmSwapPanel({ token, side, quick }: { token: Token; side: "buy" | "sell"; quick: boolean }) {
  const chain = token.chain as EvmChainId;
  const meta = CHAINS[chain];
  const [account, setAccount] = useState("");
  const [native, setNative] = useState<bigint>(0n);
  const [held, setHeld] = useState<bigint>(0n);
  const [decimals, setDecimals] = useState(18);
  const [amount, setAmount] = useState("");
  const [slip, setSlip] = useState(0);
  const [quote, setQuote] = useState<{ key: string; result: EvmQuote } | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [stage, setStage] = useState<EvmStage | null>(null);
  const [lastHash, setLastHash] = useState("");
  const [impactOk, setImpactOk] = useState("");
  const hasWallet = typeof window !== "undefined" && Boolean(evmProvider());

  // Reconnect quietly if this site was already allowed.
  useEffect(() => {
    const saved = savedEvmAccount();
    if (!saved) return;
    void evmAccountsQuiet().then((accounts) => {
      const match = accounts.find((item) => item.toLowerCase() === saved.toLowerCase());
      if (match) setAccount(match);
    });
  }, []);

  // Follow account switches in the wallet.
  useEffect(() => {
    const provider = evmProvider();
    if (!provider?.on) return;
    const onAccounts = (...args: unknown[]) => {
      const list = (args[0] as string[]) ?? [];
      setAccount(list[0] ?? "");
    };
    provider.on("accountsChanged", onAccounts);
    return () => provider.removeListener?.("accountsChanged", onAccounts);
  }, []);

  const refresh = useCallback(async () => {
    if (!account) return;
    try {
      const [bal, dec] = await Promise.all([nativeBalance(chain, account), tokenDecimals(chain, token.address)]);
      setNative(bal);
      setDecimals(dec);
      setHeld(await tokenBalance(chain, token.address, account));
    } catch {
      /* balances stay as they were */
    }
  }, [account, chain, token.address]);

  useEffect(() => {
    setAmount("");
    setQuote(null);
    void refresh();
  }, [refresh, token.id]);

  useEffect(() => setAmount(""), [side]);

  const raw = Number(amount);
  const nativeUi = fromUnits(native, 18);
  const heldUi = fromUnits(held, decimals);
  let amountIn = 0n;
  try {
    amountIn = side === "buy" ? (raw > 0 ? toUnits(amount, 18) : 0n) : raw > 0 ? shareOf(held, Math.min(1, raw / 100)) : 0n;
  } catch {
    amountIn = 0n;
  }
  const sizeUsd = side === "sell" ? heldUi * token.price * Math.min(1, raw / 100) : 0;
  const slippageBps = slip > 0 ? slip : evmAutoSlippageBps(token.liquidity, quote?.result.ok ? quote.result.view.inUsd : sizeUsd);
  const quoteKey = amountIn > 0n ? `${token.id}:${side}:${amountIn}:${slippageBps}` : "";

  useEffect(() => {
    if (!quoteKey) {
      setQuote(null);
      setQuoting(false);
      return;
    }
    const ctrl = new AbortController();
    setQuoting(true);
    const timer = window.setTimeout(() => {
      void quoteEvm({
        chain,
        side,
        token: token.address,
        amountIn,
        outDecimals: side === "buy" ? decimals : 18,
        slippageBps,
        origin: account || undefined,
        signal: ctrl.signal,
      })
        .then((result) => {
          if (!ctrl.signal.aborted) setQuote({ key: quoteKey, result });
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setQuoting(false);
        });
    }, 450);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
    // amountIn and slippage are in quoteKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteKey, decimals, account]);

  const shown = quote && quote.key === quoteKey ? quote.result : null;
  const view: EvmQuoteView | null = shown?.ok ? shown.view : null;
  const level = impactLevel(view?.impactPct ?? 0);
  const gasWarn = view ? gasWarningPct(view.gasUsd, Math.max(view.inUsd, view.outUsd)) : null;
  const needsImpactOk = level === "high" && impactOk !== quoteKey;

  async function connect() {
    try {
      setAccount(await connectEvm());
    } catch (error) {
      const why = explainEvmError(error);
      toast.error(why.title === "Swap failed" ? "Couldn't connect" : why.title, { description: why.detail });
    }
  }

  async function go(nextAmountIn = amountIn) {
    const paused = walletPauseMessage();
    if (paused) return void toast(paused);
    if (!account) return void connect();
    if (!(nextAmountIn > 0n)) return;
    if (side === "buy" && nextAmountIn > native) return void toast(`Not enough ${meta.native} in this wallet`);
    if (side === "sell" && !(held > 0n)) return void toast("No tokens in this wallet to sell");
    // Quick presets quote on the spot; the button path reuses the quote on screen.
    let current = shown;
    if (!current || !current.ok || nextAmountIn !== amountIn) {
      current = await quoteEvm({ chain, side, token: token.address, amountIn: nextAmountIn, outDecimals: side === "buy" ? decimals : 18, slippageBps, origin: account });
    }
    if (!current.ok) {
      const why = explainEvmError(current.error);
      return void toast.error(why.title, { description: why.detail });
    }
    if (nextAmountIn === amountIn && needsImpactOk) {
      setImpactOk(quoteKey);
      return void toast(`Price impact is ${current.view.impactPct.toFixed(1)}%`, { description: "Press again to send it anyway, or use a smaller size." });
    }
    const verb = side === "buy" ? "Buy" : "Sell";
    const id = toast.loading(`${verb} ${token.symbol}`, { description: STAGE_TEXT.sign });
    try {
      const { hash } = await sendEvmSwap({
        chain,
        side,
        token: token.address,
        account,
        quote: current,
        slippageBps,
        onStage: (next, hash) => {
          setStage(next);
          if (hash) setLastHash(hash);
          toast.loading(`${verb} ${token.symbol}`, { id, description: STAGE_TEXT[next] });
        },
      });
      setLastHash(hash);
      const got = side === "buy" ? `${compactAmount(current.view.out)} ${token.symbol}` : `${current.view.out.toFixed(5)} ${meta.native}`;
      toast.success(`${verb} confirmed`, {
        id,
        description: `About ${got}`,
        action: { label: meta.explorer.name, onClick: () => window.open(explorerTx(chain, hash), "_blank", "noopener,noreferrer") },
      });
      setAmount("");
    } catch (error) {
      const why = explainEvmError(error);
      toast.error(why.title, { id, description: why.detail });
    } finally {
      setStage(null);
      void refresh();
    }
  }

  function preset(value: number) {
    setAmount(trim(value));
    if (!quick) return;
    try {
      const next = side === "buy" ? toUnits(trim(value), 18) : shareOf(held, Math.min(1, value / 100));
      void go(next);
    } catch {
      /* bad amount */
    }
  }

  if (!hasWallet) {
    return (
      <div className="mt-2 rounded-2xl border border-line bg-raise p-4 text-sm leading-relaxed text-muted">
        <p className="font-semibold text-fg">No EVM wallet found</p>
        <p className="mt-1">
          Buying on {meta.label} needs a wallet like MetaMask, Rabby, Coinbase Wallet or Phantom in this browser. Paper trading works without one.
        </p>
      </div>
    );
  }

  const busy = stage != null;
  const presets = side === "buy" ? meta.buyPresets : SELL_PRESETS;
  const action = !account
    ? `Connect ${evmWalletName()}`
    : busy
      ? STAGE_TEXT[stage]
      : level === "high" && impactOk === quoteKey && view
        ? `Confirm ${side} at ${view.impactPct.toFixed(1)}% impact`
        : side === "buy"
          ? `Buy with ${meta.native}`
          : "Sell";

  return (
    <div className="mt-2">
      <label className="flex items-center rounded-2xl border border-line bg-raise px-4 py-4 focus-within:border-faint">
        <input
          value={amount}
          onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, "").slice(0, 12))}
          inputMode="decimal"
          placeholder="0"
          aria-label={side === "sell" ? "Percent of the bag to sell" : `Order amount in ${meta.native}`}
          className="w-full min-w-0 bg-transparent text-3xl font-medium tracking-tight tabular-nums text-fg outline-none placeholder:text-faint focus-visible:shadow-none"
        />
        <span className="shrink-0 text-sm text-faint">{side === "buy" ? meta.native : "%"}</span>
      </label>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {presets.map((value) => (
          <button
            key={value}
            type="button"
            disabled={busy}
            onClick={() => preset(value)}
            className="h-10 rounded-xl border border-line bg-raise text-sm font-medium tabular-nums text-fg hover:border-faint hover:bg-chip disabled:opacity-50"
          >
            {side === "sell" ? `${value}%` : value}
          </button>
        ))}
      </div>

      {account && amountIn > 0n ? (
        <div className="mt-2 rounded-xl border border-line/70 px-3 py-2 text-xs tabular-nums" aria-live="polite">
          {view ? (
            <>
              <div className="flex justify-between gap-2">
                <span className="text-faint">You get about</span>
                <span className="font-semibold text-fg">{side === "buy" ? `${compactAmount(view.out)} ${token.symbol}` : `${view.out.toFixed(5)} ${meta.native}`}</span>
              </div>
              <div className="mt-1 flex justify-between gap-2">
                <span className="text-faint">At least ({(slippageBps / 100).toFixed(slippageBps % 100 ? 1 : 0)}% slippage)</span>
                <span className="text-muted">{side === "buy" ? compactAmount(view.minOut) : view.minOut.toFixed(5)}</span>
              </div>
              <div className="mt-1 flex justify-between gap-2">
                <span className="text-faint">Value in / out</span>
                <span className="text-muted">
                  ${view.inUsd.toFixed(2)} → ${view.outUsd.toFixed(2)}
                </span>
              </div>
              <div className="mt-1 flex justify-between gap-2">
                <span className="text-faint">Price impact + fee</span>
                <span className={cn(level === "high" ? "font-semibold text-down" : level === "warn" ? "text-hot" : "text-muted")}>
                  {view.impactPct < 0.01 ? "<0.01" : view.impactPct.toFixed(2)}%
                </span>
              </div>
              {view.gasUsd > 0 ? (
                <div className="mt-1 flex justify-between gap-2">
                  <span className="text-faint">Network fee</span>
                  <span className={cn(gasWarn != null ? "font-semibold text-down" : "text-muted")}>
                    ≈ ${view.gasUsd < 0.01 ? "<0.01" : view.gasUsd.toFixed(2)}
                    {gasWarn != null ? ` · ${gasWarn >= 100 ? "more than the trade" : `${gasWarn.toFixed(0)}% of the trade`}` : ""}
                  </span>
                </div>
              ) : null}
              {view.venues.length ? (
                <div className="mt-1 flex justify-between gap-2">
                  <span className="text-faint">Route</span>
                  <span className="truncate text-muted">{view.venues.slice(0, 3).join(", ")}</span>
                </div>
              ) : null}
            </>
          ) : shown && !shown.ok ? (
            (() => {
              const why = explainEvmError(shown.error);
              return (
                <p className="leading-relaxed text-down">
                  <span className="font-semibold">{why.title}.</span> <span className="text-muted">{why.detail}</span>
                </p>
              );
            })()
          ) : (
            <p className="text-faint">{quoting ? "Getting the best price…" : "Enter an amount to see a quote"}</p>
          )}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => void go()}
        disabled={busy || (Boolean(account) && !(amountIn > 0n))}
        className={cn(
          "mt-3 h-12 w-full rounded-xl text-[0.9375rem] font-semibold shadow-sm hover:brightness-105 disabled:opacity-40",
          level === "high" && impactOk === quoteKey && account ? "bg-hot text-bg" : side === "sell" && account ? "bg-down text-bg" : "bg-pay text-bg",
        )}
      >
        {quick && account && !busy ? `Quick ${action.toLowerCase()}` : action}
      </button>

      {account ? (
        <>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-1 text-xs text-faint">
            <span>Slippage</span>
            {SLIPPAGES.map((bps) => (
              <button
                key={bps}
                type="button"
                aria-pressed={slip === bps}
                onClick={() => setSlip(bps)}
                className={cn("h-6 rounded-full px-2 font-medium", slip === bps ? "bg-chip text-fg ring-1 ring-inset ring-faint/40" : "hover:bg-raise hover:text-fg")}
              >
                {bps === 0 ? `Auto ${(evmAutoSlippageBps(token.liquidity, sizeUsd) / 100).toFixed(0)}%` : `${bps / 100}%`}
              </button>
            ))}
          </div>
          <p className="mt-1 text-center text-xs leading-relaxed text-faint">
            {shortAddr(account)} on {meta.label} · {nativeUi.toFixed(4)} {meta.native}
            {heldUi * token.price >= 0.01 ? ` · bag ${compactAmount(heldUi)} ${token.symbol}` : ""} · {EVM_FEE ? `${SWAP_FEE_LABEL} fee in ${meta.native}` : "no platform fee"}
            {" · "}
            <button
              type="button"
              onClick={() => {
                forgetEvm();
                setAccount("");
              }}
              className="underline-offset-2 hover:text-fg hover:underline"
            >
              Disconnect
            </button>
          </p>
          {lastHash ? (
            <p className="mt-1 text-center text-xs">
              <a href={explorerTx(chain, lastHash)} target="_blank" rel="noreferrer" className="text-muted underline-offset-2 hover:text-fg hover:underline">
                Last swap on {meta.explorer.name}
              </a>
            </p>
          ) : null}
        </>
      ) : (
        <p className="mt-1 text-center text-xs leading-relaxed text-faint">
          Swaps route through KyberSwap and your wallet signs each one. {EVM_FEE ? `${SWAP_FEE_LABEL} fee in ${meta.native}.` : ""}
        </p>
      )}
    </div>
  );
}
