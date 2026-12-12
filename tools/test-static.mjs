#!/usr/bin/env node
/* Release and theme consistency checks. Run with: node tools/test-static.mjs */
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const read = (file) => readFileSync(resolve(root, file), "utf8");

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

let passed = 0;
let failed = 0;

function check(label, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${label}${detail ? ` — ${detail}` : ""}`);
  } else {
    failed += 1;
    console.error(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

const pkg = JSON.parse(read("package.json"));
const sw = read("sw.js");
const index = read("index.html");
const styles = read("styles.css");
const manifest = JSON.parse(read("manifest.webmanifest"));
const notFound = read("404.html");
const readme = read("README.md");
const changelog = read("CHANGELOG.md");
const headers = read("_headers");

const lightBg = "#f3eee5";
const darkBg = "#07120f";

function luminance(hex) {
  const channels = hex
    .replace("#", "")
    .match(/../g)
    .map((value) => parseInt(value, 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4)));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a, b) {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

const lightTheme = styles.match(/html\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/);
const lightTokens = lightTheme ? lightTheme[1] : "";
const token = (name) => {
  const match = lightTokens.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, "i"));
  return match ? match[1] : null;
};
const muted2 = token("--muted-2");
const brand = token("--brand");
const panelSolid = token("--panel-solid");

console.log("GlobeHunt release and theme checks\n");

check("package version is a semantic version", /^\d+\.\d+\.\d+$/.test(pkg.version), pkg.version);
check(
  "service-worker cache version follows package.json",
  sw.includes(`const VERSION = "globehunt-v${pkg.version}";`),
  `expected globehunt-v${pkg.version}`
);

const prepaint = index.match(/theme === "light" \? "(#[0-9a-f]{6})" : "(#[0-9a-f]{6})"/i);
check(
  "pre-paint theme colours match the parchment/forest palette",
  prepaint && prepaint[1] === lightBg && prepaint[2] === darkBg,
  prepaint ? `${prepaint[1]} / ${prepaint[2]}` : "pattern not found"
);
const prepaintScript = index.match(/<script>([\s\S]*?)<\/script>/i);
function prepaintTheme(stored, prefersLight) {
  const storage = new Map(Object.entries(stored));
  const meta = { content: "" };
  const sandbox = {
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
    matchMedia: () => ({ matches: prefersLight }),
    document: {
      documentElement: { dataset: {} },
      querySelector: () => meta,
    },
  };
  vm.runInNewContext(prepaintScript ? prepaintScript[1] : "", sandbox);
  return sandbox.document.documentElement.dataset.theme;
}
check(
  "pre-paint defaults to light when no settings exist",
  prepaintTheme({}, false) === "light"
);
check(
  "pre-paint honours the one-time auto-theme migration",
  prepaintTheme({ "globehunt:v1:settings": JSON.stringify({ theme: "auto" }) }, false) === "light"
);
check(
  "pre-paint honours auto after the migration has run",
  prepaintTheme(
    {
      "globehunt:v1:settings": JSON.stringify({ theme: "auto" }),
      "globehunt:v1:theme-light-default": "true",
    },
    false
  ) === "dark"
);
check(
  "pre-paint keeps an explicit dark theme",
  prepaintTheme({ "globehunt:v1:settings": JSON.stringify({ theme: "dark" }) }, true) === "dark"
);
check(
  "runtime applyTheme uses the same theme colours",
  read("js/ui.js").includes(`theme === "light" ? "${lightBg}" : "${darkBg}"`)
);
check(
  "initial theme-color matches the light background",
  new RegExp(`<meta name="theme-color" content="${lightBg}"`).test(index)
);
check(
  "manifest colours match the light background",
  manifest.background_color === lightBg && manifest.theme_color === lightBg
);
check(
  "the not-found page uses the current light background",
  notFound.includes(`<meta name="theme-color" content="${lightBg}"`) && notFound.includes(lightBg)
);
check(
  "the CSS defines both theme backgrounds",
  styles.includes(`--bg: ${lightBg};`) && styles.includes(`--bg: ${darkBg};`)
);
check(
  "light secondary text meets WCAG AA contrast",
  muted2 && panelSolid &&
    contrast(muted2, lightBg) >= 4.5 &&
    contrast(muted2, panelSolid) >= 4.5,
  muted2 ? `${muted2} on ${lightBg} = ${contrast(muted2, lightBg).toFixed(2)}:1` : "token not found"
);
check(
  "light brand text meets WCAG AA contrast",
  brand && panelSolid &&
    contrast(brand, lightBg) >= 4.5 &&
    contrast(brand, panelSolid) >= 4.5,
  brand ? `${brand} on ${lightBg} = ${contrast(brand, lightBg).toFixed(2)}:1` : "token not found"
);
check(
  "the not-found page follows the dark appearance",
  notFound.includes("@media (prefers-color-scheme: dark)") &&
    notFound.includes(`content="${darkBg}"`)
);
check("the footer starts in a pending offline state", index.includes("Preparing offline"));check("toasts can use the browser top layer", index.includes('popover="manual"'));
check("result controls live in a sticky footer", index.includes('class="result-footer"'));
check(
  "the service worker only clears its own caches",
  sw.includes('const CACHE_PREFIX = "globehunt-"') && sw.includes("key.startsWith(CACHE_PREFIX)")
);
check(
  "the service worker caches only the app shell navigation",
  sw.includes("isShellNavigation(url)") && sw.includes("SHELL_PATHS.has(url.pathname)")
);

const badge = `docs/badges/release-${pkg.version}.svg`;
check("release badge exists for package version", existsSync(resolve(root, badge)), badge);
check("README links the current release badge", readme.includes(badge));
check(
  "README names the current release",
  readme.includes(`current public release is **v${pkg.version}**`),
  `v${pkg.version}`
);
const releaseSection = readme.split("## Releases")[1] || "";
const firstReleaseRow = releaseSection.match(/\|\s*(\d+\.\d+\.\d+)\s*\|/);
check(
  "README release table starts with the current version",
  firstReleaseRow && firstReleaseRow[1] === pkg.version,
  firstReleaseRow ? firstReleaseRow[1] : "release table not found"
);
check(
  "CHANGELOG starts with the current version",
  new RegExp(`## \\[${escapeRegExp(pkg.version)}\\]`).test(changelog)
);

