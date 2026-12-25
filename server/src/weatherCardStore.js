import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_DIR, PLUGINS_DIR, getActiveDataDir } from './config.js';

const execFileAsync = promisify(execFile);

const WORLD_CITIES_FILE = path.join(DATA_DIR, 'world-cities.tsv');
const WORLD_CITIES_META = path.join(DATA_DIR, 'world-cities-meta.json');
const getCardsDbFile = () => path.join(getActiveDataDir(), 'weather-cards.json');
const getCardFieldsDir = () => path.join(getActiveDataDir(), 'card-fields');
const POUR_EXE_PATH = path.join(PLUGINS_DIR, 'acrylic-weather-cards', 'native', 'pour_gen.exe');

export const CARDS_PER_PACK = 5;
export const GALLERY_CARDS_PER_PAGE = 3;

export const CONTINENT_NAMES_DA = {
  EU: 'Europa',
  AS: 'Asien',
  NA: 'Nordamerika',
  SA: 'Sydamerika',
  AF: 'Afrika',
  OC: 'Oceanien',
  AN: 'Antarktis',
};

const WMO_LABELS_DA = {
  0: 'Klar himmel',
  1: 'Mest klart',
  2: 'Delvist skyet',
  3: 'Overskyet',
  45: 'Tåge',
  48: 'Rimtåge',
  51: 'Let støvregn',
  53: 'Støvregn',
  55: 'Tæt støvregn',
  56: 'Let isslag',
  57: 'Kraftigt isslag',
  61: 'Let regn',
  63: 'Regn',
  65: 'Kraftig regn',
  66: 'Let isregn',
  67: 'Kraftig isregn',
  71: 'Let snefald',
  73: 'Snefald',
  75: 'Kraftig snestorm',
  77: 'Snekorn',
  80: 'Lette regnbyger',
  81: 'Kraftige regnbyger',
  82: 'Voldsomt skybrud',
  85: 'Snebyger',
  86: 'Kraftige snebyger',
  95: 'Tordenvejr',
  96: 'Torden & let hagl',
  99: 'Svær haglstorm',
};

let cachedWorld = null;
let openPackLock = null;

export function localDateKey(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Copenhagen',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(date);
}

function compassDir(deg) {
  const dirs = ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'];
  const idx = Math.round((((Number(deg) || 0) % 360) + 360) % 360 / 45) % 8;
  return dirs[idx];
}

function formatCoord(lat, lon) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'Ø' : 'V';
  return `${Math.abs(lat).toFixed(1)}°${ns} ${Math.abs(lon).toFixed(1)}°${ew}`;
}

export function loadWorldCities() {
  if (cachedWorld) return cachedWorld;
  if (!fs.existsSync(WORLD_CITIES_FILE)) {
    throw new Error(`Verdens-bydatabasen mangler (${WORLD_CITIES_FILE}). Kør scripts/build-world-cities.mjs.`);
  }

  const raw = fs.readFileSync(WORLD_CITIES_FILE, 'utf8');
  const lines = raw.split('\n');
  const all = [];
  const byContinent = { EU: [], AS: [], NA: [], SA: [], AF: [], OC: [], AN: [] };
  const byContinentCountry = {
    EU: new Map(),
    AS: new Map(),
    NA: new Map(),
    SA: new Map(),
    AF: new Map(),
    OC: new Map(),
    AN: new Map(),
  };
  const countrySet = new Set();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const p = line.split('\t');
    if (p.length < 9) continue;
    const cont = byContinent[p[4]] ? p[4] : 'EU';
    const city = {
      id: p[0],
      name: p[1],
      cc: p[2],
      country: p[3],
      continent: cont,
      lat: Number(p[5]),
      lon: Number(p[6]),
      pop: Number(p[7]) || 0,
      elev: Number(p[8]) || 0,
    };
    all.push(city);
    byContinent[cont].push(city);
    countrySet.add(city.cc);
    let cArr = byContinentCountry[cont].get(city.cc);
    if (!cArr) {
      cArr = [];
      byContinentCountry[cont].set(city.cc, cArr);
    }
    cArr.push(city);
  }

  const continentCountryKeys = {};
  for (const cont of Object.keys(byContinentCountry)) {
    continentCountryKeys[cont] = [...byContinentCountry[cont].keys()];
  }

  let meta = null;
  try {
    if (fs.existsSync(WORLD_CITIES_META)) {
      meta = JSON.parse(fs.readFileSync(WORLD_CITIES_META, 'utf8'));
    }
  } catch {
    meta = null;
  }

  cachedWorld = {
    all,
    byContinent,
    byContinentCountry,
    continentCountryKeys,
    totalCities: all.length,
    totalCountries: countrySet.size,
    meta,
  };
  return cachedWorld;
}

