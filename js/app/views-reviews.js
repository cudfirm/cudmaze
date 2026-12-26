/* Phase 3B screens: star ratings, reviews on listing + shop pages, the review form, the seller's reply panel. */
import { h, icon, clear, dateText, put } from './dom.js';
import { api } from './api.js';
import { state } from './state.js';
import { toast, openSheet, emptyState, skeletons } from './ui.js';

export function stars(avg, { size = '' } = {}) {
  const a = avg || 0; return h('span', { class: `stars ${size}`, role: 'img', 'aria-label': avg ? `${avg} out of 5 stars` : 'No ratings yet' }, [1, 2, 3, 4, 5].map((i) => icon(a >= i - 0.25 ? 'star-fill' : a >= i - 0.75 ? 'star-half' : 'star')));
}
export const ratingLine = (s) => (s && s.count ? h('span', { class: 'rating-line' }, stars(s.average), h('b', null, s.average.toFixed(1)), h('span', { class: 'note' }, `(${s.count} review${s.count === 1 ? '' : 's'})`)) : h('span', { class: 'note' }, 'No reviews yet'));

function reportReviewSheet(id) {
  if (!state.account) { location.hash = '#/signin'; return; } let reason = ''; const err = h('div', { class: 'form-err', role: 'alert' }); const note = h('textarea', { rows: 3, maxlength: 500, placeholder: 'Anything else? (optional)' });
  const s = openSheet(h('div', { class: 'form' }, h('h2', null, 'Report this review'), h('div', { class: 'seg col', role: 'radiogroup', 'aria-label': 'Reason' }, [['fake', 'Fake: I never dealt with this person'], ['abusive', 'Abusive or hateful'], ['personal_info', 'Shares personal details'], ['irrelevant', 'Not about this seller'], ['other', 'Something else']].map(([v, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', onclick: (e) => { reason = v; e.currentTarget.parentNode.querySelectorAll('button').forEach((b) => { b.className = ''; b.setAttribute('aria-checked', 'false'); }); e.currentTarget.className = 'on'; e.currentTarget.setAttribute('aria-checked', 'true'); } }, l))), note, err,
    h('button', { class: 'btn full', type: 'button', onclick: async () => { err.textContent = ''; if (!reason) { err.textContent = 'Choose a reason.'; return; } try { const r = await api(`/reviews/${id}/report`, { method: 'POST', body: { reason, details: note.value } }); s.close(); toast(r.duplicate ? 'You already reported this review' : 'Thanks, we will look into it'); } catch (x) { err.textContent = x.message; } } }, 'Send report')), { label: 'Report review' });
}
function reviewCard(r) {
  return h('article', { class: 'review-card' }, h('div', { class: 'rv-top' }, stars(r.rating), h('b', null, r.by), h('span', { class: 'st st-ok' }, icon('patch-check'), ' Verified deal'), h('span', { class: 'note' }, dateText(r.at))),
    r.listing && h('div', { class: 'note' }, r.listing.id ? h('a', { href: '#/listing/' + r.listing.id }, r.listing.title) : r.listing.title), r.body && h('p', null, r.body),
    r.reply && h('div', { class: 'seller-reply' }, h('b', null, 'Reply from the seller'), h('p', null, r.reply.body)),
    h('button', { class: 'link-btn', type: 'button', onclick: () => reportReviewSheet(r.id) }, icon('flag'), ' Report'));
}
function summaryBox(s, title) {
  if (!s.count) return h('p', { class: 'note' }, 'No reviews yet. Only people who completed a deal with the seller can leave one.');
  const max = Math.max(...Object.values(s.distribution));
  return h('div', { class: 'rv-sum' }, h('div', { class: 'rv-big' }, h('b', null, s.average.toFixed(1)), stars(s.average, { size: 'lg' }), h('span', { class: 'note' }, `${s.count} review${s.count === 1 ? '' : 's'}`)),
    h('div', { class: 'rv-dist' }, [5, 4, 3, 2, 1].map((n) => h('div', { class: 'rv-row' }, h('span', null, `${n}★`), h('div', { class: 'rv-bar' }, h('i', { style: { width: Math.round((s.distribution[n] / max) * 100) + '%' } })), h('span', { class: 'note' }, String(s.distribution[n]))))));
}
/** Reviews for a listing page (listing reviews + seller total) or a shop page (shop reviews). */
export function reviewsSection({ listingId, slug }) {
  const box = h('section', { class: 'section reviews' }, h('h2', null, 'Reviews'), skeletons(1)); let page = 1; const list = h('div', { class: 'rv-list' });
  const load = async () => {
    let d; try { d = await api(listingId ? `/listings/${listingId}/reviews?page=${page}` : `/sellers/${slug}/reviews?page=${page}`); } catch { clear(box); return box.append(h('h2', null, 'Reviews'), h('p', { class: 'note' }, 'Reviews could not be loaded.')); }
    if (page === 1) { clear(box); put(box, h('h2', null, 'Reviews'), listingId && d.seller.count ? h('div', { class: 'note' }, 'Seller rating: ', ratingLine(d.seller)) : null, summaryBox(d.summary), list); }
    d.reviews.forEach((r) => list.append(reviewCard(r))); box.querySelector('.more')?.remove();
    if (d.hasMore) box.append(h('button', { class: 'btn ghost more', type: 'button', onclick: () => { page++; load(); } }, 'Show more reviews'));
  }; load(); return box;
}

/* ───────── review form (from the invitation) ───────── */
export async function reviewView(root, dealId) {
  const wrap = h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'Your review')), skeletons(1)); root.append(wrap);
  if (!state.account) { clear(wrap); return wrap.append(emptyState({ icon: 'person-circle', title: 'Sign in to leave a review', text: 'Use the same account you dealt with the seller on.', actions: [{ label: 'Sign in', href: '#/signin' }] })); }
  let D; try { D = (await api('/me/deals/' + dealId)).deal; } catch { clear(wrap); return wrap.append(emptyState({ icon: 'star', title: 'We could not find that deal', text: 'The link may belong to a different account.', actions: [{ label: 'Go home', href: '#/' }] })); }
  let rating = D.review?.rating || 0; const err = h('div', { class: 'form-err', role: 'alert' }); const body = h('textarea', { rows: 5, maxlength: 1000, placeholder: 'What was it like dealing with this seller? Was the item as described?', 'aria-label': 'Your review' }, D.review?.body || '');
  const pick = h('div', { class: 'star-pick', role: 'radiogroup', 'aria-label': 'Rating' }, [1, 2, 3, 4, 5].map((n) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(rating === n), 'aria-label': `${n} star${n === 1 ? '' : 's'}`, onclick: () => { rating = n; paint(); } }, icon('star'))));
  const paint = () => pick.querySelectorAll('button').forEach((b, i) => { b.setAttribute('aria-checked', String(rating === i + 1)); b.querySelector('i').className = `bi bi-star${rating >= i + 1 ? '-fill' : ''}`; b.classList.toggle('on', rating >= i + 1); }); paint();
  const editing = !!D.review; const locked = editing && !D.review.editable;
  const btn = h('button', { class: 'btn full', type: 'submit', disabled: locked }, editing ? 'Save changes' : 'Post review');
  clear(wrap); put(wrap, h('div', { class: 'page-head' }, h('h1', null, editing ? 'Your review' : 'How did it go?'), h('p', null, `${D.title} · from ${D.shop}`)),
    h('form', { class: 'form card dpanel', onsubmit: async (e) => { e.preventDefault(); err.textContent = ''; btn.disabled = true; try { if (editing) await api('/me/reviews/' + D.review.id, { method: 'PUT', body: { rating, body: body.value } }); else await api('/me/reviews', { method: 'POST', body: { dealId, rating, body: body.value } }); toast(editing ? 'Review updated' : 'Thanks for your review'); location.hash = D.listingId ? '#/listing/' + D.listingId : '#/'; } catch (x) { err.textContent = x.message; btn.disabled = false; } } },
      h('div', { class: 'field' }, h('label', null, 'Your rating'), pick), h('div', { class: 'field' }, h('label', null, 'Your review (optional for 3 stars and up)'), body), locked ? h('div', { class: 'banner warn' }, icon('lock'), 'Reviews can be edited for 14 days after they are written.') : null, err, btn,
      h('p', { class: 'note' }, 'Be honest and polite. Reviews are public with your first name, and can be reported.')));
}

