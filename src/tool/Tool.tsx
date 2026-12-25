import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from 'react';
import type { Spec, VersionId } from '../engine/types.ts'; import { bounceOf, describe } from '../engine/understand.ts'; import { toCss, toMotion, toNote } from '../engine/export.ts';
import { Session, type At, type State } from './session.ts';

const session = new Session(), VERSIONS: [VersionId, string, string][] = [['clean', 'Clean', 'the simplest'], ['close', 'Close', 'most like your hand'], ['snappy', 'Snappy', 'quick']];
if (import.meta.env.DEV) (window as any).__syzygy = session;
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const FORMATS: [string, (s: Spec, n: string) => string][] = [['Motion', toMotion], ['CSS', toCss], ['For an agent', toNote]];

export function Tool() {
  const s = useSyncExternalStore(session.subscribe, session.get), [more, setMore] = useState(false), [format, setFormat] = useState(0), [code, setCode] = useState(false), adjusting = s.mode === 'playing' || s.mode === 'live';
  useEffect(() => session.attach(), []);
  useEffect(() => { if (!adjusting) { setMore(false); setCode(false) } }, [adjusting]);
  useLayoutEffect(() => { const d = document.documentElement.dataset; d.grip = s.grip ?? ''; d.choosing = String(s.mode === 'choosing'); session.settle() }, [s]);
  return <div data-tool-root><Overlay s={s} />{s.name && <Handles s={s} />}
    <section className={`dock ${s.mode}`} data-tool aria-label="Syzygy">
      {adjusting && more && <More s={s} format={format} setFormat={setFormat} code={code} setCode={setCode} />}
      {adjusting && more && code && <pre tabIndex={0}>{FORMATS[format][1](session.spec!, s.name)}</pre>}
      {s.name ? <Steps s={s} /> : null}
      <Now s={s} />
      {adjusting && <><PlayBar s={s} /><div className="last"><div className="versions" role="radiogroup" aria-label="Version">{VERSIONS.map(([id, title, sub]) => <button key={id} role="radio" aria-checked={s.version === id} onClick={() => session.choose(id)}><b>{title}</b> <small>{sub}</small></button>)}</div>
        <button className="plain" aria-expanded={more} onClick={() => setMore(!more)}>More</button><Copy s={s} format={format} blocked={() => { setMore(true); setCode(true) }} /></div></>}
    </section></div>;
}

/** Where you are. Going back never loses the animation. */
function Steps({ s }: { s: State }) {
  const step = s.mode === 'setting' ? 0 : s.mode === 'ready' || s.mode === 'acting' ? 1 : 2, done = !!s.reading, go = [session.toStart, session.toPerform, session.toAdjust];
  return <div className="top-row"><ol className="steps">{['Set the start', 'Perform', 'Adjust'].map((t, i) => <li key={t}><button aria-current={i === step ? 'step' : undefined} disabled={i === 2 && !done} onClick={i === step ? undefined : go[i]}><i aria-hidden>{i + 1}</i>{t}</button></li>)}</ol>
    <div><button className="plain" onClick={session.undo} disabled={!session.canUndo}><Icon d="M7 4 3.500 7.500 7 11M4 7.500h8a4.500 4.500 0 0 1 0 9H8" />Undo</button><button className="plain" onClick={session.close}><Icon d="M5 5l10 10M15 5 5 15" />Close</button></div></div>;
}

