import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Eraser,
  Minus,
  MousePointer2,
  Pencil,
  Ruler,
  Smile,
  Square,
  TrendingUp,
  Type,
  Undo2,
} from "lucide-react";
import { drawKey, measureText, readDrawings, type DrawColor, type DrawItem, type DrawKind, type DrawPoint } from "@/lib/draw-core";
import { cn } from "@/lib/utils";

export type PlotApi = {
  timeToX: (time: number) => number | null;
  priceToY: (price: number) => number | null;
  xToTime: (x: number) => number | null;
  yToPrice: (y: number) => number | null;
};

const TOOLS: { id: DrawKind | "cursor"; label: string; icon: typeof MousePointer2 }[] = [
  { id: "cursor", label: "Pointer", icon: MousePointer2 },
  { id: "line", label: "Trend line", icon: TrendingUp },
  { id: "hline", label: "Horizontal line", icon: Minus },
  { id: "ray", label: "Ray", icon: ArrowUpRight },
  { id: "rect", label: "Rectangle", icon: Square },
  { id: "arrow", label: "Arrow", icon: ArrowRight },
  { id: "brush", label: "Draw", icon: Pencil },
  { id: "fib", label: "Fib", icon: Ruler },
  { id: "text", label: "Text", icon: Type },
  { id: "emoji", label: "Emoji", icon: Smile },
];

const COLORS: DrawColor[] = ["up", "down", "hot", "fg", "pay"];
const EMOJIS = ["🚀", "🔥", "💎", "👀", "😭", "🤡", "🧠", "💰", "📈", "📉", "🎯", "⚠️"];
const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

const OWN_INKS: Partial<Record<DrawColor, string>> = { blue: "#5aa9ff", violet: "#b58cff", amber: "#f0b429" };

function paint(color: DrawColor) {
  return OWN_INKS[color] ?? `var(--color-${color})`;
}

