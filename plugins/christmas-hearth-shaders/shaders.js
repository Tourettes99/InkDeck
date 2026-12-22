// ============================================================================
// InkDeck Photorealistic Polished-Stone Hearth — WebGL / GLSL Shader Engine
// Features:
//   - Recessed 3D perspective firebox (splayed inner stone jambs, glowing curved
//     arch soffit, smoked firebrick backwall, perspective ash & ember floor)
//   - Irregular dressed & mirror-polished veined granite/marble stonework
//   - Real 4-source dynamic flame specular reflections across every polished stone
//   - Mirror-polished perspective granite hearth bench reflecting inverted flames
//   - 3D cylindrical split firewood logs with glowing ember cracks & end-grain
//   - Forged cast-iron andirons with glossy rim-lit spherical finials
//   - Multi-layer curl-warped volumetric roaring fire, wispy smoke & spark trails
//   - Classical stepped carved mantelpiece & warm atmospheric candle halos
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

// Flame & stone physics DNA from C++17 (256x256 field):
// uFlame0 = (height, lean, turbulence, phase)
// uFlame1 = (stonePolish, stoneSeed, sparkDensity, logShift)
uniform vec4 uFlame0;
uniform vec4 uFlame1;
uniform vec2 uTongue0;
uniform vec2 uTongue1;
uniform vec2 uTongue2;
uniform vec2 uTongue3;

// Stocking positions for casting realistic soft shadows onto the stone chimney!
uniform float uSockX[5];
uniform float uSockDrop[5];
uniform int uSockCount;

const float PI = 3.14159265359;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// Signed distance to the arched front opening of the firebox
// Opening: x in [224, 576] (width 352), springline y = 290, crown y = 194, floor y = 420
float sdArchOpening(vec2 px, float shrinkX, float shrinkY, float offsetY) {
  vec2 c = vec2(400.0, 290.0 + offsetY);
  float halfW = 176.0 - shrinkX;
  float archRx = 176.0 - shrinkX;
  float archRy = 96.0 - shrinkY;

  if (px.y <= c.y) {
    vec2 q = (px - c) / vec2(archRx, archRy);
    return (length(q) - 1.0) * min(archRx, archRy);
  }
  float dx = abs(px.x - c.x) - halfW;
  float dy = px.y - 420.0;
  vec2 d = vec2(max(dx, 0.0), max(dy, 0.0));
  return length(d) + min(max(dx, dy), 0.0);
}

// Signed distance to a 2D oriented capsule/log segment
vec2 sdLogSegment(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  vec2 diff = pa - ba * h;
  float dist = length(diff) - r;
  // Return (signedDist, normalized transverse coordinate -1..1 for 3D cylinder shading)
  vec2 perp = normalize(vec2(-ba.y, ba.x));
  float across = clamp(dot(diff, perp) / max(1.0, r), -1.0, 1.0);
  return vec2(dist, across);
}

// Evaluate realistic volumetric 4-tongue curl-warped roaring fire!
// Returns vec3(flameLuma 0..1.5, emberBedHeat 0..1, smokeWisp 0..1)
vec3 evalPhotorealFire(vec2 px) {
  float fHeight = uFlame0.x;
  float fLean   = uFlame0.y;
  float fTurb   = uFlame0.z;
  float fPhase  = uFlame0.w;

  // Firebox normalized space: fx in [-1, 1], fy = 0 at log cradle (y=394) up to 1 at arch (y=204)
  float fx = (px.x - 400.0) / 140.0;
  float fy = (394.0 - px.y) / 190.0;

  if (fy < -0.22 || fy > 1.25 || abs(fx) > 1.35) {
    return vec3(0.0);
  }

  // Dual-scale C++17 256x256 curl & turbulent flame sampling
  vec2 uv1 = fract(vec2(fx * 0.58 + 0.5 + fPhase * 0.09, fy * 0.78 - fPhase * 0.14));
  vec2 uv2 = fract(vec2(fx * 1.45 - fPhase * 0.06, fy * 1.75 + 0.27));
  vec2 uv3 = fract(vec2(fx * 2.80 + 0.17, fy * 3.10 - fPhase * 0.21));
  vec4 c1 = texture2D(uCppField, uv1);
  vec4 c2 = texture2D(uCppField, uv2);
  vec4 c3 = texture2D(uCppField, uv3);

  float rise = clamp(fy, 0.0, 1.2);
  float curlX = ((c1.a - 0.5) * 0.32 + (c2.r - 0.5) * 0.14) * fTurb * smoothstep(0.0, 0.65, rise);
  float curlY = ((c2.a - 0.5) * 0.18 + (c3.r - 0.5) * 0.08) * fTurb;
  float leanX = fLean * rise * rise * 0.52;

  float flameDensity = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 tg = (i == 0) ? uTongue0 : (i == 1 ? uTongue1 : (i == 2 ? uTongue2 : uTongue3));
    float tx = tg.x;
    float th = tg.y * fHeight;
    float sway = sin(rise * 8.5 + fPhase + float(i) * 1.85) * 0.075 * smoothstep(0.08, 0.85, rise);
    float dx = fx - tx - leanX - sway - curlX * (0.8 + 0.22 * float(i));
    float yN = (fy + curlY * 0.35) / max(0.25, th);

    // Sculpted teardrop flame profile with crisp curling forks near tip
    float baseW = (i == 1 || i == 2) ? 0.23 : 0.18;
    float width = mix(baseW, 0.018, pow(clamp(yN, 0.0, 1.0), 0.78));
    width *= (0.76 + 0.44 * c2.r);

    float profileX = exp(-(dx * dx) / max(0.0014, width * width));
    float profileY = smoothstep(-0.06, 0.10, yN) * smoothstep(1.06, 0.14, yN);

    // Authentic turbulent carving -> creates real hollow dark flame eddies & licking forks!
    float carve = 0.58 + 0.68 * c1.r - 0.28 * (1.0 - c3.a) * smoothstep(0.32, 0.92, yN);
    flameDensity += profileX * profileY * max(0.0, carve) * ((i == 1 || i == 2) ? 1.15 : 0.88);
  }

  // Detached curling flame licks & wispy ribbons near the upper tips
  float licks = smoothstep(0.46, 0.88, c1.r * 0.5 + c2.a * 0.55) *
                smoothstep(0.75, 0.10, abs(fx - leanX * 0.6)) *
                smoothstep(0.18, 0.42, fy) * smoothstep(1.08, 0.42, fy);
  flameDensity += licks * 0.52;

  // Radiant incandescent ember bed directly beneath logs
  float emberBed = smoothstep(0.18, -0.06, fy) *
                   smoothstep(0.92, 0.22, abs(fx)) *
                   (0.55 + 0.45 * c2.b);

  // Subtle translucent smoke wisps drifting up into the dark arched flue above the flames
  float smoke = smoothstep(0.35, 0.85, c1.a * 0.6 + c2.r * 0.4) *
                smoothstep(0.45, 0.92, fy) * smoothstep(1.15, 0.72, fy) *
                smoothstep(0.85, 0.10, abs(fx - leanX * 0.9));

  return vec3(clamp(flameDensity, 0.0, 1.6), clamp(emberBed, 0.0, 1.0), clamp(smoke, 0.0, 1.0));
}

