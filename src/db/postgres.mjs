import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { hash, isLoopback, sleep, UserError } from '../util.mjs';
import { sameSnapshot, differingTables } from '../effect.mjs';

export function checkPostgresUrl(url) {
  const u = new URL(url);
  const hosts = [u.hostname, u.searchParams.get('host'), u.searchParams.get('hostaddr')];
  if (!u.hostname && !u.searchParams.get('host')) hosts.push(process.env.PGHOST, process.env.PGHOSTADDR);
  for (const h of hosts) {
    if (!h) continue;
    const d = decodeURIComponent(h);
    if (!d.startsWith('/') && !isLoopback(d)) throw new UserError(`refusing: database host "${d}" is not this machine`);
  }
  if (u.searchParams.get('service') || process.env.PGSERVICE) throw new UserError('refusing: pg service files are not supported');
  return u;
}

// One long-lived psql. Every statement is followed by a marker line that carries its error state.
function startPsql(url) {
  const u = checkPostgresUrl(url);
  const env = { ...process.env, PGCLIENTENCODING: 'UTF8', PGAPPNAME: 'syzygy', PGCONNECT_TIMEOUT: '5' };
  if (u.password) env.PGPASSWORD = decodeURIComponent(u.password);
  u.password = '';
  u.searchParams.delete('schema'); // ORM-only parameter that libpq rejects
  const child = spawn('psql', ['-X', '-q', '-A', '-t', '-d', u.toString()], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  const mark = 'syz' + randomBytes(9).toString('hex');
  let out = '', err = '', waiting = null, dead = null, chain = Promise.resolve();
  const fail = (msg) => {
    dead = new UserError(`psql: ${msg}`);
    waiting?.reject(dead);
    waiting = null;
  };
  child.on('error', (e) => fail(e.message));
  child.on('exit', () => fail(err.trim().split('\n').pop() || 'connection closed'));
  child.stdin.on('error', () => {});
  child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    out += d;
    if (waiting && out.includes(waiting.end, Math.max(0, out.length - d.length - 80))) {
      const w = waiting;
      waiting = null;
      w.resolve(out);
      out = '';
    }
  });

  // statements: SQL (ending in ;) or psql backslash commands. Returns the output of each.
  function run(statements) {
    const job = chain.then(async () => {
      if (dead) throw dead;
      let script = '';
      statements.forEach((s, i) => { script += `${s}\n\\echo ${mark} ${i} :ERROR :LAST_ERROR_MESSAGE\n`; });
      const end = `${mark} end\n`;
      script += `\\echo ${mark} end\n`;
      const text = await new Promise((resolve, reject) => {
        waiting = { resolve, reject, end };
        child.stdin.write(script);
      });
      const results = [];
      let pos = 0, error = null;
      for (let i = 0; i < statements.length; i++) {
        const at = text.indexOf(`${mark} ${i} `, pos);
        const eol = text.indexOf('\n', at);
        results.push(text.slice(pos, at));
        const status = text.slice(at + mark.length + String(i).length + 2, eol);
        if (status.startsWith('true') && !error) error = status.slice(5);
        pos = eol + 1;
      }
      if (error) {
        const e = new UserError(`database error: ${error}`);
        throw e;
      }
      return results;
    });
    chain = job.catch(() => {});
    return job;
  }
  return { run, close() { child.stdin.end(); child.kill(); } };
}

const CATALOG = `SELECT coalesce(json_agg(x), '[]') FROM (SELECT
  format('%I.%I', n.nspname, c.relname) AS q,
  CASE WHEN n.nspname='public' THEN c.relname::text ELSE n.nspname||'.'||c.relname END AS name,
  (SELECT json_agg(json_build_object('c', a.attname, 'q', quote_ident(a.attname), 'n', t.typcategory='N') ORDER BY a.attnum)
     FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid
     WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped AND a.attgenerated='') AS cols,
  (SELECT json_agg(a.attname) FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey)
     WHERE i.indrelid=c.oid AND i.indisprimary) AS pk
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind='r' AND c.relpersistence<>'t' AND n.nspname<>'information_schema' AND n.nspname !~ '^pg_'
  ORDER BY 1) x;`;
