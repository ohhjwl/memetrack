import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { toast } from "sonner";
import { autoSlippageBps, compactAmount, DEFAULT_PRIORITY, DEFAULT_SLIPPAGE, explainSwapError, nextPriority, nextSlippage, priorityLabel, readPriority, slippageLabel, readSlippage, writePriority, type AutoSlippageInput, type PrioritySetting } from "@/lib/swap-core";
import type { SwapRun } from "@/components/swap-status";
import { ArrowDown, ArrowUp, Bell, CircleHelp, Command, Copy, LayoutGrid, List, Search, Settings, Star, X } from "lucide-react";
import { ChainDesk, ChainPanel, type ChainActions } from "@/components/chain-tracker";
import type { ChainToken } from "@/lib/chain-core";
import { isShown, setShown } from "@/lib/desk-layout-core";
import { useServerFn } from "@tanstack/react-start";
import { loadMentions, type Mention } from "@/lib/mentions";
import {
  changeOf,
  loadMajors,
  loadPerps,
  loadTokenLive,
  searchTokens,
  type Major,
  type Perp,
  type RugReport,
  type Token,
  type WindowKey,
} from "@/lib/market";
import { cachedTrending, loadTrendingFast } from "@/lib/trending";
import { cn, money, pct, pnl, price, shortAddr } from "@/lib/utils";
import type { ChartOrderLine, ChartPosition, ChartTrade } from "@/components/coin-chart";
import { averageEntry, onLiveFills, readLiveFills, recordLiveFill, type LiveFill } from "@/lib/live-fills";
import { SafetyBadge } from "@/components/safety-badge";
import { useWhatsNewToast } from "@/lib/use-whats-new";
import { requestRug, safetyKey } from "@/lib/safety";
import { isPaperToken, paperToken } from "@/lib/coin-maker-core";
import { listPaperCoins, tradePaperCoin, usePaperCoins } from "@/lib/paper-coins";
import { DESK_CHAINS, chainLabel } from "@/lib/chains";
import { useChainCoins } from "@/lib/chain-coins";
import { ChainChip } from "@/components/chain-chip";
import { AdminDesk, CalloutsView, CoinChart, CompareView, CreateCoin, JournalSheet, LearnDesk, PaperDesk, PerpsTerminal, preloadViews, ProTerminal, SettingsPage, TraderPanel, WalletDesk } from "@/components/lazy-views";
import { useSchedulerNudge } from "@/lib/scheduled-run";
import { InstagramSupport } from "@/components/ig-support";
import { UserButton } from "@/lib/auth/gates";
import { signOut } from "@/lib/auth/client";
import { getMe, type Me } from "@/lib/accounts";
import { PulseBoard } from "@/components/pulse-board";
import { LaunchFeed } from "@/components/launch-feed";
import { TradeTape } from "@/components/trade-tape";
import { CalloutsFeed } from "@/components/callouts-feed";
import { useCalloutsEngine } from "@/lib/callouts-store";
import { prefetchCandles } from "@/lib/candle-client";
import { NarrativesPanel } from "@/components/narratives-panel";
import { isNarrativeId } from "@/lib/narrative-alerts-core";
import { DeskGrid, LayoutDrawer, LayoutRail } from "@/components/desk-layout";
import { useDeskLayout } from "@/lib/use-desk-layout";
import { DeskSwitch } from "@/components/pro/desk-switch";
import { ModeToggle } from "@/components/pro/mode-toggle";
import type { RailCoin } from "@/components/pro/alpha-rail";
import type { TicketLive } from "@/components/trade-ticket";
import { useProPrefs } from "@/lib/use-pro-prefs";
import { useFastDca } from "@/lib/use-fast-dca";
import type { DeskMode, ProFill } from "@/lib/desk-mode-core";
import { bracketLegs, type Bracket } from "@/lib/bracket-core";
import { sellSlice, type DcaRun, type TurnResult } from "@/lib/fast-dca-core";
import type { WalletCoin } from "@/components/wallet-desk";
import { WalletBar, type WalletActions } from "@/components/wallet-bar";
import { readA11y, useModal } from "@/lib/a11y";
import { ViewTabs, type ViewTab } from "@/components/view-tabs";
import { CoinCards, HeatmapPanel, MarketView, MoversPanel } from "@/components/market-view";
import { DESK_TABS, shownTabs, type CoinColumn } from "@/lib/desk-prefs-core";
import { readDeskPrefs, useDeskPrefs } from "@/lib/use-desk-prefs";
import { sortCoins, type CoinSort } from "@/lib/market-core";
import { CommandPalette } from "@/components/command-palette";
import { LiveNumber } from "@/components/live-number";
import { parseRecent, pushRecent } from "@/lib/command-palette-core";
import { useSavedWallets } from "@/lib/use-saved-wallets";
import { useWalletHistory } from "@/lib/use-wallet-history";
import { mergeWalletFills } from "@/lib/wallet-history-core";
import { fillKey, paperTrades, walletTrades } from "@/lib/portfolio-analytics-core";
import { fillTargets, type JournalTarget } from "@/lib/trade-journal-core";
import { useTradeJournal } from "@/lib/use-trade-journal";
import type { ProfileCoin } from "@/components/trader-panel";
import { isPublicId } from "@/lib/leaderboard-core";
import { parseRef } from "@/lib/platform-profile-core";
import { searchBoard, TraderBoard, useLeaderboard } from "@/components/leaderboard";
import { PlatformPanel } from "@/components/platform-board";
import { PnlCalendar } from "@/components/pnl-calendar";
import { ContestDesk, ContestStrip, useContest } from "@/components/contest-desk";
import { CopyDesk, CopyPrompts, CopyRuleEditor, type CopySource } from "@/components/copy-desk";
import { useCopyTrading } from "@/lib/copy-trade-client";
import { SniperBar, SniperManager, SnipePrompts } from "@/components/sniper-desk";
import { useSniper } from "@/lib/sniper-client";
import { snipeExits, type SnipeBuy } from "@/lib/sniper-core";
import { defaultRule, exitPrices, type CopyRule, type CopyTrade } from "@/lib/copy-trade-core";
import type { LeaderRow } from "@/lib/leaderboard";
import { usePaperSync } from "@/lib/paper-sync";
import { useClaimInvite } from "@/lib/referral-claim";
import { mirrorTarget, useCoinDeepLink } from "@/lib/alerts/client";
import { useWatchlistSync } from "@/lib/watchlist-sync";
import { isVenueId, type VenueId } from "@/lib/venues";
import { INSTAGRAM_URL } from "@/lib/instagram";
import { applyTheme, CLASSIC_GREY, DEFAULT_THEME, sameTheme, THEME_FIELDS, THEME_VERSION_KEY, type Theme } from "@/lib/themes";
import { applyCopies, armAlert, armLiqAlert, asToken, checkSafety, copyPasses, emptyBook, emptyFilter, paperBuy, paperSell, readBook, clearFillNotes, setStops, summarize, START_CASH, type Book } from "@/lib/paper";
import { availableWallets, cancelTriggerOrder, connectWallet, createTriggerOrder, disconnectWallet, jupiterBuy, jupiterBuySol, jupiterSell, listTriggerOrders, mintDecimals, previewSwap, reconnectTrusted, setJitoTip, setPrioritySetting, setSlippageBps, SOL_MINT, swapFill, watchSignature, type SwapOptions, type SwapResult, solBalance, solPriceUsd, tokenHolding, uiToRaw, PLATFORM_FEE_BPS, PLATFORM_FEE_LABEL, type TriggerOrder, type WalletKind } from "@/lib/jupiter";
import { mintPrices, readWalletStops, usePaperOrders, useWalletOrders, writeWalletStops, type WalletStop } from "@/lib/orders-client";
import { sellRaw, type NewWalletOrder, type WalletOrder } from "@/lib/wallet-orders-core";
import { RecurringList, RecurringPrompts, type RecurringInput } from "@/components/recurring-buys";
import { useRecurring } from "@/lib/recurring-client";
import { scheduleText, type RecurringRun } from "@/lib/recurring-core";
import { WalletOrderPrompts } from "@/components/wallet-order-prompts";
import { orderLabel, type PaperOrder } from "@/lib/orders-core";
import { OrdersList, type PaperOrderInput, type WalletOrderInput } from "@/components/order-ticket";
import { downloadPnlCard } from "@/lib/pnl-card";
import { loadWalletActivity, type WalletEvent } from "@/lib/wallets";
import { followWallet, listFollowedWallets, unfollowWallet } from "@/lib/wallet-tracker";
import { MAX_FOLLOWS, cleanLabel, isWalletAddress, type FollowedWallet } from "@/lib/wallet-tracker-core";
import type { Print } from "@/lib/tape";
import { LogoMark } from "@/components/logo";
import { BottomNav, type BottomTab } from "@/components/bottom-nav";
import { QuickBuy } from "@/components/quick-buy";
import { modalOpen } from "@/lib/a11y";
import { glance as portfolioGlance, pctLabel } from "@/lib/portfolio-glance-core";
import { InstallBanner } from "@/components/install-app";
import { SiteBanner } from "@/components/site-banner";
import { walletPauseMessage } from "@/lib/site-controls";
import { FirstTradeGuide, GuidesSheet, WelcomeSheet } from "@/components/onboarding";
import { ONBOARDING_KEY, advance, currentStep, freshState, guideLot, markRead, markStep, pickStarterCoin, readOnboarding, shouldWelcome, type OnboardingState } from "@/lib/onboarding-core";
import type { GuideAction } from "@/lib/guides";
import { isComparable } from "@/lib/coin-compare-core";
import { takeCompareLink, useComparePicks } from "@/lib/use-coin-compare";
import { useBackClose } from "@/lib/back-close";
import { WatchAlertSheet, WatchlistPanel } from "@/components/watchlist-panel";
import { useTokensById, useWatchAlerts, useWatchedTokens } from "@/lib/use-watch-alerts";
import { ruleActive } from "@/lib/watch-alerts-core";
import { SIGN_IN_PATH } from "@/lib/auth/gates";
import { RowButton } from "@/components/controls";
import { Link } from "@tanstack/react-router";
import { LEGAL_DOCS, LEGAL_UPDATED, LegalBody, type LegalDoc } from "@/components/legal";

type FilterId = "trending" | "new" | "launches" | "held" | "graduated" | "bonding" | "watch" | "perps" | "pulse" | "made";
type MobilePane = "hot" | "tokens" | "traders" | "feed";
type View = "discover" | "settings" | "paper" | "wallets" | "contest" | "copy" | "admin" | "chain" | "learn" | "market" | "callouts" | "create" | "compare";
type SwapOutcome = { signature: string; state: "confirmed" | "failed" | "expired" | "unknown" } | null;
type SwapSpec = {
  token: Token;
  side: "buy" | "sell";
  amount: string;
  sizeUsd: number;
  send: (opts: SwapOptions) => Promise<SwapResult | null>;
  /** Called once when an attempt ends, retries from the swap card included. */
  onEnd?: (outcome: SwapOutcome) => Promise<void>;
};
type SavedView = { name: string; filter: FilterId; chain: string; sort: CoinSort; windowKey: WindowKey; up?: boolean; mcMin?: string; mcMax?: string };

const WINDOWS: { id: WindowKey; label: string }[] = [
  { id: "m5", label: "5m" },
  { id: "h1", label: "1h" },
  { id: "h6", label: "6h" },
  { id: "h24", label: "24h" },
];

const SORTS: { id: CoinSort; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "mcap", label: "Market cap" },
  { id: "volume", label: "Volume" },
  { id: "move", label: "Change" },
  { id: "liq", label: "Liquidity" },
  { id: "buys", label: "Buy share" },
  { id: "age", label: "Newest" },
];

const FILTERS: { id: FilterId; label: string }[] = [
  { id: "trending", label: "Trending" },
  { id: "new", label: "New" },
  { id: "launches", label: "Launches" },
  { id: "held", label: "Deepest pools" },
  { id: "graduated", label: "Graduated" },
  { id: "bonding", label: "Bonding" },
  { id: "pulse", label: "Pulse" },
  { id: "watch", label: "Watchlist" },
  { id: "made", label: "Created" },
  { id: "perps", label: "Perps" },
];

function readList(key: string) {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function readSnap() {
  if (typeof window === "undefined") return {} as Record<string, number>;
  try {
    const parsed = JSON.parse(localStorage.getItem("mt-snap") || "{}") as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, number>;
  } catch {
    return {};
  }
}

function readViews(): SavedView[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem("mt-views") || "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item === "object" && typeof (item as SavedView).name === "string") as SavedView[];
  } catch {
    return [];
  }
}

function readTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const parsed = JSON.parse(localStorage.getItem("mt-theme") || "null") as Partial<Theme> | null;
    if (!parsed || typeof parsed !== "object") return DEFAULT_THEME;
    // The desk used to save the old grey default on every visit. Move those devices to the new
    // Ink default once; anyone who picks Grey again in Settings > Display keeps it.
    if (localStorage.getItem(THEME_VERSION_KEY) !== "ink") {
      localStorage.setItem(THEME_VERSION_KEY, "ink");
      if (sameTheme(parsed, CLASSIC_GREY)) return DEFAULT_THEME;
    }
    const next = { ...DEFAULT_THEME };
    for (const field of THEME_FIELDS) {
      const value = parsed[field.key];
      if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)) next[field.key] = value;
    }
    return next;
  } catch {
    return DEFAULT_THEME;
  }
}

function readQuick() {
  const fallback = [10, 100, 500, 1000];
  if (typeof window === "undefined") return fallback;
  try {
    const parsed = JSON.parse(localStorage.getItem("mt-quick-usd") || "null") as unknown;
    if (!Array.isArray(parsed) || parsed.length !== 4) return fallback;
    const next = parsed.map((item) => Math.round(Number(item)));
    if (next.some((item) => !(item >= 1) || item > 1_000_000)) return fallback;
    return next;
  } catch {
    return fallback;
  }
}

