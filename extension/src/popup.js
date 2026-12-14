/** Toolbar popup: the safety read for the coin in the current tab, a lookup box, and settings. */
(async function () {
  const { coinFromUrl, parseLookup } = globalThis.MemeTrackSites;
  const { CSS, renderCard } = globalThis.MemeTrackRender;
  const card = document.getElementById("card");
  const style = document.createElement("style");
  style.textContent = CSS.replace(":host { all: initial; }", "");
  document.head.appendChild(style);

  let showing = null;

  function paint(state) {
    card.innerHTML = `<div class="card">${renderCard({ ...state, popup: true })}</div>`;
  }

  function empty(text) {
    card.innerHTML = `<div class="card">${renderCard({ status: "error", error: text, popup: true }).replace(/<br><button[\s\S]*<\/button>/, "")}</div>`;
  }

  async function show(coin, force) {
    showing = coin;
    paint({ status: "loading", site: coin.site === "lookup" ? null : coin.site });
    const answer = await chrome.runtime.sendMessage({ type: "safety", chain: coin.chain, address: coin.address, force });
    if (showing !== coin) return;
    if (answer && answer.ok) paint({ status: "ok", data: answer.data, site: coin.site === "lookup" ? null : coin.site });
    else paint({ status: "error", error: (answer && answer.error) || "Couldn't reach MemeTrack.", site: null });
    if (answer && answer.ok && answer.data.pending && answer.data.pending.length) setTimeout(() => showing === coin && show(coin, true), 5000);
  }

  card.addEventListener("click", (event) => {
    const el = event.target.closest("[data-act='retry']");
    if (el && showing) show(showing, true);
  });

  // The coin in the current tab, if it's a coin page.
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const here = tab && tab.url ? coinFromUrl(tab.url) : null;
  let host = "";
  try {
    host = tab && tab.url ? new URL(tab.url).hostname : "";
  } catch {
    host = "";
  }
  if (here) show(here);
  else empty("Open a coin on pump.fun, DexScreener, Birdeye or another supported site, or paste an address below.");

  /* ---------- lookup ---------- */
  const form = document.getElementById("lookup");
  const q = document.getElementById("q");
  const chain = document.getElementById("chain");
  const qerr = document.getElementById("qerr");
  q.addEventListener("input", () => form.classList.toggle("evm", /^(?:[a-z]+:)?0x/i.test(q.value.trim())));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    let value = q.value.trim();
    if (/^0x/i.test(value)) value = `${chain.value}:${value}`;
    const coin = parseLookup(value);
    if (!coin) {
      qerr.textContent = "That isn't a Solana, Base or BNB coin address, or a supported coin link.";
      return;
    }
    qerr.textContent = "";
    show(coin);
  });

  /* ---------- settings ---------- */
  const prefs = await chrome.storage.sync.get({ enabled: true, collapsed: false, side: "right", hiddenSites: [] });
  const $ = (id) => document.getElementById(id);
  $("enabled").checked = prefs.enabled;
  $("collapsed").checked = prefs.collapsed;
  $("side").value = prefs.side;
  const supported = Boolean(host) && chrome.runtime.getManifest().content_scripts[0].matches.some((m) => new RegExp(`^https://${m.slice(8, m.indexOf("/", 8)).replace(/\./g, "\\.").replace("*", "[^/]+")}$`).test(`https://${host}`));
  $("siteOn").checked = !prefs.hiddenSites.includes(host);
  $("siteOn").disabled = !supported;
  $("siteName").textContent = supported ? host.replace(/^www\./, "") : "this site";
  $("enabled").addEventListener("change", (e) => chrome.storage.sync.set({ enabled: e.target.checked }));
  $("collapsed").addEventListener("change", (e) => chrome.storage.sync.set({ collapsed: e.target.checked }));
  $("side").addEventListener("change", (e) => chrome.storage.sync.set({ side: e.target.value }));
  $("siteOn").addEventListener("change", async (e) => {
    const saved = await chrome.storage.sync.get({ hiddenSites: [] });
    const set = new Set(saved.hiddenSites);
    if (e.target.checked) set.delete(host);
    else set.add(host);
    chrome.storage.sync.set({ hiddenSites: [...set] });
  });
})();
