// An entrance, and something more while the mouse is on it, while it is pressed, or both. First it arrives, then it answers.
// Whatever comes next goes on from where the element is. The preview, the tests and all formats follow the `Stage` here.
import { NORMAL, PROPS, type Pose, type Spec, type Track } from './types.ts';
import { clip, EYE, first, INNER, last, partAt, pose, round, settle, still, stop, whole } from './play.ts';
import { alike, isFill } from './paint.ts';
import { colorAt, even } from './layers.ts';
import { carry } from './exit.ts';
import { back, roams, since, type Trigger } from './trigger.ts';
import { describe } from './understand.ts';
import { called, coarse, cssEase, frames, gradient, kebab, lineOf, LIVELY, ms, n, onText, order, ordered, pascal, rests, springCurve, START, transition, VARS, whom, write, type Group } from './export.ts';

export type Key = keyof Pose; const KEYS: Key[] = ['x', 'y', ...PROPS], SOFT: [number, number, number, number] = [0.2, 0, 0, 1];
/** What it does on hover or on press, and how it goes back. */
export type Answer = { on: Spec; off: Spec };
/** What it does once it is there. With both, `press` comes on top of a hover. */
export type Also = { by: 'hover' | 'press'; press?: Answer } & Answer;
/** One of the two, and what it changes. */
export type Act = Answer & { keys: Key[] };
export type Woven = { enter: Spec; exit: Spec | null; /** Everything that ever changes. */ all: Key[]; hover: Act | null; press: Act | null; /** What both change. A press has it for as long as it is held. */ shared: Key[]; /** Letting go while the mouse is still on it. */ over: Spec | null };
const by = (t: Track, d: number): Track => (d ? t.kind === 'keys' ? { ...t, values: t.values.map(v => v + d) } : { ...t, from: t.from + d, to: t.to + d } : t), begin = (t: Track, v: number): Track => (t.kind === 'keys' ? { ...t, values: [v, ...t.values.slice(1)] } : { ...t, from: v });
const has = (s: Spec, k: Key) => k === 'x' || k === 'y' || !!s[k];

