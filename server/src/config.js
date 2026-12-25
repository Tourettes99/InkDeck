import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..', '..');
export const SERVER_DIR = path.resolve(__dirname, '..');
export const PLUGINS_DIR = path.join(ROOT_DIR, 'plugins');
export const DATA_DIR = process.env.INKDECK_DATA_DIR || path.join(ROOT_DIR, 'data');
export const PROFILES_DIR = path.join(DATA_DIR, 'profiles');
export const FRAMES_DIR = path.join(DATA_DIR, 'frames');
export const GALLERY_DIR = path.join(DATA_DIR, 'gallery');
export const FIRMWARE_DIR = path.join(ROOT_DIR, 'firmware');
export const PUBLIC_DIR = path.join(SERVER_DIR, 'public');

// Per-profile active workspace directory (primary "default" profile uses DATA_DIR directly)
let activeDataDir = DATA_DIR;
export function isPrimaryProfileActive() {
  return path.resolve(activeDataDir) === path.resolve(DATA_DIR);
}
export function getActiveDataDir() {
  return activeDataDir;
}
export function getActiveFramesDir() {
  return path.join(activeDataDir, 'frames');
}
export function getActiveGalleryDir() {
  return path.join(activeDataDir, 'gallery');
}
export function getActivePluginsDir() {
  return isPrimaryProfileActive() ? PLUGINS_DIR : path.join(activeDataDir, 'plugins');
}
export function getActivePluginStorageDir(pluginId) {
  const safe = String(pluginId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(activeDataDir, 'plugin-storage', safe || '_shared');
}
export function setActiveDataDir(dir) {
  activeDataDir = dir || DATA_DIR;
  fs.mkdirSync(activeDataDir, { recursive: true });
  fs.mkdirSync(getActiveFramesDir(), { recursive: true });
  fs.mkdirSync(getActiveGalleryDir(), { recursive: true });
  fs.mkdirSync(getActivePluginsDir(), { recursive: true });
  fs.mkdirSync(path.join(activeDataDir, 'plugin-storage'), { recursive: true });
}

export const DISPLAY_WIDTH = 800;
export const DISPLAY_HEIGHT = 480;

export const PORT = Number(process.env.INKDECK_PORT || 8787);
export const HOST = process.env.INKDECK_HOST || '127.0.0.1';
export const API_TOKEN = process.env.INKDECK_TOKEN || '';

export function ensureDirectories() {
  for (const dir of [PLUGINS_DIR, DATA_DIR, PROFILES_DIR, FRAMES_DIR, GALLERY_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function getLanAddresses() {
  if (HOST === '127.0.0.1' || HOST === 'localhost') return [];
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const [name, list] of Object.entries(ifaces)) {
    if (!list || /vethernet|wsl|hyper-v|docker|loopback|tailscale/i.test(name)) continue;
    for (const info of list) {
      if (info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
        ips.push({ iface: name, address: info.address, url: `http://${info.address}:${PORT}` });
      }
    }
  }
  return ips;
}

export function findBrowserExecutable() {
  if (process.env.INKDECK_CHROME_PATH && fs.existsSync(process.env.INKDECK_CHROME_PATH)) {
    return process.env.INKDECK_CHROME_PATH;
  }
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}
