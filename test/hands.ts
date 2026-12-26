// Turns known animations into imperfect hand movements and checks what Syzygy makes of them.
// node test/hands.ts tune          60 cases for tuning
// node test/hands.ts unseen        30 other cases. Run once. The result stays on this computer, in .syzygy.
// node test/hands.ts again         the same 30 later on, to see that nothing got worse. They are no longer unseen.
// node test/hands.ts stalls [n]    movements with an accidental pause in them. It has to go away when pauses are off.
import { writeFileSync, existsSync, mkdirSync } from 'node:fs';
import type { Sample, Spec, Track, Bezier, Point } from '../src/engine/types.ts';
import { at, total } from '../src/engine/play.ts';
import { understand } from '../src/engine/understand.ts';

const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
type Kind = 'easing' | 'curve' | 'spring' | 'windup' | 'pause' | 'shake' | 'hop';
export const KINDS: Kind[] = ['easing', 'curve', 'spring', 'windup', 'pause', 'shake', 'hop'];
const OUT: Bezier = [0.33, 1, 0.68, 1], IN: Bezier = [0.32, 0, 0.67, 0], BOTH: Bezier = [0.65, 0, 0.35, 1], LIN: Bezier = [0, 0, 1, 1], SINE: Bezier = [0.45, 0, 0.55, 1];
export type Case = { kind: Kind; spec: Spec; ease?: string; samples: Sample[]; entrance: boolean };

export function make(kind: Kind, r: () => number, stall = false): Case {
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)], num = (a: number, b: number) => a + (b - a) * r(), entrance = kind !== 'shake' && kind !== 'hop' ? r() < 0.75 : true;
  const d = num(80, 420), ang = pick([0, Math.PI / 2, Math.PI, -Math.PI / 2, num(-3, 3)]), away = { x: Math.round(Math.cos(ang) * d), y: Math.round(Math.sin(ang) * d) }, zero = { x: 0, y: 0 };
  const [a, b]: Point[] = entrance ? [away, zero] : [zero, away]; let duration = num(0.25, 0.7), ease: string | undefined, x: Track, y: Track, straight = true;
  const both = (f: (from: number, to: number) => Track) => { x = f(a.x, b.x); y = f(a.y, b.y) }, features: Spec['features'] = [];
  const along = (p: number[], times: number[], eases: Bezier[]) => both((from, to) => ({ kind: 'keys', values: p.map(q => from + (to - from) * q), times, eases }));
  if (kind === 'easing') { ease = pick(['out', 'in', 'both', 'steady']); both((from, to) => ({ kind: 'ease', from, to, ease: { out: OUT, in: IN, both: BOTH, steady: LIN }[ease!]! })) }
  else if (kind === 'spring') { const bounce = num(0.3, 0.65); both((from, to) => ({ kind: 'spring', from, to, bounce, visual: duration * 0.6 })) }
  else if (kind === 'curve') {
    straight = false; const bow = num(0.22, 0.5) * d * pick([1, -1]), nx = -Math.sin(ang) * bow, ny = Math.cos(ang) * bow, e = pick([OUT, BOTH]), n = 24, t = Array.from({ length: n + 1 }, (_, i) => i / n);
    const path = (p: number) => ({ x: a.x + (b.x - a.x) * p + nx * 4 * p * (1 - p), y: a.y + (b.y - a.y) * p + ny * 4 * p * (1 - p) }), pts = t.map(u => path(trackEase(e, u)));
    x = { kind: 'keys', values: pts.map(p => p.x), times: t, eases: t.slice(1).map(() => LIN) }; y = { kind: 'keys', values: pts.map(p => p.y), times: t, eases: t.slice(1).map(() => LIN) };
  } else if (kind === 'windup') { duration += 0.2; along([0, -num(0.12, 0.3), 1], [0, num(0.3, 0.4), 1], [BOTH, OUT]) }
  else if (kind === 'pause') { duration += 0.4; const s = num(0.28, 0.36), e = s + num(0.22, 0.34), p = num(0.35, 0.65); along([0, p, p, 1], [0, s, e, 1], [BOTH, LIN, BOTH]) }
  else if (kind === 'shake') { duration = num(0.35, 0.6); const n = pick([3, 4, 5, 6]), s = num(14, 34), fade = pick([1, 0.75]), v = [0, ...Array.from({ length: n }, (_, i) => (i % 2 ? -1 : 1) * s * fade ** i), 0], t = [0, ...Array.from({ length: n }, (_, i) => (i + 0.5) / n), 1], h = r() < 0.8; const k: Track = { kind: 'keys', values: v, times: t, eases: v.slice(1).map(() => SINE) }, z: Track = { kind: 'ease', from: 0, to: 0, ease: LIN }; x = h ? k : z; y = h ? z : k }
  else { const h = -num(30, 120); x = { kind: 'ease', from: 0, to: 0, ease: LIN }; y = { kind: 'keys', values: [0, h, 0], times: [0, 0.5, 1], eases: [OUT, IN] } }
  const spec: Spec = { duration, x: x!, y: y!, straight, features };
  return { kind, spec, ease, entrance, samples: hand(spec, r, kind, stall ? { at: { easing: num(0.3, 0.65), curve: num(0.3, 0.65), windup: num(0.5, 0.6), spring: num(0.15, 0.25) }[kind as 'easing'] ?? 0.5, ms: num(250, 1100) } : null) };
}
import { bezier } from '../src/engine/play.ts';
function trackEase(e: Bezier, u: number) { return bezier(e, u) }

