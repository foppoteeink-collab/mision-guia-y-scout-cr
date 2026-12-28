import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import {
  AV66_EAST_SLOPE,
  CALLE_45_SLOPE,
  CALLE_45A_SLOPE,
  isInChurchMiniPark,
} from "./geometry.js";
import { getBarkMaps, getGrassDetailMaps } from "./proceduralTextures.js";
import {
  createClusteredCanopyGeometry,
  getSharedFoliageMaterial,
  registerFloraGlbSwap,
  resolveTreeSpeciesToGlb,
} from "./costaRicanFlora.js";

// =========================================================================
// PARQUE DEL GRAFITTI (El Bosque, San Francisco de Dos Ríos, San José, CR)
// Authentic open, unfenced neighborhood park between C. 45, Av. 66 & C. 45A:
// - Full-length colorful Costa Rican street-art graffiti mural along north wall
// - 3 concrete picnic table sets with red-painted concrete benches
// - Signature hand-painted blue & sunflower utility pole on Av. 66
// - Costa Rica flag-painted utility pole on C. 45A
// - "Seguridad Comunitaria / Barrio Organizado" sign on C. 45 corner tree
// - Green pole-mounted municipal trash bins, Av. 66 / C. 45A corner street sign
// - Airy high-canopy shade trees preserving wide open sightlines to the mural
// =========================================================================

const AV66_NORM_INV = 1 / Math.hypot(1, AV66_EAST_SLOPE);
const C45_NORM_INV = 1 / Math.hypot(1, CALLE_45_SLOPE);
const C45A_NORM_INV = 1 / Math.hypot(1, CALLE_45A_SLOPE);

// Matches uniform 0.22 sidewalks on C. 45, Av. 66, and C. 45A (identical to elBosqueChurch.js)
export const PARQUE_GRAFITTI_SIDEWALK_INSET = 0.235;
export const PARQUE_GRAFITTI_NORTH_OFFSET = 2.18;
export const PARQUE_GRAFITTI_NORTH_INSET = 0.045;

/**
 * Computes the exact rotated world-space and local-space footprint of Parque del Grafitti
 * cleanly inset behind the pedestrian sidewalks of C. 45 (west), C. 45A (east), and Av. 66 (south).
 */
export function computeParqueGrafittiLayout() {
  const w0 = 8.01 + (0.245 + PARQUE_GRAFITTI_SIDEWALK_INSET) / C45_NORM_INV;
  const e0 = 10.04 - (0.245 + PARQUE_GRAFITTI_SIDEWALK_INSET) / C45A_NORM_INV;
  const s0 = 1.83 - (0.245 + PARQUE_GRAFITTI_SIDEWALK_INSET) / AV66_NORM_INV;
  const n0 = 1.83 - PARQUE_GRAFITTI_NORTH_OFFSET + PARQUE_GRAFITTI_NORTH_INSET / AV66_NORM_INV;

  const intersect = (x0, mx, z0, mz) => {
    const x = (x0 + mx * z0) / (1 - mx * mz);
    const z = z0 + mz * x;
    return { x, z };
  };

  const sw = intersect(w0, CALLE_45_SLOPE, s0, AV66_EAST_SLOPE);
  const se = intersect(e0, CALLE_45A_SLOPE, s0, AV66_EAST_SLOPE);
  const nw = intersect(w0, CALLE_45_SLOPE, n0, AV66_EAST_SLOPE);
  const ne = intersect(e0, CALLE_45A_SLOPE, n0, AV66_EAST_SLOPE);

  const cx = (sw.x + se.x + nw.x + ne.x) * 0.25;
  const cz = (sw.z + se.z + nw.z + ne.z) * 0.25;

  // Local +X strictly parallel to Av. 66 eastward, local +Z southward toward Av. 66
  const rotY = -Math.atan2(AV66_EAST_SLOPE, 1);
  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);

  const worldToLocal = (wx, wz) => {
    const dx = wx - cx;
    const dz = wz - cz;
    const lx = dx * cosR - dz * sinR;
    const lz = dx * sinR + dz * cosR;
    return { x: lx, z: lz, lx, lz };
  };

  const localToWorld = (lx, lz) => ({
    x: cx + lx * cosR + lz * sinR,
    z: cz - lx * sinR + lz * cosR,
  });

  const localCorners = {
    sw: worldToLocal(sw.x, sw.z),
    se: worldToLocal(se.x, se.z),
    nw: worldToLocal(nw.x, nw.z),
    ne: worldToLocal(ne.x, ne.z),
  };

  return {
    center: { x: cx, z: cz },
    rotY,
    corners: { sw, se, nw, ne },
    localCorners,
    worldToLocal,
    localToWorld,
  };
}

// --- PROCEDURAL CANVAS TEXTURES (MURAL, SUNFLOWER POLE, CR FLAG POLE, SEGURIDAD SIGN) ---

/**
 * Generates a vibrant, continuous Costa Rican street-art mural texture (1024x256)
 * inspired directly by the Parque del Grafitti north wall Street View photos.
 */
