const PRESETS = [
  {
    id: 'paper-light', name: 'Paper Light', desc: 'Classic warm e-paper',
    theme: {
      presetId: 'paper-light', baseMode: 'light',
      bg: '#ecebe6', card: '#ffffff', ink: '#141413', muted: '#666560', border: '#d5d3cb',
      topbar: '#141413', topbarText: '#ffffff', accentBg: '#141413', accentText: '#ffffff',
      green: '#166534', amber: '#92400e',
      fontFamily: 'sans', radiusPx: 12, borderPx: 1, shadow: 'soft', scalePct: 100, density: 'normal',
    },
  },
  {
    id: 'warm-obsidian', name: 'Warm Obsidian', desc: 'Balanced cozy dark',
    theme: {
      presetId: 'warm-obsidian', baseMode: 'dark',
      bg: '#121211', card: '#1b1b19', ink: '#f0efe9', muted: '#a1a099', border: '#32322d',
      topbar: '#0a0a09', topbarText: '#f4f3ee', accentBg: '#f0efe9', accentText: '#141413',
      green: '#4ade80', amber: '#fbbf24',
      fontFamily: 'sans', radiusPx: 12, borderPx: 1, shadow: 'soft', scalePct: 100, density: 'normal',
    },
  },
  {
    id: 'eink-sepia', name: 'E-Ink Sepia', desc: 'Gentle Kindle warmth',
    theme: {
      presetId: 'eink-sepia', baseMode: 'light',
      bg: '#efe5d1', card: '#faf3e3', ink: '#2c241b', muted: '#75644e', border: '#d8c9ae',
      topbar: '#2c241b', topbarText: '#faf3e3', accentBg: '#5c4028', accentText: '#faf3e3',
      green: '#2f6b3c', amber: '#9a5b13',
      fontFamily: 'serif', radiusPx: 10, borderPx: 1, shadow: 'soft', scalePct: 102, density: 'spacious',
    },
  },
  {
    id: 'nordic-forest', name: 'Nordic Forest', desc: 'Pine & slate calm',
    theme: {
      presetId: 'nordic-forest', baseMode: 'dark',
      bg: '#0f1714', card: '#16211d', ink: '#e7f2ec', muted: '#94ada0', border: '#2a3d35',
      topbar: '#0a110e', topbarText: '#e7f2ec', accentBg: '#4ade80', accentText: '#0b1410',
      green: '#4ade80', amber: '#fbbf24',
      fontFamily: 'sans', radiusPx: 14, borderPx: 1, shadow: 'elevated', scalePct: 100, density: 'normal',
    },
  },
  {
    id: 'midnight-blue', name: 'Midnight Blue', desc: 'Deep twilight glow',
    theme: {
      presetId: 'midnight-blue', baseMode: 'dark',
      bg: '#0c1220', card: '#141e33', ink: '#eef4ff', muted: '#97a8c9', border: '#263552',
      topbar: '#080d18', topbarText: '#eef4ff', accentBg: '#60a5fa', accentText: '#081020',
      green: '#34d399', amber: '#fbbf24',
      fontFamily: 'rounded', radiusPx: 16, borderPx: 1, shadow: 'elevated', scalePct: 100, density: 'normal',
    },
  },
  {
    id: 'terminal-amber', name: 'Terminal Amber', desc: 'Retro CRT monospace',
    theme: {
      presetId: 'terminal-amber', baseMode: 'dark',
      bg: '#0d0c08', card: '#17140d', ink: '#ffd27a', muted: '#b59454', border: '#3f341b',
      topbar: '#070604', topbarText: '#ffd27a', accentBg: '#f59e0b', accentText: '#140f05',
      green: '#84cc16', amber: '#fbbf24',
      fontFamily: 'mono', radiusPx: 4, borderPx: 1, shadow: 'none', scalePct: 98, density: 'compact',
    },
  },
  {
    id: 'rose-quartz', name: 'Rose Quartz', desc: 'Soft daylight studio',
    theme: {
      presetId: 'rose-quartz', baseMode: 'light',
      bg: '#f6edf0', card: '#fffafd', ink: '#2d1c24', muted: '#7b5f6c', border: '#e3cdd5',
      topbar: '#3c212e', topbarText: '#fffafd', accentBg: '#9f1239', accentText: '#ffffff',
      green: '#15803d', amber: '#b45309',
      fontFamily: 'rounded', radiusPx: 18, borderPx: 1, shadow: 'soft', scalePct: 100, density: 'spacious',
    },
  },
  {
    id: 'high-contrast', name: 'High Contrast', desc: 'Pure brutalist ink',
    theme: {
      presetId: 'high-contrast', baseMode: 'light',
      bg: '#ffffff', card: '#ffffff', ink: '#000000', muted: '#333333', border: '#000000',
      topbar: '#000000', topbarText: '#ffffff', accentBg: '#000000', accentText: '#ffffff',
      green: '#006400', amber: '#8b4500',
      fontFamily: 'sans', radiusPx: 0, borderPx: 2, shadow: 'none', scalePct: 104, density: 'normal',
    },
  },
];

