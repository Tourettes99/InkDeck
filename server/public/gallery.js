let allItems = [];
let filteredItems = [];
let currentMode = 'all';
let currentPlaylist = '';
let currentSearch = '';
let lightboxIndex = -1;

const $ = (id) => document.getElementById(id);

function showToast(msg, isError = false) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show${isError ? ' err' : ''}`;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.className = 'toast'; }, 2800);
}

function fmtSize(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function fmtDate(iso) {
  if (!iso) return 'Aldrig';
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

function profileBadge(item) {
  const prof = item.stats?.adaptive?.profile;
  const map = {
    TEXT_QR_UI: '1-bit tekst',
    MANGA_INK: '1-bit manga',
    HYBRID_UI_MEDIA: '4-gray hybrid',
    GRAPHIC_VECTOR: '4-gray vektor',
    GENERATIVE_SHADER: '4-gray shader',
    PHOTO_PORTRAIT: '4-gray foto',
  };
  return map[prof] || `${item.bpp}-bit`;
}

function applyFilters() {
  const q = currentSearch.trim().toLowerCase();
  filteredItems = allItems.filter((item) => {
    if (currentMode !== 'all' && String(item.bpp) !== currentMode) return false;
    if (currentPlaylist && !(item.playlists || []).some((p) => p.id === currentPlaylist)) return false;
    if (q) {
      const hay = `${item.name} ${item.id} ${item.description}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  renderGrid();
}

function renderGrid() {
  const grid = $('galleryGrid');
  if (!filteredItems.length) {
    grid.innerHTML = `<div class="empty-box">Ingen plugins matcher filteret.</div>`;
    return;
  }
  grid.innerHTML = '';

  filteredItems.forEach((item, idx) => {
    const card = document.createElement('article');
    card.className = `gallery-card${item.isOnScreen ? ' onscreen' : ''}`;

    const plTags = (item.playlists || [])
      .map((pl) => `<span class="mini-tag">${pl.name}</span>`)
      .join('');

    const statusTag = item.isOnScreen
      ? `<span class="plugin-pill onscreen">PÅ SKÆRM</span>`
      : item.isActive
        ? `<span class="plugin-pill queued">AKTIV</span>`
        : '';

    const imgHtml = item.galleryUrl
      ? `<img src="${item.galleryUrl}" alt="${item.name}" loading="lazy" width="800" height="480" />`
      : `<div class="gallery-placeholder">Ikke rendret endnu</div>`;

    card.innerHTML = `
      <button type="button" class="gallery-thumb" data-open="${idx}" aria-label="Åbn ${item.name}">
        ${imgHtml}
        <span class="gallery-hover-hint">Klik for 1:1 visning</span>
      </button>
      <div class="gallery-card-body">
        <div class="gallery-card-top">
          <h3>${item.name}</h3>
          <div class="plugin-badges">
            ${statusTag}
            <span class="plugin-pill">${profileBadge(item)}</span>
          </div>
        </div>
        <div class="gallery-meta-row mono">
          <span>${fmtDate(item.updatedAt)}</span>
          <span>${fmtSize(item.byteSize)}</span>
        </div>
        ${plTags ? `<div class="gallery-tags">${plTags}</div>` : ''}
        <div class="gallery-actions">
          <button type="button" class="btn small" data-rerender="${item.id}">Erstat PNG</button>
          <button type="button" class="btn small" data-peek="${item.id}">1 min</button>
          <button type="button" class="btn small primary" data-activate="${item.id}">Vis nu</button>
        </div>
      </div>
    `;
    grid.appendChild(card);
  });
}

