// ============================================================================
// InkDeck Generative Christmas Baubles — Dynamic WebGL / GLSL Shader Engine
// Combines real C++17 procedural 128x128x4 RGBA field texture (sampler2D)
// with 10 randomized analytical 3D GLSL surface shaders on two large baubles.
// ============================================================================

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

uniform vec2 uRes;
uniform sampler2D uCppField;
uniform float uLightAngle;
uniform float uSnowDensity;

// Bauble 1 (Left) & Bauble 2 (Right) geometry in pixel space
uniform vec3 uSphereL; // (cx, cy, radius)
uniform vec3 uSphereR; // (cx, cy, radius)

// Packed shader DNA per bauble:
// P0 = (patternId, freq, freq2, warp)
// P1 = (symmetry, tilt, twist, phase)
// P2 = (contrast, invert, bandMix, gloss)
uniform vec4 uLP0;
uniform vec4 uLP1;
uniform vec4 uLP2;

uniform vec4 uRP0;
uniform vec4 uRP1;
uniform vec4 uRP2;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

// Star SDF in 2D for Nordic & constellation ornaments
float starShape(vec2 p, float r, float points, float sharpness) {
  float a = atan(p.y, p.x);
  float seg = TAU / points;
  float h = mod(a + seg * 0.5, seg) - seg * 0.5;
  float d = length(p) * (1.0 + sharpness * cos(h * points));
  return smoothstep(r, r * 0.65, d);
}

