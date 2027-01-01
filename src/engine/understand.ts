// Works out what a performance was meant to be, and offers three versions of it.
import { PROPS, type Bezier, type Feature, type Part, type Spec, type Take, type Track, type VersionId } from './types.ts';
import { clean, smooth, STEP, type Motion } from './clean.ts';
import { fitEase, fitSpring, gap, keys, turns } from './fit.ts';
import { first, last, trackAt } from './play.ts';

type Mode = 'clean' | 'close';
const hold = (v: number): Track => ({ kind: 'ease', from: v, to: v, ease: [0, 0, 1, 1] });

type Stop = { from: number; to: number; turning: boolean; /** The way on is another way: two steps, not one with a stumble. */ corner?: boolean };
/** Speed at every moment, in px per ms, read over a short window so hand shake doesn't count. */
function speeds(m: Motion): number[] { const n = m.x.length; return m.x.map((_, i) => { const a = Math.max(0, i - 11), b = Math.min(n - 1, i + 11); return Math.hypot(m.x[b] - m.x[a], m.y[b] - m.y[a]) / ((b - a) * STEP) }) }

/** Stretches on the way where the hand stood still, then really moved on. Slowing down, turning round and settling are not pauses. */
export function pauses(m: Motion): Stop[] {
  const n = m.x.length, sp = speeds(m), slow = Math.min(Math.max(0.02, Math.max(...sp) * 0.12), (m.reach / m.ms) * 0.4), min = Math.max(110, Math.min(220, m.ms * 0.1)), edge = Math.max(10, m.reach * 0.1), close = Math.max(10, m.reach * 0.05);
  /** How far it gets from a point before or after it. */
  const far = (i: number, a: number, b: number) => { let d = 0; for (let k = a; k <= b; k++) d = Math.max(d, Math.hypot(m.x[k] - m.x[i], m.y[k] - m.y[i])); return d };
  const top = (a: number, b: number) => { let v = 0; for (let k = a; k <= b; k++) v = Math.max(v, sp[k]); return v };
  const find = (lo: number, hi: number, limit: number, deeper: boolean): Stop[] => {
    const out: Stop[] = [];
    for (let i = lo; i <= hi; i++) {
      if (sp[i] >= limit) continue; let k = i; while (k + 1 <= hi && sp[k + 1] < limit) k++;
      const a = Math.max(0, i - 25), b = Math.min(n - 1, k + 25), p = [m.x[i] - m.x[a], m.y[i] - m.y[a]], q = [m.x[b] - m.x[k], m.y[b] - m.y[k]], turning = p[0] * q[0] + p[1] * q[1] < -0.5 * Math.hypot(...(p as [number, number])) * Math.hypot(...(q as [number, number])), ms = (k - i) * STEP, before = far(i, 0, i), after = far(k, k, n - 1); // the top of a hop is slow without being a rest
      const long = turning ? Math.max(260, Math.min(700, m.ms * 0.38)) : before > edge && after > edge ? min : 300;
      if (i > 0 && k < n - 1 && ms >= long && Math.min(before, after) > (turning ? edge : close) && top(0, i) > slow * 2 && top(k, n - 1) > slow * 2 && Math.hypot(m.x[k] - m.x[i], m.y[k] - m.y[i]) <= Math.max(10, m.reach * 0.08)) out.push({ from: i, to: k, turning });
      else if (deeper && ms >= 300) out.push(...find(i, k, limit * 0.35, false)); // a full stop can hide inside a slow start or finish
      i = k;
    }
    return out;
  };
  return find(0, n - 1, slow, true);
}

/** How sharply it turns at a stop, in degrees. */
function bend(m: Motion, from: number, to: number): number {
  const lim = Math.max(12, m.reach * 0.07); let a = from, b = to; while (a > 0 && Math.hypot(m.x[a] - m.x[from], m.y[a] - m.y[from]) < lim) a--; while (b < m.x.length - 1 && Math.hypot(m.x[b] - m.x[to], m.y[b] - m.y[to]) < lim) b++;
  const p = [m.x[from] - m.x[a], m.y[from] - m.y[a]], q = [m.x[b] - m.x[to], m.y[b] - m.y[to]]; return Math.abs((Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]) * 180) / Math.PI);
}
/** Sharp corners the hand slowed down for without really stopping. They are steps too. */
function corners(m: Motion, stops: Stop[]): Stop[] {
  const sp = speeds(m), n = m.x.length, out: Stop[] = [], leg = Math.max(20, m.reach * 0.08); let last = 0;
  for (let i = 12; i < n - 12; i++) {
    const a = Math.max(0, i - 25), b = Math.min(n - 1, i + 25); let low = true; for (let k = a; k <= b; k++) if (sp[k] < sp[i] || (sp[k] === sp[i] && k < i)) low = false;
    if (!low || stops.some(s => i > s.from - 40 && i < s.to + 40)) continue; const next = stops.find(s => s.from > i)?.from ?? n - 1; for (const s of stops) if (s.to < i) last = Math.max(last, s.to);
    const top = (p: number, q: number) => Math.max(...sp.slice(p, q + 1)), turn = bend(m, i, i); if (turn < 55 || turn > 140 || sp[i] > 0.3 * Math.min(top(last, i), top(i, next))) continue;
    if (Math.hypot(m.x[i] - m.x[last], m.y[i] - m.y[last]) < leg || Math.hypot(m.x[next] - m.x[i], m.y[next] - m.y[i]) < leg) continue; out.push({ from: i, to: i, turning: false, corner: true }); last = i;
  } return out;
}

