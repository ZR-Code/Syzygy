// The recording proxy. Requests that are not static files are handled strictly one at a time.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { buildRequest, send, header } from './http.mjs';
import { diff, noiseFrom, summarize } from './effect.mjs';
import { settle } from './settle.mjs';
import { openDb } from './db/index.mjs';
import { packResponse } from './store.mjs';
import { parseApp, checkEnv, looksProduction, sleep } from './util.mjs';

const STATIC = /\.(js|mjs|css|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|eot|map|mp4|webm)$|^\/(_next\/static|static|assets)\//i;
const DROP = /^(connection|keep-alive|proxy-connection|expect|transfer-encoding|content-length|accept-encoding|upgrade|te|if-none-match|if-modified-since)$/i;
const MAX_BODY = 50e6;

export async function startProxy({ store, app, db: dbUrl, port = 4400, log = () => {} }) {
  checkEnv();
  const target = parseApp(app);
  store.init();
  const db = await openDb(dbUrl);
  const first = await db.snapshot();
  await sleep(700);
  const noise = noiseFrom(diff(first, await db.snapshot()));

  let queue = Promise.resolve();
  let production = false;
  let actionNo = store.nextNumber('actions', 'a');
  let getNo = store.nextNumber('gets', 'g');
  let seq = Date.now();
  const keep = new Set(store.actions().map((a) => a.before.copy).filter(Boolean));

  const ownAddress = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):(\d+)/i;
  const toApp = (value, proxyPort) => value.replace(ownAddress, (m, h, p) => (Number(p) === proxyPort ? target.origin : m));

  function forwardHeaders(req, proxyPort) {
    const out = [];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const k = req.rawHeaders[i];
      let v = req.rawHeaders[i + 1];
      if (DROP.test(k)) continue;
      if (/^host$/i.test(k)) v = target.authority;
      if (/^(origin|referer)$/i.test(k)) v = toApp(v, proxyPort);
      out.push([k, v]);
    }
    out.push(['Accept-Encoding', 'identity']);
    return out;
  }

  function backHeaders(pairs, proxyHost) {
    const out = [];
    for (const [k, v] of pairs) {
      if (/^(connection|keep-alive|transfer-encoding|content-length)$/i.test(k)) continue;
      let value = v;
      if (/^location$/i.test(k)) {
        const m = v.match(ownAddress);
        if (m && Number(m[2]) === target.port) value = `http://${proxyHost}` + v.slice(m[0].length);
      }
      out.push(k, value);
    }
    return out;
  }

  // Static files, event streams and OPTIONS: straight through, not recorded.
  function passThrough(req, res, headers, body) {
    const flat = headers.filter(([k]) => !/^accept-encoding$/i.test(k)).flat();
    if (body.length) flat.push('Content-Length', String(body.length));
    const upstream = http.request({ host: target.host, port: target.port, method: req.method, path: req.url, headers: flat }, (up) => {
      const pairs = [];
      for (let i = 0; i < up.rawHeaders.length; i += 2) pairs.push([up.rawHeaders[i], up.rawHeaders[i + 1]]);
      res.writeHead(up.statusCode, backHeaders(pairs, req.headers.host));
      res.flushHeaders();
      up.pipe(res);
    });
    upstream.on('error', (e) => { if (!res.headersSent) res.writeHead(502); res.end(`syzygy: ${e.message}`); });
    res.on('close', () => upstream.destroy());
    upstream.end(body);
  }

  function stream(res, socket, soFar) {
    res.socket.write(soFar);
    socket.pipe(res.socket);
    res.socket.on('close', () => socket.destroy());
    socket.on('error', () => res.socket.destroy());
  }

  async function recorded(req, res, headers, body) {
    const raw = buildRequest(req.method, req.url, headers, body);
    const before = await db.checkpoint(store.root);
    const started = Date.now();
    const reply = await send(target, raw, { timeout: 60000, onStream: (socket, soFar) => stream(res, socket, soFar) });
    if (reply.stream) return drop(before);
    if (!reply.status) {
      res.writeHead(502);
      res.end(`syzygy: no reply from the app (${reply.error})`);
      return drop(before);
    }
    if (looksProduction(reply)) {
      production = true;
      log('refusing to go on: the app says it runs in production');
      res.writeHead(502);
      res.end('syzygy: refusing, the app says it runs in production');
      return drop(before);
    }
    const ms = Date.now() - started;
    const { snap: after, stillChanging } = await settle(db, noise, Date.now());
    const effect = diff(before, after, noise);
    const tables = Object.values(effect);
    const changed = tables.length && !(req.method === 'GET' && tables.every((e) => !e.ins && !e.del && !e.upd));
    const n = ++seq;
    const response = packResponse(reply);
    if (changed) {
      const id = `a${actionNo++}`;
      keep.add(before.copy);
      store.write(`actions/${id}.json`, {
        id, seq: n, method: req.method, path: req.url, request: raw.toString('base64'), response, ms, stillChanging,
        before: store.saveSnapshot(before), after: store.saveSnapshot({ ...after, copy: undefined }), effect,
      });
      log(`${id} ${req.method} ${req.url.split('?')[0]} ${reply.status}  ${summarize(effect)}`);
    } else {
      drop(before);
      if (!['GET', 'HEAD'].includes(req.method)) {
        const list = store.read('noop.json', []);
        list.push({ method: req.method, path: req.url, status: reply.status });
        store.write('noop.json', list.slice(-100));
      }
    }
    // Kept so a later replay can fetch a fresh form token from the same page.
    if (req.method === 'GET' && reply.status === 200 && reply.body.length < 1e6) {
      const id = `g${getNo++}`;
      store.write(`gets/${id}.json`, { id, n, request: raw.toString('base64'), response });
      if (getNo > 200) fs.rmSync(store.file('gets', `g${getNo - 201}.json`), { force: true });
    }
    res.writeHead(reply.status, [...backHeaders(reply.headers, req.headers.host), 'Content-Length',
      String(req.method === 'HEAD' ? header(reply.headers, 'content-length') ?? 0 : reply.body.length)]);
    res.end(reply.body);
  }

  function drop(snap) {
    if (snap.copy && !keep.has(snap.copy)) fs.rmSync(store.file('copies', snap.copy), { force: true });
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    let size = 0;
    req.on('data', (d) => {
      size += d.length;
      if (size > MAX_BODY) req.destroy();
      else chunks.push(d);
    });
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      if (production) { res.writeHead(502); return res.end('syzygy: refusing, the app runs in production'); }
      if (!req.url.startsWith('/')) { res.writeHead(400); return res.end('syzygy: not a general proxy'); }
      const headers = forwardHeaders(req, server.address().port);
      const isStatic = ['GET', 'HEAD'].includes(req.method) && STATIC.test(req.url.split('?')[0]);
      if (isStatic || req.method === 'OPTIONS' || /text\/event-stream/i.test(req.headers.accept ?? ''))
        return passThrough(req, res, headers, body);
      queue = queue.then(() => recorded(req, res, headers, body)).catch((e) => {
        log(`error on ${req.method} ${req.url.split('?')[0]}: ${e.message}`);
        if (!res.headersSent) res.writeHead(502);
        res.end(`syzygy: ${e.message}`);
      });
    });
  });

  // Websockets are piped through unrecorded.
  const tunnels = new Set();
  server.on('upgrade', (req, socket, head) => {
    const up = net.connect(target.port, target.host, () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        let v = req.rawHeaders[i + 1];
        if (/^host$/i.test(k)) v = target.authority;
        if (/^origin$/i.test(k)) v = toApp(v, server.address().port);
        lines.push(`${k}: ${v}`);
      }
      up.write(lines.join('\r\n') + '\r\n\r\n');
      up.write(head);
      socket.pipe(up).pipe(socket);
    });
    up.on('error', () => socket.destroy());
    socket.on('error', () => up.destroy());
    // either side ending closes the pair
    for (const [one, other] of [[socket, up], [up, socket]]) {
      tunnels.add(one);
      one.on('end', () => other.end());
      one.on('close', () => { tunnels.delete(one); other.destroy(); });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

  return {
    port: server.address().port,
    async close() {
      for (const socket of tunnels) socket.destroy();
      server.closeAllConnections();
      server.close();
      await queue;
      db.close();
    },
  };
}
