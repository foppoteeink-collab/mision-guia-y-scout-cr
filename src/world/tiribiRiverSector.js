import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import {
  ARPOZA_PARK_CENTER,
  AV66B_POCKET_CENTER,
  AV68_SLOPE,
  AV68_BOULEVARD_JUNCTION,
  BOSQUE_TRES_PARK_CENTER,
  BOULEVARD_END_ENTRANCE_HALF_WIDTH,
  COMMERCIAL_DOOR_TRIGGERS,
  DIAG_66_BRIDGE_CENTER_X,
  DIAG_66_BRIDGE_CENTER_Z,
  DIAG_66_BRIDGE_LENGTH,
  RIO_TIRIBI_HALF_WIDTH,
  RIO_TIRIBI_POLYLINE,
  RUTA_207_BRIDGE_CENTER_X,
  RUTA_207_BRIDGE_CENTER_Z,
  RUTA_207_BRIDGE_LENGTH,
  RUTA_207_HALF_WIDTH,
  SAUCITOS_PARK_CENTER,
  SOUTH_COMMERCIAL_SOLID_COLLIDERS,
  SOUTH_EAST_COMMERCIAL_SOLID_COLLIDERS,
  TIRIBI_CORRIDOR_ACCESS_POINTS,
  TIRIBI_TRIBUTARY_CONFLUENCE,
  TIRIBI_TRIBUTARY_HALF_WIDTH,
  TIRIBI_TRIBUTARY_POLYLINE,
  createSeededRng,
  getAv68CenterZ,
  getDiag66CenterX,
  getRioTiribiCenterZ,
  getRuta207SectorCenterX,
  isInTiribiTributaryWater,
  isInTiribiWater,
  isOnDiag66Bridge,
  isOnAv11TributaryBridge,
  AV11_TRIBUTARY_BRIDGE,
  isOnRuta207Bridge,
} from "./geometry.js";

export { COMMERCIAL_DOOR_TRIGGERS };
import {
  TROPICAL_CANOPY_PALETTE,
  applyStylizedCanopyShading,
  buildNativeTreeParts,
  computeTreeTrunkRadius,
  createFlaredTrunkGeometry,
  createOrganicCanopyGeometry,
  createPalmFrondGeometry,
  createUmbrellaCanopyGeometry,
  getLeafClusterMaps,
  registerFloraGlbSwap,
  registerTreeCollider,
  resolveTreeSpeciesToGlb,
} from "./costaRicanFlora.js";
import { getBarkMaps, getStoneMasonryMaps } from "./proceduralTextures.js";
import { getWindowGlassTexture } from "./neighborhood.js";
import {
  WORLD_PALETTE,
  clampAlbedoHex,
  getUnifiedWallMat,
  getUnifiedRoofMat,
  getUnifiedAccentMat,
  getUnifiedGlassMat,
  getUnifiedRoadMat,
  createContactPlinth,
  getContactShadowPlaneGeo,
  getContactShadowMaterial,
} from "./artDirection.js";
import {
  sharedVehicleGeometries,
  getSharedVehicleMaterialsCache,
  getCachedPaintMaterial,
  createAltoSignGroup,
} from "./traffic.js";
import { buildLosDoradosDistrictGroup } from "./losDoradosDistrict.js";

// =========================================================================
// SUNKEN RÍO TIRIBÍ CANYON, CORREDOR BIOLÓGICO, END-OF-BULEVAR C. 39 PLAZA
// (EXACT MATCH TO STREET VIEW 6.33.07), ENLARGED PERI • SAN ANTONIO +
// NEIGHBORING HOUSES, PARQUE CLAVELONES & OPEN CANYON PARQUE LOS SAUCITOS
// =========================================================================

const CANYON_DEPTH = 0.50; // River surface sits far below street/sidewalk level!
export const SAUCITOS_YELLOW_RAIL_HEIGHT = 0.054; // Waist-level pedestrian rail (~0.93 * AVATAR_SCALE, well below cyclist chest)

const TIRIBI_WATER_VERTEX = `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const TIRIBI_WATER_FRAGMENT = `
  uniform float uTime;
  uniform float uFlowDir;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uFoamColor;
  uniform vec3 uSkyReflectColor;
  uniform vec3 uSunGlintColor;
  uniform vec3 uSunDir;
  uniform float uShimmerStrength;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    float rawBank = abs(vUv.y - 0.5) * 2.0; // 0 center -> 1 shore
    // Asymmetric world-space warp breaks any uniform ribbon symmetry along banks
    float bankWarp = (noise2(vWorldPos.xz * 2.4 + vec2(3.7, -1.9)) - 0.5) * 0.24
                   + (noise2(vWorldPos.xz * 5.6 - vec2(uTime * 0.14 * uFlowDir, 0.0)) - 0.5) * 0.10;
    float bankDist = clamp(rawBank + bankWarp, 0.0, 1.0);

    float flowU = vUv.x * 22.0 - uTime * 0.90 * uFlowDir;
    float ripA = noise2(vec2(flowU * 1.45, vUv.y * 8.5 + uTime * 0.16));
    float ripB = noise2(vec2(flowU * 2.95 - uTime * 0.26 * uFlowDir, vUv.y * 15.5 - uTime * 0.12));
    float ripple = ripA * 0.56 + ripB * 0.44;

    // Stylized turquoise-emerald depth gradient (deep center -> clear turquoise shallows)
    float depthMix = smoothstep(0.10, 0.88, bankDist);
    vec3 col = mix(uDeepColor, uShallowColor, depthMix * 0.84 + ripple * 0.22);

    // 2 layers of animated stylized caustics shimmering in shallow turquoise margins
    vec2 cUvA = vWorldPos.xz * 3.4 + vec2(-uTime * 0.34 * uFlowDir, uTime * 0.14);
    vec2 cUvB = vWorldPos.xz * 5.2 + vec2(-uTime * 0.22 * uFlowDir, -uTime * 0.24);
    float cLayerA = abs(noise2(cUvA) * 2.0 - 1.0);
    float cLayerB = abs(noise2(cUvB + vec2(cLayerA * 0.55, 0.0)) * 2.0 - 1.0);
    float caustics = pow(1.0 - smoothstep(0.0, 0.44, min(cLayerA, cLayerB)), 2.0);
    float shallowMask = smoothstep(0.05, 0.82, bankDist) * (1.0 - smoothstep(0.84, 0.98, rawBank));
    col += mix(uShallowColor, uFoamColor, 0.55) * caustics * (0.14 + shallowMask * 0.28);

    // Sky Fresnel reflection & warm sunlit ripple glints
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 2.1);
    col = mix(col, uSkyReflectColor, 0.16 + fresnel * 0.38);

    vec3 halfVec = normalize(uSunDir + viewDir);
    float spec = pow(max(dot(normalize(vec3((ripA - 0.5) * 0.42, 1.0, (ripB - 0.5) * 0.42)), halfVec), 0.0), 26.0);
    col += uSunGlintColor * spec * uShimmerStrength * (0.72 + 0.35 * ripple);

    // Organic noise-broken shoreline foam + turbulent eddy streaks near rocks & bends
    float foamBreak = noise2(vWorldPos.xz * 7.2 - vec2(uTime * 0.38 * uFlowDir, uTime * 0.08));
    float shoreFoam = smoothstep(0.68, 0.94, bankDist + (foamBreak - 0.46) * 0.30);
    float currentRibbon = smoothstep(0.68, 0.90, noise2(vec2(flowU * 2.6, vUv.y * 16.0 + bankWarp * 5.0)));
    float centerStreak = currentRibbon * (1.0 - smoothstep(0.50, 0.88, rawBank));
    col = mix(col, uFoamColor, clamp(shoreFoam * 0.52 + centerStreak * 0.24, 0.0, 0.72));

    // Subtle dark wet-shore anchor rim right along the outer waterline
    float wetShoreBand = smoothstep(0.82, 0.98, rawBank);
    col = mix(col, uDeepColor * 0.58, wetShoreBand * 0.38);

    float edgeAlpha = 1.0 - smoothstep(0.88, 1.0, rawBank);
    gl_FragColor = vec4(col, 0.95 * edgeAlpha);
  }
`;

// Sculpted rounded river boulder geometry with wet-base -> sunlit/mossy-top vertex color gradient
function createRoundedBoulderGeometry(radius = 0.11) {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    const swell = 1.0 + 0.09 * Math.sin(nx * 4.2 + nz * 3.8) * Math.cos(ny * 3.5);
    const flatBase = ny < -0.2 ? 0.72 : 1.0;
    pos.setXYZ(i, x * swell, y * swell * flatBase, z * swell);

    const t = THREE.MathUtils.clamp((ny + 0.65) / 1.45, 0, 1);
    const s = t * t * (3 - 2 * t);
    // Wet darkened stone base -> warm dry grey-tan top with faint mossy green hint
    colors[i * 3] = 0.62 + 0.42 * s;
    colors[i * 3 + 1] = 0.66 + 0.40 * s;
    colors[i * 3 + 2] = 0.68 + 0.30 * s;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

// Sculpted 3D shoreline reed & cattail clump (vertex-colored blades + brown tips -> 1 InstancedMesh)
function createShoreReedGeometry() {
  const positions = [];
  const colors = [];
  const pushTri = (a, b, c, ca, cb, cc) => {
    positions.push(...a, ...b, ...c);
    colors.push(...ca, ...cb, ...cc);
  };
  const rootC = [0.22, 0.46, 0.30];
  const tipC = [0.64, 0.84, 0.42];
  const cattailC = [0.46, 0.30, 0.16];
  const bladeCount = 6;
  for (let b = 0; b < bladeCount; b++) {
    const ang = (b / bladeCount) * Math.PI * 2 + (b % 2) * 0.35;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const px = -sa;
    const pz = ca;
    const w = 0.015;
    const h = 0.15 + (b % 3) * 0.045;
    const lean = 0.042 + (b % 2) * 0.018;
    const ox = ca * 0.016;
    const oz = sa * 0.016;
    const p0 = [ox - px * w, 0, oz - pz * w];
    const p1 = [ox + px * w, 0, oz + pz * w];
    const p2 = [ox + ca * lean, h, oz + sa * lean];
    pushTri(p0, p1, p2, rootC, rootC, tipC);
    pushTri(p1, p0, p2, rootC, rootC, tipC);
    if (b % 3 === 0) {
      // Compact cattail seed head near reed tip
      const cx = ox + ca * (lean * 0.78);
      const cz = oz + sa * (lean * 0.78);
      const cy0 = h * 0.72;
      const cy1 = h * 0.96;
      const cw = 0.011;
      pushTri([cx - cw, cy0, cz], [cx + cw, cy0, cz], [cx, cy1, cz], cattailC, cattailC, cattailC);
      pushTri([cx, cy0, cz - cw], [cx, cy0, cz + cw], [cx, cy1, cz], cattailC, cattailC, cattailC);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

// --- PROCEDURAL CANVAS TEXTURES ---

function createSuperheroMuralTexture() {
  if (typeof document === "undefined") return null;
  const W = 1024;
  const H = 384;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  // Main blue upper & full comic facade matching Street View 6.33.07 ("Super Hungry"!)
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#1e3a8a");
  bg.addColorStop(0.55, "#1d4ed8");
  bg.addColorStop(1, "#312e81");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Warm fiery comic mural wash along ground floor
  const bgLow = ctx.createLinearGradient(0, H * 0.42, W, H);
  bgLow.addColorStop(0, "#1e293b");
  bgLow.addColorStop(0.28, "#b91c1c");
  bgLow.addColorStop(0.55, "#ea580c");
  bgLow.addColorStop(1, "#1e3a8a");
  ctx.fillStyle = bgLow;
  ctx.fillRect(0, H * 0.44, W, H * 0.56);

  // Dynamic starburst rays
  const bx = W * 0.46;
  const by = H * 0.65;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, H * 0.44, W, H * 0.56);
  ctx.clip();
  for (let i = 0; i < 20; i++) {
    const a0 = (i / 20) * Math.PI * 2;
    const a1 = a0 + 0.14;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(a0) * 620, by + Math.sin(a0) * 340);
    ctx.lineTo(bx + Math.cos(a1) * 620, by + Math.sin(a1) * 340);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? "rgba(250, 204, 21, 0.28)" : "rgba(255, 255, 255, 0.12)";
    ctx.fill();
  }

  // Far-left green superhero fist panel
  ctx.fillStyle = "#15803d";
  ctx.beginPath();
  ctx.arc(78, 322, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#facc15";
  ctx.beginPath();
  ctx.arc(165, 290, 28, 0, Math.PI * 2);
  ctx.fill();

  // Red & blue caped hero (left-center)
  ctx.fillStyle = "#dc2626";
  ctx.beginPath();
  ctx.moveTo(285, 210);
  ctx.lineTo(385, 195);
  ctx.lineTo(445, 360);
  ctx.lineTo(240, 365);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#2563eb";
  ctx.beginPath();
  ctx.ellipse(342, 268, 42, 68, -0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fde68a";
  ctx.beginPath();
  ctx.arc(336, 198, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#facc15";
  ctx.beginPath();
  ctx.moveTo(342, 240);
  ctx.lineTo(366, 258);
  ctx.lineTo(342, 282);
  ctx.lineTo(318, 258);
  ctx.closePath();
  ctx.fill();

  // Golden spiked energy hero leaping above
  ctx.fillStyle = "#facc15";
  for (let s = -2; s <= 2; s++) {
    ctx.beginPath();
    ctx.moveTo(476 + s * 10, 152);
    ctx.lineTo(468 + s * 14, 194);
    ctx.lineTo(486 + s * 12, 192);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "#ea580c";
  ctx.beginPath();
  ctx.ellipse(478, 248, 28, 52, 0.08, 0, Math.PI * 2);
  ctx.fill();

  // Dark-caped guardian hero (center-right)
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.moveTo(575, 206);
  ctx.lineTo(715, 208);
  ctx.lineTo(758, 365);
  ctx.lineTo(548, 368);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#334155";
  ctx.beginPath();
  ctx.ellipse(642, 268, 36, 62, 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#facc15";
  ctx.beginPath();
  ctx.ellipse(642, 250, 22, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Red/white/blue shield hero (right)
  ctx.fillStyle = "#dc2626";
  ctx.beginPath();
  ctx.arc(822, 282, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.arc(822, 282, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1d4ed8";
  ctx.beginPath();
  ctx.arc(822, 282, 15, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#dc2626";
  ctx.fillRect(892, 225, 86, 132);
  ctx.restore();

  // Upper 2nd-story dark-framed windows
  ctx.fillStyle = "#0b1120";
  ctx.fillRect(0, H * 0.42, W, 16);
  for (let i = 0; i < 6; i++) {
    const wx = 34 + i * 162;
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(wx, 34, 126, 92);
    ctx.fillStyle = "#bae6fd";
    ctx.globalAlpha = 0.42;
    ctx.fillRect(wx + 8, 42, 50, 76);
    ctx.fillRect(wx + 66, 42, 50, 76);
    ctx.globalAlpha = 1.0;
  }

  // Black awning signboards reading SUPER HUNGRY
  ctx.fillStyle = "#0b1120";
  ctx.fillRect(36, H * 0.42, 210, 38);
  ctx.fillRect(512, H * 0.42, 228, 38);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 22px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SUPER HUNGRY", 141, H * 0.42 + 19);
  ctx.fillText("SUPER HUNGRY", 626, H * 0.42 + 19);

  // Dark awning roof trim
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 14);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBlueBackFenceTexture() {
  if (typeof document === "undefined") return null;
  const W = 512;
  const H = 192;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#1d4ed8";
  ctx.fillRect(0, 0, W, H);
  // Corrugated metal ribs
  for (let x = 0; x < W; x += 14) {
    ctx.fillStyle = "rgba(15,23,42,0.22)";
    ctx.fillRect(x, 0, 3, H);
    ctx.fillStyle = "rgba(147,197,253,0.16)";
    ctx.fillRect(x + 3, 0, 2, H);
  }
  // Cute painted mascot circles + SUPER HUNGRY lettering
  ctx.fillStyle = "#dc2626";
  ctx.beginPath();
  ctx.arc(82, 108, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.arc(82, 108, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#facc15";
  ctx.beginPath();
  ctx.arc(178, 96, 26, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 36px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SUPER HUNGRY", 358, 96);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createOrangeCornerWallTexture() {
  if (typeof document === "undefined") return null;
  const W = 512;
  const H = 256;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  // Golden-yellow stucco field with bold burnt-orange pilasters (Street View 6.33.07 right side!)
  ctx.fillStyle = "#f59e0b";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#fbbf24";
  ctx.fillRect(20, 22, W - 40, H - 38);

  ctx.fillStyle = "#ea580c";
  ctx.fillRect(0, 0, W, 22);
  ctx.fillRect(0, H - 22, W, 22);
  ctx.fillRect(0, 0, 24, H);
  ctx.fillRect(W * 0.34, 0, 26, H);
  ctx.fillRect(W * 0.68, 0, 26, H);
  ctx.fillRect(W - 24, 0, 24, H);

  // Upper decorative oval clerestory lattice cutouts
  for (const ox of [96, 262, 424]) {
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.ellipse(ox, 58, 48, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fde68a";
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  // Lower dark wrought-iron ornate security grilles in all 3 bays
  for (const gx of [36, 208, 376]) {
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(gx, 108, 114, 106);
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 3;
    for (let x = gx + 12; x < gx + 110; x += 18) {
      ctx.beginPath();
      ctx.moveTo(x, 108);
      ctx.lineTo(x, 214);
      ctx.stroke();
    }
    for (let y = 128; y <= 200; y += 22) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx + 114, y);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRibbedTerracottaRoofTexture() {
  if (typeof document === "undefined") return null;
  const W = 256;
  const H = 256;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#d95b2b";
  ctx.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 16) {
    ctx.fillStyle = "rgba(124, 45, 18, 0.35)";
    ctx.fillRect(x, 0, 3, H);
    ctx.fillStyle = "rgba(254, 215, 170, 0.24)";
    ctx.fillRect(x + 3, 0, 4, H);
  }
  for (let y = 0; y < H; y += 64) {
    ctx.fillStyle = "rgba(67, 20, 7, 0.26)";
    ctx.fillRect(0, y, W, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 5);
  return tex;
}

function normalizeSignCss(color, fallbackHex) {
  if (typeof color === "number") return hexToCss(color);
  if (typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color)) {
    return hexToCss(parseInt(color.slice(1), 16));
  }
  return hexToCss(fallbackHex);
}

function createSignTexture(title, subtitle = "", bg = "#15803d", fg = "#ded8ce", border = "#d6ae38") {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  const bgCss = normalizeSignCss(bg, 0x15803d);
  const fgCss = normalizeSignCss(fg, 0xded8ce);
  const borderCss = normalizeSignCss(border, 0xd6ae38);

  ctx.fillStyle = bgCss;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = borderCss;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 140);

  ctx.fillStyle = fgCss;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (subtitle) {
    ctx.font = "bold 40px system-ui, sans-serif";
    ctx.fillText(title, 256, 58);
    ctx.font = "600 26px system-ui, sans-serif";
    ctx.fillStyle = borderCss;
    ctx.fillText(subtitle, 256, 108);
  } else {
    ctx.font = "bold 44px system-ui, sans-serif";
    ctx.fillText(title, 256, 80);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPeriOvalSignTexture() {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#1e293b";
  ctx.fillRect(0, 0, 512, 192);

  // Iconic red oval PERI badge
  ctx.fillStyle = "#dc2626";
  ctx.beginPath();
  ctx.ellipse(256, 86, 178, 64, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = "#f8fafc";
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.font = "900 72px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("PERI", 256, 88);

  ctx.fillStyle = "#fde68a";
  ctx.font = "700 22px system-ui, sans-serif";
  ctx.fillText("SAN ANTONIO", 256, 168);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNaturalBankTexture() {
  if (typeof document === "undefined") return null;
  const W = 256;
  const H = 256;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#e8e6df";
  ctx.fillRect(0, 0, W, H);

  const texRng = createSeededRng(20260416);
  // Subtle earthen strata & pebble grain so vertex-colored taludes never read as smooth concrete
  for (let i = 0; i < 650; i++) {
    const x = texRng() * W;
    const y = texRng() * H;
    const rx = 2 + texRng() * 14;
    const ry = 1.5 + texRng() * 6;
    const shade = Math.floor(185 + texRng() * 65);
    const warm = Math.floor(texRng() * 12);
    ctx.fillStyle = `rgba(${Math.min(255, shade + warm)}, ${shade}, ${Math.max(150, shade - warm)}, ${0.14 + texRng() * 0.18})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, texRng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 180; i++) {
    const x = texRng() * W;
    const y = texRng() * H;
    const r = 1 + texRng() * 3.2;
    ctx.fillStyle = `rgba(92, 82, 68, ${0.12 + texRng() * 0.16})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 2.5);
  return tex;
}

function hexToCss(hex) {
  return `#${clampAlbedoHex(hex).toString(16).padStart(6, "0")}`;
}

function createImpactModularPanelTexture() {
  if (typeof document === "undefined") return null;
  const W = 512;
  const H = 256;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  ctx.fillStyle = hexToCss(0x252d38);
  ctx.fillRect(0, 0, W, H);

  const cols = 8;
  const rows = 4;
  const pw = W / cols;
  const ph = H / rows;
  const pRng = createSeededRng(20261222);
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const shadeShift = Math.floor((pRng() - 0.5) * 10);
      const baseR = Math.max(28, Math.min(54, 37 + shadeShift));
      const baseG = Math.max(33, Math.min(62, 45 + shadeShift));
      const baseB = Math.max(40, Math.min(74, 56 + shadeShift));
      ctx.fillStyle = `rgb(${baseR}, ${baseG}, ${baseB})`;
      ctx.fillRect(col * pw + 2, r * ph + 2, pw - 4, ph - 4);
    }
  }
  // Crisp modular grid seams
  ctx.strokeStyle = hexToCss(0x1c2128);
  ctx.lineWidth = 3;
  for (let col = 0; col <= cols; col++) {
    ctx.beginPath();
    ctx.moveTo(col * pw, 0);
    ctx.lineTo(col * pw, H);
    ctx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * ph);
    ctx.lineTo(W, r * ph);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function createImpactLogoSignTexture() {
  if (typeof document === "undefined") return null;
  const W = 512;
  const H = 160;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  ctx.fillStyle = hexToCss(0x232b36);
  ctx.fillRect(0, 0, W, H);

  // Stylized coral-red Impact emblem on the left
  const coral = hexToCss(0xd64b43);
  const lightGrey = hexToCss(0xd4d2cc);
  ctx.fillStyle = coral;
  ctx.beginPath();
  ctx.arc(92, 80, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hexToCss(0x232b36);
  ctx.beginPath();
  ctx.arc(92, 80, 24, 0, Math.PI * 2);
  ctx.fill();
  // Diagonal coral slash/wave accent
  ctx.strokeStyle = coral;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(64, 108);
  ctx.lineTo(122, 52);
  ctx.stroke();

  // "IMPACT" in clean light grey typography
  ctx.fillStyle = lightGrey;
  ctx.font = "900 72px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("IMPACT", 156, 76);

  ctx.fillStyle = hexToCss(0x9aa4b0);
  ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillText("IGLESIA EVANGÉLICA GLOBAL", 160, 126);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFarmaciaSignTexture() {
  if (typeof document === "undefined") return null;
  const W = 512;
  const H = 160;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  ctx.fillStyle = hexToCss(WORLD_PALETTE.walls.cream);
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = hexToCss(0x2f855a);
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, W - 16, H - 16);

  // Green pharmacy cross icon
  ctx.fillStyle = hexToCss(0x2f855a);
  ctx.fillRect(58, 36, 26, 88);
  ctx.fillRect(27, 67, 88, 26);

  // Sky-blue subtle bottom accent bar
  ctx.fillStyle = hexToCss(0x3a82a8);
  ctx.fillRect(136, 114, 342, 10);

  ctx.fillStyle = hexToCss(0x204d3a);
  ctx.font = "900 60px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("FARMACIA", 136, 72);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTenKphDecalTexture() {
  if (typeof document === "undefined") return null;
  const W = 256;
  const H = 128;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, W, H);

  ctx.fillStyle = hexToCss(WORLD_PALETTE.roads.lineWhite);
  ctx.globalAlpha = 0.85;
  ctx.font = "900 62px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("10 KPH", W * 0.5, H * 0.52);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGreenGlazedTileTexture() {
  if (typeof document === "undefined") return null;
  const W = 256;
  const H = 256;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  ctx.fillStyle = hexToCss(0x2b754c);
  ctx.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 16) {
    ctx.fillStyle = "rgba(20, 58, 36, 0.35)";
    ctx.fillRect(x, 0, 4, H);
    ctx.fillStyle = "rgba(154, 214, 178, 0.22)";
    ctx.fillRect(x + 4, 0, 4, H);
  }
  for (let y = 0; y < H; y += 32) {
    ctx.fillStyle = "rgba(18, 44, 28, 0.25)";
    ctx.fillRect(0, y, W, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createBrickFacadeTexture() {
  if (typeof document === "undefined") return null;
  const W = 256;
  const H = 128;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  ctx.fillStyle = hexToCss(0x8c3f2e);
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = hexToCss(0xb8a99a);
  ctx.lineWidth = 2;
  const rows = 8;
  const cols = 8;
  const rh = H / rows;
  const cw = W / cols;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
    const offset = (r % 2) * (cw * 0.5);
    for (let col = 0; col <= cols; col++) {
      const x = (col * cw + offset) % W;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + rh);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

// --- GEOMETRY HELPERS ---

function buildChainLinkFenceSpan(group, x0, z0, x1, z1, baseY, height = 0.24, postMat, meshMat) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.08) return;
  const ang = Math.atan2(x1 - x0, z1 - z0);

  const panel = new THREE.Mesh(new THREE.PlaneGeometry(len, height), meshMat);
  panel.position.set((x0 + x1) * 0.5, baseY + height * 0.5, (z0 + z1) * 0.5);
  panel.rotation.y = ang + Math.PI * 0.5;
  group.add(panel);

  const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 6), postMat);
  topRail.rotation.z = Math.PI * 0.5;
  topRail.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
  topRail.position.set((x0 + x1) * 0.5, baseY + height, (z0 + z1) * 0.5);
  group.add(topRail);

  const posts = Math.max(2, Math.round(len / 0.52) + 1);
  for (let i = 0; i < posts; i++) {
    const t = posts === 1 ? 0.5 : i / (posts - 1);
    const px = THREE.MathUtils.lerp(x0, x1, t);
    const pz = THREE.MathUtils.lerp(z0, z1, t);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, height + 0.03, 6), postMat);
    post.position.set(px, baseY + (height + 0.03) * 0.5, pz);
    post.castShadow = true;
    group.add(post);
  }
}

function buildYellowTubularPedestrianRail(
  group,
  ptsXZ,
  baseY,
  railMat,
  railHeight = SAUCITOS_YELLOW_RAIL_HEIGHT
) {
  const topY = baseY + railHeight;
  const midY = baseY + railHeight * 0.54;
  const topCurvePts = ptsXZ.map(([x, z]) => new THREE.Vector3(x, topY, z));
  const midCurvePts = ptsXZ.map(([x, z]) => new THREE.Vector3(x, midY, z));
  const topCurve = new THREE.CatmullRomCurve3(topCurvePts, false, "catmullrom", 0.25);
  const midCurve = new THREE.CatmullRomCurve3(midCurvePts, false, "catmullrom", 0.25);

  const railSegs = Math.max(16, ptsXZ.length * 6);
  const topRail = new THREE.Mesh(new THREE.TubeGeometry(topCurve, railSegs, 0.0055, 6, false), railMat);
  topRail.castShadow = true;
  group.add(topRail);

  const midRail = new THREE.Mesh(new THREE.TubeGeometry(midCurve, railSegs, 0.0042, 6, false), railMat);
  midRail.castShadow = true;
  group.add(midRail);

  const totalLen = topCurve.getLength();
  const postCount = Math.max(5, Math.round(totalLen / 0.24) + 1);
  const postH = railHeight + 0.003;
  const postGeo = new THREE.CylinderGeometry(0.0055, 0.0062, postH, 6);
  for (let i = 0; i < postCount; i++) {
    const p = topCurve.getPoint(i / (postCount - 1));
    const post = new THREE.Mesh(postGeo, railMat);
    post.position.set(p.x, baseY + postH * 0.5, p.z);
    post.castShadow = true;
    group.add(post);
  }
}

function buildCanyonStaircase(group, x, topZ, bottomZ, topY, bottomY, width, stoneMat) {
  const steps = 10;
  const dz = bottomZ - topZ;
  const dy = bottomY - topY;
  const stepD = Math.abs(dz) / steps;
  const stepH = Math.abs(dy) / steps + 0.02;

  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const sz = THREE.MathUtils.lerp(topZ, bottomZ, t);
    const sy = THREE.MathUtils.lerp(topY, bottomY, t);
    const tread = new THREE.Mesh(new THREE.BoxGeometry(width, stepH, stepD * 1.18), stoneMat);
    tread.position.set(x, sy - stepH * 0.3, sz);
    tread.castShadow = true;
    tread.receiveShadow = true;
    group.add(tread);
  }
}

