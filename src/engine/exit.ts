// The way out that matches a way in. It is the same performance backwards, and it can be changed like any other.
import { NORMAL, PROPS, type Loop, type Spec, type Take } from './types.ts';
import { first, pose, still, stop } from './play.ts';
import { understand, type Reading } from './understand.ts';
import type { Dot, Effects, End, LeadId, Start, Step } from './layers.ts';

/** What an exit is made from. Anything else stays as it is. */
export type Way = { take: Take | null; reading: Reading | null; lead: LeadId; start: Start; end: End; poses: Dot[]; steps: Step[]; fade: boolean; fadeIn: boolean; fadeOut: boolean; bounce: number | null; delay: number; loop: Loop | null };
const BACK = { smooth: 'smooth', soft: 'rush', rush: 'soft', bouncy: 'rush' } as const, looks = ({ x, y, ...q }: Partial<Start> & Effects) => q;

export function flip<T extends Way>(p: T): T {
  const g = p.take!.gain ?? 1, move = p.lead === 'move', on = { x: p.end.x ?? 0, y: p.end.y ?? 0 }, neg = (v: number) => -v + 0;
  // A performance that ends somewhere else than its normal place leaves from there.
  const last = p.take!.entrance || !move ? { x: 0, y: 0 } : (() => { const v = p.reading!.joined.clean, k = [v.x, v.y].map(t => (t.kind === 'keys' ? t.values[t.values.length - 1] : t.to)); return { x: k[0], y: k[1] } })();
  const take: Take = { ...p.take!, back: { bounce: p.bounce }, ...(move && (on.x || on.y) && { shift: { x: on.x / g, y: on.y / g } }) }, turn = (t: number) => Math.round((1 - t) * 1e6) / 1e6 || 0.001;
  return { ...p, take, reading: understand(take), bounce: null, delay: 0, loop: null, fade: p.fadeOut, fadeIn: false, fadeOut: p.fade || p.fadeIn,
    start: { ...looks(p.end), x: last.x + on.x, y: last.y + on.y } as Start, end: { ...looks(p.start), ...(move ? { x: neg(on.x), y: neg(on.y) } : { x: p.start.x, y: p.start.y }) } as End,
    poses: p.poses.filter(q => !q.beat).map(q => ({ ...q, t: turn(q.t) })).reverse(), steps: p.steps.map(q => ({ ...q, t: turn(q.t), ...(q.feel && { feel: BACK[q.feel] }) })).reverse() };
}

/** What the entrance leaves behind, such as another color, is still there while it goes. */
export function carry(enter: Spec, exit: Spec): Spec {
  const r = { ...exit }, p = pose(enter, stop(enter)); for (const k of PROPS) {
    if (!enter[k] || exit[k] || p[k] === NORMAL[k] || (k.startsWith('rotate') && p[k] % 360 === 0)) continue; let v = p[k];
    if (k === 'color') { const c = enter.palette![Math.round(v)]; r.palette = [c, c]; r.paint = enter.paint; v = 0 } if (k === 'shadow') r.cast = enter.cast; if (k === 'reveal') r.wipe = enter.wipe;
    r[k] = { delay: 0, duration: exit.duration, track: { kind: 'ease', from: v, to: v, ease: [0, 0, 1, 1] } };
  } return r;
}
/** Does this part only hold what was there? */
export const held = (s: Spec, k: (typeof PROPS)[number]) => !!s[k] && still(s[k].track) && first(s[k].track) !== NORMAL[k];
