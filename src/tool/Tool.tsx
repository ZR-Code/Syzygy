import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { NORMAL, type Loop, type Spec, type VersionId, type Wipe } from '../engine/types.ts'; import { bounceOf } from '../engine/understand.ts'; import type { Feel, LeadId } from '../engine/layers.ts'; import { LATE, LIVELY, NEEDS, SCRIPT, SPLIT, toCss, toMotion, toNote, type Write } from '../engine/export.ts'; import { toGsap } from '../engine/gsap.ts'; import { returns, type Trigger } from '../engine/trigger.ts'; import { css, isFill, MOST, plainest, read, widen, write, type Fill } from '../engine/paint.ts';
import { partOf, Session, type At, type Order, type State } from './session.ts'; import { CODE, DEMO, OWN } from './shelf.ts'; import { asked, find, item, REST, STYLES, TILES, type FxId, type Row, type Use } from './effects.ts';

/** What is different on somebody's own page: how it begins, choosing what is around something, and saving instead of copying. `basic` leaves out everything but the movement. */
export type Own = { basic: boolean; Idle: () => ReactNode; Around: (p: { s: State }) => ReactNode; Save: (p: { s: State }) => ReactNode; /** Takes the place of the controls while a change is looked at. */ Look: (p: { s: State }) => ReactNode; looking: () => boolean };
let session = new Session(), own: Own | null = null; export const place = (s: Session, o: Own) => { session = s; own = o };
const VERSIONS: [VersionId, string, string][] = [['clean', 'Clean', 'The simplest'], ['close', 'Natural', 'Most like your hand'], ['snappy', 'Snappy', 'Quick']];
if (import.meta.env.DEV && !OWN) (window as any).__syzygy = session;
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const FORMATS: [string, Write][] = [['React, with Motion', toMotion], ['CSS', toCss], ['GSAP', toGsap], ['Note for an agent', toNote]];

export function Tool() {
  const s = useSyncExternalStore(session.subscribe, session.get), [list, setList] = useState(false), adjusting = s.mode === 'playing' || s.mode === 'live';
  useEffect(() => session.attach(), []);
  useEffect(() => { if (s.mode !== 'playing') setList(false) }, [s.mode]);
  useLayoutEffect(() => { const d = session.root.dataset; d.grip = s.grip ?? ''; d.choosing = String(s.mode === 'choosing'); session.settle() }, [s]);
  // Hidden it is a small bar. It stays that way through the steps, until it is shown again or everything is closed.
  const [small, shrink] = useState(false), tiny = small && !!s.name, top = useTop(s), panel = useRef<HTMLElement>(null); useClear(panel); useEffect(() => { if (!s.name) shrink(false) }, [s.name]);
  if (own && s.mode === 'idle') return <own.Idle />; const looks = !!own?.looking() && adjusting, full = !own?.basic;
  return <div data-tool-root><Overlay s={s} />{s.name && <Handles s={s} />}
    <section className={`dock ${s.mode} ${top ? 'dock-high' : ''} ${session.dragging ? 'dock-aside' : ''} ${tiny ? 'dock-small' : ''}`} data-tool aria-label="Syzygy" ref={panel}>
      {tiny ? <Small s={s} show={() => shrink(false)} /> : <>
      {adjusting && s.open === 'code' && <pre tabIndex={0}>{session.code(FORMATS[s.format][1])}</pre>}
      {s.name ? <Steps s={s} hide={() => { setList(false); shrink(true) }} /> : null}
      {looks ? null : adjusting && s.open ? <Control key={s.open} s={s} id={s.open} /> : <Now s={s} pick={() => { session.skip(); setList(true) }} />}
      {own && s.name && !adjusting && !s.back && <own.Around s={s} />}
      {full && (s.mode === 'setting' || s.mode === 'ready') && !s.back && session.named.length > 0 && <Again />}
      {/* What is added goes above the tiles, so the tiles stay where they are under the mouse. */}
      {full && adjusting && <Chips s={s} />}
      {full && adjusting && <Tiles s={s} list={list} set={setList} />}
      {own && looks && <own.Look s={s} />}
      {adjusting && !looks && <><PlayBar s={s} /><div className="last">{session.leg ? <Leg s={s} /> : <div className="versions" role="radiogroup" aria-label="Version">{VERSIONS.map(([id, title, sub]) => <button key={id} role="radio" aria-checked={s.version === id} title={sub} onClick={() => session.choose(id)}><b>{title}</b></button>)}</div>}
        {own ? <own.Save s={s} /> : <Copy s={s} />}</div></>}</>}
    </section></div>;
}

/** Is the element where the panel usually is? Then the panel goes to the top, if that covers less of it. It is decided once per element, so the panel never jumps while it is used. */
function useTop(s: State) {
  const [top, put] = useState(false), chosen = session.chosen, home = useRef(s.home); home.current = s.home;
  useLayoutEffect(() => {
    const decide = () => { const h = home.current; if (!h || !chosen) return put(false); const wide = Math.min(900, innerWidth - 32), tall = 270, left = (innerWidth - wide) / 2, across = Math.max(0, Math.min(left + wide, h.x + h.w) - Math.max(left, h.x)), covers = (y: number) => across * Math.max(0, Math.min(y + tall, h.y + h.h) - Math.max(y, h.y)), low = covers(innerHeight - 20 - tall); put(low > h.w * h.h * 0.1 && covers(20) < low * 0.6) };
    decide(); const later = () => requestAnimationFrame(decide); window.addEventListener('resize', later); return () => window.removeEventListener('resize', later);
  }, [chosen]); return top;
}
const PlayIcon = ({ paused }: { paused: boolean }) => <svg viewBox="0 0 20 20" width="22" height="22" fill="currentColor" aria-hidden><path d={paused ? 'M6 3.500v13L16.500 10Z' : 'M5 4h3.500v12H5zM11.500 4H15v12h-3.500z'} /></svg>;
/** All that is left of the panel when it is hidden. The handles on the page keep working. */
function Small({ s, show }: { s: State; show: () => void }) {
  const paused = s.at !== null, plays = s.mode === 'playing' || s.mode === 'live'; return <>{plays && <button className="play" disabled={s.mode === 'live'} aria-label={paused ? 'Play' : 'Pause'} title="Space" onClick={session.toggle}><PlayIcon paused={paused} /></button>}<b>{session.called}</b>{s.mode === 'setting' && <button className="main" onClick={s.back ? session.toAdjust : session.toPerform}>{s.back ? 'Done' : 'Next'}</button>}<button className="soft" onClick={show}>Show panel</button></>;
}

