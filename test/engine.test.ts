// The understanding, checked on clean and shaky versions of simple movements, and on every take saved so far.
import assert from 'node:assert/strict'; import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import path from 'node:path';
import type { Sample, Spec } from '../src/engine/types.ts'; import { at, last, total } from '../src/engine/play.ts'; import { adjust, understand, type Reading } from '../src/engine/understand.ts'; import { found } from './hands.ts';

let seed = 5; const r = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 - 0.5 };
/** Moves along a path at 120 samples a second, with a hand that shakes by about a pixel and rests before and after. */
const act = (path: (u: number) => [number, number], ms: number, rest = 180): Sample[] => { const out: Sample[] = []; for (let t = 0; t <= ms + rest * 2; t += 1000 / 120) { const [x, y] = path(Math.min(1, Math.max(0, (t - rest) / ms))); out.push({ t, x: Math.round(x + r() * 1.6), y: Math.round(y + r() * 1.6) }) } const [x, y] = path(1); out.push({ t: ms + rest * 2 + 8, x, y }); return out };
const io = (u: number) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2), test = (name: string, path: (u: number) => [number, number], ms: number, kind: string, more?: (v: Reading['joined'], g: Reading) => void) => {
  const g = understand({ samples: act(path, ms), entrance: true }); assert.ok(g, name); assert.equal(!!g.kept, kind === 'pause', `${name}: pause switch`); const v = g.kept ?? g.joined; assert.equal(found(v.clean), kind, `${name}: ${JSON.stringify(v.clean)}`); more?.(v, g); console.log('ok', name) };

test('a wobbly straight slide stays straight', u => [-300 * (1 - io(u)), 5 * Math.sin(u * 3)], 900, 'easing', v => { for (let t = 0; t <= 1; t += 0.05) assert.equal(at(v.clean, t).y, 0) });
test('a deliberate arc stays curved', u => [-300 * (1 - io(u)), -110 * Math.sin(io(u) * Math.PI)], 1000, 'curve');
test('going past the end and back counts', u => [0, 260 * (1 - (u < 0.6 ? 1.14 * io(u / 0.6) : 1.14 - 0.14 * io((u - 0.6) / 0.4)))], 1000, 'spring');
test('pulling back first counts', u => [-300 + (u < 0.35 ? -45 * io(u / 0.35) : -45 + 345 * io((u - 0.35) / 0.65)), 0], 1200, 'windup');
test('a stop halfway counts', u => [-320 + (u < 0.35 ? 160 * io(u / 0.35) : u < 0.65 ? 160 : 160 + 160 * io((u - 0.65) / 0.35)), 0], 1700, 'pause');
test('a shake counts', u => [24 * Math.sin(u * Math.PI * 4), 0], 900, 'shake');
test('up and back counts as a hop', u => [0, -120 * Math.sin(u * Math.PI)], 800, 'hop');
{ const v = understand({ samples: act(u => [-300 * (1 - io(u)), 0], 1400), entrance: true })!.joined; assert.ok(v.snappy.duration < v.clean.duration / 2); const f = adjust(v.clean, 2, 0); assert.ok(Math.abs(f.duration - v.clean.duration / 2) < 0.01); assert.equal(last(adjust(v.clean, 1, 0.4).x), 0); console.log('ok slow acting, fast playing') }
assert.equal(understand({ samples: act(() => [0, 0], 300), entrance: true }), null); console.log('ok holding still is not a movement');

// Pauses. `stop` holds a movement still for a while at one point, slowing down before it and speeding up after it as a hand does.
const stop = (path: (u: number) => [number, number], at: number, share: number) => (u: number): [number, number] => { const a = at * (1 - share), b = a + share; return path(u < a ? at * (1 - (1 - u / a) ** 1.6) : u < b ? at : at + (1 - at) * ((u - b) / (1 - b)) ** 1.6) };
/** Speeds along an animation. It has to keep moving through the middle, without a sudden change. */
const flows = (s: Spec, name: string) => { const N = 200, T = s.duration, v = Array.from({ length: N }, (_, i) => { const a = at(s, (i / N) * T), b = at(s, ((i + 1) / N) * T); return [(b.x - a.x), (b.y - a.y)] }), sp = v.map(q => Math.hypot(...(q as [number, number]))), top = Math.max(...sp), up = sp.findIndex(q => q > top * 0.5), down = sp.length - 1 - [...sp].reverse().findIndex(q => q > top * 0.5);
  for (let i = up; i <= down; i++) assert.ok(sp[i] > top * 0.2, `${name}: nearly stops at ${i / 2}%`); for (let i = Math.max(up + 1, 6); i <= Math.min(down, N - 6); i++) assert.ok(Math.hypot(v[i][0] - v[i - 1][0], v[i][1] - v[i - 1][1]) < top * 0.25, `${name}: jolts at ${i / 2}%`) };
