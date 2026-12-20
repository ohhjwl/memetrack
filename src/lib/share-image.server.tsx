import satori from "satori";
import inter500 from "@/assets/fonts/inter-latin-500-normal.woff?inline";
import inter600 from "@/assets/fonts/inter-latin-600-normal.woff?inline";
import inter700 from "@/assets/fonts/inter-latin-700-normal.woff?inline";
import bricolage700 from "@/assets/fonts/bricolage-grotesque-latin-700-normal.woff?inline";
import { DEFAULT_THEME } from "@/lib/themes";
import {
  compactUsd,
  multipleText,
  ordinalRank,
  periodInfo,
  priceUsd,
  signedPct,
  signedUsd,
  type ShareStats,
  type ShareTrade,
} from "@/lib/share-card-core";
import { seasonCardPnl, topPercentText, type SeasonCard } from "@/lib/season-card-core";
import { placeLabel } from "@/lib/contest-core";
import { CHAIN_LABEL, ageText, compact, pctText, priceText, type CoinPageData } from "@/lib/coin-page-core";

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
  const allTime = stats.period === "all";
  const info = periodInfo(stats.period);
  const rankValue = stats.hidden ? "Private" : ordinalRank(stats.rank);
  const rankSub = stats.hidden ? "Hidden from the board" : stats.rank ? `of ${stats.ranked.toLocaleString("en-US")} traders` : "Trade to get ranked";
  // Only all time and 7D have a board to rank on; the other windows show closed trades instead.
  const ranks = allTime || stats.period === "7d";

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
            {allTime ? "Paper trading results" : `Paper results · ${info.label}`}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 22 }}>
          <div style={{ fontFamily: "Bricolage Grotesque", fontSize: 44, fontWeight: 700, color: T.fg, letterSpacing: -1.2 }}>{name}</div>
          <div style={{ display: "flex", alignItems: "flex-end", marginTop: 2 }}>
            <div style={{ fontSize: 104, fontWeight: 700, color: tone, letterSpacing: -4, lineHeight: 1 }}>{signedPct(stats.returnPct)}</div>
            <div style={{ display: "flex", flexDirection: "column", marginLeft: 26, marginBottom: 12 }}>
              <div style={{ fontSize: 30, fontWeight: 600, color: tone }}>{signedUsd(stats.pnl)}</div>
              <div style={{ fontSize: 20, fontWeight: 500, color: T.faint }}>
                {allTime ? "on $10,000 paper, all time" : `closed trades, ${info.long}`}
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", marginTop: 28, gap: 18 }}>
          {ranks ? (
            <Tile
              label={allTime ? "Leaderboard" : "7D leaderboard"}
              value={rankValue}
              sub={rankSub}
              tone={stats.rank && stats.rank <= 3 && !stats.hidden ? T.hot : undefined}
            />
          ) : (
            <Tile
              label="Closed trades"
              value={stats.sells.toLocaleString("en-US")}
              sub={stats.sells ? `${Math.round(((stats.winRate ?? 0) * stats.sells) / 100)} green` : "None in this window"}
            />
          )}
          <Tile
            label="Best trade"
            value={best ? `$${printable(best.symbol, 10)}` : "—"}
            sub={best ? `${signedPct(best.pct)} · ${signedUsd(best.pnl)}` : "No winning sells yet"}
            tone={best ? T.up : undefined}
          />
          <Tile
            label="Win rate"
            value={stats.winRate == null ? "—" : `${stats.winRate}%`}
            sub={allTime ? `${stats.trades.toLocaleString("en-US")} ${stats.trades === 1 ? "trade" : "trades"}` : `${stats.sells.toLocaleString("en-US")} closed`}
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


function Figure({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, background: T.raise, borderRadius: 22, padding: "20px 24px" }}>
      <div style={{ fontSize: 20, fontWeight: 500, color: T.faint }}>{label}</div>
      <div style={{ fontSize: 36, fontWeight: 700, color: T.fg, marginTop: 4, letterSpacing: -1 }}>{value}</div>
      <div style={{ fontSize: 19, fontWeight: 500, color: T.muted, marginTop: 2 }}>{sub}</div>
    </div>
  );
}

