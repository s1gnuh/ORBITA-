/* ORBITA — page transition direction
 *
 * A classic script loaded in <head> with blocking="render", because the
 * pagereveal event fires before the first paint, earlier than module scripts
 * run. It labels each cross-document View Transition so css/global.css can
 * slide forwards, slide backwards, or cross-fade between section tabs.
 * Browsers without View Transitions ignore all of this.
 */
(function () {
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
