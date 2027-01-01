// Every kind of effect, and hover and press: added in the interface, saved, and what the page does then held against the preview.
// [SHARD=1/3] [BROWSER=…] node package/test/effects.test.ts <folder from setup.ts> [part]
import assert from 'node:assert/strict'; import { readFileSync, rmSync, writeFileSync } from 'node:fs'; import path from 'node:path'; import type { Page } from 'playwright'; import { changed, dev, engine, hand, state, wait } from './hand.ts'; import { apart, compare, FEEL, preview, type Feel, type Felt } from './feel.ts'; import { specOf } from '../src/server/ask.ts';
const [cwd, only] = process.argv.slice(2), motion = !!JSON.parse(readFileSync(path.join(cwd, 'package.json'), 'utf8')).dependencies.motion, d = await dev(cwd), b = await engine.launch(), src = (f: string) => path.join(cwd, 'src', f), failed: string[] = [], [shard, shards] = (process.env.SHARD ?? '1/1').split('/').map(Number), start = state(cwd); let turn = 0;
type H = ReturnType<typeof hand>; type Made = { p: Page; h: H; sel: string; rest: Feel; css: boolean };
async function part(name: string, sel: string, f: (h: H) => Promise<void>, then: (m: Made) => Promise<void>, o: { from?: [number, number]; no?: RegExp; needs?: boolean } = {}) {
  if ((only && !name.includes(only)) || turn++ % shards !== shard - 1) return; const was = new Map(['App.jsx', 'Card.jsx', 'app.css'].map(f => [f, readFileSync(src(f))])), before = state(cwd), c = await b.newContext({ viewport: { width: 1280, height: 800 } }), p = await c.newPage(), errors: string[] = []; p.setDefaultTimeout(8000); await p.addInitScript(FEEL); p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|404|WebSocket|ERR_CONN|send error/.test(m.text())) errors.push(m.text()) });
  try {
    await p.goto(d.url); const h = hand(p), l = p.locator(sel).first(); await h.button('Animate').waitFor(); await l.evaluate(e => { const r = e.getBoundingClientRect(); if (r.bottom > innerHeight - 100) e.scrollIntoView({ block: 'center', behavior: 'instant' }) }); await wait(900); const rest = await l.evaluate(e => (window as any).__feel(e)) as Feel;
    await h.animate(); await h.pick(l); const from = o.from ?? [0, 60]; await h.act(l, { x: from[0], y: from[1] }); await f(h); let got = await h.look(), css = !motion; if (!got.ok && motion && await h.button('Save it as CSS instead').count()) { console.log(`   Motion: ${got.why}`); css = true; got = await h.look('Save it as CSS instead') }
    if (o.no) { assert.ok(!got.ok, `it was saved: ${JSON.stringify(got).slice(0, 900)}`); assert.match(got.why, o.no); const note = await p.locator('syzygy-tool .no textarea').last().inputValue(); assert.match(note, /src\/\w+\.jsx, line \d+/); assert.deepEqual(changed(before, state(cwd)), []) }
    else { assert.ok(got.ok, JSON.stringify(got)); for (const t of got.tell) console.log(`   told: ${t.replace(/\n+/g, ' ')}`); await p.mouse.move(2, 300); await h.save(); await wait(900); assert.doesNotMatch(await h.said(), /switches it off/); await then({ p, h, sel, rest, css }); await h.button('Undo save').click(); await p.locator('syzygy-tool').getByText('Undone.').first().waitFor(); assert.deepEqual(changed(before, state(cwd)), []); await wait(700) /* until Vite has seen it too, or the next page would be an old one */ }
    assert.deepEqual(errors, []); console.log(`ok ${name}`);
  } catch (e) { failed.push(name); console.log(`NOT OK ${name}\n   ${(e as Error).message.split('\n').slice(0, 14).join('\n   ')}`); await p.screenshot({ path: path.join(cwd, '..', `fail-e-${name.replace(/\W+/g, '-')}.png`) }) }
  finally { await c.close(); let n = 0; for (const [f, t] of was) if (!readFileSync(src(f)).equals(t)) { writeFileSync(src(f), t); n++ } for (const f of changed(before, state(cwd))) if (/\.animations.*\.css$/.test(f)) rmSync(path.join(cwd, f)); if (n) await wait(500) }
}
const felt = (p: Page) => p.evaluate(() => (window as any).__felt as Felt), record = (p: Page, sel: string) => p.evaluate(s => (window as any).__record(s), sel), fine = (what: string, v: ReturnType<typeof compare>, most = 1) => { console.log(`   ${what}: ${v.most.toFixed(2)} of what can be seen (${v.what}), ${v.changed.toFixed(0)} changed, ${v.n} frames`); assert.ok(v.most <= most, `${what}: ${v.what} is ${v.most} off`); assert.ok(v.changed > (/^(hover|press|and back)$/.test(what) ? 0.5 : 2) && v.n > 5, `${what}: too little happens`) };
/** Plays when the page loads. */
const plays = async ({ p, h, sel, rest, css }: Made) => { const spec = specOf(h.samples.spec.spec)!; await p.addInitScript(s => { (window as any).__record(s) }, sel); await p.reload(); await wait(2600); assert.equal(await p.evaluate(() => scrollY), 0, 'the page doesn’t scroll along'); const all = await preview(p, sel, 0, spec, rest), v = compare(await felt(p), all, rest, css ? n => /-enter(-\d+)?-(?!fades)/.test(n) : undefined); fine('loading', v, css ? 1 : 1.5) };
/** Hovers, or presses, and lets go. */
const answers = (by: 'hover' | 'press', loads = false) => async (m: Made) => {
  const { p, h, sel, rest, css } = m; if (loads) await plays(m); else { await p.reload(); await wait(1500) } const { acts } = h.samples.spec, a = by === 'press' && acts.also?.by === 'hover' ? acts.also.press : acts.also, box = (await p.locator(sel).first().boundingBox())!, at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }; if (by === 'press') { await p.mouse.move(at.x, at.y); await wait(900) } const base = await p.locator(sel).first().evaluate(e => (window as any).__feel(e)) as Feel;
  await record(p, sel); await wait(60); if (by === 'hover') await p.mouse.move(at.x, at.y, { steps: 2 }); else await p.mouse.down(); await wait(1300); const on = await felt(p), own = css ? () => true : undefined; fine(by, compare(on, await preview(p, sel, 0, specOf(a.on)!, base), base, own), css ? 1 : 1.5);
  const there = on.at(-1)!.f; await record(p, sel); await wait(60); if (by === 'hover') await p.mouse.move(2, 300); else await p.mouse.up(); await wait(1300); fine('and back', compare(await felt(p), await preview(p, sel, 0, specOf(a.off)!, base), there, own), css ? 1 : 1.5); if (by === 'press') await p.mouse.move(2, 300); await wait(700); const end = (await felt(p)).at(-1)!.f; const [far, what] = apart(end, rest); assert.ok(far < 0.2, `it isn’t as it was: ${what} is ${far} off, ${JSON.stringify([end, rest])}`);
};
/** Without the movement itself. */
const still = async (h: H) => h.add('Stay in place');

