import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from '../../server/src/config.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXE_PATH = path.join(__dirname, 'native', 'manga_gen.exe');
const STATE_PATH = path.join(DATA_DIR, 'fox-manga-state.json');
const TONE_PATH = path.join(DATA_DIR, 'fox-manga-tone.rgba');

function localDateKey(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Copenhagen',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(date);
}

function readState() {
  try {
    if (!fs.existsSync(STATE_PATH)) return null;
    return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  } catch {
    return null;
  }
}

function writeState(st) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(st, null, 2), 'utf8');
}

async function generateCampaign(seedHex, campaignNumber) {
  const { stdout } = await execFileAsync(EXE_PATH, ['campaign', seedHex, String(campaignNumber)], {
    timeout: 8000,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
  });
  return JSON.parse(stdout.trim());
}

export default async function fetchData({ config }) {
  if (!fs.existsSync(EXE_PATH)) {
    throw new Error(`Native C++17 manga generator missing: ${EXE_PATH}`);
  }

  const todayKey = localDateKey();
  const customSeed = String(config?.seed || '').trim();
  const previewVal = String(config?.previewChapter || 'auto').trim();

  let st = readState();
  if (!st || !st.campaign || !Array.isArray(st.campaign.chapters) || (customSeed && st.customSeed !== customSeed)) {
    // Bootstrap Campaign #1
    const seedHex = customSeed || crypto.randomBytes(8).toString('hex');
    const campaign = await generateCampaign(seedHex, 1);
    st = {
      campaignNumber: 1,
      customSeed,
      lastDateKey: todayKey,
      chapterIndex: 0,
      campaign,
    };
    writeState(st);
  } else if (!customSeed && st.lastDateKey !== todayKey) {
    // Advance automatically every new calendar day!
    const total = st.campaign.chapters.length;
    if (st.chapterIndex + 1 < total) {
      st.chapterIndex += 1;
      st.lastDateKey = todayKey;
      writeState(st);
    } else {
      // Finale completed yesterday -> generate a BRAND-NEW medieval campaign sequence!
      const nextNum = Number(st.campaignNumber || 1) + 1;
      const freshSeed = crypto
        .createHash('sha256')
        .update(`fox-saga|${nextNum}|${todayKey}|${crypto.randomBytes(8).toString('hex')}`)
        .digest('hex')
        .slice(0, 16);
      const campaign = await generateCampaign(freshSeed, nextNum);
      st = {
        campaignNumber: nextNum,
        customSeed: '',
        lastDateKey: todayKey,
        chapterIndex: 0,
        campaign,
      };
      writeState(st);
    }
  }

  const totalCh = st.campaign.chapters.length;
  let activeIdx = Math.max(0, Math.min(totalCh - 1, Number(st.chapterIndex || 0)));
  const previewNum = parseInt(previewVal, 10);
  if (previewVal !== 'auto' && Number.isFinite(previewNum) && previewNum >= 1 && previewNum <= totalCh) {
    activeIdx = previewNum - 1;
  }

  const chapter = st.campaign.chapters[activeIdx];

  // Invoke C++17 procedural manga screentone, paper fiber & cloud atmospheric tensor!
  fs.mkdirSync(DATA_DIR, { recursive: true });
  await execFileAsync(
    EXE_PATH,
    ['tone', st.campaign.seed, String(activeIdx), String(chapter.mood || 0), TONE_PATH],
    { timeout: 8000, windowsHide: true }
  );
  const toneB64 = fs.readFileSync(TONE_PATH).toString('base64');

  return {
    todayKey,
    campaign: st.campaign,
    chapter,
    chapterIndex: activeIdx,
    isPreview: previewVal !== 'auto',
    toneWidth: 400,
    toneHeight: 240,
    toneB64,
  };
}
