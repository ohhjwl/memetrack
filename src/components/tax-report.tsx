import { useEffect, useId, useMemo, useState } from "react";
import type { Fill } from "@/lib/paper";
import { onLiveFills, readLiveFills, type LiveFill } from "@/lib/live-fills";
import { cn, money, pnl } from "@/lib/utils";
import { Pills } from "@/components/pnl-calendar";
import {
  computeDisposals,
  disposalsCsv,
  exportName,
  paperLedger,
  reportHtml,
  summarize,
  summaryCsv,
  taxYears,
  tradesCsv,
  walletLedger,
  yearOf,
  type Grouping,
  type LedgerSource,
  type TaxMethod,
  type Totals,
} from "@/lib/tax-export-core";

type Prefs = { source: LedgerSource; method: TaxMethod; group: Grouping; year: number | "all" | null; off: string[] };

const PREFS_KEY = "mt-tax-report";
const DEFAULT_PREFS: Prefs = { source: "wallet", method: "fifo", group: "quarter", year: null, off: [] };

function readPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") as Partial<Prefs>;
    return {
      source: raw.source === "paper" ? "paper" : "wallet",
      method: raw.method === "hifo" || raw.method === "average" ? raw.method : "fifo",
      group: raw.group === "month" ? "month" : "quarter",
      year: raw.year === "all" || (typeof raw.year === "number" && raw.year > 2000) ? raw.year : null,
      off: Array.isArray(raw.off) ? raw.off.filter((item): item is string => typeof item === "string").slice(0, 16) : [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* optional */
  }
}

/** Fees live on the device copy of a swap; the chain copy replaces it in the merged list. */
function useDeviceFeeLog() {
  const [rows, setRows] = useState<LiveFill[]>([]);
  useEffect(() => {
    setRows(readLiveFills());
    return onLiveFills(() => setRows(readLiveFills()));
  }, []);
  return rows;
}

