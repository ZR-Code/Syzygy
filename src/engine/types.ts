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
};

export type VersionId = 'clean' | 'close' | 'snappy';
export type Take = { samples: Sample[]; entrance: boolean };
