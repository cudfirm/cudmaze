/* Keeps repository/internal files off the public site, whatever the Pages "build output directory" is set to.
   Only routes listed in _routes.json reach this function (so normal static requests cost nothing).
   Anything blocked here answers 404 exactly like a missing file. */
const BLOCKED_DIRS = ['.git', '.vscode', 'legacy', 'tests', 'migrations', 'database-setup', 'scripts', 'functions', 'node_modules', 'docs'];
const BLOCKED_FILES = new Set([
  'audit.txt', 'deploy.md', 'deploy-reference.md', 'phase1_report.md', 'hardening_report.md', 'phase2a_report.md', 'phase2b_report.md', 'phase2c_report.md', 'phase3a_report.md', 'phase3b_report.md', 'phase3c_report.md', 'project_recovery_audit.md', 'project_recovery_audit_addendum.md',
  'wrangler.migrations.toml', 'package.json', 'package-lock.json', '.gitignore', '.gitattributes',
  'js/script.js', 'js/market.js', 'js/sw.js', 'css/styles.css', 'css/success.css', 'terms/read.txt', 'terms/terms.txt',
]);
export function isBlocked(pathname) {
  let p; try { p = decodeURIComponent(pathname); } catch { return true; }
  p = p.toLowerCase().replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\//, '');
  if (!p) return false;
  const segs = p.split('/');
  if (segs.some((s) => s === '..' || (s.startsWith('.') && s !== '.well-known'))) return true;
  if (BLOCKED_DIRS.includes(segs[0])) return true;
  return BLOCKED_FILES.has(p) || BLOCKED_FILES.has(p.replace(/\/$/, ''));
}
export async function onRequest({ request, next }) {
  if (isBlocked(new URL(request.url).pathname)) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  return next();
}
