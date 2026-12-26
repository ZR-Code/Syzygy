// Size, rotation and fades on top of a movement. Every layer runs on the movement's clock, so all of them stay lined up.
import { NORMAL, PROPS, type Bezier, type Loop, type Paint, type Part, type Point, type Sample, type Spec, type Take, type Track, type VersionId, type Wipe } from './types.ts';
import { clean, STEP } from './clean.ts';
import { curve, keys, turns } from './fit.ts';
import { bezier, first, INNER, last, partAt, partEnd, pose, settle, spring, still, total, trackAt } from './play.ts';
import { alike, mix } from './paint.ts';
import { adjust, pauses, rule, scale, understand, type Clock } from './understand.ts';

export type LayerId = 'scale' | 'rotate' | 'scaleX' | 'scaleY';
export const LAYERS = ['scale', 'rotate', 'scaleX', 'scaleY'] as const;
/** Things without a handle. They are set at a moment, like everything else. */
export const AMOUNTS = ['rotateX', 'rotateY', 'skewX', 'skewY', 'opacity', 'blur', 'radius', 'shadow', 'reveal'] as const;
export type Amount = (typeof AMOUNTS)[number];
export type Effects = { color?: string } & Partial<Record<Amount, number>>;
export const EFFECTS = [...AMOUNTS, 'color'] as const;
/** What it is when nobody touches it. */
export const plain = (k: Amount, own?: Own) => (k === 'radius' ? own?.radius ?? 0 : NORMAL[k]);
/** What was grabbed first. Everything else follows it. */
export type LeadId = 'move' | LayerId;
export type Start = Point & Record<LayerId, number> & Effects;
/** Where it ends. `x` and `y` are how far it was dragged from where the hand let go. */
export type End = Record<LayerId, number> & Effects & Partial<Point>;
/** `t` is a share of the time the hand took for the movement, pauses included. `v` is how far the pointer was from the normal value, in px. */
export type LayerTake = { samples: { t: number; v: number }[]; /** Where it settles when it clearly ends at normal (or after full turns), in px. */ end: number | null };
type Timed = { t: number; v: number }[];

/** How much 1 px of dragging changes. */
export const UNIT: Record<LayerId, number> = { scale: 1 / 250, rotate: 0.6, scaleX: 1 / 250, scaleY: 1 / 250 };
export const FLOOR = -1 / UNIT.scale, TURN = 360 / UNIT.rotate;
export const toValue = (id: LayerId, v: number) => (id === 'rotate' ? v * UNIT.rotate : Math.max(0, 1 + v * UNIT.scale));
export const toPull = (id: LayerId, value: number) => (id === 'rotate' ? value / UNIT.rotate : (value - 1) / UNIT.scale);

export const span = (c: Clock, kept: boolean) => (kept ? c.hand : c.joined);

/** From a moment in the movement without pauses to the same moment with them. */
export function toHand(c: Clock, ms: number): number {
  if (ms < 0) return ms; if (ms >= c.joined) return c.hand + ms - c.joined; const j = ms / STEP; let lo = 0, hi = c.pos.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (c.pos[m] >= j) hi = m; else lo = m + 1 }
  if (!lo) return 0; const a = c.pos[lo - 1], b = c.pos[lo]; return (lo - 1 + (b > a ? (j - a) / (b - a) : 1)) * STEP;
}

/** What was recorded, as ms on the chosen timeline. */
export function record(c: Clock, kept: boolean, samples: Timed): Timed { return samples.map(s => ({ t: (kept ? s.t : toHand(c, s.t)) / c.hand, v: s.v })) }

/** The other way round. A pause that is taken out takes no time, unless the layer moved during it: then that part keeps a little room instead of jumping. */
export function place(c: Clock, kept: boolean, samples: Timed): Timed {
  const h = samples.map(s => ({ t: s.t * c.hand, v: s.v })); if (kept || !c.rests.length) return h;
  const width = (q: Timed) => (q.length ? Math.max(...q.map(s => s.v)) - Math.min(...q.map(s => s.v)) : 0), all = width(h), mids = c.rests.map(r => c.pos[r.from] * STEP);
  const rests = c.rests.map((r, i) => { const from = r.from * STEP, to = r.to * STEP, at = mids[i], moved = width(h.filter(s => s.t >= from && s.t <= to)), room = moved > 6 ? (Math.min(to - from, 480) * Math.min(1, moved / (all * 0.25))) / 2 : 0;
    return { from, to, at, before: Math.min(room, (at - (mids[i - 1] ?? 0)) / 4), after: Math.min(room, ((mids[i + 1] ?? c.joined) - at) / 4) } });
  return h.map(({ t, v }) => {
    if (t < 0) return { t, v }; // before the movement
    if (t >= c.hand) return { t: c.joined + t - c.hand, v };
    for (const r of rests) if (t >= r.from && t <= r.to) return { t: r.at - r.before + ((r.before + r.after) * (t - r.from)) / (r.to - r.from), v };
    const p = t / STEP, i = Math.min(c.pos.length - 2, Math.floor(p)), j = (c.pos[i] + (c.pos[i + 1] - c.pos[i]) * (p - i)) * STEP;
    for (const r of rests) { if (t < r.from && j > r.at - 2 * r.before) return { t: (j + r.at) / 2 - r.before, v }; if (t > r.to && j < r.at + 2 * r.after) return { t: (j + r.at) / 2 + r.after, v } }
    return { t: j, v };
  });
}

/** Everything further from normal, or closer to it: `r` times as far. Fades, reveals and colors stay, and whole turns stay whole. */
export function stronger<S extends Loose<Start>, E extends Loose<End>>(p: { start: S; end: E; poses: Dot[] }, r: number, own?: Own): { start: S; end: E; poses: Dot[]; /** Kept as they are. */ whole: string[] } {
  const keys = ['x', 'y', 'shake', ...LAYERS, 'rotateX', 'rotateY', 'skewX', 'skewY', 'blur', 'radius', 'shadow'] as const, whole = keys.filter(k => { if (!k.startsWith('rotate')) return false; const a = p.start[k as 'rotate'] ?? 0, b = p.end[k as 'rotate'] ?? 0; return a !== b && a % 360 === 0 && b % 360 === 0 });
  const go = <T extends object>(q: T): T => { const o = { ...q } as Record<string, unknown>; for (const k of keys) { const v = o[k]; if (typeof v !== 'number' || whole.includes(k)) continue; const n = k === 'x' || k === 'y' || k === 'shake' ? 0 : k === 'radius' ? plain(k, own) : NORMAL[k]; o[k] = n + (v - n) * r } return o as T };
  return { start: go(p.start), end: go(p.end), poses: p.poses.map(go), whole };
}

