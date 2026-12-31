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
type Now = { moves: boolean; eases: boolean; starts: string[]; shown: string | null };
const set = (v: string) => !!v && !/^(none|initial|unset|inherit|revert)/.test(v), TURNS = ['transform', 'translate', 'scale', 'rotate'] as const;
/** The part of a selector that is about the element itself, for the one that fits it. */
const last = (at: string, e: Element) => { const parts = at.split(/,(?![^(]*\))(?![^[]*\])/).map(p => p.trim()).filter(p => { try { return e.matches(p) } catch { return false } }); return parts.at(-1)?.split(/[\s>+~]+(?![^(]*\))(?![^[]*\])/).at(-1) ?? '' };
const marks = (part: string) => part.match(/(?<!\\)\[[^\]]+\]|(?<!\\)\.[\w-]+(?![\w\\])/g) ?? [];
/** Rules that are about it right now, but have been overruled by others. Many pages move things in like that: a class with a movement, and another one that ends it. */
function overruled(e: Element): Now {
  const c = getComputedStyle(e), still = c.transform === 'none' && c.translate === 'none', calm = c.animationName === 'none', seen = c.visibility === 'visible' && +c.opacity > 0, out: Now = { moves: false, eases: false, starts: [], shown: null }, starts = new Set<string>(), hides: string[] = [], shows: string[] = [];
  const go = (rules: CSSRuleList, up: string | null, start: boolean) => {
    for (const r of rules) {
      if (!active(r)) continue; const own = r as CSSStyleRule; let at = up; if (own.selectorText !== undefined && own.style) { at = own.selectorText; if (up) at = at.includes('&') ? at.replace(/(?<!\\)&/g, `:is(${up})`) : `:is(${up}) :is(${at})` }
      const s = own.style ?? (r as unknown as { style?: CSSStyleDeclaration }).style, first = start || (typeof CSSStartingStyleRule !== 'undefined' && r instanceof CSSStartingStyleRule); if (at && s?.length) try { if (e.matches(at)) {
        if (first) { for (const t of TURNS) if (set(s.getPropertyValue(t))) starts.add(t) }
        else {
          if ((still && (set(s.transform) || set(s.translate))) || (calm && set(s.animationName || s.animation))) out.moves = true; if (s.transitionProperty ? slow(s.transitionProperty, s.transitionDuration || '0s') : /\b(all|transform|translate)\b/.test(s.transition)) out.eases = true;
          if (seen) { if (/^(hidden|collapse)$/.test(s.visibility) || (s.opacity !== '' && +s.opacity === 0)) hides.push(at); else if (s.visibility === 'visible' || +s.opacity > 0) shows.push(at) }
        }
      } } catch { /* not a selector any more */ }
      const more = (r as CSSGroupingRule).cssRules; if (more?.length) go(more, at, first);
    } };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) try { go(s.cssRules, null, false) } catch { /* from another website */ }
  // It begins somewhere else by itself, and only the first time it is drawn. That can be told apart from everything else.
  if (starts.size) { out.starts = [...starts]; out.moves = out.starts.some(t => { const v = c.getPropertyValue(t); return v !== 'none' && !(t === 'scale' && v === '1') && !(t === 'rotate' && v === '0deg') }); return out }
  if (hides.length) { const plain = new Set(hides.flatMap(h => marks(last(h, e)))); out.shown = shows.flatMap(q => marks(last(q, e))).find(m => !plain.has(m)) ?? ''; if (out.shown) out.moves = false }
  return out;
}
/** Its transitions, as they are written. */
const slides = (c: CSSStyleDeclaration) => { const cut = (v: string) => v.split(/,(?![^(]*\))/).map(q => q.trim()), [p, d, w, f, b] = [c.transitionProperty, c.transitionDuration, c.transitionDelay, c.transitionTimingFunction, c.transitionBehavior ?? 'normal'].map(cut), at = (l: string[], i: number) => l[i % l.length]; return p.map((q, i) => `${q} ${at(d, i)}${parseFloat(at(w, i)) ? ` ${at(w, i)}` : ''}${at(f, i) === 'ease' ? '' : ` ${at(f, i)}`}${at(b, i) === 'normal' ? '' : ` ${at(b, i)}`}`).join(', ') };
const flat = (m: DOMMatrix) => Math.abs(m.a - 1) + Math.abs(m.b) + Math.abs(m.c) + Math.abs(m.d - 1) < 0.005 && m.is2D;
/** Is something around it scaled or turned? */
function warped(e: Element) { for (let p = e.parentElement; p; p = p.parentElement) { const c = getComputedStyle(p); if ((c.scale !== 'none' && c.scale !== '1') || (c.rotate !== 'none' && c.rotate !== '0deg') || (c.transform !== 'none' && !flat(new DOMMatrix(c.transform))) || (c.zoom && c.zoom !== '1' && c.zoom !== 'normal')) return true } return false }
const secs = (t: string) => t.split(',').map(q => parseFloat(q));

/** About every copy of it that the same code draws. */
export function facts(el: Element): Facts {
  const mark = el.getAttribute(MARK), all = mark ? [...document.querySelectorAll(`[${MARK}="${CSS.escape(mark)}"]`)] : [el], animations = new Set<string>(), later = new Set<string>(), f: Facts = { count: all.length, tag: el.tagName.toLowerCase(), display: movable(el) ? 'block' : getComputedStyle(el).display, classes: [...el.classList], animations: [], later: [], transform: false, translate: false, turned: false, shifts: false, eases: false, appears: false, starts: [], shown: null, within: (() => { for (let p = el.parentElement; p; p = p.parentElement) if (getComputedStyle(p).animationName !== 'none') return true; return false })(), slides: slides(getComputedStyle(el)), warped: warped(el) };
  for (const e of all.slice(0, 60)) {
    const c = getComputedStyle(e); if (c.animationName !== 'none') c.animationName.split(', ').forEach(n => n !== 'none' && animations.add(n));
    for (const a of e.getAnimations()) if (a.id !== 'syzygy' && !(a instanceof CSSTransition) && !(a instanceof CSSAnimation)) animations.add('one made by a script');
    f.transform ||= c.transform !== 'none'; f.translate ||= c.translate !== 'none'; f.turned ||= c.scale !== 'none' || c.rotate !== 'none'; f.eases ||= slow(c.transitionProperty, c.transitionDuration);
  }
  for (const e of all.slice(0, 3)) { const o = overruled(e); f.appears ||= o.moves; f.eases ||= o.eases; f.starts = [...new Set([...f.starts, ...o.starts])]; if (o.shown !== null) f.shown = f.shown === null || f.shown === o.shown ? o.shown : '' }
  for (const e of all.slice(0, 3)) for (const { style } of others(e)) { const n = style.animationName || style.animation; if (n && n !== 'none' && n !== 'initial') later.add(n.split(/[ ,]/)[0]); f.shifts ||= !!style.transform && style.transform !== 'none' }
  f.animations = [...animations]; f.later = [...later]; return f;
}
