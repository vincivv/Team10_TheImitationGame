import { enterDevPlugin } from "vite-plugin-enter-dev";
import { enterProdPlugin } from "vite-plugin-enter-dev";
// Serves the repository exactly as it is on disk.
//
// The cockpit in app/ is plain HTML plus native ES modules: it imports ../engine/
// and ../packs/ directly, fetches ../data/*.json, and starts app/worker.js as a
// module Worker. So nothing here bundles those sources: Vite's dev server serves
// app/, engine/, packs/ and data/ unbundled at their real paths, and the build
// only copies them verbatim next to the redirect page.
import { defineConfig } from 'vite';
import { cpSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
const ROOT = process.cwd();
const STATIC_DIRS = ['app', 'engine', 'packs', 'data'];
let OUT_DIR = resolve(ROOT, 'dist');
export default defineConfig({
  appType: 'mpa',
  server: {
    port: Number(process.env.PORT) || 5173,
    strictPort: false
  },
  preview: {
    port: Number(process.env.PORT) || 4173,
    strictPort: false
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(ROOT, 'index.html')
      }
    }
  },
  plugins: [{
    name: 'ripple-static-cockpit',
    apply: 'build',
    configResolved(config) {
      OUT_DIR = resolve(ROOT, config.build.outDir);
    },
    closeBundle() {
      for (const dir of STATIC_DIRS) {
        const from = resolve(ROOT, dir);
        if (existsSync(from)) cpSync(from, resolve(OUT_DIR, dir), {
          recursive: true
        });
      }
    }
  }, {
    // app/index.html links app/style.css with <link rel="stylesheet">, but Vite's
    // dev server hands a bare .css URL back as a JS module. Asking for ?direct
    // makes it return the stylesheet itself, as the browser expects.
    name: 'ripple-direct-css-links',
    apply: 'serve',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html.replace(/<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi, (tag) =>
          tag.replace(/\bhref=(["'])((?:(?!https?:|\/\/)[^"'])+)\1/i, (m, q, href) =>
            `href=${q}${href}${href.includes('?') ? '&' : '?'}direct${q}`));
      }
    }
  }, ...enterProdPlugin(), ...enterDevPlugin()]
});