/** Moves a layer onto a new take of the movement, at the same share of what was on screen. */
export function rebase(l: LayerTake, from: Clock, kept: boolean, to: Clock): LayerTake {
  const k = to.joined / span(from, kept); return { ...l, samples: record(to, false, place(from, kept, l.samples).map(s => ({ t: s.t * k, v: s.v }))) };
}

/** Is it back at normal, or at a full turn? Then it is meant to end there exactly. */
export function lands(id: LayerId, v: number[]): number | null {
  const e = v[v.length - 1], goal = id === 'rotate' ? Math.round(e / TURN) * TURN : 0, reach = Math.max(...v.map(q => Math.abs(q - goal)));
  return Math.abs(e - goal) <= Math.min(24, Math.max(6, reach * 0.12)) ? goal : null;
}

/** Works out what one layer was meant to be. Times are in seconds at the pace of the hand. Null when nothing really changed. */
export function readLayer(id: LayerId, l: LayerTake, c: Clock, kept: boolean, simple: boolean): Part | null {
  const s = place(c, kept, l.samples); if (s.length < 2) return null; const T = span(c, kept), goal = l.end ?? s[s.length - 1].v;
  const m = clean({ samples: s.map(q => ({ t: q.t, x: q.v - goal, y: 0 })), entrance: true }); if (!m) return null;
  // Holding still on purpose is part of a layer. A short stumble isn't.
  const stops = pauses(m).filter(p => (p.to - p.from) * STEP >= Math.max(240, T * 0.12)), begin = s[0].t + m.from, end = begin + m.ms, near = simple ? Math.min(220, T * 0.1) : 50;
  /** The layer in one window. Starting earlier or ending later than the hand really moved adds a still stretch. */
  const fit = (from: number, to: number): { part: Part; e: number } => {
    const lead = Math.round(Math.max(0, begin - from) / STEP), tail = Math.round(Math.max(0, to - end) / STEP), x = [...Array(lead).fill(m.x[0]), ...m.x, ...Array(tail).fill(m.x[m.x.length - 1])], duration = Math.max(0.03, (to - from) / 1000);
    const r = rule(x, duration, m.reach, simple ? 'clean' : 'close', stops.map(p => [p.from + lead, p.to + lead])), part = { track: r.track, delay: from / 1000, duration }; let e = 0;
    const lo = Math.min(from, begin), hi = Math.max(to, end); for (let i = 0; i <= 80; i++) { const t = lo + ((hi - lo) * i) / 80, k = Math.min(m.x.length - 1, Math.max(0, Math.round((t - begin) / STEP))); e += (partAt(part, t / 1000) - m.x[k]) ** 2 } return { part, e: Math.sqrt(e / 81) / m.reach };
  };
  // Starting and ending together with the movement is simplest, so that wins when it explains the hand about as well. A hand is always a little late.
  const a = begin < near ? 0 : begin, b = Math.abs(end - T) < near ? T : end, reach = simple ? 0.25 : 0.08, starts = a && a < T * reach ? [0, a] : [a], ends = b < T && T - b < T * reach ? [T, b] : [b];
  const tried = starts.flatMap(q => ends.map(w => ({ ...fit(q, w), extra: Number(q !== a) + Number(w !== b) }))), best = Math.min(...tried.map(q => q.e)), [good, spare] = simple ? [0.03, 0.012] : [0.01, 0.003];
  const { part } = tried.filter(q => q.e <= Math.max(good, best + spare)).sort((p, q) => q.extra - p.extra || p.e - q.e)[0], track = values(id, part.track, goal, simple); return still(track) ? null : { ...part, track };
}

/** From px to size or degrees, on round numbers. */
function values(id: LayerId, k: Track, goal: number, simple: boolean): Track {
  const raw = (k.kind === 'keys' ? k.values : [k.from, k.to]).map(v => toValue(id, v + goal)), wide = Math.max(...raw) - Math.min(...raw);
  const go = (v: number) => { const q = toValue(id, v + goal); if (id !== 'rotate') { const n = simple && wide >= 0.3 ? 20 : 100; return Math.round(q * n) / n } const right = Math.round(q / 90) * 90; if (simple && wide > 30 && Math.abs(q - right) <= 6) return right + 0; const n = simple && wide > 60 ? 5 : 1; return Math.round(q / n) * n + 0 };
  return k.kind === 'keys' ? { ...k, values: k.values.map(go) } : { ...k, from: go(k.from), to: go(k.to) };
}

export const follow = (id: LayerId, start: number, left: number, end = NORMAL[id]) => end + (start - end) * left;
/** What the hand does is added to what a part does already by following. */
export const both = (id: LayerId, under: number, hand: number) => (id === 'rotate' ? under + hand : Math.max(0, under * hand));
/** The two as one rule: the hand's own beats stay, and in between it runs along with the performance. */
function onTop(id: LayerId, under: Part, hand: Part): Part {
  const T = Math.max(partEnd(under), partEnd(hand)), n = 400, at = (t: number) => both(id, partAt(under, t), partAt(hand, t)), v = Array.from({ length: n + 1 }, (_, i) => toPull(id, at((i / n) * T))), marks = (p: Part) => (p.track.kind === 'keys' ? p.track.times.map(t => p.delay + t * p.duration) : [p.delay, partEnd(p)]);
  const size = Math.max(...v) - Math.min(...v), must = [...marks(hand), ...(under.track.kind === 'spring' ? [] : marks(under))].map(t => Math.round((t / T) * n)), nodes = [0, n]; for (const i of [...must, ...turns(v, Math.max(2, size * 0.02))]) if (nodes.every(q => Math.abs(q - i) > n * 0.025)) nodes.push(i); nodes.sort((a, b) => a - b);
  const gapAt = (k: Track) => { let w = 0, i = 0; for (let j = 0; j <= n; j++) { const e = Math.abs(trackAt(k, j, n) - v[j]); if (e > w) { w = e; i = j } } return { w, i } }; let k = keys(v, nodes, false).track, g = gapAt(k);
  // One more point where it is furthest off, for as long as that shows.
  for (let r = 0; r < 6 && g.w > Math.max(1.5, size * 0.02); r++) { const next = [...nodes]; if (next.some(q => Math.abs(q - g.i) < n * 0.02)) break; next.push(g.i); next.sort((a, b) => a - b); const t = keys(v, next, false).track, h = gapAt(t); if (h.w >= g.w) break; nodes.splice(0, nodes.length, ...next); k = t; g = h }
  return { delay: 0, duration: ms(T), track: scale(k, q => round(toValue(id, q), fine[id])) };
}

