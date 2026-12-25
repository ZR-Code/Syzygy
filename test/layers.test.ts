// Size, rotation and fades: what is understood, and whether every layer stays lined up with the movement.
import assert from 'node:assert/strict'; import { existsSync, readdirSync, readFileSync } from 'node:fs'; import path from 'node:path';
import type { Part, Spec } from '../src/engine/types.ts'; import { first, last, pose, partEnd } from '../src/engine/play.ts'; import { adjust, understand, describe, type Reading } from '../src/engine/understand.ts';
import { compose, layer, place, rebase, span, type LayerId, type LayerTake } from '../src/engine/layers.ts'; import { perform, ramp, slide, io, clamp } from './perform.ts';
const move = understand({ samples: slide({ x: -300, y: 0 }, 1800), entrance: true })!, rested = understand({ samples: slide({ x: -300, y: 0 }, 2600, [0.35, 0.65]), entrance: true })!; assert.ok(rested.kept);
const ok = (s: string) => console.log('ok', s), values = (p: Part) => (p.track.kind === 'keys' ? p.track.values : [p.track.from, p.track.to]);
const mix = (g: Reading, l: { scale?: LayerTake; rotate?: LayerTake }, kept = false, version: 'clean' | 'close' | 'snappy' = 'clean', speed = 1, more = {}): Spec => { const v = (kept && g.kept) || g.joined, simple = version !== 'close'; return compose(adjust(v[version], speed, null), span(g.clock, kept) / 1000, { move: true, fadeIn: false, fadeOut: false, scale: l.scale && layer('scale', l.scale, g.clock, kept, simple), rotate: l.rotate && layer('rotate', l.rotate, g.clock, kept, simple), ...more }) };

// What it makes of a performance, for several hands.
for (const seed of [3, 11, 29, 71]) {
  const read = (id: LayerId, f: (u: number) => number, until?: number, late = 0) => { const p = layer(id, perform(id, move.clock, false, f, until, seed, late), move.clock, false, true); assert.ok(p); return p }, T = move.clock.joined / 1000;
  let p = read('scale', ramp(0.6, 1, 0, 1), 1.05, 90); assert.deepEqual([values(p), p.track.kind, p.delay], [[0.6, 1], 'ease', 0]); assert.ok(Math.abs(partEnd(p) - T) < 0.01, 'grows along with the whole movement');
  p = read('scale', u => 1 + 0.15 * Math.sin(Math.PI * clamp((u - 0.7) / 0.3)), 1.1); assert.equal(values(p).length, 3); assert.deepEqual([values(p)[0], values(p)[2]], [1, 1]); assert.ok(Math.abs(values(p)[1] - 1.15) < 0.025); assert.ok(p.delay > T * 0.55, 'a pop at the landing begins there');
  p = read('scale', u => (u < 0.35 ? ramp(1, 1.4, 0.05, 0.3)(u) : ramp(1.4, 1, 0.75, 0.98)(u))); assert.deepEqual(values(p), [1, 1.4, 1.4, 1], 'a size that is held stays held');
  p = read('scale', u => 1 - 0.8 * Math.exp(-5 * clamp(u)) * Math.cos(clamp(u) * 14), 1.1); assert.equal(p.track.kind, 'spring'); assert.equal(last(p.track), 1);
  p = read('rotate', ramp(-90, 0, 0, 0.95), 1.05, 90); assert.deepEqual([values(p), p.delay], [[-90, 0], 0]);
  p = read('rotate', ramp(0, 357, 0, 1)); assert.deepEqual(values(p), [0, 360], 'nearly a full turn is a full turn');
  p = read('rotate', ramp(0, 12, 0.4, 0.8)); assert.ok(Math.abs(last(p.track) - 12) <= 1 && first(p.track) === 0 && p.delay > T * 0.3);
  p = read('rotate', u => 14 * Math.sin(clamp(u) * Math.PI * 6)); assert.ok(values(p).length >= 6, 'a wobble keeps its beats');
}
assert.equal(layer('scale', perform('scale', move.clock, false, () => 1), move.clock, false, true), null); ok('sizes and turns from four unsteady hands');

