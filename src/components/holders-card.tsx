import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { explorerName, explorerTx, chainMeta } from "@/lib/chains";
import { HOLDERS_MS, hasHolders, useHolders } from "@/lib/holders";
import { agoText, readBoard, TAG_TEXT, windowText, type DevActivity, type DevState, type HolderBoard, type HolderRow, type HolderTag } from "@/lib/holders-core";
import { cn } from "@/lib/utils";

/**
 * Coin page: the biggest holders (tagged dev / bundle / sniper / pool / exchange…, with how much
 * each bought or sold in the last hour) and what the dev wallet is doing right now. Solana, Base
 * and BNB. Reads the shared server board every 30 s while the coin is open.
 */

const STATE_TEXT: Record<DevState, string> = {
  holding: "Holding",
  selling: "Selling",
  moved: "Moving coins",
  "sold-out": "Sold out",
  buying: "Buying",
  launchpad: "Launchpad",
  unknown: "Unknown",
};

const STATE_TONE: Record<DevState, string> = {
  holding: "bg-up/12 text-up ring-up/25",
  buying: "bg-up/12 text-up ring-up/25",
  selling: "bg-down/15 text-down ring-down/35",
  moved: "bg-down/15 text-down ring-down/35",
  "sold-out": "bg-down/10 text-down ring-down/25",
  launchpad: "bg-chip/60 text-muted ring-line",
  unknown: "bg-chip/60 text-faint ring-line",
};

const TAG_TONE: Partial<Record<HolderTag, string>> = {
  dev: "bg-hot/15 text-hot ring-hot/30",
  bundle: "bg-down/12 text-down ring-down/25",
  sniper: "bg-down/12 text-down ring-down/25",
  "dev-funded": "bg-down/12 text-down ring-down/25",
  linked: "bg-down/12 text-down ring-down/25",
  insider: "bg-down/12 text-down ring-down/25",
  new: "bg-up/12 text-up ring-up/25",
};

const MOVE_TEXT: Record<DevActivity["kind"], string> = { sell: "Sold", transfer: "Sent", buy: "Bought", burn: "Burned" };

const pct = (value: number) => (value >= 10 ? `${value.toFixed(0)}%` : value >= 1 ? `${value.toFixed(1)}%` : `${value.toFixed(2)}%`);
const signed = (value: number) => `${value > 0 ? "+" : "−"}${pct(Math.abs(value))}`;
const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

function accountUrl(chain: string, address: string) {
  return (chainMeta(chain) ?? chainMeta("solana"))!.explorer.account(address);
}

export function HoldersCard({ token, onOpenWallet }: { token: { chain: string; address: string; symbol: string }; onOpenWallet?: (address: string) => void }) {
  const { board, loading, error, updatedAt } = useHolders(token.chain, token.address, HOLDERS_MS);
  const [all, setAll] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 10_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => setAll(false), [token.address]);
  if (!hasHolders(token.chain)) return null;

  return (
    <section aria-label="Top holders" className="mx-3 mt-3 rounded-xl border border-line/70 bg-raise/50 p-3" data-find="holders">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-chip text-hot">
            <Users className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="eyebrow">Holders</p>
            <p className="truncate text-sm font-semibold">Top holders &amp; dev</p>
          </div>
        </div>
        <div className="text-right text-[0.6875rem]">
          {board?.totalHolders != null ? <p className="font-semibold tabular-nums text-fg">{board.totalHolders.toLocaleString()} holders</p> : null}
          {board ? (
            <p className="inline-flex items-center gap-1 text-faint">
              <span aria-hidden className={cn("size-1.5 rounded-full", board.source === "chain" ? "live-dot bg-up" : "bg-hot")} />
              {board.source === "chain" ? "live" : "from report"} · {agoText(Date.now() - Math.min(updatedAt ?? board.checkedAt, Date.now()))}
            </p>
          ) : null}
        </div>
      </div>
      {board ? <Board board={board} all={all} onAll={() => setAll((on) => !on)} onOpenWallet={onOpenWallet} /> : (
        <p className="mt-2.5 text-xs text-muted">{loading ? "Reading the top holders on chain…" : (error ?? "No holder data for this coin yet.")}</p>
      )}
    </section>
  );
}