const cache = new WeakMap<LayerTake, WeakMap<Clock, Map<string, Part | null>>>();
export function layer(id: LayerId, l: LayerTake, c: Clock, kept: boolean, simple: boolean): Part | null {
  let by = cache.get(l); if (!by) cache.set(l, (by = new WeakMap())); let m = by.get(c); if (!m) by.set(c, (m = new Map())); const key = `${kept}${simple}`; if (!m.has(key)) m.set(key, readLayer(id, l, c, kept, simple)); return m.get(key)!;
}

const ms = (v: number) => Math.round(v * 1000) / 1000;
export type Mix = { move: boolean; scale?: Part | null; rotate?: Part | null; scaleX?: Part | null; scaleY?: Part | null; fadeIn: boolean; fadeOut: boolean };
/** Puts the layers on a movement. `seconds` is the length of the timeline the layers were read on; whatever the movement's own length is now, they follow it. */
export function compose(base: Spec, seconds: number, mix: Mix): Spec {
  const k = base.duration / seconds, none: Track = { kind: 'ease', from: 0, to: 0, ease: [0, 0, 1, 1] }, s: Spec = mix.move ? { ...base } : { ...base, x: none, y: none, straight: true, features: [] };
  for (const id of LAYERS) { const p = mix[id]; if (p) s[id] = { delay: ms(p.delay * k), duration: ms(p.duration * k), track: p.track.kind === 'spring' ? { ...p.track, visual: Math.max(0.03, ms(p.track.visual * k)) } : p.track } }
  if (mix.fadeIn || mix.fadeOut) {
    const end = Math.max(mix.move || !LAYERS.some(id => s[id]) ? s.duration : 0, ...LAYERS.map(id => (s[id] ? s[id].delay + s[id].duration : 0))), len = Math.min(end, s.duration) * 0.4, line = [0, 0, 1, 1] as [number, number, number, number], share = Math.round((len / end) * 100) / 100;
    s.opacity = mix.fadeIn && mix.fadeOut ? { delay: 0, duration: ms(end), track: { kind: 'keys', values: [0, 1, 1, 0], times: [0, share, ms(1 - share), 1], eases: [line, line, line] } }
      : { delay: mix.fadeIn ? 0 : ms(end - len), duration: ms(len), track: { kind: 'ease', from: mix.fadeIn ? 0 : 1, to: mix.fadeIn ? 1 : 0, ease: line } };
  }
  return s;
}

/** Softens a rule until the size never goes below zero, however far the movement overshoots. */
function safe(k: Track): Track {
  const ends = k.kind === 'keys' ? { ...k, values: k.values.map(v => Math.max(0, v)) } : { ...k, from: Math.max(0, k.from), to: Math.max(0, k.to) };
  for (let q = 1; q >= 0; q -= 0.05) {
    const soft = ([a, b, c, d]: Bezier): Bezier => { const f = (v: number) => { const w = Math.min(1, Math.max(0, v)); return Math.round((w + (v - w) * q) * 100) / 100 }; return [a, f(b), c, f(d)] };
    const t: Track = ends.kind === 'keys' ? { ...ends, eases: ends.eases.map(soft) } : ends.kind === 'ease' ? { ...ends, ease: soft(ends.ease) } : { ...ends, bounce: Math.round(ends.bounce * q * 100) / 100 }, T = t.kind === 'spring' ? settle(t.bounce, t.visual) : 1;
    let low = 0; for (let i = 0; i <= 200; i++) low = Math.min(low, trackAt(t, (i / 200) * T, T)); if (low > -0.001) return t;
  } return ends;
}
const round = (v: number, n: number) => Math.round(v * n) / n + 0, fine = { scale: 1000, rotate: 10, scaleX: 1000, scaleY: 1000 };

/** A size, an angle or both, set at one moment. `t` is a share of the hand's time, pauses included, so it stays with its moment of the movement. */
export type Dot = { t: number; /** Bends the path: how far from where the hand was. */ x?: number; y?: number; /** Sideways on top of whatever the path does, in px, also after it lands. */ shake?: number; /** A beat of a style. The way out leaves it out: nobody wants to wait for a wobble before something goes. */ beat?: true; /** Put there by itself, so that a change before or after the movement stays there. */ rest?: boolean } & Partial<Record<LayerId, number>> & Effects;
export const holds = (q: Dot) => q.x !== undefined || q.shake !== undefined || [...LAYERS, ...EFFECTS].some(k => q[k] !== undefined);
/** When each pose comes, as a share of the movement's length on the timeline that is playing. Poses set during a pause keep a little room when the pause is taken out. */
export const moments = (c: Clock, kept: boolean, dots: { t: number }[]) => (dots.length ? place(c, kept, dots.map((q, i) => ({ t: q.t, v: i * 100 }))).map(q => q.t / span(c, kept)) : []);
/** And back. */
export const moment = (c: Clock, kept: boolean, u: number) => { const t = u * span(c, kept); return (kept ? t : toHand(c, t)) / c.hand };

