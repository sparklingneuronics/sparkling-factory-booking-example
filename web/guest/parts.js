// Small things that both guest pages use.
import { ApiError } from '../shared/api.js';
import { $, draw, find, html } from '../shared/html.js';
import { telling } from './telling.js';

const PICTURES = {
  clock: html`<circle cx="8" cy="8" r="6"/><path d="M8 4.500V8l2.500 1.500"/>`, coming: html`<path d="M2 8h9M7.500 4 11.500 8l-4 4M14 3v10"/>`, check: html`<path d="m2.500 8.500 3.500 3.500 7.500-8"/>`,
  kept: html`<path d="M4 2h8M4 14h8M5 2c0 4 6 4 6 12M11 2c0 4-6 4-6 12"/>`, careful: html`<circle cx="8" cy="8" r="6.500"/><path d="M8 4.500v4.200M8 11v.4"/>`,
  question: html`<path d="M5.500 6a2.500 2.500 0 1 1 3.600 2.200c-.8.4-1.100.9-1.100 1.600M8 12.300v.4"/>`, gone: html`<path d="m4 4 8 8M12 4l-8 8"/>`, window: html`<path d="M3 2h10v12H3zM8 2v12M3 8h10"/>`,
};
export const icon = name => html`<svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PICTURES[name]}</svg>`;

// Where a booking stands, in a word or two.
export const chip = answer => { const { booking: one } = answer, { label, icon: picture } = telling(answer); return html`<span class="chip is-${one.timeOver ? 'over' : one.state}">${icon(picture)}${label}</span>`; };

// Draws only what has changed, and keeps the focus where it was. Otherwise VoiceOver and the keyboard would lose their place every few seconds.
// What can have the focus needs an id. Is it gone or switched off, the heading gets the focus, or else the whole part (tabindex="-1").
const drawn = new WeakMap();
export function update(element, piece) {
  if (drawn.get(element) === piece.text) return;
  const focused = element.contains(document.activeElement) && document.activeElement;
  draw(element, piece); drawn.set(element, piece.text);
  if (!focused) return;
  const again = focused.id && $(focused.id);
  (again && !again.disabled ? again : find('h1', element) ?? element).focus({ preventScroll: true });
}

// Tells VoiceOver what has changed. The page itself shows it too.
export function say(text) {
  $('said').textContent = '';
  if (text) setTimeout(() => { $('said').textContent = text; }, 100);       // after the focus has moved, and also when the same words come twice
}

// Wherever a page says to call: with the number, as a link.
export const callUs = phone => html`call us on <a class="call" href="tel:${phone.replace(/[^\d+]/g, '')}">${phone}</a>`;

// Why there was no proper answer, calmly. Anything else is a fault in our own page and belongs in the console.
export function trouble(error) {
  if (!(error instanceof ApiError)) throw error;
  return error.status ? 'Something went wrong on our side.' : "We can't reach the restaurant just now.";
}