function Board({ board, all, onAll, onOpenWallet }: { board: HolderBoard; all: boolean; onAll: () => void; onOpenWallet?: (address: string) => void }) {
  const read = readBoard(board);
  const flags = read.flags.filter((flag) => !flag.startsWith("Dev "));
  const rows = all ? board.rows : board.rows.slice(0, 10);
  const label = board.window > 0 ? windowText(board.window) : null;
  return (
    <>
      <DevBox board={board} onOpenWallet={onOpenWallet} />
      <Concentration read={read} />
      {flags.length > 0 || read.notes.length > 0 ? (
        <div className="mt-2 space-y-1">
          {flags.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {flags.map((flag) => (
                <span key={flag} className="inline-flex items-center rounded-full bg-down/10 px-2 py-0.5 text-[0.6875rem] font-medium text-down ring-1 ring-inset ring-down/20">
                  {flag}
                </span>
              ))}
            </div>
          ) : null}
          {read.notes.map((note) => (
            <p key={note} className="text-[0.6875rem] text-muted">
              {note}
            </p>
          ))}
        </div>
      ) : null}
      <table className="mt-2.5 w-full table-fixed text-[0.6875rem]">
        <caption className="sr-only">Biggest holders by share of supply</caption>
        <thead>
          <tr className="text-left text-faint">
            <th scope="col" className="w-5 pb-1 font-medium">#</th>
            <th scope="col" className="pb-1 font-medium">Wallet</th>
            <th scope="col" className="w-[4.5rem] pb-1 text-right font-medium">Share</th>
            <th scope="col" className="w-14 pb-1 text-right font-medium" title={label ? `Bought or sold in the last ${label}` : "Shows once the board has history"}>
              {label ? (label === "hour" ? "1h" : label.replace(" min", "m")) : "1h"}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <HolderLine key={row.address} row={row} rank={i + 1} chain={board.chain} top={board.rows[0]?.pct ?? 1} onOpenWallet={onOpenWallet} />
          ))}
        </tbody>
      </table>
      {board.rows.length > 10 ? (
        <button type="button" onClick={onAll} className="tap mt-1 text-[0.6875rem] font-medium text-muted underline-offset-2 hover:text-fg hover:underline">
          {all ? "Show top 10" : `Show all ${board.rows.length}`}
        </button>
      ) : null}
      <p className="mt-1.5 text-[0.6875rem] leading-snug text-faint">
        % of total supply.{" "}
        {board.chain === "solana"
          ? "The 20 biggest token accounts, read on chain, grouped by wallet."
          : "Top holders from GoPlus, balances re-read on chain."}{" "}
        {label ? `Change over the last ${label}.` : "Buys and sells per wallet show after a few minutes of history."}
      </p>
    </>
  );
}

function DevBox({ board, onOpenWallet }: { board: HolderBoard; onOpenWallet?: (address: string) => void }) {
  const dev = board.dev;
  const moves = dev.moves.slice(0, 4);
  const bad = dev.state === "selling" || dev.state === "moved";
  const top = Math.max(dev.startPct ?? 0, dev.nowPct ?? 0, 0.0001);
  return (
    <div className={cn("mt-2.5 rounded-lg border px-2.5 py-2 text-[0.6875rem]", bad ? "border-down/40 bg-down/[0.06]" : "border-line/60 bg-bg/30")}>
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5">
          <span className="font-semibold text-fg">Dev wallet</span>
          {dev.address && dev.state !== "launchpad" ? (
            <a className="truncate font-mono text-muted underline-offset-2 hover:text-fg hover:underline" href={accountUrl(board.chain, dev.address)} target="_blank" rel="noreferrer" title={`Open on ${explorerName(board.chain)}`}>
              {short(dev.address)}
            </a>
          ) : null}
        </p>
        <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-semibold ring-1 ring-inset", STATE_TONE[dev.state])}>
          {bad ? <span aria-hidden className="live-dot size-1.5 rounded-full bg-down" /> : null}
          {STATE_TEXT[dev.state]}
        </span>
      </div>
      <p className={cn("mt-1", bad ? "text-down" : "text-muted")}>{dev.headline}</p>
      {dev.nowPct != null && dev.startPct != null && dev.startPct >= 0.05 ? (
        <div className="mt-1.5">
          <div className="relative h-1 overflow-hidden rounded-full bg-chip">
            <div className="absolute inset-y-0 left-0 rounded-full bg-line" style={{ width: `${(dev.startPct / top) * 100}%` }} />
            <div className={cn("absolute inset-y-0 left-0 rounded-full", bad || dev.state === "sold-out" ? "bg-down" : "bg-hot")} style={{ width: `${(dev.nowPct / top) * 100}%` }} />
          </div>
          <p className="mt-0.5 flex justify-between text-faint tabular-nums">
            <span>holds {pct(dev.nowPct)} now</span>
            <span>had up to {pct(dev.startPct)}</span>
          </p>
        </div>
      ) : null}
      {moves.length > 0 ? (
        <ul className="mt-1.5 space-y-0.5 border-t border-line/50 pt-1.5">
          {moves.map((move) => (
            <li key={move.sig} className="flex items-center justify-between gap-2">
              <a
                href={explorerTx(board.chain, move.sig)}
                target="_blank"
                rel="noreferrer"
                className={cn("truncate underline-offset-2 hover:underline", move.kind === "buy" ? "text-up" : move.kind === "burn" ? "text-muted" : "text-down")}
              >
                {MOVE_TEXT[move.kind]} {pct(move.pct)}
                {move.native ? ` · ${move.native.toFixed(2)} ${chainMeta(board.chain)?.native ?? ""}` : ""}
                {move.kind === "transfer" && move.to ? ` → ${short(move.to)}` : ""}
              </a>
              <span className="shrink-0 tabular-nums text-faint">{move.at ? agoText(Date.now() - move.at) : ""}</span>
            </li>
          ))}
        </ul>
      ) : dev.address && dev.state !== "launchpad" && dev.state !== "unknown" ? (
        <p className="mt-1 text-faint">No dev sells or transfers seen{board.chain === "solana" ? "" : " in the last hour"}.</p>
      ) : null}
      {dev.address && board.chain === "solana" && onOpenWallet && dev.state !== "launchpad" ? (
        <button type="button" onClick={() => onOpenWallet(dev.address as string)} className="tap mt-1 font-medium text-hot underline-offset-2 hover:underline">
          Follow the dev in the wallet tracker
        </button>
      ) : null}
    </div>
  );
}

