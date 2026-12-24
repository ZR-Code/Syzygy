'use strict';
// Which host names are this machine, and which variables point a database somewhere else.
// Nothing here ever returns or logs a value: only a variable's name and a host.

const net = require('node:net');

// inet_aton spellings (2130706433, 0x7f.1, 0177.0.0.1, 127.1), which getaddrinfo accepts.
function aton(host) {
  const parts = host.split('.');
  if (parts.length > 4) return null;
  const nums = [];
  for (const p of parts) {
    if (/^0x[0-9a-f]+$/.test(p)) nums.push(parseInt(p.slice(2), 16));
    else if (/^0[0-7]*$/.test(p)) nums.push(parseInt(p, 8));
    else if (/^[1-9][0-9]*$/.test(p)) nums.push(Number(p));
    else return null;
  }
  const last = nums.pop();
  if (nums.some((n) => n > 255) || last >= 256 ** (4 - nums.length)) return null;
  let value = last;
  nums.forEach((n, i) => { value += n * 256 ** (3 - i); });
  return [24, 16, 8, 0].map((s) => Math.floor(value / 2 ** s) % 256).join('.');
}

function expand6(ip) {
  let text = ip;
  const v4 = text.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number);
    text = text.slice(0, v4.index) + ((a << 8) | b).toString(16) + ':' + ((c << 8) | d).toString(16);
  }
  const [head, tail] = text.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const gap = text.includes('::') ? Array(8 - h.length - t.length).fill('0') : [];
  return [...h, ...gap, ...t].map((g) => parseInt(g, 16));
}

// One spelling per destination: lower case, no brackets or zone, IPv4-mapped IPv6 as IPv4.
function canonicalHost(host) {
  let h = String(host).toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  const bare = h.split('%')[0];
  if (net.isIP(bare) === 6) {
    const g = expand6(bare);
    if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
      return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.');
    }
    return g.map((x) => x.toString(16)).join(':');
  }
  if (net.isIP(h) === 4) return h;
  if (h.endsWith('.')) h = h.slice(0, -1);
  return aton(h) || h;
}

// `host` must already be canonical.
function isLocalHost(host) {
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (net.isIP(host) === 4) return host.startsWith('127.') || host === '0.0.0.0';
  return host === '0:0:0:0:0:0:0:1' || host === '0:0:0:0:0:0:0:0';
}

// An --allow value: host, host:port, a bare IPv6 address or [IPv6]:port. Throws on anything else.
function parseAllow(text) {
  const s = String(text).trim();
  const bracket = s.match(/^\[([^\]]*)\](?::(.*))?$/);
  let host = s;
  let port;
  let ok = true;
  if (bracket) {
    [, host, port] = bracket;
    ok = net.isIP(host.split('%')[0]) === 6;
  } else if (net.isIP(s.split('%')[0]) !== 6) {
    const parts = s.split(':');
    [host, port] = parts;
    ok = parts.length <= 2 && /^[a-z0-9_-]+(\.[a-z0-9_-]+)*\.?$/i.test(host);
  }
  if (port !== undefined) ok = ok && /^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535;
  if (!ok) {
    const shown = JSON.stringify(s.replace(/[^/]*@/, '***@'));
    throw new Error(`--allow ${shown} is not "host" or "host:port" (for example api.example.com, 10.0.0.5:5432, [2001:db8::1]:443)`);
  }
  return { host: canonicalHost(host), port: port === undefined ? undefined : Number(port) };
}

