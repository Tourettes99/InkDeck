import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getActiveDataDir } from '../../server/src/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.join(__dirname, 'assets');
const getStatePath = () => path.join(getActiveDataDir(), 'family-polaroid-state.json');

const CONFIG_KEY_BY_FILE = {
  'andreas.jpg': 'name_andreas',
  'asle.jpg': 'name_asle',
  'fætter (2).jpg': 'name_faetter_2',
  'fætter.jpg': 'name_faetter',
  'ida.jpg': 'name_ida',
  'kusine.jpg': 'name_kusine',
  'malou.jpg': 'name_malou',
  'mathias.jpg': 'name_mathias',
  'vilde.jpg': 'name_vilde',
};

function defaultLabelFromFilename(filename) {
  const stem = path.basename(filename, path.extname(filename)).trim();
  if (!stem) return 'Familie';
  return stem.charAt(0).toUpperCase() + stem.slice(1);
}

function localDateKey(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Copenhagen',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(date);
}

function shuffleArray(arr) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function readState() {
  try {
    const statePath = getStatePath();
    if (!fs.existsSync(statePath)) return null;
    return JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch {
    return null;
  }
}

function writeState(st) {
  const dataDir = getActiveDataDir();
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(getStatePath(), JSON.stringify(st, null, 2), 'utf8');
}

export default async function fetchData({ config }) {
  if (!fs.existsSync(ASSETS_DIR)) {
    throw new Error(`Familiebilleder mangler: ${ASSETS_DIR}`);
  }

  const files = fs
    .readdirSync(ASSETS_DIR)
    .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
    .sort((a, b) => a.localeCompare(b, 'da'));

  if (files.length === 0) {
    throw new Error('Ingen familiebilleder fundet i assets/');
  }

  const todayKey = localDateKey();
  let st = readState();

  // Initialize or repair persistent infinite shuffled deck!
  const deckValid =
    st &&
    Array.isArray(st.deck) &&
    st.deck.length === files.length &&
    files.every((f) => st.deck.includes(f));

  if (!deckValid) {
    st = {
      cycle: 1,
      deck: shuffleArray(files),
      index: 0,
      lastDateKey: todayKey,
      layoutSeed: crypto.randomBytes(4).toString('hex'),
    };
    writeState(st);
  } else if (st.lastDateKey !== todayKey) {
    // Advance exactly 1 step every new calendar day — reshuffle forever once every family member had their turn!
    const prevFile = st.deck[st.index];
    st.index += 1;
    if (st.index >= st.deck.length) {
      let nextDeck = shuffleArray(files);
      if (nextDeck.length > 1 && nextDeck[0] === prevFile) {
        [nextDeck[0], nextDeck[1]] = [nextDeck[1], nextDeck[0]];
      }
      st.deck = nextDeck;
      st.index = 0;
      st.cycle = Number(st.cycle || 1) + 1;
    }
    st.lastDateKey = todayKey;
    st.layoutSeed = crypto.randomBytes(4).toString('hex');
    writeState(st);
  }

  const previewFocus = String(config?.previewFocus || 'auto').trim();
  let featuredFile = st.deck[st.index] || files[0];
  if (previewFocus !== 'auto' && files.includes(previewFocus)) {
    featuredFile = previewFocus;
  }

  const photos = files.map((file) => {
    const ext = path.extname(file).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const fullPath = path.join(ASSETS_DIR, file);
    const b64 = fs.readFileSync(fullPath).toString('base64');
    const cfgKey = CONFIG_KEY_BY_FILE[file];
    const customName = cfgKey ? String(config?.[cfgKey] || '').trim() : '';
    const label = customName || defaultLabelFromFilename(file);
    return {
      file,
      label,
      isFeatured: file === featuredFile,
      dataUrl: `data:${mime};base64,${b64}`,
    };
  });

  const featuredObj = photos.find((p) => p.isFeatured) || photos[0];

  return {
    todayKey,
    cycle: st.cycle || 1,
    dayInCycle: (st.index || 0) + 1,
    totalPhotos: photos.length,
    layoutSeed: st.layoutSeed || '00000000',
    featuredFile: featuredObj.file,
    featuredLabel: featuredObj.label,
    photos,
  };
}