function createGraffitiMuralTexture() {
  if (typeof document === "undefined") return null;
  const W = 1024;
  const H = 256;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // 1) Rich multi-zone sky & tropical gradient backdrop across the entire wall
  const bg = ctx.createLinearGradient(0, 0, W, 0);
  bg.addColorStop(0.0, "#1d8ea8");
  bg.addColorStop(0.18, "#2ca88e");
  bg.addColorStop(0.36, "#f4b936");
  bg.addColorStop(0.55, "#2874b8");
  bg.addColorStop(0.74, "#6ab845");
  bg.addColorStop(0.90, "#2490b8");
  bg.addColorStop(1.0, "#3b5ba5");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 2) Flowing colorful mural landscape waves & organic shapes
  const drawWave = (yBase, amp, freq, phase, color) => {
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 16) {
      const y = yBase + Math.sin(x * freq + phase) * amp + Math.cos(x * freq * 1.9 - phase) * (amp * 0.4);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  drawWave(172, 26, 0.012, 0.4, "#248f48");
  drawWave(202, 18, 0.017, 2.1, "#186b3d");

  // 3) Vibrant street-art sunbursts, botanical leaves, circles & graffiti color-blocks
  const bursts = [
    { x: 96, y: 112, r: 64, c1: "#f97316", c2: "#fde047" },
    { x: 268, y: 98, r: 58, c1: "#ec4899", c2: "#facc15" },
    { x: 452, y: 116, r: 68, c1: "#22d3ee", c2: "#a3e635" },
    { x: 648, y: 102, r: 62, c1: "#facc15", c2: "#fb923c" },
    { x: 838, y: 108, r: 66, c1: "#38bdf8", c2: "#f472b6" },
    { x: 958, y: 122, r: 50, c1: "#f59e0b", c2: "#ef4444" },
  ];
  for (let i = 0; i < bursts.length; i++) {
    const b = bursts[i];
    const g = ctx.createRadialGradient(b.x, b.y, 6, b.x, b.y, b.r);
    g.addColorStop(0, b.c2);
    g.addColorStop(0.65, b.c1);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4) Hand-painted tropical leaves & oversized golden sunflowers along the mural
  const drawSunflower = (cx, cy, r) => {
    const petals = 14;
    for (let p = 0; p < petals; p++) {
      const a = (p / petals) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * (r * 0.72), cy + Math.sin(a) * (r * 0.72));
      ctx.rotate(a);
      ctx.fillStyle = p % 2 === 0 ? "#fde047" : "#f59e0b";
      ctx.strokeStyle = "#1f2937";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.42, r * 0.19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = "#5c2e14";
    ctx.strokeStyle = "#1f2937";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  drawSunflower(148, 126, 36);
  drawSunflower(615, 118, 40);
  drawSunflower(895, 124, 34);

  // 5) Bold graffiti wildstyle ribbons, arches, playful faces/birds & crisp black ink outlines
  const ribbons = [
    { x: 35, y: 145, w: 120, h: 52, rot: -0.14, col: "#ef4444" },
    { x: 215, y: 125, w: 138, h: 64, rot: 0.11, col: "#facc15" },
    { x: 350, y: 108, w: 150, h: 68, rot: -0.08, col: "#38bdf8" },
    { x: 500, y: 136, w: 120, h: 58, rot: 0.12, col: "#f97316" },
    { x: 690, y: 122, w: 156, h: 64, rot: -0.10, col: "#ec4899" },
    { x: 845, y: 146, w: 125, h: 52, rot: 0.08, col: "#a3e635" },
  ];
  for (let i = 0; i < ribbons.length; i++) {
    const rb = ribbons[i];
    ctx.save();
    ctx.translate(rb.x + rb.w * 0.5, rb.y);
    ctx.rotate(rb.rot);
    ctx.fillStyle = rb.col;
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(-rb.w * 0.5, -rb.h * 0.5, rb.w, rb.h, 22);
    ctx.fill();
    ctx.stroke();

    // Inner bright highlight slash
    ctx.fillStyle = "rgba(255,255,255,0.34)";
    ctx.beginPath();
    ctx.roundRect(-rb.w * 0.36, -rb.h * 0.28, rb.w * 0.72, rb.h * 0.22, 8);
    ctx.fill();
    ctx.restore();
  }

  // Stylized bold graffiti lettering ("EL BOSQUE" / organic street-art strokes)
  ctx.save();
  ctx.font = "900 72px 'Arial Black', Impact, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";

  const drawTag = (text, tx, ty, fill, stroke, rot) => {
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(rot);
    ctx.lineWidth = 10;
    ctx.strokeStyle = "#111827";
    ctx.strokeText(text, 4, 5);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 6;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = fill;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  drawTag("ARTE", 268, 128, "#fde047", "#ffffff", -0.06);
  drawTag("EL BOSQUE", 535, 132, "#ffffff", "#0f172a", 0.03);
  drawTag("VIDA", 805, 126, "#38bdf8", "#fef08a", -0.05);
  ctx.restore();

  // 6) Playful spray-paint dots, stars & tropical leaf silhouettes
  const dotColors = ["#fef08a", "#fb7185", "#38bdf8", "#a3e635", "#ffffff", "#fb923c"];
  for (let i = 0; i < 120; i++) {
    const px = ((i * 89 + 37) % W);
    const py = 24 + ((i * 61 + 19) % (H - 56));
    const pr = 3 + (i % 6);
    ctx.fillStyle = dotColors[i % dotColors.length];
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  // 7) Subtle weathered concrete grain & bottom grass-splash patina
  for (let i = 0; i < 420; i++) {
    const gx = (i * 137) % W;
    const gy = (i * 79) % H;
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.08)";
    ctx.fillRect(gx, gy, 5, 3);
  }
  const bottomPatina = ctx.createLinearGradient(0, H - 34, 0, H);
  bottomPatina.addColorStop(0, "rgba(22, 42, 22, 0)");
  bottomPatina.addColorStop(1, "rgba(22, 42, 22, 0.42)");
  ctx.fillStyle = bottomPatina;
  ctx.fillRect(0, H - 34, W, 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates the signature hand-painted blue & sunflower utility pole texture
 * seen front-and-center on Av. 66 in Street View 1.33.28!
 */
function createSunflowerPoleTexture() {
  if (typeof document === "undefined") return null;
  const W = 128;
  const H = 256;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Upper half: weathered concrete utility pole gray; lower half: vibrant hand-painted cobalt blue
  ctx.fillStyle = "#9b9890";
  ctx.fillRect(0, 0, W, H * 0.44);

  const blueGrad = ctx.createLinearGradient(0, H * 0.44, 0, H);
  blueGrad.addColorStop(0, "#1d6fb8");
  blueGrad.addColorStop(0.55, "#2589d8");
  blueGrad.addColorStop(1, "#1a5b9c");
  ctx.fillStyle = blueGrad;
  ctx.fillRect(0, H * 0.44, W, H * 0.56);

  // Decorative bright yellow/green leafy stems & large sunflowers wrapping the pole
  ctx.strokeStyle = "#3ca844";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(W * 0.5, H);
  ctx.quadraticCurveTo(W * 0.35, H * 0.78, W * 0.52, H * 0.56);
  ctx.stroke();

  const flowers = [
    { x: W * 0.5, y: H * 0.62, r: 22 },
    { x: W * 0.22, y: H * 0.79, r: 16 },
    { x: W * 0.78, y: H * 0.82, r: 16 },
  ];
  for (const fl of flowers) {
    for (let p = 0; p < 12; p++) {
      const a = (p / 12) * Math.PI * 2;
      ctx.save();
      ctx.translate(fl.x + Math.cos(a) * fl.r * 0.7, fl.y + Math.sin(a) * fl.r * 0.7);
      ctx.rotate(a);
      ctx.fillStyle = p % 2 === 0 ? "#fde047" : "#f59e0b";
      ctx.beginPath();
      ctx.ellipse(0, 0, fl.r * 0.42, fl.r * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = "#5c2d12";
    ctx.beginPath();
    ctx.arc(fl.x, fl.y, fl.r * 0.36, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates the Costa Rica flag-striped utility pole wrap seen on C. 45A (Street View 1.34.34!).
 */
function createCostaRicaPoleTexture() {
  if (typeof document === "undefined") return null;
  const W = 64;
  const H = 256;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Concrete upper shaft
  ctx.fillStyle = "#9d9a92";
  ctx.fillRect(0, 0, W, H * 0.58);

  // Authentic Costa Rican flag horizontal bands on lower shaft (1:1:2:1:1)
  const y0 = H * 0.58;
  const bandH = (H - y0) / 6;
  const stripes = ["#002b7f", "#f8fafc", "#ce1126", "#ce1126", "#f8fafc", "#002b7f"];
  stripes.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(0, y0 + i * bandH, W, bandH + 1);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates the iconic red-and-white "SEGURIDAD COMUNITARIA / BARRIO ORGANIZADO"
 * sign mounted on the C. 45 corner tree (Street View 1.31.53 & 1.32.32!).
 */
function createSeguridadComunitariaTexture() {
  if (typeof document === "undefined") return null;
  const W = 256;
  const H = 160;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Clean white metal sign background with dark border
  ctx.fillStyle = "#f4f4f0";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, W - 6, H - 6);

  // Red top header bar
  ctx.fillStyle = "#c8232c";
  ctx.fillRect(6, 6, W - 12, 46);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 18px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SEGURIDAD COMUNITARIA", W * 0.5, 29);

  ctx.fillStyle = "#1e293b";
  ctx.font = "bold 15px Arial, sans-serif";
  ctx.fillText("BARRIO ORGANIZADO", W * 0.5, 76);

  ctx.font = "bold 13px Arial, sans-serif";
  ctx.fillText("USTED ESTÁ SIENDO", W * 0.5, 106);
  ctx.fillText("GRABADO LAS 24 HORAS", W * 0.5, 126);

  // Tiny stylized CCTV camera icons on left & right flanks
  [26, W - 26].forEach((cx) => {
    ctx.fillStyle = "#334155";
    ctx.fillRect(cx - 10, 68, 20, 12);
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(cx - 5, 71, 10, 6);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// --- COMPOSITE 3D PROPS & TREES ---

/**
 * Builds a finely-scaled Costa Rican municipal concrete picnic table with
 * 4 radial crimson-red concrete bench seats (composite 9-part THREE.Group).
 */
function buildConcretePicnicTable({ concreteMat, redBenchMat, darkBaseMat }) {
  const g = new THREE.Group();

  // Base concrete anchor pad flush with ground
  const basePad = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.009, 8), darkBaseMat);
  basePad.position.y = 0.0045;
  basePad.receiveShadow = true;
  g.add(basePad);

  // Central concrete cylindrical pedestal
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.020, 0.046, 8), concreteMat);
  pedestal.position.y = 0.028;
  pedestal.castShadow = true;
  pedestal.receiveShadow = true;
  g.add(pedestal);

  // Octagonal concrete tabletop + crisp lip trim
  const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.054, 0.011, 8), concreteMat);
  tableTop.position.y = 0.054;
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  g.add(tableTop);

  // 4 radial red-painted concrete benches with individual legs
  const seatGeo = new THREE.BoxGeometry(0.048, 0.010, 0.022);
  const legGeo = new THREE.CylinderGeometry(0.006, 0.008, 0.028, 6);
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI * 0.25;
    const dist = 0.078;
    const bx = Math.cos(ang) * dist;
    const bz = Math.sin(ang) * dist;

    const leg = new THREE.Mesh(legGeo, concreteMat);
    leg.position.set(bx, 0.014, bz);
    leg.castShadow = true;
    g.add(leg);

    const seat = new THREE.Mesh(seatGeo, redBenchMat);
    seat.position.set(bx, 0.030, bz);
    seat.rotation.y = -ang + Math.PI * 0.5;
    seat.castShadow = true;
    seat.receiveShadow = true;
    g.add(seat);
  }

  return g;
}

/**
 * Builds a green pole-mounted municipal trash bin (basurero verde, Street View 1.31.53 & 1.34.34).
 */
function buildGreenTrashBin({ poleMat, greenBinMat, darkInnerMat }) {
  const g = new THREE.Group();

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.0045, 0.088, 6), poleMat);
  post.position.y = 0.044;
  post.castShadow = true;
  g.add(post);

  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.014, 0.038, 8), greenBinMat);
  basket.position.set(0, 0.064, 0.009);
  basket.castShadow = true;
  g.add(basket);

  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.0195, 0.0195, 0.005, 8), greenBinMat);
  rim.position.set(0, 0.083, 0.009);
  g.add(rim);

  const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.004, 8), darkInnerMat);
  inner.position.set(0, 0.0845, 0.009);
  g.add(inner);

  return g;
}

