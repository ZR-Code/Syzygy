import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from 'react';
import type { Spec, VersionId } from '../engine/types.ts'; import { bounceOf, describe } from '../engine/understand.ts'; import type { Effects, Feel, LeadId } from '../engine/layers.ts'; import { toCss, toMotion, toNote, type Group } from '../engine/export.ts';
import { Session, type At, type State } from './session.ts';

const session = new Session(), VERSIONS: [VersionId, string, string][] = [['clean', 'Clean', 'the simplest'], ['close', 'Close', 'most like your hand'], ['snappy', 'Snappy', 'quick']];
if (import.meta.env.DEV) (window as any).__syzygy = session;
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const FORMATS: [string, (s: Spec, n: string, g?: Group) => string][] = [['Motion', toMotion], ['CSS', toCss], ['For an agent', toNote]];

export function Tool() {
  const s = useSyncExternalStore(session.subscribe, session.get), [more, setMore] = useState(false), [format, setFormat] = useState(0), [code, setCode] = useState(false), adjusting = s.mode === 'playing' || s.mode === 'live';
  useEffect(() => session.attach(), []);
  useEffect(() => { if (!adjusting) { setMore(false); setCode(false) } }, [adjusting]);
  useLayoutEffect(() => { const d = document.documentElement.dataset; d.grip = s.grip ?? ''; d.choosing = String(s.mode === 'choosing'); session.settle() }, [s]);
  return <div data-tool-root><Overlay s={s} />{s.name && <Handles s={s} />}
    <section className={`dock ${s.mode} ${adjusting && more ? 'open' : ''}`} data-tool aria-label="Syzygy">
      {adjusting && more && <More s={s} format={format} setFormat={setFormat} code={code} setCode={setCode} />}
      {adjusting && more && code && <pre tabIndex={0}>{FORMATS[format][1](session.spec!, s.name, session.group)}</pre>}
      {s.name ? <Steps s={s} more={adjusting ? <button className="plain" aria-expanded={more} onClick={() => setMore(!more)}>More</button> : null} /> : null}
      <Now s={s} />
      {adjusting && <><PlayBar s={s} /><div className="last">{session.leg ? <Leg s={s} /> : <div className="versions" role="radiogroup" aria-label="Version">{VERSIONS.map(([id, title, sub]) => <button key={id} role="radio" aria-checked={s.version === id} onClick={() => session.choose(id)}><b>{title}</b> <small>{sub}</small></button>)}</div>}
        {s.at === null && <button className="plain" aria-pressed={s.adding} onClick={() => session.adding()}><Icon d="M3 6h8v8H3zM7 3h10v9" />{s.others.length ? `${s.others.length + 1} together` : 'Add others'}</button>}<Copy s={s} format={format} blocked={() => { setMore(true); setCode(true) }} /></div></>}
    </section></div>;
}

/** Where you are. Going back never loses the animation. */
function Steps({ s, more }: { s: State; more: ReactNode }) {
  const step = s.mode === 'setting' ? 0 : s.mode === 'ready' || s.mode === 'acting' ? 1 : 2, done = !!s.reading, go = [session.toStart, session.toPerform, session.toAdjust];
  return <div className="top-row"><ol className="steps">{['Set the start', 'Perform', 'Adjust'].map((t, i) => <li key={t}><button aria-current={i === step ? 'step' : undefined} disabled={i === 2 && !done} onClick={i === step ? undefined : go[i]}><i aria-hidden>{i + 1}</i>{t}</button></li>)}</ol>
    <div>{more}<button className="plain" onClick={session.undo} disabled={!session.canUndo}><Icon d="M7 4 3.500 7.500 7 11M4 7.500h8a4.500 4.500 0 0 1 0 9H8" />Undo</button><button className="plain" onClick={session.close}><Icon d="M5 5l10 10M15 5 5 15" />Close</button></div></div>;
}

