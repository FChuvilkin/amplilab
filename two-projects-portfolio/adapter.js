// AmpliLab adapter for the two-projects-portfolio variant: maps the shared page's actions (shared/lab.js) onto
// Browser SDK 2 (CDN). Contract: see the top of shared/lab.js. One adapter for both pages:
//   page 1 (index.html)  -> project 1: one instance (the default one).
//   page 2 (page-2.html) -> project 2: the default instance (project 2 key) + window.project1, an identity-only
//                           instance with project 1's key that sends nothing. Identity changes go to both.
// Lab events always go through the default instance, so each page only sends to its own project.
(function () {
  'use strict';
  var P1_KEY = '8e524f0ad5116b193fbcf5ba1fee421b';
  var P2_KEY = '77c33c06e2548b155b220f28272466f1';
  var VERSION = '2.55.0';
  var PAGE2 = !!window.project1; // page-2.html's wiring creates window.project1
  var KEY = PAGE2 ? P2_KEY : P1_KEY;
  var P1_COOKIE = 'AMP_' + P1_KEY.substring(0, 10);
  var P2_COOKIE = 'AMP_' + P2_KEY.substring(0, 10);
  var ready = window.amplitudeReady;
  var isReady = false;
  ready.then(function () { isReady = true; }, function () {});

  function amp() { return window.amplitude; }
  function p1() { return window.project1; }
  function promiseOf(r) { return r && r.promise ? r.promise : r; }
  function later(fn) { return ready.then(fn); } // queue lab calls until the SDK is initialised
  function sinceNav(epochMs) { return Math.round(epochMs - performance.timeOrigin); }

  function cookie(name) {
    var c = document.cookie.split('; ').filter(function (c) { return c.indexOf(name + '=') === 0; })[0];
    return c ? c.slice(name.length + 1) : null;
  }
  // AMP_ cookie format (Browser SDK 2): btoa(encodeURIComponent(JSON.stringify(value))), possibly URL-encoded.
  function decodeAmp(raw) {
    try { return JSON.parse(decodeURIComponent(atob(decodeURIComponent(raw)))); } catch (e) { return null; }
  }
  function ampCookie(name) { var raw = cookie(name); return { raw: raw, value: raw ? decodeAmp(raw) : null }; }
  function cookieRow(group, name, who) {
    var c = ampCookie(name);
    var n = c.value ? Object.keys(c.value).length : 0;
    return { group: group, label: name + ' cookie' + (who ? ' (' + who + ')' : ''), storage: true,
      value: !c.raw ? 'not set' : c.value ? JSON.stringify(c.value, null, 2) : 'could not decode',
      summary: c.raw ? (c.value ? 'assigned | ' + n + ' field' + (n === 1 ? '' : 's') : 'assigned (could not decode)') : undefined };
  }

  // Cookies as they were before any SDK ran (this script runs after the SDK script tag, but init is async):
  // tells whether page 2 found project 1's identity or had to create it.
  var p1CookieAtLoad = !!cookie(P1_COOKIE);

  // When the 'project-1' instance finished init (page 2 only).
  var p1InitAt = null;
  if (PAGE2) window.project1Ready.then(function () { p1InitAt = Math.round(performance.now()); }, function () {});

  // Upload requests on the wire that carry a given API key (shared/lab-early.js).
  function requestsWithKey(key) {
    var early = window.LabEarly;
    if (!early) return [];
    return early.entries().filter(function (e) {
      var r = e.request;
      return e.url.indexOf(key) !== -1 || (r && typeof r === 'object' && r.api_key === key) || (typeof r === 'string' && r.indexOf(key) !== -1);
    });
  }

  // Checks on the right: time = when the page first saw them pass.
  var seenAt = {}; // label|state -> ms after navigation start, so a step keeps its place in the timeline
  function check(order, label, ok, note, waitingNote) {
    if (ok === null) return { order: order, label: label, at: null, state: 'pending', note: waitingNote || null };
    var k = label + '|' + ok;
    if (seenAt[k] === undefined) seenAt[k] = Math.round(performance.now());
    return { order: order, label: label, at: seenAt[k], state: ok ? 'done' : 'failed', note: ok ? null : note || null };
  }
  function same(a, b) { return (a || null) === (b || null); }

  // Re-run status() when identity may have changed (log in / log out, new uploads).
  var pending = false;
  document.addEventListener('lab:net', function () {
    if (pending) return; pending = true;
    setTimeout(function () { pending = false; document.dispatchEvent(new Event('lab:status')); }, 300);
  });

  // Group calls this page sent (from the Wire log, so it shows what went out, not what the SDK remembers):
  // [{ kind: '$identify' | '$groupidentify', groups, props, status }]
  function groupCalls() {
    var out = [];
    requestsWithKey(KEY).forEach(function (e) {
      var r = e.request;
      if (!r || typeof r !== 'object' || !Array.isArray(r.events)) return;
      r.events.forEach(function (ev) {
        if (!ev || !ev.groups || !Object.keys(ev.groups).length) return;
        out.push({ kind: ev.event_type, groups: ev.groups,
          props: ev.event_type === '$groupidentify' ? ev.group_properties : (ev.user_properties || {}),
          status: e.status, at: sinceNav(e.t) });
      });
    });
    return out;
  }
  var GROUPS = 'Groups (Accounts): sent from this page to ' + (PAGE2 ? 'project 2' : 'project 1');

  var P1_GROUP = 'project-1 instance (project 1 key, identity only, sends nothing)';
  var P2_GROUP = 'Project 2: page 2\'s cookie (read only, for comparison)';
  var page = location.pathname.replace(/[^/]*$/, '');

  window.LabAdapter = {
    info: {
      slug: 'two-projects-portfolio',
      title: '1 user across 2 projects + Portfolio | ' + (PAGE2 ? 'page 2 → project 2' : 'page 1 → project 1'),
      products: ['Analytics'],
      apiKey: KEY,
      serverZone: 'US',
      versions: { 'analytics-browser (CDN)': VERSION },
      sdk: {
        name: 'Browser SDK ' + VERSION + (PAGE2 ? ' | default instance → project 2' : ' | default instance → project 1'),
        source: 'CDN: cdn.amplitude.com/libs/analytics-browser-' + VERSION + '-min.js.gz, init() inline in <head>'
      },
      initOptions: window.amplitudeInitOptions,
      sources: [],
      remoteConfigUrl: 'https://sr-client-cfg.amplitude.com/config/' + KEY + '?config_group=browser',
      caveats: [
        'Goal: one visitor = one device ID and one user ID in project 1 and project 2, so a Portfolio of both shows one user and one journey. Each page sends events only to its own project.',
        'Page 1 (' + page + ') sends to project 1 with one ordinary instance. It is the master: its cookie ' + P1_COOKIE + ' holds the identity.',
        'Page 2 (' + page + 'page-2.html) sends to project 2. Before its own instance starts, an identity-only instance named project-1 (project 1\'s key, no autocapture, remote config and diagnostics off) reads ' + P1_COOKIE + ', or creates it when the visitor starts on page 2. Project 2\'s instance then starts with that device ID and user ID.',
        'Log in on page 2 sets the user ID on both instances; Log out resets project-1 first, then project 2, and gives project 2 the new device ID. On page 1, Log in / Log out touch only project 1; page 2 picks the change up on its next load.',
        'Same domain only: both pages share the cookie. Session IDs are not synced yet, so the two projects can show different session_ids.',
        'Groups (Join group / Set group property) go to this page\'s project only. To test whether a Portfolio shows a group set in one project, join a group on one page and compare the projects in the Portfolio. Needs the Accounts add-on and the group type in each project.',
        'Check in DevTools → Network: page 2 must never send a request with project 1\'s key (' + P1_KEY + '). The timeline on the right checks this too.'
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

    // Page 2: the user ID goes to both instances, so project 1's cookie knows the user before page 1 loads.
    setUserId: function (userId) {
      return later(function () {
        if (PAGE2) p1().setUserId(userId || undefined);
        amp().setUserId(userId || undefined);
      });
    },

    revenue: function (r) {
      return later(function () {
        var rev = new (amp().Revenue)().setProductId(r.productId).setPrice(r.price).setQuantity(r.quantity || 1);
        if (r.revenueType) rev.setRevenueType(r.revenueType);
        return promiseOf(amp().revenue(rev));
      });
    },

    // Page 2: project 1's identity decides. Reset it first, then give project 2 its new device ID.
    reset: function () {
      return later(function () {
        if (PAGE2) {
          p1().reset();
          amp().reset();
          amp().setDeviceId(p1().getDeviceId());
        } else {
          amp().reset();
        }
      });
    },

    // Accounts (groups): default instance only, so each page sets groups in its own project. Never on page 2's
    // project-1 instance: setGroup() sends an $identify event, which would break "page 2 sends nothing to project 1".
    setGroup: function (type, name) { return later(function () { return promiseOf(amp().setGroup(type, name)); }); },

    groupIdentify: function (type, name, ops) {
      return later(function () {
        var id = new (amp().Identify)();
        Object.keys(ops.set || {}).forEach(function (k) { id.set(k, ops.set[k]); });
        return promiseOf(amp().groupIdentify(type, name, id));
      });
    },

    flush: function () { return later(function () { return promiseOf(amp().flush()); }); },

    ids: function () { var a = amp(); return { deviceId: a.getDeviceId(), sessionId: a.getSessionId(), userId: a.getUserId() }; },

    status: function () {
      var rows = [];
      if (PAGE2) {
        rows.push({ group: 'sdk', top: true, label: 'Sends to', value: 'project 2 (' + P2_KEY + ')' });
        rows.push(cookieRow('sdk', P2_COOKIE, 'project 2'));
        var ok = p1InitAt !== null;
        rows.push({ group: P1_GROUP, label: 'Identity', value: p1CookieAtLoad ? 'found: ' + P1_COOKIE + ' was already set when the page loaded' : 'created here: no ' + P1_COOKIE + ' when the page loaded (visitor started on page 2)' });
        rows.push({ group: P1_GROUP, label: 'device_id', value: ok ? p1().getDeviceId() || '–' : '–' });
        rows.push({ group: P1_GROUP, label: 'session_id', value: ok ? String(p1().getSessionId() || '–') + ' (not synced to project 2 yet)' : '–' });
        rows.push({ group: P1_GROUP, label: 'user_id', value: ok ? p1().getUserId() || '(none)' : '–' });
        rows.push(cookieRow(P1_GROUP, P1_COOKIE, 'project 1'));
      } else {
        rows.push({ group: 'sdk', top: true, label: 'Sends to', value: 'project 1 (' + P1_KEY + ')' });
        rows.push(cookieRow('sdk', P1_COOKIE, 'project 1'));
        var c2 = ampCookie(P2_COOKIE).value;
        rows.push({ group: P2_GROUP, label: 'device_id', value: c2 ? c2.deviceId || '–' : 'no ' + P2_COOKIE + ' cookie yet (page 2 not visited)' });
        rows.push({ group: P2_GROUP, label: 'user_id', value: c2 ? c2.userId || '(none)' : '–' });
        rows.push(cookieRow(P2_GROUP, P2_COOKIE, 'project 2'));
      }
      var gc = groupCalls();
      var joins = gc.filter(function (c) { return c.kind === '$identify'; });
      var gprops = gc.filter(function (c) { return c.kind === '$groupidentify'; });
      rows.push({ group: GROUPS, label: 'Last setGroup()', value: joins.length
        ? JSON.stringify(joins[joins.length - 1].groups) + ' | HTTP ' + (joins[joins.length - 1].status || 'pending')
        : 'none on this page load (groups stay on the user in this project: Amplitude keeps them server-side)' });
      rows.push({ group: GROUPS, label: 'Last groupIdentify()', value: gprops.length
        ? JSON.stringify(gprops[gprops.length - 1].groups) + ' ' + JSON.stringify(gprops[gprops.length - 1].props) + ' | HTTP ' + (gprops[gprops.length - 1].status || 'pending')
        : 'none on this page load' });
      return Promise.resolve(rows);
    },

    timeline: function () {
      var steps = [];
      var sdkAt = (performance.getEntriesByType('resource').filter(function (e) { return /analytics-browser-/.test(e.name); })[0] || {}).responseEnd;
      steps.push({ order: 10, label: 'Browser SDK script loaded', at: sdkAt ? Math.round(sdkAt) : null, state: sdkAt ? 'done' : 'pending' });

      if (PAGE2) {
        steps.push(p1InitAt !== null
          ? { order: 20, label: 'project-1 instance initialised: project 1 identity ' + (p1CookieAtLoad ? 'read from ' + P1_COOKIE : 'created (' + P1_COOKIE + ' was not set)'), at: p1InitAt, state: 'done' }
          : { order: 20, label: 'project-1 instance initialised', at: null, state: 'pending' });
        if (isReady) {
          var d1 = p1().getDeviceId(), d2 = amp().getDeviceId(), u1 = p1().getUserId(), u2 = amp().getUserId();
          steps.push(check(60, 'Project 2 device_id = project 1 device_id', same(d1, d2), d2 + ' ≠ ' + d1));
          steps.push(check(61, 'Project 2 user_id = project 1 user_id' + (u1 ? '' : ' (both none)'), same(u1, u2), (u2 || '(none)') + ' ≠ ' + (u1 || '(none)')));
        } else {
          steps.push(check(60, 'Project 2 device_id = project 1 device_id', null, null, 'waiting for init'));
        }
        var leaks = requestsWithKey(P1_KEY);
        steps.push(leaks.length
          ? { order: 95, label: 'Request sent with project 1\'s key from page 2', at: sinceNav(leaks[0].t), state: 'failed', note: leaks.length + ' request(s), first: ' + leaks[0].method + ' ' + leaks[0].url }
          : check(95, 'No request with project 1\'s key so far', true));
      } else {
        var c2 = ampCookie(P2_COOKIE).value;
        if (!isReady) steps.push(check(60, 'device_id = page 2\'s (project 2 cookie)', null, null, 'waiting for init'));
        else if (!c2) steps.push(check(60, 'device_id = page 2\'s (project 2 cookie)', null, null, 'no ' + P2_COOKIE + ' cookie yet: open page 2 to create it'));
        else {
          steps.push(check(60, 'device_id = page 2\'s (project 2 cookie)', same(amp().getDeviceId(), c2.deviceId), amp().getDeviceId() + ' ≠ ' + c2.deviceId + ' (page 2 takes the new one on its next load)'));
          steps.push(check(61, 'user_id = page 2\'s (project 2 cookie)', same(amp().getUserId(), c2.userId), (amp().getUserId() || '(none)') + ' ≠ ' + (c2.userId || '(none)') + ' (page 2 takes it on its next load)'));
        }
        var leaks2 = requestsWithKey(P2_KEY);
        steps.push(leaks2.length
          ? { order: 95, label: 'Request sent with project 2\'s key from page 1', at: sinceNav(leaks2[0].t), state: 'failed', note: leaks2.length + ' request(s)' }
          : check(95, 'No request with project 2\'s key so far', true));
      }
      return steps;
    }
  };
})();
