import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import {
  AV66_EAST_SLOPE,
  CALLE_43_SLOPE,
  CALLE_45_SLOPE,
  isInChurchLot,
} from "./geometry.js";
import { getBarkMaps, getGrassDetailMaps } from "./proceduralTextures.js";
import {
  createClusteredCanopyGeometry,
  createTropicalUnderstoryGeometries,
  getSharedFoliageMaterial,
  registerFloraGlbSwap,
  resolveTreeSpeciesToGlb,
} from "./costaRicanFlora.js";

// =========================================================================
// TEMPLO CATÓLICO DE EL BOSQUE & CAPILLA CATÓLICA SANTA MARÍA
// Authentic low-profile modern Costa Rican pavilion sanctuary surrounded by
// tropical gardens, slate-blue retaining wall, curved SW corner, iron picket
// fence (verja), Av. 66 ramp + handrails, and Calle 43 side pedestrian gate.
// =========================================================================

const AV66_NORM_INV = 1 / Math.hypot(1, AV66_EAST_SLOPE);
const C43_NORM_INV = 1 / Math.hypot(1, CALLE_43_SLOPE);
const C45_NORM_INV = 1 / Math.hypot(1, CALLE_45_SLOPE);

// Curb half-width matches roadNormalizer (0.245) + uniform sidewalk (0.22) + small curb lip
export const CHURCH_SIDEWALK_INSET = 0.235;
export const CHURCH_NORTH_INSET = 0.055;

/**
 * Computes the exact world-space and local-space corners of the walled church compound
 * inset cleanly behind the uniform 0.22 pedestrian sidewalks of Calle 43, C. 45, and Av. 66.
 */
