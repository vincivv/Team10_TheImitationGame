// The Imitation Game: Vite front end (web/, served at /) on top of the engine in engine/ and packs/.
// The engine (engine/, packs/) and data (data/) are used as-is. The old cockpit stays in app/
// and is still served at /app/ (plain HTML + native ES modules, unbundled).
// Enter's dev/prod plugins keep the Converge Enter preview working.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { enterDevPlugin, enterProdPlugin } from 'vite-plugin-enter-dev';
import fs from 'node:fs';
import path from 'node:path';

// Runtime data the browser fetches. persona_text.json (31 MB) is only used offline, so it is skipped.
const DATA = ['personas.json', 'calibration.json', 'decision_config.json', 'playbooks', 'results', 'interviews', 'cards'];
// The old cockpit loads these unbundled, so the build copies them verbatim.
const STATIC_DIRS = ['app', 'engine', 'packs'];

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'copy-engine-data',
      apply: 'build',
      closeBundle() {
        for (const f of DATA) {
          const src = path.resolve('data', f);
          if (fs.existsSync(src)) fs.cpSync(src, path.resolve('dist/data', f), { recursive: true });
        }
        for (const d of STATIC_DIRS) {
          const src = path.resolve(d);
          if (fs.existsSync(src)) fs.cpSync(src, path.resolve('dist', d), { recursive: true });
        }
      },
    },
    {
      // app/index.html links app/style.css with <link rel="stylesheet">, but Vite's dev server
      // hands a bare .css URL back as a JS module. ?direct makes it return the stylesheet itself.
      name: 'direct-css-links',
      apply: 'serve',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          return html.replace(/<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi, (tag) =>
            tag.replace(/\bhref=(["'])((?:(?!https?:|\/\/)[^"'])+)\1/i, (m, q, href) =>
              `href=${q}${href}${href.includes('?') ? '&' : '?'}direct${q}`));
        },
      },
    },
    ...enterProdPlugin(),
    ...enterDevPlugin({ react: false }),
  ],
  publicDir: false,
  worker: { format: 'es' },
  server: { port: Number(process.env.PORT) || 5174, strictPort: false },
  preview: { port: Number(process.env.PORT) || 4173, strictPort: false },
  build: { outDir: 'dist', emptyOutDir: true, rollupOptions: { input: 'index.html' } },
});
