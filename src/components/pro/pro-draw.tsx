import { useEffect, useRef, useState, type ComponentType, type PointerEvent, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, Circle, Eye, EyeOff, Magnet, Minus, MousePointer2, Pencil, Ruler, SeparatorVertical, Smile, Square, Trash2, TrendingUp, Type, Undo2 } from "lucide-react";
import { Shape, type PlotApi } from "@/components/chart-draw";
import { moveDrawing, nearestLevel, type DrawColor, type DrawItem, type DrawKind, type DrawPoint } from "@/lib/draw-core";
import type { Drawings, Tool } from "@/lib/use-drawings";
import { cn } from "@/lib/utils";

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

const FibIcon: Icon = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" {...props}>
    <path d="M3 4h18M3 11h18M3 15h18M3 20h18" />
  </svg>
);

const TOOLS: { id: Tool; label: string; icon: Icon }[] = [
  { id: "cursor", label: "Pointer: pick, move or delete a drawing", icon: MousePointer2 },
  { id: "line", label: "Trend line", icon: TrendingUp },
  { id: "ray", label: "Ray, a line that keeps going", icon: ArrowUpRight },
  { id: "hline", label: "Horizontal line", icon: Minus },
  { id: "vline", label: "Vertical line", icon: SeparatorVertical },
  { id: "rect", label: "Box", icon: Square },
  { id: "ellipse", label: "Circle", icon: Circle },
  { id: "arrow", label: "Arrow", icon: ArrowRight },
  { id: "brush", label: "Draw freehand", icon: Pencil },
  { id: "fib", label: "Fib retracement", icon: FibIcon },
  { id: "measure", label: "Measure a move", icon: Ruler },
  { id: "text", label: "Text", icon: Type },
  { id: "emoji", label: "Emoji", icon: Smile },
];
const INKS: { id: DrawColor; label: string; css: string }[] = [
  { id: "fg", label: "White", css: "var(--color-fg)" },
  { id: "up", label: "Green", css: "var(--color-up)" },
  { id: "down", label: "Red", css: "var(--color-down)" },
  { id: "amber", label: "Yellow", css: "#f0b429" },
  { id: "blue", label: "Blue", css: "#5aa9ff" },
  { id: "violet", label: "Purple", css: "#b58cff" },
];
const EMOJIS = ["🚀", "🔥", "💎", "👀", "🎯", "💰", "📈", "📉", "⚠️", "🐳", "🦍", "🐸", "🤡", "💀", "😭", "😂", "🧠", "👑", "🩸", "🧨", "✅", "❌", "⬆️", "⬇️"];
/** Tools where one press places the drawing. */
const ONE_PRESS: Tool[] = ["emoji", "text", "hline", "vline"];

const freshId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

function ToolButton({ on, label, disabled, onClick, children }: { on?: boolean; label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={on} disabled={disabled} onClick={onClick} className={cn("grid h-[1.625rem] w-full place-items-center rounded focus-visible:-outline-offset-2 disabled:opacity-30 max-lg:h-9", on ? "bg-chip text-fg shadow-[inset_0_0_0_1px_var(--color-edge)]" : "text-muted hover:bg-raise hover:text-fg")}>
      {children}
    </button>
  );
}

