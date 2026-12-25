// Writes an animation as code for Motion for React, as plain CSS, and as a note for a coding agent.
import { NORMAL, PROPS, type Bezier, type Part, type Pose, type Spec, type Track } from './types.ts';
import { first, last, settle, spring, still, total } from './play.ts';
import { describe } from './understand.ts';

const n = (v: number, d = 3) => String(+v.toFixed(d) + 0), sec = (v: number) => n(v, 3), ms = (v: number) => `${Math.round(v * 1000)}ms`;
const same = (a: Bezier, b: Bezier) => a.every((v, i) => v === b[i]), LINEAR: Bezier = [0, 0, 1, 1];
const pascal = (s: string) => s.replace(/(^|[^a-z0-9]+)([a-z0-9])/gi, (_, __, c) => c.toUpperCase()).replace(/[^a-z0-9]/gi, ''), kebab = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** A key-framed value that begins or rests at one place is written once. */
const jsEase = (e: Bezier) => (same(e, LINEAR) ? '"linear"' : `[${e.map(v => n(v, 2)).join(', ')}]`);
function transition({ track: k, duration, delay }: Part, group: Group | undefined): string {
  const after = group ? `${delay ? `${sec(delay)} + ` : ''}order * ${sec(group.gap)}` : sec(delay), wait = delay || group ? `delay: ${after}, ` : '';
  if (k.kind === 'spring') return `{ type: "spring", ${wait}visualDuration: ${sec(k.visual)}, bounce: ${n(k.bounce, 2)} }`;
  if (k.kind === 'ease') return `{ ${wait}duration: ${sec(duration)}, ease: ${jsEase(k.ease)} }`;
  const one = k.eases.every(e => same(e, k.eases[0]));
  return `{\n      ${wait ? `delay: ${after},\n      ` : ''}duration: ${sec(duration)},\n      times: [${k.times.map(v => n(v)).join(', ')}],\n      ease: ${one ? jsEase(k.eases[0]) : `[${k.eases.map(jsEase).join(', ')}]`},\n    }`;
}
type Line = Part & { key: keyof Pose };
/** Everything the animation touches, in the order Motion applies it. */
const lines = (s: Spec): Line[] => [...(['x', 'y'] as const).map(key => ({ key, track: s[key], delay: s.wait ?? 0, duration: s.duration })), ...PROPS.flatMap(key => (s[key] ? [{ key, ...s[key] }] : []))].filter(l => !(still(l.track) && first(l.track) === NORMAL[l.key]));
/** Where a value rests. Whole turns look like none. */
const rests = (l: Line) => { const v = last(l.track); return l.key === 'rotate' && v % 360 === 0 ? 0 : v };
const REACH: Pose = { x: 1, y: 1, scale: 200, rotate: 2.6, opacity: 100, scaleX: 200, scaleY: 200, blur: 4, radius: 1, color: 100 }; // about how many px one unit moves an edge

/** Motion draws a spring as at most 50 straight steps. Would that be visibly off for this one? */
function coarse({ track: k, key }: Line): boolean {
  if (k.kind !== 'spring') return false; const T = settle(k.bounce, k.visual), n = Math.max(2, Math.min(50, Math.ceil(T * 100))), v = (i: number) => spring(k.bounce, k.visual, (i / n) * T); let w = 0;
  for (let i = 0; i < n; i++) for (const u of [0.25, 0.5, 0.75]) w = Math.max(w, Math.abs(v(i + u) - v(i) - (v(i + 1) - v(i)) * u)); return w * Math.abs(k.to - k.from) * REACH[key] > 1;
}

