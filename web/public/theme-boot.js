/* Sets light / dark before the app loads (the mode this device showed last time), so a page never flashes in the wrong colours. */
(function () {
  // inside the Android app: a cleaner, simpler shop (styles under html.in-app)
  try { if (/SeetaramApp\//.test(navigator.userAgent)) document.documentElement.classList.add('in-app'); } catch (e) { /* ignore */ }
  try {
    if (document.documentElement.getAttribute('data-dark-only') === '1') return; // the site's theme is always dark
    var m = localStorage.getItem('sh_mode') || localStorage.getItem('sh_mode_last');
    if (m === 'light' || m === 'dark') document.documentElement.setAttribute('data-theme', m);
  } catch (e) { /* private mode: the app sets it */ }
})();
