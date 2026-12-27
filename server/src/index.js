import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  API_TOKEN,
  DISPLAY_HEIGHT,
  DISPLAY_WIDTH,
  FIRMWARE_DIR,
  HOST,
  PLUGINS_DIR,
  PORT,
  PUBLIC_DIR,
  ensureDirectories,
  getActiveDataDir,
  getActiveFramesDir,
  getActiveGalleryDir,
  getActivePluginsDir,
  getLanAddresses,
} from './config.js';
import { ProfileStore, AVATAR_CHOICES, COLOR_CHOICES } from './profileStore.js';
import { StateStore } from './state.js';
import { TimelineStore } from './timelineStore.js';
import { InspirationStore } from './inspirationStore.js';
import { SettingsStore } from './settingsStore.js';
import { BrowserRenderer } from './renderer/browserRenderer.js';
import { PluginManager } from './plugins/pluginManager.js';
import { listSerialPorts, sendSerialCommand } from './device/usbManager.js';
import { addDoneItem, deleteDoneItem, getDoneSummary, updateDoneItem } from './doneStore.js';
import {
  addIntakeBox,
  bumpIntakeCount,
  deleteIntakeBox,
  getIntakeSummary,
  renameIntakeBox,
  resetTodayIntake,
} from './intakeStore.js';
import {
  advanceGalleryPage,
  getCardFieldBuffer,
  getCardsSummary,
  openDailyBoosterPack,
  setGalleryPage,
} from './weatherCardStore.js';
import {
  findScheduleConflicts,
  formatScheduleSummary,
  getReservedSlotsForDate,
  isScheduleActiveAt,
  normalizeScheduleInput,
  parseTimeToMinutes,
  resolveActiveSchedule,
} from './scheduler.js';
import { computePowerReport } from './powerEstimator.js';
import {
  VALID_ROTATION_MODES,
  computeAutoPaceSeconds,
  getRotationSummary,
  pickNextPlugin,
  recordPluginShown,
  resetPlaylistCycle,
  seedRotationFromTimeline,
} from './rotationEngine.js';

// ============================================================================
// InkDeck 2.0 - PC Sync Server, Headless Renderer, Plugin API & Web Studio
// ============================================================================

ensureDirectories();

const profiles = new ProfileStore();
const store = new StateStore();
const timeline = new TimelineStore();
const inspiration = new InspirationStore();
const settings = new SettingsStore();
const renderer = new BrowserRenderer();
const plugins = new PluginManager(store, (changedId) => {
  console.log(`[WATCH] Plugin "${changedId}" changed on disk -> scheduling fresh render`);
  renderPluginById(changedId, 'hot-reload').catch((err) => {
    console.error(`[WATCH] Render failed for "${changedId}":`, err.message);
  });
});

// Sync existing clean preview PNGs into data/gallery/<id>.png so gallery is populated immediately
function syncGalleryFromExistingFrames() {
  const galleryDir = getActiveGalleryDir();
  const framesDir = getActiveFramesDir();
  fs.mkdirSync(galleryDir, { recursive: true });
  for (const p of plugins.list()) {
    const src = path.join(framesDir, p.id, 'preview.png');
    const dst = path.join(galleryDir, `${p.id}.png`);
    if (!fs.existsSync(src)) continue;
    try {
      const needCopy = !fs.existsSync(dst) || fs.statSync(src).mtimeMs > fs.statSync(dst).mtimeMs;
      if (needCopy) {
        fs.copyFileSync(src, dst);
      }
    } catch (err) {
      console.error(`[GALLERY] Backfill failed for "${p.id}":`, err.message);
    }
  }
}
syncGalleryFromExistingFrames();
const seededCount = timeline.seedFromHistory(store.state.history, (id) => plugins.get(id));
if (seededCount > 0) {
  console.log(`[TIMELINE] Seeded ${seededCount} real display event(s) from existing history`);
}
const rotSeeded = seedRotationFromTimeline(store.state.playlists, timeline.data?.entries || []);
if (rotSeeded > 0) {
  store.save();
  console.log(`[ROTATION] Seeded fair-deck memory with ${rotSeeded} real display event(s) from Årstidslinje`);
}

const app = express();
app.use(express.json({ limit: '15mb' }));

// Optional bearer token protection (only enforced if INKDECK_TOKEN env var is set)
function checkAuth(req, res, next) {
  if (!API_TOKEN) return next();
  const auth = req.headers.authorization || '';
  if (auth === `Bearer ${API_TOKEN}` || req.query.token === API_TOKEN) {
    return next();
  }
  return res.status(401).json({ ok: false, error: 'unauthorized' });
}

// Silence favicon 404 console errors during headless rendering and Studio visits
app.get('/favicon.ico', (_req, res) => res.status(204).end());

// Serve plugin static assets strictly from the ACTIVE profile's plugin storage directory
app.use('/plugin-assets', (req, res, next) => {
  express.static(getActivePluginsDir(), { etag: false, maxAge: 0 })(req, res, next);
});

// Serve Web Studio frontend, Gallery, Year Timeline, Inspiration & utility pages
app.get('/profiles', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'profiles.html')));
app.get('/gallery', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'gallery.html')));
app.get('/timeline', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'timeline.html')));
app.get('/inspiration', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'inspiration.html')));
app.get('/saved', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'saved.html')));
app.get('/sketch', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'sketch.html')));
app.get('/calendar', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'calendar.html')));
app.get('/recharge', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'recharge.html')));
app.get('/health', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'health.html')));
app.get('/backup', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'backup.html')));
app.get('/themes', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'themes.html')));
app.get('/settings', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'settings.html')));
app.get('/done', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'done.html')));
app.get('/intake', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'intake.html')));
app.get('/cards', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'cards.html')));
app.use(express.static(PUBLIC_DIR));

function getLocalBaseUrl() {
  return `http://127.0.0.1:${PORT}`;
}

let lastAppliedBookingId = null;

function enrichSchedulesList(now = new Date()) {
  const active = store.state.scheduleEnabled ? resolveActiveSchedule(store.state.schedules, now) : null;
  return (store.state.schedules || []).map((s) => ({
    ...s,
    playlistName: store.state.playlists[s.playlistId]?.name || s.playlistId,
    summary: formatScheduleSummary(s),
    isActiveNow: Boolean(active && active.id === s.id),
  }));
}

async function applyScheduledPlaylistIfNeeded(shouldRender = false) {
  if (!store.state.scheduleEnabled) {
    lastAppliedBookingId = null;
    return null;
  }
  const now = new Date();
  const activeBooking = resolveActiveSchedule(store.state.schedules, now);

  if (activeBooking) {
    const targetPl = store.state.playlists[activeBooking.playlistId];
    const validItems = (targetPl?.items || []).filter((id) => plugins.get(id));
    if (targetPl && validItems.length > 0) {
      const switchedPlaylist = store.state.activePlaylistId !== targetPl.id;
      const switchedBooking = lastAppliedBookingId !== activeBooking.id;
      if (switchedPlaylist || switchedBooking) {
        lastAppliedBookingId = activeBooking.id;
        store.state.activePlaylistId = targetPl.id;
        // Fair-Deck Rotation: NEVER reset to #1 when switching playlists!
        // Pick the least-recently-shown / next unseen plugin in this playlist's persistent deck.
        const nextId = pickNextPlugin(targetPl, validItems, store.state.rotationMode || 'fair-deck', false) || validItems[0];
        const nextIdx = validItems.indexOf(nextId);
        store.state.playlistIndex = nextIdx >= 0 ? nextIdx : 0;
        if (store.state.activePluginId !== nextId) {
          selectPluginForDisplay(nextId, 'full');
          if (shouldRender) {
            await renderPluginById(nextId, 'schedule-switch').catch(() => {});
          }
        } else {
          store.save();
        }
        store.addEvent('schedule_activated', {
          bookingId: activeBooking.id,
          playlistId: targetPl.id,
          pluginId: nextId,
          summary: formatScheduleSummary(activeBooking),
        });
      }
      return activeBooking;
    }
  } else if (lastAppliedBookingId !== null) {
    // Booking window just ended -> cleanly return to fallback playlist WITHOUT resetting its cursor!
    lastAppliedBookingId = null;
    const fbId = store.state.fallbackPlaylistId;
    const fbPl = store.state.playlists[fbId];
    const validFb = (fbPl?.items || []).filter((id) => plugins.get(id));
    if (fbPl && validFb.length > 0 && store.state.activePlaylistId !== fbPl.id) {
      store.state.activePlaylistId = fbPl.id;
      const nextId = pickNextPlugin(fbPl, validFb, store.state.rotationMode || 'fair-deck', false) || validFb[0];
      const nextIdx = validFb.indexOf(nextId);
      store.state.playlistIndex = nextIdx >= 0 ? nextIdx : 0;
      if (store.state.activePluginId !== nextId) {
        selectPluginForDisplay(nextId, 'full');
        if (shouldRender) {
          await renderPluginById(nextId, 'schedule-fallback').catch(() => {});
        }
      } else {
        store.save();
      }
    }
  }
  return activeBooking;
}

function getEffectivePowerProfile(playlistObj = null) {
  const pl = playlistObj || store.getActivePlaylist();
  if (pl && pl.powerProfile && pl.powerProfile.enabled) {
    return {
      source: 'playlist',
      playlistId: pl.id,
      playlistName: pl.name,
      sleepSeconds: Math.max(15, Math.min(604800, Number(pl.powerProfile.sleepSeconds || 300))),
      activeWindowEnabled: Boolean(pl.powerProfile.activeWindowEnabled),
      windowStart: pl.powerProfile.windowStart || '07:00',
      windowEnd: pl.powerProfile.windowEnd || '22:00',
    };
  }
  const g = store.state.powerProfile || {};
  return {
    source: 'global',
    sleepSeconds: Math.max(15, Math.min(604800, Number(g.sleepSeconds || store.state.defaultSleepSeconds || 300))),
    activeWindowEnabled: Boolean(g.activeWindowEnabled),
    windowStart: g.windowStart || '07:00',
    windowEnd: g.windowEnd || '22:00',
  };
}

/**
 * Compute optimal deep-sleep duration (seconds) respecting both the target sleep interval
 * and optional active-window power-saving span (sleeps straight through quiet hours!).
 */
function computeSmartSleepSeconds(profile, now = new Date()) {
  const targetSec = Math.max(15, Math.min(604800, Number(profile.sleepSeconds || 300)));
  if (!profile.activeWindowEnabled) {
    return { sleepSeconds: targetSec, sleepingUntilWindow: false };
  }

  const startMin = parseTimeToMinutes(profile.windowStart, 420);
  const endMin = parseTimeToMinutes(profile.windowEnd, 1320);
  if (startMin === endMin) {
    return { sleepSeconds: targetSec, sleepingUntilWindow: false };
  }

  const curSecOfDay = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const startSec = startMin * 60;
  const endSec = endMin * 60;

  const isInside = (secOfDay) => {
    if (startSec < endSec) {
      return secOfDay >= startSec && secOfDay < endSec;
    }
    // Overnight active window (e.g. 20:00 -> 08:00)
    return secOfDay >= startSec || secOfDay < endSec;
  };

  const secondsUntilNextStart = (fromSecOfDay) => {
    let diff = startSec - fromSecOfDay;
    if (diff <= 0) diff += 86400;
    return Math.max(60, diff);
  };

  // If currently outside active window -> sleep straight until window opens!
  if (!isInside(curSecOfDay)) {
    return {
      sleepSeconds: Math.min(604800, secondsUntilNextStart(curSecOfDay)),
      sleepingUntilWindow: true,
    };
  }

  // If next wake would land outside active window (for sub-day intervals) -> skip straight to next window start!
  if (targetSec < 86400) {
    const nextSecOfDay = (curSecOfDay + targetSec) % 86400;
    if (!isInside(nextSecOfDay)) {
      return {
        sleepSeconds: Math.min(604800, secondsUntilNextStart(curSecOfDay)),
        sleepingUntilWindow: true,
      };
    }
  }

  return { sleepSeconds: targetSec, sleepingUntilWindow: false };
}

/**
 * Prevent a playlist's quiet-hours sleep (or long sleep interval) from sleeping past
 * the start of another booked playlist when automatic scheduling is enabled.
 */
function clampSleepToNextBookedPlaylist(sleepSeconds, currentPlaylistId, now = new Date()) {
  if (!store.state.scheduleEnabled || !Array.isArray(store.state.schedules) || store.state.schedules.length === 0) {
    return { sleepSeconds, wokenForBooking: false };
  }
  const maxScanSec = Math.min(sleepSeconds, 86400);
  if (maxScanSec <= 90) return { sleepSeconds, wokenForBooking: false };

  const startMs = now.getTime();
  // Step in 1-minute increments to catch exact booking starts (e.g. 09:30, 15:10, 20:10)
  for (let offsetSec = 60; offsetSec < maxScanSec; offsetSec += 60) {
    const t = new Date(startMs + offsetSec * 1000);
    const matched = resolveActiveSchedule(store.state.schedules, t);
    if (!matched || matched.playlistId === currentPlaylistId) continue;

    const targetPl = store.state.playlists[matched.playlistId];
    if (!targetPl) continue;
    const targetProf = getEffectivePowerProfile(targetPl);
    if (targetProf.activeWindowEnabled) {
      const sMin = parseTimeToMinutes(targetProf.windowStart, 420);
      const eMin = parseTimeToMinutes(targetProf.windowEnd, 1320);
      if (sMin !== eMin) {
        const tMin = t.getHours() * 60 + t.getMinutes();
        const inside = sMin < eMin ? tMin >= sMin && tMin < eMin : tMin >= sMin || tMin < eMin;
        if (!inside) continue;
      }
    }
    return {
      sleepSeconds: Math.max(60, offsetSec),
      wokenForBooking: true,
      nextBookingPlaylistId: matched.playlistId,
    };
  }
  return { sleepSeconds, wokenForBooking: false };
}

/**
 * Inspect whether the "morning-phrases" (Good Morning 3000) daily 08:00-09:10 Danish-time
 * window is active right now, just ended, or coming up soon.
 */
