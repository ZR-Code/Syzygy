// The demo's session, on a page that isn't ours. It never changes the element: the preview is an animation on top of it, and
// taking that away leaves everything as the page made it, also when React draws it again in the meantime.
import { Session, type Look, type State } from '../../../src/tool/session.ts';
import type { FxId } from '../../../src/tool/effects.ts';
import type { Own } from '../../../src/engine/layers.ts';
import { toCss, toMotion, toNote } from '../../../src/engine/export.ts';
import { returns } from '../../../src/engine/trigger.ts';
import { guard } from './guard.ts';
import { facts, hex, movable, widens } from './facts.ts';
import { pose, total } from '../../../src/engine/play.ts';

export const MARK = 'data-syzygy';
/** File, line and column, without the fingerprint. */
export const spotOf = (e: Element | null) => e?.getAttribute(MARK)?.replace(/:[^:]*$/, '') ?? null;
const WORD: Record<string, string> = { a: 'link', p: 'text', span: 'label', ul: 'list', ol: 'list', li: 'list item', img: 'picture', svg: 'icon', h1: 'title', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading', tr: 'row', td: 'cell', th: 'cell', nav: 'navigation', article: 'article', input: 'field', textarea: 'field', select: 'choice', main: 'main part' };
export const wordFor = (e: Element) => { const t = e.tagName.toLowerCase(), role = e.getAttribute('role'); return role && /^(dialog|alertdialog|menu|menuitem|tab|tooltip|listbox|option)$/.test(role) ? role.replace('alertdialog', 'dialog').replace('menuitem', 'menu item') : WORD[t] ?? (t === 'div' ? 'box' : t) };
/** `Card.tsx:12` */
export const placeFor = (e: Element) => { const m = /([^/]+):(\d+):\d+$/.exec(spotOf(e) ?? ''); return m ? `${m[1]}:${m[2]}` : null };

export class Page extends Session {
  glass: HTMLElement | null = null; layer: HTMLElement | null = null; override root: HTMLElement;
  /** Where it was picked, so it can be found again after the page was drawn anew. */
  private origin5: { spot: string | null; i: number } = { spot: null, i: 0 }; /** What is on top of an element: its place adds up with the one it has, everything else takes the place of its own. */ private moves5 = new Map<Element, { add: Animation; put: Animation | null; look: string }>(); private away5 = new Map<string, State>(); private timer = 0;
  constructor(root: HTMLElement) { super(); this.root = root }

  // What is under the mouse.
  /** The page under the glass. */
  under(x: number, y: number): Element | null { for (const e of document.elementsFromPoint(x, y)) if (e !== guard.host) return e === document.documentElement || e === document.body ? null : e; return null }
  protected override on5(e: Event): Element | null { const t = e.composedPath()[0]; if (!(t instanceof Element)) return null; return t.classList.contains('glass') && t.getRootNode() === guard.host?.shadowRoot ? this.under((e as MouseEvent).clientX, (e as MouseEvent).clientY) : t }
  override path(t: Element): HTMLElement[] { const all: HTMLElement[] = []; for (let e: Element | null = t.closest('svg') ?? t; e && e !== document.body && e !== document.documentElement; e = e.parentElement) if (e !== guard.host && !e.parentElement?.closest('svg')) all.unshift(e as HTMLElement); return all }
  /** Exactly what is pointed at. What is around it is one click away. */
  protected override piece(t: EventTarget | null) { return t instanceof Element && !t.closest('[data-tool]') && t.isConnected && document.contains(t) ? this.path(t).at(-1) ?? null : null }
  override nameOf(e: HTMLElement) { return wordFor(e) }
  protected override tagOf(e: HTMLElement) { const at = placeFor(e); return at ? `${wordFor(e)}, ${at}` : wordFor(e) }
  protected override kin() { return [] }
  override get alike() { return [] }
  override get inner() { return !!this.el?.firstElementChild }

  // What is done to it.
  protected override mark5() {}
  protected override grab(_: Element, id: number) { this.glass?.setPointerCapture(id) }
  protected override wear(e: HTMLElement, look: Look | null) {
    const a = this.moves5.get(e); if (!look) { a?.add.cancel(); a?.put?.cancel(); this.moves5.delete(e); return }
    const on = (frame: Keyframe, was: Animation | null | undefined, composite: CompositeOperation) => { if (was) { (was.effect as KeyframeEffect).setKeyframes([frame, frame]); return was } const b = e.animate([frame, frame], { id: 'syzygy', duration: 1000, fill: 'both', composite }); b.pause(); b.currentTime = 0; return b };
    const { translate, ...rest } = look, more = Object.fromEntries(Object.entries(rest).filter(q => q[1])), any = Object.keys(more).length > 0; if (!any) a?.put?.cancel(); this.moves5.set(e, { add: on({ translate: translate || '0px' }, a?.add, 'add'), put: any ? on(more, a?.put, 'replace') : null, look: JSON.stringify(look) });
  }
  override seen5(e: HTMLElement) { return this.moves5.get(e)?.look ?? '' }
  protected override bare<T>(e: HTMLElement, f: () => T): T { const a = this.moves5.get(e); if (!a) return f(); const all = [a.add, ...(a.put ? [a.put] : [])]; for (const q of all) q.cancel(); try { return f() } finally { for (const q of all) { q.pause(); q.currentTime = 0 } } }
  protected override looks(e: HTMLElement): Own { const o = this.styled(e, e), c = getComputedStyle(e); return { ...o, color: hex(o.paint === 'color' ? c.color : c.backgroundColor) } } // in any way CSS can write a color
  /** What this can’t do on a page that isn’t ours: nothing is kept in its browser, and the code comes with the save. */
  override can(id: FxId) { return !['keep', 'code', 'saved', 'wrong'].includes(id) && super.can(id) }
  protected override measure() { if (!this.el || this.drag) return; const h = this.spotOf(this.el), was = this.state.home; if (!was || Math.abs(h.x - was.x) + Math.abs(h.y - was.y) + Math.abs(h.w - was.w) + Math.abs(h.h - was.h) > 0.5) this.set({ home: h }) }
  protected override save() {}
  /** What the server has to know. It is measured without the preview. */
  get about() { const e = this.chosen!, s = this.enters, T = total(s), far = Math.max(...Array.from({ length: 31 }, (_, i) => pose(s, (T * i) / 30).x)); return this.bare(e, () => ({ ...facts(e, this.acts5), widens: widens(e, far), own: this.look2(e) })) }
  private look2(e: HTMLElement) { const { radius, color } = this.looks(e); return { radius, color } }
  /** How it comes in, whichever part is being changed. */
  get enters() { return this.pair().enter }
  /** What it does on hover and on press, with the way back. */
  private get acts5() { const { when, exit, also } = this.all5.acts, { spec } = this.all5, one = (by: 'hover' | 'press') => (when === by ? { on: spec, off: exit ?? spec } : also?.by === by ? { on: also.on, off: also.off } : by === 'press' && also?.press ? also.press : null); return { hover: one('hover'), press: one('press') } }
  /** Only what isn't safe as it is. */
  smaller5() { const f = this.about, by = (['hover', 'press'] as const).filter(q => { const r = f.reach[q]; return r && (r.leaves || r.covers || r.far > 25 || (q === 'hover' && r.inside > 3)) }); this.calmer(by, f.area.room >= 1 ? Math.min(3, f.area.room) : 3) }
  /** Everything there is to save, and what can only be told. */
  get all5() {
    const s = this.state, { enter, exit } = this.pair(), when = s.trigger, back = returns(when), over = [...(s.text ? ['text'] : []), ...(s.others.length ? ['group'] : []), ...(when === 'open' ? ['open'] : exit && !back ? ['exit'] : [])];
    return { spec: enter, over, acts: { when: when === 'open' ? 'load' : when, exit: back ? exit : null, also: this.also() }, words: { note: this.code(toNote), css: this.code(toCss), motion: this.code(toMotion) } };
  }

  /** Only a press on the element itself brings its movement back: what is inside it can be chosen, too. */
  protected override kept4(t: Element | null) { const e = this.piece(t), q = e && e !== this.main ? this.shelf.get(e) : undefined; return e && q ? { main: e, ...q } : null }
  /** It is in the code now, so the next time starts from nothing. */
  saved5 = () => { this.close(); this.shelf.clear() };
  protected override pick(e: HTMLElement) {
    const kept = e === this.main ? undefined : this.shelf.get(e); if (kept) { this.resume({ main: e, ...kept }); const spot = spotOf(e); this.origin5 = { spot, i: this.same(spot).indexOf(e) }; return }
    super.pick(e); const spot = spotOf(e); this.origin5 = { spot, i: this.same(spot).indexOf(e) }; const had = this.away5.get(this.key5); if (had) { this.away5.delete(this.key5); this.resume({ main: e, s: { ...had, others: [], who: null, plans: [] }, el: e }); return }
    if (!movable(e)) this.set({ note: `This ${wordFor(e)} is part of a line of text, and browsers can’t move that on its own. Choose what is around it below.` });
  }
  /** Another one instead: around it, or inside it. */
  take = (e: HTMLElement) => { if (this.state.mode === 'setting' || this.state.mode === 'ready') this.pick(e) };
  aim = (e: HTMLElement | null) => { const r = e?.getBoundingClientRect(); this.set({ hover: e && r ? { name: this.tagOf(e), rect: { x: r.x, y: r.y, w: r.width, h: r.height } } : null }) };
  private get key5() { return `${this.origin5.spot}#${this.origin5.i}` }
  private same(spot: string | null) { return spot ? [...document.querySelectorAll<HTMLElement>(`[${MARK}^="${CSS.escape(spot)}:"]`)] : [] }

  /** The page moves on by itself: it scrolls, is drawn again, or takes the element away. */
  private look5 = () => {
    if (this.state.mode === 'idle' || !this.el) return; if (this.el.isConnected) return this.measure(); if (this.drag) this.cancelDrag();
    const again = this.same(this.origin5.spot)[this.origin5.i], s = this.state.back ?? this.state; if (again && again.tagName === this.el.tagName) { cancelAnimationFrame(this.raf); this.moves5.clear(); this.worn.clear(); this.past = []; this.future = []; this.main = this.el = again; this.owns.set(again, this.looks(again)); this.set({ home: this.spotOf(again) }); this.show(); return }
    if (s.take) this.away5.set(this.key5, { ...s, mode: 'playing', at: null, open: null, hover: null, grip: null, note: '', landing: false }); const n = s.name; this.moves5.clear(); this.worn.clear(); this.past = []; this.future = []; this.main = null; this.el = null; this.shelf.clear(); cancelAnimationFrame(this.raf);
    this.state = { ...this.empty, note: `The ${n} left the page.${s.take ? ' Your movement is kept. Press Cancel, bring it back, then press Animate and click it.' : ' If you still want it, press Cancel and bring it back first.'}`, mode: 'choosing' }; this.set({});
  };

  override attach() {
    const each = () => { this.look5(); this.top5() }; this.timer = window.setInterval(each, 150); const scrolled = () => requestAnimationFrame(this.look5), leave = (e: Event) => { if (e.target !== window) return; this.held = this.keyed = false; this.root.classList.remove('picking'); this.cancelDrag(); if (this.state.hover) this.set({ hover: null }) };
    window.addEventListener('scroll', scrolled, { capture: true, passive: true }); window.addEventListener('resize', scrolled); window.addEventListener('blur', leave);
    const off = this.subscribe(this.switch5); return () => { off(); clearInterval(this.timer); window.removeEventListener('scroll', scrolled, { capture: true }); window.removeEventListener('resize', scrolled); window.removeEventListener('blur', leave) };
  }
  private wheel = (e: WheelEvent) => {
    if (!(e.composedPath()[0] as Element).classList?.contains('glass')) return; e.stopImmediatePropagation(); const by = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1, x = e.deltaX * by, y = e.deltaY * by;
    for (let t = this.under(e.clientX, e.clientY); t && t !== document.body; t = t.parentElement) { const c = getComputedStyle(t), can = (o: string, d: number, at: number, room: number) => /auto|scroll/.test(o) && (d > 0 ? at < room - 1 : d < 0 && at > 0); if (can(c.overflowY, y, t.scrollTop, t.scrollHeight - t.clientHeight) || can(c.overflowX, x, t.scrollLeft, t.scrollWidth - t.clientWidth)) { e.preventDefault(); t.scrollBy({ left: x, top: y, behavior: 'instant' }); return } }
  };
  /** On and off. Off means that nothing is left in the page's way. */
  private switch5 = () => { const on = this.state.mode !== 'idle'; if (on === !!guard.sink) return; guard.sink = on ? this.hear : null; if (on) window.addEventListener('wheel', this.wheel, { capture: true, passive: false }); else window.removeEventListener('wheel', this.wheel, { capture: true }) };
  private hear = (e: Event) => {
    const t = e.composedPath()[0] as Element, p = e as PointerEvent;
    switch (e.type) {
      case 'pointerdown': return this.down(p); case 'pointerup': return this.up(p); case 'pointercancel': this.held = false; this.cancelDrag(); return;
      case 'pointerrawupdate': return this.sample(p); case 'pointermove': if (!('onpointerrawupdate' in window)) this.sample(p); this.through(p, t); return this.move(p);
      case 'dblclick': if (t.classList?.contains('glass')) this.deeper(p); return;
      case 'keydown': { const k = e as KeyboardEvent, typing = !!t.closest?.('[data-typing]') && t.getRootNode() !== document; if (!t.closest?.('.dock') && (k.key === 'ArrowUp' || k.key === 'ArrowDown') && this.state.name && (this.state.mode === 'setting' || this.state.mode === 'ready')) { this.step5(k.key === 'ArrowUp'); e.preventDefault(); return } this.key(k); if (!typing && !k.metaKey && !k.ctrlKey && t.getRootNode() === document && (k.key.length === 1 || /^(Enter|Backspace|Delete|Escape|Arrow|Page|Home|End)/.test(k.key))) e.preventDefault(); return }
      case 'keyup': this.keyed = false; if ((e as KeyboardEvent).key === 'Alt') { this.root.classList.remove('picking'); if (this.state.hover) this.set({ hover: null }) } return;
      case 'contextmenu': case 'dragstart': case 'mousedown': case 'touchstart': if (t.classList?.contains('glass')) e.preventDefault();
    }
  };
  /** The mouse is behind the panel. */
  private through(e: PointerEvent, t: Element) { const r = this.state.mode === 'choosing' && t.classList?.contains('glass') ? this.root.querySelector('.dock')?.getBoundingClientRect() : null; this.root.classList.toggle('through', !!r && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) }
  /** The deepest one that was chosen, to find the way back down. */
  deep: HTMLElement | null = null;
  get around(): HTMLElement[] { const e = this.chosen; if (!e) return []; if (!this.deep?.isConnected || !e.contains(this.deep)) this.deep = e; return this.path(this.deep) }
  private step5(up: boolean) { const all = this.around, i = all.indexOf(this.chosen!) + (up ? -1 : 1); if (all[i]) this.take(all[i]) }

  /** Always in front, also of a dialog that the browser puts above everything else. */
  /** What was said last time is over. */
  fresh5() { if (this.state.note) this.set({ note: '' }) }
  private front: Element | null = null; behind5 = () => { this.front = null; this.top5() };
  top5 = () => {
    const h = guard.host; if (!h) return; const modal = [...document.querySelectorAll('dialog')].filter(d => d.matches(':modal')).at(-1) ?? null, home: Element = modal ?? document.documentElement;
    if (h.parentElement !== home) { home.append(h); this.front = null } const l = this.layer; if (!l?.showPopover) return; const last = [...document.querySelectorAll('[popover]')].filter(p => p.matches(':popover-open')).at(-1) ?? modal; if (!l.matches(':popover-open')) l.showPopover(); else if (last !== this.front) { l.hidePopover(); l.showPopover() } this.front = last;
  };
}
