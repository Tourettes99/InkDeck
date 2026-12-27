// SIGNAL // NOISE — Daily Black-and-White Line Art + Daily Compliment (800x480 1-Bit)
(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const W = 800;
  const H = 480;

  function el(tag, attrs = {}, text = null) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text !== null) n.textContent = String(text);
    return n;
  }

  function hashSeed(str) {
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

  // Smooth 1D value noise for organic black-and-white line-art harmonics
  function makeNoise1D(rng) {
    const table = new Float32Array(256);
    for (let i = 0; i < 256; i++) table[i] = rng() * 2 - 1;
    return (x) => {
      const xi = Math.floor(x);
      const t = x - xi;
      const u = t * t * (3 - 2 * t);
      const a = table[((xi % 256) + 256) % 256];
      const b = table[(((xi + 1) % 256) + 256) % 256];
      return a + (b - a) * u;
    };
  }

  function wrapLines(text, maxChars = 30, maxLines = 4) {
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

  // Normalized calm-zone mask: 0 inside the poetic compliment plaque, 1 toward the noisy edges
  function noiseEnvelope(x, y, px, py, pw, ph) {
    const pad = 16;
    const dx = Math.max(0, Math.max(px - pad - x, x - (px + pw + pad)));
    const dy = Math.max(0, Math.max(py - pad - y, y - (py + ph + pad)));
    const dist = Math.hypot(dx, dy);
    return Math.min(1, dist / 95);
  }

  function drawWaveField(group, rng, density, plaque) {
    const n1 = makeNoise1D(rng);
    const n2 = makeNoise1D(rng);
    const rows = density === 'sparse' ? 28 : density === 'dense' ? 54 : 40;
    const stepX = 8;
    const marginY = 18;
    const spacing = (H - marginY * 2) / (rows - 1);
    const freq1 = 0.016 + rng() * 0.008;
    const freq2 = 0.042 + rng() * 0.015;
    const ph1 = rng() * Math.PI * 2;
    const ph2 = rng() * Math.PI * 2;

    for (let r = 0; r < rows; r++) {
      const baseY = marginY + r * spacing;
      const rowPhase = r * (0.28 + rng() * 0.08);
      const d = [];
      for (let x = 0; x <= W; x += stepX) {
        const env = noiseEnvelope(x, baseY, plaque.x, plaque.y, plaque.w, plaque.h);
        const edgeBoost = 0.4 + 0.85 * Math.pow(Math.abs((x - W / 2) / (W / 2)), 1.25);
        const amp = (10 + 18 * edgeBoost) * env;
        const wv =
          Math.sin(x * freq1 + rowPhase + ph1) * 0.48 +
          n1(x * 0.022 + r * 0.37) * 0.55 +
          Math.sin(x * freq2 - rowPhase * 0.7 + ph2) * 0.24 +
          n2(x * 0.065 + r * 0.9) * 0.22;
        const y = baseY + wv * amp;
        d.push(`${x === 0 ? 'M' : 'L'}${x},${y.toFixed(1)}`);
      }
      group.appendChild(el('path', {
        d: d.join(' '),
        fill: 'none',
        stroke: '#000000',
        'stroke-width': r % 5 === 0 ? 2 : 1.25,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }));
    }
  }

  function drawFlowLines(group, rng, density, plaque) {
    const f1 = 0.008 + rng() * 0.006;
    const f2 = 0.011 + rng() * 0.006;
    const ph = rng() * Math.PI * 2;
    const cy = H / 2;

    // Clean smooth horizontal vector streamlines bending gracefully around the signal center
    const streamCount = density === 'sparse' ? 24 : density === 'dense' ? 46 : 34;
    for (let i = 0; i < streamCount; i++) {
      let sy = 18 + (i / (streamCount - 1)) * (H - 36);
      const pts = [];
      let y = sy;
      for (let x = 0; x <= W; x += 10) {
        const env = noiseEnvelope(x, y, plaque.x, plaque.y, plaque.w, plaque.h);
        const swirl =
          Math.sin(x * f1 + sy * 0.014 + ph) * 18 +
          Math.cos(x * f2 * 2.1 - sy * 0.022) * 9;
        const pull = (sy - cy) > 0 ? 1 : -1;
        // Deflect lines gently around the calm plaque
        const deflect = (1 - env) * pull * 26;
        const yy = sy + swirl * (0.25 + env * 0.95) + deflect;
        pts.push(`${x === 0 ? 'M' : 'L'}${x},${yy.toFixed(1)}`);
      }
      group.appendChild(el('path', {
        d: pts.join(' '),
        fill: 'none',
        stroke: '#000000',
        'stroke-width': i % 4 === 0 ? 2 : 1.25,
      }));
    }
  }

  function drawInterference(group, rng, density, _plaque) {
    const step = density === 'sparse' ? 22 : density === 'dense' ? 11 : 15;
    const c1 = { x: 110 + rng() * 120, y: 120 + rng() * 240 };
    const c2 = { x: W - (110 + rng() * 120), y: 120 + rng() * 240 };

    for (let r = 24; r < 620; r += step) {
      group.appendChild(el('circle', {
        cx: Math.round(c1.x),
        cy: Math.round(c1.y),
        r,
        fill: 'none',
        stroke: '#000000',
        'stroke-width': r % (step * 4) === 0 ? 2 : 1.15,
      }));
      group.appendChild(el('circle', {
        cx: Math.round(c2.x),
        cy: Math.round(c2.y),
        r,
        fill: 'none',
        stroke: '#000000',
        'stroke-width': r % (step * 4) === 0 ? 2 : 1.15,
      }));
    }
  }

  function drawMolnarGrid(group, rng, density, plaque) {
    const cell = density === 'sparse' ? 32 : density === 'dense' ? 18 : 24;
    const cols = Math.floor(W / cell);
    const rows = Math.floor(H / cell);
    const ox = Math.round((W - cols * cell) / 2);
    const oy = Math.round((H - rows * cell) / 2);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = ox + c * cell + cell / 2;
        const cy = oy + r * cell + cell / 2;
        const env = noiseEnvelope(cx, cy, plaque.x, plaque.y, plaque.w, plaque.h);
        const angle = (rng() - 0.5) * Math.PI * env;
        const len = (cell * 0.44) * (0.55 + env * 0.55);
        const dx = Math.cos(angle) * len;
        const dy = Math.sin(angle) * len;
        group.appendChild(el('line', {
          x1: (cx - dx).toFixed(1),
          y1: (cy - dy).toFixed(1),
          x2: (cx + dx).toFixed(1),
          y2: (cy + dy).toFixed(1),
          stroke: '#000000',
          'stroke-width': env > 0.65 && rng() > 0.65 ? 2.2 : 1.35,
          'stroke-linecap': 'square',
        }));
        if (env > 0.45 && rng() > 0.72) {
          const sx = cx + (rng() - 0.5) * cell * 0.35;
          const sy = cy + (rng() - 0.5) * cell * 0.35;
          group.appendChild(el('circle', { cx: sx.toFixed(1), cy: sy.toFixed(1), r: 1.6, fill: '#000000' }));
        }
      }
    }
  }

  function render() {
    const svg = document.getElementById('stage');
    svg.innerHTML = '';

    const ink = window.INKDECK || {};
    const d = ink.data && ink.data.message ? ink.data : {
      dateKey: '2026-12-27',
      timeHm: '20:20',
      dayOfYear: 361,
      language: 'en',
      message: 'You make complex problems feel approachable and light.',
      messageNumber: 12,
      bankSize: 60,
      artMode: 'wave-field',
      density: 'normal',
      seedHex: '9F42B108',
      signalRatio: '0.94',
    };
    const cfg = ink.config || {};
    const isDa = (cfg.language || d.language) === 'da';
    const artMode = (cfg.artMode && cfg.artMode !== 'auto') ? cfg.artMode : (d.artMode || 'wave-field');
    const density = cfg.density || d.density || 'normal';
    const message = String(cfg.customMessage || d.message || '').trim();
    const rng = mulberry32(hashSeed(d.seedHex || d.dateKey || 'signal'));

    // Pure white e-paper ground
    svg.appendChild(el('rect', { x: 0, y: 0, width: W, height: H, fill: '#FFFFFF' }));

    // Center poetic broadside plaque dimensions (generous breathing space!)
    const plaque = { x: 112, y: 122, w: 576, h: 236 };

    // 1. Full-bleed crisp 1-bit line art layer
    const artLayer = el('g');
    if (artMode === 'flow-lines') drawFlowLines(artLayer, rng, density, plaque);
    else if (artMode === 'interference') drawInterference(artLayer, rng, density, plaque);
    else if (artMode === 'molnar-grid') drawMolnarGrid(artLayer, rng, density, plaque);
    else drawWaveField(artLayer, rng, density, plaque);
    svg.appendChild(artLayer);

    // 2. Crisp hard-offset black print shadow + pure white compliment plaque
    svg.appendChild(el('rect', {
      x: plaque.x + 8,
      y: plaque.y + 8,
      width: plaque.w,
      height: plaque.h,
      fill: '#000000',
    }));
    svg.appendChild(el('rect', {
      x: plaque.x,
      y: plaque.y,
      width: plaque.w,
      height: plaque.h,
      fill: '#FFFFFF',
      stroke: '#000000',
      'stroke-width': 3.5,
    }));

    // Subtle crisp corner registration ticks (Swiss / technical print detail)
    const tick = 10;
    for (const [tx, ty, sx, sy] of [
      [plaque.x + 12, plaque.y + 12, 1, 1],
      [plaque.x + plaque.w - 12, plaque.y + 12, -1, 1],
      [plaque.x + 12, plaque.y + plaque.h - 12, 1, -1],
      [plaque.x + plaque.w - 12, plaque.y + plaque.h - 12, -1, -1],
    ]) {
      svg.appendChild(el('line', { x1: tx, y1: ty, x2: tx + sx * tick, y2: ty, stroke: '#000000', 'stroke-width': 1.5 }));
      svg.appendChild(el('line', { x1: tx, y1: ty, x2: tx, y2: ty + sy * tick, stroke: '#000000', 'stroke-width': 1.5 }));
    }

    // Top eyebrow bar inside plaque
    svg.appendChild(el('text', {
      x: plaque.x + 30,
      y: plaque.y + 34,
      'dominant-baseline': 'central',
      'font-size': 11,
      'font-weight': 900,
      'letter-spacing': '0.18em',
      fill: '#000000',
    }, isDa ? 'SIGNAL // STØJ' : 'SIGNAL // NOISE'));

    svg.appendChild(el('text', {
      x: plaque.x + plaque.w - 30,
      y: plaque.y + 34,
      'text-anchor': 'end',
      'dominant-baseline': 'central',
      'font-size': 11,
      'font-weight': 800,
      'letter-spacing': '0.1em',
      fill: '#000000',
    }, `${isDa ? 'DAGENS ORD' : 'DAILY NOTE'} · ${d.dateKey}`));

    svg.appendChild(el('line', {
      x1: plaque.x + 30,
      y1: plaque.y + 52,
      x2: plaque.x + plaque.w - 30,
      y2: plaque.y + 52,
      stroke: '#000000',
      'stroke-width': 2,
    }));

    // Central bold editorial serif compliment
    const maxChars = message.length > 78 ? 36 : message.length > 56 ? 32 : 28;
    const lines = wrapLines(message, maxChars, 4);
    const fontSize = lines.length >= 4 ? 23 : lines.length === 3 ? 26 : lines.length === 2 ? 30 : 32;
    const lineH = Math.round(fontSize * 1.28);
    const blockH = (lines.length - 1) * lineH;
    const midY = plaque.y + 126;

    lines.forEach((line, idx) => {
      svg.appendChild(el('text', {
        x: W / 2,
        y: midY - blockH / 2 + idx * lineH,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-family': 'Georgia, "Times New Roman", serif',
        'font-size': fontSize,
        'font-weight': 700,
        'letter-spacing': '-0.01em',
        fill: '#000000',
      }, line));
    });

    // Crisp bottom metadata strip inside plaque
    svg.appendChild(el('line', {
      x1: plaque.x + 30,
      y1: plaque.y + plaque.h - 46,
      x2: plaque.x + plaque.w - 30,
      y2: plaque.y + plaque.h - 46,
      stroke: '#000000',
      'stroke-width': 1.5,
    }));

    // Tiny waveform icon glyph on bottom-left inside plaque
    const wx = plaque.x + 30;
    const wy = plaque.y + plaque.h - 24;
    svg.appendChild(el('polyline', {
      points: `${wx},${wy} ${wx + 5},${wy - 5} ${wx + 10},${wy + 6} ${wx + 15},${wy - 3} ${wx + 20},${wy + 2} ${wx + 26},${wy} ${wx + 38},${wy}`,
      fill: 'none',
      stroke: '#000000',
      'stroke-width': 1.75,
    }));

    svg.appendChild(el('text', {
      x: wx + 46,
      y: wy + 0.5,
      'dominant-baseline': 'central',
      'font-size': 11,
      'font-weight': 800,
      'letter-spacing': '0.1em',
      fill: '#000000',
    }, `SIGNAL ${d.signalRatio || '0.94'} · ${artMode.toUpperCase()}`));

    svg.appendChild(el('text', {
      x: plaque.x + plaque.w - 30,
      y: wy + 0.5,
      'text-anchor': 'end',
      'dominant-baseline': 'central',
      'font-size': 11,
      'font-weight': 900,
      'letter-spacing': '0.1em',
      fill: '#000000',
    }, `#${String(d.seedHex || '').slice(0, 6)} · ${d.messageNumber || 1}/${d.bankSize || 60}`));

    // Outer crisp black hairline frame
    svg.appendChild(el('rect', {
      x: 2, y: 2, width: W - 4, height: H - 4,
      fill: 'none', stroke: '#000000', 'stroke-width': 4,
    }));

    if (ink.ready) ink.ready();
  }

  render();
})();
