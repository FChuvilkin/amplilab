// AmpliLab adapter for the unified-sdk variant: maps the shared page's actions (shared/lab.js) onto
// the Unified SDK client that src/main.js exposes as window.amplitude. Contract: see the top of shared/lab.js.
(function () {
  'use strict';
  var amp = window.amplitude;
  var API_KEY = '06556c56eb0e04dd109403f006794241';

  function promiseOf(r) { return r && r.promise ? r.promise : r; }

  window.LabAdapter = {
    info: {
      slug: 'unified-sdk',
      title: 'Unified SDK (npm) + Web Experiment',
      products: ['Analytics', 'Session Replay', 'Feature Experiment', 'Guides & Surveys', 'Web Experiment'],
      apiKey: API_KEY,
      serverZone: 'US',
      versions: {
        '@amplitude/unified': '1.2.9',
        'analytics-browser': '2.50.1',
        'plugin-session-replay-browser': '1.38.2',
        'experiment-js-client': '1.24.0',
        'engagement-browser': '1.0.13',
        'Web Experiment script': 'CDN, unversioned'
      },
      sdk: { name: 'Unified SDK 1.2.9', source: 'npm @amplitude/unified, bundled in dist/amplitude-unified.js' },
      initOptions: window.amplitudeInitOptions,
      sources: ['src/main.js', 'package.json'],
      remoteConfigUrl: 'https://sr-client-cfg.amplitude.com/config/' + API_KEY + '?config_group=browser',
      caveats: [
        'The Unified SDK is npm-only; dist/amplitude-unified.js is an esbuild bundle of src/main.js, committed to the repo.',
        'Web Experiment is not part of the npm Unified SDK. It is loaded as a separate script and talks to the SDK through the global analytics connector ($default_instance), so initAll() must not set instanceName and the bundle must load first.',
        'Remote config (below) can override the autocapture settings in the init options.',
        'Guides & Surveys is set up by initAll() with default options (no engagement key in the init options). The plugin loads the engagement-browser runtime from cdn.amplitude.com/engagement-browser/prod (unversioned, so it can change without a rebuild), exposes it as window.engagement, and fetches guides from gs.amplitude.com/sdk/v1/*. Its events ([Guides-Surveys] …) go out through the SDK\'s track().',
        'Session Replay uploads go out from a Web Worker. The Wire log captures them by wrapping Worker in shared/lab-early.js; untick "Show Session Replay Workers" to hide them.'
      ]
    },

    ready: window.amplitudeReady,

    track: function (name, props) { return promiseOf(amp.track(name, props)); },

    identify: function (ops) {
      var id = new amp.Identify();
      Object.keys(ops.set || {}).forEach(function (k) { id.set(k, ops.set[k]); });
      Object.keys(ops.add || {}).forEach(function (k) { id.add(k, ops.add[k]); });
      return promiseOf(amp.identify(id));
    },

    // Guides & Surveys: user properties for the current session only, straight into the engagement runtime.
    // Docs: https://amplitude.com/docs/sdks/guides-and-surveys/sdk#set-user-properties
    setSessionUserProperties: function (props) {
      var eng = window.engagement;
      if (!eng || typeof eng._setUserProperties !== 'function') return Promise.reject(new Error('window.engagement._setUserProperties is not available (runtime not loaded yet?)'));
      eng._setUserProperties(props);
      try { return eng._.user.user_properties; } catch (e) { return undefined; }
    },

    setUserId: function (userId) { amp.setUserId(userId || undefined); },

    revenue: function (r) {
      var rev = new amp.Revenue().setProductId(r.productId).setPrice(r.price).setQuantity(r.quantity || 1);
      if (r.revenueType) rev.setRevenueType(r.revenueType);
      return promiseOf(amp.revenue(rev));
    },

    reset: function () { amp.reset(); },

    flush: function () { return promiseOf(amp.flush()); },

    ids: function () { return { deviceId: amp.getDeviceId(), sessionId: amp.getSessionId(), userId: amp.getUserId() }; },

    // Left side of Live state: what exists right now, grouped by product. Timings are in timeline() on the right.
    status: function () {
      var rows = [];
      var SR = 'Session Replay plugin (in Unified SDK)', WE = 'Web Experiment script', GS = 'Guides & Surveys (Unified SDK plugin)', FE = 'Feature Experiment (Unified SDK)';

      var sr = amp.sessionReplay();
      var replayId = sr && sr.getSessionReplayProperties ? sr.getSessionReplayProperties()['[Amplitude] Session Replay ID'] : null;
      rows.push({ group: SR, label: 'Status', value: !sr ? 'not loaded' : replayId ? 'recording' : 'loaded, not recording (not sampled?)' });
      rows.push({ group: SR, label: 'Replay ID', value: replayId || '–' });

      rows.push({ group: WE, label: 'Loaded from', value: 'CDN: cdn.amplitude.com/script/' + API_KEY + '.experiment.js' + (window.webExperiment ? '' : ' (not loaded)') });

      // Guides & Surveys: the plugin injects the engagement-browser runtime (window.engagement); gs.list() = guides/surveys for this user.
      var eng = window.engagement;
      var booted = !!(eng && eng._analytics && eng._analytics.hasBooted);
      var guides = null;
      try { guides = booted && eng.gs && eng.gs.list ? eng.gs.list() : null; } catch (e) { guides = null; }
      rows.push({ group: GS, label: 'Runtime', value: 'engagement-browser, CDN: cdn.amplitude.com/engagement-browser/prod (injected by the plugin)' });
      rows.push({ group: GS, label: 'Status', value: !eng ? 'runtime not loaded (no window.engagement)' : !booted ? 'runtime loaded, not booted' : 'booted, ' + (Array.isArray(guides) ? guides.length + ' guide(s)/survey(s) for this user' : 'guide list unavailable') });

      var exp = amp.experiment();
      if (!exp) { rows.push({ group: FE, label: 'Flags', value: 'plugin not loaded' }); return Promise.resolve(rows); }
      return exp.fetch().then(function () {
        var all = exp.all(), keys = Object.keys(all);
        rows.push({ group: FE, label: 'Flags', value: keys.length ? keys.map(function (k) { return k + '=' + all[k].value; }).join(', ') : 'fetched, no flags for this user' });
        return rows;
      }, function (err) {
        rows.push({ group: FE, label: 'Flags', value: 'fetch failed: ' + err });
        return rows;
      });
    },

    // Right side of Live state: what happened, when (ms after navigation start). lab.js adds SDK init and uploads.
    timeline: function () {
      function resourceAt(re) {
        var r = performance.getEntriesByType('resource').filter(function (e) { return re.test(e.name); })[0];
        return r ? Math.round(r.responseEnd) : null;
      }
      function sinceNav(epochMs) { return Math.round(epochMs - performance.timeOrigin); }
      function firstRequest(re) {
        var e = window.LabEarly && window.LabEarly.entries().filter(function (x) { return re.test(x.url) && x.status !== null; })[0];
        return e ? { at: sinceNav(e.tDone || e.t), ok: e.ok, status: e.status } : null;
      }
      function step(label, at, note) { return { label: label, at: at, state: at !== null ? 'done' : 'pending', note: note || null }; }
      var steps = [];
      steps.push(step('Unified SDK bundle loaded (dist/amplitude-unified.js)', resourceAt(/amplitude-unified\.js/)));
      steps.push(step('Web Experiment script loaded', resourceAt(/\.experiment\.js/)));
      var replayUp = firstRequest(/api-sr\.amplitude\.com\/sessions/);
      steps.push(replayUp ? { label: 'First Session Replay upload', at: replayUp.at, state: replayUp.ok ? 'done' : 'failed', note: replayUp.ok ? null : 'HTTP ' + replayUp.status } : step('First Session Replay upload', null));
      steps.push(step('Guides & Surveys runtime loaded (engagement-browser)', resourceAt(/engagement-browser/)));
      var gs = firstRequest(/gs\.amplitude\.com\/sdk\/v1\/config/);
      steps.push(gs ? { label: 'Guides & Surveys config fetched', at: gs.at, state: gs.ok ? 'done' : 'failed' } : step('Guides & Surveys config fetched', null));
      var fe = firstRequest(/api\.lab\.amplitude\.com|flag\.lab\.amplitude\.com/);
      steps.push(fe ? { label: 'Feature Experiment flags fetched', at: fe.at, state: fe.ok ? 'done' : 'failed' } : step('Feature Experiment flags fetched', null));
      return steps;
    }
  };
})();
