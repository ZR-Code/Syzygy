// Restoring must give back exactly the same rows, also for awkward data.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db/index.mjs';
import { diff, emptyNoise, differingTables } from '../src/effect.mjs';
import { tmp, hasPostgres, startPostgres } from './fixtures/helpers.mjs';

async function roundTrip(db, dir, damage) {
  const before = await db.checkpoint(dir);
  await damage();
  const changed = await db.snapshot();
  assert.notDeepEqual(differingTables(before, changed), []);
  await db.restore(before, dir, emptyNoise());
  const back = await db.snapshot();
  assert.deepEqual(differingTables(before, back), []);
  assert.deepEqual(back.seqs, before.seqs);
  return diff(before, changed);
}

test('SQLite: WAL mode, app connected, nasty values', async (t) => {
  const dir = tmp(), file = path.join(dir, 'x.db');
  const app = new DatabaseSync(file, { timeout: 2000 });
  app.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE "Odd Name" (id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT, b BLOB, r REAL, big INTEGER, g INTEGER GENERATED ALWAYS AS (id*2));
    CREATE TABLE plain (v TEXT);
    CREATE TABLE a (id INTEGER PRIMARY KEY, b_id INTEGER REFERENCES b(id) DEFERRABLE INITIALLY DEFERRED);
    CREATE TABLE b (id INTEGER PRIMARY KEY, a_id INTEGER REFERENCES a(id) DEFERRABLE INITIALLY DEFERRED);
    BEGIN; INSERT INTO a VALUES (1,1); INSERT INTO b VALUES (1,1); COMMIT;
    INSERT INTO "Odd Name" (t,b,r,big) VALUES ('back\\slash' || char(9,10) || 'x', x'00ff10', 1.5, 9007199254740993), (NULL,NULL,NULL,NULL);
    INSERT INTO plain VALUES ('one'), ('one');`);
  const db = await openDb(`sqlite:${file}`);
  t.after(() => { db.close(); app.close(); });
  const effect = await roundTrip(db, dir, async () => {
    app.exec(`INSERT INTO "Odd Name" (t) VALUES ('new'); UPDATE "Odd Name" SET big = 1 WHERE id = 1; DELETE FROM plain;`);
  });
  assert.equal(effect['Odd Name'].ins, 1);
  assert.equal(effect['Odd Name'].upd, 1);
  assert.equal(effect.plain.del, 2);
  // the app's own connection sees the restored data and carries on
  assert.equal(app.prepare('SELECT count(*) AS n FROM plain').get().n, 2);
  app.exec(`INSERT INTO "Odd Name" (t) VALUES ('after')`);
  assert.equal(app.prepare('SELECT max(id) AS id FROM "Odd Name"').get().id, 3);
});

test('PostgreSQL: nulls, escapes, bytea, arrays, identity, generated, FK cycles, partitions', { skip: !hasPostgres() }, async (t) => {
  const pg = await startPostgres();
  let db;
  t.after(() => { db?.close(); pg.stop(); });
  const sql = (text) => execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', pg.url], { input: text });
  sql(`CREATE TYPE mood AS ENUM ('ok','sad');
    CREATE SCHEMA "Other";
    CREATE TABLE "Other"."Odd Name" ("Id" int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, t text, b bytea, arr text[], j jsonb, m mood,
      f float8, g int GENERATED ALWAYS AS ("Id" * 2) STORED);
    CREATE TABLE blank (v text);
    CREATE TABLE a (id serial PRIMARY KEY, b_id int);
    CREATE TABLE b (id serial PRIMARY KEY, a_id int REFERENCES a(id));
    ALTER TABLE a ADD FOREIGN KEY (b_id) REFERENCES b(id);
    INSERT INTO a DEFAULT VALUES; INSERT INTO b (a_id) VALUES (1); UPDATE a SET b_id = 1;
    CREATE TABLE parts (d int, n int) PARTITION BY RANGE (d);
    CREATE TABLE parts_1 PARTITION OF parts FOR VALUES FROM (0) TO (10);
    INSERT INTO parts VALUES (1, 5);
    INSERT INTO blank VALUES (''), (NULL), ('\\.'), ('NULL');
    INSERT INTO "Other"."Odd Name" (t,b,arr,j,m,f) VALUES (E'back\\\\slash\\ttab\\nline', '\\x00ff10', ARRAY['a,b','"q"',NULL], '{"a":"\\n"}', 'ok', 0.1::float8 + 0.2::float8),
      (NULL,NULL,NULL,NULL,NULL,NULL);`);
  db = await openDb(pg.url);
  const effect = await roundTrip(db, tmp(), async () => sql(`INSERT INTO "Other"."Odd Name" (t) VALUES ('new');
    DELETE FROM blank; UPDATE parts SET n = 7; UPDATE a SET b_id = NULL; DELETE FROM b;`));
  assert.equal(effect['Other.Odd Name'].ins, 1);
  assert.equal(effect.blank.del, 4);
  assert.deepEqual(effect.parts_1.sums, { n: 2 });
});
