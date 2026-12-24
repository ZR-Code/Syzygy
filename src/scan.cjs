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

const SCHEMES = 'prisma\\+postgres|prisma|postgresql|postgres|postgis|cockroachdb|mysqlx|mysql2|mysql|mariadb|mongodb\\+srv|mongodb|rediss|redis|valkey|libsql|sqlserver|mssql';
const URL_RE = new RegExp(`(?<![a-z0-9.-])(${SCHEMES})(\\+[a-z0-9_]+)?://(\\S*)`, 'i');
const HOST_VAR = /^PGHOST(ADDR)?$|(^|_)(DB|DATABASE|POSTGRES|POSTGRESQL|PG|MYSQL|MARIADB|MONGO|MONGODB|REDIS|SQL|SQLSERVER|MSSQL|TYPEORM)_?(HOST|HOSTNAME|HOSTADDR|SERVER)S?$/i;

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
    if (HOST_VAR.test(variable)) {
      for (const item of value.split(',')) add(variable, stripPort(item));
    } else {
      for (const host of pairHosts(variable, value)) add(variable, host);
    }
  }
  return { nodeEnv: env.NODE_ENV, remoteDbs };
}

module.exports = { scanEnv, canonicalHost, isLocalHost };