// Compute realistic 4-emitter flame illumination & glossy specular reflections on polished stone!
// Returns vec2(diffuseFireGlow, mirrorSpecularReflection)
vec2 evalStoneFireLight(vec2 px, vec3 Nstone, float gloss, float zSurface) {
  float fHeight = uFlame0.x;
  float fLean   = uFlame0.y;
  float fPhase  = uFlame0.w;
  float polish  = uFlame1.x;

  vec3 V = vec3(0.0, 0.0, 1.0);
  // Subtle undulating reflection caustic from C++ curl field
  vec2 refUv = fract(px / 145.0 + vec2(fPhase * 0.06, -fPhase * 0.05));
  vec4 refNoise = texture2D(uCppField, refUv);

  float diffAcc = 0.0;
  float specAcc = 0.0;

  for (int i = 0; i < 4; i++) {
    vec2 tg = (i == 0) ? uTongue0 : (i == 1 ? uTongue1 : (i == 2 ? uTongue2 : uTongue3));
    float lx = 400.0 + (tg.x + fLean * 0.22) * 138.0;
    float ly = 388.0 - tg.y * fHeight * 115.0;
    vec3 Lpos = vec3(lx, ly, 62.0);
    vec3 P    = vec3(px.x, px.y, zSurface);

    vec3 Lvec = Lpos - P;
    float dist = length(Lvec);
    vec3 L = Lvec / max(1.0, dist);

    // Physical inverse-square falloff -> dramatic cozy chiaroscuro glow!
    float atten = 1.0 / (1.0 + (dist * dist) / 26000.0);
    float ndotl = clamp(dot(Nstone, L), 0.0, 1.0);

    vec3 H = normalize(L + V);
    float ndoth = clamp(dot(Nstone, H), 0.0, 1.0);
    // Sharp primary mirror-polish specular + broader glossy sheen
    float specSharp = pow(ndoth, mix(26.0, 64.0, gloss));
    float specBroad = pow(ndoth, mix(7.0, 16.0, gloss)) * 0.42;
    float caustic = 0.72 + 0.56 * refNoise.a;

    float w = ((i == 1 || i == 2) ? 0.95 : 0.72) * tg.y;
    diffAcc += ndotl * atten * w;
    specAcc += (specSharp * 1.65 + specBroad) * atten * w * polish * caustic;
  }

  return vec2(clamp(diffAcc, 0.0, 1.4), clamp(specAcc, 0.0, 1.65));
}

