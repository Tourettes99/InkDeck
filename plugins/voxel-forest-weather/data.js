import fs from 'node:fs';
import path from 'node:path';
import { getActiveDataDir } from '../../server/src/config.js';

const getCacheFile = () => path.join(getActiveDataDir(), 'voxel-weather-cache.json');

const WMO_INFO = {
  0: { type: 'clear', label: 'Klart vejr' },
  1: { type: 'clear', label: 'Mest klart' },
  2: { type: 'partly-cloudy', label: 'Delvist skyet' },
  3: { type: 'overcast', label: 'Overskyet' },
  45: { type: 'fog', label: 'Tåge' },
  48: { type: 'fog', label: 'Rimtåge' },
  51: { type: 'drizzle', label: 'Let finregn' },
  53: { type: 'drizzle', label: 'Finregn' },
  55: { type: 'rain', label: 'Tæt finregn' },
  56: { type: 'drizzle', label: 'Isslag' },
  57: { type: 'rain', label: 'Kraftigt isslag' },
  61: { type: 'rain', label: 'Let regn' },
  63: { type: 'rain', label: 'Regnvejr' },
  65: { type: 'heavy-rain', label: 'Kraftig regn' },
  66: { type: 'rain', label: 'Isregn' },
  67: { type: 'heavy-rain', label: 'Kraftig isregn' },
  71: { type: 'snow', label: 'Let sne' },
  73: { type: 'snow', label: 'Snevejr' },
  75: { type: 'blizzard', label: 'Kraftig sne' },
  77: { type: 'snow', label: 'Snekorn' },
  80: { type: 'rain', label: 'Regnbyger' },
  81: { type: 'rain', label: 'Kraftige byger' },
  82: { type: 'heavy-rain', label: 'Skybrud' },
  85: { type: 'snow', label: 'Snebyger' },
  86: { type: 'blizzard', label: 'Kraftige snebyger' },
  95: { type: 'thunderstorm', label: 'Tordenvejr' },
  96: { type: 'thunderstorm', label: 'Torden med hagl' },
  99: { type: 'thunderstorm', label: 'Kraftigt tordenvejr' },
};

