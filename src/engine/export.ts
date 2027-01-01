// Writes an animation as code for Motion for React, as plain CSS, and as a note for a coding agent.
import { NORMAL, PROPS, type Bezier, type Part, type Pose, type Spec, type Track } from './types.ts';
import { clip, EYE, first, INNER, last, partAt, settle, shadow, spring, still, stop, whole } from './play.ts';
import { even } from './layers.ts';
import { describe } from './understand.ts';
import { complete, returns, roams, type Trigger } from './trigger.ts';
import { gsapBody, gsapHead, toGsap } from './gsap.ts';
import { bare, boxed, cssBoth, stands, motionBoth, weave, type Also } from './both.ts';
import { alike, css as paint, draw, isFill, placed, read } from './paint.ts';

export const n = (v: number, d = 3) => String(+v.toFixed(d) + 0), sec = (v: number) => n(v, 3), ms = (v: number) => `${Math.round(v * 1000)}ms`;
export const same = (a: Bezier, b: Bezier) => a.every((v, i) => v === b[i]), LINEAR: Bezier = [0, 0, 1, 1];
export const pascal = (s: string) => s.replace(/(^|[^a-z0-9]+)([a-z0-9])/gi, (_, __, c) => c.toUpperCase()).replace(/[^a-z0-9]/gi, ''), kebab = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** A key-framed value that begins or rests at one place is written once. */
const jsEase = (e: Bezier) => (same(e, LINEAR) ? '"linear"' : `[${e.map(v => n(v, 2)).join(', ')}]`);
export function transition({ track: k, duration, delay }: Part, group: Group | undefined, s: Spec, text = false, /** It can turn round halfway. Then a spring begins without what is left of the speed it had, or it would first go the wrong way. */ turns = false): string {
  const again = s.loop ? `, repeat: ${s.loop.times ? s.loop.times - 1 : 'Infinity'}${s.loop.back ? ', repeatType: "reverse"' : ''}` : ''; const after = group ? `${delay ? `${sec(delay)} + ` : ''}order * ${sec(group.gap)}` : sec(delay), wait = delay || group ? `delay: ${after}, ` : '';
  if (k.kind === 'spring') return `{ type: "spring", ${wait}visualDuration: ${sec(k.visual)}, bounce: ${n(k.bounce, 2)}${turns ? ', velocity: 0' : ''}${text ? ', restDelta: 0.02, restSpeed: 0.02' : ''} }`; // a spring on a value with a unit would stop too early
  if (k.kind === 'ease') return `{ ${wait}duration: ${sec(duration)}, ease: ${jsEase(k.ease)}${again} }`;
  const one = k.eases.every(e => same(e, k.eases[0]));
  return `{\n      ${wait ? `delay: ${after},\n      ` : ''}duration: ${sec(duration)},\n      times: [${k.times.map(v => n(v)).join(', ')}],\n      ease: ${one ? jsEase(k.eases[0]) : `[${k.eases.map(jsEase).join(', ')}]`}${again.replace(/, (repeat\w*:)/g, ',\n      $1')},\n    }`;
}
/** From one value to another needs no keyframes. */
const short = (k: Track): Track => (k.kind === 'keys' && k.values.length === 2 && k.times[0] === 0 && k.times[1] === 1 ? { kind: 'ease', from: k.values[0], to: k.values[1], ease: k.eases[0] } : k);
type Line = Part & { key: keyof Pose };
/** Everything the animation touches, in the order Motion applies it. */
const lines = (s: Spec): Line[] => [...(['x', 'y'] as const).map(key => ({ key, track: s[key], delay: (s.wait ?? 0) + (s.delay ?? 0), duration: s.duration })), ...PROPS.flatMap(key => (s[key] ? [{ key, ...s[key], delay: s[key].delay + (s.delay ?? 0), track: short(s[key].track) }] : []))].filter(l => !(still(l.track) && first(l.track) === NORMAL[l.key]));
/** One of them, even when it does nothing. */
export const lineOf = (q: Spec, k: keyof Pose): Line | undefined => lines(q).find(l => l.key === k) ?? (k === 'x' || k === 'y' ? { key: k, track: q[k], delay: (q.wait ?? 0) + (q.delay ?? 0), duration: q.duration } : q[k] && { key: k, ...q[k], delay: q[k].delay + (q.delay ?? 0), track: short(q[k].track) });
/** Where a value rests. Whole turns look like none. */
export const rests = (l: Line, s: Spec) => { const v = stop(s) ? last(l.track) : first(l.track); return l.key.startsWith('rotate') && v % 360 === 0 ? 0 : v };
const REACH: Pose = { x: 1, y: 1, scale: 200, rotate: 2.6, opacity: 100, scaleX: 200, scaleY: 200, rotateX: 2.6, rotateY: 2.6, skewX: 2.6, skewY: 2.6, blur: 4, radius: 1, color: 100, shadow: 1, reveal: 2 }; // about how many px one unit moves an edge

/** Motion draws a spring as at most 50 straight steps. Would that be visibly off for this one? */
export function coarse({ track: k, key }: Line): boolean {
  if (k.kind !== 'spring') return false; const T = settle(k.bounce, k.visual), n = Math.max(2, Math.min(50, Math.ceil(T * 100))), v = (i: number) => spring(k.bounce, k.visual, (i / n) * T); let w = 0;
  for (let i = 0; i < n; i++) for (const u of [0.25, 0.5, 0.75]) w = Math.max(w, Math.abs(v(i + u) - v(i) - (v(i + 1) - v(i)) * u)); return w * Math.abs(k.to - k.from) * REACH[key] > 1;
}

/** Several elements doing the same, each a little after the one before. */
export type Group = { gap: number; names: string[]; /** How many come before each of them. In the order of the names when there is none. */ places?: number[]; /** It is one element, and its words or letters take turns. `tag` is what the element is. */ text?: Text };
export type Text = { by: 'word' | 'letter'; tag: string };
/** Who does it, at the start of a sentence. */
export const whom = (name: string, g?: Group) => (g?.text ? `Each ${g.text.by} of the ${name.toLowerCase()}` : `The ${name.toLowerCase()}`);
const place = (g: Group, i: number) => g.places?.[i] ?? i; export const order = (g: Group) => g.names.map((q, i) => `${place(g, i)} ${q}`).join(', '), turnBy = (g: Group) => [...new Set(g.names.map((_, i) => place(g, i)))].sort((a, b) => a - b).map(p => g.names.filter((_, i) => place(g, i) === p).join(' and ')).join(', ');
/** Motion blends ordinary colors in its own way, brighter than CSS does. Written like this it blends them evenly, so all three look the same. */
const srgb = (hex: string) => `color(srgb ${[1, 3, 5].map(i => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ')})`;
/** What Motion and CSS call it, and how a value is written there. */
export const write = (s: Spec, key: keyof Pose, v: number, css = false): string => key === 'color' ? paint(s.palette![Math.round(v)], css ? undefined : srgb) : key === 'blur' ? `blur(${n(v)}px)` : key === 'shadow' ? shadow(v, s.cast) : key === 'reveal' ? clip(v, s.wipe) : key === 'radius' && css ? px(v) : n(v);
/** Does its color use a gradient? */
export const filled = (s?: Spec | null) => !!s?.color && s.palette!.some(isFill), onText = (...all: (Spec | null | undefined)[]) => all.some(s => filled(s) && s!.paint === 'color');
/** A way in and a way out write their colors the same way, so one can go on from the other. */
export function matched(s: Spec, exit?: Spec | null): [Spec, Spec | null | undefined] {
  if (!exit || !(filled(s) || filled(exit))) return [s, exit]; const a = s.palette ?? [], all = alike([...a, ...(exit.palette ?? [])]); return [{ ...s, ...(a.length && { palette: all.slice(0, a.length) }) }, { ...exit, ...(exit.palette && { palette: all.slice(a.length) }) }];
}
const hexes = (all: string[]) => all.flatMap(c => (isFill(c) ? read(c).stops.map(q => q.color) : [c])).filter((c, i, a) => (all.some(isFill) ? a.indexOf(c) === i : c !== a[i - 1]));
export const called = (s: Spec, key: keyof Pose) => (key === 'color' ? (filled(s) ? 'backgroundImage' : s.paint!) : key === 'blur' ? 'filter' : key === 'shadow' ? s.cast!.on : key === 'reveal' ? 'clipPath' : key === 'radius' ? 'borderRadius' : key);

