import { X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useModal } from "@/lib/a11y";
import { holdLabel } from "@/lib/portfolio-analytics-core";
import { cleanTag, cleanTags, customTags, editedEntry, hasContent, MAX_NOTE, MAX_TAG_LENGTH, MAX_TAGS, TAG_GROUPS, tagId, type JournalEntries, type JournalEntry, type JournalTarget } from "@/lib/trade-journal-core";
import { cn, money, pnl } from "@/lib/utils";

/** The journal editor for one buy or sell: pick tags, write a note. */
export function JournalSheet({
  target,
  entries,
  onSave,
  onClose,
}: {
  target: JournalTarget;
  entries: JournalEntries;
  onSave: (entry: JournalEntry) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const noteId = useId();
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, true, onClose);
  const saved = entries[target.key];
  const [tags, setTags] = useState<string[]>(saved?.tags ?? []);
  const [note, setNote] = useState(saved?.note ?? "");
  const [own, setOwn] = useState("");
  const { trade } = target;

  const picked = new Set(tags.map(tagId));
  const full = tags.length >= MAX_TAGS;
  // The buys' tags count on this sell already, so they are shown, not picked again.
  const buys = trade.buys.map((id) => entries[id]).filter((entry) => hasContent(entry));
  const fromBuys = [...new Map(buys.flatMap((entry) => entry.tags).map((tag) => [tagId(tag), tag])).values()];
  const presets = new Set(TAG_GROUPS.flatMap((group) => group.tags).map(tagId));
  const mine = [...new Map([...customTags(entries), ...tags.filter((tag) => !presets.has(tagId(tag)))].map((tag) => [tagId(tag), tag])).values()];
  const groups = [
    ...TAG_GROUPS.filter((group) => trade.side === "sell" || group.label !== "How you got out"),
    ...(mine.length ? [{ label: "Your tags", tags: mine }] : []),
  ];

  const toggle = (tag: string) => setTags((current) => (current.some((item) => tagId(item) === tagId(tag)) ? current.filter((item) => tagId(item) !== tagId(tag)) : cleanTags([...current, tag])));
  const withTyped = () => (cleanTag(own) ? cleanTags([...tags, own]) : tags);
  const addOwn = () => {
    setTags(withTyped());
    setOwn("");
  };
  const dirty = note !== (saved?.note ?? "") || own.trim() !== "" || tags.join("|") !== (saved?.tags ?? []).join("|");
  const save = (nextTags: string[], nextNote: string) => {
    onSave(editedEntry(target, nextTags, nextNote, entries));
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-bg/70 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => (dirty ? undefined : onClose())}>
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="journal-sheet"
        className="shadow-pop max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-line bg-panel px-5 pt-5 outline-none sm:max-w-lg sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate font-display text-2xl font-bold tracking-[-0.03em]">
              {trade.symbol} {trade.side}
            </h2>
            <p className="mt-0.5 text-xs tabular-nums text-muted">
              {trade.pnl != null ? <span className={cn("font-semibold", trade.pnl >= 0 ? "text-up" : "text-down")}>{pnl(trade.pnl)} </span> : null}
              {[
                trade.pnl != null ? `on ${money(trade.cost)}` : money(trade.usd),
                trade.holdMs != null ? `held ${holdLabel(trade.holdMs)}` : "",
                trade.source,
                new Date(trade.time).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <button data-autofocus type="button" aria-label="Close" onClick={onClose} className="grid size-9 shrink-0 place-items-center rounded-full text-faint hover:bg-raise hover:text-fg">
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {buys.length ? (
          <div className="mt-4 rounded-xl bg-raise px-3 py-2.5 text-xs text-muted">
            <p>
              From when you bought{fromBuys.length ? ": " : ""}
              {fromBuys.length ? <span className="font-medium text-fg">{fromBuys.join(", ")}</span> : null}
            </p>
            {buys.map((entry) => (entry.note ? <p key={entry.key} className="mt-1 whitespace-pre-line break-words text-fg">{entry.note}</p> : null))}
          </div>
        ) : null}

        {groups.map((group) => (
          <fieldset key={group.label} className="mt-4">
            <legend className="text-xs font-semibold text-muted">{group.label}</legend>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {group.tags.map((tag) => {
                const on = picked.has(tagId(tag));
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={on}
                    disabled={!on && full}
                    onClick={() => toggle(tag)}
                    className={cn(
                      "h-9 max-w-full truncate rounded-full px-3.5 text-sm font-medium transition-colors disabled:opacity-40",
                      on ? "bg-hot text-bg" : "border border-line text-muted hover:bg-raise hover:text-fg",
                    )}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
        <form
          className="mt-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            addOwn();
          }}
        >
          <input
            value={own}
            onChange={(event) => setOwn(event.target.value)}
            maxLength={MAX_TAG_LENGTH}
            disabled={full}
            aria-label="Add your own tag"
            placeholder={full ? `${MAX_TAGS} tags is the most per trade` : "Add your own tag"}
            className="h-10 min-w-0 flex-1 rounded-full border border-line bg-raise px-4 text-sm outline-none focus:border-hot"
          />
          <button type="submit" disabled={full || !cleanTag(own)} className="h-10 rounded-full bg-chip px-4 text-sm font-medium hover:bg-line disabled:opacity-40">
            Add
          </button>
        </form>

        <label htmlFor={noteId} className="mt-4 block text-xs font-semibold text-muted">
          Note
        </label>
        <textarea
          id={noteId}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={MAX_NOTE}
          rows={4}
          placeholder={trade.side === "buy" ? "Why this coin, and where would you get out?" : "What went right or wrong? What would you do again?"}
          className="mt-1.5 w-full resize-y rounded-xl border border-line bg-raise px-3.5 py-2.5 text-sm outline-none focus:border-hot"
        />
        <p className="mt-1 text-xs text-faint">Only you can see your journal.</p>

        <div className="pb-safe sticky bottom-0 -mx-5 mt-3 border-t border-line bg-panel px-5">
          <div className="flex items-center gap-2 py-3">
            <button type="button" onClick={() => save(withTyped(), note)} className="h-11 flex-1 rounded-full bg-hot text-sm font-semibold text-bg">
            Save
          </button>
          {hasContent(saved) ? (
            <button type="button" onClick={() => save([], "")} className="h-11 rounded-full border border-line px-4 text-sm font-medium text-muted hover:border-down/50 hover:text-down">
              Delete entry
            </button>
          ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
