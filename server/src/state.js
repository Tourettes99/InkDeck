import fs from 'node:fs';
import path from 'node:path';
import { getActiveDataDir } from './config.js';

const getStateFile = () => path.join(getActiveDataDir(), 'state.json');

const DEFAULT_STATE = {
  version: '2.0.0',
  playbackMode: 'playlist', // 'single' | 'playlist'
  rotationMode: 'fair-deck', // 'fair-deck' (least-recently-shown deck) | 'round-robin' (persistent sequential)
  autoPaceInWindow: false,   // Optional: auto-adjust sleep inside booking windows to show all plugins in one window
  activePluginId: 'voxel-forest-weather',
  activePlaylistId: 'standard',
  fallbackPlaylistId: 'standard',
  scheduleEnabled: true,
  schedules: [],
  playlists: {
    standard: {
      id: 'standard',
      name: 'Standard',
      items: ['voxel-forest-weather'],
    },
  },
  playlist: ['voxel-forest-weather'],
  playlistIndex: 0,
  defaultSleepSeconds: 300,
  powerProfile: {
    sleepSeconds: 300,
    activeWindowEnabled: false,
    windowStart: '07:00',
    windowEnd: '22:00',
  },
  liveSyncMode: false,      // When true, device wakes every 20s for rapid switching/testing
  pendingActivation: false, // Guarantees next device sync shows the newly selected plugin instead of skipping past it
  antiBurnIn: {
    maxFastRefreshes: 4,
    forceFullAfterSeconds: 14400,
    forceCleanAfterSeconds: 86400,
  },
  pendingClean: false,
  pendingRefreshMode: 'auto', // 'auto' | 'fast' | 'full' | 'clean'
  activePeek: null,           // { pluginId, pluginName, durationSeconds, stepSeconds, previousPluginId, previousPlaylistId, previousPlaylistIndex, requestedAt, startedOnDeviceAt, expiresAt, ticksDelivered }
  pluginConfigs: {},
  pluginSettings: {}, // per-plugin overrides: { enabled, mode, dither, refreshSeconds, contrast, gamma, threshold }
  devices: {},        // keyed by deviceId
  renderCache: {},    // keyed by pluginId: { hash, framePath, previewPath, bpp, renderedAt, stats, error }
  history: [],        // recent sync/render events (max 100)
};

export function slugifyPlaylistName(name) {
  const slug = String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'oe')
    .replace(/å/g, 'aa')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || `playlist-${Date.now().toString(36)}`;
}

export class StateStore {
  constructor() {
    this.state = structuredClone(DEFAULT_STATE);
    this.load();
  }

  load() {
    this.state = structuredClone(DEFAULT_STATE);
    try {
      const stateFile = getStateFile();
      if (fs.existsSync(stateFile)) {
        const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        this.state = {
          ...structuredClone(DEFAULT_STATE),
          ...raw,
          antiBurnIn: { ...DEFAULT_STATE.antiBurnIn, ...(raw.antiBurnIn || {}) },
          pluginConfigs: raw.pluginConfigs || {},
          pluginSettings: raw.pluginSettings || {},
          powerProfile: {
            ...DEFAULT_STATE.powerProfile,
            sleepSeconds: Number(raw.powerProfile?.sleepSeconds || raw.defaultSleepSeconds || 300),
            ...(raw.powerProfile || {}),
          },
          schedules: Array.isArray(raw.schedules) ? raw.schedules : [],
          scheduleEnabled: raw.scheduleEnabled !== false,
          fallbackPlaylistId: raw.fallbackPlaylistId || raw.activePlaylistId || 'standard',
          devices: raw.devices || {},
          renderCache: raw.renderCache || {},
          history: Array.isArray(raw.history) ? raw.history.slice(0, 100) : [],
        };

        // Migrate legacy single `playlist` array into named `playlists` map seamlessly
        if (!raw.playlists || typeof raw.playlists !== 'object' || Object.keys(raw.playlists).length === 0) {
          const initialItems = Array.isArray(raw.playlist) ? raw.playlist : [];
          this.state.activePlaylistId = 'standard';
          this.state.playlists = {
            standard: { id: 'standard', name: 'Standard', items: initialItems },
          };
        } else {
          this.state.playlists = raw.playlists;
          if (!this.state.playlists[this.state.activePlaylistId]) {
            this.state.activePlaylistId = Object.keys(this.state.playlists)[0];
          }
        }
        this.syncLegacyPlaylistField();
      } else {
        this.save();
      }
    } catch (err) {
      console.error('[STATE] Failed loading state.json, using defaults:', err.message);
      this.state = structuredClone(DEFAULT_STATE);
    }
  }