function TradeTree({ trade }: { trade: ShareTrade }) {
  const up = trade.pnl >= 0;
  const tone = up ? T.up : T.down;
  const symbol = printable(trade.symbol || "COIN", 12);
  const name = printable(trade.name || "Trader", 24);
  const hasMc = trade.entryMc > 0 && trade.exitMc > 0;
  const multiple = multipleText(trade.multiple);
  const date = new Date(trade.time || Date.now()).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const pctText = signedPct(trade.pct);
  const pctSize = pctText.length > 8 ? 96 : 116;

  return (
    <div style={{ width: SHARE_IMAGE_WIDTH, height: SHARE_IMAGE_HEIGHT, display: "flex", alignItems: "center", justifyContent: "center", background: T.bg, fontFamily: "Inter", color: T.fg }}>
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
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ display: "flex", fontSize: 20, fontWeight: 600, color: T.muted }}>{name}</div>
            <div
              style={{
                display: "flex",
                fontSize: 20,
                fontWeight: 700,
                color: trade.open ? T.bg : T.muted,
                background: trade.open ? T.hot : T.chip,
                borderRadius: 999,
                padding: "8px 18px",
                textTransform: "uppercase",
                letterSpacing: 2,
              }}
            >
              {trade.open ? "Open · paper" : "Closed · paper"}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginTop: 24 }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontFamily: "Bricolage Grotesque", fontSize: 64, fontWeight: 700, letterSpacing: -2, lineHeight: 1 }}>${symbol}</div>
            <div style={{ display: "flex", alignItems: "flex-end", marginTop: 10 }}>
              <div style={{ fontSize: pctSize, fontWeight: 700, color: tone, letterSpacing: -4, lineHeight: 1 }}>{pctText}</div>
              <div style={{ display: "flex", flexDirection: "column", marginLeft: 24, marginBottom: 10 }}>
                <div style={{ fontSize: 32, fontWeight: 600, color: tone }}>{signedUsd(trade.pnl)}</div>
                <div style={{ fontSize: 20, fontWeight: 500, color: T.faint }}>
                  {trade.open ? `unrealized · ${date}` : `realized · ${date}`}
                </div>
              </div>
            </div>
          </div>
          {multiple && trade.multiple >= 1.5 ? (
            <div
              style={{
                display: "flex",
                fontFamily: "Bricolage Grotesque",
                fontSize: 60,
                fontWeight: 700,
                color: T.bg,
                background: T.hot,
                borderRadius: 26,
                padding: "10px 26px",
                letterSpacing: -1.5,
                marginBottom: 8,
              }}
            >
              {multiple}
            </div>
          ) : null}
        </div>

        <div style={{ display: "flex", marginTop: 28, gap: 18 }}>
          <Figure label={hasMc ? "Entry MC" : "Entry"} value={hasMc ? compactUsd(trade.entryMc) : priceUsd(trade.entryPrice)} sub={`Cost ${compactUsd(trade.cost)}`} />
          <Figure
            label={hasMc ? (trade.open ? "MC now" : "Exit MC") : trade.open ? "Now" : "Exit"}
            value={hasMc ? compactUsd(trade.exitMc) : priceUsd(trade.exitPrice)}
            sub={`${trade.open ? "Worth" : "Sold for"} ${compactUsd(trade.value)}`}
          />
          <Figure
            label="Leaderboard"
            value={trade.hidden ? "Private" : ordinalRank(trade.rank)}
            sub={trade.hidden ? "Hidden from the board" : "all-time paper rank"}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "auto", fontSize: 20, color: T.faint }}>
          <div style={{ display: "flex" }}>Paper trade priced by the server from live quotes. No real money.</div>
          <div style={{ display: "flex", fontWeight: 700, color: T.muted }}>memetrack.lol</div>
        </div>
      </div>
    </div>
  );
}

function Move({ label, value }: { label: string; value: number }) {
  const tone = value > 0 ? T.up : value < 0 ? T.down : T.muted;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", marginLeft: 30 }}>
      <div style={{ fontSize: 18, fontWeight: 500, color: T.faint }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: tone, marginTop: 2 }}>{pctText(value)}</div>
    </div>
  );
}

