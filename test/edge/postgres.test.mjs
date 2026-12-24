import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startPostgres, clockLine } from '../../src/postgres.mjs';

const DAY = 86_400_000;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
let available = true;
try { docker('version'); } catch { available = false; }
const skip = available ? false : 'no Docker';
const volumes = () => docker('volume', 'ls', '-q').split('\n').filter(Boolean);
const volumesOf = (name) => docker('inspect', '--format', '{{range .Mounts}}{{.Name}} {{end}}', name).split(' ').filter(Boolean);
const containers = (dirLabel) => docker('ps', '-aq', '--filter', `label=${dirLabel}`);

// Runs SQL the way the app would: over TCP with the password, through the published settings.
const sql = (pg, text) => new Promise((resolve, reject) => {
  execFile('docker', ['exec', '-e', `PGPASSWORD=${pg.env.PGPASSWORD}`, pg.container, 'psql', '-X', '-q', '-A', '-t',
    '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-U', pg.env.PGUSER, '-d', pg.env.PGDATABASE, '-c', text],
  { timeout: 20_000 }, (e, out, err) => (e ? reject(new Error(err || e.message)) : resolve(out.trim())));
});
const near = async (pg, offset, slack = 1500) => {
  const got = (await pg.now()) - Date.now();
  assert.ok(Math.abs(got - offset) < slack, `offset ${got} instead of ${offset}`);
};

test('clock line format', () => {
  assert.equal(clockLine(1_209_600_123.456), '+0001209600.123456');
  assert.equal(clockLine(0), '+0000000000.000000');
});

for (const image of (process.env.SYZYGY_PG_IMAGES || 'postgres:17,postgres:16-alpine').split(',')) {
  test(`${image}: clock jumps, background work, reset, stop`, { skip, timeout: 600_000 }, async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'syz-pg-'));
    let pg;
    try {
      pg = await startPostgres({ projectDir: dir, image, log: (m) => t.diagnostic(m) });
    } catch (e) {
      // Building needs the distribution's package mirror; report that as skipped, not passed.
      if (/apk add[\s\S]*(temporary error|Permission denied|unable to select|403)/i.test(e.stderr || '')) return t.skip('Alpine package mirror is not reachable from here');
      throw e;
    }
    t.after(async () => { await pg.stop(); rmSync(dir, { recursive: true, force: true }); });

    assert.match(pg.url, /^postgresql:\/\/postgres:[0-9a-f]{36}@127\.0\.0\.1:\d+\/app$/);
    assert.equal(docker('port', pg.container), `5432/tcp -> 127.0.0.1:${pg.port}`);
    await near(pg, 0);
    await sql(pg, 'create table jobs(id serial, at timestamptz default now()); insert into jobs default values;');
    await sql(pg, 'alter system set autovacuum_naptime = 1');
    await sql(pg, 'select pg_reload_conf()');

    const times = [];
    for (let i = 1; i <= 50; i++) {
      const start = performance.now();
      await pg.setOffset(i * 1000);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    t.diagnostic(`setOffset: median ${times[25].toFixed(2)} ms, max ${times[49].toFixed(2)} ms`);
    assert.ok(times[25] < 30);

    // A query is running (with a statement timeout) while the clock jumps.
    const sleeping = sql(pg, "set statement_timeout = '20s'; set lock_timeout = '20s'; select pg_sleep(3); select 'done'").then((o) => o, (e) => e.message);
    await new Promise((r) => setTimeout(r, 800));
    for (const days of [14, 45, 400]) {
      await pg.setOffset(days * DAY);
      await near(pg, days * DAY);
      assert.equal(await sql(pg, 'insert into jobs default values returning 1'), '1');
    }
    const outcome = await sleeping;
    t.diagnostic(`query running across the jump: ${outcome.split('\n')[0]}`);
    assert.match(outcome, /done|statement timeout|canceling/);

    // Everything Postgres does on a timer still works 400 days later.
    assert.match(await sql(pg, "set statement_timeout = '5s'; select pg_sleep(1); select 'ok'"), /ok/);
    await assert.rejects(sql(pg, "set statement_timeout = '300ms'; select pg_sleep(5)"), /statement timeout/);
    // Deadlock detection is timer driven too: one of two crossed updates must be cancelled.
    await sql(pg, 'create table d(i int primary key); insert into d values (1), (2)');
    const cross = (a, b) => sql(pg, `begin; update d set i = i where i = ${a}; select pg_sleep(0.7); update d set i = i where i = ${b}; commit`).then(() => 'ok', (e) => e.message);
    const crossed = await Promise.all([cross(1, 2), cross(2, 1)]);
    assert.equal(crossed.filter((r) => /deadlock detected/.test(r)).length, 1, crossed.join(' / '));
    const holder = sql(pg, 'begin; lock table jobs; select pg_sleep(2); commit').catch((e) => e.message);
    await new Promise((r) => setTimeout(r, 500));
    await assert.rejects(sql(pg, "set lock_timeout = '300ms'; select * from jobs"), /lock timeout/);
    await holder;
    await sql(pg, 'create table bulk as select g, md5(g::text) m from generate_series(1,50000) g; delete from bulk where g % 2 = 0; checkpoint;');
    let vacuumed = '';
    for (let i = 0; i < 40 && !vacuumed; i++) {
      await new Promise((r) => setTimeout(r, 250));
      vacuumed = await sql(pg, "select 'yes' from pg_stat_user_tables where relname = 'bulk' and (last_autovacuum is not null or last_autoanalyze is not null)");
    }
    assert.equal(vacuumed, 'yes', 'autovacuum did not run after the jump');
    assert.equal(await sql(pg, "select (max(at) - min(at) > interval '399 days')::text from jobs"), 'true');
    await near(pg, 400 * DAY);
    assert.doesNotMatch(docker('logs', pg.container), /PANIC|server process .* terminated|segmentation/i);

    await pg.reset();
    await near(pg, 0);
    assert.equal(await sql(pg, 'select count(*) from jobs'), '4', 'data kept');
    assert.match(await sql(pg, "set statement_timeout = '5s'; select pg_sleep(1); select 'ok'"), /ok/);
    await assert.rejects(sql(pg, "set statement_timeout = '300ms'; select pg_sleep(5)"), /statement timeout/);
    await pg.setOffset(14 * DAY);
    await near(pg, 14 * DAY);

    const own = volumesOf(pg.container);
    assert.ok(own.length, 'expected the data volume');
    await pg.stop();
    assert.equal(docker('ps', '-aq', '--filter', `name=${pg.container}`), '');
    assert.deepEqual(volumes().filter((v) => own.includes(v)), [], 'a volume was left behind');
  });
}

