/* Phase 3C screens: details blocks for the special sections, ticket wallet (QR), organiser event desk with check-in, responses list. */
import { h, icon, clear, naira, dateText, put } from './dom.js';
import { api } from './api.js';
import { state } from './state.js';
import { toast, openSheet, emptyState, skeletons } from './ui.js';
import qrcode from '../vendor/qrcode.js';

const row = (label, value) => (value ? h('div', { class: 'fact' }, h('span', null, label), h('b', null, value)) : null);
const kv = (title, rows) => { const kids = rows.filter(Boolean); return kids.length ? h('section', { class: 'card dblock' }, h('h2', null, title), ...kids) : null; };
const NEEDS = { partners: 'Partners', investors: 'Investors', sponsors: 'Sponsors', volunteers: 'Volunteers', contributors: 'Skilled contributors' };
const STAGE = { idea: 'Just an idea', prototype: 'Prototype / in progress', launched: 'Already launched' };
const INTENT = { sale: 'Selling it', licensing: 'Licensing it', partnership: 'Looking for a partner', investment: 'Looking for an investor', collaboration: 'Looking for collaborators' };
const CONF = { public: 'Everything is in the public description', on_request: 'More details shared on request, in chat', nda: 'Details shared only after an NDA' };
const when = (d) => { if (!d) return ''; const t = Date.parse(d.length === 10 ? d + 'T12:00:00Z' : d); return Number.isNaN(t) ? d : new Date(t).toLocaleString('en-NG', { dateStyle: 'full', timeStyle: d.length > 10 ? 'short' : undefined }); };

