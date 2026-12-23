import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/** Subresource Integrity: every script / stylesheet / module preload in index.html gets an integrity="sha384-…" hash,
    so the browser refuses a file that was changed on the way or on the server (theme-boot.js too). */
function sri() {
  return {
    name: 'sri',
    apply: 'build',
    enforce: 'post',
    // after the files are written, so the hashes are of the exact bytes the server sends
    writeBundle(opts) {
      const dir = opts.dir;
      const file = join(dir, 'index.html');
      const hashOf = (buf) => 'sha384-' + createHash('sha384').update(buf).digest('base64');
      let src = readFileSync(file, 'utf8');
      src = src.replace(/<(script|link)\b([^>]*?)\s(src|href)="(\/[^"]+)"([^>]*)>/g, (m, tag, a, attr, url, b) => {
        if (/integrity=/.test(m) || (tag === 'link' && !/rel="(stylesheet|modulepreload)"/.test(m))) return m;
        const p = join(dir, url.split('?')[0]);
        if (!/\.(js|css)$/.test(p) || !existsSync(p)) return m;
        const cors = /crossorigin/.test(m) ? '' : ' crossorigin';
        return `<${tag}${a} ${attr}="${url}"${b.replace(/\s*\/?$/, '')} integrity="${hashOf(readFileSync(p))}"${cors}>`;
      });
      writeFileSync(file, src);
    }
  };
}

// Builds straight into the server's public folder (committed, so the Windows server needs no build step).
export default defineConfig({
  plugins: [react(), sri()],
  build: { outDir: '../server/public', emptyOutDir: true, chunkSizeWarningLimit: 900, sourcemap: false },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:5310', '/brand': 'http://127.0.0.1:5310', '/manifest.webmanifest': 'http://127.0.0.1:5310' } }
});
