/**
 * Short tutorials shown in the Guides sheet (header "?" button, `?` key, Settings
 * > Trading > Getting started). Each is a few plain steps and one "Try it" button
 * that opens the part of the desk it talks about. Free for everyone; the Learn
 * course (header "Learn", first 30 minutes free, then a plan) is separate.
 */

export type GuideAction =
  | "tour"
  | "coin"
  | "portfolio"
  | "launches"
  | "traders"
  | "contest"
  | "copy"
  | "wallets"
  | "chain"
  | "learn"
  | "create"
  | "settings-trading"
  | "settings-wallets"
  | "settings-alerts";

export type Guide = {
  id: string;
  title: string;
  blurb: string;
  minutes: number;
  /** "start" guides are listed first for new traders. */
  level: "start" | "next";
  steps: string[];
  tip?: string;
  action: { label: string; kind: GuideAction };
};

export const GUIDES: Guide[] = [
  {
    id: "first-trade",
    title: "Your first paper trade",
    blurb: "Six steps from $10,000 of practice money to your first sell.",
    minutes: 2,
    level: "start",
    steps: [
      "Paper starts at $10,000. It uses live prices but no real money.",
      "Open a coin, choose Paper in the ticket, and buy $100.",
      "Set a stop loss so a bad move can't run away from you.",
      "Watch it in Portfolio, then sell half or all to lock in the P&L.",
    ],
    tip: "Reset the paper account any time in Portfolio. It also resets your leaderboard record.",
    action: { label: "Start the guide", kind: "tour" },
  },
  {
    id: "read-a-coin",
    title: "Reading a coin",
    blurb: "Market cap, liquidity, volume and age in plain words.",
    minutes: 2,
    level: "start",
    steps: [
      "Market cap (MC) is price x supply: what the whole coin is worth right now.",
      "Liquidity is the money in the trading pool. Under about $20k, even small sells move the price a lot.",
      "Volume is how much traded. High volume next to low liquidity means wild swings.",
      "Age matters: coins under an hour old are the riskiest. The Launches tab shows them.",
      "Switch the chart's right axis between MC and Price with the MC/Price button.",
    ],
    action: { label: "Open a coin", kind: "coin" },
  },
  {
    id: "safety",
    title: "The safety score",
    blurb: "What the 0 to 100 badge checks, and what it can't.",
    minutes: 2,
    level: "start",
    steps: [
      "Rug check (35%): RugCheck's report, like mint or freeze authority still on.",
      "Holder spread (25%): whether a few wallets hold most of the supply.",
      "Dev wallet (20%) and Launch (20%): bundled launches, sniper-heavy starts, and whether the dev's past coins died.",
      "It's a guide, not a guarantee. Risky and Bad coins can still be bought, so size small.",
    ],
    tip: "Open the coin and scroll the right side for the full safety card.",
    action: { label: "Check a coin", kind: "coin" },
  },
  {
    id: "paper-vs-wallet",
    title: "Paper or wallet",
    blurb: "Practice money versus real swaps you sign yourself.",
    minutes: 1,
    level: "start",
    steps: [
      "Paper: practice money, live prices, ranked on the Traders board.",
      "Wallet: real SOL swaps through Jupiter. Your wallet signs every one, and MemeTrack never holds your keys or funds.",
      "Connect Phantom, Solflare or Backpack, or paste a public address to just watch it.",
      "Each ticket has a Wallet / Paper switch. Check which one is lit before you press Buy.",
    ],
    action: { label: "Set up wallets", kind: "settings-wallets" },
  },
  {
    id: "exits",
    title: "Take profit and stop loss",
    blurb: "Plan the exit before the coin moves.",
    minutes: 2,
    level: "next",
    steps: [
      "In the ticket, switch to Sell, then Take profit or Stop loss.",
      "Type the trigger as market cap (default) or price.",
      "Paper orders fill on our server, even with MemeTrack closed (sign in needed).",
      "Wallet take profits are Jupiter on-chain orders. Wallet stop losses are watched by an open desk, which asks you to approve the sell.",
    ],
    tip: "Portfolio has one-tap take profit and stop loss chips on every position.",
    action: { label: "Open Portfolio", kind: "portfolio" },
  },
  {
    id: "recurring",
    title: "Recurring buys",
    blurb: "Buy a coin a little at a time, on a schedule.",
    minutes: 1,
    level: "next",
    steps: [
      "Open a coin, press Buy, then Recurring. Pick the amount, how often, and when to start.",
      "Paper buys fill by themselves on our server, even with MemeTrack closed (sign in needed).",
      "Wallet buys ask you first: you get an alert and an Approve card, and your wallet signs each one.",
      "Portfolio lists every plan with your average price. Pause or delete one there any time.",
    ],
    tip: "Set Stop after so a plan ends by itself. Buying on a schedule doesn't save a coin that is going to zero.",
    action: { label: "Open a coin", kind: "coin" },
  },
  {
    id: "slippage",
    title: "Slippage and priority fees",
    blurb: "Why real swaps fail, and the two settings that fix most of it.",
    minutes: 2,
    level: "next",
    steps: [
      "Slippage is how far the price may move before your swap lands. Auto picks 1 to 15% from the coin's liquidity and size.",
      "Too low and fast coins fail with a slippage error. Too high and you can get a worse fill.",
      "Priority fee is a small SOL tip that gets your swap in sooner when the network is busy. Auto is fine most days.",
      "If a swap fails, the status card offers a one-tap retry with more slippage or a faster fee.",
    ],
    action: { label: "Trading settings", kind: "settings-trading" },
  },
  {
    id: "launches",
    title: "Launches and the sniper",
    blurb: "New pools as they open, and rules that buy them for you.",
    minutes: 2,
    level: "next",
    steps: [
      "The Launches tab lists new Solana pools under 24 hours old, refreshed every few seconds.",
      "Filter by safety score, liquidity, age and venue. Pause holds the list still.",
      "The sniper buys launches that pass your rules, with a daily cap you set. Wallet buys still ask you to approve.",
      "Start on paper. New launches are where most rugs happen.",
    ],
    action: { label: "Open Launches", kind: "launches" },
  },
  {
    id: "copy",
    title: "Copy trading",
    blurb: "Follow a wallet or a top trader automatically.",
    minutes: 2,
    level: "next",
    steps: [
      "Copy any Solana wallet from the Wallet tracker, or a MemeTrack trader from their profile.",
      "Set the size, a daily cap, min liquidity and optional stop loss / take profit.",
      "Paper copies fill on our server. Wallet copies send you a prompt to approve within 3 minutes.",
    ],
    action: { label: "Open Copy", kind: "copy" },
  },
  {
    id: "alerts",
    title: "Alerts on your phone",
    blurb: "Price targets, starred coins and wallet buys, by push or Telegram.",
    minutes: 1,
    level: "next",
    steps: [
      "Star a coin to watch it. Arm a price or MC target from the ticket's gear menu.",
      "Turn on phone alerts or link Telegram in Settings > Alerts.",
      "On iPhone, add MemeTrack to your home screen first. Push alerts need it.",
    ],
    action: { label: "Alert settings", kind: "settings-alerts" },
  },
  {
    id: "board",
    title: "Leaderboard and weekly contest",
    blurb: "How paper traders are ranked, and the weekly prizes.",
    minutes: 1,
    level: "next",
    steps: [
      "Every paper fill is re-priced on our server, so the board can't be faked from the browser.",
      "All = total P&L since you started. 7D = closed P&L in the last 7 days.",
      "Each week (Monday to Sunday UTC) starts a fresh $10,000 contest book. The top 3 win free plan days.",
      "Want to stay private? Hide yourself in Settings > Privacy & data.",
    ],
    action: { label: "See the contest", kind: "contest" },
  },
  {
    id: "tracker",
    title: "Wallet tracker",
    blurb: "See what any wallet holds and trades.",
    minutes: 1,
    level: "next",
    steps: [
      "Paste any Solana address to see its SOL, priced holdings and recent swaps.",
      "Follow up to 25 wallets and get a note when one buys.",
      "From there, Copy trade sets up a copy rule in one tap.",
    ],
    action: { label: "Open Wallet tracker", kind: "wallets" },
  },
  {
    id: "create-coin",
    title: "Make your own coin",
    blurb: "A pretend coin people trade on paper, or a real one on pump.fun.",
    minutes: 1,
    level: "next",
    steps: [
      "Open Create, give it a name, a ticker and a picture.",
      "Paper is free and pretend: anyone on MemeTrack can trade it with paper dollars, and every trade moves its price.",
      "Real launches it on pump.fun from your own wallet. You see the exact SOL cost before you approve, and it can't be undone.",
      "Find everyone's coins under Created in the coin list.",
    ],
    tip: "Created coins don't count on the leaderboard or in contests.",
    action: { label: "Open Create", kind: "create" },
  },
  {
    id: "learn-course",
    title: "The Learn course",
    blurb: "Eight short modules on sizing, exits and reading a launch, with quizzes.",
    minutes: 1,
    level: "next",
    steps: [
      "Learn is a course in eight modules: read, take the three-question quiz, then drill it on paper.",
      "Your first 30 minutes are free. Plans on the Plans page keep it open.",
      "Starter opens modules 1 to 3, Desk all eight with flashcards and drills, Unlimited adds retakes and the review log.",
      "Progress and quiz scores are saved on your account.",
    ],
    tip: "Paper drills switch the ticket to Paper, so a drill never spends real money.",
    action: { label: "Open Learn", kind: "learn" },
  },
];

export const GUIDE_ACTIONS: GuideAction[] = [
  "tour",
  "coin",
  "portfolio",
  "launches",
  "traders",
  "contest",
  "copy",
  "wallets",
  "chain",
  "learn",
  "create",
  "settings-trading",
  "settings-wallets",
  "settings-alerts",
];

export function findGuide(id: string): Guide | undefined {
  return GUIDES.find((guide) => guide.id === id);
}
