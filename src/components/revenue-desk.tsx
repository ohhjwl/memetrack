import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getRevenue, type Revenue, type RevenueBucket, type RevenueRange } from "@/lib/revenue";
import { PLANS, TERMS } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { SWAP_FEE_BPS, SWAP_FEE_LABEL } from "@/lib/swap-fee";

/** Fixed series colours (validated for colour-blind separation on the panel colour). */
const SERIES = {
  card: { name: "Card", color: "#338ced" },
  sol: { name: "SOL", color: "#e76624" },
  usdc: { name: "USDC", color: "#00a888" },
} as const;
type SeriesKey = keyof typeof SERIES;
const SERIES_KEYS: SeriesKey[] = ["card", "sol", "usdc"];
const MANUAL = "color-mix(in srgb, var(--color-faint) 70%, transparent)";
const SIGNUP = "color-mix(in srgb, var(--color-muted) 80%, transparent)";

const RANGES: { id: RevenueRange; label: string }[] = [
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
  { id: "12m", label: "12 months" },
  { id: "all", label: "All time" },
];

function usd(n: number, cents = true) {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
}
function compactUsd(n: number) {
  if (n >= 1000) return `$${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return `$${Math.round(n)}`;
}
function sol(n: number) {
  return `${n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 4 : 2 })} SOL`;
}
function short(address: string) {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}
function day(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
function planName(id: string) {
  return PLANS.find((p) => p.id === id)?.name ?? id.charAt(0).toUpperCase() + id.slice(1);
}
function termName(id: string) {
  return TERMS.find((t) => t.id === id)?.label ?? id;
}
function niceMax(value: number) {
  if (value <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) if (value <= step * pow) return step * pow;
  return 10 * pow;
}

function Card({
  title,
  aside,
  children,
  className,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-2xl border border-line bg-panel p-4", className)}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {aside ? <div className="text-xs text-faint">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}

function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note?: string;
  tone?: "up" | "down";
}) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 font-display font-bold text-[1.75rem] leading-none tracking-[-0.03em] tabular-nums">
        {value}
      </p>
      {note ? (
        <p
          className={cn(
            "mt-2 text-xs",
            tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-faint",
          )}
        >
          {note}
        </p>
      ) : null}
    </div>
  );
}

function Swatch({ color }: { color: string }) {
  return (
    <span className="inline-block size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />
  );
}

/**
 * Column chart over the range buckets. Stacked when given several series. Hover (or tap) a column
 * for its values; the hit area is the full column height so thin bars are easy to reach.
 */
function Columns({
  buckets,
  series,
  format,
  axisFormat,
  empty,
}: {
  buckets: RevenueBucket[];
  series: { key: keyof RevenueBucket; name: string; color: string }[];
  format: (n: number) => string;
  axisFormat: (n: number) => string;
  empty: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = buckets.map((b) => series.reduce((n, s) => n + Number(b[s.key] ?? 0), 0));
  const max = niceMax(Math.max(0, ...totals));
  const ticks = [max, max / 2, 0];
  const every = Math.max(1, Math.ceil(buckets.length / 6));
  const active = hover !== null ? buckets[hover] : null;
  const allZero = totals.every((t) => t === 0);

  return (
    <div className="relative">
      <div className="flex gap-2">
        <div className="flex h-40 w-10 shrink-0 flex-col justify-between text-right text-[0.6875rem] tabular-nums text-faint">
          {ticks.map((t) => (
            <span key={t} className="-translate-y-1/2 first:translate-y-0 last:translate-y-0">
              {axisFormat(t)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="relative h-40">
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
              {ticks.map((t) => (
                <span
                  key={t}
                  className={cn(
                    "block border-t",
                    t === 0 ? "border-line" : "border-dashed border-line/50",
                  )}
                />
              ))}
            </div>
            <div className="relative flex h-full items-end" onMouseLeave={() => setHover(null)}>
              {buckets.map((b, i) => (
                <button
                  key={b.at}
                  type="button"
                  aria-label={`${b.label}: ${format(totals[i] ?? 0)}`}
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onClick={() => setHover(i)}
                  className={cn(
                    "flex h-full min-w-0 flex-1 flex-col-reverse items-stretch px-[1px] sm:px-[2px]",
                    hover === i && "bg-fg/[0.04]",
                  )}
                >
                  {series.map((s, si) => {
                    const v = Number(b[s.key] ?? 0);
                    if (v <= 0) return null;
                    const top = series
                      .slice(si + 1)
                      .every((later) => Number(b[later.key] ?? 0) <= 0);
                    return (
                      <span
                        key={String(s.key)}
                        className={cn(
                          "block w-full",
                          top && "rounded-t-[4px]",
                          series.slice(0, si).some((before) => Number(b[before.key] ?? 0) > 0) &&
                            "mb-[2px]",
                        )}
                        style={{ height: `${(v / max) * 100}%`, background: s.color, minHeight: 2 }}
                      />
                    );
                  })}
                </button>
              ))}
            </div>
          </div>
          {allZero ? (
            <p className="pointer-events-none absolute inset-x-0 top-14 text-center text-sm text-faint">
              {empty}
            </p>
          ) : null}
          <div className="mt-1.5 flex text-[0.6875rem] text-faint">
            {buckets.map((b, i) => (
              <span
                key={b.at}
                className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center"
              >
                {i % every === 0 ? b.label : ""}
              </span>
            ))}
          </div>
          {active && hover !== null ? (
            <div
              className="pointer-events-none absolute top-0 z-10 min-w-36 rounded-xl border border-line bg-raise px-3 py-2 text-xs shadow-pop"
              style={{
                left: `${((hover + 0.5) / buckets.length) * 100}%`,
                transform: `translateX(${hover / buckets.length > 0.6 ? "-105%" : "5%"})`,
              }}
            >
              <p className="font-semibold">{active.label}</p>
              {series.map((s) => (
                <p key={String(s.key)} className="mt-1 flex items-center gap-2">
                  <Swatch color={s.color} />
                  <span className="text-muted">{s.name}</span>
                  <span className="ml-auto tabular-nums">{format(Number(active[s.key] ?? 0))}</span>
                </p>
              ))}
              {series.length > 1 ? (
                <p className="mt-1 flex border-t border-line pt-1">
                  <span className="text-muted">Total</span>
                  <span className="ml-auto font-semibold tabular-nums">
                    {format(totals[hover] ?? 0)}
                  </span>
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function RevenueDesk() {
  const [range, setRange] = useState<RevenueRange>("30d");
  const [data, setData] = useState<Revenue | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useServerFn(getRevenue);

  function refresh(next = range) {
    setLoading(true);
    setError("");
    void load({ data: { range: next } })
      .then((res) => setData(res))
      .catch(() => setError("Could not load revenue. Only an admin can open this."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    refresh(range);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range]);

  const rangeLabel = RANGES.find((r) => r.id === range)?.label.toLowerCase() ?? "";
  const refundTotal = data?.refunds.state === "ready" ? data.refunds.total : 0;
  const swapUsd = useMemo(() => {
    const fee = data?.swapFee;
    return fee?.state === "ready" && fee.solUsd > 0 ? fee.collectedSol * fee.solUsd : 0;
  }, [data]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">
            Revenue
          </h2>
          <p className="text-sm text-muted">
            Plan payments, sign-ups and the swap fee. Only admins can see this.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="Range"
            className="flex rounded-full border border-line bg-raise p-0.5"
          >
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                role="tab"
                aria-selected={range === r.id}
                onClick={() => setRange(r.id)}
                className={cn(
                  "h-7 rounded-full px-2.5 text-xs font-medium sm:px-3",
                  range === r.id ? "bg-fg text-bg" : "text-muted hover:text-fg",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => refresh()}
            disabled={loading}
            className="h-8 rounded-full border border-line px-3 text-xs font-medium text-muted hover:bg-raise hover:text-fg disabled:opacity-50"
          >
            {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>

      {error ? <p className="text-sm text-down">{error}</p> : null}
      {!data && loading ? (
        <p className="py-10 text-center text-sm text-faint">Adding it up…</p>
      ) : null}

      {data ? (
        <div className={cn("flex flex-col gap-3 transition-opacity", loading && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label={`Plan revenue, ${rangeLabel}`}
              value={usd(data.totals.gross, false)}
              note={
                data.refunds.state === "ready" && refundTotal > 0
                  ? `${usd(data.totals.gross - refundTotal, false)} after ${usd(refundTotal, false)} refunded`
                  : `${data.totals.payments} payment${data.totals.payments === 1 ? "" : "s"} from ${data.totals.payingUsers} account${data.totals.payingUsers === 1 ? "" : "s"}`
              }
            />
            <Stat
              label="Monthly run-rate"
              value={usd(data.runRate, false)}
              note={`${usd(data.totals.allTimeGross, false)} taken all time`}
            />
            <Stat
              label="Active paid plans"
              value={String(data.activePaid)}
              note={
                data.activeManual > 0
                  ? `+${data.activeManual} given by hand`
                  : `${data.renewingCard} renew by card`
              }
            />
            <Stat
              label={`Sign-ups, ${rangeLabel}`}
              value={String(data.totals.signups)}
              note={`${data.totals.users} accounts in total`}
            />
          </div>

          <Card
            title="Plan revenue"
            aside={
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {SERIES_KEYS.map((k) => (
                  <span key={k} className="flex items-center gap-1.5">
                    <Swatch color={SERIES[k].color} />
                    <span className="text-muted">{SERIES[k].name}</span>
                    <span className="tabular-nums text-fg">{usd(data.totals[k], false)}</span>
                  </span>
                ))}
              </span>
            }
          >
            <Columns
              buckets={data.buckets}
              series={SERIES_KEYS.map((k) => ({ key: k, ...SERIES[k] }))}
              format={(n) => usd(n)}
              axisFormat={compactUsd}
              empty={`No plan payments in the last ${rangeLabel}`}
            />
          </Card>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card title="Sign-ups" aside={`per ${data.bucket}`}>
              <Columns
                buckets={data.buckets}
                series={[{ key: "signups", name: "Sign-ups", color: SIGNUP }]}
                format={(n) => String(n)}
                axisFormat={(n) => (Number.isInteger(n) ? String(n) : n.toFixed(1))}
                empty="No new accounts"
              />
            </Card>

            <Card title="Active plans by tier" aside="right now">
              <PlanTiers data={data} />
            </Card>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <SwapFeeCard data={data} usdValue={swapUsd} rangeLabel={rangeLabel} />
            <RefundsCard data={data} />
          </div>

          <Card
            title="Recent payments"
            aside={
              data.checkouts.started > 0
                ? `SOL/USDC checkouts, ${rangeLabel}: ${data.checkouts.paid} paid of ${data.checkouts.started} started${data.checkouts.expired ? `, ${data.checkouts.expired} expired` : ""}`
                : undefined
            }
          >
            {data.recent.length === 0 ? (
              <p className="text-sm text-faint">No plan payments yet.</p>
            ) : (
              <div className="-mx-1 overflow-x-auto">
                <table className="w-full min-w-[20rem] text-left text-sm">
                  <thead className="text-xs text-faint">
                    <tr>
                      <th className="px-1 pb-2 font-medium">Date</th>
                      <th className="px-1 pb-2 font-medium">Account</th>
                      <th className="px-1 pb-2 font-medium">Plan</th>
                      <th className="px-1 pb-2 font-medium">Paid with</th>
                      <th className="px-1 pb-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((p) => {
                      const key: SeriesKey =
                        p.provider === "stripe" ? "card" : p.provider === "usdc" ? "usdc" : "sol";
                      return (
                        <tr key={p.ref} className="border-t border-line/60">
                          <td className="whitespace-nowrap px-1 py-2 text-muted">{day(p.at)}</td>
                          <td className="max-w-28 truncate px-1 py-2 sm:max-w-40">{p.who}</td>
                          <td className="whitespace-nowrap px-1 py-2">
                            {planName(p.plan)}{" "}
                            <span className="hidden text-faint sm:inline">
                              · {termName(p.term)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-1 py-2">
                            <span className="flex items-center gap-1.5">
                              <Swatch color={SERIES[key].color} />
                              {SERIES[key].name}
                              {key !== "card" && p.amountNative ? (
                                <span className="hidden text-faint sm:inline">
                                  {p.amountNative}
                                </span>
                              ) : null}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-1 py-2 text-right tabular-nums">
                            {usd(p.amountUsd)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <p className="text-xs text-faint">
            Card and crypto amounts are what each payment was worth in dollars when it cleared.
            Run-rate spreads each active paid plan's last payment over its term. Days and weeks are
            in UTC.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function PlanTiers({ data }: { data: Revenue }) {
  const max = Math.max(1, ...data.plans.map((t) => t.card + t.crypto + t.manual));
  const parts = [
    { key: "card" as const, name: "Card", color: SERIES.card.color },
    { key: "crypto" as const, name: "SOL/USDC", color: SERIES.sol.color },
    { key: "manual" as const, name: "By hand", color: MANUAL },
  ];
  return (
    <div>
      <ul className="flex flex-col gap-3">
        {data.plans.map((tier) => {
          const total = tier.card + tier.crypto + tier.manual;
          const price = PLANS.find((p) => p.id === tier.plan)?.monthly;
          return (
            <li key={tier.plan}>
              <div className="flex items-baseline justify-between text-sm">
                <span>
                  {planName(tier.plan)}{" "}
                  {price ? <span className="text-xs text-faint">${price}/mo</span> : null}
                </span>
                <span className="font-semibold tabular-nums">{total}</span>
              </div>
              <div className="mt-1.5 flex h-2.5 gap-[2px] rounded-[4px] bg-raise">
                {parts.map((part) =>
                  tier[part.key] > 0 ? (
                    <span
                      key={part.key}
                      title={`${part.name}: ${tier[part.key]}`}
                      className="h-full first:rounded-l-[4px] last:rounded-r-[4px]"
                      style={{ width: `${(tier[part.key] / max) * 100}%`, background: part.color }}
                    />
                  ) : null,
                )}
              </div>
              <p className="mt-1 text-xs text-faint">
                {tier.card} card · {tier.crypto} SOL/USDC · {tier.manual} by hand
              </p>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
        {parts.map((p) => (
          <span key={p.key} className="flex items-center gap-1.5">
            <Swatch color={p.color} />
            {p.name}
          </span>
        ))}
      </p>
      <p className="mt-2 text-xs text-faint">
        {data.renewingCard} renew by card
        {data.expiringSoon > 0
          ? ` · ${data.expiringSoon} crypto plan${data.expiringSoon === 1 ? "" : "s"} end within 7 days`
          : ""}
        . Admin accounts are not counted.
      </p>
    </div>
  );
}

function SwapFeeCard({
  data,
  usdValue,
  rangeLabel,
}: {
  data: Revenue;
  usdValue: number;
  rangeLabel: string;
}) {
  const fee = data.swapFee;
  const status =
    fee.state === "ready" ? (
      <span className="font-medium text-up">● Collecting</span>
    ) : fee.state === "off" || fee.state === "missing" ? (
      <span className="font-medium text-down">● Not collecting</span>
    ) : (
      <span className="font-medium text-hot">● Could not check</span>
    );
  return (
    <Card title={`Swap fee (${SWAP_FEE_LABEL} in SOL)`} aside={status}>
      {fee.state === "ready" ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-muted">Collected, {rangeLabel}</p>
              <p className="mt-1 font-display font-bold text-2xl leading-none tabular-nums">
                {sol(fee.collectedSol)}
              </p>
              <p className="mt-1 text-xs text-faint">
                {usdValue > 0 ? `≈ ${usd(usdValue)} · ` : ""}
                {fee.deposits} fee{fee.deposits === 1 ? "" : "s"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted">In the fee account now</p>
              <p className="mt-1 font-display font-bold text-2xl leading-none tabular-nums">
                {sol(fee.balanceSol)}
              </p>
              <p className="mt-1 text-xs text-faint">
                {fee.solUsd > 0 ? `≈ ${usd(fee.balanceSol * fee.solUsd)}` : "SOL price unavailable"}
              </p>
            </div>
          </div>
          {fee.collectedSol > 0 && SWAP_FEE_BPS > 0 ? (
            <p className="mt-3 text-xs text-muted">
              That fee comes from about {sol(fee.collectedSol / (SWAP_FEE_BPS / 10_000))} of real
              swaps through the site.
            </p>
          ) : null}
          {fee.capped ? (
            <p className="mt-2 text-xs text-hot">
              Counted from the latest {Math.min(60, fee.transactions)} of {fee.transactions}+ fee
              account transactions. A paid RPC in SOLANA_RPC_URL lets it read more.
            </p>
          ) : null}
          <p className="mt-3 break-words text-xs text-faint">
            Wrapped SOL account{" "}
            <a
              className="underline hover:text-fg"
              href={`https://solscan.io/account/${fee.account}`}
              target="_blank"
              rel="noreferrer"
            >
              {short(fee.account)}
            </a>{" "}
            of wallet {short(fee.wallet)}. Unwrapping in your wallet lowers the balance but not the
            collected total.
          </p>
        </>
      ) : fee.state === "missing" ? (
        <p className="text-sm">
          The fee wallet {short(fee.wallet)} has no wrapped SOL account yet, so swaps go through
          with no fee. Open it from the Swap fee card on the Accounts tab.
        </p>
      ) : (
        <p className="text-sm">{fee.reason}</p>
      )}
    </Card>
  );
}

