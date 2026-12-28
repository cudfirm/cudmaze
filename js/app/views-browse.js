import { h, icon, clear, priceText, naira, dateText, timeLeft } from './dom.js';
import { api, qs } from './api.js';
import { state, recent } from './state.js';
import { mosaic, skeletons, emptyState, chip, avatar, toast, listingCard } from './ui.js';
import { SECTIONS, COMING } from './sections.js';
import { reportSheet } from './views-sell.js';
import { buyerBlock, followButton, saveSearchButton } from './views-buyer.js';
import { contactButton, messageButton } from './views-chat.js';
import { reviewsSection, ratingSlot } from './views-reviews.js';
import { detailsBlock } from './views-special.js';

const TYPES = [['sale', 'For sale'], ['rent', 'Rent'], ['lease', 'Lease'], ['hire', 'Hire'], ['booking', 'Book'], ['exchange', 'Swap'], ['free', 'Free'], ['wanted', 'Wanted']];

/** Reusable results view: universal explore + every section page. `fixed` filters can't be changed by the visitor. */
export function resultsView(root, { title, text, tone = 'jade', ic, fixed = {}, initial = {}, cta, emptyText, hashBase }) {
  const f = { q: '', category: '', type: [], sort: '', ...initial }; if (typeof f.type === 'string') f.type = f.type.split(',').filter(Boolean);
  let page = 1, loading = false, done = false, token = 0;
  const grid = h('div'); const count = h('div', { class: 'result-count' }); const sentinel = h('div', { class: 'more-sentinel' });
  const sync = () => { if (hashBase) history.replaceState(null, '', hashBase + qs({ q: f.q, category: fixed.category ? '' : f.category, type: fixed.type ? '' : f.type, sort: f.sort })); };
  const catBar = h('nav', { class: 'chips', 'aria-label': 'Filter by category' });
  const typeBar = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by type' });
  const sort = h('select', { 'aria-label': 'Sort results', onchange: (e) => { f.sort = e.target.value; reset(); } }, [['', 'Best match'], ['newest', 'Newest'], ['popular', 'Most viewed'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low']].map(([v, l]) => h('option', { value: v, selected: f.sort === v }, l)));
  function bars() {
    clear(catBar); clear(typeBar);
    if (!fixed.category) { catBar.append(chip('All', { current: !f.category, onClick: () => { f.category = ''; reset(); } })); state.categories.forEach((c) => catBar.append(chip(c.name, { ic: c.icon, tone: c.tone, current: f.category === c.slug, onClick: () => { f.category = c.slug; reset(); } }))); }
    if (!fixed.type) TYPES.forEach(([v, l]) => typeBar.append(chip(l, { pressed: f.type.includes(v), onClick: () => { f.type = f.type.includes(v) ? f.type.filter((x) => x !== v) : [...f.type, v]; reset(); } })));
  }
  async function load() {
    if (loading || done) return; loading = true; const mine = token; const first = page === 1;
    if (first) { clear(grid); grid.append(skeletons(8)); }
    try {
      const r = await api('/listings' + qs({ q: f.q, category: fixed.category || f.category, type: fixed.type || f.type, sort: f.sort, page, limit: 20 }));
      if (mine !== token) return; if (first) clear(grid);
      if (first) { count.textContent = r.total ? `${r.total} result${r.total === 1 ? '' : 's'}${f.q ? ` for “${f.q}”` : ''}` : ''; grid.append(h('div', { class: 'mosaic', id: 'results' })); }
      const box = grid.querySelector('#results'); r.items.forEach((it, i) => box.append(listingCard(it, { feat: (box.children.length) % 9 === 0 && (r.total > 5) })));
      if (first && !r.items.length) { clear(grid); grid.append(emptyState({ icon: ic || 'search', tone, title: f.q ? `Nothing matches “${f.q}”` : (emptyText || 'Nothing here yet'), text: f.q || f.category || f.type.length ? 'Try fewer filters or different words.' : 'Be the first to list here.', actions: [{ label: 'Clear filters', ghost: true, onClick: () => { f.q = f.category = f.sort = ''; f.type = []; reset(); } }, cta && { label: cta[0], href: `#/create/${cta[1]}` }].filter(Boolean) })); }
      done = !r.hasMore; page++; sentinel.textContent = done && r.total > 8 ? 'You have reached the end' : '';
    } catch (e) { if (mine === token) { clear(grid); grid.append(emptyState({ icon: 'wifi-off', title: 'Could not load results', text: e.message, actions: [{ label: 'Retry', onClick: () => reset() }] })); } }
    finally { loading = false; }
  }
  function reset() { token++; page = 1; done = false; loading = false; bars(); sync(); load(); }
  const io = new IntersectionObserver((es) => { if (es[0].isIntersecting && !loading && !done && page > 1) load(); }, { rootMargin: '600px' });
  const qIn = h('input', { type: 'search', value: f.q, placeholder: 'Filter these results…', 'aria-label': 'Search within results', style: { display: 'none' } });
  root.append(h('div', { class: 'wrap view-in' },
    h('div', { class: 'page-head' }, ic && h('span', { class: `eyebrow tone-${tone}`, style: { color: 'var(--t)' } }, h('i', { class: `bi bi-${ic}` }), ' Experience'), h('h1', null, title), text && h('p', null, text)),
    h('div', { class: 'filters' }, catBar, typeBar), h('div', { class: 'meta-row' }, h('div', { class: 'mr-l' }, count, !Object.keys(fixed).length && saveSearchButton(() => ({ q: f.q, category: f.category, type: f.type.join(','), sort: f.sort }))), sort), grid, sentinel));
  bars(); load(); io.observe(sentinel);
  return () => io.disconnect();
}
export function exploreView(root) {
  const p = new URLSearchParams(location.hash.split('?')[1] || '');
  return resultsView(root, { title: p.get('q') ? `Results for “${p.get('q')}”` : 'Explore everything', text: p.get('q') ? '' : 'Products, services, rentals, ideas, events and more — all in one place.', initial: { q: p.get('q') || '', category: p.get('category') || '', type: p.get('type') || '', sort: p.get('sort') || '' }, hashBase: '#/explore' });
}
export function sectionView(root, key) {
  const s = SECTIONS[key];
  if (s) return resultsView(root, { title: s.title, text: s.blurb, tone: s.tone, ic: s.icon, fixed: s.filter, initial: {}, cta: s.cta, emptyText: s.empty, hashBase: '#/s/' + key });
  const c = COMING[key]; if (!c) return notFound(root);
  root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('span', { class: `eyebrow tone-${c.tone}`, style: { color: 'var(--t)' } }, `Phase ${c.phase}`), h('h1', null, c.title), h('p', null, c.blurb)),
    emptyState({ icon: c.icon, tone: c.tone, title: `${c.title} is on the roadmap`, text: `This experience is scheduled for Phase ${c.phase} of the build. Nothing is faked in the meantime — it will go live once its backend is complete.`, actions: [{ label: 'Explore listings', href: '#/explore' }] })));
}
export function notFound(root) { root.append(h('div', { class: 'wrap' }, emptyState({ icon: 'signpost-split', title: 'Page not found', text: 'That page does not exist or has moved.', actions: [{ label: 'Go home', href: '#/' }] }))); }

