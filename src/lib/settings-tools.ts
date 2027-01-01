/**
 * Settings helpers: the search index behind the Settings search box, and the
 * device backup (export / import / reset of the settings kept in this browser).
 */

export type SettingsTabId = "account" | "wallets" | "trading" | "alerts" | "desk" | "layout" | "display" | "privacy";

export type SettingsEntry = { tab: SettingsTabId; label: string; terms: string };

export const SETTINGS_INDEX: SettingsEntry[] = [
  { tab: "account", label: "Your profile", terms: "display name handle avatar bio username" },
  { tab: "account", label: "Security", terms: "two-step two factor 2fa authenticator totp backup codes password change reset login security sign out devices sessions" },
  { tab: "account", label: "Plan", terms: "billing subscription pricing upgrade pro" },
  { tab: "account", label: "Invite friends", terms: "referral invite link code reward badge inviters perks visits" },
  { tab: "account", label: "Send feedback", terms: "feedback bug report problem idea suggestion support contact help" },
  { tab: "wallets", label: "Your wallets", terms: "connect phantom solflare backpack address paste remove rename switch" },
  { tab: "wallets", label: "Wallet tracker", terms: "follow copy wallets whales" },
  { tab: "trading", label: "Getting started", terms: "guide tutorial onboarding first trade help learn how to walkthrough tour course lessons quiz modules" },
  { tab: "trading", label: "Paper trade", terms: "paper practice fake demo 10000" },
  { tab: "trading", label: "Paper buy sizes", terms: "dollar chips amounts presets" },
  { tab: "trading", label: "Quick buy and sell", terms: "instant one click ticket" },
  { tab: "trading", label: "Open coins on", terms: "venue axiom pump fomo external buy link" },
  { tab: "trading", label: "Slippage", terms: "swap jupiter fill" },
  { tab: "trading", label: "Priority fee", terms: "tip faster network jito" },
  { tab: "alerts", label: "Price alerts", terms: "popups notifications watchlist targets" },
  { tab: "alerts", label: "Do not disturb", terms: "mute quiet silence" },
  { tab: "alerts", label: "Phone and Telegram alerts", terms: "push notifications telegram bot phone" },
  { tab: "alerts", label: "Daily digest", terms: "digest summary daily morning email telegram push watchlist portfolio rug flags season" },
  { tab: "alerts", label: "Narrative heat", terms: "narratives themes trends heating hot dogs ai politics alert" },
  { tab: "alerts", label: "Per-coin alerts", terms: "watchlist coin bell volume spike move mute starred" },
  { tab: "trading", label: "Automatic exits", terms: "stop loss take profit auto default paper risk" },
  { tab: "trading", label: "Ask before big buys", terms: "confirm limit guard safety large wallet swap warning" },
  { tab: "desk", label: "Open MemeTrack on", terms: "start page home default section first landing" },
  { tab: "desk", label: "Tabs", terms: "sections navigation bar hide show market callouts chain contest learn copy compare" },
  { tab: "desk", label: "Coin list starts on", terms: "default filter trending new launches watchlist" },
  { tab: "desk", label: "Change window", terms: "5m 1h 6h 24h default timeframe" },
  { tab: "desk", label: "Coin list view", terms: "table cards grid list" },
  { tab: "desk", label: "Row spacing", terms: "density compact comfortable tight rows" },
  { tab: "desk", label: "Columns", terms: "volume liquidity buys age copy address hide show" },
  { tab: "desk", label: "Page width", terms: "wide full screen ultrawide monitor" },
  { tab: "desk", label: "Price ticker", terms: "perps scrolling footer bottom marquee" },
  { tab: "desk", label: "Prices next to the tabs", terms: "status sol price paper cash fee" },
  { tab: "layout", label: "Presets", terms: "layout classic focus scanner social heatmap whales traders results minimal" },
  { tab: "layout", label: "Your layouts", terms: "save my own custom layout name" },
  { tab: "layout", label: "Left column", terms: "panels show hide resize width sidebar move narratives themes trends hot" },
  { tab: "layout", label: "Right column", terms: "panels show hide resize width sidebar tape callouts positions" },
  { tab: "layout", label: "Reset layout", terms: "default panels" },
  { tab: "display", label: "MemeTrack app", terms: "install pwa home screen" },
  { tab: "display", label: "Text size", terms: "font bigger zoom readability" },
  { tab: "display", label: "Higher contrast", terms: "accessibility wcag readability" },
  { tab: "display", label: "Reduce motion", terms: "animation ticker accessibility" },
  { tab: "display", label: "Blue and orange instead of green and red", terms: "colour blind color blindness deuteranopia protanopia accessibility safe" },
  { tab: "display", label: "Roomier text", terms: "spacing dyslexia letter line height accessibility readability" },
  { tab: "display", label: "Bigger buttons", terms: "touch target size tap motor tremor accessibility" },
  { tab: "display", label: "Button shape", terms: "buttons square round circle rounded corners pill style" },
  { tab: "display", label: "Underline links", terms: "accessibility readability" },
  { tab: "display", label: "Single-key shortcuts", terms: "keyboard hotkeys speech input accessibility turn off" },
  { tab: "display", label: "Theme", terms: "colours colors dark ink lime grey preset" },
  { tab: "display", label: "Custom colours", terms: "colors theme accent" },
  { tab: "display", label: "Keyboard", terms: "shortcuts hotkeys keys" },
  { tab: "privacy", label: "Trader leaderboard", terms: "hide private board ranking" },
  { tab: "privacy", label: "Your data", terms: "privacy policy terms keys funds" },
  { tab: "privacy", label: "Download or delete", terms: "download my data export gdpr copy delete account close remove erase" },
  { tab: "privacy", label: "Backup and reset", terms: "export import download file restore reset clear device settings" },
];

