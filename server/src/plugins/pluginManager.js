import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import chokidar from 'chokidar';
import { getActiveDataDir, getActivePluginsDir, getActivePluginStorageDir, isPrimaryProfileActive } from '../config.js';

// ============================================================================
// InkDeck Plugin Manager: Discovery, Validation, Server-Side data.js, CRUD & Hot-Reload
// ============================================================================

const VALID_ID_RE = /^[a-z0-9][a-z0-9-_]{1,63}$/;
const VALID_MODES = new Set(['1bit', '2bit']);
const VALID_DITHERS = new Set([
  'threshold',
  'none',
  'atkinson',
  'floyd-steinberg',
  'bayer',
  'quantize',
  'atkinson-4gray',
  'floyd-4gray',
]);

export function validatePluginId(id) {
  return typeof id === 'string' && VALID_ID_RE.test(id);
}

export function validateManifest(manifest, dirId) {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('plugin.json must be a JSON object');
  }
  const id = manifest.id || dirId;
  if (!validatePluginId(id)) {
    throw new Error(`Invalid plugin id "${id}" (use lowercase letters, digits, hyphens, underscores)`);
  }
  const mode = manifest.mode || '1bit';
  if (!VALID_MODES.has(mode)) {
    throw new Error(`Invalid mode "${mode}" (must be "1bit" or "2bit")`);
  }
  const defaultDither = mode === '2bit' ? 'atkinson-4gray' : 'atkinson';
  const dither = manifest.dither || defaultDither;
  if (!VALID_DITHERS.has(dither)) {
    throw new Error(`Invalid dither "${dither}"`);
  }

  return {
    id,
    name: String(manifest.name || id),
    description: String(manifest.description || ''),
    version: String(manifest.version || '1.0.0'),
    author: String(manifest.author || 'Local'),
    entry: String(manifest.entry || 'index.html'),
    mode,
    dither,
    contrast: typeof manifest.contrast === 'number' ? manifest.contrast : 1.05,
    gamma: typeof manifest.gamma === 'number' ? manifest.gamma : 1.0,
    threshold: typeof manifest.threshold === 'number' ? manifest.threshold : 148,
    sharpen: Boolean(manifest.sharpen),
    darkGrayLut: Boolean(manifest.darkGrayLut),
    crispText: manifest.crispText !== false,
    waitForReady: Boolean(manifest.waitForReady),
    timeoutMs: Number(manifest.timeoutMs || 15000),
    refreshSeconds: Math.max(15, Number(manifest.refreshSeconds || 300)),
    antiBurnIn: {
      maxFastRefreshes: Number(manifest.antiBurnIn?.maxFastRefreshes || 4),
      refreshMode: manifest.antiBurnIn?.refreshMode || 'auto',
    },
    configSchema: manifest.configSchema || {},
    defaultConfig: manifest.defaultConfig || manifest.config || {},
    tags: Array.isArray(manifest.tags) ? manifest.tags : [],
  };
}

export class PluginManager {
  constructor(stateStore, onPluginChanged = null) {
    this.store = stateStore;
    this.onPluginChanged = onPluginChanged;
    this.plugins = new Map();
    this.watcher = null;
    this.watchedDir = null;
    this.reloadAll();
  }

  reloadAll() {
    this.plugins.clear();
    const activePluginsDir = getActivePluginsDir();
    if (!fs.existsSync(activePluginsDir)) {
      fs.mkdirSync(activePluginsDir, { recursive: true });
    }
    const entries = fs.readdirSync(activePluginsDir, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
      this.loadSingle(ent.name);
    }

    // Ensure all playlists only reference valid installed plugins in this profile's plugin storage
    const validIds = [...this.plugins.keys()];
    if (validIds.length === 0) {
      this.store.state.activePluginId = '';
      for (const pl of Object.values(this.store.state.playlists || {})) {
        pl.items = [];
      }
      this.store.save();
    } else {
      if (!this.plugins.has(this.store.state.activePluginId)) {
        this.store.state.activePluginId = validIds[0];
      }
      for (const pl of Object.values(this.store.state.playlists || {})) {
        pl.items = (pl.items || []).filter((id) => this.plugins.has(id));
      }
      // On initial clean boot where default "standard" has no items and no other playlists exist, add discovered plugins
      const allPlaylists = Object.values(this.store.state.playlists || {});
      const totalAssigned = allPlaylists.reduce((acc, pl) => acc + (pl.items?.length || 0), 0);
      if (allPlaylists.length === 1 && totalAssigned === 0) {
        allPlaylists[0].items = [...validIds];
      }
      this.store.save();
    }
    return this.list();
  }