function download(name: string, text: string, type = "text/csv") {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const shortAddress = (address: string) => (address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address);

/**
 * Tax report and trade export on Portfolio: realized gains per month or quarter for the saved
 * wallets (or paper), FIFO / HIFO / average cost, and CSV / printable downloads.
 */
export function TaxReport({
  fills,
  liveFills = [],
  wallets = [],
}: {
  fills: Fill[];
  liveFills?: LiveFill[];
  wallets?: { address: string; label: string }[];
}) {
  const titleId = useId();
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  useEffect(() => setPrefs(readPrefs()), []);
  const update = (next: Partial<Prefs>) =>
    setPrefs((current) => {
      const merged = { ...current, ...next };
      savePrefs(merged);
      return merged;
    });

  const deviceLog = useDeviceFeeLog();
  const names = useMemo(() => new Map(wallets.map((wallet) => [wallet.address, wallet.label])), [wallets]);
  const walletLabel = (address: string) => names.get(address) || shortAddress(address);

  // Every wallet that has a swap, saved ones first.
  const walletList = useMemo(() => {
    const traded = new Set(liveFills.map((fill) => fill.wallet));
    const ordered = [...wallets.map((wallet) => wallet.address), ...traded];
    return [...new Set(ordered)].filter((address) => traded.has(address));
  }, [wallets, liveFills]);

  const off = useMemo(() => new Set(prefs.off), [prefs.off]);
  const ledger = useMemo(
    () => (prefs.source === "paper" ? paperLedger(fills) : walletLedger(liveFills.filter((fill) => !off.has(fill.wallet)), deviceLog)),
    [prefs.source, fills, liveFills, deviceLog, off],
  );
  const { disposals, open } = useMemo(() => computeDisposals(ledger, prefs.method), [ledger, prefs.method]);
  const years = useMemo(() => {
    const set = new Set(taxYears(disposals));
    for (const fill of ledger) set.add(yearOf(fill.time));
    return [...set].sort((a, b) => b - a);
  }, [disposals, ledger]);
  const thisYear = new Date().getFullYear();
  const yearPick = prefs.year ?? (years.includes(thisYear) || years.length === 0 ? thisYear : years[0]);
  const year = yearPick === "all" ? null : yearPick;
  const summary = useMemo(
    () => summarize(disposals, ledger, { year, group: prefs.group, walletLabel }),
    // walletLabel only reads `names`
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [disposals, ledger, year, prefs.group, names],
  );
  const t = summary.totals;
  const empty = ledger.length === 0;
  const yearOptions = [...new Set([...(years.length ? years : [thisYear])])].slice(0, 6);
  const heldCost = open.reduce((sum, lot) => sum + lot.cost, 0);

  const exportOpts = { year, walletLabel };
  const exports = [
    {
      id: "trades",
      label: "Trades CSV",
      hint: "every buy and sell",
      run: () => download(`${exportName("trades", prefs.source, year)}.csv`, tradesCsv(ledger, disposals, exportOpts)),
    },
    {
      id: "lots",
      label: "Gains CSV (8949)",
      hint: "one row per sale",
      run: () => download(`${exportName("gains", prefs.source, year, prefs.method)}.csv`, disposalsCsv(disposals, exportOpts)),
    },
    {
      id: "summary",
      label: "Summary CSV",
      hint: `by ${prefs.group}`,
      run: () => download(`${exportName("summary", prefs.source, year, prefs.method)}.csv`, summaryCsv(summary, { method: prefs.method, year, group: prefs.group })),
    },
  ];

  function printReport() {
    const html = reportHtml(summary, disposals, { method: prefs.method, year, group: prefs.group, source: prefs.source, walletLabel });
    const win = window.open("", "_blank");
    if (!win) {
      download(`${exportName("report", prefs.source, year, prefs.method)}.html`, html, "text/html");
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 300);
  }

  return (
    <section className="rounded-2xl border border-line bg-panel p-3 sm:p-4" aria-labelledby={titleId} data-find="tax-report">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={titleId} className="text-sm font-semibold tracking-tight">
            Tax report &amp; export
          </h3>
          <p className="text-xs text-faint">
            Realized gains from {prefs.source === "paper" ? "your paper book" : "all your saved wallets"}, cost basis per wallet and coin.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Pills
            label="Source"
            value={prefs.source}
            onChange={(source) => update({ source })}
            options={[
              { id: "wallet", label: "Wallets" },
              { id: "paper", label: "Paper" },
            ]}
          />
          <Pills
            label="Cost basis method"
            value={prefs.method}
            onChange={(method) => update({ method })}
            options={[
              { id: "fifo", label: "FIFO" },
              { id: "hifo", label: "HIFO" },
              { id: "average", label: "Avg cost" },
            ]}
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Pills
          label="Tax year"
          value={String(yearPick)}
          onChange={(id) => update({ year: id === "all" ? "all" : Number(id) })}
          options={[...yearOptions.map((y) => ({ id: String(y), label: String(y) })), { id: "all", label: "All" }]}
        />
        <Pills
          label="Group by"
          small
          value={prefs.group}
          onChange={(group) => update({ group })}
          options={[
            { id: "quarter", label: "Quarter" },
            { id: "month", label: "Month" },
          ]}
        />
      </div>

      {prefs.source === "wallet" && walletList.length > 1 ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Wallets in the report">
          <span className="eyebrow mr-1">Wallets</span>
          {walletList.map((address) => {
            const on = !off.has(address);
            return (
              <button
                key={address}
                type="button"
                aria-pressed={on}
                onClick={() => update({ off: on ? [...prefs.off, address] : prefs.off.filter((item) => item !== address) })}
                className={cn(
                  "h-7 rounded-full border px-2.5 text-xs font-medium transition-colors",
                  on ? "border-hot/40 bg-hot/10 text-fg" : "border-line text-faint line-through hover:text-muted",
                )}
                title={address}
              >
                {walletLabel(address)}
              </button>
            );
          })}
        </div>
      ) : null}

      {empty ? (
        <p className="mt-3 rounded-xl bg-raise px-3 py-3 text-sm text-muted">
          {prefs.source === "paper"
            ? "No paper trades yet. Your report fills in after your first buy and sell."
            : "No wallet swaps yet. Save a wallet in Wallets and its on-chain swaps are read in, or trade from MemeTrack with a connected wallet."}
        </p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Tile label="Net gain / loss" value={pnl(t.gain)} tone={t.gain} hint={`${t.sells} sell${t.sells === 1 ? "" : "s"} · ${t.wins}W ${t.losses}L`} big />
            <Tile label="Short term" value={pnl(t.shortGain)} tone={t.shortGain} hint="held a year or less" />
            <Tile label="Long term" value={pnl(t.longGain)} tone={t.longGain} hint="held over a year" />
            <Tile
              label="Fees counted"
              value={t.fees > 0 && t.fees < 100 ? `$${t.fees.toFixed(2)}` : money(t.fees)}
              hint={prefs.source === "paper" ? "paper is free" : summary.feesUnknown ? `${summary.fills - summary.feesUnknown} of ${summary.fills} swaps known` : "all swaps known"}
            />
            <Tile label="Proceeds" value={money(t.proceeds)} hint="with a known cost" />
            <Tile label="Cost basis" value={money(t.cost)} hint="incl. buy fees" />
            <Tile label="Gains · losses" value={`${money(t.gains)} · ${money(-t.lossesUsd)}`} hint="winners and losers apart" />
            <Tile label="Still held" value={money(heldCost)} hint={`cost of ${open.length} open coin${open.length === 1 ? "" : "s"}`} />
          </div>

          {t.missingSells > 0 ? (
            <p className="mt-3 rounded-xl border border-amber-400/30 bg-amber-400/5 px-3 py-2 text-sm text-fg">
              {t.missingSells} sell{t.missingSells === 1 ? "" : "s"} ({money(t.missingProceeds)}) had no known buy in that wallet: coins bought elsewhere or sent in. They are listed in the gains CSV with an empty cost so you can fill it in, and left out of the totals above.
            </p>
          ) : null}

          <PeriodTable rows={summary.periods} group={prefs.group} total={t} year={year} />
          {summary.byWallet.length > 1 ? <WalletTable rows={summary.byWallet} /> : null}
        </>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {exports.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={empty}
            onClick={item.run}
            className="h-9 rounded-full border border-line px-3.5 text-sm font-medium hover:bg-raise disabled:opacity-50"
            title={item.hint}
          >
            {item.label}
          </button>
        ))}
        <button
          type="button"
          disabled={empty}
          onClick={printReport}
          className="h-9 rounded-full bg-hot px-4 text-sm font-semibold text-bg hover:brightness-110 disabled:opacity-50"
        >
          Print / Save PDF
        </button>
      </div>
      <p className="mt-2.5 text-xs text-faint">
        {prefs.source === "paper"
          ? "Paper trades are practice with play money: not real sales and not taxable. Handy for testing the report."
          : "Estimates for your records, not tax advice. Dates in your local time. Coin-for-coin swaps, transfers in, airdrops and SOL spent on network fees aren't counted. Swaps are valued in dollars at that day's SOL price."}
      </p>
    </section>
  );
}