/** The speed at each point of a curve that goes through all of them and never past one. */
function slopes(t: number[], v: number[]): number[] {
  const s = v.slice(1).map((q, i) => (q - v[i]) / (t[i + 1] - t[i])); return v.map((_, i) => { if (!i || i === v.length - 1 || s[i - 1] * s[i] <= 0) return 0; const a = t[i] - t[i - 1], b = t[i + 1] - t[i]; return (3 * (a + b)) / ((2 * b + a) / s[i - 1] + (b + 2 * a) / s[i]) });
}
/** One smooth change through every pose, with no bounce of its own. Times are in seconds. */
export function through(pts: { t: number; v: number }[]): Part {
  const T = pts[pts.length - 1].t, n = pts.length - 1, gap = Math.min(0.01, 0.5 / n), times = pts.map(p => Math.round((p.t / T) * 1000) / 1000), v = pts.map(p => p.v); times[0] = 0; times[n] = 1;
  for (let i = 1; i < n; i++) times[i] = Math.max(times[i], times[i - 1] + gap); for (let i = n - 1; i > 0; i--) times[i] = Math.round(Math.min(times[i], times[i + 1] - gap) * 1000) / 1000;
  const m = slopes(times, v), third = (q: number) => Math.round(Math.min(1, Math.max(0, q)) * 100) / 100, eases = v.slice(1).map((q, i): Bezier => { const d = q - v[i], w = times[i + 1] - times[i]; return d ? [0.33, third((m[i] * w) / 3 / d), 0.67, third(1 - (m[i + 1] * w) / 3 / d)] : [0, 0, 1, 1] });
  return { delay: 0, duration: ms(T), track: { kind: 'keys', values: v, times, eases } };
}
/** The few points that hold a performed curve: where it turns, and more only where it would be off. */
export function simplify(v: number[], lim: number): number[] {
  const n = v.length - 1; if (n < 2) return [0, n]; const apart = Math.max(8, n * 0.04); let nodes = turns(v, lim).filter((q, i, a) => !i || q === n || (q - a[i - 1] >= apart / 2 && n - q >= apart / 2));
  for (let r = 0; r < 8; r++) {
    const k = through(nodes.map(i => ({ t: i, v: v[i] }))).track; let w = lim, at = -1; for (let i = 0; i <= n; i++) { const e = Math.abs(trackAt(k, i, n) - v[i]); if (e > w && nodes.every(q => Math.abs(q - i) >= apart)) { w = e; at = i } } if (at < 0) break; nodes = [...nodes, at].sort((a, b) => a - b);
  } return nodes;
}

/** How one step feels, instead of how it was acted out. */
export type Feel = 'smooth' | 'soft' | 'rush' | 'bouncy';
/** A change to the step at `t`, a share of the hand's time. */
export type Step = { t: number; feel?: Feel; speed?: number };
export const FEELS: Record<Exclude<Feel, 'bouncy'>, Bezier> = { smooth: [0.65, 0, 0.35, 1], soft: [0.16, 1, 0.3, 1], rush: [0.7, 0, 0.84, 0] }, BOUNCE = 0.4;
/** One step of the movement, or the rest between two. In seconds from the start of the movement, before and after its changes. */
export type Leg = { from: number; to: number; at: number; till: number; rest: boolean; edit?: Step };
export type Shaped = { spec: Spec; legs: Leg[]; /** From seconds in the performance to seconds now, and back. */ on: (sec: number) => number; back: (sec: number) => number };
const sameWay = (a: Track, b: Track) => (a.kind === 'spring' && b.kind === 'spring') || (a.kind === 'ease' && b.kind === 'ease' && a.ease.every((v, i) => v === b.ease[i]));

/** The movement with its steps changed. */
export function shape(raw: Spec, clock: Clock, kept: boolean, steps: Step[] = []): Shaped {
  const d = raw.duration, legs: Leg[] = []; let a = 0; for (const [p, q] of [...(raw.cuts ?? []), [1, 1]]) { legs.push({ from: a * d, to: p * d, at: 0, till: 0, rest: false }); if (q > p) legs.push({ from: p * d, to: q * d, at: 0, till: 0, rest: true }); a = q }
  if (steps.length) { const sorted = [...steps].sort((p, q) => p.t - q.t), us = moments(clock, kept, sorted); sorted.forEach((s, i) => { const l = legs.find(l => us[i] * d < l.to) ?? legs[legs.length - 1]; if (!l.rest || !s.feel) l.edit = s }) }
  let t = 0; for (const l of legs) { l.at = t; t += (l.to - l.from) / (l.edit?.speed ?? 1); l.till = t } const D = ms(t), move = (sec: number, f: 'from' | 'at', e: 'to' | 'till', g: 'at' | 'from', h: 'till' | 'to') => { if (sec <= 0) return sec; const l = legs.find(q => sec < q[e]); return l ? l[g] + ((sec - l[f]) / (l[e] - l[f] || 1)) * (l[h] - l[g]) : sec - legs[legs.length - 1][e] + legs[legs.length - 1][h] };
  const on = (sec: number) => move(sec, 'from', 'to', 'at', 'till'), back = (sec: number) => move(sec, 'at', 'till', 'from', 'to'); if (!legs.some(l => l.edit)) return { spec: raw, legs, on: v => v, back: v => v };
  const time = (u: number) => Math.round((on(u * d) / D) * 1000) / 1000, k1 = D / d, stretch = (k: Track): Track => (k.kind === 'keys' ? { ...k, times: k.times.map((u, i) => (i === k.times.length - 1 ? 1 : time(u))) } : k.kind === 'spring' ? { ...k, visual: Math.max(0.03, ms(k.visual * k1)) } : k);
  let s: Spec = { ...raw, duration: D, x: stretch(raw.x), y: stretch(raw.y), ...(raw.lead && { lead: stretch(raw.lead) }), ...(raw.cuts && { cuts: raw.cuts.map(([p, q]): [number, number] => [time(p), time(q)]) }) };
  for (const [i, l] of legs.entries()) if (l.edit?.feel && !l.rest) s = refeel(s, i ? time(l.from / d) : 0, i === legs.length - 1 ? 1 : time(l.to / d), l.edit.feel);
  return { spec: s, legs, on, back };
}

