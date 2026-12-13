// Builds pieces of a page. Whatever is put into html`...` is escaped, so a name such as <b>Maya</b> is shown, never run.
//   html`<p>${name}</p>`                         text, escaped
//   html`<ul>${list.map(one => html`<li>${one}</li>`)}</ul>`     other pieces and lists of them stay as they are
//   ${value && html`...`}                        false, null and undefined show nothing
// Put values between tags or inside "quoted" attributes only.
class Piece { constructor(text) { this.text = text; } }

const SIGNS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const show = value => (value instanceof Piece ? value.text : Array.isArray(value) ? value.map(show).join('')
  : value === null || value === undefined || value === false ? '' : String(value).replace(/[&<>"']/g, sign => SIGNS[sign]));

export const html = (parts, ...values) => new Piece(parts.map((part, i) => part + (i < values.length ? show(values[i]) : '')).join(''));
export function draw(element, piece) {
  if (!(piece instanceof Piece)) throw new TypeError('draw() takes only what html`...` made.');
  element.innerHTML = piece.text;
}

// Finding things on the page. They answer "any", so that `npm run check` doesn't ask at every step what kind of element it is.
/** @param {string} id @returns {any} */
export const $ = id => document.getElementById(id);
/** @param {string} selector @param {any} [within] @returns {any} */
export const find = (selector, within = document) => within.querySelector(selector);
/** The element that was tapped, or the one around it that fits. @param {any} event @param {string} selector @returns {any} */
export const tapped = (event, selector) => event.target.closest(selector);
