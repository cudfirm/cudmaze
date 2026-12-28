import { h, icon, priceText, clear } from './dom.js';
import { state } from './state.js';
import { heartButton } from './saved.js';

export function toast(msg, err = false) {
  const el = h('div', { class: 'toast' + (err ? ' err' : '') }, msg); const box = document.getElementById('toasts'); box.append(el);
  setTimeout(() => el.remove(), 4200);
}

/* Bottom sheet on phones, centred modal on desktop. Returns {close}. */
export function openSheet(content, { label = 'Dialog', onClose } = {}) {
  const layer = document.getElementById('layer'); const opener = document.activeElement;
  const scrim = h('div', { class: 'scrim' }); const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': label, tabindex: '-1' }, h('div', { class: 'grab' }), content);
  layer.append(scrim, sheet); document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => { scrim.classList.add('on'); sheet.classList.add('on'); sheet.focus(); });
  let closed = false;
  const close = () => { if (closed) return; closed = true; scrim.classList.remove('on'); sheet.classList.remove('on'); document.body.style.overflow = ''; document.removeEventListener('keydown', key); setTimeout(() => { scrim.remove(); sheet.remove(); }, 280); opener?.focus?.(); onClose?.(); };
  const key = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key); scrim.addEventListener('click', close);
  let y0 = null; sheet.addEventListener('touchstart', (e) => { if (sheet.scrollTop <= 0) y0 = e.touches[0].clientY; }, { passive: true });
  sheet.addEventListener('touchend', (e) => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 90) close(); y0 = null; }, { passive: true });
  return { close, sheet };
}

export const CREATE_ACTIONS = [
  { icon: 'tag', tone: 'jade', title: 'Sell something', sub: 'Products & digital goods', type: 'sale' },
  { icon: 'key', tone: 'gold', title: 'Rent something out', sub: 'Equipment, spaces, vehicles', type: 'rent' },
  { icon: 'person-workspace', tone: 'teal', title: 'Offer a service', sub: 'Skills, talents, bookings', type: 'booking' },
  { icon: 'lightbulb', tone: 'violet', title: 'Publish an idea', sub: 'Sell, license, find partners', type: 'idea' },
  { icon: 'megaphone', tone: 'coral', title: 'Advertise', sub: 'Promote anything lawful', type: 'ad' },
  { icon: 'ticket-perforated', tone: 'sky', title: 'List an event', sub: 'Tickets & experiences', type: 'event' },
  { icon: 'rocket-takeoff', tone: 'plum', title: 'Post an opportunity', sub: 'Collaborations & projects', type: 'opportunity' },
  { icon: 'search-heart', tone: 'leaf', title: 'Request something', sub: 'Post to the Wanted Board', type: 'wanted' },
];
export function openCreateSheet() {
  const grid = h('div', { class: 'actions' });
  const s = openSheet(h('div', null, h('h2', null, 'What do you want to make happen?'), h('p', { class: 'note' }, 'Pick what you want to create. Free listings run for 7, 14 or 30 days. Paid promotion arrives in a later phase.'), grid), { label: 'Create' });
  for (const a of CREATE_ACTIONS) grid.append(h('button', { class: `action tone-${a.tone}`, onclick: () => { s.close(); location.hash = `#/create/${a.type}`; } },
    h('span', { class: 'ic' }, icon(a.icon)), h('span', null, h('b', null, a.title), h('small', null, a.sub))));
}

export function skeletons(n = 8) {
  const box = h('div', { class: 'mosaic', 'aria-hidden': 'true' });
  for (let i = 0; i < n; i++) box.append(h('div', { class: 'sk-card' }, h('div', { class: 'a sk' }), h('div', { class: 'b' }, h('div', { class: 'sk' }), h('div', { class: 'sk', style: { width: '60%' } }))));
  return box;
}

export function emptyState({ icon: ic = 'compass', tone = 'jade', title, text, actions = [] }) {
  return h('div', { class: `empty tone-${tone}` }, icon(ic), h('h3', null, title), text && h('p', null, text),
    actions.length && h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '6px' } }, actions.map((a) => a.href ? h('a', { class: 'btn' + (a.ghost ? ' ghost' : ''), href: a.href }, a.label) : h('button', { class: 'btn' + (a.ghost ? ' ghost' : ''), onclick: a.onClick }, a.label))));
}

export function listingCard(it, { feat = false, row = false } = {}) {
  const soon = it.status === 'expiring_soon';
  const sub = [it.seller.name, it.area || it.city].filter(Boolean).join(' · ');
  return h('div', { class: `card lcard${feat ? ' feat' : ''}${row ? ' wide' : ''}` },
    h('a', { class: 'lc-a', href: `#/listing/${it.id}`, 'aria-label': `${it.title}, ${priceText(it.price, it.type)}` },
      h('div', { class: 'ph' }, it.image && h('img', { src: it.image, alt: '', loading: 'lazy', decoding: 'async', width: 600, height: 450 }),
        h('span', { class: `badge t-${it.type}` }, it.typeLabel), soon && h('span', { class: 'badge soon' }, 'Ending soon')),
      h('div', { class: 'body' }, h('div', { class: 'price' }, priceText(it.price, it.type), it.price?.compareAtKobo ? h('s', null, '₦' + Math.round(it.price.compareAtKobo / 100).toLocaleString('en-NG')) : null),
        h('h3', null, it.title), h('div', { class: 'meta' }, sub), it.rating ? h('div', { class: 'card-stars', 'aria-label': `${it.rating.average} out of 5 from ${it.rating.count} review${it.rating.count === 1 ? '' : 's'}` }, icon('star-fill'), ` ${it.rating.average.toFixed(1)} `, h('span', null, `(${it.rating.count})`)) : null)),
    heartButton(it.id));
}
export const mosaic = (items) => h('div', { class: 'mosaic' }, items.map((it, i) => listingCard(it, { feat: i % 9 === 0 && items.length > 5 })));

export function sectionHead(title, sub, href, more = 'See all') {
  return h('div', { class: 'sec-head' }, h('div', null, h('h2', null, title), sub && h('p', null, sub)), href && h('a', { class: 'more', href }, more, icon('arrow-right')));
}
export function chip(label, { ic, pressed, current, onClick, tone, href } = {}) {
  const attrs = { class: `chip${tone ? ` cat-chip tone-${tone}` : ''}`, 'aria-pressed': pressed === undefined ? null : String(!!pressed), 'aria-current': current ? 'true' : null };
  return href ? h('a', { ...attrs, href }, ic && icon(ic), label) : h('button', { ...attrs, type: 'button', onclick: onClick }, ic && icon(ic), label);
}
export function avatar(name, url, cls = '') { return h('span', { class: `avatar ${cls}` }, url ? h('img', { src: url, alt: '', referrerpolicy: 'no-referrer' }) : (name || '?').trim().slice(0, 1).toUpperCase()); }
export { clear };
