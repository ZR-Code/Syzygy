import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { hash, sleep, UserError } from '../util.mjs';
import { sameSnapshot, differingTables } from '../effect.mjs';

const q = (s) => '"' + String(s).replaceAll('"', '""') + '"';

function encode(v) {
  if (typeof v === 'bigint') return Number.isSafeInteger(Number(v)) ? Number(v) : { i: String(v) };
  if (v instanceof Uint8Array) return { b: Buffer.from(v).toString('hex') };
  return v;
}

function readTables(db) {
  const tables = {};
  db.exec('BEGIN');
  try {
    const list = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' ORDER BY name").all();
    for (const { name, sql } of list) {
      if (/^CREATE\s+VIRTUAL/i.test(sql ?? '')) continue;
      if (name.startsWith('sqlite_') && name !== 'sqlite_sequence') continue;
      const info = db.prepare(`PRAGMA table_xinfo(${q(name)})`).all().filter((c) => c.hidden !== 1);
      let cols = info.map((c) => c.name);
      let key = info.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => cols.indexOf(c.name));
      let select = cols.map(q).join(', ');
      if (name === 'sqlite_sequence') key = [0];
      else if (!key.length) {
        select = 'rowid AS "__rowid", ' + select;
        cols = ['__rowid', ...cols];
        key = [0];
      }
      const stmt = db.prepare(`SELECT ${select} FROM ${q(name)}`);
      stmt.setReadBigInts(true);
      const rows = stmt.all().map((r) => JSON.stringify(cols.map((c) => encode(r[c])))).sort();
      tables[name] = { fmt: 'lite', cols, key, rows, hash: hash(JSON.stringify([cols, rows])) };
    }
  } finally {
    db.exec('COMMIT');
  }
  return { tables, seqs: {} };
}

export async function openSqlite(file) {
  if (!fs.existsSync(file)) throw new UserError(`database file not found: ${file}`);
  const live = new DatabaseSync(file, { timeout: 5000 });
  live.exec('PRAGMA foreign_keys=OFF');

  async function retry(what, fn) {
    let last;
    for (let i = 0; i < 40; i++) {
      try { return await fn(); }
      catch (e) {
        if (!/busy|locked|not an error/i.test(e.message)) throw e;
        last = e;
        await sleep(50);
      }
    }
    throw new UserError(`${what}: the database stayed locked (${last.message})`);
  }

  const snapshot = () => retry('reading the database', () => readTables(live));

  return {
    kind: 'sqlite',
    snapshot,
    // Full copy through the backup API, then read the rows from the copy so both always agree.
    async checkpoint(dir) {
      fs.mkdirSync(path.join(dir, 'copies'), { recursive: true });
      const tmp = path.join(dir, 'copies', `tmp-${process.pid}.db`);
      fs.rmSync(tmp, { force: true });
      let snap;
      await retry('copying the database', async () => {
        fs.rmSync(tmp, { force: true });
        await backup(live, tmp);
        const copy = new DatabaseSync(tmp);
        try {
          // a backup that hit a busy database can come out empty: never trust that
          const there = copy.prepare("SELECT count(*) AS n FROM sqlite_master").get().n;
          if (there !== live.prepare("SELECT count(*) AS n FROM sqlite_master").get().n) throw new Error('database is busy');
          snap = readTables(copy);
        } finally {
          copy.close();
        }
      });
      snap.copy = hash(JSON.stringify(Object.entries(snap.tables).map(([n, t]) => [n, t.hash]))) + '.db';
      fs.renameSync(tmp, path.join(dir, 'copies', snap.copy));
      return snap;
    },
    async restore(want, dir, noise) {
      const src = new DatabaseSync(path.join(dir, 'copies', want.copy), { readOnly: true });
      try {
        let now;
        for (let i = 0; i < 8; i++) {
          await retry('restoring the database', () => backup(src, file));
          now = await snapshot();
          if (sameSnapshot(want, now, noise)) return now;
          await sleep(20 + i * 13);
        }
        throw new UserError(`restore did not take: ${differingTables(want, now).join(', ')} still differ`);
      } finally {
        src.close();
      }
    },
    close() { live.close(); },
  };
}