/** Slow, uneven, shaky, hesitant, and rounded to what a mouse reports. */
export function hand(spec: Spec, r: () => number, kind: Kind, stall: { at: number; ms: number } | null = null): Sample[] {
  const num = (a: number, b: number) => a + (b - a) * r(), T = total(spec) * 1000, slow = kind === 'shake' ? num(1.4, 2.6) : num(1.4, 3.4), before = num(60, 500), after = num(40, 450), len = T * slow;
  const w1 = num(-0.09, 0.09), w2 = num(-0.05, 0.05), f1 = num(0, 6.28), size = Math.hypot(...(['x', 'y'] as const).map(k => { const v = Array.from({ length: 40 }, (_, i) => at(spec, (i / 39) * T / 1000)[k]); return Math.max(...v) - Math.min(...v) }));
  const warp = (u: number) => u + w1 * Math.sin(Math.PI * u) + w2 * Math.sin(2 * Math.PI * u), shakeSize = num(0.4, 1.4), hz = num(8, 12), drift = size * num(0.004, 0.02), dph = num(0, 6.28), miss = { x: num(-1, 1) * Math.min(6, size * 0.02), y: num(-1, 1) * Math.min(6, size * 0.02) };
  // The hand can't follow sudden changes of speed.
  const lag = num(18, 42), held = (ms: number) => { if (!stall) return ms; const a = before + len * stall.at; return ms < a ? ms : Math.max(a, ms - stall.ms) }, raw = (ms: number) => { const u = Math.min(1, Math.max(0, (held(ms) - before) / len)), p = at(spec, (warp(u) * T) / 1000); return { x: p.x + miss.x * u, y: p.y + miss.y * u } };
  const follow = (ms: number) => { let x = 0, y = 0, n = 0; for (let k = -3; k <= 3; k++) { const g = Math.exp(-(k * k) / 2), p = raw(ms + k * lag * 0.8); x += p.x * g; y += p.y * g; n += g } return { x: x / n, y: y / n } };
  const out: Sample[] = [], rate = num(2, 14); let t = 0, last = { x: NaN, y: NaN };
  while (t < before + len + after + (stall?.ms ?? 0)) {
    const p = follow(t), live = Math.min(1, Math.max(0, (t - before + 80) / 160)), s = shakeSize * (0.35 + 0.65 * live), a = (t / 1000) * hz * 6.283;
    const q = { x: Math.round(p.x + s * Math.sin(a + f1) + drift * Math.sin(t / 340 + dph) * live), y: Math.round(p.y + s * Math.cos(a * 1.13) + drift * Math.cos(t / 410 + dph) * live) };
    if (q.x !== last.x || q.y !== last.y) out.push({ t: 1000 + t, ...q }); last = q; t += rate * num(0.6, 1.5) + (r() < 0.02 ? 24 : 0);
  }
  const o = out[0]; return out.map(q => ({ t: q.t, x: q.x - o.x + at(spec, 0).x, y: q.y - o.y + at(spec, 0).y })).concat({ t: 1000 + t, x: last.x - o.x + at(spec, 0).x, y: last.y - o.y + at(spec, 0).y });
}

export function found(s: Spec): Kind {
  const f = s.features; if (f.includes('shake')) return 'shake'; if (f.includes('pause')) return 'pause'; if (f.includes('windup')) return 'windup';
  if (f.includes('curve')) return 'curve'; if (f.includes('overshoot')) return 'spring'; if (f.includes('return') || f.includes('steps')) return 'hop'; return 'easing';
}
const pace = (s: Spec) => { const h = at(s, s.duration * 0.5), a = at(s, 0), b = at(s, 9), d = Math.hypot(b.x - a.x, b.y - a.y), p = Math.hypot(h.x - a.x, h.y - a.y) / d; if (p > 0.6) return 'out'; if (p < 0.4) return 'in'; const q = at(s, s.duration * 0.2); return Math.hypot(q.x - a.x, q.y - a.y) / d > 0.145 ? 'steady' : 'both' };