async function loadGallery() {
  try {
    const res = await fetch('/api/gallery');
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Kunne ikke hente galleri');

    allItems = data.items || [];
    $('galleryMeta').textContent = `${data.savedCount}/${data.totalPlugins} PNG'er · ${fmtSize(data.totalBytes)}`;

    $('galleryStatsBar').innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">Gemte PNG'er</span>
        <strong class="kpi-val">${data.savedCount} / ${data.totalPlugins}</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Samlet størrelse</span>
        <strong class="kpi-val">${fmtSize(data.totalBytes)}</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">4-Gray (2-bit)</span>
        <strong class="kpi-val">${allItems.filter((i) => i.bpp === 2).length}</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Sort/hvid (1-bit)</span>
        <strong class="kpi-val">${allItems.filter((i) => i.bpp === 1).length}</strong>
      </div>
    `;

    const sel = $('selPlaylistFilter');
    const prevVal = sel.value;
    sel.innerHTML = `<option value="">Alle playlister</option>` +
      (data.playlists || []).map((pl) => `<option value="${pl.id}">${pl.name}</option>`).join('');
    sel.value = prevVal;

    applyFilters();
  } catch (err) {
    showToast(err.message, true);
  }
}

function openLightbox(idx) {
  if (idx < 0 || idx >= filteredItems.length) return;
  lightboxIndex = idx;
  const item = filteredItems[idx];
  const rawToggle = $('lbRawToggle');
  rawToggle.checked = false;
  rawToggle.disabled = !item.rawUrl;

  $('lbTitle').textContent = item.name;
  $('lbDesc').textContent = item.description || item.id;
  $('lbMeta').textContent = `${item.id} · ${profileBadge(item)} · ${fmtDate(item.updatedAt)} · ${fmtSize(item.byteSize)}`;
  $('lbImg').src = item.galleryUrl || '';
  $('lbDownload').href = item.galleryUrl || '#';
  $('lbDownload').setAttribute('download', `${item.id}.png`);
  $('lightbox').hidden = false;
}

function closeLightbox() {
  $('lightbox').hidden = true;
  lightboxIndex = -1;
}

async function rerenderPlugin(id, btn) {
  const prev = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Renderer...'; }
  try {
    const res = await fetch(`/api/plugins/${encodeURIComponent(id)}/render`, { method: 'POST' });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Render fejlede');
    showToast(`Opdaterede PNG for "${id}"`);
    await loadGallery();
    if (lightboxIndex >= 0) {
      const newIdx = filteredItems.findIndex((i) => i.id === id);
      if (newIdx >= 0) openLightbox(newIdx);
    }
  } catch (err) {
    showToast(err.message, true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = prev; }
  }
}

async function activatePlugin(id) {
  try {
    const res = await fetch(`/api/plugins/${encodeURIComponent(id)}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshMode: 'full', render: true }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Kunne ikke aktivere');
    showToast(`Sat "${id}" i kø til TRMNL OG`);
    await loadGallery();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function peekPlugin(id) {
  try {
    const res = await fetch(`/api/plugins/${encodeURIComponent(id)}/peek`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationSeconds: 60, stepSeconds: 20, render: true }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Kunne ikke starte hurtig visning');
    showToast(`1 min hurtig visning klar for "${id}" — tryk kort bag på TRMNL`);
  } catch (err) {
    showToast(err.message, true);
  }
}

document.addEventListener('click', async (e) => {
  const openBtn = e.target.closest('[data-open]');
  if (openBtn) {
    openLightbox(Number(openBtn.dataset.open));
    return;
  }
  const rrBtn = e.target.closest('[data-rerender]');
  if (rrBtn) {
    await rerenderPlugin(rrBtn.dataset.rerender, rrBtn);
    return;
  }
  const peekBtn = e.target.closest('[data-peek]');
  if (peekBtn) {
    await peekPlugin(peekBtn.dataset.peek);
    return;
  }
  const actBtn = e.target.closest('[data-activate]');
  if (actBtn) {
    await activatePlugin(actBtn.dataset.activate);
    return;
  }
  const pill = e.target.closest('#modePills .pill-btn');
  if (pill) {
    document.querySelectorAll('#modePills .pill-btn').forEach((b) => b.classList.remove('active'));
    pill.classList.add('active');
    currentMode = pill.dataset.mode;
    applyFilters();
  }
});

$('inpSearch').addEventListener('input', (e) => {
  currentSearch = e.target.value;
  applyFilters();
});

$('selPlaylistFilter').addEventListener('change', (e) => {
  currentPlaylist = e.target.value;
  applyFilters();
});

$('btnSyncAll').addEventListener('click', async () => {
  const btn = $('btnSyncAll');
  btn.disabled = true;
  btn.textContent = 'Re-renderer alle...';
  try {
    const res = await fetch('/api/gallery/sync?all=1', { method: 'POST' });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Sync fejlede');
    showToast(`Erstattede ${data.totalUpdated} gemte PNG'er i data/gallery/`);
    await loadGallery();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "Opdatér alle PNG'er";
  }
});

$('lbClose').addEventListener('click', closeLightbox);
$('lightbox').addEventListener('click', (e) => { if (e.target === $('lightbox')) closeLightbox(); });
$('lbPrev').addEventListener('click', () => openLightbox((lightboxIndex - 1 + filteredItems.length) % filteredItems.length));
$('lbNext').addEventListener('click', () => openLightbox((lightboxIndex + 1) % filteredItems.length));
$('lbRawToggle').addEventListener('change', (e) => {
  const item = filteredItems[lightboxIndex];
  if (!item) return;
  $('lbImg').src = e.target.checked && item.rawUrl ? item.rawUrl : (item.galleryUrl || '');
});
$('lbRerender').addEventListener('click', () => {
  const item = filteredItems[lightboxIndex];
  if (item) rerenderPlugin(item.id, $('lbRerender'));
});
$('lbPeek').addEventListener('click', () => {
  const item = filteredItems[lightboxIndex];
  if (item) peekPlugin(item.id);
});
$('lbActivate').addEventListener('click', () => {
  const item = filteredItems[lightboxIndex];
  if (item) activatePlugin(item.id);
});

document.addEventListener('keydown', (e) => {
  if ($('lightbox').hidden) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft') openLightbox((lightboxIndex - 1 + filteredItems.length) % filteredItems.length);
  if (e.key === 'ArrowRight') openLightbox((lightboxIndex + 1) % filteredItems.length);
});

loadGallery();
