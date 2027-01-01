// The whole flow: choose something, set the start, perform, adjust. Moves elements directly, so nothing waits for React.
// While performing, whatever is grabbed leads and everything else follows. After that, a pose can be set at any moment.
import * as shelf from './shelf.ts'; import { NORMAL, type Loop, type Point, type Pose, type Sample, type Spec, type Take, type VersionId, type Wipe } from '../engine/types.ts';
import { ITEMS, item, STYLES, type FxId, type Key, type StyleId, type Use } from './effects.ts';
import { clip, inner, pose, round, shadow, still, stop, total } from '../engine/play.ts';
import { adjust, bounceOf, understand, type Reading } from '../engine/understand.ts';
import { toAll } from '../engine/export.ts';
import { carry, flip } from '../engine/exit.ts';
import { back, goes, returns, roams, Runner, type Trigger } from '../engine/trigger.ts';
import { boxed, calm, Stage, stays, type Also, type Doing } from '../engine/both.ts';
import { css, isFill, mix, read, simple, turnInto, write, type Kind } from '../engine/paint.ts';
import { resample, smooth, STEP } from '../engine/clean.ts';
import { AMOUNTS, colorAt, follow, holds, LAYERS, moment, moments, perform, plain, restart, seems, shape, speedFor, simplify, span, stronger, toPull, toValue, TURN, playOf, type Amount, type Dot, type Effects, type End, type Feel, type LayerId, type LayerTake, type Leg, type Own, type Saved, type Shaped, type LeadId, type Start, type Step } from '../engine/layers.ts';

export type Mode = 'idle' | 'choosing' | 'setting' | 'ready' | 'acting' | 'playing' | 'live'; // live: a handle is held while it plays
/** A moment of the animation: its start, its end, or a share of the hand's time. */
export type At = number | 'end';
type Rect = { x: number; y: number; w: number; h: number };
export type State = {
  mode: Mode; name: string; home: Rect | null; start: Start; fade: boolean; take: Take | null; lead: LeadId; reading: Reading | null; pauses: boolean;
  version: VersionId; speed: number; bounce: number | null; wrong: boolean; note: string; id: string; hover: { rect: Rect; name: string } | null; landing: boolean;
  end: End; /** From takes made before there were poses: a size or angle recorded on top, and the older fade. */ hands: Partial<Record<LayerId, LayerTake | null>>; fadeIn: boolean; poses: Dot[]; /** The leading size or angle was turned into poses. */ baked: boolean; muted: Partial<Record<LeadId, boolean>>; fadeOut: boolean;
  /** Steps with their own feel or speed. */ steps: Step[]; /** What the element looks like by itself. */ own: Own | undefined; /** The point it turns and grows around, in % of its box. */ origin: [number, number]; /** Which way it is revealed. */ wipe: Wipe; /** Seconds before it starts, and how often it plays. */ delay: number; loop: Loop | null;
  /** Exact seconds, once they are set. */ length: number | null; /** How far everything goes, compared to how it was made. The values themselves already have it in them. */ strength: number;
  /** What was added by name, in case it doesn't change anything yet. */ chips: FxId[]; /** The one whose control is open. */ open: FxId | null; /** Motion, CSS or a note, and whether the code shows. */ format: number; code: boolean;
  /** Elements that do the same, each `gap` seconds after the one before. */ others: HTMLElement[]; /** A click on the page adds one more, or takes it out. */ joining: boolean; gap: number; order: Order; /** The one that is changed on its own, or null for all of them. */ who: HTMLElement | null;
  /** Its words or its letters do it one after another, each `beat` seconds after the one before. */ text: By | null; beat: number;
  /** What starts it. */ trigger: Trigger; /** Is there a way out, and is it the one being changed? */ leaves: boolean; part: Part; /** The way out came with the trigger, so it goes with it too. */ given: boolean; /** Once it is there it also does something while the mouse is on it, or while it is pressed. */ also: By2 | 'both' | null; /** Those of the two that are left out for now. */ quiet: Partial<Record<By2, boolean>>; /** It has no entrance, only that. */ bare: boolean;
  /** The animations that aren't being changed now. */ plans: Kept[]; /** What the one being changed looked like when it was made from another. As long as nothing is different, it follows that one. */ twin: Plan | null;
  /** Where it is paused, or null while it plays. */ at: At | null;
  /** What the hand is on right now. */ grip: LeadId | null; /** The animation to return to when a change is given up. */ back: State | null;
};
/** The way in and the way out, and what it does under the mouse and how it goes back. */
export type Part = Doing; type By2 = Also['by']; const PARTS: Part[] = ['in', 'out', 'on', 'off', 'down', 'up'], FROM: Record<Part, Part> = { in: 'in', out: 'in', on: 'on', off: 'on', down: 'down', up: 'down' }, OF: Record<By2, [Part, Part]> = { hover: ['on', 'off'], press: ['down', 'up'] }, other = (by: By2): By2 => (by === 'hover' ? 'press' : 'hover');
/** Is this part of the hover, of the press, or of neither? */
export const partOf = (p: Part): By2 | null => (p === 'on' || p === 'off' ? 'hover' : p === 'down' || p === 'up' ? 'press' : null);
export type By = 'word' | 'letter';
const BEAT: Record<By, number> = { word: 0.06, letter: 0.03 };
/** Who goes first: as they were clicked, as they are on the page, the other way round, or outwards from the middle. */
export type Order = 'clicked' | 'first' | 'last' | 'middle';
/** Everything that belongs to one animation. The rest of the state is about the element, or the tool. */
const PLAN = ['take', 'start', 'end', 'poses', 'steps', 'lead', 'reading', 'pauses', 'version', 'speed', 'length', 'strength', 'bounce', 'fade', 'fadeIn', 'fadeOut', 'hands', 'baked', 'muted', 'wipe', 'delay', 'loop'] as const;
export type Plan = Pick<State, (typeof PLAN)[number]>;
type Kept = { who: HTMLElement | null; part: Part; plan: Plan; twin: Plan | null };
const planOf = (s: Plan): Plan => Object.fromEntries(PLAN.map(k => [k, s[k]])) as Plan, differs = (a: Plan, b: Plan) => PLAN.some(k => a[k] !== b[k]);
const HOME: Start = { x: 0, y: 0, scale: 1, rotate: 0, scaleX: 1, scaleY: 1 }, FIRM = 8; // px or units: less than this is no real distance to the start
const SMALL = 48; // px: the handles stay this far apart, however small the element gets
const EMPTY: State = { mode: 'idle', name: '', home: null, start: HOME, fade: false, take: null, lead: 'move', reading: null, pauses: false, version: 'clean', speed: 1, bounce: null, wrong: false, note: '', id: '', hover: null, landing: false, end: { scale: 1, rotate: 0, scaleX: 1, scaleY: 1 }, hands: {}, fadeIn: false, poses: [], baked: false, muted: {}, fadeOut: false, steps: [], own: undefined, origin: [50, 50], wipe: 'right', delay: 0, loop: null, length: null, strength: 1, chips: [], open: null, format: 0, code: false, others: [], joining: false, gap: 0.08, order: 'clicked', who: null, text: null, beat: BEAT.word, trigger: 'load', given: false, leaves: false, also: null, quiet: {}, bare: false, part: 'in', plans: [], twin: null, at: null, grip: null, back: null };
const PIECE = '[data-piece]';
/** The poses without one size or angle, everywhere or only where asked. */
const without = (poses: Dot[], id: LayerId, where: (q: Dot) => boolean = () => true): Dot[] => poses.map(q => (where(q) ? { ...q, [id]: undefined } : q)).filter(holds);
type Packed = Saved & { strength?: number }; type Alone = Partial<Record<Part, Packed>>;
/** Everything about an animation that isn't about the elements: what is saved to use again. */
type Bundle = Packed & { exit?: true | Packed; trigger?: Trigger; given?: boolean; text?: By; beat?: number; chips?: FxId[]; also?: { by: By2; on: Packed; off?: Packed; press?: { on: Packed; off?: Packed } }; quiet?: State['quiet']; bare?: true };
const SHELF = 'syzygy.animations';
/** Styles that a moment of the animation sets. Empty ones are the element's own. */
export type Look = Record<'transform' | 'clipPath' | 'boxShadow' | 'textShadow' | 'transformOrigin' | 'translate' | 'scale' | 'rotate' | 'opacity' | 'filter' | 'borderRadius' | 'backgroundColor' | 'color' | 'backgroundImage' | 'backgroundClip' | 'webkitTextFillColor', string>;
const BARE: Look = { transform: '', clipPath: '', boxShadow: '', textShadow: '', transformOrigin: '', translate: '', scale: '', rotate: '', opacity: '', filter: '', borderRadius: '', backgroundColor: '', color: '', backgroundImage: '', backgroundClip: '', webkitTextFillColor: '' };
type Drag = { id: number; from: Point; grip: LeadId; /** Setting the start, acting, setting a pose, changing one part while it plays, moving the pivot, or tilting it by hand. */ kind: 'set' | 'act' | 'pose' | 'live' | 'pin' | 'lean'; at: (x: number, y: number) => Point; samples: Sample[]; before: State; moved: boolean; way: number; /** Live: what the hand did, and when. */ track: { t: number; v: number }[]; /** The gradient when the drag began. */ color?: string; /** It is being recorded, although it was paused. */ wild?: boolean };

/** Has this browser seen the first hint of Adjust? */
const MET = 'syzygy.met';

