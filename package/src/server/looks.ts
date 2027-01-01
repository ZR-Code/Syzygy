// Adds one class name to an element, next to whatever is there. When it can't be sure that everything stays, it says why.
import type { Expression, File, JSXAttribute, JSXOpeningElement } from '@babel/types';
import { importsOf, nameOf, read, walk, type Found, type Node } from './ast.ts';
import type { Edit } from './edit.ts';

export type Resolve = (from: string) => Promise<{ file: string; code: string } | null>;
type Answer = { edits: Edit[]; why?: undefined } | { edits?: undefined; why: string };
const JOINERS: Record<string, string[]> = { clsx: ['default', 'clsx'], 'clsx/lite': ['default', 'clsx'], classnames: ['default'], 'tailwind-merge': ['twMerge', 'twJoin'], 'class-variance-authority': ['cx'], 'cva': ['cx'], cn: ['cn', 'clsx', 'twMerge', 'twJoin'] };
const isJoiner = (ast: File, name: string) => { const i = importsOf(ast).get(name); return !!i && !!JOINERS[i.from]?.includes(i.name) };

/** `names.filter(Boolean).join(' ')`, with or without `|| undefined` behind it. */
function glues(q: Node, rest: string): boolean {
  if (q.type === 'LogicalExpression' && q.operator !== '&&') return ((q.right.type === 'Identifier' && q.right.name === 'undefined') || (q.right.type === 'StringLiteral' && !q.right.value)) && glues(q.left as Node, rest);
  if (q.type !== 'CallExpression' || q.callee.type !== 'MemberExpression' || q.callee.computed || nameOf(q.callee.property as Node) !== 'join' || q.arguments[0]?.type !== 'StringLiteral' || q.arguments[0].value !== ' ') return false;
  const o = q.callee.object as Node, mine = (n: Node) => n.type === 'Identifier' && n.name === rest; if (mine(o)) return true; if (o.type !== 'CallExpression' || o.callee.type !== 'MemberExpression' || o.callee.computed || nameOf(o.callee.property as Node) !== 'filter' || !mine(o.callee.object as Node)) return false;
  const f = o.arguments[0]; if (f?.type === 'Identifier') return f.name === 'Boolean'; if (f?.type !== 'ArrowFunctionExpression' || f.params[0]?.type !== 'Identifier') return false; let b = f.body as Node; while (b.type === 'UnaryExpression' && b.operator === '!') b = b.argument as Node; return b.type === 'Identifier' && b.name === f.params[0].name;
}
/** Does this call put class names together, however many it gets? A helper of the project, such as `cn`, is looked up. */
async function joins(ast: File, callee: Node, resolve: Resolve): Promise<boolean> {
  if (callee.type !== 'Identifier') return false; if (isJoiner(ast, callee.name)) return true; const i = importsOf(ast).get(callee.name); if (!i) return helper(ast, callee.name); if (i.name === '*') return false;
  const there = await resolve(i.from); if (!there || there.file.includes('node_modules')) return false; let other: File; try { other = read(there.code, there.file) } catch { return false }
  for (const n of other.program.body) if (n.type === 'ExportNamedDeclaration' && n.source && n.specifiers.some(s => s.type === 'ExportSpecifier' && nameOf(s.exported) === i.name && JOINERS[n.source!.value]?.includes(nameOf(s.local)))) return true; // export { cn } from 'cn'
  return helper(other, i.name);
}
/** A function of the project that takes any number of class names and gives them back as one text. */
function helper(other: File, name: string): boolean {
  let ok = false;
  walk(other.program, (n, parents) => {
    const f = n.type === 'FunctionDeclaration' ? n : n.type === 'VariableDeclarator' && (n.init?.type === 'ArrowFunctionExpression' || n.init?.type === 'FunctionExpression') ? n.init : null; if (!f) return; const own = n.type === 'FunctionDeclaration' ? n.id?.name : n.type === 'VariableDeclarator' && n.id.type === 'Identifier' ? n.id.name : null, main = parents.at(-1)?.type === 'ExportDefaultDeclaration';
    if (name === 'default' ? !main : own !== name) return; const p = f.params[0], rest = f.params.length === 1 && p.type === 'RestElement' && p.argument.type === 'Identifier' ? p.argument.name : null; if (!rest) return;
    const body = f.body.type === 'BlockStatement' ? (f.body.body.length === 1 && f.body.body[0].type === 'ReturnStatement' ? f.body.body[0].argument : null) : f.body; const passes = (q: Node | null | undefined): boolean => !!q && q.type === 'CallExpression' && q.callee.type === 'Identifier' && isJoiner(other, q.callee.name) && q.arguments.length === 1 && ((q.arguments[0].type === 'SpreadElement' && q.arguments[0].argument.type === 'Identifier' && q.arguments[0].argument.name === rest) || (q.arguments[0].type === 'Identifier' && q.arguments[0].name === rest) || passes(q.arguments[0] as Node)); if (body && (passes(body) || glues(body as Node, rest))) ok = true;
  }); return ok;
}

