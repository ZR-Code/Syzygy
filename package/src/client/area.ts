// The place that can be clicked. Does a hover or a press take it away from the mouse, or put it over something else that can be clicked? And can something hold it where it is?
import type { Area, Reach } from '../server/ask.ts';
import type { Spec } from '../../../src/engine/types.ts';
import { inner, pose, total } from '../../../src/engine/play.ts';
import { guard } from './guard.ts';

const CLICKS = 'a[href], button, input, select, textarea, label, summary, iframe, video[controls], audio[controls], [contenteditable=""], [contenteditable="true"], [onclick], [role=button], [role=link], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=tab], [role=option], [role=checkbox], [role=switch], [role=radio], [tabindex]:not([tabindex="-1"])';
const VOID = new Set(['img', 'svg', 'video', 'audio', 'canvas', 'iframe', 'object', 'embed', 'input', 'textarea', 'select', 'meter', 'progress', 'br', 'hr']);
type Box = { l: number; t: number; r: number; b: number }; const boxOf = (e: Element): Box => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom } };
const meets = (a: Box, b: Box, by = 0.05) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > by && Math.min(a.b, b.b) - Math.max(a.t, b.t) > by;
const gap = (a: Box, b: Box) => Math.max(a.l - b.r, b.l - a.r, a.t - b.b, b.t - a.b);
/** Could the mouse get to it? Not when something is in front of it, such as a dialog. Safari also tells what is inside Syzygy's own window. */
function open(e: Element, b: Box) { const x = (b.l + b.r) / 2, y = (b.t + b.b) / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return true; const at = document.elementsFromPoint(x, y).find(q => q !== guard.host && q.getRootNode() !== guard.host?.shadowRoot); return !at || e.contains(at) || at.contains(e) }

/** A field and its own label: a click on the one is a click on the other. */
const same = (a: Element, b: Element) => (a instanceof HTMLLabelElement && a.control === b) || (b instanceof HTMLLabelElement && b.control === a);

