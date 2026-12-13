// The page for an address that doesn't exist. It's complete without this; the telephone number comes from the server.
import { get } from '../shared/api.js';
import { $, draw, html } from '../shared/html.js';
import { callUs } from './parts.js';

get('/api/times?people=2').then(({ phone }) => { draw($('call'), html`Or ${callUs(phone)}.`); $('call').hidden = false; }, () => {});
