// The Vite plugin. It is only there while you develop: a build never sees it.
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite';
import { askOf } from './ask.ts';
import { isCode } from './ast.ts';
import { plan } from './plan.ts';
import { inspect, type Project } from './project.ts';
import { Store } from './store.ts';
import { nearby, tag, type Follow } from './tag.ts';
import { read } from './ast.ts';

const HERE = import.meta.dirname, AT = '/__syzygy/';
/** Names that always mean this computer. */
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.localhost)$/i, LOOP = /^(::1|127\.\d+\.\d+\.\d+|::ffff:127\.\d+\.\d+\.\d+)$/;

export default function syzygy(): Plugin {
  let project: Project | null = null, config: ResolvedConfig, store: Store; const token = randomBytes(24).toString('hex');
  /** Only this computer, and only by a name that is really its own. Another website can point its name here, but can't choose what the browser says it asked for. */
  const near = (q: IncomingMessage) => { let host = ''; try { host = new URL(`http://${q.headers.host}`).hostname } catch { return false } const more = config.server.allowedHosts; return LOOP.test(q.socket.remoteAddress ?? '') && (LOCAL.test(host) || (Array.isArray(more) && more.includes(host))) };
  /** Only the page that this server made. */
  const ours = (q: IncomingMessage) => { const site = q.headers['sec-fetch-site'], given = Buffer.from(String(q.headers['x-syzygy'] ?? '')), want = Buffer.from(token); let from = ''; try { from = new URL(q.headers.origin ?? '').host } catch { return false } return from === q.headers.host && (site === undefined || site === 'same-origin') && String(q.headers['content-type']).startsWith('application/json') && given.length === want.length && timingSafeEqual(given, want) };
  /** A file of this project that an import leads to. */
  const within = (id: string | undefined) => { const at = id?.split('?')[0]; return at && path.isAbsolute(at) && !at.includes('/node_modules/') ? at : null };
  const body = (q: IncomingMessage) => new Promise<any>((done, fail) => { const all: Buffer[] = []; let n = 0; q.on('data', (d: Buffer) => { n += d.length; if (n > 1e6) { fail(new Error('too long')); q.destroy() } else all.push(d) }).on('end', () => { try { done(JSON.parse(Buffer.concat(all).toString('utf8') || '{}')) } catch (e) { fail(e) } }).on('error', fail) });

  const serve = (server: ViteDevServer) => async (q: IncomingMessage, r: ServerResponse, next: () => void) => {
    const url = (q.url ?? '').split('?')[0], i = url.indexOf(AT); if (i < 0 || (i > 0 && url.slice(0, i + 1) !== config.base)) return next(); const what = url.slice(i + AT.length);
    const end = (code: number, type: string, out: string | Buffer) => { r.statusCode = code; r.setHeader('content-type', type); r.setHeader('cache-control', 'no-store'); r.setHeader('cross-origin-resource-policy', 'same-origin'); r.setHeader('x-content-type-options', 'nosniff'); r.end(out) }, json = (code: number, out: unknown) => end(code, 'application/json', JSON.stringify(out));
    if (!near(q)) return json(403, { why: 'Syzygy only answers on this computer.' }); const site = q.headers['sec-fetch-site'];
    if (q.method === 'GET') { if (site !== undefined && site !== 'same-origin' && site !== 'none') return json(403, {}); if (what === 'client.js') return end(200, 'text/javascript', `const SYZYGY = ${JSON.stringify({ token, at: config.base.replace(/\/$/, '').replace(/^\.$/, '') + AT })};\n${readFileSync(path.join(HERE, 'client.js'), 'utf8')}`); if (what === 'font.woff2') return end(200, 'font/woff2', readFileSync(path.join(HERE, 'font.woff2'))); return json(404, {}) }
    if (q.method !== 'POST' || !ours(q)) return json(403, { why: 'Only the project’s own page may ask for this.' });
    try {
      const v = await body(q);
      if (what === 'plan') { const ask = askOf(v); if (!ask) return json(400, { why: 'This animation has something in it that can’t be saved yet.' }); const got = await plan(ask, { project: project!, outDir: path.resolve(config.root, config.build.outDir), resolve: async (from, by) => (await server.pluginContainer.resolveId(from, by))?.id.split('?')[0] ?? null }); if (!got.ok) return json(200, got); const { changes, ...shown } = got; return json(200, { ...shown, id: store.hold(changes) }) }
      if (what === 'save') return json(200, store.save(String(v.id)));
      if (what === 'undo') return json(200, store.undo());
      if (what === 'last') return json(200, { last: store.last });
      return json(404, {});
    } catch (e) { config.logger.error(`[syzygy] ${(e as Error).stack}`); return json(500, { why: 'Something went wrong in Syzygy, and nothing was changed. The terminal says more.' }) }
  };

  return {
    name: 'syzygy-motion', enforce: 'pre',
    apply: (_, { command, isPreview }) => command === 'serve' && !isPreview && !process.env.VITEST && process.env.SYZYGY !== 'off',
    configResolved(c) { config = c; const got = inspect(c.root); if (got.project) { project = got.project; store = new Store(project.root, path.resolve(c.root, c.build.outDir)) } else c.logger.warn(`[syzygy] ${got.why} It stays off, and your project runs as usual.`) },
    configureServer(server) { if (project) server.middlewares.use(serve(server) as never) },
    /** A style file that an undo took away has nothing left to load. The page stops using it with the file that named it. */
    hotUpdate({ type, file }) { if (project && type === 'delete' && store.gone.has(path.normalize(file))) return [] },
    async transform(code, id, o) {
      const file = id.split('?')[0]; if (!project || o?.ssr || id.startsWith('\0') || !isCode(file) || file.includes('/node_modules/') || !path.isAbsolute(file)) return;
      let disk: string; try { disk = readFileSync(file, 'utf8') } catch { return } if (disk !== code) return; // something changed it on the way, so places in it wouldn't be right
if (!code.includes('<')) return; const follow: Follow = async (from, by) => within((await this.resolve(from, by, { skipSelf: true }))?.id); let near; try { near = await nearby(read(code, file), file, project.isPackage, follow) } catch { return } // Vite shows a mistake in the code itself
      return tag(code, path.relative(project.root, file).split(path.sep).join('/'), project.isPackage, near) ?? undefined;
    },
    transformIndexHtml: { order: 'post', handler: () => (project ? [{ tag: 'script', attrs: { type: 'module', src: `${config.base.replace(/\/$/, '').replace(/^\.$/, '')}${AT}client.js` }, injectTo: 'head-prepend' as const }] : []) },
  };
}
