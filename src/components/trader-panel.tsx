import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useModal } from "@/lib/a11y";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Link2, Search, Trophy } from "lucide-react";
import { InviteBadgeChip } from "@/components/invite-badge";
import { limeName } from "@/lib/referrals-core";
import { followTrader, getTraderCard, getTraderTrades, type CardTrade, type CoinRecord, type TraderCard } from "@/lib/leaderboard";
import { groupByDay } from "@/lib/leaderboard-core";
import { sharePath } from "@/lib/share-card-core";
import { trophyLine } from "@/lib/season-core";
import { cn, money, pnl, price as priceText } from "@/lib/utils";
import { ShareResultsButton } from "@/components/share-card";
import { PlatformProfileView } from "@/components/platform-profile";
import { DayGrid } from "@/components/pnl-curve";
import { TraderCompare, TraderInsights } from "@/components/trader-compare";
import {
  ago,
  signedMoney as compactPnl,
  CopyPanel,
  curveFacts,
  PlatformMark,
  ProfileHero,
  signedPct,
  toneOf as tone,
  TopTrades,
  type CopyAccess,
  type ProfileCoin,
  type ProfilePlatform,
} from "@/components/profile-parts";
import { PLATFORM_LABEL, PLATFORMS } from "@/lib/platform-board-core";
import { usePlatformBoard } from "@/lib/platform-board";
import { searchPlatformTraders } from "@/lib/platform-profile";
import { dayKey, hitFromAddress, parseRef, refKey, type DayPnl, type ProfileTopTrade, type TraderHit } from "@/lib/platform-profile-core";

export type { ProfileCoin } from "@/components/profile-parts";

type Tab = "overview" | "insights" | "positions" | "trades" | "coins" | "compare";
const TABS: Tab[] = ["overview", "insights", "positions", "trades", "coins", "compare"];

const TAB_KEY = "mt-profile-tab";
const SOURCE_LABEL: Record<string, string> = { tp: "Take profit", sl: "Stop loss", limit: "Limit", copy: "Copy", wallet: "Wallet", snipe: "Sniper" };

