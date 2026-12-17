import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { Token } from "@/lib/market";
import { loadSnaps, type Print, type Snap } from "@/lib/tape";
import { cn, money } from "@/lib/utils";

let audio: AudioContext | null = null;

function unlockAudio() {
  if (typeof window === "undefined") return;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  if (!audio) audio = new Ctx();
  if (audio.state === "suspended") void audio.resume();
}

function beep() {
  if (!audio) unlockAudio();
  if (!audio) return;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = 880;
  gain.gain.value = 0.04;
  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start();
  gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.12);
  osc.stop(audio.currentTime + 0.13);
}

export function TradeTape({
  tokens,
  paperOn,
  sound,
  onToggleSound,
  onCopy,
  onPick,
}: {
  tokens: Token[];
  paperOn: boolean;
  sound: boolean;
  onToggleSound: () => void;
  onCopy: (print: Print, size: number) => void;
  onPick: (print: Print) => void;
}) {
  const [prints, setPrints] = useState<Print[]>([]);
  const [minUsd, setMinUsd] = useState(0);
  const snaps = useServerFn(loadSnaps);
  const prev = useRef(new Map<string, Snap>());
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const mints = tokens
    .filter((token) => token.chain === "solana")
    .slice(0, 8)
    .map((token) => token.address)
    .join(",");

  useEffect(() => {
    if (!mints) return;
    const addresses = mints.split(",");
    let stop = false;
    const pull = () => {
      if (document.hidden) return; // no point polling a background tab
      snaps({ data: { addresses } })
        .then((result) => {
          if (stop) return;
          const fresh: Print[] = [];
          let liveBuy = false;
          for (const row of result.rows) {
            const before = prev.current.get(row.address);
            prev.current.set(row.address, row);
            if (!(row.price > 0)) continue;
            if (!before) {
              const side = row.m5buys >= row.m5sells ? "buy" : "sell";
              const count = side === "buy" ? row.m5buys : row.m5sells;
              if (count <= 0) continue;
              const each = row.m5vol / Math.max(row.m5buys + row.m5sells, 1);
              fresh.push(toPrint(row, side, Math.min(count, 3) * each));
              continue;
            }
            const buyDelta = row.m5buys - before.m5buys;
            const sellDelta = row.m5sells - before.m5sells;
            const each = row.m5vol / Math.max(row.m5buys + row.m5sells, 1);
            if (buyDelta > 0 && buyDelta < 40) {
              fresh.push(toPrint(row, "buy", Math.min(buyDelta, 3) * each));
              liveBuy = true;
            } else if (sellDelta > 0 && sellDelta < 40) {
              fresh.push(toPrint(row, "sell", Math.min(sellDelta, 3) * each));
            }
          }
          if (fresh.length) setPrints((current) => [...fresh, ...current].slice(0, 40));
          if (liveBuy && soundRef.current) beep();
        })
        .catch(() => undefined);
    };
    pull();
    const id = window.setInterval(pull, 12000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [mints, snaps]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket("wss://pumpportal.fun/api/data");
    } catch {
      return;
    }
    ws.onopen = () => ws?.send(JSON.stringify({ method: "subscribeNewToken" }));
    ws.onmessage = (event) => {
      let body: { mint?: string; symbol?: string; name?: string; txType?: string; traderPublicKey?: string };
      try {
        body = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (!body.mint || body.txType !== "create") return;
      const print: Print = {
        id: `new-${body.mint}`,
        time: Date.now(),
        side: "new",
        symbol: body.symbol || "NEW",
        name: body.name || "New launch",
        address: body.mint,
        chain: "solana",
        pair: "",
        price: 0,
        usd: 0,
        liquidity: 0,
        marketCap: 0,
        wallet: body.traderPublicKey,
      };
      setPrints((current) => [print, ...current].slice(0, 40));
    };
    return () => ws?.close();
  }, []);

  return (
    // A container, so narrow panels drop the $50 button and keep room for the coin's name.
    <div className="@container flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2.5">
        <h2 className="text-sm font-semibold tracking-tight">Live tape</h2>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-faint">
            Min $
            <input
              value={minUsd || ""}
              onChange={(event) => setMinUsd(Math.max(0, Number(event.target.value) || 0))}
              inputMode="numeric"
              placeholder="0"
              className="h-7 w-16 rounded-full border border-line bg-raise px-2 text-xs text-fg outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              onToggleSound();
            }}
            className={cn("h-7 rounded-full px-2.5 text-xs font-medium", sound ? "bg-fg text-bg" : "border border-line text-muted hover:text-fg")}
          >
            {sound ? "Sound on" : "Sound"}
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {prints.length === 0 ? <p className="flex items-center justify-center gap-2 px-3 py-8 text-center text-xs text-faint"><span className="size-1.5 animate-pulse rounded-full bg-up" />Waiting for new buys and sells…</p> : null}
        {prints.filter((print) => !(minUsd > 0) || print.usd >= minUsd || print.side === "new").map((print) => {
          const known = tokens.find((token) => token.address === print.address);
          const ageMin = known?.created ? Math.max(0, (Date.now() - known.created) / 60000) : null;
          const late = print.side === "buy" && ageMin != null && ageMin >= 20;
          return (
          <div key={print.id + print.time} className="flex items-center gap-2 border-t border-line/60 px-3 py-2 hover:bg-raise">
            <button type="button" onClick={() => onPick(print)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
              <span
                className={cn(
                  "w-8 shrink-0 text-xs font-semibold",
                  print.side === "sell" ? "text-down" : print.side === "new" ? "text-hot" : "text-up",
                )}
              >
                {print.side}
              </span>
              <span className="min-w-0 flex-1 truncate">
                <span className="block truncate text-sm font-medium">{print.symbol}</span>
                {ageMin != null ? (
                  <span className={cn("block text-[0.6875rem]", late ? "text-down" : "text-faint")}>
                    {ageMin < 60 ? `${Math.round(ageMin)}m old` : `${Math.round(ageMin / 60)}h old`}
                    {late ? " · late" : ""}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 text-xs tabular-nums text-muted">{print.usd > 0 ? money(print.usd) : "new"}</span>
            </button>
            {print.side === "buy" && print.price > 0 ? (
              <span className="flex shrink-0 gap-1">
                {[50, 100].map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => onCopy(print, size)}
                    aria-label={`Buy $${size} of ${print.symbol} on paper`}
                    className={cn("h-7 items-center rounded-full border border-line px-2.5 text-xs font-medium tabular-nums hover:bg-chip", size === 50 ? "hidden @sm:inline-flex" : "inline-flex")}
                  >
                    ${size}
                  </button>
                ))}
                <button type="button" onClick={() => onCopy(print, print.usd || 100)} aria-label={`Match this ${print.symbol} buy on paper`} className="h-7 rounded-full bg-pay px-2.5 text-xs font-semibold text-bg hover:brightness-105">
                  Match
                </button>
              </span>
            ) : null}
          </div>
          );
        })}
      </div>
    </div>
  );
}

function toPrint(row: Snap, side: "buy" | "sell", usd: number): Print {
  return {
    id: `${row.address}-${side}-${row.m5buys}-${row.m5sells}`,
    time: Date.now(),
    side,
    symbol: row.symbol,
    name: row.name,
    address: row.address,
    chain: row.chain,
    pair: row.pair,
    price: row.price,
    usd,
    liquidity: row.liquidity,
    marketCap: row.marketCap,
  };
}
