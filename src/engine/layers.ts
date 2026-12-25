// Size, rotation and fades on top of a movement. Every layer runs on the movement's clock, so all of them stay lined up.
import { NORMAL, type Bezier, type Part, type Point, type Sample, type Spec, type Take, type Track, type VersionId } from './types.ts';
import { clean, STEP } from './clean.ts';
import { keys, turns } from './fit.ts';
import { first, partAt, partEnd, settle, still, total, trackAt } from './play.ts';
import { adjust, pauses, rule, scale, understand, type Clock } from './understand.ts';

export type LayerId = 'scale' | 'rotate';
/** What was grabbed first. Everything else follows it. */
export type LeadId = 'move' | LayerId;
export type Start = Point & Record<LayerId, number>;
/** `t` is a share of the time the hand took for the movement, pauses included. `v` is how far the pointer was from the normal value, in px. */
export type LayerTake = { samples: { t: number; v: number }[]; /** Where it settles when it clearly ends at normal (or after full turns), in px. */ end: number | null };
type Timed = { t: number; v: number }[];

/** How much 1 px of dragging changes. */
export const UNIT: Record<LayerId, number> = { scale: 1 / 250, rotate: 0.6 };
export const FLOOR = -1 / UNIT.scale, TURN = 360 / UNIT.rotate;
export const toValue = (id: LayerId, v: number) => (id === 'scale' ? Math.max(0, 1 + v * UNIT.scale) : v * UNIT.rotate);
export const toPull = (id: LayerId, value: number) => (id === 'scale' ? (value - 1) / UNIT.scale : value / UNIT.rotate);

export const span = (c: Clock, kept: boolean) => (kept ? c.hand : c.joined);

/** From a moment in the movement without pauses to the same moment with them. */
export function toHand(c: Clock, ms: number): number {
  if (ms >= c.joined) return c.hand + ms - c.joined; const j = ms / STEP; let lo = 0, hi = c.pos.length - 1;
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
    if (t >= c.hand) return { t: c.joined + t - c.hand, v };
    for (const r of rests) if (t >= r.from && t <= r.to) return { t: r.at - r.before + ((r.before + r.after) * (t - r.from)) / (r.to - r.from), v };
    const p = t / STEP, i = Math.min(c.pos.length - 2, Math.floor(p)), j = (c.pos[i] + (c.pos[i + 1] - c.pos[i]) * (p - i)) * STEP;
    for (const r of rests) { if (t < r.from && j > r.at - 2 * r.before) return { t: (j + r.at) / 2 - r.before, v }; if (t > r.to && j < r.at + 2 * r.after) return { t: (j + r.at) / 2 + r.after, v } }
    return { t: j, v };
  });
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
  const go = (v: number) => { const q = toValue(id, v + goal); if (id === 'scale') { const n = simple && wide >= 0.3 ? 20 : 100; return Math.round(q * n) / n } const right = Math.round(q / 90) * 90; if (simple && wide > 30 && Math.abs(q - right) <= 6) return right + 0; const n = simple && wide > 60 ? 5 : 1; return Math.round(q / n) * n + 0 };
  return k.kind === 'keys' ? { ...k, values: k.values.map(go) } : { ...k, from: go(k.from), to: go(k.to) };
}

