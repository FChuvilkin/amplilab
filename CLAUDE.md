# CLAUDE.md

## What this is
AmpliLab: an Amplitude Implementation Lab. The same simple page, wired to Amplitude in different ways ("variants"), each sending to its own Amplitude project. Purpose: test, compare and debug Amplitude implementations (Analytics, Session Replay, Web Experiment, Feature Experiment, Guides & Surveys). It also holds Statsig setups (Statsig only, no Amplitude on the page). Not a real product. Public on GitHub, hosted on GitHub Pages.

## Layout
- `index.html` — landing page. Deliberately NO tracking of any kind. Renders one card per variant from `registry.js`.
- `registry.js` — the single list of variants: slug, title, method, products, build, apiKey, platform (`statsig`, or left out for Amplitude), status (`live` | `draft` = page without SDK or key | `planned`). Adding a variant = one entry here + one folder.
- `shared/` — the page itself, identical for every variant. `lab-early.js` (network tap on `*.amplitude.com` and Statsig's hosts; load FIRST in `<head>`), `lab.js` (renders the whole page into `<body>`, runs the actions, log and self-checks; the adapter contract is documented at its top), `lab.css`, `brand/` (Awora logo + fonts, self-hosted), `lab-sample.csv` (currently unused).
- `<slug>/` — one folder per variant, e.g. `unified-sdk/`. Contains `index.html` and `page-2.html` whose `<head>` holds ONLY that variant's Amplitude wiring plus the lab scripts (marked `data-lab`), and an `adapter.js` that defines `window.LabAdapter` (maps the lab's actions onto the SDK). Variants that need npm have `package.json`, `src/`, and a committed `dist/` bundle.
- Page copy, buttons, element ids, event names and properties live only in `shared/lab.js`. Never put page content in a variant folder.
- `HANDOVER.md` — current state, decisions and next steps. Keep it updated when finishing a piece of work.

## Rules
- Plain HTML, CSS and vanilla JS. No frameworks. A build step is allowed ONLY when Amplitude ships a product npm-only (e.g. `@amplitude/unified`); then use esbuild, commit `dist/`, and document the rebuild command in the folder.
- Each variant sends to its own Amplitude project; never reuse an API key across variants. Browser API keys are public by design and are committed.
- Every variant must stay visually and functionally identical to the others (same copy, same buttons, same event names and properties), so that only the Amplitude wiring differs.
- Every interactive element gets a stable `id` so Web Experiment's visual editor can target it.
- Each variant page shows its own SDK state (device_id, session_id, replay status, experiment status) and an on-page log of what it tracked. These are debugging pages; make the wiring visible, not hidden.
- Do not add tests, linters or CI unless explicitly asked.

## Answering questions about Amplitude
Same approach as the AmpliDoc repo, without the email draft.
- Base answers on Amplitude's documentation first (`amplitude.com/docs`, via web search limited to that site or by fetching the page). The docs are the authority; if another source disagrees, say so and the docs win. Then, if needed: Amplitude community (`community.amplitude.com`), Amplitude's public SDK source code on GitHub, and what this lab has observed.
- **Inline citations:** every factual statement and every number (defaults, limits, versions, cookie names, timings) gets its source right next to it, e.g. "Web Experiment buffers impressions while consent is pending ([docs](https://amplitude.com/docs/web-experiment/cookies-and-consent-management))".
- Mark what isn't from the docs: lab observations as "(observed in AmpliLab, `<variant>`, `<date>`)", source code as "([source](<GitHub link>))", and anything reasoned out as **inferred**. Never present an inference as documented.
- End with a **Sources** list (all links used) and a one-line **Confidence**: docs confirm / rests on lab observation / rests on community or source code / inferred.
- If no source answers it, say so plainly and don't guess.

## Statsig setups and questions
- For every Statsig question or implementation, look in Statsig's official docs first: https://docs.statsig.com/welcome. Same citation, Sources and Confidence rules as for Amplitude above.
- A Statsig setup contains only Statsig: no Amplitude SDK, copy or product icons. Its landing card shows only the Statsig icon (`shared/brand/statsig.svg`), not the Amplitude product tiles, not even greyed out.
- Copy that differs per platform lives in `PLATFORMS` in `shared/lab.js`.

## Run locally
`python3 -m http.server 8000` from the repo root, then open `http://localhost:8000/`. Use the server, not `file://` (SDK cookies/storage).

## Hosting
GitHub Pages from the `master` branch root. Variant URLs are `https://<user>.github.io/<repo>/<slug>/`.
