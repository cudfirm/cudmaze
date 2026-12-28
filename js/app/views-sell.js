/* Seller side (Phase 2A): listing wizard, my listings, staff moderation queue, report sheet. No innerHTML; all text via the h() helper. */
import { h, icon, clear, naira, dateText, timeLeft, put } from './dom.js';
import { api } from './api.js';
import { state, setAccount, refreshMe } from './state.js';
import { toast, openSheet, emptyState, skeletons, CREATE_ACTIONS } from './ui.js';
import { responsesSheet } from './views-special.js';

const TYPES = [['sale', 'For sale', 'tag'], ['rent', 'Rent out', 'key'], ['lease', 'Lease', 'file-earmark-text'], ['hire', 'Hire / service', 'person-workspace'], ['booking', 'Bookable', 'calendar-check'], ['exchange', 'Swap', 'arrow-left-right'], ['free', 'Free', 'gift'], ['wanted', 'Wanted', 'search-heart']];
const UNITS = { sale: [['fixed', 'Fixed price'], ['from', 'Starting from']], rent: [['day', 'per day'], ['week', 'per week'], ['month', 'per month']], lease: [['month', 'per month'], ['week', 'per week'], ['day', 'per day']], hire: [['fixed', 'Fixed price'], ['hour', 'per hour'], ['day', 'per day'], ['from', 'Starting from']], booking: [['fixed', 'Fixed price'], ['hour', 'per hour'], ['day', 'per day'], ['from', 'Starting from']], exchange: [['fixed', 'Estimated value']], free: [['fixed', 'Free']], wanted: [['fixed', 'Budget'], ['from', 'Budget up to']] };
const PRESETS = { sale: { type: 'sale' }, rent: { type: 'rent' }, booking: { type: 'booking', category: 'services-skills' }, idea: { type: 'sale', category: 'ideas-opportunities', details: { intent: 'sale' } }, event: { type: 'sale', category: 'events-tickets' },
  opportunity: { type: 'wanted', category: 'ideas-opportunities', details: { intent: 'collaboration' } }, wanted: { type: 'wanted' }, swap: { type: 'exchange' } };
const PRICED = ['sale', 'rent', 'lease', 'hire', 'booking'];
const $ = (id, label, ctl, hint) => h('div', { class: 'field' }, h('label', { for: id }, label), ctl, hint && h('small', null, hint));
const gate = (root, a, inner) => root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('span', { class: `eyebrow tone-${a.tone}`, style: { color: 'var(--t)' } }, 'Create'), h('h1', null, a.title), h('p', null, a.sub)), inner));

/** Seller profile mini-form (shown once, before a first listing). */
function sellerGate(onDone) {
  const err = h('div', { class: 'form-err', role: 'alert' });
  const name = h('input', { id: 'sg-name', maxlength: 60, placeholder: 'e.g. Ada’s Gadgets', autocomplete: 'organization' }), city = h('input', { id: 'sg-city', maxlength: 60, placeholder: 'Lagos', autocomplete: 'address-level2' }), wa = h('input', { id: 'sg-wa', type: 'tel', inputmode: 'tel', placeholder: '0803 123 4567', autocomplete: 'tel' });
  const btn = h('button', { class: 'btn full', type: 'submit' }, 'Create seller profile');
  return h('form', { class: 'form card', onsubmit: async (e) => { e.preventDefault(); err.textContent = ''; btn.disabled = true; try { const r = await api('/me/seller', { method: 'POST', body: { name: name.value, city: city.value, whatsapp: wa.value } }); setAccount(r.account); onDone(); } catch (x) { err.textContent = x.message; btn.disabled = false; } } },
    h('h2', null, 'First, set up your seller profile'), h('p', { class: 'note' }, 'This is the name buyers see on your listings.'),
    $('sg-name', 'Shop or seller name', name), $('sg-city', 'City', city), $('sg-wa', 'WhatsApp number', wa, 'Buyers will contact you here. Chat inside CUDMAZE arrives in a later phase.'), err, btn);
}

async function squeeze(file) { // shrink big phone photos before upload: faster on mobile data, and always under the 5 MB server limit
  try {
    const bmp = await createImageBitmap(file); const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    let b = await new Promise((r) => c.toBlob(r, 'image/webp', 0.82)); if (!b || b.type !== 'image/webp') b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    return b && (s < 1 || b.size < file.size) ? b : file;
  } catch { return file; }
}

