import { chromium } from 'playwright-core';
import { findBrowserExecutable } from './config.js';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeCrc32 } from './renderer/epaperEncoder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/api/status`);
      if (r.ok) return await r.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server did not become ready in time');
}

async function run() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inkdeck-test-'));
  const child = spawn(process.execPath, [path.join(__dirname, 'index.js')], {
    env: { ...process.env, INKDECK_DATA_DIR: dataDir, INKDECK_TOKEN: '', INKDECK_HOST: '127.0.0.1', INKDECK_PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.on('data', (d) => process.stdout.write(`[SRV] ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`[SRV ERR] ${d}`));

  try {
    const status = await waitForServer();
    assert.equal(status.ok, true);
    assert.ok(status.pluginsCount >= 14, `Expected at least 14 plugins, got ${status.pluginsCount}`);

    const listRes = await (await fetch(`${BASE}/api/plugins`)).json();
    assert.equal(listRes.ok, true);

    // 1. Render all installed plugins and verify zero console errors & realistic ink coverage
    for (const plugin of listRes.plugins) {
      const res = await (await fetch(`${BASE}/api/plugins/${plugin.id}/render`, { method: 'POST' })).json();
      assert.equal(res.ok, true, `Render failed for ${plugin.id}: ${res.error}`);
      assert.deepEqual(res.consoleErrors, [], `Console errors in ${plugin.id}: ${JSON.stringify(res.consoleErrors)}`);
      assert.ok(res.stats.blackPct > 1 && res.stats.blackPct < 75, `Unexpected blackPct for ${plugin.id}: ${res.stats.blackPct}`);
      console.log(`[TEST OK] Rendered ${plugin.id}: ${res.bpp}-bit ${res.stats.dither}, ${res.durationMs}ms, ink=${res.stats.blackPct}%, hash=${res.hash.slice(0, 12)}`);
    }

    // Exercise the studio and mobile pages against the same local test server.
    const browser = await chromium.launch({ executablePath: findBrowserExecutable(), headless: true });
    try {
      for (const [route, selector] of [
        ['/', '#pluginList .plugin-name'],
        ['/done', '#todayLabel'],
        ['/intake', '.sq-last'],
        ['/cards', '#packHero button'],
        ['/cards-live.html', '#metaLine'],
      ]) {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        const response = await page.goto(BASE + route, { waitUntil: 'networkidle' });
        assert.ok(response.ok(), route);
        assert.equal(await page.locator('html').getAttribute('lang'), 'en');
        assert.deepEqual(errors, [], route);
        await page.locator(selector).first().waitFor({ timeout: 5000 });
        if (route === '/') {
          await page.locator('#btnOpenSchedule').click();
          await page.locator('#selSchedPl').waitFor({ timeout: 5000 });
        }
        assert.deepEqual(errors, [], route);
        await page.close();
        console.log(`[TEST OK] Loaded ${route}`);
      }
    } finally {
      await browser.close();
    }

    // 2. Simulate real TRMNL OG ESP32-C3 sync cycle (headers -> /api/device/next -> .inkd download -> CRC32)
    const deviceHeaders = {
      'X-InkDeck-Device-Id': 'AA11BB22CC33',
      'X-InkDeck-Device-Name': 'TRMNL-OG-TEST',
      'X-InkDeck-Firmware': '1.0.0',
      'X-InkDeck-Battery-Mv': '4080',
      'X-InkDeck-Battery-Pct': '86',
      'X-InkDeck-Rssi': '-52',
    };

    const next1 = await (await fetch(`${BASE}/api/device/next`, { headers: deviceHeaders })).json();
    assert.equal(next1.ok, true);
    assert.equal(next1.unchanged, false);
    assert.ok(next1.frameUrl.endsWith('.inkd'));

    const frameRes = await fetch(`${BASE}${next1.frameUrl}`);
    assert.equal(frameRes.status, 200);
    const frameBuf = Buffer.from(await frameRes.arrayBuffer());

    // Validate exact .inkd binary header (same check as ESP32-C3 firmware)
    assert.equal(frameBuf.subarray(0, 4).toString('ascii'), 'INKD');
    assert.equal(frameBuf.readUInt8(4), 1); // version
    const bpp = frameBuf.readUInt8(5);
    assert.ok(bpp === 1 || bpp === 2);
    assert.equal(frameBuf.readUInt16LE(8), 800);
    assert.equal(frameBuf.readUInt16LE(10), 480);
    const payloadSize = frameBuf.readUInt32LE(12);
    assert.equal(payloadSize, bpp === 1 ? 48000 : 96000);
    assert.equal(frameBuf.length, 24 + payloadSize);

    const expectedCrc = frameBuf.readUInt32LE(16);
    const actualCrc = computeCrc32(frameBuf.subarray(24));
    assert.equal(actualCrc, expectedCrc, 'CRC32 mismatch on .inkd binary frame!');
    console.log(`[TEST OK] Verified .inkd frame binary: ${frameBuf.length} bytes, ${bpp}bpp, CRC32=0x${actualCrc.toString(16)}`);

    // 3. Verify anti-wear unchanged frame skip when device sends matching X-InkDeck-Last-Hash
    const next2 = await (
      await fetch(`${BASE}/api/device/next`, {
        headers: { ...deviceHeaders, 'X-InkDeck-Last-Hash': next1.frameHash },
      })
    ).json();
    assert.equal(next2.ok, true);
    assert.equal(next2.unchanged, true, 'Expected unchanged=true when device already displays current hash');
    console.log('[TEST OK] Verified unchanged=true skip-refresh protection');

    // 4. Verify anti-burn-in clean scheduling overrides unchanged skip
    await fetch(`${BASE}/api/device/clean`, { method: 'POST' });
    const next3 = await (
      await fetch(`${BASE}/api/device/next`, {
        headers: { ...deviceHeaders, 'X-InkDeck-Last-Hash': next1.frameHash },
      })
    ).json();
    assert.equal(next3.forceClean, true);
    assert.equal(next3.refreshMode, 'clean');
    assert.equal(next3.unchanged, false);
    console.log('[TEST OK] Verified anti-burn-in clean override');

    console.log('\n=== ALL END-TO-END INKDECK 1.0 TESTS PASSED ===');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGTERM');
      await stopped;
    }
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
  }
}

run().catch((err) => {
  console.error('[TEST FAILED]', err);
  process.exit(1);
});
