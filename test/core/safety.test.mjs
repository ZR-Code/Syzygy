import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startEnv } from '../../src/controller.mjs';
import { checkStart } from '../../src/safety.mjs';

// A project set up for docker compose: its database host is "db".
function composeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'syz-env-'));
  writeFileSync(path.join(dir, '.env'), 'DATABASE_URL=postgres://u:p@db:5432/app\nPGHOST=db\nAPP_DB=postgres://u:p@db/app\n');
  return dir;
}
const check = (cwd, options) => checkStart({ env: startEnv({ PATH: process.env.PATH }, options), cwd, command: ['node', 'app.js'] });

test('without --postgres a .env pointing at another host is still refused', async () => {
  const cwd = composeProject();
  try {
    const { refusals } = await check(cwd, {});
    assert.match(refusals.join('\n'), /DATABASE_URL/);
    assert.match(refusals.join('\n'), /APP_DB/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('with --postgres the variables we override are judged as local, and only those', async () => {
  const cwd = composeProject();
  try {
    const named = await check(cwd, { postgres: true, pgEnv: 'APP_DB' });
    assert.deepEqual(named.refusals, []);
    const unnamed = await check(cwd, { postgres: true });
    assert.equal(unnamed.refusals.length, 1, unnamed.refusals.join('\n'));
    assert.match(unnamed.refusals[0], /APP_DB/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
