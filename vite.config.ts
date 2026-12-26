import { defineConfig, type Plugin } from 'vite'; import react from '@vitejs/plugin-react';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'; import path from 'node:path';

/** Saves raw takes in .syzygy/takes on this computer. Only this page can reach it. */
const takes = (): Plugin => ({ name: 'takes', configureServer(server) {
  const dir = path.join(import.meta.dirname, '.syzygy/takes');
  server.middlewares.use('/__takes', (q, r) => {
    const end = (code: number, body: unknown) => { r.statusCode = code; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(body)) };
    if (q.headers['sec-fetch-site'] !== 'same-origin') return end(403, {});
    mkdirSync(dir, { recursive: true }); const files = () => readdirSync(dir).filter(f => f.endsWith('.json')).sort();
    const id = decodeURIComponent((q.url ?? '').slice(1).split('?')[0]), file = path.join(dir, id + '.json');
    if (q.method === 'GET' && id) return /^[\w-]{1,60}$/.test(id) && existsSync(file) ? end(200, JSON.parse(readFileSync(file, 'utf8'))) : end(404, {});
    if (q.method === 'GET') return end(200, { count: files().length, last: files().at(-1)?.slice(0, -5) });
    if (q.method === 'DELETE') { for (const f of files()) rmSync(path.join(dir, f)); return end(200, { count: 0 }) }
    if (q.method !== 'POST') return end(405, {});
    let b = ''; q.on('data', d => { b += d; if (b.length > 5e6) q.destroy() }).on('end', () => { try { const t = JSON.parse(b); if (!/^[\w-]{1,60}$/.test(t.id)) return end(400, {}); writeFileSync(path.join(dir, t.id + '.json'), JSON.stringify(t)); end(200, { count: files().length }) } catch { end(400, {}) } });
  });
} });
/** The demo is a folder of files. The page itself forbids every connection, so what is made on it can't leave the browser. */
const sealed = (): Plugin => ({ name: 'sealed', transformIndexHtml: { order: 'post', handler: html => ({ html: html.replace(/<title>.*?<\/title>/, '<title>Syzygy: act out an animation, get the code</title>'), tags: [
  { tag: 'meta', injectTo: 'head-prepend', attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'; form-action 'none'; base-uri 'none'" } },
  { tag: 'meta', injectTo: 'head', attrs: { name: 'description', content: 'Drag something the way it should move and copy clean React, CSS or GSAP code. Nothing you make leaves your browser.' } }, { tag: 'meta', injectTo: 'head', attrs: { name: 'referrer', content: 'no-referrer' } }] }) } });
export default defineConfig(({ mode }) => ({ plugins: mode === 'demo' ? [react(), sealed()] : [react(), takes()], base: mode === 'demo' ? './' : '/', build: { modulePreload: false, assetsInlineLimit: 0 }, preview: { host: '127.0.0.1', port: 5190, strictPort: true }, server: { host: '127.0.0.1', port: 5180, strictPort: true, watch: { ignored: ['**/tmp-export-*/**', '**/.syzygy/**', '**/test/**'] } }, clearScreen: false }));