/** Everything type-specific that a buyer needs to see on a listing page. */
export function detailsBlock(L) {
  const d = L.details || {}; const cat = L.category?.slug; const out = [];
  if (cat === 'events-tickets') {
    const left = L.ticketAvailability || {};
    out.push(kv('Event', [row('When', when(d.eventDate)), row('Where', d.venue), row('Booking', d.bookingDetails)]),
      (d.ticketTypes || []).length ? h('section', { class: 'card dblock' }, h('h2', null, 'Tickets'), ...d.ticketTypes.map((t) => h('div', { class: 'fact' }, h('span', null, t.name), h('b', null, `${t.priceKobo ? naira(t.priceKobo) : 'Free'}${left[t.name] != null ? (left[t.name] > 0 ? ` · ${left[t.name]} left` : ' · sold out') : ''}`)))) : null);
  }
  if (cat === 'ideas-opportunities' || cat === 'brands-businesses') {
    if (L.type === 'wanted' && cat === 'ideas-opportunities') out.push(kv('Make It Happen', [row('Stage', STAGE[d.stage]), (d.needs || []).length ? h('div', { class: 'fact' }, h('span', null, 'Looking for'), h('div', { class: 'tags' }, d.needs.map((n) => h('span', { class: 'tag' }, NEEDS[n] || n)))) : null,
      (d.roles || []).length ? h('div', { class: 'fact' }, h('span', null, 'Roles needed'), h('ul', { class: 'roles' }, d.roles.map((r) => h('li', null, r)))) : null]));
    else out.push(kv('About this offer', [row('Offering', INTENT[d.intent]), row('Confidentiality', CONF[d.confidentiality]), d.ownershipDeclared ? h('div', { class: 'fact' }, h('span', null, 'Ownership'), h('b', null, h('i', { class: 'bi bi-patch-check' }), ' The seller declared they own or may offer this')) : null]));
  }
  if (L.type === 'hire' || L.type === 'booking') out.push(kv('Service details', [row('Delivered', { remote: 'Remote / online', physical: 'In person', both: 'In person or online' }[d.mode]), row('Availability', d.availability),
    (d.portfolio || []).length ? h('div', { class: 'fact' }, h('span', null, 'Portfolio'), h('div', { class: 'links' }, d.portfolio.map((u) => h('a', { href: u, target: '_blank', rel: 'noopener nofollow' }, u.replace(/^https:\/\//, '').slice(0, 48))))) : null]));
  if (L.type === 'rent' || L.type === 'lease') out.push(kv('Rental terms', [row('Deposit', d.depositKobo ? naira(d.depositKobo) : ''), row('Minimum', d.minDuration ? `${d.minDuration} ${d.durationUnit || 'day'}${d.minDuration > 1 ? 's' : ''}` : ''), row('Maximum', d.maxDuration ? `${d.maxDuration} ${d.durationUnit || 'day'}${d.maxDuration > 1 ? 's' : ''}` : ''),
    row('Collection', { pickup: 'Pickup only', delivery: 'Delivery only', both: 'Pickup or delivery' }[d.fulfilment]), row('Availability', d.availability), row('Return conditions', d.returnConditions)]));
  if (L.type === 'exchange') out.push(kv('The swap', [row('Offering', d.offering), row('Wants in return', d.wanting)]));
  if (L.type === 'wanted' && cat !== 'ideas-opportunities') out.push(kv('The request', [row('Budget', d.budgetKobo ? naira(d.budgetKobo) : ''), row('Needed by', d.neededBy ? dateText(Date.parse(d.neededBy + 'T12:00:00Z') / 1000) : '')]));
  const kids = out.filter(Boolean); return kids.length ? h('div', { class: 'dblocks' }, ...kids) : null;
}

/* ───────── ticket wallet ───────── */
function qrCanvas(text) {
  const qr = qrcode(0, 'M'); qr.addData(text); qr.make(); const n = qr.getModuleCount(), cell = 6, pad = 12, size = n * cell + pad * 2;
  const c = h('canvas', { width: size, height: size, class: 'qr', role: 'img', 'aria-label': 'Ticket QR code' }); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect(pad + k * cell, pad + r * cell, cell, cell);
  return c;
}
const spaced = (code) => code.replace(/(.{4})/g, '$1 ').trim();
export async function ticketsView(root) {
  const host = h('div', null, skeletons(2)); root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'My tickets'), h('p', null, 'Show the QR code or read out the code at the door.')), host));
  if (!state.account) { clear(host); return host.append(emptyState({ icon: 'ticket-perforated', title: 'Sign in to see your tickets', text: 'Tickets live in the account they were issued to.', actions: [{ label: 'Sign in', href: '#/signin' }] })); }
  let list; try { list = (await api('/me/tickets')).tickets; } catch (e) { clear(host); return host.append(h('div', { class: 'form-err' }, e.message)); }
  clear(host); if (!list.length) return host.append(emptyState({ icon: 'ticket-perforated', tone: 'gold', title: 'No tickets yet', text: 'When an organiser issues you a ticket in chat, it shows up here.', actions: [{ label: 'Find events', href: '#/s/events' }] }));
  host.append(h('div', { class: 'tickets' }, list.map((t) => h('article', { class: `card ticket ${t.status}` }, h('div', { class: 'tk-top' }, h('b', null, t.title), h('span', { class: `st st-${t.status === 'valid' ? 'ok' : t.status === 'used' ? 'off' : 'bad'}` }, t.status === 'valid' ? 'Valid' : t.status === 'used' ? 'Used' : 'Cancelled')),
    h('div', { class: 'note' }, [t.type, when(t.date), t.venue].filter(Boolean).join(' · ')), t.status === 'valid' ? h('div', { class: 'qr-wrap' }, qrCanvas(t.code)) : null, h('div', { class: 'tk-code', 'aria-label': 'Ticket code' }, spaced(t.code)), t.listingId && h('a', { class: 'btn ghost sm', href: '#/listing/' + t.listingId }, 'Event page')))));
}

/* ───────── organiser desk ───────── */
export async function eventDeskView(root, id) {
  const host = h('div', null, skeletons(2)); root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'Event desk')), host));
  if (!state.account) { clear(host); return host.append(emptyState({ icon: 'person-circle', title: 'Sign in as the organiser', actions: [{ label: 'Sign in', href: '#/signin' }] })); }
  async function load() {
    let D; try { D = await api(`/me/events/${id}/desk`); } catch (e) { clear(host); return host.append(emptyState({ icon: 'ticket-perforated', title: 'Event not found', text: 'Only the organiser can open the event desk.', actions: [{ label: 'My listings', href: '#/my-listings' }] })); }
    clear(host); const result = h('div', { role: 'status', 'aria-live': 'polite' }); const input = h('input', { placeholder: 'Ticket code, e.g. ABCD EFGH JKMN PQRS', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Ticket code', maxlength: 24 });
    const check = async (e) => { e.preventDefault(); clear(result); const code = input.value; if (!code.trim()) return;
      try { const r = await api(`/me/events/${id}/checkin`, { method: 'POST', body: { code } }); const m = { ok: ['ok', 'check-circle-fill', `Welcome in. ${r.holder} · ${r.type}`], used: ['bad', 'x-octagon-fill', `Already used. ${r.holder || ''} · ${r.type || ''}${r.at ? ' · ' + new Date(r.at * 1000).toLocaleTimeString('en-NG', { timeStyle: 'short' }) : ''}`], cancelled: ['bad', 'slash-circle-fill', 'This ticket was cancelled.'], invalid: ['bad', 'question-octagon-fill', 'Not a ticket for this event.'] }[r.result]; result.append(h('div', { class: `checkres st-${m[0]}` }, icon(m[1]), m[2])); input.value = ''; if (r.result === 'ok') load2(); }
      catch (x) { result.append(h('div', { class: 'form-err' }, x.message)); } input.focus(); };
    const load2 = () => api(`/me/events/${id}/desk`).then((d) => { D.types = d.types; D.recent = d.recent; renderStats(); }).catch(() => {});
    const stats = h('div', { class: 'stats' }); const recent = h('div', { class: 'perl' });
    const renderStats = () => { clear(stats); D.types.forEach((t) => stats.append(h('div', { class: 'stat card' }, h('b', null, `${t.checkedIn}/${t.issued}`), h('span', null, `${t.name}: checked in / issued`), h('span', { class: 'note' }, `${t.left} of ${t.capacity} still available`))));
      clear(recent); if (!D.recent.length) recent.append(h('p', { class: 'note' }, 'No tickets issued yet. Open a chat with a buyer about this event and tap “Issue tickets”.'));
      D.recent.forEach((t) => recent.append(h('div', { class: 'perl-row' }, h('b', null, `${t.holder} · ${t.type} · …${t.codeEnd}`), h('span', { class: `st st-${t.status === 'valid' ? 'ok' : t.status === 'used' ? 'off' : 'bad'}` }, t.status), t.status === 'valid' && h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await api(`/me/tickets/${t.id}/cancel`, { method: 'POST', body: {} }); toast('Ticket cancelled'); load(); } catch (x) { toast(x.message, true); } } }, 'Cancel ticket')))); };
    renderStats(); put(host, h('div', { class: 'page-head' }, h('h2', null, D.event.title), h('p', null, [when(D.event.date), D.event.venue].filter(Boolean).join(' · '))), h('form', { class: 'card dpanel form', onsubmit: check }, h('h2', null, 'Check in'), h('div', { class: 'newcol' }, input, h('button', { class: 'btn', type: 'submit' }, icon('qr-code-scan'), 'Check in')), result, h('p', { class: 'note' }, 'Type or paste the ticket code. Each code works once.')), stats, h('section', { class: 'card dpanel' }, h('h2', null, 'Tickets'), recent));
  } await load();
}

