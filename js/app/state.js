/* Client state: session, theme, city, recently viewed. Cart/favourites arrive in Phase 2. */
import { api } from './api.js';
const subs = new Set();
export const state = { account: null, config: { auth: { google: false, phone: false } }, categories: [], ready: false };
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const emit = () => subs.forEach((f) => f());
const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } } };
export async function boot() {
  const [cfg, me, cats] = await Promise.allSettled([api('/config'), api('/auth/me'), api('/categories')]);
  if (cfg.status === 'fulfilled') state.config = cfg.value;
  if (me.status === 'fulfilled') state.account = me.value.account;
  if (cats.status === 'fulfilled') state.categories = cats.value.categories;
  state.ready = true; emit();
}
export function setAccount(a) { state.account = a; emit(); }
export async function refreshMe() { const r = await api('/auth/me'); state.account = r.account; emit(); return r.account; }
export const theme = { get: () => document.documentElement.dataset.theme || 'light', toggle() { const t = theme.get() === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('cm_theme', t); } catch { /* unavailable */ } document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'dark' ? '#0c1512' : '#0b3d2e'); emit(); } };
export const city = { get: () => ls.get('cm_city', ''), set: (c) => { ls.set('cm_city', c); emit(); } };
export const recent = {
  get: () => ls.get('cm_recent', []),
  add(id) { const l = [id, ...recent.get().filter((x) => x !== id)].slice(0, 12); ls.set('cm_recent', l); },
};
export const sidebarCollapsed = { get: () => ls.get('cm_side', false), set: (v) => ls.set('cm_side', v) };
