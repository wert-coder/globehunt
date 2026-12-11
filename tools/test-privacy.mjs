#!/usr/bin/env node
/* Privacy and PII regressions for GlobeHunt. Run with: node tools/test-privacy.mjs */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scanDist, scanSource } from "./privacy-scan.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const read = (file) => readFileSync(resolve(root, file), "utf8");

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

const LABELS = {
  beacon: "beacon API",
  clipboard: "clipboard read",
  cookie: "cookie access",
  "credential-file": "local credential file",
  "dist-layout": "unexpected build file",
  email: "email address",
  eval: "dynamic code evaluation",
  "external-form": "external form action",
  "external-url": "third-party URL",
  fingerprint: "fingerprinting API",
  "home-path": "local filesystem path",
  identity: "device or visitor identifier",
  "image-metadata": "image metadata",
  "input-type": "personal input type",
  location: "geolocation API",
  network: "runtime network API",
  "personal-input": "personal form field",
  referrer: "referrer read",
  storage: "extra storage API",
  "storage-key": "unexpected storage key",
  tracker: "analytics or tracker API",
};

function report(issues) {
  for (const issue of issues.slice(0, 6)) {
    const at = issue.line ? `${issue.file}:${issue.line}` : issue.file;
    const detail = issue.detail ? ` (${issue.detail})` : "";
    console.error(`       ${at} — ${LABELS[issue.kind] || issue.kind}${detail}`);
  }
  if (issues.length > 6) console.error(`       … ${issues.length - 6} more`);
}

console.log("GlobeHunt privacy checks\n");

const sourceIssues = scanSource(root);
const kind = (name) => sourceIssues.filter((issue) => issue.kind === name);

const sourceChecks = [
  ["email", "no email addresses in tracked files"],
  ["home-path", "no local home or temp paths in tracked files"],
  ["credential-file", "no credential or environment files are tracked"],
  ["tracker", "no analytics or tracker APIs in runtime code"],
  ["cookie", "no cookie access"],
  ["beacon", "no beacon API"],
  ["identity", "no device, visitor or client identifiers"],
  ["fingerprint", "no fingerprinting APIs"],
  ["location", "no geolocation access"],
  ["network", "no runtime network primitives outside the service worker"],
  ["eval", "no dynamic code evaluation in application code"],
  ["clipboard", "no clipboard reads"],
  ["referrer", "no referrer reads"],
  ["storage", "no session or IndexedDB storage"],
  ["external-url", "no third-party runtime URLs"],
  ["storage-key", "only documented storage keys are used"],
  ["input-type", "only non-personal input types are used"],
  ["personal-input", "no personal form fields"],
  ["external-form", "no external form actions"],
  ["image-metadata", "images contain no EXIF, comments or text metadata"],
];

for (const [name, label] of sourceChecks) {
  const issues = kind(name);
  check(label, issues.length === 0);
  if (issues.length) report(issues);
}

const distIssues = scanDist(root);
if (distIssues.length === 0 && existsSync(resolve(root, "dist"))) {
  console.log("  ok   the built dist/ bundle repeats the privacy scan cleanly");
  passed += 1;
} else if (!existsSync(resolve(root, "dist"))) {
  console.log("  --   dist/ is not present; npm run build runs the same scan on it");
} else {
  check("the built dist/ bundle repeats the privacy scan cleanly", false);
  report(distIssues);
}

const pkg = JSON.parse(read("package.json"));
const readme = read("README.md");
const index = read("index.html");
const notFound = read("404.html");
const sw = read("sw.js");

check(
  "package homepage is the neutral production host",
  pkg.homepage === "https://globehunt-game.pages.dev/"
);
check(
  "package metadata has no personal repository or issue URLs",
  !pkg.repository && !pkg.bugs
);
check("package author is a project name, not a person", pkg.author === "GlobeHunt contributors");
check("README does not embed a personal GitHub Pages host", !readme.includes("github.io"));
check("runtime metadata does not embed a personal GitHub Pages host", !index.includes("github.io"));
check("privacy documentation exists", existsSync(resolve(root, "PRIVACY.md")));
check("README links the privacy documentation", readme.includes("PRIVACY.md"));
check("the game links the privacy documentation", index.includes('href="PRIVACY.md"'));
check(
  "the game declares a same-origin content-security-policy",
  /http-equiv="Content-Security-Policy"/.test(index) && index.includes("connect-src 'self'")
);
check("the game opts out of referrers", /name="referrer" content="no-referrer"/.test(index));
check(
  "the not-found page has no external scripts and opts out of referrers",
  /http-equiv="Content-Security-Policy"/.test(notFound) &&
    /name="referrer" content="no-referrer"/.test(notFound) &&
    !/<script\b[^>]*\bsrc=/i.test(notFound)
);
check(
  "the service worker rejects cross-origin requests",
  sw.includes("url.origin !== self.location.origin")
);
check(
  "the production header policy opts out of referrers",
  read("_headers").includes("Referrer-Policy: no-referrer") &&
    read("_headers").includes("Permissions-Policy:")
);

const ignoreLines = read(".gitignore")
  .split(/\r?\n/)
  .map((line) => line.trim());
const requiredIgnores = [
  ".wrangler/",
  ".env",
  ".env.*",
  "*.log",
  "*.pem",
  "*.key",
  ".npmrc",
  ".netrc",
  "*.p12",
  "*.pfx",
];
const missingIgnores = requiredIgnores.filter((pattern) => !ignoreLines.includes(pattern));
check(
  "local credential caches and environment files are ignored",
  missingIgnores.length === 0,
  missingIgnores.join(", ")
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
