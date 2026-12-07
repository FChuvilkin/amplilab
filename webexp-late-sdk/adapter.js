// AmpliLab adapter for the webexp-late-sdk variant: maps the shared page's actions (shared/lab.js) onto the
// Browser SDK 2 that sdk-loader.js loads late. Contract: see the top of shared/lab.js.
// The SDK may arrive seconds after the page (or never), so every call waits for window.amplitudeReady.
(function () {
  'use strict';
  var API_KEY = '68ce6f001a10d981283ececf21c1f05a';
  var SLICE = API_KEY.substring(0, 10);
  var ready = window.amplitudeReady;
  var load = window.labSdkLoad || {};
  var isReady = false;
  ready.then(function () { isReady = true; }, function () {});

  function amp() { return window.amplitude; }
  function promiseOf(r) { return r && r.promise ? r.promise : r; }
  function later(fn) { return ready.then(fn); } // queue until the SDK is initialised
  function short(s, n) { s = String(s); return s.length > n ? s.slice(0, n) + '…' : s; }

  function cookie(name) {
    var c = document.cookie.split('; ').filter(function (c) { return c.indexOf(name + '=') === 0; })[0];
    return c ? c.slice(name.length + 1) : null;
  }
  // AMP_ cookie format (Browser SDK 2): btoa(encodeURIComponent(JSON.stringify(value))), possibly URL-encoded.
  function decodeAmp(raw) {
    try { return JSON.parse(decodeURIComponent(atob(decodeURIComponent(raw)))); } catch (e) { return null; }
  }

  // EXP_ cookies are base64 / URL-encoded / JSON, sometimes nested. Peel layers until it stops changing.
  function decodeLoose(raw) {
    var v = raw;
    for (var i = 0; i < 6; i++) {
      var next = v;
      if (typeof next === 'string') {
        try { next = JSON.parse(next); } catch (e) {
          try { var d = decodeURIComponent(next); if (d !== next) next = d; else next = atob(next); } catch (e2) { break; }
        }
      }
      if (next === v) break;
      v = next;
    }
    return typeof v === 'string' ? v : JSON.stringify(v);
  }

  // Pretty-printed JSON (2-space indent) for the Live state rows; non-JSON strings are returned as they are.
  function pretty(v) {
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return v; } }
    return typeof v === 'object' && v !== null ? JSON.stringify(v, null, 2) : String(v);
  }

  // Folded line for a storage row: 'assigned · 7 fields', or undefined (nothing to fold) when it isn't set.
  function summary(v) {
    if (v === null || v === undefined || v === 'not set') return undefined;
    var o = v; if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { return 'assigned'; } }
    return 'assigned · ' + (Array.isArray(o) ? o.length + ' item' + (o.length === 1 ? '' : 's') : o && typeof o === 'object' ? Object.keys(o).length + ' field' + (Object.keys(o).length === 1 ? '' : 's') : 'value');
  }

  // Experiment impression events seen on the wire (shared/lab-early.js), with their send time.
  var IMPRESSION = /^(\$impression|\$exposure|\[Experiment\] (Impression|Exposure))$/;
  function impressions() {
    var early = window.LabEarly;
    var out = [];
    if (!early) return out;
    var navStart = performance.timeOrigin || (performance.timing && performance.timing.navigationStart) || 0;
    early.entries().forEach(function (e) {
      var r = e.request;
      if (!r || typeof r !== 'object' || !Array.isArray(r.events)) return;
      r.events.forEach(function (ev) {
        if (ev && IMPRESSION.test(ev.event_type)) out.push({ ev: ev, at: Math.round(e.t - navStart), status: e.status, ok: e.ok });
      });
    });
    return out;
  }

  // Ask shared/lab.js to re-run status() when the wire changes (variant, storage and cookies change with it).
  var pending = false;
  document.addEventListener('lab:net', function () {
    if (pending) return; pending = true;
    setTimeout(function () { pending = false; document.dispatchEvent(new Event('lab:status')); }, 300);
  });

  // Was the Browser SDK's cookie already there when the page loaded (returning device)? This script runs before the SDK initialises.
  var ampAtLoad = !!cookie('AMP_' + SLICE);

  function sinceNav(epochMs) { return Math.round(epochMs - performance.timeOrigin); }
  // When a script/request to that URL finished loading (resource timing), or null.
  function resourceAt(re) {
    var r = performance.getEntriesByType('resource').filter(function (e) { return re.test(e.name); })[0];
    return r ? Math.round(r.responseEnd) : null;
  }
  function expStorageKeys() {
    var keys = [];
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^EXP_/.test(k)) keys.push(k); } } catch (e) {}
    return keys.sort();
  }
  // Web Experiment visitor: web_exp_id_v2 and when it was first seen (first_seen is in seconds; negative at = earlier visit).
  function visitor() {
    var id = null, first = null;
    try { id = JSON.parse(localStorage.getItem('EXP_' + SLICE) || '{}').web_exp_id_v2 || null; } catch (e) {}
    try { first = Number(JSON.parse(localStorage.getItem('EXP_' + SLICE + '_DEFAULT_USER_PROVIDER') || '{}').first_seen) || null; } catch (e) {}
    return { id: id, at: first ? sinceNav(first * 1000) : null };
  }
  // Variants Web Experiment assigned on this page: 'flag = variant'.
  function variants() {
    var c = window.webExperiment && window.webExperiment.urlExposureCache, out = [];
    var m = c && (c[location.href] || c[location.href.split('#')[0]]);
    if (!m && c) { var base = location.href.split(/[?#]/)[0]; Object.keys(c).forEach(function (u) { if (u.split(/[?#]/)[0] === base) m = c[u]; }); }
    Object.keys(m || {}).forEach(function (f) { out.push(f + ' = ' + m[f]); });
    return out;
  }
  // Impressions waiting in localStorage for an SDK (EXP_unsent_*).
  function unsent() {
    var out = [];
    expStorageKeys().filter(function (k) { return /^EXP_unsent_/.test(k); }).forEach(function (k) { try { out = out.concat(JSON.parse(localStorage.getItem(k)) || []); } catch (e) {} });
    return out;
  }
  function urlOf(ev) { var p = ev.event_properties || {}; return p.metadata && p.metadata.url; }

  var page = location.pathname.replace(/[^/]*$/, '');
  window.LabAdapter = {
    info: {
      slug: 'webexp-late-sdk',
      title: 'Web Experiment + Late Browser SDK',
      products: ['Web Experiment', 'Analytics'],
      apiKey: API_KEY,
      serverZone: 'US',
      versions: {
        'analytics-browser (CDN)': load.version || '2.52.0',
        'Web Experiment script': 'CDN, unversioned'
      },
      sdk: { name: 'Browser SDK ' + (load.version || '2.52.0'), source: 'CDN: cdn.amplitude.com/libs/analytics-browser-' + (load.version || '2.52.0') + '-min.js.gz, added by sdk-loader.js' },
      initOptions: window.amplitudeInitOptions,
      sources: ['sdk-loader.js'],
      remoteConfigUrl: 'https://sr-client-cfg.amplitude.com/config/' + API_KEY + '?config_group=browser',
      caveats: [
        'Purpose: check whether Web Experiment impressions still arrive, and with the same device_id as amplitude.getDeviceId(), when the Analytics SDK loads after the Web Experiment script.',
        'Load order: the Web Experiment script runs first, synchronously. sdk-loader.js then adds the Analytics SDK after ?sdkDelay= ms (default 0, or "never"). ?sdkLoad=snippet (default) uses the official async snippet, which defines a stub window.amplitude at once and queues calls; ?sdkLoad=tag adds a plain <script> tag and defines nothing before it loads.',
        'Lab actions (Track event, Identify, Lab Page Viewed) wait until the SDK is initialised, so with sdkDelay=never they are never sent.',
        'Test cases (clear site data first, except 7c): 7a ' + page + '?sdkDelay=0 · 7b ' + page + '?sdkDelay=3000 · 7c reload 7b without clearing · 7d ' + page + '?sdkDelay=never, then ' + page + 'page-2.html?sdkDelay=0. Add &sdkLoad=tag to repeat them without the snippet stub.',
        'Impressions need a running Web Experiment in this project that targets this page (URL contains /webexp-late-sdk/). Preview links skip normal assignment.'
      ]
    },

    ready: ready,

    track: function (name, props) { return later(function () { return promiseOf(amp().track(name, props)); }); },

    identify: function (ops) {
      return later(function () {
        var id = new (amp().Identify)();
        Object.keys(ops.set || {}).forEach(function (k) { id.set(k, ops.set[k]); });
        Object.keys(ops.add || {}).forEach(function (k) { id.add(k, ops.add[k]); });
        return promiseOf(amp().identify(id));
      });
    },

    setUserId: function (userId) { return later(function () { amp().setUserId(userId || undefined); }); },

    revenue: function (r) {
      return later(function () {
        var rev = new (amp().Revenue)().setProductId(r.productId).setPrice(r.price).setQuantity(r.quantity || 1);
        if (r.revenueType) rev.setRevenueType(r.revenueType);
        return promiseOf(amp().revenue(rev));
      });
    },

    reset: function () { return later(function () { amp().reset(); }); },

    flush: function () { return later(function () { return promiseOf(amp().flush()); }); },

    ids: function () { var a = amp(); return { deviceId: a.getDeviceId(), sessionId: a.getSessionId(), userId: a.getUserId() }; },

    // Left side of Live state: what exists right now, grouped. Timings live in timeline() on the right.
    status: function () {
      var rows = [];

      // Browser SDK group ('sdk': lab.js already lists Loaded from, device_id, session_id, user_id there).
      rows.push({ group: 'sdk', top: true, label: 'Loaded via', value: (load.mode === 'tag' ? 'plain <script> tag (nothing defined until it loads)' : 'async snippet (stub window.amplitude from the start; calls queued until the SDK loads)') +
        ', sdkDelay=' + (load.delay === 'never' ? 'never (not added on this page)' : load.delay + ' ms') });
      if (ampAtLoad || isReady) rows.push({ group: 'sdk', label: 'Device', value: ampAtLoad ? 'returning (AMP_ cookie already set when the page loaded)' : 'new (no AMP_ cookie when the page loaded; the SDK created one)' });
      var ampRaw = cookie('AMP_' + SLICE), ampVal = ampRaw && decodeAmp(ampRaw);
      rows.push({ group: 'sdk', label: 'AMP_' + SLICE + ' cookie', value: !ampRaw ? 'not set' : ampVal ? pretty(ampVal) : 'could not decode: ' + short(ampRaw, 60), storage: true, summary: ampRaw ? (ampVal ? summary(ampVal) : 'assigned (could not decode)') : undefined });

      // Web Experiment group.
      var WE = 'Web Experiment script';
      var v = visitor();
      rows.push({ group: WE, label: 'Loaded from', value: 'CDN: cdn.amplitude.com/script/' + API_KEY + '.experiment.js' + (window.webExperiment ? '' : ' (not loaded)') });
      rows.push({ group: WE, label: 'Visitor', value: !v.id ? 'no visitor ID yet' : (v.at !== null && v.at < 0 ? 'returning' : 'new') + ', web_exp_id_v2 = ' + v.id });
      var vars = variants();
      rows.push({ group: WE, label: 'Variant', value: vars.length ? vars.join(', ') : 'none on this page (is an experiment running and targeting this URL?)' });
      ['EXP_' + SLICE, 'EXP_' + SLICE + '_identity'].forEach(function (name) {
        var c = cookie(name);
        rows.push({ group: WE, label: name + ' cookie', value: c ? pretty(decodeLoose(c)) : 'not set', storage: true, summary: c ? summary(decodeLoose(c)) : undefined });
      });
      expStorageKeys().forEach(function (k) { var val = localStorage.getItem(k); rows.push({ group: WE, label: k + ' (localStorage)', value: pretty(val), storage: true, summary: summary(val) }); });
      return Promise.resolve(rows);
    },

    // Right side of Live state: what happened, when (ms after navigation start).
    timeline: function () {
      var steps = [];
      var here = location.href.split(/[?#]/)[0];

      // Web Experiment: script, visitor ID, exposure.
      var weAt = resourceAt(/\.experiment\.js/);
      steps.push({ order: 10, label: 'Web Experiment script loaded', at: weAt, state: weAt !== null ? 'done' : 'pending' });
      var v = visitor();
      steps.push(v.id
        ? { order: 20, label: v.at !== null && v.at < 0 ? 'Web Experiment visitor ID found (created on an earlier visit)' : 'Web Experiment visitor ID created (web_exp_id_v2)', at: v.at, state: 'done' }
        : { order: 20, label: 'Web Experiment visitor ID', at: null, state: 'pending' });
      var imps = impressions(), queue = unsent();
      var exposures = imps.map(function (i) { return { url: urlOf(i.ev), time: i.ev.time }; })
        .concat(queue.map(function (q) { var ep = q.eventProperties || {}; return { url: ep.metadata && ep.metadata.url, time: q.time || ep.time }; })) // queued: time sits in eventProperties
        .filter(function (x) { return x.url && x.url.split(/[?#]/)[0] === here && x.time; });
      steps.push(exposures.length
        ? { order: 30, label: 'Variant applied, exposure recorded by Web Experiment', at: sinceNav(exposures[0].time), state: 'done', note: variants().join(', ') }
        : { order: 30, label: 'Variant applied, exposure recorded by Web Experiment', at: null, state: 'pending', note: 'none yet; needs a running experiment that targets this page' });

      // Browser SDK: added, loaded (initialised is added by lab.js).
      steps.push(load.injectedAt !== null
        ? { order: 40, label: 'Browser SDK script added to the page', at: load.injectedAt, state: 'done', note: 'sdkDelay=' + load.delay + ' ms' }
        : { order: 40, label: 'Browser SDK script added to the page', at: null, state: 'pending', note: load.delay === 'never' ? 'sdkDelay=never: it will not be added on this page' : 'waiting for sdkDelay=' + load.delay + ' ms' });
      var sdkAt = resourceAt(/analytics-browser-/);
      if (sdkAt === null) sdkAt = load.loadedAt;
      steps.push({ order: 45, label: 'Browser SDK script loaded', at: sdkAt, state: load.error ? 'failed' : sdkAt !== null ? 'done' : 'pending', note: load.error || null });

      // Impressions sent, checked against the Browser SDK device_id.
      var deviceId = isReady ? amp().getDeviceId() : null, seen = {};
      imps.forEach(function (i) {
        var url = urlOf(i.ev), earlier = url && url.split(/[?#]/)[0] !== here;
        var p = i.ev.event_properties || {};
        var key = (p.flag_key || '') + '|' + (p.variant || '') + '|' + i.ev.device_id + '|' + url + '|' + i.ev.time;
        var dupe = seen[key]; seen[key] = true;
        var match = deviceId && i.ev.device_id === deviceId;
        steps.push({
          order: 60,
          label: (earlier ? 'Queued impression from an earlier page sent' : 'Impression sent') + (dupe ? ' again (duplicate)' : '') + (match ? ', device_id matches the Browser SDK' : ''),
          at: i.at, state: i.ok === false || dupe || !match ? 'failed' : 'done',
          note: (p.flag_key || '?') + ' = ' + (p.variant || '?') + (earlier ? ' · exposed on ' + url : '') +
            (!match ? ' · impression device_id ' + i.ev.device_id + (deviceId ? ' ≠ Browser SDK ' + deviceId : '') : '') + (i.ok === false ? ' · HTTP ' + i.status : '')
        });
      });
      if (!imps.length) steps.push({ order: 60, label: 'Impression sent to Amplitude', at: null, state: 'pending',
        note: queue.length ? queue.length + ' queued in localStorage (EXP_unsent_*), waiting for the Browser SDK' : isReady ? 'nothing to send yet' : 'waiting for the Browser SDK' });
      return steps;
    }
  };
})();
