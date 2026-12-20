import { h, icon, clear } from './dom.js';
import { api, qs } from './api.js';
import { state, recent, city } from './state.js';
import { listingCard, mosaic, skeletons, emptyState, sectionHead, chip } from './ui.js';
import { searchBox } from './shell.js';
import { SECTIONS, CITIES } from './sections.js';

const row = (items) => h('div', { class: 'row' }, items.map((i) => listingCard(i, { row: true })));
const promo = ({ ic, tone, title, text, href, label }) => h('div', { class: `promo tone-${tone}` }, icon(ic), h('div', null, h('h3', null, title), h('p', null, text)), href && h('a', { class: 'btn ghost', href }, label));

export async function homeView(root) {
  root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'hero' }, h('div', { class: 'sk', style: { height: '220px', opacity: '.15' } })), h('div', { class: 'section' }, skeletons(6))));
  let feed; try { feed = await api('/home' + qs({ city: city.get() || state.account?.profile?.city || 'Lagos' })); } catch (e) { clear(root); root.append(h('div', { class: 'wrap' }, emptyState({ icon: 'wifi-off', title: 'We could not load CUDMAZE', text: e.message, actions: [{ label: 'Try again', onClick: () => location.reload() }] }))); return; }
  const c = feed.counts; const cats = state.categories; clear(root);
  // show each listing once across the home sections (trending -> recent -> services)
  const seen = new Set(feed.trending.map((i) => i.id));
  const fresh = (items) => { const out = items.filter((i) => !seen.has(i.id)); out.forEach((i) => seen.add(i.id)); return out; };
  feed.recent = fresh(feed.recent); feed.services = fresh(feed.services);
  const myCity = city.get() || state.account?.profile?.city || 'Lagos';
  const tile = (k, extra = '') => { const s = SECTIONS[k]; const n = c[k] ?? c.byType?.[s.filter.type] ?? 0; return h('a', { class: `tile tone-${s.tone} ${extra}`, href: `#/s/${k}` }, icon(s.icon, 'big'), n ? h('span', { class: 'count' }, `${n} live`) : null, h('h3', null, s.title), h('p', null, n ? s.blurb.split('—')[0].split('.')[0] : 'Be the first to list')); };
  const page = h('div', { class: 'wrap view-in' });

  // 1–3 header/search/hero
  page.append(h('section', { class: 'hero', style: { marginTop: '14px' } },
    h('span', { class: 'eyebrow', style: { color: '#ecc36b' } }, 'A place of possibility'),
    h('h1', null, 'Possibilities ', h('em', null, 'live here.')),
    h('p', null, 'Discover things. Find opportunities. Sell anything. Make something happen.'),
    h('div', { class: 'search' }, searchBox({ id: 'q-hero', big: true })),
    h('div', { class: 'hero-stats' }, h('span', null, h('b', null, String(c.total)), 'live listings'), h('span', null, h('b', null, String(cats.length)), 'categories'), h('span', null, h('b', null, '8'), 'ways to transact'))));

  // 4 quick categories
  page.append(h('div', { class: 'section', style: { marginTop: '18px' } }, h('nav', { class: 'chips one', 'aria-label': 'Categories' }, cats.map((k) => chip(k.name.replace(' & ', ' & '), { ic: k.icon, tone: k.tone, href: `#/explore?category=${k.slug}` })))));

  // experiences bento
  page.append(h('section', { class: 'section' }, sectionHead('More than a marketplace', 'Pick an experience'),
    h('div', { class: 'bento' }, tile('services', 'span2'), tile('rentals'), tile('ideas'), tile('events'), tile('wanted'), tile('swap'), tile('brands'),
      h('a', { class: 'tile tone-coral soon span2', href: '#/s/promote' }, icon('megaphone', 'big'), h('h3', null, 'Promote Anything'), h('p', null, 'Spotlight your brand')),
      h('a', { class: 'tile tone-plum soon span2', href: '#/s/play' }, icon('controller', 'big'), h('h3', null, 'Play Zone'), h('p', null, 'Trivia, challenges & rewards')))));

  // 5 trending (bento mosaic)
  if (feed.trending.length) page.append(h('section', { class: 'section' }, sectionHead('Trending now', 'What people are viewing', '#/explore?sort=popular'), h('div', { class: 'bento-feed' }, feed.trending.map((i) => listingCard(i, { feat: false })))));
  // 6 recent
  if (feed.recent.length >= 3) page.append(h('section', { class: 'section' }, sectionHead('Recently added', 'Fresh on CUDMAZE', '#/explore?sort=newest'), row(feed.recent)));
  // 7 services
  if (feed.services.length >= 3) page.append(h('section', { class: 'section' }, sectionHead('Popular services & talents', 'Book someone who can help', '#/s/services'), row(feed.services)));

  // 11 nearby
  const sel = h('select', { class: 'chip', 'aria-label': 'Choose your city', onchange: (e) => { city.set(e.target.value); location.reload(); } }, [...new Set([myCity, ...CITIES])].map((x) => h('option', { value: x, selected: x === myCity }, x)));
  page.append(h('section', { class: 'section' }, h('div', { class: 'sec-head' }, h('div', null, h('h2', null, 'Nearby discoveries'), h('p', null, `Listings in ${myCity}`)), sel),
    feed.nearby.length ? row(feed.nearby) : emptyState({ icon: 'geo-alt', title: `Nothing in ${myCity} yet`, text: 'Try another city, or list something local.', actions: [{ label: 'Browse everything', href: '#/explore' }] })));

  // 8–10, 12, 14: rows when there is data, otherwise one compact promo each
  const more = h('div', { class: 'grid2' });
  const rowOrPromo = (k, items, ic, text) => { if (items.length) page.append(h('section', { class: 'section' }, sectionHead(SECTIONS[k].title, SECTIONS[k].blurb.split('.')[0], `#/s/${k}`), row(items))); else more.append(promo({ ic, tone: SECTIONS[k].tone, title: SECTIONS[k].title, text, href: `#/s/${k}`, label: 'Open' })); };
  rowOrPromo('rentals', feed.rentals, 'key', 'Nothing for rent yet — own a camera, tool or space? Be the first.');
  rowOrPromo('ideas', feed.ideas, 'lightbulb', 'Sell or license an idea, or find a partner or investor.');
  rowOrPromo('events', feed.events, 'ticket-perforated', 'Concerts, workshops and experiences will appear here.');
  rowOrPromo('wanted', feed.wanted, 'search-heart', "Can't find something? Post a request and sellers can respond.");
  // 10 featured ads, 15 collections, 13 play
  more.append(promo({ ic: 'megaphone', tone: 'coral', title: 'Featured advertisements', text: 'Sponsored spotlights are labelled and arrive with the advertising packages (Phase 4).', href: '#/s/promote', label: 'Learn more' }),
    promo({ ic: 'collection', tone: 'sky', title: 'Community collections', text: 'Save and share curated collections of listings (Phase 2).', href: '#/explore', label: 'Explore' }));
  if (more.children.length) page.append(h('section', { class: 'section' }, sectionHead('Coming to life', 'These sections fill up as people list'), more));

  // 16 recently viewed
  const ids = recent.get();
  if (ids.length) { const holder = h('section', { class: 'section' }); page.append(holder); api('/listings' + qs({ ids })).then((r) => { if (!r.items.length) return; const order = new Map(ids.map((x, i) => [x, i])); r.items.sort((a, b) => order.get(a.id) - order.get(b.id)); holder.append(sectionHead('Recently viewed', 'Pick up where you left off'), row(r.items)); }).catch(() => {}); }
  root.append(page);
}
