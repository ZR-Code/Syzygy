// Runs the exported Motion and CSS code in a real browser and compares positions over time with the preview.
import { build } from 'esbuild'; import { chromium } from 'playwright'; import { execFileSync } from 'node:child_process'; import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'; import path from 'node:path';
import { make, KINDS } from './hands.ts'; import type { Spec } from '../src/engine/types.ts'; import { at, last, total } from '../src/engine/play.ts'; import { adjust, understand } from '../src/engine/understand.ts'; import { toCss, toMotion } from '../src/engine/export.ts';
const root = path.join(import.meta.dirname, '..'), rng = (s: number) => () => { s = (s * 48271) % 2147483647; return s / 2147483647 }, r = rng(4242), cases: { id: string; spec: Spec }[] = [];
for (const kind of KINDS) for (let i = 0; i < 2; i++) { const c = make(kind, r), v = understand(c)!; for (const k of ['clean', 'close', 'snappy'] as const) cases.push({ id: `${kind}${i}-${k}`, spec: v[k] }); cases.push({ id: `${kind}${i}-sliders`, spec: adjust(v.clean, 1.7, 0.35) }) }
const saved = path.join(root, '.syzygy/takes'); try { for (const f of readdirSync(saved).slice(0, 12)) { const t = JSON.parse(readFileSync(path.join(saved, f), 'utf8')), v = understand(t.take); if (v) cases.push({ id: `take-${f.slice(0, 20)}`, spec: adjust(v[t.version as 'clean'], t.speed, t.bounce) }) } } catch { /* no takes yet */ }

