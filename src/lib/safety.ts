import { useEffect, useState, useSyncExternalStore } from "react";
import { fetchEvmSafety, fetchRug, RugFetchError, type RugReport } from "@/lib/market";
import { isEvmChain } from "@/lib/chains";
import { devHistoryPenalty, launchPart as readLaunch, type LaunchCheck } from "@/lib/launch-check-core";
import { holdingsMap, readWatch, type RugWatch, type WatchRead } from "@/lib/rug-watch-core";

/**
 * Safety score: 0 to 100, higher is safer. Four parts:
 *   Rug check (35%)      RugCheck risk score, mint and freeze authority, LP lock, danger flags
 *   Holder spread (25%)  top wallet, top 10 share (pools and lockers removed), insiders, holder count
 *   Dev wallet (20%)     how much the creator still holds, other launches, and how those coins ended
 *   Launch (20%)         bundled launch and snipers, read from the coin's first trades on chain
 * The first three come from the RugCheck report; the launch part and the deployer's history come
 * from our own launch check (src/lib/launch-check*.ts) when it has run. The live rug watch
 * (src/lib/rug-watch*.ts: dev sells, what the bundle and snipers hold now) adjusts the Dev wallet
 * and Launch parts when it is passed in. Parts without data drop
 * out and the rest are re-weighted. It is a quick read, not advice. Reports are cached on the
 * device and fetched slowly so a long token list never floods RugCheck.
 */

export type Grade = "Safe" | "Caution" | "Danger" | "Unknown";
export type PartTone = "up" | "hot" | "down" | "faint";

export type SafetyPart = {
  id: "rug" | "holders" | "dev" | "launch";
  title: string;
  score: number | null;
  notes: string[];
};

export type Safety = {
  score: number | null;
  grade: Grade;
  parts: SafetyPart[];
  flags: string[];
};

const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

export function gradeOf(score: number | null): Grade {
  if (score == null) return "Unknown";
  if (score >= 75) return "Safe";
  if (score >= 40) return "Caution";
  return "Danger";
}

export function toneOf(score: number | null): PartTone {
  if (score == null) return "faint";
  if (score >= 75) return "up";
  if (score >= 40) return "hot";
  return "down";
}

function pctText(value: number) {
  return value >= 10 ? `${value.toFixed(0)}%` : `${value.toFixed(1)}%`;
}

function rugPart(rug: RugReport, flags: string[]): SafetyPart {
  const notes: string[] = [];
  let score = 100;
  const risk = rug.normalised ?? (rug.score != null && rug.score <= 100 ? rug.score : null);
  if (risk != null) {
    score -= Math.min(45, risk * 0.5);
    notes.push(`RugCheck risk ${Math.round(risk)}/100 (${rug.label})`);
  }
  if (rug.mintOn) {
    score -= 25;
    notes.push("Mint on: more can be printed");
    flags.push("Mint on");
  } else if (rug.mintOn === false) notes.push("Mint off");
  if (rug.freezeOn) {
    score -= 25;
    notes.push("Freeze on: wallets or trading can be frozen");
    flags.push("Freeze on");
  } else if (rug.freezeOn === false) notes.push("Freeze off");
  if (rug.locked != null) {
    if (rug.locked < 50) score -= 10;
    notes.push(rug.locked >= 90 ? "LP locked" : `LP ${rug.locked.toFixed(0)}% locked`);
  }
  const dangers = rug.dangers ?? [];
  score -= Math.min(30, dangers.length * 8);
  for (const name of dangers.filter((item) => !/mint|freeze/i.test(item)).slice(0, 2)) notes.push(name);
  if (rug.rugged) {
    score = 0;
    notes.unshift("Marked as rugged");
    flags.push("Rugged");
  }
  // EVM coins (GoPlus): a honeypot can be bought but not sold.
  if (dangers.some((name) => name.startsWith("Honeypot"))) {
    score = 0;
    flags.unshift("Honeypot");
  }
  const known = risk != null || rug.mintOn != null || rug.freezeOn != null || rug.locked != null || dangers.length > 0 || rug.rugged;
  if (!known) return { id: "rug", title: "Rug check", score: null, notes: ["No RugCheck verdict yet"] };
  return { id: "rug", title: "Rug check", score: clamp(score), notes };
}

