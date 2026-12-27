let currentStatus = null;
let pluginsList = [];
let selectedPluginId = null;
let lastTuningPluginId = null;

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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

const BLANK_EPAPER_SVG =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480">' +
      '<rect width="800" height="480" fill="#f4f3ee"/>' +
      '<rect x="28" y="28" width="744" height="424" rx="18" fill="none" stroke="#141413" stroke-width="3" stroke-dasharray="10 10"/>' +
      '<text x="400" y="220" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="800" fill="#141413">Blank Plugin Space</text>' +
      '<text x="400" y="262" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#52524c">This profile has 0 plugins yet. Push or add plugins here.</text>' +
    '</svg>'
  );

function updatePreviewImage() {
  const img = document.getElementById('previewImg');
  if (!selectedPluginId || pluginsList.length === 0) {
    if (img) img.src = BLANK_EPAPER_SVG;
    return;
  }
  const useRaw = document.getElementById('chkRaw').checked;
  const endpoint = useRaw ? 'raw.png' : 'preview.png';
  img.src = `/api/plugins/${encodeURIComponent(selectedPluginId)}/${endpoint}?t=${Date.now()}`;
}

function getPrimaryDevice() {
  const devices = currentStatus?.devices || [];
  return devices.length > 0 ? devices[0] : null;
}

const SLEEP_STEPS = [
  { sec: 20, label: '20 sek', major: true },
  { sec: 30, label: '30 sek', major: false },
  { sec: 60, label: '1 min', major: false },
  { sec: 120, label: '2 min', major: false },
  { sec: 300, label: '5 min', major: true },
  { sec: 600, label: '10 min', major: false },
  { sec: 900, label: '15 min', major: false },
  { sec: 1800, label: '30 min', major: false },
  { sec: 3600, label: '1 time', major: true },
  { sec: 7200, label: '2 timer', major: false },
  { sec: 10800, label: '3 timer', major: false },
  { sec: 21600, label: '6 timer', major: false },
  { sec: 43200, label: '12 timer', major: true },
  { sec: 86400, label: '1 dag', major: false },
  { sec: 172800, label: '2 dage', major: false },
  { sec: 259200, label: '3 dage', major: false },
  { sec: 432000, label: '5 dage', major: false },
  { sec: 604800, label: '7 dage', major: true },
];

let activePowerScope = null; // auto-detected on first load: 'playlist' if active playlist has custom profile, else 'global'
let selectedPowerPlaylistId = null;
let powerSaveTimer = null;

function formatSleepLabel(sec) {
  const s = Number(sec || 300);
  if (s < 60) return `${s} sek`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) {
    const h = Number((s / 3600).toFixed(1));
    return `${h} ${h === 1 ? 'time' : 'timer'}`;
  }
  const d = Number((s / 86400).toFixed(1));
  return `${d} ${d === 1 ? 'dag' : 'dage'}`;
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
  if (days < 2) return `${Math.max(1, Math.round(days * 24))} timer`;
  if (days < 45) return `~${Math.round(days)} dage`;
  const months = Number((days / 30.4).toFixed(1));
  if (months < 18) return `~${String(months).replace('.', ',')} mdr`;
  return `~1,5+ år`;
}

function formatDaNumber(num, decimals = 1) {
  return Number(num || 0).toFixed(decimals).replace('.', ',');
}

function formatShortDaDate(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('da-DK', { day: 'numeric', month: 'short', year: 'numeric' });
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

  let rating = { text: 'Høj hyppighed', cls: 'low' };
  if (fullDays >= 90) rating = { text: 'Maks. batteri', cls: 'high' };
  else if (fullDays >= 25) rating = { text: 'God balance', cls: 'mid' };

  return {
    fullDays,
    fullText: fmtDuration(fullDays),
    remainingText: remainingDays ? fmtDuration(remainingDays) : null,
    curPct,
    wakesPerDay: wakesPerDay < 1 ? `${(wakesPerDay * 7).toFixed(1)} / uge` : `${Math.round(wakesPerDay)} / dag`,
    rating,
  };
}

