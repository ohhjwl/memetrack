/*!
 * MemeTrack widgets: https://www.memetrack.lol/developers
 *
 *   <div data-memetrack="coin" data-coin="solana:<mint>"></div>
 *   <div data-memetrack="leaderboard" data-rows="5" data-window="7d"></div>
 *   <div data-memetrack="trending" data-rows="5" data-theme="light"></div>
 *   <script src="https://www.memetrack.lol/embed.js" async></script>
 *
 * Each widget draws inside its own shadow root (your page's CSS can't break it and it can't
 * touch yours), reads the public API, refreshes while visible, and links back to MemeTrack.
 * Plain ES2017, no dependencies. Call MemeTrack.scan() after adding widgets to a live page.
 */
(function (root) {
  "use strict";

  var DEFAULT_ORIGIN = "https://www.memetrack.lol";
  var REFRESH = { coin: 15000, leaderboard: 60000, trending: 30000 };

  /* ---------- formatting ---------- */

  var SUB = ["₀", "₁", "₂", "₃", "₄", "₅", "₆", "₇", "₈", "₉"];

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /** Only https links and images get into the markup. */
  function safeUrl(value) {
    return typeof value === "string" && /^https:\/\/[^\s"'<>]+$/i.test(value) ? value : "";
  }

  function sub(n) {
    return String(n)
      .split("")
      .map(function (d) {
        return SUB[Number(d)] || d;
      })
      .join("");
  }

  /** $0.0₅1234 for tiny memecoin prices, $1.234 / $12.35 / $1,234 otherwise. */
  function price(value) {
    var n = Number(value);
    if (!isFinite(n) || n <= 0) return "$0";
    if (n >= 1000) return "$" + Math.round(n).toLocaleString("en-US");
    if (n >= 1) return "$" + n.toFixed(n >= 100 ? 2 : 3);
    if (n >= 0.001) return "$" + n.toPrecision(4);
    var text = n.toFixed(20);
    var zeros = text.slice(2).search(/[1-9]/);
    var digits = text.slice(2 + zeros, 2 + zeros + 4).replace(/0+$/, "");
    return "$0.0" + sub(zeros) + digits;
  }

  function usd(value) {
    var n = Number(value);
    if (!isFinite(n)) return "$0";
    var sign = n < 0 ? "-" : "";
    var a = Math.abs(n);
    if (a >= 1e9) return sign + "$" + (a / 1e9).toFixed(a >= 1e10 ? 1 : 2) + "B";
    if (a >= 1e6) return sign + "$" + (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + "M";
    if (a >= 1e3) return sign + "$" + (a / 1e3).toFixed(a >= 1e4 ? 1 : 2) + "K";
    return sign + "$" + a.toFixed(a >= 100 ? 0 : 2);
  }

  function signedUsd(value) {
    var n = Number(value) || 0;
    return (n >= 0 ? "+" : "") + usd(n);
  }

  function pct(value) {
    var n = Number(value);
    if (!isFinite(n)) n = 0;
    var a = Math.abs(n);
    return (n < 0 ? "-" : "+") + a.toFixed(a >= 100 ? 0 : 1) + "%";
  }

  function tone(value) {
    return Number(value) < 0 ? "down" : "up";
  }

  function withRef(url, medium) {
    var clean = safeUrl(url);
    if (!clean) return "";
    return clean + (clean.indexOf("?") >= 0 ? "&" : "?") + "utm_source=embed&utm_medium=" + encodeURIComponent(medium);
  }

  /* ---------- styles ---------- */

  var THEMES = {
    dark: "--bg:#0a0b0e;--panel:#111318;--raise:#171a20;--line:#22262e;--fg:#f3f5f7;--muted:#a8afbb;--faint:#858d9b;--up:#3ee08f;--down:#ff5470;--hot:#c8f169;--on-hot:#0a0b0e;",
    light: "--bg:#ffffff;--panel:#ffffff;--raise:#f3f5f7;--line:#e3e6ea;--fg:#0d0f12;--muted:#424854;--faint:#5c6370;--up:#0b7a43;--down:#c4203f;--hot:#c8f169;--on-hot:#0a0b0e;",
  };

  var CSS =
    ":host{all:initial;display:block;max-width:420px;contain:content}" +
    "*{box-sizing:border-box;margin:0;padding:0}" +
    ".w{font:14px/1.35 Inter,ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:var(--fg);background:var(--panel);border:1px solid var(--line);border-radius:16px;overflow:hidden;-webkit-font-smoothing:antialiased}" +
    "a{color:inherit;text-decoration:none}" +
    ".num{font-variant-numeric:tabular-nums}" +
    ".up{color:var(--up)}.down{color:var(--down)}.faint{color:var(--faint)}.muted{color:var(--muted)}" +
    ".hd{display:flex;align-items:center;justify-content:space-between;gap:8px;height:48px;padding:0 16px;border-bottom:1px solid var(--line)}" +
    ".ttl{font-family:'Bricolage Grotesque',Inter,ui-sans-serif,system-ui,sans-serif;font-weight:700;font-size:15px;letter-spacing:-.01em}" +
    ".tag{font-size:11px;font-weight:600;color:var(--faint);text-transform:uppercase;letter-spacing:.06em}" +
    ".row{display:flex;align-items:center;gap:10px;height:48px;padding:0 16px;border-bottom:1px solid var(--line)}" +
    ".row:hover{background:var(--raise)}" +
    ".rk{width:18px;flex:none;font-size:12px;font-weight:600;color:var(--faint);text-align:right}" +
    ".rk.top{color:var(--hot)}" +
    ".nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}" +
    ".sm{font-size:12px}" +
    ".rt{text-align:right;flex:none}" +
    ".av{width:28px;height:28px;flex:none;border-radius:999px;background:var(--raise);object-fit:cover}" +
    ".av.lg{width:40px;height:40px}" +
    ".ft{display:flex;align-items:center;justify-content:space-between;gap:8px;height:47px;padding:0 16px;font-size:12px}" +
    ".brand{display:inline-flex;align-items:center;gap:6px;color:var(--faint);font-weight:600}" +
    ".brand:hover{color:var(--fg)}" +
    ".brand svg{width:16px;height:16px;border-radius:4px}" +
    ".cta{display:inline-flex;align-items:center;gap:4px;height:32px;padding:0 12px;border-radius:999px;background:var(--hot);color:var(--on-hot);font-weight:700;font-size:12px}" +
    ".cta:hover{filter:brightness(1.06)}" +
    ".link{color:var(--muted);font-weight:600}.link:hover{color:var(--fg)}" +
    ".coin{padding:16px 16px 12px}" +
    ".ch{display:flex;align-items:center;gap:10px}" +
    ".sym{font-family:'Bricolage Grotesque',Inter,ui-sans-serif,system-ui,sans-serif;font-weight:700;font-size:17px;letter-spacing:-.01em}" +
    ".px{display:flex;align-items:baseline;gap:10px;margin-top:12px}" +
    ".big{font-family:'Bricolage Grotesque',Inter,ui-sans-serif,system-ui,sans-serif;font-weight:700;font-size:26px;letter-spacing:-.02em}" +
    ".chip{font-size:12px;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--raise)}" +
    ".grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:12px}" +
    ".cell{background:var(--raise);border-radius:10px;padding:6px 8px}" +
    ".cell b{display:block;font-size:13px;font-weight:600}" +
    ".cell span{font-size:10px;font-weight:600;color:var(--faint);text-transform:uppercase;letter-spacing:.05em}" +
    ".stats{display:flex;gap:12px;margin-top:10px;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden}" +
    ".msg{padding:28px 16px;text-align:center;color:var(--faint);font-size:13px}" +
    ".sk{height:12px;border-radius:6px;background:var(--raise);animation:p 1.4s ease-in-out infinite}" +
    "@keyframes p{50%{opacity:.5}}" +
    "@media (prefers-reduced-motion:reduce){.sk{animation:none}}";

  var MARK =
    '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#07070A"/>' +
    '<path d="M15 47V20l17 17 17-20" fill="none" stroke="#3DDC84" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M38.5 15.5H50.5V27.5" fill="none" stroke="#3DDC84" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle cx="49" cy="47" r="3.6" fill="#3DDC84"/></svg>';

  function brand(origin, medium) {
    return (
      '<a class="brand" href="' + esc(withRef(origin + "/", medium)) + '" target="_blank" rel="noopener">' + MARK + "MemeTrack</a>"
    );
  }

  function avatar(url, large) {
    var src = safeUrl(url);
    var cls = large ? "av lg" : "av";
    return src ? '<img class="' + cls + '" src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="' + cls + '"></span>';
  }

  /* ---------- widgets (pure: data in, markup out) ---------- */

  function renderCoin(coin, origin) {
    var href = esc(withRef(coin.url, "coin"));
    var c = coin.change || {};
    var cells = [
      ["5m", c.m5],
      ["1h", c.h1],
      ["6h", c.h6],
      ["24h", c.h24],
    ]
      .map(function (pair) {
        return '<div class="cell"><span>' + pair[0] + '</span><b class="num ' + tone(pair[1]) + '">' + pct(pair[1]) + "</b></div>";
      })
      .join("");
    return (
      '<div class="coin">' +
      '<a class="ch" href="' + href + '" target="_blank" rel="noopener">' +
      avatar(coin.image, true) +
      '<div style="min-width:0;flex:1"><div class="sym nm">' + esc(coin.symbol) + "</div>" +
      '<div class="sm faint nm">' + esc(coin.name) + " · " + esc(coin.chain) + "</div></div></a>" +
      '<div class="px"><span class="big num">' + esc(price(coin.priceUsd)) + "</span>" +
      '<span class="chip num ' + tone(c.h24) + '">' + pct(c.h24) + " 24h</span></div>" +
      '<div class="grid">' + cells + "</div>" +
      '<div class="stats num"><span>MC <b>' + usd(coin.marketCap) + "</b></span><span>Liq <b>" + usd(coin.liquidity) + "</b></span><span>Vol <b>" + usd(coin.volume24h) + "</b></span></div>" +
      "</div>" +
      '<div class="ft" style="border-top:1px solid var(--line)">' + brand(origin, "coin") +
      '<a class="cta" href="' + href + '" target="_blank" rel="noopener">Trade on MemeTrack →</a></div>'
    );
  }

  function renderLeaderboard(board, origin, opts) {
    var label = board.window === "7d" ? "Last 7 days" : "All time";
    var rows = (board.rows || []).slice(0, opts.rows);
    var list = rows.length
      ? rows
          .map(function (row) {
            return (
              '<a class="row" href="' + esc(withRef(row.url, "leaderboard")) + '" target="_blank" rel="noopener">' +
              '<span class="rk num' + (row.rank <= 3 ? " top" : "") + '">' + esc(row.rank) + "</span>" +
              '<span class="nm">' + esc(row.name) + "</span>" +
              '<span class="rt"><b class="num ' + tone(row.pnlUsd) + '">' + signedUsd(row.pnlUsd) + "</b>" +
              '<div class="sm num faint">' + pct(row.returnPct) + "</div></span></a>"
            );
          })
          .join("")
      : '<div class="msg">No ranked traders yet.</div>';
    return (
      '<div class="hd"><span class="ttl">Top traders</span><span class="tag">' + label + " · paper</span></div>" +
      list +
      '<div class="ft">' + brand(origin, "leaderboard") +
      '<a class="link" href="' + esc(withRef(origin + "/app?tab=traders", "leaderboard")) + '" target="_blank" rel="noopener">Full board →</a></div>'
    );
  }

  function renderTrending(coins, origin, opts) {
    var rows = (coins || []).slice(0, opts.rows);
    var list = rows.length
      ? rows
          .map(function (coin, i) {
            var h24 = coin.change ? coin.change.h24 : 0;
            return (
              '<a class="row" href="' + esc(withRef(coin.url, "trending")) + '" target="_blank" rel="noopener">' +
              '<span class="rk num">' + (i + 1) + "</span>" +
              avatar(coin.image, false) +
              '<span class="nm">' + esc(coin.symbol) + '<div class="sm faint num" style="font-weight:400">MC ' + usd(coin.marketCap) + "</div></span>" +
              '<span class="rt"><b class="num">' + esc(price(coin.priceUsd)) + "</b>" +
              '<div class="sm num ' + tone(h24) + '">' + pct(h24) + "</div></span></a>"
            );
          })
          .join("")
      : '<div class="msg">Nothing trending right now.</div>';
    return (
      '<div class="hd"><span class="ttl">Trending coins</span><span class="tag">24h</span></div>' +
      list +
      '<div class="ft">' + brand(origin, "trending") +
      '<a class="link" href="' + esc(withRef(origin + "/app?tab=tokens", "trending")) + '" target="_blank" rel="noopener">Open the desk →</a></div>'
    );
  }

  function renderLoading(opts) {
    var n = opts.kind === "coin" ? 3 : opts.rows;
    var bars = "";
    for (var i = 0; i < n; i++) bars += '<div class="row"><div class="sk" style="width:' + (40 + ((i * 17) % 45)) + '%"></div></div>';
    return '<div class="hd"><div class="sk" style="width:110px"></div></div>' + bars;
  }

  function renderError(origin, message) {
    return '<div class="msg">' + esc(message) + '</div><div class="ft" style="border-top:1px solid var(--line)">' + brand(origin, "error") + "</div>";
  }

  /* ---------- options and data ---------- */

  function clampRows(value) {
    var n = Math.round(Number(value));
    if (!isFinite(n) || !value) return 5;
    return Math.min(10, Math.max(3, n));
  }

  function optionsOf(el) {
    var kind = el.getAttribute("data-memetrack");
    if (kind !== "coin" && kind !== "leaderboard" && kind !== "trending") return null;
    return {
      kind: kind,
      coin: (el.getAttribute("data-coin") || "").trim(),
      rows: clampRows(el.getAttribute("data-rows")),
      window: el.getAttribute("data-window") === "7d" ? "7d" : "all",
      theme: el.getAttribute("data-theme") === "light" ? "light" : "dark",
    };
  }

  /** API path for a widget, or "" when the options can't be served (bad coin id). */
  function apiPath(opts) {
    if (opts.kind === "coin") {
      var at = opts.coin.indexOf(":");
      var chain = at > 0 ? opts.coin.slice(0, at).toLowerCase() : "solana";
      var address = at > 0 ? opts.coin.slice(at + 1) : opts.coin;
      if (!/^(solana|bsc|base|ethereum)$/.test(chain) || !/^[0-9A-Za-z]{32,44}$/.test(address)) return "";
      return "/api/v1/coins/" + chain + "/" + encodeURIComponent(address);
    }
    if (opts.kind === "leaderboard") return "/api/v1/leaderboard?window=" + opts.window + "&limit=" + opts.rows;
    return "/api/v1/trending?limit=" + opts.rows;
  }

  function render(opts, data, origin) {
    if (opts.kind === "coin") return renderCoin(data, origin);
    if (opts.kind === "leaderboard") return renderLeaderboard(data, origin, opts);
    return renderTrending(data, origin, opts);
  }

  /* ---------- mounting (browser only) ---------- */

  function scriptOrigin() {
    try {
      var script = document.currentScript || document.querySelector('script[src*="/embed.js"]');
      if (script && script.src) return new URL(script.src, location.href).origin;
    } catch {
      /* fall through */
    }
    return DEFAULT_ORIGIN;
  }

  var ORIGIN = typeof document !== "undefined" ? scriptOrigin() : DEFAULT_ORIGIN;

  function mount(el) {
    if (!el || el.__memetrack) return;
    var opts = optionsOf(el);
    if (!opts) return;
    el.__memetrack = true;
    var origin = el.getAttribute("data-origin") ? safeUrl(el.getAttribute("data-origin")).replace(/\/+$/, "") || ORIGIN : ORIGIN;
    var shadow = el.attachShadow ? el.attachShadow({ mode: "open" }) : el;
    var style = document.createElement("style");
    style.textContent = ":host{" + THEMES[opts.theme] + "}" + CSS + ".w{" + THEMES[opts.theme] + "}";
    var box = document.createElement("div");
    box.className = "w";
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", opts.kind === "coin" ? "Coin price from MemeTrack" : opts.kind === "leaderboard" ? "Top traders on MemeTrack" : "Trending coins on MemeTrack");
    box.innerHTML = renderLoading(opts);
    shadow.appendChild(style);
    shadow.appendChild(box);

    var path = apiPath(opts);
    if (!path) {
      box.innerHTML = renderError(origin, "Set data-coin to chain:address, for example solana:<mint>.");
      return;
    }
    var shown = false;
    var timer = 0;
    var failures = 0;

    function schedule(ms) {
      clearTimeout(timer);
      timer = setTimeout(load, ms);
    }

    function load() {
      if (document.hidden) return schedule(REFRESH[opts.kind]);
      fetch(origin + path, { headers: { accept: "application/json" } })
        .then(function (res) {
          return res.json().then(function (body) {
            if (!res.ok) throw new Error((body && body.error && body.error.message) || "Request failed");
            return body.data;
          });
        })
        .then(function (data) {
          failures = 0;
          shown = true;
          box.innerHTML = render(opts, data, origin);
          schedule(REFRESH[opts.kind]);
        })
        .catch(function (err) {
          failures++;
          // Keep the last good numbers on a blip; only say so when nothing has loaded yet.
          if (!shown) box.innerHTML = renderError(origin, err && err.message ? err.message : "Couldn't load. Retrying…");
          schedule(Math.min(300000, REFRESH[opts.kind] * Math.pow(2, failures)));
        });
    }

    if ("IntersectionObserver" in root) {
      var seen = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) {
          seen.disconnect();
          load();
        }
      }, { rootMargin: "200px" });
      seen.observe(el);
    } else {
      load();
    }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && shown) load();
    });
  }

  function scan() {
    var list = document.querySelectorAll("[data-memetrack]");
    for (var i = 0; i < list.length; i++) mount(list[i]);
  }

  var api = {
    scan: typeof document !== "undefined" ? scan : function () {},
    mount: typeof document !== "undefined" ? mount : function () {},
    // Exposed for tests and the developers page preview.
    _render: { coin: renderCoin, leaderboard: renderLeaderboard, trending: renderTrending, price: price, usd: usd, pct: pct, esc: esc, apiPath: apiPath, withRef: withRef },
  };
  root.MemeTrack = root.MemeTrack && root.MemeTrack.scan ? root.MemeTrack : api;

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scan);
    else scan();
  }
})(typeof window !== "undefined" ? window : globalThis);
