// Writes an animation as code for GSAP, for pages without React. It has its own timelines, so it can turn round halfway like Motion.
import { NORMAL, PROPS, type Pose, type Spec, type Track } from './types.ts';
import { first, last, settle, still, stop, total } from './play.ts';
import { even } from './layers.ts'; import { describe } from './understand.ts'; import { draw, placed, read } from './paint.ts';
import { complete, returns, roams, type Trigger } from './trigger.ts';
import { answers, bare, boxed, deeds, ENDS, manners, weave, type Also, type Deed } from './both.ts';
import { after, called, filled, kebab, lineOf, LINEAR, matched, n, onText, order, ordered, pascal, same, sec, START, VARS, whom, write, type Group } from './export.ts';

type Key = keyof Pose; const KEYS: Key[] = ['x', 'y', ...PROPS], NAMES: Partial<Record<Key, string>> = { rotate: 'rotation' };
type Pair = [prop: string, value: string]; const object = (all: Pair[]) => `{ ${all.map(q => q.join(': ')).join(', ')} }`;

/** What every file needs, for what is in it. */
export function gsapHead(body: string): string {
  const plugins = [...(body.includes('curve(') ? ['CustomEase'] : []), ...(body.includes('SplitText') ? ['SplitText'] : [])];
  return `// npm install gsap
import gsap from "gsap";
${plugins.map(p => `import { ${p} } from "gsap/${p}";\n`).join('')}${plugins.length ? `
gsap.registerPlugin(${plugins.join(', ')});` : ''}
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
${body.includes('curve(') ? 'const curves = {}, curve = (points) => (curves[points] ??= CustomEase.create("", points));\n' : ''}${body.includes('spring(') ? `/** \`visual\` is when it first looks finished, \`time\` is when it rests. In seconds. */
const spring = (bounce, visual, time) => (u) => {
  const z = Math.max(1 - bounce, 0.05), w = (2 * Math.PI) / (visual * 1.2), t = u * time, d = w * Math.sqrt(Math.max(0, 1 - z * z));
  if (u >= 1) return 1;
  if (z >= 1) return 1 - Math.exp(-w * t) * (1 + w * t);
  return 1 - Math.exp(-z * w * t) * (((z * w) / d) * Math.sin(d * t) + Math.cos(d * t));
};
` : ''}`;
}
export const toGsap = (...a: Parameters<typeof gsapBody>) => { const body = gsapBody(...a); return `${gsapHead(body)}\n${body}` };