export const follow = (id: LayerId, start: number, left: number, end = NORMAL[id]) => end + (start - end) * left;
/** What the hand does is added to what a part does already by following. */
export const both = (id: LayerId, under: number, hand: number) => (id === 'scale' ? Math.max(0, under * hand) : under + hand);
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
export type Mix = { move: boolean; scale?: Part | null; rotate?: Part | null; fadeIn: boolean; fadeOut: boolean };
/** Puts the layers on a movement. `seconds` is the length of the timeline the layers were read on; whatever the movement's own length is now, they follow it. */
export function compose(base: Spec, seconds: number, mix: Mix): Spec {
  const k = base.duration / seconds, none: Track = { kind: 'ease', from: 0, to: 0, ease: [0, 0, 1, 1] }, s: Spec = mix.move ? { ...base } : { ...base, x: none, y: none, straight: true, features: [] };
  for (const id of ['scale', 'rotate'] as const) { const p = mix[id]; if (p) s[id] = { delay: ms(p.delay * k), duration: ms(p.duration * k), track: p.track.kind === 'spring' ? { ...p.track, visual: Math.max(0.03, ms(p.track.visual * k)) } : p.track } }
  if (mix.fadeIn || mix.fadeOut) {
    const end = Math.max(mix.move || !(s.scale || s.rotate) ? s.duration : 0, ...(['scale', 'rotate'] as const).map(id => (s[id] ? s[id].delay + s[id].duration : 0))), len = Math.min(end, s.duration) * 0.4, line = [0, 0, 1, 1] as [number, number, number, number], share = Math.round((len / end) * 100) / 100;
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
const round = (v: number, n: number) => Math.round(v * n) / n + 0, fine = { scale: 1000, rotate: 10 };

/** A size, an angle or both, set at one moment. `t` is a share of the hand's time, pauses included, so it stays with its moment of the movement. */
export type Dot = { t: number; scale?: number; rotate?: number };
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

export type Play = { start: Start; lead: LeadId; fade: boolean; fadeIn?: boolean; fadeOut?: boolean; /** Parts recorded on top, in takes from before there were poses. */ hands?: Record<LayerId, LayerTake | null>; hidden: Record<LeadId, boolean>; poses?: Dot[]; end?: Record<LayerId, number>; /** The leading size or angle was turned into poses. */ baked?: boolean };
/** The whole animation: the performance leads, the rest follows from its start, and what was acted out separately goes on top. `base` is the performance after the sliders. */
export function perform(base: Spec, clock: Clock, kept: boolean, simple: boolean, p: Play): Spec {
  const { start, lead: id, hidden } = p, L = base.lead!, by = (f: (left: number) => number) => scale(L, f), parts: Partial<Record<LayerId, Part>> = {}, d = base.duration, hand: Partial<Record<LayerId, Part | null>> = {};
  const end = p.end ?? NORMAL, dots = p.poses ?? [], when = moments(clock, kept, dots), far = Math.max(total(base), ...when.map(u => u * d + d * 0.15)), longer = d / (span(clock, kept) / 1000);
  for (const k of ['scale', 'rotate'] as const) {
    if (hidden[k]) continue; const moved = start[k] !== end[k], take = p.hands?.[k], pts = dots.flatMap((q, i) => (q[k] === undefined ? [] : [{ t: when[i] * d, v: q[k] }]));
    if (k === id && !p.baked) { const n = simple ? { scale: 100, rotate: 1 }[k] : fine[k]; parts[k] = { delay: 0, duration: d, track: scale(base.x, v => round(k === 'scale' ? 1 + v * UNIT.scale : v * UNIT.rotate, n)) } }
    else if (pts.length || (k === id && moved)) { const q = through([{ t: 0, v: start[k] }, ...pts, { t: far, v: end[k] }]); parts[k] = q; hand[k] = { ...q, duration: q.duration / longer } }
    else {
      const own: Part = { delay: 0, duration: d, track: by(q => round(follow(k, start[k], q, end[k]), fine[k])) }, h = take && layer(k, take, clock, kept, simple); if (!h) { if (moved || end[k] !== NORMAL[k]) parts[k] = own; continue }
      if (moved) parts[k] = onTop(k, own, compose(base, span(clock, kept) / 1000, { move: true, [k]: h, fadeIn: false, fadeOut: false })[k]!); else hand[k] = h;
    }
  }
  const mine = id === 'move' ? base : { ...base, x: by(q => round(start.x * q, 1)), y: by(q => round(start.y * q, 1)), straight: true };
  const s = compose(mine, span(clock, kept) / 1000, { move: !hidden.move, scale: hand.scale, rotate: hand.rotate, fadeIn: !!p.fadeIn || (p.fade && !!p.fadeOut), fadeOut: !!p.fadeOut });
  Object.assign(s, parts); if (s.scale) s.scale = { ...s.scale, track: safe(s.scale.track) };
  if (p.fade && !p.fadeOut) s.opacity = { delay: 0, duration: d, track: by(q => round(Math.min(1, Math.max(0, 1 - q)), 100)) };
  for (const k of ['scale', 'rotate'] as const) if (s[k] && still(s[k].track) && first(s[k].track) === NORMAL[k]) delete s[k];
  return s;
}

/** The same performance from another start. The path keeps its shape and its end. */
export function restart(samples: Sample[], from: Point, to: Point, end: Point): Sample[] {
  const a = { x: from.x - end.x, y: from.y - end.y }, b = { x: to.x - end.x, y: to.y - end.y }, d = a.x * a.x + a.y * a.y, t0 = samples[0].t, T = samples[samples.length - 1].t - t0 || 1; let reach = 0; for (const s of samples) reach = Math.max(reach, Math.hypot(s.x - end.x, s.y - end.y));
  if (d < 144 || Math.sqrt(d) < reach * 0.35) return samples.map(s => { const q = (1 - (s.t - t0) / T) ** 2; return { t: s.t, x: s.x + (to.x - from.x) * q, y: s.y + (to.y - from.y) * q } });
  const re = (b.x * a.x + b.y * a.y) / d, im = (b.y * a.x - b.x * a.y) / d; return samples.map(s => { const x = s.x - end.x, y = s.y - end.y; return { t: s.t, x: end.x + x * re - y * im, y: end.y + x * im + y * re } });
}

/** A saved take, from any version of Syzygy. */
export type Saved = { take: Take; start: Point & Partial<Record<LayerId, number>>; version: VersionId; speed: number; bounce: number | null; pauses?: boolean; lead?: LeadId; fade?: boolean; fadeIn?: boolean; fadeOut?: boolean; layers?: Record<LayerId, LayerTake | null>; muted?: Record<LeadId, boolean>; /** The performance was deleted, in takes from before there were steps. */ gone?: boolean; poses?: Dot[]; end?: Record<LayerId, number>; baked?: boolean };
/** Everything a saved take needs to play, with what older ones didn't have yet filled in. */
export function playOf(t: Saved): Play {
  const lead = t.lead ?? 'move', hidden = { move: false, scale: false, rotate: false, ...t.muted }; if (t.gone) hidden[lead] = true;
  return { start: { scale: 1, rotate: 0, ...t.start }, end: t.end ?? { scale: 1, rotate: 0 }, lead, fade: !!t.fade, fadeIn: !!t.fadeIn, fadeOut: !!t.fadeOut, hands: t.layers, hidden, poses: t.poses ?? [], baked: !!t.baked };
}
/** What a saved take looks like. */
export function open(t: Saved): Spec | null {
  const g = understand(t.take); if (!g) return null; const kept = !!t.pauses && !!g.kept; return perform(adjust((kept ? g.kept! : g.joined)[t.version], t.speed, t.bounce), g.clock, kept, t.version !== 'close', playOf(t));
}
