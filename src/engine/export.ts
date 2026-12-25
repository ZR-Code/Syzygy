// Writes an animation as code for Motion for React, as plain CSS, and as a note for a coding agent.
import type { Bezier, Spec, Track } from './types.ts';
import { first, last, settle, spring, total } from './play.ts';
import { describe } from './understand.ts';

const n = (v: number, d = 3) => String(+v.toFixed(d) + 0), sec = (v: number) => n(v, 3), ms = (v: number) => `${Math.round(v * 1000)}ms`;
const same = (a: Bezier, b: Bezier) => a.every((v, i) => v === b[i]), LINEAR: Bezier = [0, 0, 1, 1];
const still = (k: Track) => (k.kind === 'keys' ? k.values.every(v => v === k.values[0]) : k.from === k.to);
const pascal = (s: string) => s.replace(/(^|[^a-z0-9]+)([a-z0-9])/gi, (_, __, c) => c.toUpperCase()).replace(/[^a-z0-9]/gi, ''), kebab = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** A key-framed value that begins or rests at one place is written once. */
const jsEase = (e: Bezier) => (same(e, LINEAR) ? '"linear"' : `[${e.map(v => n(v, 2)).join(', ')}]`);
const goal = (k: Track) => (k.kind === 'keys' ? `[${k.values.map(v => n(v)).join(', ')}]` : n(k.to));
function transition(k: Track, duration: number): string {
  if (k.kind === 'spring') return `{ type: "spring", visualDuration: ${sec(k.visual)}, bounce: ${n(k.bounce, 2)} }`;
  if (k.kind === 'ease') return `{ duration: ${sec(duration)}, ease: ${jsEase(k.ease)} }`;
  const one = k.eases.every(e => same(e, k.eases[0]));
  return `{\n      duration: ${sec(duration)},\n      times: [${k.times.map(v => n(v, 2)).join(', ')}],\n      ease: ${one ? jsEase(k.eases[0]) : `[${k.eases.map(jsEase).join(', ')}]`},\n    }`;
}
const axes = (s: Spec) => (['x', 'y'] as const).filter(a => !(still(s[a]) && first(s[a]) === 0));

/** Motion draws a spring as at most 50 straight steps. Would that be visibly off for this one? */
function coarse(k: Track): boolean {
  if (k.kind !== 'spring') return false; const T = settle(k.bounce, k.visual), n = Math.max(2, Math.min(50, Math.ceil(T * 100))), v = (i: number) => spring(k.bounce, k.visual, (i / n) * T); let w = 0;
  for (let i = 0; i < n; i++) for (const u of [0.25, 0.5, 0.75]) w = Math.max(w, Math.abs(v(i + u) - v(i) - (v(i + 1) - v(i)) * u)); return w * Math.abs(k.to - k.from) > 1;
}