// Evaluate one of the 10 procedural GLSL + C++ texture families on spherical coords
// Returns vec2(albedo 0..1, bumpHeight -1..1)
vec2 evalOrnamentShader(vec3 N, vec4 P0, vec4 P1, vec4 P2, float baubleOffset) {
  float pid      = floor(P0.x + 0.5);
  float freq     = P0.y;
  float freq2    = P0.z;
  float warp     = P0.w;
  float sym      = P1.x;
  float tilt     = P1.y;
  float twist    = P1.z;
  float phase    = P1.w;
  float contrast = P2.x;
  float invert   = P2.y;
  float bandMix  = P2.z;

  // Apply 3D axial tilt to surface normal for natural suspended orientation
  vec3 Nt = N;
  Nt.xy = rot2(tilt) * Nt.xy;
  Nt.yz = rot2(tilt * 0.45) * Nt.yz;

  // Spherical coordinates: u in [0,1] longitude, v in [0,1] latitude
  float lon = atan(Nt.x, Nt.z);
  float lat = asin(clamp(Nt.y, -1.0, 1.0));
  vec2 suv = vec2(lon / TAU + 0.5, lat / PI + 0.5);

  // Sample C++17 multi-channel procedural field (R=fBM, G=VoronoiF1, B=VoronoiEdge, A=Curl)
  vec2 cppUv = fract(vec2(suv.x * 2.0 + baubleOffset * 0.37, suv.y * 1.4 + baubleOffset * 0.21));
  vec4 cpp = texture2D(uCppField, cppUv);
  vec4 cppFine = texture2D(uCppField, fract(cppUv * 2.0 + vec2(0.19, 0.63)));

  float pat = 0.5;
  float bump = 0.0;

  if (pid < 0.5) {
    // 0: VORONOI ICE — sharp faceted Voronoi cells driven by C++ G/B + ice facets
    vec2 wuv = fract(cppUv * 1.35 + (cpp.ra - 0.5) * 0.16 * warp);
    vec4 vCell = texture2D(uCppField, wuv);
    float edge = smoothstep(0.11, 0.24, vCell.b);
    float facet = smoothstep(0.20, 0.78, vCell.g * 0.75 + cppFine.r * 0.35);
    float eqBand = smoothstep(0.06, 0.02, abs(abs(Nt.y) - 0.32));
    pat = mix(0.08, 0.96, edge * (0.38 + 0.62 * facet));
    pat = mix(pat, 0.12, eqBand * 0.75);
    bump = (1.0 - edge) * -0.8 + facet * 0.4;
  } else if (pid < 1.5) {
    // 1: NORDIC KNIT & SNOW — Fair Isle horizontal chevron + 8-point snowflake bands
    float yBand = suv.y * 8.0;
    float bandId = floor(yBand);
    float fy = fract(yBand);
    float xRep = fract(suv.x * sym * 2.0 + phase * 0.15);

    // Classic knitted diamond & chevron stitch
    float chev = abs(abs(xRep - 0.5) * 2.0 - fy);
    float zig = smoothstep(0.24, 0.14, chev);
    // Centered Selbu 8-point star in equatorial band
    vec2 cellP = vec2(fract(suv.x * sym) - 0.5, (suv.y - 0.5) * 3.8);
    float star = starShape(cellP, 0.34, 8.0, 0.58);
    float eqZone = smoothstep(0.24, 0.18, abs(Nt.y));
    float stripe = smoothstep(0.08, 0.03, abs(fy - 0.08)) + smoothstep(0.08, 0.03, abs(fy - 0.92));

    // Subtle knit texture grain from C++ fBM
    float knit = step(0.45, fract(suv.x * 72.0)) * step(0.45, fract(suv.y * 48.0));
    float body = mix(zig, star, eqZone);
    pat = mix(0.95, 0.10, clamp(body + stripe * 0.85, 0.0, 1.0));
    pat += (knit - 0.5) * 0.08 * (0.5 + cpp.r * 0.5);
    bump = body * 0.55;
  } else if (pid < 2.5) {
    // 2: TRUCHET FILIGREE — interlocking double-line curved scrollwork arcs
    vec2 g = vec2(suv.x * sym * 2.0, suv.y * freq * 1.15);
    g += (cpp.ra - 0.5) * 0.22 * warp;
    vec2 id = floor(g);
    vec2 f = fract(g);
    float flip = step(0.5, hash21(id + floor(phase * 10.0) * 0.13));
    if (flip > 0.5) f.x = 1.0 - f.x;
    float d1 = abs(length(f) - 0.5);
    float d2 = abs(length(f - 1.0) - 0.5);
    float d = min(d1, d2);
    float arcMain = smoothstep(0.14, 0.07, d);
    float arcInner = smoothstep(0.045, 0.015, d);
    float dots = smoothstep(0.11, 0.06, length(f - 0.5));
    pat = mix(0.96, 0.08, arcMain);
    pat = mix(pat, 0.92, arcInner * 0.85);
    pat = mix(pat, 0.15, dots * 0.75);
    bump = arcMain * 0.6 - arcInner * 0.4;
  } else if (pid < 3.5) {
    // 3: WARPED PORCELAIN — recursive C++ domain-warped marble & crisp contour veins
    vec2 p = cppUv * (1.2 + freq * 0.08);
    vec4 w1 = texture2D(uCppField, fract(p + vec2(phase * 0.1, 0.0)));
    vec4 w2 = texture2D(uCppField, fract(p * 1.5 + (w1.ra - 0.5) * (0.45 + 0.45 * warp)));
    float field = w2.a * 0.65 + w1.r * 0.35;
    float contour = sin((field * freq2 * 2.4 + Nt.y * 3.0 + phase) * PI);
    float vein = smoothstep(0.32, 0.06, abs(contour));
    float fineVein = smoothstep(0.09, 0.02, abs(sin(field * 26.0 + phase)));
    pat = mix(0.95, 0.38, smoothstep(0.25, 0.75, field));
    pat = mix(pat, 0.06, clamp(vein * 0.85 + fineVein * 0.45, 0.0, 1.0));
    bump = vein * -0.45 + field * 0.25;
  } else if (pid < 4.5) {
    // 4: FLUTED GLASS — deep fluted/helical blown-glass ribs with real normal bump
    float ribs = sym * 2.0 + 4.0;
    float angle = lon * ribs + lat * twist * 5.0 + phase;
    float wave = cos(angle);
    float flute = 0.5 + 0.5 * wave;
    float ridge = pow(flute, 1.6);
    float groove = smoothstep(0.14, 0.02, abs(wave + 0.85));
    float frostBand = smoothstep(0.14, 0.04, abs(Nt.y)) * (0.45 + 0.55 * cpp.b);
    pat = mix(0.16, 0.96, ridge);
    pat = mix(pat, 0.06, groove * 0.8);
    pat = mix(pat, 0.88, frostBand * bandMix * 0.6);
    bump = sin(angle) * 0.95; // Strong real 3D rib normal perturbation!
  } else if (pid < 5.5) {
    // 5: ART DECO SUNBURST — layered 1920s fan scales & stepped sunbursts
    vec2 sc = vec2(suv.x * sym * 1.5, suv.y * (3.5 + freq2 * 0.45));
    float row = floor(sc.y);
    sc.x += mod(row, 2.0) * 0.5;
    vec2 f = fract(sc) - vec2(0.5, 0.0);
    float r = length(f);
    float a = atan(f.y, f.x);
    float rings = smoothstep(0.09, 0.03, abs(fract(r * 4.5) - 0.5));
    float rays = smoothstep(0.22, 0.08, abs(sin(a * 6.0)));
    float archEdge = smoothstep(0.06, 0.02, abs(r - 0.62));
    float insideFan = step(r, 0.64);
    float deco = clamp(rings * 0.75 + rays * 0.45 + archEdge, 0.0, 1.0) * insideFan;
    pat = mix(0.95, 0.08, deco);
    pat = mix(pat, 0.72, (1.0 - insideFan) * (0.6 + 0.4 * cpp.r));
    bump = archEdge * 0.7 + rings * 0.25;
  } else if (pid < 6.5) {
    // 6: CONSTELLATION — bold starry night rosettes & orbital rings
    vec2 g = vec2(suv.x * sym * 1.4, suv.y * (4.0 + freq2 * 0.35));
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    float rnd = hash21(id + phase);
    vec2 jitter = (vec2(hash21(id + 3.1), hash21(id + 7.7)) - 0.5) * 0.34;
    float st5 = starShape(f - jitter, 0.20 + 0.14 * rnd, rnd > 0.45 ? 8.0 : 5.0, 0.62);
    float orb = smoothstep(0.035, 0.012, abs(sin((lat * 3.0 + lon * 0.5 + phase) * 2.5)));
    float dust = smoothstep(0.68, 0.85, cppFine.r);
    // Dark velvet bauble with bright crisp white stars (high contrast e-paper!)
    pat = 0.16 + 0.12 * cpp.r;
    pat = mix(pat, 0.98, clamp(st5 + orb * 0.65 + dust * 0.45, 0.0, 1.0));
    bump = st5 * 0.65 + orb * 0.3;
  } else if (pid < 7.5) {
    // 7: PEPPERMINT SPIRAL — crisp twisted candy-cane ribbons + fine pinstripe inlays
    float arms = floor(clamp(sym * 0.85, 4.0, 10.0));
    float helix = lon * arms + lat * (4.5 + abs(twist) * 3.0) + phase + (cpp.r - 0.5) * 0.25 * warp;
    float s = sin(helix);
    float mainRibbon = smoothstep(-0.08, 0.08, s);
    float pinStripe = smoothstep(0.09, 0.03, abs(abs(s) - 0.62));
    float seam = smoothstep(0.06, 0.01, abs(s));
    pat = mix(0.10, 0.96, mainRibbon);
    pat = mix(pat, 1.0 - mainRibbon, pinStripe * 0.88);
    pat = mix(pat, 0.05, seam * 0.55);
    bump = cos(helix) * 0.35;
  } else if (pid < 8.5) {
    // 8: BRAIDED RIBBONS — intertwined sinusoidal Nordic/Celtic ribbons
    float yCoord = Nt.y * 5.2 + (cpp.r - 0.5) * 0.35 * warp;
    float wA = sin(lon * sym + phase) * 0.55;
    float wB = sin(lon * sym + phase + PI) * 0.55;
    float dA = abs(fract(yCoord + wA * 0.42 + 0.5) - 0.5);
    float dB = abs(fract(yCoord + wB * 0.42 + 0.5) - 0.5);
    float bandA = smoothstep(0.18, 0.11, dA);
    float edgeA = smoothstep(0.05, 0.01, abs(dA - 0.14));
    float bandB = smoothstep(0.18, 0.11, dB);
    float edgeB = smoothstep(0.05, 0.01, abs(dB - 0.14));
    pat = 0.94 - 0.14 * cpp.g;
    pat = mix(pat, 0.34, bandB * 0.85);
    pat = mix(pat, 0.06, edgeB);
    pat = mix(pat, 0.78, bandA * 0.92);
    pat = mix(pat, 0.05, edgeA);
    bump = (bandA - bandB) * 0.5;
  } else {
    // 9: CRYSTAL KALEIDOSCOPE — front-facing N-fold mirrored snowflake mandala
    vec2 p = Nt.xy;
    float r = length(p);
    float a = atan(p.y, p.x);
    float seg = TAU / sym;
    a = abs(mod(a + seg * 0.5, seg) - seg * 0.5);
    vec2 kp = vec2(cos(a), sin(a)) * r;
    vec2 kUv = fract(kp * (1.4 + freq * 0.07) + vec2(phase * 0.12, baubleOffset * 0.3));
    vec4 kTex = texture2D(uCppField, kUv);
    float rings = smoothstep(0.22, 0.06, abs(sin((r * freq + kTex.r * warp) * PI)));
    float spokes = smoothstep(0.12, 0.03, abs(kp.y) / max(0.12, r));
    float crystal = smoothstep(0.14, 0.28, kTex.b);
    pat = mix(0.96, 0.10, clamp(rings * 0.75 + spokes * 0.70, 0.0, 1.0));
    pat = mix(pat, 0.45, (1.0 - crystal) * 0.45);
    bump = rings * 0.45 + spokes * 0.45;
  }

  // Optional tone inversion for even wider visual variety (kept balanced for e-paper!)
  if (invert > 0.5 && pid != 6.0) {
    pat = 1.0 - pat * 0.90;
  }

  // Push editorial e-paper micro-contrast
  pat = clamp((pat - 0.5) * contrast + 0.5, 0.04, 0.98);
  return vec2(pat, bump);
}

