import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { DISPLAY_HEIGHT, DISPLAY_WIDTH, getActiveDataDir } from '../config.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADAPTIVE_EXE_PATH = path.resolve(__dirname, '..', '..', 'native', 'adaptive_epaper.exe');

// ============================================================================
// InkDeck E-Paper Image Encoder (1-bit Monochrome & 2-bit 4-Level Grayscale)
// Produces pixel-exact, anti-blur .inkd binary frames + accurate 1:1 preview PNGs
// ============================================================================

const INKD_MAGIC = Buffer.from('INKD', 'ascii');
const INKD_VERSION = 1;
const INKD_HEADER_LEN = 24;

// Standard 4x4 Bayer ordered dithering matrix (normalized 0..15)
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

// IEEE 802.3 CRC32 lookup table (matches firmware computeCrc32 bit-for-bit)
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let b = 0; b < 8; b++) {
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function computeCrc32(buffer) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (~crc) >>> 0;
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function applyToneCurve(grayBuf, { contrast = 1.0, gamma = 1.0 }) {
  const out = new Float32Array(grayBuf.length);
  const invGamma = gamma !== 1.0 && gamma > 0 ? 1.0 / gamma : 1.0;

  for (let i = 0; i < grayBuf.length; i++) {
    let v = grayBuf[i] / 255.0;
    if (invGamma !== 1.0) {
      v = Math.pow(v, invGamma);
    }
    if (contrast !== 1.0) {
      v = (v - 0.5) * contrast + 0.5;
    }
    out[i] = clampByte(v * 255.0);
  }
  return out;
}

// 1-bit conversion: outputs Uint8Array of 800*480 values in {0 (black), 1 (white)}
function convertTo1Bit(lum, width, height, { dither = 'atkinson', threshold = 148 }) {
  const total = width * height;
  const out = new Uint8Array(total);

  if (dither === 'threshold' || dither === 'none') {
    for (let i = 0; i < total; i++) {
      out[i] = lum[i] >= threshold ? 1 : 0;
    }
    return out;
  }

  if (dither === 'bayer') {
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      const bRow = BAYER_4X4[y & 3];
      for (let x = 0; x < width; x++) {
        const bayerBias = ((bRow[x & 3] + 0.5) / 16.0 - 0.5) * 160.0;
        out[rowOff + x] = (lum[rowOff + x] + bayerBias) >= threshold ? 1 : 0;
      }
    }
    return out;
  }

  // Error diffusion works on a mutable copy
  const work = Float32Array.from(lum);

  if (dither === 'floyd-steinberg') {
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        const idx = rowOff + x;
        const oldVal = work[idx];
        const newBit = oldVal >= threshold ? 1 : 0;
        const newVal = newBit ? 255 : 0;
        out[idx] = newBit;
        const err = oldVal - newVal;

        if (x + 1 < width) work[idx + 1] += err * (7 / 16);
        if (y + 1 < height) {
          if (x > 0) work[idx + width - 1] += err * (3 / 16);
          work[idx + width] += err * (5 / 16);
          if (x + 1 < width) work[idx + width + 1] += err * (1 / 16);
        }
      }
    }
    return out;
  }

  // Default: Atkinson dithering (ultra-clean whites & high contrast on e-ink)
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const oldVal = work[idx];
      const newBit = oldVal >= threshold ? 1 : 0;
      const newVal = newBit ? 255 : 0;
      out[idx] = newBit;
      const err = (oldVal - newVal) / 8.0;

      if (x + 1 < width) work[idx + 1] += err;
      if (x + 2 < width) work[idx + 2] += err;
      if (y + 1 < height) {
        if (x > 0) work[idx + width - 1] += err;
        work[idx + width] += err;
        if (x + 1 < width) work[idx + width + 1] += err;
      }
      if (y + 2 < height) {
        work[idx + width * 2] += err;
      }
    }
  }
  return out;
}