function getMorningPhraseWindowInfo(now = new Date()) {
  const mp = plugins.get('morning-phrases');
  if (!mp) return null;
  const cfg = plugins.getPluginConfig('morning-phrases') || {};
  const timeZone = String(cfg.timezone || 'Europe/Copenhagen').trim() || 'Europe/Copenhagen';
  const startHour = Math.max(0, Math.min(23, Math.floor(Number(cfg.startHour ?? 8))));
  const durationMinutes = Math.max(10, Math.min(240, Math.floor(Number(cfg.durationMinutes ?? 70))));

  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = {};
  for (const p of fmt.formatToParts(now)) parts[p.type] = p.value;
  const curSec = (Number(parts.hour) % 24) * 3600 + Number(parts.minute) * 60 + Number(parts.second);

  const startSec = startHour * 3600;
  const endSec = startSec + durationMinutes * 60;
  const isInside = curSec >= startSec && curSec < endSec;
  const justEnded = curSec >= endSec && curSec < endSec + 900;
  const secondsUntilStart = curSec < startSec ? startSec - curSec : 86400 - curSec + startSec;
  const secondsUntilEnd = isInside ? Math.max(60, endSec - curSec) : null;

  return { isInside, justEnded, secondsUntilStart, secondsUntilEnd };
}

function getActivePlugin() {
  const activeId = store.state.activePluginId;
  const p = plugins.get(activeId);
  if (p) return p;
  const first = plugins.list()[0];
  if (first) {
    store.state.activePluginId = first.id;
    store.save();
    return plugins.get(first.id);
  }
  return null;
}

function advancePlaylist(step = 1) {
  const activePl = store.getActivePlaylist();
  const list = (activePl.items || []).filter((id) => plugins.get(id));
  if (list.length === 0) return getActivePlugin();

  let nextId = null;
  if (step > 0) {
    // Persistent Fair-Deck or persistent Sequential cursor — guarantees 100% coverage!
    nextId = pickNextPlugin(activePl, list, store.state.rotationMode || 'fair-deck', true);
    if (nextId === store.state.activePluginId && list.length > 1) {
      nextId = pickNextPlugin(activePl, list, store.state.rotationMode || 'fair-deck', true) || nextId;
    }
  } else {
    // Manual "Previous" steps cleanly backward in list order
    const curIdx = list.indexOf(store.state.activePluginId);
    const baseIdx = curIdx >= 0 ? curIdx : 0;
    const prevIdx = (baseIdx + step + list.length) % list.length;
    nextId = list[prevIdx];
  }

  const nextIdx = Math.max(0, list.indexOf(nextId));
  store.state.playlistIndex = nextIdx;
  store.state.activePluginId = nextId || list[0];
  store.save();
  return plugins.get(store.state.activePluginId);
}

function selectPluginForDisplay(pluginId, refreshMode = 'full') {
  const plugin = plugins.get(pluginId);
  if (!plugin) throw new Error(`Plugin not found: ${pluginId}`);
  store.state.activePluginId = plugin.id;
  const activePl = store.getActivePlaylist();
  const idx = (activePl.items || []).indexOf(plugin.id);
  if (idx >= 0) store.state.playlistIndex = idx;
  store.state.pendingActivation = true;
  if (refreshMode && ['auto', 'fast', 'full', 'clean'].includes(refreshMode)) {
    store.state.pendingRefreshMode = refreshMode;
    if (refreshMode === 'clean') store.state.pendingClean = true;
  }
  store.save();
  return plugin;
}

async function renderPluginById(pluginId, trigger = 'manual', overrides = null, renderOptions = null) {
  const plugin = plugins.get(pluginId);
  if (!plugin) {
    throw new Error(`Plugin not found: ${pluginId}`);
  }

  const effectivePlugin = overrides
    ? { ...plugin, effective: { ...plugin.effective, ...overrides } }
    : plugin;

  const latestDevice = store.getLatestDevice();
  let liveData = {};
  try {
    liveData = await plugins.fetchPluginData(effectivePlugin, latestDevice);
  } catch (err) {
    console.error(`[DATA] Plugin "${pluginId}" data.js error:`, err.message);
    liveData = { _error: err.message };
  }

  const runtimeContext = {
    config: plugins.getPluginConfig(effectivePlugin.id),
    data: liveData,
    device: latestDevice || {},
  };

  try {
    const result = await renderer.renderPlugin(effectivePlugin, runtimeContext, getLocalBaseUrl(), renderOptions);
    store.state.renderCache[plugin.id] = {
      hash: result.hash,
      crc32: result.crc32,
      bpp: result.bpp,
      framePath: result.framePath,
      previewPath: result.previewPath,
      rawPath: result.rawPath,
      byteLength: result.byteLength,
      stats: result.stats,
      durationMs: result.durationMs,
      renderedAt: result.renderedAt,
      consoleErrors: result.consoleErrors,
      error: null,
    };
    store.addEvent('render', {
      pluginId: plugin.id,
      trigger,
      hash: result.hash.slice(0, 12),
      bpp: result.bpp,
      durationMs: result.durationMs,
      blackPct: result.stats.blackPct,
    });
    return result;
  } catch (err) {
    store.state.renderCache[plugin.id] = {
      ...(store.state.renderCache[plugin.id] || {}),
      error: err.message,
      renderedAt: new Date().toISOString(),
    };
    store.addEvent('render_error', { pluginId: plugin.id, trigger, error: err.message });
    throw err;
  }
}

async function ensureFreshRender(plugin, maxAgeSeconds = null) {
  const cache = store.state.renderCache[plugin.id];
  const thresholdSec = maxAgeSeconds ?? Math.max(15, Math.floor(plugin.effective.refreshSeconds * 0.85));
  const hasFile = cache && cache.framePath && fs.existsSync(cache.framePath);
  const ageSec = cache?.renderedAt
    ? (Date.now() - Date.parse(cache.renderedAt)) / 1000
    : Infinity;

  if (!hasFile || ageSec >= thresholdSec || cache.error) {
    await renderPluginById(plugin.id, 'sync');
  }
  return store.state.renderCache[plugin.id];
}

// ============================================================================
// DEVICE SYNC API (Called by TRMNL OG ESP32-C3 Firmware)
// ============================================================================

function restoreStateFromPeek(peek) {
  if (!peek) return null;
  if (peek.previousPlaylistId && store.state.playlists[peek.previousPlaylistId]) {
    store.state.activePlaylistId = peek.previousPlaylistId;
  }
  const prevPlugin = peek.previousPluginId ? plugins.get(peek.previousPluginId) : null;
  if (prevPlugin) {
    store.state.activePluginId = prevPlugin.id;
    const pl = store.getActivePlaylist();
    const idx = (pl.items || []).indexOf(prevPlugin.id);
    if (idx >= 0) store.state.playlistIndex = idx;
  } else {
    const pl = store.getActivePlaylist();
    const valid = (pl.items || []).filter((id) => plugins.get(id));
    if (valid.length > 0) {
      store.state.activePluginId = valid[0];
      store.state.playlistIndex = 0;
    }
  }
  store.state.activePeek = null;
  for (const dev of Object.values(store.state.devices || {})) {
    dev.nextFullRefreshDueAt = null;
  }
  store.save();
  return plugins.get(store.state.activePluginId);
}