/** Where you are. Going back never loses the animation. */
function Steps({ s, hide }: { s: State; hide: () => void }) {
  const step = s.mode === 'setting' ? 0 : s.mode === 'ready' || s.mode === 'acting' ? 1 : 2, done = !!s.reading, go = [session.toStart, session.toPerform, session.toAdjust], starts = !!partOf(s.part);
  return <div className="top-row"><ol className="steps">{['Set the start', 'Perform', 'Adjust'].map((t, i) => <li key={t}><button aria-current={i === step ? 'step' : undefined} disabled={(i === 2 && !done) || (i === 0 && starts)} title={i === 0 && starts ? (s.bare ? 'It starts from how the page made it' : 'It starts where the entrance ended') : undefined} onClick={i === step ? undefined : go[i]}><i aria-hidden>{i + 1}</i>{t}</button></li>)}</ol>
    <div className="ways"><button className="plain" aria-label="Undo" title="Undo" onClick={session.undo} disabled={!session.canUndo}><Icon d="M7 4 3.500 7.500 7 11M4 7.500h8a4.500 4.500 0 0 1 0 9H8" /></button><button className="plain" aria-label="Redo" title="Redo" onClick={session.redo} disabled={!session.canRedo}><Icon d="M13 4l3.500 3.500L13 11M16 7.500H8a4.500 4.500 0 0 0 0 9h3" /></button><button className="plain" title="Makes this panel small, so you can see what is behind it" onClick={hide}><Icon d="M5 8l5 5 5-5" />Hide</button><button className="plain" title={s.reading ? 'Your animation is kept' : undefined} onClick={session.close}><Icon d="M5 5l10 10M15 5 5 15" />Close</button></div></div>;
}

/** What is selected, and what a change will touch: the start, one moment, the end or the whole animation. */
function Scope({ s, all, tip }: { s: State; /** It is about the whole animation, wherever it is paused. */ all?: boolean; tip?: string }) {
  const at = all || (s.at === null && s.open === null) ? null : session.moment, name = s.who ? session.label(s.who) : s.others.length ? `${s.others.length + 1} × ${s.name}` : s.name; return <span className="when"><b>{name}</b>{!(all && tip) && <small>{at === null ? 'whole animation' : at === 0 ? 'at the start' : at === 'end' ? 'at the end' : 'at this moment'}</small>}{tip && <small className="tip">{tip}</small>}</span>;
}
/** The page needs room, and something that can point at it without touching it. */
const ROOM = matchMedia('(min-width: 1150px) and (any-pointer: fine)'), useAble = () => useSyncExternalStore(f => { ROOM.addEventListener('change', f); return () => ROOM.removeEventListener('change', f) }, () => ROOM.matches);
const WHAT: Partial<Record<LeadId, string>> = { rotate: 'angle', scale: 'size', scaleX: 'width', scaleY: 'height', move: 'path' };
/** One sentence: what to do next, and what can be done about it right here. */
function Now({ s, pick }: { s: State; /** To the effects without a performance. */ pick: () => void }) {
  const n = session.called.toLowerCase(), o = s.start, away = session.away, moved = o.x || o.y, on = s.mode === 'playing' ? session.on : null, what = WHAT[s.grip ?? 'scale'], paused = s.mode === 'playing' && s.at !== null, bar = paused ? session.bar : null, t = paused ? session.progress : 0, rests = s.reading?.kept ? s.reading.clock.rests.length : 0;
  const T = bar ? session.length : 1, zone = bar && s.at !== 0 && s.at !== 'end' ? (t * T < bar.start - 0.001 ? 'Before it moves. ' : t * T > bar.land + 0.001 ? 'After it lands. ' : '') : '', travels = s.lead === 'move';
  const by = partOf(s.part), able = useAble(), met = session.fresh1 && s.mode === 'playing' && !paused && !s.grip, text = s.note || (met ? `Nice. Now add an effect, or copy the code.${rests ? ` ${rests} ${rests > 1 ? 'pauses were' : 'pause was'} ${s.pauses ? 'kept' : 'removed'}.` : ''}` : '') || { idle: session.shelved.length ? `Kept: ${session.shelved.join(', ')}. Press Animate, then click one to go on.` : !DEMO || able ? 'This radio site is only a sample page to practice on. Press Animate and pick something.' : 'This demo needs a mouse or trackpad and a wider window.', choosing: 'Click what you want to animate.',
    setting: own?.basic ? (moved ? `This is where it will come from. Press ${s.back ? 'Done' : 'Next, then drag it into place'}.` : `Drag the ${n} to where it should come from. Not the right one? Choose what is around it below.`) : (session.shelved.length && !moved && !s.back ? `Kept: ${session.shelved.at(-1)}. ` : '') + (moved ? 'Resize, stretch or turn it too, if it should begin that way.' : session.alike.length ? `Drag this ${n} to where it should begin. The other ${session.alike.length} can follow later.` : session.inner ? `Drag the ${n} to where it should begin. Double-click one thing inside it to pick only that.` : `Drag the ${n} to where it should begin. Or leave it there.`),
    ready: away ? 'It starts off the page. Press anywhere and drag it in.' : moved ? `Now drag the ${n} into place, the way it should move.` : own?.basic ? `Move the ${n} the way it should move.` : `Move the ${n}, or pull a handle.`,
    acting: s.landing ? 'Let go to end in its normal place.' : 'Recording. Let go when it’s done.',
    live: `Recording the ${what}. Let go when it’s done.`,
    playing: own?.basic && !s.grip ? (s.at === null ? (rests ? `${rests} ${rests > 1 ? 'pauses' : 'pause'} ${s.pauses ? 'kept' : `removed. Keep ${rests > 1 ? 'them' : 'it'}?`}` : 'This is how it will play. Pause to change one moment of it.') : on === 0 ? 'Drag it to change where it starts.' : on === 'end' ? 'Drag it to change where it ends.' : zone ? `${zone}Its path only bends while it moves.` : 'Drag it to bend its path here.') : s.grip ? (s.grip === 'move' ? 'Bending its path here.' : `Setting the ${what} at this moment.`) : s.at === null ? s.who && !(rests && s.part === 'in') ? `Only ${session.label(s.who)} changes now. The others stay as they are.` : by ? `${by === 'hover' ? (s.part === 'on' ? 'Hover preview' : 'Hover') : 'Press'}: ${s.part === 'on' || s.part === 'down' ? (by === 'hover' ? `point at the ${n} to try it for real. Pull a handle to change it, or perform your own.` : 'what it does while it is pressed. Change it, or click “Press” to try it.') : session.matches ? 'it goes back the same way. Change anything, or perform another way back.' : 'this is how it goes back.'}${s.quiet[by] ? ' It’s muted, so it’s not in the code.' : ''}` : s.part === 'out' && !(rests && !s.take?.back) ? (session.matches ? 'This is the entrance backwards. Change anything, or perform another exit.' : 'This is how it leaves. The entrance stays as it was.') : (rests ? `${rests} ${rests > 1 ? 'pauses' : 'pause'} ${s.pauses ? 'kept' : `removed. Keep ${rests > 1 ? 'them' : 'it'}?`}` : 'Pause to change one moment, or click something else to animate it too.') : by === 'hover' ? `Pull a handle to change this moment. Press play and point at the ${n} to try it.` : on === 0 ? 'Move, resize, stretch or turn it to change how it starts.' : on === 'end' ? `${travels ? 'Move, resize' : 'Resize'}, stretch or turn it to change how it ends.` : zone && !by ? `${zone}Pull a handle to change it, or wiggle one to record that.` : travels ? 'Drag it to bend its path. Pull a handle to change it, or wiggle one to record that.' : 'Pull a handle to change it, or wiggle one to record that.' }[s.mode];
  const more = s.mode === 'playing' && !paused && !s.others.length && !s.who && !s.note && !rests ? session.alike.length : 0;
  const first = s.mode === 'idle' && !s.note && !session.shelved.length;
  return <div className={`now ${first ? 'first' : ''}`}>{first && <div className="hello"><strong>Syzygy</strong><span>Act out an animation with your mouse. Get the code.</span></div>}{s.mode === 'playing' && (paused || !!s.who || !!s.others.length) && <Scope s={s} />}<p role="status">{(s.mode === 'acting' || s.mode === 'live') && <i className="rec" aria-hidden />}{text}</p>
    {(s.mode === 'idle' || s.mode === 'choosing') && <div className="here">{s.mode === 'idle' && !!session.saved && session.last && <button className="plain" onClick={() => void session.load(session.last)}>Open the last one</button>}{DEMO && s.mode === 'idle' && <a className="plain" href={CODE} target="_blank" rel="noreferrer">GitHub</a>}<button className="main big" disabled={DEMO && !able} aria-pressed={s.mode === 'choosing'} onClick={session.animate}>{s.mode === 'choosing' ? 'Cancel' : 'Animate'}</button></div>}
    {!own?.basic && (s.mode === 'setting' || s.mode === 'ready') && !s.back && <button className="plain" onClick={pick}>Pick an effect instead</button>}
    {s.mode === 'setting' && <button className="main big" onClick={s.back ? session.toAdjust : session.toPerform}>{s.back ? 'Done' : 'Next'}</button>}
    {s.mode === 'playing' && !paused && !!rests && !s.note && !(s.part === 'out' && s.take?.back) && <button className="soft" onClick={() => session.keepPauses(!s.pauses)}>{s.pauses ? `Remove ${rests > 1 ? 'them' : 'it'}` : `Keep ${rests > 1 ? 'them' : 'it'}`}</button>}
    {!!more && <button className="soft" onClick={session.addAlike}>{`Animate the other ${more} too`}</button>}
    {paused && !s.grip && <div className="here">{typeof on === 'number' && on !== 0 && <button className="plain" onClick={session.drop}><Icon d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.600L14 6" />Delete pose</button>}</div>}</div>;
}
/** A number that can be clicked and typed over. `per` is how many of what is shown make one unit. `loose` is a number that follows the version: typing the same one still fixes it. */
function Num({ value, unit, label, set, min = -Infinity, max = Infinity, per = 1, loose = false }: { loose?: boolean; value: number; unit: string; label: string; set: (v: number) => void; min?: number; max?: number; per?: number }) {
  const [text, write] = useState<string | null>(null), typed = useRef(false), shown = +(value * per).toFixed(per === 1 ? 1 : 0) + 0;
  const done = () => { if (text !== null) { const v = parseFloat(text.replace(',', '.')) / per; if (Number.isFinite(v) && (Math.abs(v * per - shown) > 1e-6 || (loose && typed.current))) { session.hold(); set(Math.min(max, Math.max(min, v))) } } write(null) };
  return <input className="num" data-typing inputMode="decimal" aria-label={`${label}, exact`} title="Click to type a number" style={{ width: `${(text ?? `${shown}${unit}`).length + 1.2}ch` }} value={text ?? `${shown}${unit === '°' || unit === '%' ? unit : ` ${unit}`}`}
    onFocus={e => { typed.current = false; write(String(shown)); const el = e.target; requestAnimationFrame(() => { if (document.activeElement === el && !typed.current) el.select() }) }} onChange={e => { typed.current = true; write(e.target.value) }} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { write(null); const el = e.currentTarget; requestAnimationFrame(() => el.blur()) } }} />;
}

