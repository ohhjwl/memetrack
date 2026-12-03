/**
 * Narratives: group coins by theme (dogs, AI, politics…) and score how hot each theme is
 * right now. Pure (no fetch, no React), so the server scan, the desk panel and the tests
 * share it. Only type imports, so `node --experimental-strip-types --test` can load it.
 */
import type { Token, WindowKey } from "./market.ts";

export type NarrativeDef = {
  id: string;
  label: string;
  emoji: string;
  /** Whole words in a coin's name or ticker. CamelCase and punctuation are split first. */
  words: string[];
  /** A word that starts with one of these also counts (dogwifhat, pepecoin). */
  prefixes?: string[];
  /** Words that start with a prefix but are not the theme (catalyst, category). */
  except?: string[];
  /** DexScreener search terms the server scans for this theme. */
  search: string[];
};

export const NARRATIVES: NarrativeDef[] = [
  {
    id: "dogs",
    label: "Dogs",
    emoji: "🐕",
    words: ["dog", "dogs", "doge", "doggo", "doggy", "puppy", "pup", "pups", "shiba", "shib", "inu", "bonk", "corgi", "husky", "pitbull", "poodle", "woof", "floki", "kabosu", "neiro", "chihuahua", "dachshund", "samoyed", "myro", "wiener"],
    prefixes: ["dog", "shib"],
    except: ["dogma", "dogmatic"],
    search: ["dog", "inu"],
  },
  {
    id: "cats",
    label: "Cats",
    emoji: "🐈",
    words: ["cat", "cats", "kitty", "kitten", "kittens", "kitties", "meow", "popcat", "mew", "nyan", "purr", "neko", "michi", "mog"],
    prefixes: ["cat", "kitt", "meow"],
    except: ["catalyst", "catch", "category", "catalog", "catastrophe", "cathedral", "catholic", "cattle", "catering"],
    search: ["cat"],
  },
  {
    id: "frogs",
    label: "Frogs & Pepe",
    emoji: "🐸",
    words: ["pepe", "frog", "frogs", "toad", "kek", "ribbit", "apu", "brett", "landwolf", "froggy"],
    prefixes: ["pepe", "frog"],
    search: ["pepe", "frog"],
  },
  {
    id: "ai",
    label: "AI & agents",
    emoji: "🤖",
    words: ["ai", "agi", "agent", "agents", "gpt", "chatgpt", "llm", "neural", "robot", "robots", "android", "cyborg", "aixbt", "eliza", "sentient", "deepseek", "grok", "openai", "gpu", "swarm", "autonomous", "terminal", "virtuals"],
    search: ["ai agent", "ai"],
  },
  {
    id: "politics",
    label: "Politics",
    emoji: "🏛️",
    words: ["trump", "maga", "biden", "kamala", "harris", "melania", "barron", "vance", "obama", "election", "president", "potus", "congress", "senate", "rfk", "kennedy", "putin", "milei", "zelensky", "democrat", "republican", "vote", "ballot"],
    prefixes: ["trump"],
    search: ["trump", "maga"],
  },
  {
    id: "elon",
    label: "Elon & X",
    emoji: "🚀",
    words: ["elon", "musk", "tesla", "spacex", "xai", "doge", "grok", "cybertruck", "neuralink", "starship"],
    prefixes: ["elon"],
    search: ["elon", "musk"],
  },
  {
    id: "zoo",
    label: "Other animals",
    emoji: "🐒",
    words: ["ape", "apes", "monkey", "chimp", "gorilla", "penguin", "pengu", "pudgy", "hippo", "moodeng", "pnut", "squirrel", "rabbit", "bunny", "hamster", "otter", "duck", "goose", "panda", "koala", "sloth", "tiger", "lion", "wolf", "fox", "owl", "goat", "cow", "pig", "horse", "capybara", "seal", "shark", "whale", "fish", "turtle", "snail", "chill guy"],
    search: ["monkey", "penguin", "hippo"],
  },
  {
    id: "brainrot",
    label: "Brainrot",
    emoji: "🧠",
    words: ["chad", "gigachad", "wojak", "based", "sigma", "rizz", "skibidi", "gyatt", "npc", "troll", "doomer", "cope", "bruh", "goblin", "fartcoin", "fart", "aura", "mewing", "ohio", "lmao", "lol", "retard", "retardio", "gm", "wagmi", "ngmi"],
    search: ["chad", "wojak", "sigma"],
  },
  {
    id: "anime",
    label: "Anime",
    emoji: "🎌",
    words: ["anime", "waifu", "senpai", "kawaii", "otaku", "manga", "chibi", "chan", "kun", "sama", "ani", "baka", "uwu"],
    prefixes: ["waifu"],
    search: ["anime", "waifu"],
  },
  {
    id: "gaming",
    label: "Gaming",
    emoji: "🎮",
    words: ["game", "games", "gaming", "gamer", "arcade", "pixel", "minecraft", "roblox", "rpg", "esports", "pvp", "mmo", "quest", "fortnite", "pokemon", "nintendo"],
    search: ["game", "pixel"],
  },
  {
    id: "food",
    label: "Food",
    emoji: "🍕",
    words: ["pizza", "burger", "taco", "sushi", "banana", "cheese", "bread", "coffee", "donut", "cookie", "cake", "beer", "ramen", "noodle", "chicken", "bacon", "fries", "milk", "egg", "eggs", "rice", "toast", "candy", "popcorn", "nugget", "potato", "pickle", "sandwich"],
    search: ["pizza", "banana"],
  },
  {
    id: "space",
    label: "Space",
    emoji: "🪐",
    words: ["moon", "mars", "rocket", "space", "galaxy", "planet", "alien", "aliens", "ufo", "astro", "astronaut", "cosmic", "cosmos", "orbit", "nasa", "saturn", "jupiter", "venus", "comet", "meteor"],
    search: ["moon", "alien"],
  },
];

