/* Keeps open pages on the latest web app after the server is updated.
   The Android app keeps its page open for days, so without this it would run the old code until it is closed.
   The server's /api/health names its current build; when it differs from ours, we reload – when the app comes
   back to the front (nothing half-typed is lost then: the user was away) or on the next page change. */
const mine = (() => {
  const s = document.querySelector('script[type="module"][src*="/assets/index-"]');
  const m = s && /\/assets\/index-([\w-]+)\.js/.exec(s.getAttribute('src'));
  return m ? m[1] : null;
})();
let stale = false;
let last = 0;

async function check(force) {
  if (!mine || stale || (!force && Date.now() - last < 30000)) return stale;
  last = Date.now();
  try {
    const r = await fetch('/api/health', { cache: 'no-store', credentials: 'same-origin' });
    const j = await r.json();
    const build = j && (j.data ? j.data.build : j.build);
    if (build && build !== mine) stale = true;
  } catch (e) { /* offline: try later */ }
  return stale;
}

const typing = () => {
  const a = document.activeElement;
  return !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) || !!document.querySelector('.sheet');
};

export function startUpdateCheck() {
  if (!mine) return; // dev server
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && await check(true) && !typing()) window.location.reload();
  });
  setInterval(check, 10 * 60 * 1000);
  check();
}

/** Call after the route changed: the new page is loaded with the new code. */
export function reloadIfStale() {
  if (stale && !typing()) { window.location.reload(); return true; }
  check(); // at most every 30 s; the page after this one gets the new code
  return false;
}