// Photorealistic hand-dressed, veined, mirror-polished natural stone shader!
float shadePolishedStone(vec2 px, vec2 cellId, vec2 localUv, float mortarDist,
                         vec2 macroSlope, float zSurface, float extraProxBoost) {
  float sSeed = uFlame1.y;
  float r1 = hash21(cellId + sSeed * 0.37);
  float r2 = hash21(cellId + sSeed * 1.13 + 7.1);
  float r3 = hash21(cellId + sSeed * 2.09 + 19.3);

  // Sample high-res 256x256 C++17 marble veining & granite grain
  vec2 texUv = fract(px / 135.0 + vec2(r1 * 0.83, r2 * 0.67));
  vec4 cpp = texture2D(uCppField, texUv);
  vec4 cppFine = texture2D(uCppField, fract(px / 54.0 + vec2(r2 * 0.5, r3 * 0.5)));

  // Organic slightly hand-chiseled mortar joint (never robotic razor-straight computer grid!)
  float handChisel = (cppFine.g - 0.5) * 0.022;
  float mDist = mortarDist + handChisel;
  float mortarMask = smoothstep(0.024, 0.062, mDist);
  if (mortarMask < 0.02) {
    // Recessed dark lime mortar catching a tiny edge of ambient firelight
    float fireClose = clamp(1.0 - max(0.0, sdArchOpening(px, 0.0, 0.0, 0.0)) / 140.0, 0.0, 1.0);
    return 0.05 + fireClose * 0.07;
  }

  // Smooth rounded polished stone bevel along all 4 edges -> catches dazzling glossy firelight!
  vec2 edgeOff = (localUv - 0.5) * 2.0; // -1..1
  vec2 bevelXY = sign(edgeOff) * smoothstep(0.62, 0.98, abs(edgeOff)) * 0.78;

  // Unique 3D polished stone facet tilt + mineral crystal micro-normal
  vec2 tilt = (vec2(r1, r2) - 0.5) * 0.38 + macroSlope;
  vec2 microN = (vec2(cpp.g, cppFine.b) - 0.5) * 0.14;
  vec3 N = normalize(vec3(tilt.x + bevelXY.x + microN.x,
                          -(tilt.y + bevelXY.y + microN.y),
                          1.0));

  // Rich natural dark slate / polished alpine granite / veined marble albedo
  float baseTone = mix(0.20, 0.46, r3);
  // Crisp natural quartz/calcite marble veins from C++ ridged noise
  float veinBright = smoothstep(0.64, 0.92, cpp.b) * 0.24;
  float fineSpeckle = (cppFine.g - 0.5) * 0.14;
  float albedo = clamp(baseTone + veinBright + fineSpeckle, 0.12, 0.64);

  // Subtle ambient overhead candlelight from the mantel candles above!
  vec3 Lcandle = normalize(vec3(0.0, 0.85, 0.52));
  float candleTop = smoothstep(190.0, 64.0, px.y) * 0.24;
  float ambient = 0.22 + 0.24 * clamp(dot(N, Lcandle), 0.0, 1.0) + candleTop;

  // REAL glossy specular flame reflections!
  float stoneGloss = 0.65 + 0.35 * r2;
  vec2 flLight = evalStoneFireLight(px, N, stoneGloss, zSurface);

  // Sharp Fresnel rim sheen & chamfer bevel glint facing the fire!
  float fireProx = clamp(1.0 - max(0.0, sdArchOpening(px, 0.0, 0.0, 0.0)) / 220.0, 0.0, 1.0);
  float chamferGlint = smoothstep(0.05, 0.12, mDist) * smoothstep(0.24, 0.10, mDist);

  float lum = albedo * (ambient + flLight.x * (1.25 + extraProxBoost));
  // Polished mirror-like fire reflections gliding over the stone surface!
  lum += flLight.y * (0.95 + 0.55 * fireProx + extraProxBoost * 0.4);
  lum += chamferGlint * (fireProx * 0.42 + extraProxBoost * 0.25) * (0.65 + 0.35 * cpp.a);
  // Polished vein glint
  lum += veinBright * flLight.y * 0.55;

  // Recessed shadow lip directly beside mortar seam
  lum *= mix(0.28, 1.0, smoothstep(0.03, 0.085, mDist));

  // Subtle soft upward cast shadows of the 5 hanging stockings onto the chimney stone!
  if (px.y > 62.0 && px.y < 192.0) {
    float sockShadow = 0.0;
    for (int s = 0; s < 5; s++) {
      if (s >= uSockCount) break;
      // Fire is below at (400, 340) -> stocking casts shadow slightly UP and OUTWARD onto stone!
      float scx = uSockX[s];
      float syTop = 64.0 + uSockDrop[s];
      vec2 awayDir = normalize(vec2(scx - 400.0, (syTop + 55.0) - 340.0));
      vec2 shPos = px - vec2(scx, syTop + 56.0) - awayDir * 9.0;
      float dSh = length(shPos / vec2(34.0, 56.0));
      sockShadow = max(sockShadow, smoothstep(1.05, 0.35, dSh) * 0.48);
    }
    lum *= (1.0 - sockShadow);
  }

  return mix(0.06, clamp(lum, 0.04, 0.99), mortarMask);
}