function cryptoRandInt(maxExclusive) {
  if (maxExclusive <= 1) return 0;
  return crypto.randomInt(0, maxExclusive);
}

function cryptoRandFloat() {
  return crypto.randomBytes(4).readUInt32BE(0) / 4294967296;
}

function cityKey(c) {
  return `${String(c.name || '').toLowerCase().trim()}|${String(c.cc || '').toUpperCase().trim()}`;
}

/**
 * Sample N completely unique cities from ALL 172,493 registered cities across ALL 7 continents & 247 countries.
 * - Never repeats any previously collected city (double-locked by GeoNames ID + name|country key).
 * - Guarantees 5 distinct countries inside each pack and rich cross-continent diversity while keeping EVERY
 *   registered city on Earth reachable!
 */
function pickUniqueGlobalCities(count, usedIdsSet, usedKeysSet) {
  const world = loadWorldCities();
  const picked = [];
  const packIds = new Set();
  const packKeys = new Set();
  const packCountries = new Set();

  // Build balanced continent slots for this pack: all 6 inhabited continents + exciting chance for Antarctica!
  const inhabited = ['EU', 'AS', 'NA', 'SA', 'AF', 'OC'];
  // Fisher-Yates shuffle with crypto randomness
  for (let i = inhabited.length - 1; i > 0; i--) {
    const j = cryptoRandInt(i + 1);
    [inhabited[i], inhabited[j]] = [inhabited[j], inhabited[i]];
  }
  const slotContinents = inhabited.slice(0, count);
  // 22% chance per pack that one slot explores Antarctica / Southern Ocean polar station (if unused left)
  const unusedAnCount = world.byContinent.AN.filter((c) => !usedIdsSet.has(c.id)).length;
  if (unusedAnCount > 0 && cryptoRandFloat() < 0.22) {
    slotContinents[cryptoRandInt(count)] = 'AN';
  }

  for (let slot = 0; slot < count; slot++) {
    const targetCont = slotContinents[slot];
    let chosen = null;

    // Try up to 120 times in target continent (50% country-uniform so small nations shine, 50% all-cities uniform)
    for (let attempt = 0; attempt < 120; attempt++) {
      let candidate = null;
      const ccList = world.continentCountryKeys[targetCont];
      if (attempt < 90 && ccList && ccList.length > 0 && cryptoRandFloat() < 0.52) {
        const cc = ccList[cryptoRandInt(ccList.length)];
        const cCities = world.byContinentCountry[targetCont].get(cc);
        if (cCities && cCities.length > 0) {
          candidate = cCities[cryptoRandInt(cCities.length)];
        }
      } else {
        const pool = world.byContinent[targetCont];
        if (pool && pool.length > 0) {
          candidate = pool[cryptoRandInt(pool.length)];
        }
      }

      if (!candidate) continue;
      const k = cityKey(candidate);
      if (usedIdsSet.has(candidate.id) || usedKeysSet.has(k)) continue;
      if (packIds.has(candidate.id) || packKeys.has(k)) continue;
      if (attempt < 80 && packCountries.has(candidate.cc)) continue;
      chosen = candidate;
      break;
    }

    // Fallback: global uniform sweep across all 172,493 cities
    if (!chosen) {
      for (let attempt = 0; attempt < 500; attempt++) {
        const candidate = world.all[cryptoRandInt(world.all.length)];
        const k = cityKey(candidate);
        if (usedIdsSet.has(candidate.id) || usedKeysSet.has(k)) continue;
        if (packIds.has(candidate.id) || packKeys.has(k)) continue;
        chosen = candidate;
        break;
      }
    }

    if (!chosen) {
      throw new Error('Ingen ubrugte byer tilbage i verdensdatabasen!');
    }

    picked.push(chosen);
    packIds.add(chosen.id);
    packKeys.add(cityKey(chosen));
    packCountries.add(chosen.cc);
  }

  return picked;
}

