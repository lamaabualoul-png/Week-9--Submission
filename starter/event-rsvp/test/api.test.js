// Run with: npm test   (uses Node's built-in test runner and an in-memory DB)
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');

let server, base;
before(async () => {
  server = createApp(':memory:').listen(0);
  base = `http://localhost:${server.address().port}/api`;
});
after(() => server.close());

const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
};
const ev = (o = {}) => ({ title: 'Meetup', date: '2030-01-01T10:00', location: 'Istanbul', capacity: 2, ...o });
const mk = async (o) => (await call('POST', '/events', ev(o))).data.id;
const rsvp = (id, email, status = 'yes', name = 'N') => call('POST', `/events/${id}/rsvps`, { name, email, status });

test('creates and reads an event with live count', async () => {
  const id = await mk();
  const r = await call('GET', `/events/${id}`);
  assert.equal(r.status, 200); assert.equal(r.data.yesCount, 0); assert.equal(r.data.capacity, 2);
});

test('rejects invalid capacity (negative, text, zero, decimal)', async () => {
  for (const capacity of ['-5', 'abc', 0, 1.5, 10 ** 9]) assert.equal((await call('POST', '/events', ev({ capacity }))).status, 400, String(capacity));
});

test('rejects invalid date and missing fields', async () => {
  assert.equal((await call('POST', '/events', ev({ date: 'garbage' }))).status, 400);
  assert.equal((await call('POST', '/events', ev({ title: '   ' }))).status, 400);
});

test('enforces capacity: 3rd "yes" gets "Event full"', async () => {
  const id = await mk();
  assert.equal((await rsvp(id, 'a@x.com')).status, 201);
  assert.equal((await rsvp(id, 'b@x.com')).status, 201);
  const third = await rsvp(id, 'c@x.com');
  assert.equal(third.status, 409); assert.equal(third.data.error, 'Event full');
  assert.equal((await rsvp(id, 'c@x.com', 'no')).status, 201); // "no" is always allowed
});

test('rejects invalid email and bogus status', async () => {
  const id = await mk();
  assert.equal((await rsvp(id, 'not-an-email')).status, 400);
  assert.equal((await rsvp(id, 'a@x.com', 'banana')).status, 400);
});

test('same email cannot take multiple seats (case-insensitive) — it updates instead', async () => {
  const id = await mk();
  await rsvp(id, 'Bob@X.com'); const again = await rsvp(id, 'bob@x.com');
  assert.equal(again.status, 200);
  assert.equal((await call('GET', `/events/${id}`)).data.yesCount, 1);
});

test('switching yes -> no frees a seat; no -> yes respects capacity', async () => {
  const id = await mk();
  await rsvp(id, 'a@x.com'); await rsvp(id, 'b@x.com');
  await rsvp(id, 'a@x.com', 'no');
  assert.equal((await call('GET', `/events/${id}`)).data.yesCount, 1);
  await rsvp(id, 'c@x.com');                                 // takes the freed seat
  assert.equal((await rsvp(id, 'a@x.com', 'yes')).status, 409); // full again
});

test('cannot lower capacity below confirmed yes RSVPs', async () => {
  const id = await mk(); await rsvp(id, 'a@x.com'); await rsvp(id, 'b@x.com');
  assert.equal((await call('PUT', `/events/${id}`, ev({ capacity: 1 }))).status, 409);
  assert.equal((await call('PUT', `/events/${id}`, ev({ capacity: 5 }))).status, 200);
});

test('deleting an event with RSVPs works and cascades (was a 500 in v1)', async () => {
  const id = await mk(); await rsvp(id, 'a@x.com');
  assert.equal((await call('DELETE', `/events/${id}`)).status, 200);
  assert.equal((await call('GET', `/events/${id}`)).status, 404);
  assert.equal((await call('GET', `/events/${id}/rsvps`)).status, 404);
});

test('unknown events return 404 JSON; malformed JSON returns 400 JSON without stack trace', async () => {
  assert.equal((await rsvp(99999, 'a@x.com')).status, 404);
  assert.equal((await call('GET', '/events/abc')).status, 404);
  const res = await fetch(base + '/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  const data = await res.json();
  assert.equal(res.status, 400); assert.ok(!JSON.stringify(data).includes('at '));
});

test('concurrent RSVPs never exceed capacity', async () => {
  const id = await mk({ capacity: 3 });
  await Promise.all(Array.from({ length: 12 }, (_, i) => rsvp(id, `u${i}@x.com`)));
  assert.equal((await call('GET', `/events/${id}`)).data.yesCount, 3);
});
