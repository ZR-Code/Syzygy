// Many projects let Prettier decide how their code looks, and some don't build when a line looks different. Then what is saved has to look like that too.
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

type Prettier = { resolveConfig: (file: string, o: object) => Promise<object | null>; getFileInfo: (file: string, o: object) => Promise<{ ignored: boolean }>; check: (code: string, o: object) => Promise<boolean>; format: (code: string, o: object) => Promise<string> };
/** The project's own Prettier, when it has one. Nothing is installed for it. */
async function own(root: string): Promise<Prettier | null> { try { const at = createRequire(path.join(root, 'package.json')).resolve('prettier'), m = await import(pathToFileURL(at).href); return typeof m.format === 'function' ? m : m.default } catch { return null } }
/** Writes a change the way the project does. Only for a file that looked like that before: then nothing but the change is different. `before` is null for a new file. */
export async function formatter(root: string): Promise<((file: string, before: string | null, after: string) => Promise<string>) | null> {
  const p = await own(root); if (!p) return null;
  return async (file, before, after) => { try { const o = { ...await p.resolveConfig(file, { editorconfig: true }), filepath: file }, { ignored } = await p.getFileInfo(file, { ignorePath: path.join(root, '.prettierignore') }); if (ignored || (before !== null && !await p.check(before, o))) return after; return await p.format(after, o) } catch { return after /* as it was written */ } };
}
