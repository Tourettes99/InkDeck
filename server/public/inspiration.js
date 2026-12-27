// InkDeck 2.0 — 6 Vertical Auto-Flipping Live Tiles Inspiration Board
const TILE_COUNT = 6;
// Rotate each Live Tile automatically every 10 minutes (600,000 ms)
const TILE_INTERVALS_MS = [600000, 600000, 600000, 600000, 600000, 600000];

const state = {
  type: 'all',
  sort: 'newest',
  q: '',
  onlyScreen: false,
  items: [],
  counts: { all: 0, plugins: 0, recipes: 0, pinned: 0 },
  recipesPagesFetched: 0,
  pluginsPagesFetched: 0,
  catalogComplete: false,
  isRefreshing: false,
  paused: false,
  modalItem: null,
  decks: Array.from({ length: TILE_COUNT }, () => []),
  indices: Array(TILE_COUNT).fill(0),
  hovered: Array(TILE_COUNT).fill(false),
  timers: Array(TILE_COUNT).fill(null),
  autoPollTimer: null,
  autoExpandSentAt: 0,
};

const $ = (id) => document.getElementById(id);

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg, isError = false) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show${isError ? ' err' : ''}`;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.className = 'toast'; }, 2800);
}

function buildAiPrompt(item) {
  const kind = item.type === 'recipe' ? 'TRMNL Recipe' : 'TRMNL Plugin';
  const descLine = item.description ? `Beskrivelse: ${item.description}\n` : '';
  return (
    `Lav et nyt, originalt og 100% lokalt InkDeck e-paper plugin (800x480) inspireret af dette ${kind}:\n` +
    `Titel: ${item.title}\n` +
    descLine +
    `Reference: ${item.sourceUrl}\n\n` +
    `Krav:\n` +
    `- Følg MASTER_PROMPT.md (HTML/CSS/JS + evt. data.js / C++17 / GLSL hvis det løfter kvaliteten).\n` +
    `- Gør designet endnu skarpere, mere gennemført og e-papirsvenligt til InkDeck's automatiske C++17 1-bit/4-gray motor.\n` +
    `- Push direkte til serveren via server/cli.js push og vis et preview.`
  );
}

async function copyAiPrompt(item) {
  const prompt = buildAiPrompt(item);
  try {
    await navigator.clipboard.writeText(prompt);
    showToast(`Kopierede AI-prompt for "${item.title}"`);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = prompt;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(`Kopierede AI-prompt for "${item.title}"`);
  }
}