/** Takes the pauses out. The path stays as it was. Around each pause the hand slowed down and sped up again, so that part is replaced by one steady change from the speed before to the speed after. `pos` says where each step went, so other layers can follow. */
export function join(m: Motion, stops: Stop[]): { motion: Motion; pos: number[] } {
  const pos = m.x.map((_, i) => i); if (!stops.length) return { motion: m, pos };
  const n = m.x.length - 1, sp = speeds(m), lim = Math.max(9, m.reach * 0.055), bends = [...turns(m.x, lim), ...turns(m.y, lim)].filter(i => !stops.some(s => i > s.from - 8 && i < s.to + 8)), x: number[] = [], y: number[] = []; let done = 0;
  const peak = (a: number, b: number) => { let w = a; for (let i = a; i <= b; i++) if (sp[i] > sp[w]) w = i; return w };
  stops.forEach((s, q) => {
    let L = s.from, R = s.to, T = s.to > s.from ? 40 : 0; const stay = s.turning || !!s.corner; if (!T) return;
    if (!stay) { L = peak(Math.max(done, ...bends.filter(i => i <= s.from)), s.from); R = peak(s.to, Math.min(stops[q + 1]?.from ?? n, ...bends.filter(i => i >= s.to))) }
    for (let i = done; i < L; i++) { pos[i] = x.length; x.push(m.x[i]); y.push(m.y[i]) }
    // A resting hand drifts a little. Both sides meet halfway, so the drift doesn't show as a step back.
    const drift = { x: (m.x[s.to] - m.x[s.from]) / 2, y: (m.y[s.to] - m.y[s.from]) / 2 }, lean = (i: number) => { const u = i <= s.from ? (s.from > L ? (i - L) / (s.from - L) : 0) : R > s.to ? -(R - i) / (R - s.to) : 0; return Math.sign(u) * u * u * (3 - 2 * Math.abs(u)) };
    const px: number[] = [], py: number[] = [], far = [0]; for (let i = L; i <= R; i++) if (i <= s.from || i >= s.to) { px.push(m.x[i] + drift.x * lean(i)); py.push(m.y[i] + drift.y * lean(i)); const k = px.length - 1; if (k) far.push(far[k - 1] + Math.hypot(px[k] - px[k - 1], py[k] - py[k - 1])) }
    const D = far[far.length - 1], v1 = sp[L], v2 = sp[R]; if (!stay) T = (2 * D) / Math.max(1e-6, v1 + v2); const N = Math.max(1, Math.round(T / STEP));
    // When the joined movement passes the place where the hand was at step i.
    for (let i = L; i <= R; i++) { const q = D ? far[i <= s.from ? i - L : i >= s.to ? s.from - L + 1 + i - s.to : s.from - L] / D : 0; pos[i] = x.length + N * (stay || Math.abs(v2 - v1) < 1e-6 ? q : (Math.sqrt(Math.max(0, v1 * v1 + (v2 * v2 - v1 * v1) * q)) - v1) / (v2 - v1)) }
    for (let i = 0, k = 0; i < N; i++) { const u = i / N, d = stay ? D * u : (D * (2 * v1 * u + (v2 - v1) * u * u)) / Math.max(1e-6, v1 + v2); while (k < far.length - 2 && far[k + 1] < d) k++; const w = far[k + 1] > far[k] ? (d - far[k]) / (far[k + 1] - far[k]) : 0; x.push(px[k] + (px[k + 1] - px[k]) * w); y.push(py[k] + (py[k + 1] - py[k]) * w) }
    done = R;
  });
  for (let i = done; i <= n; i++) { pos[i] = x.length; x.push(m.x[i]); y.push(m.y[i]) }
  return { motion: { ...m, x, y, ms: (x.length - 1) * STEP }, pos };
}

const wobble = (size: number, mode: Mode) => (mode === 'clean' ? Math.max(9, size * 0.055) : Math.max(5, size * 0.03));