/* ───────── listing detail ───────── */
const CONTACT_LABEL = { sale: 'Order on WhatsApp', booking: 'Book on WhatsApp', rent: 'Ask to rent on WhatsApp', lease: 'Enquire on WhatsApp', hire: 'Hire on WhatsApp', exchange: 'Propose a swap on WhatsApp', free: 'Claim on WhatsApp', wanted: 'Offer on WhatsApp' };
export async function listingView(root, id) {
  root.append(h('div', { class: 'wrap' }, h('div', { class: 'detail' }, h('div', { class: 'sk', style: { aspectRatio: '4/3', borderRadius: '28px' } }), h('div', { class: 'sk', style: { height: '320px', borderRadius: '20px' } }))));
  let L; try { L = (await api('/listings/' + encodeURIComponent(id))).listing; } catch (e) { clear(root); return root.append(h('div', { class: 'wrap' }, emptyState({ icon: 'search', title: e.status === 404 ? 'Listing not found' : 'Could not load listing', text: e.status === 404 ? 'It may have been removed or never existed.' : e.message, actions: [{ label: 'Browse listings', href: '#/explore' }] }))); }
  clear(root); document.title = `${L.title} — CUDMAZE`;
  const live = L.purchasable; const cartable = live && !L.isOwner && L.type === 'sale' && L.price?.unit === 'fixed' && L.price?.kobo > 0;
  if (live) { recent.add(L.id); api(`/listings/${L.id}/view`, { method: 'POST', body: {} }).catch(() => {}); }
  let cur = 0; const stage = h('div', { class: 'stage' }); const thumbs = h('div', { class: 'thumbs' });
  const show = (i) => { cur = i; clear(stage); stage.append(h('img', { src: L.images[i].url, alt: L.images[i].alt, width: 800, height: 600 })); [...thumbs.children].forEach((b, j) => b.setAttribute('aria-current', String(j === i))); };
  L.images.forEach((im, i) => thumbs.append(h('button', { type: 'button', 'aria-label': `Photo ${i + 1}`, 'aria-current': String(i === 0), onclick: () => show(i) }, h('img', { src: im.url, alt: '', loading: 'lazy' }))));
  if (L.images.length) show(0);
  const share = async () => { const data = { title: L.title, text: `${L.title} on CUDMAZE`, url: location.href }; try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(location.href); toast('Link copied'); } } catch { /* cancelled */ } };
  const wa = L.contact.whatsapp && `https://wa.me/${L.contact.whatsapp}?text=${encodeURIComponent(`Hi, I'm interested in "${L.title}" (${priceText(L.price, L.type)}) on CUDMAZE: ${location.origin}/#/listing/${L.id}`)}`;
  const facts = h('div', { class: 'facts' },
    (L.area || L.city) && h('div', null, icon('geo-alt'), [L.area, L.city].filter(Boolean).join(', ')),
    h('div', null, icon('tag'), `${L.category.name}${L.subcategory ? ' › ' + L.subcategory.name : ''}`),
    L.negotiable && h('div', null, icon('chat-quote'), 'Price is negotiable'),
    live ? h('div', null, icon('clock'), `Listed until ${dateText(L.expiresAt)} · ${timeLeft(L.expiresAt)}`) : L.expiresAt ? h('div', null, icon('clock-history'), `${L.status === 'expired' ? 'Expired' : 'Ends'} ${dateText(L.expiresAt)}`) : null);
  const buy = h('div', { class: 'buy' }, h('div', { class: 'card' },
    h('div', null, h('span', { class: `badge t-${L.type}`, style: { position: 'static', display: 'inline-block', marginBottom: '10px' } }, L.typeLabel), h('h1', null, L.title)),
    h('div', { class: 'big-price' }, priceText(L.price, L.type), L.price?.compareAtKobo ? h('s', null, naira(L.price.compareAtKobo)) : null),
    !live && L.status === 'expired' && h('div', { class: 'banner' }, icon('exclamation-circle'), h('div', null, h('b', null, 'This listing has expired.'), h('div', null, 'It can no longer be purchased or booked. You can still read its details and browse similar listings.'))),
    !live && L.status !== 'expired' && h('div', { class: 'banner warn' }, icon('eye-slash'), h('div', null, h('b', null, 'Only you can see this listing.'), h('div', null, ({ draft: 'It is a draft.', pending_review: 'It is waiting for review.', rejected: 'It was not approved' + (L.moderation?.note ? ': ' + L.moderation.note : '.'), suspended: 'It is suspended' + (L.moderation?.note ? ': ' + L.moderation.note : '.'), archived: 'It is archived.' })[L.status] || 'It is not public.'))),
    live && L.status === 'expiring_soon' && h('div', { class: 'banner warn' }, icon('hourglass-split'), 'This listing ends soon.'),
    !cartable && L.variations.map((v) => h('div', { class: 'opt' }, h('b', null, v.name), h('div', null, v.options.map((o) => h('span', null, o))))),
    facts,
    live && wa && h('a', { class: 'btn wa full', href: wa, target: '_blank', rel: 'noopener' }, icon('whatsapp'), CONTACT_LABEL[L.type]),
    live && !wa && h('p', { class: 'note' }, 'In-app chat, checkout and booking arrive in the next phases. Seller contact appears here when the seller enables it.'),
    L.canMessage && contactButton(L),
    live && !L.isOwner && buyerBlock(L, cartable),
    h('div', { style: { display: 'flex', gap: '10px' } }, h('button', { class: 'btn ghost', style: { flex: 1 }, onclick: share }, icon('share'), 'Share'), L.isOwner ? h('a', { class: 'btn ghost', style: { flex: 1 }, href: `#/edit/${L.id}` }, icon('pencil'), 'Edit') : (live && h('button', { class: 'btn ghost', style: { flex: 1 }, onclick: () => reportSheet(L.id) }, icon('flag'), 'Report'))),
    h('a', { class: 'seller-card', href: `#/seller/${L.seller.slug}` }, avatar(L.seller.name, L.seller.logo), h('div', { style: { flex: 1, minWidth: 0 } }, h('b', null, L.seller.name), h('div', { class: 'note' }, L.seller.market || L.seller.city), h('span', { class: `vtag${L.seller.verification === 'verified' ? ' ok' : ''}` }, icon(L.seller.verification === 'verified' ? 'patch-check-fill' : 'person'), L.seller.verification === 'verified' ? 'Verified seller' : 'Seller')), icon('chevron-right'))));
  const gal = h('div', { class: 'gallery' }, stage, L.images.length > 1 && thumbs); const about = h('section', { class: 'about' }, h('h2', { style: { fontSize: '1.2rem', marginBottom: '8px' } }, 'About this listing'), h('p', { class: 'prose' }, L.description || 'No description provided.'));
  const parts = [h('div', { class: 'crumbs' }, h('a', { href: '#/' }, 'Home'), '›', h('a', { href: `#/explore?category=${L.category.slug}` }, L.category.name), '›', h('span', null, L.title)), h('div', { class: 'detail' }, gal, buy, about)];
  if (L.moreFromSeller.length) parts.push(h('section', { class: 'section' }, h('div', { class: 'sec-head' }, h('h2', null, `More from ${L.seller.name}`), h('a', { class: 'more', href: `#/seller/${L.seller.slug}` }, 'View shop', icon('arrow-right'))), h('div', { class: 'row' }, L.moreFromSeller.map((i) => listingCard(i, { row: true })))));
  if (L.similar.length) parts.push(h('section', { class: 'section' }, h('div', { class: 'sec-head' }, h('h2', null, 'Similar listings')), h('div', { class: 'row' }, L.similar.map((i) => listingCard(i, { row: true })))));
  const special = detailsBlock(L); if (special) parts.push(special);
  parts.push(h('section', { class: 'section' }, reviewsSection({ listingId: L.id })));
  root.append(h('div', { class: 'wrap view-in' }, parts));
}