/** The strip of drawing tools down the side of the chart. On phones it opens from the pencil button. */
export function DrawBar({ d }: { d: Drawings }) {
  const last = d.items.find((row) => row.id === d.picked);
  const colour = INKS.find((row) => row.id === (last?.color ?? d.ink)) ?? INKS[0];
  const [styling, setStyling] = useState(false);
  const w = last?.w ?? d.width;
  const dashed = last ? Boolean(last.dash) : d.dash;
  const panel = "absolute left-1 top-7 z-20 rounded border border-(--color-edge) bg-panel p-1.5";
  return (
    <>
      <nav aria-label="Drawing tools" className={cn("no-scrollbar z-10 w-[3.75rem] shrink-0 grid-cols-2 content-start gap-0.5 overflow-y-auto border-r border-line bg-panel p-0.5 max-lg:w-[4.75rem] lg:grid", d.open ? "grid" : "hidden")}>
        {TOOLS.map(({ id, label, icon: Icon }) => (
          <ToolButton
            key={id}
            on={d.tool === id}
            label={label}
            onClick={() => {
              d.setTool(id === d.tool ? "cursor" : id);
              d.setPicked(null);
              d.setHidden(false);
              setStyling(false);
            }}
          >
            <Icon aria-hidden className="size-4" />
          </ToolButton>
        ))}
        <span aria-hidden className="col-span-2 mx-1 my-0.5 h-px bg-line" />
        <ToolButton on={styling} label={`Colour and line: ${colour.label}`} onClick={() => setStyling(!styling)}>
          <span aria-hidden className="size-3.5" style={{ background: colour.css }} />
        </ToolButton>
        <ToolButton on={d.magnet} label="Magnet: snap to a candle's open, high, low or close" onClick={() => d.setMagnet(!d.magnet)}>
          <Magnet aria-hidden className="size-4" />
        </ToolButton>
        <ToolButton on={d.hidden} label={d.hidden ? "Show drawings" : "Hide drawings"} onClick={() => d.setHidden(!d.hidden)}>
          {d.hidden ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
        </ToolButton>
        <ToolButton label="Undo" disabled={!d.canUndo} onClick={d.undo}>
          <Undo2 aria-hidden className="size-4" />
        </ToolButton>
        <ToolButton label={d.picked ? "Delete this drawing" : "Delete all drawings"} disabled={!d.items.length} onClick={d.remove}>
          <Trash2 aria-hidden className="size-4" />
        </ToolButton>
      </nav>
      {/* Beside the strip, over the top left of the chart. */}
      <div className="relative z-20 w-0">
        {styling ? (
          <div role="group" aria-label="Colour and line" className={cn(panel, "w-44 space-y-1.5")}>
            <div className="flex justify-between">
              {INKS.map((row) => (
                <button key={row.id} type="button" aria-label={row.label} title={row.label} aria-pressed={colour.id === row.id} onClick={() => d.style({ color: row.id })} className={cn("tap size-5", colour.id === row.id && "outline-2 outline-offset-2 outline-fg")} style={{ background: row.css }} />
              ))}
            </div>
            <div className="flex gap-0.5">
              {[1, 1.5, 3, 5].map((n) => (
                <button key={n} type="button" aria-label={`${n} pixel line`} aria-pressed={w === n} onClick={() => d.style({ w: n })} className={cn("grid h-7 flex-1 place-items-center rounded", w === n ? "bg-chip" : "hover:bg-raise")}>
                  <span aria-hidden className="w-5 bg-fg" style={{ height: n }} />
                </button>
              ))}
              <button type="button" aria-pressed={dashed} onClick={() => d.style({ dash: !dashed })} className={cn("h-7 rounded px-2 text-xs", dashed ? "bg-chip text-fg" : "text-muted hover:bg-raise")}>
                Dashed
              </button>
            </div>
          </div>
        ) : d.tool === "emoji" ? (
          <div role="group" aria-label="Emoji to place" className={cn(panel, "grid w-60 grid-cols-8")}>
            {EMOJIS.map((item) => (
              <button key={item} type="button" aria-pressed={d.emoji === item} onClick={() => d.setEmoji(item)} className={cn("grid h-7 place-items-center rounded text-base", d.emoji === item ? "bg-chip shadow-[inset_0_0_0_1px_var(--color-edge)]" : "hover:bg-raise")}>
                {item}
              </button>
            ))}
            <input aria-label="Any other emoji" placeholder="Any other emoji" onChange={(event) => event.target.value.trim() && d.setEmoji(event.target.value.trim().slice(0, 12))} className="col-span-8 mt-1 h-7 rounded border border-line bg-raise px-2 text-xs outline-none placeholder:text-faint focus:border-faint" />
          </div>
        ) : d.tool === "text" ? (
          <div className={panel}>
            <input value={d.text} autoFocus onFocus={(event) => event.target.select()} onChange={(event) => d.setText(event.target.value.slice(0, 48))} aria-label="Text to place" className="h-7 w-52 rounded border border-line bg-raise px-2 text-xs outline-none focus:border-faint" />
            <p className="px-0.5 pt-1 text-[0.6875rem] text-faint">Type it, then press the chart to place it.</p>
          </div>
        ) : null}
      </div>
    </>
  );
}

type Bar = { open: number; high: number; low: number; close: number };

/** The drawings, over the candles. `edit` is off on side charts, which only show them. */
export function DrawLayer({ d, plot, size, barAt, edit }: { d: Drawings; plot: PlotApi | null; size: { w: number; h: number }; barAt: (time: number) => Bar | null; edit: boolean }) {
  const [live, setLive] = useState<DrawItem | null>(null);
  const drag = useRef<{ item: DrawItem; from: DrawPoint | null } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drawing = edit && d.tool !== "cursor";
  const busy = drawing || d.picked !== null;
  const latest = useRef(d);
  latest.current = d;

  useEffect(() => {
    if (!busy || !edit) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select")) return;
      const now = latest.current;
      if (event.key === "Escape") {
        drag.current = null;
        setLive(null);
        now.setTool("cursor");
        now.setPicked(null);
      } else if ((event.key === "Delete" || event.key === "Backspace") && now.picked) {
        event.preventDefault();
        now.remove();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, edit]);

  function point(event: PointerEvent<Element>, snap = d.magnet): DrawPoint | null {
    const box = svg.current?.getBoundingClientRect();
    if (!plot || !box) return null;
    const y = event.clientY - box.top;
    const time = plot.xToTime(event.clientX - box.left);
    let price = plot.yToPrice(y);
    if (time == null || price == null) return null;
    const bar = snap ? barAt(time) : null;
    if (bar) {
      const level = nearestLevel(bar, price);
      const at = plot.priceToY(level);
      if (at != null && Math.abs(at - y) < 16) price = level;
    }
    return price > 0 ? { time, price } : null;
  }

  function start(event: PointerEvent<SVGSVGElement>) {
    if (!drawing || event.button !== 0) return;
    const a = point(event, d.magnet && d.tool !== "brush");
    if (!a) return;
    const base = { id: freshId(), kind: d.tool as DrawKind, color: d.ink, a, w: d.width, dash: d.dash };
    if (ONE_PRESS.includes(d.tool)) {
      const text = d.text.trim();
      if (d.tool === "text" && !text) return;
      d.change([...d.items, d.tool === "emoji" ? { ...base, emoji: d.emoji } : d.tool === "text" ? { ...base, text } : base]);
      d.setTool("cursor");
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const item: DrawItem = d.tool === "brush" ? { ...base, pts: [a] } : { ...base, b: a };
    drag.current = { item, from: null };
    setLive(item);
  }

  function grab(event: PointerEvent<SVGGElement>, item: DrawItem) {
    if (drawing || !edit || event.button !== 0) return;
    event.stopPropagation();
    d.setPicked(item.id);
    const from = point(event, false);
    if (!from) return;
    svg.current?.setPointerCapture(event.pointerId);
    drag.current = { item, from };
    setLive(item);
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const now = drag.current;
    if (!now || !live) return;
    const at = point(event, d.magnet && !now.from && live.kind !== "brush");
    if (!at) return;
    setLive(now.from ? moveDrawing(now.item, now.from, at) : live.kind === "brush" ? { ...live, pts: [...(live.pts ?? []), at].slice(-600) } : { ...live, b: at });
  }

  function end() {
    const now = drag.current;
    drag.current = null;
    setLive(null);
    if (!now || !live) return;
    if (now.from) {
      if (live !== now.item) d.change(d.items.map((row) => (row.id === live.id ? live : row)));
      return;
    }
    if (live.kind === "brush" ? (live.pts?.length ?? 0) < 2 : live.b!.time === live.a.time && live.b!.price === live.a.price) return;
    d.change([...d.items, live]);
    // The freehand pen stays in hand; every other tool goes back to the pointer.
    if (live.kind !== "brush") d.setTool("cursor");
  }

  // Pressing the chart itself lets go of the picked drawing.
  useEffect(() => {
    if (!d.picked) return;
    const away = (event: globalThis.PointerEvent) => {
      const node = event.target as Element | null;
      if (node?.tagName === "CANVAS") latest.current.setPicked(null);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [d.picked]);

  const shown = d.hidden ? [] : d.items.map((row) => (live && row.id === live.id ? live : row));
  if (live && !shown.some((row) => row.id === live.id)) shown.push(live);
  if (!shown.length && !drawing) return null;
  return (
    <svg
      ref={svg}
      role={edit ? "group" : undefined}
      aria-label={edit ? `${shown.length} drawings` : undefined}
      aria-hidden={edit ? undefined : true}
      width={size.w}
      height={size.h}
      className={cn("absolute left-0 top-0 z-[5] select-none overflow-hidden", drawing ? "cursor-crosshair touch-none" : "pointer-events-none")}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {shown.map((item) => (
        <g key={item.id}>
          <Shape item={item} plot={plot} width={size.w} height={size.h} />
          {edit && !drawing ? (
            <g className={cn("draw-hit", d.picked === item.id && "draw-picked")} onPointerDown={(event) => grab(event, item)}>
              <Shape item={item} plot={plot} width={size.w} height={size.h} />
            </g>
          ) : null}
        </g>
      ))}
    </svg>
  );
}