// 2-bit conversion: outputs Uint8Array of 800*480 values in {0 (black), 1 (dark gray), 2 (light gray), 3 (white)}
function convertTo2Bit(lum, width, height, { dither = 'atkinson-4gray' }) {
  const total = width * height;
  const out = new Uint8Array(total);
  const LEVELS = [0, 85, 170, 255];

  const quantize = (val) => {
    if (val < 52) return 0;
    if (val < 132) return 1;
    if (val < 212) return 2;
    return 3;
  };

  if (dither === 'quantize' || dither === 'none' || dither === 'threshold') {
    for (let i = 0; i < total; i++) {
      out[i] = quantize(lum[i]);
    }
    return out;
  }

  if (dither === 'bayer') {
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      const bRow = BAYER_4X4[y & 3];
      for (let x = 0; x < width; x++) {
        const bias = ((bRow[x & 3] + 0.5) / 16.0 - 0.5) * 64.0;
        out[rowOff + x] = quantize(lum[rowOff + x] + bias);
      }
    }
    return out;
  }

  const work = Float32Array.from(lum);

  if (dither === 'floyd-4gray' || dither === 'floyd-steinberg') {
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        const idx = rowOff + x;
        const oldVal = work[idx];
        const q = quantize(oldVal);
        out[idx] = q;
        const err = oldVal - LEVELS[q];
        if (x + 1 < width) work[idx + 1] += err * (7 / 16);
        if (y + 1 < height) {
          if (x > 0) work[idx + width - 1] += err * (3 / 16);
          work[idx + width] += err * (5 / 16);
          if (x + 1 < width) work[idx + width + 1] += err * (1 / 16);
        }
      }
    }
    return out;
  }

  // Default: Atkinson 4-gray (best balance of smooth shading and zero paper noise)
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const oldVal = work[idx];
      const q = quantize(oldVal);
      out[idx] = q;
      const err = (oldVal - LEVELS[q]) / 8.0;
      if (x + 1 < width) work[idx + 1] += err;
      if (x + 2 < width) work[idx + 2] += err;
      if (y + 1 < height) {
        if (x > 0) work[idx + width - 1] += err;
        work[idx + width] += err;
        if (x + 1 < width) work[idx + width + 1] += err;
      }
      if (y + 2 < height) {
        work[idx + width * 2] += err;
      }
    }
  }
  return out;
}

function pack1BitPayload(pixels, width, height) {
  const rowBytes = width / 8;
  const payload = Buffer.alloc(rowBytes * height);
  let outIdx = 0;
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let bx = 0; bx < rowBytes; bx++) {
      const x0 = rowOff + (bx << 3);
      const byte =
        ((pixels[x0 + 0] & 1) << 7) |
        ((pixels[x0 + 1] & 1) << 6) |
        ((pixels[x0 + 2] & 1) << 5) |
        ((pixels[x0 + 3] & 1) << 4) |
        ((pixels[x0 + 4] & 1) << 3) |
        ((pixels[x0 + 5] & 1) << 2) |
        ((pixels[x0 + 6] & 1) << 1) |
        (pixels[x0 + 7] & 1);
      payload[outIdx++] = byte;
    }
  }
  return payload;
}

// Hardware UC8179 EP75_800x480_4GRAY calibration (TRMNL OG, firmware v1.1.0):
// bb_epaper u8Colors_4gray maps 1->WB (lighter) and 2->BW (darker) on this panel,
// verified directly against a real TRMNL OG photo of family-polaroid-collage.
// Swapping 1<->2 here keeps 0=Black and 3=White exact and fixes solarized grays
// for ALL 2-bit plugins immediately over Wi-Fi without reflashing firmware!
const HW_4GRAY_LEVEL_MAP = [0, 2, 1, 3];

function pack2BitPayload(pixels, width, height) {
  const rowBytes = width / 4;
  const payload = Buffer.alloc(rowBytes * height);
  let outIdx = 0;
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let bx = 0; bx < rowBytes; bx++) {
      const x0 = rowOff + (bx << 2);
      const byte =
        (HW_4GRAY_LEVEL_MAP[pixels[x0 + 0] & 3] << 6) |
        (HW_4GRAY_LEVEL_MAP[pixels[x0 + 1] & 3] << 4) |
        (HW_4GRAY_LEVEL_MAP[pixels[x0 + 2] & 3] << 2) |
        HW_4GRAY_LEVEL_MAP[pixels[x0 + 3] & 3];
      payload[outIdx++] = byte;
    }
  }
  return payload;
}

function buildInkdBuffer(payload, { bpp, refreshHint = 0, flags = 0, frameId = 0 }) {
  const crc = computeCrc32(payload);
  const header = Buffer.alloc(INKD_HEADER_LEN);
  INKD_MAGIC.copy(header, 0);
  header.writeUInt8(INKD_VERSION, 4);
  header.writeUInt8(bpp, 5);
  header.writeUInt8(refreshHint, 6);
  header.writeUInt8(flags, 7);
  header.writeUInt16LE(DISPLAY_WIDTH, 8);
  header.writeUInt16LE(DISPLAY_HEIGHT, 10);
  header.writeUInt32LE(payload.length, 12);
  header.writeUInt32LE(crc, 16);
  header.writeUInt32LE(frameId >>> 0, 20);
  return {
    inkdBuffer: Buffer.concat([header, payload]),
    crc32: crc,
  };
}

/**
 * Convert a lossless 800x480 PNG screenshot buffer into:
 * - Lossless .inkd binary frame (with CRC32 and SHA-256 hash)
 * - Exact 1:1 e-paper preview PNG (shows true quantized/dithered pixels)
 * - Pixel distribution & ink coverage diagnostics
 */
