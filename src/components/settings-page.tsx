import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowLeftRight, Bell, BookOpen, Check, Download, Eye, GraduationCap, LayoutDashboard, RotateCcw, Search, Shield, SlidersHorizontal, Upload, User, Wallet, X, type LucideIcon } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { ProfileCard } from "@/components/admin-desk";
import { AlertsCard } from "@/components/alerts-card";
import { LeaderboardPrivacyCard } from "@/components/leaderboard";
import { ReferralCard } from "@/components/referral-card";
import { AccountDataCard } from "@/components/account-data-card";
import { SecurityCard } from "@/components/security-card";
import { FeedbackCard } from "@/components/feedback";
import { InstallAppCard } from "@/components/install-app";
import type { LegalDoc } from "@/components/legal";
import { INSTAGRAM_URL } from "@/lib/instagram";
import { Segmented, SettingRow, Switch } from "@/components/controls";
import { WalletManager, type WalletActions } from "@/components/wallet-bar";
import { LayoutEditor } from "@/components/desk-layout";
import type { DeskLayoutApi } from "@/lib/use-desk-layout";
import { exportDeviceSettings, importDeviceSettings, resetDeviceSettings, searchSettings, type SettingsEntry } from "@/lib/settings-tools";
import { useA11yPrefs, type ButtonShape, type TextSize } from "@/lib/a11y";
import type { Me } from "@/lib/accounts";
import { reapplyTheme, DEFAULT_THEME, THEME_FIELDS, THEME_PRESETS, type Theme } from "@/lib/themes";
import { VENUES, type VenueId } from "@/lib/venues";
import { cn } from "@/lib/utils";
import { COIN_COLUMN_CHOICES, DESK_TABS, START_FILTERS, type CoinView, type Density, type DeskTabId, type PageWidth, type StartFilter, type StartWindow } from "@/lib/desk-prefs-core";
import { useDeskPrefs } from "@/lib/use-desk-prefs";
import { SWAP_FEE_BPS, SWAP_FEE_LABEL } from "@/lib/swap-fee";
import { SwapPrefsControls } from "@/components/swap-status";
import type { PrioritySetting } from "@/lib/swap-core";

export type SettingsTab = "account" | "wallets" | "trading" | "alerts" | "desk" | "layout" | "display" | "privacy";

const TABS: { id: SettingsTab; label: string; blurb: string; icon: LucideIcon }[] = [
  { id: "account", label: "Account", blurb: "Profile, security, plan and invites", icon: User },
  { id: "wallets", label: "Wallets", blurb: "Add, switch and remove", icon: Wallet },
  { id: "trading", label: "Trading", blurb: "Paper, slippage, fees", icon: ArrowLeftRight },
  { id: "alerts", label: "Alerts", blurb: "In-app, phone, Telegram", icon: Bell },
  { id: "desk", label: "Desk", blurb: "Start page, tabs, coin list", icon: SlidersHorizontal },
  { id: "layout", label: "Layout", blurb: "Desk panels and sizes", icon: LayoutDashboard },
  { id: "display", label: "Display", blurb: "Theme, text, motion", icon: Eye },
  { id: "privacy", label: "Privacy & data", blurb: "Leaderboard, backup, reset", icon: Shield },
];

const TAB_KEY = "mt-settings-tab";

function isTab(value: string | null): value is SettingsTab {
  return TABS.some((tab) => tab.id === value);
}


const BUTTON_SHAPES: { id: ButtonShape; label: string }[] = [
  { id: "standard", label: "Standard" },
  { id: "square", label: "Square" },
  { id: "round", label: "Round" },
];

const TEXT_SIZES: { id: TextSize; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "large", label: "Large" },
  { id: "larger", label: "Larger" },
  { id: "largest", label: "Largest" },
];

export type SettingsProps = {
  me: Me | null;
  meReady: boolean;
  onMe: (me: Me) => void;
  wallet: WalletActions;
  theme: Theme;
  venue: VenueId;
  paperOn: boolean;
  alerts: boolean;
  dnd: boolean;
  slippage: number;
  quick: boolean;
  quickUsd: number[];
  priority: PrioritySetting;
  onPaper: (on: boolean) => void;
  onAlerts: (on: boolean) => void;
  onDnd: (on: boolean) => void;
  onSlippage: (bps: number) => void;
  onQuick: (on: boolean) => void;
  onQuickUsd: (sizes: number[]) => void;
  onPriority: (setting: PrioritySetting) => void;
  onVenue: (venue: VenueId) => void;
  onThemeField: (key: keyof Theme, value: string) => void;
  onThemeReset: () => void;
  onThemeImport: (theme: Theme) => void;
  onOpenTracker: () => void;
  onClose: () => void;
  /** The desk layout (panels, sizes), edited in the Layout tab. */
  deskLayout: DeskLayoutApi;
  /** Phones hide these in the header, so Settings ends with them. */
  onLegal?: (doc: LegalDoc) => void;
  onSignOut?: () => void;
  /** Getting started: restart the first-trade guide, open the Guides sheet. */
  onStartGuide?: () => void;
  onGuides?: () => void;
  /** Opens the Learn course view. */
  onLearn?: () => void;
};

