/* Buyer-side state: favourites, follows and cart. Guests use localStorage; after sign-in it all moves to the account (merged once). */
import { api } from './api.js';
import { state, subscribe } from './state.js';
import { h, icon } from './dom.js';

const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable: carry on in memory */ } }, del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } } };
const subs = new Set(); const listeners = [];
export const onSaved = (fn) => { subs.add(fn); return () => subs.delete(fn); };
let favs = new Set(ls.get('cm_fav', [])), follows = new Set(), unread = 0, unreadMsgs = 0, serverCartCount = 0, synced = false, guestCart = ls.get('cm_cart', []);
const emit = () => { paintHearts(); subs.forEach((f) => f()); };

export function heartButton(id) {
  const b = h('button', { class: 'heart', type: 'button', 'data-id': id, 'aria-pressed': 'false', onclick: (e) => { e.preventDefault(); e.stopPropagation(); saved.toggleFav(id); } }, icon('heart')); paintHearts(b.parentNode || { querySelectorAll: () => [b] }); return b;
}
export function paintHearts(root = document) {
  root.querySelectorAll('.heart[data-id]').forEach((b) => { const on = favs.has(b.dataset.id); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); const i = b.querySelector('i'); if (i) i.className = `bi bi-heart${on ? '-fill' : ''}`; b.setAttribute('aria-label', on ? 'Remove from favourites' : 'Save to favourites'); });
}
const signedIn = () => !!state.account;
const toast = (m, bad) => import('./ui.js').then((u) => u.toast(m, bad));

export const saved = {
  isFav: (id) => favs.has(id), favCount: () => favs.size,
  async toggleFav(id) {
    const was = favs.has(id);
    if (!signedIn()) { was ? favs.delete(id) : favs.add(id); ls.set('cm_fav', [...favs]); emit(); return; }
    was ? favs.delete(id) : favs.add(id); emit(); // optimistic; roll back if the server says no
    try { await api(`/me/favourites/${id}`, { method: was ? 'DELETE' : 'PUT', body: {} }); } catch (e) { was ? favs.add(id) : favs.delete(id); emit(); toast(e.message, true); }
  },
  isFollowing: (slug) => follows.has(slug),
  async toggleFollow(slug) {
    if (!signedIn()) { location.hash = '#/signin'; return false; }
    const was = follows.has(slug); was ? follows.delete(slug) : follows.add(slug); emit();
    try { await api(`/me/follows/${slug}`, { method: was ? 'DELETE' : 'PUT', body: {} }); toast(was ? 'Unfollowed' : 'Following'); return true; } catch (e) { was ? follows.add(slug) : follows.delete(slug); emit(); toast(e.message, true); return false; }
  },
  cartCount: () => (signedIn() ? serverCartCount : guestCart.reduce((n, l) => n + l.quantity, 0)),
  guestLines: () => guestCart,
  setGuestLines(lines) { guestCart = lines; ls.set('cm_cart', lines); emit(); },
  async addToCart({ listingId, quantity = 1, options = {} }) {
    if (signedIn()) { const r = await api('/cart/items', { method: 'POST', body: { listingId, quantity, options } }); serverCartCount = r.count; emit(); return; }
    const key = JSON.stringify(options); const hit = guestCart.find((l) => l.listingId === listingId && JSON.stringify(l.options) === key);
    if (hit) hit.quantity = Math.min(99, hit.quantity + quantity); else { if (guestCart.length >= 50) throw new Error('Your cart can hold up to 50 different items.'); guestCart.push({ listingId, quantity, options }); }
    ls.set('cm_cart', guestCart); emit();
  },
  setServerCartCount(n) { serverCartCount = n; emit(); },
  unread: () => (signedIn() ? unread : 0), setUnread(n) { unread = n; emit(); }, unreadMessages: () => (signedIn() ? unreadMsgs : 0),
  async refreshUnread() { if (signedIn() && document.visibilityState === 'visible') { try { const s = await api('/me/saved'); unread = s.unread || 0; unreadMsgs = s.unreadMessages || 0; serverCartCount = s.cartCount; emit(); } catch { /* offline */ } } },
  async refreshCartCount() { if (signedIn()) { try { serverCartCount = (await api('/me/saved')).cartCount; emit(); } catch { /* ignore */ } } },
  async hydrate() { // after sign-in: bring guest favourites + cart into the account once, then load the account's own
    const localFav = ls.get('cm_fav', []), localCart = guestCart; let moved = 0;
    try {
      if (localFav.length) { moved += (await api('/me/favourites/merge', { method: 'POST', body: { ids: localFav } })).merged; ls.del('cm_fav'); }
      if (localCart.length) { moved += (await api('/cart/merge', { method: 'POST', body: { items: localCart } })).merged; ls.del('cm_cart'); guestCart = []; }
      const s = await api('/me/saved'); favs = new Set(s.favourites); follows = new Set(s.follows); serverCartCount = s.cartCount; unread = s.unread || 0; unreadMsgs = s.unreadMessages || 0; emit();
      if (moved) { toast('Your saved items are now in your account'); if (/^#\/(cart|saved)/.test(location.hash)) window.dispatchEvent(new HashChangeEvent('hashchange')); }
    } catch { /* offline or signed out meanwhile: try again next time */ synced = false; }
  },
};
subscribe(() => { // account changed (sign-in / sign-out / boot)
  if (state.account && !synced) { synced = true; saved.hydrate(); }
  if (!state.account && synced) { synced = false; favs = new Set(ls.get('cm_fav', [])); follows = new Set(); serverCartCount = 0; unread = 0; unreadMsgs = 0; guestCart = ls.get('cm_cart', []); emit(); }
});

setInterval(() => saved.refreshUnread(), 60000); window.addEventListener('hashchange', () => { if (signedIn()) saved.refreshUnread(); });