/** How long it seems to take: a spring looks finished before it has settled. */
export const seems = (s: Spec) => Math.max(...[s.x, s.y].map(k => (k.kind === 'spring' && k.from !== k.to ? k.visual : 0))) || s.duration;
/** The speed that makes it take exactly this long. */
export const speedFor = (raw: Spec, clock: Clock, kept: boolean, steps: Step[], bounce: number | null, length: number) => seems(shape(adjust(raw, 1, bounce), clock, kept, steps).spec) / length;

/** Gives the stretch between two shares of the time another feel. The path stays where it was. */
function refeel(s: Spec, from: number, to: number, feel: Feel): Spec {
  const D = s.duration, L = s.lead!, movers = [s.x, s.y].filter(k => !still(k)), e = (u: number) => (u >= 1 ? 1 : feel === 'bouncy' ? spring(BOUNCE, 0.44, u) : bezier(FEELS[feel], u));
  if (from === 0 && to === 1 && movers.every(k => k.kind !== 'keys') && (movers.length < 2 || sameWay(s.x, s.y))) { const go = (k: Track): Track => (k.kind === 'keys' ? go({ kind: 'ease', from: first(k), to: last(k), ease: [0, 0, 1, 1] }) : k.from === k.to ? k : feel === 'bouncy' ? { kind: 'spring', from: k.from, to: k.to, bounce: BOUNCE, visual: ms(D * 0.6) } : { kind: 'ease', from: k.from, to: k.to, ease: FEELS[feel] }); return { ...s, x: go(s.x), y: go(s.y), lead: go(L) } }
  type K = Extract<Track, { kind: 'keys' }>; const full = (k: Track): K => (k.kind === 'keys' ? k : k.kind === 'ease' ? { kind: 'keys', values: [k.from, k.to], times: [0, 1], eases: [k.ease] } : curve(u => (u >= 1 ? k.to : trackAt(k, u * D, D)), [], Math.max(0.004, Math.abs(k.to - k.from) * 0.004)));
  const x = full(s.x), y = full(s.y), lead = full(L), near = (k: K, u: number) => k.times.reduce((b, q, i) => (Math.abs(q - u) < Math.abs(k.times[b] - u) ? i : b), 0), span = (k: K) => [near(k, from), near(k, to)] as const, one = (k: K) => { const [i, j] = span(k); return j === i + 1 }, flat = (k: K) => { const [i, j] = span(k); return one(k) && k.values[i] === k.values[j] }, ease = (k: K) => String(k.eases[span(k)[0]]);
  const put = (k: K, g: (u: number) => number, lim: number, plain: boolean): K => { const [i, j] = span(k), sub = plain ? { values: [k.values[i], k.values[j]], times: [0, 1], eases: [FEELS[feel as 'soft']] } : curve(g, [], lim); return { kind: 'keys', values: [...k.values.slice(0, i), k.values[i], ...sub.values.slice(1, -1), ...k.values.slice(j)], times: [...k.times.slice(0, i + 1), ...sub.times.slice(1, -1).map(t => Math.round((from + t * (to - from)) * 1000) / 1000), ...k.times.slice(j)], eases: [...k.eases.slice(0, i), ...sub.eases, ...k.eases.slice(j)] } };
  const direct = (k: K, lim: number) => { const [i, j] = span(k), a = k.values[i], b = k.values[j]; return flat(k) ? k : put(k, u => a + (b - a) * e(u), lim, feel !== 'bouncy') };
  if (one(x) && one(y) && (flat(x) || flat(y) || ease(x) === ease(y))) return { ...s, x: direct(x, 0.6), y: direct(y, 0.6), lead: one(lead) ? direct(lead, 0.004) : lead };
  // Along the path as it was acted out, at the new pace.
  const N = 400, pt = (k: K, p: number) => trackAt(k, from + p * (to - from), 1), px = Array.from({ length: N + 1 }, (_, i) => pt(x, i / N)), py = Array.from({ length: N + 1 }, (_, i) => pt(y, i / N)), far = [0]; for (let i = 1; i <= N; i++) far.push(far[i - 1] + Math.hypot(px[i] - px[i - 1], py[i] - py[i - 1])); const all = far[N] || 1;
  const walk = (v: number[]) => (u: number) => { const p = e(u) * all; if (p >= all) { const i = Math.max(0, far.findIndex(q => q >= all * 0.93)); return v[N] + ((v[N] - v[i]) / (all - far[i] || 1)) * (p - all) } let i = far.findIndex(q => q >= p); if (i < 1) return v[0]; const w = (p - far[i - 1]) / (far[i] - far[i - 1] || 1); return v[i - 1] + (v[i] - v[i - 1]) * w }, pl = Array.from({ length: N + 1 }, (_, i) => pt(lead, i / N));
  return { ...s, x: flat(x) ? x : put(x, walk(px), 0.8, false), y: flat(y) ? y : put(y, walk(py), 0.8, false), lead: put(lead, walk(pl), 0.004, false) };
}

/** Takes the movement through where it was dragged to, and on to where it ends now. */
/** A bend stays inside its own step. */
function bent(s: Spec, bumps: { t: number; x: number; y: number }[], end: Point): Spec {
  const pts = bumps.length ? [...bumps, ...[...new Set((s.cuts ?? []).flat())].map(u => ({ t: u * s.duration, x: 0, y: 0 })).filter(q => bumps.every(b => Math.abs(b.t - q.t) > 0.012))].sort((a, b) => a.t - b.t) : [];
  if (!pts.length && !end.x && !end.y) return s; const L = s.lead!, D = pts.length ? Math.max(s.duration, total({ ...s, scale: undefined, rotate: undefined })) : s.duration;
  const go = (k: Track, id: 'x' | 'y'): Track => {
    const E = end[id], off = pts.length ? through([{ t: 0, v: 0 }, ...pts.map(p => ({ t: p.t, v: p[id] })), { t: D, v: 0 }]) : null; if (!E && !(off && pts.some(p => p[id])) && (k.kind !== 'ease' || D === s.duration || still(k)) && (k.kind !== 'keys' || D === s.duration)) return k;
    if (!off && k.kind !== 'keys' && !still(k)) return { ...k, to: round(k.to + E, 1) }; if (!off && still(k)) return scale(L, q => round(first(k) + E * (1 - q), 10));
    return curve(u => (u >= 1 ? last(k) + E : trackAt(k, u * D, s.duration) + (off ? partAt(off, u * D) : 0) + E * (1 - trackAt(L, u * D, s.duration))), [...(k.kind === 'keys' ? k.times.map(t => (t * s.duration) / D) : []), ...pts.map(p => p.t / D)], 0.8);
  };
  const x = go(s.x, 'x'), y = go(s.y, 'y'); return { ...s, duration: ms(D), x, y, straight: s.straight && !pts.length, features: pts.length && !s.cuts ? [...s.features.filter(f => f !== 'curve'), 'curve'] : s.features };
}

