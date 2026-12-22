// Compare encoders on identical input without changing the Studio cache or device queue.
import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { DATA_DIR } from '../server/src/config.js';
import { computeCrc32, encodeScreenshotToEpaper } from '../server/src/renderer/epaperEncoder.js';

const input = process.argv[2];
if (!input) {
  console.error('Usage: node scripts/compare-frames.mjs <raw.png>');
  process.exit(1);
}
const png = await readFile(input);
await mkdir(DATA_DIR, { recursive: true });
const out = await mkdtemp(path.join(DATA_DIR, 'comparison-'));
const cases = {
  auto: {},
  threshold: { adaptive: false, mode: '1bit', dither: 'threshold', contrast: 1 },
  quantize: { adaptive: false, mode: '2bit', dither: 'quantize', contrast: 1 },
  atkinson: { adaptive: false, mode: '2bit', dither: 'atkinson-4gray', contrast: 1 },
};
const results = {};
for (const [name, options] of Object.entries(cases)) {
  const { inkdBuffer, previewPng, stats, hash, bpp } = await encodeScreenshotToEpaper(png, options);
  assert.equal(inkdBuffer.toString('ascii', 0, 4), 'INKD');
  assert.equal(inkdBuffer[5], bpp);
  assert.equal(inkdBuffer.length, 24 + 48000 * bpp);
  assert.equal(inkdBuffer.readUInt32LE(12), inkdBuffer.length - 24);
  assert.equal(inkdBuffer.readUInt32LE(16), computeCrc32(inkdBuffer.subarray(24)));
  await writeFile(path.join(out, name + '.png'), previewPng);
  results[name] = { ...stats, bytes: inkdBuffer.length, hash, options };
}
await writeFile(path.join(out, 'report.json'), JSON.stringify(results, null, 2) + '\n');
console.table(Object.entries(results).map(([name, r]) => ({
  name, encoder: r.adaptive?.profile ?? 'JavaScript', bpp: r.bpp, bytes: r.bytes,
  black: r.blackPct, dark: r.darkGrayPct ?? 0, light: r.lightGrayPct ?? 0, white: r.whitePct,
})));
if (!results.auto.adaptive) console.warn('Auto used the JavaScript default. Check the native build and server logs.');
console.log('Previews and report saved in', out);
