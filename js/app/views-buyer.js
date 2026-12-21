/* Buyer screens (Phase 2B): Saved (favourites / collections / searches / following), Cart, shared collections, plus the small controls used on listing pages. */
import { h, icon, clear, naira, dateText } from './dom.js';
import { api, qs } from './api.js';
import { state } from './state.js';
import { saved, onSaved } from './saved.js';
import { toast, openSheet, emptyState, skeletons, mosaic, avatar } from './ui.js';

const signInPrompt = (title, text) => emptyState({ icon: 'person-circle', title, text, actions: [{ label: 'Sign in', href: '#/signin' }] });
const confirmTap = (btn, label, run) => { let armed = false, t; const orig = btn.textContent; btn.addEventListener('click', () => { if (!armed) { armed = true; btn.textContent = label; t = setTimeout(() => { armed = false; btn.textContent = orig; }, 4000); return; } clearTimeout(t); run(); }); return btn; };

/* ───────── controls used on listing / seller / explore pages ───────── */
export function heartText(id) { // "Save" button on the listing page (kept in sync with card hearts)
  const b = h('button', { class: 'btn ghost heart heart-text', type: 'button', 'data-id': id, onclick: () => saved.toggleFav(id) }, icon('heart'), h('span', null, 'Save'));
  return b;
}
export function followButton(slug, { compact = false } = {}) {
  const b = h('button', { class: `btn ghost follow${compact ? ' sm' : ''}`, type: 'button' }); const paint = () => { const on = saved.isFollowing(slug); clear(b); b.append(icon(on ? 'person-check' : 'person-plus'), on ? 'Following' : 'Follow'); b.setAttribute('aria-pressed', String(on)); };
  b.onclick = () => saved.toggleFollow(slug); paint(); onSaved(() => { if (b.isConnected) paint(); }); return b;
}
export function saveSearchButton(getParams) {
  return h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => {
    if (!state.account) { location.hash = '#/signin'; return; }
    try { const r = await api('/me/saved-searches', { method: 'POST', body: getParams() }); toast(r.duplicate ? 'You already saved this search' : 'Search saved'); } catch (e) { toast(e.message, true); }
  } }, icon('bell'), 'Save search');
}
export function collectionPicker(listingId) {
  if (!state.account) { location.hash = '#/signin'; return; }
  const body = h('div', { class: 'form' }, skeletons(1)); const err = h('div', { class: 'form-err', role: 'alert' });
  const sheet = openSheet(h('div', null, h('h2', null, 'Save to a collection'), body, err), { label: 'Save to a collection' });
  async function load() {
    let cols; try { cols = (await api(`/me/collections/for/${listingId}`)).collections; } catch (e) { clear(body); return body.append(h('div', { class: 'form-err' }, e.message)); }
    clear(body);
    cols.forEach((c) => { const row = h('label', { class: 'check pick' }, h('input', { type: 'checkbox', checked: c.has, onchange: async (e) => { err.textContent = ''; try { await api(`/me/collections/${c.id}/items/${listingId}`, { method: e.target.checked ? 'PUT' : 'DELETE', body: {} }); } catch (x) { e.target.checked = !e.target.checked; err.textContent = x.message; } } }), h('span', null, c.name, h('small', null, ` · ${c.count}`))); body.append(row); });
    const name = h('input', { placeholder: 'New collection name', maxlength: 60, 'aria-label': 'New collection name' });
    body.append(h('div', { class: 'row2 newcol' }, name, h('button', { class: 'btn', type: 'button', onclick: async () => { err.textContent = ''; try { const r = await api('/me/collections', { method: 'POST', body: { name: name.value } }); await api(`/me/collections/${r.id}/items/${listingId}`, { method: 'PUT', body: {} }); toast('Saved to collection'); sheet.close(); } catch (x) { err.textContent = x.message; } } }, 'Create & save')));
  } load();
}
/** Everything a buyer can do on a listing page: save, add to cart (sale items), add to a collection. */
export function buyerBlock(L, cartable) {
  const out = h('div', { class: 'buyer-block' }); const picks = {}; let q = 1;
  if (cartable) {
    (L.variations || []).forEach((v) => { picks[v.name] = ''; out.append(h('div', { class: 'field' }, h('label', null, v.name), h('div', { class: 'seg', role: 'radiogroup', 'aria-label': v.name }, v.options.map((o) => h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', onclick: (e) => { picks[v.name] = o; e.currentTarget.parentNode.querySelectorAll('button').forEach((b) => { b.className = ''; b.setAttribute('aria-checked', 'false'); }); e.currentTarget.className = 'on'; e.currentTarget.setAttribute('aria-checked', 'true'); } }, o))))); });
    const qn = h('output', { 'aria-live': 'polite' }, '1'); const step = (d) => { q = Math.min(99, Math.max(1, q + d)); qn.textContent = String(q); };
    out.append(h('div', { class: 'cartrow' }, h('div', { class: 'stepper', role: 'group', 'aria-label': 'Quantity' }, h('button', { type: 'button', 'aria-label': 'Fewer', onclick: () => step(-1) }, icon('dash')), qn, h('button', { type: 'button', 'aria-label': 'More', onclick: () => step(1) }, icon('plus'))),
      h('button', { class: 'btn full', type: 'button', onclick: async () => {
        const missing = (L.variations || []).find((v) => !picks[v.name]); if (missing) { toast(`Choose a ${missing.name} first`, true); return; }
        try { await saved.addToCart({ listingId: L.id, quantity: q, options: { ...picks } }); toast('Added to cart'); } catch (e) { toast(e.message, true); }
      } }, icon('cart-plus'), 'Add to cart'), h('a', { class: 'btn ghost', href: '#/cart' }, 'View cart')));
  }
  out.append(h('div', { class: 'row2' }, heartText(L.id), h('button', { class: 'btn ghost', type: 'button', onclick: () => collectionPicker(L.id) }, icon('folder-plus'), 'Add to collection')));
  saved.isFav(L.id); queueMicrotask(() => import('./saved.js').then((m) => m.paintHearts(out))); return out;
}

/* ───────── Saved ───────── */
const TABS = [['favourites', 'Favourites', 'heart'], ['collections', 'Collections', 'folder2'], ['searches', 'Searches', 'bell'], ['following', 'Following', 'people']];
export async function savedView(root) {
  const tab = new URLSearchParams(location.hash.split('?')[1] || '').get('tab') || 'favourites'; const panel = h('div', null, skeletons(4));
  root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'Saved'), h('p', null, 'Your favourites, collections, searches and the sellers you follow.')),
    h('nav', { class: 'savedtabs', 'aria-label': 'Saved sections' }, TABS.map(([k, l, ic]) => h('a', { class: 'savedtab', href: '#/saved?tab=' + k, 'aria-current': tab === k ? 'true' : null }, icon(ic), l))), panel));
  const needSignIn = () => { clear(panel); panel.append(signInPrompt('Sign in to use this', 'Collections, saved searches and followed sellers live in your free account. Your favourites work without one.')); };
  if (tab === 'favourites') {
    let items = []; try { if (state.account) items = (await api('/me/favourites')).items; else { const ids = [...JSON.parse(localStorage.getItem('cm_fav') || '[]')].slice(0, 24); items = ids.length ? (await api('/listings' + qs({ ids: ids.join(','), limit: 24 }))).items : []; } } catch (e) { clear(panel); return panel.append(h('div', { class: 'form-err' }, e.message)); }
    clear(panel); if (!items.length) return panel.append(emptyState({ icon: 'heart', tone: 'coral', title: 'No favourites yet', text: 'Tap the heart on anything you like and it will wait for you here.', actions: [{ label: 'Explore', href: '#/explore' }] }));
    panel.append(mosaic(items)); const off = items.filter((i) => i.status === 'expired').length; if (off) panel.append(h('p', { class: 'note' }, `${off} saved listing${off === 1 ? ' has' : 's have'} expired and can no longer be bought.`));
  } else if (!state.account) needSignIn();
  else if (tab === 'collections') {
    const load = async () => {
      let cols; try { cols = (await api('/me/collections')).collections; } catch (e) { clear(panel); return panel.append(h('div', { class: 'form-err' }, e.message)); }
      clear(panel); const err = h('div', { class: 'form-err', role: 'alert' }); const name = h('input', { placeholder: 'New collection, e.g. Gift ideas', maxlength: 60, 'aria-label': 'New collection name' });
      panel.append(h('form', { class: 'row2 newcol', onsubmit: async (e) => { e.preventDefault(); err.textContent = ''; try { await api('/me/collections', { method: 'POST', body: { name: name.value } }); load(); } catch (x) { err.textContent = x.message; } } }, name, h('button', { class: 'btn', type: 'submit' }, icon('plus-lg'), 'Create')), err);
      if (!cols.length) return panel.append(emptyState({ icon: 'folder2-open', tone: 'sky', title: 'No collections yet', text: 'Group listings you like, like “Wedding outfit” or “Studio gear”. You can share a collection with a link.' }));
      panel.append(h('div', { class: 'cols' }, cols.map((c) => h('a', { class: 'card col-card', href: '#/collection/' + c.id }, c.cover ? h('img', { src: c.cover, alt: '', loading: 'lazy' }) : h('div', { class: 'ph0' }, icon('folder2')), h('div', { class: 'mine-b' }, h('b', null, c.name), h('div', { class: 'note' }, `${c.count} listing${c.count === 1 ? '' : 's'} · ${c.isPublic ? 'Shared' : 'Private'}`))))));
    }; await load();
  } else if (tab === 'searches') {
    const load = async () => {
      let rows; try { rows = (await api('/me/saved-searches')).searches; } catch (e) { clear(panel); return panel.append(h('div', { class: 'form-err' }, e.message)); }
      clear(panel); if (!rows.length) return panel.append(emptyState({ icon: 'bell', tone: 'gold', title: 'No saved searches', text: 'Search for something on Explore, then tap “Save search” to find it again in one tap.', actions: [{ label: 'Explore', href: '#/explore' }] }));
      rows.forEach((s) => { const p = s.params; const bits = [p.q && `“${p.q}”`, p.category && p.category.replace(/-/g, ' '), p.type && p.type.split(',').join(', '), p.city, p.min != null && `from ₦${p.min}`, p.max != null && `up to ₦${p.max}`].filter(Boolean).join(' · ');
        panel.append(h('article', { class: 'card mine' }, h('div', { class: 'mine-b' }, h('b', null, s.name), h('div', { class: 'note' }, `${bits} · saved ${dateText(s.createdAt)}`), h('div', { class: 'mine-act' }, h('a', { class: 'btn sm', href: '#/explore' + qs(p) }, 'Run search'), confirmTap(h('button', { class: 'btn ghost sm', type: 'button' }, 'Delete'), 'Tap again to delete', async () => { try { await api('/me/saved-searches/' + s.id, { method: 'DELETE', body: {} }); load(); } catch (e) { toast(e.message, true); } }))))); });
    }; await load();
  } else {
    const load = async () => {
      let rows; try { rows = (await api('/me/follows')).sellers; } catch (e) { clear(panel); return panel.append(h('div', { class: 'form-err' }, e.message)); }
      clear(panel); if (!rows.length) return panel.append(emptyState({ icon: 'people', tone: 'violet', title: 'You are not following anyone yet', text: 'Follow sellers from their shop page to keep track of them here.', actions: [{ label: 'Explore', href: '#/explore' }] }));
      rows.forEach((s) => panel.append(h('article', { class: 'card mine' }, avatar(s.name, s.logo), h('div', { class: 'mine-b' }, h('a', { href: '#/seller/' + s.slug }, h('b', null, s.name)), h('div', { class: 'note' }, [s.tagline, s.city].filter(Boolean).join(' · ') + ` · ${s.liveListings} live listing${s.liveListings === 1 ? '' : 's'}`)), followButton(s.slug, { compact: true }))));
    }; await load();
  }
}

/* ───────── Collection page ───────── */
export async function collectionView(root, id) {
  root.append(h('div', { class: 'wrap' }, skeletons(3))); let C;
  try { C = (await api('/collections/' + encodeURIComponent(id))).collection; } catch (e) { clear(root); return root.append(h('div', { class: 'wrap' }, emptyState({ icon: 'folder2', title: 'Collection not found', text: 'It may be private or may have been deleted.', actions: [{ label: 'Go home', href: '#/' }] }))); }
  clear(root); document.title = `${C.name} — CUDMAZE`; const err = h('div', { class: 'form-err', role: 'alert' });
  const share = h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast(location.href); } } }, icon('share'), 'Copy link');
  const owner = C.isOwner ? h('div', { class: 'mine-act', style: { margin: '8px 0 16px' } },
    h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await api('/me/collections/' + C.id, { method: 'PUT', body: { name: C.name, description: C.description, isPublic: !C.isPublic } }); collectionView(clear(root), id); } catch (e) { err.textContent = e.message; } } }, icon(C.isPublic ? 'lock' : 'globe2'), C.isPublic ? 'Make private' : 'Make public'),
    C.isPublic && share,
    confirmTap(h('button', { class: 'btn ghost sm', type: 'button' }, 'Delete collection'), 'Tap again to delete', async () => { try { await api('/me/collections/' + C.id, { method: 'DELETE', body: {} }); location.hash = '#/saved?tab=collections'; } catch (e) { err.textContent = e.message; } })) : null;
  root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('span', { class: 'eyebrow' }, C.isOwner ? (C.isPublic ? 'Your collection · shared' : 'Your collection · private') : `Collection by ${C.owner}`), h('h1', null, C.name), C.description && h('p', null, C.description)), owner, err,
    C.items.length ? h('div', { class: 'mosaic' }, C.items.map((it) => h('div', { class: 'colitem' }, mosaic([it]).firstChild, C.isOwner && h('button', { class: 'btn ghost sm rm', type: 'button', onclick: async (e) => { try { await api(`/me/collections/${C.id}/items/${it.id}`, { method: 'DELETE', body: {} }); e.currentTarget.closest('.colitem').remove(); } catch (x) { err.textContent = x.message; } } }, icon('x-lg'), 'Remove')))) : emptyState({ icon: 'folder2-open', title: 'Nothing in this collection yet', text: C.isOwner ? 'Open a listing and tap “Add to collection”.' : 'The owner has not added anything yet.', actions: [{ label: 'Explore', href: '#/explore' }] })));
}

