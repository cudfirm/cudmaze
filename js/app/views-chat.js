/* Phase 3A screens: chat list, chat thread, and the "contact the seller" sheet (question / booking request / offer / swap). */
import { h, icon, clear, naira, dateText, put } from './dom.js';
import { api } from './api.js';
import { state } from './state.js';
import { saved } from './saved.js';
import { toast, openSheet, emptyState, skeletons } from './ui.js';
import { ago } from './views-life.js';
import { issueTicketsSheet } from './views-special.js';

const signIn = () => emptyState({ icon: 'chat-dots', tone: 'sky', title: 'Sign in to chat', text: 'Only signed-in members can send messages. It takes a moment with Google.', actions: [{ label: 'Sign in', href: '#/signin' }] });
const person = (o) => (o.avatar ? h('img', { class: 'av', src: o.avatar, alt: '', loading: 'lazy' }) : h('span', { class: 'av av0' }, (o.name || '?').slice(0, 1).toUpperCase()));
const CONTACT = { sale: 'Message seller', free: 'Message giver', rent: 'Ask or request booking', lease: 'Ask or request booking', hire: 'Request a booking', booking: 'Request a booking', exchange: 'Propose a swap', wanted: 'Respond to this request' };

async function squeeze(file) { // same idea as listing photos: shrink before upload
  try { const bmp = await createImageBitmap(file); const s = Math.min(1, 1400 / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    let b = await new Promise((r) => c.toBlob(r, 'image/webp', 0.8)); if (!b || b.type !== 'image/webp') b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85)); return b && (s < 1 || b.size < file.size) ? b : file; } catch { return file; }
}
async function uploadPhoto(file) {
  const b = await squeeze(file); const r = await fetch('/api/me/chat-uploads', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': b.type || file.type }, body: b }); const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw new Error(d.error || 'Upload failed.'); return d.key;
}

/* ───────── the contact sheet on listing / shop pages ───────── */
const isEventL = (L) => L.category?.slug === 'events-tickets', isProjectL = (L) => L.category?.slug === 'ideas-opportunities' && L.type === 'wanted';
const labelFor = (L) => (isEventL(L) ? 'Request tickets' : isProjectL(L) ? 'Offer to help' : CONTACT[L.type] || 'Message seller');
export function contactButton(L) { return h('button', { class: 'btn full', type: 'button', onclick: () => contactSheet(L) }, icon('chat-dots'), labelFor(L)); }
export async function contactSheet(L) {
  if (!state.account) { location.hash = '#/signin'; return; }
  const type = L.type; const bookable = ['rent', 'lease', 'hire', 'booking'].includes(type); let mode = type === 'wanted' ? 'offer' : type === 'exchange' ? 'swap_offer' : 'enquiry'; const isEvent = isEventL(L), isProject = isProjectL(L); if (isProject) mode = 'enquiry'; if (isEvent) mode = 'booking_request';
  const err = h('div', { class: 'form-err', role: 'alert' }); const msg = h('textarea', { rows: 4, maxlength: 2000, 'aria-label': 'Your message', placeholder: type === 'wanted' ? 'Tell them what you can offer…' : type === 'exchange' ? 'Say why this is a good swap…' : 'Hi, is this still available?' });
  const date = h('input', { type: 'date', min: new Date().toISOString().slice(0, 10), 'aria-label': 'Date' }), time = h('input', { type: 'time', 'aria-label': 'Time' }), dur = h('input', { maxlength: 40, placeholder: 'e.g. 2 days', 'aria-label': 'How long' }), note = h('textarea', { rows: 2, maxlength: 500, placeholder: 'Anything the seller should know?', 'aria-label': 'Notes' });
  const price = h('input', { type: 'number', min: 0, inputmode: 'decimal', placeholder: 'Your price (₦, optional)', 'aria-label': 'Your price' }); const pick = h('select', { 'aria-label': 'Your listing to offer' }, h('option', { value: '' }, type === 'exchange' ? 'Choose what you offer…' : 'Attach one of your listings (optional)'));
  const bookBox = h('div', { class: 'form', hidden: true }, h('div', { class: 'row2' }, date, time), dur, note);
  const offerBox = h('div', { class: 'form', hidden: !(type === 'wanted' || type === 'exchange') }, pick, type === 'wanted' && price);
  const types = (L.details?.ticketTypes || []); const left = L.ticketAvailability || {}; const tsel = h('select', { 'aria-label': 'Ticket type' }, types.map((t) => h('option', { value: t.name, disabled: left[t.name] === 0 }, `${t.name} · ${t.priceKobo ? naira(t.priceKobo) : 'Free'}${left[t.name] != null ? (left[t.name] > 0 ? ` · ${left[t.name]} left` : ' · sold out') : ''}`)));
  const tqty = h('input', { type: 'number', min: 1, max: 10, value: 1, inputmode: 'numeric', 'aria-label': 'How many tickets' }); const eventBox = h('div', { class: 'form' }, tsel, tqty, h('p', { class: 'note' }, 'The organiser will confirm and agree payment with you in chat, then issue your tickets.'));
  const roles = (L.details?.roles || []); const rsel = h('select', { 'aria-label': 'Role you could help with' }, h('option', { value: '' }, roles.length ? 'Which role could you help with?' : 'How could you help?'), ...roles.map((r) => h('option', { value: r }, r)), roles.length ? h('option', { value: 'Something else' }, 'Something else') : null); const roleBox = h('div', { class: 'form' }, rsel);
  const seg = bookable ? h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'What do you need?' }, [['enquiry', 'Ask a question'], ['booking_request', 'Request a booking']].map(([k, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === mode), class: k === mode ? 'on' : '', onclick: (e) => { mode = k; seg.querySelectorAll('button').forEach((b) => { b.className = ''; b.setAttribute('aria-checked', 'false'); }); e.currentTarget.className = 'on'; e.currentTarget.setAttribute('aria-checked', 'true'); bookBox.hidden = k !== 'booking_request'; } }, l))) : null;
  if ((type === 'wanted' || type === 'exchange') && !isProject) api('/me/listings').then((r) => r.listings.filter((x) => x.status === 'active' && x.moderation === 'approved' && x.listing_type !== 'wanted' && x.expires_at > Date.now() / 1000).forEach((x) => pick.append(h('option', { value: x.public_id }, x.title)))).catch(() => {});
  const send = h('button', { class: 'btn full', type: 'button', onclick: async () => {
    err.textContent = ''; send.disabled = true;
    try { const meta = isEvent ? { ticketType: tsel.value, quantity: Number(tqty.value) } : isProject ? { role: rsel.value || undefined } : mode === 'booking_request' ? { date: date.value || undefined, time: time.value, duration: dur.value, note: note.value } : mode === 'offer' || mode === 'swap_offer' ? { offerListingId: pick.value || undefined, priceNaira: price.value || undefined } : {};
      const r = await api('/me/conversations', { method: 'POST', body: { listingId: L.id, kind: mode, body: msg.value, meta } }); s.close(); toast('Message sent'); location.hash = '#/chats/' + r.id; }
    catch (x) { err.textContent = x.message; send.disabled = false; } } }, 'Send');
  const s = openSheet(put(h('div', { class: 'form' }), h('h2', null, labelFor(L)), h('p', { class: 'note' }, L.title), seg, bookable && bookBox, isEvent && eventBox, isProject && roleBox, (!isProject && (type === 'wanted' || type === 'exchange')) && offerBox, msg, err, send, h('p', { class: 'note' }, 'Never pay or share passwords outside CUDMAZE before you are sure who you are dealing with.')), { label: 'Contact seller' });
}