function fmtFetched(iso) {
  if (!iso) return 'Ikke hentet endnu';
  try {
    return new Date(iso).toLocaleString('da-DK', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function updateCounts(counts) {
  state.counts = counts || state.counts;
  const map = {
    all: `Alle (${state.counts.all})`,
    recipe: `Recipes (${state.counts.recipes})`,
    plugin: `Plugins (${state.counts.plugins})`,
    pinned: `Pinned ★ (${state.counts.pinned})`,
  };
  document.querySelectorAll('#typePills .pill-btn').forEach((b) => {
    if (map[b.dataset.type]) b.textContent = map[b.dataset.type];
  });
}

function updateLiveStatus() {
  const pill = $('liveStatusPill');
  if (!pill) return;
  if (state.isRefreshing || !state.catalogComplete) {
    pill.textContent = `↻ Indekserer katalog (S${state.recipesPagesFetched}/${state.pluginsPagesFetched} · ${state.counts.all})`;
    pill.className = 'live-status-pill loading';
  } else if (state.paused) {
    pill.textContent = '⏸ Sat på pause';
    pill.className = 'live-status-pill paused';
  } else {
    pill.textContent = `● Live · 10m · Komplet (${state.counts.all})`;
    pill.className = 'live-status-pill';
  }
}

function buildDecks(preserveVisible = false) {
  const prevIds = preserveVisible
    ? state.decks.map((deck, t) => deck[state.indices[t]]?.id || null)
    : Array(TILE_COUNT).fill(null);

  const nextDecks = Array.from({ length: TILE_COUNT }, () => []);
  state.items.forEach((item, idx) => {
    nextDecks[idx % TILE_COUNT].push(item);
  });
  state.decks = nextDecks;

  for (let t = 0; t < TILE_COUNT; t++) {
    const deck = state.decks[t];
    if (!deck.length) {
      state.indices[t] = 0;
    } else if (preserveVisible && prevIds[t]) {
      const kept = deck.findIndex((x) => x.id === prevIds[t]);
      state.indices[t] = kept >= 0 ? kept : state.indices[t] % deck.length;
    } else {
      state.indices[t] = 0;
    }
  }
}

function renderTileInner(tileEl, tileIdx, animate = false) {
  const deck = state.decks[tileIdx];
  const intervalMs = TILE_INTERVALS_MS[tileIdx % TILE_INTERVALS_MS.length];
  if (!deck || !deck.length) {
    tileEl.className = 'live-tile empty';
    tileEl.innerHTML = `<div class="lt-empty-msg">Ingen flere elementer i denne flise</div>`;
    return;
  }

  const pos = ((state.indices[tileIdx] % deck.length) + deck.length) % deck.length;
  state.indices[tileIdx] = pos;
  const item = deck[pos];
  const badgeCls = item.type === 'recipe' ? 'pin-type-recipe' : 'pin-type-plugin';
  const ageLabel = Number(item.pageNum || 1) <= 1 ? 'NY' : Number(item.pageNum || 1) <= 3 ? `S${item.pageNum}` : `ÆLDRE · S${item.pageNum}`;
  const isPausedNow = state.paused || state.hovered[tileIdx] || deck.length <= 1;

  tileEl.className = `live-tile${item.pinned ? ' pinned' : ''}${item.isScreenPreview ? '' : ' icon-tile'}${animate ? ' lt-flip' : ''}`;
  tileEl.dataset.tile = String(tileIdx);
  tileEl.dataset.itemId = item.id;

  const mediaHtml = item.imageUrl
    ? `<button type="button" class="lt-media" data-open-tile="${tileIdx}" aria-label="Åbn ${escHtml(item.title)}">
         <img src="${escHtml(item.imageUrl)}" alt="${escHtml(item.title)}" loading="eager" referrerpolicy="no-referrer"
              onerror="this.parentElement.classList.add('img-broken'); this.remove();" />
         <span class="pin-type-badge ${badgeCls}">${escHtml(item.typeLabel)}</span>
         <span class="lt-age-badge mono">${escHtml(ageLabel)}</span>
       </button>`
    : `<button type="button" class="lt-media img-broken" data-open-tile="${tileIdx}">
         <span class="pin-type-badge ${badgeCls}">${escHtml(item.typeLabel)}</span>
         <span class="lt-age-badge mono">${escHtml(ageLabel)}</span>
       </button>`;

  tileEl.innerHTML = `
    <div class="lt-progress-track">
      <div class="lt-progress-fill${isPausedNow ? ' paused' : ''}" style="animation-duration:${intervalMs}ms"></div>
    </div>
    ${mediaHtml}
    <div class="lt-body">
      <div class="lt-head-row">
        <span class="lt-byline mono">${escHtml(item.author || item.typeLabel)}</span>
        <div class="lt-pager mono">
          <button type="button" class="lt-step" data-step="${tileIdx}:-1" title="Forrige">&lsaquo;</button>
          <span>${pos + 1}/${deck.length}</span>
          <button type="button" class="lt-step" data-step="${tileIdx}:1" title="Næste">&rsaquo;</button>
        </div>
      </div>
      <h3 class="lt-title">${escHtml(item.title)}</h3>
      ${item.description ? `<p class="lt-desc">${escHtml(item.description)}</p>` : `<p class="lt-desc muted">Klik billedet for at se flere detaljer.</p>`}
      <div class="lt-actions">
        <button type="button" class="btn small${item.pinned ? ' pin-active' : ''}" data-pin-tile="${tileIdx}">
          ${item.pinned ? 'Pinned ★' : 'Pin ☆'}
        </button>
        <button type="button" class="btn small primary" data-prompt-tile="${tileIdx}">AI-prompt</button>
        <a class="btn small" href="${escHtml(item.sourceUrl)}" target="_blank" rel="noopener noreferrer" title="Åbn på TRMNL">↗</a>
      </div>
    </div>
  `;

  if (animate) {
    setTimeout(() => tileEl.classList.remove('lt-flip'), 360);
  }
}

function stopAllTimers() {
  for (let t = 0; t < TILE_COUNT; t++) {
    clearInterval(state.timers[t]);
    state.timers[t] = null;
  }
}

function startTileTimer(tileIdx) {
  clearInterval(state.timers[tileIdx]);
  const ms = TILE_INTERVALS_MS[tileIdx % TILE_INTERVALS_MS.length];
  state.timers[tileIdx] = setInterval(() => {
    if (state.paused || state.hovered[tileIdx]) return;
    if (document.hidden || !$('pinModal').hidden) return;
    const deck = state.decks[tileIdx];
    if (!deck || deck.length <= 1) return;
    stepTile(tileIdx, 1);
  }, ms);
}

function stepTile(tileIdx, delta) {
  const deck = state.decks[tileIdx];
  if (!deck || !deck.length) return;
  state.indices[tileIdx] = (state.indices[tileIdx] + delta + deck.length) % deck.length;
  const tileEl = $('pinBoard').querySelector(`[data-tile="${tileIdx}"]`);
  if (tileEl) {
    renderTileInner(tileEl, tileIdx, true);
  }
  startTileTimer(tileIdx);

  // If browsing near the end of any deck, silently pull older pages automatically!
  if (state.type !== 'pinned' && state.indices[tileIdx] >= deck.length - 3) {
    maybeAutoExpand();
  }
}

function renderBoard(preserveTimers = false) {
  const board = $('pinBoard');
  if (!state.items.length) {
    stopAllTimers();
    board.innerHTML = `<div class="empty-box">${
      state.type === 'pinned'
        ? 'Du har ikke pinnet nogen idéer endnu. Klik "Pin" på en live flise for at gemme den til din AI-agent.'
        : 'Ingen plugins eller recipes matcher din søgning.'
    }</div>`;
    return;
  }

  if (!preserveTimers || board.querySelectorAll('.live-tile').length !== TILE_COUNT) {
    board.innerHTML = '';
    for (let t = 0; t < TILE_COUNT; t++) {
      const el = document.createElement('article');
      el.dataset.tile = String(t);
      board.appendChild(el);
      renderTileInner(el, t, false);
      startTileTimer(t);
    }
  } else {
    for (let t = 0; t < TILE_COUNT; t++) {
      const el = board.querySelector(`[data-tile="${t}"]`);
      if (!el) continue;
      const deck = state.decks[t];
      const curItem = deck?.[state.indices[t]];
      if (curItem && el.dataset.itemId === curItem.id) {
        el.classList.toggle('pinned', Boolean(curItem.pinned));
        const pinBtn = el.querySelector(`[data-pin-tile="${t}"]`);
        if (pinBtn) {
          pinBtn.classList.toggle('pin-active', Boolean(curItem.pinned));
          pinBtn.textContent = curItem.pinned ? 'Pinned ★' : 'Pin ☆';
        }
        const counter = el.querySelector('.lt-pager span');
        if (counter) counter.textContent = `${state.indices[t] + 1}/${deck.length}`;
        const fill = el.querySelector('.lt-progress-fill');
        if (fill) fill.classList.toggle('paused', state.paused || state.hovered[t] || deck.length <= 1);
      } else {
        renderTileInner(el, t, false);
      }
    }
  }
}

function maybeAutoExpand() {
  if (state.type === 'pinned' || state.isRefreshing || state.catalogComplete) return;
  if (Date.now() - state.autoExpandSentAt < 12000) return;
  state.autoExpandSentAt = Date.now();
  loadInspiration({ autoMore: true, preserveVisible: true });
}

async function loadInspiration({ autoMore = false, preserveVisible = false } = {}) {
  const qs = new URLSearchParams({ type: state.type, sort: state.sort });
  if (state.q.trim()) qs.set('q', state.q.trim());
  if (state.onlyScreen) qs.set('onlyScreen', '1');
  if (autoMore) qs.set('autoMore', '1');

  try {
    const res = await fetch(`/api/inspiration?${qs.toString()}`);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Kunne ikke hente inspiration');

    const prevTotal = state.items.length;
    state.items = data.items || [];
    state.recipesPagesFetched = Number(data.recipesPagesFetched || 0);
    state.pluginsPagesFetched = Number(data.pluginsPagesFetched || 0);
    state.catalogComplete = Boolean(data.catalogComplete);
    state.isRefreshing = Boolean(data.isRefreshing);
    updateCounts(data.counts);
    updateLiveStatus();

    const sortLbl = state.sort === 'oldest' ? 'Gamle først' : 'Nyeste først';
    $('inspMeta').textContent = `${data.counts.recipes} recipes · ${data.counts.plugins} plugins · ${sortLbl} · ${fmtFetched(data.fetchedAt)}`;

    const notice = $('inspNotice');
    if (data.notes?.pluginsNotice) {
      notice.hidden = false;
      notice.innerHTML = `<strong>Bemærk:</strong> ${escHtml(data.notes.pluginsNotice)} <span class="mono">API til AI-agenter: GET /api/inspiration/pinned</span>`;
    }

    buildDecks(preserveVisible);
    renderBoard(preserveVisible);

    // While the full public catalog is still indexing in the background, update counts smoothly
    if (data.isRefreshing || !data.catalogComplete) {
      clearTimeout(state.autoPollTimer);
      state.autoPollTimer = setTimeout(() => {
        loadInspiration({ autoMore: false, preserveVisible: true });
      }, 6000);
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

async function togglePinByTile(tileIdx) {
  const item = state.decks[tileIdx]?.[state.indices[tileIdx]];
  if (!item) return;
  await togglePin(item);
}

async function togglePin(item) {
  try {
    const res = await fetch('/api/inspiration/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Kunne ikke gemme pin');
    item.pinned = data.pinned;
    state.counts.pinned = data.totalPinned;
    updateCounts(state.counts);
    showToast(data.pinned ? `Pinnet "${item.title}" til din AI-agent` : `Fjernede pin fra "${item.title}"`);
    if (state.type === 'pinned' && !data.pinned) {
      state.items = state.items.filter((i) => i.id !== item.id);
      buildDecks(false);
    }
    renderBoard(true);
    if (state.modalItem && state.modalItem.id === item.id) {
      $('pmPinBtn').textContent = data.pinned ? 'Pinned ★' : 'Pin ☆';
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

function openPinModal(item) {
  state.modalItem = item;
  $('pmTitle').textContent = item.title;
  $('pmMeta').textContent = `${item.typeLabel} · Side ${item.pageNum || 1} · ${item.author || 'TRMNL'} · ${item.sourceUrl}`;
  $('pmDesc').textContent = item.description || 'Ingen beskrivelse tilgængelig.';
  $('pmImg').src = item.imageUrl || '';
  $('pmSourceLink').href = item.sourceUrl || '#';
  $('pmPinBtn').textContent = item.pinned ? 'Pinned ★' : 'Pin ☆';
  $('pinModal').hidden = false;
}

function closePinModal() {
  $('pinModal').hidden = true;
  state.modalItem = null;
}

let searchTimer = null;
$('inpSearch').addEventListener('input', (e) => {
  state.q = e.target.value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadInspiration({ preserveVisible: false }), 160);
});

$('chkOnlyScreen').addEventListener('change', (e) => {
  state.onlyScreen = e.target.checked;
  loadInspiration({ preserveVisible: false });
});

$('btnToggleAutoPlay').addEventListener('click', () => {
  state.paused = !state.paused;
  $('btnToggleAutoPlay').textContent = state.paused ? '▶ Afspil' : '⏸ Pause';
  $('btnToggleAutoPlay').classList.toggle('primary', state.paused);
  updateLiveStatus();
  renderBoard(true);
});

// Hovering a single tile pauses ONLY that tile so the user can inspect or click freely
$('pinBoard').addEventListener('pointerover', (e) => {
  const tile = e.target.closest('.live-tile[data-tile]');
  if (!tile) return;
  const idx = Number(tile.dataset.tile);
  if (!state.hovered[idx]) {
    state.hovered[idx] = true;
    const fill = tile.querySelector('.lt-progress-fill');
    if (fill) fill.classList.add('paused');
  }
});
$('pinBoard').addEventListener('pointerout', (e) => {
  const tile = e.target.closest('.live-tile[data-tile]');
  if (!tile) return;
  if (tile.contains(e.relatedTarget)) return;
  const idx = Number(tile.dataset.tile);
  state.hovered[idx] = false;
  if (!state.paused) {
    const fill = tile.querySelector('.lt-progress-fill');
    if (fill) fill.classList.remove('paused');
  }
});

document.addEventListener('click', (e) => {
  const typePill = e.target.closest('#typePills .pill-btn');
  if (typePill) {
    document.querySelectorAll('#typePills .pill-btn').forEach((b) => b.classList.remove('active'));
    typePill.classList.add('active');
    state.type = typePill.dataset.type;
    loadInspiration({ preserveVisible: false });
    return;
  }
  const sortPill = e.target.closest('#sortPills .pill-btn');
  if (sortPill) {
    document.querySelectorAll('#sortPills .pill-btn').forEach((b) => b.classList.remove('active'));
    sortPill.classList.add('active');
    state.sort = sortPill.dataset.sort;
    loadInspiration({ autoMore: state.sort === 'oldest', preserveVisible: false });
    return;
  }
  const stepBtn = e.target.closest('[data-step]');
  if (stepBtn) {
    const [t, d] = stepBtn.dataset.step.split(':').map(Number);
    stepTile(t, d);
    return;
  }
  const openBtn = e.target.closest('[data-open-tile]');
  if (openBtn) {
    const t = Number(openBtn.dataset.openTile);
    const it = state.decks[t]?.[state.indices[t]];
    if (it) openPinModal(it);
    return;
  }
  const pinBtn = e.target.closest('[data-pin-tile]');
  if (pinBtn) {
    togglePinByTile(Number(pinBtn.dataset.pinTile));
    return;
  }
  const prBtn = e.target.closest('[data-prompt-tile]');
  if (prBtn) {
    const t = Number(prBtn.dataset.promptTile);
    const it = state.decks[t]?.[state.indices[t]];
    if (it) copyAiPrompt(it);
  }
});

$('pmClose').addEventListener('click', closePinModal);
$('pinModal').addEventListener('click', (e) => { if (e.target === $('pinModal')) closePinModal(); });
$('pmPinBtn').addEventListener('click', () => { if (state.modalItem) togglePin(state.modalItem); });
$('pmPromptBtn').addEventListener('click', () => { if (state.modalItem) copyAiPrompt(state.modalItem); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('pinModal').hidden) closePinModal();
});

// Initial load + gentle silent background auto-expand to pull older pages automatically
loadInspiration({ autoMore: true, preserveVisible: false });

// Automatically pull fresh Inspiration updates every 10 minutes without interrupting visible slides
setInterval(() => {
  if (!document.hidden && $('pinModal').hidden) {
    loadInspiration({ autoMore: false, preserveVisible: true });
  }
}, 10 * 60 * 1000);
