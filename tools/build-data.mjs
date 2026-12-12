#!/usr/bin/env node
/**
 * GlobeHunt data builder.
 *
 * Reads Natural Earth 1:50m country/map-unit GeoJSON (public domain), selects
 * the 197 playable countries (193 UN members + Vatican City, Palestine,
 * Kosovo, Taiwan), excludes remote overseas territories from gameplay the way
 * the original Globle does, and precomputes closest-border geodesic distances.
 *
 * Output: data/globe-data.js  (a plain script so the game also works from file://)
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

// The bundled D3 build is a browser UMD script. Load it in a VM context so the
// build tool can use the exact library version the game ships with.
const d3Sandbox = {};
d3Sandbox.globalThis = d3Sandbox;
vm.createContext(d3Sandbox);
vm.runInContext(
  fs.readFileSync(new URL('../vendor/d3.v7.min.js', import.meta.url), 'utf8'),
  d3Sandbox,
  { filename: 'vendor/d3.v7.min.js' },
);
const d3 = d3Sandbox.d3;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'data', 'source');
const OUT = path.join(ROOT, 'data', 'globe-data.js');
const REPORT = path.join(ROOT, 'data', 'build-report.json');

const EARTH_RADIUS_KM = 6371.0088;
const DATA_VERSION = '2026-12-12.1';

// ---------------------------------------------------------------------------
// The 197 playable countries. 193 UN member states plus Vatican City,
// Palestine, Kosovo and Taiwan. Codes are ISO 3166-1 alpha-3, except Kosovo
// which uses XKX here (Natural Earth uses KOS internally).
// ---------------------------------------------------------------------------
const UN_MEMBERS = `
AFG ALB DZA AND AGO ATG ARG ARM AUS AUT AZE BHS BHR BGD BRB BLR BEL BLZ BEN BTN BOL BIH BWA BRA BRN BGR BFA BDI
CPV KHM CMR CAN CAF TCD CHL CHN COL COM COG COD CRI CIV HRV CUB CYP CZE DNK DJI DMA DOM ECU EGY SLV GNQ ERI EST SWZ ETH
FJI FIN FRA GAB GMB GEO DEU GHA GRC GRD GTM GIN GNB GUY HTI HND HUN ISL IND IDN IRN IRQ IRL ISR ITA JAM JPN JOR KAZ KEN
KIR PRK KOR KWT KGZ LAO LVA LBN LSO LBR LBY LIE LTU LUX MDG MWI MYS MDV MLI MLT MHL MRT MUS MEX FSM MDA MCO MNG MNE MAR
MOZ MMR NAM NRU NPL NLD NZL NIC NER NGA MKD NOR OMN PAK PLW PAN PNG PRY PER PHL POL PRT QAT ROU RUS RWA KNA LCA VCT WSM
SMR STP SAU SEN SRB SYC SLE SGP SVK SVN SLB SOM ZAF SSD ESP LKA SDN SUR SWE CHE SYR TJK TZA THA TLS TGO TON TTO TUN
TUR TKM TUV UGA UKR ARE GBR USA URY UZB VUT VEN VNM YEM ZMB ZWE
`.trim().split(/\s+/);

const EXTRA = ['VAT', 'PSE', 'KOS', 'TWN'];
const TARGET_CODES = [...UN_MEMBERS, ...EXTRA];

// Friendly English display names. Everything else uses Natural Earth's NAME_EN.
const DISPLAY = {
  USA: 'United States',
  GBR: 'United Kingdom',
  CHN: 'China',
  CZE: 'Czechia',
  TLS: 'Timor-Leste',
  CPV: 'Cabo Verde',
  GMB: 'Gambia',
  BHS: 'Bahamas',
  CIV: "Côte d'Ivoire",
  COD: 'Democratic Republic of the Congo',
  COG: 'Republic of the Congo',
  TUR: 'Türkiye',
  FSM: 'Micronesia',
  VAT: 'Vatican City',
  STP: 'São Tomé and Príncipe',
  SWZ: 'Eswatini',
  KOR: 'South Korea',
  PRK: 'North Korea',
  TWN: 'Taiwan',
  PSE: 'Palestine',
  XKX: 'Kosovo',
  TZA: 'Tanzania',
  BOL: 'Bolivia',
  VEN: 'Venezuela',
  IRN: 'Iran',
  LAO: 'Laos',
  SYR: 'Syria',
  RUS: 'Russia',
  MDA: 'Moldova',
  BRN: 'Brunei',
  VNM: 'Vietnam',
  MKD: 'North Macedonia',
  SSD: 'South Sudan',
  CAF: 'Central African Republic',
  DOM: 'Dominican Republic',
  GNQ: 'Equatorial Guinea',
  GNB: 'Guinea-Bissau',
  KNA: 'Saint Kitts and Nevis',
  LCA: 'Saint Lucia',
  VCT: 'Saint Vincent and the Grenadines',
  ATG: 'Antigua and Barbuda',
  BIH: 'Bosnia and Herzegovina',
  TTO: 'Trinidad and Tobago',
  ARE: 'United Arab Emirates',
  SAU: 'Saudi Arabia',
  NZL: 'New Zealand',
  ZAF: 'South Africa',
};

// Natural Earth has a couple of territories in the "Seven seas" continent.
const CONTINENT_FIX = {
  MDV: 'Asia',
  MUS: 'Africa',
  SYC: 'Africa',
};

// ISO alpha-2 overrides for countries Natural Earth leaves blank.
const ISO2 = {
  FRA: 'FR',
  NOR: 'NO',
  XKX: 'XK',
  TWN: 'TW',
};

// Extra search aliases. Facts / common names only.
const ALIASES = {
  USA: ['US', 'USA', 'United States of America', 'America', 'U.S.', 'U.S.A.'],
  GBR: ['UK', 'U.K.', 'Britain', 'Great Britain', 'England'],
  ARE: ['UAE', 'U.A.E.', 'Emirates'],
  COD: ['DRC', 'DR Congo', 'Congo-Kinshasa', 'Zaire'],
  COG: ['Congo-Brazzaville', 'Congo'],
  CZE: ['Czech Republic', 'Česko'],
  MMR: ['Burma'],
  NLD: ['Holland', 'Nederland'],
  SWZ: ['Swaziland', 'eSwatini'],
  TLS: ['East Timor'],
  CPV: ['Cape Verde'],
  CIV: ['Ivory Coast'],
  TUR: ['Turkey'],
  DEU: ['Deutschland'],
  ESP: ['España'],
  ITA: ['Italia'],
  BRA: ['Brasil'],
  MEX: ['México'],
  CHN: ['PRC', "People's Republic of China"],
  IND: ['Bharat'],
  GRC: ['Hellas'],
  CHE: ['Schweiz', 'Suisse', 'Svizzera'],
  NOR: ['Norge'],
  DNK: ['Danmark'],
  FIN: ['Suomi'],
  POL: ['Polska'],
  IRL: ['Éire'],
  ISL: ['Ísland'],
  HRV: ['Hrvatska'],
  SRB: ['Srbija'],
  ROU: ['România'],
  HUN: ['Magyarország'],
  THA: ['Siam'],
  KHM: ['Kampuchea'],
  LKA: ['Ceylon'],
  BFA: ['Upper Volta'],
  BEN: ['Dahomey'],
  GHA: ['Gold Coast'],
  ETH: ['Abyssinia'],
  IRN: ['Persia', 'Islamic Republic of Iran'],
  SYR: ['Syrian Arab Republic'],
  LAO: ['Lao PDR', 'Lao'],
  VNM: ['Viet Nam'],
  BRN: ['Brunei Darussalam'],
  BOL: ['Plurinational State of Bolivia'],
  VEN: ['Bolivarian Republic of Venezuela'],
  TZA: ['United Republic of Tanzania'],
  MDA: ['Republic of Moldova'],
  MKD: ['Macedonia'],
  PSE: ['Palestinian Territories', 'State of Palestine', 'West Bank', 'Gaza'],
  TWN: ['Chinese Taipei', 'Republic of China'],
  XKX: ['Republic of Kosovo'],
  FSM: ['Federated States of Micronesia', 'FSM'],
  KNA: ['St Kitts and Nevis', 'St. Kitts and Nevis', 'St. Kitts'],
  LCA: ['St Lucia', 'St. Lucia'],
  VCT: ['St Vincent', 'St. Vincent and the Grenadines', 'St. Vincent'],
  ATG: ['Antigua'],
  TTO: ['Trinidad'],
  BIH: ['Bosnia'],
  CAF: ['CAR'],
  SSD: ['S. Sudan'],
  GNQ: ['Eq. Guinea'],
  GNB: ['Guinea Bissau'],
  DOM: ['Dominican Rep.'],
  SLB: ['Solomons'],
  MHL: ['Marshalls'],
  PNG: ['PNG'],
  NZL: ['Aotearoa'],
  ZAF: ['RSA'],
  SAU: ['KSA'],
  RUS: ['Russian Federation'],
  KOR: ['Korea', 'Republic of Korea', 'ROK'],
  PRK: ['DPRK', 'Democratic People\'s Republic of Korea'],
  VAT: ['Vatican', 'Holy See'],
  ZWE: ['Rhodesia'],
  NAM: ['South West Africa'],
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function normalizeSearch(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function flagEmoji(iso2) {
  if (!iso2 || iso2.length !== 2 || !/^[A-Za-z]{2}$/.test(iso2)) return '🌐';
  return String.fromCodePoint(
    ...[...iso2.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
  );
}

function polygonsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function ringArea(ring) {
  // Planar shoelace approximation, only used to spot tiny rings.
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return Math.abs(sum) / 2;
}

function ringBbox(ring) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

// Douglas-Peucker for an open polyline.
function simplifyLine(points, tolerance) {
  if (points.length <= 2) return points;
  const sqTol = tolerance * tolerance;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxDist = -1;
    let index = -1;
    const [x1, y1] = points[first];
    const [x2, y2] = points[last];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const denom = dx * dx + dy * dy;
    for (let i = first + 1; i < last; i++) {
      const [x, y] = points[i];
      let dist;
      if (denom === 0) {
        dist = (x - x1) ** 2 + (y - y1) ** 2;
      } else {
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / denom));
        const px = x1 + t * dx;
        const py = y1 + t * dy;
        dist = (x - px) ** 2 + (y - py) ** 2;
      }
      if (dist > maxDist) {
        maxDist = dist;
        index = i;
      }
    }
    if (maxDist > sqTol && index > 0) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// Simplify a closed ring without collapsing it.
function simplifyRing(ring, tolerance) {
  if (ring.length <= 4) return ring;
  const closed = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
  const pts = closed ? ring.slice(0, -1) : ring.slice();
  if (pts.length <= 4) return ring;
  const [minX, minY, maxX, maxY] = ringBbox(pts);
  // Skip antimeridian-spanning rings and very small shapes.
  if (maxX - minX > 180 || maxY - minY > 180) return ring;
  if (maxX - minX < 0.18 || maxY - minY < 0.18) return ring;
  if (ringArea(ring) < 0.0008) return ring;

  let far = 0;
  let maxD = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > maxD) { maxD = d; far = i; }
  }
  if (far === 0) return ring;
  const firstHalf = simplifyLine(pts.slice(0, far + 1), tolerance);
  const secondHalf = simplifyLine([...pts.slice(far), pts[0]], tolerance);
  const out = [...firstHalf.slice(0, -1), ...secondHalf];
  if (out.length < 4) return ring;
  // Re-close.
  if (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1]) {
    out.push(out[0]);
  }
  return out;
}

function roundRing(ring, precision) {
  const factor = 10 ** precision;
  const out = [];
  let prev = null;
  for (const [x, y] of ring) {
    const p = [Math.round(x * factor) / factor, Math.round(y * factor) / factor];
    if (!prev || p[0] !== prev[0] || p[1] !== prev[1]) out.push(p);
    prev = p;
  }
  if (out.length) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) out.push(first);
  }
  return out;
}

function simplifyPolygons(polygons, tolerance, precision) {
  const out = [];
  for (const polygon of polygons) {
    const rings = [];
    for (const ring of polygon) {
      const simplified = simplifyRing(ring, tolerance);
      const rounded = roundRing(simplified, precision);
      if (rounded.length >= 4) rings.push(rounded);
    }
    if (rings.length) out.push(rings);
  }
  return out;
}

// Convert lon/lat degrees to a 3D unit vector.
function toVec(lon, lat) {
  const l = (lon * Math.PI) / 180;
  const p = (lat * Math.PI) / 180;
  const cp = Math.cos(p);
  return [cp * Math.cos(l), cp * Math.sin(l), Math.sin(p)];
}

// Great-circle interpolation in 3D, used to densify long border segments.
function slerp(a, b, t) {
  const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const omega = Math.acos(dot);
  if (omega < 1e-9) return a.slice();
  const s = Math.sin(omega);
  const ca = Math.sin((1 - t) * omega) / s;
  const cb = Math.sin(t * omega) / s;
  return [a[0] * ca + b[0] * cb, a[1] * ca + b[1] * cb, a[2] * ca + b[2] * cb];
}

function boundaryPoints(polygons, maxSegmentKm = 20) {
  const points = [];
  const maxAngle = maxSegmentKm / EARTH_RADIUS_KM;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      if (ring.length < 2) continue;
      for (let i = 0; i < ring.length - 1; i++) {
        const [lon1, lat1] = ring[i];
        const [lon2, lat2] = ring[i + 1];
        const a = toVec(lon1, lat1);
        const b = toVec(lon2, lat2);
        const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
        const angle = Math.acos(dot);
        points.push(a);
        const steps = Math.min(60, Math.ceil(angle / maxAngle));
        for (let s = 1; s < steps; s++) points.push(slerp(a, b, s / steps));
      }
      // The final ring coordinate is the first point; no need to add it again.
    }
  }
  return points;
}

function buildKd(points, depth = 0) {
  if (!points.length) return null;
  const axis = depth % 3;
  const sorted = points.slice().sort((a, b) => a[axis] - b[axis]);
  const mid = sorted.length >> 1;
  return {
    point: sorted[mid],
    axis,
    left: buildKd(sorted.slice(0, mid), depth + 1),
    right: buildKd(sorted.slice(mid + 1), depth + 1),
  };
}

function nearestDistSq(node, q, best = Infinity) {
  if (!node) return best;
  const [x, y, z] = node.point;
  const dx = q[0] - x;
  const dy = q[1] - y;
  const dz = q[2] - z;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 < best) best = d2;
  const diff = q[node.axis] - node.point[node.axis];
  const near = diff < 0 ? node.left : node.right;
  const far = diff < 0 ? node.right : node.left;
  best = nearestDistSq(near, q, best);
  if (diff * diff < best) best = nearestDistSq(far, q, best);
  return best;
}

function chordToKm(d2) {
  const chord = Math.sqrt(d2);
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, chord / 2));
}

// ---------------------------------------------------------------------------
// Load data
// ---------------------------------------------------------------------------
console.log('Loading Natural Earth data...');
const countriesGeo = readJson(path.join(SOURCE, 'ne_50m_admin_0_countries.geojson'));
const unitsGeo = readJson(path.join(SOURCE, 'ne_50m_admin_0_map_units.geojson'));

const countryFeatures = countriesGeo.features;
const unitFeatures = unitsGeo.features;

function findCountryFeature(code) {
  let f = countryFeatures.find((x) => x.properties.ISO_A3 === code);
  if (!f) f = countryFeatures.find((x) => x.properties.ADM0_A3 === code);
  if (!f && code === 'KOS') f = countryFeatures.find((x) => x.properties.ADM0_A3 === 'KOS');
  if (!f && code === 'XKX') f = countryFeatures.find((x) => x.properties.ADM0_A3 === 'KOS');
  return f;
}

const selectedUnitIds = new Set();
const targets = [];

console.log(`Selecting ${TARGET_CODES.length} playable countries...`);
for (const code of TARGET_CODES) {
  const feature = findCountryFeature(code);
  if (!feature) throw new Error(`Missing Natural Earth country feature for ${code}`);
  const p = feature.properties;
  const id = code === 'KOS' ? 'XKX' : code;
  const adm0 = p.ADM0_A3;
  const iso3 = p.ISO_A3 && p.ISO_A3 !== '-99' ? p.ISO_A3 : id;
  const displayName = DISPLAY[id] || p.NAME_EN || p.NAME;

  const units = unitFeatures.filter((u) => {
    const up = u.properties;
    if (up.ADM0_A3 !== adm0) return false;
    if (up.TYPE === 'Dependency') return false;
    const iso = up.ISO_A3;
    return iso === '-99' || iso === iso3 || iso === id || (code === 'KOS' && iso === '-99');
  });

  if (!units.length) {
    throw new Error(`No map units found for ${id} (ADM0 ${adm0})`);
  }

  for (const u of units) selectedUnitIds.add(u.properties.NE_ID);

  const polygons = units.flatMap((u) => polygonsOf(u.geometry));
  if (!polygons.length) throw new Error(`No geometry for ${id}`);

  // Label point from the country feature, which is designed for map labels.
  const label = [p.LABEL_X, p.LABEL_Y];
  if (!Number.isFinite(label[0]) || !Number.isFinite(label[1])) {
    throw new Error(`Missing label point for ${id}`);
  }

  const iso2 = ISO2[id] || (p.ISO_A2 && !p.ISO_A2.includes('-') ? p.ISO_A2 : '');
  const continent = CONTINENT_FIX[id] || p.CONTINENT;
  const areaKm2 = d3.geoArea({ type: 'MultiPolygon', coordinates: polygons }) * EARTH_RADIUS_KM ** 2;

  const aliasSet = new Set();
  const addAlias = (value) => {
    if (!value) return;
    const s = String(value).trim();
    if (s.length < 2 || s === '-99') return;
    aliasSet.add(s);
  };
  addAlias(displayName);
  addAlias(p.NAME);
  addAlias(p.NAME_EN);
  addAlias(p.ADMIN);
  addAlias(p.NAME_LONG);
  addAlias(p.FORMAL_EN);
  addAlias(p.NAME_ALT);
  addAlias(p.ABBREV);
  addAlias(iso3);
  addAlias(iso2);
  for (const a of ALIASES[id] || []) addAlias(a);

  targets.push({
    id,
    name: displayName,
    iso2,
    iso3,
    flag: flagEmoji(iso2),
    continent,
    subregion: p.SUBREGION,
    label,
    // Natural Earth's TINY field is a label-placement rank, not a size flag;
    // large countries such as Gabon and Uzbekistan carry a rank too. Drive
    // the game's zoom treatment from land area instead. 3,000 km² keeps
    // Luxembourg and Samoa in the microstate treatment.
    tiny: areaKm2 < 3000,
    areaKm2: Math.round(areaKm2),
    aliases: [...aliasSet],
    polygons,
    units: units.map((u) => u.properties.NAME),
  });
}

// Sort by id for a stable daily-country order. Daily answers index into this
// array, so compare code units rather than using localeCompare(), whose result
// depends on the build machine's locale and ICU data.
targets.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

console.log('Selected countries:', targets.length);
const dupes = new Set();
for (const t of targets) {
  if (dupes.has(t.id)) throw new Error(`Duplicate country id ${t.id}`);
  dupes.add(t.id);
}

// ---------------------------------------------------------------------------
// Distances
// ---------------------------------------------------------------------------
console.log('Densifying borders and building KD-trees...');
const pointsByCountry = new Map();
const treesByCountry = new Map();
let totalPoints = 0;
for (const t of targets) {
  const pts = boundaryPoints(t.polygons, 18);
  totalPoints += pts.length;
  pointsByCountry.set(t.id, pts);
  treesByCountry.set(t.id, buildKd(pts));
}
console.log(`Boundary points (densified): ${totalPoints.toLocaleString()}`);

console.log('Computing all-pairs closest-border distances...');
const n = targets.length;
const distances = Array.from({ length: n }, () => new Array(n).fill(0));
const startTime = Date.now();

for (let i = 0; i < n; i++) {
  const a = targets[i];
  const aPts = pointsByCountry.get(a.id);
  for (let j = i + 1; j < n; j++) {
    const b = targets[j];
    const bPts = pointsByCountry.get(b.id);
    let queryPts, tree;
    if (aPts.length <= bPts.length) {
      queryPts = aPts;
      tree = treesByCountry.get(b.id);
    } else {
      queryPts = bPts;
      tree = treesByCountry.get(a.id);
    }
    let best = Infinity;
    for (let k = 0; k < queryPts.length; k++) {
      const d2 = nearestDistSq(tree, queryPts[k], best);
      if (d2 < best) best = d2;
    }
    let km = chordToKm(best);
    // Natural Earth borders are occasionally a few metres apart; treat
    // anything under 1.25 km as a shared land border.
    if (km < 1.25) km = 0;
    const rounded = Math.round(km);
    distances[i][j] = rounded;
    distances[j][i] = rounded;
  }
  if ((i + 1) % 20 === 0) {
    console.log(`  ${i + 1}/${n} countries...`);
  }
}
console.log(`Distance matrix computed in ${((Date.now() - startTime) / 1000).toFixed(1)}s`);

// Neighbour counts from the matrix.
for (let i = 0; i < n; i++) {
  targets[i].neighbors = distances[i].filter((d, j) => j !== i && d === 0).length;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
function distanceBetween(idA, idB) {
  const i = targets.findIndex((t) => t.id === idA);
  const j = targets.findIndex((t) => t.id === idB);
  return distances[i][j];
}

const checks = [
  ['FRA', 'ESP', 0],
  ['FRA', 'DEU', 0],
  ['USA', 'CAN', 0],
  ['USA', 'MEX', 0],
  ['BRA', 'ARG', 0],
  ['RUS', 'CHN', 0],
  ['IND', 'PAK', 0],
  ['GBR', 'IRL', 0],
  ['VAT', 'ITA', 0],
  ['LSO', 'ZAF', 0],
  ['GBR', 'FRA', null],
  ['JPN', 'KOR', null],
  ['RUS', 'JPN', null],
  ['AUS', 'NZL', null],
  ['ISL', 'GBR', null],
];
console.log('Known distance checks:');
const checkResults = [];
for (const [a, b, expected] of checks) {
  const actual = distanceBetween(a, b);
  const ok = expected === null ? true : actual === expected;
  checkResults.push({ a, b, expected, actual, ok });
  console.log(`  ${a}-${b}: ${actual} km${expected !== null ? ` (expected ${expected})` : ''}${ok ? '' : '  <-- MISMATCH'}`);
}

const bad = checkResults.filter((c) => !c.ok);
if (bad.length) throw new Error(`Distance validation failed: ${JSON.stringify(bad)}`);

// Print some neighbour counts.
for (const id of ['FRA', 'GBR', 'USA', 'RUS', 'CHN', 'BRA', 'IND', 'JPN', 'AUS', 'ISL', 'VAT']) {
  const t = targets.find((x) => x.id === id);
  console.log(`  ${t.name}: ${t.neighbors} land neighbour(s)`);
}

// ---------------------------------------------------------------------------
// Simplify for rendering
// ---------------------------------------------------------------------------
console.log('Simplifying geometry for the browser...');
const geometry = {};
const geometryFast = {};
let renderPoints = 0;
let renderPointsFast = 0;
const roundGeometry = (polygons) =>
  polygons.map((polygon) =>
    polygon.map((ring) =>
      ring.map(([lon, lat]) => [Math.round(lon * 1000) / 1000, Math.round(lat * 1000) / 1000]),
    ),
  );
for (const t of targets) {
  const simplified = simplifyPolygons(t.polygons, 0.01, 3);
  if (!simplified.length) throw new Error(`Simplified geometry vanished for ${t.id}`);
  geometry[t.id] = simplified;
  for (const poly of simplified) for (const ring of poly) renderPoints += ring.length;

  // A second, lighter mesh is used only while the globe is moving. The full
  // mesh is restored as soon as the view settles, so crisp coastlines are
  // preserved at rest without making drags and the idle spin expensive.
  const fast = roundGeometry(simplifyPolygons(t.polygons, 0.08, 2));
  if (!fast.length) throw new Error(`Fast geometry vanished for ${t.id}`);
  geometryFast[t.id] = fast;
  for (const poly of fast) for (const ring of poly) renderPointsFast += ring.length;
}
console.log(
  `Render vertices: ${renderPoints.toLocaleString()} full / ${renderPointsFast.toLocaleString()} fast (from ${totalPoints.toLocaleString()} boundary points)`,
);

// Territories / non-playable land, used as grey context on the globe.
const territories = [];
for (const u of unitFeatures) {
  if (selectedUnitIds.has(u.properties.NE_ID)) continue;
  const p = u.properties;
  const polys = simplifyPolygons(polygonsOf(u.geometry), 0.025, 2);
  if (!polys.length) continue;
  territories.push({
    name: p.NAME_LONG || p.NAME,
    label: [p.LABEL_X, p.LABEL_Y],
    polygons: polys,
  });
}
console.log(`Territories / context shapes: ${territories.length}`);

// ---------------------------------------------------------------------------
// Write output
// ---------------------------------------------------------------------------
const output = {
  version: DATA_VERSION,
  generatedAt: new Date().toISOString(),
  source: 'Natural Earth 1:50m Admin 0 Countries / Map Units (public domain)',
  radiusKm: EARTH_RADIUS_KM,
  countries: targets.map((t) => ({
    id: t.id,
    name: t.name,
    iso2: t.iso2,
    iso3: t.iso3,
    flag: t.flag,
    continent: t.continent,
    subregion: t.subregion,
    label: t.label,
    tiny: t.tiny,
    areaKm2: t.areaKm2,
    neighbors: t.neighbors,
    aliases: t.aliases,
  })),
  distances,
  geometry,
  geometryFast,
  territories: territories.map((t) => ({
    name: t.name,
    label: t.label,
    polygons: t.polygons,
  })),
};

const js = `/* GlobeHunt data — generated by tools/build-data.mjs. Do not edit by hand. */\nwindow.GH_DATA = ${JSON.stringify(output)};\n`;
fs.writeFileSync(OUT, js);
fs.writeFileSync(REPORT, JSON.stringify({
  generatedAt: output.generatedAt,
  version: DATA_VERSION,
  countries: targets.length,
  territories: territories.length,
  boundaryPoints: totalPoints,
  renderPoints,
  renderPointsFast,
  sizeBytes: fs.statSync(OUT).size,
  knownChecks: checkResults,
  countriesWithoutNeighbors: targets.filter((t) => t.neighbors === 0).map((t) => t.name),
}, null, 2));

console.log(`\nWrote ${OUT} (${(fs.statSync(OUT).size / 1024 / 1024).toFixed(2)} MB)`);
console.log(`Wrote ${REPORT}`);
