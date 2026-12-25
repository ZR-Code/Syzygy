// Writes an animation as code for Motion for React, as plain CSS, and as a note for a coding agent.
import { NORMAL, PROPS, type Bezier, type Part, type Pose, type Spec, type Track } from './types.ts';
import { clip, EYE, first, INNER, last, settle, shadow, spring, still, stop, whole } from './play.ts';
import { even } from './layers.ts';
import { describe } from './understand.ts';

const n = (v: number, d = 3) => String(+v.toFixed(d) + 0), sec = (v: number) => n(v, 3), ms = (v: number) => `${Math.round(v * 1000)}ms`;
const same = (a: Bezier, b: Bezier) => a.every((v, i) => v === b[i]), LINEAR: Bezier = [0, 0, 1, 1];
const pascal = (s: string) => s.replace(/(^|[^a-z0-9]+)([a-z0-9])/gi, (_, __, c) => c.toUpperCase()).replace(/[^a-z0-9]/gi, ''), kebab = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** A key-framed value that begins or rests at one place is written once. */
const jsEase = (e: Bezier) => (same(e, LINEAR) ? '"linear"' : `[${e.map(v => n(v, 2)).join(', ')}]`);
function transition({ track: k, duration, delay }: Part, group: Group | undefined, s: Spec, text = false): string {
  const again = s.loop ? `, repeat: ${s.loop.times ? s.loop.times - 1 : 'Infinity'}${s.loop.back ? ', repeatType: "reverse"' : ''}` : ''; const after = group ? `${delay ? `${sec(delay)} + ` : ''}order * ${sec(group.gap)}` : sec(delay), wait = delay || group ? `delay: ${after}, ` : '';
  if (k.kind === 'spring') return `{ type: "spring", ${wait}visualDuration: ${sec(k.visual)}, bounce: ${n(k.bounce, 2)}${text ? ', restDelta: 0.02, restSpeed: 0.02' : ''} }`; // a spring on a value with a unit would stop too early
  if (k.kind === 'ease') return `{ ${wait}duration: ${sec(duration)}, ease: ${jsEase(k.ease)}${again} }`;
  const one = k.eases.every(e => same(e, k.eases[0]));
  return `{\n      ${wait ? `delay: ${after},\n      ` : ''}duration: ${sec(duration)},\n      times: [${k.times.map(v => n(v)).join(', ')}],\n      ease: ${one ? jsEase(k.eases[0]) : `[${k.eases.map(jsEase).join(', ')}]`}${again.replace(/, (repeat\w*:)/g, ',\n      $1')},\n    }`;
}
/** From one value to another needs no keyframes. */
const short = (k: Track): Track => (k.kind === 'keys' && k.values.length === 2 && k.times[0] === 0 && k.times[1] === 1 ? { kind: 'ease', from: k.values[0], to: k.values[1], ease: k.eases[0] } : k);
type Line = Part & { key: keyof Pose };
/** Everything the animation touches, in the order Motion applies it. */
const lines = (s: Spec): Line[] => [...(['x', 'y'] as const).map(key => ({ key, track: s[key], delay: (s.wait ?? 0) + (s.delay ?? 0), duration: s.duration })), ...PROPS.flatMap(key => (s[key] ? [{ key, ...s[key], delay: s[key].delay + (s.delay ?? 0), track: short(s[key].track) }] : []))].filter(l => !(still(l.track) && first(l.track) === NORMAL[l.key]));
/** Where a value rests. Whole turns look like none. */
const rests = (l: Line, s: Spec) => { const v = stop(s) ? last(l.track) : first(l.track); return l.key.startsWith('rotate') && v % 360 === 0 ? 0 : v };
const REACH: Pose = { x: 1, y: 1, scale: 200, rotate: 2.6, opacity: 100, scaleX: 200, scaleY: 200, rotateX: 2.6, rotateY: 2.6, skewX: 2.6, skewY: 2.6, blur: 4, radius: 1, color: 100, shadow: 1, reveal: 2 }; // about how many px one unit moves an edge

/** Motion draws a spring as at most 50 straight steps. Would that be visibly off for this one? */
function coarse({ track: k, key }: Line): boolean {
  if (k.kind !== 'spring') return false; const T = settle(k.bounce, k.visual), n = Math.max(2, Math.min(50, Math.ceil(T * 100))), v = (i: number) => spring(k.bounce, k.visual, (i / n) * T); let w = 0;
  for (let i = 0; i < n; i++) for (const u of [0.25, 0.5, 0.75]) w = Math.max(w, Math.abs(v(i + u) - v(i) - (v(i + 1) - v(i)) * u)); return w * Math.abs(k.to - k.from) * REACH[key] > 1;
}

