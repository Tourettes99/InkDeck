let currentStatus = null;
let pluginsList = [];
let selectedPluginId = null;
let lastTuningPluginId = null;

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2800);
}

async function api(method, url, body = null) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function updatePreviewImage() {
  if (!selectedPluginId) return;
  const useRaw = document.getElementById('chkRaw').checked;
  const endpoint = useRaw ? 'raw.png' : 'preview.png';
  document.getElementById('previewImg').src = `/api/plugins/${encodeURIComponent(selectedPluginId)}/${endpoint}?t=${Date.now()}`;
}

function getPrimaryDevice() {
  const devices = currentStatus?.devices || [];
  return devices.length > 0 ? devices[0] : null;
}

const SLEEP_STEPS = [
  { sec: 20, label: '20 sec', major: true },
  { sec: 30, label: '30 sec', major: false },
  { sec: 60, label: '1 min', major: false },
  { sec: 120, label: '2 min', major: false },
  { sec: 300, label: '5 min', major: true },
  { sec: 600, label: '10 min', major: false },
  { sec: 900, label: '15 min', major: false },
  { sec: 1800, label: '30 min', major: false },
  { sec: 3600, label: '1 hour', major: true },
  { sec: 7200, label: '2 hours', major: false },
  { sec: 10800, label: '3 hours', major: false },
  { sec: 21600, label: '6 hours', major: false },
  { sec: 43200, label: '12 hours', major: true },
  { sec: 86400, label: '1 day', major: false },
  { sec: 172800, label: '2 days', major: false },
  { sec: 259200, label: '3 days', major: false },
  { sec: 432000, label: '5 days', major: false },
  { sec: 604800, label: '7 days', major: true },
];

let activePowerScope = null; // auto-detected on first load: 'playlist' if active playlist has custom profile, else 'global'
let selectedPowerPlaylistId = null;
let powerSaveTimer = null;

function formatSleepLabel(sec) {
  const s = Number(sec || 300);
  if (s < 60) return `${s} sec`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) {
    const h = Number((s / 3600).toFixed(1));
    return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  }
  const d = Number((s / 86400).toFixed(1));
  return `${d} ${d === 1 ? 'day' : 'days'}`;
}

function nearestSleepStepIndex(sec) {
  const s = Number(sec || 300);
  let best = 0;
  let bestDist = Infinity;
  SLEEP_STEPS.forEach((step, idx) => {
    const dist = Math.abs(Math.log(step.sec) - Math.log(Math.max(15, s)));
    if (dist < bestDist) {
      bestDist = dist;
      best = idx;
    }
  });
  return best;
}

function getWindowActiveHours(winEnabled, winStart, winEnd) {
  if (!winEnabled) return 24;
  const parseM = (hhmm) => {
    const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
  };
  const a = parseM(winStart);
  const b = parseM(winEnd);
  if (a === b) return 24;
  const mins = a < b ? b - a : 1440 - a + b;
  return Math.max(0.5, mins / 60);
}

/**
 * Realistic TRMNL OG (ESP32-C3 + 2000mAh Li-ion + UC8179 7.5" EPD) battery life model:
 * - Deep sleep draw: ~0.025 mA (0.6 mAh/day)
 * - Li-ion self-discharge: ~1.5% / month (~1.0 mAh/day)
 * - Active Wi-Fi sync + e-paper refresh (~5s @ 95 mA avg): ~0.132 mAh per wake
 */
function formatDaysEstimate(days) {
  if (days == null || !Number.isFinite(days)) return '—';
  if (days < 2) return `${Math.max(1, Math.round(days * 24))} hours`;
  if (days < 45) return `~${Math.round(days)} days`;
  const months = Number((days / 30.4).toFixed(1));
  if (months < 18) return `~${String(months)} months`;
  return `~1.5+ years`;
}

function formatNumber(num, decimals = 1) {
  return Number(num || 0).toFixed(decimals);
}

