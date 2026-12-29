// Amplitude Implementation Lab: one entry per implementation variant.
// Plain data, no tracking. The landing page (index.html) renders its cards from this list.
// platform: 'statsig' for Statsig setups (their card shows only the Statsig icon); left out = Amplitude.
// status: 'live' | 'draft' (page exists and opens, but no SDK or key yet) | 'planned' (no page yet, not shown anywhere).
// Browser API keys are public by design, so they are committed.
window.LAB_REPO = 'https://github.com/FChuvilkin/amplilab';

window.LAB_REGISTRY = [
  {
    slug: 'browser-sdk',
    title: 'Browser SDK (separate scripts)',
    method: 'Analytics SDK, Session Replay plugin and Web Experiment script loaded as separate CDN script tags. Same approach as the FT site.',
    // Landing card bullets; `text` in backticks renders as code.
    bullets: [
      'Browser SDK 2, Session Replay plugin and Web Experiment script',
      'Three separate CDN script tags, same approach as the FT site'
    ],
    products: ['Analytics', 'Session Replay', 'Web Experiment'],
    build: 'none',
    apiKey: null,
    status: 'planned'
  },
  {
    slug: 'unified-script',
    title: 'Unified Script (one tag)',
    method: 'Single cdn.amplitude.com/script/<key>.js tag that bundles Analytics, Session Replay and Web Experiment.',
    // Landing card bullets; `text` in backticks renders as code.
    bullets: [
      'One script tag: `<key>.js` from cdn.amplitude.com',
      'Bundles Analytics, Session Replay and Web Experiment'
    ],
    products: ['Analytics', 'Session Replay', 'Web Experiment'],
    build: 'none',
    apiKey: null,
    status: 'planned'
  },
  {
    slug: 'unified-sdk',
    title: 'Unified SDK (npm) + Web Experiment',
    method: '@amplitude/unified from npm, bundled with esbuild, initialised with initAll(). Web Experiment loaded as a separate script.',
    // Landing card bullets; `text` in backticks renders as code.
    bullets: [
      '`@amplitude/unified` from npm, bundled with esbuild',
      '`initAll()` starts Analytics, Session Replay, Feature Experiment and Guides & Surveys',
      'Web Experiment is a separate script tag'
    ],
    products: ['Analytics', 'Session Replay', 'Feature Experiment', 'Guides & Surveys', 'Web Experiment'],
    build: 'esbuild',
    apiKey: '06556c56eb0e04dd109403f006794241',
    status: 'live'
  },
  {
    slug: 'webexp-late-sdk',
    title: 'Web Experiment + Late Browser SDK',
    method: 'Web Experiment script synchronous and first in <head>; Browser SDK 2 (CDN) added later, with a configurable delay (?sdkDelay=) via the async snippet or a plain script tag. Tests whether experiment impressions survive a late SDK.',
    // Landing card bullets; `text` in backticks renders as code.
    bullets: [
      'Browser SDK 2 from the CDN',
      'Web Experiment script loads first, synchronously',
      'The SDK is added after `?sdkDelay=` ms, via the async snippet or a plain tag'
    ],
    products: ['Web Experiment', 'Analytics'],
    build: 'none',
    apiKey: '68ce6f001a10d981283ececf21c1f05a',
    status: 'live'
  },
  {
    slug: 'two-projects-portfolio',
    title: '1 user across 2 projects + Portfolio',
    method: 'Browser SDK 2 (CDN). Page 1 sends to project 1. Page 2 sends to project 2, but first runs an identity-only instance with project 1\'s key ("project-1", sends nothing) and starts project 2 with the same device ID and user ID. One user across both projects in a Portfolio.',
    // Landing card bullets; `text` in backticks renders as code.
    bullets: [
      'Browser SDK 2 from the CDN',
      'Page 1 sends to project 1',
      'Page 2 reads project 1\'s identity first, then sends to project 2 with the same device ID and user ID'
    ],
    products: ['Analytics'],
    build: 'none',
    apiKey: '8e524f0ad5116b193fbcf5ba1fee421b', // page 1; page 2's key is in pages[]
    // Optional: one link per page on the landing card, instead of the single "Open" button.
    pages: [
      { href: '', label: 'Open page 1', apiKey: '8e524f0ad5116b193fbcf5ba1fee421b' },
      { href: 'page-2.html', label: 'Open page 2', apiKey: '77c33c06e2548b155b220f28272466f1' }
    ],
    status: 'live'
  },
  {
    slug: 'http-api',
    title: 'HTTP API + standalone Session Replay',
    method: 'No analytics SDK. Events sent with fetch() to /2/httpapi; device, session and replay IDs managed by hand; Session Replay via the standalone SDK.',
    // Landing card bullets; `text` in backticks renders as code.
    bullets: [
      'No analytics SDK: events sent with `fetch()` to `/2/httpapi`',
      'Device, session and replay IDs managed by hand',
      'Session Replay via the standalone SDK'
    ],
    products: ['Analytics (HTTP API)', 'Session Replay'],
    build: 'tbd',
    apiKey: null,
    status: 'planned'
  },
  {
    slug: 'statsig',
    platform: 'statsig',
    title: 'Statsig JS SDK Implementation',
    method: 'Statsig only, no Amplitude. The Statsig JavaScript SDK from the CDN, started by hand in <head>, with event logging, feature gates, experiments, Session Replay and Auto Capture.',
    bullets: [
      'Statsig only, no Amplitude',
      'JavaScript SDK from the CDN, started with `initializeAsync()`',
      'Events, feature gates, experiments, Session Replay and Auto Capture'
    ],
    products: ['Event logging', 'Feature Gates', 'Experiments', 'Session Replay', 'Auto Capture'],
    build: 'none',
    apiKey: 'client-hAuhTPpwa5RmM1eoszKAwT8Hk68JoKqYOGtM8HiEBTT',
    status: 'live'
  }
];