/** The rule for one value. `size` is how big the whole movement is, so a small axis isn't over-read. */
export function rule(v: number[], sec: number, size: number, mode: Mode, stops: [number, number][], smoothPath = false, flow = false, fixed?: Map<number, number>): { track: Track; features: Feature[] } {
  const simple = mode === 'clean', n = v.length - 1, from = v[0], to = v[n], d = to - from, range = Math.max(...v) - Math.min(...v), lim = wobble(size, mode);
  if (range < Math.max(3, size * 0.02) && Math.abs(d) < 3) return { track: hold(simple ? to : from), features: [] };
  let t = turns(v, lim); const f: Feature[] = [];
  const turned = t.length - 2, dir = Math.sign(d), over = Math.abs(d) > lim && t.slice(1, -1).some(i => (v[i] - to) * dir > lim * 0.9), back = Math.abs(d) > lim && turned > 0 && (from - v[t[1]]) * dir > lim * 0.9;

  if (stops.length) {
    // Moves joined by rests. Turns inside a rest are only shake.
    const nodes = new Set([0, n]); for (const [a, b] of stops) { nodes.add(a); nodes.add(b) }
    for (const i of t) if (!stops.some(([a, b]) => i > a - 8 && i < b + 8)) nodes.add(i);
    const w = [...v]; for (const [a, b] of stops) { const mid = v.slice(a, b + 1).reduce((s, q) => s + q, 0) / (b - a + 1); for (let i = a; i <= b; i++) w[i] = mid }
    return { track: keys(w, [...nodes].sort((a, b) => a - b), simple, false, fixed).track, features: [stops.some(([a, b]) => b > a) ? 'pause' : 'steps'] };
  }
  if (!turned) {
    const e = fitEase(v, simple); if (simple || e.e < 0.02) return { track: { kind: 'ease', from, to, ease: e.ease }, features: f };
    const mid = split(v, 1, flow); return { track: mid, features: f };
  }
  // Goes past the end and comes back: a spring, unless it began with a wind-up.
  if (over && !back) {
    const s = fitSpring(v, sec, simple), swings = t.slice(1, -1).map(i => Math.abs(v[i] - to)), fades = swings.every((q, i) => !i || q < swings[i - 1] * 1.15);
    if (fades && s.e < (simple ? 0.13 : 0.035)) return { track: s.track, features: ['overshoot'] };
  }
  if (turned >= 3 && !smoothPath) { const s = shake(v, t, simple); if (s) return { track: s, features: ['shake'] } }
  if (back) f.push('windup'); if (over) f.push('overshoot'); if (!f.length) f.push(Math.abs(d) < size * 0.25 && turned === 1 ? 'return' : 'steps');
  // One easing can hold a single wind-up. It is simpler than keyframes.
  if (back && !over && turned === 1 && simple) { const e = fitEase(v, true); if (e.e < 0.045) return { track: { kind: 'ease', from, to, ease: e.ease }, features: f } }
  while (t.length > 9) t = turns(v, lim * (1 + (t.length - 8) * 0.5)).slice(0, 9).concat(n);
  return { track: keys(v, [...new Set(t)], simple, flow).track, features: f };
}

/** A shake becomes an even one: equal beats, steady or fading. */
function shake(v: number[], t: number[], simple: boolean): Track | null {
  const n = v.length - 1, to = v[n], peaks = t.slice(1, -1), amp = peaks.map(i => v[i] - to), big = Math.max(...amp.map(Math.abs));
  if (amp.some((a, i) => i && Math.sign(a) === Math.sign(amp[i - 1])) || Math.abs(v[0] - to) > big * 0.8) return null;
  let pick = peaks; if (pick.length > 8) pick = pick.slice(0, 8);
  if (!simple) return keys(v, [0, ...pick, n], false).track;
  const mags = pick.map(i => Math.abs(v[i] - to)), k = mags.length, mean = mags.reduce((a, b) => a + b, 0) / k, half = Math.ceil(k / 2), fade = mags.slice(half).reduce((a, b) => a + b, 0) / (k - half || 1) / (mags.slice(0, half).reduce((a, b) => a + b, 0) / half), s = Math.sign(v[pick[0]] - to);
  const size = (i: number) => (fade < 0.7 ? mags[0] * Math.pow(Math.max(0.15, mags[k - 1] / mags[0]), i / (k - 1)) : mean), values = [v[0], ...pick.map((_, i) => to + s * (i % 2 ? -1 : 1) * Math.round(size(i))), to];
  // Equal beats; the first and last legs are half as long as the ones in between.
  const beat = 1 / k, times = [0, ...pick.map((_, i) => Math.round((i + 0.5) * beat * 100) / 100), 1], io: Bezier = [0.45, 0, 0.55, 1];
  return { kind: 'keys', values, times, eases: values.slice(1).map((_, i) => (i ? io : ([0.5, 1, 0.89, 1] as Bezier))) };
}

