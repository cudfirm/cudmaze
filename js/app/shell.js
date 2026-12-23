/* Sidebar, bottom nav, top bar + universal search. */
import { h, icon, debounce, clear, priceText, put } from './dom.js';
import { state, subscribe, theme, sidebarCollapsed } from './state.js';
import { openCreateSheet, avatar } from './ui.js';
import { api, qs } from './api.js';
import { saved, onSaved } from './saved.js';

const NAV = [
  { href: '#/', key: 'home', icon: 'house-door', label: 'Home' },
  { href: '#/explore', key: 'explore', icon: 'compass', label: 'Explore' },
  { href: '#/chats', key: 'chats', icon: 'chat-dots', label: 'Chats' },
  { href: '#/profile', key: 'profile', icon: 'person', label: 'Profile' },
];
const SECTIONS = [
  { href: '#/s/services', key: 's/services', icon: 'person-workspace', label: 'Skills & Talents' },
  { href: '#/s/rentals', key: 's/rentals', icon: 'key', label: 'Rentals & Leasing' },
  { href: '#/s/ideas', key: 's/ideas', icon: 'lightbulb', label: 'Ideas & Opportunities' },
  { href: '#/s/brands', key: 's/brands', icon: 'shop-window', label: 'Brands & Businesses' },
  { href: '#/s/events', key: 's/events', icon: 'ticket-perforated', label: 'Events & Tickets' },
  { href: '#/s/wanted', key: 's/wanted', icon: 'search-heart', label: 'Wanted Board' },
  { href: '#/s/swap', key: 's/swap', icon: 'arrow-left-right', label: 'Swap It' },
  { href: '#/s/make-it-happen', key: 's/make-it-happen', icon: 'rocket-takeoff', label: 'Make It Happen' },
  { href: '#/s/promote', key: 's/promote', icon: 'megaphone', label: 'Promote Anything' },
  { href: '#/s/play', key: 's/play', icon: 'controller', label: 'Play Zone' },
];

