import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getActiveDataDir } from '../../server/src/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PHRASES_PATH = path.join(__dirname, 'phrases.json');
const getStatePath = () => path.join(getActiveDataDir(), 'morning-phrases-state.json');

let cachedPhrases = null;

function loadPhrases() {
  if (!cachedPhrases) {
    cachedPhrases = JSON.parse(fs.readFileSync(PHRASES_PATH, 'utf8'));
  }
  return cachedPhrases;
}

function loadState() {
  try {
    const statePath = getStatePath();
    if (fs.existsSync(statePath)) {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      return {
        nextIndex: Number.isInteger(parsed.nextIndex) ? parsed.nextIndex : 0,
        cycleNumber: Number.isInteger(parsed.cycleNumber) && parsed.cycleNumber >= 1 ? parsed.cycleNumber : 1,
        lastShownDateKey: parsed.lastShownDateKey || null,
        activeIndex: Number.isInteger(parsed.activeIndex) ? parsed.activeIndex : null,
        activeCycle: Number.isInteger(parsed.activeCycle) && parsed.activeCycle >= 1 ? parsed.activeCycle : 1,
      };
    }
  } catch {
    // Fallback to clean initial state
  }
  return {
    nextIndex: 0,
    cycleNumber: 1,
    lastShownDateKey: null,
    activeIndex: null,
    activeCycle: 1,
  };
}

function saveState(st) {
  fs.mkdirSync(getActiveDataDir(), { recursive: true });
  fs.writeFileSync(getStatePath(), JSON.stringify(st, null, 2), 'utf8');
}

function getWallClockInTz(date, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) {
    parts[p.type] = p.value;
  }
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  const second = Number(parts.second);
  const dateKey = `${parts.year}-${parts.month}-${parts.day}`;

  const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const niceDate = `${String(parts.weekday || '').toUpperCase()}, ${day} ${monthNames[Math.max(0, month - 1)]} ${year}`;
  const clockStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  return {
    dateKey,
    niceDate,
    clockStr,
    tzShort: parts.timeZoneName || 'DK',
    hour,
    minute,
    second,
    totalSeconds: hour * 3600 + minute * 60 + second,
  };
}

function formatHm(totalMinutes) {
  const m = ((totalMinutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function evaluateMorningState(now = new Date(), config = {}, persist = true) {
  const phrases = loadPhrases();
  const totalCount = phrases.length;
  const timeZone = String(config?.timezone || 'Europe/Copenhagen').trim() || 'Europe/Copenhagen';
  const startHour = Math.max(0, Math.min(23, Math.floor(Number(config?.startHour ?? 8))));
  const durationMinutes = Math.max(10, Math.min(240, Math.floor(Number(config?.durationMinutes ?? 70))));
  const previewMode = String(config?.previewMode || 'auto');

  const startSec = startHour * 3600;
  const durationSec = durationMinutes * 60;
  const endSec = startSec + durationSec; // e.g. 08:00 + 70m = 09:10 (33000s)

  const clk = getWallClockInTz(now, timeZone);
  const naturallyActive = clk.totalSeconds >= startSec && clk.totalSeconds < endSec;

  const state = loadState();
  const safeNextIdx = ((state.nextIndex % totalCount) + totalCount) % totalCount;

  let isMorningActive = naturallyActive;
  if (previewMode === 'force-morning') isMorningActive = true;
  else if (previewMode === 'force-waiting') isMorningActive = false;

  let displayIndex = safeNextIdx;
  let displayCycle = state.cycleNumber;

  if (naturallyActive) {
    if (state.lastShownDateKey !== clk.dateKey) {
      // Fresh morning at 08:00 Danish time -> lock today's phrase and advance replay playlist for tomorrow!
      displayIndex = safeNextIdx;
      displayCycle = state.cycleNumber;
      const nextAfterToday = (displayIndex + 1) % totalCount;
      const nextCycle = nextAfterToday === 0 ? state.cycleNumber + 1 : state.cycleNumber;

      state.activeIndex = displayIndex;
      state.activeCycle = displayCycle;
      state.lastShownDateKey = clk.dateKey;
      state.nextIndex = nextAfterToday;
      state.cycleNumber = nextCycle;
      if (persist) saveState(state);
    } else {
      // Same morning within 08:00-09:10 -> keep showing today's exact morning phrase
      displayIndex = state.activeIndex != null ? ((state.activeIndex % totalCount) + totalCount) % totalCount : safeNextIdx;
      displayCycle = state.activeCycle || state.cycleNumber;
    }
  } else if (previewMode === 'force-morning') {
    // Preview without mutating/burning tomorrow's playlist slot
    displayIndex = state.lastShownDateKey === clk.dateKey && state.activeIndex != null ? state.activeIndex : safeNextIdx;
    displayCycle = state.lastShownDateKey === clk.dateKey ? (state.activeCycle || state.cycleNumber) : state.cycleNumber;
  }

  // Remaining time in active window (minutes)
  const remainingWindowMin = naturallyActive
    ? Math.max(1, Math.ceil((endSec - clk.totalSeconds) / 60))
    : durationMinutes;

  // Exact wait time until next 08:00 Danish time
  let waitSeconds = 0;
  if (clk.totalSeconds < startSec) {
    waitSeconds = startSec - clk.totalSeconds;
  } else {
    waitSeconds = (86400 - clk.totalSeconds) + startSec;
  }
  const waitTotalMinutes = Math.max(1, Math.round(waitSeconds / 60));
  const waitHours = Math.floor(waitTotalMinutes / 60);
  const waitMinutes = waitTotalMinutes % 60;

  // Waiting cycle spans from endSec (09:10) -> next day startSec (08:00) = 24h - 70m = 1370 min
  const fullWaitSpanSec = Math.max(60, 86400 - durationSec);
  const waitProgressPct = naturallyActive
    ? 100
    : Math.max(0, Math.min(99, Math.round(((fullWaitSpanSec - Math.min(fullWaitSpanSec, waitSeconds)) / fullWaitSpanSec) * 100)));

  const upNextIndex = ((state.nextIndex % totalCount) + totalCount) % totalCount;

  return {
    mode: isMorningActive ? 'morning' : 'waiting',
    previewMode,
    timeZone,
    windowLabel: `${formatHm(startHour * 60)} – ${formatHm(startHour * 60 + durationMinutes)}`,
    startLabel: formatHm(startHour * 60),
    durationMinutes,
    remainingWindowMin,
    clock: clk,
    totalPhrases: totalCount,
    phraseNumber: displayIndex + 1,
    upNextNumber: upNextIndex + 1,
    cycleNumber: displayCycle,
    upNextCycle: state.cycleNumber,
    phrase: phrases[displayIndex],
    waitHours,
    waitMinutes,
    waitTotalMinutes,
    waitProgressPct,
  };
}

export default async function fetchData({ config }) {
  return evaluateMorningState(new Date(), config, true);
}
