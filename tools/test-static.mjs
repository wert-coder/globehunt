#!/usr/bin/env node
/* Release and theme consistency checks. Run with: node tools/test-static.mjs */
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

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

const lightBg = "#f3eee5";
const darkBg = "#07120f";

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

const badge = `docs/badges/release-${pkg.version}.svg`;
check("release badge exists for package version", existsSync(resolve(root, badge)), badge);
check("README links the current release badge", readme.includes(badge));
check(
  "README names the current release",
  readme.includes(`current public release is **v${pkg.version}**`),
  `v${pkg.version}`
);
const releaseSection = readme.split("## Releases")[1] || "";
const firstReleaseRow = releaseSection.match(/\| \[([^\]]+)\]/);
check(
  "README release table starts with the current version",
  firstReleaseRow && firstReleaseRow[1] === pkg.version,
  firstReleaseRow ? firstReleaseRow[1] : "release table not found"
);
check(
  "CHANGELOG starts with the current version",
  new RegExp(`## \\[${escapeRegExp(pkg.version)}\\]`).test(changelog)
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
