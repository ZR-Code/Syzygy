// An entrance, and something more while the mouse is on it or it is pressed. One thing happens at a time: first it arrives, then it answers.
// Whatever comes next goes on from where the element is. The preview, the tests and all formats follow the `Stage` here.
import { NORMAL, PROPS, type Pose, type Spec, type Track } from './types.ts';
import { first, last, partAt, pose, round, still, stop, whole } from './play.ts';
import { alike, isFill } from './paint.ts';
import { colorAt, even } from './layers.ts';
import { carry } from './exit.ts';
import { back, roams, since, type Trigger } from './trigger.ts';
import { describe } from './understand.ts';
import { called, coarse, kebab, lineOf, list, n, NEEDS, onText, order, ordered, pascal, rests, rules, SCRIPT, START, transition, VARS, whom, write, type Group } from './export.ts';

export type Key = keyof Pose; const KEYS: Key[] = ['x', 'y', ...PROPS], SOFT: [number, number, number, number] = [0.2, 0, 0, 1];
/** What it does once it is there, and how it goes back. */
export type Also = { by: 'hover' | 'press'; on: Spec; off: Spec };
export type Woven = { enter: Spec; exit: Spec | null; on: Spec; off: Spec; /** Everything that ever changes. */ all: Key[]; /** What changes while it answers. */ some: Key[] };
const by = (t: Track, d: number): Track => (d ? t.kind === 'keys' ? { ...t, values: t.values.map(v => v + d) } : { ...t, from: t.from + d, to: t.to + d } : t), begin = (t: Track, v: number): Track => (t.kind === 'keys' ? { ...t, values: [v, ...t.values.slice(1)] } : { ...t, from: v });
const has = (s: Spec, k: Key) => k === 'x' || k === 'y' || !!s[k];

/** It answers from where the entrance left it: moving and turning come on top of that, anything else begins there. */
export function stays(enter: Spec, on: Spec): Spec {
  const p = pose(enter, stop(enter)), r: Spec = { ...on, x: by(on.x, p.x - first(on.x)), y: by(on.y, p.y - first(on.y)) };
  for (const k of PROPS) { const a = on[k]; if (!a || !enter[k]) continue; if (k === 'color') r.palette = [enter.palette![Math.round(p.color)], ...on.palette!.slice(1)]; else r[k] = { ...a, track: k.startsWith('rotate') ? by(a.track, p[k] - first(a.track)) : begin(a.track, p[k]) } }
  return carry(enter, r);
}
/** The way back when it ends where it began: it only has to stop what is still going on. */
export function calm(on: Spec): Spec {
  const go = (t: Track): Track => ({ kind: 'ease', from: last(t), to: first(t), ease: SOFT }), r: Spec = { ...on, duration: 0.25, x: go(on.x), y: go(on.y), features: [] }; delete r.lead; delete r.cuts; delete r.wait; delete r.delay; delete r.loop;
  for (const k of PROPS) if (on[k]) r[k] = { delay: 0, duration: 0.25, track: k === 'color' ? { kind: 'ease', from: 0, to: 1, ease: SOFT } : go(on[k].track) }; if (on.color) r.palette = [on.palette![Math.round(last(on.color.track))], on.palette![Math.round(first(on.color.track))]]; return r;
}
/** Puts all of it together, so that each part knows everything the others change. */
export function weave(from: Spec, out: Spec | null | undefined, also: Also, open = false): Woven {
  let enter: Spec = { ...from }, on = stays(from, also.on), off = back(on, carry(on, also.off)), exit = out ? { ...out } : null; const every = () => [enter, on, off, ...(exit ? [exit] : [])];
  /** Holds a value that this part leaves alone. */
  const hold = (r: Spec, k: Key, like: Spec, v: number, c?: string) => { if (k === 'x' || k === 'y') return; if (k === 'color') { r.palette = [c!, c!]; r.paint = like.paint; v = 0 } if (k === 'shadow') r.cast = like.cast; if (k === 'reveal') r.wipe = like.wipe; r[k] = { delay: 0, duration: r.duration, track: { kind: 'ease', from: v, to: v, ease: SOFT } } };
  for (const k of PROPS) { const like = every().find(q => q[k]); if (!like || enter[k]) continue; hold(enter, k, like, k === 'radius' ? first(like[k]!.track) : NORMAL[k], k === 'color' ? like.palette![Math.round(first(like.color!.track))] : undefined) }
  const end = stop(enter), rest = pose(enter, end), color = colorAt(enter, end) ?? undefined; for (const [r, need] of [[on, off], [off, on], ...(exit ? [[exit, on], [exit, off], ...(open ? [[exit, enter]] : [])] : [])] as [Spec, Spec][]) for (const k of PROPS) if (need[k] && !r[k]) hold(r, k, enter, rest[k], color);
  if (every().some(q => q.palette?.some(isFill))) { const all = alike(every().flatMap(q => q.palette ?? [])); let i = 0; for (const q of every()) if (q.palette) q.palette = all.slice(i, (i += q.palette.length)) }
  const origin = enter.origin ?? on.origin ?? exit?.origin; for (const q of every()) if (origin) q.origin = origin;
  enter = enter.loop ? even(enter) : enter; on = on.loop ? even(on) : on;
  const moves = (q: Spec, k: Key) => has(q, k) && !still(lineOf(q, k)!.track), some = KEYS.filter(k => moves(on, k) || moves(off, k)); return { enter, exit, on, off, some, all: KEYS.filter(k => some.includes(k) || every().some(q => has(q, k) && (moves(q, k) || first(lineOf(q, k)!.track) !== NORMAL[k]))) };
}