function formatShortDate(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function estimateBatteryLife(sleepSeconds, winEnabled, winStart, winEnd, currentBattPct = null) {
  const activeHours = getWindowActiveHours(winEnabled, winStart, winEnd);
  const activeSecPerDay = activeHours * 3600;
  const wakesPerDay =
    sleepSeconds >= 86400
      ? 86400 / sleepSeconds
      : Math.max(1, activeSecPerDay / sleepSeconds);

  const wakeMahPerDay = wakesPerDay * 0.132;
  const sleepMahPerDay = 0.6 + 1.0; // deep sleep + realistic Li-ion self-discharge
  const totalMahPerDay = wakeMahPerDay + sleepMahPerDay;

  const capacityMah = 2000;
  const fullDays = Math.min(540, capacityMah / totalMahPerDay);
  const curPct = currentBattPct && currentBattPct > 0 ? Math.min(100, currentBattPct) : null;
  const remainingDays = curPct ? (fullDays * curPct) / 100 : null;

  const fmtDuration = (days) => formatDaysEstimate(days);

  let rating = { text: 'Frequent updates', cls: 'low' };
  if (fullDays >= 90) rating = { text: 'Max battery', cls: 'high' };
  else if (fullDays >= 25) rating = { text: 'Balanced', cls: 'mid' };

  return {
    fullDays,
    fullText: fmtDuration(fullDays),
    remainingText: remainingDays ? fmtDuration(remainingDays) : null,
    curPct,
    wakesPerDay: wakesPerDay < 1 ? `${(wakesPerDay * 7).toFixed(1)} / week` : `${Math.round(wakesPerDay)} / day`,
    rating,
  };
}

function updateSyncBanner() {
  const banner = document.getElementById('syncBanner');
  const textEl = document.getElementById('syncBannerText');
  const cdEl = document.getElementById('syncCountdown');
  const pill = document.getElementById('syncPill');

  const dev = getPrimaryDevice();
  const pb = currentStatus?.playback;
  if (!dev || !pb) {
    banner.className = 'sync-banner';
    pill.className = 'sync-pill';
    pill.textContent = 'Waiting for device';
    textEl.textContent = 'Waiting for your first Wi-Fi sync.';
    cdEl.textContent = '';
    return;
  }

  const onScreenId = dev.displayedPluginId || '';
  const activeId = pb.activePluginId || '';
  const isPending = pb.pendingActivation || (onScreenId && onScreenId !== activeId);
  const effProf = pb.effectivePowerProfile || { sleepSeconds: pb.defaultSleepSeconds || 300, source: 'global' };
  const configuredSec = Number(effProf.sleepSeconds || 300);
  const deviceSec = Number(dev.targetSleepSeconds || dev.sleepSeconds || 0);
  const sleepChanged = deviceSec > 0 && Math.abs(deviceSec - configuredSec) > 5;

  let cdText = '';
  if (dev.nextSyncAt) {
    const secLeft = Math.max(0, Math.round((Date.parse(dev.nextSyncAt) - Date.now()) / 1000));
    if (secLeft >= 3600) {
      const h = Math.floor(secLeft / 3600);
      const m = Math.floor((secLeft % 3600) / 60);
      cdText = `Next wake in ${h}h ${String(m).padStart(2, '0')}m`;
    } else if (secLeft > 0) {
      const m = Math.floor(secLeft / 60);
      const s = String(secLeft % 60).padStart(2, '0');
      cdText = `Next wake in ${m}:${s}`;
    } else {
      cdText = 'Waking and syncing...';
    }
  }

  const hintEl = document.getElementById('sleepHint');
  if (hintEl) {
    if (dev.sleepingUntilWindow) {
      hintEl.textContent = `Sleeping until the next refresh window.`;
    } else if (sleepChanged && deviceSec > configuredSec) {
      hintEl.innerHTML = `<strong style="color:#92400e">Note:</strong> New sleep interval (<b>${formatSleepLabel(configuredSec)}</b>) saved. The device is still using its previous <b>${formatSleepLabel(deviceSec)}</b> interval. Press <b>the rear button once</b> to apply it now.`;
    } else if (sleepChanged) {
      hintEl.textContent = `New sleep interval (${formatSleepLabel(configuredSec)}) takes effect at the next sync.`;
    } else {
      const srcTxt = effProf.source === 'playlist' ? `playlist profile "${effProf.playlistName}"` : 'global profile';
      hintEl.textContent = `Using ${srcTxt}: ${formatSleepLabel(configuredSec)}${effProf.activeWindowEnabled ? ` (only from ${effProf.windowStart}–${effProf.windowEnd})` : ''}.`;
    }
  }

  if (pb.activePeek) {
    const pk = pb.activePeek;
    const elapsed = pk.startedOnDeviceAt
      ? Math.min(pk.durationSeconds, Math.max(0, Math.round((Date.now() - pk.startedOnDeviceAt) / 1000)))
      : 0;
    const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const ss = String(elapsed % 60).padStart(2, '0');
    const tm = String(Math.floor(pk.durationSeconds / 60)).padStart(2, '0');
    const ts = String(pk.durationSeconds % 60).padStart(2, '0');
    banner.className = 'sync-banner queued';
    pill.className = 'sync-pill queued';
    pill.textContent = pk.startedOnDeviceAt ? `Preview ${mm}:${ss}/${tm}:${ts}` : 'Preview queued';
    textEl.textContent = pk.startedOnDeviceAt
      ? `Showing "${pk.pluginName}" for 1 min (refresh every ${pk.stepSeconds}s) → returns to "${pk.previousPluginName}".`
      : `Preview ready for "${pk.pluginName}" (1 min · 20s counter) → returns to "${pk.previousPluginName}". Press the rear button to start now.`;
    cdEl.textContent = cdText;
    return;
  }

  if (isPending) {
    banner.className = 'sync-banner queued';
    pill.className = 'sync-pill queued';
    pill.textContent = 'Queued';
    textEl.textContent = sleepChanged && deviceSec > configuredSec
      ? `Ready for TRMNL OG (${formatSleepLabel(configuredSec)})! Press the rear button to switch now.`
      : `Ready for TRMNL OG! Press the rear button to switch now (or wait for the next sync).`;
    cdEl.textContent = cdText;
  } else if (sleepChanged && deviceSec > configuredSec) {
    banner.className = 'sync-banner queued';
    pill.className = 'sync-pill queued';
    pill.textContent = `Waiting for ${formatSleepLabel(configuredSec)}`;
    textEl.textContent = `New sleep interval (${formatSleepLabel(configuredSec)}) saved. Press the rear button to override the previous ${formatSleepLabel(deviceSec)} interval.`;
    cdEl.textContent = cdText;
  } else {
    banner.className = 'sync-banner live';
    pill.className = 'sync-pill live';
    pill.textContent = 'On display';
    textEl.textContent = `TRMNL OG shows "${dev.displayedPluginName || onScreenId || activeId}" (${formatSleepLabel(deviceSec || configuredSec)}).`;
    cdEl.textContent = cdText;
  }
}

async function peekPlugin(pluginId, pluginName) {
  try {
    toast(`Starting a one-minute preview of ${pluginName}...`);
    await api('POST', `/api/plugins/${encodeURIComponent(pluginId)}/peek`, {
      durationSeconds: 60,
      stepSeconds: 20,
      render: true,
    });
    await refreshAll(true);
    toast(`${pluginName} ready for 1 min (20s counter)! Press the rear button to preview now.`);
  } catch (err) {
    toast(`Error: ${err.message}`);
  }
}

async function activatePlugin(pluginId, pluginName) {
  try {
    toast(`Switching to ${pluginName}...`);
    await api('POST', `/api/plugins/${encodeURIComponent(pluginId)}/activate`, {
      refreshMode: 'full',
      render: true,
    });
    await refreshAll(true);
    toast(`${pluginName} ready! Press the button or wait for the next sync.`);
  } catch (err) {
    toast(`Error: ${err.message}`);
  }
}

function getActivePlaylistObj() {
  const pls = currentStatus?.playback?.playlists || [];
  const activeId = currentStatus?.playback?.activePlaylistId;
  return pls.find((x) => x.id === activeId) || pls[0] || { id: 'standard', name: 'Standard', items: [] };
}

function renderPlaylistDropdown() {
  const sel = document.getElementById('selPlaylist');
  const delBtn = document.getElementById('btnDeletePl');
  const schedBtn = document.getElementById('btnOpenSchedule');
  const bookingBanner = document.getElementById('activeBookingBanner');
  const pls = currentStatus?.playback?.playlists || [];
  const activeId = currentStatus?.playback?.activePlaylistId;

  sel.innerHTML = '';
  for (const pl of pls) {
    const opt = document.createElement('option');
    opt.value = pl.id;
    opt.textContent = `${pl.name} (${pl.items.length})`;
    if (pl.id === activeId) opt.selected = true;
    sel.appendChild(opt);
  }
  delBtn.disabled = pls.length <= 1;
  delBtn.style.opacity = pls.length <= 1 ? '0.4' : '1';

  const scCount = Number(currentStatus?.playback?.schedulesCount || 0);
  if (schedBtn) {
    schedBtn.textContent = scCount > 0 ? `Schedule (${scCount})` : 'Schedule';
  }
  if (bookingBanner) {
    const ab = currentStatus?.playback?.activeBooking;
    if (ab && currentStatus?.playback?.scheduleEnabled) {
      bookingBanner.hidden = false;
      bookingBanner.textContent = `Active schedule: "${ab.playlistName}" (${ab.summary})`;
    } else {
      bookingBanner.hidden = true;
    }
  }
}

async function moveInPlaylist(pluginId, delta) {
  const activePl = getActivePlaylistObj();
  const pl = [...(activePl.items || [])];
  const idx = pl.indexOf(pluginId);
  if (idx < 0) return;
  const target = idx + delta;
  if (target < 0 || target >= pl.length) return;
  [pl[idx], pl[target]] = [pl[target], pl[idx]];
  await api('PUT', `/api/playlists/${encodeURIComponent(activePl.id)}`, { items: pl });
  await refreshAll(false);
}

function renderPluginList() {
  renderPlaylistDropdown();

  const container = document.getElementById('pluginList');
  const emptyBox = document.getElementById('emptyPlaylistNotice');
  container.innerHTML = '';

  const activePl = getActivePlaylistObj();
  const playlist = activePl.items || [];
  const dev = getPrimaryDevice();
  const onScreenId = dev?.displayedPluginId || '';
  const pending = currentStatus?.playback?.pendingActivation;

  if (playlist.length === 0) {
    emptyBox.hidden = false;
    emptyBox.innerHTML = `Playlist <strong>${activePl.name}</strong> (id: <code class="mono">${activePl.id}</code>) is empty. Check plugins below to add them to <strong>${activePl.name}</strong>!`;
  } else {
    emptyBox.hidden = true;
  }

  // Sort plugins so items in the selected playlist appear first in exact playlist order
  const ordered = [...pluginsList].sort((a, b) => {
    const ia = playlist.indexOf(a.id);
    const ib = playlist.indexOf(b.id);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.manifest.name.localeCompare(b.manifest.name);
  });

  let addedDivider = false;

  for (const p of ordered) {
    const plIndex = playlist.indexOf(p.id);
    const inPlaylist = plIndex >= 0;

    if (!inPlaylist && playlist.length > 0 && !addedDivider) {
      addedDivider = true;
      const divLbl = document.createElement('div');
      divLbl.className = 'pl-divider';
      divLbl.textContent = `Other plugins (outside "${activePl.name}")`;
      container.appendChild(divLbl);
    }

    const isOnScreen = onScreenId === p.id && (!pending || !p.isActive);
    const isQueued = p.isActive && (pending || (onScreenId && onScreenId !== p.id));

    const div = document.createElement('div');
    div.className = `plugin-item ${p.isActive ? 'active' : ''}`;

    const statusBadge = isQueued
      ? `<span class="plugin-pill queued">UP NEXT</span>`
      : isOnScreen
        ? `<span class="plugin-pill onscreen">ON DISPLAY</span>`
        : '';

    const adProfile = p.lastRender?.stats?.adaptive?.profile;
    const shortProfileMap = {
      TEXT_QR_UI: 'auto · 1-bit text',
      MANGA_INK: 'auto · 1-bit manga',
      HYBRID_UI_MEDIA: 'auto · 4-gray hybrid',
      GRAPHIC_VECTOR: 'auto · 4-gray vector',
      GENERATIVE_SHADER: 'auto · 4-gray shader',
      PHOTO_PORTRAIT: 'auto · 4-gray photo',
    };
    const modePillTxt = shortProfileMap[adProfile] || `auto · ${p.effective.mode}`;

    div.innerHTML = `
      <div class="plugin-main">
        <div class="plugin-top">
          <span class="plugin-name">${inPlaylist ? `#${plIndex + 1} ` : ''}${p.manifest.name}</span>
          <div class="plugin-badges">
            ${statusBadge}
            <span class="plugin-pill">${modePillTxt}</span>
          </div>
        </div>
        <div class="plugin-desc">${p.manifest.description || p.id}</div>
      </div>
      <div class="plugin-controls">
        <label class="pl-check">
          <input type="checkbox" class="chk-pl" ${inPlaylist ? 'checked' : ''} />
          <span>In "${activePl.name}"</span>
        </label>
        <div class="pl-actions">
          ${inPlaylist ? `<button class="icon-btn btn-up" title="Move up">&uarr;</button><button class="icon-btn btn-down" title="Move down">&darr;</button>` : ''}
          <button class="icon-btn btn-peek" title="Preview for one minute with a 20-second counter">1 min</button>
          <button class="icon-btn show-btn btn-show">${p.isActive ? 'Active' : 'Show now'}</button>
        </div>
      </div>
    `;

    div.querySelector('.plugin-main').addEventListener('click', () => activatePlugin(p.id, p.manifest.name));
    div.querySelector('.btn-show').addEventListener('click', () => activatePlugin(p.id, p.manifest.name));
    div.querySelector('.btn-peek').addEventListener('click', () => peekPlugin(p.id, p.manifest.name));

    div.querySelector('.chk-pl').addEventListener('change', async (e) => {
      try {
        await api('POST', `/api/playlists/${encodeURIComponent(activePl.id)}/toggle/${encodeURIComponent(p.id)}`);
        await refreshAll(false);
        toast(
          e.target.checked
            ? `Added ${p.manifest.name} to "${activePl.name}"`
            : `Removed ${p.manifest.name} from "${activePl.name}"`
        );
      } catch (err) {
        e.target.checked = !e.target.checked;
        toast(err.message);
      }
    });

    const upBtn = div.querySelector('.btn-up');
    const downBtn = div.querySelector('.btn-down');
    if (upBtn) upBtn.addEventListener('click', () => moveInPlaylist(p.id, -1));
    if (downBtn) downBtn.addEventListener('click', () => moveInPlaylist(p.id, 1));

    container.appendChild(div);
  }
}

function autoResizeTextarea(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.max(76, el.scrollHeight + 4)}px`;
}

let draftConfig = {};

function syncJsonTextareaFromDraft() {
  const txt = document.getElementById('txtConfig');
  txt.value = JSON.stringify(draftConfig, null, 2);
  autoResizeTextarea(txt);
}

function buildDynamicConfigForm(plugin) {
  const container = document.getElementById('dynamicConfigForm');
  container.innerHTML = '';

  const schema = plugin.manifest.configSchema || {};
  draftConfig = structuredClone(plugin.config || {});
  const keys = [...new Set([...Object.keys(schema), ...Object.keys(draftConfig)])];

  if (keys.length === 0) {
    container.innerHTML = '<div class="small-note">No extra settings for this plugin.</div>';
    syncJsonTextareaFromDraft();
    return;
  }

  for (const key of keys) {
    const def = schema[key] || {};
    const val = draftConfig[key];
    const inferredType =
      def.type ||
      (typeof val === 'boolean'
        ? 'boolean'
        : typeof val === 'number'
          ? 'number'
          : typeof val === 'object' && val !== null
            ? 'json'
            : typeof val === 'string' && val.length > 55
              ? 'textarea'
              : 'text');

    const row = document.createElement('div');
    row.className = 'form-row';
    const labelText = def.label || key;

    if (inferredType === 'boolean') {
      row.innerHTML = `
        <label class="bool-row">
          <input type="checkbox" data-cfg-key="${key}" ${val ? 'checked' : ''} />
          <span>${labelText}</span>
        </label>
        ${def.help ? `<div class="field-help">${def.help}</div>` : ''}
      `;
      row.querySelector('input').addEventListener('change', (e) => {
        draftConfig[key] = e.target.checked;
        syncJsonTextareaFromDraft();
      });
    } else if (inferredType === 'select' && Array.isArray(def.options)) {
      const opts = def.options
        .map((o) => {
          const ov = typeof o === 'object' ? o.value : o;
          const ol = typeof o === 'object' ? o.label : o;
          return `<option value="${String(ov).replace(/"/g, '&quot;')}" ${String(val ?? '') === String(ov) ? 'selected' : ''}>${ol}</option>`;
        })
        .join('');
      row.innerHTML = `
        <label>${labelText}</label>
        <select data-cfg-key="${key}">${opts}</select>
        ${def.help ? `<div class="field-help">${def.help}</div>` : ''}
      `;
      row.querySelector('select').addEventListener('change', (e) => {
        draftConfig[key] = e.target.value;
        syncJsonTextareaFromDraft();
      });
    } else if (inferredType === 'city') {
      row.innerHTML = `
        <label>${labelText}</label>
        <div class="city-search-row">
          <input type="text" data-cfg-key="${key}" value="${String(val ?? '').replace(/"/g, '&quot;')}" placeholder="${def.placeholder || ''}" />
          <button type="button" class="btn small btn-geo">Find city</button>
        </div>
        <div class="geo-results"></div>
        ${def.help ? `<div class="field-help">${def.help}</div>` : ''}
      `;
      const inp = row.querySelector('input');
      const geoBox = row.querySelector('.geo-results');
      inp.addEventListener('input', (e) => {
        draftConfig[key] = e.target.value;
        syncJsonTextareaFromDraft();
      });
      const doLookup = async () => {
        const q = inp.value.trim();
        if (!q) return;
        geoBox.innerHTML = '<div class="field-help">Searching...</div>';
        try {
          const r = await api('GET', `/api/geocode?q=${encodeURIComponent(q)}`);
          if (!r.results.length) {
            geoBox.innerHTML = '<div class="field-help">No city found. Try another name.</div>';
            return;
          }
          geoBox.innerHTML = '';
          for (const item of r.results) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'geo-item';
            btn.textContent = `${item.name}${item.admin1 ? `, ${item.admin1}` : ''} (${item.country}) · ${item.latitude}, ${item.longitude}`;
            btn.addEventListener('click', () => {
              draftConfig.city = item.name;
              if ('latitude' in draftConfig || schema.latitude) draftConfig.latitude = item.latitude;
              if ('longitude' in draftConfig || schema.longitude) draftConfig.longitude = item.longitude;
              if ('timezone' in draftConfig || schema.timezone) draftConfig.timezone = item.timezone;
              geoBox.innerHTML = '';
              // Update all matching visible inputs
              const syncField = (k, v) => {
                const f = container.querySelector(`[data-cfg-key="${k}"]`);
                if (f) f.value = v;
              };
              syncField('city', item.name);
              syncField('latitude', item.latitude);
              syncField('longitude', item.longitude);
              syncField('timezone', item.timezone);
              syncJsonTextareaFromDraft();
              toast(`Selected ${item.name} — click "Save & refresh".`);
            });
            geoBox.appendChild(btn);
          }
        } catch (err) {
          geoBox.innerHTML = `<div class="field-help">Search failed: ${err.message}</div>`;
        }
      };
      row.querySelector('.btn-geo').addEventListener('click', doLookup);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          doLookup();
        }
      });
    } else if (inferredType === 'number') {
      row.innerHTML = `
        <label>${labelText}</label>
        <input type="number" data-cfg-key="${key}" value="${val ?? ''}"
          ${def.step != null ? `step="${def.step}"` : 'step="any"'}
          ${def.min != null ? `min="${def.min}"` : ''}
          ${def.max != null ? `max="${def.max}"` : ''} />
        ${def.help ? `<div class="field-help">${def.help}</div>` : ''}
      `;
      row.querySelector('input').addEventListener('input', (e) => {
        const n = Number(e.target.value);
        if (!Number.isNaN(n)) {
          draftConfig[key] = n;
          syncJsonTextareaFromDraft();
        }
      });
    } else if (inferredType === 'textarea' || inferredType === 'json') {
      const strVal = inferredType === 'json' ? JSON.stringify(val ?? {}, null, 2) : String(val ?? '');
      row.innerHTML = `
        <label>${labelText}</label>
        <textarea data-cfg-key="${key}" class="${inferredType === 'json' ? 'mono ' : ''}auto-resize" placeholder="${def.placeholder || ''}">${strVal}</textarea>
        ${def.help ? `<div class="field-help">${def.help}</div>` : ''}
      `;
      const ta = row.querySelector('textarea');
      setTimeout(() => autoResizeTextarea(ta), 0);
      ta.addEventListener('input', (e) => {
        autoResizeTextarea(ta);
        if (inferredType === 'json') {
          try {
            draftConfig[key] = JSON.parse(e.target.value);
            syncJsonTextareaFromDraft();
          } catch {
            // wait until valid JSON
          }
        } else {
          draftConfig[key] = e.target.value;
          syncJsonTextareaFromDraft();
        }
      });
    } else {
      row.innerHTML = `
        <label>${labelText}</label>
        <input type="text" data-cfg-key="${key}" value="${String(val ?? '').replace(/"/g, '&quot;')}" placeholder="${def.placeholder || ''}" />
        ${def.help ? `<div class="field-help">${def.help}</div>` : ''}
      `;
      row.querySelector('input').addEventListener('input', (e) => {
        draftConfig[key] = e.target.value;
        syncJsonTextareaFromDraft();
      });
    }

    container.appendChild(row);
  }

  syncJsonTextareaFromDraft();
}

