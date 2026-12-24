import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { buildRequest, send, sendTogether } from '../src/http.mjs';

async function server(t, handler) {
  const s = http.createServer(handler);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => s.close());
  return { host: '127.0.0.1', port: s.address().port };
}

test('last-byte sync delivers both requests together and reads chunked replies', async (t) => {
  const arrived = [];
  const target = await server(t, (req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      arrived.push(performance.now());
      res.write('part one, ');
      setTimeout(() => res.end(`got ${body || req.method}`), 30);
    });
  });
  for (const [method, body] of [['POST', 'a=1'], ['GET', '']]) {
    const raw = buildRequest(method, '/x', [['Host', 'x']], Buffer.from(body));
    const gaps = [];
    for (let i = 0; i < 5; i++) {
      arrived.length = 0;
      const replies = await sendTogether(target, [raw, raw]);
      assert.deepEqual(replies.map((r) => r.body.toString()), Array(2).fill(`part one, got ${body || 'GET'}`));
      gaps.push(Math.abs(arrived[0] - arrived[1]));
    }
    // the best of five: a busy machine may pause us between two arrivals
    assert.ok(Math.min(...gaps) < 10, `${gaps} ms apart`);
  }
});

test('binary bodies go through byte for byte', async (t) => {
  const bytes = Buffer.from([0, 1, 2, 13, 10, 13, 10, 255, 128]);
  const target = await server(t, (req, res) => {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => res.end(Buffer.concat(chunks)));
  });
  const reply = await send(target, buildRequest('POST', '/', [['Host', 'x']], bytes));
  assert.deepEqual(reply.body, bytes);
});

test('no server: status 0 with the reason', async () => {
  const reply = await send({ host: '127.0.0.1', port: 1 }, buildRequest('GET', '/', [], Buffer.alloc(0)));
  assert.equal(reply.status, 0);
  assert.match(reply.error, /ECONNREFUSED/);
});
