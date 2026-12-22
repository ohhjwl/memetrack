import { useEffect, useId, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import type { CopySource } from "@/components/copy-desk";
import { PnlCurve } from "@/components/pnl-curve";
import { defaultRule, type CopyMode, type CopyRule, type RuleInput } from "@/lib/copy-trade-core";
import type { PlatformId } from "@/lib/platform-board-core";
import type { DayPnl, ProfileTopTrade } from "@/lib/platform-profile-core";
import { curveStats } from "@/lib/platform-profile-core";
import { cn, money } from "@/lib/utils";

/** Pieces every trader profile shares, whichever platform the trader is on. */

export type ProfilePlatform = PlatformId | "memetrack";
/** A coin picked in the profile, opened on the desk. */
export type ProfileCoin = { chain: string; address: string; symbol: string };

export function toneOf(value: number | null | undefined) {
  return value == null || Math.abs(value) < 1e-3 ? "text-muted" : value > 0 ? "text-up" : "text-down";
}

export function signedMoney(value: number) {
  return `${value > 0 ? "+" : ""}${money(value)}`;
}

export function signedPct(value: number) {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) < 0.05) return "0%";
  return `${value > 0 ? "+" : ""}${value.toLocaleString(undefined, { maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 1 })}%`;
}

export function hold(minutes: number) {
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 60 * 48) return `${Math.round(minutes / 60)} h`;
  return `${Math.round(minutes / 1440)} days`;
}

export function ago(time: number) {
  const mins = Math.max(1, Math.round((Date.now() - time) / 60_000));
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
  return `${Math.round(mins / 1440)}d`;
}

/** One letter per platform in its own tint. Not the platforms' logos. */
const MARKS: Record<ProfilePlatform, { letter: string; className: string }> = {
  memetrack: { letter: "M", className: "bg-hot text-bg" },
  pumpfun: { letter: "p", className: "bg-[#5fd38d] text-[#07130c]" },
  fomo: { letter: "f", className: "bg-[#f3f5f7] text-[#0a0b0e]" },
  axiom: { letter: "A", className: "bg-[#8ea2ff] text-[#0a0b1e]" },
  hyperliquid: { letter: "H", className: "bg-[#97fce4] text-[#07201b]" },
};

export function PlatformMark({ platform, className }: { platform: ProfilePlatform; className?: string }) {
  const mark = MARKS[platform];
  return (
    <span aria-hidden className={cn("grid size-4 shrink-0 place-items-center rounded-full text-[0.625rem] font-extrabold leading-none", mark.className, className)}>
      {mark.letter}
    </span>
  );
}

export function CoinFace({ symbol, image, className }: { symbol: string; image?: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [image]);
  const box = cn("size-8 shrink-0 rounded-full ring-1 ring-inset ring-fg/10", className);
  if (image && !broken) return <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={cn(box, "object-cover")} />;
  return (
    <span aria-hidden className={cn(box, "grid place-items-center bg-chip text-xs font-bold text-muted")}>
      {symbol.replace(/^\$/, "").slice(0, 2).toUpperCase()}
    </span>
  );
}

