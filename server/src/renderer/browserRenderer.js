import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import {
  DISPLAY_HEIGHT,
  DISPLAY_WIDTH,
  getActiveFramesDir,
  getActiveGalleryDir,
  findBrowserExecutable,
} from '../config.js';
import { encodeScreenshotToEpaper } from './epaperEncoder.js';

// ============================================================================
// InkDeck Headless Browser Renderer (Persistent Chromium + Crisp E-Paper CSS)
// ============================================================================

const CRISP_EPAPER_CSS_1BIT = `
  html {
    margin: 0 !important;
    padding: 0 !important;
    width: ${DISPLAY_WIDTH}px !important;
    height: ${DISPLAY_HEIGHT}px !important;
    overflow: hidden !important;
  }
  body {
    margin: 0 !important;
    width: ${DISPLAY_WIDTH}px !important;
    height: ${DISPLAY_HEIGHT}px !important;
    overflow: hidden !important;
    box-sizing: border-box !important;
  }
  *, *::before, *::after {
    animation-duration: 0s !important;
    animation-delay: 0s !important;
    transition-duration: 0s !important;
    transition-delay: 0s !important;
    -webkit-font-smoothing: none !important;
    font-smooth: never !important;
    text-rendering: geometricPrecision !important;
  }
`;

const CRISP_EPAPER_CSS_2BIT = `
  html {
    margin: 0 !important;
    padding: 0 !important;
    width: ${DISPLAY_WIDTH}px !important;
    height: ${DISPLAY_HEIGHT}px !important;
    overflow: hidden !important;
  }
  body {
    margin: 0 !important;
    width: ${DISPLAY_WIDTH}px !important;
    height: ${DISPLAY_HEIGHT}px !important;
    overflow: hidden !important;
    box-sizing: border-box !important;
  }
  *, *::before, *::after {
    animation-duration: 0s !important;
    animation-delay: 0s !important;
    transition-duration: 0s !important;
    transition-delay: 0s !important;
    -webkit-font-smoothing: antialiased !important;
    text-rendering: geometricPrecision !important;
  }
`;

export class BrowserRenderer {
  constructor() {
    this.browser = null;
    this.launching = null;
    this.renderQueue = Promise.resolve();
  }

