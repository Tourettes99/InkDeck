const $ = (id) => document.getElementById(id);

function showToast(msg, isError = false) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show${isError ? ' err' : ''}`;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.className = 'toast'; }, 2800);
}

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('da-DK', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

async function loadRecharge() {
  const res = await fetch('/api/recharge');
  const r = await res.json();
  if (!r.ok) return;

  const pct = r.currentBattPct ?? 0;
  $('rechPct').textContent = r.currentBattPct != null ? `${r.currentBattPct}%` : '—%';
  $('rechMv').textContent = r.batteryMv ? `${r.batteryMv} mV` : '';
  $('rechMeta').textContent = r.lastSeenAt ? `Sidst set ${new Date(r.lastSeenAt).toLocaleString('da-DK')}` : 'Afventer enhed';
  $('inpRechThresh').value = r.chargeThresholdPct;
  $('inpRechDays').value = r.remindDaysBefore;
  $('threshLabel').textContent = `Påmindelsesgrænse: ${r.chargeThresholdPct}%`;
  $('battThresh').style.left = `${r.chargeThresholdPct}%`;

  const fill = $('battFill');
  fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  fill.className = 'batt-fill';

  const chip = $('rechStatusChip');
  if (r.status === 'charge_now') {
    chip.className = 'status-chip crit';
    chip.textContent = 'Lad op nu';
    fill.classList.add('crit');
    $('rechHeadline').textContent = 'Tid til at oplade din TRMNL OG nu';
  } else if (r.status === 'charge_soon') {
    chip.className = 'status-chip warn';
    chip.textContent = 'Lade snart';
    fill.classList.add('warn');
    $('rechHeadline').textContent = `Oplad om ca. ${r.daysUntilThreshold} dage`;
  } else if (r.status === 'ok') {
    chip.className = 'status-chip ok';
    chip.textContent = 'Alt fint';
    $('rechHeadline').textContent = `Næste opladning: ${fmtDate(r.recommendedChargeAt)}`;
  } else {
    chip.className = 'status-chip warn';
    chip.textContent = 'Afventer telemetri';
    $('rechHeadline').textContent = 'Ingen batterimåling modtaget endnu';
  }

  $('rechSub').textContent = r.estimatedEmptyAt
    ? `Estimeret helt tom: ${fmtDate(r.estimatedEmptyAt)} · Beregnet ud fra dine aktive strømprofiler.`
    : 'Tallene er et estimat ud fra din strømplan.';

  $('rechKpis').innerHTML = `
    <div class="kpi-card"><span class="kpi-label">Dage til ${r.chargeThresholdPct}%</span><strong class="kpi-val">${r.daysUntilThreshold ?? '—'}</strong></div>
    <div class="kpi-card"><span class="kpi-label">Dage til 0% (est.)</span><strong class="kpi-val">${r.remainingDays ?? '—'}</strong></div>
    <div class="kpi-card"><span class="kpi-label">Forbrug pr. dag</span><strong class="kpi-val">${r.pctPerDay != null ? `${r.pctPerDay}%` : '—'}</strong></div>
    <div class="kpi-card"><span class="kpi-label">Opvågninger / dag</span><strong class="kpi-val">${r.wakesPerDay ?? '—'}</strong></div>
    <div class="kpi-card"><span class="kpi-label">Fuld opladning</span><strong class="kpi-val">${r.fullDays != null ? `${r.fullDays} dage` : '—'}</strong></div>
  `;
}

$('btnSaveRech').addEventListener('click', async () => {
  try {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chargeThresholdPct: Number($('inpRechThresh').value),
        remindDaysBefore: Number($('inpRechDays').value),
      }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Kunne ikke gemme');
    showToast('Opladningspåmindelse opdateret');
    await loadRecharge();
  } catch (err) {
    showToast(err.message, true);
  }
});

loadRecharge();