export function computeChurchCompoundLayout() {
  // Exact inner lot lines in world space:
  // West:  x = w0 + CALLE_43_SLOPE * z
  // East:  x = e0 + CALLE_45_SLOPE * z
  // South: z = s0 + AV66_EAST_SLOPE * x
  // North: z = n0 + AV66_EAST_SLOPE * x
  const w0 = 5.75 + (0.245 + CHURCH_SIDEWALK_INSET) / C43_NORM_INV;
  const e0 = 8.01 - (0.245 + CHURCH_SIDEWALK_INSET) / C45_NORM_INV;
  const s0 = 1.83 - (0.245 + CHURCH_SIDEWALK_INSET) / AV66_NORM_INV;
  const n0 = 1.83 - 2.08 + CHURCH_NORTH_INSET / AV66_NORM_INV;

  const intersect = (x0, mx, z0, mz) => {
    // x = x0 + mx * (z0 + mz * x) => x * (1 - mx * mz) = x0 + mx * z0
    const x = (x0 + mx * z0) / (1 - mx * mz);
    const z = z0 + mz * x;
    return { x, z };
  };

  const sw = intersect(w0, CALLE_43_SLOPE, s0, AV66_EAST_SLOPE);
  const se = intersect(e0, CALLE_45_SLOPE, s0, AV66_EAST_SLOPE);
  const nw = intersect(w0, CALLE_43_SLOPE, n0, AV66_EAST_SLOPE);
  const ne = intersect(e0, CALLE_45_SLOPE, n0, AV66_EAST_SLOPE);

  const cx = (sw.x + se.x + nw.x + ne.x) * 0.25;
  const cz = (sw.z + se.z + nw.z + ne.z) * 0.25;

  // Align local +X strictly parallel to Av. 66 (eastward) and local +Z southward toward Av. 66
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

// --- PROCEDURAL TEXTURES FOR TEMPLE ROOF, STUCCO & SLATE-BLUE WALL ---

function createTerracottaTileTexture() {
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#c9582e";
  ctx.fillRect(0, 0, size, size);

  // Fine terracotta clay/zinc roof ribs radiating down slope
  for (let x = 0; x < size; x += 6) {
    ctx.fillStyle = "rgba(75, 22, 10, 0.24)";
    ctx.fillRect(x, 0, 2, size);
    ctx.fillStyle = "rgba(255, 196, 154, 0.16)";
    ctx.fillRect(x + 2, 0, 2, size);
  }
  // Horizontal overlapping tile courses
  for (let y = 0; y < size; y += 16) {
    ctx.fillStyle = "rgba(62, 18, 8, 0.18)";
    ctx.fillRect(0, y, size, 2);
    ctx.fillStyle = "rgba(255, 215, 180, 0.08)";
    ctx.fillRect(0, y + 2, size, 1);
  }
  // Warm organic sun-baked clay mottling
  for (let i = 0; i < 160; i++) {
    const px = ((i * 53) % size);
    const py = ((i * 97) % size);
    ctx.fillStyle = i % 2 === 0 ? "rgba(240, 145, 86, 0.12)" : "rgba(110, 38, 18, 0.11)";
    ctx.fillRect(px, py, 6, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 4;
  return tex;
}

function createSlateWallTexture() {
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  // Authentic Costa Rican weathered slate-blue retaining wall from Street View
  ctx.fillStyle = "#5a7882";
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const n = ((x * 29 + y * 73) ^ (x * 11)) & 15;
      if (n < 3) {
        ctx.fillStyle = "rgba(22, 38, 44, 0.08)";
        ctx.fillRect(x, y, 2, 2);
      } else if (n > 12) {
        ctx.fillStyle = "rgba(210, 232, 240, 0.06)";
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }
  // Subtle sidewalk splash patina along bottom edge
  const botGrad = ctx.createLinearGradient(0, size - 24, 0, size);
  botGrad.addColorStop(0, "rgba(28, 40, 44, 0)");
  botGrad.addColorStop(1, "rgba(28, 40, 44, 0.24)");
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, size - 24, size, 24);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

// --- CUSTOM ARCHITECTURAL GEOMETRIES ---

/**
 * Builds the iconic low-pitched polygonal/octagonal fan-shaped hipped roof
 * of Templo Católico de El Bosque with a subtle raised ridge cap and clean UVs.
 */
export function createPolygonalSanctuaryRoofGeometry(verticesXZ, riseHeight = 0.145, peakOffset = [0, -0.02]) {
  const n = verticesXZ.length;
  const positions = [];
  const uvs = [];
  const [px, pz] = peakOffset;

  for (let i = 0; i < n; i++) {
    const a = verticesXZ[i];
    const b = verticesXZ[(i + 1) % n];
    // Outward-facing upper roof facet (counter-clockwise looking from +Y)
    positions.push(a[0], 0, a[1], b[0], 0, b[1], px, riseHeight, pz);
    const edgeLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    uvs.push(0, 0, edgeLen * 2.6, 0, edgeLen * 1.3, 1.0);

    // Underside soffit closing the overhanging eaves
    positions.push(b[0], -0.004, b[1], a[0], -0.004, a[1], px, 0.015, pz);
    uvs.push(0, 0, 1, 0, 0.5, 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a clean 4-sided hipped roof (pyramid or short ridge) for Capilla Santa María & Annex.
 */
function createHippedPavilionRoofGeometry(width, depth, riseHeight, ridgeHalfW = 0.0) {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const rw = Math.min(hw * 0.6, ridgeHalfW);
  const positions = [];
  const uvs = [];

  const pushTri = (a, b, c, ua, ub, uc) => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
  };
  const pushQuad = (a, b, c, d) => {
    pushTri(a, b, c, [0, 0], [1, 0], [1, 1]);
    pushTri(a, c, d, [0, 0], [1, 1], [0, 1]);
  };

  if (rw <= 0.002) {
    // True 4-sided pyramidal hip roof (Capilla Católica Santa María)
    pushTri([-hw, 0, hd], [hw, 0, hd], [0, riseHeight, 0], [0, 0], [1, 0], [0.5, 1]);
    pushTri([hw, 0, hd], [hw, 0, -hd], [0, riseHeight, 0], [0, 0], [1, 0], [0.5, 1]);
    pushTri([hw, 0, -hd], [-hw, 0, -hd], [0, riseHeight, 0], [0, 0], [1, 0], [0.5, 1]);
    pushTri([-hw, 0, -hd], [-hw, 0, hd], [0, riseHeight, 0], [0, 0], [1, 0], [0.5, 1]);
  } else {
    // Short-ridge hip roof (Salón / Anexo parroquial)
    pushQuad([-hw, 0, hd], [hw, 0, hd], [rw, riseHeight, 0], [-rw, riseHeight, 0]);
    pushQuad([hw, 0, -hd], [-hw, 0, -hd], [-rw, riseHeight, 0], [rw, riseHeight, 0]);
    pushTri([hw, 0, hd], [hw, 0, -hd], [rw, riseHeight, 0], [0, 0], [1, 0], [0.5, 1]);
    pushTri([-hw, 0, -hd], [-hw, 0, hd], [-rw, riseHeight, 0], [0, 0], [1, 0], [0.5, 1]);
  }
  // Soffit underside
  pushQuad([-hw, -0.003, -hd], [hw, -0.003, -hd], [hw, -0.003, hd], [-hw, -0.003, hd]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper to create a curved palm trunk + arching crown of Costa Rican garden palms.
 */
function buildSlenderPalmCluster(stems, trunkMat, frondMat, crownshaftMat) {
  const cluster = new THREE.Group();
  const frondGeo = new THREE.ConeGeometry(0.022, 0.14, 4);
  frondGeo.scale(1.0, 1.0, 0.24);
  frondGeo.translate(0, 0.065, 0);

  for (let s = 0; s < stems.length; s++) {
    const st = stems[s];
    const h = st.height;
    const leanX = st.leanX || 0;
    const leanZ = st.leanZ || 0;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(st.x, 0, st.z),
      new THREE.Vector3(st.x + leanX * 0.45, h * 0.52, st.z + leanZ * 0.45),
      new THREE.Vector3(st.x + leanX, h, st.z + leanZ),
    ]);
    const trunkGeo = new THREE.TubeGeometry(curve, 7, st.radius || 0.011, 6, false);
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    cluster.add(trunk);

    const topX = st.x + leanX;
    const topZ = st.z + leanZ;
    const cs = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.048, 6), crownshaftMat);
    cs.position.set(topX, h + 0.018, topZ);
    cluster.add(cs);

    const frondCount = st.fronds || 7;
    for (let f = 0; f < frondCount; f++) {
      const ang = (f / frondCount) * Math.PI * 2 + s * 0.7;
      const frond = new THREE.Mesh(frondGeo, frondMat);
      frond.position.set(topX, h + 0.036, topZ);
      frond.rotation.order = "YXZ";
      frond.rotation.y = ang;
      frond.rotation.x = 0.85 + (f % 2) * 0.28;
      const fScale = (st.frondScale || 1.0) * (0.88 + (f % 3) * 0.12);
      frond.scale.setScalar(fScale);
      frond.castShadow = true;
      cluster.add(frond);
    }
  }
  return cluster;
}

/**
 * Helper to create a dense tropical corner shade tree (SW & SE church garden corners)
 * with realistic forked trunk + layered canopy pads.
 */
function buildGardenShadeTree(height, canopyRadius, barkMat, foliageMats) {
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.026, height * 0.58, 7),
    barkMat
  );
  trunk.position.y = height * 0.29;
  trunk.rotation.z = 0.08;
  trunk.castShadow = true;
  tree.add(trunk);

  const offsets = [
    [0, height * 0.68, 0, 1.0, 0.56, 0.96, 0],
    [canopyRadius * 0.45, height * 0.62, canopyRadius * 0.25, 0.72, 0.46, 0.68, 1],
    [-canopyRadius * 0.42, height * 0.64, -canopyRadius * 0.22, 0.74, 0.48, 0.72, 2],
    [-canopyRadius * 0.18, height * 0.72, canopyRadius * 0.36, 0.66, 0.44, 0.66, 1],
    [canopyRadius * 0.22, height * 0.78, -canopyRadius * 0.16, 0.62, 0.42, 0.60, 2],
  ];
  const crownGeo = createClusteredCanopyGeometry("umbrella", { detail: 1 });
  const crownInst = new THREE.InstancedMesh(crownGeo, getSharedFoliageMaterial("canopy"), offsets.length);
  crownInst.castShadow = true;
  crownInst.receiveShadow = true;
  const crownDummy = new THREE.Object3D();
  const crownColor = new THREE.Color();
  const crownScale = canopyRadius / 0.24;
  for (let i = 0; i < offsets.length; i++) {
    const [ox, oy, oz, sx, sy, sz, mIdx] = offsets[i];
    crownDummy.position.set(ox, oy, oz);
    crownDummy.scale.set(sx * crownScale, sy * crownScale, sz * crownScale);
    crownDummy.rotation.set(0, i * 1.1, 0);
    crownDummy.updateMatrix();
    crownInst.setMatrixAt(i, crownDummy.matrix);
    const srcMat = foliageMats[mIdx % foliageMats.length];
    crownColor.copy(srcMat?.color || new THREE.Color(0x327d3b));
    crownInst.setColorAt(i, crownColor);
  }
  crownInst.instanceMatrix.needsUpdate = true;
  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
  tree.add(crownInst);
  return tree;
}

/**
 * Helper to create the signature Calle 43 trimmed spherical ornamental shrubs
 * (arbustos podados en bola on slender trunks from Street View 12.46.50).
 */
function buildTrimmedSphericalShrub(radius, stemH, barkMat, shrubMat) {
  const g = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, stemH, 6), barkMat);
  stem.position.y = stemH * 0.5;
  stem.castShadow = true;
  g.add(stem);

  const ball = new THREE.InstancedMesh(
    createClusteredCanopyGeometry("shrub", { detail: 1 }),
    getSharedFoliageMaterial("shrub"),
    1
  );
  const bDummy = new THREE.Object3D();
  const bScale = radius / 0.34;
  bDummy.position.set(0, stemH + radius * 0.72, 0);
  bDummy.scale.set(1.06 * bScale, 0.88 * bScale, 1.04 * bScale);
  bDummy.updateMatrix();
  ball.setMatrixAt(0, bDummy.matrix);
  ball.setColorAt(0, shrubMat?.color ? shrubMat.color.clone() : new THREE.Color(0x2f7d3a));
  ball.instanceMatrix.needsUpdate = true;
  if (ball.instanceColor) ball.instanceColor.needsUpdate = true;
  ball.castShadow = false;
  ball.receiveShadow = true;
  g.add(ball);
  return g;
}

/**
 * Builds a spiky Costa Rican garden yucca / dracaena cluster (Calle 43 west garden).
 */
