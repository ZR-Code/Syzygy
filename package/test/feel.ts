// Everything that can be seen of an element, as numbers, so that what the code does can be held against what the preview showed.
import type { Page } from 'playwright';
import { clip, inner, pose, shadow, whole, round } from '../../src/engine/play.ts';
import { colorAt } from '../../src/engine/layers.ts';
import { used } from '../src/server/groups.ts';
import type { Spec } from '../../src/engine/types.ts';
/** Goes into the page. `c` is a computed style, or the same words made from the preview. The corners say where all of it is, whatever it was moved, turned or tilted by. */
export const FEEL = `window.__len = (v, size) => { let sum = 0; for (const q of (v || '').replace(/([+-]) +/g, '$1').matchAll(/([+-]?[\\d.]+(?:e-?\\d+)?)(px|%)?/g)) sum += q[2] === '%' ? +q[1] / 100 * size : +q[1]; return sum };
window.__two = v => (v && v !== 'none' ? v : '0px').match(/calc\\([^)]*\\)|[^ ]+/g);
window.__feelOf = (c, w, h) => {
  const o = (c.transformOrigin || '50% 50%').split(' ').map((v, i) => v.endsWith('%') ? parseFloat(v) / 100 * (i ? h : w) : parseFloat(v)), m = new DOMMatrix(), t = __two(c.translate).map((v, i) => __len(v, i ? h : w)), s = c.scale && c.scale !== 'none' ? c.scale.split(' ').map(parseFloat) : [1];
  m.translateSelf(o[0] + t[0], o[1] + (t[1] || 0)); if (c.rotate && c.rotate !== 'none') m.rotateSelf(parseFloat(c.rotate)); m.scaleSelf(s[0], s[1] ?? s[0]); if (c.transform && c.transform !== 'none') m.multiplySelf(new DOMMatrix(c.transform)); m.translateSelf(-o[0], -o[1]);
  const at = [[0, 0], [w, 0], [0, h], [w, h]].flatMap(q => { const p = m.transformPoint({ x: q[0], y: q[1] }); return [p.x / p.w, p.y / p.w] }), num = (r, v, d = 0) => { const q = r.exec(v || ''); return q ? parseFloat(q[1]) : d }, ink = v => { if (v && v[0] === '#') return [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16)); const q = (v || '').match(/-?[\\d.]+/g); return q ? /^color/.test(v) ? q.slice(0, 3).map(n => n * 255) : q.slice(0, 3).map(Number) : [0, 0, 0] };
  const cut = v => { const q = /^inset\\((.*)\\)/.exec(v || ''); return q ? Math.max(0, ...q[1].split(' ').map(parseFloat)) : 0 };
  return { at, o: +(c.opacity ?? 1), blur: num(/blur\\(([\\d.]+)/, c.filter), r: parseFloat(c.borderTopLeftRadius) || 0, bg: ink(c.backgroundColor), ink: ink(c.color), lift: num(/rgba\\(10, 16, 30, [\\d.e-]+\\) 0px (-?[\\d.]+)px/, (c.boxShadow || '') + (c.textShadow || '')) || num(/0px (-?[\\d.]+)px [\\d.]+px rgba\\(10, 16, 30/, c.boxShadow || ''), cut: cut(c.clipPath), own: [__two(c.translate).map((v, i) => __len(v, i ? h : w) + 'px').join(' '), c.rotate, c.scale, c.transform, c.transformOrigin] };
};
window.__feel = e => __feelOf(getComputedStyle(e), e.offsetWidth, e.offsetHeight);
window.__record = (sel, i = 0) => { const q = window.__felt = []; cancelAnimationFrame(window.__raf2); const go = t => { const e = document.querySelectorAll(sel)[i]; if (e) q.push({ w: t / 1000, size: [e.offsetWidth, e.offsetHeight].join(), f: __feel(e), run: e.getAnimations().filter(a => a.id !== 'syzygy').map(a => [a.animationName || a.transitionProperty || '', a.currentTime === null ? null : a.currentTime / 1000]) }); window.__raf2 = requestAnimationFrame(go) }; window.__raf2 = requestAnimationFrame(go) };`;
export type Feel = { at: number[]; o: number; blur: number; r: number; bg: number[]; ink: number[]; lift: number; cut: number; /** How it is moved, turned, sized and transformed, in the words of CSS. */ own?: string[] };
export type Felt = { w: number; /** Without its transforms. */ size: string; f: Feel; run: [string, number | null][] }[];
const STEP = 0.001;
/** `own` is how it is by itself, also when it was moved from its place already. The preview at one moment, in the words of CSS: like \`dress\` in the session does it. */
function look(s: Spec, t: number, own: Feel) {
  const k = new Set<string>(used(s)), at = (own.own?.[0] ?? 'none').split(' '), q = pose(s, round(s, t)), deep = !!(q.rotateX || q.rotateY || q.skewX || q.skewY), color = colorAt(s, round(s, t)), rgb = (v: number[]) => `rgb(${v.join(', ')})`;
  return { transformOrigin: s.origin ? `${s.origin[0]}% ${s.origin[1]}%` : own.own?.[4] ?? '50% 50%', translate: `${q.x + (parseFloat(at[0]) || 0)}px ${q.y + (parseFloat(at[1]) || 0)}px`, rotate: !k.has('rotate') && own.own ? own.own[1] : `${q.rotate}deg`, scale: !k.has('scale') && !['scaleX', 'scaleY'].some(n => k.has(n)) && own.own ? own.own[2] : `${q.scale * (deep ? 1 : q.scaleX)} ${q.scale * (deep ? 1 : q.scaleY)}`, transform: deep ? inner(q) : own.own?.[3] ?? 'none', opacity: String(q.opacity), filter: `blur(${q.blur}px)`, borderTopLeftRadius: `${q.radius >= 0 ? q.radius : own.r}px`, backgroundColor: color && s.paint !== 'color' ? color : rgb(own.bg), color: color && s.paint === 'color' ? color : rgb(own.ink), boxShadow: s.shadow && q.shadow ? shadow(q.shadow) : '', clipPath: clip(q.reveal, s.wipe) };
}
/** The whole preview, every ms: a large thing that spins goes 10 px in one. */
export async function preview(p: Page, sel: string, i: number, s: Spec, own: Feel): Promise<Feel[]> { const T = Math.min(8, whole(s)), n = Math.ceil(T / STEP) + 1, all = Array.from({ length: n + 1 }, (_, k) => look(s, k * STEP, own)); return p.evaluate(([sel, i, all]) => { const e = document.querySelectorAll<HTMLElement>(sel)[i]; return all.map(q => (window as any).__feelOf(q, e.offsetWidth, e.offsetHeight)) }, [sel, i, all] as const) }
/** How far apart two looks are, where 1 is what a person might just notice: 2 px, 4% see-through, half a px of blur, a px of a corner or a shadow, 6 of 255 of a color, 1.5% of what is uncovered. `only` picks some of these. */
export function apart(a: Feel, b: Feel, only?: string[]): [number, string] {
  const far = (x: number[], y: number[]) => Math.max(...x.map((v, i) => Math.abs(v - y[i]))), px = Math.max(...[0, 2, 4, 6].map(i => Math.hypot(a.at[i] - b.at[i], a.at[i + 1] - b.at[i + 1]))), all: [number, string][] = [[px / 2, 'place'], [Math.abs(a.o - b.o) / 0.04, 'opacity'], [Math.abs(a.blur - b.blur) / 0.5, 'blur'], [Math.abs(a.r - b.r), 'corners'], [far(a.bg, b.bg) / 6, 'background'], [far(a.ink, b.ink) / 6, 'text'], [Math.abs(a.lift - b.lift), 'shadow'], [Math.abs(a.cut - b.cut) / 1.5, 'reveal']];
  return all.filter(q => !only || only.includes(q[1])).reduce((m, q) => (q[0] > m[0] ? q : m), [0, ''] as [number, string]);
}
const PARTS = Array.from({ length: 33 }, (_, i) => i / 4);
const ALL = ['place', 'opacity', 'blur', 'corners', 'background', 'text', 'shadow', 'reveal'];
export type Verdict = { most: number; what: string; changed: number; n: number };
/** Between two of the steps. */
const near = (all: Feel[], f: Feel, t: number, only?: string[]) => { const k = Math.max(0, Math.min(all.length - 1, t / STEP)), a = all[Math.floor(k)], b = all[Math.ceil(k)], u = k - Math.floor(k), mix = (x: number, y: number) => x + (y - x) * u, each = (x: number[], y: number[]) => x.map((v, i) => mix(v, y[i])); return apart({ at: each(a.at, b.at), o: mix(a.o, b.o), blur: mix(a.blur, b.blur), r: mix(a.r, b.r), bg: each(a.bg, b.bg), ink: each(a.ink, b.ink), lift: mix(a.lift, b.lift), cut: mix(a.cut, b.cut) }, f, only) };
/** Holds every frame that was seen against the preview. \`own\` picks the animation that says how far it is. WebKit cuts that off to whole milliseconds, and a flip goes 12 px in one. It also draws up to 7 ms ahead of the time it tells, and place, angle, size and fade are all at that same moment. So each of its frames is held, as a whole, against the 8 ms that follow: half a frame. Without one, the start that fits best is looked for, to within a frame: Motion lets the browser fade, and moves it itself, and those two are a frame apart. So they are looked at one by one. */
export function compare(seen: Felt, all: Feel[], rest: Feel, own?: (name: string) => boolean, only = ALL): Verdict {
  const felt = seen.filter(q => q.size === seen.at(-1)!.size); // a picture in it may still be loading, and then it is another size for a frame
  const mine = own ? felt.flatMap(q => { const r = q.run.find(r => own(r[0]) && r[1] !== null); return r ? [{ f: q.f, t: r[1]! }] : [] }) : [], changed = Math.max(0, ...felt.map(q => apart(q.f, rest, only)[0]));
  if (mine.length) { const cut = mine.every(q => Math.abs(q.t * 1000 - Math.round(q.t * 1000)) < 1e-6), m = mine.map(q => (cut ? PARTS : [0]).map(ms => near(all, q.f, q.t + ms / 1000, only)).reduce((a, b) => (b[0] < a[0] ? b : a))).reduce((a, b) => (b[0] > a[0] ? b : a)); return { most: m[0], what: m[1], changed, n: mine.length } }
  // Where the preview begins to change, and where the page does.
  const start = felt.findIndex((q, k) => k > 0 && apart(q.f, felt[k - 1].f, only)[0] > 0.02); if (start < 0) return { most: 1e9, what: 'nothing moves', changed, n: 0 }; const lead = Math.max(0, all.findIndex((q, k) => k > 0 && apart(q, all[0], only)[0] > 0.02) - 1) * STEP, part = felt.slice(start), T = all.length * STEP; let best: [number, string] = [1e9, ''];
  for (let d = lead - 0.06; d < lead + 0.08; d += 0.001) { let m: [number, string] = [0, '']; for (const q of part) { const t = q.w - part[0].w + d, at = [0, -1 / 120, 1 / 120, -1 / 60, 1 / 60], v = [only.filter(k => k !== 'opacity'), only.filter(k => k === 'opacity')].map(k => at.map(e => near(all, q.f, t + e, k)).reduce((a, b) => (b[0] < a[0] ? b : a))).reduce((a, b) => (b[0] > a[0] ? b : a)); if (v[0] > m[0]) m = v; if (m[0] >= best[0]) break } if (m[0] < best[0]) best = m }
  return { most: best[0], what: best[1], changed, n: part.filter(q => q.w - part[0].w < T).length };
}
