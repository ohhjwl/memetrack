import satori from "satori";
import inter500 from "@/assets/fonts/inter-latin-500-normal.woff?inline";
import inter600 from "@/assets/fonts/inter-latin-600-normal.woff?inline";
import inter700 from "@/assets/fonts/inter-latin-700-normal.woff?inline";
import bricolage700 from "@/assets/fonts/bricolage-grotesque-latin-700-normal.woff?inline";
import { DEFAULT_THEME } from "@/lib/themes";
import { ordinalRank, signedPct, signedUsd, type ShareStats } from "@/lib/share-card-core";

/**
 * Server-rendered 1200x630 PNG of a trader's paper results, for X/Telegram link
 * previews and the "Download image" button. Uses the site's default (Ink & Lime)
 * colours and the Rising M mark.
 */

export const SHARE_IMAGE_WIDTH = 1200;
export const SHARE_IMAGE_HEIGHT = 630;

const T = DEFAULT_THEME;

const LOGO = `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#07070A"/><path d="M15 47V20l17 17 17-20" fill="none" stroke="#3DDC84" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M38.5 15.5H50.5V27.5" fill="none" stroke="#3DDC84" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="49" cy="47" r="3.6" fill="#3DDC84"/></svg>`,
).toString("base64")}`;

function fontData(dataUrl: string) {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const buf = Buffer.from(base64, "base64");
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

let fonts: Parameters<typeof satori>[1]["fonts"] | null = null;
function loadFonts() {
  fonts ??= [
    { name: "Inter", data: fontData(inter500), weight: 500, style: "normal" },
    { name: "Inter", data: fontData(inter600), weight: 600, style: "normal" },
    { name: "Inter", data: fontData(inter700), weight: 700, style: "normal" },
    { name: "Bricolage Grotesque", data: fontData(bricolage700), weight: 700, style: "normal" },
  ];
  return fonts;
}

/** Keep names to characters the bundled Latin fonts can draw. */
function printable(text: string, max: number) {
  const clean = text.replace(/[^ -ɏ]/g, "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, background: T.raise, borderRadius: 22, padding: "22px 26px" }}>
      <div style={{ fontSize: 22, fontWeight: 500, color: T.faint }}>{label}</div>
      <div style={{ fontSize: 40, fontWeight: 700, color: tone ?? T.fg, marginTop: 6, letterSpacing: -1 }}>{value}</div>
      <div style={{ fontSize: 20, fontWeight: 500, color: T.muted, marginTop: 4 }}>{sub}</div>
    </div>
  );
}

function CardTree({ stats }: { stats: ShareStats }) {
  const up = stats.pnl >= 0;
  const tone = up ? T.up : T.down;
  const name = printable(stats.name || "Trader", 28);
  const best = stats.best && stats.best.pnl > 0 ? stats.best : null;
  const rankValue = stats.hidden ? "Private" : ordinalRank(stats.rank);
  const rankSub = stats.hidden ? "Hidden from the board" : stats.rank ? `of ${stats.ranked.toLocaleString("en-US")} traders` : "Trade to get ranked";

  return (
    <div
      style={{
        width: SHARE_IMAGE_WIDTH,
        height: SHARE_IMAGE_HEIGHT,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: T.bg,
        fontFamily: "Inter",
        color: T.fg,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: SHARE_IMAGE_WIDTH - 72,
          height: SHARE_IMAGE_HEIGHT - 72,
          boxSizing: "border-box",
          background: T.panel,
          borderRadius: 34,
          border: `2px solid ${T.line}`,
          padding: "34px 44px 30px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <img src={LOGO} width={52} height={52} style={{ borderRadius: 12 }} />
            <div style={{ fontSize: 30, fontWeight: 700, marginLeft: 16, letterSpacing: -0.5 }}>MemeTrack</div>
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 20,
              fontWeight: 600,
              color: T.muted,
              background: T.chip,
              borderRadius: 999,
              padding: "8px 18px",
              textTransform: "uppercase",
              letterSpacing: 2,
            }}
          >
            Paper trading results
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 22 }}>
          <div style={{ fontFamily: "Bricolage Grotesque", fontSize: 44, fontWeight: 700, color: T.fg, letterSpacing: -1.2 }}>{name}</div>
          <div style={{ display: "flex", alignItems: "flex-end", marginTop: 2 }}>
            <div style={{ fontSize: 104, fontWeight: 700, color: tone, letterSpacing: -4, lineHeight: 1 }}>{signedPct(stats.returnPct)}</div>
            <div style={{ display: "flex", flexDirection: "column", marginLeft: 26, marginBottom: 12 }}>
              <div style={{ fontSize: 30, fontWeight: 600, color: tone }}>{signedUsd(stats.pnl)}</div>
              <div style={{ fontSize: 20, fontWeight: 500, color: T.faint }}>on $10,000 paper, all time</div>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", marginTop: 28, gap: 18 }}>
          <Tile label="Leaderboard" value={rankValue} sub={rankSub} tone={stats.rank && stats.rank <= 3 && !stats.hidden ? T.hot : undefined} />
          <Tile
            label="Best trade"
            value={best ? `$${printable(best.symbol, 10)}` : "—"}
            sub={best ? `${signedPct(best.pct)} · ${signedUsd(best.pnl)}` : "No winning sells yet"}
            tone={best ? T.up : undefined}
          />
          <Tile
            label="Win rate"
            value={stats.winRate == null ? "—" : `${stats.winRate}%`}
            sub={`${stats.trades.toLocaleString("en-US")} ${stats.trades === 1 ? "trade" : "trades"}`}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "auto", fontSize: 20, color: T.faint }}>
          <div style={{ display: "flex" }}>Paper trades priced by the server from live quotes. No real money.</div>
          <div style={{ display: "flex", fontWeight: 700, color: T.muted }}>memetrack.lol</div>
        </div>
      </div>
    </div>
  );
}

function PrivateTree() {
  return (
    <div
      style={{
        width: SHARE_IMAGE_WIDTH,
        height: SHARE_IMAGE_HEIGHT,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: T.bg,
        fontFamily: "Inter",
        color: T.fg,
      }}
    >
      <img src={LOGO} width={120} height={120} style={{ borderRadius: 28 }} />
      <div style={{ fontFamily: "Bricolage Grotesque", fontSize: 64, fontWeight: 700, letterSpacing: -2, marginTop: 30 }}>MemeTrack</div>
      <div style={{ fontSize: 28, fontWeight: 500, color: T.muted, marginTop: 8 }}>Track memecoins. Paper trade. Climb the board.</div>
    </div>
  );
}

/** PNG bytes. `stats` null or not found draws a neutral MemeTrack card that reveals nothing. */
export async function renderShareImage(stats: ShareStats | null): Promise<Uint8Array> {
  const tree = stats?.found ? <CardTree stats={stats} /> : <PrivateTree />;
  const svg = await satori(tree, { width: SHARE_IMAGE_WIDTH, height: SHARE_IMAGE_HEIGHT, fonts: loadFonts() });
  const { Resvg } = await import("@resvg/resvg-js");
  const png = new Resvg(svg, { fitTo: { mode: "original" }, font: { loadSystemFonts: false } }).render().asPng();
  return new Uint8Array(png);
}