function buildTropicalYuccaCluster(stemMat, leafMat) {
  const g = new THREE.Group();
  const bladeGeo = new THREE.ConeGeometry(0.014, 0.088, 4);
  bladeGeo.scale(1.0, 1.0, 0.28);
  bladeGeo.translate(0, 0.044, 0);

  const heads = [
    { x: 0, z: 0, h: 0.13 },
    { x: -0.025, z: 0.022, h: 0.095 },
    { x: 0.024, z: -0.018, h: 0.11 },
  ];
  for (let i = 0; i < heads.length; i++) {
    const hd = heads[i];
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.012, hd.h, 6), stemMat);
    st.position.set(hd.x, hd.h * 0.5, hd.z);
    g.add(st);

    for (let b = 0; b < 9; b++) {
      const ang = (b / 9) * Math.PI * 2 + i * 0.5;
      const blade = new THREE.Mesh(bladeGeo, leafMat);
      blade.position.set(hd.x, hd.h, hd.z);
      blade.rotation.order = "YXZ";
      blade.rotation.y = ang;
      blade.rotation.x = 0.45 + (b % 3) * 0.28;
      g.add(blade);
    }
  }
  return g;
}

/**
 * Builds the continuous perimeter slate-blue retaining wall + rounded SW corner
 * + dark charcoal iron picket fence (verja) with exact openings for Av. 66 and Calle 43.
 */
function buildPerimeterWallAndFence(localCorners, { slateWallMat, wallCapMat, ironMat, concreteMat }) {
  const group = new THREE.Group();
  const { sw, se, nw, ne } = localCorners;

  const wallH = 0.112;
  const wallT = 0.028;
  const fenceBaseY = wallH + 0.006;
  const fenceTopY = 0.208;
  const fenceH = fenceTopY - fenceBaseY;

  // Store picket transforms for crisp InstancedMesh batching
  const picketPositions = [];
  const picketGeo = new THREE.BoxGeometry(0.005, fenceH, 0.005);

  const addWallFenceSegment = (x0, z0, x1, z1, includeFence = true, customWallH = wallH) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.008) return;
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    const ang = -Math.atan2(dz, dx);

    const wall = new THREE.Mesh(new THREE.BoxGeometry(len + 0.008, customWallH, wallT), slateWallMat);
    wall.position.set(mx, customWallH * 0.5, mz);
    wall.rotation.y = ang;
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);

    // Crisp concrete coping cap along top of slate-blue wall
    const cap = new THREE.Mesh(new THREE.BoxGeometry(len + 0.012, 0.011, wallT + 0.008), wallCapMat);
    cap.position.set(mx, customWallH + 0.004, mz);
    cap.rotation.y = ang;
    cap.receiveShadow = true;
    group.add(cap);

    if (!includeFence) return;

    // Iron fence top, mid-scroll, and bottom horizontal rails
    [fenceBaseY + 0.012, fenceBaseY + 0.032, fenceTopY - 0.006].forEach((ry) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.006, 0.007), ironMat);
      rail.position.set(mx, ry, mz);
      rail.rotation.y = ang;
      rail.castShadow = true;
      group.add(rail);
    });

    // Vertical iron pickets spaced cleanly every ~0.028 units
    const count = Math.max(2, Math.round(len / 0.028));
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      picketPositions.push({
        x: x0 + dx * t,
        y: fenceBaseY + fenceH * 0.5,
        z: z0 + dz * t,
        rotY: ang,
      });
    }
  };

  // --- 1) CURVED SW CORNER (Calle 43 & Av. 66, matching Street View 12.45.34!) ---
  const cornerR = 0.145;
  const swWestStart = { x: sw.x + (nw.x - sw.x) * (cornerR / Math.hypot(nw.x - sw.x, nw.z - sw.z)), z: sw.z - cornerR };
  const swSouthStart = { x: sw.x + cornerR, z: sw.z };
  const arcCenter = { x: swSouthStart.x, z: swWestStart.z };
  const arcSegs = 8;
  for (let i = 0; i < arcSegs; i++) {
    const a0 = Math.PI - (i / arcSegs) * (Math.PI * 0.5);
    const a1 = Math.PI - ((i + 1) / arcSegs) * (Math.PI * 0.5);
    const p0x = arcCenter.x + Math.cos(a0) * cornerR;
    const p0z = arcCenter.z + Math.sin(a0) * cornerR;
    const p1x = arcCenter.x + Math.cos(a1) * cornerR;
    const p1z = arcCenter.z + Math.sin(a1) * cornerR;
    addWallFenceSegment(p0x, p0z, p1x, p1z, true);
  }

  // --- 2) SOUTH WALL ALONG AV. 66 (with wide main ramp entrance opening) ---
  const mainGateMinX = -0.22;
  const mainGateMaxX = 0.04;
  addWallFenceSegment(swSouthStart.x, sw.z, mainGateMinX, sw.z, true);
  addWallFenceSegment(mainGateMaxX, se.z, se.x, se.z, true);

  // Main Av. 66 gate concrete piers + open sliding/double iron gates
  [mainGateMinX, mainGateMaxX].forEach((gx, idx) => {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.215, 0.044), slateWallMat);
    pier.position.set(gx, 0.1075, sw.z);
    pier.castShadow = true;
    pier.receiveShadow = true;
    group.add(pier);

    const pierCap = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.052), wallCapMat);
    pierCap.position.set(gx, 0.218, sw.z);
    group.add(pierCap);

    // Open double iron gate leaves folded neatly beside the gate piers
    const leafW = 0.115;
    const dir = idx === 0 ? -1 : 1;
    const leafFrame = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.008, 0.008), ironMat);
    leafFrame.position.set(gx + dir * (leafW * 0.5 + 0.018), fenceTopY - 0.01, sw.z - 0.024);
    const leafBot = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.095, 0.010), slateWallMat);
    leafBot.position.set(gx + dir * (leafW * 0.5 + 0.018), 0.052, sw.z - 0.024);
    group.add(leafFrame, leafBot);
    for (let k = 0; k < 5; k++) {
      picketPositions.push({
        x: gx + dir * (0.028 + k * 0.022),
        y: fenceBaseY + fenceH * 0.5,
        z: sw.z - 0.024,
        rotY: 0,
      });
    }
  });

  // --- 3) WEST WALL ALONG CALLE 43 (with pedestrian gate + steps matching Street View 12.46.50!) ---
  const lerpWest = (t) => ({
    x: nw.x + (sw.x - nw.x) * t,
    z: nw.z + (sw.z - nw.z) * t,
  });
  const westGateT0 = 0.34;
  const westGateT1 = 0.43;
  const wg0 = lerpWest(westGateT0);
  const wg1 = lerpWest(westGateT1);
  const westCurveT = 1 - cornerR / Math.hypot(sw.x - nw.x, sw.z - nw.z);
  const wCurveEnd = lerpWest(westCurveT);

  addWallFenceSegment(nw.x, nw.z, wg0.x, wg0.z, true);
  addWallFenceSegment(wg1.x, wg1.z, wCurveEnd.x, wCurveEnd.z, true);

  // Calle 43 side pedestrian gate frame, closed iron lattice & concrete steps
  [wg0, wg1].forEach((gp) => {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.216, 0.042), slateWallMat);
    pier.position.set(gp.x, 0.108, gp.z);
    pier.castShadow = true;
    group.add(pier);
  });
  const gateMidX = (wg0.x + wg1.x) * 0.5;
  const gateMidZ = (wg0.z + wg1.z) * 0.5;
  const westAng = -Math.atan2(sw.z - nw.z, sw.x - nw.x);
  const sideGateLen = Math.hypot(wg1.x - wg0.x, wg1.z - wg0.z);
  [0.03, 0.115, 0.205].forEach((ry) => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(sideGateLen, 0.007, 0.008), ironMat);
    bar.position.set(gateMidX, ry, gateMidZ);
    bar.rotation.y = westAng;
    group.add(bar);
  });
  for (let s = 0; s < 4; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.017 * (s + 1), sideGateLen * 0.92), concreteMat);
    step.position.set(gateMidX + 0.015 + s * 0.026, 0.0085 * (s + 1), gateMidZ);
    step.receiveShadow = true;
    group.add(step);
  }

  // --- 4) EAST WALL ALONG C. 45 ---
  addWallFenceSegment(se.x, se.z, ne.x, ne.z, true);

  // --- 5) NORTH BACK BOUNDARY WALL (clean low concrete privacy wall bordering houses) ---
  addWallFenceSegment(nw.x, nw.z, ne.x, ne.z, false, 0.155);

  // Bake all vertical iron fence pickets into 1 ultra-fast InstancedMesh
  const pickets = new THREE.InstancedMesh(picketGeo, ironMat, picketPositions.length);
  pickets.castShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < picketPositions.length; i++) {
    const p = picketPositions[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.updateMatrix();
    pickets.setMatrixAt(i, dummy.matrix);
  }
  pickets.instanceMatrix.needsUpdate = true;
  pickets.computeBoundingSphere();
  group.add(pickets);

  return group;
}

