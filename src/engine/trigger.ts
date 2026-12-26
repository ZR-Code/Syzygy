// What starts an animation, and what happens when that is over: the mouse leaves, the finger lets go, or it is closed.
import { NORMAL, PROPS, type Pose, type Spec, type Track } from './types.ts';
import { first, last, partAt, pose, round, still, stop, total, whole } from './play.ts';
import { alike } from './paint.ts';
import { colorAt, even } from './layers.ts';

export type Trigger = 'load' | 'hover' | 'press' | 'view' | 'open';
/** It waits at its start, and goes back there by itself. */
export const returns = (t?: Trigger) => t === 'hover' || t === 'press';
const SOFT: [number, number, number, number] = [0.2, 0, 0, 1], KEYS = ['x', 'y', ...PROPS] as const; type Key = (typeof KEYS)[number];
const track = (s: Spec, k: Key): Track | undefined => (k === 'x' || k === 'y' ? s[k] : s[k]?.track);
const swap = (s: Spec, k: Key, t: Track) => { if (k === 'x' || k === 'y') s[k] = t; else s[k] = { ...s[k]!, track: t } };
/** Another first or last value. */
const begin = (t: Track, v: number): Track => (t.kind === 'keys' ? { ...t, values: [v, ...t.values.slice(1)] } : { ...t, from: v }), finish = (t: Track, v: number): Track => (t.kind === 'keys' ? { ...t, values: [...t.values.slice(0, -1), v] } : { ...t, to: v });
/** Does it end somewhere else than where it began? */
export const goes = (s: Spec) => { const a = pose(s, 0), b = pose(s, stop(s)); return KEYS.some(k => (k === 'color' ? colorAt(s, 0) !== colorAt(s, stop(s)) : k.startsWith('rotate') ? (a[k] - b[k]) % 360 !== 0 : Math.abs(a[k] - b[k]) > 1e-6)) || s.loop?.times === 0 };
/** Does it get away from under the mouse, or out of sight? Then something that stays in place has to notice the mouse. */
export const roams = (...all: (Spec | null | undefined)[]) => all.some(s => { if (!s) return false; const T = total(s); return Array.from({ length: 41 }, (_, i) => pose(s, (i / 40) * T)).some(p => Math.hypot(p.x, p.y) > 12 || p.scale * Math.min(p.scaleX, p.scaleY) < 0.85 || p.reveal > 15 || Math.max(Math.abs(p.rotateX), Math.abs(p.rotateY)) > 60) });

/** The way back always ends where the animation waits, whatever was changed in it. */
export function back(enter: Spec, exit: Spec): Spec {
  const r: Spec = { ...exit }; for (const k of KEYS) {
    const a = track(enter, k), b = track(exit, k); if (!a && !b) continue; if (k === 'color') {
      const to = a ? enter.palette![Math.round(first(a))] : exit.palette![Math.round(first(b!))]; if (!b) continue; const n = Math.round(last(b)); if (exit.palette![n] === to) continue;
      if (n === Math.round(first(b))) { r.palette = [exit.palette![n], to]; r.color = { delay: 0, duration: exit.duration, track: { kind: 'ease', from: 0, to: 1, ease: SOFT } } } else r.palette = exit.palette!.map((c, i) => (i === n ? to : c)); continue }
    const to = a ? first(a) : NORMAL[k]; if (!b) { if (last(a!) !== to || a!.kind === 'keys') r[k as (typeof PROPS)[number]] = { delay: 0, duration: exit.duration, track: { kind: 'ease', from: last(a!), to, ease: SOFT } }; if (k === 'shadow') r.cast = enter.cast; if (k === 'reveal') r.wipe = enter.wipe; continue }
    if (Math.abs(last(b) - to) < 1e-9) continue; swap(r, k, first(b) === last(b) ? { kind: 'ease', from: first(b), to, ease: SOFT } : finish(b, to));
  } return r;
}
/** What only the way out changes is part of the way in too, so that it comes back when it turns round halfway. */
export function complete(enter: Spec, exit: Spec): Spec {
  const r: Spec = { ...enter }; for (const k of PROPS) if (exit[k] && !enter[k]) { const v = k === 'color' ? 0 : NORMAL[k]; r[k] = { delay: 0, duration: enter.duration, track: { kind: 'ease', from: v, to: v, ease: SOFT } }; if (k === 'color') { const c = exit.palette![Math.round(first(exit.color!.track))]; r.palette = [c, c]; r.paint = exit.paint } if (k === 'shadow') r.cast = exit.cast; if (k === 'reveal') r.wipe = exit.wipe }
  return r;
}
/** The same, from where it is right now. */
export function since(s: Spec, p: Pose, color: string | null): Spec {
  const r: Spec = { ...s }; for (const k of KEYS) { const t = track(s, k); if (!t) continue; if (k === 'color') { if (color && still(t)) { r.palette = alike([color, s.palette![Math.round(first(t))]]); r.color = { ...s.color!, track: { kind: 'ease', from: 0, to: 1, ease: SOFT } } } else if (color) r.palette = alike([color, ...s.palette!.slice(1)]); continue } if (k === 'radius' && p[k] < 0) continue; swap(r, k, begin(t, p[k])) }
  return r;
}

/** One element that waits for its trigger. Times are in seconds, on any clock. The preview and the tests both run this. */
export class Runner {
  state: 'waits' | 'plays' | 'back' | 'gone' = 'waits'; enter: Spec; exit: Spec | null; trigger: Trigger; private from = 0; private spec: Spec;
  constructor(enter: Spec, exit: Spec | null, trigger: Trigger, open = false) { this.enter = this.spec = enter.loop ? even(enter) : enter; this.exit = exit && trigger === 'open' ? complete(exit, enter) : exit; this.trigger = trigger; if (trigger === 'open' && !open) this.state = 'gone' }
  /** Seconds since it started doing what it does now, with the moment of the animation that shows. */
  at(now: number): { spec: Spec; t: number } { return this.state === 'waits' ? { spec: this.enter, t: 0 } : { spec: this.spec, t: round(this.spec, now - this.from) } }
  over(now: number) { return now - this.from >= whole(this.spec) }
  /** Where everything is. Values can be past what shows, such as a size that bounces below nothing. */
  private look(now: number) { const { spec, t } = this.at(now), p = pose(spec, t); for (const k of PROPS) if (spec[k]) p[k] = partAt(spec[k], t); return { p, color: colorAt(spec, t) } }
  /** The mouse is on it, it is pressed, it is in view or it is opened. `wait` is for its turn: until then it stays where it is. */
  on(now: number, wait = 0) {
    if (this.state === 'plays' && this.exit) return; const l = this.state === 'back' && !this.enter.loop && !(this.trigger === 'open' && this.over(now)) ? this.look(now) : null; this.spec = l ? since(complete(this.enter, this.exit!), l.p, l.color) : this.enter; /* what repeats begins at its own start */ this.state = 'plays'; this.from = now + wait;
  }
  /** That is over. Without a way back it plays on, and stays where it ends. */
  off(now: number, wait = 0) { if (this.state !== 'plays') return; if (!this.exit) { if (this.trigger === 'open') this.state = 'gone'; return } const l = this.look(now); this.spec = since(this.exit, l.p, l.color); this.state = 'back'; this.from = now + wait }
  /** Closed, and done with leaving. */
  gone(now: number) { return this.state === 'gone' || (this.trigger === 'open' && this.state === 'back' && this.over(now)) }
}
