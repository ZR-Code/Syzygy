import path from 'node:path';
import { UserError } from '../util.mjs';
import { openSqlite } from './sqlite.mjs';
import { openPostgres } from './postgres.mjs';

export function normalizeDbUrl(url) {
  if (url.startsWith('sqlite:')) return 'sqlite:' + path.resolve(url.slice(7).replace(/^\/\/(?=\/)/, ''));
  if (/^postgres(ql)?:\/\//.test(url)) return url;
  throw new UserError('--db must be postgres://... or sqlite:/path/to/file.db');
}

// A database gives: snapshot() (rows now), checkpoint(dir) (rows + whatever restore needs),
// restore(snap, dir, ignore) and close().
export async function openDb(url) {
  return url.startsWith('sqlite:') ? openSqlite(url.slice(7)) : openPostgres(url);
}
