// The whole flow: pick, set the start, perform, watch, adjust. Moves elements directly, so nothing waits for React.
import type { Point, Sample, Spec, Take, VersionId } from '../engine/types.ts';
import { at, total } from '../engine/play.ts';
import { adjust, understand, type Reading } from '../engine/understand.ts';

export type Mode = 'idle' | 'picked' | 'ready' | 'acting' | 'playing';
type Rect = { x: number; y: number; w: number; h: number };
export type State = {
  mode: Mode; name: string; home: Rect | null; start: Point; take: Take | null; reading: Reading | null; pauses: boolean;
  version: VersionId; speed: number; bounce: number | null; wrong: boolean; note: string; id: string; hover: { rect: Rect; name: string } | null; placing: boolean; landing: boolean;
};
const EMPTY: State = { mode: 'idle', name: '', home: null, start: { x: 0, y: 0 }, take: null, reading: null, pauses: false, version: 'clean', speed: 1, bounce: null, wrong: false, note: '', id: '', hover: null, placing: false, landing: false };
const PIECE = '[data-piece]';

export class Session {
  state = EMPTY; saved = 0; trail: SVGPolylineElement | null = null;
  private el: HTMLElement | null = null; private past: { s: State; el: HTMLElement | null }[] = []; private future: { s: State; el: HTMLElement | null }[] = [];
  private subs = new Set<() => void>(); private raf = 0; private began = 0; private drag: { id: number; from: Point; base: Point; samples: Sample[]; kind: 'place' | 'act'; before: State; moved: boolean } | null = null;
  private left = true; private released: Point = { x: 0, y: 0 }; private paused = false; private offs: (() => void)[] = []; private saver = 0;

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } };
  get = () => this.state;
  private set(p: Partial<State>) { this.state = { ...this.state, ...p }; this.subs.forEach(f => f()) }
  get spec(): Spec | null { const s = this.state, v = s.reading && ((s.pauses && s.reading.kept) || s.reading.joined); return v ? adjust(v[s.version], s.speed, s.bounce) : null }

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
  private put(p: Point | null) { if (this.el) this.el.style.translate = p && (p.x || p.y) ? `${p.x}px ${p.y}px` : '' }
  private measure() { if (!this.el || this.drag) return; const was = this.el.style.translate; this.el.style.translate = ''; const r = this.el.getBoundingClientRect(); this.el.style.translate = was; this.set({ home: { x: r.x, y: r.y, w: r.width, h: r.height } }) }
  private piece(t: EventTarget | null) { return t instanceof Element && !t.closest('[data-tool]') ? t.closest<HTMLElement>(PIECE) : null }
  private inside(e: Point, off: Point) { const h = this.state.home; return !!h && e.x >= h.x + off.x && e.x <= h.x + off.x + h.w && e.y >= h.y + off.y && e.y <= h.y + off.y + h.h }

  /** The start is off the page, so there is nothing to grab there. */
  get away() { const h = this.state.home, o = this.state.start; if (!h) return false; const w = Math.min(innerWidth, h.x + o.x + h.w) - Math.max(0, h.x + o.x), v = Math.min(innerHeight, h.y + o.y + h.h) - Math.max(0, h.y + o.y); return w < 24 || v < 24 }

  private remember(s = this.state) { this.past.push({ s: { ...s, hover: null, placing: false, landing: false }, el: this.el }); if (this.past.length > 100) this.past.shift(); this.future = [] }
  private restore(from: typeof this.past, to: typeof this.past) {
    const b = from.pop(); if (!b) return; this.cancelDrag(); to.push({ s: this.state, el: this.el }); if (b.el !== this.el) this.select(b.el); this.state = b.s; this.set({}); this.show(); if (b.s.mode === 'playing') this.save();
  }
  undo = () => this.restore(this.past, this.future);
  redo = () => this.restore(this.future, this.past);
  private select(el: HTMLElement | null) { cancelAnimationFrame(this.raf); this.put(null); this.el?.classList.remove('syz-live'); this.el = el; el?.classList.add('syz-live') }
  /** Puts the element where the current step wants it. */
  private show() { cancelAnimationFrame(this.raf); this.paused = false; const m = this.state.mode; if (m === 'playing') this.play(); else this.put(m === 'ready' ? this.state.start : null) }

  private pick(el: HTMLElement) {
    const before = this.state; this.remember(before); this.select(el); const r = el.getBoundingClientRect();
    this.state = { ...EMPTY, version: before.version, mode: 'picked', name: el.dataset.piece!, home: { x: r.x, y: r.y, w: r.width, h: r.height } }; this.set({});
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest('[data-tool]'))) return;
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
    const d = this.drag; if (!d || d.id !== e.pointerId) return;
    const all = e.getCoalescedEvents?.() ?? []; for (const q of all.length ? all : [e]) { const l = d.samples[d.samples.length - 1]; if (q.timeStamp >= l.t) d.samples.push({ t: q.timeStamp, x: d.base.x + q.clientX - d.from.x, y: d.base.y + q.clientY - d.from.y }) }
  };

  private move = (e: PointerEvent) => {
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
      if (over && !this.paused) { this.paused = true; this.put(s.start) } else if (!over && this.paused) { this.paused = false; this.began = performance.now() }
    }
  };

  /** Close enough to its normal place to mean "ends there". */
  private lands(v: Sample[]) { const e = v[v.length - 1]; let reach = 0; for (const q of v) reach = Math.max(reach, Math.hypot(q.x, q.y)); return Math.hypot(e.x, e.y) <= Math.min(44, Math.max(10, reach * 0.2)) }

  private up = (e: PointerEvent) => {
    const d = this.drag; if (!d || d.id !== e.pointerId) return; e.stopPropagation(); this.ignoreClick(60); this.sample(e); this.drag = null; const s = this.state;
    const l = d.samples[d.samples.length - 1]; if (e.timeStamp > l.t) d.samples.push({ t: e.timeStamp, x: l.x, y: l.y });
    if (d.kind === 'place') { if (!d.moved) { this.state = { ...d.before, placing: false }; this.set({}); return } this.remember(d.before); this.set({ mode: 'ready', placing: false, start: { x: Math.round(s.start.x), y: Math.round(s.start.y) } }); this.put(this.state.start); return }
    const take: Take = { samples: d.samples, entrance: this.lands(d.samples) }, reading = d.moved ? understand(take) : null;
    if (!reading) { this.state = { ...d.before, landing: false, note: d.moved ? 'That was too small to read. Move it a little further.' : d.before.note }; this.set({}); this.show(); return }
    this.remember(d.before); this.released = { x: e.clientX, y: e.clientY }; this.left = false; const now = new Date();
    this.set({ mode: 'playing', take, reading, pauses: false, speed: 1, bounce: null, wrong: false, note: '', landing: false, id: `${now.toISOString().replace(/[^\dT]/g, '').slice(0, 15)}-${Math.random().toString(36).slice(2, 6)}` }); this.play(); this.save(0);
  };

  private cancelDrag() { const d = this.drag; if (!d) return false; this.drag = null; this.ignoreClick(400); this.state = { ...d.before, placing: false, landing: false }; this.set({}); this.show(); return true }
  escape = () => { if (this.cancelDrag() || this.state.mode === 'idle') return; this.remember(); this.select(null); this.state = { ...EMPTY, version: this.state.version }; this.set({}) };
  startHere = () => { if (this.state.mode !== 'picked') return; this.remember(); this.set({ mode: 'ready', start: { x: 0, y: 0 } }); this.put(this.state.start) };
  again = () => { if (this.state.mode !== 'playing') return; this.remember(); this.set({ mode: 'ready' }); this.show() };
  moveStart = () => { if (this.state.mode !== 'playing' && this.state.mode !== 'ready') return; this.remember(); this.set({ mode: 'picked' }); this.put(this.state.start) };
  choose = (version: VersionId) => { if (!this.state.reading || version === this.state.version) return; this.remember(); this.set({ version, bounce: null, speed: 1 }); this.began = performance.now(); this.save() };
  keepPauses = (pauses: boolean) => { if (this.state.mode !== 'playing' || !this.state.reading?.kept || pauses === this.state.pauses) return; this.remember(); this.set({ pauses }); this.began = performance.now(); this.save() };
  grab = () => this.remember();
  tune = (p: { speed?: number; bounce?: number }) => { this.set(p); this.save() };
  mark = () => { this.set({ wrong: !this.state.wrong }); this.save(0) };

  private key = (e: KeyboardEvent) => {
    if (e.key === 'Alt') { document.documentElement.classList.add('picking'); e.preventDefault(); return }
    const k = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return }
    if (e.metaKey || e.ctrlKey) return;
    if (k === 'escape') this.escape(); else if (k === '1') this.choose('clean'); else if (k === '2') this.choose('close'); else if (k === '3') this.choose('snappy'); else if (k === 's') this.startHere(); else if (k === 'r') this.again(); else if (k === 'p') this.keepPauses(!this.state.pauses); else return; e.preventDefault();
  };

  /** Plays the chosen version over and over, with a short rest at each end. */
  private play() {
    cancelAnimationFrame(this.raf); this.began = performance.now() + 60;
    const go = (now: number) => { const s = this.spec; if (!s) return; if (!this.paused) { const T = total(s), t = (now - this.began) / 1000 - 0.28; if (t > T + 0.65) this.began = now; this.put(at(s, Math.max(0, Math.min(t, T)))) } this.raf = requestAnimationFrame(go) }; this.raf = requestAnimationFrame(go);
  }

  private async api(method: string, body?: unknown) { try { const r = await fetch('/__takes', { method, body: body ? JSON.stringify(body) : undefined }); if (r.ok) { this.saved = (await r.json()).count; this.set({}) } } catch { /* saving is a convenience */ } }
  private save(wait = 500) { clearTimeout(this.saver); const go = () => { const s = this.state; if (s.take) void this.api('POST', { id: s.id, name: s.name, home: s.home, start: s.start, take: s.take, version: s.version, pauses: s.pauses, speed: s.speed, bounce: s.bounce, wrong: s.wrong }) }; if (wait) this.saver = window.setTimeout(go, wait); else go() }
  forget = () => this.api('DELETE');
}
