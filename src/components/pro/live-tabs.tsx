import { useEffect, useMemo, useState, type ReactNode } from "react";
import { HoldersCard } from "@/components/holders-card";
import { chip, Row, Tabs } from "@/components/pro/pro-parts";
import type { ChartPosition } from "@/components/coin-chart";
import { packBubbles } from "@/lib/bubble-core";
import { explorerTx } from "@/lib/chains";
import { TAG_TEXT, type HolderBoard } from "@/lib/holders-core";
import type { Token } from "@/lib/market";
import type { Tape } from "@/lib/pool-tape";
import { FLOW_WINDOWS, passesTape, TAPE_FILTERS, TAPE_TAGS, tapeFlow, tapeTags, type TapeFilter, type TapeRow, type TapeTag, type TapeWho } from "@/lib/pro-tape-core";
import { cn, money, pnl, price, shortAddr } from "@/lib/utils";

export type LiveTab = "tape" | "holders" | "mine";

const TAG_TONE: Record<TapeTag, string> = {
  you: "bg-hot/20 text-hot",
  dev: "bg-down/20 text-down",
  insider: "bg-down/10 text-down",
  sniper: "bg-[#f0b429]/20 text-[color-mix(in_srgb,#f0b429_65%,var(--color-fg))]",
  whale: "bg-[#5aa9ff]/20 text-[color-mix(in_srgb,#5aa9ff_65%,var(--color-fg))]",
};
const MIN_SIZES = [0, 100, 1_000, 5_000];

export function LiveTabs({
  token,
  tab,
  onTab,
  tape,
  who,
  solUsd,
  board,
  clusters,
  positions,
  realized,
  onWallet,
  children,
}: {
  token: Token;
  tab: LiveTab;
  onTab: (tab: LiveTab) => void;
  tape: Tape;
  who: TapeWho;
  solUsd: number;
  board: HolderBoard | null;
  /** Wallets that share a funder: wallet to group number. */
  clusters: Map<string, number>;
  positions: ChartPosition[];
  realized: number;
  onWallet: (address: string) => void;
  /** The open orders list. */
  children: ReactNode;
}) {
  return (
    <section aria-label="Live data" className="flex min-h-0 flex-1 flex-col bg-panel">
      <Tabs
        label="Live data"
        fit
        value={tab}
        onChange={onTab}
        tabs={[
          { id: "tape", label: "Buys & sells" },
          { id: "holders", label: "Holders & bubble map" },
          { id: "mine", label: "My position & orders" },
        ]}
      />
      <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto">
        {tab === "tape" ? (
          <TapeTab token={token} tape={tape} who={who} solUsd={solUsd} onWallet={onWallet} />
        ) : tab === "holders" ? (
          <div className="grid gap-3 p-3 lg:grid-cols-2">
            <BubbleMap board={board} clusters={clusters} onWallet={onWallet} />
            <HoldersCard token={token} onOpenWallet={token.chain === "solana" ? onWallet : undefined} />
          </div>
        ) : (
          <MineTab token={token} positions={positions} realized={realized}>
            {children}
          </MineTab>
        )}
      </div>
    </section>
  );
}

type TapeLook = "list" | "split";
type Shown = { row: TapeRow; tags: TapeTag[] };