/** The animation without what every file needs. */
export function gsapBody(from: Spec, name = 'Card', group?: Group, goes?: Spec | null, when: Trigger = 'load', also?: Also | null): string {
  const w = also ? weave(from, goes, also, when === 'open') : null, [spec, exit0] = w ? [w.enter, w.exit] : matched(from, goes), waits = returns(when), both = !!exit0 && (waits || when === 'open'), whole = both && !w ? complete(spec, exit0) : spec, s = whole.loop ? even(whole) : whole, exit = exit0 && when === 'open' && !w ? complete(exit0, spec) : exit0;
  const has = (q: Spec, k: Key) => { const t = lineOf(q, k)?.track; return !!t && !(still(t) && first(t) === NORMAL[k]) && !(k === 'radius' && first(t) < 0) }, used = w ? w.all : KEYS.filter(k => has(s, k) || (exit && has(exit, k))), shape = ordered(used, true), fill = filled(s) || filled(exit) || (!!w && deeds(w).some(q => filled(q.spec))), text = group?.text;
  /** The colors of a gradient, each as a variable: GSAP can't blend a whole gradient evenly. */
  const parts = (c: string): Pair[] => { const f = read(c), p = placed(f); return [...p.map((v, i): Pair => [`"--${f.kind === 'linear' ? 'angle' : i ? 'down' : 'across'}"`, `"${v}"`]), ...f.stops.flatMap((q, i): Pair[] => [[`"--color-${i + 1}"`, `"${q.color}"`], [`"--stop-${i + 1}"`, `"${n(q.at, 2)}%"`]])] };
  const say = (q: Spec, k: Key, v: number): Pair[] => { if (shape && VARS[k]) { const [nm, unit] = VARS[k]!; return [[`"${nm}"`, unit ? `"${n(v)}${unit}"` : n(v)]] } if (k === 'color' && fill) return parts(q.palette![Math.round(v)]); const w = write(q, k, v, k === 'color'); return [[NAMES[k] ?? called(q, k), ['color', 'blur', 'shadow', 'reveal'].includes(k) ? `"${w}"` : w]] };
  const paletteOf = (s.color && s) || (exit?.color && exit) || null, one = fill ? read(paletteOf!.palette![0]) : null, origin = s.origin ?? exit?.origin;
  const look: Pair[] = [...(shape ? [['transform', `"${shape}"`] as Pair] : []), ...(origin ? [['transformOrigin', `"${origin.map(v => `${n(v)}%`).join(' ')}"`] as Pair] : []), ...(one ? [['backgroundImage', `"${draw(one.kind, one.kind === 'linear' ? ['var(--angle)'] : ['var(--across)', 'var(--down)'], one.stops.map((_, i) => [`var(--color-${i + 1})`, `var(--stop-${i + 1})`]))}"`] as Pair] : []), ...(onText(s, exit, ...(w ? deeds(w).map(q => q.spec) : [])) ? [['backgroundClip', '"text"'], ['webkitTextFillColor', '"transparent"']] as Pair[] : [])];
  /** One way, as a timeline. A value that is left out stays as it is. */
  const line = (q: Spec, turns: boolean, keys = used, alone = false) => {
    const off = q.delay ?? 0, all: { at: number; long: number; ease: string; props: Pair[] }[] = [], put = (at: number, long: number, ease: string, props: Pair[]) => { const had = all.find(p => p.ease === ease && Math.abs(p.at - at) < 5e-4 && Math.abs(p.long - long) < 5e-4 && !p.props.some(a => props.some(b => a[0] === b[0]))); if (had) had.props.push(...props); else all.push({ at, long, ease, props }) }, curve = (e: number[]) => (same(e as typeof LINEAR, LINEAR) ? '"none"' : `curve("${e.map(v => n(v, 2)).join(',')}")`);
    for (const k of keys) {
      const l = lineOf(q, k); if (!l || (k === 'radius' && first(l.track) < 0) || (still(l.track) && !turns)) continue; const at = l.delay - off, t: Track = l.track;
      if (t.kind === 'spring') { const long = settle(t.bounce, t.visual); put(at, long, `spring(${n(t.bounce, 2)}, ${n(t.visual, 4)}, ${n(long, 4)})`, say(q, k, t.to)) } else if (t.kind === 'ease') put(at, l.duration, curve(t.ease), say(q, k, t.to));
      else for (let i = 1; i < t.values.length; i++) if (t.values[i] !== t.values[i - 1] || (i === 1 && turns)) put(at + t.times[i - 1] * l.duration, (t.times[i] - t.times[i - 1]) * l.duration, curve(t.eases[i - 1]), say(q, k, t.values[i]));
    }
    all.sort((a, b) => a.at - b.at); const long = Math.max(0, ...all.map(q => q.at + q.long)), T = total(q), late = [...(off ? [sec(off)] : []), ...(group && !alone ? [`order * ${sec(group.gap)}`] : [])].join(' + '), opts = [...(late ? [`delay: ${late}`] : []), ...(q.loop ? [`repeat: ${q.loop.times ? q.loop.times - 1 : -1}`, ...(q.loop.back ? ['yoyo: true'] : [])] : [])];
    return `gsap.timeline(${opts.length ? `{ ${opts.join(', ')} }` : ''})${all.map(a => `\n    .to(el, { ${a.props.map(p => p.join(': ')).join(', ')}, duration: ${n(a.long, 4)}, ease: ${a.ease} }, ${n(a.at, 4)})`).join('')}${T - long > (q.loop ? 5e-4 : 0.01) ? `\n    .to({}, { duration: ${sec(T)} }, 0)` : ''}`;
  };
  const begins = used.flatMap(k => { const l = lineOf(s, k), v = l && first(l.track); if (v === undefined || (k === 'radius' && v < 0)) return shape && VARS[k] ? say(s, k, NORMAL[k]) : k === 'color' && fill ? say(exit!, k, 0) : []; return say(s, k, v) }), rests = used.flatMap(k => { const l = lineOf(s, k); if (!l || (k === 'radius' && first(l.track) < 0)) return shape && VARS[k] ? say(s, k, NORMAL[k]) : k === 'color' && fill ? say(exit!, k, 0) : []; return say(s, k, stop(s) ? last(l.track) : first(l.track)) });
  // The way out can begin somewhere else than where the way in ended. Then it jumps there first, like the preview.
  const jumps = exit && !both ? used.flatMap(k => { const l = lineOf(exit, k); if (k === 'color') { if (!l) return []; const c = exit.palette![Math.round(first(l.track))]; return !s.color || c !== s.palette![Math.round(after(s, 'color'))] ? say(exit, k, first(l.track)) : [] } const v = l ? first(l.track) : NORMAL[k], was = lineOf(s, k) ? after(s, k) : NORMAL[k]; return v < 0 && k === 'radius' ? [] : Math.abs(v - was) > 5e-4 || (l && !lineOf(s, k) && ['blur', 'shadow', 'reveal'].includes(k)) /* there is nothing to go on from */ ? say(exit, k, v) : [] }) : [];
  const id = kebab(name), C = pascal(name), me = C.replace(/^./, c => c.toLowerCase()).replace(/^(?=\d)/, '_'), away = w ? boxed(w, when) : !text && (when === 'hover' || when === 'view') && roams(s, exit), turn = !!group && !text, places = turn && group.places && group.places.some((p, i) => p !== i) ? `[${group.places.join(', ')}][i]` : 'i', it = text ? `el.${text.by}s` : 'el', args = group ? '(el, order)' : '(el)', loop = !!s.loop;
  const go = (way: string) => (text ? `${it}.reduce((all, one, i) => all.add(${me}.${way}(one, i), 0), gsap.timeline())` : `${me}.${way}(el${turn ? `, ${places}` : ''})`), set = (what: string) => `gsap.set(${it}, ${me}.${what});`;
  const prepare = [...(text ? [`el.${text.by}s = SplitText.create(el, { type: "${text.by === 'word' ? 'words' : 'words,chars'}" }).${text.by === 'word' ? 'words' : 'chars'};`] : []), ...(look.length ? [text ? `${it}.forEach(one => Object.assign(one.style, ${me}.look));` : `Object.assign(el.style, ${me}.look);`] : [])], area = away ? 'el.parentElement' : 'el', mouse = 'e.pointerType !== "touch" && ';
  const starts = (on: string, over?: string) => when === 'hover' ? [`${area}.addEventListener("pointerenter", e => ${mouse}${on});`, ...(over ? [`${area}.addEventListener("pointerleave", () => ${over});`] : []), `el.addEventListener("focusin", e => e.target.matches(":focus-visible") && ${on});`, ...(over ? [`el.addEventListener("focusout", () => ${over});`] : [])] : [`el.addEventListener("pointerdown", () => ${on});`, `el.addEventListener("keydown", e => (e.key === "Enter" || e.key === " ") && !e.repeat && ${on});`, ...(over ? [`for (const end of ["pointerup", "pointercancel", "keyup"]) window.addEventListener(end, () => ${over});`] : [])], button = `document.querySelector(".open-${id}").addEventListener("click", () => `;
  const doors = when === 'open', none = !!w && bare(w, when), acts = w ? deeds(w) : [], shared = w?.shared ?? [], hovers = acts.filter(q => q.name === 'hover' || q.name === 'unhover'), presses = acts.filter(q => !hovers.includes(q) && q.name !== 'releaseOver');
  // Three timelines that don't get in each other's way: what only the hover changes, what only the press changes, and what both do.
  const lane = (nm: string, why: string, all: Deed[], pick: (q: Deed) => Key[]) => { const use = all.filter(q => pick(q).length); return use.length ? { nm, text: `
  ${nm}: { // ${why}${use.map(q => { const l = line(q.spec, true, pick(q), true); return `\n    ${q.name}: (el) => ${q.spec.loop ? `{\n      gsap.set(el, ${object(pick(q).flatMap(k => say(q.spec, k, first(lineOf(q.spec, k)!.track))))}); // what repeats begins at its own start\n      return ${l.replace(/\n/g, '\n    ')};\n    }` : l.replace(/\n/g, '\n  ')},` }).join('')}
  },`, held: `
    ${nm}: { ${use.map(q => `${q.name}: ${object(pick(q).flatMap(k => { const l = lineOf(q.spec, k)!; return say(q.spec, k, stop(q.spec) ? last(l.track) : first(l.track)) }))}`).join(', ')} },` } : null }, alone = (q: Deed) => q.keys.filter(k => !shared.includes(k)), lanes = [lane('hover', shared.length ? 'what only the hover changes' : 'while the mouse is on it, and back', hovers, alone), lane('press', shared.length ? 'what only the press changes' : 'while it is pressed, and back', presses, alone), lane('both', 'what both change', acts, () => shared)].filter(q => !!q), L = (nm: string) => lanes.some(q => q.nm === nm);
  const kills = '  for (const lane in live) live[lane].kill();', live = w ? ['const live = {}; // what plays now', `let there = ${none}${w.hover ? ', mouse = false, focus = false' : ''}, over = false, down = false${doors ? ', open = false' : ''};`, 'const play = (lane, what) => {', '  live[lane]?.kill();', `  if (calm) return void gsap.set(el, ${me}.held[lane][what]);`, `  live[lane] = ${me}[lane][what](el); // from wherever it is`, '};',
      ...(w.hover ? ['const answer = () => {', '  const what = over ? "hover" : "unhover";', ...(L('hover') ? ['  play("hover", what);'] : []), ...(L('both') ? ['  if (!down) play("both", what);'] : []), '};', 'const hover = () => {', '  if (over === (mouse || focus)) return;', '  over = !over;', '  if (there) answer();', '};'] : []),
      ...(w.press ? ['const push = () => {', ...(L('press') ? ['  play("press", down ? "press" : "release");'] : []), ...(L('both') ? ['  play("both", down ? "press" : over ? "releaseOver" : "release");'] : []), '};', 'const press = (on) => {', '  if (on === down) return;', '  down = on;', '  if (there) push();', '};'] : []),
      ...(none ? [] : ['const arrive = () => { // first it arrives, then it answers', '  there = true;', ...(w.hover ? ['  if (over) answer();'] : []), ...(w.press ? ['  if (down) push();'] : []), '};', 'const enter = () => {', '  if (calm) {', `    ${set('rest')}`, '    return arrive();', '  }', `  live.all = ${go('enter')}.eventCallback("onComplete", arrive);`, '};']),
      ...(exit ? ['const leave = (done) => {', '  there = false;', kills, '  if (calm) return done();', `  live.all = ${go('leave')}.eventCallback("onComplete", done);`, '};'] : []), none ? set('rest') : `if (!calm) ${set('start')}`,
      ...(w.hover ? [`${area}.addEventListener("pointerenter", e => { mouse = e.pointerType !== "touch"; hover(); });`, `${area}.addEventListener("pointerleave", () => { mouse = false; hover(); });`, 'el.addEventListener("focusin", e => { focus = e.target.matches(":focus-visible"); hover(); });', 'el.addEventListener("focusout", () => { focus = false; hover(); });'] : []),
      ...(w.press ? ['el.addEventListener("pointerdown", e => e.button === 0 && press(true));', 'el.addEventListener("keydown", e => (e.key === "Enter" || e.key === " ") && press(true));', `for (const end of ${ENDS}) window.addEventListener(end, () => press(false)); // also outside of it`] : []),
      ...(doors ? ['const flip = () => { // what opens and closes it', '  open = !open;', ...(exit ? ['  if (!open) return leave(() => { el.hidden = true; });', kills, loop ? `  if (!calm) ${set('start')} // what repeats begins at its own start` : `  if (el.hidden && !calm) ${set('start')} // otherwise it goes on from where it is`, '  el.hidden = false;', '  enter();'] : [kills, '  there = false;', '  el.hidden = !open;', '  if (!open) return;', `  if (!calm) ${set('start')}`, '  enter();']), '};', `document.querySelector(".open-${id}").addEventListener("click", flip);`, 'if (!el.hidden) { open = true; enter(); }'] : when === 'view' ? ['new IntersectionObserver(([e], me) => {', '  if (!e.isIntersecting) return;', '  me.disconnect();', '  enter();', `}, { threshold: 0.3 }).observe(${area});`] : none ? [] : ['enter();']), ...(exit && !doors ? ['leaves.set(el, leave);'] : [])] : null, run = live ? live : both ? [`let on = false, now;`, `const go = (want) => {`, `  if (want === on) return;`, `  on = want;`, ...(doors ? ['  if (on) el.hidden = false;'] : []), `  if (calm) {`, ...(doors ? [`    ${set('rest')}`, '    el.hidden = !on;'] : [`    gsap.set(${it}, on ? ${me}.rest : ${me}.start);`]), '    return;', '  }', `  const fresh = !now || now.progress() === 1; // otherwise it goes on from where it is`, '  now?.kill();', `  if (on${loop ? '' : ' && fresh'}) ${set('start')}`, `  now = on ? ${go('enter')} : ${go('leave')};`, ...(doors ? ['  if (!on) now.eventCallback("onComplete", () => { el.hidden = true; });'] : []), '};', ...(doors ? [`${button}go(!on)); // what opens and closes it`, 'if (!el.hidden) go(true);'] : [set('start'), ...starts('go(true)', 'go(false)')])]
    : waits || doors ? ['let now;', 'const play = () => {', `  if (calm) return void ${set('rest')}`, '  now?.kill();', `  ${set('start')}`, `  now = ${go('enter')};`, '};', ...(doors ? [`${button}{ // what opens and closes it`, '  el.hidden = !el.hidden;', '  if (!el.hidden) play();', '});', 'if (!el.hidden) play();'] : [`if (!calm) ${set('start')}`, ...starts('play()')])]
    : [`if (calm) {`, `  ${set('rest')}`, `  ${turn ? 'return' : 'continue'};`, '}', set('start'), ...(when === 'view' ? [`new IntersectionObserver(([e], me) => {`, '  if (!e.isIntersecting) return;', '  me.disconnect();', `  ${go('enter')};`, `}, { threshold: 0.3 }).observe(${area});`] : [`${go('enter')};`])];
  return `${none ? '' : `// ${describe(s, whom(name, group))}`}${also ? `${START[when] ? `\n// ${START[when]!.replace(': set `open`', '')}` : ''}${[...answers(w!, whom(name, group)), ...manners(w!, none)].map((q, i) => `${none && !i ? '' : '\n'}// ${q}`).join('')}` : START[when] ? `\n// ${both && waits ? `It plays ${when === 'hover' ? 'while the mouse is on it' : 'while it is pressed'}, and goes back when that ends.` : START[when]!.replace(': set `open`', '')}` : ''}${away ? `\n// Put the element in a box of its own, which stays in place: <div><div class="${id}">…</div></div>` : ''}${turn ? `\n// In this order: ${order(group)}.` : ''}
const ${me} = {${look.length ? `\n  look: ${object(look)},` : ''}
${none ? '' : `  start: ${object(begins)},\n`}  rest: ${object(rests)},${none ? '' : `
  enter: ${args} => ${line(s, both && (!w || !!exit))},`}${lanes.map(q => q.text).join('')}${w ? `
  held: { // with reduced motion${lanes.map(q => q.held).join('')}
  },` : ''}${exit ? `
  // On its way ${waits ? 'back' : 'out'}: ${describe(exit, whom(name, group))}
  leave: ${args} => ${line(exit, both || !!w)},` : ''}
};${w && exit && !both ? `
const ${me}Leaves = new WeakMap();` : ''}
${turn ? `document.querySelectorAll(".${id}").forEach((el, i) => {` : `for (const el of document.querySelectorAll(".${id}")) {`}
${[...prepare, ...run].map(l => `  ${l.replace(/^leaves\./, `${me}Leaves.`)}`).join('\n')}
}${turn ? ');' : ''}${w && exit && !both ? `

/** Plays the way out, then takes it off the page. */
export const remove${C} = (el) => ${me}Leaves.get(el)(() => el.remove());` : exit && !both ? `
/** Plays the way out, then takes it off the page. */
export function remove${C}(el${turn ? ', i = 0' : ''}) {
  if (calm) return el.remove();
  gsap.killTweensOf(${it});${jumps.length ? `\n  gsap.set(${it}, ${object(jumps)});` : ''}
  ${go('leave')}.eventCallback("onComplete", () => el.remove());
}` : ''}
`;
}
