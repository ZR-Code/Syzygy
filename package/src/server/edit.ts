// Small changes at exact places. Everything between them stays as it was, byte for byte.
export type Edit = { at: number; end: number; text: string };
export function apply(code: string, edits: Edit[]): string {
  let out = '', from = 0; for (const e of [...edits].sort((a, b) => a.at - b.at || a.end - b.end)) { if (e.at < from) throw new Error('Two changes overlap'); out += code.slice(from, e.at) + e.text; from = e.end } return out + code.slice(from);
}

export type Line = { kind: ' ' | '+' | '-'; text: string; /** Its number in the file as it will be, or as it was when it goes. */ n: number };
/** What changes, line by line, with a little around it. */
export function diff(was: string, will: string, around = 2): Line[][] {
  const split = (t: string) => (t ? t.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : []), a = split(was), b = split(will); let p = 0, q = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++; while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  const x = a.slice(p, a.length - q), y = b.slice(p, b.length - q), w = y.length + 1, t = new Uint32Array((x.length + 1) * w);
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const all: Line[] = a.slice(0, p).map((text, i) => ({ kind: ' ', text, n: i + 1 })); let i = 0, j = 0;
  while (i < x.length || j < y.length) if (i < x.length && j < y.length && x[i] === y[j]) { all.push({ kind: ' ', text: y[j], n: p + j + 1 }); i++; j++ } else if (i < x.length && (j >= y.length || t[(i + 1) * w + j] >= t[i * w + j + 1])) { all.push({ kind: '-', text: x[i], n: p + i + 1 }); i++ } else { all.push({ kind: '+', text: y[j], n: p + j + 1 }); j++ }
  for (let k = b.length - q; k < b.length; k++) all.push({ kind: ' ', text: b[k], n: k + 1 });
  const hunks: Line[][] = []; let last = -Infinity; all.forEach((l, k) => { if (l.kind === ' ') return; const from = Math.max(0, k - around, last + 1), to = Math.min(all.length - 1, k + around); if (from > last + 1 || !hunks.length) hunks.push([]); for (let m = Math.max(from, last + 1); m <= to; m++) hunks.at(-1)!.push(all[m]); last = Math.max(last, to) });
  return hunks;
}