function CoinTree({ coin }: { coin: CoinPageData }) {
  const symbol = printable(coin.symbol || "COIN", 12);
  const name = printable(coin.name || symbol, 30);
  const day = coin.change.h24;
  const tone = day > 0 ? T.up : day < 0 ? T.down : T.muted;
  const letter = (symbol[0] ?? "?").toUpperCase();
  return (
    <div style={{ width: SHARE_IMAGE_WIDTH, height: SHARE_IMAGE_HEIGHT, display: "flex", alignItems: "center", justifyContent: "center", background: T.bg, fontFamily: "Inter", color: T.fg }}>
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
          <div style={{ display: "flex", fontSize: 20, fontWeight: 700, color: T.bg, background: T.hot, borderRadius: 999, padding: "8px 18px", textTransform: "uppercase", letterSpacing: 2 }}>
            {CHAIN_LABEL[coin.chain] ?? coin.chain}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", marginTop: 22 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 88, height: 88, borderRadius: 28, background: T.raise, fontFamily: "Bricolage Grotesque", fontSize: 52, fontWeight: 700, color: T.hot }}>
            {letter}
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginLeft: 26 }}>
            <div style={{ fontFamily: "Bricolage Grotesque", fontSize: 66, fontWeight: 700, letterSpacing: -2, lineHeight: 1 }}>${symbol}</div>
            <div style={{ fontSize: 24, fontWeight: 500, color: T.muted, marginTop: 6 }}>{name}</div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginTop: 26 }}>
          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <div style={{ fontSize: 84, fontWeight: 700, letterSpacing: -3, lineHeight: 1 }}>{priceText(coin.price)}</div>
            <div style={{ fontSize: 36, fontWeight: 700, color: tone, marginLeft: 22, marginBottom: 6 }}>{pctText(day)} 24h</div>
          </div>
          <div style={{ display: "flex", marginBottom: 4 }}>
            <Move label="5m" value={coin.change.m5} />
            <Move label="1h" value={coin.change.h1} />
            <Move label="6h" value={coin.change.h6} />
          </div>
        </div>

        <div style={{ display: "flex", marginTop: 24, gap: 18 }}>
          <Figure label="Market cap" value={compact(coin.marketCap)} sub={coin.created ? `Pool age ${ageText(coin.created)}` : "per DexScreener"} />
          <Figure label="Liquidity" value={compact(coin.liquidity)} sub={coin.dex ? printable(coin.dex, 18) : "pool"} />
          <Figure label="Volume 24h" value={compact(coin.volume)} sub={`${coin.buys24.toLocaleString("en-US")} buys · ${coin.sells24.toLocaleString("en-US")} sells`} />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "auto", fontSize: 20, color: T.faint }}>
          <div style={{ display: "flex" }}>Live chart, rug check and free paper trading</div>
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

function InviteTree({ name }: { name: string }) {
  const who = printable(name, 28);
  const chips = ["$10,000 paper book", "Rug check on every coin", "Solana, Base & BNB"];
  return (
    <div
      style={{
        width: SHARE_IMAGE_WIDTH,
        height: SHARE_IMAGE_HEIGHT,
        display: "flex",
        background: T.bg,
        fontFamily: "Inter",
        color: T.fg,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", width: SHARE_IMAGE_WIDTH - 144, height: SHARE_IMAGE_HEIGHT - 120 }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <img src={LOGO} width={60} height={60} style={{ borderRadius: 14 }} />
        <div style={{ fontSize: 32, fontWeight: 700, marginLeft: 18, letterSpacing: -0.5 }}>MemeTrack</div>
        <div
          style={{
            marginLeft: "auto",
            display: "flex",
            fontSize: 22,
            fontWeight: 600,
            color: T.bg,
            background: T.hot,
            borderRadius: 999,
            padding: "10px 22px",
          }}
        >
          You're invited
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: 64 }}>
        <div style={{ fontFamily: "Bricolage Grotesque", fontSize: who ? 76 : 84, fontWeight: 700, letterSpacing: -2.6, lineHeight: 1.02, display: "flex", flexWrap: "wrap" }}>
          {who ? (
            <>
              <span style={{ color: T.hot }}>{who}</span>
              <span style={{ marginLeft: 22 }}>invited you</span>
            </>
          ) : (
            <span>Trade memecoins smarter.</span>
          )}
        </div>
        <div style={{ fontSize: 32, fontWeight: 500, color: T.muted, marginTop: 22, lineHeight: 1.35, maxWidth: 940 }}>
          Join MemeTrack: live charts, rug checks and free paper trading. Practise first, then trade from your own wallet.
        </div>
      </div>
      <div style={{ display: "flex", marginTop: "auto", alignItems: "center" }}>
        {chips.map((chip) => (
          <div
            key={chip}
            style={{
              display: "flex",
              fontSize: 22,
              fontWeight: 600,
              border: `2px solid ${T.line}`,
              background: T.panel,
              borderRadius: 999,
              padding: "10px 20px",
              marginRight: 12,
            }}
          >
            {chip}
          </div>
        ))}
        <div style={{ marginLeft: "auto", fontSize: 24, fontWeight: 700, color: T.muted, display: "flex" }}>memetrack.lol</div>
      </div>
      </div>
    </div>
  );
}

/** PNG for an invite link preview. An empty name draws a general MemeTrack invite. */
export async function renderInviteImage(name: string): Promise<Uint8Array> {
  return toPng(<InviteTree name={name} />);
}

