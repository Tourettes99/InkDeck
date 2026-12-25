// InkDeck 2.0 — Netflix-Style Multi-Profile Picker & Manager
(function () {
  const $ = (id) => document.getElementById(id);

  let state = {
    profiles: [],
    activeProfileId: 'default',
    avatars: [],
    colors: [],
    manageMode: false,
    editingId: null,
    selectedAvatar: '🦊',
    selectedColor: '#2563eb',
    clearPinRequested: false,
    unlockTarget: null,
  };

  function showToast(msg, ms = 2600) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { el.hidden = true; }, ms);
  }

  function applyProfileSettingsLocally(s) {
    if (!s) return;
    if (s.theme === 'dark' || s.theme === 'light') {
      document.documentElement.dataset.theme = s.theme;
      localStorage.setItem('inkdeck_theme', s.theme);
    }
    if (s.language === 'da' || s.language === 'en') {
      document.documentElement.dataset.lang = s.language;
      document.documentElement.lang = s.language;
      localStorage.setItem('inkdeck_lang', s.language);
    }
    if (window.INKDECK_APPLY_CUSTOM_THEME) {
      window.INKDECK_APPLY_CUSTOM_THEME(s.customTheme || null);
    } else if (s.customTheme) {
      try { localStorage.setItem('inkdeck_custom_theme', JSON.stringify(s.customTheme)); } catch {}
    } else {
      try { localStorage.removeItem('inkdeck_custom_theme'); } catch {}
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderGrid() {
    const grid = $('profilesGrid');
    const heading = $('profilesHeading');
    const manageBtn = $('btnManageProfiles');
    const meta = $('profilesMeta');

    if (heading) {
      heading.textContent = state.manageMode ? 'Manage Profiles' : "Who's using InkDeck?";
    }
    if (manageBtn) {
      manageBtn.textContent = state.manageMode ? 'Done' : 'Manage Profiles';
      manageBtn.classList.toggle('primary', state.manageMode);
    }
    if (meta) {
      const active = state.profiles.find((p) => p.id === state.activeProfileId);
      meta.textContent = `${state.profiles.length} profile${state.profiles.length === 1 ? '' : 's'}${active ? ` · Active: ${active.name}` : ''}`;
    }

    const cards = state.profiles.map((p) => {
      const stats = p.stats || {};
      const plCount = stats.playlistsCount ?? 0;
      const plugCount = stats.pluginsCount ?? 0;
      const modeLabel = (stats.theme === 'dark') ? 'Dark' : 'Light';
      const langLabel = (stats.language === 'en') ? 'EN' : 'DA';
      const isAct = p.id === state.activeProfileId;

      return `
        <button type="button" class="profile-card ${isAct ? 'is-active' : ''} ${state.manageMode ? 'is-managing' : ''}" data-profile-id="${escapeHtml(p.id)}" role="listitem">
          <div class="profile-avatar-tile" style="background: ${escapeHtml(p.color || '#2563eb')};">
            <span class="profile-emoji" aria-hidden="true">${escapeHtml(p.avatar || '🦊')}</span>
            ${p.hasPin ? '<span class="profile-lock-badge" title="PIN protected">&#128274;</span>' : ''}
            ${isAct ? '<span class="profile-active-dot" title="Active profile"></span>' : ''}
            ${state.manageMode ? '<span class="profile-edit-overlay" aria-hidden="true">&#9998;</span>' : ''}
          </div>
          <div class="profile-name">${escapeHtml(p.name)}</div>
          <div class="profile-meta-pills">
            <span class="mini-tag">${plugCount} plug</span>
            <span class="mini-tag">${plCount} pl</span>
            <span class="mini-tag">${modeLabel}</span>
            <span class="mini-tag">${langLabel}</span>
          </div>
        </button>
      `;
    });

    cards.push(`
      <button type="button" class="profile-card profile-add-card" id="btnAddProfileTile" role="listitem">
        <div class="profile-avatar-tile add-tile">
          <span class="profile-add-plus" aria-hidden="true">+</span>
        </div>
        <div class="profile-name">Add Profile</div>
        <div class="profile-meta-pills">
          <span class="mini-tag">New space</span>
        </div>
      </button>
    `);

    grid.innerHTML = cards.join('');
  }

  function renderModalPickers() {
    $('modalAvatarPreview').textContent = state.selectedAvatar;
    $('modalAvatarPreview').style.background = state.selectedColor;

    $('avatarPicker').innerHTML = state.avatars.map((em) => `
      <button type="button" class="emoji-btn ${em === state.selectedAvatar ? 'selected' : ''}" data-avatar="${escapeHtml(em)}">${escapeHtml(em)}</button>
    `).join('');

    $('colorPicker').innerHTML = state.colors.map((c) => `
      <button type="button" class="swatch-btn ${c.toLowerCase() === state.selectedColor.toLowerCase() ? 'selected' : ''}" data-color="${escapeHtml(c)}" style="background:${escapeHtml(c)}" aria-label="${escapeHtml(c)}"></button>
    `).join('');
  }

  function openProfileModal(profile = null) {
    state.editingId = profile ? profile.id : null;
    state.selectedAvatar = profile ? profile.avatar : (state.avatars[1] || '🦊');
    state.selectedColor = profile ? profile.color : (state.colors[2] || '#2563eb');
    state.clearPinRequested = false;

    $('profileModalTitle').textContent = profile ? `Edit "${profile.name}"` : 'Add Profile';
    $('inpProfileName').value = profile ? profile.name : '';
    $('inpProfilePin').value = '';
    $('profileFormError').hidden = true;

    const hasExistingPin = Boolean(profile && profile.hasPin);
    $('btnClearPin').hidden = !hasExistingPin;
    $('pinHint').textContent = hasExistingPin
      ? 'This profile has a PIN. Leave blank to keep it, type 4 digits to replace, or click Remove PIN.'
      : 'Optional lock required before switching into this profile.';

    const delBtn = $('btnDeleteProfile');
    delBtn.hidden = !profile || Boolean(profile.isPrimary) || profile.id === 'default';

    $('btnSaveProfile').textContent = profile ? 'Save Changes' : 'Create Profile';
    renderModalPickers();
    $('profileModal').hidden = false;
    setTimeout(() => $('inpProfileName').focus(), 40);
  }

  function closeProfileModal() {
    $('profileModal').hidden = true;
    state.editingId = null;
  }

  function openPinModal(profile) {
    state.unlockTarget = profile;
    $('pinTargetPreview').innerHTML = `
      <div class="profile-avatar-tile pin-mini" style="background:${escapeHtml(profile.color)}">${escapeHtml(profile.avatar)}</div>
      <div><strong>${escapeHtml(profile.name)}</strong><small>Enter 4-digit PIN to switch</small></div>
    `;
    $('inpUnlockPin').value = '';
    $('pinError').hidden = true;
    $('pinModal').hidden = false;
    setTimeout(() => $('inpUnlockPin').focus(), 40);
  }

  function closePinModal() {
    $('pinModal').hidden = true;
    state.unlockTarget = null;
  }

  async function loadProfiles() {
    const res = await fetch('/api/profiles');
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Failed to load profiles');
    state.profiles = data.profiles || [];
    state.activeProfileId = data.activeProfileId || 'default';
    state.avatars = data.avatars || ['🏠', '🦊', '🚀', '☕', '🎨', '🎮'];
    state.colors = data.colors || ['#141413', '#15803d', '#2563eb', '#9333ea', '#be123c', '#d97706'];
    renderGrid();
  }

  async function switchToProfile(id, pin = '') {
    try {
      const res = await fetch('/api/profiles/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, pin }),
      });
      const data = await res.json();
      if (!data.ok) {
        if (data.code === 'INVALID_PIN') {
          $('pinError').textContent = 'Incorrect PIN. Please try again.';
          $('pinError').hidden = false;
          $('inpUnlockPin').value = '';
          $('inpUnlockPin').focus();
          return;
        }
        throw new Error(data.error || 'Switch failed');
      }
      applyProfileSettingsLocally(data.settings);
      closePinModal();
      showToast(`Switched to ${data.activeProfile.name} — loading space...`, 1600);
      setTimeout(() => { window.location.href = '/'; }, 380);
    } catch (err) {
      showToast(`Error: ${err.message}`, 3500);
    }
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    const errBox = $('profileFormError');
    errBox.hidden = true;

    const name = $('inpProfileName').value.trim();
    const pin = $('inpProfilePin').value.trim();
    if (!name) {
      errBox.textContent = 'Please enter a profile name.';
      errBox.hidden = false;
      return;
    }
    if (pin && !/^\d{4}$/.test(pin)) {
      errBox.textContent = 'PIN must be exactly 4 digits.';
      errBox.hidden = false;
      return;
    }

    const payload = {
      name,
      avatar: state.selectedAvatar,
      color: state.selectedColor,
    };
    if (pin) payload.pin = pin;
    if (state.clearPinRequested) payload.clearPin = true;

    try {
      const isEdit = Boolean(state.editingId);
      const url = isEdit ? `/api/profiles/${encodeURIComponent(state.editingId)}` : '/api/profiles';
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not save profile');

      closeProfileModal();
      await loadProfiles();
      if (window.INKDECK_REFRESH_PROFILE_UI) window.INKDECK_REFRESH_PROFILE_UI();
      showToast(isEdit ? `Updated "${name}"` : `Created profile "${name}"!`);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    }
  }

  async function handleDeleteProfile() {
    if (!state.editingId || state.editingId === 'default') return;
    const target = state.profiles.find((p) => p.id === state.editingId);
    if (!target) return;
    if (!confirm(`Delete profile "${target.name}" from the switcher? (Its folder in data/profiles/${target.id} can be kept or cleaned manually.)`)) {
      return;
    }
    try {
      const res = await fetch(`/api/profiles/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not delete profile');
      if (data.activeSettings) applyProfileSettingsLocally(data.activeSettings);
      closeProfileModal();
      await loadProfiles();
      if (window.INKDECK_REFRESH_PROFILE_UI) window.INKDECK_REFRESH_PROFILE_UI();
      showToast(`Deleted "${target.name}"`);
    } catch (err) {
      $('profileFormError').textContent = err.message;
      $('profileFormError').hidden = false;
    }
  }

  function bindEvents() {
    $('btnManageProfiles').addEventListener('click', () => {
      state.manageMode = !state.manageMode;
      renderGrid();
    });

    $('profilesGrid').addEventListener('click', (e) => {
      if (e.target.closest('#btnAddProfileTile')) {
        openProfileModal(null);
        return;
      }
      const card = e.target.closest('[data-profile-id]');
      if (!card) return;
      const profile = state.profiles.find((p) => p.id === card.dataset.profileId);
      if (!profile) return;

      if (state.manageMode) {
        openProfileModal(profile);
        return;
      }
      if (profile.hasPin && profile.id !== state.activeProfileId) {
        openPinModal(profile);
        return;
      }
      switchToProfile(profile.id);
    });

    $('avatarPicker').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-avatar]');
      if (!btn) return;
      state.selectedAvatar = btn.dataset.avatar;
      renderModalPickers();
    });

    $('colorPicker').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-color]');
      if (!btn) return;
      state.selectedColor = btn.dataset.color;
      renderModalPickers();
    });

    $('btnClearPin').addEventListener('click', () => {
      state.clearPinRequested = true;
      $('inpProfilePin').value = '';
      $('btnClearPin').hidden = true;
      $('pinHint').textContent = 'PIN will be removed when you save.';
    });

    $('profileForm').addEventListener('submit', handleSaveProfile);
    $('btnDeleteProfile').addEventListener('click', handleDeleteProfile);
    $('btnCloseProfileModal').addEventListener('click', closeProfileModal);
    $('btnCancelProfileModal').addEventListener('click', closeProfileModal);

    $('pinForm').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!state.unlockTarget) return;
      switchToProfile(state.unlockTarget.id, $('inpUnlockPin').value.trim());
    });
    $('btnClosePinModal').addEventListener('click', closePinModal);
    $('btnCancelPinModal').addEventListener('click', closePinModal);

    $('profileModal').addEventListener('click', (e) => { if (e.target === $('profileModal')) closeProfileModal(); });
    $('pinModal').addEventListener('click', (e) => { if (e.target === $('pinModal')) closePinModal(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('profileModal').hidden) closeProfileModal();
        if (!$('pinModal').hidden) closePinModal();
      }
    });
  }

  bindEvents();
  loadProfiles().catch((err) => {
    $('profilesGrid').innerHTML = `<div class="empty-box">Failed to load profiles: ${escapeHtml(err.message)}</div>`;
  });
})();
