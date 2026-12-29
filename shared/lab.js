// AmpliLab shared page. Every variant loads this same file, so every variant has the same copy, buttons,
// element ids, event names and properties. Only the Amplitude wiring (in each variant's <head>) and the
// variant's adapter.js differ.
//
// Load it as a synchronous <script> as the first thing in <body>: it renders the page before first paint,
// which keeps Web Experiment's element changes flicker-free.
//
// The adapter contract: each variant defines window.LabAdapter (in its adapter.js) as
//   {
//     info:      { slug, title, products[], apiKey, serverZone, versions{}, initOptions, sources[],
//                  remoteConfigUrl, caveats[],
//                  sdk: { name, source } },   which SDK `ready` refers to, e.g. { name: 'Browser SDK 2.52.0',
//                                             source: 'CDN: cdn.amplitude.com/libs/…' }; named in Live state
//     ready:     Promise that resolves when the SDK is initialised,
//     track(name, props), identify({ set, add }), setUserId(id), revenue({ productId, price, quantity, revenueType }),
//     reset(), flush(),                              -> may return promises
//     setSessionUserProperties(props): optional, Guides & Surveys only: hands user properties to the engagement
//                runtime for this session (no event). May return the runtime's user_properties afterwards.
//                Without it, the "User property via Engagement SDK" button is disabled.
//     setGroup(type, name): optional, Accounts: puts the current user in a group (SDK setGroup(): an $identify event
//                with groups + $set). Without it, the "Join group" button is disabled.
//     groupIdentify(type, name, { set }): optional, Accounts: sets group properties (SDK groupIdentify(): a
//                $groupidentify event). Without it, the "Set group property" button is disabled.
//     checkGate(name), getExperiment(name): Statsig only: read a gate / experiment (logs an exposure). Return a promise of
//                the text to show under the button.
//     ids():     { deviceId, sessionId, userId },
//     status():  Promise<[{ label, value, group?, ok?, checkOnly?, storage?, summary? }]>  product-specific state rows;
//                group: heading the row is listed under on the left ('sdk' = the info.sdk group, which lab.js starts
//                  with Loaded from / device_id / session_id / user_id; top:true puts a row right after Loaded from);
//                  groups appear in order of first use;
//                ok:boolean (legacy) also adds a timeline step on the right, timed when lab.js first saw it ok;
//                checkOnly:true shows the row only on the right;
//                storage:true marks a cookie/localStorage row: its value is folded into an expandable block with
//                `summary` (e.g. 'assigned | 7 fields') as the visible line; "Hide cookies & storage" hides the row
//     timeline(): optional, sync: [{ label, at, state, note?, order? }]  steps for the right-hand timeline.
//                at = ms after navigation start (negative = happened on an earlier page/visit, null = not yet);
//                state = 'done' | 'pending' | 'failed'. Done/failed steps are listed by time, pending ones in red at
//                the bottom, sorted by `order` (expected sequence). lab.js adds its own steps: SDK initialised
//                (order 50), first upload accepted (order 90), failed requests. Steps without order sort after.
//   }
// Optional info fields for setups that aren't Amplitude:
//     info.platform:  'amplitude' (default) | 'statsig'. Picks the copy and the action cards (see PLATFORMS below).
//     info.connected: false = page only, no SDK or key yet: shows a notice, disables the actions, calls no adapter method.
// status() runs once the SDK is ready and again after 4 s. An adapter whose rows change later (e.g. ones built
// from the Wire log) can dispatch a 'lab:status' event on document to have status() run again.
(function () {
  'use strict';

  var A = window.LabAdapter;
  var early = window.LabEarly || { entries: function () { return []; } };
  var info = (A && A.info) || {};
  var SDK = info.sdk || { name: 'SDK' };
  // Copy that differs per platform. Element ids, buttons and event names stay the same.
  var PLATFORMS = {
    amplitude: {
      name: 'Amplitude', ids: { device: 'device_id', session: 'session_id', user: 'user_id' },
      wire: 'requests to *.amplitude.com, decoded, with what each one does',
      track: 'Sends <code>Lab Simple Event</code>.',
      identify: 'Sets user properties. Type <code>key=value</code> pairs (comma separated) or plain text, which is sent as <code>lab_input</code>.',
      login: 'Sets the user ID with <code>setUserId()</code> (5 or more characters), then sends <code>Signed In</code>.',
      logout: 'Sends <code>Signed Out</code>, then calls <code>reset()</code>: no user ID and a new device ID.',
      amplitudeOnlyActions: true, // Engagement SDK and groups cards
      replayWorkers: true // Session Replay uploads come from a Web Worker: they get their own log filter
    },
    statsig: {
      name: 'Statsig', ids: { device: 'stableID', session: 'sessionID', user: 'userID' },
      icon: '../shared/brand/statsig.svg',
      // Statsig's product icons, from the statsig.com menu. Event logging and Auto Capture use icons from the console's
      // sidebar (Fedor's choice); auto-capture.svg is redrawn from it.
      productIcons: { 'Event logging': 'event-logging', 'Auto Capture': 'auto-capture', 'Feature Gates': 'feature-gates', 'Experiments': 'experiments', 'Session Replay': 'session-replay' },
      wire: 'requests to Statsig, decoded, with what each one does',
      track: 'Sends <code>Lab Simple Event</code> with <code>logEvent()</code>.',
      identify: 'Sets user properties with <code>updateUserAsync()</code>. Type <code>key=value</code> pairs (comma separated) or plain text, which is sent as <code>lab_input</code>.',
      login: 'Sets the <code>userID</code> with <code>updateUserAsync()</code> (5 or more characters), then sends <code>Signed In</code>.',
      logout: 'Sends <code>Signed Out</code>, then calls <code>updateUserAsync()</code> with an empty user: no <code>userID</code> or properties. The <code>stableID</code> stays the same.',
      amplitudeOnlyActions: false,
      // Statsig's recorder skips elements with this class. Without it, Session Replay records the Wire log, which shows
      // the recordings it uploads: each upload then contains the previous ones, and they grow until Statsig answers 413.
      replayBlockClass: 'rr-block'
    }
  };
  var P = PLATFORMS[info.platform] || PLATFORMS.amplitude;
  var OFF = info.connected === false;
  var offAttr = OFF ? ' disabled title="' + P.name + ' isn\'t connected yet"' : '';
  var PAGE = document.body.getAttribute('data-lab-page') || 'home';
  var registry = window.LAB_REGISTRY || [];
  var REPO = window.LAB_REPO || '';

  // ---------- helpers ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function pretty(v) { return typeof v === 'string' ? v : JSON.stringify(v, null, 2); }
  function time(t) { var d = new Date(t); return d.toLocaleTimeString([], { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0'); }
  function when(p) { return p && typeof p.then === 'function' ? p : Promise.resolve(p); }
  function eventsOf(entry) { var r = entry.request;
    if (r && typeof r === 'object' && Array.isArray(r.events) && r.events[0] && r.events[0].eventName) return r.events.map(function (ev) { return { event_type: ev.eventName }; }); // Statsig
    return r && typeof r === 'object' && Array.isArray(r.events) ? r.events.filter(function (ev) { return ev && typeof ev === 'object' && ev.event_type; }) : []; } // analytics events only (Session Replay uploads carry raw replay chunks)
  function pathOf(url) { try { var u = new URL(url); return u.host + u.pathname; } catch (e) { return url; } }

  // ---------- product focus ----------
  // Clicking a product under "Products implemented" highlights everything on the page that belongs to it:
  // matching text gets <mark data-p="key">, and the row/line/block around it gets data-p="key".
  // A product listed here becomes a clickable button; one that isn't stays a plain badge.
  // `re` must be global (g) and should match only text that is specific to that product.
  var PRODUCTS = {
    'Guides & Surveys': {
      key: 'gs',
      re: /gs\.amplitude\.com[^\s"'<>]*|cdn\.amplitude\.com\/engagement-browser[^\s"'<>]*|\[Guides-Surveys\][^"\],\n]*|window\.engagement|engagement-browser|Guides\s*(?:&|and)\s*Surveys/gi
    }
  };
  function productKeys() { return Object.keys(PRODUCTS).map(function (n) { return PRODUCTS[n].key; }); }
  // Space-separated product keys whose pattern occurs in text ('' if none). Used as a data-p value.
  function productsIn(text) {
    text = String(text == null ? '' : text);
    return Object.keys(PRODUCTS).filter(function (n) { var re = PRODUCTS[n].re; re.lastIndex = 0; return re.test(text); })
      .map(function (n) { return PRODUCTS[n].key; }).join(' ');
  }
  function pAttr(text) { var p = productsIn(text); return p ? ' data-p="' + p + '"' : ''; }
  // Escaped HTML of text, with every product match wrapped in <mark class="hl" data-p="key">.
  function markup(text) {
    text = String(text == null ? '' : text);
    var hits = [];
    Object.keys(PRODUCTS).forEach(function (n) {
      var re = PRODUCTS[n].re, m; re.lastIndex = 0;
      while ((m = re.exec(text))) { if (!m[0]) { re.lastIndex++; continue; } hits.push({ s: m.index, e: m.index + m[0].length, k: PRODUCTS[n].key }); }
    });
    hits.sort(function (a, b) { return a.s - b.s; });
    var out = '', at = 0;
    hits.forEach(function (h) {
      if (h.s < at) return; // overlaps an earlier match
      out += esc(text.slice(at, h.s)) + '<mark class="hl" data-p="' + h.k + '">' + esc(text.slice(h.s, h.e)) + '</mark>';
      at = h.e;
    });
    return out + esc(text.slice(at));
  }
  // Puts text into a <pre> with product marks, and tags its enclosing <details> with the products found.
  function fillPre(pre, text) {
    pre.innerHTML = markup(text);
    var d = pre.closest('details'), p = productsIn(text);
    if (d) { if (p) d.setAttribute('data-p', p); else d.removeAttribute('data-p'); }
  }

  // ---------- render ----------
  var others = registry.filter(function (v) { return v.status !== 'planned'; });
  var switcher = '<select id="variant-switcher" aria-label="Switch variant">' + others.map(function (v) {
    return '<option value="' + esc(v.slug) + '"' + (v.slug === info.slug ? ' selected' : '') + '>' + esc(v.title) + '</option>';
  }).join('') + '</select>';
  var versions = Object.keys(info.versions || {}).map(function (k) { return '<span class="ver"' + pAttr(k) + '>' + esc(k) + ' <b>' + esc(info.versions[k]) + '</b></span>'; }).join('');
  function productBadge(p) {
    var def = PRODUCTS[p];
    if (!def) return '<span class="badge">' + (P.productIcons && P.productIcons[p] ? '<img class="badge-icon" src="../shared/brand/statsig/' + P.productIcons[p] + '.svg" alt="" width="16" height="16">' : '') + esc(p) + '</span>';
    return '<button type="button" class="badge badge-btn" id="product-' + def.key + '" data-product="' + def.key + '" aria-pressed="false" title="Highlight everything on this page that relates to ' + esc(p) + '">' + esc(p) + '</button>';
  }

  var entry = registry.filter(function (v) { return v.slug === info.slug; })[0]; // this variant's registry entry (its description is the card text on the landing page)
  function metaRow(label, value) { return '<div class="meta-row"><dt>' + label + '</dt><dd>' + value + '</dd></div>'; }

  var header =
    '<header class="lab-strip" id="lab-strip">' +
      '<div class="strip-row">' +
        '<a href="../" id="back-to-lab" class="strip-home" aria-label="AmpliLab home">' +
          '<img class="strip-logo" src="../shared/brand/awora-wordmark.svg" alt="Awora" width="1784" height="335">' +
          '<span class="strip-divider" aria-hidden="true"></span>' +
          '<span class="strip-name">AmpliLab</span>' +
        '</a>' +
        '<span class="strip-spacer"></span>' +
        '<button type="button" class="focus-chip" id="focus-chip" hidden title="Stop highlighting"></button>' +
        switcher +
        (REPO && info.slug ? '<a id="source-link" class="strip-link" href="' + esc(REPO + '/tree/master/' + info.slug) + '" target="_blank" rel="noopener">Source ↗</a>' : '') +
      '</div>' +
    '</header>';

  var meta =
    '<section class="meta" id="meta">' +
      '<dl>' +
        metaRow('Implementation', (P.icon ? '<img class="meta-icon" src="' + P.icon + '" alt="' + P.name + '" width="32" height="32">' : '') + '<span class="meta-title" id="variant-title">' + esc(info.title || 'No adapter loaded') + '</span>') +
        (entry && entry.method ? metaRow('Description', '<p class="meta-desc" id="variant-description">' + esc(entry.method) + '</p>') : '') +
        metaRow('Products implemented', '<span id="variant-products">' + ((info.products || []).map(productBadge).join('') || (OFF ? 'None yet' : '–')) + '</span>') +
        (versions ? metaRow('Versions', '<span class="versions" id="variant-versions">' + versions + '</span>') : '') +
      '</dl>' +
      (OFF ? '<p class="notice" id="not-connected"><b>' + P.name + ' isn\'t connected yet.</b> This page loads no SDK, has no key and sends nothing. The actions below are switched off until it is connected.</p>' : '') +
    '</section>';

  function sectionHead(num, title, extra) {
    return '<div class="section-head"><p class="eyebrow"><b>' + num + '</b>' + title + '</p>' + (extra || '') + '</div>';
  }

  var wiring =
    '<section class="panel" id="wiring">' +
      sectionHead('04', 'How this page is wired') +
      '<details open id="wiring-head"><summary>&lt;head&gt; as served</summary><pre id="head-source">loading…</pre></details>' +
      '<details id="wiring-runtime"><summary>Scripts in the page right now (incl. ones the SDKs injected)</summary><pre id="runtime-scripts"></pre></details>' +
      '<details id="wiring-init"' + pAttr(pretty(info.initOptions || '')) + '><summary>Init options</summary><pre id="init-options">' + markup(pretty(info.initOptions || '(none)')) + '</pre></details>' +
      (info.sources || []).map(function (f, i) {
        return '<details id="wiring-source-' + i + '" data-src="' + esc(f) + '"><summary>Source: ' + esc(info.slug + '/' + f) + '</summary><pre>loading…</pre></details>';
      }).join('') +
      (info.remoteConfigUrl ? '<details id="wiring-remote"><summary>Remote config (fetched live)</summary><div class="small"><code>' + esc(info.remoteConfigUrl) + '</code></div><pre id="remote-config">loading…</pre></details>' : '') +
      ((info.caveats || []).length ? '<details open id="wiring-caveats"' + pAttr(info.caveats.join('\n')) + '><summary>Caveats</summary><ul>' + info.caveats.map(function (c) { return '<li' + pAttr(c) + '>' + markup(c) + '</li>'; }).join('') + '</ul></details>' : '') +
    '</section>';

  // Actions: one card per action. Add new actions as more .action cards in #actions-grid.
  var actions =
    '<section class="panel" id="actions">' +
      sectionHead('01', 'Actions') +
      '<div class="actions-grid" id="actions-grid">' +
        '<div class="action" id="action-track">' +
          '<div class="action-text"><h3>Track event</h3><p>' + P.track + '</p></div>' +
          '<div class="action-controls"><button class="btn btn-primary" id="btn-track-event"' + offAttr + '>Track event</button></div>' +
        '</div>' +
        '<div class="action" id="action-identify">' +
          '<div class="action-text"><h3>Identify call</h3><p>' + P.identify + '</p></div>' +
          '<form class="action-controls" id="identify-form" autocomplete="off">' +
            '<label class="visually-hidden" for="identify-input">Identify input</label>' +
            '<input id="identify-input" name="identify" placeholder="e.g. plan=growth, role=pm">' +
            '<button class="btn btn-primary" id="btn-identify" type="submit"' + offAttr + '>Identify call</button>' +
          '</form>' +
        '</div>' +
        '<div class="action" id="action-login">' +
          '<div class="action-text"><h3>Log in</h3><p>' + P.login + '</p></div>' +
          '<form class="action-controls" id="login-form" autocomplete="off">' +
            '<label class="visually-hidden" for="login-input">User ID</label>' +
            '<input id="login-input" name="userId" placeholder="e.g. lab-user-001" minlength="5" required>' +
            '<button class="btn btn-primary" id="btn-login" type="submit"' + offAttr + '>Log in</button>' +
          '</form>' +
        '</div>' +
        '<div class="action" id="action-logout">' +
          '<div class="action-text"><h3>Log out</h3><p>' + P.logout + '</p></div>' +
          '<div class="action-controls"><button class="btn btn-primary" id="btn-logout"' + offAttr + '>Log out</button></div>' +
        '</div>' +
        (P.amplitudeOnlyActions ? // the rest are Amplitude features
        // Gives Guides & Surveys a user property straight into the engagement runtime (session only, no event),
        // e.g. for a survey's Pre-fill key. The Identify call card above is the analytics-SDK way.
        '<div class="action" id="action-prop-engagement">' +
          '<div class="action-text"><h3>User property via Engagement SDK</h3><p>Calls <code>engagement._setUserProperties()</code>: the properties exist for this session in Guides &amp; Surveys only.</p></div>' +
          '<form class="action-controls" id="prop-engagement-form" autocomplete="off">' +
            '<label class="visually-hidden" for="prop-engagement-input">User properties input</label>' +
            '<input id="prop-engagement-input" name="properties" placeholder="e.g. prefilled_name=value">' +
            '<button class="btn btn-primary" id="btn-prop-engagement" type="submit"' + (A && A.setSessionUserProperties ? '' : ' disabled title="This variant has no Guides & Surveys runtime"') + '>Set property</button>' +
          '</form>' +
          '<p class="action-result small muted" id="prop-engagement-result"></p>' +
        '</div>' +
        // Accounts (groups): put the user in a group, then give that group properties. Group type + name are
        // shared by both cards: the property card targets the group typed in the Join group card.
        '<div class="action" id="action-group">' +
          '<div class="action-text"><h3>Join group</h3><p>Calls <code>setGroup(type, name)</code>: sends <code>$identify</code> with <code>groups</code>, so the user belongs to that group (Accounts add-on).</p></div>' +
          '<form class="action-controls" id="group-form" autocomplete="off">' +
            '<label class="visually-hidden" for="group-type-input">Group type</label>' +
            '<input id="group-type-input" name="groupType" value="company" placeholder="group type" required class="input-short">' +
            '<label class="visually-hidden" for="group-name-input">Group name</label>' +
            '<input id="group-name-input" name="groupName" placeholder="e.g. acme" required class="input-short">' +
            '<button class="btn btn-primary" id="btn-set-group" type="submit"' + (A && A.setGroup ? '' : ' disabled title="Not wired in this variant"') + '>Join group</button>' +
          '</form>' +
          '<p class="action-result small muted" id="group-result"></p>' +
        '</div>' +
        '<div class="action" id="action-group-prop">' +
          '<div class="action-text"><h3>Set group property</h3><p>Calls <code>groupIdentify()</code> for the group typed in Join group: sends <code>$groupidentify</code>. Type <code>key=value</code> pairs (comma separated).</p></div>' +
          '<form class="action-controls" id="group-prop-form" autocomplete="off">' +
            '<label class="visually-hidden" for="group-prop-input">Group properties input</label>' +
            '<input id="group-prop-input" name="groupProperties" placeholder="e.g. plan=enterprise, seats=40">' +
            '<button class="btn btn-primary" id="btn-group-identify" type="submit"' + (A && A.groupIdentify ? '' : ' disabled title="Not wired in this variant"') + '>Set group property</button>' +
          '</form>' +
          '<p class="action-result small muted" id="group-prop-result"></p>' +
        '</div>' : '') +
        (info.platform === 'statsig' ?
        '<div class="action" id="action-gate">' +
          '<div class="action-text"><h3>Check gate</h3><p>Calls <code>checkGate(name)</code> for the current user and logs an exposure. The gate then stays listed in Live state.</p></div>' +
          '<form class="action-controls" id="gate-form" autocomplete="off">' +
            '<label class="visually-hidden" for="gate-input">Gate name</label>' +
            '<input id="gate-input" name="gate" placeholder="gate name" required>' +
            '<button class="btn btn-primary" id="btn-check-gate" type="submit"' + offAttr + '>Check gate</button>' +
          '</form>' +
          '<p class="action-result small muted" id="gate-result"></p>' +
        '</div>' +
        '<div class="action" id="action-experiment">' +
          '<div class="action-text"><h3>Get experiment</h3><p>Calls <code>getExperiment(name)</code>: shows the group and values this user gets, and logs an exposure.</p></div>' +
          '<form class="action-controls" id="experiment-form" autocomplete="off">' +
            '<label class="visually-hidden" for="experiment-input">Experiment name</label>' +
            '<input id="experiment-input" name="experiment" placeholder="experiment name" required>' +
            '<button class="btn btn-primary" id="btn-get-experiment" type="submit"' + offAttr + '>Get experiment</button>' +
          '</form>' +
          '<p class="action-result small muted" id="experiment-result"></p>' +
        '</div>' : '') +
      '</div>' +
    '</section>';

  var state =
    '<section class="panel" id="state">' +
      sectionHead('02', 'Live state',
        '<span class="strip-spacer"></span>' +
        '<label class="log-toggle" id="state-storage-toggle" hidden><input type="checkbox" id="state-hide-storage"> Hide cookies &amp; storage</label>') +
      '<div class="state-cols">' +
        '<dl id="state-list"></dl>' +
        '<ul class="checks" id="checks"></ul>' +
      '</div>' +
    '</section>';

  var log =
    '<section class="panel" id="log-panel">' +
      sectionHead('03', 'Log',
        '<span class="strip-spacer"></span>' +
        (P.replayWorkers ? '<label class="log-toggle"><input type="checkbox" id="log-show-workers"> Show Session Replay Workers</label>' : '') +
        '<button class="btn btn-small btn-secondary" id="log-clear">Clear view</button>' +
        '<button class="btn btn-small btn-secondary" id="log-export">Export JSON</button>') +
      '<div class="log-cols">' +
        '<div><h3>Wire <span class="small muted">' + P.wire + '</span></h3><div id="log-wire" class="log' + (P.replayBlockClass ? ' ' + P.replayBlockClass : '') + '"></div>' +
        '</div>' +
      '</div>' +
    '</section>';

  if (!document.querySelector('link[rel="icon"]')) document.head.insertAdjacentHTML('beforeend', '<link rel="icon" href="../shared/brand/awora-mark.svg" type="image/svg+xml">');
  document.body.insertAdjacentHTML('beforeend',
    header + '<main>' + meta + actions + state + log + wiring + '</main>');

  // ---------- logs ----------
  var hiddenBefore = 0; // "Clear view" hides entries up to this time
  var openWire = {};

  // Plain-English explanation of one wire entry, shown in the "What it does" column next to it.
  // Keep each one short: the column shows at most 2 lines (longer text is cut with … and shown in full on hover).
  // Matched on host + path; add a rule here when a new kind of request shows up in the log.
  function explain(e) {
    var u; try { u = new URL(e.url); } catch (x) { u = { host: '', pathname: e.url, searchParams: { get: function () { return null; } } }; }
    var h = u.host, path = u.pathname, evs = eventsOf(e), why;
    if (P === PLATFORMS.statsig) why = explainStatsig(h, path, evs);
    else if (/^api2?\.(eu\.)?amplitude\.com$/.test(h) && /\/(2\/httpapi|batch)$/.test(path)) {
      var n = evs.length, names = evs.map(function (ev) { return ev.event_type; });
      var gs = names.filter(function (x) { return /^\[Guides-Surveys\]/.test(x); }).length;
      why = 'Analytics: uploads ' + n + ' event' + (n === 1 ? '' : 's') + '.' +
        (names.indexOf('$identify') !== -1 ? ' $identify sets user properties' + (evs.some(function (ev) { return ev.event_type === '$identify' && ev.groups; }) ? ' and puts the user in a group (setGroup).' : '.') : '') +
        (names.indexOf('$groupidentify') !== -1 ? ' $groupidentify sets group properties.' : '') +
        (names.indexOf('session_start') !== -1 ? ' session_start opens a session.' : '') +
        (gs ? ' Guides & Surveys events ride along with yours.' : '');
    }
    else if (/^sr-client-cfg\./.test(h)) why = 'Remote config: settings from Amplitude that can override init options. Each SDK part fetches it.';
    else if (/^api-sr\./.test(h)) why = 'Session Replay: uploads the next chunk of the recording, from a background worker.';
    else if (/^gs\./.test(h) && /\/config$/.test(path)) why = 'Guides & Surveys: loads the project setup (themes, languages, behaviour).';
    else if (/^gs\./.test(h) && /\/resource_center$/.test(path)) why = 'Guides & Surveys: loads the Resource Center (in-app help widget), if set up.';
    else if (/^gs\./.test(h) && /\/decide$/.test(path)) why = 'Guides & Surveys: asks which guides or surveys this user qualifies for right now.';
    else if (/^gs\./.test(h) && /\/state$/.test(path)) why = 'Guides & Surveys: loads what this user already saw or dismissed, so nothing repeats.';
    else if (/^gs\./.test(h)) why = 'Guides & Surveys: API call (' + path + ').';
    else if (/^api\.lab\./.test(h) && /\/vardata$/.test(path)) why = 'Feature Experiment: asks which variant of each flag this user gets.';
    else if (/^flag\.lab\./.test(h)) why = 'Experiment: downloads flag definitions so variants are decided in the browser.';
    else if (/^diagnostics\./.test(h)) why = 'SDK diagnostics: sampled health data about the SDK itself, not your analytics.';
    else if (/^cdn\./.test(h)) why = 'Downloads an Amplitude script or asset from the CDN.';
    else why = 'Request to Amplitude (no explanation yet for ' + h + path + ').';
    if (e.status === 0) why += ' Failed: no response.';
    else if (e.status >= 400) why += ' Failed with HTTP ' + e.status + '.';
    return why;
  }

  function explainStatsig(h, path, evs) {
    if (/\/initialize$/.test(path)) return 'Statsig: fetches the gate and experiment values for the current user.';
    if (/\/rgstr/.test(path)) {
      var n = evs.length, has = function (s) { return evs.some(function (ev) { return ev.event_type.indexOf(s) === 0; }); };
      return 'Statsig: uploads ' + n + ' event' + (n === 1 ? '' : 's') + '.' +
        (has('statsig::session_recording') ? ' Includes a chunk of the Session Replay recording.' : '') +
        (has('auto_capture::') ? ' auto_capture:: events come from Auto Capture.' : '') +
        (evs.some(function (ev) { return /_exposure$/.test(ev.event_type); }) ? ' Exposures record which gate or experiment value the user got.' : '');
    }
    if (/exception$/.test(path)) return 'Statsig: the SDK reports an error in itself.';
    if (h === 'cloudflare-dns.com') return 'Statsig: looks up a fallback address, because a request to Statsig failed.';
    return 'Request to Statsig (no explanation yet for ' + h + path + ').';
  }

  // Request/response bodies are only marked up when they are small enough to scan cheaply (Session Replay chunks are not).
  function bodyHtml(v) { var t = pretty(v); return t.length > 200000 ? esc(t) : markup(t); }

  // "What it does" column: open by default; collapsing it is remembered across reloads and variants.
  var whyCollapsed = false;
  try { whyCollapsed = localStorage.getItem('amplilab.wireWhyCollapsed') === '1'; } catch (x) {}
  $('log-wire').classList.toggle('wl-collapsed', whyCollapsed);
  $('log-wire').addEventListener('click', function (ev) {
    if (!ev.target.closest || !ev.target.closest('#wl-toggle')) return;
    whyCollapsed = !whyCollapsed;
    try { localStorage.setItem('amplilab.wireWhyCollapsed', whyCollapsed ? '1' : '0'); } catch (x) {}
    $('log-wire').classList.toggle('wl-collapsed', whyCollapsed);
    renderWire();
    $('wl-toggle').focus();
  });

  function showWorkers() { var c = $('log-show-workers'); return !c || c.checked; }

  // Rows are rendered once per entry and then kept as live DOM nodes: new requests are inserted around them, never
  // re-rendered, so an open request keeps its scroll position (and any text selection) while the log keeps growing.
  var wireRows = {}; // seq -> { key, node }
  function wireRow(e) {
    var key = e.status + '|' + (e.request !== null); // re-render only if the entry itself changed
    var c = wireRows[e.seq];
    if (c && c.key === key) return c.node;
    var names = eventsOf(e).map(function (ev) { return ev.event_type; });
    var cls = e.ok ? 'ok' : (e.status === 0 || e.status >= 400 ? 'bad' : '');
    // A line belongs to a product if its URL or one of its event names does (not the whole payload: one upload batches every product's events).
    var why = explain(e);
    var tmp = document.createElement('div');
    tmp.innerHTML = '<details class="log-line" data-seq="' + e.seq + '"' + pAttr(e.url + '\n' + names.join('\n')) + (openWire[e.seq] ? ' open' : '') + '><summary>' +
      '<span class="wl-req"><span class="muted">' + time(e.t) + '</span> <b>' + esc(e.method) + '</b> ' + markup(pathOf(e.url)) +
      ' <span class="' + cls + '">' + (e.status || 'ERR') + '</span>' +
      (e.transport !== 'fetch' ? ' <span class="muted">' + esc(e.transport) + '</span>' : '') +
      (names.length ? ' <span class="evs">[' + markup(names.join(', ')) + ']</span>' : '') + '</span>' +
      '<span class="wl-why" title="' + esc(why) + '"><span class="wl-why-text">' + markup(why) + '</span></span>' +
      '</summary><div class="wl-body">' +
      '<div class="small muted">' + markup(e.url) + '</div>' +
      (e.request != null && e.request !== '' ? '<div class="small">request' + (/gzip|encoded/.test(e.requestEncoding || '') ? ' (' + e.requestEncoding + ', decoded)' : '') + '</div><pre>' + bodyHtml(e.request) + '</pre>' : '') +
      '<div class="small">response</div><pre>' + bodyHtml(e.response) + '</pre>' +
      '</div></details>';
    var node = tmp.firstChild;
    if (c && c.node.parentNode) c.node.parentNode.replaceChild(node, c.node);
    wireRows[e.seq] = { key: key, node: node };
    return node;
  }

  var wireHead = document.createElement('div');
  wireHead.className = 'wl-head';
  var wireEmpty = document.createElement('div');
  wireEmpty.className = 'wl-empty';
  wireEmpty.textContent = OFF ? 'No requests: ' + P.name + ' isn\'t connected yet.' : 'No requests yet.';

  function renderWire() {
    var list = early.entries().filter(function (e) { return e.status !== null && e.t >= hiddenBefore && (showWorkers() || !/\(worker\)/.test(e.transport)); });
    var box = $('log-wire');
    // Oldest at top, newest at bottom: follow new entries only if already at the bottom and no request is open (you're reading it).
    var follow = box.scrollHeight - box.scrollTop - box.clientHeight < 24 && !box.querySelector('details[open]');
    wireHead.innerHTML = '<span class="wl-req">Request</span>' +
      '<span class="wl-why">' +
      '<button type="button" class="wl-toggle" id="wl-toggle" aria-controls="log-wire" aria-expanded="' + !whyCollapsed + '" title="' + (whyCollapsed ? 'Show what each request does' : 'Hide the explanations') + '">' + (whyCollapsed ? '‹' : '›') + '</button>' +
      '<span class="wl-why-label">What it does</span></span>';
    var want = [wireHead].concat(list.length ? list.map(wireRow) : [wireEmpty]);
    // Reconcile in place: drop what's no longer shown, insert what's missing, leave everything else untouched (moving a node would reset its scroll).
    var keep = new Set(want);
    Array.prototype.slice.call(box.childNodes).forEach(function (n) { if (!keep.has(n)) box.removeChild(n); });
    var cur = box.firstChild;
    want.forEach(function (n) {
      if (n === cur) cur = cur.nextSibling;
      else box.insertBefore(n, cur);
    });
    if (follow) box.scrollTop = box.scrollHeight;
  }
  if ($('log-show-workers')) $('log-show-workers').addEventListener('change', renderWire);
  $('log-wire').addEventListener('toggle', function (ev) {
    var s = ev.target.getAttribute && ev.target.getAttribute('data-seq');
    if (s) openWire[s] = ev.target.open;
  }, true);

  // ---------- state + self-checks ----------
  var readyAt = null, readyError = null; // readyAt = ms since navigation start
  // Storage rows (cookies, localStorage) are always folded into <details>; which ones are expanded is kept across
  // re-renders (the list is rebuilt every 2 s), keyed by row label. "Hide cookies & storage" removes those rows
  // altogether. The checkbox state is remembered.
  var hideStorage = false, openStorage = {};
  try { hideStorage = localStorage.getItem('amplilab.hideStorageDetails') === '1'; } catch (x) {}
  $('state-hide-storage').checked = hideStorage;
  $('state-hide-storage').addEventListener('change', function () {
    hideStorage = this.checked;
    try { localStorage.setItem('amplilab.hideStorageDetails', hideStorage ? '1' : '0'); } catch (x) {}
    renderState();
  });
  $('state-list').addEventListener('toggle', function (ev) {
    var l = ev.target.getAttribute && ev.target.getAttribute('data-label');
    if (l) openStorage[l] = ev.target.open;
  }, true);
  function stateValue(r) {
    if (!r.storage || !r.summary) return markup(r.value); // no summary = nothing to fold (e.g. 'not set')
    return '<details class="state-fold" data-label="' + esc(r.label) + '"' + (openStorage[r.label] ? ' open' : '') + '><summary>' + markup(r.summary) + '</summary>' + markup(r.value) + '</details>';
  }
  var statusRows = [];
  var okSeenAt = {}; // legacy ok rows: when lab.js first saw each one ok

  function sinceNav(epochMs) { return Math.round(epochMs - performance.timeOrigin); }

  function renderState() {
    var ids = {};
    try { ids = A && A.ready && readyAt !== null ? A.ids() || {} : {}; } catch (e) { ids = {}; }

    // ----- left: state, grouped -----
    var rows = [
      { group: 'sdk', label: 'Loaded from', value: SDK.source || '–' },
      { group: 'sdk', label: P.ids.device, value: ids.deviceId || '–', id: 'd-device' },
      { group: 'sdk', label: P.ids.session, value: ids.sessionId || '–', id: 'd-session' },
      { group: 'sdk', label: P.ids.user, value: ids.userId || '(none)', id: 'd-user' }
    ];
    rows.splice.apply(rows, [1, 0].concat(statusRows.filter(function (r) { return r.group === 'sdk' && r.top; })));
    rows = rows.concat(statusRows.filter(function (r) { return !(r.group === 'sdk' && r.top); })).filter(function (r) { return !r.checkOnly; });
    var hasStorage = rows.some(function (r) { return r.storage; });
    if (hideStorage) rows = rows.filter(function (r) { return !r.storage; });
    var order = [], byGroup = {};
    rows.forEach(function (r) {
      var g = r.group || 'Other';
      if (!byGroup[g]) { byGroup[g] = []; order.push(g); }
      byGroup[g].push(r);
    });
    $('state-list').innerHTML = order.map(function (g) {
      var title = g === 'sdk' ? SDK.name : g;
      return '<dt class="state-group"' + pAttr(title) + '>' + markup(title) + '</dt>' + byGroup[g].map(function (r) {
        var p = pAttr(r.label + '\n' + r.value);
        return '<dt' + p + '>' + markup(r.label) + '</dt><dd' + p + (r.id ? ' id="' + r.id + '"' : '') + (r.ok === false ? ' class="bad"' : '') + '>' + stateValue(r) + '</dd>';
      }).join('');
    }).join('');
    $('state-storage-toggle').hidden = !hasStorage;

    // ----- right: timeline, in order of appearance -----
    var all = early.entries().filter(function (e) { return e.status !== null; });
    var ups = all.filter(function (e) { return e.method === 'POST' && eventsOf(e).length; });
    var firstOk = ups.filter(function (e) { return e.ok; })[0];
    var steps = [];
    if (!A) steps.push({ label: 'Lab adapter (window.LabAdapter) missing', at: null, state: 'failed' });
    steps.push({ order: 50, label: SDK.name + ' initialised (' + P.ids.device + ' and ' + P.ids.session + ' set)', at: readyError ? null : readyAt, state: readyError ? 'failed' : readyAt !== null ? 'done' : 'pending', note: readyError ? 'init failed: ' + readyError : null });
    steps.push(firstOk
      ? { order: 90, label: 'First event upload accepted by ' + P.name, at: sinceNav(firstOk.tDone || firstOk.t), state: 'done', note: eventsOf(firstOk).map(function (ev) { return ev.event_type; }).join(', ') }
      : { order: 90, label: 'First event upload accepted by ' + P.name, at: null, state: 'pending' });
    all.filter(function (e) { return e.status === 0 || e.status >= 400; }).forEach(function (e) {
      steps.push({ label: 'Request failed (' + (e.status || 'network error') + ')', at: sinceNav(e.tDone || e.t), state: 'failed', note: e.method + ' ' + pathOf(e.url) });
    });
    try { if (A && A.timeline) steps = steps.concat((A.timeline() || []).map(function (s, i) { if (s.order === undefined) s.order = 100 + i; return s; })); } catch (err) { steps.push({ label: 'timeline() failed', at: null, state: 'failed', note: String(err) }); }
    statusRows.forEach(function (r) {
      if (typeof r.ok !== 'boolean') return;
      if (r.ok && okSeenAt[r.label] === undefined) okSeenAt[r.label] = Math.round(performance.now());
      steps.push({ label: r.label, at: r.ok ? okSeenAt[r.label] : null, state: r.ok ? 'done' : 'pending', note: r.value + (r.ok ? ' (time = when the page noticed)' : '') });
    });
    var timed = steps.filter(function (s) { return s.state !== 'pending'; }).sort(function (a, b) { return (a.at === null ? Infinity : a.at) - (b.at === null ? Infinity : b.at); });
    var waiting = steps.filter(function (s) { return s.state === 'pending'; }).sort(function (a, b) { return (a.order || 999) - (b.order || 999); });
    var nFailed = all.filter(function (e) { return e.status === 0 || e.status >= 400; }).length;
    $('checks').innerHTML = timed.concat(waiting).map(function (s) {
      var ok = s.state === 'done';
      var when = s.state === 'pending' ? 'waiting' : s.at === null ? '' : s.at < 0 ? 'earlier' : s.at + ' ms';
      var text = s.label + (s.note ? '\n' + s.note : '');
      return '<li class="' + (ok ? 'ok' : 'bad') + '"' + pAttr(text) + '><span class="check-mark" aria-hidden="true">' + (ok ? '✓' : s.state === 'failed' ? '✗' : '…') + '</span>' +
        '<span class="tl-time">' + esc(when) + '</span>' +
        '<span class="tl-text">' + markup(s.label) + (s.note ? '<span class="tl-note">' + markup(s.note) + '</span>' : '') + '</span></li>';
    }).join('') +
      '<li class="tl-foot">' + ups.filter(function (e) { return e.ok; }).length + '/' + ups.length + ' event uploads accepted | ' + (nFailed ? nFailed + ' failed request(s) to ' + P.name : 'no failed requests to ' + P.name) + ' | times are ms after navigation start</li>';
  }


  function refreshStatus() {
    if (!A || OFF || !A.status) return;
    when(A.status()).then(function (rows) { statusRows = rows || []; renderState(); }, function (err) { statusRows = [{ label: 'status()', value: String(err), ok: false }]; renderState(); });
  }

  document.addEventListener('lab:status', refreshStatus);

  function refreshAll() { renderWire(); renderState(); }
  var pending = false;
  document.addEventListener('lab:net', function () {
    if (pending) return; pending = true;
    setTimeout(function () { pending = false; refreshAll(); }, 50);
  });

  // ---------- actions ----------
  function call(action, name, detail, fn) {
    if (!A || OFF) return Promise.resolve();
    try {
      return when(fn()).catch(function () {});
    } catch (err) { return Promise.resolve(); }
  }
  function track(name, props) { return call('track', name, props, function () { return A.track(name, props); }); }

  function on(id, fn) { var el = $(id); if (el) el.addEventListener('click', fn); }

  $('variant-switcher').addEventListener('change', function () { location.href = '../' + this.value + '/'; });

  on('btn-track-event', function () { track('Lab Simple Event', {}); });

  // "plan=growth, role=pm" -> { plan: 'growth', role: 'pm' }; anything without "=" -> { lab_input: text }.
  // Values that look like numbers or booleans are sent as such.
  function parseProps(text) {
    var out = {}, loose = [];
    text.split(',').forEach(function (part) {
      part = part.trim(); if (!part) return;
      var i = part.indexOf('=');
      if (i > 0) out[part.slice(0, i).trim()] = typed(part.slice(i + 1).trim());
      else loose.push(part);
    });
    if (loose.length) out.lab_input = loose.join(', ');
    return out;
  }
  function typed(v) {
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (v !== '' && !isNaN(Number(v))) return Number(v);
    return v;
  }

  $('identify-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var text = ($('identify-input').value || '').trim();
    var ops = { set: text ? parseProps(text) : {}, add: { lab_identify_count: 1 } };
    call('identify', '', ops, function () { return A.identify(ops); }).then(renderState);
  });

  // Log in: user ID first, so Signed In already carries it. Log out: Signed Out is sent (with the old IDs) before reset().
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var id = ($('login-input').value || '').trim();
    if (id.length < 5) { $('login-input').focus(); return; } // Amplitude rejects IDs shorter than 5 characters (minIdLength)
    call('setUserId', '', id, function () { return A.setUserId(id); })
      .then(function () { return track('Signed In', {}); }).then(renderState);
  });
  on('btn-logout', function () {
    track('Signed Out', {})
      .then(function () { return call('reset', '', null, function () { return A.reset(); }); })
      .then(function () { renderState(); refreshStatus(); });
  });

  if (P.amplitudeOnlyActions) $('prop-engagement-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var text = ($('prop-engagement-input').value || '').trim();
    if (!text) { $('prop-engagement-input').focus(); return; }
    if (!A || !A.setSessionUserProperties) return;
    var props = parseProps(text);
    var out = $('prop-engagement-result');
    when(A.setSessionUserProperties(props)).then(function (now) {
      out.textContent = 'Set at ' + time(Date.now()) + '. engagement user_properties now: ' + JSON.stringify(now == null ? props : now);
    }, function (err) { out.textContent = 'Failed: ' + (err && err.message || err); });
  });

  // Statsig: gate and experiment cards.
  function onRead(kind, method) {
    var form = $(kind + '-form'); if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = ($(kind + '-input').value || '').trim(), out = $(kind + '-result');
      if (!name) { $(kind + '-input').focus(); return; }
      if (!A || OFF || !A[method]) return;
      when(A[method](name)).then(function (text) { out.textContent = name + ' at ' + time(Date.now()) + ': ' + text; refreshStatus(); },
        function (err) { out.textContent = 'Failed: ' + (err && err.message || err); });
    });
  }
  onRead('gate', 'checkGate');
  onRead('experiment', 'getExperiment');

  function groupOf() {
    var type = ($('group-type-input').value || '').trim(), name = ($('group-name-input').value || '').trim();
    if (!type) { $('group-type-input').focus(); return null; }
    if (!name) { $('group-name-input').focus(); return null; }
    return { type: type, name: name };
  }
  if (P.amplitudeOnlyActions) $('group-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var g = groupOf(); if (!g || !A || !A.setGroup) return;
    var out = $('group-result');
    when(A.setGroup(g.type, g.name)).then(function () {
      out.textContent = 'Joined ' + g.type + ' = ' + g.name + ' at ' + time(Date.now()) + '.';
      renderState(); refreshStatus();
    }, function (err) { out.textContent = 'Failed: ' + (err && err.message || err); });
  });
  if (P.amplitudeOnlyActions) $('group-prop-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var text = ($('group-prop-input').value || '').trim();
    if (!text) { $('group-prop-input').focus(); return; }
    var g = groupOf(); if (!g || !A || !A.groupIdentify) return;
    var props = parseProps(text), out = $('group-prop-result');
    when(A.groupIdentify(g.type, g.name, { set: props })).then(function () {
      out.textContent = 'Set on ' + g.type + ' = ' + g.name + ' at ' + time(Date.now()) + ': ' + JSON.stringify(props);
      refreshStatus();
    }, function (err) { out.textContent = 'Failed: ' + (err && err.message || err); });
  });

  on('log-clear', function () { hiddenBefore = Date.now(); renderWire(); });
  on('log-export', function () {
    var ids = {}; try { ids = A ? A.ids() : {}; } catch (e) {}
    var dump = { exported_at: new Date().toISOString(), variant: info.slug, page: PAGE, url: location.href, ids: ids, wire: early.entries() };
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' }));
    a.download = 'amplilab-' + (info.slug || 'page') + '-' + Date.now() + '.json';
    a.click();
  });

  // ---------- wiring section ----------
  var servedHead = '';
  fetch(location.href, { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (html) {
    var m = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
    servedHead = m ? m[1] : '';
    fillPre($('head-source'), m ? m[1].replace(/^\n+|\s+$/g, '') : '(could not find <head>)');
    renderRuntimeScripts();
  }, function (err) { $('head-source').textContent = 'fetch failed: ' + err; });

  // [lab] = lab tooling, [page] = written in this page's HTML, [injected] = added at runtime by an SDK.
  function renderRuntimeScripts() {
    fillPre($('runtime-scripts'), Array.prototype.map.call(document.querySelectorAll('script[src]'), function (s) {
      var attr = s.getAttribute('src');
      var tag = s.hasAttribute('data-lab') ? '[lab]      ' : servedHead.indexOf('"' + attr + '"') !== -1 ? '[page]     ' : '[injected] ';
      return tag + s.src;
    }).join('\n'));
  }

  Array.prototype.forEach.call(document.querySelectorAll('details[data-src]'), function (d) {
    fetch(d.getAttribute('data-src'), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : 'HTTP ' + r.status; })
      .then(function (t) { fillPre(d.querySelector('pre'), t); }, function (err) { d.querySelector('pre').textContent = 'fetch failed: ' + err; });
  });

  if (info.remoteConfigUrl) {
    // Fetched with the page's original fetch path, so it also shows up in the Wire log (it's an amplitude.com request).
    fetch(info.remoteConfigUrl).then(function (r) { return r.text(); }).then(function (t) {
      try { t = JSON.stringify(JSON.parse(t), null, 2); } catch (e) {}
      fillPre($('remote-config'), t);
    }, function (err) { $('remote-config').textContent = 'fetch failed: ' + err; });
  }

  // ---------- product focus ----------
  // One product at a time. The highlight rules live in a <style> built for the focused key, so content
  // re-rendered later (log lines, state rows) is highlighted without any extra work.
  var focusStyle = document.createElement('style');
  focusStyle.id = 'focus-style';
  document.head.appendChild(focusStyle);
  function focusCss(k) {
    var p = '[data-p~="' + k + '"]';
    return 'mark.hl' + p + '{background:var(--hl-bg);color:var(--ink);box-shadow:0 0 0 2px var(--hl-bg);border-radius:3px}' +
      '.log mark.hl' + p + ',pre mark.hl' + p + '{background:var(--hl-strong);color:#fff;box-shadow:0 0 0 2px var(--hl-strong)}' +
      '.log-line' + p + '>summary>.wl-req{background:var(--hl-dark);box-shadow:inset 3px 0 0 var(--hl-line)}' +
      '.log-line' + p + '>summary>.wl-why{background:var(--hl-dark-2)}' +
      '#wiring details' + p + '>summary{color:var(--sage)}' +
      '#wiring details' + p + '>summary::after{content:"";display:inline-block;width:8px;height:8px;margin-left:8px;border-radius:999px;background:var(--sage);vertical-align:middle}' +
      '#state dt' + p + ',#state dd' + p + '{background:var(--hl-bg-soft);box-shadow:-6px 0 0 var(--hl-bg-soft),6px 0 0 var(--hl-bg-soft)}' +
      '.checks li' + p + ',#wiring li' + p + '{background:var(--hl-bg-soft);box-shadow:0 0 0 6px var(--hl-bg-soft);border-radius:4px}' +
      '.ver' + p + '{background:var(--hl-bg-soft);box-shadow:0 0 0 4px var(--hl-bg-soft);border-radius:4px}';
  }
  var focused = null;
  function setFocus(key) {
    focused = key && productKeys().indexOf(key) !== -1 && focused !== key ? key : null;
    focusStyle.textContent = focused ? focusCss(focused) : '';
    if (focused) document.body.setAttribute('data-focus', focused); else document.body.removeAttribute('data-focus');
    var name = '';
    Array.prototype.forEach.call(document.querySelectorAll('.badge-btn'), function (b) {
      var on = b.getAttribute('data-product') === focused;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) name = b.textContent;
    });
    var chip = $('focus-chip');
    chip.hidden = !focused;
    chip.textContent = focused ? 'Highlighting: ' + name + ' ✕' : '';
    // Open the collapsed wiring blocks that contain something of this product, so nothing relevant stays hidden.
    if (focused) Array.prototype.forEach.call(document.querySelectorAll('#wiring details[data-p~="' + focused + '"]'), function (d) { d.open = true; });
  }
  Array.prototype.forEach.call(document.querySelectorAll('.badge-btn'), function (b) {
    b.addEventListener('click', function () { setFocus(b.getAttribute('data-product')); });
  });
  on('focus-chip', function () { setFocus(null); });

  // ---------- boot ----------
  refreshAll();
  if (A && !OFF) {
    track('Lab Page Viewed', { page: PAGE });
    when(A.ready).then(function () {
      readyAt = Math.round(performance.now());
      renderState(); refreshStatus(); renderRuntimeScripts();
    }, function (err) { readyError = String(err); renderState(); });
  }
  setInterval(function () { renderState(); }, 2000);
  setTimeout(function () { refreshStatus(); renderRuntimeScripts(); }, 4000);
})();
