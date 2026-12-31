// Makes the app icons, maskable icons, notification badge and iOS launch screens.
// Run: node scripts/make-app-icons.mjs "$PWD"
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync, mkdirSync } from "node:fs";
const root = process.argv[2];
const mark = () => `<path d="M15 47V20l17 17 17-20" fill="none" stroke="#211718" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M38.5 15.5H50.5V27.5" fill="none" stroke="#211718" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="49" cy="47" r="3.6" fill="#211718"/>`;
const png = (svg, w, fonts) => new Resvg(svg, { fitTo: { mode: "width", value: w }, font: fonts ? { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: "Archivo" } : { loadSystemFonts: false } }).render().asPng();
// Plain icons, straight from the favicon.
const tile = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="9" fill="#f5c8c9"/>${mark()}</svg>`;
for (const s of [192, 512]) writeFileSync(`${root}/public/icon-${s}.png`, png(tile, s));
writeFileSync(`${root}/public/icon-180.png`, png(tile.replace(' rx="9"', ""), 180));
// Maskable: full-bleed background, mark inside the 80% safe zone (scaled to 62%).
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#f5c8c9"/><g transform="translate(32 32) scale(0.62) translate(-32 -32)">${mark()}</g></svg>`;
for (const s of [192, 512]) writeFileSync(`${root}/public/icon-maskable-${s}.png`, png(maskable, s));
// Monochrome badge for Android notifications (white on transparent).
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g transform="translate(32 32) scale(1.15) translate(-32 -32)"><path d="M15 47V20l17 17 17-20" fill="none" stroke="#fff" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M38.5 15.5H50.5V27.5" fill="none" stroke="#fff" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="49" cy="47" r="3.6" fill="#fff"/></g></svg>`;
writeFileSync(`${root}/public/badge-96.png`, png(badge, 96));
// iOS launch screens (portrait, CSS px x dpr).
const fonts = [`${root}/src/assets/fonts/archivo-latin-600-normal.woff`];
const sizes = [[320,568,2],[375,667,2],[414,736,3],[375,812,3],[414,896,2],[414,896,3],[390,844,3],[428,926,3],[393,852,3],[430,932,3],[402,874,3],[440,956,3],[744,1133,2],[768,1024,2],[810,1080,2],[820,1180,2],[834,1194,2],[1024,1366,2]];
mkdirSync(`${root}/public/splash`, { recursive: true });
const links = [];
for (const [w, h, d] of sizes) {
  const W = w * d, H = h * d; const m = Math.min(w, h) * 0.24;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#161415"/><g transform="translate(${(w - m) / 2} ${h / 2 - m * 0.75}) scale(${m / 64})"><rect width="64" height="64" rx="9" fill="#f5c8c9"/>${mark()}</g></svg>`;
  const name = `splash/launch-${W}x${H}.png`;
  writeFileSync(`${root}/public/${name}`, png(svg, W, fonts));
  links.push({ href: `/${name}`, media: `screen and (device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${d}) and (orientation: portrait)` });
}
writeFileSync(`${root}/src/lib/pwa-splash.ts`, `// Generated: iOS launch screens in public/splash (portrait).\nexport const APPLE_SPLASH: { href: string; media: string }[] = ${JSON.stringify(links, null, 2)};\n`);
console.log("ok", links.length);
