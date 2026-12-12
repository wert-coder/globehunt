#!/usr/bin/env node
/* Validation for the generated GlobeHunt dataset. Run with: node tools/test-data.mjs */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const source = readFileSync(resolve(root, "data/globe-data.js"), "utf8");
const coreSource = readFileSync(resolve(root, "js/core.js"), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox, { filename: "globe-data.js" });
vm.runInNewContext(coreSource, sandbox, { filename: "core.js" });
const data = sandbox.window.GH_DATA;
const core = sandbox.window.GH.core;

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

function distance(a, b) {
  const i = data.countries.findIndex((country) => country.id === a);
  const j = data.countries.findIndex((country) => country.id === b);
  if (i < 0 || j < 0) return NaN;
  return data.distances[i][j];
}

console.log("GlobeHunt data validation\n");

check("dataset object present", Boolean(data), data && data.version);
check("197 playable countries", data.countries.length === 197, String(data.countries.length));
check(
  "unique ISO3 ids",
  new Set(data.countries.map((country) => country.id)).size === data.countries.length
);
check(
  "unique country names",
  new Set(data.countries.map((country) => country.name)).size === data.countries.length
);
check(
  "unique ISO2 codes",
  new Set(data.countries.map((country) => country.iso2)).size === data.countries.length
);
check(
  "every country has a flag, continent, subregion and label",
  data.countries.every(
    (country) =>
      country.flag &&
      country.flag.length > 2 &&
      country.continent &&
      country.subregion &&
      Array.isArray(country.label) &&
      country.label.length === 2
  )
);
check(
  "continents match the six playable regions",
  new Set(data.countries.map((country) => country.continent)).size === 6,
  Array.from(new Set(data.countries.map((country) => country.continent))).join(", ")
);
check("China is named China", data.countries.some((country) => country.id === "CHN" && country.name === "China"));

const matrix = data.distances;
check("distance matrix is square", matrix.length === 197 && matrix.every((row) => row.length === 197));
check(
  "self distance is zero",
  matrix.every((row, index) => row[index] === 0)
);
let symmetric = true;
let finite = true;
let nonNegative = true;
let max = 0;
for (let i = 0; i < matrix.length; i += 1) {
  for (let j = 0; j < matrix[i].length; j += 1) {
    const value = matrix[i][j];
    if (!Number.isFinite(value)) finite = false;
    if (value < 0) nonNegative = false;
    if (Math.abs(value - matrix[j][i]) > 0.01) symmetric = false;
    if (value > max) max = value;
  }
}
check("all distances finite", finite);
check("all distances non-negative", nonNegative);
check("distance matrix is symmetric", symmetric);
check("maximum distance is plausible", max > 15000 && max < 21000, `${Math.round(max)} km`);

check("France and Spain share a border", distance("FRA", "ESP") === 0);
check("USA and Canada share a border", distance("USA", "CAN") === 0);
check("Vatican City and Italy share a border", distance("VAT", "ITA") === 0);
check("UK and France are close but not adjacent", distance("GBR", "FRA") > 20 && distance("GBR", "FRA") < 60, `${distance("GBR", "FRA")} km`);
check("Japan and Korea are close", distance("JPN", "KOR") > 20 && distance("JPN", "KOR") < 120, `${distance("JPN", "KOR")} km`);
check("Australia and New Zealand are far apart", distance("AUS", "NZL") > 400, `${distance("AUS", "NZL")} km`);
check("Iceland is isolated", distance("ISL", "GBR") > 500, `${distance("ISL", "GBR")} km`);

