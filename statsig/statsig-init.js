// Statsig wiring for this setup, the same for both pages. Runs in <head>, right after the Statsig script.
// Docs: https://docs.statsig.com/client/html-snippet and https://docs.statsig.com/client/javascript-sdk
window.labStatsig = {
  key: 'client-hAuhTPpwa5RmM1eoszKAwT8Hk68JoKqYOGtM8HiEBTT', // Client API key: public by design
  // Environment label sent to Statsig: this computer (localhost) = development, the public page = production.
  environment: /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? 'development' : 'production',
  sessionReplay: true, // false = no Session Replay
  autoCapture: true,   // false = no Auto Capture (page views, clicks, web vitals, ...)
  blueButtonsGate: 'Change_buttons_to_blue', // feature gate: ON = blue buttons, OFF = the normal red ones
  gates: ['Change_buttons_to_blue'], // feature gates checked on every page load and after every user change
  experiments: [],     // experiments read on every page load, e.g. ['my_experiment']

  // Statsig keeps the stableID (device) in localStorage, but not the user: the page has to pass the user on every load.
  // This setup remembers it here, so Log in and Identify survive a reload. {} = logged out, only the stableID.
  userStorageKey: 'amplilab.statsig.user',
  savedUser: function () {
    try { return JSON.parse(localStorage.getItem(this.userStorageKey)) || {}; } catch (e) { return {}; }
  }
};

// No flicker: the buttons stay invisible (html.buttons-waiting in shared/lab.css) until the gate has answered, so nobody
// sees them change color. adapter.js calls showButtons() once the color is set. After 1 second they are shown anyway.
window.labStatsig.showButtons = function () {
  var root = document.documentElement;
  void root.offsetWidth; // apply the color first, while transitions are off, so it does not fade in
  root.classList.remove('buttons-waiting');
};

(function (cfg) {
  if (!window.Statsig || !window.Statsig.StatsigClient) { // e.g. blocked by an ad blocker
    window.statsigReady = Promise.reject(new Error('the Statsig script did not load'));
    return;
  }
  document.documentElement.classList.add('buttons-waiting');
  setTimeout(cfg.showButtons, 1000);

  var plugins = [];
  if (cfg.sessionReplay) plugins.push(new window.Statsig.StatsigSessionReplayPlugin());
  if (cfg.autoCapture) plugins.push(new window.Statsig.StatsigAutoCapturePlugin());

  window.statsigClient = new window.Statsig.StatsigClient(cfg.key, cfg.savedUser(), {
    environment: { tier: cfg.environment },
    plugins: plugins
  });

  // Fetch the gate and experiment values for this user, but only once the page's HTML is ready. At that moment Auto
  // Capture adds where the visitor came from (link or campaign) to the user. If a fetch is already running, the SDK then
  // drops its answer with "User changed during update", and every gate stays OFF. Auto Capture started listening first
  // (in the constructor above), so it is done by the time this runs.
  window.statsigReady = new Promise(function (resolve) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', resolve);
    else resolve();
  }).then(function () { return window.statsigClient.initializeAsync(); });
})(window.labStatsig);