// Shade a single 3D sphere at pixel pos p; returns vec2(luminance, alphaMask)
vec2 renderBauble(vec2 px, vec3 sph, vec4 P0, vec4 P1, vec4 P2, float baubleOffset) {
  vec2 d = (px - sph.xy) / sph.z;
  float r2 = dot(d, d);
  float distPx = length(px - sph.xy);

  // Crisp 2.6px ink silhouette ring around the sphere
  float outlineHalf = 2.6;
  if (distPx > sph.z + outlineHalf) {
    return vec2(1.0, 0.0);
  }
  if (distPx >= sph.z - 0.4) {
    float edgeAlpha = smoothstep(sph.z + outlineHalf, sph.z + 0.5, distPx);
    return vec2(0.03, edgeAlpha);
  }

  float z = sqrt(max(0.0, 1.0 - r2));
  vec3 N = normalize(vec3(d.x, -d.y, z)); // screen Y down -> flip Y to up

  vec2 mat = evalOrnamentShader(N, P0, P1, P2, baubleOffset);
  float albedo = mat.x;
  float bump = mat.y;

  // Perturb normal subtly from procedural bump height for tangible relief
  vec3 Nb = normalize(N + vec3(bump * 0.22 * (1.0 - r2 * 0.4), bump * 0.14, 0.0));

  // Studio directional lighting calibrated for 4-level grayscale e-paper
  vec3 L = normalize(vec3(-0.52 + uLightAngle * 0.35, 0.64, 0.68));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);

  float diff = clamp(dot(Nb, L), 0.0, 1.0);
  float wrapDiff = clamp((dot(Nb, L) + 0.42) / 1.42, 0.0, 1.0);
  float spec = pow(clamp(dot(Nb, H), 0.0, 1.0), 34.0) * P2.w;
  float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);

  // Subtle curved studio window reflection near upper-left of glass sphere
  vec2 glintPos = d - vec2(-0.36, -0.34);
  float glint = smoothstep(0.24, 0.06, length(glintPos * vec2(1.35, 0.85))) * 0.52 * P2.w;

  // Soft crown ambient occlusion directly at top pole (x=0, y=-1 in screen space)
  float crownAo = 1.0 - 0.32 * smoothstep(0.32, 0.0, length(d - vec2(0.0, -0.96)));

  // Combine diffuse shading + glossy specular + crisp Fresnel rim
  float shade = (0.34 + 0.74 * wrapDiff) * crownAo;
  float lum = albedo * shade;
  lum = mix(lum, 1.0, clamp(spec * 0.82 + glint, 0.0, 0.88));
  // Subtle crisp dark core shadow on lower-right crescent + bright rim bounce
  float rim = fresnel * smoothstep(-0.2, 0.6, -dot(N, L));
  lum += rim * 0.26;

  // Crisp inner ink rim right inside silhouette
  float innerRim = smoothstep(0.93, 0.995, sqrt(r2));
  lum = mix(lum, 0.05, innerRim * 0.75);

  return vec2(clamp(lum, 0.02, 0.99), 1.0);
}

