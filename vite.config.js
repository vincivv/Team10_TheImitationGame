// The Imitation Game: Vite front end for the Ripple engine.
// The engine (engine/, packs/) and data (data/) are used as-is. The old cockpit stays in app/.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

// Runtime data the browser fetches. persona_text.json (31 MB) is only used offline, so it is skipped.
const DATA = ['personas.json', 'calibration.json', 'decision_config.json', 'playbooks', 'results', 'interviews', 'cards'];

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
      },
    },
  ],
  publicDir: false,
  worker: { format: 'es' },
  server: { port: 5174, host: '127.0.0.1' },
  build: { outDir: 'dist', rollupOptions: { input: 'index.html' } },
});
