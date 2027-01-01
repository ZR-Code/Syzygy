// Hover and press as plain CSS, without a script: the browser goes from one look to the other from wherever it is, and at rest nothing of it is left on the element.
import type { Spec, Track } from '../../../src/engine/types.ts';
import { first, last, settle, still, trackAt } from '../../../src/engine/play.ts';
import { weave, type Act, type Also, type Woven } from '../../../src/engine/both.ts';
import { describe } from '../../../src/engine/understand.ts';
import { cssEase, lineOf, list, ms, n, rests, rules, springCurve, write } from '../../../src/engine/export.ts';
import { firm } from './write.ts';
import { held, Mirror, type Hold } from './steady.ts';
import { groupOf, PROPERTY, type GroupId, type Key } from './groups.ts';

/** Any movement from one value to another, as a curve. Only as many points as it takes to stay within 0.15%. */
function curve(t: Track, from: number, to: number): string {
  const N = 400, v = Array.from({ length: N + 1 }, (_, i) => (trackAt(t, i / N, 1) - from) / (to - from)); v[0] = 0; v[N] = 1; const keep = new Set([0, N]);
  const go = (a: number, b: number) => { let w = 0, at = -1; for (let i = a + 1; i < b; i++) { const e = Math.abs(v[i] - (v[a] + ((v[b] - v[a]) * (i - a)) / (b - a))); if (e > w) { w = e; at = i } } if (w > 0.0015) { keep.add(at); go(a, at); go(at, b) } }; go(0, N);
  return `linear(${[...keep].sort((a, b) => a - b).map(i => (i === 0 ? '0' : i === N ? '1' : `${n(v[i], 4)} ${n((i / N) * 100, 2)}%`)).join(', ')})`;
}
/** The time and the way of one value. */
function pace(s: Spec, k: Key): string {
  const { track: t, delay, duration } = lineOf(s, k)!, T = t.kind === 'spring' ? settle(t.bounce, t.visual) : duration;
  return `${ms(T)} ${t.kind === 'spring' ? springCurve(t.bounce, t.visual, T) : t.kind === 'ease' ? cssEase(t.ease) : curve(t, first(t), last(t))}${delay ? ` ${ms(delay)}` : ''}`;
}
/** Comes back by itself, or never stops: that can't be a way from one look to another. */
const beats = (s: Spec, k: Key) => { const t = lineOf(s, k)!.track; return !still(t) && (!!s.loop || Math.abs(first(t) - last(t)) < 1e-9) };

/** What can be pressed by itself. */
export const INSIDE = 'a, button, input, select, textarea, label, summary';
/** Hover and press both change its size. CSS has two ways to do that, and they multiply, so each can have one. Gives back how large it is on hover. */
function apart(w: Woven, shaped: boolean): number | null {
  if (w.shared.join() !== 'scale' || shaped || [w.hover!, w.press!].some(a => a.keys.some(k => groupOf(a.on, k) === 'transform' || beats(a.on, k)))) return null; const turn = (s: Spec): Spec => { const { scale, ...rest } = s; return { ...rest, scaleX: scale!, scaleY: scale! } }, p = w.press!;
  const size = last(lineOf(w.hover!.on, 'scale')!.track); if (size < 0.05) return null; w.press = { on: turn(p.on), off: turn(p.off), keys: p.keys.flatMap((k): Key[] => (k === 'scale' ? ['scaleX', 'scaleY'] : [k])) }; return size;
}
const pressed = (w: Woven) => last(w.press!.on.scaleX!.track);