function populateTuningForm(force = false) {
  const p = pluginsList.find((x) => x.id === selectedPluginId);
  if (!p) return;

  document.getElementById('activeTitle').textContent = `${p.manifest.name}`;
  if (p.lastRender?.stats) {
    const s = p.lastRender.stats;
    document.getElementById('activeStats').textContent =
      `800x480 | ${s.bpp}-bit ${s.dither} | Ink ${s.blackPct}% | ${p.lastRender.durationMs}ms`;
  }

  // Only rebuild form when switching selected plugin or explicitly forced
  const activeEl = document.activeElement;
  const editingForm = activeEl && document.getElementById('tuningCard').contains(activeEl);
  if (!force && lastTuningPluginId === selectedPluginId) {
    if (editingForm) return;
    return;
  }
  lastTuningPluginId = selectedPluginId;

  document.getElementById('tuningName').textContent = p.manifest.name;
  const adBox = document.getElementById('adaptiveInfoBox');
  const ad = p.lastRender?.stats?.adaptive;
  if (adBox) {
    if (ad) {
      const profileLabels = {
        TEXT_QR_UI: 'Text / QR / UI',
        MANGA_INK: 'Manga / Screentone',
        HYBRID_UI_MEDIA: 'Hybrid UI + image',
        GRAPHIC_VECTOR: 'Vector / graphics',
        GENERATIVE_SHADER: 'Generative shader',
        PHOTO_PORTRAIT: 'Photo / portrait',
      };
      const lbl = profileLabels[ad.profile] || ad.profile;
      const shadesTxt = ad.bpp === 1
        ? '1-bit (2 shades)'
        : `2-bit (4 physical · ~${ad.perceivedShades} perceived shades)`;
      adBox.innerHTML =
        `<strong>Auto profile:</strong> ${lbl} (${ad.confidence}% confidence)<br>` +
        `<strong>Shades:</strong> ${shadesTxt}<br>` +
        `<strong>Method:</strong> ${ad.algorithm}<br>` +
        `<strong>C++17 analysis time:</strong> ${ad.elapsedMs} ms · Entropy ${ad.features?.entropy ?? '-'}`;
    } else {
      adBox.textContent =
        'Automatic processing will select shades and dithering at the next render.';
    }
  }
  document.getElementById('inpPluginRefresh').value = p.effective.refreshSeconds;

  buildDynamicConfigForm(p);
}

