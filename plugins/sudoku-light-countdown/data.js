import crypto from 'node:crypto';

function parseHHMM(raw, fallback) {
  const s = String(raw || fallback).trim();
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) {
    const [fh, fm] = fallback.split(':').map(Number);
    return { h: fh, m: fm, mins: fh * 60 + fm, label: `${String(fh).padStart(2, '0')}:${String(fm).padStart(2, '0')}` };
  }
  const h = Math.max(0, Math.min(23, Number(m[1])));
  const mn = Math.max(0, Math.min(59, Number(m[2])));
  return { h, m: mn, mins: h * 60 + mn, label: `${String(h).padStart(2, '0')}:${String(mn).padStart(2, '0')}` };
}

function getWallParts(date, timeZone) {
  let tz = 'Europe/Copenhagen';
  try {
    Intl.DateTimeFormat('en-GB', { timeZone }).format(date);
    tz = timeZone;
  } catch {
    tz = 'Europe/Copenhagen';
  }
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const map = {};
  for (const p of fmt.formatToParts(date)) map[p.type] = p.value;
  const h = Number(map.hour) % 24;
  const mn = Number(map.minute);
  const s = Number(map.second);
  return {
    tz,
    dateKey: `${map.year}-${map.month}-${map.day}`,
    timeHm: `${String(h).padStart(2, '0')}:${String(mn).padStart(2, '0')}`,
    minsOfDay: h * 60 + mn + s / 60,
  };
}

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Generates a guaranteed valid, randomized 9x9 Sudoku solution via isomorphic
 * row/column/band/stack/digit permutations of a canonical Latin Sudoku grid.
 */
function generateValidSudoku(rng) {
  const base = (r, c) => (3 * (r % 3) + Math.floor(r / 3) + c) % 9;
  const rBase = [0, 1, 2];
  const rows = [].concat(...shuffle(rBase, rng).map((g) => shuffle(rBase, rng).map((r) => g * 3 + r)));
  const cols = [].concat(...shuffle(rBase, rng).map((g) => shuffle(rBase, rng).map((c) => g * 3 + c)));
  const nums = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], rng);
  return rows.map((r) => cols.map((c) => nums[base(r, c)]));
}

export default async function fetchData({ config }) {
  const now = new Date();
  const tz = String(config?.timezone || 'Europe/Copenhagen').trim() || 'Europe/Copenhagen';
  const wp = getWallParts(now, tz);

  const t1 = parseHHMM(config?.time1, '15:50');
  const t2 = parseHHMM(config?.time2, '17:20');
  const t3 = parseHHMM(config?.time3, '22:15');
  const milestones = [
    { id: 1, key: 'light1', name: 'LIGHTS I', short: 'ON 1', time: t1.label, mins: t1.mins, isOff: false },
    { id: 2, key: 'light2', name: 'LIGHTS II', short: 'ON 2', time: t2.label, mins: t2.mins, isOff: false },
    { id: 3, key: 'light3', name: 'LIGHTS OFF', short: 'OFF', time: t3.label, mins: t3.mins, isOff: true },
  ].sort((a, b) => a.mins - b.mins);

  // Determine exact active countdown window
  const mNow = wp.minsOfDay;
  let phaseIndex = 0;
  let startMins = 0;
  let target = milestones[0];
  let windowMinutes = 1;
  let elapsedMinutes = 0;

  if (mNow < milestones[0].mins) {
    // Overnight -> First Lights ON (15:50)
    phaseIndex = 0;
    target = milestones[0];
    startMins = milestones[2].mins - 1440; // Previous night's 22:15
    windowMinutes = target.mins - startMins;
    elapsedMinutes = mNow - startMins;
  } else if (mNow < milestones[1].mins) {
    // 15:50 -> 17:20
    phaseIndex = 1;
    target = milestones[1];
    startMins = milestones[0].mins;
    windowMinutes = target.mins - startMins;
    elapsedMinutes = mNow - startMins;
  } else if (mNow < milestones[2].mins) {
    // 17:20 -> 22:15
    phaseIndex = 2;
    target = milestones[2];
    startMins = milestones[1].mins;
    windowMinutes = target.mins - startMins;
    elapsedMinutes = mNow - startMins;
  } else {
    // 22:15 -> Tomorrow 15:50
    phaseIndex = 3;
    target = { ...milestones[0], isTomorrow: true };
    startMins = milestones[2].mins;
    windowMinutes = (1440 - startMins) + milestones[0].mins;
    elapsedMinutes = mNow - startMins;
  }

  const remainingMinutes = Math.max(0, windowMinutes - elapsedMinutes);
  const progress = Math.max(0, Math.min(1, elapsedMinutes / Math.max(1, windowMinutes)));

  // Build deterministic daily+phase valid 9x9 Sudoku (81 cells)
  const seedRaw = `hardedge-sudoku|${wp.dateKey}|p${phaseIndex}|${t1.label}|${t2.label}|${t3.label}`;
  const seedHex = crypto.createHash('sha256').update(seedRaw).digest('hex').slice(0, 8).toUpperCase();
  const rng = mulberry32(hashSeed(seedHex));

  const grid = generateValidSudoku(rng);

  // Diagonal hard-edge sweep order for filling cells over time (18 clues stay fixed,
  // 63 progressive cells fill cleanly along a subtle diagonal Post-Painterly wave!)
  const allIndices = [];
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      allIndices.push({ r, c, key: r + c + rng() * 1.4 });
    }
  }
  const shuffledOrder = shuffle([...Array(81).keys()], rng);
  const clueSet = new Set(shuffledOrder.slice(0, 18)); // Always-visible base Sudoku anchors

  const fillOrder = allIndices
    .map((o) => ({ r: o.r, c: o.c, idx: o.r * 9 + o.c, key: o.key }))
    .filter((o) => !clueSet.has(o.idx))
    .sort((a, b) => a.key - b.key)
    .map((o) => o.idx);

  const totalProgressive = fillOrder.length; // 63
  const filledCount = Math.min(totalProgressive, Math.floor(progress * totalProgressive));
  const filledSet = new Set(fillOrder.slice(0, filledCount));
  const activeIdx = filledCount < totalProgressive ? fillOrder[filledCount] : -1;

  const states = milestones.map((ms) => {
    let status = 'upcoming';
    if (mNow >= ms.mins) status = 'done';
    if (phaseIndex < 3 && ms.id === target.id) status = 'next';
    if (phaseIndex === 3 && ms.id === milestones[0].id) status = 'next';
    return { ...ms, status };
  });

  const remH = Math.floor(remainingMinutes / 60);
  const remM = Math.floor(remainingMinutes % 60);

  return {
    dateKey: wp.dateKey,
    timeHm: wp.timeHm,
    timezone: wp.tz,
    phaseIndex,
    phaseTitle: target.name,
    targetTime: target.time,
    targetIsOff: Boolean(target.isOff),
    targetIsTomorrow: Boolean(target.isTomorrow),
    remainingMinutes: Math.round(remainingMinutes),
    remainingLabel: remH > 0 ? `${remH}h ${String(remM).padStart(2, '0')}m` : `${remM}m`,
    progressPct: Math.round(progress * 100),
    solvedTotal: 18 + filledCount,
    clueCount: 18,
    progressiveSolved: filledCount,
    totalProgressive,
    seedHex,
    grid,
    clueIndices: [...clueSet],
    filledIndices: [...filledSet],
    activeIdx,
    milestones: states,
    style: ['post-painterly', 'high-contrast', 'minimal'].includes(config?.style)
      ? config.style
      : 'post-painterly',
    showNumbers: config?.showNumbers !== false,
  };
}