/** Shakes it sideways on top of its movement. What comes after the movement is simply added to its end, so the movement itself stays exactly as it was. */
function shaken(s: Spec, all: { t: number; v: number }[]): Spec {
  if (!all.some(p => p.v)) return s; const a = all[0], z = all[all.length - 1], pts = [...(a.v ? [{ t: Math.max(0, a.t - 0.06), v: 0 }] : []), ...all, ...(z.v ? [{ t: z.t + 0.08, v: 0 }] : [])]; const d = s.duration, T = pts[pts.length - 1].t, still0 = still(s.x) && still(s.y), D = ms(Math.max(T, still0 ? 0 : total({ ...s, wait: undefined, loop: undefined, ...Object.fromEntries(PROPS.map(k => [k, undefined])) }))), from = Math.max(0, pts[0].t), hand = through([{ t: 0, v: 0 }, ...pts.map(p => ({ t: p.t - from, v: p.v })).filter(p => p.t > 0), ...(T < D - 0.002 ? [{ t: D - from, v: 0 }] : [])]).track as Extract<Track, { kind: 'keys' }>;
  const n4 = (v: number) => Math.round(v * 1e4) / 1e4, late = (k: Track) => { const q = k.kind === 'keys' ? k : { values: [first(k), last(k)], times: [0, 1], eases: [k.kind === 'ease' ? k.ease : FLAT] }; return { values: q.values, times: q.times.map(t => n4((t * d) / D)), eases: q.eases } }, tail = hand.times.slice(1).map(t => n4((from + t * (D - from)) / D)); tail[tail.length - 1] = 1;
  const x: Track = still(s.x) ? { kind: 'keys', values: [...(from ? [first(s.x)] : []), ...hand.values.map(v => round(first(s.x) + v, 10))], times: [0, ...(from ? [n4(from / D)] : []), ...tail], eases: [...(from ? [FLAT] : []), ...hand.eases] }
    : s.x.kind !== 'spring' && from >= d - 1e-6 ? (q => ({ kind: 'keys', values: [...q.values, ...(from > d + 1e-6 ? [last(s.x)] : []), ...hand.values.slice(1).map(v => round(last(s.x) + v, 10))], times: [...q.times, ...(from > d + 1e-6 ? [n4(from / D)] : []), ...tail], eases: [...q.eases, ...(from > d + 1e-6 ? [FLAT] : []), ...hand.eases] }))(late(s.x))
    : curve(u => (u >= 1 ? last(s.x) : trackAt(s.x, u * D, d)) + trackAt(hand, u * D - from, D - from), [...(s.x.kind === 'keys' ? s.x.times.map(t => (t * d) / D) : [d / D]), ...pts.map(p => p.t / D)], 0.6, 32);
  const y: Track = s.y.kind === 'spring' || still(s.y) || D === d ? s.y : (q => ({ kind: 'keys', values: [...q.values, last(s.y)], times: [...q.times, 1], eases: [...q.eases, FLAT] }))(late(s.y));
  return { ...s, duration: D, x, y, straight: s.straight && still(s.y), features: still0 ? ['shake'] : [...s.features, 'rattle'] };
}
const FLAT: Bezier = [0, 0, 1, 1];

