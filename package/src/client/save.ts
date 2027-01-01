// Asks the project's own server what a save would change, and tells it to go on. Nothing goes anywhere else.
import type { Line } from '../server/edit.ts';
import { MARK, wordFor, type Page } from './page.ts';

declare const SYZYGY: { token: string; at: string };
export type Shown = { file: string; isNew: boolean; parts: Line[][] };
export type Seen = { is: 'none' } | { is: 'asking' } | { is: 'plan'; id: string; files: Shown[]; tell: string[]; many: { big: string; text: string; all: string } | null; how: 'css' | 'motion'; name: string; see: 'hover' | 'press' | null; smaller: string | null; busy?: boolean; oops?: string } | { is: 'no'; why: string; where: string | null; code: string; note: string; css?: boolean; smaller?: boolean } | { is: 'oops'; why: string };
/** What the corner says after a save: how it went, and whether it can be undone. */
export type Said = { text: string; undo: boolean; bad?: boolean; /** What the button would undo, when that isn't what the text is about. */ next?: string; /** Only the button, and not the text. */ small?: boolean } | null;

const ask = async (what: string, body: unknown = {}): Promise<any> => { try { const r = await fetch(`${SYZYGY.at}${what}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-syzygy': SYZYGY.token }, body: JSON.stringify(body) }); const got = await r.json(); return r.ok ? got : { oops: got.why ?? `The server answered ${r.status}.` } } catch { return { oops: 'The project’s server doesn’t answer. Is it still running?' } } };
const list = (files: string[]) => files.filter((f, i, a) => i === a.length - 1 || !/\.animations(-\d+)?\.css$/.test(f) || a.length === 1).at(0)!;

/** Some projects load the whole page again after every change. What was said a moment ago is said once more then. */
const KEY = 'syzygy:said', keep = (text: string | null): string | null => { try { if (text) { sessionStorage.setItem(KEY, `${Date.now()} ${text}`); setTimeout(() => sessionStorage.removeItem(KEY), 4000); return null } const had = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return had && Date.now() - parseInt(had, 10) < 4000 ? had.slice(had.indexOf(' ') + 1) : null } catch { return null } };
export class Saver {
  seen: Seen = { is: 'none' }; said: Said = null; private subs = new Set<() => void>(); private page: Page; private snap = { seen: this.seen, said: this.said };
  constructor(page: Page) { this.page = page; page.subscribe(() => { if (this.seen.is !== 'none' && page.state.mode !== 'playing') this.back() }) }
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }; get = () => this.snap;
  private put(seen: Seen, said = this.said) { this.seen = seen; this.said = said; this.snap = { seen, said }; this.subs.forEach(f => f()) }
  back = () => { this.put({ is: 'none' }); if (!this.said) void this.begin() };
  hush = () => this.put(this.seen, null);
  shrink = () => { if (this.said) this.put(this.seen, { ...this.said, small: true }) };
  /** What would change? */
  look = async (css = false) => {
    const e = this.page.chosen; if (!e || !this.page.spec) return; this.css = css; this.put({ is: 'asking' }, null); if (this.page.state.at !== null) this.page.toggle();
    const got = await ask('plan', { place: e.getAttribute(MARK), near: e.parentElement?.closest(`[${MARK}]`)?.getAttribute(MARK) ?? null, inner: e.querySelector(`[${MARK}]`)?.getAttribute(MARK) ?? null, name: wordFor(e), ...this.page.all5, facts: this.page.about, css });
    if (this.seen.is !== 'asking') return; this.put(got.oops ? { is: 'oops', why: got.oops } : got.ok ? { is: 'plan', ...got } : { is: 'no', ...got });
  };
  /** The same place under the mouse, with less movement. It is seen right away, and can be undone like any other change. */
  smaller = async () => { const css = this.css; this.page.smaller5(); await this.look(css) }; private css = false;
  save = async () => {
    const s = this.seen; if (s.is !== 'plan' || s.busy) return; this.put({ ...s, busy: true }); const got = await ask('save', { id: s.id }); if (got.oops || !got.ok) return this.put({ ...s, busy: false, oops: got.oops ?? got.why });
    this.put({ is: 'none' }, { text: `Saved in ${list(got.files)}${s.see ? `. ${s.see === 'hover' ? 'Point at it' : 'Press it'} to see it` : ''}`, undo: true }); keep(this.said!.text); this.page.saved5(); if (!s.see) void this.check(s.how, s.files);
  };
  /** Does the page show it? A save that nobody sees is worth a word. */
  private async check(how: 'css' | 'motion', files: Shown[]) {
    if (how !== 'css') return; const rule = files.flatMap(f => f.parts.flat()).map(l => (l.kind === '+' ? /^(\.([\w-]+)[^{]*?) \{$/.exec(l.text) : null)).find(Boolean), cls = rule?.[2]; if (!cls) return; const now = () => [...document.getElementsByClassName(cls)].find(e => e.matches(rule![1])); const said = this.said;
    for (let i = 0; i < 40; i++) { if (i === 10 && !now()) this.put(this.seen, { ...said!, text: `${said!.text}. It isn’t on the page right now: open it again to see it move.` }); await new Promise(r => setTimeout(r, 150)); if (this.said?.undo !== true || !this.said.text.startsWith(said!.text)) return; const e = now(); if (e && getComputedStyle(e).animationName.includes(cls)) return; if (e && i > 12 && !matchMedia('(prefers-reduced-motion: reduce)').matches) return this.put(this.seen, { text: `${said!.text}, but something on this page switches it off. You can undo it.`, undo: true, bad: true }) }
  }
  undo = async () => { const got = await ask('undo'), said: Said = got.oops || !got.ok ? { text: got.oops ?? got.why, undo: false, bad: true } : { text: `Undone. ${list(got.files)} is as it was.`, undo: !!got.last, next: got.last ? list(got.last.files) : undefined }; if (!said.bad) keep(said.text); this.put(this.seen, said) };
  /** After the page was loaded again, the last save can still be undone. */
  begin = async () => { const text = keep(null), got = await ask('last'); if (this.said || this.seen.is !== 'none') return; if (text) return this.put(this.seen, { text, undo: !!got.last, next: got.last && !text.startsWith('Saved') ? list(got.last.files) : undefined }); if (got.last) this.put(this.seen, { text: `Saved in ${list(got.last.files)}`, undo: true, small: true }) };
}
