// Finds the simplest animation that explains a movement.
import type { Bezier, Track } from './types.ts';
import { bezier, spring, trackAt } from './play.ts';

export type Keys = Extract<Track, { kind: 'keys' }>;

export const PRESETS: { name: string; ease: Bezier }[] = [
  { name: 'steady', ease: [0, 0, 1, 1] },
  { name: 'soft landing', ease: [0.5, 1, 0.89, 1] }, { name: 'soft landing', ease: [0.33, 1, 0.68, 1] }, { name: 'soft landing', ease: [0.16, 1, 0.3, 1] },
  { name: 'gathering speed', ease: [0.11, 0, 0.5, 0] }, { name: 'gathering speed', ease: [0.32, 0, 0.67, 0] }, { name: 'gathering speed', ease: [0.7, 0, 0.84, 0] },
  { name: 'slow at both ends', ease: [0.45, 0, 0.55, 1] }, { name: 'slow at both ends', ease: [0.65, 0, 0.35, 1] }, { name: 'slow at both ends', ease: [0.87, 0, 0.13, 1] },
  { name: 'quick start, soft landing', ease: [0.25, 0.1, 0.25, 1] }, { name: 'quick start, soft landing', ease: [0.4, 0, 0.2, 1] },
];
const N = 60;
const r2 = (v: number) => Math.round(v * 100) / 100, r05 = (v: number) => Math.round(v * 20) / 20;

/** Reads a series at `u` from 0 to 1. */
export const read = (v: number[], u: number) => { const p = Math.min(v.length - 1, Math.max(0, u * (v.length - 1))), i = Math.floor(p); return i >= v.length - 1 ? v[v.length - 1] : v[i] + (v[i + 1] - v[i]) * (p - i) };
export function gap(v: number[], f: (u: number) => number, size: number): number { let s = 0; for (let i = 0; i <= N; i++) s += (read(v, i / N) - f(i / N)) ** 2; return Math.sqrt(s / (N + 1)) / size }

/** Nelder-Mead: a small search that needs no derivatives. */
export function search(f: (p: number[]) => number, start: number[], step: number[], rounds = 160): { p: number[]; e: number } {
  let s = [start, ...start.map((_, i) => start.map((v, k) => (k === i ? v + step[i] : v)))].map(p => ({ p, e: f(p) })); const n = start.length;
  for (let r = 0; r < rounds; r++) {
    s.sort((a, b) => a.e - b.e); if (s[n].e - s[0].e < 1e-6) break;
    const c = start.map((_, k) => s.slice(0, n).reduce((a, q) => a + q.p[k], 0) / n), go = (m: number) => { const p = c.map((v, k) => v + m * (s[n].p[k] - v)); return { p, e: f(p) } };
    const a = go(-1);
    if (a.e < s[0].e) { const b = go(-2); s[n] = b.e < a.e ? b : a } else if (a.e < s[n - 1].e) s[n] = a;
    else { const b = go(0.5); if (b.e < s[n].e) s[n] = b; else s = s.map((q, i) => { if (!i) return q; const p = q.p.map((v, k) => (v + s[0].p[k]) / 2); return { p, e: f(p) } }) }
  }
  s.sort((a, b) => a.e - b.e); return s[0];
}

/** An easing for a stretch that goes one way. `simple` prefers a well-known curve. */
export function fitEase(v: number[], simple: boolean): { ease: Bezier; e: number } {
  const from = v[0], to = v[v.length - 1], d = to - from; if (Math.abs(d) < 1e-6) return { ease: [0, 0, 1, 1], e: 0 };
  const err = (b: Bezier) => gap(v, u => from + d * bezier(b, u), Math.abs(d));
  const named = PRESETS.map(p => ({ ease: p.ease, e: err(p.ease) })).sort((a, b) => a.e - b.e), best = named[0];
  if (simple && best.e < 0.035) return best;
  const cost = (p: number[]) => { const out = p.reduce((a, q, i) => a + Math.max(0, i % 2 ? Math.max(-0.7 - q, q - 1.7) : Math.max(-q, q - 1)), 0), c = [Math.min(1, Math.max(0, p[0])), p[1], Math.min(1, Math.max(0, p[2])), p[3]] as Bezier; return err(c) + out };
  const got = [best.ease, named[1].ease].map(s => search(cost, [...s], [0.1, 0.1, -0.1, -0.1])).sort((a, b) => a.e - b.e)[0];
  const round = simple ? r05 : r2, ease = got.p.map((q, i) => round(i % 2 ? Math.min(1.7, Math.max(-0.7, q)) : Math.min(1, Math.max(0, q))) + 0) as Bezier, e = err(ease);
  return simple && best.e < e + 0.02 ? best : { ease, e };
}