export async function wizardView(root, { type, id }) {
  const editing = !!id; const preset = PRESETS[type] || PRESETS.sale; const a = CREATE_ACTIONS.find((x) => x.type === type) || CREATE_ACTIONS[0];
  if (type === 'ad') return gate(root, a, emptyState({ icon: 'megaphone', tone: 'coral', title: 'Advertising opens with payments', text: 'Promotion packages arrive with Phase 4. Meanwhile, you can publish a normal listing for free.', actions: [{ label: 'Sell something', href: '#/create/sale' }] }));
  if (!state.account) return gate(root, a, emptyState({ icon: a.icon, tone: a.tone, title: 'Sign in to get started', text: 'You need a free account to publish. It takes under a minute with Google or your phone.', actions: [{ label: 'Sign in', href: '#/signin' }] }));
  if (!state.account.seller) return gate(root, a, sellerGate(() => { clear(root); wizardView(root, { type, id }); }));

  const f = { type: preset.type, category: preset.category || '', subcategory: '', title: '', description: '', priceNaira: '', priceUnit: '', negotiable: false, city: state.account.seller.city || '', area: '', details: { ...(preset.details || {}) }, contact: { whatsapp: true, chat: true }, images: [], durationDays: 30 };
  let status = 'draft', listingId = id || null, moderation = 'approved', step = 0, expires = null;
  if (editing) {
    const wrap = h('div', { class: 'wrap view-in' }, skeletons(3)); root.append(wrap);
    try { const { listing: l } = await api('/me/listings/' + id); Object.assign(f, { type: l.type, category: l.category, subcategory: l.subcategory, title: l.title, description: l.description, priceNaira: l.priceNaira, priceUnit: l.priceUnit, negotiable: l.negotiable, city: l.city, area: l.area, details: l.details || {}, contact: { whatsapp: true, chat: true, ...(l.contact || {}) }, durationDays: l.durationDays || 30, images: l.images.map((k) => ({ key: k, url: '/api/media/' + k })) }); status = l.status; moderation = l.moderation; expires = l.expiresAt;
      const d = f.details; if (d.depositKobo != null) d.depositNaira = d.depositKobo / 100; if (d.budgetKobo != null) d.budgetNaira = d.budgetKobo / 100; if (Array.isArray(d.ticketTypes)) d.ticketTypes = d.ticketTypes.map((t) => ({ name: t.name, priceNaira: (t.priceKobo || 0) / 100, quantity: t.quantity })); }
    catch (x) { clear(wrap); return wrap.append(emptyState({ icon: 'exclamation-circle', title: 'Listing not found', text: x.message, actions: [{ label: 'My listings', href: '#/my-listings' }] })); }
    wrap.remove();
  }
  const live = editing && status !== 'draft'; // type + category are locked once published; duration only changes through renewal
  const err = h('div', { class: 'form-err', role: 'alert' }); const body = h('div', null); const bar = h('div', { class: 'wiz-bar' });
  const steps = ['What', 'Details', 'Photos', 'Publish']; const dots = h('ol', { class: 'wiz-steps' }, steps.map((s, i) => h('li', { class: i === 0 ? 'on' : '' }, h('span', null, i + 1), s)));
  const det = (k) => f.details[k] ?? '';
  const setD = (k, v) => { f.details[k] = v; };
  const text = (id, label, get, set, o = {}) => $(id, label, o.area ? h('textarea', { id, maxlength: o.max, rows: o.rows || 4, oninput: (e) => set(e.target.value) }, get()) : h('input', { id, type: o.type || 'text', value: get(), maxlength: o.max, min: o.min, step: o.step, inputmode: o.mode, placeholder: o.ph || '', oninput: (e) => set(e.target.value) }), o.hint);
  const select = (id, label, opts, get, set, o = {}) => { const s = h('select', { id, disabled: o.disabled, onchange: (e) => set(e.target.value) }, opts.map(([v, l]) => h('option', { value: v, selected: v === get() }, l))); return $(id, label, s, o.hint); };
  const cats = state.categories; const catObj = () => cats.find((c) => c.slug === f.category);

  function stepWhat() {
    const typeChips = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Listing type' }, TYPES.map(([v, l, ic]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(f.type === v), class: f.type === v ? 'on' : '', disabled: live, onclick: () => { f.type = v; f.priceUnit = ''; render(); } }, icon(ic), l)));
    const sub = catObj()?.subcategories || [];
    return [h('div', { class: 'field' }, h('label', null, 'What are you doing?'), typeChips, live && h('small', null, 'Type and category cannot change after publishing.')),
      select('w-cat', 'Category', [['', 'Choose a category…'], ...cats.map((c) => [c.slug, c.name])], () => f.category, (v) => { f.category = v; f.subcategory = ''; render(); }, { disabled: live }),
      sub.length ? select('w-sub', 'Subcategory (optional)', [['', 'Any'], ...sub.map((s) => [s.slug, s.name])], () => f.subcategory, (v) => { f.subcategory = v; }) : null,
      text('w-title', 'Title', () => f.title, (v) => { f.title = v; }, { max: 100, ph: 'Say what it is, clearly', hint: 'Be specific: brand, model, size.' }),
      text('w-desc', 'Description', () => f.description, (v) => { f.description = v; }, { area: true, max: 4000, rows: 6, hint: 'What is included, condition, and anything a buyer should know.' })];
  }
  function stepDetails() {
    const t = f.type, out = []; const units = UNITS[t]; if (!f.priceUnit || !units.some(([u]) => u === f.priceUnit)) f.priceUnit = units[0][0];
    if (t !== 'free') out.push(h('div', { class: 'row2' }, text('w-price', t === 'wanted' || t === 'exchange' ? 'Budget / value (₦, optional)' : 'Price (₦)', () => f.priceNaira, (v) => { f.priceNaira = v; }, { type: 'number', min: 0, step: '1', mode: 'decimal', ph: '0' }), units.length > 1 ? select('w-unit', 'Pricing', units, () => f.priceUnit, (v) => { f.priceUnit = v; }) : null));
    if (PRICED.includes(t)) out.push(h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.negotiable, onchange: (e) => { f.negotiable = e.target.checked; } }), 'Price is negotiable'));
    if (t === 'rent' || t === 'lease') out.push(text('d-dep', 'Deposit (₦, optional)', () => det('depositNaira'), (v) => setD('depositNaira', v), { type: 'number', min: 0 }),
      h('div', { class: 'row2' }, text('d-min', 'Minimum rental', () => det('minDuration'), (v) => setD('minDuration', v), { type: 'number', min: 1 }), text('d-max', 'Maximum rental', () => det('maxDuration'), (v) => setD('maxDuration', v), { type: 'number', min: 1 })),
      select('d-du', 'Duration counted in', [['day', 'Days'], ['week', 'Weeks'], ['month', 'Months']], () => det('durationUnit') || (t === 'lease' ? 'month' : 'day'), (v) => setD('durationUnit', v)),
      select('d-ful', 'Pickup or delivery', [['pickup', 'Pickup only'], ['delivery', 'Delivery only'], ['both', 'Pickup or delivery']], () => det('fulfilment') || 'pickup', (v) => setD('fulfilment', v)),
      text('d-ret', 'Return conditions', () => det('returnConditions'), (v) => setD('returnConditions', v), { area: true, max: 500, rows: 3, hint: 'Condition, cleaning, late fees, damage policy.' }), text('d-av', 'Availability', () => det('availability'), (v) => setD('availability', v), { max: 300, ph: 'e.g. Weekends and public holidays' }));
    if (t === 'hire' || t === 'booking') out.push(select('d-mode', 'Where is it delivered?', [['physical', 'In person'], ['remote', 'Remote / online'], ['both', 'Both']], () => det('mode') || 'physical', (v) => setD('mode', v)), text('d-av', 'Availability', () => det('availability'), (v) => setD('availability', v), { max: 300, ph: 'e.g. Mon–Sat, 9am–6pm' }),
      text('d-port', 'Portfolio links (one per line, https only)', () => (det('portfolio') || []).join('\n'), (v) => setD('portfolio', v.split('\n').map((s) => s.trim()).filter(Boolean)), { area: true, rows: 3, max: 900 }));
    if (t === 'exchange') out.push(text('d-off', 'What you are offering', () => det('offering'), (v) => setD('offering', v), { max: 400 }), text('d-want', 'What you want in return', () => det('wanting'), (v) => setD('wanting', v), { max: 400 }));
    if (t === 'wanted') out.push(text('d-by', 'Needed by (optional)', () => det('neededBy'), (v) => setD('neededBy', v), { type: 'date' }));
    if (f.category === 'events-tickets') { if (!Array.isArray(f.details.ticketTypes) || !f.details.ticketTypes.length) f.details.ticketTypes = [{ name: 'Regular', priceNaira: '', quantity: '' }];
      out.push(h('h3', null, 'Event'), text('e-date', 'Date and time', () => det('eventDate'), (v) => setD('eventDate', v), { type: 'datetime-local' }), text('e-venue', 'Venue', () => det('venue'), (v) => setD('venue', v), { max: 150 }), text('e-book', 'Booking details', () => det('bookingDetails'), (v) => setD('bookingDetails', v), { area: true, rows: 3, max: 600 }), h('h3', null, 'Tickets'),
        ...f.details.ticketTypes.map((tk, i) => h('div', { class: 'row3' }, text(`tk-n${i}`, 'Ticket name', () => tk.name, (v) => { tk.name = v; }, { max: 60 }), text(`tk-p${i}`, 'Price (₦)', () => tk.priceNaira, (v) => { tk.priceNaira = v; }, { type: 'number', min: 0 }), text(`tk-q${i}`, 'Quantity', () => tk.quantity, (v) => { tk.quantity = v; }, { type: 'number', min: 1 }))),
        f.details.ticketTypes.length < 5 && h('button', { type: 'button', class: 'btn ghost', onclick: () => { f.details.ticketTypes.push({ name: '', priceNaira: '', quantity: '' }); render(); } }, icon('plus-lg'), 'Add ticket type')); }
    if (f.category === 'ideas-opportunities' && f.type === 'wanted') { const NEED = [['partners', 'Partners'], ['investors', 'Investors'], ['sponsors', 'Sponsors'], ['volunteers', 'Volunteers'], ['contributors', 'Skilled contributors']]; if (!Array.isArray(f.details.needs)) f.details.needs = [];
      out.push(h('h3', null, 'Your project'), select('pj-stage', 'Where is it now?', [['idea', 'Just an idea'], ['prototype', 'Prototype / in progress'], ['launched', 'Already launched']], () => det('stage') || 'idea', (v) => setD('stage', v)),
        h('div', { class: 'field' }, h('label', null, 'Who are you looking for?'), ...NEED.map(([k, l]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.details.needs.includes(k), onchange: (e) => { const a = new Set(f.details.needs); e.target.checked ? a.add(k) : a.delete(k); f.details.needs = [...a]; } }), l))),
        text('pj-roles', 'Roles needed (one per line, up to 8)', () => (Array.isArray(det('roles')) ? det('roles').join('\n') : det('roles')), (v) => setD('roles', v.split('\n')), { area: true, rows: 4, max: 700, hint: 'For example: Electrical engineer, Social media manager.' })); }
    if (f.category === 'ideas-opportunities' || f.category === 'brands-businesses') out.push(h('h3', null, 'Ownership & privacy'),
      select('i-int', 'What are you offering?', [['sale', 'Sell it'], ['licensing', 'License it'], ['partnership', 'Find a partner'], ['investment', 'Find an investor'], ['collaboration', 'Find collaborators']], () => det('intent') || 'sale', (v) => setD('intent', v)),
      select('i-conf', 'Confidentiality', [['public', 'Public summary only'], ['on_request', 'Share details on request'], ['nda', 'Only after an NDA']], () => det('confidentiality') || 'on_request', (v) => setD('confidentiality', v), { hint: 'Never put secrets in the description: it is public.' }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: det('ownershipDeclared') === true, onchange: (e) => setD('ownershipDeclared', e.target.checked) }), 'I own this, or I am authorised to offer it.'), h('p', { class: 'note' }, 'Ideas, business and brand listings are reviewed before they go public.'));
    return out;
  }
  function stepPhotos() {
    const grid = h('div', { class: 'photos' }); const note = h('p', { class: 'note' }); const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, class: 'sr-only', id: 'ph-in' });
    const paint = () => { clear(grid); f.images.forEach((im, i) => grid.append(h('figure', { class: 'ph' }, h('img', { src: im.url, alt: `Photo ${i + 1}`, loading: 'lazy' }), i === 0 && h('span', { class: 'cover' }, 'Cover'),
      h('div', { class: 'ph-act' }, i > 0 && h('button', { type: 'button', 'aria-label': 'Make cover photo', onclick: () => { f.images.unshift(...f.images.splice(i, 1)); paint(); } }, icon('star')), h('button', { type: 'button', 'aria-label': 'Remove photo', onclick: () => { f.images.splice(i, 1); paint(); } }, icon('trash')))))); note.textContent = `${f.images.length}/8 photos. The first photo is your cover.`; };
    input.addEventListener('change', async () => {
      err.textContent = ''; for (const file of [...input.files]) { if (f.images.length >= 8) { err.textContent = 'You can add up to 8 photos.'; break; }
        note.textContent = 'Uploading…'; try { const b = await squeeze(file); const r = await fetch('/api/me/uploads', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': b.type || file.type }, body: b }); const d = await r.json().catch(() => ({})); if (!r.ok || !d.ok) throw new Error(d.error || 'Upload failed.'); f.images.push({ key: d.key, url: d.url }); }
        catch (x) { err.textContent = x.message; } } input.value = ''; paint(); });
    paint(); return [h('p', { class: 'note' }, f.type === 'wanted' || f.type === 'exchange' ? 'Photos are optional here.' : 'Add clear photos in good light. Buyers trust listings with several.'), grid, h('label', { class: 'btn ghost', for: 'ph-in' }, icon('camera'), 'Add photos'), input, note];
  }
  function stepPublish() {
    const days = [[7, '7 days'], [14, '14 days'], [30, '30 days']]; const pk = Object.fromEntries((state.config.packages || []).map((p) => [p.days, p.priceKobo]));
    const out = [text('p-city', 'City', () => f.city, (v) => { f.city = v; }, { max: 60 }), text('p-area', 'Area (optional)', () => f.area, (v) => { f.area = v; }, { max: 60, ph: 'e.g. Yaba' }),
      h('div', { class: 'field' }, h('label', null, 'How buyers reach you'), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.contact.whatsapp, onchange: (e) => { f.contact.whatsapp = e.target.checked; } }), 'WhatsApp'), h('small', null, 'In-app chat arrives in a later phase.'))];
    if (!live) out.push(h('div', { class: 'field' }, h('label', null, 'Listing duration'), h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Listing duration' }, days.map(([d, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(f.durationDays === d), class: f.durationDays === d ? 'on' : '', onclick: () => { f.durationDays = d; render(); } }, l, h('small', null, pk[d] > 0 ? naira(pk[d]) : 'Free')))), h('small', null, 'Your listing is removed from search automatically when time is up. You can renew it later.')));
    else out.push(h('p', { class: 'note' }, icon('clock'), expires ? ` Live until ${dateText(expires)}` : ' Not live yet'));
    if (f.category === 'ideas-opportunities' || f.category === 'brands-businesses') out.push(h('div', { class: 'banner warn' }, icon('shield-check'), 'This listing will be reviewed by our team before it appears publicly.'));
    out.push(h('div', { class: 'review card' }, h('b', null, f.title || 'Untitled'), h('div', { class: 'note' }, `${(TYPES.find((t) => t[0] === f.type) || [])[1]} · ${catObj()?.name || 'No category'} · ${f.priceNaira !== '' ? '₦' + Number(f.priceNaira).toLocaleString('en-NG') : 'No price'}`), h('div', { class: 'note' }, `${f.images.length} photo${f.images.length === 1 ? '' : 's'}`)));
    return out;
  }
  const payload = (action) => ({ action, ...f, images: f.images.map((i) => i.key), details: f.details });
  async function submit(action) {
    err.textContent = ''; bar.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      const r = listingId ? await api('/me/listings/' + listingId, { method: 'PUT', body: payload(action) }) : await api('/me/listings', { method: 'POST', body: payload(action) });
      listingId = r.id; await refreshMe().catch(() => {});
      if (action === 'draft') { toast('Draft saved'); location.hash = '#/my-listings'; return; }
      clear(root); root.append(h('div', { class: 'wrap view-in' }, emptyState(r.status === 'pending_payment' ? { icon: 'credit-card', tone: 'gold', title: 'Almost there', text: 'This package needs payment, which opens in Phase 4. Your listing is saved as a draft until then.', actions: [{ label: 'My listings', href: '#/my-listings' }] }
        : r.moderation === 'pending_review' ? { icon: 'shield-check', tone: 'gold', title: 'Submitted for review', text: 'Our team checks ideas, businesses and some other listings before they go public. You will see the result in My listings.', actions: [{ label: 'My listings', href: '#/my-listings' }] }
        : { icon: 'check2-circle', tone: 'jade', title: live ? 'Changes saved' : 'Your listing is live', text: live ? 'Your updates are now visible.' : 'Buyers can find it in search and in its category right away.', actions: [{ label: 'View listing', href: '#/listing/' + r.id }, { label: 'My listings', href: '#/my-listings' }] })));
    } catch (x) { err.textContent = x.message; bar.querySelectorAll('button').forEach((b) => { b.disabled = false; }); err.scrollIntoView({ block: 'center' }); }
  }
  function render() {
    clear(body); clear(bar); [...dots.children].forEach((li, i) => { li.className = i === step ? 'on' : i < step ? 'done' : ''; });
    put(body, [stepWhat, stepDetails, stepPhotos, stepPublish][step]());
    if (step > 0) bar.append(h('button', { class: 'btn ghost', type: 'button', onclick: () => { step--; render(); window.scrollTo({ top: 0 }); } }, 'Back'));
    if (step < 3) bar.append(h('button', { class: 'btn', type: 'button', onclick: () => { err.textContent = ''; if (step === 0 && (!f.category || f.title.trim().length < 3)) { err.textContent = 'Choose a category and add a title first.'; return; } step++; render(); window.scrollTo({ top: 0 }); } }, 'Next', icon('arrow-right')));
    else put(bar, !live && h('button', { class: 'btn ghost', type: 'button', onclick: () => submit('draft') }, 'Save draft'), h('button', { class: 'btn gold', type: 'button', onclick: () => submit('publish') }, live ? 'Save changes' : 'Publish'));
  }
  const rejected = editing && moderation === 'rejected';
  gate(root, editing ? { tone: 'jade', title: 'Edit listing', sub: live ? 'Changes go live as soon as you save.' : 'Finish your draft and publish when ready.' } : a, h('div', { class: 'wizard' }, rejected && h('div', { class: 'banner warn' }, icon('exclamation-circle'), 'This listing was not approved. Edit it and save to resubmit for review.'), dots, h('div', { class: 'form' }, body, err), bar));
  render();
}

