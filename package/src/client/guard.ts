// Stands in front of the page. While Syzygy is off, everything passes. While it is on, the page hears nothing of the mouse
// and the keyboard. And what happens on Syzygy itself is never heard by the page, so an open menu stays open.
const TYPES = ['pointerdown', 'pointerup', 'pointermove', 'pointerrawupdate', 'pointercancel', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave', 'gotpointercapture', 'lostpointercapture', 'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave', 'click', 'dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'dragstart', 'keydown', 'keyup', 'keypress'] as const, FOCUS = ['focusin', 'focusout', 'focus', 'blur'] as const;
export const guard: { host: HTMLElement | null; /** What gets everything while it is on. */ sink: ((e: Event) => void) | null; /** Something else is in front now. */ again: () => void } = { host: null, sink: null, again: () => {} };

const inner = (e: Event) => e.composedPath()[0], own = (t: EventTarget | null | undefined) => !!guard.host && t instanceof Node && (t === guard.host || t.getRootNode() === guard.host.shadowRoot);
const FIELDS = ['bubbles', 'cancelable', 'detail', 'screenX', 'screenY', 'clientX', 'clientY', 'ctrlKey', 'shiftKey', 'altKey', 'metaKey', 'button', 'buttons', 'pointerId', 'width', 'height', 'pressure', 'pointerType', 'isPrimary', 'key', 'code', 'location', 'repeat', 'isComposing'];
/** Made here. Firefox lets some of them out all the same: those stop at the door. */
const copies = new WeakSet<Event>(), back = (e: Event) => copies.has(e) && (e.stopImmediatePropagation(), true);
/** The same event, but it never leaves Syzygy. */
function pass(e: Event, to: EventTarget) {
  const init: Record<string, unknown> = { composed: false, view: window }; for (const k of FIELDS) if (k in e) init[k] = (e as unknown as Record<string, unknown>)[k]; const more = (e as MouseEvent).relatedTarget; if (more && own(more)) init.relatedTarget = more;
  const copy = new (e.constructor as typeof Event)(e.type, init); copies.add(copy); Object.defineProperty(copy, 'timeStamp', { value: e.timeStamp }); if (!to.dispatchEvent(copy)) e.preventDefault();
}
/** Fields need the real thing, or they would do everything twice. */
const field = (t: EventTarget) => t instanceof Element && !!t.closest('input, select, textarea, label');

/** A popover of the browser's own closes on every press outside it, and nothing can hold that back. So when the press was meant for Syzygy, it is opened again at once. */
let open: HTMLElement[] = []; const reopen = () => { const shut = open.filter(p => p.isConnected && !p.matches(':popover-open')); for (const p of shut) try { p.showPopover() } catch { /* it can't be opened any more */ } if (shut.length) guard.again() };
const popovers = (type: string) => { if (type === 'pointerdown') open = [...document.querySelectorAll<HTMLElement>('[popover]')].filter(p => p !== guard.host && p.popover !== 'manual' && p.matches(':popover-open')); else if (open.length && type === 'pointerup') { reopen(); setTimeout(reopen) } else if (type === 'click') { reopen(); open = [] } };
for (const type of TYPES) window.addEventListener(type, e => {
  if (back(e)) return;
  const t = inner(e), mine = own(t); if (!mine && !guard.sink) return; const glass = t instanceof Element && t.classList.contains('glass'), panel = mine && !glass;
  popovers(type); guard.sink?.(e); e.stopImmediatePropagation();
  if (panel) { pass(e, t); /* The page keeps the focus, so nothing in it closes. */ if (type === 'mousedown' && !field(t)) e.preventDefault() }
}, { capture: true });
// Focus that goes to Syzygy or comes back from it isn't news for the page.
for (const type of FOCUS) window.addEventListener(type, e => { if (back(e)) return; const t = inner(e); if (e.target === window) return; if (own(t)) { e.stopImmediatePropagation(); pass(e, t) } else if (own((e as FocusEvent).relatedTarget)) e.stopImmediatePropagation() }, { capture: true });
