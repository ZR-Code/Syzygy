// While you develop, every element on the page carries the place in the code that drew it: file, line, column, and a
// fingerprint of the file as it was then. Nothing here looks inside React.
import { createHash } from 'node:crypto';
import type { File } from '@babel/types';
import MagicString from 'magic-string';
import { HTML, importsOf, nameOf, packageOf, read, rootOf, walk, type Node } from './ast.ts';

export const MARK = 'data-syzygy';
export const fingerprint = (code: string | Buffer) => createHash('sha256').update(code).digest('hex').slice(0, 12);
export type Place = { file: string; line: number; col: number; print: string };
export const say = (p: Place) => `${p.file}:${p.line}:${p.col}:${p.print}`;
export function hear(text: unknown): Place | null { const m = typeof text === 'string' && text.length < 1000 ? /^(.+):(\d+):(\d+):([\da-f]{12})$/.exec(text) : null; return m && { file: m[1], line: +m[2], col: +m[3], print: m[4] } }

/** Components from these don't end up as HTML, or look closely at the props they get. */
const OTHER = /^(react|react-dom|three|@react-three\/.*|react-konva|konva|@react-pdf\/.*|ink|react-native.*|recharts|@pixi\/.*|@remotion\/.*|remotion)$/;

/** Is this component made by a package? The project's own ones are followed to the HTML they draw instead. */
export function foreignOf(ast: File, isPackage: (name: string) => boolean): (name: string) => 'import' | 'styled' | null {
  const imports = importsOf(ast), made = new Map<string, Node[]>();
  walk(ast.program, n => { if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) made.set(n.id.name, [...(made.get(n.id.name) ?? []), n.init]) });
  const outside = (name: string) => { const i = imports.get(name); return !!i && !i.type && !/^[./]/.test(i.from) && isPackage(packageOf(i.from)) && !OTHER.test(packageOf(i.from)) };
  const kind = (n: Node, deep = 0): 'import' | 'styled' | 'html' | null => {
    if (deep > 6) return null; const next = (q: Node) => kind(q, deep + 1);
    switch (n.type) {
      case 'StringLiteral': return HTML.has(n.value) ? 'html' : null;
      case 'Identifier': return outside(n.name) ? 'import' : null;
      case 'MemberExpression': case 'CallExpression': case 'TaggedTemplateExpression': {
        const base = n.type === 'MemberExpression' ? n.object : n.type === 'CallExpression' ? n.callee : n.tag; const k = next(base as Node); return k && n.type === 'TaggedTemplateExpression' ? 'styled' : k; }
      case 'ConditionalExpression': case 'LogicalExpression': { const [a, b] = n.type === 'ConditionalExpression' ? [n.consequent, n.alternate] : [n.left, n.right]; const l = next(a), r = next(b), ok = l && r; return ok ? (l === 'html' ? r : l) : null }
      case 'TSAsExpression': case 'TSNonNullExpression': case 'TSSatisfiesExpression': case 'ParenthesizedExpression': return next(n.expression as Node);
      default: return null;
    }
  };
  return name => { const root = rootOf(name); if (outside(root)) return 'import'; const all = made.get(root); if (!all?.length) return null; const kinds = all.map(q => kind(q)); return kinds.every(k => k) ? (kinds.every(k => k === 'styled') ? 'styled' : 'import') : null };
}

/** Adds the place to every element. Null when there is nothing to add, or the file can't be read. */
export function tag(code: string, file: string, isPackage: (name: string) => boolean): { code: string; map: ReturnType<MagicString['generateMap']> } | null {
  if (!code.includes('<')) return null; let ast: File; try { ast = read(code, file) } catch { return null } // Vite shows the mistake itself
  const print = fingerprint(code), s = new MagicString(code), foreign = foreignOf(ast, isPackage); let any = false;
  walk(ast.program, n => {
    if (n.type !== 'JSXElement') return; const open = n.openingElement, name = nameOf(open.name); if (!name || !open.loc) return; let at: number;
    if (/^[a-z][^.]*$/.test(name)) { if (!HTML.has(name)) return; at = open.attributes.at(-1)?.end ?? open.typeArguments?.end ?? open.name.end! } // last, so nothing that is passed on replaces it
    else {
      const kind = foreign(name), looks = open.attributes.some(a => a.type === 'JSXSpreadAttribute' || a.name.name === 'className' || a.name.name === 'style'); if (!kind || (kind === 'import' && !looks)) return;
      at = open.attributes.at(-1)?.end ?? open.typeArguments?.end ?? open.name.end!;
    }
    any = true; s.appendLeft(at, ` ${MARK}="${say({ file, line: n.loc!.start.line, col: n.loc!.start.column, print }).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`);
  });
  return any ? { code: s.toString(), map: s.generateMap({ hires: true, source: file, includeContent: true }) } : null;
}
