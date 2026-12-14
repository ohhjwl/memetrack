/**
 * Which coin a page is about, read from its URL. Same rules as coinFromUrl in
 * src/lib/safety-api-core.ts (the app's tests check the two agree).
 * Addresses can be a token or a pair; the MemeTrack API resolves pairs.
 */
(function () {
  const SOL = "[1-9A-HJ-NP-Za-km-z]{32,44}";
  const EVM = "0x[0-9a-fA-F]{40}";
  const CHAIN_ALIASES = { solana: "solana", sol: "solana", base: "base", bsc: "bsc", bnb: "bsc", "bnb-chain": "bsc" };

  function coinFromUrl(href) {
    let url;
    try {
      url = new URL(href);
    } catch {
      return null;
    }
    const host = url.hostname.replace(/^www\./, "");
    const path = url.pathname;
    const match = (re) => (path.match(re) || [])[1] || null;
    const sol = (site, re) => {
      const address = match(re);
      return address ? { chain: "solana", address, site } : null;
    };

    if (host === "pump.fun" || host.endsWith(".pump.fun")) return sol("pump.fun", new RegExp(`^/(?:coin/)?(${SOL})(?:/|$)`));
    if (host === "dexscreener.com") {
      const m = path.match(new RegExp(`^/([a-z-]+)/(${SOL}|${EVM})(?:/|$)`));
      const chain = m ? CHAIN_ALIASES[m[1]] : undefined;
      return m && chain ? { chain, address: m[2], site: "DexScreener" } : null;
    }
    if (host === "birdeye.so") {
      const m = path.match(new RegExp(`^/(?:([a-z-]+)/)?token/(${SOL}|${EVM})(?:/|$)`));
      if (!m) return null;
      const chain = CHAIN_ALIASES[(url.searchParams.get("chain") || m[1] || "solana").toLowerCase()];
      return chain ? { chain, address: m[2], site: "Birdeye" } : null;
    }
    if (host === "gmgn.ai") {
      const m = path.match(new RegExp(`^/([a-z]+)/token/(?:[A-Za-z0-9]+_)?(${SOL}|${EVM})(?:/|$)`));
      const chain = m ? CHAIN_ALIASES[m[1]] : undefined;
      return m && chain ? { chain, address: m[2], site: "GMGN" } : null;
    }
    if (host === "axiom.trade") return sol("Axiom", new RegExp(`^/meme/(${SOL})(?:/|$)`));
    if (host === "photon-sol.tinyastro.io") return sol("Photon", new RegExp(`^/[a-z]{2}/lp/(${SOL})(?:/|$)`));
    if (host === "solscan.io") return sol("Solscan", new RegExp(`^/token/(${SOL})(?:/|$)`));
    if (host === "jup.ag") {
      const m = path.match(new RegExp(`^/(?:tokens|swap)/(?:SOL-)?(${SOL})(?:/|$)`));
      return m && !m[1].startsWith("So1111") ? { chain: "solana", address: m[1], site: "Jupiter" } : null;
    }
    if (host === "basescan.org") {
      const address = match(new RegExp(`^/token/(${EVM})(?:/|$)`));
      return address ? { chain: "base", address, site: "BaseScan" } : null;
    }
    if (host === "bscscan.com") {
      const address = match(new RegExp(`^/token/(${EVM})(?:/|$)`));
      return address ? { chain: "bsc", address, site: "BscScan" } : null;
    }
    return null;
  }

  /** A pasted address, `chain:address`, or a link to a coin page. */
  function parseLookup(text) {
    const raw = String(text || "").trim();
    if (!raw) return null;
    if (/^https?:\/\//i.test(raw)) return coinFromUrl(raw);
    const at = raw.indexOf(":");
    const chainPart = at > 0 ? raw.slice(0, at).toLowerCase() : null;
    const address = at > 0 ? raw.slice(at + 1).trim() : raw;
    if (new RegExp(`^${EVM}$`).test(address)) {
      const chain = chainPart ? CHAIN_ALIASES[chainPart] : "base";
      return chain && chain !== "solana" ? { chain, address, site: "lookup" } : null;
    }
    if (new RegExp(`^${SOL}$`).test(address) && (!chainPart || CHAIN_ALIASES[chainPart] === "solana")) return { chain: "solana", address, site: "lookup" };
    return null;
  }

  globalThis.MemeTrackSites = { coinFromUrl, parseLookup };
})();
