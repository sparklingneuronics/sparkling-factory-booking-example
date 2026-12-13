// The guest's own booking, in a first plain version: shows it and keeps it fresh. "I'm running late" and cancelling come with the finished page.
import { get, keepFresh } from '/shared/api.js';
import { $, draw, find, html } from '/shared/html.js';
import { dayName, people } from '/shared/words.js';

const link = location.pathname.split('/')[2], box = $('booking');
const TITLES = {
  asked: 'Waiting for an answer', booked: "You're booked", due: "We're expecting you", late: "We're expecting you", kept: 'Your table is kept a little longer', decide: "We can't promise your table any more",
  seated: 'Enjoy your evening', left: 'Thank you', given: 'Your table is no longer held', cancelled: 'Your booking is cancelled', declined: "Sorry, we can't seat you then", over: 'That evening is over',
};
const show = ({ booking: one }) => draw(box, html`
  <span class="chip is-${one.state}">${TITLES[one.state]}</span>
  <h1>${TITLES[one.state]}, ${one.name}</h1>
  <div><p class="when">${one.time}</p><p>${dayName(one.day)}, ${people(one.people)}</p></div>
  ${one.yoursUntil && one.state !== 'asked' && html`<p class="tell"><b>The table is yours until ${one.yoursUntil}.</b></p>`}
  ${one.state === 'asked' && html`<p class="tell ask"><b>Look at this page again.</b> The answer comes here. We send no texts and no emails.</p>`}
  <dl class="facts"><dt>Table</dt><dd>${one.byWindow === null ? 'None' : one.byWindow ? 'By the window' : one.twoTables ? 'Two tables, pushed together' : 'Inside'}</dd><dt>Phone</dt><dd>${one.phone}</dd>${one.note && html`<dt>Note</dt><dd>${one.note}</dd>`}</dl>
  <p class="tell"><b>Keep this page.</b> We send no texts and no emails: any news is here.</p>`);

keepFresh(async () => {
  try { show(await get(`/api/bookings/${link}`)); }
  catch (error) { if (error.status === 404 || !find('h1', box)) draw(box, html`<h1>Your booking</h1><p class="tell stop" role="alert">${error.message}</p><a class="button main" href="/">Book a table</a>`); }
});
