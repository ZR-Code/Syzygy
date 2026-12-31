// A hand and eyes for a page with Syzygy on it. Everything goes through what a person sees.
import { chromium, firefox, webkit, type Locator, type Page } from 'playwright'; import { spawn, execFileSync, type ChildProcess } from 'node:child_process'; import { createHash } from 'node:crypto'; import { readdirSync, readFileSync, statSync } from 'node:fs'; import path from 'node:path';
import { pose, whole } from '../../src/engine/play.ts';
export type P = { x: number; y: number }; export const wait = (ms: number) => new Promise(r => setTimeout(r, ms)), io = (u: number) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
export const engine = { chromium, firefox, webkit }[(process.env.BROWSER ?? 'chromium') as 'chromium'];
export const run = (cwd: string, cmd: string, ...args: string[]) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e8 });
/** Starts the project the way its owner would, and gives the address it says. */
export async function dev(cwd: string, args: string[] = [], env: Record<string, string> = {}): Promise<{ url: string; stop: () => void; said: () => string }> {
  const p: ChildProcess = spawn(path.join(cwd, 'node_modules/.bin/vite'), args, { cwd, env: { ...process.env, NO_COLOR: '1', BROWSER: 'none', ...env }, detached: true }); let out = ''; p.stdout!.on('data', d => { out += d }); p.stderr!.on('data', d => { out += d });
  for (let i = 0; i < 300; i++) { const m = /Local:\s+(https?:\/\/\S+)/.exec(out); if (m) return { url: m[1], said: () => out, stop: () => { try { process.kill(-p.pid!) } catch { /* it is gone */ } } }; if (p.exitCode !== null) break; await wait(100) } throw new Error(`It didn’t start:\n${out}`);
}
/** Every file of a project, by what is in it. */
export function state(root: string, skip = /^(node_modules|dist|build|\.git|\.vite|\.tanstack)$/): Map<string, string> { const all = new Map<string, string>(), go = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const at = path.join(d, e.name); if (e.isDirectory()) { if (!skip.test(e.name)) go(at) } else if (e.isFile() && !/\.(log|tsbuildinfo)$/.test(e.name)) all.set(path.relative(root, at), createHash('sha256').update(readFileSync(at)).digest('hex') + (statSync(at).mode & 0o777)) } }; go(root); return all }
export const changed = (a: Map<string, string>, b: Map<string, string>) => [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k)).sort();