const straight = (u: number): [number, number] => [-320 * (1 - u), 0], bow = (u: number): [number, number] => [-320 * (1 - u), -110 * Math.sin(u * Math.PI)];
for (const [name, path, kind] of [['slide', straight, 'easing'], ['arc', bow, 'curve']] as const) for (const [word, share] of [['short accidental', 0.2], ['long deliberate', 0.45]] as const) for (const where of [0.3, 0.5, 0.65]) test(`${word} pause in a ${name} at ${where * 100}%`, stop(path, where, share), 1500, 'pause', (v, g) => {
  for (const k of ['clean', 'close', 'snappy'] as const) { assert.ok(!g.joined[k].features.includes('pause')); flows(g.joined[k], `${name} ${k}`); assert.deepEqual([at(g.joined[k], 0), at(g.joined[k], 9)], [at(v[k], 0), at(v[k], 9)]); assert.ok(g.joined[k].duration < v[k].duration) }
  assert.equal(found(g.joined.clean), kind); let rest = 0; for (let i = 0; i < 100; i++) { const a = at(v.clean, (i / 100) * v.clean.duration), b = at(v.clean, ((i + 1) / 100) * v.clean.duration); if (Math.hypot(a.x - b.x, a.y - b.y) < 0.1) rest++ } assert.ok(rest >= share * 100 * 0.6, `${name}: rests for ${rest}% of the time`) });
test('two pauses', u => stop(straight, 0.3, 0.2)(u < 0.6 ? u / 0.6 * 0.8 : u < 0.8 ? 0.8 : u), 2600, 'pause', (_, g) => flows(g.joined.clean, 'two pauses'));
// None of these is a pause: no switch, nothing removed.
for (const beats of [2, 3, 4]) for (const ms of [900, 1800, 2600]) test(`${beats * 2} beat shake in ${ms} ms`, u => [26 * Math.sin(u * Math.PI * beats * 2), 0], ms, 'shake');
const bounce = (u: number): [number, number] => [0, 260 * Math.exp(-4.5 * u) * Math.cos(u * 11)];
for (const ms of [900, 1600, 2400]) test(`bounce that settles in ${ms} ms`, bounce, ms, 'spring');
test('hop with a slow top', u => [0, -120 * Math.sin(u * Math.PI) ** 0.6], 1400, 'hop');
for (const ms of [900, 2500]) test(`long slow landing in ${ms} ms`, u => [-300 * (1 - u) ** 4, 0], ms, 'easing');
test('slow start', u => [-300 * (1 - u ** 4), 0], 2000, 'easing');

// Saved takes: compared with how they were read last time. Run with "keep" to accept the current readings.
const dir = path.join(import.meta.dirname, '../.syzygy'), takes = path.join(dir, 'takes'), book = path.join(dir, 'readings.json'), old: Record<string, string> = existsSync(book) ? JSON.parse(readFileSync(book, 'utf8')) : {}, now: Record<string, string> = {}; let changed = 0;
for (const f of existsSync(takes) ? readdirSync(takes).filter(f => f.endsWith('.json')).sort() : []) { const t = JSON.parse(readFileSync(path.join(takes, f), 'utf8')), g = t.take && understand(t.take) as Reading | null, say = (v: Reading['joined']) => `${found(v.clean)}, ${total(v.clean).toFixed(2)} s, ${v.clean.x.kind}/${v.clean.y.kind}`; now[f] = g ? say(g.joined) + (g.kept ? `; pauses on: ${say(g.kept)}` : '') : 'nothing'; if (old[f] && old[f] !== now[f]) changed++; console.log(`${old[f] && old[f] !== now[f] ? 'CHANGED' : 'take'} ${f}${t.wrong ? ' (marked "not what I meant")' : ''}: ${old[f] && old[f] !== now[f] ? old[f] + ' -> ' : ''}${now[f]}`) }
if (process.argv[2] === 'keep') writeFileSync(book, JSON.stringify(now, null, 1)); console.log(`${Object.keys(now).length} saved takes, ${changed} read differently than before.`);
