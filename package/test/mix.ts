// Fifteen mixes of effects, given out by number before anything is tried, so that nobody picks what happens to work.
import type { Page } from 'playwright'; import { specOf } from '../src/server/ask.ts'; import { used } from '../src/server/groups.ts'; import { apart, compare, preview, type Feel, type Felt } from './feel.ts'; import { wait, type hand } from './hand.ts';
type H = ReturnType<typeof hand>; type Mix = { what: string; /** Plays when it appears. */ load?: boolean; by?: 'hover' | 'press'; view?: boolean; make: (h: H) => Promise<void> };
const some = (...names: string[]) => async (h: H) => { for (const n of names) await h.add(n) };
export const MIXES: Mix[] = [
  { what: 'fade and size', load: true, make: some('Fade in', 'Size') },
  { what: 'blur and shadow', load: true, make: some('Blur', 'Shadow') },
  { what: 'moves in, and answers the mouse', load: true, by: 'hover', make: some('Fade in', 'Hover or press') },
  { what: 'tilt and fade', load: true, make: some('Tilt', 'Fade in') },
  { what: 'the style Drop', load: true, make: some('Drop') },
  { what: 'only on hover: angle and shadow', by: 'hover', make: some('Stay in place', 'Hover or press', 'Angle', 'Shadow') },
  { what: 'reveal', load: true, make: some('Reveal') },
  { what: 'stretch, skew and bounce', load: true, make: some('Stretch', 'Skew', 'Bounce') },
  { what: 'a color and a fade', load: true, make: some('Color', 'Fade in') },
  { what: 'the style Swing', load: true, make: some('Swing') },
  { what: 'a delay, twice, back and forth', load: true, make: async h => { await some('Fade in', 'Delay', 'Repeat')(h); await h.choose('Repeat', 'A few times', 'Back and forth') } },
  { what: 'only on press', by: 'press', make: async h => { await some('Stay in place', 'Hover or press')(h); await h.choose('Hover', 'On press') } },
  { what: 'the style Spin in, with a pivot', load: true, make: some('Spin in', 'Pivot') },
  { what: 'when it scrolls into view: fade and blur', view: true, make: async h => { await some('Stay in place', 'Fade in', 'Blur', 'When it plays')(h); await h.choose('When it plays', 'In view') } },
  { what: 'angle and corners', load: true, make: some('Angle', 'Corners') },
];
export const mixOf = (id: number) => MIXES[id % MIXES.length];
/** Only what the animation changes is looked at: the project may do something of its own to the rest at the same time. */
export function parts(s: NonNullable<ReturnType<typeof specOf>>): string[] { const k = used(s) as string[], is = (...all: string[]) => k.some(q => all.includes(q)); return [...(is('x', 'y', 'scale', 'rotate', 'scaleX', 'scaleY', 'rotateX', 'rotateY', 'skewX', 'skewY') ? ['place'] : []), ...(is('opacity') ? ['opacity'] : []), ...(is('blur') ? ['blur'] : []), ...(is('radius') ? ['corners'] : []), ...(is('color') ? [s.paint === 'color' ? 'text' : 'background'] : []), ...(is('shadow') ? ['shadow'] : []), ...(is('reveal') ? ['reveal'] : [])] }
export const feel = (p: Page, sel: string, i: number) => p.locator(sel).nth(i).evaluate(e => (window as any).__feel(e)) as Promise<Feel>, record = (p: Page, sel: string, i: number) => p.evaluate(([s, i]) => (window as any).__record(s, i), [sel, i] as const), felt = (p: Page) => p.evaluate(() => (window as any).__felt as Felt | undefined);
export type Seen2 = [most: number, what: string, changed: number, frames: number];
/** What was seen while it appeared. `css` says how far it is by itself, Motion doesn't. */
export async function judged(p: Page, sel: string, i: number, seen: Felt, raw: unknown, rest: Feel, css: boolean, /** Right after saving: for a moment the preview can still be there. */ live = false): Promise<Seen2> {
  const spec = specOf(raw)!, only = parts(spec), away = seen.map(q => apart(q.f, rest, only)[0] > 0.5), held = await preview(p, sel, i, spec, rest), own = css ? (n: string) => !n.startsWith('--') && /-enter(-\d+)?-(?!fades)/.test(n) : undefined;
  // Every moment it sets off from rest. Right after saving, the first one can still be the preview, so there the one that fits counts, if it was watched for as long.
  const starts = css ? [0] : [Math.max(0, away.indexOf(true) - 1), ...(live ? away.flatMap((a, i) => (a && i > 3 && !away[i - 1] && !away[i - 2] && !away[i - 3] ? [i - 1] : [])) : [])], all = starts.map(n => ({ from: seen.slice(n), v: compare(seen.slice(n), held, rest, own, only) })), long = Math.max(...all.map(q => q.v.n)), { from, v } = all.filter(q => q.v.n >= long * 0.9).sort((a, b) => a.v.most - b.v.most)[0]; void from; return [+v.most.toFixed(2), v.what, Math.round(v.changed), v.n];
}
/** Points at it or presses it, and lets go. A button or a field inside it is pressed by itself, so that isn't where it is pressed. Such a movement is short: when the computer draws too few frames of it to judge, it is done again, up to four times, and every frame of every time has to fit. */
export async function answered(...q: Parameters<typeof once>) {
  const all = [await once(...q)], sum = (v: Seen2[]): Seen2 => { const worst = v.reduce((a, b) => (b[0] > a[0] ? b : a)); return [worst[0], worst[1], Math.min(...v.map(w => w[2])), v.reduce((n, w) => n + w[3], 0)] }, now = () => ({ on: sum(all.map(r => r.on)), off: sum(all.map(r => r.off)), back: Math.max(...all.map(r => r.back)) });
  while (all.length < 4 && Math.min(now().on[3], now().off[3]) <= 5) { await wait(600); all.push(await once(...q)) } return now();
}
async function once(p: Page, sel: string, i: number, acts: any, by: 'hover' | 'press', css: boolean): Promise<{ on: Seen2; off: Seen2; back: number }> {
  const a = by === 'press' && acts.also?.by === 'hover' ? acts.also.press : acts.also, l = p.locator(sel).nth(i), box = (await l.boundingBox())!, at = (by === 'press' && await l.evaluate((e, sel) => { const r = e.getBoundingClientRect(), free = (x: number, y: number) => { const t = document.elementFromPoint(x, y); return !!t && e.contains(t) && (t.closest(sel) === null || t.closest(sel)!.contains(e)) }, x = r.left + r.width / 2, y = r.top + r.height / 2; if (free(x, y)) return null; for (let v = r.top + 6; v < r.bottom; v += 6) if (free(x, v)) return { x, y: v }; return null }, 'a, button, input, select, textarea, label, summary')) || { x: box.x + box.width / 2, y: box.y + box.height / 2 }, on = specOf(a.on)!, only = parts(on); await p.mouse.move(2, 300); await wait(700); const calm = await feel(p, sel, i); if (by === 'press') { await p.mouse.move(at.x, at.y); await wait(900) }
  const base = await feel(p, sel, i), own = css ? () => true : undefined, short = (v: ReturnType<typeof compare>): Seen2 => [+v.most.toFixed(2), v.what, Math.round(v.changed), v.n]; await record(p, sel, i); await wait(60); if (by === 'hover') await p.mouse.move(at.x, at.y, { steps: 2 }); else await p.mouse.down(); await wait(1300); const went = (await felt(p))!, first = compare(went, await preview(p, sel, i, on, base), base, own, only), there = went.at(-1)!.f;
  await record(p, sel, i); await wait(60); if (by === 'hover') await p.mouse.move(2, 300); else await p.mouse.up(); await wait(1300); const second = compare((await felt(p))!, await preview(p, sel, i, specOf(a.off)!, base), there, own, only); if (by === 'press') await p.mouse.move(2, 300); await wait(700); return { on: short(first), off: short(second), back: +apart(await feel(p, sel, i), calm, only)[0].toFixed(2) };
}
/** `least`: an entrance goes a long way, an answer to the mouse may only grow a little. */
export const good = (v: Seen2 | null, css: boolean, least = 2) => !v || (v[0] <= (css ? 1 : 1.5) && v[2] > least && v[3] > 5);