/** What each part of a transform is called, as a CSS variable. */
export const VARS: Partial<Record<keyof Pose, [name: string, unit: string]>> = { x: ['--x', 'px'], y: ['--y', 'px'], rotate: ['--turn', 'deg'], scale: ['--size', ''], rotateX: ['--tip', 'deg'], rotateY: ['--swing', 'deg'], skewX: ['--lean', 'deg'], skewY: ['--slant', 'deg'], scaleX: ['--wide', ''], scaleY: ['--tall', ''] };
/** Motion puts these in an order of its own, which stretches a turned element out of shape and tilts it differently across the page. Then the code writes the transform itself, in the order of the preview. Null when the order makes no difference. */
export function ordered(keys: (keyof Pose)[], /** GSAP has one more: it leans differently, and stretching is resizing there. */ gsap = false, /** In any case. */ always = false): string | null {
  const has = (...k: (keyof Pose)[]) => k.some(q => keys.includes(q)), tilt = has('rotateX', 'rotateY'); if (!always && !tilt && !(has('scaleX', 'scaleY') && has('rotate', 'skewX', 'skewY')) && !(gsap && (has('skewX', 'skewY') || (has('scaleX', 'scaleY') && has('scale'))))) return null;
  const one = (k: keyof Pose) => (has(k) ? [`${k === 'x' || k === 'y' ? `translate${k.toUpperCase()}` : k}(var(${VARS[k]![0]}))`] : []); return [...one('x'), ...one('y'), ...one('rotate'), ...one('scale'), ...(tilt ? [`perspective(${EYE}px)`] : []), ...INNER.flatMap(one)].join(' ');
}

/** Where the entrance leaves a value, so that the exit can go on from there. */
export const after = (s: Spec, k: keyof Pose) => (k === 'x' || k === 'y' ? (stop(s) ? last(s[k]) : first(s[k])) : s[k] ? (stop(s) ? last(s[k].track) : first(s[k].track)) : NORMAL[k]);
/** What the exit has to do. Parts that only hold what is there already are left out, and what has to jump back is put in. */
function leaving(s: Spec, exit: Spec): (Line & { /** It begins somewhere else than where it is. */ jump: boolean })[] {
  const all = lines(exit), key = (q: Spec, k: keyof Pose, v: number) => (k === 'color' && v >= 0 ? q.palette![Math.round(v)] : Math.round(v * 1000) / 1000), gone = lines(s).filter(l => after(s, l.key) !== NORMAL[l.key] && !all.some(q => q.key === l.key) && l.key !== 'radius' && l.key !== 'color').map((l): Line => ({ key: l.key, delay: 0, duration: 0, track: { kind: 'ease', from: NORMAL[l.key], to: NORMAL[l.key], ease: LINEAR } }));
  return [...all, ...gone].map(l => ({ ...l, jump: key(exit, l.key, first(l.track)) !== key(s, l.key, after(s, l.key)) })).filter(l => l.jump || !still(l.track));
}