function renderDeviceTelemetry() {
  const el = document.getElementById('deviceInfo');
  const d = getPrimaryDevice();
  if (!d) {
    const lan = currentStatus?.server?.lanUrls?.[0]?.url || 'LAN disabled. Set INKDECK_HOST to 0.0.0.0 on a trusted network.';
    el.innerHTML = `<div style="grid-column:1/-1;color:#666">Waiting for the first sync.<br>Device server URL: <code class="mono">${lan}</code></div>`;
    return;
  }
  const rows = [
    ['Device', `${d.deviceName || 'InkDeck-OG'} (${d.deviceId})`],
    ['On display', d.displayedPluginName || d.displayedPluginId || '-'],
    ['Battery', `${d.batteryPct ?? '?'}% (${d.batteryMv ?? '?'} mV)`],
    ['Wi-Fi RSSI', `${d.rssi ?? '?'} dBm`],
    ['Sync-interval', `${d.sleepSeconds ?? '?'} sec`],
    ['Total refreshes', `${d.totalRefreshes ?? 0} (fast streak: ${d.fastStreak ?? 0})`],
    ['Last sync', d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleTimeString('en-GB') : '-'],
  ];
  el.innerHTML = rows
    .map(([k, v]) => `<div class="kv-k">${k}</div><div class="kv-v mono">${v}</div>`)
    .join('');
}

let lastPreviewHash = null;

function renderSleepTicks(activeIdx) {
  const wrap = document.getElementById('sleepTicks');
  if (!wrap) return;
  if (wrap.children.length !== SLEEP_STEPS.length) {
    wrap.innerHTML = '';
    SLEEP_STEPS.forEach((st, idx) => {
      const tick = document.createElement('span');
      tick.className = `sleep-tick ${st.major ? 'major' : ''}`;
      tick.dataset.idx = String(idx);
      tick.title = st.label;
      tick.addEventListener('click', () => {
        document.getElementById('rngSleep').value = String(idx);
        updatePowerSummaryUI();
        commitPowerProfile(`Sleep interval set to ${st.label}`);
      });
      wrap.appendChild(tick);
    });
  }
  for (const el of wrap.children) {
    el.classList.toggle('active', Number(el.dataset.idx) === Number(activeIdx));
  }
}

function updatePowerSummaryUI() {
  const idx = Number(document.getElementById('rngSleep').value || 4);
  const step = SLEEP_STEPS[idx] || SLEEP_STEPS[4];
  const winEnabled = document.getElementById('chkActiveWindow').checked;
  const winStart = document.getElementById('inpWinStart').value || '07:00';
  const winEnd = document.getElementById('inpWinEnd').value || '22:00';
  const dev = getPrimaryDevice();

  document.getElementById('valSleepLabel').textContent = step.label;
  document.getElementById('windowInputsWrap').hidden = !winEnabled;
  renderSleepTicks(idx);

  const est = estimateBatteryLife(step.sec, winEnabled, winStart, winEnd, dev?.batteryPct);
  const base24 = estimateBatteryLife(step.sec, false, winStart, winEnd, dev?.batteryPct);

  const box = document.getElementById('batterySummaryBox');
  box.innerHTML = `
    <div>
      <strong>Est. battery life: ${est.fullText}</strong>
      <span class="batt-tag ${est.rating.cls}">${est.rating.text}</span>
    </div>
    <div class="small-note" style="margin-top:3px">
      ${est.remainingText ? `At the current ${est.curPct}% battery: <strong>${est.remainingText}</strong> &bull; ` : ''}
      About <strong>${est.wakesPerDay}</strong> syncs${winEnabled ? ` (only from ${winStart}–${winEnd})` : ''}
    </div>
  `;

  const gainEl = document.getElementById('windowGainBadge');
  if (winEnabled && base24.fullDays > 0) {
    const pctGain = Math.round(((est.fullDays - base24.fullDays) / base24.fullDays) * 100);
    gainEl.textContent = pctGain > 2
      ? `Saving power! +${pctGain}% more battery life than 24-hour updates.`
      : `Sleeping outside ${winStart}–${winEnd}.`;
  } else {
    gainEl.textContent = '';
  }
}

function showSleepHoverTooltip(idx) {
  const tip = document.getElementById('sleepHoverTip');
  const step = SLEEP_STEPS[idx];
  if (!tip || !step) return;

  const winEnabled = document.getElementById('chkActiveWindow').checked;
  const winStart = document.getElementById('inpWinStart').value || '07:00';
  const winEnd = document.getElementById('inpWinEnd').value || '22:00';
  const dev = getPrimaryDevice();
  const est = estimateBatteryLife(step.sec, winEnabled, winStart, winEnd, dev?.batteryPct);

  const pctPos = (idx / (SLEEP_STEPS.length - 1)) * 100;
  // Clamp tooltip inside container edges so it never overflows left/right
  const clampedPct = Math.max(16, Math.min(84, pctPos));
  tip.style.left = `${clampedPct}%`;
  tip.innerHTML = `
    <div><strong>${step.label}</strong> &middot; Battery: <strong>${est.fullText}</strong></div>
    <div class="tip-sub">${est.remainingText ? `Now (${est.curPct}%): ${est.remainingText} &middot; ` : ''}${est.wakesPerDay} &middot; ${est.rating.text}</div>
  `;
  tip.hidden = false;
}

function getSelectedPowerPlaylistObj() {
  const pls = currentStatus?.playback?.playlists || [];
  if (selectedPowerPlaylistId) {
    const found = pls.find((x) => x.id === selectedPowerPlaylistId);
    if (found) return found;
  }
  const activePl = getActivePlaylistObj();
  selectedPowerPlaylistId = activePl.id;
  return activePl;
}

function formatPlaylistPowerSummary(pl) {
  const pb = currentStatus?.playback || {};
  const g = pb.powerProfile || { sleepSeconds: pb.defaultSleepSeconds || 300, activeWindowEnabled: false, windowStart: '07:00', windowEnd: '22:00' };
  const p = pl?.powerProfile;
  if (p && p.enabled) {
    const sleepTxt = formatSleepLabel(p.sleepSeconds);
    const winTxt = p.activeWindowEnabled ? ` · ${p.windowStart || '07:00'}–${p.windowEnd || '22:00'}` : '';
    return { isCustom: true, text: `Custom profile: ${sleepTxt}${winTxt}` };
  }
  const sleepTxt = formatSleepLabel(g.sleepSeconds);
  const winTxt = g.activeWindowEnabled ? ` · ${g.windowStart || '07:00'}–${g.windowEnd || '22:00'}` : '';
  return { isCustom: false, text: `Global profile: ${sleepTxt}${winTxt}` };
}

function openPowerEditorForPlaylist(playlistId) {
  const modal = document.getElementById('scheduleModal');
  if (modal && !modal.hidden) {
    setEditingBooking(null);
    modal.hidden = true;
  }
  activePowerScope = 'playlist';
  selectedPowerPlaylistId = playlistId;
  populatePowerUI(true);
  const card = document.getElementById('powerCard');
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('power-card-flash');
    clearTimeout(openPowerEditorForPlaylist._t);
    openPowerEditorForPlaylist._t = setTimeout(() => card.classList.remove('power-card-flash'), 1400);
  }
  const pl = getSelectedPowerPlaylistObj();
  toast(`Editing power profile for "${pl.name}"`);
}

