// Mondrian Year — Days Left (100% Local De Stijl Generative E-Paper Artwork)
(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const W = 800;
  const H = 480;
  const BAR = 6; // Bold whole-pixel Mondrian black bar width (sharp on UC8179)

  const MONTHS_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const MONTHS_DA = ['JAN', 'FEB', 'MAR', 'APR', 'MAJ', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEC'];

  // Deterministic mulberry32 PRNG seeded from daily hex
  function hashStr(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function el(tag, attrs = {}, text = null) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    if (text !== null) node.textContent = String(text);
    return node;
  }

  function fallbackData() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const day = now.getDate();
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const totalDays = leap ? 366 : 365;
    const months = [];
    let doy = 0;
    for (let m = 1; m <= 12; m++) {
      const dim = new Date(Date.UTC(year, m, 0)).getUTCDate();
      const startDoy = (months.length ? months[months.length - 1].endDoy : 0) + 1;
      const endDoy = startDoy + dim - 1;
      if (m < month) doy += dim;
      else if (m === month) doy += day;
      months.push({ month: m, days: dim, startDoy, endDoy });
    }
    const quarter = Math.ceil(month / 3);
    const quarters = [1, 2, 3, 4].map((q) => {
      const ms = (q - 1) * 3 + 1;
      let qt = 0, qd = 0;
      for (let m = ms; m < ms + 3; m++) {
        qt += months[m - 1].days;
        if (m < month) qd += months[m - 1].days;
        else if (m === month) qd += day;
      }
      return { q, done: qd, total: qt, pct: Math.round((qd / qt) * 100), active: q === quarter };
    });
    const daysLeft = Math.max(0, totalDays - doy);
    return {
      dateKey: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      timeHm: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      year, month, day, isLeap: leap, totalDays,
      dayOfYear: doy, daysElapsed: doy, daysLeft,
      isoWeek: Math.max(1, Math.ceil(doy / 7)),
      totalWeeks: 52, weeksLeft: Math.max(0, 52 - Math.ceil(doy / 7)),
      quarter, pctElapsed: Number(((doy / totalDays) * 100).toFixed(1)),
      pctLeft: Number(((daysLeft / totalDays) * 100).toFixed(1)),
      months, quarters,
      seedHex: hashStr(`${year}-${month}-${day}`).toString(16).toUpperCase().padStart(8, '0').slice(0, 8),
      focusPhrase: 'Focus on what matters',
      language: 'en',
      textureStyle: 'lithograph',
    };
  }

  function wrapLines(text, maxChars, maxLines = 2) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    for (const w of words) {
      if (!cur) cur = w;
      else if ((cur + ' ' + w).length <= maxChars) cur += ' ' + w;
      else {
        lines.push(cur);
        cur = w;
        if (lines.length === maxLines - 1) break;
      }
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    return lines;
  }

  function definePatterns(defs, style) {
    // Print-safe e-paper lithograph patterns mapped strictly to #000000, #555555, #AAAAAA, #FFFFFF
    // 1. Diagonal hatch (classic architectural "Red" pigment analog)
    const pHatch = el('pattern', {
      id: 'patHatch',
      width: 10,
      height: 10,
      patternUnits: 'userSpaceOnUse',
      patternTransform: 'rotate(45)',
    });
    pHatch.appendChild(el('rect', { width: 10, height: 10, fill: '#AAAAAA' }));
    pHatch.appendChild(el('rect', { width: 3, height: 10, fill: '#000000' }));
    defs.appendChild(pHatch);

    // 2. Ben-Day dot field (Bauhaus "Yellow" pigment analog)
    const pDots = el('pattern', {
      id: 'patDots',
      width: 8,
      height: 8,
      patternUnits: 'userSpaceOnUse',
    });
    pDots.appendChild(el('rect', { width: 8, height: 8, fill: '#FFFFFF' }));
    pDots.appendChild(el('circle', { cx: 2, cy: 2, r: 1.5, fill: '#555555' }));
    pDots.appendChild(el('circle', { cx: 6, cy: 6, r: 1.5, fill: '#555555' }));
    defs.appendChild(pDots);

    // 3. Tight cross-grid (architectural "Blue" pigment analog)
    const pGrid = el('pattern', {
      id: 'patGrid',
      width: 8,
      height: 8,
      patternUnits: 'userSpaceOnUse',
    });
    pGrid.appendChild(el('rect', { width: 8, height: 8, fill: '#555555' }));
    pGrid.appendChild(el('line', { x1: 0, y1: 0, x2: 8, y2: 0, stroke: '#000000', 'stroke-width': 1 }));
    pGrid.appendChild(el('line', { x1: 0, y1: 0, x2: 0, y2: 8, stroke: '#000000', 'stroke-width': 1 }));
    defs.appendChild(pGrid);

    // Map semantic De Stijl pigment roles to clean e-paper fills based on user style
    if (style === 'minimal') {
      return {
        red: '#AAAAAA',
        blue: '#555555',
        yellow: '#FFFFFF',
        dark: '#000000',
        paper: '#FFFFFF',
      };
    }
    if (style === 'classic') {
      return {
        red: '#555555',
        blue: '#000000',
        yellow: '#AAAAAA',
        dark: '#000000',
        paper: '#FFFFFF',
      };
    }
    // default: lithograph
    return {
      red: 'url(#patHatch)',
      blue: '#555555',
      yellow: 'url(#patDots)',
      dark: '#000000',
      paper: '#FFFFFF',
    };
  }

  function render() {
    const svg = document.getElementById('stage');
    svg.innerHTML = '';

    const ink = window.INKDECK || {};
    const d = (ink.data && ink.data.totalDays) ? ink.data : fallbackData();
    const cfg = ink.config || {};

    const lang = cfg.language === 'da' || d.language === 'da' ? 'da' : 'en';
    const isDa = lang === 'da';
    const mNames = isDa ? MONTHS_DA : MONTHS_EN;
    const style = ['classic', 'lithograph', 'minimal'].includes(cfg.textureStyle || d.textureStyle)
      ? (cfg.textureStyle || d.textureStyle)
      : 'lithograph';
    const phrase = String(cfg.focusPhrase || d.focusPhrase || (isDa ? 'Fokusér på det vigtigste' : 'Focus on what matters')).trim();
    const seedHex = String(d.seedHex || '2026DE57');
    const rng = mulberry32(hashStr(seedHex));

    const defs = el('defs');
    const palette = definePatterns(defs, style);
    svg.appendChild(defs);

    // Crisp outer paper ground
    svg.appendChild(el('rect', { x: 0, y: 0, width: W, height: H, fill: '#FFFFFF' }));

    // =========================================================================
    // Neoplasticist Macro-Architecture (Outer frame + daily shifting beams)
    // =========================================================================
    // Slight daily shift keeps composition fresh like a real Mondrian exhibition
    const splitX = 486 + Math.round((rng() - 0.5) * 18); // Left art/hero ~61%, right year matrix ~39%
    const topBandH = 62 + Math.round((rng() - 0.5) * 10); // Top museum stripe
    const botBandY = 382 + Math.round((rng() - 0.5) * 10); // Bottom quarters/focus band
    const leftSubX = 112 + Math.round((rng() - 0.5) * 34); // Vertical generative stripe on left
    const heroRightStripX = splitX - (68 + Math.round(rng() * 24)); // Vertical accent strip next to hero

    // Helper: filled architectural cell clipped neatly inside black Mondrian lines
    function cell(x, y, w, h, fill = '#FFFFFF') {
      svg.appendChild(el('rect', { x, y, width: w, height: h, fill }));
    }

    // Daily generative Mondrian pigment assignment (strictly balanced for <=30% total ink!)
    const accentChoices = [palette.red, palette.yellow, palette.blue];
    const rot = Math.floor(rng() * accentChoices.length);
    const colTopLeft = accentChoices[rot % 3];
    const colLeftMid = rng() > 0.38 ? palette.yellow : palette.paper;
    const colLeftBot = accentChoices[(rot + 1) % 3];
    const colHeroEdge = rng() > 0.5 ? palette.red : palette.blue;
    const colTopRightChip = rng() > 0.45 ? palette.yellow : palette.paper;
    const colBottomFocusAccent = palette.dark;

    // 1. TOP LEFT CELL — Year & Date Plaque (pigment accent OR crisp inverse)
    cell(0, 0, leftSubX, topBandH, colTopLeft);
    // Clean white pill plate behind text when fill is patterned/dark so text stays razor sharp
    cell(14, 14, leftSubX - 28, topBandH - 28, '#FFFFFF');
    svg.appendChild(el('rect', { x: 14, y: 14, width: leftSubX - 28, height: topBandH - 28, fill: 'none', stroke: '#000000', 'stroke-width': 2 }));
    svg.appendChild(el('text', {
      x: leftSubX / 2,
      y: topBandH / 2 + 1,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      'font-size': 22,
      'font-weight': 900,
      'letter-spacing': '0.04em',
      fill: '#000000',
    }, String(d.year)));

    // 2. TOP CENTER-LEFT CELL — Title & Edition Seed
    cell(leftSubX, 0, splitX - leftSubX, topBandH, '#FFFFFF');
    svg.appendChild(el('text', {
      x: leftSubX + 18,
      y: topBandH / 2 - 7,
      'dominant-baseline': 'central',
      'font-size': 16,
      'font-weight': 900,
      'letter-spacing': '0.14em',
      fill: '#000000',
    }, isDa ? 'MONDRIAN · ÅR' : 'MONDRIAN · YEAR'));
    svg.appendChild(el('text', {
      x: leftSubX + 18,
      y: topBandH / 2 + 13,
      'dominant-baseline': 'central',
      'font-size': 11,
      'font-weight': 800,
      'letter-spacing': '0.1em',
      fill: '#555555',
    }, `${mNames[d.month - 1]} ${String(d.day).padStart(2, '0')} · ${isDa ? 'UGE' : 'WK'} ${d.isoWeek} · #${seedHex.slice(0, 6)}`));

    // 1. TOP RIGHT-OF-TITLE QUARTER STAMP (clean white framed plaque inside textured cell!)
    cell(heroRightStripX, 0, splitX - heroRightStripX, topBandH, colTopRightChip);
    if (d.quarter > 0) {
      const qBoxW = Math.min(splitX - heroRightStripX - 18, 56);
      const qBoxH = Math.min(topBandH - 22, 40);
      const qBoxX = heroRightStripX + ((splitX - heroRightStripX) - qBoxW) / 2;
      const qBoxY = (topBandH - qBoxH) / 2;
      cell(qBoxX, qBoxY, qBoxW, qBoxH, '#FFFFFF');
      svg.appendChild(el('rect', { x: qBoxX, y: qBoxY, width: qBoxW, height: qBoxH, fill: 'none', stroke: '#000000', 'stroke-width': 2 }));
      svg.appendChild(el('text', {
        x: heroRightStripX + (splitX - heroRightStripX) / 2,
        y: topBandH / 2 + 1,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-size': 20,
        'font-weight': 900,
        fill: '#000000',
      }, `Q${d.quarter}`));
    }

    // 3. LEFT GENERATIVE MONDRIAN PILLAR (subdivided dynamically every day!)
    const pillarH = botBandY - topBandH;
    const midSplit1 = topBandH + Math.round(pillarH * (0.34 + rng() * 0.22));
    const midSplit2 = midSplit1 + Math.round((botBandY - midSplit1) * (0.45 + rng() * 0.2));

    cell(0, topBandH, leftSubX, midSplit1 - topBandH, colLeftMid);
    // Percentage elapsed carved sharply in crisp white window
    const pCellW = Math.min(leftSubX - 20, 86);
    const pCellH = 54;
    const pCellX = Math.round((leftSubX - pCellW) / 2);
    const pCellY = Math.round(topBandH + (midSplit1 - topBandH - pCellH) / 2);
    cell(pCellX, pCellY, pCellW, pCellH, '#FFFFFF');
    svg.appendChild(el('rect', { x: pCellX, y: pCellY, width: pCellW, height: pCellH, fill: 'none', stroke: '#000000', 'stroke-width': 3 }));
    svg.appendChild(el('text', {
      x: leftSubX / 2,
      y: pCellY + 23,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      'font-size': 20,
      'font-weight': 900,
      fill: '#000000',
    }, `${Math.round(d.pctElapsed)}%`));
    svg.appendChild(el('text', {
      x: leftSubX / 2,
      y: pCellY + 42,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      'font-size': 10,
      'font-weight': 800,
      'letter-spacing': '0.09em',
      fill: '#555555',
    }, isDa ? 'BRUGT' : 'GONE'));

    // Secondary pure-Mondrian visual cell
    cell(0, midSplit1, leftSubX, midSplit2 - midSplit1, '#FFFFFF');
    // Subtle inner proportional square symbolizing remaining vs elapsed
    const sqSize = Math.min(leftSubX - 32, midSplit2 - midSplit1 - 24, 64);
    if (sqSize >= 26) {
      const sx = Math.round((leftSubX - sqSize) / 2);
      const sy = Math.round(midSplit1 + (midSplit2 - midSplit1 - sqSize) / 2);
      const filledH = Math.max(2, Math.round(sqSize * (d.dayOfYear / d.totalDays)));
      svg.appendChild(el('rect', { x: sx, y: sy, width: sqSize, height: sqSize, fill: '#FFFFFF', stroke: '#000000', 'stroke-width': 3 }));
      svg.appendChild(el('rect', { x: sx, y: sy, width: sqSize, height: filledH, fill: '#000000' }));
    }

    // Lower generative color-field accent cell (light hatched / open pattern so it never merges with dark focus band)
    cell(0, midSplit2, leftSubX, botBandY - midSplit2, colLeftBot === '#555555' ? palette.red : colLeftBot);

    // 4. HERO CENTER WHITE GALLERY CELL — Monumental "Days Left" Number
    const heroX = leftSubX;
    const heroW = heroRightStripX - leftSubX;
    const heroH = botBandY - topBandH;
    cell(heroX, topBandH, heroW, heroH, '#FFFFFF');

    const numStr = String(d.daysLeft);
    const numFontSize = numStr.length === 1 ? 156 : numStr.length === 2 ? 142 : 114;
    const centerHeroX = heroX + heroW / 2;
    const heroNumY = topBandH + heroH * 0.43;

    // Subtle eyebrow
    svg.appendChild(el('text', {
      x: centerHeroX,
      y: topBandH + 34,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      'font-size': 12,
      'font-weight': 900,
      'letter-spacing': '0.2em',
      fill: '#555555',
    }, isDa ? `DAG ${d.dayOfYear} AF ${d.totalDays}` : `DAY ${d.dayOfYear} OF ${d.totalDays}`));

    // Monumental number
    svg.appendChild(el('text', {
      x: centerHeroX,
      y: heroNumY,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      'font-size': numFontSize,
      'font-weight': 900,
      'letter-spacing': '-0.04em',
      fill: '#000000',
    }, numStr));

    // Crisp label under monumental number
    const unitText = d.daysLeft === 1
      ? (isDa ? 'DAG TILBAGE I ÅR' : 'DAY LEFT THIS YEAR')
      : (isDa ? 'DAGE TILBAGE I ÅR' : 'DAYS LEFT THIS YEAR');
    svg.appendChild(el('text', {
      x: centerHeroX,
      y: topBandH + heroH - 66,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      'font-size': 17,
      'font-weight': 900,
      'letter-spacing': '0.13em',
      fill: '#000000',
    }, unitText));

    // Ultra-clean 4-gray horizontal year progress bar inside hero cell
    const pbW = heroW - 56;
    const pbH = 18;
    const pbX = heroX + 28;
    const pbY = topBandH + heroH - 42;
    svg.appendChild(el('rect', { x: pbX, y: pbY, width: pbW, height: pbH, fill: '#FFFFFF', stroke: '#000000', 'stroke-width': 3 }));
    const pbFillW = Math.max(4, Math.round((pbW - 6) * (d.dayOfYear / d.totalDays)));
    svg.appendChild(el('rect', { x: pbX + 3, y: pbY + 3, width: pbFillW, height: pbH - 6, fill: '#000000' }));

    // 5. VERTICAL ACCENT STRIP BETWEEN HERO & YEAR MATRIX
    const stripW = splitX - heroRightStripX;
    const stripMidY = topBandH + Math.round(heroH * (0.48 + (rng() - 0.5) * 0.2));
    cell(heroRightStripX, topBandH, stripW, stripMidY - topBandH, colHeroEdge);
    cell(heroRightStripX, stripMidY, stripW, botBandY - stripMidY, style === 'minimal' ? '#FFFFFF' : palette.yellow);
    // Bold vertical week indicator inside lower strip
    const wkBoxY = stripMidY + Math.round((botBandY - stripMidY) / 2);
    cell(heroRightStripX + 8, wkBoxY - 24, stripW - 16, 48, '#FFFFFF');
    svg.appendChild(el('rect', { x: heroRightStripX + 8, y: wkBoxY - 24, width: stripW - 16, height: 48, fill: 'none', stroke: '#000000', 'stroke-width': 2 }));
    svg.appendChild(el('text', {
      x: heroRightStripX + stripW / 2,
      y: wkBoxY - 7,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      'font-size': 15,
      'font-weight': 900,
      fill: '#000000',
    }, `${d.weeksLeft}`));
    svg.appendChild(el('text', {
      x: heroRightStripX + stripW / 2,
      y: wkBoxY + 11,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      'font-size': 9,
      'font-weight': 800,
      'letter-spacing': '0.06em',
      fill: '#555555',
    }, d.weeksLeft === 1 ? (isDa ? 'UGE' : 'WK') : (isDa ? 'UGER' : 'WKS')));

    // 6. BOTTOM LEFT — Focus Mantra Plaque + Quarter Completion Blocks
    const botH = H - botBandY;
    const qAreaW = Math.round(splitX * 0.52);
    const focusX = qAreaW;
    const focusW = splitX - qAreaW;

    // 4 Proportioned Quarter Cells
    const qW = qAreaW / 4;
    for (let i = 0; i < 4; i++) {
      const q = d.quarters[i];
      const qx = i * qW;
      cell(qx, botBandY, qW, botH, q.active ? palette.yellow : '#FFFFFF');
      // Subtle completion bar across top of each quarter cell
      const qFillW = Math.round(qW * (q.pct / 100));
      svg.appendChild(el('rect', { x: qx, y: botBandY, width: qFillW, height: 10, fill: '#000000' }));
      if (q.active) {
        // Clean white framed badge inside textured active quarter cell for razor readability
        const pw = qW - 14;
        const ph = botH - 28;
        const px = qx + 7;
        const py = botBandY + 18;
        cell(px, py, pw, ph, '#FFFFFF');
        svg.appendChild(el('rect', { x: px, y: py, width: pw, height: ph, fill: 'none', stroke: '#000000', 'stroke-width': 2 }));
      }
      svg.appendChild(el('text', {
        x: qx + qW / 2,
        y: botBandY + botH * 0.44,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-size': 18,
        'font-weight': 900,
        fill: '#000000',
      }, `Q${q.q}`));
      svg.appendChild(el('text', {
        x: qx + qW / 2,
        y: botBandY + botH * 0.74,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-size': 11,
        'font-weight': 800,
        fill: q.pct === 100 ? '#000000' : '#333333',
      }, `${q.pct}%`));
      if (i > 0) {
        svg.appendChild(el('line', { x1: qx, y1: botBandY, x2: qx, y2: H, stroke: '#000000', 'stroke-width': 3 }));
      }
    }

    // Focus Mantra Cell
    cell(focusX, botBandY, focusW, botH, colBottomFocusAccent);
    const lines = phrase.toLowerCase() === 'focus on what matters'
      ? ['Focus on', 'what matters']
      : wrapLines(phrase, 18, 2);
    if (lines.length === 1) {
      svg.appendChild(el('text', {
        x: focusX + focusW / 2,
        y: botBandY + botH / 2 + 1,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-size': 16,
        'font-weight': 800,
        'letter-spacing': '0.02em',
        fill: '#FFFFFF',
      }, lines[0]));
    } else {
      svg.appendChild(el('text', {
        x: focusX + focusW / 2,
        y: botBandY + botH / 2 - 10,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-size': 15,
        'font-weight': 800,
        fill: '#FFFFFF',
      }, lines[0]));
      svg.appendChild(el('text', {
        x: focusX + focusW / 2,
        y: botBandY + botH / 2 + 12,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-size': 15,
        'font-weight': 800,
        fill: '#FFFFFF',
      }, lines[1]));
    }

    // 7. RIGHT COLUMN — Exact 365/366-Day Year Matrix (12 crisp rows)
    const rightX = splitX;
    const rightW = W - splitX;
    cell(rightX, 0, rightW, topBandH, '#FFFFFF');
    svg.appendChild(el('text', {
      x: rightX + 18,
      y: topBandH / 2 - 6,
      'dominant-baseline': 'central',
      'font-size': 14,
      'font-weight': 900,
      'letter-spacing': '0.12em',
      fill: '#000000',
    }, isDa ? `${d.totalDays}-DAGES MATRIX` : `${d.totalDays}-DAY MATRIX`));
    svg.appendChild(el('text', {
      x: rightX + 18,
      y: topBandH / 2 + 13,
      'dominant-baseline': 'central',
      'font-size': 11,
      'font-weight': 800,
      'letter-spacing': '0.06em',
      fill: '#555555',
    }, isDa ? `${d.pctElapsed}% GÅET · ${d.pctLeft}% IGEN` : `${d.pctElapsed}% DONE · ${d.pctLeft}% LEFT`));

    // Matrix body
    cell(rightX, topBandH, rightW, botBandY - topBandH, '#FFFFFF');
    const padL = rightX + 14;
    const labelW = 34;
    const gridX = padL + labelW;
    const gridAvailW = rightW - 26 - labelW;
    const gridTop = topBandH + 14;
    const gridAvailH = (botBandY - topBandH) - 24;
    const rowH = gridAvailH / 12;
    const stepX = gridAvailW / 31;
    const cellSz = Math.floor(Math.min(stepX - 1.4, rowH - 5.5));

    d.months.forEach((mObj, idx) => {
      const cy = gridTop + idx * rowH + rowH / 2;
      const isCurMonth = mObj.month === d.month;
      svg.appendChild(el('text', {
        x: padL,
        y: cy + 0.5,
        'dominant-baseline': 'central',
        'font-size': 10,
        'font-weight': isCurMonth ? 900 : 700,
        'letter-spacing': '0.04em',
        fill: isCurMonth ? '#000000' : '#555555',
      }, mNames[idx]));

      for (let day = 1; day <= mObj.days; day++) {
        const doy = mObj.startDoy + day - 1;
        const bx = Math.round(gridX + (day - 1) * stepX);
        const by = Math.round(cy - cellSz / 2);

        if (doy < d.dayOfYear) {
          // Elapsed day -> crisp solid black square
          svg.appendChild(el('rect', {
            x: bx,
            y: by,
            width: cellSz,
            height: cellSz,
            fill: '#000000',
          }));
        } else if (doy === d.dayOfYear) {
          // Today -> bold framed square with perfectly centered black dot
          const outerSz = cellSz + 2;
          const dotSz = Math.max(2, Math.round(cellSz * 0.45));
          const dotOff = Math.round((cellSz - dotSz) / 2);
          svg.appendChild(el('rect', {
            x: bx - 1,
            y: by - 1,
            width: outerSz,
            height: outerSz,
            fill: '#FFFFFF',
            stroke: '#000000',
            'stroke-width': 2,
          }));
          svg.appendChild(el('rect', {
            x: bx + dotOff,
            y: by + dotOff,
            width: dotSz,
            height: dotSz,
            fill: '#000000',
          }));
        } else {
          // Remaining day -> crisp open white box with solid #000000 outline (always sharp in 1-bit & 4-gray!)
          svg.appendChild(el('rect', {
            x: bx,
            y: by,
            width: cellSz,
            height: cellSz,
            fill: '#FFFFFF',
            stroke: '#000000',
            'stroke-width': 1.25,
          }));
        }
      }
    });

    // 8. BOTTOM RIGHT — Museum Legend Plaque (Elapsed / Today / Remaining)
    cell(rightX, botBandY, rightW, botH, '#FFFFFF');
    const legY = botBandY + 30;
    const legItems = [
      { x: rightX + 18, type: 'done', label: isDa ? 'BRUGT' : 'PAST' },
      { x: rightX + 104, type: 'today', label: isDa ? 'I DAG' : 'TODAY' },
      { x: rightX + 190, type: 'left', label: isDa ? 'IGEN' : 'LEFT' },
    ];
    for (const it of legItems) {
      if (it.type === 'done') {
        svg.appendChild(el('rect', { x: it.x, y: legY - 6, width: 12, height: 12, fill: '#000000' }));
      } else if (it.type === 'today') {
        svg.appendChild(el('rect', { x: it.x, y: legY - 6, width: 12, height: 12, fill: '#FFFFFF', stroke: '#000000', 'stroke-width': 2 }));
        svg.appendChild(el('rect', { x: it.x + 3.5, y: legY - 2.5, width: 5, height: 5, fill: '#000000' }));
      } else {
        svg.appendChild(el('rect', { x: it.x, y: legY - 6, width: 12, height: 12, fill: '#FFFFFF', stroke: '#000000', 'stroke-width': 1.5 }));
      }
      svg.appendChild(el('text', {
        x: it.x + 18,
        y: legY + 0.5,
        'dominant-baseline': 'central',
        'font-size': 11,
        'font-weight': 800,
        'letter-spacing': '0.07em',
        fill: '#000000',
      }, it.label));
    }

    // Subtle museum edition line at bottom right
    svg.appendChild(el('line', {
      x1: rightX + 18, y1: botBandY + 56,
      x2: W - 18, y2: botBandY + 56,
      stroke: '#000000', 'stroke-width': 2,
    }));
    svg.appendChild(el('text', {
      x: rightX + 18,
      y: botBandY + 76,
      'dominant-baseline': 'central',
      'font-size': 11,
      'font-weight': 800,
      'letter-spacing': '0.08em',
      fill: '#555555',
    }, `DE STIJL · ${d.dateKey}`));
    svg.appendChild(el('text', {
      x: W - 18,
      y: botBandY + 76,
      'text-anchor': 'end',
      'dominant-baseline': 'central',
      'font-size': 11,
      'font-weight': 900,
      'letter-spacing': '0.08em',
      fill: '#000000',
    }, `${d.timeHm || ''}`));

    // =========================================================================
    // Crisp Bold Mondrian Orthogonal Black Beams (Drawn ON TOP for razor joins!)
    // =========================================================================
    const beam = (x1, y1, x2, y2, w = BAR) => {
      svg.appendChild(el('line', {
        x1, y1, x2, y2,
        stroke: '#000000',
        'stroke-width': w,
        'stroke-linecap': 'square',
      }));
    };

    // Main horizontal beams
    beam(0, topBandH, W, topBandH, BAR);
    beam(0, botBandY, W, botBandY, BAR);

    // Main vertical beams
    beam(splitX, 0, splitX, H, BAR);
    beam(leftSubX, 0, leftSubX, botBandY, BAR);
    beam(heroRightStripX, 0, heroRightStripX, botBandY, BAR);
    beam(focusX, botBandY, focusX, H, BAR);

    // Generative sub-beams
    beam(0, midSplit1, leftSubX, midSplit1, BAR);
    beam(0, midSplit2, leftSubX, midSplit2, BAR);
    beam(heroRightStripX, stripMidY, splitX, stripMidY, BAR);

    // Razor-sharp outer Mondrian gallery frame
    svg.appendChild(el('rect', {
      x: BAR / 2,
      y: BAR / 2,
      width: W - BAR,
      height: H - BAR,
      fill: 'none',
      stroke: '#000000',
      'stroke-width': BAR,
    }));

    if (ink.ready) ink.ready();
  }

  render();
})();