const geometryKeys = Object.keys(data.geometry);
check("geometry exists for every country", data.countries.every((country) => data.geometry[country.id]));
check("geometry has no extras", geometryKeys.length === 197, String(geometryKeys.length));
let geometryValid = true;
let vertexCount = 0;
for (const key of geometryKeys) {
  const polygons = data.geometry[key];
  if (!Array.isArray(polygons) || polygons.length === 0) {
    geometryValid = false;
    continue;
  }
  for (const polygon of polygons) {
    if (!Array.isArray(polygon) || polygon.length === 0) {
      geometryValid = false;
      continue;
    }
    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 4) {
        geometryValid = false;
        continue;
      }
      for (const point of ring) {
        vertexCount += 1;
        if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) geometryValid = false;
      }
    }
  }
}
check("all geometry is valid MultiPolygon coordinates", geometryValid, `${vertexCount.toLocaleString()} vertices`);
check("render geometry is reasonably compact", vertexCount > 20000 && vertexCount < 150000, `${vertexCount.toLocaleString()} vertices`);

const fastGeometry = data.geometryFast || {};
const fastKeys = Object.keys(fastGeometry);
let fastValid = true;
let fastVertexCount = 0;
for (const key of fastKeys) {
  const polygons = fastGeometry[key];
  if (!Array.isArray(polygons) || polygons.length === 0) {
    fastValid = false;
    continue;
  }
  for (const polygon of polygons) {
    if (!Array.isArray(polygon) || polygon.length === 0) {
      fastValid = false;
      continue;
    }
    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 4) {
        fastValid = false;
        continue;
      }
      for (const point of ring) {
        fastVertexCount += 1;
        if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) fastValid = false;
      }
    }
  }
}
check(
  "fast geometry exists for every country",
  fastKeys.length === 197 && data.countries.every((country) => fastGeometry[country.id]),
  String(fastKeys.length)
);
check("fast geometry is valid MultiPolygon coordinates", fastValid, `${fastVertexCount.toLocaleString()} vertices`);
check(
  "fast geometry is lighter than the full mesh",
  fastVertexCount > 15000 && fastVertexCount < vertexCount,
  `${fastVertexCount.toLocaleString()} vs ${vertexCount.toLocaleString()} vertices`
);
check("territory context shapes exist", Array.isArray(data.territories) && data.territories.length > 30, `${data.territories.length} territories`);
check(
  "territories have labels and polygons",
  data.territories.every((territory) => territory.name && Array.isArray(territory.label) && territory.polygons.length > 0)
);

const byId = new Map(data.countries.map((country) => [country.id, country]));
function neighbourCount(id) {
  const index = data.countries.findIndex((country) => country.id === id);
  return data.distances[index].filter((value, other) => other !== index && value === 0).length;
}
check("France has 8 land neighbours", neighbourCount("FRA") === 8, String(neighbourCount("FRA")));
check("Russia has 14 land neighbours", neighbourCount("RUS") === 14, String(neighbourCount("RUS")));
check("China has 14 land neighbours", neighbourCount("CHN") === 14, String(neighbourCount("CHN")));
check("Japan has no land neighbours", neighbourCount("JPN") === 0);
check("Vatican City has one land neighbour", neighbourCount("VAT") === 1);
check(
  "stored neighbour counts match the matrix",
  data.countries.every((country) => country.neighbors === neighbourCount(country.id))
);

function dayNumber(key) {
  const [y, m, d] = key.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}
function daily(key) {
  return data.countries[(((dayNumber(key) * 47 + 13) % data.countries.length) + data.countries.length) % data.countries.length];
}
const dates = [];
let cursor = new Date(Date.UTC(2026, 0, 1));
for (let i = 0; i < 365; i += 1) {
  dates.push(cursor.toISOString().slice(0, 10));
  cursor = new Date(cursor.getTime() + 86400000);
}
const picks = dates.map(daily);
check("daily selection is deterministic", daily(dates[0]).id === picks[0].id && daily(dates[100]).id === picks[100].id);
check("daily picks cover many countries", new Set(picks.map((country) => country.id)).size > 150, `${new Set(picks.map((country) => country.id)).size} distinct`);
check("daily picks never repeat on consecutive days", picks.every((country, index) => index === 0 || country.id !== picks[index - 1].id));
check(
  "country order is locale-independent code-unit order",
  data.countries.every((country, index) => index === 0 || data.countries[index - 1].id < country.id)
);
check(
  "core.dailyCountry matches the shipped data formula",
  dates.every((date) => core.dailyCountry(date).id === daily(date).id)
);
const goldenDailies = {
  "2026-01-01": "VEN",
  "2026-06-15": "GHA",
  "2026-12-10": "SLV",
  "2027-01-01": "ATG",
};
const goldenFailures = Object.entries(goldenDailies).filter(
  ([date, id]) => core.dailyCountry(date).id !== id
);
check(
  "known daily answers stay stable",
  goldenFailures.length === 0,
  goldenFailures.map(([date, id]) => `${date}: ${core.dailyCountry(date).id} != ${id}`).join("; ")
);