/** Several elements doing the same, each a little after the one before. */
export type Group = { gap: number; names: string[] };
const order = (g: Group) => g.names.map((q, i) => `${i} ${q}`).join(', ');
/** Motion blends ordinary colors in its own way, brighter than CSS does. Written like this it blends them evenly, so all three look the same. */
const srgb = (hex: string) => `color(srgb ${[1, 3, 5].map(i => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ')})`;
/** What Motion and CSS call it, and how a value is written there. */
const write = (s: Spec, key: keyof Pose, v: number, css = false): string => key === 'color' ? (css ? s.palette![Math.round(v)] : srgb(s.palette![Math.round(v)])) : key === 'blur' ? `blur(${n(v)}px)` : key === 'shadow' ? shadow(v, s.cast) : key === 'reveal' ? clip(v, s.wipe) : key === 'radius' && css ? px(v) : n(v);
const called = (s: Spec, key: keyof Pose) => (key === 'color' ? s.paint! : key === 'blur' ? 'filter' : key === 'shadow' ? s.cast!.on : key === 'reveal' ? 'clipPath' : key === 'radius' ? 'borderRadius' : key);

/** What each part of a transform is called, as a CSS variable. */
const VARS: Partial<Record<keyof Pose, [name: string, unit: string]>> = { x: ['--x', 'px'], y: ['--y', 'px'], rotate: ['--turn', 'deg'], scale: ['--size', ''], rotateX: ['--tip', 'deg'], rotateY: ['--swing', 'deg'], skewX: ['--lean', 'deg'], skewY: ['--slant', 'deg'], scaleX: ['--wide', ''], scaleY: ['--tall', ''] };
/** Motion puts these in an order of its own, which stretches a turned element out of shape and tilts it differently across the page. Then the code writes the transform itself, in the order of the preview. Null when the order makes no difference. */
function ordered(keys: (keyof Pose)[]): string | null {
  const has = (...k: (keyof Pose)[]) => k.some(q => keys.includes(q)), tilt = has('rotateX', 'rotateY'); if (!tilt && !(has('scaleX', 'scaleY') && has('rotate', 'skewX', 'skewY'))) return null;
  const one = (k: keyof Pose) => (has(k) ? [`${k === 'x' || k === 'y' ? `translate${k.toUpperCase()}` : k}(var(${VARS[k]![0]}))`] : []); return [...one('x'), ...one('y'), ...one('rotate'), ...one('scale'), ...(tilt ? [`perspective(${EYE}px)`] : []), ...INNER.flatMap(one)].join(' ');
}

