import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GEONAMES_DIR = path.join(ROOT, 'data', 'geonames');
const COUNTRY_FILE = path.join(GEONAMES_DIR, 'countryInfo.txt');
const CITIES_FILE = path.join(GEONAMES_DIR, 'cities1000.txt');
const OUT_FILE = path.join(ROOT, 'data', 'world-cities.tsv');
const META_FILE = path.join(ROOT, 'data', 'world-cities-meta.json');

// Official Antarctic research stations & remote polar outposts (not always in cities1000 due to seasonal pop < 1000)
const POLAR_AND_REMOTE_STATIONS = [
  ['9900001', 'McMurdo Station', 'AQ', 'Antarctica', 'AN', -77.8419, 166.6863, 850, 10],
  ['9900002', 'Amundsen-Scott South Pole', 'AQ', 'Antarctica', 'AN', -89.99, 0.0, 150, 2835],
  ['9900003', 'Vostok Station', 'AQ', 'Antarctica', 'AN', -78.4645, 106.8373, 30, 3488],
  ['9900004', 'Concordia Station', 'AQ', 'Antarctica', 'AN', -75.1, 123.35, 60, 3233],
  ['9900005', 'Rothera Research Station', 'AQ', 'Antarctica', 'AN', -67.5681, -68.1264, 100, 16],
  ['9900006', 'Esperanza Base', 'AQ', 'Antarctica', 'AN', -63.3981, -56.9973, 55, 24],
  ['9900007', 'Marambio Base', 'AQ', 'Antarctica', 'AN', -64.2406, -56.6308, 70, 198],
  ['9900008', 'Halley VI Station', 'AQ', 'Antarctica', 'AN', -75.568, -25.514, 70, 30],
  ['9900009', 'Mawson Station', 'AQ', 'Antarctica', 'AN', -67.6027, 62.8738, 45, 15],
  ['9900010', 'Davis Station', 'AQ', 'Antarctica', 'AN', -68.5762, 77.9696, 70, 18],
  ['9900011', 'Casey Station', 'AQ', 'Antarctica', 'AN', -66.2823, 110.5285, 90, 42],
  ['9900012', 'Dumont d\'Urville', 'AQ', 'Antarctica', 'AN', -66.6628, 140.0014, 80, 43],
  ['9900013', 'Syowa Station', 'AQ', 'Antarctica', 'AN', -69.0042, 39.5819, 65, 29],
  ['9900014', 'Troll Research Station', 'AQ', 'Antarctica', 'AN', -72.0114, 2.535, 40, 1270],
  ['9900015', 'Neumayer-Station III', 'AQ', 'Antarctica', 'AN', -70.6744, -8.2742, 50, 43],
  ['9900016', 'Palmer Station', 'AQ', 'Antarctica', 'AN', -64.7743, -64.0531, 44, 10],
  ['9900017', 'Scott Base', 'AQ', 'Antarctica', 'AN', -77.8492, 166.7683, 85, 10],
  ['9900018', 'Villa Las Estrellas', 'AQ', 'Antarctica', 'AN', -62.2008, -58.9639, 100, 15],
  ['9900019', 'Vernadsky Research Base', 'AQ', 'Antarctica', 'AN', -65.2456, -64.2575, 12, 8],
  ['9900020', 'SANAE IV', 'AQ', 'Antarctica', 'AN', -71.6728, -2.8403, 80, 856],
  ['9900021', 'Bharati Station', 'AQ', 'Antarctica', 'AN', -69.4067, 76.1872, 47, 35],
  ['9900022', 'Maitri Station', 'AQ', 'Antarctica', 'AN', -70.7667, 11.7333, 45, 117],
  ['9900023', 'Zhongshan Station', 'AQ', 'Antarctica', 'AN', -69.3733, 76.3722, 60, 15],
  ['9900024', 'Great Wall Station', 'AQ', 'Antarctica', 'AN', -62.2167, -58.9622, 40, 10],
  ['9900025', 'Jang Bogo Station', 'AQ', 'Antarctica', 'AN', -74.6239, 164.2286, 60, 36],
  ['9900026', 'Princess Elisabeth Antarctica', 'AQ', 'Antarctica', 'AN', -71.9499, 23.347, 40, 1382],
  ['9900027', 'Bellingshausen Station', 'AQ', 'Antarctica', 'AN', -62.1981, -58.9606, 25, 16],
  ['9900028', 'Mirny Station', 'AQ', 'Antarctica', 'AN', -66.5528, 93.0094, 50, 35],
  ['9900029', 'Dome Fuji Station', 'AQ', 'Antarctica', 'AN', -77.3167, 39.7033, 15, 3810],
  ['9900030', 'Kunlun Station', 'AQ', 'Antarctica', 'AN', -80.4167, 77.1167, 25, 4087],
  ['9900031', 'Oymyakon', 'RU', 'Russia', 'AS', 63.4641, 142.7737, 500, 745],
  ['9900032', 'Alert', 'CA', 'Canada', 'NA', 82.5018, -62.3481, 62, 30],
  ['9900033', 'Ny-Ålesund', 'SJ', 'Svalbard and Jan Mayen', 'EU', 78.9235, 11.9099, 45, 8],
  ['9900034', 'Station Nord', 'GL', 'Greenland', 'NA', 81.6, -16.6667, 10, 36],
  ['9900035', 'Ittoqqortoormiit', 'GL', 'Greenland', 'NA', 70.4846, -21.9622, 350, 20],
  ['9900036', 'Qaanaaq', 'GL', 'Greenland', 'NA', 77.4667, -69.2333, 646, 16],
  ['9900037', 'Tristan da Cunha', 'SH', 'Saint Helena', 'AF', -37.0676, -12.3116, 250, 42],
  ['9900038', 'Adamstown', 'PN', 'Pitcairn', 'OC', -25.066, -130.1015, 47, 100],
  ['9900039', 'Grytviken', 'GS', 'South Georgia and South Sandwich Islands', 'AN', -54.2811, -36.5092, 20, 10],
  ['9900040', 'Port-aux-Français', 'TF', 'French Southern Territories', 'AN', -49.3492, 70.2194, 60, 29],
];

