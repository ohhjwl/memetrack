import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { Briefcase, CandlestickChart, PanelLeftOpen, PanelRightOpen, Radio, Rss, Zap } from "lucide-react";
import type { ChartOrderLine, ChartPosition, ChartTrade } from "@/components/coin-chart";
import { AlphaRail, type RailCoin } from "@/components/pro/alpha-rail";
import { ExecutionPanel, type ExecProps, type ExecTab } from "@/components/pro/execution-panel";
import { LiveTabs, type LiveTab } from "@/components/pro/live-tabs";
import { ProChart, type ProMark } from "@/components/pro/pro-chart";
import { chip } from "@/components/pro/pro-parts";
import { TokenBar } from "@/components/pro/token-bar";
import { bucketStart, frameSpec, type FrameId } from "@/lib/chart-core";
import { sizeWithin, tradeDepth } from "@/lib/coin-detail-core";
import { gridCells, LOWER_PANES, swapCell, type ChartGrid, type ProPrefs } from "@/lib/desk-mode-core";
import { HOLDERS_MS, useHolders } from "@/lib/holders";
import { readBoard } from "@/lib/holders-core";
import { useLaunchCheck } from "@/lib/launch-check";
import { loadPairLive, loadTokensByIds, type RugReport, type Token } from "@/lib/market";
import { usePoolTape } from "@/lib/pool-tape";
import { volumeDelta, type TapeWho } from "@/lib/pro-tape-core";
import { bondingEstimate } from "@/lib/pulse";
import { LIVE_MS, useRugWatch } from "@/lib/rug-watch";
import { readFunding } from "@/lib/rug-watch-core";
import { cn, money } from "@/lib/utils";

const PRICE_MS = 4_000;
const SIDE_MS = 8_000;
type Pane = "chart" | "trade" | "tape" | "feed";
type ExecShared = Omit<ExecProps, "token" | "tab" | "onTab" | "fill" | "onFill" | "jito">;

export type ProTerminalProps = {
  token: Token | null;
  tokens: Token[];
  prefs: ProPrefs;
  onPrefs: (patch: Partial<ProPrefs>) => void;
  /** Null only while there's no coin to trade yet. */
  exec: ExecShared | null;
  rug: RugReport | null;
  rugLoading: boolean;
  starred: boolean;
  trades: ChartTrade[];
  positions: ChartPosition[];
  orders: ChartOrderLine[];
  realized: number;
  myWallets: string[];
  ordersPanel: ReactNode;
  onStar: () => void;
  onCopy: (address: string) => void;
  onOpen: (coin: RailCoin) => void;
  onOpenToken: (token: Token) => void;
  onQuickBuy: (coin: RailCoin) => void;
  onSearch: (text: string) => void;
  onLive: (token: Token) => void;
  onWallet: (address: string) => void;
  onPortfolio: () => void;
};

const GRIDS: { id: ChartGrid; label: string }[] = [
  { id: 1, label: "1x1" },
  { id: 2, label: "1x2" },
  { id: 4, label: "2x2" },
];

/** Fresh prices for the open coin and the coins in the other chart cells. */
function usePrices(token: Token | null, sideIds: string, tokens: Token[], onLive: (token: Token) => void) {
  const [side, setSide] = useState<Record<string, Token>>({});
  const { chain = "", pair = "", address = "" } = token ?? {};
  useEffect(() => {
    if (!pair) return;
    let stop = false;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      loadPairLive(chain, pair).then(
        (fresh) => !stop && fresh && fresh.address === address && fresh.price > 0 && onLive(fresh),
        () => undefined,
      );
    }, PRICE_MS);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chain, pair, address]);
  useEffect(() => {
    if (!sideIds) return;
    let stop = false;
    const tick = () => {
      if (document.visibilityState === "hidden") return;
      loadTokensByIds(sideIds.split(",")).then(
        (rows) => !stop && rows.length && setSide((cur) => ({ ...cur, ...Object.fromEntries(rows.map((row) => [row.id, row])) })),
        () => undefined,
      );
    };
    tick();
    const timer = window.setInterval(tick, SIDE_MS);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [sideIds]);
  return (id: string) => side[id] ?? tokens.find((row) => row.id === id) ?? null;
}

