const $ = (id) => document.getElementById(id);
let searchTimer = null;

function fmtTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('da-DK', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function fmtUptime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}t ${m}m` : `${m}m`;
}

function rowDetails(ev) {
  const parts = [];
  if (ev.unchanged === true) parts.push('uændret (skip)');
  if (ev.refreshMode) parts.push(ev.refreshMode);
  if (ev.bpp) parts.push(`${ev.bpp}-bit`);
  if (ev.sleepSeconds != null) parts.push(`søvn ${ev.sleepSeconds}s`);
  if (ev.batteryPct != null) parts.push(`${ev.batteryPct}%`);
  if (ev.rssi != null) parts.push(`${ev.rssi} dBm`);
  if (ev.durationMs != null) parts.push(`${ev.durationMs} ms`);
  if (ev.summary) parts.push(ev.summary);
  if (ev.error) parts.push(`FEJL: ${ev.error}`);
  return parts.join(' · ') || '—';
}

async function loadHealth() {
  const qs = new URLSearchParams();
  const type = $('selLogType').value;
  const q = $('inpLogSearch').value.trim();
  if (type) qs.set('type', type);
  if (q) qs.set('q', q);

  const res = await fetch(`/api/health?${qs.toString()}`);
  const d = await res.json();
  if (!d.ok) return;

  const dev = d.primaryDevice;
  $('healthMeta').textContent = `Server oppe: ${fmtUptime(d.serverUptimeSeconds)}`;

  $('healthKpis').innerHTML = `
    <div class="kpi-card"><span class="kpi-label">Batteri</span><strong class="kpi-val">${dev?.batteryPct != null ? `${dev.batteryPct}%` : '—'}</strong></div>
    <div class="kpi-card"><span class="kpi-label">Wi-Fi RSSI</span><strong class="kpi-val">${dev?.rssi != null ? `${dev.rssi} dBm` : '—'}</strong></div>
    <div class="kpi-card"><span class="kpi-label">Refreshes i alt</span><strong class="kpi-val">${dev?.totalRefreshes ?? '—'}</strong></div>
    <div class="kpi-card"><span class="kpi-label">Sprunget over</span><strong class="kpi-val">${d.unchangedChecks}</strong></div>
    <div class="kpi-card"><span class="kpi-label">Boots</span><strong class="kpi-val">${dev?.bootCount ?? '—'}</strong></div>
  `;

  const chip = $('healthStatusChip');
  if (!dev) {
    chip.className = 'status-chip warn';
    chip.textContent = 'Afventer enhed';
    $('deviceDetails').innerHTML = `<div class="kv-row"><span class="kv-key">Status</span><span class="kv-val">Ingen TRMNL OG har synkroniseret endnu</span></div>`;
  } else {
    const minsAgo = Math.round((Date.now() - Date.parse(dev.lastSeenAt || 0)) / 60000);
    const hasErr = Boolean(dev.lastError);
    chip.className = hasErr ? 'status-chip crit' : minsAgo < 180 ? 'status-chip ok' : 'status-chip warn';
    chip.textContent = hasErr ? 'Fejl rapporteret' : minsAgo < 180 ? 'Aktiv / Sund' : 'Sover længe';

    $('deviceDetails').innerHTML = [
      ['Enhedsnavn / ID', `${dev.deviceName || 'InkDeck-OG'} (${dev.deviceId})`],
      ['Firmware', `v${dev.firmware || '?'}`],
      ['IP-adresse', dev.ip || '—'],
      ['Batterispænding', dev.batteryMv ? `${dev.batteryMv} mV (${dev.batteryPct}%)` : '—'],
      ['På skærm nu', dev.displayedPluginName || dev.displayedPluginId || '—'],
      ['Sidste synk', fmtTime(dev.lastSeenAt)],
      ['Næste planlagte synk', fmtTime(dev.nextSyncAt)],
      ['Sidste fejl', dev.lastError || 'Ingen'],
      ['Fast-refresh streak', String(dev.fastStreak ?? 0)],
      ['Tidslinje-poster i alt', String(d.timelineTotal)],
    ].map(([k, v]) => `<div class="kv-row"><span class="kv-key">${k}</span><span class="kv-val mono">${v}</span></div>`).join('');
  }

  const sel = $('selLogType');
  const prev = sel.value;
  sel.innerHTML = `<option value="">Alle typer</option>` +
    (d.logTypes || []).map((t) => `<option value="${t}"${t === prev ? ' selected' : ''}>${t}</option>`).join('');

  $('logCountLbl').textContent = `${d.logs.length} loglinjer vist`;
  $('logTbody').innerHTML = d.logs.length
    ? d.logs.map((ev) => `
        <tr>
          <td class="mono">${fmtTime(ev.ts)}</td>
          <td><span class="mini-tag">${ev.type}</span></td>
          <td class="mono">${ev.pluginId || '—'}</td>
          <td>${ev.action || ev.trigger || '—'}</td>
          <td class="mono">${rowDetails(ev)}</td>
        </tr>
      `).join('')
    : `<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:20px">Ingen loglinjer matcher søgningen.</td></tr>`;
}

$('btnRefreshHealth').addEventListener('click', loadHealth);
$('selLogType').addEventListener('change', loadHealth);
$('inpLogSearch').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadHealth, 180);
});

loadHealth();
