import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getActiveDataDir } from '../../server/src/config.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXE_PATH = path.join(__dirname, 'native', 'hearth_gen.exe');
const getCachePath = () => path.join(getActiveDataDir(), 'hearth-shader-cache.json');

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
    const dataDir = getActiveDataDir();
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(getCachePath(), JSON.stringify(entry), 'utf8');
  } catch {
    // Non-fatal
  }
}

export default async function fetchData({ config }) {
  const seedArg = String(config?.seed || '').trim();
  const namesCsv = String(config?.names || 'David, Mor, Far, Mathias, Andreas').trim() || 'David, Mor, Far, Mathias, Andreas';
  const cacheMinutes = Math.max(5, Math.min(1440, Number(config?.cacheMinutes ?? 60)));
  const ttlMs = cacheMinutes * 60 * 1000;

  const cached = readCache();
  if (
    cached &&
    cached.payload &&
    cached.seedArg === seedArg &&
    cached.namesCsv === namesCsv &&
    Date.now() - Number(cached.createdAtMs || 0) < ttlMs
  ) {
    return cached.payload;
  }

  // Pass previous hour's stocking order to C++ so names are guaranteed to swap places every hour!
  const prevOrderCsv = Array.isArray(cached?.payload?.stockings)
    ? cached.payload.stockings.map((s) => s.name).join(',')
    : '';

  if (!fs.existsSync(EXE_PATH)) {
    throw new Error(`Native C++ fireplace generator mangler: ${EXE_PATH}`);
  }

  const { stdout } = await execFileAsync(EXE_PATH, [seedArg, namesCsv, prevOrderCsv], {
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
    namesCsv,
    payload,
  });

  return payload;
}