/** Keyframes placed where they help most, for a movement one easing can't follow. */
function split(v: number[], more: number, flow: boolean): Track {
  const n = v.length - 1; let nodes = [0, n], best = keys(v, nodes, false);
  for (let r = 0; r < more + 1; r++) {
    let win = best, at = nodes; for (let q = 1; q < 12; q++) { const i = Math.round((q / 12) * n); if (nodes.some(k => Math.abs(k - i) < n * 0.1)) continue; const c = [...nodes, i].sort((a, b) => a - b), g = keys(v, c, false); if (g.e < win.e) { win = g; at = c } }
    if (win.e > best.e - 0.006) break; best = win; nodes = at;
  }
  return flow ? keys(v, nodes, false, true).track : best.track;
}

/** Can one straight line hold the path? Returns its direction, or null when the curve looks meant. */
function line(m: Motion, mode: Mode): { ux: number; uy: number } | null {
  const dx = m.end.x - m.start.x, dy = m.end.y - m.start.y, d = Math.hypot(dx, dy), n = m.x.length, k = mode === 'clean' ? 1 : 0.4;
  if (d > m.reach * 0.35 && d > 12) {
    const ux = dx / d, uy = dy / d; let side = 0; for (let i = 0; i < n; i++) side = Math.max(side, Math.abs((m.x[i] - m.start.x) * -uy + (m.y[i] - m.start.y) * ux));
    return side <= Math.max(7, m.reach * 0.095) * k ? { ux, uy } : null;
  }
  // It ends about where it began: use the main direction of the movement.
  let a = 0, b = 0, c = 0; const mx = m.x.reduce((s, q) => s + q, 0) / n, my = m.y.reduce((s, q) => s + q, 0) / n;
  for (let i = 0; i < n; i++) { const p = m.x[i] - mx, q = m.y[i] - my; a += p * p; b += p * q; c += q * q }
  const g = 0.5 * Math.atan2(2 * b, a - c); let ux = Math.cos(g), uy = Math.sin(g), lo = Infinity, hi = -Infinity, sl = Infinity, sh = -Infinity;
  for (let i = 0; i < n; i++) { const p = m.x[i] * ux + m.y[i] * uy, q = m.x[i] * -uy + m.y[i] * ux; lo = Math.min(lo, p); hi = Math.max(hi, p); sl = Math.min(sl, q); sh = Math.max(sh, q) }
  if (sh - sl > Math.max(8, (hi - lo) * 0.28) * k) return null;
  if (Math.abs(uy) < 0.22) { ux = 1; uy = 0 } else if (Math.abs(ux) < 0.22) { ux = 0; uy = 1 }
  return { ux, uy };
}

export const scale = (k: Track, f: (v: number) => number): Track => (k.kind === 'keys' ? { ...k, values: k.values.map(f) } : { ...k, from: f(k.from), to: f(k.to) });
const whole = (k: Track): Track => scale(k, v => Math.round(v) + 0);

/** Removes a few accidental pixels: starting 6 px too far left isn't part of the idea. */
function straighten(m: Motion, entrance: boolean): Motion {
  const dx = m.start.x - m.end.x, dy = m.start.y - m.end.y, slip = (a: number, b: number) => Math.abs(a) <= Math.max(6, Math.abs(b) * 0.09) && Math.abs(b) > 20;
  const fix = (v: number[], by: number, atStart: boolean) => v.map((q, i) => { const u = i / (v.length - 1); return q + by * (atStart ? 1 - u : u) }), r = { ...m };
  if (slip(dx, dy)) { if (entrance) { r.x = fix(m.x, -dx, true); r.start = { ...r.start, x: m.end.x } } else { r.x = fix(m.x, dx, false); r.end = { ...r.end, x: m.start.x } } }
  if (slip(dy, dx)) { if (entrance) { r.y = fix(m.y, -dy, true); r.start = { ...r.start, y: m.end.y } } else { r.y = fix(m.y, dy, false); r.end = { ...r.end, y: m.start.y } } }
  return r;
}

/** How much of the way is left at every step, from 1 to 0. A movement that ends about where it began has no way to go, so there it is the time that counts, without the rests. */
function left(m: Motion, stops: [number, number][]): number[] {
  const dx = m.start.x - m.end.x, dy = m.start.y - m.end.y, d2 = dx * dx + dy * dy; if (d2 > 144 && d2 > (m.reach * 0.35) ** 2) return m.x.map((x, i) => ((x - m.end.x) * dx + (m.y[i] - m.end.y) * dy) / d2);
  let gone = 0; const t = m.x.map((_, i) => (stops.some(([a, b]) => i > a && i <= b) || !i ? gone : ++gone)); return t.map(q => (1 - q / (gone || 1)) ** 2);
}
const lead = (m: Motion, sec: number, mode: Mode, stops: [number, number][], flow: boolean, fixed?: Map<number, number>): Track => { const v = left(m, stops).map(q => q * 200), k = rule(v, sec, 200, mode, stops, true, flow, fixed).track; return scale(k, q => Math.round(q * 5) / 1000) };

