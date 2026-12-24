import { createHash } from 'node:crypto';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 32);

export class UserError extends Error {}

export function isLoopback(host) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h);
}

export function checkEnv() {
  if (String(process.env.NODE_ENV).toLowerCase() === 'production')
    throw new UserError('refusing to run: NODE_ENV=production');
}

export function parseApp(app) {
  const u = new URL(app);
  if (u.protocol !== 'http:') throw new UserError('--app must be an http:// address');
  if (!isLoopback(u.hostname)) throw new UserError(`refusing: app host "${u.hostname}" is not this machine`);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  return { host, port: Number(u.port || 80), authority: u.host, origin: u.origin };
}

// Does the app's reply say it runs in production?
export function looksProduction(res) {
  for (const [k, v] of res.headers)
    if (/^x-(node-)?(env|environment)$/i.test(k) && /^prod(uction)?$/i.test(v.trim())) return true;
  const text = res.body.subarray(0, 200_000).toString('utf8');
  return /"(NODE_ENV|nodeEnv|node_env|environment|env)"\s*:\s*"production"/.test(text);
}
