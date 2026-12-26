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
/** Does this part of a style sheet count in this window? */
const active = (r: CSSRule) => (r instanceof CSSMediaRule ? matchMedia(r.media.mediaText).matches : typeof CSSSupportsRule !== 'undefined' && r instanceof CSSSupportsRule ? CSS.supports(r.conditionText) : true);
const slow = (props: string, times: string) => { const d = secs(times); return props.split(',').some((p, i) => /^\s*(all|transform|translate)\s*$/.test(p) && d[i % d.length] > 0) };
/** Rules that are about it right now, but have been overruled by others. Many pages move things in like that: a class with a movement, and another one that ends it. */
function overruled(e: Element): { moves: boolean; eases: boolean } {
  const c = getComputedStyle(e), still = c.transform === 'none' && c.translate === 'none', calm = c.animationName === 'none', out = { moves: false, eases: false }; const go = (rules: CSSRuleList, up: string | null) => {
    for (const r of rules) {
      if (!active(r)) continue; const own = r as CSSStyleRule; let at = up; if (own.selectorText !== undefined && own.style) { at = own.selectorText; if (up) at = at.includes('&') ? at.replace(/(?<!\\)&/g, `:is(${up})`) : `:is(${up}) :is(${at})` }
      const s = own.style; if (at && s && (s.transform || s.translate || s.transition || s.transitionProperty || s.animation || s.animationName)) try { if (e.matches(at)) {
        const set = (v: string) => !!v && !/^(none|initial|unset|inherit|revert)/.test(v); if ((still && (set(s.transform) || set(s.translate))) || (calm && set(s.animationName || s.animation))) out.moves = true; if (s.transitionProperty ? slow(s.transitionProperty, s.transitionDuration || '0s') : /\b(all|transform|translate)\b/.test(s.transition)) out.eases = true;
      } } catch { /* not a selector any more */ }
      const more = (r as CSSGroupingRule).cssRules; if (more?.length) go(more, at);
    } };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) try { go(s.cssRules, null) } catch { /* from another website */ } return out;
}
const flat = (m: DOMMatrix) => Math.abs(m.a - 1) + Math.abs(m.b) + Math.abs(m.c) + Math.abs(m.d - 1) < 0.005 && m.is2D;
/** Is something around it scaled or turned? */
function warped(e: Element) { for (let p = e.parentElement; p; p = p.parentElement) { const c = getComputedStyle(p); if ((c.scale !== 'none' && c.scale !== '1') || (c.rotate !== 'none' && c.rotate !== '0deg') || (c.transform !== 'none' && !flat(new DOMMatrix(c.transform))) || (c.zoom && c.zoom !== '1' && c.zoom !== 'normal')) return true } return false }
const secs = (t: string) => t.split(',').map(q => parseFloat(q));

/** About every copy of it that the same code draws. */
export function facts(el: Element): Facts {
  const mark = el.getAttribute(MARK), all = mark ? [...document.querySelectorAll(`[${MARK}="${CSS.escape(mark)}"]`)] : [el], animations = new Set<string>(), later = new Set<string>(), f: Facts = { count: all.length, tag: el.tagName.toLowerCase(), display: movable(el) ? 'block' : getComputedStyle(el).display, classes: [...el.classList], animations: [], later: [], transform: false, translate: false, turned: false, shifts: false, eases: false, appears: false, warped: warped(el) };
  for (const e of all.slice(0, 60)) {
    const c = getComputedStyle(e); if (c.animationName !== 'none') c.animationName.split(', ').forEach(n => n !== 'none' && animations.add(n));
    for (const a of e.getAnimations()) if (a.id !== 'syzygy' && !(a instanceof CSSTransition) && !(a instanceof CSSAnimation)) animations.add('one made by a script');
    f.transform ||= c.transform !== 'none'; f.translate ||= c.translate !== 'none'; f.turned ||= c.scale !== 'none' || c.rotate !== 'none'; f.eases ||= slow(c.transitionProperty, c.transitionDuration);
  }
  for (const e of all.slice(0, 3)) { const o = overruled(e); f.appears ||= o.moves; f.eases ||= o.eases }
  for (const e of all.slice(0, 3)) for (const { style } of others(e)) { const n = style.animationName || style.animation; if (n && n !== 'none' && n !== 'initial') later.add(n.split(/[ ,]/)[0]); f.shifts ||= !!style.transform && style.transform !== 'none' }
  f.animations = [...animations]; f.later = [...later]; return f;
}
