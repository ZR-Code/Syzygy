// The place that can be clicked stays where it is, whatever the element does on hover or press. Something invisible in it goes back exactly as far as the element goes away.
import { VARS } from '../../../src/engine/export.ts';
import { EYE } from '../../../src/engine/play.ts';
import { NORMAL } from '../../../src/engine/types.ts';
import { MOVES, type GroupId, type Key } from './groups.ts';
import type { Area, Facts } from './ask.ts';

const TYPE = (k: Key) => (VARS[k]![1] === 'px' ? 'length' : VARS[k]![1] === 'deg' ? 'angle' : 'number');
export const PARTS = Object.keys(VARS) as Key[];
/** What moves it, in this piece of CSS. */
function parts(css: string): [Key, string][] {
  const m = /^\s*(translate|scale|rotate|transform): ([^;]+);$/.exec(css); if (!m || m[2].startsWith('none')) return []; const [, what, v] = m, unit = (q: string) => (q === '0' ? '0px' : q);
  if (what === 'translate') { const [x, y = '0'] = v.split(' '); return [['x', unit(x)], ['y', unit(y)]] } if (what !== 'transform') return [[what as Key, v]];
  return [...v.matchAll(/(rotateX|rotateY|skewX|skewY|scaleX|scaleY)\(([^()]*)\)/g)].map(q => [q[1] as Key, q[2]]);
}
const MOVED = /\b(?:translate|scale|rotate|transform): [^;{}]+;/g;
/** Says the same once more, as values that what is inside can read. Only those that ever change. */
export class Mirror {
  readonly keys: Key[]; private cls: string;
  constructor(cls: string, /** Everything it does. */ all: string) { this.cls = cls; const seen = new Set([...all.matchAll(MOVED)].flatMap(m => parts(m[0])).filter(([k, v]) => parseFloat(v) !== NORMAL[k]).map(q => q[0])); this.keys = PARTS.filter(k => seen.has(k)) }
  name = (k: Key) => `--${this.cls}-${VARS[k]![0].slice(2)}`;
  /** `to` comes between two of them. */
  more(css: string, to = ' ') { return css.replace(MOVED, m => [m, ...parts(m).filter(q => this.keys.includes(q[0])).map(([k, v]) => `${this.name(k)}: ${v};`)].join(to)) }
  of(g: GroupId): Key[] { return this.keys.filter(k => (g === 'translate' ? k === 'x' || k === 'y' : g === 'scale' || g === 'rotate' ? k === g : g === 'transform' && !['x', 'y', 'scale', 'rotate'].includes(k))) }
  get types() { return this.keys.map(k => `@property ${this.name(k)} { syntax: "<${TYPE(k)}>"; inherits: true; initial-value: ${NORMAL[k]}${VARS[k]![1]}; }`).join('\n') }
}
/** The way back, in the opposite order. */
function undone(keys: Key[], name: (k: Key) => string) {
  const has = (k: Key) => keys.includes(k), v = (k: Key) => `var(${name(k)})`, less = (k: Key) => `calc(-1 * ${v(k)})`, over = (k: Key) => `calc(1 / max(0.01, ${v(k)}))`, x = has('rotateX') ? v('rotateX') : '0deg', y = has('rotateY') ? v('rotateY') : '0deg', out: string[] = [];
  for (const k of ['scaleY', 'scaleX'] as const) if (has(k)) out.push(`${k}(${over(k)})`); for (const k of ['skewY', 'skewX'] as const) if (has(k)) out.push(`${k}(${less(k)})`);
  // A tilt is seen from some way off, so its opposite can't be said with one angle.
  if (has('rotateX') || has('rotateY')) out.push(`matrix3d(calc(1 / cos(${y})), calc(-1 * tan(${y}) * tan(${x})), 0, calc(-1 * tan(${y}) / cos(${x}) / ${EYE}), 0, calc(1 / cos(${x})), 0, calc(tan(${x}) / ${EYE}), 0, 0, 1, 0, 0, 0, 0, 1)`);
  if (has('scale')) out.push(`scale(${over('scale')})`); if (has('rotate')) out.push(`rotate(${less('rotate')})`); if (has('x') || has('y')) out.push(`translate(${has('x') ? less('x') : '0px'}, ${has('y') ? less('y') : '0px'})`); return out.join(' ');
}
/** How the place is held, when it has to be. */
export type Hold = { area: Area; /** What moves covers something else, so only the place itself may be clicked. */ exact: boolean; /** The point it turns and grows around, in % of it, when that isn't its own. */ origin: [number, number] | null; /** Its own corners, when they change as well. */ corners: number | null; /** So many px more around it while it moves, where nothing else is near. */ more: number };
export function held(at: string, keys: Key[], name: (k: Key) => string, h: Hold): string {
  // A little more than a pixel extra, because browsers don't agree on who the last one belongs to when an element begins between two. Browsers also round its box to whole pixels, but not what is cut off from it. Where something is right next to it, it ends halfway between its last pixel and the first one of the other.
  const { area, more } = h, ends = (by: number) => { const cut = area.tight.map((q, i) => `${(!q ? 0.75 : i === 0 || i === 3 ? 1.5 : 2.5) + by}px`); return `clip-path: inset(${cut.every(q => q === cut[0]) ? cut[0] : cut.join(' ')});` }, at2 = (o: number) => { const px = +((2 + more) * (1 - o / 50)).toFixed(3); return px ? `calc(${+o.toFixed(3)}% ${px < 0 ? '-' : '+'} ${Math.abs(px)}px)` : `${+o.toFixed(3)}%` }, [ox, oy] = h.origin ?? area.pivot, side = area.edge.map(q => `${+(-q - 2 - more).toFixed(2)}px`), inset = side.every(q => q === side[0]) ? side[0] : side.join(' '), own = [...(area.still ? ['position: relative;'] : []), ...(h.exact ? ['pointer-events: none;'] : [])];
  return `/* The place that can be clicked stays where it is while the rest moves: this goes back exactly as far.${h.exact ? ' Only this can be clicked, so nothing next to it is ever covered.' : ''} */
${own.length ? `${at} {${own.map(q => `\n  ${q}`).join('')}\n}\n` : ''}${at}::${area.free} {
  content: "";
  position: absolute;
  inset: ${inset};${h.exact ? '' : '\n  z-index: -1;'}
  border-radius: ${h.corners === null ? 'inherit' : `${h.corners}px`};
  transform-origin: ${at2(ox)} ${at2(oy)};
  transform: ${undone(keys, name)};
  ${ends(more)}
  transition: none;
}${more ? `\n/* While it moves it reaches ${more} px further, because Safari can show the two a moment apart. */\n${at}:is(:hover, :active)::${area.free} {\n  ${ends(0)}\n}` : ''}${h.exact ? `\n${at}:not(:disabled, [aria-disabled="true"], [data-disabled])::${area.free} {\n  pointer-events: auto;\n}` : ''}\n`;
}