const COLOR_FIELDS = [
  ['bg', 'Background'],
  ['card', 'Card surface'],
  ['ink', 'Main text'],
  ['muted', 'Muted text'],
  ['border', 'Borders'],
  ['topbar', 'Topbar bg'],
  ['topbarText', 'Topbar text'],
  ['accentBg', 'Primary button'],
  ['accentText', 'Button text'],
  ['green', 'Success color'],
  ['amber', 'Warning color'],
];

let current = structuredClone(PRESETS[0].theme);
let savedThemes = [];

const $ = (id) => document.getElementById(id);

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg, isError = false) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show${isError ? ' err' : ''}`;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.className = 'toast'; }, 2800);
}

// WCAG contrast ratio helpers
function hexToRgb(hex) {
  const h = String(hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function relLum(hex) {
  const { r, g, b } = hexToRgb(hex);
  const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrastRatio(a, b) {
  const l1 = relLum(a), l2 = relLum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function bestTextOn(bgHex) {
  return contrastRatio('#141413', bgHex) >= contrastRatio('#f8f8f5', bgHex) ? '#141413' : '#f8f8f5';
}
function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(255 * x).toString(16).padStart(2, '0')).join('');
}

function hexToHsl(hex) {
  const { r, g, b } = hexToRgb(hex);
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6; break;
      case gn: h = ((bn - rn) / d + 2) / 6; break;
      case bn: h = ((rn - gn) / d + 4) / 6; break;
    }
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function adaptThemeToMode(theme, targetMode) {
  const t = structuredClone(theme);
  const isCardDark = relLum(t.card) < 0.35;
  t.baseMode = targetMode;
  // Already matches requested mode? Keep exact colors!
  if ((targetMode === 'dark' && isCardDark) || (targetMode === 'light' && !isCardDark)) {
    return t;
  }
  const baseHue = hexToHsl(t.accentBg).h || hexToHsl(t.bg).h || 215;
  const baseSat = Math.min(28, Math.max(8, hexToHsl(t.bg).s));
  if (targetMode === 'dark') {
    t.bg = hslToHex(baseHue, baseSat, 8);
    t.card = hslToHex(baseHue, baseSat, 13);
    t.border = hslToHex(baseHue, Math.max(10, baseSat - 2), 24);
    t.ink = hslToHex(baseHue, 14, 93);
    t.muted = hslToHex(baseHue, 10, 66);
    t.topbar = hslToHex(baseHue, Math.min(34, baseSat + 6), 5);
    t.topbarText = hslToHex(baseHue, 14, 95);
    t.green = '#4ade80';
    t.amber = '#fbbf24';
    if (relLum(t.accentBg) < 0.12) {
      t.accentBg = hslToHex(baseHue, Math.min(72, Math.max(12, hexToHsl(t.accentBg).s)), 86);
    }
    t.accentText = bestTextOn(t.accentBg);
  } else {
    t.bg = hslToHex(baseHue, Math.min(22, baseSat), 92);
    t.card = hslToHex(baseHue, Math.min(20, baseSat), 99);
    t.border = hslToHex(baseHue, Math.min(18, baseSat), 82);
    t.ink = hslToHex(baseHue, 16, 10);
    t.muted = hslToHex(baseHue, 10, 39);
    t.topbar = hslToHex(baseHue, Math.min(26, baseSat + 6), 11);
    t.topbarText = '#ffffff';
    t.green = '#166534';
    t.amber = '#92400e';
    if (relLum(t.accentBg) > 0.55) {
      t.accentBg = hslToHex(baseHue, Math.min(68, Math.max(16, hexToHsl(t.accentBg).s)), 24);
    }
    t.accentText = bestTextOn(t.accentBg);
  }
  t.presetId = 'custom';
  return t;
}

// Deterministic mulberry32 PRNG for true seeded procedural themes
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateProceduralTheme(mode) {
  const seed = Math.floor(Math.random() * 0xFFFFFF);
  const rng = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const range = (lo, hi) => lo + rng() * (hi - lo);

  const harmonies = [
    { name: 'Monochromatic', offsets: [0, 0, 0] },
    { name: 'Analogous', offsets: [0, 28, -24] },
    { name: 'Complementary', offsets: [0, 180, 18] },
    { name: 'Split-Complementary', offsets: [0, 150, 210] },
    { name: 'Triadic', offsets: [0, 120, 240] },
    { name: 'Tetradic', offsets: [0, 90, 180] },
  ];
  const vibes = [
    { name: 'Editorial', font: 'serif', radius: [6, 12], border: 1, shadow: 'soft', density: 'spacious', scale: [99, 103] },
    { name: 'Architectural', font: 'sans', radius: [0, 6], border: 2, shadow: 'none', density: 'normal', scale: [98, 102] },
    { name: 'Soft Modern', font: 'rounded', radius: [14, 20], border: 1, shadow: 'elevated', density: 'spacious', scale: [100, 104] },
    { name: 'Retro Terminal', font: 'mono', radius: [2, 6], border: 1, shadow: 'none', density: 'compact', scale: [95, 100] },
    { name: 'Minimalist', font: 'sans', radius: [8, 14], border: 1, shadow: 'soft', density: 'normal', scale: [98, 102] },
  ];

  const baseHue = Math.floor(rng() * 360);
  const harmony = pick(harmonies);
  const vibe = pick(vibes);
  const accentHue = (baseHue + harmony.offsets[1] + 360) % 360;
  const thirdHue = (baseHue + harmony.offsets[2] + 360) % 360;
  const sat = Math.round(range(12, 34));

  let theme;
  if (mode === 'dark') {
    const bg = hslToHex(baseHue, sat, Math.round(range(6, 10)));
    const card = hslToHex(baseHue, Math.max(8, sat - 3), Math.round(range(12, 16)));
    const border = hslToHex(baseHue, Math.max(10, sat - 4), Math.round(range(23, 29)));
    const topbar = hslToHex(baseHue, Math.min(40, sat + 6), Math.round(range(4, 7)));
    const accentBg = hslToHex(accentHue, Math.round(range(58, 84)), Math.round(range(56, 72)));
    const green = hslToHex(Math.round(range(130, 158)), 68, 60);
    const amber = hslToHex(Math.round(range(34, 48)), 90, 60);
    theme = {
      presetId: 'custom', baseMode: 'dark',
      bg, card,
      ink: hslToHex(thirdHue, 16, 94),
      muted: hslToHex(baseHue, 12, 67),
      border, topbar,
      topbarText: bestTextOn(topbar),
      accentBg,
      accentText: bestTextOn(accentBg),
      green, amber,
    };
  } else {
    const bg = hslToHex(baseHue, Math.min(30, sat), Math.round(range(90, 95)));
    const card = hslToHex(baseHue, Math.min(26, sat), Math.round(range(98, 100)));
    const border = hslToHex(baseHue, Math.min(24, sat), Math.round(range(78, 85)));
    const topbar = hslToHex(baseHue, Math.min(36, sat + 8), Math.round(range(9, 17)));
    const accentBg = hslToHex(accentHue, Math.round(range(52, 76)), Math.round(range(28, 42)));
    const green = hslToHex(Math.round(range(134, 154)), 62, 26);
    const amber = hslToHex(Math.round(range(26, 38)), 78, 32);
    theme = {
      presetId: 'custom', baseMode: 'light',
      bg, card,
      ink: hslToHex(baseHue, 22, 10),
      muted: hslToHex(baseHue, 14, 39),
      border, topbar,
      topbarText: bestTextOn(topbar),
      accentBg,
      accentText: bestTextOn(accentBg),
      green, amber,
    };
  }

  theme.fontFamily = vibe.font;
  theme.radiusPx = Math.round(range(vibe.radius[0], vibe.radius[1]));
  theme.borderPx = vibe.border;
  theme.shadow = vibe.shadow;
  theme.density = vibe.density;
  theme.scalePct = Math.round(range(vibe.scale[0], vibe.scale[1]));

  return {
    theme,
    meta: {
      seedHex: seed.toString(16).toUpperCase().padStart(6, '0'),
      harmony: harmony.name,
      vibe: vibe.name,
      mode: mode === 'dark' ? 'Dark' : 'Light',
      baseHue,
    },
  };
}

function updateLivePreview() {
  if (window.INKDECK_APPLY_PREFS) window.INKDECK_APPLY_PREFS({ theme: current.baseMode });
  if (window.INKDECK_APPLY_CUSTOM_THEME) window.INKDECK_APPLY_CUSTOM_THEME(current);

  const crCard = contrastRatio(current.ink, current.card);
  const crBtn = contrastRatio(current.accentText, current.accentBg);
  const crTop = contrastRatio(current.topbarText, current.topbar);
  const worst = Math.min(crCard, crBtn, crTop);

  const badge = $('contrastBadge');
  if (worst >= 7) {
    badge.className = 'status-chip ok'; badge.textContent = `AAA (${worst.toFixed(1)}:1) ✓`;
  } else if (worst >= 4.5) {
    badge.className = 'status-chip ok'; badge.textContent = `AA (${worst.toFixed(1)}:1) ✓`;
  } else {
    badge.className = 'status-chip crit'; badge.textContent = `Low (${worst.toFixed(1)}:1) — Click Fix Contrast`;
  }
  $('previewRatio').textContent = `Card ${crCard.toFixed(1)}:1 · Btn ${crBtn.toFixed(1)}:1`;
  $('mpScoreLine').textContent = worst >= 4.5 ? `Looks crisp & readable (${worst.toFixed(1)}:1).` : `Low contrast (${worst.toFixed(1)}:1) — hit Fix Contrast!`;

  $('mpTopbar').style.background = current.topbar;
  $('mpTopbar').style.color = current.topbarText;
  $('mpBody').style.background = current.bg;
  [$('mpCard'), $('mpCard2')].forEach((c) => {
    c.style.background = current.card;
    c.style.color = current.ink;
    c.style.border = `${current.borderPx}px solid ${current.border}`;
    c.style.borderRadius = `${current.radiusPx}px`;
  });
  $('mpMuted').style.color = current.muted;
  $('mpBtnPri').style.background = current.accentBg;
  $('mpBtnPri').style.color = current.accentText;
  $('mpBtnPri').style.borderRadius = `${Math.max(2, Math.round(current.radiusPx * 0.65))}px`;
  $('mpBtnSec').style.borderColor = current.border;
  $('mpBtnSec').style.color = current.ink;
  $('mpBtnSec').style.borderRadius = `${Math.max(2, Math.round(current.radiusPx * 0.65))}px`;
  $('mpGreenChip').style.color = current.green;
  $('mpAmberChip').style.color = current.amber;
}

function syncInputsFromState() {
  for (const [key] of COLOR_FIELDS) {
    const inp = $(`col_${key}`);
    const txt = $(`hex_${key}`);
    if (inp) inp.value = current[key];
    if (txt) txt.textContent = current[key].toUpperCase();
  }
  $('selFont').value = current.fontFamily;
  $('selDensity').value = current.density;
  $('selShadow').value = current.shadow;
  $('selBaseMode').value = current.baseMode;
  $('rngRadius').value = current.radiusPx;
  $('valRadius').textContent = `${current.radiusPx} px`;
  $('rngBorder').value = current.borderPx;
  $('valBorder').textContent = `${current.borderPx} px`;
  $('rngScale').value = current.scalePct;
  $('valScale').textContent = `${current.scalePct}%`;

  document.querySelectorAll('.preset-card').forEach((c) => {
    c.classList.toggle('active', c.dataset.preset === current.presetId);
  });
  $('btnModeLight')?.classList.toggle('active', current.baseMode === 'light');
  $('btnModeDark')?.classList.toggle('active', current.baseMode === 'dark');
  updateLivePreview();
}

function renderPresets() {
  $('presetGrid').innerHTML = PRESETS.map((p) => `
    <button type="button" class="preset-card${current.presetId === p.id ? ' active' : ''}" data-preset="${p.id}">
      <span class="preset-top-row">
        <span class="preset-swatches">
          <i style="background:${p.theme.bg}"></i>
          <i style="background:${p.theme.card}"></i>
          <i style="background:${p.theme.topbar}"></i>
          <i style="background:${p.theme.accentBg}"></i>
        </span>
        <span class="mini-tag preset-mode-tag">${p.theme.baseMode.toUpperCase()}</span>
      </span>
      <strong>${p.name}</strong>
      <small>${p.desc}</small>
    </button>
  `).join('');
}

function renderColorPickers() {
  $('colorGrid').innerHTML = COLOR_FIELDS.map(([key, label]) => `
    <label class="color-item">
      <input type="color" id="col_${key}" data-color="${key}" value="${current[key]}" />
      <span class="color-item-meta">
        <strong>${label}</strong>
        <code id="hex_${key}" class="mono">${current[key].toUpperCase()}</code>
      </span>
    </label>
  `).join('');
}

function renderSavedThemes() {
  const wrap = $('savedThemesList');
  if (!savedThemes.length) {
    wrap.innerHTML = `<span class="muted-sm">No custom presets saved yet.</span>`;
    return;
  }
  wrap.innerHTML = savedThemes.map((t, i) => `
    <span class="saved-preset-chip">
      <button type="button" class="chip-apply" data-apply-saved="${i}">${escHtml(t.name)}</button>
      <button type="button" class="chip-del" data-del-saved="${i}" aria-label="Delete">&times;</button>
    </span>
  `).join('');
}

async function persistSettings(patch, toastMsg) {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Save failed');
  $('themeMeta').textContent = `Saved ${new Date().toLocaleTimeString('da-DK')}`;
  if (toastMsg) showToast(toastMsg);
}

async function init() {
  renderPresets();
  renderColorPickers();
  const res = await fetch('/api/settings');
  const d = await res.json();
  if (d.ok && d.settings) {
    savedThemes = d.settings.savedThemes || [];
    if (d.settings.customTheme) {
      current = { ...PRESETS[0].theme, ...d.settings.customTheme };
    } else if (d.settings.theme === 'dark') {
      current = structuredClone(PRESETS[1].theme);
    }
  }
  syncInputsFromState();
  renderSavedThemes();
}

document.addEventListener('click', async (e) => {
  const pc = e.target.closest('.preset-card[data-preset]');
  if (pc) {
    const found = PRESETS.find((p) => p.id === pc.dataset.preset);
    if (found) {
      current = structuredClone(found.theme);
      syncInputsFromState();
      showToast(`Previewing "${found.name}" — click Save Theme to keep`);
    }
    return;
  }
  const ap = e.target.closest('[data-apply-saved]');
  if (ap) {
    const found = savedThemes[Number(ap.dataset.applySaved)];
    if (found) {
      current = { ...PRESETS[0].theme, ...found.theme, presetId: 'custom' };
      syncInputsFromState();
      showToast(`Loaded "${found.name}"`);
    }
    return;
  }
  const dl = e.target.closest('[data-del-saved]');
  if (dl) {
    savedThemes.splice(Number(dl.dataset.delSaved), 1);
    renderSavedThemes();
    await persistSettings({ savedThemes }, 'Preset deleted');
  }
});

document.addEventListener('input', (e) => {
  const key = e.target.dataset?.color;
  if (key) {
    current[key] = e.target.value;
    current.presetId = 'custom';
    const hx = $(`hex_${key}`);
    if (hx) hx.textContent = e.target.value.toUpperCase();
    updateLivePreview();
  }
});

$('selFont').addEventListener('change', (e) => { current.fontFamily = e.target.value; current.presetId = 'custom'; updateLivePreview(); });
$('selDensity').addEventListener('change', (e) => { current.density = e.target.value; current.presetId = 'custom'; updateLivePreview(); });
$('selShadow').addEventListener('change', (e) => { current.shadow = e.target.value; current.presetId = 'custom'; updateLivePreview(); });
$('selBaseMode').addEventListener('change', (e) => {
  current = adaptThemeToMode(current, e.target.value);
  syncInputsFromState();
  showToast(`Adapted theme strictly to ${e.target.value === 'dark' ? 'Dark Mode' : 'Light Mode'}`);
});
$('btnModeLight').addEventListener('click', () => {
  current = adaptThemeToMode(current, 'light');
  syncInputsFromState();
  showToast('Switched theme base to Light Mode');
});
$('btnModeDark').addEventListener('click', () => {
  current = adaptThemeToMode(current, 'dark');
  syncInputsFromState();
  showToast('Switched theme base to Dark Mode');
});
$('rngRadius').addEventListener('input', (e) => { current.radiusPx = Number(e.target.value); $('valRadius').textContent = `${current.radiusPx} px`; updateLivePreview(); });
$('rngBorder').addEventListener('input', (e) => { current.borderPx = Number(e.target.value); $('valBorder').textContent = `${current.borderPx} px`; updateLivePreview(); });
$('rngScale').addEventListener('input', (e) => { current.scalePct = Number(e.target.value); $('valScale').textContent = `${current.scalePct}%`; updateLivePreview(); });

$('btnFixContrast').addEventListener('click', () => {
  current.ink = bestTextOn(current.card);
  current.topbarText = bestTextOn(current.topbar);
  current.accentText = bestTextOn(current.accentBg);
  current.muted = relLum(current.card) < 0.3 ? '#a8a79f' : '#595852';
  syncInputsFromState();
  showToast('Auto-fixed text contrast!');
});

$('btnRandomSafe').addEventListener('click', () => {
  const { theme, meta } = generateProceduralTheme(current.baseMode);
  current = theme;
  syncInputsFromState();
  const readout = $('procReadout');
  readout.hidden = false;
  readout.textContent = `Procedural Theme · ${meta.mode} Mode · ${meta.vibe} · ${meta.harmony} (Hue ${meta.baseHue}°) · Seed #${meta.seedHex}`;
  showToast(`Rolled ${meta.mode} ${meta.vibe} (#${meta.seedHex})`);
});