/** One sentence: what to do next. */
function Now({ s }: { s: State }) {
  const n = s.name.toLowerCase(), o = s.start, away = session.away, moved = o.x || o.y, on = s.mode === 'playing' ? session.on : null, what = s.grip === 'rotate' ? 'angle' : 'size';
  const text = s.note || { idle: 'Press Animate to begin.', choosing: 'Click what you want to animate.',
    setting: moved ? 'Resize or turn it too, if it should begin that way.' : `Drag the ${n} to where it should begin. Or leave it there.`,
    ready: away ? 'It starts off the page. Press anywhere and drag it in.' : moved ? `Now drag the ${n} into place, the way it should move.` : `Move the ${n}, or pull a corner or the round handle.`,
    acting: s.landing ? 'Let go to end in its normal place.' : 'Recording. Let go when it’s done.',
    live: `Recording the ${what}. Let go when it’s done.`,
    playing: s.at === null ? 'Pause where you want to change its size or angle.' : s.grip ? `Setting the ${what} at this moment.` : on === 0 ? 'This is the start. Resize, turn or move it.' : on === 'end' ? 'This is the end. Resize or turn it.' : on !== null ? 'Resize or turn it, or drag its dot to another moment.' : 'Resize or turn it to add a pose at this moment.' }[s.mode];
  return <div className="now"><p role="status">{(s.mode === 'acting' || s.mode === 'live') && <i className="rec" aria-hidden />}{text}</p>
    {(s.mode === 'idle' || s.mode === 'choosing') && <button className="main big" aria-pressed={s.mode === 'choosing'} onClick={session.animate}>{s.mode === 'choosing' ? 'Cancel' : 'Animate'}</button>}
    {s.mode === 'setting' && <button className="main big" onClick={s.back ? session.toAdjust : session.toPerform}>{s.back ? 'Done' : 'Next'}</button>}
    {typeof on === 'number' && on > 0 && !s.grip && <button className="plain" onClick={session.drop}><Icon d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.600L14 6" />Delete pose</button>}</div>;
}

/** Like a video player. Dots are poses. */
function PlayBar({ s }: { s: State }) {
  const line = useRef<HTMLDivElement>(null), held = useRef<{ dot: boolean; x: number; moved: boolean } | null>(null), live = s.mode === 'live', paused = s.at !== null, dots = session.dots, now = paused ? Math.round((dots.find(d => d.at === s.at)?.u ?? session.progress) * 100) : 0;
  const u = (e: PointerEvent) => { const r = line.current!.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.x) / r.width)) }, name = (at: At, i: number) => (at === 0 ? 'Start' : at === 'end' ? 'End' : `Pose ${i}`);
  const down = (e: PointerEvent, at?: At) => { if (e.button || live) return; e.stopPropagation(); line.current!.setPointerCapture(e.pointerId); held.current = { dot: typeof at === 'number' && at > 0, x: e.clientX, moved: false }; if (at === undefined) session.scrub(u(e)); else session.goTo(at) };
  const move = (e: PointerEvent) => { const h = held.current; if (!h) return; if (!h.moved) { if (Math.abs(e.clientX - h.x) < 4) return; h.moved = true; if (h.dot) session.hold() } if (h.dot) session.shift(u(e)); else session.scrub(u(e)) }, up = () => { const h = held.current; held.current = null; if (h?.dot && h.moved) session.letGo() };
  return <div className="player"><button className="play" disabled={live} aria-label={paused ? 'Play' : 'Pause'} onClick={session.toggle}><svg viewBox="0 0 20 20" width="22" height="22" fill="currentColor" aria-hidden><path d={paused ? 'M6 3.500v13L16.500 10Z' : 'M5 4h3.500v12H5zM11.500 4H15v12h-3.500z'} /></svg></button>
    <div className="bar" ref={line} onPointerDown={e => down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}><div className="rail" />
      {dots.map((d, i) => <button key={i} className={`dot ${d.at === 0 || d.at === 'end' ? 'edge' : ''}`} aria-label={name(d.at, i)} aria-current={paused && d.at === s.at ? 'true' : undefined} style={{ left: `${d.u * 100}%` }} onPointerDown={e => down(e, d.at)} onClick={e => { if (!e.detail) session.goTo(d.at) }} onKeyDown={e => { const by = { ArrowLeft: -0.01, ArrowRight: 0.01 }[e.key]; if (by && typeof d.at === 'number' && d.at > 0) { e.preventDefault(); session.goTo(d.at); session.hold(); session.shift(d.u + by); session.letGo() } }} />)}
      <div className="head" ref={e => { session.head = e }} role="slider" tabIndex={0} aria-label="Moment" aria-valuemin={0} aria-valuemax={100} aria-valuenow={now} onKeyDown={e => { const by = { ArrowLeft: -0.02, ArrowRight: 0.02 }[e.key]; if (by) { e.preventDefault(); session.scrub(session.progress + by, 0) } }} /></div></div>;
}

