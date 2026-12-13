// Changes the page without building it anew: what stays the same stays the same element, so nothing that's open, focused or being tapped is lost.
// Elements with a data-key are recognised by it, all others by their order.
import { draw } from '../shared/html.js';

const keyOf = node => node.dataset?.key;

function become(live, next) {
  if (live.nodeType !== Node.ELEMENT_NODE) { if (live.nodeValue !== next.nodeValue) live.nodeValue = next.nodeValue; return; }
  for (const { name } of [...live.attributes]) if (!next.hasAttribute(name)) live.removeAttribute(name);
  for (const { name, value } of next.attributes) if (live.getAttribute(name) !== value) live.setAttribute(name, value);
  children(live, next);
}
function children(live, next) {
  const wanted = new Set([...next.children].map(keyOf)), known = new Map();
  for (const child of [...live.children]) if (keyOf(child)) { if (wanted.has(keyOf(child))) known.set(keyOf(child), child); else child.remove(); }
  let at = live.firstChild;
  for (const want of [...next.childNodes]) {
    const key = keyOf(want), have = key ? known.get(key) : at && !keyOf(at) ? at : null;
    if (!have || have.nodeName !== want.nodeName) { live.insertBefore(want, at); continue; }
    if (have === at) at = at.nextSibling; else live.insertBefore(have, at);
    become(have, want);
  }
  while (at) { const after = at.nextSibling; at.remove(); at = after; }
}
export function patch(element, piece) {
  const next = element.cloneNode(false);
  draw(next, piece);
  children(element, next);
}