const SCHEMES = 'prisma\\+postgres|prisma|postgresql|postgres|postgis|cockroachdb|mysqlx|mysql2|mysql|mariadb|mongodb\\+srv|mongodb|rediss|redis|valkey|libsql|sqlserver|mssql';
const URL_RE = new RegExp(`(?<![a-z0-9.-])(${SCHEMES})(\\+[a-z0-9_]+)?://(\\S*)`, 'i');
const DB_WORD = '(DB|DATABASE|POSTGRES|POSTGRESQL|PG|MYSQL|MARIADB|MONGO|MONGODB|REDIS|VALKEY|PRISMA|SQL|SQLSERVER|MSSQL|TYPEORM|COCKROACH|CLICKHOUSE)';
// DB_HOST, DB_READ_HOST_2, DATABASE_ADDRESS, POSTGRES_ENDPOINT, PGHOSTADDR: the value names a server.
const HOST_VAR = new RegExp(`(^|_)${DB_WORD}(_[A-Z0-9]+)*?_?(HOST|HOSTNAME|HOSTADDR|SERVER|ADDR|ADDRESS|ENDPOINT|IP|NODE)(E?S)?(_?\\d+)?$`);
// DATABASE_URL, REDIS_URI, DB_DSN, PRISMA_DB, REDIS: may name a server, or hold something else.
const MAYBE_VAR = new RegExp(`(^|_)${DB_WORD}((_[A-Z0-9]+)*?_?(URL|URI|DSN)S?)?(_?\\d+)?$`);
// POSTGRES_DB, MYSQL_DATABASE, PGDATABASE, DB_DATABASE: the name of a database, not of a machine.
const DATABASE_NAME = /(^|_)(PG|POSTGRES|POSTGRESQL|MYSQL|MARIADB|MONGO|MONGODB|MONGO_INITDB|MSSQL|SQL|DB|SQLSERVER|COCKROACH|CLICKHOUSE)_?(DB|DATABASE)$/;

// The host of a value that is nothing but host[:port], or null. A loosely named variable
// needs a dot, a port or an address: DB=postgres and DB=sqlite name a kind, not a machine.
function bareHost(item, loose) {
  const s = item.trim();
  if (net.isIP(s)) return s;
  const bracket = s.match(/^\[([0-9a-f:.]+(%\w+)?)\](:\d+)?$/i);
  if (bracket) return bracket[1];
  const m = s.match(/^([a-z0-9_]([a-z0-9_.-]*[a-z0-9_])?\.?)(:\d{1,5})?$/i);
  if (!m) return null;
  const [, host, , port] = m;
  // numbers, versions, booleans and file names
  if (!port && (/^\d+(\.\d+)?$/.test(host) || /^(true|false|yes|no|on|off|null|none|nil|undefined)$/i.test(host))) return null;
  if (/\.(db3?|sqlite3?|s3db|mdb|json|sql|sock|pem|crt|key|env|log|ya?ml|conf|cnf|ini|txt|js|ts)$/i.test(host)) return null;
  if (loose && !port && !host.includes('.')) return null;
  return host;
}

function localAddress(host) {
  if (host === '' || host.startsWith('/') || host === '.' || host === '(local)' || host.startsWith('(localdb)')) return true;
  return isLocalHost(canonicalHost(host));
}

// host[:port], [v6]:port or bare v6 -> host
function stripPort(item) {
  let s = item.trim();
  try { s = decodeURIComponent(s); } catch { /* keep as written */ }
  if (s.startsWith('/')) return s;
  if (s.startsWith('[')) return s.slice(1, s.indexOf(']') > 0 ? s.indexOf(']') : undefined);
  if (net.isIP(s) === 6) return s;
  return s.split(':')[0].split('\\')[0];
}

const HOST_LIST = /^((\[[0-9a-z:.%]*\]|[a-z0-9._%()\\-]*)(:\d*)?)(,(\[[0-9a-z:.%]*\]|[a-z0-9._%()\\-]*)(:\d*)?)*$/i;

