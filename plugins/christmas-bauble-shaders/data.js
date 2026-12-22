import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from '../../server/src/config.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXE_PATH = path.join(__dirname, 'native', 'bauble_gen.exe');
const CACHE_PATH = path.join(DATA_DIR, 'bauble-shader-cache.json');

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
    // Non-fatal if cache cannot be written
  }
}

export default async function fetchData({ config }) {
  const seedArg = String(config?.seed || '').trim();
  const styleBias = String(config?.styleBias || 'random').trim() || 'random';
  const cacheMinutes = Math.max(5, Math.min(1440, Number(config?.cacheMinutes ?? 60)));
  const ttlMs = cacheMinutes * 60 * 1000;

  // Reuse the same generated shader pair for the entire hour (unless seed/styleBias changed or TTL expired)
  const cached = readCache();
  if (
    cached &&
    cached.payload &&
    cached.seedArg === seedArg &&
    cached.styleBias === styleBias &&
    Date.now() - Number(cached.createdAtMs || 0) < ttlMs
  ) {
    return cached.payload;
  }

  if (!fs.existsSync(EXE_PATH)) {
    throw new Error(`Native C++ generator missing: ${EXE_PATH}`);
  }

  const { stdout } = await execFileAsync(EXE_PATH, [seedArg, styleBias], {
    timeout: 8000,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
  });

  const payload = {
    ...JSON.parse(stdout.trim()),
    generatedAt: new Date().toISOString(),
  };

  writeCache({
    createdAtMs: Date.now(),
    seedArg,
    styleBias,
    payload,
  });

  return payload;
}