void main() {
  // Pixel coordinates with origin at top-left (matches SVG overlay 1:1!)
  vec2 px = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);

  // Clean paper-white background (low ink coverage -> anti-burn-in safe!)
  float bg = 0.985;

  // Subtle diagonal fine architectural background watermark texture (very light)
  float diag = sin((px.x + px.y) * 0.14);
  bg -= smoothstep(0.86, 0.98, diag) * 0.03;

  // Gentle procedural snow dots in background (outside baubles)
  vec2 snowCell = floor(px / 28.0);
  vec2 snowF = fract(px / 28.0) - 0.5;
  float sRnd = hash21(snowCell + uLightAngle * 19.0);
  if (sRnd > (1.0 - uSnowDensity * 0.26) && px.y > 54.0 && px.y < 430.0) {
    vec2 j = (vec2(hash21(snowCell + 4.2), hash21(snowCell + 9.1)) - 0.5) * 0.55;
    float rDot = 0.05 + 0.07 * fract(sRnd * 13.7);
    float dotMask = smoothstep(rDot, rDot * 0.4, length(snowF - j));
    bg = mix(bg, 0.45, dotMask * 0.75);
  }

  // Soft grounded floor contact shadows beneath both baubles (subtle e-ink gray)
  vec2 shL = (px - vec2(uSphereL.x + 8.0, uSphereL.y + uSphereL.z + 24.0)) / vec2(uSphereL.z * 0.76, 13.0);
  vec2 shR = (px - vec2(uSphereR.x + 8.0, uSphereR.y + uSphereR.z + 30.0)) / vec2(uSphereR.z * 0.72, 12.0);
  float shadowMask = max(
    smoothstep(1.0, 0.15, length(shL)) * 0.28,
    smoothstep(1.0, 0.15, length(shR)) * 0.24
  );
  bg -= shadowMask;

  // Render Right Bauble first, then Left Hero Bauble on top
  vec2 rRes = renderBauble(px, uSphereR, uRP0, uRP1, uRP2, 1.0);
  float lum = mix(bg, rRes.x, rRes.y);

  vec2 lRes = renderBauble(px, uSphereL, uLP0, uLP1, uLP2, 0.0);
  lum = mix(lum, lRes.x, lRes.y);

  gl_FragColor = vec4(vec3(lum), 1.0);
}
`;

function compileShader(gl, type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`GLSL compile error: ${info}`);
  }
  return sh;
}

function decodeBase64ToUint8(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

window.renderGenerativeBaublesGL = function renderGenerativeBaublesGL(canvas, cppData, spheres) {
  const gl =
    canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: true }) ||
    canvas.getContext('experimental-webgl', { preserveDrawingBuffer: true, antialias: true });
  if (!gl) {
    throw new Error('WebGL context unavailable');
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`GLSL link error: ${gl.getProgramInfoLog(prog)}`);
  }
  gl.useProgram(prog);

  // Fullscreen quad
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const locPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(locPos);
  gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);

  // Upload native C++17 procedural 128x128x4 RGBA field texture!
  const texSize = Number(cppData.texSize || 128);
  const rgbaBytes = decodeBase64ToUint8(cppData.fieldRgbaBase64);
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, texSize, texSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgbaBytes);

  const u = (name) => gl.getUniformLocation(prog, name);
  gl.uniform1i(u('uCppField'), 0);
  gl.uniform2f(u('uRes'), canvas.width, canvas.height);
  gl.uniform1f(u('uLightAngle'), Number(cppData.lightAngle || 0));
  gl.uniform1f(u('uSnowDensity'), Number(cppData.snowDensity || 0.55));

  gl.uniform3f(u('uSphereL'), spheres.left.cx, spheres.left.cy, spheres.left.r);
  gl.uniform3f(u('uSphereR'), spheres.right.cx, spheres.right.cy, spheres.right.r);

  const bindDna = (prefix, d) => {
    gl.uniform4f(u(`${prefix}P0`), d.patternId, d.freq, d.freq2, d.warp);
    gl.uniform4f(u(`${prefix}P1`), d.symmetry, d.tilt, d.twist, d.phase);
    gl.uniform4f(u(`${prefix}P2`), d.contrast, d.invert, d.bandMix, d.gloss);
  };
  bindDna('uL', cppData.left);
  bindDna('uR', cppData.right);

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(1, 1, 1, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.finish();
};
