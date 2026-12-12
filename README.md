<div align="center">

<img src="icons/favicon.svg" width="72" height="72" alt="GlobeHunt icon" />

# GlobeHunt

**A local-first country-guessing game on an interactive 3D globe.**

Spin the world, follow the heat, and find the mystery country.
No accounts. No tracking. No personal data. No network required after the first load.

[**Play GlobeHunt →**](https://globehunt-game.pages.dev/)

[![MIT License](docs/badges/license-mit.svg)](LICENSE)
[![Latest release](docs/badges/release-1.2.5.svg)](CHANGELOG.md)
[![PWA](docs/badges/pwa-offline-ready.svg)](#offline-and-pwa)
[![No tracking](docs/badges/tracking-none.svg)](#privacy)

</div>

![GlobeHunt gameplay on desktop](docs/screenshots/desktop-light.jpg)

## Overview

GlobeHunt is a geography puzzle inspired by the daily country-guessing genre. A hidden country is chosen, and every guess is scored by the shortest border-to-border distance to it. The closer you are, the hotter the country glows on the globe.

It is a static site built with vanilla HTML, CSS and JavaScript. The entire game — map geometry, the 197 × 197 distance matrix, settings and statistics — lives in the repository or in your browser. There is no backend, no analytics, no external font, no third-party runtime request, and no runtime API call.

## Play

| Platform | Link |
| --- | --- |
| **Cloudflare Pages** | **https://globehunt-game.pages.dev** |
| Local server | `npm start` → http://127.0.0.1:4173 |

You can also open `index.html` directly from disk. The local server is only needed for the full installable/offline PWA experience.

No install or build step is required to play.

## How to play

1. **Type a full country name** and press <kbd>Enter</kbd>. Guessing is typing-only — clicking the globe never submits a country.
2. **Read the heat.** Deep red means the country shares a border or is very close. Pale cream means it is on the other side of the world. The border-to-border distance is listed in the clue panel.
3. **Close the gap.** Spin the globe, inspect the neighbours of your hottest guess, and keep going. There is no guess limit. Click any coloured country you have already guessed — or its row in the clue list — to bring up its details and highlight its border again.

### Hints

Hints unlock as your guess count grows and are optional:

| Hint | Unlocks after |
| --- | --- |
| Continent | 3 guesses |
| Region | 6 guesses |
| Number of land borders | 8 guesses |
| First letter | 10 guesses |

Used hints are counted in the shared result, so a hint-assisted solve is still transparent.

### Spelling assist

If a typed name is an unmistakably close misspelling, the first <kbd>Enter</kbd> shows a non-clickable **“Did you mean…?”** confirmation. Press <kbd>Enter</kbd> again to accept it, or <kbd>Esc</kbd> to keep editing. There are no live suggestions and no partial-name guessing.

### Modes

- **Practice** — unlimited rounds, with optional continent filters.
- **Daily** — the same deterministic country for everyone on a given local date, with a countdown to the next challenge, a streak and a guess distribution.

### Controls

| Action | Input |
| --- | --- |
| Spin the globe | Drag |
| Zoom | Scroll, pinch, or the zoom buttons |
| Guess | Type a country, then <kbd>Enter</kbd> |
| Inspect a guess | Click it on the globe |
| Fly to and inspect a guess | Click it in the clue list |
| Focus the search box | <kbd>/</kbd> |
| Open help | <kbd>?</kbd> |
| Close a dialog / cancel spelling assist | <kbd>Esc</kbd> |

## Features

- **197 playable countries** — 193 UN member states plus Vatican City, Palestine, Kosovo and Taiwan.
- **Border-based distances** — a precomputed 197 × 197 matrix using the shortest sampled surface path between country borders.
- **Continuous heat map** — country fills, clue rows, arcs and the legend share one smooth proximity palette instead of hard bands.
- **Hover without spoilers** — hovering highlights only the country border; it never reveals a name, distance or guess state.
- **Guess inspector** — click any country you have already guessed for a compact card with its flag, heat, distance, region and area, plus a stronger border highlight. Clicking a clue row flies there and opens the same card on arrival. Unguessed countries stay border-only.
- **Two-step spelling confirmation** — forgiving of typos without turning the game into autocomplete.
- **Daily challenge** — deterministic answer, local-date handling, streaks, guess distribution and a next-challenge countdown.
- **Progressive hints** — continent, region, border count and first letter.
- **Shareable results** — a compact emoji summary that includes the guess count and the number of hints used.
- **Themes and units** — light (default), dark or auto; kilometres or miles; colour-blind-friendly heat palette.
- **Flags everywhere** — a self-hosted Twemoji flag font keeps country flags visible on Windows and Linux without a third-party request.
- **Comfort settings** — auto-focus, solution arcs, idle spin and synthesized sound effects.
- **Offline PWA** — installable, precached app shell, and a status indicator that only reports offline readiness after the worker controls the page.
- **Responsive and keyboard-friendly** — a single-screen desktop layout with an internally scrolling clue list, a compact phone menu and bottom-sheet dialogs, reduced-motion support and focus-visible states.
- **Light on the device** — the lighter mesh is used at low zoom as well as while the globe moves, motion frames render at a lower internal resolution, and the event-driven loop stops when idle or offscreen.

## Screenshots

| Dark theme | Mobile |
| --- | --- |
| ![GlobeHunt dark theme](docs/screenshots/desktop-dark.jpg) | ![GlobeHunt on mobile](docs/screenshots/mobile-light.jpg) |

## How it works

### Globe

The globe is drawn on a 2D canvas using D3’s orthographic projection and geo path generator. Country shapes are rendered from Natural Earth geometry at two levels of detail: a full mesh once you zoom in, and a lighter mesh at low zoom or while dragging, zooming or idle-spinning. Motion frames render at a lower internal resolution and restore full detail when the globe settles. A separate off-screen canvas handles pointer picking at CSS resolution, and hover is confirmed against the full geometry, so a border highlight always belongs to the country under the cursor. Hover and inspected-guess rings are painted on their own overlay, which means exploring the map never redraws the base layer. A tap is only treated as a click when the pointer barely moves, so dragging and pinching never open the inspector. Drag inertia, wheel/pinch zoom, fly-to animations, solution arcs and confetti are all handled locally.

### Distances

Country geometry comes from **Natural Earth 1:50m Admin 0** countries and map units. For every pair of playable countries, the build computes the shortest border-to-border distance along the Earth’s surface and stores it in a 197 × 197 matrix.

- Shared land borders are `0 km`.
- A **1.25 km tolerance** absorbs small geometry gaps.
- Remote territories such as Greenland, Puerto Rico, Hong Kong and Svalbard are drawn as grey context shapes and excluded from gameplay.
- France means metropolitan France; the United States includes Alaska and Hawaii; the United Kingdom includes its constituent countries.

All distance lookups happen against the bundled matrix. There is no geocoding or map service involved.

### Offline and PWA

`sw.js` precaches the app shell, the local D3 build, the generated dataset and the icons. Navigations use a network-first strategy with a cached root-shell fallback; static assets are cache-first. The worker rejects redirected responses when storing the shell, which keeps offline reloads working on hosts that redirect `/index.html` to `/`.

After changing any cached file, bump `VERSION` in `sw.js` so returning visitors receive the new shell.

## Tech stack

| Layer | Choice |
| --- | --- |
| UI | Semantic HTML, modern CSS, vanilla JavaScript |
| Globe | Canvas 2D + D3 v7.9.0 (bundled locally) |
| Data | Natural Earth 1:50m, precomputed distance matrix |
| Storage | `localStorage` under the `globehunt:v1:` prefix |
| Audio | Web Audio API, synthesized at runtime |
| Offline | Service worker + Cache API |
| Tooling | Node.js only; no runtime dependencies or bundler |

## Project structure

```text
index.html                  Markup, icon sprite and dialogs
404.html                    Static not-found page for unknown paths
PRIVACY.md                  Local data inventory and privacy contract
_headers                    CSP, referrer and permissions headers for static hosts
styles.css                  Theme tokens, layout and components
js/core.js                  Data access, storage, stats, dates, search, heat scale
js/globe.js                 Canvas globe, picking, interactions, confetti
js/ui.js                    Dialogs, rendering, stats, sharing
js/game.js                  Rounds, daily/practice flow, events, PWA hooks
data/globe-data.js          Generated country geometry and distance matrix
data/build-report.json      Build summary and validation output
data/source/                Natural Earth source GeoJSON
vendor/d3.v7.min.js         Local D3 v7.9.0 build
tools/build-data.mjs        Reproducible data pipeline
tools/build-site.mjs        Clean runtime-only bundle builder (dist/)
tools/test-data.mjs         Dataset validation
tools/test-daily.mjs        Daily date, streak and rollover validation
tools/test-globe.mjs        Globe motion-cancellation regressions
tools/test-sw.mjs           Service-worker cache-scope regressions
tools/privacy-scan.mjs      Source and build privacy/PII scanner
tools/test-privacy.mjs      Privacy and PII regressions
tools/test-static.mjs       Release, theme-colour and documentation consistency
tools/make-icons.py         Icon and social-card generator (Pillow)
server.mjs                  Zero-dependency local static server
manifest.webmanifest        PWA manifest
sw.js                       Offline service worker
icons/                      App icons, favicon and social card
fonts/                      Self-hosted Twemoji country-flag font
docs/badges/                Self-hosted README badges
docs/screenshots/           README screenshots
```

## Development

### Requirements

- **Node.js 18+** for the local server and build tools.
- **Python 3 + Pillow** only if you want to regenerate the icons.
- A modern evergreen browser for the game.

### Setup

```bash
git clone <repository-url>
cd globehunt
npm start
# http://127.0.0.1:4173
```

There are no dependencies to install.

Local Wrangler and environment caches can contain account metadata or tokens.
`.wrangler/`, `.env*`, `.dev.vars*`, `.npmrc`, `.netrc`, key files and logs are
ignored. Keep them out of commits, and delete `.wrangler/` before sharing a
working tree.

### Scripts

| Command | Description |
| --- | --- |
| `npm start` | Serve the repository at http://127.0.0.1:4173 |
| `npm run build` | Create a clean runtime-only bundle in `dist/` (about 2.6 MB) |
| `npm run preview` | Build and serve `dist/` at http://127.0.0.1:4174 |
| `npm run build:data` | Rebuild `data/globe-data.js` from the bundled Natural Earth sources |
| `npm test` | Run the dataset, daily-rollover, round-recovery, globe-motion, service-worker, privacy and release-consistency suites |
| `npm run test:data` | Run the dataset validation suite |
| `npm run test:daily` | Run the daily date, streak, stats and round-merge validation suite |
| `npm run test:game` | Run the interrupted-result and stats-recovery regressions |
| `npm run test:globe` | Run the globe motion-cancellation and confetti-lifecycle regressions |
| `npm run test:sw` | Run the service-worker cache-scope regressions |
| `npm run test:privacy` | Run the source and build privacy/PII scan |
| `npm run test:static` | Run the release, contrast, theme-colour and documentation consistency checks |

`npm run build:data` takes roughly 30 seconds because it computes the full 197 × 197 distance matrix. It downloads nothing: the Natural Earth files are already in `data/source/`. The output is deterministic across locales apart from the generated timestamp.

### Regenerating icons

```bash
python3 tools/make-icons.py
```

## Deployment

### GitHub Pages

The repository is ready to publish from the `main` branch root. The `.nojekyll` file prevents Jekyll processing. Pushing to `main` triggers a new Pages build.

### Cloudflare Pages

The Cloudflare Pages deployment is live at **https://globehunt-game.pages.dev**. Authenticate once, then publish a new build:

```bash
npx wrangler login
npm run build
npx wrangler pages deploy dist --project-name globehunt-game --branch main
```

### Static bundle

For any other static host:

```bash
npm run build
# upload the contents of dist/
```

`dist/` contains only the runtime app and its privacy notice — no Natural Earth sources, tooling or development documentation. It works on Cloudflare Pages, Netlify, S3, a USB stick, or any static file server. Service workers require HTTPS (or `localhost`).

## Releases

The current public release is **v1.2.5**. See [CHANGELOG.md](CHANGELOG.md) for the full history.

| Version | Date | Notes |
| --- | --- | --- |
| 1.2.5 | 2026-12-12 | Recovers interrupted daily wins, fixes microstate zoom and nested 404 links, releases confetti memory and removes a theme flash. |
| 1.2.4 | 2026-12-11 | Privacy hardening: strict CSP, referrer opt-out, neutral metadata, no local account caches and a dependency-free privacy scan. |
| 1.2.3 | 2026-12-10 | Hardened offline caching, multi-tab daily persistence, honest offline status, visible dialog feedback and WCAG AA light-theme text. |
| 1.2.2 | 2026-12-10 | Reliable globe resets, live auto-theme refreshes, sharper inspector placement and keyboard focus fixes. |
| 1.2.1 | 2026-12-09 | Clue-list clicks now fly to the guess and open the same inspector as a globe click. |
| 1.2.0 | 2026-12-08 | Click-to-inspect guessed countries with a compact info card and stronger border ring. |
| 1.1.0 | 2026-12-08 | “Cartographer’s Desk” UI revamp with a single-screen desktop layout and a compact phone menu. |
| 1.0.16 | 2026-12-07 | Smooth wheel/pinch zoom, working page scroll, and local flag font. |
| 1.0.15 | 2026-12-07 | Clears a stale current streak from the stats dialog after a missed day. |
| 1.0.14 | 2026-12-06 | Clears stale search state when the daily challenge rolls over at midnight. |
| 1.0.13 | 2026-12-05 | Globe-first phones, deeper zoom, and faster post-guess rendering. |
| 1.0.12 | 2026-12-05 | Fits the daily result dialog on short phones without scrolling. |
| 1.0.11 | 2026-12-05 | Faster globe rendering, a loading indicator, and tighter mobile and accessibility polish. |
| 1.0.10 | 2026-12-03 | Refreshes guess colours when accessibility and theme settings change. |
| 1.0.9 | 2026-12-03 | Makes the storage fallback consistent when local storage is unavailable. |
| 1.0.8 | 2026-12-02 | Fixes dotted abbreviation aliases resolving to the wrong country. |
| 1.0.7 | 2026-11-29 | First public release. Consolidates the 1.0.0–1.0.6 development builds. |
| 1.0.0 – 1.0.6 | 2026-11-27 – 2026-11-29 | Internal development builds; not separately published. |

## Privacy

Everything — settings, the current round, statistics and streaks — is stored in `localStorage` in your browser. There are no accounts, cookies, analytics, external font or asset requests, trackers or runtime network calls. The country-flag font is self-hosted and precached with the app. No names, email addresses, location data or device identifiers are collected or transmitted. The README badges and screenshots are self-hosted, so the game loads no third-party assets. Clearing site data resets the game.

See [PRIVACY.md](PRIVACY.md) for the exact storage keys, the network behaviour and the data the game deliberately never collects.

## Credits

- Country shapes and map units: [Natural Earth](https://www.naturalearthdata.com/) 1:50m Admin 0, public domain.
- Globe projection and geometry: [D3.js](https://d3js.org/) v7.9.0, ISC licence.
- GlobeHunt code, design and artwork: MIT licence. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md).

## Disclaimer

GlobeHunt is an independent project inspired by the country-guessing genre and the classic Globle. It is not affiliated with, endorsed by, or connected to Globle or its creator. Country selection and boundaries follow the Natural Earth dataset and do not imply a political position.