function freshId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function ChartStudio({
  tokenId,
  plot,
  revision,
  children,
}: {
  tokenId: string;
  plot: RefObject<PlotApi | null>;
  revision: number;
  children: ReactNode;
}) {
  const [tool, setTool] = useState<DrawKind | "cursor">("cursor");
  const [toolsOpen, setToolsOpen] = useState(false);
  const [color, setColor] = useState<DrawColor>("up");
  const [items, setItems] = useState<DrawItem[]>([]);
  const [live, setLive] = useState<DrawItem | null>(null);
  const [emoji, setEmoji] = useState(EMOJIS[0]);
  const [text, setText] = useState("Note");
  const [size, setSize] = useState({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<DrawItem | null>(null);

  useEffect(() => {
    setItems(readDrawings(localStorage.getItem(drawKey(tokenId))));
    setLive(null);
  }, [tokenId]);

  useEffect(() => {
    localStorage.setItem(drawKey(tokenId), JSON.stringify(items.slice(-80)));
  }, [items, tokenId]);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const watch = new ResizeObserver(() => setSize({ w: node.clientWidth, h: node.clientHeight }));
    watch.observe(node);
    setSize({ w: node.clientWidth, h: node.clientHeight });
    return () => watch.disconnect();
  }, []);

  function readPoint(event: PointerEvent<SVGSVGElement>): DrawPoint | null {
    const api = plot.current;
    if (!api) return null;
    const rect = event.currentTarget.getBoundingClientRect();
    const time = api.xToTime(event.clientX - rect.left);
    const price = api.yToPrice(event.clientY - rect.top);
    if (time == null || price == null || !(price > 0)) return null;
    return { time, price };
  }

  function onDown(event: PointerEvent<SVGSVGElement>) {
    if (tool === "cursor") return;
    const point = readPoint(event);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === "emoji") {
      setItems((current) => [...current, { id: freshId(), kind: "emoji" as const, color, a: point, emoji }].slice(-80));
      return;
    }
    if (tool === "text") {
      const note = text.trim();
      if (!note) return;
      setItems((current) => [...current, { id: freshId(), kind: "text" as const, color, a: point, text: note }].slice(-80));
      return;
    }
    if (tool === "hline") {
      setItems((current) => [...current, { id: freshId(), kind: "hline" as const, color, a: point }].slice(-80));
      return;
    }
    const next: DrawItem =
      tool === "brush"
        ? { id: freshId(), kind: "brush", color, a: point, pts: [point] }
        : { id: freshId(), kind: tool, color, a: point, b: point };
    drag.current = next;
    setLive(next);
  }

  function onMove(event: PointerEvent<SVGSVGElement>) {
    const current = drag.current;
    if (!current) return;
    const point = readPoint(event);
    if (!point) return;
    const next =
      current.kind === "brush"
        ? { ...current, pts: [...(current.pts ?? []), point].slice(-240) }
        : { ...current, b: point };
    drag.current = next;
    setLive(next);
  }

  function onUp() {
    const current = drag.current;
    drag.current = null;
    setLive(null);
    if (!current) return;
    if (current.kind === "brush" && (current.pts?.length ?? 0) < 2) return;
    if (current.b && current.a.time === current.b.time && current.a.price === current.b.price && current.kind !== "brush") return;
    setItems((rows) => [...rows, current].slice(-80));
  }

  const drawn = live ? [...items, live] : items;
  void revision;

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <button
        type="button"
        onClick={() => setToolsOpen((open) => !open)}
        aria-expanded={toolsOpen}
        className="absolute left-2 top-2 z-20 h-8 rounded-full bg-panel px-3 text-xs font-medium lg:hidden"
      >
        {toolsOpen ? "Hide tools" : "Tools"}
      </button>
      <nav
        className={cn(
          "z-20 w-11 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line bg-bg p-1",
          toolsOpen ? "absolute inset-y-0 left-0 flex" : "hidden",
          "lg:static lg:flex",
        )}
        aria-label="Chart tools"
      >
        {TOOLS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              title={item.label}
              aria-label={item.label}
              aria-pressed={tool === item.id}
              onClick={() => setTool(item.id)}
              className={cn(
                "grid size-9 place-items-center rounded-lg",
                tool === item.id ? "bg-fg text-bg" : "text-muted hover:bg-chip",
              )}
            >
              <Icon className="size-4" />
            </button>
          );
        })}
        <button type="button" aria-label="Undo" title="Undo" onClick={() => setItems((rows) => rows.slice(0, -1))} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-chip">
          <Undo2 className="size-4" />
        </button>
        <button type="button" aria-label="Clear drawings" title="Clear drawings" onClick={() => setItems([])} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-chip">
          <Eraser className="size-4" />
        </button>
        <div className="mt-auto flex flex-col items-center gap-1 py-1">
          {COLORS.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={`${swatch} ink`}
              aria-pressed={color === swatch}
              onClick={() => setColor(swatch)}
              className={cn("tap swatch size-4 rounded-full", color === swatch && "ring-2 ring-fg ring-offset-2 ring-offset-bg")}
              style={{ background: paint(swatch) }}
            />
          ))}
        </div>
      </nav>
      <div ref={box} className="relative min-h-52 min-w-0 flex-1 lg:min-h-0">
        {children}
        {tool === "emoji" || tool === "text" ? (
          <div className="absolute left-2 top-12 z-10 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-1 rounded-xl border border-line bg-panel p-1">
            {tool === "emoji"
              ? EMOJIS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setEmoji(item)}
                    className={cn("grid size-8 place-items-center rounded-lg text-base", emoji === item && "bg-chip")}
                  >
                    {item}
                  </button>
                ))
              : (
                <input
                  value={text}
                  onChange={(event) => setText(event.target.value.slice(0, 48))}
                  className="h-8 w-40 bg-transparent px-2 text-sm outline-none"
                  aria-label="Text to place"
                />
              )}
          </div>
        ) : null}
        <svg
          className={cn("absolute inset-0 z-[2] h-full w-full", tool === "cursor" ? "pointer-events-none" : "cursor-crosshair")}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          {drawn.map((item) => (
            <Shape key={item.id} item={item} plot={plot.current} width={size.w} />
          ))}
        </svg>
      </div>
    </div>
  );
}

