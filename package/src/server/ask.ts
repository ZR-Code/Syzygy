// What the page may ask for. Everything is checked here, so nothing but numbers, colors and a few known words can reach a file.
import { PROPS, type Bezier, type Part, type Spec, type Track } from '../../../src/engine/types.ts';
import type { Also, Answer } from '../../../src/engine/both.ts';
import { GROUPS, type GroupId, type Look } from './groups.ts';
import { hear, type Place } from './tag.ts';

/** An animation of the project's own that it comes in with, once. */
export type Enters = { name: string; /** The attribute that is on it while it is there, such as `[data-state=open]`, or empty. */ gate: string; /** The opacity in it, by moment. */ fades: [string, string][]; /** How long, in what way, after how long, and what it leaves. */ time: string; /** What else it changes, besides moving. */ also: string[]; /** It goes away with the same one, the other way round. Some packages don't wait for that. */ same: boolean };
/** What the browser sees of the element, on every copy of it that is on the page. */
export type Facts = {
  /** How many the same code draws right now. */ count: number; tag: string; display: string; classes: string[];
  /** CSS animations or scripts that move it already, and those that would once it is hovered, opened or closed. */ animations: string[]; later: string[];
  transform: boolean; translate: boolean; turned: boolean; /** Its transform changes when it is hovered or pressed. */ shifts: boolean; /** A CSS transition runs on its transform, or did until another rule ended it. */ eases: boolean; /** A rule that is overruled now moved it, or will. */ appears: boolean; enters: Enters | null;
  /** Where its movement starts by `@starting-style`: the properties that say so. */ starts: string[]; /** It stays on the page while it is hidden, and this is on it when it shows: an attribute or a class. Empty when it is hidden in a way that can't be told. */ shown: string | null; /** How strong the project's own rules for it are, counted in class names: for what it animates, and for how it looks. */ weight: { way: number; look: number }; /** What moves it already while the mouse or the keyboard is on it, by these properties, and whether anything else moves it at other moments. */ replies: string[]; stirs: boolean; /** A script shows it, by giving it what `shown` says. These are on it until then. */ waits: string[] | null; /** Its CSS transitions, as text. */ slides: string; /** Something around it has an animation. */ within: boolean;
  /** Something around it is scaled or turned. */ warped: boolean; /** The movement goes past the right edge of the page, where nothing cuts it off. */ widens: boolean;
  /** Its corners and its color, as they are now. */ own: Look; /** What it has of its own already, what changes when it is hovered, pressed, off and so on, and what a CSS transition runs on. */ has: GroupId[]; states: GroupId[]; eased: GroupId[]; /** Its shadow is written in colors that Motion can’t blend. */ wide: boolean; /** There is one of it, and it is less than half as tall as the window. */ small: boolean; /** Its longest side, px. */ size: number;
};
export type Acts = { when: 'load' | 'hover' | 'press' | 'view'; /** How it goes back, for a hover or a press. */ exit: Spec | null; also: Also | null };
export const OVER = ['text', 'group', 'exit', 'open'] as const; export type Over = (typeof OVER)[number];
export type Ask = { /** Null when nothing says where it comes from. */ place: Place | null; /** The nearest place around it. */ near: Place | null; /** Only when nothing is around it, such as in a popup a package puts at the end of the page: the first place inside it. */ inner: Place | null; name: string; spec: Spec; /** What starts it, and what it also does once it is there. */ acts: Acts; /** What there is besides that can’t be saved, only told. */ over: Over[]; /** The same for a person to copy. It never reaches a file. */ words: { note: string; css: string; motion: string } | null; facts: Facts; /** The project has Motion, but the person asked for CSS. */ css: boolean };