export async function sellerView(root, slug) {
  root.append(h('div', { class: 'wrap' }, h('div', { class: 'sk', style: { height: '150px', borderRadius: '28px' } })));
  let S; try { S = (await api('/sellers/' + encodeURIComponent(slug))).seller; } catch (e) { clear(root); return root.append(h('div', { class: 'wrap' }, emptyState({ icon: 'shop', title: 'Seller not found', text: e.message, actions: [{ label: 'Go home', href: '#/' }] }))); }
  clear(root); document.title = `${S.name} — CUDMAZE`;
  root.append(h('div', { class: 'wrap view-in', style: { marginTop: '14px' } },
    h('div', { class: 's-cover', style: S.cover ? { 'background-image': `url(${S.cover})` } : {} }),
    h('div', { class: 's-head' }, avatar(S.name, S.logo), h('div', { style: { paddingBottom: '6px' } }, h('h1', { style: { fontSize: '1.6rem' } }, S.name), h('div', { class: 'note' }, [S.tagline, S.market || S.city].filter(Boolean).join(' · ')), h('div', { class: 'note' }, `${S.followers || 0} follower${S.followers === 1 ? '' : 's'}`), ratingSlot(S.slug)), state.account?.seller?.slug === S.slug ? null : h('div', { class: 'mine-act' }, followButton(S.slug), S.canMessage && messageButton(S))),
    S.bio && h('p', { class: 'prose', style: { margin: '14px 4px 0' } }, S.bio),
    h('div', { class: 'section' }, h('div', { class: 'sec-head' }, h('div', null, h('h2', null, 'Listings'), h('p', null, `${S.listingCount} active`))), S.listings.length ? mosaic(S.listings) : emptyState({ icon: 'bag', title: 'No active listings', text: 'This seller has nothing live right now.', actions: [{ label: 'Explore listings', href: '#/explore' }] }))),
    reviewsSection({ slug: S.slug }));
}