/** One drawing. Lite and Pro both draw with this, so a drawing looks the same in either. */
export function Shape({ item, plot, width, height = 0 }: { item: DrawItem; plot: PlotApi | null; width: number; height?: number }) {
  if (!plot) return null;
  const ink = paint(item.color);
  const wide = (own: number) => item.w ?? own;
  const dash = item.dash ? "6 4" : undefined;
  const ax = plot.timeToX(item.a.time);
  const ay = plot.priceToY(item.a.price);
  if (item.kind === "hline" && ay != null) {
    return <line x1={0} x2={width || 2000} y1={ay} y2={ay} stroke={ink} strokeWidth={wide(1.5)} strokeDasharray={item.dash === false ? undefined : "4 4"} />;
  }
  if (item.kind === "vline") {
    return ax == null ? null : <line x1={ax} x2={ax} y1={0} y2={height || 2000} stroke={ink} strokeWidth={wide(1.5)} strokeDasharray={item.dash === false ? undefined : "4 4"} />;
  }
  if (item.kind === "emoji" && ax != null && ay != null) {
    return (
      <text x={ax} y={ay} fontSize={22} textAnchor="middle" dominantBaseline="middle">
        {item.emoji}
      </text>
    );
  }
  if (item.kind === "text" && ax != null && ay != null) {
    return (
      <text x={ax} y={ay} fill={ink} fontSize={13} fontFamily="Inter, sans-serif">
        {item.text}
      </text>
    );
  }
  if (item.kind === "brush" && item.pts) {
    const line = item.pts
      .map((point) => {
        const x = plot.timeToX(point.time);
        const y = plot.priceToY(point.price);
        return x == null || y == null ? null : `${x},${y}`;
      })
      .filter(Boolean)
      .join(" ");
    if (!line) return null;
    return <polyline points={line} fill="none" stroke={ink} strokeWidth={wide(2)} strokeDasharray={dash} strokeLinejoin="round" strokeLinecap="round" />;
  }
  if (!item.b || ax == null || ay == null) return null;
  const bx = plot.timeToX(item.b.time);
  const by = plot.priceToY(item.b.price);
  if (bx == null || by == null) return null;
  if (item.kind === "rect") {
    return <rect x={Math.min(ax, bx)} y={Math.min(ay, by)} width={Math.abs(bx - ax)} height={Math.abs(by - ay)} fill={ink} fillOpacity={0.12} stroke={ink} strokeWidth={wide(1.5)} strokeDasharray={dash} />;
  }
  if (item.kind === "ellipse") {
    return <ellipse cx={(ax + bx) / 2} cy={(ay + by) / 2} rx={Math.abs(bx - ax) / 2} ry={Math.abs(by - ay) / 2} fill={ink} fillOpacity={0.12} stroke={ink} strokeWidth={wide(1.5)} strokeDasharray={dash} />;
  }
  if (item.kind === "measure") {
    const tone = paint(item.b.price >= item.a.price ? "up" : "down");
    const top = Math.min(ay, by);
    return (
      <g>
        <rect x={Math.min(ax, bx)} y={top} width={Math.abs(bx - ax)} height={Math.abs(by - ay)} fill={tone} fillOpacity={0.12} stroke={tone} strokeWidth={1} />
        <text x={(ax + bx) / 2} y={top > 18 ? top - 6 : Math.max(ay, by) + 14} textAnchor="middle" fill={tone} fontSize={12} fontWeight={600}>
          {measureText(item.a, item.b)}
        </text>
      </g>
    );
  }
  if (item.kind === "fib") {
    return (
      <g>
        {FIB.map((level) => {
          const y = ay + (by - ay) * level;
          return (
            <g key={level}>
              <line x1={Math.min(ax, bx)} x2={Math.max(ax, bx)} y1={y} y2={y} stroke={ink} strokeWidth={wide(1)} strokeDasharray={dash} />
              <text x={Math.max(ax, bx) + 4} y={y - 2} fill={ink} fontSize={10}>
                {level.toFixed(3)}
              </text>
            </g>
          );
        })}
      </g>
    );
  }
  const end = item.kind === "ray" ? rayEnd(ax, ay, bx, by) : { x: bx, y: by };
  const tip = arrowHead(ax, ay, end.x, end.y);
  return (
    <g>
      <line x1={ax} y1={ay} x2={end.x} y2={end.y} stroke={ink} strokeWidth={wide(1.75)} strokeDasharray={dash} />
      {item.kind === "arrow" ? <polygon points={tip} fill={ink} /> : null}
    </g>
  );
}

function rayEnd(ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  return { x: bx + (dx / len) * 4000, y: by + (dy / len) * 4000 };
}

function arrowHead(ax: number, ay: number, bx: number, by: number) {
  const ang = Math.atan2(by - ay, bx - ax);
  const len = 11;
  const spread = 0.42;
  const p1 = { x: bx - len * Math.cos(ang - spread), y: by - len * Math.sin(ang - spread) };
  const p2 = { x: bx - len * Math.cos(ang + spread), y: by - len * Math.sin(ang + spread) };
  return `${bx},${by} ${p1.x},${p1.y} ${p2.x},${p2.y}`;
}