/** Path: how far each point of one path is from the other path. Timing: how far apart they are at the same share of their time. Both as % of the movement's size. */
export function compare(a: Spec, b: Spec) {
  const N = 120, end = (s: Spec) => { const T = total(s), e = at(s, T); let i = 400; while (i > 0) { const p = at(s, (i / 400) * T); if (Math.hypot(p.x - e.x, p.y - e.y) > 1.5) break; i-- } return Math.max(0.02, ((i + 1) / 400) * T) }, ta = end(a), tb = end(b);
  const pa = Array.from({ length: N + 1 }, (_, i) => at(a, (i / N) * ta)), pb = Array.from({ length: N + 1 }, (_, i) => at(b, (i / N) * tb)), size = Math.hypot(Math.max(...pa.map(p => p.x)) - Math.min(...pa.map(p => p.x)), Math.max(...pa.map(p => p.y)) - Math.min(...pa.map(p => p.y)));
  const near = (p: Point, q: Point[]) => { let m = Infinity; for (let i = 1; i < q.length; i++) { const u = q[i - 1], v = q[i], dx = v.x - u.x, dy = v.y - u.y, l = dx * dx + dy * dy, k = l ? Math.min(1, Math.max(0, ((p.x - u.x) * dx + (p.y - u.y) * dy) / l)) : 0; m = Math.min(m, Math.hypot(p.x - u.x - dx * k, p.y - u.y - dy * k)) } return m };
  const mean = (v: number[]) => v.reduce((s, q) => s + q, 0) / v.length;
  return { path: (100 * (mean(pa.map(p => near(p, pb))) + mean(pb.map(p => near(p, pa))))) / 2 / size, timing: (100 * mean(pa.map((p, i) => Math.hypot(p.x - pb[i].x, p.y - pb[i].y)))) / size };
}

if (process.argv[1]?.endsWith('hands.ts')) {
  const how = process.argv[2], unseen = how === 'unseen', again = how === 'again', stalls = how === 'stalls', file = new URL('../.syzygy/unseen-result.json', import.meta.url); if (unseen && existsSync(file)) { console.log('The unseen set has already been used.'); process.exit(1) }
  const r = rng(unseen || again ? 90210 : stalls ? 41 : 7), n = unseen || again ? 30 : Number(process.argv[3] || 70), kinds: Kind[] = stalls ? ['easing', 'curve', 'windup', 'spring'] : KINDS, rows: any[] = [], t0 = performance.now();
  for (let i = 0; i < n; i++) {
    const c = make(kinds[i % kinds.length], r, stalls), g = understand({ samples: c.samples, entrance: c.entrance }), v = g && (c.kind === 'pause' && g.kept || g.joined); if (!g || !v) { rows.push({ i, kind: c.kind, got: 'nothing', ok: false }); continue }
    const got = found(v.clean), a = compare(c.spec, v.clean), b = compare(c.spec, v.close); rows.push({ i, kind: c.kind, pause: !!g.kept, got, ok: got === c.kind, ease: c.ease, easeGot: c.ease && got === 'easing' ? pace(v.clean) : undefined, path: +a.path.toFixed(1), timing: +a.timing.toFixed(1), closePath: +b.path.toFixed(1), closeTiming: +b.timing.toFixed(1) });
  }
  const ms = (performance.now() - t0) / n, med = (k: string, q = rows) => { const v = q.map(x => x[k]).filter(x => x !== undefined).sort((a, b) => a - b); return v[Math.floor(v.length / 2)] }, max = (k: string) => Math.max(...rows.map(x => x[k] ?? 0));
  for (const k of kinds) { const q = rows.filter(x => x.kind === k); console.log(k.padEnd(8), `${q.filter(x => x.ok).length}/${q.length}`, 'path', med('path', q), 'timing', med('timing', q), q.filter(x => !x.ok).map(x => `#${x.i}→${x.got}`).join(' ')) }
  const odd = rows.filter(x => x.pause !== (stalls || x.kind === 'pause')); console.log(`pause switch shown when it should be, and only then: ${n - odd.length}/${n}`, odd.map(x => `#${x.i} ${x.kind}`).join(', '));
  const e = rows.filter(x => x.ease); console.log(`right kind ${rows.filter(x => x.ok).length}/${n}; right easing family ${e.filter(x => x.ease === x.easeGot).length}/${e.length}`, e.filter(x => x.ease !== x.easeGot).map(x => `#${x.i} ${x.ease}→${x.easeGot}`).join(' '));
  const sum = { cases: n, rightKind: rows.filter(x => x.ok).length, rightEasing: `${e.filter(x => x.ease === x.easeGot).length}/${e.length}`, path: { middle: med('path'), worst: max('path') }, timing: { middle: med('timing'), worst: max('timing') }, close: { path: med('closePath'), timing: med('closeTiming') }, msPerTake: +ms.toFixed(1) }; console.log(JSON.stringify(sum));
  if (unseen) mkdirSync(new URL('.', file), { recursive: true }), writeFileSync(file, JSON.stringify({ ...sum, rows }, null, 1) + '\n');
}
