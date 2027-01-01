import { lazy, Suspense, type ComponentProps } from "react";

/**
 * Views and overlays the desk doesn't need on first paint, loaded on demand so the first load
 * ships less JavaScript: Settings, Portfolio (charts, tax report, analytics), Wallet tracker,
 * Admin, the Learn course, the trader profile and the coin chart (lightweight-charts + ticket). `preloadViews()`
 * fetches the likely ones (coin chart, trader card) once the browser is idle, so opening a coin
 * still feels instant.
 */

type SettingsProps = ComponentProps<typeof import("@/components/settings-page").SettingsPage>;
type PaperProps = ComponentProps<typeof import("@/components/paper-desk").PaperDesk>;
type WalletProps = ComponentProps<typeof import("@/components/wallet-desk").WalletDesk>;
type AdminProps = ComponentProps<typeof import("@/components/admin-desk").AdminDesk>;
type TraderProps = ComponentProps<typeof import("@/components/trader-panel").TraderPanel>;
type LearnProps = ComponentProps<typeof import("@/components/learn-desk").LearnDesk>;
type CreateProps = ComponentProps<typeof import("@/components/create-coin").CreateCoin>;
type CalloutsProps = ComponentProps<typeof import("@/components/callouts-view").CalloutsView>;
type CompareProps = ComponentProps<typeof import("@/components/compare-view").CompareView>;
type JournalSheetProps = ComponentProps<typeof import("@/components/journal-sheet").JournalSheet>;
type ProProps = ComponentProps<typeof import("@/components/pro/pro-terminal").ProTerminal>;
type PerpsProps = ComponentProps<typeof import("@/components/pro/perps-terminal").PerpsTerminal>;
type ChartProps = ComponentProps<typeof import("@/components/coin-chart").CoinChart>;

const loadChart = () => import("@/components/coin-chart");
const loadTrader = () => import("@/components/trader-panel");

const LazySettings = lazy(() => import("@/components/settings-page").then((m) => ({ default: m.SettingsPage })));
const LazyPaper = lazy(() => import("@/components/paper-desk").then((m) => ({ default: m.PaperDesk })));
const LazyWallet = lazy(() => import("@/components/wallet-desk").then((m) => ({ default: m.WalletDesk })));
const LazyAdmin = lazy(() => import("@/components/admin-desk").then((m) => ({ default: m.AdminDesk })));
const LazyLearn = lazy(() => import("@/components/learn-desk").then((m) => ({ default: m.LearnDesk })));
const LazyCreate = lazy(() => import("@/components/create-coin").then((m) => ({ default: m.CreateCoin })));
const LazyCallouts = lazy(() => import("@/components/callouts-view").then((m) => ({ default: m.CalloutsView })));
const LazyCompare = lazy(() => import("@/components/compare-view").then((m) => ({ default: m.CompareView })));
const LazyJournalSheet = lazy(() => import("@/components/journal-sheet").then((m) => ({ default: m.JournalSheet })));
const LazyPro = lazy(() => import("@/components/pro/pro-terminal").then((m) => ({ default: m.ProTerminal })));
const LazyPerps = lazy(() => import("@/components/pro/perps-terminal").then((m) => ({ default: m.PerpsTerminal })));
const LazyTrader = lazy(() => loadTrader().then((m) => ({ default: m.TraderPanel })));
const LazyChart = lazy(() => loadChart().then((m) => ({ default: m.CoinChart })));

/** In-page placeholder for a view that is still loading. */
function ViewLoading() {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[40vh] flex-1 items-center justify-center">
      <span className="size-6 animate-spin rounded-full border-2 border-line border-t-hot" aria-hidden="true" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

/** Full-screen placeholder for an overlay (coin chart, trader card) that is still loading. */
function OverlayLoading({ label }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-2 bg-bg/70 backdrop-blur-sm">
      <span className="size-7 animate-spin rounded-full border-2 border-line border-t-hot" aria-hidden="true" />
      <span className={label ? "text-sm font-semibold" : "sr-only"}>{label ?? "Loading…"}</span>
    </div>
  );
}

export function SettingsPage(props: SettingsProps) {
  return (
    <Suspense fallback={<ViewLoading />}>
      <LazySettings {...props} />
    </Suspense>
  );
}

export function PaperDesk(props: PaperProps) {
  return (
    <Suspense fallback={<ViewLoading />}>
      <LazyPaper {...props} />
    </Suspense>
  );
}

export function CreateCoin(props: CreateProps) {
  return (
    <Suspense fallback={<ViewLoading />}>
      <LazyCreate {...props} />
    </Suspense>
  );
}

export function WalletDesk(props: WalletProps) {
  return (
    <Suspense fallback={<ViewLoading />}>
      <LazyWallet {...props} />
    </Suspense>
  );
}

export function AdminDesk(props: AdminProps) {
  return (
    <Suspense fallback={<ViewLoading />}>
      <LazyAdmin {...props} />
    </Suspense>
  );
}

export function LearnDesk(props: LearnProps) {
  return (
    <Suspense fallback={<ViewLoading />}>
      <LazyLearn {...props} />
    </Suspense>
  );
}

export function CalloutsView(props: CalloutsProps) {
  return (
    <Suspense fallback={<ViewLoading />}>
      <LazyCallouts {...props} />
    </Suspense>
  );
}

export function CompareView(props: CompareProps) {
  return (
    <Suspense fallback={<ViewLoading />}>
      <LazyCompare {...props} />
    </Suspense>
  );
}

export function TraderPanel(props: TraderProps) {
  return (
    <Suspense fallback={<OverlayLoading />}>
      <LazyTrader {...props} />
    </Suspense>
  );
}

export function JournalSheet(props: JournalSheetProps) {
  return (
    <Suspense fallback={null}>
      <LazyJournalSheet {...props} />
    </Suspense>
  );
}

export function CoinChart(props: ChartProps) {
  return (
    <Suspense fallback={<OverlayLoading label="Loading chart…" />}>
      <LazyChart {...props} />
    </Suspense>
  );
}

/** Pro Mode's terminal. Its own chunk, so Lite never downloads it. */
export function ProTerminal(props: ProProps) {
  return (
    <Suspense fallback={<ViewLoading />}>
      <LazyPro {...props} />
    </Suspense>
  );
}

/** Pro Mode's perps desk, a chunk of its own too. */
export function PerpsTerminal(props: PerpsProps) {
  return (
    <Suspense fallback={<ViewLoading />}>
      <LazyPerps {...props} />
    </Suspense>
  );
}

let preloaded = false;

/** Warm the chunks people open most (a coin, a trader) once the page is idle. Safe to call often. */
export function preloadViews() {
  if (preloaded || typeof window === "undefined") return;
  preloaded = true;
  const run = () => {
    void loadChart().catch(() => undefined);
    void loadTrader().catch(() => undefined);
  };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(run, { timeout: 4000 });
  else window.setTimeout(run, 2500);
}