function holderPart(rug: RugReport, flags: string[]): SafetyPart {
  const wallets = rug.wallets ?? rug.holders.map((row) => ({ ...row, insider: false }));
  if (wallets.length === 0 && rug.totalHolders == null) return { id: "holders", title: "Holder spread", score: null, notes: ["No holder data yet"] };
  const notes: string[] = [];
  let score = 100;
  const top = wallets[0]?.pct ?? 0;
  const topTen = wallets.slice(0, 10).reduce((sum, row) => sum + row.pct, 0);
  if (wallets.length > 0) {
    if (top >= 50) score -= 55;
    else if (top >= 20) score -= 35;
    else if (top >= 10) score -= 15;
    else if (top >= 5) score -= 5;
    if (topTen >= 70) score -= 35;
    else if (topTen >= 50) score -= 22;
    else if (topTen >= 30) score -= 10;
    notes.push(`Top wallet ${pctText(top)} · top 10 ${pctText(topTen)}`);
    if (top >= 20) flags.push(`Top wallet ${top.toFixed(0)}%`);
  }
  if (rug.insiders != null && rug.insiders > 0) {
    score -= Math.min(30, rug.insiders * 6);
    notes.push(`${rug.insiders} linked insider wallet${rug.insiders === 1 ? "" : "s"}`);
    if (rug.insiders >= 3) flags.push("Insiders");
  }
  if (rug.totalHolders != null) {
    if (rug.totalHolders < 50) score -= 15;
    else if (rug.totalHolders < 250) score -= 6;
    notes.push(`${rug.totalHolders.toLocaleString()} holders`);
  }
  return { id: "holders", title: "Holder spread", score: clamp(score), notes };
}

function devPart(rug: RugReport, flags: string[], check: LaunchCheck | null, live: WatchRead, liveDevPct: number | null): SafetyPart {
  const past = devHistoryPenalty(check?.dev ?? null);
  // The live watch reads the deployer's balance seconds ago; RugCheck's can be minutes old.
  const devPct = liveDevPct ?? rug.devPct;
  if (!rug.creator && devPct == null && rug.devLaunches == null && past.notes.length === 0) {
    return { id: "dev", title: "Dev wallet", score: null, notes: ["Creator wallet not reported"] };
  }
  const notes: string[] = [];
  let score = 100;
  if (devPct != null) {
    if (devPct >= 20) score -= 50;
    else if (devPct >= 10) score -= 30;
    else if (devPct >= 5) score -= 15;
    if (devPct < 0.05) {
      score -= 10;
      notes.push("Dev has sold or moved all tokens");
    } else notes.push(`Dev still holds ${pctText(devPct)}`);
    if (devPct >= 10) flags.push(`Dev holds ${devPct.toFixed(0)}%`);
  }
  if (rug.devLaunches != null && rug.devLaunches > 0) {
    if (rug.devLaunches >= 10) score -= 40;
    else if (rug.devLaunches >= 3) score -= 20;
    else score -= 5;
    notes.push(`${rug.devLaunches} other coin${rug.devLaunches === 1 ? "" : "s"} from this dev`);
    if (rug.devLaunches >= 10) flags.push("Serial launcher");
  }
  const devRisks = [...(rug.dangers ?? []), ...(rug.warnings ?? [])].filter((name) => /creator|dev/i.test(name));
  if (devRisks.length > 0) {
    score -= Math.min(30, devRisks.length * 15);
    notes.push(devRisks[0]);
  }
  if (past.notes.length > 0) {
    score -= past.minus;
    if (past.cap != null) score = Math.min(score, past.cap);
    // History is the strongest dev signal, so it leads the notes.
    notes.unshift(...past.notes);
    flags.push(...past.flags);
  }
  if (live.devMinus > 0) {
    score -= live.devMinus;
    // Live dev moves are the most urgent dev signal, so they go first.
    notes.unshift(...live.notes.filter((note) => note.startsWith("Dev sold") || note.startsWith("Dev sent")));
  }
  if (rug.creator) notes.push(`Creator ${rug.creator.slice(0, 4)}…${rug.creator.slice(-4)}`);
  if (rug.rugged) score = 0;
  return { id: "dev", title: "Dev wallet", score: clamp(score), notes };
}

