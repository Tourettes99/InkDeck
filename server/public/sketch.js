// InkDeck 2.0 — Plugin Sketchpad (800x480) & Native AI Prompt Builder
(function () {
  const $ = (id) => document.getElementById(id);

  const W = 800;
  const H = 480;
  const PAPER = '#f4f3ee';

  const canvas = $('sketchCanvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const guideCanvas = $('guideCanvas');
  const gctx = guideCanvas.getContext('2d');
  const overlayCanvas = $('overlayCanvas');
  const octx = overlayCanvas.getContext('2d');

  let state = {
    tool: 'pen',
    color: '#000000',
    size: 4,
    fontSize: 24,
    fill: false,
    guide: 'thirds',
    drawing: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    history: [],
    historyIdx: -1,
    activeProfileId: 'default',
    activeProfileName: 'Main',
    selectedFeatures: new Set(),
  };

  const MAX_HISTORY = 40;

  function storageKey() {
    return `inkdeck_sketch_v1_${state.activeProfileId || 'default'}`;
  }

  function toast(msg, ms = 2600) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, ms);
  }

  function pushHistory() {
    const snap = canvas.toDataURL('image/png');
    if (state.historyIdx < state.history.length - 1) {
      state.history = state.history.slice(0, state.historyIdx + 1);
    }
    state.history.push(snap);
    if (state.history.length > MAX_HISTORY) {
      state.history.shift();
    }
    state.historyIdx = state.history.length - 1;
    updateUndoRedoButtons();
    saveSketchToLocal();
  }

  function updateUndoRedoButtons() {
    $('btnUndo').disabled = state.historyIdx <= 0;
    $('btnRedo').disabled = state.historyIdx >= state.history.length - 1;
  }

  function restoreFromDataUrl(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.fillStyle = PAPER;
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(img, 0, 0, W, H);
        resolve();
      };
      img.onerror = () => resolve();
      img.src = dataUrl;
    });
  }

  async function undo() {
    if (state.historyIdx <= 0) return;
    state.historyIdx--;
    await restoreFromDataUrl(state.history[state.historyIdx]);
    updateUndoRedoButtons();
    saveSketchToLocal();
  }

  async function redo() {
    if (state.historyIdx >= state.history.length - 1) return;
    state.historyIdx++;
    await restoreFromDataUrl(state.history[state.historyIdx]);
    updateUndoRedoButtons();
    saveSketchToLocal();
  }

  function saveSketchToLocal() {
    try {
      const payload = {
        image: canvas.toDataURL('image/png'),
        name: $('inpDreamName').value,
        playlist: $('selDreamPlaylist').value,
        mode: $('selDreamMode').value,
        refresh: $('selDreamRefresh').value,
        notes: $('txtExtraNotes').value,
        features: [...state.selectedFeatures],
      };
      localStorage.setItem(storageKey(), JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }

  async function loadSketchFromLocal() {
    try {
      const raw = localStorage.getItem(storageKey());
      if (!raw) {
        clearPaper();
        pushHistory();
        return;
      }
      const p = JSON.parse(raw);
      if (p.name) $('inpDreamName').value = p.name;
      if (p.mode) $('selDreamMode').value = p.mode;
      if (p.refresh) $('selDreamRefresh').value = p.refresh;
      if (p.notes) $('txtExtraNotes').value = p.notes;
      if (Array.isArray(p.features)) {
        state.selectedFeatures = new Set(p.features);
        document.querySelectorAll('#featureChips [data-feat]').forEach((btn) => {
          btn.classList.toggle('active', state.selectedFeatures.has(btn.dataset.feat));
        });
      }
      if (p.image) {
        await restoreFromDataUrl(p.image);
        state.history = [p.image];
        state.historyIdx = 0;
        updateUndoRedoButtons();
      } else {
        clearPaper();
        pushHistory();
      }
    } catch {
      clearPaper();
      pushHistory();
    }
  }

  function clearPaper() {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, W, H);
    octx.clearRect(0, 0, W, H);
  }

  function drawGuide() {
    gctx.clearRect(0, 0, W, H);
    const mode = state.guide;
    if (mode === 'none') return;

    gctx.save();
    if (mode === 'grid20' || mode === 'grid40') {
      const step = mode === 'grid20' ? 20 : 40;
      gctx.strokeStyle = 'rgba(20, 20, 19, 0.12)';
      gctx.lineWidth = 1;
      for (let x = step; x < W; x += step) {
        gctx.beginPath(); gctx.moveTo(x + 0.5, 0); gctx.lineTo(x + 0.5, H); gctx.stroke();
      }
      for (let y = step; y < H; y += step) {
        gctx.beginPath(); gctx.moveTo(0, y + 0.5); gctx.lineTo(W, y + 0.5); gctx.stroke();
      }
    } else if (mode === 'thirds') {
      gctx.strokeStyle = 'rgba(37, 99, 235, 0.28)';
      gctx.setLineDash([6, 6]);
      gctx.lineWidth = 1;
      for (const fx of [1 / 3, 2 / 3]) {
        const x = Math.round(W * fx) + 0.5;
        gctx.beginPath(); gctx.moveTo(x, 0); gctx.lineTo(x, H); gctx.stroke();
      }
      for (const fy of [1 / 3, 2 / 3]) {
        const y = Math.round(H * fy) + 0.5;
        gctx.beginPath(); gctx.moveTo(0, y); gctx.lineTo(W, y); gctx.stroke();
      }
      gctx.strokeStyle = 'rgba(20, 20, 19, 0.2)';
      gctx.setLineDash([2, 6]);
      gctx.beginPath(); gctx.moveTo(W / 2 + 0.5, 0); gctx.lineTo(W / 2 + 0.5, H); gctx.stroke();
      gctx.beginPath(); gctx.moveTo(0, H / 2 + 0.5); gctx.lineTo(W, H / 2 + 0.5); gctx.stroke();
    }
    gctx.restore();
  }

  function applyTemplate(tpl) {
    clearPaper();
    ctx.save();
    ctx.strokeStyle = '#000000';
    ctx.fillStyle = '#000000';
    ctx.lineWidth = 3;

    const roundBox = (x, y, w, h, r = 10, fill = null) => {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      ctx.strokeStyle = '#000000';
      ctx.stroke();
    };
    const label = (txt, x, y, size = 20, color = '#555555', align = 'center') => {
      ctx.fillStyle = color;
      ctx.font = `700 ${size}px -apple-system, Segoe UI, sans-serif`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, x, y);
    };

    if (tpl === 'split') {
      roundBox(20, 20, 760, 56, 8, '#ffffff');
      label('HEADER / TITLE', 40, 48, 20, '#000000', 'left');
      label('UPDATED 12:00', 760, 48, 15, '#555555', 'right');
      roundBox(20, 92, 372, 368, 12, '#ffffff');
      label('LEFT PANEL', 206, 266, 24);
      label('(Visual / List / Data)', 206, 298, 16, '#777777');
      roundBox(408, 92, 372, 368, 12, '#ffffff');
      label('RIGHT PANEL', 594, 266, 24);
      label('(Stats / Details / Chart)', 594, 298, 16, '#777777');
    } else if (tpl === 'cards3') {
      roundBox(20, 20, 760, 54, 8, '#000000');
      label('TOP BAR TITLE', 400, 47, 22, '#ffffff');
      for (let i = 0; i < 3; i++) {
        const x = 20 + i * 258;
        roundBox(x, 96, 242, 310, 12, '#ffffff');
        label(`CARD ${i + 1}`, x + 121, 232, 24, '#000000');
        label('Metric / Item', x + 121, 268, 16, '#555555');
      }
      roundBox(20, 422, 760, 38, 8, '#ffffff');
      label('FOOTER / SUMMARY / TIMESTAMP', 400, 441, 15, '#555555');
    } else if (tpl === 'hero') {
      roundBox(20, 20, 760, 340, 14, '#ffffff');
      label('HERO DISPLAY AREA', 400, 175, 36, '#000000');
      label('Big Headline, Number, Weather or Art', 400, 220, 18, '#555555');
      roundBox(20, 378, 760, 82, 12, '#ffffff');
      label('BOTTOM META / CONTROLS / PROGRESS', 400, 419, 18, '#333333');
    } else if (tpl === 'qr') {
      roundBox(20, 20, 520, 440, 12, '#ffffff');
      label('MAIN CONTENT / FEED', 280, 100, 24, '#000000');
      for (let i = 0; i < 4; i++) {
        ctx.strokeStyle = '#aaaaaa';
        ctx.beginPath();
        ctx.roundRect(44, 150 + i * 70, 472, 54, 8);
        ctx.stroke();
        label(`Row ${i + 1}`, 66, 177 + i * 70, 18, '#555555', 'left');
      }
      roundBox(560, 20, 220, 440, 12, '#ffffff');
      drawQrStamp(ctx, 595, 130, 150, '#000000');
      label('SCAN TO ADD', 670, 315, 17, '#000000');
      label('/my-mobile-page', 670, 342, 14, '#555555');
    } else if (tpl === 'art') {
      ctx.fillStyle = '#555555';
      ctx.fillRect(0, 0, W, H);
      roundBox(34, 34, 732, 412, 22, '#f4f3ee');
      label('FULL-BLEED ART / SHADER', 400, 232, 30, '#000000');
      label('With subtle frosted frame', 400, 270, 17, '#555555');
      roundBox(265, 16, 270, 36, 18, '#000000');
      label('STYLE  |  SEED #A1B2', 400, 34, 14, '#ffffff');
    }

    ctx.restore();
    pushHistory();
    toast(tpl === 'blank' ? 'Canvas cleared' : `Loaded "${tpl}" starter layout`);
  }

  function drawQrStamp(target, x, y, s, color) {
    target.save();
    target.fillStyle = '#ffffff';
    target.fillRect(x, y, s, s);
    target.strokeStyle = color;
    target.lineWidth = Math.max(2, Math.round(s * 0.03));
    target.strokeRect(x, y, s, s);

    const cell = s / 7;
    const corner = (cx, cy) => {
      target.fillStyle = color;
      target.fillRect(cx, cy, cell * 2.2, cell * 2.2);
      target.fillStyle = '#ffffff';
      target.fillRect(cx + cell * 0.4, cy + cell * 0.4, cell * 1.4, cell * 1.4);
      target.fillStyle = color;
      target.fillRect(cx + cell * 0.75, cy + cell * 0.75, cell * 0.7, cell * 0.7);
    };
    corner(x + cell * 0.4, y + cell * 0.4);
    corner(x + s - cell * 2.6, y + cell * 0.4);
    corner(x + cell * 0.4, y + s - cell * 2.6);

    target.fillStyle = color;
    const dots = [[3.2, 1.2], [3.6, 2.2], [3.2, 3.2], [4.2, 3.2], [5.2, 3.2], [3.2, 4.4], [4.4, 4.4], [5.4, 5.2], [4.2, 5.5], [2.4, 3.5]];
    for (const [dx, dy] of dots) {
      target.fillRect(x + dx * cell, y + dy * cell, cell * 0.72, cell * 0.72);
    }
    target.restore();
  }

  function drawChartStamp(target, x, y, w, h, color) {
    target.save();
    target.fillStyle = '#ffffff';
    target.strokeStyle = color;
    target.lineWidth = 2.5;
    target.beginPath();
    target.roundRect(x, y, w, h, 8);
    target.fill();
    target.stroke();

    const vals = [0.35, 0.62, 0.48, 0.85, 0.56, 0.92, 0.72];
    const padX = w * 0.08;
    const padY = h * 0.16;
    const plotW = w - padX * 2;
    const plotH = h - padY * 2;
    const bw = (plotW / vals.length) * 0.68;
    target.fillStyle = color;
    vals.forEach((v, i) => {
      const bx = x + padX + (plotW / vals.length) * i;
      const bh = Math.max(4, plotH * v);
      target.fillRect(bx, y + h - padY - bh, bw, bh);
    });
    target.restore();
  }

  function drawArrow(target, x1, y1, x2, y2, color, width) {
    target.save();
    target.strokeStyle = color;
    target.fillStyle = color;
    target.lineWidth = width;
    target.lineCap = 'round';
    target.beginPath();
    target.moveTo(x1, y1);
    target.lineTo(x2, y2);
    target.stroke();

    const ang = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.max(12, width * 3.5);
    target.beginPath();
    target.moveTo(x2, y2);
    target.lineTo(x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45));
    target.lineTo(x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45));
    target.closePath();
    target.fill();
    target.restore();
  }

  function drawShape(target, tool, x1, y1, x2, y2) {
    const x = Math.min(x1, x2);
    const y = Math.min(y1, y2);
    const w = Math.abs(x2 - x1);
    const h = Math.abs(y2 - y1);

    target.save();
    target.strokeStyle = state.color;
    target.fillStyle = state.color;
    target.lineWidth = state.size;
    target.lineCap = 'round';
    target.lineJoin = 'round';

    if (tool === 'rect') {
      target.beginPath();
      target.roundRect(x, y, w, h, 8);
      if (state.fill) target.fill();
      target.stroke();
    } else if (tool === 'circle') {
      target.beginPath();
      target.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
      if (state.fill) target.fill();
      target.stroke();
    } else if (tool === 'line') {
      target.beginPath();
      target.moveTo(x1, y1);
      target.lineTo(x2, y2);
      target.stroke();
    } else if (tool === 'arrow') {
      drawArrow(target, x1, y1, x2, y2, state.color, state.size);
    } else if (tool === 'qr') {
      const s = Math.max(60, Math.min(w, h) || 120);
      drawQrStamp(target, x1, y1, s, state.color);
    } else if (tool === 'chart') {
      drawChartStamp(target, x, y, Math.max(120, w), Math.max(70, h), state.color);
    }
    target.restore();
  }

  function canvasCoords(e) {
    const rect = canvas.getBoundingClientRect();
    const sx = W / Math.max(1, rect.width);
    const sy = H / Math.max(1, rect.height);
    return {
      x: Math.max(0, Math.min(W, Math.round((e.clientX - rect.left) * sx))),
      y: Math.max(0, Math.min(H, Math.round((e.clientY - rect.top) * sy))),
    };
  }

  function handlePointerDown(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const { x, y } = canvasCoords(e);

    if (state.tool === 'text') {
      const txt = prompt('Text to place on sketch:');
      if (txt && txt.trim()) {
        ctx.save();
        ctx.fillStyle = state.color;
        ctx.font = `700 ${state.fontSize}px -apple-system, Segoe UI, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(txt.trim(), x, y);
        ctx.restore();
        pushHistory();
      }
      return;
    }

    state.drawing = true;
    state.startX = x;
    state.startY = y;
    state.lastX = x;
    state.lastY = y;
    canvas.setPointerCapture(e.pointerId);

    if (state.tool === 'pen' || state.tool === 'eraser') {
      ctx.save();
      ctx.strokeStyle = state.tool === 'eraser' ? PAPER : state.color;
      ctx.lineWidth = state.tool === 'eraser' ? Math.max(10, state.size * 2.5) : state.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 0.1, y + 0.1);
      ctx.stroke();
      ctx.restore();
    }
  }

  function handlePointerMove(e) {
    const { x, y } = canvasCoords(e);
    $('cursorCoord').textContent = `x: ${x}, y: ${y}`;
    if (!state.drawing) return;

    if (state.tool === 'pen' || state.tool === 'eraser') {
      ctx.save();
      ctx.strokeStyle = state.tool === 'eraser' ? PAPER : state.color;
      ctx.lineWidth = state.tool === 'eraser' ? Math.max(10, state.size * 2.5) : state.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(state.lastX, state.lastY);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.restore();
      state.lastX = x;
      state.lastY = y;
    } else {
      octx.clearRect(0, 0, W, H);
      drawShape(octx, state.tool, state.startX, state.startY, x, y);
    }
  }

  function handlePointerUp(e) {
    if (!state.drawing) return;
    state.drawing = false;
    const { x, y } = canvasCoords(e);
    if (state.tool !== 'pen' && state.tool !== 'eraser') {
      octx.clearRect(0, 0, W, H);
      drawShape(ctx, state.tool, state.startX, state.startY, x, y);
    }
    pushHistory();
  }

  function buildAiPrompt() {
    const name = $('inpDreamName').value.trim() || 'My Custom Plugin';
    const plSel = $('selDreamPlaylist');
    const plId = plSel.value || 'standard';
    const plName = plSel.options[plSel.selectedIndex]?.textContent || plId;
    const mode = $('selDreamMode').value;
    const refreshVal = $('selDreamRefresh').value;
    const extra = $('txtExtraNotes').value.trim();

    const modeDesc =
      mode === '1bit'
        ? 'Crisp 1-bit monochrome (`mode: "1bit"`, high-contrast text/QR clarity)'
        : mode === '2bit'
          ? 'Rich 2-bit 4-gray (`mode: "2bit"`, smooth tonal shades for art/photos)'
          : 'Auto Content-Adaptive C++17 E-Paper Engine (let InkDeck dynamically select optimal 1-bit / 4-gray profile)';

    const refreshDesc =
      refreshVal === 'event'
        ? 'Refresh on QR mobile action or physical rear button press'
        : `Refresh every ${refreshVal === '300' ? '5 minutes' : refreshVal === '900' ? '15 minutes' : refreshVal === '3600' ? '1 hour' : '24 hours'} (refreshSeconds: ${refreshVal})`;

    const featList = [...state.selectedFeatures];
    const lines = [
      `Build a new InkDeck 2.0 plugin based on the attached 800x480 wireframe sketch.`,
      ``,
      `### Plugin Spec`,
      `- **Name**: ${name}`,
      `- **Target Profile**: ${state.activeProfileName} (id: \`${state.activeProfileId}\` — store in this active profile's isolated \`plugins/\` folder via \`POST /api/plugins\`)`,
      `- **Target Playlist**: ${plName} (id: \`${plId}\`)`,
      `- **Display**: TRMNL OG 7.5" UC8179, exact 800x480 px (4-gray e-paper: #000000, #555555, #aaaaaa, #f4f3ee/#ffffff)`,
      `- **Render Pipeline**: ${modeDesc}`,
      `- **Cadence**: ${refreshDesc}`,
      ``,
      `### Sketch Notes`,
      `- Follow the layout and proportions shown in the attached 800x480 sketch PNG.`,
      `- Any red or blue strokes/arrows on the sketch are annotations/instructions only (do NOT draw them on the e-paper screen).`,
      ``,
      `### Technical InkDeck Requirements`,
      `- Provide \`plugin.json\`, \`index.html\`, \`styles.css\`, \`app.js\` (and \`data.js\` if fetching or persisting data).`,
      `- Keep all assets 100% local/standalone (no TRMNL cloud dependencies).`,
      `- If persisting any plugin data or cache, use \`getActiveDataDir()\` / \`storageDir\` so it stays isolated per user profile.`,
      `- Make typography sharp, bold, high-contrast, and comfortably readable from across a room on e-paper.`,
    ];

    if (featList.length > 0) {
      lines.push(``, `### Requested Features`);
      for (const f of featList) lines.push(`- ${f}`);
    }

    if (extra) {
      lines.push(``, `### Additional Instructions`, extra);
    }

    lines.push(``, `---`, `After creating the plugin, render a preview and confirm it looks clean at 800x480.`);

    $('txtGeneratedPrompt').value = lines.join('\n');
    saveSketchToLocal();
  }

  async function copyImage() {
    try {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Could not export PNG');
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        toast('Image copied! Paste it (Ctrl+V) into your AI chat.');
        return;
      }
      throw new Error('Clipboard image API unavailable in this browser context');
    } catch {
      downloadPng();
      toast('Clipboard image blocked here — downloaded PNG instead!');
    }
  }

  function downloadPng() {
    const slug = ($('inpDreamName').value.trim() || 'inkdeck-plugin-sketch')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'inkdeck-sketch';
    const a = document.createElement('a');
    a.download = `${slug}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  }

  async function copyPrompt() {
    const text = $('txtGeneratedPrompt').value;
    try {
      await navigator.clipboard.writeText(text);
      toast('AI prompt copied! Paste it under your sketch image.');
    } catch {
      $('txtGeneratedPrompt').select();
      document.execCommand('copy');
      toast('AI prompt copied!');
    }
  }

  async function loadMeta() {
    try {
      const [prRes, plRes] = await Promise.all([fetch('/api/profiles'), fetch('/api/playlists')]);
      const prData = prRes.ok ? await prRes.json() : null;
      const plData = plRes.ok ? await plRes.json() : null;

      if (prData?.activeProfile) {
        state.activeProfileId = prData.activeProfile.id;
        state.activeProfileName = prData.activeProfile.name;
      }
      if (plData?.playlists?.length) {
        const sel = $('selDreamPlaylist');
        sel.innerHTML = plData.playlists.map((pl) => `<option value="${pl.id}">${pl.name}</option>`).join('');
        if (plData.activePlaylistId) sel.value = plData.activePlaylistId;
      }
      $('sketchMeta').textContent = `800×480 · Profile: ${state.activeProfileName}`;
    } catch {
      // keep defaults
    }
    await loadSketchFromLocal();
    buildAiPrompt();
  }

  function bindEvents() {
    $('toolGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tool]');
      if (!btn) return;
      state.tool = btn.dataset.tool;
      document.querySelectorAll('#toolGroup [data-tool]').forEach((b) => b.classList.toggle('active', b === btn));
    });

    $('colorGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-color]');
      if (!btn) return;
      state.color = btn.dataset.color;
      document.querySelectorAll('#colorGroup [data-color]').forEach((b) => b.classList.toggle('active', b === btn));
      if (state.tool === 'eraser') {
        state.tool = 'pen';
        document.querySelectorAll('#toolGroup [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === 'pen'));
      }
    });

    $('rngSize').addEventListener('input', (e) => {
      state.size = Number(e.target.value);
      $('lblSize').textContent = `${state.size}px`;
    });
    $('selFontSize').addEventListener('change', (e) => { state.fontSize = Number(e.target.value); });
    $('chkFill').addEventListener('change', (e) => { state.fill = e.target.checked; });
    $('selGuide').addEventListener('change', (e) => { state.guide = e.target.value; drawGuide(); });

    $('btnUndo').addEventListener('click', undo);
    $('btnRedo').addEventListener('click', redo);
    $('btnClearCanvas').addEventListener('click', () => {
      if (!confirm('Clear the entire sketch?')) return;
      applyTemplate('blank');
    });

    document.querySelectorAll('[data-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => applyTemplate(btn.dataset.tpl));
    });

    document.querySelectorAll('#featureChips [data-feat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const feat = btn.dataset.feat;
        if (state.selectedFeatures.has(feat)) state.selectedFeatures.delete(feat);
        else state.selectedFeatures.add(feat);
        btn.classList.toggle('active', state.selectedFeatures.has(feat));
        buildAiPrompt();
      });
    });

    ['inpDreamName', 'selDreamPlaylist', 'selDreamMode', 'selDreamRefresh', 'txtExtraNotes'].forEach((id) => {
      $(id).addEventListener('input', buildAiPrompt);
      $(id).addEventListener('change', buildAiPrompt);
    });

    $('btnCopyImage').addEventListener('click', copyImage);
    $('btnCopyImageBottom').addEventListener('click', copyImage);
    $('btnDownloadPng').addEventListener('click', downloadPng);
    $('btnCopyPrompt').addEventListener('click', copyPrompt);
    $('btnCopyPromptBottom').addEventListener('click', copyPrompt);

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointercancel', handlePointerUp);

    document.addEventListener('keydown', (e) => {
      const tag = (e.target?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      const keyMap = { p: 'pen', r: 'rect', c: 'circle', l: 'line', a: 'arrow', t: 'text', e: 'eraser' };
      const mapped = keyMap[e.key.toLowerCase()];
      if (mapped) {
        state.tool = mapped;
        document.querySelectorAll('#toolGroup [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === mapped));
      }
    });
  }

  clearPaper();
  drawGuide();
  bindEvents();
  loadMeta();
})();
