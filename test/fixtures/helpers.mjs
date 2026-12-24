import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openStore } from '../../src/store.mjs';
import { openDb, normalizeDbUrl } from '../../src/db/index.mjs';
import { startProxy } from '../../src/record.mjs';
import { checkAction } from '../../src/replay.mjs';
import { parseApp } from '../../src/util.mjs';

const SHOP = fileURLToPath(new URL('./shop.mjs', import.meta.url));
export const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'syz-test-'));

export async function startShop(kind, where) {
  const child = spawn(process.execPath, ['--no-warnings', SHOP, kind, where], { stdio: ['ignore', 'pipe', 'inherit'] });
  const info = await new Promise((resolve, reject) => {
    child.stdout.once('data', (d) => resolve(JSON.parse(d)));
    child.once('exit', () => reject(new Error('the shop did not start')));
  });
  return { ...info, url: `http://127.0.0.1:${info.port}`, close: () => child.kill() };
}

export const hasPostgres = () => spawnSync('initdb', ['--version']).status === 0;

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

export async function startPostgres() {
  const dir = tmp(), data = path.join(dir, 'data'), port = await freePort();
  execFileSync('initdb', ['-D', data, '-U', 'postgres', '--auth=trust', '-E', 'UTF8'], { stdio: 'ignore' });
  execFileSync('pg_ctl', ['-D', data, '-l', path.join(dir, 'log'), '-w', '-o', `-p ${port} -h 127.0.0.1 -k ${dir} -F`, 'start'], { stdio: 'ignore' });
  return {
    url: `postgres://postgres@127.0.0.1:${port}/postgres`,
    stop() {
      execFileSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function form(base, route, fields, headers = {}) {
  const res = await fetch(base + route, { method: 'POST', headers, body: new URLSearchParams(fields) });
  await res.text();
  return res.status;
}

// Records whatever `use(proxyUrl)` sends, then checks every recorded action.
export async function recordAndCheck({ appUrl, dbUrl, use, tries = 8 }) {
  const store = openStore(path.join(tmp(), '.syzygy'));
  const url = normalizeDbUrl(dbUrl);
  const proxy = await startProxy({ store, app: appUrl, db: url, port: 0 });
  try { await use(`http://127.0.0.1:${proxy.port}`); }
  finally { await proxy.close(); }
  const db = await openDb(url);
  const results = {};
  try {
    for (const action of store.actions())
      results[action.path] = await checkAction({ store, db, target: parseApp(appUrl), action, tries });
  } finally {
    db.close();
  }
  return { store, results };
}
