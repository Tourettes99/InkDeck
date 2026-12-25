import fs from 'node:fs';
import path from 'node:path';
import { getActiveDataDir } from './config.js';

const getSettingsFile = () => path.join(getActiveDataDir(), 'settings.json');

export const DEFAULT_SETTINGS = {
  theme: 'light',                 // 'light' | 'dark'
  language: 'da',                 // 'da' | 'en'
  defaultPeekSeconds: 60,         // 20..300
  defaultPeekStepSeconds: 20,     // 15..60
  chargeThresholdPct: 20,         // 5..50
  remindDaysBefore: 3,            // 0..14
  displayCalibration: {
    wireMap: [0, 2, 1, 3],        // Matches flashed TRMNL OG firmware v1.1.0 UC8179 LUT
    panelVariant: 0,
    flip180: false,
  },
  customTheme: null,              // Optional live CSS theme override object
  savedThemes: [],                // User-saved named presets
  updatedAt: null,
};

export class SettingsStore {
  constructor() {
    this.data = structuredClone(DEFAULT_SETTINGS);
    this.load();
  }

  load() {
    this.data = structuredClone(DEFAULT_SETTINGS);
    try {
      const file = getSettingsFile();
      if (fs.existsSync(file)) {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        this.data = {
          ...structuredClone(DEFAULT_SETTINGS),
          ...raw,
          displayCalibration: {
            ...DEFAULT_SETTINGS.displayCalibration,
            ...(raw.displayCalibration || {}),
          },
        };
      }
    } catch (err) {
      console.error('[SETTINGS] Failed loading settings.json:', err.message);
    }
  }

  save() {
    const file = getSettingsFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.data.updatedAt = new Date().toISOString();
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, file);
  }

  get() {
    return structuredClone(this.data);
  }

  update(patch = {}) {
    const prevTheme = this.data.theme;
    if (patch.theme === 'light' || patch.theme === 'dark') {
      this.data.theme = patch.theme;
    }
    if (patch.language === 'da' || patch.language === 'en') {
      this.data.language = patch.language;
    }
    if (patch.defaultPeekSeconds != null) {
      this.data.defaultPeekSeconds = Math.max(20, Math.min(300, Math.round(Number(patch.defaultPeekSeconds) || 60)));
    }
    if (patch.defaultPeekStepSeconds != null) {
      this.data.defaultPeekStepSeconds = Math.max(15, Math.min(60, Math.round(Number(patch.defaultPeekStepSeconds) || 20)));
    }
    if (patch.chargeThresholdPct != null) {
      this.data.chargeThresholdPct = Math.max(5, Math.min(50, Math.round(Number(patch.chargeThresholdPct) || 20)));
    }
    if (patch.remindDaysBefore != null) {
      this.data.remindDaysBefore = Math.max(0, Math.min(14, Math.round(Number(patch.remindDaysBefore) || 3)));
    }
    if (patch.displayCalibration && typeof patch.displayCalibration === 'object') {
      const dc = patch.displayCalibration;
      if (Number.isInteger(Number(dc.panelVariant))) {
        this.data.displayCalibration.panelVariant = Math.max(0, Math.min(2, Number(dc.panelVariant)));
      }
      if (typeof dc.flip180 === 'boolean') {
        this.data.displayCalibration.flip180 = dc.flip180;
      }
    }
    if (patch.customTheme === null) {
      this.data.customTheme = null;
    } else if (patch.customTheme && typeof patch.customTheme === 'object') {
      this.data.customTheme = sanitizeTheme(patch.customTheme);
      // Keep base theme aligned strictly with customTheme.baseMode
      this.data.theme = this.data.customTheme.baseMode;
    } else if (patch.theme && patch.theme !== prevTheme && this.data.customTheme && this.data.customTheme.baseMode !== patch.theme) {
      // Switching Light/Dark in /settings never gets blocked by an opposite-mode customTheme!
      this.data.customTheme = null;
    }
    if (Array.isArray(patch.savedThemes)) {
      this.data.savedThemes = patch.savedThemes
        .filter((t) => t && typeof t === 'object' && t.name)
        .slice(0, 24)
        .map((t) => ({ name: String(t.name).trim().slice(0, 40), theme: sanitizeTheme(t.theme || {}) }));
    }
    this.save();
    return this.get();
  }
}

function safeHex(val, fallback) {
  return /^#[0-9a-fA-F]{6}$/.test(String(val || '')) ? String(val) : fallback;
}

function sanitizeTheme(t) {
  return {
    presetId: String(t.presetId || 'custom').slice(0, 40),
    baseMode: t.baseMode === 'dark' ? 'dark' : 'light',
    bg: safeHex(t.bg, '#ecebe6'),
    card: safeHex(t.card, '#ffffff'),
    ink: safeHex(t.ink, '#141413'),
    muted: safeHex(t.muted, '#666560'),
    border: safeHex(t.border, '#d5d3cb'),
    topbar: safeHex(t.topbar, '#141413'),
    topbarText: safeHex(t.topbarText, '#ffffff'),
    accentBg: safeHex(t.accentBg, '#141413'),
    accentText: safeHex(t.accentText, '#ffffff'),
    green: safeHex(t.green, '#166534'),
    amber: safeHex(t.amber, '#92400e'),
    fontFamily: ['sans', 'serif', 'mono', 'rounded'].includes(t.fontFamily) ? t.fontFamily : 'sans',
    radiusPx: Math.max(0, Math.min(22, Math.round(Number(t.radiusPx ?? 12)))),
    borderPx: Math.max(0, Math.min(3, Math.round(Number(t.borderPx ?? 1)))),
    shadow: ['none', 'soft', 'elevated'].includes(t.shadow) ? t.shadow : 'soft',
    scalePct: Math.max(90, Math.min(115, Math.round(Number(t.scalePct ?? 100)))),
    density: ['compact', 'normal', 'spacious'].includes(t.density) ? t.density : 'normal',
  };
}
