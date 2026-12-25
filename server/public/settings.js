const $ = (id) => document.getElementById(id);

function showToast(msg, isError = false) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show${isError ? ' err' : ''}`;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.className = 'toast'; }, 2800);
}

async function loadSettings() {
  const res = await fetch('/api/settings');
  const data = await res.json();
  if (!data.ok) return;
  const s = data.settings;
  $('selTheme').value = s.theme || 'light';
  $('selLang').value = s.language || 'da';
  $('inpPeekSec').value = s.defaultPeekSeconds ?? 60;
  $('inpPeekStep').value = s.defaultPeekStepSeconds ?? 20;
  $('selPanelVar').value = String(s.displayCalibration?.panelVariant ?? 0);
  $('chkFlip180').checked = Boolean(s.displayCalibration?.flip180);
  $('inpThreshold').value = s.chargeThresholdPct ?? 20;
  $('inpRemindDays').value = s.remindDaysBefore ?? 3;
  $('settingsMeta').textContent = s.updatedAt
    ? `Gemt ${new Date(s.updatedAt).toLocaleString('da-DK')}`
    : 'Standard';
}

// Instant live theme preview when changed in dropdown
$('selTheme').addEventListener('change', (e) => {
  if (window.INKDECK_APPLY_PREFS) window.INKDECK_APPLY_PREFS({ theme: e.target.value });
});

$('btnSaveSettings').addEventListener('click', async () => {
  const payload = {
    theme: $('selTheme').value,
    language: $('selLang').value,
    defaultPeekSeconds: Number($('inpPeekSec').value),
    defaultPeekStepSeconds: Number($('inpPeekStep').value),
    chargeThresholdPct: Number($('inpThreshold').value),
    remindDaysBefore: Number($('inpRemindDays').value),
    displayCalibration: {
      panelVariant: Number($('selPanelVar').value),
      flip180: $('chkFlip180').checked,
    },
  };
  try {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Kunne ikke gemme');
    if (window.INKDECK_APPLY_PREFS) window.INKDECK_APPLY_PREFS(data.settings);
    showToast('Indstillinger gemt!');
    setTimeout(() => window.location.reload(), 350);
  } catch (err) {
    showToast(err.message, true);
  }
});

loadSettings();