/** Steps that go nearly straight across or straight down do so exactly. The start and the end stay where they are. */
function square(m: Motion, stops: [number, number][]): Motion {
  const n = m.x.length - 1, at = [0, ...stops.flat(), n], x = at.map(i => m.x[i]), y = at.map(i => m.y[i]), legs = at.slice(1).map((_, i) => i);
  const level = (v: number[], w: number[], raw: number[]): number[] => {
    const flat = legs.map(i => { const d = Math.abs(v[i + 1] - v[i]), o = Math.abs(w[i + 1] - w[i]); return i % 2 ? true : o > 20 && d <= Math.max(6, o * 0.09) }), to = [...v]; // every other stretch is a rest
    for (let i = 0; i < at.length; ) { let k = i; while (k < legs.length && flat[k]) k++; if (k > i) { const s = i === 0, e = k === at.length - 1; if (s && e) { i = k + 1; continue } const q = s ? v[0] : e ? v[k] : v.slice(i, k + 1).reduce((a, b) => a + b, 0) / (k - i + 1); for (let j = i; j <= k; j++) to[j] = q } i = k + 1 }
    let q = 0; return raw.map((r, i) => { while (q < legs.length - 1 && i > at[q + 1]) q++; if (flat[q] && to[q] === to[q + 1]) return to[q]; const u = (i - at[q]) / (at[q + 1] - at[q] || 1); return r + (to[q] - v[q]) * (1 - u) + (to[q + 1] - v[q + 1]) * u });
  }; return { ...m, x: level(x, y, m.x), y: level(y, x, m.y) };
}

function build(input: Motion, mode: Mode, entrance: boolean, stops: [number, number][], flow: boolean): Spec {
  const near = mode === 'clean' ? straighten(input, entrance) : input, bent = near && line(near, mode) === null, m = mode === 'clean' && stops.length && bent ? square(near, stops) : near, sec = m.ms / 1000, dir = line(m, mode), duration = Math.round(sec * 100) / 100;
  // When each step begins and ends. Every rule keeps to these moments, so a step can be changed as a whole.
  const N = m.x.length - 1, fixed = new Map<number, number>(), step = mode === 'clean' && !flow ? 20 : 100; let was = 0; for (const i of [...new Set(stops.flat())]) { was = Math.round(Math.max(was + 0.02, Math.round((i / N) * step) / step) * 1000) / 1000; fixed.set(i, was) }
  for (let k = fixed.size - 1, top = 1, all = [...fixed.keys()]; k >= 0; k--) { top = Math.round(Math.min(top - 0.02, fixed.get(all[k])!) * 1000) / 1000; fixed.set(all[k], top) }
  const cuts = stops.length ? { cuts: stops.map(([a, b]): [number, number] => [fixed.get(a)!, fixed.get(b)!]) } : {};
  if (dir) {
    const p = m.x.map((x, i) => (x - m.end.x) * dir.ux + (m.y[i] - m.end.y) * dir.uy), r = rule(p, sec, m.reach, mode, stops, false, flow, fixed), d = Math.hypot(m.start.x - m.end.x, m.start.y - m.end.y);
    // Along the exact line between the two ends when there is one.
    const real = d > 12 && Math.abs(first(r.track)) > 1, kx = real ? (m.start.x - m.end.x) / first(r.track) : dir.ux, ky = real ? (m.start.y - m.end.y) / first(r.track) : dir.uy;
    return { ...cuts, duration, x: whole(scale(r.track, v => m.end.x + v * kx)), y: whole(scale(r.track, v => m.end.y + v * ky)), straight: true, features: r.features, lead: real && Math.abs(first(r.track)) > m.reach * 0.35 ? scale(r.track, v => v / first(r.track)) : lead(m, sec, mode, stops, flow, fixed) };
  }
  const x = rule(m.x, sec, m.reach, mode, stops, true, flow, fixed), y = rule(m.y, sec, m.reach, mode, stops, true, flow, fixed), big = (k: Track) => Math.abs(last(k) - first(k)) > m.reach * 0.3, f = new Set<Feature>([x, y].flatMap(r => r.features.filter(q => q === 'pause' || (q === 'overshoot' && big(r.track))))); // a small sideways swing isn't a bounce
  f.add(stops.length && stops.every(([a, b]) => a === b) ? 'steps' : 'curve');
  return { ...cuts, duration, x: whole(x.track), y: whole(y.track), straight: false, features: [...f], lead: lead(m, sec, mode, stops, flow, fixed) };
}

/** How long an interface would usually take for this movement. */
export function typical(s: Spec): number {
  const v = (k: Track) => (k.kind === 'keys' ? k.values : [k.from, k.to]), span = (k: Track) => Math.max(...v(k)) - Math.min(...v(k)), d = Math.hypot(span(s.x), span(s.y)), legs = Math.max(...[s.x, s.y].map(k => (k.kind === 'keys' ? k.values.length - 1 : 1)));
  return Math.round(Math.min(900, (150 + 8.5 * Math.sqrt(d)) * (1 + 0.28 * (legs - 1))) / 10) / 100;
}

