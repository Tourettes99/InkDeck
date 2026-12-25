import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { getActiveDataDir } from '../../server/src/config.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXE_PATH = path.join(__dirname, 'native', 'ferro_gen.exe');
const getCachePath = () => path.join(getActiveDataDir(), 'art-gallery-cache.json');
const getTensorTmpPath = () => path.join(getActiveDataDir(), 'art-gallery-current.rgba');

function readCache() {
  try {
    const cachePath = getCachePath();
    if (!fs.existsSync(cachePath)) return null;
    return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  } catch {
    return null;
  }
}

function writeCache(entry) {
  try {
    fs.mkdirSync(getActiveDataDir(), { recursive: true });
    fs.writeFileSync(getCachePath(), JSON.stringify(entry), 'utf8');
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
  const tensorTmpPath = getTensorTmpPath();
  if (
    cached &&
    cached.meta &&
    cached.seedArg === seedArg &&
    cached.familyArg === familyArg &&
    fs.existsSync(tensorTmpPath) &&
    Date.now() - Number(cached.createdAtMs || 0) < ttlMs
  ) {
    const tensorBuf = fs.readFileSync(tensorTmpPath);
    return {
      ...cached.meta,
      edition: cached.edition || 1,
      generatedAt: cached.generatedAt,
      tensorB64: tensorBuf.toString('base64'),
    };
  }

  if (!fs.existsSync(EXE_PATH)) {
    throw new Error(`Native C++17 art solver mangler: ${EXE_PATH}`);
  }

  const nextEdition = (Number(cached?.edition || 0) % 999) + 1;
  const effectiveSeed =
    seedArg ||
    crypto
      .createHash('sha256')
      .update(`ferro|${Date.now()}|${nextEdition}|${crypto.randomBytes(12).toString('hex')}`)
      .digest('hex')
      .slice(0, 16);

  fs.mkdirSync(getActiveDataDir(), { recursive: true });
  const { stdout } = await execFileAsync(EXE_PATH, [effectiveSeed, tensorTmpPath, familyArg], {
    timeout: 12000,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
  });

  const meta = JSON.parse(stdout.trim());
  const tensorBuf = fs.readFileSync(tensorTmpPath);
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
    tensorB64: tensorBuf.toString('base64'),
  };
}