export function activeKey() { const p = location.hash.replace(/^#\/?/, '').split('?')[0]; if (!p) return 'home'; const [a, b] = p.split('/'); return a === 's' ? `s/${b}` : a; }

function buildSidebar() {
  const sb = document.getElementById('sidebar'); clear(sb); const cur = activeKey();
  const link = (n) => h('a', { class: 'side-link', href: n.href, 'aria-current': cur === n.key ? 'page' : null, title: n.label }, icon(n.icon), h('span', null, n.label));
  sb.append(
    h('a', { class: 'side-brand brand', href: '#/' }, h('img', { src: '/img/logo.webp', alt: '', width: 34, height: 34 }), h('b', { style: { color: 'var(--ink)' } }, 'CUDMAZE')),
    h('button', { class: 'side-create', onclick: openCreateSheet }, icon('plus-lg'), h('span', null, 'Create')),
    ...NAV.slice(0, 2).map(link), h('div', { class: 'side-sep' }, 'Experiences'), ...SECTIONS.map(link),
    h('div', { class: 'side-foot' }, ...NAV.slice(2).map(link),
      h('button', { class: 'side-link', onclick: () => theme.toggle(), 'aria-label': 'Toggle dark mode' }, icon(theme.get() === 'dark' ? 'sun' : 'moon-stars'), h('span', null, theme.get() === 'dark' ? 'Light mode' : 'Dark mode'))));
}
function buildBottom() {
  const bn = document.getElementById('bottomnav'); clear(bn); const cur = activeKey();
  const it = (n) => h('a', { href: n.href, 'aria-current': cur === n.key ? 'page' : null }, icon(n.icon), n.label);
  bn.append(it(NAV[0]), it(NAV[1]), h('button', { class: 'create', onclick: openCreateSheet, 'aria-label': 'Create' }, h('span', { class: 'fab' }, icon('plus-lg')), h('small', null, 'Create')), it(NAV[2]), it(NAV[3]));
}
function buildActions() {
  const box = document.getElementById('topactions'); clear(box); const a = state.account;
  badgeNav(); const n = saved.cartCount(), un = saved.unread();
  put(box, state.account && h('a', { class: 'icon-btn', href: '#/notifications', 'aria-label': un ? `Notifications, ${un} unread` : 'Notifications' }, icon('bell'), un > 0 && h('span', { class: 'cnt' }, un > 99 ? '99+' : String(un))),
    h('a', { class: 'icon-btn hide-m', href: '#/saved', 'aria-label': 'Saved items' }, icon('heart')),
    h('a', { class: 'icon-btn cartlink', href: '#/cart', 'aria-label': n ? `Cart, ${n} item${n === 1 ? '' : 's'}` : 'Cart' }, icon('bag'), n > 0 && h('span', { class: 'cnt' }, n > 99 ? '99+' : String(n))),
    h('button', { class: 'icon-btn hide-m', onclick: () => theme.toggle(), 'aria-label': 'Toggle dark mode' }, icon(theme.get() === 'dark' ? 'sun' : 'moon-stars')),
    a ? h('a', { href: '#/profile', 'aria-label': 'Your profile', style: { display: 'grid' } }, avatar(a.displayName || a.phone, a.avatar)) : h('a', { class: 'btn', href: '#/signin', style: { minHeight: '44px', padding: '0 16px' } }, 'Sign in'));
}

function buildSearch() {
  const host = document.getElementById('topsearch'); clear(host); host.append(searchBox({ id: 'q-top' }));
}
/** Universal search with debounced suggestions. */
export function searchBox({ id, big = false } = {}) {
  const input = h('input', { id, type: 'search', placeholder: 'Search products, services, rentals, ideas…', autocomplete: 'off', enterkeyhint: 'search', 'aria-label': 'Search CUDMAZE', 'aria-autocomplete': 'list' });
  const list = h('div', { class: 'suggest', hidden: true, role: 'listbox' });
  const form = h('form', { onsubmit: (e) => { e.preventDefault(); go(input.value); } }, input, h('button', { type: 'submit', 'aria-label': 'Search' }, icon('search')));
  const wrap = h('div', { style: { position: 'relative' } }, form, list);
  const go = (q) => { list.hidden = true; input.blur(); location.hash = '#/explore' + qs({ q: q.trim() }); };
  const hide = () => { list.hidden = true; };
  let seq = 0;
  const run = debounce(async () => {
    const q = input.value.trim(); if (q.length < 2) return hide(); const mine = ++seq;
    try {
      const [r] = await Promise.all([api('/listings' + qs({ q, limit: 5 }))]); if (mine !== seq) return;
      clear(list); const cats = state.categories.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).slice(0, 2);
      cats.forEach((c) => list.append(h('a', { href: `#/explore?category=${c.slug}`, role: 'option', onclick: hide }, icon(c.icon), h('span', null, h('b', null, c.name), h('small', null, 'Category')))));
      r.items.forEach((it) => list.append(h('a', { href: `#/listing/${it.id}`, role: 'option', onclick: hide }, it.image ? h('img', { src: it.image, alt: '', width: 44, height: 44 }) : icon('image'), h('span', null, h('b', null, it.title), h('small', null, `${priceText(it.price, it.type)} · ${it.seller.name}`)))));
      list.append(h('button', { type: 'button', onclick: () => go(q) }, icon('search'), h('span', null, h('b', null, `See all results for “${q}”`), h('small', null, `${r.total} match${r.total === 1 ? '' : 'es'}`))));
      list.hidden = false;
    } catch { hide(); }
  }, 250);
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) hide(); });
  const q = new URLSearchParams((location.hash.split('?')[1] || '')).get('q'); if (q && id === 'q-top') input.value = q;
  return wrap;
}

function badgeNav() { const n = saved.unreadMessages(); document.querySelectorAll('#bottomnav a[href="#/chats"], #sidebar a[href="#/chats"]').forEach((a) => { a.querySelector('.navcnt')?.remove(); if (n > 0) a.append(h('span', { class: 'navcnt' }, n > 99 ? '99+' : String(n))); a.setAttribute('aria-label', n > 0 ? `Chats, ${n} unread` : 'Chats'); }); }
onSaved(() => { if (document.getElementById('topactions')) buildActions(); badgeNav(); });
export function renderChrome() {
  const app = document.getElementById('app'); app.dataset.collapsed = String(sidebarCollapsed.get());
  buildSidebar(); buildBottom(); buildActions();
}
export function initShell() {
  buildSearch(); renderChrome();
  document.getElementById('collapse').addEventListener('click', () => { const v = !sidebarCollapsed.get(); sidebarCollapsed.set(v); document.getElementById('app').dataset.collapsed = String(v); });
  subscribe(() => renderChrome());
  window.addEventListener('hashchange', () => { buildSidebar(); buildBottom(); const i = document.getElementById('q-top'); if (i) { const q = new URLSearchParams(location.hash.split('?')[1] || '').get('q'); if (!location.hash.startsWith('#/explore')) i.value = ''; else if (q !== null) i.value = q; } });
}