/** It answers from where the entrance left it: moving and turning come on top of that, anything else begins there. */
export function stays(enter: Spec, on: Spec): Spec {
  const p = pose(enter, stop(enter)), r: Spec = { ...on, x: by(on.x, p.x - first(on.x)), y: by(on.y, p.y - first(on.y)) };
  for (const k of PROPS) { const a = on[k]; if (!a || !enter[k]) continue; if (k === 'color') r.palette = [enter.palette![Math.round(p.color)], ...on.palette!.slice(1)]; else r[k] = { ...a, track: k.startsWith('rotate') ? by(a.track, p[k] - first(a.track)) : begin(a.track, p[k]) } }
  return carry(enter, r);
}
/** How it is before anything happens, as an entrance that does nothing. */
export function stands(on: Spec): Spec { const p = pose(on, 0), hold = (v: number): Track => ({ kind: 'ease', from: v, to: v, ease: SOFT }), r: Spec = { duration: 0.1, x: hold(p.x), y: hold(p.y), straight: true, features: [], ...(on.origin && { origin: on.origin }), ...(on.paint && { paint: on.paint }), ...(on.cast && { cast: on.cast }), ...(on.wipe && { wipe: on.wipe }) }; for (const k of PROPS) if (on[k]) r[k] = { delay: 0, duration: 0.1, track: hold(k === 'color' ? 0 : first(on[k].track)) }; if (on.color) { const c = on.palette![Math.round(first(on.color.track))]; r.palette = [c, c] } return r }
/** The way back when it ends where it began: it only has to stop what is still going on. */
export function calm(on: Spec): Spec {
  const go = (t: Track): Track => ({ kind: 'ease', from: last(t), to: first(t), ease: SOFT }), r: Spec = { ...on, duration: 0.25, x: go(on.x), y: go(on.y), features: [] }; delete r.lead; delete r.cuts; delete r.wait; delete r.delay; delete r.loop;
  for (const k of PROPS) if (on[k]) r[k] = { delay: 0, duration: 0.25, track: k === 'color' ? { kind: 'ease', from: 0, to: 1, ease: SOFT } : go(on[k].track) }; if (on.color) r.palette = [on.palette![Math.round(last(on.color.track))], on.palette![Math.round(first(on.color.track))]]; return r;
}
/** Puts all of it together, so that each part knows everything the others change. */
export function weave(from: Spec, out: Spec | null | undefined, also: Also | null, open = false): Woven {
  let enter: Spec = { ...from }; const exit = out ? { ...out } : null, answer = (a: Answer | null | undefined) => { if (!a) return null; const on = stays(from, a.on); return { on, off: back(on, carry(on, a.off)) } }, hover = answer(also?.by === 'hover' ? also : null), press = answer(also?.by === 'press' ? also : also?.press), acts = [hover, press].filter(q => !!q), every = () => [enter, ...acts.flatMap(q => [q.on, q.off]), ...(exit ? [exit] : [])];
  /** Holds a value that this part leaves alone. */
  const hold = (r: Spec, k: Key, like: Spec, v: number, c?: string) => { if (k === 'x' || k === 'y') return; if (k === 'color') { r.palette = [c!, c!]; r.paint = like.paint; v = 0 } if (k === 'shadow') r.cast = like.cast; if (k === 'reveal') r.wipe = like.wipe; r[k] = { delay: 0, duration: r.duration, track: { kind: 'ease', from: v, to: v, ease: SOFT } } };
  for (const k of PROPS) { const like = every().find(q => q[k]); if (!like || enter[k]) continue; hold(enter, k, like, k === 'radius' ? first(like[k]!.track) : NORMAL[k], k === 'color' ? like.palette![Math.round(first(like.color!.track))] : undefined) }
  const end = stop(enter), rest = pose(enter, end), color = colorAt(enter, end) ?? undefined; for (const [r, need] of [...acts.flatMap(q => [[q.on, q.off], [q.off, q.on]]), ...(exit ? [...acts.flatMap(q => [[exit, q.on], [exit, q.off]]), ...(open ? [[exit, enter]] : [])] : [])] as [Spec, Spec][]) for (const k of PROPS) if (need[k] && !r[k]) hold(r, k, enter, rest[k], color);
  if (every().some(q => q.palette?.some(isFill))) { const all = alike(every().flatMap(q => q.palette ?? [])); let i = 0; for (const q of every()) if (q.palette) q.palette = all.slice(i, (i += q.palette.length)) }
  const origin = enter.origin ?? acts.find(q => q.on.origin)?.on.origin ?? exit?.origin; for (const q of every()) if (origin) q.origin = origin;
  enter = enter.loop ? even(enter) : enter; for (const q of acts) if (q.on.loop) q.on = even(q.on);
  const moves = (q: Spec, k: Key) => has(q, k) && !still(lineOf(q, k)!.track), act = (q: Answer | null): Act | null => q && { ...q, keys: KEYS.filter(k => moves(q.on, k) || moves(q.off, k)) }, h = act(hover), p = act(press), shared = h && p ? h.keys.filter(k => p.keys.includes(k)) : [];
  return { enter, exit, hover: h, press: p, shared, over: shared.length ? lets(h!.on, p!.off, shared) : null, all: KEYS.filter(k => h?.keys.includes(k) || p?.keys.includes(k) || every().some(q => has(q, k) && (moves(q, k) || first(lineOf(q, k)!.track) !== NORMAL[k]))) };
}
/** Letting go, but to how it looks under the mouse. What repeats forever has no such look, so that goes back to normal. */
function lets(hover: Spec, off: Spec, shared: Key[]): Spec {
  if (hover.loop && !hover.loop.times) return off; const to: Spec = { ...off }, hold = (v: number): Track => ({ kind: 'ease', from: v, to: v, ease: SOFT }), end = pose(hover, stop(hover));
  for (const k of KEYS) { if (!has(off, k)) continue; const v = shared.includes(k) ? end[k] : last(lineOf(off, k)!.track); if (k === 'x' || k === 'y') to[k] = hold(v); else if (k === 'color') { const c = shared.includes(k) ? colorAt(hover, stop(hover))! : off.palette![Math.round(v)]; to.palette = [c, c]; to.color = { ...off.color!, track: hold(0) } } else to[k] = { ...off[k]!, track: hold(v) } }
  return back(to, off);
}

