// Works out exactly what a save would change, or says why it can't be sure. Nothing is written here.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { File } from '@babel/types';
import { toNote, VARS } from '../../../src/engine/export.ts';
import { bare as still, boxed, stands, weave, type Also } from '../../../src/engine/both.ts';
import { roams } from '../../../src/engine/trigger.ts';
import { isFill } from '../../../src/engine/paint.ts';
import { begins, groupOf, groups, left, MOVES, OWN, SAID, type Key } from './groups.ts';
import { answersFor } from './hover.ts';
import type { Ask } from './ask.ts';
import { formatter } from './format.ts';
import { elementAt, importsOf, isCode, nameOf, packageOf, read, rootOf, walk, type Found, type Node } from './ast.ts';
import { apply, diff, type Edit, type Line } from './edit.ts';
import { addClass, styleOf, written, type Resolve } from './looks.ts';
import { allowed, sources, type Project } from './project.ts';
import { passesOn, takesText } from './known.ts';
import { fingerprint, foreignOf, nearby, tagsOf } from './tag.ts';
import { cssFor, firm, kebab, motionActs, motionFor, type MotionCode } from './write.ts';
import { grows, held, steady } from './steady.ts';

export type Change = { file: string; /** Null when the file is new. */ before: Buffer | null; after: Buffer };
export type Shown = { file: string; isNew: boolean; parts: Line[][] };
export type Plan = { ok: true; files: Shown[]; tell: string[]; /** It changes more than the one that was picked. */ many: Many | null; how: 'css' | 'motion'; name: string; /** What to do to see it, when it doesn’t play by itself. */ see: 'hover' | 'press' | null; changes: Change[]; /** A smaller one is better here, and why. */ smaller: string | null };
/** How many it changes, in a few words, why, and what the button says then. */
export type Many = { big: string; text: string; all: string };
export type No = { ok: false; why: string; code: string; note: string; where: string | null; /** It could be saved as CSS, if the person wants that. */ css?: boolean; /** A smaller one could be saved. */ smaller?: boolean };
type Ctx = { project: Project; outDir?: string; resolve: (from: string, importer: string) => Promise<string | null> };
class Unsure extends Error {}
const no = (why: string): never => { throw new Unsure(why) };

const lineAt = (code: string, line: number) => code.split(/\r?\n/)[line - 1]?.trim() ?? '';
/** The outermost thing here that draws: the component this belongs to. */
function componentOf(parents: Node[]): { name: string; root: Node | null } | null {
  for (let i = 0; i < parents.length; i++) { const n = parents[i], up = parents[i - 1]; let name = '', f: Node | null = null;
    if (n.type === 'FunctionDeclaration') { name = n.id?.name ?? ''; f = n } else if (n.type === 'ClassDeclaration') { name = n.id?.name ?? ''; f = n } else if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) { name = n.id.name; f = n.init as Node } else if (n.type === 'ArrowFunctionExpression' && up?.type === 'ExportDefaultDeclaration') f = n;
    if (f && /^[A-Z]/.test(name)) return { name, root: f }; }
  return null;
}
/** Is this what the component draws, and not a part of it? */
const outermost = (parents: Node[]) => !parents.some(p => p.type === 'JSXElement' || p.type === 'JSXFragment');
const listed = (parents: Node[]) => parents.some((p, i) => p.type === 'CallExpression' && p.callee.type === 'MemberExpression' && /^(map|flatMap|from)$/.test(nameOf(p.callee.property as Node)) && parents.slice(i + 1).some(q => /Function/.test(q.type)));
const WORD: Record<string, string> = { a: 'link', p: 'text', span: 'label', ul: 'list', ol: 'list', li: 'item', img: 'picture', svg: 'icon', h1: 'title', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading', tr: 'row', td: 'cell', th: 'cell', div: 'box', button: 'button', nav: 'menu', header: 'header', footer: 'footer', section: 'section', article: 'card', aside: 'aside', form: 'form', input: 'field', textarea: 'field', select: 'choice', label: 'label', main: 'page', dialog: 'dialog', figure: 'figure', video: 'video', table: 'table' };
const words = (s: string) => s.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[^a-zA-Z\d]+/g, ' ').trim().toLowerCase();