/**
 * Constructs the complete Templo Católico de El Bosque complex:
 * - Elevated manicured garden terrace matching the exact lot quad + curved SW corner
 * - Slate-blue retaining wall + dark charcoal iron picket fence
 * - Main Av. 66 concrete pedestrian ramp with black handrails + Calle 43 side steps/gate
 * - Hero polygonal/octagonal terracotta-roofed modern sanctuary + shaded portico + bronze cross
 * - Capilla Católica Santa María (SE hipped pavilion with slate-blue fascia trim)
 * - Salón / Anexo parroquial (NE terracotta-roofed wing)
 * - Authentic tropical gardens: cluster palms, corner shade trees, Calle 43 spherical shrubs, yuccas & hedges
 */
export function createElBosqueChurchComplex({
  scene = null,
  sidewalkY = 1.136,
  getWalkableGroundY = null,
  nav = null,
} = {}) {
  const layout = computeChurchCompoundLayout();
  const { center, rotY, localCorners } = layout;

  const baseY =
    typeof getWalkableGroundY === "function"
      ? Math.max(getWalkableGroundY(center.x, center.z), sidewalkY)
      : sidewalkY;

  const churchGroup = new THREE.Group();
  churchGroup.name = "TemploCatolicoElBosque";
  churchGroup.position.set(center.x, baseY, center.z);
  churchGroup.rotation.y = rotY;

  // --- SHARED PBR MATERIALS (with distinct roughness/metalness contrast) ---
  const roofTex = createTerracottaTileTexture();
  const slateTex = createSlateWallTexture();
  const grassMaps = getGrassDetailMaps();
  const barkMaps = getBarkMaps();

  const terracottaRoofMat = new THREE.MeshStandardMaterial({
    color: 0xd86234,
    map: roofTex || null,
    roughness: 0.68,
    metalness: 0.08,
    envMapIntensity: 0.22,
  });
  const ridgeCapMat = new THREE.MeshStandardMaterial({
    color: 0xb1431e,
    roughness: 0.62,
    metalness: 0.10,
  });
  const darkFasciaMat = new THREE.MeshStandardMaterial({
    color: 0x4b2a1e,
    roughness: 0.72,
    metalness: 0.08,
  });
  const creamStuccoMat = new THREE.MeshStandardMaterial({
    color: 0xeee9df,
    roughness: 0.88,
    metalness: 0.02,
  });
  const warmStoneBaseMat = new THREE.MeshStandardMaterial({
    color: 0xcbc4b8,
    roughness: 0.90,
    metalness: 0.02,
  });
  const capillaTrimMat = new THREE.MeshStandardMaterial({
    color: 0x8ea3ac,
    roughness: 0.74,
    metalness: 0.05,
  });
  const slateWallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: slateTex || null,
    roughness: 0.86,
    metalness: 0.03,
  });
  if (!slateTex) slateWallMat.color.setHex(0x5a7882);

  const wallCapMat = new THREE.MeshStandardMaterial({
    color: 0xaab7bc,
    roughness: 0.84,
    metalness: 0.03,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x262c32,
    roughness: 0.42,
    metalness: 0.68,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0xc5bfb3,
    roughness: 0.88,
    metalness: 0.02,
  });
  const woodDoorMat = new THREE.MeshStandardMaterial({
    color: 0x5c361e,
    roughness: 0.66,
    metalness: 0.06,
  });
  const bronzeCrossMat = new THREE.MeshStandardMaterial({
    color: 0xe6a834,
    roughness: 0.28,
    metalness: 0.78,
  });
  const brickAccentMat = new THREE.MeshStandardMaterial({
    color: 0x9b422a,
    roughness: 0.82,
    metalness: 0.04,
  });

  // Emissive warm interior window / portico glass material (animated by day/dusk/night)
  const warmWindowMat = new THREE.MeshStandardMaterial({
    color: 0x3b342c,
    emissive: 0xffc66e,
    emissiveIntensity: 0.14,
    roughness: 0.24,
    metalness: 0.18,
  });

  const lawnMat = new THREE.MeshStandardMaterial({
    color: 0x3c8233,
    map: grassMaps?.map || null,
    bumpMap: grassMaps?.bumpMap || null,
    bumpScale: 0.004,
    roughness: 0.92,
    metalness: 0.01,
  });
  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x735b46,
    map: barkMaps?.map || null,
    roughness: 0.92,
    metalness: 0.02,
  });
  const palmTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x948776,
    map: barkMaps?.map || null,
    roughness: 0.88,
    metalness: 0.02,
  });
  const palmCrownMat = new THREE.MeshStandardMaterial({
    color: 0x3f8f3b,
    roughness: 0.74,
    metalness: 0.03,
  });
  const palmFrondMat = new THREE.MeshStandardMaterial({
    color: 0x2e7d32,
    roughness: 0.76,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const foliageMats = [
    new THREE.MeshStandardMaterial({ color: 0x236429, roughness: 0.85, metalness: 0.02 }),
    new THREE.MeshStandardMaterial({ color: 0x337c34, roughness: 0.82, metalness: 0.02 }),
    new THREE.MeshStandardMaterial({ color: 0x49943e, roughness: 0.80, metalness: 0.02 }),
  ];
  const hedgeMat = new THREE.MeshStandardMaterial({
    color: 0x2a6d2e,
    roughness: 0.86,
    metalness: 0.02,
  });
  const shrubBallMat = new THREE.MeshStandardMaterial({
    color: 0x3f8832,
    roughness: 0.82,
    metalness: 0.02,
  });
  const yuccaLeafMat = new THREE.MeshStandardMaterial({
    color: 0x3a7a3e,
    roughness: 0.72,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  // --- 1) ELEVATED GARDEN LAWN TERRACE (matching exact compound + rounded SW corner) ---
  const lawnH = 0.066;
  const { sw, se, nw, ne } = localCorners;
  const cornerR = 0.142;
  const lawnShape = new THREE.Shape();
  // Note: Shape coordinates map (x, y) -> after rotateX(-PI/2) => (x, 0, -y), so use y = -lz
  lawnShape.moveTo(nw.x + 0.012, -(nw.z + 0.012));
  lawnShape.lineTo(ne.x - 0.012, -(ne.z + 0.012));
  lawnShape.lineTo(se.x - 0.012, -(se.z - 0.012));
  lawnShape.lineTo(sw.x + cornerR, -(sw.z - 0.012));
  lawnShape.quadraticCurveTo(sw.x + 0.012, -(sw.z - 0.012), sw.x + 0.012, -(sw.z - cornerR));
  lawnShape.closePath();

  const lawnGeo = new THREE.ExtrudeGeometry(lawnShape, {
    depth: lawnH,
    bevelEnabled: false,
  });
  lawnGeo.rotateX(-Math.PI * 0.5);
  const lawnMesh = new THREE.Mesh(lawnGeo, lawnMat);
  lawnMesh.position.y = 0.002;
  lawnMesh.receiveShadow = true;
  churchGroup.add(lawnMesh);

  // --- 2) PERIMETER SLATE-BLUE RETAINING WALL, CURVED SW CORNER & DARK IRON FENCE ---
  const wallAndFence = buildPerimeterWallAndFence(localCorners, {
    slateWallMat,
    wallCapMat,
    ironMat,
    concreteMat,
  });
  churchGroup.add(wallAndFence);

  // --- 3) MAIN AV. 66 PEDESTRIAN ACCESS RAMP + STEPS + BLACK HANDRAILS (Street View 12.45.16) ---
  const rampCenterX = -0.09;
  const rampStartZ = sw.z + 0.01;
  const rampEndZ = 0.30;
  const rampLen = rampStartZ - rampEndZ;
  const rampW = 0.22;
  const rampRise = lawnH + 0.012;
  const rampSlope = Math.atan2(rampRise, rampLen);

  // Inclined concrete ramp slab
  const rampSlab = new THREE.Mesh(
    new THREE.BoxGeometry(rampW, 0.032, rampLen + 0.02),
    concreteMat
  );
  rampSlab.position.set(rampCenterX, rampRise * 0.5 - 0.008, (rampStartZ + rampEndZ) * 0.5);
  rampSlab.rotation.x = rampSlope;
  rampSlab.receiveShadow = true;
  churchGroup.add(rampSlab);

  // Subtle horizontal concrete step risers etched along the ramp (visible in 12.45.16)
  for (let st = 0; st < 5; st++) {
    const t = (st + 0.5) / 5;
    const sz = rampStartZ - t * rampLen;
    const sy = t * rampRise + 0.006;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(rampW * 0.96, 0.006, 0.012), warmStoneBaseMat);
    strip.position.set(rampCenterX, sy, sz);
    churchGroup.add(strip);
  }

  // Low slate-blue ramp cheek curbs + black metal handrails along both sides
  [-rampW * 0.5 - 0.01, rampW * 0.5 + 0.01].forEach((sideX) => {
    const hx = rampCenterX + sideX;
    const railLen = Math.hypot(rampLen, rampRise);
    const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, railLen, 6), ironMat);
    topRail.position.set(hx, rampRise * 0.5 + 0.068, (rampStartZ + rampEndZ) * 0.5);
    topRail.rotation.x = Math.PI * 0.5 + rampSlope;
    topRail.castShadow = true;
    churchGroup.add(topRail);

    // 3 vertical handrail stanchion posts
    [0.06, 0.5, 0.94].forEach((t) => {
      const pz = rampStartZ - t * rampLen;
      const py = t * rampRise;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.070, 6), ironMat);
      post.position.set(hx, py + 0.035, pz);
      post.castShadow = true;
      churchGroup.add(post);
    });
  });

  // Paved entrance plaza landing pad linking ramp to main portico & Capilla path
  const plazaPad = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.016, 0.24), warmStoneBaseMat);
  plazaPad.position.set(-0.08, lawnH + 0.008, 0.24);
  plazaPad.receiveShadow = true;
  churchGroup.add(plazaPad);

  // Narrow stone garden walkway connecting front plaza to Capilla Santa María
  const capillaWalk = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.014, 0.09), warmStoneBaseMat);
  capillaWalk.position.set(0.16, lawnH + 0.007, 0.30);
  capillaWalk.receiveShadow = true;
  churchGroup.add(capillaWalk);

  // --- 4) HERO STRUCTURE: MAIN SANCTUARY (TEMPLO CATÓLICO DE EL BOSQUE) ---
  // Iconic wide polygonal/octagonal fan-shaped low-pitched terracotta roof (Satellite 12.47.32)
  const templeX = -0.10;
  const templeZ = -0.05;
  const templeFloorY = lawnH + 0.014;
  const eaveHeight = 0.195; // Low-profile modern Costa Rican pavilion height above lawn
  const roofRise = 0.142;

  const sanctuaryGroup = new THREE.Group();
  sanctuaryGroup.position.set(templeX, templeFloorY, templeZ);

  // 8-sided asymmetric fan-shaped octagon faithfully mirroring Google Maps satellite silhouette
  const roofOutlineXZ = [
    [-0.24, 0.34],   // SW front portico eave
    [0.18, 0.34],    // SE front portico eave
    [0.37, 0.16],    // East-SE flare
    [0.36, -0.14],   // East-NE corner (meets parish annex)
    [0.14, -0.35],   // NE back
    [-0.18, -0.35],  // NW back
    [-0.38, -0.12],  // West-NW flare
    [-0.39, 0.16],   // West-SW flare
  ];

  // Recessed interior sanctuary walls (inset ~0.075 inside the wide overhanging eaves)
  const wallShape = new THREE.Shape();
  const wallScale = 0.80;
  for (let i = 0; i < roofOutlineXZ.length; i++) {
    const [vx, vz] = roofOutlineXZ[i];
    const wx = vx * wallScale;
    const wy = -vz * wallScale;
    if (i === 0) wallShape.moveTo(wx, wy);
    else wallShape.lineTo(wx, wy);
  }
  wallShape.closePath();

  const wallGeo = new THREE.ExtrudeGeometry(wallShape, {
    depth: eaveHeight - 0.008,
    bevelEnabled: false,
  });
  wallGeo.rotateX(-Math.PI * 0.5);
  const sanctuaryWalls = new THREE.Mesh(wallGeo, creamStuccoMat);
  sanctuaryWalls.castShadow = true;
  sanctuaryWalls.receiveShadow = true;
  sanctuaryGroup.add(sanctuaryWalls);

  // Stone foundation plinth skirt anchoring the sanctuary onto the garden terrace
  const plinthGeo = new THREE.ExtrudeGeometry(wallShape, { depth: 0.036, bevelEnabled: false });
  plinthGeo.rotateX(-Math.PI * 0.5);
  const plinth = new THREE.Mesh(plinthGeo, warmStoneBaseMat);
  plinth.scale.set(1.03, 1, 1.03);
  plinth.receiveShadow = true;
  sanctuaryGroup.add(plinth);

  // Shaded south-facing open-air entrance portico (facing Av. 66 ramp!)
  const porticoFloor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.016, 0.11), warmStoneBaseMat);
  porticoFloor.position.set(-0.02, 0.008, 0.30);
  porticoFloor.receiveShadow = true;
  sanctuaryGroup.add(porticoFloor);

  // Open-air portico structural dark timber columns along the front overhang
  [-0.20, -0.09, 0.07, 0.16].forEach((colX) => {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.016, eaveHeight, 0.016), darkFasciaMat);
    col.position.set(colX, eaveHeight * 0.5, 0.325);
    col.castShadow = true;
    sanctuaryGroup.add(col);
  });

  // Wide recessed double entrance doors + warm glowing side clerestory/nave windows
  const doorRecess = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.145, 0.018), woodDoorMat);
  doorRecess.position.set(-0.02, 0.074, 0.272);
  sanctuaryGroup.add(doorRecess);

  const transomGlow = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.036, 0.014), warmWindowMat);
  transomGlow.position.set(-0.02, 0.158, 0.274);
  sanctuaryGroup.add(transomGlow);

  // Side recessed warm sanctuary windows on West & East diagonal walls
  [
    { x: -0.265, z: 0.12, ry: 0.58 },
    { x: -0.265, z: -0.10, ry: -0.58 },
    { x: 0.255, z: 0.12, ry: -0.58 },
  ].forEach((win) => {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.088, 0.016), darkFasciaMat);
    frame.position.set(win.x, 0.112, win.z);
    frame.rotation.y = win.ry;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.072, 0.020), warmWindowMat);
    glass.position.set(win.x, 0.112, win.z);
    glass.rotation.y = win.ry;
    sanctuaryGroup.add(frame, glass);
  });

  // Wooden church porch benches glimpsed inside the shaded Av. 66 portico (Street View 12.45.16)
  [-0.145, 0.11].forEach((bx) => {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.024, 0.028), woodDoorMat);
    bench.position.set(bx, 0.024, 0.295);
    sanctuaryGroup.add(bench);
  });

  // Dark overhanging fascia rim wrapping all 8 sides of the polygonal roof
  for (let i = 0; i < roofOutlineXZ.length; i++) {
    const a = roofOutlineXZ[i];
    const b = roofOutlineXZ[(i + 1) % roofOutlineXZ.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[1] + b[1]) * 0.5;
    const ang = -Math.atan2(b[1] - a[1], b[0] - a[0]);

    const fascia = new THREE.Mesh(new THREE.BoxGeometry(len + 0.014, 0.024, 0.016), darkFasciaMat);
    fascia.position.set(mx, eaveHeight - 0.008, mz);
    fascia.rotation.y = ang;
    fascia.castShadow = true;
    sanctuaryGroup.add(fascia);
  }

  // Hero polygonal terracotta hipped roof
  const peakOffset = [-0.01, -0.02];
  const mainRoofGeo = createPolygonalSanctuaryRoofGeometry(roofOutlineXZ, roofRise, peakOffset);
  const mainRoof = new THREE.Mesh(mainRoofGeo, terracottaRoofMat);
  mainRoof.position.y = eaveHeight;
  mainRoof.castShadow = true;
  mainRoof.receiveShadow = true;
  sanctuaryGroup.add(mainRoof);

  // Radiating terracotta hip ridge tiles along every polygonal roof hip
  const peakVec = new THREE.Vector3(peakOffset[0], eaveHeight + roofRise, peakOffset[1]);
  for (let i = 0; i < roofOutlineXZ.length; i++) {
    const [vx, vz] = roofOutlineXZ[i];
    const eaveVec = new THREE.Vector3(vx, eaveHeight + 0.004, vz);
    const hipLen = peakVec.distanceTo(eaveVec);
    const hipMid = peakVec.clone().add(eaveVec).multiplyScalar(0.5);
    const hipGeo = new THREE.CylinderGeometry(0.008, 0.010, hipLen, 5);
    const hip = new THREE.Mesh(hipGeo, ridgeCapMat);
    hip.position.copy(hipMid);
    hip.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      eaveVec.clone().sub(peakVec).normalize()
    );
    sanctuaryGroup.add(hip);
  }

  // Subtle central roof lantern/finial cap + modern golden-bronze cross
  const roofCap = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.056, 0.022, 8), ridgeCapMat);
  roofCap.position.set(peakOffset[0], eaveHeight + roofRise + 0.004, peakOffset[1]);
  sanctuaryGroup.add(roofCap);

  const crossGroup = new THREE.Group();
  const vCross = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.145, 0.016), bronzeCrossMat);
  vCross.position.y = 0.072;
  const hCross = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.016, 0.016), bronzeCrossMat);
  hCross.position.y = 0.105;
  vCross.castShadow = true;
  hCross.castShadow = true;
  crossGroup.add(vCross, hCross);
  crossGroup.position.set(peakOffset[0], eaveHeight + roofRise + 0.012, peakOffset[1]);
  sanctuaryGroup.add(crossGroup);

  churchGroup.add(sanctuaryGroup);

  // --- 5) CAPILLA CATÓLICA SANTA MARÍA (SE corner pavilion, Street View 12.49.13 & Satellite) ---
  const capillaGroup = new THREE.Group();
  capillaGroup.position.set(0.28, templeFloorY, 0.34);

  const capW = 0.25;
  const capD = 0.24;
  const capH = 0.158;
  const capBody = new THREE.Mesh(new THREE.BoxGeometry(capW, capH, capD), creamStuccoMat);
  capBody.position.y = capH * 0.5;
  capBody.castShadow = true;
  capBody.receiveShadow = true;
  capillaGroup.add(capBody);

  // Signature pale slate-blue horizontal fascia band right beneath Capilla eaves (Street View 12.49.13!)
  const capBand = new THREE.Mesh(new THREE.BoxGeometry(capW + 0.024, 0.026, capD + 0.024), capillaTrimMat);
  capBand.position.y = capH - 0.012;
  capBand.castShadow = true;
  capillaGroup.add(capBand);

  // Dark eaves trim & warm recessed Capilla windows facing Av. 66 & C. 45
  const capWinS = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.062, 0.012), warmWindowMat);
  capWinS.position.set(0, 0.085, capD * 0.5 + 0.003);
  const capWinE = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.062, 0.10), warmWindowMat);
  capWinE.position.set(capW * 0.5 + 0.003, 0.085, 0);
  capillaGroup.add(capWinS, capWinE);

  // Small terracotta brick accent chimney/pilaster on SE flank (visible in Street View 12.49.13)
  const brickPillar = new THREE.Mesh(new THREE.BoxGeometry(0.032, capH + 0.068, 0.032), brickAccentMat);
  brickPillar.position.set(capW * 0.5 + 0.006, (capH + 0.068) * 0.5, -0.02);
  brickPillar.castShadow = true;
  capillaGroup.add(brickPillar);

  // 4-sided pyramidal hipped terracotta roof
  const capRoof = new THREE.Mesh(
    createHippedPavilionRoofGeometry(capW + 0.055, capD + 0.055, 0.095, 0.0),
    terracottaRoofMat
  );
  capRoof.position.y = capH;
  capRoof.castShadow = true;
  capRoof.receiveShadow = true;
  capillaGroup.add(capRoof);

  churchGroup.add(capillaGroup);

  // Covered low walkway roof linking Main Sanctuary to Capilla Santa María
  const breezewayRoof = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.018, 0.12), darkFasciaMat);
  breezewayRoof.position.set(0.14, templeFloorY + 0.155, 0.22);
  breezewayRoof.castShadow = true;
  churchGroup.add(breezewayRoof);

  // --- 6) SALÓN / ANEXO PARROQUIAL (NE terracotta-roofed rectangular wing along C. 45) ---
  const annexGroup = new THREE.Group();
  annexGroup.position.set(0.32, templeFloorY, -0.34);

  const anxW = 0.34;
  const anxD = 0.44;
  const anxH = 0.175;
  const anxBody = new THREE.Mesh(new THREE.BoxGeometry(anxW, anxH, anxD), creamStuccoMat);
  anxBody.position.y = anxH * 0.5;
  anxBody.castShadow = true;
  anxBody.receiveShadow = true;
  annexGroup.add(anxBody);

  // East windows facing C. 45
  [-0.11, 0.09].forEach((wz) => {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.065, 0.095), warmWindowMat);
    w.position.set(anxW * 0.5 + 0.003, 0.105, wz);
    annexGroup.add(w);
  });

  const anxFascia = new THREE.Mesh(new THREE.BoxGeometry(anxW + 0.04, 0.020, anxD + 0.04), darkFasciaMat);
  anxFascia.position.y = anxH - 0.006;
  annexGroup.add(anxFascia);

  const anxRoof = new THREE.Mesh(
    createHippedPavilionRoofGeometry(anxW + 0.055, anxD + 0.055, 0.105, 0.075),
    terracottaRoofMat
  );
  anxRoof.position.y = anxH;
  anxRoof.castShadow = true;
  anxRoof.receiveShadow = true;
  annexGroup.add(anxRoof);

  churchGroup.add(annexGroup);

  // Compact NW back parish room tucked behind the octagonal sanctuary (matching Satellite 12.47.32)
  const nwRoom = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.155, 0.22), creamStuccoMat);
  nwRoom.position.set(-0.34, templeFloorY + 0.0775, -0.53);
  nwRoom.castShadow = true;
  nwRoom.receiveShadow = true;
  churchGroup.add(nwRoom);

  const nwRoof = new THREE.Mesh(
    createHippedPavilionRoofGeometry(0.32, 0.26, 0.065, 0.06),
    terracottaRoofMat
  );
  nwRoof.position.set(-0.34, templeFloorY + 0.155, -0.53);
  nwRoof.castShadow = true;
  churchGroup.add(nwRoof);

  // --- 7) LUSH TROPICAL GARDENS SURROUNDING THE TEMPLE (ALL 5 STREET VIEW SHOTS!) ---
  const gardenY = lawnH + 0.002;

  // A) Tall slender palm cluster left of Av. 66 entrance ramp (Street View 12.45.16)
  const palmLeftRamp = buildSlenderPalmCluster(
    [
      { x: -0.27, z: 0.50, height: 0.34, leanX: -0.025, leanZ: 0.02, fronds: 8, frondScale: 1.05 },
      { x: -0.24, z: 0.46, height: 0.27, leanX: 0.015, leanZ: 0.015, fronds: 7, frondScale: 0.90 },
      { x: -0.30, z: 0.45, height: 0.23, leanX: -0.03, leanZ: -0.01, fronds: 6, frondScale: 0.82 },
    ],
    palmTrunkMat,
    palmFrondMat,
    palmCrownMat
  );
  palmLeftRamp.position.y = gardenY;
  churchGroup.add(palmLeftRamp);

  // B) Graceful 3-stem palm cluster right of Av. 66 entrance ramp & toward Capilla (Street View 12.45.16 & 12.49.13)
  const palmRightRamp = buildSlenderPalmCluster(
    [
      { x: 0.10, z: 0.47, height: 0.35, leanX: 0.02, leanZ: 0.02, fronds: 8, frondScale: 1.02 },
      { x: 0.14, z: 0.52, height: 0.29, leanX: 0.03, leanZ: 0.01, fronds: 7, frondScale: 0.92 },
      { x: 0.07, z: 0.53, height: 0.24, leanX: -0.015, leanZ: 0.025, fronds: 6, frondScale: 0.82 },
    ],
    palmTrunkMat,
    palmFrondMat,
    palmCrownMat
  );
  palmRightRamp.position.y = gardenY;
  churchGroup.add(palmRightRamp);

  // C) West Calle 43 garden fan-palm & spiky yuccas flanking the west gate (Street View 12.46.50)
  const palmWestGate = buildSlenderPalmCluster(
    [
      { x: -0.46, z: -0.31, height: 0.26, leanX: -0.02, leanZ: 0.01, fronds: 8, frondScale: 0.96 },
      { x: -0.42, z: -0.35, height: 0.20, leanX: 0.01, leanZ: -0.015, fronds: 6, frondScale: 0.80 },
    ],
    palmTrunkMat,
    palmFrondMat,
    palmCrownMat
  );
  palmWestGate.position.y = gardenY;
  churchGroup.add(palmWestGate);

  const westYucca = buildTropicalYuccaCluster(palmTrunkMat, yuccaLeafMat);
  westYucca.position.set(-0.47, gardenY, -0.01);
  churchGroup.add(westYucca);

  // D) Corner tropical shade trees: SW curved corner (Street View 12.45.34) & SE corner (Street View 12.49.13)
  const swTree = buildGardenShadeTree(0.46, 0.175, barkMat, foliageMats);
  swTree.position.set(-0.46, gardenY, 0.52);
  churchGroup.add(swTree);

  const seTree = buildGardenShadeTree(0.38, 0.145, barkMat, foliageMats);
  seTree.position.set(0.44, gardenY, 0.56);
  churchGroup.add(seTree);

  // E) Signature trimmed ornamental shrubs along Calle 43 sidewalk edge (Street View 12.46.50!)
  const churchBallShrubMeshes = [];
  const churchBallShrubSpecs = [
    { x: -0.635, z: -0.45, r: 0.056, stemH: 0.068 },
    { x: -0.648, z: 0.10, r: 0.068, stemH: 0.056 },
  ];
  churchBallShrubSpecs.forEach((sh) => {
    const ballShrub = buildTrimmedSphericalShrub(sh.r, sh.stemH, barkMat, shrubBallMat);
    ballShrub.position.set(sh.x, 0.002, sh.z);
    churchGroup.add(ballShrub);
    churchBallShrubMeshes.push(ballShrub);
  });

  // F) Manicured ornamental garden hedges framing the front portico, Capilla & C. 45 garden
  const hedgeSpots = [
    { x: -0.38, z: 0.34, sx: 0.13, sy: 0.062, sz: 0.09 },
    { x: 0.16, z: 0.58, sx: 0.24, sy: 0.068, sz: 0.10 },
    { x: 0.32, z: 0.56, sx: 0.16, sy: 0.072, sz: 0.11 },
    { x: 0.48, z: 0.14, sx: 0.10, sy: 0.068, sz: 0.20 },
    { x: -0.47, z: 0.24, sx: 0.10, sy: 0.062, sz: 0.18 },
    { x: -0.19, z: 0.34, sx: 0.08, sy: 0.052, sz: 0.07 },
  ];
  const bushGeo = createClusteredCanopyGeometry("shrub", { detail: 1 });
  const churchUnderstory = createTropicalUnderstoryGeometries();
  const hedgeShrubItems = [];
  const hedgeTropicalItems = [];
  for (let i = 0; i < hedgeSpots.length; i++) {
    const h = hedgeSpots[i];
    if (i % 3 === 2) {
      hedgeTropicalItems.push({ h, i });
    } else {
      hedgeShrubItems.push({ h, i });
    }
  }
  const hDummy = new THREE.Object3D();
  const hCol = new THREE.Color();
  const churchHedgeMeshes = [];
  if (hedgeShrubItems.length > 0) {
    const bushInst = new THREE.InstancedMesh(bushGeo, getSharedFoliageMaterial("shrub"), hedgeShrubItems.length);
    bushInst.castShadow = false;
    bushInst.receiveShadow = true;
    for (let k = 0; k < hedgeShrubItems.length; k++) {
      const { h, i } = hedgeShrubItems[k];
      hDummy.position.set(h.x, gardenY + h.sy * 0.45, h.z);
      hDummy.scale.set(h.sx * 1.15, h.sy * 1.25, h.sz * 1.15);
      hDummy.rotation.set(0, i * 0.8, 0);
      hDummy.updateMatrix();
      bushInst.setMatrixAt(k, hDummy.matrix);
      const srcMat = i % 2 === 0 ? hedgeMat : foliageMats[1];
      hCol.copy(srcMat?.color || new THREE.Color(0x2e7a38));
      bushInst.setColorAt(k, hCol);
    }
    bushInst.instanceMatrix.needsUpdate = true;
    if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
    churchGroup.add(bushInst);
    churchHedgeMeshes.push(bushInst);
  }
  if (hedgeTropicalItems.length > 0) {
    const tropInst = new THREE.InstancedMesh(
      churchUnderstory.broadLeaf,
      getSharedFoliageMaterial("understory"),
      hedgeTropicalItems.length
    );
    tropInst.castShadow = false;
    tropInst.receiveShadow = true;
    for (let k = 0; k < hedgeTropicalItems.length; k++) {
      const { h, i } = hedgeTropicalItems[k];
      hDummy.position.set(h.x, gardenY, h.z);
      hDummy.scale.set(h.sx * 1.45, h.sy * 1.75, h.sz * 1.45);
      hDummy.rotation.set(0, i * 0.8, 0);
      hDummy.updateMatrix();
      tropInst.setMatrixAt(k, hDummy.matrix);
      hCol.setHex(0xffffff);
      tropInst.setColorAt(k, hCol);
    }
    tropInst.instanceMatrix.needsUpdate = true;
    if (tropInst.instanceColor) tropInst.instanceColor.needsUpdate = true;
    churchGroup.add(tropInst);
    churchHedgeMeshes.push(tropInst);
  }

  // --- 8) WARM PORTICO DUSK / NIGHT ILLUMINATION ---
  const porticoLight = new THREE.PointLight(0xffbe66, 0, 2.8, 1.7);
  porticoLight.position.set(templeX - 0.02, templeFloorY + 0.17, templeZ + 0.36);
  porticoLight.visible = false;
  churchGroup.add(porticoLight);

  if (scene) {
    scene.add(churchGroup);

    const churchTreeSpecs = [
      { lx: -0.46, lz: 0.52, species: "guanacaste", variant: 2, scale: 0.54, rotOffset: 0.45 },
      { lx: 0.44, lz: 0.56, species: "roble_sabana", variant: 0, scale: 0.46, rotOffset: 1.85 },
    ];
    const churchGlbEntries = churchTreeSpecs.map((spec) => {
      const wp = layout.localToWorld(spec.lx, spec.lz);
      const mapped = resolveTreeSpeciesToGlb(spec.species, spec.variant);
      const wMul = mapped.widthMul || 1.04;
      return {
        prefab: mapped.prefab,
        x: wp.x,
        y: baseY + gardenY,
        z: wp.z,
        sx: spec.scale * wMul,
        sy: spec.scale,
        sz: spec.scale * wMul,
        rotY: rotY + spec.rotOffset,
        tintHex: mapped.tintHex,
      };
    });
    const churchShrubPrefabs = ["sotobosque", "veranera", "sn_helecho"];
    hedgeSpots.forEach((h, i) => {
      const wp = layout.localToWorld(h.x, h.z);
      churchGlbEntries.push({
        prefab: churchShrubPrefabs[i % churchShrubPrefabs.length],
        x: wp.x,
        y: baseY + gardenY - 0.012,
        z: wp.z,
        scale: THREE.MathUtils.clamp((h.sx + h.sz) * 0.45, 0.09, 0.15),
        rotY: rotY + i * 0.9,
        preserveY: true,
      });
    });
    churchBallShrubSpecs.forEach((sh, i) => {
      const wp = layout.localToWorld(sh.x, sh.z);
      churchGlbEntries.push({
        prefab: i % 2 === 0 ? "veranera" : "sotobosque",
        x: wp.x,
        y: baseY - 0.012,
        z: wp.z,
        scale: 0.105,
        rotY: rotY + i * 1.4,
        preserveY: true,
      });
    });
    const churchPalmSpecs = [
      { lx: -0.27, lz: 0.50, height: 0.34 },
      { lx: -0.24, lz: 0.46, height: 0.27 },
      { lx: 0.10, lz: 0.47, height: 0.35 },
      { lx: 0.14, lz: 0.52, height: 0.29 },
      { lx: -0.46, lz: -0.31, height: 0.26 },
    ];
    churchPalmSpecs.forEach((p, i) => {
      const wp = layout.localToWorld(p.lx, p.lz);
      churchGlbEntries.push({
        prefab: i % 2 === 0 ? "palma_1" : "palma_2",
        x: wp.x,
        y: baseY + gardenY - 0.015,
        z: wp.z,
        scale: p.height * 1.18,
        rotY: rotY + i * 1.25,
        preserveY: true,
      });
    });
    registerFloraGlbSwap({
      scene,
      proceduralMeshes: [
        swTree,
        seTree,
        palmLeftRamp,
        palmRightRamp,
        palmWestGate,
        ...churchHedgeMeshes,
        ...churchBallShrubMeshes,
      ],
      entries: churchGlbEntries,
    });
  }

  // --- 9) STAMP WALLED COMPOUND INTO OBSTACLE GRID (keeping all 3 sidewalks 100% walkable!) ---
  if (nav && typeof nav.getNavData === "function" && typeof nav.worldToNavGrid === "function") {
    const navData = nav.getNavData();
    const obstacleGrid = navData?.obstacleGrid;
    const roadGrid = navData?.roadGrid;
    if (obstacleGrid) {
      const step = 0.075;
      for (let lx = -0.58; lx <= 0.60; lx += step) {
        for (let lz = -0.72; lz <= 0.72; lz += step) {
          // Leave the Av. 66 ramp entrance apron slightly indented so players can walk right to the gate
          if (lz > 0.60 && lx >= -0.20 && lx <= 0.02) continue;
          const wp = layout.localToWorld(lx, lz);
          if (!isInChurchLot(wp.x, wp.z, -0.18)) continue;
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
  }

  const setTimeOfDay = (mode) => {
    if (mode === "night") {
      warmWindowMat.emissiveIntensity = 1.25;
      porticoLight.intensity = 1.35;
    } else if (mode === "dusk") {
      warmWindowMat.emissiveIntensity = 0.72;
      porticoLight.intensity = 0.75;
    } else {
      warmWindowMat.emissiveIntensity = 0.10;
      porticoLight.intensity = 0.0;
    }
    porticoLight.visible = porticoLight.intensity > 0.001;
  };

  return {
    churchGroup,
    layout,
    porticoLight,
    warmWindowMat,
    setTimeOfDay,
  };
}
