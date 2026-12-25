import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Spec, VersionId } from '../engine/types.ts';
import { at, still, total } from '../engine/play.ts'; import { bounceOf, describe } from '../engine/understand.ts'; import { toCss, toMotion, toNote } from '../engine/export.ts';
import type { LeadId } from '../engine/layers.ts'; import { Session, type State } from './session.ts';

const session = new Session(), VERSIONS: [VersionId, string, string][] = [['clean', 'Clean', 'the simplest match'], ['close', 'Close', 'nearer to your hand'], ['snappy', 'Snappy', 'at interface speed']];
if (import.meta.env.DEV) (window as any).__syzygy = session;
const Key = ({ children }: { children: ReactNode }) => <kbd>{children}</kbd>;

export function Tool() {
  const s = useSyncExternalStore(session.subscribe, session.get), [open, setOpen] = useState<'code' | 'layers' | null>(null), live = s.mode === 'playing' || s.mode === 'refining';
  useEffect(() => session.attach(), []);
  useEffect(() => { if (!live) setOpen(null) }, [live]);
  useLayoutEffect(() => { document.documentElement.dataset.grip = s.mode === 'acting' || s.mode === 'refining' || s.mode === 'setting' ? s.grip ?? '' : ''; session.settle() }, [s, open]);
  return <div data-tool-root><Overlay s={s} />{s.mode !== 'idle' && <><Handles s={s} /><Label s={s} /></>}
    <section className="dock" data-tool aria-label="Syzygy">{live ? <Playing s={s} open={open} setOpen={setOpen} /> : <Guide s={s} />}</section></div>;
}

const HANDLES: [string, string][] = [['nw', 'Resize'], ['ne', 'Resize'], ['se', 'Resize'], ['sw', 'Resize'], ['turn', 'Rotate']];
/** Like in a design tool: corners resize, the round handle rotates. */
function Handles({ s }: { s: State }) {
  return <div className={`frame ${s.mode} ${s.landing ? 'near' : ''} ${s.nudge ? `nudge-${s.nudge}` : ''}`} data-tool ref={e => { session.frame = e }} aria-hidden>
    {HANDLES.map(([id, title]) => <i key={id} data-handle={id} className={id} title={s.mode === 'playing' ? `${title}: acts out just that part again` : title} />)}
  </div>;
}

/** What is going on right now, beside the element. */
function Label({ s }: { s: State }) {
  const what = { move: 'movement', scale: 'size', rotate: 'rotation' }[s.grip ?? 'move'], rec = s.mode === 'acting' || s.mode === 'refining';
  return <div className={`label ${rec ? 'rec' : s.mode}`} data-tool ref={e => { session.label = e }}>
    <i className="lamp" aria-hidden /><b role="status">{rec ? (s.landing && s.grip === 'move' ? 'Let go to land' : `Recording ${what}`) : s.mode === 'setting' ? 'Setting start' : s.mode === 'ready' ? 'Ready' : 'Playing'}</b>
    {s.mode === 'setting' && <><Switch on={s.fade} set={session.setFade}>Fade</Switch>
      {s.back && <button onClick={session.perform}>Perform again</button>}<button className="main" onClick={s.back ? session.done : session.perform}>{s.back ? 'Done' : 'Perform'} <Key>↵</Key></button></>}
    {(s.mode === 'ready' || s.mode === 'playing') && <button onClick={session.editStart}>Edit start</button>}
    {s.mode === 'playing' && <button onClick={session.again}>Perform again <Key>R</Key></button>}
  </div>;
}
const Switch = ({ on, set, children }: { on: boolean; set: () => void; children: ReactNode }) => <button className="switch" role="switch" aria-checked={on} onClick={set}><i aria-hidden />{children}</button>;

function Guide({ s }: { s: State }) {
  const n = s.name.toLowerCase(), text: Record<string, ReactNode> = {
    idle: <>Hold <Key>⌥ Option</Key> and click something on the page to animate it.</>,
    setting: <>Put the {n} the way it should begin: move it, resize it, tilt it.</>,
    ready: session.away ? <>It starts off the page. Press anywhere and bring it in.</> : <>Now act it out: move the {n}, pull a corner or turn the round handle.</>,
    acting: s.landing ? <>Let go to end in its normal place.</> : <>Go as slowly as you like. Let go when it’s done.</> };
  return <div className={`guide ${s.mode}`}><p>{s.note || text[s.mode]}</p><div className="side">{s.mode === 'idle' ? <Forget /> : <span className="hint"><Key>esc</Key> {s.back ? 'goes back' : 'cancels'}</span>}</div></div>;
}