const EFFECTS: [keyof Effects, string][] = [['blur', 'Blur'], ['radius', 'Corners'], ['color', 'Color']], WHAT: Partial<Record<LeadId, string>> = { rotate: 'angle', scale: 'size', scaleX: 'width', scaleY: 'height', move: 'path' };
/** One sentence: what to do next, and what can be done about it right here. */
function Now({ s }: { s: State }) {
  const n = s.name.toLowerCase(), o = s.start, away = session.away, moved = o.x || o.y, on = s.mode === 'playing' ? session.on : null, what = WHAT[s.grip ?? 'scale'], paused = s.mode === 'playing' && s.at !== null, bar = paused ? session.bar : null, t = paused ? session.progress : 0, rests = s.reading?.kept ? s.reading.clock.rests.length : 0;
  if (s.adding) return <Together s={s} />; if (paused && s.fx) return <Effect key={s.fx} s={s} id={s.fx} />;
  const T = bar ? session.length : 1, zone = bar && s.at !== 0 && s.at !== 'end' ? (t * T < bar.start - 0.001 ? 'Before it moves. ' : t * T > bar.land + 0.001 ? 'After it lands. ' : '') : '', travels = s.lead === 'move';
  const text = s.note || { idle: 'Press Animate to begin.', choosing: 'Click what you want to animate.',
    setting: moved ? 'Resize, stretch or turn it too, if it should begin that way.' : session.inner ? `Drag the ${n} to where it should begin. Double-click to pick something inside it.` : `Drag the ${n} to where it should begin. Or leave it there.`,
    ready: away ? 'It starts off the page. Press anywhere and drag it in.' : moved ? `Now drag the ${n} into place, the way it should move.` : `Move the ${n}, or pull a handle.`,
    acting: s.landing ? 'Let go to end in its normal place.' : 'Recording. Let go when it’s done.',
    live: `Recording the ${what}. Let go when it’s done.`,
    playing: s.grip ? (s.grip === 'move' ? 'Bending its path here.' : `Setting the ${what} at this moment.`) : s.at === null ? (rests ? `${rests} ${rests > 1 ? 'pauses' : 'pause'} ${s.pauses ? 'kept' : `removed. Keep ${rests > 1 ? 'them' : 'it'}?`}` : 'Pause anywhere to change that moment. Or hold a handle while it plays to record.') : on === 0 ? 'This is the start. Move, resize, stretch or turn it.' : on === 'end' ? `This is the end. ${travels ? 'Move, resize' : 'Resize'}, stretch or turn it.` : zone ? `${zone}Resize, stretch or turn it.` : travels ? 'Drag it to bend its path. Or resize, stretch or turn it.' : 'Resize, stretch or turn it at this moment.' }[s.mode];
  return <div className="now"><p role="status">{(s.mode === 'acting' || s.mode === 'live') && <i className="rec" aria-hidden />}{text}</p>
    {(s.mode === 'idle' || s.mode === 'choosing') && <div className="here">{s.mode === 'idle' && !!session.saved && session.last && <button className="plain" onClick={() => void session.load(session.last)}>Open the last one</button>}<button className="main big" aria-pressed={s.mode === 'choosing'} onClick={session.animate}>{s.mode === 'choosing' ? 'Cancel' : 'Animate'}</button></div>}
    {s.mode === 'setting' && <button className="main big" onClick={s.back ? session.toAdjust : session.toPerform}>{s.back ? 'Done' : 'Next'}</button>}
    {s.mode === 'playing' && !paused && !!rests && !s.note && <button className="main" onClick={() => session.keepPauses(!s.pauses)}>{s.pauses ? `Remove ${rests > 1 ? 'them' : 'it'}` : `Keep ${rests > 1 ? 'them' : 'it'}`}</button>}
    {paused && !s.grip && <div className="here">{EFFECTS.map(([id, t]) => <button key={id} className="plain" onClick={() => session.openFx(id)}>{t}</button>)}{typeof on === 'number' && on !== 0 && <button className="plain" aria-label="Delete pose" title="Delete pose" onClick={session.drop}><Icon d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.600L14 6" /></button>}</div>}</div>;
}
/** The control of one effect, at the moment it is paused on. */
function Effect({ s, id }: { s: State; id: keyof Effects }) {
  const v = session.value(id), top = id === 'blur' ? 24 : Math.max(24, Math.round(Math.min(s.home!.w, s.home!.h) / 2)), name = EFFECTS.find(q => q[0] === id)![1];
  return <div className="now">{id === 'color' ? <label className="tint"><span>{s.own?.paint === 'color' ? 'Text color' : 'Color'} at this moment</span><input type="color" value={v as string} onPointerDown={session.hold} onChange={e => session.effect(id, e.target.value)} /></label>
    : <Slider label={`${name} at this moment`} value={Math.min(top, v as number)} shown={`${Math.round(v as number)} px`} min={0} max={top} step={1} set={q => session.effect(id, q)} />}<button className="main" onClick={() => session.openFx(null)}>Done</button></div>;
}
/** Other elements that do the same. */
function Together({ s }: { s: State }) {
  const n = s.others.length, more = session.alike.length;
  return <div className="now">{n ? <Slider label={s.gap ? `${n + 1} together, one after another` : `${n + 1} at the same time`} value={s.gap} shown={`${Math.round(s.gap * 1000)} ms apart`} min={0} max={0.5} step={0.01} set={session.spread} /> : <p role="status">Click what should do the same.</p>}
    <div className="here">{!!more && <button className="plain" onClick={session.addAlike}>{`Add ${more} more like it`}</button>}<button className="main" onClick={() => session.adding(false)}>Done</button></div></div>;
}
const FEELS: [Feel | undefined, string][] = [[undefined, 'Original'], ['smooth', 'Smooth'], ['soft', 'Soft end'], ['rush', 'Speeds up'], ['bouncy', 'Bouncy']];
/** The step it is paused on: how it feels and how long it takes. */
function Leg({ s }: { s: State }) {
  const l = session.leg!, off = s.mode === 'live';
  return <div className="leg"><span>{l.rest ? 'This pause' : l.of > 1 ? `Step ${l.n} of ${l.of}` : 'Movement'}</span>{!l.rest && <div className="versions" role="radiogroup" aria-label="Feel of this step">{FEELS.map(([id, t]) => <button key={t} role="radio" aria-checked={l.edit?.feel === id} disabled={off} onClick={() => session.feel(id)}>{t}</button>)}</div>}
    <div className="time"><button aria-label="Shorter" title="Shorter" onClick={() => session.hurry(1.25)}><Icon d="M5 10h10" /></button><output>{Math.round((l.till - l.at) * 1000)} ms</output><button aria-label="Longer" title="Longer" onClick={() => session.hurry(0.8)}><Icon d="M5 10h10M10 5v10" /></button></div></div>;
}

/** Like a video player. Dots are poses. */
function PlayBar({ s }: { s: State }) {
  const line = useRef<HTMLDivElement>(null), held = useRef<{ dot: boolean; x: number; moved: boolean } | null>(null), live = s.mode === 'live', paused = s.at !== null, dots = session.dots, now = paused ? Math.round(session.toBar(session.progress) * 100) : 0, zone = session.bar, wide = zone.to - zone.from, before = ((zone.start - zone.from) / wide) * 100, after = ((zone.to - zone.land) / wide) * 100, leg = session.leg;
  const u = (e: PointerEvent) => { const r = line.current!.getBoundingClientRect(); return session.fromBar(Math.min(1, Math.max(0, (e.clientX - r.x) / r.width))) }, name = (at: At, i: number) => (at === 0 ? 'Start' : at === 'end' ? 'End' : `Pose ${i}`);
  const down = (e: PointerEvent, at?: At) => { if (e.button || live) return; e.stopPropagation(); line.current!.setPointerCapture(e.pointerId); held.current = { dot: typeof at === 'number' && at !== 0, x: e.clientX, moved: false }; if (at === undefined) session.scrub(u(e)); else session.goTo(at) };
  const move = (e: PointerEvent) => { const h = held.current; if (!h) return; if (!h.moved) { if (Math.abs(e.clientX - h.x) < 4) return; h.moved = true; if (h.dot) session.hold() } if (h.dot) session.shift(u(e)); else session.scrub(u(e)) }, up = () => { const h = held.current; held.current = null; if (h?.dot && h.moved) session.letGo() };
  return <div className="player"><button className="play" disabled={live} aria-label={paused ? 'Play' : 'Pause'} title="Space" onClick={session.toggle}><svg viewBox="0 0 20 20" width="22" height="22" fill="currentColor" aria-hidden><path d={paused ? 'M6 3.500v13L16.500 10Z' : 'M5 4h3.500v12H5zM11.500 4H15v12h-3.500z'} /></svg></button>
    <div className="bar" ref={line} onPointerDown={e => down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}><i className="zone" style={{ left: 0, width: `calc(${before}% - 3px)` }}>before</i>{session.legs.map((l, i) => { const a = session.toBar(l.from) * 100, b = session.toBar(l.to) * 100; return <div key={i} className={`rail ${l.rest ? 'rest' : ''} ${leg?.i === i ? 'on' : ''}`} style={{ left: `${a}%`, width: `calc(${b - a}% - ${i < session.legs.length - 1 ? 3 : 0}px)` }} /> })}<i className="zone" style={{ right: 0, width: `calc(${after}% - 3px)` }}>after</i>
      {dots.map((d, i) => <button key={i} className={`dot ${d.at === 0 || d.at === 'end' ? 'edge' : d.rest ? 'rest' : ''}`} aria-label={name(d.at, i)} aria-current={paused && d.at === s.at ? 'true' : undefined} style={{ left: `${session.toBar(d.u) * 100}%` }} onPointerDown={e => down(e, d.at)} onClick={e => { if (!e.detail) session.goTo(d.at) }} onKeyDown={e => { const by = { ArrowLeft: -0.01, ArrowRight: 0.01 }[e.key]; if (by && typeof d.at === 'number' && d.at !== 0) { e.preventDefault(); session.goTo(d.at); session.hold(); session.shift(d.u + by); session.letGo() } }} />)}
      <div className="head" ref={e => { session.head = e }} role="slider" tabIndex={0} aria-label="Moment" aria-valuemin={0} aria-valuemax={100} aria-valuenow={now} onKeyDown={e => { const by = { ArrowLeft: -0.02, ArrowRight: 0.02 }[e.key]; if (by) { e.preventDefault(); session.scrub(session.progress + by, 0) } }} /></div></div>;
}

function Copy({ s, format, blocked }: { s: State; format: number; blocked: () => void }) {
  const [said, say] = useState(''), copy = async () => { const spec = session.spec!, text = FORMATS[format][1](spec, s.name, session.group); try { await navigator.clipboard.writeText(format === 2 ? text : `${text}\n/*\nFor your agent:\n${toNote(spec, s.name, session.group)}*/\n`); say('Copied') } catch { say('Select it above'); blocked() } setTimeout(() => say(''), 1800) };
  return <button className="main copy" onClick={copy} disabled={s.mode === 'live'}>{said || 'Copy code'}</button>;
}

const Switch = ({ on, set, children }: { on: boolean; set: () => void; children: ReactNode }) => <button className="switch" role="switch" aria-checked={on} onClick={set}><i aria-hidden />{children}</button>;
/** Everything that isn't needed most of the time. */
function More({ s, format, setFormat, code, setCode }: { s: State; format: number; setFormat: (n: number) => void; code: boolean; setCode: (v: boolean) => void }) {
  const base = session.base, spec = session.spec!, bounce = s.bounce ?? bounceOf(base), T = Math.max(...[base.x, base.y].map(k => (k.kind === 'spring' && k.from !== k.to ? k.visual : 0))) || base.duration;
  return <div className="more">
    <div className="cols"><div><Slider label="Speed" value={Math.log2(s.speed)} shown={T < 1 ? `${Math.round(T * 1000)} ms` : `${T.toFixed(2)} s`} min={-2} max={3} step={0.05} set={v => session.tune({ speed: 2 ** v })} />
      <Slider label="Bounce" value={bounce} shown={`${Math.round(bounce * 100)}%`} min={0} max={0.8} step={0.01} set={v => session.tune({ bounce: v })} /></div>
      <div className="switches"><Switch on={s.fade || s.fadeIn} set={session.setFade}>Fade in</Switch><Switch on={s.fadeOut} set={session.fadeOut}>Fade out</Switch></div>
      <div className="switches">{([['move', 'Movement'], ['scale', 'Size'], ['scaleX', 'Width'], ['scaleY', 'Height'], ['rotate', 'Angle']] as const).filter(([id]) => s.muted[id] || (id === 'move' ? s.lead === 'move' || s.start.x || s.start.y : spec[id])).map(([id, t]) => <Switch key={id} on={!s.muted[id]} set={() => session.mute(id)}>{t}</Switch>)}</div></div>
    <div className="row"><span>Copy as</span><div className="formats" role="radiogroup" aria-label="Copy as">{FORMATS.map(([t], i) => <button key={t} role="radio" aria-checked={i === format} onClick={() => setFormat(i)}>{t}</button>)}</div><button className="plain" aria-expanded={code} onClick={() => setCode(!code)}>{code ? 'Hide code' : 'Show code'}</button><Forget /></div>
    <div className="row said"><p>{describe(spec, `The ${s.name.toLowerCase()}`)}</p><button className="plain" aria-pressed={s.wrong} onClick={session.wrong}>{s.wrong ? 'Marked as misunderstood' : 'Not what I meant'}</button></div>
  </div>;
}

const HANDLES: [string, string][] = [['nw', 'Resize'], ['ne', 'Resize'], ['se', 'Resize'], ['sw', 'Resize'], ['e', 'Stretch sideways'], ['s', 'Stretch up and down'], ['turn', 'Turn']];
/** Like in a design tool: corners resize, sides stretch, the round handle turns. */
function Handles({ s }: { s: State }) {
  return <div className={`frame ${s.mode} ${s.at !== null ? 'paused' : ''} ${s.landing ? 'near' : ''}`} data-tool ref={e => { session.frame = e }} aria-hidden>
    {HANDLES.map(([id, title]) => <i key={id} data-handle={id} className={id} title={title}>{id === 'turn' && <Icon d="M15.500 6.500A6.500 6.500 0 1 0 16.500 11M16 3v4h-4" />}</i>)}
  </div>;
}

function Forget() {
  const [sure, setSure] = useState(false), n = session.saved; if (!n) return null;
  return <button className="plain" onBlur={() => setSure(false)} onClick={() => { if (sure) { void session.forget(); setSure(false) } else setSure(true) }}>{sure ? `Delete ${n} for good?` : `Delete saved takes (${n})`}</button>;
}

function Slider({ label, value, shown, min, max, step, set }: { label: string; value: number; shown: string; min: number; max: number; step: number; set: (v: number) => void }) {
  return <label className="slider"><span>{label}</span><output>{shown}</output><input type="range" aria-label={label} aria-valuetext={shown} min={min} max={max} step={step} value={value} style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }} onPointerDown={session.hold} onChange={e => set(+e.target.value)} /></label>;
}

