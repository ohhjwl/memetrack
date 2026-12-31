import type { CustomData, CustomSeriesOptions, CustomSeriesPricePlotValues, CustomSeriesWhitespaceData, ICustomSeriesPaneRenderer, ICustomSeriesPaneView, IPrimitivePaneView, ISeriesPrimitive, PaneRendererCustomData, PriceToCoordinateConverter, SeriesAttachedParameter, SeriesType, Time } from "lightweight-charts";
import { footPrice, groupCells, volumeProfile, type ChartType, type FootCell, type ShapedBar } from "@/lib/chart-types-core";
import { money } from "@/lib/utils";

/** Chart types the chart library doesn't have, drawn on its canvas. */
export type Paint = { up: string; down: string; line: string; fg: string; faint: string; panel: string };
export type CanvasBar = CustomData<Time> & { bar: ShapedBar; cells?: FootCell[] };
type Target = Parameters<ICustomSeriesPaneRenderer["draw"]>[0];
type Spot = { x: number; row: CanvasBar };
type Y = (price: number) => number;

const FONT = "Inter, ui-sans-serif, system-ui, sans-serif";
/** "#rrggbb" or any other CSS colour, at this strength. */
export const faded = (colour: string, strength: number) => `color-mix(in srgb, ${colour} ${Math.round(strength * 100)}%, transparent)`;

export class CanvasSeries implements ICustomSeriesPaneView<Time, CanvasBar, CustomSeriesOptions> {
  private data: PaneRendererCustomData<Time, CanvasBar> | null = null;
  constructor(
    private kind: ChartType,
    private paint: Paint,
    private defaults: CustomSeriesOptions,
  ) {}
  defaultOptions() {
    return this.defaults;
  }
  priceValueBuilder(row: CanvasBar): CustomSeriesPricePlotValues {
    return [row.bar.high, row.bar.low, row.bar.close];
  }
  isWhitespace(row: CanvasBar | CustomSeriesWhitespaceData<Time>): row is CustomSeriesWhitespaceData<Time> {
    return !("bar" in row) || !row.bar;
  }
  update(data: PaneRendererCustomData<Time, CanvasBar>) {
    this.data = data;
  }
  renderer(): ICustomSeriesPaneRenderer {
    return { draw: (target, toY) => this.draw(target, toY) };
  }

  private draw(target: Target, toY: PriceToCoordinateConverter) {
    const { data, kind, paint } = this;
    if (!data?.visibleRange) return;
    // Only bars in this range have a position; the ones beside it still hold an old one.
    const spots: Spot[] = data.bars.slice(data.visibleRange.from, data.visibleRange.to).map((item) => ({ x: item.x, row: item.originalData }));
    const y: Y = (price) => toY(price) ?? 0;
    const gap = data.barSpacing;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      ctx.save();
      if (kind === "volcandles") volumeCandles(ctx, spots, y, gap, paint);
      else if (kind === "hilo") highLow(ctx, spots, y, gap, paint);
      else if (kind === "hlc") hlcArea(ctx, spots, y, paint);
      else if (kind === "kagi") kagiLines(ctx, spots, y, gap, paint);
      else if (kind === "pnf") pointFigure(ctx, spots, y, gap, paint);
      else if (kind === "footprint") footprintCells(ctx, spots, y, gap, paint);
      ctx.restore();
    });
  }
}

type Ctx = CanvasRenderingContext2D;
const box = (ctx: Ctx, x: number, a: number, b: number, w: number) => ctx.fillRect(x - w / 2, Math.min(a, b), w, Math.max(1, Math.abs(a - b)));

function volumeCandles(ctx: Ctx, spots: Spot[], y: Y, gap: number, paint: Paint) {
  for (const { x, row } of spots) {
    const { bar } = row;
    ctx.fillStyle = bar.up ? paint.up : paint.down;
    box(ctx, x, y(bar.high), y(bar.low), 1);
    box(ctx, x, y(bar.open), y(bar.close), Math.max(1, gap * (0.12 + 0.83 * (bar.weight ?? 0.5))));
  }
}