function since(time: number) {
  if (!time) return "";
  return new Date(time).toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function dayLabel(day: number) {
  const today = Math.floor(Date.now() / 86_400_000);
  if (day === today) return "Today";
  if (day === today - 1) return "Yesterday";
  return new Date(day * 86_400_000).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

function readTab(): Tab {
  try {
    const saved = window.localStorage.getItem(TAB_KEY);
    if (TABS.includes(saved as Tab)) return saved as Tab;
  } catch {
    // Storage blocked: start on Overview.
  }
  return "overview";
}

type StripRow = { id: string; name: string; pnl: number; me?: boolean };

/** Every place a profile can come from, in the order of the pills on top. */
const PLACES: ProfilePlatform[] = ["memetrack", ...PLATFORMS];

function placeLabel(place: ProfilePlatform) {
  return place === "memetrack" ? "MemeTrack" : PLATFORM_LABEL[place];
}

/**
 * The profile viewer. One layout for every platform: MemeTrack paper traders by board id, and
 * pump.fun / Fomo / Axiom / Hyperliquid traders by "platform:id". "pumpfun:" alone opens the
 * first trader on that board.
 */
export function TraderPanel({
  id,
  followed,
  onClose,
  onLocal,
  onOpenCoin,
  onWallet,
  board,
  onOpen,
  copy,
}: {
  id: string;
  followed: boolean;
  onClose: () => void;
  onLocal: (on: boolean) => void;
  onOpenCoin?: (coin: ProfileCoin) => void;
  /** Open a Solana wallet in the wallet tracker. */
  onWallet?: (address: string) => void;
  /** MemeTrack board rows, for the trader strip and previous / next. */
  board?: StripRow[];
  /** Show another trader: a board id or "platform:id". */
  onOpen: (id: string) => void;
  copy: CopyAccess;
}) {
  const screenRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const placesRef = useRef<HTMLElement>(null);
  useModal(screenRef, true, onClose);
  const place = PLACES.find((item) => id.startsWith(`${item}:`)) ?? "memetrack";
  const platform = place === "memetrack" ? null : place;
  const external = usePlatformBoard(platform, "30d");
  const rows: StripRow[] = platform
    ? (external.board?.rows ?? []).map((row) => ({ id: refKey({ platform, id: row.id }), name: row.name, pnl: row.realized }))
    : (board ?? []);
  // "pumpfun:" with no trader means the top of that board.
  const wanted = id.endsWith(":") ? (rows[0]?.id ?? "") : id;
  const target = platform ? parseRef(wanted) : null;
  const at = rows.findIndex((row) => row.id === wanted);
  const prevId = at > 0 ? rows[at - 1].id : null;
  const nextId = at >= 0 && at < rows.length - 1 ? rows[at + 1].id : null;

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [wanted]);

  // Phones scroll the platform pills sideways: keep the picked one in view.
  useEffect(() => {
    placesRef.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [place]);

  const waiting = platform ? !external.board && !external.error : false;
  const emptyText =
    external.board?.status === "needs-key"
      ? `${placeLabel(place)} traders need a free Solana Tracker API key on the server.`
      : platform
        ? `The ${placeLabel(place)} board isn't answering right now. Try again in a minute.`
        : "No one is on the MemeTrack board yet. Make a paper trade and you'll show up here.";

  return (
    <div ref={screenRef} role="dialog" aria-modal="true" aria-label="Trader profile" tabIndex={-1} className="pb-safe px-safe fixed inset-0 z-40 flex flex-col bg-bg text-fg outline-none">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2.5 sm:px-4">
        <button type="button" onClick={onClose} className="inline-flex h-9 items-center gap-1 rounded-full border border-line pl-2 pr-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
          <ChevronLeft aria-hidden className="size-4" />
          Back
        </button>
        <TraderFinder onOpen={onOpen} />
        <nav ref={placesRef} aria-label="Platforms" className="no-scrollbar order-last -mx-3 flex w-[calc(100%+1.5rem)] gap-1.5 overflow-x-auto px-3 lg:order-none lg:mx-0 lg:w-auto lg:px-0">
          {PLACES.map((item) => (
            <button
              key={item}
              type="button"
              aria-current={item === place ? "page" : undefined}
              onClick={() => item !== place && onOpen(`${item}:`)}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full pl-2 pr-3.5 text-sm font-medium",
                item === place ? "bg-fg text-bg" : "bg-raise text-muted hover:bg-chip hover:text-fg",
              )}
            >
              <PlatformMark platform={item} className="size-5 text-xs" />
              {placeLabel(item)}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <StepButton label="Previous trader on the board" to={prevId} onOpen={onOpen}>
            <ChevronLeft aria-hidden className="size-4" />
          </StepButton>
          <StepButton label="Next trader on the board" to={nextId} onOpen={onOpen}>
            <ChevronRight aria-hidden className="size-4" />
          </StepButton>
        </div>
      </div>

      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[90rem] p-3 sm:p-6">
          <TraderStrip rows={rows} current={wanted} label={`Top ${placeLabel(place)} traders`} onOpen={onOpen} />
          {!wanted ? (
            waiting ? (
              <div role="status" className="skeleton h-96 rounded-2xl">
                <span className="sr-only">Loading traders…</span>
              </div>
            ) : (
              <section className="rounded-2xl border border-line bg-panel p-6 text-sm text-muted">{emptyText}</section>
            )
          ) : target ? (
            <PlatformProfileView target={target} copy={copy} onOpenCoin={onOpenCoin} onWallet={onWallet} />
          ) : platform ? (
            <section className="rounded-2xl border border-line bg-panel p-6 text-sm text-muted">That isn&apos;t a {placeLabel(place)} trader we can open.</section>
          ) : (
            <MemeTrackProfile id={wanted} followed={followed} onLocal={onLocal} onOpenCoin={onOpenCoin} copy={copy} board={board ?? []} />
          )}
        </div>
      </div>
    </div>
  );
}

function StepButton({ label, to, onOpen, children }: { label: string; to: string | null; onOpen: (id: string) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={!to}
      onClick={() => to && onOpen(to)}
      className="tap grid size-9 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg disabled:opacity-35 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

/** The board as a row of chips, so switching traders never leaves the profile. */
function TraderStrip({ rows, current, label, onOpen }: { rows: StripRow[]; current: string; label: string; onOpen: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = box.current;
    const chip = node?.querySelector<HTMLElement>("[aria-current]");
    if (node && chip) node.scrollTo({ left: chip.offsetLeft - node.clientWidth / 2 + chip.clientWidth / 2 });
  }, [current, rows.length]);
  if (rows.length < 2) return null;
  return (
    <div ref={box} role="group" aria-label={label} className="no-scrollbar relative -mx-3 mb-4 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:px-0">
      {rows.slice(0, 50).map((row, i) => {
        const on = row.id === current;
        return (
          <button
            key={row.id}
            type="button"
            aria-current={on ? "true" : undefined}
            onClick={() => onOpen(row.id)}
            className={cn("inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3 text-xs tabular-nums", on ? "border-hot/60 bg-hot/10" : "border-line hover:bg-raise")}
          >
            <span className="text-faint">{i + 1}</span>
            <span className="max-w-32 truncate font-semibold">{row.name}</span>
            <span className={cn("font-medium", tone(row.pnl))}>{compactPnl(row.pnl)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Find a pump.fun or Fomo trader by name, or paste a Solana wallet or 0x address. */
function TraderFinder({ onOpen }: { onOpen: (id: string) => void }) {
  const search = useServerFn(searchPlatformTraders);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<TraderHit[] | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const q = query.trim();

  useEffect(() => {
    setHits(null);
    if (q.length < 2) return;
    const direct = hitFromAddress(q);
    if (direct) {
      setHits([direct]);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      void search({ data: q })
        .then((rows) => live && setHits(rows))
        .catch(() => live && setHits([]));
    }, 500);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [q, search]);

  function go(hit: TraderHit) {
    setQuery("");
    setOpen(false);
    onOpen(refKey(hit));
  }

  return (
    <div
      ref={box}
      className="relative min-w-0 flex-1 sm:max-w-72"
      onBlur={(event) => {
        if (!box.current?.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const items = Array.from(box.current?.querySelectorAll<HTMLElement>("input, [data-hit]") ?? []);
        const to = items.indexOf(document.activeElement as HTMLElement) + (event.key === "ArrowDown" ? 1 : -1);
        if (!items[to]) return;
        event.preventDefault();
        items[to].focus();
      }}
    >
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
      <input
        type="search"
        aria-label="Find a trader by name or wallet"
        placeholder="Find a trader or paste a wallet"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && hits?.[0]) go(hits[0]);
        }}
        className="h-9 w-full rounded-full border border-line bg-raise pl-9 pr-3 text-sm outline-none placeholder:text-faint focus:border-faint"
      />
      {open && q.length >= 2 ? (
        <div className="shadow-pop absolute inset-x-0 top-full z-20 mt-1.5 overflow-hidden rounded-2xl border border-line bg-panel p-1.5">
          {hits === null ? (
            <p className="px-3 py-2 text-sm text-faint">Searching…</p>
          ) : hits.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted">No pump.fun or Fomo trader by that name.</p>
          ) : (
            hits.map((hit) => (
              <button key={refKey(hit)} type="button" data-hit onClick={() => go(hit)} className="flex h-10 w-full items-center gap-2 rounded-xl px-2.5 text-left text-sm hover:bg-raise">
                <PlatformMark platform={hit.platform} className="size-5 text-xs" />
                <span className="min-w-0 flex-1 truncate font-medium">{hit.name}</span>
                <span className="text-xs text-faint">{PLATFORM_LABEL[hit.platform]}</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A MemeTrack trader's paper-trading record from the server ledger: the shared hero and copy panel,
 * then tabs (Overview, Positions, Trades, Coins). Coins open on the desk.
 */
function MemeTrackProfile({
  id,
  followed,
  onLocal,
  onOpenCoin,
  copy,
  board,
}: {
  id: string;
  followed: boolean;
  onLocal: (on: boolean) => void;
  onOpenCoin?: (coin: ProfileCoin) => void;
  copy: CopyAccess;
  /** Traders the Compare tab can put next to this one. */
  board: StripRow[];
}) {
  const load = useServerFn(getTraderCard);
  const loadTrades = useServerFn(getTraderTrades);
  const follow = useServerFn(followTrader);
  const [card, setCard] = useState<TraderCard | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>("overview");
  const [trades, setTrades] = useState<CardTrade[]>([]);
  const [moreTrades, setMoreTrades] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [range, setRange] = useState(30);

  useEffect(() => {
    setTab(readTab());
  }, []);

  useEffect(() => {
    let live = true;
    setCard(null);
    setFailed(false);
    setTrades([]);
    setMoreTrades(false);
    void load({ data: id })
      .then((next) => {
        if (!live) return;
        setCard(next);
        setTrades(next.recent);
        setMoreTrades(next.moreTrades === true);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [id, load]);

  useEffect(() => {
    // Keep the desk's follow list in step with a follow made elsewhere.
    if (card?.followingThem && !followed) onLocal(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card]);

  const name = card?.found ? card.name : "Trader";
  const allDays = useMemo(() => datedDays(card?.days ?? []), [card]);
  const days = useMemo(() => allDays.slice(-range), [allDays, range]);
  const top = useMemo(() => topCoins(card?.coins ?? []), [card]);

  function pick(next: Tab) {
    setTab(next);
    try {
      window.localStorage.setItem(TAB_KEY, next);
    } catch {
      // Not saved; fine.
    }
  }

  function onFollow() {
    const next = !followed;
    onLocal(next);
    setCard((current) => (current ? { ...current, followers: Math.max(0, (current.followers ?? 0) + (next ? 1 : -1)) } : current));
    void follow({ data: { id, on: next } })
      .then((result) => {
        if (result.ok) toast(result.following ? `Following ${name}` : `Unfollowed ${name}`);
      })
      .catch(() => toast(next ? "Followed on this desk" : "Unfollowed on this desk"));
  }

  function copyLink() {
    const url = `${window.location.origin}${sharePath(id)}`;
    void navigator.clipboard
      ?.writeText(url)
      .then(() => toast("Profile link copied"))
      .catch(() => toast(url));
  }

  function more() {
    const last = trades[trades.length - 1];
    if (!last || loadingMore) return;
    setLoadingMore(true);
    void loadTrades({ data: { id, before: Number(last.id) } })
      .then((page) => {
        setTrades((current) => {
          const seen = new Set(current.map((trade) => trade.id));
          return [...current, ...page.trades.filter((trade) => !seen.has(trade.id))];
        });
        setMoreTrades(page.more);
      })
      .catch(() => toast("Couldn't load more trades. Try again."))
      .finally(() => setLoadingMore(false));
  }

  const tabs: { id: Tab; label: string; count?: number }[] = card?.found
    ? [
        { id: "overview", label: "Overview" },
        { id: "insights", label: "Insights" },
        { id: "positions", label: "Positions", count: card.open.length },
        { id: "trades", label: "Trades", count: card.trades },
        { id: "coins", label: "Coins", count: card.coins?.length ?? 0 },
        { id: "compare", label: "Compare" },
      ]
    : [];

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    event.preventDefault();
    pick(tabs[next].id);
    tabRefs.current[next]?.focus();
  }

  // The tabs scroll sideways on phones: keep the open one in view.
  useEffect(() => {
    const strip = document.querySelector<HTMLElement>('[aria-label="Profile sections"]');
    const node = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (strip && node) strip.scrollLeft = node.offsetLeft - (strip.clientWidth - node.offsetWidth) / 2;
  }, [tab, card]);

  const openCoin = onOpenCoin ? (coin: ProfileCoin) => onOpenCoin(coin) : undefined;

  if (failed) return <section className="rounded-2xl border border-line bg-panel p-5 text-sm text-muted">Couldn&apos;t load this trader. Try again in a moment.</section>;
  if (!card) {
    return (
      <div role="status" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <span className="sr-only">Loading profile…</span>
        <div className="skeleton h-[34rem] rounded-2xl" />
        <div className="skeleton h-96 rounded-2xl" />
      </div>
    );
  }
  if (!card.found) {
    return <section className="rounded-2xl border border-line bg-panel p-5 text-sm text-muted">This trader isn&apos;t on the board. They may have hidden their results.</section>;
  }

  const traded = days.some((row) => row.pnl !== 0);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
      <div className="flex min-w-0 flex-col gap-4">
        <ProfileHero
          platform="memetrack"
          platformLabel="MemeTrack paper"
          name={name}
          nameClass={limeName(card.badge) ? "text-hot" : undefined}
          avatar={card.avatar}
          facts={[
            { value: (card.followers ?? 0).toLocaleString(), label: "followers" },
            { value: (card.following ?? 0).toLocaleString(), label: "following" },
            { value: card.trades.toLocaleString(), label: "trades" },
            ...(card.startedAt ? [{ value: since(card.startedAt), label: "joined" }] : []),
          ]}
          tags={
            <>
              {card.rank ? (
                <span className="rounded-full bg-hot px-2 py-0.5 text-xs font-bold text-bg tabular-nums">
                  #{card.rank}
                  {card.ranked ? <span className="font-medium opacity-70"> of {card.ranked}</span> : null}
                </span>
              ) : null}
              {card.me ? <span className="rounded-full bg-chip px-2 py-0.5 text-xs font-semibold text-muted">You</span> : null}
              <InviteBadgeChip id={card.badge} />
              {card.trophies && card.trophies.podiums > 0 ? (
                <span
                  className="inline-flex items-center gap-1 rounded-full bg-[#d4af37]/15 px-2 py-0.5 text-xs font-semibold text-[#d4af37]"
                  title={`${card.trophies.gold} gold, ${card.trophies.silver} silver, ${card.trophies.bronze} bronze across ${card.trophies.seasons} seasons`}
                >
                  <Trophy className="size-3" aria-hidden />
                  {trophyLine(card.trophies)}
                </span>
              ) : null}
              {card.bio ? <span className="w-full text-sm leading-relaxed text-muted">{card.bio}</span> : null}
            </>
          }
          copyable={!card.me}
          actions={
            <>
              {card.me ? (
                <ShareResultsButton className="h-9 justify-center" label="Share results" />
              ) : (
                <button
                  type="button"
                  aria-pressed={followed}
                  onClick={onFollow}
                  className={cn("h-9 rounded-full px-5 text-sm font-semibold", followed ? "border border-line text-fg hover:bg-raise" : "bg-hot text-bg hover:opacity-90")}
                >
                  {followed ? "Following" : "Follow"}
                </button>
              )}
              <button
                type="button"
                onClick={copyLink}
                aria-label="Copy profile link"
                title="Copy profile link"
                className="tap grid size-9 shrink-0 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg"
              >
                <Link2 aria-hidden className="size-4" />
              </button>
            </>
          }
          headline={`Closed paper P&L · last ${range === 84 ? "12 weeks" : `${range} days`}`}
          value={days.reduce((sum, row) => sum + row.pnl, 0)}
          ranges={[
            { id: 7, label: "7D" },
            { id: 30, label: "30D" },
            { id: 84, label: "12W" },
          ]}
          range={range}
          onRange={setRange}
          chartTitle="Closed P&L"
          days={traded ? days : null}
          chartNote="Paper trades on MemeTrack, priced by the server from live DexScreener quotes. No real money."
          empty="No closed trades in this range."
          stats={[
            { label: "All-time P&L", value: compactPnl(card.pnl), className: tone(card.pnl) },
            { label: "Return on $10,000", value: signedPct(card.returnPct), className: tone(card.returnPct) },
            { label: "Equity", value: money(card.equity) },
            { label: "Open P&L", value: compactPnl(card.unrealized), className: tone(card.unrealized) },
            ...(traded ? curveFacts(days) : []),
          ]}
        />
        <TopTrades rows={top} onOpenCoin={openCoin} />
                <div role="tablist" aria-label="Profile sections" className="no-scrollbar relative -mx-3 flex gap-1 overflow-x-auto px-3 sm:mx-0 sm:px-0">
                  {tabs.map((item, index) => {
                    const selected = item.id === tab;
                    return (
                      <button
                        key={item.id}
                        ref={(node) => {
                          tabRefs.current[index] = node;
                        }}
                        id={`profile-tab-${item.id}`}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        aria-controls="profile-panel"
                        tabIndex={selected ? 0 : -1}
                        onClick={() => pick(item.id)}
                        onKeyDown={(event) => onTabKey(event, index)}
                        className={cn(
                          "inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium sm:px-4",
                          selected ? "bg-hot text-bg" : "text-muted hover:bg-raise hover:text-fg",
                        )}
                      >
                        {item.label}
                        {item.count ? (
                          <span className={cn("rounded-full px-1.5 text-xs tabular-nums", selected ? "bg-bg/15" : "bg-chip text-faint")}>{item.count}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                <div role="tabpanel" id="profile-panel" aria-labelledby={`profile-tab-${tab}`} className="flex min-w-0 flex-col gap-4">
                  {tab === "overview" ? (
                    <Overview card={card} trades={trades} onTab={pick} onOpenCoin={openCoin} />
                  ) : tab === "insights" ? (
                    <TraderInsights card={card} trades={trades} days={allDays} sources={SOURCE_LABEL} />
                  ) : tab === "compare" ? (
                    <TraderCompare card={card} board={board} onOpenCoin={openCoin} />
                  ) : tab === "positions" ? (
                    <Positions card={card} onOpenCoin={openCoin} />
                  ) : tab === "trades" ? (
                    <Trades trades={trades} more={moreTrades} loading={loadingMore} onMore={more} onOpenCoin={openCoin} />
                  ) : (
                    <Coins coins={card.coins ?? []} onOpenCoin={openCoin} />
                  )}
                </div>
      </div>
      <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-0">
        <CopyPanel source={{ kind: "trader", id, label: name }} copy={copy} blocked={card.me ? "This is you. Open another trader to copy them." : undefined} />
      </aside>
    </div>
  );
}

/** Server days are 84 numbers ending today (UTC); the chart wants dates. */
function datedDays(days: number[]): DayPnl[] {
  const now = Date.now();
  return days.map((value, i) => ({ day: dayKey(now - (days.length - 1 - i) * 86_400_000), pnl: value }));
}

/** Best coins by closed P&L, for the top trades row. */
function topCoins(coins: CoinRecord[]): ProfileTopTrade[] {
  return coins
    .filter((coin) => coin.sells > 0 && coin.realized > 0)
    .sort((a, b) => b.realized - a.realized)
    .slice(0, 4)
    .map((coin) => {
      const cost = coin.sold - coin.realized;
      return { symbol: coin.symbol, chain: coin.chain, address: coin.address, pnl: coin.realized, ret: cost > 0 ? coin.realized / cost : null, time: coin.lastTime };
    });
}

function Overview({
  card,
  trades,
  onTab,
  onOpenCoin,
}: {
  card: TraderCard;
  trades: CardTrade[];
  onTab: (tab: Tab) => void;
  onOpenCoin?: (coin: ProfileCoin) => void;
}) {
  const stats = card.stats;
  const winRate = card.winRate;
  return (
    <>
      <section className="rounded-2xl border border-line bg-panel p-5">
        <h2 className="text-sm font-semibold tracking-tight">Trading stats</h2>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="col-span-2 rounded-xl bg-raise px-3 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-faint">Win rate</span>
              <span className="text-xs text-faint tabular-nums">{card.sells} closed</span>
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums">{winRate == null ? "—" : `${winRate}%`}</div>
            <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-chip" aria-hidden>
              {winRate != null ? (
                <>
                  <span className="bg-up" style={{ width: `${winRate}%` }} />
                  <span className="bg-down" style={{ width: `${100 - winRate}%` }} />
                </>
              ) : null}
            </div>
          </div>
          <Stat label="Profit factor" value={stats?.profitFactor == null ? (card.sells ? "∞" : "—") : stats.profitFactor.toFixed(2)} hint="Gross wins ÷ gross losses" />
          <Stat label="Avg return" value={card.sells ? signedPct(stats?.avgReturnPct ?? 0) : "—"} valueClass={tone(stats?.avgReturnPct ?? 0)} hint="Per closed trade" />
          <Stat label="Avg win" value={stats?.avgWin ? pnl(stats.avgWin) : "—"} valueClass="text-up" />
          <Stat label="Avg loss" value={stats?.avgLoss ? pnl(stats.avgLoss) : "—"} valueClass="text-down" />
          <Stat label="Best trade" value={card.sells ? pnl(card.bestTrade) : "—"} valueClass={tone(card.bestTrade)} />
          <Stat label="Worst trade" value={card.sells ? pnl(card.worstTrade) : "—"} valueClass={tone(card.worstTrade)} />
          <Stat
            label="Streak"
            value={!stats?.streak ? "—" : stats.streak > 0 ? plural(stats.streak, "win", "wins") : plural(-stats.streak, "loss", "losses")}
            valueClass={tone(stats?.streak ?? 0)}
          />
          <Stat label="Best streak" value={stats?.bestStreak ? plural(stats.bestStreak, "win", "wins") : "—"} />
          <Stat label="Volume" value={money(card.volume ?? 0)} hint="Bought + sold" />
          <Stat label="Coins traded" value={String(card.coins?.length ?? 0)} />
        </div>
      </section>

      <DayGrid days={datedDays(card.days).slice(-30)} title="Closed P&L by day" />

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="rounded-2xl border border-line bg-panel p-5">
          <SectionHead title="Open positions" action={card.open.length > 3 ? { label: `All ${card.open.length}`, onClick: () => onTab("positions") } : undefined} />
          {card.open.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No open positions.</p>
          ) : (
            <div className="mt-1 divide-y divide-line">
              {card.open.slice(0, 3).map((row) => (
                <PositionRow key={`${row.chain}:${row.address}`} row={row} equity={card.equity} onOpenCoin={onOpenCoin} compact />
              ))}
            </div>
          )}
        </section>
        <section className="rounded-2xl border border-line bg-panel p-5">
          <SectionHead title="Latest trades" action={trades.length > 4 ? { label: "All trades", onClick: () => onTab("trades") } : undefined} />
          {trades.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No trades yet.</p>
          ) : (
            <div className="mt-1 divide-y divide-line">
              {trades.slice(0, 4).map((trade) => (
                <TradeRow key={trade.id} trade={trade} onOpenCoin={onOpenCoin} />
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}

function SectionHead({ title, action }: { title: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
      {action ? (
        <button type="button" onClick={action.onClick} className="inline-flex h-8 items-center gap-0.5 rounded-full px-2.5 text-xs font-medium text-muted hover:bg-raise hover:text-fg">
          {action.label}
          <ChevronRight aria-hidden className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

type OpenRow = TraderCard["open"][number];

function Positions({ card, onOpenCoin }: { card: TraderCard; onOpenCoin?: (coin: ProfileCoin) => void }) {
  const total = card.open.reduce((sum, row) => sum + row.value, 0);
  return (
    <section className="rounded-2xl border border-line bg-panel p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight">Open positions</h2>
        <span className="text-xs text-faint tabular-nums">
          {money(total)} in coins · {money(Math.max(0, card.equity - total))} cash
        </span>
      </div>
      {card.open.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No open positions right now.</p>
      ) : (
        <div className="mt-1 divide-y divide-line">
          {card.open.map((row) => (
            <PositionRow key={`${row.chain}:${row.address}`} row={row} equity={card.equity} onOpenCoin={onOpenCoin} />
          ))}
        </div>
      )}
    </section>
  );
}

function PositionRow({ row, equity, onOpenCoin, compact }: { row: OpenRow; equity: number; onOpenCoin?: (coin: ProfileCoin) => void; compact?: boolean }) {
  const cost = row.cost ?? row.value - row.pnl;
  const change = cost > 0 ? (row.pnl / cost) * 100 : 0;
  const weight = equity > 0 ? Math.min(100, (row.value / equity) * 100) : 0;
  return (
    <RowButton onClick={onOpenCoin ? () => onOpenCoin({ chain: row.chain, address: row.address, symbol: row.symbol }) : undefined} label={`Open ${row.symbol}`}>
      <CoinBadge symbol={row.symbol} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{row.symbol}</span>
        <span className="block text-xs text-faint tabular-nums">
          {money(row.value)}
          {compact ? null : ` · cost ${money(cost)}`} · {weight.toFixed(0)}% of equity
        </span>
        {compact ? null : (
          <span className="mt-1 block h-1 w-full max-w-48 overflow-hidden rounded-full bg-chip" aria-hidden>
            <span className="block h-full rounded-full bg-hot" style={{ width: `${Math.max(2, weight)}%` }} />
          </span>
        )}
      </span>
      <span className="text-right tabular-nums">
        <span className={cn("block text-sm font-semibold", tone(row.pnl))}>{pnl(row.pnl)}</span>
        <span className={cn("block text-xs", tone(change))}>{signedPct(change)}</span>
      </span>
    </RowButton>
  );
}

type SideFilter = "all" | "buy" | "sell";

function Trades({
  trades,
  more,
  loading,
  onMore,
  onOpenCoin,
}: {
  trades: CardTrade[];
  more: boolean;
  loading: boolean;
  onMore: () => void;
  onOpenCoin?: (coin: ProfileCoin) => void;
}) {
  const [side, setSide] = useState<SideFilter>("all");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase().replace(/^\$/, "");
  const shown = trades.filter((trade) => (side === "all" || trade.side === side) && (!q || trade.symbol.toLowerCase().includes(q)));
  const groups = groupByDay(shown);
  return (
    <section className="rounded-2xl border border-line bg-panel p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-semibold tracking-tight">Paper trades</h2>
        <label className="relative">
          <span className="sr-only">Filter trades by coin</span>
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Coin"
            className="h-8 w-28 rounded-full border border-line bg-raise pl-7 pr-3 text-xs outline-none placeholder:text-faint focus:border-faint sm:w-36"
          />
        </label>
        <div role="radiogroup" aria-label="Trade side" className="flex rounded-full border border-line bg-raise p-0.5">
          {(["all", "buy", "sell"] as SideFilter[]).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={side === value}
              onClick={() => setSide(value)}
              className={cn("h-7 rounded-full px-3 text-xs font-medium", side === value ? "bg-fg text-bg" : "text-muted hover:text-fg")}
            >
              {value === "all" ? "All" : value === "buy" ? "Buys" : "Sells"}
            </button>
          ))}
        </div>
      </div>
      {groups.length === 0 ? (
        <p className="mt-4 text-sm text-muted">{trades.length ? "No trades match." : "No trades yet."}</p>
      ) : (
        groups.map((group) => {
          const closed = group.rows.reduce((sum, trade) => sum + (trade.side === "sell" ? trade.pnl : 0), 0);
          const hasSells = group.rows.some((trade) => trade.side === "sell");
          return (
            <div key={group.day} className="mt-3">
              <div className="flex items-baseline justify-between border-b border-line pb-1.5 text-xs">
                <span className="font-semibold text-muted">{dayLabel(group.day)}</span>
                {hasSells ? <span className={cn("tabular-nums", tone(closed))}>{pnl(closed)} closed</span> : null}
              </div>
              <div className="divide-y divide-line">
                {group.rows.map((trade) => (
                  <TradeRow key={trade.id} trade={trade} onOpenCoin={onOpenCoin} />
                ))}
              </div>
            </div>
          );
        })
      )}
      {more ? (
        <button
          type="button"
          onClick={onMore}
          disabled={loading}
          className="mt-4 h-10 w-full rounded-full border border-line text-sm font-medium text-muted hover:bg-raise hover:text-fg disabled:opacity-60"
        >
          {loading ? "Loading…" : "Load older trades"}
        </button>
      ) : null}
    </section>
  );
}

function TradeRow({ trade, onOpenCoin }: { trade: CardTrade; onOpenCoin?: (coin: ProfileCoin) => void }) {
  const sell = trade.side === "sell";
  const cost = trade.usd - trade.pnl;
  const change = sell && cost > 0 ? (trade.pnl / cost) * 100 : 0;
  const source = trade.source ? SOURCE_LABEL[trade.source] : undefined;
  return (
    <RowButton onClick={onOpenCoin ? () => onOpenCoin({ chain: trade.chain, address: trade.address, symbol: trade.symbol }) : undefined} label={`Open ${trade.symbol}`}>
      <span
        className={cn(
          "grid h-6 w-11 shrink-0 place-items-center rounded-md text-xs font-semibold",
          sell ? "bg-down/15 text-down" : "bg-up/15 text-up",
        )}
      >
        {sell ? "Sell" : "Buy"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold">{trade.symbol}</span>
          {source ? <span className="shrink-0 rounded bg-chip px-1.5 text-[0.6875rem] font-medium text-muted">{source}</span> : null}
        </span>
        <span className="block text-xs text-faint tabular-nums">
          {money(trade.usd)}
          {trade.price ? ` at ${priceText(trade.price)}` : ""} · {ago(trade.time)} ago
        </span>
      </span>
      {sell ? (
        <span className="text-right tabular-nums">
          <span className={cn("block text-sm font-semibold", tone(trade.pnl))}>{pnl(trade.pnl)}</span>
          <span className={cn("block text-xs", tone(change))}>{signedPct(change)}</span>
        </span>
      ) : null}
    </RowButton>
  );
}

type CoinSort = "pnl" | "recent" | "trades";

function Coins({ coins, onOpenCoin }: { coins: CoinRecord[]; onOpenCoin?: (coin: ProfileCoin) => void }) {
  const [sort, setSort] = useState<CoinSort>("pnl");
  const rows = [...coins].sort((a, b) =>
    sort === "pnl" ? b.realized - a.realized : sort === "trades" ? b.trades - a.trades || b.lastTime - a.lastTime : b.lastTime - a.lastTime,
  );
  const peak = Math.max(1, ...coins.map((coin) => Math.abs(coin.realized)));
  return (
    <section className="rounded-2xl border border-line bg-panel p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-semibold tracking-tight">Coins traded</h2>
        <div role="radiogroup" aria-label="Sort coins" className="flex rounded-full border border-line bg-raise p-0.5">
          {(
            [
              ["pnl", "P&L"],
              ["recent", "Recent"],
              ["trades", "Most traded"],
            ] as [CoinSort, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={sort === value}
              onClick={() => setSort(value)}
              className={cn("h-7 rounded-full px-3 text-xs font-medium", sort === value ? "bg-fg text-bg" : "text-muted hover:text-fg")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No coins traded yet.</p>
      ) : (
        <div className="mt-2 divide-y divide-line">
          {rows.map((coin) => (
            <RowButton
              key={`${coin.chain}:${coin.address}`}
              onClick={onOpenCoin ? () => onOpenCoin({ chain: coin.chain, address: coin.address, symbol: coin.symbol }) : undefined}
              label={`Open ${coin.symbol}`}
            >
              <CoinBadge symbol={coin.symbol} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{coin.symbol}</span>
                <span className="block text-xs text-faint tabular-nums">
                  {coin.trades} {coin.trades === 1 ? "trade" : "trades"}
                  {coin.sells ? ` · ${Math.round((coin.wins / coin.sells) * 100)}% won` : ""} · bought {money(coin.bought)} · {ago(coin.lastTime)} ago
                </span>
              </span>
              <span className="w-24 text-right tabular-nums sm:w-32">
                <span className={cn("block text-sm font-semibold", tone(coin.realized))}>{coin.sells ? pnl(coin.realized) : "Open"}</span>
                {coin.sells ? (
                  <span className="mt-1 flex h-1 w-full overflow-hidden rounded-full bg-chip" aria-hidden>
                    <span
                      className={cn("h-full rounded-full", coin.realized >= 0 ? "ml-auto bg-up" : "bg-down")}
                      style={{ width: `${Math.max(3, (Math.abs(coin.realized) / peak) * 100)}%` }}
                    />
                  </span>
                ) : null}
              </span>
            </RowButton>
          ))}
        </div>
      )}
    </section>
  );
}

function RowButton({ onClick, label, children }: { onClick?: () => void; label: string; children: ReactNode }) {
  if (!onClick) return <div className="flex items-center gap-3 py-2.5">{children}</div>;
  return (
    <button type="button" onClick={onClick} title={label} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-raise">
      {children}
    </button>
  );
}

function CoinBadge({ symbol }: { symbol: string }) {
  return (
    <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-chip text-xs font-bold text-muted ring-1 ring-inset ring-fg/10">
      {symbol.replace(/^\$/, "").slice(0, 2).toUpperCase()}
    </span>
  );
}

function Stat({ label, value, valueClass, hint }: { label: string; value: string; valueClass?: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-raise px-3 py-2.5" title={hint}>
      <div className="text-xs text-faint">{label}</div>
      <div className={cn("mt-0.5 truncate text-sm font-semibold tabular-nums", valueClass)}>{value}</div>
    </div>
  );
}