  syncLegacyPlaylistField() {
    const active = this.state.playlists[this.state.activePlaylistId];
    this.state.playlist = active && Array.isArray(active.items) ? [...active.items] : [];
  }

  getActivePlaylist() {
    if (!this.state.playlists[this.state.activePlaylistId]) {
      const keys = Object.keys(this.state.playlists);
      if (keys.length === 0) {
        this.state.playlists.standard = { id: 'standard', name: 'Standard', items: [] };
        this.state.activePlaylistId = 'standard';
      } else {
        this.state.activePlaylistId = keys[0];
      }
    }
    return this.state.playlists[this.state.activePlaylistId];
  }

  listPlaylists() {
    return Object.values(this.state.playlists).map((pl) => ({
      id: pl.id,
      name: pl.name,
      items: Array.isArray(pl.items) ? pl.items : [],
      powerProfile: pl.powerProfile || null,
      isActive: pl.id === this.state.activePlaylistId,
    }));
  }

  createPlaylist(name, items = [], activate = false) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Playlisten skal have et navn');
    let id = slugifyPlaylistName(cleanName);
    let n = 2;
    while (this.state.playlists[id]) {
      id = `${slugifyPlaylistName(cleanName)}-${n++}`;
    }
    this.state.playlists[id] = {
      id,
      name: cleanName,
      items: Array.isArray(items) ? [...new Set(items)] : [],
    };
    if (activate) {
      this.state.activePlaylistId = id;
      this.state.playlistIndex = 0;
    }
    this.syncLegacyPlaylistField();
    this.save();
    return this.state.playlists[id];
  }

  duplicatePlaylist(id, name = null) {
    const source = this.state.playlists[id];
    if (!source) throw new Error(`Playlist ikke fundet: ${id}`);
    const copyName = String(name || `${source.name} (kopi)`).trim().slice(0, 60);
    const created = this.createPlaylist(copyName, source.items || [], false);
    // A duplicated playlist keeps the source's per-playlist power profile (sleep interval / active window)
    if (source.powerProfile && source.powerProfile.enabled) {
      created.powerProfile = { ...source.powerProfile };
      this.save();
    }
    return created;
  }

  deletePlaylist(id) {
    const keys = Object.keys(this.state.playlists);
    if (!this.state.playlists[id]) throw new Error(`Playlist ikke fundet: ${id}`);
    if (keys.length <= 1) throw new Error('Du skal beholde mindst én playliste');
    delete this.state.playlists[id];
    // Clean up any schedules belonging to the deleted playlist
    this.state.schedules = (this.state.schedules || []).filter((s) => s.playlistId !== id);
    if (this.state.activePlaylistId === id) {
      this.state.activePlaylistId = Object.keys(this.state.playlists)[0];
      this.state.playlistIndex = 0;
    }
    if (this.state.fallbackPlaylistId === id) {
      this.state.fallbackPlaylistId = this.state.activePlaylistId;
    }
    this.syncLegacyPlaylistField();
    this.save();
  }

  save() {
    this.syncLegacyPlaylistField();
    const dataDir = getActiveDataDir();
    const stateFile = getStateFile();
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = `${stateFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, stateFile);
  }

  addEvent(type, details) {
    this.state.history.unshift({
      ts: new Date().toISOString(),
      type,
      ...details,
    });
    if (this.state.history.length > 100) {
      this.state.history.length = 100;
    }
    this.save();
  }

  recordDeviceSync(deviceId, telemetry) {
    const prev = this.state.devices[deviceId] || {};
    this.state.devices[deviceId] = {
      ...prev,
      deviceId,
      ...telemetry,
      lastSeenAt: new Date().toISOString(),
      syncCount: (prev.syncCount || 0) + 1,
    };
    this.save();
  }

  getLatestDevice() {
    const all = Object.values(this.state.devices);
    if (all.length === 0) return null;
    all.sort((a, b) => String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || '')));
    return all[0];
  }
}
