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
const host = document.createElement('syzygy-tool'), shadow = host.attachShadow({ mode: 'open' }), root = document.createElement('div'), glass = document.createElement('div'), layer = document.createElement('div'), style = document.createElement('style');
// The box itself is a plain element without a size. What is in front of the page is inside its shadow, where the project's code and styles don't find it: some close a dialog only when nothing else is open.
layer.setAttribute('popover', 'manual'); layer.className = 'layer'; host.setAttribute('style', 'all: initial !important; display: contents !important;');
root.className = 'root'; glass.className = 'glass'; style.textContent = `${tool}\n${mine}`; layer.append(glass, root); shadow.append(style, layer); guard.host = host;
const page = new Page(root), saver = new Saver(page); page.glass = glass; page.layer = layer; guard.again = page.behind5;
page.subscribe(() => { root.dataset.mode = glass.dataset.mode = page.state.mode; glass.dataset.grip = page.state.grip ?? '' });
const useSaver = () => useSyncExternalStore(saver.subscribe, saver.get);
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;

/** How much of the page that can be pressed is under the button, and can't be scrolled out from under it: a message, a bar, or the beginning or end of what scrolls. */
function covers(dock: HTMLElement) {
  const r = dock.getBoundingClientRect(), mid = (r.top + r.bottom) / 2 / innerHeight, where = mid < 0.3 ? 'top' : mid > 0.7 ? 'bottom' : 'side'; let n = 0;
  const stuck = (e: Element) => {
    for (let p: Element | null = e; p; p = p.parentElement) {
      const c = getComputedStyle(p); if (/fixed|sticky/.test(c.position) || p.matches('dialog, [popover]')) return true; const root = p === document.documentElement; if (!root && !/auto|scroll/.test(c.overflowY)) continue; const room = p.scrollHeight - (root ? innerHeight : p.clientHeight), at = root ? scrollY : p.scrollTop;
      if (room > 40) return where === 'top' ? at <= 2 : where === 'bottom' && at >= room - 2;
    } return true;
  };
  for (let x = r.left + 2; x < r.right; x += 12) for (let y = r.top + 2; y < r.bottom; y += 10) { const press = page.under(x, y)?.closest('a, button, input, select, textarea, label, summary, [role=button], [role=link], [onclick], [tabindex]'); if (press && stuck(press)) n++ }
  return n;
}
/** The corners, then the middles of the edges. The first one where nothing is covered, or else where the least is. */
const PLACES = ['', 'left', 'top', 'top left', 'top mid', 'mid', 'side', 'side left'];
function aside() {
  const dock = root.querySelector<HTMLElement>('.dock.corner'); if (!dock) return; const was = dock.dataset.at ?? ''; let best = was, least = covers(dock); if (!least) return;
  for (const at of PLACES) { if (at === was) continue; dock.dataset.at = at; const n = covers(dock); if (n < least) { best = at; least = n } if (!n) break } dock.dataset.at = best;
}
/** Before anything is chosen: one small button. After a save it also says what happened. */
function Idle() {
  const { said } = useSaver(), box = useRef<HTMLDivElement>(null); // what was said has been read after a while: only what can be done about it stays
  useEffect(() => { if (!said || said.small || said.bad || !said.undo) return; const t = setInterval(() => { if (!box.current?.matches(':hover, :focus-within')) saver.shrink() }, 10_000); return () => clearInterval(t) }, [said]);
  return <div data-tool-root><section className="dock corner" data-tool aria-label="Syzygy">{said && <div ref={box} title={said.small ? said.text : undefined} className={`said ${said.bad ? 'bad' : ''} ${said.small ? 'small' : ''}`}><span role="status">{said.text}</span>{said.undo && <button className="soft" title={said.next ? `The save before it, in ${said.next}` : undefined} onClick={() => void saver.undo()}>{said.next ? 'Undo the save before' : 'Undo save'}</button>}<button className="plain" aria-label="Hide this message" onClick={saver.hush}><Icon d="M5 5l10 10M15 5 5 15" /></button></div>}
    <button className="main" title="Syzygy: pick something on this page and act out how it moves" onClick={() => { if (saver.said?.undo) saver.shrink(); else saver.hush(); void font(); page.fresh5(); page.animate() }}><Icon d="M3 14c3-9 7-9 7-4s4 5 7-4" />Animate</button></section></div>;
}
/** The chosen element and everything around it. */
function Around({ s }: { s: State }) {
  const all = page.around, line = useRef<HTMLDivElement>(null), me = page.chosen; useEffect(() => { line.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [me]);
  return <div className="around" role="group" aria-label="Choose what is around it" data-n={s.name} ref={line} onPointerLeave={() => page.aim(null)}>{all.map((e, i) => { const at = placeFor(e); return <span key={i}>{i > 0 && <i aria-hidden>›</i>}<button aria-current={e === me ? 'true' : undefined} title={at ?? 'Not from a file of this project'} onPointerEnter={() => page.aim(e)} onClick={() => page.take(e)}>{wordFor(e)}{at && (e === me || i === 0 || at.split(':')[0] !== placeFor(all[i - 1])?.split(':')[0]) ? <small>{at}</small> : null}</button></span> })}</div>;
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
  if (seen.is === 'no') return <div className="now no"><p role="alert"><b>Syzygy can’t save this safely.</b> {seen.why}{seen.where && <small>{seen.where}</small>}</p><div className="here">{close}{seen.smaller && <button className="soft" onClick={() => void saver.smaller()}>Use a smaller one</button>}{seen.css && <button className="soft" onClick={() => void saver.look(true)}>Save it as CSS instead</button>}<Copy text={seen.code}>Copy code</Copy><Copy text={seen.note} main>Copy note for my agent</Copy></div></div>;
  if (seen.is !== 'plan') return null;
  return <div className="plan">{seen.many && <div className="many" role="alert"><b>{seen.many.big}</b><p>{seen.many.text}</p></div>}<div className="files" tabIndex={0} role="group" aria-label="What changes">{seen.files.map(f => <div key={f.file}><p className="file">{f.file}{f.isNew && <small>new file</small>}</p><pre>{f.parts.map((part, i) => <code key={i}>{part.map((l, j) => <span key={j} className={l.kind === '+' ? 'more' : l.kind === '-' ? 'less' : undefined}><i>{l.kind === '-' ? '' : l.n}</i>{l.kind} {l.text}{'\n'}</span>)}</code>)}</pre></div>)}</div>
    {seen.tell.map(t => <p className="tell" key={t}>{t}</p>)}{seen.smaller && <p className="tell">{seen.smaller}</p>}{seen.oops && <p className="tell bad" role="alert">{seen.oops}</p>}
    <div className="now"><p>{seen.files.length > 1 ? `These ${seen.files.length} files change. Nothing else does.` : 'Only this file changes.'}</p><div className="here"><button className="soft" onClick={saver.back}>Back</button>{seen.smaller && <button className="soft" onClick={() => void saver.smaller()}>Use a smaller one</button>}<button className={`main big ${seen.many ? 'all' : ''}`} disabled={seen.busy} onClick={() => void saver.save()}>{seen.busy ? 'Saving…' : seen.many?.all ?? 'Save'}</button></div></div></div>;
}
let asked: Promise<unknown> | null = null; const font = () => (asked ??= new FontFace('Syzygy Sans', `url(${SYZYGY.at}font.woff2)`, { weight: '400 900' }).load().then(f => document.fonts.add(f)).catch(() => { /* the system's own is fine */ }));

place(page, { basic: false, Idle, Around, Save, Look, looking: () => saver.seen.is !== 'none' });
/** Draws again when a change is looked at, too. */
const All = () => { useSaver(); return <Tool /> };
const start = () => { document.documentElement.append(host); page.top5(); setInterval(aside, 400); createRoot(root).render(<All />); void saver.begin() };
// Not inside a frame: another website could show this page in one and lead your clicks.
if (window.top === window) { if (document.body) start(); else addEventListener('DOMContentLoaded', start, { once: true }) }