function TapeTab({ token, tape, who, solUsd, onWallet }: { token: Token; tape: Tape; who: TapeWho; solUsd: number; onWallet: (address: string) => void }) {
  const [filter, setFilter] = useState<TapeFilter>("all");
  const [min, setMin] = useState(0);
  const [inSol, setInSol] = useState(false);
  const [look, setLook] = useState<TapeLook>("list");
  const [span, setSpan] = useState(1);
  // The list holds still under the mouse, so a wallet or link can be clicked while swaps pour in.
  const [held, setHeld] = useState<TapeRow[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  const list = held ?? tape.rows;
  const rows = useMemo(() => list.map((row) => ({ row, tags: tapeTags(row, who, token.liquidity) })), [list, who, token.liquidity]);
  const shown = rows.filter(({ row, tags }) => passesTape(row, tags, filter, min));
  const newest = held?.[0]?.at ?? 0;
  const missed = held ? tape.rows.filter((row) => row.at > newest).length : 0;
  const spec = FLOW_WINDOWS[span];
  // The first read is the pool's latest 300 swaps, so a shorter list is everything from the last day.
  const flow = tapeFlow(tape.rows, spec.ms, now, tape.at != null && tape.rows.length < 300);
  const supply = token.price > 0 ? token.marketCap / token.price : 0;
  const solana = token.chain === "solana";
  // Bars are on a square-root scale, so one whale doesn't hide every other size.
  const biggest = Math.sqrt(Math.max(1, ...shown.slice(0, 150).map(({ row }) => row.usd)));
  const size = (row: TapeRow) => (inSol && solana && solUsd > 0 ? `${(row.usd / solUsd).toFixed(2)} SOL` : money(row.usd));
  const mc = (row: TapeRow) => (supply > 0 ? money(row.price * supply) : price(row.price));
  const shared = { now, chain: token.chain, biggest, size, mc, onWallet: solana ? onWallet : undefined };
  return (
    <>
      <div className="sticky top-0 z-10 border-b border-line bg-panel px-2 py-1.5">
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
          {TAPE_FILTERS.map((item) => (
            <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={chip(filter === item.id, "shrink-0")}>
              {item.label}
            </button>
          ))}
          <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />
          {MIN_SIZES.map((usd) => (
            <button key={usd} type="button" aria-pressed={min === usd} onClick={() => setMin(usd)} className={chip(min === usd, "shrink-0")}>
              {usd ? `${money(usd).replace(".00", "")}+` : "Any size"}
            </button>
          ))}
          <span className="ml-auto flex shrink-0 gap-1 pl-2">
            <button type="button" aria-pressed={look === "split"} title="Buys on the left, sells on the right" onClick={() => setLook(look === "split" ? "list" : "split")} className={chip(look === "split")}>
              Side by side
            </button>
            {solana && solUsd > 0 ? (
              <button type="button" aria-pressed={inSol} onClick={() => setInSol((on) => !on)} className={chip(inSol)}>
                In SOL
              </button>
            ) : null}
          </span>
        </div>
        {tape.rows.length ? (
          <div className="mt-1 flex items-center gap-2 text-[0.6875rem] tabular-nums text-faint">
            <button type="button" title="Change how far back this adds up" onClick={() => setSpan((span + 1) % FLOW_WINDOWS.length)} className="h-5 shrink-0 rounded bg-raise px-1.5 font-semibold text-muted hover:text-fg">
              Last {spec.label}
            </button>
            {flow.buys + flow.sells ? (
              <>
                <span className="text-up">
                  {flow.full ? "" : "over "}
                  {money(flow.buy)} <span className="max-sm:hidden">from {flow.buyers} {flow.buyers === 1 ? "buyer" : "buyers"}</span>
                </span>
                <span aria-hidden className="flex h-1 min-w-10 flex-1 overflow-hidden rounded-full bg-down">
                  <span className="bg-up" style={{ width: `${flow.share * 100}%` }} />
                </span>
                <span className="text-down">
                  {flow.full ? "" : "over "}
                  {money(flow.sell)} <span className="max-sm:hidden">from {flow.sellers} {flow.sellers === 1 ? "seller" : "sellers"}</span>
                </span>
              </>
            ) : (
              <span className="flex-1">No swaps</span>
            )}
            <span className="flex shrink-0 items-center gap-1.5 border-l border-line pl-2">
              <span aria-hidden className={cn("size-1.5 rounded-full", held ? "bg-hot" : tape.live ? "bg-up" : "bg-faint")} />
              {held ? `Held${missed ? `, ${missed} new` : ""}` : tape.live ? "Live" : tape.failed ? "Retrying" : "Every 10s"}
            </span>
          </div>
        ) : null}
      </div>
      {shown.length ? (
        <div onPointerEnter={(event) => event.pointerType === "mouse" && setHeld(tape.rows)} onPointerLeave={() => setHeld(null)}>
          {look === "split" ? (
            <div className="grid grid-cols-2 divide-x divide-line">
              <SideList side="buy" rows={shown} {...shared} />
              <SideList side="sell" rows={shown} {...shared} />
            </div>
          ) : (
            <table className="w-full text-xs tabular-nums">
              <thead className="text-left text-[0.6875rem] text-faint">
                <tr>
                  <th className="py-1 pl-3 font-normal">Age</th>
                  <th className="font-normal">Side</th>
                  <th className="text-right font-normal">Value</th>
                  <th className="hidden text-right font-normal sm:table-cell">Tokens</th>
                  <th className="text-right font-normal">MC</th>
                  <th className="py-1 pr-3 pl-3 font-normal">Wallet</th>
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 150).map(({ row, tags }) => (
                  <tr key={row.id} className={cn("border-t border-line/50 hover:bg-raise", tags.includes("dev") && row.side === "sell" && "bg-down/10", isNew(row) && (row.side === "buy" ? "tape-buy" : "tape-sell"))}>
                    <td className="py-1 pl-3 text-faint">
                      <When row={row} chain={token.chain} now={now} />
                    </td>
                    <td className={cn("font-medium", row.side === "buy" ? "text-up" : "text-down")}>{row.side === "buy" ? "Buy" : "Sell"}</td>
                    <td className={cn("relative text-right font-medium", row.side === "buy" ? "text-up" : "text-down")}>
                      <span aria-hidden className={cn("absolute inset-y-0.5 right-0 -mr-1.5 rounded-sm opacity-15", row.side === "buy" ? "bg-up" : "bg-down")} style={{ width: `${(Math.sqrt(row.usd) / biggest) * 100}%` }} />
                      {size(row)}
                    </td>
                    <td className="hidden text-right text-muted sm:table-cell">{compact(row.amount)}</td>
                    <td className="text-right text-muted">{mc(row)}</td>
                    <td className="py-1 pr-3 pl-3">
                      <Who row={row} tags={tags} onWallet={shared.onWallet} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <p className="p-4 text-center text-xs text-muted">{tape.rows.length ? "No swaps match those filters." : tape.failed ? "The swap feed isn't answering. Trying again…" : tape.at ? "No swaps in the last 24 hours." : token.pair && token.chain !== "paper" ? "Loading swaps…" : "This coin has no public swap feed."}</p>
      )}
    </>
  );
}

/** Came in on the live socket just now, so it gets a brief wash of colour. */
const isNew = (row: TapeRow) => row.id.startsWith("live:") && Date.now() - row.at < 5_000;

function When({ row, chain, now }: { row: TapeRow; chain: string; now: number }) {
  const href = explorerTx(chain, row.tx);
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" title={new Date(row.at).toLocaleTimeString()} className="hover:text-fg hover:underline">
      {age(row.at, now)}
    </a>
  ) : (
    age(row.at, now)
  );
}

function Who({ row, tags, onWallet }: Shown & { onWallet?: (address: string) => void }) {
  return (
    <span className="flex items-center gap-1">
      {onWallet ? (
        <button type="button" onClick={() => onWallet(row.wallet)} className="text-muted hover:text-fg hover:underline">
          {shortAddr(row.wallet)}
        </button>
      ) : (
        <span className="text-muted">{shortAddr(row.wallet)}</span>
      )}
      {tags.map((tag) => (
        <span key={tag} className={cn("rounded px-1 text-[0.625rem] font-bold", TAG_TONE[tag])}>
          {TAPE_TAGS[tag]}
        </span>
      ))}
    </span>
  );
}

function SideList({ side, rows, now, chain, biggest, size, mc, onWallet }: { side: TapeRow["side"]; rows: Shown[]; now: number; chain: string; biggest: number; size: (row: TapeRow) => string; mc: (row: TapeRow) => string; onWallet?: (address: string) => void }) {
  const own = rows.filter(({ row }) => row.side === side).slice(0, 100);
  return (
    <section aria-label={side === "buy" ? "Buys" : "Sells"} className="min-w-0 text-xs tabular-nums">
      <h3 className={cn("px-3 py-1 text-[0.6875rem] font-semibold", side === "buy" ? "text-up" : "text-down")}>{side === "buy" ? "Buys" : "Sells"}</h3>
      <ul>
        {own.map(({ row, tags }) => (
          <li key={row.id} className={cn("relative flex items-center gap-3 border-t border-line/50 px-3 py-1 hover:bg-raise", isNew(row) && (side === "buy" ? "tape-buy" : "tape-sell"))}>
            <span aria-hidden className={cn("pointer-events-none absolute inset-y-0.5 left-0 rounded-r-sm opacity-15", side === "buy" ? "bg-up" : "bg-down")} style={{ width: `${(Math.sqrt(row.usd) / biggest) * 100}%` }} />
            <span className="w-7 shrink-0 text-faint">
              <When row={row} chain={chain} now={now} />
            </span>
            <span className={cn("font-medium", side === "buy" ? "text-up" : "text-down")}>{size(row)}</span>
            <span className="ml-auto text-muted max-sm:hidden">{mc(row)}</span>
            <span className="max-md:hidden">
              <Who row={row} tags={tags} onWallet={onWallet} />
            </span>
          </li>
        ))}
      </ul>
      {own.length ? null : <p className="px-3 py-2 text-faint">None yet.</p>}
    </section>
  );
}

function age(at: number, now: number) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 60 ? `${s}s` : s < 3_600 ? `${Math.floor(s / 60)}m` : s < 86_400 ? `${Math.floor(s / 3_600)}h` : `${Math.floor(s / 86_400)}d`;
}

const compact = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : n.toPrecision(3));

const GROUPS = ["#f0b429", "#b58cff", "#5aa9ff", "#ff8a5c"];

/** Top holders as circles sized by share. Wallets with one funder, and the dev's own circle, share a colour. */
function BubbleMap({ board, clusters, onWallet }: { board: HolderBoard | null; clusters: Map<string, number>; onWallet: (address: string) => void }) {
  const [at, setAt] = useState<string | null>(null);
  const rows = useMemo(() => (board?.rows ?? []).filter((row) => row.person && row.pct > 0), [board]);
  const bubbles = useMemo(() => packBubbles(rows.map((row) => ({ id: row.address, size: row.pct })), 360, 220), [rows]);
  const picked = rows.find((row) => row.address === at) ?? null;
  const groupOf = (address: string) => clusters.get(address);
  const colour = (row: (typeof rows)[number]) => (row.tags.includes("dev") || row.tags.includes("dev-funded") ? "var(--color-down)" : groupOf(row.address) != null ? GROUPS[groupOf(row.address)! % GROUPS.length] : row.tags.includes("bundle") || row.tags.includes("sniper") ? "#f0b429" : "var(--color-up)");
  const linked = rows.filter((row) => groupOf(row.address) != null || row.tags.includes("dev-funded"));
  return (
    <section aria-label="Bubble map" className="rounded border border-line p-3">
      <h3 className="text-sm font-semibold">Bubble map</h3>
      {bubbles.length ? (
        <>
          <svg viewBox="0 0 360 220" className="mt-2 h-56 w-full" role="group" aria-label="Top holders sized by share">
            {[...new Set(clusters.values())].map((group) => {
              const own = bubbles.filter((b) => groupOf(b.id) === group);
              return own.slice(1).map((b) => <line key={b.id} x1={own[0].x} y1={own[0].y} x2={b.x} y2={b.y} stroke={GROUPS[group % GROUPS.length]} strokeWidth="1.5" />);
            })}
            {bubbles.map((b) => {
              const row = rows.find((item) => item.address === b.id)!;
              return (
                <g key={b.id} role="button" tabIndex={0} aria-label={`${shortAddr(b.id)}, ${row.pct.toFixed(1)}%${row.tags.length ? `, ${row.tags.map((tag) => TAG_TEXT[tag]).join(", ")}` : ""}`} onMouseEnter={() => setAt(b.id)} onFocus={() => setAt(b.id)} onClick={() => setAt(b.id)} className="cursor-pointer outline-none">
                  <circle cx={b.x} cy={b.y} r={b.r} fill={colour(row)} fillOpacity={at === b.id ? 0.5 : 0.22} stroke={colour(row)} strokeWidth={at === b.id ? 2 : 1} />
                  {b.r > 13 ? (
                    <text x={b.x} y={b.y} textAnchor="middle" dominantBaseline="central" fontSize="10" fontWeight="600" fill="var(--color-fg)">
                      {row.pct.toFixed(1)}%
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
          <p className="min-h-8 text-xs text-muted" aria-live="polite">
            {picked ? (
              <>
                {board?.chain === "solana" ? (
                  <button type="button" className="underline hover:text-fg" onClick={() => onWallet(picked.address)}>
                    {shortAddr(picked.address)}
                  </button>
                ) : (
                  shortAddr(picked.address)
                )}{" "}
                holds {picked.pct.toFixed(2)}%{picked.tags.length ? `, ${picked.tags.map((tag) => TAG_TEXT[tag].toLowerCase()).join(", ")}` : ""}
                {groupOf(picked.address) != null ? ". Joined wallets got their first SOL from the same place." : ""}
              </>
            ) : linked.length ? (
              `${linked.length} of these wallets look linked and hold ${linked.reduce((sum, row) => sum + row.pct, 0).toFixed(1)}% together.`
            ) : (
              "No linked wallets found among the top holders. Red is the dev, yellow bought in the first seconds."
            )}
          </p>
        </>
      ) : (
        <p className="py-8 text-center text-xs text-muted">{board ? "No wallet holders to draw yet." : "Reading the top holders…"}</p>
      )}
    </section>
  );
}

function MineTab({ token, positions, realized, children }: { token: Token; positions: ChartPosition[]; realized: number; children: ReactNode }) {
  const supply = token.price > 0 ? token.marketCap / token.price : 0;
  return (
    <div>
      {positions.length ? (
        <div className={cn("grid gap-px border-b border-line bg-line", positions.length > 1 && "sm:grid-cols-2")}>
          {positions.map((row) => {
            const value = row.qty * token.price;
            const open = value - row.cost;
            return (
              <div key={row.source} className="space-y-1 bg-panel p-3">
                <p className="flex items-baseline justify-between text-sm font-semibold">
                  {row.source === "paper" ? "Paper" : "Wallet"}
                  <span className={cn("tabular-nums", open >= 0 ? "text-up" : "text-down")}>
                    {pnl(open)} ({row.cost > 0 ? `${((open / row.cost) * 100).toFixed(1)}%` : "—"})
                  </span>
                </p>
                <Row label="Worth now">{money(value)}</Row>
                <Row label="Average entry">
                  {row.approx ? "about " : ""}
                  {supply > 0 ? `${money(row.entry * supply)} MC` : price(row.entry)}
                </Row>
                <Row label="Tokens left">{compact(row.qty)}</Row>
                {row.source === "paper" ? <Row label="Already taken">{pnl(realized)}</Row> : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="border-b border-line p-3 text-xs text-muted">
          You don't hold any {token.symbol}.{realized ? ` Closed paper trades on it made ${pnl(realized)}.` : ""}
        </p>
      )}
      {children}
    </div>
  );
}
