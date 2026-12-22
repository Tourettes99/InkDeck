import * as THREE from './vendor/three.module.js';

// ============================================================================
// InkDeck 3D Voxel Forest Weather Diorama (Three.js, E-Paper High-Contrast Engine)
// Reacts in real time to Open-Meteo data: day/night, sun arc, clouds, wind
// direction & bend, rain, heavy rain, fog, frost/frozen stream, snow, blizzard,
// and lightning thunderstorms.
// ============================================================================

function createRng(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return function rand() {
    h += 0x6D2B79F5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function renderVoxelForest(canvas, weather) {
  const W = 800;
  const H = 480;

  const isDay = weather.isDay !== false;
  const snowGround = Boolean(weather.snowGround);
  const iceStream = Boolean(weather.iceStream);
  const windMs = Number(weather.windMs || 0);
  const windDeg = Number(weather.windDeg || 240);
  const windRad = (windDeg * Math.PI) / 180;
  const windDirX = Math.cos(windRad);
  const windDirZ = Math.sin(windRad);
  // Tree lean proportional to wind speed (gentle breeze -> dramatic gale)
  const windLean = Math.min(0.26, windMs * 0.014);

  const cloudCover = Math.max(0, Math.min(100, Number(weather.cloudCover ?? 40)));
  const rainInt = Math.max(0, Math.min(1, Number(weather.rainIntensity || 0)));
  const snowInt = Math.max(0, Math.min(1, Number(weather.snowIntensity || 0)));
  const fogInt = Math.max(0, Math.min(1, Number(weather.fogIntensity || 0)));
  const hasLightning = Boolean(weather.hasLightning);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(W, H, false);
  renderer.setPixelRatio(1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();

  // Distinct Day vs. Night sky while preserving bright, crisp forest lighting!
  // Day = crisp paper white sky; Night = atmospheric stippled twilight/starry sky
  let skyHex = 0xffffff;
  if (hasLightning) {
    skyHex = 0x7a7a7a;
  } else if (!isDay) {
    // Mid-dark charcoal sky (~#5a5a5a) dithers to a rich starry night backdrop without crushing tree detail
    skyHex = 0x5c5c5c;
  } else if (fogInt >= 0.7) {
    skyHex = 0xfafafa;
  } else if (rainInt >= 0.7 || snowInt >= 0.8) {
    skyHex = 0xefefef;
  } else if (cloudCover >= 80) {
    skyHex = 0xf7f7f7;
  }
  scene.background = new THREE.Color(skyHex);

  if (fogInt > 0.1) {
    const fogColor = isDay ? 0xf8f8f8 : 0x767676;
    const near = fogInt >= 0.7 ? 20 : 32;
    const far = fogInt >= 0.7 ? 44 : 66;
    scene.fog = new THREE.Fog(fogColor, near, far);
  }

  // Isometric orthographic diorama camera — framed so the whole island, bridge, clouds & sky fit cleanly
  const aspect = W / H;
  const frustum = 16.2;
  const camera = new THREE.OrthographicCamera(
    (-frustum * aspect) / 2,
    (frustum * aspect) / 2,
    frustum / 2,
    -frustum / 2,
    0.1,
    120
  );
  camera.position.set(23, 17.5, 23);
  camera.lookAt(-0.8, 1.5, 0.2);

  // Keep forest lighting crisp & balanced in BOTH day and night (moonlight vs sunlight)
  const hemi = new THREE.HemisphereLight(
    0xffffff,
    isDay ? 0x787878 : 0x727272,
    isDay ? 1.12 : 1.06
  );
  scene.add(hemi);

  const sunProg = Number(weather.sunProgress ?? 0.5);
  const sunAngle = (sunProg - 0.5) * Math.PI * 0.85;
  const dirLight = new THREE.DirectionalLight(
    0xffffff,
    hasLightning ? 1.65 : isDay ? 1.38 : 1.28
  );
  dirLight.position.set(
    Math.sin(sunAngle) * 18 + 11,
    Math.cos(sunAngle) * 16 + 13,
    15
  );
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 65;
  const sc = 16;
  dirLight.shadow.camera.left = -sc;
  dirLight.shadow.camera.right = sc;
  dirLight.shadow.camera.top = sc;
  dirLight.shadow.camera.bottom = -sc;
  dirLight.shadow.bias = -0.0008;
  scene.add(dirLight);

  // Stronger rim fill at night so every voxel tree silhouette pops cleanly against the dark starry sky
  const rim = new THREE.DirectionalLight(0xffffff, isDay ? 0.40 : 0.62);
  rim.position.set(-16, 12, -14);
  scene.add(rim);

  // Calibrated high-readability e-paper voxel palette (slightly lifted at night for clean separation from night sky)
  const mat = (hex, opts = {}) =>
    new THREE.MeshLambertMaterial({ color: hex, flatShading: true, ...opts });

  const M = {
    grass: mat(snowGround ? 0xffffff : rainInt > 0.3 ? 0xc4c4c4 : isDay ? 0xe6e6e6 : 0xdadada),
    grassAlt: mat(snowGround ? 0xf0f0f0 : rainInt > 0.3 ? 0xb2b2b2 : isDay ? 0xd4d4d4 : 0xc6c6c6),
    soil: mat(isDay ? 0x9a9a9a : 0xa8a8a8),
    bedrock: mat(isDay ? 0x626262 : 0x7e7e7e),
    water: mat(iceStream ? 0xf6f6f6 : rainInt > 0.4 ? 0x525252 : isDay ? 0x767676 : 0x8e8e8e),
    trunk: mat(isDay ? 0x525252 : 0x6c6c6c),
    pineDark: mat(isDay ? 0x6e6e6e : 0x8a8a8a),
    pineMid: mat(isDay ? 0x949494 : 0xb2b2b2),
    leafLight: mat(isDay ? 0xbcbcbc : 0xd0d0d0),
    snowCap: mat(0xffffff),
    rock: mat(isDay ? 0x9e9e9e : 0xb6b6b6),
    cabinWall: mat(0xfafafa),
    cabinLog: mat(isDay ? 0xa8a8a8 : 0xbcbcbc),
    cabinRoof: mat(snowGround ? 0xffffff : isDay ? 0x505050 : 0x6a6a6a),
    windowLit: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    windowDark: mat(0x282828),
    cloudLight: mat(hasLightning ? 0x969696 : rainInt > 0.4 ? 0xc8c8c8 : 0xffffff),
    cloudUnder: mat(hasLightning ? 0x666666 : rainInt > 0.4 ? 0x9a9a9a : isDay ? 0xd4d4d4 : 0xc8c8c8),
    outlineDark: new THREE.LineBasicMaterial({ color: 0x000000 }),
    outlineLight: new THREE.LineBasicMaterial({ color: 0xffffff }),
  };

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitEdges = new THREE.EdgesGeometry(unitBox);

  function addVoxel(parent, x, y, z, sx, sy, sz, material, { outline = false, outlineMat = M.outlineDark, shadow = true } = {}) {
    const mesh = new THREE.Mesh(unitBox, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    parent.add(mesh);

    if (outline) {
      const edges = new THREE.LineSegments(unitEdges, outlineMat);
      edges.position.set(x, y, z);
      edges.scale.set(sx + 0.004, sy + 0.004, sz + 0.004);
      parent.add(edges);
    }
    return mesh;
  }

  const world = new THREE.Group();
  scene.add(world);

  // ==========================================================================
  // 1. TERRAIN ISLAND (17x17 terraced voxel forest floor + winding stream)
  // ==========================================================================
  const HALF = 8;
  const heightMap = new Map();
  const streamCells = new Set();

  function isStream(gx, gz) {
    // Winding stream running from back-right toward front-left
    const center = Math.round(Math.sin(gz * 0.42) * 1.9 + 2.2);
    return Math.abs(gx - center) <= 0.6;
  }

  function terrainHeight(gx, gz) {
    if (isStream(gx, gz)) return 0;
    // Cabin clearing plateau near (-2..1, -1..2)
    if (gx >= -3 && gx <= 1 && gz >= -2 && gz <= 2) return 1;
    // Gentle hills in back-left and far corners
    const hill1 = Math.max(0, 2.3 - Math.hypot(gx + 5.5, gz + 5.5) * 0.42);
    const hill2 = Math.max(0, 1.8 - Math.hypot(gx - 6.0, gz + 4.5) * 0.45);
    const hill3 = Math.max(0, 1.4 - Math.hypot(gx + 5.0, gz - 5.5) * 0.48);
    return Math.min(3, Math.max(1, Math.round(1 + hill1 + hill2 + hill3)));
  }

  // Deep island base slab with crisp architectural edge
  addVoxel(world, 0, -1.35, 0, 17, 1.5, 17, M.bedrock, { outline: true });
  addVoxel(world, 0, -0.3, 0, 17, 0.7, 17, M.soil, { outline: false });

  for (let gx = -HALF; gx <= HALF; gx++) {
    for (let gz = -HALF; gz <= HALF; gz++) {
      // Round off extreme island corners slightly for organic diorama silhouette
      if (Math.abs(gx) === HALF && Math.abs(gz) === HALF) continue;

      const h = terrainHeight(gx, gz);
      heightMap.set(`${gx},${gz}`, h);

      if (h === 0) {
        streamCells.add(`${gx},${gz}`);
        // Stream water/ice recessed slightly below bank
        addVoxel(world, gx, 0.32, gz, 1.0, 0.56, 1.0, M.water, {
          outline: iceStream,
          shadow: false,
        });
        // Little white foam/ice shimmer voxels on stream
        if ((gx + gz) % 3 === 0) {
          addVoxel(world, gx + 0.1, 0.62, gz - 0.1, 0.45, 0.06, 0.2, M.snowCap, { shadow: false });
        }
      } else {
        // Vertical soil column beneath elevated tiles
        if (h > 1) {
          addVoxel(world, gx, 0.5 + (h - 1) * 0.5, gz, 1.0, h - 1, 1.0, M.soil);
        }
        const topMat = (gx + gz) % 2 === 0 ? M.grass : M.grassAlt;
        const isEdge = Math.abs(gx) === HALF || Math.abs(gz) === HALF;
        addVoxel(world, gx, h * 0.85, gz, 1.0, 0.7, 1.0, topMat, {
          outline: isEdge || h >= 3,
        });
      }
    }
  }

  // ==========================================================================
  // 2. WOODEN VOXEL FOOTBRIDGE OVER STREAM
  // ==========================================================================
  const bridgeZ = 1;
  const bridgeCenterX = Math.round(Math.sin(bridgeZ * 0.42) * 1.9 + 2.2);
  for (let dx = -1; dx <= 1; dx++) {
    addVoxel(world, bridgeCenterX + dx, 1.02, bridgeZ, 0.95, 0.18, 1.3, M.cabinLog, { outline: true });
    if (snowGround) {
      addVoxel(world, bridgeCenterX + dx, 1.15, bridgeZ, 0.8, 0.09, 1.1, M.snowCap);
    }
  }
  for (const dz of [-0.55, 0.55]) {
    addVoxel(world, bridgeCenterX - 1, 1.45, bridgeZ + dz, 0.16, 0.75, 0.16, M.trunk, { outline: true });
    addVoxel(world, bridgeCenterX + 1, 1.45, bridgeZ + dz, 0.16, 0.75, 0.16, M.trunk, { outline: true });
    addVoxel(world, bridgeCenterX, 1.72, bridgeZ + dz, 2.2, 0.14, 0.14, M.trunk, { outline: true });
  }

  // ==========================================================================
  // 3. NORDIC FOREST CABIN (with lit windows at night & wind-blown chimney smoke)
  // ==========================================================================
  const cabin = new THREE.Group();
  cabin.position.set(-1.3, 1.2, 0.1);
  world.add(cabin);

  // Foundation & cabin walls
  addVoxel(cabin, 0, 0.15, 0, 3.0, 0.3, 2.6, M.rock, { outline: true });
  addVoxel(cabin, 0, 1.1, 0, 2.6, 1.65, 2.2, M.cabinWall, { outline: true });

  // Stepped voxel pitched roof
  addVoxel(cabin, 0, 2.12, 0, 3.1, 0.42, 2.75, M.cabinRoof, { outline: true });
  addVoxel(cabin, 0, 2.52, 0, 2.4, 0.42, 2.25, M.cabinRoof, { outline: true });
  addVoxel(cabin, 0, 2.92, 0, 1.5, 0.42, 1.75, M.cabinRoof, { outline: true });
  addVoxel(cabin, 0, 3.28, 0, 0.65, 0.35, 1.35, M.cabinRoof, { outline: true });

  // Door & cozy windows (glow white at night, in storms, or heavy fog)
  const cozyLit = !isDay || hasLightning || rainInt >= 0.6 || snowInt >= 0.6 || fogInt >= 0.6;
  const winMat = cozyLit ? M.windowLit : M.windowDark;
  addVoxel(cabin, 0.0, 0.85, 1.13, 0.62, 1.05, 0.1, M.trunk, { outline: true });
  addVoxel(cabin, -0.78, 1.15, 1.13, 0.48, 0.52, 0.1, winMat, { outline: true });
  addVoxel(cabin, 0.78, 1.15, 1.13, 0.48, 0.52, 0.1, winMat, { outline: true });
  addVoxel(cabin, 1.33, 1.15, 0.0, 0.1, 0.55, 0.72, winMat, { outline: true });

  if (!isDay) {
    // Cozy glowing cabin lantern & campfire outside the cabin (only lit at night!)
    const cabinGlow = new THREE.PointLight(0xffffff, 1.8, 9.5, 1.3);
    cabinGlow.position.set(0.5, 1.5, 2.0);
    cabin.add(cabinGlow);

    // Hanging porch lantern
    addVoxel(cabin, 0.52, 1.48, 1.36, 0.24, 0.32, 0.24, M.windowLit, { outline: true, shadow: false });

    // Glowing campfire with ring of stones in front of cabin
    addVoxel(world, 0.2, 1.32, 2.6, 0.85, 0.22, 0.85, M.rock, { outline: true });
    addVoxel(world, 0.2, 1.58, 2.6, 0.42, 0.45, 0.42, M.windowLit, { outline: true, shadow: false });
    addVoxel(world, 0.2, 1.92, 2.6, 0.22, 0.32, 0.22, M.windowLit, { outline: false, shadow: false });

    // Lit bridge post lantern
    addVoxel(world, bridgeCenterX - 1, 1.96, bridgeZ + 0.55, 0.28, 0.32, 0.28, M.windowLit, { outline: true, shadow: false });
  }

  // Stone chimney + wind-reactive rising smoke puffs
  addVoxel(cabin, -0.82, 3.1, -0.55, 0.52, 1.55, 0.52, M.rock, { outline: true });
  const smokeMat = mat(isDay ? 0xdedede : 0xcfcfcf);
  for (let i = 1; i <= 5; i++) {
    const drift = i * (0.22 + windMs * 0.05);
    const sz = 0.28 + i * 0.11;
    addVoxel(
      cabin,
      -0.82 + windDirX * drift,
      3.95 + i * 0.48,
      -0.55 + windDirZ * drift,
      sz,
      sz * 0.82,
      sz,
      smokeMat,
      { outline: true, shadow: false }
    );
  }

  // ==========================================================================
  // 4. PROCEDURAL VOXEL FOREST (Pine & Oak trees that lean with real wind)
  // ==========================================================================
  const rand = createRng(`${weather.city}-forest-v1`);

  function addPineTree(gx, gz, scale = 1.0) {
    const h = heightMap.get(`${gx},${gz}`);
    if (h === undefined || h === 0) return;
    const baseY = h * 0.85 + 0.35;

    const tree = new THREE.Group();
    tree.position.set(gx, baseY, gz);
    world.add(tree);

    const trunkH = 1.45 * scale;
    addVoxel(tree, 0, trunkH * 0.5, 0, 0.42 * scale, trunkH, 0.42 * scale, M.trunk, { outline: true });

    // Foliage crown bends smoothly with live wind direction & speed
    const crown = new THREE.Group();
    crown.position.set(0, trunkH * 0.75, 0);
    crown.rotation.z = -windDirX * windLean * (0.85 + rand() * 0.35);
    crown.rotation.x = windDirZ * windLean * (0.85 + rand() * 0.35);
    tree.add(crown);

    const tiers = [
      { y: 0.5, w: 2.0, h: 0.78, m: M.pineDark },
      { y: 1.25, w: 1.55, h: 0.76, m: M.pineMid },
      { y: 1.95, w: 1.1, h: 0.72, m: M.pineDark },
      { y: 2.58, w: 0.65, h: 0.62, m: M.pineMid },
      { y: 3.08, w: 0.32, h: 0.44, m: M.pineDark },
    ];
    for (const t of tiers) {
      addVoxel(crown, 0, t.y * scale, 0, t.w * scale, t.h * scale, t.w * scale, t.m, { outline: true });
      if (snowGround) {
        addVoxel(
          crown,
          0,
          (t.y + t.h * 0.5 + 0.08) * scale,
          0,
          (t.w - 0.12) * scale,
          0.18 * scale,
          (t.w - 0.12) * scale,
          M.snowCap,
          { outline: false }
        );
      }
    }
  }

  function addBirchOrOak(gx, gz, scale = 1.0) {
    const h = heightMap.get(`${gx},${gz}`);
    if (h === undefined || h === 0) return;
    const baseY = h * 0.85 + 0.35;

    const tree = new THREE.Group();
    tree.position.set(gx, baseY, gz);
    world.add(tree);

    const trunkH = 1.7 * scale;
    addVoxel(tree, 0, trunkH * 0.5, 0, 0.38 * scale, trunkH, 0.38 * scale, M.cabinWall, { outline: true });

    const crown = new THREE.Group();
    crown.position.set(0, trunkH, 0);
    crown.rotation.z = -windDirX * windLean * 1.1;
    crown.rotation.x = windDirZ * windLean * 1.1;
    tree.add(crown);

    addVoxel(crown, 0, 0.65 * scale, 0, 1.85 * scale, 1.15 * scale, 1.85 * scale, M.leafLight, { outline: true });
    addVoxel(crown, 0.15 * scale, 1.38 * scale, -0.1 * scale, 1.25 * scale, 0.85 * scale, 1.25 * scale, M.pineMid, { outline: true });
    if (snowGround) {
      addVoxel(crown, 0.15 * scale, 1.88 * scale, -0.1 * scale, 1.15 * scale, 0.22 * scale, 1.15 * scale, M.snowCap);
    }
  }

  const treeSpots = [
    // Back ridge forest (dense backdrop)
    [-6, -6, 'pine', 1.25], [-4, -7, 'pine', 1.1], [-2, -6, 'oak', 1.05],
    [0, -7, 'pine', 1.2], [2, -6, 'pine', 1.05], [5, -6, 'pine', 1.25], [7, -5, 'oak', 0.95],
    // Left woodland
    [-7, -3, 'pine', 1.15], [-5, -4, 'oak', 1.0], [-7, 0, 'pine', 1.1],
    [-5, -1, 'pine', 0.95], [-6, 3, 'oak', 1.05], [-7, 5, 'pine', 1.15],
    [-4, 5, 'pine', 0.92], [-2, 6, 'oak', 0.95],
    // Right bank of stream
    [6, -2, 'pine', 1.2], [5, 0, 'oak', 1.0], [7, 2, 'pine', 1.15],
    [5, 4, 'pine', 1.05], [6, 6, 'oak', 0.95], [2, 6, 'pine', 0.92],
    // Mid-forest framing around cabin clearing
    [-4, -2, 'pine', 0.85], [0, -4, 'pine', 1.05], [4, -4, 'oak', 0.92],
  ];

  for (const [gx, gz, kind, scVal] of treeSpots) {
    if (kind === 'pine') addPineTree(gx, gz, scVal);
    else addBirchOrOak(gx, gz, scVal);
  }

  // Rocks, stumps, and bushes
  const rockSpots = [[-3, 3], [1, 4], [4, -2], [-5, 2], [4, 2], [-1, -4]];
  for (const [rx, rz] of rockSpots) {
    const h = heightMap.get(`${rx},${rz}`);
    if (!h) continue;
    addVoxel(world, rx, h * 0.85 + 0.58, rz, 0.78, 0.55, 0.72, M.rock, { outline: true });
    if (snowGround) {
      addVoxel(world, rx, h * 0.85 + 0.9, rz, 0.62, 0.14, 0.56, M.snowCap);
    }
  }

  // ==========================================================================
  // 5. CELESTIAL BODIES (Big crisp Voxel Sun by day, Crescent Moon + Bright Stars by night)
  // ==========================================================================
  if (isDay) {
    if (cloudCover < 88 && fogInt < 0.78) {
      const sunGroup = new THREE.Group();
      const sunX = -1.5 + sunProg * 10.5;
      const sunY = 10.2 + Math.sin(sunProg * Math.PI) * 2.4;
      const sunZ = -9.0;
      sunGroup.position.set(sunX, sunY, sunZ);
      const sunMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const rayMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
      addVoxel(sunGroup, 0, 0, 0, 2.0, 2.0, 1.2, sunMat, { outline: true, shadow: false });
      const rayOffsets = [
        [1.95, 0, 0], [-1.95, 0, 0], [0, 1.95, 0], [0, -1.95, 0],
        [1.45, 1.45, 0], [-1.45, 1.45, 0], [1.45, -1.45, 0], [-1.45, -1.45, 0],
      ];
      for (const [dx, dy, dz] of rayOffsets) {
        addVoxel(sunGroup, dx, dy, dz, 0.45, 0.45, 0.35, rayMat, { shadow: false });
      }
      scene.add(sunGroup);
    }
  } else {
    // Crisp glowing white voxel crescent moon + twinkling white cross-stars in visible open sky pockets
    const moonMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const cutMat = new THREE.MeshBasicMaterial({ color: skyHex });
    const moon = new THREE.Group();
    // Place crescent moon cleanly in the open left-mid sky right below the weather card
    moon.position.set(-10.8, 7.6, -2.5);
    addVoxel(moon, 0, 0, 0, 1.9, 1.9, 0.7, moonMat, { outline: true, shadow: false });
    addVoxel(moon, 0.58, 0.42, 0.3, 1.45, 1.45, 0.85, cutMat, { shadow: false });
    scene.add(moon);

    const starRng = createRng('night-stars-voxel-v3');
    // Scatter crisp white stars across visible left, right and upper sky pockets
    const fixedStars = [
      [-11.8, 4.6, -1.5, true], [-9.2, 5.8, -3.2, false], [-12.4, 2.2, 1.0, true],
      [9.4, 8.8, -4.5, true], [10.8, 6.2, -2.0, true], [11.6, 3.6, 0.5, false],
      [8.2, 9.6, -6.5, false], [-6.8, 9.8, -7.5, true], [1.6, 12.2, -9.0, true],
    ];
    for (const [sx, sy, sz, big] of fixedStars) {
      if (big) {
        addVoxel(scene, sx, sy, sz, 0.55, 0.16, 0.16, moonMat, { shadow: false });
        addVoxel(scene, sx, sy, sz, 0.16, 0.55, 0.16, moonMat, { shadow: false });
      } else {
        addVoxel(scene, sx, sy, sz, 0.24, 0.24, 0.24, moonMat, { shadow: false });
      }
    }
    const extraStars = Math.round(((100 - cloudCover * 0.5) / 100) * 28);
    for (let i = 0; i < extraStars; i++) {
      const sx = -13 + starRng() * 26;
      const sy = 5.0 + starRng() * 9.5;
      const sz = -10.5 - starRng() * 3.5;
      const b = 0.2 + starRng() * 0.12;
      addVoxel(scene, sx, sy, sz, b, b, b, moonMat, { shadow: false });
    }
  }

  // ==========================================================================
  // 6. DYNAMIC 3D VOXEL CLOUDS (scales with exact Open-Meteo cloud_cover %)
  // ==========================================================================
  const cloudCount = cloudCover < 12 ? 0 : Math.max(1, Math.round((cloudCover / 100) * 8));
  const cloudRng = createRng(`clouds-${weather.localTime}-${cloudCover}`);
  const cloudCenters = [];

  for (let i = 0; i < cloudCount; i++) {
    const cx = -6.5 + (i / Math.max(1, cloudCount - 1)) * 13.5 + (cloudRng() - 0.5) * 2.2;
    const cy = 8.4 + (i % 3) * 0.95 + cloudRng() * 0.5;
    const cz = -5.5 + (i % 4) * 3.0 + (cloudRng() - 0.5) * 1.8;
    cloudCenters.push([cx, cy, cz]);

    const cGroup = new THREE.Group();
    cGroup.position.set(cx, cy, cz);
    const stretch = 1.0 + Math.min(0.55, windMs * 0.035);
    const baseW = (2.1 + cloudRng() * 1.6) * stretch;
    const baseD = 1.6 + cloudRng() * 1.1;

    addVoxel(cGroup, 0, 0, 0, baseW, 0.72, baseD, M.cloudUnder, { outline: true, shadow: true });
    addVoxel(cGroup, -0.35, 0.52, 0.1, baseW * 0.68, 0.65, baseD * 0.78, M.cloudLight, { outline: true, shadow: true });
    addVoxel(cGroup, 0.45, 0.44, -0.15, baseW * 0.54, 0.58, baseD * 0.7, M.cloudLight, { outline: true, shadow: true });
    scene.add(cGroup);
  }

  // ==========================================================================
  // 7. REAL-TIME PRECIPITATION: RAIN, SNOW, FOG BANDS & THUNDERSTORM LIGHTNING
  // ==========================================================================
  const wxRng = createRng(`wx-${weather.localTime}-${weather.weatherCode}`);

  // 7A. 3D Rain streaks angled by real wind
  if (rainInt > 0) {
    const dropCount = Math.round(70 + rainInt * 170);
    const dropMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
    const dropGeo = new THREE.BoxGeometry(0.085, 1.0 + rainInt * 0.45, 0.085);
    const tiltZ = -windDirX * Math.min(0.45, 0.1 + windMs * 0.025);
    const tiltX = windDirZ * Math.min(0.45, 0.1 + windMs * 0.025);

    for (let i = 0; i < dropCount; i++) {
      const m = new THREE.Mesh(dropGeo, dropMat);
      m.position.set(
        -8 + wxRng() * 16,
        1.5 + wxRng() * 9.5,
        -8 + wxRng() * 16
      );
      m.rotation.set(tiltX, 0, tiltZ);
      scene.add(m);
    }
  }

  // 7B. 3D Snowflakes / Blizzard voxels (high-contrast white core + dark outline for paper sky)
  if (snowInt > 0) {
    const flakeCount = Math.round(90 + snowInt * 190);
    const flakeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let i = 0; i < flakeCount; i++) {
      const sz = 0.18 + wxRng() * 0.16;
      addVoxel(
        scene,
        -8.5 + wxRng() * 17,
        1.4 + wxRng() * 9.5,
        -8.5 + wxRng() * 17,
        sz,
        sz,
        sz,
        flakeMat,
        { outline: true, shadow: false }
      );
    }
  }

  // 7C. Layered drifting voxel fog banks hovering over forest floor & stream
  if (fogInt >= 0.5) {
    const fogMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72 });
    const bankCount = Math.round(6 + fogInt * 8);
    for (let i = 0; i < bankCount; i++) {
      addVoxel(
        scene,
        -7 + wxRng() * 14,
        1.7 + wxRng() * 2.8,
        -7 + wxRng() * 14,
        2.8 + wxRng() * 3.5,
        0.35 + wxRng() * 0.3,
        1.6 + wxRng() * 2.2,
        fogMat,
        { outline: false, shadow: false }
      );
    }
  }

  // 7D. Dramatic 3D Voxel Lightning Bolt from storm cloud to tree canopy
  if (hasLightning) {
    const boltMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const origin = cloudCenters[Math.floor(cloudCenters.length / 2)] || [2.5, 8.6, -1.5];
    let bx = origin[0];
    let by = origin[1] - 0.3;
    let bz = origin[2];

    for (let seg = 0; seg < 11; seg++) {
      addVoxel(scene, bx, by, bz, 0.38, 0.72, 0.38, boltMat, { outline: true, shadow: false });
      bx += seg % 2 === 0 ? 0.42 : -0.34;
      by -= 0.62;
      bz += seg % 3 === 0 ? 0.25 : -0.18;
    }
    const flashLight = new THREE.PointLight(0xffffff, 2.6, 18, 1.2);
    flashLight.position.set(bx, by + 2.0, bz);
    scene.add(flashLight);
  }

  // Render final razor-sharp frame
  renderer.render(scene, camera);
}
