import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, PanelLeftClose, PanelRightClose, Plus, RefreshCw, X } from "lucide-react";
import { ChainChip } from "@/components/chain-chip";
import { chip, Tabs } from "@/components/pro/pro-parts";
import { findCoins, type FoundCoin } from "@/lib/ca-detect-core";
import { useCallouts } from "@/lib/callouts-store";
import { useChain } from "@/lib/chain";
import type { ProFill } from "@/lib/desk-mode-core";
import type { Token } from "@/lib/market";
import { loadMentions, type Mention } from "@/lib/mentions";
import { coinSignals, mergeSignals, passesSignal, SIGNAL_FILTERS, SIGNAL_LABEL, type Signal, type SignalFilter } from "@/lib/pro-signals-core";
import { bondingEstimate } from "@/lib/pulse";
import { SIGN_IN_PATH } from "@/lib/auth/gates";
import { cn, money, pct, shortAddr } from "@/lib/utils";
import { xHandle, xViews } from "@/lib/x-links-core";

export type RailCoin = { chain: string; address: string; symbol: string };
type Tab = "signals" | "x" | "coins";

const CALLERS_KEY = "mt-pro-callers";
const MAX_CALLERS = 8;
const QUICK = { paper: [25, 50, 100, 250, 500], wallet: [0.05, 0.1, 0.25, 0.5, 1] };

type Props = {
  tokens: Token[];
  openToken: Token | null;
  side: "left" | "right";
  fill: ProFill;
  quickUsd: number;
  quickSol: number;
  signedIn: boolean;
  onQuickSize: (size: number) => void;
  onSide: () => void;
  onCollapse: () => void;
  onOpen: (coin: RailCoin) => void;
  /** Buys straight away at the quick size. */
  onQuickBuy: (coin: RailCoin) => void;
  onSearch: (text: string) => void;
};

/** The feed beside the charts: signals from the desk's own data, posts from X, and the coin list. */
export function AlphaRail(props: Props) {
  const { side, fill, quickUsd, quickSol } = props;
  const [tab, setTab] = useState<Tab>("signals");
  const Collapse = side === "left" ? PanelLeftClose : PanelRightClose;
  const size = fill === "paper" ? quickUsd : quickSol;
  const sizes = QUICK[fill].includes(size) ? QUICK[fill] : [...QUICK[fill], size].sort((a, b) => a - b);
  const buyLabel = fill === "paper" ? `$${quickUsd}` : `${quickSol} SOL`;
  return (
    <aside aria-label="Alpha feed" className="flex min-h-0 flex-1 flex-col bg-panel">
      <div className="flex shrink-0 items-center border-b border-line">
        <Tabs
          label="Alpha feed"
          className="min-w-0 flex-1 border-b-0"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "signals", label: "Signals" },
            { id: "x", label: "X" },
            { id: "coins", label: "Coins" },
          ]}
        />
        <button type="button" title={`Move this panel to the ${side === "left" ? "right" : "left"}`} onClick={props.onSide} className="hidden h-7 rounded px-1.5 text-xs text-faint hover:bg-raise hover:text-fg lg:block">
          {side === "left" ? "Dock right" : "Dock left"}
        </button>
        <button type="button" aria-label="Hide the alpha feed" title="Hide" onClick={props.onCollapse} className="tap mr-1 hidden size-7 place-items-center rounded text-faint hover:bg-raise hover:text-fg lg:grid">
          <Collapse aria-hidden className="size-4" />
        </button>
      </div>
      <label className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5 text-xs text-muted">
        Quick buy spends
        <select value={size} onChange={(event) => props.onQuickSize(Number(event.target.value))} className="h-7 rounded border border-line bg-raise px-1.5 text-xs font-semibold text-fg">
          {sizes.map((n) => (
            <option key={n} value={n}>
              {fill === "paper" ? `$${n}` : `${n} SOL`}
            </option>
          ))}
        </select>
        <span className="text-faint">{fill === "paper" ? "on paper" : "from your wallet"}</span>
      </label>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto">
        {/* Signals stay mounted so the feed keeps filling while another tab is up. */}
        <div hidden={tab !== "signals"}>
          <SignalsTab {...props} buyLabel={buyLabel} />
        </div>
        {tab === "x" ? <XTab {...props} buyLabel={buyLabel} /> : tab === "coins" ? <CoinsTab {...props} /> : null}
      </div>
    </aside>
  );
}

