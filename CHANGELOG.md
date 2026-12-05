# Changelog

All notable changes to GlobeHunt are documented here. This project follows [Semantic Versioning](https://semver.org/).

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
