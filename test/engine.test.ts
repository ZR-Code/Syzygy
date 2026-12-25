// The understanding, checked on clean and shaky versions of simple movements, and on every take saved so far.
import assert from 'node:assert/strict'; import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import path from 'node:path';
import type { Sample } from '../src/engine/types.ts'; import { at, last, total } from '../src/engine/play.ts'; import { adjust, understand } from '../src/engine/understand.ts'; import { found } from './hands.ts';

let seed = 5; const r = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 - 0.5 };
/** Moves along a path at 120 samples a second, with a hand that shakes by about a pixel and rests before and after. */
const act = (path: (u: number) => [number, number], ms: number, rest = 180): Sample[] => { const out: Sample[] = []; for (let t = 0; t <= ms + rest * 2; t += 1000 / 120) { const [x, y] = path(Math.min(1, Math.max(0, (t - rest) / ms))); out.push({ t, x: Math.round(x + r() * 1.6), y: Math.round(y + r() * 1.6) }) } const [x, y] = path(1); out.push({ t: ms + rest * 2 + 8, x, y }); return out };
const io = (u: number) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2), test = (name: string, path: (u: number) => [number, number], ms: number, kind: string, more?: (v: NonNullable<ReturnType<typeof understand>>) => void) => {
  const v = understand({ samples: act(path, ms), entrance: true }); assert.ok(v, name); assert.equal(found(v.clean), kind, `${name}: ${JSON.stringify(v.clean)}`); more?.(v); console.log('ok', name) };

test('a wobbly straight slide stays straight', u => [-300 * (1 - io(u)), 5 * Math.sin(u * 3)], 900, 'easing', v => { for (let t = 0; t <= 1; t += 0.05) assert.equal(at(v.clean, t).y, 0) });
test('a deliberate arc stays curved', u => [-300 * (1 - io(u)), -110 * Math.sin(io(u) * Math.PI)], 1000, 'curve');
test('going past the end and back counts', u => [0, 260 * (1 - (u < 0.6 ? 1.14 * io(u / 0.6) : 1.14 - 0.14 * io((u - 0.6) / 0.4)))], 1000, 'spring');
test('pulling back first counts', u => [-300 + (u < 0.35 ? -45 * io(u / 0.35) : -45 + 345 * io((u - 0.35) / 0.65)), 0], 1200, 'windup');
test('a stop halfway counts', u => [-320 + (u < 0.35 ? 160 * io(u / 0.35) : u < 0.65 ? 160 : 160 + 160 * io((u - 0.65) / 0.35)), 0], 1700, 'pause');
test('a shake counts', u => [24 * Math.sin(u * Math.PI * 4), 0], 900, 'shake');
test('up and back counts as a hop', u => [0, -120 * Math.sin(u * Math.PI)], 800, 'hop');
{ const v = understand({ samples: act(u => [-300 * (1 - io(u)), 0], 1400), entrance: true })!; assert.ok(v.snappy.duration < v.clean.duration / 2); const f = adjust(v.clean, 2, 0); assert.ok(Math.abs(f.duration - v.clean.duration / 2) < 0.01); assert.equal(last(adjust(v.clean, 1, 0.4).x), 0); console.log('ok slow acting, fast playing') }
assert.equal(understand({ samples: act(() => [0, 0], 300), entrance: true }), null); console.log('ok holding still is not a movement');

// Saved takes: every one has to be understood the way it was when it was marked right. Run with "keep" to accept the current readings.
const dir = path.join(import.meta.dirname, '../.syzygy'), takes = path.join(dir, 'takes'), book = path.join(dir, 'readings.json'), old: Record<string, string> = existsSync(book) ? JSON.parse(readFileSync(book, 'utf8')) : {}, now: Record<string, string> = {}; let changed = 0;
for (const f of existsSync(takes) ? readdirSync(takes).filter(f => f.endsWith('.json')).sort() : []) { const t = JSON.parse(readFileSync(path.join(takes, f), 'utf8')), v = t.take && understand(t.take); now[f] = v ? `${found(v.clean)}, ${total(v.clean).toFixed(2)} s, ${v.clean.x.kind}/${v.clean.y.kind}` : 'nothing'; if (old[f] && old[f] !== now[f]) changed++; console.log(`${old[f] && old[f] !== now[f] ? 'CHANGED' : 'take'} ${f}${t.wrong ? ' (marked "not what I meant")' : ''}: ${old[f] && old[f] !== now[f] ? old[f] + ' -> ' : ''}${now[f]}`) }
if (process.argv[2] === 'keep') writeFileSync(book, JSON.stringify(now, null, 1)); console.log(`${Object.keys(now).length} saved takes, ${changed} read differently than before.`);
