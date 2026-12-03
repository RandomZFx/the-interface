import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

/** `bun run preview:wall`: this client, over the house at BURROW_LIVE (tools/wall-preview.sh). */
const live = process.env.BURROW_LIVE ?? 'http://localhost:7780';

export default defineConfig({
  root: resolve(import.meta.dirname, 'client'),
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: live,
        changeOrigin: true,
        // The house refuses a write from another origin; this proxy is the one page allowed to speak as its own.
        configure: (proxy) => proxy.on('proxyReq', (out) => { if (out.getHeader('origin')) out.setHeader('origin', live); }),
      },
    },
  },
  build: {
    outDir: resolve(import.meta.dirname, 'client', 'dist'),
    emptyOutDir: true,
    // Everything the family needs must be servable from the LAN box itself.
    // No CDN, no remote font, no external asset — the app has to work with the
    // internet unplugged.
    assetsInlineLimit: 4096,
  },
});