function urlHosts(scheme, rest) {
  const cut = (s) => s.match(/^[^/?#;]*/)[0];
  let auth = cut(rest);
  let tail = rest.slice(auth.length);
  if (auth.includes('@')) {
    auth = auth.slice(auth.lastIndexOf('@') + 1);
  } else if (rest.includes('@') && !HOST_LIST.test(auth)) {
    // an unencoded / ? # in the password
    const after = rest.slice(rest.lastIndexOf('@') + 1);
    auth = cut(after);
    tail = after.slice(auth.length);
  }
  let hosts = auth.split(',').map(stripPort);
  const query = tail.match(/\?([^#]*)/);
  const params = [];
  if (query) {
    for (const [k, v] of new URLSearchParams(query[1])) {
      if (/^(host|hostaddr|servername)$/i.test(k)) params.push(...v.split(',').map(stripPort));
    }
  }
  for (const m of tail.matchAll(/;\s*(servername|server)\s*=\s*([^;]*)/gi)) params.push(stripPort(m[2]));
  // For Postgres a ?host= replaces the host in the address.
  if (params.length) hosts = /^(postgres|postgis|cockroach)/i.test(scheme) ? params : [...hosts, ...params];
  return hosts;
}

function pairHosts(name, value) {
  const dbLike = /(^|_)(DB|DATABASE|POSTGRES|PG|MYSQL|SQL|DSN)|CONN/i.test(name)
    || /(^|[;\s])(dbname|database|initial catalog|user id|uid|user|password|pwd|sslmode)\s*=/i.test(value);
  if (!dbLike) return [];
  const hosts = [];
  for (const m of value.matchAll(/(?:^|[;\s])(?:host|hostaddr|server|data source)\s*=\s*('[^']*'|"[^"]*"|[^;\s&]*)/gi)) {
    const raw = m[1].replace(/^['"]|['"]$/g, '').replace(/^(tcp|np):/i, '').replace(/,\s*\d+$/, '');
    // "Data Source=./app.db" is a file, not a server.
    if (/\.(db|sqlite3?|mdb)$/i.test(raw) || raw === ':memory:') continue;
    hosts.push(...raw.split(',').map(stripPort));
  }
  return hosts;
}

const printable = (host) => (/^[a-z0-9._:%-]{1,253}$/i.test(host) ? host : '(unreadable address)');

function scanEnv(env) {
  const remoteDbs = [];
  const seen = new Set();
  const add = (variable, host) => {
    if (localAddress(host)) return;
    const shown = printable(host);
    if (seen.has(`${variable} ${shown}`)) return;
    seen.add(`${variable} ${shown}`);
    remoteDbs.push({ variable, host: shown });
  };
  for (const [variable, raw] of Object.entries(env)) {
    if (typeof raw !== 'string' || raw === '') continue;
    const value = raw.trim().replace(/^(['"])([\s\S]*)\1$/, '$2');
    let sawUrl = false;
    for (const piece of value.split(/[\s,;|"']+(?=(?:jdbc:)?[a-z][a-z0-9+.-]*:\/\/)/i)) {
      const m = piece.match(URL_RE);
      if (!m) continue;
      sawUrl = true;
      for (const host of urlHosts(m[1], m[3].replace(/["'`,]+$/, ''))) add(variable, host);
    }
    if (sawUrl) continue;
    const name = variable.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/[.-]/g, '_').toUpperCase();
    const named = HOST_VAR.test(name);
    const pairs = pairHosts(variable, value);
    for (const host of pairs) add(variable, host);
    if (pairs.length || DATABASE_NAME.test(name) || !(named || MAYBE_VAR.test(name))) continue;
    for (let item of value.split(',')) {
      // tcp://db:5432 or https://x.example.com under a host variable: the host inside.
      if (named) item = item.replace(/^\s*[a-z][a-z0-9+.-]*:\/\/([^@/]*@)?([^/?#]*).*$/i, '$2');
      // Under a host variable, anything written as host[:port] counts; "/…" is a socket.
      const host = bareHost(item, !named);
      if (host !== null) add(variable, host);
      else if (named && /[\\(]/.test(item)) add(variable, stripPort(item)); // host\instance
    }
  }
  return { nodeEnv: env.NODE_ENV, remoteDbs };
}

module.exports = { scanEnv, canonicalHost, isLocalHost, parseAllow };
