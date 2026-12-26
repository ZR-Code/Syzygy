// The animation as code that fits into a file that is there already. The engine writes it, like in the demo.
import { describe } from '../../../src/engine/understand.ts';
import { kebab, list, pascal, rules, toMotion } from '../../../src/engine/export.ts';
import type { Spec } from '../../../src/engine/types.ts';

/** `add`: it was moved from its place already, and that has to stay. */
export function cssFor(spec: Spec, name: string, cls: string, add: boolean): string {
  const ends = !!rules(spec, cls).rest, q = rules(spec, cls, undefined, { add, fill: ends ? 'both' : 'backwards' }); // when it ends in its place, nothing of it stays behind, so hovers and the like go on working
  return `/* ${describe(spec, `The ${name.toLowerCase()}`)} */\n.${cls} {\n${list(q, q.adds.includes('add'))}\n}\n\n${q.out.join('\n\n')}\n\n@media (prefers-reduced-motion: reduce) {\n  .${cls} { animation: none;${q.rest} }\n}\n`;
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