/** The same movement in another length of time. */
export function retime(s: Spec, duration: number): Spec {
  const k = duration / s.duration, go = (t: Track): Track => (t.kind === 'spring' ? { ...t, visual: Math.max(0.03, Math.round(t.visual * k * 1000) / 1000) } : t);
  return { ...s, duration: Math.round(duration * 1000) / 1000, x: go(s.x), y: go(s.y), ...(s.lead && { lead: go(s.lead) }) };
}

const tracks = (s: Spec) => [s.x, s.y].filter(k => k.kind === 'keys' || k.from !== k.to);
/** The bounce already in an animation, from 0 to 1, for the slider. */
export const bounceOf = (s: Spec) => Math.max(0, ...tracks(s).map(k => (k.kind === 'spring' ? k.bounce : 0)));

/** Applies the two sliders. `bounce` is null until it has been touched. */
export function adjust(s: Spec, speed: number, bounce: number | null): Spec {
  const r = speed === 1 ? s : retime(s, s.duration / speed); if (bounce === null) return r;
  const go = (k: Track): Track => {
    if (k.kind === 'spring') return { ...k, bounce };
    if (bounce <= 0) return k;
    if (k.kind === 'ease') return k.from === k.to ? k : { kind: 'spring', from: k.from, to: k.to, bounce, visual: Math.round(r.duration * 0.8 * 1000) / 1000 };
    const i = k.eases.length - 1; return { ...k, eases: k.eases.map((e, n) => (n === i ? ([0.34, Math.round((1 + 1.6 * bounce) * 100) / 100, 0.64, 1] as Bezier) : e)) };
  };
  return { ...r, x: go(r.x), y: go(r.y), ...(r.lead && { lead: go(r.lead) }) };
}

type Versions = Record<VersionId, Spec>;
/** The time every layer shares: how long the hand took, with and without its pauses, and where each step of the one is in the other. */
export type Clock = { hand: number; joined: number; pos: number[]; rests: { from: number; to: number }[] };
export type Reading = { clock: Clock; /** ms before the performance really began */ from: number; /** Without pauses. */ joined: Versions; /** With them, or null when there were none. */ kept: Versions | null };

/** The same movement backwards. What sprang back at the end now winds up at the start. */
export function reverse(s: Spec): Spec {
  const n = (v: number) => Math.round(v * 1000) / 1000 + 0, turn = ([a, b, c, d]: Bezier): Bezier => [n(1 - c), n(1 - d), n(1 - a), n(1 - b)], springs = [s.x, s.y].filter(k => k.kind === 'spring' && k.from !== k.to), duration = springs.length && springs[0].kind === 'spring' ? springs[0].visual : s.duration;
  const go = (k: Track): Track => (k.kind === 'keys' ? { kind: 'keys', values: [...k.values].reverse(), times: k.times.map(t => n(1 - t)).reverse(), eases: k.eases.map(turn).reverse() } : { kind: 'ease', from: k.to, to: k.from, ease: k.kind === 'ease' ? turn(k.ease) : [0.36, 0, 0.66, n(-1.6 * Math.min(0.5, k.bounce))] });
  const swap = { overshoot: 'windup', windup: 'overshoot' } as Partial<Record<Feature, Feature>>, { lead, cuts, ...rest } = s; return { ...rest, duration, x: go(s.x), y: go(s.y), features: s.features.map(f => swap[f] ?? f), ...(lead && { lead: scale(go(lead), v => n(1 - v)) }), ...(cuts && { cuts: cuts.map(([a, b]): [number, number] => [n(1 - b), n(1 - a)]).reverse() }) };
}

