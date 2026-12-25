import fs from 'node:fs';
import path from 'node:path';
import { getActiveDataDir } from './config.js';

const getTimelineFile = () => path.join(getActiveDataDir(), 'year-timeline.json');
const MAX_ENTRIES = 25000;

const MONTH_LABELS_DA = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Maj', 'Jun',
  'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dec',
];
const MONTH_NAMES_DA = [
  'Januar', 'Februar', 'Marts', 'April', 'Maj', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'December',
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toLocalDateParts(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate || Date.now());
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return {
      dateObj: now,
      iso: now.toISOString(),
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
      hour: now.getHours(),
      dateKey: `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`,
    };
  }
  return {
    dateObj: d,
    iso: d.toISOString(),
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hour: d.getHours(),
    dateKey: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
  };
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export class TimelineStore {
  constructor() {
    this.data = {
      version: 1,
      seededFromHistory: false,
      unchangedChecks: 0,
      entries: [], // newest first
    };
    this.load();
  }

  load() {
    this.data = {
      version: 1,
      seededFromHistory: false,
      unchangedChecks: 0,
      entries: [],
    };
    try {
      const file = getTimelineFile();
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        this.data = {
          version: 1,
          seededFromHistory: Boolean(parsed.seededFromHistory),
          unchangedChecks: Number(parsed.unchangedChecks || 0),
          entries: Array.isArray(parsed.entries) ? parsed.entries : [],
        };
      }
    } catch (err) {
      console.error('[TIMELINE] Failed loading year-timeline.json:', err.message);
    }
  }

  save() {
    try {
      const file = getTimelineFile();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, file);
    } catch (err) {
      console.error('[TIMELINE] Failed saving year-timeline.json:', err.message);
    }
  }

  /**
   * One-time seed from existing real device_sync events in state.json history
   * (never invents synthetic events).
   */
  seedFromHistory(history, pluginsLookup) {
    if (this.data.seededFromHistory) return 0;
    this.data.seededFromHistory = true;
    const realSyncs = (Array.isArray(history) ? history : [])
      .filter((ev) => ev && ev.type === 'device_sync' && ev.pluginId && ev.unchanged !== true)
      .sort((a, b) => Date.parse(a.ts || 0) - Date.parse(b.ts || 0));

    let added = 0;
    for (const ev of realSyncs) {
      const p = toLocalDateParts(ev.ts);
      const pluginObj = pluginsLookup(ev.pluginId);
      const key = `${p.iso}|${ev.pluginId}|${ev.deviceId || ''}`;
      const exists = this.data.entries.some((e) => `${e.ts}|${e.pluginId}|${e.deviceId || ''}` === key);
      if (exists) continue;
      this.data.entries.unshift({
        ts: p.iso,
        year: p.year,
        month: p.month,
        day: p.day,
        hour: p.hour,
        date: p.dateKey,
        pluginId: ev.pluginId,
        pluginName: pluginObj?.manifest?.name || ev.pluginId,
        playlistId: null,
        playlistName: null,
        deviceId: ev.deviceId || null,
        action: ev.action || 'timer',
        bpp: pluginObj?.lastRender?.bpp || pluginObj?.effective?.bpp || null,
        frameHash: null,
        source: 'history',
      });
      added++;
    }
    this.save();
    return added;
  }

  /**
   * Records a display event whenever a frame is served to the TRMNL OG.
   * Skips creating duplicate cards for unchanged timer checks while still counting them.
   */
  recordDisplayEvent({
    ts = new Date().toISOString(),
    deviceId = null,
    pluginId,
    pluginName = null,
    playlistId = null,
    playlistName = null,
    bpp = null,
    action = 'timer',
    frameHash = null,
    unchanged = false,
    source = 'device',
  }) {
    if (!pluginId) return null;
    if (unchanged) {
      this.data.unchangedChecks = Number(this.data.unchangedChecks || 0) + 1;
      this.save();
      return null;
    }

    const p = toLocalDateParts(ts);
    const shortHash = frameHash ? String(frameHash).slice(0, 12) : null;

    // Avoid back-to-back exact duplicate (same plugin + same hash within 15 seconds)
    const latest = this.data.entries[0];
    if (
      latest &&
      latest.pluginId === pluginId &&
      latest.frameHash &&
      shortHash &&
      latest.frameHash === shortHash &&
      Math.abs(Date.parse(p.iso) - Date.parse(latest.ts)) < 15000
    ) {
      return null;
    }

    const entry = {
      ts: p.iso,
      year: p.year,
      month: p.month,
      day: p.day,
      hour: p.hour,
      date: p.dateKey,
      pluginId,
      pluginName: pluginName || pluginId,
      playlistId: playlistId || null,
      playlistName: playlistName || null,
      deviceId: deviceId || null,
      action: action || 'timer',
      bpp: bpp || null,
      frameHash: shortHash,
      source,
    };

    this.data.entries.unshift(entry);
    if (this.data.entries.length > MAX_ENTRIES) {
      this.data.entries = this.data.entries.slice(0, MAX_ENTRIES);
    }
    this.save();
    return entry;
  }

  getTimelineReport({
    year = null,
    month = null,
    date = null,
    pluginId = null,
    limit = 120,
    offset = 0,
    pluginsLookup = () => null,
    galleryUrlFor = () => null,
  } = {}) {
    const currentYear = new Date().getFullYear();
    const yearSet = new Set([currentYear]);
    for (const e of this.data.entries) {
      if (e.year) yearSet.add(Number(e.year));
    }
    const availableYears = [...yearSet].sort((a, b) => b - a);
    const selectedYear = year && yearSet.has(Number(year)) ? Number(year) : availableYears[0];

    const yearEntries = this.data.entries.filter((e) => Number(e.year) === selectedYear);

    const byPlugin = new Map();
    const byDay = new Map();
    const byMonth = Array.from({ length: 12 }, (_, idx) => ({
      month: idx + 1,
      label: MONTH_LABELS_DA[idx],
      name: MONTH_NAMES_DA[idx],
      count: 0,
      days: new Set(),
      pluginCounts: new Map(),
    }));
    const byHour = new Array(24).fill(0);

    for (const e of yearEntries) {
      const pName = pluginsLookup(e.pluginId)?.manifest?.name || e.pluginName || e.pluginId;

      // Plugin aggregates
      let pStat = byPlugin.get(e.pluginId);
      if (!pStat) {
        pStat = {
          id: e.pluginId,
          name: pName,
          count: 0,
          firstShownAt: e.ts,
          lastShownAt: e.ts,
          galleryUrl: galleryUrlFor(e.pluginId),
        };
        byPlugin.set(e.pluginId, pStat);
      }
      pStat.count++;
      if (e.ts < pStat.firstShownAt) pStat.firstShownAt = e.ts;
      if (e.ts > pStat.lastShownAt) pStat.lastShownAt = e.ts;

      // Day aggregates
      let dStat = byDay.get(e.date);
      if (!dStat) {
        dStat = { date: e.date, count: 0, pluginCounts: new Map() };
        byDay.set(e.date, dStat);
      }
      dStat.count++;
      dStat.pluginCounts.set(e.pluginId, (dStat.pluginCounts.get(e.pluginId) || 0) + 1);

      // Month aggregates
      const mIdx = Math.max(0, Math.min(11, Number(e.month) - 1));
      byMonth[mIdx].count++;
      byMonth[mIdx].days.add(e.date);
      byMonth[mIdx].pluginCounts.set(e.pluginId, (byMonth[mIdx].pluginCounts.get(e.pluginId) || 0) + 1);

      // Hour histogram
      const h = Math.max(0, Math.min(23, Number(e.hour || 0)));
      byHour[h]++;
    }

    const totalShown = yearEntries.length;
    const topPlugins = [...byPlugin.values()]
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'da'))
      .map((p) => ({
        ...p,
        sharePct: totalShown > 0 ? Number(((p.count / totalShown) * 100).toFixed(1)) : 0,
      }));

    // Build full calendar-year heatmap
    const heatmap = [];
    const totalDaysInYear = isLeapYear(selectedYear) ? 366 : 365;
    let cursor = new Date(selectedYear, 0, 1);
    let longestStreak = 0;
    let runningStreak = 0;

    for (let i = 0; i < totalDaysInYear; i++) {
      const key = `${cursor.getFullYear()}-${pad2(cursor.getMonth() + 1)}-${pad2(cursor.getDate())}`;
      const dStat = byDay.get(key);
      const count = dStat ? dStat.count : 0;
      let topId = null;
      let topName = null;
      if (dStat && dStat.pluginCounts.size > 0) {
        const best = [...dStat.pluginCounts.entries()].sort((a, b) => b[1] - a[1])[0];
        topId = best[0];
        topName = pluginsLookup(topId)?.manifest?.name || byPlugin.get(topId)?.name || topId;
        runningStreak++;
        if (runningStreak > longestStreak) longestStreak = runningStreak;
      } else {
        runningStreak = 0;
      }
      heatmap.push({
        date: key,
        month: cursor.getMonth() + 1,
        weekday: cursor.getDay(), // 0=Sun..6=Sat
        count,
        topPluginId: topId,
        topPluginName: topName,
      });
      cursor.setDate(cursor.getDate() + 1);
    }

    const months = byMonth.map((m) => {
      let topId = null;
      let topName = null;
      if (m.pluginCounts.size > 0) {
        const best = [...m.pluginCounts.entries()].sort((a, b) => b[1] - a[1])[0];
        topId = best[0];
        topName = pluginsLookup(topId)?.manifest?.name || byPlugin.get(topId)?.name || topId;
      }
      return {
        month: m.month,
        label: m.label,
        name: m.name,
        count: m.count,
        activeDays: m.days.size,
        topPluginId: topId,
        topPluginName: topName,
      };
    });

    const topMonthObj = months.reduce(
      (best, m) => (m.count > best.count ? m : best),
      { month: null, name: null, label: null, count: 0 }
    );
    let bestHour = null;
    let bestHourCount = 0;
    for (let h = 0; h < 24; h++) {
      if (byHour[h] > bestHourCount) {
        bestHourCount = byHour[h];
        bestHour = h;
      }
    }

    // Filtered chronological entries
    let filtered = yearEntries;
    if (month) filtered = filtered.filter((e) => Number(e.month) === Number(month));
    if (date) filtered = filtered.filter((e) => e.date === String(date));
    if (pluginId) filtered = filtered.filter((e) => e.pluginId === String(pluginId));

    const safeLimit = Math.max(10, Math.min(500, Number(limit || 120)));
    const safeOffset = Math.max(0, Number(offset || 0));
    const entries = filtered.slice(safeOffset, safeOffset + safeLimit).map((e) => ({
      ...e,
      pluginName: pluginsLookup(e.pluginId)?.manifest?.name || e.pluginName || e.pluginId,
      galleryUrl: galleryUrlFor(e.pluginId),
    }));

    return {
      year: selectedYear,
      availableYears,
      unchangedChecks: Number(this.data.unchangedChecks || 0),
      summary: {
        totalShown,
        uniquePlugins: topPlugins.length,
        activeDays: byDay.size,
        longestStreak,
        topPlugin: topPlugins[0] || null,
        topMonth: topMonthObj.count > 0 ? topMonthObj : null,
        mostActiveHour: bestHourCount > 0 ? { hour: bestHour, count: bestHourCount } : null,
      },
      heatmap,
      months,
      byHour,
      topPlugins,
      filteredTotal: filtered.length,
      entries,
    };
  }
}