/** Best matches first: label starts with the query, then label contains it, then any word in the terms. */
export function searchSettings(query: string, index: SettingsEntry[] = SETTINGS_INDEX, limit = 8): SettingsEntry[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: { entry: SettingsEntry; score: number }[] = [];
  for (const entry of index) {
    const label = entry.label.toLowerCase();
    const hay = `${label} ${entry.terms} ${entry.tab}`;
    if (!words.every((word) => hay.includes(word))) continue;
    const q = words.join(" ");
    const score = label.startsWith(q) ? 3 : label.includes(q) ? 2 : 1;
    scored.push({ entry, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((item) => item.entry);
}

/**
 * Settings kept in this browser that a backup carries and Reset clears. Not
 * included: the paper book and fills (they're mirrored to the leaderboard and
 * have their own reset), saved wallets (on the account), caches and one-time flags.
 */
export const DEVICE_SETTING_KEYS = [
  "mt-desk-prefs",
  "mt-desk-mode",
  "mt-my-layouts",
  "mt-callouts-page",
  "mt-theme",
  "mt-theme-v",
  "mt-a11y",
  "mt-paper-on",
  "mt-quick",
  "mt-quick-usd",
  "mt-slippage",
  "mt-priority",
  "mt-venue",
  "mt-alerts",
  "mt-dnd",
  "mt-chart-axis",
  "mt-chart-frame",
  "mt-chart-frames",
  "mt-chart-ind",
  "mt-chart-trades",
  "mt-chart-callouts",
  "mt-combined-wallets",
  "mt-tax-report",
  "mt-trade-journal",
  "mt-launch-filters",
  "mt-launch-buy",
  "mt-callouts-paused",
  "mt-callouts-view",
  "mt-narratives",
  "mt-mc-min",
  "mt-chain",
  "mt-mc-max",
  "mt-views",
  "mt-settings-tab",
];
const LAYOUT_PREFIX = "mt-desk-layout";

function isBackupKey(key: string) {
  return DEVICE_SETTING_KEYS.includes(key) || key === LAYOUT_PREFIX || key.startsWith(`${LAYOUT_PREFIX}:`);
}

export type SettingsBackup = { app: "memetrack"; kind: "settings"; version: 1; savedAt: string; values: Record<string, string> };

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export function exportDeviceSettings(storage: StorageLike, now = new Date()): SettingsBackup {
  const values: Record<string, string> = {};
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (!key || !isBackupKey(key)) continue;
    const value = storage.getItem(key);
    if (value != null) values[key] = value;
  }
  return { app: "memetrack", kind: "settings", version: 1, savedAt: now.toISOString(), values };
}

/** Writes a backup's values back. Returns how many settings were restored, or throws with a readable reason. */
export function importDeviceSettings(storage: StorageLike, text: string): number {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a MemeTrack settings backup.");
  }
  const backup = parsed as Partial<SettingsBackup> | null;
  if (!backup || backup.app !== "memetrack" || backup.kind !== "settings" || !backup.values || typeof backup.values !== "object") {
    throw new Error("That file isn't a MemeTrack settings backup.");
  }
  let count = 0;
  for (const [key, value] of Object.entries(backup.values)) {
    if (!isBackupKey(key) || typeof value !== "string" || value.length > 20_000) continue;
    storage.setItem(key, value);
    count += 1;
  }
  if (!count) throw new Error("That backup has no settings in it.");
  return count;
}

/** Clears this browser's settings (not the paper book, wallets or account). Returns how many were removed. */
export function resetDeviceSettings(storage: StorageLike): number {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key && isBackupKey(key)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
  return keys.length;
}
