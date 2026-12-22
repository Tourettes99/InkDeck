import { parseTimeToMinutes, resolveActiveSchedule } from './scheduler.js';

// Realistic TRMNL OG (ESP32-C3 + 2000mAh Li-ion + 7.5" UC8179 EPD) model
// Matches frontend estimateBatteryLife() constants 1:1 so UI numbers always align.
export const BATTERY_CAPACITY_MAH = 2000;
export const SLEEP_BASE_MAH_PER_DAY = 1.6; // 0.6 mAh deep sleep (~25uA) + 1.0 mAh Li-ion self-discharge (~1.5%/mo)
export const WAKE_COST_MAH = 0.132; // ~5s Wi-Fi sync + e-paper refresh @ ~95 mA avg
export const MAX_ESTIMATED_DAYS = 540;

function getWindowHours(winEnabled, winStart, winEnd) {
  if (!winEnabled) return 24;
  const a = parseTimeToMinutes(winStart, 420);
  const b = parseTimeToMinutes(winEnd, 1320);
  if (a === b) return 24;
  const mins = a < b ? b - a : 1440 - a + b;
  return Math.max(0.5, mins / 60);
}

function isMinuteInsideWindow(minuteOfDay, winEnabled, winStart, winEnd) {
  if (!winEnabled) return true;
  const a = parseTimeToMinutes(winStart, 420);
  const b = parseTimeToMinutes(winEnd, 1320);
  if (a === b) return true;
  if (a < b) return minuteOfDay >= a && minuteOfDay < b;
  return minuteOfDay >= a || minuteOfDay < b;
}

function calcStandaloneMetrics(profile, currentBattPct) {
  const sleepSeconds = Math.max(15, Math.min(604800, Number(profile.sleepSeconds || 300)));
  const winEnabled = Boolean(profile.activeWindowEnabled);
  const winStart = profile.windowStart || '07:00';
  const winEnd = profile.windowEnd || '22:00';

  const activeHours = getWindowHours(winEnabled, winStart, winEnd);
  const wakesPerDay =
    sleepSeconds >= 86400
      ? 86400 / sleepSeconds
      : Math.max(1, (activeHours * 3600) / sleepSeconds);

  const wakeMahPerDay = wakesPerDay * WAKE_COST_MAH;
  const mahPerDay = SLEEP_BASE_MAH_PER_DAY + wakeMahPerDay;
  const pctPerDay = (mahPerDay / BATTERY_CAPACITY_MAH) * 100;
  const fullDays = Math.min(MAX_ESTIMATED_DAYS, BATTERY_CAPACITY_MAH / mahPerDay);
  const curPct = currentBattPct && currentBattPct > 0 ? Math.min(100, Number(currentBattPct)) : null;
  const remainingDays = curPct ? (fullDays * curPct) / 100 : null;

  return {
    sleepSeconds,
    activeWindowEnabled: winEnabled,
    windowStart: winStart,
    windowEnd: winEnd,
    activeHours: Number(activeHours.toFixed(1)),
    wakesPerDay: Number(wakesPerDay.toFixed(2)),
    wakeMahPerDay: Number(wakeMahPerDay.toFixed(2)),
    mahPerDay: Number(mahPerDay.toFixed(2)),
    pctPerDay: Number(pctPerDay.toFixed(2)),
    fullDays: Number(fullDays.toFixed(1)),
    remainingDays: remainingDays != null ? Number(remainingDays.toFixed(1)) : null,
  };
}

/**
 * Computes combined and per-playlist battery consumption, savings, and remaining life
 * by simulating a full 7-day rolling schedule (5-minute resolution = 2016 slots).
 */
