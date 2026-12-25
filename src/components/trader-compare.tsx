import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Bars, DayDetail, Facts, Section } from "@/components/profile-insights";
import { hold, signedMoney, signedPct, toneOf, type ProfileCoin } from "@/components/profile-parts";
import { getTraderCard, type CardTrade, type TraderCard } from "@/lib/leaderboard";
import type { DayPnl } from "@/lib/platform-profile-core";
import { compareCards, runningTotal, sharedCoins, tradingHabits, type CompareRow } from "@/lib/trader-compare-core";
import { cn, money } from "@/lib/utils";

const EMPTY = "rounded-2xl border border-line bg-panel p-5 text-sm text-muted";

/** Insights tab of a MemeTrack profile: how they trade, and where the money comes from. */
export function TraderInsights({ card, trades, days, sources }: { card: TraderCard; trades: CardTrade[]; days: DayPnl[]; sources: Record<string, string> }) {
  const habits = useMemo(() => tradingHabits(trades), [trades]);
  const coins = useMemo(() => (card.coins ?? []).filter((coin) => coin.sells > 0), [card.coins]);
  const wins = coins.filter((coin) => coin.realized > 0).sort((a, b) => b.realized - a.realized);
  const won = wins.reduce((sum, coin) => sum + coin.realized, 0);
  const bySource = useMemo(() => {
    const counts = new Map<string, number>();
    for (const trade of trades) {
      const label = sources[trade.source ?? ""] ?? "By hand";
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [trades, sources]);
  const active = days.filter((day) => day.pnl !== 0).length;

  if (!habits && active < 2 && !coins.length) return <section className={EMPTY}>Not enough trades yet to say how they trade. Check back after a few more.</section>;
  return (
    <>
      <DayDetail days={days} real range={84} />
      {habits ? (
        <Section title="How they trade" aside={`From the latest ${habits.trades} trades`}>
          <Facts
            rows={[
              { label: "Trades a day", value: habits.perDay.toFixed(habits.perDay >= 10 ? 0 : 1) },
              habits.avgBuy !== null ? { label: "Average buy", value: money(habits.avgBuy), hint: habits.biggestBuy ? `Biggest ${money(habits.biggestBuy)}` : undefined } : null,
              habits.hold !== null ? { label: "Time to first sell", value: hold(habits.hold), hint: `Middle of ${habits.matched} buys` } : null,
              { label: "Buys and sells", value: `${habits.buys} / ${habits.trades - habits.buys}` },
            ]}
          />
          <div className="mt-5 grid gap-5 border-t border-line pt-4 md:grid-cols-2">
            <div className="min-w-0">
              <h3 className="text-xs font-medium text-muted">When they trade (your time)</h3>
              <Bars rows={habits.hours.map((row) => ({ label: `From ${row.label}`, value: row.trades, text: String(row.trades) }))} />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs font-medium text-muted">How orders were placed</h3>
              <Bars rows={bySource.map(([label, count]) => ({ label, value: count, text: String(count) }))} />
            </div>
          </div>
        </Section>
      ) : null}
      {coins.length >= 2 ? (
        <Section title="Where the money comes from" aside={`${coins.length} coins closed`}>
          <Facts
            rows={[
              { label: "Coins in profit", value: `${wins.length} of ${coins.length}` },
              won > 0 ? { label: "From the best coin", value: `${Math.round((wins[0].realized / won) * 100)}%`, hint: "Of all winnings" } : null,
              won > 0 && wins.length > 3 ? { label: "From the best three", value: `${Math.round((wins.slice(0, 3).reduce((sum, coin) => sum + coin.realized, 0) / won) * 100)}%`, hint: "Of all winnings" } : null,
            ]}
          />
          <div className="mt-4 border-t border-line pt-4">
            <h3 className="text-xs font-medium text-muted">Biggest results by coin</h3>
            <Bars
              rows={[...coins]
                .sort((a, b) => Math.abs(b.realized) - Math.abs(a.realized))
                .slice(0, 8)
                .map((coin) => ({ label: coin.symbol, value: coin.realized, text: signedMoney(coin.realized), signed: true }))}
            />
          </div>
        </Section>
      ) : null}
    </>
  );
}

function show(value: number | null, unit: CompareRow["unit"], label: string) {
  if (value === null) return "—";
  if (unit === "pct") return label === "Win rate" ? `${Math.round(value)}%` : signedPct(value);
  if (unit === "ratio") return value.toFixed(2);
  if (unit === "count") return value.toLocaleString();
  return label === "Equity" || label === "Volume" ? money(value) : signedMoney(value);
}

type Pick = { id: string; name: string; me?: boolean };

/** Compare tab: this trader next to you, or next to anyone else on the board. */
export function TraderCompare({ card, board, onOpenCoin }: { card: TraderCard; board: Pick[]; onOpenCoin?: (coin: ProfileCoin) => void }) {
  const load = useServerFn(getTraderCard);
  const choices = useMemo(() => board.filter((row) => row.id !== card.id), [board, card.id]);
  const [picked, setPicked] = useState("");
  const otherId = choices.some((row) => row.id === picked) ? picked : (choices.find((row) => row.me)?.id ?? choices[0]?.id ?? "");
  const [other, setOther] = useState<TraderCard | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setOther(null);
    setFailed(false);
    if (!otherId) return;
    let live = true;
    void load({ data: otherId })
      .then((next) => live && (next.found ? setOther(next) : setFailed(true)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [otherId, load]);

  if (!otherId) return <section className={EMPTY}>There&apos;s no one else on the board to compare with yet.</section>;
  const nameA = card.me ? "You" : card.name;
  const nameB = other ? (other.me ? "You" : other.name) : "…";
  const rows = other ? compareCards(card, other) : [];
  const shared = other ? sharedCoins(card, other).slice(0, 8) : [];
  const score = { a: rows.filter((row) => row.ahead === "a").length, b: rows.filter((row) => row.ahead === "b").length };

  return (
    <Section title="Compare" aside={other ? `${nameA} ahead on ${score.a}, ${nameB} on ${score.b}` : undefined}>
      <label className="mt-3 flex max-w-sm items-center gap-3 text-sm">
        <span className="shrink-0 text-muted">With</span>
        <select value={otherId} onChange={(event) => setPicked(event.target.value)} className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-raise px-3 text-sm outline-none hover:border-faint">
          {choices.map((row) => (
            <option key={row.id} value={row.id}>
              {row.me ? `You (${row.name})` : row.name}
            </option>
          ))}
        </select>
      </label>
      {failed ? <p className="mt-4 text-sm text-muted">That profile didn&apos;t load. They may have hidden their results.</p> : null}
      {!other && !failed ? (
        <div role="status" className="skeleton mt-4 h-72 rounded-xl">
          <span className="sr-only">Loading the other trader…</span>
        </div>
      ) : null}
      {other ? (
        <>
          <Lines a={{ name: nameA, days: card.days }} b={{ name: nameB, days: other.days }} />
          <table className="mt-4 w-full table-fixed text-sm tabular-nums">
            <thead>
              <tr className="border-b border-line text-xs text-faint">
                <th scope="col" className="py-2 text-left font-medium">
                  Paper trading
                </th>
                <th scope="col" className="truncate py-2 pl-2 text-right font-medium">
                  {nameA}
                </th>
                <th scope="col" className="truncate py-2 pl-2 text-right font-medium">
                  {nameB}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-b border-line/50 last:border-b-0">
                  <th scope="row" className="py-2 text-left font-normal text-muted">
                    {row.label}
                  </th>
                  {(["a", "b"] as const).map((side) => (
                    <td key={side} className={cn("py-2 pl-2 text-right", row.ahead === side ? "font-bold text-fg" : "text-muted")}>
                      {show(row[side], row.unit, row.label)}
                      {row.ahead === side ? <span className="sr-only"> (ahead)</span> : null}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <h3 className="mt-5 text-xs font-medium text-muted">Coins you&apos;ll find in both records</h3>
          {shared.length ? (
            <ul className="mt-1 divide-y divide-line/50 text-sm tabular-nums">
              {shared.map((coin) => (
                <li key={`${coin.chain}:${coin.address}`} className="grid grid-cols-3 items-center py-1">
                  <button
                    type="button"
                    disabled={!onOpenCoin}
                    onClick={() => onOpenCoin?.({ symbol: coin.symbol, chain: coin.chain, address: coin.address })}
                    className="min-h-8 truncate text-left font-semibold enabled:hover:underline"
                  >
                    {coin.symbol}
                  </button>
                  <span className={cn("text-right", toneOf(coin.a))}>{signedMoney(coin.a)}</span>
                  <span className={cn("text-right", toneOf(coin.b))}>{signedMoney(coin.b)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-muted">None so far.</p>
          )}
        </>
      ) : null}
    </Section>
  );
}

/** Two running totals of closed P&L over 12 weeks. The second line is dashed, so colour isn't the only cue. */
function Lines({ a, b }: { a: { name: string; days: number[] }; b: { name: string; days: number[] } }) {
  const x = runningTotal(a.days);
  const y = runningTotal(b.days);
  const last = Math.max(x.length, y.length) - 1;
  const [at, setAt] = useState<number | null>(null);
  if (last < 1) return null;
  const lo = Math.min(0, ...x, ...y);
  const span = Math.max(0, ...x, ...y) - lo || 1;
  const py = (value: number) => 94 - ((value - lo) / span) * 88;
  const path = (values: number[]) => values.map((value, i) => `${((i / last) * 100).toFixed(2)},${py(value).toFixed(2)}`).join(" ");
  const i = at ?? last;
  const day = new Date(Date.now() - (last - i) * 86_400_000).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <figure className="mt-4">
      <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs tabular-nums">
        <span className="text-faint">Closed P&amp;L over 12 weeks, {at === null ? "today" : day}</span>
        {[
          { ...a, value: x[i], dash: false },
          { ...b, value: y[i], dash: true },
        ].map((line) => (
          <span key={line.dash ? "b" : "a"} className="flex items-center gap-1.5">
            <svg aria-hidden width="18" height="6">
              <line x1="0" x2="18" y1="3" y2="3" strokeWidth="2" stroke={line.dash ? "var(--color-fg)" : "var(--color-hot)"} strokeDasharray={line.dash ? "4 3" : undefined} />
            </svg>
            <span className="text-muted">{line.name}</span>
            <span className="font-semibold">{signedMoney(line.value ?? 0)}</span>
          </span>
        ))}
      </figcaption>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        role="img"
        aria-label={`${a.name} ${signedMoney(x[last] ?? 0)}, ${b.name} ${signedMoney(y[last] ?? 0)} closed over 12 weeks`}
        className="mt-2 h-44 w-full"
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setAt(Math.min(last, Math.max(0, Math.round(((event.clientX - rect.left) / rect.width) * last))));
        }}
        onPointerLeave={() => setAt(null)}
      >
        <line x1="0" x2="100" y1={py(0)} y2={py(0)} stroke="var(--color-line)" vectorEffect="non-scaling-stroke" />
        {at !== null ? <line x1={(at / last) * 100} x2={(at / last) * 100} y1="0" y2="100" stroke="var(--color-faint)" vectorEffect="non-scaling-stroke" /> : null}
        <polyline points={path(y)} fill="none" stroke="var(--color-fg)" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
        <polyline points={path(x)} fill="none" stroke="var(--color-hot)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
    </figure>
  );
}
