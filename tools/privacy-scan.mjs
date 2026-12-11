/* Dependency-free privacy/PII scanner for GlobeHunt source and build output.
 *
 * This is intentionally conservative: it reports the category and location of
 * a match, never the matched value, so a failing run cannot echo personal data
 * into CI logs. It is a guard against regressions, not a substitute for the
 * data-flow review documented in PRIVACY.md.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";

const TEXT_EXTENSIONS = new Set([
  ".css",
  ".geojson",
  ".html",
  ".js",
  ".json",
  ".md",
  ".mjs",
  ".svg",
  ".txt",
  ".webmanifest",
  ".yaml",
  ".yml",
]);
const TEXT_BASENAMES = new Set([".gitignore", ".nojekyll", "LICENSE", "_headers"]);

export const STORAGE_PREFIX = "globehunt:v1:";
export const STORAGE_KEYS = new Set([
  "settings",
  "stats",
  "daily",
  "practice",
  "recent",
  "mode",
  "filters",
  "theme-light-default",
]);

const RUNTIME_ROOT_FILES = new Set([
  "404.html",
  "index.html",
  "manifest.webmanifest",
  "styles.css",
  "sw.js",
]);

// Absolute production origins are allowed only for social-preview metadata.
// Those URLs are read by crawlers; the page never requests them.
const ALLOWED_URL_ORIGINS = new Set(["https://globehunt-game.pages.dev"]);
const ALLOWED_URLS = new Set([
  "http://www.w3.org/1999/xhtml",
  "http://www.w3.org/1999/xlink",
  "http://www.w3.org/2000/svg",
]);

const FILE_TLDS = new Set([
  "css",
  "geojson",
  "gif",
  "html",
  "ico",
  "jpeg",
  "jpg",
  "js",
  "json",
  "map",
  "md",
  "mjs",
  "otf",
  "png",
  "svg",
  "ttf",
  "txt",
  "webmanifest",
  "webp",
  "woff",
  "woff2",
]);

const RUNTIME_PATTERNS = [
  ["tracker", /\bgtag\s*\(/g, "Google tag"],
  ["tracker", /googletagmanager\.com/g, "Google Tag Manager"],
  ["tracker", /google-analytics\.com/g, "Google Analytics"],
  ["tracker", /\bdata-domain\s*=/g, "Plausible-style script"],
  ["tracker", /plausible\.io/g, "Plausible"],
  ["tracker", /umami(?:\.is|\.js|\.track)/g, "Umami"],
  ["tracker", /matomo\.(?:js|php)/g, "Matomo"],
  ["tracker", /mixpanel\.(?:init|track)/g, "Mixpanel"],
  ["tracker", /amplitude\.(?:init|getInstance|track)/g, "Amplitude"],
  ["tracker", /Sentry\.(?:init|captureException)/g, "Sentry"],
  ["tracker", /posthog\.(?:init|capture)/g, "PostHog"],
  ["tracker", /hotjar/gi, "Hotjar"],
  ["tracker", /fullstory/gi, "FullStory"],
  ["tracker", /clarity\.ms/g, "Microsoft Clarity"],
  ["tracker", /\bfbq\s*\(/g, "Meta pixel"],
  ["cookie", /document\.cookie/g, "cookie access"],
  ["beacon", /navigator\.sendBeacon/g, "beacon API"],
  ["identity", /\b(?:deviceId|device_id|visitorId|visitor_id|clientId|client_id)\b/g, "device identifier"],
  ["identity", /\bfingerprint\b/gi, "fingerprint identifier"],
  ["identity", /crypto\.randomUUID\s*\(/g, "random identifier"],
  ["fingerprint", /navigator\.userAgent/g, "user-agent access"],
  ["fingerprint", /\.toDataURL\s*\(/g, "canvas export"],
  ["fingerprint", /\.toBlob\s*\(/g, "canvas export"],
  ["location", /navigator\.geolocation/g, "geolocation API"],
  ["network", /\bXMLHttpRequest\b/g, "XMLHttpRequest"],
  ["network", /\bWebSocket\b/g, "WebSocket"],
  ["network", /\bEventSource\b/g, "EventSource"],
  ["network", /\bwindow\.open\s*\(/g, "window.open"],
  ["network", /\bimportScripts\s*\(/g, "importScripts"],
  ["eval", /\beval\s*\(/g, "eval"],
  ["eval", /\bnew Function\s*\(/g, "new Function"],
  ["clipboard", /navigator\.clipboard\.read(?:Text)?\s*\(/g, "clipboard read"],
  ["referrer", /document\.referrer/g, "referrer access"],
  ["storage", /\bsessionStorage\b/g, "sessionStorage"],
  ["storage", /\bindexedDB\b/g, "IndexedDB"],
];

const ALLOWED_INPUT_TYPES = new Set(["checkbox", "radio", "range", "search", "text"]);
const PERSONAL_AUTOCOMPLETE =
  /\bautocomplete\s*=\s*["'](?:email|tel|name|given-name|family-name|additional-name|street-address|address-line\d|postal-code|cc-[a-z-]+|username|current-password|new-password)/i;
const PERSONAL_FIELD_NAME =
  /\bname\s*=\s*["'](?:email|e-mail|phone|telephone|address|ssn|user|username|password)/i;

const DIST_TOP_FILES = new Set([
  ".nojekyll",
  "_headers",
  "404.html",
  "LICENSE",
  "NOTICE.md",
  "PRIVACY.md",
  "index.html",
  "manifest.webmanifest",
  "styles.css",
  "sw.js",
]);
const DIST_TOP_DIRS = new Set(["data", "fonts", "icons", "js", "vendor"]);

export function toPosix(path) {
  return path.split(sep).join("/");
}

export function isRuntimePath(path) {
  const posix = toPosix(path).replace(/^dist\//, "");
  return RUNTIME_ROOT_FILES.has(posix) || posix.startsWith("js/");
}

export function isTextPath(path) {
  const posix = toPosix(path);
  const base = posix.split("/").pop();
  return TEXT_BASENAMES.has(base) || TEXT_EXTENSIONS.has(extname(base).toLowerCase());
}

function lineLookup(text) {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) starts.push(index + 1);
  }
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (starts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };
}

function urlIssues(text, add) {
  for (const match of text.matchAll(/\bhttps?:\/\/[^\s"'`<>]+/g)) {
    const raw = match[0].replace(/[.,;:]+$/, "");
    if (ALLOWED_URLS.has(raw)) continue;
    let url;
    try {
      url = new URL(raw);
    } catch (error) {
      continue;
    }
    if (!ALLOWED_URL_ORIGINS.has(url.origin)) add("external-url", "third-party URL", match.index);
  }
  for (const match of text.matchAll(/(?:src|href)\s*=\s*["']\/\//g)) {
    add("external-url", "protocol-relative URL", match.index);
  }
  for (const match of text.matchAll(/url\(\s*["']?\/\//g)) {
    add("external-url", "protocol-relative URL", match.index);
  }
}

export function scanText(file, text, options = {}) {
  const runtime = Boolean(options.runtime);
  const issues = [];
  const lineAt = lineLookup(text);
  const seen = new Set();
  const add = (kind, detail, offset = 0) => {
    const line = lineAt(offset);
    const key = `${kind}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    issues.push({ file: toPosix(file), line, kind, detail });
  };

  for (const match of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
    const value = match[0];
    const tld = value.slice(value.lastIndexOf(".") + 1).toLowerCase();
    // Retina asset names such as icon@2x.png are not addresses.
    if (FILE_TLDS.has(tld)) continue;
    add("email", "email-like string", match.index);
  }

  for (const pattern of [
    /(?:^|[\s"'`(=])\/(?:Users|home)\/[A-Za-z0-9._-]+/g,
    /[A-Za-z]:\\Users\\[A-Za-z0-9._-]+/g,
    /(?:^|[\s"'`(=])\/private\/var\/folders\/[A-Za-z0-9._-]+/g,
  ]) {
    for (const match of text.matchAll(pattern)) add("home-path", "local filesystem path", match.index);
  }

  if (runtime) {
    for (const [kind, pattern, detail] of RUNTIME_PATTERNS) {
      for (const match of text.matchAll(pattern)) add(kind, detail, match.index);
    }

    // The application code must not fetch on its own. sw.js is the only
    // runtime file allowed to call fetch, and only for same-origin requests.
    if (toPosix(file).startsWith("js/")) {
      for (const match of text.matchAll(/\bfetch\s*\(/g)) add("network", "fetch", match.index);
    }

    urlIssues(text, add);

    for (const match of text.matchAll(/\b(?:readJSON|writeJSON|removeJSON)\(\s*["']([^"']+)["']/g)) {
      if (!STORAGE_KEYS.has(match[1])) add("storage-key", `unexpected key ${match[1]}`, match.index);
    }
    for (const match of text.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(\s*["']([^"']+)["']/g)) {
      const key = match[1];
      if (!key.startsWith(STORAGE_PREFIX) || !STORAGE_KEYS.has(key.slice(STORAGE_PREFIX.length))) {
        add("storage-key", `unexpected key ${key}`, match.index);
      }
    }
    if (toPosix(file).endsWith("js/core.js") && !text.includes(`const PREFIX = "${STORAGE_PREFIX}";`)) {
      add("storage-key", "storage prefix changed", 0);
    }

    for (const match of text.matchAll(/<input\b[^>]*>/gi)) {
      const tag = match[0];
      const typeMatch = tag.match(/\btype\s*=\s*["']([^"']+)["']/i);
      const type = (typeMatch ? typeMatch[1] : "text").toLowerCase();
      if (!ALLOWED_INPUT_TYPES.has(type)) add("input-type", `input type ${type}`, match.index);
      if (PERSONAL_AUTOCOMPLETE.test(tag)) add("personal-input", "personal autocomplete", match.index);
      if (PERSONAL_FIELD_NAME.test(tag)) add("personal-input", "personal field name", match.index);
    }
    for (const match of text.matchAll(/<form\b[^>]*>/gi)) {
      if (/\baction\s*=\s*["'](?:https?:)?\/\//i.test(match[0])) {
        add("external-form", "external form action", match.index);
      }
    }
  }

  return issues;
}

function pngIssues(data, file) {
  const issues = [];
  if (data.length < 12 || data.toString("ascii", 0, 8) !== "\x89PNG\r\n\x1a\n") return issues;
  let offset = 8;
  while (offset + 12 <= data.length) {
    const length = data.readUInt32BE(offset);
    const type = data.toString("ascii", offset + 4, offset + 8);
    if (["tEXt", "iTXt", "zTXt", "eXIf"].includes(type)) {
      issues.push({ file: toPosix(file), line: 0, kind: "image-metadata", detail: `PNG ${type}` });
    }
    offset += 12 + length;
    if (type === "IEND") break;
  }
  return issues;
}

function jpegIssues(data, file) {
  const issues = [];
  const add = (detail) => issues.push({ file: toPosix(file), line: 0, kind: "image-metadata", detail });
  if (data.includes(Buffer.from("Exif\0\0"))) add("JPEG EXIF");
  if (data.includes(Buffer.from("http://ns.adobe.com/xap/1.0/"))) add("JPEG XMP");
  if (data.includes(Buffer.from("<x:xmpmeta"))) add("JPEG XMP");
  let offset = 2;
  while (offset + 4 <= data.length) {
    if (data[offset] !== 0xff) break;
    const marker = data[offset + 1];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker >= 0xd0 && marker <= 0xd7) {
      offset += 2;
      continue;
    }
    const length = data.readUInt16BE(offset + 2);
    if (marker === 0xfe) add("JPEG comment");
    offset += 2 + length;
  }
  return issues;
}

export function scanImage(file, displayPath = file) {
  const data = readFileSync(file);
  const ext = extname(file).toLowerCase();
  if (ext === ".png") return pngIssues(data, displayPath);
  if (ext === ".jpg" || ext === ".jpeg") return jpegIssues(data, displayPath);
  if (ext === ".svg") {
    const text = data.toString("utf8");
    if (/<metadata\b/i.test(text)) {
      return [{ file: toPosix(displayPath), line: 0, kind: "image-metadata", detail: "SVG metadata" }];
    }
  }
  return [];
}

export function walkFiles(root, skipDirs = new Set()) {
  const files = [];
  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory() && skipDirs.has(entry.name)) continue;
      const full = join(directory, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) files.push(full);
    }
  }
  visit(root);
  return files;
}

export function listTrackedFiles(root) {
  try {
    const output = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: root,
      encoding: "utf8",
    });
    return output.split("\0").filter(Boolean);
  } catch (error) {
    return walkFiles(root, new Set([".git", "dist", "node_modules", ".wrangler"])).map((full) =>
      toPosix(relative(root, full))
    );
  }
}

export function scanSource(root) {
  const issues = [];
  for (const file of listTrackedFiles(root)) {
    if (/(^|\/)\.wrangler\//.test(file) || /(^|\/)\.env(?:\.|$)/.test(file)) {
      issues.push({ file: toPosix(file), line: 0, kind: "credential-file", detail: "local state" });
      continue;
    }
    const full = join(root, file);
    if (!existsSync(full)) continue;
    if (isTextPath(file)) {
      issues.push(...scanText(file, readFileSync(full, "utf8"), { runtime: isRuntimePath(file) }));
    } else if (/\.(?:png|jpe?g|svg)$/i.test(file)) {
      issues.push(...scanImage(full, file));
    }
  }
  return issues;
}

export function scanDist(root) {
  const dist = join(root, "dist");
  if (!existsSync(dist)) return [];
  const issues = [];

  for (const entry of readdirSync(dist, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!DIST_TOP_DIRS.has(entry.name)) {
        issues.push({ file: `dist/${entry.name}`, line: 0, kind: "dist-layout", detail: "unexpected directory" });
      }
    } else if (!DIST_TOP_FILES.has(entry.name)) {
      issues.push({ file: `dist/${entry.name}`, line: 0, kind: "dist-layout", detail: "unexpected file" });
    }
  }

  const dataDir = join(dist, "data");
  if (existsSync(dataDir)) {
    for (const entry of readdirSync(dataDir, { withFileTypes: true })) {
      if (entry.name !== "globe-data.js") {
        issues.push({
          file: `dist/data/${entry.name}`,
          line: 0,
          kind: "dist-layout",
          detail: "unexpected data file",
        });
      }
    }
  }

  for (const full of walkFiles(dist)) {
    const rel = toPosix(relative(root, full));
    const base = rel.split("/").pop();
    if (/\.(?:map|env|log|pem|key|p12|pfx)$/i.test(rel)) {
      issues.push({ file: rel, line: 0, kind: "dist-layout", detail: "sensitive file type" });
      continue;
    }
    if (base === "package.json" || base === "server.mjs" || rel.includes("/tools/") || rel.includes("/data/source/")) {
      issues.push({ file: rel, line: 0, kind: "dist-layout", detail: "development file" });
      continue;
    }
    if (isTextPath(rel)) {
      issues.push(...scanText(rel, readFileSync(full, "utf8"), { runtime: isRuntimePath(rel) }));
    } else if (/\.(?:png|jpe?g|svg)$/i.test(rel)) {
      issues.push(...scanImage(full, rel));
    }
  }

  return issues;
}
