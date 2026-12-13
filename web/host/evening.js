// Tonight, in a first plain version: the list, kept fresh. The buttons and the room come with the finished page.
import { get, keepFresh, post } from '/shared/api.js';
import { $, draw, find, html } from '/shared/html.js';
import { dayName, people } from '/shared/words.js';

const capital = text => text[0].toUpperCase() + text.slice(1);
const WORDS = { booked: 'Booked', due: 'Due now', late: 'Late', kept: 'Kept', decide: 'Late: decide', seated: 'Seated', asked: 'Waits for your answer', left: 'Left', given: 'Table given away' };

function show({ now, pretendTime, evening, open, sums, bookings, questions, door }) {
  $('practice').hidden = !pretendTime;
  $('practice').textContent = pretendTime ? `Practice: the time is pretended. It isn't really ${now.time} on ${dayName(now.day)}.` : '';
  $('day').textContent = `Tonight, ${dayName(evening)}`; $('clock').textContent = now.time;
  draw($('evening'), html`
    <h1>Tonight</h1>
    <p class="num">${people(sums.guests)} tonight, ${sums.seated} at the tables, ${sums.toCome} still to come, ${sums.late} late, ${sums.waitingForAnswer} waiting for an answer</p>
    ${!open && html`<p class="tell">Closed today.</p>`}
    ${door.length > 0 && html`<p class="tell">At the door: ${door.map(one => `${one.name} (${one.people})`).join(', ')}</p>`}
    ${questions.filter(one => one.day !== evening).map(one => html`<p class="tell ask">${one.name} asks for ${people(one.people)} on ${dayName(one.day)} at ${one.time}.</p>`)}
    ${bookings.length === 0 ? html`<p class="soft">Nobody has booked for tonight yet.</p>` : html`<table class="tonight">
      <tr><th>Time</th><th>Name</th><th>People</th><th>Table</th><th>Now</th><th>Phone</th><th>Note</th></tr>
      ${bookings.map(one => html`<tr><td class="num">${one.time}</td><td><b>${one.name}</b></td><td>${one.people}</td><td>${capital(one.tablesText)}${one.byWindow && ', window'}</td>
        <td><span class="chip is-${one.state}">${WORDS[one.state]}${one.minutesLate > 0 && html`, ${one.minutesLate} min`}</span>${one.pastPlanned && html`<br><small>planned until ${one.until}</small>`}${one.next?.near && html`<br><small>the next party comes at ${one.next.time}</small>`}</td>
        <td class="num">${one.phone}</td><td>${one.note}</td></tr>`)}</table>`}`);
}
keepFresh(async () => {
  try { show(await get('/api/host/evening')); }
  catch (error) {
    if (error.status === 401) return location.replace('/host/sign-in');
    if (!find('#evening h1')) draw($('evening'), html`<p class="tell stop" role="alert">${error.message}</p>`);
  }
});
$('sign-out').addEventListener('click', async () => { await post('/api/host/sign-out').catch(() => {}); location.replace('/host/sign-in'); });
