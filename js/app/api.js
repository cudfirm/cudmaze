export class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try { res = await fetch('/api' + path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError(0, 'You appear to be offline. Check your connection and try again.'); }
  let data = null; try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok || !data || data.ok === false) throw new ApiError(res.status, (data && data.error) || 'Something went wrong. Please try again.');
  return data;
}
export const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== '' && v != null && !(Array.isArray(v) && !v.length)) p.set(k, Array.isArray(v) ? v.join(',') : v); const s = p.toString(); return s ? '?' + s : ''; };