  loadSingle(dirName) {
    const activePluginsDir = getActivePluginsDir();
    const dir = path.join(activePluginsDir, dirName);
    const manifestPath = path.join(dir, 'plugin.json');
    if (!fs.existsSync(manifestPath)) return null;

    try {
      const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const manifest = validateManifest(raw, dirName);
      const entryPath = path.join(dir, manifest.entry);
      if (!fs.existsSync(entryPath)) {
        throw new Error(`Missing entry file: ${manifest.entry}`);
      }
      const hasDataFetcher = fs.existsSync(path.join(dir, 'data.js'));
      const plugin = {
        id: manifest.id,
        dir,
        manifest,
        hasDataFetcher,
        effective: this._computeEffective(manifest),
      };
      this.plugins.set(plugin.id, plugin);
      return plugin;
    } catch (err) {
      console.error(`[PLUGINS] Failed loading "${dirName}":`, err.message);
      return null;
    }
  }

  _computeEffective(manifest) {
    const overrides = this.store.state.pluginSettings[manifest.id] || {};
    return {
      mode: overrides.mode || manifest.mode,
      dither: overrides.dither || manifest.dither,
      contrast: typeof overrides.contrast === 'number' ? overrides.contrast : manifest.contrast,
      gamma: typeof overrides.gamma === 'number' ? overrides.gamma : manifest.gamma,
      threshold: typeof overrides.threshold === 'number' ? overrides.threshold : manifest.threshold,
      sharpen: typeof overrides.sharpen === 'boolean' ? overrides.sharpen : manifest.sharpen,
      darkGrayLut: typeof overrides.darkGrayLut === 'boolean' ? overrides.darkGrayLut : manifest.darkGrayLut,
      refreshSeconds: Math.max(15, Number(overrides.refreshSeconds || manifest.refreshSeconds)),
      refreshMode: overrides.refreshMode || manifest.antiBurnIn.refreshMode || 'auto',
    };
  }

  get(id) {
    const p = this.plugins.get(id);
    if (!p) return null;
    p.effective = this._computeEffective(p.manifest);
    return p;
  }

  list() {
    return [...this.plugins.values()].map((p) => {
      p.effective = this._computeEffective(p.manifest);
      const cache = this.store.state.renderCache[p.id] || null;
      return {
        id: p.id,
        manifest: p.manifest,
        effective: p.effective,
        config: this.getPluginConfig(p.id),
        hasDataFetcher: p.hasDataFetcher,
        isActive: this.store.state.activePluginId === p.id,
        lastRender: cache
          ? {
              hash: cache.hash,
              bpp: cache.bpp,
              renderedAt: cache.renderedAt,
              durationMs: cache.durationMs,
              stats: cache.stats,
              consoleErrors: cache.consoleErrors || [],
              error: cache.error || null,
            }
          : null,
      };
    });
  }

  getPluginConfig(id) {
    const p = this.plugins.get(id);
    const defaults = p ? p.manifest.defaultConfig : {};
    const saved = this.store.state.pluginConfigs[id] || {};
    return { ...defaults, ...saved };
  }

  updatePluginConfig(id, newConfig, newSettings = null) {
    if (!this.plugins.has(id)) {
      throw new Error(`Unknown plugin: ${id}`);
    }
    if (newConfig && typeof newConfig === 'object') {
      this.store.state.pluginConfigs[id] = {
        ...(this.store.state.pluginConfigs[id] || {}),
        ...newConfig,
      };
    }
    if (newSettings && typeof newSettings === 'object') {
      this.store.state.pluginSettings[id] = {
        ...(this.store.state.pluginSettings[id] || {}),
        ...newSettings,
      };
    }
    this.store.save();
    return this.get(id);
  }