app.get('/api/device/next', checkAuth, async (req, res) => {
  try {
    const deviceId = String(req.headers['x-inkdeck-device-id'] || 'unknown-device');
    const action = String(req.query.action || 'timer');
    const lastHash = String(req.headers['x-inkdeck-last-hash'] || '');

    const telemetry = {
      deviceName: String(req.headers['x-inkdeck-device-name'] || 'InkDeck-OG'),
      firmware: String(req.headers['x-inkdeck-firmware'] || ''),
      batteryMv: Number(req.headers['x-inkdeck-battery-mv'] || 0),
      batteryPct: Number(req.headers['x-inkdeck-battery-pct'] || 0),
      rssi: Number(req.headers['x-inkdeck-rssi'] || 0),
      bootCount: Number(req.headers['x-inkdeck-boot-count'] || 0),
      totalRefreshes: Number(req.headers['x-inkdeck-total-refreshes'] || 0),
      fastStreak: Number(req.headers['x-inkdeck-fast-streak'] || 0),
      lastRenderMs: Number(req.headers['x-inkdeck-last-render-ms'] || 0),
      lastHash,
      lastError: String(req.headers['x-inkdeck-last-error'] || ''),
      ip: req.ip,
      lastAction: action,
    };
    store.recordDeviceSync(deviceId, telemetry);

    const nowMs = Date.now();
    const nowDate = new Date();
    const forceClean = store.state.pendingClean || action === 'clean';
    const isLegacy100 = telemetry.firmware === '1.0.0';

    // ========================================================================
    // QUICK PEEK MODE ("Vis nu i 1 minut" — updates every 20s with counter!)
    // ========================================================================
    const peek = store.state.activePeek;
    if (peek && plugins.get(peek.pluginId)) {
      const durationSec = Math.max(20, Math.min(300, Number(peek.durationSeconds || 60)));
      const stepSec = Math.max(15, Math.min(60, Number(peek.stepSeconds || 20)));
      const totalSteps = Math.max(1, Math.round(durationSec / stepSec));
      const peekPluginObj = plugins.get(peek.pluginId);
      const isPagedPeekPlugin =
        peek.pluginId === 'acrylic-weather-cards' ||
        (Array.isArray(peekPluginObj?.manifest?.tags) && peekPluginObj.manifest.tags.includes('paged'));

      // Only medium-hold Clean cancels before starting — short button press (action=next) wakes & STARTS the peek!
      if (forceClean) {
        restoreStateFromPeek(peek);
      } else if (!peek.startedOnDeviceAt) {
        // Step 1 (00:00 / 01:00): Deliver the peeked plugin immediately (works for BOTH timer wake AND button tap!)
        const peekPlugin = peekPluginObj;
        peek.startedOnDeviceAt = nowMs;
        peek.expiresAt = nowMs + durationSec * 1000;
        peek.ticksDelivered = 1;
        store.state.pendingActivation = false;
        store.state.pendingRefreshMode = 'auto';
        store.save();

        const renderOpts = {
          peekOverlay: { elapsedSeconds: 0, totalSeconds: durationSec, stepIndex: 1, totalSteps },
        };
        const compatOverrides =
          isLegacy100 && peekPlugin.effective.mode === '2bit'
            ? { mode: '1bit', dither: 'atkinson', threshold: 148 }
            : null;
        const rendered = await renderPluginById(peekPlugin.id, 'peek-start', compatOverrides, renderOpts);

        store.recordDeviceSync(deviceId, {
          ...telemetry,
          displayedPluginId: peekPlugin.id,
          displayedPluginName: `${peekPlugin.manifest.name} (00:00/${String(Math.floor(durationSec / 60)).padStart(2, '0')}:${String(durationSec % 60).padStart(2, '0')})`,
          sleepSeconds: stepSec,
          targetSleepSeconds: stepSec,
          sleepingUntilWindow: false,
          powerSource: 'peek',
          nextSyncAt: new Date(nowMs + stepSec * 1000).toISOString(),
          nextFullRefreshDueAt: null,
        });
        store.addEvent('peek_tick', { pluginId: peekPlugin.id, elapsed: 0, total: durationSec, step: 1 });
        timeline.recordDisplayEvent({
          deviceId,
          pluginId: peekPlugin.id,
          pluginName: peekPlugin.manifest.name,
          playlistId: null,
          playlistName: 'Hurtig visning',
          bpp: rendered.bpp,
          action: 'peek',
          frameHash: rendered.hash,
          unchanged: false,
          source: 'device',
        });

        return res.json({
          ok: true,
          pluginId: peekPlugin.id,
          pluginName: peekPlugin.manifest.name,
          frameHash: rendered.hash,
          frameUrl: `/api/device/frame/${encodeURIComponent(peekPlugin.id)}/${rendered.hash}.inkd`,
          bpp: rendered.bpp,
          unchanged: false,
          forceClean: false,
          refreshMode: 'full',
          maxFastRefreshes: 4,
          sleepSeconds: stepSec,
          otaUrl: '',
          serverTime: nowDate.toISOString(),
        });
      } else if (action === 'next' && !isPagedPeekPlugin) {
        // Non-paged plugin: short button press during active peek skips back to normal playlist early
        restoreStateFromPeek(peek);
      } else {
        const elapsedRaw = Math.max(0, Math.round((nowMs - Number(peek.startedOnDeviceAt)) / 1000));
        if (elapsedRaw < durationSec - 5) {
          // If this peeked plugin is button-paged (e.g. Acrylic Vejrkort), short press FLIPS page inside peek!
          if (action === 'next' && peek.pluginId === 'acrylic-weather-cards') {
            advanceGalleryPage(1);
          }

          // Intermediate 20s tick (e.g. 00:20 / 01:00, 00:40 / 01:00)!
          const peekPlugin = peekPluginObj;
          const snappedElapsed = Math.min(durationSec - stepSec, Math.round(elapsedRaw / stepSec) * stepSec);
          const stepIndex = Math.min(totalSteps, Math.floor(snappedElapsed / stepSec) + 1);
          peek.ticksDelivered = stepIndex;
          store.save();

          const renderOpts = {
            peekOverlay: { elapsedSeconds: snappedElapsed, totalSeconds: durationSec, stepIndex, totalSteps },
          };
          const compatOverrides =
            isLegacy100 && peekPlugin.effective.mode === '2bit'
              ? { mode: '1bit', dither: 'atkinson', threshold: 148 }
              : null;
          const rendered = await renderPluginById(peekPlugin.id, 'peek-tick', compatOverrides, renderOpts);
          const remainSec = Math.max(15, Math.min(stepSec, durationSec - elapsedRaw));
          const mm = String(Math.floor(snappedElapsed / 60)).padStart(2, '0');
          const ss = String(snappedElapsed % 60).padStart(2, '0');

          store.recordDeviceSync(deviceId, {
            ...telemetry,
            displayedPluginId: peekPlugin.id,
            displayedPluginName: `${peekPlugin.manifest.name} (${mm}:${ss}/${String(Math.floor(durationSec / 60)).padStart(2, '0')}:${String(durationSec % 60).padStart(2, '0')})`,
            sleepSeconds: remainSec,
            targetSleepSeconds: remainSec,
            sleepingUntilWindow: false,
            powerSource: 'peek',
            nextSyncAt: new Date(nowMs + remainSec * 1000).toISOString(),
            nextFullRefreshDueAt: null,
          });
          store.addEvent('peek_tick', { pluginId: peekPlugin.id, elapsed: snappedElapsed, total: durationSec, step: stepIndex });

          return res.json({
            ok: true,
            pluginId: peekPlugin.id,
            pluginName: peekPlugin.manifest.name,
            frameHash: rendered.hash,
            frameUrl: `/api/device/frame/${encodeURIComponent(peekPlugin.id)}/${rendered.hash}.inkd`,
            bpp: rendered.bpp,
            unchanged: false,
            forceClean: false,
            refreshMode: rendered.bpp === 1 ? 'fast' : 'full',
            maxFastRefreshes: 4,
            sleepSeconds: remainSec,
            otaUrl: '',
            serverTime: nowDate.toISOString(),
          });
        } else {
          // 1 minute is UP -> cleanly restore previous running plugin & playlist!
          const restored = restoreStateFromPeek(peek);
          store.state.pendingActivation = true;
          store.state.pendingRefreshMode = 'full';
          store.save();
          if (restored) {
            await renderPluginById(restored.id, 'peek-restore').catch(() => {});
          }
          store.addEvent('peek_ended', { restoredPluginId: restored?.id || null });
        }
      }
    }

    // Evaluate playlist booking schedule before selecting next plugin!
    await applyScheduledPlaylistIfNeeded(false);

    let plugin = getActivePlugin();
    const hadPendingActivation = Boolean(store.state.pendingActivation);
    const prevDev = store.state.devices[deviceId] || {};
    const multiDayStillWaiting =
      !forceClean &&
      !hadPendingActivation &&
      action === 'timer' &&
      Boolean(prevDev.nextFullRefreshDueAt) &&
      Date.parse(prevDev.nextFullRefreshDueAt) > nowMs + 60000;

    const activePlForPick = store.getActivePlaylist();
    const hasMorningInPl =
      (activePlForPick.items || []).includes('morning-phrases') && Boolean(plugins.get('morning-phrases'));
    const morningInfo = hasMorningInPl ? getMorningPhraseWindowInfo(nowDate) : null;
    let forcedMorningPriority = false;

    if (hadPendingActivation) {
      // User explicitly chose a plugin in Web Studio / CLI / API:
      // Deliver THIS exact plugin now (whether wake came from timer OR physical button press!)
      store.state.pendingActivation = false;
      store.save();
    } else if (
      !multiDayStillWaiting &&
      action === 'timer' &&
      morningInfo &&
      (morningInfo.isInside || (morningInfo.justEnded && prevDev.displayedPluginId === 'morning-phrases'))
    ) {
      // Guarantee Good Morning 3000 displays at 08:00-09:10 DK time AND switches to its
      // "wait X hours" screen right at 09:10 when the 1h 10m morning showcase ends!
      plugin = plugins.get('morning-phrases');
      store.state.activePluginId = plugin.id;
      const mIdx = (activePlForPick.items || []).indexOf(plugin.id);
      if (mIdx >= 0) store.state.playlistIndex = mIdx;
      store.save();
      forcedMorningPriority = true;
    } else if (!multiDayStillWaiting && (action === 'next' || (action === 'timer' && store.state.playbackMode === 'playlist'))) {
      plugin = advancePlaylist(1);
    }

    if (!plugin) {
      return res.status(404).json({ ok: false, error: 'no_plugins_installed' });
    }

    // Acrylic Weather Cards Gallery Wall: advance to the next page of cards on every device refresh!
    let forcedGalleryRefresh = false;
    if (
      plugin.id === 'acrylic-weather-cards' &&
      !multiDayStillWaiting &&
      !hadPendingActivation &&
      (action === 'timer' || action === 'next')
    ) {
      advanceGalleryPage(1);
      forcedGalleryRefresh = true;
    }

    // Compatibility guard: firmware 1.0.0 cannot allocate a second 96KB 2-bit EPD buffer,
    // so deliver crisp 1-bit Atkinson (48KB) to 1.0.0 devices and native 2-bit 4-gray to 1.0.1+.
    let cache = store.state.renderCache[plugin.id];
    if (!multiDayStillWaiting || !cache) {
      if (isLegacy100 && plugin.effective.mode === '2bit') {
        await renderPluginById(plugin.id, 'sync-1bit-compat', {
          mode: '1bit',
          dither: 'atkinson',
          threshold: 148,
        });
        cache = store.state.renderCache[plugin.id];
      } else {
        const forceMaxAge = forcedGalleryRefresh
          ? 0
          : hadPendingActivation || forcedMorningPriority || action === 'next' || action === 'clean'
            ? 10
            : null;
        cache = await ensureFreshRender(plugin, forceMaxAge);
      }
    }

    const refreshMode = forceClean
      ? 'clean'
      : store.state.pendingRefreshMode !== 'auto'
        ? store.state.pendingRefreshMode
        : plugin.effective.refreshMode || 'auto';

    // Consume one-shot pending flags
    if (store.state.pendingClean || store.state.pendingRefreshMode !== 'auto') {
      store.state.pendingClean = false;
      store.state.pendingRefreshMode = 'auto';
      store.save();
    }

    const activePl = store.getActivePlaylist();
    const powerProf = getEffectivePowerProfile(activePl);
    const smart = computeSmartSleepSeconds(powerProf, nowDate);
    let targetSleep = smart.sleepSeconds;
    let wokeForMorning = false;

    // Optional Auto-Pace: when explicitly enabled, fit all plugins into the active booking window!
    const useAutoPace = Boolean(activePl?.autoPaceInWindow ?? store.state.autoPaceInWindow);
    if (useAutoPace && !smart.sleepingUntilWindow && store.state.scheduleEnabled) {
      const curBooking = resolveActiveSchedule(store.state.schedules, nowDate);
      const validInPl = (activePl.items || []).filter((id) => plugins.get(id));
      const paced = computeAutoPaceSeconds(curBooking, validInPl.length, targetSleep, 900);
      if (paced && paced < targetSleep) {
        targetSleep = paced;
      }
    }

    if (morningInfo && plugin.id === 'morning-phrases' && morningInfo.isInside && morningInfo.secondsUntilEnd) {
      // Hold the 08:00 Good Morning phrase cleanly for the full 1h 10m, then wake sharply at 09:10!
      targetSleep = Math.max(60, morningInfo.secondsUntilEnd);
      wokeForMorning = true;
    } else if (
      morningInfo &&
      !morningInfo.isInside &&
      morningInfo.secondsUntilStart > 60 &&
      morningInfo.secondsUntilStart < targetSleep
    ) {
      // Prevent a ~07:15 wake from overshooting 08:00 DK time
      targetSleep = morningInfo.secondsUntilStart;
      wokeForMorning = true;
    }

    const clamped = clampSleepToNextBookedPlaylist(targetSleep, activePl.id, nowDate);
    const idealSleep = clamped.sleepSeconds;
    const sleepingUntilWindow = smart.sleepingUntilWindow || clamped.wokenForBooking || wokeForMorning;

    const unchanged =
      multiDayStillWaiting ||
      (!forceClean && !hadPendingActivation && Boolean(lastHash) && lastHash === cache.hash);

    const remainingDueSec = multiDayStillWaiting
      ? Math.max(60, Math.round((Date.parse(prevDev.nextFullRefreshDueAt) - nowMs) / 1000))
      : idealSleep;

    const fwMaxSleep = telemetry.firmware === '1.0.0' ? 86400 : 604800;
    const sleepSeconds = Math.max(15, Math.min(fwMaxSleep, remainingDueSec));

    const nextFullRefreshDueAt = multiDayStillWaiting
      ? prevDev.nextFullRefreshDueAt
      : new Date(nowMs + idealSleep * 1000).toISOString();

    store.recordDeviceSync(deviceId, {
      ...telemetry,
      displayedPluginId: plugin.id,
      displayedPluginName: plugin.manifest.name,
      sleepSeconds,
      targetSleepSeconds: idealSleep,
      sleepingUntilWindow,
      powerSource: powerProf.source,
      nextSyncAt: new Date(nowMs + sleepSeconds * 1000).toISOString(),
      nextFullRefreshDueAt,
    });

    store.addEvent('device_sync', {
      deviceId,
      pluginId: plugin.id,
      action,
      unchanged,
      refreshMode,
      sleepSeconds,
      batteryPct: telemetry.batteryPct,
      rssi: telemetry.rssi,
    });

    const isPeekDelivery = Boolean(store.state.activePeek && store.state.activePeek.pluginId === plugin.id);
    if (!unchanged && !isPeekDelivery && activePl) {
      recordPluginShown(activePl, plugin.id, nowDate.toISOString());
      store.save();
    }

    timeline.recordDisplayEvent({
      deviceId,
      pluginId: plugin.id,
      pluginName: plugin.manifest.name,
      playlistId: activePl?.id || null,
      playlistName: activePl?.name || null,
      bpp: cache.bpp,
      action: isPeekDelivery ? 'peek' : action,
      frameHash: cache.hash,
      unchanged,
      source: 'device',
    });

    // Smart version-gated OTA: only send otaUrl if device firmware differs from firmware/ota-version.txt
    const otaBinPath = path.join(FIRMWARE_DIR, 'ota-release.bin');
    const otaVerPath = path.join(FIRMWARE_DIR, 'ota-version.txt');
    let otaUrl = '';
    if (fs.existsSync(otaBinPath) && fs.existsSync(otaVerPath)) {
      const targetVer = fs.readFileSync(otaVerPath, 'utf8').trim();
      if (targetVer && telemetry.firmware && telemetry.firmware !== targetVer) {
        otaUrl = '/api/device/ota';
        console.log(`[OTA] Offering firmware ${targetVer} to device ${deviceId} (current: ${telemetry.firmware})`);
      }
    }

    return res.json({
      ok: true,
      pluginId: plugin.id,
      pluginName: plugin.manifest.name,
      frameHash: cache.hash,
      frameUrl: `/api/device/frame/${encodeURIComponent(plugin.id)}/${cache.hash}.inkd`,
      bpp: cache.bpp,
      unchanged,
      forceClean,
      refreshMode,
      maxFastRefreshes: plugin.manifest.antiBurnIn?.maxFastRefreshes || store.state.antiBurnIn.maxFastRefreshes,
      sleepSeconds,
      otaUrl,
      serverTime: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[DEVICE/NEXT] Error:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/device/frame/:pluginId/:hash.inkd', checkAuth, (req, res) => {
  const pluginId = String(req.params.pluginId || '');
  const hash = String(req.params.hash || '');
  if (!/^[a-z0-9][a-z0-9-_]{1,63}$/.test(pluginId) || !/^[a-f0-9]{12,64}$/.test(hash)) {
    return res.status(400).json({ ok: false, error: 'invalid_frame_request' });
  }
  const framesDir = path.join(getActiveFramesDir(), pluginId);

  // Prefer the exact hash-addressed snapshot so a newer render landing between
  // /api/device/next and this download can never change the frame under the device.
  let framePath = path.join(framesDir, `${hash}.inkd`);
  if (!fs.existsSync(framePath)) {
    // Legacy fallback: frames rendered before hash snapshots existed only have latest.inkd
    const latestPath = path.join(framesDir, 'latest.inkd');
    const cachedHash = String(store.state.renderCache[pluginId]?.hash || '');
    if (fs.existsSync(latestPath) && (!cachedHash || cachedHash === hash)) {
      framePath = latestPath;
    }
  }
  if (!fs.existsSync(framePath)) {
    return res.status(404).json({ ok: false, error: 'frame_not_found' });
  }
  const buf = fs.readFileSync(framePath);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Length', String(buf.length));
  res.setHeader('Cache-Control', 'no-store');
  return res.send(buf);
});

app.get('/api/device/ota', checkAuth, (req, res) => {
  const otaBinPath = path.join(FIRMWARE_DIR, 'ota-release.bin');
  if (!fs.existsSync(otaBinPath)) {
    return res.status(404).json({ ok: false, error: 'no_ota_available' });
  }
  return res.sendFile(otaBinPath);
});

// ============================================================================
// MANAGEMENT & AI AGENT API (Web Studio, CLI, External AI Agents)
// ============================================================================

// ============================================================================
// UNIVERSAL WI-FI REMOTE MANIFEST API (Server-Driven Android TV Remote)
// Every new plugin, playlist, profile, action, or companion page added on
// the server automatically appears in the Android APK over Wi-Fi!
// ============================================================================

app.get('/api/remote/manifest', checkAuth, (req, res) => {
  const active = getActivePlugin();
  const activePl = store.getActivePlaylist();
  const activeCache = active ? store.state.renderCache[active.id] || null : null;
  const latestDevice = store.getLatestDevice();
  const now = new Date();
  const activeBooking = store.state.scheduleEnabled ? resolveActiveSchedule(store.state.schedules, now) : null;
  const globalRotMode = store.state.rotationMode || 'fair-deck';
  const playlistsList = store.listPlaylists();

  const validInActivePl = (activePl?.items || []).filter((id) => plugins.get(id));
  const rotSummary = activePl ? getRotationSummary(activePl, validInActivePl, globalRotMode) : null;
  const rotItemsById = new Map((rotSummary?.items || []).map((i) => [i.id, i]));

  const remotePlugins = plugins.list().map((p, idx) => {
    const ri = rotItemsById.get(p.id);
    const hasPreview = Boolean(fs.existsSync(path.join(getActiveFramesDir(), p.id, 'preview.png')));
    return {
      channel: idx + 1,
      id: p.id,
      name: p.manifest.name,
      description: p.manifest.description || '',
      mode: p.effective?.mode || p.manifest.mode,
      isActive: p.id === store.state.activePluginId,
      isOnScreen: Boolean(latestDevice && latestDevice.displayedPluginId === p.id),
      inActivePlaylist: validInActivePl.includes(p.id),
      seenCount: ri ? ri.count : null,
      isNextInDeck: Boolean(ri && ri.isNext),
      hasPreview,
      previewUrl: hasPreview ? `/api/plugins/${encodeURIComponent(p.id)}/preview.png?v=${encodeURIComponent(p.lastRender?.hash || '1')}` : null,
    };
  });

  const remotePlaylists = playlistsList.map((pl) => {
    const validItems = (pl.items || []).filter((id) => plugins.get(id));
    const sum = getRotationSummary(store.state.playlists[pl.id] || pl, validItems, globalRotMode);
    return {
      id: pl.id,
      name: pl.name,
      count: validItems.length,
      isActive: pl.id === store.state.activePlaylistId,
      items: validItems,
      cycle: sum.cycle,
      seenCount: sum.seenCount,
      fairnessPct: sum.fairnessPct,
      nextUpId: sum.nextPluginId,
    };
  });

  // Dynamic server-driven action keys (colored TV keys + extra remote buttons!)
  const remoteActions = [
    {
      id: 'clean',
      label: 'Clean',
      subtitle: 'Anti-Burn-In Flush',
      slot: 'red',
      method: 'POST',
      endpoint: '/api/device/clean',
      body: {},
    },
    {
      id: 're-render',
      label: 'Refresh',
      subtitle: 'Re-Render Active',
      slot: 'green',
      method: 'POST',
      endpoint: active ? `/api/plugins/${encodeURIComponent(active.id)}/render` : '/api/plugins/reload',
      body: {},
      enabled: Boolean(active),
    },
    {
      id: 'new-cycle',
      label: 'New Cycle',
      subtitle: 'Reset Fair Deck',
      slot: 'yellow',
      method: 'POST',
      endpoint: '/api/rotation/reset',
      body: { playlistId: activePl?.id || 'standard' },
    },
    {
      id: 'toggle-schedule',
      label: store.state.scheduleEnabled ? 'Sched ON' : 'Sched OFF',
      subtitle: 'Toggle Bookings',
      slot: 'blue',
      method: 'POST',
      endpoint: '/api/schedules/settings',
      body: { scheduleEnabled: !store.state.scheduleEnabled },
      active: Boolean(store.state.scheduleEnabled),
    },
    {
      id: 'toggle-rotation-mode',
      label: globalRotMode === 'fair-deck' ? 'Mode: Fair Deck' : 'Mode: Sequential',
      subtitle: 'Switch rotation strategy',
      slot: 'extra',
      method: 'POST',
      endpoint: '/api/rotation',
      body: { scope: 'global', rotationMode: globalRotMode === 'fair-deck' ? 'round-robin' : 'fair-deck' },
      active: globalRotMode === 'fair-deck',
    },
    {
      id: 'toggle-autopace',
      label: store.state.autoPaceInWindow ? 'Auto-Pace: ON' : 'Auto-Pace: OFF',
      subtitle: 'Fit all plugins into booking window',
      slot: 'extra',
      method: 'POST',
      endpoint: '/api/rotation',
      body: { scope: 'global', autoPaceInWindow: !store.state.autoPaceInWindow },
      active: Boolean(store.state.autoPaceInWindow),
    },
    {
      id: 'sync-gallery',
      label: 'Sync Gallery',
      subtitle: 'Update missing gallery PNGs',
      slot: 'extra',
      method: 'POST',
      endpoint: '/api/gallery/sync',
      body: {},
    },
    {
      id: 'reload-plugins',
      label: 'Reload Plugins',
      subtitle: 'Rescan active profile plugins/',
      slot: 'extra',
      method: 'POST',
      endpoint: '/api/plugins/reload',
      body: {},
    },
  ];

  if (store.state.activePeek) {
    remoteActions.unshift({
      id: 'cancel-peek',
      label: 'Cancel 1m Peek',
      subtitle: 'Return to running playlist now',
      slot: 'banner',
      method: 'DELETE',
      endpoint: '/api/peek',
      body: null,
      active: true,
    });
  }

  // Dynamic companion web views opened directly inside the remote app
  const quickLinks = [
    { id: 'studio', title: 'Studio', path: '/', icon: '🎛️' },
    { id: 'profiles', title: 'Profiles', path: '/profiles', icon: '👥' },
    { id: 'sketch', title: 'Sketchpad', path: '/sketch', icon: '✏️' },
    { id: 'gallery', title: 'Gallery', path: '/gallery', icon: '🖼️' },
    { id: 'timeline', title: 'Timeline', path: '/timeline', icon: '📈' },
    { id: 'calendar', title: 'Calendar', path: '/calendar', icon: '📅' },
    { id: 'inspiration', title: 'Inspiration', path: '/inspiration', icon: '✨' },
    { id: 'saved', title: 'Saved Pins', path: '/saved', icon: '⭐' },
    { id: 'done', title: 'Tasks (QR)', path: '/done', icon: '✅' },
    { id: 'intake', title: 'Counters (QR)', path: '/intake', icon: '🥤' },
    { id: 'cards', title: 'Weather Cards', path: '/cards', icon: '🃏' },
    { id: 'themes', title: 'Themes', path: '/themes', icon: '🎨' },
    { id: 'recharge', title: 'Recharge', path: '/recharge', icon: '🔋' },
    { id: 'health', title: 'Health Log', path: '/health', icon: '❤️' },
    { id: 'settings', title: 'Settings', path: '/settings', icon: '⚙️' },
  ];

  const activeProf = profiles.sanitize(profiles.getActive());
  res.json({
    ok: true,
    manifestVersion: 1,
    server: {
      name: 'InkDeck 2.0',
      version: '2.0.0',
      lanUrls: getLanAddresses(),
      uptimeSeconds: Math.floor(process.uptime()),
      serverTime: now.toISOString(),
    },
    activeProfile: activeProf,
    profiles: profiles.list().map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      color: p.color,
      hasPin: p.hasPin,
      isActive: p.isActive,
      pluginsCount: p.stats?.pluginsCount ?? 0,
    })),
    device: latestDevice
      ? {
          deviceId: latestDevice.deviceId,
          deviceName: latestDevice.deviceName || 'InkDeck-OG',
          firmware: latestDevice.firmware || '',
          batteryPct: latestDevice.batteryPct ?? null,
          batteryMv: latestDevice.batteryMv ?? null,
          rssi: latestDevice.rssi ?? null,
          displayedPluginId: latestDevice.displayedPluginId || null,
          displayedPluginName: latestDevice.displayedPluginName || null,
          sleepSeconds: latestDevice.sleepSeconds || null,
          sleepingUntilWindow: Boolean(latestDevice.sleepingUntilWindow),
          nextSyncAt: latestDevice.nextSyncAt || null,
          lastSeenAt: latestDevice.lastSeenAt || null,
        }
      : null,
    nowPlaying: {
      pluginId: active?.id || null,
      pluginName: active?.manifest?.name || 'No active plugin',
      playlistId: activePl?.id || null,
      playlistName: activePl?.name || 'Standard',
      previewUrl: active && activeCache ? `/api/plugins/${encodeURIComponent(active.id)}/preview.png?v=${encodeURIComponent(activeCache.hash || '1')}` : null,
      bpp: activeCache?.bpp || null,
      blackPct: activeCache?.stats?.blackPct ?? null,
      pendingActivation: Boolean(store.state.pendingActivation),
      pendingClean: Boolean(store.state.pendingClean),
      activePeek: store.state.activePeek || null,
      activeBooking: activeBooking
        ? {
            playlistName: store.state.playlists[activeBooking.playlistId]?.name || activeBooking.playlistId,
            summary: formatScheduleSummary(activeBooking),
          }
        : null,
      rotationMode: globalRotMode,
      fairDeck: rotSummary
        ? {
            cycle: rotSummary.cycle,
            seenCount: rotSummary.seenCount,
            total: rotSummary.total,
            fairnessPct: rotSummary.fairnessPct,
            nextPluginId: rotSummary.nextPluginId,
          }
        : null,
    },
    playlists: remotePlaylists,
    plugins: remotePlugins,
    remoteActions,
    quickLinks,
  });
});