/** One element, on any clock, in seconds. */
export class Stage {
  part: 'waits' | 'in' | 'on' | 'off' | 'out' | 'gone' = 'waits'; readonly parts: Woven; /** Seconds before it notices that it has arrived. A browser takes a frame or two. */ pause = 0; private spec: Spec; private from = 0; private over = false; private open: boolean;
  constructor(enter: Spec, exit: Spec | null, also: Also, trigger: Trigger) { this.open = trigger === 'open'; this.parts = weave(enter, exit, also, this.open); this.spec = this.parts.enter; if (this.open) this.part = 'gone' }
  private show(now: number) { return { spec: this.spec, t: this.part === 'waits' ? 0 : round(this.spec, now - this.from) } }
  private go(part: 'in' | 'on' | 'off' | 'out', next: Spec, now: number, fresh = false) { if (!fresh && !next.loop) { const { spec, t } = this.show(now), p = pose(spec, t); for (const k of PROPS) if (spec[k]) p[k] = partAt(spec[k], t); next = since(next, p, colorAt(spec, t)) } this.part = part; this.spec = next; this.from = now }
  /** When it is there. */
  private get there() { return this.part === 'in' ? this.from + whole(this.spec) + this.pause : -Infinity }
  at(now: number): { spec: Spec; t: number } { if (this.part === 'in' && this.over && now >= this.there) this.go('on', this.parts.on, this.there); return this.show(now) }
  /** It appears: on the page, in view, or because it is opened. `wait` is for its turn. */
  start(now: number, wait = 0) { if (this.part === 'in') return; const fresh = this.part !== 'out' || this.gone(now); this.go('in', this.parts.enter, now, fresh); this.from += wait }
  /** The mouse comes or goes, or it is pressed or let go. */
  touch(on: boolean, now: number) { this.at(now); this.over = on; if (this.part === 'waits' || this.part === 'out' || this.part === 'gone' || now < this.there) return; if (on && this.part !== 'on') this.go('on', this.parts.on, now); else if (!on && this.part === 'on') this.go('off', this.parts.off, now) }
  leave(now: number, wait = 0) { this.at(now); if (this.part === 'out' || this.part === 'gone') return; if (!this.parts.exit) { this.part = 'gone'; return } this.go('out', this.parts.exit, now); this.from += wait }
  gone(now: number) { return this.part === 'gone' || (this.part === 'out' && now - this.from >= whole(this.spec)) }
}

