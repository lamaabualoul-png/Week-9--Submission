const app = document.getElementById('app');

// FIX: escape all user-supplied text before inserting into innerHTML (stored XSS).
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(url, opts = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function listView() {
  const events = await api('/api/events');
  app.innerHTML = events.length ? events.map(e => `
    <div class="card">
      <h2><a href="#/event/${e.id}">${esc(e.title)}</a></h2>
      <div class="muted">${new Date(e.date).toLocaleString()} · ${esc(e.location)}</div>
      <p>${esc(e.description)}</p>
      <span class="badge ${e.yesCount >= e.capacity ? 'full' : ''}">${e.yesCount} / ${e.capacity} going${e.yesCount >= e.capacity ? ' — Event full' : ''}</span>
    </div>`).join('') : '<p class="muted">No events yet. Create one!</p>';
}

async function detailView(id) {
  const e = await api('/api/events/' + id);
  const rsvps = await api(`/api/events/${id}/rsvps`);
  const full = e.yesCount >= e.capacity;
  app.innerHTML = `
    <div class="card">
      <h2>${esc(e.title)}</h2>
      <div class="muted">${new Date(e.date).toLocaleString()} · ${esc(e.location)}</div>
      <p>${esc(e.description)}</p>
      <span class="badge ${full ? 'full' : ''}">${e.yesCount} / ${e.capacity} going${full ? ' — Event full' : ''}</span>
      <div class="row">
        <a class="btn secondary" href="#/edit/${e.id}">Edit</a>
        <button class="btn danger" id="del">Delete</button>
      </div>
    </div>
    <div class="card">
      <h3>RSVP</h3>
      <div id="msg"></div>
      <label>Name</label><input id="name" maxlength="100" />
      <label>Email</label><input id="email" type="email" maxlength="254" />
      <label>Will you attend?</label>
      <select id="status"><option value="yes">Yes</option><option value="no">No</option></select>
      <div class="row"><button class="btn" id="rsvp">Submit RSVP</button></div>
    </div>
    <div class="card"><h3>Responses</h3>
      ${rsvps.map(r => `<div>${esc(r.name)} (${esc(r.email)}) — <b>${r.status}</b></div>`).join('') || '<span class="muted">None yet</span>'}
    </div>`;
  document.getElementById('del').onclick = async () => {
    if (confirm('Delete this event?')) { await api('/api/events/' + id, { method: 'DELETE' }); location.hash = '#/'; }
  };
  document.getElementById('rsvp').onclick = async () => {
    const msg = document.getElementById('msg');
    try {
      await api(`/api/events/${id}/rsvps`, { method: 'POST', body: JSON.stringify({
        name: document.getElementById('name').value,
        email: document.getElementById('email').value,
        status: document.getElementById('status').value }) });
      await detailView(id);
      document.getElementById('msg').innerHTML = '<div class="ok">RSVP saved. Submitting again with the same email updates it.</div>';
    } catch (err) { msg.innerHTML = `<div class="error">${esc(err.message)}</div>`; }
  };
}

async function formView(id) {
  const e = id ? await api('/api/events/' + id) : { title: '', description: '', date: '', location: '', capacity: 10 };
  app.innerHTML = `
    <div class="card"><h2>${id ? 'Edit' : 'New'} event</h2><div id="msg"></div>
      <label>Title</label><input id="title" value="${esc(e.title)}" />
      <label>Description</label><textarea id="description">${esc(e.description)}</textarea>
      <label>Date & time</label><input id="date" type="datetime-local" value="${esc(e.date)}" />
      <label>Location</label><input id="location" value="${esc(e.location)}" />
      <label>Capacity</label><input id="capacity" type="number" min="1" step="1" value="${esc(e.capacity)}" />
      <div class="row"><button class="btn" id="save">Save</button></div>
    </div>`;
  document.getElementById('save').onclick = async () => {
    const body = JSON.stringify({
      title: document.getElementById('title').value,
      description: document.getElementById('description').value,
      date: document.getElementById('date').value,
      location: document.getElementById('location').value,
      capacity: document.getElementById('capacity').value });
    try {
      const r = id ? await api('/api/events/' + id, { method: 'PUT', body }) : await api('/api/events', { method: 'POST', body });
      location.hash = '#/event/' + (id || r.id);
    } catch (err) { document.getElementById('msg').innerHTML = `<div class="error">${esc(err.message)}</div>`; }
  };
}

async function route() {
  const h = location.hash || '#/';
  let m;
  if ((m = h.match(/^#\/event\/(\d+)/))) await detailView(m[1]);
  else if ((m = h.match(/^#\/edit\/(\d+)/))) await formView(m[1]);
  else if (h === '#/new') await formView();
  else await listView();
}
function safeRoute() {
  route().catch((err) => { app.innerHTML = `<div class="error">${esc(err.message)}</div><a href="#/">Back to events</a>`; });
}
window.addEventListener('hashchange', safeRoute);
safeRoute();