test('starts at the offset already in the clock file; fixed credentials and port', { skip, timeout: 300_000 }, async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'syz-pg-'));
  const clockFile = path.join(dir, 'clock');
  writeFileSync(clockFile, `${clockLine(30 * DAY)}\n`);
  const pg = await startPostgres({ projectDir: dir, clockFile, port: 55439, user: 'me', password: 'p@ss/word', database: 'mine' });
  t.after(async () => { await pg.stop(); rmSync(dir, { recursive: true, force: true }); });
  assert.equal(pg.url, 'postgresql://me:p%40ss%2Fword@127.0.0.1:55439/mine');
  await near(pg, 30 * DAY);
  assert.equal(await sql(pg, 'select current_database()'), 'mine');
  // What a migration reset does; our clock-reading session must not be in the way.
  const admin = { ...pg, env: { ...pg.env, PGDATABASE: 'template1' } };
  await sql(admin, 'drop database mine');
  await sql(admin, 'create database mine');
  await near(pg, 30 * DAY);
});

test('a crashed run: its container shuts down, and the next run cleans up', { skip, timeout: 300_000 }, async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'syz-pg-'));
  const mod = fileURLToPath(new URL('../../src/postgres.mjs', import.meta.url));
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { startPostgres } from ${JSON.stringify(mod)};
    const pg = await startPostgres({ projectDir: ${JSON.stringify(dir)} });
    console.log(pg.container); setInterval(() => {}, 1000);`], { stdio: ['ignore', 'pipe', 'inherit'] });
  const name = await new Promise((r, fail) => {
    child.stdout.once('data', (d) => r(String(d).trim()));
    child.once('exit', (code) => fail(new Error(`the run stopped with ${code}`)));
  });
  const own = volumesOf(name);
  child.kill('SIGKILL');
  let left = 'there';
  for (let i = 0; i < 80 && left; i++) {
    await new Promise((r) => setTimeout(r, 250));
    left = docker('ps', '-aq', '--filter', `name=${name}`);
  }
  assert.equal(left, '', 'the container did not stop by itself');
  assert.deepEqual(volumes().filter((v) => own.includes(v)), []);

  // A leftover that could not shut itself down (no helper): the next start removes it.
  const pg = await startPostgres({ projectDir: dir });
  // -v on removal so this stand-in leaves no volume either.
  const label = docker('inspect', '--format', '{{index .Config.Labels "syzygy.project"}}', pg.container);
  docker('run', '-d', '--label', `syzygy.project=${label}`, '--label', 'syzygy.pid=999999', '--entrypoint', 'sleep', 'postgres:17', '600');
  const second = await startPostgres({ projectDir: dir });
  t.after(async () => { await pg.stop(); await second.stop(); rmSync(dir, { recursive: true, force: true }); });
  // Both live runs (this process) are ours; the dead one is gone.
  assert.equal(containers(`syzygy.pid=999999`), '');
});

test('without Docker the error says what to do', async () => {
  const PATH = process.env.PATH;
  process.env.PATH = '/nonexistent';
  try {
    await assert.rejects(startPostgres({ projectDir: tmpdir() }), /Docker is needed for --postgres/);
  } finally {
    process.env.PATH = PATH;
  }
});
