// Hard-Edge Light Sudoku — Post-Painterly Abstraction (800x480 Full-Bleed E-Paper)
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

  function fallbackData() {
    const grid = Array.from({ length: 9 }, (_, r) =>
      Array.from({ length: 9 }, (_, c) => ((3 * (r % 3) + Math.floor(r / 3) + c) % 9) + 1)
    );
    return {
      dateKey: '2026-12-27',
      timeHm: '19:40',
      phaseIndex: 2,
      phaseTitle: 'LIGHTS OFF',
      targetTime: '22:15',
      targetIsOff: true,
      targetIsTomorrow: false,
      remainingLabel: '2h 35m',
      progressPct: 47,
      solvedTotal: 48,
      clueCount: 18,
      progressiveSolved: 30,
      totalProgressive: 63,
      seedHex: 'A7F2C901',
      grid,
      clueIndices: [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 68, 76],
      filledIndices: [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15, 17, 18, 19, 21, 22, 23, 25, 26, 27, 29, 30, 31, 33, 34, 35, 37, 38, 39],
      activeIdx: 41,
      milestones: [
        { id: 1, name: 'LIGHTS I', time: '15:50', status: 'done' },
        { id: 2, name: 'LIGHTS II', time: '17:20', status: 'done' },
        { id: 3, name: 'LIGHTS OFF', time: '22:15', status: 'next' },
      ],
      style: 'post-painterly',
      showNumbers: true,
    };
  }

  function poly(svg, pts, fill, stroke = 'none', sw = 0) {
    const attrs = {
      points: pts.map((p) => `${p[0]},${p[1]}`).join(' '),
      fill,
    };
    if (stroke !== 'none' && sw > 0) {
      attrs.stroke = stroke;
      attrs['stroke-width'] = sw;
    }
    svg.appendChild(el('polygon', attrs));
  }

  function render() {
    const svg = document.getElementById('stage');
    svg.innerHTML = '';

    const ink = window.INKDECK || {};
    const d = (ink.data && Array.isArray(ink.data.grid)) ? ink.data : fallbackData();
    const cfg = ink.config || {};
    const style = ['post-painterly', 'high-contrast', 'minimal'].includes(cfg.style || d.style)
      ? (cfg.style || d.style)
      : 'post-painterly';
    const showNumbers = cfg.showNumbers !== undefined ? Boolean(cfg.showNumbers) : d.showNumbers !== false;
    const rng = mulberry32(hashSeed(d.seedHex || '20261227'));

    // Exact 4-tone UC8179 palette + razor-sharp Post-Painterly print patterns
    const defs = el('defs');
    const pHatch = el('pattern', {
      id: 'triHatch',
      width: 10,
      height: 10,
      patternUnits: 'userSpaceOnUse',
      patternTransform: 'rotate(45)',
    });
    pHatch.appendChild(el('rect', { width: 10, height: 10, fill: '#FFFFFF' }));
    pHatch.appendChild(el('rect', { width: 3, height: 10, fill: '#000000' }));
    defs.appendChild(pHatch);

    const pDots = el('pattern', {
      id: 'triDots',
      width: 8,
      height: 8,
      patternUnits: 'userSpaceOnUse',
    });
    pDots.appendChild(el('rect', { width: 8, height: 8, fill: '#AAAAAA' }));
    pDots.appendChild(el('circle', { cx: 2, cy: 2, r: 1.5, fill: '#555555' }));
    pDots.appendChild(el('circle', { cx: 6, cy: 6, r: 1.5, fill: '#555555' }));
    defs.appendChild(pDots);
    svg.appendChild(defs);

    const pal = style === 'high-contrast'
      ? { bg: '#FFFFFF', mid: '#000000', light: 'url(#triHatch)', accent: '#000000', ink: '#000000', clueFill: '#FFFFFF', solvedTri: '#000000', solvedFg: '#FFFFFF' }
      : style === 'minimal'
        ? { bg: '#FFFFFF', mid: '#AAAAAA', light: '#FFFFFF', accent: '#555555', ink: '#000000', clueFill: '#FFFFFF', solvedTri: '#AAAAAA', solvedFg: '#000000' }
        : { bg: '#FFFFFF', mid: '#555555', light: '#AAAAAA', accent: '#000000', ink: '#000000', clueFill: '#FFFFFF', solvedTri: '#555555', solvedFg: '#FFFFFF' };

    // =========================================================================
    // 1. FULL-BLEED POST-PAINTERLY ABSTRACTION — Hard-Edge Angled Triangle Planes
    //    Edge-to-edge diagonal composition inspired by Kelly & Stella
    // =========================================================================
    svg.appendChild(el('rect', { x: 0, y: 0, width: W, height: H, fill: pal.bg }));

    // Left dramatic hard-edge angular wedges
    poly(svg, [[0, 0], [220, 0], [164, 178], [0, 118]], pal.mid, '#000000', 2);
    poly(svg, [[0, 118], [164, 178], [0, 326]], pal.light, '#000000', 2);
    poly(svg, [[0, 326], [190, 260], [228, 480], [0, 480]], pal.accent, '#000000', 2);
    poly(svg, [[0, 326], [190, 260], [164, 178]], '#FFFFFF', '#000000', 2);

    // Subtle secondary diagonal slash across top-left
    poly(svg, [[0, 0], [116, 0], [0, 96]], style === 'post-painterly' ? 'url(#triHatch)' : '#FFFFFF', '#000000', 2);

    // Right dramatic hard-edge angular wedges
    poly(svg, [[572, 0], [800, 0], [800, 152], [634, 98]], pal.light, '#000000', 2);
    poly(svg, [[634, 98], [800, 152], [800, 312], [608, 268]], pal.accent, '#000000', 2);
    poly(svg, [[608, 268], [800, 312], [800, 480], [568, 480]], pal.mid, '#000000', 2);
    poly(svg, [[634, 98], [800, 0], [800, 48]], '#FFFFFF', '#000000', 2);
    poly(svg, [[648, 480], [800, 356], [800, 480]], style === 'post-painterly' ? 'url(#triDots)' : pal.light, '#000000', 2);

    // Top & bottom thin hard-edge connector triangles behind Sudoku monolith
    poly(svg, [[184, 0], [400, 0], [260, 42]], pal.mid, '#000000', 2);
    poly(svg, [[400, 0], [616, 0], [540, 42]], pal.light, '#000000', 2);
    poly(svg, [[184, 480], [400, 480], [268, 438]], pal.light, '#000000', 2);
    poly(svg, [[400, 480], [616, 480], [536, 438]], pal.mid, '#000000', 2);

    // =========================================================================
    // 2. CENTER ARCHITECTURAL 9x9 SUDOKU GRID (414x414 sharp monolith!)
    //    Measures progress toward the active light milestone (15:50 / 17:20 / 22:15)
    // =========================================================================
    const GRID_SIZE = 414;
    const CELL = GRID_SIZE / 9; // exact 46 px per cell!
    const GX = Math.round((W - GRID_SIZE) / 2); // 193
    const GY = Math.round((H - GRID_SIZE) / 2); // 33

    // Hard offset print shadow (zero blur — pure Stella geometric relief!)
    svg.appendChild(el('rect', { x: GX + 8, y: GY + 8, width: GRID_SIZE, height: GRID_SIZE, fill: '#000000' }));
    // Pure white grid ground
    svg.appendChild(el('rect', { x: GX, y: GY, width: GRID_SIZE, height: GRID_SIZE, fill: '#FFFFFF', stroke: '#000000', 'stroke-width': 4 }));

    const clueSet = new Set(d.clueIndices || []);
    const filledSet = new Set(d.filledIndices || []);

    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const idx = r * 9 + c;
        const cx = GX + c * CELL;
        const cy = GY + r * CELL;
        const val = d.grid[r][c];
        const isClue = clueSet.has(idx);
        const isFilled = filledSet.has(idx);
        const isActive = idx === d.activeIdx;
        const flipDiag = (r + c) % 2 === 0;

        if (isActive) {
          // Live ticking cell -> bold crisp white/black split diagonal triangle with centered digit!
          svg.appendChild(el('rect', { x: cx, y: cy, width: CELL, height: CELL, fill: '#FFFFFF' }));
          poly(svg, [[cx, cy], [cx + CELL, cy], [cx, cy + CELL]], '#000000');
          // Inner crisp framed diamond plate
          svg.appendChild(el('rect', { x: cx + 7, y: cy + 7, width: CELL - 14, height: CELL - 14, fill: '#FFFFFF', stroke: '#000000', 'stroke-width': 2.5 }));
          if (showNumbers) {
            svg.appendChild(el('text', {
              x: cx + CELL / 2,
              y: cy + CELL / 2 + 1,
              'text-anchor': 'middle',
              'dominant-baseline': 'central',
              'font-size': 21,
              'font-weight': 900,
              fill: '#000000',
            }, String(val)));
          }
        } else if (isClue) {
          // Base Sudoku anchor clue -> pure crisp white cell with heavy black corner triangle tick
          svg.appendChild(el('rect', { x: cx, y: cy, width: CELL, height: CELL, fill: pal.clueFill }));
          poly(svg, [[cx, cy], [cx + 12, cy], [cx, cy + 12]], '#000000');
          if (showNumbers) {
            svg.appendChild(el('text', {
              x: cx + CELL / 2,
              y: cy + CELL / 2 + 1,
              'text-anchor': 'middle',
              'dominant-baseline': 'central',
              'font-size': 23,
              'font-weight': 900,
              fill: '#000000',
            }, String(val)));
          }
        } else if (isFilled) {
          // Time-solved cell -> Hard-Edge Post-Painterly dual-triangle fill!
          const triBg = (r + c) % 3 === 0 ? '#000000' : '#555555';
          const triAlt = (r + c) % 3 === 0 ? '#555555' : '#AAAAAA';
          if (style === 'high-contrast') {
            svg.appendChild(el('rect', { x: cx, y: cy, width: CELL, height: CELL, fill: '#000000' }));
          } else if (flipDiag) {
            poly(svg, [[cx, cy], [cx + CELL, cy], [cx, cy + CELL]], triBg);
            poly(svg, [[cx + CELL, cy], [cx + CELL, cy + CELL], [cx, cy + CELL]], triAlt);
          } else {
            poly(svg, [[cx, cy], [cx + CELL, cy], [cx + CELL, cy + CELL]], triBg);
            poly(svg, [[cx, cy], [cx + CELL, cy + CELL], [cx, cy + CELL]], triAlt);
          }
          if (showNumbers) {
            // Crisp white pill/disc center so every solved digit reads instantaneously on e-paper!
            svg.appendChild(el('rect', {
              x: cx + 10,
              y: cy + 10,
              width: CELL - 20,
              height: CELL - 20,
              fill: '#FFFFFF',
              stroke: '#000000',
              'stroke-width': 1.5,
            }));
            svg.appendChild(el('text', {
              x: cx + CELL / 2,
              y: cy + CELL / 2 + 1,
              'text-anchor': 'middle',
              'dominant-baseline': 'central',
              'font-size': 18,
              'font-weight': 900,
              fill: '#000000',
            }, String(val)));
          }
        } else {
          // Unfilled future cell -> pure crisp white waiting space with subtle diagonal ghost line
          svg.appendChild(el('rect', { x: cx, y: cy, width: CELL, height: CELL, fill: '#FFFFFF' }));
          if ((r + c + Math.floor(rng() * 2)) % 3 === 0) {
            svg.appendChild(el('line', {
              x1: cx + 8, y1: cy + CELL - 8,
              x2: cx + CELL - 8, y2: cy + 8,
              stroke: '#AAAAAA', 'stroke-width': 1,
            }));
          }
        }
      }
    }

    // Crisp 1px inner cell gridlines
    for (let i = 1; i < 9; i++) {
      if (i % 3 === 0) continue;
      svg.appendChild(el('line', { x1: GX + i * CELL, y1: GY, x2: GX + i * CELL, y2: GY + GRID_SIZE, stroke: '#000000', 'stroke-width': 1 }));
      svg.appendChild(el('line', { x1: GX, y1: GY + i * CELL, x2: GX + GRID_SIZE, y2: GY + i * CELL, stroke: '#000000', 'stroke-width': 1 }));
    }
    // Bold 3px 3x3 Sudoku sub-box lines
    for (const i of [3, 6]) {
      svg.appendChild(el('line', { x1: GX + i * CELL, y1: GY, x2: GX + i * CELL, y2: GY + GRID_SIZE, stroke: '#000000', 'stroke-width': 3.5 }));
      svg.appendChild(el('line', { x1: GX, y1: GY + i * CELL, x2: GX + GRID_SIZE, y2: GY + i * CELL, stroke: '#000000', 'stroke-width': 3.5 }));
    }
    // Razor outer frame on Sudoku monolith
    svg.appendChild(el('rect', { x: GX, y: GY, width: GRID_SIZE, height: GRID_SIZE, fill: 'none', stroke: '#000000', 'stroke-width': 4 }));

    // =========================================================================
    // 3. LEFT HARD-EDGE COUNTDOWN PLAQUE (Active Light Target + Sudoku Progress)
    // =========================================================================
    const lpX = 16;
    const lpW = 158;

    // Top plaque: Current Next Event
    svg.appendChild(el('rect', { x: lpX + 5, y: 120 + 5, width: lpW, height: 150, fill: '#000000' }));
    svg.appendChild(el('rect', { x: lpX, y: 120, width: lpW, height: 150, fill: '#FFFFFF', stroke: '#000000', 'stroke-width': 3 }));
    // Angled black top band
    poly(svg, [[lpX, 120], [lpX + lpW, 120], [lpX + lpW, 148], [lpX, 158]], '#000000');
    svg.appendChild(el('text', {
      x: lpX + 12, y: 137,
      'dominant-baseline': 'central',
      'font-size': 11, 'font-weight': 900, 'letter-spacing': '0.12em',
      fill: '#FFFFFF',
    }, d.targetIsTomorrow ? 'NEXT · TMRW' : `NEXT · ${d.phaseTitle}`));

    svg.appendChild(el('text', {
      x: lpX + lpW / 2, y: 192,
      'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': 42, 'font-weight': 900, 'letter-spacing': '-0.03em',
      fill: '#000000',
    }, d.targetTime));

    svg.appendChild(el('line', { x1: lpX + 16, y1: 222, x2: lpX + lpW - 16, y2: 222, stroke: '#000000', 'stroke-width': 2 }));

    svg.appendChild(el('text', {
      x: lpX + lpW / 2, y: 244,
      'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': 20, 'font-weight': 900,
      fill: '#000000',
    }, `IN ${d.remainingLabel}`));

    // Lower plaque: Sudoku completion readout
    svg.appendChild(el('rect', { x: lpX + 5, y: 312 + 5, width: lpW, height: 94, fill: '#000000' }));
    svg.appendChild(el('rect', { x: lpX, y: 312, width: lpW, height: 94, fill: '#FFFFFF', stroke: '#000000', 'stroke-width': 3 }));
    svg.appendChild(el('text', {
      x: lpX + lpW / 2, y: 334,
      'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': 11, 'font-weight': 900, 'letter-spacing': '0.14em',
      fill: '#555555',
    }, 'SUDOKU SOLVED'));
    svg.appendChild(el('text', {
      x: lpX + lpW / 2, y: 364,
      'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': 30, 'font-weight': 900,
      fill: '#000000',
    }, `${d.progressPct}%`));
    svg.appendChild(el('text', {
      x: lpX + lpW / 2, y: 390,
      'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': 11, 'font-weight': 800, 'letter-spacing': '0.06em',
      fill: '#000000',
    }, `${d.solvedTotal} / 81 CELLS`));

    // Top-left minimal title badge
    svg.appendChild(el('rect', { x: lpX, y: 26, width: lpW, height: 42, fill: '#FFFFFF', stroke: '#000000', 'stroke-width': 3 }));
    svg.appendChild(el('text', {
      x: lpX + lpW / 2, y: 47,
      'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': 13, 'font-weight': 900, 'letter-spacing': '0.14em',
      fill: '#000000',
    }, 'HARD-EDGE'));

    // =========================================================================
    // 4. RIGHT HARD-EDGE LIGHT MILESTONES (15:50 / 17:20 / 22:15)
    // =========================================================================
    const rpX = W - 16 - 158; // 626
    const rpW = 158;

    // Top-right current time badge
    svg.appendChild(el('rect', { x: rpX, y: 26, width: rpW, height: 42, fill: '#000000' }));
    svg.appendChild(el('text', {
      x: rpX + rpW / 2, y: 47,
      'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': 20, 'font-weight': 900, 'letter-spacing': '0.08em',
      fill: '#FFFFFF',
    }, d.timeHm));

    // Three stacked hard-edge milestone plaques
    const msList = d.milestones || [];
    msList.forEach((ms, i) => {
      const y = 114 + i * 98;
      const isNext = ms.status === 'next';
      const isDone = ms.status === 'done';

      svg.appendChild(el('rect', { x: rpX + 5, y: y + 5, width: rpW, height: 78, fill: '#000000' }));
      svg.appendChild(el('rect', {
        x: rpX,
        y,
        width: rpW,
        height: 78,
        fill: isNext ? '#000000' : '#FFFFFF',
        stroke: '#000000',
        'stroke-width': 3,
      }));

      // Hard-edge diagonal corner indicator
      if (isDone) {
        poly(svg, [[rpX + rpW - 28, y], [rpX + rpW, y], [rpX + rpW, y + 28]], '#000000');
      } else if (isNext) {
        poly(svg, [[rpX + rpW - 28, y], [rpX + rpW, y], [rpX + rpW, y + 28]], '#FFFFFF');
      }

      svg.appendChild(el('text', {
        x: rpX + 12,
        y: y + 22,
        'dominant-baseline': 'central',
        'font-size': 11,
        'font-weight': 900,
        'letter-spacing': '0.1em',
        fill: isNext ? '#FFFFFF' : '#555555',
      }, ms.name));

      svg.appendChild(el('text', {
        x: rpX + 12,
        y: y + 52,
        'dominant-baseline': 'central',
        'font-size': 28,
        'font-weight': 900,
        fill: isNext ? '#FFFFFF' : '#000000',
      }, ms.time));

      svg.appendChild(el('text', {
        x: rpX + rpW - 10,
        y: y + 56,
        'text-anchor': 'end',
        'dominant-baseline': 'central',
        'font-size': 10,
        'font-weight': 900,
        'letter-spacing': '0.08em',
        fill: isNext ? '#FFFFFF' : isDone ? '#000000' : '#555555',
      }, isNext ? 'NEXT' : isDone ? 'DONE' : 'WAIT'));
    });

    // Bottom-right museum stamp
    svg.appendChild(el('rect', { x: rpX, y: 422, width: rpW, height: 32, fill: '#FFFFFF', stroke: '#000000', 'stroke-width': 2.5 }));
    svg.appendChild(el('text', {
      x: rpX + rpW / 2, y: 438,
      'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': 10, 'font-weight': 900, 'letter-spacing': '0.1em',
      fill: '#000000',
    }, `PHASE ${d.phaseIndex + 1} · #${String(d.seedHex || '').slice(0, 6)}`));

    // Razor outer black print border framing the entire Post-Painterly canvas
    svg.appendChild(el('rect', {
      x: 2, y: 2, width: W - 4, height: H - 4,
      fill: 'none', stroke: '#000000', 'stroke-width': 4,
    }));

    if (ink.ready) ink.ready();
  }

  render();
})();
