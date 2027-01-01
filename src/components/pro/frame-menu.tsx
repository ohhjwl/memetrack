import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Menu, MenuTitle } from "@/components/pro/pro-parts";
import { FRAME_UNITS, isAnyFrame, splitFrame, type AnyFrame, type FrameUnit } from "@/lib/chart-core";
import { cn } from "@/lib/utils";

const GROUPS: { label: string; frames: AnyFrame[] }[] = [
  { label: "Seconds", frames: ["1s", "2s", "3s", "4s", "5s", "15s", "30s"] },
  { label: "Minutes", frames: ["1m", "2m", "3m", "5m", "10m", "15m", "20m", "30m", "45m"] },
  { label: "Hours", frames: ["1H", "2H", "3H", "4H", "6H", "8H", "12H"] },
  { label: "Days", frames: ["1D", "2D", "3D", "5D", "7D", "10D", "15D", "20D"] },
  { label: "Months", frames: ["1M", "2M", "3M", "6M", "9M", "12M"] },
  { label: "Years", frames: ["1Y", "2Y", "3Y", "5Y", "10Y"] },
];
const LISTED = GROUPS.flatMap((group) => group.frames);

/** Every interval in one dropdown, with a box for any other. `frames` limits it to what a market has. */
export function FrameMenu({ name, frame, frames, onFrame }: { name: string; frame: AnyFrame; frames?: AnyFrame[]; onFrame: (frame: AnyFrame) => void }) {
  const now = splitFrame(frame);
  const [size, setSize] = useState("");
  const [unit, setUnit] = useState<FrameUnit>(now?.unit ?? "m");
  const custom = `${size}${unit}`;
  const max = FRAME_UNITS.find((row) => row.id === unit)!.max;
  const own = !frames && !LISTED.includes(frame);
  return (
    <Menu label={`${name} interval`} align="right" className="px-2 tabular-nums text-fg" button={<>{frame} <ChevronDown aria-hidden className="size-3 text-faint" /></>}>
      {(close) => {
        const pick = (id: AnyFrame) => {
          onFrame(id);
          close();
        };
        return (
          <>
            {GROUPS.map((group) => {
              const rows = group.frames.filter((id) => !frames || frames.includes(id));
              return rows.length ? (
                <div key={group.label} role="group" aria-label={group.label}>
                  <MenuTitle>{group.label}</MenuTitle>
                  <div className="grid grid-cols-6 gap-0.5 px-1">
                    {rows.map((id) => (
                      <button key={id} type="button" role="menuitemradio" aria-checked={id === frame} onClick={() => pick(id)} className={cn("h-7 rounded text-xs font-medium tabular-nums focus-visible:-outline-offset-2", id === frame ? "bg-fg text-bg" : "text-muted hover:bg-chip hover:text-fg")}>
                        {id}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null;
            })}
            {frames ? null : (
              <form
                className="mt-2 border-t border-line px-1 pb-1"
                onKeyDown={(event) => event.key !== "Escape" && event.stopPropagation()}
                onSubmit={(event) => {
                  event.preventDefault();
                  if (isAnyFrame(custom)) pick(custom);
                }}
              >
                <MenuTitle>{own ? `Custom, ${frame} now` : "Custom"}</MenuTitle>
                <div className="flex gap-1 px-1">
                  <input value={size} inputMode="numeric" placeholder="7" aria-label="How many" onChange={(event) => setSize(event.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 2))} className="h-7 w-12 rounded border border-line bg-raise px-2 text-xs tabular-nums outline-none placeholder:text-faint focus:border-faint" />
                  <select value={unit} aria-label="Unit" onChange={(event) => setUnit(event.target.value as FrameUnit)} className="h-7 min-w-0 flex-1 rounded border border-line bg-raise px-1 text-xs">
                    {FRAME_UNITS.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.label}
                      </option>
                    ))}
                  </select>
                  <button type="submit" disabled={!isAnyFrame(custom)} className="h-7 rounded bg-fg px-3 text-xs font-semibold text-bg disabled:opacity-40">
                    Use
                  </button>
                </div>
                {size && !isAnyFrame(custom) ? <p className="px-1 pt-1 text-[0.6875rem] text-down">1 to {max} for {FRAME_UNITS.find((row) => row.id === unit)!.label.toLowerCase()}.</p> : null}
              </form>
            )}
          </>
        );
      }}
    </Menu>
  );
}