await part('a fade', '.count', h => h.add('Fade in'), plays);
await part('a size and an angle', '#first', async h => { await h.add('Size'); await h.add('Angle') }, plays, { from: [-120, 0] });
await part('a spin with a pivot', '.count', async h => { await h.add('Spin in'); await h.add('Pivot') }, plays);
await part('a blur and a shadow', '#first', async h => { await h.add('Blur'); await h.add('Shadow') }, plays);
await part('a tilt', '#first', h => h.add('Tilt'), plays);
await part('a stretch and a skew', '.count', async h => { await h.add('Stretch'); await h.add('Skew') }, plays);
// Safari counts twice what is added up, on something that has a CSS transition of its own.
await part('a skew, a stretch and a bounce with a transition of its own', '#first', async h => { await h.add('Stretch'); await h.add('Skew'); await h.add('Bounce') }, plays, { from: [-120, 0] });
await part('a tilt and a stretch with a transition of its own', '#first', async h => { await h.add('Tilt'); await h.add('Stretch') }, plays);
await part('sideways and down, each its own way, with a transition of its own', '#first', h => h.add('Drop'), plays, { from: [-120, -60] });
await part('corners and a color', '.count', async h => { await h.add('Corners'); await h.add('Color') }, plays);
await part('a reveal', '#first', h => h.add('Reveal'), plays);
await part('a drop', '.count', h => h.add('Drop'), plays, { from: [0, -60] });
await part('a swing', '.count', h => h.add('Swing'), plays);
await part('a flip', '#first', h => h.add('Flip'), plays);
await part('a shake with bounce', '.count', async h => { await h.add('Shake'); await h.add('Bounce') }, plays);
await part('a delay and a few times', '.count', async h => { await h.add('Delay'); await h.add('Repeat'); await h.choose('Repeat', 'A few times', 'Back and forth') }, plays);
await part('a fade on something moved to the middle', '.center', async h => { await h.add('Fade in'); await h.add('Blur') }, plays);
await part('hover, after an entrance', '.count', h => h.add('Hover or press'), answers('hover', true));
await part('hover from somewhere else', '.pill', async h => { await h.add('When it plays'); await h.choose('When it plays', 'On hover') }, answers('hover'), { no: /waits somewhere else/ });
await part('only hover, with more', '.count', async h => { await still(h); await h.add('Hover or press'); await h.add('Angle'); await h.add('Shadow'); await h.add('Color') }, answers('hover'));
await part('hover that comes back by itself', '.count', async h => { await still(h); await h.add('Hover or press'); await h.add('Wobble') }, answers('hover'), motion ? {} : { no: /comes back by itself/ });
await part('hover and press', '.count', async h => { await still(h); await h.add('Hover or press'); await h.add('Hover or press'); await h.add('Size') }, answers('hover'));
await part('press', '.count', async h => { await h.add('Hover or press'); await h.choose('Hover', 'On press') }, answers('press', true));
await part('word by word', '#first h2', h => h.add('Word by word'), plays, { no: /word by word/ });
await part('a way out', '.count', h => h.add('Exit'), plays, { no: /way out/ });
await part('opening and closing', '.count', async h => { await h.add('When it plays'); await h.choose('When it plays', 'On open') }, plays, { no: /opens and closes/ });
/** Waits below, and plays once it is there. */
const comes = async ({ p, h, sel, rest }: Made) => { await p.evaluate(() => scrollTo(0, 0)); await p.reload(); await wait(1200); await record(p, sel); await wait(200); await p.locator(sel).evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' })); await wait(1600); const spec = specOf(h.samples.spec.spec)!; fine('in view', compare(await felt(p), await preview(p, sel, 0, spec, rest), rest), 1.5) };
await part('scrolling into view', '.far', async h => { await still(h); await h.add('Fade in'); await h.add('Blur'); await h.add('When it plays'); await h.choose('When it plays', 'In view') }, comes, { from: [-120, 0], ...(motion ? {} : { no: /scrolls into view/ }) });
if (only === undefined) assert.deepEqual(changed(start, state(cwd)), []); await b.close(); d.stop(); console.log(failed.length ? `\n${failed.length} FAILED: ${failed.join('; ')}` : '\nall ok'); process.exit(failed.length ? 1 : 0);
