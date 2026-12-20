import { h, icon, clear } from './dom.js';
import { api } from './api.js';
import { state, setAccount, refreshMe, theme } from './state.js';
import { emptyState, toast, avatar, openSheet } from './ui.js';
import { CREATE_ACTIONS } from './ui.js';

function phoneFlow({ onDone, linking = false }) {
  const box = h('div', { class: 'form' }); let phone = '';
  const err = h('div', { class: 'form-err', role: 'alert' });
  function step1() {
    clear(box); err.textContent = '';
    const input = h('input', { id: 'phone', type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '0803 123 4567', required: true });
    const btn = h('button', { class: 'btn full', type: 'submit' }, 'Send code');
    box.append(h('form', { class: 'form', onsubmit: async (e) => { e.preventDefault(); btn.disabled = true; err.textContent = ''; try { const r = await api('/auth/phone/start', { method: 'POST', body: { phone: input.value } }); phone = input.value; step2(r.phoneMasked); } catch (x) { err.textContent = x.message; btn.disabled = false; } } },
      h('div', { class: 'field' }, h('label', { for: 'phone' }, 'Phone number'), input, h('small', null, 'We will text you a 6-digit code. Nigerian numbers can start with 0.')), err, btn));
  }
  function step2(masked) {
    clear(box); err.textContent = '';
    const input = h('input', { id: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxlength: 6, placeholder: '123456', required: true, style: { textAlign: 'center', letterSpacing: '.5em', fontSize: '1.4rem', fontWeight: '700' } });
    const btn = h('button', { class: 'btn full', type: 'submit' }, linking ? 'Verify & link' : 'Verify & continue');
    box.append(h('form', { class: 'form', onsubmit: async (e) => { e.preventDefault(); btn.disabled = true; err.textContent = ''; try { const r = await api('/auth/phone/verify', { method: 'POST', body: { phone, code: input.value } }); setAccount(r.account); onDone(r); } catch (x) { err.textContent = x.message; btn.disabled = false; } } },
      h('div', { class: 'field' }, h('label', { for: 'code' }, `Enter the code sent to ${masked}`), input), err, btn,
      h('button', { class: 'btn ghost full', type: 'button', onclick: step1 }, 'Use a different number')));
    input.focus();
  }
  step1(); return box;
}

export function signinView(root) {
  if (state.account) { location.replace('#/profile'); return; }
  const p = new URLSearchParams(location.hash.split('?')[1] || ''); const urlErr = p.get('error');
  const g = state.config.auth.google, ph = state.config.auth.phone;
  const done = (r) => { toast(r.created ? 'Welcome to CUDMAZE!' : 'Welcome back!'); location.hash = '#/profile'; };
  root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'card auth' }, h('div', { class: 'form' },
    h('div', null, h('h1', null, 'Join CUDMAZE'), h('p', { class: 'note', style: { marginTop: '6px' } }, 'One account to buy, sell, rent, hire and discover. No passwords.')),
    urlErr && h('div', { class: 'banner', role: 'alert' }, icon('exclamation-circle'), urlErr),
    g ? h('a', { class: 'btn google full', href: '/api/auth/google/start?return=' + encodeURIComponent('/#/profile') }, icon('google'), 'Continue with Google') : h('div', { class: 'note' }, icon('info-circle'), ' Google sign-in is not configured on this deployment yet.'),
    h('div', { class: 'divider' }, 'or'),
    ph ? phoneFlow({ onDone: done }) : h('div', { class: 'note' }, icon('info-circle'), ' Phone sign-in is not configured on this deployment yet (an SMS provider is required — see DEPLOY.md).'),
    h('p', { class: 'note' }, 'By continuing you agree to our terms. Your account is activated as soon as you verify — no waiting for approval.')))));
}

