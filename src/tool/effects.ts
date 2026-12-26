// Everything that can be added in Adjust, in plain words. The list, the chips and the search all read from here.
import type { Effects, LayerId } from '../engine/layers.ts';

export type FxId = 'size' | 'angle' | 'stretch' | 'skew' | 'tilt' | 'pivot' | 'opacity' | 'shadow' | 'reveal' | 'blur' | 'corners' | 'color' | 'fadeIn' | 'fadeOut' | 'duration' | 'delay' | 'repeat' | 'bounce' | 'exit' | 'strength' | 'group' | 'solo' | 'stay' | 'code' | 'wrong' | 'saved' | 'over' | 'pop' | 'wobble' | 'shaking' | StyleId | 'when' | 'text' | 'keep' | 'also' | 'arrive' | 'hover' | 'press';
/** Ready-made styles. Each is a few of the effects below, on top of what was performed. */
export type StyleId = 'drop' | 'swing' | 'flip' | 'spin' | 'squash' | 'shake' | 'pulse' | 'glide'; export const STYLES: StyleId[] = ['drop', 'swing', 'flip', 'spin', 'squash', 'shake', 'pulse', 'glide'];
/** Always in sight in Adjust. */
export const TILES: FxId[] = ['also', 'bounce', 'fadeIn', 'pop', 'wobble', 'color'];
/** A saved animation in the list, by its name. */
export type Use = `use:${string}`; export type Row = Omit<Item, 'id'> & { id: FxId | Use };
export type Key = LayerId | keyof Effects;
/** One value of an effect: its name, how it is shown, what the slider covers, and what it is when it has just been added. */
export type Knob = { key: Key; name: string; unit: '%' | '°' | 'px'; min: number; max: number; preset: number };
export type Item = { id: FxId; name: string; what: string; words: string; knobs?: Knob[]; /** Nothing to set: it is there or it isn't. */ plain?: boolean; /** Dragging the element changes it while it is open. */ drag?: boolean };
export const SECTIONS: [string, Item[]][] = [
  ['Styles', [
    { id: 'drop', name: 'Drop', what: 'Speeds up as it falls, and squashes when it lands. Changes the pace', words: 'fall gravity land heavy thud', plain: true },
    { id: 'swing', name: 'Swing', what: 'Hangs from its top edge and sways until it’s still', words: 'pendulum sway hang rotate sign', plain: true },
    { id: 'flip', name: 'Flip', what: 'Turns over in 3D on its way', words: '3d turn over rotatey card tilt', plain: true },
    { id: 'spin', name: 'Spin in', what: 'Turns once all the way round while it grows', words: 'rotate rotation twirl whirl roll', plain: true },
    { id: 'squash', name: 'Squash and stretch', what: 'Stretches along its way and squashes when it lands', words: 'cartoon jelly rubber elastic squish', plain: true },
    { id: 'shake', name: 'Shake', what: 'Quickly from side to side, like a no', words: 'error wrong rattle vibrate wiggle attention', plain: true },
    { id: 'pulse', name: 'Pulse', what: 'Beats twice, like a heart', words: 'heartbeat beat throb scale attention', plain: true },
    { id: 'glide', name: 'Glide', what: 'Settles slowly and softly. Takes a little longer', words: 'smooth ease soft slow float drift calm', plain: true },
  ]],
  ['Shape', [
    { id: 'pop', name: 'Pop', what: 'Grows for a moment and comes back', words: 'pulse beat bump scale size attention', plain: true },
    { id: 'wobble', name: 'Wobble', what: 'Rocks from side to side and settles', words: 'shake wiggle jiggle rotate angle attention', plain: true },
    { id: 'tilt', name: 'Tilt', what: 'Turns away from you in 3D', words: '3d rotatex rotatey perspective flip depth card', drag: true, knobs: [{ key: 'rotateX', name: 'Forward and back', unit: '°', min: -90, max: 90, preset: 50 }, { key: 'rotateY', name: 'Side to side', unit: '°', min: -90, max: 90, preset: 0 }] },
    { id: 'size', name: 'Size', what: 'Grows or shrinks', words: 'scale zoom bigger smaller', knobs: [{ key: 'scale', name: 'Size', unit: '%', min: 0, max: 2, preset: 0.6 }] },
    { id: 'angle', name: 'Angle', what: 'Turns, like a wheel', words: 'rotate rotation spin turn', knobs: [{ key: 'rotate', name: 'Angle', unit: '°', min: -180, max: 180, preset: -20 }] },
    { id: 'stretch', name: 'Stretch', what: 'Wider or taller on its own', words: 'scale width height squash squeeze', knobs: [{ key: 'scaleX', name: 'Width', unit: '%', min: 0, max: 2, preset: 1.3 }, { key: 'scaleY', name: 'Height', unit: '%', min: 0, max: 2, preset: 0.7 }] },
    { id: 'skew', name: 'Skew', what: 'Leans to one side', words: 'shear slant italic', drag: true, knobs: [{ key: 'skewX', name: 'Sideways', unit: '°', min: -45, max: 45, preset: -20 }, { key: 'skewY', name: 'Up and down', unit: '°', min: -45, max: 45, preset: 0 }] },
    { id: 'pivot', name: 'Pivot', what: 'The point it grows and turns around', words: 'origin anchor center corner hinge' },
    { id: 'strength', name: 'Strength', what: 'All of it subtler or stronger', words: 'intensity amount scale more less calm softer bigger distance' },
    { id: 'stay', name: 'Stay in place', what: 'Everything but the movement', words: 'mute movement off path', plain: true },
  ]],
  ['Timing', [
    { id: 'when', name: 'When it plays', what: 'Change what starts it: hover, press, scroll, open', words: 'trigger event start click tap mouse over load page view visible appear dialog toggle interaction' },
    { id: 'also', name: 'Hover or press', what: 'Something more once it’s there. It can have both', words: 'trigger event mouse over click tap interaction lift squash second' },
    { id: 'arrive', name: 'Entrance', what: 'Arrives first, then keeps doing this', words: 'enter appear intro load in fade first', plain: true },
    { id: 'duration', name: 'Duration', what: 'How long it takes, exactly', words: 'speed time faster slower length ms seconds' },
    { id: 'bounce', name: 'Bounce', what: 'Springs back a little at the end', words: 'spring elastic overshoot' },
    { id: 'delay', name: 'Delay', what: 'Waits before it starts', words: 'wait later pause before' },
    { id: 'repeat', name: 'Repeat', what: 'Again and again, or back and forth', words: 'loop infinite forever alternate reverse yoyo times' },
    { id: 'exit', name: 'Exit', what: 'A matching way out, which you can change', words: 'leave out close dismiss hide reverse unmount end', plain: true },
  ]],
  ['Looks', [
    { id: 'fadeIn', name: 'Fade in', what: 'Appears as it moves', words: 'opacity transparent show', plain: true },
    { id: 'color', name: 'Color', what: 'One color, or a gradient', words: 'gradient gradation blend background tint colour text' },
    { id: 'blur', name: 'Blur', what: 'Comes into focus', words: 'filter soft sharp', knobs: [{ key: 'blur', name: 'Blur', unit: 'px', min: 0, max: 24, preset: 10 }] },
    { id: 'shadow', name: 'Shadow', what: 'Lifts off the page and lands', words: 'elevation depth raise box', knobs: [{ key: 'shadow', name: 'Height', unit: 'px', min: 0, max: 80, preset: 45 }] },
    { id: 'fadeOut', name: 'Fade out', what: 'Disappears at the end', words: 'opacity transparent hide', plain: true },
    { id: 'corners', name: 'Corners', what: 'Rounder or sharper corners', words: 'border radius round pill', knobs: [{ key: 'radius', name: 'Corners', unit: 'px', min: 0, max: 24, preset: 40 }] },
    { id: 'reveal', name: 'Reveal', what: 'Uncovered from one side', words: 'clip path mask wipe curtain hide', knobs: [{ key: 'reveal', name: 'Hidden', unit: '%', min: 0, max: 100, preset: 100 }] },
    { id: 'opacity', name: 'Opacity', what: 'Partly see-through, at any moment', words: 'transparent alpha fade', knobs: [{ key: 'opacity', name: 'Opacity', unit: '%', min: 0, max: 1, preset: 0.3 }] },
  ]],
  ['Groups', [
    { id: 'text', name: 'Word by word', what: 'Its words or letters, one after another', words: 'text letter letters characters split headline title typewriter stagger type' },
    { id: 'group', name: 'More elements', what: 'Others do the same, one after another', words: 'group stagger several list together add others' },
    { id: 'solo', name: 'One on its own', what: 'Change one of them, the others stay', words: 'single individual separate different override element' },
  ]],
  ['Yours', []],
];
/** Not effects. They are at the foot of the list, and the search finds them. */
export const REST: Item[] = [
  { id: 'keep', name: 'Save to use again', what: 'Name it, then put it on other elements', words: 'reuse preset template library name store copy same another apply animation recordings' },
  { id: 'over', name: 'Start over', what: 'Only this element. The others keep theirs', words: 'reset clear delete remove restart', plain: true },
  { id: 'saved', name: 'Delete recordings', what: 'What your hand did, kept only on this computer', words: 'saved takes forget history privacy' },
  { id: 'wrong', name: 'It misread my hand', what: 'Marks this recording as misunderstood', words: 'wrong mistake feedback not what i meant', plain: true },
  { id: 'code', name: 'Code', what: 'Copy as Motion, CSS, GSAP or a note for your agent', words: 'export format show react css motion gsap agent' },
];
/** The part that the Shake style adds. */
const SHAKING: Item = { id: 'shaking', name: 'Shake', what: 'From side to side', words: '' };
/** Hover or press, once it is there. */
const ACTS: Item[] = [{ id: 'hover', name: 'Hover', what: 'While the mouse is on it', words: '' }, { id: 'press', name: 'Press', what: 'While it is pressed', words: '' }];
export const ITEMS = [...SECTIONS.flatMap(s => s[1]), ...ACTS, SHAKING, ...REST], item = (id: FxId) => ITEMS.find(q => q.id === id)!;
/** What a search asks for although it can't be added here. */
export const asked = (q: string, id: FxId) => { const w = q.toLowerCase().trim().split(/\s+/).filter(Boolean), i = item(id); return w.length > 0 && w.every(p => p.length > 2 && `${i.name} ${i.words}`.toLowerCase().includes(p)) };
export const find = (q: string, named: string[] = []): [string, Row[]][] => { const w = q.toLowerCase().trim().split(/\s+/).filter(Boolean), yours = named.map((n): Row => ({ id: `use:${n}`, name: n, what: 'In place of what it does now', words: 'saved reuse use again preset' })); return [...SECTIONS.map(([t, all]): [string, Row[]] => [t, t === 'Yours' ? [...all, ...yours] : all]), ...(w.length ? [['Other', REST] as [string, Row[]]] : [])].map(([t, all]): [string, Row[]] => [t, all.filter(i => w.every(p => `${i.name} ${i.what} ${i.words}`.toLowerCase().includes(p)))]).filter(([, all]) => all.length) };
