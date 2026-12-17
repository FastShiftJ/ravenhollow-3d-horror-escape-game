import { defineConfig } from 'vite';

// Statischer Build für Cloudflare Pages: Ausgabe in dist/, relative Pfade,
// damit das Spiel auch in Unterordnern der Plattform läuft.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
  },
  server: { host: true },
});
