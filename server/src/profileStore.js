import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, PLUGINS_DIR, PROFILES_DIR, setActiveDataDir } from './config.js';

const PROFILES_FILE = path.join(DATA_DIR, 'profiles.json');

export const AVATAR_CHOICES = ['🏠', '🦊', '🚀', '☕', '🎨', '🎮', '🌿', '⚡', '🌙', '❄️', '🎧', '📚', '🐱', '🐶', '🌟', '🧠'];
export const COLOR_CHOICES = ['#141413', '#15803d', '#2563eb', '#9333ea', '#be123c', '#d97706', '#0f766e', '#4f46e5'];

function hashPin(pin) {
  if (!pin) return null;
  return crypto.createHash('sha256').update(`inkdeck-pin:${pin}`).digest('hex');
}

function slugify(name) {
  const s = String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return s || `user-${Date.now().toString(36)}`;
}

export class ProfileStore {
  constructor() {
    this.data = {
      version: 1,
      activeProfileId: 'default',
      profiles: [
        {
          id: 'default',
          name: 'Main',
          avatar: '🏠',
          color: '#141413',
          pinHash: null,
          isPrimary: true,
          createdAt: new Date().toISOString(),
        },
      ],
    };
    this.load();
    this.applyActiveDataDir();
  }

  getDataDirFor(profileId) {
    if (!profileId || profileId === 'default') return DATA_DIR;
    return path.join(PROFILES_DIR, path.basename(profileId));
  }

  load() {
    try {
      if (fs.existsSync(PROFILES_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(PROFILES_FILE, 'utf8'));
        if (parsed && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
          this.data = {
            version: 1,
            activeProfileId: parsed.activeProfileId || 'default',
            profiles: parsed.profiles,
          };
        }
      } else {
        this.save();
      }
      if (!this.data.profiles.some((p) => p.id === this.data.activeProfileId)) {
        this.data.activeProfileId = this.data.profiles[0].id;
      }
    } catch (err) {
      console.error('[PROFILES] Failed loading profiles.json:', err.message);
    }
  }

