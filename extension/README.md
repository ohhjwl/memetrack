# MemeTrack Safety (Chrome extension)

Shows the MemeTrack safety read on any coin page: the 0–100 safety score and its four parts,
live rug warnings (dev selling, liquidity drained, bundle dumping, dev-funded wallets), top
holders, the dev wallet (holdings, sells, past coins), bundles and snipers, and contract checks
(mint / freeze, LP lock, honeypot and tax on Base / BNB). One button opens the coin on MemeTrack.

Works on pump.fun, DexScreener, Birdeye, GMGN, Axiom, Photon, Solscan, Jupiter, BaseScan and
BscScan. Solana, Base and BNB Chain coins.

Data comes from the public MemeTrack API, `GET https://www.memetrack.lol/api/v1/safety/{chain}/{address}`
(token or pair address). No sign-in, no wallet access, no keys, no tracking. The only site it
talks to is memetrack.lol.

## Install (unpacked, for testing)

1. Unzip `memetrack-safety-extension.zip` (or use this `extension/` folder as is).
2. Open `chrome://extensions` in Chrome (also Brave, Edge, Arc).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the folder that has `manifest.json` in it.
5. Pin MemeTrack Safety from the puzzle-piece menu, then open any coin on pump.fun or DexScreener.

The panel sits in the bottom-right corner. The minus button shrinks it to a score pill, the X
hides it on that coin. The toolbar popup shows the same read, has a box to check any address or
coin link, and settings (on/off, per site, corner, start minimised).

## Publish to the Chrome Web Store

1. Sign in at https://chrome.google.com/webstore/devconsole (one-time $5 developer fee).
2. New item, upload `memetrack-safety-extension.zip`.
3. Store listing: use the images in `store-images/` (resize to 1280x800), category "Tools", and the privacy answers:
   no user data collected; the only permission is `storage` (settings) plus `activeTab` (the
   popup reads the current tab's address to find the coin); host access to www.memetrack.lol
   only, to read the safety API.
4. Submit for review.

## Develop

- `src/sites.js` reads the coin from a page URL. It mirrors `coinFromUrl` in
  `src/lib/safety-api-core.ts`; `npm test` checks the two agree. Add new sites in both and in
  `manifest.json` `content_scripts.matches`.
- `src/render.js` draws the card (shared by the page panel and the popup).
- `src/content.js` mounts the panel in a closed shadow root, follows in-app navigation, refreshes
  every 30 s (5 s while parts are still pending).
- `src/background.js` calls the API (15 s cache per coin). To point it at a local server, run in
  the service worker console: `chrome.storage.sync.set({ apiBase: "http://localhost:8080" })` and
  add that origin to `host_permissions`.
- `npm run ext:zip` rebuilds `extension/memetrack-safety-extension.zip`. Bump `version` in
  `manifest.json` before each store upload.