/* ───────── seller dashboard: reviews received + reply ───────── */
export function reviewsPanel() {
  const box = h('section', { class: 'card dpanel' }, h('h2', null, 'Reviews'), skeletons(1));
  api('/me/reviews').then((d) => {
    clear(box); put(box, h('h2', null, 'Reviews'), d.summary && d.summary.count ? ratingLine(d.summary) : h('p', { class: 'note' }, 'No reviews yet. After a deal, open the chat and tap “Mark as completed” to invite the buyer to review you.'));
    d.received.forEach((r) => { const reply = h('input', { maxlength: 500, placeholder: 'Write a public reply…', 'aria-label': 'Reply' });
      box.append(h('article', { class: 'review-card' }, h('div', { class: 'rv-top' }, stars(r.rating), h('b', null, r.by), h('span', { class: 'note' }, dateText(r.at))), r.listing && h('div', { class: 'note' }, r.listing.title), r.body && h('p', null, r.body),
        r.reply ? h('div', { class: 'seller-reply' }, h('b', null, 'Your reply'), h('p', null, r.reply.body)) : h('div', { class: 'row2 newcol' }, reply, h('button', { class: 'btn sm', type: 'button', onclick: async () => { try { await api(`/me/reviews/${r.id}/reply`, { method: 'POST', body: { reply: reply.value } }); toast('Reply posted'); box.replaceWith(reviewsPanel()); } catch (x) { toast(x.message, true); } } }, 'Reply')))); });
  }).catch(() => { clear(box); box.append(h('h2', null, 'Reviews'), h('p', { class: 'note' }, 'Reviews could not be loaded.')); });
  return box;
}

/** Small "★ 4.5 (12 reviews)" line for shop headers. Loads itself. */
export function ratingSlot(slug) { const el = h('div', { class: 'rating-slot' }); api(`/sellers/${slug}/reviews?page=1`).then((d) => { if (d.summary.count) el.append(ratingLine(d.summary)); }).catch(() => {}); return el; }
