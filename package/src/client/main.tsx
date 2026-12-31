// Puts Syzygy next to the page, in a box of its own: neither's styles reach the other.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import tool from '../../../src/tool/tool.css'; import mine from './page.css';
import { place, Tool } from '../../../src/tool/Tool.tsx';
import type { State } from '../../../src/tool/session.ts';
import { guard } from './guard.ts';
import { Page, placeFor, wordFor } from './page.ts';
import { Saver } from './save.ts';

declare const SYZYGY: { token: string; at: string };
const host = document.createElement('syzygy-tool'), shadow = host.attachShadow({ mode: 'open' }), root = document.createElement('div'), glass = document.createElement('div'), style = document.createElement('style');
host.setAttribute('popover', 'manual'); host.setAttribute('style', 'all: initial !important; display: block !important; position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important; margin: 0 !important; border: 0 !important; padding: 0 !important; background: none !important; overflow: visible !important; pointer-events: none !important; z-index: 2147483647 !important; color-scheme: light !important;');
root.className = 'root'; glass.className = 'glass'; style.textContent = `${tool}\n${mine}`; shadow.append(style, glass, root); guard.host = host;
const page = new Page(root), saver = new Saver(page); page.glass = glass; guard.again = page.behind5;
page.subscribe(() => { root.dataset.mode = glass.dataset.mode = page.state.mode; glass.dataset.grip = page.state.grip ?? '' });
const useSaver = () => useSyncExternalStore(saver.subscribe, saver.get);
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;

/** Before anything is chosen: one small button. After a save it also says what happened. */
function Idle() {
  const { said } = useSaver(); return <div data-tool-root><section className="dock corner" data-tool aria-label="Syzygy">{said && <div className={`said ${said.bad ? 'bad' : ''}`}><span role="status">{said.text}</span>{said.undo && <button className="soft" onClick={() => void saver.undo()}>Undo save</button>}<button className="plain" aria-label="Hide this message" onClick={saver.hush}><Icon d="M5 5l10 10M15 5 5 15" /></button></div>}
    <button className="main" title="Syzygy: pick something on this page and act out how it moves" onClick={() => { saver.hush(); void font(); page.animate() }}><Icon d="M3 14c3-9 7-9 7-4s4 5 7-4" />Animate</button></section></div>;
}
/** The chosen element and everything around it. */
function Around({ s }: { s: State }) {
  const all = page.around, line = useRef<HTMLDivElement>(null), me = page.chosen; useEffect(() => { line.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [me]);
  return <div className="around" role="group" aria-label="Choose what is around it" data-n={s.name} ref={line} onPointerLeave={() => page.aim(null)}>{all.map((e, i) => { const at = placeFor(e); return <span key={i}>{i > 0 && <i aria-hidden>›</i>}<button aria-current={e === me ? 'true' : undefined} title={at ?? 'Not from a file of this project'} onPointerEnter={() => page.aim(e)} onClick={() => page.take(e)}>{wordFor(e)}{(e === me || i === all.length - 1) && at ? <small>{at}</small> : null}</button></span> })}</div>;
}
const Save = ({ s }: { s: State }) => <div className="take"><button className="main copy" disabled={s.mode === 'live'} onClick={() => void saver.look()}>Save to my code</button></div>;
function Copy({ text, children, main }: { text: string; children: ReactNode; main?: boolean }) {
  const [done, say] = useState(''), box = useRef<HTMLTextAreaElement>(null); const go = async () => { try { await navigator.clipboard.writeText(text); say('Copied') } catch { const b = box.current!; b.hidden = false; b.select(); say(document.execCommand('copy') ? 'Copied' : 'Couldn’t copy'); b.hidden = true } setTimeout(() => say(''), 1800) };
  return <><button className={main ? 'main' : 'soft'} onClick={() => void go()}>{done || children}</button><textarea hidden ref={box} readOnly value={text} data-typing /></>;
}
/** The exact change, or why there is none. */
function Look() {
  const { seen } = useSaver(), close = <button className="soft" onClick={saver.back}>Back</button>;
  if (seen.is === 'asking') return <div className="now"><p role="status">Looking at your code…</p></div>;
  if (seen.is === 'oops') return <div className="now"><p role="alert">{seen.why}</p>{close}</div>;
  if (seen.is === 'no') return <div className="now no"><p role="alert"><b>Syzygy can’t save this safely.</b> {seen.why}{seen.where && <small>{seen.where}</small>}</p><div className="here">{close}{seen.css && <button className="soft" onClick={() => void saver.look(true)}>Save it as CSS instead</button>}<Copy text={seen.code}>Copy code</Copy><Copy text={seen.note} main>Copy note for my agent</Copy></div></div>;
  if (seen.is !== 'plan') return null;
  return <div className="plan"><div className="files" tabIndex={0} role="group" aria-label="What changes">{seen.files.map(f => <div key={f.file}><p className="file">{f.file}{f.isNew && <small>new file</small>}</p><pre>{f.parts.map((part, i) => <code key={i}>{part.map((l, j) => <span key={j} className={l.kind === '+' ? 'more' : l.kind === '-' ? 'less' : undefined}><i>{l.n}</i>{l.kind} {l.text}{'\n'}</span>)}</code>)}</pre></div>)}</div>
    {seen.tell.map(t => <p className="tell" key={t}>{t}</p>)}{seen.oops && <p className="tell bad" role="alert">{seen.oops}</p>}
    <div className="now"><p>{seen.files.length > 1 ? `These ${seen.files.length} files change. Nothing else does.` : 'Only this file changes.'}</p><div className="here"><button className="soft" onClick={saver.back}>Back</button><button className="main big" disabled={seen.busy} onClick={() => void saver.save()}>{seen.busy ? 'Saving…' : 'Save'}</button></div></div></div>;
}
let asked: Promise<unknown> | null = null; const font = () => (asked ??= new FontFace('Syzygy Sans', `url(${SYZYGY.at}font.woff2)`, { weight: '400 900' }).load().then(f => document.fonts.add(f)).catch(() => { /* the system's own is fine */ }));

place(page, { basic: true, Idle, Around, Save, Look, looking: () => saver.seen.is !== 'none' });
/** Draws again when a change is looked at, too. */
const All = () => { useSaver(); return <Tool /> };
const start = () => { document.documentElement.append(host); page.top5(); createRoot(root).render(<All />); void saver.begin() };
// Not inside a frame: another website could show this page in one and lead your clicks.
if (window.top === window) { if (document.body) start(); else addEventListener('DOMContentLoaded', start, { once: true }) }
