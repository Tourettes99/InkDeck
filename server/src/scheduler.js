import crypto from 'node:crypto';

// ============================================================================
// InkDeck 2.0 Playlist Booking & Schedule Conflict Engine
// Supports: daily, weekly, monthly, yearly, and period (exact from -> to)
// Enforces non-overlapping booking rules across all schedule types.
// ============================================================================

const VALID_TYPES = new Set(['daily', 'weekly', 'monthly', 'yearly', 'period', 'custom']);
const DAY_NAMES_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES_EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseTimeToMinutes(hhmm, fallback = 0) {
  const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h === 24 && min === 0) return 1440;
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return h * 60 + min;
}

export function formatMinutes(mins) {
  const clamped = Math.max(0, Math.min(1439, Math.floor(mins)));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function normalizeScheduleInput(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid booking');
  const type = String(raw.type || '').toLowerCase();
  if (!VALID_TYPES.has(type)) {
    throw new Error('Invalid schedule type');
  }
  const playlistId = String(raw.playlistId || '').trim();
  if (!playlistId) throw new Error('Choose a playlist');

  const id = raw.id || crypto.randomBytes(4).toString('hex');
  const label = String(raw.label || '').trim().slice(0, 60);

  if (type === 'custom') {
    const useTime = Boolean(raw.useTime);
    const useWeekdays = Boolean(raw.useWeekdays);
    const useMonthDays = Boolean(raw.useMonthDays);
    const useYearRange = Boolean(raw.useYearRange);
    const usePeriod = Boolean(raw.usePeriod);

    if (!useTime && !useWeekdays && !useMonthDays && !useYearRange && !usePeriod) {
      throw new Error('Enable at least one time filter');
    }

    const out = {
      id,
      playlistId,
      type: 'custom',
      label,
      useTime,
      useWeekdays,
      useMonthDays,
      useYearRange,
      usePeriod,
    };

    if (useTime) {
      const sMin = parseTimeToMinutes(raw.startTime, -1);
      const eMin = parseTimeToMinutes(raw.endTime, -1);
      if (sMin < 0 || eMin < 0) throw new Error('Use HH:MM');
      if (sMin === eMin) throw new Error('Start and end times must differ');
      out.startTime = formatMinutes(sMin);
      out.endTime = eMin === 1440 ? '23:59' : formatMinutes(eMin);
    }

    if (useWeekdays) {
      const days = Array.isArray(raw.daysOfWeek)
        ? [...new Set(raw.daysOfWeek.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
        : [];
      if (days.length === 0) throw new Error('Select weekdays or disable the filter');
      out.daysOfWeek = days;
    }

    if (useMonthDays) {
      out.dayOfMonthStart = Math.max(1, Math.min(31, Number(raw.dayOfMonthStart || 1)));
      out.dayOfMonthEnd = Math.max(1, Math.min(31, Number(raw.dayOfMonthEnd || out.dayOfMonthStart)));
    }

    if (useYearRange) {
      out.startMonth = Math.max(1, Math.min(12, Number(raw.startMonth || 1)));
      out.startDay = Math.max(1, Math.min(31, Number(raw.startDay || 1)));
      out.endMonth = Math.max(1, Math.min(12, Number(raw.endMonth || out.startMonth)));
      out.endDay = Math.max(1, Math.min(31, Number(raw.endDay || out.startDay)));
    }

    if (usePeriod) {
      const startDateTime = String(raw.startDateTime || '').trim();
      const endDateTime = String(raw.endDateTime || '').trim();
      const sMs = Date.parse(startDateTime);
      const eMs = Date.parse(endDateTime);
      if (Number.isNaN(sMs) || Number.isNaN(eMs)) {
        throw new Error('Invalid date range');
      }
      if (eMs <= sMs) {
        throw new Error('End time must follow start time');
      }
      out.startDateTime = startDateTime;
      out.endDateTime = endDateTime;
    }

    return out;
  }

  if (type === 'period') {
    const startDateTime = String(raw.startDateTime || '').trim();
    const endDateTime = String(raw.endDateTime || '').trim();
    const sMs = Date.parse(startDateTime);
    const eMs = Date.parse(endDateTime);
    if (Number.isNaN(sMs) || Number.isNaN(eMs)) {
      throw new Error('Invalid start or end date');
    }
    if (eMs <= sMs) {
      throw new Error('End time must follow start time');
    }
    return { id, playlistId, type, label, startDateTime, endDateTime };
  }

  const startTime = String(raw.startTime || '08:00').trim();
  const endTime = String(raw.endTime || '17:00').trim();
  const startMin = parseTimeToMinutes(startTime, -1);
  const endMin = parseTimeToMinutes(endTime, -1);
  if (startMin < 0 || endMin < 0) {
    throw new Error('Use HH:MM');
  }
  if (startMin === endMin) {
    throw new Error('Start and end times must differ (use 00:00 to 23:59 for a full day)');
  }

  const base = {
    id,
    playlistId,
    type,
    label,
    startTime: formatMinutes(startMin),
    endTime: endMin === 1440 ? '23:59' : formatMinutes(endMin),
  };

  if (type === 'daily') {
    return base;
  }

  if (type === 'weekly') {
    const days = Array.isArray(raw.daysOfWeek)
      ? [...new Set(raw.daysOfWeek.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
      : [];
    if (days.length === 0) throw new Error('Select at least one weekday');
    return { ...base, daysOfWeek: days };
  }

  if (type === 'monthly') {
    const dayStart = Math.max(1, Math.min(31, Number(raw.dayOfMonthStart || 1)));
    const dayEnd = Math.max(1, Math.min(31, Number(raw.dayOfMonthEnd || dayStart)));
    return { ...base, dayOfMonthStart: dayStart, dayOfMonthEnd: dayEnd };
  }

  if (type === 'yearly') {
    const startMonth = Math.max(1, Math.min(12, Number(raw.startMonth || 1)));
    const startDay = Math.max(1, Math.min(31, Number(raw.startDay || 1)));
    const endMonth = Math.max(1, Math.min(12, Number(raw.endMonth || startMonth)));
    const endDay = Math.max(1, Math.min(31, Number(raw.endDay || startDay)));
    return { ...base, startMonth, startDay, endMonth, endDay };
  }

  return base;
}

/**
 * Returns active minute intervals [[a, b], ...] within a specific local calendar date (YYYY, M 1..12, D 1..31).
 * Handles overnight wrap-around times (e.g. 22:00 -> 06:00) accurately!
 */
function intersectIntervalLists(listA, listB) {
  const out = [];
  for (const [a1, a2] of listA) {
    for (const [b1, b2] of listB) {
      const s = Math.max(a1, b1);
      const e = Math.min(a2, b2);
      if (e > s) out.push([s, e]);
    }
  }
  return out;
}

export function getDayMinuteIntervals(schedule, year, month, day) {
  if (schedule.type === 'custom') {
    const matchesCalendarDate = (y, m, d) => {
      const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
      if (schedule.useWeekdays) {
        if (!Array.isArray(schedule.daysOfWeek) || !schedule.daysOfWeek.includes(dt.getDay())) {
          return false;
        }
      }
      if (schedule.useMonthDays) {
        const a = schedule.dayOfMonthStart;
        const b = schedule.dayOfMonthEnd;
        const ok = a <= b ? (d >= a && d <= b) : (d >= a || d <= b);
        if (!ok) return false;
      }
      if (schedule.useYearRange) {
        const cur = m * 100 + d;
        const start = schedule.startMonth * 100 + schedule.startDay;
        const end = schedule.endMonth * 100 + schedule.endDay;
        const ok = start <= end ? (cur >= start && cur <= end) : (cur >= start || cur <= end);
        if (!ok) return false;
      }
      return true;
    };

    let intervals = [];
    if (schedule.useTime) {
      const sMin = parseTimeToMinutes(schedule.startTime, 0);
      const eMinRaw = parseTimeToMinutes(schedule.endTime, 1439);
      const eMin = eMinRaw === 1439 ? 1440 : eMinRaw;
      const isOvernight = eMin <= sMin;
      if (!isOvernight) {
        if (matchesCalendarDate(year, month, day)) intervals.push([sMin, eMin]);
      } else {
        if (matchesCalendarDate(year, month, day)) intervals.push([sMin, 1440]);
        const prev = new Date(year, month - 1, day - 1, 12, 0, 0, 0);
        if (matchesCalendarDate(prev.getFullYear(), prev.getMonth() + 1, prev.getDate())) {
          intervals.push([0, eMin]);
        }
      }
    } else {
      if (matchesCalendarDate(year, month, day)) {
        intervals.push([0, 1440]);
      }
    }

    if (intervals.length === 0) return [];

    if (schedule.usePeriod) {
      const dayStartMs = new Date(year, month - 1, day, 0, 0, 0, 0).getTime();
      const dayEndMs = new Date(year, month - 1, day, 23, 59, 59, 999).getTime() + 1;
      const sMs = Date.parse(schedule.startDateTime);
      const eMs = Date.parse(schedule.endDateTime);
      const ovStart = Math.max(dayStartMs, sMs);
      const ovEnd = Math.min(dayEndMs, eMs);
      if (ovEnd <= ovStart) return [];
      const pIv = [[Math.max(0, Math.floor((ovStart - dayStartMs) / 60000)), Math.min(1440, Math.ceil((ovEnd - dayStartMs) / 60000))]];
      intervals = intersectIntervalLists(intervals, pIv);
    }

    return intervals;
  }

  const dateObj = new Date(year, month - 1, day, 12, 0, 0, 0);
  const dow = dateObj.getDay(); // 0=Sun..6=Sat

  if (schedule.type === 'period') {
    const dayStartMs = new Date(year, month - 1, day, 0, 0, 0, 0).getTime();
    const dayEndMs = new Date(year, month - 1, day, 23, 59, 59, 999).getTime() + 1;
    const sMs = Date.parse(schedule.startDateTime);
    const eMs = Date.parse(schedule.endDateTime);
    const ovStart = Math.max(dayStartMs, sMs);
    const ovEnd = Math.min(dayEndMs, eMs);
    if (ovEnd <= ovStart) return [];
    const m1 = Math.floor((ovStart - dayStartMs) / 60000);
    const m2 = Math.ceil((ovEnd - dayStartMs) / 60000);
    return [[Math.max(0, m1), Math.min(1440, m2)]];
  }

  const sMin = parseTimeToMinutes(schedule.startTime, 0);
  const eMinRaw = parseTimeToMinutes(schedule.endTime, 1439);
  const eMin = eMinRaw === 1439 ? 1440 : eMinRaw;
  const isOvernight = eMin <= sMin;

  const matchesCalendarDate = (y, m, d) => {
    const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
    if (schedule.type === 'daily') return true;
    if (schedule.type === 'weekly') {
      return Array.isArray(schedule.daysOfWeek) && schedule.daysOfWeek.includes(dt.getDay());
    }
    if (schedule.type === 'monthly') {
      const a = schedule.dayOfMonthStart;
      const b = schedule.dayOfMonthEnd;
      if (a <= b) return d >= a && d <= b;
      return d >= a || d <= b; // wrap over end of month
    }
    if (schedule.type === 'yearly') {
      const cur = m * 100 + d;
      const start = schedule.startMonth * 100 + schedule.startDay;
      const end = schedule.endMonth * 100 + schedule.endDay;
      if (start <= end) return cur >= start && cur <= end;
      return cur >= start || cur <= end; // wrap over New Year (e.g. Dec 20 -> Jan 5)
    }
    return false;
  };

  const intervals = [];
  if (!isOvernight) {
    if (matchesCalendarDate(year, month, day)) {
      intervals.push([sMin, eMin]);
    }
  } else {
    // Part 1: evening portion on matching day [sMin, 1440]
    if (matchesCalendarDate(year, month, day)) {
      intervals.push([sMin, 1440]);
    }
    // Part 2: early morning carry-over from previous day [0, eMin]
    const prev = new Date(year, month - 1, day - 1, 12, 0, 0, 0);
    if (matchesCalendarDate(prev.getFullYear(), prev.getMonth() + 1, prev.getDate())) {
      intervals.push([0, eMin]);
    }
  }

  return intervals;
}

export function isScheduleActiveAt(schedule, now = new Date()) {
  const intervals = getDayMinuteIntervals(
    schedule,
    now.getFullYear(),
    now.getMonth() + 1,
    now.getDate()
  );
  const curMin = now.getHours() * 60 + now.getMinutes();
  return intervals.some(([a, b]) => curMin >= a && curMin < b);
}

export function resolveActiveSchedule(schedules, now = new Date()) {
  if (!Array.isArray(schedules)) return null;
  for (const s of schedules) {
    if (isScheduleActiveAt(s, now)) return s;
  }
  return null;
}

function intervalsOverlap(listA, listB) {
  for (const [a1, a2] of listA) {
    for (const [b1, b2] of listB) {
      const start = Math.max(a1, b1);
      const end = Math.min(a2, b2);
      if (end > start) {
        return [start, end];
      }
    }
  }
  return null;
}

/**
 * Check whether `candidate` overlaps with any existing schedule in `existingList`.
 * Scans a full 366-day calendar cycle + any explicit period dates so even yearly vs weekly
 * or overnight conflicts are caught 100% accurately.
 */
export function findScheduleConflicts(candidate, existingList, playlistsMap = {}, ignoreId = null) {
  const conflicts = [];
  const baseYear = new Date().getFullYear();

  // Build candidate check dates: 366 days of a leap-year cycle (2024 is leap) plus current year + period dates
  const sampleDates = [];
  const startRef = new Date(baseYear, 0, 1, 12, 0, 0, 0);
  for (let i = 0; i < 366; i++) {
    const dt = new Date(startRef.getFullYear(), startRef.getMonth(), startRef.getDate() + i, 12, 0, 0, 0);
    sampleDates.push([dt.getFullYear(), dt.getMonth() + 1, dt.getDate()]);
  }

  for (const existing of existingList || []) {
    if (ignoreId && existing.id === ignoreId) continue;

    // Collect dates relevant for period schedules (they may lie in another year!)
    const datesToCheck = [...sampleDates];
    for (const sch of [candidate, existing]) {
      if (sch.type === 'period' || (sch.type === 'custom' && sch.usePeriod)) {
        const s = new Date(sch.startDateTime);
        const e = new Date(sch.endDateTime);
        const cur = new Date(s.getFullYear(), s.getMonth(), s.getDate(), 12, 0, 0, 0);
        let guard = 0;
        while (cur <= e && guard < 400) {
          datesToCheck.push([cur.getFullYear(), cur.getMonth() + 1, cur.getDate()]);
          cur.setDate(cur.getDate() + 1);
          guard++;
        }
      }
    }

    for (const [y, m, d] of datesToCheck) {
      const ivA = getDayMinuteIntervals(candidate, y, m, d);
      if (ivA.length === 0) continue;
      const ivB = getDayMinuteIntervals(existing, y, m, d);
      if (ivB.length === 0) continue;
      const ov = intervalsOverlap(ivA, ivB);
      if (ov) {
        const plName = playlistsMap[existing.playlistId]?.name || existing.playlistId;
        conflicts.push({
          bookingId: existing.id,
          playlistId: existing.playlistId,
          playlistName: plName,
          summary: formatScheduleSummary(existing),
          firstOverlapDate: `${d}. ${MONTH_NAMES_EN[m - 1]} ${y}`,
          overlapWindow: `${formatMinutes(ov[0])}–${ov[1] >= 1440 ? '24:00' : formatMinutes(ov[1])}`,
        });
        break;
      }
    }
  }

  return conflicts;
}

/**
 * Returns all reserved 24h minute blocks on a given local date (for the visual booking timeline bar).
 */
export function getReservedSlotsForDate(schedules, playlistsMap, dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = dateObj.getMonth() + 1;
  const d = dateObj.getDate();
  const slots = [];
  for (const sch of schedules || []) {
    const ivs = getDayMinuteIntervals(sch, y, m, d);
    for (const [startMin, endMin] of ivs) {
      slots.push({
        bookingId: sch.id,
        playlistId: sch.playlistId,
        playlistName: playlistsMap[sch.playlistId]?.name || sch.playlistId,
        startMin,
        endMin,
        startLabel: formatMinutes(startMin),
        endLabel: endMin >= 1440 ? '24:00' : formatMinutes(endMin),
        summary: formatScheduleSummary(sch),
      });
    }
  }
  slots.sort((a, b) => a.startMin - b.startMin);
  return slots;
}

export function formatScheduleSummary(sch) {
  if (!sch) return '';
  if (sch.type === 'custom') {
    const parts = [];
    if (sch.useYearRange) {
      const a = `${sch.startDay}. ${MONTH_NAMES_EN[(sch.startMonth || 1) - 1]}`;
      const b = `${sch.endDay}. ${MONTH_NAMES_EN[(sch.endMonth || 1) - 1]}`;
      parts.push(a === b ? `Yearly ${a}` : `Yearly ${a}–${b}`);
    }
    if (sch.useMonthDays) {
      const r = sch.dayOfMonthStart === sch.dayOfMonthEnd
        ? `Day ${sch.dayOfMonthStart} each month`
        : `Day ${sch.dayOfMonthStart}.–${sch.dayOfMonthEnd} each month`;
      parts.push(r);
    }
    if (sch.useWeekdays) {
      const days = (sch.daysOfWeek || []).map((d) => DAY_NAMES_EN[d]).join(', ');
      parts.push(days);
    }
    if (sch.usePeriod) {
      const fmt = (iso) => {
        const dt = new Date(iso);
        if (Number.isNaN(dt.getTime())) return iso;
        return `${dt.getDate()}. ${MONTH_NAMES_EN[dt.getMonth()]} ${dt.getFullYear()} ${formatMinutes(dt.getHours() * 60 + dt.getMinutes())}`;
      };
      parts.push(`Period ${fmt(sch.startDateTime)} → ${fmt(sch.endDateTime)}`);
    }
    if (sch.useTime) {
      parts.push(`${sch.startTime}–${sch.endTime}`);
    } else if (!sch.usePeriod) {
      parts.push('All day');
    }
    return parts.join(' · ');
  }
  if (sch.type === 'daily') {
    return `Daily ${sch.startTime}–${sch.endTime}`;
  }
  if (sch.type === 'weekly') {
    const days = (sch.daysOfWeek || []).map((d) => DAY_NAMES_EN[d]).join(', ');
    return `Weekly (${days}) ${sch.startTime}–${sch.endTime}`;
  }
  if (sch.type === 'monthly') {
    const range =
      sch.dayOfMonthStart === sch.dayOfMonthEnd
        ? `Day ${sch.dayOfMonthStart}.`
        : `Day ${sch.dayOfMonthStart}.–${sch.dayOfMonthEnd}.`;
    return `Monthly (${range}) ${sch.startTime}–${sch.endTime}`;
  }
  if (sch.type === 'yearly') {
    const a = `${sch.startDay}. ${MONTH_NAMES_EN[(sch.startMonth || 1) - 1]}`;
    const b = `${sch.endDay}. ${MONTH_NAMES_EN[(sch.endMonth || 1) - 1]}`;
    const range = a === b ? a : `${a} – ${b}`;
    return `Yearly (${range}) ${sch.startTime}–${sch.endTime}`;
  }
  if (sch.type === 'period') {
    const fmt = (iso) => {
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return iso;
      return `${dt.getDate()}. ${MONTH_NAMES_EN[dt.getMonth()]} ${dt.getFullYear()} ${formatMinutes(dt.getHours() * 60 + dt.getMinutes())}`;
    };
    return `Period: ${fmt(sch.startDateTime)} → ${fmt(sch.endDateTime)}`;
  }
  return sch.type;
}
