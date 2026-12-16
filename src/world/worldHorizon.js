import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import { createSeededRng } from "./geometry.js";

// =========================================================================
// HORIZONTE DEL VALLE CENTRAL + COLCHÓN DE NUBES 3D + FRONTERA DE PATRULLA
// Seamless 360° Costa Rican surroundings around El Bosque (San Francisco de Dos Ríos):
// 1. Fixed upward-facing continuous Valle Central terrain skirt + Río Tiribí canyon + close visible Cerros
// 2. Stylized flowing Río Tiribí / Quebrada Méndez water ribbon + mossy canyon boulders
// 3. Permanent 3D cumulus cloud-puff border ring (same visual language as Fog of War!) + radial mist veil
// 4. Dense street-aligned neighboring barrios extending El Bosque smoothly onto the valley & foothills
// 5. Lush multi-layered Costa Rican forest (Ficus, Roble de Sabana, Poró, Ciprés) & canyon groves
// 6. Vivid twinkling Valle Central hillside lights at Dusk & Night
// 7. Diegetic Scout Pioneer Frontier Posts marking perimeter road exits
// =========================================================================

function smoothstep(edge0, edge1, x) {
  const denom = edge1 - edge0;
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-8) {
    return x < edge0 ? 0 : 1;
  }
  const t = THREE.MathUtils.clamp((x - edge0) / denom, 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x, z, octaves = 4) {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    v += amp * noise2D(x * freq, z * freq);
    freq *= 2.03;
    amp *= 0.5;
  }
  return v;
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Soft radial mist shader backing the permanent 3D cloud-puff border ring
const horizonMistVertexShader = `
  varying vec2 vWorldOffset;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldOffset = wp.xz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const horizonMistFragmentShader = `
  uniform vec2 uCenter;
  uniform float uMapRadius;
  uniform float uTime;
  uniform vec2 uDrift;
  uniform float uOpacity;
  uniform float uNoiseScale;
  uniform vec3 uColorLight;
  uniform vec3 uColorShade;
  varying vec2 vWorldOffset;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.02 + vec2(17.3, 9.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 rel = vWorldOffset - uCenter;
    float dist = length(rel);
    float rNorm = dist / max(uMapRadius, 1.0);

    // Zero mist over playable core; soft luminous sea of clouds starting at the circular seam
    // and extending far out across the entire outer valley so no bare ground gap appears!
    float innerRamp = smoothstep(0.93, 1.08, rNorm);
    float outerFade = 1.0 - smoothstep(3.45, 5.15, rNorm);
    float ringMask = innerRamp * outerFade;
    if (ringMask < 0.004) discard;

    vec2 uv = rel / (uMapRadius * 2.5);
    float n1 = fbm(uv * uNoiseScale + uDrift * uTime);
    float n2 = fbm(uv * (uNoiseScale * 0.55) - uDrift * (uTime * 0.65));
    float billow = smoothstep(0.18, 0.82, n1 * 0.62 + n2 * 0.38);

    vec3 col = mix(uColorShade, uColorLight, billow);
    float alpha = ringMask * uOpacity * (0.55 + 0.45 * billow);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.80));
  }
`;

// Flowing stylized Río Tiribí water shader
const riverWaterVertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const riverWaterFragmentShader = `
  uniform float uTime;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uFoamColor;
  uniform float uShimmerStrength;
  varying vec2 vUv;

  void main() {
    float edgeFade = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
    float endFade = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x);

    float flow1 = sin(vUv.x * 52.0 - uTime * 2.0 + sin(vUv.y * 9.0) * 1.4);
    float flow2 = sin(vUv.x * 90.0 - uTime * 3.0 + vUv.y * 16.0);
    float ripple = (flow1 * 0.55 + flow2 * 0.45) * 0.5 + 0.5;

    vec3 baseCol = mix(uDeepColor, uShallowColor, 0.35 + 0.45 * ripple);
    float bankFoam = smoothstep(0.68, 0.94, abs(vUv.y - 0.5) * 2.0) * (0.48 + 0.52 * ripple);
    float glint = smoothstep(0.82, 0.99, ripple) * uShimmerStrength;
    vec3 finalCol = mix(baseCol, uFoamColor, clamp(bankFoam * 0.52 + glint * 0.60, 0.0, 0.85));

    gl_FragColor = vec4(finalCol, edgeFade * endFade * 0.95);
  }
`;

// Vivid twinkling bokeh lights for Valle Central hillsides at dusk & night
const cityLightsVertexShader = `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vColor = aColor;
    vTwinkle = 0.76 + 0.24 * sin(uTime * 1.9 + aPhase);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(aSize * uPixelRatio * (74.0 / max(-mvPos.z, 1.0)), 2.2, 13.0);
  }
`;

const cityLightsFragmentShader = `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c);
    if (d > 0.5) discard;
    float core = exp(-d * d * 15.0);
    float halo = smoothstep(0.5, 0.0, d) * 0.55;
    float alpha = (core + halo) * uOpacity * vTwinkle;
    gl_FragColor = vec4(vColor * (1.1 + core * 0.65), alpha);
  }
