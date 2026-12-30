import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import { createSeededRng } from "./geometry.js";
import { isCoarsePointerDevice } from "./sceneSetup.js";
import {
  WORLD_PALETTE,
  clampAlbedoHex,
  getContactShadowPlaneGeo,
  getContactShadowMaterial,
} from "./artDirection.js";
import { getRoofCorrugatedMaps, getStuccoFacadeMaps } from "./proceduralTextures.js";
import {
  TROPICAL_CANOPY_PALETTE,
  createClusteredCanopyGeometry,
  getSharedFoliageMaterial,
} from "./costaRicanFlora.js";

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

function createSoftCrossHaloTexture() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 1, size * 0.5, size * 0.5, size * 0.48);
  grad.addColorStop(0.0, "rgba(255, 240, 190, 0.58)");
  grad.addColorStop(0.32, "rgba(255, 224, 152, 0.24)");
  grad.addColorStop(0.68, "rgba(255, 200, 120, 0.06)");
  grad.addColorStop(1.0, "rgba(255, 190, 110, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function applyStylizedCanopyShading(
  geo,
  {
    centerYOffset = -0.15,
    normalBlend = 0.78,
    bottomTint = [0.72, 0.78, 0.80],
    topTint = [1.10, 1.09, 0.94],
  } = {}
) {
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const spanY = Math.max(1e-4, maxY - minY);
  const centerY = minY + spanY * (0.5 + centerYOffset);
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const sx = x;
    const sy = y - centerY;
    const sz = z;
    const sLen = Math.hypot(sx, sy, sz) || 1;
    const bx = norm.getX(i) * (1 - normalBlend) + (sx / sLen) * normalBlend;
    const by = norm.getY(i) * (1 - normalBlend) + (sy / sLen) * normalBlend;
    const bz = norm.getZ(i) * (1 - normalBlend) + (sz / sLen) * normalBlend;
    const bLen = Math.hypot(bx, by, bz) || 1;
    norm.setXYZ(i, bx / bLen, by / bLen, bz / bLen);

    const t = THREE.MathUtils.clamp((y - minY) / spanY, 0, 1);
    const s = t * t * (3 - 2 * t);
    colors[i * 3] = bottomTint[0] + (topTint[0] - bottomTint[0]) * s;
    colors[i * 3 + 1] = bottomTint[1] + (topTint[1] - bottomTint[1]) * s;
    colors[i * 3 + 2] = bottomTint[2] + (topTint[2] - bottomTint[2]) * s;
  }
  norm.needsUpdate = true;
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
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

    // Zero mist over playable neighborhood; soft valley haze frames the outer perimeter
    float innerRamp = smoothstep(1.06, 1.38, rNorm);
    float outerFade = 1.0 - smoothstep(2.85, 4.25, rNorm);
    float ringMask = innerRamp * outerFade;
    if (ringMask < 0.004) discard;

    vec2 uv = rel / (uMapRadius * 2.8);
    float n1 = fbm(uv * uNoiseScale + uDrift * uTime);
    float n2 = fbm(uv * (uNoiseScale * 0.55) - uDrift * (uTime * 0.65));
    float billow = smoothstep(0.18, 0.82, n1 * 0.62 + n2 * 0.38);

    vec3 col = mix(uColorShade, uColorLight, billow);
    float alpha = ringMask * uOpacity * (0.48 + 0.52 * billow);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.44));
  }
`;

// Vivid twinkling bokeh lights for Valle Central hillside pueblitos & winding lit mountain roads at dusk & night
const cityLightsVertexShader = `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSteady;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vColor = aColor;
    float pulse = 0.78 + 0.22 * sin(uTime * 1.85 + aPhase);
    vTwinkle = mix(pulse, 0.94 + 0.06 * sin(uTime * 1.1 + aPhase), aSteady);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(aSize * uPixelRatio * (88.0 / max(-mvPos.z, 1.0)), 2.5, 14.5);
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
    float core = exp(-d * d * 14.0);
    float halo = smoothstep(0.5, 0.0, d) * 0.58;
    float alpha = (core + halo) * uOpacity * vTwinkle;
    gl_FragColor = vec4(vColor * (1.12 + core * 0.68), alpha);
  }