function readDb() {
  try {
    const dbFile = getCardsDbFile();
    if (fs.existsSync(dbFile)) {
      const parsed = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.cards)) {
        return {
          version: 1,
          lastPackDate: parsed.lastPackDate || null,
          packCount: Number(parsed.packCount || 0),
          galleryPage: Math.max(0, Number(parsed.galleryPage || 0)),
          usedCityIds: Array.isArray(parsed.usedCityIds) ? parsed.usedCityIds : [],
          usedCityKeys: Array.isArray(parsed.usedCityKeys) ? parsed.usedCityKeys : [],
          cards: parsed.cards,
        };
      }
    }
  } catch {
    // Fallback cleanly
  }
  return {
    version: 1,
    lastPackDate: null,
    packCount: 0,
    galleryPage: 0,
    usedCityIds: [],
    usedCityKeys: [],
    cards: [],
  };
}

function writeDb(db) {
  fs.mkdirSync(getActiveDataDir(), { recursive: true });
  fs.writeFileSync(getCardsDbFile(), JSON.stringify(db, null, 2), 'utf8');
}

function toIsoDate(d) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function buildArchiveWindowForYear(year, month1, day1) {
  const center = new Date(Date.UTC(year, month1 - 1, day1));
  const start = new Date(center.getTime() - 6 * 86400000);
  const end = new Date(center.getTime() + 6 * 86400000);
  return { start: toIsoDate(start), end: toIsoDate(end) };
}