const dir = mkdtempSync(path.join(root, 'tmp-export-')); let failed = 0;
try {
  cases.forEach((c, i) => writeFileSync(path.join(dir, `m${i}.tsx`), toMotion(c.spec, `Box ${i}`)));
  writeFileSync(path.join(dir, 'main.tsx'), cases.map((_, i) => `import { Box${i}Motion } from './m${i}.tsx';`).join('\n') + `\nimport { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';\nconst all = [${cases.map((_, i) => `Box${i}Motion`).join(',')}]; (window as any).mount = (from: number, to: number) => { const r = createRoot(document.getElementById('m')!); (window as any).r?.unmount(); (window as any).r = r; flushSync(() => r.render(all.slice(from, to).map((C, i) => <C key={from + i} className="b" data-i={from + i} />))) };`);
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ extends: '../tsconfig.json', include: ['./*.tsx'] }));
  execFileSync(path.join(root, 'node_modules/.bin/tsc'), ['-p', dir], { stdio: 'inherit' }); // the exported code has to be valid TypeScript
  const js = (await build({ entryPoints: [path.join(dir, 'main.tsx')], bundle: true, write: false, format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' } })).outputFiles[0].text;
  const html = `<style>.b{position:absolute;left:600px;top:500px;width:40px;height:40px}</style><style id="c">${cases.map((c, i) => toCss(c.spec, `Box ${i}`)).join('\n')}</style><div id="m"></div><div id="s"></div>`;
  const b = await chromium.launch(), worst = { css: { px: 0, id: '' }, motion: { px: 0, id: '' } }, note = (k: 'css' | 'motion', px: number, id: string) => { if (px > worst[k].px) worst[k] = { px, id } };
  const open = async (reducedMotion: 'reduce' | 'no-preference') => { const p = await (await b.newContext({ reducedMotion, viewport: { width: 1300, height: 1000 } })).newPage(); await p.setContent(html); await p.addScriptTag({ content: js }); return p };
  const where = `(e => { const r = e.getBoundingClientRect(); return [r.x - 600, r.y - 500] })`, p = await open('no-preference');

  // CSS: stopped at exact moments. A spring ends when it settles, so later moments show the end.
  const times = Array.from({ length: 41 }, (_, i) => i / 40);
  const css: [number, number][][] = await p.evaluate(`(() => { const T = ${JSON.stringify(cases.map(c => total(c.spec)))}, out = []; T.forEach((t, i) => { const e = document.createElement('div'); e.className = 'b box-' + i; document.getElementById('s').append(e); const a = e.getAnimations(); a.forEach(x => x.pause()); out.push(${JSON.stringify(times)}.map(u => { a.forEach(x => x.currentTime = u * t * 1000); return ${where}(e) })); e.remove() }); return out })()`);
  cases.forEach((c, i) => css[i].forEach(([x, y], k) => { const q = at(c.spec, times[k] * total(c.spec)); note('css', Math.hypot(x - q.x, y - q.y), c.id) }));

  // Motion, at exact moments too. Where it hands the movement to the browser, that animation is stopped and moved by hand. Where Motion moves the element itself, the page gets a clock that only advances when told.
  const seek: ([number, number][] | null)[] = await p.evaluate(`new Promise(done => { mount(0, ${cases.length}); const T = ${JSON.stringify(cases.map(c => total(c.spec)))}; requestAnimationFrame(() => requestAnimationFrame(() => done([...document.querySelectorAll('#m .b')].map((e, i) => { const a = e.getAnimations(); if (!a.length) return null; a.forEach(x => x.pause()); return ${JSON.stringify(times)}.map(u => { a.forEach(x => x.currentTime = Math.min(u * T[i] * 1000, x.effect.getComputedTiming().endTime)); return ${where}(e) }) })))) })`);
  const w = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); await w.addInitScript(`(() => { let now = 1000, q = []; performance.now = () => now; window.requestAnimationFrame = f => q.push(f); window.cancelAnimationFrame = i => { q[i - 1] = () => {} }; window.step = ms => { now += ms; const r = q; q = []; r.forEach(f => f(now)) } })()`); await w.goto('about:blank'); await w.setContent(html); await w.addScriptTag({ content: js });
  const longest = Math.max(...cases.map((c, i) => (seek[i] ? 0 : total(c.spec)))), stepped: [number, number][][] = await w.evaluate(`(async () => { mount(0, ${cases.length}); await 0; const el = [...document.querySelectorAll('#m .b')], out = [el.map(${where})]; for (let t = 0; t < ${longest * 1000 + 60}; t += 8) { step(8); await 0; out.push(el.map(${where})) } return out })()`);
  let native = 0; cases.forEach((c, i) => {
    const s = seek[i]; if (s) { native++; s.forEach(([x, y], k) => { const q = at(c.spec, times[k] * total(c.spec)); note('motion', Math.hypot(x - q.x, y - q.y), c.id) }); return }
    let best = Infinity; for (let lag = 0; lag <= 4; lag++) best = Math.min(best, Math.max(...stepped.map((f, k) => { const q = at(c.spec, Math.max(0, k - lag) * 0.008); return Math.hypot(f[i][0] - q.x, f[i][1] - q.y) }))); note('motion', best, c.id); // it may start a frame or two after mounting
  });

  // Reduced motion: nothing moves, and everything is at its end position from the first frame.
  const q = await open('reduce'); let still = 0;
  const calm: { m: [number, number][][]; c: [number, number][] } = await q.evaluate(`new Promise(done => { mount(0, ${cases.length}); const el = [...document.querySelectorAll('#m .b')], m = []; const c = ${JSON.stringify(cases.map((_, i) => i))}.map(i => { const e = document.createElement('div'); e.className = 'b box-' + i; document.getElementById('s').append(e); const r = e.getAnimations().length ? [9999, 0] : ${where}(e); e.remove(); return r }); let n = 0; const go = () => requestAnimationFrame(() => { m.push(el.map(${where})); ++n > 12 ? done({ m, c }) : go() }); go() })`);
  cases.forEach((c, i) => { const e = { x: last(c.spec.x), y: last(c.spec.y) }; if ([calm.c[i], ...calm.m.map(f => f[i])].every(([x, y]) => Math.hypot(x - e.x, y - e.y) < 0.6)) still++; else console.log('moves with reduced motion:', c.id) });
  await b.close();
  console.log(`${cases.length} animations (Motion hands ${native} to the browser, moves ${cases.length - native} itself). Largest distance from the preview: CSS ${worst.css.px.toFixed(2)} px (${worst.css.id}), Motion ${worst.motion.px.toFixed(2)} px (${worst.motion.id}). Reduced motion respected: ${still}/${cases.length} in both.`);
  if (worst.css.px > 2 || worst.motion.px > 2 || still < cases.length) failed = 1;
} finally { rmSync(dir, { recursive: true, force: true }) }
process.exit(failed);