/* ───────── chat list ───────── */
export async function chatsView(root, id) {
  if (id) return threadView(root, id);
  const host = h('div', null, skeletons(3)); root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'Chats'), h('p', null, 'Questions, booking requests and offers.')), host));
  if (!state.account) { clear(host); return host.append(signIn()); }
  let list; try { list = (await api('/me/conversations')).conversations; } catch (e) { clear(host); return host.append(h('div', { class: 'form-err' }, e.message)); }
  clear(host); await saved.refreshUnread();
  if (!list.length) return host.append(emptyState({ icon: 'chat-dots', tone: 'sky', title: 'No conversations yet', text: 'Open a listing and tap “Message seller” to start one.', actions: [{ label: 'Explore', href: '#/explore' }] }));
  host.append(h('div', { class: 'convs' }, list.map((c) => h('a', { class: `card conv${c.unread ? ' unread' : ''}`, href: '#/chats/' + c.id }, person(c.other),
    h('div', { class: 'mine-b' }, h('div', { class: 'conv-top' }, h('b', null, c.other.name), h('span', { class: 'note' }, ago(c.lastAt))), c.listing && h('div', { class: 'note' }, c.listing.title), h('div', { class: 'conv-prev' }, c.preview || '…')), c.unread > 0 && h('span', { class: 'cnt inline' }, String(c.unread))))));
}