app.get('/api/status', checkAuth, (req, res) => {
  const active = getActivePlugin();
  const activeCache = active ? store.state.renderCache[active.id] || null : null;
  const now = new Date();
  const activeBooking = store.state.scheduleEnabled ? resolveActiveSchedule(store.state.schedules, now) : null;
  const playlistsList = store.listPlaylists();
  const latestDevice = store.getLatestDevice();
  const powerReport = computePowerReport({
    playlists: playlistsList,
    activePlaylistId: store.state.activePlaylistId,
    fallbackPlaylistId: store.state.fallbackPlaylistId,
    scheduleEnabled: Boolean(store.state.scheduleEnabled),
    schedules: store.state.schedules || [],
    globalPowerProfile: store.state.powerProfile || { sleepSeconds: store.state.defaultSleepSeconds || 300 },
    currentBattPct: latestDevice?.batteryPct || null,
    now,
  });
  res.json({
    ok: true,
    version: '2.0.0',
    display: { width: DISPLAY_WIDTH, height: DISPLAY_HEIGHT },
    server: {
      port: PORT,
      lanUrls: getLanAddresses(),
      uptimeSeconds: Math.floor(process.uptime()),
    },
    playback: {
      mode: store.state.playbackMode,
      rotationMode: store.state.rotationMode || 'fair-deck',
      autoPaceInWindow: Boolean(store.state.autoPaceInWindow),
      activePluginId: store.state.activePluginId,
      activePlaylistId: store.state.activePlaylistId,
      fallbackPlaylistId: store.state.fallbackPlaylistId,
      scheduleEnabled: Boolean(store.state.scheduleEnabled),
      activeBooking: activeBooking
        ? {
            ...activeBooking,
            playlistName: store.state.playlists[activeBooking.playlistId]?.name || activeBooking.playlistId,
            summary: formatScheduleSummary(activeBooking),
          }
        : null,
      schedulesCount: (store.state.schedules || []).length,
      bookedPlaylistIds: [...new Set((store.state.schedules || []).map((s) => s.playlistId))],
      playlists: playlistsList,
      playlist: store.getActivePlaylist().items || [],
      pendingActivation: Boolean(store.state.pendingActivation),
      pendingClean: store.state.pendingClean,
      pendingRefreshMode: store.state.pendingRefreshMode,
      activePeek: store.state.activePeek || null,
      defaultSleepSeconds: store.state.powerProfile?.sleepSeconds || store.state.defaultSleepSeconds,
      powerProfile: store.state.powerProfile,
      effectivePowerProfile: getEffectivePowerProfile(store.getActivePlaylist()),
      usePluginInterval: Boolean(store.state.usePluginInterval),
    },
    powerReport,
    rotation: (() => {
      const globalMode = store.state.rotationMode || 'fair-deck';
      const byPlaylist = {};
      for (const pl of Object.values(store.state.playlists || {})) {
        const valid = (pl.items || []).filter((id) => plugins.get(id));
        const sum = getRotationSummary(pl, valid, globalMode);
        const autoPaceOn = Boolean(pl.autoPaceInWindow ?? store.state.autoPaceInWindow);
        const plBooking = (store.state.schedules || []).find((s) => s.playlistId === pl.id && s.useTime);
        const pacedSec = autoPaceOn && plBooking
          ? computeAutoPaceSeconds(plBooking, valid.length, getEffectivePowerProfile(pl).sleepSeconds, 900)
          : null;
        byPlaylist[pl.id] = {
          ...sum,
          autoPaceInWindow: autoPaceOn,
          pacedSleepSeconds: pacedSec,
        };
      }
      return {
        mode: globalMode,
        autoPaceInWindow: Boolean(store.state.autoPaceInWindow),
        activeSummary: byPlaylist[store.state.activePlaylistId] || null,
        byPlaylist,
      };
    })(),
    activeFrame: activeCache
      ? {
          pluginId: active.id,
          hash: activeCache.hash,
          bpp: activeCache.bpp,
          renderedAt: activeCache.renderedAt,
          durationMs: activeCache.durationMs,
          stats: activeCache.stats,
          previewUrl: `/api/plugins/${encodeURIComponent(active.id)}/preview.png?t=${Date.now()}`,
        }
      : null,
    devices: Object.values(store.state.devices),
    pluginsCount: plugins.plugins.size,
    history: store.state.history.slice(0, 25),
  });
});

app.get('/api/plugins', checkAuth, (req, res) => {
  res.json({ ok: true, plugins: plugins.list() });
});

app.get('/api/plugins/:id', checkAuth, (req, res) => {
  const item = plugins.list().find((p) => p.id === req.params.id);
  if (!item) return res.status(404).json({ ok: false, error: 'plugin_not_found' });
  res.json({ ok: true, plugin: item });
});