export function Pills<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (id: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-full border border-line bg-raise p-0.5">
      {options.map((option) => (
        <button
          key={String(option.id)}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={cn("h-8 whitespace-nowrap rounded-full px-3 text-xs font-medium tabular-nums", value === option.id ? "bg-fg text-bg" : "text-muted hover:text-fg")}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- hero

const COPY_PANEL_ID = "profile-copy";

export type HeroStat = { label: string; value: string; className?: string; hint?: string };

/** The big card: who they are, one headline number, and the P&L chart. */
export function ProfileHero({
  platform,
  platformLabel,
  name,
  nameClass,
  avatar,
  tags,
  facts,
  actions,
  copyable,
  headline,
  value,
  ranges,
  range,
  onRange,
  chartTitle,
  chartAside,
  days,
  chartNote,
  empty,
  stats,
}: {
  platform: ProfilePlatform;
  platformLabel: string;
  name: string;
  nameClass?: string;
  avatar?: string | null;
  tags?: ReactNode;
  /** "3,334 closed", "6 min median hold". */
  facts: { value: string; label: string }[];
  actions?: ReactNode;
  /** Show the phone button that jumps to the copy panel. */
  copyable?: boolean;
  headline: string;
  value: number | null;
  ranges: { id: number; label: string }[];
  range: number;
  onRange: (range: number) => void;
  chartTitle: string;
  chartAside?: ReactNode;
  days: DayPnl[] | null;
  chartNote?: string;
  empty?: string;
  stats: HeroStat[];
}) {
  return (
    <section
      className="overflow-hidden rounded-2xl border border-line bg-panel"
      style={{ backgroundImage: "radial-gradient(42rem 22rem at 18% 0%, color-mix(in srgb, var(--color-hot) 9%, transparent), transparent 70%)" }}
    >
      <div className="flex flex-col gap-5 p-4 sm:p-6 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <span className="relative shrink-0">
            {avatar ? (
              <img src={avatar} alt="" referrerPolicy="no-referrer" className="size-20 rounded-full object-cover ring-2 ring-fg/10 sm:size-24" />
            ) : (
              <span aria-hidden className="grid size-20 place-items-center rounded-full bg-chip font-display text-4xl font-bold text-fg ring-2 ring-fg/10 sm:size-24">
                {(name.replace(/^[^\p{L}\p{N}]+/u, "") || "?").slice(0, 1).toUpperCase()}
              </span>
            )}
            <PlatformMark platform={platform} className="absolute -bottom-0.5 -right-0.5 size-7 text-sm ring-4 ring-panel" />
          </span>
          <div className="min-w-0">
            <h1 className={cn("truncate font-display text-3xl font-bold tracking-[-0.03em] sm:text-4xl", nameClass)}>{name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-faint tabular-nums">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-chip py-1 pl-1 pr-2.5 font-medium text-fg">
                <PlatformMark platform={platform} />
                {platformLabel}
              </span>
              {facts.map((fact) => (
                <span key={fact.label}>
                  <span className="font-semibold text-fg">{fact.value}</span> {fact.label}
                </span>
              ))}
            </div>
            {tags ? <div className="mt-2 flex flex-wrap items-center gap-1.5">{tags}</div> : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-2 md:items-end">
          <div className="flex flex-wrap items-center gap-2 md:justify-end">
            <span className="text-xs text-muted">{headline}</span>
            {ranges.length > 1 ? <Pills label="Range" value={range} options={ranges} onChange={onRange} /> : null}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 md:flex-col md:items-end">
            <p className={cn("font-display text-4xl font-extrabold leading-none tracking-[-0.04em] tabular-nums sm:text-5xl", toneOf(value))}>
              {value == null ? "—" : `${value < 0 ? "-" : ""}$${Math.abs(Math.round(value)).toLocaleString()}`}
            </p>
            <div className="flex flex-wrap items-center gap-2 md:mt-1 md:justify-end">
              {/* Below lg the copy panel sits under everything else, so this jumps to it. */}
              {copyable ? (
                <button
                  type="button"
                  onClick={() => document.getElementById(COPY_PANEL_ID)?.scrollIntoView({ block: "start" })}
                  className="h-9 rounded-full bg-hot px-4 text-sm font-semibold text-bg hover:opacity-90 lg:hidden"
                >
                  Copy
                </button>
              ) : null}
              {actions}
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-line/60 px-4 pb-3 pt-3 sm:px-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight">{chartTitle}</h2>
          {chartAside}
        </div>
        {days ? <PnlCurve days={days} label={chartTitle} /> : <p className="py-8 text-center text-sm text-muted">{empty}</p>}
        {days && chartNote ? <p className="mt-2 text-xs leading-relaxed text-faint">{chartNote}</p> : null}
      </div>

      {stats.length ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line/60 px-4 py-4 sm:grid-cols-4 sm:px-6">
          {stats.map((stat) => (
            <div key={stat.label} title={stat.hint} className="min-w-0">
              <dt className="text-xs text-faint">{stat.label}</dt>
              <dd className={cn("mt-0.5 truncate text-sm font-semibold tabular-nums", stat.className)}>{stat.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

/** The curve in four numbers, for the stat row under a chart. */
export function curveFacts(days: DayPnl[] | null): HeroStat[] {
  if (!days?.length) return [];
  const stats = curveStats(days);
  return [
    { label: "Green days", value: `${stats.green} of ${stats.green + stats.red}` },
    { label: "Best day", value: stats.best ? signedMoney(stats.best.pnl) : "—", className: toneOf(stats.best?.pnl) },
    { label: "Worst day", value: stats.worst ? signedMoney(stats.worst.pnl) : "—", className: toneOf(stats.worst?.pnl) },
    { label: "Biggest drop", value: stats.drawdown > 0 ? `-${money(stats.drawdown)}` : "—", hint: "Largest fall from a high in this range" },
  ];
}

// ---------------------------------------------------------------- top trades

export function TopTrades({ rows, images, percentOnly, worst, onOpenCoin }: { /** The biggest losers instead of the best. */ worst?: boolean; rows: ProfileTopTrade[]; images?: Record<string, string>; /** Simulated sizes: show the return, not dollars. */ percentOnly?: boolean; onOpenCoin?: (coin: ProfileCoin) => void }) {
  if (!rows.length) return null;
  return (
    <div className="no-scrollbar -mx-3 flex gap-3 overflow-x-auto px-3 sm:mx-0 sm:px-0" role="group" aria-label={worst ? "Worst trades" : "Top trades"}>
      {rows.slice(0, 4).map((row, i) => {
        const pct = row.ret == null ? null : signedPct(row.ret * 100);
        const body = (
          <>
            <span className="flex items-center justify-between gap-2">
              <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", i === 0 && !worst ? "bg-hot text-bg" : "bg-chip text-fg")}>{worst ? "Worst" : "Top"} trade #{i + 1}</span>
              <span className="truncate text-xs text-muted">{row.symbol}</span>
            </span>
            <span className="mt-2.5 flex items-center gap-2.5">
              <CoinFace symbol={row.symbol} image={row.address ? images?.[row.address] : undefined} className="size-7" />
              <span className={cn("font-display text-xl font-bold tabular-nums", toneOf(row.pnl))}>{percentOnly && pct ? pct : signedMoney(row.pnl)}</span>
              {!percentOnly && pct ? <span className={cn("text-xs tabular-nums", toneOf(row.pnl))}>{pct}</span> : null}
            </span>
          </>
        );
        const box = cn("min-w-52 flex-1 rounded-2xl border border-line bg-panel p-4 text-left", worst && "max-w-sm");
        const address = row.address;
        return address && onOpenCoin ? (
          <button key={`${row.symbol}:${i}`} type="button" title={`Open ${row.symbol}`} onClick={() => onOpenCoin({ chain: row.chain, address, symbol: row.symbol })} className={cn(box, "hover:bg-raise")}>
            {body}
          </button>
        ) : (
          <div key={`${row.symbol}:${i}`} className={box}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- copy panel

export type CopyAccess = {
  rules: CopyRule[];
  signedIn: boolean;
  /** Sees what to set up when a platform's copying is off. */
  admin?: boolean;
  onSave: (input: RuleInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** The full editor, with every limit. */
  onAdvanced: (source: CopySource) => void;
};

const PRESETS: Record<CopyMode, number[]> = { paper: [10, 25, 50, 100], wallet: [0.05, 0.1, 0.25, 0.5] };

/** Set up copying without leaving the profile. Uses the same rules as the Copy view. */
export function CopyPanel({ source, copy, blocked }: { source: CopySource; copy: CopyAccess; /** Why this trader can't be copied, if they can't. */ blocked?: ReactNode }) {
  const rule = copy.rules.find((item) => item.sourceKind === source.kind && item.sourceId === source.id);
  const [form, setForm] = useState<RuleInput>(() => fresh(source, rule));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ruleKey = rule ? JSON.stringify(rule) : "";
  useEffect(() => {
    setForm(fresh(source, ruleKey ? (JSON.parse(ruleKey) as CopyRule) : undefined));
    setError("");
    // The label can change as the profile loads; only a different trader or saved rule resets the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.kind, source.id, ruleKey]);

  const wallet = form.mode === "wallet";
  const set = (patch: Partial<RuleInput>) => setForm((current) => ({ ...current, ...patch }));

  function pickMode(mode: CopyMode) {
    if (mode === form.mode) return;
    const base = defaultRule(mode);
    set({ mode, amount: mode === "paper" ? 25 : 0.1, maxPerTrade: base.maxPerTrade, dailyCap: base.dailyCap });
  }

  async function submit() {
    setBusy(true);
    setError("");
    const input = { ...form, label: form.label || source.label.slice(0, 24), enabled: true };
    const result = await copy.onSave(input).catch(() => ({ ok: false as const, reason: "Couldn't save that. Try again." }));
    setBusy(false);
    if (!result.ok) return setError(result.reason);
    toast(rule ? "Copy settings saved" : `Copying ${source.label}`, {
      description: wallet ? "You'll be asked to approve each copy with your wallet." : "New buys are copied on paper, even with MemeTrack closed.",
    });
  }

  return (
    <section id={COPY_PANEL_ID} aria-label={`Copy ${source.label}`} className="scroll-mt-3 rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold tracking-tight">Copy</h2>
        <span className="truncate text-sm font-medium text-muted">{source.label}</span>
      </div>
      {blocked ? (
        <div className="mt-3 text-sm leading-relaxed text-muted">{blocked}</div>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-raise p-1">
            <Choice on={!wallet} onClick={() => pickMode("paper")}>
              Paper money
            </Choice>
            <Choice on={wallet} onClick={() => pickMode("wallet")}>
              My wallet
            </Choice>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-raise p-1">
            <Choice on={form.sizeKind === "fixed"} onClick={() => set({ sizeKind: "fixed" })}>
              {wallet ? "Fixed SOL" : "Fixed $"}
            </Choice>
            <Choice on={form.sizeKind === "ratio"} onClick={() => set({ sizeKind: "ratio" })}>
              % of their buy
            </Choice>
          </div>
          <Amount
            key={`${form.mode}:${form.sizeKind}:${source.id}`}
            unit={form.sizeKind === "ratio" ? "%" : wallet ? "SOL" : "$"}
            value={form.sizeKind === "ratio" ? form.ratio : form.amount}
            onChange={(value) => set(form.sizeKind === "ratio" ? { ratio: value } : { amount: value })}
          />
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {(form.sizeKind === "ratio" ? [1, 5, 10, 25] : PRESETS[form.mode]).map((value) => {
              const on = (form.sizeKind === "ratio" ? form.ratio : form.amount) === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set(form.sizeKind === "ratio" ? { ratio: value } : { amount: value })}
                  className={cn("h-10 rounded-xl text-sm font-semibold tabular-nums", on ? "bg-fg text-bg" : "bg-raise text-muted hover:text-fg")}
                >
                  {form.sizeKind === "ratio" ? `${value}%` : wallet ? value : `$${value}`}
                </button>
              );
            })}
          </div>

          <div className="mt-3 divide-y divide-line border-t border-line">
            <YesNo title="First buy only" hint="Skip their extra buys of a coin you already copied." on={form.oncePerCoin} onChange={(oncePerCoin) => set({ oncePerCoin })} />
            <YesNo
              title="Sell with them"
              hint={source.kind === "platform" ? "When they sell any of a coin, your whole copy of it is sold." : "When they sell, the same share of your copy is sold."}
              on={form.copySells}
              onChange={(copySells) => set({ copySells })}
            />
            <Exit title="Take profit" sign="+" value={form.takeProfitPct} start={100} onChange={(takeProfitPct) => set({ takeProfitPct })} />
            <Exit title="Stop loss" sign="-" value={form.stopLossPct} start={30} onChange={(stopLossPct) => set({ stopLossPct })} />
          </div>

          {error ? (
            <p role="alert" className="mt-3 rounded-xl border border-down/40 bg-down/10 px-3 py-2 text-sm text-down">
              {error}
            </p>
          ) : null}
          {copy.signedIn ? (
            <button type="button" disabled={busy} onClick={() => void submit()} className="mt-4 h-12 w-full rounded-xl bg-hot text-base font-bold text-bg hover:opacity-90 disabled:opacity-60">
              {busy ? "Saving…" : rule ? (rule.enabled ? "Save changes" : "Resume copying") : "Start copying"}
            </button>
          ) : (
            <Link to="/login" className="mt-4 grid h-12 w-full place-items-center rounded-xl bg-hot text-base font-bold text-bg hover:opacity-90">
              Sign in to copy
            </Link>
          )}
          <button type="button" onClick={() => copy.onAdvanced(source)} className="mt-2 h-11 w-full rounded-xl bg-raise text-sm font-semibold text-muted hover:text-fg">
            {rule ? "All settings / stop copying" : "More limits"}
          </button>
          <p className="mt-3 text-xs leading-relaxed text-faint">
            {wallet ? "Real SOL. Your wallet approves every copy. " : ""}
            Skips buys under {money(form.minSourceUsd)} and coins under {money(form.minLiquidity)} liquidity
            {form.dailyCap > 0 ? `, ${wallet ? `${form.dailyCap} SOL` : money(form.dailyCap)} a day at most` : ""}. Copies fill after their trade, usually at a worse price.
          </p>
        </>
      )}
    </section>
  );
}

function fresh(source: CopySource, rule?: CopyRule): RuleInput {
  if (rule) return { ...rule };
  return { ...defaultRule("paper"), amount: 25, sourceKind: source.kind, sourceId: source.id, label: source.label.slice(0, 24) };
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn("h-9 rounded-lg text-sm font-semibold", on ? "bg-fg text-bg" : "text-muted hover:text-fg")}>
      {children}
    </button>
  );
}

function Amount({ unit, value, onChange }: { unit: string; value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText((current) => (Number(current) === value ? current : String(value)));
  }, [value]);
  return (
    <label className="mt-2 flex items-center gap-1 rounded-xl bg-raise px-4 py-3 focus-within:ring-2 focus-within:ring-hot/50">
      {unit === "$" ? <span className="font-display text-3xl font-bold">$</span> : null}
      <span className="sr-only">Size per buy ({unit})</span>
      <input
        inputMode="decimal"
        value={text}
        onChange={(event) => {
          const next = event.target.value.replace(/[^\d.]/g, "");
          setText(next);
          const n = Number(next);
          onChange(Number.isFinite(n) && n > 0 ? n : 0);
        }}
        className="w-full min-w-0 bg-transparent font-display text-3xl font-bold tabular-nums outline-none"
      />
      <span className="shrink-0 text-xs text-faint">{unit === "$" ? "per buy" : unit === "%" ? "% of theirs" : "SOL per buy"}</span>
    </label>
  );
}

function YesNo({ title, hint, on, onChange }: { title: string; hint: string; on: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="min-w-0">
        <span id={id} className="block text-sm font-medium">
          {title}
        </span>
        <span className="block text-xs text-faint">{hint}</span>
      </span>
      <span role="group" aria-labelledby={id} className="flex shrink-0 rounded-lg bg-raise p-0.5">
        {[true, false].map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={on === value}
            onClick={() => onChange(value)}
            className={cn("h-8 rounded-md px-3 text-xs font-semibold", on === value ? "bg-fg text-bg" : "text-muted hover:text-fg")}
          >
            {value ? "Yes" : "No"}
          </button>
        ))}
      </span>
    </div>
  );
}

function Exit({ title, sign, value, start, onChange }: { title: string; sign: "+" | "-"; value: number; start: number; onChange: (value: number) => void }) {
  return (
    <div className="flex h-13 items-center justify-between gap-3 py-2.5">
      <span className="text-sm font-medium">{title}</span>
      {value > 0 ? (
        <span className="flex items-center gap-1.5">
          <label className="flex h-8 items-center rounded-lg bg-raise px-2 text-sm font-semibold tabular-nums">
            <span aria-hidden>{sign}</span>
            <span className="sr-only">{title} percent</span>
            <input
              inputMode="numeric"
              value={value}
              onChange={(event) => onChange(Number(event.target.value.replace(/\D/g, "").slice(0, 5)) || 0)}
              className="w-10 bg-transparent text-right outline-none"
            />
            <span aria-hidden>%</span>
          </label>
          <button type="button" onClick={() => onChange(0)} className="h-8 rounded-lg px-2 text-xs font-semibold text-muted hover:bg-raise hover:text-fg" aria-label={`Turn ${title.toLowerCase()} off`}>
            Off
          </button>
        </span>
      ) : (
        <span className="flex items-center gap-2 text-xs text-faint">
          off
          <button type="button" onClick={() => onChange(start)} className="h-8 rounded-lg bg-raise px-3 text-xs font-semibold text-fg hover:bg-chip" aria-label={`Add ${title.toLowerCase()}`}>
            + Add
          </button>
        </span>
      )}
    </div>
  );
}
