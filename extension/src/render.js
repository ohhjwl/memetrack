/**
 * Draws a MemeTrack safety read (the /api/v1/safety answer) as HTML. Shared by the on-page
 * panel (content.js, inside a shadow root) and the toolbar popup. Every value from the API is
 * escaped; links are built here, never taken from the answer except the MemeTrack coin link.
 */
(function () {
  const CSS = `
:host { all: initial; }
.mt, .mt * { box-sizing: border-box; }
.mt {
  --bg: #0b0c0f; --panel: #12141a; --raise: #191c24; --line: #262a35; --fg: #f2f4f7; --muted: #a3aab8; --faint: #858d9b;
  --hot: #c8f169; --up: #3ddc84; --warn: #f5b84a; --down: #ff5c6c;
  font: 13px/1.4 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  color: var(--fg); -webkit-font-smoothing: antialiased; letter-spacing: 0;
}
.mt a { color: inherit; }
.mt button { font: inherit; color: inherit; cursor: pointer; }
.card { width: 340px; max-height: min(640px, calc(100vh - 32px)); display: flex; flex-direction: column; background: var(--bg); border: 1px solid var(--line); border-radius: 16px; box-shadow: 0 18px 50px rgba(0,0,0,.55), 0 0 0 1px rgba(200,241,105,.06); overflow: hidden; }
.popup .card { width: 100%; max-height: none; border: 0; border-radius: 0; box-shadow: none; }
.head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--line); background: var(--panel); }
.head .brand { font-weight: 800; font-size: 13px; letter-spacing: -.01em; white-space: nowrap; }
.head .brand b { color: var(--hot); font-weight: 800; }
.head .site { min-width: 0; color: var(--faint); font-size: 11px; margin-left: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.head .sp { flex: 1; }
.head svg, .head .icon { flex: none; }
.icon { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 8px; border: 0; background: transparent; color: var(--muted); }
.icon:hover { background: var(--raise); color: var(--fg); }
.icon:focus-visible, .btn:focus-visible, .pill:focus-visible { outline: 2px solid var(--hot); outline-offset: 2px; }
.body { overflow: auto; padding: 12px; display: grid; gap: 12px; scrollbar-width: thin; scrollbar-color: var(--line) transparent; }
.coin { display: flex; align-items: center; gap: 10px; }
.coin img, .coin .ph { width: 34px; height: 34px; border-radius: 10px; background: var(--raise); object-fit: cover; flex: none; }
.coin .ph { display: grid; place-items: center; font-weight: 800; color: var(--muted); }
.coin .names { min-width: 0; flex: 1; }
.coin .sym { font-weight: 800; font-size: 15px; letter-spacing: -.01em; }
.coin .chain { display: inline-block; margin-left: 6px; padding: 1px 6px; border-radius: 6px; background: var(--raise); color: var(--muted); font-size: 10px; font-weight: 700; vertical-align: 2px; }
.coin .nm { color: var(--faint); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.stat { background: var(--panel); border-radius: 10px; padding: 7px 8px; }
.stat .k { color: var(--faint); font-size: 10px; text-transform: uppercase; letter-spacing: .06em; font-weight: 700; }
.stat .v { font-weight: 700; font-variant-numeric: tabular-nums; margin-top: 1px; }
.score { display: flex; align-items: center; gap: 12px; background: var(--panel); border-radius: 14px; padding: 10px 12px; }
.ring { position: relative; width: 62px; height: 62px; flex: none; }
.ring svg { transform: rotate(-90deg); }
.ring .n { position: absolute; inset: 0; display: grid; place-items: center; font-weight: 800; font-size: 20px; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
.grade { font-weight: 800; font-size: 16px; letter-spacing: -.01em; }
.sub { color: var(--muted); font-size: 12px; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.chip { padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 600; background: rgba(255,92,108,.12); color: #ff8a95; }
.chip.ok { background: rgba(61,220,132,.12); color: var(--up); }
.warn { border-radius: 12px; padding: 9px 10px; background: rgba(255,92,108,.1); box-shadow: inset 0 0 0 1px rgba(255,92,108,.35); }
.warn .t { display: flex; align-items: center; gap: 6px; color: var(--down); font-weight: 700; }
.warn .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--down); animation: mtpulse 1.4s ease-in-out infinite; }
.warn .d { color: var(--muted); font-size: 12px; margin-top: 2px; }
@keyframes mtpulse { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .warn .dot { animation: none; } }
.sec h3 { margin: 0 0 6px; font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: var(--faint); font-weight: 800; }
.parts { display: grid; gap: 7px; }
.part .row { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; }
.part .row b { font-weight: 700; }
.bar { height: 5px; border-radius: 99px; background: var(--raise); overflow: hidden; margin-top: 3px; }
.bar i { display: block; height: 100%; border-radius: 99px; }
.part .note { color: var(--faint); font-size: 11px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kv { display: grid; gap: 4px; font-size: 12px; }
.kv > div { display: flex; justify-content: space-between; gap: 10px; }
.kv span:first-child { color: var(--muted); }
.kv span:last-child { font-weight: 600; font-variant-numeric: tabular-nums; text-align: right; }
.holders { display: grid; gap: 3px; margin-top: 6px; }
.holder { display: grid; grid-template-columns: 16px 1fr 52px; align-items: center; gap: 6px; font-size: 11.5px; }
.holder .i { color: var(--faint); font-variant-numeric: tabular-nums; }
.holder .w { position: relative; height: 18px; border-radius: 6px; background: var(--panel); overflow: hidden; }
.holder .w i { position: absolute; inset: 0 auto 0 0; background: rgba(200,241,105,.16); }
.holder .w.ins i { background: rgba(255,92,108,.2); }
.holder .w a { position: relative; display: block; padding: 1px 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); text-decoration: none; }
.holder .w a:hover { color: var(--fg); }
.holder .p { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
.moves { display: grid; gap: 3px; margin-top: 4px; }
.move { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--muted); }
.move .s { color: var(--down); font-weight: 600; }
.move .b { color: var(--up); font-weight: 600; }
.foot { display: grid; gap: 8px; padding: 10px 12px 12px; border-top: 1px solid var(--line); background: var(--panel); }
.mt .btn { display: flex; align-items: center; justify-content: center; gap: 6px; height: 36px; border-radius: 10px; border: 0; background: var(--hot); color: #0b0c0f; font-weight: 800; text-decoration: none; }
.mt .btn:hover { filter: brightness(1.06); }
.meta { display: flex; justify-content: space-between; color: var(--faint); font-size: 10.5px; }
.state { padding: 22px 12px; text-align: center; color: var(--muted); }
.spin { width: 22px; height: 22px; margin: 0 auto 8px; border-radius: 50%; border: 2.5px solid var(--line); border-top-color: var(--hot); animation: mtspin .8s linear infinite; }
@keyframes mtspin { to { transform: rotate(360deg); } }
.pill { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px 0 6px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); box-shadow: 0 10px 30px rgba(0,0,0,.5); font-weight: 700; }
.pill .num { display: grid; place-items: center; min-width: 28px; height: 28px; padding: 0 5px; border-radius: 999px; color: #0b0c0f; font-weight: 800; font-variant-numeric: tabular-nums; }
.pill .lab { font-size: 12px; }
.pill .alert { width: 8px; height: 8px; border-radius: 50%; background: var(--down); animation: mtpulse 1.4s ease-in-out infinite; }
`;

  const COLORS = { up: "#3ddc84", hot: "#f5b84a", down: "#ff5c6c", faint: "#4a5060" };
  const CHAIN_LABEL = { solana: "SOL", base: "BASE", bsc: "BNB" };
  const EXPLORER = {
    solana: (a) => `https://solscan.io/account/${a}`,
    base: (a) => `https://basescan.org/address/${a}`,
    bsc: (a) => `https://bscscan.com/address/${a}`,
  };
  const TX = { solana: (s) => `https://solscan.io/tx/${s}` };

  const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const tone = (score) => (score == null ? "faint" : score >= 75 ? "up" : score >= 40 ? "hot" : "down");

  function usd(n) {
    if (n == null || !Number.isFinite(n)) return "–";
    const a = Math.abs(n);
    if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    return `$${Math.round(n).toLocaleString()}`;
  }

  function pct(n, digits) {
    if (n == null || !Number.isFinite(n)) return "–";
    const d = digits ?? (Math.abs(n) >= 10 ? 0 : 1);
    return `${n.toFixed(d)}%`;
  }

  const short = (a) => (a && a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a || "");

  function ago(iso, now) {
    if (!iso) return "";
    const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.round(s / 60)}m ago`;
    if (s < 86400) return `${Math.round(s / 3600)}h ago`;
    return `${Math.round(s / 86400)}d ago`;
  }

  const LOGO = `<svg viewBox="0 0 64 64" width="20" height="20" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#07070A"/><path d="M15 47V20l17 17 17-20" fill="none" stroke="#3DDC84" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M38.5 15.5H50.5V27.5" fill="none" stroke="#3DDC84" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="49" cy="47" r="3.6" fill="#3DDC84"/></svg>`;

  function ring(score) {
    const r = 26;
    const c = 2 * Math.PI * r;
    const t = tone(score);
    const fill = score == null ? 0 : Math.max(0.02, score / 100);
    return `<div class="ring"><svg width="62" height="62" viewBox="0 0 62 62" aria-hidden="true"><circle cx="31" cy="31" r="${r}" fill="none" stroke="#262a35" stroke-width="6"/><circle cx="31" cy="31" r="${r}" fill="none" stroke="${COLORS[t]}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${(c * fill).toFixed(1)} ${c.toFixed(1)}"/></svg><div class="n" style="color:${COLORS[t]}">${score == null ? "?" : esc(score)}</div></div>`;
  }

  function header(opts) {
    const site = opts.site ? `<span class="site">on ${esc(opts.site)}</span>` : "";
    const buttons = opts.popup
      ? ""
      : `<button class="icon" data-act="collapse" title="Minimise" aria-label="Minimise panel"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg></button>
         <button class="icon" data-act="hide" title="Hide on this page" aria-label="Hide panel on this page"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
    return `<div class="head">${LOGO}<span class="brand">Meme<b>Track</b> Safety</span>${site}<span class="sp"></span>${buttons}</div>`;
  }

  function coinBlock(d) {
    const c = d.coin;
    const sym = c ? c.symbol : short(d.address);
    const img = c && c.image ? `<img src="${esc(c.image)}" alt="" referrerpolicy="no-referrer">` : `<div class="ph">${esc((sym || "?").slice(0, 1))}</div>`;
    const stats = c
      ? `<div class="stats"><div class="stat"><div class="k">MC</div><div class="v">${usd(c.marketCap)}</div></div><div class="stat"><div class="k">Liq</div><div class="v">${usd(d.liquidity && d.liquidity.usd != null ? d.liquidity.usd : c.liquidity)}</div></div><div class="stat"><div class="k">24h</div><div class="v" style="color:${c.change24h >= 0 ? COLORS.up : COLORS.down}">${c.change24h >= 0 ? "+" : ""}${pct(c.change24h)}</div></div></div>`
      : "";
    return `<div class="coin">${img}<div class="names"><div class="sym">${esc(sym)}<span class="chain">${esc(CHAIN_LABEL[d.chain] || d.chain)}</span></div><div class="nm">${esc(c ? c.name : d.address)}</div></div></div>${stats}`;
  }

  function scoreBlock(d) {
    const t = tone(d.score);
    const flags = (d.flags || []).filter((f) => !(d.warnings || []).includes(f));
    const chips = flags.length ? `<div class="chips">${flags.map((f) => `<span class="chip">${esc(f)}</span>`).join("")}</div>` : d.score != null && d.score >= 75 ? `<div class="chips"><span class="chip ok">No red flags</span></div>` : "";
    const sub = d.score == null ? "No safety report yet" : d.checks && d.checks.label && d.checks.label !== "Unknown" ? `${d.chain === "solana" ? "RugCheck" : "GoPlus"}: ${esc(d.checks.label)}` : "Safety score";
    return `<div class="score">${ring(d.score)}<div><div class="grade" style="color:${COLORS[t]}">${esc(d.grade)}</div><div class="sub">${sub}</div>${chips}</div></div>`;
  }

  function warnBlock(d) {
    if (!d.warnings || d.warnings.length === 0) return "";
    return `<div class="warn" role="alert"><div class="t"><span class="dot"></span>Rug warning: ${d.warnings.map(esc).join(" · ")}</div>${d.warningNote ? `<div class="d">${esc(d.warningNote)}</div>` : ""}</div>`;
  }

  function partsBlock(d) {
    if (!d.parts || d.parts.length === 0) return "";
    const rows = d.parts
      .map((p) => {
        const t = tone(p.score);
        return `<div class="part"><div class="row"><span>${esc(p.title)}</span><b style="color:${COLORS[t]}">${p.score == null ? "–" : esc(p.score)}</b></div><div class="bar"><i style="width:${p.score == null ? 0 : p.score}%;background:${COLORS[t]}"></i></div>${p.notes && p.notes[0] ? `<div class="note" title="${esc(p.notes.join(" · "))}">${esc(p.notes[0])}</div>` : ""}</div>`;
      })
      .join("");
    return `<div class="sec"><h3>Score breakdown</h3><div class="parts">${rows}</div></div>`;
  }

  function checksBlock(d) {
    const c = d.checks;
    if (!c) return "";
    const rows = [];
    if (c.honeypot != null) rows.push(["Honeypot", c.honeypot ? `<span style="color:${COLORS.down}">Yes, sells fail</span>` : "No"]);
    if (c.buyTax != null || c.sellTax != null) rows.push(["Buy / sell tax", `${pct(c.buyTax, 1)} / ${pct(c.sellTax, 1)}`]);
    if (c.mintOn != null) rows.push(["Mint authority", c.mintOn ? `<span style="color:${COLORS.down}">On</span>` : "Off"]);
    if (c.freezeOn != null) rows.push(["Freeze authority", c.freezeOn ? `<span style="color:${COLORS.down}">On</span>` : "Off"]);
    if (c.lpLockedPct != null) rows.push(["LP locked", pct(c.lpLockedPct)]);
    if (d.liquidity && d.liquidity.drainedPct != null) rows.push(["Liquidity", `<span style="color:${COLORS.down}">Down ${esc(d.liquidity.drainedPct)}% in 15 min</span>`]);
    if (rows.length === 0) return "";
    return `<div class="sec"><h3>Contract</h3><div class="kv">${rows.map(([k, v]) => `<div><span>${esc(k)}</span><span>${v}</span></div>`).join("")}</div></div>`;
  }

  function holdersBlock(d) {
    const h = d.holders;
    if (!h) return "";
    const link = EXPLORER[d.chain] || EXPLORER.solana;
    const top = (h.wallets || []).slice(0, 5);
    const max = Math.max(1, ...top.map((w) => w.pct));
    const list = top
      .map(
        (w, i) =>
          `<div class="holder"><span class="i">${i + 1}</span><div class="w${w.insider ? " ins" : ""}"><i style="width:${Math.min(100, (w.pct / max) * 100).toFixed(0)}%"></i><a href="${esc(link(w.address))}" target="_blank" rel="noopener noreferrer" title="${esc(w.address)}">${esc(short(w.address))}${w.insider ? " · insider" : ""}</a></div><span class="p">${pct(w.pct, 1)}</span></div>`,
      )
      .join("");
    const kv = [];
    if (h.total != null) kv.push(["Holders", Number(h.total).toLocaleString()]);
    if (h.top10Pct != null) kv.push(["Top 10 hold", pct(h.top10Pct)]);
    if (h.insiders) kv.push(["Linked insiders", esc(h.insiders)]);
    return `<div class="sec"><h3>Top holders</h3><div class="kv">${kv.map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join("")}</div>${list ? `<div class="holders">${list}</div>` : ""}</div>`;
  }

  function devBlock(d, now) {
    const v = d.dev;
    if (!v) return "";
    const link = EXPLORER[d.chain] || EXPLORER.solana;
    const rows = [];
    if (v.wallet) rows.push(["Wallet", `<a href="${esc(link(v.wallet))}" target="_blank" rel="noopener noreferrer">${esc(short(v.wallet))}</a>`]);
    if (v.holdsPct != null) rows.push(["Holds now", v.holdsPct < 0.05 ? "Sold out" : pct(v.holdsPct, 1)]);
    if (v.launchPct != null && v.launchPct > 0) rows.push(["Got at launch", pct(v.launchPct, 1)]);
    if (v.soldPct) rows.push(["Sold", `<span style="color:${COLORS.down}">${pct(v.soldPct, 1)}</span>${v.lastSellAt ? ` · ${esc(ago(v.lastSellAt, now))}` : ""}`]);
    if (v.sentPct) rows.push(["Sent to other wallets", pct(v.sentPct, 1)]);
    if (v.otherCoins != null) rows.push(["Other coins", `${esc(v.otherCoins)}${v.deadCoins != null ? ` · <span style="color:${v.deadCoins > 0 ? COLORS.down : COLORS.up}">${esc(v.deadCoins)} dead</span>` : ""}`]);
    if (v.ruggedBefore) rows.push(["History", `<span style="color:${COLORS.down}">Rugged before</span>`]);
    const tx = TX[d.chain];
    const moves = (v.moves || [])
      .slice(0, 3)
      .map((m) => {
        const cls = m.kind === "buy" ? "b" : "s";
        const label = m.kind === "sell" ? "Sold" : m.kind === "buy" ? "Bought" : "Sent";
        const what = `<span class="${cls}">${label} ${pct(m.pct, 1)}</span>${m.sol ? ` · ${esc(m.sol)} SOL` : ""}`;
        const when = m.at ? esc(ago(m.at, now)) : "";
        return `<div class="move">${tx ? `<a href="${esc(tx(m.signature))}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">${what}</a>` : `<span>${what}</span>`}<span>${when}</span></div>`;
      })
      .join("");
    if (rows.length === 0 && !moves) return "";
    return `<div class="sec"><h3>Dev wallet</h3><div class="kv">${rows.map(([k, val]) => `<div><span>${k}</span><span>${val}</span></div>`).join("")}</div>${moves ? `<div class="moves">${moves}</div>` : ""}</div>`;
  }

  function launchBlock(d) {
    const l = d.launch;
    if (!l) return d.pending && d.pending.includes("launch") ? `<div class="sec"><h3>Launch</h3><div class="sub">Reading the first trades on chain…</div></div>` : "";
    if (l.status !== "done") return `<div class="sec"><h3>Launch</h3><div class="sub">${l.status === "busy" ? "Too many trades to read back to launch" : "No opening trades found on chain"}</div></div>`;
    const now = (n) => (n == null ? "" : ` · ${pct(n, 1)} now`);
    const rows = [
      ["Bundle", l.bundleWallets ? `${esc(l.bundleWallets)} wallets got ${pct(l.bundlePct, 1)}${now(l.bundleNowPct)}` : "None"],
      ["Snipers", l.sniperWallets ? `${esc(l.sniperWallets)} wallets got ${pct(l.sniperPct, 1)}${now(l.sniperNowPct)}` : "None"],
    ];
    if (l.insiderNowPct != null) rows.push(["Dev + bundle + snipers", pct(l.insiderNowPct, 1)]);
    if (l.devFundedWallets) rows.push(["Funded by the dev", `<span style="color:${COLORS.down}">${esc(l.devFundedWallets)} wallets</span>`]);
    if (l.linkedClusters) rows.push(["Linked wallet groups", esc(l.linkedClusters)]);
    return `<div class="sec"><h3>Launch</h3><div class="kv">${rows.map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join("")}</div></div>`;
  }

  function footer(d, now) {
    const href = typeof d.url === "string" && /^https:\/\/(www\.)?memetrack\.lol\//.test(d.url) ? d.url : `https://www.memetrack.lol/app?coin=${encodeURIComponent(`${d.chain}:${d.address}`)}`;
    const link = `${href}${href.includes("?") ? "&" : "?"}utm_source=extension`;
    return `<div class="foot"><a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Open in MemeTrack<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7M9 7h8v8"/></svg></a><div class="meta"><span>Updated ${esc(ago(d.checkedAt, now))}</span><span>Not financial advice</span></div></div>`;
  }

  /** The full card. `state`: { status: "loading" | "ok" | "error", data, error, site, popup }. */
  function renderCard(state) {
    const now = Date.now();
    const head = header(state);
    if (state.status === "loading" && !state.data) return `${head}<div class="state"><div class="spin"></div>Checking this coin…</div>`;
    if (state.status === "error" && !state.data) return `${head}<div class="state">${esc(state.error || "Couldn't read this coin.")}<br><button class="btn" data-act="retry" style="margin:12px auto 0;padding:0 16px">Try again</button></div>`;
    const d = state.data;
    const body = [coinBlock(d), scoreBlock(d), warnBlock(d), partsBlock(d), launchBlock(d), devBlock(d, now), holdersBlock(d), checksBlock(d)].filter(Boolean).join("");
    return `${head}<div class="body">${body}</div>${footer(d, now)}`;
  }

  /** The minimised pill. */
  function renderPill(state) {
    const d = state.data;
    const score = d ? d.score : null;
    const t = tone(score);
    const label = state.status === "loading" && !d ? "Checking…" : d ? esc(d.grade) : "Safety";
    const alert = d && d.warnings && d.warnings.length ? `<span class="alert" title="${esc(d.warnings.join(" · "))}"></span>` : "";
    return `<button class="pill" data-act="expand" aria-label="Open MemeTrack safety panel">${LOGO}<span class="num" style="background:${COLORS[t]}">${score == null ? "?" : esc(score)}</span><span class="lab">${label}</span>${alert}</button>`;
  }

  globalThis.MemeTrackRender = { CSS, renderCard, renderPill, usd, pct };
})();
