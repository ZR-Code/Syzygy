// The whole flow: select, set the start, perform, refine, adjust. Moves elements directly, so nothing waits for React.
// The rule everywhere: whatever is grabbed leads, and everything else follows.
import { NORMAL, type Point, type Pose, type Sample, type Spec, type Take, type VersionId } from '../engine/types.ts';
import { pose, still, total } from '../engine/play.ts';
import { adjust, short, understand, type Reading } from '../engine/understand.ts';
import { both, follow, perform, rebase, record, restart, span, toPull, toValue, TURN, readLayer, type LayerId, type LayerTake, type LeadId, type Start } from '../engine/layers.ts';

export type Mode = 'idle' | 'setting' | 'ready' | 'acting' | 'playing' | 'refining';
type Rect = { x: number; y: number; w: number; h: number };
export type State = {
  mode: Mode; name: string; home: Rect | null; start: Start; fade: boolean; take: Take | null; lead: LeadId; reading: Reading | null; pauses: boolean;
  version: VersionId; speed: number; bounce: number | null; wrong: boolean; note: string; id: string; hover: { rect: Rect; name: string } | null; landing: boolean;
  /** Parts acted out on top of the performance. */ layers: Record<LayerId, LayerTake | null>; muted: Record<LeadId, boolean>; /** The performance itself was deleted, its timing stays. */ gone: boolean; fadeOut: boolean;
  /** What the hand is on right now. */ grip: LeadId | null; /** The handle to point out. */ nudge: LayerId | null; /** The animation to return to when a change is given up. */ back: State | null;
};
const HOME: Start = { x: 0, y: 0, scale: 1, rotate: 0 }, FIRM = 8; // px or units: less than this is no real distance to the start
const SMALL = 40; // px: the handles stay this far apart, however small the element gets
const EMPTY: State = { mode: 'idle', name: '', home: null, start: HOME, fade: false, take: null, lead: 'move', reading: null, pauses: false, version: 'clean', speed: 1, bounce: null, wrong: false, note: '', id: '', hover: null, landing: false, layers: { scale: null, rotate: null }, muted: { move: false, scale: false, rotate: false }, gone: false, fadeOut: false, grip: null, nudge: null, back: null };
const PIECE = '[data-piece]', IDS = ['scale', 'rotate'] as const;
const points = (v: [number, number][]) => { const m = Math.max(20, ...v.map(q => Math.abs(q[1]))); return v.map(([u, q]) => `${(u * 100).toFixed(2)},${(50 - (q / m) * 42).toFixed(1)}`).join(' ') };
type Drag = { id: number; from: Point; grip: LeadId; /** Setting the start, acting, or acting out one part on top. */ kind: 'set' | 'act' | 'refine'; at: (x: number, y: number) => Point; samples: Sample[]; before: State; moved: boolean; way: number; t0: number; stretch: number; spec: Spec | null };