/**
 * Builds a painted Costa Rican concrete utility pole with cross-arm, ceramic insulators,
 * and a curved streetlamp arm with glowing dusk/night bulb.
 */
function buildUtilityPole({ poleMat, metalMat, bulbMat, height = 0.54, withLamp = true, lampDirX = 0, lampDirZ = 1 }) {
  const g = new THREE.Group();

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.018, height, 10), poleMat);
  shaft.position.y = height * 0.5;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  g.add(shaft);

  // Upper utility cross-arm + 3 ceramic insulators
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.010, 0.010), metalMat);
  arm.position.set(0, height - 0.042, 0);
  arm.castShadow = true;
  g.add(arm);

  [-0.046, 0, 0.046].forEach((ix) => {
    const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.006, 0.014, 6), metalMat);
    ins.position.set(ix, height - 0.031, 0);
    g.add(ins);
  });

  if (withLamp) {
    const lampLen = 0.085;
    const dirLen = Math.hypot(lampDirX, lampDirZ) || 1;
    const dx = lampDirX / dirLen;
    const dz = lampDirZ / dirLen;
    const yaw = Math.atan2(dx, dz);

    const armGroup = new THREE.Group();
    armGroup.position.set(0, height - 0.095, 0);
    armGroup.rotation.y = yaw;

    const bracket = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.004, lampLen, 6), metalMat);
    bracket.rotation.x = Math.PI * 0.42;
    bracket.position.set(0, 0.014, lampLen * 0.48);
    armGroup.add(bracket);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.009, 0.036), metalMat);
    hood.position.set(0, 0.028, lampLen * 0.92);
    armGroup.add(hood);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.010, 8, 8), bulbMat);
    bulb.scale.set(1.0, 0.55, 1.35);
    bulb.position.set(0, 0.021, lampLen * 0.92);
    armGroup.add(bulb);

    g.add(armGroup);
  }

  return g;
}

