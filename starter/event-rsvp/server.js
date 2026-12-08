const express = require('express');
const Database = require('better-sqlite3');
const path = require('path');

const MAX = { title: 120, description: 2000, location: 200, name: 100, email: 254 };
const MAX_CAPACITY = 100000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createApp(dbPath = process.env.DB_PATH || path.join(__dirname, 'events.db')) {
  const app = express();
  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON'); // FIX: SQLite ignores FKs unless enabled
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL,
      location TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK (capacity >= 1)
    );
    CREATE TABLE IF NOT EXISTS rsvps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('yes','no')),
      UNIQUE (event_id, email)
    );
  `);

  app.use(express.json({ limit: '10kb' }));
  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(express.static(path.join(__dirname, 'public')));

  const yesCount = db.prepare("SELECT COUNT(*) c FROM rsvps WHERE event_id=? AND status='yes'");
  const withCounts = (e) => ({ ...e, yesCount: yesCount.get(e.id).c });
  const getEvent = db.prepare('SELECT * FROM events WHERE id=?');

  const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
  const parseId = (v) => (/^\d+$/.test(v) ? Number(v) : null);

  // Returns { error } or { value } with trimmed, validated fields.
  function validateEvent(b = {}) {
    const str = (k, required) => (typeof b[k] === 'string' ? b[k].trim() : required ? '' : '');
    const v = { title: str('title', true), description: str('description'), date: str('date', true), location: str('location', true) };
    for (const k of ['title', 'location', 'date'])
      if (!v[k]) return { error: `${k} is required` };
    for (const k of ['title', 'description', 'location'])
      if (v[k].length > MAX[k]) return { error: `${k} must be at most ${MAX[k]} characters` };
    if (Number.isNaN(Date.parse(v.date))) return { error: 'date is not a valid date/time' };
    const cap = typeof b.capacity === 'number' ? b.capacity : /^\d+$/.test(String(b.capacity).trim()) ? Number(b.capacity) : NaN;
    if (!Number.isInteger(cap) || cap < 1 || cap > MAX_CAPACITY)
      return { error: `capacity must be a whole number between 1 and ${MAX_CAPACITY}` };
    v.capacity = cap;
    return { value: v };
  }

  app.get('/api/events', (req, res) => {
    res.json(db.prepare('SELECT * FROM events ORDER BY date').all().map(withCounts));
  });

  app.get('/api/events/:id', (req, res) => {
    const id = parseId(req.params.id);
    const e = id && getEvent.get(id);
    if (!e) return bad(res, 'Event not found', 404);
    res.json(withCounts(e));
  });

  app.post('/api/events', (req, res) => {
    const { error, value: v } = validateEvent(req.body);
    if (error) return bad(res, error);
    const info = db.prepare('INSERT INTO events (title, description, date, location, capacity) VALUES (?,?,?,?,?)')
      .run(v.title, v.description, v.date, v.location, v.capacity);
    res.status(201).json({ id: info.lastInsertRowid });
  });

  app.put('/api/events/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (!id || !getEvent.get(id)) return bad(res, 'Event not found', 404);
    const { error, value: v } = validateEvent(req.body);
    if (error) return bad(res, error);
    const going = yesCount.get(id).c;
    // FIX: don't allow shrinking capacity below people already confirmed
    if (v.capacity < going) return bad(res, `capacity cannot be lower than the ${going} confirmed "yes" RSVPs`, 409);
    db.prepare('UPDATE events SET title=?, description=?, date=?, location=?, capacity=? WHERE id=?')
      .run(v.title, v.description, v.date, v.location, v.capacity, id);
    res.json({ ok: true });
  });

  app.delete('/api/events/:id', (req, res) => {
    const id = parseId(req.params.id);
    const info = id ? db.prepare('DELETE FROM events WHERE id=?').run(id) : { changes: 0 };
    if (!info.changes) return bad(res, 'Event not found', 404);
    res.json({ ok: true }); // RSVPs removed by ON DELETE CASCADE
  });

  app.get('/api/events/:id/rsvps', (req, res) => {
    const id = parseId(req.params.id);
    if (!id || !getEvent.get(id)) return bad(res, 'Event not found', 404);
    res.json(db.prepare('SELECT * FROM rsvps WHERE event_id=? ORDER BY id').all(id));
  });

  // Create or update the RSVP for (event, email) atomically.
  const upsertRsvp = db.transaction((event, name, email, status) => {
    const existing = db.prepare('SELECT * FROM rsvps WHERE event_id=? AND email=?').get(event.id, email);
    if (status === 'yes' && existing?.status !== 'yes' && yesCount.get(event.id).c >= event.capacity)
      return { full: true };
    if (existing) db.prepare('UPDATE rsvps SET name=?, status=? WHERE id=?').run(name, status, existing.id);
    else db.prepare('INSERT INTO rsvps (event_id, name, email, status) VALUES (?,?,?,?)').run(event.id, name, email, status);
    return { updated: !!existing };
  });

  app.post('/api/events/:id/rsvps', (req, res) => {
    const id = parseId(req.params.id);
    const event = id && getEvent.get(id);
    if (!event) return bad(res, 'Event not found', 404);
    const b = req.body || {};
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    if (!name) return bad(res, 'name is required');
    if (name.length > MAX.name) return bad(res, `name must be at most ${MAX.name} characters`);
    if (!email || email.length > MAX.email || !EMAIL_RE.test(email)) return bad(res, 'please enter a valid email address');
    if (b.status !== 'yes' && b.status !== 'no') return bad(res, 'status must be "yes" or "no"');
    const r = upsertRsvp(event, name, email, b.status);
    if (r.full) return bad(res, 'Event full', 409);
    res.status(r.updated ? 200 : 201).json({ ok: true, updated: r.updated });
  });

  // JSON errors only; never leak stack traces.
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return bad(res, 'Malformed JSON body');
    if (err.type === 'entity.too.large') return bad(res, 'Request body too large', 413);
    console.error(err);
    bad(res, 'Internal server error', 500);
  });

  return app;
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  createApp().listen(PORT, () => console.log(`Event RSVP running on http://localhost:${PORT}`));
}
module.exports = { createApp };