const num = (v: unknown, lim = 1e5): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim, list = (v: unknown, n = 400): v is unknown[] => Array.isArray(v) && v.length <= n;
const ease = (v: unknown): Bezier | null => (list(v, 4) && v.length === 4 && v.every(q => num(q, 100)) ? [...v] as Bezier : null);
function track(v: any): Track | null {
  if (v?.kind === 'ease') { const e = ease(v.ease); return e && num(v.from) && num(v.to) ? { kind: 'ease', from: v.from, to: v.to, ease: e } : null }
  if (v?.kind === 'spring') return num(v.from) && num(v.to) && num(v.bounce, 1) && num(v.visual, 60) && v.visual > 0 ? { kind: 'spring', from: v.from, to: v.to, bounce: v.bounce, visual: v.visual } : null;
  if (v?.kind !== 'keys' || !list(v.values) || !list(v.times) || !list(v.eases) || v.values.length < 2 || v.times.length !== v.values.length || v.eases.length !== v.values.length - 1) return null;
  const eases = v.eases.map(ease); return v.values.every((q: unknown) => num(q)) && v.times.every((q: unknown) => num(q, 1)) && eases.every(Boolean) ? { kind: 'keys', values: [...v.values], times: [...v.times], eases: eases as Bezier[] } : null;
}
/** `#ff0000`, or a gradient as the engine writes it. */
const color = (v: unknown): v is string => typeof v === 'string' && v.length < 400 && /^(#[\da-f]{6}|(linear -?[\d.]+|radial -?[\d.]+ -?[\d.]+)( #[\da-f]{6} -?[\d.]+){2,9})$/.test(v);
const FEATURES = ['overshoot', 'windup', 'pause', 'shake', 'return', 'curve', 'steps', 'rattle'] as const;
export function specOf(v: any): Spec | null {
  const x = track(v?.x), y = track(v?.y); if (!x || !y || !num(v.duration, 60) || v.duration <= 0) return null; const known = new Set<string>(['duration', 'x', 'y', 'straight', 'features', 'lead', 'cuts', 'wait', 'delay', 'origin', 'palette', 'paint', 'loop', 'cast', 'wipe', ...PROPS]); if (Object.keys(v).some(k => v[k] !== undefined && !known.has(k))) return null;
  if (![v.wait, v.delay].every(q => q === undefined || (num(q, 60) && q >= 0))) return null; const cuts = list(v.cuts) && v.cuts.every((q: unknown) => list(q, 2) && q.length === 2 && q.every(w => num(w, 10))) ? v.cuts as [number, number][] : undefined;
  const parts: Partial<Record<(typeof PROPS)[number], Part>> = {}; for (const k of PROPS) if (v[k] !== undefined) { const t = track(v[k]?.track); if (!t || !num(v[k].delay, 60) || !num(v[k].duration, 60) || v[k].duration < 0) return null; parts[k] = { track: t, delay: v[k].delay, duration: v[k].duration } }
  if (v.palette !== undefined && !(list(v.palette, 100) && v.palette.every(color))) return null; if (v.paint !== undefined && v.paint !== 'color' && v.paint !== 'backgroundColor') return null; if (parts.color) { const c = parts.color.track, at = c.kind === 'keys' ? c.values : [c.from, c.to]; if (!v.paint || !v.palette || !at.every(i => v.palette[Math.round(i)])) return null }
  if (v.loop !== undefined && !(num(v.loop?.times, 1000) && v.loop.times >= 0 && Number.isInteger(v.loop.times) && typeof v.loop.back === 'boolean')) return null; if (v.wipe !== undefined && !['right', 'left', 'down', 'up', 'middle'].includes(v.wipe)) return null;
  if (v.cast !== undefined && !((v.cast?.on === 'boxShadow' || v.cast?.on === 'textShadow') && typeof v.cast.own === 'string' && /^[\w\s#%(),./-]{0,2000}$/.test(v.cast.own) && !/\/[*/]/.test(v.cast.own))) return null; if (parts.shadow && !v.cast) return null; if (v.origin !== undefined && !(list(v.origin, 2) && v.origin.length === 2 && v.origin.every((q: unknown) => num(q, 1e4)))) return null;
  return { ...parts, ...(v.palette && { palette: [...v.palette] }), ...(v.paint && { paint: v.paint }), ...(v.loop && { loop: { times: v.loop.times, back: v.loop.back } }), ...(v.wipe && { wipe: v.wipe }), ...(v.cast && { cast: { on: v.cast.on, own: v.cast.own } }), ...(v.origin && { origin: [v.origin[0], v.origin[1]] as [number, number] }), duration: v.duration, x, y, straight: !!v.straight, features: list(v.features) ? FEATURES.filter(f => v.features.includes(f)) : [], ...(cuts && { cuts }), ...(v.wait && { wait: v.wait }), ...(v.delay && { delay: v.delay }) };
}
const TURNS = ['transform', 'translate', 'scale', 'rotate'];
/** `[data-open="true"]` or `.open`, and nothing else. */
const state = (v: unknown) => (typeof v !== 'string' ? null : /^(\[[a-z][\w-]*(=("[\w -]*"|'[\w -]*'|[\w-]+))?\]|\.[a-z_][\w-]*)$/i.test(v) ? v : '');
const slides = (v: unknown) => (typeof v === 'string' && v.length < 2000 && v.split(/,(?![^(]*\))/).every(q => /^\s*[a-z-]+( [\d.]+s){1,2}( [a-z-]+(\([\d., a-z%-]*\))?)?( allow-discrete)?$/i.test(q)) ? v : '');
/** Nothing gets through that isn't a plain attribute, a number or a time: it is written into a file. */
function entersOf(v: any): Enters | null {
  if (!v || typeof v !== 'object' || typeof v.name !== 'string' || typeof v.time !== 'string' || !list(v.fades, 100) || !list(v.also, 100)) return null; const gate = v.gate === '' ? '' : state(v.gate); if (gate === null || (v.gate !== '' && (!gate || gate[0] !== '['))) return null;
  if (!/^[\d.]+s [a-z-]+(\([\d.,% a-z-]*\))? -?[\d.]+s (none|forwards|backwards|both)$/i.test(v.time)) return null;
  if (!v.fades.every((f: unknown) => list(f, 2) && f.length === 2 && /^((from|to|[\d.]+%)(, ?)?)+$/.test(String(f[0])) && /^([\d.]+%?|var\(--[\w-]+(, ?(initial|[\d.]+%?))?\))$/.test(String(f[1])))) return null;
  return { name: v.name.slice(0, 200), gate, fades: v.fades.map((f: any) => [String(f[0]), String(f[1])]), time: v.time, same: v.same === true, also: v.also.filter((q: unknown): q is string => typeof q === 'string' && /^[a-z-]{1,60}$/.test(q)) };
}
const words = (v: unknown) => (list(v) ? v.filter((q): q is string => typeof q === 'string').map(q => q.slice(0, 200)) : []);
const kinds = (v: unknown) => GROUPS.filter(g => words(v).includes(g));
/** Undefined when something in it isn’t as it should be. */
function actsOf(v: any): Acts | undefined {
  if (v === undefined) return { when: 'load', exit: null, also: null }; if (!v || !['load', 'hover', 'press', 'view'].includes(v.when)) return; const answer = (q: any): Answer | null => { const on = specOf(q?.on), off = specOf(q?.off); return on && off ? { on, off } : null };
  const exit = v.exit ? specOf(v.exit) : null; if (v.exit && !exit) return; if (!v.also) return { when: v.when, exit, also: null }; const a = answer(v.also), press = v.also.press ? answer(v.also.press) : null; if (!a || (v.also.press && !press) || !(v.also.by === 'hover' || v.also.by === 'press') || (press && v.also.by !== 'hover')) return; return { when: v.when, exit, also: { by: v.also.by, ...a, ...(press && { press }) } };
}
const tells = (v: any): Ask['words'] => (v && [v.note, v.css, v.motion].every(q => typeof q === 'string' && q.length < 2e5) ? { note: v.note, css: v.css, motion: v.motion } : null);
export function askOf(v: any): Ask | null {
  const spec = specOf(v?.spec), acts = actsOf(v?.acts), f = v?.facts; if (!spec || !acts || !f || !num(f.count) || typeof f.tag !== 'string') return null;
  return { place: hear(v.place), near: hear(v.near), inner: hear(v.inner), name: String(v.name ?? 'Element').replace(/[^\p{L}\p{N} _-]/gu, ' ').trim().slice(0, 60) || 'Element', spec, acts, over: OVER.filter(q => words(v.over).includes(q)), words: tells(v.words), css: v.css === true, facts: { replies: TURNS.filter(t => words(f.replies).includes(t)), stirs: f.stirs !== false, weight: { way: num(f.weight?.way, 1e5) ? Math.max(0, Math.round(f.weight.way)) : 0, look: num(f.weight?.look, 1e5) ? Math.max(0, Math.round(f.weight.look)) : 0 }, count: f.count, tag: f.tag.toLowerCase().replace(/[^a-z0-9]/g, ''), display: String(f.display ?? ''), classes: words(f.classes), animations: words(f.animations), later: words(f.later), transform: !!f.transform, translate: !!f.translate, turned: !!f.turned, shifts: !!f.shifts, eases: !!f.eases, appears: !!f.appears, enters: entersOf(f.enters), starts: TURNS.filter(t => words(f.starts).includes(t)), shown: state(f.shown), waits: Array.isArray(f.waits) && state(f.shown) ? TURNS.filter(t => words(f.waits).includes(t)) : null, slides: slides(f.slides), within: !!f.within, warped: !!f.warped, widens: !!f.widens, own: { radius: num(f.own?.radius) ? f.own.radius : 0, color: color(f.own?.color) ? f.own.color : '' }, has: kinds(f.has), states: kinds(f.states), eased: kinds(f.eased), wide: !!f.wide, small: !!f.small, size: num(f.size, 1e4) && f.size > 0 ? f.size : 0 } };
}
