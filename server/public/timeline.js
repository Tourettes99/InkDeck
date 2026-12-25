const MONTH_NAMES = [
  'Januar', 'Februar', 'Marts', 'April', 'Maj', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'December',
];

const ACTION_LABELS = {
  timer: 'Timer',
  next: 'Knap (næste)',
  clean: 'Anti-burn-in',
  peek: 'Hurtig visning',
  boot: 'Opstart',
};

const state = {
  year: new Date().getFullYear(),
  month: '',
  date: '',
  pluginId: '',
  offset: 0,
  limit: 80,
  lastReport: null,
};

const $ = (id) => document.getElementById(id);

function fmtDateHeading(dateStr) {
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('da-DK', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

function fmtTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function heatLevel(count, maxCount) {
  if (!count || count <= 0) return 0;
  if (maxCount <= 1) return 4;
  const r = count / maxCount;
  if (r <= 0.25) return 1;
  if (r <= 0.5) return 2;
  if (r <= 0.75) return 3;
  return 4;
}

function renderReport(report, append = false) {
  state.lastReport = report;
  const s = report.summary || {};

  $('heroYearTitle').textContent = `Dit år med InkDeck · ${report.year}`;
  $('timelineMeta').textContent = `${s.totalShown || 0} visninger · ${s.activeDays || 0} aktive dage`;

  const selYear = $('selYear');
  selYear.innerHTML = (report.availableYears || [report.year])
    .map((y) => `<option value="${y}"${y === report.year ? ' selected' : ''}>${y}</option>`)
    .join('');

  $('timelineKpis').innerHTML = `
    <div class="kpi-card">
      <span class="kpi-label">Visninger i ${report.year}</span>
      <strong class="kpi-val">${s.totalShown}</strong>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Aktive dage</span>
      <strong class="kpi-val">${s.activeDays}</strong>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Længste streak</span>
      <strong class="kpi-val">${s.longestStreak} ${s.longestStreak === 1 ? 'dag' : 'dage'}</strong>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Unikke plugins</span>
      <strong class="kpi-val">${s.uniquePlugins}</strong>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Travleste time</span>
      <strong class="kpi-val">${s.mostActiveHour ? `kl. ${String(s.mostActiveHour.hour).padStart(2, '0')}` : '—'}</strong>
    </div>
  `;

  // Wrapped-style top plugin spotlight
  const hl = $('topHighlightCard');
  if (s.topPlugin) {
    hl.hidden = false;
    const thumb = s.topPlugin.galleryUrl
      ? `<img class="hl-thumb" src="${s.topPlugin.galleryUrl}" alt="${s.topPlugin.name}" width="800" height="480" />`
      : '';
    hl.innerHTML = `
      ${thumb}
      <div class="hl-body">
        <span class="plugin-pill onscreen">MEST VIST I ${report.year}</span>
        <h3>${s.topPlugin.name}</h3>
        <p>
          Vist <strong>${s.topPlugin.count}</strong> gange
          (<strong>${s.topPlugin.sharePct}%</strong> af alle årets skærmopdateringer).
          ${s.topMonth ? `Travleste måned var <strong>${s.topMonth.name}</strong> med ${s.topMonth.count} visninger.` : ''}
          ${report.unchangedChecks ? ` Derudover sprang enheden <strong>${report.unchangedChecks}</strong> uændrede tjek over for at spare strøm.` : ''}
        </p>
      </div>
    `;
  } else {
    hl.hidden = true;
  }

  // Year 365-day heatmap (aligned Mon-Sun columns)
  const hm = $('yearHeatmap');
  const maxDay = Math.max(1, ...(report.heatmap || []).map((d) => d.count));
  const firstWeekdayMon0 = report.heatmap?.length ? (report.heatmap[0].weekday + 6) % 7 : 0;
  const cells = [];
  for (let p = 0; p < firstWeekdayMon0; p++) {
    cells.push(`<span class="hm-cell hm-pad" aria-hidden="true"></span>`);
  }
  for (const d of report.heatmap || []) {
    const lvl = heatLevel(d.count, maxDay);
    const active = state.date === d.date ? ' selected' : '';
    const title = d.count > 0
      ? `${d.date}: ${d.count} visning(er) · Mest: ${d.topPluginName || d.topPluginId}`
      : `${d.date}: Ingen registrerede visninger`;
    cells.push(
      `<button type="button" class="hm-cell hm-lvl-${lvl}${active}" data-date="${d.date}" title="${title}" data-tip="${title}"></button>`
    );
  }
  hm.innerHTML = cells.join('');

  // Monthly bar chart
  const maxM = Math.max(1, ...(report.months || []).map((m) => m.count));
  $('monthBars').innerHTML = (report.months || [])
    .map((m) => {
      const pct = m.count > 0 ? Math.max(8, Math.round((m.count / maxM) * 100)) : 2;
      const sel = String(state.month) === String(m.month) ? ' selected' : '';
      return `
        <button type="button" class="month-bar-btn${sel}" data-month="${m.month}" title="${m.name}: ${m.count} visninger${m.topPluginName ? ` · Top: ${m.topPluginName}` : ''}">
          <span class="mb-val mono">${m.count || ''}</span>
          <span class="mb-track"><span class="mb-fill${m.count === 0 ? ' zero' : ''}" style="height:${pct}%"></span></span>
          <span class="mb-lbl">${m.label}</span>
        </button>
      `;
    })
    .join('');

  // Top plugins leaderboard
  $('topCountLabel').textContent = `${report.topPlugins.length} plugins`;
  const tpWrap = $('topPluginsList');
  if (!report.topPlugins.length) {
    tpWrap.innerHTML = `<div class="empty-inline">Ingen visninger registreret for ${report.year} endnu.</div>`;
  } else {
    tpWrap.innerHTML = report.topPlugins.slice(0, 8).map((p, i) => `
      <button type="button" class="top-plugin-row${state.pluginId === p.id ? ' selected' : ''}" data-plugin="${p.id}">
        <span class="tp-rank mono">#${i + 1}</span>
        ${p.galleryUrl ? `<img class="tp-thumb" src="${p.galleryUrl}" alt="${p.name}" />` : `<span class="tp-thumb placeholder"></span>`}
        <span class="tp-info">
          <span class="tp-name">${p.name}</span>
          <span class="tp-bar"><span class="tp-bar-fill" style="width:${Math.max(4, p.sharePct)}%"></span></span>
        </span>
        <span class="tp-count mono">${p.count} (${p.sharePct}%)</span>
      </button>
    `).join('');
  }

  // Filter dropdowns
  const mSel = $('selMonthFilter');
  mSel.innerHTML = `<option value="">Alle måneder</option>` +
    MONTH_NAMES.map((nm, i) => `<option value="${i + 1}"${String(state.month) === String(i + 1) ? ' selected' : ''}>${nm}</option>`).join('');

  const pSel = $('selPluginFilter');
  pSel.innerHTML = `<option value="">Alle plugins</option>` +
    (report.allPlugins || []).map((p) => `<option value="${p.id}"${state.pluginId === p.id ? ' selected' : ''}>${p.name}</option>`).join('');

  const hasFilter = Boolean(state.month || state.date || state.pluginId);
  $('btnResetFilters').hidden = !hasFilter;
  $('feedCountLabel').textContent = state.date
    ? `Filtreret på ${state.date} · ${report.filteredTotal} visninger`
    : `${report.filteredTotal} registrerede visninger`;

  // Chronological grouped feed
  const feed = $('timelineFeed');
  if (!append) feed.innerHTML = '';

  if (!report.entries.length && !append) {
    feed.innerHTML = `<div class="empty-box">Ingen visninger matcher filteret for ${report.year}. Så snart din TRMNL OG synkroniserer, dukker hver visning op her automatisk.</div>`;
  } else {
    const groups = new Map();
    for (const e of report.entries) {
      if (!groups.has(e.date)) groups.set(e.date, []);
      groups.get(e.date).push(e);
    }
    for (const [dateKey, list] of groups.entries()) {
      let groupEl = feed.querySelector(`[data-day-group="${dateKey}"]`);
      if (!groupEl) {
        groupEl = document.createElement('div');
        groupEl.className = 'tl-day-group';
        groupEl.dataset.dayGroup = dateKey;
        groupEl.innerHTML = `<div class="tl-day-heading">${fmtDateHeading(dateKey)}</div><div class="tl-day-items"></div>`;
        feed.appendChild(groupEl);
      }
      const itemsWrap = groupEl.querySelector('.tl-day-items');
      for (const e of list) {
        const row = document.createElement('div');
        row.className = 'tl-item';
        const thumb = e.galleryUrl
          ? `<img class="tl-thumb" src="${e.galleryUrl}" alt="${e.pluginName}" loading="lazy" />`
          : `<div class="tl-thumb placeholder"></div>`;
        const actionTxt = ACTION_LABELS[e.action] || e.action || 'Visning';
        row.innerHTML = `
          <span class="tl-time mono">${fmtTime(e.ts)}</span>
          ${thumb}
          <div class="tl-meta">
            <strong>${e.pluginName}</strong>
            <div class="tl-badges">
              <span class="mini-tag">${actionTxt}</span>
              ${e.playlistName ? `<span class="mini-tag">${e.playlistName}</span>` : ''}
              ${e.bpp ? `<span class="mini-tag mono">${e.bpp}-bit</span>` : ''}
            </div>
          </div>
        `;
        itemsWrap.appendChild(row);
      }
    }
  }

  const shownCount = state.offset + report.entries.length;
  $('btnLoadMore').hidden = shownCount >= report.filteredTotal;
}

async function loadTimeline(append = false) {
  if (!append) state.offset = 0;
  const qs = new URLSearchParams({
    year: String(state.year),
    limit: String(state.limit),
    offset: String(state.offset),
  });
  if (state.month) qs.set('month', state.month);
  if (state.date) qs.set('date', state.date);
  if (state.pluginId) qs.set('pluginId', state.pluginId);

  const res = await fetch(`/api/timeline?${qs.toString()}`);
  const data = await res.json();
  if (!data.ok) return;
  renderReport(data, append);
}

$('selYear').addEventListener('change', (e) => {
  state.year = Number(e.target.value);
  state.month = '';
  state.date = '';
  loadTimeline(false);
});
$('selMonthFilter').addEventListener('change', (e) => {
  state.month = e.target.value;
  state.date = '';
  loadTimeline(false);
});
$('selPluginFilter').addEventListener('change', (e) => {
  state.pluginId = e.target.value;
  loadTimeline(false);
});
$('btnResetFilters').addEventListener('click', () => {
  state.month = '';
  state.date = '';
  state.pluginId = '';
  loadTimeline(false);
});
$('btnLoadMore').addEventListener('click', () => {
  state.offset += state.limit;
  loadTimeline(true);
});

document.addEventListener('mouseover', (e) => {
  const cell = e.target.closest('.hm-cell[data-tip]');
  if (cell) $('heatmapTip').textContent = cell.dataset.tip;
});

document.addEventListener('click', (e) => {
  const hmBtn = e.target.closest('.hm-cell[data-date]');
  if (hmBtn) {
    state.date = state.date === hmBtn.dataset.date ? '' : hmBtn.dataset.date;
    state.month = '';
    loadTimeline(false);
    return;
  }
  const mBtn = e.target.closest('.month-bar-btn[data-month]');
  if (mBtn) {
    state.month = String(state.month) === mBtn.dataset.month ? '' : mBtn.dataset.month;
    state.date = '';
    loadTimeline(false);
    return;
  }
  const pBtn = e.target.closest('.top-plugin-row[data-plugin]');
  if (pBtn) {
    state.pluginId = state.pluginId === pBtn.dataset.plugin ? '' : pBtn.dataset.plugin;
    loadTimeline(false);
  }
});

loadTimeline(false);
