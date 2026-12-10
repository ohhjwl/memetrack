// Renders public/og.jpg (1200x630 link preview) from og.html.
// Run: node scripts/og-image/render.cjs (set CHROME=/path/to/chromium if Playwright has no browser)
const path = require("node:path");
const { chromium } = require("playwright");
(async () => {
  const dir = __dirname;
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto("file://" + path.join(dir, "og.html"));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(dir, "../../public/og.jpg"), type: "jpeg", quality: 90 });
  await browser.close();
})();
