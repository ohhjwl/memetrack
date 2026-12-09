/**
 * On coin pages, shows the MemeTrack safety panel in a corner (inside a shadow root so the
 * site's styles can't touch it). Follows single-page navigation, refreshes every 30 s while the
 * tab is visible, and sooner while parts of the read are still pending.
 */
(function () {
  if (window.top !== window || globalThis.__memetrackSafety__) return;
  globalThis.__memetrackSafety__ = true;

  const { coinFromUrl } = globalThis.MemeTrackSites;
  const { CSS, renderCard, renderPill } = globalThis.MemeTrackRender;
  const REFRESH_MS = 30_000;
  const PENDING_MS = 5_000;

  let prefs = { enabled: true, collapsed: false, side: "right", hiddenSites: [] };
  let coin = null;
  let state = { status: "loading", data: null, error: null };
  let host = null;
  let root = null;
  let timer = null;
  let hiddenFor = null;
  let lastHref = "";

  function mount() {
    if (host) return;
    host = document.createElement("memetrack-safety");
    host.style.cssText = "position:fixed;bottom:16px;z-index:2147483646;display:block;";
    root = host.attachShadow({ mode: "closed" });
    root.addEventListener("click", onClick);
    (document.body || document.documentElement).appendChild(host);
  }

  function unmount() {
    if (host) host.remove();
    host = null;
    root = null;
  }

  function draw() {
    if (!coin || !prefs.enabled || hiddenFor === coin.key || prefs.hiddenSites.includes(location.hostname)) {
      unmount();
      return;
    }
    mount();
    host.style.left = prefs.side === "left" ? "16px" : "auto";
    host.style.right = prefs.side === "left" ? "auto" : "16px";
    const inner = prefs.collapsed ? renderPill({ ...state }) : `<div class="card">${renderCard({ ...state, site: coin.site })}</div>`;
    root.innerHTML = `<style>${CSS}</style><div class="mt">${inner}</div>`;
  }

  function onClick(event) {
    const el = event.target.closest("[data-act]");
    if (!el) return;
    const act = el.getAttribute("data-act");
    if (act === "collapse" || act === "expand") {
      prefs.collapsed = act === "collapse";
      chrome.storage.sync.set({ collapsed: prefs.collapsed });
      draw();
    } else if (act === "hide") {
      hiddenFor = coin && coin.key;
      draw();
    } else if (act === "retry") {
      load(true);
    }
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (document.visibilityState === "visible") load(false);
      else schedule(ms);
    }, ms);
  }

  async function load(force) {
    if (!coin) return;
    const asked = coin.key;
    if (!state.data) state = { status: "loading", data: null, error: null };
    draw();
    let answer;
    try {
      answer = await chrome.runtime.sendMessage({ type: "safety", chain: coin.chain, address: coin.address, force });
    } catch {
      answer = { ok: false, error: "The extension was updated. Reload the page." };
    }
    if (!coin || coin.key !== asked) return;
    if (answer && answer.ok) state = { status: "ok", data: answer.data, error: null };
    else state = { status: "error", data: state.data, error: (answer && answer.error) || "Couldn't reach MemeTrack." };
    draw();
    const pending = state.data && state.data.pending && state.data.pending.length > 0;
    schedule(pending ? PENDING_MS : answer && answer.status === 429 ? 60_000 : REFRESH_MS);
  }

  function check() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    const found = coinFromUrl(location.href);
    const key = found ? `${found.chain}:${found.address}` : null;
    if ((coin && coin.key) === key) return;
    clearTimeout(timer);
    coin = found ? { ...found, key } : null;
    state = { status: "loading", data: null, error: null };
    if (coin) load(false);
    else draw();
  }

  chrome.storage.sync.get({ enabled: true, collapsed: false, side: "right", hiddenSites: [] }).then((saved) => {
    prefs = { ...prefs, ...saved };
    check();
    // Coin sites are single-page apps: watch the address for in-app navigation.
    setInterval(check, 700);
    window.addEventListener("popstate", check);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    for (const [name, { newValue }] of Object.entries(changes)) if (name in prefs) prefs[name] = newValue;
    draw();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && coin && state.data && Date.now() - Date.parse(state.data.checkedAt) > REFRESH_MS) load(false);
  });
})();