export class Session {
  // Where it runs. The demo has marked parts and may change them. On a page that isn't ours, these are replaced.
  /** What shows the state to the styles: which handle is held, and whether something is being chosen. */
  root: HTMLElement = document.documentElement;
  /** What the mouse is on. */
  protected on5(e: Event): Element | null { return e.target instanceof Element ? e.target : null }
  /** Everything here that can be picked, from the outside in. */
  protected path(t: Element): HTMLElement[] { const all: HTMLElement[] = []; for (let e = t.closest<HTMLElement>(PIECE); e; e = e.parentElement?.closest<HTMLElement>(PIECE) ?? null) all.unshift(e); return all }
  nameOf(e: HTMLElement): string { return e.dataset.piece! }
  /** All that are called the same, as they are on the page. */
  protected kin(name: string): HTMLElement[] { return [...document.querySelectorAll<HTMLElement>(PIECE)].filter(e => e.dataset.piece === name) }
  /** Puts a look on an element, or takes it off. */
  protected wear(e: HTMLElement, look: Look | null) { Object.assign(e.style, look ?? BARE) }
  /** From now on every movement of the mouse comes here. */
  protected grab(t: Element, id: number) { t.setPointerCapture(id) }
  /** What the label says while something is being chosen. */
  protected tagOf(e: HTMLElement) { return this.nameOf(e) }
  /** The one with the handles. */
  protected mark5(e: HTMLElement, on: boolean) { e.classList.toggle('syz-live', on) }
  /** What an element looks like right now, to notice that it changes. */
  seen5(e: HTMLElement) { return e.style.cssText }
  /** Nobody has added or copied anything here yet. */
  fresh1 = (() => { try { return !shelf.OWN && !localStorage.getItem(MET) } catch { return false } })();
  /** From now on the hint is about the next things to do. */
  met = () => { if (!this.fresh1 || this.trial) return; this.fresh1 = false; try { localStorage.setItem(MET, '1') } catch { /* it is shown again */ } this.subs.forEach(f => f()) };
  state = EMPTY; saved = 0; trail: SVGPolylineElement | null = null; /** Follows time on the play bar. */ head: HTMLElement | null = null; /** Shows the value next to the hand. */ meter: HTMLElement | null = null; /** The outline with the handles. */ frame: HTMLElement | null = null; /** Shows the path while it is paused. */ way: SVGPolylineElement | null = null; last = '';
  protected el: HTMLElement | null = null; protected past: { s: State; el: HTMLElement | null; main: HTMLElement | null }[] = []; protected future: typeof this.past = [];
  protected subs = new Set<() => void>(); protected raf = 0; /** Seconds into the animation. Below zero and past the end it rests. */ protected time = 0; protected drag: Drag | null = null;
  protected offs: (() => void)[] = []; protected saver = 0;

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } };
  get = () => this.trial ?? this.state;
  /** What there really is, while something is only being tried. */
  protected trial: State | null = null;
  /** Shows an effect on the element without adding it. Null goes back to how it was. */
  taste = (id: FxId | Use | null) => {
    if (this.trial) { this.state = this.trial; this.trial = null; if (!id) { this.set({}); this.show() } } const s = this.state; if (id?.startsWith('use:')) { this.trial = s; this.use(id.slice(4)); return } if (!id || s.mode !== 'playing') return; if (this.has(id as FxId) || ['group', 'solo', 'code', 'saved', 'wrong', 'over', 'pivot', 'when', 'keep'].includes(id)) { this.show(); return }
    this.trial = s; this.add(id as FxId); if (this.state.at !== null) this.state = { ...this.state, at: null }; this.play(0);
  };
  protected set(p: Partial<State>) { this.state = { ...this.state, ...p }; this.subs.forEach(f => f()) }
  // Animations with a name, to use on other elements. They stay in this browser.
  named: ({ name: string } & Bundle)[] = (() => { if (shelf.OWN) return []; try { const all = JSON.parse(localStorage.getItem(SHELF) ?? '[]'); return Array.isArray(all) ? all.filter(q => q?.name && q.take) : [] } catch { return [] } })();
  private stock(all: typeof this.named) { try { localStorage.setItem(SHELF, JSON.stringify(all)); this.named = all; return true } catch { return false } }
  /** Saves this one under a name. One with that name is replaced. */
  keepAs = (name: string) => {
    const s = this.state, n = name.trim().slice(0, 40); if (s.mode !== 'playing' || !n) return; const ok = this.stock([{ name: n, ...this.bundle() }, ...this.named.filter(q => q.name !== n)]);
    this.open(null); this.set({ note: ok ? `Saved as “${n}”. Click another element to use it there.` : 'There is no room left in this browser. Delete one you saved before.' });
  };
  /** Not part of undo, so it asks first. */
  discard = (name: string) => { this.stock(this.named.filter(q => q.name !== name)); this.set({}) };
  /** Puts a saved animation on what is selected, in place of what it had. */
  use = (name: string) => {
    this.met(); const q = this.named.find(q => q.name === name), s = this.state, plan = q && this.opened(q); if (!plan || !this.main || !['playing', 'setting', 'ready'].includes(s.mode)) return; if (this.el !== this.main) this.stand(this.main); this.remember(s.back ?? s);
    const alone = s.back ?? s, others = alone.others; this.state = { ...EMPTY, mode: 'playing', name: s.name, home: this.state.home, own: this.ownOf(this.main), format: s.format, others, gap: alone.gap, order: alone.order, ...plan, id: this.stamp }; const no = plan.text && this.whole; if (no) this.state = { ...this.state, text: null, chips: this.state.chips.filter(q => q !== 'text') }; this.set({ note: no ? 'Here it moves as one. Only text by itself can go word by word.' : '' }); this.show(); this.save(0);
  };
  private get stamp() { return `${new Date().toISOString().replace(/[^\dT]/g, '').slice(0, 15)}-${Math.random().toString(36).slice(2, 6)}` }
  private made: { key: unknown[]; spec: Spec | null; bare: Spec | null } | null = null;
  private specs: { key: unknown[]; spec: Spec | null }[] = [];
  /** Built once for as long as nothing in it changes. */
  private cached(s: State): Spec | null { const key = [...PLAN.map(k => s[k]), s.own, s.origin, s.part], had = this.specs.find(q => q.key.every((v, i) => v === key[i])); if (had) return had.spec; const spec = this.build(s); this.specs = [{ key, spec }, ...this.specs].slice(0, 24); return spec }
  private get now() { const s = this.state, key = [...PLAN.map(k => s[k]), s.own, s.origin, s.part, s.who, s.plans, returns(s.trigger), s.also]; if (!this.made?.key.every((q, i) => q === key[i])) { const bare = this.build(s); this.made = { key, bare, spec: bare && this.fits(s.who, s.part, bare) } } return this.made! }
  /** The animation that is being changed. */
  get spec(): Spec | null { return this.now.spec }

  // The way in and the way out, for all of them and for single ones. Whatever isn't changed by itself follows: one follows the group, and an exit its entrance.
  private stored(who: HTMLElement | null, part: Part): Kept | undefined { const s = this.state; return s.part === part && s.who === who ? { who, part, plan: planOf(s), twin: s.twin } : s.plans.find(q => q.part === part && q.who === who) }
  private own(who: HTMLElement | null, part: Part) { const k = this.stored(who, part); return !!k && (!k.twin || differs(k.plan, k.twin)) }
  private planFor(who: HTMLElement | null, part: Part): Plan {
    if (this.own(who, part)) return this.stored(who, part)!.plan; if (who && (part === FROM[part] || !this.own(who, FROM[part]))) return this.planFor(null, part);
    const plan = this.planFor(who, FROM[part]), had = this.flips.find(q => !differs(q.was, plan)); if (had) return had.plan; const s = { ...this.state, ...plan }, out = planOf(flip(LAYERS.some(q => s.hands[q]) ? { ...plan, poses: this.posed(s), ...this.plain } : plan)); this.flips = [{ was: plan, plan: out }, ...this.flips].slice(0, 12); return out;
  }
  private flips: { was: Plan; plan: Plan }[] = [];
  private specOf(who: HTMLElement | null, part: Part): Spec | null { const s = this.state; if (s.who === who && s.part === part) return this.spec; const spec = this.cached({ ...s, ...this.planFor(who, part), part, own: this.ownOf(who ?? this.main!) }); return spec && this.fits(who, part, spec) }
  /** Each part begins where the one before it ends. */
  private fits(who: HTMLElement | null, part: Part, spec: Spec): Spec { if (part === 'in') return spec; if (part === 'out') return this.follows(this.specOf(who, 'in')!, spec); if (part === FROM[part]) return stays(this.specOf(who, 'in')!, spec); const on = this.specOf(who, FROM[part])!; return this.own(who, part) || goes(on) ? back(on, carry(on, spec)) : calm(on) }
  /** The way out goes on from the way in. When it waits for the mouse it also ends where that began. */
  private follows(enter: Spec, exit: Spec) { const out = carry(enter, exit); return returns(this.state.trigger) ? back(enter, out) : out }
  /** Its way in and its way out: of one of them, or of all. */
  pair(who: HTMLElement | null = null): { enter: Spec; exit: Spec | null } { return { enter: this.specOf(who, 'in')!, exit: this.state.leaves ? this.specOf(who, 'out') : null } }
  /** What it also does once it is there. */
  also(who: HTMLElement | null = null): Also | null { const one = (by: By2) => this.does(by) && !this.state.quiet[by] ? { on: this.specOf(who, OF[by][0])!, off: this.specOf(who, OF[by][1])! } : null, hover = one('hover'), press = one('press'); return hover ? { by: 'hover', ...hover, ...(press && { press }) } : press && { by: 'press', ...press } }
  /** Has it a hover, or a press, of its own? */
  does(by: By2) { const { also } = this.state; return also === by || also === 'both' }
  /** Does the way out still follow the way in? */
  get matches() { return !this.own(this.state.who, FROM[this.state.part] === 'in' ? 'out' : this.state.part) }
  /** Shows another one, to change it. */
  private go(who: HTMLElement | null, part: Part) {
    const s = this.state; if (s.mode !== 'playing' || (who === s.who && part === s.part)) return; const plan = this.planFor(who, part), had = this.stored(who, part), base = who === null && part === FROM[part], own = this.own(who, part), keep = (s.who === null && s.part === FROM[s.part]) || this.own(s.who, s.part);
    const el = who ?? this.members.find(e => !this.single(e)) ?? this.main!, plans = [...s.plans.filter(q => !(q.who === who && q.part === part) && !(q.who === s.who && q.part === s.part)), ...(keep ? [this.stored(s.who, s.part)!] : [])]; if (el !== this.el) this.stand(el);
    this.set({ ...plan, who, part, plans, twin: base ? null : own ? had!.twin : plan, own: this.ownOf(who ?? this.main!), at: null, open: null, chips: [], note: '' }); this.show();
  }
  side = (part: Part) => this.go(this.state.who, part);
  solo = (who: HTMLElement | null) => this.go(who, this.state.part);
  /** Has it anything of its own? */
  private single(e: HTMLElement) { return PARTS.some(p => this.own(e, p)) }
  /** The handles go to another one of the group. */
  protected stand(el: HTMLElement) { if (this.el) this.mark5(this.el, false); this.el = el; this.mark5(el, true); this.set({ home: this.spotOf(el) }) }
  /** Where it is on the page when nothing moves it. */
  protected spotOf(el: HTMLElement): Rect { return this.bare(el, () => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }) }
  /** Looks at an element without what the animation does to it. */
  protected bare<T>(el: HTMLElement, f: () => T): T { const was = el.getAttribute('style'), worn = this.worn.has(el); if (worn) this.dress(el, null); const r = f(); if (worn) { el.setAttribute('style', was ?? ''); this.worn.add(el) } return r }
  protected get empty(): State { return { ...EMPTY, version: this.state.version, format: this.state.format } }
  protected owns = new WeakMap<HTMLElement, Own>();
  private ownOf(el: HTMLElement): Own { let o = this.owns.get(el); if (!o) this.owns.set(el, (o = this.bare(el, () => this.looks(el)))); return o }
  /** The first one chosen, and the others. */
  protected main: HTMLElement | null = null;
  get chosen() { return this.main }
  /** Something on the page is being dragged. */
  get dragging() { return !!this.drag && (this.drag.moved || !!this.state.grip) }
  /** What moves on the page, also when it is only being tried. */
  get moves() { return this.pieces.length ? this.pieces : this.members }
  /** Where the play bar is, in seconds. */
  get now5() { return this.time }
  /** An effect is only being tried. */
  get tasting() { return !!this.trial }
  get members(): HTMLElement[] { return this.main ? [this.main, ...this.state.others] : [] }
  /** What it is called. Several with the same name are numbered as they are on the page. */
  label = (e: HTMLElement) => { const n = this.nameOf(e), same = this.kin(n); return this.members.filter(q => this.nameOf(q) === n).length > 1 ? `${n} ${same.indexOf(e) + 1}` : n };
  /** Those with something of their own, and the one that is getting it. */
  get singles() { return this.members.filter(e => e === this.state.who || this.single(e)) }
  /** What the handles are on. */
  get called() { return this.el ? this.nameOf(this.el) : this.state.name }
  /** How many go before it. */
  private rank(e: HTMLElement) { const all = this.members, n = all.length, o = this.state.order; if (o === 'clicked') return Math.max(0, all.indexOf(e)); const i = [...all].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).indexOf(e); return o === 'first' ? i : o === 'last' ? n - 1 - i : Math.abs(i - (n - 1) / 2) - (n % 2 ? 0 : 0.5) }
  private slot(e: HTMLElement, part = this.state.part) { return this.state.others.length && !returns(this.state.trigger) && FROM[part] === 'in' ? this.rank(e) * this.state.gap : 0 }
  // Text by word or letter. While it plays, the page's own text is swapped for one box per word, and put back exactly as it was afterwards.
  private pieces: HTMLElement[] = []; private words: { el: HTMLElement; by: By; was: { node: Text; text: string }[]; made: Node[] } | null = null;
  /** Splits the text, or puts it back, whichever the state asks for. */
  private sync() {
    const s = this.state, el = this.main, want = el && s.text && (s.mode === 'playing' || s.mode === 'live') ? s.text : null, w = this.words; if (w ? w.el === el && w.by === want && this.pieces.every(q => q.isConnected) && w.was.every(q => !q.node.data) : !want) return; this.join2(); if (!want || !el) return;
    this.dress(el, null); const box = (text = '') => { const q = document.createElement('span'); q.style.display = 'inline-block'; q.textContent = text; return q }, was: { node: Text; text: string }[] = [], made: Node[] = [];
    for (const node of [...el.childNodes]) { if (!(node instanceof Text)) continue; const text = node.data, parts = text.split(/(\s+)/).filter(Boolean).map(t => { if (!t.trim()) return new Text(t); if (want === 'word') { const q = box(t); this.pieces.push(q); return q } const q = box(); q.style.whiteSpace = 'nowrap'; const all = [...t].map(c => box(c)); this.pieces.push(...all); q.append(...all); return q }); was.push({ node, text }); made.push(...parts); node.data = ''; node.after(...parts) }
    this.words = { el, by: want, was, made };
  }
  private join2() { const w = this.words; if (!w) return; for (const q of w.made) (q as ChildNode).remove(); for (const q of w.was) if (!q.node.data) q.node.data = q.text; for (const q of this.pieces) this.worn.delete(q); this.pieces = []; this.words = null }
  /** Why its text can't be split, or null when it can. */
  get whole(): string | null { const el = this.main; if (!el) return ''; if (this.state.also) return 'Text can’t go word by word yet when it also does something on hover or press.'; if (this.state.others.length) return 'Text can go word by word only when it is animated by itself, without More elements.'; const own = [...el.childNodes].filter(n => !this.words?.made.includes(n)); return this.ownOf(el).paint === 'color' && own.length && own.every(n => n instanceof Text) && !!el.textContent?.trim() && !/flex|grid/.test(getComputedStyle(el).display) ? null : 'Word by word works on text by itself, such as a headline.' }
  /** Words or letters. A spacing that was set stays. */
  split = (text: By) => { const s = this.state; if (s.mode !== 'playing' || s.text === text) return; this.remember(); this.set({ text, ...((!s.text || s.beat === BEAT[s.text]) && { beat: BEAT[text] }) }); this.replay(); this.save() };
  pacing = (beat: number) => { this.set({ beat }); if (this.state.at !== null) this.toggle(); this.save() };
  private casting: { state: State; all: { el: HTMLElement; spec: Spec; wait: number; wipe: Wipe; own: Own | undefined }[] } | null = null;
  /** Everyone on stage, with what they do and when. */
  private get cast() { this.sync(); const s = this.state; if (this.pieces.length) { if (this.casting?.state !== s || this.casting.all[0].el !== this.pieces[0]) this.casting = { state: s, all: this.pieces.map((el, i) => ({ el, wait: i * s.beat, spec: this.spec!, wipe: s.wipe, own: s.own })) }; return this.casting.all } if (this.casting?.state !== s) this.casting = { state: s, all: this.members.map(el => { const who = el === s.who || (this.single(el) && el !== this.el) ? el : null; return { el, wait: this.slot(el), ...(el === this.el ? { spec: this.spec!, wipe: s.wipe, own: s.own } : { spec: this.specOf(who, s.part)!, wipe: this.planFor(who, s.part).wipe, own: this.ownOf(who ?? this.main!) }) } }) }; return this.casting.all }
  /** The code for all of it, in one of the formats. */
  code = (write: Parameters<typeof toAll>[0]) => {
    const s = this.state, all = this.members, same = all.filter(e => !this.single(e)), name = same.length && same.length < all.length ? this.label(same[0]) : s.name, wait = same.length === 1 ? this.slot(same[0], 'in') : 0, late = (q: Spec | null) => q && (wait ? { ...q, delay: Math.round(((q.delay ?? 0) + wait) * 1000) / 1000 } : q);
    return toAll(write, same.length ? { name: same.length > 1 ? s.name : name, spec: late(this.pair().enter)!, exit: late(this.pair().exit), also: this.also(), ...(same.length > 1 && !returns(s.trigger) && { group: { gap: s.gap, names: same.map(this.label), places: same.map(e => this.rank(e)) } }), ...(s.text && { group: { gap: s.beat, names: [], text: { by: s.text, tag: all[0].tagName.toLowerCase() } } }) } : null, all.filter(e => this.single(e)).map(e => ({ name: this.label(e), spec: this.pair(e).enter, exit: this.pair(e).exit, wait: this.slot(e, 'in'), also: this.also(e) })), s.trigger);
  };
  private keeps(s: State) { return s.pauses && !!s.reading?.kept }
  /** The performance alone, after the sliders. When size or rotation leads, it is in `x`. */
  private lead(s: State): Spec { const g = s.reading!, raw = (this.keeps(s) ? g.kept! : g.joined)[s.version]; return adjust(raw, this.speed(s, raw), s.bounce) }
  /** An exact length wins over a speed, in every version. */
  private speed(s: State, raw: Spec) { if (s.length === null) return s.speed; const k = this.sped; if (k?.raw !== raw || k.steps !== s.steps || k.bounce !== s.bounce) this.sped = { raw, steps: s.steps, bounce: s.bounce, long: speedFor(raw, s.reading!.clock, this.keeps(s), s.steps, s.bounce, 1) }; return this.sped!.long / s.length }
  private sped: { raw: Spec; steps: Step[]; bounce: number | null; long: number } | null = null;
  /** How long the movement seems to take, in seconds. */
  get lasts() { return seems(this.shaped().spec) }
  lasting = (sec: number) => { this.set({ length: Math.min(20, Math.max(0.05, Math.round(sec * 1000) / 1000)) }); if (this.state.at !== null) this.look(); this.save() };
  get base() { return this.lead(this.state) }
  /** The performance with its steps changed, and how to get from its time to the time on screen. */
  private shaped(s = this.state): Shaped { return shape(this.lead(s), s.reading!.clock, this.keeps(s), s.steps) }
  private wait(spec = this.spec) { return spec?.wait ?? 0 }
  /** Where the movement is over, in seconds from its start. */
  private land(s = this.state) { return total(this.shaped(s).spec) }
  /** The part of time that the play bar shows, in seconds. There is always some room before the movement and after it. */
  get bar(): { from: number; to: number; start: number; land: number } { const w = this.wait(), land = this.land(), room = Math.min(0.6, Math.max(0.3, land * 0.35)); return { from: w - Math.max(room, w + room * 0.6), to: Math.max(w + land + room, total(this.spec!) + room * 0.6), start: w, land: w + land } }
  /** From a share of the animation to a share of the bar, and back. */
  toBar = (u: number) => { const b = this.bar; return (u * total(this.spec!) - b.from) / (b.to - b.from) };
  fromBar = (v: number) => { const b = this.bar; return (b.from + v * (b.to - b.from)) / total(this.spec!) };
  private build(s: State): Spec | null { return s.reading && perform(this.lead(s), s.reading.clock, this.keeps(s), s.version !== 'close', { start: s.start, end: s.end, poses: s.poses, baked: s.baked, lead: s.lead, fade: s.fade, fadeIn: s.fadeIn, fadeOut: s.fadeOut, hands: s.hands, hidden: s.muted, steps: s.steps, leaves: s.part !== FROM[s.part], origin: s.origin, wipe: s.wipe, delay: s.delay, loop: s.loop, ...(s.own && { own: s.own }) }) }

  /** The poses there are. A size or angle that led the performance shows its own turning points, which become poses once one is changed. */
  private posed(s: State): Dot[] {
    const own = LAYERS.filter(id => (id === s.lead ? !s.baked : s.hands[id])); if (!own.length || !s.reading) return s.poses; const spec = this.build({ ...s, muted: EMPTY.muted })!, T = total(spec), n = 300;
    return own.reduce((dots, id) => {
      const part = spec[id]; if (!part) return dots; const v = Array.from({ length: n + 1 }, (_, i) => pose(spec, (i / n) * T)[id]), pick = part.track.kind === 'keys' ? part.track.times.slice(1, -1).map(u => ((part.delay + u * part.duration) * n) / T) : simplify(v, Math.max(id === 'rotate' ? 1.5 : 0.02, (Math.max(...v) - Math.min(...v)) * 0.04)).slice(1, -1);
      return pick.reduce((all, i) => this.join(all, { t: moment(s.reading!.clock, this.keeps(s), this.shaped(s).back((i / n) * T - this.wait(spec)) / this.lead(s).duration), [id]: this.neat(id, v[Math.round(i)]) }), dots);
    }, s.poses);
  }
  /** From here on it is made of poses only. */
  private get plain() { return { baked: true, hands: EMPTY.hands } }
  private neat(id: LayerId, v: number) { return id === 'rotate' ? Math.round(v) + 0 : Math.round(v * 100) / 100 }
  /** Adds a pose, or completes the one at that same moment. */
  private join(all: Dot[], d: Dot): Dot[] { const i = all.findIndex(q => Math.abs(q.t - d.t) < 0.004); return i < 0 ? [...all, d].sort((a, b) => a.t - b.t) : all.map((q, k) => (k === i ? { ...q, ...d, t: q.t, rest: d.rest } : q)) }
  private dotted: { spec: Spec | null; poses: Dot[]; dots: { u: number; at: At; rest?: boolean }[] } | null = null;
  /** Every pose with its place on the play bar. */
  get dots(): { u: number; at: At; rest?: boolean }[] {
    const s = this.state, spec = this.spec; if (!spec) return []; if (this.dotted?.spec === spec) return this.dotted.dots; const poses = this.posed(s), T = total(spec), d = this.base.duration, on = this.shaped(s).on, dots = [{ u: 0, at: 0 as At }, ...moments(s.reading!.clock, this.kept, poses).map((u, i) => ({ u: (on(u * d) + this.wait(spec)) / T, at: poses[i].t as At, rest: poses[i].rest })), { u: 1, at: 'end' as At }];
    this.dotted = { spec, poses, dots }; return dots;
  }
  /** Seconds, for a moment. */
  private when(at: At) { const T = total(this.spec!), dot = this.dots.find(q => q.at === at); return dot ? dot.u * T : this.shaped().on(moments(this.state.reading!.clock, this.kept, [{ t: at as number }])[0] * this.base.duration) + this.wait() }
  get kept() { return this.keeps(this.state) }

  attach() {
    const on = <K extends keyof WindowEventMap>(k: K, f: (e: WindowEventMap[K]) => void, o: AddEventListenerOptions = { capture: true }) => { window.addEventListener(k, f, o); this.offs.push(() => window.removeEventListener(k, f, o)) };
    on('pointerdown', this.down); on('pointerup', this.up); on('pointercancel', () => { this.held = false; this.cancelDrag() });
    // Raw updates arrive as often as the mouse reports, not once per frame.
    if ('onpointerrawupdate' in window) on('pointerrawupdate' as 'pointermove', this.sample, { capture: true, passive: true });
    on('pointermove', e => { if (!('onpointerrawupdate' in window)) this.sample(e); this.move(e) });
    on('click', e => { if (this.swallow) { e.preventDefault(); e.stopPropagation(); this.swallow = false } }); on('dragstart', e => e.preventDefault());
    on('dblclick', this.deeper); on('keydown', this.key); on('keyup', e => { this.keyed = false; if (e.key === 'Alt') { this.root.classList.remove('picking'); if (this.state.hover) this.set({ hover: null }) } });
    on('blur', e => { if (e.target !== window) return; this.held = this.keyed = false; this.root.classList.remove('picking'); this.cancelDrag(); if (this.state.hover) this.set({ hover: null }) }); on('resize', () => this.measure());
    void this.tell(shelf.look()); const id = new URLSearchParams(location.search).get('take'); if (id) void this.load(id);
    return () => { this.offs.forEach(f => f()); this.offs = []; cancelAnimationFrame(this.raf); this.put(null); this.join2() };
  }
  protected swallow = false; private calm = 0;
  /** The click that follows a drag isn't meant for the page. */
  private ignoreClick(ms: number) { this.swallow = true; clearTimeout(this.calm); this.calm = window.setTimeout(() => { this.swallow = false }, ms) }
  protected worn = new Set<HTMLElement>();
  protected dress(e: HTMLElement, p: Partial<Pose> | null, color: string | null = null, wipe = this.state.wipe, own = this.state.own) {
    if (!p) { this.wear(e, null); this.worn.delete(e); return }
    const s: Look = { ...BARE }, q = { ...NORMAL, ...p }, paint = own?.paint ?? 'backgroundColor', deep = q.rotateX || q.rotateY || q.skewX || q.skewY, wide = q.scale * (deep ? 1 : q.scaleX), tall = q.scale * (deep ? 1 : q.scaleY), [ox, oy] = this.state.origin; if (deep) s.transform = inner(q); const text = own?.paint === 'color'; if (q.reveal > NORMAL.reveal) s.clipPath = clip(q.reveal, wipe); if (q.shadow && !text) s.boxShadow = shadow(q.shadow, { on: 'boxShadow', own: own?.shadow ?? '' }); if (q.shadow && text) s.textShadow = shadow(q.shadow); if (ox !== 50 || oy !== 50) s.transformOrigin = `${ox}% ${oy}%`; if (q.x || q.y) s.translate = `${q.x}px ${q.y}px`; if (wide !== 1 || tall !== 1) s.scale = wide === tall ? String(wide) : `${wide} ${tall}`; if (q.rotate) s.rotate = `${q.rotate}deg`; if (q.opacity !== 1) s.opacity = String(q.opacity);
    if (q.blur) s.filter = `blur(${q.blur}px)`; if (q.radius >= 0) s.borderRadius = `${q.radius}px`; if (isFill(color)) { s.backgroundImage = css(color); if (text) { s.backgroundClip = 'text'; s.webkitTextFillColor = 'transparent' } } else if (color) s[paint] = color; this.wear(e, s); this.worn.add(e);
  }
  private put(p: (Point & Partial<Pose>) | null, color: string | null = null) { if (!this.el) return; this.sync(); for (const e of this.pieces.length ? this.pieces : [this.el]) this.dress(e, p, color); this.place({ ...NORMAL, ...p }) }
  /** The whole group at one moment of the one with the handles. When it plays, that is the time since its own turn, with its delay and repeats. */
  private pose(sec: number, solid = 0, ran = false) {
    const all = this.cast, me = all.find(c => c.el === this.el) ?? all[0], late = (c: { wait: number }) => (ran || !this.pieces.length ? c.wait : 0) /* paused, all of its text shows the same moment */, wait = (s: Spec) => (ran ? 0 : s.delay ?? 0); for (const c of all) {
      const t = sec + late(me) - late(c) + wait(me.spec) - wait(c.spec), q = ran ? round(c.spec, t) : Math.min(total(c.spec), Math.max(0, t)), p = pose(c.spec, q), look = { ...p, opacity: Math.max(solid, p.opacity), ...(solid && { reveal: Math.min(75, p.reveal) }) }, color = colorAt(c.spec, q); this.dress(c.el, look, color, c.wipe, c.own); if (c === me) this.place(look);
    } }
  /** The others go back to how the page made them. */
  private strip(all = false) { for (const e of [...this.worn]) if (e !== this.el && (all || !(this.members.includes(e) || this.pieces.includes(e)))) this.dress(e, null) }
  /** The pivot on the page. Whatever the element does around it, it stays there. */
  private pin(p: Point): Point { const h = this.state.home!, [ox, oy] = this.state.origin; return { x: h.x + (h.w * ox) / 100 + p.x, y: h.y + (h.h * oy) / 100 + p.y } }
  /** Where the middle of the element is. */
  private middle(p: Omit<Start, 'color'>): Point {
    const h = this.state.home!, [ox, oy] = this.state.origin, c = this.pin(p), a = (p.rotate * Math.PI) / 180, tan = (d = 0) => Math.tan((d * Math.PI) / 180); let x = h.w * (0.5 - ox / 100) * p.scaleX, y = h.h * (0.5 - oy / 100) * p.scaleY;
    y += tan(p.skewY) * x; x += tan(p.skewX) * y; x *= p.scale; y *= p.scale; return { x: c.x + x * Math.cos(a) - y * Math.sin(a), y: c.y + x * Math.sin(a) + y * Math.cos(a) };
  }
  /** Keeps the handles on the element. */
  private place(p: Pose) {
    const h = this.state.home, f = this.frame; if (!h || !f) return; const w = Math.max(SMALL, h.w * p.scale * p.scaleX), v = Math.max(SMALL, h.h * p.scale * p.scaleY), { x: cx, y: cy } = this.middle(p), a = (p.rotate * Math.PI) / 180;
    f.style.width = `${w}px`; f.style.height = `${v}px`; f.style.transform = `translate(${cx - w / 2}px, ${cy - v / 2}px) rotate(${p.rotate}deg)`; if (!this.drag) f.classList.toggle('flip', cy - Math.cos(a) * (v / 2 + 60) < 8);
  }
  /** After React has drawn a new step, everything goes back to where it belongs. */
  settle = () => { const s = this.state; if (this.drag) return; if (s.mode === 'playing' && s.at !== null) this.look(); else if (s.mode === 'setting' || s.mode === 'ready') this.place(this.waiting()) };
  /** Paused: shows that moment. Something faded out or covered stays a little visible, so it can be grabbed. */
  private look() { const t = this.when(this.state.at!); this.time = t; this.pose(t, this.state.open === 'opacity' || this.state.open === 'reveal' ? 0 : 0.35); this.mark(t); this.trace() }
  /** Draws the path, so it is clear what dragging changes. */
  private trace() { const h = this.state.home, s = this.spec; if (!this.way || !h || !s) return; const T = total(s), n = 80, pts = Array.from({ length: n + 1 }, (_, i) => pose(s, (i / n) * T)); this.way.setAttribute('points', pts.map(q => `${(h.x + h.w / 2 + q.x).toFixed(1)},${(h.y + h.h / 2 + q.y).toFixed(1)}`).join(' ')) }
  private mark(t: number) { if (this.head) this.head.style.left = `${Math.min(1, Math.max(0, this.toBar(t / total(this.spec!)))) * 100}%` }
  protected measure() { if (!this.el || this.drag) return; const s = this.el.style, was = [s.translate, s.scale, s.rotate]; s.translate = s.scale = s.rotate = ''; const r = this.el.getBoundingClientRect(); [s.translate, s.scale, s.rotate] = was; this.set({ home: { x: r.x, y: r.y, w: r.width, h: r.height } }) }
  /** The whole thing first. Inside what is selected already, one level deeper each time. */
  protected piece(t: EventTarget | null) {
    if (!(t instanceof Element) || t.closest('[data-tool]')) return null; const all = this.path(t);
    const i = this.el && this.state.mode !== 'idle' ? all.findLastIndex(e => e.contains(this.el)) : -1; return all[Math.min(all.length - 1, i + 1)] ?? null;
  }
  private inside(e: Point, p: Start) { const h = this.state.home; if (!h) return false; const a = (-p.rotate * Math.PI) / 180, m = this.middle(p), x = e.x - m.x, y = e.y - m.y; return Math.abs(x * Math.cos(a) - y * Math.sin(a)) <= Math.max(SMALL, h.w * p.scale * p.scaleX) / 2 && Math.abs(x * Math.sin(a) + y * Math.cos(a)) <= Math.max(SMALL, h.h * p.scale * p.scaleY) / 2 }

  /** The start is off the page, so there is nothing to grab there. */
  get away() { const h = this.state.home, o = this.state.start; if (!h) return false; const w = Math.min(innerWidth, h.x + o.x + h.w) - Math.max(0, h.x + o.x), v = Math.min(innerHeight, h.y + o.y + h.h) - Math.max(0, h.y + o.y); return w < 24 || v < 24 }

  protected remember(s = this.state) { if (this.trial) return; this.past.push({ s: { ...s, hover: null, landing: false, grip: null, open: null, mode: s.mode === 'choosing' ? 'idle' : s.mode }, el: this.el, main: this.main }); if (this.past.length > 100) this.past.shift(); this.future = [] }
  get canUndo() { return this.past.length > 0 }
  get canRedo() { return this.future.length > 0 }
  private restore(from: typeof this.past, to: typeof this.past) {
    if (this.cancelDrag()) return; const b = from.pop(); if (!b) return; to.push({ s: this.state, el: this.el, main: this.main }); if (b.el !== this.el) this.select(b.el); this.main = b.main; 
    const on = this.state.mode === 'playing' && b.s.mode === 'playing' ? this.state.open : null; // what is open stays open
    this.state = b.s; this.set({ open: on && (this.has(on) || b.s.chips.includes(on)) ? on : null });
    this.show(); if (b.s.mode === 'playing') this.save();
  }
  undo = () => this.restore(this.past, this.future);
  redo = () => this.restore(this.future, this.past);
  protected select(el: HTMLElement | null) { cancelAnimationFrame(this.raf); this.strip(true); this.put(null); this.join2(); if (this.el) this.mark5(this.el, false); this.el = el; if (el) this.mark5(el, true) }
  /** Puts the element where the current step wants it. A start that fades in stays faintly visible while it waits. */
  protected show() { cancelAnimationFrame(this.raf); const s = this.state, m = s.mode; this.sync(); this.strip(m !== 'playing'); if (m === 'playing') { if (s.at === null) this.play(); else this.look() } else if (m === 'ready' || m === 'setting') this.put(this.waiting(), s.start.color ?? null); else this.put(null) }
  private waiting(): Pose { const { color, ...o } = this.state.start; return { ...NORMAL, ...Object.fromEntries(Object.entries(o).filter(q => q[1] !== undefined)), opacity: this.state.fade ? 0.4 : Math.max(0.4, o.opacity ?? 1), reveal: Math.min(75, o.reveal ?? NORMAL.reveal) } }
  /** Its colors, corners and shadow. The mouse is on it when it is chosen, so what it does under the mouse is left out: a copy beside it isn't hovered. */
  protected looks(el: HTMLElement): Own { if (!el.matches(':hover')) return this.styled(el, el); const copy = el.cloneNode(true) as HTMLElement; copy.style.position = 'absolute'; copy.style.visibility = 'hidden'; el.after(copy); try { return this.styled(copy, el) } finally { copy.remove() } }
  protected styled(of: HTMLElement, el: HTMLElement): Own { const c = getComputedStyle(of), r = el.getBoundingClientRect(), hex = (v: string) => `#${(v.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(q => Math.round(+q).toString(16).padStart(2, '0')).join('')}`, clear = /transparent|, 0\)$/.test(c.backgroundColor) && c.backgroundImage === 'none'; return { radius: Math.round(Math.min(parseFloat(c.borderTopLeftRadius) || 0, r.height / 2)), color: hex(clear ? c.color : c.backgroundColor), paint: clear ? 'color' : 'backgroundColor', ...(c.boxShadow !== 'none' && { shadow: c.boxShadow }) } }

  /** The animations of the other elements. Nothing is lost by going to another one, or by closing. */
  protected shelf = new Map<HTMLElement, { s: State; el: HTMLElement }>();
  private shelve() { if (!this.main || !this.el) return; const s = this.state, keep = s.back ?? s; if (keep.take) this.shelf.set(this.main, { s: { ...keep, mode: 'playing', at: null, open: null, hover: null, grip: null, note: '', landing: false }, el: keep.who ?? this.main }); else this.shelf.delete(this.main) }
  /** The one on the shelf that this belongs to. */
  protected kept4(t: Element | null): { main: HTMLElement; s: State; el: HTMLElement } | null { for (const [main, q] of this.shelf) if (main !== this.main && t && [main, ...q.s.others].some(e => e.contains(t))) return { main, ...q }; return null }
  /** What has an animation already, by name. */
  get shelved() { return [...this.shelf].map(([e, q]) => (q.s.others.length ? `${q.s.others.length + 1} × ${this.nameOf(e)}` : this.nameOf(e))) }
  /** Goes back to an element that has an animation. */
  protected resume(q: { main: HTMLElement; s: State; el: HTMLElement }) { this.remember(); this.shelve(); this.select(q.el); this.main = q.main; this.root.classList.remove('picking'); this.state = { ...q.s, format: this.state.format }; this.set({ home: this.spotOf(q.el) }); this.show() }
  /** What a click would go to: something that isn't part of this animation. */
  protected elsewhere(t: Element | null): HTMLElement | null { const s = this.state; if (!this.el || !(s.mode === 'playing' || s.mode === 'setting' || (s.mode === 'ready' && !this.away))) return null; const hit = this.piece(t); return hit && !this.members.some(e => e === hit || e.contains(t)) ? hit : null }

  protected pick(el: HTMLElement) {
    this.remember(); this.shelve(); const version = this.state.version; this.select(el); this.main = el; this.owns.set(el, this.looks(el)); this.root.classList.remove('picking'); const r = el.getBoundingClientRect();
    this.state = { ...EMPTY, version, format: this.state.format, mode: 'setting', own: this.ownOf(el), name: this.nameOf(el), home: { x: r.x, y: r.y, w: r.width, h: r.height } }; this.set({}); this.show();
  }

  /** A double click selects what is inside. */
  protected deeper = (e: MouseEvent) => { if (this.state.mode !== 'setting' || !this.el?.contains(this.on5(e))) return; e.preventDefault(); const el = this.piece(this.on5(e)); if (el && el !== this.el) this.pick(el) };

  /** Turns pointer positions into what the grip changes: an offset, a size (both as units from normal) or an angle. The pointer stays on the handle. */
  private reader(grip: LeadId, handle: string, from: Point, p: Start): Drag['at'] {
    if (grip === 'move') return (x, y) => ({ x: p.x + x - from.x, y: p.y + y - from.y });
    const h = this.state.home!, c = this.pin(p), [ox, oy] = this.state.origin.map(q => q / 100), arm = (v: number, all: number) => (Math.abs(v) < all * 0.2 ? all / 2 : v); // a handle right at the pivot would have no arm to pull with
    if (grip === 'scaleX' || grip === 'scaleY') { const x = grip === 'scaleX', a = (p.rotate * Math.PI) / 180 + (x ? 0 : Math.PI / 2), u = { x: Math.cos(a), y: Math.sin(a) }, half = (x ? arm(h.w * (1 - ox), h.w) : arm(h.h * (1 - oy), h.h)) * Math.max(0.1, p.scale); return (q, w) => ({ x: toPull(grip, Math.max(0, p[grip] + ((q - from.x) * u.x + (w - from.y) * u.y) / half)), y: 0 }) }
    if (grip === 'scale') { const vx = handle[1] === 'w' ? -ox * h.w : (1 - ox) * h.w, vy = handle[0] === 'n' ? -oy * h.h : (1 - oy) * h.h, near = Math.hypot(vx, vy) < Math.hypot(h.w, h.h) * 0.2, half = near ? Math.hypot(h.w, h.h) / 2 : Math.hypot(vx, vy), a = (near ? Math.atan2(handle[0] === 'n' ? -h.h : h.h, handle[1] === 'w' ? -h.w : h.w) : Math.atan2(vy, vx)) + (p.rotate * Math.PI) / 180, u = { x: Math.cos(a), y: Math.sin(a) };
      // The handles of something tiny sit a little outside it. Pulling still reaches the real corner at full size.
      const out = (from.x - c.x) * u.x + (from.y - c.y) * u.y, tiny = p.scale < 0.9 && Math.min(h.w, h.h) * p.scale < SMALL && out > p.scale * half && half - out > 20, rim = 4.5 * (Math.abs(u.x) + Math.abs(u.y)), per = tiny ? (1 - p.scale) / (half + rim - out) : 1 / half; // full size is between its real corner and where the handle was: people aim at either
      return (x, y) => ({ x: toPull('scale', Math.max(0, p.scale + ((x - from.x) * u.x + (y - from.y) * u.y) * per)), y: 0 }) }
    const angle = (x: number, y: number) => (Math.atan2(y - c.y, x - c.x) * 180) / Math.PI; let was = angle(from.x, from.y), sum = p.rotate; return (x, y) => { const a = angle(x, y); let d = a - was; d -= Math.round(d / 360) * 360; was = a; sum += d; return { x: toPull('rotate', sum), y: 0 } };
  }

  protected down = (e: PointerEvent) => {
    if (this.trying && e.button === 0 && this.members.some(q => q.contains(this.on5(e)))) { e.preventDefault(); e.stopPropagation(); clearTimeout(this.calm); this.swallow = true; this.held = true; this.mouse = { at: { x: e.clientX, y: e.clientY }, over: this.on5(e), touch: e.pointerType === 'touch' }; return }
    if (e.button !== 0 || this.drag) return; const t = this.on5(e), handle = t?.closest<HTMLElement>('[data-handle]')?.dataset.handle; if (!handle && t?.closest('[data-tool]')) return;
    const p = { x: e.clientX, y: e.clientY }, hit = this.piece(t); let s = this.state; const grip: LeadId = handle ? (handle === 'turn' ? 'rotate' : handle === 'e' ? 'scaleX' : handle === 's' ? 'scaleY' : 'scale') : 'move', lean = !handle && s.mode === 'playing' && this.drags && !!this.el && !!t && this.el.contains(t);
    if (s.open === 'solo' && !handle) { e.preventDefault(); e.stopPropagation(); this.ignoreClick(400); const el = this.members.find(q => q.contains(t)); if (el) this.solo(el); return }
    if (s.open === 'group' && s.joining) { e.preventDefault(); e.stopPropagation(); this.ignoreClick(400); const el = this.friend(t); if (el) this.together(el); return }
    if (!handle) {
      const choosing = e.altKey || s.mode === 'choosing', onIt = !!this.el && !!t && this.el.contains(t);
      const other = !onIt && !((s.mode === 'setting' || s.mode === 'ready') && this.inside(p, s.start)) ? this.elsewhere(t) : null, had = (choosing && !onIt) || other ? this.kept4(t) : null; if (other && !choosing) { // on a click, not a drag: that was meant for a handle
        e.preventDefault(); e.stopPropagation(); clearTimeout(this.calm); this.swallow = true; this.going = { to: () => (had ? this.resume(had) : this.pick(other)), from: p }; return }
      if (had) { e.preventDefault(); e.stopPropagation(); this.ignoreClick(400); this.resume(had); return }
      if (choosing && hit && hit !== this.el) { this.pick(hit); s = this.state } else if (s.mode === 'choosing') { e.preventDefault(); e.stopPropagation(); this.ignoreClick(400); return }
      else if (!this.el || !(onIt || ((s.mode === 'setting' || s.mode === 'ready') && this.inside(p, s.start)) || (s.mode === 'ready' && this.away))) return;
    }
    if (handle === 'pivot' || lean) {
      // The pivot, or the element itself while its tilt or skew is open. It stops there first, so it can be seen.
      e.preventDefault(); e.stopPropagation(); clearTimeout(this.calm); this.swallow = true; const from = this.state; if (s.at === null) { this.goTo(handle ? this.nearest() : this.moment); s = this.state } const o = s.origin, h = s.home!;
      try { this.grab(t!, e.pointerId) } catch { /* not needed for mice */ }
      this.drag = { id: e.pointerId, from: p, grip: 'move', kind: handle ? 'pin' : 'lean', at: handle ? (x, y) => ({ x: o[0] + ((x - p.x) / h.w) * 100, y: o[1] + ((y - p.y) / h.h) * 100 }) : (x, y) => ({ x: x - p.x, y: y - p.y }), samples: [], before: from.at === null ? { ...from } : s, moved: false, way: 0, track: [], ...(s.open === 'color' && { color: this.value('color') as string }) }; return;
    }
    e.preventDefault(); e.stopPropagation(); clearTimeout(this.calm); this.swallow = true; const adjusting = s.mode === 'playing', before = s;
    if (adjusting && grip === 'move' && s.at !== 0) {
      // Bends the path here. While it plays, taking hold of it stops it there.
      const t = this.time - this.wait(), T = this.land(), no = (note: string) => { this.ignoreClick(400); this.set({ note }) }; if (s.lead !== 'move') return no('This one doesn’t travel. Go back to Perform and drag it to make it move.');
      if (s.at !== 'end' && (t < T * 0.02 || t > T * 0.98)) return no(s.at === null ? 'Take hold of it while it moves, or pause it on the way, to bend its path.' : 'Its path only bends while it moves. Size, angle and effects change here too.');
      if (s.at === null) { this.scrub(this.progress, 0.004); s = this.state }
    } const starting = adjusting && s.at === 0;
    const kind: Drag['kind'] = s.mode === 'setting' || (starting && grip === 'move') ? 'set' : !adjusting ? 'act' : s.at === null ? 'live' : 'pose';
    if (kind !== 'live') cancelAnimationFrame(this.raf); const { color: _, ...here } = pose(this.spec ?? this.still, Math.min(this.spec ? total(this.spec) : 0, Math.max(0, this.time))), now: Start = adjusting ? here : s.start, at = this.reader(grip, handle ?? '', p, now), first = at(p.x, p.y);
    try { this.grab(t!, e.pointerId) } catch { /* not needed for mice */ }
    this.drag = { id: e.pointerId, from: p, grip, kind, at, samples: [{ t: e.timeStamp, ...first }], before, moved: false, way: 0, track: [] };
    this.trail?.setAttribute('points', ''); this.point(e); if (kind === 'act') this.put(this.waiting(), s.start.color ?? null); if (grip !== 'move') this.say(grip, now[grip]); this.set({ ...(kind === 'live' && { mode: 'live' as Mode }), hover: null, note: '', grip });
  };

  private still: Spec = { duration: 1, x: { kind: 'ease', from: 0, to: 0, ease: [0, 0, 1, 1] }, y: { kind: 'ease', from: 0, to: 0, ease: [0, 0, 1, 1] }, straight: true, features: [] };

  /** The button isn't down any more, but nobody said so: it was let go where the page can't see it. */
  private lost(e: PointerEvent) { return e.type !== 'pointerup' && !(e.buttons & 1) }
  protected sample = (e: PointerEvent) => {
    const d = this.drag; if (!d || d.id !== e.pointerId || !d.samples.length || this.lost(e)) return; const all = e.getCoalescedEvents?.() ?? [];
    for (const q of all.length ? all : [e]) { const l = d.samples[d.samples.length - 1]; if (q.timeStamp < l.t) continue; const v = d.at(q.clientX, q.clientY); d.way += Math.hypot(v.x - l.x, v.y - l.y); d.samples.push({ t: q.timeStamp, ...v }) }
  };

  /** How much of the way to its normal place, size or angle is left. A performance that starts there has no way to go, so then it is the travelling that counts. */
  private ahead(d: Drag, v: Point) { const o = this.state.start, a = d.grip === 'move' ? o : { x: toPull(d.grip, o[d.grip]), y: 0 }, n = a.x * a.x + a.y * a.y; return n > 144 ? (v.x * a.x + v.y * a.y) / n : Math.exp(-d.way / 90) }
  /** The whole element while one thing is being acted out: what is grabbed leads, the rest follows. */
  private live(d: Drag): Pose {
    const s = this.state, o = s.start, v = d.samples[d.samples.length - 1], q = this.ahead(d, v), size = (id: LayerId) => Math.max(0, follow(id, o[id], q, s.end[id])), p: Pose = { ...NORMAL, x: o.x * q, y: o.y * q, scale: size('scale'), scaleX: size('scaleX'), scaleY: size('scaleY'), rotate: follow('rotate', o.rotate, q, s.end.rotate), opacity: s.fade ? Math.min(1, Math.max(0, 1 - q)) : 1 };
    for (const k of AMOUNTS) if (o[k] !== undefined || s.end[k] !== undefined) { const n = plain(k, s.own), w = (o[k] ?? n) * q + (s.end[k] ?? n) * (1 - q); if (k === 'opacity') p.opacity *= Math.min(1, Math.max(0, w)); else p[k] = k === 'blur' || k === 'radius' || k === 'shadow' ? Math.max(0, w) : w }
    if (d.grip === 'move') { p.x = v.x; p.y = v.y } else p[d.grip] = toValue(d.grip, v.x); return p;
  }
  private tint(d: Drag) { const s = this.state, n = s.own?.color, a = s.start.color ?? n, b = s.end.color ?? n; return !n || (a === n && b === n) ? null : mix(b!, a!, Math.min(1, Math.max(0, this.ahead(d, d.samples[d.samples.length - 1])))) }
  /** A straight gradient runs the way it is dragged, and jumps to every eighth of a turn. The middle of a circular one moves along. */
  private pointed(kind: Kind, d: Drag, v: Point): number[] {
    const h = this.state.home!, p = pose(this.spec!, Math.min(total(this.spec!), Math.max(0, this.time))), a = (-p.rotate * Math.PI) / 180, x = v.x * Math.cos(a) - v.y * Math.sin(a), y = v.x * Math.sin(a) + v.y * Math.cos(a);
    if (kind === 'linear') { const g = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360, n = Math.round(g / 45) * 45; return [Math.round(Math.abs(g - n) <= 5 ? n : g) % 360] } const from = read(d.color!).place, go = (q: number) => { const n = Math.round(q / 50) * 50; return Math.min(100, Math.max(0, Math.abs(q - n) <= 4 ? n : Math.round(q))) };
    return [go(from[0] + (x / (h.w * p.scale * p.scaleX || 1)) * 100), go(from[1] + (y / (h.h * p.scale * p.scaleY || 1)) * 100)];
  }
  /** Went there, back and there again: that is a movement, not one position. */
  private wiggles(d: Drag) {
    if (d.kind !== 'pose' || d.grip === 'move') return false; const lim = d.grip === 'rotate' ? 4 : 0.05, v = d.samples.map(q => toValue(d.grip as LayerId, q.x)); let n = 0, way = 0, top = v[0];
    for (const q of v) { if ((q - top) * way > 0) top = q; if (Math.abs(q - top) >= lim) { const to = Math.sign(q - top); if (to !== way) { if (way) n++; way = to } top = q } } return n >= 2;
  }
  private point(e: PointerEvent) { if (this.meter) this.meter.style.translate = `${e.clientX + 20}px ${e.clientY - 34}px` }
  private say(id: LayerId, v: number) { if (this.meter) this.meter.textContent = id === 'rotate' ? `${Math.round(v)}°` : `${id === 'scaleX' ? '↔ ' : id === 'scaleY' ? '↕ ' : ''}${Math.round(v * 100)}%` }

  protected move = (e: PointerEvent) => {
    this.mouse = { at: { x: e.clientX, y: e.clientY }, over: this.on5(e), touch: e.pointerType === 'touch' }; this.point(e); const d = this.drag, s = this.state, p = { x: e.clientX, y: e.clientY };
    if (d && d.id === e.pointerId) {
      if (this.lost(e)) return this.up(e);
      if (!d.moved) { if (Math.hypot(p.x - d.from.x, p.y - d.from.y) <= 3) return; d.moved = true; if (d.kind === 'act') this.set({ mode: 'acting' }) }
      if (d.kind === 'pin') { const v = d.at(p.x, p.y), snap = (q: number) => { const w = Math.min(150, Math.max(-50, q)), n = Math.round(w / 50) * 50; return Math.abs(w - n) <= 5 ? n : Math.round(w) }; this.set({ origin: [snap(v.x), snap(v.y)] }); this.look(); return }
      if (d.kind === 'lean') { const v = d.at(p.x, p.y), tilt = s.open === 'tilt', color = s.open === 'color' ? read(this.value('color') as string) : null, near = (q: number, lim: number) => Math.min(lim, Math.max(-lim, Math.abs(q) <= 2 ? 0 : Math.round(q))) + 0, set = (k: Amount, by: number, lim: number) => { const was = pose(this.build(d.before)!, this.when(s.at!))[k]; this.set(this.posing({ ...this.state, at: s.at }, k, near(was + by, lim))) }; if (color) { if (color.kind === 'linear' ? Math.hypot(v.x, v.y) >= 8 : true) this.set(this.posing({ ...this.state, at: s.at }, 'color', write({ ...color, place: this.pointed(color.kind, d, v) }))) } else if (tilt) { set('rotateY', v.x * 0.4, 180); set('rotateX', -v.y * 0.4, 180) } else { set('skewX', -v.x * 0.25, 80); set('skewY', v.y * 0.25, 80) } this.look(); return }
      if (d.kind === 'live') return; const v = d.samples[d.samples.length - 1];
      if (d.kind === 'pose' && d.grip === 'move') { this.set(this.bending(d, v)); this.look(); return }
      if (d.kind === 'pose') { const id = d.grip as LayerId, q = toValue(id, v.x), n = NORMAL[id], to = e.shiftKey && id === 'rotate' ? Math.round(q / 15) * 15 + 0 : Math.abs(q - n) <= (id === 'rotate' ? 2 : 0.015) ? n : this.neat(id, q); this.set(this.posing({ ...d.before, at: s.at }, id, to)); this.look(); this.say(id, to); if (!d.wild && this.wiggles(d)) { d.wild = true; this.set({ note: `Recording the ${id === 'rotate' ? 'angle' : 'size'} from this moment. Let go when it’s done.` }) } return }
      if (d.kind === 'set') {
        // Close to its normal place, size or angle it snaps there.
        const o = { ...s.start }, near = (q: number, by: number) => (Math.abs(q) <= by ? 0 : Math.round(q)); if (d.grip === 'move') { o.x = near(v.x, 6); o.y = near(v.y, 6) } else if (d.grip !== 'rotate') { const q = Math.round(toValue(d.grip, v.x) * 100) / 100; o[d.grip] = Math.abs(q - 1) <= 0.025 ? 1 : q } else { const q = toValue('rotate', v.x); o.rotate = e.shiftKey ? Math.round(q / 15) * 15 + 0 : near(q, 2.5) }
        this.set({ start: o }); this.put(this.waiting(), o.color ?? null); if (d.grip !== 'move') this.say(d.grip, o[d.grip]); return;
      }
      const near = d.grip === 'move' ? this.lands(d.samples) : this.back(d.grip, d.samples) !== null; if (near !== s.landing) this.set({ landing: near }); this.put(this.live(d), this.tint(d));
      if (d.grip === 'move') { const h = s.home!; this.trail?.setAttribute('points', d.samples.map(q => `${(h.x + h.w / 2 + q.x).toFixed(1)},${(h.y + h.h / 2 + q.y).toFixed(1)}`).join(' ')) } else this.say(d.grip, toValue(d.grip, v.x));
      return;
    }
    const choosing = e.altKey || s.mode === 'choosing' || (s.open === 'group' && s.joining) || s.open === 'solo'; this.root.classList.toggle('picking', choosing);
    if (choosing) { const el = s.open === 'solo' ? this.members.find(q => q.contains(this.on5(e))) ?? null : s.open === 'group' && s.joining ? this.friend(this.on5(e)) : this.piece(this.on5(e)), r = el?.getBoundingClientRect(); if (el && r && (el !== this.el || s.open === 'solo')) { this.set({ hover: { name: this.tagOf(el), rect: { x: r.x, y: r.y, w: r.width, h: r.height } } }); return } }
    const next = !d && !(e.buttons & 1) ? this.elsewhere(this.on5(e)) : null;
    if (next) { const q = this.kept4(this.on5(e)), r = (q?.main ?? next).getBoundingClientRect(), name = q ? `${this.nameOf(q.main)}, animated` : this.tagOf(next); if (s.hover?.name !== name || s.hover.rect.x !== r.x || s.hover.rect.y !== r.y) this.set({ hover: { name, rect: { x: r.x, y: r.y, w: r.width, h: r.height } } }); return }
    if (s.hover) this.set({ hover: null });
  };

  /** Close enough to its normal place to mean "ends there". */
  private lands(v: Sample[]) { const e = v[v.length - 1]; let reach = 0; for (const q of v) reach = Math.max(reach, Math.hypot(q.x, q.y)); return Math.hypot(e.x, e.y) <= Math.min(44, Math.max(10, reach * 0.2)) }
  /** The same for size and angle, where a full turn counts too. A handle is hard to bring back exactly, so this is generous. Gives where it lands, in units. */
  private back(id: LayerId, v: Sample[]): number | null { const e = v[v.length - 1].x, goal = id === 'rotate' ? Math.round(e / TURN) * TURN : 0; let reach = 0; for (const q of v) reach = Math.max(reach, Math.abs(q.x - goal)); return Math.abs(e - goal) <= Math.min(30, reach * 0.35) ? goal : null }

  protected going: { to: () => void; from: Point } | null = null;
  protected up = (e: PointerEvent) => {
    if (this.held) { this.held = false; this.ignoreClick(60); return }
    const g = this.going; if (g) { this.going = null; e.stopPropagation(); this.ignoreClick(60); if (Math.hypot(e.clientX - g.from.x, e.clientY - g.from.y) <= 4) g.to(); return }
    const d = this.drag; if (!d || d.id !== e.pointerId) return; e.stopPropagation(); this.ignoreClick(60); if (d.kind === 'pin' || d.kind === 'lean') { this.drag = null; if (d.moved) { this.remember(d.before); this.save() } this.set({}); this.show(); return } this.sample(e); const l = d.samples[d.samples.length - 1]; if (e.timeStamp > l.t && !this.lost(e)) d.samples.push({ t: e.timeStamp, x: l.x, y: l.y });
    this.drag = null;
    if (d.kind === 'live') return this.keep(d);
    if (d.kind === 'pose' && this.wiggles(d)) {
      // From here on, at the pace of the hand. It is kept like something that was recorded while it plays.
      const s = d.before, t = this.when(s.at!) - this.wait(), id = d.grip as LayerId, t0 = d.samples[0].t; this.time = Math.max(0, t + this.wait()); this.keep({ ...d, track: d.samples.map(q => ({ t: t + (q.t - t0) / 1000, v: toValue(id, q.x) })) }, 1); return;
    }
    if (d.kind === 'pose') { if (d.moved) { this.remember(d.before); this.save() } this.set({ grip: null }); this.show(); return }
    if (d.kind === 'set') { if (d.before.mode === 'playing') { this.set({ grip: null }); if (d.moved) this.from(d.before, d.before); else this.show(); return } if (d.moved) this.remember(d.before); this.set({ grip: null }); this.show(); return }
    if (!d.moved) { this.state = { ...d.before, note: '' }; this.set({}); this.show(); return }
    let samples = d.samples, end = d.grip === 'move' ? this.lands(samples) : this.back(d.grip, samples) !== null; if (d.grip === 'rotate') { const g = this.back('rotate', samples); if (g) { samples = samples.map(q => ({ ...q, x: q.x - g })); end = true } } // after whole turns it is straight again
    this.finish(d.before, d.grip, { samples, entrance: end }, samples === d.samples ? d.before.start : { ...d.before.start, rotate: toValue('rotate', samples[0].x) });
  };
  /** Takes over a new performance. The poses move along to the same share of it. */
  private finish(before: State, lead: LeadId, take: Take, start: Start) {
    const reading = understand(take); if (!reading) { this.state = { ...before, landing: false, grip: null, note: 'That was too small to read. Move it a little further.' }; this.set({}); this.show(); return }
    const old = before.back ?? before; let poses: Dot[] = this.moved(old, this.posed(old), reading).map((q): Dot => ({ ...q, x: undefined, y: undefined })).filter(holds); const end: End = { ...before.end, x: undefined, y: undefined };
    if (lead !== 'move') { poses = without(poses, lead); end[lead] = take.entrance ? NORMAL[lead] : this.neat(lead, toValue(lead, take.samples[take.samples.length - 1].x)) }
    this.remember(before);
    this.set({ mode: 'playing', at: null, take, lead, start, end, reading, poses, baked: false, hands: EMPTY.hands, muted: { ...before.muted, [lead]: false }, pauses: false, speed: 1, length: null, strength: 1, bounce: null, wrong: false, steps: [], others: old.others, gap: old.gap, note: '', landing: false, grip: null, back: null, id: this.stamp }); this.play(); this.save(0);
  }
  /** Poses on another reading, at the same share of what was on screen. */
  private moved<T extends { t: number }>(s: State, poses: T[], to: Reading): T[] { if (!s.reading) return []; const u = moments(s.reading.clock, this.keeps(s), poses); return poses.map((q, i) => ({ ...q, t: moment(to.clock, false, u[i]) })) }

  // Poses.
  /** The state with one size or angle set at the moment it is paused on. */
  private posing(was: State, id: LayerId | keyof Effects, v: number | string): Partial<State> {
    const s = this.anew(was, id), fresh = s === was ? null : { start: s.start, end: s.end, poses: s.poses, baked: s.baked, hands: s.hands, muted: s.muted };
    return { ...fresh, ...this.placing(s, id, v) };
  }
  /** A size or angle that was taken out begins again from nothing. What was acted out for it doesn't come back. */
  private anew(s: State, id: LayerId | keyof Effects): State {
    const k = LAYERS.find(q => q === id); if (!k || !s.muted[k]) return s; const at = { [k]: HOME[k] }; return { ...s, start: { ...s.start, ...at }, end: { ...s.end, ...at }, poses: without(this.posed(s), k), ...this.plain, muted: { ...s.muted, [k]: false } };
  }
  private placing(s: State, id: LayerId | keyof Effects, v: number | string): Partial<State> {
    const lead = LAYERS.find(q => q === id), bake = lead && ((id === s.lead && !s.baked) || s.hands[lead]) ? { poses: this.posed(s), ...this.plain } : { poses: s.poses };
    if (s.at === 0) return { ...bake, start: { ...s.start, [id]: v }, reading: s.reading }; if (s.at === 'end') return { ...bake, end: { ...s.end, [id]: v } }; return { ...bake, poses: this.join(this.anchored(s, bake.poses, id, s.at as number), { t: s.at as number, [id]: v }) };
  }
  /** A change before or after the movement stays there: a second pose holds the value the movement itself begins or ends with. */
  private anchored(s: State, poses: Dot[], id: LayerId | keyof Effects, t: number): Dot[] {
    const spec = this.build(s)!, w = this.wait(spec), d = this.lead(s).duration, land = this.land(s), end = moment(s.reading!.clock, this.keeps(s), this.shaped(s).back(land) / d), own = poses.filter(q => q[id] !== undefined && Math.abs(q.t - t) > 0.004), p = pose(spec, w + (t < 0 ? 0 : land)), v = id === 'color' ? colorAt(spec, w + (t < 0 ? 0 : land)) ?? s.own?.color : id === 'radius' && p.radius < 0 ? s.own?.radius : p[id];
    if (t < 0 && !own.some(q => q.t < 0.03)) return this.join(poses, { t: 0.001, [id]: v, rest: true }); if (t > end + 0.004 && !own.some(q => q.t > end - 0.03)) return this.join(poses, { t: end, [id]: v, rest: true }); return poses;
  }
  /** The path dragged to somewhere else at this moment, or at its end. */
  private bending(d: Drag, v: Point): Partial<State> {
    const s = { ...d.before, at: this.state.at }, from = d.at(d.from.x, d.from.y), dx = v.x - from.x, dy = v.y - from.y, n = (q: number) => Math.round(q) + 0;
    if (s.at === 'end') { const near = Math.abs(v.x) <= 6 && Math.abs(v.y) <= 6; return { end: { ...s.end, x: n((s.end.x ?? 0) + (near ? -from.x : dx)), y: n((s.end.y ?? 0) + (near ? -from.y : dy)) } } }
    const old = s.poses.find(q => Math.abs(q.t - (s.at as number)) < 0.004); return { poses: this.join(s.poses, { t: s.at as number, x: n((old?.x ?? 0) + dx), y: n((old?.y ?? 0) + dy) }) };
  }
  /** The pose it is paused on, if any. */
  get on(): At | null { const at = this.state.at; return at !== null && this.dots.some(q => q.at === at) ? at : null }
  /** Pauses at a place on the play bar, from 0 to 1. Close to a pose it goes there exactly. */
  scrub = (u: number, reach = 0.012) => { if (this.state.mode !== 'playing') return; const T = total(this.spec!), t = moment(this.state.reading!.clock, this.kept, this.shaped().back(u * T - this.wait()) / this.base.duration); const near = this.dots.reduce((a, b) => (Math.abs(b.u - u) < Math.abs(a.u - u) ? b : a)); this.goTo(Math.abs(near.u - u) <= reach ? near.at : Math.min(6, Math.max(-6, Math.abs(t) < 0.002 ? (t < 0 ? -0.002 : 0.002) : t))) };
  goTo = (at: At) => { if (this.state.mode !== 'playing') return; cancelAnimationFrame(this.raf); this.set({ at, note: '', open: this.state.open === 'group' || this.state.open === 'solo' || this.state.open === 'when' || this.state.open === 'hover' || this.state.open === 'press' ? null : this.state.open }); this.look() };
  /** The start or the end, whichever is closer to what is shown. */
  private nearest(): At { return this.progress > 0.5 ? 'end' : 0 }
  get length() { return total(this.spec!) }
  /** Where it is, as a share of the animation. Below 0 or past 1 it rests. */
  get progress() { return this.time / total(this.spec!) }
  toggle = () => { const s = this.state; if (s.mode !== 'playing') return; if (s.at === null) { this.scrub(this.progress) } else { const t = this.when(s.at), from = t >= total(this.spec!) - 0.01 ? undefined : t; this.set({ at: null, note: '' }); this.play(from) } };
  /** Moves the pose it is paused on to another place on the bar, between its neighbours. */
  shift = (u: number) => {
    const s = this.state, at = s.at; if (typeof at !== 'number' || at === 0) return; const dots = this.dots, i = dots.findIndex(q => q.at === at); if (i < 1) return; const T = total(this.spec!), w = this.wait(), b = this.bar, land = this.land(), now = dots[i].u * T - w, gap = Math.max(0.02 * T, 0.012), prev = i > 1 ? dots[i - 1].u * T - w + gap : -Infinity, next = i < dots.length - 2 ? dots[i + 1].u * T - w - gap : Infinity;
    // It stays before, during or after the movement.
    const [lo, hi] = now < 0 ? [Math.max(prev, b.from - w + 0.02), Math.min(next, -0.01)] : now > land + 0.001 ? [Math.max(prev, land + 0.01), Math.min(next, b.to - w - 0.02)] : [Math.max(prev, gap), Math.min(next, land - gap)]; if (lo > hi) return;
    const t = moment(s.reading!.clock, this.kept, this.shaped().back(Math.min(hi, Math.max(lo, u * T - w))) / this.base.duration), poses = this.posed(s).map(q => (q.t === at ? { ...q, t, rest: undefined } : q)).sort((a, b) => a.t - b.t); this.set({ poses, ...this.plain, at: t }); this.look();
  };
  /** One undo step for everything until the hand lets go. */
  hold = () => this.remember();
  letGo = () => this.save();
  drop = () => { const s = this.state, at = this.on; if (s.mode !== 'playing' || typeof at !== 'number' || at === 0) return; this.remember(); const left = this.posed(s).filter(q => q.t !== at), d = this.base.duration, land = this.shaped().back(this.land()) / d, u = moments(s.reading!.clock, this.kept, left); this.set({ poses: left.filter((q, i) => !q.rest || left.some((_, k) => (q.t < 0.01 ? u[k] < 0 : u[k] > land + 0.002))), ...this.plain }); this.look(); this.save() };
  /** How fast it plays while the hand performs along, compared to the preview. */
  private pace(s: State) { return Math.min(1, (this.lead(s).duration * 1000) / Math.max(1200, span(s.reading!.clock, this.keeps(s)))) }
  /** What the hand did while it played, as poses. Before and after that, everything stays as it was. */
  private keep(d: Drag, pace = this.pace(d.before)) {
    const id = d.grip as LayerId, s = this.anew(d.before, id), v = d.track, c = s.reading!.clock, stay = (note = '') => { this.state = { ...d.before, note }; this.set({}); this.play(Math.min(this.time, total(this.spec!))) }; if (!d.moved || v.length < 3) return stay('Keep hold of it while it plays, and move it when you want something to happen.');
    let to = v.length - 1; while (to > 1 && Math.abs(v[to - 1].v - v[to].v) < 1e-6) to--; const lim = id === 'rotate' ? 2 : 0.03; let i0 = 0; while (i0 < to - 3 && Math.abs(v[i0 + 1].v - v[0].v) < lim * 0.4) i0++; // holding still first is only waiting for the moment
    const cut = v.slice(i0, to + 1), t0 = cut[0].t, k = pace / 1000, x = smooth(resample(cut.map(q => ({ t: (q.t - t0) / k, x: q.v, y: 0 }))).x, 24), wide = Math.max(...x) - Math.min(...x); if (x.length < 3 || wide < lim) return stay('That was too small to read. Move it a little further.');
    const spec = this.build(s)!, T = total(spec), w = this.wait(spec), d0 = this.lead(s).duration, back = this.shaped(s).back, was = (t: number) => pose(spec, Math.min(T, Math.max(0, t + w)))[id], last = t0 + (x.length - 1) * STEP * k, home = was(last), e = x.length - 1; if (Math.abs(x[e] - home) <= Math.min(id === 'rotate' ? 9 : 0.12, wide * 0.3)) for (let i = 0; i <= e; i++) x[i] += (home - x[e]) * (i / e) ** 4; // about back: exactly back
    const at = (t: number) => { const q = moment(c, this.keeps(s), back(t) / d0); return Math.abs(q) < 0.002 ? 0.002 : q }, from = at(t0), till = at(last), all = id === s.lead || LAYERS.some(q => s.hands[q]), rest = without(this.posed(all ? s : { ...s, baked: true }), id, q => q.t >= from && q.t <= till);
    let poses = rest; for (const i of simplify(x, Math.max(lim, wide * 0.1))) { const t = t0 + i * STEP * k; if (i || Math.abs(t) > T * 0.012) poses = this.join(poses, { t: at(t), [id]: this.neat(id, x[i]) }) }
    this.remember(d.before); this.state = { ...s, mode: 'playing', at: null, grip: null, landing: false, note: '', poses, ...(all && this.plain), muted: { ...s.muted, [id]: false } }; this.set({}); this.play(Math.min(this.time, total(this.spec!))); this.save(0);
  }

  // Steps, effects, and other elements that do the same.
  /** The step it is paused on. Null before the movement and after it. */
  get leg(): (Leg & { i: number; n: number; of: number }) | null {
    const s = this.state; if (s.at === null || !s.reading) return null; const legs = this.shaped().legs, t = this.when(s.at) - this.wait(), w = this.wait(); if ((s.at === 0 && w) || (s.at !== 'end' && t < -0.001) || (t > this.land() + 0.001)) return null;
    const l = legs.find(q => t < q.till - 1e-6) ?? legs[legs.length - 1], moves = legs.filter(q => !q.rest); return { ...l, i: legs.indexOf(l), n: moves.indexOf(l) + 1, of: moves.length };
  }
  /** The steps on the bar, as shares of the animation. */
  get legs(): { from: number; to: number; rest: boolean }[] { const T = total(this.spec!), w = this.wait(), all = this.shaped().legs, land = this.land(); return all.map((l, i) => ({ from: (l.at + w) / T, to: ((i === all.length - 1 ? land : l.till) + w) / T, rest: l.rest })) }
  private alter(p: Omit<Step, 't'>) {
    const s = this.state, l = this.leg; if (!l || s.mode !== 'playing') return; const t = moment(s.reading!.clock, this.kept, (l.from + l.to) / 2 / this.base.duration), next: Step = { t, ...(l.edit?.feel && { feel: l.edit.feel }), ...(l.edit?.speed && { speed: l.edit.speed }), ...p }; if (!next.feel) delete next.feel; if (!next.speed || Math.abs(next.speed - 1) < 0.002) delete next.speed;
    this.remember(); this.set({ steps: [...s.steps.filter(q => q !== l.edit), ...(next.feel || next.speed ? [next] : [])], ...(LAYERS.some(q => s.hands[q]) && { poses: this.posed(s), ...this.plain }), note: '' }); this.look(); this.save();
  }
  feel = (feel: Feel | undefined) => this.alter({ feel });
  /** Makes this step, or this pause, quicker or slower. */
  hurry = (by: number) => this.alter({ speed: Math.min(20, Math.max(0.05, Math.round((this.leg?.edit?.speed ?? 1) * by * 1e5) / 1e5)) });
  /** Is this part of the animation now? */
  has(id: FxId): boolean {
    const s = this.state, spec = this.now.bare, knobs = item(id).knobs; if (id === 'opacity') return [s.start, s.end, ...s.poses].some(q => q.opacity !== undefined && q.opacity !== 1); /* fades have chips of their own */ if (knobs) return knobs.some(k => !!spec?.[k.key]);
    switch (id) { case 'color': return !!spec?.color; case 'pivot': return s.origin[0] !== 50 || s.origin[1] !== 50; case 'fadeIn': return s.fade || s.fadeIn; case 'fadeOut': return s.fadeOut; case 'delay': return s.delay > 0; case 'repeat': return !!s.loop; case 'duration': return s.length !== null || s.speed !== 1; case 'bounce': return s.bounce !== null; case 'strength': return Math.abs(s.strength - 1) > 1e-6; case 'exit': return s.leaves; case 'solo': return !!this.singles.length; case 'group': return !!s.others.length; case 'text': return !!s.text; case 'when': return s.trigger !== 'load'; case 'also': return s.also === 'both'; case 'hover': case 'press': return this.does(id); case 'stay': return !!s.muted.move; case 'shaking': return s.poses.some(q => q.shake); case 'wrong': return s.wrong; default: return false }
  }
  /** The same, also while something is only being tried. */
  had(id: FxId) { const now = this.state; if (this.trial) this.state = this.trial; try { return this.has(id) } finally { this.state = now } }
  /** What a chip says: where it goes from and to, or how far it goes in between. */
  tells(id: FxId): string {
    const s = this.spec, i = item(id); if (!s) return ''; if (id === 'fadeIn' || id === 'fadeOut') return ''; if (id === 'shaking') return `${this.shakes} px`; if (id === 'pivot') return this.state.origin.map(v => `${v}%`).join(' '); if (!i.knobs) return ''; const T = total(s), n = 60, all = i.knobs.map(k => { const own = k.key === 'radius' ? this.state.own!.radius : (NORMAL as Record<string, number>)[k.key], v = Array.from({ length: n + 1 }, (_, j) => { const q = (pose(s, (j / n) * T) as Record<string, number>)[k.key]; return k.key === 'radius' && q < 0 ? own : k.key === 'reveal' ? Math.max(0, q) : q }), far = v.reduce((a, b) => (Math.abs(b - own) > Math.abs(a - own) ? b : a)); return { k, v, far, how: Math.abs(far - own) / (k.max - k.min) } }).sort((a, b) => b.how - a.how)[0];
    const { k, v, far } = all, say = (q: number) => `${Math.round(k.unit === '%' && k.max <= 2 ? q * 100 : q)}${k.unit === 'px' ? ' px' : k.unit}`, a = say(v[0]), b = say(v[n]); return a !== b ? `${a} → ${b}` : say(far) === a ? a : `up to ${say(far)}`.replace(/^up to (?=\d+%)/, far < v[0] ? 'down to ' : 'up to ');
  }
  /** Can it be added here at all? */
  can(id: FxId) { const s = this.state; return STYLES.includes(id as StyleId) ? s.part === FROM[s.part] : id === 'stay' ? s.lead === 'move' || !!s.start.x || !!s.start.y : id === 'saved' ? this.saved > 0 : id === 'repeat' ? (s.part === FROM[s.part]) : id === 'also' ? !this.never : id === 'arrive' ? s.bare || (returns(s.trigger) && !s.text && !this.strays) : id === 'exit' || id === 'when' ? !s.bare : id === 'solo' ? !!s.others.length : id === 'text' ? this.whole === null : id === 'group' ? !s.text : true }
  /** Why it can't also do something on hover or press, or null when it can. */
  get never(): string | null { const s = this.state; return s.also === 'both' ? 'It has a hover and a press already. Click one of them to change it.' : s.text ? 'Text that goes word by word can’t also do something on hover or press yet.' : [null, ...this.singles].some(e => this.planFor(e, 'in').loop?.times === 0) ? 'An entrance that repeats forever is never over, so nothing can come after it.' : null }
  /** The chips: whatever is part of the animation, was added by name, or is open. */
  get fx(): FxId[] { const s = this.state; return ITEMS.filter(i => this.has(i.id) || s.chips.includes(i.id) || s.open === i.id).map(i => i.id).filter(id => id !== 'code' && id !== 'also') }
  /** A ready-made movement, as if the hand had just done it: from the moment it is paused on, or after it lands. */
  private ready(id: 'pop' | 'wobble') {
    const s = this.state, stays = this.stays(s), at = s.at === null ? (stays ? 0 : this.land()) : this.when(s.at) - this.wait(), T = id === 'pop' ? 0.36 : 0.8, n = Math.round(T * 120), grip = id === 'pop' ? 'scale' as const : 'rotate' as const, base = pose(this.spec!, Math.min(total(this.spec!), Math.max(0, at + this.wait())))[grip];
    this.time = Math.max(0, at + this.wait() - 0.3); this.keep({ id: -1, from: { x: 0, y: 0 }, grip, kind: 'live', at: () => ({ x: 0, y: 0 }), samples: [], before: s, moved: true, way: 0, track: Array.from({ length: n + 1 }, (_, i) => { const u = i / n; return { t: at + u * T, v: base + (id === 'pop' ? 0.22 * Math.sin(Math.PI * u) : 13 * Math.sin(Math.PI * 5 * u) * (1 - u)) } }) }, 1);
    this.set({ note: s.at === null && !stays ? `It ${id === 'pop' ? 'pops' : 'wobbles'} after it lands. Pause first to put it somewhere else.` : '' });
  }
  /** How far it shakes, and another distance for all of it. */
  get shakes() { return Math.max(0, ...this.state.poses.map(q => Math.abs(q.shake ?? 0))) }
  shaking = (px: number) => { const r = px / (this.shakes || 1); this.set({ poses: this.state.poses.map(q => (q.shake === undefined ? q : { ...q, shake: Math.round(q.shake * r * 10) / 10 + 0 })) }); if (this.state.at !== null) this.look(); this.save() };
  /** Nothing brings it to its place, so there is nothing to wait for. */
  private stays(s: State) { return s.lead === 'move' && !!s.muted.move && s.start.scale === 1 && !s.start.rotate }
  /** Seconds from the start of the movement until it looks finished. */
  private lands2(s: State) { const spec = this.shaped(s).spec; return this.stays(s) || still(spec.x) && still(spec.y) ? 0 : seems(spec) }
  /** Beats on top of what a value does by itself, in seconds from `t0`. Before and after them it stays exactly as it was. */
  private beats(was: State, id: LayerId | 'shake', t0: number, beats: [number, number][]): State {
    const k = id === 'shake' ? null : id, s = k ? this.anew(was, k) : was, d = this.lead(s).duration, clock = s.reading!.clock, back = this.shaped(s).back, end = t0 + beats[beats.length - 1][0], at = (t: number) => { const q = moment(clock, this.keeps(s), back(t) / d); return Math.abs(q) < 0.002 ? 0.002 : q }, from = at(t0), till = at(end), /** Only what is new belongs to the style. */ beat = (all: Dot[], q: Dot): Dot => (all.some(o => Math.abs(o.t - q.t) < 0.004 && !o.beat) ? q : { ...q, beat: true });
    if (!k) { let poses = s.poses.map((q): Dot => ({ ...q, shake: undefined })).filter(holds); for (const [t, v] of t0 > 0.01 ? [[0, 0] as [number, number], ...beats] : beats) poses = this.join(poses, beat(poses, { t: at(t0 + t), shake: v })); return { ...s, poses } }
    const all = k === s.lead || LAYERS.some(q => s.hands[q]), had = without(this.posed(all ? s : { ...s, baked: true }), k, q => q.t >= from - 0.004 && q.t <= till + 0.004), under = this.build({ ...s, poses: had, ...(all && this.plain) })!, own = (t: number) => pose(under, Math.min(total(under), Math.max(0, t + this.wait(under))))[k]; let poses = had;
    // What it does on the way there is held by a few poses, unless there are some already.
    if (t0 > 0.05 && !had.some(q => q[k] !== undefined && q.t < from)) { const n = 200, v = Array.from({ length: n + 1 }, (_, i) => own((i / n) * t0)); if (Math.max(...v) - Math.min(...v) > (k === 'rotate' ? 0.5 : 0.005)) for (const i of simplify(v, k === 'rotate' ? 2 : 0.02).slice(1, -1)) poses = this.join(poses, beat(poses, { t: at((i / n) * t0), [k]: this.neat(k, v[i]) })) }
    for (const [t, v] of t0 > 0 ? [[0, k === 'rotate' ? 0 : 1] as [number, number], ...beats] : beats) poses = this.join(poses, beat(poses, { t: at(t0 + t), [k]: this.neat(k, k === 'rotate' ? own(t0 + t) + v : own(t0 + t) * v) }));
    return { ...s, poses, ...(all && this.plain) };
  }
  /** The last step of the movement gets another feel. The path stays. */
  private lastStep(s: State, feel: Feel): State { const l = this.shaped(s).legs.filter(q => !q.rest).at(-1)!, t = moment(s.reading!.clock, this.keeps(s), (l.from + l.to) / 2 / this.lead(s).duration); return { ...s, steps: [...s.steps.filter(q => q !== l.edit), { t, feel, ...(l.edit?.speed && { speed: l.edit.speed }) }] } }
  /** A ready-made style: a few ordinary effects at once, on top of what was performed. Each can be changed or taken out like any other. */
  private style(id: StyleId) {
    let s = this.state; const { part, home } = s, enters = part === 'in', full = this.build(s)!, a = pose(full, 0), b = pose(full, total(full)), dx = b.x - a.x, dy = b.y - a.y, across = Math.abs(dx) > Math.abs(dy), travels = Math.hypot(dx, dy) > 12, when = enters ? this.lands2(s) : 0, stays = enters && this.stays(s), sprung = [this.base.x, this.base.y].some(k => k.kind === 'spring' && k.from !== k.to), path = stays ? '' : sprung ? 'It no longer springs back.' : 'Your path stays the same.'; let note = stays ? 'Click a part to change it.' : `${item(id).name} is on top of your movement. Click a part to change it.`;
    const at = (at: At, k: Key, v: number) => { s = { ...s, ...this.posing({ ...s, at }, k, v) } }, pivot = (x: number, y: number) => { if (s.origin[0] === 50 && s.origin[1] === 50) s = { ...s, origin: [x, y] } }, beats = (k: LayerId | 'shake', t0: number, q: [number, number][]) => { s = this.beats(s, k, t0, q) };
    if (id === 'drop') {
      note = `Drop changes the pace: it speeds up as it falls. ${path}`; if (enters && s.muted.move) s = { ...s, muted: { ...s.muted, move: false } };
      if (enters && (s.lead !== 'move' || stays) && !s.start.x && !s.start.y) { const y = -Math.min(160, Math.max(60, Math.round(home!.y + home!.h * 0.5))); s = { ...s, start: { ...s.start, y }, ...(stays && (({ take, reading }) => ({ take, reading }))(this.small(y, true, {}))) }; note = `Drop needs somewhere to fall from, so it now starts ${-s.start.y} px higher.` }
      s = this.lastStep({ ...s, bounce: null }, 'rush'); pivot(50, 100); const t = this.lands2(s); beats('scaleY', t, [[0.08, 0.78], [0.2, 1.06], [0.32, 1]]); beats('scaleX', t, [[0.08, 1.14], [0.2, 0.96], [0.32, 1]]);
    } else if (id === 'glide') {
      const long = Math.round(this.lasts * 1.6 * 1000) / 1000, again = this.shaped(s).legs.filter(q => !q.rest).at(-1)!.edit?.feel === 'soft'; s = this.lastStep({ ...s, bounce: null }, 'soft'); if (!again) s = { ...s, length: Math.min(20, long) }; if (enters) s = { ...s, fade: true };
      note = again ? 'It glides already.' : `Glide changes the timing: it takes ${Math.round(s.length! * 1000)} ms and settles slowly. ${path}`;
    } else if (id === 'swing') {
      const lean = (dx < 0 ? -1 : 1) * 14; pivot(50, 0); beats('rotate', enters && travels ? when * 0.1 : 0, enters && travels ? [[when * 0.4, lean * 0.7], [when * 0.9 + 0.08, -lean], [when * 0.9 + 0.36, lean * 0.6], [when * 0.9 + 0.62, -lean * 0.3], [when * 0.9 + 0.88, 0]] : [[0.18, lean], [0.44, -lean * 0.65], [0.68, lean * 0.35], [0.9, -lean * 0.15], [1.1, 0]]);
    } else if (id === 'flip') { if (enters) at(0, 'rotateY', 180); else at('end', 'rotateY', 360) }
    else if (id === 'spin') { if (enters) { if (Math.abs(s.start.rotate) < 360) { at(0, 'rotate', s.start.rotate - 360); /* on a spring it would swing on past the full turn */ if (sprung) s = { ...s, poses: this.join(s.poses, { t: moment(s.reading!.clock, this.keeps(s), this.shaped(s).back(when) / this.lead(s).duration), rotate: s.end.rotate, beat: true }) } } if (s.start.scale === 1) at(0, 'scale', 0.3); s = { ...s, fade: true } } else at('end', 'rotate', 360) }
    else if (id === 'squash') {
      const [long, thin]: LayerId[] = across ? ['scaleX', 'scaleY'] : ['scaleY', 'scaleX']; if (!across) pivot(50, 100); const t0 = travels ? when * 0.45 : 0, t = when - t0; // it stretches along its way and squashes when it lands
      beats(long, t0, enters && travels ? [[t * 0.3, 1.16], [t, 1], [t + 0.09, 0.8], [t + 0.22, 1.07], [t + 0.34, 1]] : [[0.1, 0.8], [0.24, 1.12], [0.36, 0.96], [0.48, 1]]); beats(thin, t0, enters && travels ? [[t * 0.3, 0.9], [t, 1], [t + 0.09, 1.16], [t + 0.22, 0.95], [t + 0.34, 1]] : [[0.1, 1.14], [0.24, 0.92], [0.36, 1.03], [0.48, 1]]);
    } else if (id === 'shake') beats('shake', when, [[0.05, -12], [0.13, 12], [0.21, -10], [0.29, 8], [0.37, -4], [0.45, 0]]);
    else if (id === 'pulse') beats('scale', when, [[0.14, 1.1], [0.28, 1], [0.42, 1.1], [0.6, 1]]);
    this.remember(); this.set({ ...s, at: null, open: null, note }); this.play(this.trial ? this.bar.from : Math.max(this.bar.from, enters && !['flip', 'spin', 'glide', 'drop'].includes(id) ? this.wait() + when - 0.4 : this.bar.from)); this.save();
  }
  /** Adds an effect with a value that shows. While it plays that is where it begins, and while it is paused it is this moment. */
  add = (id: FxId) => {
    const s = this.state, i = item(id); if (s.mode !== 'playing') return; this.met(); if (STYLES.includes(id as StyleId)) return this.style(id as StyleId); if (id === 'shaking') return this.open(id); if (id === 'over') return this.over(); if (id === 'code' || id === 'keep') return this.open(id); if (id === 'pop' || id === 'wobble') return this.ready(id); if (this.has(id)) { if (i.plain) this.remove(id); else this.open(id); return } if (id !== 'also') this.remember(); if (id === 'exit') { this.set({ leaves: true }); this.side('out'); this.save(); return } if (id === 'also') { const t = s.trigger as By2; this.answer(returns(t) ? (this.strays ? t : other(t)) : s.also === 'hover' ? 'press' : 'hover'); return } if (id === 'arrive') { this.arrive(); return } const chips = i.id === 'saved' || i.plain ? s.chips : [...s.chips, id];
    if (i.knobs?.some(k => s.muted[k.key as LayerId])) this.set({ muted: { ...s.muted, ...Object.fromEntries(i.knobs.map(k => [k.key, false])) }, chips }); // it was there before
    else if (i.knobs) { for (const k of i.knobs) this.set({ ...this.posing({ ...this.state, at: this.moment }, k.key, this.first(k.key, k.preset)), chips }) } else if (id === 'color') this.set({ ...this.posing({ ...s, at: this.moment }, 'color', this.fresh), chips });
    else this.set({ chips, ...(id === 'pivot' && { origin: [50, 100] as [number, number] }), ...(id === 'delay' && { delay: 0.3 }), ...(id === 'text' && (t => ({ text: t, beat: BEAT[t] }))(/\s/.test(this.main!.textContent!.trim()) ? 'word' as const : 'letter' as const)), ...(id === 'repeat' && { loop: { times: s.also && s.part === 'in' ? 2 : 0, back: false }, ...this.ends }), ...(id === 'fadeIn' && { fade: true }), ...(id === 'fadeOut' && { fadeOut: true }), ...(id === 'bounce' && { bounce: Math.max(0.3, bounceOf(this.base)) }), ...(id === 'stay' && { muted: { ...s.muted, move: true } }), ...(id === 'wrong' && { wrong: true }) });
    if (!i.plain) this.open(id); if (id === 'text') this.replay(); if (this.state.at !== null) this.look(); this.save();
  };
  /** A ready-made movement to begin with: a small one that shows, and can be changed or performed again. */
  private small(y: number, entrance: boolean, more: Partial<Plan>): Plan { const T = entrance ? 420 : 260, take: Take = { samples: Array.from({ length: Math.round(T / 8) + 1 }, (_, i) => { const u = i / Math.round(T / 8), e = 1 - (1 - u) ** 3; return { t: i * 8, x: 0, y: entrance ? y * (1 - e) : y * e } }), entrance }; return { ...planOf(EMPTY), take, reading: understand(take), version: this.state.version, ...more } }
  /** Straight to the effects, without acting anything out. It goes from where it was put to its place, or stays where it is. */
  skip = () => {
    const s = this.state, { x, y } = s.start, goes = !!x || !!y; if ((s.mode !== 'setting' && s.mode !== 'ready') || s.back || this.drag) return;
    const { take } = this.small(28, true, {}); if (goes) take!.samples = take!.samples.map((q, _, all) => ({ t: q.t, x: (x * q.y) / all[0].y, y: (y * q.y) / all[0].y }));
    this.finish(s, 'move', take!, s.start); if (!goes) { this.set({ muted: { ...this.state.muted, move: true }, note: 'It stays in its place. Add an effect, or press Perform to move it yourself.' }); this.show(); this.save() }
  };
  /** A small squash, as if a corner had been pulled in. */
  private squash(): Plan { const k = Math.round(150 / 8), to = toPull('scale', 0.94), take: Take = { samples: Array.from({ length: k + 1 }, (_, i) => { const e = 1 - (1 - i / k) ** 3; return { t: i * 8, x: to * e, y: 0 } }), entrance: false }; return { ...planOf(EMPTY), take, reading: understand(take), version: this.state.version, lead: 'scale', end: { ...EMPTY.end, scale: 0.94 } } }
  /** Grows a little where it is, by `most` px on each side at most: what the mouse was on stays under it. */
  private grown(most = 3): Plan { const h = this.state.home, scale = 1 + Math.max(0.002, Math.floor(Math.min(0.04, (2 * most) / Math.max(h?.w ?? 200, h?.h ?? 0, 1)) * 1000) / 1000); return this.small(-10, false, { muted: { move: true }, end: { ...EMPTY.end, scale } }) }
  /** A smaller one in place of what it does on hover or on press: it grows a little where it is. Its color, shadow and the like stay. */
  calmer = (which: By2[], most: number) => {
    const s = this.state; if (s.mode !== 'playing') return; this.remember(); this.go(null, s.part); const all = { start: HOME, end: EMPTY.end }, looks = (q: Partial<Start & End>) => Object.fromEntries((['opacity', 'blur', 'radius', 'shadow', 'color'] as const).filter(k => q[k] !== undefined).map(k => [k, q[k]]));
    for (const by of which) {
      const [on, off]: [Part, Part] = this.state.trigger === by ? ['in', 'out'] : OF[by]; if (on !== 'in' && !this.does(by)) continue; const was = this.planFor(null, on), plan: Plan = { ...this.grown(most), start: { ...all.start, ...looks(was.start) }, fade: was.fade, fadeOut: was.fadeOut }; plan.end = { ...plan.end, ...looks(was.end) };
      const now = this.state, here = now.part === on || now.part === off, plans = now.plans.filter(q => q.part !== on && q.part !== off); this.set(here ? { ...plan, plans, part: on, twin: null } : { plans: [...plans, { who: null, part: on, plan, twin: null }] });
    }
    const o = this.state.origin; this.set({ origin: o.every(v => v >= 0 && v <= 100) ? o : [50, 50], at: null, open: null, chips: [] }); this.show(); this.save();
  };
  /** Adds something on hover or on press, next to what there is. When all it did was wait for the mouse, that becomes the other one of the two, without an entrance. If it came from somewhere, that was an entrance, and it stays one. */
  answer = (by: By2) => {
    if (this.state.mode !== 'playing' || this.does(by)) return; this.remember(); this.go(null, 'in'); let plans: Kept[], also = this.state.also, bare = this.state.bare; const t = this.state.trigger;
    if (returns(t) && !this.strays) { plans = [...this.turned(t as By2), { who: null, part: 'in', twin: null, plan: this.small(28, true, { muted: { move: true } }) }]; also = t as By2; bare = true; this.set({ trigger: 'load', leaves: false, given: false }) }
    else { if (returns(t)) this.set({ trigger: 'load', ...this.ungiven }); const s = this.state; plans = [...s.plans.filter(q => q.part !== 'in' || q.who), this.stored(null, 'in')!] }
    this.set({ plans, ...(by === 'hover' ? this.grown() : this.squash()), also: also ? 'both' : by, bare, quiet: { ...this.state.quiet, [by]: false }, who: null, part: OF[by][0], twin: null, at: null, open: null, chips: [], note: '' }); this.show(); this.save();
  };
  /** What waited for the mouse, as a hover or a press. */
  private turned(by: By2): Kept[] { const s = this.state; return [...s.plans.filter(q => q.part !== 'in' || q.who), this.stored(null, 'in')!].filter(q => s.leaves || q.part === 'in').map(q => ({ ...q, part: OF[by][q.part === 'in' ? 0 : 1] })) }
  /** Hover becomes press, or the other way round. */
  by = (by: By2) => { const s = this.state, was = s.also; if (s.mode !== 'playing' || !was || was === 'both' || was === by) return; this.remember(); const turn = (p: Part): Part => (partOf(p) ? OF[by][FROM[p] === p ? 0 : 1] : p); this.set({ also: by, quiet: {}, part: turn(s.part), plans: s.plans.map(q => ({ ...q, part: turn(q.part) })), open: by }); this.show(); this.save() };
  /** Leaves it out of what plays on the page and of the code, without losing it. */
  mute = (by: By2) => { if (this.state.mode !== 'playing') return; this.remember(); this.set({ quiet: { ...this.state.quiet, [by]: !this.state.quiet[by] } }); this.show(); this.save() };
  /** Without an entrance something has to be left. */
  get last2() { return this.state.bare && this.state.also !== 'both' }
  /** What it does under the mouse stays, and before that it now has an entrance. */
  private arrive() {
    this.go(null, 'in'); const s = this.state, by = s.trigger as By2; this.set({ plans: s.bare ? s.plans.filter(q => q.part !== 'in') : this.turned(by), ...this.small(28, true, { fade: true, start: { ...HOME, y: 28 } }), also: s.bare ? s.also : by, bare: false, trigger: 'load', leaves: false, given: false, who: null, part: 'in', twin: null, at: null, open: null, chips: [], note: 'Now it arrives first. This entrance is a start: change it, or perform your own.' }); this.show(); this.save();
  }
  /** Pills are as round as they can be already, so for them it begins square. */
  private first(key: Key, v: number) { const s = this.state; return key === 'radius' ? ((s.own?.radius ?? 0) > 24 ? 0 : Math.min(v, this.top('radius', 24))) : v }
  /** Takes it out again, everywhere. */
  remove = (id: FxId) => {
    if (id === 'exit') { if (this.state.mode !== 'playing') return; this.remember(); this.side('in'); this.set({ leaves: false, plans: this.state.plans.filter(q => q.part !== 'out') }); this.save(); return }
    if (id === 'hover' || id === 'press') { const s = this.state; if (s.mode !== 'playing' || !this.does(id) || this.last2) return; this.remember(); if (partOf(s.part) === id) this.side(s.bare ? OF[other(id)][0] : 'in'); this.set({ also: s.also === 'both' ? other(id) : null, quiet: { ...s.quiet, [id]: false }, open: null, plans: this.state.plans.filter(q => partOf(q.part) !== id) }); this.show(); this.save(); return }
    if (id === 'solo' || id === 'group') { if (this.state.mode !== 'playing') return; this.remember(); this.solo(null); if (this.el !== this.main) this.stand(this.main!); this.set({ plans: this.state.plans.filter(q => !q.who), open: null, ...(id === 'group' && { others: [], order: 'clicked' }) }); this.show(); this.save(); return }
    if (id === 'strength') { this.remember(); this.strong(1); this.set({ chips: this.state.chips.filter(q => q !== id), open: this.state.open === id ? null : this.state.open }); this.save(); return }
    const s = this.state, i = item(id), keys = (i.knobs?.map(k => k.key) ?? (id === 'color' ? ['color'] : [])) as Key[]; if (s.mode !== 'playing') return; this.remember(); let p: Partial<State> = { chips: s.chips.filter(q => q !== id), open: s.open === id ? null : s.open, note: '' };
    if (keys.length) { const clear = Object.fromEntries(keys.map(k => [k, undefined])), back = Object.fromEntries(keys.map(k => [k, k in HOME ? HOME[k as LayerId] : undefined])), acted = keys.filter(k => k === s.lead && !s.baked); p = { ...p, start: { ...s.start, ...back }, end: { ...s.end, ...back }, poses: s.poses.map(q => ({ ...q, ...clear })).filter(holds), hands: { ...s.hands, ...clear } as State['hands'], muted: { ...s.muted, ...Object.fromEntries(acted.map(k => [k, true])) } }; if (acted.length) { p.start = s.start; p.end = s.end } }
    const off: Partial<Record<FxId, Partial<State>>> = { fadeIn: { fade: false, fadeIn: false }, fadeOut: { fadeOut: false }, duration: { speed: 1, length: null }, pivot: { origin: [50, 50] }, delay: { delay: 0 }, repeat: { loop: null }, text: { text: null }, shaking: { poses: s.poses.map(q => ({ ...q, shake: undefined })).filter(holds) }, bounce: { bounce: null }, when: { trigger: 'load', ...this.ungiven }, stay: { muted: { ...s.muted, move: false } }, code: { format: 0, code: false }, wrong: { wrong: false } };
    this.set({ ...p, ...off[id] }); this.show(); this.save();
  };
  /** The way out that came with a trigger, taken away again unless it was changed. */
  private get ungiven(): Partial<State> { const s = this.state; return s.given && !this.members.some(e => this.own(e, 'out')) && !this.own(null, 'out') ? { leaves: false, given: false, plans: s.plans.filter(q => q.part !== 'out') } : {} }
  /** What never ends has to stop when the mouse leaves. */
  private get ends(): Partial<State> { return returns(this.state.trigger) && !this.state.leaves ? { leaves: true, given: true } : {} }
  /** What starts it. Whatever goes somewhere needs a way back, so it gets one. */
  start = (trigger: Trigger) => {
    if (this.state.mode !== 'playing' || trigger === this.state.trigger || (this.state.also && returns(trigger))) return; this.remember(); this.side('in'); this.set({ trigger, ...this.ungiven, open: 'when' }); const s = this.state;
    if (!s.leaves && (trigger === 'open' || (returns(trigger) && [null, ...this.singles].some(e => goes(this.specOf(e, 'in')!))))) this.set({ leaves: true, given: true }); this.show(); this.save();
  };
  open = (id: FxId | null) => { const s = this.state; if (s.mode !== 'playing') return; this.root.classList.remove('picking'); if (id === 'group') this.solo(null); if ((id === 'hover' || id === 'press') && partOf(s.part) !== id) this.side(OF[id][0]); if ((id === 'group' || id === 'solo' || id === 'when' || id === 'hover' || id === 'press') && this.state.at !== null) this.toggle(); this.set({ open: id, hover: null, note: '', code: id === 'code', joining: id === 'group' && !s.others.length }); const tries = (q: FxId | null) => q === 'when' || q === 'hover' || q === 'press'; if (tries(id) || tries(s.open)) this.show() };
  invite = (joining: boolean) => this.set({ joining, hover: null });
  /** The moment a control changes. */
  get moment(): At { return this.state.at ?? (this.state.part === 'in' ? 0 : 'end') }
  /** Sets one value at that moment. While it plays, it stops there first, so the change can be seen. */
  effect = (id: Key, v: number | string) => { if (this.state.mode !== 'playing') return; if (this.state.at === null) this.goTo(this.moment); this.set(this.posing(this.state, id, v)); this.look(); this.save() };
  /** The color it begins with when Color is added. */
  get fresh() { return this.state.own?.paint === 'color' ? '#d9480f' : '#ffb020' }
  /** Does dragging the element change what is open? */
  get drags() { const o = this.state.open; return !!o && (item(o).drag || (o === 'color' && isFill(this.value('color') as string))) }
  /** Straight or circular. One can't blend into the other, so it is the same for the whole animation. */
  get kind(): Kind { const s = this.state; for (const p of [s, ...s.plans.map(q => q.plan)]) for (const q of [p.start, ...p.poses, p.end]) if (isFill(q.color)) return read(q.color).kind; return 'linear' }
  shapes = (kind: Kind) => {
    const s = this.state, seen = new Map<object, object>(), one = <T extends { color?: string }>(q: T): T => { if (!isFill(q.color)) return q; if (!seen.has(q)) seen.set(q, { ...q, color: turnInto(q.color, kind) }); return seen.get(q) as T }, all = (d: Dot[]): Dot[] => { if (!d.some(q => isFill(q.color))) return d; if (!seen.has(d)) seen.set(d, d.map(one)); return seen.get(d) as Dot[] }, go = <T extends Plan>(p: T): T => ({ ...p, start: one(p.start), end: one(p.end), poses: all(p.poses) });
    this.remember(); this.set({ ...go(s), twin: s.twin && go(s.twin), plans: s.plans.map(q => ({ ...q, plan: go(q.plan), twin: q.twin && go(q.twin) })) }); if (this.state.at !== null) this.look(); this.save();
  };
  /** Does a gradient change anywhere in this? Then not every browser can blend it in CSS. */
  get blends() { return [null, ...this.singles].some(e => { const { enter, exit } = this.pair(e); return [enter, exit].some(s => s?.color && s.palette!.some(isFill) && s.palette!.some(c => c !== s.palette![0])) }) }
  /** The colors it goes through, for its chip. */
  get colors(): string[] { const s = this.spec; return !s?.color ? [] : s.palette!.map(simple).filter((c, i, a) => c !== a[i - 1]) }
  /** The color of a moment, as it was set there. */
  private tone(at: At): string { const s = this.state, own = s.own!.color, set = at === 0 ? s.start.color : at === 'end' ? s.end.color : s.poses.find(q => Math.abs(q.t - at) < 0.004)?.color; return set ?? (this.now.bare?.color && (at === 0 || at === 'end') ? own : simple(colorAt(this.spec!, Math.min(total(this.spec!), Math.max(0, this.when(at)))) ?? own)) }
  toneOf = (at: At) => css(this.tone(at));
  /** What a value is at that moment. */
  value(id: Key): number | string { const s = this.state, t = Math.min(total(this.spec!), Math.max(0, this.when(this.moment))), p = pose(this.spec!, t); return id === 'color' ? this.tone(this.moment) : id === 'radius' ? (p.radius < 0 ? s.own!.radius : p.radius) : p[id] }
  top(id: Key, max: number) { const h = this.state.home!; return id === 'radius' ? Math.max(max, Math.round(Math.min(h.w, h.h) / 2)) : max }
  /** Moves the pivot to an exact place. */
  turnAround = (x: number, y: number) => { if (this.state.mode !== 'playing') return; if (this.state.at === null) this.goTo(this.nearest()); this.set({ origin: [x, y] }); this.look(); this.save() };
  /** Which way it is revealed. */
  wiping = (wipe: Wipe) => { if (this.state.mode !== 'playing') return; this.remember(); this.set({ wipe }); if (this.state.at !== null) this.look(); this.save() };
  write = (p: { format?: number; code?: boolean }) => this.set(p);
  /** What a click would add: the outermost thing that isn't already part of this. */
  private friend(t: EventTarget | null): HTMLElement | null {
    if (!(t instanceof Element) || t.closest('[data-tool]') || !this.el) return null; const all = this.path(t);
    const { others } = this.state, had = all.find(e => others.includes(e)); return had ?? all.find(e => this.members.every(q => !e.contains(q) && !q.contains(e))) ?? null;
  }
  private together(el: HTMLElement) { const s = this.state; this.remember(); this.set({ others: s.others.includes(el) ? s.others.filter(q => q !== el) : [...s.others, el], plans: s.plans.filter(q => q.who !== el), hover: null }); if (!this.members.includes(this.el!)) this.stand(this.main!); this.strip(); this.play(); this.save() }
  /** The ones called the same, such as the other items of a menu. */
  get alike(): HTMLElement[] { return !this.main || this.state.text ? [] : this.kin(this.state.name).filter(e => e !== this.main && !this.state.others.includes(e)) }
  addAlike = () => { const more = this.alike; if (!more.length) return; this.remember(); this.set({ others: [...this.state.others, ...more], order: 'first', joining: false, hover: null }); this.open('group'); this.play(); this.save() };
  spread = (gap: number) => { this.set({ gap }); this.save() };
  /** Who goes first. It plays again, to show it. */
  sort = (order: Order) => { this.remember(); this.set({ order }); this.replay(); this.save() };
  protected cancelDrag() { const d = this.drag; if (!d) return false; this.drag = null; this.ignoreClick(400); this.state = { ...d.before, landing: false, grip: null }; this.set({}); this.show(); return true }
  escape = () => { const s = this.state; if (this.cancelDrag() || s.mode === 'idle') return; if (s.open) return this.open(null); if (s.mode === 'choosing') { this.set({ mode: 'idle', hover: null }); this.root.classList.remove('picking'); return }
    // Backing out of a new take or start keeps the animation there already is.
    if (s.back) { this.state = s.back; this.set({ note: '' }); this.show(); return } this.close() };
  close = () => { if (this.drag || this.state.mode === 'idle') return; if (this.state.take) this.met(); this.remember(this.state.back ?? this.state); this.shelve(); this.select(null); this.main = null; this.state = { ...EMPTY, version: this.state.version, format: this.state.format }; this.set({}) };
  /** Takes the whole animation away and begins again with the same element. */
  over = () => { const el = this.main; if (!el || this.state.mode !== 'playing') return; this.remember(); const { version, format } = this.state; this.shelf.delete(el); this.select(el); this.state = { ...EMPTY, version, format, mode: 'setting', own: this.ownOf(el), name: this.nameOf(el), home: this.spotOf(el) }; this.set({}); this.show() };
  /** From now on a click chooses what to animate. */
  animate = () => { if (this.state.mode === 'idle') this.set({ mode: 'choosing' }); else if (this.state.mode === 'choosing') this.escape() };
  private snapshot() { const s = this.state; return s.back ?? (s.mode === 'playing' ? { ...s, hover: null, note: '', open: null } : null) }
  // The three steps. Going back to one never loses the animation.
  toStart = () => { const s = this.state; if ((s.mode !== 'playing' && s.mode !== 'ready') || this.drag) return; const back = this.snapshot(); this.remember(); this.set({ mode: 'setting', at: null, note: '', open: null, back }); this.show() };
  toPerform = () => { const s = this.state; if ((s.mode !== 'playing' && s.mode !== 'setting') || this.drag) return; const back = this.snapshot(); this.remember(); this.set({ mode: 'ready', at: null, note: '', open: null, back }); this.show() };
  toAdjust = () => { const s = this.state; if ((s.mode === 'setting' || s.mode === 'ready') && s.back?.take && !this.drag) this.from(s.back, s) };
  /** The same performance from the start that is set now. */
  private from(b: State, undo: State) {
    const s = this.state, id = s.lead, g = b.take!.gain ?? 1, at = (o: Start) => (id === 'move' ? { x: o.x / g, y: o.y / g } : { x: toPull(id, o[id]) / g, y: 0 }), a = at(b.start), to = at(s.start); let { take, reading, poses, baked, hands, steps } = b;
    if ((a.x !== to.x || a.y !== to.y) && !(id !== 'move' && b.baked)) {
      const back = b.take!.back, r = b.take!.samples, end = r[r.length - 1].t, off = b.take!.shift ?? { x: 0, y: 0 }, v = back ? r.map(q => ({ t: end - q.t, x: q.x + off.x, y: q.y + off.y })).reverse() : r, samples = restart(v, a, to, b.take!.entrance && !back ? { x: 0, y: 0 } : v[v.length - 1]); take = back ? { samples, entrance: false, ...(b.take!.gain && { gain: g }) } : { ...b.take!, samples }; reading = understand(take); if (!reading) { this.remember(undo); this.set({ mode: 'ready', at: null, back: b, note: 'From here there is nothing left of your movement. Act it out again.' }); this.show(); return }
      if (LAYERS.some(q => hands[q])) { poses = this.posed(b); ({ baked, hands } = this.plain) } poses = this.moved(b, poses, reading); steps = this.moved(b, steps, reading);
    }
    this.remember(undo); this.set({ mode: 'playing', at: b.at === 0 ? 0 : null, take, reading, poses, baked, hands, steps, pauses: b.pauses && !!reading!.kept, back: null, note: '' }); this.show(); this.save(0);
  }
  choose = (version: VersionId) => { if (this.state.mode !== 'playing' || version === this.state.version) return; this.remember(); this.set({ version }); if (this.state.at !== null) this.look(); this.save() };
  keepPauses = (pauses: boolean) => { if (this.state.mode !== 'playing' || !this.state.reading?.kept || pauses === this.state.pauses) return; this.remember(); this.set({ pauses }); if (this.state.at !== null) this.look(); this.save() };
  later = (sec: number) => { this.set({ delay: Math.round(Math.max(0, sec) * 1000) / 1000 }); this.replay(); this.save() };
  looping = (loop: Loop) => { this.remember(); this.set({ loop, ...(!loop.times && this.ends) }); this.replay(); this.save() };
  /** Plays it again from the start, to show what was changed. */
  private replay() { this.set({ at: null, note: '' }); this.play() }
  /** The whole animation subtler or stronger. Every value changes with it, so what a control shows is what plays. */
  strong = (to: number) => {
    const s = this.state, v = Math.min(3, Math.max(0.1, to)), r = v / s.strength; if (s.mode !== 'playing' || !s.take) return; const bake = LAYERS.some(q => s.hands[q]) ? { poses: this.posed(s), ...this.plain } : null, { whole, ...p } = stronger({ start: s.start, end: s.end, poses: bake?.poses ?? s.poses }, r, s.own);
    const gain = whole.includes(s.lead) ? s.take.gain ?? 1 : (s.take.gain ?? 1) * r, { gain: _, ...hand } = s.take, take = Math.abs(gain - 1) < 1e-9 ? hand : { ...hand, gain }; this.set({ ...bake, ...p, take, reading: understand(take), strength: v }); if (s.at !== null) this.look(); this.save();
  };
  bouncy = (bounce: number) => { this.set({ bounce }); if (this.state.at !== null) this.look(); this.save() };

  protected key = (e: KeyboardEvent) => {
    if (this.on5(e)?.closest('[data-typing]') && !((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !this.on5(e)?.matches('input:not([type=color]):not([type=range])'))) return; // undo works everywhere, except while typing
    if (e.key === 'Alt') { this.root.classList.add('picking'); e.preventDefault(); return }
    const k = e.key.toLowerCase(), s = this.state;
    if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return }
    if (e.metaKey || e.ctrlKey) return; if (this.trying && (k === 'enter' || k === ' ') && this.members.some(q => q.contains(this.on5(e)))) { this.keyed = true; e.preventDefault(); return }
    if (k === 'escape') this.escape(); else if (k === 'enter' && s.mode === 'setting') { if (this.on5(e)?.closest('.dock button')) return; if (s.back) this.toAdjust(); else this.toPerform() } else if (k === ' ' && s.mode === 'playing' && !this.on5(e)?.closest('.dock button, .dock input')) this.toggle(); else if (k === 'backspace' || k === 'delete') this.drop(); else if (k === '1') this.choose('clean'); else if (k === '2') this.choose('close'); else if (k === '3') this.choose('snappy'); else if (k === 'r') this.toPerform(); else if (k === 'p') this.keepPauses(!s.pauses); else return; e.preventDefault();
  };

  /** Plays over and over, with a short rest at each end. While a handle is held it runs at the pace of the hand, and past the end for as long as the hand goes on. */
  /** While its control is open it waits for the real thing, so it can be tried on the page. */
  get trying() { const s = this.state; return s.mode === 'playing' && (s.open === 'when' ? s.trigger !== 'load' || !!s.also : s.open === 'hover' || s.open === 'press') && !this.trial }
  /** `area` notices the mouse. For text that is all of it, and the words follow after their wait. */ private runs = new Map<HTMLElement, { run: Runner; home: Rect; roams: boolean; on: boolean; area: HTMLElement; wait: number }>(); protected mouse: { at: Point; over: Element | null; touch?: boolean } = { at: { x: -1, y: -1 }, over: null }; protected held = false; /** Enter or Space is down. */ protected keyed = false;
  /** A finger is no mouse, and focus from the keyboard counts as one. */
  private hovers(e: HTMLElement, box: boolean, h: Rect) { const { at: m, over, touch } = this.mouse, f = document.activeElement; return (!touch && !over?.closest('[data-tool]') && (e.contains(over) || (box && m.x >= h.x && m.x <= h.x + h.w && m.y >= h.y && m.y <= h.y + h.h))) || (!!f && e.contains(f) && f.matches(':focus-visible')) }
  private presses(e: HTMLElement, was: boolean) { return (this.held && (was || e.contains(this.mouse.over))) || (this.keyed && e.contains(document.activeElement)) }
  /** It came from somewhere, and now it waits out there instead of in its place. */
  get strays() { const s = this.state, p = this.pair().enter; if (!returns(s.trigger)) return false; const a = pose(p, 0), b = pose(p, stop(p)); return Math.hypot(a.x, a.y) > 12 && Math.hypot(b.x, b.y) < 1 }
  /** Opens or closes it. */
  get isOpen() { return this.state.also ? [...this.stages.values()].some(q => q.seen) : [...this.runs.values()].some(q => q.on) }
  flick = () => { const on = !this.isOpen, now = performance.now() / 1000; if (this.state.also) for (const q of this.stages.values()) { q.seen = on; if (on) q.stage.start(now, q.wait); else q.stage.leave(now, q.wait) } else for (const q of this.runs.values()) { q.on = on; if (on) q.run.on(now, q.wait); else q.run.off(now, q.wait) } this.set({}) };
  /** An entrance and more: the same, with both. */
  private stages = new Map<HTMLElement, { stage: Stage; home: Rect; box: boolean; seen: boolean; down: boolean; wait: number }>();
  /** `aimed`: the mouse came onto it while its hover was playing over and over. Then it does the real thing, and waits when the mouse is away, until something is changed or it is played again. */
  private wait5(aimed = false) {
    this.sync(); const { trigger } = this.state, t0 = performance.now() / 1000, whose = (e: HTMLElement) => (this.single(e) ? e : null), fresh = (e: HTMLElement) => { const q = this.pair(whose(e)); return new Stage(q.enter, q.exit, this.also(whose(e)), trigger) }, now5 = () => { const s = this.state; return [this.spec, s.plans, s.gap, s.order, s.leaves, s.also, s.quiet] }, made = now5();
    this.stages = new Map(this.members.map(e => { const stage = fresh(e); return [e, { stage, home: this.spotOf(e), box: boxed(stage.parts, trigger), seen: false, down: false, wait: this.slot(e, 'in') }] })); if (trigger !== 'view') for (const q of this.stages.values()) { q.seen = true; q.stage.start(aimed ? t0 - 1000 : t0, 0.25 + q.wait) }
    const go = () => {
      if (now5().some((q, i) => q !== made[i])) return aimed ? this.play() : this.wait5(); const now = performance.now() / 1000;
      for (const [e, q] of this.stages) {
        if (trigger === 'view') { const h = (q.home = this.spotOf(e)), tall = Math.max(0, Math.min(innerHeight, h.y + h.h) - Math.max(0, h.y)), wide = Math.max(0, Math.min(innerWidth, h.x + h.w) - Math.max(0, h.x)), share = (tall * wide) / (h.w * h.h || 1), seen = q.seen ? share > 0 : share >= 0.3; if (seen !== q.seen) { q.seen = seen; if (seen) q.stage.start(now, q.wait); else q.stage = fresh(e) } }
        q.down = this.presses(e, q.down); q.stage.touch('hover', this.hovers(e, q.box, q.home), now); q.stage.touch('press', q.down, now);
        const spec = q.stage.at(now), who = whose(e), color = colorAt(spec, 0), own = this.ownOf(who ?? this.main!); this.dress(e, { ...pose(spec, 0), ...(q.stage.gone(now) && { opacity: 0 }) }, color, spec.wipe, own); if (e === this.el) { this.place(pose(spec, 0)); const t = q.stage.clock(this.state.part, now) ?? 0; if (aimed) this.time = t; if (this.head) this.mark(t) }
      } this.raf = requestAnimationFrame(go);
    }; cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(go);
  }
  private wait4() {
    if (this.state.also) return this.wait5();
    const { trigger } = this.state; this.sync(); const text = this.pieces.length > 0; this.runs = new Map((text ? this.pieces : this.members).map((e, i) => { const area = text ? this.main! : e, q = this.pair(this.single(area) ? area : null); return [e, { run: new Runner(q.enter, q.exit, trigger), home: this.spotOf(area), roams: !text && roams(q.enter, q.exit), on: false, area, wait: text ? i * this.state.beat : this.slot(e) }] })); const now4 = () => { const s = this.state; return [this.spec, s.plans, s.gap, s.order, s.leaves, s.text, s.beat, this.pieces[0]?.isConnected] }, made = now4(), t0 = performance.now() / 1000;
    if (trigger === 'open') for (const q of this.runs.values()) { q.on = true; q.run.on(t0, 0.25 + q.wait) }
    const go = () => {
      if (now4().some((q, i) => q !== made[i])) return this.wait4(); // it was changed
      const now = performance.now() / 1000; for (const [e, q] of this.runs) {
        if (trigger !== 'open') {
          // What moves away is noticed by the place it left, like in the code.
          if (trigger === 'view') q.home = this.spotOf(q.area); const h = q.home, tall = Math.max(0, Math.min(innerHeight, h.y + h.h) - Math.max(0, h.y)), wide = Math.max(0, Math.min(innerWidth, h.x + h.w) - Math.max(0, h.x)), share = (tall * wide) / (h.w * h.h || 1);
          const on = trigger === 'view' ? (q.on ? share > 0 : share >= 0.3) : trigger === 'press' ? this.presses(q.area, q.on) : this.hovers(q.area, q.roams, h);
          if (on !== q.on) { q.on = on; if (on) q.run.on(now, q.wait); else if (trigger === 'view') q.run = new Runner(q.run.enter, q.run.exit, trigger); else q.run.off(now, q.wait) }
        }
        const who = this.single(q.area) ? q.area : null, plan = this.planFor(who, 'in'), own = this.ownOf(who ?? this.main!), { spec, t } = q.run.at(now), p = { ...pose(spec, t), ...(q.run.gone(now) && { opacity: 0 }) }, color = colorAt(spec, t); if (e === (this.pieces[0] ?? this.el)) { this.dress(e, p, color, plan.wipe, own); this.place(p); if (this.head) this.mark(q.run.state === 'waits' || q.run.state === 'gone' ? 0 : q.run.state === 'back' ? Math.max(0, total(this.spec!) - t) : t) } else this.dress(e, p, color, plan.wipe, own);
      } this.raf = requestAnimationFrame(go);
    }; cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(go);
  }

  /** The mouse is on one of them. */
  private get onOne() { return this.members.some(e => this.hovers(e, false, this.spotOf(e))) }
  private play(from = this.bar.from) {
    if (this.trying) return this.wait4(); this.sync(); cancelAnimationFrame(this.raf); this.time = from; let was = performance.now(), ran = from < 0 ? from : from + this.state.delay + this.slot(this.el!); /* seconds since it started */ let left = false; // after performing on it, the mouse is still there
    const go = (now: number) => {
      const s = this.spec; if (!s) return; if (partOf(this.state.part) === 'hover' && !this.state.quiet.hover && !this.trial && !this.drag) { const on = this.onOne; if (!on) left = true; else if (left) return this.wait5(true) } const d = this.drag?.kind === 'live' ? this.drag : null, T = total(s), b = this.state, step = Math.min(100, now - was) / 1000; was = now;
      const mine = this.slot(this.el!); if (d) { this.time += step * this.pace(b); if (this.time > this.bar.to && !d.track.length) this.time = this.bar.from; ran = mine + (this.time < 0 ? this.time : this.time + b.delay) }
      else { // It begins again when the last one is done. What repeats forever isn't waited for, unless it is the one being changed.
        const rounds = (q: Spec) => (q.loop ? q.loop.times || Infinity : 1), done = (q: Spec, at: number) => at + (q.delay ?? 0) + total(q) * rounds(q), ends = rounds(s) === Infinity ? Infinity : Math.max(...this.cast.map(c => done(c.spec, c.wait)).filter(Number.isFinite)); ran += step; if (ran > ends + this.bar.to - T + 0.2) ran = this.bar.from; const own = ran - mine, over = own - b.delay - T * rounds(s); this.time = own < 0 ? own : over > 0 && round(s, own) === T ? T + over : round(s, own) }
      if (d) { const t = this.time - this.wait(s), q = Math.min(T, Math.max(0, this.time)), p = pose(s, q); const id = d.grip as LayerId; if (d.moved) { const l = d.samples[d.samples.length - 1], v = d.track.length ? d.track[0].v + toValue(id, l.x) - toValue(id, d.samples[0].x) : p[id]; p[id] = id === 'rotate' ? v : Math.max(0, v); d.track.push({ t, v: p[id] }) } this.say(id, p[id]); this.put(p, colorAt(s, q)) } else this.pose(ran - mine, 0, true);
      this.mark(this.time); this.raf = requestAnimationFrame(go);
    }; this.raf = requestAnimationFrame(go);
  }

  private async tell(asked: ReturnType<typeof shelf.look>) { const got = await asked; if (got) { this.saved = got.count; this.last = got.last ?? this.last; this.set({}) } }
  private pack(p: Plan) { return { take: p.take!, start: p.start, end: p.end, poses: p.poses, steps: p.steps, lead: p.lead, version: p.version, pauses: p.pauses, speed: p.speed, ...(p.length !== null && { length: p.length }), ...(p.strength !== 1 && { strength: p.strength }), bounce: p.bounce, fade: p.fade, fadeIn: p.fadeIn, fadeOut: p.fadeOut, baked: p.baked, ...(LAYERS.some(q => p.hands[q]) && { layers: p.hands }), muted: p.muted, ...(p.wipe !== 'right' && { wipe: p.wipe }), ...(p.delay && { delay: p.delay }), ...(p.loop && { loop: p.loop }) } }
  /** What one of them does on its own. */
  private alone(e: HTMLElement): Alone { return Object.fromEntries(PARTS.filter(p => this.own(e, p)).map(p => [p, this.pack(this.planFor(e, p))])) }
  private unpack(t: Packed): Plan | null { const reading = understand(t.take), p = playOf(t); return reading && { take: t.take, reading, start: { ...HOME, ...p.start }, end: { ...EMPTY.end, ...p.end }, poses: p.poses!, steps: p.steps!, lead: p.lead, version: t.version, pauses: !!t.pauses, speed: t.speed, length: t.length ?? null, strength: t.strength ?? 1, bounce: t.bounce, fade: p.fade, fadeIn: p.fadeIn!, fadeOut: p.fadeOut!, baked: p.baked!, hands: p.hands ?? EMPTY.hands, muted: p.hidden, wipe: t.wipe ?? EMPTY.wipe, delay: t.delay ?? 0, loop: t.loop ?? null } }
  private packed(by: By2) { const [on, off] = OF[by]; return { on: this.pack(this.planFor(null, on)), ...(this.own(null, off) && { off: this.pack(this.planFor(null, off)) }) } }
  /** The animation without its elements. */
  private bundle(): Bundle { const s = this.state; return { ...this.pack(this.planFor(null, 'in')), ...(s.leaves && { exit: this.own(null, 'out') ? this.pack(this.planFor(null, 'out')) : true as const }), ...(s.trigger !== 'load' && { trigger: s.trigger, ...(s.given && { given: true }) }), ...(s.also && { also: s.also === 'both' ? { by: 'hover' as const, ...this.packed('hover'), press: this.packed('press') } : { by: s.also, ...this.packed(s.also) } }), ...((s.quiet.hover || s.quiet.press) && { quiet: s.quiet }), ...(s.bare && { bare: true as const }), ...(s.text && { text: s.text, beat: s.beat }), ...(s.chips.length && { chips: s.chips }), ...((s.origin[0] !== 50 || s.origin[1] !== 50) && { origin: s.origin }) } as Bundle }
  /** The other way round. */
  private opened(t: Bundle) { const plan = this.unpack(t), out = t.exit && t.exit !== true ? this.unpack(t.exit) : null, [on, off, down, up] = [t.also, t.also?.press].flatMap(q => [q?.on, q?.off]).map(q => (q ? this.unpack(q) : null)), by = t.also?.by, [a, z] = OF[by ?? 'hover'], kept = ([['out', out], [a, on], [z, off], ['down', down], ['up', up]] as const).flatMap(([part, plan]): Kept[] => (plan ? [{ who: null, part, plan, twin: null }] : [])); const bare = !!t.bare && !!on; if (bare && plan) kept.splice(kept.findIndex(q => q.part === a), 1, { who: null, part: 'in', plan, twin: null }); /* there the hover or the press comes first */ return plan && { ...(bare ? on! : plan), text: t.text ?? null, beat: t.beat ?? EMPTY.beat, trigger: t.trigger ?? 'load' as const, given: !!t.given, leaves: !!t.exit, also: on && by ? (down ? 'both' as const : by) : null, quiet: t.quiet ?? {}, bare, part: bare ? a : 'in' as Part, who: null, twin: null, plans: kept, chips: t.chips ?? [], origin: t.origin ?? EMPTY.origin } }
  protected save(wait = 500) { if (this.trial) return; clearTimeout(this.saver); const go = () => { const s = this.state; if (s.take) void this.tell(shelf.put({ id: s.id, name: s.name, home: this.main && this.main !== this.el ? this.spotOf(this.main) : s.home, ...this.bundle(), ...(this.main && this.single(this.main) && { alone: this.alone(this.main) }), wrong: s.wrong, own: this.main ? this.ownOf(this.main) : s.own, ...(s.others.length && { gap: s.gap, ...(s.order !== 'clicked' && { order: s.order }), others: s.others.map(e => { const r = this.spotOf(e); return { name: this.nameOf(e), home: { x: r.x, y: r.y }, ...(this.single(e) && { alone: this.alone(e) }) } }) }) })) }; if (wait) this.saver = window.setTimeout(go, wait); else go() }
  /** Opens a saved take, from `?take=its-name`. Changing it saves a new one, so the old one stays as it was. */
  load = async (id: string) => {
    const t = await shelf.get<Bundle & { name: string; home: Rect; wrong?: boolean; gap?: number; order?: Order; alone?: Alone; others?: { name: string; home: Point; alone?: Alone }[] }>(id); if (!t) return; const plan = this.opened(t); if (!plan || this.state.mode !== 'idle') return;
    const find = (name: string, at: Point) => { const far = (e: HTMLElement) => { const b = e.getBoundingClientRect(); return Math.hypot(b.x - at.x, b.y - at.y) }; return this.kin(name).sort((a, b) => far(a) - far(b))[0] }, el = find(t.name, t.home); if (!el) return;
    await document.fonts.ready; this.select(el); this.main = el; if (t.own) this.owns.set(el, t.own); const b = el.getBoundingClientRect(), friends = (t.others ?? []).map(o => ({ el: find(o.name, o.home), alone: o.alone })).filter((o, i, a) => o.el && o.el !== el && a.findIndex(q => q.el === o.el) === i), kept = [{ el, alone: t.alone }, ...friends].flatMap(o => PARTS.flatMap((part): Kept[] => { const p = o.alone?.[part] ?? (plan.also === 'press' && partOf(part) === 'press' ? o.alone?.[part === 'down' ? 'on' : 'off'] : undefined) /* how a press was saved before */, mine = p ? this.unpack(p) : null; return mine && !(plan.also === 'press' && partOf(part) === 'hover') ? [{ who: o.el, part, plan: mine, twin: null }] : [] })); this.state = { ...EMPTY, mode: 'playing', name: t.name, home: { x: b.x, y: b.y, w: b.width, h: b.height }, ...plan, plans: [...plan.plans, ...kept], order: t.order ?? 'clicked', wrong: !!t.wrong, own: this.ownOf(el), gap: t.gap ?? EMPTY.gap, others: friends.map(o => o.el), id: `${id.slice(0, 40)}-${Math.random().toString(36).slice(2, 6)}` }; this.set({}); this.show();
  };
  /** Is there something inside that can be picked too? */
  get inner(): boolean { return !!this.el?.querySelector(PIECE) }
  forget = () => { this.last = ''; return this.tell(shelf.clear()) };
}