/* ───────── thread ───────── */
function bubble(m, otherRead, lastMine) {
  const kids = [];
  if (m.kind === 'booking_request' && m.meta.ticketType) kids.push(h('div', { class: 'req' }, h('b', null, icon('ticket-perforated'), ' Ticket request'), h('div', null, `${m.meta.quantity} × ${m.meta.ticketType}`), m.meta.note && h('div', { class: 'note' }, m.meta.note)));
  else if (m.kind === 'booking_request') { const d = m.meta; kids.push(h('div', { class: 'req' }, h('b', null, icon('calendar-check'), ' Booking request'), h('div', null, [d.date && `Date: ${dateText(Date.parse(d.date + 'T12:00:00Z') / 1000)}`, d.time && `Time: ${d.time}`, d.duration && `For: ${d.duration}`].filter(Boolean).join(' · ')), d.note && h('div', { class: 'note' }, d.note))); }
  if ((m.kind === 'offer' || m.kind === 'swap_offer') && (m.offer || m.meta.priceKobo != null)) kids.push(h('div', { class: 'req' }, h('b', null, icon(m.kind === 'offer' ? 'tag' : 'arrow-left-right'), m.kind === 'offer' ? ' Offer' : ' Swap offer'), m.meta.priceKobo != null && h('div', null, `Price: ${naira(m.meta.priceKobo)}`), m.offer && h('a', { class: 'offer', href: '#/listing/' + m.offer.id }, m.offer.image && h('img', { src: m.offer.image, alt: '' }), h('span', null, m.offer.title))));
  if (m.meta.role) kids.push(h('div', { class: 'req' }, h('b', null, icon('hand-thumbs-up'), ' Offering to help'), h('div', null, m.meta.role)));
  if (m.imageUrl) kids.push(h('a', { href: m.imageUrl, target: '_blank', rel: 'noopener' }, h('img', { class: 'pic', src: m.imageUrl, alt: 'Photo', loading: 'lazy' })));
  if (m.body) kids.push(h('div', { class: 'txt' }, m.body));
  return h('div', { class: `msg ${m.mine ? 'mine' : 'theirs'}`, 'data-id': m.id }, h('div', { class: 'bub' }, ...kids.filter(Boolean)), h('small', null, ago(m.createdAt), m.mine && lastMine && m.id <= otherRead ? ' · Seen' : ''));
}
async function threadView(root, id) {
  const wrap = h('div', { class: 'wrap view-in thread' }, skeletons(2)); root.append(wrap);
  if (!state.account) { clear(wrap); return wrap.append(signIn()); }
  let T; try { T = await api('/me/conversations/' + id); } catch (e) { clear(wrap); return wrap.append(emptyState({ icon: 'chat-dots', title: 'Conversation not found', text: 'It may belong to another account.', actions: [{ label: 'All chats', href: '#/chats' }] })); }
  saved.refreshUnread(); clear(wrap); let lastId = T.messages.at(-1)?.id || 0, otherRead = T.otherRead, canReply = T.canReply, blockedByMe = T.blockedByMe; const msgs = h('div', { class: 'msgs', 'aria-live': 'polite' }); const err = h('div', { class: 'form-err', role: 'alert' });
  const paint = (list) => { list.forEach((m) => msgs.append(bubble(m, otherRead, false))); relabel(); };
  const relabel = () => { msgs.querySelectorAll('small .seen').forEach((x) => x.remove()); const mine = [...msgs.querySelectorAll('.msg.mine')]; const last = mine.at(-1); if (last && Number(last.dataset.id) <= otherRead) last.querySelector('small').append(h('span', { class: 'seen' }, ' · Seen')); };
  paint(T.messages); msgs.scrollTop = msgs.scrollHeight;
  const menu = h('button', { class: 'btn ghost sm', type: 'button', 'aria-label': 'More options', onclick: () => moreSheet() }, icon('three-dots'));
  const moreSheet = () => { const s = openSheet(h('div', { class: 'form' }, h('h2', null, 'Options'),
    h('button', { class: 'btn ghost full', type: 'button', onclick: async () => { try { await api(`/me/conversations/${id}/block`, { method: blockedByMe ? 'DELETE' : 'PUT', body: {} }); s.close(); toast(blockedByMe ? 'Unblocked' : 'Blocked. They can no longer message you.'); clear(root); threadView(root, id); } catch (e) { toast(e.message, true); } } }, icon('slash-circle'), blockedByMe ? 'Unblock this person' : 'Block this person'),
    h('button', { class: 'btn ghost full', type: 'button', onclick: () => { s.close(); reportSheet(); } }, icon('flag'), 'Report this person')), { label: 'Options' }); };
  const reportSheet = () => { let reason = ''; const e2 = h('div', { class: 'form-err', role: 'alert' }); const note = h('textarea', { rows: 3, maxlength: 500, placeholder: 'Tell us what happened (optional)' });
    const s = openSheet(h('div', { class: 'form' }, h('h2', null, 'Report this person'), h('p', { class: 'note' }, 'Our team reviews reports. They will not be told who reported them.'),
      h('div', { class: 'seg col', role: 'radiogroup', 'aria-label': 'Reason' }, [['scam', 'Looks like a scam'], ['harassment', 'Harassment or abuse'], ['spam', 'Spam'], ['inappropriate', 'Inappropriate content'], ['fake', 'Fake identity'], ['other', 'Something else']].map(([v, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', onclick: (e) => { reason = v; e.currentTarget.parentNode.querySelectorAll('button').forEach((b) => { b.className = ''; b.setAttribute('aria-checked', 'false'); }); e.currentTarget.className = 'on'; e.currentTarget.setAttribute('aria-checked', 'true'); } }, l))), note, e2,
      h('button', { class: 'btn full', type: 'button', onclick: async () => { e2.textContent = ''; if (!reason) { e2.textContent = 'Choose a reason.'; return; } try { const r = await api(`/me/conversations/${id}/report`, { method: 'POST', body: { reason, details: note.value } }); s.close(); toast(r.duplicate ? 'You already reported this person' : 'Thanks, we will review it'); } catch (x) { e2.textContent = x.message; } } }, 'Send report')), { label: 'Report' }); };

  let pending = null; const input = h('textarea', { rows: 1, maxlength: 2000, placeholder: 'Write a message…', 'aria-label': 'Message', disabled: !canReply }); const chip = h('div', { class: 'chip-row' });
  const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', class: 'sr-only', id: 'chat-file', onchange: async () => { err.textContent = ''; const f = file.files[0]; file.value = ''; if (!f) return; chip.textContent = 'Uploading photo…'; try { pending = await uploadPhoto(f); chip.textContent = ''; chip.append(h('span', { class: 'st st-ok' }, icon('image'), ' Photo ready'), h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { pending = null; clear(chip); } }, 'Remove')); } catch (x) { chip.textContent = ''; err.textContent = x.message; } } });
  const sendBtn = h('button', { class: 'btn', type: 'submit', disabled: !canReply }, icon('send'), h('span', { class: 'hide-m' }, 'Send'));
  const form = h('form', { class: 'composer', onsubmit: async (e) => { e.preventDefault(); const body = input.value.trim(); if (!body && !pending) return; err.textContent = ''; sendBtn.disabled = true;
    try { await api(`/me/conversations/${id}/messages`, { method: 'POST', body: { body, image: pending || undefined } }); input.value = ''; pending = null; clear(chip); await poll(); } catch (x) { err.textContent = x.message; } sendBtn.disabled = !canReply; input.focus(); } },
    h('label', { class: 'btn ghost', for: 'chat-file', 'aria-label': 'Attach a photo', title: 'Attach a photo' }, icon('image')), file, input, sendBtn);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); } });
  const notice = () => (!canReply ? h('div', { class: 'banner warn' }, icon('slash-circle'), blockedByMe ? 'You blocked this person. Unblock them from the options menu to write again.' : "This person isn't accepting messages right now.") : null);
  const L = T.listing;
  const dealBar = () => (T.canConfirmDeal ? h('div', { class: 'banner' }, icon('patch-check'), h('div', null, h('b', null, 'Finished dealing with this buyer?'), h('div', { class: 'note' }, 'Marking it completed invites them to review you. Only confirm real deals.')), h('button', { class: 'btn sm', type: 'button', onclick: async (e) => { e.currentTarget.disabled = true; try { await api('/me/deals', { method: 'POST', body: { conversationId: id } }); toast('Marked as completed. The buyer was invited to review.'); clear(root); threadView(root, id); } catch (x) { toast(x.message, true); e.currentTarget.disabled = false; } } }, 'Mark completed'))
    : T.deal && T.deal.iAmBuyer ? (T.deal.reviewed ? h('div', { class: 'note' }, icon('star-fill'), ' You reviewed this deal.') : h('a', { class: 'btn gold sm', href: '#/review/' + T.deal.id }, icon('star'), 'Leave a review'))
    : T.deal ? h('div', { class: 'note' }, icon('patch-check'), T.deal.reviewed ? ' Deal completed and reviewed.' : ' Deal completed. The buyer can now review it.') : null);
  put(wrap, h('div', { class: 'thread-head' }, h('a', { class: 'btn ghost sm', href: '#/chats', 'aria-label': 'Back to chats' }, icon('arrow-left')), person(T.other), h('div', { class: 'mine-b' }, T.other.shopSlug ? h('a', { href: '#/seller/' + T.other.shopSlug }, h('b', null, T.other.name)) : h('b', null, T.other.name), L && h('a', { class: 'note', href: '#/listing/' + L.id }, 'About: ' + L.title)), menu),
    notice(), dealBar(), T.event ? h('button', { class: 'btn gold sm', type: 'button', onclick: () => issueTicketsSheet(id, T.event.ticketTypes, () => { clear(root); threadView(root, id); }) }, icon('ticket-perforated'), 'Issue tickets') : null, msgs, err, chip, form, h('p', { class: 'note' }, 'Keep payments and personal details inside trusted channels. CUDMAZE will never ask for your password.'));
  async function poll() { try { const r = await api(`/me/conversations/${id}?after=${lastId}`); otherRead = r.otherRead; if (r.messages.length) { const near = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 120; paint(r.messages); lastId = r.messages.at(-1).id; if (near || r.messages.some((m) => m.mine)) msgs.scrollTop = msgs.scrollHeight; saved.refreshUnread(); } else relabel(); } catch { /* temporary network trouble: next tick retries */ } }
  const timer = setInterval(() => { if (!msgs.isConnected) { clearInterval(timer); return; } if (document.visibilityState === 'visible') poll(); }, 5000);
}

/** "Message" on a shop page (no particular listing). */
export function messageButton(S) {
  return h('button', { class: 'btn ghost sm', type: 'button', onclick: () => {
    if (!state.account) { location.hash = '#/signin'; return; }
    const err = h('div', { class: 'form-err', role: 'alert' }); const msg = h('textarea', { rows: 4, maxlength: 2000, 'aria-label': 'Your message', placeholder: `Write to ${S.name}…` });
    const send = h('button', { class: 'btn full', type: 'button', onclick: async () => { err.textContent = ''; send.disabled = true; try { const r = await api('/me/conversations', { method: 'POST', body: { sellerSlug: S.slug, kind: 'text', body: msg.value } }); s.close(); location.hash = '#/chats/' + r.id; } catch (x) { err.textContent = x.message; send.disabled = false; } } }, 'Send');
    const s = openSheet(h('div', { class: 'form' }, h('h2', null, `Message ${S.name}`), msg, err, send), { label: 'Message seller' });
  } }, icon('chat-dots'), 'Message');
}
