import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import {
  ARPOZA_PARK_CENTER,
  AV66B_POCKET_CENTER,
  AV68_SLOPE,
  AV68_BOULEVARD_JUNCTION,
  BOSQUE_TRES_PARK_CENTER,
  BOULEVARD_END_ENTRANCE_HALF_WIDTH,
  RIO_TIRIBI_HALF_WIDTH,
  RIO_TIRIBI_POLYLINE,
  RUTA_207_BRIDGE_CENTER_X,
  RUTA_207_BRIDGE_CENTER_Z,
  RUTA_207_BRIDGE_LENGTH,
  RUTA_207_HALF_WIDTH,
  SAUCITOS_PARK_CENTER,
  TIRIBI_TRIBUTARY_CONFLUENCE,
  TIRIBI_TRIBUTARY_HALF_WIDTH,
  TIRIBI_TRIBUTARY_POLYLINE,
  createSeededRng,
  getAv68CenterZ,
  getRioTiribiCenterZ,
  getRuta207SectorCenterX,
  isInTiribiTributaryWater,
  isOnRuta207Bridge,
} from "./geometry.js";
import {
  buildNativeTreeParts,
  createFlaredTrunkGeometry,
  createOrganicCanopyGeometry,
  createPalmFrondGeometry,
  createUmbrellaCanopyGeometry,
  getLeafClusterMaps,
} from "./costaRicanFlora.js";
import { getBarkMaps } from "./proceduralTextures.js";

// =========================================================================
// SUNKEN RÍO TIRIBÍ CANYON, CORREDOR BIOLÓGICO, END-OF-BULEVAR C. 39 PLAZA
// (EXACT MATCH TO STREET VIEW 6.33.07), ENLARGED PERI • SAN ANTONIO +
// NEIGHBORING HOUSES, PARQUE CLAVELONES & OPEN CANYON PARQUE LOS SAUCITOS
// =========================================================================

const CANYON_DEPTH = 0.50; // River surface sits far below street/sidewalk level!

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
    float bankDist = abs(vUv.y - 0.5) * 2.0; // 0 center -> 1 shore
    float flowU = vUv.x * 16.0 - uTime * 0.72;
    float ripA = noise2(vec2(flowU * 1.4, vUv.y * 9.0 + uTime * 0.14));
    float ripB = noise2(vec2(flowU * 2.8 - uTime * 0.25, vUv.y * 16.0 - uTime * 0.11));
    float ripple = ripA * 0.58 + ripB * 0.42;

    float depthMix = smoothstep(0.16, 0.92, bankDist);
    vec3 col = mix(uDeepColor, uShallowColor, depthMix * 0.85 + ripple * 0.20);

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 2.4);
    col = mix(col, uSkyReflectColor, fresnel * 0.40);

    vec3 halfVec = normalize(uSunDir + viewDir);
    float spec = pow(max(dot(normalize(vec3((ripA - 0.5) * 0.35, 1.0, (ripB - 0.5) * 0.35)), halfVec), 0.0), 34.0);
    col += uSunGlintColor * spec * uShimmerStrength * (0.65 + 0.35 * ripple);

    float foamLine = smoothstep(0.76, 0.96, bankDist + (ripple - 0.5) * 0.18);
    float streak = smoothstep(0.73, 0.91, noise2(vec2(flowU * 3.1, vUv.y * 12.0)));
    col = mix(col, uFoamColor, foamLine * 0.48 + streak * 0.16);

    float edgeAlpha = 1.0 - smoothstep(0.88, 1.0, bankDist);
    gl_FragColor = vec4(col, 0.92 * edgeAlpha);
  }