function setLiveText(el, rawText) {
  if (!el) return;
  const finalTxt = window.INKDECK_T ? window.INKDECK_T(rawText) : rawText;
  if (el.textContent !== finalTxt) el.textContent = finalTxt;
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
    setLiveText(pill, 'Afventer enhed');
    setLiveText(textEl, 'Afventer første Wi-Fi sync fra din TRMNL OG.');
    setLiveText(cdEl, '');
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
      cdText = `Næste wake om ${h}t ${String(m).padStart(2, '0')}m`;
    } else if (secLeft > 0) {
      const m = Math.floor(secLeft / 60);
      const s = String(secLeft % 60).padStart(2, '0');
      cdText = `Næste wake om ${m}:${s}`;
    } else {
      cdText = 'Vågner / synker...';
    }
  }

  const hintEl = document.getElementById('sleepHint');
  if (hintEl) {
    if (dev.sleepingUntilWindow) {
      setLiveText(hintEl, `Strømspare-hvile aktiv udenfor opdateringsspændet — næste opdatering når spændet åbner.`);
    } else if (sleepChanged && deviceSec > configuredSec) {
      hintEl.innerHTML = `<strong style="color:#92400e">OBS:</strong> Ny søvntid (<b>${formatSleepLabel(configuredSec)}</b>) er gemt, men TRMNL OG sover stadig på sit gamle <b>${formatSleepLabel(deviceSec)}</b> interval. Tryk <b>1x kort på knappen bagpå TRMNL</b> for straks at skifte!`;
    } else if (sleepChanged) {
      setLiveText(hintEl, `Ny søvntid (${formatSleepLabel(configuredSec)}) træder i kraft ved næste synk.`);
    } else {
      const srcTxt = effProf.source === 'playlist' ? `playlist-profil "${effProf.playlistName}"` : 'generel profil';
      setLiveText(hintEl, `Bruger ${srcTxt}: ${formatSleepLabel(configuredSec)}${effProf.activeWindowEnabled ? ` (kun kl. ${effProf.windowStart}–${effProf.windowEnd})` : ''}.`);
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
    setLiveText(pill, pk.startedOnDeviceAt ? `Hurtig visning ${mm}:${ss}/${tm}:${ts}` : '1-min visning i kø');
    setLiveText(textEl, pk.startedOnDeviceAt
      ? `Viser "${pk.pluginName}" i 1 min (opdaterer hvert ${pk.stepSeconds}s) → vender tilbage til "${pk.previousPluginName}".`
      : `Hurtig visning klar for "${pk.pluginName}" (1 min · 20s optæller) → vender tilbage til "${pk.previousPluginName}". Tryk kort på bagknappen for straks-start.`);
    setLiveText(cdEl, cdText);
    return;
  }

  if (isPending) {
    banner.className = 'sync-banner queued';
    pill.className = 'sync-pill queued';
    setLiveText(pill, 'Klar i kø');
    setLiveText(textEl, sleepChanged && deviceSec > configuredSec
      ? `Klar til TRMNL OG (${formatSleepLabel(configuredSec)})! Tryk kort på bagknappen for straks-skift.`
      : `Klar til TRMNL OG! Tryk kort på bagknappen for straks-skift (ellers skifter den ved næste synk).`);
    setLiveText(cdEl, cdText);
  } else if (sleepChanged && deviceSec > configuredSec) {
    banner.className = 'sync-banner queued';
    pill.className = 'sync-pill queued';
    setLiveText(pill, `Venter på ${formatSleepLabel(configuredSec)}`);
    setLiveText(textEl, `Ny søvntid (${formatSleepLabel(configuredSec)}) er sat! Tryk kort på bagknappen på TRMNL OG for at vække den fra det gamle ${formatSleepLabel(deviceSec)} sleep.`);
    setLiveText(cdEl, cdText);
  } else {
    banner.className = 'sync-banner live';
    pill.className = 'sync-pill live';
    setLiveText(pill, 'Vises på skærm nu');
    setLiveText(textEl, `TRMNL OG viser "${dev.displayedPluginName || onScreenId || activeId}" (${formatSleepLabel(deviceSec || configuredSec)}).`);
    setLiveText(cdEl, cdText);
  }
}

async function peekPlugin(pluginId, pluginName) {
  try {
    toast(`Starter 1 min hurtig visning af ${pluginName}...`);
    await api('POST', `/api/plugins/${encodeURIComponent(pluginId)}/peek`, {
      durationSeconds: 60,
      stepSeconds: 20,
      render: true,
    });
    await refreshAll(true);
    toast(`${pluginName} klar i 1 min (20s optæller)! Tryk kort på TRMNL-knappen for straks-visning.`);
  } catch (err) {
    toast(`Fejl: ${err.message}`);
  }
}

