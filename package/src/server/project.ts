// What kind of project this is, and which of its files may be changed.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

export const VITE = [7, 8], REACT = [18, 19];
type Pkg = { name?: string; version?: string; type?: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string>; peerDependencies?: Record<string, string>; optionalDependencies?: Record<string, string> };
export type Motion = { from: 'motion/react' | 'framer-motion'; version: string; /** Knows everything the code uses. */ able: boolean };
export type Project = { root: string; react: number; vite: number; motion: Motion | null; isPackage: (name: string) => boolean };

const json = (file: string): Pkg | null => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } };
const up = (from: string): string[] => { const all = [from]; for (let d = from; path.dirname(d) !== d;) all.push((d = path.dirname(d))); return all };
/** The folder with the nearest package.json. */
export const homeOf = (dir: string) => up(realpathSync(dir)).find(d => existsSync(path.join(d, 'package.json'))) ?? null;
/** The version that is really installed. */
export const installed = (root: string, name: string) => { for (const d of up(root)) { const p = json(path.join(d, 'node_modules', name, 'package.json')); if (p?.version) return p.version } return null };
const major = (v: string | null) => (v ? parseInt(v, 10) : 0), past = (v: string, min: [number, number]) => { const [a, b] = v.split('.').map(Number); return a > min[0] || (a === min[0] && b >= min[1]) };

/** Frameworks on top of Vite, or instead of it. They draw pages on a server, or serve them in their own way. */
const FRAMEWORKS: [string, string][] = [['next', 'Next.js'], ['@react-router/dev', 'React Router in framework mode'], ['@remix-run/dev', 'Remix'], ['@tanstack/react-start', 'TanStack Start'], ['astro', 'Astro'], ['gatsby', 'Gatsby'], ['vike', 'Vike'], ['vike-react', 'Vike'], ['waku', 'Waku'], ['@preact/preset-vite', 'Preact'], ['react-native', 'React Native'], ['react-scripts', 'Create React App']];

export function inspect(dir: string): { project: Project; why?: undefined } | { project?: undefined; why: string } {
  const root = homeOf(dir), pkg = root && json(path.join(root, 'package.json')); if (!root || !pkg) return { why: 'There is no package.json here.' };
  const deps = { ...pkg.peerDependencies, ...pkg.optionalDependencies, ...pkg.devDependencies, ...pkg.dependencies };
  for (const [name, title] of FRAMEWORKS) if (deps[name]) return { why: `This project uses ${title}. Syzygy works only with plain React and Vite projects for now.` };
  const react = installed(root, 'react'), vite = installed(root, 'vite'), list = (a: number[]) => a.join(' or ');
  if (!react && !deps.react) return { why: 'This isn’t a React project. Syzygy works only with React and Vite for now.' };
  if (!vite && !deps.vite) return { why: 'This project doesn’t use Vite. Syzygy works only with React and Vite for now.' };
  if (!react || !vite) return { why: 'React and Vite aren’t installed yet. Run your install command first, such as “npm install”.' };
  if (!REACT.includes(major(react))) return { why: `This project has React ${react}. Syzygy works with React ${list(REACT)}.` };
  if (!VITE.includes(major(vite))) return { why: `This project has Vite ${vite}. Syzygy works with Vite ${list(VITE)}.` };
  const own = deps.motion ? 'motion' : deps['framer-motion'] ? 'framer-motion' : null, has = own && installed(root, own), known = new Map<string, boolean>();
  return { project: { root, react: major(react), vite: major(vite), motion: own && has ? { from: own === 'motion' ? 'motion/react' : 'framer-motion', version: has, able: past(has, [12, 0]) } : null,
    isPackage: name => { let k = known.get(name); if (k === undefined) known.set(name, (k = !!deps[name] || !!installed(root, name))); return k } } };
}

const OUT = /^(node_modules|dist|build|out|output|coverage|generated|__generated__|gen|\..+)$/i, GENERATED = /@generated\b|\bDO NOT (EDIT|MODIFY)\b|\bauto-?generated\b/i;
/** The real file, or why it may not be changed. */
export function allowed(root: string, file: string, outDir?: string): { file: string; why?: undefined } | { file?: undefined; why: string } {
  const at = path.resolve(root, file); let real: string; try { real = realpathSync(at) } catch { return { why: 'That file isn’t there any more.' } }
  const way = path.relative(root, real), parts = way.split(path.sep); if (parts.includes('node_modules')) return { why: 'This part of the page comes from an installed package, and its files must not be changed.' };
  if (!way || way.startsWith('..') || path.isAbsolute(way)) return { why: `${file} is outside this project’s folder.` };
  if (real !== at) return { why: `${file} is a link to another file.` };
  if (parts.slice(0, -1).some(p => OUT.test(p)) || (outDir && !path.relative(outDir, real).startsWith('..'))) return { why: `${file} is in a folder for generated files, so a change there would be overwritten.` };
  if (GENERATED.test(readFileSync(real, 'utf8').slice(0, 600))) return { why: `${file} says it is generated, so a change there would be overwritten.` };
  try { execFileSync('git', ['check-ignore', '-q', '--', real], { cwd: root, stdio: 'ignore', timeout: 3000 }); return { why: `${file} is ignored by Git, so it is probably generated.` } } catch { /* it isn't ignored, or there is no Git */ }
  return { file: real };
}

/** The project's own source files, for counting where something is used and for names that are taken. */
export function sources(root: string, outDir?: string): { file: string; text: string }[] {
  const all: { file: string; text: string }[] = [], go = (dir: string, deep: number) => {
    if (deep > 12 || dir === outDir) return; for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (all.length >= 8000) return; const at = path.join(dir, e.name); if (e.isDirectory()) { if (!OUT.test(e.name)) go(at, deep + 1) } else if (e.isFile() && /\.([jt]sx?|css|scss|sass|less|html)$/.test(e.name)) try { all.push({ file: at, text: readFileSync(at, 'utf8') }) } catch { /* unreadable ones can't use anything */ }
    } }; go(root, 0); return all;
}
