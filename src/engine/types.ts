export type Point = { x: number; y: number };
/** One pointer reading. `t` is in milliseconds, `x` and `y` are offsets from the element's normal position. */
export type Sample = Point & { t: number };
export type Bezier = [number, number, number, number];

/** How one value changes over time. */
export type Track =
  | { kind: 'ease'; from: number; to: number; ease: Bezier }
  | { kind: 'spring'; from: number; to: number; bounce: number; visual: number } // visual: seconds until it first looks finished
  | { kind: 'keys'; values: number[]; times: number[]; eases: Bezier[] };

export type Feature = 'overshoot' | 'windup' | 'pause' | 'shake' | 'return' | 'curve' | 'steps';

export type Spec = {
  /** Seconds. For springs this is the time the hand took; the spring itself may settle later. */
  duration: number;
  x: Track;
  y: Track;
  /** Both axes move by the same rule, so the path is straight. */
  straight: boolean;
  features: Feature[];
  /** Layers on top of the movement. 1 is the normal size, `rotate` is in degrees. */
  scale?: Part;
  rotate?: Part;
  opacity?: Part;
  /** How much of the way is left, from 1 to 0, by the same rule as the performance. Whatever follows is made from this. */
  lead?: Track;
};
/** One layer: when it begins and how long it runs, in seconds from the start of the movement. */
export type Part = { track: Track; delay: number; duration: number };
export type Prop = 'scale' | 'rotate' | 'opacity';
export const PROPS: Prop[] = ['scale', 'rotate', 'opacity'];
export type Pose = Point & Record<Prop, number>;
export const NORMAL: Pose = { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 };

export type VersionId = 'clean' | 'close' | 'snappy';
export type Take = { samples: Sample[]; entrance: boolean };
