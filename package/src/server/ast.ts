// Reads code without changing it. Everything that saves works on the places found here.
import { parse, type ParserPlugin } from '@babel/parser';
import type { File, JSXElement, JSXOpeningElement, Node } from '@babel/types';

export type { Node };
export type Found = { el: JSXElement; open: JSXOpeningElement; /** From the program down to the element. */ parents: Node[] };

export const isCode = (file: string) => /\.[jt]sx?$/.test(file) && !/\.d\.ts$/.test(file);
export function read(code: string, file: string): File {
  const ts = /\.tsx?$/.test(file), plugins: ParserPlugin[] = [...(ts ? ['typescript' as const] : []), ...(/\.ts$/.test(file) ? [] : ['jsx' as const]), 'decorators'];
  return parse(code, { sourceType: 'module', plugins, allowReturnOutsideFunction: true });
}

const SKIP = new Set(['loc', 'start', 'end', 'range', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'comments', 'errors', 'tokens']);
export function walk(node: Node, visit: (n: Node, parents: Node[]) => void, parents: Node[] = []) {
  visit(node, parents); const next = [...parents, node];
  for (const [k, v] of Object.entries(node)) {
    if (SKIP.has(k) || !v || typeof v !== 'object') continue;
    for (const c of Array.isArray(v) ? v : [v]) if (c && typeof c.type === 'string') walk(c as Node, visit, next);
  }
}
/** The element that begins exactly here. */
export function elementAt(ast: File, line: number, col: number): Found | null {
  let found: Found | null = null;
  walk(ast.program, (n, parents) => { const at = n.type === 'JSXElement' ? n.loc?.start : null; if (at && at.line === line && at.column === col) found = { el: n as JSXElement, open: (n as JSXElement).openingElement, parents } });
  return found;
}
export const nameOf = (n: Node): string => (n.type === 'JSXIdentifier' || n.type === 'Identifier' ? n.name : n.type === 'JSXMemberExpression' ? `${nameOf(n.object)}.${nameOf(n.property)}` : n.type === 'MemberExpression' ? `${nameOf(n.object)}.${nameOf(n.property as Node)}` : n.type === 'StringLiteral' ? n.value : '');
export const rootOf = (name: string) => name.split('.')[0];

export type Import = { from: string; name: string; type: boolean; node: Node };
/** Everything imported into a file, by the name it has there. `*` is the whole module. */
export function importsOf(ast: File): Map<string, Import> {
  const all = new Map<string, Import>();
  for (const n of ast.program.body) if (n.type === 'ImportDeclaration') for (const s of n.specifiers) {
    all.set(s.local.name, { from: n.source.value, name: s.type === 'ImportSpecifier' ? nameOf(s.imported) : s.type === 'ImportDefaultSpecifier' ? 'default' : '*', type: n.importKind === 'type' || (s.type === 'ImportSpecifier' && s.importKind === 'type'), node: n });
  }
  return all;
}
/** `@scope/name` of `@scope/name/part`. */
export const packageOf = (from: string) => from.split('/').slice(0, from[0] === '@' ? 2 : 1).join('/');

/** HTML that can be picked. Names that other renderers use for something else, such as `line` or `audio`, are left out. */
export const HTML = new Set('a abbr address article aside b blockquote button canvas caption cite code dd del details dialog div dl dt em embed fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr i iframe img input ins kbd label legend li main mark menu meter nav ol output p picture pre progress q s samp search section select small span strong sub summary sup svg table tbody td textarea tfoot th thead time tr u ul var video'.split(' '));
