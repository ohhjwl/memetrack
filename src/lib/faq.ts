import { SWAP_FEE_BPS, SWAP_FEE_LABEL } from "@/lib/swap-fee";

/**
 * Help page questions (/help). Plain text answers so the same strings feed the
 * page and its FAQPage structured data. Keep them true to the product (CLAUDE.md).
 */

import type { FaqSection } from "@/lib/faq-core";
export type { Faq, FaqSection } from "@/lib/faq-core";

const fee = SWAP_FEE_BPS > 0;

export const FAQ: FaqSection[] = [
  {
    id: "start",
    title: "Getting started",
    items: [
      {
        id: "what",
        q: "What is MemeTrack?",
        a: [
          "A desk for memecoins on Solana, Base and BNB Chain: trending coins, live charts, a safety check on every coin, paper trading, alerts, and swaps from your own wallet.",
        ],
      },
      {
        id: "free",
        q: "Is it free?",
        a: [
          "Yes. Paper trading, charts, the rug check, the trader board, alerts and the wallet tracker are free.",
          fee
            ? `Swaps from your own wallet carry a ${SWAP_FEE_LABEL} MemeTrack fee, taken in the same transaction. Optional paid plans are on the Pricing page.`
            : "Optional paid plans are on the Pricing page.",
        ],
      },
      {
        id: "paper",
        q: "How does paper trading work?",
        a: [
          "You get a $10,000 practice balance. Buys and sells use live prices, but no real money moves.",
          "When you're signed in, each paper trade is also re-priced by our server for the trader board, so results can't be edited in the browser. You can reset your paper account in Settings.",
        ],
      },
      {
        id: "account",
        q: "Do I need an account?",
        a: [
          "Yes, a free account (email and password) opens the desk. It saves your wallets, starred coins and desk layout across devices, and turns on the trader board, server-side orders, contests and phone alerts. Shared trader profiles and the status page are public.",
        ],
      },
      {
        id: "forgot-password",
        q: "I forgot my password. What do I do?",
        a: [
          "On the login page press Forgot password? and follow the steps there. You'll get a link that works once and signs you out on every device. If you use an authenticator app, you still need its code or a backup code to log in.",
        ],
      },
    ],
  },
  {
    id: "wallets",
    title: "Wallets and swaps",
    items: [
      {
        id: "custody",
        q: "Does MemeTrack hold my money or keys?",
        a: [
          "No. MemeTrack is non-custodial. Every swap is built for your wallet and you approve it there. We never ask for a seed phrase or private key, and saved wallets are public addresses only. If you paste a private key, MemeTrack refuses it.",
        ],
      },
      {
        id: "which",
        q: "Which wallets work?",
        a: ["Phantom, Solflare and Backpack on Solana. On Base and BNB Chain, a browser wallet such as MetaMask."],
      },
      {
        id: "cost",
        q: "What does a swap cost?",
        a: [
          fee
            ? `A ${SWAP_FEE_LABEL} MemeTrack fee (in SOL on Solana, in ETH or BNB on Base and BNB Chain), plus the network fee and any priority fee you choose.`
            : "The network fee and any priority fee you choose.",
          "Solana swaps route through Jupiter. Base and BNB swaps route through KyberSwap. The ticket shows the quote, price impact and the least you'll get before you approve.",
        ],
      },
      {
        id: "failed",
        q: "Why did my swap fail?",
        a: [
          "The usual reasons: the price moved more than your slippage, the wallet doesn't have enough SOL left for fees, or the network was busy and the transaction expired.",
          "The swap card explains what happened and lets you retry with more slippage or a faster priority fee. You can change the defaults in Settings > Trading.",
        ],
      },
    ],
  },
  {
    id: "safety",
    title: "Safety checks",
    items: [
      {
        id: "rug",
        q: "Does the safety score mean a coin is safe?",
        a: [
          "No. It's information, not a guarantee, and it never blocks a trade. It combines the rug check, how spread out the holders are, the developer wallet, and how the coin launched (bundles and snipers).",
          "On the coin page, the live rug watch also flags a developer selling, insiders dumping or liquidity being pulled while you watch. Memecoins are very risky: only trade what you can lose.",
        ],
      },
    ],
  },
  {
    id: "orders",
    title: "Orders and alerts",
    items: [
      {
        id: "orders",
        q: "How do limit and stop orders work?",
        a: [
          "Paper orders are kept on our server and fill at the live price once the trigger is crossed. They need you to be signed in.",
          "Wallet limit buys and take profits are Jupiter on-chain orders: your funds wait in Jupiter's order account until the order fills or you cancel it (minimum $5).",
          "Wallet stop losses are watched by MemeTrack, and when one is hit it asks your wallet to approve the sell. No one can sell from your wallet without your approval.",
        ],
      },
      {
        id: "recurring",
        q: "How do recurring buys work?",
        a: [
          "Pick a coin, an amount and how often, from every 4 hours to every month. Paper buys fill by themselves at the live price. They need you to be signed in.",
          "Wallet buys never happen by themselves. When one is due you get an alert and an Approve card, open until the next buy or for a day, and your wallet signs a normal swap. If three in a row are missed the plan pauses.",
          "While MemeTrack is closed a buy can come up to 15 minutes after its time. Missed buys are not made up later.",
        ],
      },
      {
        id: "alerts",
        q: "How do alerts reach my phone?",
        a: [
          "Turn them on in Settings > Alerts. You can get push notifications in the browser or the installed app, and messages from the MemeTrack Telegram bot. You choose which ones: starred coins, price targets, new launches, wallets you follow, order fills and rug warnings.",
        ],
      },
    ],
  },
  {
    id: "billing",
    title: "Account and billing",
    items: [
      {
        id: "plans",
        q: "How do paid plans work?",
        a: [
          "Pay by card (Stripe, monthly or for 3, 6 or 12 months) or with a one-off SOL or USDC payment for a period. Your plan runs until the paid time ends. The trading tools stay free on every plan.",
        ],
      },
      {
        id: "data",
        q: "How do I get a copy of my data or delete my account?",
        a: ["The Privacy Policy explains what we keep and how to get a copy of your data or have your account deleted."],
      },
      {
        id: "advice",
        q: "Is anything on MemeTrack financial advice?",
        a: ["No. Nothing on MemeTrack is financial advice. Prices and checks come from third-party data and can be wrong or late. Read the Risk disclosure before trading."],
      },
    ],
  },
];

export { searchFaq, faqJsonLd } from "@/lib/faq-core";
