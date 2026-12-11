#!/usr/bin/env node
/**
 * Build a clean static bundle in dist/.
 *
 * The repository root is already playable, but it also carries the Natural
 * Earth source files and data tooling. This script copies only what a browser
 * needs (plus licence notices) so the deployable folder stays small.
 *
 * Usage: npm run build
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { scanDist } from "./privacy-scan.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, "dist");

const files = [
  "index.html",
  "404.html",
  "styles.css",
  "manifest.webmanifest",
  "sw.js",
  ".nojekyll",
  "LICENSE",
  "NOTICE.md",
  "PRIVACY.md",
  "_headers",
];

const directories = [
  ["js", "js"],
  ["vendor", "vendor"],
  ["icons", "icons"],
  ["fonts", "fonts"],
  ["data/globe-data.js", "data/globe-data.js"],
];

function copyFile(source, target = source) {
  const from = join(root, source);
  const to = join(out, target);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to);
  return to;
}

// Validate every input before deleting the previous good bundle.
for (const file of files) {
  if (!existsSync(join(root, file))) throw new Error(`Missing required file: ${file}`);
}
for (const [source] of directories) {
  if (!existsSync(join(root, source))) throw new Error(`Missing required path: ${source}`);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

for (const file of files) copyFile(file);
for (const [source, target] of directories) {
  const from = join(root, source);
  const to = join(out, target);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, {
    recursive: true,
    filter: (path) => statSync(path).isDirectory() || !path.endsWith(".DS_Store"),
  });
}

// Fail loudly if the app shell is incomplete. The service worker is the
// source of truth for runtime assets, so a new SHELL entry cannot silently
// point at a file the build forgot to copy.
const shellSource = readFileSync(join(root, "sw.js"), "utf8");
const shellPaths = [...shellSource.matchAll(/"\.\/([^"]*)"/g)]
  .map((match) => match[1])
  .filter(Boolean);
const required = [
  ...files,
  ...directories.map(([, target]) => target),
  "icons/og-image.png",
  ...shellPaths,
];
for (const file of required) {
  if (!existsSync(join(out, file))) throw new Error(`Build output is missing ${file}`);
}

let bytes = 0;
const { readdirSync } = await import("node:fs");
function walk(path) {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) walk(full);
    else bytes += statSync(full).size;
  }
}
walk(out);

// The built bundle is what visitors download, so run the privacy scan on the
// copy rather than assuming the source tree was clean.
const privacyIssues = scanDist(root);
if (privacyIssues.length) {
  for (const issue of privacyIssues.slice(0, 10)) {
    console.error(`  ${issue.file}${issue.line ? `:${issue.line}` : ""} — ${issue.kind}`);
  }
  if (privacyIssues.length > 10) console.error(`  … ${privacyIssues.length - 10} more`);
  throw new Error(`Privacy scan failed with ${privacyIssues.length} issue(s)`);
}

console.log(`Built ${relative(root, out)}/ (${(bytes / 1024 / 1024).toFixed(2)} MB)`);
console.log("Privacy scan passed");
console.log(`Deploy the ${relative(root, out)} folder, or run: npm run serve:dist`);
