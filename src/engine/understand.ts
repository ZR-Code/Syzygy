// Works out what a performance was meant to be, and offers three versions of it.
import type { Bezier, Feature, Spec, Take, Track, VersionId } from './types.ts';
import { clean, smooth, STEP, type Motion } from './clean.ts';
import { fitEase, fitSpring, gap, keys, turns } from './fit.ts';
import { first, last, trackAt } from './play.ts';

type Mode = 'clean' | 'close';
const hold = (v: number): Track => ({ kind: 'ease', from: v, to: v, ease: [0, 0, 1, 1] });

/** Stretches in the middle where the hand stood still on purpose. */
export function pauses(m: Motion): [number, number][] {
  const n = m.x.length, sp: number[] = [];
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 11), b = Math.min(n - 1, i + 11); sp.push(Math.hypot(m.x[b] - m.x[a], m.y[b] - m.y[a]) / ((b - a) * STEP)) }
  const slow = Math.min(Math.max(...sp) * 0.12, (m.reach / m.ms) * 0.4), out: [number, number][] = [], min = Math.max(110, m.ms * 0.1);
  const from = (i: number) => Math.hypot(m.x[i] - m.start.x, m.y[i] - m.start.y), to = (i: number) => Math.hypot(m.x[i] - m.end.x, m.y[i] - m.end.y), edge = Math.max(10, m.reach * 0.1);
  for (let i = 0; i < n; i++) { if (sp[i] >= slow) continue; let k = i; while (k + 1 < n && sp[k + 1] < slow) k++; const turning = (m.x[i] - m.x[Math.max(0, i - 25)]) * (m.x[Math.min(n - 1, k + 25)] - m.x[k]) + (m.y[i] - m.y[Math.max(0, i - 25)]) * (m.y[Math.min(n - 1, k + 25)] - m.y[k]) < 0; // the top of a hop is slow without being a rest
    if ((k - i) * STEP >= (turning ? Math.max(260, m.ms * 0.38) : min) && i > 0 && k < n - 1 && from(i) > edge && to(k) > edge) out.push([i, k]); i = k }
  return out;
}

const wobble = (size: number, mode: Mode) => (mode === 'clean' ? Math.max(9, size * 0.055) : Math.max(5, size * 0.03));

