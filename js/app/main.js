import { clear, h } from './dom.js';
import { boot, state, subscribe } from './state.js';
import { initShell } from './shell.js';
import { homeView } from './views-home.js';
import { exploreView, sectionView, listingView, sellerView, notFound } from './views-browse.js';
import { signinView, profileView, termsView } from './views-account.js';
import { chatsView } from './views-chat.js';
import { wizardView, myListingsView, adminView } from './views-sell.js';
import { savedView, cartView, collectionView } from './views-buyer.js';
import { notificationsView, dashboardView } from './views-life.js';
import { reviewView } from './views-reviews.js';
import { ticketsView, eventDeskView } from './views-special.js';
import { openCreateSheet, skeletons } from './ui.js';

const view = document.getElementById('view'); let cleanup = null; let renderToken = 0; let lastRoute = '';
function foot() { return h('footer', { class: 'wrap foot' }, h('div', null, h('b', null, 'CUDMAZE'), ' — A Place of Possibility.'), h('nav', null, h('a', { href: '#/explore' }, 'Explore'), h('a', { href: '#/s/services' }, 'Skills'), h('a', { href: '#/s/rentals' }, 'Rentals'), h('a', { href: '#/s/wanted' }, 'Wanted'), h('a', { href: '#/terms' }, 'Terms')), h('div', null, '© CUDMAZE · A CUDFIRM INC. product · Lagos, Nigeria')); }

async function render() {
  const path = location.hash.replace(/^#\/?/, '').split('?')[0]; const [a, b] = path.split('/');
  const token = ++renderToken; cleanup?.(); cleanup = null; clear(view); document.title = 'CUDMAZE — Possibilities Live Here';
  const protectedRoute = a === 'profile';
  if (!state.ready) { view.append(h('div', { class: 'wrap' }, skeletons(4))); return; }
  const r = view;
  if (!a) await homeView(r);
  else if (a === 'explore') cleanup = exploreView(r);
  else if (a === 's') cleanup = sectionView(r, b);
  else if (a === 'listing' && b) await listingView(r, b);
  else if (a === 'seller' && b) await sellerView(r, b);
  else if (a === 'signin') signinView(r);
  else if (protectedRoute) profileView(r);
  else if (a === 'chats') await chatsView(r, b);
  else if (a === 'create') await wizardView(r, { type: b });
  else if (a === 'edit' && b) await wizardView(r, { id: b });
  else if (a === 'my-listings') await myListingsView(r);
  else if (a === 'admin') await adminView(r);
  else if (a === 'review' && b) await reviewView(r, b);
  else if (a === 'tickets') await ticketsView(r);
  else if (a === 'events' && b) await eventDeskView(r, b);
  else if (a === 'notifications') await notificationsView(r);
  else if (a === 'dashboard') await dashboardView(r);
  else if (a === 'saved') await savedView(r);
  else if (a === 'cart') await cartView(r);
  else if (a === 'collection' && b) await collectionView(r, b);
  else if (a === 'terms') termsView(r);
  else notFound(r);
  if (token !== renderToken) return;
  r.append(foot());
  const route = a + '/' + b; if (route !== lastRoute) { window.scrollTo({ top: 0, behavior: 'instant' }); r.focus({ preventScroll: true }); lastRoute = route; }
}
window.addEventListener('hashchange', render);
await boot(); initShell(); await render();
let lastAcct = state.account?.id; subscribe(() => { const id = state.account?.id; if (id !== lastAcct) { lastAcct = id; if (['profile', 'signin', 'chats', 'create', 'edit', 'my-listings', 'admin', 'saved', 'cart', 'notifications', 'dashboard', 'tickets'].includes(location.hash.replace(/^#\/?/, '').split(/[/?]/)[0])) render(); } });
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