const csp = index.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/);
check("the game declares a content-security-policy", Boolean(csp));
check(
  "the policy locks down objects, frames, base URLs and connections",
  csp &&
    ["default-src 'self'", "base-uri 'none'", "object-src 'none'", "frame-src 'none'", "connect-src 'self'"].every(
      (directive) => csp[1].includes(directive)
    ),
  csp ? "all required directives present" : "policy not found"
);
check("the game opts out of referrers", index.includes('<meta name="referrer" content="no-referrer"'));
check(
  "the not-found page has no external scripts and is locked down",
  !/<script\b[^>]*\bsrc=/i.test(notFound) &&
    notFound.includes('<meta name="referrer" content="no-referrer"') &&
    /http-equiv="Content-Security-Policy"/.test(notFound)
);
const notFoundScripts = [...notFound.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
const notFoundScript = notFoundScripts.length === 1 ? notFoundScripts[0][1] : "";
async function notFoundHome(url, serviceScope = null) {
  const parsed = new URL(url);
  const link = { href: null };
  const sandbox = {
    location: {
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      pathname: parsed.pathname,
    },
    document: { getElementById: () => link },
    navigator: {},
  };
  if (serviceScope) {
    sandbox.navigator.serviceWorker = {
      getRegistration: async () => ({ scope: serviceScope }),
    };
  }
  vm.runInNewContext(notFoundScript, sandbox);
  await Promise.resolve();
  await Promise.resolve();
  return link.href;
}
check(
  "the not-found page resolves nested paths to the site root",
  (await notFoundHome("https://example.com/deep/path")) === "/",
  await notFoundHome("https://example.com/deep/path")
);
check(
  "the not-found page uses the service-worker scope for subpath deployments",
  (await notFoundHome("https://example.com/deep/path", "https://example.com/globehunt/")) ===
    "https://example.com/globehunt/"
);
check(
  "the not-found page falls back to the GitHub project root",
  (await notFoundHome("https://example.github.io/globehunt/a/b")) === "/globehunt/",
  await notFoundHome("https://example.github.io/globehunt/a/b")
);
check(
  "the not-found page keeps a relative link for file URLs",
  (await notFoundHome("file:///tmp/globehunt/404.html")) === "./"
);
check("the privacy documentation exists", existsSync(resolve(root, "PRIVACY.md")));
check("README links the privacy documentation", readme.includes("PRIVACY.md"));
check(
  "the custom-header policy opts out of referrers and permissions",
  headers.includes("Referrer-Policy: no-referrer") &&
    headers.includes("Permissions-Policy:") &&
    headers.includes("geolocation=()") &&
    headers.includes("frame-ancestors 'none'")
);
check("README avoids a personal GitHub Pages host", !readme.includes("github.io"));
check("runtime metadata avoids a personal GitHub Pages host", !index.includes("github.io"));
check(
  "social previews use the neutral production host",
  index.includes("https://globehunt-game.pages.dev/") &&
    !/og:(?:url|image)" content="(?!https:\/\/globehunt-game\.pages\.dev\/)/.test(index)
);
check("the local Wrangler cache is ignored", read(".gitignore").split(/\r?\n/).includes(".wrangler/"));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