function populatePowerUI(forceSyncInputs = false) {
  const pb = currentStatus?.playback;
  if (!pb) return;
  const pls = pb.playlists || [];
  const activePl = getActivePlaylistObj();
  const targetPl = getSelectedPowerPlaylistObj();
  const bookedIds = new Set(pb.bookedPlaylistIds || []);
  const eff = pb.effectivePowerProfile || pb.powerProfile || { sleepSeconds: 300 };

  // On initial page load, auto-open the tab that matches what is actually active right now
  if (activePowerScope === null) {
    activePowerScope = eff.source === 'playlist' ? 'playlist' : 'global';
  }

  const customCount = pls.filter((x) => x.powerProfile && x.powerProfile.enabled).length;
  document.getElementById('btnScopePlaylist').textContent =
    customCount > 0 ? `Per playlist (${customCount})` : 'Per playlist';

  document.getElementById('lblUsePlPower').textContent = `Use a custom power profile for "${targetPl.name}"`;
  document.getElementById('powerSourcePill').textContent =
    eff.source === 'playlist' ? `Active: ${eff.playlistName}` : 'Active: Global';

  // Populate the power playlist selector without changing the active display playlist!
  const selPowerPl = document.getElementById('selPowerPlaylist');
  if (selPowerPl) {
    selPowerPl.innerHTML = '';
    for (const pl of pls) {
      const opt = document.createElement('option');
      opt.value = pl.id;
      const tags = [];
      if (pl.id === activePl.id) tags.push('active now');
      if (bookedIds.has(pl.id)) tags.push('booked');
      if (pl.powerProfile && pl.powerProfile.enabled) {
        tags.push(`custom: ${formatSleepLabel(pl.powerProfile.sleepSeconds)}`);
      } else {
        tags.push('global');
      }
      opt.textContent = `${pl.name} (${tags.join(' · ')})`;
      if (pl.id === targetPl.id) opt.selected = true;
      selPowerPl.appendChild(opt);
    }
  }

  const hintEl = document.getElementById('powerPlHint');
  if (hintEl) {
    const isBooked = bookedIds.has(targetPl.id);
    const isActiveNow = targetPl.id === activePl.id;
    if (isBooked && !isActiveNow) {
      hintEl.textContent = 'This power profile applies when the booking starts.';
    } else if (!isActiveNow) {
      hintEl.textContent = 'Saved settings will apply when the playlist starts.';
    } else if (isBooked) {
      hintEl.textContent = 'Scheduled now. Changes apply at the next sync.';
    } else {
      hintEl.textContent = 'Active now. Changes apply at the next sync.';
    }
  }

  for (const tab of document.querySelectorAll('#powerScopeTabs .scope-tab')) {
    tab.classList.toggle('active', tab.dataset.scope === activePowerScope);
  }

  const isPlScope = activePowerScope === 'playlist';
  document.getElementById('playlistPowerToggleWrap').hidden = !isPlScope;

  const plProf = targetPl.powerProfile;
  const gProf = pb.powerProfile || { sleepSeconds: pb.defaultSleepSeconds || 300, activeWindowEnabled: false, windowStart: '07:00', windowEnd: '22:00' };

  const useCustom = isPlScope ? Boolean(plProf && plProf.enabled) : true;
  document.getElementById('chkUsePlPower').checked = Boolean(plProf && plProf.enabled);
  document.getElementById('powerControlsBox').classList.toggle('disabled-box', isPlScope && !useCustom);

  const shown = isPlScope && useCustom ? plProf : gProf;

  // Avoid fighting user while actively dragging the slider unless explicitly switching playlist/scope
  const editingPower = !forceSyncInputs && document.activeElement && document.getElementById('powerControlsBox').contains(document.activeElement);
  if (!editingPower) {
    document.getElementById('rngSleep').value = String(nearestSleepStepIndex(shown.sleepSeconds));
    document.getElementById('chkActiveWindow').checked = Boolean(shown.activeWindowEnabled);
    document.getElementById('inpWinStart').value = shown.windowStart || '07:00';
    document.getElementById('inpWinEnd').value = shown.windowEnd || '22:00';
  }
  updatePowerSummaryUI();
}

async function commitPowerProfile(toastMsg = null) {
  const idx = Number(document.getElementById('rngSleep').value || 4);
  const step = SLEEP_STEPS[idx] || SLEEP_STEPS[4];
  const targetPl = getSelectedPowerPlaylistObj();
  const payload = {
    scope: activePowerScope,
    playlistId: targetPl.id,
    enabled: activePowerScope === 'playlist' ? document.getElementById('chkUsePlPower').checked : true,
    sleepSeconds: step.sec,
    activeWindowEnabled: document.getElementById('chkActiveWindow').checked,
    windowStart: document.getElementById('inpWinStart').value || '07:00',
    windowEnd: document.getElementById('inpWinEnd').value || '22:00',
  };
  await api('POST', '/api/power', payload);
  await refreshAll(false);
  if (toastMsg) toast(toastMsg);
}

function renderPowerReportCard() {
  const report = currentStatus?.powerReport;
  const kpiEl = document.getElementById('powerKpiGrid');
  const rowsEl = document.getElementById('powerReportRows');
  const modePill = document.getElementById('powerReportModePill');
  const baseNote = document.getElementById('powerBaselineNote');
  if (!report || !kpiEl || !rowsEl) return;

  const t = report.total;
  const b = report.baseline;
  const curPct = report.currentBattPct;

  modePill.textContent =
    report.mode === 'scheduled'
      ? '7-day schedule'
      : 'Active playlist';

  const baseLabel =
    b.mode === 'unoptimized-global-24h'
      ? `Compared with global settings (${formatSleepLabel(b.sleepSeconds)}) around the clock`
      : `Compared with 5-minute updates all day`;
  baseNote.textContent = baseLabel;

  // KPI 1: Estimated life
  const hasCur = curPct != null && t.remainingDays != null;
  const nowMain = hasCur ? formatDaysEstimate(t.remainingDays) : formatDaysEstimate(t.fullDays);
  const emptyDateStr = hasCur ? formatShortDate(t.estimatedEmptyAt) : '';
  const nowSub1 = hasCur
    ? `At the current <strong>${curPct}%</strong> battery${emptyDateStr ? ` (until about ${emptyDateStr})` : ''}`
    : `Full charge (waiting for a battery reading)`;
  const nowSub2 = hasCur
    ? `Full charge (100%): <strong>${formatDaysEstimate(t.fullDays)}</strong>`
    : `2000 mAh Li-ion battery`;

  // KPI 2: Total power usage
  const wakesTxt =
    t.wakesPerDay < 1
      ? `${formatNumber(t.wakesPerDay * 7, 1)} syncs/week`
      : `~${Math.round(t.wakesPerDay)} syncs/day`;

  // KPI 3: Estimated savings
  const savedMah = Number(t.savedMahPerDay || 0);
  const savedPct = Number(t.savedPct || 0);
  let saveCls = '';
  let saveMain = '0.0 mAh/day';
  let saveSub1 = 'No additional savings yet';
  let saveSub2 = 'Set active hours or a custom profile to save power';

  if (savedMah > 0.05) {
    saveCls = 'saving-good';
    saveMain = `&minus;${formatNumber(savedMah, 1)} mAh/day <span class="batt-tag high">&minus;${Math.abs(savedPct)}%</span>`;
    const extraDaysShow = hasCur && t.extraRemainingDays != null ? t.extraRemainingDays : t.extraFullDays;
    const extraText =
      extraDaysShow >= 1
        ? `+${formatDaysEstimate(extraDaysShow).replace(/^~/, '')} extra battery life${hasCur ? ` (now)` : ''}`
        : `+${Math.max(1, Math.round(extraDaysShow * 24))} hours extra battery life`;
    saveSub1 = `<strong>${extraText}</strong> (at 100%: +${formatDaysEstimate(t.extraFullDays).replace(/^~/, '')})`;
    saveSub2 = `Before: ${formatNumber(b.mahPerDay, 1)} mAh/day (${formatDaysEstimate(b.fullDays)})`;
  } else if (savedMah < -0.05) {
    saveCls = 'saving-more';
    saveMain = `+${formatNumber(Math.abs(savedMah), 1)} mAh/day <span class="batt-tag mid">+${Math.abs(savedPct)}%</span>`;
    saveSub1 = `Faster than the global profile (${formatSleepLabel(b.sleepSeconds)})`;
    saveSub2 = `Global 24/7 usage would be ${formatNumber(b.mahPerDay, 1)} mAh/day`;
  }

  kpiEl.innerHTML = `
    <div class="power-kpi highlight">
      <span class="power-kpi-label">Estimated life</span>
      <div class="power-kpi-val">${nowMain}</div>
      <div class="power-kpi-sub">${nowSub1}</div>
      <div class="power-kpi-sub">${nowSub2}</div>
    </div>
    <div class="power-kpi">
      <span class="power-kpi-label">Total power usage</span>
      <div class="power-kpi-val">${formatNumber(t.mahPerDay, 1)} mAh/day</div>
      <div class="power-kpi-sub"><strong>${formatNumber(t.pctPerDay, 2)}%</strong> battery/day &bull; ${wakesTxt}</div>
      <div class="power-kpi-sub">Includes deep sleep &amp; self-discharge (1.6 mAh/day)</div>
    </div>
    <div class="power-kpi ${saveCls}">
      <span class="power-kpi-label">Savings with these settings</span>
      <div class="power-kpi-val">${saveMain}</div>
      <div class="power-kpi-sub">${saveSub1}</div>
      <div class="power-kpi-sub">${saveSub2}</div>
    </div>
  `;

  rowsEl.innerHTML = '';
  for (const pl of report.playlists || []) {
    const isScheduled = pl.sharePct > 0;
    const row = document.createElement('div');
    row.className = `pr-row ${pl.isActiveNow ? 'active-row' : ''} ${!isScheduled ? 'idle-row' : ''}`;

    const winTxt = pl.profile.activeWindowEnabled
      ? ` &bull; window ${pl.profile.windowStart}–${pl.profile.windowEnd}`
      : ' &bull; all day';
    const shareTxt = isScheduled
      ? `${formatNumber(pl.sharePct, 0)}% of the week (${formatNumber(pl.hoursPerDay, 1)} h/day)`
      : '0% scheduled';

    const barWidth = isScheduled ? Math.max(4, Math.min(100, pl.scheduled.powerSharePct)) : 0;
    const barLbl = isScheduled
      ? `${formatNumber(pl.scheduled.powerSharePct, 0)}% of total usage`
      : `Alone: ${formatDaysEstimate(pl.standalone.fullDays)}`;

    const mainMah = isScheduled
      ? `${formatNumber(pl.scheduled.mahPerDay, 1)} mAh/day`
      : `${formatNumber(pl.standalone.mahPerDay, 1)} mAh/day*`;

    let subHtml = '';
    if (isScheduled && pl.scheduled.savedMahPerDay > 0.05) {
      subHtml = `<div class="pr-sub saved">Saved ${formatNumber(pl.scheduled.savedMahPerDay, 1)} mAh/day</div>`;
    } else if (isScheduled && pl.scheduled.savedMahPerDay < -0.05) {
      subHtml = `<div class="pr-sub extra">+${formatNumber(Math.abs(pl.scheduled.savedMahPerDay), 1)} mAh/day vs. global</div>`;
    } else if (isScheduled) {
      subHtml = `<div class="pr-sub">Alone: ${formatDaysEstimate(pl.standalone.fullDays)}</div>`;
    } else {
      subHtml = `<div class="pr-sub">*if active full time</div>`;
    }

    row.innerHTML = `
      <div>
        <div class="pr-name-line">
          <span>${pl.name}</span>
          ${pl.isActiveNow ? '<span class="plugin-pill onscreen">ACTIVE NOW</span>' : ''}
          ${pl.isBooked ? '<span class="plugin-pill queued">BOOKED</span>' : ''}
          <span class="plugin-pill">${pl.hasCustomProfile ? 'Custom profile' : 'Global'}</span>
        </div>
        <div class="pr-meta">${formatSleepLabel(pl.profile.sleepSeconds)}${winTxt} &bull; ${shareTxt}</div>
      </div>
      <div class="pr-bar-wrap">
        <div class="pr-bar-track"><div class="pr-bar-fill" style="width:${barWidth}%"></div></div>
        <div class="pr-bar-lbl mono">${barLbl}</div>
      </div>
      <div class="pr-stats">
        <div class="pr-mah mono">${mainMah}</div>
        ${subHtml}
      </div>
      <button type="button" class="btn small btn-pr-edit">Edit</button>
    `;

    row.querySelector('.btn-pr-edit').addEventListener('click', () => {
      openPowerEditorForPlaylist(pl.id);
    });
    rowsEl.appendChild(row);
  }
}