export function fitSpring(v: number[], sec: number, simple: boolean): { track: Track; e: number } {
  const from = v[0], to = v[v.length - 1], d = to - from, size = Math.abs(d), f = (p: number[]) => gap(v, u => from + d * spring(Math.min(0.9, Math.max(0, p[0])), Math.max(0.02, p[1]), u * sec), size) + Math.max(0, -p[0], p[0] - 0.9);
  let best = { p: [0.3, sec / 2], e: Infinity };
  for (const b of [0.2, 0.45, 0.65]) for (const m of [0.3, 0.55]) { const g = search(f, [b, sec * m], [0.1, sec * 0.1], 80); if (g.e < best.e) best = g }
  const bounce = Math.min(0.85, Math.max(0, simple ? r05(best.p[0]) : r2(best.p[0]))), visual = Math.max(0.02, r2(best.p[1])), track: Track = { kind: 'spring', from, to, bounce, visual };
  return { track, e: gap(v, u => trackAt(track, u * sec, sec), size) };
}

/** Places where the movement turns round, ignoring turns smaller than `lim`. Always includes both ends. */
export function turns(v: number[], lim: number): number[] {
  const out = [0]; let hi = 0, lo = 0, dir = 0;
  for (let i = 1; i < v.length; i++) {
    if (v[i] > v[hi]) hi = i; if (v[i] < v[lo]) lo = i;
    if (dir >= 0 && v[hi] - v[i] >= lim) { if (dir || v[hi] - v[0] >= lim) out.push(hi); dir = -1; lo = i; hi = i }
    else if (dir <= 0 && v[i] - v[lo] >= lim) { if (dir || v[0] - v[lo] >= lim) out.push(lo); dir = 1; hi = i; lo = i }
  }
  out.push(v.length - 1); return [...new Set(out)];
}

/** An easing that enters and leaves a stretch at given speeds (as a multiple of its average speed). Null leaves that end free. */
function fitFlow(v: number[], enter: number | null, leave: number | null): Bezier {
  const from = v[0], d = v[v.length - 1] - from, to01 = (q: number) => Math.min(1, Math.max(0.2, q)), y = (q: number) => Math.min(1.7, Math.max(-0.7, q));
  // A handle's slope is the speed there. If it would leave the allowed range, the handle gets shorter, so the slope stays right. It is never so short that the change of speed looks sudden.
  const arm = (x: number, slope: number) => { const k = Math.min(to01(x), slope > 0 ? 1.7 / slope : slope < 0 ? -0.7 / slope : 1); return [k, k * slope] };
  const make = (p: number[]): Bezier => { const a = enter === null ? [Math.min(1, Math.max(0, p[0])), y(p[1])] : arm(p[0], enter), b = leave === null ? [1 - Math.min(1, Math.max(0, p[2])), y(p[3])] : arm(1 - p[2], leave).map(q => 1 - q); return [a[0], a[1], b[0], b[1]] };
  const cost = (p: number[]) => gap(v, u => from + d * bezier(make(p), u), Math.abs(d)) + [p[0], p[2]].reduce((s, q) => s + Math.max(0, -q, q - 1), 0);
  const got = [[0.33, 0.33, 0.67, 0.67], [0.5, 0, 0.5, 1], [0.2, 0.6, 0.8, 0.4]].map(p => search(cost, [p[0], p[1], leave === null ? 1 - p[2] : p[2], p[3]], [0.1, 0.1, -0.1, -0.1])).sort((a, b) => a.e - b.e)[0];
  return make(got.p).map(q => Math.round(q * 1000) / 1000 + 0) as Bezier;
}

