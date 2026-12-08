import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Builds straight into the server's public folder (committed, so the Windows server needs no build step).
export default defineConfig({
  plugins: [react()],
  build: { outDir: '../server/public', emptyOutDir: true, chunkSizeWarningLimit: 900, sourcemap: false },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:5310', '/brand': 'http://127.0.0.1:5310', '/manifest.webmanifest': 'http://127.0.0.1:5310' } }
});
