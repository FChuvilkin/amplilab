// AmpliLab adapter for the Statsig setup: maps the shared page's actions (shared/lab.js) onto the Statsig JavaScript
// client SDK. Contract: see the top of shared/lab.js. The SDK itself is started in statsig-init.js.
(function () {
  'use strict';
  var VERSION = '3.33.9';
  var cfg = window.labStatsig;
  var client = window.statsigClient; // undefined if the Statsig script was blocked
  var NAMES_KEY = 'amplilab.statsig.names'; // gate and experiment names typed on the page, shown again after a reload

  // Result of the last value fetch: { success, source, error, at }. initializeAsync() and updateUserAsync() resolve
  // even when the fetch fails, so success has to be read from what they return.
  var lastFetch = null;
  function fetched(d) {
    lastFetch = { success: !!(d && d.success), source: d && d.source, error: d && d.error, at: Math.round(performance.now()) };
    applyBlueButtons();
    cfg.showButtons();
    logConfiguredExposures();
    document.dispatchEvent(new Event('lab:status'));
  }
  var ready = window.statsigReady.then(fetched);

  // Feature gate in use: ON turns the buttons blue (html.buttons-blue in shared/lab.css), OFF leaves them red. Runs after
  // the first fetch and after every user change, because another user can get another answer. Reads without logging:
  // logConfiguredExposures() logs the exposure, as this gate is also in cfg.gates.
  function applyBlueButtons() {
    document.documentElement.classList.toggle('buttons-blue', client.checkGate(cfg.blueButtonsGate, { disableExposureLog: true }));
  }

  // One user change at a time: Statsig drops the first result if the user changes again while it is loading.
  var queue = ready;
  function next(fn) {
    if (!client) return ready; // rejected: "the Statsig script did not load"
    var p = queue.then(fn); queue = p.catch(function () {}); return p;
  }

  // The SDK queues events and, after the first ones, uploads them about once a minute. This is a debugging page, so
  // every action sends the queue at once and shows up in the Wire log right away.
  function sendNow() { client.flush().catch(function () {}); }

  function user() { return cfg.savedUser(); }
  function setUser(u) {
    try { localStorage.setItem(cfg.userStorageKey, JSON.stringify(u)); } catch (e) {}
    return client.updateUserAsync(u).then(fetched);
  }

  function names() {
    var n = {};
    try { n = JSON.parse(localStorage.getItem(NAMES_KEY)) || {}; } catch (e) {}
    return { gates: n.gates || [], experiments: n.experiments || [] };
  }
  function remember(kind, name) {
    var n = names();
    if (n[kind].indexOf(name) === -1) n[kind].push(name);
    try { localStorage.setItem(NAMES_KEY, JSON.stringify(n)); } catch (e) {}
  }
  function allNames(kind) {
    return cfg[kind].concat(names()[kind].filter(function (x) { return cfg[kind].indexOf(x) === -1; }));
  }

  // Reading a gate or experiment logs an exposure. The names in statsig-init.js are read like a real page would, once
  // per user. Live state only displays values, so it reads them with disableExposureLog.
  function logConfiguredExposures() {
    cfg.gates.forEach(function (n) { client.checkGate(n); });
    cfg.experiments.forEach(function (n) { client.getExperiment(n); });
  }
  function gateText(name, options) {
    var g = client.getFeatureGate(name, options);
    return (g.value ? 'ON' : 'OFF') + ' | rule: ' + (g.ruleID || '(none)') + ' | ' + g.details.reason;
  }
  // Names are shown without underscores; the code and the calls to Statsig keep the real name.
  function pretty(name) { return name.replace(/_/g, ' '); }
  // Did the fetch work, and what did this user get? An OFF gate is a normal answer, not a failure.
  function fetchStep() {
    if (!lastFetch) return { order: 40, label: 'Gate and experiment values received', at: null, state: 'pending' };
    if (!lastFetch.success) return {
      order: 40, label: 'Gate and experiment values not received', at: lastFetch.at, state: 'failed',
      note: (lastFetch.source === 'Cache' ? 'Using the last values saved in this browser' : 'No saved values either, so gates count as OFF for now. This is not a real OFF from Statsig')
        + ' | ' + String(lastFetch.error || 'no answer from Statsig')
    };
    return {
      order: 40, label: 'Gate and experiment values received', at: lastFetch.at, state: 'done',
      note: cfg.gates.map(function (n) {
        var g = client.getFeatureGate(n, { disableExposureLog: true });
        return pretty(n) + ': ' + (/Unrecognized/.test(g.details.reason) ? 'not in the answer, check the gate in Statsig' : 'this user is in the ' + (g.value ? 'ON' : 'OFF') + ' group');
      }).join(' | ')
    };
  }
  function experimentText(name, options) {
    var x = client.getExperiment(name, options);
    return 'group: ' + (x.groupName || '(none)') + ' | values: ' + JSON.stringify(x.value) + ' | ' + x.details.reason;
  }

  // Requests and events on the wire (shared/lab-early.js).
  function sent(test) {
    var hit = null;
    (window.LabEarly ? window.LabEarly.entries() : []).some(function (e) {
      var evs = e.request && Array.isArray(e.request.events) ? e.request.events : [];
      if (e.ok && evs.some(function (ev) { return ev && test(String(ev.eventName)); })) hit = e;
      return !!hit;
    });
    return hit;
  }
  function wireStep(order, label, test) {
    var e = sent(test);
    return { order: order, label: label, at: e ? Math.round(e.tDone - performance.timeOrigin) : null, state: e ? 'done' : 'pending' };
  }
  function isReplay(n) { return n === 'statsig::session_recording'; }
  function isAuto(n) { return n.indexOf('auto_capture::') === 0; }

  // Re-run status() when something went over the wire.
  var pending = false;
  document.addEventListener('lab:net', function () {
    if (pending) return; pending = true;
    setTimeout(function () { pending = false; document.dispatchEvent(new Event('lab:status')); }, 300);
  });

  window.LabAdapter = {
    info: {
      slug: 'statsig',
      platform: 'statsig',
      title: 'Statsig JS SDK Implementation',
      products: ['Event logging', 'Feature Gates', 'Experiments']
        .concat(cfg.sessionReplay ? ['Session Replay'] : [], cfg.autoCapture ? ['Auto Capture'] : []),
      apiKey: cfg.key,
      versions: { '@statsig/js-client (CDN)': VERSION },
      sdk: {
        name: 'Statsig JavaScript SDK ' + VERSION,
        source: 'CDN: cdn.jsdelivr.net/npm/@statsig/js-client@' + VERSION + ', started in statsig-init.js'
      },
      initOptions: { environment: { tier: cfg.environment }, plugins: [].concat(cfg.sessionReplay ? ['StatsigSessionReplayPlugin'] : [], cfg.autoCapture ? ['StatsigAutoCapturePlugin'] : []) },
      sources: ['statsig-init.js', 'adapter.js'],
      caveats: [
        'Identify, Log in and Log out send no event of their own. They change the user in the SDK, which fetches the gate and experiment values again for that user.',
        'After the first uploads, the SDK sends queued events about once a minute. This page calls flush() after each action, so you see them at once. Auto Capture and Session Replay events wait for the next upload.',
        'Log out keeps the stableID: Statsig treats it as the same device, now without a userID.',
        'Statsig does not remember the user between page loads. This page keeps it in localStorage (' + cfg.userStorageKey + ') and passes it in on every load.',
        'The gate ' + cfg.blueButtonsGate + ' sets the button color: ON = blue, OFF = red. It is checked on page load and after Identify, Log in and Log out. After a change in the Statsig console, reload the page.',
        'A gate or experiment that does not exist gives OFF or no group, with the reason "Unrecognized".',
        'Session Replay and Auto Capture can be switched off in statsig-init.js. They also depend on the settings of the Statsig project.'
      ]
    },

    ready: ready,

    // Statsig event metadata values are strings.
    track: function (name, props) {
      return next(function () {
        var metadata = {};
        Object.keys(props || {}).forEach(function (k) { metadata[k] = String(props[k]); });
        client.logEvent({ eventName: name, metadata: metadata });
        sendNow();
      });
    },

    // User properties go in the user's `custom` field. Statsig has no "add", so counters are kept here.
    identify: function (ops) {
      return next(function () {
        var u = user(), custom = Object.assign({}, u.custom, ops.set);
        Object.keys(ops.add || {}).forEach(function (k) { custom[k] = (Number(custom[k]) || 0) + ops.add[k]; });
        u.custom = custom;
        return setUser(u);
      });
    },

    setUserId: function (userId) { return next(function () { var u = user(); u.userID = userId; return setUser(u); }); },

    reset: function () { return next(function () { return setUser({}); }); },

    flush: function () { return next(function () { return client.flush(); }); },

    checkGate: function (name) { return next(function () { remember('gates', name); var text = gateText(name); sendNow(); return text; }); },

    getExperiment: function (name) { return next(function () { remember('experiments', name); var text = experimentText(name); sendNow(); return text; }); },

    // The context handle reads the session without extending it (getContext() would, on every refresh of Live state).
    ids: function () {
      var h = client.getContextHandle();
      return { deviceId: h.stableID, sessionId: h.getSession(false).data.sessionID, userId: h.user.userID };
    },

    status: function () {
      if (!client || !lastFetch) return Promise.resolve([]);
      var h = client.getContextHandle(), v = h.values || {}, quiet = { disableExposureLog: true };
      var rows = [
        { group: 'sdk', label: 'Environment', value: cfg.environment },
        { group: 'sdk', label: 'User properties', value: h.user.custom ? JSON.stringify(h.user.custom) : '(none)' },
        { group: 'sdk', label: 'Values from', value: String(lastFetch.source) + (lastFetch.success ? '' : ' | last fetch failed') }
      ];
      var gates = allNames('gates'), experiments = allNames('experiments');
      gates.forEach(function (n) { rows.push({ group: 'Feature gates', label: pretty(n), value: gateText(n, quiet) }); });
      rows.push({ group: 'Feature gates', label: 'Button color', value: document.documentElement.classList.contains('buttons-blue') ? 'blue' : 'red' });
      if (!gates.length) rows.push({ group: 'Feature gates', label: 'Gates', value: 'none checked yet: type a name under Check gate' });
      experiments.forEach(function (n) { rows.push({ group: 'Experiments', label: pretty(n), value: experimentText(n, quiet) }); });
      if (!experiments.length) rows.push({ group: 'Experiments', label: 'Experiments', value: 'none read yet: type a name under Get experiment' });
      rows.push({ group: 'Session Replay and Auto Capture', label: 'Session Replay', value: !cfg.sessionReplay ? 'off in statsig-init.js'
        : !lastFetch.success ? 'unknown: no answer from Statsig'
        : v.recording_blocked === true || v.can_record_session !== true || v.passes_session_recording_targeting === false ? 'not recording: Statsig did not allow it for this session (project settings)'
        : 'allowed for this session' });
      rows.push({ group: 'Session Replay and Auto Capture', label: 'Auto Capture', value: cfg.autoCapture ? 'on' : 'off in statsig-init.js' });
      return Promise.resolve(rows);
    },

    timeline: function () {
      var js = performance.getEntriesByType('resource').filter(function (e) { return /statsig-js-client/.test(e.name); })[0];
      var steps = [
        client ? { order: 10, label: 'Statsig script loaded', at: js ? Math.round(js.responseEnd) : null, state: 'done' }
          : { order: 10, label: 'Statsig script loaded', at: null, state: 'failed', note: 'blocked or unreachable' },
        fetchStep()
      ];
      if (cfg.autoCapture) steps.push(wireStep(100, 'First Auto Capture event accepted', isAuto));
      if (cfg.sessionReplay) steps.push(wireStep(110, 'First Session Replay upload accepted', isReplay));
      return steps;
    }
  };
})();