/** `flow` keeps the speed the same on both sides of every keyframe, so the pieces read as one movement. */
export function keys(v: number[], nodes: number[], simple: boolean, flow = false, fixed?: Map<number, number>): { track: Extract<Track, { kind: 'keys' }>; e: number } {
  const last = v.length - 1, size = Math.max(...v) - Math.min(...v) || 1, values = nodes.map(i => v[i]), times = nodes.map(i => (simple && !flow ? r05(i / last) : r2(i / last)));
  for (let i = 1; i < times.length; i++) if (times[i] <= times[i - 1]) times[i] = r2(times[i - 1] + 0.02);
  times[times.length - 1] = 1; for (let i = times.length - 2; i > 0; i--) if (times[i] >= times[i + 1]) times[i] = r2(times[i + 1] - 0.02);
  if (fixed) { // steps begin and end at the same moment in both directions
    nodes.forEach((i, q) => { times[q] = fixed.get(i) ?? times[q] }); const set = (q: number) => !q || q === times.length - 1 || fixed.has(nodes[q]);
    for (let q = 1, a = 0; q < times.length; q++) if (set(q)) { const room = Math.min(0.02, (times[q] - times[a]) / (q - a + 1)); for (let k = a + 1; k < q; k++) times[k] = Math.max(times[k], times[k - 1] + room); for (let k = q - 1; k > a; k--) times[k] = Math.round(Math.min(times[k], times[k + 1] - room) * 1000) / 1000; a = q }
  }
  const speed = nodes.map((i, q) => { if (!q || i === last) return null; const l = v[i] - v[nodes[q - 1]], r = v[nodes[q + 1]] - v[i], a = Math.max(0, i - 8), b = Math.min(last, i + 8), s = ((v[b] - v[a]) / (b - a)) * last; return l * r <= 0 || s * l <= 0 ? 0 : s });
  const eases = nodes.slice(1).map((b, i) => {
    const part = v.slice(nodes[i], b + 1), d = v[b] - v[nodes[i]]; if (Math.abs(d) < size * 0.03) return [0, 0, 1, 1] as Bezier; if (!flow) return fitEase(part, simple).ease;
    const rel = (q: number | null) => (q === null ? null : (q * (times[i + 1] - times[i])) / d); return fitFlow(part, rel(speed[i]), rel(speed[i + 1]));
  });
  const track = { kind: 'keys' as const, values, times, eases };
  return { track, e: gap(v, u => trackAt(track, u, 1), size) };
}

const UNITS = 1000, r3 = (v: number) => Math.round(v * 1000) / 1000 + 0;
/** Keyframes that follow any curve from 0 to 1 closely, at the right speed on both sides of each one. It goes exactly through `must`. */
export function curve(f: (u: number) => number, must: number[], lim: number, most = 14): Keys {
  const n = UNITS, v = Array.from({ length: n + 1 }, (_, i) => f(i / n)), up = (i: number) => (-3 * v[i] + 4 * v[i + 1] - v[i + 2]) / 2, down = (i: number) => (3 * v[i] - 4 * v[i - 1] + v[i - 2]) / 2, apart = 15;
  const nodes = [0, n]; const add = (i: number) => { if (nodes.every(q => Math.abs(q - i) >= apart)) nodes.push(i) }; must.forEach(u => add(Math.round(u * n))); turns(v, lim).forEach(add); nodes.sort((a, b) => a - b);
  const make = (): Keys => ({ kind: 'keys', values: nodes.map(i => r3(v[i])), times: nodes.map(i => i / n), eases: nodes.slice(1).map((b, q): Bezier => { const a = nodes[q], d = v[b] - v[a], w = (b - a) / 3; return Math.abs(d) < lim * 0.1 ? [0, 0, 1, 1] : [0.33, r2((up(a) * w * 0.99) / d) + 0, 0.67, r2(1 - (down(b) * w * 0.99) / d) + 0] }) });
  let k = make(); while (nodes.length < most) {
    let w = lim, at = -1; for (let i = 0; i <= n; i += 5) { const e = Math.abs(trackAt(k, i, n) - v[i]); if (e > w && nodes.every(q => Math.abs(q - i) >= apart)) { w = e; at = i } }
    if (at < 0) break; nodes.push(at); nodes.sort((a, b) => a - b); k = make();
  } return k;
}
