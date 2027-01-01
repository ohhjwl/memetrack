import { useEffect, useMemo, useState, type ComponentType } from "react";
import { BookOpen, Briefcase, CandlestickChart, List, Zap } from "lucide-react";
import { toast } from "sonner";
import { PerpsChart } from "@/components/pro/perps-chart";
import { AccountTabs, BookPanel, MarketBar, MarketList, type AccountTab } from "@/components/pro/perps-panels";
import { PerpsTicket } from "@/components/pro/perps-ticket";
import type { ProPrefs } from "@/lib/desk-mode-core";
import type { PerpAction } from "@/lib/perps";
import { usePerpAccount, usePerpBook, usePerpMarkets } from "@/lib/use-perps";
import { cn } from "@/lib/utils";

type Pane = "markets" | "chart" | "trade" | "book" | "account";
const PANES: { id: Pane; label: string; icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }> }[] = [
  { id: "markets", label: "Markets", icon: List },
  { id: "chart", label: "Chart", icon: CandlestickChart },
  { id: "trade", label: "Trade", icon: Zap },
  { id: "book", label: "Book", icon: BookOpen },
  { id: "account", label: "Positions", icon: Briefcase },
];

/**
 * Pro Mode's perps desk. Paper only: the server keeps the account and fills every order, this
 * screen shows it against live prices. See perps-core.ts for the rules.
 */
export function PerpsTerminal({ prefs, onPrefs, signedIn }: { prefs: ProPrefs; onPrefs: (patch: Partial<ProPrefs>) => void; signedIn: boolean }) {
  const [pane, setPane] = useState<Pane>("chart");
  const [tab, setTab] = useState<AccountTab>("positions");
  const { data: markets, failed } = usePerpMarkets();
  const by = useMemo(() => new Map((markets ?? []).map((row) => [row.coin, row])), [markets]);
  const marks = useMemo(() => Object.fromEntries((markets ?? []).map((row) => [row.coin, row.mark])), [markets]);
  const market = by.get(prefs.perp) ?? by.get("BTC") ?? markets?.[0] ?? null;
  const coin = market?.coin ?? prefs.perp;
  const { data: levels, failed: bookFailed } = usePerpBook(coin);
  const account = usePerpAccount(signedIn, markets);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(timer);
  }, []);

  const pick = (next: string) => {
    onPrefs({ perp: next });
    setPane("chart");
  };
  const act = async (action: PerpAction, done: string) => {
    const problem = await account.act(action);
    if (problem) toast.error(problem);
    else toast.success(done);
    return !problem;
  };

  return (
    <div className="pro-dense flex min-h-0 min-w-0 flex-1 flex-col">
      <h2 className="sr-only">Perps terminal</h2>
      {market ? <MarketBar market={market} now={now} /> : null}
      <div className="flex min-h-0 flex-1">
        <div className={cn("min-h-0 w-full flex-col lg:hidden xl:flex xl:w-60 xl:shrink-0 xl:border-r xl:border-line", pane === "markets" ? "flex" : "hidden")}>
          <MarketList markets={markets ?? []} coin={coin} failed={failed} onPick={pick} />
        </div>
        <div className={cn("min-h-0 min-w-0 flex-1 flex-col lg:flex", pane === "chart" || pane === "account" ? "flex" : "hidden")}>
          {/* Laptops have no room for the list, so the market is picked from a menu there. */}
          <label className="hidden h-9 shrink-0 items-center gap-2 border-b border-line bg-panel px-3 text-xs text-muted lg:max-xl:flex">
            Market
            <select value={coin} onChange={(event) => pick(event.target.value)} className="h-7 rounded-md border border-line bg-raise px-2 text-xs font-semibold text-fg">
              {(markets ?? []).filter((row) => !row.delisted).map((row) => (
                <option key={row.coin}>{row.coin}</option>
              ))}
            </select>
          </label>
          <div className={cn("min-h-0 min-w-0 flex-[3] flex-col lg:flex", pane === "chart" ? "flex" : "hidden")}>
            {market ? (
              <PerpsChart market={market} book={account.state?.book ?? null} fills={account.state?.fills ?? []} prefs={prefs} onPrefs={onPrefs} />
            ) : (
              <p role="status" className="m-auto p-6 text-center text-sm text-muted">
                {failed ? "Perp prices aren't answering right now. Trying again…" : "Loading perp markets…"}
              </p>
            )}
          </div>
          <div className={cn("min-h-0 min-w-0 flex-[2] flex-col lg:flex lg:border-t lg:border-line", pane === "account" ? "flex" : "hidden")}>
            {signedIn ? (
              <AccountTabs account={account} markets={by} tab={tab} onTab={setTab} onAct={act} onPick={pick} />
            ) : (
              <p className="flex-1 bg-panel p-4 text-sm text-muted">Sign in to practise. Your positions are watched even when MemeTrack is closed.</p>
            )}
          </div>
        </div>
        <div className={cn("min-h-0 w-full flex-col overflow-y-auto bg-panel lg:hidden 2xl:flex 2xl:w-56 2xl:shrink-0 2xl:border-l 2xl:border-line", pane === "book" ? "flex" : "hidden")}>
          <BookPanel book={levels} failed={bookFailed} rows={14} />
        </div>
        <div className={cn("min-h-0 w-full flex-col lg:flex lg:w-80 lg:shrink-0 lg:border-l lg:border-line", pane === "trade" ? "flex" : "hidden")}>
          {market ? (
            <PerpsTicket
              key={market.coin}
              market={market}
              marks={marks}
              levels={levels}
              account={account}
              signedIn={signedIn}
              onPlace={async (input) => {
                const ok = await act({ kind: "place", input }, input.type === "limit" ? `${input.coin} limit placed` : `${input.side === "long" ? "Long" : "Short"} ${input.coin} opened`);
                if (ok) setTab(input.type === "limit" ? "orders" : "positions");
                return ok;
              }}
            />
          ) : null}
        </div>
      </div>
      <nav aria-label="Perps panes" className="flex shrink-0 border-t border-line bg-panel pb-safe lg:hidden">
        {PANES.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-current={pane === id ? "page" : undefined} onClick={() => setPane(id)} className={cn("flex h-14 flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] font-semibold", pane === id ? "text-up" : "text-faint")}>
            <Icon aria-hidden className="size-[18px]" />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
