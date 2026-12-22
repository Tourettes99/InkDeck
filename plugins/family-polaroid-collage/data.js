import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../../server/src/config.js';
import { photoUrl } from '../../server/src/photos.js';

const STATE_PATH = path.join(DATA_DIR, 'family-polaroid-state.json');

function defaultLabelFromFilename(filename) {
  const stem = path.basename(filename, path.extname(filename)).trim();
  if (!stem) return 'Family';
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

export default async function fetchData({ config }) {
  const files = Array.from({ length: 9 }, (_, i) => `photo${i + 1}.jpg`);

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

  const photos = files.map((file, i) => ({
    file,
    label: String(config?.[`name_${i + 1}`] || '').trim() || defaultLabelFromFilename(file),
    isFeatured: file === featuredFile,
    dataUrl: photoUrl(file, i + 1),
  }));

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
