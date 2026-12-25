// Performs size and rotation layers with an unsteady hand, for the tests.
import type { Point, Sample } from '../src/engine/types.ts'; import { record, lands, span, toPull, type LayerId, type LayerTake } from '../src/engine/layers.ts'; import type { Clock } from '../src/engine/understand.ts';
export const io = (u: number) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2), clamp = (u: number) => Math.min(1, Math.max(0, u));
/** From `a` to `b` between two moments (shares of the movement on screen). */
export const ramp = (a: number, b: number, from: number, to: number) => (u: number) => a + (b - a) * io(clamp((u - from) / (to - from)));
export function shaky(seed: number) { let s = seed; return () => { s = (s * 48271) % 2147483647; return s / 2147483647 - 0.5 } }
/** `value` gives the size or the degrees at a share of the movement. The hand stays down until `until`. */
export function perform(id: LayerId, c: Clock, kept: boolean, value: (u: number) => number, until = 1.05, seed = 7, late = 0): LayerTake {
  const T = span(c, kept), r = shaky(seed), s: { t: number; v: number }[] = []; for (let t = 0; t <= T * until; t += 1000 / 120) s.push({ t, v: toPull(id, value((t - late) / T)) + (t ? Math.round(r() * 1.6) : 0) });
  return { samples: record(c, kept, s), end: lands(id, s.map(q => q.v)) };
}
/** A movement, with a rest halfway if asked. */
export function slide(from: Point, ms: number, rest: [number, number] | null = null, path?: (u: number) => Point): Sample[] {
  const r = shaky(5), out: Sample[] = [], p = path ?? ((u: number) => ({ x: from.x * (1 - u), y: from.y * (1 - u) })), at = (u: number) => (rest ? (u < rest[0] ? 0.5 * io(u / rest[0]) : u < rest[1] ? 0.5 : 0.5 + 0.5 * io((u - rest[1]) / (1 - rest[1]))) : io(u));
  for (let t = 0; t <= ms + 360; t += 1000 / 120) { const q = p(at(clamp((t - 180) / ms))); out.push({ t, x: Math.round(q.x + r() * 1.6), y: Math.round(q.y + r() * 1.6) }) } out.push({ t: ms + 368, ...p(1) }); return out;
}
