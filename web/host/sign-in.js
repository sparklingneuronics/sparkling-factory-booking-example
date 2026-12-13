// The host's sign-in page. The server checks the password, counts wrong ones, and gives the session.
import { post } from '/shared/api.js';
import { $ } from '/shared/html.js';

const password = $('password'), problem = $('problem'), go = $('go');
let waiting;

function tell(message) {
  problem.textContent = message; problem.hidden = !message;
  password.setAttribute('aria-invalid', String(!!message));
}
function waitFor(seconds) {                                // after too many wrong passwords: the button comes back by itself
  clearInterval(waiting);
  const end = Date.now() + seconds * 1000, tick = () => {
    const left = Math.ceil((end - Date.now()) / 1000);
    go.disabled = left > 0;
    go.textContent = left > 0 ? `Try again in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Sign in';
    if (left <= 0) { clearInterval(waiting); tell(''); password.focus(); }
  };
  waiting = setInterval(tick, 500); tick();
}
$('form').addEventListener('submit', async event => {
  event.preventDefault();
  if (go.disabled) return;
  if (!password.value) { tell('Please fill in the password.'); return password.focus(); }
  go.disabled = true; tell('');
  try {
    await post('/api/host/sign-in', { password: password.value });
    location.replace('/host');
  } catch (error) {
    go.disabled = false; tell(error.message);
    if (error.code === 'too_many_tries') waitFor(error.error.seconds); else password.select();
  }
});