/**
 * Pro Mode's trading screen. It shares every trade, order and wallet function with Lite: this file
 * only lays the panes out and joins the live data (tape, holders, dev moves) for the open coin.
 */
export function ProTerminal(props: ProTerminalProps) {
  const { token, tokens, prefs, onPrefs, exec } = props;
  const [pane, setPane] = useState<Pane>("chart");
  const [liveTab, setLiveTab] = useState<LiveTab>("tape");
  const [execTab, setExecTab] = useState<ExecTab>("market");
  const [sideFrame, setSideFrame] = useState<FrameId>("5m");
  // Between tablet and wide desktop there isn't room for three columns, so the feed starts closed there.
  const [narrowRail, setNarrowRail] = useState(false);

  const solana = token?.chain === "solana";
  const mint = solana ? token!.address : null;
  const tape = usePoolTape(token);
  const { board, loading: boardLoading } = useHolders(token?.chain ?? "", token?.address ?? null, HOLDERS_MS);
  const { check } = useLaunchCheck(mint, true);
  const watch = useRugWatch(mint, LIVE_MS).watch;
  const scan = check?.scan ?? null;

  const cells = token ? gridCells(token.id, prefs.cells, tokens.map((row) => row.id), prefs.grid) : [];
  const sideOf = usePrices(token, cells.slice(1).join(","), tokens, props.onLive);

  const funding = useMemo(() => readFunding(watch?.funding ?? null, watch?.deployer ?? null, watch?.holdings ?? {}), [watch]);
  const who = useMemo<TapeWho>(
    () => ({
      dev: watch?.deployer ?? scan?.deployer ?? null,
      insiders: new Set([...(scan?.bundle ?? []).map((row) => row.owner), ...funding.devFunded]),
      snipers: new Set((scan?.snipers ?? []).map((row) => row.owner)),
      mine: new Set(props.myWallets),
    }),
    [watch?.deployer, scan, funding, props.myWallets],
  );
  const clusters = useMemo(() => new Map(funding.clusters.flatMap((group, i) => group.owners.map((owner) => [owner, i] as const))), [funding]);
  const marks = useMemo<ProMark[]>(() => {
    const out: ProMark[] = (watch?.dev.moves ?? []).filter((move) => move.kind === "sell" && move.at).map((move) => ({ id: move.sig, at: move.at!, kind: "dev-sell", text: `Dev sold ${move.pct.toFixed(1)}%` }));
    if (scan?.openAt && scan.snipers.length) out.push({ id: "snipers", at: scan.openAt, kind: "sniper", text: `${scan.snipers.length} snipers` });
    for (const row of tape.rows) if (row.side === "buy" && who.snipers.has(row.wallet) && out.length < 30) out.push({ id: row.id, at: row.at, kind: "sniper", text: "Sniper buy" });
    return out;
  }, [watch, scan, tape.rows, who]);
  const delta = useMemo(() => {
    const spec = frameSpec(prefs.frame);
    return volumeDelta(tape.rows, (seconds) => bucketStart(seconds, spec));
  }, [tape.rows, prefs.frame]);

  const railButton = (
    <button
      type="button"
      onClick={() => {
        if (window.matchMedia("(min-width: 1280px)").matches) onPrefs({ rail: true });
        else setNarrowRail(true);
      }}
      className={cn("tap hidden h-7 shrink-0 items-center gap-1 rounded-md bg-raise px-2 text-xs font-semibold text-muted hover:text-fg", !narrowRail && "lg:max-xl:flex", !prefs.rail && "xl:flex")}
    >
      {prefs.railSide === "left" ? <PanelLeftOpen aria-hidden className="size-3.5" /> : <PanelRightOpen aria-hidden className="size-3.5" />} Feed
    </button>
  );
  const rail = (
    <div className={cn("min-h-0 w-full flex-col lg:w-72 lg:shrink-0 lg:border-line", prefs.railSide === "left" ? "lg:border-r" : "lg:border-l", pane === "feed" ? "flex" : "hidden", narrowRail ? "lg:max-xl:flex" : "lg:max-xl:hidden", prefs.rail ? "xl:flex" : "xl:hidden")}>
      <AlphaRail
        tokens={tokens}
        openToken={token}
        side={prefs.railSide}
        fill={prefs.fill}
        quickUsd={prefs.quickUsd}
        quickSol={prefs.quickSol}
        signedIn={Boolean(exec?.signedIn)}
        onQuickSize={(size) => onPrefs(prefs.fill === "paper" ? { quickUsd: size } : { quickSol: size })}
        onSide={() => onPrefs({ railSide: prefs.railSide === "left" ? "right" : "left" })}
        onCollapse={() => {
          if (window.matchMedia("(min-width: 1280px)").matches) onPrefs({ rail: false });
          else setNarrowRail(false);
        }}
        onOpen={(coin) => {
          props.onOpen(coin);
          setPane("chart");
        }}
        onQuickBuy={props.onQuickBuy}
        onSearch={props.onSearch}
      />
    </div>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <h2 className="sr-only">Pro Mode terminal</h2>
      {token ? (
        <TokenBar
          token={token}
          facts={{
            top10: board ? readBoard(board).top10Pct : props.rug?.holders.length ? props.rug.holders.slice(0, 10).reduce((sum, row) => sum + row.pct, 0) : null,
            dev: watch?.dev.nowPct ?? board?.dev.nowPct ?? null,
            mintOn: props.rug?.mintOn ?? null,
            freezeOn: props.rug?.freezeOn ?? null,
            loading: props.rugLoading || boardLoading,
          }}
          starred={props.starred}
          onStar={props.onStar}
          onCopy={props.onCopy}
        />
      ) : null}
      <div className="flex min-h-0 flex-1">
        {prefs.railSide === "left" ? rail : null}
        <div className={cn("min-h-0 min-w-0 flex-1 flex-col", pane === "chart" || pane === "tape" ? "flex" : "hidden", "lg:flex")}>
          {token ? (
            <>
              <div className={cn("min-h-0 min-w-0 flex-col", prefs.grid === 4 ? "flex-[5]" : "flex-[3]", pane === "chart" ? "flex" : "hidden", "lg:flex")}>
                <div className="no-scrollbar flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-panel px-2">
                  {prefs.railSide === "left" ? railButton : null}
                  <div role="group" aria-label="Chart grid" className="hidden shrink-0 gap-1 sm:flex">
                    {GRIDS.map((item) => (
                      <button key={item.id} type="button" aria-pressed={prefs.grid === item.id} onClick={() => onPrefs({ grid: item.id })} className={chip(prefs.grid === item.id)}>
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <span aria-hidden className="mx-1 hidden h-4 w-px shrink-0 bg-line sm:block" />
                  <div role="group" aria-label="Under the chart" className="flex shrink-0 gap-1">
                    {LOWER_PANES.map((item) => {
                      const on = prefs.lower.includes(item.id);
                      return (
                        <button key={item.id} type="button" aria-pressed={on} onClick={() => onPrefs({ lower: on ? prefs.lower.filter((id) => id !== item.id) : [...prefs.lower, item.id] })} className={cn("h-7 shrink-0 rounded-md px-2 text-xs font-semibold", on ? "bg-up/15 text-up" : "text-muted hover:bg-raise hover:text-fg")}>
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                  {prefs.railSide === "right" ? <div className="ml-auto">{railButton}</div> : null}
                </div>
                <div className={cn("grid min-h-0 flex-1 gap-px bg-line", prefs.grid === 2 ? "sm:grid-cols-2" : prefs.grid === 4 ? "sm:grid-cols-2 sm:grid-rows-2" : "")}>
                  <ProChart token={token} frame={prefs.frame} onFrame={(frame) => onPrefs({ frame })} main trades={props.trades} positions={props.positions} orders={props.orders} marks={marks} delta={delta} lower={prefs.lower} />
                  {cells.slice(1).map((id) => {
                    const row = sideOf(id);
                    return row ? (
                      <div key={id} className="hidden min-h-0 min-w-0 sm:flex sm:flex-col [&>section]:flex-1">
                        <ProChart
                          token={row}
                          frame={sideFrame}
                          onFrame={setSideFrame}
                          main={false}
                          onOpen={() => {
                            onPrefs({ cells: swapCell(cells, token.id, id) });
                            props.onOpenToken(row);
                          }}
                        />
                      </div>
                    ) : null;
                  })}
                </div>
                {prefs.lower.includes("depth") ? <DepthStrip token={token} /> : null}
              </div>
              <div className={cn("min-h-0 min-w-0 flex-[2] flex-col lg:border-t lg:border-line", pane === "tape" ? "flex" : "hidden", "lg:flex")}>
                <LiveTabs token={token} tab={liveTab} onTab={setLiveTab} tape={tape} who={who} solUsd={exec?.live.solUsd ?? 0} board={board} clusters={clusters} positions={props.positions} realized={props.realized} onWallet={props.onWallet}>
                  {props.ordersPanel}
                </LiveTabs>
              </div>
            </>
          ) : (
            <p role="status" className="m-auto p-6 text-sm text-muted">
              Loading coins…
            </p>
          )}
        </div>
        <div className={cn("min-h-0 w-full flex-col lg:w-80 lg:shrink-0 lg:border-l lg:border-line xl:w-[21rem]", pane === "trade" ? "flex" : "hidden", "lg:flex")}>
          {token && exec ? (
            <ExecutionPanel {...exec} token={token} tab={execTab} onTab={setExecTab} fill={prefs.fill} onFill={(fill) => onPrefs({ fill })} jito={{ on: prefs.jito, tip: prefs.jitoTip, onChange: onPrefs }} />
          ) : null}
        </div>
        {prefs.railSide === "right" ? rail : null}
      </div>
      <PhoneNav pane={pane} onPane={setPane} onPortfolio={props.onPortfolio} />
    </div>
  );
}

/** What different sizes would move the price, worked out from the pool. These coins have no order book. */
function DepthStrip({ token }: { token: Token }) {
  const curve = bondingEstimate(token) != null;
  const rows = curve ? [] : tradeDepth(token.liquidity, [500, 1_000, 5_000, 10_000, 25_000]);
  const top = Math.max(...rows.map((row) => row.cost), 0.0001);
  const two = curve ? null : sizeWithin(token.liquidity, 0.02);
  return (
    <section aria-label="Liquidity depth" className="shrink-0 border-t border-line bg-panel px-3 py-2">
      <p className="text-xs text-muted">
        <span className="font-semibold text-fg">Depth</span>{" "}
        {rows.length ? `estimated from the pool. ${two ? `About ${money(two)} moves the price 2%.` : ""}` : curve ? "isn't known while a coin is on its bonding curve." : "needs a pool with known liquidity."}
      </p>
      {rows.length ? (
        <ul className="mt-1.5 grid grid-cols-5 gap-2 text-[0.6875rem] tabular-nums">
          {rows.map((row) => (
            <li key={row.usd}>
              <span className="flex justify-between gap-1">
                <span className="text-muted">{money(row.usd)}</span>
                <span className={row.cost >= 0.1 ? "text-down" : "text-fg"}>{(row.cost * 100).toFixed(row.cost < 0.01 ? 2 : 1)}%</span>
              </span>
              <span aria-hidden className="mt-0.5 block h-1 overflow-hidden rounded-full bg-raise">
                <span className={cn("block h-full", row.cost >= 0.1 ? "bg-down" : "bg-up")} style={{ width: `${(row.cost / top) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

const PHONE: { id: Pane; label: string; icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }> }[] = [
  { id: "chart", label: "Chart", icon: CandlestickChart },
  { id: "tape", label: "Live", icon: Radio },
  { id: "trade", label: "Trade", icon: Zap },
  { id: "feed", label: "Feed", icon: Rss },
];

function PhoneNav({ pane, onPane, onPortfolio }: { pane: Pane; onPane: (pane: Pane) => void; onPortfolio: () => void }) {
  const item = "flex h-14 flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] font-semibold";
  return (
    <nav aria-label="Pro Mode panes" className="flex shrink-0 border-t border-line bg-panel pb-safe lg:hidden">
      {PHONE.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" aria-current={pane === id ? "page" : undefined} onClick={() => onPane(id)} className={cn(item, pane === id ? "text-up" : "text-faint")}>
          <Icon aria-hidden className="size-[18px]" />
          {label}
        </button>
      ))}
      <button type="button" onClick={onPortfolio} data-tour-target="portfolio" className={cn(item, "text-faint")}>
        <Briefcase aria-hidden className="size-[18px]" />
        Portfolio
      </button>
    </nav>
  );
}
