# GlobeHunt

A local-first country-guessing game on an interactive 3D globe. Spin the world, guess a country, and follow the heat until you find the hidden answer. Built to work entirely offline — no accounts, no tracking, and no network requests at runtime.

![GlobeHunt social card](icons/og-image.png)

## Play online

- **GitHub Pages:** https://wert-coder.github.io/globehunt/
- **Cloudflare Pages:** https://playglobehunt.pages.dev

## Play locally

The game is a static site. Either:

1. Open `index.html` directly in a modern browser (works from `file://`), or
2. Run the included zero-dependency server for the full PWA/offline experience:

```bash
npm start
# http://127.0.0.1:4173
```

No build step and no install are required to play.

## Features

- **3D globe** rendered on Canvas 2D with drag/inertia, scroll and pinch zoom, fly-to animations and hover border highlighting. Guessing is typing-only: clicking the globe never submits a country. If the typed name is an unmistakably close misspelling, the first Enter shows a non-clickable “Did you mean…?” confirmation; a second Enter accepts it and Esc returns to editing.
- **197 playable countries**: 193 UN member states plus Vatican City, Palestine, Kosovo and Taiwan.
- **Border-accurate distances** precomputed for every pair of countries, with a smooth continuous heat gradient and exact distance clues.
- **Unlimited practice** with continent filters and no guess limit.
- **Daily challenge** with a deterministic country per local date, a countdown to the next challenge, streaks and a guess distribution.
- **Progressive hints**: continent after 3 guesses, region after 6, land-border count after 8, first letter after 10.
- **Result sharing** with a compact emoji summary.
- **Settings**: light/dark/auto theme (light by default), kilometres or miles, colour-blind heat palette, auto-focus, solution arcs, idle spin, sound.
- **Offline/PWA**: installable, precached app shell, and an explicit offline indicator.
- **Responsive** layout for desktop, tablet and phone, with keyboard shortcuts (`/` to search, `?` for help).

## How distances work

Each country's geometry comes from Natural Earth 1:50m Admin 0 map units. Distances are the shortest border-to-border distance along the Earth's surface, precomputed into a 197 × 197 matrix. Countries that share a land border are `0 km`; a tolerance of 1.25 km absorbs small geometry gaps. Remote territories (Greenland, Puerto Rico, Hong Kong, Svalbard, etc.) are drawn in grey and excluded from gameplay, matching the classic Globle convention. France means metropolitan France; the United States includes Alaska and Hawaii; the United Kingdom includes its constituent countries.

All distance calculations happen locally from the bundled matrix. There is no geocoding or map API.

## Project layout

```text
index.html                 markup, icon sprite and dialogs
styles.css                 themes, layout and components
js/core.js                 data access, storage, stats, dates, search, heat scale
js/globe.js                canvas globe, picking, interactions, confetti
js/ui.js                   dialogs, rendering, stats, sharing
js/game.js                 rounds, daily/practice flow, events, PWA hooks
data/globe-data.js         generated country geometry and distance matrix
data/build-report.json     build summary and validation output
data/source/               Natural Earth source GeoJSON
vendor/d3.v7.min.js        local D3 v7.9.0
tools/build-data.mjs       reproducible data pipeline
tools/build-site.mjs       clean static bundle builder (dist/)
tools/test-data.mjs        dataset validation
tools/make-icons.py        icon and social-card generator (Pillow)
server.mjs                 zero-dependency local static server
manifest.webmanifest       PWA manifest
sw.js                      offline service worker
icons/                     app icons, favicon and social card
```

## Development

Requirements: Node 18+ for the server/tools; Python 3 with Pillow only if you want to regenerate icons.

```bash
npm start            # serve locally
npm run build        # create a clean runtime-only bundle in dist/
npm run preview      # build and serve dist/ at http://127.0.0.1:4174
npm run build:data   # rebuild data/globe-data.js from Natural Earth source
npm run test:data    # validate the generated dataset
```

The data build is deterministic apart from the generated timestamp. It downloads nothing: the Natural Earth files are already in `data/source/`. The build takes roughly 30 seconds because it computes all 38,612 country-pair distances.

### Regenerating icons

```bash
python3 tools/make-icons.py
```

## Deploy

Run `npm run build` and upload the generated `dist/` folder — it contains only the runtime app (about 2 MB), without the Natural Earth sources or tooling. Alternatively, upload the repository root: it is a working static site too. The included `sw.js` precaches the app shell, so after the first visit it runs offline. For GitHub Pages, `.nojekyll` is already present.

When you change any cached file, bump `VERSION` at the top of `sw.js` so returning visitors receive the update instead of the old cached shell. Any free static host (GitHub Pages, Netlify, Cloudflare Pages, S3, a USB stick) works.

## Privacy

Everything — settings, current round, stats and streaks — is stored in `localStorage` in your browser. There are no analytics, cookies, accounts, external fonts, or runtime network calls. Clearing site data resets the game.

## Credits and licence

- Country shapes and map units: [Natural Earth](https://www.naturalearthdata.com/) 1:50m Admin 0, public domain.
- Globe projection and geometry: [D3.js](https://d3js.org/) v7.9.0, ISC licence.
- GlobeHunt code and design: MIT licence. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md).

GlobeHunt is an independent project inspired by the country-guessing genre and the classic Globle. It is not affiliated with or endorsed by Globle or its creator.
