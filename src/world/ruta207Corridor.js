import * as THREE from "three";
import { CURB_HEIGHT } from "../config/constants.js";
import {
  DIAG_66_MALEZA_MAX_WIDTH,
  RUTA_207_HALF_WIDTH,
  RUTA_207_POLYLINE,
  RUTA_207_WEST_MALEZA_WIDTH,
  createSeededRng,
  getDiag66CenterX,
  isInDiag66MedianIsland,
  isInRuta207WestMaleza,
  isOnDiag66Bridge,
  isOnRuta207Bridge,
} from "./geometry.js";
import {
  computeTreeTrunkRadius,
  createHeroNativeTree,
  registerFloraGlbSwap,
  registerTreeCollider,
} from "./costaRicanFlora.js";

/**
 * Smooth elevation factor along Ruta Nacional Secundaria 207:
 * - Low near Av. 66 fork (z ~ 4.5)
 * - Climbs gradually into a lush highway cut / hillside (z ~ 7.3..10.3)
 * - Drops smoothly back down approaching Parque Los Saucitos & Río Tiribí (z ~ 11.0..12.4)
 */
export function getRuta207SlopeFactor(wz) {
  const rise = THREE.MathUtils.smoothstep(wz, 4.55, 7.60);
  const fall = 1.0 - THREE.MathUtils.smoothstep(wz, 10.25, 12.40);
  return rise * fall;
}

/**
 * Interpolates X and unit tangent (tx, tz) along the smooth RUTA_207_POLYLINE
 * at any wz coordinate between -4.0 and 15.8.
 */
function sampleRuta207(wz) {
  const pts = RUTA_207_POLYLINE;
  let x0 = pts[0][0], z0 = pts[0][1], x1 = pts[1][0], z1 = pts[1][1];
  for (let i = 0; i < pts.length - 1; i++) {
    if (wz <= pts[i + 1][1] || i === pts.length - 2) {
      x0 = pts[i][0]; z0 = pts[i][1];
      x1 = pts[i + 1][0]; z1 = pts[i + 1][1];
      break;
    }
  }
  const dz = z1 - z0;
  const dx = x1 - x0;
  const t = Math.abs(dz) > 1e-6 ? (wz - z0) / dz : 0;
  const x = x0 + dx * t;
  const len = Math.hypot(dx, dz) || 1;
  // Unit tangent pointing toward increasing Z (+Z), and unit right-hand perpendicular (+X side)
  const tx = dx / len;
  const tz = dz / len;
  const nx = tz;
  const nz = -tx;
  return { x, z: wz, tx, tz, nx, nz };
}

/**
 * Realistic multi-blade arching tropical grass clump (zacate estrella / guinea).
 * Anchored at bottom-center (y = 0) with root-to-tip vertex color gradient
 * so roadside maleza drapes organically down slopes instead of looking like cones.
 */
export function createTropicalGrassClumpGeometry() {
  const positions = [];
  const colors = [];
  const indices = [];
  const baseCol = new THREE.Color(0x1f3d16);
  const midCol = new THREE.Color(0x3f7126);
  const tipCol = new THREE.Color(0x88aa45);
  const tmpCol = new THREE.Color();

  const bladeCount = 7;
  const segs = 3;
  let vOffset = 0;

  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2 + (b % 2) * 0.24;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const px = -sinA;
    const pz = cosA;

    const bladeH = 0.095 + ((b * 37) % 10) * 0.0085;
    const archReach = 0.045 + ((b * 19) % 7) * 0.007;
    const baseW = 0.017;

    for (let s = 0; s <= segs; s++) {
      const f = s / segs;
      const w = baseW * (1 - f * 0.88);
      const r = archReach * f * f;
      const y = bladeH * (f - 0.26 * f * f * f);
      const cx = cosA * r;
      const cz = sinA * r;

      if (f < 0.5) {
        tmpCol.copy(baseCol).lerp(midCol, f * 2);
      } else {
        tmpCol.copy(midCol).lerp(tipCol, (f - 0.5) * 2);
      }

      if (s === segs) {
        positions.push(cx, y, cz);
        colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
      } else {
        positions.push(cx - px * w, y, cz - pz * w);
        positions.push(cx + px * w, y, cz + pz * w);
        colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
        colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
      }
    }

    for (let s = 0; s < segs - 1; s++) {
      const i0 = vOffset + s * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      indices.push(i0, i1, i2, i1, i3, i2);
    }
    const lastPair = vOffset + (segs - 1) * 2;
    const tip = lastPair + 2;
    indices.push(lastPair, lastPair + 1, tip);
    vOffset += segs * 2 + 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Multi-lobe organic tropical bush geometry (replaces flat single dodecahedrons).
 * Anchored near bottom-center (y = 0) with shaded lower leaves and sunlit top lobes.
 */
export function createLayeredShrubGeometry() {
  const lobes = [
    { ox: 0.0, oy: 0.065, oz: 0.0, sx: 0.105, sy: 0.078, sz: 0.095, shade: 1.04 },
    { ox: 0.068, oy: 0.048, oz: 0.036, sx: 0.082, sy: 0.060, sz: 0.076, shade: 0.90 },
    { ox: -0.066, oy: 0.052, oz: -0.032, sx: 0.084, sy: 0.064, sz: 0.078, shade: 0.96 },
    { ox: 0.015, oy: 0.046, oz: -0.060, sx: 0.078, sy: 0.056, sz: 0.072, shade: 0.84 },
  ];

  const positions = [];
  const colors = [];
  const indices = [];
  let vOffset = 0;

  for (const lobe of lobes) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      // Slight organic ripple so every bush reads soft and botanical
      const ripple = 0.90 + 0.16 * Math.sin(vx * 3.7 + vz * 2.9) * Math.cos(vy * 3.1);
      const x = lobe.ox + vx * lobe.sx * ripple;
      const y = Math.max(0.0, lobe.oy + vy * lobe.sy * ripple);
      const z = lobe.oz + vz * lobe.sz * ripple;
      positions.push(x, y, z);

      const sun = THREE.MathUtils.clamp((vy + 1.0) * 0.5, 0, 1);
      const r = (0.20 + 0.18 * sun) * lobe.shade;
      const gr = (0.36 + 0.24 * sun) * lobe.shade;
      const b = (0.14 + 0.09 * sun) * lobe.shade;
      colors.push(r, gr, b);
    }
    const idx = g.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices.push(idx.getX(i) + vOffset);
      }
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices.push(i + vOffset);
      }
    }
    vOffset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  merged.setIndex(indices);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds a continuous flat/draped quad ribbon along wzStart..wzEnd aligned with Ruta 207.
 */
