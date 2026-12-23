/* Sets light / dark before the app loads (the mode this device showed last time), so a page never flashes in the wrong colours. */
(function () {
  try {
    var m = localStorage.getItem('sh_mode') || localStorage.getItem('sh_mode_last');
    if (m === 'light' || m === 'dark') document.documentElement.setAttribute('data-theme', m);
  } catch (e) { /* private mode: the app sets it */ }
})();
