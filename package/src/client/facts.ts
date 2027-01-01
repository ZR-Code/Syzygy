// What the browser knows about an element that its code doesn't say.
import type { Enters, Facts } from '../server/ask.ts';
import { PROPERTY, GROUPS, type GroupId } from '../server/groups.ts';
import { MARK } from './page.ts';
import { area, type Act } from './area.ts';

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
      if (at && own.style && (own.style.animationName || own.style.transform || own.style.animation || GROUPS.some(g => own.style.getPropertyValue(PROPERTY[g])))) { let bare = at.replace(PSEUDO, ''); const named = /[.#]/.test(bare.replace(STATE, '')); bare = bare.replace(STATE, q => (named || e.closest(`[${/^\[([\w-]+)/.exec(q)![1]}]`) ? '' : q)); bare = bare.replace(/:(is|where)\(\s*\)/g, '').replace(/:not\([^()]*\)/g, ''); if (bare !== at) try { const now = e.matches(at); if (!now && e.matches(bare.trim() || '*')) out.push({ needs: at, style: own.style }) } catch { /* not a selector any more */ } }
      const more = (r as CSSGroupingRule).cssRules; if (more?.length) go(more, at);
    } };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) try { go(s.cssRules, null) } catch { /* from another website, such as a font */ } return out;
}
/** Does this part of a style sheet count in this window? */
const active = (r: CSSRule) => (r instanceof CSSMediaRule ? matchMedia(r.media.mediaText).matches : typeof CSSSupportsRule !== 'undefined' && r instanceof CSSSupportsRule ? CSS.supports(r.conditionText) : true);
const slow = (props: string, times: string) => { const d = secs(times); return props.split(',').some((p, i) => /^\s*(all|transform|translate)\s*$/.test(p) && d[i % d.length] > 0) };
/** Is this only about the mouse or the keyboard being on the element itself? Then an answer of ours can take its place. Not when it is about something around it. */
function answers(e: Element, r: Rule): boolean {
  const DOES = /(?<!\\):(hover|active|focus-visible|focus)(?![\w-])/g, parts = r.needs.split(/,(?![^(]*\))(?![^[]*\])/).map(p => p.trim()).filter(p => { try { return e.matches(p.replace(PSEUDO, '').replace(STATE, '').replace(/:not\([^()]*\)/g, '') || '*') } catch { return false } });
  return parts.length > 0 && parts.every(p => { const cut = Math.max(...[...p.matchAll(/[\s>+~]+(?![^(]*\))(?![^[]*\])/g)].map(m => m.index + m[0].length), 0), around = p.slice(0, cut), self = p.slice(cut); if (new RegExp(DOES.source).test(around) || !new RegExp(DOES.source).test(self)) return false; try { return e.matches(around + (self.replace(DOES, '') || '*')) } catch { return false } });
}
/** The mark that something hidden waits for: `.reveal:not([data-revealed])` hides it until a script gives it that attribute. Only when it is on it now. */
function awaits(e: Element, r: Rule): string | null {
  if (!(r.style.opacity !== '' && +r.style.opacity === 0) && !/^(hidden|collapse)$/.test(r.style.visibility)) return null;
  for (const m of r.needs.matchAll(/:not\((\[[\w-]+(?:=[^\]]*)?\]|\.[\w-]+)\)/g)) try { if (e.matches(m[1]) && e.matches(r.needs.slice(0, m.index) + r.needs.slice(m.index + m[0].length))) return m[1] } catch { /* not a selector any more */ } return null;
}
/** The rules that hid it until then. A style sheet may also write them for a class, which isn't a state for `others`. */
function hiding(e: Element): Rule[] {
  const out: Rule[] = [], go = (rules: CSSRuleList, up: string | null) => { for (const r of rules) { if (!active(r)) continue; const own = r as CSSStyleRule; let at = up; if (own.selectorText !== undefined && own.style) { at = own.selectorText; if (up) at = at.includes('&') ? at.replace(/(?<!\\)&/g, `:is(${up})`) : `:is(${up}) :is(${at})`; const rule = { needs: at, style: own.style }; if (at.includes(':not(') && !/(?<!\\):(hover|focus|active|target|checked|disabled)/.test(at) && awaits(e, rule)) out.push(rule) } const more = (r as CSSGroupingRule).cssRules; if (more?.length) go(more, at) } };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) try { go(s.cssRules, null) } catch { /* from another website */ } return out;
}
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
/** How strong the rules are that decide about it, in class names: `.menu .item.open` is 3. One from us has to be stronger to take their place. `way` is for what it animates, `look` for its transitions and everything that a hover can change. An id counts as 100, and `@layer` as nothing. */
function weigh(e: Element): { way: number; look: number } {
  const out = { way: 0, look: 0 }, parts = (at: string) => at.split(/,(?![^(]*\))(?![^[]*\])/), strength = (at: string) => { const q = at.replace(/\\./g, 'x').replace(/\[[^\]]*\]/g, '[').replace(/:where\([^()]*\)/g, '').replace(/::[\w-]+/g, '').replace(/:(is|not|has)\(/g, '('); return (q.match(/#/g) ?? []).length * 100 + (q.match(/[.[:]/g) ?? []).length };
  const go = (rules: CSSRuleList, up: string | null) => { for (const r of rules) {
    if (!active(r) || (typeof CSSLayerBlockRule !== 'undefined' && r instanceof CSSLayerBlockRule)) continue; const own = r as CSSStyleRule; let at = up; if (own.selectorText !== undefined && own.style) { at = own.selectorText; if (up) at = at.includes('&') ? at.replace(/(?<!\\)&/g, `:is(${up})`) : `:is(${up}) ${at}` } const s = own.style ?? (r as unknown as { style?: CSSStyleDeclaration }).style;
    if (at && s?.length) { const way = !!(s.animationName || s.animation), look = !!(s.transitionProperty || s.transition || GROUPS.some(g => s.getPropertyValue(PROPERTY[g]))); if (way || look) for (const p of parts(at)) try { if (e.matches(p.replace(/(?<!\\):(hover|active|focus-visible|focus-within|focus)(?![\w-])/g, ':nth-child(n)'))) { const n = strength(p); if (way) out.way = Math.max(out.way, n); if (look) out.look = Math.max(out.look, n) } } catch { /* not a selector any more */ } }
    const more = (r as CSSGroupingRule).cssRules; if (more?.length) go(more, at);
  } };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) try { go(s.cssRules, null) } catch { /* from another website */ } return out;
}
/** Every rule with this name, where the last one counts. */
function framesOf(name: string): CSSKeyframesRule | null {
  let found: CSSKeyframesRule | null = null; const go = (rules: CSSRuleList) => { for (const r of rules) { if (!active(r)) continue; if (r instanceof CSSKeyframesRule) { if (r.name === name) found = r } else if ((r as CSSGroupingRule).cssRules?.length) go((r as CSSGroupingRule).cssRules) } };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) try { go(s.cssRules) } catch { /* from another website */ } return found;
}
/** The attribute that has to be on it for its animation, by the rules that give it one. Null when they don't agree. */
function gateOf(e: Element): string | null {
  const all = new Set<string>(); const go = (rules: CSSRuleList, up: string | null) => { for (const r of rules) {
    if (!active(r)) continue; const own = r as CSSStyleRule; let at = up; if (own.selectorText !== undefined && own.style) { at = own.selectorText; if (up) at = at.includes('&') ? at.replace(/(?<!\\)&/g, `:is(${up})`) : `:is(${up}) :is(${at})` } const s = own.style ?? (r as unknown as { style?: CSSStyleDeclaration }).style;
    if (at && s && (s.animationName || s.animation) && !/^(none|initial)$/.test(s.animationName)) try { if (e.matches(at)) all.add(/(?<!\\):(hover|focus|active|target)/.test(at) ? '?' : (last(at, e).replace(/:not\([^()]*\)/g, '').match(/(?<!\\)\[(data|aria|open|hidden)[^\]]*\]/g) ?? []).join('')) } catch { /* not a selector any more */ }
    const more = (r as CSSGroupingRule).cssRules; if (more?.length) go(more, at);
  } };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) try { go(s.cssRules, null) } catch { /* from another website */ }
  return all.size === 1 && ![...all][0].includes('?') && ([...all][0].match(/\[/g) ?? []).length < 2 ? [...all][0] : null;
}
/** `[data-state=open]` and `[data-state=closed]`, or `[data-open]` and `[data-closed]`: never both at once. */
function never(gate: string, other: string) {
  const name = (q: string) => /^\[([\w-]+)/.exec(q)?.[1] ?? '', value = (q: string) => /=\s*["']?([^"'\]]*)/.exec(q)?.[1] ?? null, turns = /^data-(open|closed|ending-style|starting-style|enter|leave|entering|exiting)$/;
  return (other.match(/(?<!\\)\[[^\]]+\]/g) ?? []).some(q => (name(q) === name(gate) ? value(q) !== null && value(gate) !== null && value(q) !== value(gate) : turns.test(name(q)) && turns.test(name(gate))));
}
/** Comes in with an animation of the project's own, once, and what that does is known: then a saved movement can take its place. */
function entersOf(e: Element, later: Rule[]): Enters | null {
  const c = getComputedStyle(e), name = c.animationName; if (name === 'none' || name.includes(',') || !/^[\d.]+$/.test(c.animationIterationCount) || +c.animationIterationCount !== 1 || /reverse/.test(c.animationDirection) || !(parseFloat(c.animationDuration) > 0)) return null;
  const gate = gateOf(e), k = framesOf(name); if (gate === null || !k || !later.every(r => gate && never(gate, r.needs))) return null;
  const fades: [string, string][] = [], also = new Set<string>(), stays = /forwards|both/.test(c.animationFillMode); /** Shared keyframes name effects that this element doesn't use: `blur(var(--enter-blur, 0))`. */ const idle = (v: string) => { const vars = v.match(/--[\w-]+/g); return !!vars && vars.every(q => /^(0[a-z%]*)?$/.test(c.getPropertyValue(q).trim())) };
  for (const f of k.cssRules as unknown as Iterable<CSSKeyframeRule>) for (const p of f.style) { if (p === 'opacity') fades.push([f.keyText, f.style.opacity]); else if (!(TURNS as readonly string[]).includes(p) && !/^(animation|--)/.test(p) && !idle(f.style.getPropertyValue(p))) also.add(p) }
  if (stays && also.size) return null; // it would lose what the animation leaves behind
  return { name, gate, fades, time: `${c.animationDuration} ${c.animationTimingFunction} ${c.animationDelay} ${c.animationFillMode}`, also: [...also], same: later.some(r => (r.style.animationName || r.style.animation).split(/[ ,]+/).includes(name)) };
}
/** Its transitions, as they are written. */
const slides = (c: CSSStyleDeclaration) => { const cut = (v: string) => v.split(/,(?![^(]*\))/).map(q => q.trim()), [p, d, w, f, b] = [c.transitionProperty, c.transitionDuration, c.transitionDelay, c.transitionTimingFunction, c.transitionBehavior ?? 'normal'].map(cut), at = (l: string[], i: number) => l[i % l.length]; return p.map((q, i) => `${q} ${at(d, i)}${parseFloat(at(w, i)) ? ` ${at(w, i)}` : ''}${at(f, i) === 'ease' ? '' : ` ${at(f, i)}`}${at(b, i) === 'normal' ? '' : ` ${at(b, i)}`}`).join(', ') };
const flat = (m: DOMMatrix) => Math.abs(m.a - 1) + Math.abs(m.b) + Math.abs(m.c) + Math.abs(m.d - 1) < 0.005 && m.is2D;
/** Is something around it scaled or turned? */
function warped(e: Element) { for (let p = e.parentElement; p; p = p.parentElement) { const c = getComputedStyle(p); if ((c.scale !== 'none' && c.scale !== '1') || (c.rotate !== 'none' && c.rotate !== '0deg') || (c.transform !== 'none' && !flat(new DOMMatrix(c.transform))) || (c.zoom && c.zoom !== '1' && c.zoom !== 'normal')) return true } return false }
const secs = (t: string) => t.split(',').map(q => parseFloat(q));

/** Would it make the page wider for a moment? Not when something around it cuts it off, or when it isn't part of what scrolls. */
export function widens(e: Element, by: number) {
  if (by <= 0 || e.getBoundingClientRect().right + by <= document.documentElement.clientWidth) return false; const cut = (q: Element) => /hidden|clip/.test(getComputedStyle(q).overflowX); if (cut(document.documentElement) || cut(document.body)) return false;
  for (let p: Element | null = e; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).position === 'fixed' || p.matches('dialog, [popover]') || (p !== e && getComputedStyle(p).overflowX !== 'visible')) return false; return true;
}
const brush = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!; brush.canvas.width = brush.canvas.height = 1;
/** Any color CSS knows, as red, green, blue and how solid it is, from 0 to 255. */
export function rgba(color: string): number[] { brush.clearRect(0, 0, 1, 1); brush.fillStyle = '#000'; brush.fillStyle = color; brush.fillRect(0, 0, 1, 1); return [...brush.getImageData(0, 0, 1, 1).data] }
export const hex = (color: string) => `#${rgba(color).slice(0, 3).map(q => q.toString(16).padStart(2, '0')).join('')}`;
/** What it has of its own that an animation could take the place of. */
function has(e: Element): GroupId[] {
  const c = getComputedStyle(e), all: [GroupId, boolean][] = [['translate', c.translate !== 'none'], ['scale', c.scale !== 'none'], ['rotate', c.rotate !== 'none'], ['transform', c.transform !== 'none'], ['opacity', +c.opacity !== 1], ['filter', c.filter !== 'none'], ['clip', c.clipPath !== 'none'], ['textShadow', c.textShadow !== 'none'], ['corners', (q => !q.every(v => v === q[0] && /^[\d.]+px$/.test(v)))([c.borderTopLeftRadius, c.borderTopRightRadius, c.borderBottomRightRadius, c.borderBottomLeftRadius])], ['background', c.backgroundImage !== 'none' || rgba(c.backgroundColor)[3] !== 255], ['text', rgba(c.color)[3] !== 255 || /text/.test(c.backgroundClip) || rgba(c.webkitTextFillColor).join() !== rgba(c.color).join()]];
  return all.filter(q => q[1]).map(q => q[0]);
}
/** What a CSS transition runs on. */
const eased = (c: CSSStyleDeclaration): GroupId[] => { const d = secs(c.transitionDuration), all = c.transitionProperty.split(',').map((p, i) => ({ p: p.trim(), on: d[i % d.length] > 0 })).filter(q => q.on); return GROUPS.filter(g => all.some(q => q.p === 'all' || q.p === PROPERTY[g] || (g === 'corners' && /^border-.*radius$/.test(q.p)))) };
/** About every copy of it that the same code draws. */
export function facts(el: Element, acts: { hover: Act | null; press: Act | null }): Facts {
  const mark = el.getAttribute(MARK), every = mark ? [...document.querySelectorAll(`[${MARK}="${CSS.escape(mark)}"]`)] : [el], wait = [...new Map(hiding(el).map(r => [awaits(el, r)!, r])).entries()], gate = wait.length === 1 ? wait[0][0] : null, /** Copies further down may still wait. */ all = gate ? every.filter(e => e.matches(gate)) : every, animations = new Set<string>(), later = new Set<string>(), f: Facts = { count: every.length, tag: el.tagName.toLowerCase(), display: movable(el) ? 'block' : getComputedStyle(el).display, classes: [...el.classList], animations: [], later: [], transform: false, flat: true, translate: false, turned: false, shifts: false, eases: false, appears: false, enters: null, starts: [], shown: null, waits: null, replies: [], stirs: false, weight: weigh(el), within: (() => { for (let p = el.parentElement; p; p = p.parentElement) if (getComputedStyle(p).animationName !== 'none') return true; return false })(), slides: slides(getComputedStyle(el)), warped: warped(el), widens: false, own: { radius: 0, color: '' }, has: [], states: [], eased: [], wide: false, size: Math.round(Math.max((el as HTMLElement).offsetWidth ?? 0, (el as HTMLElement).offsetHeight ?? 0)), small: all.length === 1 && el.getBoundingClientRect().height < innerHeight / 2, ...area(all.includes(el) ? all : [el, ...all], acts) }, add = (to: GroupId[], more: GroupId[]) => { for (const g of more) if (!to.includes(g)) to.push(g) };
  for (const e of all.slice(0, 60)) {
    const c = getComputedStyle(e); if (c.animationName !== 'none') c.animationName.split(', ').forEach(n => n !== 'none' && animations.add(n));
    for (const a of e.getAnimations()) if (a.id !== 'syzygy' && !(a instanceof CSSTransition) && !(a instanceof CSSAnimation)) animations.add('one made by a script');
    f.transform ||= c.transform !== 'none'; f.flat &&= c.transform === 'none' || flat(new DOMMatrix(c.transform)); f.translate ||= c.translate !== 'none'; f.turned ||= c.scale !== 'none' || c.rotate !== 'none'; f.eases ||= slow(c.transitionProperty, c.transitionDuration); add(f.has, has(e)); add(f.eased, eased(c)); f.wide ||= /okl|lab\(|lch\(|color\(/.test(c.boxShadow);
  }
  for (const e of all.slice(0, 3)) { const o = overruled(e); f.appears ||= o.moves; f.eases ||= o.eases; f.starts = [...new Set([...f.starts, ...o.starts])]; if (o.shown !== null) f.shown = f.shown === null || f.shown === o.shown ? o.shown : '' }
  if (gate && f.shown === null && !f.starts.length) { f.shown = gate; f.waits = TURNS.filter(t => set(wait[0][1].style.getPropertyValue(t))) } else if (wait.length) f.shown = '';
  const drawn = all.filter(e => e.getClientRects().length); // a closed copy that isn't drawn plays it when it opens, like before
  const come = animations.size === 1 ? drawn.slice(0, 3).map(e => JSON.stringify(entersOf(e, others(e).filter(r => { const n = r.style.animationName || r.style.animation; return !!n && !/^(none|initial)/.test(n) })))) : [];
  if (come.length && come.every(q => q === come[0])) f.enters = JSON.parse(come[0]); // closing it, and the like, stays as it is
  for (const e of all.slice(0, 3)) for (const r of others(e)) { if (awaits(e, r)) continue; const { style } = r, n = style.animationName || style.animation; if (n && n !== 'none' && n !== 'initial') later.add(n.split(/[ ,]/)[0]); const moved = TURNS.filter(t => set(style.getPropertyValue(t))); f.shifts ||= moved.includes('transform'); if (moved.length) { if (answers(e, r)) f.replies = [...new Set([...f.replies!, ...moved])]; else f.stirs = true } add(f.states, GROUPS.filter(g => (style.getPropertyValue(PROPERTY[g]) && ((TURNS as readonly string[]).includes(g) ? moved.includes(g as never) : true)) || (g === 'corners' && style.borderTopLeftRadius))) }
  f.animations = [...animations]; f.later = f.enters ? [] : [...later]; return f;
}