  save() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${PROFILES_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, PROFILES_FILE);
  }

  applyActiveDataDir() {
    const dir = this.getDataDirFor(this.data.activeProfileId);
    setActiveDataDir(dir);
    return dir;
  }

  getActive() {
    return this.data.profiles.find((p) => p.id === this.data.activeProfileId) || this.data.profiles[0];
  }

  getPluginsDirFor(profileId) {
    if (!profileId || profileId === 'default') return PLUGINS_DIR;
    return path.join(this.getDataDirFor(profileId), 'plugins');
  }

  sanitize(profile) {
    const dir = this.getDataDirFor(profile.id);
    const pluginsDir = this.getPluginsDirFor(profile.id);
    let playlistsCount = 0;
    let pluginsCount = 0;
    let theme = 'light';
    let language = 'da';
    let pinnedCount = 0;
    let timelineCount = 0;

    try {
      if (fs.existsSync(pluginsDir)) {
        for (const ent of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
          if (ent.isDirectory() && !ent.name.startsWith('.') && fs.existsSync(path.join(pluginsDir, ent.name, 'plugin.json'))) {
            pluginsCount++;
          }
        }
      }
    } catch {}

    try {
      const stPath = path.join(dir, 'state.json');
      if (fs.existsSync(stPath)) {
        const st = JSON.parse(fs.readFileSync(stPath, 'utf8'));
        playlistsCount = st.playlists ? Object.keys(st.playlists).length : 0;
      }
    } catch {}
    try {
      const setPath = path.join(dir, 'settings.json');
      if (fs.existsSync(setPath)) {
        const set = JSON.parse(fs.readFileSync(setPath, 'utf8'));
        theme = set.customTheme?.baseMode || set.theme || 'light';
        language = set.language || 'da';
      }
    } catch {}
    try {
      const pPath = path.join(dir, 'inspiration-pins.json');
      if (fs.existsSync(pPath)) {
        const pins = JSON.parse(fs.readFileSync(pPath, 'utf8'));
        pinnedCount = Object.keys(pins || {}).length;
      }
    } catch {}
    try {
      const tPath = path.join(dir, 'year-timeline.json');
      if (fs.existsSync(tPath)) {
        const tl = JSON.parse(fs.readFileSync(tPath, 'utf8'));
        timelineCount = Array.isArray(tl.entries) ? tl.entries.length : 0;
      }
    } catch {}

    return {
      id: profile.id,
      name: profile.name,
      avatar: profile.avatar || '🦊',
      color: profile.color || '#2563eb',
      hasPin: Boolean(profile.pinHash),
      isPrimary: Boolean(profile.isPrimary || profile.id === 'default'),
      isActive: profile.id === this.data.activeProfileId,
      createdAt: profile.createdAt,
      stats: { playlistsCount, pluginsCount, theme, language, pinnedCount, timelineCount },
    };
  }

  list() {
    return this.data.profiles.map((p) => this.sanitize(p));
  }

  create({ name, avatar = '🦊', color = '#2563eb', pin = '' }) {
    const cleanName = String(name || '').trim().slice(0, 28);
    if (!cleanName) throw new Error('Profile name is required');
    if (pin && !/^\d{4}$/.test(String(pin))) throw new Error('PIN must be exactly 4 digits');

    let id = slugify(cleanName);
    let n = 2;
    while (this.data.profiles.some((p) => p.id === id)) {
      id = `${slugify(cleanName)}-${n++}`;
    }

    const profile = {
      id,
      name: cleanName,
      avatar: String(avatar || '🦊').slice(0, 4),
      color: /^#[0-9a-fA-F]{6}$/.test(String(color || '')) ? color : '#2563eb',
      pinHash: pin ? hashPin(String(pin)) : null,
      isPrimary: false,
      createdAt: new Date().toISOString(),
    };

    const dir = this.getDataDirFor(id);
    fs.mkdirSync(path.join(dir, 'frames'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'gallery'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'plugins'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'plugin-storage'), { recursive: true });

    this.data.profiles.push(profile);
    this.save();
    return this.sanitize(profile);
  }

  update(id, { name, avatar, color, pin, clearPin }) {
    const profile = this.data.profiles.find((p) => p.id === id);
    if (!profile) throw new Error('Profile not found');
    if (name !== undefined) {
      const cleanName = String(name).trim().slice(0, 28);
      if (!cleanName) throw new Error('Profile name cannot be empty');
      profile.name = cleanName;
    }
    if (avatar !== undefined) profile.avatar = String(avatar || '🦊').slice(0, 4);
    if (color !== undefined && /^#[0-9a-fA-F]{6}$/.test(String(color))) profile.color = color;
    if (clearPin) profile.pinHash = null;
    else if (pin !== undefined && String(pin) !== '') {
      if (!/^\d{4}$/.test(String(pin))) throw new Error('PIN must be exactly 4 digits');
      profile.pinHash = hashPin(String(pin));
    }
    this.save();
    return this.sanitize(profile);
  }

  delete(id) {
    if (id === 'default') throw new Error('Cannot delete the primary Main profile');
    const idx = this.data.profiles.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('Profile not found');
    this.data.profiles.splice(idx, 1);
    if (this.data.activeProfileId === id) {
      this.data.activeProfileId = 'default';
      this.applyActiveDataDir();
    }
    this.save();
    return { deleted: id, activeProfileId: this.data.activeProfileId };
  }

  switchTo(id, pin = '') {
    const profile = this.data.profiles.find((p) => p.id === id);
    if (!profile) throw new Error('Profile not found');
    if (profile.pinHash && hashPin(String(pin || '')) !== profile.pinHash) {
      const err = new Error('Incorrect 4-digit PIN');
      err.code = 'INVALID_PIN';
      throw err;
    }
    this.data.activeProfileId = profile.id;
    this.save();
    this.applyActiveDataDir();
    return this.sanitize(profile);
  }
}