// 1. Parse countryInfo.txt -> ISO2 -> { name, continent }
const countries = new Map();
const countryLines = fs.readFileSync(COUNTRY_FILE, 'utf8').split(/\r?\n/);
for (const line of countryLines) {
  if (!line || line.startsWith('#')) continue;
  const cols = line.split('\t');
  if (cols.length < 9) continue;
  const iso = cols[0].trim().toUpperCase();
  const name = cols[4].trim();
  const continent = cols[8].trim().toUpperCase();
  if (iso && name && continent) {
    countries.set(iso, { name, continent });
  }
}

// 2. Parse ALL cities from cities1000.txt (entire GeoNames registered world database!)
const lines = fs.readFileSync(CITIES_FILE, 'utf8').split(/\r?\n/);
const seenIds = new Set();
const outLines = [];
const continentCounts = {};
const countrySet = new Set();

for (const line of lines) {
  if (!line) continue;
  const cols = line.split('\t');
  if (cols.length < 18) continue;
  const id = cols[0].trim();
  const name = cols[1].trim().replace(/[\t\r\n]+/g, ' ');
  const lat = Number(cols[4]);
  const lon = Number(cols[5]);
  const cc = cols[8].trim().toUpperCase();
  const pop = Math.max(0, parseInt(cols[14], 10) || 0);
  const elev = parseInt(cols[15], 10) || parseInt(cols[16], 10) || 0;

  if (!id || !name || !cc || Number.isNaN(lat) || Number.isNaN(lon)) continue;
  if (seenIds.has(id)) continue;

  const cInfo = countries.get(cc) || { name: cc, continent: 'EU' };
  seenIds.add(id);
  countrySet.add(cc);
  continentCounts[cInfo.continent] = (continentCounts[cInfo.continent] || 0) + 1;

  outLines.push(`${id}\t${name}\t${cc}\t${cInfo.name}\t${cInfo.continent}\t${lat.toFixed(4)}\t${lon.toFixed(4)}\t${pop}\t${elev}`);
}

// 3. Append Antarctic & extreme polar/remote outposts so all 7 continents including AN are well represented
for (const row of POLAR_AND_REMOTE_STATIONS) {
  const [id, name, cc, cName, cont, lat, lon, pop, elev] = row;
  if (seenIds.has(id)) continue;
  seenIds.add(id);
  countrySet.add(cc);
  continentCounts[cont] = (continentCounts[cont] || 0) + 1;
  outLines.push(`${id}\t${name}\t${cc}\t${cName}\t${cont}\t${lat.toFixed(4)}\t${lon.toFixed(4)}\t${pop}\t${elev}`);
}

fs.writeFileSync(OUT_FILE, outLines.join('\n'), 'utf8');
const meta = {
  source: 'GeoNames cities1000 + countryInfo + Polar/Antarctic Research Outposts',
  builtAt: new Date().toISOString(),
  totalCities: outLines.length,
  totalCountries: countrySet.size,
  continentCounts,
};
fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2), 'utf8');
console.log(JSON.stringify(meta, null, 2));
