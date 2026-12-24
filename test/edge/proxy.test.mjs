import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { startProxy } from '../../src/proxy.mjs';

const ownIp = Object.values(networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address;
const run = (cmd, args, env) => new Promise((done) => execFile(cmd, args, { env: { PATH: process.env.PATH, ...env }, timeout: 10_000 }, (e, out, err) => done({ code: e?.code ?? 0, out, err })));

async function server() {
  const s = http.createServer((req, res) => res.end(`hi ${req.url}`));
  await new Promise((r) => s.listen(0, '0.0.0.0', r));
  return s;
}

test('curl and Python through the proxy: loopback passes, outside is refused and reported', async (t) => {
  const blocked = [];
  const proxy = await startProxy({ onBlocked: (t) => blocked.push(t) });
  const s = await server();
  t.after(() => { s.close(); return proxy.close(); });
  const port = s.address().port;
  const env = { http_proxy: proxy.url, https_proxy: proxy.url, HTTPS_PROXY: proxy.url };
  assert.equal((await run('curl', ['-s', `http://127.0.0.1:${port}/a?q=1`], env)).out, 'hi /a?q=1');
  assert.equal((await run('curl', ['-s', '-p', '--noproxy', '', `http://localhost:${port}/t`], env)).out, 'hi /t');
  const plain = await run('curl', ['-s', '-w', ' %{http_code}', 'http://user:pw@example.com/secret'], env);
  assert.match(plain.out, /Syzygy blocked an outside connection to example\.com:80.*--allow example\.com\s+403/s);
  assert.notEqual((await run('curl', ['-s', 'https://api.example.com/secret'], env)).code, 0);
  assert.notEqual((await run('curl', ['-s', 'https://api.example.com/again'], env)).code, 0);
  const py = await run('python3', ['-c', 'import urllib.request as u; u.urlopen("http://93.184.216.34/x", timeout=5)'], env);
  assert.match(py.err, /403/);
  const git = await run('git', ['ls-remote', 'https://github.com/a/b'], env);
  assert.notEqual(git.code, 0);
  assert.deepEqual(blocked, ['example.com:80', 'api.example.com:443', '93.184.216.34:80', 'github.com:443']);
  if (ownIp) assert.match((await run('curl', ['-s', `http://${ownIp}:${port}/`], env)).out, /Syzygy blocked/);
});

test('allowlist, origin-form requests, self-requests, and listening on loopback only', { skip: !ownIp }, async (t) => {
  const s = await server();
  const port = s.address().port;
  const proxy = await startProxy({ allow: [`${ownIp}:${port}`] });
  t.after(() => { s.close(); return proxy.close(); });
  const env = { http_proxy: proxy.url };
  assert.equal((await run('curl', ['-s', `http://${ownIp}:${port}/ok`], env)).out, 'hi /ok');
  assert.match((await run('curl', ['-s', `http://${ownIp}:1/`], env)).out, /blocked/);
  assert.match((await run('curl', ['-s', `${proxy.url}/direct`], {})).out, /only proxy requests/);
  assert.match((await run('curl', ['-s', `${proxy.url}/loop`], env)).out, /blocked/);
  const refused = await new Promise((done) => net.connect(Number(new URL(proxy.url).port), ownIp).on('error', (e) => done(e.code)).on('connect', () => done('connected')));
  assert.equal(refused, 'ECONNREFUSED');
});
