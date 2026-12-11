# Privacy

GlobeHunt is a static, local-first game. There is no backend, no account system,
no analytics, no advertising, no cookies and no third-party runtime request. The
game does not collect, store on a server, or transmit personal data.

This page describes every piece of data the game can write, where it stays, and
what is deliberately never collected.

## What the game stores on your device

All progress lives in your browser's `localStorage` under the `globehunt:v1:`
prefix, plus the service-worker cache. None of it is sent to a server.

| Key | Contents | Purpose |
| --- | --- | --- |
| `globehunt:v1:settings` | Theme, distance units, colour-blind palette, auto-focus, arcs, idle spin and sound on/off | Remember your preferences |
| `globehunt:v1:stats` | Daily and practice counters, current and best streak, ten-row guess distribution, last played date and last win date | Show the statistics dialog |
| `globehunt:v1:daily` | Today's country ID, date, guessed country IDs, used hint keys, finished/solved/gave-up flags, data version and a local update timestamp | Resume the daily round |
| `globehunt:v1:practice` | The same round fields plus the practice round number | Resume the practice round |
| `globehunt:v1:recent` | Up to ten recently used practice country IDs | Avoid repeating a country too soon |
| `globehunt:v1:mode` | `daily` or `practice` | Reopen the last mode |
| `globehunt:v1:filters` | Selected continents for practice rounds | Remember practice filters |
| `globehunt:v1:theme-light-default` | A one-time migration flag | Keep the light default after upgrading |
| Cache Storage `globehunt-*` | The app shell and same-origin game files | Play offline |

**Typed guesses.** The search box accepts free text, but only a recognised
country is stored, as its three-letter country ID and the derived distance. Text
that does not match a country is discarded. The current contents of the input
stay in the page until you submit, clear it or leave the page; they are never
written to storage or transmitted.

**Memory fallback.** If `localStorage` is blocked or full, the same values are
held in a JavaScript `Map` for the current page and are lost on reload.

**Retention.** There is no expiry and no server-side copy. Clearing site data in
your browser removes the settings, statistics, saved rounds and the app cache.

## What is never collected

- Names, email addresses, phone numbers, postal addresses or government IDs.
- Accounts, passwords, authentication tokens or session identifiers.
- IP addresses. The application has no code that reads or transmits them.
- GPS, network-derived location or time-zone-derived location profiles. The
  daily date is computed from your device clock, not from a location service.
- Device or browser fingerprints, advertising IDs, hardware identifiers or
  user-agent strings.
- Cookies, analytics, telemetry, crash reports, session replay or heat maps.
- Clipboard contents. The share action only writes a summary when you press it;
  the game never reads the clipboard.
- Free-text guess history beyond the matched country ID described above.

## Network behaviour

- The page loads only same-origin files: HTML, CSS, JavaScript, the generated
  map data, the flag font and the icons.
- The game declares a Content-Security-Policy that restricts scripts, styles,
  images, fonts, frames, objects, workers, manifests and connections to the site
  itself. `object-src` and `frame-src` are disabled.
- A `no-referrer` meta tag and, where the host supports custom headers, a
  `Referrer-Policy: no-referrer` header stop the page from sending its URL to
  any destination. The bundled `_headers` file applies this on Cloudflare Pages
  and Netlify; GitHub Pages ignores custom headers, so the meta tag is the
  fallback there.
- The service worker handles only same-origin `GET` requests. It never fetches
  or caches a cross-origin resource.
- Social-preview tags (`og:image`, `twitter:image`) contain absolute URLs so
  link previews work. They are metadata; the page does not request them.
- Sharing copies a short text summary: the daily or practice title, an emoji
  row, the guess count and the hint count. It contains no URL, account, device
  or location information.

## Hosting

GlobeHunt is served as static files by a hosting provider such as GitHub Pages
or Cloudflare Pages. To deliver a file, the provider necessarily receives the
HTTP request, which can include an IP address, user agent, requested path and
time. That is standard web-server data. The game code cannot read those logs and
does not send analytics to the provider. The provider's own privacy policy
applies. If you need network-level anonymity, use a VPN or Tor, or serve the
`dist/` folder from a no-log server you control.

## Project metadata

The source repository and its git history contain the project's public author
identity and a GitHub noreply address. That is authorship metadata for the
project, not player data. It is not loaded by the game and is not sent to
players.

## Verification

Run the privacy suite:

```bash
npm run test:privacy
```

The suite scans every tracked text file and the built `dist/` bundle for:

- email addresses, local home-directory paths and machine temp paths;
- analytics, tracker, cookie, beacon, geolocation, user-agent and fingerprint
  APIs;
- unexpected storage keys or personal input fields;
- third-party runtime URLs and protocol-relative resources;
- EXIF, comments or text metadata in PNG, JPEG and SVG assets;
- development or credential files in the deployable bundle.

`npm run build` runs the same scan on the output before reporting success, and
`npm test` includes the privacy suite. The scanner reports only the file, line
and category of a match, never the matched value.
