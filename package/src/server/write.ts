// The animation as code that fits into a file that is there already. The engine writes it, like in the demo.
import { describe } from '../../../src/engine/understand.ts';
import { kebab, list, ms, pascal, rules, toMotion, VARS } from '../../../src/engine/export.ts';
import type { Spec } from '../../../src/engine/types.ts';
import type { Enters, Facts } from './ask.ts';
import { left, used, type Key, type Look } from './groups.ts';
import { motionBoth, type Also } from '../../../src/engine/both.ts';
import { PARTS } from './steady.ts';
import { INSIDE } from './hover.ts';
import type { Trigger } from '../../../src/engine/trigger.ts';
import { INNER, whole } from '../../../src/engine/play.ts';

/** How it shows up in this project. */
export type Entry = { /** What `@starting-style` moves. */ starts: string[]; /** What is on it while it shows. */ shown: string | null; slides: string; /** The animation it comes in with. */ enters: Enters | null; waits?: string[] | null; weight?: Facts['weight'] };
/** The class, as often as it takes to be stronger than what the project says. */
export const firm = (cls: string, least: number, than = 0) => (cls[0] === '[' ? cls : `.${cls}`).repeat(Math.max(least, Math.min(than, 99) + 1));
const TURNS = 'transform 0s, translate 0s, scale 0s, rotate 0s';
/** Its own movement when it appears makes room for this one. Everything else about it stays, and nothing of the project's own styles is touched. */
function room(cls: string, e: Entry): string {
  if (e.starts.length) return `\n/* This takes the place of the movement it came in with. Its other changes, such as a fade, stay. */\n@starting-style {\n  .${cls} { ${e.starts.map(s => `${s}: none !important;`).join(' ')} }\n}\n`;
  if (e.waits?.length) return `\n/* This takes the place of the movement it is shown with. Its other changes, such as a fade, stay. */\n.${cls}:not(${e.shown}) { ${e.waits.map(s => `${s}: none !important;`).join(' ')} }\n`;
  return '';
}
/** `add`: it was moved from its place already, and that has to stay. */
export function cssFor(spec: Spec, name: string, cls: string, add: boolean, entry: Entry, look: Look = { radius: 0, color: '' }, /** Nothing would hold on to it when the page around it changes: it is one small thing. */ small = false, size = 0, /** What a CSS transition runs on, its own or one that comes with a hover. */ one = { translate: false, transform: false }): string {
  const still = small && used(spec).some(k => k === 'x' || k === 'y');
  let own = ''; const n = entry.enters, gated = (n ? n.gate : entry.shown) ? 1 : 0, strong = Math.max(entry.weight?.way ?? 0, entry.shown ? entry.weight?.look ?? 0 : 0), at = `${firm(cls, n ? 2 : 1, strong - gated)}${n ? n.gate : entry.shown ?? ''}`, // twice, so that it comes before the rule it takes the place of
     moved = entry.shown && /\b(all|transform|translate|scale|rotate)\b/.test(entry.slides) ? `\n  transition: ${entry.slides}, ${TURNS}; /* its own movement makes room for this one */` : ''; own = moved;
  if (entry.shown && spec.opacity && (entry.waits || /\b(all|opacity)\b/.test(entry.slides))) own = own ? own.replace(TURNS, `${TURNS}, opacity 0s`) : `\n  transition: ${entry.slides}, opacity 0s; /* its own fade makes room for this one */`;
  if (own && entry.waits) own = own.replace(';', ' !important;');
  // What comes back to how the element is by itself leaves nothing behind, so hovers and the like go on working. Only what ends elsewhere stays.
  const stays = left(spec, look), deep = stays.some(k => (INNER as readonly string[]).includes(k)), kept = new Set(stays.flatMap(k => (k === 'x' || k === 'y' ? ['moves', 'x', 'y'] : [NAME[k]]))), q = rules(spec, cls, undefined, { add, fill: 'backwards', size, one }), fades = !!n?.fades.length && !spec.opacity;
  q.parts = q.parts.map(p => { const what = p.slice(cls.length + 1).split(' ')[0]; return kept.has(what) || (deep && DEEP.has(what)) ? p.replace(/ backwards$/, ' both') : p }); q.rest = q.rest.split(/(?<=;) /).filter(d => { const p = d.trim().split(':')[0]; return !!p && (p === 'translate' ? stays.includes('x') || stays.includes('y') : p === 'border-radius' ? stays.includes('radius') : /color/.test(p) ? stays.includes('color') : true) }).map(d => ` ${d.trim()}`).join('');
  // The pivot is there for as long as the rest. In the other keyframes it would be added up with them.
  if (spec.origin) { const long = whole(spec); q.parts.push(`${cls}-pivot ${Number.isFinite(long) ? ms(long) : '1s infinite'} ${stays.some(k => k === 'scale' || k === 'rotate') || deep ? 'both' : 'backwards'}`); q.adds.push('replace'); q.out.push(`@keyframes ${cls}-pivot {\n  from, to { transform-origin: ${spec.origin.map(v => `${+v.toFixed(3)}%`).join(' ')}; }\n}`) }
  let mix = q.adds.includes('add');
  if (n && fades) { q.parts.unshift(`${cls}-fades ${n.time}`); if (mix) q.adds.unshift('replace'); q.out.push(`@keyframes ${cls}-fades {\n${n.fades.map(([k, v]) => `  ${k} { opacity: ${v}; }`).join('\n')}\n}`) }
  return `/* ${describe(spec, `The ${name.toLowerCase()}`)}${n ? `\n   This takes the place of the movement it came in with (${n.name.replace(/[^\w-]/g, '')}).${fades ? ' It still fades like before.' : ''}` : ''} */\n${at} {\n${list(q, mix)}${own}${still ? '\n  overflow-anchor: none; /* or Chrome scrolls along with it when the page is loaded again */' : ''}\n}\n\n${q.out.join('\n\n')}\n\n@media (prefers-reduced-motion: reduce) {\n  ${at} { animation: none;${q.rest} }\n}\n${room(cls, entry)}`;
}
/** What the engine calls the keyframes of each value. */
const NAME: Record<string, string> = { scale: 'size', rotate: 'turn', rotateX: 'tip', rotateY: 'swing', skewX: 'lean', skewY: 'slant', opacity: 'fade', scaleX: 'wide', scaleY: 'tall', blur: 'blur', radius: 'corners', color: 'color', shadow: 'shadow', reveal: 'reveal' }, DEEP = new Set([...INNER.map(k => NAME[k]), 'shape']);

