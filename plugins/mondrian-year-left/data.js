import crypto from 'node:crypto';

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
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const map = {};
  for (const p of fmt.formatToParts(date)) map[p.type] = p.value;
  return {
    tz,
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    weekday: map.weekday || '',
  };
}

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y, m1) {
  return new Date(Date.UTC(y, m1, 0)).getUTCDate();
}

function getIsoWeek(year, month1, day) {
  const dt = new Date(Date.UTC(year, month1 - 1, day));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  return Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
}

export default async function fetchData({ config }) {
  const now = new Date();
  const requestedTz = String(config?.timezone || 'Europe/Copenhagen').trim() || 'Europe/Copenhagen';
  const wp = getWallParts(now, requestedTz);

  const leap = isLeapYear(wp.year);
  const totalDays = leap ? 366 : 365;

  const months = [];
  let dayOfYear = 0;
  for (let m = 1; m <= 12; m++) {
    const dim = daysInMonth(wp.year, m);
    const startDoy = (months.length === 0 ? 0 : months[months.length - 1].endDoy) + 1;
    const endDoy = startDoy + dim - 1;
    if (m < wp.month) dayOfYear += dim;
    else if (m === wp.month) dayOfYear += wp.day;
    months.push({ month: m, days: dim, startDoy, endDoy });
  }

  const daysElapsed = dayOfYear;
  const daysLeft = Math.max(0, totalDays - dayOfYear);
  const pctElapsed = Number(((dayOfYear / totalDays) * 100).toFixed(1));
  const pctLeft = Number(((daysLeft / totalDays) * 100).toFixed(1));
  const isoWeek = getIsoWeek(wp.year, wp.month, wp.day);
  const totalWeeks = leap || new Date(Date.UTC(wp.year, 0, 1)).getUTCDay() === 4 ? 53 : 52;
  const quarter = Math.ceil(wp.month / 3);

  // Build exact quarter completion ratios
  const quarters = [1, 2, 3, 4].map((q) => {
    const mStart = (q - 1) * 3 + 1;
    let qTotal = 0;
    let qDone = 0;
    for (let m = mStart; m < mStart + 3; m++) {
      const dim = months[m - 1].days;
      qTotal += dim;
      if (m < wp.month) qDone += dim;
      else if (m === wp.month) qDone += wp.day;
    }
    return {
      q,
      done: qDone,
      total: qTotal,
      pct: Math.round((qDone / qTotal) * 100),
      active: q === quarter,
    };
  });

  const dateKey = `${wp.year}-${String(wp.month).padStart(2, '0')}-${String(wp.day).padStart(2, '0')}`;
  const customSeed = String(config?.seed || '').trim();
  const seedRaw = customSeed || `mondrian-year|${dateKey}`;
  const seedHex = crypto.createHash('sha256').update(seedRaw).digest('hex').slice(0, 8).toUpperCase();

  return {
    dateKey,
    timeHm: `${String(wp.hour).padStart(2, '0')}:${String(wp.minute).padStart(2, '0')}`,
    timezone: wp.tz,
    year: wp.year,
    month: wp.month,
    day: wp.day,
    weekday: wp.weekday,
    isLeap: leap,
    totalDays,
    dayOfYear,
    daysElapsed,
    daysLeft,
    weeksLeft: Math.max(0, totalWeeks - isoWeek),
    isoWeek,
    totalWeeks,
    quarter,
    pctElapsed,
    pctLeft,
    hoursLeftToday: Math.max(0, 23 - wp.hour),
    months,
    quarters,
    seedHex,
    customSeed: Boolean(customSeed),
    focusPhrase: String(config?.focusPhrase || 'Focus on what matters').trim() || 'Focus on what matters',
    language: config?.language === 'da' ? 'da' : 'en',
    textureStyle: ['classic', 'lithograph', 'minimal'].includes(config?.textureStyle)
      ? config.textureStyle
      : 'lithograph',
  };
}