`;

// Strict radial guard keeping distant horizon houses outside the entire circular El Bosque GLB perimeter
export function isDistantHouseOutsideMainMap(wx, wz, cx = 0, cz = 0, mapRadius = 21, marginMult = 1.045) {
  return Math.hypot(wx - cx, wz - cz) >= mapRadius * marginMult;
}

// Geography helpers (World -Z = North, +X = East, +Z = South, -X = West)
// Places Río Tiribí canyon cleanly just south of Av. 68 / the end of Bulevar C. 39
// (strictly outside mapRadius so zero water clips into neighborhood houses or curbs!)
function getCanyonRadius(ang, mapRadius) {
  const pullIn = getRiverArcWeight(ang);
  const base = mapRadius * (1.28 + 0.06 * Math.sin(ang * 3.0 + 0.65) + 0.03 * Math.cos(ang * 5.0));
  const nearRimTarget = mapRadius * 1.155; // Water edge stays >= ~22.15 > mapRadius (21.0)
  return THREE.MathUtils.lerp(base, nearRimTarget, pullIn * 0.85);
}

function getRiverArcWeight(ang) {
  const d = Math.abs(angleDiff(ang, 1.88)); // South / Southwest Tiribí canyon right behind C. 39 & Av. 68
  return 1.0 - smoothstep(0.68, 1.18, d);
}

function getUrbanBasinWeight(ang) {
  const dNorth = Math.abs(angleDiff(ang, -1.20)); // North / Northeast urban corridor
  return 1.0 - smoothstep(0.92, 1.65, dNorth);
}

/**
 * Pure directional Costa Rican Valle Central terrain & mountain profile viewed from San Francisco de Dos Ríos:
 * - NORTH (-Z): Wide Macizo Barva shield + Guararí/Delicias massif + Cerro Chompipe (Braulio Carrillo deep forest)
 * - EAST (+X): Rolling lush Cartago hills + Cerro de la Carpintera + eastern ridges toward Irazú
 * - WEST (-X): Steep lush green Cerros de Escazú + triangular Cerro Pico Blanco peak (ZERO exposed gray rock)
 * - SOUTH (+Z): Lower open rolling green hills descending toward Desamparados / Southern Valle Central
 */
export function sampleValleCentralProfile(wx, wz, cx = 0, cz = 0, mapRadius = 21) {
  const dx = wx - cx;
  const dz = wz - cz;
  const r = Math.hypot(dx, dz);
  const ang = Math.atan2(dz, dx);

  // Seamless collar under the outer GLB curb (0.94..1.02 * R)
  const collarY = THREE.MathUtils.lerp(
    0.99,
    1.055,
    smoothstep(mapRadius * 0.94, mapRadius * 1.02, r)
  );
  if (r <= mapRadius * 1.015) {
    return {
      y: collarY,
      northWeight: 0,
      eastWeight: 0,
      westWeight: 0,
      southWeight: 0,
      picoBlancoWeight: 0,
      chompipeWeight: 0,
      alajuelitaWeight: 0,
    };
  }

  const outsideT = smoothstep(mapRadius * 1.01, mapRadius * 1.15, r);

  // No outer canyon trench so SW/S surroundings match the rest of the neighborhood
  const canyonCarve = 0;

  // Multi-scale organic ridges & valley undulations
  const nLarge = fbm2D(wx * 0.025 + 4.2, wz * 0.025 - 2.8, 4);
  const nMed = fbm2D(wx * 0.052 - 3.4, wz * 0.052 + 6.1, 3);
  const nDetail = fbm2D(wx * 0.084 - 7.1, wz * 0.084 + 5.4, 3);
  const ridgeWave = 1.0 - Math.abs(noise2D(wx * 0.032 + 11.0, wz * 0.032 + 3.0) * 2.0 - 1.0);
  const ridgeCross = 1.0 - Math.abs(noise2D(wx * 0.044 - 5.2, wz * 0.044 + 9.4) * 2.0 - 1.0);

  // Smooth partition-of-unity cardinal weights (-Z = North, +X = East, +Z = South, -X = West)
  const invR = 1.0 / Math.max(r, 1e-4);
  const nRaw = Math.pow(Math.max(0, -dz * invR), 1.6);
  const eRaw = Math.pow(Math.max(0, dx * invR), 1.6);
  const sRaw = Math.pow(Math.max(0, dz * invR), 1.6);
  const wRaw = Math.pow(Math.max(0, -dx * invR), 1.6);
  const wSum = nRaw + eRaw + sRaw + wRaw || 1.0;
  const northWeight = nRaw / wSum;
  const eastWeight = eRaw / wSum;
  const southWeight = sRaw / wSum;
  const westWeight = wRaw / wSum;

  // Spacious Valle Central foothills starting farther outward so horizon breathes naturally
  const urbanWeight = getUrbanBasinWeight(ang);
  const foothillStart = THREE.MathUtils.lerp(mapRadius * 1.44, mapRadius * 1.66, urbanWeight * 0.75);
  const foothillRamp = smoothstep(foothillStart, mapRadius * 2.85, r);
  const foothillAmp = THREE.MathUtils.lerp(4.6, 3.0, southWeight * 0.68);
  const foothillHeight = foothillRamp * (foothillAmp + 2.5 * nLarge + 1.45 * ridgeWave);

  // Farther, grander outer mountain belt (always lush green & mountainous across all 4 quadrants)
  const mountainBelt = smoothstep(mapRadius * 2.05, mapRadius * 4.45, r);
  const farChain = smoothstep(mapRadius * 3.05, mapRadius * 5.25, r);

  // 1) NORTH: Broad wide distant Macizo Barva volcanic shield (Barva, Guararí, Delicias)
  const barvaLateral = Math.exp(-Math.pow((wx - cx) / (mapRadius * 3.55), 2));
  const barvaShoulderWave = 0.86 + 0.14 * Math.cos((wx - cx) * 0.042 + 0.4);
  const barvaHeight =
    mountainBelt *
    northWeight *
    (13.8 * barvaShoulderWave + 4.4 * barvaLateral + 3.8 * nLarge + 2.6 * ridgeWave + 1.6 * ridgeCross) +
    farChain * northWeight * (5.2 + 2.4 * nMed);

  // Cerro Chompipe crest on NNE Barva massif (farther & flanked with glowing mountain roads)
  const chompipeX = cx + Math.cos(-1.18) * (mapRadius * 3.72);
  const chompipeZ = cz + Math.sin(-1.18) * (mapRadius * 3.72);
  const distChompipe = Math.hypot(wx - chompipeX, wz - chompipeZ) / mapRadius;
  const chompipeWeight = Math.exp(-(distChompipe * distChompipe) / 0.25);
  const chompipeBoost = chompipeWeight * 7.4;

  // 2) EAST: Montañas de Cartago (soft undulating green hills) + Cerro de la Carpintera + Irazú ridges
  const carpX = cx + Math.cos(0.32) * (mapRadius * 3.05);
  const carpZ = cz + Math.sin(0.32) * (mapRadius * 3.05);
  const distCarp = Math.hypot(wx - carpX, wz - carpZ) / mapRadius;
  const carpinteraBump = Math.exp(-(distCarp * distCarp) / 0.36) * 6.6;
  const cartagoHeight =
    mountainBelt * eastWeight * (8.6 + 3.2 * nLarge + 2.2 * nMed + 1.6 * ridgeWave) +
    carpinteraBump +
    farChain * eastWeight * 2.8;

  // 3) WEST / SW: Taller green Cerros de Escazú + sharp high green Cerro Pico Blanco + Cerro San Miguel (Cruz de Alajuelita)
  const picoX = cx + Math.cos(2.76) * (mapRadius * 3.58);
  const picoZ = cz + Math.sin(2.76) * (mapRadius * 3.58);
  const pdx = (wx - picoX) / mapRadius;
  const pdz = (wz - picoZ) / mapRadius;
  const distPico = Math.hypot(pdx, pdz);
  const picoBlancoWeight = THREE.MathUtils.clamp(1.0 - distPico / 0.94, 0, 1);
  // Higher sharp pyramidal green peak (zero exposed rock)
  const picoTriShape =
    Math.pow(picoBlancoWeight, 1.38) *
    (0.85 + 0.15 * (1.0 - Math.abs(Math.sin(Math.atan2(pdz, pdx) * 3.0))));

  // Cerro San Miguel / Cruz de Alajuelita crest neighboring Pico Blanco
  const alajX = cx + Math.cos(2.38) * (mapRadius * 3.18);
  const alajZ = cz + Math.sin(2.38) * (mapRadius * 3.18);
  const distAlaj = Math.hypot(wx - alajX, wz - alajZ) / mapRadius;
  const alajuelitaWeight = Math.exp(-(distAlaj * distAlaj) / 0.15);
  const alajuelitaBoost = alajuelitaWeight * 6.8;

  const escazuHeight =
    mountainBelt * westWeight * (11.6 + 4.2 * nLarge + 3.4 * ridgeWave + 1.8 * ridgeCross) +
    picoTriShape * 11.2 +
    alajuelitaBoost +
    farChain * westWeight * 2.8;

  // 4) SOUTH: Lower gentle forested green hills toward Desamparados / Aserrí
  const southHeight =
    mountainBelt * southWeight * (3.6 + 2.0 * nLarge + 1.2 * ridgeWave) +
    farChain * southWeight * 1.4;

  const terrainDetail = outsideT * (nDetail - 0.38) * (0.65 + 1.55 * foothillRamp);
  const outerRollOff = smoothstep(mapRadius * 4.05, mapRadius * 4.50, r);

  const rawY =
    collarY -
    canyonCarve * outsideT +
    foothillHeight +
    barvaHeight +
    chompipeBoost +
    cartagoHeight +
    escazuHeight +
    southHeight +
    terrainDetail;

  const finalY = THREE.MathUtils.lerp(rawY, Math.max(5.2, rawY * 0.76), outerRollOff);

  return {
    y: finalY,
    northWeight,
    eastWeight,
    westWeight,
    southWeight,
    picoBlancoWeight,
    chompipeWeight,
    alajuelitaWeight,
  };
}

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

  function sampleValleHeight(wx, wz) {
    return sampleValleCentralProfile(wx, wz, cx, cz, mapRadius).y;
  }

  const isCoarsePointer = isCoarsePointerDevice();
  const canyonFloorY = 0.38;

  // =========================================================================
  // 1) CONTINUOUS VALLE CENTRAL TERRAIN SKIRT + LUSH GREEN CARDINAL MOUNTAINS
  //    (ALL green vegetation — ZERO exposed grey/rocky cliffs!)
  // =========================================================================
  const radialSegs = isCoarsePointer ? 24 : 48;
  const angularSegs = isCoarsePointer ? 64 : 120;
  const rInner = mapRadius * 0.945;
  const rOuter = mapRadius * 4.5;

  const vertCount = (radialSegs + 1) * (angularSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices = [];

  // Match El Bosque outer lawn green seamlessly at the rim
  const cElBosqueMatch = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.nature.grassLight));
  const cParkLush = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.nature.foliage));
  const cCanyonDeep = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.nature.grassDark));
  const cRiverBank = new THREE.Color(clampAlbedoHex(0x245628));

  // Cardinal Costa Rican deep rainforest mountain palettes (4 layered forest-green depth tones)
  const cForestBaseDeep = new THREE.Color(clampAlbedoHex(0x143a22)); // fondo/base profundo de bosque
  const cBarvaCloudForest = new THREE.Color(clampAlbedoHex(0x1a482c));
  const cBarvaCanopy = new THREE.Color(clampAlbedoHex(0x215c46)); // pino-azulado de ladera media
  const cCartagoPasture = new THREE.Color(clampAlbedoHex(0x367536)); // verde tropical medio
  const cCartagoCrop = new THREE.Color(clampAlbedoHex(0x22562d));
  const cEscazuGreen = new THREE.Color(clampAlbedoHex(0x1e5332));
  const cEscazuOlive = new THREE.Color(clampAlbedoHex(0x3f7d38)); // oliva-lima suave en falda soleada
  const cSouthMeadow = new THREE.Color(clampAlbedoHex(0x2b6634));
  const cDeepRavineShade = new THREE.Color(clampAlbedoHex(0x133520));
  const cMidSlopeMist = new THREE.Color(clampAlbedoHex(0x35645c));
  const cSummitHaze = new THREE.Color(clampAlbedoHex(0x4b797c));
  const cFarGreenHorizon = new THREE.Color(clampAlbedoHex(0x568488));
  const tmpCol = new THREE.Color();
  const cardCol = new THREE.Color();

  for (let ri = 0; ri <= radialSegs; ri++) {
    const t = ri / radialSegs;
    const r = THREE.MathUtils.lerp(rInner, rOuter, Math.pow(t, 1.54));
    for (let ai = 0; ai <= angularSegs; ai++) {
      const ang = (ai / angularSegs) * Math.PI * 2;
      const wx = cx + Math.cos(ang) * r;
      const wz = cz + Math.sin(ang) * r;
      const prof = sampleValleCentralProfile(wx, wz, cx, cz, mapRadius);
      const wy = prof.y;

      const idx = ri * (angularSegs + 1) + ai;
      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;

      const patch = fbm2D(wx * 0.056 + 2.0, wz * 0.056 - 1.5, 3);
      const canopyDapple = fbm2D(wx * 0.14 - 4.1, wz * 0.14 + 3.2, 2);
      const cropStripe = 0.5 + 0.5 * Math.sin(wx * 0.16 + wz * 0.12 + patch * 3.0);
      const seamBlend = smoothstep(mapRadius * 0.96, mapRadius * 1.16, r);

      tmpCol.copy(cElBosqueMatch).lerp(cParkLush, seamBlend * (0.45 + 0.45 * patch));

      // Compute cardinal Costa Rican lush mountain blend
      const totalCard =
        prof.northWeight + prof.eastWeight + prof.westWeight + prof.southWeight + 1e-4;

      const barvaTone = tmpCol.clone().copy(cBarvaCloudForest).lerp(cBarvaCanopy, patch);
      const cartagoTone = tmpCol
        .clone()
        .copy(cCartagoCrop)
        .lerp(cCartagoPasture, smoothstep(0.28, 0.78, cropStripe * 0.55 + patch * 0.45));
      const escazuTone = tmpCol
        .clone()
        .copy(cEscazuGreen)
        .lerp(cEscazuOlive, smoothstep(0.34, 0.82, patch));
      const southTone = tmpCol.clone().copy(cSouthMeadow).lerp(cCartagoPasture, patch * 0.45);

      cardCol.setRGB(
        (barvaTone.r * prof.northWeight +
          cartagoTone.r * prof.eastWeight +
          escazuTone.r * prof.westWeight +
          southTone.r * prof.southWeight) /
          totalCard,
        (barvaTone.g * prof.northWeight +
          cartagoTone.g * prof.eastWeight +
          escazuTone.g * prof.westWeight +
          southTone.g * prof.southWeight) /
          totalCard,
        (barvaTone.b * prof.northWeight +
          cartagoTone.b * prof.eastWeight +
          escazuTone.b * prof.westWeight +
          southTone.b * prof.southWeight) /
          totalCard
      );

      // Layered 4-tone forest depth: deeper emerald-forest at valley base/ravines, richer mid-slopes,
      // and softened misty mountain greens toward the clean upper crests
      const baseDepthT = (1.0 - smoothstep(1.2, 8.5, wy)) * (0.45 + 0.55 * (1.0 - canopyDapple));
      cardCol.lerp(cForestBaseDeep, baseDepthT * 0.42);
      cardCol.lerp(cDeepRavineShade, (1.0 - canopyDapple) * 0.28);

      const mountainColorT = smoothstep(1.25, 4.4, wy);
      tmpCol.lerp(cardCol, mountainColorT * 0.96);

      // Progressive atmospheric mist softening higher elevations so forested slopes read with real depth
      const midSlopeMistT = smoothstep(10.5, 20.5, wy);
      tmpCol.lerp(cMidSlopeMist, midSlopeMistT * 0.20);
      const highSummitT = smoothstep(17.5, 29.0, wy);
      tmpCol.lerp(cSummitHaze, highSummitT * 0.28);

      // Soft distant mountain-green aerial perspective blending smoothly into the procedural Sky Dome
      const farDistT = smoothstep(mapRadius * 3.05, mapRadius * 4.45, r);
      tmpCol.lerp(cFarGreenHorizon, farDistT * 0.32);

      colors[idx * 3] = tmpCol.r;
      colors[idx * 3 + 1] = tmpCol.g;
      colors[idx * 3 + 2] = tmpCol.b;
    }
  }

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
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.14,
  });
  const terrainMesh = new THREE.Mesh(terrainGeom, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // =========================================================================
  // 1b) CERRO CHOMPIPE TELECOM ANTENNA TOWERS ON NORTHERN MACIZO BARVA
  // =========================================================================
  const chompipeBeaconMats = [];
  const chompipeSpots = [
    { ang: -1.18, rMult: 3.72, h: 5.2 },
    { ang: -1.21, rMult: 3.79, h: 4.2 },
  ];
  const towerSteelMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xe2e8f0), roughness: 0.48, metalness: 0.42 });
  const towerRedMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xdc2626), roughness: 0.48, metalness: 0.25 });

  chompipeSpots.forEach((sp, idx) => {
    const tx = cx + Math.cos(sp.ang) * (mapRadius * sp.rMult);
    const tz = cz + Math.sin(sp.ang) * (mapRadius * sp.rMult);
    const ty = sampleValleHeight(tx, tz) - 0.95;

    const towerGroup = new THREE.Group();
    towerGroup.position.set(tx, ty, tz);

    const plinthMesh = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.4, 0.7), towerSteelMat);
    plinthMesh.position.y = -0.35;
    towerGroup.add(plinthMesh);

    const segCount = 4;
    const segH = sp.h / segCount;
    for (let s = 0; s < segCount; s++) {
      const rBot = 0.28 * (1 - s / (segCount + 1));
      const rTop = 0.28 * (1 - (s + 1) / (segCount + 1));
      const segGeo = new THREE.CylinderGeometry(rTop, rBot, segH, 4);
      const segMesh = new THREE.Mesh(segGeo, s % 2 === 0 ? towerRedMat : towerSteelMat);
      segMesh.position.y = (s + 0.5) * segH;
      towerGroup.add(segMesh);
    }

    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), beaconMat);
    beacon.position.y = sp.h + 0.15;
    towerGroup.add(beacon);
    chompipeBeaconMats.push({ mat: beaconMat, phase: idx * 1.4 });
    group.add(towerGroup);
  });

  // =========================================================================
  // 1c) CRUZ DE ALAJUELITA ON CERRO SAN MIGUEL (NEAR PICO BLANCO)
  //     White-gold illuminated cross landmark glowing clearly at Dusk & Night
  // =========================================================================
  const cruzX = cx + Math.cos(2.38) * (mapRadius * 3.18);
  const cruzZ = cz + Math.sin(2.38) * (mapRadius * 3.18);
  const cruzY = sampleValleHeight(cruzX, cruzZ) - 0.18;
  const cruzGroup = new THREE.Group();
  cruzGroup.position.set(cruzX, cruzY, cruzZ);
  cruzGroup.rotation.y = Math.atan2(cx - cruzX, cz - cruzZ);

  const cruzBaseMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.roofs.graphite), roughness: 0.92 });
  const cruzBase = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.25, 1.45), cruzBaseMat);
  cruzBase.position.y = -0.35;
  cruzGroup.add(cruzBase);

  const cruzMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0xf8fafc),
    emissive: new THREE.Color(0xffe6a3),
    emissiveIntensity: 0.0,
    roughness: 0.32,
    metalness: 0.25,
  });
  const cruzPost = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.9, 0.28), cruzMat);
  cruzPost.position.y = 0.72 + 2.45;
  const cruzArm = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.28, 0.28), cruzMat);
  cruzArm.position.y = 0.72 + 3.65;
  cruzGroup.add(cruzPost, cruzArm);

  const cruzHaloTex = createSoftCrossHaloTexture();
  const cruzHaloMat = new THREE.MeshBasicMaterial({
    color: 0xffe8b0,
    map: cruzHaloTex,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const cruzHalo = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), cruzHaloMat);
  cruzHalo.position.set(0, 0.72 + 3.65, -0.06);
  cruzHalo.visible = false;
  cruzGroup.add(cruzHalo);
  group.add(cruzGroup);

  // =========================================================================
  // 3) DENSE STREET-ALIGNED NEIGHBORING BARRIOS (STRICTLY OUTSIDE MAIN MAP!)
  // =========================================================================
  const distantHouses = [];
  const blockStep = 1.02;
  const maxHouseR = mapRadius * 2.15;
  const gridSpan = Math.ceil(maxHouseR / blockStep);

  for (let iu = -gridSpan; iu <= gridSpan; iu++) {
    for (let iv = -gridSpan; iv <= gridSpan; iv++) {
      if (Math.abs(iu) % 5 === 0 || Math.abs(iv) % 6 === 0) continue;

      const lu = iu * blockStep + (rng() - 0.5) * 0.28;
      const lv = iv * blockStep + (rng() - 0.5) * 0.28;
      const wx = cx + lu * cosS - lv * sinS;
      const wz = cz + lu * sinS + lv * cosS;

      const r = Math.hypot(wx - cx, wz - cz);
      if (!isDistantHouseOutsideMainMap(wx, wz, cx, cz, mapRadius, 1.045) || r > maxHouseR) continue;

      const ang = Math.atan2(wz - cz, wx - cx);
      const riverArc = getRiverArcWeight(ang);
      const urbanWeight = getUrbanBasinWeight(ang);
      const wy = sampleValleHeight(wx, wz);

      // Keep river canyon & steeper upper mountain ridges free of houses
      if (wy < 0.72 || wy > 6.8) continue;
      const slopeCheck = Math.max(
        Math.abs(wy - sampleValleHeight(wx + 0.5, wz)),
        Math.abs(wy - sampleValleHeight(wx, wz + 0.5))
      );
      if (slopeCheck > 0.36) continue;

      const distFade = 1.0 - smoothstep(mapRadius * 1.25, maxHouseR, r);
      const blockCluster = fbm2D(wx * 0.08 + 2.5, wz * 0.08 - 1.7, 2);
      const isNearUrban = r < mapRadius * 1.65 && (riverArc < 0.65 || wy > 0.85);
      const keepProb =
        (isNearUrban
          ? 0.85 + 0.14 * urbanWeight
          : (0.48 + 0.42 * distFade) * (blockCluster > 0.36 ? 1.0 : 0.42)) *
        (isCoarsePointer ? 0.5 : 1.0);

      if (rng() > keepProb) continue;

      const farScale = THREE.MathUtils.lerp(1.0, 1.22, smoothstep(mapRadius * 1.2, maxHouseR, r));
      const isTwoStory = rng() < 0.22;
      distantHouses.push({
        x: wx,
        y: wy,
        z: wz,
        w: (0.62 + rng() * 0.52) * farScale,
        h: (isTwoStory ? 0.54 + rng() * 0.22 : 0.30 + rng() * 0.16) * farScale,
        d: (0.56 + rng() * 0.48) * farScale,
        rotY: -STREET_ANGLE + Math.floor(rng() * 4) * (Math.PI * 0.5),
      });
    }
  }

  let distantWindowMat = null;
  let distantWindowMesh = null;
  if (distantHouses.length > 0) {
    const stuccoMaps = getStuccoFacadeMaps();
    const roofMaps = getRoofCorrugatedMaps();

    const wallGeo = new THREE.BoxGeometry(1, 1, 1);
    const wallMat = new THREE.MeshStandardMaterial({
      map: stuccoMaps.map || null,
      bumpMap: stuccoMaps.bumpMap || null,
      bumpScale: stuccoMaps.bumpMap ? 0.004 : 0,
      roughness: 0.90,
      metalness: 0.02,
      envMapIntensity: 0.15,
    });
    const wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, distantHouses.length);

    const roofGeo = new THREE.ConeGeometry(0.76, 0.44, 4);
    roofGeo.rotateY(Math.PI * 0.25);
    const roofMat = new THREE.MeshStandardMaterial({
      map: roofMaps.map || null,
      bumpMap: roofMaps.bumpMap || null,
      bumpScale: roofMaps.bumpMap ? 0.0065 : 0,
      roughness: 0.84,
      metalness: 0.06,
      envMapIntensity: 0.16,
    });
    const roofMesh = new THREE.InstancedMesh(roofGeo, roofMat, distantHouses.length);

    const winGeo = new THREE.BoxGeometry(0.76, 0.28, 1.04);
    distantWindowMat = new THREE.MeshStandardMaterial({
      color: 0x3b4958,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
      roughness: 0.35,
    });
    const winMesh = new THREE.InstancedMesh(winGeo, distantWindowMat, distantHouses.length);
    winMesh.visible = false;
    distantWindowMesh = winMesh;

    const wallPalette = [
      WORLD_PALETTE.walls.cream,
      WORLD_PALETTE.walls.slate,
      WORLD_PALETTE.walls.sand,
      WORLD_PALETTE.walls.mint,
      WORLD_PALETTE.walls.stone,
      WORLD_PALETTE.walls.peach,
    ].map((hex) => clampAlbedoHex(hex));
    const roofPalette = [
      WORLD_PALETTE.roofs.terracotta,
      WORLD_PALETTE.roofs.olive,
      WORLD_PALETTE.roofs.graphite,
      WORLD_PALETTE.roofs.brick,
      WORLD_PALETTE.roofs.zinc,
      WORLD_PALETTE.roofs.brown,
    ].map((hex) => clampAlbedoHex(hex));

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
      dummy.scale.set(h.w * 1.16, 0.78, h.d * 1.16);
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
  // 4) MULTI-LAYERED COSTA RICAN PERIMETER & LUSH MOUNTAIN RAINFOREST GROVES
  // =========================================================================
  const perimeterTrees = [];
  const rimShrubs = [];

  // Ring A: Compact green rim belt hugging the outer map border & lower foothills (r = 0.99..1.22 * R)
  const rimSteps = isCoarsePointer ? 124 : 280;
  for (let i = 0; i < rimSteps; i++) {
    const ang = (i / rimSteps) * Math.PI * 2 + (rng() - 0.5) * 0.035;
    const urbanWeight = getUrbanBasinWeight(ang);
    const keepChance = urbanWeight > 0.45 ? 0.72 : 0.92;
    if (rng() > keepChance) continue;

    const r = mapRadius * (0.99 + rng() * 0.23);
    const wx = cx + Math.cos(ang) * r;
    const wz = cz + Math.sin(ang) * r;
    const wy = sampleValleHeight(wx, wz);
    if (wy < canyonFloorY + 0.16 || wy > 6.5) continue;

    const spRoll = rng();
    const species =
      spRoll < 0.54
        ? "ficus"
        : spRoll < 0.78
        ? "cipres"
        : spRoll < 0.90
        ? "roble_sabana"
        : "poro";

    perimeterTrees.push({
      x: wx,
      y: wy - 0.05,
      z: wz,
      species,
      scale: 0.62 + rng() * 0.36,
      ring: "A",
      rFactor: r / mapRadius,
    });

    if (rng() < 0.74) {
      const sr = mapRadius * (0.99 + rng() * 0.11);
      const sx = cx + Math.cos(ang + (rng() - 0.5) * 0.04) * sr;
      const sz = cz + Math.sin(ang + (rng() - 0.5) * 0.04) * sr;
      rimShrubs.push({
        x: sx,
        y: sampleValleHeight(sx, sz) + 0.04,
        z: sz,
        sx: 0.42 + rng() * 0.38,
        sy: 0.20 + rng() * 0.16,
        sz: 0.40 + rng() * 0.36,
        rotY: rng() * Math.PI * 2,
      });
    }
  }

  // Ring B: Dense continuous Costa Rican mountain rainforest across low, mid, and upper slopes
  // Uses area-uniform radial sampling and properly seated canopies (above terrain surface, compact to avoid giant "motetes")
  const chompipeTowerCoords = chompipeSpots.map((sp) => ({
    x: cx + Math.cos(sp.ang) * (mapRadius * sp.rMult),
    z: cz + Math.sin(sp.ang) * (mapRadius * sp.rMult),
  }));
  const isNearLandmarkPeak = (wx, wz) => {
    if (Math.hypot(wx - cruzX, wz - cruzZ) < 2.6) return true;
    for (let ci = 0; ci < chompipeTowerCoords.length; ci++) {
      if (Math.hypot(wx - chompipeTowerCoords[ci].x, wz - chompipeTowerCoords[ci].z) < 2.4) return true;
    }
    return false;
  };

  const hillGroveSeeds = isCoarsePointer ? 650 : 1550;
  const maxRingBTrees = isCoarsePointer ? 1650 : 4200;
  const rMinB = 1.20;
  const rMaxB = 4.20;
  const rMinB2 = rMinB * rMinB;
  const rSpanB2 = rMaxB * rMaxB - rMinB2;
  let ringBCount = 0;
  for (let i = 0; i < hillGroveSeeds && ringBCount < maxRingBTrees; i++) {
    const ang = rng() * Math.PI * 2;
    // Area-uniform radial distribution so far mountain slopes (2.2*R..4.2*R) have the same dense forest cover as foothills
    const rFactor = Math.sqrt(rMinB2 + rng() * rSpanB2);
    const profSampleR = mapRadius * rFactor;
    const baseX = cx + Math.cos(ang) * profSampleR;
    const baseZ = cz + Math.sin(ang) * profSampleR;
    if (isNearLandmarkPeak(baseX, baseZ)) continue;

    const baseProf = sampleValleCentralProfile(baseX, baseZ, cx, cz, mapRadius);
    if (baseProf.y < canyonFloorY + 0.22 || baseProf.y > 28.5) continue;

    // Gentle organic clearings only in lower valley; keep mid/upper mountain slopes richly forested
    const groveNoise = fbm2D(baseX * 0.055, baseZ * 0.055, 2);
    const forestThreshold = baseProf.y > 4.2 ? 0.04 : 0.10;
    if (groveNoise < forestThreshold) continue;

    // 3 to 4 overlapping compact trees per grove cluster for a lush continuous mountain forest
    const clusterSize = rFactor > 1.85 ? (rng() < 0.60 ? 4 : 3) : rng() < 0.65 ? 3 : 2;
    const distScaleBoost = 1.0 + Math.min(Math.max(0, rFactor - 1.20), 2.6) * 0.24;
    const spreadRadius = 0.72 + Math.min(Math.max(0, rFactor - 1.20), 2.8) * 0.45;

    for (let k = 0; k < clusterSize && ringBCount < maxRingBTrees; k++) {
      const cAng = rng() * Math.PI * 2;
      const cDist = k === 0 ? 0 : spreadRadius * (0.34 + rng() * 0.66);
      const wx = baseX + Math.cos(cAng) * cDist;
      const wz = baseZ + Math.sin(cAng) * cDist;
      if (isNearLandmarkPeak(wx, wz)) continue;

      const prof = k === 0 ? baseProf : sampleValleCentralProfile(wx, wz, cx, cz, mapRadius);
      const wy = prof.y;
      if (wy < canyonFloorY + 0.20 || wy > 29.0) continue;

      const spRoll = rng();
      const allowBlossom = wy < 7.5;
      const species =
        prof.northWeight > 0.42 && spRoll < 0.40
          ? "cipres"
          : spRoll < 0.64
          ? "ficus"
          : spRoll < 0.94 || !allowBlossom
          ? "cipres"
          : spRoll < 0.975
          ? "roble_sabana"
          : "poro";

      // Gentle taper on the very highest crests so canopies hug the ridge cleanly without giant "motetes"
      const crestTaper = 1.0 - smoothstep(16.0, 26.5, wy) * 0.22;
      const clusterScaleVar = k === 0 ? 1.04 + rng() * 0.16 : 0.78 + rng() * 0.24;

      perimeterTrees.push({
        x: wx,
        y: wy - 0.08,
        z: wz,
        species,
        scale: (1.45 + rng() * 1.15) * distScaleBoost * clusterScaleVar * crestTaper,
        ring: "B",
        rFactor,
      });
      ringBCount++;
    }
  }

  if (rimShrubs.length > 0) {
    const shrubGeo = createClusteredCanopyGeometry("shrub", { detail: 0 });
    const shrubMat = getSharedFoliageMaterial("shrub");
    const shrubMesh = new THREE.InstancedMesh(shrubGeo, shrubMat, rimShrubs.length);
    const sDummy = new THREE.Object3D();
    const sCol = new THREE.Color();
    const shrubPalette = [
      TROPICAL_CANOPY_PALETTE.greens[0],
      TROPICAL_CANOPY_PALETTE.greens[1],
      TROPICAL_CANOPY_PALETTE.greens[2],
    ];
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
    // Distant mountain/horizon trees (21–120 world units out): lightweight 4-sided open trunks +
    // detail: 0 clustered canopies, partitioned into 2×2 spatial quadrants for real frustum culling.
    const trunkGeo = new THREE.CylinderGeometry(0.025, 0.044, 0.36, 4, 1, true);
    const trunkMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.nature.bark), roughness: 0.94 });

    const canopyDetail = 0;
    const canopyGeo = createClusteredCanopyGeometry("broad", { detail: canopyDetail });
    const canopyMat = getSharedFoliageMaterial("canopy");

    const cipresGeo = createClusteredCanopyGeometry("cipres", { detail: canopyDetail });
    const cipresMat = getSharedFoliageMaterial("cipres");
    const mountainForestGreens = [
      clampAlbedoHex(0x164426), // verde bosque profundo
      clampAlbedoHex(0x1e5638), // verde esmeralda / pino profundo
      clampAlbedoHex(0x286430), // verde montaña medio
      clampAlbedoHex(0x36662c), // verde oliva oscuro
    ];
    const cipresHillPalette = [
      clampAlbedoHex(0x133c22), // pino / ciprés profundo
      clampAlbedoHex(0x1b4e34), // esmeralda oscuro
      clampAlbedoHex(0x23592d), // bosque alto medio
      clampAlbedoHex(0x2f5a2a), // oliva bosque oscuro
    ];

    const blossomGeo = createClusteredCanopyGeometry("broad", { detail: canopyDetail });
    blossomGeo.scale(0.68, 0.68, 0.68);
    const blossomMat = getSharedFoliageMaterial("blossom");

    const treeShadowMat = getContactShadowMaterial({ opacity: 0.36, polygonOffset: true });
    const shadowPlaneGeo = getContactShadowPlaneGeo();

    // Partition into 4 quadrants around (cx, cz) so behind-camera horizon trees are frustum-culled
    const quadrants = [[], [], [], []];
    for (let i = 0; i < perimeterTrees.length; i++) {
      const t = perimeterTrees[i];
      const qIdx = (t.x >= cx ? 1 : 0) + (t.z >= cz ? 2 : 0);
      quadrants[qIdx].push(t);
    }

    const dummy = new THREE.Object3D();
    const cTmp = new THREE.Color();

    for (let q = 0; q < 4; q++) {
      const qTrees = quadrants[q];
      if (qTrees.length === 0) continue;

      const visibleTrunks = [];
      const visibleShadows = [];
      let broadCount = 0;
      let cipresCount = 0;
      let flowerCount = 0;
      for (let i = 0; i < qTrees.length; i++) {
        const t = qTrees[i];
        const isRingB = t.ring === "B";
        const rFactor = t.rFactor || 1.0;
        if (!(isRingB && rFactor > 1.72)) visibleTrunks.push(t);
        if (!(isRingB && rFactor > 1.80)) visibleShadows.push(t);
        if (t.species === "cipres") {
          cipresCount++;
        } else {
          broadCount++;
          if (t.species === "roble_sabana" || t.species === "poro") flowerCount++;
        }
      }

      const trunkMesh =
        visibleTrunks.length > 0
          ? new THREE.InstancedMesh(trunkGeo, trunkMat, visibleTrunks.length)
          : null;
      const canopyMesh =
        broadCount > 0 ? new THREE.InstancedMesh(canopyGeo, canopyMat, broadCount) : null;
      const cipresMesh =
        cipresCount > 0 ? new THREE.InstancedMesh(cipresGeo, cipresMat, cipresCount) : null;
      const blossomMesh =
        flowerCount > 0 ? new THREE.InstancedMesh(blossomGeo, blossomMat, flowerCount) : null;
      const treeShadowMesh =
        visibleShadows.length > 0
          ? new THREE.InstancedMesh(shadowPlaneGeo, treeShadowMat, visibleShadows.length)
          : null;

      if (treeShadowMesh) {
        treeShadowMesh.name = `horizonTreeContactShadows_q${q}`;
        treeShadowMesh.castShadow = false;
        treeShadowMesh.receiveShadow = false;
        treeShadowMesh.renderOrder = 1;
        treeShadowMesh.raycast = () => {};
      }

      let tIdx = 0;
      let sIdx = 0;
      let bIdx = 0;
      let cIdx = 0;
      let fIdx = 0;

      for (let i = 0; i < qTrees.length; i++) {
        const t = qTrees[i];
        const isRingB = t.ring === "B";
        const rFactor = t.rFactor || 1.0;
        const s = t.scale * 0.96;
        const h = 0.36 * s;
        const treeRotY = rng() * Math.PI * 2;

        if (trunkMesh && !(isRingB && rFactor > 1.72)) {
          const trunkYScale = isRingB ? s * 0.44 : s;
          const trunkH = 0.36 * trunkYScale;
          dummy.position.set(t.x, t.y + trunkH * 0.5, t.z);
          dummy.rotation.set(0, treeRotY, 0);
          dummy.scale.set(isRingB ? s * 0.82 : s, trunkYScale, isRingB ? s * 0.82 : s);
          dummy.updateMatrix();
          trunkMesh.setMatrixAt(tIdx++, dummy.matrix);
        }

        if (treeShadowMesh && !(isRingB && rFactor > 1.80)) {
          const shadowDiam = s * (t.species === "cipres" ? 0.36 : t.species === "ficus" ? 0.68 : 0.56);
          dummy.position.set(t.x, t.y + (isRingB ? 0.22 : 0.135), t.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(shadowDiam, 1, shadowDiam);
          dummy.updateMatrix();
          treeShadowMesh.setMatrixAt(sIdx++, dummy.matrix);
        }

        if (t.species === "cipres" && cipresMesh) {
          const cipresW = isRingB ? s * 0.92 : s * 0.74;
          const cipresH = isRingB ? s * 0.96 : s * 1.26;
          const cipresY = isRingB ? t.y + cipresH * 0.24 : t.y + h * 0.88;
          dummy.position.set(t.x, cipresY, t.z);
          dummy.rotation.set(0, treeRotY, 0);
          dummy.scale.set(cipresW, cipresH, cipresW);
          dummy.updateMatrix();
          cipresMesh.setMatrixAt(cIdx, dummy.matrix);
          cTmp.setHex(cipresHillPalette[cIdx % cipresHillPalette.length]);
          cipresMesh.setColorAt(cIdx, cTmp);
          cIdx++;
        } else if (canopyMesh) {
          const widen = (t.species === "ficus" ? 1.18 : 1.02) * (isRingB ? 1.08 : 0.94);
          const canopyW = s * widen;
          const canopyH = isRingB ? s * 0.72 : canopyW * 0.88;
          const canopyY = isRingB ? t.y + canopyH * 0.22 : t.y + h + 0.06 * s;
          dummy.position.set(t.x, canopyY, t.z);
          dummy.rotation.set(0, treeRotY, 0);
          dummy.scale.set(canopyW, canopyH, canopyW);
          dummy.updateMatrix();
          canopyMesh.setMatrixAt(bIdx, dummy.matrix);

          cTmp.setHex(mountainForestGreens[bIdx % mountainForestGreens.length]);
          canopyMesh.setColorAt(bIdx, cTmp);
          bIdx++;

          if (blossomMesh && (t.species === "roble_sabana" || t.species === "poro")) {
            const blossomY = isRingB ? canopyY + 0.14 * s : t.y + h + 0.22 * s;
            const blossomW = isRingB ? s * 1.06 : s * 1.02;
            const blossomH = blossomW * 0.96;
            dummy.position.set(t.x + 0.025 * s, blossomY, t.z - 0.02 * s);
            dummy.rotation.set(0, treeRotY, 0);
            dummy.scale.set(blossomW, blossomH, blossomW);
            dummy.updateMatrix();
            blossomMesh.setMatrixAt(fIdx, dummy.matrix);
            const bloomHex =
              t.species === "roble_sabana"
                ? TROPICAL_CANOPY_PALETTE.roblePink[fIdx % TROPICAL_CANOPY_PALETTE.roblePink.length]
                : TROPICAL_CANOPY_PALETTE.cortezaYellow[fIdx % TROPICAL_CANOPY_PALETTE.cortezaYellow.length];
            cTmp.setHex(bloomHex);
            blossomMesh.setColorAt(fIdx, cTmp);
            fIdx++;
          }
        }
      }

      for (const m of [treeShadowMesh, trunkMesh, canopyMesh, cipresMesh, blossomMesh]) {
        if (!m) continue;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.computeBoundingBox();
        m.computeBoundingSphere();
        group.add(m);
      }
    }
  }

  // =========================================================================
  // 5) CLEAN DISTANT HORIZON MIST + HIGH BARVA SUMMIT CLOUDS
  //    (ZERO translucent white blobs over perimeter houses!)
  // =========================================================================
  const mistMaterials = [];
  const mistSize = mapRadius * 9.2;
  const mistConfigs = isCoarsePointer
    ? [{ y: 2.85, opacity: 0.28, scale: 7.4, drift: new THREE.Vector2(0.010, 0.007) }]
    : [
        { y: 2.55, opacity: 0.24, scale: 8.6, drift: new THREE.Vector2(0.011, 0.006) },
        { y: 3.55, opacity: 0.18, scale: 5.8, drift: new THREE.Vector2(-0.008, 0.010) },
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
        uColorLight: { value: new THREE.Color(0xdcf1fc) },
        uColorShade: { value: new THREE.Color(0x9ecae3) },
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

  // High drifting clouds & distant northern Macizo Barva summit mist wisps
  const valleyClouds = [];
  const cloudCount = 30;
  for (let i = 0; i < cloudCount; i++) {
    const isBarvaMist = i < 14;
    const ang = isBarvaMist
      ? -Math.PI * 0.5 + (rng() - 0.5) * 1.25
      : (i / cloudCount) * Math.PI * 2 + (rng() - 0.5) * 0.25;
    const dist = isBarvaMist
      ? mapRadius * (2.65 + rng() * 1.45)
      : mapRadius * (2.55 + rng() * 1.75);
    valleyClouds.push({
      ang,
      dist,
      speed: (isBarvaMist ? 0.0022 : 0.004 + rng() * 0.006) * (rng() > 0.5 ? 1 : -1),
      baseY: isBarvaMist ? 16.4 + rng() * 5.6 : 13.8 + rng() * 5.8,
      scaleX: (isBarvaMist ? 4.8 : 3.2) + rng() * 2.8,
      scaleY: (isBarvaMist ? 0.52 : 0.56) + rng() * 0.36,
      scaleZ: (isBarvaMist ? 2.8 : 2.2) + rng() * 2.0,
      phase: rng() * Math.PI * 2,
    });
  }

  const vCloudGeo = new THREE.SphereGeometry(1.0, 9, 7);
  const vCloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xdbeefe),
    emissiveIntensity: 0.20,
    roughness: 0.98,
    metalness: 0.0,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const valleyCloudMesh = new THREE.InstancedMesh(vCloudGeo, vCloudMat, cloudCount);
  valleyCloudMesh.renderOrder = 6;
  group.add(valleyCloudMesh);

  // =========================================================================
  // 6) DUSK & NIGHT HILLSIDE PUEBLITOS + WINDING ILLUMINATED MOUNTAIN ROADS
  // =========================================================================
  const lightPositions = [];
  const lightColors = [];
  const lightSizes = [];
  const lightPhases = [];
  const lightSteady = []; // 1.0 = steady streetlamp along winding mountain road, 0.0 = cozy twinkling village window

  const warmTownPalette = [
    new THREE.Color(0xffe099),
    new THREE.Color(0xffc266),
    new THREE.Color(0xfff5d4),
    new THREE.Color(0xffa94d),
  ];
  const warmRoadPalette = [
    new THREE.Color(0xffbe55),
    new THREE.Color(0xffd27a),
    new THREE.Color(0xffaa3b),
  ];

  // 6a) 16 winding illuminated mountain roads across Barva, Chompipe, Escazú, Alajuelita, Cartago & Desamparados
  const roadPaths = [
    // West: Escazú, Pico Blanco & Alajuelita Cruz ridge
    { startAng: 3.04, endAng: 2.66, rMin: 1.40, rMax: 3.35, wigAmp: 0.14, wigFreq: 2.6 },
    { startAng: 2.74, endAng: 2.44, rMin: 1.55, rMax: 3.12, wigAmp: 0.12, wigFreq: 2.2 },
    { startAng: 2.26, endAng: 2.42, rMin: 1.42, rMax: 3.14, wigAmp: 0.11, wigFreq: 2.4 }, // Road climbing to Cruz de Alajuelita
    { startAng: 2.04, endAng: 2.30, rMin: 1.38, rMax: 2.85, wigAmp: 0.12, wigFreq: 2.2 },
    // South: Desamparados, Aserrí & San Miguel
    { startAng: 1.38, endAng: 1.72, rMin: 1.36, rMax: 3.15, wigAmp: 0.15, wigFreq: 2.8 },
    { startAng: 0.94, endAng: 1.24, rMin: 1.44, rMax: 3.05, wigAmp: 0.13, wigFreq: 2.4 },
    { startAng: 1.76, endAng: 2.02, rMin: 1.45, rMax: 2.95, wigAmp: 0.12, wigFreq: 2.3 },
    // East: Cartago, Carpintera, Tres Ríos & Coronado
    { startAng: 0.18, endAng: 0.48, rMin: 1.36, rMax: 3.05, wigAmp: 0.13, wigFreq: 2.5 },
    { startAng: -0.35, endAng: 0.04, rMin: 1.40, rMax: 3.25, wigAmp: 0.11, wigFreq: 2.1 },
    { startAng: -0.74, endAng: -0.40, rMin: 1.48, rMax: 3.20, wigAmp: 0.13, wigFreq: 2.5 },
    // North: Macizo Barva, San José de la Montaña & Cerro Chompipe ascent roads!
    { startAng: -1.32, endAng: -1.16, rMin: 1.48, rMax: 3.65, wigAmp: 0.12, wigFreq: 2.6 }, // Chompipe climb 1
    { startAng: -1.02, endAng: -1.19, rMin: 1.65, rMax: 3.68, wigAmp: 0.13, wigFreq: 2.4 }, // Chompipe climb 2
    { startAng: -1.78, endAng: -1.46, rMin: 1.42, rMax: 3.55, wigAmp: 0.12, wigFreq: 2.5 }, // Barva central ascent
    { startAng: -2.18, endAng: -1.84, rMin: 1.46, rMax: 3.50, wigAmp: 0.14, wigFreq: 2.6 }, // Barva / San Rafael road
    { startAng: -2.58, endAng: -2.26, rMin: 1.50, rMax: 3.35, wigAmp: 0.12, wigFreq: 2.2 }, // Santa Bárbara slope road
    { startAng: 3.16, endAng: -2.85, rMin: 1.46, rMax: 3.25, wigAmp: 0.12, wigFreq: 2.3 }, // West Barva / Santa Ana link
  ];

  roadPaths.forEach((rp) => {
    const steps = 54;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const r = mapRadius * THREE.MathUtils.lerp(rp.rMin, rp.rMax, t);
      const ang =
        THREE.MathUtils.lerp(rp.startAng, rp.endAng, t) +
        Math.sin(t * Math.PI * rp.wigFreq) * rp.wigAmp;
      const wx = cx + Math.cos(ang) * r;
      const wz = cz + Math.sin(ang) * r;
      const wy = sampleValleHeight(wx, wz);
      if (wy < canyonFloorY + 0.35 || wy > 21.5) continue;

      lightPositions.push(wx, wy + 0.18, wz);
      const col = warmRoadPalette[i % warmRoadPalette.length];
      lightColors.push(col.r, col.g, col.b);
      lightSizes.push(3.5 + (1 - t * 0.20) * 1.2);
      lightPhases.push(rng() * Math.PI * 2);
      lightSteady.push(1.0);
    }
  });

  // 6b) 22 hillside pueblitos tucked across ALL Valle Central mountains (including Barva, Chompipe, Escazú, Alajuelita, Cartago & Desamparados)
  const pueblitos = [
    { ang: 2.88, rMult: 1.82, count: 48, spread: 3.4 },  // San Antonio de Escazú
    { ang: 2.66, rMult: 2.48, count: 42, spread: 3.1 },  // Bebedero / Escazú alto
    { ang: 2.34, rMult: 2.45, count: 44, spread: 3.1 },  // San Miguel / Cruz de Alajuelita falda
    { ang: 2.02, rMult: 1.95, count: 44, spread: 3.2 },  // Alajuelita
    { ang: 1.56, rMult: 1.82, count: 52, spread: 3.6 },  // Desamparados
    { ang: 1.12, rMult: 2.18, count: 40, spread: 3.1 },  // Patarrá / Higuito
    { ang: 1.38, rMult: 2.75, count: 38, spread: 2.8 },  // Aserrí ridge village
    { ang: 0.42, rMult: 1.95, count: 44, spread: 3.2 },  // San Ramón / La Unión
    { ang: 0.06, rMult: 2.18, count: 46, spread: 3.3 },  // Tres Ríos / Cartago
    { ang: 0.34, rMult: 2.75, count: 36, spread: 2.9 },  // Carpintera / Ochomogo flank
    { ang: -0.44, rMult: 2.05, count: 42, spread: 3.1 }, // Coronado / Sabanilla
    { ang: -0.78, rMult: 2.62, count: 38, spread: 2.9 }, // Rancho Redondo / Cascajal
    { ang: -1.16, rMult: 2.45, count: 42, spread: 3.0 }, // Chompipe lower slopes / San Isidro alto
    { ang: -1.24, rMult: 3.15, count: 32, spread: 2.6 }, // Chompipe mountain chalets
    { ang: -1.36, rMult: 1.88, count: 44, spread: 3.3 }, // San Isidro de Heredia
    { ang: -1.66, rMult: 2.85, count: 40, spread: 3.2 }, // San José de la Montaña (Barva slopes)
    { ang: -1.96, rMult: 1.95, count: 46, spread: 3.3 }, // Barva / San Rafael
    { ang: -2.08, rMult: 2.95, count: 38, spread: 3.1 }, // Barva alto chalets
    { ang: -2.48, rMult: 2.15, count: 42, spread: 3.2 }, // Santa Bárbara
    { ang: -2.72, rMult: 2.85, count: 36, spread: 2.9 }, // Birrí / Carrizal
    { ang: 3.12, rMult: 2.25, count: 40, spread: 3.1 },  // Santa Ana foothills
    { ang: -0.92, rMult: 2.38, count: 36, spread: 2.8 }, // Concepción / San Jerónimo
  ];

  pueblitos.forEach((pb) => {
    const hubX = cx + Math.cos(pb.ang) * (mapRadius * pb.rMult);
    const hubZ = cz + Math.sin(pb.ang) * (mapRadius * pb.rMult);
    let added = 0;
    let tries = 0;
    while (added < pb.count && tries < pb.count * 5) {
      tries++;
      const distOff = Math.pow(rng(), 0.70) * pb.spread;
      const dirOff = rng() * Math.PI * 2;
      const wx = hubX + Math.cos(dirOff) * distOff;
      const wz = hubZ + Math.sin(dirOff) * distOff;
      const wy = sampleValleHeight(wx, wz);
      if (wy < 1.15 || wy > 18.8) continue;

      lightPositions.push(wx, wy + 0.16 + rng() * 0.18, wz);
      const col = warmTownPalette[Math.floor(rng() * warmTownPalette.length)];
      lightColors.push(col.r, col.g, col.b);
      lightSizes.push(2.6 + rng() * 3.1);
      lightPhases.push(rng() * Math.PI * 2);
      lightSteady.push(0.0);
      added++;
    }
  });

  // 6c) Abundant scattered rural hillside lights (luces dispersas) across ALL 360° mountains & ridges
  const scatteredAttempts = 640;
  for (let i = 0; i < scatteredAttempts; i++) {
    const ang = rng() * Math.PI * 2;
    const r = mapRadius * (1.38 + Math.pow(rng(), 0.92) * 2.85);
    const wx = cx + Math.cos(ang) * r;
    const wz = cz + Math.sin(ang) * r;
    const wy = sampleValleHeight(wx, wz);
    if (wy < 1.25 || wy > 21.5) continue;

    lightPositions.push(wx, wy + 0.16 + rng() * 0.14, wz);
    const col = warmTownPalette[Math.floor(rng() * warmTownPalette.length)];
    lightColors.push(col.r, col.g, col.b);
    lightSizes.push(2.2 + rng() * 2.6);
    lightPhases.push(rng() * Math.PI * 2);
    lightSteady.push(rng() > 0.65 ? 1.0 : 0.0);
  }

  const lightsGeom = new THREE.BufferGeometry();
  lightsGeom.setAttribute("position", new THREE.Float32BufferAttribute(lightPositions, 3));
  lightsGeom.setAttribute("aColor", new THREE.Float32BufferAttribute(lightColors, 3));
  lightsGeom.setAttribute("aSize", new THREE.Float32BufferAttribute(lightSizes, 1));
  lightsGeom.setAttribute("aPhase", new THREE.Float32BufferAttribute(lightPhases, 1));
  lightsGeom.setAttribute("aSteady", new THREE.Float32BufferAttribute(lightSteady, 1));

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
  //    (Consolidated with InstancedMesh: 6 draw calls instead of 54)
  // =========================================================================
  const frontierPennants = [];
  let frontierPennantMesh = null;
  let frontierLanternMat = null;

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
      // Exclude southern Av. 11 / Calle Damas / SE curve intersections so no pioneer post lands inside the asphalt
      if (wx > -2.8 && wx < 2.2 && wz > 17.4 && wz < 20.4) continue;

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

    if (exitSpots.length > 0) {
      const count = exitSpots.length;
      const branchPennantColors = [0xfacc15, 0x22c55e, 0x3b82f6, 0xef4444].map((hex) => clampAlbedoHex(hex));
      const woodMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.camp.wood), roughness: 0.92 });
      const lashingMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.camp.rope), roughness: 0.94 });
      const plaqueMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.camp.canvas), roughness: 0.92 });
      const flagMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        side: THREE.DoubleSide,
      });
      frontierLanternMat = new THREE.MeshStandardMaterial({
        color: 0xffe4a8,
        emissive: new THREE.Color(0xffb347),
        emissiveIntensity: 0.15,
        roughness: 0.4,
      });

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

      const poleInst = new THREE.InstancedMesh(poleGeo, woodMat, count);
      poleInst.castShadow = true;
      const braceInst = new THREE.InstancedMesh(braceGeo, woodMat, count);
      const lashingInst = new THREE.InstancedMesh(knotGeo, lashingMat, count);
      const signInst = new THREE.InstancedMesh(signGeo, plaqueMat, count);
      frontierPennantMesh = new THREE.InstancedMesh(flagGeo, flagMat, count);
      const lanternInst = new THREE.InstancedMesh(lanternGeo, frontierLanternMat, count);

      const scarf = typeof getGroupScarfColors === "function" ? getGroupScarfColors() : null;
      const postDummy = new THREE.Object3D();
      const partDummy = new THREE.Object3D();
      const partWorldMat = new THREE.Matrix4();

      exitSpots.forEach((spot, idx) => {
        const gy =
          typeof getWalkableGroundY === "function"
            ? getWalkableGroundY(spot.x, spot.z)
            : 1.08;
        postDummy.position.set(spot.x, gy, spot.z);
        postDummy.rotation.set(0, Math.atan2(cx - spot.x, cz - spot.z), 0);
        postDummy.scale.set(1, 1, 1);
        postDummy.updateMatrix();

        // Pole
        partDummy.position.set(0, 0.28, 0);
        partDummy.rotation.set(0, 0, 0);
        partDummy.updateMatrix();
        partWorldMat.multiplyMatrices(postDummy.matrix, partDummy.matrix);
        poleInst.setMatrixAt(idx, partWorldMat);

        // Brace
        partDummy.position.set(0.09, 0.14, 0);
        partDummy.rotation.set(0, 0, 0.52);
        partDummy.updateMatrix();
        partWorldMat.multiplyMatrices(postDummy.matrix, partDummy.matrix);
        braceInst.setMatrixAt(idx, partWorldMat);

        // Lashing
        partDummy.position.set(0, 0.38, 0);
        partDummy.rotation.set(Math.PI * 0.5, 0, 0);
        partDummy.updateMatrix();
        partWorldMat.multiplyMatrices(postDummy.matrix, partDummy.matrix);
        lashingInst.setMatrixAt(idx, partWorldMat);

        // Sign
        partDummy.position.set(0.08, 0.34, 0.02);
        partDummy.rotation.set(0, 0, 0);
        partDummy.updateMatrix();
        partWorldMat.multiplyMatrices(postDummy.matrix, partDummy.matrix);
        signInst.setMatrixAt(idx, partWorldMat);

        // Pennant (color per instance; animated in update())
        const flagColor =
          idx % 2 === 0 && scarf && scarf.primary
            ? new THREE.Color(scarf.primary)
            : new THREE.Color(branchPennantColors[idx % branchPennantColors.length]);
        frontierPennantMesh.setColorAt(idx, flagColor);
        partDummy.position.set(0.018, 0.48, 0);
        partDummy.rotation.set(0, 0, 0);
        partDummy.updateMatrix();
        partWorldMat.multiplyMatrices(postDummy.matrix, partDummy.matrix);
        frontierPennantMesh.setMatrixAt(idx, partWorldMat);
        frontierPennants.push({ baseMatrix: postDummy.matrix.clone(), phase: idx * 1.15 });

        // Lantern
        partDummy.position.set(0, 0.58, 0);
        partDummy.rotation.set(0, 0, 0);
        partDummy.updateMatrix();
        partWorldMat.multiplyMatrices(postDummy.matrix, partDummy.matrix);
        lanternInst.setMatrixAt(idx, partWorldMat);
      });

      poleInst.instanceMatrix.needsUpdate = true;
      braceInst.instanceMatrix.needsUpdate = true;
      lashingInst.instanceMatrix.needsUpdate = true;
      signInst.instanceMatrix.needsUpdate = true;
      frontierPennantMesh.instanceMatrix.needsUpdate = true;
      if (frontierPennantMesh.instanceColor) frontierPennantMesh.instanceColor.needsUpdate = true;
      lanternInst.instanceMatrix.needsUpdate = true;

      group.add(poleInst, braceInst, lashingInst, signInst, frontierPennantMesh, lanternInst);
    }
  }

  // =========================================================================
  // DAY / DUSK / NIGHT SYNCHRONIZATION
  // =========================================================================
  function setTimeOfDay(mode) {
    if (mode === "dusk") {
      if (mistMaterials[0]) {
        mistMaterials[0].uniforms.uColorLight.value.setHex(0xeba078);
        mistMaterials[0].uniforms.uColorShade.value.setHex(0x8e576f);
        mistMaterials[0].uniforms.uOpacity.value = isCoarsePointer ? 0.28 : 0.24;
      }
      if (mistMaterials[1]) {
        mistMaterials[1].uniforms.uColorLight.value.setHex(0xe08f6c);
        mistMaterials[1].uniforms.uColorShade.value.setHex(0x754b66);
        mistMaterials[1].uniforms.uOpacity.value = 0.18;
      }

      vCloudMat.color.setHex(0xefb089);
      vCloudMat.emissive.setHex(0x8c4a4c);
      vCloudMat.emissiveIntensity = 0.16;
      vCloudMat.opacity = 0.30;
      vCloudMat.envMapIntensity = 0.15;

      if (distantWindowMat) {
        distantWindowMat.emissive.setHex(0xffa73b);
        distantWindowMat.emissiveIntensity = 0.98;
      }
      if (distantWindowMesh) distantWindowMesh.visible = true;
      cityLightsPoints.visible = true;
      cityLightsMat.uniforms.uOpacity.value = 0.85;
      if (frontierLanternMat) frontierLanternMat.emissiveIntensity = 2.0;
      cruzMat.emissiveIntensity = 2.4;
      cruzHalo.visible = Boolean(cruzHaloTex);
      cruzHaloMat.opacity = cruzHaloTex ? 0.24 : 0.0;
    } else if (mode === "night") {
      if (mistMaterials[0]) {
        mistMaterials[0].uniforms.uColorLight.value.setHex(0x1c3259);
        mistMaterials[0].uniforms.uColorShade.value.setHex(0x0c172e);
        mistMaterials[0].uniforms.uOpacity.value = isCoarsePointer ? 0.26 : 0.22;
      }
      if (mistMaterials[1]) {
        mistMaterials[1].uniforms.uColorLight.value.setHex(0x15284a);
        mistMaterials[1].uniforms.uColorShade.value.setHex(0x081124);
        mistMaterials[1].uniforms.uOpacity.value = 0.16;
      }

      vCloudMat.color.setHex(0x283e63);
      vCloudMat.emissive.setHex(0x12203d);
      vCloudMat.emissiveIntensity = 0.10;
      vCloudMat.opacity = 0.22;
      vCloudMat.envMapIntensity = 0.08;

      if (distantWindowMat) {
        distantWindowMat.emissive.setHex(0xffc259);
        distantWindowMat.emissiveIntensity = 1.65;
      }
      if (distantWindowMesh) distantWindowMesh.visible = true;
      cityLightsPoints.visible = true;
      cityLightsMat.uniforms.uOpacity.value = 1.0;
      if (frontierLanternMat) frontierLanternMat.emissiveIntensity = 3.1;
      cruzMat.emissiveIntensity = 3.6;
      cruzHalo.visible = Boolean(cruzHaloTex);
      cruzHaloMat.opacity = cruzHaloTex ? 0.36 : 0.0;
    } else {
      if (mistMaterials[0]) {
        mistMaterials[0].uniforms.uColorLight.value.setHex(0xdcf1fc);
        mistMaterials[0].uniforms.uColorShade.value.setHex(0x9ecae3);
        mistMaterials[0].uniforms.uOpacity.value = isCoarsePointer ? 0.26 : 0.22;
      }
      if (mistMaterials[1]) {
        mistMaterials[1].uniforms.uColorLight.value.setHex(0xd3ecf8);
        mistMaterials[1].uniforms.uColorShade.value.setHex(0x92c0dc);
        mistMaterials[1].uniforms.uOpacity.value = 0.16;
      }

      vCloudMat.color.setHex(0xf4f9fd);
      vCloudMat.emissive.setHex(0xb8dcf0);
      vCloudMat.emissiveIntensity = 0.12;
      vCloudMat.opacity = 0.30;
      vCloudMat.envMapIntensity = 0.15;

      if (distantWindowMat) {
        distantWindowMat.emissive.setHex(0x000000);
        distantWindowMat.emissiveIntensity = 0;
      }
      if (distantWindowMesh) distantWindowMesh.visible = false;
      cityLightsPoints.visible = false;
      cityLightsMat.uniforms.uOpacity.value = 0.0;
      if (frontierLanternMat) frontierLanternMat.emissiveIntensity = 0.15;
      cruzMat.emissiveIntensity = 0.0;
      cruzHalo.visible = false;
      cruzHaloMat.opacity = 0.0;
    }
  }

  // =========================================================================
  // PER-FRAME ANIMATION
  // =========================================================================
  const cloudDummy = new THREE.Object3D();
  const pennantDummy = new THREE.Object3D();
  const pennantWorldMat = new THREE.Matrix4();

  function update(dt, elapsed) {
    for (let i = 0; i < mistMaterials.length; i++) {
      mistMaterials[i].uniforms.uTime.value = elapsed;
    }
    if (cityLightsPoints.visible) {
      cityLightsMat.uniforms.uTime.value = elapsed;
    }

    for (let i = 0; i < chompipeBeaconMats.length; i++) {
      const b = chompipeBeaconMats[i];
      const pulse = 0.45 + 0.55 * Math.sin(elapsed * 2.8 + b.phase);
      b.mat.color.setRGB(1.0, 0.18 * pulse, 0.14 * pulse);
    }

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

    if (frontierPennantMesh && frontierPennants.length > 0) {
      for (let i = 0; i < frontierPennants.length; i++) {
        const p = frontierPennants[i];
        pennantDummy.position.set(0.018, 0.48, 0);
        pennantDummy.rotation.set(0, Math.sin(elapsed * 3.1 + p.phase) * 0.22, 0);
        pennantDummy.scale.set(1, 1, 1);
        pennantDummy.updateMatrix();
        pennantWorldMat.multiplyMatrices(p.baseMatrix, pennantDummy.matrix);
        frontierPennantMesh.setMatrixAt(i, pennantWorldMat);
      }
      frontierPennantMesh.instanceMatrix.needsUpdate = true;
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
