/**
 * Browser crash reports to our own server (Sentry was tried and dropped).
 * Pure rules + tests: what to send, how to group, what to ignore.
 */

export type ErrorSource = "error" | "rejection" | "boundary" | "csp";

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

/* ---------- Content-Security-Policy violation reports ---------- */

/** Where a CSP report's blocked thing came from, as a short host or keyword ("inline", "eval"). */
function blockedLabel(raw: unknown): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return "unknown";
  if (text === "inline" || text === "eval" || text === "wasm-eval" || text === "self" || text === "data" || text === "blob") return text;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.host : url.protocol.replace(":", "");
  } catch {
    return text.slice(0, 60);
  }
}

/**
 * One browser CSP violation report, in either format browsers send: the old `report-uri` body
 * (`{"csp-report": {...}}`, kebab-case) or a Reporting API list (`[{type: "csp-violation", body}]`,
 * camelCase; the first entry is used). Grouped by directive + blocked host, so a week of reports
 * reads as a short list in the admin Errors desk. Extensions' own scripts are ignored.
 */
export function parseCspReport(body: unknown, release = ""): ErrorReport | null {
  let r: Record<string, unknown> | null = null;
  if (Array.isArray(body)) {
    const first = body.find((item) => item && typeof item === "object" && (item as { type?: unknown }).type === "csp-violation") as { body?: unknown } | undefined;
    if (first?.body && typeof first.body === "object") r = first.body as Record<string, unknown>;
  } else if (body && typeof body === "object" && (body as Record<string, unknown>)["csp-report"]) {
    r = (body as Record<string, Record<string, unknown>>)["csp-report"];
  }
  if (!r || typeof r !== "object") return null;
  const pick = (...keys: string[]) => keys.map((key) => r![key]).find((value) => typeof value === "string" && value) as string | undefined;
  const directive = (pick("effectiveDirective", "effective-directive", "violated-directive") ?? "").split(" ")[0].slice(0, 40);
  const blocked = pick("blockedURL", "blocked-uri") ?? "";
  const sourceFile = pick("sourceFile", "source-file") ?? "";
  if (!directive) return null;
  if (/^(chrome|moz|safari|safari-web)-extension:/i.test(blocked) || /^(chrome|moz|safari|safari-web)-extension:/i.test(sourceFile)) return null;
  const sample = scrub(pick("sample", "script-sample") ?? "", 80);
  return {
    message: scrub(`CSP would block ${directive}: ${blockedLabel(blocked)}`, MAX_MESSAGE),
    stack: [sourceFile && `source ${scrub(cleanUrl(sourceFile) || sourceFile, 200)}`, sample && `sample ${sample}`].filter(Boolean).join("\n"),
    source: "csp",
    url: cleanUrl(pick("documentURL", "document-uri") ?? ""),
    release: release.slice(0, 40),
  };
}