function launchPartOf(rug: RugReport, flags: string[], check: LaunchCheck | null, watch: RugWatch | null, live: WatchRead): SafetyPart {
  const top = rug.owners && rug.owners.length > 0 ? new Map(rug.owners.map((row) => [row.owner, row.pct])) : null;
  // Live balances of every bundle and sniper wallet beat RugCheck's top 20.
  const holders = holdingsMap(watch) ?? top;
  const part = readLaunch(check?.scan ?? null, holders);
  let score = part.score;
  const notes = [...part.notes];
  if (score != null && live.launchMinus > 0) {
    score = clamp(score - live.launchMinus);
    notes.unshift(...live.notes.filter((note) => / sold .* in the last 15 min$/.test(note)));
  }
  // Bundles and snipers lead the flags: they are the newest and least obvious risks.
  flags.unshift(...part.flags);
  return { id: "launch", title: "Launch", score, notes };
}

const WEIGHTS = { rug: 0.35, holders: 0.25, dev: 0.2, launch: 0.2 } as const;

export function scoreRug(rug: RugReport | null | undefined, check: LaunchCheck | null = null, watch: RugWatch | null = null): Safety {
  if (!rug || (rug.label === "Unknown" && rug.score == null && rug.holders.length === 0)) {
    return { score: null, grade: "Unknown", parts: [], flags: [] };
  }
  const flags: string[] = [];
  const live = readWatch(watch);
  const parts = [rugPart(rug, flags), holderPart(rug, flags), devPart(rug, flags, check, live, watch?.dev.nowPct ?? null), launchPartOf(rug, flags, check, watch, live)];
  // Live flags (dev selling, bundle dumping) lead: they are what is happening right now.
  flags.unshift(...live.flags);
  // Missing parts drop out and the rest are re-weighted.
  // Without the rug check itself there is too little to go on.
  if (parts[0].score == null) return { score: null, grade: "Unknown", parts, flags: [] };
  let total = 0;
  let weight = 0;
  for (const part of parts) {
    if (part.score == null) continue;
    total += part.score * WEIGHTS[part.id];
    weight += WEIGHTS[part.id];
  }
  let score = weight > 0 ? total / weight : null;
  if (score != null) {
    // A few things cap the score no matter how good the rest looks.
    if (rug.rugged || flags.includes("Honeypot")) score = Math.min(score, 5);
    if (rug.freezeOn) score = Math.min(score, 39);
    if (flags.includes("Dev rugged before")) score = Math.min(score, 35);
    if (flags.includes("Bundled launch") && (check?.scan?.bundlePct ?? 0) >= 25) score = Math.min(score, 39);
    if (live.cap != null) score = Math.min(score, live.cap);
    if (rug.label === "Bad") score = Math.min(score, 35);
    else if (rug.label === "Risky") score = Math.min(score, 65);
    score = clamp(score);
  }
  return { score, grade: gradeOf(score), parts, flags: [...new Set(flags)].slice(0, 4) };
}

/* ---------- shared, rate-limited report cache ---------- */

/**
 * Cache key for a coin's safety report. Solana keys stay the bare mint (RugCheck, and older
 * device caches); Base and BNB keys carry the chain ("base:0x…"), read from GoPlus.
 * Null for chains with no safety source.
 */
export function safetyKey(token: { chain: string; address: string }): string | null {
  if (!token.address) return null;
  if (token.chain === "solana") return token.address;
  if (isEvmChain(token.chain)) return `${token.chain}:${token.address.toLowerCase()}`;
  return null;
}

/** True when the desk can grade this chain's coins. */
export function hasSafety(chain: string) {
  return chain === "solana" || isEvmChain(chain);
}

function reportFor(key: string): Promise<RugReport> {
  const at = key.indexOf(":");
  if (at > 0) {
    const chain = key.slice(0, at);
    if (isEvmChain(chain)) return fetchEvmSafety(chain, key.slice(at + 1));
  }
  return fetchRug(key);
}

