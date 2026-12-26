export type Point = { x: number; y: number };
/** One pointer reading. `t` is in milliseconds, `x` and `y` are offsets from the element's normal position. */
export type Sample = Point & { t: number };
export type Bezier = [number, number, number, number];

/** How one value changes over time. */
export type Track =
  | { kind: 'ease'; from: number; to: number; ease: Bezier }
  | { kind: 'spring'; from: number; to: number; bounce: number; visual: number } // visual: seconds until it first looks finished
  | { kind: 'keys'; values: number[]; times: number[]; eases: Bezier[] };

export type Feature = 'overshoot' | 'windup' | 'pause' | 'shake' | 'return' | 'curve' | 'steps' | 'rattle'; // rattle: shakes on top of a movement

export type Spec = {
  /** Seconds. For springs this is the time the hand took; the spring itself may settle later. */
  duration: number;
  x: Track;
  y: Track;
  /** Both axes move by the same rule, so the path is straight. */
  straight: boolean;
  features: Feature[];
  /** How much of the way is left, from 1 to 0, by the same rule as the performance. Whatever follows is made from this. */
  lead?: Track;
  /** Where one step ends and the next begins, as shares of the duration. The two differ when there is a rest in between. */
  cuts?: [number, number][];
  /** Seconds before the movement starts, for a size or angle that changes first. */
  wait?: number;
  /** The colors that `color` runs through, and what they paint. */
  palette?: string[];
  paint?: Paint;
  /** Seconds before anything happens, once. */
  delay?: number;
  loop?: Loop;
  /** What casts the extra shadow, and the one it has already. */
  cast?: Cast;
  /** Which way it is revealed. */
  wipe?: Wipe;
  /** The point it grows, turns and tilts around, in % of its box. The middle when there is none. */
  origin?: [number, number];
} & /** Layers on top of the movement. 1 is the normal size, angles are in degrees. */ Partial<Record<Prop, Part>>;
/** One layer: when it begins and how long it runs, in seconds from the start of the movement. */
export type Part = { track: Track; delay: number; duration: number };
/** How often it plays (0 is forever), and whether every other time runs backwards. */
export type Loop = { times: number; back: boolean };
export type Cast = { on: 'boxShadow' | 'textShadow'; own: string };
export type Wipe = 'right' | 'left' | 'down' | 'up' | 'middle';
export type Paint = 'backgroundColor' | 'color';
/** `rotateX` and `rotateY` tilt it in 3D. In the order they are applied: the last ones happen along the element itself. */
export type Prop = 'scale' | 'rotate' | 'rotateX' | 'rotateY' | 'skewX' | 'skewY' | 'scaleX' | 'scaleY' | 'opacity' | 'blur' | 'radius' | 'color' | 'shadow' | 'reveal';
export const PROPS: Prop[] = ['scale', 'rotate', 'rotateX', 'rotateY', 'skewX', 'skewY', 'scaleX', 'scaleY', 'opacity', 'blur', 'radius', 'color', 'shadow', 'reveal'];
export type Pose = Point & Record<Prop, number>;
export const NORMAL: Pose = { x: 0, y: 0, scale: 1, rotate: 0, rotateX: 0, rotateY: 0, skewX: 0, skewY: 0, scaleX: 1, scaleY: 1, opacity: 1, blur: 0, radius: -1, color: -1, shadow: 0, reveal: -30 }; // -1: the element's own. `reveal` is how much is hidden, in %; a little below 0, so what sticks out shows too

export type VersionId = 'clean' | 'close' | 'snappy';
export type Take = { samples: Sample[]; entrance: boolean; /** How far it goes, compared to the hand. 1 when there is none. */ gain?: number; /** Played backwards, as the way out. `bounce` is what the slider said on the way in. */ back?: { bounce: number | null }; /** Everything happens this far from where the hand was, in px of the hand. */ shift?: Point };
