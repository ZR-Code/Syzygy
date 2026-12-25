// The whole flow: pick, set the start, perform, watch, adjust. Moves elements directly, so nothing waits for React.
import { NORMAL, type Point, type Pose, type Sample, type Spec, type Take, type VersionId } from '../engine/types.ts';
import { pose, total } from '../engine/play.ts';
import { adjust, short, understand, type Reading } from '../engine/understand.ts';
import { compose, FLOOR, lands, layer, readLayer, rebase, record, span, toPull, toValue, type LayerId, type LayerTake } from '../engine/layers.ts';

export type Mode = 'idle' | 'picked' | 'ready' | 'acting' | 'playing' | 'armed' | 'laying'; // armed: a layer is waiting for the hand, laying: it is being performed
export type TrackId = 'move' | LayerId;
type Rect = { x: number; y: number; w: number; h: number };
export type State = {
  mode: Mode; name: string; home: Rect | null; start: Point; take: Take | null; reading: Reading | null; pauses: boolean;
  version: VersionId; speed: number; bounce: number | null; wrong: boolean; note: string; id: string; hover: { rect: Rect; name: string } | null; placing: boolean; landing: boolean;
  layers: Record<LayerId, LayerTake | null>; muted: Record<TrackId, boolean>; gone: boolean; fadeIn: boolean; fadeOut: boolean;
  arm: LayerId | null; from: Record<LayerId, number>; // the layer being recorded, and the value it starts at
};
const EMPTY: State = { mode: 'idle', name: '', home: null, start: { x: 0, y: 0 }, take: null, reading: null, pauses: false, version: 'clean', speed: 1, bounce: null, wrong: false, note: '', id: '', hover: null, placing: false, landing: false, layers: { scale: null, rotate: null }, muted: { move: false, scale: false, rotate: false }, gone: false, fadeIn: false, fadeOut: false, arm: null, from: { scale: 1, rotate: 0 } };
const PIECE = '[data-piece]';

/** A layer's values as a line in its track. The middle is normal. */
const points = (v: [number, number][]) => { const m = Math.max(20, ...v.map(q => Math.abs(q[1]))); return v.map(([u, q]) => `${(u * 100).toFixed(2)},${(50 - (q / m) * 42).toFixed(1)}`).join(' ') };

