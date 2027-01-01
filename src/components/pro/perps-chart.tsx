import { useMemo } from "react";
import { ChartSpline, ChevronDown } from "lucide-react";
import type { ChartTrade } from "@/components/coin-chart";
import { ProChartView, type ProLine } from "@/components/pro/pro-chart";
import { Menu, MenuItem, MenuTitle } from "@/components/pro/pro-parts";
import { frameSpec, mergeLive, type FrameId } from "@/lib/chart-core";
import { LOWER_PANES, OVERLAYS, type LowerPane, type ProPrefs } from "@/lib/desk-mode-core";
import { liquidationPrice, perpPrice, type PerpBook, type PerpFill, type PerpMarket } from "@/lib/perps-core";
import { isPerpFrame, PERP_FRAMES } from "@/lib/perps-read";
import { usePerpCandles } from "@/lib/use-perps";

const FRAMES = Object.keys(PERP_FRAMES) as FrameId[];
/** The other panes need a feed of every trade, which perps don't have here. */
const PANES = LOWER_PANES.filter((item) => item.id === "rsi" || item.id === "macd");
const toggled = <T,>(list: T[], id: T) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);

/** The open perp market on the same chart as every coin, with your entry, liquidation, stops and limits drawn on it. */
export function PerpsChart({ market, book, fills, prefs, onPrefs }: { market: PerpMarket; book: PerpBook | null; fills: PerpFill[]; prefs: ProPrefs; onPrefs: (patch: Partial<ProPrefs>) => void }) {
  const { coin } = market;
  const frame = isPerpFrame(prefs.frame) ? prefs.frame : "15m";
  const { data, failed } = usePerpCandles(coin, frame);
  const candles = useMemo(() => (data ? mergeLive(data, market.mark, frameSpec(frame), Date.now() / 1000) : []), [data, market.mark, frame]);
  const lower: LowerPane[] = prefs.lower.filter((id) => PANES.some((item) => item.id === id));
  const saved = prefs.chartTypes[0];

  const trades = useMemo<ChartTrade[]>(
    () =>
      fills
        .filter((row) => row.coin === coin && row.kind !== "cancelled")
        .map((row) => ({ id: row.id, time: row.at, side: (row.kind === "open" || row.kind === "limit") === (row.side === "long") ? "buy" : "sell", price: row.price, usd: row.size * row.price, source: "paper" })),
    [fills, coin],
  );
  const lines = useMemo<ProLine[]>(() => {
    const out: ProLine[] = [];
    const pos = book?.positions.find((row) => row.coin === coin);
    if (pos) {
      const liq = liquidationPrice(pos, market.tiers);
      out.push({ id: "entry", price: pos.entry, label: `${pos.side === "long" ? "Long" : "Short"} entry`, tone: "entry" });
      if (liq != null) out.push({ id: "liq", price: liq, label: "Liquidation", tone: "down" });
      if (pos.tp != null) out.push({ id: "tp", price: pos.tp, label: "Take profit", tone: "up" });
      if (pos.sl != null) out.push({ id: "sl", price: pos.sl, label: "Stop loss", tone: "down" });
    }
    for (const row of book?.orders ?? []) if (row.coin === coin) out.push({ id: row.id, price: row.price, label: `Limit ${row.side}`, tone: row.side === "long" ? "up" : "down" });
    return out;
  }, [book, coin, market.tiers]);

  const count = prefs.overlays.length + lower.length;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
        <Menu label="Indicators" button={<><ChartSpline aria-hidden className="size-3.5" /> Indicators{count ? <span className="tabular-nums text-fg">{count}</span> : null} <ChevronDown aria-hidden className="size-3 text-faint" /></>}>
          <MenuTitle>On the chart</MenuTitle>
          {OVERLAYS.map((item) => (
            <MenuItem key={item.id} many on={prefs.overlays.includes(item.id)} label={item.label} note={item.note} onClick={() => onPrefs({ overlays: toggled(prefs.overlays, item.id) })} />
          ))}
          <MenuTitle>Under the chart</MenuTitle>
          {PANES.map((item) => (
            <MenuItem key={item.id} many on={prefs.lower.includes(item.id)} label={item.label} note={item.note} onClick={() => onPrefs({ lower: toggled(prefs.lower, item.id) })} />
          ))}
        </Menu>
      </div>
      <div className="grid min-h-0 flex-1">
        <ProChartView
          name={`${coin} perp`}
          chartKey={`perp:${coin}`}
          candles={candles}
          status={data ? (data.length ? "ok" : "none") : failed ? "down" : "loading"}
          price={market.mark}
          header={<span className="shrink-0 font-semibold">{coin}-PERP</span>}
          frames={FRAMES}
          format={perpPrice}
          frame={frame}
          onFrame={(next) => onPrefs({ frame: next })}
          main
          type={saved === "footprint" ? "candles" : saved}
          onType={(type) => onPrefs({ chartTypes: prefs.chartTypes.map((cur, i) => (i ? cur : type)) })}
          box={prefs.box}
          onBox={(box) => onPrefs({ box })}
          overlays={prefs.overlays}
          lower={lower}
          trades={trades}
          orders={lines}
        />
      </div>
    </div>
  );
}