check("tiny-country flags are set", data.countries.filter((country) => country.tiny).length >= 10, `${data.countries.filter((country) => country.tiny).length} tiny countries`);
const tinyCountries = data.countries.filter((country) => country.tiny);
check(
  "tiny-country flags follow land area rather than label rank",
  tinyCountries.every((country) => country.areaKm2 < 3000) &&
    data.countries.every((country) => country.tiny === (country.areaKm2 < 3000)),
  `${tinyCountries.length} tiny countries`
);
check(
  "large countries with a Natural Earth label rank are not tiny",
  ["GAB", "GTM", "LBN", "UZB", "VNM"].every(
    (id) => !data.countries.find((country) => country.id === id).tiny
  )
);
check("aliases exist for search", data.countries.every((country) => Array.isArray(country.aliases) && country.aliases.length > 0));

const ambiguousAliases = new Set(["s l"]);
const aliasFailures = [];
for (const country of data.countries) {
  const terms = [country.name, country.iso2, country.iso3, ...country.aliases, ...(core.EXTRA_ALIASES[country.id] || [])];
  for (const term of terms) {
    if (ambiguousAliases.has(core.normalize(term))) continue;
    const resolved = core.countryByAlias(term);
    if (!resolved || resolved.id !== country.id) {
      aliasFailures.push(`${country.name}: ${term} -> ${resolved ? resolved.name : "none"}`);
    }
  }
}
check("all unambiguous names and aliases resolve", aliasFailures.length === 0, aliasFailures.slice(0, 3).join("; "));
check("dotted alias B.H. resolves to Bosnia and Herzegovina", core.countryByAlias("B.H.")?.id === "BIH");
check("compact alias BH resolves to Bahrain", core.countryByAlias("BH")?.id === "BHR");
check("dotted alias S.K. resolves to South Korea", core.countryByAlias("S.K.")?.id === "KOR");
check("compact alias SK resolves to Slovakia", core.countryByAlias("SK")?.id === "SVK");
check("ambiguous alias S.L. does not guess a country", core.countryByAlias("S.L.") === null);
check("compact alias SL resolves to Sierra Leone", core.countryByAlias("SL")?.id === "SLE");
check("near miss suggests Germany", core.suggestCountry("Germny")?.id === "DEU");
check("near miss suggests France", core.suggestCountry("Frnace")?.id === "FRA");
check("ambiguous near miss stays unresolved", core.suggestCountry("Jpan") === null);

sandbox.window.localStorage = {
  getItem() {
    throw new Error("storage blocked");
  },
  setItem() {
    throw new Error("storage blocked");
  },
  removeItem() {
    throw new Error("storage blocked");
  },
};
check("storage fallback reports the failed write", core.writeJSON("__probe", { ok: true }) === false);
check("storage fallback reads back its writes", core.readJSON("__probe", null)?.ok === true);
core.removeKey("__probe");
check("storage fallback removes writes", core.readJSON("__probe", null) === null);

check(
  "colour-blind palette differs from the standard palette",
  core.heatColor(1200, false) !== core.heatColor(1200, true)
);
check(
  "heat colours blend between thresholds",
  core.heatColor(400, false) !== core.heatColor(500, false)
);

check("radius is Earth-like", data.radiusKm > 6300 && data.radiusKm < 6400, `${data.radiusKm} km`);
check("data version present", typeof data.version === "string" && data.version.length > 0, data.version);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
