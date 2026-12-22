import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from '../../server/src/config.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXE_PATH = path.join(__dirname, 'native', 'stripe_gen.exe');
const CACHE_PATH = path.join(DATA_DIR, 'stripe-gallery-cache.json');
const SVG_TMP_PATH = path.join(DATA_DIR, 'stripe-gallery-current.svg');

function readCache() {
  try {
    if (!fs.existsSync(CACHE_PATH)) return null;
    return JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
  } catch {
    return null;
  }
}

function writeCache(entry) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CACHE_PATH, JSON.stringify(entry), 'utf8');
  } catch {
    // Non-fatal
  }
}

export default async function fetchData({ config }) {
  const seedArg = String(config?.seed || '').trim();
  const familyArg = String(config?.family || 'random').trim() || 'random';
  const cacheMinutes = Math.max(5, Math.min(1440, Number(config?.cacheMinutes ?? 60)));
  const ttlMs = cacheMinutes * 60 * 1000;

  const cached = readCache();
  if (
    cached &&
    cached.meta &&
    cached.seedArg === seedArg &&
    cached.familyArg === familyArg &&
    fs.existsSync(SVG_TMP_PATH) &&
    Date.now() - Number(cached.createdAtMs || 0) < ttlMs
  ) {
    const svgBuf = fs.readFileSync(SVG_TMP_PATH);
    return {
      ...cached.meta,
      edition: cached.edition || 1,
      generatedAt: cached.generatedAt,
      svgB64: svgBuf.toString('base64'),
    };
  }

  if (!fs.existsSync(EXE_PATH)) {
    throw new Error(`Native C++17 stripe generator missing: ${EXE_PATH}`);
  }

  const nextEdition = (Number(cached?.edition || 0) % 999) + 1;
  const effectiveSeed =
    seedArg ||
    crypto
      .createHash('sha256')
      .update(`stripe|${Date.now()}|${nextEdition}|${crypto.randomBytes(12).toString('hex')}`)
      .digest('hex')
      .slice(0, 16);

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const { stdout } = await execFileAsync(EXE_PATH, [effectiveSeed, SVG_TMP_PATH, familyArg], {
    timeout: 10000,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
  });

  const meta = JSON.parse(stdout.trim());
  const svgBuf = fs.readFileSync(SVG_TMP_PATH);
  const generatedAt = new Date().toISOString();

  writeCache({
    createdAtMs: Date.now(),
    seedArg,
    familyArg,
    edition: nextEdition,
    generatedAt,
    meta,
  });

  return {
    ...meta,
    edition: nextEdition,
    generatedAt,
    svgB64: svgBuf.toString('base64'),
  };
}
