import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, ExternalLink, Plus, Trash2 } from "lucide-react";
import { getSeasonAdmin, markSeasonReward, updateSeasonPrizes, type AwardRecord, type SeasonAdmin } from "@/lib/season";
import { MAX_PRIZE_PLACES, placeLabel, weekLabel, type SeasonPrize } from "@/lib/contest-core";
import { MAX_PRIZE_DAYS, MAX_REWARD_CHARS, cleanTx, prizeText, rewardStatusLabel, seasonTitle } from "@/lib/season-core";
import { cn, pnl } from "@/lib/utils";

/** Admin desk "Seasons" tab: prize editor and the winner records (who is owed a hand-paid reward). */
export function SeasonAdminDesk() {
  const load = useServerFn(getSeasonAdmin);
  const [data, setData] = useState<SeasonAdmin | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(() => {
    void load()
      .then((next) => {
        setData(next);
        setError("");
      })
      .catch(() => setError("Couldn't load seasons."));
  }, [load]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (error) return <p className="text-sm text-down">{error}</p>;
  if (!data) return <div className="h-40 animate-pulse rounded-2xl bg-raise" />;

  const owed = data.awards.filter((award) => award.rewardStatus === "owed");
  return (
    <>
      <div>
        <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Seasons</h2>
        <p className="text-sm text-muted">
          {seasonTitle(data.week)} runs {weekLabel(data.week)}. Plan days are added automatically when a season ends. Any other reward (for example
          SOL) shows to traders and lands here as owed, for you to send and mark.
        </p>
      </div>
      <PrizeEditor data={data} onSaved={refresh} />
      <section className="rounded-2xl border border-line bg-panel" aria-labelledby="season-awards">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h3 id="season-awards" className="text-sm font-semibold tracking-tight">
            Winner records
          </h3>
          <span className={cn("text-[11px] font-medium", owed.length ? "text-hot" : "text-faint")}>
            {owed.length ? `${owed.length} reward${owed.length === 1 ? "" : "s"} to send` : "Nothing owed"}
          </span>
        </div>
        {data.awards.length === 0 ? (
          <p className="px-4 py-5 text-sm text-muted">Winners show up here once the first season ends.</p>
        ) : (
          <ul>
            {data.awards.map((award) => (
              <AwardRow key={`${award.week}-${award.userId}`} award={award} onChanged={refresh} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function PrizeEditor({ data, onSaved }: { data: SeasonAdmin; onSaved: () => void }) {
  const save = useServerFn(updateSeasonPrizes);
  const [from, setFrom] = useState<"this" | "next">("next");
  const base = from === "this" ? data.thisWeek : data.nextWeek;
  const [draft, setDraft] = useState<SeasonPrize[]>(base);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft((from === "this" ? data.thisWeek : data.nextWeek).map((prize) => ({ ...prize })));
  }, [data, from]);

  function patch(index: number, change: Partial<SeasonPrize>) {
    setDraft((list) => list.map((prize, at) => (at === index ? { ...prize, ...change } : prize)));
  }

  function submit() {
    setBusy(true);
    void save({ data: { prizes: draft, from } })
      .then(() => {
        toast(from === "this" ? `Prizes updated for ${seasonTitle(data.week)}` : "Prizes saved from next season on");
        onSaved();
      })
      .catch(() => toast("Couldn't save the prizes"))
      .finally(() => setBusy(false));
  }

  return (
    <section className="rounded-2xl border border-line bg-panel p-4" aria-labelledby="season-prizes">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="season-prizes" className="text-sm font-semibold tracking-tight">
          Prizes
        </h3>
        <div role="radiogroup" aria-label="Applies from" className="flex rounded-full border border-line bg-raise p-0.5">
          {(
            [
              ["this", `This season (${data.season})`],
              ["next", `From next season (${data.season + 1})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={from === id}
              onClick={() => setFrom(id)}
              className={cn("h-7 rounded-full px-3 text-xs font-medium", from === id ? "bg-hot text-bg" : "text-muted hover:text-fg")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-muted">
        Plan days (0–{MAX_PRIZE_DAYS}) are granted by the site. The reward text is shown as is and you pay it by hand. Up to {MAX_PRIZE_PLACES} places.
      </p>
      <ol className="mt-3 space-y-2">
        {draft.map((prize, index) => (
          <li key={index} className="flex flex-wrap items-center gap-2">
            <span className="w-9 shrink-0 text-sm font-semibold text-muted">{placeLabel(index + 1)}</span>
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_PRIZE_DAYS}
                value={prize.planDays}
                onChange={(event) => patch(index, { planDays: Math.max(0, Math.min(MAX_PRIZE_DAYS, Math.floor(Number(event.target.value) || 0))) })}
                className="h-9 w-16 rounded-lg border border-line bg-raise px-2 text-sm tabular-nums text-fg"
                aria-label={`${placeLabel(index + 1)} plan days`}
              />
              plan days
            </label>
            <span className="text-xs text-faint">+</span>
            <input
              type="text"
              value={prize.reward}
              maxLength={MAX_REWARD_CHARS}
              placeholder="Reward you send, e.g. 0.5 SOL"
              onChange={(event) => patch(index, { reward: event.target.value })}
              className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-raise px-2.5 text-sm text-fg placeholder:text-faint"
              aria-label={`${placeLabel(index + 1)} reward`}
            />
            <button
              type="button"
              onClick={() => setDraft((list) => list.filter((_, at) => at !== index))}
              aria-label={`Remove ${placeLabel(index + 1)} place`}
              className="tap grid size-9 place-items-center rounded-full text-faint hover:bg-raise hover:text-down"
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {draft.length < MAX_PRIZE_PLACES ? (
          <button
            type="button"
            onClick={() => setDraft((list) => [...list, { place: list.length + 1, planDays: 0, reward: "" }])}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-line px-3 text-xs font-medium text-muted hover:bg-raise hover:text-fg"
          >
            <Plus className="size-3.5" aria-hidden />
            Add place
          </button>
        ) : null}
        <span className="min-w-0 flex-1 truncate text-xs text-faint">
          {draft.length ? draft.map((prize, index) => `${placeLabel(index + 1)}: ${prizeText(prize) || "nothing"}`).join(" · ") : "No prizes (bragging rights only)"}
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={submit}
          className="h-8 rounded-full bg-hot px-4 text-xs font-semibold text-bg disabled:opacity-50"
        >
          Save prizes
        </button>
      </div>
    </section>
  );
}

function AwardRow({ award, onChanged }: { award: AwardRecord; onChanged: () => void }) {
  const mark = useServerFn(markSeasonReward);
  const [tx, setTx] = useState(award.rewardTx);
  const [busy, setBusy] = useState(false);

  function set(status: "owed" | "sent" | "void") {
    if (status === "sent" && tx && !cleanTx(tx)) {
      toast("That doesn't look like a Solana transaction signature");
      return;
    }
    setBusy(true);
    void mark({ data: { week: award.week, userId: award.userId, status, tx } })
      .then(() => {
        toast(status === "sent" ? "Marked sent" : status === "void" ? "Marked void" : "Marked owed");
        onChanged();
      })
      .catch(() => toast("Couldn't update that reward"))
      .finally(() => setBusy(false));
  }

  return (
    <li className="border-b border-line/60 px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm">
          <span className="font-semibold">{award.name}</span>{" "}
          <span className="text-faint">
            {placeLabel(award.place)} · {seasonTitle(award.week)}
          </span>
        </p>
        <p className={cn("text-sm font-semibold tabular-nums", award.pnl >= 0 ? "text-up" : "text-down")}>{pnl(award.pnl)}</p>
      </div>
      <p className="text-xs text-muted">{award.email}</p>
      <p className="mt-1 text-xs text-muted">
        {award.planDays ? `${award.planDays} plan days: ${award.appliedAs ? appliedLabel(award.appliedAs) : "not yet"}` : "No plan days"}
        {award.reward ? ` · ${award.reward}` : ""}
        {award.rewardStatus ? (
          <span
            className={cn(
              "ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
              award.rewardStatus === "owed" ? "bg-hot/15 text-hot" : award.rewardStatus === "sent" ? "bg-up/10 text-up" : "bg-chip text-faint",
            )}
          >
            {rewardStatusLabel(award.rewardStatus)}
          </span>
        ) : null}
      </p>
      {award.reward ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {award.wallet ? (
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(award.wallet).then(() => toast("Wallet copied"))}
              className="inline-flex h-8 max-w-full items-center gap-1 rounded-full border border-line px-3 font-mono text-[11px] text-muted hover:bg-raise hover:text-fg"
              title="Copy the winner's first saved wallet"
            >
              <Copy className="size-3 shrink-0" aria-hidden />
              <span className="truncate">
                {award.wallet.slice(0, 4)}…{award.wallet.slice(-4)}
              </span>
            </button>
          ) : (
            <span className="text-[11px] text-faint">No saved wallet: ask them to add one</span>
          )}
          <input
            type="text"
            value={tx}
            onChange={(event) => setTx(event.target.value.trim())}
            placeholder="Transaction signature (optional)"
            className="h-8 min-w-0 flex-1 rounded-full border border-line bg-raise px-3 font-mono text-[11px] text-fg placeholder:font-sans placeholder:text-faint"
            aria-label="Transaction signature"
          />
          {award.rewardTx ? (
            <a
              href={`https://solscan.io/tx/${award.rewardTx}`}
              target="_blank"
              rel="noreferrer"
              aria-label="Open on Solscan"
              className="tap grid size-8 place-items-center rounded-full text-muted hover:bg-raise hover:text-fg"
            >
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          ) : null}
          <button
            type="button"
            disabled={busy}
            onClick={() => set("sent")}
            className="h-8 rounded-full bg-hot px-3 text-xs font-semibold text-bg disabled:opacity-50"
          >
            Mark sent
          </button>
          {award.rewardStatus !== "owed" ? (
            <button type="button" disabled={busy} onClick={() => set("owed")} className="h-8 rounded-full border border-line px-3 text-xs font-medium hover:bg-raise">
              Owed
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => set("void")} className="h-8 rounded-full border border-line px-3 text-xs font-medium hover:bg-raise">
              Void
            </button>
          )}
        </div>
      ) : null}
    </li>
  );
}

function appliedLabel(value: string) {
  if (value === "days") return "added";
  if (value === "credit") return "card credit";
  if (value === "none") return "already had open access";
  if (value === "pending") return "being added";
  return value;
}