export function understand(take: Take): Reading | null {
  const m = clean(take); if (!m) return null; const even = !!line(straighten(m, take.entrance), 'clean'), rests: Stop[] = pauses(m).map(s => ({ ...s, corner: !s.turning && !even && bend(m, s.from, s.to) > 35 })), stops = [...rests, ...(even ? [] : corners(m, rests))].sort((a, b) => a.from - b.from);
  const all = (m: Motion, at: [number, number][], flow: boolean): Versions => {
    const a = build(m, 'clean', take.entrance, at, flow), b = build(m, 'close', take.entrance, at, flow), t = typical(a);
    // A spring's typical time is when it first looks finished, not when it has settled.
    const s = [a.x, a.y].find(k => k.kind === 'spring'), snappy = s?.kind === 'spring' ? retime(a, (a.duration * t * 0.85) / s.visual) : retime(a, t);
    return { clean: a, close: b, snappy };
  };
  const { motion, pos } = join(m, stops), clock: Clock = { hand: m.ms, joined: motion.ms, pos, rests: rests.map(s => ({ from: s.from, to: s.to })) }, steps = stops.filter(s => s.corner).map((s): [number, number] => { const i = Math.round((pos[s.from] + pos[s.to]) / 2); return [i, i] });
  const q = take.gain ?? 1, off = take.shift ?? { x: 0, y: 0 }, far = (v: Versions): Versions => { const go = (s: Spec): Spec => { const r = take.back ? reverse(adjust(s, 1, take.back.bounce)) : s; return q === 1 && !take.shift ? r : { ...r, x: whole(scale(r.x, n => (n + off.x) * q)), y: whole(scale(r.y, n => (n + off.y) * q)) } }; return { clean: go(v.clean), close: go(v.close), snappy: go(v.snappy) } }; // the hand is always read as it was, so only the distance changes
  const n = pos.length - 1, J = motion.ms / STEP; if (take.back) Object.assign(clock, { pos: pos.map((_, i) => J - pos[n - i]), rests: clock.rests.map(r => ({ from: n - r.to, to: n - r.from })).reverse() });
  return { clock, from: m.from, joined: far(all(motion, steps, rests.some(s => !s.corner))), kept: rests.length ? far(all(m, stops.map(s => [s.from, s.to]), false)) : null };
}

