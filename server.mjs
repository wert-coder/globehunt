#!/usr/bin/env node
/* Minimal zero-dependency static server for GlobeHunt. */
import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(projectRoot, process.argv[3] || ".");
const port = Number(process.env.PORT || process.argv[2] || 4173);
const host = process.env.HOST || "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".geojson": "application/geo+json; charset=utf-8",
};

const CSP = [
  "default-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "img-src 'self' data:",
  "media-src 'none'",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
].join("; ");

const SECURITY_HEADERS = {
  "Content-Security-Policy": CSP,
  "Permissions-Policy":
    "geolocation=(), camera=(), microphone=(), payment=(), usb=(), serial=(), hid=(), idle-detection=()",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Resource-Policy": "same-origin",
};

function sendText(response, status, text) {
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(text);
}

function safePath(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0]);
  } catch (error) {
    // A malformed escape such as a lone "%" is a bad request, not a crash.
    return false;
  }
  if (decoded.includes("\0")) return false;

  const clean = normalize(decoded).replace(/^(\.\.[/\\])+/, "");
  // Never serve repository metadata or other dotfiles while the dev server is
  // bound to a network interface.
  if (clean.split(/[\\/]+/).some((segment) => segment.startsWith("."))) return null;

  const filePath = resolve(join(root, clean));
  if (filePath !== root && !filePath.startsWith(root + sep)) return null;
  return filePath;
}

const server = createServer((request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    sendText(response, 405, "Method not allowed");
    return;
  }

  let filePath = safePath(request.url === "/" ? "/index.html" : request.url);
  if (filePath === false) {
    sendText(response, 400, "Bad request");
    return;
  }
  if (!filePath) {
    sendText(response, 403, "Forbidden");
    return;
  }
  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = join(filePath, "index.html");
  }
  if (!existsSync(filePath)) {
    sendText(response, 404, "Not found");
    return;
  }

  const ext = extname(filePath).toLowerCase();
  const headers = {
    ...SECURITY_HEADERS,
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
  };
  if (request.method === "HEAD") {
    response.writeHead(200, headers);
    response.end();
    return;
  }

  const stream = createReadStream(filePath);
  // Open the file before sending success headers so a race (for example the
  // file is removed after statSync) can still produce a real 500 response.
  stream.once("open", () => {
    response.writeHead(200, headers);
    stream.pipe(response);
  });
  stream.once("error", () => {
    if (!response.headersSent) {
      sendText(response, 500, "Could not read file");
    } else {
      response.destroy();
    }
  });
  response.on("close", () => stream.destroy());
});

server.listen(port, host, () => {
  console.log(`GlobeHunt running at http://${host}:${port}/`);
});