const BY_ID = new Map(NARRATIVES.map((item) => [item.id, item]));

export function narrativeById(id: string): NarrativeDef | undefined {
  return BY_ID.get(id);
}

/** "DogWifHat", "PEPE_2.0", "$TRUMP" → ["dog","wif","hat"], ["pepe","2","0"], ["trump"]. */
export function words(text: string): string[] {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function matchWords(list: string[], def: NarrativeDef): boolean {
  const joined = ` ${list.join(" ")} `;
  for (const word of def.words) {
    if (word.includes(" ")) {
      if (joined.includes(` ${word} `)) return true;
    } else if (list.includes(word)) return true;
  }
  if (def.prefixes) {
    for (const item of list) {
      if (def.except?.includes(item)) continue;
      if (def.prefixes.some((prefix) => item.startsWith(prefix))) return true;
    }
  }
  return false;
}

/**
 * Which themes a coin belongs to (it can be in several: "Trump Dog" is Politics and Dogs).
 * Name and ticker decide first. Only a coin whose name says nothing falls back to the
 * first part of its description, so a dog coin that mentions "AI" once stays a dog coin.
 */
export function classify(token: Pick<Token, "name" | "symbol"> & { description?: string }): string[] {
  const own = words(`${token.name} ${token.symbol}`);
  // Tickers written in one block of capitals: "GOATAI", "TRUMPDOG".
  const symbol = token.symbol.replace(/^\$/, "");
  const hits = NARRATIVES.filter((def) => matchWords(own, def)).map((def) => def.id);
  if (/^[A-Z0-9]{4,}AI$/.test(symbol) && !hits.includes("ai")) hits.push("ai");
  if (hits.length > 0 || !token.description) return hits;
  const about = words(token.description.slice(0, 160));
  return NARRATIVES.filter((def) => matchWords(about, def)).map((def) => def.id);
}

/* ---------------------------------- heat ---------------------------------- */

export type HeatWindow = "h1" | "h24";

export type NarrativeCoin = Pick<
  Token,
  "id" | "chain" | "address" | "pair" | "symbol" | "name" | "image" | "price" | "change" | "volume" | "liquidity" | "marketCap" | "url" | "dex" | "created" | "buys24" | "sells24" | "buys5" | "sells5"
> & { themes: string[] };

export type NarrativeStat = {
  id: string;
  label: string;
  emoji: string;
  coins: number;
  /** Coins under 24 hours old. */
  fresh: number;
  volume: number;
  marketCap: number;
  /** Share of all scanned 24h volume, 0..1. */
  share: number;
  /** Volume-weighted average move, in percent. */
  move: Record<"h1" | "h6" | "h24", number>;
  /** Share of coins up over the window, 0..1. */
  breadth: Record<HeatWindow, number>;
  /** Buys over buys + sells (5 min for 1h, 24 h for 24h), 0..1. */
  flow: Record<HeatWindow, number>;
  /** 0..100. 50 is flat. */
  heat: number;
  mood: Mood;
  /** The last hour is moving faster than its 6h pace. */
  accelerating: boolean;
  /** Biggest coins by 24h volume. */
  top: NarrativeCoin[];
};

export type Mood = "hot" | "warming" | "steady" | "cooling" | "cold";

/** One coin can't swing a theme on its own: moves are capped before weighting. */
const MOVE_FLOOR = -95;
const MOVE_CAP = 400;
/** How big a move counts as "a lot" when squashing to -1..1. */
const MOVE_SCALE: Record<HeatWindow, number> = { h1: 12, h24: 60 };
/** Themes with fewer coins than this have their heat pulled toward 50. */
const FULL_COINS = 5;
/** Scanned coins need this much to count, so dead pools don't skew a theme. */
export const MIN_VOLUME = 10_000;
export const MIN_LIQUIDITY = 5_000;

function capMove(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MOVE_CAP, Math.max(MOVE_FLOOR, value));
}

