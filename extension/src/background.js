/**
 * Fetches safety reads from the MemeTrack public API for the on-page panel and the popup.
 * Answers are cached for a few seconds per coin so switching tabs or re-rendering costs nothing.
 */
const DEFAULTS = { apiBase: "https://www.memetrack.lol", enabled: true, collapsed: false, side: "right", hiddenSites: [] };
const FRESH_MS = 15_000;
const PENDING_MS = 4_000;
const cache = new Map();

async function settings() {
  const saved = await chrome.storage.sync.get(DEFAULTS);
  return { ...DEFAULTS, ...saved };
}

async function safety(chain, address, force) {
  const key = `${chain}:${address}`;
  const hit = cache.get(key);
  const ttl = hit && hit.data && hit.data.pending && hit.data.pending.length ? PENDING_MS : FRESH_MS;
  if (hit && !force && Date.now() - hit.at < ttl) return hit.answer;
  const { apiBase } = await settings();
  const base = String(apiBase || DEFAULTS.apiBase).replace(/\/+$/, "");
  let answer;
  try {
    const res = await fetch(`${base}/api/v1/safety/${encodeURIComponent(chain)}/${encodeURIComponent(address)}`, {
      headers: { accept: "application/json" },
    });
    const body = await res.json().catch(() => null);
    if (res.ok && body && body.data) answer = { ok: true, data: body.data };
    else if (res.status === 429) answer = { ok: false, status: 429, error: "MemeTrack is busy. Trying again shortly." };
    else if (res.status === 404) answer = { ok: false, status: 404, error: "MemeTrack has no data for this coin yet." };
    else answer = { ok: false, status: res.status, error: (body && body.error && body.error.message) || "Couldn't reach MemeTrack." };
  } catch {
    answer = { ok: false, status: 0, error: "Couldn't reach MemeTrack. Check your connection." };
  }
  // Keep the last good read if a refresh fails.
  if (!answer.ok && hit && hit.answer.ok) return { ...hit.answer, stale: true };
  cache.set(key, { at: Date.now(), answer, data: answer.ok ? answer.data : null });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return answer;
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || typeof msg !== "object") return false;
  if (msg.type === "safety") {
    safety(String(msg.chain), String(msg.address), Boolean(msg.force)).then(reply);
    return true;
  }
  if (msg.type === "settings") {
    settings().then(reply);
    return true;
  }
  return false;
});
