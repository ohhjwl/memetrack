/**
 * Links to X and a coin's own pages, pure rules (tested). The links come from whoever listed the
 * coin, so only plain https addresses pass, and X and Telegram links must really go there.
 */

export type RawLinks = { websites?: { url?: string }[]; socials?: { type?: string; url?: string }[] };
export type CoinLinks = { site?: string; x?: string; telegram?: string };

function safeUrl(url: unknown, hosts?: string[]): string | undefined {
  try {
    const link = new URL(String(url ?? ""));
    if (link.protocol !== "https:" || link.username || link.password) return undefined;
    if (hosts && !hosts.includes(link.hostname.replace(/^www\./, ""))) return undefined;
    return link.href;
  } catch {
    return undefined;
  }
}

export function coinLinks(info: RawLinks | null | undefined): CoinLinks | undefined {
  const social = (type: string, hosts: string[]) => {
    const row = Array.isArray(info?.socials) ? info.socials.find((item) => item?.type === type) : undefined;
    return safeUrl(row?.url, hosts);
  };
  const site = Array.isArray(info?.websites) ? safeUrl(info.websites[0]?.url) : undefined;
  const x = social("twitter", ["x.com", "twitter.com"]);
  const telegram = social("telegram", ["t.me", "telegram.me"]);
  if (!site && !x && !telegram) return undefined;
  return { ...(site && { site }), ...(x && { x }), ...(telegram && { telegram }) };
}

/** Paths on x.com that aren't people. */
const NOT_NAMES = new Set(["i", "home", "search", "explore", "intent", "share", "hashtag", "settings", "messages", "notifications"]);

/** The account in an X link or a typed name, or null (a community, a search, a bad name). */
export function xHandle(text: string | undefined): string | null {
  const name = (text ?? "").trim().replace(/^https?:\/\/(www\.|mobile\.)?(x|twitter)\.com\//i, "").replace(/^@/, "").split(/[/?#]/)[0];
  return /^\w{1,15}$/.test(name) && !NOT_NAMES.has(name.toLowerCase()) ? name : null;
}

const liveSearch = (query: string) => `https://x.com/search?q=${encodeURIComponent(query)}&f=live`;

export type XView = { id: string; label: string; note: string; url: string };

/** X's own pages, newest posts first, for the open coin and the callers someone follows. */
export function xViews(coin: { symbol: string; address: string; links?: CoinLinks } | null, callers: readonly string[]): XView[] {
  const out: XView[] = [];
  if (callers.length) out.push({ id: "callers", label: "Your callers", note: `Everything new from ${callers.length === 1 ? `@${callers[0]}` : `all ${callers.length} accounts`}`, url: liveSearch(callers.map((name) => `from:${name}`).join(" OR ")) });
  if (coin) {
    // A ticker can be anyone's coin and a contract can't, so the contract comes first.
    out.push({ id: "contract", label: "Posts with this contract", note: "Only this exact coin", url: liveSearch(coin.address) });
    if (/^[A-Za-z]\w{0,14}$/.test(coin.symbol)) out.push({ id: "ticker", label: `Posts about $${coin.symbol}`, note: "Can include other coins with this ticker", url: liveSearch(`$${coin.symbol}`) });
    if (coin.links?.x) {
      const name = xHandle(coin.links.x);
      out.push({ id: "account", label: name ? `@${name}` : "The coin's page on X", note: "Listed by the coin's team", url: coin.links.x });
    }
    if (callers.length) out.push({ id: "both", label: "Your callers on this coin", note: "Posts from them that name it", url: liveSearch(`(${callers.map((name) => `from:${name}`).join(" OR ")}) (${coin.address} OR $${coin.symbol})`) });
  }
  return out;
}