function weightedMove(coins: NarrativeCoin[], key: WindowKey) {
  let total = 0;
  let weight = 0;
  for (const coin of coins) {
    // sqrt so one giant coin doesn't drown out the rest of the theme.
    const w = Math.sqrt(Math.max(coin.volume, 1));
    total += capMove(coin.change[key]) * w;
    weight += w;
  }
  return weight > 0 ? total / weight : 0;
}

function ratio(up: number, down: number) {
  return up + down > 0 ? up / (up + down) : 0.5;
}

export function moodOf(heat: number): Mood {
  if (heat >= 70) return "hot";
  if (heat >= 57) return "warming";
  if (heat <= 30) return "cold";
  if (heat <= 43) return "cooling";
  return "steady";
}

/**
 * Heat, 0..100 (50 = flat): mostly the theme's weighted move over the window, then how
 * many of its coins are up, then whether buys outnumber sells. The swing away from 50 is
 * scaled by confidence, so a theme of one coin, or one with little volume, sits near the middle.
 */
export function heatOf(stat: Pick<NarrativeStat, "coins" | "volume" | "move" | "breadth" | "flow">, window: HeatWindow): number {
  const move = Math.tanh(stat.move[window] / MOVE_SCALE[window]);
  const breadth = (stat.breadth[window] - 0.5) * 2;
  const flow = (stat.flow[window] - 0.5) * 2;
  const raw = 0.55 * move + 0.25 * breadth + 0.2 * flow;
  const confidence = Math.min(1, stat.coins / FULL_COINS) * Math.min(1, Math.log10(stat.volume + 1) / 6);
  return Math.round(Math.min(100, Math.max(0, 50 + 50 * raw * confidence)));
}

/** Coins worth counting: priced, traded and with some liquidity. One row per coin. */
export function cleanCoins(coins: NarrativeCoin[]): NarrativeCoin[] {
  const seen = new Map<string, NarrativeCoin>();
  for (const coin of coins) {
    if (!coin || !(coin.price > 0) || coin.themes.length === 0) continue;
    if (coin.volume < MIN_VOLUME || coin.liquidity < MIN_LIQUIDITY) continue;
    const prev = seen.get(coin.id);
    // Later rows are fresher (the desk's own prices come last).
    seen.set(coin.id, prev ? { ...coin, image: coin.image || prev.image, themes: [...new Set([...prev.themes, ...coin.themes])] } : coin);
  }
  return [...seen.values()];
}