/** Saved animations, to use on this one instead of acting it out. Pointing at one tries it. */
function Again() {
  useEffect(() => () => session.taste(null), []);
  return <div className="chips again" role="group" aria-label="Saved animations" onPointerLeave={() => session.taste(null)}><span>Or use one you saved</span>{session.named.map(({ name }) => <button key={name} className="chip" onPointerEnter={() => session.taste(`use:${name}`)} onPointerLeave={() => session.taste(null)} onClick={() => { session.taste(null); session.use(name) }}>{name}</button>)}</div>;
}
/** Gives it a name. Below are the ones there are. */
function Keep({ s, done }: { s: State; done: ReactNode }) {
  const [name, type] = useState(s.name), box = useRef<HTMLInputElement>(null), [sure, ask] = useState<string | null>(null), had = session.named.some(q => q.name === name.trim()); useEffect(() => { box.current?.focus(); box.current?.select() }, []);
  return <div className="now edit fill"><label className="name"><span>Name</span><input ref={box} data-typing maxLength={40} aria-label="Name" value={name} onChange={e => type(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') session.keepAs(name); if (e.key === 'Escape') { e.stopPropagation(); session.open(null) } }} /></label><button className="main" disabled={!name.trim()} onClick={() => session.keepAs(name)}>{had ? 'Replace' : 'Save'}</button>{done}
    {session.named.length > 0 && <div className="chips again"><span>Saved</span>{session.named.map(q => <span key={q.name} className="chip"><b>{q.name}</b><button className={sure === q.name ? 'sure' : 'x'} aria-label={sure === q.name ? undefined : `Delete ${q.name}`} title={sure === q.name ? undefined : 'Delete'} onBlur={() => ask(null)} onClick={() => { if (sure === q.name) session.discard(q.name); else ask(q.name) }}>{sure === q.name ? 'Delete for good?' : <Cross />}</button></span>)}</div>}</div>;
}
const Cross = () => <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M5 5l10 10M15 5 5 15" /></svg>;

/** What has been added. A click opens it, the cross takes it out. */
function Chips({ s }: { s: State }) {
  const all = session.fx, off = s.mode === 'live'; if (!all.length) return null;
  const more: Partial<Record<FxId, string>> = { duration: ms(session.lasts), delay: s.delay ? ms(s.delay) : '', repeat: s.loop ? `${s.loop.times ? `${s.loop.times} times` : 'forever'}${s.loop.back ? ', back and forth' : ''}` : '', bounce: `${Math.round((s.bounce ?? 0) * 100)}%`, strength: `${Math.round(s.strength * 100)}%`, group: s.others.length ? `${s.others.length + 1} elements` : '', text: s.beat ? `${ms(s.beat)} apart` : 'together', when: WHEN.find(q => q[0] === s.trigger)![1].toLowerCase() }, tell = (id: FxId) => more[id] ?? session.tells(id);
  const cross = (id: FxId, name: string) => <button className="x" disabled={off} aria-label={`Remove ${name}`} title="Remove" onClick={() => session.remove(id)}><Cross /></button>;
  const side = (label: string, all: readonly (readonly [State['part'], string])[]) => <span role="radiogroup" aria-label={label}>{all.map(([p, t]) => <button key={p} role="radio" aria-checked={s.part === p} disabled={off} onClick={() => session.side(p)}>{t}</button>)}</span>, first = SIDES[s.trigger].filter(([p]) => p === 'in' || s.leaves);
  const knob = (id: FxId, body: ReactNode) => <button disabled={off} aria-expanded={s.open === id} onClick={() => session.open(s.open === id ? null : id)}>{body}<svg className="open" viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={s.open === id ? 'M2 8l4-4 4 4' : 'M2 4l4 4 4-4'} /></svg></button>;
  // The entrance, the hover and the press come first, each with its own way back. The one that is being changed is marked.
  return <div className="chips" role="group" aria-label="Added">{(s.leaves || (s.also && !s.bare)) && <span className="chip pair">{side('Which one to change', first)}{s.leaves && cross('exit', 'Exit')}</span>}{(['hover', 'press'] as const).filter(q => session.does(q)).map(q => <span key={q} className={`chip pair ${s.open === q ? 'on' : ''} ${s.quiet[q] ? 'quiet' : ''}`}>{knob(q, <>{item(q).name}{s.quiet[q] && <small>muted</small>}</>)}{side(item(q).name, SIDES[q].map(([p, t]) => [ACTS[q][p], t] as const))}{!session.last2 && cross(q, item(q).name)}</span>)}{all.filter(id => id !== 'exit' && id !== 'hover' && id !== 'press').map(id => { const i = item(id);
    if (id === 'solo' && session.singles.length) return <span key={id} className="chip pair"><span role="radiogroup" aria-label="Who to change">{[null, ...session.singles].map((e, i) => <button key={i} role="radio" aria-checked={s.who === e} disabled={off} onClick={() => session.solo(e)}>{e ? session.label(e) : 'All'}</button>)}</span>{cross(id, i.name)}</span>;
    return <span key={id} className={`chip ${s.open === id ? 'on' : ''}`}>{knob(id, <>{id === 'text' && s.text === 'letter' ? 'Letter by letter' : i.name}{id === 'color' && <i className="swatch" aria-hidden>{session.colors.map((c, n) => <b key={n} style={{ background: css(c) }} />)}</i>}{tell(id) && <small>{tell(id)}</small>}</>)}{id !== 'saved' && id !== 'keep' && cross(id, i.name)}</span> })}</div>;
}
/** What starts it, and what the way in and the way out are called then. */
const WHEN: [Trigger, string][] = [['load', 'On load'], ['hover', 'On hover'], ['press', 'On press'], ['view', 'In view'], ['open', 'On open']];
const ACTS = { hover: { in: 'on', out: 'off' }, press: { in: 'down', out: 'up' } } as const, SIDES: Record<Trigger, readonly (readonly ['in' | 'out', string])[]> = { load: [['in', 'Entrance'], ['out', 'Exit']], view: [['in', 'Entrance'], ['out', 'Exit']], hover: [['in', 'Mouse on it'], ['out', 'Mouse leaves']], press: [['in', 'Pressed'], ['out', 'Let go']], open: [['in', 'Opens'], ['out', 'Closes']] };
const ms = (sec: number) => `${Math.round(sec * 1000)} ms`;

const mine = (id: FxId | Use): id is Use => id.startsWith('use:');
const Tiny = ({ i, s }: { i: Row; s: State }) => <i className={`tiny ${mine(i.id) ? 'mine' : i.id}`} style={i.id === 'color' ? { ['--from' as string]: css(session.colors[0] ?? session.fresh), ['--to' as string]: css(session.colors.at(-1) ?? s.own!.color) } : undefined} aria-hidden><b /></i>;
/** Resting on an effect shows it on the element itself. */
/** Whatever covers the animation while it moves lets it show through, and comes back when it rests. While it is being used it stays: the mouse moves on it, or rests on it without trying an effect. */
function useClear(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const e = ref.current; if (!e) return; let used = performance.now() + 700, under = -1e9, over = false, raf = 0, clock = 0, was = new Map<HTMLElement, string>(); const use = (q: Event) => { if (q.type === 'pointermove') over = true; used = Math.max(used, performance.now()) }, out = () => { over = false }, kinds = ['pointermove', 'pointerdown', 'keydown', 'wheel'];
    const go = () => {
      raf = requestAnimationFrame(go); const now = performance.now(), s = session.get(), held = session.dragging, plays = s.mode === 'playing' && s.at === null, all = plays || held ? session.moves : [], box = e.getBoundingClientRect(), next = new Map<HTMLElement, string>();
      for (const m of all) { const look = m.style.cssText; next.set(m, look); if (held || (was.has(m) && was.get(m) !== look)) { const r = m.getBoundingClientRect(); if (r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top) under = now } } was = next;
      // Once it is clear it stays so while an effect is tried, and while it waits at its start to go again. Else it would blink there.
      if (now - under < 250 && (held || session.tasting || (plays && session.now5 !== clock && session.now5 <= session.bar.start))) under = now; clock = session.now5;
      e.classList.toggle('see', now - under < 250 && (held || now - used > 500) && (held || session.tasting || !(over || e.querySelector('button:focus-visible'))));
    }; for (const k of kinds) e.addEventListener(k, use, { passive: true }); e.addEventListener('pointerleave', out); raf = requestAnimationFrame(go); return () => { cancelAnimationFrame(raf); for (const k of kinds) e.removeEventListener(k, use); e.removeEventListener('pointerleave', out); e.classList.remove('see') };
  }, []);
}
function useTaste(wait: number) {
  const [aim, take] = useState<FxId | Use | null>(null), on = useRef(false);
  useEffect(() => { if (!aim && !on.current) return; const t = setTimeout(() => { on.current = !!aim; session.taste(aim) }, aim ? wait : 60); return () => clearTimeout(t) }, [aim]); useEffect(() => () => { if (on.current) session.taste(null) }, []);
  return [aim, take, /** Before something is really added. */ () => { on.current = false; session.taste(null); take(null) }] as const;
}
/** The effects people want most, always in sight, and the way to all of them. */
function Tiles({ s, list, set }: { s: State; list: boolean; set: (on: boolean) => void }) {
  const [, take, drop] = useTaste(200), off = s.mode === 'live';
  return <div className="tiles" role="group" aria-label="Add an effect" onPointerLeave={() => take(null)}>{TILES.map(id => { const i = item(id), on = id === 'also' ? !!s.also : session.had(id), can = session.can(id); return <button key={id} className="tile" aria-pressed={on} disabled={off || !can} title={can ? undefined : session.never ?? undefined} onPointerEnter={() => take(can ? id : null)} onClick={() => { drop(); set(false); session.add(id) }}><Tiny i={i} s={s} />{i.name}{on && <Check />}</button> })}
    <div className="adds"><button className="tile every" aria-expanded={list} aria-haspopup="dialog" disabled={off} onPointerEnter={() => take(null)} onClick={() => { drop(); set(!list) }}><svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden><path d="M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z" /></svg>See all effects</button>{list && <All s={s} close={() => set(false)} />}</div></div>;
}
const Check = () => <svg className="check" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2 6.500 5 9.500 10 3" /></svg>;
const WIDE = 560;
/** Every effect, as a grid. What the one under the mouse does is said below it. */
function All({ s, close }: { s: State; close: () => void }) {
  const [q, type] = useState(''), [at, go] = useState(-1), box = useRef<HTMLDivElement>(null), [aim, take, drop] = useTaste(140), found = find(q, session.named.map(n => n.name)).map(([t, all]) => [t, all.filter(i => mine(i.id) || session.can(i.id))] as const).filter(([, all]) => all.length), flat = found.flatMap(([, all]) => all), sel = at < 0 && q ? 0 : at, one = flat[sel], pick = (i: Row) => { drop(); close(); if (mine(i.id)) session.use(i.id.slice(4)); else session.add(i.id) };
  useEffect(() => { const out = (e: Event) => { const t = e.target as Element; if (!box.current?.contains(t) && !t.closest?.('[aria-haspopup=dialog]')) close() }; window.addEventListener('pointerdown', out, true); return () => window.removeEventListener('pointerdown', out, true) }, []);
  // Only the arrow keys scroll the grid. Pointing at a tile must never move it.
  const jump = (n: number) => { if (!flat[n]) return; go(n); take(flat[n].id); requestAnimationFrame(() => box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })) };
  /** The closest tile in the next line, up or down. */
  const line = (way: 1 | -1) => { if (sel < 0) return jump(0); const all = [...box.current!.querySelectorAll('[role=option]')].map(e => e.getBoundingClientRect()), me = all[sel], next = all.map((r, i) => ({ i, y: (r.y - me.y) * way, x: Math.abs(r.x - me.x) })).filter(r => r.y > 4).sort((a, b) => a.y - b.y || a.x - b.x)[0]; if (next) jump(next.i) };
  useClear(box);
  // Never taller than what is above the panel, and where it covers the least of the element.
  const h = s.home; useLayoutEffect(() => { const e = box.current!, fit = () => { const dock = e.closest('.dock')!.getBoundingClientRect(), r = e.getBoundingClientRect(), room = e.closest('.dock-high') ? innerHeight - r.top - 10 : r.bottom - 10, w = Math.min(WIDE, innerWidth - 32), over = (x: number) => (h ? Math.max(0, Math.min(x + w, h.x + h.w) - Math.max(x, h.x)) : 0), spots = [dock.right - w, innerWidth - w - 16, dock.x, 16].map(x => Math.min(innerWidth - w - 16, Math.max(16, x))), x = spots.reduce((a, b) => (over(b) < over(a) - 4 ? b : a)); e.style.setProperty('--room', `${Math.max(220, room)}px`); e.style.left = `${x - dock.x}px` }; fit(); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit) });
  return <div className="add" ref={box} onPointerLeave={() => take(null)} role="dialog" aria-label="All effects" data-typing onKeyDown={e => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (e.key === 'Escape') { e.stopPropagation(); close() } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); line(e.key === 'ArrowDown' ? 1 : -1) } else if (by && at >= 0) { e.preventDefault(); jump(at + by) } else if (e.key === 'Enter' && one) { e.preventDefault(); pick(one) } }}>
    <input autoFocus type="search" placeholder="Search effects" aria-label="Search what to add" role="combobox" aria-expanded aria-controls="add-list" value={q} onChange={e => { type(e.target.value); go(-1); take(null) }} />
    <div id="add-list" role="listbox" aria-label="What to add">{found.map(([t, all]) => <div key={t} role="group" aria-label={t}><p>{t}</p><div className="grid">{all.map(i => { const n = flat.indexOf(i), has = !mine(i.id) && session.had(i.id); return <button key={i.id} role="option" tabIndex={-1} aria-label={`${i.name} ${i.what}`} aria-selected={n === sel} onPointerMove={() => { if (n !== at) go(n); if (aim !== i.id) take(i.id) }} onClick={() => pick(i)}><Tiny i={i} s={s} /><span><b>{i.name}</b></span>{has && <Check />}</button> })}</div></div>)}{asked(q, 'also') && !session.can('also') ? <p className="none">{session.never}</p> : asked(q, 'text') && !session.can('text') ? <p className="none">{session.whole}</p> : asked(q, 'group') && s.text ? <p className="none">More elements can’t join while the text goes {s.text} by {s.text}.</p> : !session.can('drop') && STYLES.some(id => asked(q, id)) ? <p className="none">Styles go on {partOf(s.part) ? 'what it does first' : 'the entrance'}. The way back follows by itself.</p> : !flat.length && <p className="none">Nothing called “{q}”.</p>}</div>
    <p className="what">{one ? <><b>{one.name}</b> {one.what}.{!mine(one.id) && session.had(one.id) ? ' It has this already.' : ''}</> : `Point at one to try it on the ${session.called.toLowerCase()}.`}</p>
    {!q && <div className="foot">{REST.filter(i => i.id !== 'code' && i.id !== 'wrong' && session.can(i.id)).map(i => <button key={i.id} className={i.id === 'keep' ? 'first' : undefined} title={i.what} onClick={() => pick(i)}>{i.name}</button>)}</div>}</div>;
}