export type Doing = 'in' | 'out' | 'on' | 'off' | 'down' | 'up'; type Run = { spec: Spec; from: number; part: Doing };
/** One element, on any clock, in seconds. Every value has its own run, so a press only takes over what it changes and the hover goes on with the rest. */
export class Stage {
  phase: 'waits' | 'in' | 'there' | 'out' | 'gone' = 'waits'; readonly parts: Woven; /** Seconds before it notices that it has arrived. A browser takes a frame or two. */ pause = 0; private runs = new Map<Key, Run>(); private over = false; private down = false; private from = 0; private open: boolean; private bare: boolean;
  constructor(enter: Spec, exit: Spec | null, also: Also | null, trigger: Trigger) { this.open = trigger === 'open'; this.parts = weave(enter, exit, also, this.open); this.bare = bare(this.parts, trigger); if (this.open) this.phase = 'gone'; this.play(this.parts.enter, this.parts.all, 0, 'in', true) }
  private when(r: Run, now: number) { return this.phase === 'waits' ? 0 : round(r.spec, now - r.from) }
  /** Everything as it is at that moment, as an animation that stands still. */
  peek(now: number): Spec {
    const e = this.parts.enter, s: Spec = { duration: 0, x: e.x, y: e.y, straight: true, features: [], ...(e.origin && { origin: e.origin }), ...(e.paint && { paint: e.paint }), ...(e.cast && { cast: e.cast }), ...(e.wipe && { wipe: e.wipe }) }, hold = (v: number): Track => ({ kind: 'ease', from: v, to: v, ease: SOFT }); s.x = hold(0); s.y = hold(0);
    for (const [k, r] of this.runs) { const t = this.when(r, now); if (k === 'x' || k === 'y') s[k] = hold(pose(r.spec, t)[k]); else if (k === 'color') { const c = colorAt(r.spec, t); if (c) { s.palette = [c, c]; s.color = { delay: 0, duration: 0, track: hold(0) } } } else if (r.spec[k]) s[k] = { delay: 0, duration: 0, track: hold(partAt(r.spec[k], t)) } } return s;
  }
  private play(next: Spec, keys: Key[], now: number, part: Doing, fresh = false) { if (!fresh && !next.loop) { const s = this.peek(now), p = pose(s, 0); for (const k of PROPS) if (s[k]) p[k] = first(s[k].track); next = since(next, p, colorAt(s, 0)) } for (const k of keys) this.runs.set(k, { spec: next, from: now, part }) }
  private hover(on: boolean, now: number) { const h = this.parts.hover; if (h) this.play(on ? h.on : h.off, this.down ? h.keys.filter(k => !this.parts.shared.includes(k)) : h.keys, now, on ? 'on' : 'off') }
  private press(on: boolean, now: number) { const p = this.parts.press; if (p) this.play(on ? p.on : (this.over && this.parts.over) || p.off, p.keys, now, on ? 'down' : 'up') }
  at(now: number): Spec { const there = this.from + whole(this.parts.enter) + this.pause; if (this.phase === 'in' && now >= there) { this.phase = 'there'; if (this.over) this.hover(true, there); if (this.down) this.press(true, there) } return this.peek(now) }
  /** How far a part is, or null when it isn't doing that. */
  clock(part: Doing, now: number) { const all = [...this.runs.values()].filter(r => r.part === part); return this.phase === 'waits' || this.phase === 'gone' || !all.length ? null : this.when(all.at(-1)!, now) }
  /** It appears: on the page, in view, or because it is opened. `wait` is for its turn. */
  start(now: number, wait = 0) { if (this.phase === 'in' || this.phase === 'there') return; const fresh = this.phase !== 'out' || this.gone(now); this.play(this.parts.enter, this.parts.all, now, 'in', fresh); for (const r of this.runs.values()) r.from = now + wait; this.from = now + wait; this.phase = this.bare ? 'there' : 'in' }
  /** The mouse comes or goes, or it is pressed or let go. */
  touch(by: 'hover' | 'press', on: boolean, now: number) { this.at(now); if (by === 'hover') { if (this.over === on) return; this.over = on } else { if (this.down === on) return; this.down = on } if (this.phase !== 'there') return; if (by === 'hover') this.hover(on, now); else this.press(on, now) }
  leave(now: number, wait = 0) { this.at(now); if (this.phase === 'out' || this.phase === 'gone') return; if (!this.parts.exit) { this.phase = 'gone'; return } this.play(this.parts.exit, this.parts.all, now, 'out'); for (const r of this.runs.values()) r.from = now + wait; this.from = now + wait; this.phase = 'out' }
  gone(now: number) { return this.phase === 'gone' || (this.phase === 'out' && now - this.from >= whole(this.parts.exit!)) }
}

const WHILE = { hover: 'the mouse is on it', press: 'it is pressed' } as const;
/** A sentence for each, for whoever reads the code. */
export const answers = (w: Woven, who: string) => (['hover', 'press'] as const).flatMap(q => (w[q] ? [`While ${WHILE[q]}: ${describe(w[q].on, who)}`] : []));
/** What applies to all formats. */
export const manners = (w: Woven, bare: boolean) => [`${bare ? 'It' : 'That begins once it has arrived, and it'} goes back from wherever it is.${w.shared.length ? ' What both change belongs to the press while it is held.' : ''}`, `For the keyboard, ${[...(w.hover ? ['focus is like the mouse'] : []), ...(w.press ? ['Enter and Space press it'] : [])].join(', and ')}. The element, or something in it, has to be able to get focus, like a button.`];
/** Does something else have to notice the mouse, or that it is in view? */
export const boxed = (w: Woven, when: Trigger) => (!!w.hover && roams(w.hover.on, w.hover.off, w.press?.on, w.press?.off)) || (when === 'view' && roams(w.enter, w.exit));
/** Has it no entrance? Then it is there from the start. */
export const bare = (w: Woven, when: Trigger) => when === 'load' && w.all.every(k => still(lineOf(w.enter, k)!.track));
/** Everything it can do once it is there, by name. `keys` is what that changes. */
export type Deed = { name: 'hover' | 'unhover' | 'press' | 'release' | 'releaseOver'; spec: Spec; keys: Key[] };
export const deeds = (w: Woven): Deed[] => [...(w.hover ? [{ name: 'hover' as const, spec: w.hover.on, keys: w.hover.keys }, { name: 'unhover' as const, spec: w.hover.off, keys: w.hover.keys }] : []), ...(w.press ? [{ name: 'press' as const, spec: w.press.on, keys: w.press.keys }, { name: 'release' as const, spec: w.press.off, keys: w.press.keys }, ...(w.over ? [{ name: 'releaseOver' as const, spec: w.over, keys: w.press.keys }] : [])] : [])];
export const ENDS = '["pointerup", "pointercancel", "contextmenu", "keyup", "blur"]';

