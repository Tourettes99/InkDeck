let loadedBundle = null;
const $ = (id) => document.getElementById(id);

function showToast(msg, isError = false) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show${isError ? ' err' : ''}`;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.className = 'toast'; }, 3000);
}

function fmtSize(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

async function loadManifest() {
  const res = await fetch('/api/backup/manifest');
  const data = await res.json();
  if (!data.ok) return;
  const total = data.files.reduce((s, f) => s + (f.byteSize || 0), 0);
  $('totalSizeLbl').textContent = fmtSize(total);
  $('backupMeta').textContent = `${data.files.filter((f) => f.exists).length} filer klar`;

  $('backupFileList').innerHTML = data.files.map((f) => `
    <label class="backup-file-row">
      <span class="backup-file-left">
        <input type="checkbox" class="chk-export" value="${f.key}" ${f.exists ? 'checked' : 'disabled'} />
        <span>
          <strong class="mono">${f.key}</strong>
          <small>${f.label}</small>
        </span>
      </span>
      <span class="mono muted-sm">${f.exists ? fmtSize(f.byteSize) : 'mangler'}</span>
    </label>
  `).join('');

  $('snapshotList').innerHTML = data.snapshots?.length
    ? data.snapshots.map((n) => `<div>• ${n}</div>`).join('')
    : 'Ingen snapshots endnu.';
}

$('btnExport').addEventListener('click', () => {
  const keys = [...document.querySelectorAll('.chk-export:checked')].map((el) => el.value);
  if (!keys.length) {
    showToast('Vælg mindst én fil at eksportere', true);
    return;
  }
  const url = `/api/backup/export?files=${encodeURIComponent(keys.join(','))}`;
  window.location.href = url;
  showToast(`Downloader backup med ${keys.length} filer`);
});

$('inpImportFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const json = JSON.parse(text);
    if (json.format !== 'inkdeck-backup-v1' || !json.files) {
      throw new Error('Filen er ikke en gyldig inkdeck-backup-v1 JSON-fil');
    }
    loadedBundle = json;
    $('importDropLbl').textContent = `Valgt: ${file.name} (${Object.keys(json.files).length} filer)`;
    const wrap = $('importPreview');
    wrap.hidden = false;
    wrap.innerHTML = Object.keys(json.files).map((key) => `
      <label class="backup-file-row">
        <span class="backup-file-left">
          <input type="checkbox" class="chk-import" value="${key}" checked />
          <strong class="mono">${key}</strong>
        </span>
        <span class="mono muted-sm">${json.createdAt ? new Date(json.createdAt).toLocaleDateString('da-DK') : ''}</span>
      </label>
    `).join('');
    $('btnRestore').disabled = false;
  } catch (err) {
    loadedBundle = null;
    $('btnRestore').disabled = true;
    showToast(err.message, true);
  }
});

$('btnRestore').addEventListener('click', async () => {
  if (!loadedBundle) return;
  const selected = [...document.querySelectorAll('.chk-import:checked')].map((el) => el.value);
  if (!selected.length) {
    showToast('Vælg mindst én fil at gendanne', true);
    return;
  }
  try {
    const res = await fetch('/api/backup/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bundle: loadedBundle, selected }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Gendannelse fejlede');
    showToast(`Gendannede ${data.restored.length} filer (snapshot: ${data.safetySnapshot})`);
    loadedBundle = null;
    $('btnRestore').disabled = true;
    $('importPreview').hidden = true;
    $('importDropLbl').innerHTML = 'Klik her for at vælge en <code class="mono">inkdeck-backup-*.json</code> fil';
    await loadManifest();
  } catch (err) {
    showToast(err.message, true);
  }
});

loadManifest();