export type Own = { radius: number; color: string; paint: Paint; /** Its box shadow, as CSS. */ shadow?: string };
type Loose<T> = Omit<T, 'scaleX' | 'scaleY'> & { scaleX?: number; scaleY?: number };
export type Play = { start: Loose<Start>; lead: LeadId; fade: boolean; fadeIn?: boolean; fadeOut?: boolean; /** Parts recorded on top, in takes from before there were poses. */ hands?: Partial<Record<LayerId, LayerTake | null>>; hidden: Partial<Record<LeadId, boolean>>; poses?: Dot[]; end?: Loose<End>; /** The leading size or angle was turned into poses. */ baked?: boolean; steps?: Step[]; /** It fades out over the whole way, like a fade in backwards. */ leaves?: boolean; /** What the element looks like by itself. */ own?: Own; /** The point it turns around, in %. */ origin?: [number, number]; /** Which way it is revealed. */ wipe?: Wipe; /** Seconds before it starts, and how often it plays. */ delay?: number; loop?: Loop | null };
/** The same animation with every part running from the first moment to the last, so that all of them repeat together. */
export function even(s: Spec): Spec {
  const T = total(s), flat: Bezier = [0, 0, 1, 1]; const go = (k: Track, delay: number, duration: number, lim: number): Track => {
    if (still(k)) return { kind: 'ease', from: first(k), to: first(k), ease: flat }; if (k.kind === 'spring') { const f = (t: number) => trackAt(k, Math.max(0, t - delay), duration); return delay > T * 0.001 ? go(curve(u => f(delay + u * (T - delay)), [], lim, 24), delay, T - delay, lim) : curve(u => f(u * T), [], lim, 24) }
    if (Math.abs(delay) < 1e-4 && Math.abs(duration - T) < 6e-4) return k; const q = k.kind === 'ease' ? { values: [k.from, k.to], times: [0, 1], eases: [k.ease] } : k, times = q.times.map(u => Math.round(((delay + u * duration) / T) * 1e4) / 1e4), values = [...q.values], eases = [...q.eases];
    if (times[0] > 0) { times.unshift(0); values.unshift(values[0]); eases.unshift(flat) } if (times[times.length - 1] < 1) { times.push(1); values.push(values[values.length - 1]); eases.push(flat) } return { kind: 'keys', values, times, eases };
  };
  const r: Spec = { ...s, duration: T, x: go(s.x, s.wait ?? 0, s.duration, 0.5), y: go(s.y, s.wait ?? 0, s.duration, 0.5) }; delete r.wait; for (const k of PROPS) { const p = s[k]; if (p) r[k] = { delay: 0, duration: T, track: go(p.track, p.delay, p.duration, k.startsWith('scale') || k === 'opacity' ? 0.003 : k === 'color' ? 0.01 : 0.25) } } return r;
}
/** Two fades at once, as one. */
function times(a: Part, b: Part): Part {
  const t0 = Math.min(a.delay, b.delay), T = Math.max(partEnd(a), partEnd(b)) - t0, marks = [a, b].flatMap(p => (p.track.kind === 'keys' ? p.track.times.map(t => p.delay + t * p.duration) : [p.delay, partEnd(p)])).map(t => (t - t0) / T).filter(u => u > 0 && u < 1), go = (v: number) => Math.min(1, Math.max(0, v));
  return { delay: ms(t0), duration: ms(T), track: curve(u => go(partAt(a, t0 + u * T)) * go(partAt(b, t0 + u * T)), marks, 0.012) };
}
/** The whole animation: the performance leads, the rest follows from its start, and what was acted out separately goes on top. `raw` is the performance after the sliders. */
export function perform(raw: Spec, clock: Clock, kept: boolean, simple: boolean, p: Play): Spec {
  const made = shape(raw, clock, kept, p.steps), { lead: id, hidden } = p, start: Start = { scaleX: 1, scaleY: 1, ...p.start }, end: End = { scale: 1, rotate: 0, scaleX: 1, scaleY: 1, ...p.end }, dots = p.poses ?? [], when = moments(clock, kept, dots).map(u => made.on(u * raw.duration)), land = total(made.spec);
  const bumps = id === 'move' ? dots.flatMap((q, i) => (q.x === undefined && q.y === undefined ? [] : [{ t: when[i], x: q.x ?? 0, y: q.y ?? 0 }])).filter(q => q.t > 0 && q.t < land) : [], base = made.spec, along = !!p.leaves && !!p.fadeOut && !p.fade && !p.fadeIn;
  const L = base.lead!, by = (f: (left: number) => number) => scale(L, f), parts: Partial<Record<LayerId | Amount | 'color', Part>> = {}, d = base.duration, hand: Partial<Record<LayerId, Part | null>> = {}, longer = d / (span(clock, kept) / 1000);
  const inside = when.filter(t => t <= land + 1e-6), far = Math.max(land, ...inside.map(t => t + d * 0.15)), room = Math.min(0.2, Math.max(0.08, d * 0.2)), wait = ms(Math.max(0, -Math.min(0, ...when.filter((_, i) => holds(dots[i]))) + (when.some(t => t < 0) ? room : 0)));
  /** Smoothly through every value, from the start to the end. What comes before or after the movement gets its own time there. */
  const run = (pts: { t: number; v: number }[], a: number, b: number): Part => { const t0 = pts.some(q => q.t < 0) ? -wait : 0, out = Math.max(...pts.map(q => q.t)), t1 = out > land + 1e-6 ? out + Math.max(0.12, d * 0.15) : far, q = through([{ t: 0, v: a }, ...pts.map(q => ({ t: q.t - t0, v: q.v })), { t: t1 - t0, v: b }]); return { ...q, delay: t0 } };
  for (const k of LAYERS) {
    if (hidden[k]) continue; const moved = start[k] !== end[k], take = p.hands?.[k], pts = dots.flatMap((q, i) => (q[k] === undefined ? [] : [{ t: when[i], v: q[k] }]));
    if (k === id && !p.baked) { const n = simple ? (k === 'rotate' ? 1 : 100) : fine[k]; parts[k] = { delay: 0, duration: d, track: scale(base.x, v => round(k === 'rotate' ? v * UNIT.rotate : 1 + v * UNIT.scale, n)) } }
    else if (pts.length || (k === id && moved)) { const q = run(pts, start[k], end[k]); parts[k] = q; hand[k] = { ...q, delay: Math.max(0, q.delay) / longer, duration: q.duration / longer } }
    else {
      const own: Part = { delay: 0, duration: d, track: by(q => round(follow(k, start[k], q, end[k]), fine[k])) }, h = take && layer(k, take, clock, kept, simple); if (!h) { if (moved || end[k] !== NORMAL[k]) parts[k] = own; continue }
      if (moved) parts[k] = onTop(k, own, compose(base, span(clock, kept) / 1000, { move: true, [k]: h, fadeIn: false, fadeOut: false })[k]!); else hand[k] = h;
    }
  }
  const look: Pick<Spec, 'palette' | 'paint'> = {};
  for (const k of AMOUNTS) { const n = plain(k, p.own), a = start[k] ?? n, b = end[k] ?? n, pts = dots.flatMap((q, i) => (q[k] === undefined ? [] : [{ t: when[i], v: q[k] }])); if (pts.some(q => q.v !== n) || a !== n || b !== n) parts[k] = run(pts, a, b) }
  { const n = p.own?.color ?? '#000000', a = start.color ?? n, b = end.color ?? n, pts = dots.flatMap((q, i) => (q.color === undefined ? [] : [{ t: when[i], c: q.color }])), all = [a, ...pts.map(q => q.c), b]; if (all.some(c => c !== n)) { parts.color = run(pts.map((q, i) => ({ t: q.t, v: i + 1 })), 0, all.length - 1); look.palette = alike(all); look.paint = p.own?.paint ?? 'backgroundColor' } }
  const mine = id === 'move' ? base : { ...base, x: by(q => round(start.x * q + (end.x ?? 0) * (1 - q), 1)), y: by(q => round(start.y * q + (end.y ?? 0) * (1 - q), 1)), straight: true };
  const s = { ...bent(compose(mine, span(clock, kept) / 1000, { ...hand, move: !hidden.move, fadeIn: !!p.fadeIn || (p.fade && !!p.fadeOut), fadeOut: !!p.fadeOut && !along }), hidden.move ? [] : bumps, id === 'move' && !hidden.move ? { x: end.x ?? 0, y: end.y ?? 0 } : { x: 0, y: 0 }), ...look }; Object.assign(s, shaken(s, dots.flatMap((q, i) => (q.shake === undefined || when[i] < 0 ? [] : [{ t: when[i], v: q.shake }]))));
  const { opacity: dim, ...rest } = parts; Object.assign(s, rest); if (s.shadow) s.cast = p.own?.paint === 'color' ? { on: 'textShadow', own: '' } : { on: 'boxShadow', own: p.own?.shadow ?? '' }; if (s.reveal) s.wipe = p.wipe ?? 'right';
  for (const k of ['scale', 'scaleX', 'scaleY', 'blur', 'radius', 'shadow'] as const) if (s[k]) s[k] = { ...s[k], track: safe(s[k].track) };
  if (along) s.opacity = { delay: 0, duration: d, track: by(q => round(Math.min(1, Math.max(0, q)), 100)) };
  if (p.fade && !p.fadeOut) s.opacity = { delay: 0, duration: d, track: by(q => round(Math.min(1, Math.max(0, 1 - q)), 100)) };
  for (const k of LAYERS) if (s[k] && still(s[k].track) && first(s[k].track) === NORMAL[k]) delete s[k];
  if (p.origin && (p.origin[0] !== 50 || p.origin[1] !== 50) && (s.scale || s.rotate || INNER.some(k => s[k]))) s.origin = p.origin;
  // Fades wait for what comes after the movement, and begin with what comes before it.
  const late = Math.max(0, ...Object.values(parts).map(q => partEnd(q))) - Math.max(land, s.opacity ? partEnd(s.opacity) : 0); if (s.opacity && (late > 0 || wait) && !along && !(p.fade && !p.fadeOut)) { const o = s.opacity, more = Math.max(0, late); if (o.track.kind === 'keys') { const T = o.duration + wait + more, edge = o.track.times[1] * o.duration; s.opacity = { delay: -wait, duration: ms(T), track: { ...o.track, times: [0, ms(edge / T), ms(1 - edge / T), 1] } } } else s.opacity = { ...o, delay: first(o.track) ? ms(o.delay + more) : -wait } }
  if (wait) { s.wait = wait; for (const k of [...LAYERS, ...EFFECTS, 'opacity'] as const) if (s[k]) s[k] = { ...s[k], delay: ms(s[k].delay + wait) } }
  if (dim) { const d = { ...dim, delay: ms(dim.delay + wait) }; s.opacity = s.opacity ? times(s.opacity, d) : d }
  if (p.delay) s.delay = p.delay; if (p.loop && p.loop.times !== 1) s.loop = p.loop; return s;
}
/** The color at a moment, for the page and its control. */
export const colorAt = (s: Spec, t: number): string | null => { if (!s.palette || !s.color) return null; const v = Math.min(s.palette.length - 1, Math.max(0, pose(s, t).color)), i = Math.min(s.palette.length - 2, Math.floor(v)); return mix(s.palette[i], s.palette[i + 1], v - i) };