`;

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

function createSignTexture(title, subtitle = "", bg = "#15803d", fg = "#ffffff", border = "#fde047") {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext("2d");

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = border;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 140);

  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (subtitle) {
    ctx.font = "bold 40px system-ui, sans-serif";
    ctx.fillText(title, 256, 62);
    ctx.font = "600 26px system-ui, sans-serif";
    ctx.fillStyle = border;
    ctx.fillText(subtitle, 256, 112);
  } else {
    ctx.font = "bold 44px system-ui, sans-serif";
    ctx.fillText(title, 256, 82);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAltoSignTexture() {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 128, 128);

  const cx = 64;
  const cy = 64;
  const r = 56;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = "#dc2626";
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = "#f8fafc";
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 36px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("ALTO", cx, cy + 2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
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

function buildYellowTubularPedestrianRail(group, ptsXZ, baseY, yellowMat) {
  const topCurvePts = ptsXZ.map(([x, z]) => new THREE.Vector3(x, baseY + 0.165, z));
  const midCurvePts = ptsXZ.map(([x, z]) => new THREE.Vector3(x, baseY + 0.092, z));
  const topCurve = new THREE.CatmullRomCurve3(topCurvePts, false, "catmullrom", 0.25);
  const midCurve = new THREE.CatmullRomCurve3(midCurvePts, false, "catmullrom", 0.25);

  const railSegs = Math.max(16, ptsXZ.length * 6);
  const topRail = new THREE.Mesh(new THREE.TubeGeometry(topCurve, railSegs, 0.011, 6, false), yellowMat);
  topRail.castShadow = true;
  group.add(topRail);

  const midRail = new THREE.Mesh(new THREE.TubeGeometry(midCurve, railSegs, 0.008, 6, false), yellowMat);
  midRail.castShadow = true;
  group.add(midRail);

  const totalLen = topCurve.getLength();
  const postCount = Math.max(5, Math.round(totalLen / 0.24) + 1);
  const postGeo = new THREE.CylinderGeometry(0.011, 0.012, 0.175, 6);
  for (let i = 0; i < postCount; i++) {
    const p = topCurve.getPoint(i / (postCount - 1));
    const post = new THREE.Mesh(postGeo, yellowMat);
    post.position.set(p.x, baseY + 0.0875, p.z);
    post.castShadow = true;
    group.add(post);
  }
}

function buildCanyonStaircase(group, x, topZ, bottomZ, topY, bottomY, width, stoneMat, timberMat) {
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

  // Sloped timber safety handrail along each side of the canyon stairs
  const slopeLen = Math.hypot(dz, dy);
  const slopeAng = Math.atan2(-dy, dz);
  for (const sx of [-width * 0.52, width * 0.52]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, slopeLen), timberMat);
    rail.position.set(x + sx, (topY + bottomY) * 0.5 + 0.16, (topZ + bottomZ) * 0.5);
    rail.rotation.x = slopeAng;
    group.add(rail);
    for (const pIdx of [0, 0.5, 1]) {
      const pz = THREE.MathUtils.lerp(topZ, bottomZ, pIdx);
      const py = THREE.MathUtils.lerp(topY, bottomY, pIdx);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.18, 6), timberMat);
      post.position.set(x + sx, py + 0.08, pz);
      group.add(post);
    }
  }
}

function buildSimpleParkedCar(colorHex, baseY, x, z, rotY) {
  const car = new THREE.Group();
  car.position.set(x, baseY, z);
  car.rotation.y = rotY;
  const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.2, metalness: 0.6 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.20), bodyMat);
  chassis.position.y = 0.085;
  chassis.castShadow = true;
  car.add(chassis);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.085, 0.18), glassMat);
  cabin.position.set(-0.02, 0.175, 0);
  cabin.castShadow = true;
  car.add(cabin);

  for (const wx of [-0.13, 0.13]) {
    for (const wz of [-0.095, 0.095]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 10), wheelMat);
      w.rotation.x = Math.PI * 0.5;
      w.position.set(wx, 0.04, wz);
      car.add(w);
    }
  }
  return car;
}

function buildCostaRicanHouse(group, x, z, baseY, w, d, h, wallHex, roofHex, rotY = 0) {
  const house = new THREE.Group();
  house.position.set(x, baseY, z);
  house.rotation.y = rotY;

  const wallMat = new THREE.MeshStandardMaterial({ color: wallHex, roughness: 0.86, metalness: 0.02 });
  const roofMat = new THREE.MeshStandardMaterial({ color: roofHex, roughness: 0.72, metalness: 0.16 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  body.position.y = h * 0.5;
  body.castShadow = true;
  body.receiveShadow = true;
  house.add(body);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.06, d + 0.08), roofMat);
  roof.position.y = h + 0.03;
  roof.castShadow = true;
  roof.receiveShadow = true;
  house.add(roof);

  // Subtle front window & door detail
  const door = new THREE.Mesh(new THREE.BoxGeometry(w * 0.22, h * 0.58, 0.02), trimMat);
  door.position.set(-w * 0.18, h * 0.29, -d * 0.5 - 0.005);
  house.add(door);

  const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.28, h * 0.30, 0.02), trimMat);
  win.position.set(w * 0.20, h * 0.52, -d * 0.5 - 0.005);
  house.add(win);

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
  sidewalkY = 1.148,
  nav = null,
}) {
  const root = new THREE.Group();
  root.name = "tiribiRiverSector";
  const rng = createSeededRng(20261218);

  const waterY = avgRoadY - CANYON_DEPTH;
  const bedY = waterY - 0.14;

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc2beb4, roughness: 0.90, metalness: 0.02 });
  const darkConcreteMat = new THREE.MeshStandardMaterial({ color: 0x6f6e67, roughness: 0.94, metalness: 0.02 });
  const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.86, metalness: 0.04 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.45, metalness: 0.65 });
  const yellowCurbMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.48, metalness: 0.08 });
  const yellowRailMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.25 });
  const greenBenchMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.65, metalness: 0.1 });
  const timberMat = new THREE.MeshStandardMaterial({ color: 0x7c4d29, roughness: 0.88, metalness: 0.02 });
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
  const segsU = 128;
  const up = new THREE.Vector3(0, 1, 0);

  // 1a) Sculpted earthen/rocky/mossy canyon trough plunging smoothly from sidewalkY down to bedY!
  // Cross-section profile [offsetFromCenter, heightY, r, g, b]
  const profile = [
    [-0.86, sidewalkY - 0.018, 0.15, 0.31, 0.12], // Tucked under north green rim
    [-0.60, sidewalkY - 0.024, 0.19, 0.27, 0.13], // North upper vegetated ledge
    [-0.46, waterY + 0.16,     0.25, 0.21, 0.14], // North upper earthen/rocky talud
    [-0.36, waterY + 0.02,     0.21, 0.19, 0.14], // North wet rocky bank shelf
    [-0.22, bedY + 0.02,       0.12, 0.15, 0.11], // North riverbed cobble shelf
    [ 0.00, bedY,              0.09, 0.13, 0.10], // Deep riverbed center
    [ 0.22, bedY + 0.02,       0.12, 0.15, 0.11], // South riverbed cobble shelf
    [ 0.36, waterY + 0.02,     0.21, 0.19, 0.14], // South wet rocky bank shelf
    [ 0.46, waterY + 0.16,     0.25, 0.21, 0.14], // South upper earthen/rocky talud
    [ 0.60, sidewalkY - 0.024, 0.19, 0.27, 0.13], // South upper vegetated ledge
    [ 0.86, sidewalkY - 0.018, 0.15, 0.31, 0.12], // Tucked under south green rim
  ];
  const profN = profile.length;
  const cPos = new Float32Array((segsU + 1) * profN * 3);
  const cCol = new Float32Array((segsU + 1) * profN * 3);
  const cIdx = [];
  const confluenceX = TIRIBI_TRIBUTARY_CONFLUENCE.x;

  for (let ui = 0; ui <= segsU; ui++) {
    const u = ui / segsU;
    const p = riverCurve.getPoint(u);
    const tangent = riverCurve.getTangent(u).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const mottle = Math.sin(u * 46.0) * 0.032 + Math.cos(u * 19.0) * 0.018;

    // Smoothly carve open the south canyon wall right at the tributary "Y" confluence
    // so there is ZERO earthen wall blocking the mouth of the tributary creek!
    const distConfX = Math.abs(p.x - confluenceX);
    const confOpen = distConfX < 0.62 ? Math.pow(Math.cos((distConfX / 0.62) * Math.PI * 0.5), 1.6) : 0;

    for (let pi = 0; pi < profN; pi++) {
      const [off, basePy, r, g, b] = profile[pi];
      let py = basePy;
      if (off > 0.20 && confOpen > 0) {
        py = THREE.MathUtils.lerp(basePy, bedY + 0.01, confOpen);
      }
      const idx = ui * profN + pi;
      cPos[idx * 3] = p.x + normal.x * off;
      cPos[idx * 3 + 1] = py;
      cPos[idx * 3 + 2] = p.z + normal.z * off;
      cCol[idx * 3] = Math.max(0, r + mottle * 0.6);
      cCol[idx * 3 + 1] = Math.max(0, g + mottle);
      cCol[idx * 3 + 2] = Math.max(0, b + mottle * 0.4);
    }
  }
  for (let ui = 0; ui < segsU; ui++) {
    for (let pi = 0; pi < profN - 1; pi++) {
      const a = ui * profN + pi;
      const b = a + 1;
      const c = (ui + 1) * profN + pi;
      const d = c + 1;
      cIdx.push(a, c, b, b, c, d);
    }
  }
  const canyonGeo = new THREE.BufferGeometry();
  canyonGeo.setAttribute("position", new THREE.BufferAttribute(cPos, 3));
  canyonGeo.setAttribute("color", new THREE.BufferAttribute(cCol, 3));
  canyonGeo.setIndex(cIdx);
  canyonGeo.computeVertexNormals();
  const canyonMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const canyonMesh = new THREE.Mesh(canyonGeo, canyonMat);
  canyonMesh.name = "rioTiribiCanyon";
  canyonMesh.receiveShadow = true;
  root.add(canyonMesh);

  // 1b) Animated reflective water ribbon resting DEEP inside the Río Tiribí canyon gorge!
  const segsV = 6;
  const rPos = new Float32Array((segsU + 1) * (segsV + 1) * 3);
  const rUv = new Float32Array((segsU + 1) * (segsV + 1) * 2);
  const rIdx = [];

  for (let ui = 0; ui <= segsU; ui++) {
    const u = ui / segsU;
    const p = riverCurve.getPoint(u);
    const tangent = riverCurve.getTangent(u).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const halfW = RIO_TIRIBI_HALF_WIDTH - 0.10; // Fits strictly inside the sloped rocky canyon walls

    for (let vi = 0; vi <= segsV; vi++) {
      const v = vi / segsV;
      const offset = (v - 0.5) * 2.0 * halfW;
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
      rIdx.push(a, c, b, b, c, d);
    }
  }
  const riverGeo = new THREE.BufferGeometry();
  riverGeo.setAttribute("position", new THREE.BufferAttribute(rPos, 3));
  riverGeo.setAttribute("uv", new THREE.BufferAttribute(rUv, 2));
  riverGeo.setIndex(rIdx);
  riverGeo.computeVertexNormals();

  const riverMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(0x16362e) },
      uShallowColor: { value: new THREE.Color(0x365b4a) },
      uFoamColor: { value: new THREE.Color(0xdce9e2) },
      uSkyReflectColor: { value: new THREE.Color(0x88b4c4) },
      uSunGlintColor: { value: new THREE.Color(0xfff1d0) },
      uSunDir: { value: new THREE.Vector3(24, 30, 16).normalize() },
      uShimmerStrength: { value: 0.80 },
    },
    vertexShader: TIRIBI_WATER_VERTEX,
    fragmentShader: TIRIBI_WATER_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  const riverMesh = new THREE.Mesh(riverGeo, riverMat);
  riverMesh.name = "rioTiribiWater";
  riverMesh.renderOrder = 2;
  root.add(riverMesh);

  // 1c) Secondary Tributary Creek ("Quebrada Afluente") canyon & water ribbon behind grey warehouse
  //     Flowing from SW/S -> west/NW flank of grey warehouse -> clean "Y" confluence with Río Tiribí
  const tribPts = TIRIBI_TRIBUTARY_POLYLINE.map(([x, z]) => new THREE.Vector3(x, waterY, z));
  const tribCurve = new THREE.CatmullRomCurve3(tribPts);
  const tribSegsU = 44;
  const tribProfile = [
    [-0.54, sidewalkY - 0.018, 0.15, 0.31, 0.12], // West vegetated canyon rim
    [-0.38, sidewalkY - 0.024, 0.19, 0.27, 0.13], // West upper ledge
    [-0.29, waterY + 0.14,     0.25, 0.21, 0.14], // West earthen/rocky talud
    [-0.22, waterY + 0.015,    0.20, 0.18, 0.13], // West wet rocky shore
    [ 0.00, bedY + 0.004,      0.09, 0.13, 0.10], // Creek riverbed center
    [ 0.22, waterY + 0.015,    0.20, 0.18, 0.13], // East wet rocky shore
    [ 0.29, waterY + 0.14,     0.25, 0.21, 0.14], // East earthen/rocky talud
    [ 0.38, sidewalkY - 0.024, 0.19, 0.27, 0.13], // East upper ledge
    [ 0.54, sidewalkY - 0.018, 0.15, 0.31, 0.12], // East vegetated canyon rim
  ];
  const tribProfN = tribProfile.length;
  const tcPos = new Float32Array((tribSegsU + 1) * tribProfN * 3);
  const tcCol = new Float32Array((tribSegsU + 1) * tribProfN * 3);
  const tcIdx = [];

  for (let ui = 0; ui <= tribSegsU; ui++) {
    const u = ui / tribSegsU;
    const p = tribCurve.getPoint(u);
    const tangent = tribCurve.getTangent(u).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const mottle = Math.sin(u * 28.0) * 0.028;
    // Smoothly drop the tributary rim into Río Tiribí's riverbed at the Y-confluence (u > 0.84)
    // so there are zero floating walls or seams inside the main river channel!
    const mouthBlend = u > 0.84 ? Math.min(1, (u - 0.84) / 0.14) : 0;
    const mouthFlare = 1.0 + mouthBlend * 0.22;

    for (let pi = 0; pi < tribProfN; pi++) {
      const [off, basePy, r, g, b] = tribProfile[pi];
      const py = THREE.MathUtils.lerp(basePy, bedY + 0.005, mouthBlend);
      const idx = ui * tribProfN + pi;
      tcPos[idx * 3] = p.x + normal.x * off * mouthFlare;
      tcPos[idx * 3 + 1] = py;
      tcPos[idx * 3 + 2] = p.z + normal.z * off * mouthFlare;
      tcCol[idx * 3] = Math.max(0, r + mottle * 0.5);
      tcCol[idx * 3 + 1] = Math.max(0, g + mottle);
      tcCol[idx * 3 + 2] = Math.max(0, b + mottle * 0.4);
    }
  }
  for (let ui = 0; ui < tribSegsU; ui++) {
    for (let pi = 0; pi < tribProfN - 1; pi++) {
      const a = ui * tribProfN + pi;
      const b = a + 1;
      const c = (ui + 1) * tribProfN + pi;
      const d = c + 1;
      tcIdx.push(a, c, b, b, c, d);
    }
  }
  const tribCanyonGeo = new THREE.BufferGeometry();
  tribCanyonGeo.setAttribute("position", new THREE.BufferAttribute(tcPos, 3));
  tribCanyonGeo.setAttribute("color", new THREE.BufferAttribute(tcCol, 3));
  tribCanyonGeo.setIndex(tcIdx);
  tribCanyonGeo.computeVertexNormals();
  const tribCanyonMesh = new THREE.Mesh(tribCanyonGeo, canyonMat);
  tribCanyonMesh.name = "tiribiTributaryCanyon";
  tribCanyonMesh.receiveShadow = true;
  root.add(tribCanyonMesh);

  // Tributary water ribbon (seated 2mm below main river waterY with renderOrder=1 so zero z-fighting at Y-confluence!)
  const tribSegsV = 4;
  const twPos = new Float32Array((tribSegsU + 1) * (tribSegsV + 1) * 3);
  const twUv = new Float32Array((tribSegsU + 1) * (tribSegsV + 1) * 2);
  const twIdx = [];
  for (let ui = 0; ui <= tribSegsU; ui++) {
    const u = ui / tribSegsU;
    // Terminate right inside the south half of Río Tiribí's water ribbon for a seamless liquid join
    const p = tribCurve.getPoint(u * 0.985);
    const tangent = tribCurve.getTangent(u * 0.985).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const mouthWiden = u > 0.85 ? 1.0 + ((u - 0.85) / 0.15) * 0.35 : 1.0;
    const halfW = (TIRIBI_TRIBUTARY_HALF_WIDTH - 0.06) * mouthWiden;

    for (let vi = 0; vi <= tribSegsV; vi++) {
      const v = vi / tribSegsV;
      const offset = (v - 0.5) * 2.0 * halfW;
      const idx = ui * (tribSegsV + 1) + vi;
      twPos[idx * 3] = p.x + normal.x * offset;
      twPos[idx * 3 + 1] = waterY - 0.002;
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
      twIdx.push(a, c, b, b, c, d);
    }
  }
  const tribWaterGeo = new THREE.BufferGeometry();
  tribWaterGeo.setAttribute("position", new THREE.BufferAttribute(twPos, 3));
  tribWaterGeo.setAttribute("uv", new THREE.BufferAttribute(twUv, 2));
  tribWaterGeo.setIndex(twIdx);
  tribWaterGeo.computeVertexNormals();
  const tribWaterMesh = new THREE.Mesh(tribWaterGeo, riverMat);
  tribWaterMesh.name = "tiribiTributaryWater";
  tribWaterMesh.renderOrder = 1;
  root.add(tribWaterMesh);

  // 1d) Instanced mossy boulders & riverbed cobbles along BOTH Río Tiribí and the tributary creek
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x5d645b, roughness: 0.94, metalness: 0.02 });
  const rockGeo = new THREE.DodecahedronGeometry(0.11, 0);
  const rockInstances = [];
  const rockDummy = new THREE.Object3D();
  const pushRock = (x, y, z, sx, sy, sz, colHex) => {
    rockDummy.position.set(x, y, z);
    rockDummy.rotation.set(rng() * 0.6, rng() * Math.PI * 2, rng() * 0.6);
    rockDummy.scale.set(sx, sy, sz);
    rockDummy.updateMatrix();
    rockInstances.push({ matrix: rockDummy.matrix.clone(), color: colHex });
  };
  const rockPalette = [0x5c645a, 0x4b5549, 0x365531, 0x6b6a60, 0x3e4c3a];

  // Río Tiribí shore boulders & emerging riverbed stones
  for (let wx = -16.4; wx <= 10.6; wx += 0.44) {
    const rz = getRioTiribiCenterZ(wx);
    for (const side of [-1, 1]) {
      if (side === 1 && Math.abs(wx - confluenceX) < 0.56) continue; // Keep Y-confluence mouth open
      if (rng() < 0.16) continue;
      const rx = wx + (rng() - 0.5) * 0.28;
      const bz = rz + side * (0.28 + rng() * 0.16);
      const sc = 0.62 + rng() * 0.95;
      pushRock(rx, waterY + 0.015 * sc, bz, sc * 1.28, sc * 0.62, sc, rockPalette[Math.floor(rng() * rockPalette.length)]);
    }
    // Mid-stream river cobbles partially emerging from the water
    if (rng() < 0.55) {
      const mx = wx + (rng() - 0.5) * 0.24;
      const mz = rz + (rng() - 0.5) * 0.34;
      const sc = 0.42 + rng() * 0.55;
      pushRock(mx, waterY - 0.015, mz, sc * 1.2, sc * 0.45, sc * 0.95, rockPalette[Math.floor(rng() * rockPalette.length)]);
    }
  }

  // Tributary creek shore boulders & riverbed cobbles
  for (let i = 1; i < 24; i++) {
    const u = i / 24;
    const p = tribCurve.getPoint(u * 0.94);
    const tangent = tribCurve.getTangent(u * 0.94).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    for (const side of [-1, 1]) {
      if (rng() < 0.18) continue;
      const off = side * (0.17 + rng() * 0.10);
      const sc = 0.48 + rng() * 0.68;
      pushRock(
        p.x + normal.x * off,
        waterY + 0.012 * sc,
        p.z + normal.z * off,
        sc * 1.2,
        sc * 0.58,
        sc,
        rockPalette[Math.floor(rng() * rockPalette.length)]
      );
    }
    if (rng() < 0.52) {
      const off = (rng() - 0.5) * 0.18;
      const sc = 0.34 + rng() * 0.42;
      pushRock(
        p.x + normal.x * off,
        waterY - 0.018,
        p.z + normal.z * off,
        sc * 1.1,
        sc * 0.42,
        sc,
        rockPalette[Math.floor(rng() * rockPalette.length)]
      );
    }
  }

  if (rockInstances.length > 0) {
    const rockInstMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockInstances.length);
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
  const treeDummy = new THREE.Object3D();
  const partDummy = new THREE.Object3D();
  const treeWorldMat = new THREE.Matrix4();

  function queueBambooClump(cx, baseY, cz, scale = 1.0) {
    const culms = 5 + Math.floor(rng() * 4);
    for (let c = 0; c < culms; c++) {
      const ang = (c / culms) * Math.PI * 2 + rng() * 0.55;
      const rad = 0.04 + rng() * 0.11 * scale;
      const h = (0.52 + rng() * 0.36) * scale;
      const lean = 0.14 + rng() * 0.22;
      const bx = cx + Math.cos(ang) * rad;
      const bz = cz + Math.sin(ang) * rad;

      partDummy.position.set(bx + Math.cos(ang) * h * lean * 0.35, baseY + h * 0.46, bz + Math.sin(ang) * h * lean * 0.35);
      partDummy.rotation.set(Math.sin(ang) * lean, ang, -Math.cos(ang) * lean);
      partDummy.scale.set(0.015 * scale, h, 0.015 * scale);
      partDummy.updateMatrix();
      bambooCulmInstances.push({
        matrix: partDummy.matrix.clone(),
        color: rng() < 0.5 ? 0x6b8e32 : 0x7da13c,
      });

      // Feathery upper bamboo foliage clusters arching toward the river canyon
      const tipX = bx + Math.cos(ang) * h * lean * 0.85;
      const tipY = baseY + h * 0.86;
      const tipZ = bz + Math.sin(ang) * h * lean * 0.85;
      partDummy.position.set(tipX, tipY, tipZ);
      partDummy.rotation.set(rng() * 0.4, rng() * Math.PI * 2, rng() * 0.4);
      const fs = (0.14 + rng() * 0.09) * scale;
      partDummy.scale.set(fs * 1.45, fs * 0.85, fs * 1.25);
      partDummy.updateMatrix();
      bambooFoliageInstances.push({
        matrix: partDummy.matrix.clone(),
        color: rng() < 0.55 ? 0x2d6d2c : 0x3f8a36,
      });
    }
  }

  function queueRiparianBush(bx, by, bz, sx, sy, sz) {
    partDummy.position.set(bx, by, bz);
    partDummy.rotation.set(0, rng() * Math.PI * 2, 0);
    partDummy.scale.set(sx, sy, sz);
    partDummy.updateMatrix();
    bushInstances.push({
      matrix: partDummy.matrix.clone(),
      color: rng() < 0.5 ? 0x1d4d24 : 0x2d6d30,
    });
  }

  function queueCanyonTree(speciesId, scale, rotY, localX, localY, localZ, parentMatrix = null) {
    const treeRng = createSeededRng(Math.floor(Math.abs(rotY * 1000) + scale * 317));
    const parts = buildNativeTreeParts({ x: 0, y: 0, z: 0, species: speciesId, scale, rotY }, treeRng);

    treeDummy.position.set(localX, localY, localZ);
    treeDummy.rotation.set(0, 0, 0);
    treeDummy.scale.set(1, 1, 1);
    treeDummy.updateMatrix();
    if (parentMatrix) {
      treeWorldMat.multiplyMatrices(parentMatrix, treeDummy.matrix);
    } else {
      treeWorldMat.copy(treeDummy.matrix);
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

  const corridorSpecies = ["higueron", "guanacaste", "roble_sabana", "palma_real"];

  for (let wx = -16.6; wx <= 10.6; wx += 0.72) {
    const rz = getRioTiribiCenterZ(wx);
    // North canyon rim trees & bamboo (leave clean openings ONLY for the 3 river staircases & Ruta 207 bridge!)
    const inNorthGap =
      Math.abs(wx - -1.42) < 0.62 ||
      Math.abs(wx - -10.15) < 0.68 ||
      Math.abs(wx - 6.02) < 0.55 ||
      (wx > 4.9 && wx < 6.45);
    if (!inNorthGap) {
      const txN = wx + (rng() - 0.5) * 0.24;
      const tzN = rz - RIO_TIRIBI_HALF_WIDTH - 0.26 - rng() * 0.20;
      if (!isOnRuta207Bridge(txN, tzN, 0.38)) {
        const spN = corridorSpecies[Math.floor(rng() * corridorSpecies.length)];
        queueCanyonTree(spN, 0.96 + rng() * 0.28, rng() * Math.PI * 2, txN, sidewalkY - 0.01, tzN);
      }
      if (rng() > 0.28) {
        const bxN = wx + (rng() - 0.5) * 0.26;
        const bzN = rz - RIO_TIRIBI_HALF_WIDTH - 0.04;
        if (!isOnRuta207Bridge(bxN, bzN, 0.28)) {
          queueBambooClump(bxN, sidewalkY - 0.14, bzN, 0.85 + rng() * 0.45);
        }
      }
    }

    // Lush riverbank shrubs overhanging the upper north canyon wall
    if (!inNorthGap && rng() > 0.16) {
      const sxN = wx + (rng() - 0.5) * 0.26;
      const szN = rz - RIO_TIRIBI_HALF_WIDTH - 0.05;
      if (!isOnRuta207Bridge(sxN, szN, 0.25)) {
        queueRiparianBush(sxN, sidewalkY - 0.06, szN, 1.35, 0.82, 1.05);
      }
    }

    // South canyon rim gallery forest + bamboo (leave clean opening for Ruta 207 bridge AND tributary "Y" mouth!)
    const inSouthMouthGap = Math.abs(wx - confluenceX) < 0.58;
    const onBridgeGap = wx > 4.35 && wx < 6.65;
    if (!onBridgeGap && !inSouthMouthGap) {
      const txS = wx + (rng() - 0.5) * 0.26;
      const tzS = rz + RIO_TIRIBI_HALF_WIDTH + 0.24 + rng() * 0.22;
      if (!isOnRuta207Bridge(txS, tzS, 0.42) && !isInTiribiTributaryWater(txS, tzS, 0.22)) {
        const spS = corridorSpecies[Math.floor(rng() * corridorSpecies.length)];
        queueCanyonTree(spS, 1.06 + rng() * 0.30, rng() * Math.PI * 2, txS, sidewalkY - 0.01, tzS);
      }

      if (rng() > 0.24) {
        const bxS = wx + (rng() - 0.5) * 0.28;
        const bzS = rz + RIO_TIRIBI_HALF_WIDTH + 0.05;
        if (!isOnRuta207Bridge(bxS, bzS, 0.32) && !isInTiribiTributaryWater(bxS, bzS, 0.18)) {
          queueBambooClump(bxS, sidewalkY - 0.14, bzS, 0.90 + rng() * 0.45);
        }
      }

      // Compact second biological corridor canopy row hugging the south rim
      if ((wx < -1.8 || wx > 5.0) && rng() > 0.24) {
        const txS2 = wx + (rng() - 0.5) * 0.34;
        const tzS2 = rz + RIO_TIRIBI_HALF_WIDTH + 0.60 + rng() * 0.24;
        if (!isOnRuta207Bridge(txS2, tzS2, 0.45) && !isInTiribiTributaryWater(txS2, tzS2, 0.24)) {
          const spS2 = corridorSpecies[Math.floor(rng() * corridorSpecies.length)];
          queueCanyonTree(spS2, 1.06 + rng() * 0.28, rng() * Math.PI * 2, txS2, sidewalkY - 0.01, tzS2);
        }
      }
      if (rng() > 0.14) {
        const sxS = wx + (rng() - 0.5) * 0.26;
        const szS = rz + RIO_TIRIBI_HALF_WIDTH + 0.06;
        if (!isOnRuta207Bridge(sxS, szS, 0.28) && !isInTiribiTributaryWater(sxS, szS, 0.16)) {
          queueRiparianBush(sxS, sidewalkY - 0.06, szS, 1.38, 0.84, 1.08);
        }
      }
    }
  }

  // Dense riparian bamboo, shrubs & gallery trees hugging BOTH banks of the tributary creek behind the grey warehouse
  for (let i = 1; i <= 11; i++) {
    const u = i / 12;
    const p = tribCurve.getPoint(u * 0.90);
    const tangent = tribCurve.getTangent(u * 0.90).normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, up).normalize();

    // West bank (-normal): thick biological corridor trees + bamboo + bushes
    const wxT = p.x - normal.x * (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.34 + rng() * 0.16);
    const wzT = p.z - normal.z * (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.34 + rng() * 0.16);
    queueCanyonTree(corridorSpecies[Math.floor(rng() * corridorSpecies.length)], 0.95 + rng() * 0.25, rng() * Math.PI * 2, wxT, sidewalkY - 0.01, wzT);
    queueBambooClump(
      p.x - normal.x * (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.08),
      sidewalkY - 0.12,
      p.z - normal.z * (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.08),
      0.80 + rng() * 0.36
    );
    queueRiparianBush(
      p.x - normal.x * (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.05),
      sidewalkY - 0.06,
      p.z - normal.z * (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.05),
      1.18,
      0.74,
      0.95
    );

    // East bank (+normal, between creek and grey warehouse west wall): bamboo + shrubs + trees where clear of warehouse
    const exB = p.x + normal.x * (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.08);
    const ezB = p.z + normal.z * (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.08);
    if (rng() > 0.20) {
      queueBambooClump(exB, sidewalkY - 0.12, ezB, 0.72 + rng() * 0.32);
    }
    queueRiparianBush(exB, sidewalkY - 0.06, ezB, 1.05, 0.68, 0.88);
    if (u > 0.68 || u < 0.24) {
      const exT = p.x + normal.x * (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.30);
      const ezT = p.z + normal.z * (TIRIBI_TRIBUTARY_HALF_WIDTH + 0.30);
      queueCanyonTree(corridorSpecies[Math.floor(rng() * corridorSpecies.length)], 0.86 + rng() * 0.22, rng() * Math.PI * 2, exT, sidewalkY - 0.01, ezT);
    }
  }

  // Mount instanced bamboo culms, bamboo foliage, and riparian bushes
  if (bambooCulmInstances.length > 0) {
    const culmMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.75, 1.0, 1.0, 5),
      new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.04 }),
      bambooCulmInstances.length
    );
    culmMesh.name = "tiribiBambooCulms";
    culmMesh.castShadow = true;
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
  if (bambooFoliageInstances.length > 0) {
    const bFolMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1.0, 0),
      new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.02 }),
      bambooFoliageInstances.length
    );
    bFolMesh.name = "tiribiBambooFoliage";
    bFolMesh.castShadow = true;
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
  if (bushInstances.length > 0) {
    const bushInstMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.16, 0),
      new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.01 }),
      bushInstances.length
    );
    bushInstMesh.name = "tiribiRiparianBushes";
    bushInstMesh.castShadow = true;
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
    new THREE.MeshStandardMaterial({ color: 0x303740, roughness: 0.85, metalness: 0.04 })
  );
  bridgeDeck.position.y = -0.042;
  bridgeDeck.receiveShadow = true;
  bridgeDeck.castShadow = true;
  bridgeGroup.add(bridgeDeck);

  // Deep concrete abutment piers descending from the bridge straight down into the canyon riverbed!
  const pierH = CANYON_DEPTH + 0.24;
  for (const pz of [-0.62, 0.62]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(deckW * 0.92, pierH, 0.22), darkConcreteMat);
    pier.position.set(0, -pierH * 0.5 - 0.04, pz);
    pier.castShadow = true;
    bridgeGroup.add(pier);
  }

  // Low grey concrete bridge railings (square concrete posts + continuous grey concrete top beam)
  // Positioned strictly outside the ±RUTA_207_HALF_WIDTH asphalt lanes without invading lanes or sidewalks
  const bridgeConcreteMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.88, metalness: 0.03 });
  const bridgeRailBeamMat = new THREE.MeshStandardMaterial({ color: 0xa8aeb6, roughness: 0.84, metalness: 0.04 });
  const postGeoBridge = new THREE.BoxGeometry(0.052, 0.11, 0.052);
  const railOffsetX = RUTA_207_HALF_WIDTH + 0.115;

  for (const side of [-1, 1]) {
    // Raised grey concrete curb / narrow pedestrian ledge along bridge edge
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.055, deckLen), bridgeConcreteMat);
    curb.position.set(side * (RUTA_207_HALF_WIDTH + 0.075), 0.025, 0);
    curb.castShadow = true;
    curb.receiveShadow = true;
    bridgeGroup.add(curb);

    // Continuous grey concrete upper beam resting atop the square posts
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.046, deckLen), bridgeRailBeamMat);
    railTop.position.set(side * railOffsetX, 0.165, 0);
    railTop.castShadow = true;
    railTop.receiveShadow = true;
    bridgeGroup.add(railTop);

    // Evenly spaced square grey concrete posts along both sides of the bridge
    for (let pz = -0.84; pz <= 0.85; pz += 0.336) {
      const post = new THREE.Mesh(postGeoBridge, bridgeConcreteMat);
      post.position.set(side * railOffsetX, 0.095, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      bridgeGroup.add(post);
    }
  }
  root.add(bridgeGroup);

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
  const lotGrassMat = new THREE.MeshStandardMaterial({
    color: 0x2a6627,
    roughness: 0.94,
    metalness: 0.01,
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
  // Subtle green yard pads beneath/around the lots flush with sidewalkY
  const eastYard = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.018, 1.18), lotGrassMat);
  eastYard.position.set(entranceHalfW + swW + 0.68, -0.009, 0.72);
  eastYard.receiveShadow = true;
  bulevarEnd.add(eastYard);
  const westYard = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.018, 1.18), lotGrassMat);
  westYard.position.set(-(entranceHalfW + swW + 0.50), -0.009, 0.72);
  westYard.receiveShadow = true;
  bulevarEnd.add(westYard);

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
  queueCanyonTree("guanacaste", 1.28, 0.42, 0.0, roadLocalY + 0.036, 0.84, bulevarEnd.matrix);

  const signPostMat = timberMat;
  for (const dx of [-0.06, 0.06]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.008, 0.20, 6), signPostMat);
    p.position.set(dx, roadLocalY + 0.10, 0.72);
    bulevarEnd.add(p);
  }
  const municipalTex = createSignTexture("NO TIRAR DESECHOS", "MUNI. SAN JOSÉ", "#1e293b", "#fde047", "#f8fafc");
  const municipalSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.20, 0.075, 0.014),
    new THREE.MeshStandardMaterial({ map: municipalTex || null, color: municipalTex ? 0xffffff : 0x1e293b, roughness: 0.6 })
  );
  municipalSign.position.set(0.0, roadLocalY + 0.20, 0.72);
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
  buildCanyonStaircase(root, bulevarStairX, bulevarStairTopZ, bulevarStairBotZ, sidewalkY, waterY + 0.06, 0.42, stoneStairMat, timberMat);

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
  // 5) ENLARGED PERI • SAN ANTONIO SUPERMARKET + NEIGHBORING HOUSES
  //    (Matching Google Maps 6.35.14 scale & context!)
  // ------------------------------------------------------------------
  const periGroup = new THREE.Group();
  periGroup.name = "periSanAntonio";
  const periWallMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.85, metalness: 0.04 });
  const periOrangeRoofTex = createRibbedTerracottaRoofTexture();
  const periOrangeRoofMat = new THREE.MeshStandardMaterial({
    map: periOrangeRoofTex || null,
    color: periOrangeRoofTex ? 0xffffff : 0xd95b2b,
    roughness: 0.72,
    metalness: 0.18,
  });
  const periWhiteRoofMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.76, metalness: 0.12 });
  const periHvacMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.55, metalness: 0.45 });

  // 5a) Enlarged main corrugated terracotta-orange warehouse roof (2.95 × 4.10)
  const mainW = 2.95;
  const mainD = 4.10;
  const mainH = 0.72;
  const mainX = 0.25;
  const mainZ = 15.80;
  const mainBody = new THREE.Mesh(
    new THREE.BoxGeometry(mainW, mainH, mainD),
    [periWallMat, periWallMat, periOrangeRoofMat, concreteMat, periWallMat, periWallMat]
  );
  mainBody.position.set(mainX, sidewalkY + mainH * 0.5, mainZ);
  mainBody.rotation.y = -0.14;
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  periGroup.add(mainBody);

  const mainParapet = new THREE.Mesh(
    new THREE.BoxGeometry(mainW + 0.08, 0.08, mainD + 0.08),
    new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.75, metalness: 0.15 })
  );
  mainParapet.position.set(mainX, sidewalkY + mainH + 0.02, mainZ);
  mainParapet.rotation.y = -0.14;
  const orangeCap = new THREE.Mesh(new THREE.PlaneGeometry(mainW - 0.06, mainD - 0.06), periOrangeRoofMat);
  orangeCap.rotation.x = -Math.PI * 0.5;
  orangeCap.rotation.z = -0.14;
  orangeCap.position.set(mainX, sidewalkY + mainH + 0.066, mainZ);
  periGroup.add(mainParapet, orangeCap);

  // 5b) Enlarged crisp white commercial L-wing wrapping north/east edge facing parking lot & Ruta 207
  const wingW = 3.10;
  const wingD = 1.32;
  const wingH = 0.62;
  const wingX = 2.75;
  const wingZ = 14.32;
  const wingMesh = new THREE.Mesh(
    new THREE.BoxGeometry(wingW, wingH, wingD),
    [periWallMat, periWallMat, periWhiteRoofMat, concreteMat, periWallMat, periWallMat]
  );
  wingMesh.position.set(wingX, sidewalkY + wingH * 0.5, wingZ);
  wingMesh.rotation.y = -0.14;
  wingMesh.castShadow = true;
  wingMesh.receiveShadow = true;
  periGroup.add(wingMesh);

  // Rooftop HVAC & skylight units
  for (let i = 0; i < 6; i++) {
    const hvac = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.09, 0.20), periHvacMat);
    hvac.position.set(1.62 + i * 0.44, sidewalkY + wingH + 0.045, 14.16 + i * 0.06);
    hvac.rotation.y = -0.14;
    periGroup.add(hvac);
  }

  // Bold blue/white PERI • SAN ANTONIO storefront sign
  const periSignTex = createSignTexture("PERI • SAN ANTONIO", "SUPERMERCADO", "#0369a1", "#ffffff", "#facc15");
  const periSign = new THREE.Mesh(
    new THREE.BoxGeometry(1.42, 0.28, 0.06),
    new THREE.MeshStandardMaterial({ map: periSignTex || null, color: periSignTex ? 0xffffff : 0x0369a1, roughness: 0.45 })
  );
  periSign.position.set(2.68, sidewalkY + 0.50, 14.96);
  periSign.rotation.y = -0.14;
  periGroup.add(periSign);

  // Expanded parking bay lines & customer cars
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.72 });
  for (let i = 0; i < 7; i++) {
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.46), lineMat);
    stripe.rotation.x = -Math.PI * 0.5;
    stripe.rotation.z = -0.14;
    stripe.position.set(1.68 + i * 0.34, sidewalkY + 0.012, 15.55 + i * 0.05);
    periGroup.add(stripe);
  }
  const lotCars = [
    [0xe11d48, 1.84, 15.58, 1.42],
    [0xe2e8f0, 2.52, 15.68, 1.42],
    [0x2563eb, 2.18, 16.52, 1.42],
    [0xfacc15, 2.86, 15.92, 1.42],
    [0x16a34a, 3.22, 16.38, 1.42],
    [0x64748b, 1.98, 17.12, 1.42],
    [0xf97316, 2.66, 17.28, 1.42],
  ];
  for (const [col, cx, cz, ry] of lotCars) {
    periGroup.add(buildSimpleParkedCar(col, sidewalkY, cx, cz, ry));
  }
  root.add(periGroup);

  // 5c) Neighboring buildings & residential houses flanking Peri • San Antonio
  //     (Grey warehouse hall contiguous west of Peri + southern row; 5 invasive houses over
  //      Río Tiribí bank & tributary creek west/NW of the grey warehouse removed in Phase 1!)
  const frontHousesGroup = new THREE.Group();
  frontHousesGroup.name = "periSurroundingNeighborhood";
  buildCostaRicanHouse(frontHousesGroup, -2.55, 16.10, sidewalkY, 1.85, 2.65, 0.62, 0xe2e8f0, 0x94a3b8, -0.16);
  buildCostaRicanHouse(frontHousesGroup, -2.10, 18.05, sidewalkY, 0.85, 0.65, 0.40, 0xf1f5f9, 0x78350f, -0.15);
  buildCostaRicanHouse(frontHousesGroup, -0.82, 18.18, sidewalkY, 0.78, 0.64, 0.38, 0xfef9c3, 0xb91c1c, -0.14);
  buildCostaRicanHouse(frontHousesGroup, 0.18, 18.30, sidewalkY, 0.74, 0.62, 0.36, 0xecfdf5, 0x9a3412, -0.14);
  buildCostaRicanHouse(frontHousesGroup, 1.15, 18.42, sidewalkY, 0.76, 0.62, 0.38, 0xf1f5f9, 0x15803d, -0.14);
  root.add(frontHousesGroup);

  // ------------------------------------------------------------------
  // 6) PARQUE LOS CLAVELONES (west end of Av. 68, absorbing former C. 35 stub + river stairs!)
  // ------------------------------------------------------------------
  const clavGroup = new THREE.Group();
  clavGroup.name = "parqueLosClavelones";
  buildChainLinkFenceSpan(clavGroup, -11.05, 7.98, -9.22, 8.26, sidewalkY, 0.24, postMat, fenceMeshMat);

  const clavSignTex = createSignTexture("PARQUE LOS CLAVELONES", "BARRIO EL BOSQUE", "#f8fafc", "#14532d", "#16a34a");
  const clavSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, 0.17, 0.024),
    new THREE.MeshStandardMaterial({ map: clavSignTex || null, color: clavSignTex ? 0xffffff : 0xf8fafc, roughness: 0.45 })
  );
  clavSign.position.set(-10.18, sidewalkY + 0.26, 8.08);
  clavSign.rotation.y = 0.15;
  clavGroup.add(clavSign);
  for (const sx of [-0.22, 0.22]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.28, 6), postMat);
    p.position.set(-10.18 + sx, sidewalkY + 0.14, 8.08);
    clavGroup.add(p);
  }

  const gateMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.65 });
  const deadEndGate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.68), gateMat);
  deadEndGate.position.set(-10.88, avgRoadY + 0.17, 7.52);
  deadEndGate.rotation.y = -0.18;
  deadEndGate.castShadow = true;
  clavGroup.add(deadEndGate);

  const altoTex = createAltoSignTexture();
  const altoPole = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.34, 6), postMat);
  altoPole.position.set(-9.08, sidewalkY + 0.17, 8.18);
  clavGroup.add(altoPole);
  const altoPlate = new THREE.Mesh(
    new THREE.CircleGeometry(0.075, 8),
    new THREE.MeshStandardMaterial({ map: altoTex || null, color: altoTex ? 0xffffff : 0xdc2626, side: THREE.DoubleSide })
  );
  altoPlate.position.set(-9.08, sidewalkY + 0.34, 8.18);
  altoPlate.rotation.y = 0.22;
  clavGroup.add(altoPlate);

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
  buildCanyonStaircase(clavGroup, -10.15, clavStairTopZ, clavStairBotZ, sidewalkY, waterY + 0.06, 0.42, stoneStairMat, timberMat);
  root.add(clavGroup);

  // ------------------------------------------------------------------
  // 7) PARQUE LOS SAUCITOS — OPEN CANYON OVERLOOK (NO CHAIN-LINK FENCE!)
  //    with concrete canyon stairs descending straight down to Río Tiribí
  // ------------------------------------------------------------------
  const saucGroup = new THREE.Group();
  saucGroup.name = "parqueLosSaucitos";

  // Yellow tubular pedestrian safety railing wrapping the Av. 68 / Parque Los Saucitos
  // corner curb and running down to the north approach of the Ruta 207 bridge
  const av68RotY = -Math.atan2(AV68_SLOPE, 1.0);
  const saucitosYellowRail = new THREE.Group();
  saucitosYellowRail.name = "saucitosYellowPedestrianRail";
  buildYellowTubularPedestrianRail(
    saucitosYellowRail,
    [
      [5.25, getAv68CenterZ(5.25) + 0.50],
      [6.18, getAv68CenterZ(6.18) + 0.50],
      [6.82, getAv68CenterZ(6.82) + 0.50],
      [getRuta207SectorCenterX(11.55) - RUTA_207_HALF_WIDTH - 0.16, 11.55],
      [getRuta207SectorCenterX(12.02) - RUTA_207_HALF_WIDTH - 0.16, 12.02],
      [getRuta207SectorCenterX(12.48) - RUTA_207_HALF_WIDTH - 0.16, 12.48],
    ],
    sidewalkY,
    yellowRailMat
  );
  saucGroup.add(saucitosYellowRail);

  // Open bus stop shelter cleanly behind straightened Av. 68's south sidewalk
  const busStop = new THREE.Group();
  busStop.position.set(5.48, sidewalkY, getAv68CenterZ(5.48) + 0.52);
  busStop.rotation.y = av68RotY;
  const bsBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.26, 0.035), concreteMat);
  bsBack.position.set(0, 0.13, 0.08);
  bsBack.castShadow = true;
  busStop.add(bsBack);
  const bsRoof = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.035, 0.26), darkConcreteMat);
  bsRoof.position.set(0, 0.27, 0.02);
  bsRoof.castShadow = true;
  busStop.add(bsRoof);
  for (const sx of [-0.22, 0.22]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.26, 0.032), concreteMat);
    p.position.set(sx, 0.13, -0.07);
    busStop.add(p);
  }
  const bsBench = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.045, 0.09), greenBenchMat);
  bsBench.position.set(0, 0.07, 0.02);
  busStop.add(bsBench);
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

  const saucSignTex = createSignTexture("PARQUE LOS SAUCITOS", "MIRADOR DEL CAÑÓN", "#15803d", "#ffffff", "#fde047");
  const saucSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.14, 0.024),
    new THREE.MeshStandardMaterial({ map: saucSignTex || null, color: saucSignTex ? 0xffffff : 0x15803d, roughness: 0.48 })
  );
  saucSign.position.set(6.05, sidewalkY + 0.25, getAv68CenterZ(6.05) + 0.54);
  saucSign.rotation.y = av68RotY;
  saucGroup.add(saucSign);

  // Concrete canyon staircase descending right from Parque Los Saucitos into the deep Río Tiribí gorge!
  const saucStairTopZ = 12.10;
  const saucStairBotZ = getRioTiribiCenterZ(6.02) - RIO_TIRIBI_HALF_WIDTH + 0.08;
  buildCanyonStaircase(saucGroup, 6.02, saucStairTopZ, saucStairBotZ, sidewalkY, waterY + 0.06, 0.40, stoneStairMat, timberMat);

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
      map: leafMaps.map || null,
      bumpMap: leafMaps.bumpMap || null,
      bumpScale: 0.010,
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
        map: leafMaps.map || null,
        bumpMap: leafMaps.bumpMap || null,
        bumpScale: 0.010,
        roughness: 0.76,
        metalness: 0.02,
        envMapIntensity: 0.16,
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
    addInstancedTreeBucket(
      instancedTreeParts.coniferTiers,
      new THREE.ConeGeometry(0.118, 0.24, 8),
      new THREE.MeshStandardMaterial({
        map: leafMaps.map || null,
        bumpMap: leafMaps.bumpMap || null,
        bumpScale: 0.010,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.16,
      }),
      true,
      true
    );
  }
  root.add(canyonTreesGroup);

  if (scene) scene.add(root);

  function setTimeOfDay(mode) {
    if (mode === "dusk") {
      riverMat.uniforms.uDeepColor.value.setHex(0x2b2540);
      riverMat.uniforms.uShallowColor.value.setHex(0xa85f52);
      riverMat.uniforms.uFoamColor.value.setHex(0xf5c9a8);
      riverMat.uniforms.uSkyReflectColor.value.setHex(0xd48364);
      riverMat.uniforms.uSunGlintColor.value.setHex(0xffb563);
      riverMat.uniforms.uSunDir.value.set(-30, 11.5, 19).normalize();
      riverMat.uniforms.uShimmerStrength.value = 0.94;
      nightWindowMat.emissiveIntensity = 1.4;
    } else if (mode === "night") {
      riverMat.uniforms.uDeepColor.value.setHex(0x071124);
      riverMat.uniforms.uShallowColor.value.setHex(0x142b52);
      riverMat.uniforms.uFoamColor.value.setHex(0x88b4e8);
      riverMat.uniforms.uSkyReflectColor.value.setHex(0x1f3a66);
      riverMat.uniforms.uSunGlintColor.value.setHex(0xbcd8ff);
      riverMat.uniforms.uSunDir.value.set(-18, 28, -20).normalize();
      riverMat.uniforms.uShimmerStrength.value = 0.72;
      nightWindowMat.emissiveIntensity = 2.4;
    } else {
      riverMat.uniforms.uDeepColor.value.setHex(0x16362e);
      riverMat.uniforms.uShallowColor.value.setHex(0x365b4a);
      riverMat.uniforms.uFoamColor.value.setHex(0xdce9e2);
      riverMat.uniforms.uSkyReflectColor.value.setHex(0x88b4c4);
      riverMat.uniforms.uSunGlintColor.value.setHex(0xfff1d0);
      riverMat.uniforms.uSunDir.value.set(24, 30, 16).normalize();
      riverMat.uniforms.uShimmerStrength.value = 0.80;
      nightWindowMat.emissiveIntensity = 0.0;
    }
  }

  function update(elapsed) {
    riverMat.uniforms.uTime.value = elapsed;
  }

  return {
    group: root,
    setTimeOfDay,
    update,
  };
}