export function motionBoth(from: Spec, name: string, group: Group | undefined, out: Spec | null | undefined, when: Trigger, also: Also, /** Something else reads how far it is moved, so that is written out. */ told = false): string {
  const open = when === 'open', view = when === 'view', w = weave(from, out, also, open), { enter: s, exit, all, shared } = w, acts = deeds(w), none = bare(w, when), shape = ordered(all, false, told), who = whom(name, group), C = pascal(name), box = boxed(w, when), specs = [s, ...acts.map(q => q.spec), exit]; let smooth = false;
  const id = (k: Key) => (shape && VARS[k] ? `"${VARS[k]![0]}"` : called(specs.find(q => q && has(q, k)) ?? s, k)), say = (q: Spec, k: Key, v: number) => { const t = write(q, k, v); return shape && VARS[k] ? (VARS[k]![1] ? `"${t}${VARS[k]![1]}"` : t) : ['color', 'blur', 'shadow', 'reveal'].includes(k) ? `"${t}"` : t };
  const state = (nm: string, q: Spec, keys: Key[], turns: boolean, g?: Group, each = false) => {
    const ls = keys.map(k => lineOf(q, k)!), items = ls.map(l => { const t = l.track, v = t.kind === 'keys' ? t.values.map((v, i) => (i || q.loop ? say(q, l.key, v) : 'null')) : q.loop && !still(t) ? [say(q, l.key, t.from), say(q, l.key, t.to)] : null; return `${id(l.key)}: ${v ? `[${v.join(', ')}]` : say(q, l.key, last(t))}` }), ts = ls.map(l => transition(l, g, q, !!shape && !!VARS[l.key]?.[1], turns)), one = !each && ts.every(t => t === ts[0]);
    if (each || !one || ls.some(l => !(shape && VARS[l.key]) && coarse(l))) smooth = true;
    return `  ${nm}: {${items.map(t => `\n    ${t},`).join('')}\n    transition: ${one ? (ts[0] ?? '{ duration: 0 }') : `{\n${ls.map((l, i) => `      ${id(l.key)}: ${ts[i].replace(/\n/g, '\n  ')},`).join('\n')}\n    }`},\n  },`;
  };
  const values = (q: Spec, get: (k: Key) => number, keys = all) => `{ ${keys.map(k => `${id(k)}: ${say(q, k, get(k))}`).join(', ')}`, at = (q: Spec) => (k: Key) => rests(lineOf(q, k)!, q), moving = all.filter(k => open || !still(lineOf(s, k)!.track)), some = [...new Set(acts.flatMap(q => q.keys))];
  const goes = exit && all.filter(k => open || some.includes(k) || has(exit, k) && last(lineOf(exit, k)!.track) !== at(s)(k) || has(exit, k) && !still(lineOf(exit, k)!.track));
  const states = [...(none ? [] : [`  start: ${values(s, k => first(lineOf(s, k)!.track))} },`, state('enter', s, moving, open, group)]), ...(exit ? [state('leave', exit, goes!, true, group)] : [])].join('\n'), now = (nm: string, q: Spec, keys = all, timed = true) => `  ${nm}: ${values(q, at(q), keys)}${timed ? ', transition: { duration: 0 }' : ''} },`;
  const does = acts.map(q => state(q.name, q.spec, q.keys, true, undefined, true)).join('\n');
  const looks = [...(shape ? [`transform: "${shape}"`] : []), ...(s.origin ? [`transformOrigin: "${s.origin.map(v => `${n(v)}%`).join(' ')}"`] : []), ...(onText(...specs) ? ['backgroundClip: "text"', 'WebkitTextFillColor: "transparent"'] : [])], inner = open ? `${C}Inside` : `${C}Motion`, args = group ? `{ order = 0, ...props }: HTMLMotionProps<"div"> & { order?: number }` : 'props: HTMLMotionProps<"div">';
  const life = [...(states ? [`variants={${`reduced ? still : moves${group ? '(order)' : ''}`}}`] : []), none ? 'initial={false}' : 'initial="start"', 'animate={now}', ...(exit ? ['exit={reduced ? undefined : "leave"}'] : []), ...(none ? [] : ['onAnimationComplete={finished}']), ...(smooth ? ['onUpdate={exact}'] : [])], mouse = w.hover ? ['onPointerEnter={e => e.pointerType !== "touch" && hover({ mouse: true })}', 'onPointerLeave={() => hover({ mouse: false })}'] : [], keys = [...(w.hover ? ['onFocus={e => e.target.matches(":focus-visible") && hover({ focus: true })}', 'onBlur={() => hover({ focus: false })}'] : []), ...(w.press ? ['onPointerDown={e => e.button === 0 && press(true)}', 'onKeyDown={e => (e.key === "Enter" || e.key === " ") && press(true)}'] : [])], sees = view ? ['onViewportEnter={() => show(was => was === "start" ? "enter" : was)}', 'viewport={{ once: true, amount: 0.3 }}'] : [], own = [...life, ...(box ? keys : [...mouse, ...keys, ...sees]), '{...props}', ...(looks.length ? [`style={{ ${looks.join(', ')}, ...props.style }}`] : [])], outer = box ? [...mouse, ...sees] : [], tag = (pad: string) => `<motion.div${own.map(q => `\n${pad}  ${q}`).join('')}\n${pad}/>`;
  const hooks = [...(open && exit ? ['AnimatePresence'] : []), 'motion', ...(open && exit ? ['useIsPresent'] : []), 'useReducedMotion'], skip = shared.length > 0;
  return `${none ? '' : `// ${describe(s, who)}${START[when] ? `\n// ${START[when]}` : ''}\n`}${[...answers(w, who), ...manners(w, none)].map(q => `// ${q}`).join('\n')}${exit ? `
// On its way out: ${describe(exit, who)}${open ? '' : `
// It can only leave when it is directly inside AnimatePresence, also from "motion/react":
// <AnimatePresence>{open && <${C}Motion key="${kebab(name)}" />}</AnimatePresence>`}` : ''}
import { ${hooks.join(', ')}, type HTMLMotionProps${states ? ', type Variants' : ''} } from "motion/react";
import { ${[...(w.press || (open && exit) ? ['useEffect'] : []), 'useRef', 'useState'].join(', ')} } from "react";

${states ? `${group ? `// Give each one its place in the row: ${order(group)}.\nconst moves = (order: number) => ({` : 'const moves = {'}
${states}
}${group ? ')' : ''} satisfies Variants;

` : ''}// What it does once it is there. Each one changes only what it names, from wherever that is.
const acts = {
${does}
};
${skip ? `const both = [${shared.map(k => id(k).replace(/^(?!")(.*)$/, '"$1"')).join(', ')}]; // what a press takes over from the hover\n` : ''}
// ${none ? 'How it is when nothing happens.' : 'Where the entrance leaves it.'}
const there = ${values(s, at(s))} };

// With reduced motion it changes at once.
const still = {
${[...(none ? [] : [now('start', s), now('enter', s)]), ...acts.map(q => now(q.name, q.spec, q.keys, false))].join('\n')}
};
${smooth ? `
// Keeps the movement exact. Without this, Motion simplifies it to a few straight lines.
const exact = () => {};
` : ''}${all.includes('color') ? '\n// The colors are written as color(srgb …) so they blend evenly, as in CSS.\n' : ''}${shape ? `
// The transform is written out below, so its parts come in the same order as in the preview. Motion animates each part.
` : ''}
${open ? `export function ${C}Motion({ open, ...props }: HTMLMotionProps<"div"> & { open: boolean${group ? '; order?: number' : ''} }) {
  return ${exit ? `<AnimatePresence>{open && <${inner} key="${kebab(name)}" {...props} />}</AnimatePresence>` : `open && <${inner} {...props} />`};
}

function` : 'export function'} ${inner}(${args}) {
  const reduced = useReducedMotion(), is = useRef({ arrived: ${none}, mouse: false, focus: false, over: false, down: false }).current;
  const [now, show] = useState<string | Record<string, any>>(${none ? 'there' : view ? '"start"' : '"enter"'});${open && exit ? `
  // Opened again while it was still leaving: it arrives once more.
  const here = useIsPresent();
  useEffect(() => { if (!here) { is.arrived = false; show("enter"); } }, [here]);` : ''}
  // Whatever this one doesn't name goes on with what it was doing.
  const play = (what: keyof typeof acts${skip ? ', not: string[] = []' : ''}) => show(was => {
    const next: Record<string, any> = typeof was === "string" ? { ...there } : { ...was }, timing: Record<string, any> = { default: { duration: 0 }, ...next.transition };
    const { transition, ...values }: Record<string, any> = reduced ? { ...still[what], transition: {} } : acts[what];
    for (const k in values) {
      ${skip ? 'if (not.includes(k)) continue;\n      ' : ''}const to = values[k], t = transition[k] ?? { duration: 0 }, again = String(to) === String(next[k]);
      // Motion only starts what has a new target. The same one again gets a first step that does nothing.
      next[k] = again ? [null].concat(to) : to;
      timing[k] = again && t.times ? { ...t, times: [0, ...t.times], ease: typeof t.ease[0] === "number" ? t.ease : ["linear"].concat(t.ease) } : t;
    }
    return { ...next, transition: timing };
  });${w.hover ? `
  const hover = (by: { mouse?: boolean; focus?: boolean }) => {
    Object.assign(is, by);
    const over = is.mouse || is.focus;
    if (over === is.over) return;
    is.over = over;
    if (is.arrived) play(over ? "hover" : "unhover"${skip ? ', is.down ? both : []' : ''});
  };` : ''}${w.press ? `
  const press = (down: boolean) => {
    if (down === is.down) return;
    is.down = down;
    if (is.arrived) play(down ? "press" : ${w.over ? 'is.over ? "releaseOver" : ' : ''}"release");
  };
  useEffect(() => {
    // Let go anywhere, also outside of it.
    const ends = ${ENDS}, end = () => press(false);
    ends.forEach(e => window.addEventListener(e, end));
    return () => ends.forEach(e => window.removeEventListener(e, end));
  });` : ''}${none ? '' : `
  const finished = (done: unknown) => {
    if (done !== "enter") return;
    is.arrived = true;${w.hover ? `
    if (is.over) play("hover"${skip ? ', is.down ? both : []' : ''});` : ''}${w.press ? '\n    if (is.down) play("press");' : ''}
  };`}
  return (${box ? `
    // This box stays in place, so the movement can't pull it away from the mouse${view ? ', or out of view' : ''}.
    <motion.div${outer.map(q => `\n      ${q}`).join('')}
    >
      ${tag('      ')}
    </motion.div>` : `
    ${tag('    ')}`}
  );
}
`;
}

/** What the CSS animates: a variable for each value, so that each can have an animation of its own. */
const SYNTAX: Partial<Record<Key, [name: string, syntax: string, unit: string]>> = { opacity: ['--fade', 'number', ''], blur: ['--blur', 'length', 'px'], radius: ['--corners', 'length', 'px'], shadow: ['--shadow', 'number', ''], reveal: ['--reveal', 'percentage', '%'], color: ['--color', 'color', ''] };
export function cssBoth(from: Spec, name: string, group: Group | undefined, out: Spec | null | undefined, when: Trigger, also: Also): string {
  const open = when === 'open', view = when === 'view', w = weave(from, out, also, open), { enter: s, exit, all, shared } = w, acts = deeds(w), none = bare(w, when), id = kebab(name), who = whom(name, group), box = boxed(w, when), area = box ? 'el.parentElement' : 'el', specs = [s, ...acts.map(q => q.spec), ...(exit ? [exit] : [])];
  // Every color there is, in one list, so a gradient gets one set of variables.
  const filling = specs.some(q => q.palette?.some(isFill)), colors = filling ? specs.flatMap(q => q.palette ?? []) : [], fill = filling ? gradient(id, colors) : null, start = new Map<Spec, number>(); { let i = 0; for (const q of specs) if (q.palette) { start.set(q, i); i += q.palette.length } }
  const [one, syntax, unit] = [0, 1, 2].map(i => (k: Key) => { const v = VARS[k]; return (v ? [v[0], v[1] === 'px' ? 'length' : v[1] === 'deg' ? 'angle' : 'number', v[1]] : SYNTAX[k]!)[i] }), nm = (k: Key) => `--${id}-${one(k).slice(2)}`, val = (q: Spec, k: Key, v: number) => (k === 'color' ? q.palette![Math.round(v)] : `${n(v)}${unit(k)}`);
  const names = (k: Key) => (k === 'color' && fill ? fill.names : [nm(k)]), set = (q: Spec, k: Key, v: number) => (k === 'color' && fill ? fill.set(start.get(q)! + v) : `${nm(k)}: ${val(q, k, v)};`);
  const keep: string[] = [], run = (q: Spec, k: Key, what: string, g?: Group) => {
    const l = lineOf(q, k)!, t = l.track, T = t.kind === 'spring' ? settle(t.bounce, t.visual) : l.duration, nam = `${id}-${what}-${one(k).slice(2)}`, delay = g ? ` calc(${l.delay ? `${ms(l.delay)} + ` : ''}var(--order, 0) * ${ms(g.gap)})` : l.delay ? ` ${ms(l.delay)}` : '', again = q.loop ? ` ${q.loop.times || 'infinite'}${q.loop.back ? ' alternate' : ''}` : '', all = frames(nam, t, v => set(q, k, v));
    // Without its first step it begins where it is. What repeats has a start of its own.
    keep.push(q.loop ? all : all.replace(/\n  (from|0%) \{[^}]*\}/, '')); return `${nam} ${ms(T)} ${t.kind === 'spring' ? springCurve(t.bounce, t.visual, T) : t.kind === 'ease' ? cssEase(t.ease) : q.loop ? 'linear' : cssEase(t.eases[0])}${delay}${again} both`;
  };
  const list = (all: string[], pad = '    ') => all.join(`,\n${pad}`), begin = (q: Spec) => all.map(k => set(q, k, first(lineOf(q, k)!.track))).join(' '), rest = (q: Spec, keys: Key[]) => keys.map(k => set(q, k, rests(lineOf(q, k)!, q))).join(' '), enters = none ? [] : all.filter(k => open || !still(lineOf(s, k)!.track)).map(k => run(s, k, 'enters', group));
  // Three tracks that don't get in each other's way: what only the hover changes, what only the press changes, and what both do.
  const alone = (q: Deed) => q.keys.filter(k => !shared.includes(k)), lane = (what: string, all: Deed[], keys: (q: Deed) => Key[]) => { const use = all.filter(q => keys(q).length); return use.length ? { what, keys: keys(use[0]), plays: use.map(q => ({ name: q.name, spec: q.spec, runs: keys(q).map(k => run(q.spec, k, q.name === 'releaseOver' ? 'release-over' : q.name)) })) } : null };
  const hovers = acts.filter(q => q.name === 'hover' || q.name === 'unhover'), presses = acts.filter(q => !hovers.includes(q)), lanes = [lane('hover', hovers, alone), lane('press', presses.filter(q => q.name !== 'releaseOver'), alone), lane('both', acts, () => shared)].filter(q => !!q), does = lanes.map(q => `var(--${id}-does-${q.what}, none)`), leaves = exit && all.map(k => run(exit, k, 'leaves', group));
  const shape = all.some(k => (INNER as readonly string[]).includes(k)) ? [`transform: ${[...(all.includes('rotateX') || all.includes('rotateY') ? [`perspective(${EYE}px)`] : []), ...INNER.filter(k => all.includes(k)).map(k => `${k}(var(${nm(k)}))`)].join(' ')};`] : [], v = (k: Key) => `var(${nm(k)})`, on = (k: Key) => all.includes(k), cast = s.cast, ins = `var(${nm('reveal')})`;
  const looks = [...(on('x') || on('y') ? [`translate: ${on('x') ? v('x') : '0'} ${on('y') ? v('y') : '0'};`] : []), ...(on('rotate') ? [`rotate: ${v('rotate')};`] : []), ...(on('scale') ? [`scale: max(0, ${v('scale')});`] : []), ...shape, ...(on('opacity') ? [`opacity: ${v('opacity')};`] : []), ...(on('blur') ? [`filter: blur(max(0px, ${v('blur')}));`] : []), ...(on('radius') ? [`border-radius: ${v('radius')};`] : []),
    ...(on('shadow') ? [`${cast?.on === 'textShadow' ? 'text' : 'box'}-shadow: ${cast?.own ? `${cast.own}, ` : ''}0px calc(${v('shadow')} * 0.6px) calc(max(0, ${v('shadow')}) * 1.2px) rgb(10 16 30 / calc(${v('shadow')} * 0.006));`] : []), ...(on('reveal') ? [`clip-path: ${clip(77.77, s.wipe).replaceAll('77.77%', ins).replaceAll('38.88%', `calc(${ins} / 2)`).replaceAll('38.89%', `calc(${ins} / 2)`)};`] : []),
    ...(on('color') ? (fill ? [`background-image: ${fill.image};`, ...(s.paint === 'color' ? ['-webkit-background-clip: text;', 'background-clip: text;', '-webkit-text-fill-color: transparent;'] : [])] : [`${s.paint === 'color' ? 'color' : 'background-color'}: ${v('color')};`]) : [])];
  const decls = [...all.filter(k => !(k === 'color' && fill)).map(k => `@property ${nm(k)} { syntax: "<${syntax(k)}>"; inherits: false; initial-value: ${k === 'color' ? 'transparent' : `${NORMAL[k] < 0 ? 0 : NORMAL[k]}${unit(k)}`}; }`), ...(fill?.decls ?? [])], quote = (keys: Key[]) => `[${keys.flatMap(names).map(q => `"${q}"`).join(', ')}]`, L = (what: string) => lanes.some(q => q.what === what), go = (deed: string, on: string) => [...(L(on) ? [`play("${on}", "${deed}");`] : []), ...(shared.length ? [`${on === 'hover' ? 'if (!down) ' : ''}play("both", "${deed}");`] : [])];
  const body = (a: string[], pad: string) => a.map(q => `\n${pad}${q}`).join('');
  return `/* ${none ? '' : `${describe(s, who)}${START[when] ? `\n   ${START[when]!.replace(': set `open`', '')}` : ''}\n   `}${[...answers(w, who), ...manners(w, none)].join('\n   ')} */
/* CSS can’t notice this by itself.${box ? `
   Put the element in a box of its own, which stays in place: <div><div class="${id}">…</div></div>` : ''}
   Add this script to the page:

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
for (const el of document.querySelectorAll(".${id}")) {
  const names = { ${[...lanes.map(q => `${q.what}: ${quote(q.keys)}`), ...(none ? [] : [`all: ${quote(all)}`])].join(', ')} };
  let there = ${none}, mouse = false, focus = false, over = false, down = false${none ? '' : ', turn = 0'}${open ? ', open = !el.hidden' : ''};
  // Each value goes on from where it is right now.
  const keep = (all) => {
    if (calm) return;
    const now = getComputedStyle(el), at = all.map(v => now.getPropertyValue(v));
    all.forEach((v, i) => el.style.setProperty(v, at[i]));
  };
  const play = (what, how) => {
    keep(names[what]);
    el.dataset[what] = how;
  };${w.hover ? `
  const hover = () => {
    if (over === (mouse || focus)) return;
    over = !over;
    if (there) answer();
  };
  const answer = () => {${body(go('X', 'hover').map(q => q.replace('"X"', 'over ? "hover" : "unhover"')), '    ')}
  };` : ''}${w.press ? `
  const press = (on) => {
    if (on === down) return;
    down = on;
    if (there) push();
  };
  const push = () => {${body([...(L('press') ? ['play("press", down ? "press" : "release");'] : []), ...(shared.length ? ['play("both", down ? "press" : over ? "releaseOver" : "release");'] : [])], '    ')}
  };` : ''}${none ? '' : `
  // When everything that plays now is over, unless something else began.
  const done = async () => {
    const mine = ++turn;
    el.offsetWidth; // Firefox finds no animations before this
    await Promise.allSettled(el.getAnimations().map(a => a.finished));
    return mine === turn;
  };
  const enter = async () => {
    if (!await done()) return;
    there = true;
    keep(names.all);
    el.classList.add("there");${w.hover ? '\n    if (over) answer();' : ''}${w.press ? '\n    if (down) push();' : ''}
  };`}${exit || open ? `
  const leave = async () => {
    there = false;${exit ? `
    keep(names.all);
    el.classList.remove("there");
    el.classList.add("leaving");
    return done();` : `
    turn++;
    el.classList.remove("there");
    return true;`}
  };` : ''}${w.hover ? `
  ${area}.addEventListener("pointerenter", e => { mouse = e.pointerType !== "touch"; hover(); });
  ${area}.addEventListener("pointerleave", () => { mouse = false; hover(); });
  el.addEventListener("focusin", e => { focus = e.target.matches(":focus-visible"); hover(); });
  el.addEventListener("focusout", () => { focus = false; hover(); });` : ''}${w.press ? `
  el.addEventListener("pointerdown", e => e.button === 0 && press(true));
  el.addEventListener("keydown", e => (e.key === "Enter" || e.key === " ") && press(true));
  for (const end of ${ENDS}) window.addEventListener(end, () => press(false)); // also outside of it` : ''}${open ? `
  // The button that opens and closes it.
  document.querySelector(".open-${id}").addEventListener("click", async () => {
    open = !open;
    if (!open) {
      if (await leave()) el.hidden = true;
      return;
    }
    if (el.hidden) names.all.forEach(v => el.style.removeProperty(v)); // from its start
    else keep(names.all);
    for (const what in names) delete el.dataset[what];
    el.classList.remove("leaving");
    el.hidden = false;
    enter();
  });
  if (open) enter();` : ''}${view ? `
  new IntersectionObserver(([e], me) => {
    if (!e.isIntersecting) return;
    me.disconnect();
    el.classList.add("seen");
    enter();
  }, { threshold: 0.3 }).observe(${area});` : ''}${none || open || view ? '' : '\n  enter();'}${exit && !open ? `
  el.leave = async () => { if (await leave()) el.remove(); };` : ''}
}
*/${exit && !open ? `
/* On its way out: ${describe(exit, who)}
   CSS can't take it off the page. This plays it, then removes the element: el.leave(); */` : ''}${group ? `\n/* Give each one its place in the row, like style="--order: 1": ${order(group)}. */` : ''}
/* ${LIVELY} */
.${id} {
  ${none ? rest(s, all) : begin(s)}
  ${looks.join('\n  ')}${s.origin ? `\n  transform-origin: ${s.origin.map(v => `${n(v)}%`).join(' ')};` : ''}
  animation: ${list(none ? does : enters)};
}${none ? '' : `
.${id}.there {
  animation: ${list(does)};
}`}${view ? `
.${id}:not(.seen) { animation-play-state: paused; }` : ''}${open ? `
.${id}[hidden] { display: none; }` : ''}
${lanes.flatMap(q => q.plays.map(p => `.${id}[data-${q.what}="${p.name}"] {\n  --${id}-does-${q.what}: ${list(p.runs)};\n}`)).join('\n')}${leaves ? `
.${id}.leaving {
  animation: ${list(leaves)};
}` : ''}

${decls.join('\n')}

${keep.join('\n\n')}

@media (prefers-reduced-motion: reduce) {
  .${id}${none ? '' : `, .${id}.there`}${exit ? `, .${id}.leaving` : ''} { animation: none; ${rest(s, all)} }
${lanes.flatMap(q => q.plays.filter(p => ['hover', 'press', 'releaseOver'].includes(p.name)).map(p => `  .${id}[data-${q.what}="${p.name}"] { ${rest(p.spec, q.keys)} }`)).join('\n')}${exit ? `
  .${id}.leaving { opacity: 0; }` : ''}
}
`;
}
