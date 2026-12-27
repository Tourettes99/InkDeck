let state = {
  type: 'all',
  q: '',
  onlyScreen: false,
  items: [],
  counts: { all: 0, plugins: 0, recipes: 0, pinned: 0 },
  modalItem: null,
};

const $ = (id) => document.getElementById(id);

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
  const pills = document.querySelectorAll('#typePills .pill-btn');
  const map = {
    all: `Alle (${state.counts.all})`,
    recipe: `Recipes (${state.counts.recipes})`,
    plugin: `Plugins (${state.counts.plugins})`,
    pinned: `Pinned ★ (${state.counts.pinned})`,
  };
  pills.forEach((b) => {
    if (map[b.dataset.type]) b.textContent = map[b.dataset.type];
  });
}

function renderBoard() {
  const board = $('pinBoard');
  if (!state.items.length) {
    board.innerHTML = `<div class="empty-box">${
      state.type === 'pinned'
        ? 'Du har ikke pinnet nogen idéer endnu. Klik "Pin" på et kort for at gemme det til din AI-agent.'
        : 'Ingen plugins eller recipes matcher din søgning.'
    }</div>`;
    return;
  }

  board.innerHTML = '';
  state.items.forEach((item, idx) => {
    const card = document.createElement('article');
    card.className = `pin-card${item.pinned ? ' pinned' : ''}${item.isScreenPreview ? '' : ' icon-card'}`;

    const badgeCls = item.type === 'recipe' ? 'pin-type-recipe' : 'pin-type-plugin';
    const mediaHtml = item.imageUrl
      ? `<button type="button" class="pin-media" data-open="${idx}" aria-label="Åbn ${item.title}">
           <img src="${item.imageUrl}" alt="${item.title}" loading="lazy" referrerpolicy="no-referrer"
                onerror="this.parentElement.classList.add('img-broken'); this.remove();" />
           <span class="pin-type-badge ${badgeCls}">${item.typeLabel}</span>
         </button>`
      : `<button type="button" class="pin-media img-broken" data-open="${idx}">
           <span class="pin-type-badge ${badgeCls}">${item.typeLabel}</span>
         </button>`;

    card.innerHTML = `
      ${mediaHtml}
      <div class="pin-body">
        <h3 class="pin-title">${item.title}</h3>
        ${item.description ? `<p class="pin-desc">${item.description}</p>` : ''}
        <div class="pin-byline mono">${item.author || item.typeLabel}</div>
        <div class="pin-actions">
          <button type="button" class="btn small${item.pinned ? ' pin-active' : ''}" data-pin="${idx}">
            ${item.pinned ? 'Pinned ★' : 'Pin ☆'}
          </button>
          <button type="button" class="btn small primary" data-prompt="${idx}">AI-prompt</button>
          <a class="btn small" href="${item.sourceUrl}" target="_blank" rel="noopener noreferrer" title="Åbn på TRMNL">↗</a>
        </div>
      </div>
    `;
    board.appendChild(card);
  });
}

async function loadInspiration() {
  const qs = new URLSearchParams({ type: state.type });
  if (state.q.trim()) qs.set('q', state.q.trim());
  if (state.onlyScreen) qs.set('onlyScreen', '1');

  try {
    const res = await fetch(`/api/inspiration?${qs.toString()}`);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Kunne ikke hente inspiration');

    state.items = data.items || [];
    updateCounts(data.counts);
    $('inspMeta').textContent = `${data.counts.recipes} recipes · ${data.counts.plugins} plugins · ${fmtFetched(data.fetchedAt)}`;

    const notice = $('inspNotice');
    if (data.notes?.pluginsNotice) {
      notice.hidden = false;
      notice.innerHTML = `<strong>Bemærk:</strong> ${data.notes.pluginsNotice} <span class="mono">API til AI-agenter: GET /api/inspiration/pinned</span>`;
    }
    renderBoard();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function refreshFeed(more = false) {
  const btn = more ? $('btnLoadMore') : $('btnRefreshFeed');
  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = more ? 'Henter flere...' : 'Opdaterer...';
  try {
    const res = await fetch('/api/inspiration/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ more, type: state.type }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Kunne ikke opdatere feed');
    showToast(`Hentede ${data.recipesCount} recipes & ${data.pluginsCount} plugins`);
    await loadInspiration();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = prev;
  }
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
    }
    renderBoard();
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
  $('pmMeta').textContent = `${item.typeLabel} · ${item.author || 'TRMNL'} · ${item.sourceUrl}`;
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
  searchTimer = setTimeout(loadInspiration, 160);
});

$('chkOnlyScreen').addEventListener('change', (e) => {
  state.onlyScreen = e.target.checked;
  loadInspiration();
});

document.addEventListener('click', (e) => {
  const pill = e.target.closest('#typePills .pill-btn');
  if (pill) {
    document.querySelectorAll('#typePills .pill-btn').forEach((b) => b.classList.remove('active'));
    pill.classList.add('active');
    state.type = pill.dataset.type;
    loadInspiration();
    return;
  }
  const openBtn = e.target.closest('[data-open]');
  if (openBtn) {
    const it = state.items[Number(openBtn.dataset.open)];
    if (it) openPinModal(it);
    return;
  }
  const pinBtn = e.target.closest('[data-pin]');
  if (pinBtn) {
    const it = state.items[Number(pinBtn.dataset.pin)];
    if (it) togglePin(it);
    return;
  }
  const prBtn = e.target.closest('[data-prompt]');
  if (prBtn) {
    const it = state.items[Number(prBtn.dataset.prompt)];
    if (it) copyAiPrompt(it);
  }
});

$('btnRefreshFeed').addEventListener('click', () => refreshFeed(false));
$('btnLoadMore').addEventListener('click', () => refreshFeed(true));
$('pmClose').addEventListener('click', closePinModal);
$('pinModal').addEventListener('click', (e) => { if (e.target === $('pinModal')) closePinModal(); });
$('pmPinBtn').addEventListener('click', () => { if (state.modalItem) togglePin(state.modalItem); });
$('pmPromptBtn').addEventListener('click', () => { if (state.modalItem) copyAiPrompt(state.modalItem); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('pinModal').hidden) closePinModal();
});

loadInspiration();