/** The same performance from another start. The path keeps its shape and its end. */
export function restart(samples: Sample[], from: Point, to: Point, end: Point): Sample[] {
  const a = { x: from.x - end.x, y: from.y - end.y }, b = { x: to.x - end.x, y: to.y - end.y }, d = a.x * a.x + a.y * a.y, t0 = samples[0].t, T = samples[samples.length - 1].t - t0 || 1; let reach = 0; for (const s of samples) reach = Math.max(reach, Math.hypot(s.x - end.x, s.y - end.y));
  if (d < 144 || Math.sqrt(d) < reach * 0.35) return samples.map(s => { const q = (1 - (s.t - t0) / T) ** 2; return { t: s.t, x: s.x + (to.x - from.x) * q, y: s.y + (to.y - from.y) * q } });
  const re = (b.x * a.x + b.y * a.y) / d, im = (b.y * a.x - b.x * a.y) / d; return samples.map(s => { const x = s.x - end.x, y = s.y - end.y; return { t: s.t, x: end.x + x * re - y * im, y: end.y + x * im + y * re } });
}

/** A saved take, from any version of Syzygy. */
export type Saved = { take: Take; start: Point & Partial<Record<LayerId, number>> & Effects; version: VersionId; speed: number; /** Exact seconds, instead of a speed. */ length?: number; bounce: number | null; pauses?: boolean; lead?: LeadId; fade?: boolean; fadeIn?: boolean; fadeOut?: boolean; layers?: Partial<Record<LayerId, LayerTake | null>>; muted?: Partial<Record<LeadId, boolean>>; /** The performance was deleted, in takes from before there were steps. */ gone?: boolean; poses?: Dot[]; end?: Partial<End>; baked?: boolean; steps?: Step[]; own?: Own; origin?: [number, number]; wipe?: Wipe; delay?: number; loop?: Loop | null };
/** Everything a saved take needs to play, with what older ones didn't have yet filled in. */
export function playOf(t: Saved): Play {
  const lead = t.lead ?? 'move', hidden = { move: false, scale: false, rotate: false, ...t.muted }; if (t.gone) hidden[lead] = true;
  return { start: { scale: 1, rotate: 0, scaleX: 1, scaleY: 1, ...t.start }, end: { scale: 1, rotate: 0, scaleX: 1, scaleY: 1, ...t.end }, lead, fade: !!t.fade, fadeIn: !!t.fadeIn, fadeOut: !!t.fadeOut, hands: t.layers, hidden, poses: t.poses ?? [], baked: !!t.baked, steps: t.steps ?? [], ...(t.take?.back && { leaves: true }), ...(t.own && { own: t.own }), ...(t.origin && { origin: t.origin }), ...(t.wipe && { wipe: t.wipe }), ...(t.delay && { delay: t.delay }), ...(t.loop && { loop: t.loop }) };
}
/** What a saved take looks like. */
export function open(t: Saved): Spec | null {
  const g = understand(t.take); if (!g) return null; const kept = !!t.pauses && !!g.kept, raw = (kept ? g.kept! : g.joined)[t.version]; return perform(adjust(raw, t.length ? speedFor(raw, g.clock, kept, t.steps ?? [], t.bounce, t.length) : t.speed, t.bounce), g.clock, kept, t.version !== 'close', playOf(t));
}