export function profileView(root) {
  const a = state.account;
  if (!a) return root.append(h('div', { class: 'wrap view-in' }, emptyState({ icon: 'person-circle', title: 'Sign in to your profile', text: 'Create a free account with Google or your phone number to sell, save and message.', actions: [{ label: 'Sign in', href: '#/signin' }] })));
  const msg = h('div', { class: 'form-err' });
  const f = (id, label, val, o = {}) => h('div', { class: 'field' }, h('label', { for: id }, label), o.area ? h('textarea', { id, maxlength: o.max }, val || '') : h('input', { id, value: val || '', maxlength: o.max, placeholder: o.ph || '', autocomplete: o.ac || 'off' }), o.hint && h('small', null, o.hint));
  const val = (id) => root.querySelector('#' + id).value;
  const saveProfile = async (e) => { e.preventDefault(); msg.textContent = ''; try { const r = await api('/me/profile', { method: 'PUT', body: { displayName: val('pn'), handle: val('ph'), bio: val('pb'), city: val('pc'), area: val('pa') } }); setAccount(r.account); toast('Profile saved'); } catch (x) { msg.textContent = x.message; } };
  const sMsg = h('div', { class: 'form-err' });
  const saveSeller = async (e) => { e.preventDefault(); sMsg.textContent = ''; try { const r = await api('/me/seller', { method: a.seller ? 'PUT' : 'POST', body: { name: val('sn'), tagline: val('st'), bio: val('sb'), city: val('sc'), area: val('sa'), market: val('sm') } }); setAccount(r.account); toast(a.seller ? 'Seller profile updated' : 'Seller profile created'); location.hash = '#/profile'; } catch (x) { sMsg.textContent = x.message; } };
  const has = (p) => a.identities.includes(p);
  const linkPhone = () => { const s = openSheet(h('div', { class: 'form' }, h('h2', null, 'Link your phone'), h('p', { class: 'note' }, 'Adding a second way to sign in lets you recover your account.'), phoneFlow({ linking: true, onDone: async () => { s.close(); await refreshMe(); toast('Phone linked'); } })), { label: 'Link phone' }); };
  const idRow = (ic, label, sub, ok, action) => h('div', { class: 'idrow' }, icon(ic), h('div', { class: 'grow' }, h('b', null, label), h('div', { class: 'note' }, sub)), ok ? icon('patch-check-fill', 'tone-jade') : action);
  root.append(h('div', { class: 'wrap view-in' },
    h('div', { class: 'page-head', style: { display: 'flex', gap: '16px', alignItems: 'center' } }, avatar(a.displayName, a.avatar, ''), h('div', null, h('h1', { style: { fontSize: '1.7rem' } }, a.displayName || 'Welcome'), h('p', null, [a.email, a.phone].filter(Boolean).join(' · ') || 'Complete your profile'))),
    h('div', { class: 'profile-grid' },
      h('form', { class: 'card panel', onsubmit: saveProfile }, h('h2', null, 'Your profile'),
        f('pn', 'Full name', a.displayName, { max: 60, ac: 'name' }), f('ph', 'Username', a.profile?.handle, { max: 20, ph: 'e.g. ada_obi', hint: 'Lowercase letters, numbers, underscore.' }),
        f('pb', 'About you', a.profile?.bio, { area: true, max: 300 }), f('pc', 'City', a.profile?.city, { max: 60, ph: 'Lagos' }), f('pa', 'Area', a.profile?.area, { max: 60, ph: 'Yaba' }), msg, h('button', { class: 'btn', type: 'submit' }, 'Save profile')),
      h('div', { style: { display: 'grid', gap: '16px', alignContent: 'start' } },
        h('div', { class: 'card panel' }, h('h2', null, 'Sign-in methods'),
          idRow('google', 'Google', a.email || 'Not linked', has('google'), h('a', { class: 'btn ghost', style: { minHeight: '38px' }, href: '/api/auth/google/start?link=1&return=' + encodeURIComponent('/#/profile') }, 'Link')),
          idRow('phone', 'Phone', a.phone || 'Not linked', has('phone'), h('button', { class: 'btn ghost', style: { minHeight: '38px' }, onclick: linkPhone }, 'Link')),
          h('p', { class: 'note' }, 'Link both so you can always get back into your account.')),
        h('form', { class: 'card panel', onsubmit: saveSeller }, h('h2', null, a.seller ? 'Your seller profile' : 'Become a seller'),
          !a.seller && h('p', { class: 'note' }, 'Create a public shop identity. Buyers and sellers use the same account — you can do both.'),
          f('sn', 'Shop or seller name', a.seller?.name, { max: 60 }), f('st', 'Tagline', a.seller?.tagline, { max: 100 }), f('sb', 'About your shop', a.seller?.bio, { area: true, max: 600 }),
          f('sc', 'City', a.seller?.city || a.profile?.city, { max: 60 }), f('sa', 'Area', a.seller?.area || a.profile?.area, { max: 60 }), f('sm', 'Market / address (optional)', a.seller?.market, { max: 80 }), sMsg,
          h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, h('button', { class: 'btn', type: 'submit' }, a.seller ? 'Save seller profile' : 'Create seller profile'), a.seller && h('a', { class: 'btn ghost', href: `#/seller/${a.seller.slug}` }, 'View public page'))),
        h('div', { class: 'card panel' }, h('h2', null, 'Preferences'), h('button', { class: 'btn ghost', onclick: () => theme.toggle() }, icon(theme.get() === 'dark' ? 'sun' : 'moon-stars'), theme.get() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'),
          h('button', { class: 'btn ghost', onclick: async () => { await api('/auth/logout', { method: 'POST', body: {} }); setAccount(null); toast('Signed out'); location.hash = '#/'; } }, icon('box-arrow-right'), 'Sign out'))))));
}

