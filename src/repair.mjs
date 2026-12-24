// A replay refused because of a stale form token: fetch the page that handed it out again.
import { buildRequest, splitRequest, header } from './http.mjs';

const VALUE = /[A-Za-z0-9_\-+/=.%:~|]{16,}/g;
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

export function findRepair(actionRaw, gets) {
  const { headers, body, url } = splitRequest(actionRaw);
  const text = [url, ...headers.filter(([k]) => !/^(host|origin|referer|user-agent|accept.*)$/i.test(k)).map(([, v]) => v), body.toString('latin1')].join('\n');
  const candidates = new Set();
  for (const chunk of text.split(/[&;,\s"'{}]+/)) {
    for (const piece of [chunk, chunk.slice(chunk.indexOf('=') + 1)]) {
      for (const m of decode(piece).match(VALUE) ?? []) candidates.add(m);
      for (const m of piece.match(VALUE) ?? []) candidates.add(decode(m));
    }
  }
  const found = [], seen = new Set();
  for (const get of [...gets].reverse()) {
    const page = Buffer.from(get.response.body, 'base64').toString('utf8');
    for (const value of candidates) {
      const at = page.indexOf(value);
      if (at < 0 || seen.has(value)) continue;
      seen.add(value);
      found.push({ get, value, prefix: page.slice(Math.max(0, at - 24), at), suffix: page.slice(at + value.length, at + value.length + 1) });
    }
  }
  return found;
}

function newValue(page, { prefix, suffix }) {
  for (let cut = 0; cut <= Math.max(0, prefix.length - 4); cut += 4) {
    const at = page.indexOf(prefix.slice(cut));
    if (at < 0) continue;
    const rest = page.slice(at + prefix.length - cut);
    const end = suffix ? rest.indexOf(suffix) : rest.length;
    if (end > 0 && end < 4000) return rest.slice(0, end);
  }
  return null;
}

// replies: fresh GET replies, in the same order as the plan's gets.
export function applyRepair(actionRaw, found, replies) {
  const req = splitRequest(actionRaw);
  let url = req.url;
  let body = req.body.toString('latin1');
  let headers = req.headers.filter(([k]) => !/^(content-length|connection)$/i.test(k));
  const swap = (from, to) => {
    for (const [a, b] of [[from, to], [encodeURIComponent(from), encodeURIComponent(to)]]) {
      url = url.split(a).join(b);
      body = body.split(a).join(b);
      headers = headers.map(([k, v]) => [k, v.split(a).join(b)]);
    }
  };
  for (const item of found) {
    const fresh = newValue(replies.get(item.get.id).body.toString('utf8'), item);
    if (fresh) swap(item.value, fresh);
  }
  const cookies = new Map((header(headers, 'cookie') ?? '').split(/;\s*/).filter(Boolean)
    .map((c) => [c.slice(0, c.indexOf('=')), c.slice(c.indexOf('=') + 1)]));
  for (const reply of replies.values()) {
    for (const [k, v] of reply.headers) {
      if (k.toLowerCase() !== 'set-cookie') continue;
      const pair = v.split(';')[0];
      cookies.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
  }
  if (cookies.size) {
    headers = headers.filter(([k]) => k.toLowerCase() !== 'cookie');
    headers.push(['Cookie', [...cookies].map(([k, v]) => `${k}=${v}`).join('; ')]);
  }
  return buildRequest(req.method, url, headers, Buffer.from(body, 'latin1'));
}