export type Answers = { ok: false; why: string } | { ok: true; css: string; /** It plays an animation, and stops at once when the mouse leaves. */ beats: boolean };
export function answersFor(enter: Spec, also: Also, name: string, cls: string, slides: string, bare: boolean, weight = 0, /** How the project moves it then: that makes room. */ makes: string[] = [], /** What keeps the place that can be clicked where it is. */ o: { hold: Hold | null; /** What is inside it is pressed by itself. */ alone: boolean; /** It has a transform of its own. */ shaped: boolean } = { hold: null, alone: false, shaped: false }): Answers {
  const w = weave(enter, null, also), grows = apart(w, o.shaped), no = (why: string): Answers => ({ ok: false, why }), acts = ([['hover', w.hover], ['press', w.press]] as const).filter((q): q is ['hover' | 'press', Act] => !!q[1]?.keys.length), at = firm(cls, 2, weight), taken = new Map<GroupId, 'hover' | 'press'>(), who = `The ${name.toLowerCase()}`; if (!acts.length) return no('It does nothing that can be seen yet.');
  let sets: Record<string, string[]> = {}; const more = (q: string, to?: string) => (mirror ? mirror.more(q, to) : q); let mirror: Mirror | null = null;
  const goes = new Map<GroupId, { by: 'hover' | 'press'; on: string; off: string }>(), beat: Record<string, string> = {}, frames: string[] = [];
  for (const [by, a] of acts) {
    const late = a.keys.filter(k => beats(a.on, k)), plain = a.keys.filter(k => !late.includes(k)); if (late.length && plain.length) return no('Part of it goes to another look and stays, and part of it comes back by itself. CSS alone can’t do both and let go of them properly.');
    for (const k of a.keys) { const g = groupOf(a.on, k); if (taken.get(g) && taken.get(g) !== by) return no(`The hover and the press both change its ${PROPERTY[g]}. CSS alone can’t give it from one to the other the way you saw it.`); taken.set(g, by) }
    if (late.length) {
      if (by === 'press') return no('On a press it plays something that comes back by itself. A click is shorter than that, and CSS would cut it off.'); if (!bare) return no('It comes in with an animation, and on hover it plays another one. In CSS the first would play again every time the mouse leaves.'); if (a.on.loop?.times && late.some(k => Math.abs(rests(lineOf(a.on, k)!, a.on) - first(lineOf(a.on, k)!.track)) > 1e-9)) return no('It repeats a few times and then stays somewhere else. CSS alone can’t let go of that properly.');
      const q = rules(a.on, `${cls}-${by}`, undefined, { add: false, fill: 'backwards', one: { translate: true, transform: true } }); beat[by] = list(q, q.adds.includes('add')); frames.push(...q.out); continue;
    }
    const looks = new Map<GroupId, Key[]>(); for (const k of plain) looks.set(groupOf(a.on, k), [...(looks.get(groupOf(a.on, k)) ?? []), k]); sets[by] = [];
    for (const [g, keys] of looks) {
      const on = new Set(keys.map(k => pace(a.on, k))), off = new Set(keys.map(k => pace(a.off, k))); if (on.size > 1 || off.size > 1) return no(g === 'translate' ? 'Sideways and up and down don’t go at the same pace here, and CSS alone has one pace for both. With “Clean” under the play bar they do.' : 'Two parts of it that are one thing in CSS don’t go at the same pace here.');
      goes.set(g, { by, on: [...on][0], off: [...off][0] }); const v = (k: Key) => { const l = lineOf(a.on, k)!; return write(a.on, k, last(l.track), true) };
      // Everything that is a transform goes into one, in the order of the preview.
      const all = g === 'transform' ? (['rotateX', 'rotateY', 'skewX', 'skewY', 'scaleX', 'scaleY'] as const).filter(k => keys.includes(k)) : []; const px = (k: 'x' | 'y') => { const l = lineOf(a.on, k)!, q = last(l.track); return q ? `${n(q)}px` : '0' };
      sets[by].push(`${PROPERTY[g]}: ${g === 'translate' ? `${px('x')} ${px('y')}` : g === 'rotate' ? `${v('rotate')}deg` : g === 'transform' ? `${all.some(k => /^rotate/.test(k)) ? 'perspective(600px) ' : ''}${all.map(k => `${k}(${v(k)}${k.startsWith('scale') ? '' : 'deg'})`).join(' ')}` : v(keys[0])};`);
    }
    if (a.on.origin && [...looks.keys()].some(g => g === 'scale' || g === 'rotate' || g === 'transform')) sets[by].push(`transform-origin: ${a.on.origin.map(q => `${n(q)}%`).join(' ')};`);
  }
  // A pivot only for the time it is hovered would let it jump, so it is there all the time.
  const pin = Object.values(sets).flat().find(q => q.startsWith('transform-origin')); for (const k in sets) sets[k] = sets[k].filter(q => !q.startsWith('transform-origin'));
  // The same once more, as values that what holds its place can read.
  const both = grows === null ? null : `transform: scaleX(${n(pressed(w) / grows, 4)}) scaleY(${n(pressed(w) / grows, 4)});`; if (o.hold) { mirror = new Mirror(cls, [...Object.values(sets).flat(), ...frames, both ?? ''].join('\n')); for (const k in sets) sets[k] = sets[k].map(q => more(q, '\n  ')) }
  const own = slides && !/^all 0s$/.test(slides) ? [slides] : [], move = (now: Record<string, boolean>) => goes.size ? `\n  transition: ${[...own, ...[...goes].flatMap(([g, q]) => [PROPERTY[g], ...(mirror?.of(g) ?? []).map(k => mirror!.name(k))].map(p => `${p} ${now[q.by] ? q.on : q.off}`))].join(',\n    ')};` : '', rule = (sel: string, now: Record<string, boolean>, by: string, pad = '') => `${pad}${sel} {${(sets[by] ?? []).map(q => `\n  ${q}`).join('')}${beat[by] ? `\n${beat[by]}` : move(now)}\n}`.replace(/\n/g, `\n${pad}`);
  const out: string[] = [], room = makes; /* first, so that what it does now comes after it */ if (room.length) out.push(`/* This takes the place of how it moved on hover or press before. */\n${at}:is(:hover, :focus, :active) { ${room.map(q => `${q}: none;`).join(' ')} }`); if (goes.size || pin) out.push(`${at} {${pin ? `\n  ${pin}` : ''}${move({})}\n}`);
  const over = `${at}:is(:hover, :focus-visible)`, has = (by: string) => acts.some(q => q[0] === by); if (has('hover')) out.push(`/* Touching it never counts as a hover. */\n@media (hover: hover) {\n${rule(over, { hover: true }, 'hover', '  ')}\n}`); if (has('press')) out.push(rule(`${at}:active${o.alone ? `:not(:has(:is(${INSIDE}):active))` : ''}`, { press: true, hover: has('hover') }, 'press'));
  if (both) out.push(`/* Its size on hover counts as well then, so here it takes a little more to get to the same size. */\n@media (hover: hover) {\n  ${over}:active${o.alone ? `:not(:has(:is(${INSIDE}):active))` : ''} {\n    ${more(both, '\n    ')}\n  }\n}`);
  if (o.hold && mirror) out.push(held(at, mirror.keys, mirror.name, o.hold).trimEnd());
  return { ok: true, beats: Object.keys(beat).length > 0, css: `/* ${acts.map(([by, a]) => `${by === 'hover' ? 'While the mouse is on it' : 'While it is pressed'}: ${describe(a.on, who)}`).join('\n   ')}\n   ${Object.keys(beat).length ? 'It stops when the mouse leaves.' : 'It goes back from wherever it is.'} */\n${out.join('\n\n')}\n${frames.length ? `\n${frames.map(f => more(f)).join('\n\n')}\n` : ''}${mirror ? `\n${mirror.types}\n` : ''}\n@media (prefers-reduced-motion: reduce) {\n  ${at}, ${at}:is(:hover, :focus-visible, :active) { ${Object.keys(beat).length ? 'animation: none; ' : ''}transition: ${own.length ? own.join(', ') : 'none'}; }\n}\n` };
}