  /**
   * Run optional server-side data.js fetcher so plugins can retrieve live local/remote
   * data without CORS issues or exposing API secrets to browser DOM.
   */
  async fetchPluginData(plugin, deviceTelemetry) {
    if (!plugin.hasDataFetcher) return {};
    const dataFile = path.join(plugin.dir, 'data.js');
    // Cache-bust ESM import using mtime so edits to data.js hot-reload immediately
    const stat = fs.statSync(dataFile);
    const modUrl = `${pathToFileURL(dataFile).href}?t=${stat.mtimeMs}`;
    const mod = await import(modUrl);
    const fn = mod.default || mod.fetchData;
    if (typeof fn !== 'function') return {};

    const config = this.getPluginConfig(plugin.id);
    const dataDir = getActiveDataDir();
    const storageDir = getActivePluginStorageDir(plugin.id);
    fs.mkdirSync(storageDir, { recursive: true });
    const timeoutMs = Math.min(plugin.manifest.timeoutMs || 15000, 12000);
    let timer = null;
    try {
      return await Promise.race([
        Promise.resolve(fn({ config, device: deviceTelemetry || {}, pluginId: plugin.id, dataDir, storageDir })),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`data.js timed out after ${timeoutMs}ms`)), timeoutMs);
        }),
      ]);
    } finally {
      // Clear the timeout so a fast data.js doesn't leave a 12s timer hanging around
      clearTimeout(timer);
    }
  }

  /**
   * Create or update a plugin atomically from an API/CLI/Agent bundle:
   * { id, manifest, files: { "index.html": "...", "styles.css": "...", "app.js": "...", "data.js": "..." } }
   */
  upsertPluginBundle({ id, manifest, files }) {
    const targetId = id || manifest?.id;
    if (!validatePluginId(targetId)) {
      throw new Error(`Invalid plugin id "${targetId}". Use lowercase a-z, 0-9, hyphen or underscore.`);
    }
    if (!files || typeof files !== 'object' || Object.keys(files).length === 0) {
      throw new Error('files object with at least index.html is required');
    }

    const activePluginsDir = getActivePluginsDir();
    const fullManifest = validateManifest({ ...(manifest || {}), id: targetId }, targetId);
    const entry = fullManifest.entry || 'index.html';
    if (!files[entry] && !fs.existsSync(path.join(activePluginsDir, targetId, entry))) {
      throw new Error(`Bundle must include entry file "${entry}"`);
    }

    const pluginDir = path.join(activePluginsDir, targetId);
    fs.mkdirSync(pluginDir, { recursive: true });

    // Write manifest
    fs.writeFileSync(
      path.join(pluginDir, 'plugin.json'),
      JSON.stringify(fullManifest, null, 2),
      'utf8'
    );

    // Safely write every file inside pluginDir (prevent path traversal)
    const resolvedBase = path.resolve(pluginDir);
    for (const [relPath, content] of Object.entries(files)) {
      const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const dest = path.resolve(pluginDir, normalized);
      if (!dest.startsWith(resolvedBase + path.sep)) {
        throw new Error(`Unsafe file path rejected: ${relPath}`);
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (typeof content === 'string') {
        fs.writeFileSync(dest, content, 'utf8');
      } else if (content && typeof content === 'object' && content.base64) {
        fs.writeFileSync(dest, Buffer.from(content.base64, 'base64'));
      }
    }

    const loaded = this.loadSingle(targetId);
    // Note: caller chooses which playlist(s) to place the plugin in; default adds to active playlist if not specified
    return loaded;
  }

  deletePlugin(id) {
    if (!validatePluginId(id) || !this.plugins.has(id)) {
      throw new Error(`Plugin not found: ${id}`);
    }
    const dir = path.join(getActivePluginsDir(), id);
    fs.rmSync(dir, { recursive: true, force: true });
    this.plugins.delete(id);
    for (const pl of Object.values(this.store.state.playlists || {})) {
      pl.items = (pl.items || []).filter((x) => x !== id);
    }
    this.store.syncLegacyPlaylistField();
    delete this.store.state.pluginConfigs[id];
    delete this.store.state.pluginSettings[id];
    delete this.store.state.renderCache[id];
    if (this.store.state.activePluginId === id) {
      this.store.state.activePluginId = this.store.state.playlist[0] || [...this.plugins.keys()][0] || '';
    }
    this.store.save();
  }

  async restartWatcher() {
    const activePluginsDir = getActivePluginsDir();
    if (this.watcher && this.watchedDir === activePluginsDir) return;
    await this.stopWatcher();
    this.startWatcher();
  }

  startWatcher() {
    const activePluginsDir = getActivePluginsDir();
    if (this.watcher && this.watchedDir === activePluginsDir) return;
    if (this.watcher) {
      this.watcher.close().catch(() => {});
      this.watcher = null;
    }
    this.watchedDir = activePluginsDir;
    fs.mkdirSync(activePluginsDir, { recursive: true });
    let debounceTimer = null;
    const changedPlugins = new Set();

    this.watcher = chokidar.watch(activePluginsDir, {
      ignoreInitial: true,
      depth: 4,
      ignored: /(?:^|[\\/])native[\\/].*\.(?:obj|exe|pdb|ilk|tmp)$/i,
      awaitWriteFinish: { stabilityThreshold: 250, pollInterval: 80 },
    });

    this.watcher.on('error', (err) => {
      console.warn('[WATCH] Ignored filesystem watcher error:', err.message);
    });

    const handleFsEvent = (filePath) => {
      const rel = path.relative(activePluginsDir, filePath);
      const topDir = rel.split(path.sep)[0];
      if (!topDir || topDir.startsWith('.')) return;
      changedPlugins.add(topDir);
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const ids = [...changedPlugins];
        changedPlugins.clear();
        for (const dirName of ids) {
          const p = this.loadSingle(dirName);
          if (p && this.onPluginChanged) {
            this.onPluginChanged(p.id);
          }
        }
      }, 350);
    };

    this.watcher.on('add', handleFsEvent);
    this.watcher.on('change', handleFsEvent);
    this.watcher.on('unlink', handleFsEvent);
  }

  async stopWatcher() {
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
      this.watchedDir = null;
    }
  }
}