/**
 * Builds an airy, high-canopy tropical shade tree with a slender forked trunk
 * that keeps the ground-level lawn wide open and sightlines to the graffiti mural crystal clear!
 */
function buildAiryParkShadeTree({
  height = 0.48,
  canopyRadius = 0.165,
  leanX = 0.04,
  leanZ = 0.02,
  barkMat,
  foliageMats,
  seedOffset = 0,
}) {
  const g = new THREE.Group();

  // Gently curving slender main trunk leaving lower y=0..0.24 open & breathable
  const trunkTopY = height * 0.62;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(leanX * 0.4, trunkTopY * 0.52, leanZ * 0.4),
    new THREE.Vector3(leanX, trunkTopY, leanZ),
  ]);
  const trunkGeo = new THREE.TubeGeometry(curve, 7, 0.016, 7, false);
  const trunk = new THREE.Mesh(trunkGeo, barkMat);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  // Subtle root flare grounding the trunk cleanly into the grass
  const rootFlare = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.026, 0.036, 7), barkMat);
  rootFlare.position.y = 0.018;
  g.add(rootFlare);

  // 2 secondary V-shaped spreading limbs supporting the wide canopy
  const limbTargets = [
    [leanX + canopyRadius * 0.42, height * 0.78, leanZ + canopyRadius * 0.18],
    [leanX - canopyRadius * 0.38, height * 0.76, leanZ - canopyRadius * 0.24],
  ];
  for (let i = 0; i < limbTargets.length; i++) {
    const [tx, ty, tz] = limbTargets[i];
    const limbCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(leanX * 0.85, trunkTopY * 0.88, leanZ * 0.85),
      new THREE.Vector3(tx, ty, tz),
    ]);
    const limb = new THREE.Mesh(new THREE.TubeGeometry(limbCurve, 4, 0.0085, 5, false), barkMat);
    limb.castShadow = true;
    g.add(limb);
  }

  // Layered high leafy canopy puffs (lush from Satellite View, elevated from Street View)
  const puffGeo = createClusteredCanopyGeometry(seedOffset % 2 === 0 ? "umbrella" : "broad", { detail: 1 });
  const canopyPads = [
    [leanX, height * 0.84, leanZ, 1.04, 0.52, 0.98, 0],
    [leanX + canopyRadius * 0.52, height * 0.79, leanZ + canopyRadius * 0.22, 0.78, 0.44, 0.74, 1],
    [leanX - canopyRadius * 0.48, height * 0.78, leanZ - canopyRadius * 0.26, 0.80, 0.46, 0.76, 2],
    [leanX - canopyRadius * 0.16, height * 0.83, leanZ + canopyRadius * 0.44, 0.70, 0.42, 0.70, 1],
    [leanX + canopyRadius * 0.20, height * 0.92, leanZ - canopyRadius * 0.14, 0.66, 0.40, 0.64, 2],
  ];
  const puffInst = new THREE.InstancedMesh(puffGeo, getSharedFoliageMaterial("canopy"), canopyPads.length);
  puffInst.castShadow = true;
  puffInst.receiveShadow = true;
  const puffDummy = new THREE.Object3D();
  const puffColor = new THREE.Color();
  const puffScale = canopyRadius / 0.24;
  for (let i = 0; i < canopyPads.length; i++) {
    const [px, py, pz, sx, sy, sz, mIdx] = canopyPads[i];
    puffDummy.position.set(px, py, pz);
    puffDummy.scale.set(sx * puffScale, sy * puffScale, sz * puffScale);
    puffDummy.rotation.set(0, (i + seedOffset) * 1.15, 0);
    puffDummy.updateMatrix();
    puffInst.setMatrixAt(i, puffDummy.matrix);
    const srcMat = foliageMats[(mIdx + seedOffset) % foliageMats.length];
    puffColor.copy(srcMat?.color || new THREE.Color(0x327d3b));
    puffInst.setColorAt(i, puffColor);
  }
  puffInst.instanceMatrix.needsUpdate = true;
  if (puffInst.instanceColor) puffInst.instanceColor.needsUpdate = true;
  g.add(puffInst);

  return g;
}

