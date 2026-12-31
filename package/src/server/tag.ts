// While you develop, every element on the page carries the place in the code that drew it: file, line, column, and a
// fingerprint of the file as it was then. Nothing here looks inside React.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import type { File } from '@babel/types';
import MagicString from 'magic-string';
import { HTML, importsOf, isCode, nameOf, packageOf, read, rootOf, walk, type Node } from './ast.ts';

export const MARK = 'data-syzygy';
export const fingerprint = (code: string | Buffer) => createHash('sha256').update(code).digest('hex').slice(0, 12);
export type Place = { file: string; line: number; col: number; print: string };
export const say = (p: Place) => `${p.file}:${p.line}:${p.col}:${p.print}`;
export function hear(text: unknown): Place | null { const m = typeof text === 'string' && text.length < 1000 ? /^(.+):(\d+):(\d+):([\da-f]{12})$/.exec(text) : null; return m && { file: m[1], line: +m[2], col: +m[3], print: m[4] } }

/** Components from these don't end up as HTML, or look closely at the props they get. */
const OTHER = /^(react|react-dom|three|@react-three\/.*|react-konva|konva|@react-pdf\/.*|ink|react-native.*|recharts|@pixi\/.*|@remotion\/.*|remotion)$/;

export type Kind = 'import' | 'styled';
/** These hand everything they get on to one HTML element, also without a class name. */
const KNOWN: Record<string, string[]> = { 'react-router-dom': ['Link', 'NavLink'], 'react-router': ['Link', 'NavLink'], '@tanstack/react-router': ['Link'], 'lucide-react': ['*'] };
export const passesOn = (ast: File, name: string) => { const i = importsOf(ast).get(name), k = i && KNOWN[i.from]; return !!k && (k.includes(i.name) || (k[0] === '*' && i.name !== '*')) };

/** Where an import leads: a file of this project, or null. */
export type Follow = (from: string, by: string) => Promise<string | null>;
const seen = new Map<string, { stamp: string; ast: File | null }>();
const astOf = (file: string) => { let stamp: string; try { const s = statSync(file); stamp = `${s.mtimeMs} ${s.size}` } catch { return null } const had = seen.get(file); if (had?.stamp === stamp) return had.ast; let ast: File | null = null; try { ast = read(readFileSync(file, 'utf8'), file) } catch { /* it can't be followed */ } if (seen.size > 3000) seen.clear(); seen.set(file, { stamp, ast }); return ast };
/** What the project's own files make out of a package's components and export, such as a file full of styled ones. By the name it has here. */
export async function nearby(ast: File, file: string, isPackage: (name: string) => boolean, follow: Follow, deep = 0): Promise<Map<string, Kind>> {
  const out = new Map<string, Kind>(); if (deep > 4) return out; const used = new Set<string>(); walk(ast.program, n => { if (n.type === 'JSXOpeningElement') used.add(nameOf(n.name)); if (n.type === 'Identifier') used.add(n.name) });
  for (const [name, i] of importsOf(ast)) {
    if (i.type || !/^[A-Z]/.test(name) || (!/^[./]/.test(i.from) && isPackage(packageOf(i.from)))) continue; const wants = i.name === '*' ? [...used].filter(u => u.startsWith(`${name}.`)).map(u => [u, u.slice(name.length + 1)]) : used.has(name) ? [[name, i.name]] : []; if (!wants.length) continue;
    const there = await follow(i.from, file); if (there) for (const [here, its] of wants) { const k = await exported(there, its, isPackage, follow, deep + 1); if (k) out.set(here, k) }
  } return out;
}
async function exported(file: string, name: string, isPackage: (name: string) => boolean, follow: Follow, deep: number): Promise<Kind | null> {
  const ast = deep > 5 || !isCode(file) ? null : astOf(file); if (!ast) return null; let own: string | null = null; const rest: string[] = [];
  for (const n of ast.program.body) {
    if (n.type === 'ExportNamedDeclaration') { if (n.declaration?.type === 'VariableDeclaration' && n.declaration.declarations.some(d => d.id.type === 'Identifier' && d.id.name === name)) own = name; for (const s of n.specifiers) if (s.type === 'ExportSpecifier' && nameOf(s.exported) === name) { if (!n.source) own = nameOf(s.local); else { const at = /^[./]/.test(n.source.value) || !isPackage(packageOf(n.source.value)) ? await follow(n.source.value, file) : null; return at ? exported(at, nameOf(s.local), isPackage, follow, deep + 1) : null } } }
    else if (n.type === 'ExportDefaultDeclaration' && name === 'default' && n.declaration.type === 'Identifier') own = n.declaration.name; else if (n.type === 'ExportAllDeclaration' && name !== 'default') rest.push(n.source.value);
  }
  if (own) return foreignOf(ast, isPackage, await nearby(ast, file, isPackage, follow, deep))(own);
  for (const from of rest) { const at = await follow(from, file), k = at && await exported(at, name, isPackage, follow, deep + 1); if (k) return k } return null;
}

