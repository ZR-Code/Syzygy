// The whole tool through its command line, including a form token that has to be fetched again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startShop, tmp, form } from './fixtures/helpers.mjs';

const BIN = fileURLToPath(new URL('../bin/syzygy.mjs', import.meta.url));
const run = promisify(execFile);

test('record, list, check, show, recheck, reset, stop', { timeout: 100_000 }, async (t) => {
  const dir = tmp(), file = path.join(dir, 'shop.db');
  const shop = await startShop('sqlite', file);
  const syz = async (...args) => (await run(process.execPath, [BIN, ...args], { cwd: dir })).stdout;
  t.after(async () => { await syz('stop').catch(() => {}); shop.close(); });

  const started = await syz('record', '--app', shop.url, '--db', `sqlite:${file}`, '--port', '0', '--detach');
  const proxy = /http:\/\/127\.0\.0\.1:\d+/.exec(started)[0];
  assert.equal(await form(proxy, '/redeem', { code: 'ONCE', password: 'hunter2hunter2' }, { cookie: 'me=topsecretcookie' }), 200);
  const page = await (await fetch(proxy + '/memory-form')).text();
  assert.equal(await form(proxy, '/memory-submit', { stamp: /value="([^"]+)"/.exec(page)[1] }), 200);
  assert.equal(await form(proxy, '/nothing', {}), 200);
  // a second page view makes the recorded stamp stale, so the replay has to fetch a new one
  await (await fetch(proxy + '/memory-form')).text();
  await syz('stop');

  const list = await syz('list');
  assert.match(list, /a1 {2}POST \/redeem {2}200 .*\+1 redemptions/);
  assert.match(list, /changed nothing/);
  assert.equal((fs.statSync(path.join(dir, '.syzygy')).mode & 0o777), 0o700);
  assert.equal(fs.readFileSync(path.join(dir, '.syzygy', '.gitignore'), 'utf8'), '*\n');

  const state = () => {
    const db = new DatabaseSync(file, { readOnly: true });
    const out = db.prepare('SELECT (SELECT count(*) FROM redemptions) AS r, (SELECT uses_left FROM coupons WHERE code = ?) AS u').get('ONCE');
    db.close();
    return { ...out };
  };
  const before = state();
  const checked = JSON.parse(await syz('check', '--tries', '6', '--json'));
  const byPath = Object.fromEntries(checked.map((r) => [r.path, r]));
  assert.equal(byPath['/redeem'].verdict, 'CONFIRMED', JSON.stringify(byPath['/redeem']));
  assert.ok(byPath['/redeem'].wrong >= 1);
  assert.notEqual(byPath['/memory-submit'].verdict, "couldn't test", byPath['/memory-submit'].reason);
  assert.match(byPath['/memory-submit'].notes.join(), /fresh token/);
  assert.deepEqual(state(), before, 'check leaves the data as it found it');

  const finding = byPath['/redeem'].finding;
  const quick = await syz('check', 'a1', '--quick', '--reset-cmd', 'true');
  assert.match(quick, /CONFIRMED[\s\S]*new redemptions row/);
  assert.equal(JSON.parse(await syz('list', '--json')).actions[0].id, 'a1');
  const shown = await syz('show', 'a1');
  const again = await syz('recheck', finding, '--tries', '4');
  assert.match(again, /CONFIRMED/);
  for (const text of [list, shown, again, JSON.stringify(checked)]) {
    assert.doesNotMatch(text, /hunter2|topsecretcookie/);
    assert.doesNotMatch(text, /"receipt":"[0-9a-f]{24}"[^}]*"token"/);
  }
  const script = /node (\S+\.mjs)/.exec(shown)[1];
  const redone = (await run(process.execPath, [script], { cwd: tmp() })).stdout;
  assert.doesNotMatch(redone, /heartbeat/);
  assert.match(redone, /this time it changed: .*\+2 redemptions/);
  assert.doesNotMatch(redone, /hunter2|topsecretcookie/);

  await syz('reset', 'a1');
  assert.deepEqual(state(), { r: 0, u: 1 });
});

test('refuses other machines and production', async () => {
  const cwd = tmp();
  const fail = async (args, env = {}) => {
    try { await run(process.execPath, [BIN, ...args], { cwd, env: { ...process.env, ...env } }); }
    catch (e) { return e.stderr; }
    return '';
  };
  assert.match(await fail(['record', '--app', 'http://example.com', '--db', 'sqlite:x.db']), /not this machine/);
  assert.match(await fail(['record', '--app', 'http://localhost:1', '--db', 'postgres://u:p@db.example.com/x']), /not this machine/);
  assert.match(await fail(['record', '--app', 'http://localhost:1', '--db', 'sqlite:x.db'], { NODE_ENV: 'production' }), /production/);
});