const statusOf = (l) => {
  const now = Date.now() / 1000;
  if (l.status === 'draft') return ['Draft', 'draft'];
  if (l.status === 'archived') return ['Archived', 'off'];
  if (l.status === 'suspended') return ['Suspended', 'bad'];
  if (l.status === 'pending_payment') return ['Awaiting payment', 'warn'];
  if (l.moderation === 'pending_review') return ['In review', 'warn'];
  if (l.moderation === 'rejected') return ['Not approved', 'bad'];
  if (!l.expires_at || l.expires_at <= now) return ['Expired', 'off'];
  return [`Live · ${timeLeft(l.expires_at)}`, 'ok'];
};
function renewSheet(l, done) {
  const pk = Object.fromEntries((state.config.packages || []).map((p) => [p.days, p.priceKobo])); let days = 30; const err = h('div', { class: 'form-err', role: 'alert' }); const hist = h('div', { class: 'note' });
  const seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Renewal length' }, [7, 14, 30].map((d) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(d === days), class: d === days ? 'on' : '', onclick: (e) => { days = d; seg.querySelectorAll('button').forEach((b) => { b.className = ''; b.setAttribute('aria-checked', 'false'); }); e.currentTarget.className = 'on'; e.currentTarget.setAttribute('aria-checked', 'true'); } }, `${d} days`, h('small', null, pk[d] > 0 ? naira(pk[d]) : 'Free'))));
  const expired = !l.expires_at || l.expires_at <= Date.now() / 1000;
  const s = openSheet(h('div', { class: 'form' }, h('h2', null, 'Renew listing'), h('p', { class: 'note' }, expired ? 'This listing has expired. Renewing brings it back to search straight away.' : `Live until ${dateText(l.expires_at)}. Renewing adds time after that date.`), seg, hist, err,
    h('button', { class: 'btn full', type: 'button', onclick: async (e) => { err.textContent = ''; e.currentTarget.disabled = true; try { const r = await api(`/me/listings/${l.public_id}/renew`, { method: 'POST', body: { durationDays: days } }); s.close(); toast(`Renewed until ${dateText(r.expiresAt)}`); done(); } catch (x) { err.textContent = x.message; e.currentTarget.disabled = false; } } }, 'Renew now')), { label: 'Renew listing' });
  api(`/me/listings/${l.public_id}/renewals`).then((r) => { if (r.renewals.length) hist.textContent = `Renewed ${r.renewals.length} time${r.renewals.length === 1 ? '' : 's'} before. Last: ${dateText(r.renewals[0].at)}.`; }).catch(() => {});
}
export async function myListingsView(root) {
  const wrap = h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'My listings'), h('p', null, 'Everything you have published, drafted or archived.')));
  root.append(wrap); if (!state.account) return wrap.append(emptyState({ icon: 'person-circle', title: 'Sign in to see your listings', text: 'Your listings live in your free account.', actions: [{ label: 'Sign in', href: '#/signin' }] }));
  const list = h('div', { class: 'mylist' }, skeletons(3)); wrap.append(h('a', { class: 'btn', href: '#/create/sale', style: { marginBottom: '14px' } }, icon('plus-lg'), 'New listing'), list);
  async function load() {
    let rows; try { rows = (await api('/me/listings')).listings; } catch (x) { clear(list); return list.append(h('div', { class: 'form-err' }, x.message)); }
    clear(list); if (!rows.length) return list.append(emptyState({ icon: 'tag', title: 'No listings yet', text: 'Publish your first listing. It takes a couple of minutes.', actions: [{ label: 'Sell something', href: '#/create/sale' }] }));
    for (const l of rows) {
      const [label, tone] = statusOf(l); const thumb = l.cover ? (l.cover_storage === 'r2' ? '/api/media/' + l.cover : '/' + l.cover) : null; let armed = false;
      const del = h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { if (!armed) { armed = true; del.textContent = l.status === 'draft' ? 'Tap again to delete' : 'Tap again to archive'; setTimeout(() => { armed = false; del.textContent = l.status === 'draft' ? 'Delete' : 'Archive'; }, 4000); return; }
        try { await api('/me/listings/' + l.public_id, { method: 'DELETE', body: {} }); toast(l.status === 'draft' ? 'Draft deleted' : 'Listing archived'); load(); } catch (x) { toast(x.message, true); } } }, l.status === 'draft' ? 'Delete' : 'Archive');
      list.append(h('article', { class: 'mine card' }, thumb ? h('img', { src: thumb, alt: '', loading: 'lazy' }) : h('div', { class: 'ph0' }, icon('image')),
        h('div', { class: 'mine-b' }, h('b', null, l.title), h('div', { class: 'note' }, `${l.cat_name} · ${l.views} views`), h('span', { class: `st st-${tone}` }, label), l.moderation === 'rejected' && l.moderation_note && h('div', { class: 'note' }, 'Reason: ' + l.moderation_note), l.status === 'suspended' && l.moderation_note && h('div', { class: 'note' }, 'Reason: ' + l.moderation_note),
          h('div', { class: 'mine-act' }, (['active', 'expiring_soon', 'expired'].includes(l.status) && l.moderation === 'approved' && l.expires_at && l.expires_at <= Date.now() / 1000 + 7 * 86400) && h('button', { class: 'btn gold sm', type: 'button', onclick: () => renewSheet(l, load) }, 'Renew'), ['wanted', 'exchange'].includes(l.listing_type) && l.status !== 'draft' && h('button', { class: 'btn ghost sm', type: 'button', onclick: () => responsesSheet(l) }, 'Responses'), l.cat_slug === 'events-tickets' && l.status !== 'draft' && h('a', { class: 'btn ghost sm', href: '#/events/' + l.public_id }, 'Event desk'), !['archived', 'suspended'].includes(l.status) && h('a', { class: 'btn sm', href: '#/edit/' + l.public_id }, 'Edit'), l.status !== 'draft' && h('a', { class: 'btn ghost sm', href: '#/listing/' + l.public_id }, 'View'), l.status !== 'archived' && del))));
    }
  } load();
}

