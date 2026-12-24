// An HTTP proxy on 127.0.0.1 for the app's non-Node children (curl, git, Python...).
// It forwards loopback and allowed destinations and refuses everything else.
import http from 'node:http';
import net from 'node:net';
import { lookup } from 'node:dns';
import scan from './scan.cjs';

const { canonicalHost, isLocalHost } = scan;

function parseRule(text) {
  const s = String(text).trim();
  const bracket = s.match(/^\[(.*)\](?::(\d+))?$/);
  let [host, port] = bracket ? [bracket[1], bracket[2]] : s.split(':').length === 2 ? s.split(':') : [s];
  return { host: canonicalHost(host), port: port === undefined ? undefined : Number(port) };
}

export async function startProxy({ allow = [], onBlocked = () => {} } = {}) {
  const rules = allow.map(parseRule);
  const counts = new Map();
  const sockets = new Set();
  let ownPort = 0;

  const allowed = (host, port) => rules.some((r) => r.host === host && (r.port === undefined || r.port === port));

  // Connection options for a permitted destination, or null when it is refused.
  function route(host, port) {
    const name = canonicalHost(host);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    if (allowed(name, port)) return { host: name, port };
    if (!isLocalHost(name) || port === ownPort) return null;
    return { host: name, port, lookup: loopbackOnly };
  }

  // A local name may only lead to this machine. All its addresses are tried (::1 and 127.0.0.1).
  function loopbackOnly(hostname, options, done) {
    lookup(hostname, { ...options, all: true }, (err, list) => {
      const local = (list || []).filter((a) => isLocalHost(canonicalHost(a.address)));
      if (err || !local.length) return done(err || Object.assign(new Error('not a loopback name'), { code: 'ENOTFOUND' }));
      return options.all ? done(null, local) : done(null, local[0].address, local[0].family);
    });
  }

  function refuse(host, port) {
    const shown = String(host).replace(/[^\x21-\x7e]/g, '?').slice(0, 253);
    let target = `${shown.includes(':') ? `[${shown}]` : shown}:${port}`;
    if (!counts.has(target) && counts.size >= 500) target = '(more destinations)';
    const n = (counts.get(target) || 0) + 1;
    counts.set(target, n);
    if (/^10*$/.test(String(n))) {
      try { onBlocked(target, n); } catch { /* logging must not stop the proxy */ }
    }
    return `Syzygy blocked an outside connection to ${target}. To allow it, start with --allow ${shown}\n`;
  }

  const track = (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    return socket;
  };
  const target = (text, fallbackPort) => {
    const url = new URL(text);
    return { url, host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || fallbackPort) };
  };

  const server = http.createServer((req, res) => {
    const deny = (status, message) => {
      res.writeHead(status, { 'content-type': 'text/plain', connection: 'close' });
      res.end(message);
    };
    let to;
    try {
      if (!/^http:\/\//i.test(req.url)) throw new Error('not a proxy request');
      to = target(req.url, 80);
    } catch {
      return deny(400, 'Syzygy proxy: only proxy requests are accepted\n');
    }
    const via = route(to.host, to.port);
    if (!via) return deny(403, refuse(to.host, to.port));
    const headers = { ...req.headers, host: to.url.host };
    delete headers['proxy-authorization'];
    delete headers['proxy-connection'];
    const upstream = http.request(
      { ...via, method: req.method, path: to.url.pathname + to.url.search, headers, setHost: false, agent: false },
      (answer) => {
        res.writeHead(answer.statusCode, answer.rawHeaders);
        answer.pipe(res);
      },
    );
    upstream.on('error', (e) => (res.headersSent ? res.destroy() : deny(502, `Syzygy proxy: ${e.code || 'upstream error'}\n`)));
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });

  server.on('connect', (req, client, head) => {
    track(client);
    let to;
    try {
      to = target(`http://${req.url}`, 80);
    } catch {
      return client.end('HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n');
    }
    // URL drops the default port; CONNECT always names one.
    const port = Number(req.url.slice(req.url.lastIndexOf(':') + 1));
    const via = route(to.host, port);
    if (!via) {
      const message = refuse(to.host, port);
      return client.end(`HTTP/1.1 403 Forbidden\r\ncontent-type: text/plain\r\ncontent-length: ${message.length}\r\nconnection: close\r\n\r\n${message}`);
    }
    const upstream = track(net.connect(via, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    }));
    upstream.on('close', () => client.destroy());
    client.on('close', () => upstream.destroy());
  });
  server.on('connection', track);
  // Upgrades over plain HTTP (ws://) are sent as CONNECT by most clients; refuse the rest.
  server.on('upgrade', (req, socket) => socket.end('HTTP/1.1 501 Not Implemented\r\nconnection: close\r\n\r\n'));

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  ownPort = server.address().port;
  server.unref();

  return {
    url: `http://127.0.0.1:${ownPort}`,
    close: () => new Promise((resolve) => {
      server.close(() => resolve());
      for (const s of sockets) s.destroy();
    }),
  };
}
