// Draws the toolbar icons. Only needed when the mark changes: node scripts/icons.mjs <path to Chromium>
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.argv[2] });
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}</style><svg width="${size}" height="${size}" viewBox="0 0 24 24" style="display:block">
    <rect width="24" height="24" rx="6" fill="#7657db"/>
    <path d="M9 4.6v7.8l6.4-3.9z" fill="#fff" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M7.5 16l4.5 3.6 4.5-3.6" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`);
  await page.screenshot({ path: `public/icons/icon-${size}.png`, omitBackground: true });
}
await browser.close();