// Lined up: at each moment the layer must be as far along as it was when it was recorded, wherever the movement is.
const L = rested.clock, S = (kept: boolean) => span(L, kept), linked = (kept: boolean) => { const v = kept ? rested.kept!.close : rested.joined.close; return (u: number) => 0.5 + 0.5 * (1 + pose(v, clamp(u) * v.duration).x / 300) };
/** Largest difference between how far the size is and how far the movement is, when one was performed to follow the other. */
const apart = (s: Spec) => { let w = 0; for (let i = 0; i <= 200; i++) { const p = pose(s, (i / 200) * s.duration); w = Math.max(w, Math.abs((p.scale - 0.5) * 2 - (1 + p.x / 300))) } return w };
for (const made of [false, true]) { const scale = perform('scale', L, made, linked(made), 1.05); let worst = 0;
  for (const kept of [false, true]) for (const v of ['clean', 'close', 'snappy'] as const) for (const speed of [0.5, 1, 3]) { const s = mix(rested, { scale }, kept, v, speed), w = apart(s); worst = Math.max(worst, w); assert.ok(w < 0.12, `recorded with pauses ${made ? 'on' : 'off'}, played ${kept ? 'on' : 'off'} ${v} x${speed}: ${(w * 100).toFixed(0)}% apart`) }
  ok(`a size that follows the movement still does with pauses on and off, in every version and speed (recorded with pauses ${made ? 'on' : 'off'}, at most ${(worst * 100).toFixed(1)}% apart)`); }
{ // Recorded without the pause, played with it, then without: the same again.
  const l = perform('scale', L, false, ramp(0.5, 1, 0.1, 0.9)), a = place(L, false, l.samples); a.forEach((s, i) => assert.ok(Math.abs(s.t - (i * 1000) / 120) < 4.5, 'turning pauses on and off again changes nothing'));
  // Something done during the pause doesn't turn into a jump without it.
  const pulse = perform('rotate', L, true, u => 40 * Math.sin(Math.PI * clamp((u - 0.38) / 0.24)), 1), q = place(L, false, pulse.samples); for (let i = 1; i < q.length; i++) { assert.ok(q[i].t >= q[i - 1].t - 1e-6, 'time only goes forward'); }
  const p = layer('rotate', pulse, L, false, false)!; assert.ok(p.duration >= 0.18 && Math.max(...values(p)) >= 34, JSON.stringify(p)); const mid = p.delay + p.duration / 2, x = pose(rested.joined.close, mid).x; assert.ok(Math.abs(x + 150) < 45, `it still happens where the pause was: ${x}`); ok('switching pauses back and forth, and moving during a pause') }
{ // Redoing the movement at another pace keeps the layers at the same share of it.
  const l = perform('scale', L, false, ramp(0.5, 1, 0.2, 0.8)), n = rebase(l, L, false, move.clock), a = layer('scale', l, L, false, false)!, b = layer('scale', n, move.clock, false, false)!; assert.ok(Math.abs(a.delay / S(false) - b.delay / move.clock.joined) * 1000 < 0.03 && Math.abs(partEnd(a) / S(false) - partEnd(b) / move.clock.joined) * 1000 < 0.03); ok('a new take of the movement keeps the layers') }
{ // Fades.
  const at = (s: Spec, u: number) => pose(s, u * s.duration).opacity, one = mix(move, {}, false, 'clean', 1, { fadeIn: true }), out = mix(move, {}, false, 'clean', 1, { fadeOut: true }), both = mix(move, {}, false, 'snappy', 2, { fadeIn: true, fadeOut: true });
  assert.deepEqual([at(one, 0), at(one, 0.5), at(one, 1)], [0, 1, 1]); assert.deepEqual([at(out, 0), at(out, 0.5), at(out, 1)], [1, 1, 0]); assert.deepEqual([at(both, 0), at(both, 0.5), at(both, 1)], [0, 1, 0]);
  const late = mix(move, { scale: perform('scale', move.clock, false, ramp(1, 0.5, 1.1, 1.5), 1.6) }, false, 'clean', 1, { fadeOut: true }); assert.ok(pose(late, late.duration).opacity > 0.5, 'fades out at the very end, not before a late layer'); assert.equal(pose(late, 99).opacity, 0); ok('fades') }
{ const s = mix(move, { scale: perform('scale', move.clock, false, ramp(0.6, 1, 0, 1)), rotate: perform('rotate', move.clock, false, ramp(-90, 0, 0, 1)) }, false, 'clean', 1, { fadeIn: true }), t = describe(s, 'The card'); console.log('  ', t); assert.match(t, /left.*grows from 60% to its normal size, turns 90° clockwise and fades in\.$/);
  const still = mix(move, { scale: perform('scale', move.clock, false, ramp(0.6, 1, 0, 1)) }, false, 'clean', 1, { move: false }); assert.equal(pose(still, 0).x, 0); assert.match(describe(still, 'The card'), /stays in place/); ok('one plain sentence') }
{ // The same on every saved take: a size recorded to follow the movement still follows it after switching pauses.
  const dir = path.join(import.meta.dirname, '../.syzygy/takes'); let n = 0, worst = 0;
  for (const f of existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json')) : []) { const g = understand(JSON.parse(readFileSync(path.join(dir, f), 'utf8')).take); if (!g?.kept) continue; n++;
    const follow = (v: Spec) => { const a = pose(v, 0), p = Array.from({ length: 201 }, (_, i) => pose(v, (i / 200) * v.duration)), m = Math.max(...p.map(q => Math.hypot(q.x - a.x, q.y - a.y))); return (u: number) => { const q = pose(v, clamp(u) * v.duration); return 1 + Math.hypot(q.x - a.x, q.y - a.y) / m } };
    for (const made of [false, true]) { const l = perform('scale', g.clock, made, follow((made ? g.kept : g.joined).close), 1.05); for (const kept of [false, true]) { const s = mix(g, { scale: l }, kept, 'close'), want = follow((kept ? g.kept : g.joined).close); let w = 0; for (let i = 0; i <= 200; i++) w += (pose(s, (i / 200) * s.duration).scale - want(i / 200)) ** 2; w = Math.sqrt(w / 201); worst = Math.max(worst, w); console.log(`   ${f.slice(0, 20)} recorded ${made ? 'on' : 'off'}, played ${kept ? 'on' : 'off'}: ${(w * 100).toFixed(1)}% apart`); assert.ok(w < 0.12) } } }
  ok(`${n} saved takes with pauses, at most ${(worst * 100).toFixed(1)}% apart`) }
assert.ok(io(0.5) === 0.5);
