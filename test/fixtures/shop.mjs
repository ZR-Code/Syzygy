// A small shop with deliberate and correct variants of the same things.
// node shop.mjs sqlite /path/shop.db   |   node shop.mjs postgres postgres://...
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHmac, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const [kind, where] = process.argv.slice(2);
if (!kind) process.exit(0); // "node --test" also runs files in this folder
const serial = kind === 'sqlite' ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'SERIAL PRIMARY KEY';
let q;
if (kind === 'sqlite') {
  const db = new DatabaseSync(where, { timeout: 3000 });
  db.exec('PRAGMA journal_mode=WAL');
  q = async (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
} else {
  const run = promisify(execFile);
  q = async (sql) => {
    // a data-modifying statement cannot be a subquery, but it can be a WITH query
    const rows = /^(SELECT|INSERT|UPDATE|DELETE)/.test(sql) && /^SELECT|RETURNING/.test(sql);
    const text = rows ? `WITH x AS (${sql}) SELECT coalesce(json_agg(x), '[]') FROM x` : sql;
    const { stdout } = await run('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', where, '-c', text]);
    return rows ? JSON.parse(stdout) : [];
  };
}
const s = (v) => "'" + String(v).replaceAll("'", "''") + "'";
const now = () => s(new Date().toISOString());
const pause = () => new Promise((r) => setTimeout(r, 20));

for (const sql of [
  'CREATE TABLE IF NOT EXISTS coupons (code TEXT PRIMARY KEY, uses_left INT)',
  `CREATE TABLE IF NOT EXISTS redemptions (id ${serial}, code TEXT, amount INT, receipt TEXT, created_at TEXT)`,
  'CREATE TABLE IF NOT EXISTS accounts (name TEXT PRIMARY KEY, balance INT)',
  `CREATE TABLE IF NOT EXISTS comments (id ${serial}, body TEXT, created_at TEXT)`,
  'CREATE TABLE IF NOT EXISTS form_tokens (token TEXT PRIMARY KEY, used INT)',
  `CREATE TABLE IF NOT EXISTS orders (id ${serial}, item TEXT)`,
  'CREATE TABLE IF NOT EXISTS links (slug TEXT PRIMARY KEY, views INT, max_views INT)',
  'CREATE TABLE IF NOT EXISTS posts (id INT PRIMARY KEY, likes INT)',
  `CREATE TABLE IF NOT EXISTS likes (id ${serial}, post_id INT)`,
  'CREATE TABLE IF NOT EXISTS heartbeat (id INT PRIMARY KEY, beats INT, last_at TEXT)',
]) await q(sql);
if (!(await q('SELECT code FROM coupons')).length) {
  await q("INSERT INTO coupons VALUES ('ONCE', 1), ('ATOMIC', 1), ('JWT', 1)");
  await q("INSERT INTO accounts VALUES ('ada', 0), ('bob', 10), ('cyd', 0)");
  await q("INSERT INTO links VALUES ('secretdoc', 0, 1)");
  await q('INSERT INTO posts VALUES (1, 0)');
  await q(`INSERT INTO heartbeat VALUES (1, 0, ${now()})`);
}
setInterval(() => q(`UPDATE heartbeat SET beats = beats + 1, last_at = ${now()} WHERE id = 1`).catch(() => {}), 200);

async function credit(code) {
  await q(`INSERT INTO redemptions (code, amount, receipt, created_at) VALUES (${s(code)}, 10, ${s(randomBytes(12).toString('hex'))}, ${now()})`);
  await q("UPDATE accounts SET balance = balance + 10 WHERE name = 'ada'");
}

const secret = 'fixture-signing-key';
const sign = (v) => createHmac('sha256', secret).update(v).digest('base64url');
const jwt = (() => {
  const head = Buffer.from('{"alg":"HS256"}').toString('base64url') + '.' + Buffer.from('{"sub":"ada"}').toString('base64url');
  return `${head}.${sign(head)}`;
})();
const loggedIn = (req) => {
  const [a, b, c] = (/(?:^|; )auth=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '..').split('.');
  return c === sign(`${a}.${b}`);
};
// Kept in memory on purpose: only a fresh GET of the page gives a value that works after a restart of this map.
let formSecret = null;

