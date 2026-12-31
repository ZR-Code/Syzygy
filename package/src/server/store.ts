// Writes a change that was looked at, and takes it back. Both only when the files are exactly as they are expected to be.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import type { Change } from './plan.ts';
import { allowed } from './project.ts';

type Saved = { id: string; at: number; files: { file: string; before: string | null; after: string }[] };
const now = (file: string) => (existsSync(file) ? readFileSync(file) : null), same = (a: Buffer | null, b: Buffer | null) => (a && b ? a.equals(b) : a === b);

const logOf = (root: string) => path.join(tmpdir(), `syzygy-motion-${userInfo().username.replace(/\W/g, '')}`, `${createHash('sha256').update(root).digest('hex').slice(0, 16)}.json`);
/** Nothing can be undone after this. */
export const forget = (root: string) => rmSync(logOf(root), { force: true });

export class Store {
  /** New files that an undo took away again. */
  readonly gone = new Set<string>();
  private open = new Map<string, Change[]>(); private log: string; private root: string; private outDir?: string;
  constructor(root: string, outDir?: string) { this.root = root; this.outDir = outDir; this.log = logOf(root) }
  /** Keeps a change that is being looked at. Only the last few. */
  hold(changes: Change[]) { const id = randomUUID(); this.open.set(id, changes); if (this.open.size > 5) this.open.delete(this.open.keys().next().value!); return id }
  private get saves(): Saved[] { try { return JSON.parse(readFileSync(this.log, 'utf8')) } catch { return [] } }
  private keep(all: Saved[]) { mkdirSync(path.dirname(this.log), { recursive: true, mode: 0o700 }); writeFileSync(this.log, JSON.stringify(all.slice(-50)), { mode: 0o600 }) }
  /** Each file may still be changed. A new one has to be next to one of them. */
  private safe(all: { file: string; isNew: boolean }[]) { const old = all.filter(f => !f.isNew), dirs = new Set(old.map(f => path.dirname(f.file))); return old.length > 0 && old.every(f => !!allowed(this.root, path.relative(this.root, f.file), this.outDir).file) && all.every(f => dirs.has(path.dirname(f.file))) }
  /** All of the files, or none. */
  private swap(all: { file: string; from: Buffer | null; to: Buffer | null }[]): string | null {
    for (const f of all) if (!same(now(f.file), f.from)) return path.relative(this.root, f.file); const done: typeof all = [];
    try { for (const f of all) { done.push(f); if (f.to) this.gone.delete(f.file); if (f.to) writeFileSync(f.file, f.to); else rmSync(f.file) } } catch (e) { for (const f of done.reverse()) if (f.from) writeFileSync(f.file, f.from); else rmSync(f.file, { force: true }); throw e } return null;
  }
  save(id: string): { ok: true; files: string[] } | { ok: false; why: string } {
    const changes = this.open.get(id); if (!changes) return { ok: false, why: 'This change isn’t known any more. Press “Save to my code” again.' }; if (!this.safe(changes.map(c => ({ file: c.file, isNew: !c.before })))) return { ok: false, why: 'One of the files may not be changed any more.' };
    const off = this.swap(changes.map(c => ({ file: c.file, from: c.before, to: c.after }))); if (off) return { ok: false, why: `${off} changed after you looked at this, so nothing was saved. Press “Save to my code” again to see the new change.` };
    this.open.clear(); this.keep([...this.saves, { id, at: Date.now(), files: changes.map(c => ({ file: c.file, before: c.before?.toString('base64') ?? null, after: c.after.toString('base64') })) }]); return { ok: true, files: changes.map(c => path.relative(this.root, c.file)).reverse() };
  }
  /** The last save, if there is one that can be taken back. */
  get last(): { files: string[] } | null { const s = this.saves.at(-1); return s?.files.every(f => same(now(f.file), Buffer.from(f.after, 'base64'))) ? { files: s.files.map(f => path.relative(this.root, f.file)).reverse() } : null }
  undo(): { ok: true; files: string[]; last: { files: string[] } | null } | { ok: false; why: string } {
    const all = this.saves, s = all.at(-1); if (!s) return { ok: false, why: 'There is no save to undo.' }; const buf = (t: string | null) => (t === null ? null : Buffer.from(t, 'base64'));
    if (!this.safe(s.files.map(f => ({ file: f.file, isNew: f.before === null })))) return { ok: false, why: 'One of the files may not be changed any more.' };
    for (const f of s.files) if (f.before === null) this.gone.add(f.file); const off = this.swap([...s.files].reverse().map(f => ({ file: f.file, from: buf(f.after), to: buf(f.before) }))); if (off) return { ok: false, why: `${off} changed after the save, so undoing it here could remove your work. Use Git or your editor to go back.` };
    this.keep(all.slice(0, -1)); return { ok: true, files: s.files.map(f => path.relative(this.root, f.file)), last: this.last };
  }
}
