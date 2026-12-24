// Requests are kept and sent as raw bytes, so a replay is exactly what the app got the first time.
import net from 'node:net';
import { sleep } from './util.mjs';

export function buildRequest(method, url, headers, body) {
  const lines = [`${method} ${url} HTTP/1.1`, ...headers.map(([k, v]) => `${k}: ${v}`)];
  if (body.length || !['GET', 'HEAD'].includes(method)) lines.push(`Content-Length: ${body.length}`);
  lines.push('Connection: close');
  return Buffer.concat([Buffer.from(lines.join('\r\n') + '\r\n\r\n', 'latin1'), body]);
}

export function splitRequest(raw) {
  const at = raw.indexOf('\r\n\r\n');
  const [first, ...lines] = raw.subarray(0, at).toString('latin1').split('\r\n');
  const [method, url] = first.split(' ');
  const headers = lines.map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]);
  return { method, url, headers, body: raw.subarray(at + 4) };
}

export const header = (headers, name) => headers.find(([k]) => k.toLowerCase() === name)?.[1];

function dechunk(buf) {
  const parts = [];
  let pos = 0;
  for (;;) {
    const eol = buf.indexOf('\r\n', pos);
    if (eol < 0) return null;
    const size = parseInt(buf.subarray(pos, eol).toString('latin1'), 16);
    if (Number.isNaN(size)) return null;
    if (size === 0) return buf.indexOf('\r\n\r\n', eol) < 0 ? null : Buffer.concat(parts);
    if (buf.length < eol + 2 + size + 2) return null;
    parts.push(buf.subarray(eol + 2, eol + 2 + size));
    pos = eol + 2 + size + 2;
  }
}

function parse(buf, method, ended) {
  let start = 0;
  for (;;) {
    const at = buf.indexOf('\r\n\r\n', start);
    if (at < 0) return null;
    const [first, ...lines] = buf.subarray(start, at).toString('latin1').split('\r\n');
    const status = Number(first.split(' ')[1]);
    if (status >= 100 && status < 200 && status !== 101) { start = at + 4; continue; }
    const headers = lines.map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]);
    const rest = buf.subarray(at + 4);
    const done = (body) => ({ status, headers, body });
    if (method === 'HEAD' || status === 204 || status === 304) return done(Buffer.alloc(0));
    if (/chunked/i.test(header(headers, 'transfer-encoding') ?? '')) {
      const body = dechunk(rest);
      return body ? done(body) : null;
    }
    const length = header(headers, 'content-length');
    if (length !== undefined) return rest.length >= Number(length) ? done(rest.subarray(0, Number(length))) : null;
    return ended ? done(rest) : null;
  }
}

function open(target) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: target.host, port: target.port });
    socket.setNoDelay(true);
    socket.once('connect', () => resolve(socket));
    socket.once('error', (e) => resolve({ error: e.message }));
  });
}

// Resolves to {status, headers, body}; status 0 and .error when there was no reply.
// onStream(socket, soFar) takes over event streams.
function receive(socket, method, timeout, onStream) {
  return new Promise((resolve) => {
    let buf = Buffer.alloc(0), finished = false;
    const finish = (res) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.removeListener('data', onData);
      if (!res.stream) socket.destroy();
      resolve(res);
    };
    const failed = (error) => finish({ status: 0, headers: [], body: Buffer.alloc(0), error });
    const timer = setTimeout(() => failed('no reply in time'), timeout);
    const onData = (d) => {
      buf = Buffer.concat([buf, d]);
      if (onStream) {
        const head = buf.toString('latin1', 0, Math.max(0, buf.indexOf('\r\n\r\n')));
        if (/^content-type:\s*text\/event-stream/im.test(head)) {
          finish({ stream: true });
          return onStream(socket, buf);
        }
      }
      const res = parse(buf, method, false);
      if (res) finish(res);
    };
    socket.on('data', onData);
    socket.once('end', () => { const res = parse(buf, method, true); res ? finish(res) : failed('connection closed early'); });
    socket.on('error', (e) => { const res = parse(buf, method, true); res ? finish(res) : failed(e.message); });
    socket.once('close', () => failed('connection closed'));
  });
}

const noReply = (error) => ({ status: 0, headers: [], body: Buffer.alloc(0), error });
const methodOf = (raw) => raw.subarray(0, raw.indexOf(' ')).toString('latin1');

export async function send(target, raw, { timeout = 15000, onStream } = {}) {
  const socket = await open(target);
  if (socket.error) return noReply(socket.error);
  const reply = receive(socket, methodOf(raw), timeout, onStream);
  socket.write(raw);
  return reply;
}

// Both requests are sent except for their ending, then both endings are written in the same tick,
// so the app gets them at the same moment. swap alternates which one is written first.
export async function sendTogether(target, raws, { timeout = 15000, swap = false } = {}) {
  const sockets = await Promise.all(raws.map(() => open(target)));
  if (sockets.some((s) => s.error)) {
    sockets.forEach((s) => s.destroy?.());
    return raws.map(() => noReply(sockets.find((s) => s.error).error));
  }
  const replies = raws.map((raw, i) => receive(sockets[i], methodOf(raw), timeout));
  const hold = raws.map((raw) => (raw.indexOf('\r\n\r\n') + 4 === raw.length ? 2 : 1));
  raws.forEach((raw, i) => sockets[i].write(raw.subarray(0, raw.length - hold[i])));
  await sleep(25);
  for (const i of swap ? [1, 0] : [0, 1]) sockets[i].write(raws[i].subarray(raws[i].length - hold[i]));
  return Promise.all(replies);
}
