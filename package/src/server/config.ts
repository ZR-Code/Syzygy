// Finds the list of plugins in a Vite config and puts Syzygy in front of it. When the config is written in another way, it says so instead.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { File } from '@babel/types';
import { importsOf, nameOf, read, walk, type Node } from './ast.ts';
import { apply, type Edit } from './edit.ts';

export const /** The order Vite looks in. */ NAMES = ['js', 'mjs', 'ts', 'cjs', 'mts', 'cts'].map(e => `vite.config.${e}`), LINE = "import syzygy from 'syzygy-motion';";
export type Setup = { file: string; before: string; after: string; why?: undefined } | { file?: undefined; why: string; /** Is it there already? */ done?: boolean };

/** Every object that the config can be. */
function configs(ast: File): Node[] {
  const made = new Map<string, Node>(); walk(ast.program, n => { if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) made.set(n.id.name, n.init as Node); if (n.type === 'FunctionDeclaration' && n.id) made.set(n.id.name, n) });
  const open = (n: Node | null | undefined, deep = 0): Node[] => {
    if (!n || deep > 8) return []; const next = (q: Node | null | undefined) => open(q, deep + 1);
    switch (n.type) {
      case 'ObjectExpression': return [n]; case 'Identifier': return next(made.get(n.name));
      case 'CallExpression': return nameOf(n.callee as Node) === 'defineConfig' ? next(n.arguments[0] as Node) : [];
      case 'TSAsExpression': case 'TSSatisfiesExpression': case 'ParenthesizedExpression': return next(n.expression as Node);
      case 'ArrowFunctionExpression': case 'FunctionExpression': case 'FunctionDeclaration': { if (n.body.type !== 'BlockStatement') return next(n.body as Node); const all: Node[] = []; walk(n.body, (q, up) => { if (q.type === 'ReturnStatement' && !up.some(p => /Function/.test(p.type))) all.push(...next(q.argument as Node)) }); return all }
      case 'ConditionalExpression': return [...next(n.consequent as Node), ...next(n.alternate as Node)];
      default: return [];
    }
  };
  const out = ast.program.body.find(n => n.type === 'ExportDefaultDeclaration'); return out ? open(out.declaration as Node) : [];
}

/** `[a, b && c].filter(Boolean)` is a list too. */
const bareList = (n: Node): Node => (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression' ? bareList(n.expression as Node) : n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed && /^(filter|flat)$/.test(nameOf(n.callee.property as Node)) ? bareList(n.callee.object as Node) : n);

export function setup(root: string): Setup {
  const name = NAMES.find(n => existsSync(path.join(root, n))); if (!name) return { why: 'There is no vite.config file here.' }; const file = path.join(root, name), before = readFileSync(file, 'utf8');
  let ast: File; try { ast = read(before, file.replace(/\.[mc](?=[jt]s$)/, '.')) } catch { return { why: `${name} can’t be read as code right now.` } }
  if ([...importsOf(ast).values()].some(i => i.from === 'syzygy-motion')) return { why: `Syzygy is in ${name} already.`, done: true };
  if (/\.c[jt]s$/.test(name) || !ast.program.body.some(n => n.type === 'ImportDeclaration' || n.type === 'ExportDefaultDeclaration')) return { why: `${name} isn’t written as a module, so Syzygy doesn’t change it.` };
  if (importsOf(ast).has('syzygy')) return { why: `“syzygy” means something else in ${name} already.` };
  const all = configs(ast); if (all.length !== 1 || all[0].type !== 'ObjectExpression') return { why: all.length ? `${name} returns more than one configuration.` : `${name} is written in a way Syzygy doesn’t know.` };
  const list = all[0].properties.flatMap(p => (p.type === 'ObjectProperty' && !p.computed && nameOf(p.key as Node) === 'plugins' ? [bareList(p.value as Node)] : []))[0]; if (!list || list.type !== 'ArrayExpression') return { why: `The list of plugins in ${name} is put together in a way Syzygy doesn’t know.` };
  const eol = before.includes('\r\n') ? '\r\n' : '\n', imports = ast.program.body.filter(n => n.type === 'ImportDeclaration'), last = imports.at(-1), q = last?.type === 'ImportDeclaration' ? before[last.source.start!] : "'", semi = !last || before[last.end! - 1] === ';', line = LINE.replace(/'/g, q).replace(/;$/, semi ? ';' : ''), first = list.elements[0] as Node | undefined, edits: Edit[] = [];
  if (last) { const at = last.end! + (/^[ \t]*(\/\/.*)?(?=\r?\n|$)/.exec(before.slice(last.end!))?.[0].length ?? 0); edits.push({ at, end: at, text: eol + line }) } else { const at = ast.program.body[0].start!; edits.push({ at, end: at, text: line + eol + eol }) }
  const lead = first ? before.slice(before.lastIndexOf('\n', first.start! - 1) + 1, first.start!) : ''; edits.push(first ? { at: first.start!, end: first.start!, text: /^[ \t]*$/.test(lead) ? `syzygy(),${eol}${lead}` : 'syzygy(), ' } : { at: list.start! + 1, end: list.start! + 1, text: 'syzygy()' });
  const after = apply(before, edits); try { read(after, file.replace(/\.[mc](?=[jt]s$)/, '.')) } catch { return { why: `The changed ${name} wouldn’t be valid code.` } } return { file, before, after };
}
