// The whole flow: choose something, set the start, perform, adjust. Moves elements directly, so nothing waits for React.
// While performing, whatever is grabbed leads and everything else follows. After that, a pose can be set at any moment.
import { NORMAL, type Point, type Pose, type Sample, type Spec, type Take, type VersionId } from '../engine/types.ts';
import { pose, still, total } from '../engine/play.ts';
import { adjust, understand, type Reading } from '../engine/understand.ts';
import { resample, smooth, STEP } from '../engine/clean.ts';
import { follow, moment, moments, perform, restart, simplify, span, toPull, toValue, TURN, playOf, type Dot, type LayerId, type LayerTake, type Saved, type LeadId, type Start } from '../engine/layers.ts';

export type Mode = 'idle' | 'choosing' | 'setting' | 'ready' | 'acting' | 'playing' | 'live'; // live: a handle is held while it plays
/** A moment of the animation: its start, its end, or a share of the hand's time. */
export type At = number | 'end';
type Rect = { x: number; y: number; w: number; h: number };
export type State = {
  mode: Mode; name: string; home: Rect | null; start: Start; fade: boolean; take: Take | null; lead: LeadId; reading: Reading | null; pauses: boolean;
  version: VersionId; speed: number; bounce: number | null; wrong: boolean; note: string; id: string; hover: { rect: Rect; name: string } | null; landing: boolean;
  end: Record<LayerId, number>; /** From takes made before there were poses: a size or angle recorded on top, and the older fade. */ hands: Record<LayerId, LayerTake | null>; fadeIn: boolean; poses: Dot[]; /** The leading size or angle was turned into poses. */ baked: boolean; muted: Record<LeadId, boolean>; fadeOut: boolean;
  /** Where it is paused, or null while it plays. */ at: At | null;
  /** What the hand is on right now. */ grip: LeadId | null; /** The animation to return to when a change is given up. */ back: State | null;
};
const HOME: Start = { x: 0, y: 0, scale: 1, rotate: 0 }, FIRM = 8; // px or units: less than this is no real distance to the start
const SMALL = 48; // px: the handles stay this far apart, however small the element gets
const EMPTY: State = { mode: 'idle', name: '', home: null, start: HOME, fade: false, take: null, lead: 'move', reading: null, pauses: false, version: 'clean', speed: 1, bounce: null, wrong: false, note: '', id: '', hover: null, landing: false, end: { scale: 1, rotate: 0 }, hands: { scale: null, rotate: null }, fadeIn: false, poses: [], baked: false, muted: { move: false, scale: false, rotate: false }, fadeOut: false, at: null, grip: null, back: null };
const PIECE = '[data-piece]', IDS = ['scale', 'rotate'] as const;
/** The poses without one size or angle, everywhere or only where asked. */
const without = (poses: Dot[], id: LayerId, where: (q: Dot) => boolean = () => true): Dot[] => poses.map(q => (where(q) ? { ...q, [id]: undefined } : q)).filter(q => q.scale !== undefined || q.rotate !== undefined);
type Drag = { id: number; from: Point; grip: LeadId; /** Setting the start, acting, setting a pose, or changing one part while it plays. */ kind: 'set' | 'act' | 'pose' | 'live'; at: (x: number, y: number) => Point; samples: Sample[]; before: State; moved: boolean; way: number; /** Live: what the hand did, and when. */ track: { t: number; v: number }[] };

