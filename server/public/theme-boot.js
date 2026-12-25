/* Sets light / dark before the app loads (the mode this device showed last time), so a page never flashes in the wrong colours. */
(function () {
  // inside the Android app: a cleaner, simpler shop (styles under html.in-app)
  try { if (/SeetaramApp\//.test(navigator.userAgent)) document.documentElement.classList.add('in-app'); } catch (e) { /* ignore */ }
  try {
    var root = document.documentElement;
    if (root.getAttribute('data-dark-only') === '1') return; // the site's theme is always dark
    // 369Numis Glass: the look this visitor picked (Pearl White is light; Royal Green and Luxury Black are dark)
    if (root.getAttribute('data-brand') === 'glass' || (!root.getAttribute('data-brand') && localStorage.getItem('sh_brand_last') === 'glass')) {
      var lk = localStorage.getItem('sh_look') || localStorage.getItem('sh_look_last') || 'pearl';
      if (lk !== 'pearl' && lk !== 'green' && lk !== 'black') lk = 'pearl';
      root.setAttribute('data-brand', 'glass'); root.setAttribute('data-look', lk); root.setAttribute('data-glass', '0');
      root.setAttribute('data-theme', lk === 'pearl' ? 'light' : 'dark');
      // a tab previewing Luxury Editorial (?skin=editorial) keeps it from the first paint
      try { var q = /[?&]skin=([a-z]+)/.exec(location.search); var pv = q ? q[1] : sessionStorage.getItem('sh_skin_preview'); if (pv === 'editorial') root.setAttribute('data-ed', 'editorial'); else if (pv) root.removeAttribute('data-ed'); } catch (e) { /* ignore */ }
      return;
    }
    var m = localStorage.getItem('sh_mode') || localStorage.getItem('sh_mode_last');
    if (m === 'light' || m === 'dark') document.documentElement.setAttribute('data-theme', m);
  } catch (e) { /* private mode: the app sets it */ }
})();
