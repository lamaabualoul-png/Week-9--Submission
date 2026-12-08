# Event RSVP

A small full-stack web app for creating events and collecting RSVPs, with capacity enforcement.

- **Backend:** Node.js + Express REST API
- **Storage:** SQLite file (`events.db`, via `better-sqlite3`), created automatically on first run
- **Frontend:** plain HTML/CSS/JavaScript single-page UI served by Express (no build step)

## Features

- Create, view, edit and delete events (title, description, date/time, location, capacity)
- Visitors RSVP **yes/no** with name and email
- Capacity enforced: new "yes" RSVPs are blocked with **"Event full"** once capacity is reached
- Live `yes / capacity` count on the event list and detail pages
- Validation (required fields, valid email, sane capacity/date) with friendly error messages
- Re-submitting with the same email *updates* that person's RSVP instead of taking another seat

## Prerequisites

- **Node.js 18 or newer** (developed on Node 22) and npm
- No separate database server needed
- A C/C++ toolchain is only needed if `better-sqlite3` has no prebuilt binary for your platform (rare)

## Install

```bash
cd event-rsvp
npm install
```

## Run

```bash
npm start
```

Open <http://localhost:3000>.

## Environment variables (all optional)

| Variable  | Default            | Purpose                                      |
|-----------|--------------------|----------------------------------------------|
| `PORT`    | `3000`             | Port the server listens on                   |
| `DB_PATH` | `./events.db`      | Path of the SQLite database file             |

Example: `PORT=4000 DB_PATH=/tmp/demo.db npm start`. No secrets or API keys are required.

## Tests

```bash
npm test
```

Runs 11 API tests (Node's built-in test runner, in-memory database). They cover capacity enforcement, validation, duplicate RSVPs, cascade deletes, error handling and concurrent RSVPs.

## API summary

| Method & path                  | Description                                   |
|--------------------------------|-----------------------------------------------|
| `GET /api/events`              | List events with `yesCount`                   |
| `POST /api/events`             | Create event                                  |
| `GET /api/events/:id`          | Event details with `yesCount`                 |
| `PUT /api/events/:id`          | Update event (capacity can't drop below confirmed "yes" count) |
| `DELETE /api/events/:id`       | Delete event and its RSVPs                    |
| `GET /api/events/:id/rsvps`    | List RSVPs for an event                       |
| `POST /api/events/:id/rsvps`   | Create/update RSVP `{name, email, status}`; `409 Event full` when at capacity |

## Project layout

```
event-rsvp/
├── server.js          # Express API + SQLite schema + validation
├── public/            # index.html, app.js, style.css (frontend)
├── test/api.test.js   # API tests
├── package.json
└── writeup.md         # Generate & critique write-up (Week 9)
```

## Reset data

Stop the server and delete `events.db`.

## Known limitations

No authentication: anyone can edit or delete any event, and RSVP emails are not verified. Fine for a class project; not for production.