export function toMotion(s: Spec, name = 'Card'): string {
  const C = pascal(name), use = axes(s), live = use.filter(a => !still(s[a])), start = use.map(a => `${a}: ${n(first(s[a]))}`).join(', '), end = use.map(a => `${a}: ${goal(s[a])}`).join(', ');
  const rest = use.map(a => `${a}: ${n(last(s[a]))}`).join(', '), t = live.map(a => transition(s[a], s.duration)), one = t.every(q => q === t[0]), fromHome = use.every(a => first(s[a]) === 0);
  const body = one ? t[0] ?? '{ duration: 0 }' : `{\n${live.map((a, i) => `    ${a}: ${t[i]},`).join('\n')}\n  }`;
  return `// ${describe(s, `The ${name.toLowerCase()}`)}
import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";

const moves = {
  initial: { ${start} },
  animate: { ${end} },
  transition: ${one ? body.replace(/\n {4}/g, '\n  ').replace(/\n {4}/g, '\n  ') : body},${one && !live.some(a => coarse(s[a])) ? '' : `
  // Keeps the movement exact. Without this, Motion simplifies it to a few straight lines.
  onUpdate: () => {},`}
} satisfies HTMLMotionProps<"div">;

export function ${C}Motion(props: HTMLMotionProps<"div">) {
  const reduced = useReducedMotion();
  return ${fromHome && use.every(a => last(s[a]) === 0) ? '<motion.div {...(reduced ? {} : moves)} {...props} />' : `(
    <motion.div
      {...(reduced ? { initial: false, animate: { ${rest} } } : moves)}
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

export function toCss(s: Spec, name = 'Card'): string {
  const id = kebab(name), live = axes(s).filter(a => !still(s[a])), T = (k: Track) => (k.kind === 'spring' ? settle(k.bounce, k.visual) : s.duration), out: string[] = [], parts: string[] = [];
  const run = (nm: string, k: Track) => `${nm} ${ms(T(k))} ${k.kind === 'spring' ? springCurve(k.bounce, k.visual, T(k)) : k.kind === 'ease' ? cssEase(k.ease) : 'linear'} both`;
  const shape = (k: Track) => JSON.stringify(k.kind === 'keys' ? [k.times, k.eases] : k.kind === 'ease' ? k.ease : [k.bounce, k.visual]), rest = { x: last(s.x), y: last(s.y) };
  if (live.length < 2 || shape(s.x) === shape(s.y)) {
    const k = s[live[0] ?? 'x'], other = live.length < 2 ? null : s.y, lead = live[0] ?? 'x', pair = (v: number, i: number) => { const w = other ? (other.kind === 'keys' ? other.values[i] : i ? other.to : other.from) : 0; return lead === 'x' ? `translate: ${px(v)}${other ? ` ${px(w)}` : first(s.y) ? ` ${px(first(s.y))}` : ''};` : `translate: ${px(first(s.x))} ${px(v)};` };
    let i = -1; out.push(frames(id + '-moves', k, v => pair(v, ++i))); parts.push(run(id + '-moves', k));
  } else {
    // Two rules on one element: sideways with translate, up and down with transform.
    out.push(frames(id + '-x', s.x, v => `translate: ${px(v)};`)); parts.push(run(id + '-x', s.x));
    out.push(frames(id + '-y', s.y, v => `transform: translateY(${px(v)});`)); parts.push(run(id + '-y', s.y));
  }
  const away = rest.x || rest.y;
  return `/* ${describe(s, `The ${name.toLowerCase()}`)} */
.${id} {
  animation: ${parts.join(',\n    ')};
}

${out.join('\n\n')}

@media (prefers-reduced-motion: reduce) {
  .${id} { animation: none;${away ? ` translate: ${px(rest.x)} ${px(rest.y)};` : ''} }
}
`;
}

export function toNote(s: Spec, name = 'Card'): string {
  const rule = (k: Track, d: number) => (k.kind === 'spring' ? `spring, visual duration ${ms(k.visual)}, bounce ${n(k.bounce, 2)}` : k.kind === 'ease' ? `one easing curve, cubic-bezier(${k.ease.map(v => n(v, 2)).join(', ')}), ${ms(d)}` : `keyframes ${k.values.map((v, i) => `${n(v)}px at ${n(k.times[i] * 100, 0)}%`).join(', ')}, ${ms(d)}`);
  const live = axes(s).filter(a => !still(s[a])), a = live.map(q => rule(s[q], s.duration)), numbersOnly = (q: string) => q.replace(/-?[\d.]+px/g, '#'), one = live.length < 2 || (s[live[0]].kind !== 'keys' && numbersOnly(a[0]) === numbersOnly(a[1]));
  const from = `x ${n(first(s.x))}px, y ${n(first(s.y))}px`, to = `x ${n(last(s.x))}px, y ${n(last(s.y))}px`;
  return `${describe(s, `The ${name.toLowerCase()}`)}
Moves from (${from}) to (${to}), measured from its normal place on the page.
Timing: ${one ? a[0] ?? 'none' : live.map((q, i) => `${q}: ${a[i]}`).join('. ')}.
At rest after ${ms(total(s))}.
Use the same rule for similar elements and scale the distance to their size. With reduced motion on, skip the movement and show the end position.
`;
}
