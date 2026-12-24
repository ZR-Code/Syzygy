// Everything lives in ./.syzygy/ (it holds cookies and passwords, so it is private and git-ignored).
import fs from 'node:fs';
import path from 'node:path';
import { UserError } from './util.mjs';

export function openStore(root = path.resolve('.syzygy')) {
  const file = (...p) => path.join(root, ...p);
  const read = (name, fallback) => {
    try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
  };
  const write = (name, value) => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file(name + '.tmp'), JSON.stringify(value), { mode: 0o600 });
    fs.renameSync(file(name + '.tmp'), file(name));
  };
  const list = (dir, prefix) => {
    let names = [];
    try { names = fs.readdirSync(file(dir)); } catch {}
    return names.filter((n) => new RegExp(`^${prefix}\\d+\\.json$`).test(n))
      .sort((a, b) => a.slice(prefix.length, -5) - b.slice(prefix.length, -5))
      .map((n) => read(path.join(dir, n)));
  };

  return {
    root, file, read, write,
    writeText(name, text) {
      fs.mkdirSync(path.dirname(file(name)), { recursive: true, mode: 0o700 });
      fs.writeFileSync(file(name), text, { mode: 0o600 });
    },
    init() {
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      fs.chmodSync(root, 0o700);
      fs.writeFileSync(file('.gitignore'), '*\n');
    },
    session() {
      const s = read('session.json');
      if (!s) throw new UserError('nothing recorded here yet: run "syzygy record" first');
      return s;
    },
    saveSnapshot(snap) {
      const tables = {};
      for (const [name, t] of Object.entries(snap.tables)) {
        tables[name] = t.hash;
        if (!fs.existsSync(file('blobs', t.hash + '.json'))) write(`blobs/${t.hash}.json`, t);
      }
      return { tables, seqs: snap.seqs, copy: snap.copy };
    },
    loadSnapshot(m) {
      const tables = Object.fromEntries(Object.entries(m.tables).map(([n, h]) => [n, read(`blobs/${h}.json`)]));
      return { tables, seqs: m.seqs, copy: m.copy };
    },
    actions: () => list('actions', 'a'),
    gets: () => list('gets', 'g'),
    action(id) {
      const a = /^a\d+$/.test(id) && read(`actions/${id}.json`);
      if (!a) throw new UserError(`no recorded action "${id}" (see: syzygy list)`);
      return a;
    },
    nextNumber(dir, prefix) {
      const all = list(dir, prefix);
      return all.length ? Number(all.at(-1).id.slice(1)) + 1 : 1;
    },
  };
}

export const packResponse = (r) => ({ status: r.status, headers: r.headers, body: r.body.toString('base64'), error: r.error });