/* ───────── responses to my Wanted / Swap / project post ───────── */
export function responsesSheet(l) {
  const body = h('div', { class: 'form' }, skeletons(1)); openSheet(h('div', null, h('h2', null, 'Responses'), h('p', { class: 'note' }, l.title), body), { label: 'Responses' });
  api(`/me/listings/${l.public_id}/responses`).then((d) => { clear(body); if (!d.responses.length) return body.append(h('p', { class: 'note' }, 'No responses yet. People who reply will appear here, and in your Chats.'));
    d.responses.forEach((r) => body.append(h('a', { class: 'card conv', href: '#/chats/' + r.conversationId }, h('div', { class: 'mine-b' }, h('b', null, r.from, r.role ? ` · ${r.role}` : '', r.kind === 'offer' ? ' · Offer' : r.kind === 'swap_offer' ? ' · Swap offer' : ''), h('div', { class: 'conv-prev' }, r.preview || '…')), r.unread > 0 && h('span', { class: 'cnt inline' }, String(r.unread))))); }).catch((e) => { clear(body); body.append(h('div', { class: 'form-err' }, e.message)); });
}

/** Organiser: issue tickets to the person in this chat. */
export function issueTicketsSheet(convId, types, done) {
  const err = h('div', { class: 'form-err', role: 'alert' }); const sel = h('select', { 'aria-label': 'Ticket type' }, types.map((t) => h('option', { value: t }, t))); const qty = h('input', { type: 'number', min: 1, max: 10, value: 1, inputmode: 'numeric', 'aria-label': 'How many' });
  const s = openSheet(h('div', { class: 'form' }, h('h2', null, 'Issue tickets'), h('p', { class: 'note' }, 'Only issue tickets once you have agreed payment with this person. They get a QR code in My tickets.'), sel, qty, err,
    h('button', { class: 'btn full', type: 'button', onclick: async (e) => { err.textContent = ''; e.currentTarget.disabled = true; try { await api(`/me/conversations/${convId}/tickets`, { method: 'POST', body: { ticketType: sel.value, quantity: Number(qty.value) } }); s.close(); toast('Tickets issued'); done(); } catch (x) { err.textContent = x.message; e.currentTarget.disabled = false; } } }, 'Issue tickets')), { label: 'Issue tickets' });
}
