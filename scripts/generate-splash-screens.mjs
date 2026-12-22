import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DISPLAY_HEIGHT, DISPLAY_WIDTH } from '../server/src/config.js';
import { encodeScreenshotToEpaper } from '../server/src/renderer/epaperEncoder.js';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const { chromium } = require('playwright-core');

const OUT_DIR = path.resolve('firmware/splash-assets');
const HEADER_PATH = path.resolve('firmware/include/splash_screens.h');

function findChrome() {
  const candidates = [
    process.env.INKDECK_CHROME,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  throw new Error('Chrome executable not found');
}

function buildMinimalistDiagonalHtml({
  mode, // 'offline' | 'welcome'
  topBadge,
  kicker,
  headline,
  subtitle,
  footerRight,
}) {
  const isWelcome = mode === 'welcome';
  // 45° minimalist architectural geometry inspired by favrskov-news,
  // with generous whitespace, crisp black/Bayer-gray/white diagonals, and a bold centered card.
  const iconSvg = isWelcome
    ? `<svg width="26" height="26" viewBox="0 0 26 26" fill="none">
         <rect x="2" y="2" width="22" height="22" stroke="#000" stroke-width="2.5"/>
         <path d="M8 13.5L11.5 17L18.5 9.5" stroke="#000" stroke-width="2.8" stroke-linecap="square"/>
       </svg>`
    : `<svg width="26" height="26" viewBox="0 0 26 26" fill="none">
         <path d="M13 3.5V12.5" stroke="#000" stroke-width="2.8" stroke-linecap="square"/>
         <path d="M7.5 6.8C5.1 8.5 3.6 11.2 3.6 14.3C3.6 19.5 7.8 23.5 13 23.5C18.2 23.5 22.4 19.5 22.4 14.3C22.4 11.2 20.9 8.5 18.5 6.8" stroke="#000" stroke-width="2.6" stroke-linecap="square"/>
       </svg>`;

  const accentMotif = isWelcome
    ? `<div class="loader-track">
         <div class="loader-seg on"></div>
         <div class="loader-seg on"></div>
         <div class="loader-seg on"></div>
         <div class="loader-seg"></div>
         <div class="loader-seg"></div>
       </div>`
    : `<div class="sleep-rule">
         <span class="rule-bar"></span>
         <span class="rule-dot"></span>
         <span class="rule-dot"></span>
         <span class="rule-dot"></span>
       </div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 800px;
    height: 480px;
    background: #ffffff;
    color: #000000;
    font-family: "Segoe UI", Helvetica, Arial, sans-serif;
    position: relative;
    overflow: hidden;
  }
  svg.bg {
    position: absolute;
    inset: 0;
    width: 800px;
    height: 480px;
    display: block;
    z-index: 1;
  }
  .brand-top {
    position: absolute;
    top: 22px;
    left: 26px;
    z-index: 10;
    color: #ffffff;
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .brand-name {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 19px;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }
  .brand-pill {
    font-family: Consolas, monospace;
    font-size: 11px;
    font-weight: 900;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    border: 2px solid #ffffff;
    padding: 3px 8px;
  }

  /* Minimalist architectural center card hovering cleanly across the 45° diagonal layers */
  .card-wrap {
    position: absolute;
    inset: 0;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }
  .center-card {
    width: 590px;
    background: #ffffff;
    border: 3.5px solid #000000;
    box-shadow: 10px 10px 0 #000000;
    padding: 34px 40px 32px;
    position: relative;
  }
  .card-top-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 18px;
  }
  .kicker-pill {
    display: inline-block;
    background: #000000;
    color: #ffffff;
    font-family: Consolas, monospace;
    font-size: 12px;
    font-weight: 900;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    padding: 5px 11px;
  }
  .headline {
    font-family: Georgia, "Times New Roman", serif;
    font-size: ${isWelcome ? '36px' : '38px'};
    font-weight: 700;
    line-height: 1.12;
    letter-spacing: -0.015em;
    color: #000000;
    margin-bottom: 16px;
  }
  .subtitle {
    font-size: 18.5px;
    font-weight: 700;
    line-height: 1.35;
    color: #000000;
    margin-bottom: 22px;
  }
  .sleep-rule {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .rule-bar {
    width: 68px;
    height: 4px;
    background: #000000;
    display: inline-block;
  }
  .rule-dot {
    width: 6px;
    height: 6px;
    background: #000000;
    display: inline-block;
  }
  .loader-track {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .loader-seg {
    width: 34px;
    height: 8px;
    border: 2px solid #000000;
    background: #ffffff;
  }
  .loader-seg.on {
    background: #000000;
  }

  .footer-right {
    position: absolute;
    right: 26px;
    bottom: 20px;
    z-index: 10;
    font-family: Consolas, monospace;
    font-size: 11.5px;
    font-weight: 900;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #000000;
    background: #ffffff;
    padding: 3px 8px;
    border: 2px solid #000000;
  }
</style>
</head>
<body>
  <svg class="bg" viewBox="0 0 800 480" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <!-- Clean 4x4 e-paper checkerboard / subtle diagonal hatch for Layer 2 gray -->
      <pattern id="epaperGray" width="4" height="4" patternUnits="userSpaceOnUse">
        <rect width="4" height="4" fill="#ffffff"/>
        <rect x="0" y="0" width="2" height="2" fill="#000000"/>
        <rect x="2" y="2" width="2" height="2" fill="#000000"/>
      </pattern>
      <pattern id="fineHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="8" height="8" fill="#ffffff"/>
        <rect x="0" y="0" width="2" height="8" fill="#000000"/>
      </pattern>
    </defs>

    <!-- LAYER 3: Clean Pure White Base -->
    <rect x="0" y="0" width="800" height="480" fill="#ffffff"/>

    <!-- LAYER 2: 45° Diagonal Patterned Gray Band -->
    <polygon points="340,0 800,0 800,56 376,480 0,480 0,340" fill="url(#${isWelcome ? 'fineHatch' : 'epaperGray'})"/>

    <!-- LAYER 1: 45° Bold Solid Black Top-Left Triangle -->
    <polygon points="0,0 340,0 0,340" fill="#000000"/>

    <!-- Crisp 45° Architectural Seam Lines -->
    <line x1="340" y1="0" x2="0" y2="340" stroke="#ffffff" stroke-width="5"/>
    <line x1="343" y1="0" x2="0" y2="343" stroke="#000000" stroke-width="3"/>
    <line x1="800" y1="56" x2="376" y2="480" stroke="#000000" stroke-width="4"/>
    <line x1="800" y1="68" x2="388" y2="480" stroke="#000000" stroke-width="1.5"/>

    <!-- Subtle editorial frame -->
    <rect x="1.5" y="1.5" width="797" height="477" fill="none" stroke="#000000" stroke-width="3"/>
  </svg>

  <div class="brand-top">
    <span class="brand-name">INKDECK</span>
    <span class="brand-pill">${topBadge}</span>
  </div>

  <div class="card-wrap">
    <div class="center-card">
      <div class="card-top-row">
        <span class="kicker-pill">${kicker}</span>
        ${iconSvg}
      </div>
      <h1 class="headline">${headline}</h1>
      <p class="subtitle">${subtitle}</p>
      ${accentMotif}
    </div>
  </div>

  <div class="footer-right">${footerRight}</div>
</body>
</html>`;
}

/**
 * Simple PackBits RLE encoder (byte-oriented):
 * - Header byte 0..127   (n): next (n + 1) bytes are literal bytes
 * - Header byte 128..255 (n): repeat next single byte (257 - n) times (i.e. 2..129 times)
 * Decodes with zero heap allocation directly into a 100-byte row buffer on ESP32-C3!
 */
function encodePackBits(buf) {
  const out = [];
  let i = 0;
  const len = buf.length;
  while (i < len) {
    // Check for run of identical bytes (min length 3)
    let runLen = 1;
    while (i + runLen < len && buf[i + runLen] === buf[i] && runLen < 129) {
      runLen++;
    }
    if (runLen >= 3) {
      out.push(257 - runLen);
      out.push(buf[i]);
      i += runLen;
    } else {
      const litStart = i;
      let litLen = 0;
      while (i < len && litLen < 128) {
        if (i + 2 < len && buf[i] === buf[i + 1] && buf[i] === buf[i + 2]) break;
        i++;
        litLen++;
      }
      out.push(litLen - 1);
      for (let k = 0; k < litLen; k++) out.push(buf[litStart + k]);
    }
  }
  return Buffer.from(out);
}

function decodePackBitsVerify(rleBuf, expectedLen) {
  const out = Buffer.alloc(expectedLen);
  let inPos = 0;
  let outPos = 0;
  while (inPos < rleBuf.length && outPos < expectedLen) {
    const hdr = rleBuf[inPos++];
    if (hdr <= 127) {
      const count = hdr + 1;
      for (let k = 0; k < count && outPos < expectedLen; k++) {
        out[outPos++] = rleBuf[inPos++];
      }
    } else {
      const count = 257 - hdr;
      const val = rleBuf[inPos++];
      for (let k = 0; k < count && outPos < expectedLen; k++) {
        out[outPos++] = val;
      }
    }
  }
  if (outPos !== expectedLen) {
    throw new Error(`RLE decode mismatch: got ${outPos}, expected ${expectedLen}`);
  }
  return out;
}

function formatCppArray(name, buf) {
  const lines = [`static const uint8_t ${name}[] PROGMEM = {`];
  for (let i = 0; i < buf.length; i += 16) {
    const slice = [...buf.subarray(i, Math.min(i + 16, buf.length))]
      .map((b) => `0x${b.toString(16).padStart(2, '0')}`)
      .join(', ');
    lines.push(`  ${slice},`);
  }
  lines.push('};');
  lines.push(`static const size_t ${name}_LEN = sizeof(${name});`);
  return lines.join('\n');
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({
    executablePath: findChrome(),
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const screens = [
    {
      id: 'pc_offline',
      cppName: 'SPLASH_PC_OFFLINE_RLE',
      html: buildMinimalistDiagonalHtml({
        mode: 'offline',
        topBadge: 'STANDBY',
        kicker: 'PC SERVER OFFLINE',
        headline: 'Computer offline',
        subtitle: 'Sync resumes when your PC is online',
        footerRight: 'AUTO RETRY · PRESS TO SYNC NOW',
      }),
    },
    {
      id: 'boot_welcome',
      cppName: 'SPLASH_BOOT_WELCOME_RLE',
      html: buildMinimalistDiagonalHtml({
        mode: 'welcome',
        topBadge: 'STARTUP',
        kicker: 'INKDECK OS',
        headline: 'Welcome back to InkDeck',
        subtitle: 'Connecting to the server...',
        footerRight: 'LOCAL WI-FI SYNC · STARTING UP',
      }),
    },
  ];

  const cppBlocks = [];
  for (const s of screens) {
    const page = await browser.newPage({
      viewport: { width: DISPLAY_WIDTH, height: DISPLAY_HEIGHT },
      deviceScaleFactor: 1,
    });
    await page.setContent(s.html, { waitUntil: 'load' });
    const rawPng = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: DISPLAY_WIDTH, height: DISPLAY_HEIGHT } });
    await page.close();

    // Encode with crisp 1-bit threshold so SVG pattern & text stay pixel-sharp (zero blur!)
    const encoded = await encodeScreenshotToEpaper(rawPng, {
      mode: '1bit',
      dither: 'threshold',
      threshold: 148,
      contrast: 1.05,
    });

    const previewPath = path.join(OUT_DIR, `${s.id}_preview.png`);
    fs.writeFileSync(previewPath, encoded.previewPng);

    // Strip the 24-byte .inkd header -> pure 48,000-byte 1-bit payload
    const raw1Bit = encoded.inkdBuffer.subarray(24);
    if (raw1Bit.length !== 48000) {
      throw new Error(`Expected 48000 bytes, got ${raw1Bit.length}`);
    }

    const rle = encodePackBits(raw1Bit);
    const verified = decodePackBitsVerify(rle, 48000);
    if (!verified.equals(raw1Bit)) {
      throw new Error(`RLE roundtrip verification failed for ${s.id}`);
    }

    console.log(`[SPLASH] ${s.id}: raw=48000B -> RLE=${rle.length}B (${((rle.length / 48000) * 100).toFixed(1)}%) | preview=${previewPath}`);
    cppBlocks.push(formatCppArray(s.cppName, rle));
  }

  await browser.close();

  const headerContent = `#pragma once
#include <Arduino.h>
#include <stdint.h>
#include <stddef.h>

// Auto-generated minimalist 45-degree 1-bit e-paper splash screens (800x480 PackBits RLE)
// Generated by scripts/generate-splash-screens.mjs

${cppBlocks.join('\n\n')}
`;
  fs.writeFileSync(HEADER_PATH, headerContent, 'utf8');
  console.log(`[SPLASH] Wrote ${HEADER_PATH} (${headerContent.length} bytes)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
