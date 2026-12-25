// Size, rotation and fades on top of a movement. Every layer runs on the movement's clock, so all of them stay lined up.
import type { Part, Spec, Track } from './types.ts';
import { clean, STEP } from './clean.ts';
import { partAt, still } from './play.ts';
import { pauses, rule, type Clock } from './understand.ts';

export type LayerId = 'scale' | 'rotate';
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