/* ───────── Cart ───────── */
const STATE_NOTE = { expired: 'Expired: no longer available to buy', unavailable: 'No longer available', not_for_cart: 'Contact the seller about this item' };
function waLink(g) {
  const ok = g.lines.filter((l) => l.state === 'ok'); if (!g.seller.whatsapp || !ok.length) return null;
  const msg = `Hello ${g.seller.name}, I would like to order on CUDMAZE:\n` + ok.map((l) => `• ${l.quantity} × ${l.title}${l.variation ? ` (${l.variation})` : ''} — ${naira(l.lineKobo)}`).join('\n') + `\nTotal: ${naira(ok.reduce((n, l) => n + l.lineKobo, 0))}\nPlease confirm availability and delivery.`;
  return `https://wa.me/${g.seller.whatsapp}?text=${encodeURIComponent(msg)}`;
}
export async function cartView(root) {
  const host = h('div', null, skeletons(2)); root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'Your cart'), h('p', null, 'Prices are checked by the server every time you open this page.')), host));
  const signedIn = !!state.account;
  async function load() {
    let c; try {
      if (signedIn) c = await api('/cart');
      else { const lines = saved.guestLines(); c = lines.length ? await api('/cart/quote', { method: 'POST', body: { items: lines.map((l, i) => ({ ...l, ref: i })) } }) : { groups: [], totalKobo: 0, itemCount: 0 }; }
    } catch (e) { clear(host); return host.append(h('div', { class: 'form-err' }, e.message)); }
    clear(host); await saved.refreshCartCount();
    if (!c.groups.length) return host.append(emptyState({ icon: 'bag', tone: 'gold', title: 'Your cart is empty', text: 'Add things for sale and they will wait for you here, even if you close the page.', actions: [{ label: 'Start exploring', href: '#/explore?type=sale' }] }));
    if (!signedIn) host.append(h('div', { class: 'banner' }, icon('info-circle'), h('div', null, 'Your cart is saved on this device. ', h('a', { href: '#/signin' }, 'Sign in'), ' to keep it everywhere.')));
    const setQty = async (l, q) => { try { if (signedIn) await api(`/cart/items/${l.lineId}`, { method: 'PUT', body: { quantity: q } }); else { const lines = saved.guestLines().slice(); const i = Number(l.lineId); if (q === 0) lines.splice(i, 1); else lines[i] = { ...lines[i], quantity: q }; saved.setGuestLines(lines); } load(); } catch (e) { toast(e.message, true); } };
    c.groups.forEach((g) => { const wa = waLink(g);
      host.append(h('section', { class: 'card cart-group' }, h('div', { class: 'cg-head' }, g.seller.slug !== '_' ? h('a', { href: '#/seller/' + g.seller.slug }, h('b', null, g.seller.name)) : h('b', null, g.seller.name), h('span', { class: 'note' }, naira(g.subtotalKobo))),
        ...g.lines.map((l) => h('div', { class: `cart-line${l.state !== 'ok' ? ' off' : ''}` }, l.image ? h('img', { src: l.image, alt: '', loading: 'lazy' }) : h('div', { class: 'ph0' }, icon('image')),
          h('div', { class: 'mine-b' }, h('b', null, l.title), l.variation && h('div', { class: 'note' }, l.variation), l.state !== 'ok' ? h('div', { class: 'st st-bad' }, STATE_NOTE[l.state]) : h('div', { class: 'note' }, `${naira(l.unitKobo)} each`),
            h('div', { class: 'mine-act' }, l.state === 'ok' && h('div', { class: 'stepper', role: 'group', 'aria-label': 'Quantity' }, h('button', { type: 'button', 'aria-label': 'Fewer', onclick: () => setQty(l, l.quantity - 1) }, icon('dash')), h('output', null, String(l.quantity)), h('button', { type: 'button', 'aria-label': 'More', disabled: l.quantity >= 99, onclick: () => setQty(l, l.quantity + 1) }, icon('plus'))), h('button', { class: 'btn ghost sm', type: 'button', onclick: () => setQty(l, 0) }, icon('trash'), 'Remove'))),
          h('b', { class: 'line-total' }, l.state === 'ok' ? naira(l.lineKobo) : '—'))),
        wa && h('a', { class: 'btn wa full', href: wa, target: '_blank', rel: 'noopener' }, icon('whatsapp'), `Order from ${g.seller.name} on WhatsApp`))); });
    host.append(h('div', { class: 'card cart-total' }, h('div', null, h('b', null, 'Total'), h('div', { class: 'note' }, `${c.itemCount} item${c.itemCount === 1 ? '' : 's'}, excluding delivery`)), h('b', { class: 'big-price' }, naira(c.totalKobo))),
      h('p', { class: 'note' }, 'Online checkout and payment arrive in Phase 4. Until then, send each seller your order on WhatsApp and agree delivery and payment with them directly.'));
  } await load();
}
