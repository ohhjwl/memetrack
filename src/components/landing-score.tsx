import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type { LaunchCheck } from "@/lib/launch-check-core";
import type { RugReport } from "@/lib/market";
import { scoreRug, type Grade } from "@/lib/safety";
import { cn } from "@/lib/utils";

/**
 * How a coin gets its score, shown by scoring one. The sample coin goes through the same
 * scoreRug() the desk uses, so the numbers here can't drift from the real ones.
 */

type Problem = "mint" | "freeze" | "unlocked" | "whale" | "dev" | "rugged" | "bundle";

const PROBLEMS: { id: Problem; label: string; why: string }[] = [
  { id: "mint", label: "Minting is still on", why: "The team can print more coins and sell them to you." },
  { id: "freeze", label: "Freezing is still on", why: "They can lock your wallet so you can't sell." },
  { id: "unlocked", label: "Liquidity isn't locked", why: "The pool you'd sell into can be pulled out." },
  { id: "whale", label: "One wallet holds 55%", why: "When that wallet sells, the price goes with it." },
  { id: "dev", label: "The dev kept 22%", why: "The person who made it can still cash out on you." },
  { id: "rugged", label: "The dev rugged a coin before", why: "The most useful thing to know, and the easiest to miss." },
  { id: "bundle", label: "Bundled at launch", why: "Linked wallets bought 30% in the first block." },
];

const GRADE_LINE: Record<Grade, string> = {
  Safe: "Nothing here looks wrong. That still isn't a promise.",
  Caution: "Tradeable, but know what you're holding.",
  Danger: "Most people should stay out of this one.",
  Unknown: "Not enough to go on.",
};

function sample(on: Set<Problem>) {
  const top = on.has("whale") ? 55 : 2.4;
  const rug: RugReport = {
    label: "Good",
    score: 1,
    normalised: 1,
    locked: on.has("unlocked") ? 0 : 100,
    holders: [{ address: "sample", pct: top }],
    wallets: [top, 2.1, 1.8, 1.5, 1.2].map((pct, index) => ({ address: `sample${index}`, pct, insider: false })),
    totalHolders: 4200,
    insiders: 0,
    risks: [],
    dangers: [],
    warnings: [],
    mintOn: on.has("mint"),
    freezeOn: on.has("freeze"),
    creator: "sample-creator",
    devPct: on.has("dev") ? 22 : 1.2,
    devLaunches: on.has("rugged") ? 1 : 0,
    rugged: false,
  };
  const check: LaunchCheck = {
    mint: "sample",
    checkedAt: 0,
    scan: {
      status: "done",
      deployer: "sample-creator",
      openSlot: 1,
      openAt: 0,
      devPct: 1.2,
      bundle: on.has("bundle") ? Array.from({ length: 6 }, (_, index) => ({ owner: `linked${index}`, pct: 5 })) : [],
      bundlePct: on.has("bundle") ? 30 : 0,
      snipers: [],
      sniperPct: 0,
    },
    dev: on.has("rugged") ? { deployer: "sample-creator", checked: 1, total: 1, dead: 1, bestMc: 0, ruggedFlag: true } : null,
  };
  return scoreRug(rug, check);
}

const WEIGHT = { rug: 35, holders: 25, dev: 20, launch: 20 } as const;

export function ScoreSection() {
  const [on, setOn] = useState<Set<Problem>>(() => new Set<Problem>(["whale", "dev"]));
  const result = sample(on);
  const score = result.score ?? 0;

  function toggle(id: Problem) {
    setOn((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  return (
    <section id="score" className="landing-dark py-16 sm:py-24">
      <div className="mx-auto max-w-[84rem] px-4 sm:px-8">
        <div className="grid gap-x-16 gap-y-5 lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-end">
          <h2 className="font-display text-5xl font-bold leading-[0.92] sm:text-7xl">Break a coin and watch its score drop.</h2>
          <p className="text-lg leading-snug text-[var(--land-muted)]">
            Every coin gets 0 to 100 from four checks. Tick what&apos;s wrong with this sample coin. It&apos;s scored by the same code as the real ones.
          </p>
        </div>

        <div className="mt-12 grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <fieldset className="min-w-0">
            <legend className="sr-only">What&apos;s wrong with the sample coin</legend>
            {PROBLEMS.map((item) => (
              <label key={item.id} className="flex cursor-pointer items-start gap-4 border-t border-[var(--land-line)] py-3 hover:bg-[#2e2122]">
                <input type="checkbox" checked={on.has(item.id)} onChange={() => toggle(item.id)} className="mt-0.5 size-5 shrink-0 accent-[#f5c8c9]" />
                <span>
                  <span className="block font-semibold">{item.label}</span>
                  <span className="block text-[0.9375rem] leading-snug text-[var(--land-muted)]">{item.why}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <div className="min-w-0">
            <div role="status" className="flex items-end gap-5">
              <p className="font-display text-[8rem] font-bold leading-[0.78] tabular-nums sm:text-[13rem]">
                <span className="sr-only">Score </span>
                {score}
              </p>
              <p className="max-w-[15rem] pb-1 leading-snug">
                <span className={cn("block font-display text-3xl font-bold", result.grade === "Danger" ? "text-[var(--land-down)]" : result.grade === "Safe" ? "text-[var(--land-up)]" : "")}>{result.grade}</span>
                <span className="text-[var(--land-muted)]">{result.grade === "Safe" && on.size > 0 ? "It still passes, which is why the desk shows you the parts and not only the number." : GRADE_LINE[result.grade]}</span>
              </p>
            </div>
            <dl className="mt-10">
              {result.parts.map((part) => (
                <div key={part.id} className="grid grid-cols-[7.5rem_minmax(0,1fr)_2rem] items-center gap-4 border-t border-[var(--land-line)] py-3">
                  <dt>
                    {part.title}
                    <span className="block text-sm text-[var(--land-muted)]">{WEIGHT[part.id]}% of the score</span>
                  </dt>
                  <dd aria-hidden className="h-3 bg-[var(--land-line)]">
                    <span className="block h-full bg-[#f5c8c9]" style={{ width: `${part.score ?? 0}%` }} />
                  </dd>
                  <dd className="text-right font-semibold tabular-nums">{part.score ?? "–"}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-6 text-[0.9375rem] leading-relaxed text-[var(--land-muted)]">
              Some problems cap the total however good the rest looks. The score never blocks a trade. On Solana the desk keeps watching after you open a coin
              and flags the dev selling or the pool draining.{" "}
              <Link to="/track-record" className="landing-link font-semibold text-[#f9e9e8]">
                See how past flags turned out
              </Link>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