type Entry = { report: RugReport | null; at: number; failed?: boolean };

const STORE_KEY = "mt-safety-v1";
const FRESH_MS = 10 * 60_000;
const FAIL_MS = 3 * 60_000;
const MAX_SAVED = 250;
const MAX_IN_FLIGHT = 2;
const GAP_MS = 400;
const BACKOFF_MS = 20_000;

const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const waiting: string[] = [];
const resolvers = new Map<string, ((report: RugReport | null) => void)[]>();
const inFlight = new Set<string>();
let version = 0;
let loaded = false;
let pausedUntil = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function hydrate() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}") as Record<string, Entry>;
    for (const [address, entry] of Object.entries(saved)) {
      if (entry && typeof entry.at === "number" && !entry.failed) cache.set(address, entry);
    }
  } catch {
    /* cache is optional */
  }
}

function persist() {
  if (typeof window === "undefined" || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const rows = [...cache.entries()]
        .filter(([, entry]) => !entry.failed && entry.report)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, MAX_SAVED);
      localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(rows)));
    } catch {
      /* storage full or blocked */
    }
  }, 1500);
}

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

function isFresh(entry: Entry | undefined) {
  if (!entry) return false;
  return Date.now() - entry.at < (entry.failed ? FAIL_MS : FRESH_MS);
}

function settle(address: string, report: RugReport | null) {
  for (const resolve of resolvers.get(address) ?? []) resolve(report);
  resolvers.delete(address);
}

function pump() {
  if (timer || typeof window === "undefined") return;
  const wait = Math.max(0, pausedUntil - Date.now());
  timer = setTimeout(() => {
    timer = null;
    if (inFlight.size >= MAX_IN_FLIGHT || waiting.length === 0) return;
    // Newest request first, so the rows someone just scrolled to load before old ones.
    const address = waiting.pop() as string;
    if (isFresh(cache.get(address)) || inFlight.has(address)) {
      settle(address, cache.get(address)?.report ?? null);
      pump();
      return;
    }
    inFlight.add(address);
    reportFor(address)
      .then((report) => {
        cache.set(address, { report, at: Date.now() });
        persist();
        settle(address, report);
      })
      .catch((error: unknown) => {
        if (error instanceof RugFetchError && error.status === 429) {
          pausedUntil = Date.now() + BACKOFF_MS;
          waiting.unshift(address);
          return;
        }
        const prev = cache.get(address);
        cache.set(address, { report: prev?.report ?? null, at: Date.now(), failed: !prev?.report });
        settle(address, prev?.report ?? null);
      })
      .finally(() => {
        inFlight.delete(address);
        emit();
        pump();
      });
    if (inFlight.size < MAX_IN_FLIGHT) pump();
  }, wait + (inFlight.size > 0 ? GAP_MS : 0));
}

function enqueue(address: string, urgent = false) {
  hydrate();
  if (isFresh(cache.get(address)) || inFlight.has(address)) return;
  const at = waiting.indexOf(address);
  if (at >= 0) waiting.splice(at, 1);
  waiting.push(address);
  if (urgent && timer) {
    clearTimeout(timer);
    timer = null;
  }
  pump();
}

/** Coin page: jumps the queue and resolves with the report (null when RugCheck has none). */
export function requestRug(address: string): Promise<RugReport | null> {
  hydrate();
  const entry = cache.get(address);
  if (isFresh(entry)) return Promise.resolve(entry?.report ?? null);
  return new Promise((resolve) => {
    resolvers.set(address, [...(resolvers.get(address) ?? []), resolve]);
    enqueue(address, true);
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reads the cached report and asks for one when `enabled` (row is on screen). */
export function useRugReport(address: string | null, enabled: boolean) {
  useSyncExternalStore(subscribe, () => version, () => 0);
  // Read the device cache only after mount so the server render and first client render match.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (mounted) hydrate();
  const entry = address && mounted ? cache.get(address) : undefined;
  useEffect(() => {
    if (mounted && address && enabled) enqueue(address);
  }, [mounted, address, enabled, entry?.at]);
  return {
    report: entry?.report ?? null,
    loading: Boolean(address && enabled && !entry),
  };
}
