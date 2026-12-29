// Statsig wiring for this setup, the same for both pages. Runs in <head>, right after the Statsig script.
// Docs: https://docs.statsig.com/client/html-snippet and https://docs.statsig.com/client/javascript-sdk
window.labStatsig = {
  key: 'client-hAuhTPpwa5RmM1eoszKAwT8Hk68JoKqYOGtM8HiEBTT', // Client API key: public by design
  sessionReplay: true, // false = no Session Replay
  autoCapture: true,   // false = no Auto Capture (page views, clicks, web vitals, ...)
  gates: [],           // feature gates checked on every page load, e.g. ['my_gate']
  experiments: [],     // experiments read on every page load, e.g. ['my_experiment']

  // Statsig keeps the stableID (device) in localStorage, but not the user: the page has to pass the user on every load.
  // This setup remembers it here, so Log in and Identify survive a reload. {} = logged out, only the stableID.
  userStorageKey: 'amplilab.statsig.user',
  savedUser: function () {
    try { return JSON.parse(localStorage.getItem(this.userStorageKey)) || {}; } catch (e) { return {}; }
  }
};

(function (cfg) {
  if (!window.Statsig || !window.Statsig.StatsigClient) { // e.g. blocked by an ad blocker
    window.statsigReady = Promise.reject(new Error('the Statsig script did not load'));
    return;
  }
  var plugins = [];
  if (cfg.sessionReplay) plugins.push(new window.Statsig.StatsigSessionReplayPlugin());
  if (cfg.autoCapture) plugins.push(new window.Statsig.StatsigAutoCapturePlugin());

  window.statsigClient = new window.Statsig.StatsigClient(cfg.key, cfg.savedUser(), { plugins: plugins });
  window.statsigReady = window.statsigClient.initializeAsync(); // fetches the gate and experiment values for this user
})(window.labStatsig);