export function narrativeStats(input: NarrativeCoin[], window: HeatWindow, now = Date.now()): NarrativeStat[] {
  const coins = cleanCoins(input);
  const allVolume = coins.reduce((sum, coin) => sum + coin.volume, 0);
  const out: NarrativeStat[] = [];
  for (const def of NARRATIVES) {
    const members = coins.filter((coin) => coin.themes.includes(def.id));
    if (members.length === 0) continue;
    const volume = members.reduce((sum, coin) => sum + coin.volume, 0);
    const base = {
      coins: members.length,
      volume,
      move: { h1: weightedMove(members, "h1"), h6: weightedMove(members, "h6"), h24: weightedMove(members, "h24") },
      breadth: {
        h1: members.filter((coin) => coin.change.h1 > 0).length / members.length,
        h24: members.filter((coin) => coin.change.h24 > 0).length / members.length,
      },
      flow: {
        h1: ratio(sum(members, "buys5"), sum(members, "sells5")),
        h24: ratio(sum(members, "buys24"), sum(members, "sells24")),
      },
    };
    const heat = heatOf(base, window);
    out.push({
      id: def.id,
      label: def.label,
      emoji: def.emoji,
      ...base,
      fresh: members.filter((coin) => coin.created && now - coin.created < 24 * 3600_000).length,
      marketCap: members.reduce((sum, coin) => sum + coin.marketCap, 0),
      share: allVolume > 0 ? volume / allVolume : 0,
      heat,
      mood: moodOf(heat),
      accelerating: base.move.h1 > 0 && base.move.h1 > base.move.h6 / 6 + 0.5,
      top: [...members].sort((a, b) => b.volume - a.volume).slice(0, 12),
    });
  }
  // Hottest first; ties go to the bigger theme.
  return out.sort((a, b) => b.heat - a.heat || b.volume - a.volume);
}

function sum(coins: NarrativeCoin[], key: "buys5" | "sells5" | "buys24" | "sells24") {
  return coins.reduce((total, coin) => total + (coin[key] || 0), 0);
}

/** Trim a desk/scan token down to what the panel needs, with its themes attached. */
export function toNarrativeCoin(token: Token): NarrativeCoin | null {
  const themes = classify(token);
  if (themes.length === 0) return null;
  return {
    id: token.id,
    chain: token.chain,
    address: token.address,
    pair: token.pair,
    symbol: token.symbol,
    name: token.name,
    image: token.image,
    price: token.price,
    change: token.change,
    volume: token.volume,
    liquidity: token.liquidity,
    marketCap: token.marketCap,
    url: token.url,
    dex: token.dex,
    created: token.created,
    buys24: token.buys24,
    sells24: token.sells24,
    buys5: token.buys5,
    sells5: token.sells5,
    themes,
  };
}

/* -------------------------------- history -------------------------------- */

/** Heat per theme at one moment, kept on the device to draw each theme's sparkline. */
export type HeatSnapshot = { at: number; heat: Record<string, number> };

export const HISTORY_STEP_MS = 10 * 60_000;
export const HISTORY_KEEP_MS = 6 * 3600_000;

/**
 * Add a snapshot and drop points older than HISTORY_KEEP_MS. The newest point is "live":
 * it is replaced by the next snapshot until it sits at least HISTORY_STEP_MS after the
 * point before it, so the series has one point per ~10 minutes plus a current one.
 */
export function pushHistory(history: HeatSnapshot[], snap: HeatSnapshot): HeatSnapshot[] {
  const kept = history.filter(
    (item) => item && typeof item.at === "number" && item.heat && typeof item.heat === "object" && item.at < snap.at && snap.at - item.at < HISTORY_KEEP_MS,
  );
  const n = kept.length;
  if (n >= 2 && kept[n - 1].at - kept[n - 2].at < HISTORY_STEP_MS) kept.pop();
  return [...kept, snap];
}

/** One theme's heat over time, oldest first (missing points skipped). */
export function heatSeries(history: HeatSnapshot[], id: string): number[] {
  return history.map((item) => item.heat[id]).filter((value): value is number => typeof value === "number");
}

/** Change in heat against the newest point at least `minAgeMs` old, or null if there is none yet. */
export function heatDelta(history: HeatSnapshot[], id: string, current: number, now: number, minAgeMs = 30 * 60_000): number | null {
  const old = [...history].reverse().find((item) => now - item.at >= minAgeMs && typeof item.heat[id] === "number");
  return old ? current - old.heat[id] : null;
}