function buildSimpleParkedCar(colorHex, baseY, x, z, rotY) {
  const car = new THREE.Group();
  car.position.set(x, baseY, z);
  car.rotation.y = rotY;

  const geo = sharedVehicleGeometries;
  const mats = getSharedVehicleMaterialsCache();
  const bodyMat = getCachedPaintMaterial(colorHex);

  const shadow = new THREE.Mesh(
    getContactShadowPlaneGeo(),
    getContactShadowMaterial({ opacity: 0.44, polygonOffset: true })
  );
  shadow.name = "simpleCarContactShadow";
  shadow.scale.set(0.52, 1, 0.27);
  shadow.position.y = 0.003;
  shadow.castShadow = false;
  shadow.receiveShadow = false;
  shadow.renderOrder = 1;
  shadow.raycast = () => {};
  car.add(shadow);

  // Align shared +Z-forward vehicle geometries with tiribiRiverSector's +X-forward parking lot cars
  const bodyGroup = new THREE.Group();
  bodyGroup.rotation.y = Math.PI * 0.5;
  car.add(bodyGroup);

  const addPart = (geometry, sx, sy, sz, px, py, pz, mat, cast = true) => {
    const m = new THREE.Mesh(geometry, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(px, py, pz);
    m.castShadow = cast;
    m.receiveShadow = true;
    bodyGroup.add(m);
    return m;
  };

  // Beveled sedan silhouette (matches original 0.42 length x 0.20 width x ~0.21 height)
  addPart(geo.chassisSedan, 0.20, 0.092, 0.42, 0, 0.084, 0, bodyMat, true);
  addPart(geo.cabinSedan, 0.172, 0.084, 0.232, 0, 0.164, -0.02, bodyMat, true);
  // Differentiated dark window surround, slate-blue glass & B-pillar
  addPart(geo.cabinSedan, 0.176, 0.056, 0.234, 0, 0.160, -0.02, mats.windowFrame, false);
  addPart(geo.cabinSedan, 0.179, 0.048, 0.230, 0, 0.160, -0.02, mats.glass, false);
  addPart(geo.unitBox, 0.181, 0.052, 0.013, 0, 0.161, -0.010, mats.windowFrame, false);
  // Side mirrors
  addPart(geo.unitBox, 0.018, 0.014, 0.022, -0.102, 0.132, 0.058, mats.windowFrame, false);
  addPart(geo.unitBox, 0.018, 0.014, 0.022, 0.102, 0.132, 0.058, mats.windowFrame, false);
  // Molded front & rear bumpers, dark grille & plates
  addPart(geo.bumperBar, 0.204, 0.028, 0.028, 0, 0.050, 0.212, mats.bumper, false);
  addPart(geo.bumperBar, 0.204, 0.028, 0.028, 0, 0.050, -0.212, mats.bumper, false);
  addPart(geo.unitBox, 0.080, 0.026, 0.014, 0, 0.090, 0.210, mats.grille, false);
  addPart(geo.unitBox, 0.046, 0.015, 0.008, 0, 0.050, 0.222, mats.plate, false);
  addPart(geo.unitBox, 0.046, 0.015, 0.008, 0, 0.054, -0.222, mats.plate, false);
  // Recessed headlights & taillights
  for (const sx of [-0.064, 0.064]) {
    addPart(geo.unitBox, 0.046, 0.024, 0.012, sx, 0.090, 0.209, mats.grille, false);
    addPart(geo.unitBox, 0.038, 0.018, 0.010, sx, 0.090, 0.213, mats.headlight, false);
    addPart(geo.unitBox, 0.046, 0.024, 0.012, sx, 0.090, -0.209, mats.grille, false);
    addPart(geo.unitBox, 0.038, 0.018, 0.010, sx, 0.090, -0.213, mats.taillight, false);
  }
  // 4 volumetric wheels with recessed metallic rims & dark wheel arches
  for (const wz of [-0.13, 0.13]) {
    for (const wx of [-0.095, 0.095]) {
      addPart(geo.wheelCyl, 0.042, 0.080, 0.080, wx, 0.040, wz, mats.tire, false);
      addPart(geo.rimCyl, 0.042, 0.080, 0.080, wx, 0.040, wz, mats.rim, false);
      addPart(geo.wheelArch, 0.020, 0.045, 0.094, wx + Math.sign(wx) * 0.006, 0.062, wz, mats.windowFrame, false);
    }
  }
  return car;
}

// Shared unit geometries for buildCostaRicanHouse (zero per-house BufferGeometry allocations)
const SHARED_HOUSE_BOX_GEO = new THREE.BoxGeometry(1, 1, 1);
const SHARED_HOUSE_ROOF_GEO = (() => {
  // Gable roof cross-section in YZ (ridge along X, base y=0, fascia y=0.24, ridge y=1.0)
  const s = new THREE.Shape();
  s.moveTo(-0.5, 0);
  s.lineTo(0.5, 0);
  s.lineTo(0.5, 0.24);
  s.lineTo(0, 1.0);
  s.lineTo(-0.5, 0.24);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  // Extrude is along +Z -> rotate Y by +PI/2 so cross-section lies in YZ and extrusion runs along X
  geo.rotateY(Math.PI * 0.5);
  geo.translate(-0.5, 0, 0);
  geo.computeVertexNormals();
  return geo;
})();

function buildCostaRicanHouse(group, x, z, baseY, w, d, h, wallKey, roofKey, rotY = 0) {
  const house = new THREE.Group();
  house.position.set(x, baseY, z);
  house.rotation.y = rotY;

  const wallMat = getUnifiedWallMat(wallKey);
  const roofMat = getUnifiedRoofMat(roofKey);
  const frameMat = getUnifiedRoofMat("graphite");
  const doorMat = getUnifiedRoofMat("brown");
  const sillMat = getUnifiedWallMat("cream");
  const glassMat = getUnifiedGlassMat("day");

  // Ground-contact concrete plinth + subtle AO skirt calibrated to house scale
  const plinthH = 0.026;
  const plinth = createContactPlinth(w + 0.04, d + 0.04, plinthH, {
    colorKey: "concrete",
    skirtMargin: 0.055,
  });
  house.add(plinth);

  const body = new THREE.Mesh(SHARED_HOUSE_BOX_GEO, wallMat);
  body.scale.set(w, h, d);
  body.position.y = h * 0.5;
  body.castShadow = true;
  body.receiveShadow = true;
  house.add(body);

  // Pitched gable roof with overhanging eaves (alero)
  const roofH = Math.max(0.11, h * 0.36);
  const roof = new THREE.Mesh(SHARED_HOUSE_ROOF_GEO, roofMat);
  roof.scale.set(w + 0.12, roofH, d + 0.14);
  roof.position.y = h - 0.008;
  roof.castShadow = true;
  roof.receiveShadow = true;
  house.add(roof);

  // Front door with legible 3D frame + recessed wooden leaf
  const doorW = w * 0.23;
  const doorH = h * 0.58;
  const doorX = -w * 0.20;
  const frontZ = -d * 0.5;

  const doorFrame = new THREE.Mesh(SHARED_HOUSE_BOX_GEO, frameMat);
  doorFrame.scale.set(doorW + 0.036, doorH + 0.028, 0.024);
  doorFrame.position.set(doorX, plinthH + (doorH + 0.028) * 0.5 - 0.006, frontZ - 0.006);
  house.add(doorFrame);

  const doorLeaf = new THREE.Mesh(SHARED_HOUSE_BOX_GEO, doorMat);
  doorLeaf.scale.set(doorW, doorH, 0.018);
  doorLeaf.position.set(doorX, plinthH + doorH * 0.5 - 0.006, frontZ - 0.012);
  house.add(doorLeaf);

  // Front window with volumetric frame, glazed pane, and projecting windowsill
  const winW = w * 0.30;
  const winH = h * 0.30;
  const winX = w * 0.20;
  const winY = h * 0.54;

  const winFrame = new THREE.Mesh(SHARED_HOUSE_BOX_GEO, frameMat);
  winFrame.scale.set(winW + 0.036, winH + 0.032, 0.024);
  winFrame.position.set(winX, winY, frontZ - 0.006);
  house.add(winFrame);

  const winGlass = new THREE.Mesh(SHARED_HOUSE_BOX_GEO, glassMat);
  winGlass.scale.set(winW, winH, 0.016);
  winGlass.position.set(winX, winY, frontZ - 0.014);
  house.add(winGlass);

  const winSill = new THREE.Mesh(SHARED_HOUSE_BOX_GEO, sillMat);
  winSill.scale.set(winW + 0.055, 0.018, 0.038);
  winSill.position.set(winX, winY - winH * 0.5 - 0.012, frontZ - 0.015);
  house.add(winSill);

  group.add(house);
}

/**
 * Builds the deeply sunken Río Tiribí canyon + lush continuous Corredor Biológico,
 * concrete bridges with deep piers, exact end-of-Bulevar C. 39 dead-end plaza (Street View 6.33.07),
 * enlarged Peri • San Antonio supermarket + neighboring houses, Parque Clavelones,
 * and open fence-free Parque Los Saucitos canyon overlook with stairs to the river.
 */
export function createTiribiRiverSector({
  scene,
  avgRoadY = 1.122,
  sidewalkY = 1.136,
  nav = null,
}) {
  const root = new THREE.Group();
  root.name = "tiribiRiverSector";
  const rng = createSeededRng(20261218);

  const waterY = avgRoadY - CANYON_DEPTH;
  const bedY = waterY - 0.14;

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc2beb4, roughness: 0.90, metalness: 0.02 });
  const darkConcreteMat = new THREE.MeshStandardMaterial({ color: 0x6f6e67, roughness: 0.94, metalness: 0.02 });
  const asphaltMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.roads.asphalt),
    roughness: 0.89,
    metalness: 0.0,
  });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.45, metalness: 0.65 });
  const yellowCurbMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.48, metalness: 0.08 });
  const yellowRailMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.25 });
  const greenBenchMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.65, metalness: 0.1 });
  const stoneStairMat = new THREE.MeshStandardMaterial({ color: 0xa69f91, roughness: 0.92 });
  const fenceMeshMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.55,
    metalness: 0.55,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
  });

  // ------------------------------------------------------------------
  // 1) DEEP SCULPTED 3D RÍO TIRIBÍ CANYON GORGE & REFLECTIVE WATER
  //    + TRIBUTARY CREEK ("QUEBRADA AFLUENTE") & "Y" CONFLUENCE BEHIND WAREHOUSE
  // ------------------------------------------------------------------
  const waterPts = RIO_TIRIBI_POLYLINE.map(([x, z]) => new THREE.Vector3(x, waterY, z));
  const riverCurve = new THREE.CatmullRomCurve3(waterPts);
  const segsU = 144;
  const up = new THREE.Vector3(0, 1, 0);
  const confluenceX = TIRIBI_TRIBUTARY_CONFLUENCE.x;

  // Deterministic organic bank width variation (wider pools in curves, narrower runs in straights)
  // Kept strictly inside isInTiribiWaterwayBlocked while breaking the constant-width ribbon
  const sampleRiverOrganicBank = (u, px) => {
    const distConf = Math.abs(px - confluenceX);
    const distBridge = Math.abs(px - RUTA_207_BRIDGE_CENTER_X);
    const dampConf = distConf < 0.85 ? THREE.MathUtils.smoothstep(distConf, 0.22, 0.85) : 1.0;
    const dampBridge = distBridge < 0.90 ? THREE.MathUtils.smoothstep(distBridge, 0.28, 0.90) : 1.0;
    const damp = dampConf * dampBridge;
    // Broad natural pool widenings / narrowings synchronized with terrainLoader.js
    const poolWave = 1.0 + damp * (0.17 * Math.sin(px * 0.52 + 0.9) + 0.08 * Math.cos(u * 17.0 - 0.5));
    const leftFactor =
      poolWave *
      (1.0 + damp * (0.12 * Math.sin(u * 23.0 + 0.45) + 0.05 * Math.cos(u * 53.0 - 1.15)));
    const rightFactor =
      poolWave *
      (1.0 + damp * (0.12 * Math.sin(u * 19.0 + 2.35) + 0.05 * Math.sin(u * 47.0 + 0.85)));
    const centerShift =
      damp * (0.048 * Math.sin(u * 29.0 + 0.7) + 0.020 * Math.cos(u * 61.0 - 0.5));
    return {
      leftFactor: THREE.MathUtils.clamp(leftFactor, 0.76, 1.28),
      rightFactor: THREE.MathUtils.clamp(rightFactor, 0.76, 1.28),
      centerShift,
    };
  };

  // 1a) Sculpted 2-tone natural earthen/mossy canyon trough + organic grass-earth lip skirt
  //     Outer grass skirt sits flush above the terrain cutout (sidewalkY + 0.004 -> sidewalkY - 0.006)
  //     to hide any geometric terrain discard step along the banks and Y-confluence!
  // Cross-section profile [offsetFromCenter, heightY, r, g, b, isOuterRim, bankJitterScale]
  const profile = [
    [-1.02, sidewalkY - 0.008, 0.14, 0.35, 0.12, true,  0.0], // Outer north grass skirt tuck
    [-0.76, sidewalkY + 0.004, 0.15, 0.33, 0.12, true,  0.3], // North raised organic grass-earth lip covering cutout seam
    [-0.58, sidewalkY - 0.055, 0.18, 0.28, 0.11, false, 0.9], // North mossy upper slope
    [-0.46, waterY + 0.21,     0.27, 0.19, 0.11, false, 1.0], // North mid-talud rich brown earth
    [-0.36, waterY + 0.04,     0.11, 0.09, 0.065, false, 0.8], // North dark wet-shore anchor band
    [-0.22, bedY + 0.02,       0.12, 0.13, 0.09, false, 0.4], // North riverbed cobble shelf
    [ 0.00, bedY,              0.09, 0.11, 0.08, false, 0.0], // Deep riverbed center
    [ 0.22, bedY + 0.02,       0.12, 0.13, 0.09, false, 0.4], // South riverbed cobble shelf
    [ 0.36, waterY + 0.04,     0.11, 0.09, 0.065, false, 0.8], // South dark wet-shore anchor band
    [ 0.46, waterY + 0.21,     0.27, 0.19, 0.11, false, 1.0], // South mid-talud rich brown earth
    [ 0.58, sidewalkY - 0.055, 0.18, 0.28, 0.11, false, 0.9], // South mossy upper slope
    [ 0.76, sidewalkY + 0.004, 0.15, 0.33, 0.12, true,  0.3], // South raised organic grass-earth lip covering cutout seam
    [ 1.02, sidewalkY - 0.008, 0.14, 0.35, 0.12, true,  0.0], // Outer south grass skirt tuck
  ];
  const profN = profile.length;
  const cPos = new Float32Array((segsU + 1) * profN * 3);
  const cCol = new Float32Array((segsU + 1) * profN * 3);
  const cUv = new Float32Array((segsU + 1) * profN * 2);
  const cIdx = [];

  for (let ui = 0; ui <= segsU; ui++) {
    const u = ui / segsU;
    const p = riverCurve.getPoint(u);
    const tangent = riverCurve.getTangent(u).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const { leftFactor, rightFactor, centerShift } = sampleRiverOrganicBank(u, p.x);
    const mottleA = Math.sin(u * 46.0) * 0.032 + Math.cos(u * 19.0) * 0.020;
    const mottleB = Math.sin(u * 79.0 + 1.4) * 0.024;

    // Smoothly carve open the south canyon wall right at the tributary "Y" confluence
    const distConfX = Math.abs(p.x - confluenceX);
    const confOpen = distConfX < 0.72 ? Math.pow(Math.cos((distConfX / 0.72) * Math.PI * 0.5), 1.5) : 0;

    // Tuck the raised grass skirt cleanly beneath bridge decks & staircase landings
    const nearRuta207 = Math.abs(p.x - RUTA_207_BRIDGE_CENTER_X) < 0.72;
    const nearRuta207SouthApproach = Math.abs(p.x - RUTA_207_BRIDGE_CENTER_X) < 1.25;
    const nearDiag66 = Math.abs(p.x - DIAG_66_BRIDGE_CENTER_X) < 0.62;
    const nearStair =
      Math.abs(p.x - -1.42) < 0.45 ||
      Math.abs(p.x - -10.15) < 0.45 ||
      Math.abs(p.x - 5.68) < 0.45;
    const skirtDrop = nearRuta207 || nearDiag66 ? 0.042 : nearStair ? 0.012 : 0.0;

    for (let pi = 0; pi < profN; pi++) {
      const [off, basePy, r, g, b, isOuterRim, jitterScale] = profile[pi];
      const sideFactor = off < 0 ? leftFactor : off > 0 ? rightFactor : 1.0;
      const rimWave = isOuterRim ? 1.0 + 0.08 * Math.sin(u * 37.0 + (off < 0 ? 0.4 : 2.1)) : 1.0;
      const effFactor = isOuterRim ? Math.max(1.0, sideFactor) * rimWave : sideFactor;
      const microY =
        jitterScale > 0
          ? jitterScale * (0.020 * Math.sin(u * 67.0 + pi * 1.7) + 0.012 * Math.cos(u * 113.0 - pi * 2.1))
          : 0;
      const localSkirtDrop = isOuterRim && off > 0 && nearRuta207SouthApproach ? Math.max(skirtDrop, 0.042) : skirtDrop;
      let py = basePy + microY - (isOuterRim ? localSkirtDrop : 0);
      if (off > 0.20 && confOpen > 0) {
        py = THREE.MathUtils.lerp(py, bedY + 0.01, confOpen);
      }
      const scaledOff = centerShift + off * effFactor;
      const idx = ui * profN + pi;
      cPos[idx * 3] = p.x + normal.x * scaledOff;
      cPos[idx * 3 + 1] = py;
      cPos[idx * 3 + 2] = p.z + normal.z * scaledOff;
      cUv[idx * 2] = u;
      cUv[idx * 2 + 1] = pi / (profN - 1);
      const localMottle = mottleA + mottleB * (pi % 2 === 0 ? 1 : -0.7);
      cCol[idx * 3] = Math.max(0, r + localMottle * 0.65);
      cCol[idx * 3 + 1] = Math.max(0, g + localMottle * 0.95);
      cCol[idx * 3 + 2] = Math.max(0, b + localMottle * 0.35);
    }
  }
  for (let ui = 0; ui < segsU; ui++) {
    for (let pi = 0; pi < profN - 1; pi++) {
      const a = ui * profN + pi;
      const b = a + 1;
      const c = (ui + 1) * profN + pi;
      const d = c + 1;
      cIdx.push(a, b, c, b, d, c);
    }
  }
  const canyonGeo = new THREE.BufferGeometry();
  canyonGeo.setAttribute("position", new THREE.BufferAttribute(cPos, 3));
  canyonGeo.setAttribute("color", new THREE.BufferAttribute(cCol, 3));
  canyonGeo.setAttribute("uv", new THREE.BufferAttribute(cUv, 2));
  canyonGeo.setIndex(cIdx);
  canyonGeo.computeVertexNormals();
  const naturalBankTex = createNaturalBankTexture();
  const canyonMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: naturalBankTex || null,
    bumpMap: naturalBankTex || null,
    bumpScale: 0.018,
    roughness: 0.97,
    metalness: 0.01,
    side: THREE.DoubleSide,
  });
  const canyonMesh = new THREE.Mesh(canyonGeo, canyonMat);
  canyonMesh.name = "rioTiribiCanyon";
  canyonMesh.receiveShadow = true;
  root.add(canyonMesh);

  // 1b) Animated reflective water ribbon resting DEEP inside the Río Tiribí canyon gorge!
  //     Helper builds decoupled materials so Río Tiribí flows East -> West (uFlowDir = -1.0)
  //     while the tributary creek flows South -> North INTO the Y-confluence (uFlowDir = +1.0).
  const createWaterMaterial = (flowDir) =>
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uFlowDir: { value: flowDir },
        uDeepColor: { value: new THREE.Color(clampAlbedoHex(0x165c5e)) },
        uShallowColor: { value: new THREE.Color(clampAlbedoHex(0x2fa69b)) },
        uFoamColor: { value: new THREE.Color(clampAlbedoHex(0xdff2ee)) },
        uSkyReflectColor: { value: new THREE.Color(clampAlbedoHex(0x8bcbe2)) },
        uSunGlintColor: { value: new THREE.Color(clampAlbedoHex(0xfff0cc)) },
        uSunDir: { value: new THREE.Vector3(29, 22, 16).normalize() },
        uShimmerStrength: { value: 0.72 },
      },
      vertexShader: TIRIBI_WATER_VERTEX,
      fragmentShader: TIRIBI_WATER_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

  const riverMat = createWaterMaterial(-1.0); // Inverted: flows downstream East -> West
  const tribWaterMat = createWaterMaterial(1.0); // Flows South -> North into the Y-confluence

  const segsV = 6;
  const rPos = new Float32Array((segsU + 1) * (segsV + 1) * 3);
  const rUv = new Float32Array((segsU + 1) * (segsV + 1) * 2);
  const rIdx = [];
  const baseRiverWaterHalfW = RIO_TIRIBI_HALF_WIDTH - 0.13;

  for (let ui = 0; ui <= segsU; ui++) {
    const u = ui / segsU;
    const p = riverCurve.getPoint(u);
    const tangent = riverCurve.getTangent(u).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const { leftFactor, rightFactor, centerShift } = sampleRiverOrganicBank(u, p.x);
    const leftHalfW = baseRiverWaterHalfW * leftFactor;
    const rightHalfW = baseRiverWaterHalfW * rightFactor;

    for (let vi = 0; vi <= segsV; vi++) {
      const v = vi / segsV;
      const offset = centerShift + THREE.MathUtils.lerp(-leftHalfW, rightHalfW, v);
      const idx = ui * (segsV + 1) + vi;
      rPos[idx * 3] = p.x + normal.x * offset;
      rPos[idx * 3 + 1] = waterY;
      rPos[idx * 3 + 2] = p.z + normal.z * offset;
      rUv[idx * 2] = u;
      rUv[idx * 2 + 1] = v;
    }
  }
  for (let ui = 0; ui < segsU; ui++) {
    for (let vi = 0; vi < segsV; vi++) {
      const a = ui * (segsV + 1) + vi;
      const b = a + 1;
      const c = (ui + 1) * (segsV + 1) + vi;
      const d = c + 1;
      rIdx.push(a, b, c, b, d, c);
    }
  }
  const riverGeo = new THREE.BufferGeometry();
  riverGeo.setAttribute("position", new THREE.BufferAttribute(rPos, 3));
  riverGeo.setAttribute("uv", new THREE.BufferAttribute(rUv, 2));
  riverGeo.setIndex(rIdx);
  riverGeo.computeVertexNormals();

  const riverMesh = new THREE.Mesh(riverGeo, riverMat);
  riverMesh.name = "rioTiribiWater";
  riverMesh.renderOrder = 2;
  root.add(riverMesh);

  // 1c) Secondary Tributary Creek ("Quebrada Afluente") canyon & water ribbon behind grey warehouse
  //     Flowing from SW/S -> west/NW flank of grey warehouse -> clean "Y" confluence with Río Tiribí
  const tribPts = TIRIBI_TRIBUTARY_POLYLINE.map(([x, z]) => new THREE.Vector3(x, waterY, z));
  const tribCurve = new THREE.CatmullRomCurve3(tribPts);
  const tribSegsU = 52;

  const sampleTribOrganicBank = (u) => {
    // Damp organic width variation near the Y-confluence (u > 0.78) so the liquid join stays seamless
    const damp = u > 0.78 ? Math.max(0, 1.0 - (u - 0.78) / 0.18) : 1.0;
    const poolWave = 1.0 + damp * (0.16 * Math.sin(u * 11.5 + 0.4));
    const leftFactor =
      poolWave *
      (1.0 + damp * (0.12 * Math.sin(u * 17.0 + 0.8) + 0.05 * Math.cos(u * 37.0 - 0.6)));
    const rightFactor =
      poolWave *
      (1.0 + damp * (0.12 * Math.sin(u * 15.0 + 2.6) + 0.05 * Math.sin(u * 33.0 + 1.1)));
    const centerShift = damp * (0.030 * Math.sin(u * 21.0 + 0.3));
    return {
      leftFactor: THREE.MathUtils.clamp(leftFactor, 0.78, 1.25),
      rightFactor: THREE.MathUtils.clamp(rightFactor, 0.78, 1.25),
      centerShift,
    };
  };

  const tribProfile = [
    [-0.68, sidewalkY - 0.008, 0.14, 0.35, 0.12, true,  0.0], // West grass skirt tuck
    [-0.48, sidewalkY + 0.004, 0.15, 0.32, 0.12, true,  0.3], // West organic grass-earth lip covering cutout seam
    [-0.32, waterY + 0.19,     0.27, 0.19, 0.11, false, 1.0], // West brown earthen talud
    [-0.22, waterY + 0.03,     0.11, 0.09, 0.065, false, 0.7], // West dark wet-shore anchor band
    [ 0.00, bedY + 0.004,      0.09, 0.11, 0.08, false, 0.0], // Creek riverbed center
    [ 0.22, waterY + 0.03,     0.11, 0.09, 0.065, false, 0.7], // East dark wet-shore anchor band
    [ 0.32, waterY + 0.19,     0.27, 0.19, 0.11, false, 1.0], // East brown earthen talud
    [ 0.48, sidewalkY + 0.004, 0.15, 0.32, 0.12, true,  0.3], // East organic grass-earth lip covering cutout seam
    [ 0.68, sidewalkY - 0.008, 0.14, 0.35, 0.12, true,  0.0], // East grass skirt tuck
  ];
  const tribProfN = tribProfile.length;
  const tcPos = new Float32Array((tribSegsU + 1) * tribProfN * 3);
  const tcCol = new Float32Array((tribSegsU + 1) * tribProfN * 3);
  const tcUv = new Float32Array((tribSegsU + 1) * tribProfN * 2);
  const tcIdx = [];

  for (let ui = 0; ui <= tribSegsU; ui++) {
    const u = ui / tribSegsU;
    const p = tribCurve.getPoint(u);
    const tangent = tribCurve.getTangent(u).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const { leftFactor, rightFactor, centerShift } = sampleTribOrganicBank(u);
    const mottle = Math.sin(u * 28.0) * 0.028 + Math.cos(u * 51.0) * 0.016;
    // Smoothly drop the tributary rim into Río Tiribí's riverbed at the Y-confluence (u > 0.80)
    const mouthBlend = u > 0.80 ? Math.min(1, (u - 0.80) / 0.17) : 0;
    const mouthFlare = 1.0 + mouthBlend * 0.28;

    for (let pi = 0; pi < tribProfN; pi++) {
      const [off, basePy, r, g, b, isOuterRim, jitterScale] = tribProfile[pi];
      const sideFactor = off < 0 ? leftFactor : off > 0 ? rightFactor : 1.0;
      const rimWave = isOuterRim ? 1.0 + 0.08 * Math.sin(u * 29.0 + (off < 0 ? 0.6 : 2.3)) : 1.0;
      const effFactor = isOuterRim ? Math.max(1.0, sideFactor) * rimWave : sideFactor;
      const microY =
        jitterScale > 0
          ? jitterScale * (1.0 - mouthBlend) * (0.016 * Math.sin(u * 43.0 + pi * 1.9))
          : 0;
      const py = THREE.MathUtils.lerp(basePy + microY, bedY + 0.005, mouthBlend);
      const scaledOff = centerShift + off * effFactor * mouthFlare;
      const vx = p.x + normal.x * scaledOff;
      const vz = p.z + normal.z * scaledOff;
      // Tuck tributary bank lips cleanly below av11TributaryBridge deck so zero grass strips pierce asphalt or sidewalks
      const finalPy = isOnAv11TributaryBridge(vx, vz, 0.26)
        ? Math.min(py, avgRoadY - 0.12)
        : py;
      const idx = ui * tribProfN + pi;
      tcPos[idx * 3] = vx;
      tcPos[idx * 3 + 1] = finalPy;
      tcPos[idx * 3 + 2] = vz;
      tcUv[idx * 2] = u * 0.4;
      tcUv[idx * 2 + 1] = pi / (tribProfN - 1);
      tcCol[idx * 3] = Math.max(0, r + mottle * 0.6);
      tcCol[idx * 3 + 1] = Math.max(0, g + mottle * 0.9);
      tcCol[idx * 3 + 2] = Math.max(0, b + mottle * 0.35);
    }
  }
  for (let ui = 0; ui < tribSegsU; ui++) {
    for (let pi = 0; pi < tribProfN - 1; pi++) {
      const a = ui * tribProfN + pi;
      const b = a + 1;
      const c = (ui + 1) * tribProfN + pi;
      const d = c + 1;
      tcIdx.push(a, b, c, b, d, c);
    }
  }
  const tribCanyonGeo = new THREE.BufferGeometry();
  tribCanyonGeo.setAttribute("position", new THREE.BufferAttribute(tcPos, 3));
  tribCanyonGeo.setAttribute("color", new THREE.BufferAttribute(tcCol, 3));
  tribCanyonGeo.setAttribute("uv", new THREE.BufferAttribute(tcUv, 2));
  tribCanyonGeo.setIndex(tcIdx);
  tribCanyonGeo.computeVertexNormals();
  const tribCanyonMesh = new THREE.Mesh(tribCanyonGeo, canyonMat);
  tribCanyonMesh.name = "tiribiTributaryCanyon";
  tribCanyonMesh.receiveShadow = true;
  root.add(tribCanyonMesh);

  // Tributary water ribbon (seated 2mm above main river waterY with renderOrder=1 so zero z-fighting at Y-confluence!)
  const tribSegsV = 4;
  const twPos = new Float32Array((tribSegsU + 1) * (tribSegsV + 1) * 3);
  const twUv = new Float32Array((tribSegsU + 1) * (tribSegsV + 1) * 2);
  const twIdx = [];
  const baseTribWaterHalfW = TIRIBI_TRIBUTARY_HALF_WIDTH - 0.04;

  for (let ui = 0; ui <= tribSegsU; ui++) {
    const u = ui / tribSegsU;
    // Terminate right inside the south half of Río Tiribí's water ribbon for a seamless liquid join
    const p = tribCurve.getPoint(u * 0.985);
    const tangent = tribCurve.getTangent(u * 0.985).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const { leftFactor, rightFactor, centerShift } = sampleTribOrganicBank(u);
    const mouthWiden = u > 0.80 ? 1.0 + ((u - 0.80) / 0.20) * 0.45 : 1.0;
    const leftHalfW = baseTribWaterHalfW * leftFactor * mouthWiden;
    const rightHalfW = baseTribWaterHalfW * rightFactor * mouthWiden;

    for (let vi = 0; vi <= tribSegsV; vi++) {
      const v = vi / tribSegsV;
      const offset = centerShift + THREE.MathUtils.lerp(-leftHalfW, rightHalfW, v);
      const idx = ui * (tribSegsV + 1) + vi;
      twPos[idx * 3] = p.x + normal.x * offset;
      twPos[idx * 3 + 1] = waterY + 0.002;
      twPos[idx * 3 + 2] = p.z + normal.z * offset;
      twUv[idx * 2] = u * 0.45;
      twUv[idx * 2 + 1] = v;
    }
  }
  for (let ui = 0; ui < tribSegsU; ui++) {
    for (let vi = 0; vi < tribSegsV; vi++) {
      const a = ui * (tribSegsV + 1) + vi;
      const b = a + 1;
      const c = (ui + 1) * (tribSegsV + 1) + vi;
      const d = c + 1;
      twIdx.push(a, b, c, b, d, c);
    }
  }
  const tribWaterGeo = new THREE.BufferGeometry();
  tribWaterGeo.setAttribute("position", new THREE.BufferAttribute(twPos, 3));
  tribWaterGeo.setAttribute("uv", new THREE.BufferAttribute(twUv, 2));
  tribWaterGeo.setIndex(twIdx);
  tribWaterGeo.computeVertexNormals();
  const tribWaterMesh = new THREE.Mesh(tribWaterGeo, tribWaterMat);
  tribWaterMesh.name = "tiribiTributaryWater";
  tribWaterMesh.renderOrder = 1;
  root.add(tribWaterMesh);

  // 1d) Instanced rounded river-worn boulders + shoreline reed tufts along the BASE of both taludes
  //     (NO artificial white foam rings and NO encroachment into walkable areas or navigable channel)
  const stoneMaps = getStoneMasonryMaps();
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    bumpMap: stoneMaps?.bumpMap || null,
    bumpScale: 0.012,
    roughness: 0.88,
    metalness: 0.02,
  });
  const rockGeo = createRoundedBoulderGeometry(0.11);
  const rockInstances = [];
  const rockGlbEntries = [];
  const reedInstances = [];
  const rockDummy = new THREE.Object3D();
  const pushRock = (x, y, z, sx, sy, sz, colHex) => {
    const rotY = rng() * Math.PI * 2;
    rockDummy.position.set(x, y, z);
    rockDummy.rotation.set(rng() * 0.45, rotY, rng() * 0.45);
    rockDummy.scale.set(sx, sy, sz);
    rockDummy.updateMatrix();
    rockInstances.push({ matrix: rockDummy.matrix.clone(), color: colHex });
    rockGlbEntries.push({
      prefab: "roca_musgo",
      x,
      y: y - 0.065 * sy,
      z,
      sx: 0.22 * sx,
      sy: 0.20 * sy,
      sz: 0.22 * sz,
      rotY,
      tintHex: null,
    });
  };
  const pushReed = (x, y, z, sc) => {
    rockDummy.position.set(x, y, z);
    rockDummy.rotation.set(0, rng() * Math.PI * 2, 0);
    rockDummy.scale.set(sc, sc * (0.88 + rng() * 0.34), sc);
    rockDummy.updateMatrix();
    reedInstances.push({ matrix: rockDummy.matrix.clone() });
  };
  const rockPalette = [
    clampAlbedoHex(0x7c8084),
    clampAlbedoHex(0x6b7075),
    clampAlbedoHex(0x8a8e91),
    clampAlbedoHex(0x5c6064),
    clampAlbedoHex(0x737570),
    clampAlbedoHex(0x666a65),
  ];

  // Río Tiribí clustered shore boulders hugging the organic base of BOTH taludes
  const riverRockSteps = 76;
  for (let i = 1; i < riverRockSteps; i++) {
    const u = i / riverRockSteps;
    const p = riverCurve.getPoint(u);
    if (p.x < -16.8 || p.x > 10.8) continue;
    const tangent = riverCurve.getTangent(u).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const { leftFactor, rightFactor, centerShift } = sampleRiverOrganicBank(u, p.x);

    for (const side of [-1, 1]) {
      if (side === 1 && Math.abs(p.x - confluenceX) < 0.70) continue; // Keep Y-confluence mouth open
      if (rng() < 0.16) continue;
      const bankFactor = side < 0 ? leftFactor : rightFactor;
      const baseOff = centerShift + side * (0.35 * bankFactor + (rng() - 0.35) * 0.10);
      const along = (rng() - 0.5) * 0.24;
      const cx = p.x + normal.x * baseOff + tangent.x * along;
      const cz = p.z + normal.z * baseOff + tangent.z * along;
      const mainSc = 0.66 + rng() * 0.90;
      pushRock(
        cx,
        waterY + 0.018 * mainSc,
        cz,
        mainSc * (1.15 + rng() * 0.32),
        mainSc * (0.52 + rng() * 0.24),
        mainSc * (0.88 + rng() * 0.28),
        rockPalette[Math.floor(rng() * rockPalette.length)]
      );
      const clusterExtras = 1 + (rng() < 0.55 ? 1 : 0);
      for (let k = 0; k < clusterExtras; k++) {
        const subSc = mainSc * (0.40 + rng() * 0.38);
        const subAlong = (rng() - 0.5) * 0.25;
        const subOut = side * (0.03 + rng() * 0.10);
        pushRock(
          cx + tangent.x * subAlong + normal.x * subOut,
          waterY + 0.012 * subSc + Math.max(0, subOut * side) * 0.26,
          cz + tangent.z * subAlong + normal.z * subOut,
          subSc * (1.1 + rng() * 0.35),
          subSc * (0.46 + rng() * 0.25),
          subSc * (0.85 + rng() * 0.3),
          rockPalette[Math.floor(rng() * rockPalette.length)]
        );
      }
      // Shoreline reed/cattail tufts hugging wet talud pockets (strictly off bridges & mouth)
      if (
        rng() < 0.56 &&
        !isOnRuta207Bridge(cx, cz, 0.45) &&
        !isOnDiag66Bridge(cx, cz, 0.45)
      ) {
        const reedOff = centerShift + side * (0.42 * bankFactor + rng() * 0.08);
        const rx = p.x + normal.x * reedOff + tangent.x * ((rng() - 0.5) * 0.18);
        const rz = p.z + normal.z * reedOff + tangent.z * ((rng() - 0.5) * 0.18);
        pushReed(rx, waterY + 0.015, rz, 0.92 + rng() * 0.58);
      }
    }

    // Occasional asymmetric nearshore stone peeking out near curve banks (never a central line)
    if (rng() < 0.11 && Math.abs(p.x - RUTA_207_BRIDGE_CENTER_X) > 0.65 && Math.abs(p.x - confluenceX) > 0.70) {
      const biasSide = rng() < 0.5 ? -1 : 1;
      const bankFactor = biasSide < 0 ? leftFactor : rightFactor;
      const nearShoreOff = centerShift + biasSide * (0.18 + rng() * 0.14) * bankFactor;
      const mx = p.x + normal.x * nearShoreOff;
      const mz = p.z + normal.z * nearShoreOff;
      const sc = 0.42 + rng() * 0.42;
      pushRock(mx, waterY - 0.010, mz, sc * 1.25, sc * 0.46, sc * 0.92, rockPalette[Math.floor(rng() * rockPalette.length)]);
    }
  }

  // Tributary creek clustered shore boulders & occasional nearshore bend stones
  for (let i = 1; i < 28; i++) {
    const u = i / 28;
    const p = tribCurve.getPoint(u * 0.92);
    const tangent = tribCurve.getTangent(u * 0.92).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const { leftFactor, rightFactor, centerShift } = sampleTribOrganicBank(u * 0.92);

    for (const side of [-1, 1]) {
      if (rng() < 0.16) continue;
      const bankFactor = side < 0 ? leftFactor : rightFactor;
      const baseOff = centerShift + side * (0.21 * bankFactor + (rng() - 0.3) * 0.06);
      const cx = p.x + normal.x * baseOff;
      const cz = p.z + normal.z * baseOff;
      const sc = 0.48 + rng() * 0.64;
      pushRock(cx, waterY + 0.014 * sc, cz, sc * 1.22, sc * 0.56, sc * 0.95, rockPalette[Math.floor(rng() * rockPalette.length)]);
      if (rng() < 0.62) {
        const subSc = sc * (0.45 + rng() * 0.35);
        const subAlong = (rng() - 0.5) * 0.16;
        pushRock(
          cx + tangent.x * subAlong + normal.x * side * 0.04,
          waterY + 0.022 * subSc,
          cz + tangent.z * subAlong + normal.z * side * 0.04,
          subSc * 1.12,
          subSc * 0.48,
          subSc * 0.92,
          rockPalette[Math.floor(rng() * rockPalette.length)]
        );
      }
      if (rng() < 0.58 && !isOnAv11TributaryBridge(cx, cz, 0.55)) {
        const rOff = centerShift + side * (0.26 * bankFactor + rng() * 0.05);
        pushReed(p.x + normal.x * rOff, waterY + 0.014, p.z + normal.z * rOff, 0.80 + rng() * 0.46);
      }
    }
    if (rng() < 0.10) {
      const biasSide = rng() < 0.5 ? -1 : 1;
      const bankFactor = biasSide < 0 ? leftFactor : rightFactor;
      const off = centerShift + biasSide * (0.10 + rng() * 0.07) * bankFactor;
      const sc = 0.32 + rng() * 0.34;
      pushRock(p.x + normal.x * off, waterY - 0.014, p.z + normal.z * off, sc * 1.15, sc * 0.42, sc * 0.92, rockPalette[Math.floor(rng() * rockPalette.length)]);
    }
  }

  let rockInstMesh = null;
  if (rockInstances.length > 0) {
    rockInstMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockInstances.length);
    rockInstMesh.name = "tiribiCanyonRocks";
    rockInstMesh.castShadow = true;
    rockInstMesh.receiveShadow = true;
    const tmpCol = new THREE.Color();
    for (let i = 0; i < rockInstances.length; i++) {
      rockInstMesh.setMatrixAt(i, rockInstances[i].matrix);
      tmpCol.setHex(rockInstances[i].color);
      rockInstMesh.setColorAt(i, tmpCol);
    }
    rockInstMesh.instanceMatrix.needsUpdate = true;
    if (rockInstMesh.instanceColor) rockInstMesh.instanceColor.needsUpdate = true;
    rockInstMesh.computeBoundingSphere();
    root.add(rockInstMesh);
  }
  if (reedInstances.length > 0) {
    const reedGeo = createShoreReedGeometry();
    const reedMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.01,
      side: THREE.DoubleSide,
    });
    const reedInstMesh = new THREE.InstancedMesh(reedGeo, reedMat, reedInstances.length);
    reedInstMesh.name = "tiribiShoreReeds";
    reedInstMesh.castShadow = false;
    reedInstMesh.receiveShadow = true;
    for (let i = 0; i < reedInstances.length; i++) {
      reedInstMesh.setMatrixAt(i, reedInstances[i].matrix);
    }
    reedInstMesh.instanceMatrix.needsUpdate = true;
    reedInstMesh.computeBoundingSphere();
    root.add(reedInstMesh);
  }

  // ------------------------------------------------------------------
  // 2) DENSE LUSH GREEN CORREDOR BIOLÓGICO (RÍO TIRIBÍ + QUEBRADA AFLUENTE)
  //    Continuous tropical gallery forest + InstancedMesh bamboo clumps & riparian shrubs
  // ------------------------------------------------------------------
  const instancedTreeParts = {
    trunks: [],
    branches: [],
    canopyClumps: [],
    umbrellaPads: [],
    blossomClumps: [],
    palmFronds: [],
    coniferTiers: [],
  };
  const bambooCulmInstances = [];
  const bambooFoliageInstances = [];
  const bushInstances = [];
  const giantGrassInstances = [];
  const treeDummy = new THREE.Object3D();
  const partDummy = new THREE.Object3D();
  const treeWorldMat = new THREE.Matrix4();

  function sampleRiverTaludY(absOff) {
    if (absOff <= 0.36) return waterY + 0.04;
    if (absOff <= 0.46) return THREE.MathUtils.lerp(waterY + 0.04, waterY + 0.21, (absOff - 0.36) / 0.10);
    if (absOff <= 0.58) return THREE.MathUtils.lerp(waterY + 0.21, sidewalkY - 0.055, (absOff - 0.46) / 0.12);
    if (absOff <= 0.76) return THREE.MathUtils.lerp(sidewalkY - 0.055, sidewalkY + 0.004, (absOff - 0.58) / 0.18);
    return sidewalkY;
  }

  function sampleTribTaludY(absOff) {
    if (absOff <= 0.22) return waterY + 0.03;
    if (absOff <= 0.32) return THREE.MathUtils.lerp(waterY + 0.03, waterY + 0.19, (absOff - 0.22) / 0.10);
    if (absOff <= 0.48) return THREE.MathUtils.lerp(waterY + 0.19, sidewalkY + 0.004, (absOff - 0.32) / 0.16);
    return sidewalkY;
  }

  function queueGiantGrassCluster(gx, baseY, gz, scale = 1.0, blades = 4) {
    for (let b = 0; b < blades; b++) {
      const ang = (b / blades) * Math.PI * 2 + rng() * 0.8;
      const rad = rng() * 0.06 * scale;
      const h = (0.18 + rng() * 0.10) * scale;
      const w = (0.045 + rng() * 0.025) * scale;
      const tilt = 0.08 + rng() * 0.16;
      partDummy.position.set(gx + Math.cos(ang) * rad, baseY + h * 0.38, gz + Math.sin(ang) * rad);
      partDummy.rotation.set(Math.sin(ang) * tilt, ang, -Math.cos(ang) * tilt);
      partDummy.scale.set(w, h, w * 0.55);
      partDummy.updateMatrix();
      giantGrassInstances.push({
        matrix: partDummy.matrix.clone(),
        color: clampAlbedoHex(rng() < 0.45 ? 0x3b6b2f : rng() < 0.78 ? 0x4d7c36 : 0x5b7a38),
      });
    }
  }

  const bambooCaneFoliagePalette = [
    clampAlbedoHex(0x6e943e), // verde caña natural
    clampAlbedoHex(0x5d8538), // verde bambú suave
    clampAlbedoHex(0x7ca146), // brote caña claro
  ];

  // Rounded organic bamboo foliage tuft (replaces flat double-sided triangle fan cards)
  function createBambooPlumeGeometry() {
    return createOrganicCanopyGeometry(0.11);
  }

  function queueBambooClump(cx, baseY, cz, scale = 1.0, leanDirX = 0, leanDirZ = 0) {
    if (
      isOnRuta207Bridge(cx, cz, 0.44) ||
      isOnDiag66Bridge(cx, cz, 0.44) ||
      isOnAv11TributaryBridge(cx, cz, 0.44) ||
      isInTiribiWater(cx, cz, -0.12) ||
      isInTiribiTributaryWater(cx, cz, -0.04)
    ) {
      return;
    }
    // Tasteful Costa Rican bamboo accent clumps arching gently over the bank
    const culms = 5 + Math.floor(rng() * 3);
    const hasBias = Math.hypot(leanDirX, leanDirZ) > 0.01;
    const biasAng = hasBias ? Math.atan2(leanDirZ, leanDirX) : 0;
    for (let c = 0; c < culms; c++) {
      const spreadAng = (c / culms) * Math.PI * 2 + rng() * 0.48;
      // Bias ~70% of culms to arch gently toward the river without closing the center channel
      const archToRiver = hasBias && c % 4 !== 0;
      const ang = archToRiver ? biasAng + (rng() - 0.5) * 1.05 : spreadAng;
      const rad = 0.02 + rng() * 0.08 * scale;
      const h = (0.78 + rng() * 0.52) * scale;
      const lean = archToRiver ? 0.16 + rng() * 0.16 : 0.08 + rng() * 0.12;
      const bx = cx + Math.cos(spreadAng) * rad;
      const bz = cz + Math.sin(spreadAng) * rad;

      partDummy.position.set(
        bx + Math.cos(ang) * h * lean * 0.38,
        baseY + h * 0.44 - 0.03,
        bz + Math.sin(ang) * h * lean * 0.38
      );
      partDummy.rotation.set(Math.sin(ang) * lean, ang, -Math.cos(ang) * lean);
      partDummy.scale.set(0.018 * scale, h, 0.018 * scale);
      partDummy.updateMatrix();
      bambooCulmInstances.push({
        matrix: partDummy.matrix.clone(),
        color: clampAlbedoHex(rng() < 0.5 ? 0x7b983b : 0x8ea646),
      });

      // Rounded organic bamboo foliage tufts attached closely along the upper third of each culm
      const plumeCount = 2;
      for (let pIdx = 0; pIdx < plumeCount; pIdx++) {
        const frac = 0.78 + pIdx * 0.16;
        const archOff = h * lean * (0.48 + frac * 0.24);
        const tipX = bx + Math.cos(ang) * archOff + (rng() - 0.5) * 0.025 * scale;
        const tipY = baseY + h * frac - 0.03;
        const tipZ = bz + Math.sin(ang) * archOff + (rng() - 0.5) * 0.025 * scale;
        partDummy.position.set(tipX, tipY, tipZ);
        partDummy.rotation.set(
          Math.sin(ang) * lean * 0.55 + (rng() - 0.5) * 0.18,
          ang + (rng() - 0.5) * 1.4,
          -Math.cos(ang) * lean * 0.55 + (rng() - 0.5) * 0.18
        );
        const fs = (0.48 + rng() * 0.18) * scale * (0.88 + pIdx * 0.10);
        partDummy.scale.set(fs * 1.08, fs * 0.74, fs * 0.96);
        partDummy.updateMatrix();
        bambooFoliageInstances.push({
          matrix: partDummy.matrix.clone(),
          color: bambooCaneFoliagePalette[(c + pIdx) % bambooCaneFoliagePalette.length],
        });
      }
    }
    const bIdx = bushGlbEntries.length;
    bushGlbEntries.push({
      prefab: "sotobosque",
      x: cx,
      y: baseY - 0.02,
      z: cz,
      sx: 0.36 + (bIdx % 3) * 0.08,
      sy: 0.38 + (bIdx % 3) * 0.08,
      sz: 0.36 + (bIdx % 3) * 0.08,
      rotY: rng() * Math.PI * 2,
      tintHex: TROPICAL_CANOPY_PALETTE.greens[[2, 3, 2, 1][bIdx % 4]],
      preserveY: true,
    });
  }

  const bushGlbEntries = [];
  const canyonTreeGlbEntries = [];
  const _glbTreePos = new THREE.Vector3();

  function queueRiparianBush(bx, by, bz, sx, sy, sz) {
    if (
      isOnRuta207Bridge(bx, bz, 0.44) ||
      isOnDiag66Bridge(bx, bz, 0.44) ||
      isOnAv11TributaryBridge(bx, bz, 0.44) ||
      isInTiribiWater(bx, bz, -0.12) ||
      isInTiribiTributaryWater(bx, bz, -0.04)
    ) {
      return;
    }
    const rotY = rng() * Math.PI * 2;
    partDummy.position.set(bx, by, bz);
    partDummy.rotation.set(0, rotY, 0);
    partDummy.scale.set(sx, sy, sz);
    partDummy.updateMatrix();
    bushInstances.push({
      matrix: partDummy.matrix.clone(),
      color: rng() < 0.5 ? 0x1d4d24 : 0x2d6d30,
    });
    const bIdx = bushGlbEntries.length;
    // Low/understory stratum (0.32x-0.58x): mix of sotobosque, veranera, and flores_clump
    const lowScale = THREE.MathUtils.clamp(0.32 + ((sx + sy) * 0.14), 0.32, 0.58);
    const lowPrefab =
      bIdx % 5 === 0
        ? "veranera"
        : bIdx % 7 === 0
        ? "flores_clump"
        : "sotobosque";
    const lowTint =
      lowPrefab === "veranera"
        ? TROPICAL_CANOPY_PALETTE.roblePink[bIdx % TROPICAL_CANOPY_PALETTE.roblePink.length]
        : lowPrefab === "flores_clump"
        ? TROPICAL_CANOPY_PALETTE.cortezaYellow[bIdx % TROPICAL_CANOPY_PALETTE.cortezaYellow.length]
        : TROPICAL_CANOPY_PALETTE.greens[[2, 3, 1, 3][bIdx % 4]];
    bushGlbEntries.push({
      prefab: lowPrefab,
      x: bx,
      y: by - 0.025,
      z: bz,
      sx: lowScale,
      sy: lowScale * 0.92,
      sz: lowScale,
      rotY,
      tintHex: lowTint,
      preserveY: true,
    });
  }

  function queueCanyonTree(
    speciesId,
    scale,
    rotY,
    localX,
    localY,
    localZ,
    parentMatrix = null,
    stratum = null,
    allowBulevarEndIsland = false
  ) {
    treeDummy.position.set(localX, localY, localZ);
    treeDummy.rotation.set(0, 0, 0);
    treeDummy.scale.set(1, 1, 1);
    treeDummy.updateMatrix();
    if (parentMatrix) {
      treeWorldMat.multiplyMatrices(parentMatrix, treeDummy.matrix);
    } else {
      treeWorldMat.copy(treeDummy.matrix);
    }

    _glbTreePos.setFromMatrixPosition(treeWorldMat);
    if (
      !allowBulevarEndIsland &&
      (isOnRuta207Bridge(_glbTreePos.x, _glbTreePos.z, 0.44) ||
        isOnDiag66Bridge(_glbTreePos.x, _glbTreePos.z, 0.44) ||
        isOnAv11TributaryBridge(_glbTreePos.x, _glbTreePos.z, 0.44))
    ) {
      return;
    }

    const treeRng = createSeededRng(Math.floor(Math.abs(rotY * 1000) + scale * 317));
    const parts = buildNativeTreeParts({ x: 0, y: 0, z: 0, species: speciesId, scale, rotY }, treeRng);
    const tIdx = canyonTreeGlbEntries.length;
    const effectiveStratum = stratum || (scale >= 1.75 ? "tall" : scale <= 0.9 ? "low" : "mid");
    const mapped = resolveTreeSpeciesToGlb(speciesId, tIdx, effectiveStratum);
    // Preserve explicit 3-stratum height hierarchy (Tall 1.8-2.5x, Mid 1.0-1.55x) while keeping species ratio
    const glbScale = scale * (mapped.heightMul / 0.74);
    canyonTreeGlbEntries.push({
      prefab: mapped.prefab,
      x: _glbTreePos.x,
      y: _glbTreePos.y,
      z: _glbTreePos.z,
      scale: glbScale,
      rotY,
      tintHex: mapped.tintHex,
      allowBulevarEndIsland: Boolean(allowBulevarEndIsland),
      preserveY: Boolean(allowBulevarEndIsland),
    });
    // Register solid trunk collider for walkable rim/park/corridor trees (skip submerged riverbed trees)
    if (_glbTreePos.y >= avgRoadY - 0.15) {
      registerTreeCollider(_glbTreePos.x, _glbTreePos.z, computeTreeTrunkRadius(speciesId, scale));
    }

    const pushPart = (bucket, p) => {
      partDummy.position.set(p.x, p.y, p.z);
      partDummy.rotation.set(p.rotX || 0, p.rotY || 0, p.rotZ || 0);
      partDummy.scale.set(p.sx, p.sy, p.sz);
      partDummy.updateMatrix();
      bucket.push({
        matrix: new THREE.Matrix4().multiplyMatrices(treeWorldMat, partDummy.matrix),
        color: p.color,
      });
    };

    pushPart(instancedTreeParts.trunks, parts.trunk);
    for (let i = 0; i < parts.branches.length; i++) pushPart(instancedTreeParts.branches, parts.branches[i]);
    for (let i = 0; i < parts.canopyClumps.length; i++) pushPart(instancedTreeParts.canopyClumps, parts.canopyClumps[i]);
    for (let i = 0; i < parts.umbrellaPads.length; i++) pushPart(instancedTreeParts.umbrellaPads, parts.umbrellaPads[i]);
    for (let i = 0; i < parts.blossomClumps.length; i++) pushPart(instancedTreeParts.blossomClumps, parts.blossomClumps[i]);
    for (let i = 0; i < parts.palmFronds.length; i++) pushPart(instancedTreeParts.palmFronds, parts.palmFronds[i]);
    for (let i = 0; i < parts.coniferTiers.length; i++) pushPart(instancedTreeParts.coniferTiers, parts.coniferTiers[i]);
  }

  const corridorSpecies = [
    "higueron",
    "guanacaste",
    "roble_sabana",
    "jacaranda",
    "corteza_amarilla",
    "palma_real",
  ];
  const heroCorridorSpecies = [
    "guanacaste",
    "higueron",
    "roble_sabana",
    "jacaranda",
    "palma_real",
  ];

  // 3-stratum biological corridor gallery along both banks of Río Tiribí
  // (keeps Mirador Río Tiribí, stairs, bridges, and central river channel unobstructed from above)
  let corridorStepIdx = 0;
  for (let wx = -16.6; wx <= 10.6; wx += 0.78) {
    corridorStepIdx++;
    const rz = getRioTiribiCenterZ(wx);
    const nearAccessPt = (px, pz) =>
      TIRIBI_CORRIDOR_ACCESS_POINTS.some((pt) => Math.hypot(px - pt.x, pz - pt.z) < 0.50);
    const inNorthGap =
      Math.abs(wx - -1.42) < 0.82 ||
      Math.abs(wx - -10.15) < 0.72 ||
      Math.abs(wx - confluenceX) < 0.72 ||
      Math.abs(wx - DIAG_66_BRIDGE_CENTER_X) < 0.75 ||
      (wx > 4.9 && wx < 6.55);
    if (!inNorthGap) {
      const txN = wx + (rng() - 0.5) * 0.22;
      const tzN = rz - RIO_TIRIBI_HALF_WIDTH - 0.28 - rng() * 0.16;
      if (
        !isOnRuta207Bridge(txN, tzN, 0.42) &&
        !isOnDiag66Bridge(txN, tzN, 0.40) &&
        !nearAccessPt(txN, tzN)
      ) {
        // Stratum 1 (Tall hero 1.8x-2.5x) on outer corridor edge every 3 steps
        if (corridorStepIdx % 3 === 0) {
          const heroZ = rz - RIO_TIRIBI_HALF_WIDTH - 0.46 - rng() * 0.16;
          if (!isOnRuta207Bridge(txN, heroZ, 0.44) && !isOnDiag66Bridge(txN, heroZ, 0.42) && !nearAccessPt(txN, heroZ)) {
            const heroSp = heroCorridorSpecies[corridorStepIdx % heroCorridorSpecies.length];
            queueCanyonTree(heroSp, 1.80 + rng() * 0.70, rng() * Math.PI * 2, txN, sidewalkY - 0.01, heroZ, null, "tall");
          }
        }
        // Stratum 2 (Mid 1.0x-1.55x): organic cluster of 2 trees along the gallery rim
        const midCount = corridorStepIdx % 2 === 0 ? 2 : 1;
        for (let m = 0; m < midCount; m++) {
          const mx = txN + (m === 0 ? 0 : (rng() - 0.5) * 0.34);
          const mz = tzN - (m === 0 ? 0 : 0.06 + rng() * 0.16);
          if (isOnRuta207Bridge(mx, mz, 0.42) || isOnDiag66Bridge(mx, mz, 0.40) || nearAccessPt(mx, mz)) continue;
          const spN = corridorSpecies[Math.floor(rng() * corridorSpecies.length)];
          queueCanyonTree(spN, 1.00 + rng() * 0.55, rng() * Math.PI * 2, mx, sidewalkY - 0.01, mz, null, "mid");
        }
        // Stratum 3 (Low understory 0.45x-0.85x) on the talud lip
        const lipZ = rz - RIO_TIRIBI_HALF_WIDTH - 0.14 - rng() * 0.08;
        queueRiparianBush(txN + (rng() - 0.5) * 0.18, sidewalkY - 0.02, lipZ, 0.78 + rng() * 0.35, 0.56 + rng() * 0.24, 0.74 + rng() * 0.30);
      }
    }

    const inSouthMouthGap = Math.abs(wx - confluenceX) < 0.92;
    const onBridgeGap =
      (wx > 4.35 && wx < 6.65) ||
      Math.abs(wx - DIAG_66_BRIDGE_CENTER_X) < 0.78;
    if (!onBridgeGap && !inSouthMouthGap) {
      const txS = wx + (rng() - 0.5) * 0.24;
      const tzS = rz + RIO_TIRIBI_HALF_WIDTH + 0.28 + rng() * 0.16;
      if (
        !isOnRuta207Bridge(txS, tzS, 0.44) &&
        !isOnDiag66Bridge(txS, tzS, 0.40) &&
        !isInTiribiTributaryWater(txS, tzS, 0.38) &&
        !nearAccessPt(txS, tzS)
      ) {
        // Stratum 1 (Tall hero 1.8x-2.5x) on outer south corridor edge
        if (corridorStepIdx % 3 === 1) {
          const heroZS = rz + RIO_TIRIBI_HALF_WIDTH + 0.48 + rng() * 0.18;
          if (
            !isOnRuta207Bridge(txS, heroZS, 0.44) &&
            !isOnDiag66Bridge(txS, heroZS, 0.42) &&
            !isInTiribiTributaryWater(txS, heroZS, 0.40) &&
            !nearAccessPt(txS, heroZS)
          ) {
            const heroSpS = heroCorridorSpecies[(corridorStepIdx + 2) % heroCorridorSpecies.length];
            queueCanyonTree(heroSpS, 1.82 + rng() * 0.68, rng() * Math.PI * 2, txS, sidewalkY - 0.01, heroZS, null, "tall");
          }
        }
        // Stratum 2 (Mid 1.0x-1.55x): organic cluster of 2-3 trees along the south bank
        const midCountS = corridorStepIdx % 3 === 0 ? 3 : 2;
        for (let m = 0; m < midCountS; m++) {
          const mx = txS + (m === 0 ? 0 : (rng() - 0.5) * 0.38);
          const mz = tzS + (m === 0 ? 0 : 0.06 + rng() * 0.20);
          if (
            isOnRuta207Bridge(mx, mz, 0.44) ||
            isOnDiag66Bridge(mx, mz, 0.40) ||
            isInTiribiTributaryWater(mx, mz, 0.38) ||
            nearAccessPt(mx, mz)
          ) continue;
          const spS = corridorSpecies[Math.floor(rng() * corridorSpecies.length)];
          queueCanyonTree(spS, 1.02 + rng() * 0.53, rng() * Math.PI * 2, mx, sidewalkY - 0.01, mz, null, "mid");
        }
        // Stratum 3 (Low understory 0.45x-0.85x) on the south talud lip
        const lipZS = rz + RIO_TIRIBI_HALF_WIDTH + 0.14 + rng() * 0.08;
        if (!isInTiribiTributaryWater(txS, lipZS, 0.30)) {
          queueRiparianBush(txS + (rng() - 0.5) * 0.18, sidewalkY - 0.02, lipZS, 0.80 + rng() * 0.36, 0.58 + rng() * 0.24, 0.76 + rng() * 0.30);
        }
      }
    }
  }

  // Bank-integrated bamboo clumps & riparian shrubs rooted directly on the organic talud & immediate lip
  const riverFloraSteps = 34;
  for (let i = 1; i < riverFloraSteps; i++) {
    const u = i / riverFloraSteps;
    const p = riverCurve.getPoint(u);
    if (p.x < -16.6 || p.x > 10.6) continue;
    const tangent = riverCurve.getTangent(u).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const { leftFactor, rightFactor, centerShift } = sampleRiverOrganicBank(u, p.x);

    // North bank (-normal): skip stair landings, Y-confluence overlook, and bridge span
    const inNorthGap =
      Math.abs(p.x - -1.42) < 0.72 ||
      Math.abs(p.x - -10.15) < 0.68 ||
      (p.x > 5.10 && p.x < 6.45);
    if (!inNorthGap) {
      const slopeAbsN = 0.48 + rng() * 0.14;
      const slopeOff = centerShift - slopeAbsN * leftFactor;
      const bxN = p.x + normal.x * slopeOff;
      const bzN = p.z + normal.z * slopeOff;
      if (!isOnRuta207Bridge(bxN, bzN, 0.34)) {
        if (i % 3 === 0 && rng() > 0.30) {
          // Occasional bamboo accent clumps along the north bank
          const isSaucitosBack = p.x >= 3.6 && p.x <= 6.8;
          const bScale = isSaucitosBack ? 0.80 + rng() * 0.24 : 0.64 + rng() * 0.24;
          queueBambooClump(bxN, sampleRiverTaludY(slopeAbsN), bzN, bScale, normal.x, normal.z);
        }
        if (rng() > 0.22) {
          const bushAbsN = 0.48 + rng() * 0.14;
          const bushOff = centerShift - bushAbsN * leftFactor;
          const sxN = p.x + normal.x * bushOff;
          const szN = p.z + normal.z * bushOff;
          queueRiparianBush(sxN, sampleRiverTaludY(bushAbsN), szN, 0.92 + rng() * 0.32, 0.60 + rng() * 0.22, 0.82 + rng() * 0.24);
        }
      }
    }

    // South bank (+normal): dense wall of giant grass (zacate gigante) + shrubs; keep Y-confluence & bridge clear
    const inSouthMouthGap = Math.abs(p.x - confluenceX) < 0.86;
    const onBridgeGap = p.x > 4.40 && p.x < 6.60;
    if (!onBridgeGap && !inSouthMouthGap) {
      const slopeAbsS = 0.48 + rng() * 0.14;
      const slopeOff = centerShift + slopeAbsS * rightFactor;
      const bxS = p.x + normal.x * slopeOff;
      const bzS = p.z + normal.z * slopeOff;
      if (!isOnRuta207Bridge(bxS, bzS, 0.34) && !isInTiribiTributaryWater(bxS, bzS, 0.28)) {
        // Dense south-bank giant grass wall
        queueGiantGrassCluster(bxS, sampleRiverTaludY(slopeAbsS), bzS, 1.15 + rng() * 0.30, 5);
        const rimAbsS = 0.64 + rng() * 0.10;
        const rimOff = centerShift + rimAbsS * rightFactor;
        queueGiantGrassCluster(p.x + normal.x * rimOff, sampleRiverTaludY(rimAbsS) - 0.02, p.z + normal.z * rimOff, 1.05 + rng() * 0.25, 4);
        if (i % 4 === 1 && rng() > 0.35) {
          queueBambooClump(bxS, sampleRiverTaludY(slopeAbsS), bzS, 0.60 + rng() * 0.22, -normal.x, -normal.z);
        }
        if (rng() > 0.25) {
          const bushAbsS = 0.48 + rng() * 0.14;
          const bushOff = centerShift + bushAbsS * rightFactor;
          const sxS = p.x + normal.x * bushOff;
          const szS = p.z + normal.z * bushOff;
          queueRiparianBush(sxS, sampleRiverTaludY(bushAbsS), szS, 0.96 + rng() * 0.32, 0.62 + rng() * 0.22, 0.84 + rng() * 0.24);
        }
      }
    }
  }

  // Riparian bamboo, shrubs & dense tall grass (zacate alto 2-3m) closing BOTH banks of the tributary creek
  for (let i = 1; i <= 14; i++) {
    const u = (i / 15.5) * 0.88;
    const p = tribCurve.getPoint(u);
    const tangent = tribCurve.getTangent(u).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const { leftFactor, rightFactor, centerShift } = sampleTribOrganicBank(u);

    // Keep the Av. 11 bridge deck, sidewalks and approaches clear of zacate/bamboo/shrubs
    if (isOnAv11TributaryBridge(p.x, p.z, 0.62)) continue;

    // Dense giant grass wall on BOTH west and east tributary taludes
    const wGrassAbs = 0.32 + rng() * 0.08;
    const wGrassOff = centerShift - wGrassAbs * leftFactor;
    queueGiantGrassCluster(p.x + normal.x * wGrassOff, sampleTribTaludY(wGrassAbs), p.z + normal.z * wGrassOff, 1.15 + rng() * 0.30, 5);
    const eGrassAbs = 0.32 + rng() * 0.08;
    const eGrassOff = centerShift + eGrassAbs * rightFactor;
    queueGiantGrassCluster(p.x + normal.x * eGrassOff, sampleTribTaludY(eGrassAbs), p.z + normal.z * eGrassOff, 1.12 + rng() * 0.28, 5);

    // West bank (-normal): 2-stratum gallery trees back on the rim + bamboo/bushes rooted on the talud
    if (i % 2 === 1) {
      const wxT = p.x + normal.x * (centerShift - (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.56 + rng() * 0.18));
      const wzT = p.z + normal.z * (centerShift - (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.56 + rng() * 0.18));
      const tribStratum = i % 6 === 1 ? "tall" : "mid";
      const tribScale = tribStratum === "tall" ? 1.80 + rng() * 0.55 : 1.05 + rng() * 0.48;
      queueCanyonTree(corridorSpecies[Math.floor(rng() * corridorSpecies.length)], tribScale, rng() * Math.PI * 2, wxT, sidewalkY - 0.01, wzT, null, tribStratum);
    }
    if (i % 4 === 2) {
      const wSlopeAbs = 0.32 + rng() * 0.08;
      const wSlopeOff = centerShift - wSlopeAbs * leftFactor;
      queueBambooClump(
        p.x + normal.x * wSlopeOff,
        sampleTribTaludY(wSlopeAbs),
        p.z + normal.z * wSlopeOff,
        0.54 + rng() * 0.20,
        normal.x,
        normal.z
      );
    }
    const wBushAbs = 0.32 + rng() * 0.08;
    const wBushOff = centerShift - wBushAbs * leftFactor;
    queueRiparianBush(
      p.x + normal.x * wBushOff,
      sampleTribTaludY(wBushAbs),
      p.z + normal.z * wBushOff,
      0.82 + rng() * 0.22,
      0.54 + rng() * 0.16,
      0.70 + rng() * 0.18
    );

    // East bank (+normal, between creek and Impact Global): bank-hugging shrubs & occasional light bamboo
    const eBushAbs = 0.32 + rng() * 0.08;
    const eBushOff = centerShift + eBushAbs * rightFactor;
    if (rng() > 0.30) {
      queueRiparianBush(
        p.x + normal.x * eBushOff,
        sampleTribTaludY(eBushAbs),
        p.z + normal.z * eBushOff,
        0.78 + rng() * 0.20,
        0.50 + rng() * 0.16,
        0.66 + rng() * 0.18
      );
    }
    if (i === 6) {
      const eBamAbs = 0.33 + rng() * 0.07;
      const eBamOff = centerShift + eBamAbs * rightFactor;
      queueBambooClump(
        p.x + normal.x * eBamOff,
        sampleTribTaludY(eBamAbs),
        p.z + normal.z * eBamOff,
        0.50 + rng() * 0.18,
        -normal.x,
        -normal.z
      );
    }
  }

  // Soften the Y-confluence outer corners with low bank-hugging shrubs masking the terrain transition
  for (const [cx, cz, sx, sy, sz] of [
    [confluenceX - 0.68, TIRIBI_TRIBUTARY_CONFLUENCE.z + 0.56, 1.08, 0.54, 0.96],
    [confluenceX + 0.62, TIRIBI_TRIBUTARY_CONFLUENCE.z + 0.58, 1.02, 0.52, 0.92],
    [confluenceX - 0.44, TIRIBI_TRIBUTARY_CONFLUENCE.z + 0.96, 0.88, 0.48, 0.82],
    [confluenceX + 0.46, TIRIBI_TRIBUTARY_CONFLUENCE.z + 0.94, 0.86, 0.46, 0.80],
  ]) {
    queueRiparianBush(cx, sidewalkY - 0.03, cz, sx, sy, sz);
  }

  // Mount instanced bamboo culms, bamboo foliage, and riparian bushes
  if (bambooCulmInstances.length > 0) {
    const culmMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.75, 1.0, 1.0, 5),
      new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.04 }),
      bambooCulmInstances.length
    );
    culmMesh.name = "tiribiBambooCulms";
    culmMesh.castShadow = false;
    const tmpCol = new THREE.Color();
    for (let i = 0; i < bambooCulmInstances.length; i++) {
      culmMesh.setMatrixAt(i, bambooCulmInstances[i].matrix);
      tmpCol.setHex(bambooCulmInstances[i].color);
      culmMesh.setColorAt(i, tmpCol);
    }
    culmMesh.instanceMatrix.needsUpdate = true;
    if (culmMesh.instanceColor) culmMesh.instanceColor.needsUpdate = true;
    culmMesh.computeBoundingSphere();
    root.add(culmMesh);
  }
  let bFolMesh = null;
  if (bambooFoliageInstances.length > 0) {
    bFolMesh = new THREE.InstancedMesh(
      createBambooPlumeGeometry(),
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.02,
      }),
      bambooFoliageInstances.length
    );
    bFolMesh.name = "tiribiBambooFoliage";
    bFolMesh.castShadow = false;
    bFolMesh.receiveShadow = true;
    const tmpCol = new THREE.Color();
    for (let i = 0; i < bambooFoliageInstances.length; i++) {
      bFolMesh.setMatrixAt(i, bambooFoliageInstances[i].matrix);
      tmpCol.setHex(bambooFoliageInstances[i].color);
      bFolMesh.setColorAt(i, tmpCol);
    }
    bFolMesh.instanceMatrix.needsUpdate = true;
    if (bFolMesh.instanceColor) bFolMesh.instanceColor.needsUpdate = true;
    bFolMesh.computeBoundingSphere();
    root.add(bFolMesh);
  }
  let bushInstMesh = null;
  if (bushInstances.length > 0) {
    const bushLeafMaps = getLeafClusterMaps();
    bushInstMesh = new THREE.InstancedMesh(
      createOrganicCanopyGeometry(0.16),
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: bushLeafMaps.map || null,
        bumpMap: bushLeafMaps.bumpMap || null,
        bumpScale: 0.009,
        roughness: 0.85,
        metalness: 0.01,
      }),
      bushInstances.length
    );
    bushInstMesh.name = "tiribiRiparianBushes";
    bushInstMesh.castShadow = false;
    bushInstMesh.receiveShadow = true;
    const tmpCol = new THREE.Color();
    for (let i = 0; i < bushInstances.length; i++) {
      bushInstMesh.setMatrixAt(i, bushInstances[i].matrix);
      tmpCol.setHex(bushInstances[i].color);
      bushInstMesh.setColorAt(i, tmpCol);
    }
    bushInstMesh.instanceMatrix.needsUpdate = true;
    if (bushInstMesh.instanceColor) bushInstMesh.instanceColor.needsUpdate = true;
    bushInstMesh.computeBoundingSphere();
    root.add(bushInstMesh);
  }
  if (giantGrassInstances.length > 0) {
    const grassBladeGeo = new THREE.CylinderGeometry(0.12, 0.58, 1.0, 6);
    const grassInstMesh = new THREE.InstancedMesh(
      grassBladeGeo,
      new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.0 }),
      giantGrassInstances.length
    );
    grassInstMesh.name = "tiribiGiantGrass";
    grassInstMesh.castShadow = false;
    grassInstMesh.receiveShadow = true;
    const tmpCol = new THREE.Color();
    for (let i = 0; i < giantGrassInstances.length; i++) {
      grassInstMesh.setMatrixAt(i, giantGrassInstances[i].matrix);
      tmpCol.setHex(giantGrassInstances[i].color);
      grassInstMesh.setColorAt(i, tmpCol);
    }
    grassInstMesh.instanceMatrix.needsUpdate = true;
    if (grassInstMesh.instanceColor) grassInstMesh.instanceColor.needsUpdate = true;
    grassInstMesh.computeBoundingSphere();
    root.add(grassInstMesh);
  }

  // Baranda metálica celeste y poste de luz en el borde de la calle lateral junto a la quebrada tributaria
  const tribEdgeGroup = new THREE.Group();
  tribEdgeGroup.name = "tributarySideStreetEdge";
  const tribSkyRailMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0x6fa8c9),
    roughness: 0.78,
    metalness: 0.12,
  });
  buildYellowTubularPedestrianRail(
    tribEdgeGroup,
    [
      [-3.52, 14.52],
      [-3.68, 15.10],
      [-3.58, 15.72],
    ],
    sidewalkY,
    tribSkyRailMat,
    SAUCITOS_YELLOW_RAIL_HEIGHT + 0.025
  );
  // Streetlight pole at side street edge beside the tributary creek
  const tribLampPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.018, 0.62, 6),
    new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x5b646d), roughness: 0.82, metalness: 0.12 })
  );
  tribLampPole.position.set(-3.50, sidewalkY + 0.31, 14.50);
  tribLampPole.castShadow = true;
  tribEdgeGroup.add(tribLampPole);
  const tribLampArm = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.016, 0.016),
    tribLampPole.material
  );
  tribLampArm.position.set(-3.44, sidewalkY + 0.60, 14.50);
  tribEdgeGroup.add(tribLampArm);
  const tribLampHead = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.022, 0.034),
    new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(0xd4d0c6),
      emissive: clampAlbedoHex(0xf2d58a),
      emissiveIntensity: 0.18,
      roughness: 0.74,
    })
  );
  tribLampHead.position.set(-3.38, sidewalkY + 0.59, 14.50);
  tribEdgeGroup.add(tribLampHead);
  root.add(tribEdgeGroup);

  // ------------------------------------------------------------------
  // 3) RUTA 207 CONCRETE ROAD BRIDGE + LOW GREY CONCRETE RAILINGS + DEEP PIERS
  // ------------------------------------------------------------------
  const bridgeZ = RUTA_207_BRIDGE_CENTER_Z;
  const bridgeX = RUTA_207_BRIDGE_CENTER_X;
  const bridgeSlopeX = getRuta207SectorCenterX(bridgeZ + 0.5) - getRuta207SectorCenterX(bridgeZ - 0.5);
  const bridgeRotY = Math.atan2(bridgeSlopeX, 1.0);
  const bridgeGroup = new THREE.Group();
  bridgeGroup.name = "ruta207Bridge";
  bridgeGroup.position.set(bridgeX, avgRoadY, bridgeZ);
  bridgeGroup.rotation.y = bridgeRotY;

  const deckLen = RUTA_207_BRIDGE_LENGTH;
  const deckW = RUTA_207_HALF_WIDTH * 2 + 0.24; // Covers ±0.375 roadway + ±0.12 raised concrete curbs/sidewalks
  const bridgeDeck = new THREE.Mesh(
    new THREE.BoxGeometry(deckW, 0.085, deckLen),
    getUnifiedRoadMat("asphalt")
  );
  bridgeDeck.position.y = -0.042;
  bridgeDeck.receiveShadow = true;
  bridgeDeck.castShadow = true;
  bridgeGroup.add(bridgeDeck);

  // Collect beveled architectural bridge details across all 3 bridges into 1 single InstancedMesh (+1 draw call)
  const bridgeDetailParts = [];
  const pushBridgeDetail = (gx, gy, gz, rotY, lx, ly, lz, sx, sy, sz, colorHex) => {
    const cR = Math.cos(rotY);
    const sR = Math.sin(rotY);
    bridgeDetailParts.push({
      x: gx + lx * cR + lz * sR,
      y: gy + ly,
      z: gz - lx * sR + lz * cR,
      rotY,
      sx,
      sy,
      sz,
      color: colorHex,
    });
  };

  // Deep concrete abutment piers descending from the bridge straight down into the canyon riverbed!
  const pierH = CANYON_DEPTH + 0.24;
  for (const pz of [-0.62, 0.62]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(deckW * 0.92, pierH, 0.22), darkConcreteMat);
    pier.position.set(0, -pierH * 0.5 - 0.04, pz);
    pier.castShadow = true;
    bridgeGroup.add(pier);
    // Beveled pier cap beam beneath deck
    pushBridgeDetail(bridgeX, avgRoadY, bridgeZ, bridgeRotY, 0, -0.098, pz, deckW * 0.99, 0.046, 0.28, WORLD_PALETTE.roads.curb);
  }

  // Pretiles macizos de concreto gris grueso a ambos lados del puente de Ruta 207
  // (reemplazando barandas livianas; estrictamente fuera de los carriles ±RUTA_207_HALF_WIDTH)
  const bridgeConcreteMat = getUnifiedRoadMat("curb");
  const bridgeRailBeamMat = getUnifiedWallMat("stone");
  const bridgeParapetOffsetX = RUTA_207_HALF_WIDTH + 0.105;

  const bridgeCurbH = Math.max(0.012, sidewalkY - avgRoadY);
  for (const side of [-1, 1]) {
    // Raised grey concrete curb / pedestrian ledge flush with roadway and native sidewalkY
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.14, bridgeCurbH, deckLen), bridgeConcreteMat);
    curb.position.set(side * (RUTA_207_HALF_WIDTH + 0.07), bridgeCurbH * 0.5, 0);
    curb.castShadow = true;
    curb.receiveShadow = true;
    bridgeGroup.add(curb);

    // Solid thick grey concrete parapet wall (pretil macizo) seated symmetrically on bridge edge
    const solidParapet = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.118, deckLen), bridgeRailBeamMat);
    solidParapet.name = side < 0 ? "ruta207BridgeWestParapet" : "ruta207BridgeEastParapet";
    solidParapet.position.set(side * bridgeParapetOffsetX, 0.086, 0);
    solidParapet.castShadow = true;
    solidParapet.receiveShadow = true;
    bridgeGroup.add(solidParapet);

    // Concrete coping cap along top of solid parapet
    const parapetCap = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.024, deckLen + 0.02), bridgeConcreteMat);
    parapetCap.position.set(side * bridgeParapetOffsetX, 0.153, 0);
    parapetCap.castShadow = true;
    parapetCap.receiveShadow = true;
    bridgeGroup.add(parapetCap);

    // Sculpted structural parapet pilasters + top safety rail trim along Ruta 207 bridge
    for (const pz of [-deckLen * 0.30, 0, deckLen * 0.30]) {
      pushBridgeDetail(bridgeX, avgRoadY, bridgeZ, bridgeRotY, side * bridgeParapetOffsetX, 0.092, pz, 0.106, 0.148, 0.072, WORLD_PALETTE.roads.sidewalk);
    }
    pushBridgeDetail(bridgeX, avgRoadY, bridgeZ, bridgeRotY, side * bridgeParapetOffsetX, 0.174, 0, 0.026, 0.016, deckLen - 0.06, WORLD_PALETTE.roofs.graphite);

    // End abutment bollards marking bridge entry/exit heads
    for (const pz of [-deckLen * 0.48, deckLen * 0.48]) {
      const endBlock = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.172, 0.105), bridgeConcreteMat);
      endBlock.position.set(side * bridgeParapetOffsetX, 0.086, pz);
      endBlock.castShadow = true;
      endBlock.receiveShadow = true;
      bridgeGroup.add(endBlock);
      pushBridgeDetail(bridgeX, avgRoadY, bridgeZ, bridgeRotY, side * bridgeParapetOffsetX, 0.180, pz, 0.128, 0.018, 0.122, WORLD_PALETTE.walls.cream);
    }
  }
  root.add(bridgeGroup);

  // ------------------------------------------------------------------
  // 3b) DIAG. 66 CLEAN SHORT CONCRETE BRIDGE + PARAPETS OVER RÍO TIRIBÍ
  //     (Replaces the old flat unrailed crossing invading the river!)
  // ------------------------------------------------------------------
  const diagBridgeZ = DIAG_66_BRIDGE_CENTER_Z;
  const diagBridgeX = DIAG_66_BRIDGE_CENTER_X;
  const diagSlopeX = getDiag66CenterX(diagBridgeZ + 0.5) - getDiag66CenterX(diagBridgeZ - 0.5);
  const diagBridgeRotY = Math.atan2(diagSlopeX, 1.0);
  const diagBridgeGroup = new THREE.Group();
  diagBridgeGroup.name = "diag66Bridge";
  diagBridgeGroup.position.set(diagBridgeX, avgRoadY, diagBridgeZ);
  diagBridgeGroup.rotation.y = diagBridgeRotY;

  const diagDeckLen = DIAG_66_BRIDGE_LENGTH;
  const diagDeckW = 0.72;
  const diagDeck = new THREE.Mesh(
    new THREE.BoxGeometry(diagDeckW, 0.082, diagDeckLen),
    getUnifiedRoadMat("asphalt")
  );
  diagDeck.position.y = -0.041;
  diagDeck.castShadow = true;
  diagDeck.receiveShadow = true;
  diagBridgeGroup.add(diagDeck);

  for (const pz of [-0.58, 0.58]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(diagDeckW * 0.90, pierH, 0.18), darkConcreteMat);
    pier.position.set(0, -pierH * 0.5 - 0.04, pz);
    pier.castShadow = true;
    diagBridgeGroup.add(pier);
    pushBridgeDetail(diagBridgeX, avgRoadY, diagBridgeZ, diagBridgeRotY, 0, -0.094, pz, diagDeckW * 0.98, 0.042, 0.24, WORLD_PALETTE.roads.curb);
  }
  for (const side of [-1, 1]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.09, bridgeCurbH, diagDeckLen), bridgeConcreteMat);
    curb.position.set(side * 0.31, bridgeCurbH * 0.5, 0);
    curb.castShadow = true;
    curb.receiveShadow = true;
    diagBridgeGroup.add(curb);

    const parapet = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.105, diagDeckLen), bridgeRailBeamMat);
    parapet.position.set(side * 0.335, 0.092, 0);
    parapet.castShadow = true;
    parapet.receiveShadow = true;
    diagBridgeGroup.add(parapet);

    // Coping cap + end bollards + center pilaster for Diag. 66 bridge
    pushBridgeDetail(diagBridgeX, avgRoadY, diagBridgeZ, diagBridgeRotY, side * 0.335, 0.152, 0, 0.068, 0.020, diagDeckLen + 0.02, WORLD_PALETTE.roads.sidewalk);
    for (const pz of [-diagDeckLen * 0.48, 0, diagDeckLen * 0.48]) {
      pushBridgeDetail(diagBridgeX, avgRoadY, diagBridgeZ, diagBridgeRotY, side * 0.335, 0.098, pz, 0.078, 0.145, 0.072, WORLD_PALETTE.walls.cream);
    }
  }
  root.add(diagBridgeGroup);

  // ------------------------------------------------------------------
  // 3b-2) AV. 11 SOUTH BRIDGE OVER THE TRIBUTARY CREEK (asphalt deck + raised sidewalks + solid parapets)
  // ------------------------------------------------------------------
  const av11B = AV11_TRIBUTARY_BRIDGE;
  const av11BridgeGroup = new THREE.Group();
  av11BridgeGroup.name = "av11TributaryBridge";
  av11BridgeGroup.position.set(av11B.x, avgRoadY, av11B.z);
  av11BridgeGroup.rotation.y = av11B.rotY;
  const av11Len = av11B.length;
  const av11RoadHW = av11B.roadHalfWidth;
  const av11SwW = av11B.sidewalkWidth;
  const av11SwH = sidewalkY - avgRoadY;
  const av11Deck = new THREE.Mesh(new THREE.BoxGeometry(av11RoadHW * 2, 0.082, av11Len), asphaltMat);
  av11Deck.name = "av11BridgeAsphaltDeck";
  av11Deck.position.y = -0.041;
  av11Deck.castShadow = true;
  av11Deck.receiveShadow = true;
  av11BridgeGroup.add(av11Deck);
  const av11SwMat = getUnifiedRoadMat("sidewalk");
  const av11Parapet = bridgeRailBeamMat;
  for (const pz of [-av11Len * 0.30, av11Len * 0.30]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(av11B.deckHalfWidth * 1.8, pierH, 0.18), darkConcreteMat);
    pier.position.set(0, -pierH * 0.5 - 0.04, pz);
    pier.castShadow = true;
    av11BridgeGroup.add(pier);
  }
  for (const side of [-1, 1]) {
    // Concrete curb between roadway and sidewalk, strictly flush with sidewalkY (no raised lip/z-fighting)
    const av11CurbW = 0.024;
    const curb = new THREE.Mesh(new THREE.BoxGeometry(av11CurbW, av11SwH + 0.082, av11Len), bridgeConcreteMat);
    curb.position.set(side * (av11RoadHW + av11CurbW * 0.5), (av11SwH - 0.082) * 0.5 + 0.0005, 0);
    curb.receiveShadow = true;
    av11BridgeGroup.add(curb);
    // Elevated pedestrian sidewalk slab flush with vectorSidewalks (sidewalkY) and non-overlapping with curb
    const av11WalkW = av11SwW - av11CurbW;
    const sw = new THREE.Mesh(new THREE.BoxGeometry(av11WalkW, av11SwH + 0.082, av11Len), av11SwMat);
    sw.name = side < 0 ? "av11BridgeWestSidewalk" : "av11BridgeEastSidewalk";
    sw.position.set(side * (av11RoadHW + av11CurbW + av11WalkW * 0.5), (av11SwH - 0.082) * 0.5 + 0.0005, 0);
    sw.castShadow = true;
    sw.receiveShadow = true;
    av11BridgeGroup.add(sw);
    // Solid grey concrete parapet (pretil macizo) on the outer edge
    const parX = av11RoadHW + av11SwW - 0.02;
    const par = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.118, av11Len), av11Parapet);
    par.name = side < 0 ? "av11BridgeWestParapet" : "av11BridgeEastParapet";
    par.position.set(side * parX, av11SwH + 0.059, 0);
    par.castShadow = true;
    par.receiveShadow = true;
    av11BridgeGroup.add(par);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.024, av11Len + 0.02), bridgeConcreteMat);
    cap.position.set(side * parX, av11SwH + 0.13, 0);
    cap.castShadow = true;
    av11BridgeGroup.add(cap);
    for (const pz of [-av11Len * 0.49, av11Len * 0.49]) {
      const endBlock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.08), bridgeConcreteMat);
      endBlock.position.set(side * parX, av11SwH + 0.08, pz);
      endBlock.castShadow = true;
      av11BridgeGroup.add(endBlock);
      pushBridgeDetail(av11B.x, avgRoadY, av11B.z, av11B.rotY, side * parX, av11SwH + 0.168, pz, 0.072, 0.018, 0.092, WORLD_PALETTE.walls.cream);
    }
    pushBridgeDetail(av11B.x, avgRoadY, av11B.z, av11B.rotY, side * parX, av11SwH + 0.150, 0, 0.020, 0.014, av11Len - 0.04, WORLD_PALETTE.roofs.graphite);
  }
  root.add(av11BridgeGroup);

  if (bridgeDetailParts.length > 0) {
    const bDetMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      bumpMap: stoneMaps?.bumpMap || null,
      bumpScale: 0.006,
      roughness: 0.86,
      metalness: 0.06,
    });
    const bDetInst = new THREE.InstancedMesh(SHARED_HOUSE_BOX_GEO, bDetMat, bridgeDetailParts.length);
    bDetInst.name = "tiribiBridgeDetails";
    bDetInst.castShadow = true;
    bDetInst.receiveShadow = true;
    const bDummy = new THREE.Object3D();
    const bCol = new THREE.Color();
    for (let i = 0; i < bridgeDetailParts.length; i++) {
      const p = bridgeDetailParts[i];
      bDummy.position.set(p.x, p.y, p.z);
      bDummy.rotation.set(0, p.rotY, 0);
      bDummy.scale.set(p.sx, p.sy, p.sz);
      bDummy.updateMatrix();
      bDetInst.setMatrixAt(i, bDummy.matrix);
      bCol.setHex(clampAlbedoHex(p.color));
      bDetInst.setColorAt(i, bCol);
    }
    bDetInst.instanceMatrix.needsUpdate = true;
    if (bDetInst.instanceColor) bDetInst.instanceColor.needsUpdate = true;
    root.add(bDetInst);
  }

  // ------------------------------------------------------------------
  // 3c) West Pedestrian Bridge, Scout Footbridge & SW Corredor Biológico
  //     removed in South Phase 1.
  // ------------------------------------------------------------------

  // ------------------------------------------------------------------
  // 4) END-OF-BULEVAR C. 39 DEAD-END ENTRANCE TO RÍO TIRIBÍ
  //    Exact same width as Bulevar C. 39 (1.28 = BOULEVARD_END_ENTRANCE_HALF_WIDTH * 2)
  //    Matched against Google Street View photos:
  //      - LEFT (+X East): 2-story rounded-corner SuperHungry mural building + lime-green neighbor + blue fence
  //      - CENTER: slender yellow-curbed rounded island w/ Guanacaste tree & sign
  //      - RIGHT (-X West): rounded-corner mustard-yellow & terracotta-orange building w/ white garage door
  //      - Solid obstacleGrid collisions so players never walk through buildings or fences!
  // ------------------------------------------------------------------
  const avSlope = (getAv68CenterZ(-0.2) - getAv68CenterZ(-1.8)) / 1.6;
  const avRotY = -Math.atan2(avSlope, 1.0);
  const bulevarEnd = new THREE.Group();
  const bulevarOriginX = AV68_BOULEVARD_JUNCTION.x;
  const bulevarOriginZ = getAv68CenterZ(AV68_BOULEVARD_JUNCTION.x) + 0.34;
  bulevarEnd.position.set(bulevarOriginX, sidewalkY, bulevarOriginZ);
  bulevarEnd.rotation.y = avRotY;

  const entranceHalfW = BOULEVARD_END_ENTRANCE_HALF_WIDTH; // 0.64 -> full 1.28 width matching Bulevar C. 39!
  const roadLocalY = avgRoadY - sidewalkY; // exact offset down to flatBaseRoadDisc (flush with Av. 68!)

  // Yellow painted curbs anchored directly onto avgRoadY along ±entranceHalfW (exact continuation of Bulevar C. 39 edges!)
  const curbLen = 1.34;
  const curbCenterZ = -0.06 + curbLen * 0.5;
  for (const side of [-1, 1]) {
    const yCurb = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.048, curbLen), yellowCurbMat);
    yCurb.position.set(side * (entranceHalfW + 0.024), roadLocalY + 0.024, curbCenterZ);
    yCurb.receiveShadow = true;
    bulevarEnd.add(yCurb);
  }

  // Tight neighborhood-matched 0.22 sidewalks hugging the curbs (flush with sidewalkY, zero step above Av. 68 sidewalk!)
  const matchedSidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xc0bcb3, // matches terrainLoader uSidewalkCol!
    roughness: 0.88,
    metalness: 0.02,
  });
  const swW = 0.22;
  const swLen = 1.34;
  for (const side of [-1, 1]) {
    // Narrow plaza-edge sidewalk flush with sidewalkY
    const edgeSw = new THREE.Mesh(new THREE.BoxGeometry(swW, 0.028, swLen), matchedSidewalkMat);
    edgeSw.position.set(side * (entranceHalfW + swW * 0.5 + 0.01), -0.013, -0.06 + swLen * 0.5);
    edgeSw.receiveShadow = true;
    bulevarEnd.add(edgeSw);
  }
  // Thin Av. 68 front sidewalk strips flanking both buildings flush with sidewalkY
  const avFrontEast = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.028, swW), matchedSidewalkMat);
  avFrontEast.position.set(entranceHalfW + swW + 0.66, -0.013, 0.05);
  avFrontEast.receiveShadow = true;
  bulevarEnd.add(avFrontEast);
  const avFrontWest = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.028, swW), matchedSidewalkMat);
  avFrontWest.position.set(-(entranceHalfW + swW + 0.47), -0.013, 0.05);
  avFrontWest.receiveShadow = true;
  bulevarEnd.add(avFrontWest);
  // Lot grass is rendered flush at sidewalkY by terrainLoader (removed redundant coplanar eastYard/westYard green pads)

  // Helper: rounded-corner building footprint extruded vertically from Y=0 -> height
  const createRoundedCornerGeo = (xMin, xMax, zMin, zMax, cornerName, radius, height) => {
    const r = Math.min(radius, (xMax - xMin) * 0.45, (zMax - zMin) * 0.45);
    // Shape in (x, -z) because rotateX(-PI/2) maps (x, y, ext) -> (x, ext, -y)
    const s = new THREE.Shape();
    const yTop = -zMin; // north (Av. 68 side)
    const yBot = -zMax; // south (Río Tiribí side)
    if (cornerName === "NW") {
      // Rounded corner at (xMin, zMin) -> (xMin, yTop) facing intersection!
      s.moveTo(xMin + r, yTop);
      s.lineTo(xMax, yTop);
      s.lineTo(xMax, yBot);
      s.lineTo(xMin, yBot);
      s.lineTo(xMin, yTop - r);
      s.quadraticCurveTo(xMin, yTop, xMin + r, yTop);
    } else if (cornerName === "NE") {
      // Rounded corner at (xMax, zMin) -> (xMax, yTop) facing intersection!
      s.moveTo(xMin, yTop);
      s.lineTo(xMax - r, yTop);
      s.quadraticCurveTo(xMax, yTop, xMax, yTop - r);
      s.lineTo(xMax, yBot);
      s.lineTo(xMin, yBot);
      s.lineTo(xMin, yTop);
    } else {
      s.moveTo(xMin, yTop);
      s.lineTo(xMax, yTop);
      s.lineTo(xMax, yBot);
      s.lineTo(xMin, yBot);
    }
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: false, curveSegments: 10 });
    geo.rotateX(-Math.PI / 2);
    return geo;
  };

  // 4b) SCREEN-LEFT (+X East): 2-story rounded-corner SUPERHUNGRY superhero mural restaurant
  const heroTex = createSuperheroMuralTexture();
  const heroWallMat = new THREE.MeshStandardMaterial({
    map: heroTex || null,
    color: heroTex ? 0xffffff : 0x1d4ed8,
    roughness: 0.78,
    metalness: 0.04,
  });
  const heroBlueMat = new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.76, metalness: 0.04 });
  const heroDarkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.80, metalness: 0.16 });
  const heroBaseWallMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85, metalness: 0.05 });

  const shX0 = entranceHalfW + swW + 0.02; // 0.88
  const shX1 = shX0 + 0.82;                // 1.70
  const shZ0 = 0.16;
  const shZ1 = 1.18;
  const shRadius = 0.22;

  // Lower floor mass (dark comic/barred storefront base)
  const shLow = new THREE.Mesh(
    createRoundedCornerGeo(shX0, shX1, shZ0, shZ1, "NW", shRadius, 0.36),
    heroBaseWallMat
  );
  shLow.position.y = 0.015;
  shLow.castShadow = true;
  shLow.receiveShadow = true;
  bulevarEnd.add(shLow);

  // Upper 2nd floor mass (bright blue SUPERHUNGRY volume overhanging slightly like Street View!)
  const shUp = new THREE.Mesh(
    createRoundedCornerGeo(shX0 - 0.015, shX1 + 0.01, shZ0 - 0.015, shZ1, "NW", shRadius, 0.42),
    heroBlueMat
  );
  shUp.position.y = 0.39;
  shUp.castShadow = true;
  shUp.receiveShadow = true;
  bulevarEnd.add(shUp);

  // Dark corrugated awning band & rooftop fascia wrapping the rounded corner
  const shAwning = new THREE.Mesh(
    createRoundedCornerGeo(shX0 - 0.06, shX1 + 0.01, shZ0 - 0.06, shZ1 + 0.02, "NW", shRadius + 0.04, 0.048),
    heroDarkMat
  );
  shAwning.position.y = 0.355;
  shAwning.castShadow = true;
  bulevarEnd.add(shAwning);

  const shRoof = new THREE.Mesh(
    createRoundedCornerGeo(shX0 - 0.04, shX1 + 0.03, shZ0 - 0.04, shZ1 + 0.03, "NW", shRadius + 0.03, 0.055),
    heroDarkMat
  );
  shRoof.position.y = 0.805;
  shRoof.castShadow = true;
  bulevarEnd.add(shRoof);

  // Detailed superhero mural panels on BOTH street-facing sides (west dead-end face & north Av. 68 face!)
  const muralWest = new THREE.Mesh(new THREE.PlaneGeometry(0.80, 0.72), heroWallMat);
  muralWest.position.set(shX0 - 0.020, 0.40, (shZ0 + shRadius + shZ1) * 0.5);
  muralWest.rotation.y = -Math.PI * 0.5;
  bulevarEnd.add(muralWest);

  const muralNorth = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.72), heroWallMat);
  muralNorth.position.set((shX0 + shRadius + shX1) * 0.5, 0.40, shZ0 - 0.020);
  muralNorth.rotation.y = Math.PI;
  bulevarEnd.add(muralNorth);

  // Warm storefront glow for dusk/night
  const nightWindowMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.0,
    roughness: 0.35,
  });
  const winGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.14), nightWindowMat);
  winGlow.position.set(shX0 - 0.024, 0.20, 0.74);
  winGlow.rotation.y = -Math.PI * 0.5;
  bulevarEnd.add(winGlow);

  // Adjacent 2-story LIME-GREEN neighbor building right east of SuperHungry (matching Street View!)
  const limeWallMat = new THREE.MeshStandardMaterial({ color: 0xa3b95c, roughness: 0.86, metalness: 0.02 });
  const limeRoofMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.78, metalness: 0.14 });
  const limeGrilleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.35 });
  const limeBldg = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.74, 0.82), limeWallMat);
  limeBldg.position.set(shX1 + 0.27, 0.385, shZ0 + 0.41);
  limeBldg.castShadow = true;
  limeBldg.receiveShadow = true;
  bulevarEnd.add(limeBldg);
  const limeRoof = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.045, 0.88), limeRoofMat);
  limeRoof.position.set(shX1 + 0.27, 0.775, shZ0 + 0.41);
  limeRoof.castShadow = true;
  bulevarEnd.add(limeRoof);
  const limeGate = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.28, 0.02), limeGrilleMat);
  limeGate.position.set(shX1 + 0.27, 0.155, shZ0 - 0.005);
  bulevarEnd.add(limeGate);
  const limeWin = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.02), limeGrilleMat);
  limeWin.position.set(shX1 + 0.27, 0.56, shZ0 - 0.005);
  bulevarEnd.add(limeWin);

  // Iconic blue corrugated metal back fence painted with SUPER HUNGRY running toward center tree island (seated flush on avgRoadY)
  const fenceTex = createBlueBackFenceTexture();
  const fenceH = 0.36 + Math.abs(roadLocalY);
  const blueFence = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, fenceH, 0.05),
    new THREE.MeshStandardMaterial({ map: fenceTex || null, color: fenceTex ? 0xffffff : 0x1d4ed8, roughness: 0.65, metalness: 0.25 })
  );
  blueFence.position.set(0.54, roadLocalY + fenceH * 0.5, 1.24);
  blueFence.castShadow = true;
  bulevarEnd.add(blueFence);

  // 4c) CENTER: Compact yellow-curbed rounded planter island holding the Guanacaste tree (seated directly on avgRoadY asphalt!)
  const islandBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.195, 0.055, 16), yellowCurbMat);
  islandBase.position.set(0.0, roadLocalY + 0.0275, 0.84);
  islandBase.receiveShadow = true;
  bulevarEnd.add(islandBase);
  const islandSoil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.062, 16),
    new THREE.MeshStandardMaterial({ color: 0x2f6b29, roughness: 0.94 })
  );
  islandSoil.position.set(0.0, roadLocalY + 0.031, 0.84);
  bulevarEnd.add(islandSoil);

  bulevarEnd.updateMatrix();
  queueCanyonTree("guanacaste", 1.28, 0.42, 0.0, roadLocalY + 0.036, 0.84, bulevarEnd.matrix, null, true);

  const signPostMat = postMat;
  for (const dx of [-0.05, 0.05]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.11, 6), signPostMat);
    p.position.set(dx, roadLocalY + 0.055, 0.72);
    bulevarEnd.add(p);
  }
  const municipalTex = createSignTexture("NO TIRAR DESECHOS", "MUNI. SAN JOSÉ", "#1e293b", "#fde047", "#f8fafc");
  const municipalSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.065, 0.012),
    new THREE.MeshStandardMaterial({ map: municipalTex || null, color: municipalTex ? 0xffffff : 0x1e293b, roughness: 0.6 })
  );
  municipalSign.position.set(0.0, roadLocalY + 0.125, 0.72);
  bulevarEnd.add(municipalSign);

  // 4d) SCREEN-RIGHT (-X West): Rounded-corner mustard-yellow & burnt-orange house (matching Street View!)
  const orangeTex = createOrangeCornerWallTexture();
  const orangeWallMat = new THREE.MeshStandardMaterial({
    map: orangeTex || null,
    color: orangeTex ? 0xffffff : 0xf59e0b,
    roughness: 0.80,
    metalness: 0.03,
  });
  const yellowStuccoMat = new THREE.MeshStandardMaterial({ color: 0xf4b930, roughness: 0.82, metalness: 0.02 });
  const terracottaTrimMat = new THREE.MeshStandardMaterial({ color: 0xdd5e20, roughness: 0.78, metalness: 0.04 });
  const orangeRoofMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.78, metalness: 0.14 });
  const whiteGarageMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.52, metalness: 0.18 });

  const yhX1 = -(entranceHalfW + swW + 0.02); // -0.88
  const yhX0 = yhX1 - 0.88;                   // -1.76
  const yhZ0 = 0.16;
  const yhZ1 = 1.12;
  const yhRadius = 0.24;

  const yellowHouseBody = new THREE.Mesh(
    createRoundedCornerGeo(yhX0, yhX1, yhZ0, yhZ1, "NE", yhRadius, 0.54),
    yellowStuccoMat
  );
  yellowHouseBody.position.y = 0.015;
  yellowHouseBody.castShadow = true;
  yellowHouseBody.receiveShadow = true;
  bulevarEnd.add(yellowHouseBody);

  // Burnt-orange parapet cornice wrapping the rounded corner
  const yellowHouseCornice = new THREE.Mesh(
    createRoundedCornerGeo(yhX0 - 0.02, yhX1 + 0.02, yhZ0 - 0.02, yhZ1 + 0.02, "NE", yhRadius + 0.015, 0.055),
    terracottaTrimMat
  );
  yellowHouseCornice.position.y = 0.545;
  yellowHouseCornice.castShadow = true;
  bulevarEnd.add(yellowHouseCornice);

  const yellowHouseRoof = new THREE.Mesh(
    createRoundedCornerGeo(yhX0 + 0.02, yhX1 - 0.02, yhZ0 + 0.02, yhZ1 - 0.02, "NE", Math.max(0.08, yhRadius - 0.03), 0.032),
    orangeRoofMat
  );
  yellowHouseRoof.position.y = 0.59;
  bulevarEnd.add(yellowHouseRoof);

  // Textured orange pilasters + wrought-iron grilles + oval cutouts on EAST entrance face
  const yhEastPanel = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.48), orangeWallMat);
  yhEastPanel.position.set(yhX1 + 0.008, 0.275, (yhZ0 + yhRadius + yhZ1) * 0.5);
  yhEastPanel.rotation.y = Math.PI * 0.5;
  bulevarEnd.add(yhEastPanel);

  // North (Av. 68) face: orange pilasters + white rolling metal garage door matching Street View!
  const yhNorthPanel = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.48), orangeWallMat);
  yhNorthPanel.position.set((yhX0 + yhX1 - yhRadius) * 0.5, 0.275, yhZ0 - 0.008);
  yhNorthPanel.rotation.y = Math.PI;
  bulevarEnd.add(yhNorthPanel);

  const garageDoor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.024), whiteGarageMat);
  garageDoor.position.set((yhX0 + yhX1 - yhRadius) * 0.5 - 0.06, 0.19, yhZ0 - 0.015);
  bulevarEnd.add(garageDoor);

  root.add(bulevarEnd);

  // 4e) Stamp solid footprints into obstacleGrid so players CANNOT walk through SuperHungry,
  //     lime-green neighbor, yellow/orange house, blue back fence, or central planter island!
  if (nav && typeof nav.getNavData === "function" && typeof nav.worldToNavGrid === "function") {
    const navData = nav.getNavData();
    const obstacleGrid = navData?.obstacleGrid;
    const roadGrid = navData?.roadGrid;
    if (obstacleGrid) {
      const cosR = Math.cos(avRotY);
      const sinR = Math.sin(avRotY);
      const stampLocalBox = (x0, x1, z0, z1, step = 0.065) => {
        for (let lx = x0; lx <= x1; lx += step) {
          for (let lz = z0; lz <= z1; lz += step) {
            const wx = bulevarOriginX + lx * cosR + lz * sinR;
            const wz = bulevarOriginZ - lx * sinR + lz * cosR;
            const cell = nav.worldToNavGrid(wx, wz);
            if (!cell) continue;
            const { gx, gz } = cell;
            if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) continue;
            const idx = gz * NAV_RES + gx;
            if (roadGrid && roadGrid[idx] === 1) continue;
            obstacleGrid[idx] = 1;
          }
        }
      };
      // SuperHungry main footprint
      stampLocalBox(shX0, shX1, shZ0, shZ1);
      // Lime-green 2-story neighbor
      stampLocalBox(shX1, shX1 + 0.54, shZ0, shZ0 + 0.82);
      // Yellow/orange rounded-corner house
      stampLocalBox(yhX0, yhX1, yhZ0, yhZ1);
      // Blue corrugated back fence
      stampLocalBox(0.16, 0.94, 1.18, 1.30, 0.055);
      // Center Guanacaste tree planter island
      for (let lx = -0.20; lx <= 0.20; lx += 0.06) {
        for (let lz = 0.64; lz <= 1.04; lz += 0.06) {
          if (Math.hypot(lx, lz - 0.84) > 0.20) continue;
          const wx = bulevarOriginX + lx * cosR + lz * sinR;
          const wz = bulevarOriginZ - lx * sinR + lz * cosR;
          const cell = nav.worldToNavGrid(wx, wz);
          if (!cell) continue;
          const { gx, gz } = cell;
          if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) continue;
          obstacleGrid[gz * NAV_RES + gx] = 1;
        }
      }
    }
  }

  // Walkable concrete canyon staircase centered cleanly inside the 1.28 Río Tiribí entrance corridor!
  const bulevarStairX = AV68_BOULEVARD_JUNCTION.x;
  const bulevarStairTopZ = getAv68CenterZ(bulevarStairX) + 1.56;
  const bulevarStairBotZ = getRioTiribiCenterZ(bulevarStairX) - RIO_TIRIBI_HALF_WIDTH + 0.08;
  buildCanyonStaircase(root, bulevarStairX, bulevarStairTopZ, bulevarStairBotZ, sidewalkY, waterY + 0.06, 0.42, stoneStairMat);

  // Defined pedestrian overlook rail along the firm north rim of Mirador Río Tiribí (Orilla Río Tiribí beside C. 39)
  const miradorOverlookRail = new THREE.Group();
  miradorOverlookRail.name = "miradorTiribiOverlookRail";
  const miradorRailZ = getRioTiribiCenterZ(-1.42) - RIO_TIRIBI_HALF_WIDTH - 0.14;
  buildYellowTubularPedestrianRail(
    miradorOverlookRail,
    [
      [-1.70, miradorRailZ - 0.04],
      [-1.44, miradorRailZ],
      [-1.24, miradorRailZ + 0.03],
    ],
    sidewalkY,
    postMat,
    SAUCITOS_YELLOW_RAIL_HEIGHT
  );
  root.add(miradorOverlookRail);

  // Riverbank conservation & recycling cleanup landing props right at water level
  const binCols = [0x16a34a, 0x2563eb, 0xfacc15];
  for (let i = 0; i < 3; i++) {
    const bin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.036, 0.12, 10),
      new THREE.MeshStandardMaterial({ color: binCols[i], roughness: 0.45, metalness: 0.1 })
    );
    bin.position.set(bulevarStairX + 0.30 + i * 0.11, waterY + 0.10, bulevarStairBotZ - 0.04);
    bin.castShadow = true;
    root.add(bin);
  }

  // ------------------------------------------------------------------
  // 5) CENTRO COMERCIAL SAN ANTONIO Y PERI (COMPLEJO EN FORMA DE L, OESTE DE RUTA 207)
  //    - Nave principal (2 niveles visuales en celeste/gris azulado + volumen central
  //      sobresaliente gris oscuro/vinotinto con rótulo "Peri" + topiarios en cubo)
  //    - Farmacia integrada en línea de locales planta baja (vitrinas blanco/verde-celeste, cruz y rótulo)
  //    - Ala lateral norte (1 nivel, corredor techado con columnas verdes, locales + Fanáticos Sport Bar + isleta)
  //    - Explanada de asfalto, caseta blanca de seguridad, postes negros doble luminaria,
  //      corral de motos amarillo, baranda rojo óxido/terracota, paso peatonal rayado,
  //      tótem vertical alto (Peri + Farmacia + locales) y cierre sur Súper Baterías
  // ------------------------------------------------------------------
  const periGroup = new THREE.Group();
  periGroup.name = "periSanAntonio";
  periGroup.userData.levels = 1;

  const sharedUnitBox = SHARED_HOUSE_BOX_GEO;
  const periWallMat = getUnifiedWallMat("cream");
  const periSkyWallMat = getUnifiedWallMat("sky"); // celeste / gris azulado nave principal
  const periSlateWallMat = getUnifiedWallMat("slate");
  const periStoneWallMat = getUnifiedWallMat("stone");
  const periFasciaMat = getUnifiedRoofMat("graphite");
  const periBurgundyMat = getUnifiedAccentMat(clampAlbedoHex(0x6e2432)); // vinotinto controlado
  const periDarkGoldBgMat = getUnifiedWallMat(clampAlbedoHex(0x252b34)); // Fanáticos Sport Bar oscuro
  const periGoldAccentMat = getUnifiedAccentMat("sodaYellow"); // acento dorado Fanáticos
  const southGlassTex = getWindowGlassTexture();
  const periGlassMat = southGlassTex
    ? new THREE.MeshStandardMaterial({
        color: clampAlbedoHex(WORLD_PALETTE.glass.day),
        map: southGlassTex,
        roughness: 0.20,
        metalness: 0.30,
        envMapIntensity: 0.84,
      })
    : getUnifiedGlassMat("day");
  const periOrangeRoofMat = getUnifiedRoofMat("terracotta");
  const periWhiteRoofMat = getUnifiedRoofMat("zinc");
  const terracottaFenceMat = getUnifiedRoofMat("terracotta");
  const terracottaRailMat = getUnifiedRoofMat("brick");
  const periSignFrameMat = getUnifiedAccentMat("signFrame");
  const periCanopyMat = getUnifiedAccentMat("periRed");
  const periGreenColMat = getUnifiedAccentMat("papaGreen"); // columnas verdes del corredor
  const periFarmaciaGreenMat = getUnifiedAccentMat(clampAlbedoHex(0x2f855a));
  const periFarmaciaSkyMat = getUnifiedAccentMat("acuarioBlue");
  const periSidewalkMat = getUnifiedRoadMat("sidewalk");
  const periCurbMat = getUnifiedRoadMat("curb");
  const periLotAsphaltMat = getUnifiedRoadMat("asphaltLot");
  const periLineWhiteMat = getUnifiedRoadMat("lineWhite");
  const periYellowTubeMat = getUnifiedRoadMat("lineYellow");
  const periBenchMat = getUnifiedAccentMat("papaGreen");
  const periDarkPoleMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0x1f252d),
    roughness: 0.78,
    metalness: 0.14,
  });
  const periLampHeadMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0xd4d0c6),
    emissive: clampAlbedoHex(0xf2d58a),
    emissiveIntensity: 0.15,
    roughness: 0.72,
    metalness: 0.05,
  });
  const periTopiaryFoliageMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.nature.foliage),
    roughness: 0.91,
    metalness: 0.0,
  });
  const periTrunkMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.nature.bark),
    roughness: 0.92,
    metalness: 0.0,
  });

  const instDummy = new THREE.Object3D();
  const buildBoxInstancedMesh = (name, mat, transforms, castShadow = true, receiveShadow = true) => {
    const mesh = new THREE.InstancedMesh(sharedUnitBox, mat, transforms.length);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i];
      instDummy.position.set(t.x, t.y, t.z);
      instDummy.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
      instDummy.scale.set(t.sx, t.sy, t.sz);
      instDummy.updateMatrix();
      mesh.setMatrixAt(i, instDummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  };

  // 5a) Nave principal: Peri San Antonio (Bloque de 2 niveles en celeste/gris azulado, x in [-0.90, 0.60], z in [14.85, 17.35])
  //     Incluye volumen central sobresaliente en gris oscuro/vinotinto ("Peri"), Farmacia integrada en planta baja
  //     y árboles topiarios podados en cubo al frente.
  const periAnchor = new THREE.Group();
  periAnchor.name = "periAnchor";
  periAnchor.userData.levels = 1; // kept for layout collider compatibility
  periAnchor.userData.visualLevels = 2;
  const mainW = 1.38; // west face x = -0.78 keeps Calle Damas east sidewalk free
  const mainD = 2.75; // main nave z in [14.85, 17.60]; south extension block below reaches Av. 11 (z = 18.10)
  const mainH = 0.80; // 2-level structural volume
  const mainX = -0.09;
  const mainZ = 16.225;

  const periPlinth = createContactPlinth(mainW + 0.06, mainD + 0.06, 0.036, {
    colorKey: "concrete",
    skirtMargin: 0.09,
  });
  periPlinth.position.set(mainX, sidewalkY, mainZ);
  periAnchor.add(periPlinth);

  const mainBody = new THREE.Mesh(sharedUnitBox, [
    periSkyWallMat, periSkyWallMat, periWhiteRoofMat, periSidewalkMat, periSkyWallMat, periSkyWallMat,
  ]);
  mainBody.scale.set(mainW, mainH, mainD);
  mainBody.position.set(mainX, sidewalkY + mainH * 0.5, mainZ);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  periAnchor.add(mainBody);

  // Mid-level slab band & upper-level horizontal cornice clearly articulating 2 levels
  const midLevelBand = new THREE.Mesh(sharedUnitBox, periSlateWallMat);
  midLevelBand.scale.set(mainW + 0.04, 0.045, mainD + 0.04);
  midLevelBand.position.set(mainX, sidewalkY + 0.40, mainZ);
  periAnchor.add(midLevelBand);

  const mainFascia = new THREE.Mesh(sharedUnitBox, periSlateWallMat);
  mainFascia.scale.set(mainW + 0.06, 0.085, mainD + 0.06);
  mainFascia.position.set(mainX, sidewalkY + mainH - 0.01, mainZ);
  mainFascia.castShadow = true;
  periAnchor.add(mainFascia);

  // Bright matte zinc roof deck cap so Peri does not read as a giant black slab from aerial view
  const mainRoofDeck = new THREE.Mesh(sharedUnitBox, periWhiteRoofMat);
  mainRoofDeck.scale.set(mainW - 0.04, 0.020, mainD - 0.04);
  mainRoofDeck.position.set(mainX, sidewalkY + mainH + 0.036, mainZ);
  mainRoofDeck.receiveShadow = true;
  periAnchor.add(mainRoofDeck);

  // Phase 3.7: south extension (absorbs Súper Baterías cap) up to the Av. 11 north sidewalk (z = 18.10).
  // Narrowed to x in [-0.78, 0.18] so the 0.22u Vía 207 / Av. 11 corner sidewalk stays continuous.
  const extW = 0.96;
  const extD = 0.50;
  const extX = -0.30;
  const extZ = 17.85;
  const extPlinth = createContactPlinth(extW + 0.04, extD + 0.04, 0.036, { colorKey: "concrete", skirtMargin: 0.05 });
  extPlinth.position.set(extX, sidewalkY, extZ);
  periAnchor.add(extPlinth);
  const extBody = new THREE.Mesh(sharedUnitBox, [
    periSkyWallMat, periSkyWallMat, periWhiteRoofMat, periSidewalkMat, periSkyWallMat, periSkyWallMat,
  ]);
  extBody.name = "periSouthExtension";
  extBody.scale.set(extW, mainH, extD);
  extBody.position.set(extX, sidewalkY + mainH * 0.5, extZ);
  extBody.castShadow = true;
  extBody.receiveShadow = true;
  periAnchor.add(extBody);
  const extBand = new THREE.Mesh(sharedUnitBox, periSlateWallMat);
  extBand.scale.set(extW + 0.04, 0.045, extD + 0.04);
  extBand.position.set(extX, sidewalkY + 0.40, extZ);
  periAnchor.add(extBand);
  const extFascia = new THREE.Mesh(sharedUnitBox, periSlateWallMat);
  extFascia.scale.set(extW + 0.06, 0.085, extD + 0.06);
  extFascia.position.set(extX, sidewalkY + mainH - 0.01, extZ);
  extFascia.castShadow = true;
  periAnchor.add(extFascia);
  const extRoofDeck = new THREE.Mesh(sharedUnitBox, periWhiteRoofMat);
  extRoofDeck.scale.set(extW - 0.04, 0.020, extD - 0.04);
  extRoofDeck.position.set(extX, sidewalkY + mainH + 0.036, extZ);
  extRoofDeck.receiveShadow = true;
  periAnchor.add(extRoofDeck);
  const extWindows = new THREE.Mesh(sharedUnitBox, periGlassMat);
  extWindows.scale.set(extW * 0.7, 0.14, 0.025);
  extWindows.position.set(extX, sidewalkY + 0.30, extZ + extD * 0.5 + 0.01);
  periAnchor.add(extWindows);

  // Upper 2nd-level ribbon windows along east face (flanking central volume)
  periAnchor.add(
    buildBoxInstancedMesh(
      "periUpperLevelWindows",
      periGlassMat,
      [
        { x: mainX + mainW * 0.5 + 0.012, y: sidewalkY + 0.59, z: 15.26, sx: 0.022, sy: 0.16, sz: 0.56 },
        { x: mainX + mainW * 0.5 + 0.012, y: sidewalkY + 0.59, z: 16.92, sx: 0.022, sy: 0.16, sz: 0.56 },
      ],
      false,
      false
    )
  );

  // Volumen central sobresaliente en gris oscuro y vinotinto (coronando el acceso principal del Peri)
  const centralTowerW = 0.20;
  const centralTowerH = mainH + 0.12;
  const centralTowerD = 0.88;
  const centralVolume = new THREE.Mesh(sharedUnitBox, periFasciaMat);
  centralVolume.name = "periCentralVolume";
  centralVolume.scale.set(centralTowerW, centralTowerH, centralTowerD);
  centralVolume.position.set(mainX + mainW * 0.5 + centralTowerW * 0.35, sidewalkY + centralTowerH * 0.5, mainZ);
  centralVolume.castShadow = true;
  centralVolume.receiveShadow = true;
  periAnchor.add(centralVolume);

  // Vinotinto architectural accent panel wrapping upper central volume
  const centralBurgundyBand = new THREE.Mesh(sharedUnitBox, periBurgundyMat);
  centralBurgundyBand.scale.set(0.05, 0.40, centralTowerD + 0.03);
  centralBurgundyBand.position.set(mainX + mainW * 0.5 + centralTowerW * 0.82, sidewalkY + 0.66, mainZ);
  periAnchor.add(centralBurgundyBand);

  // Main entrance glass sliding door + entry canopy facing east onto parking lot (at x = 0.60, z = 16.10)
  const periDoorFrame = new THREE.Mesh(sharedUnitBox, periSignFrameMat);
  periDoorFrame.scale.set(0.05, 0.30, 0.58);
  periDoorFrame.position.set(mainX + mainW * 0.5 + centralTowerW * 0.82, sidewalkY + 0.15, mainZ);
  periAnchor.add(periDoorFrame);

  const periDoorGlass = new THREE.Mesh(sharedUnitBox, periGlassMat);
  periDoorGlass.scale.set(0.06, 0.25, 0.46);
  periDoorGlass.position.set(mainX + mainW * 0.5 + centralTowerW * 0.86, sidewalkY + 0.135, mainZ);
  periAnchor.add(periDoorGlass);

  const periCanopy = new THREE.Mesh(sharedUnitBox, periCanopyMat);
  periCanopy.scale.set(0.24, 0.035, 0.78);
  periCanopy.position.set(mainX + mainW * 0.5 + 0.20, sidewalkY + 0.34, mainZ);
  periCanopy.castShadow = true;
  periAnchor.add(periCanopy);

  // Iconic red oval PERI sign framed in signFrame mounted on the protruding central volume
  const periOvalTex = createPeriOvalSignTexture();
  const periOvalMat = getUnifiedAccentMat("periRed", { map: periOvalTex || null });
  const periOvalBacking = new THREE.Mesh(sharedUnitBox, periSignFrameMat);
  periOvalBacking.scale.set(0.03, 0.26, 0.76);
  periOvalBacking.position.set(mainX + mainW * 0.5 + centralTowerW * 0.90, sidewalkY + 0.66, mainZ);
  periAnchor.add(periOvalBacking);

  const periOvalSign = new THREE.Mesh(sharedUnitBox, periOvalMat);
  periOvalSign.scale.set(0.03, 0.22, 0.72);
  periOvalSign.position.set(mainX + mainW * 0.5 + centralTowerW * 0.96, sidewalkY + 0.66, mainZ);
  periAnchor.add(periOvalSign);

  // Farmacia integrada en la línea de locales de planta baja (sector sur de la nave principal, z = 16.92)
  const farmaciaGroup = new THREE.Group();
  farmaciaGroup.name = "periFarmaciaStorefront";
  const pharmX = mainX + mainW * 0.5;
  const pharmZ = 16.92;
  // Clean white/cream storefront cladding frame with green & sky-blue clinical trim
  const pharmWall = new THREE.Mesh(sharedUnitBox, periWallMat);
  pharmWall.scale.set(0.055, 0.38, 0.70);
  pharmWall.position.set(pharmX + 0.015, sidewalkY + 0.19, pharmZ);
  farmaciaGroup.add(pharmWall);
  const pharmGreenTrim = new THREE.Mesh(sharedUnitBox, periFarmaciaGreenMat);
  pharmGreenTrim.scale.set(0.065, 0.038, 0.72);
  pharmGreenTrim.position.set(pharmX + 0.020, sidewalkY + 0.37, pharmZ);
  farmaciaGroup.add(pharmGreenTrim);
  const pharmSkyBand = new THREE.Mesh(sharedUnitBox, periFarmaciaSkyMat);
  pharmSkyBand.scale.set(0.062, 0.022, 0.72);
  pharmSkyBand.position.set(pharmX + 0.020, sidewalkY + 0.04, pharmZ);
  farmaciaGroup.add(pharmSkyBand);
  // Wide clean display windows
  const pharmGlass = new THREE.Mesh(sharedUnitBox, periGlassMat);
  pharmGlass.scale.set(0.04, 0.22, 0.54);
  pharmGlass.position.set(pharmX + 0.032, sidewalkY + 0.165, pharmZ);
  farmaciaGroup.add(pharmGlass);
  // Crisp procedural "FARMACIA" sign + cross icon
  const farmaciaTex = createFarmaciaSignTexture();
  const farmaciaSign = new THREE.Mesh(
    sharedUnitBox,
    getUnifiedAccentMat(clampAlbedoHex(0x2f855a), { map: farmaciaTex || null })
  );
  farmaciaSign.scale.set(0.032, 0.13, 0.62);
  farmaciaSign.position.set(pharmX + 0.042, sidewalkY + 0.33, pharmZ);
  farmaciaGroup.add(farmaciaSign);
  // 3D green pharmacy cross emblem projecting subtly from the corner
  const crossV = new THREE.Mesh(sharedUnitBox, periFarmaciaGreenMat);
  crossV.scale.set(0.025, 0.11, 0.032);
  crossV.position.set(pharmX + 0.065, sidewalkY + 0.33, pharmZ - 0.35);
  farmaciaGroup.add(crossV);
  const crossH = new THREE.Mesh(sharedUnitBox, periFarmaciaGreenMat);
  crossH.scale.set(0.025, 0.032, 0.11);
  crossH.position.set(pharmX + 0.065, sidewalkY + 0.33, pharmZ - 0.35);
  farmaciaGroup.add(crossH);
  periAnchor.add(farmaciaGroup);

  // Phase 3: topiary planters removed — front apron kept clean and walkable
  periGroup.add(periAnchor);

  // 5b) Ala lateral norte y locales (STRICTLY 1 LEVEL: levels = 1, x in [0.60, 2.70], z in [14.30, 14.94])
  //     Corredor techado con columnas verdes + Pops | Papa John's | Acuario | Fanáticos Sport Bar (extremo norte)
  const wingGroup = new THREE.Group();
  wingGroup.name = "sanAntonioNorthWing";
  wingGroup.userData.levels = 1;
  const wingW = 2.10;
  const wingD = 0.64;
  const wingH = 0.44;
  const wingX = 1.65;
  const wingZ = 14.62;

  const wingPlinth = createContactPlinth(wingW + 0.04, wingD + 0.04, 0.032, {
    colorKey: "concrete",
    skirtMargin: 0.08,
  });
  wingPlinth.position.set(wingX, sidewalkY, wingZ);
  wingGroup.add(wingPlinth);

  const wingBody = new THREE.Mesh(sharedUnitBox, [
    periWallMat, periWallMat, periWhiteRoofMat, periSidewalkMat, periWallMat, periWallMat,
  ]);
  wingBody.scale.set(wingW, wingH, wingD);
  wingBody.position.set(wingX, sidewalkY + wingH * 0.5, wingZ);
  wingBody.castShadow = true;
  wingBody.receiveShadow = true;
  wingGroup.add(wingBody);

  // Wing roofline light zinc deck cap + perimeter slate fascia
  const wingFascia = new THREE.Mesh(sharedUnitBox, periSlateWallMat);
  wingFascia.scale.set(wingW + 0.04, 0.07, wingD + 0.04);
  wingFascia.position.set(wingX, sidewalkY + wingH - 0.01, wingZ);
  wingGroup.add(wingFascia);
  const wingRoofCap = new THREE.Mesh(sharedUnitBox, periWhiteRoofMat);
  wingRoofCap.scale.set(wingW - 0.04, 0.018, wingD - 0.04);
  wingRoofCap.position.set(wingX, sidewalkY + wingH + 0.03, wingZ);
  wingRoofCap.receiveShadow = true;
  wingGroup.add(wingRoofCap);

  // Full covered corridor roof slab + green instanced columns framing the L-wing walkway
  const corridorZ = wingZ + wingD * 0.5 + 0.17;
  const corridorCanopyRoof = new THREE.Mesh(sharedUnitBox, periFasciaMat);
  corridorCanopyRoof.scale.set(wingW + 0.06, 0.042, 0.22);
  corridorCanopyRoof.position.set(wingX, sidewalkY + 0.37, wingZ + wingD * 0.5 + 0.10);
  corridorCanopyRoof.castShadow = true;
  corridorCanopyRoof.receiveShadow = true;
  wingGroup.add(corridorCanopyRoof);

  const corridorColXs = [0.65, 1.24, 1.84, 2.38, 2.66];
  wingGroup.add(
    buildBoxInstancedMesh(
      "sanAntonioCorridorColumns",
      periGreenColMat,
      corridorColXs.map((cx) => ({
        x: cx,
        y: sidewalkY + 0.185,
        z: corridorZ,
        sx: 0.046,
        sy: 0.35,
        sz: 0.046,
      }))
    )
  );
  wingGroup.add(
    buildBoxInstancedMesh(
      "sanAntonioCorridorColBases",
      periCurbMat,
      corridorColXs.map((cx) => ({
        x: cx,
        y: sidewalkY + 0.022,
        z: corridorZ,
        sx: 0.072,
        sy: 0.044,
        sz: 0.072,
      })),
      false,
      true
    )
  );

  // Dark & gold facade overlay for Fanáticos Sport Bar at the eastern/northern end of the north wing (x in [2.36, 2.70])
  const fanaticosFacade = new THREE.Mesh(sharedUnitBox, periDarkGoldBgMat);
  fanaticosFacade.name = "fanaticosSportBarFacade";
  fanaticosFacade.scale.set(0.36, wingH - 0.04, 0.03);
  fanaticosFacade.position.set(2.52, sidewalkY + (wingH - 0.04) * 0.5, wingZ + wingD * 0.5 + 0.008);
  wingGroup.add(fanaticosFacade);
  const fanaticosGoldTrim = new THREE.Mesh(sharedUnitBox, periGoldAccentMat);
  fanaticosGoldTrim.scale.set(0.36, 0.026, 0.038);
  fanaticosGoldTrim.position.set(2.52, sidewalkY + 0.27, wingZ + wingD * 0.5 + 0.015);
  wingGroup.add(fanaticosGoldTrim);

  const wingTenants = [
    { id: "pops", title: "POPS", sub: "HELADERÍA", x: 0.94, w: 0.54, bg: hexToCss(0xb85f83), fg: hexToCss(0xded8ce), border: hexToCss(0xd4ad42), accentKey: "popsPink", awningKey: "awningOrange" },
    { id: "papa_johns", title: "PAPA JOHN'S", sub: "PIZZA", x: 1.54, w: 0.54, bg: hexToCss(0x357e4e), fg: hexToCss(0xded8ce), border: hexToCss(0xb53c38), accentKey: "papaGreen", awningKey: "periRed" },
    { id: "acuario", title: "ACUARIO", sub: "MASCOTAS", x: 2.10, w: 0.44, bg: hexToCss(0x357da6), fg: hexToCss(0xded8ce), border: hexToCss(0xded8ce), accentKey: "acuarioBlue", awningKey: "acuarioBlue" },
    { id: "fanaticos", title: "FANÁTICOS", sub: "SPORT BAR", x: 2.52, w: 0.34, bg: hexToCss(0x1f252d), fg: hexToCss(0xd4ad42), border: hexToCss(0xd4ad42), accentKey: "signFrame", awningKey: "sodaYellow" },
  ];
  wingGroup.add(
    buildBoxInstancedMesh(
      "sanAntonioTenantSignFrames",
      periSignFrameMat,
      wingTenants.map((t) => ({
        x: t.x,
        y: sidewalkY + 0.36,
        z: wingZ + wingD * 0.5 + 0.016,
        sx: t.w + 0.02,
        sy: 0.155,
        sz: 0.022,
      })),
      false,
      false
    )
  );
  for (const tenant of wingTenants) {
    const tSignTex = createSignTexture(tenant.title, tenant.sub, tenant.bg, tenant.fg, tenant.border);
    const tSign = new THREE.Mesh(
      sharedUnitBox,
      getUnifiedAccentMat(tenant.accentKey, { map: tSignTex || null })
    );
    tSign.scale.set(tenant.w, 0.135, 0.024);
    tSign.position.set(tenant.x, sidewalkY + 0.36, wingZ + wingD * 0.5 + 0.028);
    wingGroup.add(tSign);

    const tAwning = new THREE.Mesh(sharedUnitBox, getUnifiedAccentMat(tenant.awningKey));
    tAwning.scale.set(tenant.w, 0.028, 0.13);
    tAwning.position.set(tenant.x, sidewalkY + 0.27, wingZ + wingD * 0.5 + 0.065);
    tAwning.rotation.x = 0.20;
    tAwning.castShadow = true;
    wingGroup.add(tAwning);

    const tWindow = new THREE.Mesh(sharedUnitBox, periGlassMat);
    tWindow.scale.set(tenant.w * 0.78, 0.21, 0.025);
    tWindow.position.set(tenant.x, sidewalkY + 0.125, wingZ + wingD * 0.5 + 0.012);
    wingGroup.add(tWindow);
  }

  // Open parking bay — green island removed to maximize player navigation & breathing room
  const northGreenIsland = new THREE.Group();
  northGreenIsland.name = "sanAntonioFrontGreenIsland";
  wingGroup.add(northGreenIsland);
  periGroup.add(wingGroup);

  // 5c) Phase 3.6: Kiosk booth next to totem removed so Peri parking stays completely clean
  //     (empty group preserved for scene hierarchy / test compatibility)
  const kioskGroup = new THREE.Group();
  kioskGroup.name = "sanAntonioKiosk";
  kioskGroup.userData.levels = 1;
  periGroup.add(kioskGroup);

  // 5d) Explanada de parqueo: asfalto gris limpio (estrictamente detrás de la acera oeste de Vía 207),
  //     baranda perimetral rojo óxido continua apoyada sobre el borde de la acera, tótem y parada La Peri
  const lotShape = new THREE.Shape();
  lotShape.moveTo(0.62, -14.94);
  lotShape.lineTo(3.20, -14.94);
  lotShape.lineTo(0.62, -17.62);
  lotShape.closePath();
  const lotAsphaltGeo = new THREE.ShapeGeometry(lotShape);
  lotAsphaltGeo.rotateX(-Math.PI * 0.5);
  const lotAsphaltMesh = new THREE.Mesh(lotAsphaltGeo, periLotAsphaltMat);
  lotAsphaltMesh.name = "periParkingAsphalt";
  lotAsphaltMesh.position.y = sidewalkY + 0.003;
  lotAsphaltMesh.receiveShadow = true;
  periGroup.add(lotAsphaltMesh);

  periGroup.add(
    buildBoxInstancedMesh(
      "periLotSidewalks",
      periSidewalkMat,
      [
        { x: 0.72, y: sidewalkY + 0.008, z: 16.12, sx: 0.24, sy: 0.016, sz: 2.54 }, // Peri east apron (stops cleanly inside lot, never enters Vía 207)
        { x: 1.66, y: sidewalkY + 0.008, z: 15.07, sx: 2.14, sy: 0.016, sz: 0.24 }, // L-wing corridor walkway
      ],
      false,
      true
    )
  );
  // Phase 3: parking is a clean open surface — only the east apron curb remains
  // (no wheel stops, bay stripes, zebra crossing, security booth, light poles or moto corral)
  periGroup.add(
    buildBoxInstancedMesh(
      "periLotCurbsAndStops",
      periCurbMat,
      [
        { x: 0.85, y: sidewalkY + 0.012, z: 16.12, sx: 0.032, sy: 0.024, sz: 2.54 },
        { x: 1.66, y: sidewalkY + 0.012, z: 15.20, sx: 2.14, sy: 0.024, sz: 0.032 },
      ],
      true,
      true
    )
  );

  // Baranda perimetral metálica rojo óxido/terracota ESBELTA continua y apoyada sobre el borde de la acera oeste de Vía 207
  const fenceGroup = new THREE.Group();
  fenceGroup.name = "periTerracottaFence";
  const fencePostTransforms = [];
  const periFenceRailT = [];
  const periFenceBaseT = [];
  const buildTerracottaFenceSegment = (cx, cz, len, rotY) => {
    const sR = Math.sin(rotY);
    const cR = Math.cos(rotY);
    const postCount = Math.max(2, Math.round(len / 0.24));
    periFenceBaseT.push({ x: cx, y: sidewalkY + 0.012, z: cz, ry: rotY, sx: 0.042, sy: 0.024, sz: len });
    for (let i = 0; i <= postCount; i++) {
      const lz = (i / postCount - 0.5) * len;
      fencePostTransforms.push({
        x: cx + lz * sR,
        y: sidewalkY + 0.095,
        z: cz + lz * cR,
        ry: rotY,
        sx: 0.016,
        sy: 0.17,
        sz: 0.016,
      });
    }
    for (const ry of [0.175, 0.105]) {
      periFenceRailT.push({ x: cx, y: sidewalkY + ry, z: cz, ry: rotY, sx: 0.011, sy: 0.011, sz: len });
    }
  };
  buildTerracottaFenceSegment(3.309, 14.84, 0.887, -0.765);
  buildTerracottaFenceSegment(1.053, 17.19, 1.026, -0.765);
  fenceGroup.add(buildBoxInstancedMesh("periTerracottaFenceCurb", periCurbMat, periFenceBaseT, false, true));
  fenceGroup.add(buildBoxInstancedMesh("periTerracottaFencePosts", terracottaRailMat, fencePostTransforms, true, false));
  fenceGroup.add(buildBoxInstancedMesh("periTerracottaFenceRails", terracottaRailMat, periFenceRailT, true, false));
  periGroup.add(fenceGroup);

  // Tótem publicitario vertical alto (reubicado dentro del parqueo detrás de la acera oeste de Vía 207)
  const totemGroup = new THREE.Group();
  totemGroup.name = "periTotem";
  totemGroup.position.set(2.90, sidewalkY, 15.02);
  const totemBase = new THREE.Mesh(sharedUnitBox, periCurbMat);
  totemBase.scale.set(0.22, 0.14, 0.22);
  totemBase.position.y = 0.07;
  totemBase.castShadow = true;
  totemGroup.add(totemBase);
  const totemPylon = new THREE.Mesh(sharedUnitBox, periSignFrameMat);
  totemPylon.scale.set(0.14, 0.96, 0.14);
  totemPylon.position.y = 0.58;
  totemPylon.castShadow = true;
  totemGroup.add(totemPylon);
  // Top main box: PERI
  const totemSign = new THREE.Mesh(sharedUnitBox, periOvalMat);
  totemSign.scale.set(0.30, 0.20, 0.16);
  totemSign.position.y = 0.96;
  totemSign.rotation.y = -0.76;
  totemSign.castShadow = true;
  totemGroup.add(totemSign);
  // Stacked lower tenant boxes on the tall totem (including FARMACIA)
  const totemFarmaciaMat = getUnifiedAccentMat(clampAlbedoHex(0x2f855a), { map: farmaciaTex || null });
  const totemPapaMat = getUnifiedAccentMat("papaGreen", {
    map: createSignTexture("PAPA JOHN'S", "", hexToCss(0x357e4e), hexToCss(0xded8ce), hexToCss(0xb53c38)),
  });
  const totemFanaticosMat = getUnifiedAccentMat("signFrame", {
    map: createSignTexture("FANÁTICOS", "SPORT BAR", hexToCss(0x1f252d), hexToCss(0xd4ad42), hexToCss(0xd4ad42)),
  });
  const totemModules = [
    { y: 0.72, mat: totemFarmaciaMat },
    { y: 0.54, mat: totemPapaMat },
    { y: 0.36, mat: totemFanaticosMat },
  ];
  for (const mod of totemModules) {
    const box = new THREE.Mesh(sharedUnitBox, mod.mat);
    box.scale.set(0.25, 0.13, 0.15);
    box.position.y = mod.y;
    box.rotation.y = -0.76;
    totemGroup.add(box);
  }
  periGroup.add(totemGroup);

  // Bus stop shelter cleanly centered on the outer sidewalk edge facing Ruta 207 for "La Peri"
  const laPeriBusStop = new THREE.Group();
  laPeriBusStop.name = "laPeriBusStop";
  const busStopZ = 15.95;
  const busStopX = getRuta207SectorCenterX(busStopZ) - (RUTA_207_HALF_WIDTH + 0.265) * Math.hypot(1, 0.96);
  const r207SlopeBus = getRuta207SectorCenterX(busStopZ + 0.5) - getRuta207SectorCenterX(busStopZ - 0.5);
  laPeriBusStop.position.set(busStopX, sidewalkY, busStopZ);
  laPeriBusStop.rotation.y = Math.atan2(r207SlopeBus, 1.0) + Math.PI * 0.5;
  const lpDarkFrameMat = getUnifiedAccentMat("signFrame");
  const lpBack = new THREE.Mesh(sharedUnitBox, periSidewalkMat);
  lpBack.scale.set(0.46, 0.25, 0.032);
  lpBack.position.set(0, 0.125, -0.08);
  lpBack.castShadow = true;
  laPeriBusStop.add(lpBack);
  const lpRoof = new THREE.Mesh(sharedUnitBox, terracottaFenceMat);
  lpRoof.scale.set(0.54, 0.032, 0.24);
  lpRoof.position.set(0, 0.26, -0.01);
  lpRoof.castShadow = true;
  laPeriBusStop.add(lpRoof);
  for (const sx of [-0.22, 0.22]) {
    const post = new THREE.Mesh(sharedUnitBox, lpDarkFrameMat);
    post.scale.set(0.026, 0.25, 0.026);
    post.position.set(sx, 0.125, 0.07);
    laPeriBusStop.add(post);
    const collar = new THREE.Mesh(sharedUnitBox, lpDarkFrameMat);
    collar.scale.set(0.044, 0.022, 0.044);
    collar.position.set(sx, 0.011, 0.07);
    laPeriBusStop.add(collar);
  }
  const lpBench = new THREE.Mesh(sharedUnitBox, periBenchMat);
  lpBench.scale.set(0.36, 0.04, 0.085);
  lpBench.position.set(0, 0.068, -0.02);
  laPeriBusStop.add(lpBench);
  const lpSignGroup = new THREE.Group();
  lpSignGroup.name = "laPeriBusStopSign";
  lpSignGroup.position.set(0, 0.31, 0.09);
  const lpSignBack = new THREE.Mesh(sharedUnitBox, lpDarkFrameMat);
  lpSignBack.scale.set(0.36, 0.09, 0.02);
  lpSignGroup.add(lpSignBack);
  const lpSignTex = createSignTexture("PARADA LA PERI", "RUTA 207", hexToCss(0x20262e), hexToCss(0xded8ce), hexToCss(0xd6ae38));
  const lpSignFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.348, 0.080),
    new THREE.MeshStandardMaterial({
      map: lpSignTex || null,
      color: clampAlbedoHex(lpSignTex ? 0xffffff : 0x20262e),
      roughness: 0.55,
      metalness: 0.08,
    })
  );
  lpSignFace.position.set(0, 0, 0.011);
  lpSignGroup.add(lpSignFace);
  laPeriBusStop.add(lpSignGroup);
  periGroup.add(laPeriBusStop);

  // Phase 3: superBateriasSouthCap removed — absorbed by the extended Peri nave (south edge z = 18.10)
  // Native vectorSidewalks + terrainLoader shader provide the single continuous grid-textured sidewalk around Peri.
  root.add(periGroup);

  // 5e) Iglesia Evangélica "Impact Global" at (-2.55, 16.10) + Calle Damas + 4 compact southern houses
  //     Reconstrucción arquitectónica: paneles modulares gris carbón/azul pizarra muy oscuro,
  //     logo rojo coral + "IMPACT" gris claro, ventanales con marcos claros, jardineras bajas,
  //     anexo izq. 1 nivel ("Héroes de la Fe"), anexo der. 2 niveles ventanales corridos,
  //     parqueo asfalto con "10 KPH", portón metálico con alero teja terracota,
  //     tapia escalonada azul pizarra oscuro + verja vertical instanciada + cuneta de drenaje
  const frontHousesGroup = new THREE.Group();
  frontHousesGroup.name = "periSurroundingNeighborhood";

  const impactGlobal = new THREE.Group();
  impactGlobal.name = "impactGlobalChurch";
  impactGlobal.userData.levels = 1;
  impactGlobal.position.set(-2.55, sidewalkY, 16.10);
  impactGlobal.rotation.y = -0.017; // parallel to Calle Damas

  const igW = 1.20;
  const igShiftX = -0.35; // building center in group frame: x in [-0.95, 0.25]
  const igEastX = 0.76; // east lot boundary: stays west of the Calle Damas west sidewalk (world x ~ -1.79)
  const igH = 0.64;
  const igD = 3.445; // z in [-1.325, +2.12] -> south wall at world z ~ 18.23 (Av. 11 north sidewalk)
  const impactPanelTex = createImpactModularPanelTexture();
  const igPanelMat = new THREE.MeshStandardMaterial({
    color: impactPanelTex ? 0xffffff : clampAlbedoHex(0x252d38),
    map: impactPanelTex || null,
    roughness: 0.89,
    metalness: 0.04,
  });
  const igLightFrameMat = getUnifiedWallMat("cream");
  const igLightConcreteMat = getUnifiedRoadMat("sidewalk");
  const igRoofMat = getUnifiedRoofMat("graphite");
  const igHvacMat = getUnifiedRoofMat("zinc");
  const igSlateWallMat = getUnifiedAccentMat("impactNavy");
  const igTerracottaAwningTex = createRibbedTerracottaRoofTexture();
  const igTerracottaAwningMat = new THREE.MeshStandardMaterial({
    color: igTerracottaAwningTex ? clampAlbedoHex(0xd8cbc0) : clampAlbedoHex(WORLD_PALETTE.roofs.terracotta),
    map: igTerracottaAwningTex || null,
    roughness: 0.92,
    metalness: 0.0,
  });

  const igBldg = new THREE.Group();
  igBldg.name = "impactGlobalBuilding";
  igBldg.position.x = igShiftX;
  impactGlobal.add(igBldg);

  // Contact plinth tightly calibrated to Impact Global's footprint (never spills onto Av. 11 sidewalk)
  const igPlinth = createContactPlinth(igW + 0.02, igD + 0.02, 0.036, {
    colorKey: "concrete",
    skirtMargin: 0.015,
  });
  igPlinth.position.z = 0.4975;
  igBldg.add(igPlinth);

  // Main horizontal modular-panel nave (center bay, z in [-0.66, +0.68])
  const igMainD = 2.02; // z in [-0.66, +1.36]
  const igBody = new THREE.Mesh(sharedUnitBox, igPanelMat);
  igBody.name = "impactGlobalMainNave";
  igBody.scale.set(igW, igH, igMainD);
  igBody.position.set(0, igH * 0.5, 0.35);
  igBody.castShadow = true;
  igBody.receiveShadow = true;
  igBldg.add(igBody);

  const igRoof = new THREE.Mesh(sharedUnitBox, igRoofMat);
  igRoof.scale.set(igW + 0.04, 0.042, igMainD + 0.04);
  igRoof.position.set(0, igH + 0.015, 0.35);
  igRoof.castShadow = true;
  igRoof.receiveShadow = true;
  igBldg.add(igRoof);

  // Anexo izquierdo (facing east facade -> south wing, +Z): expanded southward into orange-marked space
  const igLeftH = 0.44;
  const igLeftD = 0.76; // z in [1.36, 2.12]
  const igLeftZ = 1.74;
  const igLeftWing = new THREE.Mesh(sharedUnitBox, igPanelMat);
  igLeftWing.name = "impactGlobalLeftAnnex";
  igLeftWing.scale.set(igW * 0.94, igLeftH, igLeftD);
  igLeftWing.position.set(-0.04, igLeftH * 0.5, igLeftZ);
  igLeftWing.castShadow = true;
  igLeftWing.receiveShadow = true;
  igBldg.add(igLeftWing);

  const igLeftGlassFrame = new THREE.Mesh(sharedUnitBox, igLightFrameMat);
  igLeftGlassFrame.scale.set(0.036, 0.22, 0.48);
  igLeftGlassFrame.position.set(igW * 0.47 - 0.03, 0.15, igLeftZ);
  igBldg.add(igLeftGlassFrame);
  const igLeftGlass = new THREE.Mesh(sharedUnitBox, periGlassMat);
  igLeftGlass.scale.set(0.042, 0.18, 0.42);
  igLeftGlass.position.set(igW * 0.47 - 0.025, 0.15, igLeftZ);
  igBldg.add(igLeftGlass);

  const heroesSignTex = createSignTexture("HÉROES DE LA FE", "MINISTERIO INFANTIL", hexToCss(0x252d38), hexToCss(0xd4d2cc), hexToCss(0xd64b43));
  const heroesSign = new THREE.Mesh(
    sharedUnitBox,
    getUnifiedAccentMat("impactNavy", { map: heroesSignTex || null })
  );
  heroesSign.name = "impactHeroesDeLaFeSign";
  heroesSign.scale.set(0.03, 0.10, 0.50);
  heroesSign.position.set(igW * 0.47 - 0.02, 0.33, igLeftZ);
  igBldg.add(heroesSign);

  // Anexo derecho (facing east facade -> north wing, -Z in [-1.325, -0.66]): módulo contiguo 2 niveles con ventanales corridos
  const igRightH = 0.74;
  const igRightD = 0.66;
  const igRightZ = -0.99;
  const igRightWing = new THREE.Mesh(sharedUnitBox, igPanelMat);
  igRightWing.name = "impactGlobalRightAnnex";
  igRightWing.scale.set(igW * 0.96, igRightH, igRightD);
  igRightWing.position.set(-0.02, igRightH * 0.5, igRightZ);
  igRightWing.castShadow = true;
  igRightWing.receiveShadow = true;
  igBldg.add(igRightWing);

  // Ventanales corridos en 2 niveles del anexo derecho (marcos claros + vidrio)
  igBldg.add(
    buildBoxInstancedMesh(
      "impactRightAnnexFrames",
      igLightFrameMat,
      [
        { x: igW * 0.48 - 0.01, y: 0.21, z: igRightZ, sx: 0.036, sy: 0.18, sz: 0.54 },
        { x: igW * 0.48 - 0.01, y: 0.52, z: igRightZ, sx: 0.036, sy: 0.18, sz: 0.54 },
      ],
      false,
      false
    )
  );
  igBldg.add(
    buildBoxInstancedMesh(
      "impactRightAnnexGlass",
      periGlassMat,
      [
        { x: igW * 0.48 - 0.004, y: 0.21, z: igRightZ, sx: 0.042, sy: 0.14, sz: 0.48 },
        { x: igW * 0.48 - 0.004, y: 0.52, z: igRightZ, sx: 0.042, sy: 0.14, sz: 0.48 },
      ],
      false,
      false
    )
  );

  // Discrete rooftop HVAC units (2 instanced draw calls)
  const hvacSpecs = [
    { x: -0.45, z: -0.35, sx: 0.34, sy: 0.095, sz: 0.26 },
    { x: 0.24, z: 0.34, sx: 0.36, sy: 0.095, sz: 0.28 },
    { x: -0.36, z: 0.38, sx: 0.26, sy: 0.08, sz: 0.22 },
  ];
  igBldg.add(
    buildBoxInstancedMesh(
      "impactGlobalHvacUnits",
      igHvacMat,
      hvacSpecs.map((u) => ({
        x: u.x,
        y: igH + 0.038 + u.sy * 0.5,
        z: u.z,
        sx: u.sx,
        sy: u.sy,
        sz: u.sz,
      }))
    )
  );
  igBldg.add(
    buildBoxInstancedMesh(
      "impactGlobalHvacGrilles",
      igRoofMat,
      hvacSpecs.map((u) => ({
        x: u.x,
        y: igH + 0.038 + u.sy + 0.008,
        z: u.z,
        sx: u.sx * 0.76,
        sy: 0.016,
        sz: u.sz * 0.76,
      })),
      false,
      true
    )
  );

  // Fachada principal: ventanales con marcos claros, entrada de vidrio y rótulo coral + "IMPACT" gris claro
  const igLobbyFrame = new THREE.Mesh(sharedUnitBox, igLightFrameMat);
  igLobbyFrame.scale.set(0.06, 0.34, 0.72);
  igLobbyFrame.position.set(igW * 0.5 + 0.015, 0.17, 0.01);
  igBldg.add(igLobbyFrame);

  const igDoor = new THREE.Mesh(sharedUnitBox, periGlassMat);
  igDoor.scale.set(0.05, 0.29, 0.62);
  igDoor.position.set(igW * 0.5 + 0.025, 0.145, 0.01);
  igBldg.add(igDoor);

  // Flanking tall windows with light frames on main nave facade
  igBldg.add(
    buildBoxInstancedMesh(
      "impactMainFacadeWindowFrames",
      igLightFrameMat,
      [
        { x: igW * 0.5 + 0.012, y: 0.26, z: -0.49, sx: 0.032, sy: 0.30, sz: 0.22 },
        { x: igW * 0.5 + 0.012, y: 0.26, z: 0.51, sx: 0.032, sy: 0.30, sz: 0.22 },
      ],
      false,
      false
    )
  );
  igBldg.add(
    buildBoxInstancedMesh(
      "impactMainFacadeGlass",
      periGlassMat,
      [
        { x: igW * 0.5 + 0.018, y: 0.26, z: -0.49, sx: 0.034, sy: 0.25, sz: 0.17 },
        { x: igW * 0.5 + 0.018, y: 0.26, z: 0.51, sx: 0.034, sy: 0.25, sz: 0.17 },
      ],
      false,
      false
    )
  );

  // Logo estilizado rojo coral + rótulo "IMPACT" gris claro sobre entrada principal
  const igLogoTex = createImpactLogoSignTexture();
  const igSign = new THREE.Mesh(
    sharedUnitBox,
    getUnifiedAccentMat("signFrame", { map: igLogoTex || null })
  );
  igSign.name = "impactGlobalLogoSign";
  igSign.scale.set(0.035, 0.18, 0.86);
  igSign.position.set(igW * 0.5 + 0.032, 0.50, 0.01);
  igBldg.add(igSign);

  // Parqueo interior: superficie de asfalto limpia y 100% transitable
  // (sin "10 KPH", rayas, jardineras ni mobiliario) entre la fachada este y el muro de Calle Damas
  const igLotAsphalt = new THREE.Mesh(sharedUnitBox, periLotAsphaltMat);
  igLotAsphalt.name = "impactGlobalParkingLot";
  const igLotW = igEastX - (igShiftX + igW * 0.5) - 0.02;
  igLotAsphalt.scale.set(igLotW, 0.012, 3.38);
  igLotAsphalt.position.set(igShiftX + igW * 0.5 + 0.01 + igLotW * 0.5, 0.005, 0.40);
  igLotAsphalt.receiveShadow = true;
  impactGlobal.add(igLotAsphalt);

  // Portón metálico oscuro en el acceso vehicular coronado por alero inclinado de teja terracota
  // (hojas abiertas hacia adentro para dejar libre el acceso y el trigger impact_global)
  const igGateGroup = new THREE.Group();
  igGateGroup.name = "impactGlobalVehicularGate";
  igGateGroup.position.set(igEastX - 0.04, 0, 0.12);
  for (const gz of [-0.26, 0.26]) {
    const pier = new THREE.Mesh(sharedUnitBox, igSlateWallMat);
    pier.scale.set(0.065, 0.34, 0.065);
    pier.position.set(0, 0.17, gz);
    pier.castShadow = true;
    igGateGroup.add(pier);
    // Open dark metal gate leaf tucked inward parallel to driveway
    const leaf = new THREE.Mesh(sharedUnitBox, periDarkPoleMat);
    leaf.scale.set(0.18, 0.24, 0.022);
    leaf.position.set(-0.10, 0.13, gz + (gz < 0 ? 0.03 : -0.03));
    igGateGroup.add(leaf);
  }
  const gateBeam = new THREE.Mesh(sharedUnitBox, periDarkPoleMat);
  gateBeam.scale.set(0.06, 0.04, 0.60);
  gateBeam.position.set(0, 0.34, 0);
  igGateGroup.add(gateBeam);
  // Alero inclinado de teja terracota coronando el portón
  const gateAwning = new THREE.Mesh(sharedUnitBox, igTerracottaAwningMat);
  gateAwning.name = "impactGlobalGateTerracottaAwning";
  gateAwning.scale.set(0.16, 0.035, 0.68);
  gateAwning.position.set(-0.03, 0.38, 0);
  gateAwning.rotation.z = -0.26;
  gateAwning.castShadow = true;
  igGateGroup.add(gateAwning);
  impactGlobal.add(igGateGroup);

  // Perímetro lateral en pendiente: tapia baja de concreto azul pizarra oscuro escalonada +
  // verja metálica vertical instanciada (dejando ver techo y nave) + cuneta de drenaje
  const igPerimeterGroup = new THREE.Group();
  igPerimeterGroup.name = "impactGlobalSlopedPerimeter";
  const stepWallTransforms = [];
  const fenceBarVertTransforms = [];
  const fenceRailTransforms = [];
  const gutterTransforms = [];

  // North side street edge (along local z = -1.38, stepping gently with street slope)
  const northSteps = 4;
  const igWallSegW = 0.44;
  const igWallX0 = -0.7363;
  const igWallDX = 0.4275;
  for (let s = 0; s < northSteps; s++) {
    const t = s / (northSteps - 1);
    const sx = igWallX0 + s * igWallDX;
    const stepH = 0.11 + (1 - t) * 0.06; // stepped wall following street incline
    const segW = igWallSegW;
    stepWallTransforms.push({ x: sx, y: stepH * 0.5, z: -1.39, sx: segW, sy: stepH, sz: 0.055 });
    fenceRailTransforms.push({ x: sx, y: stepH + 0.14, z: -1.39, sx: segW, sy: 0.016, sz: 0.022 });
    fenceRailTransforms.push({ x: sx, y: stepH + 0.03, z: -1.39, sx: segW, sy: 0.014, sz: 0.020 });
    for (let b = -3; b <= 3; b++) {
      fenceBarVertTransforms.push({
        x: sx + b * 0.068,
        y: stepH + 0.085,
        z: -1.39,
        sx: 0.012,
        sy: 0.13,
        sz: 0.012,
      });
    }
    gutterTransforms.push({ x: sx, y: 0.008, z: -1.46, sx: segW, sy: 0.016, sz: 0.075 });
  }
  // South edge closing the lot at Av. 11 (local z = +2.10 -> world z ~ 18.22, north of the Av. 11 sidewalk)
  for (let s = 0; s < northSteps; s++) {
    const sx = igWallX0 + s * igWallDX;
    const stepH = 0.12;
    stepWallTransforms.push({ x: sx, y: stepH * 0.5, z: 2.10, sx: igWallSegW, sy: stepH, sz: 0.055 });
    fenceRailTransforms.push({ x: sx, y: stepH + 0.14, z: 2.10, sx: igWallSegW, sy: 0.016, sz: 0.022 });
    fenceRailTransforms.push({ x: sx, y: stepH + 0.03, z: 2.10, sx: igWallSegW, sy: 0.014, sz: 0.020 });
    for (let b = -3; b <= 3; b++) {
      fenceBarVertTransforms.push({ x: sx + b * 0.068, y: stepH + 0.085, z: 2.10, sx: 0.012, sy: 0.13, sz: 0.012 });
    }
  }
  // East perimeter edge flanking the vehicular gate (north & south segments along x = igW*0.5 + 0.64)
  for (const [z0, z1, stepH] of [
    [-1.36, -0.20, 0.12],
    [0.44, 2.10, 0.14],
  ]) {
    const segLen = z1 - z0;
    const cz = (z0 + z1) * 0.5;
    const ex = igEastX;
    stepWallTransforms.push({ x: ex, y: stepH * 0.5, z: cz, sx: 0.055, sy: stepH, sz: segLen });
    fenceRailTransforms.push({ x: ex, y: stepH + 0.14, z: cz, sx: 0.022, sy: 0.016, sz: segLen });
    const bars = Math.max(4, Math.round(segLen / 0.075));
    for (let i = 0; i <= bars; i++) {
      const bz = z0 + (i / bars) * segLen;
      fenceBarVertTransforms.push({ x: ex, y: stepH + 0.085, z: bz, sx: 0.012, sy: 0.13, sz: 0.012 });
    }
    gutterTransforms.push({ x: ex + 0.065, y: 0.008, z: cz, sx: 0.07, sy: 0.016, sz: segLen });
  }

  igPerimeterGroup.add(buildBoxInstancedMesh("impactSteppedSlateWalls", igSlateWallMat, stepWallTransforms, true, true));
  igPerimeterGroup.add(buildBoxInstancedMesh("impactVerticalFenceBars", periDarkPoleMat, fenceBarVertTransforms, true, false));
  igPerimeterGroup.add(buildBoxInstancedMesh("impactFenceRails", periDarkPoleMat, fenceRailTransforms, false, false));
  igPerimeterGroup.add(buildBoxInstancedMesh("impactDrainageGutter", periCurbMat, gutterTransforms, false, true));
  impactGlobal.add(igPerimeterGroup);

  // Native vectorSidewalks + terrainLoader shader provide the single continuous grid-textured sidewalk along Impact Global / Av. 11.
  frontHousesGroup.add(impactGlobal);

  // South fringe houses removed to give Peri San Antonio & Impact Global clean open breathing room
  const southFringeHouses = [];
  root.add(frontHousesGroup);

  // Calle Damas: provisional pedestrian slab removed (South Phase 2) — roadNormalizer + vectorSidewalks
  // now generate the asphalt roadway and native 3D sidewalks between Impact Global & Peri San Antonio.

  // 5f) Frente comercial este de Ruta 207 (cruzando el puente):
  //     - Restaurante Chino "El Mundo Feliz" (inmediatamente contiguo al cabezal sur del puente)
  //     - Centro comercial pequeño frente al Peri (Óptica | Fotocopias/Impresiones | Salón de Belleza curvo oscuro)
  //     - Casas residenciales al fondo SE (estrictamente al este de Ruta 207 y sur del talud del Tiribí)
  const r207SouthAngle = Math.atan2(
    getRuta207SectorCenterX(17.5) - getRuta207SectorCenterX(15.5),
    2.0
  );

  const eastCommercialGroup = new THREE.Group();
  eastCommercialGroup.name = "ruta207EastCommercialFrontage";

  // 5f-1) Restaurante Chino "El Mundo Feliz" ampliado en (5.42, 15.32), rotY = -0.765 (zona amarilla)
  //       Local -X apunta hacia Ruta 207 (retraído para que el parqueo quede detrás de la acera este), local -Z hacia el puente
  const mundoFeliz = new THREE.Group();
  mundoFeliz.name = "elMundoFelizRestaurant";
  mundoFeliz.position.set(5.42, sidewalkY, 15.32);
  mundoFeliz.rotation.y = r207SouthAngle;

  const mfW = 0.80; // profundidad ampliada
  const mfD = 1.44; // frente ampliado a lo largo de Ruta 207 (matching Street View)
  const mfH = 0.44;
  const mfBrickTex = createBrickFacadeTexture();
  const mfBrickMat = new THREE.MeshStandardMaterial({
    color: mfBrickTex ? clampAlbedoHex(0xd8cbc0) : clampAlbedoHex(WORLD_PALETTE.roofs.brick),
    map: mfBrickTex || null,
    roughness: 0.91,
    metalness: 0.0,
  });
  const mfGreenTileTex = createGreenGlazedTileTexture();
  const mfGreenRoofMat = new THREE.MeshStandardMaterial({
    color: mfGreenTileTex ? clampAlbedoHex(0xd6d8d2) : clampAlbedoHex(0x2b754c),
    map: mfGreenTileTex || null,
    roughness: 0.78, // teja esmaltada semi-mate controlada
    metalness: 0.06,
  });

  const mfPlinth = createContactPlinth(mfW + 0.04, mfD + 0.04, 0.028, {
    colorKey: "concrete",
    skirtMargin: 0.07,
  });
  mundoFeliz.add(mfPlinth);

  const mfBody = new THREE.Mesh(sharedUnitBox, mfBrickMat);
  mfBody.scale.set(mfW, mfH, mfD);
  mfBody.position.set(0, mfH * 0.5, 0);
  mfBody.castShadow = true;
  mfBody.receiveShadow = true;
  mundoFeliz.add(mfBody);

  // Techo principal de teja verde esmaltada (alero amplio alrededor)
  const mfMainRoof = new THREE.Mesh(sharedUnitBox, mfGreenRoofMat);
  mfMainRoof.scale.set(mfW + 0.14, 0.055, mfD + 0.14);
  mfMainRoof.position.set(-0.02, mfH + 0.028, 0);
  mfMainRoof.castShadow = true;
  mfMainRoof.receiveShadow = true;
  mundoFeliz.add(mfMainRoof);

  // Pagoda central elevada (2 niveles de techo verde esmaltado + friso rojo/dorado)
  const pagodaBody = new THREE.Mesh(sharedUnitBox, periCanopyMat);
  pagodaBody.name = "elMundoFelizPagoda";
  pagodaBody.scale.set(0.38, 0.16, 0.50);
  pagodaBody.position.set(-0.02, mfH + 0.12, 0);
  pagodaBody.castShadow = true;
  mundoFeliz.add(pagodaBody);

  const pagodaLowerEave = new THREE.Mesh(sharedUnitBox, mfGreenRoofMat);
  pagodaLowerEave.scale.set(0.50, 0.045, 0.64);
  pagodaLowerEave.position.set(-0.02, mfH + 0.20, 0);
  pagodaLowerEave.castShadow = true;
  mundoFeliz.add(pagodaLowerEave);

  const pagodaUpperTier = new THREE.Mesh(sharedUnitBox, mfGreenRoofMat);
  pagodaUpperTier.scale.set(0.30, 0.065, 0.40);
  pagodaUpperTier.position.set(-0.02, mfH + 0.25, 0);
  pagodaUpperTier.castShadow = true;
  mundoFeliz.add(pagodaUpperTier);

  const pagodaRidge = new THREE.Mesh(sharedUnitBox, periGoldAccentMat);
  pagodaRidge.scale.set(0.05, 0.032, 0.36);
  pagodaRidge.position.set(-0.02, mfH + 0.295, 0);
  mundoFeliz.add(pagodaRidge);

  // Ventanales + verjas negras instanciadas en la fachada oeste (-X, mirando hacia Ruta 207)
  const mfFrontX = -mfW * 0.5;
  for (const wz of [-0.30, 0.30]) {
    const win = new THREE.Mesh(sharedUnitBox, periGlassMat);
    win.scale.set(0.025, 0.19, 0.32);
    win.position.set(mfFrontX - 0.008, 0.17, wz);
    mundoFeliz.add(win);
  }
  const mfDoor = new THREE.Mesh(sharedUnitBox, periGlassMat);
  mfDoor.scale.set(0.028, 0.24, 0.20);
  mfDoor.position.set(mfFrontX - 0.008, 0.13, 0);
  mundoFeliz.add(mfDoor);

  const mfGrilleBars = [];
  for (let gz = -0.64; gz <= 0.65; gz += 0.068) {
    if (Math.abs(gz) < 0.11) continue; // dejar puerta central libre
    mfGrilleBars.push({ x: mfFrontX - 0.022, y: 0.17, z: gz, sx: 0.010, sy: 0.22, sz: 0.010 });
  }
  mundoFeliz.add(buildBoxInstancedMesh("elMundoFelizBlackGrilles", periDarkPoleMat, mfGrilleBars, false, false));

  // Columnas rojas del pórtico frontal (referencia Street View)
  for (const colZ of [-0.46, -0.18, 0.18, 0.46]) {
    const col = new THREE.Mesh(sharedUnitBox, getUnifiedAccentMat("periRed"));
    col.scale.set(0.032, mfH * 0.96, 0.032);
    col.position.set(mfFrontX - 0.04, mfH * 0.48, colZ);
    col.castShadow = true;
    mundoFeliz.add(col);
  }

  // Anexo blanco lateral norte junto al puente (referencia Street View)
  const whiteAnnex = new THREE.Mesh(sharedUnitBox, periWallMat);
  whiteAnnex.scale.set(0.32, 0.28, 0.26);
  whiteAnnex.position.set(-mfW * 0.22, 0.14, -mfD * 0.5 - 0.12);
  whiteAnnex.castShadow = true;
  mundoFeliz.add(whiteAnnex);

  // Rótulo legible "EL MUNDO FELIZ" sobre la fachada
  const mfSignTex = createSignTexture("EL MUNDO FELIZ", "RESTAURANTE CHINO", hexToCss(0x9b2c2c), hexToCss(0xd4ad42), hexToCss(0xd4ad42));
  const mfSign = new THREE.Mesh(
    sharedUnitBox,
    getUnifiedAccentMat("periRed", { map: mfSignTex || null })
  );
  mfSign.scale.set(0.028, 0.125, 0.68);
  mfSign.position.set(mfFrontX - 0.028, 0.35, 0);
  mundoFeliz.add(mfSign);

  // Parqueo frontal directo de concreto con líneas amarillas (estrictamente detrás de la acera este de Vía 207, a ras del suelo)
  const mfParking = new THREE.Mesh(sharedUnitBox, periSidewalkMat);
  mfParking.name = "elMundoFelizParkingApron";
  mfParking.scale.set(0.28, 0.008, mfD + 0.02);
  mfParking.position.set(mfFrontX - 0.15, 0.004, 0);
  mfParking.receiveShadow = true;
  mundoFeliz.add(mfParking);

  mundoFeliz.add(
    buildBoxInstancedMesh(
      "elMundoFelizYellowLines",
      periYellowTubeMat,
      [-0.44, -0.15, 0.15, 0.44].map((lz) => ({
        x: mfFrontX - 0.15,
        y: 0.009,
        z: lz,
        sx: 0.22,
        sy: 0.003,
        sz: 0.022,
      })),
      false,
      true
    )
  );

  // Cabezal de alcantarilla de concreto en el borde norte (junto al cabezal del puente / talud del Río Tiribí)
  const culvertHeadwall = new THREE.Group();
  culvertHeadwall.name = "elMundoFelizCulvertHeadwall";
  culvertHeadwall.position.set(-0.26, 0, -mfD * 0.5 - 0.12);
  const cwBlock = new THREE.Mesh(sharedUnitBox, periCurbMat);
  cwBlock.scale.set(0.34, 0.14, 0.08);
  cwBlock.position.set(0, 0.05, 0);
  cwBlock.castShadow = true;
  cwBlock.receiveShadow = true;
  culvertHeadwall.add(cwBlock);
  const cwPipe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.042, 0.10, 10),
    periDarkPoleMat
  );
  cwPipe.rotation.x = Math.PI * 0.5;
  cwPipe.position.set(0, 0.042, -0.01);
  culvertHeadwall.add(cwPipe);
  mundoFeliz.add(culvertHeadwall);

  eastCommercialGroup.add(mundoFeliz);

  // 5f-2) Phase 3.6b: Centro comercial en "L" ampliado frente al Peri (costado sureste de Vía 207, al sur de El Mundo Feliz)
  //       Group center (4.240, 17.080), rotY = +0.120: abraza por dentro el arco amplio de SE_PLAZA_LOOP_POLYLINE.
  //       - Vértice exterior (+0.40, +1.05) recostado al fondo de la curva sureste
  //       - Brazo largo (2.10u hacia NE / El Mundo Feliz, x in [0, 0.40], z in [-1.05, 1.05]): Óptica | Fotocopias
  //       - Brazo corto (1.42u extendido paralelo al tramo SW de la curva, x in [-1.42, 0], z in [0.59, 1.05]): Salón de Belleza
  //       - Ángulo interior abierto directo hacia Vía 207 como parqueo limpio y 100% transitable (CERO Aeropost)
  const eastPlaza = new THREE.Group();
  eastPlaza.name = "eastMiniCommercialPlaza";
  eastPlaza.position.set(4.24, sidewalkY, 17.08);
  eastPlaza.rotation.y = 0.12;

  const epH = 0.42;
  const epLongW = 1.00; // ensanchado hacia la zona celeste detrás del brazo largo
  const epLongD = 2.00;
  const epShortLen = 1.78;
  const epShortD = 0.46;
  const epShortZ = 0.82;

  const epLongPlinth = createContactPlinth(epLongW + 0.04, epLongD + 0.04, 0.026, { colorKey: "concrete", skirtMargin: 0.05 });
  epLongPlinth.position.set(epLongW * 0.5, 0, 0);
  eastPlaza.add(epLongPlinth);
  const epShortPlinth = createContactPlinth(epShortLen + 0.04, epShortD + 0.04, 0.026, { colorKey: "concrete", skirtMargin: 0.05 });
  epShortPlinth.position.set(-epShortLen * 0.5, 0, epShortZ);
  eastPlaza.add(epShortPlinth);

  // Brazo largo (Óptica + Fotocopias): bloque claro
  const epLongBody = new THREE.Mesh(sharedUnitBox, periWallMat);
  epLongBody.name = "eastPlazaLongArm";
  epLongBody.scale.set(epLongW, epH, epLongD);
  epLongBody.position.set(epLongW * 0.5, epH * 0.5, 0);
  epLongBody.castShadow = true;
  epLongBody.receiveShadow = true;
  eastPlaza.add(epLongBody);
  const epLongRoof = new THREE.Mesh(sharedUnitBox, periWhiteRoofMat);
  epLongRoof.scale.set(epLongW + 0.04, 0.036, epLongD + 0.04);
  epLongRoof.position.set(epLongW * 0.5, epH + 0.018, 0);
  epLongRoof.castShadow = true;
  eastPlaza.add(epLongRoof);

  // Brazo corto (Salón de belleza / Peluquería): local esquinero oscuro con esquina curva
  const salonShape = new THREE.Shape();
  const sX0 = -epShortLen;
  const sX1 = 0;
  const sYTop = -(epShortZ - epShortD * 0.5); // z = +0.505
  const sYBot = -(epShortZ + epShortD * 0.5); // z = +0.925 (south-west corner)
  const sRad = 0.20;
  salonShape.moveTo(sX0, sYTop);
  salonShape.lineTo(sX1, sYTop);
  salonShape.lineTo(sX1, sYBot);
  salonShape.lineTo(sX0 + sRad, sYBot);
  salonShape.quadraticCurveTo(sX0, sYBot, sX0, sYBot + sRad);
  salonShape.closePath();
  const salonGeo = new THREE.ExtrudeGeometry(salonShape, { depth: epH, bevelEnabled: false, curveSegments: 10 });
  salonGeo.rotateX(-Math.PI * 0.5);
  const salonCornerMesh = new THREE.Mesh(salonGeo, periFasciaMat);
  salonCornerMesh.name = "eastPlazaCurvedSalon";
  salonCornerMesh.castShadow = true;
  salonCornerMesh.receiveShadow = true;
  eastPlaza.add(salonCornerMesh);
  const salonRoof = new THREE.Mesh(
    new THREE.ExtrudeGeometry(salonShape, { depth: 0.04, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI * 0.5),
    periSignFrameMat
  );
  salonRoof.position.y = epH;
  eastPlaza.add(salonRoof);

  // Locales sobre la fachada interior (x = 0, mirando al parqueo / Vía 207)
  const epFrontX = 0;
  // 1) ÓPTICA (lz = -0.68)
  const opticaWin = new THREE.Mesh(sharedUnitBox, periGlassMat);
  opticaWin.scale.set(0.028, 0.22, 0.48);
  opticaWin.position.set(epFrontX - 0.008, 0.135, -0.68);
  eastPlaza.add(opticaWin);
  const opticaSignTex = createSignTexture("ÓPTICA", "LENTES Y SALUD VISUAL", hexToCss(0x357da6), hexToCss(0xded8ce), hexToCss(0xded8ce));
  const opticaSign = new THREE.Mesh(sharedUnitBox, getUnifiedAccentMat("acuarioBlue", { map: opticaSignTex || null }));
  opticaSign.name = "eastPlazaOpticaSign";
  opticaSign.scale.set(0.026, 0.115, 0.54);
  opticaSign.position.set(epFrontX - 0.022, 0.33, -0.68);
  eastPlaza.add(opticaSign);

  // 2) FOTOCOPIAS / IMPRESIONES (lz = +0.08)
  const fotoZ = 0.08;
  const fotoWin = new THREE.Mesh(sharedUnitBox, periGlassMat);
  fotoWin.scale.set(0.028, 0.22, 0.46);
  fotoWin.position.set(epFrontX - 0.008, 0.135, fotoZ);
  eastPlaza.add(fotoWin);
  const fotoGrilleBars = [];
  for (let fz = -0.22; fz <= 0.21; fz += 0.052) {
    fotoGrilleBars.push({ x: epFrontX - 0.022, y: 0.135, z: fotoZ + fz, sx: 0.010, sy: 0.22, sz: 0.010 });
  }
  eastPlaza.add(buildBoxInstancedMesh("eastPlazaFotocopiasGrille", periDarkPoleMat, fotoGrilleBars, false, false));
  const fotoSignTex = createSignTexture("FOTOCOPIAS", "IMPRESIONES", hexToCss(0x25384f), hexToCss(0xded8ce), hexToCss(0xd4ad42));
  const fotoSign = new THREE.Mesh(sharedUnitBox, getUnifiedAccentMat("impactNavy", { map: fotoSignTex || null }));
  fotoSign.name = "eastPlazaFotocopiasSign";
  fotoSign.scale.set(0.026, 0.115, 0.54);
  fotoSign.position.set(epFrontX - 0.022, 0.33, fotoZ);
  eastPlaza.add(fotoSign);

  // 3) SALÓN DE BELLEZA / PELUQUERÍA (brazo corto ensanchado, cara norte mirando al parqueo: z = +0.59)
  const salonFaceZ = epShortZ - epShortD * 0.5;
  const salonWin = new THREE.Mesh(sharedUnitBox, periGlassMat);
  salonWin.scale.set(0.46, 0.21, 0.028);
  salonWin.position.set(-0.89, 0.135, salonFaceZ - 0.008);
  eastPlaza.add(salonWin);
  const salonSignTex = createSignTexture("SALÓN DE BELLEZA", "PELUQUERÍA", hexToCss(0x1f252d), hexToCss(0xd4ad42), hexToCss(0xb85f83));
  const salonSign = new THREE.Mesh(sharedUnitBox, getUnifiedAccentMat("signFrame", { map: salonSignTex || null }));
  salonSign.name = "eastPlazaSalonSign";
  salonSign.scale.set(0.56, 0.115, 0.026);
  salonSign.position.set(-0.89, 0.33, salonFaceZ - 0.022);
  eastPlaza.add(salonSign);

  // Calibrated 3D storefront sign frames & sloped visors for East L-Plaza + Peri Farmacia (+1 single InstancedMesh)
  const visorParts = [];
  const pushLocalVisor = (gx, gy, gz, rotY, lx, ly, lz, sx, sy, sz, rx, rz, colorHex) => {
    const cR = Math.cos(rotY);
    const sR = Math.sin(rotY);
    visorParts.push({
      x: gx + lx * cR + lz * sR,
      y: gy + ly,
      z: gz - lx * sR + lz * cR,
      rx,
      ry: rotY,
      rz,
      sx,
      sy,
      sz,
      color: colorHex,
    });
  };
  // East L-Plaza sloped storefront visors & dark sign backing frames (WORLD_PALETTE accents)
  pushLocalVisor(4.24, sidewalkY, 17.08, 0.12, epFrontX - 0.068, 0.262, -0.68, 0.11, 0.022, 0.56, 0, 0.22, WORLD_PALETTE.commercialAccents.acuarioBlue);
  pushLocalVisor(4.24, sidewalkY, 17.08, 0.12, epFrontX - 0.015, 0.33, -0.68, 0.018, 0.132, 0.57, 0, 0, WORLD_PALETTE.commercialAccents.signFrame);
  pushLocalVisor(4.24, sidewalkY, 17.08, 0.12, epFrontX - 0.068, 0.262, fotoZ, 0.11, 0.022, 0.56, 0, 0.22, WORLD_PALETTE.commercialAccents.impactNavy);
  pushLocalVisor(4.24, sidewalkY, 17.08, 0.12, epFrontX - 0.015, 0.33, fotoZ, 0.018, 0.132, 0.57, 0, 0, WORLD_PALETTE.commercialAccents.signFrame);
  pushLocalVisor(4.24, sidewalkY, 17.08, 0.12, -0.89, 0.258, salonFaceZ - 0.068, 0.58, 0.022, 0.11, -0.22, 0, WORLD_PALETTE.commercialAccents.popsPink);
  pushLocalVisor(4.24, sidewalkY, 17.08, 0.12, -0.89, 0.33, salonFaceZ - 0.015, 0.59, 0.132, 0.018, 0, 0, WORLD_PALETTE.commercialAccents.signFrame);
  // Peri Farmacia sloped visor + Peri entrance canopy fascia trim
  pushLocalVisor(0, sidewalkY, 0, 0, pharmX + 0.088, 0.268, pharmZ, 0.12, 0.022, 0.64, 0, -0.20, WORLD_PALETTE.commercialAccents.papaGreen);
  pushLocalVisor(0, sidewalkY, 0, 0, mainX + mainW * 0.5 + 0.315, 0.348, mainZ, 0.026, 0.048, 0.80, 0, 0, WORLD_PALETTE.commercialAccents.signFrame);

  const southVisorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.70,
    metalness: 0.06,
  });
  const southVisorInst = new THREE.InstancedMesh(sharedUnitBox, southVisorMat, visorParts.length);
  southVisorInst.name = "southCommercialVisors";
  southVisorInst.castShadow = true;
  southVisorInst.receiveShadow = true;
  const vDummy = new THREE.Object3D();
  vDummy.rotation.order = "YXZ";
  const vCol = new THREE.Color();
  for (let i = 0; i < visorParts.length; i++) {
    const vp = visorParts[i];
    vDummy.position.set(vp.x, vp.y, vp.z);
    vDummy.rotation.set(vp.rx, vp.ry, vp.rz);
    vDummy.scale.set(vp.sx, vp.sy, vp.sz);
    vDummy.updateMatrix();
    southVisorInst.setMatrixAt(i, vDummy.matrix);
    vCol.setHex(clampAlbedoHex(vp.color));
    southVisorInst.setColorAt(i, vCol);
  }
  southVisorInst.instanceMatrix.needsUpdate = true;
  if (southVisorInst.instanceColor) southVisorInst.instanceColor.needsUpdate = true;
  root.add(southVisorInst);

  // Parqueo interior frontal: polígono de asfalto liso y completamente despejado abierto hacia Vía 207
  const epNorm207 = Math.hypot(1, 0.96);
  const epCos = Math.cos(eastPlaza.rotation.y);
  const epSin = Math.sin(eastPlaza.rotation.y);
  const epViaToLocal = (sv, dv) => {
    const wx = 3.0 + (sv * 0.96 + dv) / epNorm207;
    const wz = 16.05 + (-sv + dv * 0.96) / epNorm207;
    const dx = wx - eastPlaza.position.x;
    const dz = wz - eastPlaza.position.z;
    return [dx * epCos - dz * epSin, dx * epSin + dz * epCos];
  };
  const [epFrontSwX, epFrontSwZ] = epViaToLocal(-1.46, 0.64);
  const [epFrontNeX, epFrontNeZ] = epViaToLocal(0.92, 0.64);

  // Flush concrete base strictly inside the L-plaza lot (behind the native 0.22u grid-textured sidewalks of Vía 207 & SE curve)
  const [epApronSwX, epApronSwZ] = epViaToLocal(-1.46, 0.62);
  const [epApronNeX, epApronNeZ] = epViaToLocal(0.92, 0.62);
  const epApronShape = new THREE.Shape();
  epApronShape.moveTo(epApronNeX, -epApronNeZ);
  epApronShape.lineTo(epApronSwX, -epApronSwZ);
  epApronShape.lineTo(-1.82, -0.58);
  epApronShape.lineTo(-1.82, -1.08);
  epApronShape.lineTo(0.44, -1.08);
  epApronShape.lineTo(0.44, 1.05);
  epApronShape.lineTo(0.00, 1.05);
  epApronShape.closePath();
  const epApronGeo = new THREE.ShapeGeometry(epApronShape);
  epApronGeo.rotateX(-Math.PI * 0.5);
  const epApron = new THREE.Mesh(epApronGeo, periSidewalkMat);
  epApron.name = "eastPlazaConcreteApron";
  epApron.position.y = 0.0012;
  epApron.receiveShadow = true;
  eastPlaza.add(epApron);

  const epParkingShape = new THREE.Shape();
  epParkingShape.moveTo(0, -salonFaceZ);
  epParkingShape.lineTo(0, epLongD * 0.5);
  epParkingShape.lineTo(epFrontNeX, -epFrontNeZ);
  epParkingShape.lineTo(epFrontSwX, -epFrontSwZ);
  epParkingShape.lineTo(-epShortLen, -salonFaceZ);
  epParkingShape.closePath();
  const epParkingGeo = new THREE.ShapeGeometry(epParkingShape);
  epParkingGeo.rotateX(-Math.PI * 0.5);
  const epParking = new THREE.Mesh(epParkingGeo, periLotAsphaltMat);
  epParking.name = "eastPlazaParkingBay";
  epParking.position.y = 0.004;
  epParking.receiveShadow = true;
  eastPlaza.add(epParking);

  // Murete bajo discreto + baranda metálica azul cielo delgada en el frente hacia Vía 207 (con acceso central abierto)
  const epRailMat = getUnifiedAccentMat("acuarioBlue");
  const epRailRuns = [
    [-1.46, -0.40],
    [0.26, 0.92],
  ];
  const epCurbT = [];
  const epPostT = [];
  const epRailT = [];
  for (const [s0, s1] of epRailRuns) {
    const [x0, z0] = epViaToLocal(s0, 0.66);
    const [x1, z1] = epViaToLocal(s1, 0.66);
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const spanRotY = Math.atan2(dx, dz);
    epCurbT.push({ x: cx, y: 0.015, z: cz, ry: spanRotY, sx: 0.04, sy: 0.03, sz: len });
    const posts = Math.max(2, Math.round(len / 0.2));
    for (let i = 0; i <= posts; i++) {
      const t = i / posts;
      epPostT.push({ x: x0 + dx * t, y: 0.105, z: z0 + dz * t, ry: spanRotY, sx: 0.014, sy: 0.15, sz: 0.014 });
    }
    for (const ry of [0.17, 0.10]) {
      epRailT.push({ x: cx, y: ry, z: cz, ry: spanRotY, sx: 0.011, sy: 0.011, sz: len });
    }
  }
  eastPlaza.add(buildBoxInstancedMesh("eastPlazaFrontCurb", periCurbMat, epCurbT, false, true));
  eastPlaza.add(buildBoxInstancedMesh("eastPlazaSkyBlueRailPosts", epRailMat, epPostT, true, false));
  eastPlaza.add(buildBoxInstancedMesh("eastPlazaSkyBlueRailBars", epRailMat, epRailT, true, false));
  eastCommercialGroup.add(eastPlaza);
  root.add(eastCommercialGroup);

  // Phase 3.5: Old houses obstructing SE_PLAZA_LOOP_POLYLINE (celeste) and eastMiniCommercialPlaza (azul) removed.
  // Green polygons reserved empty for Phase 4.
  const east207HousesGroup = new THREE.Group();
  east207HousesGroup.name = "ruta207EastSouthHouses";
  const east207HouseSpecs = [];
  root.add(east207HousesGroup);

  // 5g) Stamp solid footprints of Centro Comercial San Antonio, Impact Global, Súper Baterías,
  //     El Mundo Feliz, Plaza Este & south houses synchronously into nav
  if (nav && typeof nav.getNavData === "function" && typeof nav.worldToNavGrid === "function") {
    const navData = nav.getNavData();
    const obstacleGrid = navData?.obstacleGrid;
    if (obstacleGrid) {
      const stampObb = (cx, cz, halfW, halfD, rotY = 0, step = 0.06) => {
        const cR = Math.cos(rotY);
        const sR = Math.sin(rotY);
        for (let lx = -halfW; lx <= halfW + 1e-4; lx += step) {
          for (let lz = -halfD; lz <= halfD + 1e-4; lz += step) {
            const wx = cx + lx * cR + lz * sR;
            const wz = cz - lx * sR + lz * cR;
            const cell = nav.worldToNavGrid(wx, wz);
            if (!cell) continue;
            const { gx, gz } = cell;
            if (gx >= 0 && gx < NAV_RES && gz >= 0 && gz < NAV_RES) {
              obstacleGrid[gz * NAV_RES + gx] = 1;
            }
          }
        }
      };
      for (const box of SOUTH_COMMERCIAL_SOLID_COLLIDERS) {
        stampObb(box.x, box.z, box.halfW, box.halfD, box.rotY || 0, 0.055);
      }
      for (const box of SOUTH_EAST_COMMERCIAL_SOLID_COLLIDERS) {
        stampObb(box.x, box.z, box.halfW, box.halfD, box.rotY || 0, 0.055);
      }
      for (const [hx, hz, hw, hd, , , , rotY] of southFringeHouses) {
        stampObb(hx, hz, hw * 0.5, hd * 0.5, rotY, 0.065);
      }
      for (const [hx, hz, hw, hd] of east207HouseSpecs) {
        stampObb(hx, hz, hw * 0.5, hd * 0.5, r207SouthAngle, 0.065);
      }
      if (typeof nav.invalidateRoutingCache === "function") {
        nav.invalidateRoutingCache();
      }
    }
  }

  // ------------------------------------------------------------------
  // 6) PARQUE LOS CLAVELONES (west end of Av. 68, absorbing former C. 35 stub + river stairs!)
  // ------------------------------------------------------------------
  const clavGroup = new THREE.Group();
  clavGroup.name = "parqueLosClavelones";
  buildChainLinkFenceSpan(clavGroup, -11.05, 7.98, -9.22, 8.26, sidewalkY, 0.24, postMat, fenceMeshMat);

  const sharedSignPostGeo = new THREE.CylinderGeometry(0.012, 0.014, 0.28, 8);
  const sharedSignBaseGeo = new THREE.CylinderGeometry(0.024, 0.030, 0.024, 8);
  const sharedSignCollarGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.024, 8);
  const sharedSignBackMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0x272e38),
    roughness: 0.72,
    metalness: 0.32,
  });

  const clavSignGroup = new THREE.Group();
  clavSignGroup.name = "clavelonesParkSign";
  clavSignGroup.position.set(-10.18, sidewalkY, 8.08);
  clavSignGroup.rotation.y = 0.15;
  const clavSignBack = new THREE.Mesh(sharedUnitBox, sharedSignBackMat);
  clavSignBack.scale.set(0.54, 0.17, 0.024);
  clavSignBack.position.set(0, 0.26, 0);
  clavSignGroup.add(clavSignBack);
  const clavSignTex = createSignTexture("PARQUE LOS CLAVELONES", "BARRIO EL BOSQUE", "#ded8ce", "#1d5232", "#287a43");
  const clavSignFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.525, 0.158),
    new THREE.MeshStandardMaterial({
      map: clavSignTex || null,
      color: clampAlbedoHex(clavSignTex ? 0xffffff : 0xded8ce),
      roughness: 0.52,
    })
  );
  clavSignFace.position.set(0, 0.26, 0.013);
  clavSignGroup.add(clavSignFace);
  for (const sx of [-0.22, 0.22]) {
    const p = new THREE.Mesh(sharedSignPostGeo, postMat);
    p.position.set(sx, 0.14, 0);
    clavSignGroup.add(p);
    const b = new THREE.Mesh(sharedSignBaseGeo, sharedSignBackMat);
    b.position.set(sx, 0.012, 0);
    clavSignGroup.add(b);
  }
  clavGroup.add(clavSignGroup);

  const gateMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x334155), roughness: 0.5, metalness: 0.65 });
  const deadEndGate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.68), gateMat);
  deadEndGate.position.set(-10.88, avgRoadY + 0.17, 7.52);
  deadEndGate.rotation.y = -0.18;
  deadEndGate.castShadow = true;
  clavGroup.add(deadEndGate);

  const altoSignGroup = createAltoSignGroup("clavelonesAltoSign");
  altoSignGroup.position.set(-9.08, sidewalkY, 8.18);
  // Right-hand south sidewalk facing oncoming eastbound traffic exiting Av. 68 / Los Clavelones
  altoSignGroup.rotation.y = -Math.PI * 0.5 - 0.14;
  clavGroup.add(altoSignGroup);

  const pinkMat = new THREE.MeshStandardMaterial({ color: 0xec4899, roughness: 0.42, metalness: 0.15 });
  const slideTower = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.24), yellowRailMat);
  slideTower.position.set(-9.98, sidewalkY + 0.14, 8.88);
  slideTower.castShadow = true;
  clavGroup.add(slideTower);
  const slideRoof = new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.12, 4), pinkMat);
  slideRoof.position.set(-9.98, sidewalkY + 0.34, 8.88);
  slideRoof.rotation.y = Math.PI * 0.25;
  clavGroup.add(slideRoof);
  const slideChute = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.34), pinkMat);
  slideChute.position.set(-9.98, sidewalkY + 0.12, 9.11);
  slideChute.rotation.x = 0.56;
  clavGroup.add(slideChute);

  const swingX = -10.56;
  const swingZ = 8.96;
  const swingBar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.46, 8), yellowRailMat);
  swingBar.rotation.z = Math.PI * 0.5;
  swingBar.position.set(swingX, sidewalkY + 0.28, swingZ);
  clavGroup.add(swingBar);
  for (const dx of [-0.21, 0.21]) {
    for (const dz of [-0.08, 0.08]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.30, 6), pinkMat);
      leg.position.set(swingX + dx, sidewalkY + 0.14, swingZ + dz);
      leg.rotation.x = dz > 0 ? -0.26 : 0.26;
      clavGroup.add(leg);
    }
  }
  for (const dx of [-0.09, 0.09]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.016, 0.05), greenBenchMat);
    seat.position.set(swingX + dx, sidewalkY + 0.09, swingZ);
    clavGroup.add(seat);
  }

  // Park trees filling the expanded lawn over the former C. 35 dead-end stub
  const clavTrees = [
    [-10.85, 8.68, "palma_real", 0.96],
    [-9.12, 8.85, "roble_sabana", 0.92],
    [-10.65, 9.65, "guanacaste", 0.98],
  ];
  for (const [tx, tz, sp, sc] of clavTrees) {
    queueCanyonTree(sp, sc, rng() * Math.PI * 2, tx, sidewalkY, tz);
  }

  // Concrete canyon stairs down from Parque Los Clavelones to the deep Río Tiribí bank
  const clavStairTopZ = 9.45;
  const clavStairBotZ = getRioTiribiCenterZ(-10.15) - RIO_TIRIBI_HALF_WIDTH + 0.08;
  buildCanyonStaircase(clavGroup, -10.15, clavStairTopZ, clavStairBotZ, sidewalkY, waterY + 0.06, 0.42, stoneStairMat);
  root.add(clavGroup);

  // ------------------------------------------------------------------
  // 7) PARQUE LOS SAUCITOS — OPEN CANYON OVERLOOK (NO CHAIN-LINK FENCE!)
  //    with concrete canyon stairs descending straight down to Río Tiribí
  // ------------------------------------------------------------------
  const saucGroup = new THREE.Group();
  saucGroup.name = "parqueLosSaucitos";

  // Low waist-height yellow tubular pedestrian safety railing strictly along the Av. 68 / Ruta 207
  // corner curb (east of the centered LA PERI shelter so boarding stays wide open)
  const av68RotY = -Math.atan2(AV68_SLOPE, 1.0);
  const saucitosYellowRail = new THREE.Group();
  saucitosYellowRail.name = "saucitosYellowPedestrianRail";
  buildYellowTubularPedestrianRail(
    saucitosYellowRail,
    [
      [6.52, getAv68CenterZ(6.52) + 0.46],
      [6.78, getAv68CenterZ(6.78) + 0.46],
      [getRuta207SectorCenterX(11.55) - RUTA_207_HALF_WIDTH - 0.14, 11.55],
      [getRuta207SectorCenterX(11.98) - RUTA_207_HALF_WIDTH - 0.14, 11.98],
      [getRuta207SectorCenterX(12.38) - RUTA_207_HALF_WIDTH - 0.14, 12.38],
    ],
    sidewalkY,
    yellowRailMat,
    SAUCITOS_YELLOW_RAIL_HEIGHT
  );
  saucGroup.add(saucitosYellowRail);

  // Open bus stop shelter synchronized with LA_PERI_BUS_STOPS ("saucitos_av68": x=6.2, z=11.435)
  // parallel to straightened Av. 68's south sidewalk with uniform 0.265 curb setback
  const saucStopX = 6.2;
  const saucStopZ = getAv68CenterZ(saucStopX) + 0.52;
  const busStop = new THREE.Group();
  busStop.name = "saucitosBusStop";
  busStop.position.set(saucStopX, sidewalkY, saucStopZ);
  busStop.rotation.y = av68RotY;
  const bsBack = new THREE.Mesh(sharedUnitBox, concreteMat);
  bsBack.scale.set(0.46, 0.26, 0.035);
  bsBack.position.set(0, 0.13, 0.08);
  bsBack.castShadow = true;
  busStop.add(bsBack);
  const bsRoof = new THREE.Mesh(sharedUnitBox, darkConcreteMat);
  bsRoof.scale.set(0.54, 0.035, 0.26);
  bsRoof.position.set(0, 0.27, 0.02);
  bsRoof.castShadow = true;
  busStop.add(bsRoof);
  for (const sx of [-0.22, 0.22]) {
    const p = new THREE.Mesh(sharedUnitBox, concreteMat);
    p.scale.set(0.032, 0.26, 0.032);
    p.position.set(sx, 0.13, -0.07);
    busStop.add(p);
    const b = new THREE.Mesh(sharedUnitBox, sharedSignBackMat);
    b.scale.set(0.048, 0.022, 0.048);
    b.position.set(sx, 0.011, -0.07);
    busStop.add(b);
  }
  const bsBench = new THREE.Mesh(sharedUnitBox, greenBenchMat);
  bsBench.scale.set(0.36, 0.045, 0.09);
  bsBench.position.set(0, 0.07, 0.02);
  busStop.add(bsBench);
  // Centered "PARADA LA PERI" sign plaque facing Av. 68 (-Z in shelter frame) with dark back housing
  const bsSignGroup = new THREE.Group();
  bsSignGroup.name = "saucitosBusStopSign";
  bsSignGroup.position.set(0, 0.32, -0.09);
  bsSignGroup.rotation.y = Math.PI;
  const bsSignBack = new THREE.Mesh(sharedUnitBox, sharedSignBackMat);
  bsSignBack.scale.set(0.36, 0.09, 0.02);
  bsSignGroup.add(bsSignBack);
  const bsSignTex = createSignTexture("PARADA LA PERI", "LOS SAUCITOS", hexToCss(0x20262e), hexToCss(0xded8ce), hexToCss(0xd6ae38));
  const bsSignFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.348, 0.080),
    new THREE.MeshStandardMaterial({
      map: bsSignTex || null,
      color: clampAlbedoHex(bsSignTex ? 0xffffff : 0x20262e),
      roughness: 0.55,
      metalness: 0.08,
    })
  );
  bsSignFace.position.set(0, 0, 0.011);
  bsSignGroup.add(bsSignFace);
  busStop.add(bsSignGroup);
  saucGroup.add(busStop);

  // Playground decks
  const redPlayMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38, metalness: 0.12 });
  const redDeckA = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.26, 0.22), yellowRailMat);
  redDeckA.position.set(SAUCITOS_PARK_CENTER.x - 0.18, sidewalkY + 0.13, SAUCITOS_PARK_CENTER.z + 0.02);
  redDeckA.castShadow = true;
  saucGroup.add(redDeckA);
  const redRoofA = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.13, 4), redPlayMat);
  redRoofA.position.set(SAUCITOS_PARK_CENTER.x - 0.18, sidewalkY + 0.32, SAUCITOS_PARK_CENTER.z + 0.02);
  redRoofA.rotation.y = Math.PI * 0.25;
  saucGroup.add(redRoofA);

  const redDeckB = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.24, 0.20), yellowRailMat);
  redDeckB.position.set(SAUCITOS_PARK_CENTER.x + 0.18, sidewalkY + 0.12, SAUCITOS_PARK_CENTER.z + 0.00);
  redDeckB.castShadow = true;
  saucGroup.add(redDeckB);
  const redRoofB = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.12, 4), redPlayMat);
  redRoofB.position.set(SAUCITOS_PARK_CENTER.x + 0.18, sidewalkY + 0.30, SAUCITOS_PARK_CENTER.z + 0.00);
  redRoofB.rotation.y = Math.PI * 0.25;
  saucGroup.add(redRoofB);

  queueCanyonTree("guanacaste", 1.18, 1.35, 6.52, sidewalkY, 11.72);

  const saucSignGroup = new THREE.Group();
  saucSignGroup.name = "saucitosParkSign";
  saucSignGroup.position.set(5.55, sidewalkY, getAv68CenterZ(5.55) + 0.54);
  saucSignGroup.rotation.y = av68RotY + Math.PI;
  const saucSignBack = new THREE.Mesh(sharedUnitBox, sharedSignBackMat);
  saucSignBack.scale.set(0.46, 0.14, 0.024);
  saucSignBack.position.set(0, 0.25, 0);
  saucSignGroup.add(saucSignBack);
  const saucSignTex = createSignTexture("PARQUE LOS SAUCITOS", "MIRADOR DEL CAÑÓN", "#1f733f", "#ded8ce", "#d6ae38");
  const saucSignFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.445, 0.128),
    new THREE.MeshStandardMaterial({
      map: saucSignTex || null,
      color: clampAlbedoHex(saucSignTex ? 0xffffff : 0x1f733f),
      roughness: 0.52,
    })
  );
  saucSignFace.position.set(0, 0.25, 0.013);
  saucSignGroup.add(saucSignFace);
  for (const sx of [-0.18, 0.18]) {
    const p = new THREE.Mesh(sharedSignPostGeo, postMat);
    p.position.set(sx, 0.14, 0);
    saucSignGroup.add(p);
    const b = new THREE.Mesh(sharedSignBaseGeo, sharedSignBackMat);
    b.position.set(sx, 0.012, 0);
    saucSignGroup.add(b);
  }
  saucGroup.add(saucSignGroup);

  // Concrete canyon staircase descending cleanly from Parque Los Saucitos into Río Tiribí (well clear of Ruta 207 bridge)
  const saucStairX = 5.68;
  const saucStairTopZ = 12.08;
  const saucStairBotZ = getRioTiribiCenterZ(saucStairX) - RIO_TIRIBI_HALF_WIDTH + 0.08;
  buildCanyonStaircase(saucGroup, saucStairX, saucStairTopZ, saucStairBotZ, sidewalkY, waterY + 0.06, 0.38, stoneStairMat);

  root.add(saucGroup);

  // ------------------------------------------------------------------
  // 8) NEIGHBORHOOD PARKS: PARQUE ARPOZA (LA COPA), EL BOSQUE 3 & AV. 66B POCKET
  // ------------------------------------------------------------------
  const addParkBench = (parent, bx, bz, rotY = 0) => {
    const bench = new THREE.Group();
    bench.position.set(bx, sidewalkY, bz);
    bench.rotation.y = rotY;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.025, 0.10), greenBenchMat);
    seat.position.y = 0.075;
    seat.castShadow = true;
    bench.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.022), greenBenchMat);
    back.position.set(0, 0.125, -0.045);
    back.castShadow = true;
    bench.add(back);
    for (const lx of [-0.11, 0.11]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.075, 0.09), darkConcreteMat);
      leg.position.set(lx, 0.038, 0);
      bench.add(leg);
    }
    parent.add(bench);
  };

  // 8a) Parque Arpoza / La Copa (NW north playground court, sign & footpath benches)
  const arpozaGroup = new THREE.Group();
  arpozaGroup.name = "parqueArpozaLaCopa";
  const arpozaSignTex = createSignTexture("PARQUE ARPOZA", "PARQUE LA COPA", "#15803d", "#ffffff", "#fde047");
  const arpozaSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.14, 0.024),
    new THREE.MeshStandardMaterial({ map: arpozaSignTex || null, color: arpozaSignTex ? 0xffffff : 0x15803d, roughness: 0.48 })
  );
  arpozaSign.position.set(ARPOZA_PARK_CENTER.x + 0.18, sidewalkY + 0.24, ARPOZA_PARK_CENTER.z + 0.92);
  arpozaSign.rotation.y = 0.06;
  arpozaGroup.add(arpozaSign);
  for (const sx of [-0.18, 0.18]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.26, 6), postMat);
    p.position.set(ARPOZA_PARK_CENTER.x + 0.18 + sx, sidewalkY + 0.13, ARPOZA_PARK_CENTER.z + 0.92);
    arpozaGroup.add(p);
  }
  // North playground mini tower & slide on sandy pad (-3.55, -14.88)
  const arpTower = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.24, 0.20), yellowRailMat);
  arpTower.position.set(-3.55, sidewalkY + 0.12, -14.92);
  arpTower.castShadow = true;
  arpozaGroup.add(arpTower);
  const arpRoof = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.11, 4), redPlayMat);
  arpRoof.position.set(-3.55, sidewalkY + 0.29, -14.92);
  arpRoof.rotation.y = Math.PI * 0.25;
  arpozaGroup.add(arpRoof);
  const arpChute = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.28), redPlayMat);
  arpChute.position.set(-3.55, sidewalkY + 0.10, -14.72);
  arpChute.rotation.x = 0.56;
  arpozaGroup.add(arpChute);
  addParkBench(arpozaGroup, -2.55, -14.32, 0.12);
  addParkBench(arpozaGroup, -3.55, -13.75, 1.48);
  root.add(arpozaGroup);

  // 8b) Parque Villa Peperonni (NE east of C. 45, north of Av. 62A)
  const bosqueTresGroup = new THREE.Group();
  bosqueTresGroup.name = "parqueVillaPeperonni";
  const b3SignTex = createSignTexture("PARQUE VILLA PEPERONNI", "ZONA VERDE", "#15803d", "#ffffff", "#fde047");
  const b3Sign = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.13, 0.022),
    new THREE.MeshStandardMaterial({ map: b3SignTex || null, color: b3SignTex ? 0xffffff : 0x15803d, roughness: 0.48 })
  );
  b3Sign.position.set(BOSQUE_TRES_PARK_CENTER.x - 0.36, sidewalkY + 0.23, BOSQUE_TRES_PARK_CENTER.z);
  b3Sign.rotation.y = Math.PI * 0.5 - 0.24;
  bosqueTresGroup.add(b3Sign);
  for (const sz of [-0.15, 0.15]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.24, 6), postMat);
    p.position.set(BOSQUE_TRES_PARK_CENTER.x - 0.36, sidewalkY + 0.12, BOSQUE_TRES_PARK_CENTER.z + sz);
    bosqueTresGroup.add(p);
  }
  addParkBench(bosqueTresGroup, BOSQUE_TRES_PARK_CENTER.x + 0.18, BOSQUE_TRES_PARK_CENTER.z - 0.22, -0.25);
  addParkBench(bosqueTresGroup, BOSQUE_TRES_PARK_CENTER.x + 0.10, BOSQUE_TRES_PARK_CENTER.z + 0.44, Math.PI - 0.25);
  root.add(bosqueTresGroup);

  // 8c) Compact Av. 66B corner pocket kept clear of sidewalk props along Ruta 207
  const av66bPocketGroup = new THREE.Group();
  av66bPocketGroup.name = "av66bPocketPark";
  root.add(av66bPocketGroup);

  // Batch all queued canyon & rim trees into GPU InstancedMeshes per botanical part
  const canyonTreesGroup = new THREE.Group();
  canyonTreesGroup.name = "tiribiCanyonTrees";
  const barkMaps = getBarkMaps();
  const leafMaps = getLeafClusterMaps();
  const cTreeCol = new THREE.Color();

  const addInstancedTreeBucket = (list, geo, mat, castShadow = true, receiveShadow = false) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    for (let i = 0; i < list.length; i++) {
      mesh.setMatrixAt(i, list[i].matrix);
      if (typeof list[i].color === "number") {
        cTreeCol.setHex(list[i].color);
        mesh.setColorAt(i, cTreeCol);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    canyonTreesGroup.add(mesh);
  };

  if (instancedTreeParts.trunks.length > 0) {
    addInstancedTreeBucket(
      instancedTreeParts.trunks,
      createFlaredTrunkGeometry(),
      new THREE.MeshStandardMaterial({
        map: barkMaps.map || null,
        bumpMap: barkMaps.bumpMap || null,
        bumpScale: 0.015,
        roughness: 0.92,
      }),
      true,
      false
    );
  }
  if (instancedTreeParts.branches.length > 0) {
    addInstancedTreeBucket(
      instancedTreeParts.branches,
      new THREE.CylinderGeometry(0.45, 0.85, 1, 6),
      new THREE.MeshStandardMaterial({ roughness: 0.88 }),
      true,
      false
    );
  }
  if (instancedTreeParts.canopyClumps.length > 0 || instancedTreeParts.umbrellaPads.length > 0) {
    const foliageMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: leafMaps.map || null,
      bumpMap: leafMaps.bumpMap || null,
      bumpScale: 0.011,
      roughness: 0.84,
      metalness: 0.02,
      envMapIntensity: 0.16,
    });
    addInstancedTreeBucket(instancedTreeParts.canopyClumps, createOrganicCanopyGeometry(0.145), foliageMat, true, true);
    addInstancedTreeBucket(instancedTreeParts.umbrellaPads, createUmbrellaCanopyGeometry(), foliageMat, true, true);
  }
  if (instancedTreeParts.blossomClumps.length > 0) {
    addInstancedTreeBucket(
      instancedTreeParts.blossomClumps,
      createOrganicCanopyGeometry(0.118),
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: leafMaps.map || null,
        bumpMap: leafMaps.bumpMap || null,
        bumpScale: 0.010,
        roughness: 0.74,
        metalness: 0.02,
        envMapIntensity: 0.18,
      }),
      true,
      true
    );
  }
  if (instancedTreeParts.palmFronds.length > 0) {
    addInstancedTreeBucket(
      instancedTreeParts.palmFronds,
      createPalmFrondGeometry(),
      new THREE.MeshStandardMaterial({
        map: leafMaps.map || null,
        bumpMap: leafMaps.bumpMap || null,
        bumpScale: 0.010,
        roughness: 0.78,
        metalness: 0.02,
        envMapIntensity: 0.16,
        side: THREE.DoubleSide,
      }),
      true,
      true
    );
  }
  if (instancedTreeParts.coniferTiers.length > 0) {
    const coniferGeo = applyStylizedCanopyShading(new THREE.ConeGeometry(0.118, 0.24, 8), {
      centerYOffset: -0.34,
      normalBlend: 0.78,
      bottomTint: [0.82, 1.00, 1.05],
      topTint: [1.22, 1.20, 0.92],
    });
    addInstancedTreeBucket(
      instancedTreeParts.coniferTiers,
      coniferGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: leafMaps.map || null,
        bumpMap: leafMaps.bumpMap || null,
        bumpScale: 0.010,
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.16,
      }),
      true,
      true
    );
  }
  root.add(canyonTreesGroup);

  // South Phase 4: isolated Los Dorados (Salón Comunal, Parque Los Dorados, 5 residential zones) + 2 SE infill zones
  const losDoradosGroup = buildLosDoradosDistrictGroup({ sidewalkY, nav });
  root.add(losDoradosGroup);

  if (scene) {
    scene.add(root);
    // Keep slender tiribiBambooFoliage (bFolMesh) visible alongside tiribiBambooCulms;
    // hide all procedural canyon tree & bush meshes when the 2022 GLB catalog swaps in.
    registerFloraGlbSwap({
      scene,
      proceduralMeshes: [canyonTreesGroup, ...canyonTreesGroup.children, rockInstMesh, bushInstMesh].filter(Boolean),
      entries: [...canyonTreeGlbEntries, ...bushGlbEntries, ...rockGlbEntries],
    });
  }

  function setTimeOfDay(mode) {
    const applyWaterColors = (deepHex, shallowHex, foamHex, skyHex, glintHex, sunX, sunY, sunZ, shimmer) => {
      for (const mat of [riverMat, tribWaterMat]) {
        mat.uniforms.uDeepColor.value.setHex(deepHex);
        mat.uniforms.uShallowColor.value.setHex(shallowHex);
        mat.uniforms.uFoamColor.value.setHex(foamHex);
        mat.uniforms.uSkyReflectColor.value.setHex(skyHex);
        mat.uniforms.uSunGlintColor.value.setHex(glintHex);
        mat.uniforms.uSunDir.value.set(sunX, sunY, sunZ).normalize();
        mat.uniforms.uShimmerStrength.value = shimmer;
      }
    };
    if (mode === "dusk") {
      applyWaterColors(0x28304d, 0x9e6358, 0xf6cfaf, 0xd98a6c, 0xffbe6b, -31, 10.5, 19, 0.96);
      nightWindowMat.emissiveIntensity = 1.4;
    } else if (mode === "night") {
      applyWaterColors(0x09162e, 0x173561, 0x90bce8, 0x224170, 0xc2deff, -18, 28, -20, 0.76);
      nightWindowMat.emissiveIntensity = 2.4;
    } else {
      applyWaterColors(clampAlbedoHex(0x165c5e), clampAlbedoHex(0x2fa69b), clampAlbedoHex(0xdff2ee), clampAlbedoHex(0x8bcbe2), clampAlbedoHex(0xfff0cc), 29, 22, 16, 0.72);
      nightWindowMat.emissiveIntensity = 0.0;
    }
  }

  function update(elapsed) {
    riverMat.uniforms.uTime.value = elapsed;
    tribWaterMat.uniforms.uTime.value = elapsed;
  }

  return {
    group: root,
    losDoradosGroup,
    setTimeOfDay,
    update,
  };
}
