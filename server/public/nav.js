// Shared InkDeck Hamburger Navigation Drawer + Theme & Language Loader
(function () {
  const path = window.location.pathname || '/';
  const is = (p) => path.startsWith(p);
  const isStudio =
    !is('/profiles') && !is('/gallery') && !is('/timeline') && !is('/inspiration') &&
    !is('/saved') && !is('/sketch') && !is('/calendar') && !is('/recharge') &&
    !is('/health') && !is('/backup') && !is('/themes') && !is('/settings');

  let activeProfileCache = null;

  function escHtml(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderProfileChip() {
    const p = activeProfileCache;
    if (!p) return;

    // Compact avatar pill inside topbar on every page
    const topbar = document.querySelector('.topbar');
    if (topbar && !is('/profiles')) {
      let pill = document.getElementById('inkTopProfilePill');
      if (!pill) {
        pill = document.createElement('a');
        pill.id = 'inkTopProfilePill';
        pill.href = '/profiles';
        pill.className = 'topbar-profile-pill';
        const meta = topbar.querySelector('.topbar-meta');
        if (meta) {
          let wrap = topbar.querySelector('.topbar-right-wrap');
          if (!wrap) {
            wrap = document.createElement('div');
            wrap.className = 'topbar-right-wrap';
            meta.parentNode.insertBefore(wrap, meta);
            wrap.appendChild(meta);
          }
          wrap.insertBefore(pill, meta);
        } else {
          topbar.appendChild(pill);
        }
      }
      pill.title = label(`Aktiv profil: ${p.name} — klik for at skifte`, `Active profile: ${p.name} — click to switch`);
      pill.innerHTML = `<span class="tpp-avatar" style="background:${escHtml(p.color || '#2563eb')}">${escHtml(p.avatar || '🏠')}</span><span class="tpp-name">${escHtml(p.name || 'Main')}</span>`;
    }

    // Drawer profile banner
    const slot = document.getElementById('inkDrawerProfileSlot');
    if (slot) {
      slot.innerHTML = `
        <a href="/profiles" class="drawer-profile-card">
          <span class="dpc-avatar" style="background:${escHtml(p.color || '#2563eb')}">${escHtml(p.avatar || '🏠')}</span>
          <span class="dpc-info">
            <strong>${escHtml(p.name || 'Main')}</strong>
            <small>${label('Skift bruger / profil', 'Switch user / profile')}</small>
          </span>
          <span class="dpc-arrow" aria-hidden="true">&#8644;</span>
        </a>
      `;
    }
  }

  function fetchActiveProfile() {
    fetch('/api/profiles')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.ok && d.activeProfile) {
          activeProfileCache = d.activeProfile;
          renderProfileChip();
        }
      })
      .catch(() => {});
  }
  window.INKDECK_REFRESH_PROFILE_UI = fetchActiveProfile;

  const FONT_MAP = {
    sans: '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
    serif: 'Georgia, "Times New Roman", Cambria, serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    rounded: '"Segoe UI", "Trebuchet MS", "Nunito", system-ui, sans-serif',
  };
  const SHADOW_MAP = {
    none: 'none',
    soft: '0 4px 16px rgba(0,0,0,0.08)',
    elevated: '0 14px 36px rgba(0,0,0,0.18)',
  };
  const PAD_MAP = {
    compact: '11px 13px',
    normal: '16px 18px',
    spacious: '22px 24px',
  };

  function applyCustomTheme(t) {
    let styleEl = document.getElementById('inkCustomThemeStyle');
    if (!t) {
      if (styleEl) styleEl.remove();
      try { localStorage.removeItem('inkdeck_custom_theme'); } catch {}
      return;
    }
    try { localStorage.setItem('inkdeck_custom_theme', JSON.stringify(t)); } catch {}
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'inkCustomThemeStyle';
      document.head.appendChild(styleEl);
    }
    const font = FONT_MAP[t.fontFamily] || FONT_MAP.sans;
    const shadow = SHADOW_MAP[t.shadow] || SHADOW_MAP.soft;
    const pad = PAD_MAP[t.density] || PAD_MAP.normal;
    const r = Number(t.radiusPx ?? 12);
    const b = Number(t.borderPx ?? 1);
    const scale = Number(t.scalePct ?? 100);
    styleEl.textContent = `
      html {
        font-size: ${(16 * scale / 100).toFixed(2)}px;
      }
      html[data-theme] {
        --bg: ${t.bg} !important;
        --card: ${t.card} !important;
        --ink: ${t.ink} !important;
        --muted: ${t.muted} !important;
        --border: ${t.border} !important;
        --green: ${t.green} !important;
        --amber: ${t.amber} !important;
      }
      body {
        background: ${t.bg} !important;
        color: ${t.ink} !important;
        font-family: ${font} !important;
      }
      .topbar, .nav-drawer-head {
        background: ${t.topbar} !important;
        color: ${t.topbarText} !important;
      }
      .card, .kpi-card, .gallery-card, .pin-card, .saved-row, .cal-month-card, .backup-file-row, .modal-box {
        background-color: ${t.card};
        border-color: ${t.border} !important;
        border-width: ${b}px !important;
        border-radius: ${r}px !important;
        box-shadow: ${shadow};
      }
      .card { padding: ${pad}; }
      .btn, .toolbar-search, .toolbar-select, .pill-btn, input, select, textarea {
        border-radius: ${Math.max(2, Math.round(r * 0.65))}px !important;
      }
      .btn.primary, .card .btn.primary, .gallery-card .btn.primary, .pin-card .btn.primary, .page-hero .btn.primary, .modal-box .btn.primary, .pill-btn.active, .scope-tab.active, .nav-link.active {
        background: ${t.accentBg} !important;
        color: ${t.accentText} !important;
        border-color: ${t.accentBg} !important;
      }
      .nav-link.active small, .nav-link.active .nav-icon {
        color: ${t.accentText} !important;
      }
    `;
  }
  window.INKDECK_APPLY_CUSTOM_THEME = applyCustomTheme;

  // Apply persisted theme immediately from localStorage (prevents flash), then sync with server
  const cachedTheme = localStorage.getItem('inkdeck_theme') || 'light';
  const cachedLang = localStorage.getItem('inkdeck_lang') || 'da';
  document.documentElement.dataset.theme = cachedTheme;
  document.documentElement.dataset.lang = cachedLang;
  window.INKDECK_PREFS = { theme: cachedTheme, language: cachedLang };

  // Prevent visible Danish->English snap on initial page paint when English mode is active
  if (cachedLang === 'en') {
    document.documentElement.setAttribute('data-i18n-pending', '1');
    setTimeout(() => document.documentElement.removeAttribute('data-i18n-pending'), 400);
  }
  try {
    const rawCustom = localStorage.getItem('inkdeck_custom_theme');
    if (rawCustom) applyCustomTheme(JSON.parse(rawCustom));
  } catch {}

  function label(da, en) {
    return (document.documentElement.dataset.lang === 'en') ? en : da;
  }

  function applyPrefs(prefs) {
    if (!prefs) return;
    if (prefs.theme === 'dark' || prefs.theme === 'light') {
      document.documentElement.dataset.theme = prefs.theme;
      localStorage.setItem('inkdeck_theme', prefs.theme);
      window.INKDECK_PREFS.theme = prefs.theme;
    }
    if (prefs.language === 'da' || prefs.language === 'en') {
      document.documentElement.dataset.lang = prefs.language;
      document.documentElement.lang = prefs.language;
      localStorage.setItem('inkdeck_lang', prefs.language);
      window.INKDECK_PREFS.language = prefs.language;
      if (prefs.language === 'en' && window.INKDECK_TRANSLATE_PAGE) {
        window.INKDECK_TRANSLATE_PAGE();
      }
    }
  }
  window.INKDECK_APPLY_PREFS = applyPrefs;

  // Load full-app DA -> EN UI translator automatically across every page
  if (!document.getElementById('inkI18nScript')) {
    const s = document.createElement('script');
    s.id = 'inkI18nScript';
    s.src = '/i18n.js';
    s.defer = true;
    document.head.appendChild(s);
  }

  fetch('/api/settings')
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d && d.ok && d.settings) {
        const prevLang = document.documentElement.dataset.lang;
        applyPrefs(d.settings);
        applyCustomTheme(d.settings.customTheme || null);
        if (d.settings.language !== prevLang) renderDrawerContent();
        if (d.settings.language === 'en' && window.INKDECK_TRANSLATE_PAGE) {
          window.INKDECK_TRANSLATE_PAGE();
        }
      }
    })
    .catch(() => {});

  function renderDrawerContent() {
    const drawer = document.getElementById('inkNavDrawer');
    if (!drawer) return;

    drawer.innerHTML = `
      <div class="nav-drawer-head">
        <div class="nav-drawer-brand">
          <span class="dot"></span>
          <span>InkDeck <span class="nav-ver">2.0</span></span>
        </div>
        <button type="button" class="nav-close-btn" id="btnNavClose" aria-label="${label('Luk menu', 'Close menu')}">&times;</button>
      </div>

      <div id="inkDrawerProfileSlot" class="drawer-profile-slot"></div>

      <nav class="nav-links">
        <div class="nav-section-label">${label('Overblik', 'Overview')}</div>
        <a href="/profiles" class="nav-link ${is('/profiles') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#128101;</span>
          <span class="nav-text"><strong>${label('Profiler', 'Profiles')}</strong><small>${label('Skift bruger / eget rum', 'Switch user / private space')}</small></span>
        </a>
        <a href="/" class="nav-link ${isStudio ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#9635;</span>
          <span class="nav-text"><strong>Studio</strong><small>${label('Live preview, playlister & strøm', 'Live preview, playlists & power')}</small></span>
        </a>
        <a href="/gallery" class="nav-link ${is('/gallery') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#9638;</span>
          <span class="nav-text"><strong>${label('Plugin-galleri', 'Plugin Gallery')}</strong><small>${label('Gemte PNG-renders (auto-opdateret)', 'Saved PNG renders (auto-updated)')}</small></span>
        </a>
        <a href="/timeline" class="nav-link ${is('/timeline') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#9719;</span>
          <span class="nav-text"><strong>${label('Årstidslinje', 'Year Timeline')}</strong><small>${label('Hvad blev vist i år & heatmap', 'What got shown this year & heatmap')}</small></span>
        </a>
        <a href="/calendar" class="nav-link ${is('/calendar') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#128197;</span>
          <span class="nav-text"><strong>${label('Årskalender', 'Year Calendar')}</strong><small>${label('Bookinger & plan over hele året', 'Bookings & full-year planner')}</small></span>
        </a>

        <div class="nav-divider"></div>
        <div class="nav-section-label">${label('Inspiration & AI', 'Inspiration & AI')}</div>
        <a href="/inspiration" class="nav-link ${is('/inspiration') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#10022;</span>
          <span class="nav-text"><strong>Inspiration</strong><small>${label('TRMNL plugins & recipes (Pinterest)', 'TRMNL plugins & recipes (Pinterest)')}</small></span>
        </a>
        <a href="/saved" class="nav-link ${is('/saved') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#9733;</span>
          <span class="nav-text"><strong>${label('Gemte pins', 'Saved Pins')}</strong><small>${label('Udvidelig liste, noter & sammenlign', 'Expandable list, notes & compare')}</small></span>
        </a>
        <a href="/sketch" class="nav-link ${is('/sketch') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#9998;</span>
          <span class="nav-text"><strong>${label('Plugin-tegnebræt', 'Plugin Sketchpad')}</strong><small>${label('Tegn mockup & kopiér AI-prompt', 'Draw mockup & copy AI prompt')}</small></span>
        </a>

        <div class="nav-divider"></div>
        <div class="nav-section-label">${label('Drift & System', 'Device & System')}</div>
        <a href="/recharge" class="nav-link ${is('/recharge') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#9889;</span>
          <span class="nav-text"><strong>${label('Opladningsplan', 'Recharge Planner')}</strong><small>${label('Påmindelse om næste opladning', 'Reminder for next charge')}</small></span>
        </a>
        <a href="/health" class="nav-link ${is('/health') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#9829;</span>
          <span class="nav-text"><strong>${label('Enhedsstatus & log', 'Device Health & Log')}</strong><small>${label('Synk-historik, RSSI & eksport', 'Sync history, RSSI & export')}</small></span>
        </a>
        <a href="/backup" class="nav-link ${is('/backup') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#8681;</span>
          <span class="nav-text"><strong>${label('Backup & gendan', 'Backup & Restore')}</strong><small>${label('Eksportér / gendan alle JSON-data', 'Export / restore all JSON data')}</small></span>
        </a>
        <a href="/themes" class="nav-link ${is('/themes') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#127912;</span>
          <span class="nav-text"><strong>${label('Tema-studie', 'Theme Studio')}</strong><small>${label('1-klik temaer, farver & live preview', '1-click presets, colors & live preview')}</small></span>
        </a>
        <a href="/settings" class="nav-link ${is('/settings') ? 'active' : ''}">
          <span class="nav-icon" aria-hidden="true">&#9881;</span>
          <span class="nav-text"><strong>${label('Indstillinger', 'Settings')}</strong><small>${label('Tema, sprog & skærmkalibrering', 'Theme, language & display calibration')}</small></span>
        </a>

        <div class="nav-divider"></div>
        <div class="nav-section-label">${label('Mobil / QR-sider', 'Mobile / QR Pages')}</div>
        <a href="/done" class="nav-link compact">
          <span class="nav-icon" aria-hidden="true">&#10003;</span>
          <span class="nav-text"><strong>${label('Opgaver', 'Completed Tasks')}</strong><small>/done</small></span>
        </a>
        <a href="/intake" class="nav-link compact">
          <span class="nav-icon" aria-hidden="true">&#43;</span>
          <span class="nav-text"><strong>${label('Dagsrytme', 'Daily Counters')}</strong><small>/intake</small></span>
        </a>
        <a href="/cards" class="nav-link compact">
          <span class="nav-icon" aria-hidden="true">&#9830;</span>
          <span class="nav-text"><strong>Acrylic Vejrkort</strong><small>/cards</small></span>
        </a>
      </nav>

      <div class="nav-drawer-foot">
        <span class="mono">TRMNL OG · 800&times;480 · 100% lokal</span>
      </div>
    `;
  }

  function buildNav() {
    if (document.getElementById('inkNavDrawer')) return;

    const backdrop = document.createElement('div');
    backdrop.id = 'inkNavBackdrop';
    backdrop.className = 'nav-backdrop';
    backdrop.hidden = true;

    const drawer = document.createElement('aside');
    drawer.id = 'inkNavDrawer';
    drawer.className = 'nav-drawer';
    drawer.setAttribute('aria-label', 'InkDeck navigation');
    drawer.setAttribute('aria-hidden', 'true');

    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);
    renderDrawerContent();
    renderProfileChip();
    fetchActiveProfile();

    function setOpen(open) {
      drawer.classList.toggle('open', open);
      drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
      backdrop.hidden = !open;
      document.body.classList.toggle('nav-open', open);
      const btn = document.getElementById('btnMenuToggle');
      if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    document.addEventListener('click', (e) => {
      if (e.target.closest('#btnMenuToggle')) {
        setOpen(!drawer.classList.contains('open'));
      } else if (e.target.closest('#btnNavClose') || e.target === backdrop) {
        setOpen(false);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && drawer.classList.contains('open')) {
        setOpen(false);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildNav);
  } else {
    buildNav();
  }
})();