/** Is this component made by a package? The project's own ones are followed to the HTML they draw instead. */
export function foreignOf(ast: File, isPackage: (name: string) => boolean, near = new Map<string, Kind>()): (name: string) => Kind | null {
  const imports = importsOf(ast), made = new Map<string, Node[]>();
  walk(ast.program, n => { if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) made.set(n.id.name, [...(made.get(n.id.name) ?? []), n.init]);
    if (n.type === 'VariableDeclarator' && n.id.type === 'ObjectPattern' && n.init) for (const p of n.id.properties) if (p.type === 'ObjectProperty' && p.value.type === 'Identifier') made.set(p.value.name, [...(made.get(p.value.name) ?? []), n.init]) }); // const { Footer } = Layout
  const outside = (name: string) => { const i = imports.get(name); return !!i && !i.type && !/^[./]/.test(i.from) && isPackage(packageOf(i.from)) && !OTHER.test(packageOf(i.from)) };
  const kind = (n: Node, deep = 0): 'import' | 'styled' | 'html' | null => {
    if (deep > 6) return null; const next = (q: Node) => kind(q, deep + 1);
    switch (n.type) {
      case 'StringLiteral': return HTML.has(n.value) ? 'html' : null;
      case 'Identifier': return near.get(n.name) ?? (outside(n.name) ? 'import' : null);
      case 'MemberExpression': case 'CallExpression': case 'TaggedTemplateExpression': {
        const base = n.type === 'MemberExpression' ? n.object : n.type === 'CallExpression' ? n.callee : n.tag; const k = next(base as Node); return k && n.type === 'TaggedTemplateExpression' ? 'styled' : k; }
      case 'ConditionalExpression': case 'LogicalExpression': { const [a, b] = n.type === 'ConditionalExpression' ? [n.consequent, n.alternate] : [n.left, n.right]; const l = next(a), r = next(b), ok = l && r; return ok ? (l === 'html' ? r : l) : null }
      case 'TSAsExpression': case 'TSNonNullExpression': case 'TSSatisfiesExpression': case 'ParenthesizedExpression': return next(n.expression as Node);
      default: return null;
    }
  };
  return name => { const root = rootOf(name), known = near.get(name); if (known) return known; if (outside(root)) return 'import'; const all = made.get(root); if (!all?.length) return null; const kinds = all.map(q => kind(q)); return kinds.every(k => k) ? (kinds.every(k => k === 'styled') ? 'styled' : 'import') : null };
}

/** Names for a tag that is only known while the page runs: `({ as: Tag = 'div' })` or `const Tag = href ? 'a' : 'button'`. Not those of components that are written or brought in here. */
export function tagsOf(ast: File): Set<string> {
  const all = new Set<string>(), not = new Set(importsOf(ast).keys()), big = (n: Node | null | undefined) => { const q = n?.type === 'AssignmentPattern' ? n.left as Node : n; if (q?.type === 'Identifier' && /^[A-Z]/.test(q.name)) all.add(q.name) };
  walk(ast.program, (n, parents) => {
    if ((n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') && n.id) not.add(n.id.name); const inside = parents.some(p => /Function|ClassMethod/.test(p.type));
    if (n.type === 'ObjectPattern' && (inside || /Function/.test(parents.at(-1)?.type ?? ''))) for (const p of n.properties) if (p.type === 'ObjectProperty') big(p.value as Node);
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) { if (inside && !/Function|Class|Call|TaggedTemplate/.test(n.init.type)) big(n.id); else not.add(n.id.name) }
  }); for (const n of not) all.delete(n); return all;
}

/** Adds the place to every element. Null when there is nothing to add, or the file can't be read. */
export function tag(code: string, file: string, isPackage: (name: string) => boolean, near?: Map<string, Kind>): { code: string; map: ReturnType<MagicString['generateMap']> } | null {
  if (!code.includes('<')) return null; let ast: File; try { ast = read(code, file) } catch { return null } // Vite shows the mistake itself
  const print = fingerprint(code), s = new MagicString(code), foreign = foreignOf(ast, isPackage, near), tags = tagsOf(ast); let any = false;
  walk(ast.program, n => {
    if (n.type !== 'JSXElement') return; const open = n.openingElement, name = nameOf(open.name); if (!name || !open.loc) return; let at: number;
    if (/^[a-z][^.]*$/.test(name)) { if (!HTML.has(name)) return; at = open.attributes.at(-1)?.end ?? open.typeArguments?.end ?? open.name.end! } // last, so nothing that is passed on replaces it
    else {
      const kind = foreign(name), looks = open.attributes.some(a => a.type === 'JSXSpreadAttribute' || a.name.name === 'className' || a.name.name === 'style') || passesOn(ast, name); at = open.attributes.at(-1)?.end ?? open.typeArguments?.end ?? open.name.end!;
      if (!kind && looks && tags.has(name)) { any = true; s.appendLeft(at, ` {...(typeof ${name} === 'string' ? { '${MARK}': ${JSON.stringify(say({ file, line: n.loc!.start.line, col: n.loc!.start.column, print }))} } : {})}`); return } // only when it is HTML this time
      if (!kind || (kind === 'import' && !looks)) return;
    }
    any = true; s.appendLeft(at, ` ${MARK}="${say({ file, line: n.loc!.start.line, col: n.loc!.start.column, print }).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`);
  });
  return any ? { code: s.toString(), map: s.generateMap({ hires: true, source: file, includeContent: true }) } : null;
}
