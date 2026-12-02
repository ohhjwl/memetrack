import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowLeftRight, Bell, Eye, Shield, User, Wallet, type LucideIcon } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { ProfileCard } from "@/components/admin-desk";
import { AlertsCard } from "@/components/alerts-card";
import { LeaderboardPrivacyCard } from "@/components/leaderboard";
import { ReferralCard } from "@/components/referral-card";
import { InstallAppCard } from "@/components/install-app";
import type { LegalDoc } from "@/components/legal";
import { INSTAGRAM_URL } from "@/lib/instagram";
import { Segmented, SettingRow, Switch } from "@/components/controls";
import { WalletManager, type WalletActions } from "@/components/wallet-bar";
import { useA11yPrefs, type TextSize } from "@/lib/a11y";
import type { Me } from "@/lib/accounts";
import { reapplyTheme, DEFAULT_THEME, THEME_FIELDS, THEME_PRESETS, type Theme } from "@/lib/themes";
import { VENUES, type VenueId } from "@/lib/venues";
import { cn } from "@/lib/utils";

export type SettingsTab = "account" | "wallets" | "trading" | "alerts" | "display" | "privacy";

const TABS: { id: SettingsTab; label: string; blurb: string; icon: LucideIcon }[] = [
  { id: "account", label: "Account", blurb: "Profile, plan and invites", icon: User },
  { id: "wallets", label: "Wallets", blurb: "Add, switch and remove", icon: Wallet },
  { id: "trading", label: "Trading", blurb: "Paper, slippage, fees", icon: ArrowLeftRight },
  { id: "alerts", label: "Alerts", blurb: "In-app, phone, Telegram", icon: Bell },
  { id: "display", label: "Display", blurb: "Theme, text, motion", icon: Eye },
  { id: "privacy", label: "Privacy", blurb: "Leaderboard and data", icon: Shield },
];

const TAB_KEY = "mt-settings-tab";

function isTab(value: string | null): value is SettingsTab {
  return TABS.some((tab) => tab.id === value);
}

const SLIPPAGE = [50, 100, 150, 300].map((bps) => ({ id: bps, label: `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%` }));

const PRIORITY = [
  { id: 0, label: "Off", hint: "Normal network fee" },
  { id: 50_000, label: "Low", hint: "0.00005 SOL tip" },
  { id: 200_000, label: "Med", hint: "0.0002 SOL tip" },
  { id: 1_000_000, label: "High", hint: "0.001 SOL tip" },
];

const TEXT_SIZES: { id: TextSize; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "large", label: "Large" },
  { id: "larger", label: "Larger" },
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
  priority: number;
  onPaper: (on: boolean) => void;
  onAlerts: (on: boolean) => void;
  onDnd: (on: boolean) => void;
  onSlippage: (bps: number) => void;
  onQuick: (on: boolean) => void;
  onQuickUsd: (sizes: number[]) => void;
  onPriority: (lamports: number) => void;
  onVenue: (venue: VenueId) => void;
  onThemeField: (key: keyof Theme, value: string) => void;
  onThemeReset: () => void;
  onThemeImport: (theme: Theme) => void;
  onOpenTracker: () => void;
  onClose: () => void;
  /** Phones hide these in the header, so Settings ends with them. */
  onLegal?: (doc: LegalDoc) => void;
  onSignOut?: () => void;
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
        <p className="mt-1 text-sm text-muted">Changes save as you go. Account, alerts and privacy follow your sign-in. The rest stays on this device.</p>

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
    <section className={cn("rounded-2xl border border-line bg-panel p-5", className)}>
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
  const { venue, paperOn, quick, slippage, priority, quickUsd, onVenue, onPaper, onQuick, onSlippage, onPriority, onQuickUsd } = props;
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

      <Card title="Wallet swaps" note="Real swaps go through Jupiter and you sign every one in your wallet. MemeTrack adds a 0.5% fee.">
        <SettingRow title="Slippage" note="How far the price may move before a swap fails instead of filling. Higher fills more often on fast coins.">
          <Segmented label="Slippage" options={SLIPPAGE} value={slippage} onChange={onSlippage} />
        </SettingRow>
        <SettingRow title="Priority fee" note="Extra SOL tip so swaps land faster when the network is busy. Off uses the normal network fee.">
          <Segmented label="Priority fee" options={PRIORITY} value={priority} onChange={onPriority} />
        </SettingRow>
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
          title="Reduce motion"
          note="Stops the scrolling ticker, pulsing dots and slide animations. Your device's reduce motion setting is always respected too."
          control={(ids) => <Switch on={prefs.motion === "reduce"} onChange={(on) => setPrefs({ motion: on ? "reduce" : "system" })} {...ids} />}
        />
      </Card>

      <Card title="Theme" note="Colour sets for the desk. Changes apply immediately.">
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
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 text-sm">
          {[
            ["/", "Search coins, perps and traders"],
            ["P", "Open Portfolio"],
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
      <Card title="Your data">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
          <li>MemeTrack never holds your funds or private keys. Every wallet swap is signed in your own wallet.</li>
          <li>Saved wallet addresses, the paper book you see, your theme and these settings stay in this browser.</li>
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