export class Session {
  state = EMPTY; saved = 0; trail: SVGPolylineElement | null = null; /** Follows time on the play bar. */ head: HTMLElement | null = null; /** Shows the value next to the hand. */ meter: HTMLElement | null = null; /** The outline with the handles. */ frame: HTMLElement | null = null;
  private el: HTMLElement | null = null; private past: { s: State; el: HTMLElement | null }[] = []; private future: { s: State; el: HTMLElement | null }[] = [];
  private subs = new Set<() => void>(); private raf = 0; /** Seconds into the animation. Below zero and past the end it rests. */ private time = 0; private drag: Drag | null = null;
  private offs: (() => void)[] = []; private saver = 0;

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } };
  get = () => this.state;
  private set(p: Partial<State>) { this.state = { ...this.state, ...p }; this.subs.forEach(f => f()) }
  private made: { key: unknown[]; spec: Spec | null } | null = null;
  get spec(): Spec | null { const s = this.state, key = [s.reading, s.start, s.end, s.hands, s.fadeIn, s.poses, s.baked, s.lead, s.version, s.speed, s.bounce, s.pauses, s.muted, s.fade, s.fadeOut]; if (!this.made?.key.every((q, i) => q === key[i])) this.made = { key, spec: this.build(s) }; return this.made!.spec }
  private keeps(s: State) { return s.pauses && !!s.reading?.kept }
  /** The performance alone, after the sliders. When size or rotation leads, it is in `x`. */
  private lead(s: State): Spec { const g = s.reading!; return adjust((this.keeps(s) ? g.kept! : g.joined)[s.version], s.speed, s.bounce) }
  get base() { return this.lead(this.state) }
  private build(s: State): Spec | null { return s.reading && perform(this.lead(s), s.reading.clock, this.keeps(s), s.version !== 'close', { start: s.start, end: s.end, poses: s.poses, baked: s.baked, lead: s.lead, fade: s.fade, fadeIn: s.fadeIn, fadeOut: s.fadeOut, hands: s.hands, hidden: s.muted }) }

  /** The poses there are. A size or angle that led the performance shows its own turning points, which become poses once one is changed. */
  private posed(s: State): Dot[] {
    const own = (['scale', 'rotate'] as const).filter(id => (id === s.lead ? !s.baked : s.hands[id])); if (!own.length || !s.reading) return s.poses; const spec = this.build({ ...s, muted: EMPTY.muted })!, T = total(spec), n = 300;
    return own.reduce((dots, id) => {
      const part = spec[id]; if (!part) return dots; const v = Array.from({ length: n + 1 }, (_, i) => pose(spec, (i / n) * T)[id]), pick = part.track.kind === 'keys' ? part.track.times.slice(1, -1).map(u => ((part.delay + u * part.duration) * n) / T) : simplify(v, Math.max(id === 'scale' ? 0.02 : 1.5, (Math.max(...v) - Math.min(...v)) * 0.04)).slice(1, -1);
      return pick.reduce((all, i) => this.join(all, { t: moment(s.reading!.clock, this.keeps(s), ((i / n) * T) / this.lead(s).duration), [id]: this.neat(id, v[Math.round(i)]) }), dots);
    }, s.poses);
  }
  /** From here on it is made of poses only. */
  private get plain() { return { baked: true, hands: EMPTY.hands } }
  private neat(id: LayerId, v: number) { return id === 'scale' ? Math.round(v * 100) / 100 : Math.round(v) + 0 }
  /** Adds a pose, or completes the one at that same moment. */
  private join(all: Dot[], d: Dot): Dot[] { const i = all.findIndex(q => Math.abs(q.t - d.t) < 0.004); return i < 0 ? [...all, d].sort((a, b) => a.t - b.t) : all.map((q, k) => (k === i ? { ...q, ...d, t: q.t } : q)) }
  private dotted: { spec: Spec | null; poses: Dot[]; dots: { u: number; at: At }[] } | null = null;
  /** Every pose with its place on the play bar. */
  get dots(): { u: number; at: At }[] {
    const s = this.state, spec = this.spec; if (!spec) return []; if (this.dotted?.spec === spec) return this.dotted.dots; const poses = this.posed(s), T = total(spec), d = this.base.duration, dots = [{ u: 0, at: 0 as At }, ...moments(s.reading!.clock, this.kept, poses).map((u, i) => ({ u: (u * d) / T, at: poses[i].t as At })), { u: 1, at: 'end' as At }];
    this.dotted = { spec, poses, dots }; return dots;
  }
  /** Seconds, for a moment. */
  private when(at: At) { const T = total(this.spec!), dot = this.dots.find(q => q.at === at); return Math.min(T, dot ? dot.u * T : moments(this.state.reading!.clock, this.kept, [{ t: at as number }])[0] * this.base.duration) }
  get kept() { return this.keeps(this.state) }

  attach() {
    const on = <K extends keyof WindowEventMap>(k: K, f: (e: WindowEventMap[K]) => void, o: AddEventListenerOptions = { capture: true }) => { window.addEventListener(k, f, o); this.offs.push(() => window.removeEventListener(k, f, o)) };
    on('pointerdown', this.down); on('pointerup', this.up); on('pointercancel', () => this.cancelDrag());
    // Raw updates arrive as often as the mouse reports, not once per frame.
    if ('onpointerrawupdate' in window) on('pointerrawupdate' as 'pointermove', this.sample, { capture: true, passive: true });
    on('pointermove', e => { if (!('onpointerrawupdate' in window)) this.sample(e); this.move(e) });
    on('click', e => { if (this.swallow) { e.preventDefault(); e.stopPropagation(); this.swallow = false } }); on('dragstart', e => e.preventDefault());
    on('dblclick', this.deeper); on('keydown', this.key); on('keyup', e => { if (e.key === 'Alt') { document.documentElement.classList.remove('picking'); if (this.state.hover) this.set({ hover: null }) } });
    on('blur', e => { if (e.target !== window) return; document.documentElement.classList.remove('picking'); this.cancelDrag(); if (this.state.hover) this.set({ hover: null }) }); on('resize', () => this.measure());
    void this.api('GET'); const id = new URLSearchParams(location.search).get('take'); if (id) void this.load(id);
    return () => { this.offs.forEach(f => f()); this.offs = []; cancelAnimationFrame(this.raf); this.put(null) };
  }
  private swallow = false; private calm = 0;
  /** The click that follows a drag isn't meant for the page. */
  private ignoreClick(ms: number) { this.swallow = true; clearTimeout(this.calm); this.calm = window.setTimeout(() => { this.swallow = false }, ms) }
  private put(p: (Point & Partial<Pose>) | null) {
    if (!this.el) return; const s = this.el.style, q = { ...NORMAL, ...p }; s.translate = q.x || q.y ? `${q.x}px ${q.y}px` : ''; s.scale = q.scale === 1 ? '' : String(q.scale); s.rotate = q.rotate ? `${q.rotate}deg` : ''; s.opacity = q.opacity === 1 ? '' : String(q.opacity); this.place(q);
  }
  /** Keeps the handles on the element. */
  private place(p: Pose) {
    const h = this.state.home, f = this.frame; if (!h || !f) return; const w = Math.max(SMALL, h.w * p.scale), v = Math.max(SMALL, h.h * p.scale), cx = h.x + h.w / 2 + p.x, cy = h.y + h.h / 2 + p.y, a = (p.rotate * Math.PI) / 180;
    f.style.width = `${w}px`; f.style.height = `${v}px`; f.style.transform = `translate(${cx - w / 2}px, ${cy - v / 2}px) rotate(${p.rotate}deg)`; if (!this.drag) f.classList.toggle('flip', cy - Math.cos(a) * (v / 2 + 60) < 8);
  }
  /** After React has drawn a new step, everything goes back to where it belongs. */
  settle = () => { const s = this.state; if (this.drag) return; if (s.mode === 'playing' && s.at !== null) this.look(); else if (s.mode === 'setting' || s.mode === 'ready') this.place({ ...NORMAL, ...s.start }) };
  /** Paused: shows that moment. Something faded out stays faintly visible, so it can be grabbed. */
  private look() { const t = this.when(this.state.at!), p = pose(this.spec!, t); this.time = t; this.put({ ...p, opacity: Math.max(0.35, p.opacity) }); this.mark(t) }
  private mark(t: number) { if (this.head) { const T = total(this.spec!); this.head.style.left = `${(Math.min(T, Math.max(0, t)) / T) * 100}%` } }
  private measure() { if (!this.el || this.drag) return; const s = this.el.style, was = [s.translate, s.scale, s.rotate]; s.translate = s.scale = s.rotate = ''; const r = this.el.getBoundingClientRect(); [s.translate, s.scale, s.rotate] = was; this.set({ home: { x: r.x, y: r.y, w: r.width, h: r.height } }) }
  /** The whole thing first. Inside what is selected already, one level deeper each time. */
  private piece(t: EventTarget | null) {
    if (!(t instanceof Element) || t.closest('[data-tool]')) return null; const all: HTMLElement[] = []; for (let e = t.closest<HTMLElement>(PIECE); e; e = e.parentElement?.closest<HTMLElement>(PIECE) ?? null) all.unshift(e);
    const i = this.el && this.state.mode !== 'idle' ? all.indexOf(this.el) : -1; return all[Math.min(all.length - 1, i + 1)] ?? null;
  }
  private inside(e: Point, p: Point & { scale: number; rotate: number }) { const h = this.state.home; if (!h) return false; const a = (-p.rotate * Math.PI) / 180, x = e.x - h.x - h.w / 2 - p.x, y = e.y - h.y - h.h / 2 - p.y; return Math.abs(x * Math.cos(a) - y * Math.sin(a)) <= Math.max(SMALL, h.w * p.scale) / 2 && Math.abs(x * Math.sin(a) + y * Math.cos(a)) <= Math.max(SMALL, h.h * p.scale) / 2 }

  /** The start is off the page, so there is nothing to grab there. */
  get away() { const h = this.state.home, o = this.state.start; if (!h) return false; const w = Math.min(innerWidth, h.x + o.x + h.w) - Math.max(0, h.x + o.x), v = Math.min(innerHeight, h.y + o.y + h.h) - Math.max(0, h.y + o.y); return w < 24 || v < 24 }

  private remember(s = this.state) { this.past.push({ s: { ...s, hover: null, landing: false, grip: null, mode: s.mode === 'choosing' ? 'idle' : s.mode }, el: this.el }); if (this.past.length > 100) this.past.shift(); this.future = [] }
  get canUndo() { return this.past.length > 0 }
  private restore(from: typeof this.past, to: typeof this.past) {
    if (this.cancelDrag()) return; const b = from.pop(); if (!b) return; to.push({ s: this.state, el: this.el }); if (b.el !== this.el) this.select(b.el); this.state = b.s; this.set({}); this.show(); if (b.s.mode === 'playing') this.save();
  }
  undo = () => this.restore(this.past, this.future);
  redo = () => this.restore(this.future, this.past);
  private select(el: HTMLElement | null) { cancelAnimationFrame(this.raf); this.put(null); this.el?.classList.remove('syz-live'); this.el = el; el?.classList.add('syz-live') }
  /** Puts the element where the current step wants it. A start that fades in stays faintly visible while it waits. */
  private show() { cancelAnimationFrame(this.raf); const s = this.state, m = s.mode; if (m === 'playing') { if (s.at === null) this.play(); else this.look() } else this.put(m === 'ready' || m === 'setting' ? this.waiting() : null) }
  private waiting() { const s = this.state; return { ...s.start, opacity: s.fade ? 0.4 : 1 } }

  private pick(el: HTMLElement) {
    this.remember(); const version = this.state.version; this.select(el); document.documentElement.classList.remove('picking'); const r = el.getBoundingClientRect();
    this.state = { ...EMPTY, version, mode: 'setting', name: el.dataset.piece!, home: { x: r.x, y: r.y, w: r.width, h: r.height } }; this.set({}); this.show();
  }

  /** A double click selects what is inside. */
  private deeper = (e: MouseEvent) => { if (this.state.mode !== 'setting' || !this.el?.contains(e.target as Node)) return; e.preventDefault(); const el = this.piece(e.target); if (el && el !== this.el) this.pick(el) };

  /** Turns pointer positions into what the grip changes: an offset, a size (both as units from normal) or an angle. The pointer stays on the handle. */
  private reader(grip: LeadId, handle: string, from: Point, p: Start): Drag['at'] {
    if (grip === 'move') return (x, y) => ({ x: p.x + x - from.x, y: p.y + y - from.y });
    const h = this.state.home!, c = { x: h.x + h.w / 2 + p.x, y: h.y + h.h / 2 + p.y };
    if (grip === 'scale') { const half = Math.hypot(h.w, h.h) / 2, a = Math.atan2(handle[0] === 'n' ? -h.h : h.h, handle[1] === 'w' ? -h.w : h.w) + (p.rotate * Math.PI) / 180, u = { x: Math.cos(a), y: Math.sin(a) };
      // The handles of something tiny sit a little outside it. Pulling still reaches the real corner at full size.
      const out = (from.x - c.x) * u.x + (from.y - c.y) * u.y, tiny = p.scale < 0.9 && Math.min(h.w, h.h) * p.scale < SMALL && out > p.scale * half && half - out > 20, per = tiny ? (1 - p.scale) / (half - out) : 1 / half;
      return (x, y) => ({ x: toPull('scale', Math.max(0, p.scale + ((x - from.x) * u.x + (y - from.y) * u.y) * per)), y: 0 }) }
    const angle = (x: number, y: number) => (Math.atan2(y - c.y, x - c.x) * 180) / Math.PI; let was = angle(from.x, from.y), sum = p.rotate; return (x, y) => { const a = angle(x, y); let d = a - was; d -= Math.round(d / 360) * 360; was = a; sum += d; return { x: toPull('rotate', sum), y: 0 } };
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0 || this.drag) return; const t = e.target instanceof Element ? e.target : null, handle = t?.closest<HTMLElement>('[data-handle]')?.dataset.handle; if (!handle && t?.closest('[data-tool]')) return;
    const p = { x: e.clientX, y: e.clientY }, hit = this.piece(t); let s = this.state; const grip: LeadId = handle ? (handle === 'turn' ? 'rotate' : 'scale') : 'move';
    if (!handle) {
      const choosing = e.altKey || s.mode === 'choosing', onIt = !!this.el && !!t && this.el.contains(t);
      if (choosing && hit && hit !== this.el) { this.pick(hit); s = this.state } else if (s.mode === 'choosing') { e.preventDefault(); e.stopPropagation(); this.ignoreClick(400); return }
      else if (!this.el || !(onIt || ((s.mode === 'setting' || s.mode === 'ready') && this.inside(p, s.start)) || (s.mode === 'ready' && this.away))) return;
    }
    e.preventDefault(); e.stopPropagation(); clearTimeout(this.calm); this.swallow = true; const adjusting = s.mode === 'playing', starting = adjusting && s.at === 0;
    if (adjusting && grip === 'move' && !starting) { this.ignoreClick(400); this.set({ note: s.at === null ? '' : 'Only size and angle change here. To move it differently, go back to Perform.' }); return }
    const kind: Drag['kind'] = s.mode === 'setting' || (starting && grip === 'move') ? 'set' : !adjusting ? 'act' : s.at === null ? 'live' : 'pose';
    if (kind !== 'live') cancelAnimationFrame(this.raf); const now: Start = adjusting ? pose(this.spec!, Math.min(total(this.spec!), Math.max(0, this.time))) : s.start, at = this.reader(grip, handle ?? '', p, now), first = at(p.x, p.y);
    try { (t as HTMLElement).setPointerCapture(e.pointerId) } catch { /* not needed for mice */ }
    this.drag = { id: e.pointerId, from: p, grip, kind, at, samples: [{ t: e.timeStamp, ...first }], before: s, moved: false, way: 0, track: [] };
    this.trail?.setAttribute('points', ''); this.point(e); if (kind === 'act') this.put(this.waiting()); if (grip !== 'move') this.say(grip, now[grip]); this.set({ ...(kind === 'live' && { mode: 'live' as Mode }), hover: null, note: '', grip });
  };

  private sample = (e: PointerEvent) => {
    const d = this.drag; if (!d || d.id !== e.pointerId) return; const all = e.getCoalescedEvents?.() ?? [];
    for (const q of all.length ? all : [e]) { const l = d.samples[d.samples.length - 1]; if (q.timeStamp < l.t) continue; const v = d.at(q.clientX, q.clientY); d.way += Math.hypot(v.x - l.x, v.y - l.y); d.samples.push({ t: q.timeStamp, ...v }) }
  };

  /** How much of the way to its normal place, size or angle is left. A performance that starts there has no way to go, so then it is the travelling that counts. */
  private ahead(d: Drag, v: Point) { const o = this.state.start, a = d.grip === 'move' ? o : { x: toPull(d.grip, o[d.grip]), y: 0 }, n = a.x * a.x + a.y * a.y; return n > 144 ? (v.x * a.x + v.y * a.y) / n : Math.exp(-d.way / 90) }
  /** The whole element while one thing is being acted out: what is grabbed leads, the rest follows. */
  private live(d: Drag): Pose {
    const s = this.state, o = s.start, v = d.samples[d.samples.length - 1], q = this.ahead(d, v), p: Pose = { x: o.x * q, y: o.y * q, scale: Math.max(0, follow('scale', o.scale, q, s.end.scale)), rotate: follow('rotate', o.rotate, q, s.end.rotate), opacity: s.fade ? Math.min(1, Math.max(0, 1 - q)) : 1 };
    if (d.grip === 'move') { p.x = v.x; p.y = v.y } else p[d.grip] = toValue(d.grip, v.x); return p;
  }
  private point(e: PointerEvent) { if (this.meter) this.meter.style.translate = `${e.clientX + 20}px ${e.clientY - 34}px` }
  private say(id: LayerId, v: number) { if (this.meter) this.meter.textContent = id === 'scale' ? `${Math.round(v * 100)}%` : `${Math.round(v)}°` }

  private move = (e: PointerEvent) => {
    this.point(e); const d = this.drag, s = this.state, p = { x: e.clientX, y: e.clientY };
    if (d && d.id === e.pointerId) {
      if (!d.moved) { if (Math.hypot(p.x - d.from.x, p.y - d.from.y) <= 3) return; d.moved = true; if (d.kind === 'act') this.set({ mode: 'acting' }) }
      if (d.kind === 'live') return; const v = d.samples[d.samples.length - 1];
      if (d.kind === 'pose') { const id = d.grip as LayerId, q = toValue(id, v.x), n = NORMAL[id], to = e.shiftKey && id === 'rotate' ? Math.round(q / 15) * 15 + 0 : Math.abs(q - n) <= (id === 'scale' ? 0.015 : 2) ? n : this.neat(id, q); this.set(this.posing(d.before, id, to)); this.look(); this.say(id, to); return }
      if (d.kind === 'set') {
        // Close to its normal place, size or angle it snaps there.
        const o = { ...s.start }, near = (q: number, by: number) => (Math.abs(q) <= by ? 0 : Math.round(q)); if (d.grip === 'move') { o.x = near(v.x, 6); o.y = near(v.y, 6) } else if (d.grip === 'scale') { const q = Math.round(toValue('scale', v.x) * 100) / 100; o.scale = Math.abs(q - 1) <= 0.025 ? 1 : q } else { const q = toValue('rotate', v.x); o.rotate = e.shiftKey ? Math.round(q / 15) * 15 + 0 : near(q, 2.5) }
        this.set({ start: o }); this.put(this.waiting()); if (d.grip !== 'move') this.say(d.grip, o[d.grip]); return;
      }
      const near = d.grip === 'move' ? this.lands(d.samples) : this.back(d.grip, d.samples) !== null; if (near !== s.landing) this.set({ landing: near }); this.put(this.live(d));
      if (d.grip === 'move') { const h = s.home!; this.trail?.setAttribute('points', d.samples.map(q => `${(h.x + h.w / 2 + q.x).toFixed(1)},${(h.y + h.h / 2 + q.y).toFixed(1)}`).join(' ')) } else this.say(d.grip, toValue(d.grip, v.x));
      return;
    }
    const choosing = e.altKey || s.mode === 'choosing'; document.documentElement.classList.toggle('picking', choosing);
    if (choosing) { const el = this.piece(e.target), r = el?.getBoundingClientRect(); if (el && r && el !== this.el) { this.set({ hover: { name: el.dataset.piece!, rect: { x: r.x, y: r.y, w: r.width, h: r.height } } }); return } }
    if (s.hover) this.set({ hover: null });
  };

  /** Close enough to its normal place to mean "ends there". */
  private lands(v: Sample[]) { const e = v[v.length - 1]; let reach = 0; for (const q of v) reach = Math.max(reach, Math.hypot(q.x, q.y)); return Math.hypot(e.x, e.y) <= Math.min(44, Math.max(10, reach * 0.2)) }
  /** The same for size and angle, where a full turn counts too. A handle is hard to bring back exactly, so this is generous. Gives where it lands, in units. */
  private back(id: LayerId, v: Sample[]): number | null { const e = v[v.length - 1].x, goal = id === 'rotate' ? Math.round(e / TURN) * TURN : 0; let reach = 0; for (const q of v) reach = Math.max(reach, Math.abs(q.x - goal)); return Math.abs(e - goal) <= Math.min(30, reach * 0.35) ? goal : null }

  private up = (e: PointerEvent) => {
    const d = this.drag; if (!d || d.id !== e.pointerId) return; e.stopPropagation(); this.ignoreClick(60); this.sample(e); const l = d.samples[d.samples.length - 1]; if (e.timeStamp > l.t) d.samples.push({ t: e.timeStamp, x: l.x, y: l.y });
    this.drag = null;
    if (d.kind === 'live') return this.keep(d);
    if (d.kind === 'pose') { if (d.moved) { this.remember(d.before); this.save() } this.set({ grip: null }); this.show(); return }
    if (d.kind === 'set') { if (d.before.mode === 'playing') { this.set({ grip: null }); if (d.moved) this.from(d.before, d.before); else this.show(); return } if (d.moved) this.remember(d.before); this.set({ grip: null }); this.show(); return }
    if (!d.moved) { this.state = { ...d.before, note: '' }; this.set({}); this.show(); return }
    let samples = d.samples, end = d.grip === 'move' ? this.lands(samples) : this.back(d.grip, samples) !== null; if (d.grip === 'rotate') { const g = this.back('rotate', samples); if (g) { samples = samples.map(q => ({ ...q, x: q.x - g })); end = true } } // after whole turns it is straight again
    this.finish(d.before, d.grip, { samples, entrance: end }, samples === d.samples ? d.before.start : { ...d.before.start, rotate: toValue('rotate', samples[0].x) });
  };
  /** Takes over a new performance. The poses move along to the same share of it. */
  private finish(before: State, lead: LeadId, take: Take, start: Start) {
    const reading = understand(take); if (!reading) { this.state = { ...before, landing: false, grip: null, note: 'That was too small to read. Move it a little further.' }; this.set({}); this.show(); return }
    const old = before.back ?? before; let poses = this.moved(old, this.posed(old), reading); const end = { ...before.end };
    if (lead !== 'move') { poses = without(poses, lead); end[lead] = take.entrance ? NORMAL[lead] : this.neat(lead, toValue(lead, take.samples[take.samples.length - 1].x)) }
    this.remember(before); const now = new Date();
    this.set({ mode: 'playing', at: null, take, lead, start, end, reading, poses, baked: false, hands: EMPTY.hands, muted: { ...before.muted, [lead]: false }, pauses: false, speed: 1, bounce: null, wrong: false, note: '', landing: false, grip: null, back: null, id: `${now.toISOString().replace(/[^\dT]/g, '').slice(0, 15)}-${Math.random().toString(36).slice(2, 6)}` }); this.play(); this.save(0);
  }
  /** Poses on another reading, at the same share of what was on screen. */
  private moved(s: State, poses: Dot[], to: Reading): Dot[] { if (!s.reading) return []; const u = moments(s.reading.clock, this.keeps(s), poses); return poses.map((q, i) => ({ ...q, t: moment(to.clock, false, u[i]) })) }

  // Poses.
  /** The state with one size or angle set at the moment it is paused on. */
  private posing(s: State, id: LayerId, v: number): Partial<State> {
    const bake = (id === s.lead && !s.baked) || s.hands[id] ? { poses: this.posed(s), ...this.plain } : { poses: s.poses }, start = s.start, old = s.reading!;
    if (s.at === 0) return { ...bake, start: { ...start, [id]: v }, reading: old }; if (s.at === 'end') return { ...bake, end: { ...s.end, [id]: v } }; return { ...bake, poses: this.join(bake.poses, { t: s.at as number, [id]: v }) };
  }
  /** The pose it is paused on, if any. */
  get on(): At | null { const at = this.state.at; return at !== null && this.dots.some(q => q.at === at) ? at : null }
  /** Pauses at a place on the play bar, from 0 to 1. Close to a pose it goes there exactly. */
  scrub = (u: number, reach = 0.012) => { if (this.state.mode !== 'playing') return; const near = this.dots.reduce((a, b) => (Math.abs(b.u - u) < Math.abs(a.u - u) ? b : a)); this.goTo(Math.abs(near.u - u) <= reach ? near.at : Math.min(4, moment(this.state.reading!.clock, this.kept, (u * total(this.spec!)) / this.base.duration))) };
  goTo = (at: At) => { if (this.state.mode !== 'playing') return; cancelAnimationFrame(this.raf); this.set({ at, note: '' }); this.look() };
  /** Where it is on the play bar, from 0 to 1. */
  get progress() { const T = total(this.spec!); return Math.min(T, Math.max(0, this.time)) / T }
  toggle = () => { const s = this.state; if (s.mode !== 'playing') return; if (s.at === null) { this.scrub(this.progress) } else { const t = this.when(s.at), from = t >= total(this.spec!) - 0.01 ? -0.2 : t; this.set({ at: null, note: '' }); this.play(from) } };
  /** Moves the pose it is paused on to another place on the bar, between its neighbours. */
  shift = (u: number) => {
    const s = this.state, at = s.at; if (typeof at !== 'number' || at === 0) return; const dots = this.dots, i = dots.findIndex(q => q.at === at); if (i < 1) return; const T = total(this.spec!), lo = dots[i - 1].u + 0.02, hi = i === dots.length - 2 ? 0.98 : dots[i + 1].u - 0.02; if (lo > hi) return;
    const t = moment(s.reading!.clock, this.kept, (Math.min(hi, Math.max(lo, u)) * T) / this.base.duration), poses = this.posed(s).map(q => (q.t === at ? { ...q, t } : q)).sort((a, b) => a.t - b.t); this.set({ poses, ...this.plain, at: t }); this.look();
  };
  /** One undo step for everything until the hand lets go. */
  hold = () => this.remember();
  letGo = () => this.save();
  drop = () => { const s = this.state, at = this.on; if (s.mode !== 'playing' || typeof at !== 'number' || at === 0) return; this.remember(); this.set({ poses: this.posed(s).filter(q => q.t !== at), ...this.plain }); this.look(); this.save() };
  /** How fast it plays while the hand performs along, compared to the preview. */
  private pace(s: State) { return Math.min(1, (this.lead(s).duration * 1000) / Math.max(1200, span(s.reading!.clock, this.keeps(s)))) }
  /** What the hand did while it played, as poses. Before and after that, everything stays as it was. */
  private keep(d: Drag) {
    const s = d.before, id = d.grip as LayerId, v = d.track, c = s.reading!.clock, stay = (note = '') => { this.state = { ...s, note }; this.set({}); this.play(Math.min(this.time, total(this.spec!))) }; if (!d.moved || v.length < 3) return stay('Keep hold of it while it plays, and move it when you want something to happen.');
    let to = v.length - 1; while (to > 1 && Math.abs(v[to - 1].v - v[to].v) < 1e-6) to--; const cut = v.slice(0, to + 1), t0 = cut[0].t, k = this.pace(s) / 1000, lim = id === 'scale' ? 0.03 : 2, x = smooth(resample(cut.map(q => ({ t: (q.t - t0) / k, x: q.v, y: 0 }))).x, 24), wide = Math.max(...x) - Math.min(...x); if (x.length < 3 || wide < lim) return stay('That was too small to read. Move it a little further.');
    const spec = this.build(s)!, T = total(spec), d0 = this.lead(s).duration, was = (t: number) => pose(spec, Math.min(t, T))[id], last = t0 + (x.length - 1) * STEP * k, home = was(last), e = x.length - 1; if (Math.abs(x[e] - home) <= Math.min(id === 'scale' ? 0.12 : 9, wide * 0.3)) for (let i = 0; i <= e; i++) x[i] += (home - x[e]) * (i / e) ** 4; // about back: exactly back
    const at = (t: number) => moment(c, this.keeps(s), t / d0), from = at(t0), till = at(last), all = id === s.lead || s.hands.scale || s.hands.rotate, rest = without(this.posed(all ? s : { ...s, baked: true }), id, q => q.t >= from && q.t <= till);
    let poses = rest; for (const i of simplify(x, Math.max(lim, wide * 0.1))) { const t = t0 + i * STEP * k; if (t > T * 0.012) poses = this.join(poses, { t: at(t), [id]: this.neat(id, x[i]) }) }
    this.remember(s); this.state = { ...s, mode: 'playing', grip: null, landing: false, note: '', poses, ...(all && this.plain), muted: { ...s.muted, [id]: false } }; this.set({}); this.play(Math.min(this.time, total(this.spec!))); this.save(0);
  }

  private edit(p: Partial<State>) { if (this.state.mode !== 'playing') return; this.remember(); this.set({ note: '', ...p }); this.save() }
  mute = (id: LeadId) => this.edit({ muted: { ...this.state.muted, [id]: !this.state.muted[id] } });
  setFade = () => { const s = this.state; this.edit({ fade: !(s.fade || s.fadeIn), fadeIn: false }) };
  fadeOut = () => this.edit({ fadeOut: !this.state.fadeOut });

  private cancelDrag() { const d = this.drag; if (!d) return false; this.drag = null; this.ignoreClick(400); this.state = { ...d.before, landing: false, grip: null }; this.set({}); this.show(); return true }
  escape = () => { const s = this.state; if (this.cancelDrag() || s.mode === 'idle') return; if (s.mode === 'choosing') { this.set({ mode: 'idle', hover: null }); document.documentElement.classList.remove('picking'); return }
    // Backing out of a new take or start keeps the animation there already is.
    if (s.back) { this.state = s.back; this.set({ note: '' }); this.show(); return } this.close() };
  close = () => { if (this.drag || this.state.mode === 'idle') return; this.remember(this.state.back ?? this.state); this.select(null); this.state = { ...EMPTY, version: this.state.version }; this.set({}) };
  /** From now on a click chooses what to animate. */
  animate = () => { if (this.state.mode === 'idle') this.set({ mode: 'choosing' }); else if (this.state.mode === 'choosing') this.escape() };
  private snapshot() { const s = this.state; return s.back ?? (s.mode === 'playing' ? { ...s, hover: null, note: '' } : null) }
  // The three steps. Going back to one never loses the animation.
  toStart = () => { const s = this.state; if ((s.mode !== 'playing' && s.mode !== 'ready') || this.drag) return; const back = this.snapshot(); this.remember(); this.set({ mode: 'setting', at: null, note: '', back }); this.show() };
  toPerform = () => { const s = this.state; if ((s.mode !== 'playing' && s.mode !== 'setting') || this.drag) return; const back = this.snapshot(); this.remember(); this.set({ mode: 'ready', at: null, note: '', back }); this.show() };
  toAdjust = () => { const s = this.state; if ((s.mode === 'setting' || s.mode === 'ready') && s.back?.take && !this.drag) this.from(s.back, s) };
  /** The same performance from the start that is set now. */
  private from(b: State, undo: State) {
    const s = this.state, id = s.lead, at = (o: Start) => (id === 'move' ? { x: o.x, y: o.y } : { x: toPull(id, o[id]), y: 0 }), a = at(b.start), to = at(s.start); let { take, reading, poses, baked, hands } = b;
    if ((a.x !== to.x || a.y !== to.y) && !(id !== 'move' && b.baked)) {
      const v = b.take!.samples, samples = restart(v, a, to, b.take!.entrance ? { x: 0, y: 0 } : v[v.length - 1]); take = { ...b.take!, samples }; reading = understand(take); if (!reading) { this.remember(undo); this.set({ mode: 'ready', at: null, back: b, note: 'From here there is nothing left of your movement. Act it out again.' }); this.show(); return }
      if (hands.scale || hands.rotate) { poses = this.posed(b); ({ baked, hands } = this.plain) } poses = this.moved(b, poses, reading);
    }
    this.remember(undo); this.set({ mode: 'playing', at: b.at === 0 ? 0 : null, take, reading, poses, baked, hands, pauses: b.pauses && !!reading!.kept, back: null, note: '' }); this.show(); this.save(0);
  }
  choose = (version: VersionId) => { if (this.state.mode !== 'playing' || version === this.state.version) return; this.remember(); this.set({ version, bounce: null, speed: 1 }); this.save() };
  keepPauses = (pauses: boolean) => { if (this.state.mode !== 'playing' || !this.state.reading?.kept || pauses === this.state.pauses) return; this.remember(); this.set({ pauses }); this.save() };
  tune = (p: { speed?: number; bounce?: number }) => { this.set(p); this.save() };
  wrong = () => { this.set({ wrong: !this.state.wrong }); this.save(0) };

  private key = (e: KeyboardEvent) => {
    if (e.key === 'Alt') { document.documentElement.classList.add('picking'); e.preventDefault(); return }
    const k = e.key.toLowerCase(), s = this.state;
    if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return }
    if (e.metaKey || e.ctrlKey) return;
    if (k === 'escape') this.escape(); else if (k === 'enter' && s.mode === 'setting') { if ((e.target as Element).closest?.('.dock button')) return; if (s.back) this.toAdjust(); else this.toPerform() } else if (k === ' ' && s.mode === 'playing' && !(e.target as Element).closest?.('.dock button, .dock input')) this.toggle(); else if (k === 'backspace' || k === 'delete') this.drop(); else if (k === '1') this.choose('clean'); else if (k === '2') this.choose('close'); else if (k === '3') this.choose('snappy'); else if (k === 'r') this.toPerform(); else if (k === 'p') this.keepPauses(!s.pauses); else return; e.preventDefault();
  };

  /** Plays over and over, with a short rest at each end. While a handle is held it runs at the pace of the hand, and past the end for as long as the hand goes on. */
  private play(from = -0.28) {
    cancelAnimationFrame(this.raf); this.time = from; let was = performance.now();
    const go = (now: number) => {
      const s = this.spec; if (!s) return; const d = this.drag?.kind === 'live' ? this.drag : null, T = total(s), b = this.state, step = Math.min(100, now - was) / 1000; was = now; this.time += step * (d ? this.pace(b) : 1); if (this.time > T + 0.65 && !d?.track.length) this.time = -0.28;
      const t = Math.max(0, this.time), p = pose(s, Math.min(t, T)); if (d) { const id = d.grip as LayerId; if (d.moved) { const l = d.samples[d.samples.length - 1], v = d.track.length ? d.track[0].v + toValue(id, l.x) - toValue(id, d.samples[0].x) : p[id]; p[id] = id === 'scale' ? Math.max(0, v) : v; d.track.push({ t, v: p[id] }) } this.say(id, p[id]) }
      this.put(p); this.mark(t); this.raf = requestAnimationFrame(go);
    }; this.raf = requestAnimationFrame(go);
  }

  private async api(method: string, body?: unknown) { try { const r = await fetch('/__takes', { method, body: body ? JSON.stringify(body) : undefined }); if (r.ok) { this.saved = (await r.json()).count; this.set({}) } } catch { /* saving is a convenience */ } }
  private save(wait = 500) { clearTimeout(this.saver); const go = () => { const s = this.state; if (s.take) void this.api('POST', { id: s.id, name: s.name, home: s.home, start: s.start, fade: s.fade, lead: s.lead, take: s.take, version: s.version, pauses: s.pauses, speed: s.speed, bounce: s.bounce, wrong: s.wrong, end: s.end, poses: s.poses, baked: s.baked, ...((s.hands.scale || s.hands.rotate) && { layers: s.hands }), fadeIn: s.fadeIn, muted: s.muted, fadeOut: s.fadeOut }) }; if (wait) this.saver = window.setTimeout(go, wait); else go() }
  /** Opens a saved take, from `?take=its-name`. Changing it saves a new one, so the old one stays as it was. */
  private async load(id: string) {
    const r = await fetch(`/__takes/${encodeURIComponent(id)}`).catch(() => null); if (!r?.ok) return; const t = await r.json() as Saved & { name: string; home: Rect; wrong?: boolean }, reading = understand(t.take); if (!reading || this.state.mode !== 'idle') return;
    const p = playOf(t), far = (e: HTMLElement) => { const b = e.getBoundingClientRect(); return Math.hypot(b.x - t.home.x, b.y - t.home.y) }, el = [...document.querySelectorAll<HTMLElement>(PIECE)].filter(e => e.dataset.piece === t.name).sort((a, b) => far(a) - far(b))[0]; if (!el) return;
    await document.fonts.ready; this.select(el); const b = el.getBoundingClientRect(); this.state = { ...EMPTY, mode: 'playing', name: t.name, home: { x: b.x, y: b.y, w: b.width, h: b.height }, take: t.take, reading, version: t.version, speed: t.speed, bounce: t.bounce, pauses: !!t.pauses, wrong: !!t.wrong, start: p.start, end: p.end!, lead: p.lead, poses: p.poses!, baked: p.baked!, fade: p.fade, fadeIn: p.fadeIn!, fadeOut: p.fadeOut!, hands: p.hands ?? EMPTY.hands, muted: p.hidden, id: `${id.slice(0, 40)}-${Math.random().toString(36).slice(2, 6)}` }; this.set({}); this.show();
  }
  forget = () => this.api('DELETE');
}
