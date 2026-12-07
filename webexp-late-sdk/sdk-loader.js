// AmpliLab, webexp-late-sdk variant: loads the Analytics SDK (Browser SDK 2, CDN build) LATE, after the
// Web Experiment script has already run. This tests what happens to experiment impressions when the SDK
// isn't on the page yet.
//
// URL switches:
//   ?sdkDelay=0 (default) | <ms> | never   when the SDK script is added to the page
//   ?sdkLoad=snippet (default) | tag       how it is added:
//     snippet: Amplitude's official async snippet (2.52.0, copied from the npm package's
//              lib/scripts/amplitude-snippet-min.js). It defines a stub window.amplitude straight away and
//              queues calls; init() is called on the stub immediately. One change from the original: the SDK
//              <script> is inserted after sdkDelay ms instead of at once, to simulate a slow load.
//     tag:     nothing Amplitude-related exists until sdkDelay ms have passed; then a plain <script> tag
//              loads the SDK, and init() is called on load. Like loading the SDK after the main content.
(function () {
  'use strict';

  var API_KEY = '68ce6f001a10d981283ececf21c1f05a';
  var SDK_VERSION = '2.52.0';
  var SDK_URL = 'https://cdn.amplitude.com/libs/analytics-browser-' + SDK_VERSION + '-min.js.gz';
  var SDK_SRI = 'sha384-/7YRo5rXmhs+28OCzzI159LYVptUrPxdMl87rAm3U7U/VTxh997P0r1/8zJ/bRBt'; // from the official snippet
  var INIT_OPTIONS = { serverZone: 'US', autocapture: false };

  var p = new URLSearchParams(location.search);
  var never = p.get('sdkDelay') === 'never';
  var delay = never ? null : Math.max(0, Number(p.get('sdkDelay')) || 0);
  var mode = p.get('sdkLoad') === 'tag' ? 'tag' : 'snippet';
  function now() { return Math.round(performance.now()); }

  // Load timeline, shown on the page by adapter.js (ms after navigation start).
  var load = window.labSdkLoad = { mode: mode, delay: never ? 'never' : delay, version: SDK_VERSION, injectedAt: null, loadedAt: null, initAt: null, error: null };

  var resolveReady, rejectReady;
  window.amplitudeReady = new Promise(function (res, rej) { resolveReady = res; rejectReady = rej; });
  window.amplitudeInitOptions = INIT_OPTIONS;

  function initDone() { load.initAt = now(); resolveReady(); }
  function failed(msg) { load.error = msg; rejectReady(msg); }

  // Adds the SDK <script> after the delay (or never). `script` is the element to add, `onload` runs after it loads.
  function insertLater(script, onload) {
    if (never) return;
    setTimeout(function () {
      var original = script.onload;
      script.onload = function () { load.loadedAt = now(); if (original) original.apply(this, arguments); if (onload) onload(); };
      script.onerror = function () { failed('SDK script failed to load (' + SDK_URL + ')'); };
      load.injectedAt = now();
      document.head.appendChild(script);
    }, delay);
  }

  if (mode === 'snippet') {
    // Official snippet, unchanged except `a.parentNode.insertBefore(c,a)` -> `insertLater(c)`.
    !function(){"use strict";!function(e,t){var r=e.amplitude||{_q:[],_iq:{}};if(r.invoked)e.console&&console.error&&console.error("Amplitude snippet has been loaded.");else{var n=function(e,t){e.prototype[t]=function(){return this._q.push({name:t,args:Array.prototype.slice.call(arguments,0)}),this}},s=function(e,t,r){return function(n){e._q.push({name:t,args:Array.prototype.slice.call(r,0),resolve:n})}},o=function(e,t,r){e[t]=function(){if(r)return{promise:new Promise(s(e,t,Array.prototype.slice.call(arguments)))};!function(e,t,r){e._q.push({name:t,args:Array.prototype.slice.call(r,0)})}(e,t,Array.prototype.slice.call(arguments))}},i=function(e){for(var t=0;t<y.length;t++)o(e,y[t],!1);for(var r=0;r<m.length;r++)o(e,m[r],!0)};r.invoked=!0;var c=t.createElement("script");c.type="text/javascript",c.integrity="sha384-/7YRo5rXmhs+28OCzzI159LYVptUrPxdMl87rAm3U7U/VTxh997P0r1/8zJ/bRBt",c.crossOrigin="anonymous",c.async=!0,c.src="https://cdn.amplitude.com/libs/analytics-browser-2.52.0-min.js.gz",c.onload=function(){e.amplitude.runQueuedFunctions||console.log("[Amplitude] Error: could not load SDK")};insertLater(c);for(var u=function(){return this._q=[],this},p=["add","append","clearAll","prepend","set","setOnce","unset","preInsert","postInsert","remove","getUserProperties"],l=0;l<p.length;l++)n(u,p[l]);r.Identify=u;for(var d=function(){return this._q=[],this},f=["getEventProperties","setProductId","setQuantity","setPrice","setRevenue","setRevenueType","setReceipt","setReceiptSig","setCurrency","setEventProperties"],v=0;v<f.length;v++)n(d,f[v]);r.Revenue=d;var y=["getDeviceId","setDeviceId","getSessionId","setSessionId","getUserId","setUserId","setOptOut","setTransport","reset","extendSession"],m=["init","add","remove","track","logEvent","identify","groupIdentify","setGroup","revenue","flush"];i(r),r.createInstance=function(e){return r._iq[e]={_q:[]},i(r._iq[e]),r._iq[e]},e.amplitude=r}}(window,document)}();

    // Called on the stub right away, as a site would; it runs when the real SDK arrives.
    window.amplitude.init(API_KEY, INIT_OPTIONS).promise.then(initDone, function (e) { failed(String(e)); });
  } else {
    var s = document.createElement('script');
    s.src = SDK_URL;
    s.integrity = SDK_SRI;
    s.crossOrigin = 'anonymous';
    s.async = true;
    insertLater(s, function () {
      if (!window.amplitude || !window.amplitude.init) return failed('SDK loaded but window.amplitude.init is missing');
      window.amplitude.init(API_KEY, INIT_OPTIONS).promise.then(initDone, function (e) { failed(String(e)); });
    });
  }
})();
