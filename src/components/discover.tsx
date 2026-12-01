import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { toast } from "sonner";
import { Bell, Copy, Search, Settings, Star } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { loadMentions, type Mention } from "@/lib/mentions";
import {
  changeOf,
  loadMajors,
  loadPerps,
  loadTrending,
  searchTokens,
  type Major,
  type Perp,
  type RugReport,
  type Token,
  type WindowKey,
} from "@/lib/market";
import { cn, money, pct, pnl, price, shortAddr } from "@/lib/utils";
import { CoinChart } from "@/components/coin-chart";
import { SafetyBadge } from "@/components/safety-badge";
import { requestRug } from "@/lib/safety";
import { AdminDesk, ProfileCard } from "@/components/admin-desk";
import { InstagramSupport } from "@/components/ig-support";
import { UserButton } from "@/lib/auth/gates";
import { getMe, type Me } from "@/lib/accounts";
import { PaperDesk } from "@/components/paper-desk";
import { PulseBoard } from "@/components/pulse-board";
import { TradeTape } from "@/components/trade-tape";
import { WalletDesk } from "@/components/wallet-desk";
import { WalletBar, type SavedWallet } from "@/components/wallet-bar";
import { TraderPanel } from "@/components/trader-panel";
import { LeaderboardPrivacyCard, searchBoard, TraderBoard, useLeaderboard } from "@/components/leaderboard";
import type { LeaderRow } from "@/lib/leaderboard";
import { usePaperSync } from "@/lib/paper-sync";
import { AlertsCard } from "@/components/alerts-card";
import { mirrorTarget, useAlertWatchSync, useCoinDeepLink } from "@/lib/alerts/client";
import { isVenueId, venueLabel, VENUES, type VenueId } from "@/lib/venues";
import { INSTAGRAM_URL } from "@/lib/instagram";
import { applyTheme, DEFAULT_THEME, THEME_FIELDS, THEME_PRESETS, type Theme } from "@/lib/themes";
import { applyCopies, armAlert, armLiqAlert, checkSafety, copyPasses, emptyBook, emptyFilter, paperBuy, paperSell, readBook, setFillNote, setStops, summarize, START_CASH, type Book } from "@/lib/paper";
import { availableWallets, connectWallet, disconnectWallet, jupiterBuy, jupiterBuySol, jupiterSell, reconnectTrusted, setPriorityLamports, setSlippageBps, solBalance, solPriceUsd, tokenHolding, uiToRaw, type WalletKind } from "@/lib/jupiter";
import { downloadPnlCard } from "@/lib/pnl-card";
import { loadWalletActivity, type WalletEvent } from "@/lib/wallets";
import type { Print } from "@/lib/tape";
import { LogoMark } from "@/components/logo";

type FilterId = "trending" | "new" | "held" | "graduated" | "bonding" | "watch" | "perps" | "pulse";
type SortId = "mcap" | "liq" | "age";
type MobilePane = "hot" | "tokens" | "traders" | "feed";
type View = "discover" | "settings" | "paper" | "wallets" | "admin";
type SavedView = { name: string; filter: FilterId; chain: string; sort: SortId; windowKey: WindowKey };

const WINDOWS: { id: WindowKey; label: string }[] = [
  { id: "m5", label: "5m" },
  { id: "h1", label: "1h" },
  { id: "h6", label: "6h" },
  { id: "h24", label: "24h" },
];

const FILTERS: { id: FilterId; label: string }[] = [
  { id: "trending", label: "Trending" },
  { id: "new", label: "New" },
  { id: "held", label: "Most held" },
  { id: "graduated", label: "Graduated" },
  { id: "bonding", label: "Bonding" },
  { id: "pulse", label: "Pulse" },
  { id: "watch", label: "Watchlist" },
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

const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function readWallets(): SavedWallet[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem("mt-saved-wallets") || "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: SavedWallet[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const address = String((item as { address?: string }).address ?? "");
      if (!ADDR.test(address) || out.some((row) => row.address === address)) continue;
      const label = String((item as { label?: string }).label ?? "Wallet").trim().slice(0, 24) || "Wallet";
      out.push({ address, label });
      if (out.length >= 8) break;
    }
    return out;
  } catch {
    return [];
  }
}

function readTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const parsed = JSON.parse(localStorage.getItem("mt-theme") || "null") as Partial<Theme> | null;
    if (!parsed || typeof parsed !== "object") return DEFAULT_THEME;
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