function degToCompassDa(deg) {
  const dirs = ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function parseMinutes(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function buildSceneParams(base, overrideStr = '') {
  const ov = String(overrideStr || '').trim().toLowerCase();
  const s = { ...base };

  if (ov) {
    s.isOverride = true;
    if (ov === 'clear' || ov === 'sunny') {
      Object.assign(s, { weatherType: 'clear', label: 'Klart solskin', isDay: true, cloudCover: 5, rainIntensity: 0, snowIntensity: 0, fogIntensity: 0, hasLightning: false, snowGround: false, windMs: 2.2 });
    } else if (ov === 'clear-night' || ov === 'night') {
      Object.assign(s, { weatherType: 'clear', label: 'Stjerneklar nat', isDay: false, cloudCover: 10, rainIntensity: 0, snowIntensity: 0, fogIntensity: 0, hasLightning: false, snowGround: false, windMs: 1.8 });
    } else if (ov === 'partly-cloudy') {
      Object.assign(s, { weatherType: 'partly-cloudy', label: 'Delvist skyet', isDay: true, cloudCover: 48, rainIntensity: 0, snowIntensity: 0, fogIntensity: 0, hasLightning: false });
    } else if (ov === 'overcast') {
      Object.assign(s, { weatherType: 'overcast', label: 'Overskyet', isDay: true, cloudCover: 95, rainIntensity: 0, snowIntensity: 0, fogIntensity: 0.15, hasLightning: false, windMs: 6.5 });
    } else if (ov === 'fog') {
      Object.assign(s, { weatherType: 'fog', label: 'Tæt skovtåge', isDay: true, cloudCover: 85, rainIntensity: 0, snowIntensity: 0, fogIntensity: 0.9, hasLightning: false, windMs: 1.2 });
    } else if (ov === 'rain') {
      Object.assign(s, { weatherType: 'rain', label: 'Regnvejr', isDay: true, cloudCover: 90, rainIntensity: 0.65, snowIntensity: 0, fogIntensity: 0.25, hasLightning: false, windMs: 7.5, snowGround: false });
    } else if (ov === 'heavy-rain') {
      Object.assign(s, { weatherType: 'heavy-rain', label: 'Skybrud', isDay: true, cloudCover: 100, rainIntensity: 1.0, snowIntensity: 0, fogIntensity: 0.35, hasLightning: false, windMs: 12.5, snowGround: false });
    } else if (ov === 'snow') {
      Object.assign(s, { weatherType: 'snow', label: 'Snevejr', isDay: true, temp: -2, feelsLike: -6, cloudCover: 85, rainIntensity: 0, snowIntensity: 0.7, fogIntensity: 0.25, hasLightning: false, snowGround: true, iceStream: true, windMs: 4.5 });
    } else if (ov === 'blizzard') {
      Object.assign(s, { weatherType: 'blizzard', label: 'Snestorm', isDay: true, temp: -6, feelsLike: -14, cloudCover: 100, rainIntensity: 0, snowIntensity: 1.0, fogIntensity: 0.55, hasLightning: false, snowGround: true, iceStream: true, windMs: 15.0 });
    } else if (ov === 'thunderstorm' || ov === 'storm') {
      Object.assign(s, { weatherType: 'thunderstorm', label: 'Tordenvejr', isDay: false, cloudCover: 100, rainIntensity: 0.9, snowIntensity: 0, fogIntensity: 0.25, hasLightning: true, snowGround: false, windMs: 14.0 });
    }
  }
  return s;
}

export default async function fetchData({ config }) {
  const lat = Number(config.latitude ?? 55.6761);
  const lon = Number(config.longitude ?? 12.5683);
  const tz = encodeURIComponent(config.timezone || 'Europe/Copenhagen');
  const city = config.city || 'København';

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=${tz}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
    `&hourly=temperature_2m,precipitation_probability,weather_code` +
    `&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min` +
    `&forecast_days=2`;

  let raw = null;
  let offline = false;
  let fetchError = '';

  const cacheFile = getCacheFile();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
    raw = await res.json();
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify({ savedAt: new Date().toISOString(), raw }), 'utf8');
  } catch (err) {
    offline = true;
    fetchError = err.message;
    if (fs.existsSync(cacheFile)) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      raw = cached.raw;
    }
  }

  const now = new Date();
  const cur = raw?.current || {
    temperature_2m: 4,
    apparent_temperature: 1,
    relative_humidity_2m: 78,
    is_day: now.getHours() >= 7 && now.getHours() < 17 ? 1 : 0,
    precipitation: 0,
    rain: 0,
    showers: 0,
    snowfall: 0,
    weather_code: 2,
    cloud_cover: 55,
    wind_speed_10m: 18,
    wind_direction_10m: 235,
    wind_gusts_10m: 28,
  };

  const wmo = WMO_INFO[cur.weather_code] || { type: 'partly-cloudy', label: 'Skiftende vejr' };
  const temp = Math.round(cur.temperature_2m);
  const feelsLike = Math.round(cur.apparent_temperature);
  const windMs = Number(((cur.wind_speed_10m || 0) / 3.6).toFixed(1));
  const gustMs = Number(((cur.wind_gusts_10m || 0) / 3.6).toFixed(1));
  const windDeg = Math.round(cur.wind_direction_10m || 0);
  const cloudCover = Math.round(cur.cloud_cover ?? 50);
  const precipMm = Number((cur.precipitation || 0).toFixed(1));
  const snowfallCm = Number((cur.snowfall || 0).toFixed(1));
  const isDay = cur.is_day === 1;

  const sunrise = (raw?.daily?.sunrise?.[0] || '08:20').slice(11, 16);
  const sunset = (raw?.daily?.sunset?.[0] || '15:45').slice(11, 16);
  const dayMax = raw?.daily?.temperature_2m_max?.[0] != null ? Math.round(raw.daily.temperature_2m_max[0]) : temp + 2;
  const dayMin = raw?.daily?.temperature_2m_min?.[0] != null ? Math.round(raw.daily.temperature_2m_min[0]) : temp - 2;

  // Sun elevation progress across sky (0.0 at sunrise, 0.5 at noon, 1.0 at sunset)
  const srMin = parseMinutes(sunrise) ?? 480;
  const ssMin = parseMinutes(sunset) ?? 960;
  const curMin = now.getHours() * 60 + now.getMinutes();
  const sunProgress = isDay
    ? Math.max(0.08, Math.min(0.92, (curMin - srMin) / Math.max(60, ssMin - srMin)))
    : 0.5;

  // Derive 3D weather intensities
  let rainIntensity = 0;
  let snowIntensity = 0;
  let fogIntensity = 0;
  let hasLightning = wmo.type === 'thunderstorm';

  if (wmo.type === 'drizzle') rainIntensity = 0.35;
  else if (wmo.type === 'rain') rainIntensity = Math.min(0.85, Math.max(0.55, precipMm / 4));
  else if (wmo.type === 'heavy-rain') rainIntensity = 1.0;
  else if (wmo.type === 'thunderstorm') rainIntensity = 0.9;

  if (wmo.type === 'snow') snowIntensity = Math.min(0.85, Math.max(0.55, snowfallCm / 2));
  else if (wmo.type === 'blizzard') snowIntensity = 1.0;

  if (wmo.type === 'fog') fogIntensity = 0.88;
  else if (wmo.type === 'overcast' || rainIntensity > 0.5 || snowIntensity > 0.5) fogIntensity = 0.25;

  const snowGround = snowIntensity > 0 || (temp <= 0 && (precipMm > 0 || cur.relative_humidity_2m >= 88));
  const iceStream = temp <= 0;

  // Next 6 upcoming hourly steps (every 2 hours) for bottom strip
  const times = raw?.hourly?.time || [];
  const nowMs = Date.now();
  let idx0 = times.findIndex((t) => Date.parse(t) >= nowMs);
  if (idx0 < 0) idx0 = 0;
  const upcoming = [];
  for (let i = idx0; i < Math.min(times.length, idx0 + 12); i += 2) {
    const code = raw.hourly.weather_code?.[i] ?? 2;
    upcoming.push({
      hour: times[i].slice(11, 16),
      temp: Math.round(raw.hourly.temperature_2m[i]),
      precipProb: raw.hourly.precipitation_probability?.[i] ?? 0,
      shortType: (WMO_INFO[code] || { type: 'partly-cloudy' }).type,
    });
  }

  const scene = buildSceneParams(
    {
      city,
      offline,
      fetchError,
      fetchedAt: now.toISOString(),
      localTime: now.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' }),
      localDate: now.toLocaleDateString('da-DK', { weekday: 'short', day: 'numeric', month: 'short' }),
      weatherCode: cur.weather_code,
      weatherType: wmo.type,
      label: wmo.label,
      temp,
      feelsLike,
      dayMin,
      dayMax,
      humidity: Math.round(cur.relative_humidity_2m || 0),
      cloudCover,
      windMs,
      gustMs,
      windDeg,
      windCompass: degToCompassDa(windDeg),
      precipMm,
      snowfallCm,
      isDay,
      sunrise,
      sunset,
      sunProgress,
      rainIntensity,
      snowIntensity,
      fogIntensity,
      hasLightning,
      snowGround,
      iceStream,
      isOverride: false,
    },
    config.weatherOverride
  );

  return {
    scene,
    upcoming: upcoming.slice(0, 6),
  };
}