const routes = {
  'POST /redeem': async (body) => {
    const [c] = await q(`SELECT uses_left FROM coupons WHERE code = ${s(body.code)}`);
    if (!c || c.uses_left < 1) return [409, { error: 'used up' }];
    await pause();
    await q(`UPDATE coupons SET uses_left = 0 WHERE code = ${s(body.code)}`);
    await credit(body.code);
    return [200, { ok: true }];
  },
  'POST /redeem-atomic': async (body) => {
    const got = await q(`UPDATE coupons SET uses_left = uses_left - 1 WHERE code = ${s(body.code)} AND uses_left > 0 RETURNING code`);
    if (!got.length) return [409, { error: 'used up' }];
    await pause();
    await credit(body.code);
    return [200, { ok: true }];
  },
  'POST /jwt-redeem': async (body, req) => (loggedIn(req) ? routes['POST /redeem'](body) : [401, { error: 'log in' }]),
  'POST /comment': async (body) => {
    await q(`INSERT INTO comments (body, created_at) VALUES (${s(body.text)}, ${now()})`);
    return [201, { ok: true }];
  },
  'GET /form': async () => {
    const token = randomBytes(18).toString('hex');
    await q(`INSERT INTO form_tokens VALUES (${s(token)}, 0)`);
    return [200, `<form><input type="hidden" name="csrf_token" value="${token}"></form>`];
  },
  'POST /submit': async (body) => {
    const [t] = await q(`SELECT used FROM form_tokens WHERE token = ${s(body.csrf_token)}`);
    if (!t || t.used) return [403, { error: 'bad token' }];
    await pause();
    await q(`UPDATE form_tokens SET used = 1 WHERE token = ${s(body.csrf_token)}`);
    await q(`INSERT INTO orders (item) VALUES (${s(body.item)})`);
    return [200, { ok: true }];
  },
  'GET /memory-form': async () => {
    formSecret = randomBytes(18).toString('hex');
    return [200, `<input name="stamp" value="${formSecret}">`];
  },
  'POST /memory-submit': async (body) => {
    if (body.stamp !== formSecret) return [403, { error: 'stale' }];
    await q(`INSERT INTO orders (item) VALUES ('memory')`);
    return [200, { ok: true }];
  },
  'GET /view/secretdoc': async () => {
    const [l] = await q("SELECT views, max_views FROM links WHERE slug = 'secretdoc'");
    if (l.views >= l.max_views) return [410, 'gone'];
    await pause();
    await q("UPDATE links SET views = views + 1 WHERE slug = 'secretdoc'");
    return [200, 'the document'];
  },
  'POST /like': async () => {
    const [p] = await q('SELECT likes FROM posts WHERE id = 1');
    await pause();
    await q('INSERT INTO likes (post_id) VALUES (1)');
    await q(`UPDATE posts SET likes = ${Number(p.likes) + 1} WHERE id = 1`);
    return [200, { ok: true }];
  },
  'POST /transfer': async () => {
    const [a] = await q("SELECT balance FROM accounts WHERE name = 'bob'");
    if (a.balance < 10) return [409, { error: 'not enough' }];
    await pause();
    await q("UPDATE accounts SET balance = balance - 10 WHERE name = 'bob'");
    await q("UPDATE accounts SET balance = balance + 10 WHERE name = 'cyd'");
    return [200, { ok: true }];
  },
  'POST /nothing': async () => [200, { ok: true }],
};

const server = http.createServer((req, res) => {
  let text = '';
  req.on('data', (d) => (text += d));
  req.on('end', async () => {
    const path = req.url.split('?')[0];
    const route = routes[`${req.method} ${path}`];
    const body = req.headers['content-type']?.includes('json') ? JSON.parse(text || '{}') : Object.fromEntries(new URLSearchParams(text));
    try {
      const [status, out] = route ? await route(body, req) : [404, 'not found'];
      const headers = { 'content-type': typeof out === 'string' ? 'text/html' : 'application/json' };
      if (path === '/form') headers['set-cookie'] = `sid=${jwt}; Path=/; HttpOnly`;
      // no content-length: the reply goes out chunked
      res.writeHead(status, headers);
      res.write(typeof out === 'string' ? out : JSON.stringify(out));
      res.end();
    } catch (e) {
      res.writeHead(500);
      res.end(e.message);
    }
  });
});
server.listen(0, '127.0.0.1', () => console.log(JSON.stringify({ port: server.address().port, jwt })));
