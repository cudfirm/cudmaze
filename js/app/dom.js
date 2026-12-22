/* Tiny DOM + formatting helpers (no framework). All text goes through textContent / text nodes: no innerHTML with data. */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) { if (kid == null || kid === false) continue; el.append(kid.nodeType ? kid : document.createTextNode(String(kid))); }
  return el;
}
export const icon = (name, cls = '') => h('i', { class: `bi bi-${name} ${cls}`.trim(), 'aria-hidden': 'true' });
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
export const naira = (kobo) => '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
const UNIT = { fixed: '', from: '', hour: ' / hour', day: ' / day', week: ' / week', month: ' / month' };
export function priceText(p, type) {
  if (!p) return type === 'free' ? 'Free' : type === 'wanted' ? 'Budget open' : type === 'exchange' ? 'Swap' : 'Contact for price';
  return (p.unit === 'from' ? 'From ' : '') + naira(p.kobo) + (UNIT[p.unit] || '');
}
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const initials = (n) => (n || '?').split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase();
export function dateText(sec) { return new Date(sec * 1000).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }); }
export function timeLeft(sec) {
  const d = sec - Date.now() / 1000; if (d <= 0) return 'expired';
  const days = Math.floor(d / 86400); if (days >= 1) return `${days} day${days > 1 ? 's' : ''} left`;
  const hrs = Math.max(1, Math.floor(d / 3600)); return `${hrs} hour${hrs > 1 ? 's' : ''} left`;
}

/** Append children, skipping null / undefined / false (a bare el.append(null) would print the word "null"). */
export const put = (el, ...kids) => { el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return el; };