function buildRuta207Ribbon({
  wzStart,
  wzEnd,
  step = 0.30,
  offsetMin,
  offsetMax,
  getY,
  getWidth = null,
}) {
  const positions = [];
  const uvs = [];
  const indices = [];

  const samples = [];
  for (let wz = wzStart; wz < wzEnd; wz += step) samples.push(wz);
  samples.push(wzEnd);

  let totalArc = 0;
  for (let i = 0; i < samples.length; i++) {
    const wz = samples[i];
    const s = sampleRuta207(wz);
    if (i > 0) {
      const prev = sampleRuta207(samples[i - 1]);
      totalArc += Math.hypot(s.x - prev.x, s.z - prev.z);
    }
    const dyn = getWidth ? getWidth(wz, s) : { min: offsetMin, max: offsetMax };
    const xL = s.x + s.nx * dyn.min;
    const zL = s.z + s.nz * dyn.min;
    const xR = s.x + s.nx * dyn.max;
    const zR = s.z + s.nz * dyn.max;
    const yL = getY(wz, 0, xL, zL);
    const yR = getY(wz, 1, xR, zR);

    positions.push(xL, yL, zL, xR, yR, zR);
    uvs.push(0, totalArc * 0.5, 1, totalArc * 0.5);

    if (i > 0) {
      const a = (i - 1) * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a multi-segment sloped green embankment (talud) with vertex color blending
 * from damp soil/moss at the drainage gutter up to lush tropical greens & dry straw tips.
 */
function buildSlopedEmbankmentGeometry({
  wzStart,
  wzEnd,
  zStep = 0.28,
  side, // "east" (Diag. 66 left side looking NE) | "west" (house backs right side)
  maxHeight,
  getSpanWidth,
  getBaseY,
  getSlopeFactor = getRuta207SlopeFactor,
  connectToOuterGround = false,
  rng,
}) {
  const crossSegs = 5;
  const positions = [];
  const colors = [];
  const indices = [];

  const soilCol = new THREE.Color(0x3a4326);
  const lushCol = new THREE.Color(0x356422);
  const midCol = new THREE.Color(0x4b7c2d);
  const ridgeCol = new THREE.Color(0x6b8f38);
  const cTmp = new THREE.Color();

  const zList = [];
  for (let wz = wzStart; wz < wzEnd; wz += zStep) zList.push(wz);
  zList.push(wzEnd);

  const stride = crossSegs + 2; // crossSegs + 1 slope verts + 1 outer closing skirt vert
  const sign = side === "east" ? 1 : -1;

  for (let iz = 0; iz < zList.length; iz++) {
    const wz = zList[iz];
    const s = sampleRuta207(wz);
    const slopeFac = getSlopeFactor(wz);
    const spanW = getSpanWidth(wz, s.x);
    const baseY = getBaseY(s.x, wz);
    const innerOff = sign * (RUTA_207_HALF_WIDTH + 0.015);
    const outerOff = innerOff + sign * spanW;
    const outerX = s.x + s.nx * outerOff;
    const outerZ = s.z + s.nz * outerOff;
    const outerGroundY = getBaseY(outerX, outerZ);

    for (let ix = 0; ix <= crossSegs; ix++) {
      const u = ix / crossSegs; // 0 = gutter base, 1 = upper ridge / retaining wall
      const off = innerOff + sign * (u * spanW);
      const px = s.x + s.nx * off;
      const pz = s.z + s.nz * off;

      let py;
      if (connectToOuterGround) {
        // Continuous C1 blend: west edge pinned to Vía 207 baseY, east edge flush with elevated Diag. 66 ground
        const westY = baseY + 0.006;
        const eastY = outerGroundY;
        const sProfile = u * u * (3.0 - 2.0 * u);
        const midArch = Math.sin(u * Math.PI);
        const naturalBerm = slopeFac * 0.055 * midArch;
        const bump =
          u > 0.06 && u < 0.94
            ? (Math.sin(wz * 2.4 + u * 5.2) * 0.022 + (rng() - 0.5) * 0.012) * midArch * slopeFac
            : 0;
        py = westY + (eastY - westY) * sProfile + naturalBerm + bump;
      } else {
        // Convex-to-concave natural Costa Rican roadside talud profile
        const profile = Math.pow(u, 0.72) * (1.0 - 0.14 * Math.pow(u, 3.0));
        const bump = (u > 0.08 && u < 0.96 ? (Math.sin(wz * 2.4 + u * 5.2) * 0.025 + (rng() - 0.5) * 0.015) : 0);
        py = baseY + 0.008 + slopeFac * maxHeight * profile + bump * slopeFac;
      }

      positions.push(px, py, pz);

      if (u < 0.18) {
        cTmp.copy(soilCol).lerp(lushCol, u / 0.18);
      } else if (u < 0.65) {
        cTmp.copy(lushCol).lerp(midCol, (u - 0.18) / 0.47);
      } else {
        cTmp.copy(midCol).lerp(ridgeCol, (u - 0.65) / 0.35);
      }
      const mottle = 0.92 + 0.14 * Math.sin(wz * 3.1 + px * 2.7);
      colors.push(cTmp.r * mottle, cTmp.g * mottle, cTmp.b * mottle);
    }

    // Outer closing skirt: tuck slightly below outer ground so no hollow gap shows from Diagonal 66
    const skirtY = connectToOuterGround ? outerGroundY - 0.04 : Math.min(baseY, outerGroundY) - 0.01;
    positions.push(outerX, skirtY, outerZ);
    cTmp.copy(soilCol).lerp(lushCol, 0.35);
    const outerMottle = 0.90 + 0.10 * Math.sin(wz * 3.1 + outerX * 2.7);
    colors.push(cTmp.r * outerMottle, cTmp.g * outerMottle, cTmp.b * outerMottle);

    if (iz > 0) {
      for (let ix = 0; ix < crossSegs + 1; ix++) {
        const a = (iz - 1) * stride + ix;
        const b = a + 1;
        const c = iz * stride + ix;
        const d = c + 1;
        if (side === "east") {
          indices.push(a, c, b, b, c, d);
        } else {
          indices.push(a, b, c, b, d, c);
        }
      }
    }
  }

  // Close both longitudinal end caps down to ground so the embankment is a sealed volume
  const capEnds = [0, zList.length - 1];
  for (const iz of capEnds) {
    const wz = zList[iz];
    const s = sampleRuta207(wz);
    const baseY = getBaseY(s.x, wz) - 0.01;
    const rowStart = iz * stride;
    const baseAnchorIdx = positions.length / 3;
    const innerEdgeOff = sign * (RUTA_207_HALF_WIDTH + 0.015);
    positions.push(s.x + s.nx * innerEdgeOff, baseY, s.z + s.nz * innerEdgeOff);
    colors.push(soilCol.r, soilCol.g, soilCol.b);
    for (let ix = 0; ix < crossSegs + 1; ix++) {
      const a = rowStart + ix;
      const b = rowStart + ix + 1;
      if ((iz === 0) === (side === "east")) {
        indices.push(baseAnchorIdx, a, b);
      } else {
        indices.push(baseAnchorIdx, b, a);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the entire upgraded Ruta Nacional Secundaria 207 corridor:
 * 1) Uniform major-arterial asphalt ribbon + double solid yellow centerline + white lane/edge markings
 * 2) Concrete drainage gutters (cunetas) along both sides
 * 3) Sculpted sloped green embankments (taludes) rising from Av. 66 up through Diag. 66 & dropping toward Parque Los Saucitos
 * 4) Dense realistic InstancedMesh arching wild grass clumps + layered organic shrubs + crest canopy trees
 */
export function buildRuta207CorridorGroup({
  getWalkableGroundY,
  avgRoadY = 1.122,
  sidewalkY = avgRoadY + CURB_HEIGHT,
} = {}) {
  const group = new THREE.Group();
  group.name = "ruta207CorridorUpgrade";
  const rng = createSeededRng(2072026);

  // Vía 207 is strictly flat at avgRoadY from end to end (getDiag66ElevationOffset === 0 on Vía 207).
  // Keep arterial asphalt ribbon flush with avgRoadY (+0.001 with polygonOffset) so players & Bici Scout never sink.
  const sampleRoadSurfaceY = () => avgRoadY + 0.001;

  // ------------------------------------------------------------------
  // 1) UNIFORM ARTERIAL ASPHALT + DOUBLE YELLOW & WHITE MARKINGS
  // ------------------------------------------------------------------
  const arterialMat = new THREE.MeshStandardMaterial({
    color: 0x262d36,
    roughness: 0.84,
    metalness: 0.03,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const arterialGeo = buildRuta207Ribbon({
    wzStart: -9.62,
    wzEnd: 19.45,
    step: 0.24,
    offsetMin: -RUTA_207_HALF_WIDTH,
    offsetMax: RUTA_207_HALF_WIDTH,
    getY: (wz, _side, x) => sampleRoadSurfaceY(wz, x),
  });
  const arterialMesh = new THREE.Mesh(arterialGeo, arterialMat);
  arterialMesh.receiveShadow = true;
  group.add(arterialMesh);

  // Finished 3D concrete EAST sidewalk + crisp curb + scenic landscaped verge hugging the NE border (Av. 58A -> Av. 62)
  const neSidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xd6d2c6,
    roughness: 0.88,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const neCurbLipMat = new THREE.MeshStandardMaterial({
    color: 0xe7e3d8,
    roughness: 0.82,
    metalness: 0.02,
  });
  const neBorderWallMat = new THREE.MeshStandardMaterial({
    color: 0xcbc5b7,
    roughness: 0.86,
    metalness: 0.02,
  });
  const neSwTopGeo = buildRuta207Ribbon({
    wzStart: -9.66,
    wzEnd: -2.95,
    step: 0.24,
    offsetMin: RUTA_207_HALF_WIDTH + 0.004,
    offsetMax: RUTA_207_HALF_WIDTH + 0.245,
    getY: () => sidewalkY + 0.0005,
  });
  const neSwTopMesh = new THREE.Mesh(neSwTopGeo, neSidewalkMat);
  neSwTopMesh.receiveShadow = true;
  group.add(neSwTopMesh);

  // Crisp inner white-concrete curb face & outer planter curb along the NE Vía 207 east sidewalk
  const neCurbLipGeo = buildRuta207Ribbon({
    wzStart: -9.66,
    wzEnd: -2.95,
    step: 0.24,
    offsetMin: RUTA_207_HALF_WIDTH + 0.002,
    offsetMax: RUTA_207_HALF_WIDTH + 0.032,
    getY: () => sidewalkY + 0.0015,
  });
  group.add(new THREE.Mesh(neCurbLipGeo, neCurbLipMat));

  const neOuterBorderGeo = buildRuta207Ribbon({
    wzStart: -9.66,
    wzEnd: -2.95,
    step: 0.24,
    offsetMin: RUTA_207_HALF_WIDTH + 0.235,
    offsetMax: RUTA_207_HALF_WIDTH + 0.275,
    getY: () => sidewalkY + 0.022,
  });
  const neOuterBorderMesh = new THREE.Mesh(neOuterBorderGeo, neBorderWallMat);
  neOuterBorderMesh.castShadow = true;
  neOuterBorderMesh.receiveShadow = true;
  group.add(neOuterBorderMesh);

  // Scenic landscaped Costa Rican ornamental shrubs & flowering trees framing the NE perimeter verge
  const neShrubGeo = createLayeredShrubGeometry();
  const neShrubMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.0,
  });
  const neShrubMatrices = [];
  const corridorShrubGlbEntries = [];
  const corridorShrubPrefabs = ["sotobosque", "veranera", "sn_helecho"];
  const _neM = new THREE.Matrix4();
  const _neP = new THREE.Vector3();
  const _neQ = new THREE.Quaternion();
  const _neS = new THREE.Vector3();
  const _neE = new THREE.Euler();
  const neFlowerSpecies = ["roble_sabana", "jacaranda", "corteza_amarilla", "guanacaste"];
  let neTreeIdx = 0;

  for (let wz = -9.45; wz <= -3.35; wz += 0.56) {
    const s = sampleRuta207(wz);
    const vergeOff = RUTA_207_HALF_WIDTH + 0.40;
    const vx = s.x + s.nx * vergeOff;
    const vz = s.z + s.nz * vergeOff;
    if (isOnRuta207Bridge(vx, vz, 0.44) || isOnDiag66Bridge(vx, vz, 0.44)) {
      neTreeIdx++;
      continue;
    }
    const rotY = Math.atan2(s.tx, s.tz) + (rng() - 0.5) * 0.6;
    const sc = 0.85 + rng() * 0.35;
    _neE.set(0, rotY, 0);
    _neQ.setFromEuler(_neE);
    _neP.set(vx, avgRoadY + 0.02, vz);
    _neS.set(sc * 1.15, sc * 0.95, sc * 1.15);
    _neM.compose(_neP, _neQ, _neS);
    neShrubMatrices.push(_neM.clone());
    corridorShrubGlbEntries.push({
      prefab: corridorShrubPrefabs[corridorShrubGlbEntries.length % corridorShrubPrefabs.length],
      x: vx,
      y: avgRoadY - 0.005,
      z: vz,
      scale: 0.14 + sc * 0.08,
      rotY,
      preserveY: true,
    });

    if (neTreeIdx % 3 === 1) {
      const tx = s.x + s.nx * (RUTA_207_HALF_WIDTH + 0.68);
      const tz = s.z + s.nz * (RUTA_207_HALF_WIDTH + 0.68);
      const species = neFlowerSpecies[neTreeIdx % neFlowerSpecies.length];
      const scTree = 0.52 + rng() * 0.16;
      const tree = createHeroNativeTree(species, scTree, rng() * Math.PI * 2);
      tree.position.set(tx, avgRoadY + 0.01, tz);
      group.add(tree);
      registerTreeCollider(tx, tz, computeTreeTrunkRadius(species, scTree));
    }
    neTreeIdx++;
  }
  let neShrubInst = null;
  if (neShrubMatrices.length > 0) {
    neShrubInst = new THREE.InstancedMesh(neShrubGeo, neShrubMat, neShrubMatrices.length);
    neShrubMatrices.forEach((m, i) => neShrubInst.setMatrixAt(i, m));
    neShrubInst.instanceMatrix.needsUpdate = true;
    neShrubInst.castShadow = false;
    neShrubInst.receiveShadow = true;
    group.add(neShrubInst);
  }

  const yellowLineMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.62,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const whiteLineMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.68,
    metalness: 0.03,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  // Double solid yellow centerlines (doble línea amarilla) along all of Ruta 207 (broken cleanly across Av. 60 & Av. 11)
  for (const off of [-0.017, 0.017]) {
    for (const [z0, z1] of [[-9.52, -7.90], [-7.26, 18.18], [18.92, 19.40]]) {
      const lineGeo = buildRuta207Ribbon({
        wzStart: z0,
        wzEnd: z1,
        step: 0.32,
        offsetMin: off - 0.008,
        offsetMax: off + 0.008,
        getY: (wz, _side, x) => sampleRoadSurfaceY(wz, x) + 0.0035,
      });
      group.add(new THREE.Mesh(lineGeo, yellowLineMat));
    }
  }

  // Crisp continuous white shoulder edge lines (líneas blancas laterales, broken across Av. 60 & Av. 11)
  for (const off of [-RUTA_207_HALF_WIDTH + 0.028, RUTA_207_HALF_WIDTH - 0.028]) {
    for (const [z0, z1] of [[-9.52, -7.90], [-7.26, 18.18], [18.92, 19.40]]) {
      const edgeGeo = buildRuta207Ribbon({
        wzStart: z0,
        wzEnd: z1,
        step: 0.32,
        offsetMin: off - 0.008,
        offsetMax: off + 0.008,
        getY: (wz, _side, x) => sampleRoadSurfaceY(wz, x) + 0.0032,
      });
      group.add(new THREE.Mesh(edgeGeo, whiteLineMat));
    }
  }

  // White dashed lane dividers (4-lane major arterial feel matching Street View)
  const dashGeo = new THREE.BoxGeometry(0.013, 0.003, 0.24);
  const dashMatrices = [];
  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _s = new THREE.Vector3(1, 1, 1);

  for (let wz = -9.30; wz <= 19.35; wz += 0.66) {
    if (wz > -7.92 && wz < -7.24) continue;
    if (wz > 18.08 && wz < 19.02) continue;
    const s = sampleRuta207(wz);
    const y = sampleRoadSurfaceY(wz, s.x) + 0.0032;
    const rotY = Math.atan2(s.tx, s.tz);
    _e.set(0, rotY, 0);
    _q.setFromEuler(_e);
    for (const laneOff of [-0.185, 0.185]) {
      _p.set(s.x + s.nx * laneOff, y, s.z + s.nz * laneOff);
      _m.compose(_p, _q, _s);
      dashMatrices.push(_m.clone());
    }
  }
  if (dashMatrices.length > 0) {
    const dashInst = new THREE.InstancedMesh(dashGeo, whiteLineMat, dashMatrices.length);
    dashMatrices.forEach((m, i) => dashInst.setMatrixAt(i, m));
    dashInst.instanceMatrix.needsUpdate = true;
    dashInst.computeBoundingSphere();
    group.add(dashInst);
  }

  // No concrete sidewalks or raised gutter curbs along the two sidewalk-free stretches of Vía 207:
  // east side from Diagonal 66 south, and west side between Av. 66A and Av. 68.
  // The asphalt transitions straight into the grass embankments (taludes).

  // ------------------------------------------------------------------
  // 2) SCULPTED SLOPED EMBANKMENTS (TALUDES) ON BOTH SIDES
  // ------------------------------------------------------------------
  const taludMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const getEastSpanWidth = (wz, rx) => {
    const eastBase = rx + RUTA_207_HALF_WIDTH + 0.015;
    const diagEdge = getDiag66CenterX(wz) - 0.29;
    const rawSpan = Math.max(0.18, diagEdge - eastBase);
    return wz >= 8.4 ? Math.min(rawSpan, DIAG_66_MALEZA_MAX_WIDTH - 0.02) : Math.min(rawSpan, 0.98);
  };

  const eastTaludGeo = buildSlopedEmbankmentGeometry({
    wzStart: 4.65,
    wzEnd: 12.40,
    zStep: 0.28,
    side: "east",
    maxHeight: 0.44,
    getSpanWidth: getEastSpanWidth,
    getBaseY: (x, z) => (getWalkableGroundY ? getWalkableGroundY(x, z) : avgRoadY),
    connectToOuterGround: true,
    rng,
  });
  const eastTalud = new THREE.Mesh(eastTaludGeo, taludMat);
  eastTalud.receiveShadow = true;
  eastTalud.castShadow = true;
  group.add(eastTalud);

  // Smooth longitudinal envelope for the west talud: strictly 0 at Av. 66A south sidewalk (z=7.38)
  // and strictly 0 north of Av. 68 sidewalk (z=10.45) so no cut green wall pokes into intersections.
  const getWestTaludFactor = (wz) => {
    const rise = THREE.MathUtils.smoothstep(wz, 7.38, 8.20);
    const fall = 1.0 - THREE.MathUtils.smoothstep(wz, 9.65, 10.45);
    return rise * fall;
  };

  const westTaludGeo = buildSlopedEmbankmentGeometry({
    wzStart: 7.38,
    wzEnd: 10.45,
    zStep: 0.22,
    side: "west",
    maxHeight: 0.28,
    getSpanWidth: () => RUTA_207_WEST_MALEZA_WIDTH - 0.02,
    getBaseY: (x, z) => (getWalkableGroundY ? getWalkableGroundY(x, z) : avgRoadY),
    getSlopeFactor: getWestTaludFactor,
    rng,
  });
  const westTalud = new THREE.Mesh(westTaludGeo, taludMat);
  westTalud.receiveShadow = true;
  westTalud.castShadow = true;
  group.add(westTalud);

  // Helper returning exact embankment surface height so flora sits 100% flush on the slope
  const getEastSlopeY = (wz, u, px, pz) => {
    const s = sampleRuta207(wz);
    const spanW = getEastSpanWidth(wz, s.x);
    const westY = (getWalkableGroundY ? getWalkableGroundY(s.x, wz) : avgRoadY) + 0.006;
    const outerOff = RUTA_207_HALF_WIDTH + 0.015 + spanW;
    const outerX = s.x + s.nx * outerOff;
    const outerZ = s.z + s.nz * outerOff;
    const eastY = getWalkableGroundY ? getWalkableGroundY(outerX, outerZ) : avgRoadY;
    const sProfile = u * u * (3.0 - 2.0 * u);
    const midArch = Math.sin(u * Math.PI);
    return westY + (eastY - westY) * sProfile + getRuta207SlopeFactor(wz) * 0.055 * midArch;
  };
  const getWestSlopeY = (wz, u, px, pz) => {
    const base = getWalkableGroundY ? getWalkableGroundY(px, pz) : avgRoadY;
    const profile = Math.pow(u, 0.72) * (1.0 - 0.14 * Math.pow(u, 3.0));
    return base + 0.008 + getWestTaludFactor(wz) * 0.28 * profile;
  };

  // ------------------------------------------------------------------
  // 3) REALISTIC INSTANCED ARCHING GRASS CLUMPS & LAYERED SHRUBS
  //    (zero spiky cones, strictly seated on the sloped embankments!)
  // ------------------------------------------------------------------
  const grassClumpGeo = createTropicalGrassClumpGeometry();
  const shrubGeo = createLayeredShrubGeometry();

  const clumpMatrices = [];
  const clumpColors = [];
  const shrubMatrices = [];
  const shrubColors = [];

  const grassTints = [
    new THREE.Color(0xffffff),
    new THREE.Color(0xf4f9e6),
    new THREE.Color(0xeef6da),
    new THREE.Color(0xf9f3d2),
    new THREE.Color(0xe4f0d6),
  ];
  const shrubTints = [
    new THREE.Color(0xffffff),
    new THREE.Color(0xf0f7e2),
    new THREE.Color(0xe0eed4),
    new THREE.Color(0xf6f6d8),
  ];

  // East (Diag. 66 left) embankment flora — lush dense zacate & roadside shrubs draping toward Vía 207
  for (let wz = 4.95; wz <= 12.25; wz += 0.18) {
    const s = sampleRuta207(wz);
    const spanW = getEastSpanWidth(wz, s.x);
    if (spanW < 0.16) continue;
    const slopeFac = getRuta207SlopeFactor(wz);

    const clumps = 6 + Math.floor(rng() * 4);
    for (let c = 0; c < clumps; c++) {
      const u = 0.05 + rng() * 0.88;
      const off = RUTA_207_HALF_WIDTH + 0.045 + u * spanW;
      const px = s.x + s.nx * off;
      const pz = s.z + s.nz * off + (rng() - 0.5) * 0.16;
      if (!isInDiag66MedianIsland(px, pz, 0.0)) continue;
      if (Math.hypot(px, pz) > 19.0) continue;

      const py = getEastSlopeY(pz, u, px, pz) - 0.01;
      const sc = (0.85 + rng() * 0.78) * (0.78 + 0.42 * slopeFac);
      _p.set(px, py, pz);
      _e.set((rng() - 0.5) * 0.25, rng() * Math.PI * 2, (rng() - 0.5) * 0.25);
      _q.setFromEuler(_e);
      _s.set(sc, sc * (0.90 + rng() * 0.55), sc);
      _m.compose(_p, _q, _s);
      clumpMatrices.push(_m.clone());
      clumpColors.push(grassTints[Math.floor(rng() * grassTints.length)]);
    }

    if (rng() < 0.84) {
      const u = 0.22 + rng() * 0.64;
      const off = RUTA_207_HALF_WIDTH + 0.05 + u * spanW;
      const px = s.x + s.nx * off;
      const pz = s.z + s.nz * off;
      if (
        isInDiag66MedianIsland(px, pz, -0.02) &&
        Math.hypot(px, pz) <= 18.8 &&
        !isOnRuta207Bridge(px, pz, 0.44) &&
        !isOnDiag66Bridge(px, pz, 0.44)
      ) {
        const py = getEastSlopeY(pz, u, px, pz) - 0.02;
        const sc = (0.92 + rng() * 0.78) * (0.75 + 0.35 * slopeFac);
        const sRotY = rng() * Math.PI * 2;
        _p.set(px, py, pz);
        _e.set(0, sRotY, 0);
        _q.setFromEuler(_e);
        _s.set(sc * 1.18, sc * 0.96, sc * 1.08);
        _m.compose(_p, _q, _s);
        shrubMatrices.push(_m.clone());
        shrubColors.push(shrubTints[Math.floor(rng() * shrubTints.length)]);
        corridorShrubGlbEntries.push({
          prefab: corridorShrubPrefabs[corridorShrubGlbEntries.length % corridorShrubPrefabs.length],
          x: px,
          y: py - 0.012,
          z: pz,
          scale: 0.12 + sc * 0.09,
          rotY: sRotY,
          preserveY: true,
        });
      }
    }
  }

  // East continuation south of Parque Los Saucitos toward Diag. 66 / bridge (flat-to-low natural maleza)
  for (let wz = 12.50; wz <= 14.40; wz += 0.36) {
    const s = sampleRuta207(wz);
    const spanW = getEastSpanWidth(wz, s.x);
    if (spanW < 0.20) continue;
    for (let c = 0; c < 3; c++) {
      const u = 0.14 + rng() * 0.74;
      const off = RUTA_207_HALF_WIDTH + 0.06 + u * spanW;
      const px = s.x + s.nx * off;
      const pz = s.z + s.nz * off;
      if (!isInDiag66MedianIsland(px, pz, 0.0) || Math.hypot(px, pz) > 19.0) continue;
      const py = (getWalkableGroundY ? getWalkableGroundY(px, pz) : avgRoadY) - 0.005;
      const sc = 0.72 + rng() * 0.55;
      _p.set(px, py, pz);
      _e.set(0, rng() * Math.PI * 2, 0);
      _q.setFromEuler(_e);
      _s.set(sc, sc * 0.9, sc);
      _m.compose(_p, _q, _s);
      clumpMatrices.push(_m.clone());
      clumpColors.push(grassTints[Math.floor(rng() * grassTints.length)]);
    }
  }

  // West (Av. 66A -> Av. 68 house backs) embankment flora — dense green zacate & roadside shrubs
  for (let wz = 7.50; wz <= 10.35; wz += 0.17) {
    const s = sampleRuta207(wz);
    const slopeFac = getWestTaludFactor(wz);
    const spanW = RUTA_207_WEST_MALEZA_WIDTH - 0.02;

    const clumps = 5 + Math.floor(rng() * 3);
    for (let c = 0; c < clumps; c++) {
      const u = 0.06 + rng() * 0.86;
      const off = -(RUTA_207_HALF_WIDTH + 0.045 + u * spanW);
      const px = s.x + s.nx * off;
      const pz = s.z + s.nz * off + (rng() - 0.5) * 0.15;
      if (!isInRuta207WestMaleza(px, pz, 0.0)) continue;

      const py = getWestSlopeY(pz, u, px, pz) - 0.01;
      const sc = (0.80 + rng() * 0.68) * (0.76 + 0.38 * slopeFac);
      _p.set(px, py, pz);
      _e.set((rng() - 0.5) * 0.22, rng() * Math.PI * 2, (rng() - 0.5) * 0.22);
      _q.setFromEuler(_e);
      _s.set(sc, sc * (0.88 + rng() * 0.48), sc);
      _m.compose(_p, _q, _s);
      clumpMatrices.push(_m.clone());
      clumpColors.push(grassTints[Math.floor(rng() * grassTints.length)]);
    }

    if (rng() < 0.80) {
      const u = 0.28 + rng() * 0.58;
      const off = -(RUTA_207_HALF_WIDTH + 0.05 + u * spanW);
      const px = s.x + s.nx * off;
      const pz = s.z + s.nz * off;
      if (
        isInRuta207WestMaleza(px, pz, -0.02) &&
        !isOnRuta207Bridge(px, pz, 0.44) &&
        !isOnDiag66Bridge(px, pz, 0.44)
      ) {
        const py = getWestSlopeY(pz, u, px, pz) - 0.02;
        const sc = (0.84 + rng() * 0.62) * (0.74 + 0.32 * slopeFac);
        const sRotY = rng() * Math.PI * 2;
        _p.set(px, py, pz);
        _e.set(0, sRotY, 0);
        _q.setFromEuler(_e);
        _s.set(sc * 1.14, sc * 0.90, sc * 1.04);
        _m.compose(_p, _q, _s);
        shrubMatrices.push(_m.clone());
        shrubColors.push(shrubTints[Math.floor(rng() * shrubTints.length)]);
        corridorShrubGlbEntries.push({
          prefab: corridorShrubPrefabs[corridorShrubGlbEntries.length % corridorShrubPrefabs.length],
          x: px,
          y: py - 0.012,
          z: pz,
          scale: 0.11 + sc * 0.085,
          rotY: sRotY,
          preserveY: true,
        });
      }
    }
  }

  if (clumpMatrices.length > 0) {
    const clumpMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const clumpInst = new THREE.InstancedMesh(grassClumpGeo, clumpMat, clumpMatrices.length);
    clumpMatrices.forEach((m, i) => {
      clumpInst.setMatrixAt(i, m);
      clumpInst.setColorAt(i, clumpColors[i]);
    });
    clumpInst.instanceMatrix.needsUpdate = true;
    if (clumpInst.instanceColor) clumpInst.instanceColor.needsUpdate = true;
    clumpInst.castShadow = false;
    clumpInst.receiveShadow = true;
    clumpInst.computeBoundingSphere();
    group.add(clumpInst);
  }

  let shrubInst = null;
  if (shrubMatrices.length > 0) {
    const shrubMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
    });
    shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubMatrices.length);
    shrubMatrices.forEach((m, i) => {
      shrubInst.setMatrixAt(i, m);
      shrubInst.setColorAt(i, shrubColors[i]);
    });
    shrubInst.instanceMatrix.needsUpdate = true;
    if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
    shrubInst.castShadow = false;
    shrubInst.receiveShadow = true;
    shrubInst.computeBoundingSphere();
    group.add(shrubInst);
  }

  if (corridorShrubGlbEntries.length > 0) {
    registerFloraGlbSwap({
      parent: group,
      proceduralMeshes: [neShrubInst, shrubInst].filter(Boolean),
      entries: corridorShrubGlbEntries,
      castShadow: false,
    });
  }

  // Native multi-part trees perched on top of the sloped embankments (matches Street View Image 3!)
  [
    { z: 6.35, u: 0.65, species: "roble_sabana", scale: 0.66, side: "east" },
    { z: 7.55, u: 0.72, species: "higueron", scale: 0.78, side: "east" },
    { z: 8.85, u: 0.68, species: "corteza_amarilla", scale: 0.72, side: "east" },
    { z: 10.25, u: 0.70, species: "higueron", scale: 0.76, side: "east" },
    { z: 11.75, u: 0.60, species: "roble_sabana", scale: 0.68, side: "east" },
    { z: 7.82, u: 0.72, species: "roble_sabana", scale: 0.56, side: "west" },
    { z: 8.75, u: 0.70, species: "higueron", scale: 0.60, side: "west" },
    { z: 9.75, u: 0.68, species: "roble_sabana", scale: 0.56, side: "west" },
  ].forEach(({ z, u, species, scale, side }, idx) => {
    const s = sampleRuta207(z);
    const spanW = side === "east" ? getEastSpanWidth(z, s.x) : RUTA_207_WEST_MALEZA_WIDTH - 0.02;
    const off = (side === "east" ? 1 : -1) * (RUTA_207_HALF_WIDTH + 0.055 + u * spanW);
    const px = s.x + s.nx * off;
    const pz = s.z + s.nz * off;
    if (side === "east" && !isInDiag66MedianIsland(px, pz, -0.02)) return;
    if (side === "west" && !isInRuta207WestMaleza(px, pz, -0.02)) return;
    if (isOnRuta207Bridge(px, pz, 0.44) || isOnDiag66Bridge(px, pz, 0.44)) return;
    if (Math.hypot(px, pz) > 18.6) return;
    const py = side === "east" ? getEastSlopeY(pz, u, px, pz) : getWestSlopeY(pz, u, px, pz);
    const tree = createHeroNativeTree(species, scale, idx * 1.9 + 0.5);
    tree.position.set(px, py - 0.02, pz);
    group.add(tree);
    registerTreeCollider(px, pz, computeTreeTrunkRadius(species, scale));
  });

  return group;
}