  async ensureBrowser() {
    if (this.browser && this.browser.isConnected()) {
      return this.browser;
    }
    if (this.launching) {
      return this.launching;
    }

    const executablePath = findBrowserExecutable();
    if (!executablePath) {
      throw new Error(
        'No Chrome or Edge executable found. Install Google Chrome or set INKDECK_CHROME_PATH.'
      );
    }

    this.launching = chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--enable-webgl',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--disable-lcd-text',
        '--font-render-hinting=full',
        '--force-device-scale-factor=1',
        '--hide-scrollbars',
        `--window-size=${DISPLAY_WIDTH},${DISPLAY_HEIGHT}`,
      ],
    });

    try {
      this.browser = await this.launching;
      this.browser.on('disconnected', () => {
        this.browser = null;
      });
      return this.browser;
    } finally {
      this.launching = null;
    }
  }

  async close() {
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }

  /**
   * Queue renders sequentially so Chromium memory and CPU stay predictable.
   */
  renderPlugin(plugin, runtimeContext, baseAssetUrl, renderOptions = null) {
    const task = this.renderQueue.then(() =>
      this._renderPluginInternal(plugin, runtimeContext, baseAssetUrl, renderOptions)
    );
    // Keep queue alive even if one render throws
    this.renderQueue = task.catch(() => {});
    return task;
  }

  async _renderPluginInternal(plugin, runtimeContext, baseAssetUrl, renderOptions = null) {
    const t0 = Date.now();
    const browser = await this.ensureBrowser();

    const context = await browser.newContext({
      viewport: { width: DISPLAY_WIDTH, height: DISPLAY_HEIGHT },
      deviceScaleFactor: 1,
      colorScheme: 'light',
      reducedMotion: 'reduce',
    });

    const page = await context.newPage();
    const consoleErrors = [];
    page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`console.error: ${msg.text()}`);
      }
    });

    try {
      const mode = plugin.effective.mode || '1bit';
      const entry = plugin.manifest.entry || 'index.html';
      const url = `${baseAssetUrl}/plugin-assets/${encodeURIComponent(plugin.id)}/${entry}`;

      const payload = {
        pluginId: plugin.id,
        config: runtimeContext.config || {},
        data: runtimeContext.data || {},
        device: runtimeContext.device || {},
        meta: {
          width: DISPLAY_WIDTH,
          height: DISPLAY_HEIGHT,
          mode,
          dither: plugin.effective.dither,
          renderedAt: new Date().toISOString(),
        },
      };

      // Expose window.INKDECK before any plugin script runs
      await page.addInitScript((inkPayload) => {
        let readyResolve;
        const readyPromise = new Promise((res) => {
          readyResolve = res;
        });
        window.__INKDECK_READY_PROMISE__ = readyPromise;
        window.__INKDECK_IS_READY__ = false;
        window.INKDECK = {
          ...inkPayload,
          ready() {
            window.__INKDECK_IS_READY__ = true;
            if (readyResolve) readyResolve(true);
          },
        };
      }, payload);

      const timeoutMs = Number(plugin.manifest.timeoutMs || 15000);
      await page.goto(url, { waitUntil: 'networkidle', timeout: timeoutMs });

      // Inject crisp e-paper CSS unless plugin explicitly opts out
      if (plugin.manifest.crispText !== false) {
        await page.addStyleTag({
          content: mode === '2bit' ? CRISP_EPAPER_CSS_2BIT : CRISP_EPAPER_CSS_1BIT,
        });
      }

      // Wait for webfonts to finish loading
      await page.evaluate(() => (document.fonts ? document.fonts.ready : Promise.resolve()));

      // If plugin opts into async ready signaling, wait for window.INKDECK.ready()
      if (plugin.manifest.waitForReady) {
        const readyTimeout = Math.min(timeoutMs, 10000);
        await Promise.race([
          page.evaluate(() => window.__INKDECK_READY_PROMISE__),
          new Promise((resolve) => setTimeout(resolve, readyTimeout)),
        ]);
      } else {
        // Brief settle frame for canvas/SVG layout
        await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        );
      }

      // Inject optional temporary "Quick preview" count-up pill (never modifies plugin files!)
      if (renderOptions && renderOptions.peekOverlay) {
        await page.evaluate((ov) => {
          const fmt = (sec) => {
            const s = Math.max(0, Math.round(Number(sec) || 0));
            const m = Math.floor(s / 60);
            const r = s % 60;
            return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
          };
          const elapsed = Math.max(0, Number(ov.elapsedSeconds || 0));
          const total = Math.max(20, Number(ov.totalSeconds || 60));
          const pct = Math.min(100, Math.round(((elapsed + 20) / total) * 100));

          const old = document.getElementById('__inkdeck_peek_badge__');
          if (old) old.remove();

          const wrap = document.createElement('div');
          wrap.id = '__inkdeck_peek_badge__';
          wrap.style.cssText = [
            'position:fixed',
            'right:10px',
            'bottom:10px',
            'z-index:2147483647',
            'background:#000000',
            'color:#ffffff',
            'border:2px solid #ffffff',
            'border-radius:10px',
            'padding:5px 10px 6px',
            'font-family:Consolas,"SF Mono","Segoe UI",monospace',
            'font-size:12px',
            'font-weight:900',
            'letter-spacing:0.06em',
            'line-height:1.15',
            'box-shadow:0 3px 10px rgba(0,0,0,0.75)',
            'min-width:168px',
          ].join(';');

          const row = document.createElement('div');
          row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:10px;';
          row.innerHTML = `<span>QUICK PREVIEW</span><span>${fmt(elapsed)} / ${fmt(total)}</span>`;

          const barBg = document.createElement('div');
          barBg.style.cssText = 'margin-top:4px;height:4px;width:100%;background:rgba(255,255,255,0.28);border-radius:99px;overflow:hidden;';
          const barFill = document.createElement('div');
          barFill.style.cssText = `height:100%;width:${pct}%;background:#ffffff;border-radius:99px;`;
          barBg.appendChild(barFill);

          wrap.appendChild(row);
          wrap.appendChild(barBg);
          document.body.appendChild(wrap);
        }, renderOptions.peekOverlay);
      }

      const pngBuffer = await page.screenshot({
        type: 'png',
        clip: { x: 0, y: 0, width: DISPLAY_WIDTH, height: DISPLAY_HEIGHT },
      });

      const encoded = await encodeScreenshotToEpaper(pngBuffer, {
        adaptive: renderOptions?.forceMode !== '1bit',
        forceMode: renderOptions?.forceMode || null,
        mode,
        dither: plugin.effective.dither,
        contrast: plugin.effective.contrast,
        gamma: plugin.effective.gamma,
        threshold: plugin.effective.threshold,
        sharpen: plugin.effective.sharpen === true,
        refreshHint: 0,
        flags: plugin.effective.darkGrayLut ? 2 : 0,
      });

      const outDir = path.join(getActiveFramesDir(), plugin.id);
      fs.mkdirSync(outDir, { recursive: true });
      const framePath = path.join(outDir, 'latest.inkd');
      const previewPath = path.join(outDir, 'preview.png');
      const rawPath = path.join(outDir, 'raw.png');

      // Write atomically (tmp + rename) so the device or Web Studio can never read a
      // half-written frame while a render is in progress.
      for (const [target, data] of [
        [framePath, encoded.inkdBuffer],
        [previewPath, encoded.previewPng],
        [rawPath, pngBuffer],
      ]) {
        const tmp = `${target}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, data);
        fs.renameSync(tmp, target);
      }

      // Keep a hash-addressed snapshot of the frame. The device was told this exact hash,
      // so /api/device/frame/:pluginId/:hash.inkd must keep serving it even if a newer
      // render replaces latest.inkd before the device downloads it.
      const hashFramePath = path.join(outDir, `${encoded.hash}.inkd`);
      const hashTmpPath = `${hashFramePath}.${process.pid}.tmp`;
      fs.writeFileSync(hashTmpPath, encoded.inkdBuffer);
      fs.renameSync(hashTmpPath, hashFramePath);
      try {
        const snapshots = fs
          .readdirSync(outDir)
          .filter((name) => /^[a-f0-9]{64}\.inkd$/.test(name) && name !== `${encoded.hash}.inkd`)
          .map((name) => ({ name, mtimeMs: fs.statSync(path.join(outDir, name)).mtimeMs }))
          .sort((a, b) => b.mtimeMs - a.mtimeMs);
        // Keep only the previous frame snapshot alongside the current one
        for (const old of snapshots.slice(1)) {
          fs.unlinkSync(path.join(outDir, old.name));
        }
      } catch (err) {
        console.warn(`[RENDER] Frame snapshot cleanup skipped for "${plugin.id}":`, err.message);
      }

      // Update persistent plugin PNG gallery atomically (skip temporary Quick Preview overlays)
      const gDir = getActiveGalleryDir();
      let galleryPath = path.join(gDir, `${plugin.id}.png`);
      if (!(renderOptions && renderOptions.peekOverlay)) {
        try {
          fs.mkdirSync(gDir, { recursive: true });
          const gTmp = path.join(gDir, `.${plugin.id}.${process.pid}.${Date.now()}.tmp`);
          fs.writeFileSync(gTmp, encoded.previewPng);
          fs.renameSync(gTmp, galleryPath);
        } catch (gErr) {
          console.error(`[GALLERY] Failed updating gallery PNG for "${plugin.id}":`, gErr.message);
        }
      } else if (!fs.existsSync(galleryPath)) {
        galleryPath = null;
      }

      return {
        ok: true,
        pluginId: plugin.id,
        hash: encoded.hash,
        crc32: encoded.crc32,
        bpp: encoded.bpp,
        framePath,
        previewPath,
        rawPath,
        galleryPath,
        byteLength: encoded.inkdBuffer.length,
        stats: encoded.stats,
        durationMs: Date.now() - t0,
        renderedAt: new Date().toISOString(),
        consoleErrors,
      };
    } finally {
      await context.close().catch(() => {});
    }
  }
}
