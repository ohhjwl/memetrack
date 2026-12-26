import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ProfileFeedNote } from "@/components/copy-feed-note";
import type { CopyFeed } from "@/lib/copy-feed-core";
import { ExternalLink, Link2, Quote, ShieldAlert, ShieldCheck, Wallet } from "lucide-react";
import { toast } from "sonner";
import { ChainChip } from "@/components/chain-chip";
import type { CopySource } from "@/components/copy-desk";
import { DayGrid } from "@/components/pnl-curve";
import {
  ago,
  CoinFace,
  CopyPanel,
  curveFacts,
  hold,
  Pills,
  ProfileHero,
  signedMoney,
  signedPct,
  toneOf,
  TopTrades,
  type CopyAccess,
  type HeroStat,
  type ProfileCoin,
} from "@/components/profile-parts";
import { ClosedDetail, DayDetail, FlowSummary, OpenDetail, PerpDetail } from "@/components/profile-insights";
import { isDeskChain } from "@/lib/chains";
import { PLATFORM_LABEL } from "@/lib/platform-board-core";
import { loadPlatformProfile } from "@/lib/platform-profile";
import { refKey, type CoinNow, type PlatformProfile, type ProfileAnswer, type ProfilePosition, type ProfileRef, type ProfileThesis, type ProfileTrade } from "@/lib/platform-profile-core";
import { cn, money } from "@/lib/utils";

const REFRESH_MS = 2 * 60_000;

/** A coin the desk can open: on a chain we have, with an address. */
function opener(row: { chain: string; address: string | null; symbol: string }, onOpenCoin?: (coin: ProfileCoin) => void) {
  const { address, chain, symbol } = row;
  return onOpenCoin && address && isDeskChain(chain) ? () => onOpenCoin({ chain, address, symbol }) : undefined;
}

function compact(n: number) {
  return n.toLocaleString("en-US", { notation: n >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 });
}

