// Draws the extension icons with Chromium. Only needed when the mark changes: node --env-file=.env.test scripts/icons.mjs
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  // Small icons drop the padding so the mark stays readable in the toolbar.
  const [box, radius] = size <= 32 ? [24, 5] : [28, 6];
  const pad = (box - 24) / 2;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}</style>
    <svg width="${size}" height="${size}" viewBox="0 0 ${box} ${box}" style="display:block">
      <rect width="${box}" height="${box}" rx="${radius}" fill="#6d55d9"/>
      <path transform="translate(${pad + 0.6} ${pad}) translate(12 12) scale(.72) translate(-12 -12)" d="M10.029 4.285A2 2 0 0 0 7 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432zM3 4v16"
        fill="none" stroke="#fff" stroke-width="${size <= 32 ? 3.2 : 2.8}" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`);
  await page.screenshot({ path: `public/icons/icon-${size}.png`, omitBackground: true });
}
await browser.close();
