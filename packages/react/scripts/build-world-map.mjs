/**
 * Makes src/worldMapData.ts from Natural Earth (public domain). Run it by hand to change the map:
 *
 *   node packages/react/scripts/build-world-map.mjs
 *
 * It downloads the pinned source, checks its hash, simplifies the borders with mapshaper
 * (MPL-2.0, a tool run through npx; none of it is shipped) and adds the names that match a country.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "v5.1.2";
const SOURCE = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${VERSION}/geojson/ne_50m_admin_0_countries.geojson`;
const SHA256 = "3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb";
/** Share of the source's points kept. */
const KEEP = "8%";

/** Shown names, by Natural Earth's ADM0_A3, where its NAME_LONG is not the usual English one. */
const NAMES = {
  BRN: "Brunei",
  COG: "Republic of the Congo",
  CPV: "Cape Verde",
  CZE: "Czechia",
  FLK: "Falkland Islands",
  FRO: "Faroe Islands",
  FSM: "Micronesia",
  GMB: "Gambia",
  HMD: "Heard Island and McDonald Islands",
  KOR: "South Korea",
  LAO: "Laos",
  PRK: "North Korea",
  RUS: "Russia",
  STP: "São Tomé and Príncipe",
  SWZ: "Eswatini",
  WLF: "Wallis and Futuna",
};

/** Common spellings Natural Earth does not have: ISO 3166 short names, older names, abbreviations. */
const ALIASES = {
  ARE: ["UAE"],
  BOL: ["Bolivia, Plurinational State of", "Bolivia (Plurinational State of)"],
  CIV: ["Ivory Coast"],
  COD: [
    "DR Congo",
    "DRC",
    "Congo, the Democratic Republic of the",
    "Congo, Democratic Republic of the",
    "Congo-Kinshasa",
  ],
  COG: ["Congo-Brazzaville"],
  CPV: ["Cabo Verde"],
  FLK: ["Falkland Islands (Malvinas)"],
  FSM: ["Micronesia (Federated States of)", "Micronesia, Fed. Sts."],
  GBR: ["UK", "U.K.", "Great Britain", "Britain"],
  GRC: ["EL"],
  HKG: ["Hong Kong SAR"],
  IRL: ["Republic of Ireland"],
  IRN: ["Iran, Islamic Republic of", "Iran (Islamic Republic of)"],
  KOR: ["Korea, Republic of", "Korea (Republic of)"],
  KOS: ["XKX"],
  LAO: ["Lao People's Democratic Republic"],
  MAC: ["Macau SAR"],
  IOA: ["CX", "CXR", "Christmas Island", "CC", "CCK", "Cocos (Keeling) Islands", "Cocos Islands"],
  MAF: ["Saint Martin (French part)"],
  MDA: ["Moldova, Republic of", "Moldova (Republic of)", "Republic of Moldova"],
  MKD: ["Macedonia", "FYROM", "Macedonia, the former Yugoslav Republic of"],
  MMR: ["Burma"],
  NLD: ["The Netherlands", "Holland", "Netherlands, Kingdom of the"],
  PRK: [
    "DPRK",
    "Korea, Democratic People's Republic of",
    "Korea (Democratic People's Republic of)",
  ],
  PSX: ["Palestine, State of", "State of Palestine"],
  SHN: ["Saint Helena, Ascension and Tristan da Cunha"],
  SWZ: ["Swaziland"],
  SYR: ["Syrian Arab Republic"],
  TLS: ["Timor Leste"],
  TUR: ["Turkey", "Türkiye"],
  TWN: ["Taiwan, Province of China"],
  TZA: ["Tanzania, United Republic of", "Tanzania (United Republic of)"],
  USA: ["United States of America", "U.S.", "U.S.A."],
  VAT: ["Holy See", "Holy See (Vatican City State)", "Vatican City"],
  VEN: ["Venezuela, Bolivarian Republic of", "Venezuela (Bolivarian Republic of)"],
  VGB: ["Virgin Islands, British", "Virgin Islands (British)"],
  VIR: ["Virgin Islands, U.S.", "Virgin Islands (U.S.)"],
  VNM: ["Viet Nam"],
};

/**
 * Antarctica takes a quarter of the map and is rarely in the data. The Ashmore and Cartier Islands
 * are uninhabited and too small to keep a shape at this precision.
 */
const LEFT_OUT = ["ATA", "ATC"];
/** Islands with Australia's ISO codes: "AU" must mean the mainland. */
const NO_CODES = "IOA";

const response = await fetch(SOURCE);
if (!response.ok) throw new Error(`${SOURCE}: ${response.status}`);
const source = Buffer.from(await response.arrayBuffer());
const hash = createHash("sha256").update(source).digest("hex");
if (hash !== SHA256) throw new Error(`Unexpected source: sha256 ${hash}`);

const dir = mkdtempSync(join(tmpdir(), "tauler-map-"));
let topology;
try {
  writeFileSync(join(dir, "countries.json"), source);
  // Islands are split off while simplifying, so that each keeps a shape.
  execFileSync(
    `npx --yes mapshaper@0.8.23 countries.json -filter-fields ADM0_A3 -explode -simplify ${KEEP} keep-shapes weighted -dissolve ADM0_A3 -o out.json format=topojson quantization=10000`,
    { cwd: dir, shell: true, stdio: "inherit" },
  );
  topology = JSON.parse(readFileSync(join(dir, "out.json"), "utf8"));
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const countries = new Map(
  JSON.parse(source.toString("utf8")).features.map(({ properties: p }) => [p.ADM0_A3, p]),
);
const shapes = Object.values(topology.objects)[0].geometries.filter(
  (g) => !LEFT_OUT.includes(g.properties.ADM0_A3),
);
const geometries = shapes.map((geometry) => {
  const id = geometry.properties.ADM0_A3;
  if (!geometry.arcs) throw new Error(`${id} lost its shape.`);
  const p = countries.get(id);
  const name = NAMES[id] ?? p.NAME_LONG;
  const aliases = [
    ...(id === NO_CODES ? [] : [p.ISO_A2_EH, p.ISO_A3_EH].filter((c) => c !== "-99")),
    ...[p.NAME, p.NAME_LONG, p.NAME_EN, p.ADMIN, p.FORMAL_EN],
    // Natural Earth sorts the Siachen Glacier under "Kashmir", which is far larger.
    ...(id === "KAS" ? [] : [p.NAME_SORT]),
    ...(ALIASES[id] ?? []),
  ].filter((alias) => alias && alias !== name);
  return { type: geometry.type, arcs: geometry.arcs, name, aliases: [...new Set(aliases)] };
});
geometries.sort((a, b) => (a.name < b.name ? -1 : 1));

const { transform, arcs } = topology;
const json = JSON.stringify({ transform, arcs, geometries });
if (/[`\\]|\$\{/.test(json)) throw new Error("The data needs escaping.");
writeFileSync(
  fileURLToPath(new URL("../src/worldMapData.ts", import.meta.url)),
  `// Generated by scripts/build-world-map.mjs: do not edit.
// Source: Natural Earth ${VERSION}, 1:50m "Admin 0 – Countries" (naturalearthdata.com), public domain.
// Simplified to ${KEEP} of its points; names and codes of each country added as aliases.
import type { WorldTopology } from "./worldMap.js";

export const topology: WorldTopology = JSON.parse(
  \`${json}\`,
);
`,
);
console.log(`${geometries.length} countries, ${json.length} characters`);
