let allPins = [];
let selectedIds = new Set();
let expandedIds = new Set();
let filterType = 'all';
let filterQ = '';

const $ = (id) => document.getElementById(id);

function showToast(msg, isError = false) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show${isError ? ' err' : ''}`;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.className = 'toast'; }, 2800);
}

async function copyText(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  showToast(msg);
}

function buildPromptForItems(items) {
  const blocks = items.map((it, i) => [
    `${i + 1}. ${it.title} (${it.typeLabel})`,
    it.description ? `   Beskrivelse: ${it.description}` : null,
    it.note ? `   Min note: ${it.note}` : null,
    `   Reference: ${it.sourceUrl}`,
  ].filter(Boolean).join('\n'));

  return (
    `Brug følgende gemte TRMNL-referencer til at foreslå/bygge et nyt, originalt 100% lokalt InkDeck plugin (800x480):\n\n` +
    `${blocks.join('\n\n')}\n\n` +
    `Følg MASTER_PROMPT.md (HTML/CSS/JS + evt. data.js / C++17 / GLSL), gør designet skarpt til vores automatiske C++17 e-papir motor, og push via server/cli.js push.`
  );
}

function filteredPins() {
  const q = filterQ.trim().toLowerCase();
  return allPins.filter((it) => {
    if (filterType !== 'all' && it.type !== filterType) return false;
    if (q) {
      const hay = `${it.title} ${it.description || ''} ${it.note || ''} ${it.author || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function updateSelectionButtons() {
  const n = selectedIds.size;
  $('btnCopySelectedPrompt').disabled = n === 0;
  $('btnCopySelectedPrompt').textContent = `Kopiér samlet AI-prompt (${n})`;
  $('btnToggleCompare').disabled = n < 2;
  $('btnToggleCompare').textContent = `Sammenlign valgte (${n})`;
  if (n < 2 && !$('compareCard').hidden) $('compareCard').hidden = true;
}

function renderCompare() {
  const items = allPins.filter((i) => selectedIds.has(i.id));
  if (items.length < 2) {
    $('compareCard').hidden = true;
    return;
  }
  $('compareCard').hidden = false;
  $('compareGrid').innerHTML = items.map((it) => `
    <div class="compare-col">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong>${it.title}</strong>
        <span class="mini-tag">${it.typeLabel}</span>
      </div>
      ${it.imageUrl ? `<img src="${it.imageUrl}" alt="${it.title}" referrerpolicy="no-referrer" />` : ''}
      <p class="pin-desc">${it.description || 'Ingen beskrivelse.'}</p>
      ${it.note ? `<div class="mini-tag" style="border-radius:8px;padding:6px 8px">Note: ${it.note}</div>` : ''}
      <a class="btn small" href="${it.sourceUrl}" target="_blank" rel="noopener noreferrer">Åbn på TRMNL ↗</a>
    </div>
  `).join('');
}

function renderList() {
  const wrap = $('savedList');
  const list = filteredPins();
  $('savedMeta').textContent = `${allPins.length} gemte pins`;
  updateSelectionButtons();

  if (!allPins.length) {
    wrap.innerHTML = `<div class="empty-box">Du har ingen gemte pins endnu. Gå til <strong>Inspiration</strong> i menuen og klik <em>Pin</em> på de plugins/recipes du vil sammenligne eller sende til din AI-agent.</div>`;
    return;
  }
  if (!list.length) {
    wrap.innerHTML = `<div class="empty-box">Ingen gemte pins matcher søgningen.</div>`;
    return;
  }

  wrap.innerHTML = '';
  for (const it of list) {
    const isOpen = expandedIds.has(it.id);
    const isSel = selectedIds.has(it.id);
    const row = document.createElement('article');
    row.className = `saved-row${isOpen ? ' expanded' : ''}`;
    row.innerHTML = `
      <div class="saved-row-head" data-expand="${it.id}">
        <input type="checkbox" data-check="${it.id}" ${isSel ? 'checked' : ''} aria-label="Vælg ${it.title}" />
        ${it.imageUrl ? `<img class="saved-thumb" src="${it.imageUrl}" alt="${it.title}" referrerpolicy="no-referrer" />` : `<span class="saved-thumb"></span>`}
        <div class="saved-head-main">
          <strong>${it.title}</strong>
          <small>${it.note ? `Note: ${it.note}` : (it.description || it.sourceUrl)}</small>
        </div>
        <span class="mini-tag saved-row-type">${it.typeLabel}</span>
        <span class="saved-chevron" aria-hidden="true">&#9662;</span>
      </div>
      ${isOpen ? `
        <div class="saved-row-body">
          <div>
            ${it.imageUrl ? `<img class="saved-body-img" src="${it.imageUrl}" alt="${it.title}" referrerpolicy="no-referrer" />` : ''}
          </div>
          <div style="display:flex;flex-direction:column;gap:8px">
            <div>
              <span class="mini-tag">${it.typeLabel}</span>
              <span class="mini-tag">${it.author || 'TRMNL'}</span>
              ${it.pinnedAt ? `<span class="mono muted-sm" style="margin-left:6px">Pinnet ${new Date(it.pinnedAt).toLocaleDateString('da-DK')}</span>` : ''}
            </div>
            <p style="margin:0;font-size:13.5px">${it.description || 'Ingen beskrivelse tilgængelig.'}</p>
            <label style="font-size:12px;font-weight:700;color:var(--muted)">
              Note til dig eller din AI-agent
              <textarea class="saved-note-input" data-note-input="${it.id}" placeholder="Fx: Kombinér dette layout med live Open-Meteo data og 4-gray shader...">${it.note || ''}</textarea>
            </label>
            <div class="btn-group">
              <button type="button" class="btn small primary" data-save-note="${it.id}">Gem note</button>
              <button type="button" class="btn small" data-prompt-one="${it.id}">Kopiér AI-prompt</button>
              <a class="btn small" href="${it.sourceUrl}" target="_blank" rel="noopener noreferrer">Åbn på TRMNL ↗</a>
              <button type="button" class="btn small danger" data-unpin="${it.id}">Fjern pin</button>
            </div>
          </div>
        </div>
      ` : ''}
    `;
    wrap.appendChild(row);
  }
}

async function loadSaved() {
  const res = await fetch('/api/inspiration/pinned');
  const data = await res.json();
  if (!data.ok) return;
  allPins = data.items || [];
  renderList();
}

document.addEventListener('click', async (e) => {
  const chk = e.target.closest('[data-check]');
  if (chk) {
    e.stopPropagation();
    if (chk.checked) selectedIds.add(chk.dataset.check);
    else selectedIds.delete(chk.dataset.check);
    updateSelectionButtons();
    return;
  }
  const pill = e.target.closest('#savedTypePills .pill-btn');
  if (pill) {
    document.querySelectorAll('#savedTypePills .pill-btn').forEach((b) => b.classList.remove('active'));
    pill.classList.add('active');
    filterType = pill.dataset.type;
    renderList();
    return;
  }
  const saveNoteBtn = e.target.closest('[data-save-note]');
  if (saveNoteBtn) {
    const id = saveNoteBtn.dataset.saveNote;
    const ta = document.querySelector(`[data-note-input="${CSS.escape(id)}"]`);
    const res = await fetch('/api/inspiration/pin', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, note: ta ? ta.value : '' }),
    });
    const d = await res.json();
    if (d.ok) {
      const target = allPins.find((p) => p.id === id);
      if (target) target.note = d.item.note;
      showToast('Note gemt!');
      renderList();
    } else showToast(d.error || 'Fejl', true);
    return;
  }
  const promptOneBtn = e.target.closest('[data-prompt-one]');
  if (promptOneBtn) {
    const it = allPins.find((p) => p.id === promptOneBtn.dataset.promptOne);
    if (it) copyText(buildPromptForItems([it]), `Kopierede AI-prompt for "${it.title}"`);
    return;
  }
  const unpinBtn = e.target.closest('[data-unpin]');
  if (unpinBtn) {
    const id = unpinBtn.dataset.unpin;
    const res = await fetch('/api/inspiration/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const d = await res.json();
    if (d.ok) {
      allPins = allPins.filter((p) => p.id !== id);
      selectedIds.delete(id);
      expandedIds.delete(id);
      renderList();
      renderCompare();
      showToast('Pin fjernet');
    }
    return;
  }
  const head = e.target.closest('[data-expand]');
  if (head) {
    const id = head.dataset.expand;
    if (expandedIds.has(id)) expandedIds.delete(id);
    else expandedIds.add(id);
    renderList();
  }
});

$('inpSavedSearch').addEventListener('input', (e) => {
  filterQ = e.target.value;
  renderList();
});
$('btnCopySelectedPrompt').addEventListener('click', () => {
  const items = allPins.filter((i) => selectedIds.has(i.id));
  if (items.length) copyText(buildPromptForItems(items), `Kopierede samlet AI-prompt (${items.length} pins)`);
});
$('btnToggleCompare').addEventListener('click', renderCompare);
$('btnCloseCompare').addEventListener('click', () => { $('compareCard').hidden = true; });

loadSaved();

