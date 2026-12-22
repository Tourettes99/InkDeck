// ============================================================================
// InkDeck 1.0 - Pure JavaScript Procedural Medieval Fox Manga Illustrator
// Draws crisp 2x-supersampled (1600x960) black-ink comic panels with layered
// gray tone values that the GLSL shader converts into authentic 45-degree
// Japanese manga Ben-Day halftone screentones!
// ZERO external images, ZERO APIs — 100% procedural geometry & typography.
// ============================================================================

(function (global) {
  const W = 1600;
  const H = 960;

  function hashSeed(str) {
    let h = 2166136261;
    const s = String(str || 'fox');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function makeRng(seed) {
    let x = seed >>> 0 || 123456789;
    return () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return (x >>> 0) / 4294967296;
    };
  }

  // ---- Dynamic Panel Layouts (angled gutters like real manga pages!) ----
  function getPanelPolygons(layout) {
    const pad = 26;
    const top = 84;
    const bot = H - 28;
    const left = pad;
    const right = W - pad;
    const g = 20; // crisp white gutter width

    if (layout === 'YONKOMA') {
      const midX = (left + right) / 2;
      const midY = (top + bot) / 2;
      return [
        [[left, top], [midX - g / 2, top], [midX - g / 2 - 14, midY - g / 2], [left, midY - g / 2]],
        [[midX + g / 2, top], [right, top], [right, midY - g / 2], [midX + g / 2 - 14, midY - g / 2]],
        [[left, midY + g / 2], [midX - g / 2 - 14, midY + g / 2], [midX - g / 2 + 10, bot], [left, bot]],
        [[midX + g / 2 - 14, midY + g / 2], [right, midY + g / 2], [right, bot], [midX + g / 2 + 10, bot]],
      ];
    }

    if (layout === 'WIDE_SPLIT') {
      const splitY = top + (bot - top) * 0.54;
      const midX = left + (right - left) * 0.52;
      return [
        [[left, top], [right, top], [right, splitY - g / 2 - 12], [left, splitY - g / 2 + 12]],
        [[left, splitY + g / 2 + 12], [midX - g / 2, splitY + g / 2], [midX - g / 2 - 18, bot], [left, bot]],
        [[midX + g / 2, splitY + g / 2], [right, splitY + g / 2 - 12], [right, bot], [midX + g / 2 - 18, bot]],
      ];
    }

    if (layout === 'BOSS_CLASH') {
      const splitX = left + (right - left) * 0.57;
      const midY = top + (bot - top) * 0.48;
      return [
        [[left, top], [splitX - g / 2 + 22, top], [splitX - g / 2 - 26, bot], [left, bot]],
        [[splitX + g / 2 + 22, top], [right, top], [right, midY - g / 2], [splitX + g / 2 - 4, midY - g / 2 + 16]],
        [[splitX + g / 2 - 4, midY + g / 2 + 16], [right, midY + g / 2], [right, bot], [splitX + g / 2 - 26, bot]],
      ];
    }

    // Default: TRI_ACTION (3 bold angled vertical-ish manga panels)
    const x1 = left + (right - left) * 0.34;
    const x2 = left + (right - left) * 0.67;
    return [
      [[left, top], [x1 - g / 2 + 18, top], [x1 - g / 2 - 18, bot], [left, bot]],
      [[x1 + g / 2 + 18, top], [x2 - g / 2 - 14, top], [x2 - g / 2 + 18, bot], [x1 + g / 2 - 18, bot]],
      [[x2 + g / 2 - 14, top], [right, top], [right, bot], [x2 + g / 2 + 18, bot]],
    ];
  }

  function polyBounds(poly) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of poly) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
  }

  function tracePoly(ctx, poly) {
    ctx.beginPath();
    ctx.moveTo(poly[0][0], poly[0][1]);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
    ctx.closePath();
  }

  // ---- Rich Medieval Background Renderer ----
  function drawBackground(ctx, p, b, rng) {
    const horizonY = b.y + b.h * (p.shot === 'WIDE' ? 0.68 : 0.72);

    // Sky gradient in manga tone gray values (turned into 45deg Ben-Day screentones by GLSL!)
    const skyGrad = ctx.createLinearGradient(0, b.y, 0, horizonY);
    if (p.time === 'NIGHT' || p.time === 'STORM') {
      skyGrad.addColorStop(0, '#1e1e22');
      skyGrad.addColorStop(0.65, '#46464c');
      skyGrad.addColorStop(1, '#8c8c94');
    } else if (p.time === 'DUSK') {
      skyGrad.addColorStop(0, '#44444a');
      skyGrad.addColorStop(0.6, '#96969e');
      skyGrad.addColorStop(1, '#e6e6e4');
    } else if (p.time === 'DAWN') {
      skyGrad.addColorStop(0, '#a8a8ae');
      skyGrad.addColorStop(0.55, '#dcdcdc');
      skyGrad.addColorStop(1, '#ffffff');
    } else {
      skyGrad.addColorStop(0, '#b8b8be');
      skyGrad.addColorStop(1, '#f4f4f2');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(b.x, b.y, b.w, b.h);

    // Celestial body + dramatic rays (dawn sun or crescent moon)
    const celX = b.x + b.w * (p.bg === 'DAWN' ? 0.5 : 0.72);
    const celY = b.y + b.h * (p.bg === 'DAWN' ? 0.52 : 0.25);
    const celR = Math.min(b.w, b.h) * (p.bg === 'DAWN' ? 0.22 : 0.11);
    if (p.time === 'NIGHT' || p.time === 'STORM') {
      ctx.fillStyle = '#fcfcfa';
      ctx.beginPath();
      ctx.arc(celX, celY, celR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2e2e34';
      ctx.beginPath();
      ctx.arc(celX + celR * 0.35, celY - celR * 0.18, celR * 0.85, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Sunburst manga rays
      ctx.save();
      ctx.translate(celX, celY);
      ctx.fillStyle = p.bg === 'DAWN' ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.45)';
      const rays = 14;
      for (let i = 0; i < rays; i++) {
        const a0 = (i / rays) * Math.PI * 2;
        const a1 = a0 + Math.PI / (rays * 1.9);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a0) * b.w, Math.sin(a0) * b.w);
        ctx.lineTo(Math.cos(a1) * b.w, Math.sin(a1) * b.w);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(celX, celY, celR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0e0e10';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Distant jagged mountains
    ctx.fillStyle = p.time === 'NIGHT' ? '#18181c' : '#787880';
    ctx.beginPath();
    ctx.moveTo(b.x - 10, horizonY + 12);
    const peaks = 7;
    for (let i = 0; i <= peaks; i++) {
      const px = b.x + (b.w * i) / peaks;
      const py = horizonY - (i % 2 === 0 ? 18 : 65 + rng() * 68);
      ctx.lineTo(px, py);
    }
    ctx.lineTo(b.x + b.w + 10, horizonY + 12);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#0d0d10';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Scene-specific medieval architecture
    if (p.bg === 'FOREST') {
      // Layered dark medieval pine forest silhouettes
      const count = Math.max(7, Math.floor(b.w / 62));
      for (let i = 0; i < count; i++) {
        const tx = b.x + (i + 0.25 + rng() * 0.5) * (b.w / count);
        const th = b.h * (0.28 + rng() * 0.28);
        const tw = 26 + rng() * 24;
        ctx.fillStyle = i % 2 === 0 ? '#18181c' : '#3a3a40';
        ctx.fillRect(tx - 5, horizonY - th * 0.25, 10, th * 0.35);
        for (let t = 0; t < 3; t++) {
          const ly = horizonY - th * (0.22 + t * 0.24);
          const lw = tw * (1.15 - t * 0.22);
          ctx.beginPath();
          ctx.moveTo(tx, ly - th * 0.32);
          ctx.lineTo(tx - lw, ly);
          ctx.lineTo(tx + lw, ly);
          ctx.closePath();
          ctx.fill();
        }
      }
    } else if (p.bg === 'GATE' || p.bg === 'BATTLE' || p.bg === 'DAWN') {
      // Dramatic Medieval Castle Citadel with Crenellations & Fluttering Banners
      const cw = Math.min(b.w * 0.56, 360);
      const cx = b.x + b.w * (p.bg === 'DAWN' ? 0.5 : 0.62) - cw / 2;
      const wallTop = horizonY - b.h * 0.34;
      ctx.fillStyle = '#202026';
      ctx.fillRect(cx, wallTop, cw, horizonY - wallTop + 10);
      // Crenellations
      for (let x = cx; x < cx + cw; x += 26) {
        ctx.fillRect(x, wallTop - 16, 15, 18);
      }
      // Tall flanking spires
      for (const sx of [cx - 24, cx + cw - 30]) {
        const sTop = wallTop - b.h * 0.22;
        ctx.fillStyle = '#141418';
        ctx.fillRect(sx, sTop, 54, horizonY - sTop + 10);
        ctx.beginPath();
        ctx.moveTo(sx - 8, sTop);
        ctx.lineTo(sx + 27, sTop - 58);
        ctx.lineTo(sx + 62, sTop);
        ctx.closePath();
        ctx.fill();
        // Banner pennant
        ctx.strokeStyle = '#0e0e10';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sx + 27, sTop - 58);
        ctx.lineTo(sx + 27, sTop - 92);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(sx + 27, sTop - 90);
        ctx.lineTo(sx + 62, sTop - 80);
        ctx.lineTo(sx + 27, sTop - 70);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // Arched iron gate & lit slits
      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.arc(cx + cw / 2, horizonY - 14, 34, Math.PI, 0);
      ctx.lineTo(cx + cw / 2 + 34, horizonY + 8);
      ctx.lineTo(cx + cw / 2 - 34, horizonY + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f8f8f5';
      for (let wx = cx + 38; wx < cx + cw - 38; wx += 54) {
        ctx.fillRect(wx, wallTop + 26, 9, 26);
      }
    } else if (p.bg === 'THRONE') {
      // Gothic Throne Room: tall stone pillars + luminous stained-glass lancet windows
      ctx.fillStyle = '#25252b';
      ctx.fillRect(b.x, b.y, b.w, horizonY - b.y + 8);
      const winCount = 3;
      for (let i = 0; i < winCount; i++) {
        const wx = b.x + b.w * (0.2 + i * 0.3);
        const ww = 48;
        const wy = b.y + b.h * 0.16;
        const wh = b.h * 0.44;
        ctx.fillStyle = '#f7f7f4';
        ctx.beginPath();
        ctx.moveTo(wx - ww / 2, wy + wh);
        ctx.lineTo(wx - ww / 2, wy + 24);
        ctx.quadraticCurveTo(wx, wy - 26, wx + ww / 2, wy + 24);
        ctx.lineTo(wx + ww / 2, wy + wh);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#111114';
        ctx.lineWidth = 4;
        ctx.stroke();
        // Diagonal light shafts from windows
        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        ctx.moveTo(wx - ww / 2, wy + wh);
        ctx.lineTo(wx + ww / 2, wy + wh);
        ctx.lineTo(wx + ww * 1.4, b.y + b.h);
        ctx.lineTo(wx - ww * 0.6, b.y + b.h);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      // Stone pillars
      ctx.fillStyle = '#111114';
      ctx.fillRect(b.x + 8, b.y, 28, b.h);
      ctx.fillRect(b.x + b.w - 36, b.y, 28, b.h);
    } else if (p.bg === 'BRIDGE') {
      // Stone arched bridge spanning misty valley river
      ctx.fillStyle = '#5c5c64';
      ctx.fillRect(b.x, horizonY - 26, b.w, 60);
      ctx.fillStyle = '#d8d8dc';
      const arches = 3;
      const aw = b.w / arches;
      for (let i = 0; i < arches; i++) {
        ctx.beginPath();
        ctx.arc(b.x + aw * (i + 0.5), horizonY + 34, aw * 0.34, Math.PI, 0);
        ctx.fill();
      }
      ctx.strokeStyle = '#0e0e10';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(b.x, horizonY - 26);
      ctx.lineTo(b.x + b.w, horizonY - 26);
      ctx.stroke();
    } else if (p.bg === 'SHRINE') {
      // Ancient Fox Torii / Standing Stone Altar with sacred light pillar
      const ax = b.cx;
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(ax - 38, b.y, 76, b.h);
      ctx.fillStyle = '#16161a';
      ctx.fillRect(ax - 88, horizonY - 175, 18, 190);
      ctx.fillRect(ax + 70, horizonY - 175, 18, 190);
      ctx.fillRect(ax - 118, horizonY - 188, 236, 20);
      ctx.fillRect(ax - 102, horizonY - 152, 204, 13);
    } else if (p.bg === 'VILLAGE') {
      // Medieval cottages with pitched roofs & rising hearth smoke
      for (let i = 0; i < 4; i++) {
        const vx = b.x + 28 + i * (b.w * 0.22);
        const vh = 52 + (i % 2) * 18;
        const vw = 74;
        ctx.fillStyle = '#24242a';
        ctx.fillRect(vx, horizonY - vh, vw, vh + 8);
        ctx.beginPath();
        ctx.moveTo(vx - 10, horizonY - vh);
        ctx.lineTo(vx + vw / 2, horizonY - vh - 36);
        ctx.lineTo(vx + vw + 10, horizonY - vh);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f8f8f4';
        ctx.fillRect(vx + 20, horizonY - vh + 16, 12, 16);
      }
    }

    // Ground plane with manga speed-perspective lines
    ctx.fillStyle = p.time === 'NIGHT' || p.time === 'STORM' ? '#2c2c32' : '#d2d2d6';
    ctx.fillRect(b.x, horizonY, b.w, b.y + b.h - horizonY + 10);
    ctx.strokeStyle = '#0d0d10';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(b.x, horizonY);
    ctx.lineTo(b.x + b.w, horizonY);
    ctx.stroke();

    // Storm rain streaks & lightning bolts!
    if (p.time === 'STORM') {
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 42; i++) {
        const rx = b.x + rng() * b.w;
        const ry = b.y + rng() * b.h;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 22, ry + 54);
        ctx.stroke();
      }
      // Jagged lightning bolt
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      const lx = b.x + b.w * (0.3 + rng() * 0.4);
      ctx.beginPath();
      ctx.moveTo(lx, b.y);
      ctx.lineTo(lx - 26, b.y + b.h * 0.22);
      ctx.lineTo(lx + 14, b.y + b.h * 0.34);
      ctx.lineTo(lx - 18, b.y + b.h * 0.56);
      ctx.stroke();
    }

    // Dynamic Manga Radial Speed-Lines (for battle, leap, reveal & dramatic shouts!)
    if (p.speedLines) {
      ctx.save();
      ctx.translate(b.cx, b.cy);
      const maxR = Math.hypot(b.w, b.h) * 0.72;
      const count = 48;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rng() * 0.08;
        const rIn = maxR * (0.28 + rng() * 0.22);
        const wAng = 0.008 + rng() * 0.018;
        ctx.fillStyle = i % 3 === 0 ? '#ffffff' : '#0a0a0c';
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
        ctx.lineTo(Math.cos(a - wAng) * maxR, Math.sin(a - wAng) * maxR);
        ctx.lineTo(Math.cos(a + wAng) * maxR, Math.sin(a + wAng) * maxR);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // ---- Expressive Medieval Fox Hero (Crisp Manga Ink Character Art!) ----
  function drawFoxHero(ctx, x, y, scale, pose, facing = 1) {
    if (pose === 'NONE') return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale * facing, scale);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const tilt = pose === 'LEAP' ? -0.24 : pose === 'SLASH' ? 0.14 : pose === 'KNEEL' ? 0.08 : 0;
    ctx.rotate(tilt);

    // 1. Billowing Hero Cloak / Scarf (gives dramatic manga motion!)
    ctx.fillStyle = '#18181c';
    ctx.strokeStyle = '#070709';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-12, -56);
    ctx.quadraticCurveTo(-78, pose === 'LEAP' ? -10 : -46, -128, pose === 'LEAP' ? 18 : -16);
    ctx.lineTo(-108, pose === 'LEAP' ? 42 : 24);
    ctx.quadraticCurveTo(-60, 12, -16, 26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 2. Bushy White-Tipped Fox Tail
    ctx.fillStyle = '#4c4c54';
    ctx.beginPath();
    ctx.moveTo(-14, 10);
    ctx.quadraticCurveTo(-74, 2, -92, -38);
    ctx.quadraticCurveTo(-56, -42, -12, -10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // White fur tip
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-66, -16);
    ctx.quadraticCurveTo(-84, -22, -92, -38);
    ctx.quadraticCurveTo(-72, -39, -58, -26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 3. Legs & Medieval Boots
    ctx.fillStyle = '#141418';
    if (pose === 'KNEEL') {
      ctx.fillRect(-16, 22, 38, 22);
      ctx.strokeRect(-16, 22, 38, 22);
    } else if (pose === 'STRIDE' || pose === 'LEAP' || pose === 'SLASH') {
      ctx.beginPath();
      ctx.moveTo(-10, 20); ctx.lineTo(-32, 62); ctx.lineTo(-16, 62); ctx.lineTo(4, 24);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(6, 20); ctx.lineTo(36, pose === 'LEAP' ? 48 : 64); ctx.lineTo(20, pose === 'LEAP' ? 54 : 64); ctx.lineTo(-4, 24);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    } else {
      ctx.fillRect(-14, 22, 13, 44);
      ctx.fillRect(6, 22, 13, 44);
    }

    // 4. Armored Medieval Tunic & Pauldron (crisp light steel contrast so fox pops!)
    ctx.fillStyle = '#ecece8';
    ctx.beginPath();
    ctx.moveTo(-22, -48);
    ctx.lineTo(22, -48);
    ctx.lineTo(26, 28);
    ctx.lineTo(-26, 28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Cross-belt & bold buckle
    ctx.strokeStyle = '#0a0a0c';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-20, -44); ctx.lineTo(20, 14);
    ctx.stroke();
    ctx.strokeStyle = '#070709';
    ctx.lineWidth = 4;
    ctx.fillStyle = '#18181c';
    ctx.fillRect(-26, 4, 52, 11);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-7, 1, 15, 16);
    ctx.strokeRect(-7, 1, 15, 16);

    // Shoulder pauldron
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(16, -42, 15, Math.PI * 0.9, Math.PI * 2.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 5. Fox Head (sleek high-contrast geometric manga silhouette!)
    ctx.save();
    ctx.translate(0, -68);
    if (pose === 'LOOKUP') ctx.rotate(-0.18);

    // Crisp outer white halo behind head & ears so fox ALWAYS pops off dark storms & castles!
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * 6, -14);
      ctx.lineTo(dir * 26, -54);
      ctx.lineTo(dir * 30, -8);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.strokeStyle = '#070709';
    ctx.lineWidth = 4;

    // Sharp triangular fox ears with dark tips
    for (const dir of [-1, 1]) {
      ctx.fillStyle = '#e6e6e2';
      ctx.beginPath();
      ctx.moveTo(dir * 6, -14);
      ctx.lineTo(dir * 26, -54);
      ctx.lineTo(dir * 30, -8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Dark ear tip accent
      ctx.fillStyle = '#141418';
      ctx.beginPath();
      ctx.moveTo(dir * 18, -38);
      ctx.lineTo(dir * 26, -54);
      ctx.lineTo(dir * 28, -35);
      ctx.closePath();
      ctx.fill();
    }

    // Main cheek/head fur shape
    ctx.fillStyle = '#d4d4d0';
    ctx.beginPath();
    ctx.moveTo(-26, -6);
    ctx.quadraticCurveTo(-18, -28, 0, -24);
    ctx.quadraticCurveTo(22, -26, 28, -4);
    ctx.lineTo(52, 6); // sleek pointed fox snout!
    ctx.lineTo(26, 18);
    ctx.quadraticCurveTo(0, 28, -28, 12);
    ctx.lineTo(-34, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crisp white manga fox lower muzzle / cheeks
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-16, 4);
    ctx.quadraticCurveTo(8, 2, 52, 6);
    ctx.lineTo(24, 18);
    ctx.quadraticCurveTo(0, 27, -22, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Black fox nose tip
    ctx.fillStyle = '#070709';
    ctx.beginPath();
    ctx.arc(50, 5, 5.5, 0, Math.PI * 2);
    ctx.fill();

    // Fierce determined manga eye + brow!
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(4, -6);
    ctx.lineTo(22, -2);
    ctx.lineTo(14, 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#070709';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#070709';
    ctx.beginPath();
    ctx.arc(14, -1, 3.2, 0, Math.PI * 2);
    ctx.fill();
    // Sharp determined brow slash
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(24, -4);
    ctx.stroke();

    // FINALE: Radiant Medieval Royal Crown on the Fox King!
    if (pose === 'CROWNED') {
      ctx.fillStyle = '#f8f8f4';
      ctx.strokeStyle = '#070709';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-20, -24);
      ctx.lineTo(-22, -52);
      ctx.lineTo(-8, -36);
      ctx.lineTo(2, -58);
      ctx.lineTo(14, -36);
      ctx.lineTo(24, -50);
      ctx.lineTo(20, -24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Royal star gleam
      ctx.fillStyle = '#0a0a0c';
      ctx.beginPath();
      ctx.arc(2, -35, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 6. Heroic Medieval Broadsword + Dramatic Slash Arc!
    if (pose === 'SLASH' || pose === 'LEAP' || pose === 'STAND' || pose === 'STRIDE' || pose === 'CROWNED') {
      ctx.save();
      const sAngle = pose === 'SLASH' ? -0.45 : pose === 'LEAP' ? -0.9 : pose === 'CROWNED' ? -1.45 : -0.68;
      ctx.translate(22, -16);
      ctx.rotate(sAngle);
      // Hilt & crossguard
      ctx.fillStyle = '#121216';
      ctx.fillRect(-16, -5, 16, 10);
      ctx.fillRect(-2, -18, 8, 36);
      // Gleaming long blade
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#070709';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(6, -7);
      ctx.lineTo(118, -3);
      ctx.lineTo(138, 0);
      ctx.lineTo(118, 3);
      ctx.lineTo(6, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Fuller line
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(14, 0); ctx.lineTo(106, 0);
      ctx.stroke();
      ctx.restore();

      if (pose === 'SLASH') {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(10, -18, 128, -1.25, 0.55);
        ctx.stroke();
        ctx.strokeStyle = '#070709';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(10, -18, 134, -1.25, 0.55);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  // ---- Imposing Evil King / Armored Knights ----
  function drawEnemy(ctx, x, y, scale, kind) {
    if (kind === 'NONE') return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070709';
    ctx.lineWidth = 4;

    if (kind === 'KING') {
      // Towering ragged cape
      ctx.fillStyle = '#0b0b0e';
      ctx.beginPath();
      ctx.moveTo(-42, -92);
      ctx.lineTo(42, -92);
      ctx.lineTo(84, 68);
      ctx.lineTo(-76, 68);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Massive spiked pauldrons & chestplate
      ctx.fillStyle = '#1b1b20';
      ctx.beginPath();
      ctx.moveTo(-48, -86);
      ctx.lineTo(48, -86);
      ctx.lineTo(36, 36);
      ctx.lineTo(-36, 36);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 34, -84);
        ctx.lineTo(side * 68, -108);
        ctx.lineTo(side * 58, -56);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Shadowed iron helm + jagged tyrant crown
      ctx.fillStyle = '#09090c';
      ctx.beginPath();
      ctx.arc(0, -116, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d8d8de';
      ctx.beginPath();
      ctx.moveTo(-26, -134);
      ctx.lineTo(-34, -172);
      ctx.lineTo(-14, -148);
      ctx.lineTo(0, -184);
      ctx.lineTo(14, -148);
      ctx.lineTo(34, -172);
      ctx.lineTo(26, -134);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glowing menacing eyes inside visor slit!
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-16, -119, 12, 5);
      ctx.fillRect(4, -119, 12, 5);

      // Massive dark greatsword
      ctx.save();
      ctx.translate(-38, -28);
      ctx.rotate(0.55);
      ctx.fillStyle = '#0e0e12';
      ctx.fillRect(-8, -116, 16, 130);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-8, -116, 16, 130);
      ctx.restore();
    } else {
      const count = kind === 'GUARDS' ? 2 : 1;
      for (let i = 0; i < count; i++) {
        ctx.save();
        ctx.translate(i * 58 - (count > 1 ? 26 : 0), i * 8);
        // Spear
        ctx.strokeStyle = '#070709';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(-28, 60); ctx.lineTo(-18, -118);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(-18, -136); ctx.lineTo(-27, -108); ctx.lineTo(-9, -108);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        // Knight body & kite shield
        ctx.fillStyle = kind === 'KNIGHT' ? '#1c1c22' : '#404048';
        ctx.fillRect(-20, -48, 40, 82);
        ctx.strokeRect(-20, -48, 40, 82);
        ctx.fillStyle = '#d4d4da';
        ctx.beginPath();
        ctx.arc(0, -68, 20, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#0a0a0c';
        ctx.fillRect(-14, -72, 28, 6);
        // Kite shield
        ctx.fillStyle = '#222228';
        ctx.beginPath();
        ctx.moveTo(4, -36); ctx.lineTo(36, -36); ctx.lineTo(34, 8); ctx.lineTo(20, 34); ctx.lineTo(6, 8);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(18, -24, 4, 38);
        ctx.fillRect(10, -10, 20, 4);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // ---- Loyal Companion (Owl Sage / Badger / Hound / Stag / Wolf) ----
  function drawCompanion(ctx, x, y, scale, compType) {
    if (!compType || compType === 'NONE') return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#383840';
    ctx.strokeStyle = '#08080a';
    ctx.lineWidth = 3.5;

    if (compType.includes('OWL') || compType.includes('CROW')) {
      // Perched winged companion
      ctx.beginPath();
      ctx.ellipse(0, -14, 20, 28, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f8f8f4';
      ctx.beginPath();
      ctx.arc(-6, -24, 5.5, 0, Math.PI * 2);
      ctx.arc(6, -24, 5.5, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#08080a';
      ctx.beginPath();
      ctx.moveTo(-4, -18); ctx.lineTo(4, -18); ctx.lineTo(0, -10);
      ctx.closePath();
      ctx.fill();
    } else {
      // Cloaked sturdy medieval beast ally with antlers/ears
      ctx.beginPath();
      ctx.moveTo(-18, -32); ctx.lineTo(18, -32); ctx.lineTo(22, 26); ctx.lineTo(-22, 26);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#d8d8dc';
      ctx.beginPath();
      ctx.arc(0, -48, 17, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      if (compType.includes('STAG')) {
        ctx.strokeStyle = '#08080a';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(-10, -60); ctx.lineTo(-24, -84); ctx.moveTo(-18, -74); ctx.lineTo(-28, -70);
        ctx.moveTo(10, -60); ctx.lineTo(24, -84); ctx.moveTo(18, -74); ctx.lineTo(28, -70);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#18181c';
        ctx.beginPath();
        ctx.arc(-12, -62, 6, 0, Math.PI * 2);
        ctx.arc(12, -62, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#08080a';
      ctx.beginPath();
      ctx.arc(-6, -48, 2.8, 0, Math.PI * 2);
      ctx.arc(6, -48, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---- Crisp Word-Wrapped Manga Text ----
  function wrapLines(ctx, text, maxW) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > maxW && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function drawCaptionBox(ctx, b, text) {
    if (!text) return;
    ctx.save();
    ctx.font = '900 26px "Segoe UI", "Trebuchet MS", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const maxW = Math.min(b.w - 44, 520);
    const lines = wrapLines(ctx, text, maxW);
    const lh = 31;
    let bw = 0;
    for (const ln of lines) bw = Math.max(bw, ctx.measureText(ln).width);
    const padX = 18, padY = 12;
    const rx = b.x + 18;
    const ry = b.y + 18;
    const rw = bw + padX * 2;
    const rh = lines.length * lh + padY * 2 - 4;

    ctx.fillStyle = '#000000';
    ctx.fillRect(rx + 5, ry + 5, rw, rh);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 4;
    ctx.strokeRect(rx, ry, rw, rh);

    ctx.fillStyle = '#000000';
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], rx + padX, ry + padY + i * lh);
    }
    ctx.restore();
  }

  function drawSpeechBubble(ctx, b, text, speaker, tailTargetX, tailTargetY) {
    if (!text) return;
    ctx.save();
    ctx.font = '900 25px "Segoe UI", "Trebuchet MS", Arial, sans-serif';
    const maxW = Math.min(b.w * 0.64, 380);
    const lines = wrapLines(ctx, text.toUpperCase(), maxW);
    const lh = 30;
    let tw = 0;
    for (const ln of lines) tw = Math.max(tw, ctx.measureText(ln).width);
    const padX = 24, padY = 14;
    const bw = Math.max(130, tw + padX * 2);
    const bh = lines.length * lh + padY * 2 - 4;

    const bx = speaker === 'KING' ? b.x + b.w - bw - 22 : b.x + 22;
    const by = b.y + 18;
    const cx = bx + bw / 2;
    const cy = by + bh / 2;

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 4.5;
    if (speaker === 'KING' || text.includes('!')) {
      ctx.beginPath();
      const rx = bw * 0.63;
      const ry = bh * 0.72;
      const pts = 18;
      for (let i = 0; i < pts; i++) {
        const a = (i / pts) * Math.PI * 2;
        const rMul = i % 2 === 0 ? 1.07 : 0.94;
        const px = cx + Math.cos(a) * rx * rMul;
        const py = cy + Math.sin(a) * ry * rMul;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 26);
      ctx.fill();
      ctx.stroke();
    }

    const tipX = Math.max(b.x + 26, Math.min(b.x + b.w - 26, tailTargetX));
    const tipY = Math.min(by + bh + 44, tailTargetY);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx - 12, by + bh - 4);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(cx + 12, by + bh - 4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 12, by + bh - 3);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(cx + 12, by + bh - 3);
    ctx.stroke();

    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const startY = cy - ((lines.length - 1) * lh) / 2;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], cx, startY + i * lh);
    }
    ctx.restore();
  }

  function drawSfx(ctx, b, sfx) {
    if (!sfx) return;
    ctx.save();
    ctx.translate(b.x + b.w * 0.72, b.y + b.h * 0.34);
    ctx.rotate(-0.18);
    ctx.font = 'italic 900 48px "Impact", "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 12;
    ctx.lineJoin = 'round';
    ctx.strokeText(sfx, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillText(sfx, 0, 0);
    ctx.restore();
  }

  // ---- Main Entry: Split Art (GLSL Screentone) & Razor-Sharp Ink Overlay ----
  function drawMangaPage(artCanvas, overlayCanvas, campaign, chapter, todayKey) {
    artCanvas.width = W;
    artCanvas.height = H;
    overlayCanvas.width = W;
    overlayCanvas.height = H;
    const ctx = artCanvas.getContext('2d');
    const ov = overlayCanvas.getContext('2d');

    ctx.fillStyle = '#fafaf6';
    ctx.fillRect(0, 0, W, H);
    ov.clearRect(0, 0, W, H);

    // Crisp Manga Chapter Masthead on Overlay (100% immune to screentone dithering!)
    ov.save();
    ov.fillStyle = '#000000';
    ov.fillRect(26, 16, W - 52, 56);
    ov.fillStyle = '#ffffff';
    ov.font = '900 30px "Segoe UI Black", "Arial Black", sans-serif';
    ov.textBaseline = 'middle';
    ov.textAlign = 'left';
    const chLabel = `CH.${String(chapter.num).padStart(2, '0')}/${campaign.totalChapters} · ${chapter.title}`;
    ov.fillText(chLabel, 46, 45);

    ov.textAlign = 'right';
    ov.font = '900 22px "Segoe UI", Consolas, sans-serif';
    ov.fillText(`SAGA ${campaign.campaignRoman}: ${String(campaign.arcTitle || '').toUpperCase()}  |  ${todayKey || ''}`, W - 46, 45);
    ov.restore();

    const polys = getPanelPolygons(chapter.layout);
    const panels = Array.isArray(chapter.panels) ? chapter.panels : [];

    for (let i = 0; i < polys.length; i++) {
      const poly = polys[i];
      const p = panels[i] || panels[panels.length - 1];
      if (!p) continue;
      const b = polyBounds(poly);
      const rng = makeRng(hashSeed(`${campaign.seed}:${chapter.num}:${i}`));

      ctx.save();
      tracePoly(ctx, poly);
      ctx.clip();

      drawBackground(ctx, p, b, rng);

      const groundY = b.y + b.h * (p.shot === 'WIDE' ? 0.78 : p.shot === 'CLOSE' ? 1.05 : 0.84);
      const hasFoe = p.foe && p.foe !== 'NONE';
      const heroX = p.shot === 'CLOSE' ? b.cx : (hasFoe ? b.x + b.w * 0.30 : b.cx - (p.companion !== 'NONE' ? 50 : 0));
      const heroScale = p.shot === 'CLOSE' ? 2.15 : p.shot === 'WIDE' ? 1.15 : p.shot === 'CLASH' ? 1.52 : 1.42;
      const foeX = p.heroPose === 'NONE' ? b.cx : b.x + b.w * 0.72;
      const foeScale = p.shot === 'WIDE' ? 1.05 : p.shot === 'CLASH' ? 1.38 : 1.28;

      if (p.companion && p.companion !== 'NONE') {
        const compX = hasFoe ? b.x + b.w * 0.14 : b.cx + 135;
        drawCompanion(ctx, compX, groundY - 6, heroScale * 0.74, p.companion);
      }

      if (hasFoe) {
        drawEnemy(ctx, foeX, groundY - 10, foeScale, p.foe);
      }

      if (p.heroPose && p.heroPose !== 'NONE') {
        drawFoxHero(ctx, heroX, groundY, heroScale, p.heroPose, 1);
      }
      ctx.restore();

      // Razor-sharp borders, SFX, captions & speech bubbles drawn on OVERLAY canvas!
      ov.save();
      tracePoly(ov, poly);
      ov.clip();
      if (p.sfx) drawSfx(ov, b, p.sfx);
      if (p.caption) drawCaptionBox(ov, b, p.caption);
      if (p.bubble) {
        const tx = p.speaker === 'KING' ? foeX : heroX + 20;
        const ty = groundY - heroScale * 76;
        drawSpeechBubble(ov, b, p.bubble, p.speaker, tx, ty);
      }
      ov.restore();

      ov.save();
      tracePoly(ov, poly);
      ov.strokeStyle = '#000000';
      ov.lineWidth = 7.5;
      ov.lineJoin = 'miter';
      ov.stroke();
      ov.restore();
    }
  }

  global.INKDECK_MANGA = { drawMangaPage };
})(window);