/** Several elements doing the same, each a little after the one before. */
export type Group = { gap: number; names: string[] };
const order = (g: Group) => g.names.map((q, i) => `${i} ${q}`).join(', ');
/** Motion blends ordinary colors in its own way, brighter than CSS does. Written like this it blends them evenly, so all three look the same. */
const even = (hex: string) => `color(srgb ${[1, 3, 5].map(i => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ')})`;
/** What Motion and CSS call it, and how a value is written there. */
const write = (s: Spec, key: keyof Pose, v: number, css = false): string => key === 'color' ? (css ? s.palette![Math.round(v)] : even(s.palette![Math.round(v)])) : key === 'blur' ? `blur(${n(v)}px)` : key === 'radius' && css ? px(v) : n(v);
const called = (s: Spec, key: keyof Pose) => (key === 'color' ? s.paint! : key === 'blur' ? 'filter' : key === 'radius' ? 'borderRadius' : key);

export function toMotion(s: Spec, name = 'Card', group?: Group): string {
  const C = pascal(name), use = lines(s), live = use.filter(l => !still(l.track)), say = (l: Line, v: number) => { const q = write(s, l.key, v); return l.key === 'color' || l.key === 'blur' ? `"${q}"` : q }, goal = (l: Line) => (l.track.kind === 'keys' ? `[${l.track.values.map(v => say(l, v)).join(', ')}]` : say(l, l.track.to)), start = use.map(l => `${called(s, l.key)}: ${say(l, first(l.track))}`).join(', '), end = use.map(l => `${called(s, l.key)}: ${goal(l)}`).join(', ');
  const rest = use.map(l => `${called(s, l.key)}: ${say(l, rests(l))}`).join(', '), t = live.map(l => transition(l, group)), one = t.every(q => q === t[0]), normal = use.every(l => first(l.track) === NORMAL[l.key] && rests(l) === NORMAL[l.key]);
  const body = one ? t[0] ?? '{ duration: 0 }' : `{\n${live.map((l, i) => `    ${called(s, l.key)}: ${t[i]},`).join('\n')}\n  }`;
  const use2 = group ? 'moves(order)' : 'moves', shape = use.some(l => l.key === 'rotate') && use.some(l => l.key === 'scaleX' || l.key === 'scaleY');
  return `// ${describe(s, `The ${name.toLowerCase()}`)}
import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";
${group ? `
// Give each one its place in the row: ${order(group)}.
const moves = (order: number) => ({` : `
const moves = {`}
  initial: { ${start} },
  animate: { ${end} },
  transition: ${one ? body.replace(/\n {4}/g, '\n  ').replace(/\n {4}/g, '\n  ') : body},${one && !live.some(coarse) ? '' : `
  // Keeps the movement exact. Without this, Motion simplifies it to a few straight lines.
  onUpdate: () => {},`}
${group ? '}) satisfies HTMLMotionProps<"div">' : '} satisfies HTMLMotionProps<"div">'};
${live.some(l => l.key === 'color') ? `
// The colors: ${s.palette!.join(', ')}. Written as color(srgb …) so they blend evenly, as in CSS.
` : ''}${shape ? `
// Stretches along the element itself, also when it is turned.
const shape: HTMLMotionProps<"div">["transformTemplate"] = ({ x = 0, y = 0, rotate = 0, scale = 1, scaleX = 1, scaleY = 1 }) => \`translate(\${x}, \${y}) rotate(\${rotate}) scale(\${scale}) scale(\${scaleX}, \${scaleY})\`;
` : ''}
export function ${C}Motion(${group ? '{ order = 0, ...props }: HTMLMotionProps<"div"> & { order?: number }' : 'props: HTMLMotionProps<"div">'}) {
  const reduced = useReducedMotion();
  return ${normal ? `<motion.div {...(reduced ? {} : ${use2})}${shape ? ' transformTemplate={shape}' : ''} {...props} />` : `(
    <motion.div
      {...(reduced ? { initial: false, animate: { ${rest} } } : ${use2})}${shape ? '\n      transformTemplate={shape}' : ''}
      {...props}
    />
  )`};
}
`;
}

/** A spring as a CSS linear() curve: only as many points as it takes to stay within 0.2%. */
export function springCurve(bounce: number, visual: number, duration: number): string {
  const N = 600, v = Array.from({ length: N + 1 }, (_, i) => spring(bounce, visual, (i / N) * duration)); v[N] = 1; const keep = new Set([0, N]);
  const go = (a: number, b: number) => { let w = 0, at = -1; for (let i = a + 1; i < b; i++) { const e = Math.abs(v[i] - (v[a] + ((v[b] - v[a]) * (i - a)) / (b - a))); if (e > w) { w = e; at = i } } if (w > 0.002) { keep.add(at); go(a, at); go(at, b) } }; go(0, N);
  return `linear(${[...keep].sort((a, b) => a - b).map(i => (i === 0 ? '0' : i === N ? '1' : `${n(v[i], 3)} ${n((i / N) * 100, 1)}%`)).join(', ')})`;
}
const cssEase = (e: Bezier) => (same(e, LINEAR) ? 'linear' : `cubic-bezier(${e.map(v => n(v, 2)).join(', ')})`), px = (v: number) => (v === 0 ? '0' : `${n(v)}px`);

function frames(id: string, k: Track, put: (v: number) => string): string {
  if (k.kind !== 'keys') return `@keyframes ${id} {\n  from { ${put(k.from)} }\n  to { ${put(k.to)} }\n}`;
  return `@keyframes ${id} {\n${k.values.map((v, i) => `  ${n(k.times[i] * 100, 1)}% { ${put(v)}${i < k.eases.length ? ` animation-timing-function: ${cssEase(k.eases[i])};` : ''} }`).join('\n')}\n}`;
}

export function toCss(s: Spec, name = 'Card', group?: Group): string {
  const id = kebab(name), use = lines(s), live = (['x', 'y'] as const).filter(a => !still(s[a])), out: string[] = [], parts: string[] = [], adds: string[] = [], more = use.filter(l => l.key !== 'x' && l.key !== 'y'), turned = more.some(l => ['scale', 'rotate', 'scaleX', 'scaleY'].includes(l.key)), stretched = more.some(l => l.key === 'scaleX' || l.key === 'scaleY'); let added = 0;
  const later = (delay: number) => (group ? ` calc(${delay ? `${ms(delay)} + ` : ''}var(--order, 0) * ${ms(group.gap)})` : delay ? ` ${ms(delay)}` : ''), run = (nm: string, k: Track, duration = s.duration, delay = s.wait ?? 0) => { const T = k.kind === 'spring' ? settle(k.bounce, k.visual) : duration; return `${nm} ${ms(T)} ${k.kind === 'spring' ? springCurve(k.bounce, k.visual, T) : k.kind === 'ease' ? cssEase(k.ease) : 'linear'}${later(delay)} both` };
  const shape = (k: Track) => JSON.stringify(k.kind === 'keys' ? [k.times, k.eases] : k.kind === 'ease' ? k.ease : [k.bounce, k.visual]), rest = { x: last(s.x), y: last(s.y) };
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
  const NAME = { scale: 'size', rotate: 'turn', opacity: 'fade', scaleX: 'wide', scaleY: 'tall', blur: 'blur', radius: 'corners', color: 'color' };
  const line = (key: keyof Pose, v: number) => { const q = write(s, key, v, true); return key === 'scaleX' || key === 'scaleY' ? `transform: ${key}(${q})` : key === 'rotate' ? `rotate: ${q}deg` : key === 'color' ? `${s.paint === 'color' ? 'color' : 'background-color'}: ${q}` : key === 'blur' ? `filter: ${q}` : key === 'radius' ? `border-radius: ${q}` : `${key}: ${q}` };
  for (const l of more) { const key = l.key as keyof typeof NAME; out.push(frames(`${id}-${NAME[key]}`, l.track, v => `${line(l.key, v)};`)); adds.push(key === 'scaleX' || key === 'scaleY' ? 'add' : 'replace'); parts.push(run(`${id}-${NAME[key]}`, l.track, l.duration, l.delay)) }
  const away = rest.x || rest.y, ends = more.filter(l => rests(l) !== NORMAL[l.key]).filter(l => l.key !== 'scaleX' && l.key !== 'scaleY').map(l => ` ${line(l.key, rests(l))};`).join('') + (stretched && more.some(l => (l.key === 'scaleX' || l.key === 'scaleY') && rests(l) !== 1) ? ` transform: ${more.filter(l => l.key === 'scaleX' || l.key === 'scaleY').map(l => `${l.key}(${n(rests(l))})`).join(' ')};` : '');
  if (!parts.length) parts.push('none');
  return `/* ${describe(s, `The ${name.toLowerCase()}`)} */${group ? `\n/* Give each one its place in the row, like style="--order: 1": ${order(group)}. */` : ''}
.${id} {
  animation: ${parts.join(',\n    ')};${adds.includes('add') ? `\n  animation-composition: ${adds.join(', ')};` : ''}
}

${out.join('\n\n')}

@media (prefers-reduced-motion: reduce) {
  .${id} { animation: none;${away ? ` translate: ${px(rest.x)} ${px(rest.y)};` : ''}${ends} }
}
`;
}

export function toNote(s: Spec, name = 'Card', group?: Group): string {
  const UNITS: Record<keyof Pose, string> = { x: 'px', y: 'px', scale: '', rotate: '°', opacity: '', scaleX: '', scaleY: '', blur: 'px', radius: 'px', color: '' }, u = (l: Line, v: number) => (l.key === 'color' ? s.palette![Math.round(v)] : `${n(v)}${UNITS[l.key]}`);
  const rule = (l: Line) => { const k = l.track, wait = l.delay ? `starts after ${ms(l.delay)}, ` : ''; return wait + (k.kind === 'spring' ? `spring, visual duration ${ms(k.visual)}, bounce ${n(k.bounce, 2)}` : k.kind === 'ease' ? `one easing curve, cubic-bezier(${k.ease.map(v => n(v, 2)).join(', ')}), ${ms(l.duration)}` : `keyframes ${k.values.map((v, i) => `${u(l, v)} at ${n(k.times[i] * 100, 0)}%`).join(', ')}, ${ms(l.duration)}`) };
  const all = lines(s).filter(l => !still(l.track)), live = all.filter(l => l.key === 'x' || l.key === 'y'), a = live.map(rule), numbersOnly = (q: string) => q.replace(/-?[\d.]+px/g, '#'), one = live.length < 2 || (live[0].track.kind !== 'keys' && numbersOnly(a[0]) === numbersOnly(a[1]));
  const from = `x ${n(first(s.x))}px, y ${n(first(s.y))}px`, to = `x ${n(last(s.x))}px, y ${n(last(s.y))}px`, WORD: Partial<Record<keyof Pose, string>> = { scale: 'Size', rotate: 'Rotation', opacity: 'Opacity', scaleX: 'Width, stretched', scaleY: 'Height, stretched', blur: 'Blur', radius: 'Corner radius', color: s.paint === 'color' ? 'Text color' : 'Background color' };
  const extra = all.filter(l => WORD[l.key]).map(l => `${WORD[l.key]}: from ${u(l, first(l.track))} to ${u(l, last(l.track))}. ${rule(l).replace(/^./, c => c.toUpperCase())}.\n`).join('');
  return `${describe(s, `The ${name.toLowerCase()}`)}
${live.length || !extra ? `Moves from (${from}) to (${to}), measured from its normal place on the page.
Timing: ${one ? a[0] ?? 'none' : live.map((l, i) => `${l.key}: ${a[i]}`).join('. ')}.
` : ''}${extra}At rest after ${ms(total(s))}.
${group ? `${group.names.length} elements do this, ${group.gap ? `each ${ms(group.gap)} after the one before` : 'all together'}: ${group.names.join(', ')}.\n` : ''}Use the same rule for similar elements and scale the distance to their size. With reduced motion on, skip the movement and show the end position.
`;
}
