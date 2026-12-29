// AmpliLab adapter for the Statsig setup. Contract: see the top of shared/lab.js.
// Not connected yet (connected: false): lab.js shows a notice, disables the actions and calls nothing here.
// To connect: add the SDK to <head> in both pages, implement ready / track / identify / setUserId / reset / flush /
// ids / status below, remove `connected: false`, and make shared/lab-early.js record requests to Statsig's hosts.
(function () {
  'use strict';
  window.LabAdapter = {
    info: {
      slug: 'statsig',
      platform: 'statsig',
      connected: false,
      title: 'Statsig implementation',
      products: [],
      apiKey: null,
      sdk: { name: 'Statsig SDK', source: 'not connected yet' },
      sources: ['adapter.js']
    }
  };
})();
