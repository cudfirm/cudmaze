/* Phase 2C screens: notification centre and dashboards (selling + buying). */
import { h, icon, clear, naira, dateText, timeLeft, put } from './dom.js';
import { api } from './api.js';
import { state } from './state.js';
import { saved } from './saved.js';
import { emptyState, skeletons } from './ui.js';
import { reviewsPanel } from './views-reviews.js';

const KIND_ICON = { expiry_soon: ['clock-history', 'warn'], expired: ['hourglass-bottom', 'bad'], renewed: ['arrow-repeat', 'ok'], moderation: ['shield-check', 'warn'], search_match: ['bell', 'info'], new_listing: ['stars', 'info'] };
export const ago = (t) => { const s = Math.max(0, Date.now() / 1000 - t); if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`; if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`; return dateText(t); };
const signIn = (t) => emptyState({ icon: 'person-circle', title: t, text: 'It only takes a moment with your Google account.', actions: [{ label: 'Sign in', href: '#/signin' }] });

export async function notificationsView(root) {
  const host = h('div', null, skeletons(3)); root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'Notifications'), h('p', null, 'Reminders, reviews and new things from the sellers and searches you follow.')), host));
  if (!state.account) { clear(host); return host.append(signIn('Sign in to see your notifications')); }
  let d; try { d = await api('/me/notifications'); } catch (e) { clear(host); return host.append(h('div', { class: 'form-err' }, e.message)); }
  clear(host); if (!d.items.length) return host.append(emptyState({ icon: 'bell', tone: 'gold', title: 'Nothing yet', text: 'You will hear from us here when a listing is about to end, when a review finishes, or when something new matches your saved searches.', actions: [{ label: 'Explore', href: '#/explore' }] }));
  host.append(h('div', { class: 'notes' }, d.items.map((n) => { const [ic, tone] = KIND_ICON[n.kind] || ['bell', 'info'];
    const body = [h('span', { class: `nic st-${tone}` }, icon(ic)), h('div', { class: 'mine-b' }, h('b', null, n.title), n.body && h('div', { class: 'note' }, n.body), h('div', { class: 'note' }, ago(n.createdAt))), !n.read && h('span', { class: 'dot', 'aria-label': 'Unread' })];
    return n.link ? h('a', { class: `card note-row${n.read ? '' : ' unread'}`, href: n.link }, body) : h('div', { class: `card note-row${n.read ? '' : ' unread'}` }, body); })));
  if (d.unread) { api('/me/notifications/read', { method: 'POST', body: { all: true } }).then(() => saved.setUnread(0)).catch(() => {}); }
}

const STAT = (label, value, tone = '') => h('div', { class: `stat card ${tone}` }, h('b', null, String(value)), h('span', null, label));
export async function dashboardView(root) {
  const host = h('div', null, skeletons(3)); const tab0 = new URLSearchParams(location.hash.split('?')[1] || '').get('tab');
  root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'Dashboard'), h('p', null, 'How your listings are doing, and everything you have saved.')), host));
  if (!state.account) { clear(host); return host.append(signIn('Sign in to see your dashboard')); }
  let d; try { d = await api('/me/dashboard'); } catch (e) { clear(host); return host.append(h('div', { class: 'form-err' }, e.message)); }
  const tab = tab0 || (d.selling ? 'selling' : 'buying'); clear(host);
  host.append(h('nav', { class: 'savedtabs', 'aria-label': 'Dashboard sections' }, [['selling', 'Selling', 'shop'], ['buying', 'Buying', 'bag']].map(([k, l, ic]) => h('a', { class: 'savedtab', href: '#/dashboard?tab=' + k, 'aria-current': tab === k ? 'true' : null }, icon(ic), l))));
  if (tab === 'buying') { const b = d.buying;
    return host.append(h('div', { class: 'stats' }, [['Cart', b.cart, '#/cart', 'bag'], ['Favourites', b.favourites, '#/saved?tab=favourites', 'heart'], ['Collections', b.collections, '#/saved?tab=collections', 'folder2'], ['Following', b.following, '#/saved?tab=following', 'people'], ['Saved searches', b.searches, '#/saved?tab=searches', 'bell'], ['Unread notifications', b.unread, '#/notifications', 'envelope']].map(([l, v, href, ic]) => h('a', { class: 'stat card link', href }, icon(ic), h('b', null, String(v)), h('span', null, l)))),
      h('p', { class: 'note' }, 'Orders, bookings and rental history will appear here when checkout opens in Phase 4.')); }
  if (!d.selling) return host.append(emptyState({ icon: 'shop', tone: 'jade', title: 'Start selling', text: 'Publish your first listing for free. It takes a couple of minutes, and this page will then show views, favourites and more.', actions: [{ label: 'Sell something', href: '#/create/sale' }] }));
  const s = d.selling, t = s.totals, max = Math.max(1, ...s.viewsByDay.map((x) => x.views));
  put(host, h('div', { class: 'stats' }, STAT('Live', t.live, 'ok'), STAT('Ending in 3 days', t.expiring, t.expiring ? 'warn' : ''), STAT('Expired', t.expired, t.expired ? 'bad' : ''), STAT('In review', t.inReview), STAT('Drafts', t.drafts), STAT('Total views', t.views), STAT('Favourites received', t.favouritesReceived), STAT('In buyers’ carts', t.inCarts), STAT('Followers', t.followers)),
    (t.expiring || t.expired) ? h('div', { class: 'banner warn' }, icon('clock-history'), h('div', null, `${t.expiring + t.expired} listing${t.expiring + t.expired === 1 ? ' needs' : 's need'} renewing. `, h('a', { href: '#/my-listings' }, 'Open My listings'))) : null,
    h('section', { class: 'card dpanel' }, h('h2', null, 'Views, last 14 days'), h('div', { class: 'bars', role: 'img', 'aria-label': `Views per day: ${s.viewsByDay.map((x) => x.views).join(', ')}` }, s.viewsByDay.map((x) => h('div', { class: 'bar', title: `${x.day}: ${x.views}` }, h('i', { style: { height: Math.round((x.views / max) * 100) + '%' } }), h('small', null, x.day.slice(8))))), h('p', { class: 'note' }, 'Counts one view per visitor per half hour.')),
    h('section', { class: 'card dpanel' }, h('h2', null, 'Your listings'), s.perListing.length ? h('div', { class: 'perl' }, s.perListing.map((l) => h('a', { class: 'perl-row', href: '#/listing/' + l.id }, h('b', null, l.title), h('span', { class: 'note' }, `${l.views} views · ${l.favourites} saved · ${l.inCarts} in carts`), h('span', { class: `st st-${['active', 'expiring_soon'].includes(l.status) ? 'ok' : l.status === 'expired' ? 'off' : 'warn'}` }, l.status === 'active' ? `Live · ${timeLeft(l.expiresAt)}` : l.status.replace(/_/g, ' '))))) : h('p', { class: 'note' }, 'No published listings yet.')),
    reviewsPanel(),
    h('p', { class: 'note' }, 'Orders, bookings, advertising and payment history will appear here as those features arrive.'));
}