export function SettingsPage(props: SettingsProps) {
  const { me, meReady, onClose } = props;
  const [tab, setTab] = useState<SettingsTab>("account");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(TAB_KEY);
      if (isTab(saved)) setTab(saved);
    } catch {
      /* default tab */
    }
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  function pick(next: SettingsTab) {
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      /* not saved */
    }
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = -1;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % TABS.length;
    if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = TABS.length - 1;
    if (next < 0) return;
    event.preventDefault();
    pick(TABS[next].id);
    tabRefs.current[next]?.focus();
  }

  const current = TABS.find((item) => item.id === tab) ?? TABS[0];
  const [find, setFind] = useState("");
  const [findIndex, setFindIndex] = useState(0);
  const results = searchSettings(find);
  const findId = "settings-find-results";

  function jump(entry: SettingsEntry) {
    pick(entry.tab);
    setFind("");
    setFindIndex(0);
    // Wait for the tab's cards to render, then bring the match into view.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const panel = document.getElementById(`settings-panel-${entry.tab}`);
        if (!panel) return;
        const want = entry.label.toLowerCase();
        const nodes = Array.from(panel.querySelectorAll<HTMLElement>("[data-find], h2, h3, p.font-semibold"));
        const hit =
          nodes.find((node) => (node.dataset.find ?? node.textContent ?? "").trim().toLowerCase() === want) ??
          nodes.find((node) => (node.textContent ?? "").trim().toLowerCase().startsWith(want));
        const box = (hit?.closest("[data-find]") as HTMLElement | null) ?? (hit?.closest("section") as HTMLElement | null) ?? hit ?? panel;
        box.scrollIntoView({ block: "center", behavior: "smooth" });
        box.classList.remove("find-flash");
        void box.offsetWidth;
        box.classList.add("find-flash");
        const control = box.querySelector<HTMLElement>("button, input, select, [tabindex='0']");
        (control ?? document.getElementById(`settings-tab-${entry.tab}`))?.focus({ preventScroll: true });
      }),
    );
  }

  function onFindKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && results.length) {
      event.preventDefault();
      setFindIndex((i) => (i + 1) % results.length);
    } else if (event.key === "ArrowUp" && results.length) {
      event.preventDefault();
      setFindIndex((i) => (i - 1 + results.length) % results.length);
    } else if (event.key === "Enter" && results[findIndex]) {
      event.preventDefault();
      jump(results[findIndex]);
    } else if (event.key === "Escape" && find) {
      event.preventDefault();
      event.stopPropagation();
      setFind("");
    }
  }

  // On phones the tabs are a sideways strip: keep the selected one in view.
  useEffect(() => {
    const index = TABS.findIndex((item) => item.id === tab);
    const node = tabRefs.current[index];
    const strip = node?.parentElement;
    if (!node || !strip || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollLeft = node.offsetLeft - (strip.clientWidth - node.offsetWidth) / 2;
  }, [tab]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-6 sm:py-6">
        <div className="flex items-center justify-between gap-3">
          <h1 ref={headingRef} tabIndex={-1} className="font-display text-[2rem] font-bold leading-tight tracking-[-0.03em] outline-none">
            Settings
          </h1>
          <button
            type="button"
            className="h-10 rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg"
            onClick={onClose}
          >
            Done
          </button>
        </div>
        <p className="mt-1 text-sm text-muted">
          Changes save as you go. Account, alerts, privacy and your desk layout follow your sign-in. The rest stays on this device.
        </p>

        <div className="relative mt-4 max-w-xl">
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input
            type="text"
            enterKeyHint="search"
            value={find}
            onChange={(event) => {
              setFind(event.target.value.slice(0, 60));
              setFindIndex(0);
            }}
            onKeyDown={onFindKey}
            placeholder="Search settings, like slippage or telegram"
            aria-label="Search settings"
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls={findId}
            aria-activedescendant={results[findIndex] ? `${findId}-${findIndex}` : undefined}
            autoComplete="off"
            className="h-11 w-full rounded-full border border-line bg-raise pl-10 pr-10 text-sm outline-none placeholder:text-faint hover:border-faint focus:border-faint"
          />
          {find ? (
            <button
              type="button"
              onClick={() => setFind("")}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-faint hover:bg-chip hover:text-fg"
            >
              <X aria-hidden className="size-4" />
            </button>
          ) : null}
          {find.trim() ? (
            <ul
              id={findId}
              role="listbox"
              aria-label="Matching settings"
              className="absolute inset-x-0 top-full z-20 mt-1.5 overflow-hidden rounded-2xl border border-line bg-panel py-1 shadow-xl"
            >
              {results.length === 0 ? (
                <li className="px-4 py-3 text-sm text-faint">Nothing matches “{find.trim()}”.</li>
              ) : (
                results.map((entry, index) => {
                  const tabInfo = TABS.find((item) => item.id === entry.tab);
                  const Icon = tabInfo?.icon ?? Search;
                  return (
                    <li
                      key={`${entry.tab}-${entry.label}`}
                      id={`${findId}-${index}`}
                      role="option"
                      aria-selected={index === findIndex}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => jump(entry)}
                      onMouseEnter={() => setFindIndex(index)}
                      className={cn("flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm", index === findIndex ? "bg-raise text-fg" : "text-muted")}
                    >
                      <Icon aria-hidden className="size-4 shrink-0 text-faint" />
                      <span className="min-w-0 flex-1 truncate font-medium text-fg">{entry.label}</span>
                      <span className="shrink-0 text-xs text-faint">{tabInfo?.label}</span>
                    </li>
                  );
                })
              )}
            </ul>
          ) : null}
        </div>

        <div className="mt-5 grid gap-5 md:grid-cols-[13.5rem_minmax(0,1fr)] md:gap-8">
          <div
            role="tablist"
            aria-label="Settings sections"
            aria-orientation="vertical"
            className="settings-tabs no-scrollbar fade-x relative -mx-3 flex gap-1 overflow-x-auto px-3 md:sticky md:top-0 md:mx-0 md:flex-col md:self-start md:overflow-visible md:px-0"
          >
            {TABS.map((item, index) => {
              const selected = item.id === tab;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  ref={(node) => {
                    tabRefs.current[index] = node;
                  }}
                  id={`settings-tab-${item.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`settings-panel-${item.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => pick(item.id)}
                  onKeyDown={(event) => onTabKey(event, index)}
                  className={cn(
                    "flex min-h-10 shrink-0 items-center gap-2.5 rounded-full px-3.5 text-left text-sm font-medium md:min-h-12 md:rounded-xl md:px-3",
                    selected ? "bg-hot text-bg" : "text-muted hover:bg-raise hover:text-fg",
                  )}
                >
                  <Icon aria-hidden className="size-4 shrink-0" />
                  <span className="min-w-0">
                    <span className="block">{item.label}</span>
                    <span className={cn("hidden truncate text-xs font-normal md:block", selected ? "opacity-70" : "text-muted")}>{item.blurb}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div
            role="tabpanel"
            id={`settings-panel-${current.id}`}
            aria-labelledby={`settings-tab-${current.id}`}
            className="flex min-w-0 max-w-2xl flex-col gap-3"
          >
            <h2 className="sr-only">{current.label}</h2>
            {tab === "account" ? <AccountSection {...props} /> : null}
            {tab === "wallets" ? <WalletsSection {...props} /> : null}
            {tab === "trading" ? <TradingSection {...props} /> : null}
            {tab === "alerts" ? <AlertsSection {...props} /> : null}
            {tab === "desk" ? <DeskSection /> : null}
            {tab === "layout" ? <LayoutSection {...props} /> : null}
            {tab === "display" ? <DisplaySection {...props} /> : null}
            {tab === "privacy" ? <PrivacySection {...props} /> : null}
            {meReady && me === null && (tab === "account" || tab === "alerts" || tab === "privacy") ? <SignInNote /> : null}
          </div>
        </div>
        <nav aria-label="Legal" className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pb-2 text-xs text-muted sm:hidden">
          {props.onLegal ? (
            <>
              <button type="button" className="min-h-10 hover:text-fg" onClick={() => props.onLegal?.("privacy")}>
                Privacy
              </button>
              <button type="button" className="min-h-10 hover:text-fg" onClick={() => props.onLegal?.("terms")}>
                Terms
              </button>
              <button type="button" className="min-h-10 hover:text-fg" onClick={() => props.onLegal?.("risk")}>
                Risk
              </button>
            </>
          ) : null}
          <Link to="/status" className="inline-flex min-h-10 items-center hover:text-fg">
            Status
          </Link>
          <Link to="/track-record" className="inline-flex min-h-10 items-center hover:text-fg">
            Track record
          </Link>
          <Link to="/developers" className="inline-flex min-h-10 items-center hover:text-fg">
            API &amp; widgets
          </Link>
          <a className="inline-flex min-h-10 items-center hover:text-fg" href={INSTAGRAM_URL} target="_blank" rel="noreferrer">
            Instagram
          </a>
          {me && props.onSignOut ? (
            <button type="button" className="min-h-10 hover:text-fg" onClick={props.onSignOut}>
              Sign out
            </button>
          ) : null}
        </nav>
      </div>
    </div>
  );
}

function Card({ title, note, children, action, className }: { title: string; note?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <section data-find={title} className={cn("rounded-2xl border border-line bg-panel p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-display text-[1.5rem] font-bold leading-tight tracking-[-0.03em]">{title}</h3>
        {action}
      </div>
      {note ? <p className="mt-1 text-sm text-muted">{note}</p> : null}
      {children ? <div className="mt-4 flex flex-col gap-3">{children}</div> : null}
    </section>
  );
}

function SignInNote() {
  return (
    <section className="rounded-2xl border border-line bg-panel p-5">
      <p className="text-sm font-semibold">Sign in to see these settings</p>
      <p className="mt-1 text-sm text-muted">Profile, invites, phone alerts and leaderboard privacy are saved to your account.</p>
      <Link to="/login" className="mt-3 inline-flex h-10 items-center rounded-full bg-fg px-4 text-sm font-semibold text-bg">
        Sign in
      </Link>
    </section>
  );
}

/* ---------- Account ---------- */

function AccountSection({ me, onMe }: SettingsProps) {
  if (!me) return null;
  const plan = me.plan === "free" ? "Free" : me.plan.charAt(0).toUpperCase() + me.plan.slice(1);
  return (
    <>
      <ProfileCard me={me} onSaved={onMe} />
      <SecurityCard />
      <Card
        title="Plan"
        note={me.plan === "free" ? "You're on the free desk. Paper trading, charts and alerts stay free." : `You're on ${plan}.`}
        action={
          <Link to="/pricing" className="inline-flex h-10 shrink-0 items-center rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
            {me.plan === "free" ? "See plans" : "Billing"}
          </Link>
        }
      />
      <ReferralCard />
      <FeedbackCard />
    </>
  );
}

/* ---------- Wallets ---------- */

function WalletsSection({ wallet, onOpenTracker }: SettingsProps) {
  return (
    <>
      <Card title="Your wallets">
        <WalletManager {...wallet} />
      </Card>
      <Card
        title="Wallet tracker"
        note="Follow other wallets, see their buys and sells, and copy them on paper."
        action={
          <button
            type="button"
            onClick={onOpenTracker}
            className="h-10 shrink-0 rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg"
          >
            Open tracker
          </button>
        }
      />
    </>
  );
}

/* ---------- Trading ---------- */

function TradingSection(props: SettingsProps) {
  const { venue, paperOn, quick, slippage, priority, quickUsd, onVenue, onPaper, onQuick, onSlippage, onPriority, onQuickUsd, onStartGuide, onGuides, onLearn } = props;
  const [sizeDraft, setSizeDraft] = useState<string[] | null>(null);
  const sizes = sizeDraft ?? quickUsd.map((size) => String(size));

  function commitSizes() {
    const next = sizes.map((item, i) => {
      const value = Number(item);
      return value > 0 ? Math.min(1_000_000, Math.round(value)) : [10, 100, 500, 1000][i];
    });
    setSizeDraft(null);
    onQuickUsd(next);
  }

  return (
    <>
      {onStartGuide || onGuides ? (
        <Card title="Getting started" note="A guided first paper trade in six steps, short how-tos for every part of the desk, and the Learn course.">
          <div className="flex flex-wrap gap-2">
            {onStartGuide ? (
              <button type="button" onClick={onStartGuide} className="inline-flex h-10 items-center gap-2 rounded-full bg-hot px-4 text-sm font-bold text-bg hover:brightness-105">
                <RotateCcw className="size-4" aria-hidden />
                Restart first-trade guide
              </button>
            ) : null}
            {onGuides ? (
              <button type="button" onClick={onGuides} className="inline-flex h-10 items-center gap-2 rounded-full border border-line px-4 text-sm font-semibold hover:bg-raise">
                <BookOpen className="size-4" aria-hidden />
                Open guides
              </button>
            ) : null}
            {onLearn ? (
              <button type="button" onClick={onLearn} className="inline-flex h-10 items-center gap-2 rounded-full border border-line px-4 text-sm font-semibold hover:bg-raise">
                <GraduationCap className="size-4" aria-hidden />
                Learn course
              </button>
            ) : null}
          </div>
        </Card>
      ) : null}
      <Card title="Paper trading" note="Practice with a $10,000 account. Saved on this device and mirrored to the leaderboard.">
        <SettingRow
          title="Paper trade"
          note="Buys and sells go to your paper account instead of your wallet. Risky and Bad coins can still be bought. The rug note is informational."
          control={(ids) => <Switch on={paperOn} onChange={onPaper} {...ids} />}
        />
        <SettingRow title="Paper buy sizes" note="Dollar chips on the paper ticket. Wallet buys use 0.01, 0.1, 1 and 10 SOL.">
          <div className="grid grid-cols-4 gap-2">
            {sizes.map((size, index) => (
              <label key={index} className="relative block">
                <span className="sr-only">Paper buy size {index + 1}, in dollars</span>
                <span aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-faint">
                  $
                </span>
                <input
                  value={size}
                  inputMode="decimal"
                  onChange={(event) => {
                    const next = [...sizes];
                    next[index] = event.target.value.replace(/[^0-9.]/g, "").slice(0, 8);
                    setSizeDraft(next);
                  }}
                  onBlur={commitSizes}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                  className="h-11 w-full rounded-xl border border-line bg-panel pl-5 pr-2 text-center text-sm tabular-nums outline-none"
                />
              </label>
            ))}
          </div>
        </SettingRow>
        <ExitsRow />
      </Card>

      <Card title="Ticket" note="How the buy and sell ticket behaves.">
        <SettingRow
          title="Quick buy and sell"
          note="Size chips trade immediately. Off, they only fill the amount box so you can check it first."
          control={(ids) => <Switch on={quick} onChange={onQuick} {...ids} />}
        />
        <SettingRow title="Open coins on" note="Where the external Buy link takes you.">
          <div role="radiogroup" aria-label="Open coins on" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {VENUES.map((item) => {
              const selected = venue === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onVenue(item.id)}
                  className={cn("rounded-xl px-3 py-3 text-left", selected ? "bg-fg text-bg" : "border border-line bg-panel text-fg hover:border-faint")}
                >
                  <span className="block text-sm font-semibold">{item.label}</span>
                  <span className={cn("mt-1 block text-xs", selected ? "opacity-70" : "text-muted")}>{item.blurb}</span>
                </button>
              );
            })}
          </div>
        </SettingRow>
      </Card>

      <Card title="Wallet swaps" note={`Real swaps go through Jupiter and you sign every one in your wallet. ${SWAP_FEE_BPS > 0 ? `MemeTrack adds a ${SWAP_FEE_LABEL} fee.` : "MemeTrack adds no fee."}`}>
        <div className="space-y-3">
          <SwapPrefsControls prefs={{ slippage, priority, onSlippage, onPriority }} />
          <p className="mt-3 text-xs leading-relaxed text-faint">
            The coin page ticket has the same controls under its gear, and you can retry a failed swap there with more slippage or a faster fee for that one swap.
          </p>
          <BigBuyRow />
        </div>
      </Card>
    </>
  );
}

/* ---------- Alerts ---------- */

function AlertsSection({ me, alerts, dnd, onAlerts, onDnd }: SettingsProps) {
  return (
    <>
      <Card title="On this screen" note="Popups and the bell inbox while MemeTrack is open.">
        <SettingRow
          title="Price alerts"
          note="Watchlist moves and armed price or market cap targets."
          control={(ids) => <Switch on={alerts} onChange={onAlerts} {...ids} />}
        />
        <SettingRow
          title="Do not disturb"
          note="No popups and no browser alerts. Hits still land in the inbox."
          control={(ids) => <Switch on={dnd} onChange={onDnd} {...ids} />}
        />
      </Card>
      {me ? <AlertsCard /> : null}
    </>
  );
}

/* ---------- Trading safeguards ---------- */

/** A number that saves when you leave the box. Empty or 0 = off. */
function AmountInput({ value, onSave, label, before, after }: { value: number; onSave: (next: number) => void; label: string; before?: string; after?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <span className="relative block">
      {before ? (
        <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-faint">
          {before}
        </span>
      ) : null}
      <input
        value={draft ?? (value ? String(value) : "")}
        inputMode="decimal"
        placeholder="Off"
        aria-label={label}
        onChange={(event) => setDraft(event.target.value.replace(/[^0-9.]/g, "").slice(0, 8))}
        onBlur={() => {
          if (draft !== null) onSave(Number(draft) || 0);
          setDraft(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        className={cn("h-11 w-full rounded-xl border border-line bg-panel text-sm tabular-nums outline-none placeholder:text-faint", before ? "pl-7" : "pl-3", after ? "pr-7" : "pr-3")}
      />
      {after ? (
        <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-faint">
          {after}
        </span>
      ) : null}
    </span>
  );
}

function ExitsRow() {
  const [prefs, save] = useDeskPrefs();
  return (
    <SettingRow title="Automatic exits" note="Put on every new paper position when you buy from the desk. They sell the whole position and are watched while MemeTrack is open. For exits that run with it closed, use the ticket's Stop and Limit tabs.">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="mb-1 text-xs text-muted">Stop loss</p>
          <AmountInput value={prefs.autoStop} onSave={(autoStop) => save({ autoStop })} label="Automatic stop loss, percent below entry" before="-" after="%" />
        </div>
        <div>
          <p className="mb-1 text-xs text-muted">Take profit</p>
          <AmountInput value={prefs.autoTake} onSave={(autoTake) => save({ autoTake })} label="Automatic take profit, percent above entry" before="+" after="%" />
        </div>
      </div>
    </SettingRow>
  );
}

function BigBuyRow() {
  const [prefs, save] = useDeskPrefs();
  return (
    <SettingRow title="Ask before big buys" note="A Solana wallet buy above this many dollars asks for a second yes before your wallet opens.">
      <div className="max-w-40">
        <AmountInput value={prefs.bigBuyUsd} onSave={(bigBuyUsd) => save({ bigBuyUsd })} label="Ask before wallet buys above this many dollars" before="$" />
      </div>
    </SettingRow>
  );
}

/* ---------- Desk ---------- */

const START_WINDOWS: { id: StartWindow; label: string }[] = [
  { id: "m5", label: "5m" },
  { id: "h1", label: "1h" },
  { id: "h6", label: "6h" },
  { id: "h24", label: "24h" },
];
const COIN_VIEWS: { id: CoinView; label: string }[] = [
  { id: "table", label: "Table" },
  { id: "cards", label: "Cards" },
];
const DENSITIES: { id: Density; label: string }[] = [
  { id: "comfortable", label: "Comfortable" },
  { id: "compact", label: "Compact" },
];
const WIDTHS: { id: PageWidth; label: string }[] = [
  { id: "standard", label: "Standard" },
  { id: "wide", label: "Wide" },
];
const SELECT = "h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm outline-none hover:border-faint";

/** Chips that turn things on and off; pressed = shown. */
function ShowChips<T extends string>({ label, options, hidden, onHidden }: { label: string; options: { id: T; label: string }[]; hidden: T[]; onHidden: (next: T[]) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((item) => {
        const on = !hidden.includes(item.id);
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={on}
            onClick={() => onHidden(on ? [...hidden, item.id] : hidden.filter((id) => id !== item.id))}
            className={cn("inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium", on ? "bg-fg text-bg" : "border border-line bg-panel text-muted hover:text-fg")}
          >
            {on ? <Check aria-hidden className="size-3.5" /> : null}
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

function DeskSection() {
  const [prefs, save] = useDeskPrefs();
  return (
    <>
      <Card title="Start and tabs" note="Saved on this device.">
        <SettingRow title="Open MemeTrack on">
          <select value={prefs.start} onChange={(event) => save({ start: event.target.value as DeskTabId })} aria-label="Open MemeTrack on" className={SELECT}>
            {DESK_TABS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}: {item.blurb}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow title="Tabs" note="Tap one to hide or show it. Hidden sections still open from the command palette. Copy and Contest need an account.">
          <ShowChips label="Tabs shown" options={DESK_TABS.filter((item) => item.id !== "discover")} hidden={prefs.hiddenTabs} onHidden={(hiddenTabs) => save({ hiddenTabs })} />
        </SettingRow>
        <SettingRow
          title="Prices next to the tabs"
          note="SOL price, paper cash and the swap fee, on wide screens."
          control={(ids) => <Switch on={prefs.status} onChange={(status) => save({ status })} {...ids} />}
        />
        <SettingRow title="Price ticker" note="The scrolling prices at the bottom." control={(ids) => <Switch on={prefs.ticker} onChange={(ticker) => save({ ticker })} {...ids} />} />
        <SettingRow title="Page width" note="Wide lets Market, Portfolio and the other pages use a big monitor.">
          <Segmented label="Page width" options={WIDTHS} value={prefs.pageWidth} onChange={(pageWidth) => save({ pageWidth })} />
        </SettingRow>
      </Card>

      <Card title="Coin list">
        <SettingRow title="Coin list view" note="Cards show the buy and sell split on every coin.">
          <Segmented label="Coin list view" options={COIN_VIEWS} value={prefs.coinView} onChange={(coinView) => save({ coinView })} />
        </SettingRow>
        <SettingRow title="Row spacing" note="Compact fits about a quarter more coins.">
          <Segmented label="Row spacing" options={DENSITIES} value={prefs.density} onChange={(density) => save({ density })} />
        </SettingRow>
        <SettingRow title="Columns" note="Market cap and change always show. The rest appear when the panel is wide enough.">
          <ShowChips label="Columns shown" options={COIN_COLUMN_CHOICES} hidden={prefs.hiddenColumns} onHidden={(hiddenColumns) => save({ hiddenColumns })} />
        </SettingRow>
        <SettingRow title="Coin list starts on" note="Used the next time you open MemeTrack.">
          <select value={prefs.startFilter} onChange={(event) => save({ startFilter: event.target.value as StartFilter })} aria-label="Coin list starts on" className={SELECT}>
            {START_FILTERS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow title="Change window" note="Used the next time you open MemeTrack.">
          <Segmented label="Change window" options={START_WINDOWS} value={prefs.startWindow} onChange={(startWindow) => save({ startWindow })} />
        </SettingRow>
      </Card>
    </>
  );
}

/* ---------- Layout ---------- */

function LayoutSection({ deskLayout }: SettingsProps) {
  return (
    <>
      <Card
        title="Desk layout"
        note="Pick which panels the trading desk shows, which column each sits in and how big they are. On a computer you can also use the sidebar on the left of the desk (press L) and drag the gaps between panels."
      >
        <LayoutEditor api={deskLayout} />
      </Card>
      <p className="rounded-2xl border border-dashed border-line px-4 py-3 text-xs leading-relaxed text-muted lg:hidden">
        On a phone or tablet the desk shows one section at a time from the tab bar at the bottom, so this layout applies when you use MemeTrack on a wider screen.
      </p>
    </>
  );
}

/* ---------- Display ---------- */

function DisplaySection({ theme, onThemeField, onThemeReset, onThemeImport }: SettingsProps) {
  const [prefs, setPrefs] = useA11yPrefs();
  const [code, setCode] = useState("");
  const share = btoa(unescape(encodeURIComponent(JSON.stringify(theme))));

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
      onThemeImport(next);
      toast("Theme applied");
    } catch {
      toast("That theme code is not valid");
    }
  }

  return (
    <>
      <InstallAppCard />
      <Card title="Readability" note="Saved on this device. Applies to the whole desk right away.">
        <SettingRow title="Text size" note="Makes text, buttons and spacing bigger together.">
          <Segmented label="Text size" options={TEXT_SIZES} value={prefs.textSize} onChange={(textSize) => setPrefs({ textSize })} />
        </SettingRow>
        <SettingRow
          title="Higher contrast"
          note="Keeps your theme's colours but lifts faint text, borders and up/down colours to WCAG AA contrast, and thickens the keyboard focus ring."
          control={(ids) => (
            <Switch
              on={prefs.contrast}
              onChange={(contrast) => {
                setPrefs({ contrast });
                // The data attribute is set synchronously by setPrefs, so the theme can re-read it now.
                requestAnimationFrame(reapplyTheme);
              }}
              {...ids}
            />
          )}
        />
        <SettingRow
          title="Blue and orange instead of green and red"
          note="Up shows in blue and down in orange on every page and chart, for red-green colour blindness."
          control={(ids) => (
            <Switch
              on={prefs.safeColors}
              onChange={(safeColors) => {
                setPrefs({ safeColors });
                requestAnimationFrame(reapplyTheme);
              }}
              {...ids}
            />
          )}
        />
        <SettingRow
          title="Roomier text"
          note="More space between letters, words and lines."
          control={(ids) => <Switch on={prefs.spacing} onChange={(spacing) => setPrefs({ spacing })} {...ids} />}
        />
        <SettingRow
          title="Bigger buttons"
          note="Small buttons, chips and menus grow to at least 40 pixels, so they're easier to hit."
          control={(ids) => <Switch on={prefs.bigTargets} onChange={(bigTargets) => setPrefs({ bigTargets })} {...ids} />}
        />
        <SettingRow
          title="Underline links"
          control={(ids) => <Switch on={prefs.underline} onChange={(underline) => setPrefs({ underline })} {...ids} />}
        />
        <SettingRow
          title="Reduce motion"
          note="Stops the scrolling ticker, pulsing dots and slide animations. Your device's reduce motion setting is always respected too."
          control={(ids) => <Switch on={prefs.motion === "reduce"} onChange={(on) => setPrefs({ motion: on ? "reduce" : "system" })} {...ids} />}
        />
      </Card>

      <Card title="Buttons" note="Saved on this device. Applies to every page right away.">
        <SettingRow title="Button shape" note="Square gives buttons, menus and text boxes straight corners. Round gives them full, curved ends. Pro Mode is round unless you pick Square.">
          <Segmented label="Button shape" options={BUTTON_SHAPES} value={prefs.buttons} onChange={(buttons) => setPrefs({ buttons })} />
        </SettingRow>
      </Card>

      <Card title="Theme" note="Colour sets for the desk, in Lite and Pro Mode. Pro Mode shows Ink as plain black. Changes apply immediately.">
        <div role="radiogroup" aria-label="Theme preset" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {THEME_PRESETS.map((preset) => {
            const selected = THEME_FIELDS.every((field) => preset.theme[field.key].toLowerCase() === theme[field.key].toLowerCase());
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onThemeImport(preset.theme)}
                className={cn("min-h-11 rounded-xl border px-3 py-2.5 text-left", selected ? "border-fg bg-fg text-bg" : "border-line/60 bg-raise hover:border-faint")}
              >
                <span className="flex items-center gap-2">
                  <span aria-hidden className="flex shrink-0 -space-x-1">
                    <span className="size-4 rounded-full ring-1 ring-fg/20" style={{ background: preset.theme.bg }} />
                    <span className="size-4 rounded-full ring-1 ring-fg/20" style={{ background: preset.theme.hot }} />
                  </span>
                  <span className="text-sm font-semibold">{preset.label}</span>
                </span>
              </button>
            );
          })}
        </div>
        <details className="group rounded-xl border border-line/60 bg-raise">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3.5 text-sm font-semibold">
            Custom colours
            <span aria-hidden className="text-faint transition-transform group-open:rotate-90">
              ›
            </span>
          </summary>
          <div className="grid grid-cols-1 gap-2 px-3.5 pb-3.5 sm:grid-cols-2">
            {THEME_FIELDS.map((field) => (
              <label key={field.key} className="flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-panel px-3 py-2">
                <span className="text-sm">{field.label}</span>
                <span className="flex items-center gap-2">
                  <span className="font-mono text-[0.6875rem] uppercase text-faint">{theme[field.key]}</span>
                  <input
                    type="color"
                    value={theme[field.key]}
                    onChange={(event) => onThemeField(field.key, event.target.value)}
                    className="size-9 cursor-pointer rounded-md border border-line bg-transparent"
                  />
                </span>
              </label>
            ))}
          </div>
        </details>
        <details className="group rounded-xl border border-line/60 bg-raise">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3.5 text-sm font-semibold">
            Share or import a theme
            <span aria-hidden className="text-faint transition-transform group-open:rotate-90">
              ›
            </span>
          </summary>
          <div className="px-3.5 pb-3.5">
            <p className="break-all font-mono text-xs text-muted">{share}</p>
            <button type="button" onClick={copyCode} className="mt-2 h-9 rounded-full bg-chip px-3.5 text-xs font-medium hover:bg-line">
              Copy code
            </button>
            <label className="mt-3 block">
              <span className="mb-1 block text-xs text-muted">Theme code</span>
              <input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="Paste a theme code"
                className="h-10 w-full rounded-xl border border-line bg-panel px-3 text-xs outline-none placeholder:text-faint"
              />
            </label>
            <button type="button" onClick={applyCode} disabled={!code.trim()} className="mt-2 h-9 rounded-full bg-chip px-3.5 text-xs font-medium hover:bg-line disabled:opacity-50">
              Apply code
            </button>
          </div>
        </details>
        <button type="button" onClick={onThemeReset} className="h-11 w-full rounded-full border border-line text-sm font-semibold text-muted hover:bg-raise hover:text-fg">
          Restore default theme
        </button>
      </Card>

      <Card title="Keyboard" note="Shortcuts work anywhere on the desk except while typing." className="hidden sm:block">
        <SettingRow
          title="Single-key shortcuts"
          note="Turn off if you use speech input or press keys by accident. Ctrl or Cmd K and Esc keep working."
          control={(ids) => <Switch on={prefs.shortcuts} onChange={(shortcuts) => setPrefs({ shortcuts })} {...ids} />}
        />
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 text-sm">
          {[
            ["Ctrl K", "Open the command palette (Cmd K on a Mac)"],
            ["1 – 9", "Switch tabs, left to right"],
            ["/", "Search coins and traders"],
            ["P", "Open Portfolio"],
            ["?", "Open Guides"],
            ["L", "Open the desk layout sidebar"],
            ["← →", "Resize a column after tabbing to the gap next to it (↑ ↓ for stacked panels)"],
            ["Esc", "Close a chart, sheet or dialog"],
            ["Tab", "Move between controls. Arrow keys move inside a group like these tabs"],
          ].map(([key, what]) => (
            <div key={key} className="contents">
              <dt>
                <kbd className="inline-grid min-w-8 place-items-center rounded-md border border-line bg-raise px-1.5 py-0.5 font-mono text-xs">{key}</kbd>
              </dt>
              <dd className="text-muted">{what}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </>
  );
}

/* ---------- Privacy ---------- */

function PrivacySection({ me }: SettingsProps) {
  return (
    <>
      {me ? <LeaderboardPrivacyCard nameKey={`${me.displayName}|${me.handle}`} /> : null}
      <BackupCard />
      {me ? <AccountDataCard isAdmin={me.role === "admin"} /> : null}
      <Card title="Your data">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
          <li>MemeTrack never holds your funds or private keys. Every wallet swap is signed in your own wallet.</li>
          <li>Your saved wallet addresses (public only), starred coins and desk layout are saved to your account when you're signed in.</li>
          <li>The paper book you see, your theme and the other settings here stay in this browser.</li>
          <li>Your account, alerts, invites and the paper ledger behind the leaderboard are stored on our server.</li>
        </ul>
        <div className="flex flex-wrap gap-2">
          <Link to="/privacy" className="inline-flex h-10 items-center rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
            Privacy policy
          </Link>
          <Link to="/terms" className="inline-flex h-10 items-center rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
            Terms
          </Link>
        </div>
      </Card>
    </>
  );
}

/* ---------- Backup and reset ---------- */

function BackupCard() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);

  function download() {
    try {
      const backup = exportDeviceSettings(localStorage);
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `memetrack-settings-${backup.savedAt.slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(`Saved ${Object.keys(backup.values).length} settings to a file`);
    } catch {
      toast("Couldn't save the backup in this browser");
    }
  }

  async function restore(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > 200_000) throw new Error("That file is too big to be a settings backup.");
      const count = importDeviceSettings(localStorage, await file.text());
      toast(`Restored ${count} settings. Reloading…`);
      window.setTimeout(() => window.location.reload(), 700);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't read that file");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function reset() {
    try {
      resetDeviceSettings(localStorage);
      toast("Settings on this device are back to defaults. Reloading…");
      window.setTimeout(() => window.location.reload(), 700);
    } catch {
      toast("Couldn't reset settings in this browser");
    }
  }

  return (
    <Card
      title="Backup and reset"
      note="Move your theme, trading presets, filters and layout to another browser, or start this one fresh. Your paper account, wallets and account details aren't touched."
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={download}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line px-4 text-sm font-medium text-fg hover:bg-raise"
        >
          <Download aria-hidden className="size-4" />
          Download backup
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line px-4 text-sm font-medium text-fg hover:bg-raise"
        >
          <Upload aria-hidden className="size-4" />
          Restore from file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => void restore(event.target.files?.[0])}
        />
      </div>
      {confirming ? (
        <div role="alert" className="rounded-xl border border-down/40 bg-down/10 p-3.5">
          <p className="text-sm font-semibold">Reset every setting on this device?</p>
          <p className="mt-0.5 text-xs text-muted">Theme, text size, trading presets, filters and layout go back to defaults. You can't undo this unless you downloaded a backup.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={reset} className="h-10 rounded-full bg-down px-4 text-sm font-semibold text-bg hover:opacity-90">
              Reset settings
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="h-10 rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
              Keep them
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line px-4 text-sm font-medium text-muted hover:border-down/50 hover:text-down"
        >
          <RotateCcw aria-hidden className="size-4" />
          Reset settings on this device
        </button>
      )}
    </Card>
  );
}