void main() {
  // Top-left pixel coordinates (800x480)
  vec2 px = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);

  // =========================================================================
  // 1. ATMOSPHERIC ROOM WALL (soft warm light, candle glow halos, wainscoting)
  // =========================================================================
  float wallLum = 0.90;
  // Subtle plaster grain from C++ texture
  vec4 wallTex = texture2D(uCppField, fract(px / 210.0));
  wallLum += (wallTex.g - 0.5) * 0.05;

  // Soft dramatic vignette toward far corners + bright radiant halos around mantel candles!
  float vig = smoothstep(520.0, 220.0, length((px - vec2(400.0, 260.0)) * vec2(0.85, 1.0)));
  wallLum *= (0.76 + 0.24 * vig);

  // Warm soft halos behind the 4 mantel pillar candles (x = 58, 92, 708, 742, y = 16..24)
  float cHalo = 0.0;
  cHalo += exp(-length(px - vec2(58.0, 14.0)) / 52.0) * 0.38;
  cHalo += exp(-length(px - vec2(88.0, 22.0)) / 42.0) * 0.28;
  cHalo += exp(-length(px - vec2(712.0, 22.0)) / 42.0) * 0.28;
  cHalo += exp(-length(px - vec2(742.0, 14.0)) / 52.0) * 0.38;
  // Soft warm ambient bounce from the fire on the left/right side walls
  float fireBounce = exp(-length((px - vec2(400.0, 340.0)) / vec2(430.0, 220.0))) * 0.20;
  wallLum = clamp(wallLum + cHalo + fireBounce, 0.12, 0.99);

  // Subtle recessed architectural wall paneling on left/right of chimney
  if (px.y > 68.0 && px.y < 420.0 && (px.x < 52.0 || px.x > 748.0)) {
    float mould = smoothstep(2.0, 0.5, abs(px.x - 24.0)) + smoothstep(2.0, 0.5, abs(px.x - 776.0));
    wallLum -= mould * 0.18;
  }

  // Dark hardwood floor strip below the raised hearth slab (y = 460..480)
  if (px.y > 460.0) {
    float floorShadow = smoothstep(460.0, 474.0, px.y);
    float plank = smoothstep(1.5, 0.4, abs(mod(px.x, 96.0) - 48.0)) * 0.15;
    float flLum = mix(0.18, 0.42, floorShadow) - plank;
    // Soft fire reflection spill on the wood floor directly in front of the hearth
    float spill = exp(-abs(px.x - 400.0) / 185.0) * 0.26 * uFlame1.x;
    gl_FragColor = vec4(vec3(clamp(flLum + spill, 0.05, 0.92)), 1.0);
    return;
  }

  // =========================================================================
  // 2. CLASSICAL CARVED STONE / HEAVY OAK MANTELPIECE (y = 42..68, x = 22..778)
  // =========================================================================
  if (px.x >= 22.0 && px.x <= 778.0 && px.y >= 42.0 && px.y <= 68.0) {
    // Stepped classical cornice silhouette (wider at top y=42..51, stepped inward at y=51..68)
    float stepInset = (px.y > 53.0) ? 14.0 : ((px.y > 49.0) ? 6.0 : 0.0);
    if (px.x >= 22.0 + stepInset && px.x <= 778.0 - stepInset) {
      float tY = (px.y - 42.0) / 26.0;
      vec4 mTex = texture2D(uCppField, fract(vec2(px.x / 220.0, px.y / 38.0)));
      // Sculpted ogee molding normal lighting: bright top shelf lip, dark cove shadow, warm firelit underside!
      float mLum = 0.50;
      if (px.y < 45.5)      mLum = 0.88 + cHalo * 0.25; // top lit ledge
      else if (px.y < 49.5) mLum = 0.62;
      else if (px.y < 54.0) mLum = 0.22; // recessed cornice cove shadow
      else if (px.y < 59.0) mLum = 0.46 + (mTex.g - 0.5) * 0.12;
      else                  mLum = mix(0.32, 0.14, (px.y - 59.0) / 9.0); // underside lit slightly by fire

      // Subtle firelight under-glow right at center bottom of mantel beam!
      float underFire = smoothstep(54.0, 68.0, px.y) * exp(-abs(px.x - 400.0) / 210.0) * 0.34;
      mLum += underFire + (mTex.g - 0.5) * 0.08;

      // Crisp dark carved edge lines
      if (px.y < 43.2 || px.y > 66.8 || px.x < 23.8 + stepInset || px.x > 776.2 - stepInset) {
        mLum = 0.06;
      }
      gl_FragColor = vec4(vec3(clamp(mLum, 0.04, 0.98)), 1.0);
      return;
    }
  }

  // =========================================================================
  // 3. MIRROR-POLISHED GRANITE HEARTH SLAB (y = 420..460, x = 28..772)
  //    True perspective inverted mirror reflection of the roaring flames!
  // =========================================================================
  if (px.x >= 28.0 && px.x <= 772.0 && px.y >= 420.0 && px.y <= 460.0) {
    float slabCount = 5.0;
    float sx = (px.x - 28.0) / ((772.0 - 28.0) / slabCount);
    float slabId = floor(sx);
    float fx = fract(sx);
    float seamX = min(fx, 1.0 - fx);

    if (px.y < 421.8 || px.y > 458.5 || px.x < 30.0 || px.x > 770.0) {
      gl_FragColor = vec4(vec3(0.05), 1.0);
      return;
    }

    vec4 gran = texture2D(uCppField, fract(vec2(px.x / 130.0, px.y / 60.0)));
    float lum = 0.22;

    if (px.y > 444.0) {
      // Thick polished vertical bullnose front face of the granite hearth bench
      float fY = (px.y - 444.0) / 16.0;
      float bevelTop = smoothstep(447.5, 444.0, px.y) * 0.42;
      float baseFace = mix(0.32, 0.14, fY) + (gran.g - 0.5) * 0.12 + smoothstep(0.65, 0.92, gran.b) * 0.14;
      float centerGlow = exp(-abs(px.x - 400.0) / 210.0) * 0.24 * uFlame1.x;
      lum = baseFace + bevelTop + centerGlow;
      if (seamX < 0.012) lum = 0.05;
    } else {
      // HORIZONTAL MIRROR-POLISHED GRANITE TOP reflecting the live randomized flames!
      float depthT = (px.y - 420.0) / 24.0; // 0 at firebox edge -> 1 at front bullnose
      float basePol = 0.16 + 0.09 * hash21(vec2(slabId, 4.3)) + (gran.g - 0.5) * 0.08 + smoothstep(0.68, 0.94, gran.b) * 0.12;

      // True perspective-foreshortened reflection coordinate looking back into the firebox!
      float reflX = 400.0 + (px.x - 400.0) * mix(1.0, 0.80, depthT) + (gran.a - 0.5) * 18.0;
      float reflY = 414.0 - depthT * 175.0 + (gran.g - 0.5) * 12.0;
      vec3 refFire = evalPhotorealFire(vec2(reflX, reflY));

      // Fresnel grazing reflection strength + crisp horizontal glossy shimmer streaks
      float grazing = mix(0.95, 0.55, depthT);
      float xMask = smoothstep(260.0, 30.0, abs(px.x - 400.0));
      float reflection = (refFire.x * 0.92 + refFire.y * 0.65) * xMask * grazing * uFlame1.x;

      // Secondary wide warm glow reflection from the arched opening
      float archGlow = exp(-abs(px.x - 400.0) / 175.0) * (1.0 - depthT * 0.65) * 0.30;
      // Crisp bright bevel edge highlight right along the front bullnose lip (y = 441..444)
      float frontSpec = smoothstep(440.0, 443.8, px.y) * (0.20 + 0.45 * xMask);

      lum = basePol + archGlow + reflection * 0.95 + frontSpec;
      if (seamX < 0.012) lum = 0.05;
    }

    gl_FragColor = vec4(vec3(clamp(lum, 0.04, 0.99)), 1.0);
    return;
  }

  // =========================================================================
  // 4. MASSIVE POLISHED STONE FIREPLACE SURROUND & RECESSED 3D FIREBOX
  //    (x = 52..748, y = 68..420)
  // =========================================================================
  if (px.x >= 52.0 && px.x <= 748.0 && px.y >= 68.0 && px.y <= 420.0) {
    float fbDist = sdArchOpening(px, 0.0, 0.0, 0.0);

    // -----------------------------------------------------------------------
    // 4A. INSIDE THE RECESSED 3D FIREBOX CHAMBER (fbDist < 0)
    // -----------------------------------------------------------------------
    if (fbDist < 0.0) {
      // Inner recessed perspective boundary (back wall sits 40px narrower on each side & 22px lower at arch!)
      float backDist = sdArchOpening(px, 40.0, 18.0, 16.0);
      float lum = 0.06;

      // Evaluate fire once for interior lighting + volumetric flames
      vec3 fire = evalPhotorealFire(px);

      if (px.y > 390.0 && backDist >= 0.0) {
        // PERSPECTIVE HEARTH FLOOR INSIDE FIREBOX (glowing ash, hot embers & reflected firelight!)
        float tF = (px.y - 390.0) / 30.0;
        vec4 ashTex = texture2D(uCppField, fract(vec2(px.x / 95.0, px.y / 32.0)));
        float emberGlow = smoothstep(145.0, 20.0, abs(px.x - 400.0)) * (1.0 - tF * 0.55);
        float hotCoals = smoothstep(0.45, 0.85, ashTex.b) * emberGlow;
        lum = 0.14 + ashTex.g * 0.14 + emberGlow * 0.52 + hotCoals * 0.48;
      } else if (backDist >= 0.0) {
        // 3D RECESSED SPLAYED INNER STONE JAMBS & GLOWING ARCH SOFFIT UNDERSIDE!
        // Because these surfaces face directly into the flames at an acute angle,
        // they reflect dazzling bright firelight & glossy specular streaks!
        float depthFrac = clamp(-fbDist / 38.0, 0.0, 1.0); // 0 at outer arch rim -> 1 at backwall corner
        if (px.y < 292.0) {
          // Curved arched stone soffit (underside of the arch keystones glowing from fire below!)
          vec2 rel = (px - vec2(400.0, 290.0)) / vec2(176.0, 96.0);
          float ang = atan(-rel.y, rel.x);
          float seg = (ang / PI) * 11.0;
          vec2 soffUv = vec2(fract(seg), depthFrac);
          float mortar = min(min(soffUv.x, 1.0 - soffUv.x), min(soffUv.y, 1.0 - soffUv.y));
          // Normal points DOWN & INWARD directly toward the flames -> intense polished reflection!
          vec2 inDir = normalize(vec2(400.0 - px.x, 350.0 - px.y));
          lum = shadePolishedStone(px, vec2(floor(seg) + 90.0, 33.0), soffUv, mortar, inDir * 0.72, -depthFrac * 35.0, 0.45);
          // Smooth darkening deeper into the chimney throat
          lum *= mix(1.05, 0.42, depthFrac);
        } else {
          // Left & right splayed inner stone side walls receding toward back firebrick!
          float courseH = 26.0;
          float rIdx = floor((px.y - 290.0) / courseH);
          float uS = depthFrac;
          float vS = fract((px.y - 290.0) / courseH);
          float mortar = min(min(uS, 1.0 - uS), min(vS, 1.0 - vS));
          float sideSign = (px.x < 400.0) ? 1.0 : -1.0;
          // Angled inward directly at the roaring fire -> vivid polished fire reflections!
          lum = shadePolishedStone(px, vec2(sideSign * 19.0, rIdx + 40.0), vec2(uS, vS), mortar,
                                   vec2(sideSign * 0.85, 0.08), -depthFrac * 42.0, 0.55);
          lum *= mix(1.0, 0.52, depthFrac * 0.75);
        }
      } else {
        // SMOKED FIREBRICK BACK WALL (subtle dark soot bricks glowing warmly behind the fire!)
        float bx = (px.x - 260.0) / 30.0;
        float by = (px.y - 210.0) / 14.5;
        bx += mod(floor(by), 2.0) * 0.5;
        vec2 bf = fract(vec2(bx, by));
        float bMort = smoothstep(0.05, 0.12, min(min(bf.x, 1.0 - bf.x), min(bf.y, 1.0 - bf.y)));
        float bRand = hash21(floor(vec2(bx, by)) + 3.1);
        vec4 soot = texture2D(uCppField, fract(px / 110.0));

        // Heavy dark soot near chimney throat top, warm bright fire glow behind the flames
        float sootGrad = smoothstep(215.0, 330.0, px.y);
        float fireHalo = exp(-length((px - vec2(400.0 + uFlame0.y * 28.0, 342.0)) / vec2(128.0, 108.0)));
        lum = (0.04 + 0.07 * bRand) * bMort + fireHalo * (0.40 + 0.16 * bRand) * bMort * (0.45 + 0.55 * sootGrad);
        lum += (soot.g - 0.5) * 0.04;
      }

      // --- 3D CYLINDRICAL SPLIT FIREWOOD LOGS WITH GLOWING EMBER CRACKS & END-GRAIN ---
      float lSh = uFlame1.w * 26.0;
      vec2 logBack  = sdLogSegment(px, vec2(316.0 + lSh, 366.0), vec2(476.0 + lSh, 386.0), 15.0);
      vec2 logLeft  = sdLogSegment(px, vec2(302.0 + lSh * 0.6, 394.0), vec2(422.0 + lSh * 0.5, 368.0), 15.5);
      vec2 logRight = sdLogSegment(px, vec2(384.0 - lSh * 0.5, 372.0), vec2(496.0 - lSh * 0.6, 396.0), 15.0);

      // Draw logs back-to-front with authentic cylindrical 3D lighting & glowing underside coals!
      float logsFrontMask = 0.0;
      for (int li = 0; li < 3; li++) {
        vec2 lg = (li == 0) ? logBack : (li == 1 ? logLeft : logRight);
        float m = smoothstep(1.4, -1.2, lg.x);
        if (m > 0.02) {
          vec4 bark = texture2D(uCppField, fract(px / 44.0 + vec2(float(li) * 0.31, 0.17)));
          // Cylindrical shading: top lit by flames, middle dark charred bark, bottom glowing white-hot from coals!
          float topRim = smoothstep(0.1, -0.95, lg.y) * 0.44;
          float botEmber = smoothstep(0.35, 0.98, lg.y) * (0.65 + 0.35 * bark.b);
          float charCracks = smoothstep(0.68, 0.92, bark.b) * smoothstep(-0.3, 0.9, lg.y) * 0.78;
          float barkRidge = (bark.g - 0.5) * 0.16;
          float logLum = clamp(0.05 + barkRidge + topRim + botEmber * 0.58 + charCracks, 0.03, 0.98);
          lum = mix(lum, logLum, m);
          if (li >= 1) logsFrontMask = max(logsFrontMask, m);
        }
      }

      // Exposed bright cut end-grain oval on the front-left log end (with concentric wood rings!)
      vec2 endP = (px - vec2(303.0 + lSh * 0.6, 394.0)) / vec2(11.0, 14.5);
      float dEnd = length(endP);
      if (dEnd < 1.0) {
        float rings = 0.5 + 0.5 * sin(dEnd * 22.0);
        float endLum = mix(0.28, 0.68, rings) * (1.0 - dEnd * 0.35);
        lum = mix(lum, endLum, smoothstep(1.0, 0.82, dEnd));
      }

      // --- VOLUMETRIC 4-TONGUE CURL-WARPED FLAMES + SMOKE + SPARKS ---
      // Keep bottom front half of charred logs naturally silhouetted in front of the fire!
      float logOcclude = logsFrontMask * smoothstep(372.0, 396.0, px.y);
      float flVis = 1.0 - logOcclude * 0.84;

      // Glowing ember bed right underneath & between logs
      lum = max(lum, fire.y * 0.82 * (1.0 - logOcclude * 0.45));
      // Wispy smoke curls rising in the dark flue above flames
      lum = mix(lum, 0.36, fire.z * 0.38);
      // Multi-stage incandescent flame radiance
      float fHalo  = smoothstep(0.10, 0.38, fire.x);
      float fOuter = smoothstep(0.24, 0.56, fire.x);
      float fMid   = smoothstep(0.50, 0.82, fire.x);
      float fCore  = smoothstep(0.78, 1.12, fire.x);
      lum = mix(lum, max(lum, 0.44), fHalo * 0.65 * flVis);
      lum = mix(lum, 0.70, fOuter * 0.90 * flVis);
      lum = mix(lum, 0.92, fMid * 0.96 * flVis);
      lum = mix(lum, 1.00, fCore * flVis);

      // Forged wrought-iron fireplace grate & ornate andirons (pejsebukke) with rim-lit spherical finials!
      if (px.y > 394.0 && px.y < 419.0 && abs(px.x - 400.0) < 126.0) {
        float barX = abs(mod(px.x - 400.0 + 18.0, 36.0) - 18.0);
        float ironV = smoothstep(3.2, 1.6, barX);
        float ironH = smoothstep(3.2, 1.6, abs(px.y - 406.0));
        float ironMask = max(ironV, ironH);
        // Subtle metallic glint along top edge of iron bars facing the fire
        float ironSpec = smoothstep(406.0, 402.0, px.y) * ironH * 0.45;
        lum = mix(lum, 0.04 + ironSpec, ironMask * 0.96);
      }
      // Left & right forged andiron posts + glossy rim-lit finials (x = 286 & x = 514)
      for (int ai = 0; ai < 2; ai++) {
        float ax = (ai == 0) ? 286.0 : 514.0;
        float post = smoothstep(5.0, 3.2, abs(px.x - ax)) * smoothstep(358.0, 360.0, px.y) * smoothstep(420.0, 416.0, px.y);
        float ballDist = length(px - vec2(ax, 355.0));
        float ball = smoothstep(9.5, 7.8, ballDist);
        float foot = smoothstep(16.0, 12.0, abs(px.x - ax)) * smoothstep(413.0, 415.0, px.y) * smoothstep(420.0, 418.0, px.y);
        float andiron = max(max(post, ball), foot);
        if (andiron > 0.02) {
          // Sharp specular rim highlight facing inward toward the fire!
          float towardFire = (ai == 0) ? (px.x - ax) : (ax - px.x);
          float rimSpec = smoothstep(1.0, 7.0, towardFire) * 0.78;
          lum = mix(lum, 0.05 + rimSpec, andiron);
        }
      }

      // Crisp rising bright sparks & ember trails drifting upward
      vec2 spCoord = px + vec2(uFlame0.y * (390.0 - px.y) * 0.22, 0.0);
      vec2 spCell = floor(spCoord / 16.0);
      vec2 spF = fract(spCoord / 16.0) - 0.5;
      float spRnd = hash21(spCell + uFlame0.w * 9.1);
      if (spRnd > (1.0 - uFlame1.z * 0.30) && px.y > 205.0 && px.y < 370.0 && abs(px.x - 400.0) < 130.0) {
        vec2 sj = (vec2(hash21(spCell + 2.3), hash21(spCell + 6.7)) - 0.5) * 0.55;
        vec2 sd = (spF - sj) * vec2(1.4, 0.75); // slightly vertically elongated rising spark!
        float spark = smoothstep(0.15, 0.02, length(sd));
        lum = max(lum, spark * 0.99);
      }

      // Subtle ambient occlusion vignette along the outer arch lip
      lum *= mix(0.45, 1.0, smoothstep(0.0, -9.0, fbDist));

      gl_FragColor = vec4(vec3(clamp(lum, 0.03, 1.0)), 1.0);
      return;
    }

    // -----------------------------------------------------------------------
    // 4B. SCULPTED RADIAL POLISHED KEYSTONE ARCH (13 wedge voussoirs + center keystone!)
    // -----------------------------------------------------------------------
    float archThickness = 36.0;
    // Center keystone protrudes slightly higher (+6px) for authentic architectural grandeur!
    vec2 relArch = (px - vec2(400.0, 290.0)) / vec2(176.0, 96.0);
    float archAng = atan(-relArch.y, relArch.x); // 0..PI
    float isKeystone = smoothstep(0.22, 0.14, abs(archAng - PI * 0.5));
    float effArchThick = archThickness + isKeystone * 7.0;

    if (fbDist >= 0.0 && fbDist < effArchThick && px.y <= 294.0) {
      float stonesInArch = 13.0;
      float seg = (archAng / PI) * stonesInArch;
      float archId = floor(seg);
      float uArch = fract(seg);
      float vArch = fbDist / effArchThick;
      float mortar = min(min(uArch, 1.0 - uArch), min(vArch, 1.0 - vArch));
      vec2 radDir = normalize(vec2(400.0 - px.x, 290.0 - px.y));
      float archLum = shadePolishedStone(px, vec2(archId + 50.0, 77.0), vec2(uArch, vArch), mortar, radDir * 0.45, 4.0, 0.35);
      // Slight proud shadow lip around the keystone arch
      archLum *= mix(0.55, 1.0, smoothstep(effArchThick, effArchThick - 3.0, fbDist));
      gl_FragColor = vec4(vec3(clamp(archLum, 0.04, 0.99)), 1.0);
      return;
    }

    // -----------------------------------------------------------------------
    // 4C. IRREGULAR HAND-DRESSED POLISHED NATURAL STONE SURROUND
    //     Varied course heights & varied stone widths like real cut alpine granite!
    // -----------------------------------------------------------------------
    // Non-uniform course heights (alternating tall & medium courses for natural ashlar masonry)
    float yRel = px.y - 68.0;
    float courseCycle = yRel / 62.0;
    float pairIdx = floor(courseCycle);
    float pairFrac = fract(courseCycle);
    float splitY = 0.44 + 0.12 * hash21(vec2(pairIdx, uFlame1.y));
    float rowIdx = pairIdx * 2.0 + (pairFrac >= splitY ? 1.0 : 0.0);
    float vStone = (pairFrac < splitY) ? (pairFrac / splitY) : ((pairFrac - splitY) / (1.0 - splitY));
    float curRowH = (pairFrac < splitY) ? (splitY * 62.0) : ((1.0 - splitY) * 62.0);

    float rowHash = hash21(vec2(rowIdx, uFlame1.y + 3.7));
    float stoneW = mix(56.0, 92.0, rowHash);
    float offset = mod(rowIdx, 2.0) * 0.48 + (rowHash - 0.5) * 0.30;
    float colCoord = (px.x - 52.0) / stoneW + offset;
    float colIdx = floor(colCoord);
    float uStone = fract(colCoord);

    float mortar = min(min(uStone, 1.0 - uStone) * (stoneW / max(18.0, curRowH)),
                       min(vStone, 1.0 - vStone));

    // Stones bordering the left/right firebox jambs angle subtly inward to catch blazing flame glints!
    vec2 jambSlope = vec2(0.0);
    if (px.y > 265.0 && px.x < 224.0) jambSlope.x = 0.42 * smoothstep(115.0, 224.0, px.x);
    if (px.y > 265.0 && px.x > 576.0) jambSlope.x = -0.42 * smoothstep(685.0, 576.0, px.x);

    float stoneLum = shadePolishedStone(px, vec2(colIdx, rowIdx), vec2(uStone, vStone), mortar, jambSlope, 0.0, 0.0);

    // Deep realistic drop shadow directly under the overhanging mantelpiece (y = 68..84)
    float mantelShadow = smoothstep(86.0, 68.0, px.y) * 0.56;
    stoneLum *= (1.0 - mantelShadow);

    // Crisp outer quoin/chimney vertical edge framing
    if (px.x < 54.5 || px.x > 745.5) stoneLum = 0.05;

    gl_FragColor = vec4(vec3(clamp(stoneLum, 0.04, 0.99)), 1.0);
    return;
  }

  gl_FragColor = vec4(vec3(clamp(wallLum, 0.04, 0.99)), 1.0);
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