$('btnSaveTheme').addEventListener('click', async () => {
  try {
    await persistSettings({ theme: current.baseMode, customTheme: current }, 'Theme saved across all pages!');
  } catch (err) {
    showToast(err.message, true);
  }
});

$('btnResetTheme').addEventListener('click', async () => {
  current = structuredClone(PRESETS[0].theme);
  syncInputsFromState();
  if (window.INKDECK_APPLY_CUSTOM_THEME) window.INKDECK_APPLY_CUSTOM_THEME(null);
  await persistSettings({ theme: 'light', customTheme: null }, 'Reset to default Paper Light theme');
});

$('btnSavePreset').addEventListener('click', async () => {
  const name = $('inpPresetName').value.trim();
  if (!name) return showToast('Enter a theme name first', true);
  savedThemes = savedThemes.filter((t) => t.name.toLowerCase() !== name.toLowerCase());
  savedThemes.unshift({ name, theme: structuredClone(current) });
  $('inpPresetName').value = '';
  renderSavedThemes();
  await persistSettings({ savedThemes }, `Saved preset "${name}"!`);
});

$('btnExportTheme').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ format: 'inkdeck-theme-v1', theme: current }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `inkdeck-theme-${current.presetId || 'custom'}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('Exported theme JSON');
});

$('inpImportTheme').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const json = JSON.parse(await file.text());
    const t = json.theme || json;
    if (!t.bg || !t.card || !t.ink) throw new Error('Invalid theme JSON file');
    current = { ...PRESETS[0].theme, ...t, presetId: 'custom' };
    syncInputsFromState();
    showToast('Imported theme — click Save Theme to keep');
  } catch (err) {
    showToast(err.message, true);
  }
});

init();