/**
 * Constructs the complete Parque del Grafitti 3D landmark:
 * - Open, unfenced, 100% walkable green lawn with subtle natural mounding
 * - Full-length colorful Costa Rican graffiti mural wall across the north boundary
 * - 3 finely proportioned concrete picnic tables with red-painted concrete benches
 * - Painted blue & sunflower utility pole on Av. 66 + Costa Rica flag pole on C. 45A
 * - "Seguridad Comunitaria" sign on C. 45 corner tree, green trash bins & corner street sign
 * - 7 curated airy high-canopy shade trees + warm dusk/night lighting
 */
export function createParqueDelGrafitti({
  scene = null,
  sidewalkY = 1.136,
  getWalkableGroundY = null,
  nav = null,
} = {}) {
  const layout = computeParqueGrafittiLayout();
  const { center, rotY, localCorners } = layout;
  const { sw, se, nw, ne } = localCorners;

  const baseY =
    typeof getWalkableGroundY === "function"
      ? Math.max(getWalkableGroundY(center.x, center.z), sidewalkY)
      : sidewalkY;

  const parkGroup = new THREE.Group();
  parkGroup.name = "ParqueDelGrafitti";
  parkGroup.position.set(center.x, baseY, center.z);
  parkGroup.rotation.y = rotY;

  // --- SHARED PBR MATERIALS ---
  const muralTex = createGraffitiMuralTexture();
  const sunflowerPoleTex = createSunflowerPoleTexture();
  const crPoleTex = createCostaRicaPoleTexture();
  const securitySignTex = createSeguridadComunitariaTexture();
  const grassMaps = getGrassDetailMaps();
  const barkMaps = getBarkMaps();

  const lawnMat = new THREE.MeshStandardMaterial({
    color: 0x3b8431,
    map: grassMaps?.map || null,
    bumpMap: grassMaps?.bumpMap || null,
    bumpScale: 0.004,
    roughness: 0.92,
    metalness: 0.01,
  });

  const muralMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: muralTex || null,
    emissive: 0x261d14,
    emissiveIntensity: 0.0,
    roughness: 0.84,
    metalness: 0.02,
  });
  if (!muralTex) muralMat.color.setHex(0x2890b8);

  const wallConcreteMat = new THREE.MeshStandardMaterial({
    color: 0xbcb6aa,
    roughness: 0.88,
    metalness: 0.02,
  });
  const wallCapMat = new THREE.MeshStandardMaterial({
    color: 0x9c968b,
    roughness: 0.85,
    metalness: 0.03,
  });
  const maroonZincMat = new THREE.MeshStandardMaterial({
    color: 0x7b2c25,
    roughness: 0.56,
    metalness: 0.28,
  });
  const picnicConcreteMat = new THREE.MeshStandardMaterial({
    color: 0xd0cbc0,
    roughness: 0.86,
    metalness: 0.02,
  });
  const picnicBaseMat = new THREE.MeshStandardMaterial({
    color: 0x8f8a80,
    roughness: 0.90,
    metalness: 0.02,
  });
  const redBenchMat = new THREE.MeshStandardMaterial({
    color: 0xba3834,
    roughness: 0.64,
    metalness: 0.04,
  });
  const greenBinMat = new THREE.MeshStandardMaterial({
    color: 0x298b4c,
    roughness: 0.44,
    metalness: 0.24,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x333b44,
    roughness: 0.40,
    metalness: 0.68,
  });
  const galvMetalMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4ae,
    roughness: 0.36,
    metalness: 0.72,
  });
  const streetSignGreenMat = new THREE.MeshStandardMaterial({
    color: 0x166534,
    roughness: 0.45,
    metalness: 0.20,
  });
  const sunflowerPoleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: sunflowerPoleTex || null,
    roughness: 0.78,
    metalness: 0.03,
  });
  if (!sunflowerPoleTex) sunflowerPoleMat.color.setHex(0x2589d8);

  const crPoleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: crPoleTex || null,
    roughness: 0.78,
    metalness: 0.03,
  });
  if (!crPoleTex) crPoleMat.color.setHex(0xce1126);

  const securitySignMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: securitySignTex || null,
    roughness: 0.52,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });

  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff5d6,
    emissive: 0xffc66e,
    emissiveIntensity: 0.08,
    roughness: 0.25,
    metalness: 0.05,
  });

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x6f5946,
    map: barkMaps?.map || null,
    roughness: 0.92,
    metalness: 0.02,
  });
  const foliageMats = [
    new THREE.MeshStandardMaterial({ color: 0x246729, roughness: 0.84, metalness: 0.02 }),
    new THREE.MeshStandardMaterial({ color: 0x357f33, roughness: 0.81, metalness: 0.02 }),
    new THREE.MeshStandardMaterial({ color: 0x4b963d, roughness: 0.79, metalness: 0.02 }),
  ];
  const copperShrubMat = new THREE.MeshStandardMaterial({
    color: 0x8b3a2b,
    roughness: 0.82,
    metalness: 0.02,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x76746b,
    roughness: 0.92,
    metalness: 0.02,
  });

  // --- 1) OPEN, UNFENCED NATURAL GRASS MOUND (100% WALKABLE FROM ALL 3 SIDEWALKS) ---
  const moundH = 0.018;
  const moundShape = new THREE.Shape();
  moundShape.moveTo(nw.x + 0.025, -(nw.z + 0.025));
  moundShape.lineTo(ne.x - 0.025, -(ne.z + 0.025));
  moundShape.lineTo(se.x - 0.035, -(se.z - 0.035));
  moundShape.lineTo(sw.x + 0.035, -(sw.z - 0.035));
  moundShape.closePath();

  const moundGeo = new THREE.ExtrudeGeometry(moundShape, {
    depth: moundH,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  moundGeo.rotateX(-Math.PI * 0.5);
  const moundMesh = new THREE.Mesh(moundGeo, lawnMat);
  moundMesh.position.y = 0.002;
  moundMesh.receiveShadow = true;
  parkGroup.add(moundMesh);

  const lawnY = moundH + 0.010;

  // --- 2) HERO SIGNATURE FULL-LENGTH NORTH GRAFFITI MURAL WALL (C. 45 -> C. 45A) ---
  const wallStartX = nw.x - 0.015;
  const wallEndX = ne.x + 0.015;
  const wallZ = (nw.z + ne.z) * 0.5 + 0.012;
  const wallLen = wallEndX - wallStartX;
  const wallMidX = (wallStartX + wallEndX) * 0.5;
  const wallH = 0.285;
  const wallDepth = 0.044;

  // Solid concrete masonry backing wall
  const wallBody = new THREE.Mesh(new THREE.BoxGeometry(wallLen, wallH, wallDepth), wallConcreteMat);
  wallBody.position.set(wallMidX, wallH * 0.5, wallZ);
  wallBody.castShadow = true;
  wallBody.receiveShadow = true;
  parkGroup.add(wallBody);

  // Concrete coping cap along top edge
  const wallCap = new THREE.Mesh(new THREE.BoxGeometry(wallLen + 0.016, 0.016, wallDepth + 0.012), wallCapMat);
  wallCap.position.set(wallMidX, wallH + 0.006, wallZ);
  wallCap.castShadow = true;
  wallCap.receiveShadow = true;
  parkGroup.add(wallCap);

  // Front vibrant graffiti mural panel facing south into the park (offset slightly to prevent Z-fighting)
  const muralPanel = new THREE.Mesh(new THREE.PlaneGeometry(wallLen - 0.012, wallH - 0.010), muralMat);
  muralPanel.position.set(wallMidX, wallH * 0.5, wallZ + wallDepth * 0.5 + 0.003);
  muralPanel.receiveShadow = true;
  parkGroup.add(muralPanel);

  // Structural masonry pilasters at west, center, and east ends of the mural wall
  [wallStartX + 0.012, wallEndX - 0.012].forEach((px) => {
    const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.036, wallH + 0.018, wallDepth + 0.016), wallConcreteMat);
    pilaster.position.set(px, (wallH + 0.018) * 0.5, wallZ);
    pilaster.castShadow = true;
    parkGroup.add(pilaster);
  });

  // Authentic dark maroon corrugated zinc upper house wall glimpsed above western third of mural (Street View 1.31.53 & 1.32.32!)
  const upperZincW = wallLen * 0.34;
  const upperZincH = 0.145;
  const upperZinc = new THREE.Mesh(new THREE.BoxGeometry(upperZincW, upperZincH, 0.024), maroonZincMat);
  upperZinc.position.set(wallStartX + upperZincW * 0.54, wallH + upperZincH * 0.5 + 0.006, wallZ - 0.010);
  upperZinc.castShadow = true;
  parkGroup.add(upperZinc);

  // Natural mossy decorative boulders tucked along the base of the north mural wall (Street View 1.31.53 & 1.32.32)
  const rockGeo = new THREE.DodecahedronGeometry(0.024, 0);
  [
    { x: wallStartX + 0.14, z: wallZ + 0.095, sx: 1.4, sy: 0.72, sz: 1.1 },
    { x: wallStartX + 0.28, z: wallZ + 0.145, sx: 1.05, sy: 0.58, sz: 0.92 },
    { x: wallMidX + 0.18, z: wallZ + 0.11, sx: 1.25, sy: 0.65, sz: 1.0 },
  ].forEach((rk, i) => {
    const rock = new THREE.Mesh(rockGeo, rockMat);
    rock.position.set(rk.x, lawnY + 0.008, rk.z);
    rock.scale.set(rk.sx, rk.sy, rk.sz);
    rock.rotation.y = i * 1.4;
    rock.castShadow = true;
    rock.receiveShadow = true;
    parkGroup.add(rock);
  });

  // --- 3) THREE FINELY SCALED COSTA RICAN CONCRETE PICNIC TABLES WITH RED BENCHES ---
  const picnicSpots = [
    { x: -0.15, z: -0.16, rotY: 0.25 }, // West-central lawn (Street View 1.31.53 & 1.32.32)
    { x: 0.14, z: -0.02, rotY: 0.72 },  // Central-east shaded lawn (Street View 1.32.32 & 1.33.02)
    { x: -0.04, z: 0.30, rotY: 0.12 },  // South-central sunny/shady lawn (Street View 1.33.02 & 1.33.28)
  ];
  for (const ps of picnicSpots) {
    const table = buildConcretePicnicTable({
      concreteMat: picnicConcreteMat,
      redBenchMat,
      darkBaseMat: picnicBaseMat,
    });
    table.position.set(ps.x, lawnY, ps.z);
    table.rotation.y = ps.rotY;
    parkGroup.add(table);
  }

  // --- 4) ICONIC STREET-ART POLES, SEGURIDAD COMUNITARIA SIGN, TRASH BINS & CORNER SIGN ---

  // A) Signature Hand-Painted Blue & Sunflower Utility Pole on Av. 66 frontage (Street View 1.33.28!)
  const sunflowerPole = buildUtilityPole({
    poleMat: sunflowerPoleMat,
    metalMat: galvMetalMat,
    bulbMat: lampBulbMat,
    height: 0.54,
    withLamp: true,
    lampDirX: 0,
    lampDirZ: 1,
  });
  sunflowerPole.position.set(0.02, 0.002, (sw.z + se.z) * 0.5 + 0.032);
  parkGroup.add(sunflowerPole);

  // B) Costa Rica Flag-Striped Utility Pole on C. 45A east edge (Street View 1.34.34!)
  const eastMidX = (se.x + ne.x) * 0.5;
  const eastMidZ = (se.z + ne.z) * 0.5;
  const crFlagPole = buildUtilityPole({
    poleMat: crPoleMat,
    metalMat: galvMetalMat,
    bulbMat: lampBulbMat,
    height: 0.52,
    withLamp: true,
    lampDirX: 1,
    lampDirZ: 0.15,
  });
  crFlagPole.position.set(eastMidX + 0.032, 0.002, eastMidZ - 0.16);
  parkGroup.add(crFlagPole);

  // C) Green Municipal Pole-Mounted Trash Bins (basureros verdes on C. 45 & C. 45A)
  const binWest = buildGreenTrashBin({
    poleMat: galvMetalMat,
    greenBinMat,
    darkInnerMat: darkMetalMat,
  });
  binWest.position.set(nw.x + (sw.x - nw.x) * 0.34 + 0.035, lawnY, nw.z + (sw.z - nw.z) * 0.34);
  binWest.rotation.y = -Math.PI * 0.5;
  parkGroup.add(binWest);

  const binEast = buildGreenTrashBin({
    poleMat: galvMetalMat,
    greenBinMat,
    darkInnerMat: darkMetalMat,
  });
  binEast.position.set(se.x - 0.045, lawnY, se.z - 0.14);
  binEast.rotation.y = Math.PI * 0.45;
  parkGroup.add(binEast);

  // D) Green Corner Street-Sign Post at Av. 66 & C. 45A (Street View 1.34.34!)
  const cornerSignGroup = new THREE.Group();
  cornerSignGroup.position.set(se.x + 0.02, 0.002, se.z + 0.015);
  const signPost = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.22, 6), darkMetalMat);
  signPost.position.y = 0.11;
  signPost.castShadow = true;
  cornerSignGroup.add(signPost);

  const bladeAv66 = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.016, 0.004), streetSignGreenMat);
  bladeAv66.position.set(0, 0.21, 0);
  const bladeC45A = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.016, 0.072), streetSignGreenMat);
  bladeC45A.position.set(0, 0.192, 0);
  cornerSignGroup.add(bladeAv66, bladeC45A);
  parkGroup.add(cornerSignGroup);

  // E) Small Reddish/Copper Ornamental Corner Shrub at SW corner (C. 45 & Av. 66, Street View 1.32.32 & 1.33.02!)
  const swShrub = new THREE.Group();
  swShrub.position.set(sw.x + 0.065, lawnY, sw.z - 0.055);
  const shrubStem = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.007, 0.032, 5), barkMat);
  shrubStem.position.y = 0.016;
  const shrubCrown = new THREE.InstancedMesh(
    createClusteredCanopyGeometry("shrub", { detail: 1 }),
    getSharedFoliageMaterial("shrub"),
    1
  );
  const swDummy = new THREE.Object3D();
  const swScale = 0.040 / 0.34;
  swDummy.position.set(0, 0.052, 0);
  swDummy.scale.set(1.1 * swScale, 0.92 * swScale, 1.05 * swScale);
  swDummy.updateMatrix();
  shrubCrown.setMatrixAt(0, swDummy.matrix);
  shrubCrown.setColorAt(0, copperShrubMat?.color ? copperShrubMat.color.clone() : new THREE.Color(0x9a4632));
  shrubCrown.instanceMatrix.needsUpdate = true;
  if (shrubCrown.instanceColor) shrubCrown.instanceColor.needsUpdate = true;
  shrubCrown.castShadow = true;
  swShrub.add(shrubStem, shrubCrown);
  parkGroup.add(swShrub);

  // --- 5) CURATED AIRY HIGH-CANOPY SHADE TREES (MATCHING ALL 5 STREET VIEW SHOTS) ---
  const treeSpecs = [
    // 1. Featured tall C. 45 west-edge tree (holds the Seguridad Comunitaria sign!)
    { x: nw.x + (sw.x - nw.x) * 0.28 + 0.06, z: nw.z + (sw.z - nw.z) * 0.28, h: 0.56, r: 0.185, lx: -0.02, lz: 0.03, hasSign: true },
    // 2. West-south shade tree along C. 45
    { x: sw.x + 0.09, z: sw.z - 0.34, h: 0.48, r: 0.165, lx: 0.04, lz: 0.02 },
    // 3. South-central wide leafy shade tree right behind the sunflower pole
    { x: -0.06, z: sw.z - 0.15, h: 0.52, r: 0.180, lx: 0.02, lz: -0.03 },
    // 4. Central-east airy shade tree framing the picnic tables
    { x: 0.18, z: 0.18, h: 0.50, r: 0.175, lx: -0.03, lz: 0.02 },
    // 5. Mid-north shade tree flanking the mural without blocking center sightline
    { x: 0.18, z: nw.z + 0.30, h: 0.44, r: 0.150, lx: 0.03, lz: 0.03 },
    // 6. East-south shade tree along C. 45A
    { x: se.x - 0.10, z: se.z - 0.28, h: 0.46, r: 0.158, lx: -0.03, lz: -0.02 },
    // 7. NE corner shade tree near C. 45A & east end of graffiti mural
    { x: ne.x - 0.11, z: ne.z + 0.26, h: 0.48, r: 0.162, lx: -0.02, lz: 0.03 },
  ];

  const parkTreeSpecies = [
    "higueron",
    "guanacaste",
    "roble_sabana",
    "poro",
    "jacaranda",
    "guanacaste",
    "higueron",
  ];
  const proceduralParkTrees = [];
  const parkGlbEntries = [];

  for (let i = 0; i < treeSpecs.length; i++) {
    const ts = treeSpecs[i];
    const tree = buildAiryParkShadeTree({
      height: ts.h,
      canopyRadius: ts.r,
      leanX: ts.lx,
      leanZ: ts.lz,
      barkMat,
      foliageMats,
      seedOffset: i,
    });
    tree.position.set(ts.x, lawnY - 0.004, ts.z);
    parkGroup.add(tree);
    proceduralParkTrees.push(tree);

    const wp = layout.localToWorld(ts.x, ts.z);
    const mapped = resolveTreeSpeciesToGlb(parkTreeSpecies[i % parkTreeSpecies.length], i);
    const glbScale = ts.h * 1.12;
    const wMul = mapped.widthMul || 1.04;
    parkGlbEntries.push({
      prefab: mapped.prefab,
      x: wp.x,
      y: baseY + lawnY - 0.004,
      z: wp.z,
      sx: glbScale * wMul,
      sy: glbScale,
      sz: glbScale * wMul,
      rotY: rotY + i * 1.15,
      tintHex: mapped.tintHex,
    });

    // Mount the iconic red-and-white "SEGURIDAD COMUNITARIA / BARRIO ORGANIZADO" sign on the C. 45 tree!
    if (ts.hasSign) {
      const signBoard = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.056, 0.006), securitySignMat);
      signBoard.position.set(ts.x - 0.022, lawnY + 0.145, ts.z + 0.008);
      signBoard.rotation.y = -Math.PI * 0.44;
      signBoard.castShadow = true;
      parkGroup.add(signBoard);
    }
  }

  // --- 6) SUBTLE WARM DUSK / NIGHT ILLUMINATION OVER MURAL & LAWN ---
  const parkLight = new THREE.PointLight(0xffcb78, 0, 3.0, 1.7);
  parkLight.position.set(0.0, 0.42, -0.18);
  parkGroup.add(parkLight);

  if (scene) {
    scene.add(parkGroup);
    registerFloraGlbSwap({
      scene,
      proceduralMeshes: proceduralParkTrees,
      entries: parkGlbEntries,
    });
  }

  // --- 7) KEEP ENTIRE LAWN & 3 SIDEWALKS 100% WALKABLE; ONLY STAMP THIN NORTH MURAL WALL ---
  if (nav && typeof nav.getNavData === "function" && typeof nav.worldToNavGrid === "function") {
    const navData = nav.getNavData();
    const obstacleGrid = navData?.obstacleGrid;
    const roadGrid = navData?.roadGrid;
    if (obstacleGrid) {
      for (let lx = wallStartX + 0.02; lx <= wallEndX - 0.02; lx += 0.06) {
        const wp = layout.localToWorld(lx, wallZ);
        if (!isInChurchMiniPark(wp.x, wp.z, 0.05)) continue;
        const cell = nav.worldToNavGrid(wp.x, wp.z);
        if (!cell) continue;
        const { gx, gz } = cell;
        if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) continue;
        const idx = gz * NAV_RES + gx;
        if (roadGrid && roadGrid[idx] === 1) continue;
        obstacleGrid[idx] = 1;
      }
    }
  }

  const setTimeOfDay = (mode) => {
    if (mode === "night") {
      parkLight.intensity = 1.20;
      lampBulbMat.emissiveIntensity = 1.65;
      muralMat.emissiveIntensity = 0.22;
    } else if (mode === "dusk") {
      parkLight.intensity = 0.65;
      lampBulbMat.emissiveIntensity = 0.95;
      muralMat.emissiveIntensity = 0.12;
    } else {
      parkLight.intensity = 0.0;
      lampBulbMat.emissiveIntensity = 0.08;
      muralMat.emissiveIntensity = 0.0;
    }
  };

  return {
    parkGroup,
    layout,
    parkLight,
    lampBulbMat,
    muralMat,
    setTimeOfDay,
  };
}
