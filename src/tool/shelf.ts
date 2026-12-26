// Where recordings are kept. On your own computer that is a folder, .syzygy/takes. In the demo it is this browser, and there only the last one.
export const DEMO = import.meta.env.MODE === 'demo', /** On somebody's own page. Nothing is kept there, and nothing of theirs is touched. */ OWN = import.meta.env.MODE === 'own', CODE = 'https://github.com/ZR-Code/Syzygy';
type Shelf = { count: number; last?: string }; const KEY = 'syzygy.last';
const mine = (): { id: string } | null => { try { return JSON.parse(localStorage.getItem(KEY)!) } catch { return null } }, seen = (): Shelf => { const t = mine(); return t ? { count: 1, last: t.id } : { count: 0 } };
const ask = async <T>(url: string, more?: RequestInit): Promise<T | null> => { if (OWN) return null; try { const r = await fetch(url, more); return r.ok ? await r.json() as T : null } catch { return null } }; // saving is a convenience

// The demo's build has only the first half of each: nothing in it can send anything.
export const look = async (): Promise<Shelf | null> => (DEMO ? seen() : ask('/__takes'));
export const put = async (take: { id: string; [more: string]: unknown }): Promise<Shelf | null> => { if (!DEMO) return ask('/__takes', { method: 'POST', body: JSON.stringify(take) }); try { localStorage.setItem(KEY, JSON.stringify(take)) } catch { /* no room, or not allowed */ } return seen() };
export const get = async <T>(id: string): Promise<T | null> => { if (!DEMO) return ask(`/__takes/${encodeURIComponent(id)}`); const t = mine(); return t?.id === id ? t as T : null };
export const clear = async (): Promise<Shelf | null> => { if (!DEMO) return ask('/__takes', { method: 'DELETE' }); try { localStorage.removeItem(KEY) } catch { /* there is nothing then */ } return seen() };
