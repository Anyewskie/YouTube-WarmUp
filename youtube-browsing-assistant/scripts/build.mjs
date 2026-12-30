// Builds the extension into dist/.
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const shared = { configFile: false, root, logLevel: 'warn' };

await build({
  ...shared,
  base: './',
  plugins: [tailwindcss()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'chrome120', modulePreload: false, rollupOptions: { input: 'popup.html' } },
});

// Chrome loads these two as classic scripts, so each must be one self-contained file.
await Promise.all(['background', 'content'].map((name) => build({
  ...shared,
  publicDir: false,
  build: {
    outDir: 'dist', emptyOutDir: false, target: 'chrome120',
    lib: { entry: `src/${name}/index.ts`, name: `yba_${name}`, formats: ['iife'], fileName: () => `${name}.js` },
  },
})));
console.log('Built dist/. Load that folder in chrome://extensions.');