const WHILE = { hover: 'the mouse is on it', press: 'it is pressed' } as const;
/** Two sentences for whoever reads the code. */
export const answers = (also: Also, who: string, on: Spec) => `While ${WHILE[also.by]}: ${describe(on, who)}`;
/** Does something else have to notice the mouse, or that it is in view? */
export const boxed = (w: Woven, also: Also, when: Trigger) => (also.by === 'hover' && roams(w.on, w.off)) || (when === 'view' && roams(w.enter, w.exit));

export function motionBoth(from: Spec, name: string, group: Group | undefined, out: Spec | null | undefined, when: Trigger, also: Also): string {
  const open = when === 'open', view = when === 'view', w = weave(from, out, also, open), { enter: s, exit, on, off, all, some } = w, shape = ordered(all), who = whom(name, group), C = pascal(name), word = also.by, box = boxed(w, also, when); let smooth = false;
  const id = (k: Key) => (shape && VARS[k] ? `"${VARS[k]![0]}"` : called([s, on, off, exit].find(q => q && has(q, k)) ?? s, k)), say = (q: Spec, k: Key, v: number) => { const t = write(q, k, v); return shape && VARS[k] ? (VARS[k]![1] ? `"${t}${VARS[k]![1]}"` : t) : ['color', 'blur', 'shadow', 'reveal'].includes(k) ? `"${t}"` : t };
  const state = (nm: string, q: Spec, keys: Key[], turns: boolean, g?: Group, keeps = false) => {
    const ls = keys.map(k => lineOf(q, k)!), items = ls.map(l => { const t = l.track, v = t.kind === 'keys' ? t.values.map((v, i) => (i || q.loop ? say(q, l.key, v) : 'null')) : q.loop && !still(t) ? [say(q, l.key, t.from), say(q, l.key, t.to)] : null; return `${id(l.key)}: ${v ? `[${v.join(', ')}]` : say(q, l.key, last(t))}` }), ts = ls.map(l => transition(l, g, q, !!shape && !!VARS[l.key]?.[1], turns)), one = ts.every(t => t === ts[0]);
    if (!one || ls.some(l => !(shape && VARS[l.key]) && coarse(l))) smooth = true;
    return `  ${nm}: {${keeps ? '\n    ...there,' : ''}${items.map(t => `\n    ${t},`).join('')}\n    transition: ${one ? (ts[0] ?? '{ duration: 0 }').replace(/\n {4}/g, '\n      ').replace(/\n {6}\}$/, '\n    }') : `{\n${ls.map((l, i) => `      ${id(l.key)}: ${ts[i].replace(/\n/g, '\n  ')},`).join('\n')}\n    }`},\n  },`;
  };
  const values = (q: Spec, get: (k: Key) => number, keys = all) => `{ ${keys.map(k => `${id(k)}: ${say(q, k, get(k))}`).join(', ')}`, at = (q: Spec) => (k: Key) => rests(lineOf(q, k)!, q), moving = all.filter(k => open || !still(lineOf(s, k)!.track));
  const goes = exit && all.filter(k => open || some.includes(k) || has(exit, k) && last(lineOf(exit, k)!.track) !== at(s)(k) || has(exit, k) && !still(lineOf(exit, k)!.track));
  const rest = all.filter(k => !some.includes(k)), keeps = rest.length > 0;
  const states = [`  start: ${values(s, k => first(lineOf(s, k)!.track))} },`, state('enter', s, moving, open, group), state(word, on, some, true, undefined, keeps), state('rest', off, some, true, undefined, keeps), ...(exit ? [state('leave', exit, goes!, true, group)] : [])].join('\n'), now = (nm: string, q: Spec, keys = all) => `  ${nm}: ${(t => (keys === all || !keeps ? t : t.replace('{ ', '{ ...there, ')))(values(q, at(q), keys))}, transition: { duration: 0 } },`;
  const looks = [...(shape ? [`transform: "${shape}"`] : []), ...(s.origin ? [`transformOrigin: "${s.origin.map(v => `${n(v)}%`).join(' ')}"`] : []), ...(onText(s, exit, on, off) ? ['backgroundClip: "text"', 'WebkitTextFillColor: "transparent"'] : [])], inner = open ? `${C}Inside` : `${C}Motion`, args = group ? `{ order = 0, ...props }: HTMLMotionProps<"div"> & { order?: number }` : 'props: HTMLMotionProps<"div">';
  const life = [`variants={${`reduced ? still : moves${group ? '(order)' : ''}`}}`, 'initial="start"', 'animate={now}', ...(exit ? ['exit={reduced ? undefined : "leave"}'] : []), 'onAnimationComplete={arrived}', ...(smooth ? ['onUpdate={exact}'] : [])], hears = also.by === 'hover' ? ['onHoverStart={() => touch(true)}', 'onHoverEnd={() => touch(false)}'] : ['onTapStart={() => touch(true)}', 'onTap={() => touch(false)}', 'onTapCancel={() => touch(false)}'], sees = view ? ['onViewportEnter={() => go("enter")}', 'viewport={{ once: true, amount: 0.3 }}'] : [], own = [...life, ...(box ? (also.by === 'press' ? hears : []) : [...hears, ...sees]), '{...props}', ...(looks.length ? [`style={{ ${looks.join(', ')}, ...props.style }}`] : [])], outer = box ? [...(also.by === 'hover' ? hears : []), ...sees] : [], tag = (pad: string) => `<motion.div${own.map(q => `\n${pad}  ${q}`).join('')}\n${pad}/>`;
  const hooks = [...(open ? ['AnimatePresence'] : []), 'motion', ...(open && exit ? ['useIsPresent'] : []), 'useReducedMotion'].filter(q => q !== 'AnimatePresence' || exit);
  return `// ${describe(s, who)}${START[when] ? `\n// ${START[when]}` : ''}
// ${answers(also, who, on)}
// That begins once it has arrived, and it goes back from wherever it is.${exit ? `
// On its way out: ${describe(exit, who)}${open ? '' : `
// It can only leave when it is directly inside AnimatePresence, also from "motion/react":
// <AnimatePresence>{open && <${C}Motion key="${kebab(name)}" />}</AnimatePresence>`}` : ''}
import { ${hooks.join(', ')}, type HTMLMotionProps, type Variants } from "motion/react";
import { ${[...(open && exit ? ['useEffect'] : []), 'useRef', 'useState'].join(', ')} } from "react";

${keeps ? `// What stays as the entrance left it. Motion resets whatever a state doesn't mention.
const there = ${values(s, at(s), rest)} };

` : ''}${group ? `// Give each one its place in the row: ${order(group)}.\nconst moves = (order: number) => ({` : 'const moves = {'}
${states}
}${group ? ')' : ''} satisfies Variants;