/** PNG bytes. `stats` null or not found draws a neutral MemeTrack card that reveals nothing. */
export async function renderShareImage(stats: ShareStats | null): Promise<Uint8Array> {
  const tree = stats?.found ? <CardTree stats={stats} /> : <PrivateTree />;
  return toPng(tree);
}

/** PNG for one closed trade or open position. Null or not found draws the neutral card. */
export async function renderTradeImage(trade: ShareTrade | null): Promise<Uint8Array> {
  return toPng(trade?.found ? <TradeTree trade={trade} /> : <PrivateTree />);
}

function SeasonTree({ card }: { card: SeasonCard }) {
  const up = card.pnl >= 0;
  const tone = up ? T.up : T.down;
  const name = printable(card.name || "Trader", 28);
  const podium = card.place >= 1 && card.place <= 3;
  const top = topPercentText(card.rank, card.entrants);
  const headline = podium ? `${placeLabel(card.place)} place` : `#${card.rank.toLocaleString("en-US")}`;
  const sub = podium ? `of ${card.entrants.toLocaleString("en-US")} traders` : `of ${card.entrants.toLocaleString("en-US")}${top ? ` · ${top}` : ""}`;
  const pctText = signedPct(card.returnPct);
  return (
    <div style={{ width: SHARE_IMAGE_WIDTH, height: SHARE_IMAGE_HEIGHT, display: "flex", alignItems: "center", justifyContent: "center", background: T.bg, fontFamily: "Inter", color: T.fg }}>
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
              fontWeight: 700,
              color: podium ? T.bg : T.muted,
              background: podium ? T.hot : T.chip,
              borderRadius: 999,
              padding: "8px 18px",
              textTransform: "uppercase",
              letterSpacing: 2,
            }}
          >
            {`Season ${card.season} · paper`}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 22 }}>
          <div style={{ fontFamily: "Bricolage Grotesque", fontSize: 44, fontWeight: 700, letterSpacing: -1.2 }}>{name}</div>
          <div style={{ display: "flex", alignItems: "flex-end", marginTop: 4 }}>
            <div style={{ fontFamily: "Bricolage Grotesque", fontSize: 120, fontWeight: 700, color: podium ? T.hot : T.fg, letterSpacing: -4, lineHeight: 1 }}>{headline}</div>
            <div style={{ display: "flex", fontSize: 30, fontWeight: 600, color: T.muted, marginLeft: 24, marginBottom: 14 }}>{sub}</div>
          </div>
        </div>

        <div style={{ display: "flex", marginTop: "auto" }}>
          <Tile label="Return" value={pctText} sub="on a $10,000 paper book" tone={tone} />
          <div style={{ display: "flex", width: 18 }} />
          <Tile label="P&L" value={seasonCardPnl(card)} sub="open coins at market price" tone={tone} />
          <div style={{ display: "flex", width: 18 }} />
          <Tile label="Closed trades" value={String(card.sells)} sub={card.winRate != null ? `${card.winRate}% win rate` : "no sells yet"} />
        </div>
        <div style={{ display: "flex", marginTop: 20, alignItems: "center" }}>
          <div style={{ fontSize: 22, fontWeight: 600, color: T.muted, display: "flex" }}>Weekly paper-trading season · everyone starts with $10,000</div>
          <div style={{ marginLeft: "auto", fontSize: 24, fontWeight: 700, color: T.muted, display: "flex" }}>memetrack.lol</div>
        </div>
      </div>
    </div>
  );
}

/** PNG for one trader's finished season. Null or not found draws the neutral card. */
export async function renderSeasonImage(card: SeasonCard | null): Promise<Uint8Array> {
  return toPng(card?.found ? <SeasonTree card={card} /> : <PrivateTree />);
}

/** PNG preview for a public coin page. Null (no pool found) draws the neutral card. */
export async function renderCoinImage(coin: CoinPageData | null): Promise<Uint8Array> {
  return toPng(coin ? <CoinTree coin={coin} /> : <PrivateTree />);
}

async function toPng(tree: Parameters<typeof satori>[0]): Promise<Uint8Array> {
  const svg = await satori(tree, { width: SHARE_IMAGE_WIDTH, height: SHARE_IMAGE_HEIGHT, fonts: loadFonts() });
  const { Resvg } = await import("@resvg/resvg-js");
  const png = new Resvg(svg, { fitTo: { mode: "original" }, font: { loadSystemFonts: false } }).render().asPng();
  return new Uint8Array(png);
}
