# Week 9 Write-up — The Software Factory: Generate & Critique

> **Generator used:** Claude (Anthropic) generated the app from the starter prompt instead of bolt.new. The generate → critique → fix workflow is the same as the assignment's.

## 1. Prompts and iterations

**Iteration 1: initial generation.** The starter prompt from `starter/PROMPT.md`, with one added line fixing the stack so the result is easy to run locally:

> Build a small **Event RSVP** web app. **Entities:** `Event`: title, description, date/time, location, capacity (integer). `RSVP`: attendee name, email, status (`yes`/`no`), linked to an event. **Features:** Create, view, edit, and delete events (CRUD). On an event page, a visitor can RSVP `yes` or `no` with their name and email. Enforce capacity: block new `yes` RSVPs once the event is full; show "Event full". Show a live count of `yes` RSVPs vs. capacity on each event. Basic validation (required fields, valid email) and friendly error messages. **Tech:** Node/Express + SQLite persistent storage; clean, simple UI with an event list, event detail + RSVP form, and a "create event" form. **Deliverable:** a running app with clear instructions to run it locally.

**Iteration 2: critique-driven fix prompt** (after running the app and probing the API):

> Fix these defects found while testing: (1) capacity accepts negative / non-numeric / huge values; (2) event title, description, location and attendee name are inserted into the page with `innerHTML` unescaped (stored XSS); (3) the email is not validated, and `status` accepts any string; (4) the same email can RSVP "yes" repeatedly and take several seats; (5) deleting an event that has RSVPs returns HTTP 500 with a stack trace; (6) capacity can be lowered below the number of confirmed "yes" RSVPs; (7) malformed JSON and unknown ids return HTML error pages. Add regression tests for each.

**Total: 2 iterations** (1 generation + 1 fix pass). The result met the minimum scope after iteration 1, and iteration 2 hardened it.

## 2. Issues found and how they were fixed

I ran v1 and probed the API with `curl` to find what it got wrong or left incomplete. Every fix was made by **re-prompting the generator** (iteration 2), not by hand, and checked with the 11 automated tests in `test/api.test.js`.

| # | Issue found in v1 (observed behavior) | Fix |
|---|---|---|
| 1 | **Deleting an event that has RSVPs crashed:** `DELETE` returned `500 FOREIGN KEY constraint failed` with a stack trace in the response. The generator declared a foreign key, but the `DELETE` handler never removed the child rows, so any event with RSVPs could not be deleted. | `ON DELETE CASCADE` on `rsvps.event_id` and `PRAGMA foreign_keys = ON`; the `DELETE` handler returns 404 for unknown ids. |
| 2 | **Stored XSS:** a title like `<img src=x onerror=alert(1)>` was saved and rendered unescaped through `innerHTML` on the list, detail and edit pages. | An `esc()` helper escapes all user text on the client, plus a `Content-Security-Policy` header (`script-src 'self'`) as defense in depth. |
| 3 | **Weak validation:** capacity `"-5"` and `"abc"` were accepted; `date: "garbage"` was accepted; the email `"not-an-email"` was accepted; `status: "banana"` was accepted; no length limits. | Server-side validation: required trimmed strings, length limits, date must parse, capacity a whole number 1–100000, email regex, status must be `yes`/`no`; DB `CHECK` constraints; `type="email"` and `min="1"` in the form. |
| 4 | **Duplicate RSVPs:** one email could RSVP "yes" repeatedly and take multiple seats, so the count and the "Event full" check were meaningless. | `UNIQUE(event_id, email)` (email lowercased). A repeat RSVP now updates the existing one; changing yes → no frees a seat, and no → yes still respects capacity. The check and write happen in one transaction. |
| 5 | **Capacity could drop below confirmed attendees:** editing capacity from 2 to 1 left the event showing "2 / 1". | `PUT` returns `409` if the new capacity is below the current "yes" count. |
| 6 | **Error handling leaked internals:** malformed JSON and DB errors returned HTML pages containing stack traces. | A JSON error handler returns `400`/`413`/`500` with a clean message and no stack trace; the client shows errors in the UI. |

What the generator got **right**: the schema and routes, the capacity check itself ("Event full" at the limit), the live count, and a usable single-page UI. I verified that 12 concurrent RSVPs to a capacity-3 event yield exactly 3 seats. That holds because `better-sqlite3` is synchronous in a single Node process; it would need a transaction or lock with multiple server processes.

## 3. What I learned

Generating the app took minutes and covered the happy path well, but I would have written most of the fixes' groundwork (validation, escaping, error handling) up front if I had built it by hand. The generated code looked complete and ran fine in a demo, and all the real problems only showed up when I tried to break it, so evaluating is now the main skill, not typing. If this app had to **improve itself with minimal human input**, the first thing to break would be the definition of "correct": an agent with no independent check will "fix" a failing test by weakening it, or add features that quietly break rules like capacity or one-seat-per-email. The guardrail I'd add is a human-owned, read-only test suite plus a CI gate that blocks any self-made change which fails those tests, removes or loosens a test, or touches the schema/security config without a human review.