const WHY: Record<Area['why'], string> = { '': 'nothing can hold its place', kind: 'this kind of element can’t hold its place by itself', cut: 'it cuts off everything outside of its edges, so nothing can hold its place', place: 'something in your styles counts on how it is placed now, so nothing can hold its place', used: 'your styles use both its ::before and its ::after, so nothing can hold its place' };
/** Can it at least grow a little where it is? That needs some room, or something that holds the place. */
export const grows = (f: Facts) => !f.has.includes('scale') && !f.turned && (f.area.room >= 1 || (!!f.area.free && f.area.exact && !f.transform));
export type Steady = { /** Why it can't be saved like this. */ no: string | null; hold: Hold | null; /** It can be saved, but a smaller one is better. */ smaller: string | null; /** What is inside it is pressed by itself. */ alone: boolean };
/** Can it be clicked where it is by itself, all the time, and everything next to it too? */
export function steady(f: Facts, does: GroupId[], by: 'hover' | 'press' | 'both', origin: [number, number] | null = null, /** Plain CSS: there Safari runs what holds the place a moment apart from what moves, by up to 3% of the way. */ css = true): Steady {
  const { area, reach } = f, all = [reach.hover, reach.press].filter(q => !!q), leaves = all.some(q => q.leaves), covers = all.some(q => q.covers), when = by === 'press' ? 'While it is pressed' : 'While the mouse is on it', inside = reach.hover && reach.hover.inside > 3 ? `There are links or buttons in it, and they move along by up to ${Math.ceil(reach.hover.inside)} px. A click at the very edge of one can miss while it moves.` : null, out: Steady = { no: null, hold: null, smaller: inside, alone: !!reach.press && area.holds };
  if (!does.some(g => MOVES.includes(g)) && !leaves) return out;
  const shaped = f.turned || (f.transform && !(f.flat && does.every(g => g === 'translate' || !MOVES.includes(g)))), far = css ? Math.max(0, ...all.map(q => q.far)) : 0, more = Math.max(0, Math.ceil(far * 0.035 - 1.25)), why = does.includes('clip') ? 'part of it is hidden then, and can’t be clicked' : shaped ? 'it has a transform of its own, so nothing can hold its place' : !area.free ? WHY[area.why] : (area.tight.some(Boolean) && far > 25) || (more && (more > 6 || more + 2 > area.room)) ? 'it goes so far that its place can’t be held exactly' : covers && !area.exact ? 'only its own place would have to be clickable, which would switch off something in it' : null;
  if (!why) return { ...out, hold: { area, exact: covers, origin, corners: does.includes('corners') ? f.own.radius : null, more } };
  if (!leaves && !covers) return out; // it only grows where it is
  if (covers) return { ...out, no: `${when} it gets over something next to it that can be clicked, and ${why}.` }; if (area.clicks) return { ...out, no: `${when} it moves out from under the mouse, so a click near its edge would miss, and ${why}.` };
  return { ...out, smaller: `${when} its edge moves out from under the mouse, and ${why}. Near that edge it can start again and again.${inside ? ` ${inside}` : ''}` };
}