/** Chrome keeps what it sees in place when a page is loaded again. It would scroll along with the movement, and stay there. */
const anchored = (style: string | undefined, small = false) => (!small ? style : `style={{ overflowAnchor: "none", ${style ? style.slice(9) : '...props.style }}'}`);
export type MotionCode = { imports: { react: string[]; motion: string[] }; body: string; tag: string };
/** A small component that takes the place of the element, with everything the element had. */
export function motionFor(spec: Spec, name: string, tag: string, o: { ts: boolean; react: number; /** What starts it. */ when?: Trigger; /** Props are passed on to it, and may be typed for plain HTML. */ passes: boolean; /** One small thing: nothing would hold on to it when the page around it changes. */ small?: boolean; taken: (name: string) => boolean }): MotionCode {
  let C = `${pascal(name)}Motion`, n = 2; const base = C, small = (s: string) => s[0].toLowerCase() + s.slice(1); while (o.taken(C) || o.taken(`${small(C).replace(/Motion(\d*)$/, 'Moves$1')}`)) C = `${base}${n++}`; const moves = small(C).replace(/Motion(\d*)$/, 'Moves$1');
  const all = toMotion(spec, name, undefined, null, o.when), from = all.indexOf('\nconst moves = '), to = all.indexOf('\nexport function '), head = all.slice(0, all.indexOf('\n')), konst = all.slice(from + 1, to).replace('const moves', `const ${moves}`).trimEnd(), calm = all.match(/reduced \? (\{.*?\}) : moves/s)![1], T = `HTMLMotionProps<"${tag}">`, style = anchored(all.match(/\n\s+(style=\{\{ .* \}\})/)?.[1], o.small && used(spec).some(k => k === 'x' || k === 'y'));
  const props = o.passes && o.ts ? `(props as ${T})` : 'props', el = `<motion.${tag}\n      {...(reduced ? ${calm} : ${moves})}\n      {...${props}}${style ? `\n      ${style}` : ''}`;
  const inner = (ref: string) => `  const reduced = useReducedMotion();\n  return (\n    ${el}${ref}\n    />\n  );\n`;
  const kind = o.passes ? `ComponentProps<"${tag}">` : T;
  const body = o.react >= 19 ? `function ${C}(props${o.ts ? `: ${kind}` : ''}) {\n${inner('')}}` : `const ${C} = forwardRef${o.ts ? `<ComponentRef<"${tag}">, ${o.passes ? `ComponentPropsWithoutRef<"${tag}">` : `Omit<${T}, "ref">`}>` : ''}(function ${C}(props, ref) {\n${inner('\n      ref={ref}')}});`;
  const react = [...(o.react < 19 ? ['forwardRef', ...(o.ts ? ['type ComponentRef'] : [])] : []), ...(o.ts && o.passes ? [`type ${o.react >= 19 ? 'ComponentProps' : 'ComponentPropsWithoutRef'}`] : [])];
  return { tag: C, imports: { react, motion: ['motion', 'useReducedMotion', ...(o.ts ? ['type HTMLMotionProps'] : [])] }, body: `${head}\n${(o.ts ? konst : konst.replace(/ satisfies HTMLMotionProps<"div">/, '')).replace('HTMLMotionProps<"div">', T)}\n\n${body}` };
}
/** The same for what it does on hover or press. The engine writes a whole file for that: here it is made to fit into another one. */
export function motionActs(spec: Spec, name: string, tag: string, also: Also, o: { ts: boolean; react: number; when: Trigger; small?: boolean; taken: (name: string) => boolean; /** What keeps the place that can be clicked where it is finds it by this name. */ holds?: string | null; file?: string; /** What is inside it is pressed by itself. */ alone?: boolean }): MotionCode & { /** What moves it. */ keys: Key[] } {
  const small = (s: string) => s[0].toLowerCase() + s.slice(1), NAMES = ['moves', 'acts', 'both', 'there', 'still', 'exact', 'inside'], base = pascal(name); let C = base, n = 2; while (o.taken(`${C}Motion`) || NAMES.some(q => o.taken(`${small(C)}${pascal(q)}`))) C = `${base}${n++}`;
  const all = motionBoth(spec, C, undefined, null, o.when, also, !!o.holds).replace(whoIs(C), `The ${name.toLowerCase()}`), take = (from: string) => (new RegExp(`^import \\{ (.*) \\} from "${from}";$`, 'm').exec(all)?.[1].split(', ') ?? []), T = `HTMLMotionProps<"${tag}">`;
  let body = all.replace(/^import .*\n/gm, '').replace(/HTMLMotionProps<"div">/g, T).replace(/motion\.div/g, `motion.${tag}`).split('\n').map(l => (l.trim().startsWith('//') ? l : l.replace(/(?<![.\w"])(moves|acts|both|there|still|exact)\b(?!:)|(?<=\.\.\.)(there|still)\b/g, q => `${small(C)}${pascal(q)}`))).join('\n').replace(/^export function/m, 'function').trim();
  if (o.small) { const had = /style=\{\{ .* \}\}/.exec(body)?.[0], style = anchored(had, true)!; body = had ? body.replace(had, () => style) : body.replace(/(\n *)\{\.\.\.props\}/, `$1{...props}$1${style}`) }
  const keys = PARTS.filter(k => body.includes(`var(${VARS[k]![0]})`));
  if (o.holds) body = body.replace('// The transform is written out below, so its parts come in the same order as in the preview. Motion animates each part.', `// The transform is written out below. What is next to this file in ${o.file} reads the same parts, and keeps the place that can be clicked where it is.`).replace(/(\n *)\{\.\.\.props\}/, `$1data-steady="${o.holds}"$1{...props}`);
  if (o.alone && /onPointerDown/.test(body)) body = body.replace(/^((?:const \w+ = forwardRef|function \w+Motion\())/m, `// A link or a button inside it is pressed by itself.\nconst ${small(C)}Inside = (e${o.ts ? ': { target: EventTarget; currentTarget: Element }' : ''}) => {\n  const at = (e.target${o.ts ? ' as Element' : ''}).closest("${INSIDE}");\n  return !!at && at !== e.currentTarget && e.currentTarget.contains(at);\n};\n\n$1`).replace('e.button === 0 && press(true)', `e.button === 0 && !${small(C)}Inside(e) && press(true)`).replace('(e.key === "Enter" || e.key === " ") && press(true)', `(e.key === "Enter" || e.key === " ") && !${small(C)}Inside(e) && press(true)`);
  if (o.react < 19) { body = body.replace(new RegExp(`function ${C}Motion\\(props: [^)]*\\) \\{`), `const ${C}Motion = forwardRef<ComponentRef<"${tag}">, Omit<${T}, "ref">>(function ${C}Motion(props, ref) {`).replace(/(\n *)\{\.\.\.props\}/, '$1{...props}$1ref={ref}').replace(/\}$/, '});') }
  if (!o.ts) body = body.replace(/ satisfies \w+/g, '').replace(/<string \| Record<string, any>>|: Record<string, any>|: keyof typeof \w+|: string\[\]|: \{ mouse\?: boolean; focus\?: boolean \}|: boolean|: unknown|<ComponentRef<"\w+">, Omit<HTMLMotionProps<"\w+">, "ref">>/g, '').replace(`(props: ${T})`, '(props)');
  const types = (q: string[]) => (o.ts ? q : q.filter(w => !w.startsWith('type '))); return { tag: `${C}Motion`, body, keys, imports: { motion: types(take('motion/react')), react: types([...(o.react < 19 ? ['forwardRef', 'type ComponentRef'] : []), ...take('react')]) } };
}
const whoIs = (name: string) => new RegExp(`(?<=^// (?:While the mouse is on it: |While it is pressed: )?)The ${name.toLowerCase()}\\b`, 'gm');
export { kebab, pascal };
