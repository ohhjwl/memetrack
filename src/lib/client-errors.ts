import { ReportGate, MAX_BODY, toReport, type ErrorSource } from "@/lib/client-errors-core";

/**
 * Sends browser crashes to /api/client-errors (Admin desk > Errors). No user id,
 * no query strings, emails or wallet addresses (see client-errors-core.ts).
 */

const gate = new ReportGate();
let started = false;

export function reportError(error: unknown, source: ErrorSource = "error") {
  if (typeof window === "undefined") return;
  try {
    const report = toReport(error, source, window.location.href, typeof __RELEASE__ === "string" ? __RELEASE__ : "");
    if (!gate.allow(report)) return;
    const body = JSON.stringify(report).slice(0, MAX_BODY);
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon?.("/api/client-errors", blob)) return;
    void fetch("/api/client-errors", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => undefined);
  } catch {
    // Reporting must never throw.
  }
}

/** Call once in the browser. Returns a cleanup. */
export function startErrorReporting(): () => void {
  if (started || typeof window === "undefined") return () => undefined;
  started = true;
  const onError = (event: ErrorEvent) => {
    // Resource load errors (img, script tags) have no error object and aren't crashes.
    if (!event.error && !event.message) return;
    reportError(event.error ?? event.message, "error");
  };
  const onRejection = (event: PromiseRejectionEvent) => reportError(event.reason, "rejection");
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    started = false;
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