function Mark({ token, className }: { token: Pick<Token, "symbol" | "image">; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!token.image || failed) {
    return (
      <span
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
    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold ring-1 ring-inset ring-fg/10">
      {letter}
    </span>
  );
}

export function Discover() {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [majors, setMajors] = useState<Major[]>([]);
  const [perps, setPerps] = useState<Perp[]>([]);
  const [view, setView] = useState<View>("discover");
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
  const [sort, setSort] = useState<SortId>("mcap");
  const [chain, setChain] = useState("all");
  const [selected, setSelected] = useState<Token | null>(null);
  const [rug, setRug] = useState<RugReport | null>(null);
  const [rugLoading, setRugLoading] = useState(false);
  const [trader, setTrader] = useState<string | null>(null);
  const [legal, setLegal] = useState<"privacy" | "terms" | null>(null);
  const [pane, setPane] = useState<MobilePane>("tokens");
  const [watch, setWatch] = useState<string[]>([]);
  const [followed, setFollowed] = useState<string[]>([]);
  const [followOnly, setFollowOnly] = useState(false);
  const [alerts, setAlerts] = useState(false);
  const [recap, setRecap] = useState<string[]>([]);
  const [views, setViews] = useState<SavedView[]>([]);
  const [viewName, setViewName] = useState("");
  const [venue, setVenue] = useState<VenueId>("axiom");
  const [walletEvents, setWalletEvents] = useState<Record<string, WalletEvent[]>>({});
  const [stored, setStored] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [mission, setMission] = useState("");
  const [notes, setNotes] = useState<DeskNote[]>([]);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [activeNote, setActiveNote] = useState<string | null>(null);
  const [igOpen, setIgOpen] = useState(false);
  const [coinFlags, setCoinFlags] = useState<string[]>([]);
  const [walletAddr, setWalletAddr] = useState<string | null>(null);
  const [wallets, setWallets] = useState<SavedWallet[]>([]);
  const [dnd, setDnd] = useState(false);
  const [slippage, setSlippage] = useState(150);
  const [quickUsd, setQuickUsd] = useState<number[]>([10, 100, 500, 1000]);
  const [quick, setQuick] = useState(false);
  const [priority, setPriority] = useState(0);
  const [mcMin, setMcMin] = useState("");
  const [mcMax, setMcMax] = useState("");
  const [solBal, setSolBal] = useState(0);
  const [solOk, setSolOk] = useState(true);
  const [solPx, setSolPx] = useState(0);
  const [seedSol, setSeedSol] = useState<number | null>(null);
  const [holding, setHolding] = useState(0);
  const [swapBusy, setSwapBusy] = useState(false);
  const loadMe = useServerFn(getMe);
  const leaders = useLeaderboard(me != null);
  const paperSync = usePaperSync(book, stored && me != null, leaders.refresh);
  const searchRef = useRef<HTMLInputElement>(null);
  const booted = useRef(false);
  const hotSeen = useRef<Set<string>>(new Set());
  const seededWallets = useRef<Set<string>>(new Set());
  const alertsRef = useRef(false);
  useAlertWatchSync(Boolean(me), stored, watch);
  useCoinDeepLink(stored, setSelected);
  const bookRef = useRef(book);
  const tokensRef = useRef(tokens);
  bookRef.current = book;
  tokensRef.current = tokens;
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
          <button type="button" aria-label="Dismiss notification" onClick={() => toast.dismiss(id)} className="grid size-7 shrink-0 place-items-center rounded-full text-base leading-none text-faint hover:bg-raise hover:text-fg">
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
    const slip = Number(localStorage.getItem("mt-slippage") || "150");
    const slipSafe = slip === 50 || slip === 100 || slip === 150 || slip === 300 ? slip : 150;
    setSlippage(slipSafe);
    setSlippageBps(slipSafe);
    setQuickUsd(readQuick());
    setQuick(localStorage.getItem("mt-quick") === "1");
    const tip = Number(localStorage.getItem("mt-priority") || "0");
    const tipSafe = tip === 50_000 || tip === 200_000 || tip === 1_000_000 ? tip : 0;
    setPriority(tipSafe);
    setPriorityLamports(tipSafe);
    setMcMin(localStorage.getItem("mt-mc-min") || "");
    setMcMax(localStorage.getItem("mt-mc-max") || "");
    const savedWallets = readWallets();
    setWallets(savedWallets);
    const active = localStorage.getItem("mt-active-wallet") ?? "";
    setWalletAddr(savedWallets.find((row) => row.address === active)?.address ?? savedWallets[0]?.address ?? null);
    setStored(true);
    try {
      const savedNotes = JSON.parse(localStorage.getItem("mt-notes") || sessionStorage.getItem("mt-notes") || "[]") as DeskNote[];
      if (Array.isArray(savedNotes)) setNotes(savedNotes.slice(0, 40));
    } catch {
      /* keep empty inbox */
    }
    if (localStorage.getItem("mt-ig-support") !== "1" && sessionStorage.getItem("mt-ig-seen") !== "1") setIgOpen(true);
    void reconnectTrusted().then((address) => {
      if (cancel || !address) return;
      setWallets((current) => (current.some((row) => row.address === address) ? current : [...current, { address, label: "Connected" }].slice(0, 8)));
      setWalletAddr((prev) => prev ?? address);
    });
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    void loadMe().then(setMe).catch(() => setMe(null));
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
    localStorage.setItem("mt-slippage", String(slippage));
    setSlippageBps(slippage);
  }, [slippage, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-quick-usd", JSON.stringify(quickUsd));
  }, [quickUsd, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-quick", quick ? "1" : "0");
  }, [quick, stored]);

  useEffect(() => {
    if (!stored) return;
    localStorage.setItem("mt-saved-wallets", JSON.stringify(wallets));
  }, [wallets, stored]);

  useEffect(() => {
    if (!stored) return;
    if (walletAddr) localStorage.setItem("mt-active-wallet", walletAddr);
    else localStorage.removeItem("mt-active-wallet");
  }, [walletAddr, stored]);

  const loadWallet = useServerFn(loadWalletActivity);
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
        if (paperOn) {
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
    const pull = () => {
      loadTrending()
        .then((rows) => {
          if (stop) return;
          setTokens(rows);
          setError(rows.length ? "" : "No trending coins came back.");
        })
        .catch(() => {
          if (!stop) setError("Couldn't reach the market feed.");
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
    loadPerps()
      .then((rows) => {
        if (!stop) setPerps(rows);
      })
      .catch(() => undefined);
    const id = window.setInterval(pull, 45000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "/" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if ((event.key === "p" || event.key === "P") && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA" && !event.metaKey && !event.ctrlKey) {
        setView((current) => (current === "paper" ? "discover" : "paper"));
      }
      if (event.key === "Escape") {
        setSearchOpen(false);
        setSelected(null);
        setTrader(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    setSearching(true);
    const id = window.setTimeout(() => {
      searchTokens(q)
        .then(setHits)
        .catch(() => setHits([]))
        .finally(() => setSearching(false));
    }, 280);
    return () => window.clearTimeout(id);
  }, [query]);

  useEffect(() => {
    if (!selected || selected.chain !== "solana") {
      setRug(null);
      return;
    }
    let stop = false;
    setRugLoading(true);
    requestRug(selected.address)
      .then((report) => {
        if (!stop) setRug(report);
      })
      .finally(() => {
        if (!stop) setRugLoading(false);
      });
    return () => {
      stop = true;
    };
  }, [selected]);

  const chains = useMemo(() => {
    const set = new Set(tokens.map((token) => token.chain));
    return ["all", ...set];
  }, [tokens]);

  const visible = useMemo(() => {
    let rows = tokens.filter((token) => chain === "all" || token.chain === chain);
    if (filter === "watch") rows = rows.filter((token) => watch.includes(token.id));
    if (filter === "bonding") rows = rows.filter((token) => token.dex === "pumpfun");
    if (filter === "graduated") rows = rows.filter((token) => token.dex !== "pumpfun" && token.marketCap > 15000);
    if (filter === "new") {
      const cutoff = Date.now() - 72 * 60 * 60 * 1000;
      const young = rows.filter((token) => (token.created ?? 0) >= cutoff);
      rows = [...(young.length >= 4 ? young : rows)].sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
    } else if (filter === "held") rows = [...rows].sort((a, b) => b.liquidity - a.liquidity);
    else if (filter === "trending") rows = [...rows].sort((a, b) => b.volume - a.volume);
    else if (sort === "liq") rows = [...rows].sort((a, b) => b.liquidity - a.liquidity);
    else if (sort === "age") rows = [...rows].sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
    else rows = [...rows].sort((a, b) => b.marketCap - a.marketCap);
    const lo = parseMc(mcMin);
    const hi = parseMc(mcMax);
    if (lo > 0) rows = rows.filter((token) => token.marketCap >= lo);
    if (hi > 0) rows = rows.filter((token) => token.marketCap <= hi);
    return rows;
  }, [tokens, chain, filter, sort, watch, mcMin, mcMax]);

  const movers = useMemo(
    () => [...tokens].sort((a, b) => Math.abs(b.change.h24) - Math.abs(a.change.h24)).slice(0, 6),
    [tokens],
  );

  const callouts = useMemo(
    () => [...tokens].sort((a, b) => Math.abs(b.change.h1) - Math.abs(a.change.h1)).slice(0, 14),
    [tokens],
  );

  const paperStats = useMemo(
    () => summarize(book, (tokenId) => tokens.find((token) => token.id === tokenId)?.price ?? 0),
    [book, tokens],
  );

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
    if (!stored || !paperOn) return;
    let next = bookRef.current;
    const notes: string[] = [];
    for (const lot of [...next.lots]) {
      if (!lot.tpPct && !lot.slPct) continue;
      const px = tokens.find((token) => token.id === lot.tokenId)?.price ?? 0;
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
  }, [tokens, paperOn, stored]);

  useEffect(() => {
    if (!stored || tokens.length === 0) return;
    const equity = summarize(bookRef.current, (tokenId) => {
      const live = tokens.find((token) => token.id === tokenId)?.price ?? 0;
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
  }, [tokens, stored]);

  useEffect(() => {
    if (!stored || !alerts) return;
    const pending = bookRef.current.alerts.filter((alert) => !alert.fired);
    if (!pending.length) return;
    const hit: string[] = [];
    for (const alert of pending) {
      const token = tokens.find((item) => item.id === alert.tokenId);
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
  }, [tokens, alerts, stored]);

  useEffect(() => {
    if (!stored) return;
    const pending = bookRef.current.liqAlerts.filter((alert) => !alert.fired);
    if (!pending.length) return;
    const hit: string[] = [];
    for (const alert of pending) {
      const token = tokens.find((item) => item.id === alert.tokenId);
      if (!token || !(token.liquidity > 0) || token.liquidity >= alert.floor) continue;
      pushNote(`${token.symbol} liquidity under ${money(alert.floor)}`, `Pool is ${money(token.liquidity)}`, token.id);
      hit.push(alert.id);
    }
    if (!hit.length) return;
    persistBook({
      ...bookRef.current,
      liqAlerts: bookRef.current.liqAlerts.map((alert) => (hit.includes(alert.id) ? { ...alert, fired: true } : alert)),
    });
  }, [tokens, stored]);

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
    setViews((current) => [{ name, filter, chain, sort, windowKey }, ...current.filter((item) => item.name !== name)].slice(0, 8));
    setViewName("");
  }

  function applyView(item: SavedView) {
    setFilter(item.filter);
    setChain(item.chain);
    setSort(item.sort);
    setWindowKey(item.windowKey);
  }

  const watched = tokens.filter((token) => watch.includes(token.id));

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
    return tokens.find((token) => token.id === tokenId)?.price ?? book.fills.find((fill) => fill.tokenId === tokenId)?.price ?? 0;
  }

  function tradeBuy(token: Token, usd: number, source: "quick" | "copy" | "wallet") {
    if (!paperOn) {
      toast("Turn on paper trade in Settings");
      return;
    }
    const result = paperBuy(bookRef.current, token, usd, source);
    if (result.error) toast(result.error);
    else {
      persistBook(result.book);
      pushNote(`Paper bought $${usd} of ${token.symbol}`, "Filled on the paper book. Tap to open the coin.", token.id);
    }
  }

  function tradeSell(tokenId: string, fraction: number) {
    const result = paperSell(bookRef.current, tokenId, fraction, markPrice(tokenId));
    if (result.error) toast(result.error);
    else {
      persistBook(result.book);
      pushNote(fraction >= 0.999 ? "Paper sold the rest" : "Paper sold part of the position", "Filled on the paper book.", tokenId);
    }
  }

  function tradeStops(tokenId: string, tp: number | null, sl: number | null) {
    persistBook(setStops(bookRef.current, tokenId, tp, sl));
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

  function tradeNote(fillId: string, note: string) {
    persistBook(setFillNote(bookRef.current, fillId, note));
    toast("Note saved on that fill");
  }

  function addWallet(address: string, label: string) {
    const clean = address.trim();
    if (!ADDR.test(clean)) {
      toast("That is not a Solana address");
      return;
    }
    const exists = wallets.some((row) => row.address === clean);
    if (!exists && wallets.length >= 8) {
      toast("Eight wallets is the limit");
      return;
    }
    if (!exists) {
      setWallets([...wallets, { address: clean, label: label.trim().slice(0, 24) || `Wallet ${wallets.length + 1}` }]);
    }
    setWalletAddr(clean);
  }

  function removeWallet(address: string) {
    const rest = wallets.filter((row) => row.address !== address);
    setWallets(rest);
    if (walletAddr === address) setWalletAddr(rest[0]?.address ?? null);
  }

  async function tradeLiveSol(token: Token, solAmount: number) {
    if (!walletAddr) {
      toast("Connect a wallet first");
      return;
    }
    if (!(solAmount > 0)) return;
    setSwapBusy(true);
    try {
      const result = await jupiterBuySol(token.address, solAmount, walletAddr);
      if (result.ok) {
        sentToast("Buy", result.signature);
        await refreshWallet();
        return;
      }
      toast(result.reason === "no-wallet" ? "Connect a wallet first" : result.reason);
    } finally {
      setSwapBusy(false);
    }
  }

  async function tradeLive(token: Token, side: "buy" | "sell", usd: number) {
    if (!walletAddr) {
      toast("Connect a wallet first");
      return;
    }
    if (!(usd > 0)) return;
    const sol = solPx || majors.find((major) => major.symbol === "SOL")?.price || 0;
    setSwapBusy(true);
    try {
      if (side === "buy") {
        const result = await jupiterBuy(token.address, usd, sol, walletAddr);
        if (result.ok) {
          sentToast("Buy", result.signature);
          await refreshWallet();
          return;
        }
        toast(result.reason === "no-wallet" ? "Connect a wallet first" : result.reason);
        return;
      }
      const held = await tokenHolding(walletAddr, token.address);
      if (!(held.ui > 0) || held.raw === "0") {
        toast("No tokens in this wallet to sell");
        return;
      }
      if (!(token.price > 0)) {
        toast("No price yet for this coin");
        return;
      }
      const raw = uiToRaw(Math.min(held.ui, usd / token.price), held.decimals);
      if (raw === "0") {
        toast("That sell size is too small");
        return;
      }
      const capped = BigInt(raw) > BigInt(held.raw) ? held.raw : raw;
      const result = await jupiterSell(token.address, capped, walletAddr);
      if (result.ok) {
        sentToast("Sell", result.signature);
        await refreshWallet();
        return;
      }
      toast(result.reason === "no-wallet" ? "Connect a wallet first" : result.reason);
    } finally {
      setSwapBusy(false);
    }
  }

  async function tradeSwap(token: Token, usd: number) {
    await tradeLive(token, "buy", usd);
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

  if (me?.banned) {
    return (
      <div className="grid h-dvh place-items-center bg-bg px-6 text-center text-fg">
        <div className="max-w-sm">
          <h1 className="font-display text-3xl font-normal tracking-tight">This account is suspended</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            An admin turned off this profile. The terminal and profile edits stay closed until that changes.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg text-fg">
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
          <span className="hidden text-[0.9375rem] font-semibold tracking-tight sm:inline">MemeTrack</span>
          <span
            className={cn(
              "hidden items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium lg:inline-flex",
              swapBusy ? "bg-chip text-fg" : "bg-raise text-faint",
            )}
          >
            <span className={cn("size-1.5 rounded-full", swapBusy ? "animate-pulse bg-up" : "bg-up")} />
            {swapBusy ? "Sending…" : "Desk"}
          </span>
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
        <div className="ml-auto flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setView(view === "paper" ? "discover" : "paper")}
            className={cn(
              "hidden h-8 items-center rounded-full px-3 text-xs font-semibold tabular-nums sm:flex",
              view === "paper" ? "bg-fg text-bg" : paperOn ? "border border-line bg-raise text-fg hover:bg-chip" : "text-muted hover:bg-raise hover:text-fg",
            )}
          >
            {paperOn ? `Book ${pnl(paperStats.equity - START_CASH)}` : "Portfolio"}
          </button>
          <button
            type="button"
            onClick={() => setView(view === "wallets" ? "discover" : "wallets")}
            className={cn(
              "hidden h-8 items-center rounded-full px-3 text-xs font-semibold md:flex",
              view === "wallets" ? "bg-fg text-bg" : "text-muted hover:bg-raise hover:text-fg",
            )}
          >
            Wallets
          </button>
          <WalletBar
            wallets={wallets}
            active={walletAddr}
            sol={solBal}
            onConnect={async (kind: WalletKind) => {
              const address = await connectWallet(kind);
              addWallet(address, kind === "phantom" ? "Phantom" : kind === "solflare" ? "Solflare" : "Backpack");
              toast("Wallet connected");
            }}
            onSelect={setWalletAddr}
            onAdd={addWallet}
            onRename={(address, label) =>
              setWallets((current) => current.map((row) => (row.address === address ? { ...row, label: label.slice(0, 24) } : row)))
            }
            onRemove={removeWallet}
            onDisconnect={async () => {
              await disconnectWallet();
              toast("Browser wallet disconnected. The saved address stays.");
            }}
            onRefresh={() => void refreshWallet()}
          />
          {me?.role === "admin" ? (
            <button
              type="button"
              onClick={() => setView(view === "admin" ? "discover" : "admin")}
              className={cn(
                "hidden h-8 items-center rounded-full px-3 text-xs font-semibold md:flex",
                view === "admin" ? "bg-fg text-bg" : "text-muted hover:bg-raise hover:text-fg",
              )}
            >
              Admin
            </button>
          ) : null}
          <button
            type="button"
            aria-label="Notifications"
            onClick={() => setInboxOpen((open) => !open)}
            className={cn("relative grid size-8 shrink-0 place-items-center rounded-full", inboxOpen ? "bg-fg text-bg" : alerts ? "bg-raise text-fg" : "text-muted hover:bg-raise hover:text-fg")}
          >
            <Bell className="size-4" />
            {notes.some((note) => !note.read) ? <span className="absolute right-1 top-1 size-2 rounded-full bg-hot ring-2 ring-bg" /> : null}
          </button>
          <button
            type="button"
            aria-label="Settings"
            onClick={() => setView(view === "settings" ? "discover" : "settings")}
            className={cn("grid size-8 shrink-0 place-items-center rounded-full", view === "settings" ? "bg-fg text-bg" : "text-muted hover:bg-raise hover:text-fg")}
          >
            <Settings className="size-4" />
          </button>
          <div className="acct-chip">
            <UserButton onOpen={() => setView("settings")} />
          </div>
        </div>
      </header>

      {recap.length ? (
        <div className="flex items-center gap-3 border-b border-line bg-raise px-4 py-2 text-xs">
          <span className="shrink-0 text-muted">While you were away</span>
          <span className="min-w-0 flex-1 truncate">{recap.join(" · ")}</span>
          <button type="button" className="rounded-full px-2 py-0.5 text-faint hover:bg-raise hover:text-fg" onClick={() => setRecap([])}>
            Dismiss
          </button>
        </div>
      ) : null}

      {view === "discover" ? (
        <div className="no-scrollbar flex items-center gap-x-4 overflow-x-auto border-b border-line px-4 py-1.5 text-[11px] text-faint">
          <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-up">
            <span className="size-1.5 rounded-full bg-up" />
            Free
          </span>
          <span className="shrink-0">
            {walletAddr ? (
              solOk ? (
                <span className="tabular-nums text-muted">{solBal.toFixed(3)} SOL</span>
              ) : (
                "SOL balance unavailable"
              )
            ) : (
              "Wallet not connected"
            )}
          </span>
          <span className="h-3 w-px shrink-0 bg-line" />
          <span className="shrink-0">
            {solPx > 0 ? (
              <>
                SOL <span className="tabular-nums text-muted">{money(solPx)}</span>
              </>
            ) : (
              "SOL price loading"
            )}
          </span>
          <span className="h-3 w-px shrink-0 bg-line" />
          <span className="shrink-0">
            {paperOn ? (
              <>
                Paper <span className="tabular-nums text-muted">{money(book.cash)}</span>
              </>
            ) : (
              "Paper off"
            )}
          </span>
          <span className="h-3 w-px shrink-0 bg-line" />
          <span className="shrink-0">0.5% on wallet swaps</span>
        </div>
      ) : null}

      <div className="border-b border-line px-3 pt-2.5 pb-2 md:hidden">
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
        <div className="no-scrollbar -mx-3 mt-2.5 flex gap-1 overflow-x-auto px-3">
          {(
            [
              ["hot", "Hot"],
              ["tokens", "Tokens"],
              ["traders", "Traders"],
              ["feed", "Tape"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setView("discover");
                setPane(id);
              }}
              className={cn(
                "h-8 shrink-0 rounded-full px-3.5 text-xs font-medium",
                view === "discover" && pane === id ? "bg-fg text-bg" : "text-muted hover:bg-raise",
              )}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setView(view === "paper" ? "discover" : "paper")}
            className={cn("h-8 shrink-0 rounded-full px-3.5 text-xs font-medium", view === "paper" ? "bg-fg text-bg" : "text-muted hover:bg-raise")}
          >
            Paper{paperOn ? ` ${pnl(paperStats.equity - START_CASH)}` : ""}
          </button>
          <button
            type="button"
            onClick={() => setView(view === "wallets" ? "discover" : "wallets")}
            className={cn("h-8 shrink-0 rounded-full px-3.5 text-xs font-medium", view === "wallets" ? "bg-fg text-bg" : "text-muted hover:bg-raise")}
          >
            Wallets
          </button>
          {me?.role === "admin" ? (
            <button
              type="button"
              onClick={() => setView(view === "admin" ? "discover" : "admin")}
              className={cn("h-8 shrink-0 rounded-full px-3.5 text-xs font-medium", view === "admin" ? "bg-fg text-bg" : "text-muted hover:bg-raise")}
            >
              Admin
            </button>
          ) : null}
        </div>
      </div>

      {view === "settings" ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {me ? (
            <div className="shrink-0 px-3 pt-3 sm:px-6 sm:pt-6">
              <ProfileCard me={me} onSaved={setMe} />
              <LeaderboardPrivacyCard nameKey={`${me.displayName}|${me.handle}`} />
            </div>
          ) : null}
          {me ? (
            <div className="shrink-0 px-3 pt-3 sm:px-6 sm:pt-6">
              <div className="mx-auto max-w-xl">
                <AlertsCard />
              </div>
            </div>
          ) : null}
          <SettingsPanel
            theme={theme}
            venue={venue}
            paperOn={paperOn}
            alerts={alerts}
            dnd={dnd}
            slippage={slippage}
            quick={quick}
            quickUsd={quickUsd}
            onPaper={setPaperOn}
            onAlerts={setAlerts}
            onDnd={setDnd}
            onSlippage={setSlippage}
            onQuick={setQuick}
            onQuickUsd={setQuickUsd}
            priority={priority}
            onPriority={(lamports) => {
              setPriority(lamports);
              setPriorityLamports(lamports);
              localStorage.setItem("mt-priority", String(lamports));
            }}
            onVenue={setVenue}
            onChange={(key, value) => setTheme((current) => ({ ...current, [key]: value }))}
            onReset={() => setTheme(DEFAULT_THEME)}
            onImport={(next) => setTheme(next)}
            onClose={() => setView("discover")}
          />
        </div>
      ) : view === "admin" ? (
        <AdminDesk onClose={() => setView("discover")} />
      ) : view === "paper" ? (
        <PaperDesk
          book={book}
          tokens={tokens}
          mission={mission}
          wallet={{ address: walletAddr, sol: solBal, solUsd: solPx }}
          onClose={() => setView("discover")}
          onSell={tradeSell}
          onStops={tradeStops}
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
          onCopySize={(usd) => setBook((current) => ({ ...current, copySize: Math.min(5000, Math.max(5, usd || 5)) }))}
        />
      ) : view === "wallets" ? (
        <WalletDesk
          book={book}
          events={walletEvents}
          onClose={() => setView("discover")}
          onAdd={(address, label) => {
            if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
              toast("That doesn't look like a Solana wallet");
              return;
            }
            setBook((current) =>
              current.wallets.some((wallet) => wallet.address === address)
                ? current
                : { ...current, wallets: [...current.wallets, { address, label: label || "Wallet", copy: false, filter: emptyFilter() }] },
            );
          }}
          onRemove={(address) => setBook((current) => ({ ...current, wallets: current.wallets.filter((wallet) => wallet.address !== address) }))}
          onToggleCopy={(address) =>
            setBook((current) => {
              const wallet = current.wallets.find((item) => item.address === address);
              const turningOn = wallet ? !wallet.copy : false;
              const seen = turningOn
                ? [...(walletEvents[address] ?? []).map((event) => event.id), ...current.seen].slice(0, 300)
                : current.seen;
              return {
                ...current,
                seen,
                wallets: current.wallets.map((item) => (item.address === address ? { ...item, copy: !item.copy } : item)),
              };
            })
          }
          onFilter={(address, patch) =>
            setBook((current) => ({
              ...current,
              wallets: current.wallets.map((wallet) =>
                wallet.address === address ? { ...wallet, filter: { ...wallet.filter, ...patch } } : wallet,
              ),
            }))
          }
          onPick={(event) => setSelected(tokenFromPrint({
            id: event.id,
            time: event.time,
            side: event.side,
            symbol: event.symbol,
            name: event.name,
            address: event.address,
            chain: event.chain,
            pair: event.pair,
            price: event.price,
            usd: event.usd,
            liquidity: event.liquidity,
            marketCap: event.marketCap,
          }))}
        />
      ) : (
      <div className="grid min-h-0 min-w-0 flex-1 gap-3 overflow-hidden p-2 sm:p-3 lg:grid-cols-[272px_minmax(0,1fr)_300px]">
        <section className={cn("min-h-0 min-w-0 flex-col gap-3", pane === "hot" || pane === "traders" ? "flex" : "hidden", "lg:flex")}>
          <div className={cn("min-h-0 flex-col rounded-2xl border border-line bg-panel", pane === "traders" ? "hidden lg:flex" : "flex")}>
            <PanelHead
              title="Hot"
              extra={
                <span className="inline-flex items-center gap-1.5 rounded-full bg-up/10 px-2 py-0.5 text-[11px] font-semibold text-up">
                  <span className="size-1.5 animate-pulse rounded-full bg-up" />
                  Live
                </span>
              }
            />
            <div className="grid grid-cols-2 gap-2 px-3 pb-3">
              {loading && movers.length === 0
                ? Array.from({ length: 6 }).map((_, index) => (
                    <div key={index} className="h-[4.5rem] animate-pulse rounded-xl bg-raise" />
                  ))
                : movers.map((token) => {
                    const move = dollarMove(token, "h24");
                    return (
                      <button
                        key={token.id}
                        type="button"
                        onClick={() => setSelected(token)}
                        className="flex min-w-0 flex-col gap-2 rounded-xl border border-line/60 bg-raise p-2.5 text-left hover:border-line hover:bg-chip"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Mark token={token} className="size-7" />
                          <span className="truncate text-[13px] font-semibold">{token.symbol}</span>
                        </span>
                        <span className="flex min-w-0 items-center justify-between gap-1">
                          <span className={cn("truncate text-[13px] font-semibold tabular-nums", move >= 0 ? "text-up" : "text-down")}>
                            {move >= 0 ? "+" : ""}
                            {money(move)}
                          </span>
                          <SafetyBadge token={token} compact />
                        </span>
                      </button>
                    );
                  })}
            </div>
          </div>
          <div className={cn("min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-panel", pane === "hot" ? "hidden lg:flex" : "flex")}>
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
            />
          </div>
        </section>

        <section className={cn("min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel", pane === "tokens" ? "flex" : "hidden", "lg:flex")}>
          <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-line px-2 py-2 sm:flex-wrap">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={cn(
                  "h-8 shrink-0 rounded-full px-3 text-xs font-medium",
                  filter === item.id ? "bg-fg text-bg shadow-sm" : "text-muted hover:bg-raise hover:text-fg",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-2 py-2">
            <div className="flex items-center rounded-full bg-raise p-0.5">
            {WINDOWS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setWindowKey(item.id)}
                className={cn(
                  "h-6 rounded-full px-2.5 text-[11px] font-medium tabular-nums",
                  windowKey === item.id ? "bg-chip text-fg shadow-sm" : "text-faint hover:text-fg",
                )}
              >
                {item.label}
              </button>
            ))}
            </div>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortId)}
              className="ml-auto h-7 rounded-full border border-line bg-raise px-2.5 text-xs text-fg outline-none hover:border-faint"
            >
              <option value="mcap">Market cap</option>
              <option value="liq">Liquidity</option>
              <option value="age">Age</option>
            </select>
            <select
              value={chain}
              onChange={(event) => setChain(event.target.value)}
              className="h-7 rounded-full border border-line bg-raise px-2.5 text-xs capitalize text-fg outline-none hover:border-faint"
            >
              {chains.map((item) => (
                <option key={item} value={item}>
                  {item === "all" ? "All chains" : item}
                </option>
              ))}
            </select>
            <input
              value={mcMin}
              onChange={(event) => setMcMin(event.target.value.slice(0, 12))}
              onBlur={() => localStorage.setItem("mt-mc-min", mcMin)}
              placeholder="Min MC"
              className="h-7 w-20 rounded-full border border-line bg-raise px-2.5 text-xs outline-none placeholder:text-faint hover:border-faint"
            />
            <input
              value={mcMax}
              onChange={(event) => setMcMax(event.target.value.slice(0, 12))}
              onBlur={() => localStorage.setItem("mt-mc-max", mcMax)}
              placeholder="Max MC"
              className="h-7 w-20 rounded-full border border-line bg-raise px-2.5 text-xs outline-none placeholder:text-faint hover:border-faint"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-2 py-2">
            <input
              value={viewName}
              onChange={(event) => setViewName(event.target.value)}
              placeholder="Save this view"
              className="h-7 w-32 rounded-full border border-line bg-raise px-3 text-xs outline-none placeholder:text-faint hover:border-faint"
            />
            <button type="button" onClick={saveView} className="h-7 rounded-full bg-chip px-3 text-xs font-medium text-fg hover:bg-line">
              Save
            </button>
            {views.map((item) => (
              <button
                key={item.name}
                type="button"
                onClick={() => applyView(item)}
                className="h-7 rounded-full border border-line px-2.5 text-xs text-muted hover:bg-raise hover:text-fg"
              >
                {item.name}
              </button>
            ))}
          </div>
          {filter === "perps" || filter === "pulse" ? null : (
          <div className="eyebrow grid grid-cols-[minmax(0,1fr)_80px_64px] items-center border-b border-line/60 px-3 py-2 sm:grid-cols-[minmax(0,1.4fr)_64px_96px_76px]">
            <span>Token</span>
            <span className="hidden text-right sm:block">Copy</span>
            <span className="text-right">
              <span className="sm:hidden">MCap</span>
              <span className="hidden sm:inline">Market cap</span>
            </span>
            <span className="text-right">{WINDOWS.find((item) => item.id === windowKey)?.label}</span>
          </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {filter === "perps" ? (
              perps.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-faint">Loading perps…</p>
              ) : (
                perps.map((row) => (
                  <div key={row.symbol} className="flex items-center gap-3 border-b border-line/50 px-3 py-3">
                    <span className="grid size-8 place-items-center rounded-full bg-chip text-[10px] font-semibold ring-1 ring-inset ring-fg/10">{row.symbol}</span>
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
            ) : filter === "pulse" ? (
              <PulseBoard tokens={tokens.filter((token) => chain === "all" || token.chain === chain)} onPick={setSelected} />
            ) : loading && tokens.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-faint">Loading live coins…</p>
            ) : error && tokens.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-down">{error}</p>
            ) : visible.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-faint">Nothing in this filter.</p>
            ) : (
              visible.map((token) => {
                const change = changeOf(token, windowKey);
                const hot = token.change.h24 > 40 || token.volume > 1_000_000;
                const starred = watch.includes(token.id);
                return (
                  <div
                    key={token.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelected(token)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") setSelected(token);
                    }}
                    className="group grid w-full grid-cols-[minmax(0,1fr)_80px_64px] items-center border-b border-line/50 px-3 py-2 text-left hover:bg-raise sm:grid-cols-[minmax(0,1.4fr)_64px_96px_76px]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        aria-label={starred ? "Unstar" : "Star"}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleWatch(token);
                        }}
                        className={cn("-ml-1 grid size-6 shrink-0 place-items-center rounded-full text-faint hover:bg-chip hover:text-up", starred && "text-up")}
                      >
                        <Star className="size-3.5" fill={starred ? "currentColor" : "none"} />
                      </button>
                      <Mark token={token} className="size-8" />
                      <span className="min-w-0">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-sm font-semibold tracking-tight">{token.symbol}</span>
                          {hot ? (
                            <span className="shrink-0 rounded bg-hot/15 px-1 text-[10px] font-bold uppercase tracking-wide text-hot">Hot</span>
                          ) : null}
                          <SafetyBadge token={token} />
                        </span>
                        <span className="block truncate text-xs text-faint">
                          {token.name} · {token.chain}
                          {filter === "new" && token.created ? ` · ${ago(token.created)}` : ""}
                        </span>
                      </span>
                    </span>
                    <span className="hidden text-right sm:block">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          copyCa(token.address);
                        }}
                        className="inline-flex h-6 items-center gap-1 rounded-full border border-line px-2 text-[11px] font-medium text-faint hover:border-faint hover:text-fg"
                      >
                        <Copy className="size-3" />
                        CA
                      </button>
                    </span>
                    <span className="text-right text-[13px] font-semibold tabular-nums">{money(token.marketCap)}</span>
                    <span className={cn("text-right text-[13px] font-medium tabular-nums", change >= 0 ? "text-up" : "text-down")}>
                      {pct(change)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section className={cn("min-h-0 min-w-0 flex-col gap-3", pane === "feed" ? "flex" : "hidden", "lg:flex")}>
          <div className="rounded-2xl border border-line bg-panel">
            <PanelHead title="Your positions" />
            {watched.length === 0 ? (
              <p className="mx-3 mb-3 rounded-xl border border-dashed border-line px-3 py-3 text-center text-xs text-faint">Star assets to pin them here</p>
            ) : (
              <div className="max-h-40 overflow-y-auto">
                {watched.map((token) => (
                  <button
                    key={token.id}
                    type="button"
                    onClick={() => setSelected(token)}
                    className="flex w-full items-center gap-2.5 border-t border-line/60 px-3 py-2 text-left hover:bg-raise"
                  >
                    <Mark token={token} className="size-7" />
                    <span className="min-w-0 flex-1 truncate text-sm">{token.symbol}</span>
                    <span className={cn("text-xs font-medium", token.change.h24 >= 0 ? "text-up" : "text-down")}>
                      {pct(token.change.h24)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <TradeTape
            tokens={tokens}
            paperOn={paperOn}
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
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-panel">
            <PanelHead title="Callouts" extra={<span className="text-[11px] text-faint">Tap to open the chart</span>} />
            <div className="min-h-0 flex-1 overflow-y-auto">
              {callouts.map((token) => (
                <button
                  key={token.id}
                  type="button"
                  onClick={() => {
                    setSelected(token);
                    setPane("tokens");
                  }}
                  className="group block w-full border-t border-line/60 px-3 py-3.5 text-left hover:bg-raise"
                >
                  <span className="flex items-center gap-2">
                    <Mark token={token} className="size-7" />
                    <span className="text-sm font-semibold">{token.symbol}</span>
                    <span className="text-xs text-faint">{ago(token.created)}</span>
                    <span className="ml-auto text-[11px] font-semibold text-pay opacity-80 group-hover:opacity-100">Open chart →</span>
                  </span>
                  <span className="mt-2 block text-[13px] leading-relaxed text-muted">
                    {token.description ||
                      `${token.name} is ${pct(token.change.h1)} over the last hour, sitting at ${money(token.marketCap)} market cap.`}
                  </span>
                  {token.header ? (
                    <img src={token.header} alt="" className="mt-2.5 h-32 w-full rounded-xl object-cover ring-1 ring-line" />
                  ) : null}
                  <span className="mt-2.5 flex items-center justify-between rounded-xl border border-line/60 bg-raise px-2.5 py-2 group-hover:bg-chip">
                    <span className="flex items-center gap-2">
                      <Mark token={token} className="size-8" />
                      <span>
                        <span className="block text-sm font-medium">{token.name}</span>
                        <span className="block text-xs text-faint">{token.symbol}</span>
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block text-sm tabular-nums">{price(token.price)}</span>
                      <span className={cn("block text-xs font-medium", token.change.h24 >= 0 ? "text-up" : "text-down")}>
                        {pct(token.change.h24)}
                      </span>
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
      )}

      <footer className="flex h-9 shrink-0 items-center gap-3 border-t border-line text-[11px]">
        <div className="perp-mask min-w-0 flex-1 overflow-hidden">
          {(() => {
            const tape = (perps.length > 0 ? perps : majors).filter((row) => row.price > 0);
            if (tape.length === 0) return <span className="text-faint">Perps loading…</span>;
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
        <div className="flex shrink-0 items-center justify-end gap-3 pr-4">
          <button type="button" className="text-faint hover:text-fg" onClick={() => setLegal("privacy")}>
            Privacy
          </button>
          <button type="button" className="text-faint hover:text-fg" onClick={() => setLegal("terms")}>
            Terms
          </button>
          <a className="text-faint hover:text-fg" href={INSTAGRAM_URL} target="_blank" rel="noreferrer">
            Instagram
          </a>
        </div>
      </footer>

      {selected ? (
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
          wallet={{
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
              void connectWallet(found[0].id)
                .then((address) => {
                  addWallet(address, found[0].name);
                  toast("Wallet connected");
                })
                .catch(() => toast("Wallet connection was cancelled."));
            },
            onTrade: (side, usd) => void tradeLive(selected, side, usd),
            onBuySol: (solAmount) => void tradeLiveSol(selected, solAmount),
          }}
          onInbox={() => setInboxOpen((open) => !open)}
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
          journal={book.fills.filter((fill) => fill.tokenId === selected.id).slice(0, 6)}
          onNote={tradeNote}
          onLiq={(floor) => tradeLiq(selected, floor)}
          quick={quick}
          onQuick={setQuick}
          quickSizes={quickUsd}
          slippageBps={slippage}
          onSlippage={setSlippage}
          seedSol={seedSol}
        >
          <MentionList query={`$${selected.symbol}`} onCopy={copyCa} />
        </CoinChart>
      ) : null}

      {trader ? (
        <TraderPanel
          id={trader}
          followed={followed.includes(trader)}
          onClose={() => setTrader(null)}
          onLocal={(on) =>
            setFollowed((current) =>
              on ? (current.includes(trader) ? current : [...current, trader]) : current.filter((handle) => handle !== trader),
            )
          }
        />
      ) : null}

      {inboxOpen ? (
        <div className="shadow-pop fixed right-3 top-16 z-50 w-[min(calc(100vw-1.5rem),22rem)] overflow-hidden rounded-2xl border border-line bg-panel">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <h2 className="text-sm font-semibold tracking-tight">Notifications</h2>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => void toggleAlerts()} className="h-8 rounded-full bg-chip px-3.5 text-xs font-medium hover:bg-line">
                {alerts ? "Alerts on" : "Alerts off"}
              </button>
              <button type="button" aria-label="Close notifications" onClick={() => setInboxOpen(false)} className="grid size-8 place-items-center rounded-full text-base leading-none text-faint hover:bg-raise hover:text-fg">
                ×
              </button>
            </div>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notes.length === 0 ? (
              <p className="px-3 py-6 text-sm text-muted">Nothing yet. Turn alerts on, then tap a popup to open it here.</p>
            ) : (
              notes.map((note) => (
                <div
                  key={note.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => revealRef.current(note)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") revealRef.current(note);
                  }}
                  className="block w-full border-t border-line px-3 py-2 text-left"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className={cn("text-sm font-medium", !note.read && "text-fg")}>{note.title}</span>
                    <span className="flex items-center gap-1">
                      <span className="shrink-0 text-xs text-faint">{ago(note.at)}</span>
                      <span
                        role="button"
                        tabIndex={0}
                        aria-label="Dismiss notification"
                        onClick={(event) => {
                          event.stopPropagation();
                          setNotes((current) => {
                            const next = current.filter((item) => item.id !== note.id);
                            localStorage.setItem("mt-notes", JSON.stringify(next));
                            return next;
                          });
                        }}
                        className="grid size-6 place-items-center rounded-full text-sm text-faint"
                      >
                        ×
                      </span>
                    </span>
                  </span>
                  <span className={cn("mt-1 block text-xs text-muted", activeNote === note.id ? "" : "truncate")}>{note.body}</span>
                  {activeNote === note.id ? <span className="mt-1 block text-xs text-pay">Opened</span> : null}
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}

      {legal ? (
        <dialog open className="fixed inset-0 z-50 grid h-dvh w-full max-w-none place-items-center bg-bg/70 p-4 backdrop-blur-sm" onClick={() => setLegal(null)}>
          <div
            className="shadow-pop max-h-full w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-panel p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[1.625rem] font-normal leading-tight tracking-tight">{legal === "privacy" ? "Privacy" : "Terms"}</h2>
              <button type="button" className="h-8 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg" onClick={() => setLegal(null)}>
                Close
              </button>
            </div>
            {legal === "privacy" ? <PrivacyBody /> : <TermsBody />}
          </div>
        </dialog>
      ) : null}
    </div>
  );
}

function sentToast(side: string, signature: string) {
  toast(`${side} sent`, {
    description: shortAddr(signature),
    action: {
      label: "Solscan",
      onClick: () => window.open(`https://solscan.io/tx/${signature}`, "_blank", "noopener,noreferrer"),
    },
  });
}

function parseMc(raw: string) {
  const text = raw.trim().toLowerCase().replace(/[$,\s]/g, "");
  if (!text) return 0;
  const mult = text.endsWith("b") ? 1e9 : text.endsWith("m") ? 1e6 : text.endsWith("k") ? 1e3 : 1;
  const n = Number(text.replace(/[kmb]$/, ""));
  return Number.isFinite(n) && n > 0 ? n * mult : 0;
}

function LegalBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-4">
      <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
      <div className="mt-1 space-y-2 text-sm leading-relaxed text-muted">{children}</div>
    </section>
  );
}

function TermsBody() {
  return (
    <div>
      <p className="mt-2 text-xs text-faint">Last updated 12 November 2026</p>
      <LegalBlock title="What this is">
        <p>
          MemeTrack is a read-only tracker. It shows public market data, a paper-trading leaderboard, and a simple
          perpetuals quote strip. It does not custody funds, execute trades, or act as your broker, agent, or advisor.
        </p>
      </LegalBlock>
      <LegalBlock title="Risk">
        <p>
          Memecoins can go to zero. Prices, liquidity, and rug labels come from third-party feeds and can be wrong,
          delayed, or incomplete. A “Good” rug label is not a guarantee. Perpetual quotes on the bottom bar are
          indicative only and are not an offer to trade.
        </p>
        <p>Nothing on MemeTrack is financial, legal, or tax advice. You are responsible for your own decisions and losses.</p>
      </LegalBlock>
      <LegalBlock title="Who can use it">
        <p>
          You must be at least 18 and allowed to use a crypto information site where you live. Do not use MemeTrack if
          doing so would break the law in your location.
        </p>
      </LegalBlock>
      <LegalBlock title="Data and links">
        <p>
          Coin prices, charts, and rug checks are pulled from public APIs. The trader board ranks MemeTrack accounts by
          paper-trading results only. Paper trades use pretend money and say nothing about anyone's real wallet. External links (Instagram and chart sites)
          are third-party services we do not control.
        </p>
      </LegalBlock>
      <LegalBlock title="Your use">
        <p>
          Do not scrape the site in a way that overloads it, do not misrepresent MemeTrack as an exchange, and do not
          use it to spread false market information. We can change or remove features at any time.
        </p>
      </LegalBlock>
      <LegalBlock title="No warranty">
        <p>
          The site is provided as is. We do not promise it will be accurate, available, or error-free. To the extent
          the law allows, we are not liable for trading losses, missed data, or downtime.
        </p>
      </LegalBlock>
    </div>
  );
}

function PrivacyBody() {
  return (
    <div>
      <p className="mt-2 text-xs text-faint">Last updated 12 November 2026</p>
      <LegalBlock title="What we store">
        <p>
          An account holds your name, email, handle, bio, display name, location, and profile picture. Each paper trade is also saved to your account (coin, size, time and the server's price) to rank the trader leaderboard, where others see your display name or handle and your paper results. You can hide yourself in Settings. Stars, wallets, alerts, and theme colors stay in this browser.
        </p>
      </LegalBlock>
      <LegalBlock title="What we do not collect">
        <p>
          We do not take custody of a wallet or store private keys. A Solana buy or sell is a Jupiter swap you sign in your own wallet. A 0.5% fee is taken in SOL on that swap. We do not sell personal data.
        </p>
      </LegalBlock>
      <LegalBlock title="Third-party feeds">
        <p>
          When the page loads coins, perps, or a rug check, your browser talks directly to public market APIs
          (DexScreener, Coinbase, RugCheck, and similar). Those services see a normal web request from your device and
          handle it under their own policies.
        </p>
      </LegalBlock>
      <LegalBlock title="Cookies">
        <p>
          MemeTrack does not set its own tracking cookies. Your browser or the preview host may set technical cookies
          needed to serve the page. You can block cookies in your browser settings.
        </p>
      </LegalBlock>
      <LegalBlock title="Age">
        <p>MemeTrack is not for anyone under 18. If a minor has used it, close the tab and clear site data.</p>
      </LegalBlock>
      <LegalBlock title="Your choices">
        <p>
          Clear this site’s local data to remove stars, follows, paper trades, and theme settings. Account profile stays until you delete the account with an admin.
        </p>
      </LegalBlock>
    </div>
  );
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

function Stat({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="rounded-xl border border-line/60 bg-raise px-2.5 py-2">
      <div className="text-[11px] text-faint">{label}</div>
      <div className={cn("text-sm font-semibold tabular-nums", tone === "up" && "text-up", tone === "down" && "text-down")}>
        {value}
      </div>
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
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
      <input
        ref={inputRef}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Search for tokens, perps or traders..."
        className="h-9 w-full rounded-full border border-line bg-raise/70 pr-16 pl-9 text-sm outline-none placeholder:text-faint hover:border-faint/60 focus:bg-panel"
      />
      <kbd className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md border border-line bg-panel px-1.5 font-sans text-[11px] text-faint">/</kbd>
      {open && query.trim().length > 0 ? (
        <div className="shadow-pop absolute top-11 z-40 max-h-96 w-full overflow-y-auto rounded-2xl border border-line bg-panel p-1.5">
          <p className="eyebrow px-2 pt-1.5 pb-1">Traders</p>
          {traders.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted">No traders for that name.</p>
          ) : (
            traders.map((person) => (
              <button
                key={person.id}
                type="button"
                onClick={() => onTrader(person)}
                className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left hover:bg-raise"
              >
                <Face name={person.name} />
                <span className="min-w-0 flex-1 truncate text-sm">{person.name}</span>
                <span className={cn("text-xs tabular-nums", person.pnl >= 0 ? "text-up" : "text-down")}>{pnl(person.pnl)}</span>
              </button>
            ))
          )}
          <p className="eyebrow px-2 pt-3 pb-1">Tokens</p>
          {searching ? <p className="px-3 py-2 text-sm text-muted">Searching…</p> : null}
          {hits.map((token) => (
            <button
              key={token.id}
              type="button"
              onClick={() => onToken(token)}
              className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left hover:bg-raise"
            >
              <Mark token={token} className="size-7" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{token.symbol}</span>
                <span className="block truncate text-xs text-faint">{token.chain}</span>
              </span>
              <SafetyBadge token={token} />
              <span className={cn("text-xs", token.change.h24 >= 0 ? "text-up" : "text-down")}>{pct(token.change.h24)}</span>
            </button>
          ))}
          {!searching && hits.length === 0 ? <p className="px-3 py-2 text-sm text-muted">No token matches.</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function SettingsPanel({
  theme,
  venue,
  paperOn,
  alerts,
  dnd,
  slippage,
  quick,
  quickUsd,
  priority,
  onPaper,
  onAlerts,
  onDnd,
  onSlippage,
  onQuick,
  onQuickUsd,
  onPriority,
  onVenue,
  onChange,
  onReset,
  onImport,
  onClose,
}: {
  theme: Theme;
  venue: VenueId;
  paperOn: boolean;
  alerts: boolean;
  dnd: boolean;
  slippage: number;
  quick: boolean;
  quickUsd: number[];
  priority: number;
  onPaper: (on: boolean) => void;
  onAlerts: (on: boolean) => void;
  onDnd: (on: boolean) => void;
  onSlippage: (bps: number) => void;
  onQuick: (on: boolean) => void;
  onQuickUsd: (sizes: number[]) => void;
  onPriority: (lamports: number) => void;
  onVenue: (venue: VenueId) => void;
  onChange: (key: keyof Theme, value: string) => void;
  onReset: () => void;
  onImport: (theme: Theme) => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState("");
  const [sizeDraft, setSizeDraft] = useState<string[] | null>(null);
  const share = btoa(unescape(encodeURIComponent(JSON.stringify(theme))));
  const sizes = sizeDraft ?? quickUsd.map((size) => String(size));

  function copyCode() {
    navigator.clipboard?.writeText(share).then(
      () => toast("Theme code copied"),
      () => toast("Couldn't copy the theme code"),
    );
  }

  function applyCode() {
    try {
      const parsed = JSON.parse(decodeURIComponent(escape(atob(code.trim())))) as Partial<Theme>;
      const next = { ...DEFAULT_THEME };
      for (const field of THEME_FIELDS) {
        const value = parsed[field.key];
        if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)) next[field.key] = value;
      }
      onImport(next);
      toast("Theme applied");
    } catch {
      toast("That theme code is not valid");
    }
  }

  return (
    <div className="shrink-0 p-3 sm:p-6">
      <div className="mx-auto flex max-w-xl flex-col gap-3">
        <section className="rounded-2xl border border-line bg-panel p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[1.625rem] font-normal leading-tight tracking-tight">Primary trading network</h2>
            <button type="button" className="h-8 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg" onClick={onClose}>
              Done
            </button>
          </div>
          <p className="mt-1 text-sm text-muted">Saved on this device. They come back after a reload.</p>
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {VENUES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onVenue(item.id)}
                className={cn(
                  "rounded-xl px-3 py-3 text-left",
                  venue === item.id ? "bg-fg text-bg" : "bg-raise text-fg",
                )}
              >
                <span className="block text-sm font-semibold">{item.label}</span>
                <span className={cn("mt-1 block text-xs", venue === item.id ? "opacity-70" : "text-faint")}>{item.blurb}</span>
              </button>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
            <div>
              <p className="text-sm font-semibold">Paper trade</p>
              <p className="text-xs text-faint">
                Practice with a $10,000 account. Risky and Bad coins can still be bought. The rug note is informational.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onPaper(!paperOn)}
              className={cn("h-8 min-w-14 shrink-0 rounded-full px-3 text-xs font-semibold", paperOn ? "bg-fg text-bg" : "border border-line text-muted hover:text-fg")}
            >
              {paperOn ? "On" : "Off"}
            </button>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
            <div>
              <p className="text-sm font-semibold">Do not disturb</p>
              <p className="text-xs text-faint">No popups and no browser alerts. Hits still land in the inbox.</p>
            </div>
            <button
              type="button"
              onClick={() => onDnd(!dnd)}
              className={cn("h-8 min-w-14 shrink-0 rounded-full px-3 text-xs font-semibold", dnd ? "bg-fg text-bg" : "border border-line text-muted hover:text-fg")}
            >
              {dnd ? "On" : "Off"}
            </button>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
            <div>
              <p className="text-sm font-semibold">Price alerts</p>
              <p className="text-xs text-faint">Watchlist moves and armed prices. Quiet while do not disturb is on.</p>
            </div>
            <button
              type="button"
              onClick={() => onAlerts(!alerts)}
              className={cn("h-8 min-w-14 shrink-0 rounded-full px-3 text-xs font-semibold", alerts ? "bg-fg text-bg" : "border border-line text-muted hover:text-fg")}
            >
              {alerts ? "On" : "Off"}
            </button>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
            <div>
              <p className="text-sm font-semibold">Quick buy and sell</p>
              <p className="text-xs text-faint">Size chips trade immediately. Off, they only fill the amount box.</p>
            </div>
            <button
              type="button"
              onClick={() => onQuick(!quick)}
              className={cn("h-8 min-w-14 shrink-0 rounded-full px-3 text-xs font-semibold", quick ? "bg-fg text-bg" : "border border-line text-muted hover:text-fg")}
            >
              {quick ? "On" : "Off"}
            </button>
          </div>
          <div className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
            <p className="text-sm font-semibold">Wallet slippage</p>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {[50, 100, 150, 300].map((bps) => (
                <button
                  key={bps}
                  type="button"
                  onClick={() => onSlippage(bps)}
                  className={cn("h-9 rounded-xl text-xs font-semibold tabular-nums", slippage === bps ? "bg-fg text-bg shadow-sm" : "border border-line bg-panel text-muted hover:text-fg")}
                >
                  {(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
            <p className="text-sm font-semibold">Priority fee</p>
            <p className="text-xs text-faint">Extra SOL tip on wallet swaps so they land faster. Off uses the normal network fee.</p>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {[
                { lamports: 0, label: "Off" },
                { lamports: 50_000, label: "Low" },
                { lamports: 200_000, label: "Med" },
                { lamports: 1_000_000, label: "High" },
              ].map((item) => (
                <button
                  key={item.lamports}
                  type="button"
                  onClick={() => onPriority(item.lamports)}
                  className={cn("h-9 rounded-xl text-xs font-semibold tabular-nums", priority === item.lamports ? "bg-fg text-bg shadow-sm" : "border border-line bg-panel text-muted hover:text-fg")}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
            <p className="text-sm font-semibold">Paper buy sizes</p>
            <p className="text-xs text-faint">Paper buy chips, in dollars. Wallet buys use 0.01, 0.1, 1 and 10 SOL.</p>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {sizes.map((size, index) => (
                <input
                  key={index}
                  value={size}
                  inputMode="decimal"
                  aria-label={`Quick size ${index + 1}`}
                  onChange={(event) => {
                    const next = [...sizes];
                    next[index] = event.target.value.replace(/[^0-9.]/g, "").slice(0, 8);
                    setSizeDraft(next);
                  }}
                  onBlur={() => {
                    const next = sizes.map((item, i) => {
                      const value = Number(item);
                      return value > 0 ? Math.min(1_000_000, Math.round(value)) : [10, 100, 500, 1000][i];
                    });
                    setSizeDraft(null);
                    onQuickUsd(next);
                  }}
                  className="h-10 rounded-xl border border-line bg-raise px-2 text-center text-sm outline-none"
                />
              ))}
            </div>
          </div>
        </section>
        <section className="rounded-2xl border border-line bg-panel p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-[1.625rem] font-normal leading-tight tracking-tight">Theme</h2>
        </div>
        <p className="mt-1 text-sm text-muted">Dark, grey, slate, and light sets. Changes apply immediately.</p>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {THEME_PRESETS.map((preset) => {
            const selected = THEME_FIELDS.every((field) => preset.theme[field.key].toLowerCase() === theme[field.key].toLowerCase());
            return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onImport(preset.theme)}
              className={cn("rounded-xl border px-3 py-2.5 text-left", selected ? "border-fg bg-fg text-bg" : "border-line/60 bg-raise hover:border-faint")}
            >
              <span className="flex items-center gap-2">
                <span className="size-4 shrink-0 rounded-full ring-1 ring-fg/20" style={{ background: preset.theme.hot }} />
                <span className="text-sm font-semibold">{preset.label}</span>
              </span>
            </button>
            );
          })}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {THEME_FIELDS.map((field) => (
            <label key={field.key} className="flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-raise px-3 py-2">
              <span className="text-sm">{field.label}</span>
              <span className="flex items-center gap-2">
                <span className="font-mono text-[11px] uppercase text-faint">{theme[field.key]}</span>
                <input
                  type="color"
                  value={theme[field.key]}
                  onChange={(event) => onChange(field.key, event.target.value)}
                  className="size-8 cursor-pointer rounded-md border border-line bg-transparent"
                />
              </span>
            </label>
          ))}
        </div>
        <div className="mt-4 rounded-xl border border-line/60 bg-raise p-3.5">
          <p className="eyebrow">Share this theme</p>
          <p className="mt-1 break-all text-xs text-muted">{share}</p>
          <button type="button" onClick={copyCode} className="mt-2 h-8 rounded-full bg-chip px-3.5 text-xs font-medium hover:bg-line">
            Copy code
          </button>
          <input
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="Paste a theme code"
            className="mt-2 h-9 w-full rounded-xl border border-line bg-raise px-3 text-xs outline-none placeholder:text-faint"
          />
          <button type="button" onClick={applyCode} className="mt-2 h-8 rounded-full bg-chip px-3.5 text-xs font-medium hover:bg-line">
            Apply code
          </button>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="mt-4 h-10 w-full rounded-full bg-fg text-sm font-semibold text-bg hover:opacity-90"
        >
          Restore default
        </button>
        </section>
      </div>
    </div>
  );
}

function PerpsPanel({ rows, onClose }: { rows: Perp[]; onClose: () => void }) {
  const chains = rows.filter((row) => row.group === "chain");
  const stocks = rows.filter((row) => row.group === "stock");
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
      <div className="mx-auto flex max-w-3xl flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-[1.625rem] font-normal leading-tight tracking-tight">Perpetuals</h2>
          <button type="button" className="h-8 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg" onClick={onClose}>
            Back
          </button>
        </div>
        <section className="rounded-2xl border border-line bg-panel">
          <PanelHead title="Chains" extra={<span className="text-xs text-faint">BTC · XRP · SOL · ETH · BNB</span>} />
          {chains.length === 0 ? <p className="px-3 pb-3 text-sm text-muted">Loading quotes…</p> : chains.map((row) => <PerpRow key={row.symbol} row={row} />)}
        </section>
        <section className="rounded-2xl border border-line bg-panel">
          <PanelHead title="AI and crypto-linked stocks" extra={<span className="text-xs text-faint">moves that pull memecoins</span>} />
          {stocks.length === 0 ? <p className="px-3 pb-3 text-sm text-muted">Loading quotes…</p> : stocks.map((row) => <PerpRow key={row.symbol} row={row} />)}
        </section>
      </div>
    </div>
  );
}

function PerpRow({ row }: { row: Perp }) {
  return (
    <div className="flex items-center gap-3 border-t border-line px-3 py-3">
      <span className="grid size-9 place-items-center rounded-full bg-chip text-[10px] font-semibold ring-1 ring-inset ring-fg/10">{row.symbol.slice(0, 3)}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{row.symbol}</span>
        <span className="block truncate text-xs text-faint">{row.name}</span>
      </span>
      <span className="text-sm tabular-nums">{price(row.price)}</span>
      <span className={cn("w-16 text-right text-sm font-medium tabular-nums", row.change >= 0 ? "text-up" : "text-down")}>
        {pct(row.change)}
      </span>
    </div>
  );
}