/** One bar: top 10 traders (insiders in red inside it), pools / burns / exchanges, and everyone else. */
function Concentration({ read }: { read: ReturnType<typeof readBoard> }) {
  const top = Math.min(100, read.top10Pct);
  const insider = Math.min(top, read.insiderPct);
  const parked = Math.min(100 - top, read.parkedPct);
  const tone = top >= 50 ? "text-down" : top >= 30 ? "text-hot" : "text-up";
  return (
    <div className="mt-2.5 text-[0.6875rem]">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-muted">Top 10 traders hold</span>
        <span className={cn("text-sm font-semibold tabular-nums", tone)}>{pct(top)}</span>
      </div>
      <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-chip" role="img" aria-label={`Top 10 traders ${pct(top)}, insiders ${pct(insider)}, pools and burns ${pct(parked)}`}>
        <div className="h-full bg-down" style={{ width: `${insider}%` }} />
        <div className="h-full bg-hot" style={{ width: `${top - insider}%` }} />
        <div className="h-full bg-faint/45" style={{ width: `${parked}%` }} />
      </div>
      <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-faint">
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="size-1.5 rounded-full bg-down" />
          Insiders {pct(read.insiderPct)}
          {read.insiders > 0 ? ` (${read.insiders})` : ""}
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="size-1.5 rounded-full bg-hot" />
          Other top 10
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="size-1.5 rounded-full bg-faint/45" />
          Pools, burns, exchanges {pct(read.parkedPct)}
        </span>
      </p>
    </div>
  );
}

function HolderLine({ row, rank, chain, top, onOpenWallet }: { row: HolderRow; rank: number; chain: string; top: number; onOpenWallet?: (address: string) => void }) {
  const canTrack = chain === "solana" && row.person && onOpenWallet;
  return (
    <tr className={cn("border-t border-line/40 align-middle", !row.person && "text-faint")}>
      <td className="py-1 tabular-nums text-faint">{rank}</td>
      <td className="min-w-0 py-1 pr-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {canTrack ? (
            <button type="button" onClick={() => onOpenWallet(row.address)} className="font-mono text-muted underline-offset-2 hover:text-fg hover:underline" title="Open in the wallet tracker">
              {short(row.address)}
            </button>
          ) : (
            <a href={accountUrl(chain, row.address)} target="_blank" rel="noreferrer" className="font-mono text-muted underline-offset-2 hover:text-fg hover:underline" title={row.name ?? `Open on ${explorerName(chain)}`}>
              {short(row.address)}
            </a>
          )}
          {row.tags.map((tag) => (
            <span key={tag} className={cn("rounded px-1 text-[0.625rem] font-semibold ring-1 ring-inset", TAG_TONE[tag] ?? "bg-chip/60 text-faint ring-line")} title={tag === "pool" && row.name ? row.name : undefined}>
              {tag === "exchange" && row.name ? row.name.split(/[\s:]/)[0] : TAG_TEXT[tag]}
            </span>
          ))}
        </div>
      </td>
      <td className="py-1 text-right tabular-nums">
        <span className={cn("font-semibold", row.person ? "text-fg" : "text-faint")}>{pct(row.pct)}</span>
        <div className="ml-auto mt-0.5 h-0.5 w-full overflow-hidden rounded-full bg-chip">
          <div className={cn("ml-auto h-full rounded-full", row.person ? (row.tags.some((tag) => TAG_TONE[tag]?.includes("down")) ? "bg-down" : "bg-hot") : "bg-line")} style={{ width: `${Math.min(100, (row.pct / Math.max(top, 0.0001)) * 100)}%` }} />
        </div>
      </td>
      <td className={cn("py-1 text-right tabular-nums", row.change == null || Math.abs(row.change) < 0.01 ? "text-faint" : row.change > 0 ? "text-up" : "text-down")}>
        {row.change == null ? "—" : Math.abs(row.change) < 0.01 ? "0" : signed(row.change)}
      </td>
    </tr>
  );
}
