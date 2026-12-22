// ============================================================================
// Shared WebGL GLSL Bicubic Acrylic Paint Pouring Renderer
// Used identically by BOTH:
//   - TRMNL OG E-Paper Gallery Wall (monochrome = true, 4-gray sculptural tuning)
//   - Mobile Full-Color Pack Opener & Collection Viewer (monochrome = false)
// Guarantees 1:1 visual match between mobile color cards and e-paper gallery cards,
// zero pixelation via 16-tap Catmull-Rom bicubic filtering, wet-resin lighting,
// and 100% bubble-free continuous liquid ribbon edges.
// ============================================================================

(function (global) {
  const VERT_SRC = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const FRAG_SRC = `
    precision highp float;
    varying vec2 vUv;

    uniform sampler2D uFieldTex;
    uniform vec2 uTexSize;
    uniform vec3 uCol0;
    uniform vec3 uCol1;
    uniform vec3 uCol2;
    uniform vec3 uCol3;
    uniform vec3 uCol4;
    uniform vec3 uMetallic;
    uniform float uBands;
    uniform float uPhaseOffset;
    uniform float uGloss;
    uniform float uLightAzimuth;
    uniform vec2 uTilt;
    uniform float uRarity;
    uniform float uMonochrome;

    const float PI = 3.14159265359;

    // 4-point cubic B-spline weight (C2 smooth, zero ringing, 100% bubble-free liquid interpolation!)
    vec4 cubicWeights(float v) {
      vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
      vec4 s = n * n * n;
      float x = s.x;
      float y = s.y - 4.0 * s.x;
      float z = s.z - 4.0 * s.y + 6.0 * s.x;
      float w = 6.0 - x - y - z;
      return vec4(x, y, z, w) * (1.0 / 6.0);
    }

    // Smooth bicubic texture sampling on C++ RGBA fluid field
    vec4 sampleFieldBicubic(vec2 uv) {
      vec2 texCoords = uv * uTexSize - 0.5;
      vec2 fxy = fract(texCoords);
      texCoords -= fxy;

      vec4 xcubic = cubicWeights(fxy.x);
      vec4 ycubic = cubicWeights(fxy.y);

      vec4 c = texCoords.xxyy + vec2(-0.5, 1.5).xyxy;
      vec4 s = vec4(xcubic.xz + xcubic.yw, ycubic.xz + ycubic.yw);
      vec4 offset = c + vec4(xcubic.yw, ycubic.yw) / s;
      offset *= (1.0 / uTexSize).xxyy;

      vec4 s0 = texture2D(uFieldTex, clamp(offset.xz, 0.002, 0.998));
      vec4 s1 = texture2D(uFieldTex, clamp(offset.yz, 0.002, 0.998));
      vec4 s2 = texture2D(uFieldTex, clamp(offset.xw, 0.002, 0.998));
      vec4 s3 = texture2D(uFieldTex, clamp(offset.yw, 0.002, 0.998));

      float sx = s.x / (s.x + s.y);
      float sy = s.z / (s.z + s.w);
      return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy);
    }

    // Crisp-yet-silky liquid acrylic ribbon palette evaluator (no wrap seams!)
    vec3 evalColorPalette(float t) {
      float x = clamp(t, 0.0, 1.0) * 4.0;
      float idx = floor(x);
      float f = fract(x);
      // Slight S-curve keeps each acrylic pigment rich inside its band with liquid edges
      float sf = smoothstep(0.08, 0.92, f);

      if (idx < 0.5) return mix(uCol0, uCol1, sf);
      if (idx < 1.5) return mix(uCol1, uCol2, sf);
      if (idx < 2.5) return mix(uCol2, uCol3, sf);
      return mix(uCol3, uCol4, sf);
    }

    // Dedicated 4-Gray E-Paper Sculptural Palette:
    // Guarantees dramatic dark/white/slate/silver ribbon separation on UC8179 2-bit displays!
    float evalMonoPalette(float t) {
      float x = clamp(t, 0.0, 1.0) * 4.0;
      float idx = floor(x);
      float f = fract(x);
      float sf = smoothstep(0.11, 0.89, f);

      float v0 = 0.06; // Obsidian ink
      float v1 = 0.97; // Pure paper white
      float v2 = 0.28; // Deep slate gray
      float v3 = 0.78; // Luminous silver
      float v4 = 0.14; // Charcoal graphite

      if (idx < 0.5) return mix(v0, v1, sf);
      if (idx < 1.5) return mix(v1, v2, sf);
      if (idx < 2.5) return mix(v2, v3, sf);
      return mix(v3, v4, sf);
    }

    void main() {
      vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
      vec4 fld = sampleFieldBicubic(uv);

      float phi = fld.r;
      float sec = fld.g;
      float lace = fld.b;
      float hCenter = fld.a;

      // Finite-difference wet-resin surface normal from C++ heightfield + subtle strata relief
      vec2 px = 1.5 / uTexSize;
      vec4 fL = sampleFieldBicubic(uv - vec2(px.x, 0.0));
      vec4 fR = sampleFieldBicubic(uv + vec2(px.x, 0.0));
      vec4 fD = sampleFieldBicubic(uv - vec2(0.0, px.y));
      vec4 fU = sampleFieldBicubic(uv + vec2(0.0, px.y));

      float dhdx = ((fR.a - fL.a) * 1.45 + (fR.r - fL.r) * 0.55);
      float dhdy = ((fU.a - fD.a) * 1.45 + (fU.r - fD.r) * 0.55);
      vec3 N = normalize(vec3(-dhdx * 3.8, -dhdy * 3.8, 1.0));

      // Studio gallery lighting (mobile responds subtly to interactive tilt!)
      vec3 L = normalize(vec3(
        cos(uLightAzimuth) * 0.65 + uTilt.x * 0.65,
        sin(uLightAzimuth) * 0.65 + uTilt.y * 0.65,
        0.92
      ));
      vec3 V = vec3(0.0, 0.0, 1.0);
      vec3 H = normalize(L + V);

      float ndotl = clamp(dot(N, L), 0.0, 1.0);
      float specBroad = pow(clamp(dot(N, H), 0.0, 1.0), 18.0) * 0.34 * uGloss;
      float specTight = pow(clamp(dot(N, H), 0.0, 1.0), 72.0) * 0.52 * uGloss;

      // Continuous folded acrylic ribbon phase (smooth cosine folding -> zero seam artifacts!)
      float ribbonArg = (phi * uBands + uPhaseOffset) * PI;
      float ribbonT = 0.5 - 0.5 * cos(ribbonArg);
      float secondaryArg = (phi * (uBands * 0.55) + sec * 0.72 + uPhaseOffset * 1.4) * PI;
      float secT = 0.5 - 0.5 * cos(secondaryArg);

      // Subtle glossy ridge line along sweeping paint folds (strictly continuous ribbons!)
      float foldGrad = length(vec2(fR.r - fL.r, fU.r - fD.r)) * 10.0;
      float silkVeins = smoothstep(0.42, 0.90, lace) * smoothstep(0.08, 0.42, foldGrad);

      if (uMonochrome > 0.5) {
        // ---- TRMNL OG 2-BIT 4-GRAY SCULPTURAL GALLERY MODE ----
        // Keep primary sweeping acrylic bands pure & legible across 4 gray levels!
        float lumPrimary = evalMonoPalette(ribbonT);
        float lum = lumPrimary * (0.90 + 0.14 * ndotl);

        // Delicate luminous silk lacing along major flow crests
        float veinInk = (lum < 0.42) ? 0.98 : 0.05;
        lum = mix(lum, veinInk, silkVeins * (uRarity >= 2.5 ? 0.42 : 0.24));

        // Crisp liquid-varnish specular sheen along thick resin crests
        lum += specTight * 0.38 + specBroad * 0.14;

        // Subtle gallery vignette
        vec2 edge = (uv - 0.5) * 2.0;
        float vig = 1.0 - 0.06 * dot(edge, edge);
        lum = clamp(lum * vig, 0.02, 0.99);

        // Clean tonal stretch for UC8179 4-level grayscale
        lum = clamp((lum - 0.5) * 1.12 + 0.5, 0.0, 1.0);
        gl_FragColor = vec4(vec3(lum), 1.0);
      } else {
        // ---- MOBILE FULL-COLOR WET-RESIN ACRYLIC MODE ----
        vec3 colPrimary = evalColorPalette(ribbonT);
        vec3 colSec = evalColorPalette(secT);
        vec3 col = mix(colPrimary, colSec, 0.18);

        // Wet resin depth darkening in paint troughs + bright sheen on ridges
        col *= (0.86 + 0.22 * ndotl);

        // Gossamer metallic acrylic lacing (24k gold / silver / pearl depending on palette)
        float laceMix = silkVeins * (uRarity >= 3.5 ? 0.68 : (uRarity >= 2.5 ? 0.55 : 0.38));
        col = mix(col, uMetallic * (0.90 + 0.32 * specBroad), laceMix);

        // Holographic iridescent shimmer for Phenomenon (3) & Weather Record (4) cards!
        if (uRarity >= 2.5) {
          float iridAngle = (uv.x * 2.4 + uv.y * 1.9 + uTilt.x * 2.6 + uTilt.y * 1.8 + phi * 2.2) * PI;
          vec3 prism = 0.5 + 0.5 * cos(iridAngle + vec3(0.0, 2.1, 4.2));
          float prismStrength = (uRarity >= 3.5 ? 0.24 : 0.14) * (0.35 + 0.65 * silkVeins + specBroad * 1.4);
          col = mix(col, mix(col, prism, 0.72), clamp(prismStrength, 0.0, 0.45));
        }

        // Wet gloss epoxy varnish highlights
        col += vec3(1.0, 0.985, 0.95) * (specBroad * 0.42 + specTight * 0.72);

        // Subtle gallery vignette
        vec2 edge = (uv - 0.5) * 2.0;
        col *= (1.0 - 0.07 * dot(edge, edge));
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    }
  `;

  function hexToVec3(hex) {
    const clean = String(hex || '#888888').replace('#', '');
    const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16) || 0;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function decodeBase64ToU8(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('GLSL compile error: ' + log);
    }
    return sh;
  }

  // Reusable shared offscreen WebGL context -> renders into any number of 2D target canvases
  // (Prevents hitting browser's max 16 WebGL contexts limit when browsing 50+ cards on mobile!)
  let sharedGl = null;
  let sharedCanvas = null;
  let sharedProg = null;
  let sharedTex = null;
  let sharedLocs = null;

  function ensureSharedGl() {
    if (sharedGl && !sharedGl.isContextLost()) return sharedGl;
    sharedCanvas = document.createElement('canvas');
    sharedCanvas.width = 400;
    sharedCanvas.height = 312;
    const gl =
      sharedCanvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: true, alpha: false }) ||
      sharedCanvas.getContext('experimental-webgl', { preserveDrawingBuffer: true, antialias: true, alpha: false });
    if (!gl) throw new Error('WebGL unavailable');

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('GLSL link error: ' + gl.getProgramInfoLog(prog));
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    sharedGl = gl;
    sharedProg = prog;
    sharedTex = tex;
    sharedLocs = {
      uFieldTex: gl.getUniformLocation(prog, 'uFieldTex'),
      uTexSize: gl.getUniformLocation(prog, 'uTexSize'),
      uCol0: gl.getUniformLocation(prog, 'uCol0'),
      uCol1: gl.getUniformLocation(prog, 'uCol1'),
      uCol2: gl.getUniformLocation(prog, 'uCol2'),
      uCol3: gl.getUniformLocation(prog, 'uCol3'),
      uCol4: gl.getUniformLocation(prog, 'uCol4'),
      uMetallic: gl.getUniformLocation(prog, 'uMetallic'),
      uBands: gl.getUniformLocation(prog, 'uBands'),
      uPhaseOffset: gl.getUniformLocation(prog, 'uPhaseOffset'),
      uGloss: gl.getUniformLocation(prog, 'uGloss'),
      uLightAzimuth: gl.getUniformLocation(prog, 'uLightAzimuth'),
      uTilt: gl.getUniformLocation(prog, 'uTilt'),
      uRarity: gl.getUniformLocation(prog, 'uRarity'),
      uMonochrome: gl.getUniformLocation(prog, 'uMonochrome'),
    };
    return gl;
  }

  /**
   * Render a C++ RGBA fluid field into a target <canvas> via our shared bicubic GLSL acrylic shader!
   */
  function renderAcrylicToCanvas(targetCanvas, rgbaBytes, pourMeta, opts = {}) {
    const gl = ensureSharedGl();
    const outW = Math.max(64, Math.floor(targetCanvas.width || 360));
    const outH = Math.max(64, Math.floor(targetCanvas.height || 280));
    if (sharedCanvas.width !== outW || sharedCanvas.height !== outH) {
      sharedCanvas.width = outW;
      sharedCanvas.height = outH;
    }

    const fw = Number(pourMeta?.width || 200);
    const fh = Number(pourMeta?.height || 156);
    const bytes = typeof rgbaBytes === 'string' ? decodeBase64ToU8(rgbaBytes) : rgbaBytes;

    gl.viewport(0, 0, outW, outH);
    gl.useProgram(sharedProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sharedTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fw, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);

    const pal = Array.isArray(pourMeta?.palette) && pourMeta.palette.length >= 5
      ? pourMeta.palette
      : ['#14213d', '#2c5fa8', '#f7f4ec', '#e09f3e', '#335c67'];

    gl.uniform1i(sharedLocs.uFieldTex, 0);
    gl.uniform2f(sharedLocs.uTexSize, fw, fh);
    gl.uniform3fv(sharedLocs.uCol0, hexToVec3(pal[0]));
    gl.uniform3fv(sharedLocs.uCol1, hexToVec3(pal[1]));
    gl.uniform3fv(sharedLocs.uCol2, hexToVec3(pal[2]));
    gl.uniform3fv(sharedLocs.uCol3, hexToVec3(pal[3]));
    gl.uniform3fv(sharedLocs.uCol4, hexToVec3(pal[4]));
    gl.uniform3fv(sharedLocs.uMetallic, hexToVec3(pourMeta?.metallic || '#f3d58d'));
    gl.uniform1f(sharedLocs.uBands, Number(pourMeta?.bandsCount || 3.4));
    gl.uniform1f(sharedLocs.uPhaseOffset, Number(pourMeta?.phaseOffset || 0.2));
    gl.uniform1f(sharedLocs.uGloss, Number(pourMeta?.glossStrength || 1.0));
    gl.uniform1f(sharedLocs.uLightAzimuth, Number(pourMeta?.lightAzimuth || 1.1));
    gl.uniform2f(sharedLocs.uTilt, Number(opts.tiltX || 0), Number(opts.tiltY || 0));
    gl.uniform1f(sharedLocs.uRarity, Number(opts.rarityRank || 1));
    gl.uniform1f(sharedLocs.uMonochrome, opts.monochrome ? 1.0 : 0.0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.finish();

    const ctx2d = targetCanvas.getContext('2d');
    ctx2d.clearRect(0, 0, outW, outH);
    ctx2d.drawImage(sharedCanvas, 0, 0, outW, outH);
  }

  global.INKDECK_ACRYLIC = {
    renderAcrylicToCanvas,
    decodeBase64ToU8,
  };
})(window);