export function chatsView(root) {
  root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'Chats')),
    state.account ? emptyState({ icon: 'chat-dots', tone: 'sky', title: 'Messaging is coming in Phase 3', text: 'Buyer-to-seller chat, read receipts and notifications are built in Phase 3. Until then, use the contact button on a listing.', actions: [{ label: 'Explore listings', href: '#/explore' }] })
      : emptyState({ icon: 'chat-dots', tone: 'sky', title: 'Sign in to chat', text: 'Only signed-in members can send messages.', actions: [{ label: 'Sign in', href: '#/signin' }] })));
}

export function createView(root, type) {
  const a = CREATE_ACTIONS.find((x) => x.type === type) || CREATE_ACTIONS[0];
  root.append(h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('span', { class: `eyebrow tone-${a.tone}`, style: { color: 'var(--t)' } }, 'Create'), h('h1', null, a.title), h('p', null, a.sub)),
    !state.account ? emptyState({ icon: a.icon, tone: a.tone, title: 'Sign in to get started', text: 'You need a free account to publish. It takes under a minute with Google or your phone.', actions: [{ label: 'Sign in', href: '#/signin' }] })
      : emptyState({ icon: a.icon, tone: a.tone, title: state.account.seller ? 'Listing creation arrives in Phase 2' : 'Set up your seller profile first', text: state.account.seller ? 'Your seller profile is ready. The multi-step listing builder, image uploads and 7/14/30-day durations are the next phase.' : 'Your seller profile is the public face of everything you list. You can create it right now.', actions: [state.account.seller ? { label: 'View my profile', href: '#/profile' } : { label: 'Create seller profile', href: '#/profile' }, { label: 'Explore listings', href: '#/explore', ghost: true }] })));
}

const TERMS = ['01) Our Website and Services', '02) Intellectual Property Rights', '03) User Representation', '04) User Registration', '05) Prohibited Activities', '06) Third-party Websites and Contents', '07) Services Management', '08) Privacy Notice', '09) Terms and Termination', '10) Modifications and Interruptions'];
export async function termsView(root) {
  const page = h('div', { class: 'wrap view-in' }, h('div', { class: 'page-head' }, h('h1', null, 'Terms & Privacy'), h('p', null, 'These are the existing CUDMAZE terms. They pre-date the open-marketplace model and will be reviewed with legal counsel before payments go live.')));
  const list = h('div', { class: 'grid2', style: { gridTemplateColumns: '1fr' } }); page.append(list); root.append(page);
  for (const name of TERMS) {
    const body = h('pre', { style: { whiteSpace: 'pre-wrap', fontFamily: 'inherit', color: 'var(--ink-2)', marginTop: '10px' } }, 'Loading…');
    const d = h('details', { class: 'card panel' }, h('summary', { style: { fontWeight: '700', cursor: 'pointer' } }, name.replace(/^\d+\)\s*/, '')), body);
    d.addEventListener('toggle', async () => { if (!d.open || d.dataset.l) return; d.dataset.l = '1'; try { const r = await fetch(`/Terms/${encodeURIComponent(name)}.txt`); body.textContent = r.ok ? await r.text() : 'Could not load this section.'; } catch { body.textContent = 'Could not load this section.'; } });
    list.append(d);
  }
}