export function reportSheet(listingId) {
  if (!state.account) { location.hash = '#/signin'; return; }
  const REASONS = [['scam', 'Looks like a scam'], ['prohibited', 'Prohibited item or service'], ['counterfeit', 'Counterfeit or fake'], ['misleading', 'Misleading or wrong details'], ['duplicate', 'Duplicate listing'], ['offensive', 'Offensive content'], ['other', 'Something else']];
  let reason = ''; const err = h('div', { class: 'form-err', role: 'alert' }); const note = h('textarea', { maxlength: 500, rows: 3, placeholder: 'Anything else we should know? (optional)' });
  const s = openSheet(h('div', { class: 'form' }, h('h2', null, 'Report this listing'), h('p', { class: 'note' }, 'Reports are reviewed by our team. The seller is not told who reported.'),
    h('div', { class: 'seg col', role: 'radiogroup', 'aria-label': 'Reason' }, REASONS.map(([v, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', onclick: (e) => { reason = v; e.currentTarget.parentNode.querySelectorAll('button').forEach((b) => { b.className = ''; b.setAttribute('aria-checked', 'false'); }); e.currentTarget.className = 'on'; e.currentTarget.setAttribute('aria-checked', 'true'); } }, l))),
    note, err, h('button', { class: 'btn full', type: 'button', onclick: async () => { err.textContent = ''; if (!reason) { err.textContent = 'Choose a reason.'; return; } try { const r = await api(`/listings/${listingId}/report`, { method: 'POST', body: { reason, details: note.value } }); s.close(); toast(r.duplicate ? 'You already reported this listing' : 'Thanks — we will review it'); } catch (x) { err.textContent = x.message; } } }, 'Send report')), { label: 'Report listing' });
}

export async function adminView(root) {
  const staff = state.account && ['admin', 'moderator'].includes(state.account.role);
  const wrap = h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'Moderation'), h('p', null, 'Listings waiting for review and open reports.'))); root.append(wrap);
  if (!staff) return wrap.append(emptyState({ icon: 'compass', title: 'Page not found', text: 'That page does not exist.', actions: [{ label: 'Go home', href: '#/' }] }));
  const out = h('div', null, skeletons(2)); wrap.append(out);
  async function act(id, action, note) { try { await api(`/admin/listings/${id}/moderate`, { method: 'POST', body: { action, note } }); toast('Done'); load(); } catch (x) { toast(x.message, true); } }
  async function load() {
    let q; try { q = await api('/admin/queue'); } catch (x) { clear(out); return out.append(h('div', { class: 'form-err' }, x.message)); } clear(out);
    out.append(h('h2', null, `Waiting for review (${q.held.length})`)); if (!q.held.length) out.append(h('p', { class: 'note' }, 'Nothing waiting.'));
    for (const l of q.held) { const note = h('input', { placeholder: 'Note to seller (required to reject)', maxlength: 300 });
      out.append(h('article', { class: 'card mine-b' }, h('b', null, l.title), h('div', { class: 'note' }, `${l.cat_name} · ${l.seller_name} · ${l.moderation_note || 'sensitive / filtered'} · ${l.open_reports} open report(s)`), h('a', { href: '#/listing/' + l.public_id }, 'Open listing'), note,
        h('div', { class: 'mine-act' }, h('button', { class: 'btn sm', onclick: () => act(l.public_id, 'approve') }, 'Approve'), h('button', { class: 'btn ghost sm', onclick: () => act(l.public_id, 'reject', note.value) }, 'Reject'), h('button', { class: 'btn ghost sm', onclick: () => act(l.public_id, 'suspend', note.value) }, 'Suspend')))); }
    out.append(h('h2', { style: { marginTop: '24px' } }, `Reported people (${(q.userReports || []).length})`)); if (!(q.userReports || []).length) out.append(h('p', { class: 'note' }, 'No reported people.'));
    for (const u of (q.userReports || [])) { const note = h('input', { placeholder: 'Note (required to suspend)', maxlength: 300 }); const res = async (action) => { try { await api(`/admin/user-reports/${u.id}/resolve`, { method: 'POST', body: { action, note: note.value } }); toast('Done'); load(); } catch (x) { toast(x.message, true); } };
      out.append(h('article', { class: 'card mine-b' }, h('b', null, `${u.reportedName} · ${u.reason}`), h('div', { class: 'note' }, `${u.details || 'No details'} · ${u.openAgainst} open report(s) against this person · ${dateText(u.at)}`), note, h('div', { class: 'mine-act' }, h('button', { class: 'btn ghost sm', onclick: () => res('dismiss') }, 'Dismiss'), h('button', { class: 'btn sm', onclick: () => res('suspend') }, 'Suspend account')))); }
    if ((q.suspended || []).length) { out.append(h('h2', { style: { marginTop: '24px' } }, `Suspended accounts (${q.suspended.length})`)); for (const a of q.suspended) out.append(h('article', { class: 'card mine' }, h('div', { class: 'mine-b' }, h('b', null, a.name), h('div', { class: 'mine-act' }, h('button', { class: 'btn ghost sm', onclick: async () => { try { await api(`/admin/accounts/${a.id}/restore`, { method: 'POST', body: {} }); toast('Restored'); load(); } catch (x) { toast(x.message, true); } } }, 'Restore account'))))); }
    if ((q.reviewReports || []).length) { out.append(h('h2', { style: { marginTop: '24px' } }, `Reported reviews (${q.reviewReports.length})`)); for (const r of q.reviewReports) { const act = async (action) => { try { await api(`/admin/reviews/${r.reviewId}/moderate`, { method: 'POST', body: { action } }); toast('Done'); load(); } catch (x) { toast(x.message, true); } };
      out.append(h('article', { class: 'card mine-b' }, h('b', null, `${r.rating}★ by ${r.reviewer} · reported as ${r.reason.replace('_', ' ')}`), h('div', { class: 'note' }, r.body || '(no text)'), r.details && h('div', { class: 'note' }, 'Reporter says: ' + r.details), h('div', { class: 'mine-act' }, h('button', { class: 'btn ghost sm', onclick: () => act('dismiss') }, 'Keep review'), h('button', { class: 'btn sm', onclick: () => act('hide') }, 'Hide review')))); } }
    out.append(h('h2', { style: { marginTop: '24px' } }, `Open reports (${q.reports.length})`)); if (!q.reports.length) out.append(h('p', { class: 'note' }, 'No open reports.'));
    for (const r of q.reports) out.append(h('article', { class: 'card mine-b' }, h('b', null, r.title), h('div', { class: 'note' }, `${r.reason}${r.details ? ': ' + r.details : ''} · ${dateText(r.created_at)}`), h('div', { class: 'mine-act' }, h('a', { class: 'btn ghost sm', href: '#/listing/' + r.public_id }, 'Open'),
      h('button', { class: 'btn ghost sm', onclick: async () => { try { await api(`/admin/reports/${r.id}/dismiss`, { method: 'POST', body: {} }); load(); } catch (x) { toast(x.message, true); } } }, 'Dismiss'), h('button', { class: 'btn sm', onclick: () => act(r.public_id, 'suspend', 'Removed after report') }, 'Suspend listing'))));
  } load();
}