function lookalikes(token: Token, pool: Token[]) {
  const words = new Set(
    `${token.name} ${token.symbol}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 3),
  );
  const scored = pool
    .filter((other) => other.id !== token.id)
    .map((other) => {
      const bits = `${other.name} ${other.symbol}`.toLowerCase().split(/[^a-z0-9]+/);
      const shared = bits.filter((bit) => words.has(bit)).length;
      return { other, score: shared * 3 + (other.chain === token.chain ? 1 : 0) };
    })
    .filter((row) => row.score > 1)
    .sort((a, b) => b.score - a.score);
  if (scored.length) return scored.slice(0, 4).map((row) => row.other);
  return pool
    .filter((other) => other.id !== token.id && other.chain === token.chain)
    .sort((a, b) => Math.abs(a.marketCap - token.marketCap) - Math.abs(b.marketCap - token.marketCap))
    .slice(0, 4);
}

function contractIn(text: string) {
  return (text.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/g) ?? []).slice(0, 2);
}

type DeskNote = { id: string; title: string; body: string; at: number; tokenId?: string; read: boolean };

/** Bring the journal into view once Portfolio (loaded on demand) has drawn it. */
function scrollToJournal(tries = 30) {
  const card = document.getElementById("trade-journal");
  if (card) card.scrollIntoView({ block: "start" });
  else if (tries > 0) window.setTimeout(() => scrollToJournal(tries - 1), 100);
}

function ago(ts?: number) {
  if (!ts) return "now";
  const mins = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function dollarMove(token: Token, windowKey: WindowKey) {
  const change = token.change[windowKey] / 100;
  if (change <= -0.95 || !token.marketCap) return 0;
  return token.marketCap - token.marketCap / (1 + change);
}

function hueOf(text: string) {
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) hash = (hash * 31 + text.charCodeAt(index)) % 360;
  return hash;
}

function tint(text: string) {
  const hue = hueOf(text);
  return {
    backgroundImage: `linear-gradient(135deg, hsl(${hue} 70% 60% / 0.34), hsl(${(hue + 50) % 360} 60% 50% / 0.16))`,
  };
}

function Mark({ token, className }: { token: Pick<Token, "symbol" | "image">; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!token.image || failed) {
    return (
      <span
        style={tint(token.symbol || "?")}
        className={cn(
          "grid shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold text-fg ring-1 ring-inset ring-fg/10",
          className,
        )}
      >
        {(token.symbol || "?").slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={token.image}
      alt=""
      className={cn("shrink-0 rounded-full object-cover ring-1 ring-fg/10", className)}
      onError={() => setFailed(true)}
    />
  );
}

function Face({ name }: { name: string }) {
  const letter = name.replace(/^Sample\s+/i, "").slice(0, 1).toUpperCase();
  return (
    <span style={tint(name)} className="grid size-8 shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold ring-1 ring-inset ring-fg/10">
      {letter}
    </span>
  );
}

export function Discover() {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [majors, setMajors] = useState<Major[]>([]);
  const [perps, setPerps] = useState<Perp[]>([]);
  const [perpsFailed, setPerpsFailed] = useState(false);
  const [view, setView] = useState<View>("discover");
  const [prefs, savePrefs] = useDeskPrefs();
  // Lite is this desk; Pro swaps the discover view for the terminal in components/pro.
  const [pro, savePro] = useProPrefs();
  const proOn = pro.mode === "pro";
  const proRef = useRef(proOn);
  proRef.current = proOn;
  const [theme, setTheme] = useState<Theme>(DEFAULT_THEME);
  const [paperOn, setPaperOn] = useState(() => {
    if (typeof window === "undefined") return true;
    const flag = localStorage.getItem("mt-paper-on");
    return flag == null ? true : flag === "1";
  });
  const [book, setBook] = useState<Book>(() =>
    typeof window === "undefined" ? emptyBook() : readBook(localStorage.getItem("mt-paper")),
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Token[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [windowKey, setWindowKey] = useState<WindowKey>("h24");
  const [filter, setFilter] = useState<FilterId>("trending");
  const [sort, setSort] = useState<CoinSort>("default");
  const [sortUp, setSortUp] = useState(false);
  const [chain, setChain] = useState("all");
  // Coin chart and trader card load on demand; fetch them once the desk is idle.
  useEffect(() => preloadViews(), []);
  // The chain menu is remembered on this device (mt-chain).
  useEffect(() => {
    try {
      const saved = localStorage.getItem("mt-chain");
      if (saved) setChain(saved);
    } catch {
      /* storage blocked */
    }
  }, []);
  const pickChain = (next: string) => {
    setChain(next);
    try {
      localStorage.setItem("mt-chain", next);
    } catch {
      /* storage blocked */
    }
  };
  const [selected, setSelected] = useState<Token | null>(null);
  /** Coin whose own alert rule (Watchlist bell) is open. */
  const [alertFor, setAlertFor] = useState<Token | null>(null);
  const [rug, setRug] = useState<RugReport | null>(null);
  const [rugLoading, setRugLoading] = useState(false);
  const [trader, setTrader] = useState<string | null>(null);
  const [quickBuyOpen, setQuickBuyOpen] = useState(false);
  const [moreFilters, setMoreFilters] = useState(false);
  const [legal, setLegal] = useState<LegalDoc | null>(null);
  const legalRef = useRef<HTMLDivElement>(null);
  useModal(legalRef, legal !== null, () => setLegal(null));
  const [pane, setPane] = useState<MobilePane>("tokens");
  const [narrativeFocus, setNarrativeFocus] = useState<{ id: string; at: number } | null>(null);
  const [watch, setWatch] = useState<string[]>([]);
  const [followed, setFollowed] = useState<string[]>([]);
  const [followOnly, setFollowOnly] = useState(false);
  const [alerts, setAlerts] = useState(false);
  const [recap, setRecap] = useState<string[]>([]);
  const [views, setViews] = useState<SavedView[]>([]);
  const [viewName, setViewName] = useState("");
  const [venue, setVenue] = useState<VenueId>("axiom");
  const [walletEvents, setWalletEvents] = useState<Record<string, WalletEvent[]>>({});
  const [walletRules, setWalletRules] = useState<Record<string, FollowedWallet>>({});
  const [walletOpen, setWalletOpen] = useState<string | undefined>(undefined);
  const [stored, setStored] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  useSchedulerNudge(Boolean(me));
  useWhatsNewToast();
  const [meReady, setMeReady] = useState(false);
  const deskLayout = useDeskLayout(me?.userId ?? null, meReady);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [mission] = useState("");
  const [notes, setNotes] = useState<DeskNote[]>([]);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [activeNote, setActiveNote] = useState<string | null>(null);
  const [igOpen, setIgOpen] = useState(false);
  const [onboard, setOnboard] = useState<OnboardingState | null>(null);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [guidesOpen, setGuidesOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Read by the global key handler, which is bound once: true while something covers the desk.
  const overlayRef = useRef(false);
  overlayRef.current = (selected != null && !proOn) || trader != null || inboxOpen || layoutOpen || paletteOpen;
  const [recentCoins, setRecentCoins] = useState<string[]>([]);
  const [coinFlags, setCoinFlags] = useState<string[]>([]);
  const [walletAddr, setWalletAddr] = useState<string | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  const [dnd, setDnd] = useState(false);
  const [slippage, setSlippage] = useState<number>(DEFAULT_SLIPPAGE);
  const [quickUsd, setQuickUsd] = useState<number[]>([10, 100, 500, 1000]);
  const [quick, setQuick] = useState(false);
  const [priority, setPriority] = useState<PrioritySetting>(DEFAULT_PRIORITY);
  const [swapRun, setSwapRun] = useState<SwapRun | null>(null);
  const swapRetry = useRef<((opts: SwapOptions) => void) | null>(null);
  const [mcMin, setMcMin] = useState("");
  const [mcMax, setMcMax] = useState("");
  const [solBal, setSolBal] = useState(0);
  const [solOk, setSolOk] = useState(true);
  const [solPx, setSolPx] = useState(0);
  const [deviceFills, setDeviceFills] = useState<LiveFill[]>([]);
  useEffect(() => {
    setDeviceFills(readLiveFills());
    return onLiveFills(() => setDeviceFills(readLiveFills()));
  }, []);
  const [seedSol, setSeedSol] = useState<number | null>(null);
  const [holding, setHolding] = useState(0);
  const [swapBusy, setSwapBusy] = useState(false);
  const [walletStops, setWalletStops] = useState<WalletStop[]>([]);
  const [triggerOrders, setTriggerOrders] = useState<TriggerOrder[]>([]);
  const loadMe = useServerFn(getMe);
  const leaders = useLeaderboard(me != null);
  const saved = useSavedWallets(me?.userId ?? null);
  const wallets = saved.wallets;
  // Full on-chain swap history of the account's wallets, merged with swaps logged on this device.
  const walletHistory = useWalletHistory(
    wallets.map((row) => row.address),
    me != null && saved.sync === "account",
  );
  const readWallets = useMemo(
    () => Object.values(walletHistory.status).filter((row) => row.done).map((row) => row.address).sort().join(","),
    [walletHistory.status],
  );
  const liveFills = useMemo<LiveFill[]>(
    () => mergeWalletFills(deviceFills, walletHistory.fills, new Set(readWallets ? readWallets.split(",") : [])),
    [deviceFills, walletHistory.fills, readWallets],
  );
  const journal = useTradeJournal(me?.userId ?? null, meReady);
  const [journalOn, setJournalOn] = useState<JournalTarget | null>(null);
  const contest = useContest(me != null);
  const contestRefresh = contest.refresh;
  const leadersRefresh = leaders.refresh;
  // Pro's "buy with exits" waits here until the server has the buy, because its exits sell from that record.
  const syncWaiters = useRef<(() => void)[]>([]);
  const onPaperSynced = useCallback(() => {
    syncWaiters.current.splice(0).forEach((done) => done());
    leadersRefresh();
    contestRefresh();
  }, [leadersRefresh, contestRefresh]);
  const paperSync = usePaperSync(book, stored && me != null, onPaperSynced);
  const paperOrders = usePaperOrders(stored && me != null, (order) => applyOrderFill(order));
  const copyTrading = useCopyTrading(stored && me != null, (trade) => applyCopyFill(trade));
  const [copyEdit, setCopyEdit] = useState<{ source: CopySource; rule?: CopyRule } | null>(null);
  const [copyBusy, setCopyBusy] = useState<string | null>(null);
  const sniper = useSniper(stored && me != null, (buy) => applySnipeFill(buy));
  const [sniperOpen, setSniperOpen] = useState(false);
  const [snipeBusy, setSnipeBusy] = useState<string | null>(null);
  const walletOrders = useWalletOrders(stored && me != null);
  const recurring = useRecurring(stored && me != null, (run) => applyRecurringFill(run));
  const [recurringBusy, setRecurringBusy] = useState<string | null>(null);
  const [orderBusy, setOrderBusy] = useState<string | null>(null);
  const madeBusy = useRef(false);
  const signedInRef = useRef(false);
  signedInRef.current = me != null;
  const searchRef = useRef<HTMLInputElement>(null);
  const phoneSearchRef = useRef<HTMLInputElement>(null);
  // Both search boxes are in the page (header, and the phone row); focus whichever one shows.
  const focusSearch = () => (searchRef.current?.offsetParent ? searchRef : phoneSearchRef).current?.focus();
  const booted = useRef(false);
  const tokensLoaded = useRef(false);
  const hotSeen = useRef<Set<string>>(new Set());
  const seededWallets = useRef<Set<string>>(new Set());
  const alertsRef = useRef(false);
  useWatchlistSync(me?.userId ?? null, stored, watch, setWatch);
  const watchAlerts = useWatchAlerts(me?.userId ?? null);
  useClaimInvite(Boolean(me));
  useCoinDeepLink(stored, setSelected);

  // Device-only copy (older desks) moves to a server paper rule the first time a signed-in desk loads.
  const copyReady = copyTrading.ready;
  useEffect(() => {
    if (!copyReady || !me || !stored) return;
    const legacy = bookRef.current.wallets.filter((wallet) => wallet.copy);
    if (!legacy.length) return;
    void (async () => {
      let moved = 0;
      for (const wallet of legacy) {
        if (copyTrading.rules.some((rule) => rule.sourceKind === "wallet" && rule.sourceId === wallet.address)) continue;
        const size = wallet.filter.size >= 5 ? wallet.filter.size : bookRef.current.copySize;
        const result = await copyTrading.save({
          ...defaultRule("paper"),
          sourceKind: "wallet",
          sourceId: wallet.address,
          label: wallet.label.slice(0, 24),
          amount: size,
          maxPerTrade: 0,
          minMcap: wallet.filter.minMcap,
          minLiquidity: wallet.filter.minLiq,
          stopLossPct: 0,
          takeProfitPct: 0,
          copySells: false,
        });
        if (result.ok) moved += 1;
      }
      setBook((current) => ({ ...current, wallets: current.wallets.map((wallet) => (wallet.copy ? { ...wallet, copy: false } : wallet)) }));
      if (moved) toast("Copy trading now runs on your account", { description: "Your wallet copies keep going with MemeTrack closed. Manage them under Copy." });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copyReady, me?.userId, stored]);

  const compare = useComparePicks();
  const startRead = useRef(false);
  // Home-screen shortcuts and short links open a section: /app?tab=tokens|traders|feed|hot|portfolio|copy|learn|settings|wallets|contest|chain|market|callouts|compare.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    // Narrative heat alerts link to /app?narrative=<theme>: open the Narratives panel on it.
    const narrative = params.get("narrative");
    if (isNarrativeId(narrative)) {
      setNarrativeFocus({ id: narrative, at: Date.now() });
      if (!tab) setPane("hot");
    }
    params.delete("narrative");
    // Perps alerts link to /app?perps=<market>: open Pro Mode's perps desk on it.
    const perp = params.get("perps");
    if (perp && /^[A-Za-z0-9]{1,20}$/.test(perp)) savePro({ mode: "pro", desk: "perps", perp });
    params.delete("perps");
    // A plain visit opens on the page, filter and window picked in Settings > Desk. A link to something keeps its own.
    // Once: this effect strips the link's parameters, so a second run (React dev mode) would look like a plain visit.
    const first = !startRead.current;
    startRead.current = true;
    if (first && ![...params.keys()].some((key) => key !== "source")) {
      const chosen = readDeskPrefs();
      setView(takeCompareLink() ? "compare" : chosen.start);
      setFilter(chosen.startFilter);
      setWindowKey(chosen.startWindow);
    }
    if (!tab && !params.has("source") && !narrative && !perp) return;
    if (perp) setView("discover");
    else if (tab === "portfolio") setView("paper");
    else if (tab === "copy") setView("copy");
    else if (tab === "learn") setView("learn");
    else if (tab === "settings") setView("settings");
    else if (tab === "wallets") setView("wallets");
    else if (tab === "contest") setView("contest");
    else if (tab === "chain") setView("chain");
    else if (tab === "create") setView("create");
    else if (tab === "market") setView("market");
    else if (tab === "callouts") setView("callouts");
    else if (tab === "compare") setView("compare");
    else if (tab === "hot" || tab === "tokens" || tab === "traders" || tab === "feed") setPane(tab);
    // Read by useComparePicks, whose effect runs before this one.
    if (tab === "compare") params.delete("coins");
    params.delete("tab");
    params.delete("source");
    const rest = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
  }, [savePro]);

  // First-trade guide: tick steps off as the paper book, open coin and view change.
  useEffect(() => {
    if (!onboard || onboard.status !== "guide") return;
    const next = advance(onboard, {
      fills: book.fills,
      lots: book.lots,
      orderTokens: paperOrders.orders.filter((order) => order.status === "open" && order.side === "sell").map((order) => order.tokenId),
      coinOpen: selected != null,
      portfolioOpen: view === "paper",
    });
    if (next !== onboard) saveOnboard(next);
  }, [onboard, book.fills, book.lots, paperOrders.orders, selected, view]);

  // Light up what the current guide step points at (styles.css: html[data-tour]).
  const guideStep = onboard?.status === "guide" ? currentStep(onboard) : null;
  const guideFolded = onboard?.folded ?? false;
  useEffect(() => {
    const root = document.documentElement;
    let target = "";
    if (guideStep && !guideFolded && !welcomeOpen && !guidesOpen) {
      if ((guideStep === "open" || guideStep === "buy") && !selected && view === "discover") target = "coins";
      else if (guideStep === "buy" && selected) target = "ticket";
      else if (guideStep === "portfolio" && !selected && view !== "paper") target = "portfolio";
    }
    if (target) root.dataset.tour = target;
    else delete root.dataset.tour;
    if (target === "ticket") {
      const t = window.setTimeout(() => document.querySelector('[data-tour-target="ticket"]')?.scrollIntoView({ block: window.matchMedia("(max-width: 639px)").matches ? "start" : "nearest", behavior: "smooth" }), 350);
      return () => window.clearTimeout(t);
    }
  }, [guideStep, guideFolded, welcomeOpen, guidesOpen, selected, view]);
  useEffect(() => () => void delete document.documentElement.dataset.tour, []);

  // Row density and page width (Settings > Desk) are CSS switches on <html>.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.density = prefs.density;
    root.dataset.width = prefs.pageWidth;
    return () => {
      delete root.dataset.density;
      delete root.dataset.width;
    };
  }, [prefs.density, prefs.pageWidth]);

  // Each section names itself in the browser tab, and a control that disappeared with the old
  // section doesn't strand the keyboard at the top of the page.
  const viewLabel = DESK_TABS.find((tab) => tab.id === view)?.label ?? (view === "admin" ? "Admin" : "Settings");
  const baseTitle = useRef("");
  useEffect(() => {
    if (!baseTitle.current) baseTitle.current = document.title;
    document.title = view === "discover" ? baseTitle.current : `${viewLabel} · MemeTrack`;
    if (view !== "discover" && document.activeElement === document.body) document.getElementById("main")?.focus({ preventScroll: true });
  }, [view, viewLabel]);
  useEffect(() => () => void (baseTitle.current && (document.title = baseTitle.current)), []);

  // Phone Back closes the coin, the trader card, or the open view before it leaves the app.
  useBackClose(view !== "discover", () => setView("discover"));
  useBackClose(Boolean(selected) && !proOn, () => setSelected(null));

  // Pro always has a coin open. It keeps the one you had, and a coin picked on another page comes
  // back to the terminal. A coin Pro chose by itself doesn't pop open when you return to Lite.
  const lastView = useRef(view);
  const proCoin = useRef<Token | null>(null);
  const autoCoin = useRef(false);
  const firstCoin = tokens[0] ?? null;
  useEffect(() => {
    const moved = lastView.current !== view;
    lastView.current = view;
    if (!proOn) {
      const auto = autoCoin.current ? proCoin.current?.id : null;
      autoCoin.current = false;
      proCoin.current = null;
      if (auto) setSelected((cur) => (cur?.id === auto ? null : cur));
      return;
    }
    if (view === "discover") {
      if (selected) {
        if (proCoin.current && selected.id !== proCoin.current.id) autoCoin.current = false;
        proCoin.current = selected;
        return;
      }
      const next = proCoin.current ?? firstCoin;
      if (!next) return;
      if (!proCoin.current) autoCoin.current = true;
      proCoin.current = next;
      setSelected(next);
    } else if (selected) {
      if (moved && selected.id === proCoin.current?.id) setSelected(null);
      else setView("discover");
    }
  }, [proOn, view, selected, firstCoin]);
  function pickMode(mode: DeskMode) {
    if (mode === pro.mode) return;
    savePro({ mode });
    if (mode === "pro") {
      setTrader(null);
      setView("discover");
    } else if (fastDca.run?.status === "running") {
      // Lite has nowhere to watch or stop a run.
      fastDca.pause();
      toast("Your DCA run is paused", { description: "Go back to Pro Mode to carry on." });
    }
  }
  // Private sending is a Pro setting, so Lite swaps go out exactly as before.
  useEffect(() => setJitoTip(proOn && pro.jito ? pro.jitoTip : 0), [proOn, pro.jito, pro.jitoTip]);
  useBackClose(Boolean(trader), () => setTrader(null));
  useBackClose(quickBuyOpen, () => setQuickBuyOpen(false));
  // Coins made on MemeTrack: polled while the Created list or Create page is up, held and open ones always.
  const made = usePaperCoins(
    (view === "discover" && filter === "made") || view === "create",
    [...book.lots.map((lot) => lot.tokenId), selected?.id ?? ""],
  );
  const madeAll = made.all;
  const bookRef = useRef(book);
  const tokensRef = useRef(tokens);
  bookRef.current = book;
  tokensRef.current = madeAll.length ? [...tokens, ...madeAll] : tokens;
  const revealRef = useRef<(note: DeskNote) => void>(() => {});
  revealRef.current = (note) => {
    setInboxOpen(true);
    setActiveNote(note.id);
    setNotes((current) => current.map((item) => (item.id === note.id ? { ...item, read: true } : item)));
    if (!note.tokenId) return;
    const match = tokensRef.current.find((item) => item.id === note.tokenId);
    if (match) setSelected(match);
  };
  const pushRef = useRef<(title: string, body: string, tokenId?: string) => void>(() => {});
  pushRef.current = (title, body, tokenId) => {
    const item: DeskNote = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title, body, at: Date.now(), tokenId, read: false };
    setNotes((current) => {
      const next = [item, ...current].slice(0, 40);
      sessionStorage.setItem("mt-notes", JSON.stringify(next));
      localStorage.setItem("mt-notes", JSON.stringify(next));
      return next;
    });
    if (dnd) return;
    toast.custom(
      (id) => (
        <div className="shadow-pop flex w-[min(100vw-2rem,22rem)] items-start gap-2 rounded-2xl border border-line bg-panel px-3.5 py-3">
          <button
            type="button"
            onClick={() => {
              toast.dismiss(id);
              revealRef.current(item);
            }}
            className="min-w-0 flex-1 text-left"
          >
            <span className="block text-sm font-semibold">{title}</span>
            <span className="mt-1 block text-xs text-muted">{body}</span>
          </button>
          <button type="button" aria-label="Dismiss notification" onClick={() => toast.dismiss(id)} className="tap grid size-7 shrink-0 place-items-center rounded-full text-base leading-none text-faint hover:bg-raise hover:text-fg">
            ×
          </button>
        </div>
      ),
      { duration: 10000 },
    );
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        const popup = new Notification(title, { body, tag: item.id });
        popup.onclick = () => {
          window.focus();
          revealRef.current(item);
          popup.close();
        };
      } catch {
        /* the in-app card still opens */
      }
    }
  };
  function pushNote(title: string, body: string, tokenId?: string) {
    pushRef.current(title, body, tokenId);
  }

  async function refreshWallet(address = walletAddr) {
    if (!address) {
      setSolBal(0);
      setHolding(0);
      setSolOk(true);
      return;
    }
    try {
      setSolBal(await solBalance(address));
      setSolOk(true);
    } catch {
      setSolOk(false);
    }
    if (selected?.chain === "solana") {
      try {
        const held = await tokenHolding(address, selected.address);
        setHolding(held.ui);
      } catch {
        setHolding(0);
      }
    } else {
      setHolding(0);
    }
  }

  useEffect(() => {
    let stop = false;
    const pull = () => {
      void solPriceUsd().then((px) => {
        if (!stop && px > 0) setSolPx(px);
      });
    };
    pull();
    const timer = window.setInterval(pull, 30_000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    void refreshWallet();
    // Re-read only when the active wallet changes, not whenever refreshWallet gets a new identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddr, selected?.address]);

  useEffect(() => {
    setSeedSol(null);
  }, [selected?.id]);

  useEffect(() => {
    let cancel = false;
    setWatch(readList("mt-watch"));
    setFollowed(readList("mt-follow"));
    setViews(readViews());
    setAlerts(localStorage.getItem("mt-alerts") === "1");
    const savedVenue = localStorage.getItem("mt-venue") ?? "";
    if (isVenueId(savedVenue)) setVenue(savedVenue);
    const paperFlag = localStorage.getItem("mt-paper-on");
    setPaperOn(paperFlag == null ? true : paperFlag === "1");
    setBook(readBook(localStorage.getItem("mt-paper")));
    const nextTheme = readTheme();
    setTheme(nextTheme);
    applyTheme(nextTheme);
    setDnd(localStorage.getItem("mt-dnd") === "1");
    const slipSafe = readSlippage(localStorage.getItem("mt-slippage"));
    setSlippage(slipSafe);
    setSlippageBps(slipSafe);
    setQuickUsd(readQuick());
    setQuick(localStorage.getItem("mt-quick") === "1");
    const tipSafe = readPriority(localStorage.getItem("mt-priority"));
    setPriority(tipSafe);
    setPrioritySetting(tipSafe);
    setMcMin(localStorage.getItem("mt-mc-min") || "");
    setMcMax(localStorage.getItem("mt-mc-max") || "");
    setWalletStops(readWalletStops());
    setWalletAddr(localStorage.getItem("mt-active-wallet") || null);
    setStored(true);
    try {
      const savedNotes = JSON.parse(localStorage.getItem("mt-notes") || sessionStorage.getItem("mt-notes") || "[]") as DeskNote[];
      if (Array.isArray(savedNotes)) setNotes(savedNotes.slice(0, 40));
    } catch {
      /* keep empty inbox */
    }
    // First run: the welcome sheet (and $10,000 starter balance) comes first; the Instagram note waits for a later visit.
    const savedOnboard = readOnboarding(localStorage.getItem(ONBOARDING_KEY));
    const paperFills = readBook(localStorage.getItem("mt-paper")).fills.length;
    const guideParam = new URLSearchParams(window.location.search).get("guide") === "1";
    if (guideParam) {
      const params = new URLSearchParams(window.location.search);
      params.delete("guide");
      const rest = params.toString();
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
    }
    if (shouldWelcome(savedOnboard, paperFills)) {
      setWelcomeOpen(true);
    } else {
      let next = savedOnboard;
      if (!next) {
        // An existing trader on this device: never show the welcome, keep the guides one tap away.
        next = { ...freshState(Date.now()), status: "done" };
        localStorage.setItem(ONBOARDING_KEY, JSON.stringify(next));
      }
      if (guideParam && next.status !== "guide") {
        next = { ...freshState(Date.now()), read: next.read, done: localStorage.getItem("mt-paper-on") === "0" ? [] : ["claim"] };
        localStorage.setItem(ONBOARDING_KEY, JSON.stringify(next));
      }
      setOnboard(next);
      if (localStorage.getItem("mt-ig-support") !== "1" && sessionStorage.getItem("mt-ig-seen") !== "1") setIgOpen(true);
    }
    void reconnectTrusted().then((address) => {
      if (cancel || !address) return;
      setLinked(address);
    });
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    void loadMe()
      .then(setMe)
      .catch(() => setMe(null))
      .finally(() => setMeReady(true));
  }, [loadMe]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-watch", JSON.stringify(watch));
  }, [watch, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-follow", JSON.stringify(followed));
  }, [followed, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-theme", JSON.stringify(theme));
    applyTheme(theme);
  }, [theme, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-views", JSON.stringify(views));
  }, [views, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-alerts", alerts ? "1" : "0");
  }, [alerts, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-venue", venue);
  }, [venue, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-paper-on", paperOn ? "1" : "0");
    localStorage.setItem("mt-paper", JSON.stringify(book));
  }, [paperOn, book, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-dnd", dnd ? "1" : "0");
  }, [dnd, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-slippage", slippage === 0 ? "auto" : String(slippage));
    setSlippageBps(slippage);
  }, [slippage, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-priority", writePriority(priority));
    setPrioritySetting(priority);
  }, [priority, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-quick-usd", JSON.stringify(quickUsd));
  }, [quickUsd, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-quick", quick ? "1" : "0");
  }, [quick, stored]);

  // A browser wallet approved earlier joins the list once, unless it was deleted on purpose.
  useEffect(() => {
    if (!linked || !saved.ready || saved.sync === "loading") return;
    if (wallets.some((row) => row.address === linked) || saved.isForgotten(linked)) return;
    void saved.addWallet(linked, "", "connect", "Connected");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked, saved.ready, saved.sync]);

  // Keep the active wallet one that is still saved.
  useEffect(() => {
    if (!stored || !saved.ready || saved.sync === "loading") return;
    if (walletAddr && wallets.some((row) => row.address === walletAddr)) return;
    setWalletAddr(wallets[0]?.address ?? null);
  }, [stored, saved.ready, saved.sync, wallets, walletAddr]);

  useEffect(() => {
    if (!stored) return;
    if (walletAddr) localStorage.setItem("mt-active-wallet", walletAddr);
    else localStorage.removeItem("mt-active-wallet");
  }, [walletAddr, stored]);

  const loadWallet = useServerFn(loadWalletActivity);

  // Followed wallets live on the account when signed in, so alerts can run on
  // the server and the list follows you across devices. Merge both ways once.
  const followsSynced = useRef<string | null>(null);
  useEffect(() => {
    if (!stored || !me?.userId || followsSynced.current === me.userId) return;
    followsSynced.current = me.userId;
    void (async () => {
      try {
        let remote = await listFollowedWallets();
        const localOnly = bookRef.current.wallets.filter((wallet) => !remote.some((row) => row.address === wallet.address));
        for (const wallet of localOnly.slice(0, Math.max(0, MAX_FOLLOWS - remote.length))) {
          const res = await followWallet({ data: { address: wallet.address, label: cleanLabel(wallet.label === "Wallet" ? "" : wallet.label) } });
          remote = res.follows;
        }
        setWalletRules(Object.fromEntries(remote.map((row) => [row.address, row])));
        setBook((current) => {
          const missing = remote.filter((row) => !current.wallets.some((wallet) => wallet.address === row.address));
          if (!missing.length) return current;
          return {
            ...current,
            wallets: [...current.wallets, ...missing.map((row) => ({ address: row.address, label: row.label, copy: false, filter: emptyFilter() }))].slice(0, MAX_FOLLOWS),
          };
        });
      } catch {
        followsSynced.current = null;
      }
    })();
  }, [stored, me?.userId]);

  // /app?wallet=<address> opens the wallet tracker on that wallet.
  useEffect(() => {
    if (!stored || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const wallet = params.get("wallet")?.trim();
    if (!wallet) return;
    params.delete("wallet");
    const rest = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
    if (!isWalletAddress(wallet)) return;
    setWalletOpen(wallet);
    setView("wallets");
  }, [stored]);

  // /app?trader=<board id> or ?trader=pumpfun:<handle> opens that trader's profile.
  useEffect(() => {
    if (!stored || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const id = params.get("trader")?.trim();
    if (!id) return;
    params.delete("trader");
    const rest = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
    // Handles and wallets are case-sensitive; board ids are not.
    if (parseRef(id)) setTrader(id);
    else if (isPublicId(id.toLowerCase())) setTrader(id.toLowerCase());
  }, [stored]);

  /** A coin picked on a trader profile: open it from the desk list, or look it up. */
  function openProfileCoin(coin: Pick<ProfileCoin, "chain" | "address" | "symbol">) {
    const id = `${coin.chain}:${coin.address}`;
    const known = tokensRef.current.find((item) => item.id === id);
    if (known) {
      setTrader(null);
      setSelected(known);
      return;
    }
    const wait = toast.loading(`Opening ${coin.symbol}…`);
    searchTokens(coin.address)
      .then((found) => {
        const match = found.find((item) => item.id === id) ?? found.find((item) => item.address === coin.address);
        if (!match) {
          toast(`${coin.symbol} has no live market right now`, { id: wait });
          return;
        }
        toast.dismiss(wait);
        setTrader(null);
        setSelected(match);
      })
      .catch(() => toast("Couldn't open that coin. Try again.", { id: wait }));
  }

  function followTracked(address: string, label: string) {
    if (!isWalletAddress(address)) {
      toast("That doesn't look like a Solana wallet");
      return;
    }
    if (bookRef.current.wallets.length >= MAX_FOLLOWS) {
      toast(`You can follow up to ${MAX_FOLLOWS} wallets`);
      return;
    }
    setBook((current) =>
      current.wallets.some((wallet) => wallet.address === address)
        ? current
        : { ...current, wallets: [...current.wallets, { address, label: cleanLabel(label), copy: false, filter: emptyFilter() }] },
    );
    if (me) {
      followWallet({ data: { address, label: cleanLabel(label) } })
        .then((res) => {
          setWalletRules(Object.fromEntries(res.follows.map((row) => [row.address, row])));
          if (!res.ok) toast(res.reason);
        })
        .catch(() => toast("Followed on this device. Couldn't save it to your account."));
    }
    toast(me ? "Following this wallet" : "Following on this device");
  }

  function unfollowTracked(address: string) {
    setBook((current) => ({ ...current, wallets: current.wallets.filter((wallet) => wallet.address !== address) }));
    setWalletRules((current) => {
      const next = { ...current };
      delete next[address];
      return next;
    });
    if (me) void unfollowWallet({ data: { address } }).catch(() => toast("Couldn't remove it from your account. Try again."));
  }

  function setTrackedRule(address: string, patch: Partial<Omit<FollowedWallet, "address">>) {
    if (patch.label !== undefined) {
      const label = cleanLabel(patch.label);
      setBook((current) => ({ ...current, wallets: current.wallets.map((wallet) => (wallet.address === address ? { ...wallet, label } : wallet)) }));
    }
    setWalletRules((current) => ({
      ...current,
      [address]: { ...(current[address] ?? { address, label: "", alertBuys: true, minUsd: 0 }), ...patch },
    }));
    if (me) {
      followWallet({ data: { address, ...patch } })
        .then((res) => setWalletRules(Object.fromEntries(res.follows.map((row) => [row.address, row]))))
        .catch(() => toast("Couldn't save that. Try again."));
    }
  }

  function openWalletCoin(coin: WalletCoin) {
    const token = tokenFromPrint({
      id: coin.mint,
      time: Date.now(),
      side: "buy",
      symbol: coin.symbol,
      name: coin.name,
      address: coin.mint,
      chain: "solana",
      pair: coin.pair,
      price: coin.price,
      usd: 0,
      liquidity: coin.liquidity,
      marketCap: coin.marketCap,
    });
    setSelected(token.image || !coin.image ? token : { ...token, image: coin.image });
  }

  const chainActions: ChainActions = {
    onCoin: (coin: ChainToken) => {
      const token = tokenFromPrint({
        id: coin.address,
        time: Date.now(),
        side: "buy",
        symbol: coin.symbol,
        name: coin.name,
        address: coin.address,
        chain: "solana",
        pair: coin.pair,
        price: coin.price,
        usd: 0,
        liquidity: coin.liquidity,
        marketCap: coin.marketCap,
      });
      setSelected(token.image || !coin.image ? token : { ...token, image: coin.image });
    },
    onWallet: (address: string) => {
      setWalletOpen(address);
      setView("wallets");
    },
  };
  alertsRef.current = alerts;

  useEffect(() => {
    if (!stored || book.wallets.length === 0) return;
    let stop = false;
    const watched = book.wallets;
    const pull = () => {
      Promise.all(
        watched.map((wallet) =>
          loadWallet({ data: { address: wallet.address } })
            .then((result) => ({ address: wallet.address, events: result.events, copy: wallet.copy, label: wallet.label }))
            .catch(() => ({ address: wallet.address, events: [] as WalletEvent[], copy: false, label: wallet.label })),
        ),
      ).then((groups) => {
        if (stop) return;
        setWalletEvents((current) => {
          const next = { ...current };
          for (const group of groups) next[group.address] = group.events;
          return next;
        });
        const notes: string[] = [];
        let next = bookRef.current;
        const freshIds: string[] = [];
        for (const group of groups) {
          const firstSight = !seededWallets.current.has(group.address);
          if (firstSight) seededWallets.current.add(group.address);
          for (const event of group.events) {
            if (next.alerted.includes(event.id) || freshIds.includes(event.id)) continue;
            freshIds.push(event.id);
            if (!firstSight && alertsRef.current && event.side === "buy") {
              notes.push(`${group.label || "Wallet"} bought ${event.symbol}`);
            }
          }
        }
        if (freshIds.length) next = { ...next, alerted: [...freshIds, ...next.alerted].slice(0, 400) };
        // Signed in, copies run on the server (copy trading); this device-only copy is the signed-out fallback.
        if (paperOn && !signedInRef.current) {
          const buys = groups.flatMap((group) =>
            group.copy
              ? group.events
                  .filter((event) => event.side === "buy")
                  .map((event) => ({
                    id: event.id,
                    symbol: event.symbol,
                    name: event.name,
                    address: event.address,
                    chain: event.chain,
                    price: event.price,
                    liquidity: event.liquidity,
                    marketCap: event.marketCap,
                    wallet: group.address,
                    size: watched.find((wallet) => wallet.address === group.address)?.filter.size,
                  }))
              : [],
          );
          if (buys.length) {
            next = applyCopies(next, buys, (buy) => {
              const wallet = next.wallets.find((item) => item.address === buy.wallet);
              return wallet ? copyPasses(wallet.filter, buy) : false;
            });
          }
        }
        if (next !== bookRef.current) {
          bookRef.current = next;
          setBook(next);
        }
        if (alertsRef.current) notes.slice(0, 3).forEach((note) => pushNote(note, "Wallet tracker"));
      });
    };
    pull();
    const id = window.setInterval(pull, 25000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [stored, paperOn, book.wallets, loadWallet]);

  useEffect(() => {
    let stop = false;
    // Paint this device's last list at once (up to 30 min old); the live list replaces it.
    const seed = cachedTrending();
    if (seed) {
      setTokens(seed);
      setLoading(false);
    }
    const pull = () => {
      // Skip refreshes while the tab is in the background; the next visible tick catches up.
      if (document.hidden && tokensLoaded.current) return;
      loadTrendingFast()
        .then((rows) => {
          if (stop) return;
          // Never swap a good list for an empty one; keep what's on screen and say so.
          if (rows.length) {
            tokensLoaded.current = true;
            setTokens(rows);
            setError("");
          } else if (!tokensLoaded.current && !seed) {
            setTokens([]);
            setError("No trending coins came back.");
          }
        })
        .catch(() => {
          if (!stop && !tokensLoaded.current && !seed) setError("Couldn't reach the market feed.");
        })
        .finally(() => {
          if (!stop) setLoading(false);
        });
    };
    pull();
    loadMajors()
      .then((rows) => {
        if (!stop) setMajors(rows);
      })
      .catch(() => undefined);
    const pullPerps = () =>
      loadPerps()
        .then((rows) => {
          if (stop) return;
          if (rows.length) setPerps(rows);
          setPerpsFailed(!rows.length);
        })
        .catch(() => {
          if (!stop) setPerpsFailed(true);
        });
    void pullPerps();
    // Perps used to load once and then stand still; a failed first read left "Loading" up for good.
    const perpsTimer = window.setInterval(() => {
      if (!document.hidden) void pullPerps();
    }, 60_000);
    const id = window.setInterval(pull, 45000);
    const onVisible = () => {
      if (!document.hidden) pull();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      window.clearInterval(id);
      window.clearInterval(perpsTimer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    try {
      setRecentCoins(parseRecent(localStorage.getItem("mt-recent-coins")));
    } catch {
      /* storage unavailable */
    }
  }, []);

  const selectedId = selected?.id;
  useEffect(() => {
    if (!selectedId) return;
    setRecentCoins((list) => {
      const next = pushRecent(list, selectedId);
      try {
        localStorage.setItem("mt-recent-coins", JSON.stringify(next));
      } catch {
        /* storage full or blocked: the list still works for this visit */
      }
      return next;
    });
  }, [selectedId]);

  const tabs = useMemo<ViewTab[]>(
    () => [...shownTabs(prefs, me != null, view), ...(me?.role === "admin" ? [{ id: "admin" as const, label: "Admin", blurb: "Admin desk" }] : [])],
    [prefs, me, view],
  );
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Ctrl/Cmd + K opens the command palette from anywhere, even while typing.
      if (event.code === "KeyK" && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      // Single-key shortcuts never fire while typing, with a modifier held, or inside an open dialog.
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = !!target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      const inDialog = !!target?.closest('[role="dialog"]');
      const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
      if (event.key === "Escape") {
        setSearchOpen(false);
        if (!proRef.current) setSelected(null);
        setTrader(null);
        setInboxOpen(false);
        return;
      }
      // Settings > Display can turn the single-key shortcuts off (speech input, bumped keys).
      if (!readA11y().shortcuts) return;
      if (/^[1-9]$/.test(event.key) && !typing && !inDialog && plain) {
        const tab = tabsRef.current[Number(event.key) - 1];
        if (tab) setView(tab.id);
      }
      if (event.key === "/" && !typing && !inDialog && plain) {
        event.preventDefault();
        focusSearch();
      }
      if (event.key === "?" && !typing && !inDialog && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        setGuidesOpen(true);
      }
      if ((event.key === "p" || event.key === "P") && !typing && !inDialog && plain) {
        setView((current) => (current === "paper" ? "discover" : "paper"));
      }
      // B = quick buy. The coin screen's ticket uses B for its Buy side, and cards that cover the desk
      // (trader card, inbox, layout) would hide the sheet's context, so B stays quiet while any is open.
      if ((event.key === "b" || event.key === "B") && !typing && !inDialog && plain && !overlayRef.current && !modalOpen()) {
        event.preventDefault();
        setQuickBuyOpen(true);
      }
      if ((event.key === "l" || event.key === "L") && !typing && !inDialog && plain && window.matchMedia("(min-width: 1024px)").matches) {
        setView("discover");
        setLayoutOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    // A slow answer to an earlier query must never replace the results of the current one.
    let stop = false;
    setSearching(true);
    const id = window.setTimeout(() => {
      // The market search and MemeTrack's own paper coins, side by side; either can fail alone.
      Promise.all([searchTokens(q).catch(() => []), listPaperCoins({ data: { q } }).then((rows) => rows.map(paperToken), () => [])])
        .then(([found, ours]) => !stop && setHits([...ours.slice(0, 3), ...found]))
        .finally(() => !stop && setSearching(false));
    }, 280);
    return () => {
      stop = true;
      window.clearTimeout(id);
    };
  }, [query]);

  useEffect(() => {
    const key = selected ? safetyKey(selected) : null;
    // Never show the last coin's safety report on this one while its own loads.
    setRug(null);
    setRugLoading(false);
    if (!key) return;
    let stop = false;
    setRugLoading(true);
    requestRug(key)
      .then((report) => {
        if (!stop) setRug(report);
      })
      .finally(() => {
        if (!stop) setRugLoading(false);
      });
    return () => {
      stop = true;
    };
    // Live price ticks replace `selected` every few seconds; only a new coin needs a new rug check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  // Solana and the EVM desk chains are always in the menu; any other chain shows only if a coin carries it.
  const chains = useMemo(() => {
    const set = new Set<string>(DESK_CHAINS);
    for (const token of tokens) set.add(token.chain);
    return ["all", ...set];
  }, [tokens]);

  // Picking an EVM chain adds that chain's trending pools to what the main list already has.
  const chainExtra = useChainCoins(chain);
  const deskTokens = useMemo(() => {
    if (!chainExtra.length) return tokens;
    const have = new Set(tokens.map((token) => token.id));
    return [...tokens, ...chainExtra.filter((token) => !have.has(token.id))];
  }, [tokens, chainExtra]);
  // Every starred coin, trending or not (looked up by id when it isn't in the list).
  const watchedTokens = useWatchedTokens(watch, deskTokens);
  // Coins you hold on paper or set an alert on keep a live price after they leave the trending list,
  // so stops, alerts and the book's value keep working.
  const needed = useMemo(() => {
    const ids = new Set<string>();
    for (const lot of book.lots) if (lot.qty > 0) ids.add(lot.tokenId);
    for (const alert of [...book.alerts, ...book.liqAlerts]) if (!alert.fired) ids.add(alert.tokenId);
    // Coins made on MemeTrack are priced by their own poll (`made`).
    return [...ids].filter((id) => !id.startsWith("paper:"));
  }, [book.lots, book.alerts, book.liqAlerts]);
  const neededTokens = useTokensById(needed, deskTokens, null);
  const priced = useMemo(() => {
    const have = new Set(deskTokens.map((token) => token.id));
    return [...deskTokens, ...[...madeAll, ...neededTokens.list].filter((token) => !have.has(token.id))];
  }, [deskTokens, madeAll, neededTokens.list]);
  // Coins the command palette can find: the desk list plus starred coins that are not trending.
  const paletteCoins = useMemo(() => {
    const have = new Set(deskTokens.map((token) => token.id));
    return [...deskTokens, ...watchedTokens.list.filter((token) => !have.has(token.id))];
  }, [deskTokens, watchedTokens.list]);

  // Coins the Compare tab offers before you type: opened lately, starred, then trending.
  const compareIdeas = useMemo(() => {
    if (view !== "compare") return [];
    const byId = new Map(paletteCoins.map((token) => [token.id, token]));
    const first = [...recentCoins.slice(0, 4), ...watch.slice(0, 4)].flatMap((id) => byId.get(id) ?? []);
    return [...new Set([...first, ...deskTokens.slice(0, 20)])];
  }, [view, paletteCoins, recentCoins, watch, deskTokens]);

  const visible = useMemo(() => {
    let rows = deskTokens.filter((token) => chain === "all" || token.chain === chain);
    if (filter === "made") rows = made.list;
    if (filter === "watch") rows = watchedTokens.list.filter((token) => chain === "all" || token.chain === chain);
    if (filter === "bonding") rows = rows.filter((token) => token.dex === "pumpfun");
    if (filter === "graduated") rows = rows.filter((token) => token.dex !== "pumpfun" && token.marketCap > 15000);
    if (filter === "new") {
      const cutoff = Date.now() - 72 * 60 * 60 * 1000;
      const young = rows.filter((token) => (token.created ?? 0) >= cutoff);
      rows = [...(young.length >= 4 ? young : rows)].sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
    } else if (filter === "held") rows = [...rows].sort((a, b) => b.liquidity - a.liquidity);
    else if (filter === "trending") rows = [...rows].sort((a, b) => b.volume - a.volume);
    else if (filter !== "watch") rows = [...rows].sort((a, b) => b.marketCap - a.marketCap);
    rows = sortCoins(rows, sort, sortUp, windowKey);
    const lo = parseMc(mcMin);
    const hi = parseMc(mcMax);
    if (lo > 0) rows = rows.filter((token) => token.marketCap >= lo);
    if (hi > 0) rows = rows.filter((token) => token.marketCap <= hi);
    return rows;
  }, [deskTokens, chain, filter, sort, sortUp, windowKey, mcMin, mcMax, watchedTokens.list, made.list]);

  const movers = useMemo(
    () => [...tokens].sort((a, b) => Math.abs(b.change.h24) - Math.abs(a.change.h24)).slice(0, 6),
    [tokens],
  );

  const paperStats = useMemo(
    // Coins that drop off the trending list still have value: mark them at their last fill price
    // (same as the equity curve) instead of $0.
    () =>
      summarize(book, (tokenId) => {
        const live = priced.find((token) => token.id === tokenId)?.price ?? 0;
        if (live > 0) return live;
        return book.fills.find((fill) => fill.tokenId === tokenId)?.price ?? 0;
      }),
    [book, priced],
  );

  // Header chip: paper equity and its move over the last 24 h (from the saved equity curve).
  const glanceNow = useMemo(
    () =>
      portfolioGlance({
        equity: paperStats.equity,
        startCash: START_CASH,
        curve: book.equity,
        openLots: book.lots.length,
        fills: book.fills.length,
      }),
    [paperStats.equity, book.equity, book.lots.length, book.fills.length],
  );
  const glanceLabel = paperOn
    ? `Book ${money(glanceNow.equity)}${glanceNow.dayPct != null ? ` ${pctLabel(glanceNow.dayPct)} in ${glanceNow.span}` : ""}, ${glanceNow.open} open ${
        glanceNow.open === 1 ? "position" : "positions"
      }`
    : undefined;

  const traderHits = searchBoard(leaders.board?.rows ?? [], query);

  useEffect(() => {
    if (!stored || loading || tokens.length === 0) return;
    const prev = readSnap();
    if (!booted.current) {
      booted.current = true;
      movers.forEach((token) => hotSeen.current.add(token.id));
      const lines = tokens
        .filter((token) => watch.includes(token.id) && prev[token.id] > 0)
        .map((token) => {
          const delta = ((token.price - prev[token.id]) / prev[token.id]) * 100;
          return Math.abs(delta) >= 10 ? `${token.symbol} ${delta >= 0 ? "+" : ""}${delta.toFixed(0)}%` : "";
        })
        .filter(Boolean);
      if (lines.length) setRecap(lines.slice(0, 4));
      localStorage.setItem("mt-snap", JSON.stringify(Object.fromEntries(tokens.map((token) => [token.id, token.price]))));
      return;
    }
    if (!alerts) return;
    const nextHot = new Set(movers.map((token) => token.id));
    for (const token of movers) {
      if (!hotSeen.current.has(token.id) && Math.abs(token.change.h1) >= 25) {
        pushNote(`${token.symbol} hit Hot`, `${pct(token.change.h1)} in the last hour`, token.id);
      }
    }
    hotSeen.current = nextHot;
    for (const token of tokens) {
      if (!watch.includes(token.id) || !(prev[token.id] > 0)) continue;
      const delta = ((token.price - prev[token.id]) / prev[token.id]) * 100;
      if (Math.abs(delta) >= 15) pushNote(`${token.symbol} ${delta >= 0 ? "up" : "down"} ${Math.abs(delta).toFixed(0)}%`, "Starred coin moved", token.id);
    }
    localStorage.setItem("mt-snap", JSON.stringify(Object.fromEntries(tokens.map((token) => [token.id, token.price]))));
  }, [tokens, stored, loading, alerts, watch, movers]);

  useEffect(() => {
    // Only a price read this visit can trigger a stop, never the cached list painted at start-up.
    if (!stored || !paperOn || !tokensLoaded.current) return;
    let next = bookRef.current;
    const notes: string[] = [];
    for (const lot of [...next.lots]) {
      if (!lot.tpPct && !lot.slPct) continue;
      const px = priced.find((token) => token.id === lot.tokenId)?.price ?? 0;
      if (!(px > 0) || !(lot.qty > 0) || !(lot.cost > 0)) continue;
      const change = ((px - lot.cost / lot.qty) / (lot.cost / lot.qty)) * 100;
      if (lot.tpPct && change >= lot.tpPct) {
        const sold = paperSell(next, lot.tokenId, 1, px, "tp");
        if (!sold.error) {
          next = sold.book;
          notes.push(`${lot.symbol} take-profit filled`);
        }
      } else if (lot.slPct && change <= -lot.slPct) {
        const sold = paperSell(next, lot.tokenId, 1, px, "sl");
        if (!sold.error) {
          next = sold.book;
          notes.push(`${lot.symbol} stop-loss filled`);
        }
      }
    }
    if (next !== bookRef.current) {
      bookRef.current = next;
      setBook(next);
      notes.forEach((note) => pushNote(note, "Paper order filled"));
    }
  }, [priced, paperOn, stored]);

  useEffect(() => {
    if (!stored || !tokensLoaded.current || neededTokens.loading) return;
    const equity = summarize(bookRef.current, (tokenId) => {
      const live = priced.find((token) => token.id === tokenId)?.price ?? 0;
      if (live > 0) return live;
      return bookRef.current.fills.find((fill) => fill.tokenId === tokenId)?.price ?? 0;
    }).equity;
    const last = bookRef.current.equity[bookRef.current.equity.length - 1];
    if (last && Date.now() - last.t < 45_000) return;
    setBook((current) => {
      const point = current.equity[current.equity.length - 1];
      if (point && Date.now() - point.t < 45_000) return current;
      return { ...current, equity: [...current.equity, { t: Date.now(), v: equity }].slice(-160) };
    });
  }, [priced, stored, neededTokens.loading]);

  useEffect(() => {
    if (!stored || !alerts || !tokensLoaded.current) return;
    const pending = bookRef.current.alerts.filter((alert) => !alert.fired);
    if (!pending.length) return;
    const hit: string[] = [];
    for (const alert of pending) {
      const token = priced.find((item) => item.id === alert.tokenId);
      if (!token) continue;
      const crossed = alert.above ? token.price >= alert.target : token.price <= alert.target;
      if (!crossed) continue;
      pushNote(`${token.symbol} hit ${price(alert.target)}`, `Now ${price(token.price)}`, token.id);
      hit.push(alert.id);
    }
    if (!hit.length) return;
    setBook((current) => ({
      ...current,
      alerts: current.alerts.map((alert) => (hit.includes(alert.id) ? { ...alert, fired: true } : alert)),
    }));
  }, [priced, alerts, stored]);

  useEffect(() => {
    if (!stored || !tokensLoaded.current) return;
    const pending = bookRef.current.liqAlerts.filter((alert) => !alert.fired);
    if (!pending.length) return;
    const hit: string[] = [];
    for (const alert of pending) {
      const token = priced.find((item) => item.id === alert.tokenId);
      if (!token || !(token.liquidity > 0) || token.liquidity >= alert.floor) continue;
      pushNote(`${token.symbol} liquidity under ${money(alert.floor)}`, `Pool is ${money(token.liquidity)}`, token.id);
      hit.push(alert.id);
    }
    if (!hit.length) return;
    persistBook({
      ...bookRef.current,
      liqAlerts: bookRef.current.liqAlerts.map((alert) => (hit.includes(alert.id) ? { ...alert, fired: true } : alert)),
    });
  }, [priced, stored]);

  useEffect(() => {
    if (!walletAddr || !selected || selected.chain !== "solana") return;
    void refreshTriggerOrders(walletAddr);
    const timer = window.setInterval(() => void refreshTriggerOrders(walletAddr), 30_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddr, selected?.id]);

  // Signed in: this device's old desk-watched stops move to the account, where they're watched around the clock.
  const movedStops = useRef(false);
  useEffect(() => {
    if (!me || !walletOrders.ready || movedStops.current) return;
    const armed = walletStops.filter((row) => row.state === "armed");
    if (!armed.length) return;
    movedStops.current = true;
    const orders: Partial<NewWalletOrder>[] = armed.map((row) => ({
      wallet: row.wallet,
      mint: row.mint,
      symbol: row.symbol,
      side: "sell",
      kind: row.above ? "limit" : "stop",
      metric: "price",
      target: row.triggerPrice,
      seenPrice: tokensRef.current.find((item) => item.id === row.tokenId)?.price ?? 0,
      seenMcap: 0,
      trailPct: null,
      sol: 0,
      fraction: row.fraction,
      stop: null,
      expiresDays: 30,
      source: "device",
    }));
    void walletOrders.place(orders).then((result) => {
      if (!result.ok) return;
      // Only drop the stops the account took (one already past its level is refused and stays here).
      const taken = armed.filter((row) =>
        result.orders.some((order) => order.source === "device" && order.status === "armed" && order.mint === row.mint && order.wallet === row.wallet && Math.abs(order.triggerPrice - row.triggerPrice) <= row.triggerPrice * 1e-9),
      );
      if (!taken.length) return;
      const ids = new Set(taken.map((row) => row.id));
      saveStops(walletStops.filter((row) => !ids.has(row.id)));
      toast(`${taken.length === 1 ? "Your wallet stop" : `${taken.length} wallet stops`} now run on your account`, { description: "Watched around the clock. You'll get an alert to approve the sell." });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, walletOrders.ready, walletStops.length]);

  // A stop loss that hits while this desk is open and on screen asks the wallet straight away (once per hit).
  const autoAsked = useRef(new Set<string>());
  useEffect(() => {
    if (!walletAddr || orderBusy || document.visibilityState !== "visible") return;
    const next = walletOrders.awaiting.find(
      (order) => order.side === "sell" && order.kind === "stop" && order.wallet === walletAddr && !autoAsked.current.has(`${order.id}:${order.hitAt}`),
    );
    if (!next) return;
    autoAsked.current.add(`${next.id}:${next.hitAt}`);
    void approveWalletOrder(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletOrders.awaiting, walletAddr, orderBusy]);

  const stopsRef = useRef(walletStops);
  stopsRef.current = walletStops;
  const stopFiring = useRef(false);
  const armedKey = walletStops
    .filter((stop) => stop.state === "armed")
    .map((stop) => stop.id)
    .join(",");
  useEffect(() => {
    if (!stored || !armedKey) return;
    let stop = false;
    const check = async () => {
      if (stopFiring.current) return;
      const armed = stopsRef.current.filter((row) => row.state === "armed");
      if (!armed.length) return;
      const prices = await mintPrices(armed.map((row) => row.mint));
      if (stop) return;
      const hit = armed.filter((row) => {
        const px = prices.get(row.mint) ?? 0;
        return px > 0 && (row.above ? px >= row.triggerPrice : px <= row.triggerPrice);
      });
      if (!hit.length) return;
      const ids = new Set(hit.map((row) => row.id));
      const next = stopsRef.current.map((row) => (ids.has(row.id) ? { ...row, state: "fired" as const, firedAt: Date.now() } : row));
      stopsRef.current = next;
      saveStops(next);
      stopFiring.current = true;
      try {
        for (const row of hit) {
          const px = prices.get(row.mint) ?? 0;
          const what = row.above ? "Take profit" : "Stop loss";
          pushNote(`${what} hit: ${row.symbol}`, `Now ${price(px)}. ${row.wallet === walletAddr ? "Approve the sell in your wallet." : "Switch to that wallet to sell."}`, row.tokenId);
          if (row.wallet !== walletAddr) continue;
          const held = await tokenHolding(row.wallet, row.mint).catch(() => null);
          if (!held || held.raw === "0") continue;
          const bps = BigInt(Math.round(row.fraction * 10_000));
          const raw = ((BigInt(held.raw) * bps) / 10_000n).toString();
          toast(`${what} hit on ${row.symbol}`, { description: "Approve the sell in your wallet." });
          const result = await jupiterSell(row.mint, raw, row.wallet);
          if (result.ok) sentToast(`${what} sold ${row.symbol}`, result.signature);
          else toast(`${what} sell for ${row.symbol} didn't go through: ${result.reason}`);
        }
        void refreshWallet();
      } finally {
        stopFiring.current = false;
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 10_000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored, armedKey, walletAddr]);

  function toggleWatch(token: Token) {
    setWatch((current) =>
      current.includes(token.id) ? current.filter((id) => id !== token.id) : [...current, token.id],
    );
  }

  function copyCa(address: string) {
    navigator.clipboard?.writeText(address).then(
      () => toast(`Copied ${shortAddr(address)}`),
      () => toast("Couldn't copy that address"),
    );
  }

  async function toggleAlerts() {
    if (!alerts) {
      if (typeof Notification !== "undefined" && Notification.permission === "default") {
        await Notification.requestPermission();
      }
      setAlerts(true);
      toast("Alerts on for starred coins and new Hot names");
      return;
    }
    setAlerts(false);
  }

  function saveView() {
    const name = viewName.trim() || `${filter} · ${chain}`;
    setViews((current) => [{ name, filter, chain, sort, windowKey, up: sortUp, mcMin, mcMax }, ...current.filter((item) => item.name !== name)].slice(0, 8));
    setViewName("");
  }

  function applyView(item: SavedView) {
    setFilter(item.filter);
    pickChain(item.chain);
    setSort(SORTS.some((row) => row.id === item.sort) ? item.sort : "default");
    setSortUp(item.up === true);
    setWindowKey(item.windowKey);
    // Views saved before the range was part of them leave the range alone.
    if (item.mcMin !== undefined && item.mcMax !== undefined) setRange(item.mcMin, item.mcMax);
  }

  function setRange(min: string, max: string) {
    setMcMin(min);
    setMcMax(max);
    localStorage.setItem("mt-mc-min", min);
    localStorage.setItem("mt-mc-max", max);
  }

  /** Column headers: first press sorts high to low, the second flips it, the third goes back to the filter's own order. */
  function sortBy(id: CoinSort) {
    if (sort !== id) {
      setSort(id);
      setSortUp(false);
    } else if (!sortUp) setSortUp(true);
    else {
      setSort("default");
      setSortUp(false);
    }
  }

  function openSettingsTab(tab: string) {
    try {
      localStorage.setItem("mt-settings-tab", tab);
    } catch {
      /* opens on the last tab */
    }
    setSelected(null);
    setView("settings");
  }

  function signInForAlerts() {
    window.location.href = SIGN_IN_PATH;
  }

  function persistBook(next: Book) {
    bookRef.current = next;
    setBook(next);
    try {
      localStorage.setItem("mt-paper", JSON.stringify(next));
    } catch {
      /* storage full or blocked — the in-memory book still updates */
    }
  }

  function markPrice(tokenId: string) {
    // The open coin re-prices every few seconds, faster than the list.
    if (selected?.id === tokenId && selected.price > 0) return selected.price;
    return priced.find((token) => token.id === tokenId)?.price ?? book.fills.find((fill) => fill.tokenId === tokenId)?.price ?? 0;
  }

  function tradeBuy(token: Token, usd: number, source: "quick" | "copy" | "wallet"): boolean {
    if (!paperOn) {
      toast("Turn on paper trade in Settings");
      return false;
    }
    if (isPaperToken(token)) {
      void tradeMade(token, "buy", usd);
      return true;
    }
    const result = paperBuy(bookRef.current, token, usd, source);
    if (result.error) {
      toast(result.error);
      return false;
    }
    const { autoStop, autoTake } = readDeskPrefs();
    const isNew = !bookRef.current.lots.some((lot) => lot.tokenId === token.id && lot.qty > 0);
    const exits = isNew && (autoStop || autoTake) ? [autoStop ? `stop loss -${autoStop}%` : "", autoTake ? `take profit +${autoTake}%` : ""].filter(Boolean).join(", ") : "";
    persistBook(exits ? setStops(result.book, token.id, autoTake || null, autoStop || null) : result.book);
    pushNote(`Paper bought $${usd} of ${token.symbol}`, exits ? `Filled with ${exits}, watched while MemeTrack is open.` : "Filled on the paper book. Tap to open the coin.", token.id);
    return true;
  }

  /** Coins made on MemeTrack trade on the server's curve; the fill is then mirrored into this device's paper book. */
  async function tradeMade(token: Pick<Token, "id" | "address" | "symbol"> & Partial<Token>, side: "buy" | "sell", size: number) {
    if (!me) {
      toast("Sign in to trade coins made on MemeTrack");
      return;
    }
    if (madeBusy.current) return;
    const lot = bookRef.current.lots.find((item) => item.tokenId === token.id);
    if (side === "buy" && size > bookRef.current.cash + 0.001) return void toast("Not enough paper cash");
    if (side === "sell" && !(lot && lot.qty > 0)) return void toast("You don't hold that coin");
    madeBusy.current = true;
    try {
      const clientId = crypto.randomUUID();
      const qty = side === "sell" && lot ? lot.qty * Math.min(1, size) : 0;
      const result = await tradePaperCoin({ data: { coinId: token.address, clientId, side, usd: side === "buy" ? size : 0, qty } });
      if (!result.ok) return void toast(result.reason);
      const { fill, coin } = result;
      const at = { id: fill.clientId, time: fill.at };
      const fresh = paperToken(coin);
      const now = bookRef.current;
      const held = now.lots.find((item) => item.tokenId === token.id)?.qty ?? 0;
      const next =
        side === "buy"
          ? paperBuy(now, { ...fresh, price: fill.price }, fill.usd, "quick", at)
          : paperSell(now, token.id, size >= 0.999 || held <= 0 ? 1 : Math.min(1, fill.qty / held), fill.price, "quick", at);
      if (!next.error) persistBook(next.book);
      made.put(coin);
      setSelected((current) => (current?.id === fresh.id ? fresh : current));
      pushNote(side === "buy" ? `Paper bought ${money(fill.usd)} of ${coin.symbol}` : `Paper sold ${money(fill.usd)} of ${coin.symbol}`, "Filled on the coin's own curve.", fresh.id);
    } catch {
      toast("Couldn't reach MemeTrack. Try again.");
    } finally {
      madeBusy.current = false;
    }
  }

  function tradeSell(tokenId: string, fraction: number, at = markPrice(tokenId)) {
    const own = bookRef.current.lots.find((item) => item.tokenId === tokenId);
    if (own && isPaperToken(own)) {
      void tradeMade({ id: own.tokenId, address: own.address, symbol: own.symbol }, "sell", fraction);
      return;
    }
    const symbol = own?.symbol ?? "the position";
    const result = paperSell(bookRef.current, tokenId, fraction, at);
    if (result.error) toast(result.error);
    else {
      persistBook(result.book);
      pushNote(fraction >= 0.999 ? `Paper sold all of ${symbol}` : `Paper sold ${Math.round(fraction * 100)}% of ${symbol}`, "Filled on the paper book.", tokenId);
    }
  }

  /**
   * Mirror a paper order the server filled into this device's paper book, at the
   * server's fill price and under the same fill id (so the leaderboard sync sees a
   * repeat, not a new trade). Returns false to retry later.
   */
  function applyOrderFill(order: PaperOrder): boolean {
    if (!stored) return false;
    const id = `ord:${order.id}`;
    const current = bookRef.current;
    if (current.fills.some((fill) => fill.id === id)) return true;
    const px = order.fillPrice ?? 0;
    if (!(px > 0)) return true;
    const at = { id, time: order.filledAt ?? Date.now() };
    const label = orderLabel(order);
    if (order.side === "buy") {
      const token = asToken({ id: order.tokenId, symbol: order.symbol, name: order.symbol, address: order.address, chain: order.chain, price: px, liquidity: 0, marketCap: 0 });
      const known = tokensRef.current.find((item) => item.id === order.tokenId);
      const bought = paperBuy(current, { ...(known ?? token), price: px }, order.fillUsd ?? order.usd, "limit", at);
      if (bought.error) {
        pushNote(`${label} filled on your account: ${order.symbol}`, `This device's paper book couldn't mirror it (${bought.error.toLowerCase()}).`, order.tokenId);
        return true;
      }
      persistBook(bought.book);
      pushNote(`${label} filled: ${order.symbol}`, `Bought ${money(order.fillUsd ?? order.usd)} at ${price(px)}`, order.tokenId);
      toast(`${label} filled: ${order.symbol}`);
      return true;
    }
    const lot = current.lots.find((item) => item.tokenId === order.tokenId);
    if (!lot || !(lot.qty > 0)) {
      pushNote(`${label} filled on your account: ${order.symbol}`, "This device no longer holds it on paper, so only the leaderboard record changed.", order.tokenId);
      return true;
    }
    let fraction = order.fillQty && order.fillQty > 0 ? Math.min(1, order.fillQty / lot.qty) : order.fraction;
    if (fraction >= 0.98) fraction = 1;
    const sold = paperSell(current, order.tokenId, fraction, px, order.kind === "stop" ? "sl" : "tp", at);
    if (sold.error) return true;
    persistBook(sold.book);
    const gain = order.fillPnl ?? 0;
    pushNote(`${label} filled: ${order.symbol}`, `Sold ${money(order.fillUsd ?? 0)} at ${price(px)} · ${gain >= 0 ? "+" : "-"}$${Math.abs(gain).toFixed(2)}`, order.tokenId);
    toast(`${label} filled: ${order.symbol}`);
    return true;
  }

  /**
   * Mirror a paper copy the server filled into this device's paper book, at the
   * server's price and under the same fill id. Returns false to retry later.
   */
  function applyCopyFill(trade: CopyTrade): boolean {
    if (!stored) return false;
    const id = `copy:${trade.id}`;
    const current = bookRef.current;
    if (current.fills.some((fill) => fill.id === id)) return true;
    const px = trade.fillPrice ?? 0;
    if (!(px > 0)) return true;
    const at = { id, time: trade.createdAt || Date.now() };
    const rule = copyTrading.rules.find((item) => item.id === trade.ruleId);
    const who = rule ? rule.label || shortAddr(rule.sourceId) : "Copy";
    if (trade.side === "buy") {
      const token = asToken({ id: trade.tokenId, symbol: trade.symbol, name: trade.symbol, address: trade.address, chain: trade.chain, price: px, liquidity: 0, marketCap: 0 });
      const known = tokensRef.current.find((item) => item.id === trade.tokenId);
      const bought = paperBuy(current, { ...(known ?? token), price: px }, trade.usd, "copy", at);
      if (bought.error) {
        pushNote(`Copied ${trade.symbol} on your account`, `This device's paper book couldn't mirror it (${bought.error.toLowerCase()}).`, trade.tokenId);
        return true;
      }
      persistBook(bought.book);
      pushNote(`Copied ${who}: bought ${trade.symbol}`, `Paper buy of ${money(trade.usd)} at ${price(px)}`, trade.tokenId);
      toast(`Copied ${who}: bought ${trade.symbol}`, { description: `${money(trade.usd)} on paper` });
      return true;
    }
    const lot = current.lots.find((item) => item.tokenId === trade.tokenId);
    if (!lot || !(lot.qty > 0)) return true;
    let fraction = trade.fillQty && trade.fillQty > 0 ? Math.min(1, trade.fillQty / lot.qty) : 1;
    if (fraction >= 0.98) fraction = 1;
    const sold = paperSell(current, trade.tokenId, fraction, px, "copy", at);
    if (sold.error) return true;
    persistBook(sold.book);
    const gain = trade.fillPnl ?? 0;
    pushNote(`Copied ${who}: sold ${trade.symbol}`, `Sold ${money(trade.usd)} at ${price(px)} · ${gain >= 0 ? "+" : "-"}$${Math.abs(gain).toFixed(2)}`, trade.tokenId);
    toast(`Copied ${who}: sold ${trade.symbol}`);
    return true;
  }

  function openCopyEditor(source: CopySource) {
    const rule = copyTrading.rules.find((item) => item.sourceKind === source.kind && item.sourceId === source.id);
    setCopyEdit({ source: rule ? { ...source, label: rule.label || source.label } : source, rule });
  }

  /** Approve a wallet copy: the connected wallet signs a normal Jupiter swap (with the platform fee). */
  async function approveCopy(trade: CopyTrade) {
    if (!walletAddr) {
      toast("Connect a wallet to approve copies", { description: "Use the wallet button at the top." });
      return;
    }
    if (trade.expiresAt && trade.expiresAt < Date.now()) {
      toast("That copy expired");
      return;
    }
    setCopyBusy(trade.id);
    try {
      const rule = copyTrading.rules.find((item) => item.id === trade.ruleId);
      const px = (await mintPrices([trade.address])).get(trade.address) ?? 0;
      const base =
        tokensRef.current.find((item) => item.id === trade.tokenId) ??
        asToken({ id: trade.tokenId, symbol: trade.symbol, name: trade.symbol, address: trade.address, chain: trade.chain, price: px, liquidity: 0, marketCap: 0 });
      const token = { ...base, price: px > 0 ? px : base.price };
      const solUsd = solPx || majors.find((major) => major.symbol === "SOL")?.price || 0;
      let usd = 0;
      let result: Awaited<ReturnType<typeof jupiterSell>>;
      if (trade.side === "buy") {
        usd = trade.sol * solUsd;
        result = await jupiterBuySol(trade.address, trade.sol, walletAddr);
      } else {
        const held = await tokenHolding(walletAddr, trade.address);
        if (!(held.ui > 0) || held.raw === "0") {
          await copyTrading.answer(trade.id, { answer: "failed", reason: "nothing to sell in this wallet" }).catch(() => undefined);
          toast(`No ${trade.symbol} in this wallet to sell`);
          return;
        }
        const share = trade.sourceFraction > 0 && trade.sourceFraction < 0.95 ? trade.sourceFraction : 1;
        const raw = share === 1 ? held.raw : ((BigInt(held.raw) * BigInt(Math.round(share * 10_000))) / 10_000n).toString();
        usd = held.ui * share * token.price;
        result = await jupiterSell(trade.address, raw, walletAddr);
      }
      if (!result.ok) {
        await copyTrading.answer(trade.id, { answer: "failed", reason: result.reason }).catch(() => undefined);
        toast(result.reason === "no-wallet" ? "Connect a wallet first" : `Copy didn't go through: ${result.reason}`);
        return;
      }
      noteLiveFill(token, trade.side, usd, result.signature, { feeTaken: result.feeTaken });
      await copyTrading.answer(trade.id, { answer: "sent", signature: result.signature, price: token.price > 0 ? token.price : undefined }).catch(() => undefined);
      // The rule's exits, watched by this desk like any wallet stop loss.
      if (trade.side === "buy" && rule && token.price > 0) {
        const { stop, take } = exitPrices(rule, token.price);
        const made: WalletStop[] = [];
        const make = (trigger: number, above: boolean): WalletStop => ({
          id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          wallet: walletAddr,
          tokenId: trade.tokenId,
          mint: trade.address,
          symbol: trade.symbol,
          triggerPrice: trigger,
          metric: "price",
          target: trigger,
          fraction: 1,
          createdAt: Date.now(),
          state: "armed",
          above,
        });
        if (stop > 0) made.push(make(stop, false));
        if (take > 0) made.push(make(take, true));
        if (made.length && !(await armWatchedExits(made, token, "copy"))) saveStops([...made, ...walletStops.filter((row) => row.state === "armed" || Date.now() - row.createdAt < 7 * 86_400_000)]);
      }
      sentToast(`Copy ${trade.side}`, result.signature, () => void refreshWallet());
      await refreshWallet();
    } finally {
      setCopyBusy(null);
    }
  }

  /** Mirror a paper snipe the server filled into this device's paper book, under the same fill id. */
  function applySnipeFill(buy: SnipeBuy): boolean {
    if (!stored) return false;
    const id = `snipe:${buy.id}`;
    const current = bookRef.current;
    if (current.fills.some((fill) => fill.id === id)) return true;
    const px = buy.fillPrice ?? 0;
    if (!(px > 0)) return true;
    const token = asToken({ id: buy.tokenId, symbol: buy.symbol, name: buy.symbol, address: buy.address, chain: buy.chain, price: px, liquidity: buy.liquidity, marketCap: buy.marketCap });
    const known = tokensRef.current.find((item) => item.id === buy.tokenId);
    const bought = paperBuy(current, { ...(known ?? token), price: px }, buy.usd, "snipe", { id, time: buy.createdAt || Date.now() });
    if (bought.error) {
      pushNote(`Sniped ${buy.symbol} on your account`, `This device's paper book couldn't mirror it (${bought.error.toLowerCase()}).`, buy.tokenId);
      return true;
    }
    persistBook(bought.book);
    pushNote(`Sniped ${buy.symbol}`, `Paper buy of ${money(buy.usd)} at ${price(px)}${buy.score != null ? ` · safety ${buy.score}` : ""}`, buy.tokenId);
    toast(`Sniped ${buy.symbol}`, { description: `${money(buy.usd)} on paper` });
    return true;
  }

  /** Mirror a paper recurring buy the server filled into this device's paper book, under the same fill id. */
  function applyRecurringFill(run: RecurringRun): boolean {
    if (!stored) return false;
    const id = `rec:${run.id}`;
    const current = bookRef.current;
    if (current.fills.some((fill) => fill.id === id)) return true;
    const px = run.price ?? 0;
    const usd = run.usd ?? 0;
    if (!(px > 0) || !(usd > 0)) return true;
    const known = tokensRef.current.find((item) => item.id === run.tokenId);
    const token = known ?? asToken({ id: run.tokenId, symbol: run.symbol, name: run.symbol, address: run.address, chain: run.chain, price: px, liquidity: 0, marketCap: 0 });
    const bought = paperBuy(current, { ...token, price: px }, usd, "recurring", { id, time: run.filledAt ?? Date.now() });
    if (bought.error) {
      pushNote(`Recurring buy filled on your account: ${run.symbol}`, `This device's paper book couldn't mirror it (${bought.error.toLowerCase()}).`, run.tokenId);
      return true;
    }
    persistBook(bought.book);
    pushNote(`Recurring buy filled: ${run.symbol}`, `Bought ${money(usd)} at ${price(px)}`, run.tokenId);
    toast(`Recurring buy filled: ${run.symbol}`, { description: `${money(usd)} on paper` });
    return true;
  }

  async function startRecurring(token: Token, input: RecurringInput) {
    if (input.mode === "wallet" && !walletAddr) return { ok: false as const, reason: "Connect a wallet first" };
    const result = await recurring.add({ ...input, wallet: input.mode === "wallet" ? walletAddr : null, chain: token.chain, address: token.address, symbol: token.symbol });
    if (result.ok) {
      toast(`Recurring buy set: ${token.symbol}`, {
        description: `${scheduleText({ every: input.every, startAt: input.startAt ?? Date.now(), tz: input.tz }).replace(/^e/, "E")}. Pause or delete it any time in Portfolio.`,
      });
    }
    return result;
  }

  function editRecurring(id: string, action: "pause" | "resume" | "delete") {
    void recurring.edit(id, action).catch(() => toast("Couldn't reach the server. Try again."));
  }

  /**
   * Approve a due recurring buy. The run is claimed right before each send, retries from
   * the swap card included, so one scheduled buy can never go out twice.
   */
  async function approveRecurring(run: RecurringRun) {
    const owner = run.wallet ?? "";
    if (walletAddr !== owner) {
      toast(walletAddr ? `This buy is for ${shortAddr(owner)}` : `Connect ${shortAddr(owner)} to approve`, { description: "Pick that wallet in Wallets, then approve." });
      return;
    }
    if (recurringBusy) return;
    setRecurringBusy(run.id);
    try {
      const px = (await mintPrices([run.address])).get(run.address) ?? 0;
      const known = tokensRef.current.find((item) => item.id === run.tokenId);
      const base = known ?? asToken({ id: run.tokenId, symbol: run.symbol, name: run.symbol, address: run.address, chain: run.chain, price: px, liquidity: 0, marketCap: 0 });
      const token = { ...base, price: px > 0 ? px : base.price };
      const usd = run.sol * (solPx || majors.find((major) => major.symbol === "SOL")?.price || 0);
      let claimed = false;
      await runSwap({
        token,
        side: "buy",
        amount: `${run.sol} SOL`,
        sizeUsd: usd,
        send: async (opts) => {
          claimed = await recurring.claim(run.id).catch(() => false);
          if (!claimed) {
            toast("That buy is being handled elsewhere or has closed");
            recurring.refresh();
            return null;
          }
          return jupiterBuySol(run.address, run.sol, owner, opts);
        },
        onEnd: async (outcome) => {
          if (!claimed) return;
          claimed = false;
          const sent = outcome?.state === "confirmed" || outcome?.state === "unknown";
          await recurring
            .answer(
              run.id,
              outcome && sent
                ? { answer: "sent", signature: outcome.signature, price: token.price > 0 ? token.price : undefined, usd: usd > 0 ? usd : undefined }
                : { answer: "failed", reason: outcome ? (outcome.state === "expired" ? "expired before it landed" : "failed on chain") : "not sent" },
            )
            .catch(() => toast("Couldn't save that buy", { description: "Check your wallet before approving it again." }));
        },
      });
    } finally {
      setRecurringBusy(null);
    }
  }

  /** Approve a wallet snipe: the connected wallet signs a normal Jupiter buy (with the platform fee). */
  async function approveSnipe(buy: SnipeBuy) {
    if (!walletAddr) {
      toast("Connect a wallet to approve snipes", { description: "Use the wallet button at the top." });
      return;
    }
    if (buy.expiresAt && buy.expiresAt < Date.now()) {
      toast("That snipe expired");
      return;
    }
    setSnipeBusy(buy.id);
    try {
      const rule = sniper.rules.find((item) => item.id === buy.ruleId);
      const px = (await mintPrices([buy.address])).get(buy.address) ?? 0;
      const base =
        tokensRef.current.find((item) => item.id === buy.tokenId) ??
        asToken({ id: buy.tokenId, symbol: buy.symbol, name: buy.symbol, address: buy.address, chain: buy.chain, price: px, liquidity: buy.liquidity, marketCap: buy.marketCap });
      const token = { ...base, price: px > 0 ? px : base.price };
      const solUsd = solPx || majors.find((major) => major.symbol === "SOL")?.price || 0;
      const result = await jupiterBuySol(buy.address, buy.sol, walletAddr);
      if (!result.ok) {
        await sniper.answer(buy.id, { answer: "failed", reason: result.reason }).catch(() => undefined);
        toast(result.reason === "no-wallet" ? "Connect a wallet first" : `Snipe didn't go through: ${result.reason}`);
        return;
      }
      noteLiveFill(token, "buy", buy.sol * solUsd, result.signature, { feeTaken: result.feeTaken });
      await sniper.answer(buy.id, { answer: "sent", signature: result.signature, price: token.price > 0 ? token.price : undefined }).catch(() => undefined);
      // The sniper's exits, watched by this desk like any wallet stop loss.
      if (rule && token.price > 0) {
        const { stop, take } = snipeExits(rule, token.price);
        const make = (trigger: number, above: boolean): WalletStop => ({
          id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          wallet: walletAddr,
          tokenId: buy.tokenId,
          mint: buy.address,
          symbol: buy.symbol,
          triggerPrice: trigger,
          metric: "price",
          target: trigger,
          fraction: 1,
          createdAt: Date.now(),
          state: "armed",
          above,
        });
        const made: WalletStop[] = [];
        if (stop > 0) made.push(make(stop, false));
        if (take > 0) made.push(make(take, true));
        if (made.length && !(await armWatchedExits(made, token, "snipe"))) saveStops([...made, ...walletStops.filter((row) => row.state === "armed" || Date.now() - row.createdAt < 7 * 86_400_000)]);
      }
      sentToast("Snipe buy", result.signature, () => void refreshWallet());
      await refreshWallet();
    } finally {
      setSnipeBusy(null);
    }
  }

  async function placePaperOrder(token: Token, input: PaperOrderInput) {
    if (!me) return { ok: false as const, reason: "Sign in to place paper orders" };
    if (isPaperToken(token)) return { ok: false as const, reason: "Coins made on MemeTrack only trade at market for now" };
    const result = await paperOrders.place({
      ...input,
      chain: token.chain,
      address: token.address,
      symbol: token.symbol,
      seenPrice: token.price,
      seenMcap: token.marketCap,
    });
    if (result.ok) {
      const label = orderLabel(input);
      const where = input.metric === "mcap" ? `${money(input.target)} MC` : price(input.target);
      toast(`${label} placed`, { description: `${token.symbol} at ${where}${input.stop ? " with a stop loss" : ""}` });
    }
    return result;
  }

  function saveStops(next: WalletStop[]) {
    setWalletStops(next);
    writeWalletStops(next);
  }

  async function placeWalletOrder(token: Token, input: WalletOrderInput): Promise<boolean> {
    if (!walletAddr) {
      toast("Connect a wallet first");
      return false;
    }
    const sol = solPx || majors.find((major) => major.symbol === "SOL")?.price || 0;
    const label = orderLabel(input);
    if (input.mode === "watch" && me) {
      const result = await walletOrders.place([
        {
          wallet: walletAddr,
          mint: token.address,
          symbol: token.symbol,
          side: input.side,
          kind: input.kind,
          metric: input.metric,
          target: input.target,
          seenPrice: token.price,
          seenMcap: token.marketCap,
          trailPct: input.trailPct,
          sol: input.sol,
          fraction: input.fraction,
          stop: input.stop ? { metric: input.stop.metric, target: input.stop.target } : null,
          expiresDays: input.expiresDays,
          source: "ticket",
        },
      ]);
      if (!result.ok) {
        toast(result.reason);
        return false;
      }
      const name = input.trailPct ? `Trailing stop (${input.trailPct}%)` : label;
      const where = input.trailPct ? price(input.triggerPrice) : input.metric === "mcap" ? `${money(input.target)} MC` : price(input.triggerPrice);
      toast(`${name} set on ${token.symbol}`, {
        description: `Watched around the clock from ${where}${input.stop ? " with a stop loss" : ""}. When it hits you'll get an alert to approve the ${input.side === "buy" ? "buy" : "sell"}.`,
      });
      return true;
    }
    if (input.side === "sell" && input.kind === "stop") {
      const stop: WalletStop = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        wallet: walletAddr,
        tokenId: token.id,
        mint: token.address,
        symbol: token.symbol,
        triggerPrice: input.triggerPrice,
        metric: input.metric,
        target: input.target,
        fraction: input.fraction,
        createdAt: Date.now(),
        state: "armed",
      };
      saveStops([stop, ...walletStops.filter((row) => row.state === "armed" || Date.now() - row.createdAt < 7 * 86_400_000)]);
      // Also arm a server alert, so a phone or Telegram ping goes out while the desk is closed.
      if (me) mirrorTarget(token, input.metric === "mcap" ? input.target : input.triggerPrice);
      toast("Stop loss armed", { description: "Keep MemeTrack open: when it triggers your wallet asks you to approve the sell." });
      return true;
    }
    if (input.kind !== "limit") {
      toast("Sign in to place a wallet breakout buy");
      return false;
    }
    if (!(sol > 0)) {
      toast("SOL price is still loading");
      return false;
    }
    setSwapBusy(true);
    try {
      const decimals = await mintDecimals(token.address);
      let makingRaw = "0";
      let takingRaw = "0";
      let usdValue = 0;
      if (input.side === "buy") {
        makingRaw = String(Math.floor(input.sol * 1e9));
        takingRaw = uiToRaw((input.sol * sol) / input.triggerPrice, decimals);
        usdValue = input.sol * sol;
      } else {
        const held = await tokenHolding(walletAddr, token.address);
        if (held.raw === "0") {
          toast("No tokens in this wallet to sell");
          return false;
        }
        const bps = BigInt(Math.round(input.fraction * 10_000));
        makingRaw = ((BigInt(held.raw) * bps) / 10_000n).toString();
        const tokens = held.ui * input.fraction;
        takingRaw = String(Math.floor(((tokens * input.triggerPrice) / sol) * 1e9));
        usdValue = tokens * token.price;
      }
      if (usdValue < 5) {
        toast("Jupiter limit orders need at least $5");
        return false;
      }
      const pausedOrders = walletPauseMessage();
      if (pausedOrders) {
        toast(pausedOrders);
        return false;
      }
      const result = await createTriggerOrder({
        inputMint: input.side === "buy" ? SOL_MINT : token.address,
        outputMint: input.side === "buy" ? token.address : SOL_MINT,
        makingRaw,
        takingRaw,
        expiresAt: Date.now() + input.expiresDays * 86_400_000,
        expected: walletAddr,
      });
      if (!result.ok) {
        toast(result.reason);
        return false;
      }
      sentToast(`${label} placed`, result.signature);
      window.setTimeout(() => void refreshTriggerOrders(), 4000);
      await refreshWallet();
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't place that order");
      return false;
    } finally {
      setSwapBusy(false);
    }
  }

  /**
   * Copy / snipe exits as watched wallet orders on the account, so they keep
   * working with the desk closed. A take profit and stop loss go in as one
   * bracket (one cancels the other). False when signed out or the server said no,
   * so the caller falls back to this device's stop list.
   */
  async function armWatchedExits(made: WalletStop[], token: Token, source: "copy" | "snipe"): Promise<boolean> {
    if (!me || !made.length) return false;
    const stop = made.find((row) => !row.above);
    const take = made.find((row) => row.above);
    const base = { wallet: made[0].wallet, mint: made[0].mint, symbol: made[0].symbol, metric: "price" as const, seenPrice: token.price, seenMcap: token.marketCap, sol: 0, fraction: 1, trailPct: null, expiresDays: 30, source };
    const order: Partial<NewWalletOrder> = take
      ? { ...base, side: "sell", kind: "limit", target: take.triggerPrice, stop: stop ? { metric: "price", target: stop.triggerPrice } : null }
      : { ...base, side: "sell", kind: "stop", target: stop!.triggerPrice, stop: null };
    const result = await walletOrders.place([order]).catch(() => ({ ok: false as const, reason: "" }));
    return result.ok;
  }

  /**
   * Approve a watched wallet order that hit: claim it (so no other device sells the
   * same bag), then a normal Jupiter swap signed by the wallet, platform fee included.
   */
  async function approveWalletOrder(order: WalletOrder) {
    if (!walletAddr) {
      toast(`Connect ${shortAddr(order.wallet)} to approve`, { description: "Use the wallet button at the top." });
      return;
    }
    if (walletAddr !== order.wallet) {
      toast(`This order is for ${shortAddr(order.wallet)}`, { description: "Switch to that wallet in Wallets, then approve." });
      return;
    }
    if (orderBusy) return;
    setOrderBusy(order.id);
    try {
      const claimed = await walletOrders.claim(order.id).catch(() => false);
      if (!claimed) {
        toast("That order is being handled elsewhere or has closed");
        walletOrders.refresh();
        return;
      }
      const px = (await mintPrices([order.mint])).get(order.mint) ?? 0;
      const known = tokensRef.current.find((item) => item.id === order.tokenId);
      const base = known ?? asToken({ id: order.tokenId, symbol: order.symbol, name: order.symbol, address: order.mint, chain: "solana", price: px, liquidity: 0, marketCap: 0 });
      const token = { ...base, price: px > 0 ? px : base.price };
      const solUsd = solPx || majors.find((major) => major.symbol === "SOL")?.price || 0;
      let outcome: Awaited<ReturnType<typeof runSwap>> = null;
      if (order.side === "sell") {
        const held = await tokenHolding(walletAddr, order.mint).catch(() => null);
        const raw = held ? sellRaw(held.raw, order.fraction) : "0";
        if (!held || raw === "0") {
          await walletOrders.answer(order.id, { answer: "dismissed" }).catch(() => undefined);
          toast(`No ${order.symbol} left in this wallet`, { description: "The order was closed." });
          return;
        }
        const share = order.fraction >= 0.995 ? 1 : order.fraction;
        const owner = walletAddr;
        outcome = await runSwap({
          token,
          side: "sell",
          amount: `${Math.round(share * 100)}% ${order.symbol}`,
          sizeUsd: held.ui * share * token.price,
          send: (opts) => jupiterSell(order.mint, raw, owner, opts),
        });
      } else {
        const owner = walletAddr;
        outcome = await runSwap({
          token,
          side: "buy",
          amount: `${order.sol} SOL`,
          sizeUsd: order.sol * solUsd,
          send: (opts) => jupiterBuySol(order.mint, order.sol, owner, opts),
        });
      }
      if (outcome && (outcome.state === "confirmed" || outcome.state === "unknown")) {
        await walletOrders.answer(order.id, { answer: "sent", signature: outcome.signature, price: token.price > 0 ? token.price : undefined }).catch(() => undefined);
      } else {
        await walletOrders
          .answer(order.id, { answer: "failed", reason: outcome ? (outcome.state === "expired" ? "expired before it landed" : "failed on chain") : "not sent" })
          .catch(() => undefined);
      }
    } finally {
      setOrderBusy(null);
    }
  }

  async function refreshTriggerOrders(address = walletAddr) {
    if (!address) {
      setTriggerOrders([]);
      return;
    }
    try {
      setTriggerOrders(await listTriggerOrders(address));
    } catch {
      /* keep the last list; Jupiter may be rate limiting */
    }
  }

  async function cancelWalletOrder(key: string) {
    if (!walletAddr) return;
    const result = await cancelTriggerOrder(key, walletAddr);
    if (!result.ok) {
      toast(result.reason);
      return;
    }
    sentToast("Order cancelled", result.signature);
    setTriggerOrders((current) => current.filter((row) => row.key !== key));
    window.setTimeout(() => void refreshTriggerOrders(), 4000);
    void refreshWallet();
  }

  function walletOrderRows(token: Token) {
    const sol = solPx || majors.find((major) => major.symbol === "SOL")?.price || 0;
    const rows: { order: TriggerOrder; side: "buy" | "sell"; triggerPrice: number; sizeText: string }[] = [];
    for (const order of triggerOrders) {
      if (order.inputMint === SOL_MINT && order.outputMint === token.address && order.taking > 0) {
        rows.push({ order, side: "buy", triggerPrice: sol > 0 ? (order.making * sol) / order.taking : 0, sizeText: `${+order.making.toFixed(4)} SOL` });
      } else if (order.inputMint === token.address && order.outputMint === SOL_MINT && order.making > 0) {
        rows.push({ order, side: "sell", triggerPrice: sol > 0 ? (order.taking * sol) / order.making : 0, sizeText: `${order.making < 1 ? order.making.toPrecision(3) : Math.round(order.making).toLocaleString()} ${token.symbol}` });
      }
    }
    return rows;
  }

  /** Open orders on a coin as dashed chart lines (entries are drawn by the chart from positions). */
  function chartOrderLines(token: Token): ChartOrderLine[] {
    const lines: ChartOrderLine[] = [];
    for (const order of paperOrders.orders) {
      if (order.tokenId !== token.id || order.status !== "open") continue;
      const kind = order.side === "buy" ? "limit-buy" : order.kind === "stop" ? "stop-loss" : "take-profit";
      lines.push({ id: `p:${order.id}`, price: order.triggerPrice, kind, label: order.side === "buy" ? "Paper buy" : order.kind === "stop" ? "Paper SL" : "Paper TP" });
    }
    for (const row of walletOrderRows(token)) {
      if (row.triggerPrice > 0) lines.push({ id: `w:${row.order.key}`, price: row.triggerPrice, kind: row.side === "buy" ? "limit-buy" : "take-profit", label: row.side === "buy" ? "Limit buy" : "Wallet TP" });
    }
    for (const order of walletOrders.orders) {
      if (order.tokenId !== token.id || order.wallet !== walletAddr || !["armed", "triggered", "sending"].includes(order.status)) continue;
      const kind = order.side === "buy" ? "limit-buy" : order.kind === "stop" ? "stop-loss" : "take-profit";
      const label = order.side === "buy" ? (order.kind === "stop" ? "Breakout" : "Limit buy") : order.kind === "stop" ? (order.trailPct ? "Trail SL" : "Wallet SL") : "Wallet TP";
      lines.push({ id: `wo:${order.id}`, price: order.triggerPrice, kind, label });
    }
    for (const stop of walletStops) {
      if (stop.tokenId === token.id && stop.state === "armed" && stop.wallet === walletAddr) {
        lines.push({ id: `s:${stop.id}`, price: stop.triggerPrice, kind: stop.above ? "take-profit" : "stop-loss", label: stop.above ? "Wallet TP" : "Wallet SL" });
      }
    }
    return lines.slice(0, 12);
  }

  /** Portfolio chips: a take profit or stop loss on the whole paper bag, measured from the entry price. */
  async function quickOrder(tokenId: string, kind: "tp" | "sl", move: number, quiet = false): Promise<boolean> {
    const lot = bookRef.current.lots.find((item) => item.tokenId === tokenId);
    if (!lot || !(lot.qty > 0)) return false;
    const entry = lot.cost / lot.qty;
    const now = markPrice(tokenId);
    const trigger = entry * (kind === "tp" ? 1 + move / 100 : 1 - move / 100);
    const token = tokens.find((item) => item.id === tokenId) ?? asToken({ id: tokenId, symbol: lot.symbol, name: lot.name, address: lot.address, chain: lot.chain, price: now, liquidity: 0, marketCap: 0 });
    const result = await placePaperOrder({ ...token, price: now || token.price }, {
      side: "sell",
      kind: kind === "tp" ? "limit" : "stop",
      metric: "price",
      target: trigger,
      usd: 0,
      fraction: 1,
      stop: null,
      expiresDays: 30,
    });
    if (!result.ok) {
      if (!quiet) toast(result.reason);
      return false;
    }
    return true;
  }

  function tradeStops(tokenId: string, tp: number | null, sl: number | null) {
    if (tokenId.startsWith("paper:")) return void toast("Coins made on MemeTrack only trade at market for now");
    persistBook(setStops(bookRef.current, tokenId, tp, sl));
  }

  /* ---------- Onboarding: welcome, starter balance, first-trade guide, guides ---------- */

  function saveOnboard(next: OnboardingState) {
    setOnboard(next);
    try {
      localStorage.setItem(ONBOARDING_KEY, JSON.stringify(next));
    } catch {
      /* the guide still runs for this visit */
    }
  }

  /** Claim the $10,000 starter balance: paper on, and a fresh book if this device never traded. */
  function claimStarter(state: OnboardingState): OnboardingState {
    setPaperOn(true);
    if (bookRef.current.fills.length === 0 && bookRef.current.lots.length === 0 && bookRef.current.cash !== START_CASH) {
      persistBook({ ...bookRef.current, cash: START_CASH, equity: [] });
    }
    return markStep(state, "claim");
  }

  function startGuide() {
    const base = freshState(Date.now());
    const next = paperOn ? markStep({ ...base, read: onboard?.read ?? [] }, "claim") : { ...base, read: onboard?.read ?? [] };
    saveOnboard(next);
    setGuidesOpen(false);
    setView("discover");
  }

  /**
   * The guide's one-tap exit on its coin. Signed in, it's a server paper order (fills with the
   * desk closed); if the server can't take it yet (the buy hasn't synced) or signed out, it's the
   * device TP/SL, which fills while MemeTrack is open.
   */
  async function guideExit(kind: "tp" | "sl") {
    if (!onboard) return;
    const lot = guideLot(onboard, bookRef.current.fills, bookRef.current.lots);
    if (!lot) return;
    const move = kind === "sl" ? 25 : 100;
    if (me && (await quickOrder(lot.tokenId, kind, move, true))) return;
    const fresh = bookRef.current.lots.find((item) => item.tokenId === lot.tokenId);
    if (!fresh) return;
    tradeStops(lot.tokenId, kind === "tp" ? move : fresh.tpPct, kind === "sl" ? move : fresh.slPct);
    toast(kind === "sl" ? `Stop loss set on ${lot.symbol} at -25%` : `Take profit set on ${lot.symbol} at 2x`, {
      description: me ? "Saved on this device for now. It fills while MemeTrack is open." : "Fills while MemeTrack is open. Sign in to have exits fill with it closed.",
    });
  }

  function openStarterCoin() {
    const pick = pickStarterCoin(tokens);
    if (!pick) {
      toast("Coins are still loading. Try again in a moment.");
      return;
    }
    setView("discover");
    setPane("tokens");
    setSelected(pick);
  }

  function guideAction(kind: GuideAction) {
    setGuidesOpen(false);
    const settingsTab = (tab: string) => {
      try {
        localStorage.setItem("mt-settings-tab", tab);
      } catch {
        /* opens on the last tab */
      }
      setSelected(null);
      setView("settings");
    };
    switch (kind) {
      case "tour":
        if (onboard?.status === "guide" && currentStep(onboard)) saveOnboard({ ...onboard, folded: false });
        else startGuide();
        return;
      case "coin":
        openStarterCoin();
        return;
      case "portfolio":
        setSelected(null);
        setView("paper");
        return;
      case "launches":
        setSelected(null);
        setView("discover");
        setPane("tokens");
        setFilter("launches");
        return;
      case "traders":
        setSelected(null);
        setView("discover");
        setPane("traders");
        return;
      case "contest":
      case "copy":
      case "wallets":
      case "chain":
      case "learn":
      case "create":
        setSelected(null);
        setView(kind);
        return;
      case "settings-trading":
        settingsTab("trading");
        return;
      case "settings-wallets":
        settingsTab("wallets");
        return;
      case "settings-alerts":
        settingsTab("alerts");
        return;
    }
  }

  function tradeAlert(token: Token, target: number) {
    if (!(target > 0)) {
      toast("Enter a price or market cap above zero");
      return;
    }
    let watchPrice = target;
    let label = price(target);
    if (token.price > 0 && token.marketCap > 0 && target > token.price * 20) {
      watchPrice = (target / token.marketCap) * token.price;
      label = `${money(target)} MC`;
    }
    persistBook(armAlert(bookRef.current, token, watchPrice));
    if (me) mirrorTarget(token, target);
    if (!alerts) {
      setAlerts(true);
      pushNote("Alerts on", `${token.symbol} alert armed at ${label}`, token.id);
      return;
    }
    pushNote(`${token.symbol} alert armed`, `Watching ${label}`, token.id);
  }

  useEffect(() => {
    if (!selected || !rug?.holders.length) {
      setCoinFlags([]);
      return;
    }
    const top = rug.holders[0]?.pct ?? 0;
    let prev: number | null = null;
    try {
      const saved = JSON.parse(localStorage.getItem("mt-holder-snap") || "{}") as Record<string, number>;
      prev = typeof saved[selected.id] === "number" ? saved[selected.id] : null;
      saved[selected.id] = top;
      localStorage.setItem("mt-holder-snap", JSON.stringify(saved));
    } catch {
      /* snapshot is optional */
    }
    const flags: string[] = [];
    if (prev != null && prev - top >= 5) flags.push("Top holder cut");
    if (rug.mintOn && top >= 15) flags.push("Mint on, holder heavy");
    if (selected.sells5 > selected.buys5 * 2 && selected.sells5 > 0) flags.push("Selling");
    setCoinFlags(flags);
  }, [selected, rug]);

  function tradeLiq(token: Token, floor: number) {
    if (!(floor > 0)) return;
    persistBook(armLiqAlert(bookRef.current, token, floor));
    pushNote(`${token.symbol} liquidity alert`, `Fires if the pool drops under ${money(floor)}`, token.id);
  }

  // Notes from before the journal sat on the device's paper fills: move them over once.
  const { ready: journalReady, entries: journalEntries, put: putJournal } = journal;
  useEffect(() => {
    if (!stored || !journalReady) return;
    const fills = bookRef.current.fills;
    if (!fills.some((fill) => fill.note)) return;
    const targets = fillTargets("paper", fills, paperTrades(fills));
    putJournal(
      fills.flatMap((fill, index) =>
        fill.note && !journalEntries[fillKey("paper", fill)] ? [{ key: targets[index].key, tags: [], note: fill.note, trade: targets[index].trade, at: fill.time }] : [],
      ),
    );
    persistBook(clearFillNotes(bookRef.current));
  }, [stored, journalReady, journalEntries, putJournal]);


  async function connectAndSave(kind: WalletKind, name: string) {
    const address = await connectWallet(kind);
    setLinked(address);
    const result = await saved.addWallet(address, "", "connect", name);
    if (!result.ok) {
      toast(result.reason);
      return;
    }
    setWalletAddr(address);
    toast(`${name} connected`);
  }

  async function removeWallet(address: string) {
    const wasLinked = linked === address;
    if (wasLinked) {
      await disconnectWallet();
      setLinked(null);
    }
    const removed = await saved.removeWallet(address);
    if (!removed) return;
    toast(`${removed.label} deleted`, {
      description: wasLinked ? "It was also disconnected from this browser." : undefined,
      action: { label: "Undo", onClick: () => void saved.restoreWallet(removed) },
    });
  }

  function noteLiveFill(
    token: Token,
    side: "buy" | "sell",
    usd: number,
    signature: string,
    fees?: { feeTaken: boolean; networkFeeSol?: number; solUsd?: number },
  ) {
    if (!walletAddr) return;
    const platformFeeUsd = fees ? (fees.feeTaken ? (usd * PLATFORM_FEE_BPS) / 10_000 : 0) : undefined;
    const networkFeeUsd = fees?.networkFeeSol && fees.solUsd ? fees.networkFeeSol * fees.solUsd : undefined;
    recordLiveFill({ time: Date.now(), wallet: walletAddr, tokenId: token.id, symbol: token.symbol, side, price: token.price, usd, signature, platformFeeUsd, networkFeeUsd });
  }

  function takeLive(fresh: Token) {
    setSelected((current) => (current && current.id === fresh.id ? fresh : current));
    setTokens((rows) => {
      const at = rows.findIndex((row) => row.id === fresh.id);
      if (at < 0) return rows;
      const next = rows.slice();
      next[at] = { ...rows[at], price: fresh.price, marketCap: fresh.marketCap, liquidity: fresh.liquidity, volume: fresh.volume, volumes: fresh.volumes, trades: fresh.trades, change: fresh.change, buys24: fresh.buys24, sells24: fresh.sells24, buys5: fresh.buys5, sells5: fresh.sells5 };
      return next;
    });
  }

  useCalloutsEngine(tokens);
  // Start on the candles while the chart itself is still being put together.
  useEffect(() => {
    if (selected) prefetchCandles(selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  const selId = selected?.id ?? null;

  // The open coin's latest fills, for the journal on its page.
  const coinJournal = useMemo(() => {
    if (!selId) return [];
    const paperFills = book.fills.filter((fill) => fill.tokenId === selId);
    const walletFills = liveFills.filter((fill) => fill.tokenId === selId);
    return [...fillTargets("paper", paperFills, paperTrades(paperFills)), ...fillTargets("wallet", walletFills, walletTrades(walletFills))]
      .sort((a, b) => b.trade.time - a.trade.time)
      .slice(0, 4);
  }, [selId, book.fills, liveFills]);

  const chartTrades = useMemo<ChartTrade[]>(() => {
    if (!selId) return [];
    const paperRows: ChartTrade[] = paperOn
      ? book.fills
          .filter((fill) => fill.tokenId === selId && fill.price > 0)
          .map((fill) => ({ id: fill.id, time: fill.time, side: fill.side, price: fill.price, usd: fill.usd, source: "paper" as const }))
      : [];
    const walletRows: ChartTrade[] = liveFills
      .filter((fill) => fill.tokenId === selId && (!walletAddr || fill.wallet === walletAddr))
      .map((fill) => ({ id: fill.id, time: fill.time, side: fill.side, price: fill.price, usd: fill.usd, source: "wallet" as const }));
    return [...paperRows, ...walletRows];
  }, [selId, book.fills, liveFills, walletAddr, paperOn]);

  const myWallets = useMemo(() => [...new Set([...wallets.map((row) => row.address), ...(walletAddr ? [walletAddr] : [])])], [wallets, walletAddr]);

  const chartPositions = useMemo<ChartPosition[]>(() => {
    if (!selId) return [];
    const rows: ChartPosition[] = [];
    const lot = book.lots.find((item) => item.tokenId === selId);
    if (paperOn && lot && lot.qty > 0 && lot.cost > 0) rows.push({ source: "paper", entry: lot.cost / lot.qty, qty: lot.qty, cost: lot.cost });
    if (walletAddr && holding > 0) {
      const mine = liveFills.filter((fill) => fill.tokenId === selId && fill.wallet === walletAddr);
      const avg = averageEntry(mine);
      // Exact when every fill came from the chain; device-logged fills use the price when sent.
      const approx = mine.some((fill) => !("source" in fill));
      if (avg) rows.push({ source: "wallet", entry: avg.entry, qty: holding, cost: avg.entry * holding, approx });
    }
    return rows;
  }, [selId, book.lots, liveFills, walletAddr, holding, paperOn]);

  function swapContext(token: Token, sizeUsd: number): AutoSlippageInput {
    const created = token.created ?? 0;
    return {
      liquidityUsd: token.liquidity || 0,
      sizeUsd,
      change5m: token.change?.m5 ?? 0,
      ageHours: created > 0 ? (Date.now() - created) / 3_600_000 : undefined,
    };
  }

  /** Settings > Trading "Ask before big buys": resolves true when the buy is under the limit or gets a second yes. */
  function confirmBigBuy(symbol: string, amount: string, usd: number): Promise<boolean> {
    const limit = readDeskPrefs().bigBuyUsd;
    if (!limit || (usd > 0 && usd <= limit)) return Promise.resolve(true);
    return new Promise((resolve) => {
      toast(`Buy ${amount} of ${symbol}?`, {
        description: usd > 0 ? `That's ${money(usd)}, over your ${money(limit)} limit.` : "The SOL price hasn't loaded, so this can't be checked against your limit.",
        duration: 30_000,
        action: { label: "Buy anyway", onClick: () => resolve(true) },
        cancel: { label: "Cancel", onClick: () => resolve(false) },
        onDismiss: () => resolve(false),
        onAutoClose: () => resolve(false),
      });
    });
  }

  /**
   * Runs one real swap with a status card on the ticket and one toast that follows it: best price,
   * approve in wallet, send, confirm. A failure says what went wrong in plain words and, when a
   * retry would help, offers it with more slippage or a faster priority for that one swap.
   */
  async function runSwap(spec: SwapSpec, override: SwapOptions = {}, agreed = false): Promise<SwapOutcome> {
    const outcome = await runSwapOnce(spec, override, agreed);
    await spec.onEnd?.(outcome);
    return outcome;
  }

  async function runSwapOnce(spec: SwapSpec, override: SwapOptions, agreed: boolean): Promise<SwapOutcome> {
    const paused = walletPauseMessage();
    if (paused) {
      toast(paused);
      return null;
    }
    const owner = walletAddr;
    if (!owner) {
      toast("Connect a wallet first");
      return null;
    }
    if (spec.side === "buy" && !agreed && !(await confirmBigBuy(spec.token.symbol, spec.amount, spec.sizeUsd))) return null;
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const verb = spec.side === "buy" ? "Buy" : "Sell";
    const base: SwapRun = { id, side: spec.side, symbol: spec.token.symbol, tokenId: spec.token.id, amount: spec.amount, stage: "quote", startedAt: Date.now() };
    const patch = (next: Partial<SwapRun>) => setSwapRun((cur) => (cur && cur.id === id ? { ...cur, ...next } : cur));
    const toastId = `swap-${id}`;
    const solscan = (signature: string) => ({
      label: "Solscan",
      onClick: () => window.open(`https://solscan.io/tx/${signature}`, "_blank", "noopener,noreferrer"),
    });
    setSwapRun(base);
    swapRetry.current = (opts) => void runSwap(spec, opts, true);
    let last: SwapRun["stage"] = "quote";
    const stageText: Record<string, string> = {
      quote: `${verb} ${spec.token.symbol}: finding the best price…`,
      sign: `${verb} ${spec.token.symbol}: approve it in your wallet`,
      send: `${verb} ${spec.token.symbol}: sending to Solana…`,
      confirm: `${verb} ${spec.token.symbol}: waiting for Solana to confirm…`,
    };
    toast.loading(stageText.quote, { id: toastId });
    setSwapBusy(true);
    let result: SwapResult | null = null;
    try {
      result = await spec.send({
        ...override,
        context: swapContext(spec.token, spec.sizeUsd),
        onStage: (stage) => {
          last = stage;
          patch({ stage });
          if (stageText[stage]) toast.loading(stageText[stage], { id: toastId });
        },
      });
    } catch (err) {
      result = { ok: false, reason: "", error: explainSwapError(last === "quote" ? "quote" : "send", err), stage: last === "quote" ? "quote" : "send" };
    } finally {
      setSwapBusy(false);
    }
    if (!result) {
      // The desk stopped it before sending (nothing to sell, no price): the toast already said why.
      toast.dismiss(toastId);
      setSwapRun((cur) => (cur && cur.id === id ? null : cur));
      return null;
    }
    if (!result.ok) {
      const failedAt = result.stage === "quote" || result.stage === "build" || result.stage === "wallet" ? "quote" : result.stage === "sign" ? "sign" : "send";
      patch({ stage: "failed", failedAt, error: result.error, slippageBps: result.slippageBps, priority: override.priority ?? priority, endedAt: Date.now() });
      if (result.error.fix === "none" && /cancelled/i.test(result.error.title)) toast(result.error.title, { id: toastId, description: result.error.detail });
      else if (result.reason === "no-wallet") toast.error("Connect a wallet first", { id: toastId });
      else toast.error(result.error.title, { id: toastId, description: result.error.detail });
      return null;
    }
    const sent = result;
    patch({ stage: "confirm", signature: sent.signature, slippageBps: sent.slippageBps, priority: sent.priority, feeTaken: sent.feeTaken });
    toast.loading(stageText.confirm, { id: toastId, action: solscan(sent.signature) });
    const outcome = await watchSignature(sent.signature, { lastValidBlockHeight: sent.lastValidBlockHeight });
    void refreshWallet();
    if (outcome.state === "confirmed") {
      const solUsd = solPx || majors.find((major) => major.symbol === "SOL")?.price || 0;
      const fill = await swapFill(sent.signature, owner, spec.token.address);
      let got = "";
      let usd = spec.sizeUsd;
      if (fill && fill.token !== 0) {
        const solMoved = Math.abs(fill.sol);
        got = spec.side === "buy"
          ? `Got ${compactAmount(fill.token)} ${spec.token.symbol} for ${solMoved.toFixed(4)} SOL.`
          : `Sold ${compactAmount(-fill.token)} ${spec.token.symbol} for ${solMoved.toFixed(4)} SOL.`;
        if (solUsd > 0 && solMoved > 0) usd = solMoved * solUsd;
      } else if (sent.quote) {
        got = spec.side === "buy" ? `About ${compactAmount(sent.quote.out)} ${spec.token.symbol}.` : `About ${sent.quote.out.toFixed(4)} SOL.`;
      }
      noteLiveFill(spec.token, spec.side, usd, sent.signature, { feeTaken: sent.feeTaken, networkFeeSol: fill?.networkFee, solUsd });
      patch({ stage: "done", got, endedAt: Date.now() });
      toast.success(`${verb} confirmed`, { id: toastId, description: got || shortAddr(sent.signature), action: solscan(sent.signature) });
      return { signature: sent.signature, state: "confirmed" };
    }
    if (outcome.state === "failed") {
      const error = explainSwapError("chain", outcome.err, { slippageBps: sent.slippageBps });
      patch({ stage: "failed", failedAt: "confirm", error, endedAt: Date.now() });
      toast.error(error.title, { id: toastId, description: error.detail, action: solscan(sent.signature) });
      return { signature: sent.signature, state: "failed" };
    }
    if (outcome.state === "expired") {
      patch({ stage: "expired", failedAt: "confirm", error: explainSwapError("send", "block height exceeded"), endedAt: Date.now() });
      toast.error(`${verb} expired before it landed`, { id: toastId, description: "Nothing was swapped. A faster priority fee helps when Solana is busy." });
      return { signature: sent.signature, state: "expired" };
    }
    // Still unknown: keep the fill on the chart in case it landed; the chain history fixes it later.
    noteLiveFill(spec.token, spec.side, spec.sizeUsd, sent.signature, { feeTaken: sent.feeTaken });
    patch({ stage: "unknown", failedAt: "confirm", endedAt: Date.now() });
    toast(`${verb} not confirmed yet`, { id: toastId, description: "It may still land. Check Solscan before trying again.", action: solscan(sent.signature) });
    return { signature: sent.signature, state: "unknown" };
  }

  function retrySwap() {
    const run = swapRun;
    const again = swapRetry.current;
    if (!run || !again) return;
    const fix = run.error?.fix ?? (run.stage === "expired" ? "priority" : "retry");
    if (fix === "slippage") again({ slippageBps: nextSlippage(run.slippageBps ?? 300), priority: run.priority });
    else if (fix === "priority") again({ priority: nextPriority(run.priority ?? priority), slippageBps: run.slippageBps });
    else again({});
  }

  async function tradeLiveSol(token: Token, solAmount: number) {
    if (!walletAddr) {
      toast("Connect a wallet first");
      return;
    }
    if (!(solAmount > 0)) return;
    if (token.chain !== "solana") {
      // SOL can't buy an EVM coin. Open the coin, where the ticket swaps with an EVM wallet.
      toast(`${token.symbol} is on ${chainLabel(token.chain)}`, { description: "Open the coin to buy it with an EVM wallet, or use Paper." });
      setSelected(token);
      return;
    }
    const solUsd = solPx || majors.find((major) => major.symbol === "SOL")?.price || 0;
    const addr = walletAddr;
    await runSwap({
      token,
      side: "buy",
      amount: `${Number(solAmount.toFixed(4))} SOL`,
      sizeUsd: solAmount * solUsd,
      send: (opts) => jupiterBuySol(token.address, solAmount, addr, opts),
    });
  }

  async function tradeLive(token: Token, side: "buy" | "sell", usd: number) {
    if (!walletAddr) {
      toast("Connect a wallet first");
      return;
    }
    if (!(usd > 0)) return;
    const sol = solPx || majors.find((major) => major.symbol === "SOL")?.price || 0;
    const addr = walletAddr;
    if (side === "buy") {
      await runSwap({
        token,
        side: "buy",
        amount: sol > 0 ? `${Number((usd / sol).toFixed(4))} SOL` : money(usd),
        sizeUsd: usd,
        send: (opts) => jupiterBuy(token.address, usd, sol, addr, opts),
      });
      return;
    }
    await runSwap({
      token,
      side: "sell",
      amount: token.price > 0 && holding > 0 ? (usd / token.price >= holding * 0.999 ? "the whole bag" : `${Math.round(Math.min(1, usd / token.price / holding) * 100)}% of the bag`) : money(usd),
      sizeUsd: usd,
      send: async (opts) => {
        // Re-read the bag every attempt, so a retry never sells more than is there.
        const held = await tokenHolding(addr, token.address);
        if (!(held.ui > 0) || held.raw === "0") {
          toast("No tokens in this wallet to sell");
          return null;
        }
        if (!(token.price > 0)) {
          toast("No price yet for this coin");
          return null;
        }
        // Selling the whole bag uses the exact on-chain amount; rebuilding it from a float left dust.
        const wantsAll = usd / token.price >= held.ui * 0.999;
        const raw = wantsAll ? held.raw : uiToRaw(Math.min(held.ui, usd / token.price), held.decimals);
        if (raw === "0") {
          toast("That sell size is too small");
          return null;
        }
        const capped = BigInt(raw) > BigInt(held.raw) ? held.raw : raw;
        return jupiterSell(token.address, capped, addr, opts);
      },
    });
  }

  /** Ticket quote before signing: buy = SOL amount, sell = percent of the bag. */
  async function previewTrade(token: Token, side: "buy" | "sell", amount: number, signal: AbortSignal) {
    const solUsd = solPx || majors.find((major) => major.symbol === "SOL")?.price || 0;
    if (side === "buy") {
      const lamports = Math.floor(amount * 1e9);
      return previewSwap(SOL_MINT, token.address, String(lamports), swapContext(token, amount * solUsd), signal);
    }
    if (!walletAddr) return null;
    const held = await tokenHolding(walletAddr, token.address).catch(() => null);
    if (!held || held.raw === "0" || signal.aborted) return null;
    const share = Math.min(1, amount / 100);
    const raw = share >= 0.999 ? held.raw : ((BigInt(held.raw) * BigInt(Math.round(share * 10_000))) / 10_000n).toString();
    return previewSwap(token.address, SOL_MINT, raw, swapContext(token, held.ui * share * token.price), signal);
  }

  async function tradeSwap(token: Token, usd: number) {
    await tradeLive(token, "buy", usd);
  }

  const solUsdNow = () => solPx || majors.find((major) => major.symbol === "SOL")?.price || 0;

  /** Sell a share of what the wallet holds right now. */
  function sellShare(token: Token, fraction: number, sizeUsd: number) {
    const addr = walletAddr;
    if (!addr) return Promise.resolve(null);
    return runSwap({
      token,
      side: "sell",
      amount: fraction >= 0.995 ? "the whole bag" : `${Math.round(fraction * 100)}% of the bag`,
      sizeUsd,
      send: async (opts) => {
        const held = await tokenHolding(addr, token.address);
        const raw = sellRaw(held.raw, fraction);
        if (raw === "0") {
          toast("No tokens in this wallet to sell");
          return null;
        }
        return jupiterSell(token.address, raw, addr, opts);
      },
    });
  }

  /** One order of a Fast DCA run (Pro). A wallet that says no pauses the run, so it never nags. */
  async function dcaTurn(run: DcaRun, token: Token): Promise<TurnResult> {
    const { side, fill, size } = run.plan;
    const fraction = side === "sell" ? sellSlice(run.plan, run.filled, run.total) : 0;
    if (fill === "paper") {
      if (side === "buy") return tradeBuy(token, size, "quick") ? { ok: true } : { ok: false, reason: "the paper buy didn't go through", pause: true };
      if (!((bookRef.current.lots.find((lot) => lot.tokenId === token.id)?.qty ?? 0) > 0)) return { ok: false, reason: "nothing left to sell", pause: true };
      tradeSell(token.id, fraction, token.price);
      return { ok: true };
    }
    if (!walletAddr) return { ok: false, reason: "no wallet connected", pause: true };
    if (swapBusy) return { ok: false, reason: "another swap was still going" };
    const addr = walletAddr;
    const outcome =
      side === "buy"
        ? await runSwap({ token, side, amount: `${size} SOL`, sizeUsd: size * solUsdNow(), send: (opts) => jupiterBuySol(token.address, size, addr, opts) })
        : await sellShare(token, fraction, selected?.id === token.id ? holding * fraction * token.price : 0);
    if (outcome?.state === "confirmed") return { ok: true };
    return { ok: false, reason: outcome?.state === "unknown" ? "Solana hasn't confirmed it, so check it first" : "the swap didn't go through", pause: true };
  }
  const fastDca = useFastDca(dcaTurn);

  /** Take profits and a stop loss placed together (Pro), after buying `size` when it's above 0. */
  async function placeBracket(token: Token, fill: ProFill, bracket: Bracket, size: number, entry: number): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (!me) return { ok: false, reason: "Sign in to set exits" };
    let from = entry;
    let trailFrom = token.price;
    if (fill === "wallet") {
      const addr = walletAddr;
      if (!addr) return { ok: false, reason: "Connect a wallet first" };
      if (size > 0) {
        const outcome = await runSwap({ token, side: "buy", amount: `${size} SOL`, sizeUsd: size * solUsdNow(), send: (opts) => jupiterBuySol(token.address, size, addr, opts) });
        if (outcome?.state === "unknown") return { ok: false, reason: "No exits were set, because Solana hasn't confirmed the buy yet. Check it landed, then set them under On what I hold." };
        if (outcome?.state !== "confirmed") return { ok: false, reason: "" };
      }
      const legs = bracketLegs(bracket, from, true);
      const result = await walletOrders.place(
        legs.map((leg) => ({ wallet: addr, mint: token.address, symbol: token.symbol, side: "sell" as const, kind: leg.kind, metric: "price" as const, target: leg.price, seenPrice: trailFrom, seenMcap: token.marketCap, trailPct: leg.trailPct, sol: 0, fraction: leg.fraction, stop: null, expiresDays: 90, source: "ticket" as const })),
      );
      if (!result.ok) return { ok: false, reason: size > 0 ? `You bought ${token.symbol}, but its exits weren't set: ${result.reason}` : result.reason };
      toast(`${legs.length} exit${legs.length === 1 ? "" : "s"} set on ${token.symbol}`, { description: "You'll get an alert to approve each sell when it hits." });
      return { ok: true };
    }
    if (size > 0) {
      const isNew = !bookRef.current.lots.some((lot) => lot.tokenId === token.id && lot.qty > 0);
      const synced = new Promise<void>((done) => {
        syncWaiters.current.push(done);
        window.setTimeout(done, 8_000);
      });
      if (!tradeBuy(token, size, "quick")) return { ok: false, reason: "" };
      // The bracket replaces the automatic stop from Settings; both would sell the same bag.
      if (isNew) persistBook(setStops(bookRef.current, token.id, null, null));
      await synced;
      from = trailFrom = token.price;
    }
    const legs = bracketLegs(bracket, from, false);
    let placed = 0;
    for (const leg of legs) {
      const order = { side: "sell" as const, kind: leg.kind, metric: "price" as const, target: leg.price, usd: 0, fraction: leg.fraction, stop: null, trailPct: leg.trailPct, expiresDays: 90, chain: token.chain, address: token.address, symbol: token.symbol, seenPrice: trailFrom, seenMcap: token.marketCap };
      let result = await paperOrders.place(order);
      if (!result.ok && size > 0 && placed === 0) {
        // The buy may still be on its way to the server.
        await new Promise((done) => window.setTimeout(done, 2_500));
        result = await paperOrders.place(order);
      }
      if (!result.ok) return { ok: false, reason: `${placed} of ${legs.length} exits set. ${result.reason}` };
      placed += 1;
    }
    toast(`${placed} exit${placed === 1 ? "" : "s"} set on ${token.symbol}`, { description: "They fill by themselves on paper." });
    return { ok: true };
  }

  /** The Buy button on a Pro feed card: opens nothing, buys at the quick size with a fresh price. */
  async function quickBuyCoin(coin: RailCoin) {
    const token = await loadTokenLive(coin.chain, coin.address).catch(() => null);
    if (!token || !(token.price > 0)) return void toast(`${coin.symbol} has no live market right now`);
    if (pro.fill === "wallet") {
      if (!walletAddr) return void toast("Connect a wallet first, or switch the trade panel to Paper.");
      if (swapBusy) return void toast("Another swap is still going");
      await tradeLiveSol(token, pro.quickSol);
    } else tradeBuy(token, pro.quickUsd, "quick");
  }

  function tokenFromPrint(print: Print): Token {
    return (
      tokens.find((token) => token.address === print.address) ?? {
        id: `${print.chain}:${print.address}`,
        chain: print.chain,
        address: print.address,
        pair: print.pair,
        symbol: print.symbol,
        name: print.name,
        price: print.price,
        change: { m5: 0, h1: 0, h6: 0, h24: 0 },
        volume: 0,
        liquidity: print.liquidity,
        marketCap: print.marketCap,
        url: "",
        dex: "",
        buys24: 0,
        sells24: 0,
        buys5: 0,
        sells5: 0,
      }
    );
  }

  const walletActions: WalletActions = {
    wallets,
    active: walletAddr,
    sol: solBal,
    linked,
    sync: saved.sync,
    signedIn: me != null,
    onRetrySync: () => void saved.retry(),
    onConnect: (kind: WalletKind, name: string) => connectAndSave(kind, name),
    onSelect: setWalletAddr,
    onAdd: async (address, label) => {
      const result = await saved.addWallet(address, label, "paste");
      if (result.ok) setWalletAddr(result.address);
      return result;
    },
    onRename: saved.renameWallet,
    onRemove: (address) => void removeWallet(address),
    onDisconnect: async () => {
      await disconnectWallet();
      setLinked(null);
      toast("Browser wallet disconnected. The saved address stays.");
    },
    onRefresh: () => void refreshWallet(),
  };


  if (me?.banned) {
    return (
      <div className="grid h-dvh place-items-center bg-bg px-6 text-center text-fg">
        <div className="max-w-sm">
          <h1 className="font-display text-3xl font-bold tracking-[-0.03em]">This account is suspended</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            An admin turned off this profile. The terminal and profile edits stay closed until that changes.
          </p>
        </div>
      </div>
    );
  }

  const cards = prefs.coinView === "cards";
  const hiddenColumns = new Set<CoinColumn>(prefs.hiddenColumns);
  const columnVars = Object.fromEntries((Object.keys(COLUMN_WIDTHS) as CoinColumn[]).map((id) => [`--c-${id}`, hiddenColumns.has(id) ? "0px" : COLUMN_WIDTHS[id]])) as CSSProperties;
  const headProps = { sort, up: sortUp, onSort: sortBy };

  function renderDeskPanel(id: string): ReactNode {
    switch (id) {
      case "hot":
        return (
          <>
            <PanelHead
              title="Hot"
              extra={
                <span className="inline-flex items-center gap-1.5 rounded-full bg-up/10 px-2 py-0.5 text-[0.6875rem] font-semibold text-up">
                  <span className="size-1.5 animate-pulse rounded-full bg-up" />
                  Live
                </span>
              }
            />
            <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-2 overflow-y-auto px-3 pb-3">
              {loading && movers.length === 0
                ? Array.from({ length: 6 }).map((_, index) => (
                    <div key={index} className="h-[4.5rem] animate-pulse rounded-xl bg-raise" />
                  ))
                : movers.map((token) => {
                    const move = dollarMove(token, "h24");
                    return (
                      <div
                        key={token.id}
                        className="relative flex min-w-0 flex-col gap-2 rounded-xl border border-line/60 bg-raise p-2.5 text-left hover:border-line hover:bg-chip"
                      >
                        <RowButton
                          label={`${token.symbol}, ${move >= 0 ? "up" : "down"} ${money(Math.abs(move))} today. Open chart`}
                          onClick={() => setSelected(token)}
                          className="rounded-xl"
                        />
                        <span className="flex min-w-0 items-center gap-2">
                          <Mark token={token} className="size-7" />
                          <span className="truncate text-[0.8125rem] font-semibold">{token.symbol}</span>
                        </span>
                        <span className="flex min-w-0 items-center justify-between gap-1">
                          <span className={cn("truncate text-[0.8125rem] font-semibold tabular-nums", move >= 0 ? "text-up" : "text-down")}>
                            {move >= 0 ? "+" : ""}
                            {money(move)}
                          </span>
                          <SafetyBadge token={token} compact className="relative z-10" />
                        </span>
                      </div>
                    );
                  })}
            </div>
          </>
        );
      case "traders":
        return (
          <>
            <ContestStrip contest={contest.contest} onOpen={() => setView("contest")} />
            <TraderBoard
              board={leaders.board}
              range={leaders.range}
              onRange={leaders.setRange}
              loading={leaders.loading}
              error={leaders.error}
              followed={followed}
              followOnly={followOnly}
              onFollowOnly={() => setFollowOnly((on) => !on)}
              onOpen={setTrader}
              onFollow={(id) => setFollowed((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))}
              onWallet={(address) => {
                setWalletOpen(address);
                setView("wallets");
              }}
            />
          </>
        );
      case "tokens":
        return (
          <>

            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-line px-2 py-2 sm:flex-wrap">
              {FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  aria-pressed={filter === item.id}
                  className={cn(
                    "h-8 shrink-0 rounded-full px-3 text-xs font-medium",
                    filter === item.id ? "bg-hot text-bg shadow-sm" : "text-muted hover:bg-raise hover:text-fg",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className={cn("flex flex-wrap items-center gap-1.5 border-b border-line px-2 py-2", filter === "launches" && "hidden")}>
              <div role="group" aria-label="Change window" className="flex items-center rounded-full bg-raise p-0.5">
              {WINDOWS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setWindowKey(item.id)}
                  aria-pressed={windowKey === item.id}
                  aria-label={`Change over ${item.label}`}
                  className={cn(
                    "h-6 rounded-full px-2.5 text-[0.6875rem] font-medium tabular-nums",
                    windowKey === item.id ? "bg-chip text-fg shadow-sm" : "text-faint hover:text-fg",
                  )}
                >
                  {item.label}
                </button>
              ))}
              </div>
              <select
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value as CoinSort);
                  setSortUp(false);
                }}
                aria-label="Sort by"
                className="ml-auto h-7 rounded-full border border-line bg-raise px-2.5 text-xs text-fg outline-none hover:border-faint"
              >
                {SORTS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id === "default" ? "Sort" : item.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => savePrefs({ coinView: cards ? "table" : "cards" })}
                aria-label={cards ? "Show coins as a list" : "Show coins as cards"}
                title={cards ? "Show as a list" : "Show as cards"}
                className="tap grid size-7 shrink-0 place-items-center rounded-full border border-line bg-raise text-muted hover:border-faint hover:text-fg"
              >
                {cards ? <List aria-hidden className="size-3.5" /> : <LayoutGrid aria-hidden className="size-3.5" />}
              </button>
              {/* Phones: chain, market cap range and saved views fold behind one button so the list gets the screen. */}
              <button
                type="button"
                onClick={() => setMoreFilters((open) => !open)}
                aria-expanded={moreFilters}
                aria-controls="coin-more-filters"
                className={cn(
                  "h-7 rounded-full border px-2.5 text-xs font-medium sm:hidden",
                  moreFilters || chain !== "all" || mcMin || mcMax ? "border-hot/60 text-fg" : "border-line text-muted",
                )}
              >
                Filters{[chain !== "all", Boolean(mcMin), Boolean(mcMax)].filter(Boolean).length ? ` · ${[chain !== "all", Boolean(mcMin), Boolean(mcMax)].filter(Boolean).length}` : ""}
              </button>
              <div id="coin-more-filters" className={cn("items-center gap-1.5 max-sm:basis-full sm:contents", moreFilters ? "flex" : "hidden sm:contents")}>
              <select
                value={chain}
                onChange={(event) => pickChain(event.target.value)}
                aria-label="Chain"
                className="h-7 rounded-full border border-line bg-raise px-2.5 text-xs text-fg outline-none hover:border-faint"
              >
                {chains.map((item) => (
                  <option key={item} value={item}>
                    {item === "all" ? "All chains" : chainLabel(item)}
                  </option>
                ))}
              </select>
              <input
                value={mcMin}
                onChange={(event) => setMcMin(event.target.value.slice(0, 12))}
                onBlur={() => localStorage.setItem("mt-mc-min", mcMin)}
                placeholder="Min MC"
                aria-label="Minimum market cap, like 50k or 1.2m"
                inputMode="decimal"
                className="h-7 w-20 rounded-full border border-line bg-raise px-2.5 text-xs outline-none placeholder:text-faint hover:border-faint"
              />
              <input
                value={mcMax}
                onChange={(event) => setMcMax(event.target.value.slice(0, 12))}
                onBlur={() => localStorage.setItem("mt-mc-max", mcMax)}
                placeholder="Max MC"
                aria-label="Maximum market cap, like 2b"
                inputMode="decimal"
                className="h-7 w-20 rounded-full border border-line bg-raise px-2.5 text-xs outline-none placeholder:text-faint hover:border-faint"
              />
              </div>
            </div>
            <div className={cn("flex flex-wrap items-center gap-1.5 border-b border-line px-2 py-2", filter === "launches" && "hidden", !moreFilters && "max-sm:hidden")}>
              <input
                value={viewName}
                onChange={(event) => setViewName(event.target.value)}
                placeholder="Save this view"
                aria-label="Name for this view"
                className="h-7 w-32 rounded-full border border-line bg-raise px-3 text-xs outline-none placeholder:text-faint hover:border-faint"
              />
              <button type="button" onClick={saveView} className="h-7 rounded-full bg-chip px-3 text-xs font-medium text-fg hover:bg-line">
                Save
              </button>
              {views.map((item) => (
                <span key={item.name} className="flex h-7 items-center rounded-full border border-line text-xs text-muted">
                  <button type="button" onClick={() => applyView(item)} className="h-full rounded-l-full pl-2.5 pr-1 hover:bg-raise hover:text-fg">
                    {item.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => setViews((current) => current.filter((row) => row.name !== item.name))}
                    aria-label={`Delete saved view ${item.name}`}
                    className="grid h-full w-6 place-items-center rounded-r-full text-faint hover:bg-raise hover:text-fg"
                  >
                    <X aria-hidden className="size-3" />
                  </button>
                </span>
              ))}
            </div>
            {filter === "made" ? (
              <div className="flex items-center justify-between gap-3 border-b border-line px-3 py-2.5 text-xs text-muted">
                <span>Pretend coins people made here. Trade them with paper dollars.</span>
                <button type="button" onClick={() => setView("create")} className="h-8 shrink-0 rounded-full bg-hot px-3 font-semibold text-bg">
                  Create one
                </button>
              </div>
            ) : null}
            {filter === "perps" || filter === "pulse" || filter === "launches" || cards ? null : (
            <div className="@container" style={columnVars}>
              <div role="group" aria-label="Sort coins by column" className={cn("grid items-center border-b border-line/60 px-3 py-1.5", COIN_COLUMNS)}>
                <span className="eyebrow">Token</span>
                <SortHead id="volume" label="Volume" className="hidden sm:@lg:flex" hidden={hiddenColumns.has("volume")} {...headProps} />
                <SortHead id="liq" label="Liq" name="liquidity" className="hidden sm:@lg:flex" hidden={hiddenColumns.has("liquidity")} {...headProps} />
                <SortHead id="buys" label="Buys" name="buy share" className="hidden sm:@2xl:flex" hidden={hiddenColumns.has("buys")} {...headProps} />
                <SortHead id="age" label="Age" name="newest" className="hidden sm:@2xl:flex" hidden={hiddenColumns.has("age")} {...headProps} />
                <span className="eyebrow hidden text-right sm:@md:block">{hiddenColumns.has("copy") ? null : "Copy"}</span>
                <SortHead id="mcap" label="MCap" more="/Vol" name="market cap" {...headProps} />
                <SortHead id="move" label={WINDOWS.find((item) => item.id === windowKey)?.label ?? ""} name={`change over ${windowKey}`} {...headProps} />
              </div>
            </div>
            )}
            <div data-tour-target="coins" style={columnVars} className="@container min-h-0 flex-1 overflow-y-auto">
              {filter === "perps" ? (
                perps.length === 0 ? (
                  <p className="px-4 py-10 text-center text-sm text-muted">{perpsFailed ? "Perp prices aren't answering right now. Trying again every minute." : "Loading perps…"}</p>
                ) : (
                  perps.map((row) => (
                    <div key={row.symbol} className="flex items-center gap-3 border-b border-line/50 px-3 py-3">
                      <span style={tint(row.symbol)} className="grid size-8 place-items-center rounded-full bg-chip text-[0.625rem] font-semibold ring-1 ring-inset ring-fg/10">{row.symbol}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{row.symbol}</span>
                        <span className="block text-xs text-faint">{row.name}</span>
                      </span>
                      <span className="text-sm tabular-nums">{price(row.price)}</span>
                      <span className={cn("w-16 text-right text-sm font-medium tabular-nums", row.change >= 0 ? "text-up" : "text-down")}>
                        {pct(row.change)}
                      </span>
                    </div>
                  ))
                )
              ) : filter === "launches" ? (
                <LaunchFeed
                  header={<SniperBar sniper={sniper} signedIn={me != null} onOpen={() => setSniperOpen(true)} />}
                  active={view === "discover"}
                  onPick={setSelected}
                  paperOn={paperOn}
                  paperSizes={quickUsd}
                  walletConnected={Boolean(walletAddr)}
                  walletBusy={swapBusy}
                  onPaperBuy={(token, usd) => tradeBuy(token, usd, "quick")}
                  onWalletBuy={(token, sol) => void tradeLiveSol(token, sol)}
                />
              ) : filter === "pulse" ? (
                <PulseBoard tokens={tokens.filter((token) => chain === "all" || token.chain === chain)} onPick={setSelected} />
              ) : (loading && tokens.length === 0 && filter !== "made") || (filter === "made" && (made.state === "idle" || made.state === "loading")) ? (
                <CoinRowsSkeleton />
              ) : filter === "made" && visible.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-faint">
                  {made.state === "error" ? "Couldn't load created coins. Trying again." : made.list.length ? "Nothing in this filter." : "No coins yet. Make the first one."}
                </p>
              ) : error && tokens.length === 0 && filter !== "made" ? (
                <p className="px-4 py-10 text-center text-sm text-down">{error}</p>
              ) : visible.length === 0 ? (
                <EmptyCoins
                  watch={filter === "watch" && watch.length === 0}
                  narrowed={chain !== "all" || Boolean(mcMin) || Boolean(mcMax)}
                  onClear={() => {
                    pickChain("all");
                    setRange("", "");
                  }}
                />
              ) : cards ? (
                <CoinCards tokens={visible} window={windowKey} starred={watch} onPick={setSelected} onStar={toggleWatch} badge={(token) => (isPaperToken(token) ? null : <SafetyBadge token={token} compact />)} />
              ) : (
                visible.map((token) => {
                  const change = changeOf(token, windowKey);
                  const hot = token.change.h24 > 40 || token.volume > 1_000_000;
                  const starred = watch.includes(token.id);
                  return (
                    <div
                      key={token.id}
                      className={cn("coin-row group relative grid w-full items-center border-b border-line/50 px-3 text-left hover:bg-raise", COIN_COLUMNS)}
                    >
                      <RowButton label={`${token.symbol}, ${token.name}. ${price(token.price)}, ${pct(change)}. Open chart`} onClick={() => setSelected(token)} onIntent={() => prefetchCandles(token)} />
                      <span className="flex min-w-0 items-center gap-2">
                        <button
                          type="button"
                          aria-label={starred ? `Unstar ${token.symbol}` : `Star ${token.symbol}`}
                          aria-pressed={starred}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleWatch(token);
                          }}
                          className={cn("tap relative z-10 -ml-1 grid size-7 shrink-0 place-items-center rounded-full text-faint hover:bg-chip hover:text-hot", starred && "text-hot")}
                        >
                          <Star aria-hidden className="size-3.5" fill={starred ? "currentColor" : "none"} />
                        </button>
                        <Mark token={token} className="size-8" />
                        <span className="min-w-0">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="min-w-[2.25rem] truncate text-sm font-semibold tracking-tight">{token.symbol}</span>
                            {hot ? (
                              // A lime dot on phones and narrow panels so the ticker keeps its room; the full pill when there is space.
                              <span className="size-1.5 shrink-0 rounded-full bg-hot sm:@lg:size-auto sm:@lg:bg-hot/15 sm:@lg:px-1.5 sm:@lg:py-px sm:@lg:text-[0.625rem] sm:@lg:font-semibold sm:@lg:uppercase sm:@lg:tracking-wide sm:@lg:text-hot">
                                <span className="sr-only sm:@lg:not-sr-only">Hot</span>
                              </span>
                            ) : null}
                            {isPaperToken(token) ? null : <SafetyBadge token={token} compact="phone" className="relative z-10" />}
                          </span>
                          <span className="flex min-w-0 items-center gap-1 text-xs text-faint">
                            <ChainChip chain={token.chain} />
                            <span className="truncate">{token.name}</span>
                            {filter === "new" && token.created ? <span className="shrink-0 sm:@2xl:hidden">· {ago(token.created)}</span> : null}
                          </span>
                        </span>
                      </span>
                      <span className="hidden text-right text-xs tabular-nums text-muted sm:@lg:block">{hiddenColumns.has("volume") ? null : money(token.volume)}</span>
                      <span className="hidden text-right text-xs tabular-nums text-muted sm:@lg:block">{hiddenColumns.has("liquidity") ? null : token.liquidity > 0 ? money(token.liquidity) : "—"}</span>
                      <span className="hidden justify-end sm:@2xl:flex">
                        {hiddenColumns.has("buys") ? null : <BuyShare buys={token.buys24} sells={token.sells24} />}
                      </span>
                      <span className="hidden whitespace-nowrap text-right text-xs tabular-nums text-faint sm:@2xl:block">{hiddenColumns.has("age") ? null : token.created ? ago(token.created).replace(" ago", "") : "—"}</span>
                      <span className="hidden text-right sm:@md:block">
                        {hiddenColumns.has("copy") || isPaperToken(token) ? null : (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            copyCa(token.address);
                          }}
                          aria-label={`Copy CA (contract address) of ${token.symbol}`}
                          className="relative z-10 inline-flex h-6 items-center gap-1 rounded-full border border-line px-2 text-[0.6875rem] font-medium text-faint hover:border-faint hover:text-fg"
                        >
                          <Copy aria-hidden className="size-3" />
                          CA
                        </button>
                        )}
                      </span>
                      <span className="text-right text-[0.8125rem] font-semibold tabular-nums">
                        <LiveNumber value={token.marketCap} text={money(token.marketCap)} />
                        <span className="block text-xs font-normal text-faint sm:@lg:hidden">{money(token.volume)}<span className="sr-only"> volume</span></span>
                      </span>
                      <span className={cn("text-right text-[0.8125rem] font-medium tabular-nums", change >= 0 ? "text-up" : "text-down")}>
                        {pct(change)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </>
        );
      case "positions":
        return (
          <WatchlistPanel
            tokens={watchedTokens.list}
            loading={watchedTokens.loading}
            rules={watchAlerts.rules}
            signedIn={me != null}
            mark={(token) => <Mark token={token} className="size-7" />}
            onPick={(token) => setSelected(token)}
            onUnstar={(token) => toggleWatch(token)}
            onBell={(token) => (isPaperToken(token) ? toast("Alerts don't cover coins made on MemeTrack yet") : setAlertFor(token))}
          />
        );
      case "tape":
        return (
          <TradeTape
            tokens={tokens}
            sound={book.sound}
            onToggleSound={() => setBook((current) => ({ ...current, sound: !current.sound }))}
            onPick={(print) => setSelected(tokenFromPrint(print))}
            onCopy={(print, size) => {
              const token = tokenFromPrint(print);
              if (!paperOn) {
                toast("Turn on paper trade in Settings");
                return;
              }
              tradeBuy(token, size, "copy");
            }}
          />
        );
      case "callouts":
        return (
          <CalloutsFeed
            onPick={(token) => {
              setSelected(token);
              setPane("tokens");
            }}
          />
        );
      case "narratives":
        return (
          <NarrativesPanel
            tokens={tokens}
            focus={narrativeFocus}
            onAlerts={() => {
              try {
                localStorage.setItem("mt-settings-tab", "alerts");
              } catch {
                // Storage blocked: Settings opens on its first tab.
              }
              setView("settings");
            }}
            onPick={(token) => {
              setSelected(token);
              setPane("tokens");
            }}
          />
        );
      case "platforms":
        return (
          <PlatformPanel
            onOpen={setTrader}
            onWallet={(address) => {
              setWalletOpen(address);
              setView("wallets");
            }}
          />
        );
      case "chain":
        return <ChainPanel actions={chainActions} onOpen={() => setView("chain")} />;
      case "heatmap":
        return <HeatmapPanel tokens={deskTokens} onPick={setSelected} />;
      case "movers":
        return <MoversPanel tokens={deskTokens} onPick={setSelected} />;
      case "calendar":
        return (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <PnlCalendar fills={book.fills} liveFills={liveFills} bare />
          </div>
        );
      default:
        return null;
    }
  }

  /** Everything the trade ticket needs to act with the connected wallet. Lite's ticket and Pro's panel share it. */
  const ticketFor = (token: Token): TicketLive => ({
    connected: Boolean(walletAddr),
    sol: solBal,
    solUsd: solPx || majors.find((major) => major.symbol === "SOL")?.price || 0,
    holding,
    busy: swapBusy,
    onConnect: () => {
      const found = availableWallets();
      if (found.length === 0) {
        toast("Install Phantom, Solflare, or Backpack, then open Wallets.");
        return;
      }
      if (found.length > 1) {
        toast("Open Wallets in the header and pick one.");
        return;
      }
      void connectAndSave(found[0].id, found[0].name).catch(() => toast("Wallet connection was cancelled."));
    },
    onTrade: (side, usd) => void tradeLive(token, side, usd),
    onBuySol: (solAmount) => void tradeLiveSol(token, solAmount),
    run: swapRun,
    onRetry: retrySwap,
    onDismiss: () => setSwapRun(null),
    preview: (side, amount, signal) => previewTrade(token, side, amount, signal),
    autoSlippage: (sizeUsd) => autoSlippageBps(swapContext(token, sizeUsd)),
    prefs: { slippage, priority, onSlippage: setSlippage, onPriority: setPriority },
  
  });
  const ordersFor = (token: Token) => (
    <>
        <RecurringList
          className="border-b border-line"
          plans={recurring.plans.filter((plan) => plan.tokenId === token.id)}
          runs={recurring.runs}
          marks={() => token.price}
          onEdit={editRecurring}
        />
        <OrdersList
          token={token}
          paper={paperOrders.orders.filter((order) => order.tokenId === token.id)}
          wallet={walletOrderRows(token)}
          stops={walletStops.filter((stop) => stop.tokenId === token.id && stop.wallet === walletAddr)}
          signedIn={me != null}
          onCancelPaper={(id) => void paperOrders.cancel(id).catch(() => toast("Couldn't cancel. Try again."))}
          onCancelAllPaper={() => void paperOrders.cancelAll(token.id).catch(() => toast("Couldn't cancel. Try again."))}
          onCancelWallet={(key) => void cancelWalletOrder(key)}
          onCancelStop={(id) => saveStops(walletStops.filter((stop) => stop.id !== id))}
          watched={walletOrders.orders.filter((order) => order.tokenId === token.id && (order.wallet === walletAddr || order.status === "triggered"))}
          onCancelWatched={(id) => void walletOrders.cancel(id).catch(() => toast("Couldn't cancel. Try again."))}
          onApproveWatched={(order) => void approveWalletOrder(order)}
        />
    </>
  );
  const modeToggle = <ModeToggle mode={pro.mode} onMode={pickMode} />;
  const proView = proOn && view === "discover";
  const proLot = selected ? book.lots.find((lot) => lot.tokenId === selected.id) : undefined;

  return (
    <div className={cn("has-bottom-nav px-safe flex h-dvh flex-col overflow-hidden bg-bg text-fg", proOn && "pro-mode pro-raw")}>
      <a href="#main" className="skip-link" onClick={() => window.setTimeout(() => document.getElementById("main")?.focus(), 0)}>
        Skip to content
      </a>
      <InstagramSupport
        open={igOpen}
        onDismiss={() => {
          sessionStorage.setItem("mt-ig-seen", "1");
          setIgOpen(false);
        }}
        onFollow={() => {
          localStorage.setItem("mt-ig-support", "1");
          sessionStorage.setItem("mt-ig-seen", "1");
          setIgOpen(false);
        }}
      />
      <header className="relative z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-bg px-3 sm:px-4">
        <div className="flex shrink-0 items-center gap-2.5">
          <LogoMark size={32} className="shrink-0" />
          <h1 className="sr-only text-[0.9375rem] font-semibold tracking-tight sm:not-sr-only">MemeTrack</h1>
          {swapBusy ? (
            <span className="hidden items-center gap-1.5 rounded-full bg-hot/15 px-2 py-0.5 text-[0.6875rem] font-medium text-hot lg:inline-flex">
              <span className="size-1.5 animate-pulse rounded-full bg-hot" />
              Sending…
            </span>
          ) : null}
        </div>
        <div className="relative mx-auto hidden w-full max-w-xl md:block">
          <SearchBox
            inputRef={searchRef}
            query={query}
            setQuery={setQuery}
            open={searchOpen}
            setOpen={setSearchOpen}
            searching={searching}
            hits={hits}
            traders={query.trim().length > 0 ? traderHits : []}
            onToken={(token) => {
              setSelected(token);
              setSearchOpen(false);
            }}
            onTrader={(person) => {
              setTrader(person.id);
              setSearchOpen(false);
            }}
          />
        </div>
        <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-1.5 md:shrink-0">
          <div className="hidden md:block">{modeToggle}</div>
          <button
            type="button"
            onClick={() => setView(view === "paper" ? "discover" : "paper")}
            aria-pressed={view === "paper"}
            aria-keyshortcuts="P"
            aria-label={glanceLabel}
            title={glanceLabel}
            data-tour-target="portfolio"
            className={cn(
              "hidden h-8 items-center whitespace-nowrap rounded-full px-3 text-xs font-semibold tabular-nums sm:flex",
              view === "paper" ? "bg-hot text-bg" : paperOn ? "border border-line bg-raise text-fg hover:bg-chip" : "text-muted hover:bg-raise hover:text-fg",
            )}
          >
            {paperOn ? (
              <>
                <span className="text-faint">Book</span>
                <span className="ml-1.5">{money(glanceNow.equity)}</span>
                {glanceNow.dayPct != null ? (
                  <span className={cn("ml-1.5", pctLabel(glanceNow.dayPct) === "0.0%" ? "text-muted" : glanceNow.dayPct < 0 ? "text-down" : "text-up")}>{pctLabel(glanceNow.dayPct)}</span>
                ) : null}
              </>
            ) : (
              "Portfolio"
            )}
          </button>
          <WalletBar {...walletActions} />
          <button
            type="button"
            aria-label="Command palette"
            aria-keyshortcuts="Control+K Meta+K"
            aria-haspopup="dialog"
            title="Command palette (Ctrl K)"
            onClick={() => setPaletteOpen(true)}
            className="tap hidden size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-raise hover:text-fg sm:grid"
          >
            <Command aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Guides"
            aria-keyshortcuts="?"
            aria-haspopup="dialog"
            title="Guides (?)"
            onClick={() => setGuidesOpen(true)}
            className="tap grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-raise hover:text-fg"
          >
            <CircleHelp aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            aria-label={(() => {
              const unread = notes.filter((note) => !note.read).length;
              return unread ? `Notifications, ${unread} unread` : "Notifications";
            })()}
            aria-expanded={inboxOpen}
            aria-controls="inbox"
            onClick={() => setInboxOpen((open) => !open)}
            className={cn("tap relative grid size-8 shrink-0 place-items-center rounded-full", inboxOpen ? "bg-fg text-bg" : alerts ? "bg-raise text-fg" : "text-muted hover:bg-raise hover:text-fg")}
          >
            <Bell aria-hidden className="size-4" />
            {notes.some((note) => !note.read) ? <span aria-hidden className="absolute right-1 top-1 size-2 rounded-full bg-hot ring-2 ring-bg" /> : null}
          </button>
          <button
            type="button"
            aria-label="Settings"
            aria-pressed={view === "settings"}
            onClick={() => setView(view === "settings" ? "discover" : "settings")}
            className={cn("tap grid size-8 shrink-0 place-items-center rounded-full", view === "settings" ? "bg-hot text-bg" : "text-muted hover:bg-raise hover:text-fg")}
          >
            <Settings aria-hidden className="size-4" />
          </button>
          <div className="acct-chip">
            <UserButton onOpen={() => setView("settings")} />
          </div>
        </div>
      </header>

      {recap.length ? (
        <div className="flex items-center gap-3 border-b border-line bg-hot/10 px-4 py-2 text-xs">
          <span className="shrink-0 font-semibold text-hot">While you were away</span>
          <span className="min-w-0 flex-1 truncate">{recap.join(" · ")}</span>
          <button type="button" className="rounded-full px-2 py-0.5 text-faint hover:bg-raise hover:text-fg" onClick={() => setRecap([])}>
            Dismiss
          </button>
        </div>
      ) : null}

      <ViewTabs
        tabs={tabs}
        active={view}
        onPick={setView}
        badges={{ copy: copyTrading.pending.length }}
        aside={
          prefs.status ? (
            <dl className="hidden shrink-0 items-center gap-4 pr-4 text-xs text-faint xl:flex">
              {walletAddr ? (
                <div className="flex gap-1.5">
                  <dt>Wallet</dt>
                  <dd className="tabular-nums text-muted">{solOk ? `${solBal.toFixed(3)} SOL` : "unavailable"}</dd>
                </div>
              ) : null}
              <div className="flex gap-1.5">
                <dt>SOL</dt>
                <dd className="tabular-nums text-muted">{solPx > 0 ? money(solPx) : "—"}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt>Paper cash</dt>
                <dd className="tabular-nums text-muted">{paperOn ? money(book.cash) : "off"}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt>Swap fee</dt>
                <dd className="tabular-nums text-muted">{PLATFORM_FEE_BPS > 0 ? PLATFORM_FEE_LABEL.replace(" fee", "") : "none"}</dd>
              </div>
            </dl>
          ) : null
        }
      />
      <p role="status" className="sr-only">
        {view === "discover" ? "" : `${viewLabel} open`}
      </p>

      <div role="search" aria-label="Search coins and traders" className={cn("flex items-center gap-2 border-b border-line px-3 py-2.5 md:hidden", view === "discover" ? "" : "hidden")}>
        {modeToggle}
        <SearchBox
          inputRef={phoneSearchRef}
          query={query}
          setQuery={setQuery}
          open={searchOpen}
          setOpen={setSearchOpen}
          searching={searching}
          hits={hits}
          traders={query.trim().length > 0 ? traderHits : []}
          onToken={(token) => {
            setSelected(token);
            setSearchOpen(false);
          }}
          onTrader={(person) => {
            setTrader(person.id);
            setSearchOpen(false);
          }}
        />
      </div>

      <SiteBanner />
      <main id="main" tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
      {view === "settings" ? (
        <SettingsPage
          me={me}
          meReady={meReady}
          onMe={setMe}
          wallet={walletActions}
          theme={theme}
          venue={venue}
          paperOn={paperOn}
          alerts={alerts}
          dnd={dnd}
          slippage={slippage}
          quick={quick}
          quickUsd={quickUsd}
          priority={priority}
          onPaper={setPaperOn}
          onAlerts={setAlerts}
          onDnd={setDnd}
          onSlippage={setSlippage}
          onQuick={setQuick}
          onQuickUsd={setQuickUsd}
          onPriority={setPriority}
          onVenue={setVenue}
          onThemeField={(key, value) => setTheme((current) => ({ ...current, [key]: value }))}
          onThemeReset={() => setTheme(DEFAULT_THEME)}
          onThemeImport={(next) => setTheme(next)}
          onOpenTracker={() => setView("wallets")}
          onClose={() => setView("discover")}
          deskLayout={deskLayout}
          onLegal={setLegal}
          onSignOut={() => void signOut()}
          onStartGuide={startGuide}
          onGuides={() => setGuidesOpen(true)}
          onLearn={() => setView("learn")}
        />
      ) : view === "learn" ? (
        me ? (
          <LearnDesk
            me={me}
            onClose={() => setView("discover")}
            onPaper={(mission) => {
              setPaperOn(true);
              setSelected(null);
              setView("discover");
              setPane("tokens");
              toast("Paper drill", { description: mission, duration: 20_000 });
            }}
            onUsed={(patch) => setMe((current) => (current ? { ...current, ...patch } : current))}
          />
        ) : (
          <LearnSignIn ready={meReady} onClose={() => setView("discover")} />
        )
      ) : view === "copy" ? (
        <CopyDesk
          copy={copyTrading}
          signedIn={me != null}
          walletConnected={walletAddr != null}
          onEdit={(source, rule) => setCopyEdit({ source, rule })}
          onAddWallet={() => setView("wallets")}
          onOpenWallet={(address) => {
            setWalletOpen(address);
            setView("wallets");
          }}
          onOpenTrader={setTrader}
          onOpenCoin={(tokenId) => {
            const known = tokensRef.current.find((item) => item.id === tokenId);
            const [chain, address] = tokenId.split(":");
            if (known) setSelected(known);
            else if (chain && address) setSelected(asToken({ id: tokenId, symbol: "…", name: "Token", address, chain, price: 0, liquidity: 0, marketCap: 0 }));
          }}
          onClose={() => setView("discover")}
        />
      ) : view === "contest" ? (
        <ContestDesk
          contest={contest.contest}
          loading={contest.loading}
          error={contest.error}
          onClose={() => setView("discover")}
          onOpenTrader={setTrader}
        />
      ) : view === "chain" ? (
        <ChainDesk
          actions={chainActions}
          onClose={() => setView("discover")}
          pinned={isShown(deskLayout.layout, "chain")}
          onPin={(shown) => deskLayout.setLayout(setShown(deskLayout.layout, "chain", shown))}
        />
      ) : view === "market" ? (
        <MarketView tokens={deskTokens} loading={loading} onPick={setSelected} />
      ) : view === "callouts" ? (
        <CalloutsView
          tokens={priced}
          starred={watch}
          feed={<CalloutsFeed onPick={setSelected} />}
          onPick={setSelected}
          onStar={toggleWatch}
          onCopy={copyCa}
          onPaperBuy={paperOn ? (token, usd) => tradeBuy(token, usd, "quick") : null}
          sizes={quickUsd}
        />
      ) : view === "compare" ? (
        <CompareView picks={compare.picks} pool={priced} suggestions={compareIdeas} onAdd={(token) => compare.add(token.id)} onRemove={compare.remove} onOpen={setSelected} />
      ) : view === "admin" ? (
        <AdminDesk onClose={() => setView("discover")} />
      ) : view === "paper" ? (
        <PaperDesk
          book={book}
          tokens={priced}
          mission={mission}
          wallet={{ address: walletAddr, sol: solBal, solUsd: solPx }}
          liveFills={liveFills}
          walletHistory={walletHistory}
          walletNames={wallets}
          onOpenCoin={(coin) => openWalletCoin(coin)}
          onOpenWallet={(address) => {
            setWalletOpen(address);
            setView("wallets");
          }}
          onClose={() => setView("discover")}
          paperOn={paperOn}
          onEnablePaper={() => setPaperOn(true)}
          onQuickBuy={() => setQuickBuyOpen(true)}
          onGuides={() => setGuidesOpen(true)}
          onSell={tradeSell}
          onStops={tradeStops}
          orders={
            me
              ? {
                  list: paperOrders.orders,
                  onCancel: (id) => void paperOrders.cancel(id).catch(() => toast("Couldn't cancel. Try again.")),
                  onCancelAll: () => void paperOrders.cancelAll().catch(() => toast("Couldn't cancel. Try again.")),
                  onQuick: (tokenId, kind, move) => void quickOrder(tokenId, kind, move),
                }
              : undefined
          }
          recurring={
            me ? (
              <RecurringList
                className="rounded-2xl border border-line bg-panel"
                plans={recurring.plans}
                runs={recurring.runs}
                marks={markPrice}
                showCoin
                onOpen={openProfileCoin}
                onEdit={editRecurring}
              />
            ) : undefined
          }
          onReset={() => {
            persistBook({
              ...emptyBook(),
              wallets: bookRef.current.wallets,
              copySize: bookRef.current.copySize,
              sound: bookRef.current.sound,
              alerted: bookRef.current.alerted,
              alerts: bookRef.current.alerts,
              liqAlerts: bookRef.current.liqAlerts,
            });
            void paperSync.reset().catch(() => toast("Couldn't reset your leaderboard record. Try again."));
            toast("Paper account reset");
          }}
          journal={journal}
          onJournal={setJournalOn}
          onCopySize={(usd) => setBook((current) => ({ ...current, copySize: Math.min(5000, Math.max(5, usd || 5)) }))}
        />
      ) : view === "create" ? (
        <CreateCoin
          signedIn={me != null}
          wallet={walletAddr}
          paperCash={book.cash}
          fresh={made.list.slice(0, 9)}
          onSignIn={signInForAlerts}
          onOpen={setSelected}
          onCreated={(coin, buyUsd) => {
            made.put(coin, true);
            const token = paperToken(coin);
            setSelected(token);
            toast(`${coin.symbol} is live on paper`, { description: "Anyone on MemeTrack can trade it now." });
            if (buyUsd > 0) {
              setPaperOn(true);
              void tradeMade(token, "buy", buyUsd);
            }
          }}
          onRemoved={made.drop}
          onClose={() => setView("discover")}
        />
      ) : view === "wallets" ? (
        <WalletDesk
          book={book}
          events={walletEvents}
          rules={walletRules}
          signedIn={me != null}
          openAddress={walletOpen}
          onClose={() => setView("discover")}
          onFollow={followTracked}
          onUnfollow={unfollowTracked}
          onRule={setTrackedRule}
          onSettings={() => setView("settings")}
          copying={copyTrading.rules.filter((rule) => rule.sourceKind === "wallet").map((rule) => rule.sourceId)}
          onCopyTrade={(address, label) => openCopyEditor({ kind: "wallet", id: address, label })}
          onPick={openWalletCoin}
        />
      ) : (
      proOn ? (
        <>
        <DeskSwitch desk={pro.desk} onDesk={(desk) => savePro({ desk })} />
        {pro.desk === "perps" ? (
        <PerpsTerminal prefs={pro} onPrefs={savePro} signedIn={me != null} />
        ) : (
        <ProTerminal
          token={selected}
          tokens={deskTokens}
          prefs={pro}
          onPrefs={savePro}
          rug={rug}
          rugLoading={rugLoading}
          starred={selected ? watch.includes(selected.id) : false}
          trades={chartTrades}
          positions={chartPositions}
          orders={selected ? chartOrderLines(selected) : []}
          realized={selected ? book.fills.reduce((sum, fill) => (fill.tokenId === selected.id && fill.side === "sell" ? sum + (fill.pnl ?? 0) : sum), 0) : 0}
          myWallets={myWallets}
          ordersPanel={selected ? ordersFor(selected) : null}
          exec={
            selected
              ? {
                  signedIn: me != null,
                  live: ticketFor(selected),
                  paper: {
                    on: paperOn,
                    cash: book.cash,
                    qty: proLot?.qty ?? 0,
                    avg: proLot && proLot.qty > 0 ? proLot.cost / proLot.qty : 0,
                    onEnable: () => setPaperOn(true),
                    onBuy: (usd) => tradeBuy(selected, usd, "quick"),
                    onSell: (fraction) => tradeSell(selected.id, fraction),
                  },
                  walletAvg: chartPositions.find((row) => row.source === "wallet")?.entry ?? 0,
                  quick,
                  onQuick: setQuick,
                  quickSizes: quickUsd,
                  orders: {
                    onPaper: (input) => placePaperOrder(selected, input),
                    onWallet: (input) => placeWalletOrder(selected, input),
                    onRecurring: (input) => startRecurring(selected, input),
                    onBracket: (fill, bracket, size, entry) => placeBracket(selected, fill, bracket, size, entry),
                  },
                  dca: fastDca,
                  sniper,
                  onSniperDesk: () => setSniperOpen(true),
                }
              : null
          }
          onStar={() => selected && toggleWatch(selected)}
          onCopy={copyCa}
          onOpen={openProfileCoin}
          onOpenToken={setSelected}
          onQuickBuy={(coin) => void quickBuyCoin(coin)}
          onSearch={(text) => {
            setQuery(text);
            setSearchOpen(true);
            focusSearch();
          }}
          onLive={(fresh) => selected && takeLive({ ...selected, ...fresh, marketCap: fresh.marketCap || selected.marketCap, image: selected.image ?? fresh.image, name: selected.name, symbol: selected.symbol })}
          onWallet={(address) => {
            setWalletOpen(address);
            setView("wallets");
          }}
          onPortfolio={() => setView("paper")}
        />
        )}
        </>
      ) : (
      <div className="flex min-h-0 min-w-0 flex-1">
        <LayoutRail api={deskLayout} onCustomize={() => setLayoutOpen(true)} />
        <DeskGrid layout={deskLayout.layout} onLayout={deskLayout.setLayout} pane={pane} render={renderDeskPanel} />
      </div>
      ))}
      </main>

      <footer className={cn("flex h-9 shrink-0 items-center gap-3 border-t border-line text-[0.6875rem]", !prefs.ticker && "max-sm:hidden", proView && "max-lg:hidden")}>
        <div className={cn("min-w-0 flex-1 overflow-hidden", prefs.ticker && "perp-mask")}>
          {(() => {
            if (!prefs.ticker) return null;
            const tape = (perps.length > 0 ? perps : majors).filter((row) => row.price > 0);
            if (tape.length === 0) return <span className="pl-12 text-faint">{perpsFailed ? "Perp prices unavailable" : "Loading perp prices…"}</span>;
            const loop = [...tape, ...tape];
            return (
              <div className="perp-track py-2">
                {loop.map((row, index) => (
                  <span key={`${row.symbol}-${index}`} className="shrink-0 tabular-nums">
                    <span className="text-faint">{row.symbol}</span> {price(row.price)}{" "}
                    <span className={row.change >= 0 ? "text-up" : "text-down"}>{pct(row.change)}</span>
                  </span>
                ))}
              </div>
            );
          })()}
        </div>
        <div className="hidden shrink-0 items-center justify-end gap-3 pr-4 sm:flex">
          <button type="button" className="text-faint hover:text-fg" onClick={() => setLegal("privacy")}>
            Privacy
          </button>
          <button type="button" className="text-faint hover:text-fg" onClick={() => setLegal("terms")}>
            Terms
          </button>
          <button type="button" className="text-faint hover:text-fg" onClick={() => setLegal("risk")}>
            Risk
          </button>
          <Link to="/status" className="text-faint hover:text-fg">
            Status
          </Link>
          <Link to="/track-record" className="text-faint hover:text-fg">
            Track record
          </Link>
          <Link to="/developers" className="text-faint hover:text-fg">
            API
          </Link>
          <a className="text-faint hover:text-fg" href={INSTAGRAM_URL} target="_blank" rel="noreferrer">
            Instagram
          </a>
        </div>
      </footer>

      {proView ? null : (
      <BottomNav
        active={view === "paper" ? "portfolio" : view === "discover" ? pane : null}
        onPick={(tab: BottomTab) => {
          if (tab === "buy") {
            setQuickBuyOpen(true);
            return;
          }
          if (tab === "portfolio") {
            setView("paper");
            return;
          }
          setView("discover");
          setPane(tab);
        }}
      />
      )}
      <InstallBanner suppress={welcomeOpen || (onboard?.status === "guide" && !onboard.celebrated)} />
      <WelcomeSheet
        open={welcomeOpen}
        startCash={START_CASH}
        onStart={() => {
          setWelcomeOpen(false);
          saveOnboard(claimStarter(freshState(Date.now())));
        }}
        onSkip={() => {
          setWelcomeOpen(false);
          saveOnboard({ ...claimStarter(freshState(Date.now())), status: "skipped" });
          toast("You have $10,000 on paper", { description: "Open Guides with the ? button any time." });
        }}
      />
      {onboard && onboard.status === "guide" && !welcomeOpen ? (() => {
        // Its steps are all about buying a coin, and it would sit on top of the positions here.
        if (proView && pro.desk === "perps") return null;
        const lot = guideLot(onboard, book.fills, book.lots);
        const lotPx = lot ? markPrice(lot.tokenId) : 0;
        const lotValue = lot ? lot.qty * (lotPx || lot.cost / Math.max(lot.qty, 1e-12)) : 0;
        const sell = [...book.fills].filter((fill) => fill.side === "sell" && fill.time >= onboard.startedAt).sort((a, b) => b.time - a.time)[0];
        return (
          <FirstTradeGuide
            state={onboard}
            coinOpen={selected != null}
            cash={book.cash}
            lot={lot ? { symbol: lot.symbol, qty: lot.qty, value: lotValue, pnl: lotValue - lot.cost, tpPct: lot.tpPct, slPct: lot.slPct } : null}
            lastSell={sell ? { symbol: sell.symbol, pnl: sell.pnl } : null}
            protect={{
              sl: "Stop loss -25%",
              tp: "Take profit 2x",
              onSl: () => void guideExit("sl"),
              onTp: () => void guideExit("tp"),
            }}
            onClaim={() => saveOnboard(claimStarter(onboard))}
            onPickCoin={openStarterCoin}
            onPortfolio={() => {
              setSelected(null);
              setView("paper");
            }}
            onSell={(fraction) => {
              if (lot) tradeSell(lot.tokenId, fraction);
            }}
            onFold={(folded) => saveOnboard({ ...onboard, folded })}
            onHide={() => {
              saveOnboard({ ...onboard, status: "skipped" });
              toast("Guide closed", { description: "Restart it from Guides (?) or Settings > Trading." });
            }}
            onFinish={() => saveOnboard({ ...onboard, status: "done", celebrated: true })}
            onGuides={() => {
              saveOnboard({ ...onboard, status: "done", celebrated: true });
              setGuidesOpen(true);
            }}
          />
        );
      })() : null}
      <GuidesSheet
        open={guidesOpen}
        read={onboard?.read ?? []}
        guideActive={onboard?.status === "guide" && currentStep(onboard) != null}
        onClose={() => setGuidesOpen(false)}
        onRead={(id) => {
          const base = onboard ?? { ...freshState(Date.now()), status: "done" as const };
          saveOnboard(markRead(base, id));
        }}
        onAction={guideAction}
      />
      <QuickBuy
        open={quickBuyOpen}
        tokens={priced}
        lots={book.lots}
        paperOn={paperOn}
        cash={book.cash}
        usdSizes={quickUsd}
        wallet={{
          connected: Boolean(walletAddr),
          sol: walletAddr ? solBal : null,
          busy: swapBusy,
          run: swapRun,
          onRetry: retrySwap,
          onDismiss: () => setSwapRun(null),
          prefsLabel: `Slippage ${slippageLabel(slippage)} · Priority ${priorityLabel(priority)}`,
          onConnect: () => {
            const found = availableWallets();
            if (found.length === 0) {
              toast("Install Phantom, Solflare, or Backpack, then open Wallets.");
              return;
            }
            if (found.length > 1) {
              setQuickBuyOpen(false);
              toast("Open Wallets in the header and pick one.");
              return;
            }
            void connectAndSave(found[0].id, found[0].name).catch(() => toast("Wallet connection was cancelled."));
          },
        }}
        onClose={() => setQuickBuyOpen(false)}
        onPaperBuy={(token, usd) => tradeBuy(token, usd, "quick")}
        onPaperSell={tradeSell}
        onWalletBuy={(token, sol) => void tradeLiveSol(token, sol)}
        onChart={(token) => {
          setQuickBuyOpen(false);
          setSelected(token);
        }}
      />
      <CommandPalette
        open={paletteOpen}
        coins={paletteCoins}
        recentIds={recentCoins}
        hideLayout={typeof window !== "undefined" && !window.matchMedia("(min-width: 1024px)").matches}
        onClose={() => setPaletteOpen(false)}
        onCoin={(coin) => setSelected(coin)}
        onCommand={(id) => {
          if (id === "guides") return setGuidesOpen(true);
          if (id === "quickbuy") {
            setSelected(null);
            setTrader(null);
            return setQuickBuyOpen(true);
          }
          // The coin screen and trader card cover the desk, so close them or the command would happen out of sight.
          setSelected(null);
          setTrader(null);
          if (id === "layout") {
            setView("discover");
            return setLayoutOpen(true);
          }
          if (id === "search") {
            setView("discover");
            window.setTimeout(focusSearch, 0);
            return;
          }
          if (id === "desk-settings") return openSettingsTab("desk");
          if (id === "display-settings") return openSettingsTab("display");
          const views: Record<string, View> = { market: "market", callouts: "callouts", portfolio: "paper", recurring: "paper", wallets: "wallets", chain: "chain", copy: "copy", contest: "contest", learn: "learn", create: "create", compare: "compare", settings: "settings" };
          if (views[id]) return setView(views[id]);
          if (id === "journal") {
            setView("paper");
            return scrollToJournal();
          }
          setView("discover");
          if (id === "launches") {
            setFilter("launches");
            setPane("tokens");
          } else if (id === "traders") setPane("traders");
          else setPane("tokens");
        }}
      />
      <LayoutDrawer open={layoutOpen} onClose={() => setLayoutOpen(false)} api={deskLayout} />

      {journalOn ? (
        <JournalSheet
          key={journalOn.key}
          target={journalOn}
          entries={journal.entries}
          onSave={(entry) => {
            journal.put([entry]);
            toast(entry.tags.length || entry.note ? "Saved to your journal" : "Journal entry deleted");
          }}
          onClose={() => setJournalOn(null)}
        />
      ) : null}

      {alertFor ? (
        <WatchAlertSheet
          token={alertFor}
          rule={watchAlerts.rules[alertFor.id] ?? null}
          signedIn={me != null}
          starred={watch.includes(alertFor.id)}
          onSave={async (rule) => {
            await watchAlerts.save(rule);
            // A rule only runs for starred coins: star it here too so the desk shows it at once.
            setWatch((current) => (current.includes(rule.tokenId) ? current : [...current, rule.tokenId]));
            toast(rule.muted ? `${rule.symbol} muted` : `Alerts saved for ${rule.symbol}`);
          }}
          onRemove={async () => {
            await watchAlerts.remove(alertFor.id);
            toast(`${alertFor.symbol} uses your default alerts again`);
          }}
          onClose={() => setAlertFor(null)}
          onOpenAlerts={() => {
            setAlertFor(null);
            openSettingsTab("alerts");
          }}
          onSignIn={signInForAlerts}
        />
      ) : null}
      {selected && !proOn ? (
        <CoinChart
          token={selected}
          venue={venue}
          rug={rug}
          rugLoading={rugLoading}
          similar={lookalikes(selected, tokens)}
          onPick={setSelected}
          onClose={() => setSelected(null)}
          onCopy={copyCa}
          onAlert={(target) => tradeAlert(selected, target)}
          onSwap={(usd) => void tradeSwap(selected, usd)}
          wallet={ticketFor(selected)}
          onInbox={() => setInboxOpen((open) => !open)}
          onOpenWallet={(address) => {
            setSelected(null);
            setWalletOpen(address);
            setView("wallets");
          }}
          onLive={takeLive}
          trades={chartTrades}
          positions={chartPositions}
          unread={notes.filter((note) => !note.read).length}
          paper={{
            on: paperOn,
            cash: book.cash,
            qty: book.lots.find((lot) => lot.tokenId === selected.id)?.qty ?? 0,
            tp: book.lots.find((lot) => lot.tokenId === selected.id)?.tpPct ?? null,
            sl: book.lots.find((lot) => lot.tokenId === selected.id)?.slPct ?? null,
            safety: checkSafety(selected, rug),
            onBuy: (usd) => tradeBuy(selected, usd, "quick"),
            onSell: (fraction) => tradeSell(selected.id, fraction),
            onStops: (tp, sl) => tradeStops(selected.id, tp, sl),
            onCard: () => {
              const lot = book.lots.find((item) => item.tokenId === selected.id);
              if (!lot || !(lot.qty > 0)) {
                toast("Buy it on paper first, then save a card");
                return;
              }
              const mark = markPrice(lot.tokenId);
              const avg = lot.cost / lot.qty;
              downloadPnlCard({
                symbol: lot.symbol,
                entry: avg,
                mark: mark || avg,
                pnlUsd: mark > 0 ? lot.qty * mark - lot.cost : 0,
                pct: mark > 0 ? ((mark - avg) / avg) * 100 : 0,
                label: "Open",
              });
            },
          }}
          flags={coinFlags}
          journal={{ targets: coinJournal, entries: journal.entries, onOpen: setJournalOn }}
          onLiq={(floor) => tradeLiq(selected, floor)}
          quick={quick}
          onQuick={setQuick}
          quickSizes={quickUsd}
          seedSol={seedSol}
          preferPaper={guideStep === "open" || guideStep === "buy"}
          orders={chartOrderLines(selected)}
          watchlist={{
            starred: watch.includes(selected.id),
            alertOn: ruleActive(watchAlerts.rules[selected.id]),
            onStar: () => toggleWatch(selected),
            onAlerts: () => setAlertFor(selected),
          }}
          onCompare={
            isComparable(selected.id)
              ? () => {
                  const dropped = compare.add(selected.id);
                  if (dropped) {
                    const name = priced.find((token) => token.id === dropped)?.symbol;
                    toast(`${selected.symbol} replaced ${name ?? "the oldest coin"}`, { description: "Compare holds three coins at a time." });
                  }
                  setSelected(null);
                  setTrader(null);
                  setView("compare");
                }
              : undefined
          }
          madeCoin={{
            onTrader: (id) => {
              setSelected(null);
              setTrader(id);
            },
            canRemove: me?.role === "admin",
            onRemoved: (id) => {
              made.drop(id);
              setSelected(null);
            },
          }}
          orderTicket={{
            signedIn: me != null,
            onPaper: (input) => placePaperOrder(selected, input),
            onWallet: (input) => placeWalletOrder(selected, input),
            onRecurring: (input) => startRecurring(selected, input),
          }}
          ordersPanel={ordersFor(selected)}
          modeToggle={modeToggle}
        >
          <MentionList query={`$${selected.symbol}`} onCopy={copyCa} />
        </CoinChart>
      ) : null}

      {trader ? (
        <TraderPanel
          id={trader}
          followed={followed.includes(trader)}
          onClose={() => setTrader(null)}
          onOpenCoin={openProfileCoin}
          onWallet={(address) => {
            setTrader(null);
            setWalletOpen(address);
            setView("wallets");
          }}
          board={leaders.board?.rows}
          onOpen={setTrader}
          copy={{ rules: copyTrading.rules, signedIn: me != null, admin: me?.role === "admin", onSave: copyTrading.save, onAdvanced: openCopyEditor }}
          onLocal={(on) =>
            setFollowed((current) =>
              on ? (current.includes(trader) ? current : [...current, trader]) : current.filter((handle) => handle !== trader),
            )
          }
        />
      ) : null}

      {copyEdit ? (
        <CopyRuleEditor
          key={`${copyEdit.source.kind}:${copyEdit.source.id}`}
          source={copyEdit.source}
          rule={copyEdit.rule}
          signedIn={me != null}
          walletConnected={walletAddr != null}
          onSave={copyTrading.save}
          onDelete={
            copyEdit.rule
              ? () => {
                  const rule = copyEdit.rule;
                  setCopyEdit(null);
                  if (rule)
                    void copyTrading
                      .remove(rule.id)
                      .then(() => toast("Stopped copying", { description: "Open copies keep their stop loss and take profit." }))
                      .catch(() => toast("Couldn't remove it. Try again."));
                }
              : undefined
          }
          onClose={() => setCopyEdit(null)}
        />
      ) : null}

      <CopyPrompts
        pending={copyTrading.pending}
        rules={copyTrading.rules}
        busyId={copyBusy}
        walletConnected={walletAddr != null}
        onApprove={(trade) => void approveCopy(trade)}
        onSkip={(trade) => void copyTrading.answer(trade.id, { answer: "dismissed" }).catch(() => toast("Couldn't reach the server. Try again."))}
      />

      <SnipePrompts
        pending={sniper.pending}
        rules={sniper.rules}
        busyId={snipeBusy}
        walletConnected={walletAddr != null}
        offset={Math.min(3, copyTrading.pending.length)}
        onApprove={(buy) => void approveSnipe(buy)}
        onSkip={(buy) => void sniper.answer(buy.id, { answer: "dismissed" }).catch(() => toast("Couldn't reach the server. Try again."))}
      />

      <WalletOrderPrompts
        awaiting={walletOrders.awaiting}
        activeWallet={walletAddr}
        busyId={orderBusy}
        offset={Math.min(3, copyTrading.pending.length + sniper.pending.length)}
        onApprove={(order) => void approveWalletOrder(order)}
        onSkip={(order) => void walletOrders.answer(order.id, { answer: "dismissed" }).catch(() => toast("Couldn't reach the server. Try again."))}
      />

      <RecurringPrompts
        awaiting={recurring.awaiting}
        activeWallet={walletAddr}
        busyId={recurringBusy}
        offset={Math.min(3, copyTrading.pending.length + sniper.pending.length + walletOrders.awaiting.length)}
        onApprove={(run) => void approveRecurring(run)}
        onSkip={(run) => void recurring.answer(run.id, { answer: "skipped" }).catch(() => toast("Couldn't reach the server. Try again."))}
        onOpen={openProfileCoin}
      />

      {sniperOpen ? (
        <SniperManager
          sniper={sniper}
          signedIn={me != null}
          walletConnected={walletAddr != null}
          onOpenCoin={(buy) => {
            setSniperOpen(false);
            const known = tokensRef.current.find((item) => item.id === buy.tokenId);
            setSelected(known ?? asToken({ id: buy.tokenId, symbol: buy.symbol, name: buy.symbol, address: buy.address, chain: buy.chain, price: buy.fillPrice ?? 0, liquidity: buy.liquidity, marketCap: buy.marketCap }));
          }}
          onClose={() => setSniperOpen(false)}
        />
      ) : null}

      {inboxOpen ? (
        <section id="inbox" aria-label="Notifications" className="shadow-pop fixed right-3 top-16 z-50 w-[min(calc(100vw-1.5rem),22rem)] overflow-hidden rounded-2xl border border-line bg-panel">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <h2 className="text-sm font-semibold tracking-tight">Notifications</h2>
            <div className="flex items-center gap-1">
              <button type="button" aria-pressed={alerts} onClick={() => void toggleAlerts()} className="h-8 rounded-full bg-chip px-3.5 text-xs font-medium hover:bg-line">
                {alerts ? "Alerts on" : "Alerts off"}
              </button>
              <button type="button" aria-label="Close notifications" onClick={() => setInboxOpen(false)} className="tap grid size-8 place-items-center rounded-full text-base leading-none text-faint hover:bg-raise hover:text-fg">
                <span aria-hidden>×</span>
              </button>
            </div>
          </div>
          <ul className="max-h-80 overflow-y-auto">
            {notes.length === 0 ? (
              <li className="px-3 py-6 text-sm text-muted">Nothing yet. Turn alerts on, then tap a popup to open it here.</li>
            ) : (
              notes.map((note) => (
                <li key={note.id} className="flex items-start gap-1 border-t border-line pr-2">
                  <button type="button" onClick={() => revealRef.current(note)} className="min-w-0 flex-1 px-3 py-2 text-left">
                    <span className="flex items-center justify-between gap-2">
                      <span className={cn("text-sm font-medium", !note.read && "text-fg")}>
                        {!note.read ? <span className="sr-only">Unread: </span> : null}
                        {note.title}
                      </span>
                      <span className="shrink-0 text-xs text-faint">{ago(note.at)}</span>
                    </span>
                    <span className={cn("mt-1 block text-xs text-muted", activeNote === note.id ? "" : "truncate")}>{note.body}</span>
                    {activeNote === note.id ? <span className="mt-1 block text-xs text-pay">Opened</span> : null}
                  </button>
                  <button
                    type="button"
                    aria-label={`Dismiss ${note.title}`}
                    onClick={() => {
                      setNotes((current) => {
                        const next = current.filter((item) => item.id !== note.id);
                        localStorage.setItem("mt-notes", JSON.stringify(next));
                        return next;
                      });
                    }}
                    className="tap mt-1.5 grid size-7 shrink-0 place-items-center rounded-full text-sm text-faint hover:bg-raise hover:text-fg"
                  >
                    <span aria-hidden>×</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </section>
      ) : null}

      {legal ? (
        <div className="fixed inset-0 z-50 grid h-dvh w-full place-items-center bg-bg/70 p-4 backdrop-blur-sm" onClick={() => setLegal(null)}>
          <div
            ref={legalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="legal-title"
            tabIndex={-1}
            className="shadow-pop max-h-full w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-panel p-6 outline-none"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id="legal-title" className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">{LEGAL_DOCS.find((doc) => doc.id === legal)?.title}</h2>
              <button type="button" className="h-8 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg" onClick={() => setLegal(null)}>
                Close
              </button>
            </div>
            <p className="mt-1 text-xs text-faint">
              Last updated {LEGAL_UPDATED} ·{" "}
              <Link to={LEGAL_DOCS.find((doc) => doc.id === legal)?.to ?? "/terms"} className="underline hover:text-fg">
                Open as a page
              </Link>
            </p>
            <LegalBody doc={legal} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function sentToast(side: string, signature: string, onSettled?: () => void) {
  const action = {
    label: "Solscan",
    onClick: () => window.open(`https://solscan.io/tx/${signature}`, "_blank", "noopener,noreferrer"),
  };
  const id = toast.loading(`${side} sent, waiting for the network`, { description: shortAddr(signature), action });
  // "Sent" is not "filled": a swap can still fail on chain (slippage, expired blockhash).
  void watchSignature(signature).then((outcome) => {
    onSettled?.();
    if (outcome.state === "confirmed") toast.success(`${side} confirmed`, { id, description: shortAddr(signature), action });
    else if (outcome.state === "failed") {
      const error = explainSwapError("chain", outcome.err);
      toast.error(`${side}: ${error.title.charAt(0).toLowerCase()}${error.title.slice(1)}`, { id, description: error.detail, action });
    } else if (outcome.state === "expired")
      toast.error(`${side} expired before it landed`, { id, description: "Nothing was swapped. A faster priority fee in Settings helps.", action });
    else toast(`${side} not confirmed yet`, { id, description: "Check Solscan in a minute.", action });
  });
}

function parseMc(raw: string) {
  const text = raw.trim().toLowerCase().replace(/[$,\s]/g, "");
  if (!text) return 0;
  const mult = text.endsWith("b") ? 1e9 : text.endsWith("m") ? 1e6 : text.endsWith("k") ? 1e3 : 1;
  const n = Number(text.replace(/[kmb]$/, ""));
  return Number.isFinite(n) && n > 0 ? n * mult : 0;
}

function MentionList({ query, onCopy }: { query: string; onCopy: (address: string) => void }) {
  const run = useServerFn(loadMentions);
  const [rows, setRows] = useState<Mention[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    setRows(null);
    setNote("");
  }, [query]);

  async function load() {
    setBusy(true);
    setNote("");
    try {
      const result = await run({ data: { query } });
      if (!result.ok) {
        setRows([]);
        setNote(result.error);
        return;
      }
      setRows(result.rows);
      if (result.rows.length === 0) setNote("No posts came back.");
    } catch {
      setRows([]);
      setNote("X search failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-faint">X</p>
        <button type="button" onClick={() => void load()} className="text-xs text-muted">
          {busy ? "Loading…" : rows ? "Refresh" : "Load posts"}
        </button>
      </div>
      {note ? <p className="mt-1 text-xs text-muted">{note}</p> : null}
      <div className="mt-1 space-y-2">
        {rows?.map((post) => (
          <div key={post.url} className="rounded-xl bg-raise px-3 py-2">
            <a href={post.url} target="_blank" rel="noreferrer" className="block text-sm hover:underline">
              <span className="text-muted">@{post.handle}</span> {post.text}
            </a>
            {contractIn(post.text).map((address) => (
              <button
                key={address}
                type="button"
                onClick={() => onCopy(address)}
                className="mt-1 mr-2 text-xs text-up"
              >
                Copy {shortAddr(address)}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function PanelHead({ title, extra }: { title: string; extra?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2.5">
      <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
      {extra}
    </div>
  );
}

/**
 * Coin list columns. The panel can be dragged to any width, so volume, liquidity, buys and age
 * come in by the panel's own width, not the window's.
 */
const COIN_COLUMNS =
  "grid-cols-[minmax(0,1fr)_4.75rem_5rem] sm:@md:grid-cols-[minmax(0,1.4fr)_var(--c-copy)_6rem_5rem] sm:@lg:grid-cols-[minmax(0,1.4fr)_var(--c-volume)_var(--c-liquidity)_var(--c-copy)_5.75rem_5rem] sm:@2xl:grid-cols-[minmax(0,1.4fr)_var(--c-volume)_var(--c-liquidity)_var(--c-buys)_var(--c-age)_var(--c-copy)_6.5rem_5rem]";

/** Widths of the columns that can be switched off in Settings > Desk (off = 0). */
const COLUMN_WIDTHS: Record<CoinColumn, string> = { volume: "4.5rem", liquidity: "4.25rem", buys: "3.75rem", age: "3rem", copy: "3.875rem" };

/** A coin list column header that sorts. */
function SortHead({ id, label, more, name, className, hidden, sort, up, onSort }: { id: CoinSort; label: string; /** Added while the volume column is folded under this one. */ more?: string; name?: string; className?: string; hidden?: boolean; sort: CoinSort; up: boolean; onSort: (id: CoinSort) => void }) {
  if (hidden) return <span className={className} />;
  const on = sort === id;
  const Arrow = up ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${label}${more ?? ""}: sort by ${name ?? label.toLowerCase()}${on ? (up ? ", reversed now" : ", sorted now") : ""}`}
      onClick={() => onSort(id)}
      className={cn("eyebrow flex min-h-6 items-center justify-end gap-0.5 rounded hover:text-fg", on && "text-fg", className)}
    >
      {on ? <Arrow aria-hidden className="size-3 text-hot" /> : null}
      <span>
        {label}
        {more ? <span className="sm:@lg:hidden">{more}</span> : null}
      </span>
    </button>
  );
}

function EmptyCoins({ watch, narrowed, onClear }: { watch: boolean; narrowed: boolean; onClear: () => void }) {
  return (
    <div className="px-4 py-10 text-center text-sm text-muted">
      <p>{watch ? "No starred coins yet. Press the star next to any coin to keep it here." : narrowed ? "No coins match your chain and market cap filters." : "Nothing in this filter right now."}</p>
      {narrowed && !watch ? (
        <button type="button" onClick={onClear} className="mt-3 h-9 rounded-full bg-chip px-4 text-sm font-medium text-fg hover:bg-line">
          Clear filters
        </button>
      ) : null}
    </div>
  );
}

/** Share of the last 24 hours' trades that were buys. */
function BuyShare({ buys, sells }: { buys: number; sells: number }) {
  const total = buys + sells;
  if (!total) return <span className="text-xs text-faint">—</span>;
  const share = Math.round((buys / total) * 100);
  return (
    <span title={`${buys.toLocaleString()} buys, ${sells.toLocaleString()} sells in 24h`} className="w-11 text-right text-xs tabular-nums text-muted">
      {share}%
      <span aria-hidden className="mt-0.5 flex h-1 gap-px overflow-hidden rounded-full">
        <span className="bg-up" style={{ width: `${share}%` }} />
        <span className="flex-1 bg-down" />
      </span>
    </span>
  );
}

/** Placeholder rows while the first coin list loads, shaped like the real rows so nothing jumps. */
function CoinRowsSkeleton() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading live coins">
      <span className="sr-only">Loading live coins…</span>
      {Array.from({ length: 9 }, (_, index) => (
        <div
          key={index}
          aria-hidden
          className={cn("grid items-center border-b border-line/50 px-3 py-3", COIN_COLUMNS)}
        >
          <span className="flex items-center gap-2">
            <span className="skeleton size-7 rounded-full" />
            <span className="skeleton size-8 rounded-full" />
            <span className="flex flex-col gap-1.5">
              <span className="skeleton h-3 w-16 rounded" />
              <span className="skeleton h-2.5 w-24 rounded" />
            </span>
          </span>
          <span className="hidden sm:@lg:block" />
          <span className="hidden sm:@lg:block" />
          <span className="hidden sm:@2xl:block" />
          <span className="hidden sm:@2xl:block" />
          <span className="hidden sm:block" />
          <span className="skeleton ml-auto h-3 w-14 rounded" />
          <span className="skeleton ml-auto h-3 w-10 rounded" />
        </div>
      ))}
    </div>
  );
}

function SearchBox({
  inputRef,
  query,
  setQuery,
  open,
  setOpen,
  searching,
  hits,
  traders,
  onToken,
  onTrader,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  setQuery: (value: string) => void;
  open: boolean;
  setOpen: (value: boolean) => void;
  searching: boolean;
  hits: Token[];
  traders: readonly LeaderRow[];
  onToken: (token: Token) => void;
  onTrader: (trader: LeaderRow) => void;
}) {
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const shown = open && query.trim().length > 0;
  const rows = [...traders.map((person) => ({ key: `t-${person.id}`, pick: () => onTrader(person) })), ...hits.map((token) => ({ key: `c-${token.id}`, pick: () => onToken(token) }))];
  const [at, setAt] = useState(-1);
  // New results: start from the text box again, so Enter never opens a row that just moved.
  const rowKeys = rows.map((row) => row.key).join(",");
  useEffect(() => setAt(-1), [rowKeys]);
  // A click or a Tab out of the search closes the results; they used to stay over the desk until Escape.
  useEffect(() => {
    if (!shown) return;
    const away = (event: Event) => {
      if (box.current?.offsetParent && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
    };
  }, [shown, setOpen]);

  function onKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape" && shown) {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      setOpen(false);
      return;
    }
    if (!rows.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      const next = event.key === "ArrowDown" ? (at + 1) % rows.length : at <= 0 ? rows.length - 1 : at - 1;
      setAt(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && shown && !event.nativeEvent.isComposing) {
      event.preventDefault();
      (rows[at] ?? rows[0]).pick();
    }
  }
  const rowClass = (index: number) => cn("flex w-full cursor-pointer items-center gap-2 rounded-xl px-2 py-2 text-left hover:bg-raise", index === at && "bg-raise ring-1 ring-inset ring-hot/60");

  return (
    <div ref={box} className="relative">
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
      <input
        ref={inputRef}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
        role="combobox"
        aria-label="Search coins and traders"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && rows[at] ? `${listId}-${at}` : undefined}
        autoComplete="off"
        placeholder="Search coins, addresses or traders"
        className="desk-search h-9 w-full rounded-full border border-line bg-raise/70 pr-16 pl-9 text-sm outline-none placeholder:text-faint hover:border-faint/60 focus:bg-panel"
      />
      {query ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setQuery("");
            inputRef.current?.focus();
          }}
          className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-full text-faint hover:bg-chip hover:text-fg"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      ) : (
        <kbd aria-hidden className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md border border-line bg-panel px-1.5 font-sans text-[0.6875rem] text-faint max-md:hidden">/</kbd>
      )}
      <p role="status" className="sr-only">
        {!shown ? "" : searching ? "Searching" : `${rows.length} ${rows.length === 1 ? "result" : "results"}`}
      </p>
      {shown ? (
        <div className="shadow-pop absolute top-11 z-40 max-h-96 w-full overflow-y-auto rounded-2xl border border-line bg-panel p-1.5">
          <div id={listId} role="listbox" aria-label="Search results">
            {traders.length ? (
              <div role="group" aria-label="Traders">
                <p aria-hidden className="eyebrow px-2 pt-1.5 pb-1">Traders</p>
                {traders.map((person, index) => (
                  <div key={person.id} id={`${listId}-${index}`} role="option" aria-selected={index === at} onClick={() => onTrader(person)} className={rowClass(index)}>
                    <Face name={person.name} />
                    <span className="min-w-0 flex-1 truncate text-sm">{person.name}</span>
                    <span className={cn("text-xs tabular-nums", person.pnl >= 0 ? "text-up" : "text-down")}>{pnl(person.pnl)}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {hits.length ? (
              <div role="group" aria-label="Coins">
                <p aria-hidden className="eyebrow px-2 pt-2 pb-1">Coins</p>
                {hits.map((token, index) => {
                  const row = traders.length + index;
                  return (
                    <div key={token.id} id={`${listId}-${row}`} role="option" aria-selected={row === at} onClick={() => onToken(token)} className={rowClass(row)}>
                      <Mark token={token} className="size-7" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{token.symbol}</span>
                        <span className="flex items-center gap-1 text-xs text-faint">
                          <ChainChip chain={token.chain} />
                          <span className="truncate">{token.name}</span>
                        </span>
                      </span>
                      <span className="text-right text-xs tabular-nums">
                        <span className="block text-muted">{money(token.marketCap)}</span>
                        <span className={token.change.h24 >= 0 ? "text-up" : "text-down"}>{pct(token.change.h24)}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
          {searching ? <p className="px-3 py-2 text-sm text-muted">Searching…</p> : null}
          {!searching && rows.length === 0 ? <p className="px-3 py-2 text-sm text-muted">{query.trim().length < 2 ? "Keep typing to search coins." : "Nothing matches that name or address."}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Learn view for signed-out visitors: the course needs an account (progress and the free 30 minutes live on it). */
function LearnSignIn({ ready, onClose }: { ready: boolean; onClose: () => void }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-lg rounded-2xl border border-line bg-panel p-5">
        <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Learn</h2>
        <p className="mt-2 text-sm text-muted">
          Eight short modules on sizing, exits and reading a launch, each with a quiz and a paper drill. Your first 30 minutes are free; a plan keeps
          it open.
        </p>
        {ready ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={SIGN_IN_PATH} className="flex h-10 items-center rounded-full bg-hot px-4 text-sm font-semibold text-bg">
              Sign in to start
            </a>
            <Link to="/pricing" className="flex h-10 items-center rounded-full bg-chip px-4 text-sm">
              See plans
            </Link>
            <button type="button" onClick={onClose} className="h-10 rounded-full px-4 text-sm text-muted hover:text-fg">
              Back to the desk
            </button>
          </div>
        ) : (
          <p className="mt-4 text-xs text-faint">Checking your account…</p>
        )}
      </div>
    </div>
  );
}
