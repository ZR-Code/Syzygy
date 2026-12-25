import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Spec, VersionId } from '../engine/types.ts';
import { at, total } from '../engine/play.ts'; import { bounceOf, describe } from '../engine/understand.ts'; import { toCss, toMotion, toNote } from '../engine/export.ts';
import { Session, type State } from './session.ts';

const session = new Session(), VERSIONS: [VersionId, string, string][] = [['clean', 'Clean', 'the simplest match'], ['close', 'Close', 'nearer to your hand'], ['snappy', 'Snappy', 'at interface speed']];
if (import.meta.env.DEV) (window as any).__syzygy = session;
const Key = ({ children }: { children: ReactNode }) => <kbd>{children}</kbd>;

export function Tool() {
  const s = useSyncExternalStore(session.subscribe, session.get), [open, setOpen] = useState(false);
  useEffect(() => session.attach(), []);
  useEffect(() => { if (s.mode !== 'playing') setOpen(false) }, [s.mode]);
  return <div data-tool-root><Overlay s={s} /><section className="dock" data-tool aria-label="Syzygy">{s.mode === 'playing' ? <Playing s={s} open={open} setOpen={setOpen} /> : <Guide s={s} />}</section></div>;
}

function Guide({ s }: { s: State }) {
  const n = s.name.toLowerCase(), text: Record<string, ReactNode> = {
    idle: <>Hold <Key>⌥ Option</Key> and point at something on the page. Drag it to where its movement begins.</>,
    picked: s.placing ? <>Let go where the movement begins.</> : <>Drag the {n} to where its movement begins.</>,
    ready: session.away ? <>It starts off the page. Press anywhere and act out the movement.</> : <>Grab the {n} again and act out the movement. Go as slowly as you like.</>, acting: s.landing ? <>Let go to land in its normal place.</> : <>Acting. Let go when it’s done.</> };
  return <div className={`guide ${s.mode}`}>
    <span className="lamp" aria-hidden />
    <p role="status">{s.note || text[s.mode]}</p>
    <div className="side">
      {s.mode === 'picked' && !s.placing && <button onClick={session.startHere}>It starts right here <Key>S</Key></button>}
      {s.mode === 'ready' && <button onClick={session.moveStart}>Move the start</button>}
      {s.mode === 'idle' ? <Forget /> : <span className="hint"><Key>esc</Key> cancels</span>}
    </div>
  </div>;
}

function Forget() {
  const [sure, setSure] = useState(false), n = session.saved; if (!n) return null;
  return <button className="quiet" onBlur={() => setSure(false)} onClick={() => { if (sure) { void session.forget(); setSure(false) } else setSure(true) }}>{sure ? `Delete ${n} for good?` : `Delete saved takes (${n})`}</button>;
}

function Slider({ label, value, shown, min, max, step, set }: { label: string; value: number; shown: string; min: number; max: number; step: number; set: (v: number) => void }) {
  return <label className="slider"><span>{label}</span><output>{shown}</output><input type="range" aria-label={label} aria-valuetext={shown} min={min} max={max} step={step} value={value} style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }} onPointerDown={session.grab} onChange={e => set(+e.target.value)} /></label>;
}

function Playing({ s, open, setOpen }: { s: State; open: boolean; setOpen: (v: boolean) => void }) {
  const spec = session.spec!, bounce = s.bounce ?? bounceOf(spec), T = Math.max(...[spec.x, spec.y].map(k => (k.kind === 'spring' && k.from !== k.to ? k.visual : 0))) || spec.duration;
  return <>
    {open && <Code spec={spec} name={s.name} />}
    <div className="playing">
      <div className="heard"><p role="status">{describe(spec, `The ${s.name.toLowerCase()}`)}</p>
        <div className="row"><button className="quiet" onClick={session.again}>Act it again <Key>R</Key></button><button className="quiet" aria-pressed={s.wrong} onClick={session.mark}>{s.wrong ? 'Marked as misunderstood' : 'Not what I meant'}</button></div></div>
      <div className="pick"><div className="versions" role="radiogroup" aria-label="Version">{VERSIONS.map(([id, title, sub], i) => <button key={id} role="radio" aria-checked={s.version === id} onClick={() => session.choose(id)}><b>{title}</b><Key>{i + 1}</Key><small>{sub}</small></button>)}</div>
        {s.reading?.kept && <div className="pauses" role="radiogroup" aria-label="Pauses"><span>Pauses</span>{[false, true].map(on => <button key={String(on)} role="radio" aria-checked={s.pauses === on} onClick={() => session.keepPauses(on)}>{on ? 'On' : 'Off'}</button>)}<Key>P</Key></div>}
      </div>
      <div className="sliders">
        <Slider label="Speed" value={Math.log2(s.speed)} shown={T < 1 ? `${Math.round(T * 1000)} ms` : `${T.toFixed(2)} s`} min={-2} max={3} step={0.05} set={v => session.tune({ speed: 2 ** v })} />
        <Slider label="Bounce" value={bounce} shown={`${Math.round(bounce * 100)}%`} min={0} max={0.8} step={0.01} set={v => session.tune({ bounce: v })} />
      </div>
      <button className="go" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide code' : 'Get code'}</button>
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
  const box = (r: { x: number; y: number; w: number; h: number }, off = { x: 0, y: 0 }) => ({ x: r.x + off.x - 4, y: r.y + off.y - 4, width: r.w + 8, height: r.h + 8, rx: 14 }), show = s.mode === 'picked' || s.mode === 'ready' || s.mode === 'acting' || s.mode === 'playing';
  const pts: { x: number; y: number }[] = []; if (spec && h) { const T = total(spec), n = 160; for (let i = 0; i <= n; i++) { const p = at(spec, (i / n) * T); pts.push({ x: h.x + h.w / 2 + p.x, y: h.y + h.h / 2 + p.y }) } }
  // Dots at equal moments: close together where it is slow.
  const dots = spec && h ? Array.from({ length: 25 }, (_, i) => { const p = at(spec, (i / 24) * total(spec)); return { x: h.x + h.w / 2 + p.x, y: h.y + h.h / 2 + p.y } }) : [];
  return <svg className="overlay" data-tool-root aria-hidden>
    {h && show && (s.start.x || s.start.y || s.mode === 'acting') ? <rect className={`home ${s.landing ? 'near' : ''}`} {...box(h)} /> : null}
    {h && s.mode === 'playing' && (s.start.x || s.start.y) ? <rect className="start" {...box(h, s.start)} /> : null}
    {h && (s.mode === 'picked' || s.mode === 'ready') && <rect className="picked" {...box(h, s.start)} />}
    <polyline ref={line} className="hand" style={{ opacity: s.mode === 'acting' ? 1 : s.mode === 'playing' ? 0.3 : 0 }} />
    {pts.length > 0 && <polyline className="path" points={pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} />}
    {dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={2.6} />)}
    {s.hover && <g><rect className="aim" {...box(s.hover.rect)} /><foreignObject x={s.hover.rect.x - 4} y={Math.max(2, s.hover.rect.y - 34)} width="260" height="28"><span className="tag">{s.hover.name}</span></foreignObject></g>}
  </svg>;
}