/** One pump.fun, Fomo, Axiom or Hyperliquid trader. */
export function PlatformProfileView({
  target,
  copy,
  onOpenCoin,
  onWallet,
}: {
  target: ProfileRef;
  copy: CopyAccess;
  onOpenCoin?: (coin: ProfileCoin) => void;
  onWallet?: (address: string) => void;
}) {
  const load = useServerFn(loadPlatformProfile);
  const key = refKey(target);
  const [answer, setAnswer] = useState<{ key: string; value: ProfileAnswer & { feed?: CopyFeed } } | null>(null);
  const [retry, setRetry] = useState(0);
  const got = useRef("");

  useEffect(() => {
    let live = true;
    const run = () =>
      load({ data: key })
        .then((value) => {
          if (!live) return;
          // A failed refresh doesn't take away a profile that is already showing.
          if (value.status === "ok") got.current = key;
          if (value.status === "ok" || got.current !== key) setAnswer({ key, value });
        })
        .catch(() => {
          if (live && got.current !== key) setAnswer({ key, value: { status: "unavailable", profile: null, canCopy: false } });
        });
    void run();
    const id = window.setInterval(() => {
      if (!document.hidden) void run();
    }, REFRESH_MS);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [key, load, retry]);

  const current = answer?.key === key ? answer.value : null;
  const label = PLATFORM_LABEL[target.platform];

  if (!current) {
    return (
      <div role="status" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <span className="sr-only">Loading profile…</span>
        <div className="skeleton h-[34rem] rounded-2xl" />
        <div className="skeleton h-96 rounded-2xl" />
      </div>
    );
  }
  if (!current.profile) {
    return (
      <section className="rounded-2xl border border-line bg-panel p-6 text-sm text-muted">
        <p className="font-semibold text-fg">
          {current.status === "not-found" ? `No ${label} trader found here.` : current.status === "needs-key" ? `${label} profiles aren't switched on yet.` : `${label} data isn't answering right now.`}
        </p>
        <p className="mt-1">
          {current.status === "not-found"
            ? "They may have changed their name, or have no trades we can read."
            : current.status === "needs-key"
              ? "They need a free Solana Tracker API key on the server."
              : "The data provider is busy or down. It usually comes back within a minute."}
        </p>
        {current.status === "unavailable" ? (
          <button
            type="button"
            onClick={() => {
              setAnswer(null);
              setRetry((n) => n + 1);
            }}
            className="mt-4 h-10 rounded-full bg-hot px-5 text-sm font-semibold text-bg"
          >
            Try again
          </button>
        ) : null}
      </section>
    );
  }
  return <Loaded key={key} profile={current.profile} canCopy={current.canCopy} feed={current.feed} copy={copy} onOpenCoin={onOpenCoin} onWallet={onWallet} />;
}

function Loaded({
  profile,
  canCopy,
  feed,
  copy,
  onOpenCoin,
  onWallet,
}: {
  profile: PlatformProfile;
  canCopy: boolean;
  feed?: CopyFeed;
  copy: CopyAccess;
  onOpenCoin?: (coin: ProfileCoin) => void;
  onWallet?: (address: string) => void;
}) {
  const { platform, curve, sim } = profile;
  const label = PLATFORM_LABEL[platform];
  const real = curve?.kind === "realized";
  const [range, setRange] = useState(30);
  // Providers with real daily results get 90 days; copy.top gives pump.fun and Fomo 30 (7 when they're on the 7-day board).
  const ranges = real || !curve ? [7, 30, 90] : profile.realized7 != null ? [7, 30] : [30];
  const shown = ranges.includes(range) ? range : 30;
  const days = useMemo(() => {
    if (!curve) return null;
    const from = new Date(Date.now() - shown * 86_400_000).toISOString().slice(0, 10);
    return curve.days.filter((row) => row.day > from);
  }, [curve, shown]);
  const value = real && days ? days.reduce((sum, row) => sum + row.pnl, 0) : shown === 7 ? profile.realized7 : profile.realized30;

  const facts = [
    profile.copiers != null ? { value: compact(profile.copiers), label: "copiers" } : null,
    profile.followers != null ? { value: compact(profile.followers), label: "followers" } : null,
    profile.closed != null ? { value: compact(profile.closed), label: "closed" } : null,
    profile.holdMin != null ? { value: hold(profile.holdMin), label: "median hold" } : null,
  ].filter((fact) => fact !== null);

  const stats: (HeroStat | null)[] = [
    profile.accountValue != null ? { label: "Account value", value: money(profile.accountValue) } : null,
    profile.openCount != null ? { label: "Open positions", value: compact(profile.openCount) } : null,
    profile.unrealized != null ? { label: "Open P&L", value: signedMoney(profile.unrealized), className: toneOf(profile.unrealized) } : null,
    profile.winRate != null ? { label: "Win rate, 30D", value: `${Math.round(profile.winRate * 100)}%` } : null,
    profile.roi != null ? { label: "ROI, 30D", value: signedPct(profile.roi * 100), className: toneOf(profile.roi) } : null,
    profile.volume != null ? { label: platform === "axiom" ? "Volume, 90D" : "Volume, 30D", value: money(profile.volume) } : null,
    profile.maxDrawdownPct != null ? { label: "Max drawdown, 30D", value: `-${profile.maxDrawdownPct.toFixed(1)}%` } : null,
    ...(real ? curveFacts(days) : []),
  ];

  const source: CopySource = platform === "axiom" ? { kind: "wallet", id: profile.id, label: profile.name } : { kind: "platform", id: refKey(profile), label: profile.name };

  function copyLink() {
    const url = `${window.location.origin}/app?trader=${encodeURIComponent(refKey(profile))}`;
    void (navigator.clipboard?.writeText(url) ?? Promise.reject(new Error("no clipboard"))).then(() => toast("Profile link copied")).catch(() => toast(url));
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
      <div className="flex min-w-0 flex-col gap-4">
        <ProfileHero
          platform={platform}
          platformLabel={label}
          name={profile.name}
          avatar={profile.avatar}
          facts={facts}
          tags={
            profile.badges.length && platform === "hyperliquid"
              ? profile.badges.map((badge) => (
                  <span key={badge.label} className="rounded-full bg-chip px-2 py-0.5 text-xs font-medium text-muted">
                    {badge.label}
                  </span>
                ))
              : undefined
          }
          headline={`Realized P&L · last ${shown} days`}
          value={value}
          ranges={ranges.map((id) => ({ id, label: `${id}D` }))}
          range={shown}
          onRange={setRange}
          copyable={canCopy}
          actions={
            <>
              {platform === "axiom" && onWallet ? (
                <IconAction label="Open in the wallet tracker" onClick={() => onWallet(profile.id)}>
                  <Wallet className="size-4" aria-hidden />
                </IconAction>
              ) : null}
              <IconAction label="Copy profile link" onClick={copyLink}>
                <Link2 className="size-4" aria-hidden />
              </IconAction>
              <a
                href={profile.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`See this trader on ${profile.source}`}
                title={`See this trader on ${profile.source}`}
                className="tap grid size-9 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg"
              >
                <ExternalLink className="size-4" aria-hidden />
              </a>
            </>
          }
          chartTitle={real || !sim ? "Realized P&L" : `If you copied them, $${sim.sizeUsd} a trade`}
          chartAside={
            !real && sim ? (
              <span className="rounded-full border border-line px-2.5 py-1 text-xs font-medium text-muted" title="A simulation, not this trader's own P&L">
                Simulation
              </span>
            ) : null
          }
          days={days}
          chartNote={curve?.note}
          empty={`${profile.source} has no day-by-day results for this trader.`}
          stats={stats.filter((stat) => stat !== null)}
        />

        <TopTrades rows={profile.top} images={profile.images} percentOnly={!real} onOpenCoin={onOpenCoin} />
        {!real && profile.top.length ? <p className="-mt-2 text-xs text-faint">Return on the best trades a copier could have closed, {sim?.delaySec}s after them.</p> : null}

        {days?.length ? <DayDetail days={days} real={real} range={shown} /> : null}
        {profile.perps ? <PerpDetail perps={profile.perps} /> : null}
        <ClosedDetail profile={profile} />
        <OpenDetail profile={profile} />
        <div className={cn("grid items-start gap-4", profile.theses.length > 0 && "xl:grid-cols-2")}>
          <Positions profile={profile} onOpenCoin={onOpenCoin} />
          {profile.theses.length ? <Theses rows={profile.theses} images={profile.images} onOpenCoin={onOpenCoin} /> : null}
        </div>
        <Trades profile={profile} onOpenCoin={onOpenCoin} />
        {profile.worst.length ? (
          <div>
            <h2 className="mb-2 text-sm font-semibold tracking-tight">
              Biggest losers <span className="font-normal text-faint">{real ? "last 30 days" : "for a copier, last 30 days"}</span>
            </h2>
            <TopTrades rows={profile.worst} images={profile.images} percentOnly={!real} worst onOpenCoin={onOpenCoin} />
          </div>
        ) : null}
        {days?.length ? <DayGrid days={days} title={real ? "Realized by day" : "Copy simulation by day"} note={real ? undefined : curve?.note} /> : null}
        <p className="text-xs leading-relaxed text-faint">
          Data from{" "}
          <a href={profile.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-fg">
            {profile.source}
          </a>
          , read {ago(Date.parse(profile.fetchedAt))} ago. This is not a MemeTrack account, and MemeTrack isn&apos;t affiliated with {label}. Not financial advice.
        </p>
      </div>

      <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-0">
        <CopyPanel
          source={source}
          copy={copy}
          blocked={
            platform === "hyperliquid"
              ? "Hyperliquid trades are leveraged perps, which MemeTrack doesn't trade. You can follow their results here."
              : !canCopy
                ? <CopyOff label={label} admin={copy.admin === true} />
                : undefined
          }
        />
        {platform === "pumpfun" || platform === "fomo" ? (
          <ProfileFeedNote
            feed={feed}
            canCopy={canCopy}
            copying={copy.rules.some((rule) => rule.enabled && rule.sourceKind === source.kind && rule.sourceId === source.id)}
            label={label}
            name={profile.name}
            onCopy={copy.onAdvanced}
          />
        ) : null}
        <CopyCheck profile={profile} />
      </aside>
    </div>
  );
}

function IconAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="tap grid size-9 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg">
      {children}
    </button>
  );
}

