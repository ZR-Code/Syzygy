// The animation as code that fits into a file that is there already. The engine writes it, like in the demo.
import { describe } from '../../../src/engine/understand.ts';
import { kebab, list, pascal, rules, toMotion } from '../../../src/engine/export.ts';
import type { Spec } from '../../../src/engine/types.ts';
import type { Enters } from './ask.ts';

/** How it shows up in this project. */
export type Entry = { /** What `@starting-style` moves. */ starts: string[]; /** What is on it while it shows. */ shown: string | null; slides: string; /** The animation it comes in with. */ enters: Enters | null };
const TURNS = 'transform 0s, translate 0s, scale 0s, rotate 0s';
/** Its own movement when it appears makes room for this one. Everything else about it stays, and nothing of the project's own styles is touched. */
function room(cls: string, e: Entry): string {
  if (e.starts.length) return `\n/* This takes the place of the movement it came in with. Its other changes, such as a fade, stay. */\n@starting-style {\n  .${cls} { ${e.starts.map(s => `${s}: none !important;`).join(' ')} }\n}\n`;
  return '';
}
/** `add`: it was moved from its place already, and that has to stay. */
export function cssFor(spec: Spec, name: string, cls: string, add: boolean, entry: Entry): string {
  const n = entry.enters, at = n ? `.${cls}.${cls}${n.gate}` : `.${cls}${entry.shown ?? ''}`, // twice, so that it comes before the rule it takes the place of
     own = entry.shown && /\b(all|transform|translate|scale|rotate)\b/.test(entry.slides) ? `\n  transition: ${entry.slides}, ${TURNS}; /* its own movement makes room for this one */` : '';
  const ends = !!rules(spec, cls).rest, q = rules(spec, cls, undefined, { add, fill: ends ? 'both' : 'backwards' }); let mix = q.adds.includes('add');
  if (n?.fades.length) { q.parts.unshift(`${cls}-fades ${n.time}`); if (mix) q.adds.unshift('replace'); q.out.push(`@keyframes ${cls}-fades {\n${n.fades.map(([k, v]) => `  ${k} { opacity: ${v}; }`).join('\n')}\n}`) } // when it ends in its place, nothing of it stays behind, so hovers and the like go on working
  return `/* ${describe(spec, `The ${name.toLowerCase()}`)}${n ? `\n   This takes the place of the movement it came in with (${n.name.replace(/[^\w-]/g, '')}).${n.fades.length ? ' It still fades like before.' : ''}` : ''} */\n${at} {\n${list(q, mix)}${own}\n}\n\n${q.out.join('\n\n')}\n\n@media (prefers-reduced-motion: reduce) {\n  ${at} { animation: none;${q.rest} }\n}\n${room(cls, entry)}`;
}
/** Does it come to rest in its normal place? */
export const lands = (spec: Spec) => !rules(spec, 'q').rest;

export type MotionCode = { imports: { react: string[]; motion: string[] }; body: string; tag: string };
/** A small component that takes the place of the element, with everything the element had. */
export function motionFor(spec: Spec, name: string, tag: string, o: { ts: boolean; react: number; /** Props are passed on to it, and may be typed for plain HTML. */ passes: boolean; taken: (name: string) => boolean }): MotionCode {
  let C = `${pascal(name)}Motion`, n = 2; const base = C, small = (s: string) => s[0].toLowerCase() + s.slice(1); while (o.taken(C) || o.taken(`${small(C).replace(/Motion(\d*)$/, 'Moves$1')}`)) C = `${base}${n++}`; const moves = small(C).replace(/Motion(\d*)$/, 'Moves$1');
  const all = toMotion(spec, name), from = all.indexOf('\nconst moves = '), to = all.indexOf('\nexport function '), head = all.slice(0, all.indexOf('\n')), konst = all.slice(from + 1, to).replace('const moves', `const ${moves}`).trimEnd(), calm = all.match(/reduced \? (\{.*?\}) : moves/s)![1], T = `HTMLMotionProps<"${tag}">`;
  const props = o.passes && o.ts ? `(props as ${T})` : 'props', el = `<motion.${tag}\n      {...(reduced ? ${calm} : ${moves})}\n      {...${props}}`;
  const inner = (ref: string) => `  const reduced = useReducedMotion();\n  return (\n    ${el}${ref}\n    />\n  );\n`;
  const kind = o.passes ? `ComponentProps<"${tag}">` : T;
  const body = o.react >= 19 ? `function ${C}(props${o.ts ? `: ${kind}` : ''}) {\n${inner('')}}` : `const ${C} = forwardRef${o.ts ? `<ComponentRef<"${tag}">, ${o.passes ? `ComponentPropsWithoutRef<"${tag}">` : `Omit<${T}, "ref">`}>` : ''}(function ${C}(props, ref) {\n${inner('\n      ref={ref}')}});`;
  const react = [...(o.react < 19 ? ['forwardRef', ...(o.ts ? ['type ComponentRef'] : [])] : []), ...(o.ts && o.passes ? [`type ${o.react >= 19 ? 'ComponentProps' : 'ComponentPropsWithoutRef'}`] : [])];
  return { tag: C, imports: { react, motion: ['motion', 'useReducedMotion', ...(o.ts ? ['type HTMLMotionProps'] : [])] }, body: `${head}\n${(o.ts ? konst : konst.replace(/ satisfies HTMLMotionProps<"div">/, '')).replace('HTMLMotionProps<"div">', T)}\n\n${body}` };
}
export { kebab, pascal };