function BuyChip({ label, symbol, onClick }: { label: string; symbol: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={`Quick buy ${label} of ${symbol}`} onClick={onClick} className="h-7 shrink-0 rounded border border-up/40 px-2 text-xs font-semibold tabular-nums text-up hover:bg-up hover:text-bg">
      Buy {label}
    </button>
  );
}

function ago(at: number, now: number) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 60 ? "now" : s < 3_600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3_600)}h`;
}

/* ---------- Signals ---------- */

function SignalsTab({ tokens, onOpen, onQuickBuy, fill, buyLabel }: Props & { buyLabel: string }) {
  const [filter, setFilter] = useState<SignalFilter>("all");
  const [desk, setDesk] = useState<Signal[]>([]);
  const chain = useChain(true);
  const { calls } = useCallouts();
  useEffect(() => {
    const now = Date.now();
    setDesk((old) => mergeSignals(old, coinSignals(tokens, bondingEstimate, now), now));
  }, [tokens]);
  const rows = useMemo(() => {
    const events: Signal[] = chain.events.map((event) => {
      const swap = event.kind === "buy" || event.kind === "sell";
      return {
        id: event.id,
        kind: swap ? "whale" : event.kind === "pool" ? "pool" : "liquidity",
        at: event.at,
        tone: event.kind === "buy" || event.kind === "liq-add" ? "up" : event.kind === "pool" ? "flat" : "down",
        text: swap
          ? `${money(event.usd)} ${event.kind === "buy" ? "bought" : "sold"}${event.wallet ? ` by ${shortAddr(event.wallet)}` : ""}`
          : event.kind === "pool"
            ? `New ${event.token.dex} pool with ${money(event.usd)} liquidity`
            : `${money(event.usd)} of liquidity ${event.kind === "liq-add" ? "added" : "pulled"}`,
        coin: { id: `solana:${event.token.address}`, chain: "solana", address: event.token.address, symbol: event.token.symbol, image: event.token.image, pair: event.token.pair, price: event.token.price, marketCap: event.token.marketCap, liquidity: event.token.liquidity },
      };
    });
    const called: Signal[] = calls.map((call) => ({
      id: call.key,
      kind: "callout",
      at: call.at,
      tone: call.kind === "dump" || call.kind === "fast-down" ? "down" : "up",
      text: `Called at ${money(call.mcAt)} MC${call.mcAt > 0 && call.token.marketCap > 0 ? `, ${pct((call.token.marketCap / call.mcAt - 1) * 100)} since` : ""}`,
      coin: { id: call.id, chain: call.token.chain, address: call.token.address, symbol: call.token.symbol, image: call.token.image, pair: call.token.pair, price: call.token.price, marketCap: call.token.marketCap, liquidity: call.token.liquidity },
    }));
    return [...desk, ...events, ...called].filter((row) => passesSignal(row, filter)).sort((a, b) => b.at - a.at).slice(0, 80);
  }, [desk, chain.events, calls, filter]);
  const now = Date.now();
  return (
    <>
      <div className="no-scrollbar sticky top-0 z-10 flex gap-1 overflow-x-auto border-b border-line bg-panel p-2">
        {SIGNAL_FILTERS.map((item) => (
          <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={chip(filter === item.id, "shrink-0")}>
            {item.label}
          </button>
        ))}
      </div>
      {rows.length ? (
        <ul>
          {rows.map((row) => (
            <li key={row.id} className="relative border-b border-line/60 px-3 py-2 hover:bg-raise/60">
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => onOpen(row.coin)} className="min-w-0 flex-1 text-left">
                  <span className="flex items-baseline gap-1.5 text-xs">
                    <span className="truncate text-[0.8125rem] font-semibold">{row.coin.symbol}</span>
                    <span className="tabular-nums text-faint">{money(row.coin.marketCap)}</span>
                    <span className="ml-auto shrink-0 tabular-nums text-faint">{ago(row.at, now)}</span>
                  </span>
                  <span className="block text-xs text-muted">
                    <span className={row.tone === "up" ? "text-up" : row.tone === "down" ? "text-down" : "text-fg"}>{SIGNAL_LABEL[row.kind]}.</span> {row.text}
                  </span>
                  {row.progress != null ? (
                    <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-raise">
                      <span className="block h-full bg-up" style={{ width: `${row.progress}%` }} />
                    </span>
                  ) : null}
                </button>
                {fill === "paper" || row.coin.chain === "solana" ? <BuyChip label={buyLabel} symbol={row.coin.symbol} onClick={() => onQuickBuy(row.coin)} /> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-4 text-center text-xs text-muted">Nothing yet. Signals show up as coins move.</p>
      )}
    </>
  );
}

/* ---------- X ---------- */

function readCallers(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(CALLERS_KEY) || "[]") as unknown;
    return Array.isArray(list) ? list.filter((row): row is string => typeof row === "string" && /^\w{1,15}$/.test(row)).slice(0, MAX_CALLERS) : [];
  } catch {
    return [];
  }
}

/** A narrow window at the right edge of the screen. If the browser won't, the link opens a tab. */
function beside(event: MouseEvent<HTMLAnchorElement>) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || !window.matchMedia("(min-width: 1024px)").matches) return;
  event.preventDefault();
  const width = 460;
  window.open(event.currentTarget.href, "_blank", `popup,noopener,noreferrer,width=${width},height=${window.screen.availHeight},left=${window.screen.availWidth - width},top=0`);
}

function XTab({ openToken, signedIn, onOpen, onQuickBuy, onSearch, buyLabel }: Props & { buyLabel: string }) {
  const run = useServerFn(loadMentions);
  const [callers, setCallers] = useState<string[]>(readCallers);
  const [draft, setDraft] = useState("");
  const [callerNote, setCallerNote] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Mention[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState("");
  const pasted = useMemo(() => findCoins(paste), [paste]);
  const act = { onOpen, onQuickBuy, onSearch, buyLabel };

  const saveCallers = (next: string[]) => {
    setCallers(next);
    try {
      localStorage.setItem(CALLERS_KEY, JSON.stringify(next));
    } catch {
      /* storage blocked: lasts for this visit */
    }
  };
  async function load(next: string) {
    setQuery(next);
    setRows([]);
    setNote("");
    setBusy(true);
    try {
      const result = await run({ data: { query: next } });
      if (!result.ok) setNote(result.error);
      else {
        setRows(result.rows);
        if (!result.rows.length) setNote("No recent posts found.");
      }
    } catch {
      setNote("X search didn't answer. Try again.");
    } finally {
      setBusy(false);
    }
  }
  const pick = (id: string, label: string) => (
    <button key={id} type="button" aria-pressed={query === id} disabled={busy} onClick={() => void load(id)} className={chip(query === id, "shrink-0 disabled:opacity-60")}>
      {label}
    </button>
  );

  const views = xViews(openToken, callers);

  return (
    <div className="space-y-3 p-3">
      <section aria-label="Live on X">
        <p className="text-xs font-semibold">Live on X</p>
        <p className="mt-0.5 text-[0.6875rem] text-faint">Opens X's own newest-first search in a window beside MemeTrack.</p>
        <ul className="mt-1.5 overflow-hidden rounded border border-line">
          {views.map((view) => (
            <li key={view.id} className="border-b border-line/60 last:border-b-0">
              <a href={view.url} target="_blank" rel="noreferrer" onClick={beside} className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-raise focus-visible:-outline-offset-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium">{view.label}</span>
                  <span className="block truncate text-[0.6875rem] text-faint">{view.note}</span>
                </span>
                <ExternalLink aria-hidden className="size-3.5 shrink-0 text-faint" />
              </a>
            </li>
          ))}
        </ul>
        <form
          className="mt-1.5 flex gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            const name = xHandle(draft);
            if (!name) return setCallerNote("That isn't an X username.");
            if (callers.length >= MAX_CALLERS) return setCallerNote(`${MAX_CALLERS} callers is the most. Remove one first.`);
            if (!callers.some((row) => row.toLowerCase() === name.toLowerCase())) saveCallers([...callers, name]);
            setDraft("");
            setCallerNote("");
          }}
        >
          <input value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="X username to follow" placeholder="Add a caller, like @name" className="h-7 min-w-0 flex-1 rounded border border-line bg-raise px-2 text-xs outline-none placeholder:text-faint" />
          <button type="submit" aria-label="Add caller" className="grid size-7 place-items-center rounded bg-raise text-muted hover:bg-chip hover:text-fg">
            <Plus aria-hidden className="size-3.5" />
          </button>
        </form>
        {callerNote ? (
          <p role="status" className="mt-1 text-xs text-down">
            {callerNote}
          </p>
        ) : null}
        {callers.length ? (
          <ul className="mt-1.5 flex flex-wrap gap-1">
            {callers.map((name) => (
              <li key={name} className="flex h-6 items-center rounded bg-raise pl-2 text-xs text-muted">
                @{name}
                <button type="button" aria-label={`Stop following @${name}`} onClick={() => saveCallers(callers.filter((row) => row !== name))} className="tap grid size-6 place-items-center text-faint hover:text-fg">
                  <X aria-hidden className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      <div className="border-t border-line pt-3">
        <label htmlFor="pro-paste" className="text-xs font-semibold">
          Paste a post, message or link
        </label>
        <textarea id="pro-paste" value={paste} onChange={(event) => setPaste(event.target.value)} rows={2} placeholder="From X, Telegram or Discord. Contracts are picked out for you." className="mt-1 w-full resize-none rounded border border-line bg-raise px-2.5 py-2 text-xs outline-none placeholder:text-faint" />
        {pasted.length ? <Found coins={pasted} {...act} /> : paste.trim() ? <p className="text-xs text-faint">No contract or $ticker in that text.</p> : null}
      </div>
      <div className="border-t border-line pt-3">
        <p className="text-xs font-semibold">Search posts here</p>
        {signedIn ? (
          <>
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {openToken ? pick(`$${openToken.symbol}`, `$${openToken.symbol}`) : null}
              {openToken ? pick(openToken.address, "This contract") : null}
              {callers.map((name) => pick(`from:${name}`, `@${name}`))}
              {query && !busy ? (
                <button type="button" aria-label="Load these posts again" onClick={() => void load(query)} className="tap grid size-7 place-items-center rounded text-faint hover:bg-raise hover:text-fg">
                  <RefreshCw aria-hidden className="size-3.5" />
                </button>
              ) : null}
            </div>
            <p className="mt-2 text-xs text-faint" role="status">
              {busy ? "Searching X…" : note || (rows.length ? "" : "Pick one to search. Results refresh when you ask, not live.")}
            </p>
            <ul className="mt-1 space-y-2">
              {rows.map((post) => (
                <li key={post.url} className="rounded border border-line p-2.5">
                  <a href={post.url} target="_blank" rel="noreferrer" className="block text-xs leading-relaxed hover:underline">
                    <span className="font-semibold">@{post.handle}</span> <span className="text-muted">{post.text}</span>
                  </a>
                  <Found coins={findCoins(post.text, 3)} {...act} />
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-1 text-xs text-muted">
            <a href={SIGN_IN_PATH} className="underline hover:text-fg">
              Sign in
            </a>{" "}
            to search posts.
          </p>
        )}
      </div>
    </div>
  );
}

function Found({ coins, onOpen, onQuickBuy, onSearch, buyLabel }: { coins: FoundCoin[]; buyLabel: string } & Pick<Props, "onOpen" | "onQuickBuy" | "onSearch">) {
  return (
    <ul className="mt-1.5 space-y-1">
      {coins.map((coin) => (
        <li key={`${coin.kind}:${coin.value}`} className="flex items-center gap-1.5 text-xs">
          <span className="min-w-0 flex-1 truncate font-semibold tabular-nums">{coin.kind === "ticker" ? `$${coin.value}` : shortAddr(coin.value)}</span>
          {coin.kind === "solana" ? (
            <>
              <button type="button" onClick={() => onOpen({ chain: "solana", address: coin.value, symbol: shortAddr(coin.value) })} className={chip(false)}>
                Open
              </button>
              <BuyChip label={buyLabel} symbol={shortAddr(coin.value)} onClick={() => onQuickBuy({ chain: "solana", address: coin.value, symbol: shortAddr(coin.value) })} />
            </>
          ) : (
            // A 0x address can be on any EVM chain and anyone can copy a ticker, so these go through search.
            <button type="button" onClick={() => onSearch(coin.value)} className={chip(false)}>
              Find it
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/* ---------- Coins ---------- */

function CoinsTab({ tokens, openToken, onOpen }: Props) {
  return (
    <ul data-tour-target="coins">
      {tokens.slice(0, 80).map((token) => (
        <li key={token.id}>
          <button type="button" aria-current={token.id === openToken?.id || undefined} onClick={() => onOpen(token)} className={cn("flex w-full items-center gap-2 border-b border-line/60 px-3 py-1.5 text-left text-xs hover:bg-raise", token.id === openToken?.id && "bg-raise")}>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate font-semibold">{token.symbol}</span>
                <ChainChip chain={token.chain} />
              </span>
              <span className="tabular-nums text-faint">{money(token.volume)} vol</span>
            </span>
            <span className="text-right tabular-nums">
              <span className="block font-semibold">{money(token.marketCap)}</span>
              <span className={token.change.h1 >= 0 ? "text-up" : "text-down"}>{pct(token.change.h1)} 1h</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
