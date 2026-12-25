// Opens every saved take on the page and compares what plays with the engine. Then changes size and angle live, in several ways. Only reads your takes. Needs `npm run dev`.
// node test/flow-takes.ts saved | live       one half, so both can run at the same time
// node test/flow-takes.ts specs.json         also saves what was made on the page, for exports.ts
import assert from 'node:assert/strict'; import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import path from 'node:path';
import { open as openTake } from '../src/engine/layers.ts'; import { pose, total } from '../src/engine/play.ts'; import { about, io, open } from './browser.ts';
const T = await open(), { p, st, button, grip, mid, drag, animate, step } = T, dir = path.join(import.meta.dirname, '../.syzygy/takes'), made: { id: string; spec: any }[] = [], keep = async (id: string) => { made.push({ id, spec: (await st()).spec }) };
const args = process.argv.slice(2), only = args.find(a => a === 'saved' || a === 'live'), out = args.find(a => a.endsWith('.json')), files = only !== 'live' && existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json')) : [];
for (const f of files) {
  const t = JSON.parse(readFileSync(path.join(dir, f), 'utf8')), want = openTake(t)!; await p.goto(`http://127.0.0.1:5180/?take=${f.slice(0, -5)}`); await p.waitForFunction(() => (window as any).__syzygy.state.mode === 'playing'); const s = await st(); assert.equal(s.name, t.name); assert.deepEqual(JSON.parse(JSON.stringify(s.spec)), JSON.parse(JSON.stringify(want)));
  const seen = await p.evaluate(() => new Promise<any[]>(done => { const o: any[] = [], z = (window as any).__syzygy, e = document.querySelector('.syz-live') as HTMLElement, go = () => { const s = e.style; o.push([z.time, s.translate, s.scale, s.rotate]); if (o.length < 40) requestAnimationFrame(go); else done(o) }; requestAnimationFrame(go) }));
  for (const [t0, tr, sc, ro] of seen) { const q = pose(want, Math.min(total(want), Math.max(0, t0))), [x, y] = (tr || '0px 0px').split(' ').map(parseFloat); assert.ok(Math.hypot(x - q.x, (y || 0) - q.y) < 0.01 && Math.abs((sc === '' ? 1 : +sc) - q.scale) < 1e-3 && Math.abs((parseFloat(ro) || 0) - q.rotate) < 1e-3, `${f} at ${t0}: ${tr} ${sc} ${ro}, not ${JSON.stringify(q)}`) }
  // Older takes can be changed like new ones, and the change is saved apart from the original.
  await button('Pause').click(); await T.seek(0.4); await T.turn('.syz-live', 10); assert.ok((await st()).spec.rotate); assert.notEqual((await st()).id, f.slice(0, -5)); await keep(`changed-${f.slice(0, 20)}`);
}
step(`${files.length} saved takes open, play as they did and can be changed`);
await p.goto('http://127.0.0.1:5180/'); await p.waitForTimeout(300);
if (only !== 'saved') for (const [i, sel] of ['.card', '.dialog', '.notice'].entries()) {
  const c = await animate(sel); await drag(c, u => ({ x: [220, -330, 0][i] * u, y: [0, 0, -100][i] * u })); await button('Next').click(); await drag(await mid(sel), u => { const q = i === 1 ? (u < 0.35 ? 0.5 * io(u / 0.35) : u < 0.6 ? 0.5 : 0.5 + 0.5 * io((u - 0.6) / 0.4)) : io(u); return { x: [-220, 330, 0][i] * q, y: [0, 0, 100][i] * q } }, 1400);
  for (const what of ['se', 'turn']) { await p.waitForFunction(() => { const t = (window as any).__syzygy.time; return t > 0 && t < 0.12 }); const h = await grip(what), m = await mid(sel); await drag(h, u => (what === 'turn' ? about(m, h, 15 * Math.sin(u * Math.PI * 3)) : { x: 45 * Math.sin(u * Math.PI * 2), y: 25 * Math.sin(u * Math.PI * 2) }), 900); assert.ok((await st()).spec[what === 'turn' ? 'rotate' : 'scale'], `${sel} ${what}: ${(await st()).note}`); await keep(`live-${sel}-${what}`) }
  for (const k of ['2', '3']) { await p.keyboard.press(k); await keep(`live-${sel}-version-${k}`) } if (i === 1) { await p.keyboard.press('p'); assert.ok((await st()).pauses); await keep(`live-${sel}-pauses`) }
  await button('More').click(); await p.getByRole('slider', { name: 'Speed' }).fill('0.9'); await keep(`live-${sel}-speed`); await p.getByRole('switch', { name: 'Fade in' }).click(); await keep(`live-${sel}-fade-in`); await p.getByRole('switch', { name: 'Fade out' }).click(); await keep(`live-${sel}-fades`); await button('Close').click();
}
if (only !== 'saved') step('size and angle changed live, with every version, a pause, speed and fades'); if (out) writeFileSync(out, JSON.stringify(made)); await T.done(`${made.length} animations made on the page`);
