/**
 * Browser crash reports to our own server (Sentry was tried and dropped).
 * Pure rules + tests: what to send, how to group, what to ignore.
 */

export type ErrorSource = "error" | "rejection" | "boundary";

export type ErrorReport = {
  message: string;
  stack: string;
  source: ErrorSource;
  url: string;
  release: string;
};

export const MAX_MESSAGE = 300;
export const MAX_STACK = 3000;
export const MAX_BODY = 8_000;
export const MAX_PER_PAGE = 5;

/** Noise nobody can fix: browser quirks, extensions, cancelled wallet prompts, flaky networks. */
const IGNORE = [
  /ResizeObserver loop/i,
  /^Script error\.?$/i,
  /chrome-extension:|moz-extension:|safari-extension:|safari-web-extension:/i,
  /User rejected|rejected the request|user denied|Transaction cancelled|WalletSignTransactionError/i,
  /Failed to fetch|NetworkError when attempting|Load failed|The network connection was lost|AbortError|aborted/i,
  /Non-Error promise rejection captured/i,
];

export function shouldIgnore(message: string, stack = ""): boolean {
  if (!message.trim()) return true;
  return IGNORE.some((re) => re.test(message) || (re.source.includes("extension") && re.test(stack)));
}

/** Path only: no query string or hash (they can hold codes, refs or wallet addresses). */
export function cleanUrl(href: string): string {
  try {
    const url = new URL(href);
    return url.pathname.slice(0, 200);
  } catch {
    return "";
  }
}

const SOLANA_ADDR = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g;
const EVM_ADDR = /\b0x[0-9a-fA-F]{40}\b/g;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;

/** Drop things that could identify someone (emails, wallet addresses) before storing. */
export function scrub(text: string, max: number): string {
  return text.replace(EMAIL, "<email>").replace(EVM_ADDR, "<0x>").replace(SOLANA_ADDR, "<addr>").slice(0, max);
}

/** Same bug on another build or line should group together: drop chunk hashes, query strings and line:col. */
export function normalizeFrame(line: string): string {
  return line
    .replace(/\?[^\s):]*/g, "")
    .replace(/-[A-Za-z0-9_]{6,12}\.js/g, ".js")
    .replace(/:\d+:\d+/g, "")
    .replace(/https?:\/\/[^/\s]+/g, "")
    .trim();
}

export function topFrame(stack: string): string {
  const lines = stack.split("\n").map((l) => l.trim());
  return lines.find((l) => /^at |@/.test(l)) ?? "";
}

/** Message with numbers stripped + top frame, hashed (FNV-1a, 2 x 32 bit). */
export function fingerprint(report: Pick<ErrorReport, "message" | "stack">): string {
  const key = `${report.message.replace(/\d+/g, "#").replace(/(["'`]).*?\1/g, "$1…$1").slice(0, 200)}|${normalizeFrame(topFrame(report.stack))}`;
  let a = 2166136261;
  let b = 0x811c9dc5 ^ 0x5bd1e995;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619) >>> 0;
    b = Math.imul(b ^ c, 2246822519) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

const SOURCES = new Set<ErrorSource>(["error", "rejection", "boundary"]);

/** Server side: validate and trim whatever the browser sent. Null = drop it. */
export function parseReport(body: unknown): ErrorReport | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const message = typeof b.message === "string" ? scrub(b.message.trim(), MAX_MESSAGE) : "";
  const stack = typeof b.stack === "string" ? scrub(b.stack, MAX_STACK) : "";
  if (shouldIgnore(message, stack)) return null;
  return {
    message,
    stack,
    source: SOURCES.has(b.source as ErrorSource) ? (b.source as ErrorSource) : "error",
    url: typeof b.url === "string" ? cleanUrl(b.url.startsWith("/") ? `https://x${b.url}` : b.url) : "",
    release: typeof b.release === "string" ? b.release.replace(/[^\w.-]/g, "").slice(0, 40) : "",
  };
}

/** Browser side: build a report from whatever was thrown. */
export function toReport(error: unknown, source: ErrorSource, href: string, release: string): ErrorReport {
  let message = "";
  let stack = "";
  if (error instanceof Error) {
    message = `${error.name && error.name !== "Error" ? `${error.name}: ` : ""}${error.message}`;
    stack = error.stack ?? "";
  } else if (typeof error === "string") message = error;
  else {
    try {
      message = JSON.stringify(error) ?? "";
    } catch {
      message = String(error);
    }
  }
  return { message: scrub(message, MAX_MESSAGE), stack: scrub(stack, MAX_STACK), source, url: cleanUrl(href), release };
}

/** Per page load: at most MAX_PER_PAGE reports and each kind once. */
export class ReportGate {
  private seen = new Set<string>();
  allow(report: ErrorReport): boolean {
    if (shouldIgnore(report.message, report.stack)) return false;
    const fp = fingerprint(report);
    if (this.seen.has(fp) || this.seen.size >= MAX_PER_PAGE) return false;
    this.seen.add(fp);
    return true;
  }
}