export function toMotion(spec: Spec, name = 'Card', group?: Group): string {
  const s = spec.loop ? even(spec) : spec;   const C = pascal(name), use = lines(s), live = use.filter(l => !still(l.track)), shape = ordered(use.map(l => l.key)), id = (l: Line) => (shape && VARS[l.key] ? `"${VARS[l.key]![0]}"` : called(s, l.key)), say = (l: Line, v: number) => { const q = write(s, l.key, v); if (shape && VARS[l.key]) return VARS[l.key]![1] ? `"${q}${VARS[l.key]![1]}"` : q; return ['color', 'blur', 'shadow', 'reveal'].includes(l.key) ? `"${q}"` : q }, goal = (l: Line) => (l.track.kind === 'keys' ? `[${l.track.values.map(v => say(l, v)).join(', ')}]` : say(l, l.track.to)), start = use.map(l => `${id(l)}: ${say(l, first(l.track))}`).join(', '), end = use.map(l => `${id(l)}: ${goal(l)}`).join(', ');
  const rest = use.map(l => `${id(l)}: ${say(l, rests(l, s))}`).join(', '), t = live.map(l => transition(l, group, s, !!shape && !!VARS[l.key]?.[1])), one = t.every(q => q === t[0]), normal = use.every(l => first(l.track) === NORMAL[l.key] && rests(l, s) === NORMAL[l.key]);
  const body = one ? t[0] ?? '{ duration: 0 }' : `{\n${live.map((l, i) => `    ${id(l)}: ${t[i]},`).join('\n')}\n  }`;
  const use2 = group ? 'moves(order)' : 'moves', looks = [...(shape ? [`transform: "${shape}"`] : []), ...(s.origin ? [`transformOrigin: "${s.origin.map(v => `${n(v)}%`).join(' ')}"`] : [])], own = looks.length ? `\n      style={{ ${looks.join(', ')}, ...props.style }}` : '';
  return `// ${describe(s, `The ${name.toLowerCase()}`)}
import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";
${group ? `
// Give each one its place in the row: ${order(group)}.
const moves = (order: number) => ({` : `
const moves = {`}
  initial: { ${start} },
  animate: { ${end} },
  transition: ${one ? body.replace(/\n {4}/g, '\n  ').replace(/\n {4}/g, '\n  ') : body},${one && !live.some(l => !(shape && VARS[l.key]) && coarse(l)) ? '' : `
  // Keeps the movement exact. Without this, Motion simplifies it to a few straight lines.
  onUpdate: () => {},`}
${group ? '}) satisfies HTMLMotionProps<"div">' : '} satisfies HTMLMotionProps<"div">'};
${live.some(l => l.key === 'color') ? `
// The colors: ${s.palette!.join(', ')}. Written as color(srgb …) so they blend evenly, as in CSS.
` : ''}${shape ? `
// The transform is written out below, so its parts come in the same order as in the preview. Motion animates each part.
` : ''}
export function ${C}Motion(${group ? '{ order = 0, ...props }: HTMLMotionProps<"div"> & { order?: number }' : 'props: HTMLMotionProps<"div">'}) {
  const reduced = useReducedMotion();
  return ${normal && !own ? `<motion.div {...(reduced ? {} : ${use2})} {...props} />` : `(
    <motion.div
      {...(reduced ? ${normal && !shape ? '{}' : `{ initial: false, animate: { ${rest} } }`} : ${use2})}
      {...props}${own}
    />
  )`};
}
`;
}

/** A spring as a CSS linear() curve: only as many points as it takes to stay within 0.12%. */
export function springCurve(bounce: number, visual: number, duration: number): string {
  const N = 600, v = Array.from({ length: N + 1 }, (_, i) => spring(bounce, visual, (i / N) * duration)); v[N] = 1; const keep = new Set([0, N]);
  const go = (a: number, b: number) => { let w = 0, at = -1; for (let i = a + 1; i < b; i++) { const e = Math.abs(v[i] - (v[a] + ((v[b] - v[a]) * (i - a)) / (b - a))); if (e > w) { w = e; at = i } } if (w > 0.0012) { keep.add(at); go(a, at); go(at, b) } }; go(0, N);
  return `linear(${[...keep].sort((a, b) => a - b).map(i => (i === 0 ? '0' : i === N ? '1' : `${n(v[i], 4)} ${n((i / N) * 100, 1)}%`)).join(', ')})`;
}
const cssEase = (e: Bezier) => (same(e, LINEAR) ? 'linear' : `cubic-bezier(${e.map(v => n(v, 2)).join(', ')})`), px = (v: number) => (v === 0 ? '0' : `${n(v)}px`);

function frames(id: string, k: Track, put: (v: number) => string): string {
  if (k.kind !== 'keys') return `@keyframes ${id} {\n  from { ${put(k.from)} }\n  to { ${put(k.to)} }\n}`;
  return `@keyframes ${id} {\n${k.values.map((v, i) => `  ${n(k.times[i] * 100, 1)}% { ${put(v)}${i < k.eases.length ? ` animation-timing-function: ${cssEase(k.eases[i])};` : ''} }`).join('\n')}\n}`;
}

export function toCss(spec: Spec, name = 'Card', group?: Group): string {
  const s = spec.loop ? even(spec) : spec, again = s.loop ? ` ${s.loop.times || 'infinite'}${s.loop.back ? ' alternate' : ''}` : '';   const id = kebab(name), use = lines(s), live = (['x', 'y'] as const).filter(a => !still(s[a])), out: string[] = [], parts: string[] = [], adds: string[] = [], more = use.filter(l => l.key !== 'x' && l.key !== 'y'), deep = (k: keyof Pose) => (INNER as readonly string[]).includes(k), inside = more.filter(l => deep(l.key)), turned = !!inside.length || more.some(l => l.key === 'scale' || l.key === 'rotate'); let added = 0;
  const later = (delay: number) => (group ? ` calc(${delay ? `${ms(delay)} + ` : ''}var(--order, 0) * ${ms(group.gap)})` : delay ? ` ${ms(delay)}` : ''), run = (nm: string, k: Track, duration = s.duration, delay = (s.wait ?? 0) + (s.delay ?? 0)) => { const T = k.kind === 'spring' ? settle(k.bounce, k.visual) : duration; return `${nm} ${ms(T)} ${k.kind === 'spring' ? springCurve(k.bounce, k.visual, T) : k.kind === 'ease' ? cssEase(k.ease) : 'linear'}${later(delay)}${again} both` };
  const shape = (k: Track) => JSON.stringify(k.kind === 'keys' ? [k.times, k.eases] : k.kind === 'ease' ? k.ease : [k.bounce, k.visual]), rest = stop(s) ? { x: last(s.x), y: last(s.y) } : { x: first(s.x), y: first(s.y) };
  if (!live.length && still(s.x) && still(s.y) && !first(s.x) && !first(s.y)) {
    // It stays in place.
  } else if (live.length < 2 || shape(s.x) === shape(s.y)) {
    const k = s[live[0] ?? 'x'], other = live.length < 2 ? null : s.y, lead = live[0] ?? 'x', pair = (v: number, i: number) => { const w = other ? (other.kind === 'keys' ? other.values[i] : i ? other.to : other.from) : 0; return lead === 'x' ? `translate: ${px(v)}${other ? ` ${px(w)}` : first(s.y) ? ` ${px(first(s.y))}` : ''};` : `translate: ${px(first(s.x))} ${px(v)};` };
    let i = -1; out.push(frames(id + '-moves', k, v => pair(v, ++i))); parts.push(run(id + '-moves', k));
  } else if (turned) {
    // Two rules added together. A transform would be turned and sized along with the element.
    out.push(frames(id + '-x', s.x, v => `translate: ${px(v)} 0;`)); parts.push(run(id + '-x', s.x));
    out.push(frames(id + '-y', s.y, v => `translate: 0 ${px(v)};`)); parts.push(run(id + '-y', s.y)); added = 2;
  } else {
    // Two rules on one element: sideways with translate, up and down with transform.
    out.push(frames(id + '-x', s.x, v => `translate: ${px(v)};`)); parts.push(run(id + '-x', s.x));
    out.push(frames(id + '-y', s.y, v => `transform: translateY(${px(v)});`)); parts.push(run(id + '-y', s.y));
  }
  adds.push(...parts.map(() => (added ? 'add' : 'replace')));
  const NAME = { scale: 'size', rotate: 'turn', rotateX: 'tip', rotateY: 'swing', skewX: 'lean', skewY: 'slant', opacity: 'fade', scaleX: 'wide', scaleY: 'tall', blur: 'blur', radius: 'corners', color: 'color', shadow: 'shadow', reveal: 'reveal' };
  const fn = (key: keyof Pose, v: number) => `${key === inside.find(l => l.key === 'rotateX' || l.key === 'rotateY')?.key ? `perspective(${EYE}px) ` : ''}${key}(${n(v)}${key.startsWith('scale') ? '' : 'deg'})`; // the first tilt brings the depth for both
  const line = (key: keyof Pose, v: number) => { const q = write(s, key, v, true); return deep(key) ? `transform: ${fn(key, v)}` : key === 'rotate' ? `rotate: ${q}deg` : key === 'color' ? `${s.paint === 'color' ? 'color' : 'background-color'}: ${q}` : key === 'blur' ? `filter: ${q}` : key === 'shadow' ? `${s.cast!.on === 'textShadow' ? 'text' : 'box'}-shadow: ${q}` : key === 'reveal' ? `clip-path: ${q}` : key === 'radius' ? `border-radius: ${q}` : `${key}: ${q}` };
  for (const l of more) { const key = l.key as keyof typeof NAME; out.push(frames(`${id}-${NAME[key]}`, l.track, v => `${line(l.key, v)};`)); adds.push(deep(key) && inside.length > 1 ? 'add' : 'replace'); parts.push(run(`${id}-${NAME[key]}`, l.track, l.duration, l.delay)) }
  const away = rest.x || rest.y, ends = more.filter(l => rests(l, s) !== NORMAL[l.key]).filter(l => !deep(l.key)).map(l => ` ${line(l.key, rests(l, s))};`).join('') + (inside.some(l => rests(l, s) !== NORMAL[l.key]) ? ` transform: ${inside.map(l => fn(l.key, rests(l, s))).join(' ')};` : '');
  if (!parts.length) parts.push('none');
  return `/* ${describe(s, `The ${name.toLowerCase()}`)} */${group ? `\n/* Give each one its place in the row, like style="--order: 1": ${order(group)}. */` : ''}
.${id} {
  animation: ${parts.join(',\n    ')};${adds.includes('add') ? `\n  animation-composition: ${adds.join(', ')};` : ''}${s.origin ? `\n  transform-origin: ${s.origin.map(v => `${n(v)}%`).join(' ')};` : ''}
}

${out.join('\n\n')}

@media (prefers-reduced-motion: reduce) {
  .${id} { animation: none;${away ? ` translate: ${px(rest.x)} ${px(rest.y)};` : ''}${ends} }
}
`;
}

export function toNote(spec: Spec, name = 'Card', group?: Group): string {
  const s = spec.loop ? even(spec) : spec;
  const UNITS: Record<keyof Pose, string> = { x: 'px', y: 'px', scale: '', rotate: '°', opacity: '', scaleX: '', scaleY: '', rotateX: '°', rotateY: '°', skewX: '°', skewY: '°', blur: 'px', radius: 'px', color: '', shadow: 'px', reveal: '%' }, u = (l: Line, v: number) => (l.key === 'color' ? s.palette![Math.round(v)] : l.key === 'reveal' && v < 0 ? '0%' : `${n(v)}${UNITS[l.key]}`);
  const rule = (l: Line) => { const k = l.track, wait = l.delay ? `starts after ${ms(l.delay)}, ` : ''; return wait + (k.kind === 'spring' ? `spring, visual duration ${ms(k.visual)}, bounce ${n(k.bounce, 2)}` : k.kind === 'ease' ? `one easing curve, cubic-bezier(${k.ease.map(v => n(v, 2)).join(', ')}), ${ms(l.duration)}` : `keyframes ${k.values.map((v, i) => `${u(l, v)} at ${n(k.times[i] * 100, 0)}%`).join(', ')}, ${ms(l.duration)}`) };
  const all = lines(s).filter(l => !still(l.track)), live = all.filter(l => l.key === 'x' || l.key === 'y'), a = live.map(rule), numbersOnly = (q: string) => q.replace(/-?[\d.]+px/g, '#'), one = live.length < 2 || (live[0].track.kind !== 'keys' && numbersOnly(a[0]) === numbersOnly(a[1]));
  const from = `x ${n(first(s.x))}px, y ${n(first(s.y))}px`, to = `x ${n(last(s.x))}px, y ${n(last(s.y))}px`, WORD: Partial<Record<keyof Pose, string>> = { scale: 'Size', rotate: 'Rotation', opacity: 'Opacity', scaleX: 'Width, stretched', scaleY: 'Height, stretched', rotateX: `3D tilt, forward and back (rotateX, perspective ${EYE}px)`, rotateY: `3D tilt, side to side (rotateY, perspective ${EYE}px)`, skewX: 'Skew sideways', skewY: 'Skew up and down', blur: 'Blur', shadow: 'Lifted off the page (its shadow falls 0.6 times as far, 1.2 times as soft)', reveal: `Hidden by a clip-path (it is revealed ${s.wipe === 'middle' ? 'from the middle' : `towards the ${({ right: 'right', left: 'left', down: 'bottom', up: 'top' } as Record<string, string>)[s.wipe ?? 'right']}`})`, radius: 'Corner radius', color: s.paint === 'color' ? 'Text color' : 'Background color' };
  const extra = all.filter(l => WORD[l.key]).map(l => `${WORD[l.key]}: from ${u(l, first(l.track))} to ${u(l, last(l.track))}. ${rule(l).replace(/^./, c => c.toUpperCase())}.\n`).join('');
  return `${describe(s, `The ${name.toLowerCase()}`)}
${live.length || !extra ? `Moves from (${from}) to (${to}), measured from its normal place on the page.
Timing: ${one ? a[0] ?? 'none' : live.map((l, i) => `${l.key}: ${a[i]}`).join('. ')}.
` : ''}${extra}${s.origin ? `Everything turns and grows around the point at ${s.origin.map(v => `${n(v)}%`).join(' ')} of its box.\n` : ''}${s.loop ? `One round takes ${ms(s.duration)}. It ${s.loop.times ? `plays ${s.loop.times} times` : 'repeats forever'}${s.loop.back ? ', every other time backwards' : ''}.` : ''}${s.loop && !s.loop.times ? '' : `${s.loop ? ' ' : ''}At rest after ${ms(whole(s))}.`}
${group ? `${group.names.length} elements do this, ${group.gap ? `each ${ms(group.gap)} after the one before` : 'all together'}: ${group.names.join(', ')}.\n` : ''}Use the same rule for similar elements and scale the distance to their size. With reduced motion on, skip the movement and show the end position.
`;
}
