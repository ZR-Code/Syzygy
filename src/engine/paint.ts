// A color is either one color, like `#ff0000`, or a gradient, like `linear 135 #ff0000 0 #0000ff 100` or `radial 50 50 #ff0000 0 #0000ff 100`.
// Both are plain text, so everything that keeps, compares or saves a color works with either.

export type Kind = 'linear' | 'radial';
/** `place` is the angle of a straight one, in degrees, or the middle of a circular one, in % of the box. `at` is in %. */
export type Fill = { kind: Kind; place: number[]; stops: { color: string; at: number }[] };
export const MOST = 5;

export const isFill = (c: string | null | undefined): c is string => !!c && c[0] !== '#';
const tidy = (v: number) => Math.round(v * 100) / 100 + 0;
export const write = (f: Fill) => [f.kind, ...f.place.map(tidy), ...f.stops.flatMap(q => [q.color, tidy(q.at)])].join(' ');
export function read(c: string): Fill {
  const [kind, ...q] = c.split(' ') as [Kind, ...string[]], n = kind === 'linear' ? 1 : 2, stops: Fill['stops'] = []; for (let i = n; i < q.length; i += 2) stops.push({ color: q[i], at: +q[i + 1] });
  return { kind, place: q.slice(0, n).map(Number), stops };
}
const hex = (c: string, i: number) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
const both = (a: string, b: string, u: number) => `#${[0, 1, 2].map(i => Math.round(hex(a, i) + (hex(b, i) - hex(a, i)) * u).toString(16).padStart(2, '0')).join('')}`;
const PLACE: Record<Kind, number[]> = { linear: [135], radial: [50, 50] };
/** The other kind, with the same colors. */
export const turnInto = (c: string, kind: Kind) => { if (!isFill(c)) return c; const f = read(c); return f.kind === kind ? c : write({ ...f, kind, place: PLACE[kind] }) };
/** A new color in the widest gap. It looks the same until it is changed. */
export function widen(f: Fill): { fill: Fill; i: number } {
  const s = f.stops; let i = 0; for (let k = 1; k < s.length - 1; k++) if (s[k + 1].at - s[k].at > s[i + 1].at - s[i].at) i = k;
  return { i: i + 1, fill: { ...f, stops: [...s.slice(0, i + 1), { color: both(s[i].color, s[i + 1].color, 0.5), at: (s[i].at + s[i + 1].at) / 2 }, ...s.slice(i + 1)] } };
}

/** Written so that one can turn into the next. As soon as one is a gradient they all are: a single color becomes a gradient that has it everywhere. */
export function alike(all: string[]): string[] {
  const fills = all.map(c => (isFill(c) ? read(c) : null)), some = fills.filter(f => !!f); if (!some.length) return all; const { kind } = some[0], n = Math.max(...some.map(f => f.stops.length));
  const same = fills.map(f => { if (!f) return null; let r = f.kind === kind ? f : { ...f, kind, place: PLACE[kind] }; while (r.stops.length < n) r = widen(r).fill; return r });
  const near = (i: number) => { for (let d = 1; ; d++) { const f = same[i + d] ?? same[i - d]; if (f) return f } }; const out = same.map((f, i) => f ?? { ...near(i), stops: near(i).stops.map(q => ({ ...q, color: all[i] })) });
  if (kind === 'linear') for (let i = 1; i < out.length; i++) { const was = out[i - 1].place[0], a = out[i].place[0]; out[i] = { ...out[i], place: [a - Math.round((a - was) / 360) * 360] } } // it turns the short way
  return out.map(write);
}
/** Partway from one color to another. */
export function mix(a: string, b: string, u: number): string {
  if (!isFill(a) && !isFill(b)) return both(a, b, u); const [f, g] = alike([a, b]).map(read), go = (p: number, q: number) => p + (q - p) * u;
  return write({ kind: f.kind, place: f.place.map((p, i) => go(p, g.place[i])), stops: f.stops.map((q, i) => ({ color: both(q.color, g.stops[i].color, u), at: go(q.at, g.stops[i].at) })) });
}

/** The gradient in CSS, from its parts. */
export const draw = (kind: Kind, place: string[], stops: [color: string, at: string][]) => `${kind === 'linear' ? `linear-gradient(${place[0]}` : `radial-gradient(circle at ${place.join(' ')}`}, ${stops.map(q => q.join(' ')).join(', ')})`;
export const placed = (f: Fill) => f.place.map(v => `${tidy(v)}${f.kind === 'linear' ? 'deg' : '%'}`);
/** Any color as CSS. `say` is how a single color is written. */
export const css = (c: string, say = (hex: string) => hex) => { if (!isFill(c)) return say(c); const f = read(c); return draw(f.kind, placed(f), f.stops.map(q => [say(q.color), `${tidy(q.at)}%`])) };
/** A gradient of one color is just that color. */
export const simple = (c: string) => { if (!isFill(c)) return c; const { stops } = read(c); return stops.every(q => q.color === stops[0].color) ? stops[0].color : c };
/** One color that stands for it. */
export const plainest = (c: string) => (isFill(c) ? read(c).stops[0].color : c);
