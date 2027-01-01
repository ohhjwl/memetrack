import type { ChartType } from "@/lib/chart-types-core";

/** One small drawing per chart type, on a 16 by 16 grid. `fill` parts are solid. */
const ART: Record<ChartType, { d: string; fill?: string }> = {
  candles: { d: "M5 2v12M11 1v12", fill: "M3 5h4v6H3zM9 4h4v5H9z" },
  hollow: { d: "M5 2v3M5 11v3M3 5h4v6H3zM11 1v3M11 9v4M9 4h4v5H9z" },
  heikin: { d: "M3 9v5M8 5v7M13 1v7", fill: "M1.5 10h3v3h-3zM6.5 6h3v5h-3zM11.5 2h3v5h-3z" },
  volcandles: { d: "M3 4v10M10 2v11", fill: "M2 6h2v5H2zM6.5 4h7v6h-7z" },
  bars: { d: "M4 3v11M1.5 11H4M4 5h2.500M11 2v10M8.500 9H11M11 4h3" },
  hilo: { d: "", fill: "M2 7h2.500v7H2zM6.750 4h2.500v7h-2.500zM11.500 2h2.500v7h-2.500z" },
  line: { d: "M1.500 12l4-5 3 3 6-7" },
  markers: { d: "M2.500 12l3.500-5 3.500 3 4-6", fill: "M1 10.500h3v3H1zM4.500 5.500h3v3h-3zM8 8.500h3v3H8zM12 2.500h3v3h-3z" },
  step: { d: "M1.500 12.500h4v-4h4v-5h5" },
  area: { d: "M1.500 9l4-4 3 3 6-5", fill: "M1.500 14V10.500l4-4 3 3 6-5V14z" },
  hlc: { d: "M1.500 6l4-3 4 2 5-3M1.500 13l4-3 4 3 5-4M1.500 9.500l4-3 4 2.500 5-3.500" },
  baseline: { d: "M1 8h1.500M4.500 8H6M8 8h1.500M11.500 8H13M1.500 11l4-6 4 6 5-8" },
  columns: { d: "", fill: "M1.500 9H4v5H1.500zM5 6h2.500v8H5zM8.500 8H11v6H8.500zM12 3h2.500v11H12z" },
  renko: { d: "", fill: "M1 10h4v4H1zM5.500 6h4v4h-4zM10 2h4v4h-4z" },
  range: { d: "M3 7v7M8 4v7M13 1v7M1.500 9H3M8 9.500h1.500M13 3h1.500" },
  linebreak: { d: "M1.500 9h3v5h-3zM4.500 4h3v5h-3zM7.500 2h3v2h-3z", fill: "M11 2h3v9h-3z" },
  kagi: { d: "M2 13V4h4v7h4V2h4v8" },
  pnf: { d: "M2 9l4 4M6 9l-4 4M2 3l4 4M6 3L2 7M13.500 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0M13.500 11a2 2 0 1 1-4 0 2 2 0 0 1 4 0" },
  footprint: { d: "M2 2.500h12M2 6.200h12M2 9.900h12M2 13.500h12M8 2.500v11", fill: "M8 6.200h6v3.700H8z" },
};

export function ChartTypeIcon({ type, className }: { type: ChartType; className?: string }) {
  const art = ART[type];
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round">
      <path d={art.d} />
      {art.fill ? <path d={art.fill} fill="currentColor" stroke="none" /> : null}
    </svg>
  );
}