async function activatePlugin(pluginId, pluginName) {
  try {
    toast(`Skifter til ${pluginName}...`);
    await api('POST', `/api/plugins/${encodeURIComponent(pluginId)}/activate`, {
      refreshMode: 'full',
      render: true,
    });
    await refreshAll(true);
    toast(`${pluginName} klar! Tryk kort på TRMNL-knappen eller vent på næste sync.`);
  } catch (err) {
    toast(`Fejl: ${err.message}`);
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
    schedBtn.textContent = scCount > 0 ? `Planlæg (${scCount})` : 'Planlæg';
  }
  if (bookingBanner) {
    const ab = currentStatus?.playback?.activeBooking;
    if (ab && currentStatus?.playback?.scheduleEnabled) {
      bookingBanner.hidden = false;
      bookingBanner.textContent = `Aktiv tidsplan nu: "${ab.playlistName}" (${ab.summary})`;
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

function renderFairDeckPanel() {
  const rot = currentStatus?.rotation;
  const sum = rot?.activeSummary;
  const box = document.getElementById('fairDeckBox');
  if (!box || !sum) return;

  const titleEl = document.getElementById('fdTitle');
  const badgeEl = document.getElementById('fdBadge');
  const fillEl = document.getElementById('fdBarFill');
  const nextEl = document.getElementById('fdNext');
  const selMode = document.getElementById('selRotationMode');
  const chkPace = document.getElementById('chkAutoPace');
  const lblPace = document.getElementById('lblAutoPace');

  const modeLabel = sum.mode === 'round-robin' ? 'Sekventiel' : 'Fair Deck';
  if (titleEl) titleEl.textContent = `${modeLabel} · Cyklus ${sum.cycle} (${sum.fairnessPct}% fair)`;
  if (badgeEl) badgeEl.textContent = `${sum.seenCount}/${sum.total} set`;
  if (fillEl) fillEl.style.width = `${sum.coveragePct}%`;

  if (nextEl) {
    if (sum.nextQueue && sum.nextQueue.length > 0) {
      const names = sum.nextQueue.slice(0, 3).map((id) => {
        const p = pluginsList.find((x) => x.id === id);
        return p ? p.manifest.name : id;
      });
      const unseenNote = sum.unseenEverIds?.length
        ? ` · ${sum.unseenEverIds.length} ikke vist endnu`
        : '';
      nextEl.textContent = `Næste i kø: ${names.join(' → ')}${unseenNote}`;
    } else {
      nextEl.textContent = 'Tilføj plugins for at starte rotation.';
    }
  }
  if (selMode) selMode.value = rot.mode || 'fair-deck';
  if (chkPace) chkPace.checked = Boolean(rot.autoPaceInWindow);
  if (lblPace) {
    if (sum.autoPaceInWindow && sum.pacedSleepSeconds) {
      lblPace.textContent = `Auto-tilpas aktiv: ${formatSleepLabel(sum.pacedSleepSeconds)} pr. plugin i vinduet`;
    } else {
      lblPace.textContent = 'Auto-tilpas tempo så hele playlisten ses i hvert booking-vindue (bevarer 1t batteri når fra)';
    }
  }
}

function renderPluginList() {
  renderPlaylistDropdown();
  renderFairDeckPanel();

  const container = document.getElementById('pluginList');
  const emptyBox = document.getElementById('emptyPlaylistNotice');
  container.innerHTML = '';

  const activePl = getActivePlaylistObj();
  const playlist = activePl.items || [];
  const dev = getPrimaryDevice();
  const onScreenId = dev?.displayedPluginId || '';
  const pending = currentStatus?.playback?.pendingActivation;

  if (pluginsList.length === 0) {
    emptyBox.hidden = false;
    emptyBox.innerHTML = `<strong>This profile starts with a blank plugin view (0 plugins).</strong><br/>Any plugins pushed or created while using this profile are stored privately in its own isolated <code class="mono">plugins/</code> folder and will never appear in other profiles.`;
    const tEl = document.getElementById('activeTitle');
    const sEl = document.getElementById('activeStats');
    if (tEl) tEl.textContent = 'No plugins yet';
    if (sEl) sEl.textContent = '800×480 | 0 plugins';
    updatePreviewImage();
  } else if (playlist.length === 0) {
    emptyBox.hidden = false;
    emptyBox.innerHTML = `Playlisten <strong>${escHtml(activePl.name)}</strong> (id: <code class="mono">${escHtml(activePl.id)}</code>) er tom. Sæt kryds ved eksisterende plugins herunder, eller bed mig placere nye plugins i <strong>${escHtml(activePl.name)}</strong>!`;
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
      divLbl.textContent = `Øvrige plugins (ikke i "${activePl.name}")`;
      container.appendChild(divLbl);
    }

    const isOnScreen = onScreenId === p.id && (!pending || !p.isActive);
    const isQueued = p.isActive && (pending || (onScreenId && onScreenId !== p.id));

    const div = document.createElement('div');
    div.className = `plugin-item ${p.isActive ? 'active' : ''}`;

    const statusBadge = isQueued
      ? `<span class="plugin-pill queued">NÆSTE PÅ SKÆRM</span>`
      : isOnScreen
        ? `<span class="plugin-pill onscreen">PÅ SKÆRM NU</span>`
        : '';

    const adProfile = p.lastRender?.stats?.adaptive?.profile;
    const shortProfileMap = {
      TEXT_QR_UI: 'auto · 1-bit tekst',
      MANGA_INK: 'auto · 1-bit manga',
      HYBRID_UI_MEDIA: 'auto · 4-gray hybrid',
      GRAPHIC_VECTOR: 'auto · 4-gray vektor',
      GENERATIVE_SHADER: 'auto · 4-gray shader',
      PHOTO_PORTRAIT: 'auto · 4-gray foto',
    };
    const modePillTxt = shortProfileMap[adProfile] || `auto · ${p.effective.mode}`;

    const rotItems = currentStatus?.rotation?.activeSummary?.items || [];
    const rotInfo = inPlaylist ? rotItems.find((x) => x.id === p.id) : null;
    const rotBadge = rotInfo
      ? rotInfo.count === 0
        ? `<span class="plugin-pill unseen">IKKE VIST</span>`
        : rotInfo.isNext && !p.isActive
          ? `<span class="plugin-pill next-deck">NÆSTE I KØ</span>`
          : `<span class="plugin-pill seen-count">SET ${rotInfo.count}×</span>`
      : '';

    div.innerHTML = `
      <div class="plugin-main">
        <div class="plugin-top">
          <span class="plugin-name">${inPlaylist ? `#${plIndex + 1} ` : ''}${escHtml(p.manifest.name)}</span>
          <div class="plugin-badges">
            ${statusBadge}
            ${rotBadge}
            <span class="plugin-pill">${modePillTxt}</span>
          </div>
        </div>
        <div class="plugin-desc">${escHtml(p.manifest.description || p.id)}</div>
      </div>
      <div class="plugin-controls">
        <label class="pl-check">
          <input type="checkbox" class="chk-pl" ${inPlaylist ? 'checked' : ''} />
          <span>Med i "${escHtml(activePl.name)}"</span>
        </label>
        <div class="pl-actions">
          ${inPlaylist ? `<button class="icon-btn btn-up" title="Flyt op">&uarr;</button><button class="icon-btn btn-down" title="Flyt ned">&darr;</button>` : ''}
          <button class="icon-btn btn-peek" title="Hurtig visning i 1 min (opdaterer hvert 20. sek med optæller)">1 min</button>
          <button class="icon-btn show-btn btn-show">${p.isActive ? 'Aktiv' : 'Vis nu'}</button>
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
            ? `Tilføjede ${p.manifest.name} til "${activePl.name}"`
            : `Fjernede ${p.manifest.name} fra "${activePl.name}"`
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
    container.innerHTML = '<div class="small-note">Dette plugin har ingen ekstra konfigurationsfelter.</div>';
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
          <button type="button" class="btn small btn-geo">Find by</button>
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
        geoBox.innerHTML = '<div class="field-help">Søger efter by...</div>';
        try {
          const r = await api('GET', `/api/geocode?q=${encodeURIComponent(q)}`);
          if (!r.results.length) {
            geoBox.innerHTML = '<div class="field-help">Ingen by fundet — prøv et andet navn.</div>';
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
              toast(`Valgte ${item.name} — klik "Gem & Opdatér Skærm"!`);
            });
            geoBox.appendChild(btn);
          }
        } catch (err) {
          geoBox.innerHTML = `<div class="field-help">Søgning fejlede: ${err.message}</div>`;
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
        TEXT_QR_UI: 'Tekst / QR / UI',
        MANGA_INK: 'Manga / Screentone',
        HYBRID_UI_MEDIA: 'Hybrid UI + Billede/Art',
        GRAPHIC_VECTOR: 'Vektor / Grafik',
        GENERATIVE_SHADER: 'Generativ Shader',
        PHOTO_PORTRAIT: 'Foto / Portræt',
      };
      const lbl = profileLabels[ad.profile] || ad.profile;
      const shadesTxt = ad.bpp === 1
        ? '1-bit (2 skarpe nuancer)'
        : `2-bit (4 fysiske · ~${ad.perceivedShades} oplevede gråtoner)`;
      adBox.innerHTML =
        `<strong>Auto-profil:</strong> ${lbl} (${ad.confidence}% sikker)<br>` +
        `<strong>Nuancer:</strong> ${shadesTxt}<br>` +
        `<strong>Metode:</strong> ${ad.algorithm}<br>` +
        `<strong>C++17 analysetid:</strong> ${ad.elapsedMs} ms · Entropi ${ad.features?.entropy ?? '-'}`;
    } else {
      adBox.textContent =
        'Automatisk C++17 motor aktiv — analyserer næste render og vælger selv bedste nuancer og fejlspredning.';
    }
  }
  document.getElementById('inpPluginRefresh').value = p.effective.refreshSeconds;

  buildDynamicConfigForm(p);
}

