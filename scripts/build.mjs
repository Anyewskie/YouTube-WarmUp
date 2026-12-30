// Builds the extension into dist/. Usage: node scripts/build.mjs [--watch]
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const watch = process.argv.includes('--watch') ? {} : null;
const shared = { configFile: false, root, logLevel: 'warn' };

/** Popup and dashboard: normal pages that share React and styles in common chunks. */
await build({
  ...shared,
  base: './',
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist', emptyOutDir: !watch, watch, target: 'chrome125', modulePreload: false, rollupOptions: { input: ['popup.html', 'dashboard.html'] } },
});

/** Chrome loads these as classic scripts, so each one must be a single self-contained file. */
for (const [name, entry] of [['background', 'src/background/index.ts'], ['content', 'src/content/index.ts']]) {
  await build({
    ...shared,
    publicDir: false,
    build: {
      outDir: 'dist', emptyOutDir: false, watch, target: 'chrome125',
      lib: { entry, name: `clippilot_${name}`, formats: ['iife'], fileName: () => `${name}.js` },
    },
  });
}
if (!watch) console.log('Built dist/. Load that folder in chrome://extensions.');
