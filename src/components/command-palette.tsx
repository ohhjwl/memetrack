import { CornerDownLeft, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChainChip } from "@/components/chain-chip";
import { useModal } from "@/lib/a11y";
import { PALETTE_COMMANDS, filterCommands, rankCoins, type PaletteCommand } from "@/lib/command-palette-core";
import type { Token } from "@/lib/market";
import { cn, money, pct } from "@/lib/utils";

type Row = { key: string; kind: "coin"; coin: Token } | { key: string; kind: "command"; command: PaletteCommand };

/**
 * Ctrl/Cmd + K palette: jump to a coin, a view or an action from the keyboard. Coins come from the
 * desk's current list (trending, watchlist, whatever is loaded) with your recently opened ones first.
 */
const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function CommandPalette({
  open,
  coins,
  recentIds,
  hideLayout,
  onClose,
  onCoin,
  onCommand,
}: {
  open: boolean;
  coins: readonly Token[];
  recentIds: readonly string[];
  /** The layout editor is desktop only. */
  hideLayout: boolean;
  onClose: () => void;
  onCoin: (coin: Token) => void;
  onCommand: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  useModal(ref, open, onClose);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
    }
  }, [open]);

  const rows = useMemo<Row[]>(() => {
    const usable = PALETTE_COMMANDS.filter((command) => !(hideLayout && command.id === "layout"));
    const found = rankCoins(coins, query, recentIds, query.trim() ? 6 : 5);
    const list: Row[] = found.map((coin) => ({ key: `coin:${coin.id}`, kind: "coin", coin }));
    for (const command of filterCommands(usable, query)) list.push({ key: `cmd:${command.id}`, kind: "command", command });
    return list;
  }, [coins, hideLayout, query, recentIds]);

  const current = Math.min(active, Math.max(rows.length - 1, 0));
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-row="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  if (!open) return null;

  function run(row: Row | undefined) {
    if (!row) return;
    onClose();
    if (row.kind === "coin") onCoin(row.coin);
    else onCommand(row.command.id);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((current + 1) % Math.max(rows.length, 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current - 1 + Math.max(rows.length, 1)) % Math.max(rows.length, 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(rows[current]);
    }
  }

  let lastHeading = "";
  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-bg/75 p-3 pt-[10vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="shadow-pop guide-in flex max-h-[min(30rem,80dvh)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-line bg-panel outline-none"
      >
        <h2 id={titleId} className="sr-only">
          Command palette
        </h2>
        <div className="flex items-center gap-2 border-b border-line px-3.5">
          <Search aria-hidden className="size-4 shrink-0 text-faint" />
          <input
            data-autofocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={rows.length ? `${listId}-${current}` : undefined}
            aria-label="Search coins, views and actions"
            placeholder="Search coins, jump to a view, run an action…"
            autoComplete="off"
            spellCheck={false}
            className="palette-input h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
          />
          <kbd className="hidden rounded-md border border-line bg-raise px-1.5 font-sans text-[0.6875rem] text-faint sm:block">Esc</kbd>
        </div>
        <div ref={listRef} id={listId} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-1.5">
          
          {rows.map((row, index) => {
            const heading = row.kind === "coin" ? (query.trim() ? "Coins" : "Recent coins") : row.command.group;
            const showHeading = heading !== lastHeading;
            lastHeading = heading;
            const selected = index === current;
            return (
              <div key={row.key} role="presentation">
                {showHeading ? (
                  <p role="presentation" aria-hidden className="eyebrow px-2.5 pt-2 pb-1">
                    {heading}
                  </p>
                ) : null}
                <div
                  id={`${listId}-${index}`}
                  data-row={index}
                  role="option"
                  aria-selected={selected}
                  onMouseMove={() => setActive(index)}
                  onClick={() => run(row)}
                  className={cn("flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm", selected ? "bg-raise" : "")}
                >
                  {row.kind === "coin" ? (
                    <>
                      {row.coin.image ? (
                        <img src={row.coin.image} alt="" loading="lazy" className="size-6 shrink-0 rounded-full bg-chip object-cover" />
                      ) : (
                        <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-chip text-[0.625rem] font-bold text-muted">
                          {row.coin.symbol.slice(0, 1)}
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-semibold">{row.coin.symbol}</span> <span className="text-muted">{row.coin.name}</span>
                      </span>
                      <ChainChip chain={row.coin.chain} />
                      <span className="shrink-0 text-xs text-faint tabular-nums">{money(row.coin.marketCap)}</span>
                      <span className={cn("w-14 shrink-0 text-right text-xs tabular-nums", (row.coin.change.h24 ?? 0) >= 0 ? "text-up" : "text-down")}>
                        {pct(row.coin.change.h24 ?? 0)}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate">{row.command.label}</span>
                      {row.command.shortcut ? (
                        <kbd className="rounded-md border border-line bg-panel px-1.5 font-sans text-[0.6875rem] text-faint">{row.command.shortcut}</kbd>
                      ) : null}
                    </>
                  )}
                  {selected ? <CornerDownLeft aria-hidden className="size-3.5 shrink-0 text-faint" /> : null}
                </div>
              </div>
            );
          })}
        </div>
        <p role="status" className={rows.length === 0 ? "px-3 py-6 text-center text-sm text-muted" : "sr-only"}>
          {rows.length === 0 ? `Nothing matches “${query.trim()}”.` : `${rows.length} result${rows.length === 1 ? "" : "s"}`}
        </p>
        <div className="flex items-center gap-3 border-t border-line px-3.5 py-2 text-[0.6875rem] text-faint">
          <span>
            <kbd className="font-sans">↑↓</kbd> move
          </span>
          <span>
            <kbd className="font-sans">Enter</kbd> open
          </span>
          <span className="ml-auto">
            <kbd className="font-sans">{isMac() ? "Cmd" : "Ctrl"}</kbd> + <kbd className="font-sans">K</kbd> anywhere
          </span>
        </div>
      </div>
    </div>
  );
}