async function refreshAll(updatePreview = true) {
  const [st, pl] = await Promise.all([api('GET', '/api/status'), api('GET', '/api/plugins')]);
  const prevSelected = selectedPluginId;
  currentStatus = st;
  pluginsList = pl.plugins;
  selectedPluginId = st.playback.activePluginId || pluginsList[0]?.id || null;

  const lanUrl = st.server.lanUrls[0]?.url || `http://localhost:${st.server.port}`;
  document.getElementById('serverMeta').textContent = `${st.server.lanUrls.length ? 'LAN sync' : 'Local only'}: ${lanUrl}  |  Plugins: ${st.pluginsCount}`;
  document.getElementById('selPlayback').value = st.playback.mode;

  const serverInput = document.getElementById('inpServerUrl');
  if (!serverInput.value && st.server.lanUrls.length) serverInput.value = lanUrl;

  renderPluginList();
  populatePowerUI();
  renderPowerReportCard();
  populateTuningForm(prevSelected !== selectedPluginId);
  renderDeviceTelemetry();
  updateSyncBanner();

  const curHash = st.activeFrame?.hash || null;
  if (updatePreview || prevSelected !== selectedPluginId || (curHash && curHash !== lastPreviewHash)) {
    lastPreviewHash = curHash;
    updatePreviewImage();
  }
}

async function scanPorts() {
  try {
    const res = await api('GET', '/api/usb/ports');
    const sel = document.getElementById('selPort');
    sel.innerHTML = '';
    if (res.ports.length === 0) {
      sel.innerHTML = '<option value="">No ports found</option>';
      document.getElementById('usbStatus').textContent = 'No serial port found.';
      return;
    }
    for (const p of res.ports) {
      const opt = document.createElement('option');
      opt.value = p.path;
      opt.textContent = `${p.path} — ${p.friendlyName}${p.likelyEsp32 ? ' [ESP32]' : ''}`;
      sel.appendChild(opt);
    }
    document.getElementById('usbStatus').textContent = `Found ${res.ports.length} serial port(s).`;
  } catch (err) {
    document.getElementById('usbStatus').textContent = `Port scan failed: ${err.message}`;
  }
}

document.getElementById('btnPrev').addEventListener('click', async () => {
  toast('Previous plugin...');
  await api('POST', '/api/playlist/step', { direction: -1 });
  await refreshAll(true);
  toast('Ready! Press the button or wait for sync.');
});

document.getElementById('btnNext').addEventListener('click', async () => {
  toast('Next plugin...');
  await api('POST', '/api/playlist/step', { direction: 1 });
  await refreshAll(true);
  toast('Ready! Press the button or wait for sync.');
});

document.getElementById('btnRender').addEventListener('click', async () => {
  if (!selectedPluginId) return;
  toast('Rendering a new frame...');
  await api('POST', `/api/plugins/${encodeURIComponent(selectedPluginId)}/render`);
  await refreshAll(true);
  toast('New frame ready!');
});

document.getElementById('btnClean').addEventListener('click', async () => {
  await api('POST', '/api/device/clean');
  await refreshAll(false);
  toast('Display cleaning scheduled for the next sync.');
});

document.getElementById('chkRaw').addEventListener('change', updatePreviewImage);

document.getElementById('btnReload').addEventListener('click', async () => {
  await api('POST', '/api/plugins/reload');
  await refreshAll(true);
  toast('Plugins reloaded');
});

document.getElementById('selPlaylist').addEventListener('change', async (e) => {
  const id = e.target.value;
  try {
    toast('Switching playlists...');
    await api('POST', `/api/playlists/${encodeURIComponent(id)}/select`, { activateFirst: true });
    lastTuningPluginId = null;
    await refreshAll(true);
    const pl = getActivePlaylistObj();
    toast(`Active playlist: ${pl.name} (${pl.items.length} plugins)`);
  } catch (err) {
    toast(`Error: ${err.message}`);
  }
});

document.getElementById('btnToggleNewPl').addEventListener('click', () => {
  const box = document.getElementById('newPlaylistBox');
  box.hidden = !box.hidden;
  if (!box.hidden) {
    const inp = document.getElementById('inpNewPlName');
    inp.value = '';
    inp.focus();
  }
});

document.getElementById('btnCancelPl').addEventListener('click', () => {
  document.getElementById('newPlaylistBox').hidden = true;
});

async function createNewEmptyPlaylist() {
  const inp = document.getElementById('inpNewPlName');
  const name = inp.value.trim();
  if (!name) {
    toast('Enter a playlist name');
    return;
  }
  try {
    const res = await api('POST', '/api/playlists', { name, items: [], activate: true });
    document.getElementById('newPlaylistBox').hidden = true;
    inp.value = '';
    await refreshAll(false);
    toast(`Created empty playlist "${res.playlist.name}"!`);
  } catch (err) {
    toast(`Error: ${err.message}`);
  }
}

document.getElementById('btnCreatePl').addEventListener('click', createNewEmptyPlaylist);
document.getElementById('inpNewPlName').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    createNewEmptyPlaylist();
  } else if (e.key === 'Escape') {
    document.getElementById('newPlaylistBox').hidden = true;
  }
});

document.getElementById('btnDeletePl').addEventListener('click', async () => {
  const activePl = getActivePlaylistObj();
  if (!confirm(`Delete playlist "${activePl.name}"? (Your plugins will remain installed)`)) return;
  try {
    await api('DELETE', `/api/playlists/${encodeURIComponent(activePl.id)}`);
    await refreshAll(true);
    toast(`Deleted playlist "${activePl.name}"`);
  } catch (err) {
    toast(`Error: ${err.message}`);
  }
});

document.getElementById('selPlayback').addEventListener('change', async () => {
  await api('POST', '/api/playlist', { mode: document.getElementById('selPlayback').value });
  await refreshAll(false);
  toast('Playback mode saved.');
});

for (const tab of document.querySelectorAll('#powerScopeTabs .scope-tab')) {
  tab.addEventListener('click', () => {
    activePowerScope = tab.dataset.scope;
    populatePowerUI(true);
  });
}

document.getElementById('selPowerPlaylist').addEventListener('change', (e) => {
  selectedPowerPlaylistId = e.target.value;
  populatePowerUI(true);
});

document.getElementById('chkUsePlPower').addEventListener('change', (e) => {
  document.getElementById('powerControlsBox').classList.toggle('disabled-box', !e.target.checked);
  const pl = getSelectedPowerPlaylistObj();
  commitPowerProfile(
    e.target.checked
      ? `Custom power profile enabled for "${pl.name}"`
      : `"${pl.name}" now uses the global power profile`
  );
});

const rngSleepEl = document.getElementById('rngSleep');
const sliderWrapEl = document.getElementById('sleepSliderWrap');
const hoverTipEl = document.getElementById('sleepHoverTip');

rngSleepEl.addEventListener('input', () => {
  const idx = Number(rngSleepEl.value);
  updatePowerSummaryUI();
  showSleepHoverTooltip(idx);
});

rngSleepEl.addEventListener('change', () => {
  const idx = Number(rngSleepEl.value);
  const step = SLEEP_STEPS[idx];
  const scopeTxt = activePowerScope === 'playlist' ? ` for "${getSelectedPowerPlaylistObj().name}"` : '';
  commitPowerProfile(`Sleep interval${scopeTxt} set to ${step.label}`);
});

sliderWrapEl.addEventListener('mousemove', (e) => {
  const rect = rngSleepEl.getBoundingClientRect();
  if (rect.width <= 0) return;
  const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const hoverIdx = Math.round(rel * (SLEEP_STEPS.length - 1));
  showSleepHoverTooltip(hoverIdx);
});

sliderWrapEl.addEventListener('mouseleave', () => {
  hoverTipEl.hidden = true;
});

document.getElementById('chkActiveWindow').addEventListener('change', (e) => {
  updatePowerSummaryUI();
  commitPowerProfile(
    e.target.checked
      ? `Active hours enabled (${document.getElementById('inpWinStart').value}–${document.getElementById('inpWinEnd').value})`
      : 'Active hours disabled (updates all day)'
  );
});