window.renderHearthGL = function renderHearthGL(canvas, cppData, sockLayout) {
  const gl =
    canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: true }) ||
    canvas.getContext('experimental-webgl', { preserveDrawingBuffer: true, antialias: true });
  if (!gl) throw new Error('WebGL context unavailable');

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

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const locPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(locPos);
  gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);

  const texSize = Number(cppData.texSize || 256);
  const rgbaBytes = decodeBase64ToUint8(cppData.fieldRgbaBase64);
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, texSize, texSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgbaBytes);

  const f = cppData.flame || {};
  const tongues = f.tongues || [
    { x: -0.38, h: 0.78 },
    { x: -0.06, h: 1.08 },
    { x: 0.16, h: 0.96 },
    { x: 0.40, h: 0.72 },
  ];
  const t3 = tongues[3] || { x: 0.38, h: 0.72 };

  const u = (name) => gl.getUniformLocation(prog, name);
  gl.uniform1i(u('uCppField'), 0);
  gl.uniform2f(u('uRes'), canvas.width, canvas.height);
  gl.uniform4f(u('uFlame0'), f.height || 0.98, f.lean || 0, f.turbulence || 1.05, f.phase || 0);
  gl.uniform4f(u('uFlame1'), f.stonePolish || 1.12, f.stoneSeed || 12.0, f.sparkDensity || 0.78, f.logShift || 0);
  gl.uniform2f(u('uTongue0'), tongues[0].x, tongues[0].h);
  gl.uniform2f(u('uTongue1'), tongues[1].x, tongues[1].h);
  gl.uniform2f(u('uTongue2'), tongues[2].x, tongues[2].h);
  gl.uniform2f(u('uTongue3'), t3.x, t3.h);

  const sx = new Float32Array(5);
  const sd = new Float32Array(5);
  const count = Math.min(5, (sockLayout || []).length);
  for (let i = 0; i < count; i++) {
    sx[i] = sockLayout[i].cx;
    sd[i] = sockLayout[i].dropOffset || 0;
  }
  gl.uniform1fv(u('uSockX[0]'), sx);
  gl.uniform1fv(u('uSockDrop[0]'), sd);
  gl.uniform1i(u('uSockCount'), count);

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(1, 1, 1, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.finish();
};