/** Class names that are written out in the code. */
export function written(n: Node | null | undefined): string[] { const all: string[] = []; if (n) walk(n, q => { if (q.type === 'StringLiteral') all.push(...q.value.split(/\s+/)); if (q.type === 'TemplateElement') all.push(...(q.value.cooked ?? '').split(/\s+/)) }); return all.filter(Boolean) }

/** Where a passed-on object comes from, when it is the rest of the props: the names that were taken out, and what its type says. */
function restOf(code: string, ast: File, name: string, parents: Node[]): { taken: string[]; says: string } | 'props' | null {
  for (const f of [...parents].reverse()) {
    const patterns: { p: Node; type: Node | null }[] = []; if ('params' in f && Array.isArray(f.params)) for (const p of f.params as Node[]) patterns.push({ p: p.type === 'AssignmentPattern' ? p.left as Node : p, type: ('typeAnnotation' in p && p.typeAnnotation) || null });
    if ('params' in f && 'body' in f && (f.body as Node)?.type === 'BlockStatement') for (const s of (f.body as { body: Node[] }).body) if (s.type === 'VariableDeclaration') for (const d of s.declarations) if (d.init?.type === 'Identifier' && d.id.type === 'ObjectPattern') patterns.push({ p: d.id, type: patterns.find(q => q.p.type === 'Identifier' && q.p.name === (d.init as { name: string }).name)?.type ?? null });
    for (const { p, type } of patterns) {
      const says = () => { let t = type ? code.slice(type.start!, type.end!) : ''; /* forwardRef<Element, Props> and typed constants say it outside */ if (!t) { const i = parents.indexOf(f), call = parents[i - 1]; if (call?.type === 'CallExpression') t = code.slice(call.callee.end!, call.arguments[0]?.start ?? call.callee.end!) } for (const id of new Set(t.match(/\b[A-Z]\w+/g) ?? [])) walk(ast.program, n => { if ((n.type === 'TSInterfaceDeclaration' || n.type === 'TSTypeAliasDeclaration') && n.id.name === id) t += code.slice(n.start!, n.end!) }); return t };
      if (p.type === 'Identifier' && p.name === name) return { taken: [], says: says() };
      if (p.type === 'ObjectPattern') { const rest = p.properties.find(q => q.type === 'RestElement'); if (rest?.type === 'RestElement' && rest.argument.type === 'Identifier' && rest.argument.name === name) return { taken: p.properties.flatMap(q => (q.type === 'ObjectProperty' ? [nameOf(q.key as Node)] : [])), says: says() } }
    }
  } return null;
}
const LOOKS = /\b(HTMLAttributes|HTMLProps|ComponentProps(WithRef|WithoutRef)?|DetailedHTMLProps|SVGProps|\w+HTMLAttributes)\b|\bclassName\s*\??\s*:/;

