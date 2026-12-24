// The verdicts the shop must get, on any database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startShop, recordAndCheck, form } from './helpers.mjs';

export function verdictTests(label, prepare) {
  test(`${label}: verdicts on the sample shop`, { timeout: 120_000 }, async (t) => {
    const env = await prepare();
    const shop = await startShop(env.kind, env.where);
    t.after(() => { shop.close(); env.stop?.(); });
    const { results, store } = await recordAndCheck({
      appUrl: shop.url,
      tries: 5,
      dbUrl: env.dbUrl,
      async use(base) {
        assert.equal(await form(base, '/redeem', { code: 'ONCE' }), 200);
        assert.equal(await form(base, '/redeem-atomic', { code: 'ATOMIC' }), 200);
        assert.equal(await form(base, '/comment', { text: 'hello\tthere' }), 201);
        const page = await fetch(base + '/form');
        const token = /value="([^"]+)"/.exec(await page.text())[1];
        assert.equal(await form(base, '/submit', { csrf_token: token, item: 'book' }), 200);
        assert.equal(await form(base, '/jwt-redeem', { code: 'JWT' }, { cookie: `auth=${shop.jwt}` }), 200);
        assert.equal((await fetch(base + '/view/secretdoc')).status, 200);
        assert.equal(await form(base, '/like', {}), 200);
        assert.equal(await form(base, '/transfer', {}), 200);
        assert.equal(await form(base, '/nothing', {}), 200);
      },
    });
    const say = (p) => `${p}: ${results[p].verdict} ${results[p].reason ?? ''} ${results[p].notes.join('; ')}`;
    for (const p of Object.keys(results)) t.diagnostic(`${say(p)} (${results[p].ms} ms)`);
    for (const p of ['/redeem', '/submit', '/jwt-redeem', '/view/secretdoc', '/transfer'])
      assert.equal(results[p].verdict, 'CONFIRMED', say(p));
    assert.match(results['/redeem-atomic'].verdict, /^no problem found in \d+ tries/, say('/redeem-atomic'));
    assert.equal(results['/comment'].verdict, 'REVIEW', say('/comment'));
    assert.equal(results['/like'].verdict, 'REVIEW', say('/like'));
    assert.match(results['/like'].notes.join(' '), /different from both/);
    assert.equal(results['/nothing'], undefined);
    assert.equal(store.read('noop.json', []).length, 1);
    // viewing the form stores a token: bookkeeping, so never a finding
    assert.match(results['/form'].verdict, /^no problem found/, say('/form'));
  });
}