function RefundsCard({ data }: { data: Revenue }) {
  const r = data.refunds;
  return (
    <Card
      title="Refunds"
      aside={r.state === "ready" ? `${r.count} card refund${r.count === 1 ? "" : "s"}` : undefined}
    >
      {r.state === "ready" ? (
        <>
          <p className="font-display font-bold text-2xl leading-none tabular-nums">{usd(r.total)}</p>
          <p className="mt-1 text-xs text-faint">
            {data.totals.card > 0
              ? `${((r.total / data.totals.card) * 100).toFixed(1)}% of card revenue in this range`
              : "No card revenue in this range"}
            {r.capped ? " · showing the latest 100" : ""}
          </p>
          {r.rows.length > 0 ? (
            <ul className="mt-3 flex flex-col divide-y divide-line/60 text-sm">
              {r.rows.slice(0, 6).map((row) => (
                <li key={row.id} className="flex items-baseline gap-2 py-1.5">
                  <span className="whitespace-nowrap text-xs text-muted">{day(row.at)}</span>
                  <span className="min-w-0 flex-1 truncate">{row.who}</span>
                  {row.status !== "succeeded" ? (
                    <span className="text-xs text-hot">{row.status}</span>
                  ) : null}
                  <span className="tabular-nums">{usd(row.amountUsd)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-3 text-xs text-faint">
            From Stripe. A full refund ends that plan straight away. SOL and USDC payments can't be
            refunded through the site.
          </p>
        </>
      ) : (
        <p className="text-sm text-muted">{r.reason}</p>
      )}
    </Card>
  );
}
