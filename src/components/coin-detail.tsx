import type { ReactNode } from "react";
import { flowNote, flowRows, shareText, sizeWithin, tradeDepth, type DetailCoin, type Fact } from "@/lib/coin-detail-core";
import { cn, money } from "@/lib/utils";

/**
 * Detail cards for one coin: trading by time window, what a trade of each size costs, and the
 * facts sheet. Used by the desk's coin page and the public page (/c/...), which is always dark,
 * so the colours come from a skin instead of the desk theme.
 */
const SKINS = {
  desk: { card: "rounded-xl border border-line/70 bg-raise/50 p-3", muted: "text-muted", faint: "text-faint", strong: "text-fg", track: "bg-chip", line: "border-line/60" },
  public: { card: "rounded-2xl bg-white/[0.04] p-4 ring-1 ring-inset ring-white/10 sm:p-5", muted: "text-white/70", faint: "text-white/55", strong: "text-white", track: "bg-white/10", line: "border-white/10" },
} as const;
export type DetailSkin = keyof typeof SKINS;

const signed = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(Math.abs(value) >= 100 ? 0 : 1)}%`;
const tone = (value: number) => (Math.abs(value) < 0.05 ? undefined : value > 0 ? "text-up" : "text-down");

function Panel({ skin, title, aside, children }: { skin: DetailSkin; title: string; aside?: ReactNode; children: ReactNode }) {
  const s = SKINS[skin];
  return (
    <section className={cn("min-w-0", s.card)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className={cn("text-sm font-semibold tracking-tight", s.strong)}>{title}</h2>
        {aside ? <span className={cn("shrink-0 text-[0.6875rem]", s.faint)}>{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** Price move, volume and buys against sells over 5m, 1h, 6h and 24h. */
export function ActivityCard({ coin, skin = "desk", now }: { coin: DetailCoin; skin?: DetailSkin; /** Fixed clock for server-rendered pages. */ now?: number }) {
  const s = SKINS[skin];
  const rows = flowRows(coin, now);
  const note = flowNote(rows);
  return (
    <Panel skin={skin} title="Trading activity">
      <table className="mt-2 w-full table-fixed text-xs tabular-nums">
        <caption className="sr-only">Price change, volume, buys and sells by time window</caption>
        <thead>
          <tr className={cn("text-left text-[0.6875rem]", s.faint)}>
            <th scope="col" className="w-9 pb-1 font-medium">
              <span className="sr-only">Window</span>
            </th>
            <th scope="col" className="w-16 pb-1 text-right font-medium">Price</th>
            <th scope="col" className="w-[4.5rem] pb-1 text-right font-medium">Volume</th>
            <th scope="col" className="pb-1 pl-4 font-medium">Buys / sells</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={cn("border-t", s.line)}>
              <th scope="row" className={cn("py-2 text-left font-medium", s.muted)}>
                {row.label}
              </th>
              <td className={cn("py-2 text-right font-semibold", tone(row.change) ?? s.strong)}>{signed(row.change)}</td>
              <td className={cn("py-2 text-right", s.strong)}>{row.volume == null ? "—" : money(row.volume)}</td>
              <td className="py-2 pl-4">
                {row.buyShare == null ? (
                  <span className={s.faint}>{row.buys == null ? "—" : "No trades"}</span>
                ) : (
                  <>
                    <span className="flex justify-between gap-2 text-[0.6875rem]">
                      <span className="text-up">{(row.buys ?? 0).toLocaleString("en-US")}</span>
                      <span className="text-down">{(row.sells ?? 0).toLocaleString("en-US")}</span>
                    </span>
                    <span aria-hidden className="mt-1 flex h-1 gap-px overflow-hidden rounded-full">
                      <span className="bg-up" style={{ width: `${row.buyShare * 100}%` }} />
                      <span className="flex-1 bg-down" />
                    </span>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {note ? <p className={cn("mt-1.5 text-[0.6875rem] leading-snug", s.muted)}>{note}</p> : null}
    </Panel>
  );
}

/** What the pool takes from a trade of each size. */
export function DepthCard({ coin, skin = "desk" }: { coin: DetailCoin & { dex: string }; skin?: DetailSkin }) {
  const s = SKINS[skin];
  // A pump.fun bonding curve isn't a 50/50 pool, so the estimate would be wrong there.
  const rows = coin.dex === "pumpfun" ? [] : tradeDepth(coin.liquidity);
  if (!rows.length) return null;
  const easy = sizeWithin(coin.liquidity, 0.02) ?? 0;
  return (
    <Panel skin={skin} title="Price impact by size" aside="estimate, one way">
      <ul className="mt-2.5 flex flex-col gap-2 text-xs tabular-nums">
        {rows.map((row) => (
          <li key={row.usd} className="grid grid-cols-[3.25rem_minmax(0,1fr)_3rem_4rem] items-center gap-2">
            <span className={cn("font-medium", s.strong)}>${row.usd.toLocaleString("en-US")}</span>
            <span aria-hidden className={cn("h-1.5 overflow-hidden rounded-full", s.track)}>
              <span className={cn("block h-full rounded-full", row.cost >= 0.1 ? "bg-down" : row.cost >= 0.02 ? "bg-hot" : "bg-up")} style={{ width: `${Math.max(1.5, Math.min(100, row.cost * 200))}%` }} />
            </span>
            <span className={cn("text-right font-semibold", row.cost >= 0.1 ? "text-down" : s.strong)}>{shareText(row.cost)}</span>
            <span className={cn("text-right", s.faint)}>-{money(row.costUsd)}</span>
          </li>
        ))}
      </ul>
      <p className={cn("mt-2.5 text-[0.6875rem] leading-snug", s.muted)}>
        Trades up to about <span className={cn("font-semibold", s.strong)}>{money(easy)}</span> fill within 2% of the shown price. Worked out from {money(coin.liquidity)} of liquidity as a simple 50/50 pool, before fees. The ticket shows the real quote.
      </p>
    </Panel>
  );
}

const FACT_TONE = { up: "text-up", down: "text-down", hot: "text-hot" } as const;

/** Label and value rows. */
export function FactsCard({ title, aside, facts, skin = "desk", children }: { title: string; aside?: ReactNode; facts: Fact[]; skin?: DetailSkin; children?: ReactNode }) {
  const s = SKINS[skin];
  return (
    <Panel skin={skin} title={title} aside={aside}>
      <dl className="mt-1.5 text-xs">
        {facts.map((fact) => (
          <div key={fact.label} title={fact.hint} className={cn("flex items-baseline justify-between gap-3 border-b py-1.5", s.line)}>
            <dt className={s.muted}>{fact.label}</dt>
            <dd className={cn("text-right font-semibold tabular-nums", fact.tone ? FACT_TONE[fact.tone] : s.strong)}>{fact.value}</dd>
          </div>
        ))}
      </dl>
      {children}
    </Panel>
  );
}