for (const id of ['inpWinStart', 'inpWinEnd']) {
  document.getElementById(id).addEventListener('change', () => {
    updatePowerSummaryUI();
    clearTimeout(powerSaveTimer);
    powerSaveTimer = setTimeout(() => {
      commitPowerProfile(`Active hours updated (${document.getElementById('inpWinStart').value}–${document.getElementById('inpWinEnd').value})`);
    }, 150);
  });
}

// Auto-adaptive C++17 engine replaces manual contrast/threshold/dither sliders
document.getElementById('txtConfig').addEventListener('input', (e) => {
  autoResizeTextarea(e.target);
  try {
    draftConfig = JSON.parse(e.target.value);
  } catch {
    // wait for valid JSON
  }
});

document.getElementById('btnApplyTuning').addEventListener('click', async () => {
  if (!selectedPluginId) return;
  try {
    const rawTxt = document.getElementById('txtConfig').value.trim();
    const config = rawTxt ? JSON.parse(rawTxt) : draftConfig;
    const settings = {
      refreshSeconds: Number(document.getElementById('inpPluginRefresh').value),
    };
    toast('Saving and rendering...');
    await api('PUT', `/api/plugins/${encodeURIComponent(selectedPluginId)}/config`, {
      config,
      settings,
      render: true,
    });
    lastTuningPluginId = null;
    await refreshAll(true);
    toast('Settings saved and new frame ready!');
  } catch (err) {
    toast(`Error: ${err.message}`);
  }
});

document.getElementById('btnScanPorts').addEventListener('click', scanPorts);

document.getElementById('btnProvision').addEventListener('click', async () => {
  const port = document.getElementById('selPort').value;
  const ssid = document.getElementById('inpSsid').value.trim();
  const pass = document.getElementById('inpPass').value;
  const server = document.getElementById('inpServerUrl').value.trim();
  if (!port || !ssid || !server) {
    toast('Enter the port, SSID and server URL');
    return;
  }
  try {
    document.getElementById('usbStatus').textContent = `Sending configuration to ${port}...`;
    const res = await api('POST', '/api/usb/provision', { port, ssid, pass, server });
    document.getElementById('usbStatus').textContent = `OK: ${JSON.stringify(res.response)}`;
    toast('Wi-Fi and server URL saved!');
  } catch (err) {
    document.getElementById('usbStatus').textContent = `Error: ${err.message}`;
    toast(`Provisioning failed: ${err.message}`);
  }
});

// ============================================================================
// PLAYLIST BOOKING / SCHEDULING POPUP MODAL
// ============================================================================

const ruleFlags = {
  useTime: true,
  useWeekdays: false,
  useMonthDays: false,
  useYearRange: false,
  usePeriod: false,
};
let selectedDows = new Set([1, 2, 3, 4, 5]);
let checkDebounce = null;
let editingBookingId = null;
let cachedSchedules = [];

