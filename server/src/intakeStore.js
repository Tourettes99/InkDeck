import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getActiveDataDir } from './config.js';

const getIntakeFile = () => path.join(getActiveDataDir(), 'intake-log.json');

export const DEFAULT_BOXES = [
  { id: 'meals', name: 'Måltider' },
  { id: 'water', name: 'Vand / Glas' },
  { id: 'coffee', name: 'Kaffe / Te' },
  { id: 'soda', name: 'Sodavand / Dåse' },
];

export function localDateKey(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Copenhagen',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(date);
}

function localTimeHm(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('da-DK', {
    timeZone: 'Europe/Copenhagen',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return fmt.format(date).replace('.', ':');
}

function emptyDay() {
  return { counts: {}, lastAt: {}, log: [] };
}

function normalizeBoxes(rawBoxes) {
  if (!Array.isArray(rawBoxes) || rawBoxes.length === 0) {
    return DEFAULT_BOXES.map((b) => ({ ...b }));
  }
  const seen = new Set();
  const out = [];
  for (const b of rawBoxes) {
    const id = String(b?.id || '').trim();
    const name = String(b?.name || '').trim().slice(0, 28);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
  }
  return out.length > 0 ? out : DEFAULT_BOXES.map((b) => ({ ...b }));
}

function readDb() {
  try {
    const file = getIntakeFile();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed.days === 'object') {
        return {
          version: 2,
          boxes: normalizeBoxes(parsed.boxes),
          days: parsed.days,
        };
      }
    }
  } catch {
    // Fallback cleanly
  }
  return {
    version: 2,
    boxes: DEFAULT_BOXES.map((b) => ({ ...b })),
    days: {},
  };
}

function writeDb(db) {
  const file = getIntakeFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const keys = Object.keys(db.days).sort();
  if (keys.length > 60) {
    for (const oldKey of keys.slice(0, keys.length - 60)) {
      delete db.days[oldKey];
    }
  }
  fs.writeFileSync(file, JSON.stringify(db, null, 2), 'utf8');
}

function slugifyBoxId(name, existingIds) {
  const base =
    String(name || '')
      .toLowerCase()
      .replace(/æ/g, 'ae')
      .replace(/ø/g, 'oe')
      .replace(/å/g, 'aa')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 20) || 'boks';
  if (!existingIds.has(base)) return base;
  return `${base}-${crypto.randomBytes(2).toString('hex')}`;
}

export function getIntakeSummary(now = new Date()) {
  const db = readDb();
  const todayKey = localDateKey(now);
  const rawDay = db.days[todayKey] || emptyDay();
  const nameById = new Map(db.boxes.map((b) => [b.id, b.name]));

  const counts = {};
  const lastAt = {};
  let totalAll = 0;

  const boxes = db.boxes.map((b) => {
    const count = Math.max(0, Number(rawDay.counts?.[b.id] || 0));
    const last = rawDay.lastAt?.[b.id] || null;
    counts[b.id] = count;
    lastAt[b.id] = last;
    totalAll += count;
    return {
      id: b.id,
      name: b.name,
      count,
      lastAt: last,
    };
  });

  const recentLog = (Array.isArray(rawDay.log) ? rawDay.log : []).slice(0, 12).map((entry) => ({
    ...entry,
    name: nameById.get(entry.key) || entry.name || entry.key,
  }));

  return {
    todayKey,
    boxes,
    counts,
    lastAt,
    totalAll,
    recentLog,
  };
}

export function addIntakeBox(name, now = new Date()) {
  const cleanName = String(name || '').trim().slice(0, 28);
  if (!cleanName) throw new Error('Skriv et navn til firkanten');
  const db = readDb();
  if (db.boxes.length >= 12) {
    throw new Error('Maks 12 firkanter så alt forbliver skarpt på e-paper skærmen');
  }
  const existingIds = new Set(db.boxes.map((b) => b.id));
  const id = slugifyBoxId(cleanName, existingIds);
  db.boxes.push({ id, name: cleanName });
  writeDb(db);
  return { box: { id, name: cleanName }, summary: getIntakeSummary(now) };
}

export function renameIntakeBox(id, newName, now = new Date()) {
  const cleanName = String(newName || '').trim().slice(0, 28);
  if (!cleanName) throw new Error('Navnet må ikke være tomt');
  const db = readDb();
  const box = db.boxes.find((b) => b.id === id);
  if (!box) throw new Error('Firkant ikke fundet');
  box.name = cleanName;
  writeDb(db);
  return { box, summary: getIntakeSummary(now) };
}

export function deleteIntakeBox(id, now = new Date()) {
  const db = readDb();
  if (db.boxes.length <= 1) {
    throw new Error('Der skal mindst være 1 firkant tilbage');
  }
  const idx = db.boxes.findIndex((b) => b.id === id);
  if (idx < 0) throw new Error('Firkant ikke fundet');
  const [removed] = db.boxes.splice(idx, 1);
  writeDb(db);
  return { removed, summary: getIntakeSummary(now) };
}

export function bumpIntakeCount(key, delta = 1, now = new Date()) {
  const db = readDb();
  const box = db.boxes.find((b) => b.id === key);
  if (!box) {
    throw new Error(`Ukendt firkant: ${key}`);
  }
  const step = Number(delta) < 0 ? -1 : 1;
  const todayKey = localDateKey(now);
  if (!db.days[todayKey]) db.days[todayKey] = emptyDay();
  const day = db.days[todayKey];
  if (!day.counts) day.counts = {};
  if (!day.lastAt) day.lastAt = {};
  if (!Array.isArray(day.log)) day.log = [];

  const prev = Math.max(0, Number(day.counts[key] || 0));
  const next = Math.max(0, Math.min(99, prev + step));
  day.counts[key] = next;

  const hm = localTimeHm(now);
  if (step > 0) {
    day.lastAt[key] = hm;
    day.log.unshift({ key, name: box.name, delta: 1, time: hm, ts: now.toISOString() });
    if (day.log.length > 40) day.log.length = 40;
  } else if (next === 0) {
    day.lastAt[key] = null;
  }

  writeDb(db);
  return getIntakeSummary(now);
}

export function resetTodayIntake(now = new Date()) {
  const db = readDb();
  const todayKey = localDateKey(now);
  db.days[todayKey] = emptyDay();
  writeDb(db);
  return getIntakeSummary(now);
}