const way = (x: number, y: number) => [Math.abs(y) > Math.abs(x) * 0.35 ? (y < 0 ? 'up' : 'down') : '', Math.abs(x) > Math.abs(y) * 0.35 ? (x < 0 ? 'left' : 'right') : ''].filter(Boolean).join(' and ');
const names: [Feature, string][] = [['windup', 'winds up first'], ['pause', 'rests on the way'], ['overshoot', 'goes past the end and springs back'], ['rattle', 'shakes from side to side']];
/** One plain sentence about what was understood. */
/** A layer in a few characters, for its track. */
export function short(k: 'scale' | 'rotate', p: Part): string {
  const say = (v: number) => (k === 'scale' ? pct(v) : `${v}°`), a = first(p.track), b = last(p.track), v = p.track.kind === 'keys' ? p.track.values : [a, b], peak = v.reduce((m, q) => (Math.abs(q - b) > Math.abs(m - b) ? q : m), b);
  if (k === 'scale' && v.length === 2 && a !== b && Math.abs(a - b) <= 0.02) return `${fine(a)} to ${fine(b)}`; return Math.abs(a - b) > (k === 'scale' ? 0.02 : 1) ? `${say(a)} to ${say(b)}` : `up to ${say(peak)}`;
}
export function describe(s: Spec, name = 'It'): string {
  const more = PROPS.flatMap(k => (s[k] ? [says[k](s[k])] : [])), none = [s.x, s.y].every(k => k.kind !== 'keys' && k.from === k.to), base = none ? `${name} ${more.length ? 'stays in place' : 'doesn’t move'}.` : movement(s, name);
  const l = s.loop, again = l ? ` It ${l.times ? `plays ${l.times} times` : 'repeats forever'}${l.back ? ', back and forth' : ''}.` : ''; return `${more.length ? `${base.slice(0, -1)}. It ${more.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : base}${again}`;
}
const pct = (v: number) => `${Math.round(v * 100)}%`, fine = (v: number) => `${Math.round(v * 1000) / 10}%`, size = (v: number) => (v === 1 ? 'its normal size' : pct(v)), swings = (p: Part) => (p.track.kind === 'keys' ? p.track.values.length - 2 : 0), over = (p: Part) => (p.track.kind === 'spring' ? ' with a bounce' : ''), beats = (p: Part, lim: number) => (p.track.kind === 'keys' ? turns(p.track.values, lim).length - 2 : 0);
const says: Record<(typeof PROPS)[number], (p: Part) => string> = {
  scale: p => { const a = first(p.track), b = last(p.track), v = p.track.kind === 'keys' ? p.track.values : [a, b], peak = v.reduce((m, q) => (Math.abs(q - b) > Math.abs(m - b) ? q : m), b); if (v.length === 2 && a !== b && Math.abs(a - b) <= 0.02) return `${b > a ? 'grows' : 'shrinks'} a little from ${a === 1 ? size(a) : fine(a)} to ${b === 1 ? size(b) : fine(b)}`; return Math.abs(a - b) > 0.02 ? `${b > a ? 'grows' : 'shrinks'} from ${size(a)} to ${size(b)}${over(p)}${beats(p, 0.03) > 1 ? ' with a pulse' : beats(p, 0.03) ? ' with a pop' : ''}` : swings(p) > 1 ? `pulses to ${pct(peak)}` : `${peak > b ? 'swells' : 'shrinks'} to ${pct(peak)} and back` },
  rotate: p => { const a = first(p.track), b = last(p.track), v = p.track.kind === 'keys' ? p.track.values : [a, b], peak = v.reduce((m, q) => (Math.abs(q - b) > Math.abs(m - b) ? q : m), b); return Math.abs(a - b) > 1 ? `turns ${Math.abs(b - a)}° ${b > a ? 'clockwise' : 'anticlockwise'}${over(p)}${beats(p, 1.5) > 1 ? ' with a wobble' : ''}` : swings(p) > 1 ? `wobbles by up to ${Math.abs(peak - b)}°` : `tilts ${Math.abs(peak - b)}° and back` },
  scaleX: p => stretch(p, 'sideways'), scaleY: p => stretch(p, 'up and down'),
  rotateX: p => tilts(p, 'forward or back'), rotateY: p => tilts(p, 'to the side'), skewX: p => leans(p, 'sideways'), skewY: p => leans(p, 'up or down'),
  blur: p => { const v = p.track.kind === 'keys' ? p.track.values : [first(p.track), last(p.track)]; return first(p.track) > last(p.track) ? 'comes into focus' : last(p.track) ? 'goes out of focus' : `blurs by up to ${Math.max(...v)}px and back` },
  shadow: p => (first(p.track) > last(p.track) ? 'comes down from above, with a shadow' : last(p.track) ? 'lifts up, with a shadow' : 'lifts up and comes down again, with a shadow'), reveal: p => (first(p.track) > 0 && last(p.track) <= 0 ? 'is revealed from one side' : last(p.track) > 0 ? 'is covered up' : 'is covered for a moment'),
  radius: () => 'changes how round its corners are', color: () => 'changes color',
  opacity: p => { const a = first(p.track), b = last(p.track), v = p.track.kind === 'keys' ? p.track.values : [a, b]; return a === b ? (a ? `fades to ${pct(Math.min(...v))} and back` : 'fades in and out') : a > b ? `fades ${b ? `to ${pct(b)}` : 'out'}` : `fades in${a ? ` from ${pct(a)}` : ''}` },
};
const most = (p: Part) => { const v = p.track.kind === 'keys' ? p.track.values : [first(p.track), last(p.track)]; return Math.round(Math.max(...v.map(Math.abs))) };
const tilts = (p: Part, way: string) => `tilts up to ${most(p)}° ${way} in 3D`, leans = (p: Part, way: string) => `leans up to ${most(p)}° ${way}`;
function stretch(p: Part, way: string): string { const v = p.track.kind === 'keys' ? p.track.values : [first(p.track), last(p.track)], lo = Math.min(...v), hi = Math.max(...v); return `${lo < 0.99 && hi > 1.01 ? `squashes to ${pct(lo)} and stretches to ${pct(hi)}` : lo < 0.99 ? `squashes to ${pct(lo)}` : `stretches to ${pct(hi)}`} ${way}` }
function movement(s: Spec, name: string): string {
  const a = { x: first(s.x), y: first(s.y) }, b = { x: last(s.x), y: last(s.y) }, dx = b.x - a.x, dy = b.y - a.y, d = Math.round(Math.hypot(dx, dy)), home = !b.x && !b.y, f = s.features;
  const side = (x: number, y: number) => [Math.abs(y) > Math.abs(x) * 0.35 ? (y < 0 ? 'above' : 'below') : '', Math.abs(x) > Math.abs(y) * 0.35 ? (x < 0 ? 'the left' : 'the right') : ''].filter(Boolean).join(' and ');
  if (f.includes('shake')) { const k = s.x.kind === 'keys' && Math.max(...s.x.values) !== Math.min(...s.x.values) ? s.x : s.y, up = k === s.y; return `${name} shakes ${up ? 'up and down' : 'from side to side'}${k.kind === 'keys' ? `, ${k.values.length - 2} beats` : ''}.` }
  if (d < 12) return s.straight ? `${name} moves out and comes back.` : `${name} travels round and comes back.`;
  const how = names.filter(([k]) => f.includes(k)).map(([, t]) => t), start = home ? `${name} comes in from ${side(a.x, a.y)}` : `${name} moves ${d} px ${way(dx, dy)}`;
  const curve = f.includes('curve') ? ' along a curve' : '', only = !how.length && s.x.kind !== 'keys' && s.y.kind !== 'keys';
  return `${start}${curve}${how.length ? ', ' + how.join(', ').replace(/, ([^,]*)$/, ' and $1') : only ? ', ' + pace(s) : f.includes('steps') ? ', in several moves' : ''}.`;
}
function pace(s: Spec): string {
  const k = tracks(s).sort((a, b) => Math.abs(last(b) - first(b)) - Math.abs(last(a) - first(a)))[0]; if (!k || k.kind === 'spring') return 'with a soft landing';
  const p = (t: number) => (trackAt(k, t, 1) - first(k)) / (last(k) - first(k)), q = p(0.25), h = p(0.5), l = 1 - p(0.75);
  return h > 0.6 ? 'with a soft landing' : h < 0.4 ? 'gathering speed' : q < 0.2 && l < 0.2 ? 'slow at both ends' : 'at a steady pace';
}
export { smooth, gap };