app.post('/api/plugins', checkAuth, async (req, res) => {
  try {
    const {
      id,
      manifest,
      files,
      activate = true,
      render = true,
      refreshMode = 'full',
      playlistId = null,
      playlistIds = null,
    } = req.body || {};
    const created = plugins.upsertPluginBundle({ id, manifest, files });

    // Place plugin into explicitly requested playlist(s), or active playlist by default
    const targetPls = Array.isArray(playlistIds)
      ? playlistIds
      : playlistId
        ? [playlistId]
        : [store.state.activePlaylistId];

    for (const plId of targetPls) {
      const pl = store.state.playlists[plId];
      if (pl && !pl.items.includes(created.id)) {
        pl.items.push(created.id);
      }
    }
    store.save();

    if (activate) {
      selectPluginForDisplay(created.id, refreshMode);
    }

    let renderResult = null;
    if (render) {
      renderResult = await renderPluginById(created.id, 'api-push');
    }

    res.status(201).json({
      ok: true,
      pluginId: created.id,
      activated: Boolean(activate),
      render: renderResult
        ? {
            hash: renderResult.hash,
            bpp: renderResult.bpp,
            durationMs: renderResult.durationMs,
            stats: renderResult.stats,
            consoleErrors: renderResult.consoleErrors,
            previewUrl: `/api/plugins/${encodeURIComponent(created.id)}/preview.png`,
          }
        : null,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.put('/api/plugins/:id/config', checkAuth, async (req, res) => {
  try {
    const { config, settings, render = true } = req.body || {};
    plugins.updatePluginConfig(req.params.id, config, settings);
    if (store.state.activePluginId === req.params.id) {
      store.state.pendingActivation = true;
      store.save();
    }
    let renderResult = null;
    if (render) {
      renderResult = await renderPluginById(req.params.id, 'config-update');
    }
    res.json({
      ok: true,
      pluginId: req.params.id,
      render: renderResult
        ? {
            hash: renderResult.hash,
            bpp: renderResult.bpp,
            stats: renderResult.stats,
            durationMs: renderResult.durationMs,
          }
        : null,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/plugins/:id/render', checkAuth, async (req, res) => {
  try {
    const result = await renderPluginById(req.params.id, 'api-render');
    res.json({
      ok: true,
      pluginId: result.pluginId,
      hash: result.hash,
      bpp: result.bpp,
      byteLength: result.byteLength,
      durationMs: result.durationMs,
      stats: result.stats,
      consoleErrors: result.consoleErrors,
      previewUrl: `/api/plugins/${encodeURIComponent(result.pluginId)}/preview.png?t=${Date.now()}`,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/plugins/:id/activate', checkAuth, async (req, res) => {
  try {
    const { refreshMode = 'full', render = true, playbackMode } = req.body || {};
    const plugin = selectPluginForDisplay(req.params.id, refreshMode);

    if (playbackMode === 'single' || playbackMode === 'playlist') {
      store.state.playbackMode = playbackMode;
      store.save();
    }

    let renderResult = null;
    if (render) {
      renderResult = await renderPluginById(plugin.id, 'activate');
    }

    res.json({
      ok: true,
      activePluginId: plugin.id,
      pendingActivation: true,
      pendingRefreshMode: store.state.pendingRefreshMode,
      render: renderResult
        ? {
            hash: renderResult.hash,
            bpp: renderResult.bpp,
            stats: renderResult.stats,
            durationMs: renderResult.durationMs,
          }
        : null,
    });
  } catch (err) {
    res.status(err.message.includes('not found') ? 404 : 500).json({ ok: false, error: err.message });
  }
});

app.post('/api/plugins/:id/peek', checkAuth, async (req, res) => {
  try {
    const plugin = plugins.get(req.params.id);
    if (!plugin) return res.status(404).json({ ok: false, error: 'Plugin ikke fundet' });

    const durationSeconds = Math.max(20, Math.min(300, Math.floor(Number(req.body?.durationSeconds || 60))));
    const stepSeconds = Math.max(15, Math.min(60, Math.floor(Number(req.body?.stepSeconds || 20))));
    const renderNow = req.body?.render !== false;

    // Preserve whatever plugin & playlist was running BEFORE this peek (if not already peeking!)
    const prev = store.state.activePeek;
    const previousPluginId = prev ? prev.previousPluginId : store.state.activePluginId;
    const previousPlaylistId = prev ? prev.previousPlaylistId : store.state.activePlaylistId;
    const previousPlaylistIndex = prev ? prev.previousPlaylistIndex : store.state.playlistIndex;
    const previousPlugin = plugins.get(previousPluginId);

    const peek = {
      pluginId: plugin.id,
      pluginName: plugin.manifest.name,
      durationSeconds,
      stepSeconds,
      previousPluginId,
      previousPluginName: previousPlugin?.manifest?.name || previousPluginId,
      previousPlaylistId,
      previousPlaylistIndex,
      requestedAt: new Date().toISOString(),
      startedOnDeviceAt: null,
      expiresAt: null,
      ticksDelivered: 0,
    };

    store.state.activePeek = peek;
    store.state.pendingActivation = true;
    store.state.pendingRefreshMode = 'full';
    for (const dev of Object.values(store.state.devices || {})) {
      dev.nextFullRefreshDueAt = null;
    }
    store.save();

    if (renderNow) {
      await renderPluginById(plugin.id, 'peek-preview', null, {
        peekOverlay: {
          elapsedSeconds: 0,
          totalSeconds: durationSeconds,
          stepIndex: 1,
          totalSteps: Math.max(1, Math.round(durationSecSafe(durationSeconds) / stepSeconds)),
        },
      });
    }

    store.addEvent('peek_queued', {
      pluginId: plugin.id,
      durationSeconds,
      stepSeconds,
      returnTo: previousPluginId,
    });

    return res.json({ ok: true, activePeek: peek });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

function durationSecSafe(v) {
  return Math.max(20, Math.min(300, Number(v || 60)));
}

app.delete('/api/peek', checkAuth, async (_req, res) => {
  const peek = store.state.activePeek;
  if (!peek) return res.json({ ok: true, cancelled: false });
  const restored = restoreStateFromPeek(peek);
  store.state.pendingActivation = true;
  store.state.pendingRefreshMode = 'full';
  store.save();
  if (restored) {
    await renderPluginById(restored.id, 'peek-cancel').catch(() => {});
  }
  return res.json({ ok: true, cancelled: true, restoredPluginId: restored?.id || null });
});

app.delete('/api/plugins/:id', checkAuth, (req, res) => {
  try {
    plugins.deletePlugin(req.params.id);
    const gPath = path.join(getActiveGalleryDir(), `${path.basename(req.params.id)}.png`);
    if (fs.existsSync(gPath)) {
      try { fs.unlinkSync(gPath); } catch {}
    }
    res.json({ ok: true, deleted: req.params.id });
  } catch (err) {
    res.status(404).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// Persistent Plugin PNG Gallery (data/gallery/<pluginId>.png)
// Always atomically replaces existing PNG whenever a plugin is re-rendered.
// ============================================================================

function safePluginSlug(raw) {
  const base = path.basename(String(raw || ''));
  return /^[a-zA-Z0-9._-]+$/.test(base) ? base : '';
}

function getGalleryUrlFor(pluginId) {
  const slug = safePluginSlug(pluginId);
  if (!slug) return null;
  const gPath = path.join(getActiveGalleryDir(), `${slug}.png`);
  if (!fs.existsSync(gPath)) return null;
  const stat = fs.statSync(gPath);
  return `/api/gallery/${encodeURIComponent(slug)}.png?v=${Math.floor(stat.mtimeMs)}`;
}

app.get('/api/gallery', checkAuth, (_req, res) => {
  const galleryDir = getActiveGalleryDir();
  const framesDir = getActiveFramesDir();
  const playlists = store.listPlaylists();
  const latestDev = store.getLatestDevice();
  const items = plugins.list()
    .map((p) => {
      const gPath = path.join(galleryDir, `${p.id}.png`);
      const exists = fs.existsSync(gPath);
      const stat = exists ? fs.statSync(gPath) : null;
      const playlistMemberships = playlists
        .filter((pl) => (pl.items || []).includes(p.id))
        .map((pl) => ({ id: pl.id, name: pl.name }));
      return {
        id: p.id,
        name: p.manifest.name,
        description: p.manifest.description || '',
        hasPng: exists,
        galleryUrl: exists ? `/api/gallery/${encodeURIComponent(p.id)}.png?v=${Math.floor(stat.mtimeMs)}` : null,
        rawUrl: fs.existsSync(path.join(framesDir, p.id, 'raw.png'))
          ? `/api/plugins/${encodeURIComponent(p.id)}/raw.png?v=${Math.floor(stat ? stat.mtimeMs : Date.now())}`
          : null,
        byteSize: stat ? stat.size : 0,
        updatedAt: stat ? stat.mtime.toISOString() : (p.lastRender?.renderedAt || null),
        bpp: p.lastRender?.bpp || (p.effective?.mode === '2bit' ? 2 : 1),
        stats: p.lastRender?.stats || null,
        playlists: playlistMemberships,
        isActive: p.id === store.state.activePluginId,
        isOnScreen: Boolean(latestDev && latestDev.displayedPluginId === p.id),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'da'));

  const totalBytes = items.reduce((sum, i) => sum + (i.byteSize || 0), 0);
  const savedCount = items.filter((i) => i.hasPng).length;
  res.json({
    ok: true,
    galleryDir,
    totalPlugins: items.length,
    savedCount,
    totalBytes,
    playlists: playlists.map((pl) => ({ id: pl.id, name: pl.name })),
    items,
  });
});

app.get('/api/gallery/:id.png', (req, res) => {
  const slug = safePluginSlug(req.params.id);
  if (!slug) return res.status(400).json({ ok: false, error: 'invalid_plugin_id' });
  const gPath = path.join(getActiveGalleryDir(), `${slug}.png`);
  if (!fs.existsSync(gPath)) {
    return res.status(404).json({ ok: false, error: 'gallery_png_not_found' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.sendFile(gPath);
});

app.post('/api/gallery/sync', checkAuth, async (req, res) => {
  try {
    const galleryDir = getActiveGalleryDir();
    const forceAll = Boolean(req.body?.all || req.query?.all === '1');
    const updated = [];
    const errors = [];
    for (const p of plugins.list()) {
      const gPath = path.join(galleryDir, `${p.id}.png`);
      if (!forceAll && fs.existsSync(gPath)) continue;
      try {
        await renderPluginById(p.id, 'gallery-sync');
        updated.push(p.id);
      } catch (err) {
        errors.push({ id: p.id, error: err.message });
      }
    }
    res.json({ ok: true, updated, errors, totalUpdated: updated.length });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// Year Display Timeline API ("Hvad blev vist i år")
// ============================================================================

app.get('/api/timeline', checkAuth, (req, res) => {
  const report = timeline.getTimelineReport({
    year: req.query.year ? Number(req.query.year) : null,
    month: req.query.month ? Number(req.query.month) : null,
    date: req.query.date ? String(req.query.date) : null,
    pluginId: req.query.pluginId ? String(req.query.pluginId) : null,
    limit: req.query.limit ? Number(req.query.limit) : 120,
    offset: req.query.offset ? Number(req.query.offset) : 0,
    pluginsLookup: (id) => plugins.get(id),
    galleryUrlFor: (id) => getGalleryUrlFor(id),
  });
  res.json({
    ok: true,
    ...report,
    allPlugins: plugins.list()
      .map((p) => ({ id: p.id, name: p.manifest.name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'da')),
  });
});

// ============================================================================
// Inspiration Board (Pinterest-style feed from TRMNL Recipes & Integrations)
// Accessible by both the user and any connected AI agent!
// ============================================================================

app.get('/api/inspiration', checkAuth, async (req, res) => {
  try {
    const type = String(req.query.type || 'all').toLowerCase();
    const q = String(req.query.q || '');
    const onlyScreen = req.query.onlyScreen === '1';
    const sort = req.query.sort === 'oldest' ? 'oldest' : 'newest';

    // Always serve cached items immediately for zero-wait Live Tiles, while refreshing
    // stale cache or auto-expanding older pages silently in the background!
    const needInitial = !inspiration.cache.items.length && req.query.noFetch !== '1';
    if (needInitial) {
      await inspiration.refresh({ recipePages: 3, pluginPages: 3, appendMore: false });
    } else if (req.query.noFetch !== '1') {
      if (!inspiration.isCacheFresh() && !inspiration.isRefreshing) {
        inspiration.refresh({ recipePages: 3, pluginPages: 3, appendMore: false }).catch(() => {});
      } else if (
        req.query.autoMore === '1' &&
        !inspiration.isRefreshing &&
        (!inspiration.cache.recipesDone || !inspiration.cache.pluginsDone) &&
        Date.now() - (inspiration.lastAutoExpandAt || 0) > 8000
      ) {
        inspiration.lastAutoExpandAt = Date.now();
        inspiration.syncFullCatalog().catch(() => {});
      }
    }

    res.json(inspiration.query({ type, q, onlyScreen, sort }));
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/inspiration/refresh', checkAuth, async (req, res) => {
  try {
    const appendMore = Boolean(req.body?.more || req.query.more === '1');
    const recipePages = Math.max(1, Math.min(6, Number(req.body?.recipePages || (appendMore ? 2 : 3))));
    const pluginPages = Math.max(1, Math.min(6, Number(req.body?.pluginPages || (appendMore ? 2 : 3))));
    const result = await inspiration.refresh({ recipePages, pluginPages, appendMore });
    res.json({
      ...result,
      ...inspiration.query({
        type: String(req.body?.type || 'all'),
        sort: req.body?.sort === 'oldest' ? 'oldest' : 'newest',
      }),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/inspiration/pinned', checkAuth, (_req, res) => {
  const items = inspiration.getPinned();
  res.json({ ok: true, count: items.length, items });
});

app.post('/api/inspiration/pin', checkAuth, (req, res) => {
  try {
    const out = inspiration.togglePin(req.body?.item || req.body?.id);
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.patch('/api/inspiration/pin', checkAuth, (req, res) => {
  try {
    const updated = inspiration.updatePinNote(req.body?.id, req.body?.note);
    res.json({ ok: true, item: updated });
  } catch (err) {
    res.status(404).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// #10 Settings (Theme, Language, Default Peek, Display Calibration)
// ============================================================================

app.get('/api/settings', checkAuth, (_req, res) => {
  res.json({ ok: true, settings: settings.get() });
});

app.put('/api/settings', checkAuth, (req, res) => {
  try {
    const updated = settings.update(req.body || {});
    res.json({ ok: true, settings: updated });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// Netflix-Style Multi-Profile System (Per-User Isolated Workspaces)
// ============================================================================

async function reloadAllStoresForActiveProfile() {
  lastAppliedBookingId = null;
  store.load();
  timeline.load();
  inspiration.load();
  settings.load();
  plugins.reloadAll();
  seedRotationFromTimeline(store.state.playlists, timeline.data?.entries || []);
  store.save();
  await plugins.restartWatcher();
  syncGalleryFromExistingFrames();
}

app.get('/api/profiles', checkAuth, (_req, res) => {
  res.json({
    ok: true,
    activeProfileId: profiles.data.activeProfileId,
    activeProfile: profiles.sanitize(profiles.getActive()),
    activePluginsDir: getActivePluginsDir(),
    profiles: profiles.list(),
    avatars: AVATAR_CHOICES,
    colors: COLOR_CHOICES,
  });
});

app.post('/api/profiles', checkAuth, (req, res) => {
  try {
    const created = profiles.create(req.body || {});
    res.status(201).json({
      ok: true,
      profile: created,
      profiles: profiles.list(),
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.put('/api/profiles/:id', checkAuth, (req, res) => {
  try {
    const updated = profiles.update(req.params.id, req.body || {});
    res.json({
      ok: true,
      profile: updated,
      activeProfile: profiles.sanitize(profiles.getActive()),
      profiles: profiles.list(),
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/profiles/:id', checkAuth, async (req, res) => {
  try {
    const wasActive = profiles.data.activeProfileId === req.params.id;
    const result = profiles.delete(req.params.id);
    if (wasActive) {
      await reloadAllStoresForActiveProfile();
      store.state.pendingActivation = true;
      store.state.pendingRefreshMode = 'full';
      store.save();
    }
    res.json({
      ok: true,
      ...result,
      activeProfile: profiles.sanitize(profiles.getActive()),
      activeSettings: settings.get(),
      profiles: profiles.list(),
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/profiles/switch', checkAuth, async (req, res) => {
  try {
    const { id, pin = '' } = req.body || {};
    if (!id) return res.status(400).json({ ok: false, error: 'Profile id is required' });

    const alreadyActive = profiles.data.activeProfileId === id;
    if (!alreadyActive) {
      // Flush current profile safely before switching active workspace dir
      try { store.save(); } catch {}
      try { timeline.save(); } catch {}
      try { settings.save(); } catch {}
    }

    const activeProfile = profiles.switchTo(id, pin);

    if (!alreadyActive) {
      await reloadAllStoresForActiveProfile();
      const activePlugin = getActivePlugin();
      store.state.pendingActivation = Boolean(activePlugin);
      store.state.pendingRefreshMode = activePlugin ? 'full' : 'auto';
      for (const dev of Object.values(store.state.devices || {})) {
        dev.nextFullRefreshDueAt = null;
      }
      store.save();
      if (activePlugin) {
        renderPluginById(activePlugin.id, 'profile-switch').catch(() => {});
      }
    }

    res.json({
      ok: true,
      switched: !alreadyActive,
      activeProfileId: activeProfile.id,
      activeProfile,
      settings: settings.get(),
      profiles: profiles.list(),
    });
  } catch (err) {
    const status = err.code === 'INVALID_PIN' ? 403 : 400;
    res.status(status).json({ ok: false, error: err.message, code: err.code || 'PROFILE_SWITCH_ERROR' });
  }
});

// ============================================================================
// #4 Full-Year Calendar & Playlist Planner
// ============================================================================

function buildDayBlocks(schedules, fallbackId, playlistsMap, year, month, day) {
  const blocks = [];
  let curPlId = null;
  let curBookingId = null;
  let curStart = 0;

  // Sample in 15-minute steps (96 slots/day) for fast, crisp schedule blocks
  for (let m = 0; m < 1440; m += 15) {
    const dt = new Date(year, month - 1, day, Math.floor(m / 60), m % 60, 0);
    const matched = store.state.scheduleEnabled ? resolveActiveSchedule(schedules, dt) : null;
    const plId = matched && playlistsMap[matched.playlistId] ? matched.playlistId : fallbackId;
    const bId = matched ? matched.id : null;
    if (plId !== curPlId || bId !== curBookingId) {
      if (curPlId !== null) {
        blocks.push({
          playlistId: curPlId,
          playlistName: playlistsMap[curPlId]?.name || curPlId,
          bookingId: curBookingId,
          startMin: curStart,
          endMin: m,
        });
      }
      curPlId = plId;
      curBookingId = bId;
      curStart = m;
    }
  }
  if (curPlId !== null) {
    blocks.push({
      playlistId: curPlId,
      playlistName: playlistsMap[curPlId]?.name || curPlId,
      bookingId: curBookingId,
      startMin: curStart,
      endMin: 1440,
    });
  }
  return blocks;
}

app.get('/api/calendar', checkAuth, (req, res) => {
  const now = new Date();
  const year = Math.max(2024, Math.min(2035, Number(req.query.year || now.getFullYear())));
  const schedules = store.state.schedules || [];
  const playlistsMap = store.state.playlists || {};
  const fallbackId = store.state.fallbackPlaylistId || store.state.activePlaylistId || 'standard';
  const playlists = store.listPlaylists().map((p) => ({
    id: p.id,
    name: p.name,
    itemsCount: (p.items || []).length,
    isFallback: p.id === fallbackId,
  }));

  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const totalDays = isLeap ? 366 : 365;
  const days = [];
  let cursor = new Date(year, 0, 1);

  for (let i = 0; i < totalDays; i++) {
    const y = cursor.getFullYear();
    const mo = cursor.getMonth() + 1;
    const d = cursor.getDate();
    const dateKey = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const blocks = buildDayBlocks(schedules, fallbackId, playlistsMap, y, mo, d);

    // Dominant playlist by total booked minutes
    const minsByPl = new Map();
    for (const b of blocks) {
      minsByPl.set(b.playlistId, (minsByPl.get(b.playlistId) || 0) + (b.endMin - b.startMin));
    }
    const bookedOnly = [...minsByPl.entries()].filter(([id]) => id !== fallbackId);
    const dominant = (bookedOnly.length ? bookedOnly : [...minsByPl.entries()])
      .sort((a, b) => b[1] - a[1])[0]?.[0] || fallbackId;

    days.push({
      date: dateKey,
      month: mo,
      day: d,
      weekday: cursor.getDay(),
      dominantPlaylistId: dominant,
      dominantPlaylistName: playlistsMap[dominant]?.name || dominant,
      hasBooking: blocks.some((b) => Boolean(b.bookingId)),
      blocks,
    });
    cursor.setDate(cursor.getDate() + 1);
  }

  res.json({
    ok: true,
    year,
    scheduleEnabled: Boolean(store.state.scheduleEnabled),
    fallbackPlaylistId: fallbackId,
    playlists,
    days,
  });
});

// ============================================================================
// Simple Recharge Planner (reuses existing computePowerReport)
// ============================================================================

function computeSimpleRecharge() {
  const latestDev = store.getLatestDevice();
  const s = settings.get();
  const power = computePowerReport({
    playlists: store.listPlaylists(),
    activePlaylistId: store.state.activePlaylistId,
    fallbackPlaylistId: store.state.fallbackPlaylistId,
    scheduleEnabled: store.state.scheduleEnabled,
    schedules: store.state.schedules,
    globalPowerProfile: store.state.powerProfile,
    currentBattPct: latestDev?.batteryPct ?? null,
    now: new Date(),
  });

  const curPct = latestDev?.batteryPct ?? null;
  const pctPerDay = Number(power.total?.pctPerDay || 0);
  const threshold = Number(s.chargeThresholdPct || 20);
  const remindBefore = Number(s.remindDaysBefore || 3);

  let daysUntilThreshold = null;
  let chargeDate = null;
  let status = 'unknown';

  if (curPct != null && pctPerDay > 0) {
    if (curPct <= threshold) {
      daysUntilThreshold = 0;
      chargeDate = new Date();
      status = 'charge_now';
    } else {
      daysUntilThreshold = Number(((curPct - threshold) / pctPerDay).toFixed(1));
      chargeDate = new Date(Date.now() + daysUntilThreshold * 86400 * 1000);
      status = daysUntilThreshold <= remindBefore ? 'charge_soon' : 'ok';
    }
  }

  return {
    ok: true,
    status,
    currentBattPct: curPct,
    batteryMv: latestDev?.batteryMv ?? null,
    lastSeenAt: latestDev?.lastSeenAt ?? null,
    chargeThresholdPct: threshold,
    remindDaysBefore: remindBefore,
    pctPerDay,
    mahPerDay: power.total?.mahPerDay ?? null,
    wakesPerDay: power.total?.wakesPerDay ?? null,
    fullDays: power.total?.fullDays ?? null,
    remainingDays: power.total?.remainingDays ?? null,
    estimatedEmptyAt: power.total?.estimatedEmptyAt ?? null,
    daysUntilThreshold,
    recommendedChargeAt: chargeDate ? chargeDate.toISOString() : null,
    mode: power.mode,
  };
}

app.get('/api/recharge', checkAuth, (_req, res) => {
  res.json(computeSimpleRecharge());
});

app.get('/api/recharge/reminder.ics', (_req, res) => {
  const r = computeSimpleRecharge();
  const target = r.recommendedChargeAt ? new Date(r.recommendedChargeAt) : new Date(Date.now() + 7 * 86400 * 1000);
  const ymd = (d) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const nextDay = new Date(target.getTime() + 86400 * 1000);
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//InkDeck//Recharge Planner//EN',
    'BEGIN:VEVENT',
    `UID:inkdeck-recharge-${ymd(target)}@local`,
    `DTSTAMP:${ymd(new Date())}T090000Z`,
    `DTSTART;VALUE=DATE:${ymd(target)}`,
    `DTEND;VALUE=DATE:${ymd(nextDay)}`,
    'SUMMARY:Oplad TRMNL OG (InkDeck)',
    `DESCRIPTION:Anbefalet opladning ved ca. ${r.chargeThresholdPct}% (nu: ${r.currentBattPct ?? '?'}%, forbrug ca. ${r.pctPerDay}%/dag).`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="inkdeck-recharge-reminder.ics"');
  res.send(ics);
});

// ============================================================================
// #6 Device Health & Sync Log
// ============================================================================

app.get('/api/health', checkAuth, (req, res) => {
  const devices = Object.values(store.state.devices || {});
  const primary = store.getLatestDevice();
  const history = Array.isArray(store.state.history) ? store.state.history : [];
  const typeFilter = String(req.query.type || '').trim();
  const q = String(req.query.q || '').trim().toLowerCase();

  let logs = history.slice();
  if (typeFilter) logs = logs.filter((ev) => ev.type === typeFilter);
  if (q) logs = logs.filter((ev) => JSON.stringify(ev).toLowerCase().includes(q));

  if (req.query.format === 'csv') {
    const header = 'timestamp,type,pluginId,deviceId,action,unchanged,refreshMode,sleepSeconds,batteryPct,rssi,durationMs';
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = logs.map((e) => [
      e.ts, e.type, e.pluginId, e.deviceId, e.action, e.unchanged,
      e.refreshMode, e.sleepSeconds, e.batteryPct, e.rssi, e.durationMs,
    ].map(esc).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="inkdeck-sync-log.csv"');
    return res.send([header, ...rows].join('\n'));
  }

  return res.json({
    ok: true,
    serverUptimeSeconds: Math.floor(process.uptime()),
    primaryDevice: primary,
    devices,
    unchangedChecks: timeline.data?.unchangedChecks || 0,
    timelineTotal: timeline.data?.entries?.length || 0,
    logTypes: [...new Set(history.map((e) => e.type).filter(Boolean))].sort(),
    logs,
  });
});

// ============================================================================
// #9 Backup & Restore (Pure JSON bundle + automatic safety snapshot)
// ============================================================================

const BACKUP_FILES = [
  { key: 'state.json', label: 'Playlister, bookinger, strømprofiler & config' },
  { key: 'settings.json', label: 'Tema, sprog & visningsindstillinger' },
  { key: 'year-timeline.json', label: 'Årstidslinje (permanent visningslog)' },
  { key: 'inspiration-pins.json', label: 'Gemte inspiration-pins & noter' },
  { key: 'done-log.json', label: 'Opgaver nået-log (/done)' },
  { key: 'intake-log.json', label: 'Dagsrytme-tællere (/intake)' },
  { key: 'weather-cards.json', label: 'Acrylic Vejrkort-samling (/cards)' },
  { key: 'fox-manga-state.json', label: 'Fox Manga kampagne-tilstand' },
  { key: 'family-polaroid-state.json', label: 'Familie Polaroid rotation' },
  { key: 'morning-phrases-state.json', label: 'Good Morning 3000 state' },
  { key: 'telemetry-history.json', label: 'Telemetri-historik' },
];

app.get('/api/backup/manifest', checkAuth, (_req, res) => {
  const dataDir = getActiveDataDir();
  const files = BACKUP_FILES.map((f) => {
    const full = path.join(dataDir, f.key);
    const exists = fs.existsSync(full);
    const stat = exists ? fs.statSync(full) : null;
    return {
      key: f.key,
      label: f.label,
      exists,
      byteSize: stat ? stat.size : 0,
      updatedAt: stat ? stat.mtime.toISOString() : null,
    };
  });
  const backupDir = path.join(dataDir, 'backups');
  const snapshots = fs.existsSync(backupDir)
    ? fs.readdirSync(backupDir).filter((n) => n.endsWith('.json')).sort().reverse().slice(0, 10)
    : [];
  res.json({ ok: true, files, snapshots });
});

app.get('/api/backup/export', checkAuth, (req, res) => {
  const dataDir = getActiveDataDir();
  const wantedParam = String(req.query.files || '').trim();
  const allowedKeys = new Set(BACKUP_FILES.map((f) => f.key));
  const wanted = wantedParam
    ? wantedParam.split(',').map((s) => s.trim()).filter((k) => allowedKeys.has(k))
    : [...allowedKeys];

  const payloadFiles = {};
  for (const key of wanted) {
    const full = path.join(dataDir, key);
    if (!fs.existsSync(full)) continue;
    try {
      payloadFiles[key] = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch {
      payloadFiles[key] = fs.readFileSync(full, 'utf8');
    }
  }

  const bundle = {
    format: 'inkdeck-backup-v1',
    createdAt: new Date().toISOString(),
    fileCount: Object.keys(payloadFiles).length,
    files: payloadFiles,
  };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="inkdeck-backup-${stamp}.json"`);
  res.send(JSON.stringify(bundle, null, 2));
});

app.post('/api/backup/import', checkAuth, (req, res) => {
  try {
    const bundle = req.body?.bundle || req.body;
    if (!bundle || bundle.format !== 'inkdeck-backup-v1' || !bundle.files || typeof bundle.files !== 'object') {
      return res.status(400).json({ ok: false, error: 'Ugyldig InkDeck backup-fil (forventede inkdeck-backup-v1)' });
    }
    const allowedKeys = new Set(BACKUP_FILES.map((f) => f.key));
    const selected = Array.isArray(req.body?.selected)
      ? req.body.selected.filter((k) => allowedKeys.has(k) && k in bundle.files)
      : Object.keys(bundle.files).filter((k) => allowedKeys.has(k));

    if (!selected.length) {
      return res.status(400).json({ ok: false, error: 'Ingen gyldige filer valgt til gendannelse' });
    }

    // Automatic safety snapshot before overwriting any file
    const dataDir = getActiveDataDir();
    const backupDir = path.join(dataDir, 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const prevSnapshot = { format: 'inkdeck-backup-v1', createdAt: new Date().toISOString(), files: {} };
    for (const key of selected) {
      const full = path.join(dataDir, key);
      if (fs.existsSync(full)) {
        try { prevSnapshot.files[key] = JSON.parse(fs.readFileSync(full, 'utf8')); } catch {}
      }
    }
    const snapName = `pre-restore-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.json`;
    fs.writeFileSync(path.join(backupDir, snapName), JSON.stringify(prevSnapshot, null, 2));

    const restored = [];
    for (const key of selected) {
      const full = path.join(dataDir, key);
      const val = bundle.files[key];
      const text = typeof val === 'string' ? val : JSON.stringify(val, null, 2);
      const tmp = `${full}.tmp`;
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, full);
      restored.push(key);
    }

    // Reload in-memory stores immediately
    store.load();
    timeline.load();
    inspiration.load();
    settings.load();

    return res.json({ ok: true, restored, safetySnapshot: snapName });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/plugins/:id/preview.png', (req, res) => {
  const previewPath = path.join(getActiveFramesDir(), req.params.id, 'preview.png');
  if (!fs.existsSync(previewPath)) {
    return res.status(404).json({ ok: false, error: 'preview_not_rendered_yet' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.sendFile(previewPath);
});

app.get('/api/plugins/:id/raw.png', (req, res) => {
  const rawPath = path.join(getActiveFramesDir(), req.params.id, 'raw.png');
  if (!fs.existsSync(rawPath)) {
    return res.status(404).json({ ok: false, error: 'raw_not_rendered_yet' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.sendFile(rawPath);
});

app.get('/api/preview/current.png', (req, res) => {
  const active = getActivePlugin();
  if (!active) return res.status(404).json({ ok: false, error: 'no_active_plugin' });
  const previewPath = path.join(getActiveFramesDir(), active.id, 'preview.png');
  if (!fs.existsSync(previewPath)) {
    return res.status(404).json({ ok: false, error: 'preview_not_rendered_yet' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.sendFile(previewPath);
});

app.post('/api/playlist', checkAuth, (req, res) => {
  const { mode, playlist, defaultSleepSeconds, usePluginInterval, playlistId } = req.body || {};
  if (mode === 'single' || mode === 'playlist') {
    store.state.playbackMode = mode;
  }
  if (Array.isArray(playlist)) {
    const targetPl = playlistId && store.state.playlists[playlistId]
      ? store.state.playlists[playlistId]
      : store.getActivePlaylist();
    targetPl.items = playlist.filter((id) => plugins.get(id));
  }
  if (typeof defaultSleepSeconds === 'number' && Number.isFinite(defaultSleepSeconds) && defaultSleepSeconds >= 15) {
    const clamped = Math.min(604800, Math.floor(defaultSleepSeconds));
    store.state.defaultSleepSeconds = clamped;
    store.state.powerProfile = { ...(store.state.powerProfile || {}), sleepSeconds: clamped };
    store.state.liveSyncMode = false;
  }
  if (typeof usePluginInterval === 'boolean') {
    store.state.usePluginInterval = usePluginInterval;
  }
  store.save();
  res.json({
    ok: true,
    playback: {
      mode: store.state.playbackMode,
      rotationMode: store.state.rotationMode || 'fair-deck',
      autoPaceInWindow: Boolean(store.state.autoPaceInWindow),
      activePluginId: store.state.activePluginId,
      activePlaylistId: store.state.activePlaylistId,
      playlists: store.listPlaylists(),
      playlist: store.getActivePlaylist().items || [],
      defaultSleepSeconds: store.state.powerProfile?.sleepSeconds || store.state.defaultSleepSeconds,
      powerProfile: store.state.powerProfile,
      effectivePowerProfile: getEffectivePowerProfile(store.getActivePlaylist()),
      usePluginInterval: Boolean(store.state.usePluginInterval),
      pendingActivation: Boolean(store.state.pendingActivation),
    },
  });
});

app.post('/api/power', checkAuth, (req, res) => {
  const { scope = 'global', playlistId = null, enabled = true, sleepSeconds, activeWindowEnabled, windowStart, windowEnd } = req.body || {};
  const clampedSleep = Math.max(15, Math.min(604800, Math.floor(Number(sleepSeconds || 300))));
  const cleanStart = String(windowStart || '07:00').trim();
  const cleanEnd = String(windowEnd || '22:00').trim();

  if (scope === 'playlist') {
    const pl = store.state.playlists[playlistId || store.state.activePlaylistId];
    if (!pl) return res.status(404).json({ ok: false, error: 'Playlist ikke fundet' });
    if (!enabled) {
      pl.powerProfile = null;
    } else {
      pl.powerProfile = {
        enabled: true,
        sleepSeconds: clampedSleep,
        activeWindowEnabled: Boolean(activeWindowEnabled),
        windowStart: cleanStart,
        windowEnd: cleanEnd,
      };
    }
    if (pl.id === store.state.activePlaylistId) {
      for (const dev of Object.values(store.state.devices || {})) {
        dev.nextFullRefreshDueAt = null;
      }
    }
    store.save();
    return res.json({
      ok: true,
      scope: 'playlist',
      playlistId: pl.id,
      powerProfile: pl.powerProfile,
      effectivePowerProfile: getEffectivePowerProfile(store.getActivePlaylist()),
    });
  }

  store.state.defaultSleepSeconds = clampedSleep;
  store.state.powerProfile = {
    sleepSeconds: clampedSleep,
    activeWindowEnabled: Boolean(activeWindowEnabled),
    windowStart: cleanStart,
    windowEnd: cleanEnd,
  };
  for (const dev of Object.values(store.state.devices || {})) {
    dev.nextFullRefreshDueAt = null;
  }
  store.save();
  return res.json({
    ok: true,
    scope: 'global',
    powerProfile: store.state.powerProfile,
    effectivePowerProfile: getEffectivePowerProfile(store.getActivePlaylist()),
  });
});

// ============================================================================
// MULTI-PLAYLIST MANAGEMENT API (Create empty playlists, switch, rename, delete)
// ============================================================================

app.get('/api/playlists', checkAuth, (req, res) => {
  res.json({
    ok: true,
    activePlaylistId: store.state.activePlaylistId,
    playlists: store.listPlaylists(),
  });
});

app.post('/api/playlists', checkAuth, (req, res) => {
  try {
    const { name, items = [], activate = true } = req.body || {};
    const validItems = Array.isArray(items) ? items.filter((id) => plugins.get(id)) : [];
    const created = store.createPlaylist(name, validItems, Boolean(activate));
    store.addEvent('playlist_created', { playlistId: created.id, name: created.name });
    res.status(201).json({
      ok: true,
      playlist: created,
      activePlaylistId: store.state.activePlaylistId,
      playlists: store.listPlaylists(),
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/playlists/:id/select', checkAuth, async (req, res) => {
  try {
    const pl = store.state.playlists[req.params.id];
    if (!pl) return res.status(404).json({ ok: false, error: 'playlist_not_found' });
    store.state.activePlaylistId = pl.id;
    store.state.fallbackPlaylistId = pl.id;
    store.state.playlistIndex = 0;

    // If the selected playlist has plugins, activate the first one immediately for display!
    const validItems = (pl.items || []).filter((id) => plugins.get(id));
    let activatedPluginId = null;
    if (validItems.length > 0 && req.body?.activateFirst !== false) {
      const first = selectPluginForDisplay(validItems[0], 'full');
      activatedPluginId = first.id;
      await renderPluginById(first.id, 'playlist-switch').catch(() => {});
    } else {
      store.save();
    }

    res.json({
      ok: true,
      activePlaylistId: pl.id,
      activatedPluginId,
      playlists: store.listPlaylists(),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.put('/api/playlists/:id', checkAuth, (req, res) => {
  const pl = store.state.playlists[req.params.id];
  if (!pl) return res.status(404).json({ ok: false, error: 'playlist_not_found' });
  const { name, items } = req.body || {};
  if (typeof name === 'string' && name.trim()) {
    pl.name = name.trim();
  }
  if (Array.isArray(items)) {
    pl.items = [...new Set(items.filter((id) => plugins.get(id)))];
  }
  store.save();
  res.json({ ok: true, playlist: pl, playlists: store.listPlaylists() });
});

app.post('/api/playlists/:id/duplicate', checkAuth, (req, res) => {
  try {
    const created = store.duplicatePlaylist(req.params.id, req.body?.name);
    store.addEvent('playlist_duplicated', {
      sourcePlaylistId: req.params.id,
      playlistId: created.id,
      name: created.name,
    });
    res.status(201).json({
      ok: true,
      playlist: created,
      activePlaylistId: store.state.activePlaylistId,
      playlists: store.listPlaylists(),
    });
  } catch (err) {
    const status = err.message.includes('ikke fundet') ? 404 : 400;
    res.status(status).json({ ok: false, error: err.message });
  }
});

app.delete('/api/playlists/:id', checkAuth, (req, res) => {
  try {
    store.deletePlaylist(req.params.id);
    res.json({
      ok: true,
      deleted: req.params.id,
      activePlaylistId: store.state.activePlaylistId,
      playlists: store.listPlaylists(),
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/playlists/:id/toggle/:pluginId', checkAuth, (req, res) => {
  const pl = store.state.playlists[req.params.id];
  if (!pl) return res.status(404).json({ ok: false, error: 'playlist_not_found' });
  const pluginId = req.params.pluginId;
  if (!plugins.get(pluginId)) return res.status(404).json({ ok: false, error: 'plugin_not_found' });

  const inList = pl.items.includes(pluginId);
  if (inList) {
    pl.items = pl.items.filter((x) => x !== pluginId);
  } else {
    pl.items.push(pluginId);
  }
  store.save();
  res.json({ ok: true, playlist: pl, playlists: store.listPlaylists() });
});

app.post('/api/playlist/step', checkAuth, async (req, res) => {
  try {
    const activePl = store.getActivePlaylist();
    const valid = (activePl.items || []).filter((id) => plugins.get(id));
    if (valid.length === 0) {
      return res.status(400).json({ ok: false, error: `Playlisten "${activePl.name}" er tom — tilføj et plugin først.` });
    }
    const dir = Number(req.body?.direction || 1) < 0 ? -1 : 1;
    const nextPlugin = advancePlaylist(dir);
    if (!nextPlugin) return res.status(404).json({ ok: false, error: 'no_plugins_installed' });
    selectPluginForDisplay(nextPlugin.id, 'full');
    const renderResult = await renderPluginById(nextPlugin.id, 'playlist-step');
    res.json({
      ok: true,
      activePluginId: nextPlugin.id,
      pendingActivation: true,
      render: {
        hash: renderResult.hash,
        bpp: renderResult.bpp,
        stats: renderResult.stats,
        durationMs: renderResult.durationMs,
      },
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/playlist/toggle/:id', checkAuth, (req, res) => {
  const id = req.params.id;
  if (!plugins.get(id)) return res.status(404).json({ ok: false, error: 'plugin_not_found' });
  const activePl = store.getActivePlaylist();
  const inList = activePl.items.includes(id);
  if (inList) {
    activePl.items = activePl.items.filter((x) => x !== id);
  } else {
    activePl.items.push(id);
  }
  store.save();
  res.json({ ok: true, playlist: activePl.items, activePlaylistId: activePl.id, playlists: store.listPlaylists() });
});

// ============================================================================
// Fair-Deck Rotation API (Guaranteed Coverage & Optional Auto-Pace)
// ============================================================================

app.post('/api/rotation', checkAuth, (req, res) => {
  const { scope = 'global', playlistId = null, rotationMode, autoPaceInWindow } = req.body || {};
  if (scope === 'playlist') {
    const pl = store.state.playlists[playlistId || store.state.activePlaylistId];
    if (!pl) return res.status(404).json({ ok: false, error: 'Playlist ikke fundet' });
    if (rotationMode === null) delete pl.rotationMode;
    else if (VALID_ROTATION_MODES.has(rotationMode)) pl.rotationMode = rotationMode;
    if (typeof autoPaceInWindow === 'boolean') pl.autoPaceInWindow = autoPaceInWindow;
    store.save();
    const valid = (pl.items || []).filter((id) => plugins.get(id));
    return res.json({
      ok: true,
      summary: getRotationSummary(pl, valid, store.state.rotationMode || 'fair-deck'),
    });
  }

  if (VALID_ROTATION_MODES.has(rotationMode)) {
    store.state.rotationMode = rotationMode;
  }
  if (typeof autoPaceInWindow === 'boolean') {
    store.state.autoPaceInWindow = autoPaceInWindow;
  }
  store.save();
  const activePl = store.getActivePlaylist();
  const valid = (activePl.items || []).filter((id) => plugins.get(id));
  return res.json({
    ok: true,
    rotationMode: store.state.rotationMode,
    autoPaceInWindow: Boolean(store.state.autoPaceInWindow),
    summary: getRotationSummary(activePl, valid, store.state.rotationMode),
  });
});

app.post('/api/rotation/reset', checkAuth, (req, res) => {
  const pl = store.state.playlists[req.body?.playlistId || store.state.activePlaylistId];
  if (!pl) return res.status(404).json({ ok: false, error: 'Playlist ikke fundet' });
  const valid = (pl.items || []).filter((id) => plugins.get(id));
  resetPlaylistCycle(pl, valid, store.state.rotationMode || 'fair-deck');
  store.save();
  return res.json({
    ok: true,
    summary: getRotationSummary(pl, valid, store.state.rotationMode || 'fair-deck'),
  });
});

app.post('/api/device/clean', checkAuth, (req, res) => {
  store.state.pendingClean = true;
  store.state.pendingRefreshMode = 'clean';
  store.addEvent('clean_scheduled', { source: 'api' });
  res.json({ ok: true, pendingClean: true, message: 'Anti-burn-in deep clean queued for next device sync' });
});

app.post('/api/plugins/reload', checkAuth, (req, res) => {
  const list = plugins.reloadAll();
  res.json({ ok: true, count: list.length, plugins: list });
});

app.get('/api/geocode', checkAuth, async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ ok: false, error: 'Skriv et bynavn' });
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=da&format=json`;
    const r = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!r.ok) throw new Error(`Geocoding HTTP ${r.status}`);
    const data = await r.json();
    const results = (data.results || []).map((item) => ({
      name: item.name,
      country: item.country || '',
      admin1: item.admin1 || '',
      latitude: Number(item.latitude.toFixed(4)),
      longitude: Number(item.longitude.toFixed(4)),
      timezone: item.timezone || 'Europe/Copenhagen',
    }));
    res.json({ ok: true, results });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

app.get('/api/done', (_req, res) => {
  res.json({ ok: true, summary: getDoneSummary() });
});

app.post('/api/done', async (req, res) => {
  try {
    const { text, remaining = '', tag } = req.body || {};
    const { item, summary } = addDoneItem({ text, remaining, tag });
    store.addEvent('done_logged', { text: item.text, remaining: item.remaining, tag: item.tag });

    // Immediately re-render daily-done-log so TRMNL OG displays the new entry at next sync
    if (plugins.get('daily-done-log')) {
      if (store.state.activePluginId === 'daily-done-log') {
        store.state.pendingActivation = true;
        store.save();
      }
      await renderPluginById('daily-done-log', 'done-log-add').catch((err) => {
        console.error('[DONE] Re-render error:', err.message);
      });
    }
    res.status(201).json({ ok: true, item, summary });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.patch('/api/done/:id', async (req, res) => {
  const { item, summary } = updateDoneItem(req.params.id, req.body || {});
  if (!item) return res.status(404).json({ ok: false, error: 'item_not_found' });
  if (plugins.get('daily-done-log')) {
    if (store.state.activePluginId === 'daily-done-log') {
      store.state.pendingActivation = true;
      store.save();
    }
    await renderPluginById('daily-done-log', 'done-log-update').catch(() => {});
  }
  res.json({ ok: true, item, summary });
});

app.delete('/api/done/:id', async (req, res) => {
  const { removed, summary } = deleteDoneItem(req.params.id);
  if (removed && plugins.get('daily-done-log')) {
    if (store.state.activePluginId === 'daily-done-log') {
      store.state.pendingActivation = true;
      store.save();
    }
    await renderPluginById('daily-done-log', 'done-log-delete').catch(() => {});
  }
  res.json({ ok: true, removed, summary });
});

async function refreshIntakeDisplay(trigger = 'intake-update') {
  if (!plugins.get('daily-intake-log')) return;
  if (store.state.activePluginId === 'daily-intake-log') {
    store.state.pendingActivation = true;
    store.save();
  }
  await renderPluginById('daily-intake-log', trigger).catch((err) => {
    console.error('[INTAKE] Re-render error:', err.message);
  });
}

app.get('/api/intake', (_req, res) => {
  res.json({ ok: true, summary: getIntakeSummary() });
});

app.post('/api/intake/bump', async (req, res) => {
  try {
    const { key, delta = 1 } = req.body || {};
    const summary = bumpIntakeCount(String(key || ''), Number(delta));
    store.addEvent('intake_logged', { key, delta, totalAll: summary.totalAll });
    await refreshIntakeDisplay('intake-bump');
    res.json({ ok: true, summary });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/intake/boxes', async (req, res) => {
  try {
    const { name } = req.body || {};
    const { box, summary } = addIntakeBox(name);
    store.addEvent('intake_box_added', { id: box.id, name: box.name });
    await refreshIntakeDisplay('intake-box-add');
    res.status(201).json({ ok: true, box, summary });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.patch('/api/intake/boxes/:id', async (req, res) => {
  try {
    const { name } = req.body || {};
    const { box, summary } = renameIntakeBox(req.params.id, name);
    await refreshIntakeDisplay('intake-box-rename');
    res.json({ ok: true, box, summary });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/intake/boxes/:id', async (req, res) => {
  try {
    const { removed, summary } = deleteIntakeBox(req.params.id);
    store.addEvent('intake_box_deleted', { id: removed.id, name: removed.name });
    await refreshIntakeDisplay('intake-box-delete');
    res.json({ ok: true, removed, summary });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/intake/reset', async (_req, res) => {
  const summary = resetTodayIntake();
  await refreshIntakeDisplay('intake-reset');
  res.json({ ok: true, summary });
});

// ============================================================================
// ACRYLIC WEATHER CARDS GAME API (Daily 5-Card Booster Packs + Gallery Wall)
// ============================================================================

async function refreshCardsDisplay(trigger = 'cards-update') {
  if (!plugins.get('acrylic-weather-cards')) return;
  if (store.state.activePluginId === 'acrylic-weather-cards') {
    store.state.pendingActivation = true;
    store.save();
  }
  await renderPluginById('acrylic-weather-cards', trigger).catch((err) => {
    console.error('[CARDS] Re-render error:', err.message);
  });
}

app.get('/api/cards', (_req, res) => {
  try {
    res.json({ ok: true, summary: getCardsSummary() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/cards/:id/field', (req, res) => {
  try {
    const buf = getCardFieldBuffer(req.params.id);
    if (!buf) return res.status(404).json({ ok: false, error: 'card_field_not_found' });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.send(buf);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/cards/open-pack', async (_req, res) => {
  try {
    const result = await openDailyBoosterPack();
    store.addEvent('cards_pack_opened', {
      packNumber: result.packNumber,
      openedDate: result.openedDate,
      cities: result.newCards.map((c) => `${c.city.name} (${c.city.cc})`),
      specials: result.newCards.filter((c) => c.rarity?.tier !== 'normal').length,
    });
    await refreshCardsDisplay('cards-pack-opened');
    return res.status(201).json({ ok: true, ...result });
  } catch (err) {
    const code = err.code === 'ALREADY_OPENED_TODAY' ? 409 : 500;
    return res.status(code).json({ ok: false, error: err.message, code: err.code || 'pack_error' });
  }
});

app.post('/api/cards/page', async (req, res) => {
  try {
    const { page, step } = req.body || {};
    if (typeof page === 'number') {
      setGalleryPage(page);
    } else {
      advanceGalleryPage(Number(step || 1));
    }
    const summary = getCardsSummary();
    await refreshCardsDisplay('cards-page-flip');
    return res.json({ ok: true, summary });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// PLAYLIST BOOKING / SCHEDULING API (Conflict-free time slot reservations)
// ============================================================================

app.get('/api/schedules', checkAuth, (req, res) => {
  const dateStr = String(req.query.date || '').trim();
  const refDate = dateStr && !Number.isNaN(Date.parse(`${dateStr}T12:00:00`))
    ? new Date(`${dateStr}T12:00:00`)
    : new Date();

  res.json({
    ok: true,
    scheduleEnabled: Boolean(store.state.scheduleEnabled),
    fallbackPlaylistId: store.state.fallbackPlaylistId,
    schedules: enrichSchedulesList(new Date()),
    reservedSlots: getReservedSlotsForDate(store.state.schedules, store.state.playlists, refDate),
    previewDate: `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}-${String(refDate.getDate()).padStart(2, '0')}`,
  });
});

app.post('/api/schedules/check', checkAuth, (req, res) => {
  const { booking, previewDate, ignoreId = null } = req.body || {};
  const refDate = previewDate && !Number.isNaN(Date.parse(`${previewDate}T12:00:00`))
    ? new Date(`${previewDate}T12:00:00`)
    : new Date();
  const reservedSlots = getReservedSlotsForDate(
    (store.state.schedules || []).filter((s) => !ignoreId || s.id !== ignoreId),
    store.state.playlists,
    refDate
  );

  try {
    const normalized = normalizeScheduleInput(booking);
    if (!store.state.playlists[normalized.playlistId]) {
      return res.json({ ok: true, valid: false, error: 'Valgt playliste findes ikke', conflicts: [], reservedSlots });
    }
    const conflicts = findScheduleConflicts(normalized, store.state.schedules, store.state.playlists, ignoreId);
    return res.json({
      ok: true,
      valid: conflicts.length === 0,
      summary: formatScheduleSummary(normalized),
      conflicts,
      reservedSlots,
    });
  } catch (err) {
    return res.json({ ok: true, valid: false, error: err.message, conflicts: [], reservedSlots });
  }
});

app.put('/api/schedules/:id', checkAuth, async (req, res) => {
  try {
    const id = req.params.id;
    const idx = (store.state.schedules || []).findIndex((s) => s.id === id);
    if (idx < 0) return res.status(404).json({ ok: false, error: 'Booking ikke fundet' });

    const normalized = normalizeScheduleInput({ ...(req.body || {}), id });
    if (!store.state.playlists[normalized.playlistId]) {
      return res.status(404).json({ ok: false, error: 'Playlist ikke fundet' });
    }
    const conflicts = findScheduleConflicts(normalized, store.state.schedules, store.state.playlists, id);
    if (conflicts.length > 0) {
      const c = conflicts[0];
      return res.status(409).json({
        ok: false,
        error: `Tidsrummet er allerede reserveret af "${c.playlistName}" (${c.summary} — overlapper bl.a. ${c.firstOverlapDate} kl. ${c.overlapWindow})`,
        conflicts,
      });
    }

    store.state.schedules[idx] = normalized;
    store.addEvent('schedule_updated', {
      bookingId: normalized.id,
      playlistId: normalized.playlistId,
      summary: formatScheduleSummary(normalized),
    });

    await applyScheduledPlaylistIfNeeded(true);

    return res.json({
      ok: true,
      booking: {
        ...normalized,
        playlistName: store.state.playlists[normalized.playlistId]?.name || normalized.playlistId,
        summary: formatScheduleSummary(normalized),
        isActiveNow: isScheduleActiveAt(normalized, new Date()),
      },
      schedules: enrichSchedulesList(new Date()),
    });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/schedules', checkAuth, async (req, res) => {
  try {
    const normalized = normalizeScheduleInput(req.body);
    if (!store.state.playlists[normalized.playlistId]) {
      return res.status(404).json({ ok: false, error: 'Playlist ikke fundet' });
    }
    const conflicts = findScheduleConflicts(normalized, store.state.schedules, store.state.playlists);
    if (conflicts.length > 0) {
      const c = conflicts[0];
      return res.status(409).json({
        ok: false,
        error: `Tidsrummet er allerede reserveret af "${c.playlistName}" (${c.summary} — overlapper bl.a. ${c.firstOverlapDate} kl. ${c.overlapWindow})`,
        conflicts,
      });
    }

    store.state.schedules.push(normalized);
    store.state.scheduleEnabled = true;
    store.addEvent('schedule_created', {
      bookingId: normalized.id,
      playlistId: normalized.playlistId,
      summary: formatScheduleSummary(normalized),
    });

    await applyScheduledPlaylistIfNeeded(true);

    return res.status(201).json({
      ok: true,
      booking: {
        ...normalized,
        playlistName: store.state.playlists[normalized.playlistId]?.name || normalized.playlistId,
        summary: formatScheduleSummary(normalized),
        isActiveNow: isScheduleActiveAt(normalized, new Date()),
      },
      schedules: enrichSchedulesList(new Date()),
    });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/schedules/:id', checkAuth, async (req, res) => {
  const before = (store.state.schedules || []).length;
  store.state.schedules = (store.state.schedules || []).filter((s) => s.id !== req.params.id);
  if (store.state.schedules.length === before) {
    return res.status(404).json({ ok: false, error: 'Booking ikke fundet' });
  }
  store.save();
  await applyScheduledPlaylistIfNeeded(true);
  res.json({ ok: true, deleted: req.params.id, schedules: enrichSchedulesList(new Date()) });
});

app.post('/api/schedules/settings', checkAuth, async (req, res) => {
  const { scheduleEnabled, fallbackPlaylistId } = req.body || {};
  if (typeof scheduleEnabled === 'boolean') {
    store.state.scheduleEnabled = scheduleEnabled;
  }
  if (fallbackPlaylistId && store.state.playlists[fallbackPlaylistId]) {
    store.state.fallbackPlaylistId = fallbackPlaylistId;
  }
  store.save();
  await applyScheduledPlaylistIfNeeded(true);
  res.json({
    ok: true,
    scheduleEnabled: Boolean(store.state.scheduleEnabled),
    fallbackPlaylistId: store.state.fallbackPlaylistId,
  });
});

// ============================================================================
// USB-C SERIAL PROVISIONING ENDPOINTS
// ============================================================================

app.get('/api/usb/ports', checkAuth, async (req, res) => {
  try {
    const ports = await listSerialPorts();
    res.json({ ok: true, ports });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/usb/command', checkAuth, async (req, res) => {
  try {
    const { port, payload } = req.body || {};
    if (!port || !payload) {
      return res.status(400).json({ ok: false, error: 'port and payload are required' });
    }
    const response = await sendSerialCommand(port, payload);
    res.json({ ok: true, response });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/usb/provision', checkAuth, async (req, res) => {
  try {
    const { port, ssid, pass, server, token = '', name = 'InkDeck-OG', flip180 = false, panelVariant = 0 } = req.body || {};
    if (!port || !ssid || !server) {
      return res.status(400).json({ ok: false, error: 'port, ssid, and server are required' });
    }
    const response = await sendSerialCommand(port, {
      cmd: 'config',
      ssid,
      pass: pass || '',
      server,
      token,
      name,
      flip180: Boolean(flip180),
      panelVariant: Number(panelVariant || 0),
    });
    store.addEvent('usb_provision', { port, ssid, server });
    res.json({ ok: true, response });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// BACKGROUND PRE-RENDER SCHEDULER & STARTUP
// ============================================================================

let schedulerTimer = null;
let inspirationTimer = null;
let preRenderInFlight = false;

async function preRenderActiveIfNeeded() {
  // The interval fires every 10s, but a slow render (cold Chromium, slow data.js) can take longer.
  // Skipping while a previous pass is still running avoids stacking duplicate renders in the queue.
  if (preRenderInFlight) return;
  preRenderInFlight = true;
  try {
    await applyScheduledPlaylistIfNeeded(true);
    const active = getActivePlugin();
    if (!active) return;
    const effProf = getEffectivePowerProfile(store.getActivePlaylist());
    const targetSec = Math.max(15, Number(effProf.sleepSeconds || active.effective.refreshSeconds || 300));
    await ensureFreshRender(active, Math.max(15, Math.floor(targetSec * 0.8)));
  } catch (err) {
    console.error('[SCHEDULER] Pre-render failed:', err.message);
  } finally {
    preRenderInFlight = false;
  }
}

async function handleServerStartupRefresh() {
  // Re-evaluate bookings immediately (e.g. if PC was turned off for days)
  await applyScheduledPlaylistIfNeeded(true);
  const active = getActivePlugin();
  if (!active) return;

  // Queue guaranteed full refresh for next TRMNL OG sync after PC startup
  store.state.pendingActivation = true;
  store.state.pendingRefreshMode = 'full';
  for (const dev of Object.values(store.state.devices || {})) {
    dev.nextFullRefreshDueAt = null;
  }
  store.save();

  try {
    console.log(`[BOOT] Server started -> rendering fresh frame for "${active.id}" and queuing TRMNL refresh`);
    await renderPluginById(active.id, 'server-boot');
  } catch (err) {
    console.error(`[BOOT] Startup render failed for "${active.id}":`, err.message);
  }
}

const server = app.listen(PORT, HOST, async () => {
  const lan = getLanAddresses();
  console.log('\n============================================================');
  console.log('  InkDeck 2.0 PC Sync Server & E-Paper Studio');
  console.log('============================================================');
  console.log(`  Web Studio : http://localhost:${PORT}`);
  for (const l of lan) {
    console.log(`  LAN Device : ${l.url}  (${l.iface})`);
  }
  console.log(`  Profile    : ${profiles.getActive().name} (${profiles.data.activeProfileId})`);
  console.log(`  Plugins    : ${getActivePluginsDir()} (${plugins.plugins.size} loaded)`);
  console.log('============================================================\n');

  plugins.startWatcher();

  // Warm up browser, evaluate active booking, render fresh plugin & queue TRMNL refresh on PC boot
  await handleServerStartupRefresh();

  // Keep active plugin fresh in background so device wakes get instant 0-wait delivery
  schedulerTimer = setInterval(() => {
    preRenderActiveIfNeeded().catch((err) => {
      console.error('[SCHEDULER] Pre-render pass failed:', err.message);
    });
  }, 10000);

  // Auto-refresh TRMNL Inspiration Live Tiles every 10 minutes (non-blocking, preserves older pages)
  inspirationTimer = setInterval(() => {
    inspiration.refresh({ recipePages: 2, pluginPages: 2, appendMore: false }).catch((err) => {
      console.error('[INSPIRATION] 10-min auto-refresh failed:', err.message);
    });
  }, 10 * 60 * 1000);

  // Politely finish indexing the entire public TRMNL catalog in the background once
  if (!inspiration.cache.recipesDone || !inspiration.cache.pluginsDone) {
    setTimeout(() => {
      inspiration.syncFullCatalog().catch((err) => {
        console.warn('[INSPIRATION] Background catalog crawl stopped:', err.message);
      });
    }, 3000);
  }
});

async function shutdown() {
  console.log('\n[INKDECK] Shutting down...');
  clearInterval(schedulerTimer);
  clearInterval(inspirationTimer);
  await plugins.stopWatcher();
  await renderer.close();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