function setEditingBooking(booking = null) {
  editingBookingId = booking ? booking.id : null;
  const banner = document.getElementById('editBookingBanner');
  const label = document.getElementById('editBookingLabel');
  const saveBtn = document.getElementById('btnSaveBooking');

  if (!booking) {
    banner.hidden = true;
    saveBtn.textContent = 'Book time';
    renderSchedulesList(cachedSchedules);
    return;
  }

  banner.hidden = false;
  label.textContent = `Editing booking: "${booking.playlistName}" (${booking.summary})`;
  saveBtn.textContent = 'Save changes';

  // Populate form fields from booking (works for both 'custom' and legacy types!)
  document.getElementById('selSchedPl').value = booking.playlistId;
  updateSchedFormPowerNote();

  const isCustom = booking.type === 'custom';
  ruleFlags.useTime = isCustom ? Boolean(booking.useTime) : booking.type !== 'period';
  ruleFlags.useWeekdays = isCustom ? Boolean(booking.useWeekdays) : booking.type === 'weekly';
  ruleFlags.useMonthDays = isCustom ? Boolean(booking.useMonthDays) : booking.type === 'monthly';
  ruleFlags.useYearRange = isCustom ? Boolean(booking.useYearRange) : booking.type === 'yearly';
  ruleFlags.usePeriod = isCustom ? Boolean(booking.usePeriod) : booking.type === 'period';

  if (booking.startTime) document.getElementById('inpSchedStartTime').value = booking.startTime;
  if (booking.endTime) document.getElementById('inpSchedEndTime').value = booking.endTime;

  if (Array.isArray(booking.daysOfWeek) && booking.daysOfWeek.length > 0) {
    selectedDows = new Set(booking.daysOfWeek.map(Number));
  }
  for (const btn of document.querySelectorAll('#dowPicker .dow-btn')) {
    btn.classList.toggle('active', selectedDows.has(Number(btn.dataset.dow)));
  }

  if (booking.dayOfMonthStart != null) document.getElementById('inpMonthDayStart').value = booking.dayOfMonthStart;
  if (booking.dayOfMonthEnd != null) document.getElementById('inpMonthDayEnd').value = booking.dayOfMonthEnd;

  if (booking.startDay != null) document.getElementById('inpYearStartDay').value = booking.startDay;
  if (booking.startMonth != null) document.getElementById('selYearStartMonth').value = String(booking.startMonth);
  if (booking.endDay != null) document.getElementById('inpYearEndDay').value = booking.endDay;
  if (booking.endMonth != null) document.getElementById('selYearEndMonth').value = String(booking.endMonth);

  if (booking.startDateTime) document.getElementById('inpPeriodStart').value = booking.startDateTime.slice(0, 16);
  if (booking.endDateTime) document.getElementById('inpPeriodEnd').value = booking.endDateTime.slice(0, 16);

  renderRuleCardsState();
  renderSchedulesList(cachedSchedules);
  document.getElementById('scheduleForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  runLiveBookingCheck();
}

function todayDateInputStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function defaultDateTimeLocal(hoursAhead = 0) {
  const d = new Date(Date.now() + hoursAhead * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

function renderRuleCardsState() {
  for (const card of document.querySelectorAll('.rule-card[data-rule]')) {
    const key = card.dataset.rule;
    const isActive = Boolean(ruleFlags[key]);
    card.classList.toggle('active', isActive);
    card.classList.toggle('ignored', !isActive);

    const btn = card.querySelector('.rule-toggle');
    if (btn) {
      btn.classList.toggle('active', isActive);
      btn.textContent = isActive ? 'Active ✓' : 'Ignore';
    }
    const note = card.querySelector('.rule-note');
    if (note) {
      if (!note.dataset.activeText) note.dataset.activeText = note.textContent;
      note.textContent = isActive ? note.dataset.activeText : note.dataset.ignoredText;
    }
  }
}

function buildBookingDraft() {
  const playlistId = document.getElementById('selSchedPl').value;
  return {
    playlistId,
    type: 'custom',
    useTime: ruleFlags.useTime,
    startTime: document.getElementById('inpSchedStartTime').value,
    endTime: document.getElementById('inpSchedEndTime').value,
    useWeekdays: ruleFlags.useWeekdays,
    daysOfWeek: [...selectedDows].sort(),
    useMonthDays: ruleFlags.useMonthDays,
    dayOfMonthStart: Number(document.getElementById('inpMonthDayStart').value || 1),
    dayOfMonthEnd: Number(document.getElementById('inpMonthDayEnd').value || 1),
    useYearRange: ruleFlags.useYearRange,
    startDay: Number(document.getElementById('inpYearStartDay').value || 1),
    startMonth: Number(document.getElementById('selYearStartMonth').value || 12),
    endDay: Number(document.getElementById('inpYearEndDay').value || 26),
    endMonth: Number(document.getElementById('selYearEndMonth').value || 12),
    usePeriod: ruleFlags.usePeriod,
    startDateTime: document.getElementById('inpPeriodStart').value,
    endDateTime: document.getElementById('inpPeriodEnd').value,
  };
}

function renderTimelineSlots(slots) {
  const bar = document.getElementById('timelineBar');
  const legend = document.getElementById('timelineLegend');
  bar.innerHTML = '';
  legend.innerHTML = '';

  if (!slots || slots.length === 0) {
    legend.innerHTML = '<span class="small-note" style="margin:0">All day available.</span>';
    return;
  }

  for (const s of slots) {
    const leftPct = (s.startMin / 1440) * 100;
    const widthPct = Math.max(1.2, ((s.endMin - s.startMin) / 1440) * 100);
    const el = document.createElement('div');
    el.className = 'timeline-slot';
    el.style.left = `${leftPct}%`;
    el.style.width = `${widthPct}%`;
    el.title = `${s.playlistName}: ${s.startLabel}–${s.endLabel} (${s.summary})`;
    el.textContent = widthPct >= 11 ? s.playlistName : '';
    bar.appendChild(el);

    const chip = document.createElement('span');
    chip.className = 'legend-chip';
    chip.textContent = `${s.startLabel}–${s.endLabel}: ${s.playlistName}`;
    legend.appendChild(chip);
  }
}

function updateSchedFormPowerNote() {
  const noteEl = document.getElementById('schedPlPowerNote');
  if (!noteEl) return;
  const plId = document.getElementById('selSchedPl').value;
  const pl = (currentStatus?.playback?.playlists || []).find((x) => x.id === plId);
  if (!pl) {
    noteEl.textContent = '';
    return;
  }
  const summary = formatPlaylistPowerSummary(pl);
  noteEl.textContent = `Power profile for "${pl.name}": ${summary.text}`;
}

function renderSchedulesList(schedules) {
  cachedSchedules = schedules;
  const listEl = document.getElementById('schedList');
  document.getElementById('schedCountLbl').textContent = String(schedules.length);
  if (schedules.length === 0) {
    listEl.innerHTML = '<div class="small-note" style="margin:0">No bookings yet.</div>';
    return;
  }
  const pls = currentStatus?.playback?.playlists || [];
  listEl.innerHTML = schedules
    .map((s) => {
      const plObj = pls.find((x) => x.id === s.playlistId);
      const pInfo = formatPlaylistPowerSummary(plObj);
      return `
      <div class="sched-item ${s.isActiveNow ? 'active-now' : ''} ${editingBookingId === s.id ? 'editing' : ''}">
        <div>
          <div class="sched-item-title">
            <span>${s.playlistName}</span>
            ${s.isActiveNow ? '<span class="plugin-pill onscreen">ACTIVE NOW</span>' : ''}
            ${editingBookingId === s.id ? '<span class="plugin-pill queued">EDITING</span>' : ''}
          </div>
          <div class="sched-item-sub">${s.summary}</div>
          <div class="sched-item-power">Power: <strong>${pInfo.text}</strong></div>
        </div>
        <div class="sched-item-actions">
          <button type="button" class="btn small btn-power-sched" data-pl-id="${s.playlistId}" title="Edit power profile for this playlist">Power</button>
          <button type="button" class="btn small btn-edit-sched" data-id="${s.id}">Edit</button>
          <button type="button" class="btn small btn-del-sched" data-id="${s.id}">Delete</button>
        </div>
      </div>
    `;
    })
    .join('');

  for (const btn of listEl.querySelectorAll('.btn-power-sched')) {
    btn.addEventListener('click', () => {
      openPowerEditorForPlaylist(btn.dataset.plId);
    });
  }

  for (const btn of listEl.querySelectorAll('.btn-edit-sched')) {
    btn.addEventListener('click', () => {
      const found = cachedSchedules.find((x) => x.id === btn.dataset.id);
      if (found) setEditingBooking(found);
    });
  }

  for (const btn of listEl.querySelectorAll('.btn-del-sched')) {
    btn.addEventListener('click', async () => {
      try {
        if (editingBookingId === btn.dataset.id) setEditingBooking(null);
        await api('DELETE', `/api/schedules/${encodeURIComponent(btn.dataset.id)}`);
        toast('Booking removed');
        await loadScheduleModalData();
        await refreshAll(true);
      } catch (err) {
        toast(`Error: ${err.message}`);
      }
    });
  }
}

async function runLiveBookingCheck() {
  const checkBox = document.getElementById('schedCheckBox');
  const saveBtn = document.getElementById('btnSaveBooking');
  const previewDate = document.getElementById('inpTimelineDate').value || todayDateInputStr();
  const booking = buildBookingDraft();

  try {
    const res = await api('POST', '/api/schedules/check', {
      booking,
      previewDate,
      ignoreId: editingBookingId,
    });
    renderTimelineSlots(res.reservedSlots);

    if (res.conflicts && res.conflicts.length > 0) {
      const c = res.conflicts[0];
      checkBox.className = 'sched-check-box conflict';
      checkBox.textContent = `Overlaps with "${c.playlistName}" (${c.summary}) — conflict on ${c.firstOverlapDate} at ${c.overlapWindow}. Choose another time.`;
      saveBtn.disabled = true;
    } else if (!res.valid) {
      checkBox.className = 'sched-check-box conflict';
      checkBox.textContent = res.error || 'Invalid time range';
      saveBtn.disabled = true;
    } else {
      checkBox.className = 'sched-check-box ok';
      checkBox.textContent = editingBookingId
        ? `Available for update: ${res.summary}`
        : `Available for booking: ${res.summary}`;
      saveBtn.disabled = false;
    }
  } catch (err) {
    checkBox.className = 'sched-check-box conflict';
    checkBox.textContent = err.message;
    saveBtn.disabled = true;
  }
}

function scheduleLiveCheck() {
  clearTimeout(checkDebounce);
  checkDebounce = setTimeout(runLiveBookingCheck, 160);
}

async function loadScheduleModalData() {
  const dateInput = document.getElementById('inpTimelineDate');
  if (!dateInput.value) dateInput.value = todayDateInputStr();

  const data = await api('GET', `/api/schedules?date=${encodeURIComponent(dateInput.value)}`);
  document.getElementById('chkSchedEnabled').checked = Boolean(data.scheduleEnabled);

  const pls = currentStatus?.playback?.playlists || [];
  const activePlId = currentStatus?.playback?.activePlaylistId;

  const populateSelect = (el, selectedVal) => {
    const prev = el.value;
    el.innerHTML = '';
    for (const pl of pls) {
      const opt = document.createElement('option');
      opt.value = pl.id;
      opt.textContent = `${pl.name} (${pl.items.length} plugins)`;
      el.appendChild(opt);
    }
    el.value = selectedVal || prev || pls[0]?.id || '';
  };

  populateSelect(document.getElementById('selFallbackPl'), data.fallbackPlaylistId);
  populateSelect(document.getElementById('selSchedPl'), document.getElementById('selSchedPl').value || activePlId);
  updateSchedFormPowerNote();

  renderTimelineSlots(data.reservedSlots);
  renderSchedulesList(data.schedules);
  await runLiveBookingCheck();
}

document.getElementById('btnOpenSchedule').addEventListener('click', async () => {
  const modal = document.getElementById('scheduleModal');
  document.getElementById('inpTimelineDate').value = todayDateInputStr();
  if (!document.getElementById('inpPeriodStart').value) {
    document.getElementById('inpPeriodStart').value = defaultDateTimeLocal(0);
    document.getElementById('inpPeriodEnd').value = defaultDateTimeLocal(24);
  }
  // Pre-select whichever playlist user is currently viewing in dropdown
  setEditingBooking(null);
  document.getElementById('selSchedPl').value = '';
  renderRuleCardsState();
  modal.hidden = false;
  await loadScheduleModalData();
});

document.getElementById('btnCloseSchedule').addEventListener('click', () => {
  setEditingBooking(null);
  document.getElementById('scheduleModal').hidden = true;
});

document.getElementById('btnCancelEditBooking').addEventListener('click', () => {
  setEditingBooking(null);
  runLiveBookingCheck();
});

document.getElementById('scheduleModal').addEventListener('click', (e) => {
  if (e.target.id === 'scheduleModal') {
    setEditingBooking(null);
    document.getElementById('scheduleModal').hidden = true;
  }
});

for (const btn of document.querySelectorAll('[data-rule-toggle]')) {
  btn.addEventListener('click', () => {
    const key = btn.dataset.ruleToggle;
    ruleFlags[key] = !ruleFlags[key];
    renderRuleCardsState();
    scheduleLiveCheck();
  });
}

for (const btn of document.querySelectorAll('#dowPicker .dow-btn')) {
  btn.addEventListener('click', () => {
    const d = Number(btn.dataset.dow);
    if (selectedDows.has(d)) selectedDows.delete(d);
    else selectedDows.add(d);
    btn.classList.toggle('active', selectedDows.has(d));
    scheduleLiveCheck();
  });
}

for (const id of [
  'selSchedPl',
  'inpSchedStartTime',
  'inpSchedEndTime',
  'inpMonthDayStart',
  'inpMonthDayEnd',
  'inpYearStartDay',
  'selYearStartMonth',
  'inpYearEndDay',
  'selYearEndMonth',
  'inpPeriodStart',
  'inpPeriodEnd',
  'inpTimelineDate',
]) {
  document.getElementById(id).addEventListener('input', scheduleLiveCheck);
  document.getElementById(id).addEventListener('change', scheduleLiveCheck);
}

document.getElementById('selSchedPl').addEventListener('change', updateSchedFormPowerNote);
document.getElementById('btnSchedPlPower').addEventListener('click', () => {
  const plId = document.getElementById('selSchedPl').value;
  if (plId) openPowerEditorForPlaylist(plId);
});

document.getElementById('chkSchedEnabled').addEventListener('change', async (e) => {
  await api('POST', '/api/schedules/settings', { scheduleEnabled: e.target.checked });
  await refreshAll(true);
  toast(e.target.checked ? 'Schedule enabled' : 'Schedule paused');
});

document.getElementById('selFallbackPl').addEventListener('change', async (e) => {
  await api('POST', '/api/schedules/settings', { fallbackPlaylistId: e.target.value });
  await refreshAll(false);
  toast('Default playlist updated');
});

document.getElementById('scheduleForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const booking = buildBookingDraft();
    if (editingBookingId) {
      const res = await api('PUT', `/api/schedules/${encodeURIComponent(editingBookingId)}`, booking);
      setEditingBooking(null);
      toast(`Updated: ${res.booking.playlistName} (${res.booking.summary})`);
    } else {
      const res = await api('POST', '/api/schedules', booking);
      toast(`Booked: ${res.booking.playlistName} (${res.booking.summary})`);
    }
    await loadScheduleModalData();
    await refreshAll(true);
  } catch (err) {
    toast(`Could not save: ${err.message}`);
    await runLiveBookingCheck();
  }
});

refreshAll(true).catch((err) => toast(err.message));
setInterval(() => refreshAll(false).catch(() => {}), 5000);
setInterval(updateSyncBanner, 1000);
