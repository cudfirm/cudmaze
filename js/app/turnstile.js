/* Cloudflare Turnstile widget (only used when the server reports a site key). */
import { h } from './dom.js';
let loading = null;
const load = () => loading || (loading = new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
  s.onload = ok; s.onerror = () => { loading = null; no(new Error('security check failed to load')); }; document.head.append(s);
}));
export function turnstile(siteKey) {
  const el = h('div', { class: 'ts-box', style: { minHeight: '65px' } }); let token = '', id = null;
  load().then(() => { id = window.turnstile.render(el, { sitekey: siteKey, callback: (t) => { token = t; }, 'expired-callback': () => { token = ''; }, 'error-callback': () => { token = ''; } }); })
    .catch(() => { el.textContent = 'The security check could not load. Check your connection and reload.'; });
  return { el, token: () => token, reset: () => { token = ''; if (id !== null && window.turnstile) window.turnstile.reset(id); } };
}
