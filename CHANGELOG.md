# Changelog

All notable changes to GlobeHunt are documented here. This project follows [Semantic Versioning](https://semver.org/).

## [1.2.5] — 2026-12-12

### Fixed

- A daily win saved just before the tab closed is now added to the statistics on the next load. The existing date guard keeps the recovery from counting twice, including when the result was already stored before the round payload.
- Natural Earth's `TINY` field is a label-placement rank, not a size flag, so it no longer marks Gabon, Guatemala, Lebanon, Uzbekistan, Vietnam and other large countries for microstate zoom. The tiny-country treatment now follows land area, keeping Luxembourg and Samoa.
- Nested not-found URLs now return to the deployed app root instead of the parent of the missing path. The page uses the service-worker scope when available and the GitHub project root as a first-visit fallback.
- Finished confetti particles are released after they leave the screen instead of accumulating in memory across wins.
- The pre-paint theme bootstrap applies the same one-time light-default migration as settings loading, so an old saved `auto` theme no longer flashes dark before switching to light.

### Added

- `tools/test-game.mjs` covers interrupted daily wins, double-count protection and stats-reset behavior; `npm test` runs it.
- Static checks cover nested 404 links and the pre-paint theme migration.

### Changed

- The bundled data version is now `2026-12-12.1`.

## [1.2.4] — 2026-12-11

### Security

- The game now declares a restrictive Content-Security-Policy in the page itself and in the development server response. Scripts, styles, images, fonts, workers, manifests and connections are limited to the site's own origin; objects, frames and base URLs are disabled.
- Both pages opt out of referrer reporting with a `no-referrer` meta tag, and the development server sends `Referrer-Policy: no-referrer` plus a `Permissions-Policy` that disables geolocation, camera, microphone, payment, USB, serial, HID and idle detection. A bundled `_headers` file applies the same policy on hosts that support custom headers, including Cloudflare Pages and Netlify.
- Package metadata and shipped pages no longer embed a personal GitHub Pages address. Social-preview URLs use the neutral `globehunt-game.pages.dev` host.
- The local Wrangler cache, which can contain account identifiers, was removed from the working tree and is covered by ignore rules alongside `.env`, `.npmrc`, `.netrc` and key files.

### Added

- `PRIVACY.md` documents every `localStorage` key, the service-worker cache, the memory fallback, retention and the categories of data the game never collects. The About dialog links to it.
- `tools/privacy-scan.mjs` and `tools/test-privacy.mjs` provide a dependency-free scan for email addresses, local paths, analytics and fingerprinting APIs, cookies, beacons, unexpected storage keys, personal form fields, third-party runtime URLs and image metadata.
- The build now runs the privacy scan on `dist/` before reporting success, and `npm test` includes the privacy suite.

### Changed

- The README, release history and package metadata link to local documentation instead of a personal repository host, and the release badge points at this changelog.
- The service-worker cache name is now `globehunt-v1.2.4`, and its test suite reads the version from `sw.js` instead of duplicating it.

## [1.2.3] — 2026-12-10

### Fixed

- Navigating to `404.html` or another same-origin document no longer replaces the cached app shell. Offline support now caches only the game's own start page, so a later offline reload still opens GlobeHunt.
- Service-worker activation removes only older `globehunt-*` caches instead of deleting every cache on the origin, which could belong to another app on a shared GitHub Pages domain.
- The footer no longer claims the game is offline-ready when the service worker is blocked, fails to register or has not yet taken control. It shows **Preparing offline…**, **Offline ready**, **Offline unavailable** or **Offline · cache unavailable** as appropriate.
- A second tab can no longer erase a completed daily round on close or at midnight, and finishing a daily in one tab now updates other open tabs. Statistics are reloaded before recording a result, so wins from concurrent tabs are not lost.
- Daily statistics reject backward dates, so changing the system clock back cannot replay an earlier challenge. Duplicate hint keys in saved rounds no longer inflate hint counts in results and shares.
- Corrupt or hand-edited statistics are normalised on load: wins cannot exceed played rounds, streaks cannot exceed wins and an impossible guess distribution is discarded.
- The result dialog keeps its actions and next-daily countdown visible on short screens and phones, including answers with many land neighbours.
- Toasts now use the browser top layer, so sharing feedback remains readable above the mobile result sheet.
- Light-theme secondary text and brand text now meet WCAG AA contrast.
- The not-found page follows the dark system theme, has a visible focus ring and returns to the game correctly on subpath deployments.
- The local development server rejects dotfiles such as `.git/config`, serves `.woff2` fonts with the correct MIME type, adds basic security headers and reports read errors instead of crashing.
- Daily answers no longer depend on the build machine's locale: countries are sorted by code unit instead of `localeCompare()`.
- The build validates every input before deleting the previous `dist/` bundle and checks icons, `.nojekyll`, licence and notice files in the output.
- `NOTICE.md` now matches the bundled D3 copyright year.

### Added

- Service-worker regressions cover shell-only navigation caching, offline fallback and cache isolation.
- Daily-rollover tests cover backward-date rejection, statistics normalisation, multi-tab round merging and stable known daily answers.

## [1.2.2] — 2026-12-10

### Fixed

- Starting a new round or switching modes now cancels an in-flight fly-to and any flick inertia, so the camera always returns to the reset view. The same cancellation applies when reduced motion makes a fly-to jump straight to its destination.
- Changing the operating-system appearance while the theme is set to **Auto** now refreshes existing guess rows, last-guess chips, the found-state legend and an open result dialog without a reload.
- The pre-paint browser chrome colour now matches the parchment/forest palette, removing the colour jump before the stylesheet and app initialise.
- The guessed-country inspector is re-clamped after a window resize or orientation change instead of being clipped by the globe stage.
- Keyboard focus stays on the same continent filter after toggling it, and moves to the revealed hint text instead of falling back to the document body.
- Closing the result summary during its short auto-open delay no longer makes it reopen, and a pending summary no longer replaces statistics or help that the player opened first.
- Horizontal-only trackpad gestures over the globe no longer cancel motion, dismiss the inspector or block page scrolling.
- <kbd>Enter</kbd> during an active IME composition no longer submits a partial country name.
- The not-found page now uses the current light palette and theme colour.
- The local development server returns `400 Bad request` for malformed URL escapes instead of crashing.

### Added

- Globe-motion regressions cover fly-to cancellation, reduced-motion jumps and zero-delta wheel gestures.
- Release consistency checks now verify the package, service-worker cache, theme colours, badge, README and changelog stay in sync.

## [1.2.1] — 2026-12-09

### Added

- Clicking a country row in the clue list now flies to that guess and opens the same inspector when the globe settles, so list clicks and globe clicks end in the same place.
- On phones, list clicks still return to the globe, so the card appears in view without extra scrolling.

### Changed

- Interrupting the fly-to with a drag or zoom does not open the inspector.
- The first-guess tip and help text now mention both the globe and the clue list.

## [1.2.0] — 2026-12-08

### Added

- Click any country you have already guessed on the globe to open a compact inspector with its flag, name, heat label, exact distance, subregion and area.
- The inspected guess gets a heavier two-tone border ring, and guessed countries show a pointer cursor on hover.
- The inspector opens beside the click, stays inside the globe stage on phones and short screens, and is dismissed by its close button, <kbd>Esc</kbd>, an outside click, a drag or zoom, a new round or a mode switch.
- A first-guess tip and updated help text introduce the interaction.

### Changed

- Clicking an unguessed country still never reveals a name or submits a guess; it only dismisses the inspector.
- The globe remains border-only when exploring unguessed countries, so the new details surface does not add spoilers.

## [1.1.0] — 2026-12-08

### Changed

- New “Cartographer’s Desk” visual direction: a warm parchment light theme, a deep forest/teal dark theme, burnt-orange accents, and display-serif headings paired with sans-serif UI text.
- Desktop now fits a whole round on one screen at common laptop and desktop sizes. The clue list scrolls inside its card instead of the page, and shorter screens prioritise visible clue rows.
- Replaced the boxed mode switcher with quieter underline tabs, and refreshed the top bar, game card, empty state, legend, guess rows and globe palette to match.
- Guess rows now lead with the heat label and subregion, and the legend explicitly ties the green state to “found”.

### Added

- Phones and tablets get a compact menu button with a bottom-sheet menu for statistics, help, appearance, settings and about.
- Dialogs become full-width bottom sheets on phones.
- Landscape layouts keep continent filters and hints available instead of hiding them.
- Practice continent filters are grouped for assistive technology and use short labels on narrow screens.
- Flags in the result’s land-neighbour list use the bundled flag font.

### Fixed

- Dialogs no longer open with a focus ring around the whole sheet, and phone dialogs are no longer clamped by the browser’s default `dialog` width.
- Narrow phones keep the round title on one line and lay hints out in a balanced grid.

## [1.0.16] — 2026-12-07

### Improved

- Wheel and trackpad zoom now eases smoothly toward a target instead of jumping one fixed step per event. Zoom is more responsive, handles high-resolution trackpads and Ctrl+wheel pinch gestures, normalizes line- and page-based wheel modes, and keeps the zoom buttons in sync.
- Page scrolling with a wheel or touchpad now works whenever the layout overflows, including at browser zoom levels that add a scrollbar. The clue list hands the gesture back to the page once it reaches its end.

### Fixed

- Country flags render on Windows and Linux Chromium through a bundled Twemoji flag font instead of showing regional-indicator initials. The 76 KB font is self-hosted, precached by the service worker and never fetched from a third party.

### Added

- Font attribution and licensing details in `NOTICE.md`.

## [1.0.15] — 2026-12-07

### Fixed

- The stats dialog no longer shows a stale current streak after a missed day. A streak that ended before yesterday now displays as 0 while the best streak is kept, and the display updates immediately when the daily rolls over at midnight with the dialog open.

### Added

- Streak-display validation now covers today, yesterday, a missed day, the year boundary and an empty record.

## [1.0.14] — 2026-12-06

### Fixed

- When the daily challenge rolls over at local midnight, a half-typed guess, a pending spelling confirmation and any form error now clear with the old round instead of carrying into the new challenge. Practice rounds keep their input.
- Loading GlobeHunt exactly across midnight no longer prepares the new daily twice or announces a rollover on first paint.

### Added

- A daily-rollover validation suite now covers local-date boundaries, streak continuity and breaks, the 10+ guess bucket, skipped days and persisted results.

## [1.0.13] — 2026-12-05

### Improved

- Phones now treat the globe as the main view: the stage is full-bleed and taller, and the last-guess confirmation floats on the map so it stays visible above the keyboard. After a successful guess the input is dismissed and the page returns to the globe.
- Deeper zoom is available, up to 7.2×, with pointer picking still verified against the full country geometry.
- Post-guess and win frames are much cheaper: low zoom uses the lighter mesh at rest, motion frames render at a reduced internal resolution, and the answer glow, arc casing and hover overlay skip work that cannot be seen while the globe is moving.
- Removed backdrop blur from overlays that sit above the live canvas and from dialog backdrops; static cards and the top bar keep their styling.
- The result dialog now fits short landscape phones without scrolling, and landscape phones show the last guess in the sidebar card.
- Added safe-area padding for notched devices and contained page overscroll and pinch-zoom so the viewport cannot be panned outside its border.

### Fixed

- Hover highlights now clear when a hovered country rotates out of view or a new frame changes resolution.
- The 16px search field prevents iOS Safari from auto-zooming the page on focus.
- The globe's atmosphere no longer clips against the stage edge at the default zoom.

## [1.0.12] — 2026-12-05

### Fixed

- On phones shorter than 620px, the result dialog now fits without scrolling, keeping all three actions and the next-daily countdown visible at 320×568.

## [1.0.11] — 2026-12-05

### Improved

- The globe now uses a lighter mesh while dragging, zooming, flying or idle-spinning, then restores full detail when it settles. The render loop is event-driven and stops completely when the page is offscreen or hidden.
- Hover borders are painted on a dedicated overlay, so moving the pointer never redraws the base map. Countries on the far side of the globe are culled before projection, and the offscreen pick buffer renders at CSS resolution.
- A loading indicator now covers the first-load wait instead of an empty stage.
- The sidebar reserves the height of the filter and hint rows, removing the first-load layout shift.
- Phones show a compact last-guess confirmation under the search field, including the exact distance and heat state.
- Toast messages size to their content on narrow screens instead of wrapping early.
- The 320px header no longer crowds the statistics button, and long answer pins truncate cleanly.
- Guess rows are real buttons inside list items, restoring valid list semantics and native keyboard activation.
- Refined light-theme contrast for accent, muted text and heat rows; dialogs and the compact landscape layout received responsive fixes.
- The dataset validator now checks the lighter render mesh, for 58 checks in total.

## [1.0.10] — 2026-12-03

### Fixed

- Toggling the colour-blind palette now recolours guesses already on screen, not just the globe and legend.
- Theme changes also refresh the answer highlight in the existing guess list.
- The midnight daily refresh no longer closes an unrelated practice result dialog.

## [1.0.9] — 2026-12-03

### Fixed

- When `localStorage` is blocked or full, settings, rounds and stats written to the in-memory fallback can now be read back and removed consistently for the rest of the session.
- Removed a dead South Sudan alias key that could never match a country.

## [1.0.8] — 2026-12-02

### Fixed

- Dotted abbreviations such as “B.H.” and “S.K.” now resolve to Bosnia and Herzegovina and South Korea instead of the compact ISO codes for Bahrain and Slovakia. Shared abbreviations such as “S.L.” are treated as ambiguous instead of guessing the wrong country.

## [1.0.7] — 2026-11-29

First public release. Consolidates the 1.0.0–1.0.6 development builds.

### Highlights

- Interactive 3D globe with drag inertia, scroll and pinch zoom, fly-to animations and border-only hover.
- 197 playable countries and a precomputed 197 × 197 border-distance matrix.
- Continuous proximity heat palette across country fills, guess rows, arcs and the legend.
- Typing-only guessing with a two-step “Did you mean…?” spelling confirmation.
- Unlimited practice mode with continent filters.
- Daily challenge with a deterministic country, countdown, streaks and guess distribution.
- Progressive hints for continent, region, border count and first letter.
- Emoji result sharing that records hints used.
- Light, dark and auto themes; kilometres or miles; colour-blind palette.
- Installable offline PWA with a precached app shell.
- Responsive desktop, tablet and phone layouts with keyboard shortcuts.

### Fixed

- Solution arcs now render after a round.
- Offline reloads work on hosts that redirect `/index.html` to `/`.
- Mobile result dialog no longer overflows a 375 × 667 viewport.
- Help actions stay reachable on small screens.
- Light-theme globe contrast improved for land, ocean and borders.
- Hover picking verifies the sampled country against its geometry.
- 320 px layouts no longer overflow horizontally.

### Changed

- Removed the suggestion dropdown and click-to-guess selection; guessing is typing-only.
- Removed the hover tooltip so hovering never reveals country information.
- Light theme is the default, with a one-time migration for existing visitors.
- Shortened the round-complete placeholder and refined mobile copy.

## Earlier development

Versions 1.0.0–1.0.6 were internal development builds and were not separately published. Their changes are included in 1.0.7.