function highLow(ctx: Ctx, spots: Spot[], y: Y, gap: number, paint: Paint) {
  const w = Math.max(1, gap * 0.6);
  for (const { x, row } of spots) {
    const colour = row.bar.up ? paint.up : paint.down;
    ctx.fillStyle = faded(colour, 0.35);
    box(ctx, x, y(row.bar.high), y(row.bar.low), w);
    ctx.fillStyle = colour;
    box(ctx, x, y(row.bar.close) - 0.75, y(row.bar.close) + 0.75, w);
  }
}

function hlcArea(ctx: Ctx, spots: Spot[], y: Y, paint: Paint) {
  if (spots.length < 2) return;
  const trace = (key: "high" | "low" | "close", back = false) => (back ? [...spots].reverse() : spots).forEach(({ x, row }, i) => (i || back ? ctx.lineTo(x, y(row.bar[key])) : ctx.moveTo(x, y(row.bar[key]))));
  for (const [edge, colour] of [["high", paint.up], ["low", paint.down]] as const) {
    ctx.beginPath();
    trace(edge);
    trace("close", true);
    ctx.closePath();
    ctx.fillStyle = faded(colour, 0.16);
    ctx.fill();
    ctx.beginPath();
    trace(edge);
    ctx.strokeStyle = faded(colour, 0.7);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.beginPath();
  trace("close");
  ctx.strokeStyle = paint.fg;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function kagiLines(ctx: Ctx, spots: Spot[], y: Y, gap: number, paint: Paint) {
  const stroke = (thick: boolean, points: [number, number][]) => {
    ctx.beginPath();
    points.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
    ctx.strokeStyle = thick ? paint.up : paint.down;
    ctx.lineWidth = thick ? 3 : 1.25;
    ctx.stroke();
  };
  ctx.lineCap = "square";
  spots.forEach(({ x, row: { bar } }) => {
    const thick = bar.thick ?? true;
    stroke(thick, [[x - gap, y(bar.open)], [x, y(bar.open)]]);
    if (bar.turn == null) return stroke(thick, [[x, y(bar.open)], [x, y(bar.close)]]);
    stroke(thick, [[x, y(bar.open)], [x, y(bar.turn)]]);
    stroke(!thick, [[x, y(bar.turn)], [x, y(bar.close)]]);
  });
}

function pointFigure(ctx: Ctx, spots: Spot[], y: Y, gap: number, paint: Paint) {
  ctx.lineWidth = 1.25;
  for (const { x, row } of spots) {
    const { bar } = row;
    const count = Math.max(1, bar.boxes ?? 1);
    // Boxes are equal percents, so each is the same ratio above the one below.
    const ratio = (bar.high / bar.low) ** (1 / count);
    ctx.strokeStyle = bar.up ? paint.up : paint.down;
    for (let k = 0; k < count; k += 1) {
      const top = y(bar.low * ratio ** (k + 1));
      const bottom = y(bar.low * ratio ** k);
      const w = Math.max(1, gap * 0.78) / 2;
      const h = Math.max(1, (bottom - top) * 0.82) / 2;
      const mid = (top + bottom) / 2;
      ctx.beginPath();
      if (bar.up) {
        ctx.moveTo(x - w, mid - h);
        ctx.lineTo(x + w, mid + h);
        ctx.moveTo(x + w, mid - h);
        ctx.lineTo(x - w, mid + h);
      } else ctx.ellipse(x, mid, w, h, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

const GROUPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1_000];
const brief = (usd: number) => (usd >= 1e6 ? `${(usd / 1e6).toFixed(1)}M` : usd >= 1e3 ? `${(usd / 1e3).toFixed(1)}K` : usd >= 0.5 ? String(Math.round(usd)) : "0");

/** Each candle's swaps by price: sold on the left, bought on the right, busiest price boxed. */
function footprintCells(ctx: Ctx, spots: Spot[], y: Y, gap: number, paint: Paint) {
  const some = spots.find(({ row }) => row.cells?.length)?.row.cells?.[0];
  const unit = some ? Math.abs(y(footPrice(some.step)) - y(footPrice(some.step + 1))) : 0;
  const size = GROUPS.find((n) => n * unit >= 13) ?? GROUPS[GROUPS.length - 1];
  const wide = Math.max(3, gap * 0.92);
  const text = wide >= 64;
  ctx.font = `10px ${FONT}`;
  ctx.textBaseline = "middle";
  for (const { x, row } of spots) {
    const { bar } = row;
    const left = x - wide / 2;
    const tone = bar.up ? paint.up : paint.down;
    // A thin candle down the left edge; without swaps for this candle it's all there is.
    const stem = row.cells?.length ? left + 2 : x;
    ctx.fillStyle = tone;
    box(ctx, stem, y(bar.high), y(bar.low), 1);
    box(ctx, stem, y(bar.open), y(bar.close), row.cells?.length ? 3 : Math.max(2, Math.min(8, gap * 0.5)));
    if (!row.cells?.length) continue;
    const cells = groupCells(row.cells, size);
    const top = Math.max(...cells.map((cell) => cell.buy + cell.sell));
    const mid = x + 3;
    const half = wide / 2 - 5;
    for (const cell of cells) {
      const a = y(footPrice(cell.step + size));
      const h = Math.max(1, y(footPrice(cell.step)) - a - 1);
      ctx.fillStyle = faded(paint.down, 0.08 + 0.42 * (cell.sell / top));
      ctx.fillRect(mid - half, a, half - 0.5, h);
      ctx.fillStyle = faded(paint.up, 0.08 + 0.42 * (cell.buy / top));
      ctx.fillRect(mid + 0.5, a, half - 0.5, h);
      if (cell.buy + cell.sell === top) {
        ctx.strokeStyle = faded(paint.fg, 0.6);
        ctx.lineWidth = 1;
        ctx.strokeRect(mid - half + 0.5, a + 0.5, half * 2 - 1, h - 1);
      }
      if (!text || h < 10) continue;
      ctx.fillStyle = paint.fg;
      ctx.textAlign = "right";
      ctx.fillText(brief(cell.sell), mid - 4, a + h / 2 + 0.5);
      ctx.textAlign = "left";
      ctx.fillText(brief(cell.buy), mid + 4, a + h / 2 + 0.5);
    }
  }
}

/** Volume at each price for the bars on screen, against the right edge and behind the price. */
export class ProfileLayer implements ISeriesPrimitive<Time> {
  private bars: ShapedBar[] = [];
  private at: SeriesAttachedParameter<Time, SeriesType> | null = null;
  constructor(private paint: Paint) {}
  attached(param: SeriesAttachedParameter<Time, SeriesType>) {
    this.at = param;
  }
  detached() {
    this.at = null;
  }
  show(bars: ShapedBar[]) {
    this.bars = bars;
    this.at?.requestUpdate();
  }
  paneViews(): IPrimitivePaneView[] {
    return [{ zOrder: () => "bottom", renderer: () => ({ draw: (target: Target) => this.draw(target) }) }];
  }
  private draw(target: Target) {
    const { at, paint } = this;
    const range = at?.chart.timeScale().getVisibleLogicalRange();
    if (!at || !range) return;
    const profile = volumeProfile(this.bars.slice(Math.max(0, Math.floor(range.from)), Math.ceil(range.to) + 1), 48);
    if (!profile) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const reach = Math.min(180, mediaSize.width * 0.24);
      ctx.save();
      profile.rows.forEach((row, i) => {
        const a = at.series.priceToCoordinate(row.to);
        const b = at.series.priceToCoordinate(row.from);
        if (a == null || b == null) return;
        const h = Math.max(1, b - a - 1);
        const w = ((row.up + row.down) / profile.top) * reach;
        const up = (row.up / Math.max(row.up + row.down, 1e-9)) * w;
        const strength = row.core ? 0.3 : 0.14;
        ctx.fillStyle = faded(paint.up, strength);
        ctx.fillRect(mediaSize.width - up, a, up, h);
        ctx.fillStyle = faded(paint.down, strength);
        ctx.fillRect(mediaSize.width - w, a, w - up, h);
        if (i !== profile.busiest) return;
        ctx.fillStyle = faded(paint.fg, 0.35);
        ctx.fillRect(0, (a + b) / 2, mediaSize.width, 1);
        ctx.font = `10px ${FONT}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = paint.faint;
        ctx.fillText(`Most traded, ${money(row.up + row.down)}`, 12, (a + b) / 2 - 2);
      });
      ctx.restore();
    });
  }
}