/** The control of one chip. It takes the place of the sentence, so there is only ever one. */
function Control({ s, id }: { s: State; id: FxId }) {
  const i = item(id),  name = session.called.toLowerCase(), when = <Scope s={s} tip={i.drag ? `drag the ${name} to ${i.name.toLowerCase()} it` : undefined} />, whole = <Scope s={s} all />, done = <button className="soft" onClick={() => session.open(null)}>Done</button>; let body: ReactNode = <p>{i.what}.</p>;
  if (i.knobs) body = <>{when}{i.knobs.map(k => { const v = k.key === 'reveal' ? Math.max(0, session.value(k.key) as number) : session.value(k.key) as number, set = (q: number) => session.effect(k.key, k.key === 'reveal' && q <= 0 ? NORMAL.reveal : q), max = session.top(k.key, k.max), pc = k.unit === '%' && k.max <= 2; return <Slider key={k.key} label={k.name} value={Math.min(max, Math.max(k.min, v))} min={k.min} max={max} step={pc ? 0.01 : 1} set={set} num={<Num label={k.name} value={v} unit={k.unit} per={pc ? 100 : 1} min={k.unit === '°' ? (k.key.startsWith('skew') ? -80 : -3600) : 0} max={k.unit === '°' ? (k.key.startsWith('skew') ? 80 : 3600) : k.key === 'opacity' ? 1 : k.key === 'reveal' ? 100 : pc ? 10 : 999} set={set} />} /> })}{id === 'reveal' && <div className="formats" role="radiogroup" aria-label="Direction">{WIPES.map(([w, t, d]) => <button key={w} role="radio" aria-label={t} title={t} aria-checked={s.wipe === w} onClick={() => session.wiping(w)}><Icon d={d} /></button>)}</div>}</>;
  else if (id === 'pivot') { const [x, y] = s.origin; body = <><Scope s={s} all tip="drag the orange dot" />{([['Across', x, (v: number) => session.turnAround(v, y)], ['Down', y, (v: number) => session.turnAround(x, v)]] as const).map(([n, v, set]) => <Slider key={n} label={n} value={Math.min(100, Math.max(0, v))} min={0} max={100} step={1} set={set} num={<Num label={n} value={v} unit="%" min={-200} max={300} set={set} />} />)}</> }
  else if (id === 'color') return <Tint s={s} done={done} />;
  else if (id === 'duration') { const v = session.lasts; body = <Slider label="It takes" value={Math.log2(v)} min={Math.log2(0.1)} max={Math.log2(5)} step={0.02} set={q => session.lasting(2 ** q)} num={<Num label="Duration" loose={s.length === null} value={v} unit="ms" per={1000} set={session.lasting} />} /> }
  else if (id === 'bounce') { const v = s.bounce ?? bounceOf(session.base); body = <Slider label="Bounce" value={v} min={0} max={0.8} step={0.01} set={session.bouncy} num={<Num label="Bounce" loose={s.bounce === null} value={v} unit="%" per={100} min={0} max={0.9} set={session.bouncy} />} /> }
  else if (id === 'strength') body = <Slider label="Strength" value={Math.min(2, s.strength)} min={0.1} max={2} step={0.01} set={session.strong} num={<Num label="Strength" value={s.strength} unit="%" per={100} min={0.1} max={3} set={session.strong} />} />;
  else if (id === 'shaking') body = <Slider label="How far" value={Math.min(40, session.shakes)} min={2} max={40} step={1} set={session.shaking} num={<Num label="Shake" value={session.shakes} unit="px" min={1} max={200} set={session.shaking} />} />;
  else if (id === 'delay') body = <Slider label="Wait first" value={Math.min(2, s.delay)} min={0} max={2} step={0.01} set={session.later} num={<Num label="Delay" value={s.delay} unit="ms" per={1000} min={0} max={60} set={session.later} />} />;
  else if (id === 'repeat') { const l = s.loop ?? { times: 0, back: false }, set = (p: Partial<Loop>) => session.looping({ ...l, ...p }); body = <><Choice label="How often" all={[...(s.also && s.part === 'in' ? [] : [['Forever', !l.times, () => set({ times: 0 })]] as [string, boolean, () => void][]), ['A few times', !!l.times, () => set({ times: l.times || 3 })]]} />{!!l.times && <Num label="Times" value={l.times} unit="times" min={2} max={999} set={v => set({ times: Math.round(v) })} />}<Choice label="Which way" all={[['Start over', !l.back, () => set({ back: false })], ['Back and forth', l.back, () => set({ back: true })]]} /></> }
  else if (id === 'when') { const t = s.trigger, it = s.others.length ? 'one of them' : `the ${name}`; body = <><Scope s={s} all /><Choice label="When it plays" all={WHEN.filter(([k]) => !s.also || !returns(k)).map(([k, n]) => [n, k === t, () => session.start(k)])} />{t === 'open' ? <button className="soft" onClick={session.flick}>{session.isOpen ? 'Close it' : 'Open it'}</button> : session.strays ? <button className="soft" title="Like this it waits away from its place until the mouse comes" onClick={() => session.answer(t as 'hover' | 'press')}>Keep the entrance too</button> : <small className="limit">{{ load: 'As soon as it’s on the page', hover: `Point at ${it} to try it`, press: `Press ${it} to try it`, view: 'Once, when it scrolls into view' }[t]}</small>}</> }
  else if (id === 'hover' || id === 'press') { const it = s.others.length ? 'one of them' : `the ${name}`, off = s.quiet[id]; body = <><Scope s={s} all />{s.also !== 'both' && <Choice label="What it answers to" all={[['On hover', id === 'hover', () => session.by('hover')], ['On press', id === 'press', () => session.by('press')]]} />}<small className="limit">{off ? 'Muted: it’s kept, but not in the code' : `${id === 'press' ? 'Press' : 'Point at'} ${it} to try it${s.bare ? '' : ', once it has arrived'}`}</small>{!session.last2 && <button className="soft" aria-pressed={!!off} title={off ? 'Back into the code' : 'Keeps it, but leaves it out of the code'} onClick={() => session.mute(id)}>{off ? 'Unmute' : 'Mute'}</button>}</> }
  else if (id === 'keep') return <Keep s={s} done={done} />;
  else if (id === 'solo') body = <p role="status">Click the one that should be different.</p>;
  else if (id === 'group') return <Together s={s} />;
  else if (id === 'text') body = <><Scope s={s} all /><Choice label="Split into" all={[['Words', s.text === 'word', () => session.split('word')], ['Letters', s.text === 'letter', () => session.split('letter')]]} /><Slider label="Each one starts later by" value={Math.min(0.3, s.beat)} min={0} max={0.3} step={0.005} set={session.pacing} num={<Num label="Spacing" value={s.beat} unit="ms" per={1000} min={0} max={5} set={session.pacing} />} /></>;
  else if (id === 'code') body = <><div className="formats" role="radiogroup" aria-label="Copy as">{FORMATS.map(([t], n) => <button key={t} role="radio" aria-checked={n === s.format} onClick={() => session.write({ format: n })}>{t}</button>)}</div>{s.format === 2 && <small className="limit">For pages without React. It needs the gsap package, which is free.</small>}{s.format === 1 && (s.leaves || !!session.also() || s.text || session.blends || s.trigger !== 'load') && <small className="limit">{s.text && `${SPLIT} `}{(!!session.also() || s.trigger !== 'load') && `${SCRIPT} ${session.also() ? `${LIVELY} ` : s.leaves && s.trigger !== 'view' ? `${LATE} ` : ''}`}{s.leaves && (s.trigger === 'load' || s.trigger === 'view') && 'CSS can’t remove an element. The one line of script that does is in the code. '}{session.blends && NEEDS}</small>}</>;
  else if (id === 'saved') body = <><p>{session.saved === 1 ? '1 recording is' : `${session.saved} recordings are`} on this computer, and nowhere else.</p><Forget /></>;
  return <div className="now edit">{['duration', 'bounce', 'strength', 'delay', 'repeat', 'shaking'].includes(id) && whole}{body}{done}</div>;
}
const Choice = ({ label, all }: { label: string; all: [string, boolean, () => void][] }) => <div className="formats" role="radiogroup" aria-label={label}>{all.map(([t, on, set]) => <button key={t} role="radio" aria-checked={on} onClick={set}>{t}</button>)}</div>;
const WIPES: [Wipe, string, string][] = [['right', 'To the right', 'M4 10h12M11 5l5 5-5 5'], ['left', 'To the left', 'M16 10H4M9 5l-5 5 5 5'], ['down', 'Downwards', 'M10 4v12M5 11l5 5 5-5'], ['up', 'Upwards', 'M10 16V4M5 9l5-5 5 5'], ['middle', 'From the middle', 'M7 10H2M13 10h5M4 7.500 1.500 10 4 12.500M16 7.500 18.500 10 16 12.500M10 8v4']];
/** A color can be typed too. */
function Hex({ value, set }: { value: string; set: (v: string) => void }) {
  const [text, write] = useState<string | null>(null), typed = useRef(false), done = () => { const v = text?.trim().replace(/^#?/, '#').toLowerCase(); if (v && /^#[\da-f]{6}$/.test(v) && v !== value) set(v); write(null) };
  return <input className="num" data-typing aria-label="Color, exact" style={{ width: '9ch' }} value={text ?? value} onFocus={e => { typed.current = false; write(value); const el = e.target; /* Safari puts the cursor somewhere after this, so it is selected in the next frame */ requestAnimationFrame(() => { if (document.activeElement === el && !typed.current) el.select() }) }} onChange={e => { typed.current = true; write(e.target.value) }} onBlur={done} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }} />;
}
const OTHER = ['#ffb020', '#2f6bff', '#d9480f'];
/** One color, or a gradient of up to five. The second line is only there for a gradient. */
function Tint({ s, done }: { s: State; done: ReactNode }) {
  const c = session.value('color') as string, f = isFill(c) ? read(c) : null, [i, pick] = useState(0), k = Math.min(i, (f?.stops.length ?? 1) - 1), one = f ? f.stops[k].color : c, line = useRef<HTMLDivElement>(null), held = useRef<{ x: number; moved: boolean } | null>(null);
  const put = (g: Fill) => session.effect('color', write(g)), paint = (v: string) => (f ? put({ ...f, stops: f.stops.map((q, j) => (j === k ? { ...q, color: v } : q)) }) : session.effect('color', v));
  const blend = () => { if (f) return; const kind = session.kind, far = (q: string) => [1, 3, 5].reduce((d, j) => d + Math.abs(parseInt(q.slice(j, j + 2), 16) - parseInt(c.slice(j, j + 2), 16)), 0); session.hold(); pick(1); put({ kind, place: kind === 'linear' ? [135] : [50, 50], stops: [{ color: c, at: 0 }, { color: OTHER.reduce((a, b) => (far(b) > far(a) ? b : a)), at: 100 }] }) }, solid = () => { if (f) { session.hold(); session.effect('color', plainest(c)) } };
  const slide = (to: number) => { if (!f) return; const me = { ...f.stops[k], at: Math.round(Math.min(100, Math.max(0, to))) }, stops = f.stops.map((q, j) => (j === k ? me : q)).sort((a, b) => a.at - b.at); pick(stops.indexOf(me)); put({ ...f, stops }) }, less = () => { if (!f || f.stops.length < 3) return; session.hold(); pick(Math.max(0, k - 1)); put({ ...f, stops: f.stops.filter((_, j) => j !== k) }) }, more = () => { if (!f || f.stops.length >= MOST) return; const w = widen(f); session.hold(); pick(w.i); put(w.fill) };
  const move = (e: PointerEvent) => { const h = held.current, r = line.current!.getBoundingClientRect(); if (!h) return; if (!h.moved) { if (Math.abs(e.clientX - h.x) < 3) return; h.moved = true; session.hold() } slide(((e.clientX - r.x) / r.width) * 100) }, up = () => { held.current = null };
  const well = <label className="tint"><span>{f ? `Color ${k + 1}` : s.own?.paint === 'color' ? 'Text color' : 'Color'}</span><input type="color" aria-label={f ? `Color ${k + 1}` : 'Color'} value={one} onPointerDown={session.hold} onChange={e => paint(e.target.value)} /><Hex value={one} set={v => { session.hold(); paint(v) }} /></label>;
  return <div className="now edit fill"><Scope s={s} tip={f ? (f.kind === 'linear' ? `drag across the ${session.called.toLowerCase()} to turn the colors` : 'drag the ring to move the colors') : undefined} /><Choice label="Fill" all={[['Solid', !f, solid], ['Gradient', !!f, blend]]} />{f ? <><Choice label="Gradient shape, for the whole animation" all={[['Straight', f.kind === 'linear', () => session.shapes('linear')], ['Circular', f.kind === 'radial', () => session.shapes('radial')]]} />{f.kind === 'linear' && <Num label="Gradient angle" value={f.place[0]} unit="°" min={-360} max={360} set={v => put({ ...f, place: [v] })} />}</> : well}{done}
    {f && <div className="grade"><div className="ramp" ref={line} data-typing role="group" aria-label="Colors of the gradient" style={{ background: css(write({ ...f, kind: 'linear', place: [90] })) }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>{f.stops.map((q, j) => <button key={j} aria-label={`Color ${j + 1}, at ${Math.round(q.at)}%`} aria-pressed={j === k} style={{ left: `${q.at}%`, background: q.color }} onPointerDown={e => { if (e.button) return; pick(j); line.current!.setPointerCapture(e.pointerId); held.current = { x: e.clientX, moved: false } }} onClick={() => pick(j)} onKeyDown={e => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (by) { e.preventDefault(); if (!e.repeat) session.hold(); slide(q.at + by) } if (e.key === 'Delete' || e.key === 'Backspace') less() }} />)}</div>{well}<button className="plain" disabled={f.stops.length >= MOST} onClick={more}>Add color</button><button className="plain" disabled={f.stops.length < 3} onClick={less}>Remove</button></div>}</div>;
}
const ORDERS: [Order, string][] = [['clicked', 'As I clicked them'], ['first', 'First to last'], ['last', 'Last to first'], ['middle', 'From the middle']];
/** Other elements that do the same. */
function Together({ s }: { s: State }) {
  const n = s.others.length, more = session.alike.length;
  const each = returns(s.trigger);
  return <div className="now edit">{!!n && <Scope s={s} all />}{n && each ? <p role="status">{s.joining ? 'Click others to add them. ' : ''}Each one plays by itself, when {s.trigger === 'press' ? 'it is pressed' : 'the mouse is on it'}.</p> : n ? <Slider label={s.joining ? 'Click others to add them. Each starts later by' : s.gap ? 'Each one starts later by' : 'All start together'} value={Math.min(0.5, s.gap)} min={0} max={0.5} step={0.01} set={session.spread} num={<Num label="Spacing" value={s.gap} unit="ms" per={1000} min={0} max={10} set={session.spread} />} /> : <p role="status">Click what should do the same.</p>}
    <div className="here">{n > 0 && !each && <label className="order">Order<select className="pick" aria-label="Who goes first" value={s.order} onChange={e => session.sort(e.target.value as Order)}>{ORDERS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>}{!!more && <button className="soft" onClick={session.addAlike}>{`Animate the other ${more} too`}</button>}{n > 0 && !more && !s.joining && <button className="soft" onClick={() => session.invite(true)}>Add others</button>}<button className="soft" onClick={() => session.open(null)}>Done</button></div></div>;
}
const FEELS: [Feel | undefined, string][] = [[undefined, 'Original'], ['smooth', 'Smooth'], ['soft', 'Soft end'], ['rush', 'Speeds up'], ['bouncy', 'Bouncy']];
/** The step it is paused on: how it feels and how long it takes. */
function Leg({ s }: { s: State }) {
  const l = session.leg!, off = s.mode === 'live';
  return <div className="leg"><span>{l.rest ? 'This pause' : l.of > 1 ? `Step ${l.n} of ${l.of}` : 'Movement'}</span>{!l.rest && <div className="versions" role="radiogroup" aria-label="Feel of this step">{FEELS.map(([id, t]) => <button key={t} role="radio" aria-checked={l.edit?.feel === id} disabled={off} onClick={() => session.feel(id)}>{t}</button>)}</div>}
    <div className="time"><button aria-label="Shorter" title="Shorter" onClick={() => session.hurry(1.25)}><Icon d="M5 10h10" /></button><Num label="Length of this step" value={l.till - l.at} unit="ms" per={1000} min={0.02} max={20} set={v => session.hurry((l.till - l.at) / v)} /><button aria-label="Longer" title="Longer" onClick={() => session.hurry(0.8)}><Icon d="M5 10h10M10 5v10" /></button></div></div>;
}

/** Like a video player. Dots are poses. */
function PlayBar({ s }: { s: State }) {
  const line = useRef<HTMLDivElement>(null), held = useRef<{ dot: boolean; x: number; moved: boolean } | null>(null), live = s.mode === 'live', paused = s.at !== null, dots = session.dots, now = paused ? Math.round(session.toBar(session.progress) * 100) : 0, zone = session.bar, wide = zone.to - zone.from, before = ((zone.start - zone.from) / wide) * 100, after = ((zone.to - zone.land) / wide) * 100, leg = session.leg;
  const u = (e: PointerEvent) => { const r = line.current!.getBoundingClientRect(); return session.fromBar(Math.min(1, Math.max(0, (e.clientX - r.x) / r.width))) }, name = (at: At, i: number) => (at === 0 ? 'Start' : at === 'end' ? 'End' : `Pose ${i}`);
  const down = (e: PointerEvent, at?: At) => { if (e.button || live) return; e.stopPropagation(); line.current!.setPointerCapture(e.pointerId); held.current = { dot: typeof at === 'number' && at !== 0, x: e.clientX, moved: false }; if (at === undefined) session.scrub(u(e)); else session.goTo(at) };
  const move = (e: PointerEvent) => { const h = held.current; if (!h) return; if (!h.moved) { if (Math.abs(e.clientX - h.x) < 4) return; h.moved = true; if (h.dot) session.hold() } if (h.dot) session.shift(u(e)); else session.scrub(u(e)) }, up = () => { const h = held.current; held.current = null; if (h?.dot && h.moved) session.letGo() };
  return <div className="player"><button className="play" disabled={live} aria-label={paused ? 'Play' : 'Pause'} title="Space" onClick={session.toggle}><PlayIcon paused={paused} /></button>
    <div className="bar" ref={line} onPointerDown={e => down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}><i className="zone" style={{ left: 0, width: `calc(${before}% - 3px)` }} />{session.legs.map((l, i) => { const a = session.toBar(l.from) * 100, b = session.toBar(l.to) * 100; return <div key={i} className={`rail ${l.rest ? 'rest' : ''} ${leg?.i === i ? 'on' : ''}`} style={{ left: `${a}%`, width: `calc(${b - a}% - ${i < session.legs.length - 1 ? 3 : 0}px)` }} /> })}<i className="zone" style={{ right: 0, width: `calc(${after}% - 3px)` }} />
      {dots.map((d, i) => <button key={i} className={`dot ${d.at === 0 || d.at === 'end' ? 'edge' : d.rest ? 'rest' : ''}`} aria-label={name(d.at, i)} aria-current={paused && d.at === s.at ? 'true' : undefined} style={{ left: `${session.toBar(d.u) * 100}%`, ...(s.open === 'color' && { ['--tone' as string]: session.toneOf(d.at) }) }} onPointerDown={e => down(e, d.at)} onClick={e => { if (!e.detail) session.goTo(d.at) }} onKeyDown={e => { const by = { ArrowLeft: -0.01, ArrowRight: 0.01 }[e.key]; if (by && typeof d.at === 'number' && d.at !== 0) { e.preventDefault(); session.goTo(d.at); session.hold(); session.shift(d.u + by); session.letGo() } }} />)}
      <div className="head" ref={e => { session.head = e }} role="slider" tabIndex={0} aria-label="Moment" aria-valuemin={0} aria-valuemax={100} aria-valuenow={now} onKeyDown={e => { const by = { ArrowLeft: -0.02, ArrowRight: 0.02 }[e.key]; if (by) { e.preventDefault(); session.scrub(session.progress + by, 0) } }} /></div></div>;
}

/** What is copied is on the button. The code itself is one click away. */
function Copy({ s }: { s: State }) {
  const format = s.format, shown = s.open === 'code', [said, say] = useState(''), copy = async () => { session.met(); const text = session.code(FORMATS[format][1]); try { await navigator.clipboard.writeText(format === 3 ? text : `${text}\n/*\nFor your agent:\n${session.code(toNote)}*/\n`); say(`Copied: ${s.others.length ? `${s.others.length + 1} × ` : ''}${s.name.toLowerCase()}`) } catch { say('Select it above'); session.open('code') } setTimeout(() => say(''), 1800) };
  return <div className="take"><button className="soft" aria-expanded={shown} disabled={s.mode === 'live'} onClick={() => session.open(shown ? null : 'code')}>{shown ? 'Hide code' : 'Show code'}</button><button className="main copy" onClick={copy} disabled={s.mode === 'live'}>{said || `Copy ${['React code', 'CSS', 'GSAP code', 'note'][format]}`}</button></div>;
}

const HANDLES: [string, string][] = [['nw', 'Resize'], ['ne', 'Resize'], ['se', 'Resize'], ['sw', 'Resize'], ['e', 'Stretch sideways'], ['s', 'Stretch up and down'], ['turn', 'Turn']];
/** Like in a design tool: corners resize, sides stretch, the round handle turns. */
function Handles({ s }: { s: State }) {
  return <div className={`frame ${s.mode} ${s.at !== null ? 'paused' : ''} ${s.landing ? 'near' : ''} ${session.trying ? 'trying' : ''}`} data-tool ref={e => { session.frame = e }} aria-hidden>
    {(own?.basic ? [] : HANDLES).map(([id, title]) => <i key={id} data-handle={id} className={id} title={title}>{id === 'turn' && <Icon d="M15.500 6.500A6.500 6.500 0 1 0 16.500 11M16 3v4h-4" />}</i>)}
    {s.open === 'color' && session.drags && <Ray c={session.value('color') as string} />}
    {s.open === 'pivot' && <i data-handle="pivot" className="pivot" title="Pivot" style={{ left: `${s.origin[0]}%`, top: `${s.origin[1]}%` }} />}
  </div>;
}

/** Which way a straight gradient runs, or where the middle of a circular one is. */
function Ray({ c }: { c: string }) { const { kind, place } = read(c); return kind === 'linear' ? <i className="ray" style={{ rotate: `${place[0]}deg` }} /> : <i className="ray middle" style={{ left: `${place[0]}%`, top: `${place[1]}%` }} /> }

function Forget() {
  const [sure, setSure] = useState(false), n = session.saved; if (!n) return null;
  return <button className="plain" onBlur={() => setSure(false)} onClick={() => { if (sure) { void session.forget(); setSure(false) } else setSure(true) }}>{sure ? `Delete ${n} for good?` : `Delete recordings (${n})`}</button>;
}

function Slider({ label, value, num, min, max, step, set }: { label: string; value: number; /** The number beside it, which can be typed. */ num: ReactNode; min: number; max: number; step: number; set: (v: number) => void }) {
  return <div className="slider"><span>{label}</span>{num}<input type="range" aria-label={label} min={min} max={max} step={step} value={value} style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }} onPointerDown={session.hold} onKeyDown={e => { if (!e.repeat && /^(Arrow|Page|Home|End)/.test(e.key)) session.hold() }} onChange={e => set(+e.target.value)} /></div>;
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
