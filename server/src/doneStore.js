import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getActiveDataDir } from './config.js';

const getDoneFile = () => path.join(getActiveDataDir(), 'done-log.json');

export function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function readStore() {
  try {
    const file = getDoneFile();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.days) return parsed;
    }
  } catch {
    // ignore corrupt file
  }
  return { days: {} };
}

function writeStore(data) {
  const file = getDoneFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

export function getDoneSummary(today = new Date()) {
  const store = readStore();
  const todayKey = localDateKey(today);
  const todayItems = Array.isArray(store.days[todayKey]) ? store.days[todayKey] : [];

  // Last 7 days counts (oldest -> today)
  const last7 = [];
  const weekdayShort = ['SØ', 'MA', 'TI', 'ON', 'TO', 'FR', 'LØ'];
  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const key = localDateKey(dt);
    const items = Array.isArray(store.days[key]) ? store.days[key] : [];
    last7.push({
      date: key,
      dayLabel: weekdayShort[dt.getDay()],
      count: items.length,
      isToday: offset === 0,
    });
  }

  // Consecutive days streak (counting today if >0, or up to yesterday)
  let streak = 0;
  for (let offset = 0; offset < 365; offset++) {
    const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const key = localDateKey(dt);
    const count = Array.isArray(store.days[key]) ? store.days[key].length : 0;
    if (count > 0) {
      streak++;
    } else if (offset === 0) {
      continue; // Don't break streak early in the morning before first logged task
    } else {
      break;
    }
  }

  return {
    todayKey,
    items: todayItems,
    todayCount: todayItems.length,
    last7,
    streak,
  };
}

export function addDoneItem({ text, remaining = '', tag = 'OPGAVE' }) {
  const cleanText = String(text || '').trim().slice(0, 160);
  if (!cleanText) throw new Error('Skriv en opgave først');
  const cleanRemaining = String(remaining || '').trim().slice(0, 140);
  const cleanTag = String(tag || 'OPGAVE').trim().toUpperCase().slice(0, 14) || 'OPGAVE';

  const now = new Date();
  const key = localDateKey(now);
  const store = readStore();
  if (!Array.isArray(store.days[key])) store.days[key] = [];

  const item = {
    id: crypto.randomBytes(4).toString('hex'),
    text: cleanText,
    remaining: cleanRemaining,
    tag: cleanTag,
    time: now.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' }),
    createdAt: now.toISOString(),
  };

  store.days[key].unshift(item); // Newest first
  writeStore(store);
  return { item, summary: getDoneSummary(now) };
}

export function updateDoneItem(id, updates = {}) {
  const store = readStore();
  let updatedItem = null;
  for (const key of Object.keys(store.days)) {
    const found = (store.days[key] || []).find((x) => x.id === id);
    if (found) {
      if (typeof updates.text === 'string' && updates.text.trim()) {
        found.text = updates.text.trim().slice(0, 160);
      }
      if (typeof updates.remaining === 'string') {
        found.remaining = updates.remaining.trim().slice(0, 140);
      }
      if (typeof updates.tag === 'string' && updates.tag.trim()) {
        found.tag = updates.tag.trim().toUpperCase().slice(0, 14);
      }
      updatedItem = found;
      break;
    }
  }
  if (updatedItem) writeStore(store);
  return { item: updatedItem, summary: getDoneSummary() };
}

export function deleteDoneItem(id) {
  const store = readStore();
  let removed = false;
  for (const key of Object.keys(store.days)) {
    if (!Array.isArray(store.days[key])) continue;
    const before = store.days[key].length;
    store.days[key] = store.days[key].filter((x) => x.id !== id);
    if (store.days[key].length !== before) removed = true;
  }
  if (removed) writeStore(store);
  return { removed, summary: getDoneSummary() };
}