function renderDeviceTelemetry() {
  const el = document.getElementById('deviceInfo');
  const d = getPrimaryDevice();
  if (!d) {
    const lan = currentStatus?.server?.lanUrls?.[0]?.url || 'http://192.168.x.x:8787';
    el.innerHTML = `<div style="grid-column:1/-1;color:#666">Afventer første sync fra TRMNL OG.<br>Server URL til enhed: <code class="mono">${lan}</code></div>`;
    return;
  }
  const rows = [
    ['Enhed', `${d.deviceName || 'InkDeck-OG'} (${d.deviceId})`],
    ['På skærm nu', d.displayedPluginName || d.displayedPluginId || '-'],
    ['Batteri', `${d.batteryPct ?? '?'}% (${d.batteryMv ?? '?'} mV)`],
    ['Wi-Fi RSSI', `${d.rssi ?? '?'} dBm`],
    ['Sync-interval', `${d.sleepSeconds ?? '?'} sek`],
    ['Total refreshes', `${d.totalRefreshes ?? 0} (fast streak: ${d.fastStreak ?? 0})`],
    ['Sidste sync', d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleTimeString('da-DK') : '-'],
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
        commitPowerProfile(`Søvntid sat til ${st.label}`);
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
      <strong>Est. batteri: ${est.fullText}</strong>
      <span class="batt-tag ${est.rating.cls}">${est.rating.text}</span>
    </div>
    <div class="small-note" style="margin-top:3px">
      ${est.remainingText ? `Med nuværende ${est.curPct}% batteri: <strong>${est.remainingText}</strong> &bull; ` : ''}
      Ca. <strong>${est.wakesPerDay}</strong> synk${winEnabled ? ` (kun kl. ${winStart}–${winEnd})` : ''}
    </div>
  `;

  const gainEl = document.getElementById('windowGainBadge');
  if (winEnabled && base24.fullDays > 0) {
    const pctGain = Math.round(((est.fullDays - base24.fullDays) / base24.fullDays) * 100);
    gainEl.textContent = pctGain > 2
      ? `Sparer strøm! +${pctGain}% længere batteritid end 24-timers opdatering.`
      : `Enheden hviler udenfor kl. ${winStart}–${winEnd}.`;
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
    <div><strong>${step.label}</strong> &middot; Batteri: <strong>${est.fullText}</strong></div>
    <div class="tip-sub">${est.remainingText ? `Nu (${est.curPct}%): ${est.remainingText} &middot; ` : ''}${est.wakesPerDay} &middot; ${est.rating.text}</div>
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
    const winTxt = p.activeWindowEnabled ? ` · kl. ${p.windowStart || '07:00'}–${p.windowEnd || '22:00'}` : '';
    return { isCustom: true, text: `Egen profil: ${sleepTxt}${winTxt}` };
  }
  const sleepTxt = formatSleepLabel(g.sleepSeconds);
  const winTxt = g.activeWindowEnabled ? ` · kl. ${g.windowStart || '07:00'}–${g.windowEnd || '22:00'}` : '';
  return { isCustom: false, text: `Generel profil: ${sleepTxt}${winTxt}` };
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
  toast(`Justerer strømprofil for "${pl.name}"`);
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
    customCount > 0 ? `Per playliste (${customCount})` : 'Per playliste';

  document.getElementById('lblUsePlPower').textContent = `Brug egen strømprofil for "${targetPl.name}"`;
  document.getElementById('powerSourcePill').textContent =
    eff.source === 'playlist' ? `Aktiv: ${eff.playlistName}` : 'Aktiv: Generelt';

  // Populate the power playlist selector without changing the active display playlist!
  const selPowerPl = document.getElementById('selPowerPlaylist');
  if (selPowerPl) {
    selPowerPl.innerHTML = '';
    for (const pl of pls) {
      const opt = document.createElement('option');
      opt.value = pl.id;
      const tags = [];
      if (pl.id === activePl.id) tags.push('aktiv nu');
      if (bookedIds.has(pl.id)) tags.push('booket');
      if (pl.powerProfile && pl.powerProfile.enabled) {
        tags.push(`egen: ${formatSleepLabel(pl.powerProfile.sleepSeconds)}`);
      } else {
        tags.push('generel');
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
      hintEl.textContent = 'Booket playliste — strømprofilen træder automatisk i kraft når bookingen bliver aktiv (skifter ikke skærmen nu).';
    } else if (!isActiveNow) {
      hintEl.textContent = 'Redigerer uden at skifte skærm — gemmes til når denne playliste vises.';
    } else if (isBooked) {
      hintEl.textContent = 'Aktiv og booket lige nu — ændringer gælder fra næste sync.';
    } else {
      hintEl.textContent = 'Aktiv playliste lige nu — ændringer gælder fra næste sync.';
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
      ? 'Vægtet over 7-dages tidsplan'
      : 'Baseret på aktiv playliste';

  const baseLabel =
    b.mode === 'unoptimized-global-24h'
      ? `Sammenlignet med generel (${formatSleepLabel(b.sleepSeconds)}) hele døgnet uden spænd`
      : `Sammenlignet med standard 5 min hele døgnet`;
  baseNote.textContent = baseLabel;

  // KPI 1: Hvad den vil holde NU
  const hasCur = curPct != null && t.remainingDays != null;
  const nowMain = hasCur ? formatDaysEstimate(t.remainingDays) : formatDaysEstimate(t.fullDays);
  const emptyDateStr = hasCur ? formatShortDaDate(t.estimatedEmptyAt) : '';
  const nowSub1 = hasCur
    ? `Ved nuværende <strong>${curPct}%</strong> batteri${emptyDateStr ? ` (til ca. ${emptyDateStr})` : ''}`
    : `Ved fuld opladning (afventer batteri-% fra enhed)`;
  const nowSub2 = hasCur
    ? `Fuld opladning (100%): <strong>${formatDaysEstimate(t.fullDays)}</strong>`
    : `2000 mAh Li-ion batteri`;

  // KPI 2: Samlet strømforbrug
  const wakesTxt =
    t.wakesPerDay < 1
      ? `${formatDaNumber(t.wakesPerDay * 7, 1)} synk/uge`
      : `~${Math.round(t.wakesPerDay)} synk/dag`;

  // KPI 3: Hvad der er sparet
  const savedMah = Number(t.savedMahPerDay || 0);
  const savedPct = Number(t.savedPct || 0);
  let saveCls = '';
  let saveMain = '0,0 mAh/dag';
  let saveSub1 = 'Ingen ekstra besparelse aktiv endnu';
  let saveSub2 = 'Slå aktivt spænd eller egen profil til for at spare mere';

  if (savedMah > 0.05) {
    saveCls = 'saving-good';
    saveMain = `&minus;${formatDaNumber(savedMah, 1)} mAh/dag <span class="batt-tag high">&minus;${Math.abs(savedPct)}%</span>`;
    const extraDaysShow = hasCur && t.extraRemainingDays != null ? t.extraRemainingDays : t.extraFullDays;
    const extraText =
      extraDaysShow >= 1
        ? `+${formatDaysEstimate(extraDaysShow).replace(/^~/, '')} ekstra batteritid${hasCur ? ` (nu)` : ''}`
        : `+${Math.max(1, Math.round(extraDaysShow * 24))} timer ekstra batteritid`;
    saveSub1 = `<strong>${extraText}</strong> (ved 100%: +${formatDaysEstimate(t.extraFullDays).replace(/^~/, '')})`;
    saveSub2 = `Før: ${formatDaNumber(b.mahPerDay, 1)} mAh/dag (${formatDaysEstimate(b.fullDays)})`;
  } else if (savedMah < -0.05) {
    saveCls = 'saving-more';
    saveMain = `+${formatDaNumber(Math.abs(savedMah), 1)} mAh/dag <span class="batt-tag mid">+${Math.abs(savedPct)}%</span>`;
    saveSub1 = `Hurtigere opdatering end generel profil (${formatSleepLabel(b.sleepSeconds)})`;
    saveSub2 = `Generel 24/7 ville bruge ${formatDaNumber(b.mahPerDay, 1)} mAh/dag`;
  }

  kpiEl.innerHTML = `
    <div class="power-kpi highlight">
      <span class="power-kpi-label">Holder nu</span>
      <div class="power-kpi-val">${nowMain}</div>
      <div class="power-kpi-sub">${nowSub1}</div>
      <div class="power-kpi-sub">${nowSub2}</div>
    </div>
    <div class="power-kpi">
      <span class="power-kpi-label">Samlet strømforbrug</span>
      <div class="power-kpi-val">${formatDaNumber(t.mahPerDay, 1)} mAh/dag</div>
      <div class="power-kpi-sub"><strong>${formatDaNumber(t.pctPerDay, 2)}%</strong> batteri/dag &bull; ${wakesTxt}</div>
      <div class="power-kpi-sub">Inkl. deep sleep &amp; selvafladning (1,6 mAh/dag)</div>
    </div>
    <div class="power-kpi ${saveCls}">
      <span class="power-kpi-label">Sparet med dine indstillinger</span>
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
      ? ` &bull; spænd ${pl.profile.windowStart}–${pl.profile.windowEnd}`
      : ' &bull; hele døgnet';
    const shareTxt = isScheduled
      ? `${formatDaNumber(pl.sharePct, 0)}% af ugen (${formatDaNumber(pl.hoursPerDay, 1)} t/dag)`
      : '0% af tidsplanen pt.';

    const barWidth = isScheduled ? Math.max(4, Math.min(100, pl.scheduled.powerSharePct)) : 0;
    const barLbl = isScheduled
      ? `${formatDaNumber(pl.scheduled.powerSharePct, 0)}% af samlet forbrug`
      : `Alene: ${formatDaysEstimate(pl.standalone.fullDays)}`;

    const mainMah = isScheduled
      ? `${formatDaNumber(pl.scheduled.mahPerDay, 1)} mAh/dag`
      : `${formatDaNumber(pl.standalone.mahPerDay, 1)} mAh/dag*`;

    let subHtml = '';
    if (isScheduled && pl.scheduled.savedMahPerDay > 0.05) {
      subHtml = `<div class="pr-sub saved">Sparet ${formatDaNumber(pl.scheduled.savedMahPerDay, 1)} mAh/dag</div>`;
    } else if (isScheduled && pl.scheduled.savedMahPerDay < -0.05) {
      subHtml = `<div class="pr-sub extra">+${formatDaNumber(Math.abs(pl.scheduled.savedMahPerDay), 1)} mAh/dag vs. generel</div>`;
    } else if (isScheduled) {
      subHtml = `<div class="pr-sub">Alene: ${formatDaysEstimate(pl.standalone.fullDays)}</div>`;
    } else {
      subHtml = `<div class="pr-sub">*hvis den kørte 100%</div>`;
    }

    row.innerHTML = `
      <div>
        <div class="pr-name-line">
          <span>${pl.name}</span>
          ${pl.isActiveNow ? '<span class="plugin-pill onscreen">AKTIV NU</span>' : ''}
          ${pl.isBooked ? '<span class="plugin-pill queued">BOOKET</span>' : ''}
          <span class="plugin-pill">${pl.hasCustomProfile ? 'Egen profil' : 'Generel'}</span>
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
      <button type="button" class="btn small btn-pr-edit">Justér</button>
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
  document.getElementById('serverMeta').textContent = `LAN Sync URL: ${lanUrl}  |  Plugins: ${st.pluginsCount}`;
  document.getElementById('selPlayback').value = st.playback.mode;

  const serverInput = document.getElementById('inpServerUrl');
  if (!serverInput.value) serverInput.value = lanUrl;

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
      sel.innerHTML = '<option value="">Ingen COM-porte fundet</option>';
      document.getElementById('usbStatus').textContent = 'Ingen COM-port fundet lige nu.';
      return;
    }
    for (const p of res.ports) {
      const opt = document.createElement('option');
      opt.value = p.path;
      opt.textContent = `${p.path} — ${p.friendlyName}${p.likelyEsp32 ? ' [ESP32]' : ''}`;
      sel.appendChild(opt);
    }
    document.getElementById('usbStatus').textContent = `Fandt ${res.ports.length} serial-port(e).`;
  } catch (err) {
    document.getElementById('usbStatus').textContent = `Port-scan fejl: ${err.message}`;
  }
}

document.getElementById('btnPrev').addEventListener('click', async () => {
  try {
    toast('Skifter til forrige plugin...');
    await api('POST', '/api/playlist/step', { direction: -1 });
    await refreshAll(true);
    toast('Klar! Tryk på TRMNL-knappen eller vent på sync.');
  } catch (err) {
    toast(`Fejl: ${err.message}`);
  }
});

document.getElementById('btnNext').addEventListener('click', async () => {
  try {
    toast('Skifter til næste plugin...');
    await api('POST', '/api/playlist/step', { direction: 1 });
    await refreshAll(true);
    toast('Klar! Tryk på TRMNL-knappen eller vent på sync.');
  } catch (err) {
    toast(`Fejl: ${err.message}`);
  }
});

document.getElementById('btnRender').addEventListener('click', async () => {
  if (!selectedPluginId) return;
  toast('Renderer frisk billede...');
  await api('POST', `/api/plugins/${encodeURIComponent(selectedPluginId)}/render`);
  await refreshAll(true);
  toast('Ny e-paper frame klar!');
});

document.getElementById('btnClean').addEventListener('click', async () => {
  await api('POST', '/api/device/clean');
  await refreshAll(false);
  toast('Anti-burn-in deep clean planlagt til næste sync!');
});

document.getElementById('chkRaw').addEventListener('change', updatePreviewImage);

document.getElementById('btnReload').addEventListener('click', async () => {
  await api('POST', '/api/plugins/reload');
  await refreshAll(true);
  toast('Plugins genindlæst fra disk');
});

document.getElementById('selPlaylist').addEventListener('change', async (e) => {
  const id = e.target.value;
  try {
    toast('Skifter playliste...');
    await api('POST', `/api/playlists/${encodeURIComponent(id)}/select`, { activateFirst: true });
    lastTuningPluginId = null;
    await refreshAll(true);
    const pl = getActivePlaylistObj();
    toast(`Aktiv playliste: ${pl.name} (${pl.items.length} plugins)`);
  } catch (err) {
    toast(`Fejl: ${err.message}`);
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
    toast('Skriv et navn til din nye playliste');
    return;
  }
  try {
    const res = await api('POST', '/api/playlists', { name, items: [], activate: true });
    document.getElementById('newPlaylistBox').hidden = true;
    inp.value = '';
    await refreshAll(false);
    toast(`Oprettede tom playliste "${res.playlist.name}"!`);
  } catch (err) {
    toast(`Fejl: ${err.message}`);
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
  if (!confirm(`Slet playlisten "${activePl.name}"? (Dine plugins bliver ikke slettet)`)) return;
  try {
    await api('DELETE', `/api/playlists/${encodeURIComponent(activePl.id)}`);
    await refreshAll(true);
    toast(`Slettede playlisten "${activePl.name}"`);
  } catch (err) {
    toast(`Fejl: ${err.message}`);
  }
});

document.getElementById('btnDuplicatePl').addEventListener('click', async () => {
  const activePl = getActivePlaylistObj();
  try {
    toast(`Kopierer playlisten "${activePl.name}"...`);
    const res = await api('POST', `/api/playlists/${encodeURIComponent(activePl.id)}/duplicate`, {});
    await refreshAll(false);
    toast(`Kopierede "${activePl.name}" til "${res.playlist.name}"`);
  } catch (err) {
    toast(`Fejl: ${err.message}`);
  }
});

document.getElementById('selRotationMode').addEventListener('change', async (e) => {
  try {
    await api('POST', '/api/rotation', { scope: 'global', rotationMode: e.target.value });
    await refreshAll(false);
    toast(e.target.value === 'fair-deck' ? 'Smart Fair Deck aktiveret (alle vises lige meget)' : 'Sekventiel rotation aktiveret (husker plads)');
  } catch (err) {
    toast(`Fejl: ${err.message}`);
  }
});

document.getElementById('chkAutoPace').addEventListener('change', async (e) => {
  try {
    await api('POST', '/api/rotation', { scope: 'global', autoPaceInWindow: e.target.checked });
    await refreshAll(false);
    toast(e.target.checked ? 'Auto-tilpasning til booking-vindue slået TIL' : 'Auto-tilpasning slået FRA (bruger normal batteri-profil)');
  } catch (err) {
    toast(`Fejl: ${err.message}`);
  }
});

document.getElementById('btnResetCycle').addEventListener('click', async () => {
  const activePl = getActivePlaylistObj();
  try {
    await api('POST', '/api/rotation/reset', { playlistId: activePl.id });
    await refreshAll(false);
    toast(`Ny Fair-Deck runde startet for "${activePl.name}"`);
  } catch (err) {
    toast(`Fejl: ${err.message}`);
  }
});

document.getElementById('selPlayback').addEventListener('change', async () => {
  await api('POST', '/api/playlist', { mode: document.getElementById('selPlayback').value });
  await refreshAll(false);
  toast('Afspilningstilstand gemt!');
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
      ? `Egen strømprofil aktiveret for "${pl.name}"`
      : `"${pl.name}" bruger nu den generelle strømprofil`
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
  commitPowerProfile(`Søvntid${scopeTxt} sat til ${step.label}`);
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
      ? `Strømspare-spænd slået TIL (${document.getElementById('inpWinStart').value}–${document.getElementById('inpWinEnd').value})`
      : 'Strømspare-spænd slået FRA (opdaterer hele døgnet)'
  );
});

for (const id of ['inpWinStart', 'inpWinEnd']) {
  document.getElementById(id).addEventListener('change', () => {
    updatePowerSummaryUI();
    clearTimeout(powerSaveTimer);
    powerSaveTimer = setTimeout(() => {
      commitPowerProfile(`Aktivt spænd opdateret (${document.getElementById('inpWinStart').value}–${document.getElementById('inpWinEnd').value})`);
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
    toast('Gemmer indstillinger og opdaterer billede...');
    await api('PUT', `/api/plugins/${encodeURIComponent(selectedPluginId)}/config`, {
      config,
      settings,
      render: true,
    });
    lastTuningPluginId = null;
    await refreshAll(true);
    toast('Indstillinger gemt og nyt billede klar!');
  } catch (err) {
    toast(`Fejl: ${err.message}`);
  }
});

document.getElementById('btnScanPorts').addEventListener('click', scanPorts);

document.getElementById('btnProvision').addEventListener('click', async () => {
  const port = document.getElementById('selPort').value;
  const ssid = document.getElementById('inpSsid').value.trim();
  const pass = document.getElementById('inpPass').value;
  const server = document.getElementById('inpServerUrl').value.trim();
  if (!port || !ssid || !server) {
    toast('Udfyld COM-port, SSID og Server URL');
    return;
  }
  try {
    document.getElementById('usbStatus').textContent = `Sender konfiguration til ${port}...`;
    const res = await api('POST', '/api/usb/provision', { port, ssid, pass, server });
    document.getElementById('usbStatus').textContent = `OK: ${JSON.stringify(res.response)}`;
    toast('Wi-Fi og Server URL gemt på TRMNL OG!');
  } catch (err) {
    document.getElementById('usbStatus').textContent = `Fejl: ${err.message}`;
    toast(`Provisioning fejlede: ${err.message}`);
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
    saveBtn.textContent = 'Book tidsrum';
    renderSchedulesList(cachedSchedules);
    return;
  }

  banner.hidden = false;
  label.textContent = `Redigerer booking: "${booking.playlistName}" (${booking.summary})`;
  saveBtn.textContent = 'Gem ændringer';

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

  selectedDows = new Set(Array.isArray(booking.daysOfWeek) ? booking.daysOfWeek.map(Number) : []);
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
      btn.textContent = isActive ? 'Aktiv ✓' : 'Ignorér';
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
    legend.innerHTML = '<span class="small-note" style="margin:0">Hele døgnet er frit på denne dato.</span>';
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
  noteEl.textContent = `Strømprofil for "${pl.name}": ${summary.text}`;
}

function renderSchedulesList(schedules) {
  cachedSchedules = schedules;
  const listEl = document.getElementById('schedList');
  document.getElementById('schedCountLbl').textContent = String(schedules.length);
  if (schedules.length === 0) {
    listEl.innerHTML = '<div class="small-note" style="margin:0">Ingen bookinger oprettet endnu.</div>';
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
            <span>${escHtml(s.playlistName)}</span>
            ${s.isActiveNow ? '<span class="plugin-pill onscreen">AKTIV NU</span>' : ''}
            ${editingBookingId === s.id ? '<span class="plugin-pill queued">REDIGERER</span>' : ''}
          </div>
          <div class="sched-item-sub">${escHtml(s.summary)}</div>
          <div class="sched-item-power">Strøm: <strong>${escHtml(pInfo.text)}</strong></div>
        </div>
        <div class="sched-item-actions">
          <button type="button" class="btn small btn-power-sched" data-pl-id="${s.playlistId}" title="Justér strømprofil for denne playliste">Strøm</button>
          <button type="button" class="btn small btn-edit-sched" data-id="${s.id}">Redigér</button>
          <button type="button" class="btn small btn-del-sched" data-id="${s.id}">Slet</button>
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
        toast('Booking fjernet');
        await loadScheduleModalData();
        await refreshAll(true);
      } catch (err) {
        toast(`Fejl: ${err.message}`);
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
      checkBox.textContent = `Optaget! Overlapper med "${c.playlistName}" (${c.summary}) — konflikt bl.a. ${c.firstOverlapDate} kl. ${c.overlapWindow}. Vælg et andet tidsrum.`;
      saveBtn.disabled = true;
    } else if (!res.valid) {
      checkBox.className = 'sched-check-box conflict';
      checkBox.textContent = res.error || 'Ugyldigt tidsrum';
      saveBtn.disabled = true;
    } else {
      checkBox.className = 'sched-check-box ok';
      checkBox.textContent = editingBookingId
        ? `Ledigt! Klar til at opdatere: ${res.summary}`
        : `Ledigt tidsrum! Klar til booking: ${res.summary}`;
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
  toast(e.target.checked ? 'Automatisk tidsplan slået TIL' : 'Automatisk tidsplan sat på pause');
});

document.getElementById('selFallbackPl').addEventListener('change', async (e) => {
  await api('POST', '/api/schedules/settings', { fallbackPlaylistId: e.target.value });
  await refreshAll(false);
  toast('Standard-playliste opdateret');
});

document.getElementById('scheduleForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const booking = buildBookingDraft();
    if (editingBookingId) {
      const res = await api('PUT', `/api/schedules/${encodeURIComponent(editingBookingId)}`, booking);
      setEditingBooking(null);
      toast(`Opdateret: ${res.booking.playlistName} (${res.booking.summary})`);
    } else {
      const res = await api('POST', '/api/schedules', booking);
      toast(`Booket: ${res.booking.playlistName} (${res.booking.summary})`);
    }
    await loadScheduleModalData();
    await refreshAll(true);
  } catch (err) {
    toast(`Kunne ikke gemme: ${err.message}`);
    await runLiveBookingCheck();
  }
});

refreshAll(true).catch((err) => toast(err.message));
setInterval(() => refreshAll(false).catch(() => {}), 5000);
setInterval(updateSyncBanner, 1000);
