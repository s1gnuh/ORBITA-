/* ORBITA — head script: theme and page-transition direction
 *
 * A classic script loaded in <head> with blocking="render", so it runs before
 * the first paint, earlier than module scripts. It does two things that
 * cannot wait:
 *
 * 1. Theme. Resolves the student's choice (light, dark or the system
 *    setting, stored by js/theme.js) to html[data-theme], so a dark-mode
 *    student never sees a white flash.
 * 2. Transitions. Labels each cross-document View Transition so
 *    css/global.css can slide forwards, slide backwards, or cross-fade
 *    between section tabs. Browsers without View Transitions ignore this.
 */
(function () {
  var THEME_KEY = 'orbita-theme';
  var CANVAS = { light: '#f8f8f5', dark: '#151714' };
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function preference() {
    try {
      var stored = window.localStorage.getItem(THEME_KEY);
      return stored === 'light' || stored === 'dark' ? stored : 'system';
    } catch (error) {
      return 'system';
    }
  }

  function applyTheme() {
    var pref = preference();
    var theme = pref === 'system' ? (media && media.matches ? 'dark' : 'light') : pref;
    document.documentElement.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', CANVAS[theme]);
  }

  applyTheme();
  /* The meta tag may sit after this script; set it again once parsed. */
  document.addEventListener('DOMContentLoaded', applyTheme);
  if (media && media.addEventListener) media.addEventListener('change', applyTheme);
  /* Another tab changed the setting. */
  window.addEventListener('storage', function (event) {
    if (event.key === THEME_KEY) applyTheme();
  });

  var TABS = ['/pages/dashboard.html', '/pages/explore.html', '/pages/my-learning.html', '/pages/profile.html'];

  function isTab(url) {
    try {
      return TABS.indexOf(new URL(url).pathname) !== -1;
    } catch (error) {
      return false;
    }
  }

  window.addEventListener('pagereveal', function (event) {
    var transition = event.viewTransition;
    var activation = window.navigation && window.navigation.activation;
    if (!transition || !activation) return;

    var from = activation.from;
    if (from && isTab(from.url) && isTab(window.location.href)) {
      transition.types.add('tab');
    } else if (activation.navigationType === 'traverse' && from && activation.entry.index < from.index) {
      transition.types.add('back');
    } else {
      transition.types.add('forward');
    }
  });
})();