function Copy({ s, format, blocked }: { s: State; format: number; blocked: () => void }) {
  const [said, say] = useState(''), copy = async () => { const spec = session.spec!, text = FORMATS[format][1](spec, s.name); try { await navigator.clipboard.writeText(format === 2 ? text : `${text}\n/*\nFor your agent:\n${toNote(spec, s.name)}*/\n`); say('Copied') } catch { say('Select it above'); blocked() } setTimeout(() => say(''), 1800) };
  return <button className="main copy" onClick={copy} disabled={s.mode === 'live'}>{said || 'Copy code'}</button>;
}

const Switch = ({ on, set, children }: { on: boolean; set: () => void; children: ReactNode }) => <button className="switch" role="switch" aria-checked={on} onClick={set}><i aria-hidden />{children}</button>;
/** Everything that isn't needed most of the time. */
function More({ s, format, setFormat, code, setCode }: { s: State; format: number; setFormat: (n: number) => void; code: boolean; setCode: (v: boolean) => void }) {
  const base = session.base, spec = session.spec!, bounce = s.bounce ?? bounceOf(base), T = Math.max(...[base.x, base.y].map(k => (k.kind === 'spring' && k.from !== k.to ? k.visual : 0))) || base.duration;
  return <div className="more">
    <div className="cols"><div><Slider label="Speed" value={Math.log2(s.speed)} shown={T < 1 ? `${Math.round(T * 1000)} ms` : `${T.toFixed(2)} s`} min={-2} max={3} step={0.05} set={v => session.tune({ speed: 2 ** v })} />
      <Slider label="Bounce" value={bounce} shown={`${Math.round(bounce * 100)}%`} min={0} max={0.8} step={0.01} set={v => session.tune({ bounce: v })} /></div>
      <div className="switches"><Switch on={s.fade || s.fadeIn} set={session.setFade}>Fade in</Switch><Switch on={s.fadeOut} set={session.fadeOut}>Fade out</Switch>{s.reading?.kept && <Switch on={s.pauses} set={() => session.keepPauses(!s.pauses)}>Keep my pauses</Switch>}</div>
      <div className="switches">{([['move', 'Movement'], ['scale', 'Size'], ['rotate', 'Angle']] as const).map(([id, t]) => <Switch key={id} on={!s.muted[id]} set={() => session.mute(id)}>{t}</Switch>)}</div></div>
    <div className="row"><span>Copy as</span><div className="formats" role="radiogroup" aria-label="Copy as">{FORMATS.map(([t], i) => <button key={t} role="radio" aria-checked={i === format} onClick={() => setFormat(i)}>{t}</button>)}</div><button className="plain" aria-expanded={code} onClick={() => setCode(!code)}>{code ? 'Hide code' : 'Show code'}</button><Forget /></div>
    <div className="row said"><p>{describe(spec, `The ${s.name.toLowerCase()}`)}</p><button className="plain" aria-pressed={s.wrong} onClick={session.wrong}>{s.wrong ? 'Marked as misunderstood' : 'Not what I meant'}</button></div>
  </div>;
}

const HANDLES: [string, string][] = [['nw', 'Resize'], ['ne', 'Resize'], ['se', 'Resize'], ['sw', 'Resize'], ['turn', 'Turn']];
/** Like in a design tool: corners resize, the round handle turns. */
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
  const line = useRef<SVGPolylineElement>(null), h = s.home, o = s.start, r = s.hover?.rect; useEffect(() => { session.trail = line.current }, []);
  const set = o.x || o.y || o.rotate || o.scale !== 1, home = h && (s.mode === 'acting' || ((s.mode === 'setting' || s.mode === 'ready') && set));
  return <><output className={`meter ${s.mode}`} hidden={!s.grip || s.grip === 'move'} ref={e => { session.meter = e }} /><svg className="overlay" data-tool-root aria-hidden>
    {home && <rect className={`home ${s.landing ? 'near' : ''}`} x={h.x} y={h.y} width={h.w} height={h.h} />}
    <polyline ref={line} className="hand" style={{ opacity: s.mode === 'acting' && s.grip === 'move' ? 1 : 0 }} />
    {r && <g><rect className="aim" x={r.x - 4} y={r.y - 4} width={r.w + 8} height={r.h + 8} rx={14} /><foreignObject x={r.x - 4} y={Math.max(2, r.y - 36)} width="260" height="30"><span className="tag">{s.hover!.name}</span></foreignObject></g>}
  </svg></>;
}