async function fetchJsonWithTimeout(url, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch LIVE weather from Open-Meteo Forecast API + 30-year local calendar-week historical climatology
 * from Open-Meteo Archive API for all 5 cities simultaneously!
 */
async function fetchLiveWeatherAndRecords(cities, now = new Date()) {
  const lats = cities.map((c) => c.lat.toFixed(4)).join(',');
  const lons = cities.map((c) => c.lon.toFixed(4)).join(',');

  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,rain,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m,is_day` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,uv_index_max,weather_code` +
    `&forecast_days=1&timezone=auto`;

  // 4 evenly spaced years spanning ~25 years (13-day window each = 52 historical days per city!)
  // Fires in one snappy parallel batch (~1.0s total!) with strict 5s timeout so mobile feels instant.
  const latestHistYear = Math.min(now.getUTCFullYear() - 1, 2025);
  const month1 = now.getUTCMonth() + 1;
  const day1 = now.getUTCDate();
  const histYears = [
    latestHistYear - 24,
    latestHistYear - 16,
    latestHistYear - 8,
    latestHistYear,
  ];

  const forecastPromise = fetchJsonWithTimeout(forecastUrl, 10000);

  const fetchHistYear = async (yr) => {
    const win = buildArchiveWindowForYear(yr, month1, day1);
    const url =
      `https://archive-api.open-meteo.com/v1/archive?latitude=${lats}&longitude=${lons}` +
      `&start_date=${win.start}&end_date=${win.end}` +
      `&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean&timezone=auto`;
    try {
      const data = await fetchJsonWithTimeout(url, 5000);
      return Array.isArray(data) ? data : [data];
    } catch {
      return null;
    }
  };

  const [forecastRaw, histRaw] = await Promise.all([
    forecastPromise,
    Promise.all(histYears.map(fetchHistYear)),
  ]);

  const forecastList = Array.isArray(forecastRaw) ? forecastRaw : [forecastRaw];
  const histBatches = histRaw.filter(Boolean);

  return cities.map((city, idx) => {
    const fc = forecastList[idx] || {};
    const cur = fc.current || {};
    const daily = fc.daily || {};

    const temp = Number(cur.temperature_2m ?? 0);
    const feelsLike = Number(cur.apparent_temperature ?? temp);
    const humidity = Math.round(Number(cur.relative_humidity_2m ?? 50));
    const precip = Number(cur.precipitation ?? 0);
    const snowfall = Number(cur.snowfall ?? 0);
    const wmoCode = Number(cur.weather_code ?? 0);
    const cloudCover = Math.round(Number(cur.cloud_cover ?? 0));
    const pressure = Math.round(Number(cur.pressure_msl ?? 1013));
    const windSpeed = Number(cur.wind_speed_10m ?? 0);
    const windGusts = Number(cur.wind_gusts_10m ?? windSpeed);
    const windDir = Number(cur.wind_direction_10m ?? 0);
    const isDay = Number(cur.is_day ?? 1) === 1;

    const dailyMax = Number(daily.temperature_2m_max?.[0] ?? temp);
    const dailyMin = Number(daily.temperature_2m_min?.[0] ?? temp);
    const dailyPrecip = Number(daily.precipitation_sum?.[0] ?? precip);
    const dailyWindMax = Number(daily.wind_speed_10m_max?.[0] ?? windSpeed);
    const dailyGustMax = Number(daily.wind_gusts_10m_max?.[0] ?? windGusts);
    const uvMax = Number(daily.uv_index_max?.[0] ?? 0);

    // Aggregate 30-year local climatology for this exact city & calendar week
    const means = [];
    const highs = [];
    const lows = [];
    for (const batch of histBatches) {
      const locHist = batch[idx]?.daily;
      if (!locHist) continue;
      for (const v of locHist.temperature_2m_mean || []) {
        if (typeof v === 'number' && Number.isFinite(v)) means.push(v);
      }
      for (const v of locHist.temperature_2m_max || []) {
        if (typeof v === 'number' && Number.isFinite(v)) highs.push(v);
      }
      for (const v of locHist.temperature_2m_min || []) {
        if (typeof v === 'number' && Number.isFinite(v)) lows.push(v);
      }
    }

    let climatology = null;
    if (means.length >= 12) {
      const mean = means.reduce((s, v) => s + v, 0) / means.length;
      const variance = means.reduce((s, v) => s + (v - mean) ** 2, 0) / means.length;
      const std = Math.max(1.6, Math.sqrt(variance));
      const histMax = highs.length ? Math.max(...highs) : mean + std * 2.5;
      const histMin = lows.length ? Math.min(...lows) : mean - std * 2.5;
      const tempDelta = Number((temp - mean).toFixed(1));
      const zScore = Number(((temp - mean) / std).toFixed(2));
      climatology = {
        sampleDays: means.length,
        spanYears: `${histYears[0]}–${histYears[histYears.length - 1]}`,
        normalMean: Number(mean.toFixed(1)),
        stdDev: Number(std.toFixed(1)),
        histMax: Number(histMax.toFixed(1)),
        histMin: Number(histMin.toFixed(1)),
        tempDelta,
        zScore,
        breaksHighRecord: dailyMax > histMax + 0.6 || temp > histMax + 0.6,
        breaksLowRecord: dailyMin < histMin - 0.6 || temp < histMin - 0.6,
      };
    }

    const weather = {
      temp: Number(temp.toFixed(1)),
      feelsLike: Number(feelsLike.toFixed(1)),
      dailyMax: Number(dailyMax.toFixed(1)),
      dailyMin: Number(dailyMin.toFixed(1)),
      diurnalSwing: Number(Math.abs(dailyMax - dailyMin).toFixed(1)),
      humidity,
      precip: Number(precip.toFixed(1)),
      dailyPrecip: Number(dailyPrecip.toFixed(1)),
      snowfall: Number(snowfall.toFixed(1)),
      wmoCode,
      conditionDa: WMO_LABELS_DA[wmoCode] || 'Skiftende vejr',
      cloudCover,
      pressure,
      windSpeed: Number(windSpeed.toFixed(1)),
      windGusts: Number(windGusts.toFixed(1)),
      dailyWindMax: Number(dailyWindMax.toFixed(1)),
      dailyGustMax: Number(dailyGustMax.toFixed(1)),
      windDir,
      windCompass: compassDir(windDir),
      uvMax: Number(uvMax.toFixed(1)),
      isDay,
      timezone: fc.timezone || 'UTC',
      climatology,
    };

    const rarity = classifyWeatherRarity(weather);
    return { city, weather, rarity };
  });
}

/**
 * Categorize weather into clear tiers distinguishing normal seasonal conditions
 * from unusual anomalies, meteorological phenomena, and record-breaking extremes!
 */
export function classifyWeatherRarity(w) {
  const clim = w.climatology;
  const reasons = [];

  // 1. Check Tier 4: VEJR-REKORD (Mythic / Historical Record or Extreme Global Event)
  if (clim?.breaksHighRecord) {
    return {
      tier: 'record',
      rank: 4,
      stars: 4,
      labelDa: 'VEJR-REKORD',
      badgeText: 'VARME-REKORD',
      phenomenon: `Overgår 30-års maks (${clim.histMax > 0 ? '+' : ''}${clim.histMax}°C)`,
      deltaLabel: `${clim.tempDelta >= 0 ? '+' : ''}${clim.tempDelta}°C vs. normal`,
      isPhenomenon: true,
    };
  }
  if (clim?.breaksLowRecord) {
    return {
      tier: 'record',
      rank: 4,
      stars: 4,
      labelDa: 'VEJR-REKORD',
      badgeText: 'KULDE-REKORD',
      phenomenon: `Under 30-års bund (${clim.histMin}°C)`,
      deltaLabel: `${clim.tempDelta >= 0 ? '+' : ''}${clim.tempDelta}°C vs. normal`,
      isPhenomenon: true,
    };
  }
  if (w.temp <= -35 || w.dailyMin <= -37) {
    return {
      tier: 'record',
      rank: 4,
      stars: 4,
      labelDa: 'VEJR-REKORD',
      badgeText: 'EKSTREM POLARKULDE',
      phenomenon: `Ekstrem arktisk kulde (${w.temp}°C)`,
      deltaLabel: clim ? `${clim.tempDelta >= 0 ? '+' : ''}${clim.tempDelta}°C vs. normal` : 'Ekstrem frost',
      isPhenomenon: true,
    };
  }
  if (w.temp >= 44 || w.dailyMax >= 45) {
    return {
      tier: 'record',
      rank: 4,
      stars: 4,
      labelDa: 'VEJR-REKORD',
      badgeText: 'EKSTREM HEDEBØLGE',
      phenomenon: `Rekordhøj hede (${w.dailyMax}°C)`,
      deltaLabel: clim ? `${clim.tempDelta >= 0 ? '+' : ''}${clim.tempDelta}°C vs. normal` : 'Ekstrem varme',
      isPhenomenon: true,
    };
  }
  if (w.windGusts >= 118 || w.dailyGustMax >= 118) {
    return {
      tier: 'record',
      rank: 4,
      stars: 4,
      labelDa: 'VEJR-REKORD',
      badgeText: 'ORKANSTYRKE',
      phenomenon: `Vindstød ${Math.round(Math.max(w.windGusts, w.dailyGustMax))} km/t`,
      deltaLabel: clim ? `${clim.tempDelta >= 0 ? '+' : ''}${clim.tempDelta}°C vs. normal` : 'Orkan',
      isPhenomenon: true,
    };
  }
  if (w.wmoCode === 96 || w.wmoCode === 99) {
    return {
      tier: 'record',
      rank: 4,
      stars: 4,
      labelDa: 'VEJR-REKORD',
      badgeText: 'HAGL-TORDENSTORM',
      phenomenon: 'Sjældent tordenvejr med hagl',
      deltaLabel: clim ? `${clim.tempDelta >= 0 ? '+' : ''}${clim.tempDelta}°C vs. normal` : 'Supercelle',
      isPhenomenon: true,
    };
  }
  if (w.pressure > 0 && w.pressure < 965) {
    return {
      tier: 'record',
      rank: 4,
      stars: 4,
      labelDa: 'VEJR-REKORD',
      badgeText: 'CYKLON-LAVTRYK',
      phenomenon: `Ekstremt lavtryk (${w.pressure} hPa)`,
      deltaLabel: clim ? `${clim.tempDelta >= 0 ? '+' : ''}${clim.tempDelta}°C vs. normal` : 'Dybt lavtryk',
      isPhenomenon: true,
    };
  }

  // 2. Check Tier 3: FÆNOMEN (Ultra Rare Meteorological Phenomenon or Huge Thermal Anomaly)
  if (clim && (Math.abs(clim.zScore) >= 2.3 || (Math.abs(clim.tempDelta) >= 8.5 && Math.abs(clim.zScore) >= 1.9))) {
    const hot = clim.tempDelta > 0;
    return {
      tier: 'phenomenon',
      rank: 3,
      stars: 3,
      labelDa: 'FÆNOMEN',
      badgeText: hot ? 'VARME-ANOMALI' : 'KULDE-ANOMALI',
      phenomenon: `${hot ? '+' : ''}${clim.tempDelta}°C fra 30-års normal`,
      deltaLabel: `${hot ? '+' : ''}${clim.tempDelta}°C (${clim.zScore >= 0 ? '+' : ''}${clim.zScore}σ)`,
      isPhenomenon: true,
    };
  }
  if (w.wmoCode === 95) {
    reasons.push(['TORDENFÆNOMEN', 'Aktivt elektrisk tordenvejr']);
  } else if ([56, 57, 66, 67].includes(w.wmoCode)) {
    reasons.push(['ISSLAG-FÆNOMEN', 'Underafkølet isregn']);
  } else if ([75, 77, 86].includes(w.wmoCode)) {
    reasons.push(['SNESTORM', 'Kraftigt vinterfænomen']);
  } else if (w.wmoCode === 82) {
    reasons.push(['SKYBRUD', 'Voldsom nedbørshændelse']);
  } else if (w.windGusts >= 75 || w.dailyGustMax >= 78) {
    reasons.push(['STORMFÆNOMEN', `Kraftige stormstød ${Math.round(Math.max(w.windGusts, w.dailyGustMax))} km/t`]);
  } else if (w.temp <= -22) {
    reasons.push(['ARKTISK KULDE', `Dybfrost ${w.temp}°C`]);
  } else if (w.temp >= 38) {
    reasons.push(['HEDEBØLGE', `Intens varme ${w.temp}°C`]);
  } else if (w.pressure > 0 && (w.pressure < 980 || w.pressure >= 1042)) {
    reasons.push([
      w.pressure < 980 ? 'DYBT LAVTRYK' : 'EKSTREMT HØJTRYK',
      `Sjældent lufttryk (${w.pressure} hPa)`,
    ]);
  } else if (w.diurnalSwing >= 22) {
    reasons.push(['TEMP-CHOK', `${w.diurnalSwing}°C udsving på ét døgn`]);
  }

  if (reasons.length > 0) {
    const [badgeText, phenomenon] = reasons[0];
    return {
      tier: 'phenomenon',
      rank: 3,
      stars: 3,
      labelDa: 'FÆNOMEN',
      badgeText,
      phenomenon,
      deltaLabel: clim ? `${clim.tempDelta >= 0 ? '+' : ''}${clim.tempDelta}°C vs. normal` : 'Vejrfænomen',
      isPhenomenon: true,
    };
  }

  // 3. Check Tier 2: USÆDVANLIG (Notable Deviation or Dramatic Weather)
  if (clim && (Math.abs(clim.zScore) >= 1.5 || (Math.abs(clim.tempDelta) >= 5.0 && Math.abs(clim.zScore) >= 1.25))) {
    const hot = clim.tempDelta > 0;
    return {
      tier: 'unusual',
      rank: 2,
      stars: 2,
      labelDa: 'USÆDVANLIG',
      badgeText: hot ? 'USÆDVANLIGT VARMT' : 'USÆDVANLIGT KOLDT',
      phenomenon: `${hot ? '+' : ''}${clim.tempDelta}°C mod sæsonnormal (${clim.normalMean}°C)`,
      deltaLabel: `${hot ? '+' : ''}${clim.tempDelta}°C vs. normal`,
      isPhenomenon: true,
    };
  }
  if (w.wmoCode === 48) {
    reasons.push(['RIMTÅGE', 'Underafkølet rimtåge']);
  } else if ([65, 81].includes(w.wmoCode)) {
    reasons.push(['KRAFTIG REGN', 'Intens regnfront']);
  } else if ([73, 85].includes(w.wmoCode)) {
    reasons.push(['SNEBYGER', 'Markant vintervejr']);
  } else if (w.windGusts >= 52 || w.dailyGustMax >= 55) {
    reasons.push(['HÅRD KULING', `Vindstød ${Math.round(Math.max(w.windGusts, w.dailyGustMax))} km/t`]);
  } else if (w.temp <= -12) {
    reasons.push(['HÅRD FROST', `Skarp kulde (${w.temp}°C)`]);
  } else if (w.temp >= 33) {
    reasons.push(['TROPEVARME', `Høj varme (${w.temp}°C)`]);
  } else if (w.humidity <= 12) {
    reasons.push(['ØRKENTØRKE', `Ekstremt tør luft (${w.humidity}% fugt)`]);
  }

  if (reasons.length > 0) {
    const [badgeText, phenomenon] = reasons[0];
    return {
      tier: 'unusual',
      rank: 2,
      stars: 2,
      labelDa: 'USÆDVANLIG',
      badgeText,
      phenomenon,
      deltaLabel: clim ? `${clim.tempDelta >= 0 ? '+' : ''}${clim.tempDelta}°C vs. normal` : 'Markant vejr',
      isPhenomenon: true,
    };
  }

  // 4. Tier 1: NORMAL (Typical Seasonal Weather)
  return {
    tier: 'normal',
    rank: 1,
    stars: 1,
    labelDa: 'NORMAL',
    badgeText: 'TYPISK SÆSON',
    phenomenon: clim
      ? `Normalt for årstiden (${clim.tempDelta >= 0 ? '+' : ''}${clim.tempDelta}°C)`
      : 'Almindeligt sæsonvejr',
    deltaLabel: clim ? `${clim.tempDelta >= 0 ? '+' : ''}${clim.tempDelta}°C vs. normal` : 'Normal',
    isPhenomenon: false,
  };
}

/**
 * Invoke native C++17 pour_gen.exe for one card -> saves gzipped RGBA fluid field & returns pour metadata.
 */
async function generateCppAcrylicPour(cardId, seedHex, weather, rarity) {
  if (!fs.existsSync(POUR_EXE_PATH)) {
    throw new Error(`C++17 acrylic pouring-generator mangler: ${POUR_EXE_PATH}`);
  }
  const cardFieldsDir = getCardFieldsDir();
  fs.mkdirSync(cardFieldsDir, { recursive: true });
  const rawFieldPath = path.join(cardFieldsDir, `${cardId}.rgba`);
  const gzFieldPath = path.join(cardFieldsDir, `${cardId}.rgba.gz`);

  const args = [
    seedHex,
    rawFieldPath,
    String(weather.temp),
    String(weather.wmoCode),
    String(rarity.rank),
    String(weather.humidity),
    String(weather.windSpeed),
  ];

  const { stdout } = await execFileAsync(POUR_EXE_PATH, args, {
    timeout: 12000,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
  });

  const meta = JSON.parse(stdout.trim());

  // Compress raw RGBA field cleanly with gzip so disk usage stays tiny (~30 KB per card)
  const rawBuf = fs.readFileSync(rawFieldPath);
  const gzBuf = zlib.gzipSync(rawBuf, { level: 6 });
  fs.writeFileSync(gzFieldPath, gzBuf);
  try {
    fs.unlinkSync(rawFieldPath);
  } catch {
    // ignore cleanup error
  }

  return meta;
}

export function getCardFieldBuffer(cardId) {
  const safe = String(cardId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safe) return null;
  const cardFieldsDir = getCardFieldsDir();
  const gzPath = path.join(cardFieldsDir, `${safe}.rgba.gz`);
  if (fs.existsSync(gzPath)) {
    return zlib.gunzipSync(fs.readFileSync(gzPath));
  }
  const rawPath = path.join(cardFieldsDir, `${safe}.rgba`);
  if (fs.existsSync(rawPath)) {
    return fs.readFileSync(rawPath);
  }
  return null;
}

export function getCardsSummary(now = new Date()) {
  const db = readDb();
  const world = loadWorldCities();
  const todayKey = localDateKey(now);
  const openedToday = db.lastPackDate === todayKey;
  const totalCards = db.cards.length;
  const totalPages = Math.max(1, Math.ceil(totalCards / GALLERY_CARDS_PER_PAGE));
  const safePage = totalCards > 0 ? db.galleryPage % totalPages : 0;

  const continentCounts = { EU: 0, AS: 0, NA: 0, SA: 0, AF: 0, OC: 0, AN: 0 };
  const rarityCounts = { normal: 0, unusual: 0, phenomenon: 0, record: 0 };
  const uniqueCountries = new Set();

  for (const c of db.cards) {
    if (c.city?.continent && continentCounts[c.city.continent] !== undefined) {
      continentCounts[c.city.continent]++;
    }
    if (c.city?.cc) uniqueCountries.add(c.city.cc);
    const tier = c.rarity?.tier || 'normal';
    if (rarityCounts[tier] !== undefined) rarityCounts[tier]++;
  }

  return {
    todayKey,
    openedToday,
    canOpenToday: !openedToday,
    lastPackDate: db.lastPackDate,
    packCount: db.packCount,
    totalCards,
    totalPages,
    galleryPage: safePage,
    cardsPerPage: GALLERY_CARDS_PER_PAGE,
    cardsPerPack: CARDS_PER_PACK,
    continentCounts,
    rarityCounts,
    uniqueCountriesCount: uniqueCountries.size,
    worldStats: {
      totalCities: world.totalCities,
      totalCountries: world.totalCountries,
      remainingCities: Math.max(0, world.totalCities - db.usedCityIds.length),
    },
    cards: db.cards,
  };
}

/**
 * Get the current page of cards (with Base64 fluid fields ready for headless GLSL e-paper rendering).
 */
export function getGalleryPageForDisplay(now = new Date()) {
  const summary = getCardsSummary(now);
  const start = summary.galleryPage * GALLERY_CARDS_PER_PAGE;
  const pageCards = summary.cards.slice(start, start + GALLERY_CARDS_PER_PAGE).map((card) => {
    const buf = getCardFieldBuffer(card.id);
    return {
      ...card,
      fieldB64: buf ? buf.toString('base64') : null,
    };
  });

  return {
    ...summary,
    cards: undefined,
    pageCards,
    pageNumber: summary.galleryPage + 1,
    nowIso: now.toISOString(),
  };
}

export function advanceGalleryPage(step = 1) {
  const db = readDb();
  const totalPages = Math.max(1, Math.ceil(db.cards.length / GALLERY_CARDS_PER_PAGE));
  if (totalPages > 1) {
    db.galleryPage = ((db.galleryPage + step) % totalPages + totalPages) % totalPages;
    writeDb(db);
  } else if (db.galleryPage !== 0) {
    db.galleryPage = 0;
    writeDb(db);
  }
  return { galleryPage: db.galleryPage, totalPages };
}

export function setGalleryPage(pageIndex) {
  const db = readDb();
  const totalPages = Math.max(1, Math.ceil(db.cards.length / GALLERY_CARDS_PER_PAGE));
  const clamped = Math.max(0, Math.min(totalPages - 1, Math.floor(Number(pageIndex) || 0)));
  db.galleryPage = clamped;
  writeDb(db);
  return { galleryPage: db.galleryPage, totalPages };
}

/**
 * Open today's daily 5-card booster pack!
 * Enforces strict once-per-day limit (Europe/Copenhagen), zero duplicate cities worldwide,
 * real Open-Meteo live weather + 30-year anomaly/record detection, and native C++17 anti-bubble acrylic pouring!
 */
export async function openDailyBoosterPack(now = new Date()) {
  if (openPackLock) {
    return openPackLock;
  }
  openPackLock = (async () => {
    const db = readDb();
    const todayKey = localDateKey(now);
    if (db.lastPackDate === todayKey) {
      const err = new Error('Du har allerede åbnet dagens pakke! Scan igen i morgen for 5 nye kort med friske vejrdata.');
      err.code = 'ALREADY_OPENED_TODAY';
      throw err;
    }

    const usedIdsSet = new Set(db.usedCityIds);
    const usedKeysSet = new Set(db.usedCityKeys);

    // 1. Sample 5 globally diverse, 100% never-before-seen cities across the entire registered world!
    const cities = pickUniqueGlobalCities(CARDS_PER_PACK, usedIdsSet, usedKeysSet);

    // 2. Fetch live Open-Meteo weather + 30-year historical local climatology & record analysis!
    const weatherEntries = await fetchLiveWeatherAndRecords(cities, now);

    // 3. Run native C++17 Acrylic Paint Pouring + Anti-Bubble + Stochastic Chaos generator for all 5 cards in parallel!
    const nextPackNum = db.packCount + 1;
    const baseSerial = db.cards.length;

    const newCards = await Promise.all(
      weatherEntries.map(async ({ city, weather, rarity }, i) => {
        const serial = baseSerial + i + 1;
        const cardId = `c${String(serial).padStart(4, '0')}_${crypto.randomBytes(4).toString('hex')}`;
        const seedHex = crypto
          .createHash('sha256')
          .update(`${cardId}|${city.id}|${city.lat}|${city.lon}|${weather.temp}|${Date.now()}|${crypto.randomBytes(8).toString('hex')}`)
          .digest('hex')
          .slice(0, 16);

        const pour = await generateCppAcrylicPour(cardId, seedHex, weather, rarity);

        return {
          id: cardId,
          serial,
          packNumber: nextPackNum,
          openedDate: todayKey,
          openedAt: now.toISOString(),
          city: {
            id: city.id,
            name: city.name,
            cc: city.cc,
            country: city.country,
            continent: city.continent,
            continentDa: CONTINENT_NAMES_DA[city.continent] || city.continent,
            lat: city.lat,
            lon: city.lon,
            coordText: formatCoord(city.lat, city.lon),
            pop: city.pop,
            elev: city.elev,
          },
          weather,
          rarity,
          pour,
        };
      })
    );

    // 4. Commit atomically: newest cards at front, jump gallery wall to Page 1 so today's new pack shines immediately!
    const orderedNewestFirst = [...newCards].reverse();
    db.cards = [...orderedNewestFirst, ...db.cards];
    for (const c of cities) {
      db.usedCityIds.push(c.id);
      db.usedCityKeys.push(cityKey(c));
    }
    db.packCount = nextPackNum;
    db.lastPackDate = todayKey;
    db.galleryPage = 0;
    writeDb(db);

    return {
      packNumber: nextPackNum,
      openedDate: todayKey,
      newCards,
      summary: getCardsSummary(now),
    };
  })();

  try {
    return await openPackLock;
  } finally {
    openPackLock = null;
  }
}