export async function addClass(code: string, ast: File, { open, parents }: Found, cls: string, o: { ts: boolean; quote: string; eol: string; foreign: 'import' | 'styled' | null; resolve: Resolve }): Promise<Answer> {
  const q = o.quote, attrs = open.attributes, i = attrs.findLastIndex(a => a.type === 'JSXAttribute' && a.name.name === 'className'), own = i < 0 ? null : attrs[i] as JSXAttribute, spreads = attrs.slice(i + 1).flatMap(a => (a.type === 'JSXSpreadAttribute' ? [a] : []));
  const last = attrs.at(-1)!, risky: { text: string; says: string; plain: boolean }[] = [];
  for (const s of spreads) {
    let a = s.argument; while (a.type === 'TSAsExpression' || a.type === 'TSSatisfiesExpression' || a.type === 'TSNonNullExpression' || a.type === 'ParenthesizedExpression') a = a.expression; const text = code.slice(a.start!, a.end!); if (a.type === 'ObjectExpression' && a.properties.every(p => p.type === 'ObjectProperty' && !p.computed && nameOf(p.key as Node) !== 'className')) continue;
    const from = a.type === 'Identifier' ? restOf(code, ast, a.name, parents) : null; if (from && from !== 'props' && from.taken.includes('className')) continue; risky.push({ text, says: from && from !== 'props' ? from.says : '', plain: a.type === 'Identifier' });
  }
  if (risky.length) {
    const [r] = risky; if (own) return { why: `{...${r.text}} comes after className and could replace it, so it isn’t certain which class names this element ends up with.` };
    if (risky.length > 1 || !r.plain) return { why: `{...${r.text}} may bring its own class names, and adding one here could remove them.` };
    if (o.ts && !LOOKS.test(r.says)) return { why: `{...${r.text}} may bring its own class names, and its type doesn’t say whether it does.` };
    return { edits: [{ at: last.end!, end: last.end!, text: ` className={[${r.text}.className, ${q}${cls}${q}].filter(Boolean).join(${q} ${q})}` }] };
  }
  if (!own) { const first = attrs[0], at = first?.start ?? open.typeArguments?.end ?? open.name.end!, own2 = first && /^[ \t]*$/.test(code.slice(code.lastIndexOf('\n', at - 1) + 1, at)); return { edits: [first ? { at, end: at, text: `className="${cls}"${own2 ? o.eol + code.slice(code.lastIndexOf('\n', at - 1) + 1, at) : ' '}` } : { at, end: at, text: ` className="${cls}"` }] } }
  const v = own.value, into = (end: number, empty: boolean): Answer => ({ edits: [{ at: end - 1, end: end - 1, text: `${empty ? '' : ' '}${cls}` }] });
  if (!v) return { why: 'Its className has no value.' }; if (v.type === 'StringLiteral') return into(v.end!, !v.value.trim() || /\s$/.test(v.value)); if (v.type !== 'JSXExpressionContainer') return { why: 'Its className is written in a way Syzygy doesn’t know.' };
  let e = v.expression as Expression; if (e.type === 'StringLiteral') return into(e.end!, !e.value.trim() || /\s$/.test(e.value)); if (e.type === 'TemplateLiteral') return into(e.end!, /\s$/.test(e.quasis.at(-1)!.value.raw));
  if (e.type === 'CallExpression' && e.arguments.length && await joins(ast, e.callee as Node, o.resolve)) { const a = e.arguments.at(-1)!, line = code.slice(code.lastIndexOf('\n', a.start! - 1) + 1, a.start!); return { edits: [{ at: a.end!, end: a.end!, text: `,${/^[ \t]+$/.test(line) ? o.eol + line : ' '}${q}${cls}${q}` }] } }
  if (['ArrowFunctionExpression', 'FunctionExpression', 'ObjectExpression', 'ArrayExpression', 'SequenceExpression', 'JSXEmptyExpression'].includes(e.type)) return { why: 'Its class names come from a function, so a new one can’t simply be added.' };
  const module = e.type === 'MemberExpression' && e.object.type === 'Identifier' && /\.module\.\w+$/.test(importsOf(ast).get(e.object.name)?.from ?? '');
  if (o.foreign === 'import' && !module) return { why: 'Its class names are worked out while the page runs, and the package that draws it may expect more than text there.' };
  return { edits: module ? [{ at: e.start!, end: e.start!, text: '`${' }, { at: e.end!, end: e.end!, text: `} ${cls}\`` }] : [{ at: e.start!, end: e.start!, text: '[' }, { at: e.end!, end: e.end!, text: `, ${q}${cls}${q}].filter(Boolean).join(${q} ${q})` }] };
}
/** What React would do with `className={false}` or an empty text is the same as before. */
export const styleOf = (open: JSXOpeningElement) => open.attributes.find((a): a is JSXAttribute => a.type === 'JSXAttribute' && a.name.name === 'style');