export class Session {
  state = EMPTY; saved = 0; trail: SVGPolylineElement | null = null; /** Follows time in the tracks. */ head: HTMLElement | null = null; /** Shows the value next to the hand. */ meter: HTMLElement | null = null; /** The outline with the handles. */ frame: HTMLElement | null = null; /** Says what is going on, beside the element. */ label: HTMLElement | null = null;
  private el: HTMLElement | null = null; private past: { s: State; el: HTMLElement | null }[] = []; private future: { s: State; el: HTMLElement | null }[] = [];
  private subs = new Set<() => void>(); private raf = 0; private began = 0; private drag: Drag | null = null;
  private left = true; private released: Point = { x: 0, y: 0 }; private held: 'start' | 'rest' | null = null; private offs: (() => void)[] = []; private saver = 0;

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } };
  get = () => this.state;
  private set(p: Partial<State>) { this.state = { ...this.state, ...p }; this.subs.forEach(f => f()) }
  private made: { s: State; spec: Spec | null } | null = null;
  get spec(): Spec | null { if (this.made?.s !== this.state) this.made = { s: this.state, spec: this.build() }; return this.made.spec }
  get kept() { return this.state.pauses && !!this.state.reading?.kept }
  /** The performance alone, after the sliders. When size or rotation leads, it is in `x`. */
  get base(): Spec | null { const s = this.state, g = s.reading; return g && adjust((this.kept ? g.kept! : g.joined)[s.version], s.speed, s.bounce) }
  /** Everything together. `seconds` sets the length, `without` leaves out what the hand adds to one part, `all` ignores muting. */
  private build(seconds?: number, without?: LayerId, all = false): Spec | null {
    const s = this.state, g = s.reading; if (!g) return null; const version = seconds && s.version === 'snappy' ? 'clean' : s.version, raw = (this.kept ? g.kept! : g.joined)[version], hide = (id: LeadId) => (!all && s.muted[id] && id !== without) || (s.gone && s.lead === id);
    return perform(adjust(raw, seconds ? raw.duration / seconds : s.speed, s.bounce), g.clock, this.kept, version !== 'close', { start: s.start, lead: s.lead, fade: s.fade, fadeOut: s.fadeOut, hands: without ? { ...s.layers, [without]: null } : s.layers, hidden: { move: hide('move'), scale: hide('scale'), rotate: hide('rotate') } });
  }
  /** Where everything comes to rest. */
  get rest(): Pose { const s = this.spec; return s ? pose(s, total(s) + 60) : NORMAL }

  attach() {
    const on = <K extends keyof WindowEventMap>(k: K, f: (e: WindowEventMap[K]) => void, o: AddEventListenerOptions = { capture: true }) => { window.addEventListener(k, f, o); this.offs.push(() => window.removeEventListener(k, f, o)) };
    on('pointerdown', this.down); on('pointerup', this.up); on('pointercancel', () => this.cancelDrag());
    // Raw updates arrive as often as the mouse reports, not once per frame.
    if ('onpointerrawupdate' in window) on('pointerrawupdate' as 'pointermove', this.sample, { capture: true, passive: true });
    on('pointermove', e => { if (!('onpointerrawupdate' in window)) this.sample(e); this.move(e) });
    on('click', e => { if (this.swallow) { e.preventDefault(); e.stopPropagation(); this.swallow = false } }); on('dragstart', e => e.preventDefault());
    on('keydown', this.key); on('keyup', e => { if (e.key === 'Alt') { document.documentElement.classList.remove('picking'); if (this.state.hover) this.set({ hover: null }) } });
    on('blur', e => { if (e.target !== window) return; document.documentElement.classList.remove('picking'); this.cancelDrag(); if (this.state.hover) this.set({ hover: null }) }); on('resize', () => this.measure());
    void this.api('GET');
    return () => { this.offs.forEach(f => f()); this.offs = []; cancelAnimationFrame(this.raf); this.put(null) };
  }
  private swallow = false; private calm = 0;
  /** The click that follows a drag isn't meant for the page. */
  private ignoreClick(ms: number) { this.swallow = true; clearTimeout(this.calm); this.calm = window.setTimeout(() => { this.swallow = false }, ms) }
  private put(p: (Point & Partial<Pose>) | null) {
    if (!this.el) return; const s = this.el.style, q = { ...NORMAL, ...p }; s.translate = q.x || q.y ? `${q.x}px ${q.y}px` : ''; s.scale = q.scale === 1 ? '' : String(q.scale); s.rotate = q.rotate ? `${q.rotate}deg` : ''; s.opacity = q.opacity === 1 ? '' : String(q.opacity); if (this.state.mode !== 'playing') this.place(q);
  }
  /** Keeps the handles on the element and the label beside it. */
  private place(p: Pose) {
    const h = this.state.home, f = this.frame, l = this.label; if (!h) return; const w = Math.max(SMALL, h.w * p.scale), v = Math.max(SMALL, h.h * p.scale), cx = h.x + h.w / 2 + p.x, cy = h.y + h.h / 2 + p.y, a = (p.rotate * Math.PI) / 180, tall = (Math.abs(v * Math.cos(a)) + Math.abs(w * Math.sin(a))) / 2;
    if (f) { f.style.width = `${w}px`; f.style.height = `${v}px`; f.style.transform = `translate(${cx - w / 2}px, ${cy - v / 2}px) rotate(${p.rotate}deg)`; if (!this.drag) f.classList.toggle('flip', cy - Math.cos(a) * (v / 2 + 40) < 8) }
    if (l) { const floor = this.floor - 58, under = cy + tall + (f?.classList.contains('flip') ? 56 : 18), y = under < floor ? under : cy - tall - 112; l.style.translate = `${Math.min(innerWidth - l.offsetWidth / 2 - 12, Math.max(l.offsetWidth / 2 + 12, cx))}px ${Math.min(floor, Math.max(12, y))}px` }
  }
  /** After React has drawn a new step, the handles and label go back to where they belong. */
  settle = () => { this.floor = document.querySelector('.dock')?.getBoundingClientRect().top ?? innerHeight; const m = this.state.mode; if (m === 'playing') this.place(this.rest); else if ((m === 'setting' || m === 'ready') && !this.drag) this.place({ ...NORMAL, ...this.state.start }) };
  private floor = innerHeight;
  private measure() { if (!this.el || this.drag) return; const s = this.el.style, was = [s.translate, s.scale, s.rotate]; s.translate = s.scale = s.rotate = ''; const r = this.el.getBoundingClientRect(); [s.translate, s.scale, s.rotate] = was; this.set({ home: { x: r.x, y: r.y, w: r.width, h: r.height } }) }
  /** The whole thing first. Inside what is selected already, one level deeper each time. */
  private piece(t: EventTarget | null) {
    if (!(t instanceof Element) || t.closest('[data-tool]')) return null; const all: HTMLElement[] = []; for (let e = t.closest<HTMLElement>(PIECE); e; e = e.parentElement?.closest<HTMLElement>(PIECE) ?? null) all.unshift(e);
    const i = this.el && this.state.mode !== 'idle' ? all.indexOf(this.el) : -1; return all[Math.min(all.length - 1, i + 1)] ?? null;
  }
  private inside(e: Point, p: Point & { scale: number; rotate: number }) { const h = this.state.home; if (!h) return false; const a = (-p.rotate * Math.PI) / 180, x = e.x - h.x - h.w / 2 - p.x, y = e.y - h.y - h.h / 2 - p.y; return Math.abs(x * Math.cos(a) - y * Math.sin(a)) <= Math.max(SMALL, h.w * p.scale) / 2 && Math.abs(x * Math.sin(a) + y * Math.cos(a)) <= Math.max(SMALL, h.h * p.scale) / 2 }

  /** The start is off the page, so there is nothing to grab there. */
  get away() { const h = this.state.home, o = this.state.start; if (!h) return false; const w = Math.min(innerWidth, h.x + o.x + h.w) - Math.max(0, h.x + o.x), v = Math.min(innerHeight, h.y + o.y + h.h) - Math.max(0, h.y + o.y); return w < 24 || v < 24 }

  private remember(s = this.state) { this.past.push({ s: { ...s, hover: null, landing: false, grip: null, nudge: null }, el: this.el }); if (this.past.length > 100) this.past.shift(); this.future = [] }
  private restore(from: typeof this.past, to: typeof this.past) {
    if (this.cancelDrag()) return; const b = from.pop(); if (!b) return; to.push({ s: this.state, el: this.el }); if (b.el !== this.el) this.select(b.el); this.state = b.s; this.set({}); this.show(); if (b.s.mode === 'playing') this.save();
  }
  undo = () => this.restore(this.past, this.future);
  redo = () => this.restore(this.future, this.past);
  private select(el: HTMLElement | null) { cancelAnimationFrame(this.raf); this.put(null); this.el?.classList.remove('syz-live'); this.el = el; el?.classList.add('syz-live') }
  /** Puts the element where the current step wants it. A start that fades in stays faintly visible while it waits. */
  private show() { cancelAnimationFrame(this.raf); this.held = null; const s = this.state, m = s.mode; if (m === 'playing') this.play(); else this.put(m === 'ready' || m === 'setting' ? this.waiting() : null) }
  private waiting() { const s = this.state; return { ...s.start, opacity: s.fade ? 0.4 : 1 } }

  private pick(el: HTMLElement) {
    this.remember(); const version = this.state.version; this.select(el); const r = el.getBoundingClientRect();
    this.state = { ...EMPTY, version, mode: 'setting', name: el.dataset.piece!, home: { x: r.x, y: r.y, w: r.width, h: r.height } }; this.set({}); this.show();
  }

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
    const p = { x: e.clientX, y: e.clientY }, hit = this.piece(t); let s = this.state, grip: LeadId = handle ? (handle === 'turn' ? 'rotate' : 'scale') : 'move';
    if (!handle) {
      const onIt = !!this.el && s.mode !== 'idle' && !!t && !t.closest('[data-tool]') && this.el.contains(t), other = e.altKey && hit && hit !== this.el, playing = s.mode === 'playing';
      if (other) { e.preventDefault(); this.pick(hit); s = this.state }
      else if (!(onIt || ((s.mode === 'setting' || s.mode === 'ready') && !e.altKey && this.inside(p, s.start)) || (playing && (this.inside(p, s.start) || this.inside(p, this.rest))) || ((playing || s.mode === 'ready') && this.away && s.mode !== 'idle' && !e.altKey))) return;
    }
    e.preventDefault(); e.stopPropagation(); clearTimeout(this.calm); this.swallow = true;
    let kind: Drag['kind'] = s.mode === 'setting' ? 'set' : 'act';
    if (s.mode === 'playing') {
      if (grip !== 'move' && grip !== s.lead) kind = 'refine';
      // It was grabbed where it ends, but the performance begins somewhere else: show it there first, so the hand is on it.
      else if (grip === 'move' ? !this.away && !this.inside(p, s.start) : Math.abs(toPull(grip, s.start[grip])) > FIRM || s.start.x || s.start.y) { this.ignoreClick(400); this.again(); return }
    }
    cancelAnimationFrame(this.raf); this.held = null; const rest = this.rest, at = this.reader(grip, handle ?? '', p, kind === 'refine' ? { ...NORMAL, x: rest.x, y: rest.y } : s.start), first = kind === 'refine' ? { x: 0, y: 0 } : at(p.x, p.y);
    try { (t as HTMLElement).setPointerCapture(e.pointerId) } catch { /* not needed for mice */ }
    this.drag = { id: e.pointerId, from: p, grip, kind, at, samples: [{ t: e.timeStamp, ...first }], before: s, moved: false, way: 0, t0: e.timeStamp, stretch: 1, spec: null };
    this.trail?.setAttribute('points', ''); this.point(e); if (kind === 'refine') return this.replay(grip as LayerId);
    if (kind === 'act') this.put(this.waiting()); this.set({ ...(kind === 'act' && { mode: 'ready' as Mode }), hover: null, note: '', grip, nudge: null });
  };

  private sample = (e: PointerEvent) => {
    const d = this.drag; if (!d || d.id !== e.pointerId) return; const all = e.getCoalescedEvents?.() ?? [];
    for (const q of all.length ? all : [e]) { const l = d.samples[d.samples.length - 1]; if (q.timeStamp < l.t) continue; const v = d.at(q.clientX, q.clientY); d.way += Math.hypot(v.x - l.x, v.y - l.y); d.samples.push({ t: q.timeStamp, ...v }) }
  };

  /** How much of the way to its normal place, size or angle is left. A performance that starts there has no way to go, so then it is the travelling that counts. */
  private ahead(d: Drag, v: Point) { const o = this.state.start, a = d.grip === 'move' ? o : { x: toPull(d.grip, o[d.grip]), y: 0 }, n = a.x * a.x + a.y * a.y; return n > 144 ? (v.x * a.x + v.y * a.y) / n : Math.exp(-d.way / 90) }
  /** The whole element while one thing is being acted out: what is grabbed leads, the rest follows. */
  private live(d: Drag): Pose {
    const s = this.state, o = s.start, v = d.samples[d.samples.length - 1], q = this.ahead(d, v), p: Pose = { x: o.x * q, y: o.y * q, scale: Math.max(0, follow('scale', o.scale, q)), rotate: follow('rotate', o.rotate, q), opacity: s.fade ? Math.min(1, Math.max(0, 1 - q)) : 1 };
    if (d.grip === 'move') { p.x = v.x; p.y = v.y } else p[d.grip] = toValue(d.grip, v.x); return p;
  }
  private point(e: PointerEvent) { if (this.meter) this.meter.style.translate = `${e.clientX + 20}px ${e.clientY - 34}px` }
  private say(id: LayerId, v: number) { if (this.meter) this.meter.textContent = id === 'scale' ? `${Math.round(v * 100)}%` : `${Math.round(v)}°` }

  private move = (e: PointerEvent) => {
    this.point(e); const d = this.drag, s = this.state, p = { x: e.clientX, y: e.clientY };
    if (d && d.id === e.pointerId) {
      if (!d.moved) { if (Math.hypot(p.x - d.from.x, p.y - d.from.y) <= 3) return; d.moved = true; if (d.kind === 'act') this.set({ mode: 'acting' }) }
      if (d.kind === 'refine') return; const v = d.samples[d.samples.length - 1];
      if (d.kind === 'set') {
        // Close to its normal place, size or angle it snaps there.
        const o = { ...s.start }, near = (q: number, by: number) => (Math.abs(q) <= by ? 0 : Math.round(q)); if (d.grip === 'move') { o.x = near(v.x, 6); o.y = near(v.y, 6) } else if (d.grip === 'scale') { const q = Math.round(toValue('scale', v.x) * 100) / 100; o.scale = Math.abs(q - 1) <= 0.025 ? 1 : q } else { const q = toValue('rotate', v.x); o.rotate = e.shiftKey ? Math.round(q / 15) * 15 + 0 : near(q, 2.5) }
        this.set({ start: o }); this.put(this.waiting()); if (d.grip !== 'move') this.say(d.grip, o[d.grip]); return;
      }
      const near = d.grip === 'move' ? this.lands(d.samples) : this.back(d.grip, d.samples) !== null; if (near !== s.landing) this.set({ landing: near }); this.put(this.live(d));
      if (d.grip === 'move') { const h = s.home!; this.trail?.setAttribute('points', d.samples.map(q => `${(h.x + h.w / 2 + q.x).toFixed(1)},${(h.y + h.h / 2 + q.y).toFixed(1)}`).join(' ')) } else this.say(d.grip, toValue(d.grip, v.x));
      return;
    }
    document.documentElement.classList.toggle('picking', e.altKey);
    if (e.altKey) { const el = this.piece(e.target), r = el?.getBoundingClientRect(); if (el && r && (el !== this.el || s.mode === 'idle')) { this.set({ hover: { name: el.dataset.piece!, rect: { x: r.x, y: r.y, w: r.width, h: r.height } } }); return } }
    if (s.hover) this.set({ hover: null });
    // Over the start it waits there, ready for another take. Over the end it rests there, with its handles.
    if (s.mode === 'playing') {
      const t = e.target instanceof Element ? e.target : null, on = !!t?.closest('[data-handle]'), ui = !on && !!t?.closest('[data-tool]'), zone = ui ? null : on ? 'rest' : this.inside(p, s.start) ? 'start' : this.inside(p, this.rest) ? 'rest' : null;
      if (!zone || on || (Math.hypot(p.x - this.released.x, p.y - this.released.y) > 40 && zone === 'start')) this.left = true; const now = this.left ? zone : null;
      if (now !== this.held) { this.held = now; if (now) this.put(now === 'start' ? { ...s.start, opacity: 1 } : { ...this.rest, opacity: Math.max(0.4, this.rest.opacity) }); else this.began = performance.now() }
    }
  };

  /** Close enough to its normal place to mean "ends there". */
  private lands(v: Sample[]) { const e = v[v.length - 1]; let reach = 0; for (const q of v) reach = Math.max(reach, Math.hypot(q.x, q.y)); return Math.hypot(e.x, e.y) <= Math.min(44, Math.max(10, reach * 0.2)) }
  /** The same for size and angle, where a full turn counts too. A handle is hard to bring back exactly, so this is generous. Gives where it lands, in units. */
  private back(id: LayerId, v: Sample[]): number | null { const e = v[v.length - 1].x, goal = id === 'rotate' ? Math.round(e / TURN) * TURN : 0; let reach = 0; for (const q of v) reach = Math.max(reach, Math.abs(q.x - goal)); return Math.abs(e - goal) <= Math.min(30, reach * 0.35) ? goal : null }

  private up = (e: PointerEvent) => {
    const d = this.drag; if (!d || d.id !== e.pointerId) return; e.stopPropagation(); this.ignoreClick(60); this.sample(e); const l = d.samples[d.samples.length - 1]; if (e.timeStamp > l.t) d.samples.push({ t: e.timeStamp, x: l.x, y: l.y });
    this.drag = null; this.released = { x: e.clientX, y: e.clientY };
    if (d.kind === 'set') { if (d.moved) this.remember(d.before); this.set({ grip: null }); this.show(); return }
    if (d.kind === 'refine') return this.keep(d);
    if (!d.moved) { this.state = { ...d.before, note: '' }; this.set({}); this.show(); return }
    let samples = d.samples, end = d.grip === 'move' ? this.lands(samples) : this.back(d.grip, samples) !== null; if (d.grip === 'rotate') { const g = this.back('rotate', samples); if (g) { samples = samples.map(q => ({ ...q, x: q.x - g })); end = true } } // after whole turns it is straight again
    this.finish(d.before, d.grip, { samples, entrance: end }, samples === d.samples ? d.before.start : { ...d.before.start, rotate: toValue('rotate', samples[0].x) });
  };
  /** Takes over a new performance. What was acted out separately moves along with it. */
  private finish(before: State, lead: LeadId, take: Take, start: Start) {
    const reading = understand(take); if (!reading) { this.state = { ...before, landing: false, grip: null, note: 'That was too small to read. Move it a little further.' }; this.set({}); this.show(); return }
    const o = before.back ?? before, old = o.reading, was = o.pauses && !!old?.kept, layers = { ...before.layers }; for (const id of IDS) if (layers[id] && old) layers[id] = rebase(layers[id], old.clock, was, reading.clock);
    // A pop or wiggle that led until now stays, on top of what leads from here.
    if (old && o.take && o.lead !== 'move' && o.lead !== lead && !o.gone && Math.abs(toPull(o.lead, o.start[o.lead])) <= FIRM) { const s = o.take.samples, t0 = s[0].t + old.from, c = old.clock; layers[o.lead] = rebase({ samples: s.filter(q => q.t >= t0).map(q => ({ t: (q.t - t0) / c.hand, v: q.x })), end: o.take.entrance ? 0 : null }, c, true, reading.clock) }
    if (lead !== 'move') layers[lead] = null; this.remember(before); this.left = false; const now = new Date();
    this.set({ mode: 'playing', take, lead, start, reading, layers, gone: false, muted: { ...before.muted, [lead]: false }, pauses: false, speed: 1, bounce: null, wrong: false, note: '', landing: false, grip: null, nudge: null, back: null, id: `${now.toISOString().replace(/[^\dT]/g, '').slice(0, 15)}-${Math.random().toString(36).slice(2, 6)}` }); this.play(); this.save(0);
  }

  /** What a track shows, muted or not. */
  line(id: LeadId): string {
    const all = this.build(undefined, undefined, true)!, T = total(all), N = 120, a = pose(all, 0), v = Array.from({ length: N + 1 }, (_, i): [number, number] => { const p = pose(all, (i / N) * T); return [i / N, id === 'move' ? Math.hypot(p.x - a.x, p.y - a.y) : toPull(id, p[id])] }); if (id !== 'move') return points(v);
    const m = Math.max(1, ...v.map(q => q[1])); return v.map(([u, q]) => `${(u * 100).toFixed(2)},${(88 - (q / m) * 76).toFixed(1)}`).join(' ');
  }
  /** Which parts there are, and size and rotation in a few characters. */
  get parts(): Record<LeadId, string | null> { const s = this.build(undefined, undefined, true)!; return { move: still(s.x) && still(s.y) ? null : '', scale: s.scale ? short('scale', s.scale) : null, rotate: s.rotate ? short('rotate', s.rotate) : null } }

  // Acting out one part again. Everything else replays at the pace of the hand from the moment of pressing, and what the hand does is added to what the part does already.
  private replay(id: LayerId) {
    const d = this.drag!, ms = span(this.state.reading!.clock, this.kept); d.stretch = Math.max(1, 1200 / ms); d.spec = this.build(ms / 1000, id)!; this.set({ mode: 'refining', grip: id, note: '', nudge: null, hover: null });
    const full = Math.max(total(d.spec), ms / 1000), go = (now: number) => {
      if (this.drag !== d) return; const t = Math.max(0, now - d.t0) / d.stretch / 1000, hand = toValue(id, d.samples[d.samples.length - 1].x), q = pose(d.spec!, t), v = both(id, q[id], hand); this.put({ ...q, [id]: v }); this.say(id, v); if (this.head) this.head.style.left = `${Math.min(100, (t / full) * 100)}%`;
      const near = this.back(id, d.samples) !== null && d.way > 6; if (near !== this.state.landing) this.set({ landing: near }); this.raf = requestAnimationFrame(go);
    }; cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(go);
  }
  private keep(d: Drag) {
    const s = d.before, id = d.grip as LayerId, c = s.reading!.clock, take: LayerTake = { samples: record(c, this.kept, d.samples.map(q => ({ t: (q.t - d.t0) / d.stretch, v: q.x }))), end: this.back(id, d.samples) };
    if (!d.moved || !readLayer(id, take, c, this.kept, s.version !== 'close')) { this.state = { ...s, grip: null, nudge: id, note: `Hold the ${id === 'scale' ? 'corner' : 'round handle'} while it plays, and ${id === 'scale' ? 'pull' : 'turn'} when you want something to happen.` }; this.set({}); this.show(); return }
    this.remember(s); this.left = false; this.set({ mode: 'playing', grip: null, landing: false, note: '', layers: { ...s.layers, [id]: take }, muted: { ...s.muted, [id]: false } }); this.play(); this.save(0);
  }

  private edit(p: Partial<State>) { if (this.state.mode !== 'playing') return; this.remember(); this.set({ nudge: null, note: '', ...p }); this.save() }
  mute = (id: LeadId) => this.edit({ muted: { ...this.state.muted, [id]: !this.state.muted[id] } });
  remove = (id: LeadId) => { const s = this.state, muted = { ...s.muted, [id]: false }; this.edit(s.lead === id ? { gone: true, muted } : id === 'move' ? { start: { ...s.start, x: 0, y: 0 }, muted } : { start: { ...s.start, [id]: NORMAL[id] }, layers: { ...s.layers, [id]: null }, muted }) };
  /** From the tracks: the lead is performed again, for the others the handle to grab is pointed out. */
  redoPart = (id: LeadId) => { if (this.state.mode !== 'playing') return; if (id === 'move' || id === this.state.lead) this.again(); else this.set({ nudge: id, note: '' }) };
  setFade = () => { const s = this.state; if (s.mode !== 'setting' && s.mode !== 'playing') return; this.remember(); this.set({ fade: !s.fade }); if (s.mode === 'setting') this.put(this.waiting()); else { this.began = performance.now(); this.save() } };
  fadeOut = () => { this.edit({ fadeOut: !this.state.fadeOut }); this.began = performance.now() };

  private cancelDrag() { const d = this.drag; if (!d) return false; this.drag = null; this.ignoreClick(400); this.state = { ...d.before, landing: false, grip: null }; this.set({}); this.show(); return true }
  escape = () => { const s = this.state; if (this.cancelDrag() || s.mode === 'idle') return;
    // Backing out of a new take or start keeps the animation there already is.
    if (s.back) { this.state = s.back; this.set({ note: '' }); this.show(); return }
    this.remember(); this.select(null); this.state = { ...EMPTY, version: s.version }; this.set({}) };
  private snapshot() { const s = this.state; return s.back ?? (s.mode === 'playing' ? { ...s, hover: null, nudge: null, note: '' } : null) }
  /** The start is set, now it waits for the hand. */
  perform = () => { if (this.state.mode !== 'setting' || this.drag) return; this.remember(); this.set({ mode: 'ready', note: '' }); this.show() };
  again = () => { if (this.state.mode !== 'playing') return; const back = this.snapshot(); this.remember(); this.set({ mode: 'ready', note: '', nudge: null, back }); this.show() };
  editStart = () => { const s = this.state; if ((s.mode !== 'playing' && s.mode !== 'ready') || this.drag) return; const back = this.snapshot(); this.remember(); this.set({ mode: 'setting', note: '', nudge: null, back }); this.show() };
  /** Back to the animation, with the same performance from the new start. */
  done = () => {
    const s = this.state, b = s.back; if (s.mode !== 'setting' || !b?.take || this.drag) return; const id = s.lead, at = (o: Start) => (id === 'move' ? { x: o.x, y: o.y } : { x: toPull(id, o[id]), y: 0 }), from = at(b.start), to = at(s.start); let { take, reading, layers } = s;
    if (from.x !== to.x || from.y !== to.y) {
      const v = b.take.samples, samples = restart(v, from, to, b.take.entrance ? { x: 0, y: 0 } : v[v.length - 1]); take = { ...b.take, samples }; reading = understand(take); if (!reading) { this.set({ mode: 'ready', note: 'From here there is nothing left of your performance. Act it out again.' }); this.show(); return }
      layers = { ...layers }; for (const k of IDS) if (layers[k]) layers[k] = rebase(layers[k], b.reading!.clock, b.pauses && !!b.reading!.kept, reading.clock);
    }
    this.remember(); this.left = false; this.set({ mode: 'playing', take, reading, layers, pauses: s.pauses && !!reading!.kept, back: null, note: '' }); this.play(); this.save(0);
  };
  choose = (version: VersionId) => { if (this.state.mode !== 'playing' || version === this.state.version) return; this.remember(); this.set({ version, bounce: null, speed: 1 }); this.began = performance.now(); this.save() };
  keepPauses = (pauses: boolean) => { if (this.state.mode !== 'playing' || !this.state.reading?.kept || pauses === this.state.pauses) return; this.remember(); this.set({ pauses }); this.began = performance.now(); this.save() };
  grab = () => this.remember();
  tune = (p: { speed?: number; bounce?: number }) => { this.set(p); this.save() };
  mark = () => { this.set({ wrong: !this.state.wrong }); this.save(0) };

  private key = (e: KeyboardEvent) => {
    if (e.key === 'Alt') { document.documentElement.classList.add('picking'); e.preventDefault(); return }
    const k = e.key.toLowerCase(), s = this.state;
    if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return }
    if (e.metaKey || e.ctrlKey) return;
    if (k === 'escape') this.escape(); else if (k === 'enter' && s.mode === 'setting') { if (s.back) this.done(); else this.perform() } else if (k === '1') this.choose('clean'); else if (k === '2') this.choose('close'); else if (k === '3') this.choose('snappy'); else if (k === 'r') this.again(); else if (k === 'p') this.keepPauses(!s.pauses); else return; e.preventDefault();
  };

  /** Plays the chosen version over and over, with a short rest at each end. */
  private play() {
    cancelAnimationFrame(this.raf); this.held = null; this.began = performance.now() + 60; this.place(this.rest);
    const go = (now: number) => { const s = this.spec; if (!s) return; if (!this.held) { const T = total(s), t = (now - this.began) / 1000 - 0.28; if (t > T + 0.65) this.began = now; const u = Math.max(0, Math.min(t, T)); this.put(pose(s, u)); if (this.head) this.head.style.left = `${(u / T) * 100}%` } this.raf = requestAnimationFrame(go) }; this.raf = requestAnimationFrame(go);
  }

  private async api(method: string, body?: unknown) { try { const r = await fetch('/__takes', { method, body: body ? JSON.stringify(body) : undefined }); if (r.ok) { this.saved = (await r.json()).count; this.set({}) } } catch { /* saving is a convenience */ } }
  private save(wait = 500) { clearTimeout(this.saver); const go = () => { const s = this.state; if (s.take) void this.api('POST', { id: s.id, name: s.name, home: s.home, start: s.start, fade: s.fade, lead: s.lead, take: s.take, version: s.version, pauses: s.pauses, speed: s.speed, bounce: s.bounce, wrong: s.wrong, layers: s.layers, muted: s.muted, gone: s.gone, fadeOut: s.fadeOut }) }; if (wait) this.saver = window.setTimeout(go, wait); else go() }
  forget = () => this.api('DELETE');
}
