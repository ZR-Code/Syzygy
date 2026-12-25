// What an animation looks like at a given moment. The preview and both exports are held to this.
import { NORMAL, PROPS, type Bezier, type Cast, type Part, type Point, type Pose, type Spec, type Track, type Wipe } from './types.ts';

export function bezier([x1, y1, x2, y2]: Bezier, u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (x1 === y1 && x2 === y2) return u;
  const at = (a: number, b: number, s: number) => ((1 - 3 * b + 3 * a) * s + (3 * b - 6 * a)) * s * s + 3 * a * s;
  let lo = 0, hi = 1, s = u;
  for (let i = 0; i < 40; i++) {
    const x = at(x1, x2, s);
    if (Math.abs(x - u) < 1e-7) break;
    if (x < u) lo = s; else hi = s;
    s = (lo + hi) / 2;
  }
  return at(y1, y2, s);
}

/** Progress of a spring from 0 to 1, by the same formula Motion uses for `visualDuration` and `bounce`. */
export function spring(bounce: number, visual: number, t: number): number {
  if (t <= 0) return 0;
  const z = Math.max(1 - bounce, 0.05), w = (2 * Math.PI) / (visual * 1.2);
  if (z >= 1) return 1 - Math.exp(-w * t) * (1 + w * t);
  const d = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (((z * w) / d) * Math.sin(d * t) + Math.cos(d * t));
}

/** Seconds until a spring stays within 0.1% of its target. */
export function settle(bounce: number, visual: number): number {
  const z = Math.max(1 - bounce, 0.05), w = (2 * Math.PI) / (visual * 1.2);
  if (z >= 0.999) return 9.24 / w;
  return Math.log(1000 / Math.sqrt(1 - z * z)) / (z * w);
}

export function trackAt(k: Track, t: number, duration: number): number {
  if (k.kind === 'spring') return k.from + (k.to - k.from) * spring(k.bounce, k.visual, t);
  const u = duration <= 0 ? 1 : Math.min(1, Math.max(0, t / duration));
  if (k.kind === 'ease') return k.from + (k.to - k.from) * bezier(k.ease, u);
  const { values: v, times, eases } = k;
  if (u <= times[0]) return v[0];
  let i = times.length - 2;
  while (i > 0 && u < times[i]) i--;
  const span = times[i + 1] - times[i];
  return v[i] + (v[i + 1] - v[i]) * bezier(eases[i], span <= 0 ? 1 : (u - times[i]) / span);
}

export const at = (s: Spec, t: number): Point => ({ x: trackAt(s.x, t - (s.wait ?? 0), s.duration), y: trackAt(s.y, t - (s.wait ?? 0), s.duration) });
export const first = (k: Track) => (k.kind === 'keys' ? k.values[0] : k.from);
export const last = (k: Track) => (k.kind === 'keys' ? k.values[k.values.length - 1] : k.to);
const length = (k: Track, d: number) => (k.kind === 'spring' && k.from !== k.to ? settle(k.bounce, k.visual) : k.kind === 'spring' ? 0 : d);
/** Never changes. */
export const still = (k: Track) => (k.kind === 'keys' ? k.values.every(v => v === k.values[0]) : k.from === k.to);
/** A layer at a given moment. It waits at its first value until it begins. */
export const partAt = (p: Part, t: number) => trackAt(p.track, t - p.delay, p.duration);
export const pose = (s: Spec, t: number): Pose => { const r: Pose = { ...NORMAL, ...at(s, t) }; for (const k of PROPS) if (s[k]) r[k] = partAt(s[k], t); for (const k of ['scale', 'scaleX', 'scaleY', 'blur', 'shadow'] as const) r[k] = Math.max(0, r[k]); r.opacity = Math.min(1, Math.max(0, r.opacity)); return r };
export const partEnd = (p: Part) => p.delay + length(p.track, p.duration);
/** Seconds until everything has come to rest. */
export const total = (s: Spec) => { const parts = PROPS.flatMap(k => (s[k] ? [partEnd(s[k])] : [])), moves = parts.length && still(s.x) && still(s.y) ? 0 : (s.wait ?? 0) + Math.max(length(s.x, s.duration), length(s.y, s.duration)); const T = Math.max(moves, ...parts, 0.05); return s.loop ? Math.round(T * 1000) / 1000 : T }; // rounds add up, so one is as long as the code says: whole milliseconds

/** The moment of one round that is showing `t` seconds after it was started, with its delay and its repeats. */
export function round(s: Spec, t: number): number {
  const T = total(s), u = t - (s.delay ?? 0); if (u <= 0) return 0; if (!s.loop) return Math.min(T, u); const n = Math.floor(u / T + 1e-9), p = u - n * T; if (s.loop.times && n >= s.loop.times) return stop(s); return s.loop.back && n % 2 ? T - p : p;
}
/** Where in its round it stays in the end. Back and forth an even number of times ends where it began. */
export const stop = (s: Spec) => (s.loop?.back && s.loop.times && s.loop.times % 2 === 0 ? 0 : total(s));
/** Seconds from start to rest, with everything. */
export const whole = (s: Spec) => (s.delay ?? 0) + total(s) * (s.loop ? s.loop.times || Infinity : 1);

/** How far away the eye is, in px, when something tilts. */
export const EYE = 600;
export const INNER = ['rotateX', 'rotateY', 'skewX', 'skewY', 'scaleX', 'scaleY'] as const;
/** Tilt, skew and stretch as one CSS transform. It comes after moving, turning and resizing. */
export const inner = (p: Pose, stretch = true) => [(p.rotateX || p.rotateY) && `perspective(${EYE}px) rotateX(${p.rotateX}deg) rotateY(${p.rotateY}deg)`, p.skewX && `skewX(${p.skewX}deg)`, p.skewY && `skewY(${p.skewY}deg)`, stretch && (p.scaleX !== 1 || p.scaleY !== 1) && `scale(${p.scaleX}, ${p.scaleY})`].filter(Boolean).join(' ');
const r2 = (v: number) => Math.round(v * 100) / 100 + 0;
/** The higher it is lifted, the further and softer its shadow. It comes on top of the shadow it has. */
export const shadow = (v: number, c?: Cast) => `${c?.own ? `${c.own}, ` : ''}0px ${r2(v * 0.6)}px ${r2(v * 1.2)}px rgba(10, 16, 30, ${Math.round(v * 6) / 1000})`;
/** What is hidden, from one side or from all of them. */
export const clip = (v: number, way: Wipe = 'right') => { const q = `${r2(way === 'middle' ? v / 2 : v)}%`, o = '-100%'; return way === 'middle' ? `inset(${q})` : `inset(${way === 'up' ? q : o} ${way === 'right' ? q : o} ${way === 'down' ? q : o} ${way === 'left' ? q : o})` };