`;

export function createValleCentralHorizon({
  scene,
  mapCenter,
  mapRadius = 21,
  roadGrid = null,
  worldToNavGrid = null,
  getWalkableGroundY = null,
  getGroupScarfColors = null,
  pixelRatio = Math.min(window.devicePixelRatio || 1, 2),
} = {}) {
  const group = new THREE.Group();
  group.name = "ValleCentralHorizon";
  const rng = createSeededRng(5062026);
  const safeRadius = Number.isFinite(mapRadius) && mapRadius > 0.5 ? mapRadius : 21;
  mapRadius = safeRadius;

  const cx = mapCenter && Number.isFinite(mapCenter.x) ? mapCenter.x : 0;
  const cz = mapCenter && Number.isFinite(mapCenter.z) ? mapCenter.z : 0;
  const STREET_ANGLE = 0.23; // Exact El Bosque street alignment (~13.2 deg)
  const cosS = Math.cos(STREET_ANGLE);
  const sinS = Math.sin(STREET_ANGLE);

  // --- GEOGRAPHY HELPERS (World -Z = True North, +X = East, +Z = South, -X = West) ---
  function getCanyonRadius(ang) {
    return mapRadius * (1.28 + 0.10 * Math.sin(ang * 3.0 + 0.65) + 0.04 * Math.cos(ang * 5.0));
  }

  function getRiverArcWeight(ang) {
    const d = Math.abs(angleDiff(ang, 1.98)); // South / Southwest
    return 1.0 - smoothstep(0.85, 1.28, d);
  }

  function getUrbanBasinWeight(ang) {
    const dNorth = Math.abs(angleDiff(ang, -1.32)); // North / Northeast / Northwest
    return 1.0 - smoothstep(0.95, 1.72, dNorth);
  }

  function sampleValleHeight(wx, wz) {
    const dx = wx - cx;
    const dz = wz - cz;
    const r = Math.hypot(dx, dz);
    const ang = Math.atan2(dz, dx);

    // 1) Seamless inner collar safely beneath El Bosque OBJ (1.05 ground) to conceal the gray plaque cliff
    const collarY = THREE.MathUtils.lerp(
      0.985,
      1.052,
      smoothstep(mapRadius * 0.94, mapRadius * 1.02, r)
    );
    if (r <= mapRadius * 1.015) return collarY;

    const outsideT = smoothstep(mapRadius * 1.01, mapRadius * 1.13, r);

    // 2) Carved Río Tiribí / Quebrada Méndez canyon along South/Southwest
    const riverArc = getRiverArcWeight(ang);
    const canyonR = getCanyonRadius(ang);
    const distToCanyon = Math.abs(r - canyonR);
    const canyonCarve = riverArc * (1.0 - smoothstep(1.3, 4.9, distToCanyon)) * 1.16;

    // 3) Close, dramatic Cerros del Valle Central tuned for the 38° isometric camera!
    // First lush green foothills start rising right at r = 1.26..1.52*R so they visibly frame
    // the horizon above the cloud cushion even during normal-zoom walking near the edge!
    const urbanWeight = getUrbanBasinWeight(ang);
    const nLarge = fbm2D(wx * 0.032 + 4.2, wz * 0.032 - 2.8, 4);
    const nDetail = fbm2D(wx * 0.075 - 7.1, wz * 0.075 + 5.4, 3);
    const ridgeWave = 1.0 - Math.abs(noise2D(wx * 0.042 + 11.0, wz * 0.042 + 3.0) * 2.0 - 1.0);

    // Near rolling foothills (visible even at close/mid zoom when near the perimeter!)
    const foothillStart = THREE.MathUtils.lerp(mapRadius * 1.28, mapRadius * 1.48, urbanWeight);
    const foothillRamp = smoothstep(foothillStart, mapRadius * 2.45, r);

    // Tall outer mountain chains (Cerros de Escazú / La Carpintera / Cordillera Central)
    const peakRamp = smoothstep(mapRadius * 1.85, mapRadius * 3.85, r);

    const escazuWeight = 1.0 - smoothstep(0.62, 1.42, Math.abs(angleDiff(ang, 2.22)));
    const carpinteraWeight = 1.0 - smoothstep(0.55, 1.35, Math.abs(angleDiff(ang, 0.52)));
    const cordilleraWeight = 1.0 - smoothstep(0.72, 1.58, Math.abs(angleDiff(ang, -1.78)));

    const foothillHeight = foothillRamp * (4.6 + 3.4 * nLarge + 1.8 * ridgeWave);
    const peakHeight =
      peakRamp *
      ((8.0 + escazuWeight * 12.5 + carpinteraWeight * 9.5 + cordilleraWeight * 9.0) *
        (0.46 + 0.54 * nLarge) +
        ridgeWave * 5.2);

    const terrainDetail = outsideT * (nDetail - 0.38) * (0.75 + 1.8 * foothillRamp);
    const outerRollOff = smoothstep(mapRadius * 4.9, mapRadius * 5.8, r);

    const rawY = collarY - canyonCarve * outsideT + foothillHeight + peakHeight + terrainDetail;
    return THREE.MathUtils.lerp(rawY, Math.max(4.5, rawY * 0.68), outerRollOff);
  }

  // =========================================================================
  // 1) CONTINUOUS VALLE CENTRAL TERRAIN SKIRT + CERROS (FIXED UPWARD WINDING!)
  // =========================================================================
  const radialSegs = 54;
  const angularSegs = 112;
  const rInner = mapRadius * 0.945;
  const rOuter = mapRadius * 5.85;

  const vertCount = (radialSegs + 1) * (angularSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices = [];

  // Match El Bosque's cUrbanBlock (0x8c9b84) right at the inner collar so the seam disappears!
  const cElBosqueMatch = new THREE.Color(0x83947b);
  const cParkLush = new THREE.Color(0x3f8446);
  const cCanyonDeep = new THREE.Color(0x1f522c);
  const cRiverBank = new THREE.Color(0x4b5c41);
  const cUrbanShelf = new THREE.Color(0x7c8e74);
  const cCoffeeHill = new THREE.Color(0x366d3e);
  const cSunlitPasture = new THREE.Color(0x4f894e);
  const cPeakForest = new THREE.Color(0x2f6347);
  const cPeakHaze = new THREE.Color(0x4d7785);
  const cFarHorizon = new THREE.Color(0x7ba2b8);
  const tmpCol = new THREE.Color();

  for (let ri = 0; ri <= radialSegs; ri++) {
    const t = ri / radialSegs;
    const r = THREE.MathUtils.lerp(rInner, rOuter, Math.pow(t, 1.58));
    for (let ai = 0; ai <= angularSegs; ai++) {
      const ang = (ai / angularSegs) * Math.PI * 2;
      const wx = cx + Math.cos(ang) * r;
      const wz = cz + Math.sin(ang) * r;
      const wy = sampleValleHeight(wx, wz);

      const idx = ri * (angularSegs + 1) + ai;
      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;

      const riverArc = getRiverArcWeight(ang);
      const urbanWeight = getUrbanBasinWeight(ang);
      const patch = fbm2D(wx * 0.058 + 2.0, wz * 0.058 - 1.5, 3);
      const seamBlend = smoothstep(mapRadius * 0.96, mapRadius * 1.18, r);

      // Start identical to El Bosque's olive urban ground, smoothly transitioning into rich Valle greens
      tmpCol.copy(cElBosqueMatch).lerp(cParkLush, seamBlend * (0.35 + 0.45 * patch));

      // Subtle urban valley shelf on N/E/NW so neighboring barrios feel anchored on real ground
      const urbanShelfMask = urbanWeight * (1.0 - smoothstep(mapRadius * 1.48, mapRadius * 2.15, r));
      tmpCol.lerp(cUrbanShelf, urbanShelfMask * 0.58);

      // Deep emerald canyon slopes along Río Tiribí
      if (wy < 0.98 && riverArc > 0.05) {
        const depthT = smoothstep(0.98, 0.12, wy);
        tmpCol.lerp(cCanyonDeep, depthT * 0.86);
        if (wy < 0.52) {
          tmpCol.lerp(cRiverBank, smoothstep(0.52, 0.16, wy) * 0.72);
        }
      }

      // Vibrant Costa Rican coffee-plantation & mountain greens on the foothills
      const hillColorT = smoothstep(1.6, 6.5, wy);
      tmpCol.lerp(patch > 0.52 ? cSunlitPasture : cCoffeeHill, hillColorT * 0.82);

      // Deeper cloud-forest & misty blue-green on high mountain peaks
      const midPeakT = smoothstep(7.5, 14.5, wy);
      tmpCol.lerp(cPeakForest, midPeakT * 0.52);
      const highPeakT = smoothstep(12.0, 23.0, wy);
      tmpCol.lerp(cPeakHaze, highPeakT * 0.62);

      // Soft aerial perspective at extreme distance
      const farDistT = smoothstep(mapRadius * 3.4, mapRadius * 5.65, r);
      tmpCol.lerp(cFarHorizon, farDistT * 0.55);

      colors[idx * 3] = tmpCol.r;
      colors[idx * 3 + 1] = tmpCol.g;
      colors[idx * 3 + 2] = tmpCol.b;
    }
  }

  // IMPORTANT: (a, b, c) and (b, d, c) produce +Y UPWARD normals in Three.js!
  for (let ri = 0; ri < radialSegs; ri++) {
    for (let ai = 0; ai < angularSegs; ai++) {
      const a = ri * (angularSegs + 1) + ai;
      const b = a + 1;
      const c = (ri + 1) * (angularSegs + 1) + ai;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const terrainGeom = new THREE.BufferGeometry();
  terrainGeom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  terrainGeom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeom.setIndex(indices);
  terrainGeom.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.93,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeom, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // =========================================================================
  // 2) RÍO TIRIBÍ WATER RIBBON + MOSSY RIVERBANK BOULDERS
  // =========================================================================
  const riverSegsU = 60;
  const riverSegsV = 6;
  const riverStartAng = 0.70;
  const riverEndAng = 3.18;
  const riverHalfWidth = 2.35;
  const riverY = 0.38;

  const rVertCount = (riverSegsU + 1) * (riverSegsV + 1);
  const rPos = new Float32Array(rVertCount * 3);
  const rUv = new Float32Array(rVertCount * 2);
  const rIdx = [];

  for (let ui = 0; ui <= riverSegsU; ui++) {
    const u = ui / riverSegsU;
    const ang = THREE.MathUtils.lerp(riverStartAng, riverEndAng, u);
    const centerR = getCanyonRadius(ang);
    const widthPulse = 0.84 + 0.28 * Math.sin(u * Math.PI * 3.0 + 0.4);
    for (let vi = 0; vi <= riverSegsV; vi++) {
      const v = vi / riverSegsV;
      const rr = centerR + (v - 0.5) * 2.0 * riverHalfWidth * widthPulse;
      const idx = ui * (riverSegsV + 1) + vi;
      rPos[idx * 3] = cx + Math.cos(ang) * rr;
      rPos[idx * 3 + 1] = riverY;
      rPos[idx * 3 + 2] = cz + Math.sin(ang) * rr;
      rUv[idx * 2] = u;
      rUv[idx * 2 + 1] = v;
    }
  }
  // For river (u=ang, v=r): (a, c, b) and (b, c, d) yield +Y upward normals
  for (let ui = 0; ui < riverSegsU; ui++) {
    for (let vi = 0; vi < riverSegsV; vi++) {
      const a = ui * (riverSegsV + 1) + vi;
      const b = a + 1;
      const c = (ui + 1) * (riverSegsV + 1) + vi;
      const d = c + 1;
      rIdx.push(a, c, b);
      rIdx.push(b, c, d);
    }
  }

  const riverGeom = new THREE.BufferGeometry();
  riverGeom.setAttribute("position", new THREE.BufferAttribute(rPos, 3));
  riverGeom.setAttribute("uv", new THREE.BufferAttribute(rUv, 2));
  riverGeom.setIndex(rIdx);
  riverGeom.computeVertexNormals();

  const riverMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(0x1c6987) },
      uShallowColor: { value: new THREE.Color(0x45a7bd) },
      uFoamColor: { value: new THREE.Color(0xdcf5fc) },
      uShimmerStrength: { value: 0.78 },
    },
    vertexShader: riverWaterVertexShader,
    fragmentShader: riverWaterFragmentShader,
    transparent: true,
    depthWrite: false,
  });
  const riverMesh = new THREE.Mesh(riverGeom, riverMat);
  riverMesh.renderOrder = 1;
  group.add(riverMesh);

  // Mossy volcanic riverbank boulders lining the Tiribí canyon banks
  const rockData = [];
  for (let i = 0; i < 95; i++) {
    const u = 0.04 + rng() * 0.92;
    const ang = THREE.MathUtils.lerp(riverStartAng, riverEndAng, u);
    const side = rng() > 0.5 ? 1 : -1;
    const centerR = getCanyonRadius(ang);
    const rr = centerR + side * (riverHalfWidth * (0.78 + rng() * 0.65));
    const wx = cx + Math.cos(ang) * rr;
    const wz = cz + Math.sin(ang) * rr;
    const wy = sampleValleHeight(wx, wz);
    rockData.push({
      x: wx,
      y: Math.max(riverY - 0.03, wy - 0.04),
      z: wz,
      sx: 0.28 + rng() * 0.45,
      sy: 0.16 + rng() * 0.24,
      sz: 0.26 + rng() * 0.42,
      rotY: rng() * Math.PI * 2,
    });
  }
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
  const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0.04 });
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockData.length);
  const rockDummy = new THREE.Object3D();
  const rockCol = new THREE.Color();
  rockData.forEach((rk, i) => {
    rockDummy.position.set(rk.x, rk.y, rk.z);
    rockDummy.rotation.set((rng() - 0.5) * 0.4, rk.rotY, (rng() - 0.5) * 0.4);
    rockDummy.scale.set(rk.sx, rk.sy, rk.sz);
    rockDummy.updateMatrix();
    rockMesh.setMatrixAt(i, rockDummy.matrix);
    rockCol.setHex(rng() > 0.45 ? 0x5c6659 : 0x4b564b);
    rockMesh.setColorAt(i, rockCol);
  });
  rockMesh.instanceMatrix.needsUpdate = true;
  if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
  group.add(rockMesh);

  // =========================================================================
  // 3) DENSE STREET-ALIGNED NEIGHBORING BARRIOS (EXTENDING EL BOSQUE ORGANICALLY)
  // =========================================================================
  const distantHouses = [];
  const blockStep = 1.02;
  const maxHouseR = mapRadius * 2.15;
  const gridSpan = Math.ceil(maxHouseR / blockStep);

  for (let iu = -gridSpan; iu <= gridSpan; iu++) {
    for (let iv = -gridSpan; iv <= gridSpan; iv++) {
      // Create natural Costa Rican street corridors every 4th row/column so houses form real blocks!
      if (Math.abs(iu) % 5 === 0 || Math.abs(iv) % 6 === 0) continue;

      const lu = iu * blockStep + (rng() - 0.5) * 0.28;
      const lv = iv * blockStep + (rng() - 0.5) * 0.28;
      const wx = cx + lu * cosS - lv * sinS;
      const wz = cz + lu * sinS + lv * cosS;

      const halfBox = mapRadius * 0.705;
      const insideMainMap = Math.abs(wx - cx) < halfBox && Math.abs(wz - cz) < halfBox;
      const r = Math.hypot(wx - cx, wz - cz);
      if (insideMainMap || r > maxHouseR) continue;

      const ang = Math.atan2(wz - cz, wx - cx);
      const riverArc = getRiverArcWeight(ang);
      const urbanWeight = getUrbanBasinWeight(ang);
      const wy = sampleValleHeight(wx, wz);

      // Keep river canyon floor & steep mountain peaks free of houses
      if (wy < 0.62 || wy > 9.5) continue;

      // Dense continuation on N/E/NW urban edges, cozy hillside neighborhoods on the far hills
      const distFade = 1.0 - smoothstep(mapRadius * 1.25, maxHouseR, r);
      const blockCluster = fbm2D(wx * 0.08 + 2.5, wz * 0.08 - 1.7, 2);
      const isNearUrban = r < mapRadius * 1.70 && (riverArc < 0.65 || wy > 0.82);
      const keepProb = isNearUrban
        ? 0.88 + 0.12 * urbanWeight
        : (0.50 + 0.42 * distFade) * (blockCluster > 0.36 ? 1.0 : 0.45);

      if (rng() > keepProb) continue;

      // Houses gradually feel slightly more stylized/compact as they climb the distant hills
      const farScale = THREE.MathUtils.lerp(1.0, 1.25, smoothstep(mapRadius * 1.2, maxHouseR, r));
      const isTwoStory = rng() < 0.22;
      distantHouses.push({
        x: wx,
        y: wy,
        z: wz,
        w: (0.62 + rng() * 0.54) * farScale,
        h: (isTwoStory ? 0.54 + rng() * 0.22 : 0.30 + rng() * 0.16) * farScale,
        d: (0.56 + rng() * 0.50) * farScale,
        rotY: -STREET_ANGLE + Math.floor(rng() * 4) * (Math.PI * 0.5),
      });
    }
  }

  let distantWindowMat = null;
  if (distantHouses.length > 0) {
    const wallGeo = new THREE.BoxGeometry(1, 1, 1);
    const wallMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.02 });
    const wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, distantHouses.length);

    const roofGeo = new THREE.ConeGeometry(0.76, 0.44, 4);
    roofGeo.rotateY(Math.PI * 0.25);
    const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.06 });
    const roofMesh = new THREE.InstancedMesh(roofGeo, roofMat, distantHouses.length);

    const winGeo = new THREE.BoxGeometry(0.76, 0.28, 1.04);
    distantWindowMat = new THREE.MeshStandardMaterial({
      color: 0x3b4958,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
      roughness: 0.35,
    });
    const winMesh = new THREE.InstancedMesh(winGeo, distantWindowMat, distantHouses.length);

    // Faithful San José / El Bosque palette (slightly softer than foreground so El Bosque stays focal)
    const wallPalette = [0xe4ddd2, 0xd8e2e8, 0xe8d9c6, 0xd8e2d3, 0xe5e0d7, 0xeadcd4];
    const roofPalette = [0xb3573f, 0x3f6e58, 0x627382, 0x9e543f, 0x4f765f, 0x7a5c4c];

    const dummy = new THREE.Object3D();
    const cTmp = new THREE.Color();

    distantHouses.forEach((h, i) => {
      dummy.position.set(h.x, h.y + h.h * 0.5 - 0.08, h.z);
      dummy.rotation.set(0, h.rotY, 0);
      dummy.scale.set(h.w, h.h, h.d);
      dummy.updateMatrix();
      wallMesh.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(wallPalette[Math.floor(rng() * wallPalette.length)]);
      wallMesh.setColorAt(i, cTmp);

      dummy.position.set(h.x, h.y + h.h + 0.12 - 0.08, h.z);
      dummy.scale.set(h.w * 1.09, 0.72, h.d * 1.09);
      dummy.updateMatrix();
      roofMesh.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(roofPalette[Math.floor(rng() * roofPalette.length)]);
      roofMesh.setColorAt(i, cTmp);

      dummy.position.set(h.x, h.y + h.h * 0.58 - 0.08, h.z);
      dummy.scale.set(h.w, h.h, h.d);
      dummy.updateMatrix();
      winMesh.setMatrixAt(i, dummy.matrix);
    });

    wallMesh.instanceMatrix.needsUpdate = true;
    if (wallMesh.instanceColor) wallMesh.instanceColor.needsUpdate = true;
    roofMesh.instanceMatrix.needsUpdate = true;
    if (roofMesh.instanceColor) roofMesh.instanceColor.needsUpdate = true;
    winMesh.instanceMatrix.needsUpdate = true;

    group.add(wallMesh, roofMesh, winMesh);
  }

  // =========================================================================
  // 4) MULTI-LAYERED COSTA RICAN PERIMETER FOREST & HILLSIDE GROVES
  // =========================================================================
  const perimeterTrees = [];
  const rimShrubs = [];

  // Ring A: Lush green rim belt hugging right around the circular transition (r = 0.98..1.25 * R)
  const rimSteps = 300;
  for (let i = 0; i < rimSteps; i++) {
    const ang = (i / rimSteps) * Math.PI * 2 + (rng() - 0.5) * 0.035;
    const urbanWeight = getUrbanBasinWeight(ang);
    const keepChance = urbanWeight > 0.45 ? 0.72 : 0.94;
    if (rng() > keepChance) continue;

    const r = mapRadius * (0.985 + rng() * 0.25);
    const wx = cx + Math.cos(ang) * r;
    const wz = cz + Math.sin(ang) * r;
    const wy = sampleValleHeight(wx, wz);
    if (wy < riverY + 0.16) continue;

    const spRoll = rng();
    const species =
      spRoll < 0.44
        ? "ficus"
        : spRoll < 0.70
        ? "roble_sabana"
        : spRoll < 0.86
        ? "poro"
        : "cipres";

    perimeterTrees.push({
      x: wx,
      y: wy - 0.06,
      z: wz,
      species,
      scale: 1.05 + rng() * 0.68,
    });

    if (rng() < 0.72) {
      const sr = mapRadius * (0.985 + rng() * 0.11);
      const sx = cx + Math.cos(ang + (rng() - 0.5) * 0.04) * sr;
      const sz = cz + Math.sin(ang + (rng() - 0.5) * 0.04) * sr;
      rimShrubs.push({
        x: sx,
        y: sampleValleHeight(sx, sz) + 0.04,
        z: sz,
        sx: 0.44 + rng() * 0.48,
        sy: 0.22 + rng() * 0.18,
        sz: 0.42 + rng() * 0.45,
        rotY: rng() * Math.PI * 2,
      });
    }
  }

  // Ring B: Hillside forests & mountain groves climbing the visible Cerros (r = 1.25..2.85 * R)
  const hillTreeAttempts = 540;
  for (let i = 0; i < hillTreeAttempts; i++) {
    const ang = rng() * Math.PI * 2;
    const riverArc = getRiverArcWeight(ang);
    const r = mapRadius * (1.25 + Math.pow(rng(), 0.95) * 1.65);
    const wx = cx + Math.cos(ang) * r;
    const wz = cz + Math.sin(ang) * r;
    const wy = sampleValleHeight(wx, wz);
    if (wy < riverY + 0.22 || wy > 16.5) continue;

    const groveNoise = fbm2D(wx * 0.072, wz * 0.072, 2);
    if (groveNoise < (riverArc > 0.3 ? 0.30 : 0.38)) continue;

    const spRoll = rng();
    const species =
      spRoll < 0.48
        ? "ficus"
        : spRoll < 0.76
        ? "cipres"
        : spRoll < 0.90
        ? "roble_sabana"
        : "poro";

    perimeterTrees.push({
      x: wx,
      y: wy - 0.10,
      z: wz,
      species,
      scale: 1.35 + rng() * 1.15,
    });
  }

  if (rimShrubs.length > 0) {
    const shrubGeo = new THREE.DodecahedronGeometry(0.42, 1);
    const shrubMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02 });
    const shrubMesh = new THREE.InstancedMesh(shrubGeo, shrubMat, rimShrubs.length);
    const sDummy = new THREE.Object3D();
    const sCol = new THREE.Color();
    const shrubPalette = [0x2a6933, 0x357a3c, 0x245c2c, 0x3f8443];
    rimShrubs.forEach((sh, i) => {
      sDummy.position.set(sh.x, sh.y, sh.z);
      sDummy.rotation.set(0, sh.rotY, 0);
      sDummy.scale.set(sh.sx, sh.sy, sh.sz);
      sDummy.updateMatrix();
      shrubMesh.setMatrixAt(i, sDummy.matrix);
      sCol.setHex(shrubPalette[Math.floor(rng() * shrubPalette.length)]);
      shrubMesh.setColorAt(i, sCol);
    });
    shrubMesh.instanceMatrix.needsUpdate = true;
    if (shrubMesh.instanceColor) shrubMesh.instanceColor.needsUpdate = true;
    group.add(shrubMesh);
  }

  if (perimeterTrees.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.025, 0.044, 0.36, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x624632, roughness: 0.94 });
    const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, perimeterTrees.length);

    const broadTrees = perimeterTrees.filter((t) => t.species !== "cipres");
    const cipresTrees = perimeterTrees.filter((t) => t.species === "cipres");
    const flowerTrees = perimeterTrees.filter(
      (t) => t.species === "roble_sabana" || t.species === "poro"
    );

    const canopyGeo = new THREE.DodecahedronGeometry(0.22, 1);
    const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02 });
    const canopyMesh =
      broadTrees.length > 0
        ? new THREE.InstancedMesh(canopyGeo, canopyMat, broadTrees.length)
        : null;

    const cipresGeo = new THREE.ConeGeometry(0.14, 0.48, 7);
    const cipresMat = new THREE.MeshStandardMaterial({ color: 0x1c512e, roughness: 0.9 });
    const cipresMesh =
      cipresTrees.length > 0
        ? new THREE.InstancedMesh(cipresGeo, cipresMat, cipresTrees.length)
        : null;

    const blossomGeo = new THREE.DodecahedronGeometry(0.14, 0);
    const blossomMat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const blossomMesh =
      flowerTrees.length > 0
        ? new THREE.InstancedMesh(blossomGeo, blossomMat, flowerTrees.length)
        : null;

    const dummy = new THREE.Object3D();
    const cTmp = new THREE.Color();
    let bIdx = 0;
    let cIdx = 0;
    let fIdx = 0;

    perimeterTrees.forEach((t, i) => {
      const s = t.scale * 0.96;
      const h = 0.36 * s;
      dummy.position.set(t.x, t.y + h * 0.5, t.z);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(i, dummy.matrix);

      if (t.species === "cipres" && cipresMesh) {
        dummy.position.set(t.x, t.y + h * 0.96, t.z);
        dummy.scale.set(s, s * 1.16, s);
        dummy.updateMatrix();
        cipresMesh.setMatrixAt(cIdx++, dummy.matrix);
      } else if (canopyMesh) {
        const widen = t.species === "ficus" ? 1.38 : 1.12;
        dummy.position.set(t.x, t.y + h + 0.08 * s, t.z);
        dummy.scale.set(s * widen, s * 0.82, s * widen);
        dummy.updateMatrix();
        canopyMesh.setMatrixAt(bIdx, dummy.matrix);

        if (t.species === "ficus") cTmp.setHex(rng() > 0.4 ? 0x205b2c : 0x2a6d34);
        else if (t.species === "roble_sabana") cTmp.setHex(0x3a8343);
        else cTmp.setHex(0x307237);
        canopyMesh.setColorAt(bIdx, cTmp);
        bIdx++;

        if (blossomMesh && (t.species === "roble_sabana" || t.species === "poro")) {
          dummy.position.set(t.x + 0.025 * s, t.y + h + 0.19 * s, t.z - 0.02 * s);
          dummy.scale.set(s * 1.12, s * 0.66, s * 1.12);
          dummy.updateMatrix();
          blossomMesh.setMatrixAt(fIdx, dummy.matrix);
          cTmp.setHex(
            t.species === "roble_sabana" ? (rng() > 0.28 ? 0xf472b6 : 0xfce7f3) : 0xf97316
          );
          blossomMesh.setColorAt(fIdx, cTmp);
          fIdx++;
        }
      }
    });

    trunkMesh.instanceMatrix.needsUpdate = true;
    if (canopyMesh) {
      canopyMesh.instanceMatrix.needsUpdate = true;
      if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
    }
    if (cipresMesh) cipresMesh.instanceMatrix.needsUpdate = true;
    if (blossomMesh) {
      blossomMesh.instanceMatrix.needsUpdate = true;
      if (blossomMesh.instanceColor) blossomMesh.instanceColor.needsUpdate = true;
    }

    group.add(trunkMesh);
    if (canopyMesh) group.add(canopyMesh);
    if (cipresMesh) group.add(cipresMesh);
    if (blossomMesh) group.add(blossomMesh);
  }

  // =========================================================================
  // 5) PERMANENT 3D CLOUD-PUFF BORDER RING (MATCHES FOG OF WAR AESTHETIC!)
  //    + SOFT RADIAL MIST VEIL SO THE CIRCULAR STREET CUT DISAPPEARS COMPLETELY
  // =========================================================================
  const mistMaterials = [];
  const mistSize = mapRadius * 10.6;
  const mistConfigs = [
    { y: 1.40, opacity: 0.54, scale: 9.2, drift: new THREE.Vector2(0.012, 0.007) },
    { y: 1.92, opacity: 0.38, scale: 6.2, drift: new THREE.Vector2(-0.009, 0.011) },
  ];

  mistConfigs.forEach((cfg, idx) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uCenter: { value: new THREE.Vector2(cx, cz) },
        uMapRadius: { value: mapRadius },
        uTime: { value: 0 },
        uDrift: { value: cfg.drift },
        uOpacity: { value: cfg.opacity },
        uNoiseScale: { value: cfg.scale },
        uColorLight: { value: new THREE.Color(0xf6fbff) },
        uColorShade: { value: new THREE.Color(0xd2e7f5) },
      },
      vertexShader: horizonMistVertexShader,
      fragmentShader: horizonMistFragmentShader,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(mistSize, mistSize), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(cx, cfg.y, cz);
    mesh.renderOrder = 2 + idx;
    group.add(mesh);
    mistMaterials.push(mat);
  });

  // Pillowy 3D cumulus cloud sea extending from the circular seam (r = 0.96*R) all the way out
  // across the entire outer valley (r = 3.35*R) so ZERO bare green patches appear beyond the map,
  // while taller mountain ridges and nighttime Valle Central lights rise above the cloud sea!
  const borderPuffs = [];
  const ringConfigs = [
    { count: 150, rMin: 0.965, rMax: 1.12, yMin: 1.46, yMax: 1.82, sMin: 0.90, sMax: 1.42 },
    { count: 165, rMin: 1.10, rMax: 1.38, yMin: 1.58, yMax: 2.10, sMin: 1.18, sMax: 1.88 },
    { count: 180, rMin: 1.34, rMax: 1.85, yMin: 1.80, yMax: 2.65, sMin: 1.65, sMax: 2.65 },
    { count: 175, rMin: 1.80, rMax: 2.55, yMin: 2.10, yMax: 3.40, sMin: 2.35, sMax: 3.65 },
    { count: 140, rMin: 2.48, rMax: 3.45, yMin: 2.60, yMax: 4.50, sMin: 3.10, sMax: 4.70 },
  ];

  ringConfigs.forEach((rc) => {
    for (let i = 0; i < rc.count; i++) {
      const ang = (i / rc.count) * Math.PI * 2 + (rng() - 0.5) * 0.09;
      const r = mapRadius * (rc.rMin + rng() * (rc.rMax - rc.rMin));
      const wx = cx + Math.cos(ang) * r;
      const wz = cz + Math.sin(ang) * r;
      const groundY = sampleValleHeight(wx, wz);

      // Hug low over the valley floor & foothills, letting tall mountain peaks poke cleanly above the clouds
      const targetY =
        groundY > 7.0
          ? Math.min(groundY * 0.72, rc.yMax + 2.2)
          : Math.max(rc.yMin + rng() * (rc.yMax - rc.yMin), groundY + 0.35);

      borderPuffs.push({
        x: wx,
        y: targetY,
        z: wz,
        scale: rc.sMin + rng() * (rc.sMax - rc.sMin),
        rotY: rng() * Math.PI * 2,
        phase: rng() * Math.PI * 2,
      });
    }
  });

  const borderPuffGeo = new THREE.SphereGeometry(0.76, 10, 8);
  borderPuffGeo.scale(1.24, 0.38, 1.16);
  const borderPuffMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xe0f2fe),
    emissiveIntensity: 0.26,
    roughness: 0.96,
    metalness: 0.0,
    transparent: true,
    opacity: 0.64,
    depthWrite: false,
  });
  const borderPuffMesh = new THREE.InstancedMesh(borderPuffGeo, borderPuffMat, borderPuffs.length);
  borderPuffMesh.renderOrder = 5;
  group.add(borderPuffMesh);

  // High drifting valley clouds floating softly past the mountain peaks
  const valleyClouds = [];
  const cloudCount = 26;
  for (let i = 0; i < cloudCount; i++) {
    const ang = (i / cloudCount) * Math.PI * 2 + (rng() - 0.5) * 0.25;
    const dist = mapRadius * (1.75 + rng() * 1.75);
    valleyClouds.push({
      ang,
      dist,
      speed: (0.004 + rng() * 0.007) * (rng() > 0.5 ? 1 : -1),
      baseY: 7.2 + rng() * 5.2,
      scaleX: 2.8 + rng() * 2.8,
      scaleY: 0.55 + rng() * 0.42,
      scaleZ: 2.1 + rng() * 2.2,
      phase: rng() * Math.PI * 2,
    });
  }

  const vCloudGeo = new THREE.SphereGeometry(1.0, 9, 7);
  const vCloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xdbeefe),
    emissiveIntensity: 0.22,
    roughness: 0.98,
    metalness: 0.0,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const valleyCloudMesh = new THREE.InstancedMesh(vCloudGeo, vCloudMat, cloudCount);
  valleyCloudMesh.renderOrder = 6;
  group.add(valleyCloudMesh);

  // =========================================================================
  // 6) VALLE CENTRAL HILLSIDE NIGHT LIGHTS (ESCAZÚ / DESAMPARADOS / BARVA)
  // =========================================================================
  const lightPositions = [];
  const lightColors = [];
  const lightSizes = [];
  const lightPhases = [];
  const warmPalette = [
    new THREE.Color(0xffdc8f),
    new THREE.Color(0xffb85c),
    new THREE.Color(0xfff3cc),
    new THREE.Color(0xff9f45),
  ];

  const lightAttempts = 1900;
  for (let i = 0; i < lightAttempts && lightSizes.length < 680; i++) {
    const ang = rng() * Math.PI * 2;
    const r = mapRadius * (1.18 + Math.pow(rng(), 0.85) * 2.35);
    const wx = cx + Math.cos(ang) * r;
    const wz = cz + Math.sin(ang) * r;
    const wy = sampleValleHeight(wx, wz);

    if (wy < 1.1 || wy > 16.5) continue;

    const townCluster = fbm2D(wx * 0.068 + 9.2, wz * 0.068 - 4.4, 3);
    if (townCluster < 0.43) continue;

    lightPositions.push(wx, wy + 0.36 + rng() * 0.35, wz);
    const col = warmPalette[Math.floor(rng() * warmPalette.length)];
    lightColors.push(col.r, col.g, col.b);
    lightSizes.push(2.9 + rng() * 3.5);
    lightPhases.push(rng() * Math.PI * 2);
  }

  const lightsGeom = new THREE.BufferGeometry();
  lightsGeom.setAttribute("position", new THREE.Float32BufferAttribute(lightPositions, 3));
  lightsGeom.setAttribute("aColor", new THREE.Float32BufferAttribute(lightColors, 3));
  lightsGeom.setAttribute("aSize", new THREE.Float32BufferAttribute(lightSizes, 1));
  lightsGeom.setAttribute("aPhase", new THREE.Float32BufferAttribute(lightPhases, 1));

  const cityLightsMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.0 },
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader: cityLightsVertexShader,
    fragmentShader: cityLightsFragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const cityLightsPoints = new THREE.Points(lightsGeom, cityLightsMat);
  cityLightsPoints.visible = false;
  cityLightsPoints.renderOrder = 8;
  group.add(cityLightsPoints);

  // =========================================================================
  // 7) FRONTERA DE PATRULLA: DIEGETIC SCOUT PIONEER POSTS AT PERIMETER EXITS
  // =========================================================================
  const frontierPennants = [];
  const frontierLanternMats = [];

  if (roadGrid && typeof worldToNavGrid === "function") {
    const exitSpots = [];
    const scanRadius = mapRadius * 0.895;
    const sampleSteps = 120;

    for (let i = 0; i < sampleSteps; i++) {
      const ang = (i / sampleSteps) * Math.PI * 2;
      const wx = cx + Math.cos(ang) * scanRadius;
      const wz = cz + Math.sin(ang) * scanRadius;
      const { gx, gz } = worldToNavGrid(wx, wz);
      if (gx < 2 || gx >= NAV_RES - 2 || gz < 2 || gz >= NAV_RES - 2) continue;

      if (roadGrid[gz * NAV_RES + gx] !== 1) continue;
      if (exitSpots.some((s) => Math.hypot(s.x - wx, s.z - wz) < 5.6)) continue;

      const tangX = -Math.sin(ang);
      const tangZ = Math.cos(ang);
      let postX = wx + tangX * 0.42;
      let postZ = wz + tangZ * 0.42;
      const pCheck = worldToNavGrid(postX, postZ);
      if (
        pCheck.gx >= 1 &&
        pCheck.gx < NAV_RES - 1 &&
        pCheck.gz >= 1 &&
        pCheck.gz < NAV_RES - 1 &&
        roadGrid[pCheck.gz * NAV_RES + pCheck.gx] === 1
      ) {
        postX = wx - tangX * 0.46;
        postZ = wz - tangZ * 0.46;
      }

      exitSpots.push({ x: postX, z: postZ, ang });
      if (exitSpots.length >= 9) break;
    }

    const branchPennantColors = [0xfacc15, 0x22c55e, 0x3b82f6, 0xef4444];
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6f4726, roughness: 0.92 });
    const lashingMat = new THREE.MeshStandardMaterial({ color: 0xd6c39c, roughness: 0.95 });
    const plaqueMat = new THREE.MeshStandardMaterial({ color: 0xdeb887, roughness: 0.88 });

    const poleGeo = new THREE.CylinderGeometry(0.022, 0.028, 0.56, 6);
    const braceGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.34, 5);
    const knotGeo = new THREE.TorusGeometry(0.026, 0.009, 5, 10);
    const signGeo = new THREE.BoxGeometry(0.24, 0.09, 0.024);
    const lanternGeo = new THREE.SphereGeometry(0.036, 7, 6);

    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0.075);
    flagShape.lineTo(0.24, 0.0);
    flagShape.lineTo(0, -0.075);
    flagShape.closePath();
    const flagGeo = new THREE.ShapeGeometry(flagShape);

    const scarf = typeof getGroupScarfColors === "function" ? getGroupScarfColors() : null;

    exitSpots.forEach((spot, idx) => {
      const postGroup = new THREE.Group();
      const gy =
        typeof getWalkableGroundY === "function"
          ? getWalkableGroundY(spot.x, spot.z)
          : 1.08;
      postGroup.position.set(spot.x, gy, spot.z);
      postGroup.rotation.y = Math.atan2(cx - spot.x, cz - spot.z);

      const pole = new THREE.Mesh(poleGeo, woodMat);
      pole.position.y = 0.28;
      pole.castShadow = true;
      postGroup.add(pole);

      const brace = new THREE.Mesh(braceGeo, woodMat);
      brace.position.set(0.09, 0.14, 0);
      brace.rotation.z = 0.52;
      postGroup.add(brace);

      const lashing = new THREE.Mesh(knotGeo, lashingMat);
      lashing.position.set(0, 0.38, 0);
      lashing.rotation.x = Math.PI * 0.5;
      postGroup.add(lashing);

      const sign = new THREE.Mesh(signGeo, plaqueMat);
      sign.position.set(0.08, 0.34, 0.02);
      postGroup.add(sign);

      const flagColor =
        idx % 2 === 0 && scarf && scarf.primary
          ? new THREE.Color(scarf.primary)
          : new THREE.Color(branchPennantColors[idx % branchPennantColors.length]);
      const flagMat = new THREE.MeshStandardMaterial({
        color: flagColor,
        roughness: 0.72,
        side: THREE.DoubleSide,
      });
      const pennant = new THREE.Mesh(flagGeo, flagMat);
      pennant.position.set(0.018, 0.48, 0);
      postGroup.add(pennant);
      frontierPennants.push({ mesh: pennant, phase: idx * 1.15 });

      const lanternMat = new THREE.MeshStandardMaterial({
        color: 0xffe4a8,
        emissive: new THREE.Color(0xffb347),
        emissiveIntensity: 0.15,
        roughness: 0.4,
      });
      const lantern = new THREE.Mesh(lanternGeo, lanternMat);
      lantern.position.set(0, 0.58, 0);
      postGroup.add(lantern);
      frontierLanternMats.push(lanternMat);

      group.add(postGroup);
    });
  }

  // =========================================================================
  // DAY / DUSK / NIGHT SYNCHRONIZATION
  // =========================================================================
  function setTimeOfDay(mode) {
    if (mode === "dusk") {
      mistMaterials[0].uniforms.uColorLight.value.setHex(0xfcd2b5);
      mistMaterials[0].uniforms.uColorShade.value.setHex(0xd99b86);
      mistMaterials[0].uniforms.uOpacity.value = 0.48;
      mistMaterials[1].uniforms.uColorLight.value.setHex(0xf5c1a4);
      mistMaterials[1].uniforms.uColorShade.value.setHex(0xc98c84);
      mistMaterials[1].uniforms.uOpacity.value = 0.34;

      borderPuffMat.color.setHex(0xffe1cb);
      borderPuffMat.emissive.setHex(0xf09f7d);
      borderPuffMat.emissiveIntensity = 0.34;
      borderPuffMat.opacity = 0.62;

      vCloudMat.color.setHex(0xffdfc9);
      vCloudMat.emissive.setHex(0xf09f7d);
      vCloudMat.emissiveIntensity = 0.30;
      vCloudMat.opacity = 0.38;

      riverMat.uniforms.uDeepColor.value.setHex(0x4b4259);
      riverMat.uniforms.uShallowColor.value.setHex(0xc9826f);
      riverMat.uniforms.uFoamColor.value.setHex(0xffdab8);
      riverMat.uniforms.uShimmerStrength.value = 0.92;

      if (distantWindowMat) {
        distantWindowMat.emissive.setHex(0xffb44c);
        distantWindowMat.emissiveIntensity = 0.85;
      }
      cityLightsPoints.visible = true;
      cityLightsMat.uniforms.uOpacity.value = 0.72;
      frontierLanternMats.forEach((m) => {
        m.emissiveIntensity = 1.8;
      });
    } else if (mode === "night") {
      mistMaterials[0].uniforms.uColorLight.value.setHex(0x243b63);
      mistMaterials[0].uniforms.uColorShade.value.setHex(0x13223d);
      mistMaterials[0].uniforms.uOpacity.value = 0.42;
      mistMaterials[1].uniforms.uColorLight.value.setHex(0x1c3054);
      mistMaterials[1].uniforms.uColorShade.value.setHex(0x0f1b33);
      mistMaterials[1].uniforms.uOpacity.value = 0.30;

      borderPuffMat.color.setHex(0x3a547d);
      borderPuffMat.emissive.setHex(0x1e3254);
      borderPuffMat.emissiveIntensity = 0.30;
      borderPuffMat.opacity = 0.50;

      vCloudMat.color.setHex(0x3a5278);
      vCloudMat.emissive.setHex(0x1c2c4d);
      vCloudMat.emissiveIntensity = 0.22;
      vCloudMat.opacity = 0.26;

      riverMat.uniforms.uDeepColor.value.setHex(0x0d1c36);
      riverMat.uniforms.uShallowColor.value.setHex(0x23426b);
      riverMat.uniforms.uFoamColor.value.setHex(0x96c0f0);
      riverMat.uniforms.uShimmerStrength.value = 0.68;

      if (distantWindowMat) {
        distantWindowMat.emissive.setHex(0xffcf6e);
        distantWindowMat.emissiveIntensity = 1.55;
      }
      cityLightsPoints.visible = true;
      cityLightsMat.uniforms.uOpacity.value = 1.0;
      frontierLanternMats.forEach((m) => {
        m.emissiveIntensity = 3.0;
      });
    } else {
      mistMaterials[0].uniforms.uColorLight.value.setHex(0xf6fbff);
      mistMaterials[0].uniforms.uColorShade.value.setHex(0xd2e7f5);
      mistMaterials[0].uniforms.uOpacity.value = 0.48;
      mistMaterials[1].uniforms.uColorLight.value.setHex(0xf2f9ff);
      mistMaterials[1].uniforms.uColorShade.value.setHex(0xc8e0f0);
      mistMaterials[1].uniforms.uOpacity.value = 0.34;

      borderPuffMat.color.setHex(0xffffff);
      borderPuffMat.emissive.setHex(0xe0f2fe);
      borderPuffMat.emissiveIntensity = 0.26;
      borderPuffMat.opacity = 0.64;

      vCloudMat.color.setHex(0xffffff);
      vCloudMat.emissive.setHex(0xdbeefe);
      vCloudMat.emissiveIntensity = 0.22;
      vCloudMat.opacity = 0.38;

      riverMat.uniforms.uDeepColor.value.setHex(0x1c6987);
      riverMat.uniforms.uShallowColor.value.setHex(0x45a7bd);
      riverMat.uniforms.uFoamColor.value.setHex(0xdcf5fc);
      riverMat.uniforms.uShimmerStrength.value = 0.78;

      if (distantWindowMat) {
        distantWindowMat.emissive.setHex(0x000000);
        distantWindowMat.emissiveIntensity = 0;
      }
      cityLightsPoints.visible = false;
      cityLightsMat.uniforms.uOpacity.value = 0.0;
      frontierLanternMats.forEach((m) => {
        m.emissiveIntensity = 0.15;
      });
    }
  }

  // =========================================================================
  // PER-FRAME ANIMATION
  // =========================================================================
  const cloudDummy = new THREE.Object3D();

  function update(dt, elapsed) {
    for (let i = 0; i < mistMaterials.length; i++) {
      mistMaterials[i].uniforms.uTime.value = elapsed;
    }
    riverMat.uniforms.uTime.value = elapsed;
    if (cityLightsPoints.visible) {
      cityLightsMat.uniforms.uTime.value = elapsed;
    }

    // Gentle living breathing & drift on the permanent 3D cloud-puff border ring
    for (let i = 0; i < borderPuffs.length; i++) {
      const p = borderPuffs[i];
      const driftX = Math.sin(elapsed * 0.22 + p.phase) * 0.20;
      const driftY = Math.cos(elapsed * 0.38 + p.phase) * 0.08;
      cloudDummy.position.set(p.x + driftX, p.y + driftY, p.z);
      cloudDummy.rotation.set(0, p.rotY + elapsed * 0.03, 0);
      cloudDummy.scale.setScalar(p.scale);
      cloudDummy.updateMatrix();
      borderPuffMesh.setMatrixAt(i, cloudDummy.matrix);
    }
    borderPuffMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < valleyClouds.length; i++) {
      const c = valleyClouds[i];
      c.ang += c.speed * dt;
      const wx = cx + Math.cos(c.ang) * c.dist;
      const wz = cz + Math.sin(c.ang) * c.dist;
      const wy = c.baseY + Math.sin(elapsed * 0.35 + c.phase) * 0.22;
      cloudDummy.position.set(wx, wy, wz);
      cloudDummy.rotation.set(0, -c.ang + Math.PI * 0.5, 0);
      cloudDummy.scale.set(c.scaleX, c.scaleY, c.scaleZ);
      cloudDummy.updateMatrix();
      valleyCloudMesh.setMatrixAt(i, cloudDummy.matrix);
    }
    valleyCloudMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < frontierPennants.length; i++) {
      const p = frontierPennants[i];
      p.mesh.rotation.y = Math.sin(elapsed * 3.1 + p.phase) * 0.22;
    }
  }

  update(0, 0);
  setTimeOfDay("day");

  if (scene) {
    scene.add(group);
  }

  return {
    group,
    setTimeOfDay,
    update,
    sampleValleHeight,
  };
}