/** The rule for one value. `size` is how big the whole movement is, so a small axis isn't over-read. */
function rule(v: number[], sec: number, size: number, mode: Mode, stops: [number, number][], smoothPath = false): { track: Track; features: Feature[] } {
  const simple = mode === 'clean', n = v.length - 1, from = v[0], to = v[n], d = to - from, range = Math.max(...v) - Math.min(...v), lim = wobble(size, mode);
  if (range < Math.max(3, size * 0.02) && Math.abs(d) < 3) return { track: hold(simple ? to : from), features: [] };
  let t = turns(v, lim); const f: Feature[] = [];
  const turned = t.length - 2, dir = Math.sign(d), over = Math.abs(d) > lim && t.slice(1, -1).some(i => (v[i] - to) * dir > lim * 0.9), back = Math.abs(d) > lim && turned > 0 && (from - v[t[1]]) * dir > lim * 0.9;

  if (stops.length) {
    // Moves joined by rests. Turns inside a rest are only shake.
    const nodes = new Set([0, n]); for (const [a, b] of stops) { nodes.add(a); nodes.add(b) }
    for (const i of t) if (!stops.some(([a, b]) => i > a - 8 && i < b + 8)) nodes.add(i);
    const w = [...v]; for (const [a, b] of stops) { const mid = v.slice(a, b + 1).reduce((s, q) => s + q, 0) / (b - a + 1); for (let i = a; i <= b; i++) w[i] = mid }
    return { track: keys(w, [...nodes].sort((a, b) => a - b), simple).track, features: ['pause'] };
  }
  if (!turned) {
    const e = fitEase(v, simple); if (simple || e.e < 0.02) return { track: { kind: 'ease', from, to, ease: e.ease }, features: f };
    const mid = split(v, 1); return { track: mid, features: f };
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
  return { track: keys(v, [...new Set(t)], simple).track, features: f };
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
function split(v: number[], more: number): Track {
  const n = v.length - 1; let nodes = [0, n], best = keys(v, nodes, false);
  for (let r = 0; r < more + 1; r++) {
    let win = best, at = nodes; for (let q = 1; q < 12; q++) { const i = Math.round((q / 12) * n); if (nodes.some(k => Math.abs(k - i) < n * 0.1)) continue; const c = [...nodes, i].sort((a, b) => a - b), g = keys(v, c, false); if (g.e < win.e) { win = g; at = c } }
    if (win.e > best.e - 0.006) break; best = win; nodes = at;
  }
  return best.track;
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

const scale = (k: Track, f: (v: number) => number): Track => (k.kind === 'keys' ? { ...k, values: k.values.map(f) } : { ...k, from: f(k.from), to: f(k.to) });
const whole = (k: Track): Track => scale(k, v => Math.round(v) + 0);

/** Removes a few accidental pixels: starting 6 px too far left isn't part of the idea. */
function straighten(m: Motion, entrance: boolean): Motion {
  const dx = m.start.x - m.end.x, dy = m.start.y - m.end.y, slip = (a: number, b: number) => Math.abs(a) <= Math.max(6, Math.abs(b) * 0.09) && Math.abs(b) > 20;
  const fix = (v: number[], by: number, atStart: boolean) => v.map((q, i) => { const u = i / (v.length - 1); return q + by * (atStart ? 1 - u : u) }), r = { ...m };
  if (slip(dx, dy)) { if (entrance) { r.x = fix(m.x, -dx, true); r.start = { ...r.start, x: m.end.x } } else { r.x = fix(m.x, dx, false); r.end = { ...r.end, x: m.start.x } } }
  if (slip(dy, dx)) { if (entrance) { r.y = fix(m.y, -dy, true); r.start = { ...r.start, y: m.end.y } } else { r.y = fix(m.y, dy, false); r.end = { ...r.end, y: m.start.y } } }
  return r;
}

function build(input: Motion, mode: Mode, entrance: boolean): Spec {
  const m = mode === 'clean' ? straighten(input, entrance) : input, sec = m.ms / 1000, stops = pauses(m), dir = line(m, mode), duration = Math.round(sec * 100) / 100;
  if (dir) {
    const p = m.x.map((x, i) => (x - m.end.x) * dir.ux + (m.y[i] - m.end.y) * dir.uy), r = rule(p, sec, m.reach, mode, stops), d = Math.hypot(m.start.x - m.end.x, m.start.y - m.end.y);
    // Along the exact line between the two ends when there is one.
    const real = d > 12 && Math.abs(first(r.track)) > 1, kx = real ? (m.start.x - m.end.x) / first(r.track) : dir.ux, ky = real ? (m.start.y - m.end.y) / first(r.track) : dir.uy;
    return { duration, x: whole(scale(r.track, v => m.end.x + v * kx)), y: whole(scale(r.track, v => m.end.y + v * ky)), straight: true, features: r.features };
  }
  const x = rule(m.x, sec, m.reach, mode, stops, true), y = rule(m.y, sec, m.reach, mode, stops, true), f = new Set<Feature>([...x.features, ...y.features].filter(q => q === 'pause' || q === 'overshoot')); f.add('curve');
  return { duration, x: whole(x.track), y: whole(y.track), straight: false, features: [...f] };
}

/** How long an interface would usually take for this movement. */
export function typical(s: Spec): number {
  const v = (k: Track) => (k.kind === 'keys' ? k.values : [k.from, k.to]), span = (k: Track) => Math.max(...v(k)) - Math.min(...v(k)), d = Math.hypot(span(s.x), span(s.y)), legs = Math.max(...[s.x, s.y].map(k => (k.kind === 'keys' ? k.values.length - 1 : 1)));
  return Math.round(Math.min(900, (150 + 8.5 * Math.sqrt(d)) * (1 + 0.28 * (legs - 1))) / 10) / 100;
}

/** The same movement in another length of time. */
export function retime(s: Spec, duration: number): Spec {
  const k = duration / s.duration, go = (t: Track): Track => (t.kind === 'spring' ? { ...t, visual: Math.max(0.03, Math.round(t.visual * k * 1000) / 1000) } : t);
  return { ...s, duration: Math.round(duration * 1000) / 1000, x: go(s.x), y: go(s.y) };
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
  return { ...r, x: go(r.x), y: go(r.y) };
}

export function understand(take: Take): Record<VersionId, Spec> | null {
  const m = clean(take); if (!m) return null;
  const a = build(m, 'clean', take.entrance), b = build({ ...m, x: [...m.x], y: [...m.y] }, 'close', take.entrance), t = typical(a);
  // A spring's typical time is when it first looks finished, not when it has settled.
  const s = [a.x, a.y].find(k => k.kind === 'spring'), snappy = s?.kind === 'spring' ? retime(a, (a.duration * t * 0.85) / s.visual) : retime(a, t);
  return { clean: a, close: b, snappy };
}

const way = (x: number, y: number) => [Math.abs(y) > Math.abs(x) * 0.35 ? (y < 0 ? 'up' : 'down') : '', Math.abs(x) > Math.abs(y) * 0.35 ? (x < 0 ? 'left' : 'right') : ''].filter(Boolean).join(' and ');
const names: [Feature, string][] = [['windup', 'winds up first'], ['pause', 'rests on the way'], ['overshoot', 'goes past the end and springs back']];
/** One plain sentence about what was understood. */
export function describe(s: Spec, name = 'It'): string {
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