// With reduced motion it changes at once.
const still = {
${now('start', s)}
${now('enter', s)}
${now(word, on, some)}
${now('rest', off, some)}
} satisfies Variants;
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
  const reduced = useReducedMotion(), over = useRef(false), settled = useRef(false);
  const [now, go] = useState("${view ? 'start' : 'enter'}");${open && exit ? `
  // Opened again while it was still leaving: it arrives once more.
  const here = useIsPresent();
  useEffect(() => { if (!here) { settled.current = false; go("enter"); } }, [here]);` : ''}
  const touch = (on: boolean) => {
    over.current = on;
    if (settled.current) go(was => on ? "${word}" : was === "${word}" ? "rest" : was);
  };
  const arrived = (done: unknown) => {
    if (done !== "enter") return;
    settled.current = true;
    if (over.current) go("${word}");
  };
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

export function cssBoth(from: Spec, name: string, group: Group | undefined, out: Spec | null | undefined, when: Trigger, also: Also): string {
  const w = weave(from, out, also), id = kebab(name), who = whom(name, group), open = when === 'open', view = when === 'view', box = boxed(w, also, when), area = box ? 'el.parentElement' : 'el', a = rules(w.enter, id, group), on = rules(w.on, `${id}-${also.by}`), off = rules(w.off, `${id}-back`), exit = w.exit && rules(w.exit, `${id}-leaves`, group), every = [a, on, off, ...(exit ? [exit] : [])], mix = every.some(q => q.adds.includes('add')), forever = w.on.loop && !w.on.loop.times;
  const hears = also.by === 'hover' ? `  ${area}.addEventListener("pointerenter", e => { if (e.pointerType !== "touch") touch(true); });\n  ${area}.addEventListener("pointerleave", () => touch(false));` : `  el.addEventListener("pointerdown", () => touch(true));\n  el.addEventListener("keydown", e => { if (e.key === "Enter" && !e.repeat) touch(true); });\n  for (const end of ["pointerup", "pointercancel", "keyup"]) window.addEventListener(end, () => touch(false));`;
  return `/* ${describe(w.enter, who)}${START[when] ? `\n   ${START[when]!.replace(': set `open`', '')}` : ''}
   ${answers(also, who, w.on)} */
/* ${SCRIPT.replace(' The few lines of script that do are in the code.', '')} If it ends early, CSS plays to the end before it goes on.${box ? `
   Put the element in a box of its own, which stays in place: <div><div class="${id}">…</div></div>` : ''}
   Add this script to the page:

for (const el of document.querySelectorAll(".${id}")) {
  let now = ${open ? 'el.hidden ? "leaving" : "enter"' : '"enter"'}, want = ${open ? '!el.hidden' : 'true'}, over = false, busy = false;
  // One after another: it finishes what it is doing first.
  const go = async () => {
    if (busy) return;
    busy = true;
    for (;;) {${open ? '\n      el.offsetWidth; // Firefox finds no animations before this' : ''}
      await Promise.allSettled(el.getAnimations().map(a => a.finished));${open ? '\n      if (now === "leaving") el.hidden = true;' : ''}
      const next = !want ? "leaving" : now === "leaving" ? "enter" : over ? "on" : now === "on" ? "back" : now;
      if (next === now) break;
      now = next;${open ? '\n      if (now === "enter") el.hidden = false;' : ''}
      el.classList.remove("on", "back"${open ? ', "leaving"' : ''});
      if (now !== "enter") el.classList.add(now);
    }
    busy = false;
  };
  const touch = (on) => {
    over = on;${forever ? `
    // It repeats forever, so the round it is in becomes the last one.
    if (!on && now === "on") el.getAnimations().forEach(a => {
      const n = a.effect.getComputedTiming().currentIteration ?? 0;
      a.effect.updateTiming({ iterations: ${w.on.loop!.back ? 'n + (n % 2 ? 2 : 1)' : 'n + 1'} });
    });` : ''}
    go();
  };
${hears}${open ? `
  // The button that opens and closes it.
  document.querySelector(".open-${id}").addEventListener("click", () => { want = !want; ${forever ? 'if (!want) touch(false); else go();' : 'go();'} });` : ''}${view ? `
  new IntersectionObserver(([e], me) => {
    if (!e.isIntersecting) return;
    me.disconnect();
    el.classList.add("seen");
  }, { threshold: 0.3 }).observe(${area});` : ''}
}
*/${exit && !open ? `
/* On its way out: ${describe(w.exit!, who)}
   CSS can't take it off the page. Add the class, wait until it is done, then remove it:
   el.classList.add("leaving"); await Promise.all(el.getAnimations().map(a => a.finished)); el.remove(); */` : ''}${group ? `\n/* Give each one its place in the row, like style="--order: 1": ${order(group)}. */` : ''}${every.some(q => q.moving) ? `\n/* ${NEEDS} */` : ''}
.${id} {
${list(a, mix)}${w.enter.origin ? `\n  transform-origin: ${w.enter.origin.map(v => `${n(v)}%`).join(' ')};` : ''}${a.look}
}${view ? `
.${id}:not(.seen) { animation-play-state: paused; }` : ''}${open ? `
.${id}[hidden] { display: none; }` : ''}
.${id}.on {
${list(on, mix)}${on.look}
}
.${id}.back {
${list(off, mix)}${off.look}
}${exit ? `
.${id}.leaving {
${list(exit, mix)}${exit.look}
}` : ''}

${every.flatMap(q => q.out).join('\n\n')}

@media (prefers-reduced-motion: reduce) {
  .${id}, .${id}.back { animation: none;${a.rest} }
  .${id}.on { animation: none;${on.on} }${exit ? `
  .${id}.leaving { animation: none; opacity: 0; }` : ''}
}
`;
}
