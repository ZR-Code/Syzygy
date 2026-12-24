// The proxy rewrites addresses, lets streams and static files through, and only records changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../src/store.mjs';
import { startProxy } from '../src/record.mjs';
import { tmp } from './fixtures/helpers.mjs';

test('rewrites, passthrough, what counts as an action', { timeout: 30_000 }, async (t) => {
  const dir = tmp(), file = path.join(dir, 'p.db');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE hits (n INTEGER PRIMARY KEY); CREATE TABLE sessions (id INTEGER PRIMARY KEY, seen_at TEXT); INSERT INTO sessions VALUES (1, NULL)');
  let seen, appPort;
  const app = http.createServer((req, res) => {
    seen = req.headers;
    if (req.url === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.write('data: hello\n\n');
    }
    if (req.url === '/go') { res.writeHead(302, { location: `http://127.0.0.1:${appPort}/there` }); return res.end(); }
    if (req.url === '/hit' || req.url === '/assets/a.png') db.exec('INSERT INTO hits DEFAULT VALUES');
    if (req.url === '/seen') db.exec(`UPDATE sessions SET seen_at = '${new Date().toISOString()}'`);
    res.end('ok');
  });
  app.on('upgrade', (req, socket) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (d) => socket.write(`echo ${d}`));
    socket.on('end', () => socket.end());
  });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  appPort = app.address().port;
  db.exec("UPDATE sessions SET seen_at = '2026-01-01T00:00:00Z'");
  const store = openStore(path.join(dir, '.syzygy'));
  const proxy = await startProxy({ store, app: `http://127.0.0.1:${appPort}`, db: `sqlite:${file}`, port: 0 });
  t.after(async () => { await proxy.close(); app.closeAllConnections(); app.close(); db.close(); });
  const base = `http://127.0.0.1:${proxy.port}`;

  const moved = await fetch(base + '/go', { redirect: 'manual', headers: { origin: base, referer: base + '/x' } });
  assert.equal(moved.headers.get('location'), base + '/there');
  assert.equal(seen.host, `127.0.0.1:${appPort}`);
  assert.equal(seen.origin, `http://127.0.0.1:${appPort}`);
  assert.equal(seen.referer, `http://127.0.0.1:${appPort}/x`);

  const stream = await fetch(base + '/events');
  const reader = stream.body.getReader();
  assert.match(Buffer.from((await reader.read()).value).toString(), /data: hello/);

  // while the stream stays open, other requests are still handled
  await (await fetch(base + '/assets/a.png')).text();
  await (await fetch(base + '/seen')).text();
  await (await fetch(base + '/hit')).text();
  await reader.cancel();

  const echoed = await new Promise((resolve) => {
    const socket = net.connect(proxy.port, '127.0.0.1', () =>
      socket.write('GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n'));
    let text = '';
    socket.on('data', (d) => {
      text += d;
      if (text.includes('101') && !text.includes('echo') && text.endsWith('\r\n\r\n')) socket.write('ping');
      if (text.includes('echo ping')) { socket.destroy(); resolve(text); }
    });
  });
  assert.match(echoed, /101 Switching/);

  assert.deepEqual(store.actions().map((a) => a.path), ['/hit'], 'only the GET that changed real data');
});