export function computePowerReport({
  playlists = [],
  activePlaylistId = 'standard',
  fallbackPlaylistId = 'standard',
  scheduleEnabled = false,
  schedules = [],
  globalPowerProfile = { sleepSeconds: 300, activeWindowEnabled: false, windowStart: '07:00', windowEnd: '22:00' },
  currentBattPct = null,
  now = new Date(),
}) {
  const gSleep = Math.max(15, Math.min(604800, Number(globalPowerProfile?.sleepSeconds || 300)));
  const gProfile = {
    sleepSeconds: gSleep,
    activeWindowEnabled: Boolean(globalPowerProfile?.activeWindowEnabled),
    windowStart: globalPowerProfile?.windowStart || '07:00',
    windowEnd: globalPowerProfile?.windowEnd || '22:00',
  };

  const curPct = currentBattPct && currentBattPct > 0 ? Math.min(100, Number(currentBattPct)) : null;
  const bookedIds = new Set((schedules || []).map((s) => s.playlistId));
  const useScheduleSim = Boolean(scheduleEnabled && Array.isArray(schedules) && schedules.length > 0);

  const plMap = new Map();
  const accum = new Map();

  for (const pl of playlists) {
    const hasCustom = Boolean(pl.powerProfile && pl.powerProfile.enabled);
    const effProf = hasCustom
      ? {
          sleepSeconds: Math.max(15, Math.min(604800, Number(pl.powerProfile.sleepSeconds || 300))),
          activeWindowEnabled: Boolean(pl.powerProfile.activeWindowEnabled),
          windowStart: pl.powerProfile.windowStart || '07:00',
          windowEnd: pl.powerProfile.windowEnd || '22:00',
        }
      : gProfile;

    const standalone = calcStandaloneMetrics(effProf, curPct);
    const entry = {
      id: pl.id,
      name: pl.name,
      itemsCount: (pl.items || []).length,
      isActiveNow: pl.id === activePlaylistId,
      isFallback: pl.id === fallbackPlaylistId,
      isBooked: bookedIds.has(pl.id),
      hasCustomProfile: hasCustom,
      profile: effProf,
      standalone,
    };
    plMap.set(pl.id, entry);
    accum.set(pl.id, {
      slots: 0,
      activeSlots: 0,
      wakesIn7Days: 0,
      baselineWakesIn7Days: 0,
    });
  }

  const STEP_MIN = 5;
  const STEP_SEC = STEP_MIN * 60;
  const TOTAL_SLOTS = (7 * 24 * 60) / STEP_MIN; // 2016 slots = 7 days
  const fallbackId = plMap.has(fallbackPlaylistId)
    ? fallbackPlaylistId
    : plMap.has(activePlaylistId)
      ? activePlaylistId
      : playlists[0]?.id || 'standard';

  // Determine honest baseline:
  // If any active window OR custom playlist profile is in use -> compare vs global sleep 24/7 (no window/overrides).
  // Otherwise, if global sleep > 5 min -> compare vs 5 min 24/7 standard.
  const anyOptimizationActive =
    gProfile.activeWindowEnabled ||
    playlists.some((pl) => pl.powerProfile && pl.powerProfile.enabled);

  const baselineSleepSec = anyOptimizationActive ? gProfile.sleepSeconds : Math.min(300, gProfile.sleepSeconds);
  const baselineMode = anyOptimizationActive ? 'unoptimized-global-24h' : 'default-5min-24h';

  let totalWakes7d = 0;
  let totalBaselineWakes7d = 0;

  if (useScheduleSim) {
    // Align start to the nearest 5-min boundary at current local day/hour
    const startMs = now.getTime();
    for (let i = 0; i < TOTAL_SLOTS; i++) {
      const t = new Date(startMs + i * STEP_SEC * 1000);
      const matched = resolveActiveSchedule(schedules, t);
      const plId = matched && plMap.has(matched.playlistId) ? matched.playlistId : fallbackId;
      const entry = plMap.get(plId);
      const st = accum.get(plId);
      if (!entry || !st) continue;

      st.slots += 1;
      const minuteOfDay = t.getHours() * 60 + t.getMinutes();
      const inside = isMinuteInsideWindow(
        minuteOfDay,
        entry.profile.activeWindowEnabled,
        entry.profile.windowStart,
        entry.profile.windowEnd
      );
      if (inside) st.activeSlots += 1;

      const slotWakes =
        entry.profile.sleepSeconds >= 86400
          ? STEP_SEC / entry.profile.sleepSeconds
          : inside
            ? STEP_SEC / entry.profile.sleepSeconds
            : 0;

      const slotBaselineWakes = STEP_SEC / baselineSleepSec;

      st.wakesIn7Days += slotWakes;
      st.baselineWakesIn7Days += slotBaselineWakes;
      totalWakes7d += slotWakes;
      totalBaselineWakes7d += slotBaselineWakes;
    }
  } else {
    // No active schedule -> active playlist runs 100% of the time
    const activeEntry = plMap.get(activePlaylistId) || plMap.values().next().value;
    if (activeEntry) {
      const st = accum.get(activeEntry.id);
      st.slots = TOTAL_SLOTS;
      st.activeSlots = Math.round((TOTAL_SLOTS * activeEntry.standalone.activeHours) / 24);
      st.wakesIn7Days = activeEntry.standalone.wakesPerDay * 7;
      st.baselineWakesIn7Days = (86400 / baselineSleepSec) * 7;
      totalWakes7d = st.wakesIn7Days;
      totalBaselineWakes7d = st.baselineWakesIn7Days;
    }
  }

  const totalWakesPerDay = totalWakes7d / 7;
  const totalWakeMahPerDay = totalWakesPerDay * WAKE_COST_MAH;
  const totalMahPerDay = SLEEP_BASE_MAH_PER_DAY + totalWakeMahPerDay;
  const totalPctPerDay = (totalMahPerDay / BATTERY_CAPACITY_MAH) * 100;
  const totalFullDays = Math.min(MAX_ESTIMATED_DAYS, BATTERY_CAPACITY_MAH / totalMahPerDay);
  const totalRemainingDays = curPct != null ? (totalFullDays * curPct) / 100 : null;

  const baselineWakesPerDay = totalBaselineWakes7d / 7;
  const baselineMahPerDay = SLEEP_BASE_MAH_PER_DAY + baselineWakesPerDay * WAKE_COST_MAH;
  const baselineFullDays = Math.min(MAX_ESTIMATED_DAYS, BATTERY_CAPACITY_MAH / baselineMahPerDay);

  const savedMahPerDay = baselineMahPerDay - totalMahPerDay;
  const savedPct = baselineMahPerDay > 0 ? (savedMahPerDay / baselineMahPerDay) * 100 : 0;
  const extraFullDays = totalFullDays - baselineFullDays;
  const extraRemainingDays = curPct != null ? (extraFullDays * curPct) / 100 : null;

  const estimatedEmptyAt =
    totalRemainingDays != null
      ? new Date(now.getTime() + totalRemainingDays * 86400 * 1000).toISOString()
      : null;

  const perPlaylist = playlists.map((pl) => {
    const entry = plMap.get(pl.id);
    const st = accum.get(pl.id);
    const shareRatio = TOTAL_SLOTS > 0 ? st.slots / TOTAL_SLOTS : 0;
    const sharePct = shareRatio * 100;
    const hoursPerDay = shareRatio * 24;

    const scheduledWakesPerDay = st.wakesIn7Days / 7;
    const scheduledBaseMah = SLEEP_BASE_MAH_PER_DAY * shareRatio;
    const scheduledWakeMah = scheduledWakesPerDay * WAKE_COST_MAH;
    const scheduledMahPerDay = scheduledBaseMah + scheduledWakeMah;

    const baselineSlotMah = SLEEP_BASE_MAH_PER_DAY * shareRatio + (st.baselineWakesIn7Days / 7) * WAKE_COST_MAH;
    const plSavedMahPerDay = baselineSlotMah - scheduledMahPerDay;

    // Standalone savings vs baseline 24/7
    const standaloneBaselineMah = SLEEP_BASE_MAH_PER_DAY + (86400 / baselineSleepSec) * WAKE_COST_MAH;
    const standaloneSavedPct =
      standaloneBaselineMah > 0
        ? ((standaloneBaselineMah - entry.standalone.mahPerDay) / standaloneBaselineMah) * 100
        : 0;

    return {
      id: entry.id,
      name: entry.name,
      itemsCount: entry.itemsCount,
      isActiveNow: entry.isActiveNow,
      isFallback: entry.isFallback,
      isBooked: entry.isBooked,
      hasCustomProfile: entry.hasCustomProfile,
      profile: entry.profile,
      sharePct: Number(sharePct.toFixed(1)),
      hoursPerDay: Number(hoursPerDay.toFixed(1)),
      standalone: entry.standalone,
      standaloneSavedPct: Number(standaloneSavedPct.toFixed(0)),
      scheduled: {
        wakesPerDay: Number(scheduledWakesPerDay.toFixed(1)),
        mahPerDay: Number(scheduledMahPerDay.toFixed(2)),
        savedMahPerDay: Number(plSavedMahPerDay.toFixed(2)),
        powerSharePct: totalMahPerDay > 0 ? Number(((scheduledMahPerDay / totalMahPerDay) * 100).toFixed(1)) : 0,
      },
    };
  });

  // Sort active/scheduled playlists first so the most relevant ones are on top
  perPlaylist.sort((a, b) => {
    if (b.sharePct !== a.sharePct) return b.sharePct - a.sharePct;
    if (a.isActiveNow !== b.isActiveNow) return a.isActiveNow ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return {
    mode: useScheduleSim ? 'scheduled' : 'active-only',
    capacityMah: BATTERY_CAPACITY_MAH,
    currentBattPct: curPct,
    baseline: {
      mode: baselineMode,
      sleepSeconds: baselineSleepSec,
      mahPerDay: Number(baselineMahPerDay.toFixed(2)),
      fullDays: Number(baselineFullDays.toFixed(1)),
    },
    total: {
      wakesPerDay: Number(totalWakesPerDay.toFixed(1)),
      mahPerDay: Number(totalMahPerDay.toFixed(2)),
      pctPerDay: Number(totalPctPerDay.toFixed(2)),
      fullDays: Number(totalFullDays.toFixed(1)),
      remainingDays: totalRemainingDays != null ? Number(totalRemainingDays.toFixed(1)) : null,
      estimatedEmptyAt,
      savedMahPerDay: Number(savedMahPerDay.toFixed(2)),
      savedPct: Number(savedPct.toFixed(0)),
      extraFullDays: Number(extraFullDays.toFixed(1)),
      extraRemainingDays: extraRemainingDays != null ? Number(extraRemainingDays.toFixed(1)) : null,
    },
    playlists: perPlaylist,
  };
}