const TRACKS: [LeadId, string][] = [['move', 'Movement'], ['scale', 'Size'], ['rotate', 'Rotation']];
/** For those who want them: one row for each part, all on the same stretch of time. */
function Tracks({ s }: { s: State }) {
  const spec = session.spec!, parts = session.parts, busy = s.mode === 'refining';
  return <div className="tracks">
    {TRACKS.map(([id, name]) => {
      const there = parts[id] !== null, muted = s.muted[id], low = name.toLowerCase();
      return <div key={id} role="group" aria-label={name} className={`track ${id} ${busy && s.grip === id ? 'rec' : ''} ${muted ? 'muted' : ''}`}>
        <b><i aria-hidden />{name}</b>
        {there ? <div className="lane"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{id !== 'move' && <line x1="0" x2="100" y1="50" y2="50" />}<polyline points={session.line(id)} /></svg>{id !== 'move' && <span>{parts[id]}</span>}</div>
          : <button className="add" disabled={busy} onClick={() => session.redoPart(id)}>Add {low}</button>}
        <div className="acts">{there && <>
          <button disabled={busy} onClick={() => session.redoPart(id)} aria-label={`Redo ${low}`}>Redo</button>
          <button disabled={busy} aria-pressed={muted} aria-label={`Mute ${low}`} onClick={() => session.mute(id)}>{muted ? 'Muted' : 'Mute'}</button>
          <button disabled={busy} aria-label={`Delete ${low}`} onClick={() => session.remove(id)}>Delete</button></>}</div>
      </div>;
    })}
    <div className="time" aria-hidden><i ref={e => { session.head = e }} /></div>
    <div className="fades"><Switch on={s.fade} set={session.setFade}>Fade in</Switch><Switch on={s.fadeOut} set={session.fadeOut}>Fade out</Switch>
      <small>{total(spec) < 1 ? `${Math.round(total(spec) * 1000)} ms` : `${total(spec).toFixed(2)} s`} in all</small></div>
  </div>;
}

function Forget() {
  const [sure, setSure] = useState(false), n = session.saved; if (!n) return null;
  return <button className="quiet" onBlur={() => setSure(false)} onClick={() => { if (sure) { void session.forget(); setSure(false) } else setSure(true) }}>{sure ? `Delete ${n} for good?` : `Delete saved takes (${n})`}</button>;
}

function Slider({ label, value, shown, min, max, step, set }: { label: string; value: number; shown: string; min: number; max: number; step: number; set: (v: number) => void }) {
  return <label className="slider"><span>{label}</span><output>{shown}</output><input type="range" aria-label={label} aria-valuetext={shown} min={min} max={max} step={step} value={value} style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }} onPointerDown={session.grab} onChange={e => set(+e.target.value)} /></label>;
}

function Playing({ s, open, setOpen }: { s: State; open: 'code' | 'layers' | null; setOpen: (v: 'code' | 'layers' | null) => void }) {
  const spec = session.spec!, base = session.base!, bounce = s.bounce ?? bounceOf(base), T = Math.max(...[base.x, base.y].map(k => (k.kind === 'spring' && k.from !== k.to ? k.visual : 0))) || base.duration, said = describe(spec, `The ${s.name.toLowerCase()}`);
  const hint = s.mode === 'refining' ? 'The rest replays while you hold. Let go when it’s done.' : s.note || (s.nudge ? `Grab ${s.nudge === 'scale' ? 'a corner' : 'the round handle'} on the ${s.name.toLowerCase()} and act it out.` : 'To add or redo a pop or a wobble, hold a handle while it plays.');
  return <>
    {open === 'code' && <Code spec={spec} name={s.name} />}{open === 'layers' && <Tracks s={s} />}
    <div className="panel">
      <div className="heard"><p role="status" className={said.length > 110 ? 'long' : ''}>{said}</p><p className={`tip ${s.note || s.nudge || s.mode === 'refining' ? 'on' : ''}`}>{hint}</p>
        <div className="row"><button className="quiet" aria-pressed={s.wrong} onClick={session.mark}>{s.wrong ? 'Marked as misunderstood' : 'Not what I meant'}</button></div></div>
      <div className="pick"><div className="versions" role="radiogroup" aria-label="Version">{VERSIONS.map(([id, title, sub], i) => <button key={id} role="radio" aria-checked={s.version === id} onClick={() => session.choose(id)}><b>{title}</b><Key>{i + 1}</Key><small>{sub}</small></button>)}</div>
        {s.reading?.kept && !s.gone && <div className="pauses" role="radiogroup" aria-label="Pauses"><span>Pauses</span>{[false, true].map(on => <button key={String(on)} role="radio" aria-checked={s.pauses === on} onClick={() => session.keepPauses(on)}>{on ? 'On' : 'Off'}</button>)}<Key>P</Key></div>}
      </div>
      <div className="sliders">
        <Slider label="Speed" value={Math.log2(s.speed)} shown={T < 1 ? `${Math.round(T * 1000)} ms` : `${T.toFixed(2)} s`} min={-2} max={3} step={0.05} set={v => session.tune({ speed: 2 ** v })} />
        <Slider label="Bounce" value={bounce} shown={`${Math.round(bounce * 100)}%`} min={0} max={0.8} step={0.01} set={v => session.tune({ bounce: v })} />
      </div>
      <div className="ends"><button className="go" aria-expanded={open === 'code'} onClick={() => setOpen(open === 'code' ? null : 'code')}>{open === 'code' ? 'Hide code' : 'Get code'}</button><button className="quiet" aria-expanded={open === 'layers'} onClick={() => setOpen(open === 'layers' ? null : 'layers')}>Layers</button></div>
    </div>
  </>;
}