/** Copying pump.fun and Fomo traders needs a key on the server. Only the admin can do something about it. */
function CopyOff({ label, admin }: { label: string; admin: boolean }) {
  if (!admin)
    return (
      <>
        <p>Copying {label} traders isn&apos;t open yet. Their results still update here.</p>
        <p className="mt-2">You can already copy Axiom wallets and MemeTrack traders.</p>
      </>
    );
  return (
    <>
      <p>
        <span className="font-semibold text-fg">Needs a paid copy.top plan.</span> copy.top&apos;s free key is only for personal use and testing, not for a site other people use. Only you, the admin, see this.
      </p>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5">
        <li>
          Pick a plan at{" "}
          <a href="https://copy.top/api" target="_blank" rel="noopener noreferrer" className="font-medium text-fg underline">
            copy.top/api
          </a>
          .
        </li>
        <li>
          In Vercel, add its key as <code className="rounded bg-chip px-1 py-0.5 text-xs text-fg">COPYTOP_API_KEY</code> (Production, Secret).
        </li>
        <li>Redeploy. The copy controls show up here.</li>
      </ol>
    </>
  );
}

const VERDICT = { clean: "Clean", watch: "Watch", flagged: "Flagged" } as const;

/** Is this trader worth copying? copy.top's fair-play verdict and what the delay costs a copier. */
function CopyCheck({ profile }: { profile: PlatformProfile }) {
  const { sim, fairPlay } = profile;
  if (!sim && !fairPlay) return null;
  const Icon = fairPlay === "clean" ? ShieldCheck : ShieldAlert;
  return (
    <section className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight">Before you copy</h2>
        {fairPlay ? (
          <span
            className={cn("inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold", fairPlay === "clean" ? "bg-up/15 text-up" : fairPlay === "flagged" ? "bg-down/15 text-down" : "bg-chip text-fg")}
            title="copy.top's fair-play verdict"
          >
            <Icon className="size-3.5" aria-hidden />
            {VERDICT[fairPlay]}
          </span>
        ) : null}
      </div>
      {profile.badges.length ? (
        <ul className="mt-3 flex flex-col gap-2">
          {profile.badges.map((badge) => (
            <li key={badge.label} className="text-xs leading-relaxed">
              <span className={cn("font-semibold", badge.tone === "bad" ? "text-down" : badge.tone === "good" ? "text-up" : "text-fg")}>{badge.label.slice(0, 1).toUpperCase() + badge.label.slice(1)}</span>
              {badge.detail ? <span className="text-muted">: {badge.detail}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {sim ? (
        <dl className="mt-3 divide-y divide-line border-t border-line text-sm">
          <Line label={`A copier, ${sim.delaySec}s behind`} value={sim.roi == null ? signedMoney(sim.pnl) : signedPct(sim.roi * 100)} tone={toneOf(sim.pnl)} />
          {sim.traderRoi != null ? <Line label="The trader, same trades" value={signedPct(sim.traderRoi * 100)} tone={toneOf(sim.traderRoi)} /> : null}
          {sim.winRate != null ? <Line label="Copies that made money" value={`${Math.round(sim.winRate * 100)}%`} /> : null}
          {sim.delayCost != null && sim.delayCost > 0 ? <Line label="Lost to the delay" value={`-${money(sim.delayCost)}`} /> : null}
          {sim.maxDrawdown != null ? <Line label="Biggest drop" value={`-${money(sim.maxDrawdown)}`} /> : null}
        </dl>
      ) : null}
    </section>
  );
}

function Line({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <dt className="text-muted">{label}</dt>
      <dd className={cn("font-semibold tabular-nums", tone)}>{value}</dd>
    </div>
  );
}

type Sort = "size" | "pnl" | "date";
const FIRST = 8;

function Positions({ profile, onOpenCoin }: { profile: PlatformProfile; onOpenCoin?: (coin: ProfileCoin) => void }) {
  const [side, setSide] = useState<"open" | "closed">("open");
  const [sort, setSort] = useState<Sort>("size");
  const [all, setAll] = useState(false);
  const hasClosed = profile.closedPositions.length > 0;
  const source = side === "closed" && hasClosed ? profile.closedPositions : profile.open;
  const rows = [...source].sort((a, b) =>
    sort === "size" ? b.value - a.value : sort === "date" ? (b.openedAt ?? 0) - (a.openedAt ?? 0) : (b.pnl ?? b.ret ?? 0) - (a.pnl ?? a.ret ?? 0),
  );
  const dated = source.some((row) => row.openedAt);
  const closed = side === "closed" && hasClosed;
  // A busy wallet: we only have its best results, not every close.
  const best = closed && profile.closed == null;
  const listed = source.reduce((sum, row) => sum + row.value, 0);
  const total = closed ? source.length : (profile.openCount ?? source.length);
  return (
    <section className="min-w-0 rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <h2 className="text-sm font-semibold tracking-tight">
        Their positions <span className="font-normal text-faint tabular-nums">{best ? `best ${total} of the last 30 days` : total.toLocaleString()}</span>
      </h2>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {hasClosed ? (
          <Pills
            label="Positions"
            value={side}
            options={[
              { id: "open", label: "Open" },
              { id: "closed", label: "Closed" },
            ]}
            onChange={setSide}
          />
        ) : (
          <span className="text-xs text-faint">{source.length < total ? `Largest ${source.length}` : "Open now"}</span>
        )}
        <Pills<Sort>
          label="Sort by"
          value={sort}
          options={[{ id: "size", label: "Size" }, { id: "pnl", label: "P&L" }, ...(dated ? [{ id: "date" as const, label: "Date" }] : [])]}
          onChange={setSort}
        />
      </div>
      {rows.length ? (
        <div className="mt-2 divide-y divide-line">
          {rows.slice(0, all ? undefined : FIRST).map((row, i) => (
            <PositionRow key={`${row.chain}:${row.address ?? row.symbol}:${i}`} row={row} closed={closed} total={closed ? 0 : listed} now={row.address ? profile.coins[row.address] : undefined} image={row.address ? profile.images[row.address] : undefined} onClick={opener(row, onOpenCoin)} />
          ))}
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted">{profile.openCount == null ? "Open positions aren't available right now." : "No open positions right now."}</p>
      )}
      {rows.length > FIRST ? (
        <button type="button" onClick={() => setAll((on) => !on)} className="mt-2 h-10 w-full rounded-full border border-line text-sm font-medium text-muted hover:bg-raise hover:text-fg">
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      ) : null}
    </section>
  );
}

/** "$4.2M MC · $210K liquidity · +42% 24h" */
function nowText(now?: CoinNow) {
  if (!now) return "";
  return `${money(now.marketCap)} MC · ${money(now.liquidity)} liq · ${signedPct(now.change24)} 24h`;
}

function PositionRow({ row, closed, total, now, image, onClick }: { row: ProfilePosition; closed: boolean; /** Value of all listed positions, for each one's share. */ total: number; now?: CoinNow; image?: string; onClick?: () => void }) {
  const market = nowText(now);
  const part = total > 0 ? row.value / total : 0;
  const about = closed
    ? [row.invested != null ? `${money(row.invested)} in` : "", row.holdMin != null ? `held ${hold(row.holdMin)}` : "", row.buys != null && row.sells != null ? `${row.buys} buys, ${row.sells} sells` : ""]
    : [row.detail ?? (row.openedAt ? `Opened ${ago(row.openedAt)} ago` : ""), part >= 0.01 ? `${Math.round(part * 100)}% of the list` : ""];
  return (
    <Row onClick={onClick} label={`Open ${row.symbol}`}>
      <CoinFace symbol={row.symbol} image={image} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold">{row.symbol}</span>
          {row.address && isDeskChain(row.chain) ? <ChainChip chain={row.chain} /> : null}
          {row.dead ? <span className="rounded bg-down/15 px-1.5 text-[0.6875rem] font-semibold text-down">Dead</span> : null}
        </span>
        <span className="block truncate text-xs text-faint tabular-nums">{about.filter(Boolean).join(" · ") || (closed ? "Closed" : "Open")}</span>
        {market ? <span className="block truncate text-xs text-muted tabular-nums">{market}</span> : null}
      </span>
      <span className="text-right tabular-nums">
        <span className="block text-sm font-semibold">{closed ? (row.pnl == null ? "—" : <span className={toneOf(row.pnl)}>{signedMoney(row.pnl)}</span>) : money(row.value)}</span>
        <span className={cn("block text-xs", toneOf(row.pnl ?? row.ret))}>
          {!closed && row.pnl != null ? `${signedMoney(row.pnl)} ` : ""}
          {row.ret != null ? (!closed && row.pnl != null ? `(${signedPct(row.ret * 100)})` : signedPct(row.ret * 100)) : ""}
        </span>
      </span>
    </Row>
  );
}

function Theses({ rows, images, onOpenCoin }: { rows: ProfileThesis[]; images: Record<string, string>; onOpenCoin?: (coin: ProfileCoin) => void }) {
  return (
    <section className="min-w-0 rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <h2 className="text-sm font-semibold tracking-tight">
        Theses &amp; calls <span className="font-normal text-faint">latest {rows.length}</span>
      </h2>
      <div className="mt-3 flex flex-col gap-3">
        {rows.map((row) => {
          const open = opener(row, onOpenCoin);
          return (
            <article key={row.id} className="rounded-xl border border-line bg-raise/50 p-3.5">
              <div className="flex items-center gap-2">
                <CoinFace symbol={row.symbol} image={row.address ? images[row.address] : undefined} className="size-7" />
                {open ? (
                  <button type="button" onClick={open} className="truncate text-sm font-semibold hover:underline">
                    {row.symbol}
                  </button>
                ) : (
                  <span className="truncate text-sm font-semibold">{row.symbol}</span>
                )}
                <span className="text-xs text-faint">{ago(row.time)} ago</span>
                {row.usd != null || row.ret != null ? (
                  <span className={cn("ml-auto shrink-0 text-xs font-semibold tabular-nums", toneOf(row.usd ?? row.ret))} title="Since they posted this">
                    {row.usd != null ? signedMoney(row.usd) : ""} {row.ret != null ? `(${signedPct(row.ret * 100)})` : ""}
                  </span>
                ) : null}
              </div>
              <p className="mt-2 flex gap-2 text-sm leading-relaxed text-muted">
                <Quote className="mt-1 size-3 shrink-0 text-faint" aria-hidden />
                <span className="min-w-0 break-words">{row.text}</span>
              </p>
              {row.entryCap != null ? (
                <p className="mt-2 text-xs text-faint tabular-nums">
                  Got in at {money(row.entryCap)} MC{row.cap != null ? `, ${money(row.cap)} now` : ""}
                </p>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Trades({ profile, onOpenCoin }: { profile: PlatformProfile; onOpenCoin?: (coin: ProfileCoin) => void }) {
  const [side, setSide] = useState<"all" | "buy" | "sell">("all");
  const perps = profile.platform === "hyperliquid";
  const rows = profile.trades.filter((row) => side === "all" || row.side === side);
  return (
    <section className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight">{perps ? "Latest closes" : "Latest trades"}</h2>
        {perps || !profile.trades.length ? null : (
          <Pills
            label="Trades"
            value={side}
            options={[
              { id: "all", label: "All" },
              { id: "buy", label: "Buys" },
              { id: "sell", label: "Sells" },
            ]}
            onChange={setSide}
          />
        )}
      </div>
      <FlowSummary profile={profile} />
      {rows.length ? (
        <div className="mt-2 divide-y divide-line">
          {rows.map((row) => (
            <TradeRow key={row.id} row={row} now={row.address ? profile.coins[row.address] : undefined} image={row.address ? profile.images[row.address] : undefined} onClick={opener(row, onOpenCoin)} />
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">{profile.trades.length ? "None in their latest trades." : "No recent trades to show."}</p>
      )}
    </section>
  );
}

function TradeRow({ row, now, image, onClick }: { row: ProfileTrade; now?: CoinNow; image?: string; onClick?: () => void }) {
  // Only when we know the market cap at the trade itself: what the coin did since.
  const since = row.capAtTrade && row.marketCap && now ? now.marketCap / row.marketCap - 1 : null;
  const good = row.label ? (row.pnl ?? 0) >= 0 : row.side === "buy";
  return (
    <Row onClick={onClick} label={`Open ${row.symbol}`}>
      <CoinFace symbol={row.symbol} image={image} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{row.symbol}</span>
        <span className="block text-xs text-faint tabular-nums">
          {row.marketCap != null ? `${money(row.marketCap)} MC · ` : ""}
          {ago(row.time)} ago
        </span>
        {since != null && now ? (
          <span className="block truncate text-xs text-muted tabular-nums">
            Now {money(now.marketCap)} <span className={toneOf(since)}>{signedPct(since * 100)}</span>
          </span>
        ) : null}
      </span>
      <span className={cn("rounded-md px-2 py-1 text-xs font-semibold", row.label ? "bg-chip text-fg" : good ? "bg-up/15 text-up" : "bg-down/15 text-down")}>{row.label ?? (row.side === "buy" ? "Buy" : "Sell")}</span>
      <span className="w-20 text-right tabular-nums">
        <span className="block text-sm font-semibold">{money(row.usd)}</span>
        {row.pnl != null ? <span className={cn("block text-xs", toneOf(row.pnl))}>{signedMoney(row.pnl)}</span> : null}
      </span>
    </Row>
  );
}

function Row({ onClick, label, children }: { onClick?: () => void; label: string; children: React.ReactNode }) {
  if (!onClick) return <div className="flex items-center gap-3 py-2.5">{children}</div>;
  return (
    <button type="button" onClick={onClick} title={label} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-raise">
      {children}
    </button>
  );
}