/** What starts it, in one line for whoever reads the code. */
export const START: Partial<Record<Trigger, string>> = { hover: 'It plays every time the mouse comes to it.', press: 'It plays every time it is pressed.', view: 'It plays once, when it scrolls into view.', open: 'It plays when it opens, and leaves when it closes: set `open`.' };
export function toMotion(from: Spec, name = 'Card', group?: Group, goes?: Spec | null, when: Trigger = 'load', also?: Also | null): string {
  if (also) return motionBoth(from, name, group, goes, when, also);
  if (goes && !group?.text && (when === 'press' || (when === 'hover' && roams(from, goes)))) return motionBoth(stands(from), name, group, null, 'load', { by: when, on: from, off: goes }); // Motion's own press doesn't hear the space bar, and its own focus can't be noticed by a box around it
  const [spec, exit0] = matched(from, goes), turns = when === 'open' && !!exit0, both = !!exit0 && (turns || returns(when)), whole = both ? complete(spec, exit0) : spec, s = whole.loop ? even(whole) : whole, exit = turns ? complete(exit0, spec) : exit0, all = turns ? [...new Set([...lines(s), ...lines(exit!)].map(l => l.key))] : [], out = turns ? all.map(k => ({ ...lineOf(exit!, k)!, jump: leaving(s, exit!).some(l => l.key === k && l.jump) })) : exit ? leaving(s, exit) : [], shape = ordered([...new Set([...lines(s), ...out].map(l => l.key))]);
  // With a written-out transform, everything in it needs a value from the start.
  const extra = turns ? all.filter(k => !lines(s).some(q => q.key === k)).map(k => lineOf(s, k)!) : shape ? out.filter(l => VARS[l.key] && !lines(s).some(q => q.key === l.key)).map((l): Line => ({ key: l.key, delay: 0, duration: 0, track: { kind: 'ease', from: NORMAL[l.key], to: NORMAL[l.key], ease: LINEAR } })) : [];
  const text = group?.text, waits = returns(when), through = waits && !exit, away = !text && when !== 'press' && when !== 'load' && when !== 'open' && roams(s, exit); // `through`: it plays from start to end every time
  const C = pascal(name), use = [...lines(s), ...extra], live = turns ? use : use.filter(l => !still(l.track)), id = (l: Line) => (shape && VARS[l.key] ? `"${VARS[l.key]![0]}"` : called(l.key in s ? s : exit ?? s, l.key)), say = (l: Line, v: number, from = s) => { const q = write(from, l.key, v); if (shape && VARS[l.key]) return VARS[l.key]![1] ? `"${q}${VARS[l.key]![1]}"` : q; return ['color', 'blur', 'shadow', 'reveal'].includes(l.key) ? `"${q}"` : q }, goal = (l: Line) => (l.track.kind === 'keys' ? `[${l.track.values.map((v, i) => (!i && when === 'open' && !s.loop ? 'null' : say(l, v))).join(', ')}]` : (through || (when !== 'load' && s.loop)) && !still(l.track) ? `[${say(l, l.track.from)}, ${say(l, l.track.to)}]` : say(l, l.track.to)), start = use.map(l => `${id(l)}: ${say(l, first(l.track))}`).join(', '), end = use.map(l => `${id(l)}: ${goal(l)}`).join(', ');
  const rest = use.map(l => `${id(l)}: ${say(l, rests(l, s))}`).join(', '), t = live.map(l => transition(l, group, s, !!shape && !!VARS[l.key]?.[1], turns)), one = t.every(q => q === t[0]), normal = use.every(l => first(l.track) === NORMAL[l.key] && rests(l, s) === NORMAL[l.key]);
  const origin = s.origin ?? exit?.origin, body = one ? t[0] ?? '{ duration: 0 }' : `{\n${live.map((l, i) => `    ${id(l)}: ${t[i]},`).join('\n')}\n  }`;
  const way = out.map(l => { const k = l.track, own = !use.some(q => q.key === l.key) && !(VARS[l.key] || l.key === 'opacity'), at = still(k) && !(turns && l.jump) ? say(l, first(k), exit!) : k.kind === 'keys' ? `[${k.values.map((v, i) => (!i && when === 'open' && !l.jump ? 'null' : say(l, v, exit!))).join(', ')}]` : l.jump || own ? `[${say(l, k.from, exit!)}, ${say(l, k.to, exit!)}]` : say(l, k.to, exit!); return `${id(l)}: ${at}` }), t2 = out.map(l => (still(l.track) && !turns ? '{ duration: 0 }' : transition(l, group, exit!, !!shape && !!VARS[l.key]?.[1], turns))), one2 = t2.every(q => q === t2[0]);
  const leave = exit ? `\n  exit: {${way.map(q => `\n    ${q},`).join('')}\n    transition: ${one2 ? (t2[0] ?? '{ duration: 0 }').replace(/\n {4}/g, '\n      ').replace(/\n {6}\}$/, '\n    }') : `{\n${out.map((l, i) => `      ${id(l)}: ${t2[i].replace(/\n/g, '\n  ')},`).join('\n')}\n    }`},\n  },` : '', exact = (all: Line[], same: boolean) => same && !all.some(l => !(shape && VARS[l.key]) && coarse(l));
  const use2 = group ? 'moves(order)' : 'moves', looks = [...(shape ? [`transform: "${shape}"`] : []), ...(origin ? [`transformOrigin: "${origin.map(v => `${n(v)}%`).join(' ')}"`] : []), ...(onText(s, exit) ? ['backgroundClip: "text"', 'WebkitTextFillColor: "transparent"'] : [])], own = looks.length ? `\n      style={{ ${looks.join(', ')}, ...props.style }}` : '';
  const colors = [...live, ...out].some(l => l.key === 'color') ? `
// The colors: ${hexes([...(live.some(l => l.key === 'color') ? s.palette! : []), ...(out.some(l => l.key === 'color') ? exit!.palette! : [])]).join(', ')}. Written as color(srgb …) so they blend evenly, as in CSS.
` : '', written = shape ? `
// The transform is written out below, so its parts come in the same order as in the preview. Motion animates each part.
` : '', wake = when === 'hover' ? 'whileHover' : 'whileTap', word = when === 'hover' ? 'hover' : 'press';
  // Its words or letters. The spaces between them stay as they are, so the lines break where they did.
  const words = {
    args: (more: string[] = []) => `{ ${[...more.map(q => q.split(':')[0]), 'children', '...props'].join(', ')} }: Omit<HTMLMotionProps<"${text?.tag}">, "children"> & { ${[...more, 'children: string'].join('; ')} }`,
    body: (parent: string, given: string, wrap: [string, string] = ['', '']) => { const tag = `motion.${text!.tag}`, style = `style={{ display: "inline-block"${looks.map(q => `, ${q}`).join('')} }}`, piece = (key: string, order: string, what: string, pad: string) => `<motion.span\n${pad}  key={${key}}\n${pad}  ${style}\n${pad}  ${given.replace(/ORDER/g, order)}\n${pad}>{${what}}</motion.span>`; return `${text!.by === 'letter' ? '\n  let order = 0;' : ''}
  return ${wrap[0] || '('}
    <${tag}${parent} {...props}>${text!.by === 'word' ? `
      {children.trim().split(/(\\s+)/).map((word, i) => word.trim() ? (
        ${piece('i', 'i / 2', 'word', '        ')}
      ) : word)}` : `
      {/* The whole text, for screen readers. */}
      <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" }}>{children}</span>
      {children.trim().split(/(\\s+)/).map((word, i) => word.trim() ? (
        <span key={i} aria-hidden style={{ display: "inline-block", whiteSpace: "nowrap" }}>
          {[...word].map((letter, j) => (
            ${piece('j', 'order++', 'letter', '            ')}
          ))}
        </span>
      ) : word)}`}
    </${tag}>
  ${wrap[1] || ')'};` },
  };
  if (waits && exit) {
    // Two states. Motion goes from one to the other from wherever it is, so it can turn round halfway.
    const two = lines(exit); let smooth = false; const keys = [...new Set([...lines(s), ...two].map(l => l.key))], state = (nm: string, q: Spec, all: Line[], end: (k: keyof Pose) => string) => {
      const say2 = (k: keyof Pose) => all.find(l => l.key === k) ?? lineOf(q, k), items = keys.map(k => { const l = say2(k); return `${id({ key: k } as Line)}: ${!l ? end(k) : q.loop ? goal(l) : l.track.kind === 'keys' ? `[null, ${l.track.values.slice(1).map(v => say(l, v, q)).join(', ')}]` : say(l, l.track.to, q)}` }), ts = keys.map(k => { const l = say2(k); return l ? transition(l, text && group, q, !!shape && !!VARS[k]?.[1], true) : '{ duration: 0 }' }), all1 = ts.every(t => t === ts[0]); if (!all1 || keys.some(k => { const l = say2(k); return l && !(shape && VARS[k]) && coarse(l) })) smooth = true;
      return `  ${nm}: {${items.map(t => `\n    ${t},`).join('')}\n    transition: ${all1 ? ts[0].replace(/\n {4}/g, '\n      ').replace(/\n {6}\}$/, '\n    }') : `{\n${keys.map((k, i) => `      ${id({ key: k } as Line)}: ${ts[i].replace(/\n/g, '\n  ')},`).join('\n')}\n    }`},\n  },`;
    }, bare = (q: Spec, k: keyof Pose) => { const own = { key: k, delay: 0, duration: 0, track: { kind: 'ease', from: 0, to: 0, ease: LINEAR } } as Line; return say(own, k === 'color' ? 0 : NORMAL[k], q) }, at0 = (k: keyof Pose) => { const l = lines(s).find(l => l.key === k); return l ? say(l, first(l.track)) : bare(exit, k) }, at1 = (k: keyof Pose) => { const l = lines(s).find(l => l.key === k); return l ? say(l, stop(s) ? last(l.track) : first(l.track)) : bare(exit, k) }, fixed = (get: (k: keyof Pose) => string) => `{ ${keys.map(k => `${id({ key: k } as Line)}: ${get(k)}`).join(', ')}, transition: { duration: 0 } }`;
    const two2 = `${state('rest', exit, two, k => bare(s.color ? s : exit, k))}\n${state(word, s, lines(s), at1)}`, part = `variants={reduced ? still : moves${text ? '(ORDER)' : ''}}${smooth ? (text ? ' ' : '\n' + (away ? '        ' : '      ')) + 'onUpdate={exact}' : ''}`;
    return `// ${describe(s, whom(name, group))}
// It plays ${when === 'hover' ? 'while the mouse is on it' : 'while it is pressed'}, and goes back from wherever it is when that ends.
import { motion, useReducedMotion, type HTMLMotionProps, type Variants } from "motion/react";

${text ? `// Each ${text.by} starts later than the one before.\nconst moves = (order: number) => ({` : 'const moves = {'}
${two2}
}${text ? ')' : ''} satisfies Variants;

// With reduced motion it changes at once.
const still = {
  rest: ${fixed(at0)},
  ${word}: ${fixed(at1)},
} satisfies Variants;
${smooth ? `
// Keeps the movement exact. Without this, Motion simplifies it to a few straight lines.
const exact = () => {};
` : ''}${colors}${written}
export function ${C}Motion(${text ? words.args() : 'props: HTMLMotionProps<"div">'}) {
  const reduced = useReducedMotion();${text ? words.body(` initial={false} animate="rest" ${wake}="${word}"`, part) : `
  return (${away ? `
    // This box stays in place, so the movement can't pull it away from the mouse.
    <motion.div initial={false} animate="rest" ${wake}="${word}">
      <motion.div
        ${part}
        {...props}${own.replace(/\n {6}/, '\n        ')}
      />
    </motion.div>` : `
    <motion.div
      initial={false}
      animate="rest"
      ${wake}="${word}"${when === 'hover' ? `\n      whileFocus="${word}"` : ''}
      ${part}
      {...props}${own}
    />`}
  );`}
}
`;
  }
  const calm = `{ initial: false, animate: { ${rest} } }`, extras = [...(when === 'open' ? ['open'] : []), ...(group ? ['order = 0'] : [])], types = [...(when === 'open' ? ['open: boolean'] : []), ...(group ? ['order?: number'] : [])], args = extras.length ? `{ ${extras.join(', ')}, ...props }: HTMLMotionProps<"div"> & { ${types.join('; ')} }` : 'props: HTMLMotionProps<"div">';
  const el = (pad: string, given: string, more = '') => `<motion.div${more}\n${pad}  ${given}\n${pad}  {...props}${own.replace(/\n {6}/, `\n${pad}  `)}\n${pad}/>`, tag = when === 'press' ? 'onTapStart' : 'onHoverStart', keyed = when === 'press' ? ' onKeyDown={e => e.key === " " && !e.repeat && play()}' : ' onFocus={e => e.target.matches(":focus-visible") && play()}';
  const steady = exact(live, one) && exact(out, one2), body2 = text ? (through ? `
  const controls = useAnimationControls();${words.body(` initial="wait" animate={controls} ${tag}={() => void controls.start("play")}`, `variants={reduced ? still : moves(ORDER)}${exact(live, one) ? '' : ' onUpdate={exact}'}`)}` : when === 'view' ? `
  const area = useRef<HTMLElementTagNameMap["${text.tag}"]>(null), seen = useInView(area, { once: true, amount: 0.3 });${words.body(' ref={area}', `{...(reduced ? ${calm} : seen ? moves(ORDER) : { initial: moves(0).initial })}`)}` : words.body(when === 'open' && exit ? ` key="${kebab(name)}"` : '', `{...(reduced ? ${normal && !shape ? '{}' : calm} : moves(ORDER))}`, when === 'open' ? (exit ? ['<AnimatePresence>{open && (', ')}</AnimatePresence>'] : ['open && (', ')']) : undefined)) : through ? `
  const controls = useAnimationControls(), { initial, animate, transition${exact(live, one) ? '' : ', onUpdate'} } = moves;
  const play = () => void controls.start(animate, reduced ? { duration: 0 } : transition);
  return (${away ? `
    // This box stays in place, so the movement can't pull it away from the mouse.
    <motion.div onHoverStart={play}>
      ${el('      ', `initial={initial} animate={controls}${keyed}${exact(live, one) ? '' : ' onUpdate={onUpdate}'}`)}
    </motion.div>` : `
    ${el('    ', `initial={initial} animate={controls} ${tag}={play}${keyed}${exact(live, one) ? '' : ' onUpdate={onUpdate}'}`)}`}
  );` : when === 'view' && away ? `
  const area = useRef<HTMLDivElement>(null), seen = useInView(area, { once: true, amount: 0.3 });${group ? '\n  const { animate, ...wait } = moves(order);' : '\n  const { animate, ...wait } = moves;'}
  return (
    // This box stays in place, so it is in view even while the element inside waits somewhere else.
    <div ref={area}>
      ${el('      ', `{...(reduced ? ${calm} : { ...wait, ...(seen && { animate }) })}`)}
    </div>
  );` : when === 'open' ? `
  return ${exit ? '<AnimatePresence>{' : ''}open && (
    ${el('    ', `{...(reduced ? ${normal && !shape ? '{}' : calm} : ${use2})}`, exit ? `\n      key="${kebab(name)}"` : '')}
  )${exit ? '}</AnimatePresence>' : ''};` : `
  return ${normal && !own ? `<motion.div {...(reduced ? {} : ${use2})} {...props} />` : `(
    <motion.div
      {...(reduced ? ${normal && !shape ? '{}' : calm} : ${use2})}
      {...props}${own}
    />
  )`};`;
  const head = `// ${describe(s, whom(name, group))}${START[when] ? `\n// ${START[when]}` : ''}`;
  if (text && through) return `${head}
import { motion, useAnimationControls, useReducedMotion, type HTMLMotionProps, type Variants } from "motion/react";

// Each ${text.by} starts later than the one before.
const moves = (order: number) => ({
  wait: { ${start} },
  play: {
    ${end},
    transition: ${(one ? body.replace(/\n {4}/g, '\n  ').replace(/\n {4}/g, '\n  ') : body).replace(/\n/g, '\n  ')},
  },
}) satisfies Variants;

// With reduced motion it changes at once.
const still = { wait: { ${start} }, play: { ${rest}, transition: { duration: 0 } } } satisfies Variants;
${exact(live, one) ? '' : `
// Keeps the movement exact. Without this, Motion simplifies it to a few straight lines.
const exact = () => {};
`}${colors}${written}
export function ${C}Motion(${words.args()}) {
  const reduced = useReducedMotion();${body2}
}
`;
  return `// ${describe(s, whom(name, group))}${START[when] ? `\n// ${START[when]}` : ''}${exit ? `
// On its way out: ${describe(exit, whom(name, group))}${when === 'open' ? '' : `
// It can only leave when it is directly inside AnimatePresence, also from "motion/react":
// <AnimatePresence>{open && <${C}Motion key="${kebab(name)}" />}</AnimatePresence>`}` : ''}
import { ${[...(when === 'open' && exit ? ['AnimatePresence'] : []), 'motion', ...(through ? ['useAnimationControls'] : []), ...(when === 'view' && (away || text) ? ['useInView'] : []), 'useReducedMotion'].join(', ')}, type HTMLMotionProps } from "motion/react";
${when === 'view' && (away || text) ? 'import { useRef } from "react";\n' : ''}${text ? `
// Each ${text.by} starts later than the one before.
const moves = (order: number) => ({` : group ? `
// Give each one its place in the row: ${order(group)}.
const moves = (order: number) => ({` : `
const moves = {`}
  initial: { ${start} },
  ${when === 'view' && !away && !text ? 'whileInView' : 'animate'}: { ${end} },${when === 'view' && !away && !text ? '\n  viewport: { once: true, amount: 0.3 },' : ''}
  transition: ${one ? body.replace(/\n {4}/g, '\n  ').replace(/\n {4}/g, '\n  ') : body},${leave}${steady ? '' : `
  // Keeps the movement exact. Without this, Motion simplifies it to a few straight lines.
  onUpdate: () => {},`}
${group ? '}) satisfies HTMLMotionProps<"div">' : '} satisfies HTMLMotionProps<"div">'};
${colors}${written}
export function ${C}Motion(${text ? words.args(when === 'open' ? ['open: boolean'] : []) : args}) {
  const reduced = useReducedMotion();${body2}
}
`;
}

/** A spring as a CSS linear() curve: only as many points as it takes to stay within 0.12%, or closer when `fine` says so. */
export function springCurve(bounce: number, visual: number, duration: number, fine = 0.0012): string {
  const N = 600, v = Array.from({ length: N + 1 }, (_, i) => spring(bounce, visual, (i / N) * duration)); v[N] = 1; const keep = new Set([0, N]);
  const go = (a: number, b: number) => { let w = 0, at = -1; for (let i = a + 1; i < b; i++) { const e = Math.abs(v[i] - (v[a] + ((v[b] - v[a]) * (i - a)) / (b - a))); if (e > w) { w = e; at = i } } if (w > fine) { keep.add(at); go(a, at); go(at, b) } }; go(0, N);
  return `linear(${[...keep].sort((a, b) => a - b).map(i => (i === 0 ? '0' : i === N ? '1' : `${n(v[i], fine < 0.0012 ? 5 : 4)} ${n((i / N) * 100, fine < 0.0012 ? 2 : 1)}%`)).join(', ')})`;
}
export const cssEase = (e: Bezier) => (same(e, LINEAR) ? 'linear' : `cubic-bezier(${e.map(v => n(v, 2)).join(', ')})`), px = (v: number) => (v === 0 ? '0' : `${n(v)}px`);

export function frames(id: string, k: Track, put: (v: number) => string): string {
  if (k.kind !== 'keys') return `@keyframes ${id} {\n  from { ${put(k.from)} }\n  to { ${put(k.to)} }\n}`;
  return `@keyframes ${id} {\n${k.values.map((v, i) => `  ${n(k.times[i] * 100, 1)}% { ${put(v)}${i < k.eases.length ? ` animation-timing-function: ${cssEase(k.eases[i])};` : ''} }`).join('\n')}\n}`;
}

/** Opacity that goes past 0 or 1 on the way, cut exactly where it gets there. Browsers disagree about what is outside: some cut each keyframe off, which bends the way to it. */
function capped(k: Track): Track {
  if (k.kind !== 'keys' || k.values.every(v => v >= 0 && v <= 1)) return k; const cap = (v: number) => Math.min(1, Math.max(0, v)), mix = (a: number[], b: number[], u: number) => a.map((v, i) => v + (b[i] - v) * u), values = [cap(k.values[0])], times = [k.times[0]], eases: Bezier[] = [];
  k.eases.forEach((e, i) => {
    const a = k.values[i], b = k.values[i + 1], t = k.times[i], T = k.times[i + 1] - t; let p = [[0, 0], [e[0], e[1]], [e[2], e[3]], [1, 1]]; // the curve of this piece, cut shorter with every edge it crosses
    const add = (v: number, time: number, q: number[][]) => { const [x0, y0] = q[0], w = q[3][0] - x0, h = q[3][1] - y0; if (time <= times[times.length - 1] + 1e-6) return; values.push(v); times.push(time); eases.push(Math.abs(h) < 1e-9 || w < 1e-9 ? [0, 0, 1, 1] : [(q[1][0] - x0) / w, (q[1][1] - y0) / h, (q[2][0] - x0) / w, (q[2][1] - y0) / h]) };
    for (const edge of (a < b ? [0, 1] : [1, 0]).filter(q => (a - q) * (b - q) < 0)) {
      const y = (edge - a) / (b - a), at = (u: number) => { const [A, B, C, D] = p, ab = mix(A, B, u), bc = mix(B, C, u), cd = mix(C, D, u), l = mix(ab, bc, u), m = mix(bc, cd, u), o = mix(l, m, u); return [[A, ab, l, o], [o, m, cd, D]] }; let lo = 0, hi = 1; for (let n = 0; n < 50; n++) { const u = (lo + hi) / 2; if (at(u)[0][3][1] < y) lo = u; else hi = u }
      const [left, right] = at(lo); add(edge, t + left[3][0] * T, left); p = right;
    }
    add(cap(b), t + T, p);
  }); return { kind: 'keys', values, times, eases };
}
/** A gradient in CSS. A picture can't be animated there, but registered variables can: whatever changes gets one. */
export function gradient(id: string, palette: string[]) {
  const all = palette.map(read), one = all[0], decls: string[] = [], put: ((v: number) => string)[] = [], part = (name: string, syntax: string, get: (f: (typeof all)[number]) => string) => { if (all.every(f => get(f) === get(one))) return get(one); const v = `--${id}-${name}`; decls.push(`@property ${v} { syntax: "<${syntax}>"; inherits: false; initial-value: ${get(one)}; }`); put.push(i => `${v}: ${get(all[Math.round(i)])};`); return `var(${v})` };
  const place = one.place.map((_, i) => part(one.kind === 'linear' ? 'angle' : i ? 'down' : 'across', one.kind === 'linear' ? 'angle' : 'percentage', f => placed(f)[i])), stops = one.stops.map((_, i): [string, string] => [part(`color-${i + 1}`, 'color', f => f.stops[i].color), part(`stop-${i + 1}`, 'percentage', f => `${n(f.stops[i].at, 2)}%`)]);
  return { decls, names: decls.map(q => q.match(/--[\w-]+/)![0]), set: (v: number) => put.map(f => f(v)).join(' '), image: draw(one.kind, place, stops) };
}

/** How far one unit moves a corner, for every px of its longest side. */
const EDGE: Partial<Record<keyof Pose, number>> = { scale: 0.7, scaleX: 0.5, scaleY: 0.5, rotate: 0.0123, rotateX: 0.0087, rotateY: 0.0087, skewX: 0.0087, skewY: 0.0087 };

/** The rules of one animation. `id` is what its keyframes are called. */
export function rules(spec: Spec, id: string, group?: Group, /** On a page that isn't ours: the movement adds up with a place the element was moved to already, and `fill` says whether it leaves anything behind. */ over?: { add: boolean; fill: 'both' | 'backwards'; /** Its longest side, px. On something large a small rounding of an angle is seen. */ size?: number; /** A CSS transition runs on these. Safari then counts what is added up twice, so all of it goes into one animation. */ one?: { translate: boolean; transform: boolean } }) {
  const s = spec.loop ? even(spec) : spec, again = s.loop ? ` ${s.loop.times || 'infinite'}${s.loop.back ? ' alternate' : ''}` : '';   const use = lines(s).map(l => (l.key === 'opacity' ? { ...l, track: capped(l.track) } : l)), live = (['x', 'y'] as const).filter(a => !still(s[a])), out: string[] = [], parts: string[] = [], adds: string[] = [], more = use.filter(l => l.key !== 'x' && l.key !== 'y'), deep = (k: keyof Pose) => (INNER as readonly string[]).includes(k), inside = more.filter(l => deep(l.key)), turned = !!over || !!inside.length || more.some(l => l.key === 'scale' || l.key === 'rotate'); let added = 0; const fill = filled(s) ? gradient(id, s.palette!) : null;
  const later = (delay: number) => (group ? ` calc(${delay ? `${ms(delay)} + ` : ''}var(--order, 0) * ${ms(group.gap)})` : delay ? ` ${ms(delay)}` : ''), run = (nm: string, k: Track, duration = s.duration, delay = (s.wait ?? 0) + (s.delay ?? 0), key: keyof Pose = 'x') => { const T = k.kind === 'spring' ? settle(k.bounce, k.visual) : duration; return `${nm} ${ms(T)} ${k.kind === 'spring' ? springCurve(k.bounce, k.visual, T, over?.size ? Math.min(0.0012, 0.4 / (Math.abs(k.to - k.from) * (EDGE[key] ?? 0) * over.size || 1)) : undefined) : k.kind === 'ease' ? cssEase(k.ease) : 'linear'}${later(delay)}${again} ${over?.fill ?? 'both'}` };
  const shape = (k: Track) => JSON.stringify(k.kind === 'keys' ? [k.times, k.eases] : k.kind === 'ease' ? k.ease : [k.bounce, k.visual]), rest = stop(s) ? { x: last(s.x), y: last(s.y) } : { x: first(s.x), y: first(s.y) };
  // Several values in one animation: from here to there when they go together, or else as many steps as it takes.
  const put1 = (nm: string, all: Line[], put: (v: number[]) => string) => {
    const long = (l: Line) => (l.track.kind === 'spring' ? settle(l.track.bounce, l.track.visual) : l.duration), alike = (l: Line) => JSON.stringify([shape(l.track), long(l), l.delay]), reach = (l: Line) => { const v = l.track.kind === 'keys' ? l.track.values : [l.track.from, l.track.to]; return (Math.max(...v) - Math.min(...v)) * (EDGE[l.key] ? EDGE[l.key]! * (over?.size || 400) : 1) };
    const big = all.reduce((a, b) => (reach(b) > reach(a) ? b : a));
    if (big.track.kind !== 'keys' && all.every(l => alike(l) === alike(big))) { out.push(`@keyframes ${id}-${nm} {\n  from { ${put(all.map(l => first(l.track)))} }\n  to { ${put(all.map(l => last(l.track)))} }\n}`); parts.push(run(`${id}-${nm}`, big.track, big.duration, big.delay, big.key)); return }
    const N = 1200, from = Math.min(...all.map(l => l.delay)), T = Math.max(...all.map(l => l.delay + long(l))) - from, seen = Array.from({ length: N + 1 }, (_, i) => all.map(l => { const t = from + (i / N) * T; return t >= l.delay + long(l) - 1e-9 ? last(l.track) : partAt(l, t) })), fine = all.map(l => 0.4 / (EDGE[l.key] ? EDGE[l.key]! * (over?.size || 400) : 1)), keep = new Set([0, N]);
    const go = (a: number, b: number) => { let w = 0, at = -1; for (let i = a + 1; i < b; i++) { const u = (i - a) / (b - a), e = Math.max(...fine.map((f, k) => Math.abs(seen[i][k] - (seen[a][k] + (seen[b][k] - seen[a][k]) * u)) / f)); if (e > w) { w = e; at = i } } if (w > 1) { keep.add(at); go(a, at); go(at, b) } }; go(0, N);
    out.push(`@keyframes ${id}-${nm} {\n${[...keep].sort((a, b) => a - b).map(i => `  ${n((i / N) * 100, 2)}% { ${put(seen[i])} }`).join('\n')}\n}`); parts.push(`${id}-${nm} ${ms(T)} linear${later(from)}${again} ${over?.fill ?? 'both'}`);
  };
  if (!live.length && still(s.x) && still(s.y) && !first(s.x) && !first(s.y)) {
    // It stays in place.
  } else if (live.length < 2 || shape(s.x) === shape(s.y)) {
    const k = s[live[0] ?? 'x'], other = live.length < 2 ? null : s.y, lead = live[0] ?? 'x', pair = (v: number, i: number) => { const w = other ? (other.kind === 'keys' ? other.values[i] : i ? other.to : other.from) : 0; return lead === 'x' ? `translate: ${px(v)}${other ? ` ${px(w)}` : first(s.y) ? ` ${px(first(s.y))}` : ''};` : `translate: ${px(first(s.x))} ${px(v)};` };
    let i = -1; out.push(frames(id + '-moves', k, v => pair(v, ++i))); parts.push(run(id + '-moves', k));
  } else if (turned && over?.one?.translate) {
    put1('moves', use.filter(l => l.key === 'x' || l.key === 'y'), v => `translate: ${px(v[0])} ${px(v[1])};`);
  } else if (turned) {
    // Two rules added together. A transform would be turned and sized along with the element.
    out.push(frames(id + '-x', s.x, v => `translate: ${px(v)} 0;`)); parts.push(run(id + '-x', s.x));
    out.push(frames(id + '-y', s.y, v => `translate: 0 ${px(v)};`)); parts.push(run(id + '-y', s.y)); added = 2;
  } else {
    // Two rules on one element: sideways with translate, up and down with transform.
    out.push(frames(id + '-x', s.x, v => `translate: ${px(v)};`)); parts.push(run(id + '-x', s.x));
    out.push(frames(id + '-y', s.y, v => `transform: translateY(${px(v)});`)); parts.push(run(id + '-y', s.y));
  }
  adds.push(...parts.map(() => (added || over?.add ? 'add' : 'replace')));
  const NAME = { scale: 'size', rotate: 'turn', rotateX: 'tip', rotateY: 'swing', skewX: 'lean', skewY: 'slant', opacity: 'fade', scaleX: 'wide', scaleY: 'tall', blur: 'blur', radius: 'corners', color: 'color', shadow: 'shadow', reveal: 'reveal' };
  const fn = (key: keyof Pose, v: number) => `${key === inside.find(l => l.key === 'rotateX' || l.key === 'rotateY')?.key ? `perspective(${EYE}px) ` : ''}${key}(${n(v)}${key.startsWith('scale') ? '' : 'deg'})`; // the first tilt brings the depth for both
  const line = (key: keyof Pose, v: number) => { const q = write(s, key, v, true); return deep(key) ? `transform: ${fn(key, v)}` : key === 'rotate' ? `rotate: ${q}deg` : key === 'color' ? `${fill ? 'background-image' : s.paint === 'color' ? 'color' : 'background-color'}: ${q}` : key === 'blur' ? `filter: ${q}` : key === 'shadow' ? `${s.cast!.on === 'textShadow' ? 'text' : 'box'}-shadow: ${q}` : key === 'reveal' ? `clip-path: ${q}` : key === 'radius' ? `border-radius: ${q}` : `${key}: ${q}` };
  const whole1 = over?.one?.transform && inside.length > 1; if (whole1) { put1('shape', inside, v => `transform: ${inside.map((l, i) => fn(l.key, v[i])).join(' ')};`); adds.push('replace') }
  for (const l of more) { if (whole1 && deep(l.key)) continue; const key = l.key as keyof typeof NAME, vary = key === 'color' && fill; if (vary && !fill.decls.length) continue; out.push(frames(`${id}-${NAME[key]}`, l.track, v => (vary ? fill.set(v) : `${line(l.key, v)};`))); adds.push(deep(key) && inside.length > 1 ? 'add' : 'replace'); parts.push(run(`${id}-${NAME[key]}`, l.track, l.duration, l.delay, l.key)) }
  const away = rest.x || rest.y, ends = more.filter(l => rests(l, s) !== NORMAL[l.key]).filter(l => !deep(l.key)).map(l => ` ${line(l.key, rests(l, s))};`).join('') + (inside.some(l => rests(l, s) !== NORMAL[l.key]) ? ` transform: ${inside.map(l => fn(l.key, rests(l, s))).join(' ')};` : '');
  if (!parts.length) parts.push('none');
  const both = (get: (k: Track, l: Line) => number, p = { x: first(s.x), y: first(s.y) }) => { const all = more.filter(l => first(l.track) !== NORMAL[l.key] || rests(l, s) !== NORMAL[l.key]), deeper = all.filter(l => deep(l.key)); return `${first(s.x) || first(s.y) || away ? ` translate: ${px(p.x)} ${px(p.y)};` : ''}${all.filter(l => !deep(l.key)).map(l => ` ${line(l.key, get(l.track, l))};`).join('')}${deeper.length ? ` transform: ${deeper.map(l => fn(l.key, get(l.track, l))).join(' ')};` : ''}` };
  return { parts, adds, out: [...(fill?.decls.length ? [fill.decls.join('\n')] : []), ...out], look: fill ? `\n  background-image: ${fill.image};${s.paint === 'color' ? '\n  -webkit-background-clip: text;\n  background-clip: text;\n  -webkit-text-fill-color: transparent;' : ''}` : '', moving: !!fill?.decls.length, rest: `${away ? ` translate: ${px(rest.x)} ${px(rest.y)};` : ''}${ends}`,
    /** Only when it waits for something: how it looks before that, and after it. */ wait: both(first), on: both((_, l) => rests(l, s), rest) };
}

/** Before that, a gradient jumps from one color to the next instead of blending. */
export const NEEDS = 'The gradient blends in Chrome 85, Safari 16.4, Firefox 128 and later. Older ones show it without blending.';
/** CSS can't notice most of these by itself. */
/** Each value has its own animation there, which takes registered variables. */
export const LIVELY = 'With a hover or a press, the CSS moves in Chrome 85, Safari 16.4, Firefox 128 and later. Older ones change at once.';
export const SCRIPT = 'CSS can’t notice this by itself. The few lines of script that do are in the code.', LATE = 'If it ends early, CSS plays to the end before it goes back. Motion turns round at once.';
export const SPLIT = 'CSS can’t split text by itself. The script that does is in the code.';
/** Puts every word, and every letter if it is asked, in a box of its own. */
const splitter = (id: string, { by }: Text) => `for (const el of document.querySelectorAll(".${id}")) {
  const make = (kind, text) => Object.assign(document.createElement("span"), { className: "${id}-" + kind, textContent: text });
  const text = el.textContent.trim();
  let order = 0;
  const turn = (box) => { box.style.setProperty("--order", order++); return box; };
  el.replaceChildren(${by === 'letter' ? `make("whole", text), ` : ''}...text.split(/(\\s+)/).map(word => {
    if (!word.trim()) return word;${by === 'letter' ? `
    const box = make("word", "");
    box.ariaHidden = "true"; // screen readers get the whole text
    box.append(...[...word].map(letter => turn(make("letter", letter))));
    return box;` : `
    return turn(make("word", word));`}
  }));
}`;
function script(id: string, when: Trigger, two: boolean, away: boolean, loop?: Spec['loop'], text?: Text): string {
  return text ? one().replace(/getAnimations\(\)/g, 'getAnimations({ subtree: true })') : one(); function one(): string {
  const all = `document.querySelectorAll(".${id}")`, area = away ? 'el.parentElement' : 'el';
  if (when === 'view') return `const seen = new IntersectionObserver(all => all.forEach(e => {
  if (!e.isIntersecting) return;
  ${away ? `e.target.querySelector(".${id}")` : 'e.target'}.classList.add("on");
  seen.unobserve(e.target);
}), { threshold: 0.3 });
${all}.forEach(el => seen.observe(${area}));`;
  const mouse = 'e.pointerType !== "touch" && ', starts = (on: string, off?: string) => when === 'hover' ? `  ${area}.addEventListener("pointerenter", e => ${mouse}${on});${off ? `\n  ${area}.addEventListener("pointerleave", () => ${off});` : ''}\n  el.addEventListener("focusin", e => e.target.matches(":focus-visible") && ${on});${off ? `\n  el.addEventListener("focusout", () => ${off});` : ''}` : `  el.addEventListener("pointerdown", () => ${on});\n  el.addEventListener("keydown", e => (e.key === "Enter" || e.key === " ") && !e.repeat && ${on});${off ? `\n  for (const end of ["pointerup", "pointercancel", "keyup"]) window.addEventListener(end, () => ${off});` : ''}`;
  if (!two && when !== 'open') return `for (const el of ${all}) {
  const play = () => {
    el.classList.add("on");
    el.getAnimations().forEach(a => { a.currentTime = 0; a.play(); });
  };
${starts('play()')}
}`;
  if (when === 'open' && !two) return `const button = document.querySelector(".open-${id}"); // what opens and closes it
button.addEventListener("click", () => ${all}.forEach(el => { el.hidden = !el.hidden; }));`;
  return `for (const el of ${all}) {
  let want = ${when === 'open' ? '!el.hidden' : 'false'}, on = want, busy = false;
  const go = async (to) => {
    want = to;${loop && !loop.times ? `
    // It repeats forever, so the round it is in becomes the last one.
    if (!to) el.getAnimations().forEach(a => {
      const n = a.effect.getComputedTiming().currentIteration ?? 0;
      a.effect.updateTiming({ iterations: ${loop.back ? 'n + (n % 2 ? 2 : 1)' : 'n + 1'} });
    });` : ''}
    if (busy) return; // it finishes what it is doing first
    busy = true;
    while (on !== want) {
      on = want;${when === 'open' ? '\n      if (on) el.hidden = false;' : `\n      el.classList.toggle("on", on);`}
      el.classList.toggle("leaving", !on);
${when === 'open' ? '      el.offsetWidth; // Firefox finds no animations before this\n' : ''}      await Promise.all(el.getAnimations().map(a => a.finished));${when === 'open' ? '\n      if (!on) el.hidden = true;' : ''}
    }
    busy = false;
  };
${when === 'open' ? `  // The button that opens and closes it.
  document.querySelector(".open-${id}").addEventListener("click", () => go(!want));` : starts('go(true)', 'go(false)')}
}`;
  }
}
/** The animations of one rule. `mix` says for each of them whether it adds up with the others. */
export const list = (q: { parts: string[]; adds: string[] }, mix: boolean) => `  animation: ${q.parts.join(',\n    ')};${mix ? `\n  animation-composition: ${q.adds.includes('add') ? q.adds.join(', ') : 'replace'};` : ''}`;
export function toCss(from: Spec, name = 'Card', group?: Group, goes?: Spec | null, when: Trigger = 'load', also?: Also | null): string {
  if (also) return cssBoth(from, name, group, goes, when, also);
  const [spec, exit] = matched(from, goes), id = kebab(name), a = rules(spec, id, group), b = exit ? rules(exit, `${id}-leaves`, group) : null, add = (q: { adds: string[] }) => q.adds.includes('add'), origin = spec.origin ?? exit?.origin;
  const text = group?.text, it = text ? ` .${id}-${text.by}` : '', waits = returns(when), box = !text && (when === 'hover' || when === 'view') && roams(spec, exit), paused = waits || when === 'view', ways = `It plays ${when === 'hover' ? 'while the mouse is on it' : 'while it is pressed'}, and goes back when that ends.`;
  return `/* ${describe(spec, whom(name, group))}${waits && b ? `\n   ${ways}` : START[when] ? `\n   ${START[when]!.replace(': set `open`', '')}` : ''} */${text ? `
/* CSS can’t split text by itself. Add this script to the page${when === 'load' ? '' : ', before the other one'}:

${splitter(id, text)}
*/` : ''}${when !== 'load' ? `
/* ${SCRIPT.replace(' The few lines of script that do are in the code.', '')}${b && when !== 'view' ? ' ' + LATE.replace(' Motion turns round at once.', '') : ''}${box ? `
   Put the element in a box of its own, which stays in place: <div><div class="${id}">…</div></div>` : ''}
   Add this script to the page:

${script(id, when, !!b, box, spec.loop, text)}
*/` : ''}${b && when !== 'load' && when !== 'view' ? '' : b ? `
/* On its way out: ${describe(exit!, whom(name, group))}
   CSS can't take it off the page. Add the class, wait until it is done, then remove it:
   el.classList.add("leaving"); await Promise.all(el.getAnimations(${text ? '{ subtree: true }' : ''}).map(a => a.finished)); el.remove(); */` : ''}${group && !text ? `\n/* Give each one its place in the row, like style="--order: 1": ${order(group)}. */` : ''}${a.moving || b?.moving ? `\n/* ${NEEDS} */` : ''}${text?.by === 'letter' ? `
.${id}-word { display: inline-block; white-space: nowrap; }
.${id}-whole { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }` : ''}
.${id}${it} {${text ? '\n  display: inline-block;' : ''}
${list(a, add(a))}${origin ? `\n  transform-origin: ${origin.map(v => `${n(v)}%`).join(' ')};` : ''}${a.look}
}${paused ? `
.${id}:not(.on)${it} { animation-play-state: paused; }` : ''}${when === 'open' ? `
.${id}[hidden] { display: none; }` : ''}
${b ? `
.${id}.leaving${it} {
${list(b, add(a) || add(b))}${b.look}
}
` : ''}
${[...a.out, ...(b?.out ?? [])].join('\n\n')}

@media (prefers-reduced-motion: reduce) {
  .${id}${it} { animation: none;${waits ? a.wait : a.rest} }${waits && a.on !== a.wait ? `
  .${id}.on${it} {${a.on} }` : ''}${b && !waits ? `
  .${id}.leaving${it} { animation: none; opacity: 0; }` : waits && b ? `
  .${id}.leaving${it} { animation: none; }` : ''}
}
`;
}

const STARTS: Record<Trigger, string> = { load: '', hover: 'It starts when the mouse comes to it', press: 'It starts when it is pressed (also with Enter)', view: 'It starts when 30% of it has scrolled into view, only the first time.\n', open: 'It starts when it opens.\n' };
export function toNote(spec: Spec, name = 'Card', group?: Group, exit?: Spec | null, when: Trigger = 'load', also?: Also | null): string {
  if (also) return noteBoth(spec, name, group, exit, when, also);
  const waits = returns(when), early = waits && exit; return `${group?.text ? `${whom(name, group)} does this, ${ms(group.gap)} after the one before. Split the text into ${group.text.by}s, each an inline-block, and keep the spaces between words as they are.${group.text.by === 'letter' ? ' Keep the letters of a word together on one line, and give screen readers the whole text.' : ''}\n` : ''}${about(spec, name)}
${STARTS[when]}${waits ? `${exit ? `. Until then it stays at its start. When ${when === 'hover' ? 'the mouse leaves' : 'it is let go'} it goes back there, also from halfway, from wherever it is` : ', and plays to its end every time. Starting again begins from its start'}.${when === 'hover' && roams(spec, exit) ? ' It moves away from under the mouse, so a box around it that stays in place has to notice the mouse.' : ''}\n` : ''}${when === 'view' && roams(spec) ? 'It waits away from its place, so watch a box around it that stays in place.\n' : ''}${exit ? `${early ? 'On its way back:' : `On its way out, before it is removed:`} ${about(exit, name).replace(/^./, c => c.toLowerCase())}\n` : ''}${group && !group.text ? `${group.names.length} elements do this, ${group.gap ? `each ${ms(group.gap)} after the one before` : 'all together'}: ${turnBy(group)}.\n` : ''}Use the same rule for similar elements and scale the distance to their size. With reduced motion on, skip the movement and show ${waits ? 'each state at once' : 'the end position'}${exit && !waits ? ', and remove it at once when it leaves' : ''}.
`;
}
function noteBoth(from: Spec, name: string, group: Group | undefined, out: Spec | null | undefined, when: Trigger, also: Also): string {
  const w = weave(from, out, also, when === 'open'), low = (s: string) => s.replace(/^./, c => c.toLowerCase()), none = bare(w, when), text = toNote(w.enter, name, group, w.exit, when), i = text.indexOf('Use the same rule'), one = (by: 'hover' | 'press') => { const q = w[by]; return q ? `${none ? `While ${by === 'hover' ? 'the mouse is on it' : 'it is pressed'}` : `Once it has arrived, and only then, while ${by === 'hover' ? 'the mouse is on it' : 'it is pressed'}`}: ${low(about(q.on, name))}\nWhen ${by === 'hover' ? 'the mouse leaves' : 'it is let go'}: ${low(about(q.off, name))}\n` : '' };
  return `${none ? '' : text.slice(0, i)}${one('hover')}${one('press')}Every value goes on from wherever it is.${none ? '' : ' If the mouse is on it or it is pressed too early, that waits until it has arrived.'}${w.hover && w.press ? ` A press only takes over what it changes, and the hover keeps the rest.${w.shared.length ? ' What both change belongs to the press while it is held. Letting go returns to the hover look if the mouse is still on it, otherwise to normal.' : ''}` : ''}
Touch never counts as a hover. ${[...(w.hover ? ['Focus from the keyboard counts as a hover'] : []), ...(w.press ? ['Enter and Space count as a press. A press ends wherever the finger is let go'] : [])].join('. ')}.
${boxed(w, when) && w.hover ? 'It moves away from under the mouse, so a box around it that stays in place has to notice the mouse.\n' : ''}${text.slice(i)}`;
}
/** One of a group that has an animation of its own, and how long it waits for its turn. */
export type Write = (s: Spec, name: string, g?: Group, exit?: Spec | null, when?: Trigger, also?: Also | null) => string;
export type Solo = { name: string; spec: Spec; exit: Spec | null; wait: number; also?: Also | null };
/** Everything there is: what most of them do, then what single ones do on their own. */
export function toAll(write: Write, main: { spec: Spec; exit: Spec | null; name: string; group?: Group; also?: Also | null } | null, solos: Solo[], when: Trigger = 'load'): string {
  const late = (s: Spec, by: number): Spec => (by ? { ...s, delay: Math.round(((s.delay ?? 0) + by) * 1000) / 1000 } : s), one = solos.map(q => write(late(q.spec, q.wait), q.name, undefined, q.exit && late(q.exit, q.wait), when, q.also)), all = [...(main ? [write(main.spec, main.name, main.group, main.exit, when, main.also)] : []), ...one];
  if (write === toGsap) { const text = [...(main ? [gsapBody(main.spec, main.name, main.group, main.exit, when, main.also)] : []), ...solos.map(q => `// Only for ${q.name}.\n${gsapBody(late(q.spec, q.wait), q.name, undefined, q.exit && late(q.exit, q.wait), when, q.also)}`)].join('\n'); return `${gsapHead(text)}\n${text}` }
  // In one file every name is used once, and everything is imported at the top.
  const js = write === toMotion, IMPORT = /^import \{ (.*) \} from "(.*)";\n/gm, needs = new Map<string, Set<string>>(); if (js) for (const t of all) for (const [, names, from] of t.matchAll(IMPORT)) { if (!needs.has(from)) needs.set(from, new Set()); names.split(', ').forEach(q => needs.get(from)!.add(q)) }
  const kind = (q: string) => (q.startsWith('type ') ? 1 : 0), top = [...needs].map(([from, names]) => `import { ${[...names].sort((a, b) => kind(a) - kind(b)).join(', ')} } from "${from}";\n`).join('');
  const once = (t: string, i: number) => { if (!js || all.length < 2) return t; if (!i) { let put = false; return t.replace(IMPORT, () => (put ? '' : ((put = true), top))) } return t.replace(IMPORT, '').split('\n').map(l => (l.trim().startsWith('//') ? l : l.replace(/\b(moves|still|exact|there|acts|both)\b(?!:)/g, `$1${i + 1}`))).join('\n') };
  return all.map(once).map((t, i) => { const q = solos[i - (main ? 1 : 0)]; return q && solos.length + (main ? 1 : 0) > 1 ? `${write === toNote ? `Only for ${q.name}:` : js ? `// Only for ${q.name}, instead of the one above.` : `/* Only for ${q.name}, instead of the one above. */`}\n${t}` : t }).join('\n');
}
/** One animation in words and numbers. */
function about(spec: Spec, name: string): string {
  const s = spec.loop ? even(spec) : spec;
  const UNITS: Record<keyof Pose, string> = { x: 'px', y: 'px', scale: '', rotate: '°', opacity: '', scaleX: '', scaleY: '', rotateX: '°', rotateY: '°', skewX: '°', skewY: '°', blur: 'px', radius: 'px', color: '', shadow: 'px', reveal: '%' }, u = (l: Line, v: number) => (l.key === 'color' ? paint(s.palette![Math.round(v)]) : l.key === 'reveal' && v < 0 ? '0%' : `${n(v)}${UNITS[l.key]}`);
  const rule = (l: Line) => { const k = l.track, wait = l.delay ? `starts after ${ms(l.delay)}, ` : ''; return wait + (k.kind === 'spring' ? `spring, visual duration ${ms(k.visual)}, bounce ${n(k.bounce, 2)}` : k.kind === 'ease' ? `one easing curve, cubic-bezier(${k.ease.map(v => n(v, 2)).join(', ')}), ${ms(l.duration)}` : `keyframes ${k.values.map((v, i) => `${u(l, v)} at ${n(k.times[i] * 100, 0)}%`).join(', ')}, ${ms(l.duration)}`) };
  const all = lines(s).filter(l => !still(l.track)), live = all.filter(l => l.key === 'x' || l.key === 'y'), a = live.map(rule), numbersOnly = (q: string) => q.replace(/-?[\d.]+px/g, '#'), one = live.length < 2 || (live[0].track.kind !== 'keys' && numbersOnly(a[0]) === numbersOnly(a[1]));
  const from = `x ${n(first(s.x))}px, y ${n(first(s.y))}px`, to = `x ${n(last(s.x))}px, y ${n(last(s.y))}px`, WORD: Partial<Record<keyof Pose, string>> = { scale: 'Size', rotate: 'Rotation', opacity: 'Opacity', scaleX: 'Width, stretched', scaleY: 'Height, stretched', rotateX: `3D tilt, forward and back (rotateX, perspective ${EYE}px)`, rotateY: `3D tilt, side to side (rotateY, perspective ${EYE}px)`, skewX: 'Skew sideways', skewY: 'Skew up and down', blur: 'Blur', shadow: 'Lifted off the page (its shadow falls 0.6 times as far, 1.2 times as soft)', reveal: `Hidden by a clip-path (it is revealed ${s.wipe === 'middle' ? 'from the middle' : `towards the ${({ right: 'right', left: 'left', down: 'bottom', up: 'top' } as Record<string, string>)[s.wipe ?? 'right']}`})`, radius: 'Corner radius', color: `${s.paint === 'color' ? 'Text' : 'Background'} ${filled(s) ? `gradient${s.paint === 'color' ? ' (background-clip: text)' : ''}` : 'color'}` };
  const extra = all.filter(l => WORD[l.key]).map(l => `${WORD[l.key]}: from ${u(l, first(l.track))} to ${u(l, last(l.track))}. ${rule(l).replace(/^./, c => c.toUpperCase())}.\n`).join('');
  return `${describe(s, `The ${name.toLowerCase()}`)}
${live.length || !extra ? `Moves from (${from}) to (${to}), measured from its normal place on the page.
Timing: ${one ? a[0] ?? 'none' : live.map((l, i) => `${l.key}: ${a[i]}`).join('. ')}.
` : ''}${extra}${s.origin ? `Everything turns and grows around the point at ${s.origin.map(v => `${n(v)}%`).join(' ')} of its box.\n` : ''}${s.loop ? `One round takes ${ms(s.duration)}. It ${s.loop.times ? `plays ${s.loop.times} times` : 'repeats forever'}${s.loop.back ? ', every other time backwards' : ''}.` : ''}${s.loop && !s.loop.times ? '' : `${s.loop ? ' ' : ''}At rest after ${ms(whole(s))}.`}`;
}