export class Session {
  state = EMPTY; saved = 0; trail: SVGPolylineElement | null = null; /** Follows time in the tracks. */ head: HTMLElement | null = null; /** Shows the value next to the hand. */ meter: HTMLElement | null = null; /** The normal size, drawn around the element. */ ring: SVGRectElement | null = null; /** Draws the layer while it is performed. */ ink: SVGPolylineElement | null = null;
  private el: HTMLElement | null = null; private past: { s: State; el: HTMLElement | null }[] = []; private future: { s: State; el: HTMLElement | null }[] = [];
  private subs = new Set<() => void>(); private raf = 0; private began = 0; private drag: { id: number; from: Point; base: Point; samples: Sample[]; kind: 'place' | 'act'; before: State; moved: boolean } | null = null;
  private left = true; private released: Point = { x: 0, y: 0 }; private paused = false; private offs: (() => void)[] = []; private saver = 0;

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } };
  get = () => this.state;
  private set(p: Partial<State>) { this.state = { ...this.state, ...p }; this.subs.forEach(f => f()) }
  private made: { s: State; spec: Spec | null } | null = null;
  get spec(): Spec | null { if (this.made?.s !== this.state) this.made = { s: this.state, spec: this.build() }; return this.made.spec }
  get kept() { return this.state.pauses && !!this.state.reading?.kept }
  /** Everything together. `seconds` sets the length, `without` leaves out the layer that is being recorded. */
  private build(seconds?: number, without?: LayerId, all = false): Spec | null {
    const s = this.state, g = s.reading; if (!g) return null; const v = (this.kept ? g.kept! : g.joined)[seconds && s.version === 'snappy' ? 'clean' : s.version], part = (id: LayerId) => (s.layers[id] && (all || !s.muted[id]) && id !== without ? layer(id, s.layers[id], g.clock, this.kept, s.version !== 'close') : null);
    return compose(adjust(v, seconds ? v.duration / seconds : s.speed, s.bounce), span(g.clock, this.kept) / 1000, { move: !s.gone && (all || !s.muted.move), scale: part('scale'), rotate: part('rotate'), fadeIn: s.fadeIn && !without, fadeOut: s.fadeOut && !without });
  }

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
    if (!this.el) return; const s = this.el.style, q = { ...NORMAL, ...p }; s.translate = q.x || q.y ? `${q.x}px ${q.y}px` : ''; s.scale = q.scale === 1 ? '' : String(q.scale); s.rotate = q.rotate ? `${q.rotate}deg` : ''; s.opacity = q.opacity === 1 ? '' : String(q.opacity);
  }
  private measure() { if (!this.el || this.drag || this.lay) return; const s = this.el.style, was = [s.translate, s.scale, s.rotate]; s.translate = s.scale = s.rotate = ''; const r = this.el.getBoundingClientRect(); [s.translate, s.scale, s.rotate] = was; this.set({ home: { x: r.x, y: r.y, w: r.width, h: r.height } }) }
  private piece(t: EventTarget | null) { return t instanceof Element && !t.closest('[data-tool]') ? t.closest<HTMLElement>(PIECE) : null }
  private inside(e: Point, off: Point) { const h = this.state.home; return !!h && e.x >= h.x + off.x && e.x <= h.x + off.x + h.w && e.y >= h.y + off.y && e.y <= h.y + off.y + h.h }

  /** The start is off the page, so there is nothing to grab there. */
  get away() { const h = this.state.home, o = this.state.start; if (!h) return false; const w = Math.min(innerWidth, h.x + o.x + h.w) - Math.max(0, h.x + o.x), v = Math.min(innerHeight, h.y + o.y + h.h) - Math.max(0, h.y + o.y); return w < 24 || v < 24 }

  private remember(s = this.state) { if (s.mode === 'armed' || s.mode === 'laying') s = { ...s, mode: 'playing', arm: null, note: '' }; this.past.push({ s: { ...s, hover: null, placing: false, landing: false }, el: this.el }); if (this.past.length > 100) this.past.shift(); this.future = [] }
  private restore(from: typeof this.past, to: typeof this.past) {
    if (this.disarm()) return; const b = from.pop(); if (!b) return; this.cancelDrag(); to.push({ s: this.state, el: this.el }); if (b.el !== this.el) this.select(b.el); this.state = b.s; this.set({}); this.show(); if (b.s.mode === 'playing') this.save();
  }
  undo = () => this.restore(this.past, this.future);
  redo = () => this.restore(this.future, this.past);
  private select(el: HTMLElement | null) { cancelAnimationFrame(this.raf); this.put(null); this.el?.classList.remove('syz-live'); this.el = el; el?.classList.add('syz-live') }
  /** Puts the element where the current step wants it. */
  private show() { cancelAnimationFrame(this.raf); this.paused = false; const m = this.state.mode; if (m === 'playing') this.play(); else if (m === 'armed') this.wait(); else this.put(m === 'ready' ? this.state.start : null) }

  private pick(el: HTMLElement) {
    const before = this.state; this.remember(before); this.select(el); const r = el.getBoundingClientRect();
    this.state = { ...EMPTY, version: before.version, mode: 'picked', name: el.dataset.piece!, home: { x: r.x, y: r.y, w: r.width, h: r.height } }; this.set({});
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest('[data-tool]'))) return;
    if (this.state.mode === 'armed') return this.begin(e);
    const p = { x: e.clientX, y: e.clientY }, s = this.state; let hit = this.piece(e.target);
    const mine = !!this.el && s.mode !== 'idle' && (hit === this.el || !!(hit && this.el.contains(hit)) || (s.mode === 'playing' && this.inside(p, s.start)) || (s.mode !== 'picked' && this.away && !e.altKey));
    if (!mine) { if (!e.altKey || !hit) return; e.preventDefault(); this.pick(hit) }
    else e.preventDefault();
    e.stopPropagation(); clearTimeout(this.calm); this.swallow = true; cancelAnimationFrame(this.raf);
    const kind = this.state.mode === 'picked' ? 'place' : 'act', base = this.state.start;
    try { this.el!.setPointerCapture(e.pointerId) } catch { /* not needed for mice */ }
    this.drag = { id: e.pointerId, from: p, base, kind, samples: [{ t: e.timeStamp, ...base }], before: this.state, moved: false };
    this.put(base); this.trail?.setAttribute('points', '');
    this.set(kind === 'place' ? { placing: true, hover: null } : { mode: 'acting', hover: null, note: '' });
  };

  private sample = (e: PointerEvent) => {
    if (this.lay) return this.pull(e);
    const d = this.drag; if (!d || d.id !== e.pointerId) return;
    const all = e.getCoalescedEvents?.() ?? []; for (const q of all.length ? all : [e]) { const l = d.samples[d.samples.length - 1]; if (q.timeStamp >= l.t) d.samples.push({ t: q.timeStamp, x: d.base.x + q.clientX - d.from.x, y: d.base.y + q.clientY - d.from.y }) }
  };

  private move = (e: PointerEvent) => {
    this.point(e); if (this.lay || this.state.mode === 'armed') return;
    const d = this.drag, s = this.state, p = { x: e.clientX, y: e.clientY };
    if (d && d.id === e.pointerId) {
      const o = { x: d.base.x + p.x - d.from.x, y: d.base.y + p.y - d.from.y }; if (Math.hypot(p.x - d.from.x, p.y - d.from.y) > 3) d.moved = true; this.put(o);
      if (d.kind === 'place') this.set({ start: o });
      else { const h = s.home!, near = this.lands(d.samples); if (near !== s.landing) this.set({ landing: near }); this.trail?.setAttribute('points', d.samples.map(q => `${(h.x + h.w / 2 + q.x).toFixed(1)},${(h.y + h.h / 2 + q.y).toFixed(1)}`).join(' ')) }
      return;
    }
    document.documentElement.classList.toggle('picking', e.altKey);
    if (e.altKey) { const el = this.piece(e.target), r = el?.getBoundingClientRect(); if (el && r && (el !== this.el || s.mode === 'idle')) { this.set({ hover: { name: el.dataset.piece!, rect: { x: r.x, y: r.y, w: r.width, h: r.height } } }); return } }
    if (s.hover) this.set({ hover: null });
    // Back over the start: wait there, ready for the next take.
    if (s.mode === 'playing' && s.home) {
      if (Math.hypot(p.x - this.released.x, p.y - this.released.y) > 12 && !this.inside(this.released, s.start)) this.left = true;
      const over = this.left && this.inside(p, s.start) && !(e.target instanceof Element && e.target.closest('[data-tool]'));
      if (over && !this.paused) { this.paused = true; this.put({ ...s.start, opacity: 1 }) } else if (!over && this.paused) { this.paused = false; this.began = performance.now() }
    }
  };

  /** Close enough to its normal place to mean "ends there". */
  private lands(v: Sample[]) { const e = v[v.length - 1]; let reach = 0; for (const q of v) reach = Math.max(reach, Math.hypot(q.x, q.y)); return Math.hypot(e.x, e.y) <= Math.min(44, Math.max(10, reach * 0.2)) }

  private up = (e: PointerEvent) => {
    if (this.lay) return this.finish(e);
    const d = this.drag; if (!d || d.id !== e.pointerId) return; e.stopPropagation(); this.ignoreClick(60); this.sample(e); this.drag = null; const s = this.state;
    const l = d.samples[d.samples.length - 1]; if (e.timeStamp > l.t) d.samples.push({ t: e.timeStamp, x: l.x, y: l.y });
    if (d.kind === 'place') { if (!d.moved) { this.state = { ...d.before, placing: false }; this.set({}); return } this.remember(d.before); this.set({ mode: 'ready', placing: false, start: { x: Math.round(s.start.x), y: Math.round(s.start.y) } }); this.put(this.state.start); return }
    const take: Take = { samples: d.samples, entrance: this.lands(d.samples) }, reading = d.moved ? understand(take) : null;
    if (!reading) { this.state = { ...d.before, landing: false, note: d.moved ? 'That was too small to read. Move it a little further.' : d.before.note }; this.set({}); this.show(); return }
    // The other layers move over to the new take.
    const old = d.before.reading, was = d.before.pauses && !!old?.kept, layers = { ...d.before.layers }; for (const id of ['scale', 'rotate'] as const) if (layers[id] && old) layers[id] = rebase(layers[id], old.clock, was, reading.clock);
    this.remember(d.before); this.released = { x: e.clientX, y: e.clientY }; this.left = false; const now = new Date();
    this.set({ mode: 'playing', take, reading, layers, gone: false, muted: { ...d.before.muted, move: false }, pauses: false, speed: 1, bounce: null, wrong: false, note: '', landing: false, id: `${now.toISOString().replace(/[^\dT]/g, '').slice(0, 15)}-${Math.random().toString(36).slice(2, 6)}` }); this.play(); this.save(0);
  };

  /** What a track shows, muted or not. */
  line(id: TrackId): string {
    const all = this.build(undefined, undefined, true)!, T = total(this.spec!), N = 120, a = pose(all, 0), v = Array.from({ length: N + 1 }, (_, i): [number, number] => { const p = pose(all, (i / N) * T); return [i / N, id === 'move' ? Math.hypot(p.x - a.x, p.y - a.y) : toPull(id, p[id])] }); if (id !== 'move') return points(v);
    const m = Math.max(1, ...v.map(q => q[1])); return v.map(([u, q]) => `${(u * 100).toFixed(2)},${(88 - (q / m) * 76).toFixed(1)}`).join(' ');
  }
  /** What a layer was understood as, in a few characters. */
  brief(id: LayerId) { const l = this.state.layers[id], p = l && layer(id, l, this.state.reading!.clock, this.kept, this.state.version !== 'close'); return p ? short(id, p) : '' }
  // Layers. The movement plays at the pace of the hand from the moment of pressing, so there is no lag to make up for.
  private lay: { id: number; t0: number; from: Point; at: Point; base: number; samples: { t: number; v: number }[]; spec: Spec; stretch: number; far: number; before: State } | null = null;
  record = (id: LayerId) => {
    const s = this.state; if ((s.mode !== 'playing' && s.mode !== 'armed') || !s.reading) return; if (s.arm === id) { this.disarm(); return }
    this.set({ mode: 'armed', arm: id, note: '', hover: null, landing: false }); this.show();
  };
  /** Where the layer begins, in size or degrees. */
  startAt = (v: number) => { const id = this.state.arm; if (!id || this.lay) return; this.set({ from: { ...this.state.from, [id]: v } }); this.show() };
  private slow() { const c = this.state.reading!.clock, ms = span(c, this.kept); return { ms, stretch: Math.max(1, 1200 / ms) } }
  /** The movement stands at its beginning, with the size or angle the layer starts at. */
  private wait() {
    const s = this.state, id = s.arm!, { ms } = this.slow(), p = pose(this.build(ms / 1000, id)!, 0); this.put({ ...p, [id]: s.from[id] }); this.circle(p); if (this.head) this.head.style.left = '0%'; this.ink?.setAttribute('points', ''); if (this.meter) this.meter.textContent = this.say(id, s.from[id]);
  }
  private say(id: LayerId, v: number) { return id === 'scale' ? `${Math.round(v * 100)}%` : `${Math.round(v)}°` }
  private circle(p: Pose) { this.ring?.setAttribute('transform', `translate(${p.x} ${p.y})`) }
  private point(e: PointerEvent) { if (this.meter) this.meter.style.translate = `${e.clientX + 18}px ${e.clientY - 14}px` }
  private begin(e: PointerEvent) {
    e.preventDefault(); e.stopPropagation(); clearTimeout(this.calm); this.swallow = true; const s = this.state, id = s.arm!, { ms, stretch } = this.slow(), base = toPull(id, s.from[id]), p = { x: e.clientX, y: e.clientY };
    try { document.documentElement.setPointerCapture(e.pointerId) } catch { /* not needed for mice */ }
    this.lay = { id: e.pointerId, t0: e.timeStamp, from: p, at: p, base, samples: [{ t: 0, v: base }], spec: this.build(ms / 1000, id)!, stretch, far: 0, before: s }; this.point(e); this.set({ mode: 'laying', note: '' });
    const full = Math.max(total(this.lay.spec), ms / 1000), line: [number, number][] = [], go = (now: number) => {
      const l = this.lay; if (!l) return; const t = Math.max(0, now - l.t0) / l.stretch / 1000, v = l.samples[l.samples.length - 1].v, value = toValue(id, v), q = pose(l.spec, t); this.put({ ...q, [id]: value }); this.circle(q);
      if (this.head) this.head.style.left = `${Math.min(100, (t / full) * 100)}%`; if (t <= full) { line.push([t / full, v]); this.ink?.setAttribute('points', points(line)) }
      const home = l.far > 6 ? lands(id, l.samples.map(q => q.v)) : null; if ((home !== null) !== this.state.landing) this.set({ landing: home !== null }); if (this.meter) this.meter.textContent = this.say(id, home === null ? value : toValue(id, home));
      this.raf = requestAnimationFrame(go);
    }; cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(go);
  }
  /** Up is bigger. To the right is clockwise. */
  private pull(e: PointerEvent) {
    const l = this.lay!; if (e.pointerId !== l.id) return; const id = this.state.arm!, all = e.getCoalescedEvents?.() ?? [];
    for (const q of all.length ? all : [e]) { const t = (q.timeStamp - l.t0) / l.stretch, v = l.base + (id === 'scale' ? l.from.y - q.clientY : q.clientX - l.from.x); if (t < l.samples[l.samples.length - 1].t) continue; l.samples.push({ t, v: id === 'scale' ? Math.max(FLOOR, v) : v }); l.far = Math.max(l.far, Math.abs(v - l.base)) }
  }
  private finish(e: PointerEvent) {
    const l = this.lay!; if (e.pointerId !== l.id) return; e.stopPropagation(); this.pull(e); const s = this.state, id = s.arm!, c = s.reading!.clock, last = l.samples[l.samples.length - 1]; l.samples.push({ t: Math.max(last.t, (e.timeStamp - l.t0) / l.stretch), v: last.v }); this.lay = null; this.ignoreClick(60);
    const take: LayerTake = { samples: record(c, this.kept, l.samples), end: lands(id, l.samples.map(q => q.v)) };
    if (!readLayer(id, take, c, this.kept, s.version !== 'close')) { this.set({ mode: 'armed', landing: false, note: id === 'scale' ? 'That was too small to read. Drag further up or down.' : 'That was too small to read. Drag further left or right.' }); this.show(); return }
    this.remember(l.before); this.released = { x: e.clientX, y: e.clientY }; this.left = false; this.set({ mode: 'playing', arm: null, landing: false, note: '', layers: { ...s.layers, [id]: take }, muted: { ...s.muted, [id]: false } }); this.play(); this.save(0);
  }
  /** Leaves recording without changing anything. */
  private disarm() { const s = this.state; if (s.mode !== 'armed' && s.mode !== 'laying') return false; if (this.lay) this.ignoreClick(400); this.lay = null; this.set({ mode: 'playing', arm: null, landing: false, note: '' }); this.show(); return true }
  private edit(p: Partial<State>) { if (this.state.mode !== 'playing') return; this.remember(); this.set(p); this.save() }
  mute = (id: TrackId) => this.edit({ muted: { ...this.state.muted, [id]: !this.state.muted[id] } });
  remove = (id: TrackId) => this.edit(id === 'move' ? { gone: true, muted: { ...this.state.muted, move: false } } : { layers: { ...this.state.layers, [id]: null }, muted: { ...this.state.muted, [id]: false } });
  fade = (k: 'fadeIn' | 'fadeOut') => { this.edit({ [k]: !this.state[k] }); this.began = performance.now() };

  private cancelDrag() { if (this.lay) { this.disarm(); return true } const d = this.drag; if (!d) return false; this.drag = null; this.ignoreClick(400); this.state = { ...d.before, placing: false, landing: false }; this.set({}); this.show(); return true }
  escape = () => { if (this.disarm() || this.cancelDrag() || this.state.mode === 'idle') return;
    // Backing out of a new take keeps the animation there already is.
    if (this.state.reading && this.state.mode !== 'playing') { this.set({ mode: 'playing', note: '' }); this.show(); return }
    this.remember(); this.select(null); this.state = { ...EMPTY, version: this.state.version }; this.set({}) };
  startHere = () => { if (this.state.mode !== 'picked') return; this.remember(); this.set({ mode: 'ready', start: { x: 0, y: 0 } }); this.put(this.state.start) };
  again = () => { if (this.state.mode !== 'playing') return; this.remember(); this.set({ mode: 'ready' }); this.show() };
  moveStart = () => { if (this.state.mode !== 'playing' && this.state.mode !== 'ready') return; this.remember(); this.set({ mode: 'picked' }); this.put(this.state.start) };
  choose = (version: VersionId) => { if (!this.state.reading || this.state.arm || version === this.state.version) return; this.remember(); this.set({ version, bounce: null, speed: 1 }); this.began = performance.now(); this.save() };
  keepPauses = (pauses: boolean) => { if (this.state.mode !== 'playing' || !this.state.reading?.kept || pauses === this.state.pauses) return; this.remember(); this.set({ pauses }); this.began = performance.now(); this.save() };
  grab = () => this.remember();
  tune = (p: { speed?: number; bounce?: number }) => { this.set(p); this.save() };
  mark = () => { this.set({ wrong: !this.state.wrong }); this.save(0) };

  private key = (e: KeyboardEvent) => {
    if (e.key === 'Alt') { document.documentElement.classList.add('picking'); e.preventDefault(); return }
    const k = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return }
    if (e.metaKey || e.ctrlKey) return;
    if (k === 'escape') this.escape(); else if (k === '1') this.choose('clean'); else if (k === '2') this.choose('close'); else if (k === '3') this.choose('snappy'); else if (k === 's' && this.state.mode === 'picked') this.startHere(); else if (k === 's') this.record('scale'); else if (k === 't') this.record('rotate'); else if (k === 'r') this.again(); else if (k === 'p') this.keepPauses(!this.state.pauses); else return; e.preventDefault();
  };

  /** Plays the chosen version over and over, with a short rest at each end. */
  private play() {
    cancelAnimationFrame(this.raf); this.began = performance.now() + 60;
    const go = (now: number) => { const s = this.spec; if (!s) return; if (!this.paused) { const T = total(s), t = (now - this.began) / 1000 - 0.28; if (t > T + 0.65) this.began = now; const u = Math.max(0, Math.min(t, T)); this.put(pose(s, u)); if (this.head) this.head.style.left = `${(u / T) * 100}%` } this.raf = requestAnimationFrame(go) }; this.raf = requestAnimationFrame(go);
  }

  private async api(method: string, body?: unknown) { try { const r = await fetch('/__takes', { method, body: body ? JSON.stringify(body) : undefined }); if (r.ok) { this.saved = (await r.json()).count; this.set({}) } } catch { /* saving is a convenience */ } }
  private save(wait = 500) { clearTimeout(this.saver); const go = () => { const s = this.state; if (s.take) void this.api('POST', { id: s.id, name: s.name, home: s.home, start: s.start, take: s.take, version: s.version, pauses: s.pauses, speed: s.speed, bounce: s.bounce, wrong: s.wrong, layers: s.layers, muted: s.muted, gone: s.gone, fadeIn: s.fadeIn, fadeOut: s.fadeOut }) }; if (wait) this.saver = window.setTimeout(go, wait); else go() }
  forget = () => this.api('DELETE');
}