export type Act = { on: Spec; off: Spec };
/** The whole way there and back: where are its corners, and what is under them? */
function reachOf(e: Element, { on, off }: Act, near: [Element, Box][], inside: Box[]): Reach {
  const r = boxOf(e), w = r.r - r.l, h = r.b - r.t, own = getComputedStyle(e).transformOrigin.split(' ').map(parseFloat), cx = r.l + (on.origin ? (w * on.origin[0]) / 100 : own[0]), cy = r.t + (on.origin ? (h * on.origin[1]) / 100 : own[1]), corners = (b: Box) => [[b.l, b.t], [b.r, b.t], [b.r, b.b], [b.l, b.b]], out: Reach = { leaves: false, covers: false, inside: 0, far: 0 }, round = pose(on, 0).radius, around = near.filter(q => !meets(r, q[1]) && gap(r, q[1]) < 400);
  for (const s of [on, off]) for (let i = 0, T = total(s); i <= 40; i++) {
    const p = pose(s, (i / 40) * T), m = new DOMMatrix(`translate(${p.x}px, ${p.y}px) rotate(${p.rotate}deg) scale(${p.scale}) ${inner(p)}`), to = ([x, y]: number[]) => { const q = m.transformPoint({ x: x - cx, y: y - cy }); return [cx + q.x / q.w, cy + q.y / q.w] }, quad = corners(r).map(to), turn = m.is2D && m.a * m.d - m.b * m.c < 0 ? -1 : 1;
    // Is each corner of its own place still inside? A quarter of a pixel can't be seen or clicked.
    out.leaves ||= p.reveal > 0 || p.radius > round + 0.25 || corners(r).some(([x, y]) => quad.some(([ax, ay], k) => { const [bx, by] = quad[(k + 1) % 4], long = Math.hypot(bx - ax, by - ay); return long < 0.5 || (turn * ((bx - ax) * (y - ay) - (by - ay) * (x - ax))) / long < -0.25 }));
    for (const [k, c] of corners(r).entries()) out.far = Math.max(out.far, Math.hypot(quad[k][0] - c[0], quad[k][1] - c[1]));
    const xs = quad.map(q => q[0]), ys = quad.map(q => q[1]), now = { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) }; out.covers ||= around.some(q => meets(now, q[1]) && open(...q));
    for (const b of inside) for (const c of corners(b)) { const q = to(c); out.inside = Math.max(out.inside, Math.hypot(q[0] - c[0], q[1] - c[1])) }
  }
  out.inside = Math.round(out.inside * 10) / 10; return out;
}
type Rule = { at: string; style: CSSStyleDeclaration };
/** Every rule, also those for another width of the window. */
function every(): Rule[] {
  const out: Rule[] = [], go = (rules: CSSRuleList, up: string | null) => { for (const r of rules) { const own = r as CSSStyleRule; let at = up; if (own.selectorText !== undefined && own.style) { at = own.selectorText; if (up) at = at.includes('&') ? at.replace(/(?<!\\)&/g, `:is(${up})`) : `:is(${up}) ${at}` } const style = own.style ?? (r as unknown as { style?: CSSStyleDeclaration }).style; if (at && style?.length) out.push({ at, style }); const more = (r as CSSGroupingRule).cssRules; if (more?.length) go(more, at) } };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) try { go(s.cssRules, null) } catch { /* from another website */ } return out;
}
const STATES = /(?<!\\):(hover|focus-visible|focus-within|focus|active|checked|disabled|enabled)(?![\w-])|(?<!\\)\[(data|aria)-[^\]]*(?<!\\)\]/g, parts = (at: string) => at.split(/,(?![^(]*\))(?![^[]*\])/).map(p => p.trim()), fits = (e: Element, p: string) => {
  // What is only named by an attribute, such as [data-toast], is that one thing and not everything there is. Whether it has the attribute counts then, and not what it says.
  const plain = (q: string) => q.replace(STATES, '').replace(/:not\(\s*\)/g, '').trim(), bare = plain(p), q = /(^|[\s>+~])$/.test(bare) ? p.replace(STATES, m => (m[0] === '[' ? `[${/^\[([\w-]+)/.exec(m)![1]}]` : '')).replace(/:not\([^()]*\)/g, '').trim() : bare;
  try { return e.matches(q || '*') } catch { return false }
};
/** Is this free, now and at every other moment? What is said about all of them at once doesn't count. */
function free(e: Element, which: 'after' | 'before', rules: Rule[]) {
  if (!/^(none|normal)$/.test(getComputedStyle(e, `::${which}`).content)) return false; const is = new RegExp(`(?<!\\\\)::?${which}(?![\\w-])`);
  return !rules.some(r => is.test(r.at) && parts(r.at).some(p => { if (!is.test(p)) return false; const q = p.replace(is, ''); return (!/^\*?$/.test(q.trim()) || (!!r.style.content && !/^(none|normal)$/.test(r.style.content))) && fits(e, q) }));
}
/** All of it, for every copy that the same code draws. */
export function area(all: Element[], acts: { hover: Act | null; press: Act | null }): { area: Area; reach: { hover: Reach | null; press: Reach | null } } {
  const clickable = (e: Element) => e.matches(CLICKS) || getComputedStyle(e).cursor === 'pointer', shows = (e: Element) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible' && getComputedStyle(e).pointerEvents !== 'none', some = all.filter(e => e.getClientRects().length).slice(0, 60), few = some.slice(0, 8), rules = every(), others = [...document.querySelectorAll(CLICKS)].slice(0, 1500).filter(shows).map((e): [Element, Box] => [e, boxOf(e)]);
  const out = { area: { free: null, why: '', still: false, edge: [0, 0, 0, 0], pivot: [50, 50], tight: [false, false, false, false], exact: false, clicks: false, holds: false, room: 50 } as Area, reach: { hover: null, press: null } as { hover: Reach | null; press: Reach | null } }, a = out.area; if (!some.length) return out;
  for (const e of some) {
    const near = others.filter(([q]) => !q.contains(e) && !e.contains(q) && !same(q, e)), inside = [...e.querySelectorAll(CLICKS)].slice(0, 40).filter(shows).map(boxOf), r = boxOf(e); a.holds ||= inside.length > 0; a.clicks ||= clickable(e) || !!e.parentElement?.closest(CLICKS);
    for (const q of near) { const d = gap(r, q[1]), b = q[1]; if (d < 2.5 && open(...q)) [r.t - b.b, b.l - r.r, b.t - r.b, r.l - b.r].forEach((by, i) => { if (by === d) a.tight[i] = true }); if (d < a.room && d > -0.5 && open(...q)) a.room = Math.max(0, d) }
    for (const by of ['hover', 'press'] as const) { const act = acts[by]; if (!act) continue; const now = reachOf(e, act, near, inside), was = out.reach[by]; out.reach[by] = was ? { leaves: was.leaves || now.leaves, covers: was.covers || now.covers, inside: Math.max(was.inside, now.inside), far: Math.max(was.far, now.far) } : now }
  }
  const styles = few.map(e => getComputedStyle(e)), sides = ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'] as const; a.edge = sides.map(q => Math.max(...styles.map(c => parseFloat(c[q]) || 0))); { const e = few[0] as HTMLElement, [x, y] = styles[0].transformOrigin.split(' ').map(parseFloat); if (e.offsetWidth && e.offsetHeight) a.pivot = [x / e.offsetWidth, y / e.offsetHeight].map(q => Math.round(q * 1e4) / 100) as [number, number] } a.still = styles.some(c => c.position === 'static'); a.room = Math.round(a.room * 10) / 10;
  const placed = (e: Element) => getComputedStyle(e).position === 'static' && ([...e.querySelectorAll<HTMLElement>('*')].slice(0, 600).some(q => getComputedStyle(q).position === 'absolute' && !(q.offsetParent && e.contains(q.offsetParent) && q.offsetParent !== e)) || rules.some(r => r.style.position && r.style.position !== 'static' && parts(r.at).some(p => !/::?(before|after)/.test(p) && fits(e, p))));
  a.why = few.some(e => VOID.has(e.tagName.toLowerCase()) || !(e instanceof HTMLElement)) ? 'kind' : styles.some(c => c.overflowX !== 'visible' || c.overflowY !== 'visible' || c.clipPath !== 'none' || /paint|strict|content/.test(c.contain) || c.contentVisibility === 'auto' || !/^(none|)$/.test(c.maskImage ?? '')) ? 'cut' : few.some(placed) ? 'place' : '';
  if (!a.why) { a.free = (['after', 'before'] as const).find(q => few.every(e => free(e, q, rules))) ?? null; if (!a.free) a.why = 'used' }
  // A project may switch the mouse off for it at some moments. Only when that is because it is disabled, the code can do the same.
  a.exact = a.clicks && !a.holds && few.every(e => getComputedStyle(e).pointerEvents === 'auto' && !rules.some(r => r.style.pointerEvents && r.style.pointerEvents !== 'auto' && parts(r.at).some(p => !/(?<!\\)(:disabled|\[aria-disabled[^\]]*\]|\[data-disabled[^\]]*\])/.test(p) && !/::?(before|after)/.test(p) && fits(e, p)))); return out;
}
