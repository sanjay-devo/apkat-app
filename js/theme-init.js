// Classic (non-module) script loaded in <head> so the theme is applied before first paint.
(function () {
  try {
    var pref = localStorage.getItem('apkat.theme');
    var dark = pref === 'dark' || (pref !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'light');
  }
})();
