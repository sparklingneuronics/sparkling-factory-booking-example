// What the screens rest on: escaping, the interface document, and the mock's evening played through the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { busyEvening } from '../scripts/evening.ts';
import { hostActions } from '../src/rules.ts';
import { openApp } from './app.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('html`...` escapes whatever is put into it', async () => {
  const { html } = await import(new URL('../web/shared/html.js', import.meta.url).href), evil = `<img src=x onerror="alert(1)">'&`;
  assert.equal(html`<p title="${evil}">${evil}</p>`.text, '<p title="&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&#39;&amp;">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&#39;&amp;</p>');
  assert.equal(html`${[evil, html`<b>${evil[0]}</b>`]}${null}${undefined}${false}${0}`.text, '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&#39;&amp;<b>&lt;</b>0');
  assert.equal(html`${{ text: '<b>' }}`.text, '[object Object]', 'only html`...` itself makes HTML');
  for (const folder of ['guest', 'host']) for (const file of readdirSync(new URL(`../web/${folder}`, import.meta.url)).filter(name => name.endsWith('.js')))
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(read(`web/${folder}/${file}`)), `${folder}/${file} builds HTML past html\`...\``);
});
test('docs/api.md names every refusal, every host action and every field', async t => {
  const doc = read('docs/api.md'), code = ['rules', 'server', 'sign-in'].map(file => read(`src/${file}.ts`)).join('\n');
  const codes = [...code.matchAll(/\bno\('([a-z_]+)'|new Refusal\(\d+, '([a-z_]+)'/g)].map(match => match[1] ?? match[2]!);
  assert.ok(codes.length > 25);
  for (const name of [...new Set(codes), ...Object.keys(hostActions)]) assert.ok(doc.includes(`\`${name}\``), name);
  const app = await openApp(t, '20:16'); busyEvening(app.db);
  const fields = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap(fields) : value && typeof value === 'object' ? Object.entries(value).flatMap(([key, inner]) => [key, ...fields(inner)]) : []);
  const { link } = await app.book({ day: '2026-12-19' });
  for (const body of [await app.evening(), (await app.send('GET', `/api/bookings/${link}`)).body, (await app.send('GET', '/api/times?people=2')).body]) for (const name of new Set(fields(body))) assert.ok(doc.includes(`"${name}"`) || doc.includes(`\`${name}\``) || doc.includes(`.${name}\``), name);
});
test('the mock\'s path C2 through the server: Daniel doesn\'t come, Priya\'s four get his table, then he gets another one', async t => {
  const app = await openApp(t, '20:10'), links = busyEvening(app.db), daniel = links.find(one => one.name.startsWith('Daniel'))!.link;
  const named = async (name: string) => (await app.evening()).bookings.find((one: any) => one.name.startsWith(name));
  assert.equal((await named('Daniel')).state, 'late');
  app.setTime('20:15'); const { id, state } = await named('Daniel'); assert.equal(state, 'decide');
  const given = await app.act(id, 'give'), [priya] = given.body.evening.door;
  assert.deepEqual([priya.name, priya.fits[0].tables], ['Priya Raman', [9]]);
  await app.act(priya.id, 'seat', { tables: [9] });
  assert.equal((await named('Daniel')).can.undo, false); assert.equal((await app.guest(daniel)).state, 'given');
  app.setTime('20:30'); assert.equal((await app.act((await named('William')).id, 'left')).status, 200);
  app.setTime('20:34'); const here = await app.act(id, 'here'); assert.deepEqual(here.body.evening.door[0].fits[0].tables, [10]);
  assert.equal((await app.act(id, 'seat', { tables: [10] })).status, 200);
  assert.deepEqual([(await app.guest(daniel)).state, (await app.guest(daniel)).yoursUntil], ['seated', '22:34']);
});