function Tile({ label, value, hint, tone, big }: { label: string; value: string; hint?: string; tone?: number; big?: boolean }) {
  return (
    <div className={cn("rounded-xl bg-raise px-3 py-2.5", big && "ring-1 ring-hot/30")}>
      <div className="eyebrow">{label}</div>
      <div className={cn("mt-1 truncate text-base font-semibold tabular-nums tracking-tight", tone !== undefined && tone !== 0 && (tone > 0 ? "text-up" : "text-down"))}>{value}</div>
      <div className="mt-0.5 truncate text-xs text-faint">{hint || " "}</div>
    </div>
  );
}

const Signed = ({ n }: { n: number }) => <span className={cn("tabular-nums", n > 0 ? "text-up" : n < 0 ? "text-down" : "text-faint")}>{n === 0 ? "$0.00" : pnl(n)}</span>;

function PeriodTable({ rows, group, total, year }: { rows: Array<Totals & { key: string; label: string }>; group: Grouping; total: Totals; year: number | null }) {
  return (
    <div className="mt-3 overflow-x-auto rounded-xl border border-line">
      <table className="w-full text-sm">
        <caption className="sr-only">Realized gains by {group}</caption>
        <thead>
          <tr className="text-left text-xs text-muted">
            <th scope="col" className="px-3 py-2 font-semibold">{group === "quarter" ? "Quarter" : "Month"}</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Sells</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Proceeds</th>
            <th scope="col" className="hidden px-3 py-2 text-right sm:table-cell font-semibold">Cost</th>
            <th scope="col" className="hidden px-3 py-2 text-right font-semibold sm:table-cell">Short</th>
            <th scope="col" className="hidden px-3 py-2 text-right font-semibold sm:table-cell">Long</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Net</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr className="border-t border-line">
              <td colSpan={7} className="px-3 py-2.5 text-faint">
                No sells in this period.
              </td>
            </tr>
          ) : null}
          {rows.map((row) => (
            <tr key={row.key} className={cn("border-t border-line", row.sells === 0 && "text-faint")}>
              <th scope="row" className="whitespace-nowrap px-3 py-1.5 text-left font-medium">
                {row.label}
              </th>
              <td className="px-3 py-1.5 text-right tabular-nums">{row.sells || "—"}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{row.sells ? money(row.proceeds) : "—"}</td>
              <td className="hidden px-3 py-1.5 text-right tabular-nums sm:table-cell">{row.sells ? money(row.cost) : "—"}</td>
              <td className="hidden px-3 py-1.5 text-right sm:table-cell">{row.sells ? <Signed n={row.shortGain} /> : "—"}</td>
              <td className="hidden px-3 py-1.5 text-right sm:table-cell">{row.sells ? <Signed n={row.longGain} /> : "—"}</td>
              <td className="px-3 py-1.5 text-right font-semibold">{row.sells ? <Signed n={row.gain} /> : "—"}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-line bg-raise/60">
            <th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-semibold">
              {year == null ? "All time" : `Total ${year}`}
            </th>
            <td className="px-3 py-2 text-right tabular-nums">{total.sells}</td>
            <td className="px-3 py-2 text-right tabular-nums">{money(total.proceeds)}</td>
            <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{money(total.cost)}</td>
            <td className="hidden px-3 py-2 text-right sm:table-cell">
              <Signed n={total.shortGain} />
            </td>
            <td className="hidden px-3 py-2 text-right sm:table-cell">
              <Signed n={total.longGain} />
            </td>
            <td className="px-3 py-2 text-right font-semibold">
              <Signed n={total.gain} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function WalletTable({ rows }: { rows: Array<Totals & { key: string; label: string }> }) {
  return (
    <div className="mt-3 rounded-xl border border-line">
      <h4 className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted">By wallet</h4>
      {rows.map((row) => (
        <div key={row.key} className="flex items-center gap-3 border-t border-line px-3 py-2 text-sm">
          <span className="min-w-0 flex-1 truncate font-medium" title={row.key}>
            {row.label}
          </span>
          <span className="text-xs text-faint tabular-nums">
            {row.sells} sell{row.sells === 1 ? "" : "s"}
          </span>
          <span className="hidden w-20 text-right text-xs text-faint tabular-nums sm:inline">{money(row.proceeds)}</span>
          <span className="w-24 text-right font-semibold">
            <Signed n={row.gain} />
          </span>
        </div>
      ))}
    </div>
  );
}
