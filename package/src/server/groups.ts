// What an animation changes, in the words of CSS, and where that leaves the element.
import { NORMAL, PROPS, type Pose, type Spec } from '../../../src/engine/types.ts';
import { INNER, last } from '../../../src/engine/play.ts';
import { lineOf, rests } from '../../../src/engine/export.ts';

export type Key = keyof Pose; export const KEYS: Key[] = ['x', 'y', ...PROPS];
/** Values that can't be told apart on the page, because they are one property there. */
export type GroupId = 'translate' | 'scale' | 'rotate' | 'transform' | 'opacity' | 'filter' | 'corners' | 'shadow' | 'textShadow' | 'clip' | 'background' | 'text';
export const PROPERTY: Record<GroupId, string> = { translate: 'translate', scale: 'scale', rotate: 'rotate', transform: 'transform', opacity: 'opacity', filter: 'filter', corners: 'border-radius', shadow: 'box-shadow', textShadow: 'text-shadow', clip: 'clip-path', background: 'background-color', text: 'color' };
export const GROUPS = Object.keys(PROPERTY) as GroupId[];
/** For a sentence that begins with “It has …”. */
export const OWN: Record<GroupId, string> = { translate: 'a place that is set with a shift', scale: 'a size of its own', rotate: 'an angle of its own', transform: 'a transform of its own', opacity: 'an opacity of its own', filter: 'a filter of its own, such as a blur', corners: 'corners that aren’t all the same, or are set in percent', shadow: 'a shadow of its own', textShadow: 'a text shadow of its own', clip: 'a clip-path of its own', background: 'a background that isn’t one plain color', text: 'text that isn’t one plain color' };
export const SAID: Record<GroupId, string> = { translate: 'place', scale: 'size', rotate: 'angle', transform: 'transform', opacity: 'opacity', filter: 'filter', corners: 'corners', shadow: 'shadow', textShadow: 'text shadow', clip: 'clip-path', background: 'background', text: 'text color' };
export const MOVES: GroupId[] = ['translate', 'scale', 'rotate', 'transform'];
export const groupOf = (s: Spec, k: Key): GroupId => (k === 'x' || k === 'y' ? 'translate' : (INNER as readonly string[]).includes(k) ? 'transform' : k === 'blur' ? 'filter' : k === 'radius' ? 'corners' : k === 'reveal' ? 'clip' : k === 'shadow' ? (s.cast?.on === 'textShadow' ? 'textShadow' : 'shadow') : k === 'color' ? (s.paint === 'color' ? 'text' : 'background') : (k as 'scale' | 'rotate' | 'opacity'));
/** Everything in it that is ever different from an element that does nothing. */
export const used = (s: Spec): Key[] => KEYS.filter(k => (k === 'x' || k === 'y' || s[k]) && (() => { const t = lineOf(s, k)!.track, all = t.kind === 'keys' ? t.values : [t.from, t.to]; return all.some(v => v !== NORMAL[k]) })());
export const groups = (...all: (Spec | null | undefined)[]): GroupId[] => [...new Set(all.flatMap(s => (s ? used(s).map(k => groupOf(s, k)) : [])))];
/** Its own look, which some of them have to end at. */
export type Look = { radius: number; color: string };
/** What it leaves different from how the element is by itself. */
export const left = (s: Spec, own: Look): Key[] => used(s).filter(k => { const l = lineOf(s, k)!, v = rests(l, s); return k === 'color' ? s.palette![Math.round(v)] !== own.color : k === 'radius' ? Math.abs(v - own.radius) > 0.01 : Math.abs(v - NORMAL[k]) > 1e-6 });
/** Does it begin as the element is by itself? */
export const begins = (s: Spec, own: Look): boolean => used(s).every(k => { const t = lineOf(s, k)!.track, v = t.kind === 'keys' ? t.values[0] : t.from; return k === 'color' ? s.palette![Math.round(v)] === own.color : k === 'radius' ? Math.abs(v - own.radius) <= 0.01 : Math.abs(v - NORMAL[k]) <= 1e-6 });
export { last };