const and = (all: string[]) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0] ?? '');
/** What only a person or an agent can put into the code, and why. */
const MORE: Record<Ask['over'][number], string> = {
  text: 'It goes word by word or letter by letter. For that its text has to be taken apart, and Syzygy doesn’t rewrite what is inside an element.',
  group: 'Several elements do this one after another. Syzygy saves one element at a time, and it can’t tell how these belong together in your code.',
  open: 'It plays when something opens and closes. For that the code around it has to keep it on the page until it has left, and Syzygy doesn’t change when your code shows or removes things.',
  exit: 'It has a way out. For that the code around it has to keep it on the page until it has left, and Syzygy doesn’t change when your code removes things. Without the exit it can be saved.',
};

export async function plan(ask: Ask, ctx: Ctx): Promise<Plan | No> {
  const { place, near, facts, spec } = ask, motion = ask.css ? null : ctx.project.motion, inner = place || near ? null : ask.inner,  { root } = ctx.project; let name = ask.name, where: string | null = place ? `${place.file}, line ${place.line}` : null, snippet = '', shared = '', smaller = false;
  try {
    if (!place) return no(near || inner ? 'Nothing in the code says exactly where this element is written. Most often that means an installed package draws it.' : 'Nothing in this project’s code says where this element comes from.');
    const ok = allowed(root, place.file, ctx.outDir); if (!ok.file) return no(ok.why!); const file = ok.file, bytes = readFileSync(file), code = bytes.toString('utf8');
    if (fingerprint(code) !== place.print) { snippet = ''; return no('The page shows an older version of this file. Wait until it has updated, or reload the page, and try again.') } snippet = lineAt(code, place.line);
    if (!Buffer.from(code, 'utf8').equals(bytes)) return no('This file isn’t plain UTF-8 text, so changing it could damage it.');
    let ast: File; try { ast = read(code, file) } catch { return no('This file can’t be read as React code right now.') }
    const found = elementAt(ast, place.line, place.col); if (!found) return no('The element isn’t where the page says it is.');
    const isPackage = ctx.project.isPackage, comp = componentOf(found.parents), written = nameOf(found.open.name), tagName = found.call ? comp?.name ?? written : bare(ast, found) ?? written, foreign = found.call || /^[a-z][^.]*$/.test(tagName) ? null : foreignOf(ast, isPackage, await nearby(ast, file, isPackage, async (from, by) => { const at = await ctx.resolve(from, by); return at && path.isAbsolute(at) && !at.includes('/node_modules/') ? at : null }))(tagName), tagged = !foreign && (!!found.call || (/^[A-Z]\w*$/.test(tagName) && tagsOf(ast).has(tagName)));
    if (!foreign && !tagged && tagName !== facts.tag) return no('The element on the page isn’t the one in the code.');
    name = !comp ? words(path.basename(file).replace(/\..*$/, '')) + (outermost(found.parents) ? '' : ` ${WORD[facts.tag] ?? facts.tag}`) : words(comp.name) + (outermost(found.parents) ? '' : ` ${/^[A-Z]\w*$/.test(tagName) && !tagged ? words(tagName) : WORD[facts.tag] ?? facts.tag}`); name = [...new Set(name.split(' '))].join(' ') || 'element';
    where = `${place.file}, line ${place.line}`;

    // What it means for everything else that this code draws.
    const every = sources(root, ctx.outDir), uses = comp && !/^(App|Root|Main)$/.test(comp.name) ? await used(/* tests aren't places in the app */ every.filter(q => !/(^|[\\/])(__tests__|__mocks__|e2e)[\\/]|\.(test|spec)\.[cm]?[jt]sx?$/.test(path.relative(root, q.file))), comp.name, file, ctx) : { n: 0, files: [] as string[] }, inList = listed(found.parents), n = facts.count, places = uses.n > 1 ? uses.n : 0;
    if (places || inList || n > 1) shared = `Careful: this code draws more than one of them. ${inList ? 'It draws every item of a list. ' : ''}${n > 1 ? `${n} are on the page right now. ` : ''}${places ? `It belongs to <${comp!.name}>, which is used in ${places} places (${uses.files.slice(0, 6).join(', ')}${uses.files.length > 6 ? ` and ${uses.files.length - 6} more files` : ''}). ` : ''}Only animate all of them if that is what was asked for.`;

    // What the page says about it.
    if (facts.display === 'inline') return no('It is part of a line of text, and browsers can’t move that on its own. Pick the element around it, or let it be an inline-block.');
    if (facts.display === 'contents' || facts.display === 'none') return no('It has no box of its own on the page, so there is nothing to move.');
    if (facts.warped) return no('Something around it is scaled or turned, so the distances you see aren’t the ones the code would need.');
    if (facts.animations.length && !facts.enters) return no(`It has an animation already (${facts.animations.join(', ')}). Saving this one would take its place.`);
    if (facts.later.length) return no(`It already animates at other moments, such as when it is hovered, opened or closed (${facts.later.join(', ')}). Saving this one would switch that off.`);
    if (foreign && motionPart(ast, tagName)) return no('Motion animates this element already, and two animations on one element would get in each other’s way.');

    for (const q of ask.over) return no(MORE[q]);
    let { when, also } = ask.acts as { when: 'load' | 'hover' | 'press' | 'view'; also: Also | null }, enter = spec;
    if (when === 'hover' || when === 'press') { // the same as something that only answers
      if (!begins(spec, facts.own)) return no(`Until ${when === 'hover' ? 'the mouse comes' : 'it is pressed'} it waits somewhere else, or looks different from how it is by itself. Then the start would have to be part of the element’s own style.`);
      if (!ask.acts.exit) return no('It plays to its end every time, also when that is over before. That needs a script, and not only a style.'); also = { by: when, on: spec, off: ask.acts.exit }; enter = stands(spec); when = 'load';
    }
    const acts = also && [also, ...(also.press ? [also.press] : [])], woven = also && weave(enter, null, also), only = !!woven && still(woven, when), does = groups(...(acts ?? []).flatMap(a => [a.on, a.off])), uses2 = [...new Set([...(only ? [] : groups(enter)), ...does])], moves = uses2.filter(g => MOVES.includes(g)), rest = left(enter, facts.own), hover = woven && (woven.hover ? 'hover' : 'press');
    if (!uses2.length) return no('Nothing about it changes yet, so there is nothing to save.');
    if ([enter, ...(acts ?? []).flatMap(a => [a.on, a.off])].some(s => s.palette?.some(isFill))) return no('It uses a gradient. Browsers can’t blend one and take it away again afterwards, so it would cover the element’s own background for good.');
    const less = grows(facts) && !(motion && facts.transform), hold = also ? steady(facts, does, also.press ? 'both' : also.by, woven?.enter.origin ?? null, !motion) : null;
    /** Said last: a smaller one is only offered when nothing else is in the way. */
    const far = () => {
      if (woven && boxed(woven, 'load')) { smaller = less; no('It gets away from under the mouse, or shrinks a lot. Then something around it that stays in place has to notice the mouse, and that would change your layout.') }
      if (hold?.no) { smaller = less; no(hold.no) }
    };
    const has = uses2.filter(g => facts.has.includes(g) && (g !== 'translate' || does.includes(g))); if (has.length) return no(`It has ${OWN[has[0]]}, and this animation would take its place.`);
    if (when === 'view' && !motion) return no('CSS alone can’t notice that something scrolls into view. It needs a few lines of script.');

    const ts = /\.tsx?$/.test(file), eol = code.includes('\r\n') ? '\r\n' : '\n', first = ast.program.body.find(n => n.type === 'ImportDeclaration'), own = ast.program.directives[0], like = first || own ? null : habits(sources(root, ctx.outDir).map(q => q.text)), quote = first?.type === 'ImportDeclaration' ? code[first.source.start!] : own ? code[own.start!] : like!.quote, semi = first ? code[first.end! - 1] === ';' : own ? code[own.end! - 1] === ';' : like!.semi;
    const all = every, text = (t: string) => t.replace(/\r?\n/g, eol), tell: string[] = [], changes: Change[] = [], shown: Shown[] = [], names = new Set<string>(); walk(ast.program, n => { if (n.type === 'Identifier' || n.type === 'JSXIdentifier') names.add(n.name) });
    const put = (at: string, before: string | null, after: string) => { changes.push({ file: at, before: before === null ? null : Buffer.from(before), after: Buffer.from(after) }); shown.push({ file: path.relative(root, at), isNew: before === null, parts: diff(before ?? '', after) }) };
    const imports = ast.program.body.filter(n => n.type === 'ImportDeclaration'), under = imports.length ? imports.at(-1)!.end! + (/^[ \t]*(\/\/.*|\/\*.*\*\/[ \t]*)?(?=\r?\n|$)/.exec(code.slice(imports.at(-1)!.end!))?.[0].length ?? 0) : null, start = ast.program.body[0]?.start ?? 0, /** On a line of its own under the imports, or above everything. */ add = (t: string): Edit => (under === null ? { at: start, end: start, text: text(`${t}\n${t.includes('\n') ? '\n' : ''}`) } : { at: under, end: under, text: text(`\n${t}`) });
    let after: string;
    /** The style file next to it, and a name in it that nothing else has. */
    const named = (base: string) => { let cls = base; for (let n = 2; all.some(q => new RegExp(`(?<![\\w-])${cls}(?![\\w])`).test(q.text)); n++) cls = `${base}-${n}`; return cls };
    const styles = () => {
      const dir = path.dirname(file), stem = path.basename(file).replace(/\.[jt]sx?$/, ''), mark = (n: string) => `/* Animations for ${n}, made with Syzygy. */`; let css = path.join(dir, `${stem}.animations.css`); for (let n = 2; existsSync(css) && !readFileSync(css, 'utf8').startsWith(mark(path.basename(file))); n++) css = path.join(dir, `${stem}.animations-${n}.css`);
      const had = existsSync(css) ? readFileSync(css, 'utf8') : null; if (had !== null) { const w = allowed(root, path.relative(root, css), ctx.outDir); if (!w.file) return no(w.why!); if (!closed(had)) return no(`${path.basename(css)} has a bracket that isn’t closed.`) }
      const rel = `./${path.basename(css)}`; return { name: path.basename(css), write: (rule: string) => put(css, had, had === null ? text(`${mark(path.basename(file))}\n\n${rule}`) : `${had}${/\n$/.test(had) ? '' : eol}${text(`\n${rule}`)}`), bring: imports.some(n => n.type === 'ImportDeclaration' && n.source.value === rel) ? null : `import ${quote}${rel}${quote}${semi ? ';' : ''}` };
    };
    if (motion) {
      if (!motion.able) return no(`This project has ${motion.from === 'framer-motion' ? 'Framer Motion' : 'Motion'} ${motion.version}. The code Syzygy writes was tested with versions 12 to 15.`);
      if (foreign) return no(`<${tagName}> is ${importsOf(ast).has(rootOf(tagName)) ? '' : 'sometimes '}made by a package. To use Motion on it, it has to be wrapped first, and Syzygy can’t tell whether it allows that.`);
      if (tagged) return no(`<${tagName}> can be one HTML element or another while the page runs, and Motion has to know which.`);
      if (uses2.some(g => g === 'background' || g === 'text')) return no('It changes a color. Motion would leave that color on the element for good, also in another theme or when it is hovered.');
      if (facts.transform || facts.turned || styled(found)) return no('It has a transform of its own, and Motion would replace it.');
      if (facts.shifts) return no('It has a transform on hover or press, and Motion would switch that off.');
      if (facts.appears || facts.enters || facts.starts.length) return no('This project moves it already when it appears or changes. Two movements at once would not look like the preview.');
      if (facts.shown !== null) return no('It stays on the page while it is hidden, so Motion would play this when the page loads, and not when it shows.');
      if (facts.eases) return no('It has a CSS transition on its transform, at least for a while, which would slow every step of a Motion animation down.');
      const other = uses2.filter(g => facts.states.includes(g)), slow = uses2.filter(g => facts.eased.includes(g)); if (other.length) return no(`Its ${and(other.map(g => SAID[g]))} ${other.length > 1 ? 'change' : 'changes'} at other moments too, such as on hover or when it is off, and Motion would switch that off.`); if (slow.length) return no(`It has a CSS transition on its ${and(slow.map(g => SAID[g]))}, which would slow every step of a Motion animation down.`);
      if (facts.wide && uses2.includes('shadow')) return no('Its own shadow is written in colors that Motion can’t blend.');
      if (when === 'view' && (roams(enter) || (woven && boxed(woven, when)))) return no('Until it scrolls into view it waits outside of its place, or much smaller. Then something around it that stays in place has to notice that, and that would change your layout.');
      if (all.some(q => /\bLazyMotion\b/.test(q.text))) return no('This project loads Motion in parts (LazyMotion), so it isn’t certain that this one would run.');
      const busy = found.open.attributes.find(a => a.type === 'JSXAttribute' && /^(onDrag|onDragStart|onDragEnd|onAnimationStart)$/.test(nameOf(a.name as Node))); if (busy?.type === 'JSXAttribute') return no(`It uses ${nameOf(busy.name as Node)}, which means something else to Motion.`);
      if (also) { const mine = found.open.attributes.find(a => a.type === 'JSXSpreadAttribute' || /^(onPointerEnter|onPointerLeave|onPointerDown|onFocus|onBlur|onKeyDown|onAnimationComplete|onUpdate|onViewportEnter|initial|animate|variants)$/.test(nameOf(a.name as Node))); if (mine) return no(mine.type === 'JSXSpreadAttribute' ? 'It gets props from somewhere else, and they could take the place of what notices the mouse.' : `It uses ${nameOf(mine.name as Node)} itself, and the hover or press needs that too.`) }
      far(); const passes = found.open.attributes.some(a => a.type === 'JSXSpreadAttribute'), holder = hold?.hold ? named(`${kebab(name)}-${hover}`) : null, sheet = holder ? styles() : null, m: MotionCode & { keys?: Key[] } = also ? motionActs(enter, name, tagName, also, { ts, react: ctx.project.react, when, small: facts.small && !inList, taken: q => names.has(q), holds: holder, file: sheet?.name, alone: !!hold?.alone }) : motionFor(spec, name, tagName, { ts, react: ctx.project.react, when, small: facts.small && !inList, passes, taken: q => names.has(q) }), have = importsOf(ast), edits: Edit[] = [], fresh: string[] = [];
      const bring = (from: string[], wants: string[]) => { const missing = wants.filter(w => { const bareName = w.replace('type ', ''), had = have.get(bareName); if (!had) { if (names.has(bareName) && !/^type /.test(w)) no(`${bareName} means something else in this file.`); return true } if (!from.includes(had.from) || had.name !== bareName) no(`${bareName} means something else in this file.`); return had.type && !w.startsWith('type ') }); if (missing.length) fresh.push(`import { ${missing.join(', ')} } from ${quote}${from[0]}${quote}${semi ? ';' : ''}`) };
      bring([motion.from, 'motion/react', 'framer-motion'], m.imports.motion); if (m.imports.react.length) bring(['react'], m.imports.react);
      if (holder && sheet && m.keys) { sheet.write(held(firm(`[data-steady="${holder}"]`, 2), m.keys, k => VARS[k]![0], hold!.hold!)); if (sheet.bring) fresh.push(sheet.bring) }
      const body = m.body.split('\n').map(l => (l.startsWith('//') || l.trim().startsWith('//') ? l : quote === "'" ? l.replace(/"/g, "'") : l)).map(l => (semi ? l : l.replace(/;$/, ''))).join('\n');
      const gap = under !== null && !/^\r?\n[ \t]*(\r?\n|$)/.test(code.slice(under)) ? '\n' : ''; edits.push(add(`${fresh.join('\n')}${fresh.length ? '\n' : ''}\n${body}${gap}`), { at: found.open.name.start!, end: found.open.name.end!, text: m.tag }); const close = found.el.closingElement; if (close) edits.push({ at: close.name.start!, end: close.name.end!, text: m.tag });
      after = apply(code, edits);
    } else {
      if (also) {
        if (!only && rest.length) return no(`Its entrance ends different from how the element is by itself (${and([...new Set(rest.map(k => SAID[groupOf(enter, k)]))])}), and a hover or a press would have to go on from there. CSS alone can’t do that.`);
        if (does.some(g => MOVES.includes(g)) && facts.replies.some(g => (g === 'transform' ? facts.transform : g === 'translate' ? facts.translate : facts.turned))) return no('The project moves it on hover or press already, away from a place that is set in the same way. Yours can’t take the place of the one without the other.');
        if (does.some(g => MOVES.includes(g)) && facts.stirs) return no('It moves already at other moments, such as when something around it is hovered or when it opens, and the two would add up.');
        if (does.some(g => MOVES.includes(g)) && (facts.starts.length || facts.shown !== null || facts.appears || /(forwards|both)$/.test(facts.enters?.time ?? ''))) return no('This project moves it already when it appears or changes, and a hover or a press would get in the way of that.');
        if (!facts.slides) return no('Its own CSS transitions can’t be read, and they have to stay.');
      }
      if (only) { /* nothing happens when it appears */ } else if (facts.appears) return no('This project moves it already when it appears or changes, and the two movements can’t be told apart. Two at once would not look like the preview.');
      if (only) { /* the same */ } else if (facts.shown === '') return no('It stays on the page while it is hidden, and it isn’t certain how the project shows it. This would play when the page loads, and not when it shows.');
      if (facts.shown && facts.shifts && !only) return no('It has a transform on hover or press as well as one when it shows, and the two can’t be told apart.');
      if (facts.shown?.[0] === '.' && !new RegExp(`(?<![\\w-])${facts.shown.slice(1)}(?![\\w-])`).test(code)) return no('It stays on the page while it is hidden, and the class name that shows it isn’t written in this file.');
      if (facts.translate && !only && rest.some(k => k === 'x' || k === 'y')) return no('Its place is set with a shift of its own, and this animation ends somewhere else. The two can’t be kept apart.');
      const cls = named(`${kebab(name)}-${only ? hover : 'enter'}`);
      if (foreign === 'import') { const own = found.open.attributes.find(a => a.type === 'JSXAttribute' && a.name.name === 'className'); if (!passesOn(ast, tagName) && !(own && arrives(ast, own as Node, facts.classes))) return no(`<${tagName}> is ${importsOf(ast).has(rootOf(tagName)) ? '' : 'sometimes '}made by a package, and it isn’t certain that a class name given to it reaches this element.`) }
      if (facts.weight.way > 99 || ((also || facts.shown) && facts.weight.look > 99)) return no('Your styles for it use an id, and those win over anything a class name could add.');
      const resolve: Resolve = async from => { const at = await ctx.resolve(from, file); try { return at ? { file: at, code: readFileSync(at, 'utf8') } : null } catch { return null } };
      const got = await addClass(code, ast, found, cls, { ts, quote, eol, foreign: takesText(ast, tagName) ? null : foreign, resolve }); if (!got.edits) return no(got.why!);
      far(); const sheet = styles();
      const makes = does.some(g => MOVES.includes(g)) ? facts.replies : []; if (makes.length) tell.push('This project moves it already on hover or press. Yours takes the place of both. Anything else that changes then, such as a color, stays.');
      const reply = also && answersFor(enter, also, name, cls, facts.slides, only, facts.weight.look, makes, { hold: hold?.hold ?? null, alone: !!hold?.alone, shaped: facts.transform }); if (reply && !reply.ok) return no(reply.why); if (reply?.ok && reply.beats) { if (facts.enters || facts.animations.length) return no('It comes in with an animation of the project’s own, and on hover it would play another one. The first would play again every time the mouse leaves.'); tell.push('It comes back by itself, so in CSS it is an animation for as long as the mouse is there. If the mouse leaves early, it stops at once.') }
      const rule = [...(only ? [] : [cssFor(enter, name, cls, facts.translate, facts, facts.own, facts.small && !inList, facts.size, { translate: !!reply || facts.eased.includes('translate'), transform: !!reply || facts.eased.includes('transform') })]), ...(reply?.ok ? [reply.css] : [])].join('\n'); sheet.write(rule);
      after = apply(code, [...got.edits, ...(sheet.bring ? [add(sheet.bring)] : [])]);
    }
    const neat = await formatter(root); if (neat) { after = await neat(file, code, after); for (const c of changes) { const had = c.before?.toString() ?? null, now = await neat(c.file, had, c.after.toString()); c.after = Buffer.from(now); shown[changes.indexOf(c)].parts = diff(had ?? '', now) } }
    try { read(after, file) } catch { return no('The changed file wouldn’t be valid code, so nothing was saved.') } put(file, code, after);

    const many: Many | null = !shared ? null : { big: places ? `${places} places` : n > 1 ? `${n} on this page` : 'Every item', all: places ? `Save for all ${places} places` : n > 1 ? `Save for all ${n}` : 'Save for every item', text: `${inList ? `This code draws every item of a list${n > 1 && places ? `, ${n} on the page right now` : ''}.` : places ? '' : 'The same code draws all of these.'}${places ? ` It belongs to <${comp!.name}>, which is used in ${places} places in your code${uses.files.length > 1 ? `, in ${uses.files.length} files` : ''}${n > 1 && !inList ? `, ${n} of them on this page` : ''}.` : ''} Saving animates all of them${inList ? ', at the same time' : ''}, not only the one you picked.`.trim() };
    if (facts.widens) tell.push('It begins beyond the right edge of the page, so the page can get wider for that moment, with a scroll bar. If you see that, let it come from another side.');
    if (!only) {
    if (!motion && facts.starts.length) tell.push('This project moves it already when it appears. Your movement takes the place of that one. Anything else that it does then, such as a fade, stays.');
    if (!motion && facts.enters) tell.push(`${/-enter(-\d+)?-(moves|x|y|fades)$/.test(facts.enters.name) ? 'A movement that Syzygy saved before is on it' : 'This project moves it already when it appears'} (${facts.enters.name}). Your movement takes the place of that one${facts.enters.fades.length ? enter.opacity ? ', and so does its fade' : ', and it still fades like before' : ''}.${facts.enters.also.length ? ` What else that one does is lost: ${facts.enters.also.join(', ')}.` : ''}${facts.enters.gate ? facts.enters.same ? ' It goes away with the project’s own movement for that, which may not have shown before.' : ' The way it goes away stays.' : ''}`);
    if (!motion && facts.shown) tell.push(`It stays on the page while it is hidden, so this plays every time it shows (${facts.shown}).${facts.waits?.length || /\b(all|transform|translate|scale|rotate)\b/.test(facts.slides) ? ' If the project moves it then too, your movement takes the place of that one.' : ''}`);
    if (rest.length && enter.loop?.times !== 0) tell.push(`It ends different from how the element is by itself (${and([...new Set(rest.map(k => SAID[groupOf(enter, k)]))])}), and stays like that. Your own styles for that, such as on hover, don’t show any more.`);
    if (enter.loop?.times === 0) tell.push('It repeats for as long as it is on the page.');
    if (when === 'view') tell.push('It plays once, when 30% of it has scrolled into view. Until then it waits at its start.');
    }
    const both = does.filter(g => facts.states.includes(g) && !(MOVES.includes(g) && facts.replies.length)); if (!motion && both.length) tell.push(`The project already changes its ${and(both.map(g => SAID[g]))} at some moments, such as on hover. While ${hover === 'hover' ? 'the mouse is on it' : 'it is pressed'}, yours counts.`);
    if (uses2.some(g => g === 'background' || g === 'text')) tell.push('The colors are written as they are on the page now. If your project has another theme, such as a dark one, look at it there too.');
    if ([enter, ...(acts ?? []).map(a => a.on)].some(q => q.cast && !/^(none)?$/.test(q.cast.own)) && uses2.includes('shadow')) tell.push('The shadow is written with the colors it has on the page now. If your project has another theme, such as a dark one, look at it there too.');
    if (facts.within) tell.push('Something around it has an animation as well. When both play at once, this one moves along with that.');
    if (ask.css && ctx.project.motion) tell.push('This is CSS, although the project has Motion.');
    return { ok: true, files: [...shown].reverse(), tell, many, how: motion ? 'motion' : 'css', name, see: only ? hover : null, changes, smaller: less ? hold?.smaller ?? null : null };
  } catch (e) {
    if (!(e instanceof Unsure)) throw e; const more = ask.words && (ask.over.length || ask.acts.when !== 'load' || ask.acts.also || left(spec, facts.own).length || spec.palette) ? ask.words : null, code = more ? (ctx.project.motion?.able ? /* under the name it has in this project */ more.motion.replaceAll('motion/react', ctx.project.motion.from) : /* `.row` or `.button` may mean something in the project already */ more.css.replace(new RegExp(`\\.${kebab(ask.name)}(?![\\w-])`, 'g'), `.${kebab(ask.name)}-animated`)) : cssFor(spec, name, `${kebab(name)}-enter`, facts.translate, { starts: [], shown: null, slides: '', enters: null }, facts.own), at = place ? `In ${where}${snippet ? `:\n\n    ${snippet}\n` : '.'}` : near ? `I don’t know the exact place. It is drawn somewhere inside ${near.file}, line ${near.line}. On the page it is a <${facts.tag}>${facts.classes.length ? ` with the classes “${facts.classes.slice(0, 12).join(' ')}”` : ''}.` : inner ? `I don’t know the exact place. What is inside it is written in ${inner.file}, line ${inner.line}, so look at what is around that. On the page it is a <${facts.tag}>${facts.classes.length ? ` with the classes “${facts.classes.slice(0, 12).join(' ')}”` : ''}.` : `I don’t know the place. On the page it is a <${facts.tag}>${facts.classes.length ? ` with the classes “${facts.classes.slice(0, 12).join(' ')}”` : ''}.`;
    const css = !!motion && !!place && (await plan({ ...ask, css: true }, ctx)).ok;
    return { ok: false, why: e.message, css, smaller, where: place ? where : near ? `I can’t tell the exact line. It is somewhere inside what begins in ${near.file}, line ${near.line}` : inner ? `I can’t tell the exact line. It is around ${inner.file}, line ${inner.line}` : 'I can’t tell where it is written.', code, note: `Add an animation to one element of this React project.\n\n${at}\n\nSyzygy didn’t save it by itself: ${e.message}${shared ? `\n\n${shared}` : ''}\n\nWhat it should do:\n${(more?.note ?? toNote(spec, name)).trim()}\n\nKeep its classes, styles, props, refs, events and other animations. ${ctx.project.motion ? `The project has ${ctx.project.motion.from} ${ctx.project.motion.version}, so use that if it fits.` : 'The project doesn’t have Motion, so use CSS and install nothing.'} The same animation as ${more && ctx.project.motion?.able ? 'code for Motion' : 'CSS'}:\n\n${code}` };
  }
}
/** Is one of the class names in this code on the element? Also those of a list of variants next to it, and those of a CSS module. */
function arrives(ast: File, own: Node, classes: string[]) {
  if (written(own).some(c => classes.includes(c))) return true; const names = new Set<string>(), imports = importsOf(ast); let ok = false; walk(own, n => { if (n.type === 'Identifier') names.add(n.name); if (n.type === 'MemberExpression' && n.object.type === 'Identifier' && /\.module\.\w+$/.test(imports.get(n.object.name)?.from ?? '')) { const k = nameOf(n.property as Node); ok ||= k.length > 2 && classes.some(c => c.includes(k)) } });
  walk(ast.program, n => { if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && names.has(n.id.name) && n.init && !/Function/.test(n.init.type)) ok ||= written(n.init as Node).some(c => classes.includes(c)) }); return ok;
}
/** How the project writes its imports, for a file that has none. */
function habits(all: string[]) { let single = 0, bare = 0, n = 0; for (const t of all) { const m = /^import [^;'"]*(['"])[^'"\n]+\1(;?)[ \t]*$/m.exec(t); if (!m) continue; n++; if (m[1] === "'") single++; if (!m[2]) bare++ } return { quote: single * 2 > n ? "'" : '"', semi: bare * 2 <= n } }
const styled = ({ open }: Found) => { const s = styleOf(open); let has = false; if (s) walk(s, n => { if (n.type === 'ObjectProperty' && /^(transform|translate|rotate|scale)$/.test(nameOf(n.key as Node))) has = true }); return has };
/** `<motion.div className="a">` that moves nothing is a plain `<div>`. Only with attributes that mean the same to both. */
function bare(ast: File, { open }: Found): string | null { const n = nameOf(open.name), [, html] = n.split('.'); return html && /^[a-z]/.test(html) && motionPart(ast, n) && importsOf(ast).get(rootOf(n))!.name === 'motion' && open.attributes.every(a => a.type === 'JSXAttribute' && /^(className|id|key|ref|role|tabIndex|title|href|target|rel|type|disabled|alt|src|on(Click|DoubleClick|Mouse\w+|Pointer\w+|Touch\w+|Key\w+|Focus|Blur|Change|Submit|Scroll)|(aria|data)-.+)$/.test(a.name.type === 'JSXNamespacedName' ? '' : a.name.name)) ? html : null }
const motionPart = (ast: File, name: string) => /^(motion|framer-motion)(\/|$)/.test(importsOf(ast).get(rootOf(name))?.from ?? '');
/** Is every bracket in this CSS closed, so that something can come after it? */
function closed(css: string) { let deep = 0; for (const [c] of css.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '').matchAll(/[{}]/g)) if ((deep += c === '{' ? 1 : -1) < 0) return false; return deep === 0 && (css.split('/*').length === css.split('*/').length) }
/** How often a component is used in the project, also under another name. Names in comments and types don't count, and neither does something else with the same name. */
async function used(all: { file: string; text: string }[], name: string, home: string, ctx: Ctx): Promise<{ n: number; files: string[] }> {
  const stem = path.basename(home).replace(/\.[jt]sx?$/, ''), files: string[] = []; let n = 0;
  for (const q of all) {
    if (!isCode(q.file) || !(q.text.includes(name) || q.text.includes(stem))) continue; let ast: File; try { ast = read(q.text, q.file) } catch { continue } // code that can't be read doesn't use it
    const imports = importsOf(ast), mine = new Set<string>(imports.has(name) ? [] : [name]); for (const [local, i] of imports) { if (i.type || (!/^[./]/.test(i.from) && ctx.project.isPackage(packageOf(i.from)))) continue; if (local === name || i.name === name || (i.name === 'default' && await ctx.resolve(i.from, q.file).catch(() => null) === home)) mine.add(local) }
    const was = n; walk(ast.program, e => { if (e.type === 'JSXOpeningElement' && mine.has(nameOf(e.name))) n++ }); if (n > was) files.push(path.relative(ctx.project.root, q.file).split(path.sep).join('/'));
  } return { n, files };
}
