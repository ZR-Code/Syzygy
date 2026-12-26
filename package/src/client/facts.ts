// What the browser knows about an element that its code doesn't say.
import type { Facts } from '../server/ask.ts';
import { MARK } from './page.ts';

const WHOLE = new Set(['img', 'svg', 'video', 'canvas', 'iframe', 'input', 'textarea', 'select', 'button', 'embed', 'meter', 'progress']);
/** Text in a line has no box that could move. */
export const movable = (e: Element) => WHOLE.has(e.tagName.toLowerCase()) || !/^(inline|contents|none)$/.test(getComputedStyle(e).display);

const PSEUDO = /(?<!\\):(hover|focus-visible|focus-within|focus|active|target|checked|open|disabled|enabled|popover-open|starting-style)\b/g, STATE = /(?<!\\)\[(data|aria)-[^\]]*(?<!\\)\]/g;
type Rule = { needs: string; style: CSSStyleDeclaration };
/* An attribute that neither it nor anything around it has belongs to something else, unless the rule also names a class or an id. */
/** Every rule that could reach this element at some other moment: hovered, pressed, opened or closed. */
function others(e: Element): Rule[] {
  const out: Rule[] = []; const go = (rules: CSSRuleList, up: string | null) => {
    for (const r of rules) {
      const own = r as CSSStyleRule; let at = up; if (own.selectorText !== undefined && own.style) { at = own.selectorText; if (up) at = at.includes('&') ? at.replace(/(?<!\\)&/g, `:is(${up})`) : at }
      if (at && own.style && (own.style.animationName || own.style.transform || own.style.animation)) { let bare = at.replace(PSEUDO, ''); const named = /[.#]/.test(bare.replace(STATE, '')); bare = bare.replace(STATE, q => (named || e.closest(`[${/^\[([\w-]+)/.exec(q)![1]}]`) ? '' : q)); bare = bare.replace(/:(is|where)\(\s*\)/g, '').replace(/:not\([^()]*\)/g, ''); if (bare !== at) try { const now = e.matches(at); if (!now && e.matches(bare.trim() || '*')) out.push({ needs: at, style: own.style }) } catch { /* not a selector any more */ } }
      const more = (r as CSSGroupingRule).cssRules; if (more?.length) go(more, at);
    } };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) try { go(s.cssRules, null) } catch { /* from another website, such as a font */ } return out;
}
const flat = (m: DOMMatrix) => Math.abs(m.a - 1) + Math.abs(m.b) + Math.abs(m.c) + Math.abs(m.d - 1) < 0.005 && m.is2D;
/** Is something around it scaled or turned? */
function warped(e: Element) { for (let p = e.parentElement; p; p = p.parentElement) { const c = getComputedStyle(p); if ((c.scale !== 'none' && c.scale !== '1') || (c.rotate !== 'none' && c.rotate !== '0deg') || (c.transform !== 'none' && !flat(new DOMMatrix(c.transform))) || (c.zoom && c.zoom !== '1' && c.zoom !== 'normal')) return true } return false }
const secs = (t: string) => t.split(',').map(q => parseFloat(q));

/** About every copy of it that the same code draws. */
export function facts(el: Element): Facts {
  const mark = el.getAttribute(MARK), all = mark ? [...document.querySelectorAll(`[${MARK}="${CSS.escape(mark)}"]`)] : [el], animations = new Set<string>(), later = new Set<string>(), f: Facts = { count: all.length, tag: el.tagName.toLowerCase(), display: movable(el) ? 'block' : getComputedStyle(el).display, classes: [...el.classList], animations: [], later: [], transform: false, translate: false, turned: false, shifts: false, eases: false, warped: warped(el) };
  for (const e of all.slice(0, 60)) {
    const c = getComputedStyle(e); if (c.animationName !== 'none') c.animationName.split(', ').forEach(n => n !== 'none' && animations.add(n));
    for (const a of e.getAnimations()) if (a.id !== 'syzygy' && !(a instanceof CSSTransition) && !(a instanceof CSSAnimation)) animations.add('one made by a script');
    f.transform ||= c.transform !== 'none'; f.translate ||= c.translate !== 'none'; f.turned ||= c.scale !== 'none' || c.rotate !== 'none'; const d = secs(c.transitionDuration); f.eases ||= c.transitionProperty.split(', ').some((p, i) => (p === 'all' || p === 'transform') && d[i % d.length] > 0);
  }
  for (const e of all.slice(0, 3)) for (const { style } of others(e)) { const n = style.animationName || style.animation; if (n && n !== 'none' && n !== 'initial') later.add(n.split(/[ ,]/)[0]); f.shifts ||= !!style.transform && style.transform !== 'none' }
  f.animations = [...animations]; f.later = [...later]; return f;
}