function Overlay({ s }: { s: State }) {
  const line = useRef<SVGPolylineElement>(null), way = useRef<SVGPolylineElement>(null), h = s.home, o = s.start, r = s.hover?.rect; useEffect(() => { session.trail = line.current; session.way = way.current }, []);
  const set = o.x || o.y || o.rotate || o.scale !== 1 || o.scaleX !== 1 || o.scaleY !== 1, home = h && (s.mode === 'acting' || ((s.mode === 'setting' || s.mode === 'ready') && set));
  return <><output className={`meter ${s.mode}`} hidden={!s.grip || s.grip === 'move'} ref={e => { session.meter = e }} /><svg className="overlay" data-tool-root aria-hidden>
    {home && <rect className={`home ${s.landing ? 'near' : ''}`} x={h.x} y={h.y} width={h.w} height={h.h} />}
    <polyline ref={way} className="way" style={{ opacity: s.mode === 'playing' && s.at !== null && s.lead === 'move' ? 1 : 0 }} />
    <polyline ref={line} className="hand" style={{ opacity: s.mode === 'acting' && s.grip === 'move' ? 1 : 0 }} />
    {r && <g><rect className="aim" x={r.x - 4} y={r.y - 4} width={r.w + 8} height={r.h + 8} rx={14} /><foreignObject x={r.x - 4} y={Math.max(2, r.y - 36)} width="260" height="30"><span className="tag">{s.hover!.name}</span></foreignObject></g>}
  </svg></>;
}