export function hand(p: Page) {
  const button = (name: string | RegExp) => p.locator('syzygy-tool').getByRole('button', { name, exact: typeof name === 'string' }), says = async () => (await p.locator('syzygy-tool .now p').first().innerText().catch(() => '')).replace(/\n/g, ' ');
  const mid = async (l: Locator): Promise<P> => { const r = (await l.boundingBox())!; return { x: r.x + r.width / 2, y: r.y + r.height / 2 } };
  const drag = async (c: P, f: (u: number) => P, ms = 500) => { await p.mouse.move(c.x, c.y); await p.mouse.down(); const t0 = Date.now(); let u = 0; while (u < 1) { u = Math.min(1, (Date.now() - t0) / ms); const q = f(u); await p.mouse.move(c.x + q.x, c.y + q.y); await wait(6) } await p.mouse.up(); await wait(80) };
  /** What is chosen right now, by its frame. */
  const frame = async () => { const r = (await p.locator('syzygy-tool .frame').boundingBox())!; return { x: r.x, y: r.y, w: r.width, h: r.height } };
  /** Chooses exactly this element: a click on it, then what is around that if something inside it was hit. */
  const pick = async (l: Locator, at?: P) => {
    const want = await l.evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, n: (() => { let i = 0; for (let q: Element | null = e; q && q !== document.body; q = q.parentElement) i++; return i })() } }), c = at ?? { x: want.x + want.w / 2, y: want.y + want.h / 2 }; await p.mouse.move(c.x - 3, c.y); await p.mouse.move(c.x, c.y); await p.mouse.click(c.x, c.y); await p.locator('syzygy-tool .around').waitFor({ timeout: 3000 });
    const all = p.locator('syzygy-tool .around button'), n = await all.count(); if (n < want.n) throw new Error(`The click hit something else: ${await p.locator('syzygy-tool .around').innerText()}`); await all.nth(want.n - 1).click(); await wait(60);
  };
  const samples: { spec: any } = { spec: null }; p.on('request', r => { if (r.url().endsWith('/__syzygy/plan')) samples.spec = r.postDataJSON() });
  /** From somewhere else into its place. */
  const act = async (l: Locator, from: P, ms = 600) => {
    const grab = async () => { const f = await frame(), v = p.viewportSize()!; return { x: Math.min(v.width - 4, Math.max(4, f.x + f.w / 2)), y: Math.min(v.height - 4, Math.max(4, f.y + Math.min(f.h / 2, 40))) } }; void l;
    let c = await grab(); await drag(c, u => ({ x: from.x * io(u), y: from.y * io(u) }), 300); await button('Next').click(); await wait(60); c = await grab(); await drag(c, u => ({ x: -from.x * io(u), y: -from.y * io(u) }), ms); await button('Save to my code').waitFor({ timeout: 3000 });
  };
  /** Presses “Save to my code” and says what comes up. */
  const look = async (first = 'Save to my code') => { await button(first).click(); await p.locator('syzygy-tool').getByText('Looking at your code').waitFor({ state: 'detached' }); await p.locator('syzygy-tool :is(.plan, .no)').or(p.locator('syzygy-tool [role=alert]')).first().waitFor({ timeout: 20000 }); const no = p.locator('syzygy-tool .no p'); return (await no.count()) ? { ok: false as const, why: (await no.innerText()).replace(/\n/g, ' ') } : { ok: true as const, files: await p.locator('syzygy-tool .plan .file').allInnerTexts(), tell: await p.locator('syzygy-tool :is(.tell, .many)').allInnerTexts(), text: await p.locator('syzygy-tool .plan .files').innerText() } };
  /** Adds an effect from the list of all of them, the way it is searched for. */
  const add = async (name: string) => { await button('See all effects').click(); await p.locator('syzygy-tool .add input').fill(name); const o = p.locator('syzygy-tool .add [role=option]').filter({ has: p.locator('b', { hasText: new RegExp(`^${name}$`) }) }).first(); await o.click(); await p.locator('syzygy-tool .add').waitFor({ state: 'detached' }); await p.mouse.move(2, 300); await wait(120); if (await button('Done').count()) await button('Done').click(); await wait(80) };
  /** In a control that is open: one of the choices. */
  const choose = (chip: string, ...names: string[]) => (async () => { await p.locator('syzygy-tool .chip').filter({ hasText: chip }).locator('button[aria-expanded]').first().click(); for (const n of names) await p.locator('syzygy-tool .formats').getByRole('radio', { name: n, exact: true }).click(); await button('Done').click() })();
  return { p, add, choose, button, says, mid, drag, frame, pick, act, look, samples, animate: () => button('Animate').click(), /** It says how many it is for when there are more. */ save: () => p.locator('syzygy-tool .plan .main.big').click(), said: () => p.locator('syzygy-tool .said span').innerText() };
}
/** Follows an element from the moment it is there, on every frame. In px from what is around it, which may move by itself or be scrolled. Put into the page before anything runs. */
export const WATCH = `window.__watch = (sel, i = 0) => { const q = window.__seen = []; const e = document.querySelectorAll(sel)[i]; window.__was = e; const go = t => { const n = document.querySelectorAll(sel)[i]; if (n) { const r = n.getBoundingClientRect(), o = n.parentElement.getBoundingClientRect(), a = n.getAnimations().find(a => a instanceof CSSAnimation && /-enter/.test(a.animationName)); q.push({ t: a && a.currentTime !== null ? +a.currentTime / 1000 : null, w: t / 1000, x: r.x - o.x, y: r.y - o.y, n: n === window.__was ? 0 : 1, left: n.offsetLeft === undefined ? 0 : n.offsetLeft - (n.offsetParent === n.parentElement.offsetParent ? n.parentElement.offsetLeft : 0), top: n.offsetTop === undefined ? 0 : n.offsetTop - (n.offsetParent === n.parentElement.offsetParent ? n.parentElement.offsetTop : 0) }) } window.__raf = requestAnimationFrame(go) }; cancelAnimationFrame(window.__raf); window.__raf = requestAnimationFrame(go) }`;
/** The browser says when a frame began, not when the script in it looked at the clock: half a frame. */
const HALF = 1 / 120;
export type Seen = { t: number | null; w: number; x: number; y: number; n: number; left?: number; top?: number }[];
/** How far off the page is from what the preview showed, in px, over the whole animation. A CSS animation says how far it is itself. For any other, the start that fits best is looked for. */
export function off(all: Seen, spec: any): { most: number; moved: number; n: number } {
  // The page around it may still be loading and push it elsewhere. That is the place it has without any movement, which is taken off (it comes in whole pixels, so small steps are left as they are).
  const last = all.at(-1), by = (a?: number, b?: number) => (a === undefined || b === undefined || Math.abs(b - a) < 3 ? 0 : b - a), seen = all.map(s => ({ ...s, x: s.x + by(s.left, last!.left), y: s.y + by(s.top, last!.top), left: undefined, top: undefined }));
  if (!seen.length) return { most: 1e9, moved: 0, n: 0 }; const rest = seen.at(-1)!, T = whole(spec), end = pose(spec, T), at = (s: Seen[number]) => ({ x: s.x - rest.x + end.x, y: s.y - rest.y + end.y }), far = (s: Seen[number], t: number) => { const q = pose(spec, Math.max(0, Math.min(T, t))), a = at(s); return Math.hypot(a.x - q.x, a.y - q.y) };
  const own = seen.filter(s => s.t !== null); let moved = 0; for (const s of seen) { const a = at(s); moved = Math.max(moved, Math.hypot(a.x, a.y)) } if (own.length) return { most: Math.max(...own.map(s => far(s, s.t!))), moved, n: own.length };
  if (seen.some(s => s.n === 0) && seen.some(s => s.n === 1)) return off(seen.filter(s => s.n === 1), spec); // Motion draws a new one, and before that the preview was still there
  const first = seen.findIndex(s => Math.hypot(at(s).x, at(s).y) > 1); if (first < 0) return { most: 1e9, moved: 0, n: 0 }; const part = seen.slice(first); let best = 1e9; for (let d = -0.1; d < 2; d += 0.0005) { let m = 0; for (const s of part) { { const t = s.w - part[0].w - d; m = Math.max(m, Math.min(far(s, t), far(s, t - HALF), far(s, t + HALF))) } if (m >= best) break } best = Math.min(best, m) } return { most: best, moved, n: part.filter(s => s.w - part[0].w < T).length };
}