const TABS: [string, (s: Spec, n: string) => string][] = [['Motion for React', toMotion], ['CSS', toCss], ['For your agent', toNote]];
function Code({ spec, name }: { spec: Spec; name: string }) {
  const [tab, setTab] = useState(0), [said, say] = useState(''), text = TABS[tab][1](spec, name), copy = async () => { try { await navigator.clipboard.writeText(tab === 2 ? text : `${text}\n/*\nFor your agent:\n${toNote(spec, name)}*/\n`); say('Copied') } catch { say('Copying was blocked. Select the text instead.') } setTimeout(() => say(''), 1800) };
  return <div className="code"><header><div role="tablist">{TABS.map(([t], i) => <button key={t} role="tab" aria-selected={i === tab} onClick={() => setTab(i)}>{t}</button>)}</div><button className="copy" onClick={copy}>{said || 'Copy'}</button></header><pre tabIndex={0}>{text}</pre></div>;
}

function Overlay({ s }: { s: State }) {
  const line = useRef<SVGPolylineElement>(null), h = s.home, spec = s.mode === 'playing' ? session.spec : null; useEffect(() => { session.trail = line.current }, []);
  const box = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x - 4, y: r.y - 4, width: r.w + 8, height: r.h + 8, rx: 14 }), o = s.start, set = !!(o.x || o.y || o.rotate || o.scale !== 1);
  const goes = spec && !(still(spec.x) && still(spec.y)), pts: { x: number; y: number }[] = []; if (goes && h) { const T = total(spec), n = 160; for (let i = 0; i <= n; i++) { const p = at(spec, (i / n) * T); pts.push({ x: h.x + h.w / 2 + p.x, y: h.y + h.h / 2 + p.y }) } }
  // Dots at equal moments: close together where it is slow.
  const dots = goes && h ? Array.from({ length: 25 }, (_, i) => { const p = at(spec, (i / 24) * total(spec)); return { x: h.x + h.w / 2 + p.x, y: h.y + h.h / 2 + p.y } }) : [];
  return <><output className={`meter ${s.mode} ${s.landing ? 'near' : ''}`} hidden={!s.grip || s.grip === 'move'} ref={e => { session.meter = e }} /><svg className="overlay" data-tool-root aria-hidden>
    {h && s.mode !== 'idle' && s.mode !== 'playing' && (set || s.mode === 'acting' || s.mode === 'refining') ? <rect className={`home ${s.landing ? 'near' : ''}`} x={h.x} y={h.y} width={h.w} height={h.h} /> : null}
    {h && s.mode === 'playing' && set ? <rect className="start" x={-h.w / 2} y={-h.h / 2} width={h.w} height={h.h} transform={`translate(${h.x + h.w / 2 + o.x} ${h.y + h.h / 2 + o.y}) rotate(${o.rotate}) scale(${o.scale})`} /> : null}
    <polyline ref={line} className="hand" style={{ opacity: s.mode === 'acting' && s.grip === 'move' ? 1 : s.mode === 'playing' && s.lead === 'move' ? 0.3 : 0 }} />
    {pts.length > 0 && <polyline className="path" points={pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} />}
    {dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={2.6} />)}
    {s.hover && <g><rect className="aim" {...box(s.hover.rect)} /><foreignObject x={s.hover.rect.x - 4} y={Math.max(2, s.hover.rect.y - 34)} width="260" height="28"><span className="tag">{s.hover.name}</span></foreignObject></g>}
  </svg></>;
}