const SEQUENCES = `SELECT coalesce(json_agg(format('%I.%I', schemaname, sequencename) ORDER BY 1), '[]') FROM pg_sequences;`;
const lit = (s) => "'" + s.replaceAll("'", "''") + "'";

export async function openPostgres(url) {
  const psql = startPsql(url);
  await psql.run([
    'SET datestyle TO ISO;', "SET timezone TO 'UTC';", 'SET extra_float_digits TO 3;',
    'SET bytea_output TO hex;', 'SET intervalstyle TO postgres;', 'SET statement_timeout TO 20000;',
  ]);

  async function snapshot() {
    const [cat, seqList] = await psql.run([CATALOG, SEQUENCES]);
    const meta = JSON.parse(cat).filter((t) => t.cols);
    const seqNames = JSON.parse(seqList);
    const statements = ['BEGIN ISOLATION LEVEL REPEATABLE READ;'];
    for (const t of meta) statements.push(`COPY (SELECT ${t.cols.map((c) => c.q).join(', ')} FROM ONLY ${t.q}) TO STDOUT;`);
    for (const s of seqNames) statements.push(`SELECT last_value || ' ' || is_called FROM ${s};`);
    statements.push('COMMIT;');
    let results;
    try { results = await psql.run(statements); }
    catch (e) { await psql.run(['ROLLBACK;']).catch(() => {}); throw e; }
    const tables = {};
    meta.forEach((t, i) => {
      const cols = t.cols.map((c) => c.c);
      const num = t.cols.map((c) => c.n);
      const key = (t.pk ?? []).map((c) => cols.indexOf(c)).filter((n) => n >= 0);
      const rows = results[i + 1].split('\n').slice(0, -1).sort();
      tables[t.name] = { fmt: 'pg', q: t.q, qcols: t.cols.map((c) => c.q), cols, num, key, rows, hash: hash(JSON.stringify([cols, rows])) };
    });
    const seqs = {};
    seqNames.forEach((s, i) => { seqs[s] = results[1 + meta.length + i].trim(); });
    return { tables, seqs };
  }

  async function restoreOnce(want, now) {
    const changed = Object.keys(now.tables).filter((n) => now.tables[n].hash !== want.tables[n]?.hash);
    const missing = Object.keys(want.tables).filter((n) => !now.tables[n]);
    if (missing.length) throw new UserError(`cannot restore: tables disappeared: ${missing.join(', ')}`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syz-'));
    try {
      await psql.run(['BEGIN;', "SET LOCAL lock_timeout TO '2s';", 'SET LOCAL session_replication_role TO replica;']);
      for (const n of changed) await psql.run([`DELETE FROM ONLY ${now.tables[n].q};`]);
      let i = 0;
      for (const n of changed) {
        const t = want.tables[n];
        if (!t?.rows.length) continue;
        const file = path.join(dir, String(i++));
        fs.writeFileSync(file, t.rows.join('\n') + '\n');
        await psql.run([`\\copy ${t.q} (${t.qcols.join(', ')}) FROM '${file}'`]);
      }
      for (const [s, v] of Object.entries(want.seqs)) {
        if (now.seqs[s] === v) continue;
        const [last, called] = v.split(' ');
        await psql.run([`SELECT setval(${lit(s)}, ${Number.isNaN(Number(last)) ? 1 : last}, ${called === 'true' || called === 't'});`]);
      }
      await psql.run(['COMMIT;']);
    } catch (e) {
      await psql.run(['ROLLBACK;']).catch(() => {});
      throw e;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  return {
    kind: 'postgres',
    snapshot,
    checkpoint: snapshot,
    async restore(want, _dir, noise) {
      let last;
      for (let i = 0; i < 6; i++) {
        try {
          const now = await snapshot();
          if (sameSnapshot(want, now)) return now;
          await restoreOnce(want, now);
          const after = await snapshot();
          // a job that keeps taking sequence numbers must not stop the check
          if (sameSnapshot(want, after, noise, i < 3)) return after;
          last = new UserError(`restore did not take: ${differingTables(want, after).join(', ') || 'sequences'} still differ`);
        } catch (e) {
          last = e;
        }
        await sleep(100 + i * 150);
      }
      throw new UserError(`could not restore the database, stopping: ${last.message}`);
    },
    close() { psql.close(); },
  };
}