export async function encodeScreenshotToEpaper(pngBuffer, options = {}) {
  const forceLegacyMode = options.forceMode === '1bit';
  const useAdaptive = !forceLegacyMode && options.adaptive !== false && fs.existsSync(ADAPTIVE_EXE_PATH);

  // Extract raw 800x480 8-bit grayscale luminance via sharp
  const rawGray = await sharp(pngBuffer)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .resize(DISPLAY_WIDTH, DISPLAY_HEIGHT, { fit: 'fill', kernel: 'nearest' })
    .grayscale()
    .raw()
    .toBuffer();

  // ---- AUTOMATIC C++17 CONTENT-ADAPTIVE PERCEPTUAL ENGINE ----
  if (useAdaptive) {
    // Scratch files belong to the ACTIVE profile's data dir, not always the primary profile
    const activeDataDir = getActiveDataDir();
    fs.mkdirSync(activeDataDir, { recursive: true });
    const tmpId = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const inGrayPath = path.join(activeDataDir, `_adapt_in_${tmpId}.raw`);
    const outLvlPath = path.join(activeDataDir, `_adapt_out_${tmpId}.raw`);

    try {
      fs.writeFileSync(inGrayPath, rawGray);
      const { stdout } = await execFileAsync(
        ADAPTIVE_EXE_PATH,
        [inGrayPath, outLvlPath, String(options.profileHint || 'auto')],
        { timeout: 10000, windowsHide: true }
      );
      const adaptive = JSON.parse(stdout.trim());
      const levels = new Uint8Array(fs.readFileSync(outLvlPath));
      const bpp = adaptive.bpp === 1 ? 1 : 2;

      let payload;
      let previewRaw;
      let stats;

      if (bpp === 1) {
        payload = pack1BitPayload(levels, DISPLAY_WIDTH, DISPLAY_HEIGHT);
        previewRaw = Buffer.alloc(DISPLAY_WIDTH * DISPLAY_HEIGHT * 3);
        let blackCount = 0;
        for (let i = 0; i < levels.length; i++) {
          const o = i * 3;
          if (levels[i] === 0) {
            blackCount++;
            previewRaw[o] = 20; previewRaw[o + 1] = 20; previewRaw[o + 2] = 20;
          } else {
            previewRaw[o] = 244; previewRaw[o + 1] = 243; previewRaw[o + 2] = 238;
          }
        }
        stats = {
          bpp: 1,
          dither: adaptive.algorithm,
          blackPct: Number(((blackCount / levels.length) * 100).toFixed(2)),
          whitePct: Number((((levels.length - blackCount) / levels.length) * 100).toFixed(2)),
          adaptive,
        };
      } else {
        payload = pack2BitPayload(levels, DISPLAY_WIDTH, DISPLAY_HEIGHT);
        // Measured realistic UC8179 4-level e-ink reflectance palette
        const PALETTE = [
          [18, 18, 18],     // 0: Black
          [96, 96, 94],     // 1: Dark Gray
          [174, 173, 169],  // 2: Light Gray
          [244, 243, 238],  // 3: Paper White
        ];
        const counts = [0, 0, 0, 0];
        previewRaw = Buffer.alloc(DISPLAY_WIDTH * DISPLAY_HEIGHT * 3);
        for (let i = 0; i < levels.length; i++) {
          const lv = levels[i] & 3;
          counts[lv]++;
          const rgb = PALETTE[lv];
          const o = i * 3;
          previewRaw[o] = rgb[0]; previewRaw[o + 1] = rgb[1]; previewRaw[o + 2] = rgb[2];
        }
        stats = {
          bpp: 2,
          dither: adaptive.algorithm,
          blackPct: Number(((counts[0] / levels.length) * 100).toFixed(2)),
          darkGrayPct: Number(((counts[1] / levels.length) * 100).toFixed(2)),
          lightGrayPct: Number(((counts[2] / levels.length) * 100).toFixed(2)),
          whitePct: Number(((counts[3] / levels.length) * 100).toFixed(2)),
          adaptive,
        };
      }

      const sha = crypto.createHash('sha256').update(Buffer.from([bpp])).update(payload).digest('hex');
      const frameId = parseInt(sha.slice(0, 8), 16) >>> 0;
      const { inkdBuffer, crc32 } = buildInkdBuffer(payload, {
        bpp,
        refreshHint: options.refreshHint || 0,
        flags: options.flags || 0,
        frameId,
      });

      const previewPng = await sharp(previewRaw, {
        raw: { width: DISPLAY_WIDTH, height: DISPLAY_HEIGHT, channels: 3 },
      })
        .png({ compressionLevel: 9 })
        .toBuffer();

      return { hash: sha, crc32, bpp, inkdBuffer, previewPng, stats };
    } catch (err) {
      console.error('[ADAPTIVE] C++17 engine fallback to JS:', err.message);
    } finally {
      try { if (fs.existsSync(inGrayPath)) fs.unlinkSync(inGrayPath); } catch {}
      try { if (fs.existsSync(outLvlPath)) fs.unlinkSync(outLvlPath); } catch {}
    }
  }

  // ---- FALLBACK JS ENCODER (only used for legacy fw 1.0.0 1-bit guard) ----
  const mode = options.forceMode === '1bit' ? '1bit' : (options.mode === '2bit' ? '2bit' : '1bit');
  const bpp = mode === '2bit' ? 2 : 1;
  const dither = options.dither || (mode === '2bit' ? 'atkinson-4gray' : 'atkinson');
  const contrast = typeof options.contrast === 'number' ? options.contrast : 1.05;
  const gamma = typeof options.gamma === 'number' ? options.gamma : 1.0;
  const threshold = typeof options.threshold === 'number' ? options.threshold : 148;
  const lum = applyToneCurve(rawGray, { contrast, gamma });

  let payload;
  let previewRaw;
  let stats;

  if (bpp === 1) {
    const pixels = convertTo1Bit(lum, DISPLAY_WIDTH, DISPLAY_HEIGHT, { dither, threshold });
    payload = pack1BitPayload(pixels, DISPLAY_WIDTH, DISPLAY_HEIGHT);

    // Build exact 1:1 e-ink preview (warm subtle paper tint #F4F3EE & deep charcoal ink #161616)
    previewRaw = Buffer.alloc(DISPLAY_WIDTH * DISPLAY_HEIGHT * 3);
    let blackCount = 0;
    for (let i = 0; i < pixels.length; i++) {
      const o = i * 3;
      if (pixels[i] === 0) {
        blackCount++;
        previewRaw[o] = 20;
        previewRaw[o + 1] = 20;
        previewRaw[o + 2] = 20;
      } else {
        previewRaw[o] = 244;
        previewRaw[o + 1] = 243;
        previewRaw[o + 2] = 238;
      }
    }
    stats = {
      bpp: 1,
      dither,
      blackPct: Number(((blackCount / pixels.length) * 100).toFixed(2)),
      whitePct: Number((((pixels.length - blackCount) / pixels.length) * 100).toFixed(2)),
    };
  } else {
    const pixels = convertTo2Bit(lum, DISPLAY_WIDTH, DISPLAY_HEIGHT, { dither });
    payload = pack2BitPayload(pixels, DISPLAY_WIDTH, DISPLAY_HEIGHT);

    // Realistic 4-level e-ink reflectance palette
    const PALETTE = [
      [20, 20, 20],     // 0: Black
      [102, 102, 99],   // 1: Dark Gray
      [178, 177, 172],  // 2: Light Gray
      [244, 243, 238],  // 3: Paper White
    ];
    const counts = [0, 0, 0, 0];
    previewRaw = Buffer.alloc(DISPLAY_WIDTH * DISPLAY_HEIGHT * 3);
    for (let i = 0; i < pixels.length; i++) {
      const lv = pixels[i];
      counts[lv]++;
      const rgb = PALETTE[lv];
      const o = i * 3;
      previewRaw[o] = rgb[0];
      previewRaw[o + 1] = rgb[1];
      previewRaw[o + 2] = rgb[2];
    }
    stats = {
      bpp: 2,
      dither,
      blackPct: Number(((counts[0] / pixels.length) * 100).toFixed(2)),
      darkGrayPct: Number(((counts[1] / pixels.length) * 100).toFixed(2)),
      lightGrayPct: Number(((counts[2] / pixels.length) * 100).toFixed(2)),
      whitePct: Number(((counts[3] / pixels.length) * 100).toFixed(2)),
    };
  }

  // Content hash over bpp + payload (identical visual output => identical hash => skip refresh!)
  const sha = crypto.createHash('sha256').update(Buffer.from([bpp])).update(payload).digest('hex');
  const frameId = parseInt(sha.slice(0, 8), 16) >>> 0;
  const { inkdBuffer, crc32 } = buildInkdBuffer(payload, {
    bpp,
    refreshHint: options.refreshHint || 0,
    flags: options.flags || 0,
    frameId,
  });

  const previewPng = await sharp(previewRaw, {
    raw: { width: DISPLAY_WIDTH, height: DISPLAY_HEIGHT, channels: 3 },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();

  return {
    hash: sha,
    crc32,
    bpp,
    inkdBuffer,
    previewPng,
    stats,
  };
}
