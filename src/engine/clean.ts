// From raw pointer readings to a steady, trimmed movement.
import type { Point, Sample, Take } from './types.ts';

export const STEP = 4; // ms between points after resampling
export type Motion = { x: number[]; y: number[]; ms: number; reach: number; end: Point; start: Point; /** ms cut off before the movement really began */ from: number };

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Even time steps. When no reading arrives for a while the hand was still, so the last position is held. */
export function resample(samples: Sample[]): { x: number[]; y: number[] } {
  const s: Sample[] = [];
  for (const p of [...samples].sort((a, b) => a.t - b.t)) {
    const l = s[s.length - 1];
    if (l && p.t - l.t < 0.01) { l.x = p.x; l.y = p.y; continue }
    if (l && p.t - l.t > 45) s.push({ t: p.t - 12, x: l.x, y: l.y });
    s.push({ ...p });
  }
  const x: number[] = [], y: number[] = [];
  if (!s.length) return { x, y };
  let i = 0;
  for (let t = s[0].t; t <= s[s.length - 1].t + 1e-6; t += STEP) {
    while (i < s.length - 2 && s[i + 1].t < t) i++;
    const a = s[i], b = s[Math.min(i + 1, s.length - 1)], u = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
    x.push(a.x + (b.x - a.x) * u); y.push(a.y + (b.y - a.y) * u);
  }
  const e = s[s.length - 1]; x.push(e.x); y.push(e.y);
  return { x, y };
}

/** Weighted average over neighbours. The ends are held, so they don't shrink inwards. */
export function smooth(v: number[], ms: number): number[] {
  const s = ms / STEP; if (s < 0.3 || v.length < 3) return [...v];
  const r = Math.ceil(s * 3), w = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s))), sum = w.reduce((a, b) => a + b);
  return v.map((_, i) => { let n = 0; for (let k = -r; k <= r; k++) n += w[k + r] * v[Math.min(v.length - 1, Math.max(0, i + k))]; return n / sum });
}

/** Removes hesitation at both ends, then hand shake. Returns null when nothing really moved. */
export function clean(take: Take): Motion | null {
  const raw = resample(take.samples); if (raw.x.length < 5) return null;
  const x = smooth(raw.x, 20), y = smooth(raw.y, 20), n = x.length, p = (i: number) => ({ x: x[i], y: y[i] });
  const s0 = p(0), e0 = p(n - 1); let reach = 0, far = 0;
  for (let i = 0; i < n; i++) { const d = Math.max(dist(p(i), s0), dist(p(i), e0)); if (d > reach) reach = d; far = Math.max(far, dist(p(i), s0)) }
  if (far < 5) return null;

  // Start: the last moment the hand was still near where it began.
  const near = Math.max(2, reach * 0.012); let a = 0; while (a < n - 1 && dist(p(a), s0) <= near) a++;
  // A slow drift before the real movement is hesitation too.
  const speed = (i: number) => { const k = Math.max(0, i - 5), m = Math.min(n - 1, i + 5); return dist(p(m), p(k)) / ((m - k) * STEP) };
  let top = 0; for (let i = 0; i < n; i++) top = Math.max(top, speed(i));
  { let i = a; while (i < n - 1 && speed(i) < top * 0.07 && dist(p(i), s0) < Math.max(8, reach * 0.05)) i++; if (dist(p(i), s0) < Math.max(8, reach * 0.05)) a = i }
  a = Math.max(0, a - 3);

  // End: the first moment it stays near where it stopped. Small corrections at the end don't count as movement.
  const stays = (lim: number) => { let i = n - 1; while (i > a && dist(p(i), e0) <= lim) i--; return i + 1 };
  const fine = stays(Math.max(2, reach * 0.012)), rough = stays(Math.max(5, reach * 0.045));
  let b = Math.min(n - 1, fine + 3);
  if (fine - rough > Math.max(100 / STEP, (rough - a) * 0.22)) b = Math.min(n - 1, rough + Math.round(Math.max(40 / STEP, (rough - a) * 0.06)));
  if (b - a < 6) { b = Math.min(n - 1, a + 6); a = Math.max(0, b - 6) }

  const cx = x.slice(a, b + 1), cy = y.slice(a, b + 1), m = cx.length - 1;
  // Begin and end exactly where the person put it. An entrance ends exactly at the element's normal place.
  const start = { x: raw.x[0], y: raw.y[0] }, end = take.entrance ? { x: 0, y: 0 } : { x: raw.x[n - 1], y: raw.y[n - 1] };
  const pin = (v: number[], s: number, e: number) => { const ds = s - v[0], de = e - v[m]; return v.map((q, i) => q + ds * (1 - i / m) ** 2 + de * (i / m) ** 2) };
  const px = pin(cx, start.x, end.x), py = pin(cy, start.y, end.y); reach = 0;
  for (let i = 0; i <= m; i++) reach = Math.max(reach, Math.hypot(px[i] - start.x, py[i] - start.y));
  return { x: px, y: py, ms: m * STEP, reach, start, end, from: a * STEP };
}
