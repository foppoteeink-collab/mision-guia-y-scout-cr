import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  CURB_HEIGHT,
  DEFAULT_SIDEWALK_Y,
  MAP_WORLD_SIZE,
  NAV_RES,
  OBSTACLE_HEIGHT_THRESHOLD,
  ROAD_MIN_Y,
} from "../config/constants.js";
import {
  BOULEVARD_END_Z,
  getBoulevardCenterX,
  getDiag66ElevationOffset,
  isInArpozaPark,
  isInAv66bPocketPark,
  isInBosqueTresPark,
  isInBulevarEndLandmark,
  isInCentralPark,
  isInChurchLot,
  isInChurchMiniPark,
  isInClavelonesPark,
  isInDiag66EastGreenBlock,
  isInDiag66MedianIsland,
  isInEastSouthCommercialFrontage,
  isInImpactGlobalLot,
  isInLosDoradosPark,
  isInLosDoradosSalonPlazaZone,
  isInLosDoradosSolidWall,
  isInOkayamaPark,
  isInParqueBamboo,
  isInPeriSanAntonio,
  isInRuta207WestMaleza,
  isInSauquitosPark,
  isInScoutRiverAccessTrail,
  isInTiribiClearedZone,
  isInTiribiRiverCorridor,
  isInTiribiTributaryCorridor,
  isInTiribiTributaryWater,
  isInTiribiWater,
  isInWestPocketParks,
  isOnBoulevard,
} from "./geometry.js";
import { getStoneMasonryMaps, getStuccoFacadeMaps } from "./proceduralTextures.js";
import {
  buildVectorSidewalkGeometry,
  UNIFORM_SIDEWALK_WIDTH,
  CURB_SDF_ENCODE_SPAN,
} from "./vectorSidewalks.js";
import {
  normalizeUrbanRoadNetwork,
  UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH,
} from "./roadNormalizer.js";
import { WORLD_PALETTE, clampAlbedoHex } from "./artDirection.js";

const isCoarsePointerDevice = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

export const HI_MASK_RES = isCoarsePointerDevice() ? 512 : 1024;
export const SDF_ENCODE_SPAN = 24.0;

// Auto-orient upright TerraPrinter OBJ/GLB onto horizontal X-Z ground plane, scale & center
export function normalizeTerrainObject(obj, targetSize = MAP_WORLD_SIZE) {
  const initialBox = new THREE.Box3().setFromObject(obj);
  const initialSize = new THREE.Vector3();
  initialBox.getSize(initialSize);
  if (initialSize.z < initialSize.y * 0.6) {
    obj.rotation.x = -Math.PI / 2;
    obj.updateMatrixWorld(true);
  }

  const rawBox = new THREE.Box3().setFromObject(obj);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z) || 1;
  const scale = targetSize / maxDim;
  obj.scale.setScalar(scale);

  obj.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(obj);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  obj.position.x -= center.x;
  obj.position.z -= center.z;
  obj.position.y -= scaledBox.min.y;
  obj.updateMatrixWorld(true);

  const terrainBounds = new THREE.Box3().setFromObject(obj);
  const mapCenter = new THREE.Vector3();
  const mapSize = new THREE.Vector3();
  terrainBounds.getCenter(mapCenter);
  terrainBounds.getSize(mapSize);
  const mapRadius = Math.min(mapSize.x, mapSize.z) * 0.5;

  return {
    terrainMeshRoot: obj,
    terrainBounds,
    mapCenter,
    mapSize,
    mapRadius,
  };
}

// Pure vertex-elevation rule for the unified 2-level flat world:
// Level 1 (lower): Asphalt roads at avgRoadY (~1.122)
// Level 2 (+2.6cm flat): Urban sidewalks, residential lots, and (when flattenPark/isParkVertex) parks at sidewalkY (~1.148)
export function computeLeveledVertexY(
  wy,
  {
    inPark = false,
    isParkVertex = false,
    flattenPark = false,
    isRoadVertex = false,
    isSidewalkVertex = false,
    isHealedRoadTri = false,
    avgRoadY = 1.122,
    sidewalkY = DEFAULT_SIDEWALK_Y,
    minLiftY = 0.80,
    roadMinY = ROAD_MIN_Y,
    maxGroundLevelY = 1.27,
  } = {}
) {
  if (wy < minLiftY || wy > maxGroundLevelY) return wy;
  if (isParkVertex || (inPark && flattenPark)) return sidewalkY;
  if (inPark) return wy;
  if (isRoadVertex || isHealedRoadTri) return avgRoadY;
  if (isSidewalkVertex) return sidewalkY;
  if (wy < roadMinY) return sidewalkY;
  return wy;
}

export function isNearStreetGrid(roadGrid, gx, gz, radiusCells = 1, res = NAV_RES) {
  if (!roadGrid) return false;
  const x0 = Math.max(0, gx - radiusCells);
  const x1 = Math.min(res - 1, gx + radiusCells);
  const z0 = Math.max(0, gz - radiusCells);
  const z1 = Math.min(res - 1, gz + radiusCells);
  for (let nz = z0; nz <= z1; nz++) {
    const row = nz * res;
    for (let nx = x0; nx <= x1; nx++) {
      if (roadGrid[row + nx] === 1) return true;
    }
  }
  return false;
}

// Fast O(N) 2-pass Chamfer distance transform (in grid cells) to the nearest target cell
export function computeRoadDistanceField(roadGrid, res = NAV_RES, maxDistCells = 8) {
  const total = res * res;
  const dist = new Float32Array(total);
  if (!roadGrid) {
    dist.fill(maxDistCells);
    return dist;
  }
  for (let i = 0; i < total; i++) {
    dist[i] = roadGrid[i] === 1 ? 0 : maxDistCells;
  }
  // Pass 1: top-left -> bottom-right
  for (let gz = 0; gz < res; gz++) {
    const row = gz * res;
    for (let gx = 0; gx < res; gx++) {
      let d = dist[row + gx];
      if (d === 0) continue;
      if (gx > 0) d = Math.min(d, dist[row + gx - 1] + 1.0);
      if (gz > 0) {
        const prev = (gz - 1) * res;
        d = Math.min(d, dist[prev + gx] + 1.0);
        if (gx > 0) d = Math.min(d, dist[prev + gx - 1] + 1.4142);
        if (gx < res - 1) d = Math.min(d, dist[prev + gx + 1] + 1.4142);
      }
      dist[row + gx] = d;
    }
  }
  // Pass 2: bottom-right -> top-left
  for (let gz = res - 1; gz >= 0; gz--) {
    const row = gz * res;
    for (let gx = res - 1; gx >= 0; gx--) {
      let d = dist[row + gx];
      if (d === 0) continue;
      if (gx < res - 1) d = Math.min(d, dist[row + gx + 1] + 1.0);
      if (gz < res - 1) {
        const next = (gz + 1) * res;
        d = Math.min(d, dist[next + gx] + 1.0);
        if (gx > 0) d = Math.min(d, dist[next + gx - 1] + 1.4142);
        if (gx < res - 1) d = Math.min(d, dist[next + gx + 1] + 1.4142);
      }
      dist[row + gx] = Math.min(maxDistCells, d);
    }
  }
  return dist;
}

/**
 * Signed Distance Field (SDF) for streets:
 * - Strictly negative (< 0) inside streets
 * - Zero-crossing (~0.0) cleanly on straight & diagonal street curbs
 * - Strictly positive (> 0) across sidewalks and urban blocks
 * Runs a single gentle separable [1, 2, 1] pass so LinearFilter reconstructs smooth angled curbs without stair steps.
 */
export function buildSignedRoadDistanceField(roadMask, res = HI_MASK_RES, maxDistCells = 10) {
  const total = res * res;
  if (!roadMask) {
    return new Float32Array(total).fill(maxDistCells);
  }
  const outDist = computeRoadDistanceField(roadMask, res, maxDistCells);
  const invMask = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    invMask[i] = roadMask[i] === 1 ? 0 : 1;
  }
  const inDist = computeRoadDistanceField(invMask, res, maxDistCells);

  const rawSdf = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    rawSdf[i] = roadMask[i] === 1 ? -(inDist[i] - 0.5) : outDist[i] - 0.5;
  }

  // Separable [1, 2, 1] smoothing pass removes raster stair quantization on angled 0.23 rad streets
  const horiz = new Float32Array(total);
  for (let z = 0; z < res; z++) {
    const row = z * res;
    for (let x = 0; x < res; x++) {
      const l = x > 0 ? rawSdf[row + x - 1] : rawSdf[row + x];
      const c = rawSdf[row + x];
      const r = x < res - 1 ? rawSdf[row + x + 1] : rawSdf[row + x];
      horiz[row + x] = (l + 2.0 * c + r) * 0.25;
    }
  }
  const smooth = new Float32Array(total);
  for (let z = 0; z < res; z++) {
    const prevZ = Math.max(0, z - 1) * res;
    const rowZ = z * res;
    const nextZ = Math.min(res - 1, z + 1) * res;
    for (let x = 0; x < res; x++) {
      smooth[rowZ + x] = (horiz[prevZ + x] + 2.0 * horiz[rowZ + x] + horiz[nextZ + x]) * 0.25;
    }
  }
  return smooth;
}

/**
 * Tangent-aligned bilateral SDF straightening filter:
 * Smooths each pixel's SDF strictly along its local curb tangent T = (-nz, nx),
 * weighted by normal alignment dot(N(p), N(q))^4 so wavy/scalloped ripples along
 * straight & angled (0.23 rad) neighborhood streets iron out into ruler-straight lines
 * while sharp 90-degree street intersections stay crisp.
 */
export function straightenRoadSdfAlongTangents(sdf, res = HI_MASK_RES, passes = 3, radius = 7) {
  if (!sdf || sdf.length < res * res) return sdf;
  const total = res * res;
  const gradStep = res >= 512 ? 2 : 1;
  const sigma = Math.max(1.5, radius * 0.55);
  const invTwoSigma2 = 0.5 / (sigma * sigma);

  const gaussWeights = new Float32Array(radius * 2 + 1);
  for (let k = -radius; k <= radius; k++) {
    gaussWeights[k + radius] = Math.exp(-(k * k) * invTwoSigma2);
  }

  let current = new Float32Array(sdf);
  const next = new Float32Array(total);
  const normX = new Float32Array(total);
  const normZ = new Float32Array(total);

  for (let pass = 0; pass < passes; pass++) {
    // Compute smooth local SDF unit normals
    for (let z = 0; z < res; z++) {
      const z0 = Math.max(0, z - gradStep) * res;
      const z1 = Math.min(res - 1, z + gradStep) * res;
      const row = z * res;
      for (let x = 0; x < res; x++) {
        const x0 = Math.max(0, x - gradStep);
        const x1 = Math.min(res - 1, x + gradStep);
        const gx = current[row + x1] - current[row + x0];
        const gz = current[z1 + x] - current[z0 + x];
        const len = Math.hypot(gx, gz);
        if (len > 1e-4) {
          normX[row + x] = gx / len;
          normZ[row + x] = gz / len;
        } else {
          normX[row + x] = 0;
          normZ[row + x] = 0;
        }
      }
    }

    // Bilateral 1D smoothing strictly along local tangent T = (-nz, nx)
    for (let z = 0; z < res; z++) {
      const row = z * res;
      for (let x = 0; x < res; x++) {
        const idx = row + x;
        const val = current[idx];
        const nx = normX[idx];
        const nz = normZ[idx];
        // Only straighten near the curb transition band where normals are well-defined
        if ((nx === 0 && nz === 0) || Math.abs(val) > 10.5) {
          next[idx] = val;
          continue;
        }
        const tx = -nz;
        const tz = nx;
        let sum = val * gaussWeights[radius];
        let wSum = gaussWeights[radius];

        for (let k = -radius; k <= radius; k++) {
          if (k === 0) continue;
          const sx = x + tx * k;
          const sz = z + tz * k;
          const ix = Math.round(sx);
          const iz = Math.round(sz);
          if (ix < 0 || ix >= res || iz < 0 || iz >= res) continue;
          const sIdx = iz * res + ix;
          const align = nx * normX[sIdx] + nz * normZ[sIdx];
          if (align <= 0.70) continue;

          // Bilinear sample of SDF at fractional (sx, sz)
          const fx = Math.max(0, Math.min(res - 1.001, sx));
          const fz = Math.max(0, Math.min(res - 1.001, sz));
          const x0 = Math.floor(fx);
          const z0 = Math.floor(fz);
          const txF = fx - x0;
          const tzF = fz - z0;
          const r0 = z0 * res + x0;
          const r1 = (z0 + 1) * res + x0;
          const sVal =
            (current[r0] * (1 - txF) + current[r0 + 1] * txF) * (1 - tzF) +
            (current[r1] * (1 - txF) + current[r1 + 1] * txF) * tzF;

          const align2 = align * align;
          const w = gaussWeights[k + radius] * (align2 * align2);
          sum += sVal * w;
          wSum += w;
        }
        next[idx] = sum / wSum;
      }
    }
    current.set(next);
  }

  return current;
}

function sampleBilinearGrid(grid, fx, fz, res) {
  const cx = Math.max(0, Math.min(res - 1.001, fx));
  const cz = Math.max(0, Math.min(res - 1.001, fz));
  const x0 = Math.floor(cx);
  const z0 = Math.floor(cz);
  const tx = cx - x0;
  const tz = cz - z0;
  const r0 = z0 * res + x0;
  const r1 = (z0 + 1) * res + x0;
  return (
    (grid[r0] * (1 - tx) + grid[r0 + 1] * tx) * (1 - tz) +
    (grid[r1] * (1 - tx) + grid[r1 + 1] * tx) * tz
  );
}

// Keep only genuine substantial outer parks (>= minCells); drops tiny squiggly traffic-median blobs
function filterSubstantialOuterParks(parkGrid, res = NAV_RES, minCells = 18) {
  if (!parkGrid) return null;
  const total = res * res;
  const visited = new Uint8Array(total);
  const filtered = new Uint8Array(total);
  const queue = new Int32Array(total);

  for (let i = 0; i < total; i++) {
    if (parkGrid[i] !== 1 || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;
    while (head < tail) {
      const idx = queue[head++];
      const x = idx % res;
      const z = (idx - x) / res;
      if (x > 0) {
        const n = idx - 1;
        if (parkGrid[n] === 1 && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (x < res - 1) {
        const n = idx + 1;
        if (parkGrid[n] === 1 && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (z > 0) {
        const n = idx - res;
        if (parkGrid[n] === 1 && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (z < res - 1) {
        const n = idx + res;
        if (parkGrid[n] === 1 && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }
    if (tail >= minCells) {
      for (let k = 0; k < tail; k++) {
        filtered[queue[k]] = 1;
      }
    }
  }
  return filtered;
}

/**
 * Exact triangle-level surface type classifier for the terrain PBR shader:
 * 0 = Straight Asphalt Road | 1 = Park Lawn/Path | 2 = Urban Sidewalk/Yard/Recovered Lot | 3 = Building/Wall/Roof/Plaque
 */
export function classifyTerrainSurfaceType({
  cy,
  worldUpDot,
  inPark = false,
  inRecoveredLot = false,
  triOnHealedRoad = false,
  roadMinY = ROAD_MIN_Y,
}) {
  if (cy < 0.72 || cy > OBSTACLE_HEIGHT_THRESHOLD) return 3;
  if (inPark) return 1;
  if (worldUpDot <= 0.60) return 3;
  if (inRecoveredLot) return 2;
  if (triOnHealedRoad) return 0;
  return 2;
}

/**
 * Pure rule deciding which coarse GLB triangles must be stripped before rendering the Clean Flat Base + Raised Sidewalk discs:
 * - Strips ALL low ground, curb, sidewalk, and park triangles inside the disc so no irregular GLB triangles ever peek through
 * - Strips old low-poly block trees, park cones/walls, and boulevard encroaching wedges
 * - Strips oversized non-church stray bridge/roof shards spanning across houses/streets (e.g., SW orange bridge artifact)
 * - Keeps the outer dark diorama plaque rim, the Church, and compact GLB buildings intact!
 */
export function shouldStripGlbTriangle({
  cx = 0,
  cy,
  cz = 0,
  triMaxY = cy,
  triSpanXZ = 0,
  triAreaXZ = 0,
  worldUpDot = 1,
  rCenter = 0,
  mapRadius = 21,
  inPark = false,
  onBlvd = false,
  isTreeTrunkFacet = false,
  isOldParkConeOrWall = false,
  isBlvdEncroachingWedge = false,
  isChurchZone = false,
  midOnRoadOrBlvd = false,
}) {
  if (isOldParkConeOrWall || isBlvdEncroachingWedge) return true;
  // Strip 100% of the old low-poly GLB church mesh AND its stray street-level ground slabs
  if (isChurchZone && (cy >= 0.72 || triMaxY >= 1.05)) return true;
  // Hard strip for any residual GLB building triangles over Río Tiribí between Vía 207 and Diagonal 66
  if (cx >= 5.2 && cx <= 11.4 && cz >= 12.2 && cz <= 16.5 && (cy >= 0.72 || triMaxY >= 1.05)) return true;
  // Phase 3.6: Hard strip for residual triangular GLB building fragments south of Avenida 11 / west of SE curved street
  if (cx >= -4.2 && cx <= 4.8 && cz >= 17.85 && cz <= 21.0 && (cy >= 0.72 || triMaxY >= 1.05)) return true;
  if (isTreeTrunkFacet) return true;
  // Strip all sliced/jagged elevated GLB building & roof shards sticking out past the circular playable rim
  // AND any stray GLB roof shard lingering on the east verge of Vía 207 NE (z in [-10.5, -2.5], x >= 17.5)
  // (keeps the dark lower diorama base skirt below y=0.72 intact while leaving clean Valle Central terrain & horizon houses)
  if (
    (rCenter > mapRadius * 0.935 || (cx >= 17.5 && cz >= -10.5 && cz <= -2.5)) &&
    (cy >= 0.72 || triMaxY >= 1.05)
  ) {
    return true;
  }
  if (cy > OBSTACLE_HEIGHT_THRESHOLD) {
    const isSlopedCanopy = worldUpDot > 0.12 && worldUpDot < 0.84;
    if (inPark || onBlvd || isSlopedCanopy) return true;
    if (triSpanXZ > 0.96 || triAreaXZ > 0.34 || midOnRoadOrBlvd) return true;
    return false;
  }
  if ((cy >= 0.72 || triMaxY >= 1.05) && cy <= OBSTACLE_HEIGHT_THRESHOLD && rCenter <= mapRadius * 0.972) {
    return true;
  }
  return false;
}

// Rasterize a crisp 1024x1024 urban SDF + park/recovered-lot mask directly from untouched GLB triangles
// without 256x256 staircase road seeding, then straighten curb edges along local tangents.
function buildHiResUrbanMask(
  obj,
  { mapCenter, mapSize, mapRadius, isInAnyPark, pointInTri2D, parkGrid, roadGrid, recoveredLotGrid, obstacleGrid }
) {
  const res = HI_MASK_RES;
  const total = res * res;
  const hiRoad = new Uint8Array(total);
  const hiPark = new Uint8Array(total);
  const hiLot = new Uint8Array(total);
  const hiObst = new Uint8Array(total);

  const pMinX = mapCenter.x - mapSize.x * 0.5;
  const pMinZ = mapCenter.z - mapSize.z * 0.5;
  const hiScaleX = (res - 1) / Math.max(mapSize.x, 1e-4);
  const hiScaleZ = (res - 1) / Math.max(mapSize.z, 1e-4);
  const navScaleX = (NAV_RES - 1) / Math.max(mapSize.x, 1e-4);
  const navScaleZ = (NAV_RES - 1) / Math.max(mapSize.z, 1e-4);

  const sampleNavIdx = (wx, wz) => {
    const gx = Math.max(0, Math.min(NAV_RES - 1, Math.floor((wx - pMinX) * navScaleX)));
    const gz = Math.max(0, Math.min(NAV_RES - 1, Math.floor((wz - pMinZ) * navScaleZ)));
    return { gx, gz, idx: gz * NAV_RES + gx };
  };

  // Smooth bilinear SDF upsampling for genuine outer parks and reclaimed concrete lots (zero 256x256 stair-steps)
  const cleanParkGrid = filterSubstantialOuterParks(parkGrid, NAV_RES, 18);
  const rawParkSdf256 = cleanParkGrid ? buildSignedRoadDistanceField(cleanParkGrid, NAV_RES, 6) : null;
  const parkSdf256 = rawParkSdf256 ? straightenRoadSdfAlongTangents(rawParkSdf256, NAV_RES, 2, 4) : null;
  const lotSdf256 = recoveredLotGrid ? buildSignedRoadDistanceField(recoveredLotGrid, NAV_RES, 6) : null;
  const hiParkSmooth = new Float32Array(total);

  for (let hz = 0; hz < res; hz++) {
    const wz = pMinZ + (hz / (res - 1)) * mapSize.z;
    const fz = (hz / (res - 1)) * (NAV_RES - 1);
    const row = hz * res;
    for (let hx = 0; hx < res; hx++) {
      const wx = pMinX + (hx / (res - 1)) * mapSize.x;
      const fx = (hx / (res - 1)) * (NAV_RES - 1);
      const hIdx = row + hx;

      const parkSdfVal = parkSdf256 ? sampleBilinearGrid(parkSdf256, fx, fz, NAV_RES) : 6.0;
      const inCentralOrNamed = isInCentralPark(wx, wz) || Boolean(isInAnyPark && isInAnyPark(wx, wz));
      const inPark = inCentralOrNamed || parkSdfVal < 0;
      const inLot = Boolean(lotSdf256 && sampleBilinearGrid(lotSdf256, fx, fz, NAV_RES) < 0);
      if (inPark) hiPark[hIdx] = 1;
      if (inLot) hiLot[hIdx] = 1;
      hiParkSmooth[hIdx] = inCentralOrNamed
        ? 1.0
        : THREE.MathUtils.clamp(-parkSdfVal / 2.2 + 0.5, 0, 1);
    }
  }

  // Directly rasterize untouched GLB street triangles & compact buildings at full 1024x1024 precision
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();

  obj.traverse((child) => {
    if (!child.isMesh) return;
    const pos = child.geometry?.attributes?.position;
    if (!pos) return;
    for (let i = 0; i < pos.count; i += 3) {
      if (i + 2 >= pos.count) break;
      v0.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld);
      v1.fromBufferAttribute(pos, i + 1).applyMatrix4(child.matrixWorld);
      v2.fromBufferAttribute(pos, i + 2).applyMatrix4(child.matrixWorld);

      const triMinY = Math.min(v0.y, v1.y, v2.y);
      const triMaxY = Math.max(v0.y, v1.y, v2.y);
      const cy = (v0.y + v1.y + v2.y) / 3;
      if (triMaxY < ROAD_MIN_Y - 0.04) continue;

      const cx = (v0.x + v1.x + v2.x) / 3;
      const cz = (v0.z + v1.z + v2.z) / 3;
      if (Math.hypot(cx - mapCenter.x, cz - mapCenter.z) > mapRadius * 0.96) continue;

      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      fn.crossVectors(e1, e2);
      const nLen = fn.length();
      const upDot = nLen > 1e-8 ? Math.abs(fn.y / nLen) : 1;

      const inCentral = isInCentralPark(cx, cz);
      const onBlvd = isOnBoulevard(cx, cz, 0.88);

      const triSpanXZ = Math.max(
        Math.abs(v1.x - v0.x),
        Math.abs(v2.x - v0.x),
        Math.abs(v1.z - v0.z),
        Math.abs(v2.z - v0.z)
      );

      const triAreaXZ =
        0.5 * Math.abs((v1.x - v0.x) * (v2.z - v0.z) - (v2.x - v0.x) * (v1.z - v0.z));

      // 1) Compact GLB buildings (exclude trees, parks, boulevard, stripped old church, and giant jagged roof shards) -> hiObst at 1024x1024
      if (triMaxY > OBSTACLE_HEIGHT_THRESHOLD) {
        const isSlopedCanopy = upDot > 0.12 && upDot < 0.84;
        const isOldChurch =
          isInChurchLot(cx, cz, 0.20) ||
          isInChurchMiniPark(cx, cz, 0.12) ||
          isInOkayamaPark(cx, cz, 0.08) ||
          isInClavelonesPark(cx, cz, 0.08) ||
          isInSauquitosPark(cx, cz, 0.08) ||
          isInArpozaPark(cx, cz, 0.08) ||
          isInBosqueTresPark(cx, cz, 0.08) ||
          isInAv66bPocketPark(cx, cz, 0.08) ||
          isInWestPocketParks(cx, cz, 0.08) ||
          isInBulevarEndLandmark(cx, cz, 0.10) ||
          isInPeriSanAntonio(cx, cz, 0.12) ||
          isInImpactGlobalLot(cx, cz, 0.12) ||
          isInLosDoradosPark(cx, cz, 0.12) ||
          isInParqueBamboo(cx, cz, 0.10) ||
          isInDiag66EastGreenBlock(cx, cz, 0.10) ||
          isInLosDoradosSalonPlazaZone(cx, cz, 0.06) ||
          isInLosDoradosSolidWall(cx, cz, 0.12) ||
          isInEastSouthCommercialFrontage(cx, cz, 0.12) ||
          (cx >= -4.2 && cx <= 4.8 && cz >= 17.85 && cz <= 21.0) ||
          isInTiribiClearedZone(cx, cz, 0.14) ||
          isInTiribiTributaryCorridor(cx, cz, 0.12) ||
          isInTiribiWater(cx, cz, 0.28) ||
          isInTiribiTributaryWater(cx, cz, 0.20) ||
          isInTiribiWater(v0.x, v0.z, 0.24) ||
          isInTiribiWater(v1.x, v1.z, 0.24) ||
          isInTiribiWater(v2.x, v2.z, 0.24);
        if (inCentral || onBlvd || isSlopedCanopy || isOldChurch || triSpanXZ > 0.96 || triAreaXZ > 0.34) continue;

        const g0x = (v0.x - pMinX) * hiScaleX;
        const g0z = (v0.z - pMinZ) * hiScaleZ;
        const g1x = (v1.x - pMinX) * hiScaleX;
        const g1z = (v1.z - pMinZ) * hiScaleZ;
        const g2x = (v2.x - pMinX) * hiScaleX;
        const g2z = (v2.z - pMinZ) * hiScaleZ;

        const minX = Math.max(0, Math.floor(Math.min(g0x, g1x, g2x)));
        const maxX = Math.min(res - 1, Math.ceil(Math.max(g0x, g1x, g2x)));
        const minZ = Math.max(0, Math.floor(Math.min(g0z, g1z, g2z)));
        const maxZ = Math.min(res - 1, Math.ceil(Math.max(g0z, g1z, g2z)));
        const smallTri = maxX - minX <= 1 && maxZ - minZ <= 1;

        for (let hz = minZ; hz <= maxZ; hz++) {
          for (let hx = minX; hx <= maxX; hx++) {
            if (!smallTri && pointInTri2D && !pointInTri2D(hx + 0.5, hz + 0.5, g0x, g0z, g1x, g1z, g2x, g2z)) {
              continue;
            }
            hiObst[hz * res + hx] = 1;
          }
        }
        continue;
      }

      // 2) Crisp flat horizontal GLB street ribbon triangles -> hiRoad at 1024x1024
      if (inCentral) continue;
      if (upDot <= 0.78) continue;
      if (cy < ROAD_MIN_Y - 0.012 || triMinY < ROAD_MIN_Y - 0.045) continue;

      const { gx: cgx, gz: cgz } = sampleNavIdx(cx, cz);
      if (roadGrid && !isNearStreetGrid(roadGrid, cgx, cgz, 1)) continue;

      const g0x = (v0.x - pMinX) * hiScaleX;
      const g0z = (v0.z - pMinZ) * hiScaleZ;
      const g1x = (v1.x - pMinX) * hiScaleX;
      const g1z = (v1.z - pMinZ) * hiScaleZ;
      const g2x = (v2.x - pMinX) * hiScaleX;
      const g2z = (v2.z - pMinZ) * hiScaleZ;

      const minX = Math.max(0, Math.floor(Math.min(g0x, g1x, g2x)));
      const maxX = Math.min(res - 1, Math.ceil(Math.max(g0x, g1x, g2x)));
      const minZ = Math.max(0, Math.floor(Math.min(g0z, g1z, g2z)));
      const maxZ = Math.min(res - 1, Math.ceil(Math.max(g0z, g1z, g2z)));
      const smallTri = maxX - minX <= 1 && maxZ - minZ <= 1;

      for (let hz = minZ; hz <= maxZ; hz++) {
        for (let hx = minX; hx <= maxX; hx++) {
          if (!smallTri && pointInTri2D && !pointInTri2D(hx + 0.5, hz + 0.5, g0x, g0z, g1x, g1z, g2x, g2z)) {
            continue;
          }
          const hIdx = hz * res + hx;
          if (hiPark[hIdx] === 1 || hiLot[hIdx] === 1) continue;
          hiRoad[hIdx] = 1;
        }
      }
    }
  });

  // Enforce clean analytical Boulevard Calle 39 roadway while letting intersecting side streets connect seamlessly!
  const rawHiRoad = new Uint8Array(hiRoad);
  const sampleRawRoad = (sx, sz) => {
    const rx = Math.round((sx - pMinX) * hiScaleX);
    const rz = Math.round((sz - pMinZ) * hiScaleZ);
    if (rx < 0 || rx >= res || rz < 0 || rz >= res) return 0;
    return rawHiRoad[rz * res + rx];
  };

  for (let hz = 0; hz < res; hz++) {
    const wz = pMinZ + (hz / (res - 1)) * mapSize.z;
    const bx = getBoulevardCenterX(wz);
    const blvdSlope = (getBoulevardCenterX(wz + 0.25) - getBoulevardCenterX(wz - 0.25)) * 2.0;
    const nInv = 1 / Math.hypot(1, blvdSlope);
    const row = hz * res;
    for (let hx = 0; hx < res; hx++) {
      const wx = pMinX + (hx / (res - 1)) * mapSize.x;
      const hIdx = row + hx;
      const r = Math.hypot(wx - mapCenter.x, wz - mapCenter.z);
      if (wz > -20.5 && wz < BOULEVARD_END_Z && r < mapRadius * 0.946 && !isInCentralPark(wx, wz)) {
        const signedDx = wx - bx;
        const dx = Math.abs(signedDx);
        if (dx <= 0.64) {
          hiRoad[hIdx] = 1;
          hiPark[hIdx] = 0;
          hiParkSmooth[hIdx] = 0;
          continue;
        } else if (dx <= 0.88) {
          const side = signedDx >= 0 ? 1 : -1;
          const nx = side * nInv;
          const nz = -side * blvdSlope * nInv;
          const stepA = 0.96 - dx;
          const stepB = 1.10 - dx;
          const connectsSideStreet =
            hiPark[hIdx] === 0 &&
            hiLot[hIdx] === 0 &&
            hiObst[hIdx] === 0 &&
            sampleRawRoad(wx + nx * stepA, wz + nz * stepA) === 1 &&
            sampleRawRoad(wx + nx * stepB, wz + nz * stepB) === 1;
          hiRoad[hIdx] = connectsSideStreet ? 1 : 0;
          continue;
        }
      }
      if (hiPark[hIdx] === 1 || hiLot[hIdx] === 1 || hiObst[hIdx] === 1) {
        hiRoad[hIdx] = 0;
      }
    }
  }

  // 3 light morphological closing passes at 1024x1024 to seal tiny 1-3px GLB mesh seams cleanly
  for (let pass = 0; pass < 3; pass++) {
    const src = new Uint8Array(hiRoad);
    for (let z = 1; z < res - 1; z++) {
      const row = z * res;
      for (let x = 1; x < res - 1; x++) {
        const idx = row + x;
        if (src[idx] === 1 || hiPark[idx] === 1 || hiLot[idx] === 1 || hiObst[idx] === 1) continue;
        const n = src[idx - res];
        const s = src[idx + res];
        const w = src[idx - 1];
        const e = src[idx + 1];
        const count8 =
          n + s + w + e +
          src[idx - res - 1] +
          src[idx - res + 1] +
          src[idx + res - 1] +
          src[idx + res + 1];
        if ((n && s) || (w && e) || count8 >= 5) {
          hiRoad[idx] = 1;
        }
      }
    }
  }

  // Prune stray 1-2px noise speckles in hiRoad so zero isolated asphalt dots remain in yards
  const beforePrune = new Uint8Array(hiRoad);
  for (let z = 1; z < res - 1; z++) {
    const row = z * res;
    for (let x = 1; x < res - 1; x++) {
      const idx = row + x;
      if (beforePrune[idx] !== 1) continue;
      const count8 =
        beforePrune[idx - res] +
        beforePrune[idx + res] +
        beforePrune[idx - 1] +
        beforePrune[idx + 1] +
        beforePrune[idx - res - 1] +
        beforePrune[idx - res + 1] +
        beforePrune[idx + res - 1] +
        beforePrune[idx + res + 1];
      if (count8 <= 2) {
        hiRoad[idx] = 0;
      }
    }
  }

  // Normalize ALL residential streets to a single uniform width (0.49 world units) from their
  // topological medial centerlines while reclaiming asphalt-invaded corner lots and preserving Boulevard Calle 39!
  const {
    hiRoad: normHiRoad,
    sdfField,
    reclaimedMask,
    centerlineSegments,
  } = normalizeUrbanRoadNetwork(hiRoad, {
    res,
    mapCenter,
    mapSize,
    mapRadius,
    roadHalfWidth: UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH,
  });

  // Clear GLB building apron mask inside normalized uniform streets & their 0.22 sidewalks so yards stay crisp
  const cellWorldScale = mapSize.x / Math.max(1, res - 1);
  const swClearCells = (UNIFORM_SIDEWALK_WIDTH * 0.92) / Math.max(cellWorldScale, 1e-5);
  for (let i = 0; i < total; i++) {
    if (normHiRoad[i] === 1) {
      hiObst[i] = 0;
      hiParkSmooth[i] = 0;
    } else if (sdfField[i] < swClearCells) {
      hiObst[i] = 0;
    }
  }
  const obstDistPx = computeRoadDistanceField(hiObst, res, 6);

  const data = new Uint8Array(total * 4);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const normSdf = THREE.MathUtils.clamp(sdfField[i] / SDF_ENCODE_SPAN + 0.5, 0, 1);
    data[p] = Math.round(normSdf * 255);
    data[p + 1] = Math.round(hiParkSmooth[i] * 255);
    // Channel B: smooth concrete foundation apron around intact GLB buildings (~0.14 world units)
    const obstApron = THREE.MathUtils.clamp(1.0 - (obstDistPx[i] - 1.5) / 2.6, 0, 1);
    data[p + 2] = Math.round(obstApron * 255);
    data[p + 3] = normHiRoad[i] === 1 ? 255 : 0;
  }

  const tex = new THREE.DataTexture(data, res, res, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.needsUpdate = true;
  return {
    urbanMaskTex: tex,
    sdfField,
    hiRoad: normHiRoad,
    reclaimedMask,
    centerlineSegments,
  };
}

// Shared GLSL terrain helper functions for Clean Flat Base, Curb Steps, and Flat Raised Sidewalk/Park Discs
const FLAT_TERRAIN_GLSL_COMMON = `
  uniform sampler2D uUrbanMask;
  uniform vec4 uMapRect;
  uniform vec2 uMapCenter;
  uniform float uMapRadius;
  uniform vec3 uSidewalkCol;
  uniform vec3 uCurbCol;
  uniform vec3 uGrassColA;
  uniform vec3 uGrassColB;
  uniform vec3 uGrassDryCol;
  uniform vec3 uGrassSoilCol;
  uniform vec3 uAsphaltCol;
  uniform vec3 uAsphaltLotCol;
  uniform vec3 uOuterGrassCol;
  varying vec3 vTerrainWorldPos;

  float tHash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float tNoise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = tHash21(i);
    float b = tHash21(i + vec2(1.0, 0.0));
    float c = tHash21(i + vec2(0.0, 1.0));
    float d = tHash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  vec3 evalRealisticGrass(vec2 wxz) {
#ifdef MOBILE_FAST_GRASS
    float macroSun = tNoise2D(wxz * 0.24 + vec2(-3.1, 5.2));
    float macroSwell = tNoise2D(wxz * 0.56);
    float medClump = tNoise2D(wxz * 2.25 + vec2(7.3, 4.1));
    float swellMix = smoothstep(0.14, 0.86, macroSwell * 0.54 + medClump * 0.46);
    vec3 coolHollow = uGrassColA * vec3(0.84, 0.96, 1.04);
    vec3 base = mix(coolHollow, uGrassColB, swellMix);
    float warmPatch = smoothstep(0.46, 0.86, macroSun * 0.65 + medClump * 0.35);
    base = mix(base, uGrassDryCol, warmPatch * 0.44);
    return base * (0.89 + medClump * 0.18);
#else
    float macroSun = tNoise2D(wxz * 0.22 + vec2(-3.1, 5.2));
    float macroSwell = tNoise2D(wxz * 0.54);
    float medClump = tNoise2D(wxz * 2.25 + vec2(7.3, 4.1));
    float tuftCluster = tNoise2D(wxz * 5.6 + vec2(-4.2, 6.8));

    vec2 rotA = vec2(wxz.x * 0.866 - wxz.y * 0.5, wxz.x * 0.5 + wxz.y * 0.866);
    vec2 rotB = vec2(wxz.x * 0.5 - wxz.y * 0.866, wxz.x * 0.866 + wxz.y * 0.5);
    float fineBladeA = tNoise2D(rotA * vec2(11.5, 34.0));
    float fineBladeB = tNoise2D(rotB * vec2(32.0, 12.5) + vec2(3.7, 9.2));
    float microSpeck = tNoise2D(wxz * 26.0 + vec2(1.9, -5.4));

    float swellMix = smoothstep(0.15, 0.85, macroSwell * 0.56 + medClump * 0.44);
    vec3 coolHollow = uGrassColA * vec3(0.84, 0.96, 1.04);
    vec3 base = mix(coolHollow, uGrassColB, swellMix);

    float warmPatch = smoothstep(0.45, 0.85, macroSun * 0.58 + tNoise2D(wxz * 1.18 + vec2(14.2, -6.5)) * 0.42);
    base = mix(base, uGrassDryCol, warmPatch * 0.52);

    float blades = fineBladeA * 0.52 + fineBladeB * 0.48;
    float rootShadow = smoothstep(0.38, 0.08, blades * 0.65 + tuftCluster * 0.35);
    base = mix(base, uGrassSoilCol, rootShadow * 0.42);

    float tipHighlight = smoothstep(0.52, 0.88, blades) * 0.34 + (microSpeck - 0.5) * 0.20;
    return base * (0.89 + tipHighlight);
#endif
  }

  vec3 evalTiledSidewalk(vec2 tGridUv, float tFineGrain, float curbFactor) {
    vec2 tileCoord = tGridUv / 0.16;
    vec2 tileF = fract(tileCoord);
    float tileEdge = min(min(tileF.x, 1.0 - tileF.x), min(tileF.y, 1.0 - tileF.y));
    float grout = 1.0 - smoothstep(0.022, 0.072, tileEdge);
    float hTile = tHash21(floor(tileCoord));
    vec3 warmTint = mix(vec3(0.96, 0.95, 0.94), vec3(1.04, 1.01, 0.96), hTile);
    vec3 sw = uSidewalkCol * warmTint * (1.0 - grout * 0.17) * (0.95 + tFineGrain * 0.10);
    vec3 bevelLip = mix(uCurbCol * 1.05, vec3(0.87, 0.85, 0.80), 0.35) * (0.96 + tFineGrain * 0.08);
    return mix(sw, bevelLip, clamp(curbFactor, 0.0, 1.0) * 0.72);
  }

  float distToSeg(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }

  // Exact analytical match with PARK_WALKWAY_CIRCLE & PARK_WALKWAY_RADIALS in geometry.js
  float evalParkWalkwayDist(vec2 p) {
    vec2 c = vec2(-2.19, -1.25);
    float d = abs(length(p - c) - 1.18);
    d = min(d, distToSeg(p, c + vec2(-0.84, -0.84), vec2(-5.74, -5.54)));
    d = min(d, distToSeg(p, c + vec2(0.84, -0.84), vec2(0.46, -5.54)));
    d = min(d, distToSeg(p, c + vec2(-0.84, 0.84), vec2(-5.75, 0.92)));
    d = min(d, distToSeg(p, c + vec2(0.84, 0.84), vec2(-0.52, 1.50)));
    d = min(d, distToSeg(p, c + vec2(-1.18, 0.0), vec2(-4.25, -1.66)));
    return d;
  }

  float evalBoulevardCenterX(float wz) {
    if (wz <= -14.0) return 1.18 + 0.065 * (wz + 14.0);
    if (wz >= 10.0) return -1.16 - 0.234 * (wz - 10.0);
    float z0, x0, m0, z1, x1, m1;
    if (wz < -8.0) {
      z0 = -14.0; x0 = 1.18; m0 = 0.065;
      z1 = -8.0;  x1 = 1.54; m1 = -0.015;
    } else if (wz < -2.0) {
      z0 = -8.0;  x0 = 1.54; m0 = -0.015;
      z1 = -2.0;  x1 = 1.14; m1 = -0.105;
    } else if (wz < 4.0) {
      z0 = -2.0;  x0 = 1.14; m0 = -0.105;
      z1 = 4.0;   x1 = 0.30; m1 = -0.205;
    } else {
      z0 = 4.0;   x0 = 0.30; m0 = -0.205;
      z1 = 10.0;  x1 = -1.16; m1 = -0.234;
    }
    float h = z1 - z0;
    float t = (wz - z0) / h;
    float t2 = t * t;
    float t3 = t2 * t;
    return (2.0 * t3 - 3.0 * t2 + 1.0) * x0
         + (t3 - 2.0 * t2 + t) * h * m0
         + (-2.0 * t3 + 3.0 * t2) * x1
         + (t3 - t2) * h * m1;
  }

  bool evalIsInCentralPark(vec2 p) {
    float northEdge = -5.74;
    float southEdge = 1.20 + 0.115 * (p.x + 5.8);
    float westEdge = -6.993357 - 0.116 * (p.y - 1.30);
    float eastEdge = evalBoulevardCenterX(p.y) - 0.66;
    return p.x >= westEdge && p.x <= eastEdge && p.y >= northEdge && p.y <= southEdge;
  }

  // Exact analytical perpendicular distance inside Parque El Bosque to its 4 straight/smooth boundaries
  float evalCentralParkEdgeDist(vec2 p) {
    float northEdge = -5.74;
    float southEdge = 1.20 + 0.115 * (p.x + 5.8);
    float westEdge = -6.993357 - 0.116 * (p.y - 1.30);
    float eastEdge = evalBoulevardCenterX(p.y) - 0.66;
    float dN = p.y - northEdge;
    float dS = (southEdge - p.y) * 0.9934524;
    float dW = (p.x - westEdge) * 0.9933390;
    float dE = (eastEdge - p.x) * 0.989;
    return min(min(dN, dS), min(dW, dE));
  }

  bool evalIsInChurchLot(vec2 p) {
    float westCurb = 5.75 - 0.275 * p.y + 0.25410;
    float eastCurb = 8.01 - 0.295 * p.y - 0.25544;
    float av66Z = 1.83 + 0.252 * p.x;
    float southCurb = av66Z - 0.25266;
    float northLine = av66Z - 2.08;
    return p.x >= westCurb && p.x <= eastCurb && p.y >= northLine && p.y <= southCurb;
  }

  bool evalIsInChurchMiniPark(vec2 p) {
    float westCurb = 8.01 - 0.295 * p.y + 0.25544;
    float eastCurb = 10.04 - 0.365 * p.y - 0.26082;
    float av66Z = 1.83 + 0.252 * p.x;
    float southCurb = av66Z - 0.25266;
    float northLine = av66Z - 2.18;
    return p.x >= westCurb && p.x <= eastCurb && p.y >= northLine && p.y <= southCurb;
  }

  bool evalIsInOkayamaPark(vec2 p) {
    if (p.x < 14.0 || p.x > 19.5 || p.y < -3.4 || p.y > 3.9) return false;
    float r207X = p.y <= -1.51
      ? 17.05 + ((16.55 - 17.05) / 1.19) * (p.y + 2.70)
      : p.y <= -0.32
        ? 16.55 + ((16.01 - 16.55) / 1.19) * (p.y + 1.51)
        : p.y <= 0.86
          ? 16.01 + ((15.40 - 16.01) / 1.18) * (p.y + 0.32)
          : p.y <= 2.03
            ? 15.40 + ((14.75 - 15.40) / 1.17) * (p.y - 0.86)
            : p.y <= 3.20
              ? 14.75 + ((14.05 - 14.75) / 1.17) * (p.y - 2.03)
              : 14.05 + ((13.29 - 14.05) / 1.16) * (p.y - 3.20);
    float c49X = 18.18 + (-1.54 / 3.84) * p.y;
    float av66OkZ = p.x <= 16.64
      ? 2.70 + (1.14 / 2.29) * (p.x - 14.35)
      : 3.84 + (0.54 / 1.81) * (p.x - 16.64);
    float westCurb = r207X + 0.405;
    float eastCurb = c49X - 0.285;
    float southCurb = av66OkZ - 0.285;
    float northLine = -2.10 + 0.1683 * (p.x - 17.26);
    return p.x >= westCurb && p.x <= eastCurb && p.y >= northLine && p.y <= southCurb;
  }

  float evalRuta207X(float z) {
    if (z <= 5.52) return 13.29 + ((12.48 - 13.29) / 1.16) * (z - 4.36);
    if (z <= 7.81) return 12.48 + ((10.70 - 12.48) / 2.29) * (z - 5.52);
    if (z <= 10.08) return 10.70 + ((8.72 - 10.70) / 2.27) * (z - 7.81);
    if (z <= 13.55) return 8.72 + ((5.40 - 8.72) / 3.47) * (z - 10.08);
    return 5.40 + ((3.00 - 5.40) / 2.50) * (z - 13.55);
  }

  float evalDiag66X(float z) {
    if (z <= 4.71) return 14.05 + ((13.80 - 14.05) / 1.51) * (z - 3.20);
    if (z <= 6.18) return 13.80 + ((13.39 - 13.80) / 1.47) * (z - 4.71);
    if (z <= 7.45) return 13.39 + ((12.63 - 13.39) / 1.27) * (z - 6.18);
    if (z <= 8.70) return 12.63 + ((11.96 - 12.63) / 1.25) * (z - 7.45);
    if (z <= 10.00) return 11.96 + ((11.42 - 11.96) / 1.30) * (z - 8.70);
    if (z <= 11.40) return 11.42 + ((10.98 - 11.42) / 1.40) * (z - 10.00);
    if (z <= 12.85) return 10.98 + ((10.62 - 10.98) / 1.45) * (z - 11.40);
    if (z <= 14.35) return 10.62 + ((10.28 - 10.62) / 1.50) * (z - 12.85);
    if (z <= 15.95) return 10.28 + ((9.95 - 10.28) / 1.60) * (z - 14.35);
    return 9.95 + ((9.60 - 9.95) / 1.65) * (z - 15.95);
  }

  bool evalIsInDiag66MedianIsland(vec2 p) {
    if (p.y < 4.35 || p.y > 14.25) return false;
    float wEdge = evalRuta207X(p.y) + 0.390;
    float diagWest = evalDiag66X(p.y) - 0.285;
    float eEdge = p.y >= 8.4 ? min(diagWest, wEdge + 1.02) : diagWest;
    if (eEdge - wEdge < 0.08) return false;
    return p.x >= wEdge && p.x <= eEdge;
  }

  bool evalIsInRuta207WestMaleza(vec2 p) {
    if (p.y < 7.00 || p.y > 10.65) return false;
    float eEdge = evalRuta207X(p.y) - 0.390;
    float wEdge = eEdge - 0.44;
    if (p.x < wEdge || p.x > eEdge) return false;
    float av66aZ = 3.90 + 0.252 * p.x;
    if (p.y < av66aZ + 0.42) return false;
    return true;
  }

  bool evalIsInAv66bRotondaIsland(vec2 p) {
    return false;
  }

  float evalAv68Z(float x) {
    if (x <= -8.78) return 7.50 + ((7.88 - 7.50) / 1.87) * (x + 10.65);
    if (x <= -6.25) return 7.88 + ((8.40 - 7.88) / 2.53) * (x + 8.78);
    if (x <= -4.25) return 8.40 + ((8.79 - 8.40) / 2.00) * (x + 6.25);
    if (x <= -2.25) return 8.79 + ((9.22 - 8.79) / 2.00) * (x + 4.25);
    if (x <= -1.03) return 9.22 + ((9.45 - 9.22) / 1.22) * (x + 2.25);
    if (x <= 0.95)  return 9.45 + ((9.46 - 9.45) / 1.98) * (x + 1.03);
    if (x <= 3.08)  return 9.46 + ((9.72 - 9.46) / 2.13) * (x - 0.95);
    if (x <= 5.05)  return 9.72 + ((10.04 - 9.72) / 1.97) * (x - 3.08);
    return 10.04 + ((11.20 - 10.04) / 2.60) * (x - 5.05);
  }

  float evalRioTiribiBaseZ(float x) {
    if (x <= -15.2) return 9.75 + ((10.15 - 9.75) / 3.60) * (x + 18.8);
    if (x <= -12.0) return 10.15 + ((10.65 - 10.15) / 3.20) * (x + 15.2);
    if (x <= -9.5)  return 10.65 + ((11.15 - 10.65) / 2.50) * (x + 12.0);
    if (x <= -6.8)  return 11.15 + ((11.75 - 11.15) / 2.70) * (x + 9.5);
    if (x <= -4.0)  return 11.75 + ((12.45 - 11.75) / 2.80) * (x + 6.8);
    if (x <= -1.03) return 12.45 + ((12.95 - 12.45) / 2.97) * (x + 4.0);
    if (x <= 1.40)  return 12.95 + ((12.70 - 12.95) / 2.43) * (x + 1.03);
    if (x <= 3.85)  return 12.70 + ((12.95 - 12.70) / 2.45) * (x - 1.40);
    if (x <= 6.20)  return 12.95 + ((13.45 - 12.95) / 2.35) * (x - 3.85);
    if (x <= 8.60)  return 13.45 + ((14.35 - 13.45) / 2.40) * (x - 6.20);
    return 14.35 + ((15.65 - 14.35) / 3.00) * (x - 8.60);
  }

  float evalRioTiribiZ(float x) {
    float dxBridge = x - 5.61;
    float bridgePin = 1.0 - exp(-(dxBridge * dxBridge) / 2.2);
    float raw = 0.38 * sin(x * 0.42 + 0.55) + 0.20 * sin(x * 0.89 - 1.10);
    float shaped = raw < 0.0 ? raw * 0.52 : raw * 1.05;
    return evalRioTiribiBaseZ(x) + shaped * bridgePin;
  }

  bool evalIsInClavelonesPark(vec2 p) {
    if (p.x < -11.45 || p.x > -8.45) return false;
    float avZ = evalAv68Z(p.x);
    float riverNorth = evalRioTiribiZ(p.x) - 0.64;
    float westLimit = -11.35 + (p.y - 7.8) * 0.15;
    float eastLimit = (-7.24 - 0.233 * (p.y - 1.30)) + 0.34;
    return p.x >= westLimit && p.x <= eastLimit && p.y >= avZ + 0.24 && p.y <= riverNorth;
  }

  bool evalIsInSauquitosPark(vec2 p) {
    if (p.x < 4.75 || p.x > 7.45 || p.y < 10.10 || p.y > 13.10) return false;
    float avZ = evalAv68Z(p.x);
    float riverNorth = evalRioTiribiZ(p.x) - 0.60;
    float r207West = evalRuta207X(p.y) - 0.455;
    return p.x >= 4.88 && p.x <= r207West && p.y >= avZ + 0.28 && p.y <= riverNorth;
  }

  bool evalIsInArpozaPark(vec2 p) {
    if (p.x < -5.80 || p.x > -1.00 || p.y < -15.70 || p.y > -12.60) return false;
    float westEdge = (-7.24 - 0.116 * (p.y - 1.30)) + 0.26;
    float eastEdge = -1.18;
    float northEdge = -15.35 + 0.06 * (p.x + 3.20);
    float southEdge = -12.95 + 0.08 * (p.x + 3.20);
    return p.x >= westEdge && p.x <= eastEdge && p.y >= northEdge && p.y <= southEdge;
  }

  float evalArpozaWalkwayDist(vec2 p) {
    float d = distToSeg(p, vec2(-4.65, -15.05), vec2(-3.20, -14.48));
    d = min(d, distToSeg(p, vec2(-3.20, -14.48), vec2(-1.62, -14.82)));
    d = min(d, distToSeg(p, vec2(-3.20, -14.48), vec2(-3.05, -13.22)));
    return d;
  }

  bool evalIsInBosqueTresPark(vec2 p) {
    if (p.x < 8.80 || p.x > 11.40 || p.y < -5.60 || p.y > -2.35) return false;
    float westEdge = 8.01 - 0.295 * p.y + 0.265;
    float eastEdge = min(10.04 - 0.365 * p.y - 0.265, 10.68);
    float northEdge = -5.25 + 0.08 * (p.x - 10.20);
    float southEdge = -2.58 + 0.2119 * (p.x - 8.77) - 0.265;
    return p.x >= westEdge && p.x <= eastEdge && p.y >= northEdge && p.y <= southEdge;
  }

  bool evalIsInAv66bPocketPark(vec2 p) {
    if (p.x < 9.95 || p.x > 11.20 || p.y < 6.90 || p.y > 7.90) return false;
    float r207West = evalRuta207X(p.y) - 0.455;
    float av66aZ = 3.90 + 0.252 * p.x;
    float northEdge = max(av66aZ + 0.52, 7.04);
    float southEdge = 7.80;
    return p.x >= 10.02 && p.x <= r207West && p.y >= northEdge && p.y <= southEdge;
  }

  bool evalIsInWestPocketParks(vec2 p) {
    bool p1 = p.x >= -13.28 && p.x <= -12.48 && p.y >= -9.05 && p.y <= -7.55;
    bool p2 = p.x >= -13.05 && p.x <= -12.05 && p.y >= -5.35 && p.y <= -4.45;
    float av66aWestSouth = 6.30 + 0.48 * (p.x + 12.60) + 0.44;
    bool p3 = p.x >= -16.10 && p.x <= -13.65 && p.y >= max(5.55, av66aWestSouth) && p.y <= 7.15;
    return p1 || p2 || p3;
  }

  bool evalIsInPeriSanAntonio(vec2 p) {
    if (p.x < -1.15 || p.x > 4.60 || p.y < 13.50 || p.y > 17.85) return false;
    float riverSouth = evalRioTiribiZ(p.x) + 0.72;
    float r207West = evalRuta207X(p.y) - 0.515;
    return p.x >= -1.05 && p.x <= r207West && p.y >= riverSouth && p.y <= 17.65;
  }

  float evalDistToSeg2D(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    float lenSq = dot(ab, ab);
    if (lenSq < 1e-6) return length(p - a);
    float t = clamp(dot(p - a, ab) / lenSq, 0.0, 1.0);
    return length(p - (a + ab * t));
  }

  float evalTiribiTributaryDist(vec2 p) {
    vec2 confPt = vec2(-3.60, evalRioTiribiZ(-3.60));
    float d = evalDistToSeg2D(p, vec2(-5.65, 19.35), vec2(-4.62, 18.25));
    d = min(d, evalDistToSeg2D(p, vec2(-4.62, 18.25), vec2(-4.78, 17.20)));
    d = min(d, evalDistToSeg2D(p, vec2(-4.78, 17.20), vec2(-4.06, 16.00)));
    d = min(d, evalDistToSeg2D(p, vec2(-4.06, 16.00), vec2(-4.28, 14.70)));
    d = min(d, evalDistToSeg2D(p, vec2(-4.28, 14.70), vec2(-3.68, 13.55)));
    d = min(d, evalDistToSeg2D(p, vec2(-3.68, 13.55), confPt));
    return d;
  }

  bool evalIsInTiribiTributaryWater(vec2 p) {
    if (p.x < -7.2 || p.x > -2.2 || p.y < 11.2 || p.y > 20.5) return false;
    float organicEdge = 0.055 * (tNoise2D(p * 2.1) - 0.5);
    float confDist = length(p - vec2(-3.60, evalRioTiribiZ(-3.60)));
    float confFlare = confDist < 1.15 ? (1.0 - smoothstep(0.15, 1.15, confDist)) * 0.14 : 0.0;
    return evalTiribiTributaryDist(p) <= 0.39 + organicEdge + confFlare;
  }

  bool evalIsInTiribiTributaryBank(vec2 p) {
    if (p.x < -7.6 || p.x > -1.9 || p.y < 10.9 || p.y > 20.8) return false;
    return evalTiribiTributaryDist(p) <= 0.92;
  }

  bool evalIsInTiribiWater(vec2 p) {
    if (p.x < -19.2 || p.x > 12.2) return false;
    float rz = evalRioTiribiZ(p.x);
    float organicEdge = 0.075 * (tNoise2D(p * 1.85) - 0.5);
    float poolWiden = 0.07 * sin(p.x * 0.52 + 0.9);
    float confDist = abs(p.x - -3.60);
    float confFlare = (p.y > rz && confDist < 0.95) ? (1.0 - smoothstep(0.10, 0.95, confDist)) * 0.16 : 0.0;
    return abs(p.y - rz) <= 0.54 + poolWiden + organicEdge + confFlare;
  }

  bool evalIsInTiribiBank(vec2 p) {
    if (evalIsInTiribiTributaryBank(p)) return true;
    if (p.x < -19.2 || p.x > 11.8) return false;
    float rz = evalRioTiribiZ(p.x);
    if (p.y < rz - 0.98) return false;
    if (p.y > rz + 1.48) return false;
    if (p.x > evalRuta207X(p.y) - 0.32 && p.y < rz - 0.68) return false;
    if (p.x > evalRuta207X(p.y) + 0.42 && p.y > rz + 1.14) return false;
    return true;
  }

  bool evalIsInScoutRiverAccess(vec2 p) {
    float avZ = evalAv68Z(p.x);
    float riverNorth = evalRioTiribiZ(p.x) - 0.56;
    bool mainTrail = p.x >= -1.68 && p.x <= -1.12 && p.y >= avZ + 0.24 && p.y <= riverNorth - 0.08;
    bool westParkTrail = p.x >= -10.55 && p.x <= -9.75 && p.y >= 8.70 && p.y <= riverNorth - 0.08;
    bool saucitosTrail = p.x >= 5.45 && p.x <= 6.08 && p.y >= 11.45 && p.y <= riverNorth - 0.08;
    return mainTrail || westParkTrail || saucitosTrail;
  }

  bool evalInResidentialRing(vec2 p) {
    if (evalIsInCentralPark(p)) return false;
    return p.x >= -8.8 && p.x <= 2.4 && p.y >= -9.0 && p.y <= 4.2;
  }
`;

function createFlatDiscMaterial({
  layerRole, // "base" | "curbMid" | "curbTop" | "raised" | "vectorTop" | "curbWall"
  urbanMaskTex,
  mapCenter,
  mapSize,
  mapRadius,
  stoneMaps,
  useExactCurbSdf = false,
}) {
  const isCoarse = isCoarsePointerDevice();
  const pMinX = mapCenter.x - mapSize.x * 0.5;
  const pMinZ = mapCenter.z - mapSize.z * 0.5;
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    bumpMap: isCoarse ? null : (stoneMaps?.bumpMap || null),
    bumpScale: layerRole === "base" ? 0.0030 : 0.0042,
    roughness: layerRole === "base" ? 0.86 : 0.89,
    metalness: 0.0,
    envMapIntensity: 0.15,
  });
  mat.customProgramCacheKey = () =>
    `flat-terrain-${layerRole}-${useExactCurbSdf ? "exact" : "cell"}-${isCoarse ? "coarse" : "desk"}-v22`;

  const curbCutoff = layerRole === "curbMid" ? -0.22 : layerRole === "curbTop" ? -0.09 : 0.0;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uUrbanMask = { value: urbanMaskTex };
    shader.uniforms.uMapRect = {
      value: new THREE.Vector4(pMinX, pMinZ, Math.max(mapSize.x, 1e-4), Math.max(mapSize.z, 1e-4)),
    };
    shader.uniforms.uMapCenter = { value: new THREE.Vector2(mapCenter.x, mapCenter.z) };
    shader.uniforms.uMapRadius = { value: mapRadius };
    shader.uniforms.uSidewalkCol = { value: new THREE.Color(clampAlbedoHex(WORLD_PALETTE.roads.sidewalk)) };
    shader.uniforms.uCurbCol = { value: new THREE.Color(clampAlbedoHex(WORLD_PALETTE.roads.curb)) };
    shader.uniforms.uGrassColA = { value: new THREE.Color(clampAlbedoHex(WORLD_PALETTE.nature.grassDark)) };
    shader.uniforms.uGrassColB = { value: new THREE.Color(clampAlbedoHex(WORLD_PALETTE.nature.grassLight)) };
    shader.uniforms.uGrassDryCol = { value: new THREE.Color(clampAlbedoHex(0x78a43b)) };
    shader.uniforms.uGrassSoilCol = { value: new THREE.Color(clampAlbedoHex(WORLD_PALETTE.nature.soil)) };
    shader.uniforms.uAsphaltCol = { value: new THREE.Color(clampAlbedoHex(WORLD_PALETTE.roads.asphalt)) };
    shader.uniforms.uAsphaltLotCol = { value: new THREE.Color(clampAlbedoHex(WORLD_PALETTE.roads.asphaltLot)) };
    shader.uniforms.uOuterGrassCol = { value: new THREE.Color(clampAlbedoHex(WORLD_PALETTE.nature.foliage)) };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vTerrainWorldPos;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec4 tWorldPos = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = tWorldPos.xyz;`
      );

    let colorChunk = "";
    let roughChunk = "";

    if (layerRole === "base") {
      const baseSdfSpan = useExactCurbSdf
        ? CURB_SDF_ENCODE_SPAN.toFixed(2)
        : SDF_ENCODE_SPAN.toFixed(1);
      const gutterEdgeGlsl = useExactCurbSdf
        ? `float roadIn = max(0.0, -bCurbDist);
           float gutterAO = 1.0 - (1.0 - smoothstep(0.0, 0.13, roadIn)) * 0.24;
           float laneTrack = exp(-pow((roadIn - 0.23) / 0.10, 2.0));`
        : `float roadIn = max(0.0, -bCurbDist);
           float gutterAO = 1.0 - (1.0 - smoothstep(0.0, 1.5, roadIn)) * 0.20;
           float laneTrack = 0.0;`;

      colorChunk = `
        float tDistCenter = length(vTerrainWorldPos.xz - uMapCenter);
        float tFineGrain = tNoise2D(vTerrainWorldPos.xz * 24.0);
        float tMedPatch = tNoise2D(vTerrainWorldPos.xz * 1.45);
        vec2 bMaskUv = clamp((vTerrainWorldPos.xz - uMapRect.xy) / uMapRect.zw, 0.0, 1.0);
        float bCurbDist = (texture2D(uUrbanMask, bMaskUv).r - 0.5) * ${baseSdfSpan};
        ${gutterEdgeGlsl}
        float asphaltGrain = 0.90 + tFineGrain * 0.18 + (tMedPatch - 0.5) * 0.09;
        vec3 asphaltCol = uAsphaltCol * asphaltGrain * gutterAO * (1.0 - laneTrack * 0.075);

        bool onBridgeBase =
          (vTerrainWorldPos.x >= 4.2 && vTerrainWorldPos.z >= 10.6 && vTerrainWorldPos.z <= 16.0 && abs(vTerrainWorldPos.x - evalRuta207X(vTerrainWorldPos.z)) <= 0.43) ||
          (vTerrainWorldPos.x >= 8.8 && vTerrainWorldPos.z >= 14.0 && vTerrainWorldPos.z <= 15.88 && abs(vTerrainWorldPos.x - evalDiag66X(vTerrainWorldPos.z)) <= 0.34);
        if ((evalIsInTiribiWater(vTerrainWorldPos.xz) || evalIsInTiribiTributaryWater(vTerrainWorldPos.xz)) && !onBridgeBase) {
          discard;
        }
        float blvdCenter = evalBoulevardCenterX(vTerrainWorldPos.z);
        float blvdDx = abs(vTerrainWorldPos.x - blvdCenter);
        bool inBlvdRoad = vTerrainWorldPos.z > -20.5 && vTerrainWorldPos.z < ${BOULEVARD_END_Z.toFixed(2)} && tDistCenter < uMapRadius * 0.946 && blvdDx <= 0.64;

        if (inBlvdRoad) {
          // Discrete rounded 3D yellow-curbed grass islands are mounted in costaRicanFlora.js; keep intersections crisp asphalt with curb AO!
          diffuseColor.rgb = asphaltCol;
        } else {
          float rimGrass = smoothstep(uMapRadius * 0.954, uMapRadius * 0.976, tDistCenter);
          vec3 outerGrass = evalRealisticGrass(vTerrainWorldPos.xz) * 0.96;
          diffuseColor.rgb = mix(asphaltCol, mix(outerGrass, uOuterGrassCol, 0.22), rimGrass);
        }
      `;
      roughChunk = `
        float rDistCenter = length(vTerrainWorldPos.xz - uMapCenter);
        float rAsphaltVar = 0.85 + tNoise2D(vTerrainWorldPos.xz * 2.1) * 0.04;
        roughnessFactor = mix(rAsphaltVar, 0.93, smoothstep(uMapRadius * 0.954, uMapRadius * 0.976, rDistCenter));
      `;
    } else if (layerRole === "curbWall") {
      // Real 3D extruded vertical beveled concrete curb wall (zero discard, crisp MSAA edges!)
      colorChunk = `
        float tDistCenter = length(vTerrainWorldPos.xz - uMapCenter);
        float tFineGrain = tNoise2D(vTerrainWorldPos.xz * 26.0 + vec2(vTerrainWorldPos.y * 42.0, 0.0));
        vec3 wallConcrete = uCurbCol * vec3(0.84, 0.85, 0.88) * (0.86 + tFineGrain * 0.16);
        bool nearNoSidewalkBank =
          evalIsInDiag66MedianIsland(vTerrainWorldPos.xz + vec2(0.06, 0.0)) ||
          evalIsInRuta207WestMaleza(vTerrainWorldPos.xz - vec2(0.06, 0.0));
        vec3 earthEdge = mix(vec3(0.24, 0.22, 0.14), uOuterGrassCol * 0.80, 0.45);
        vec3 wallCol = nearNoSidewalkBank ? earthEdge : wallConcrete;
        float rimBlend = smoothstep(uMapRadius * 0.956, uMapRadius * 0.976, tDistCenter);
        diffuseColor.rgb = mix(wallCol, uOuterGrassCol * 0.92, rimBlend);
      `;
      roughChunk = `roughnessFactor = 0.89;`;
    } else if (layerRole === "curbMid" || layerRole === "curbTop") {
      colorChunk = `
        vec2 tMaskUv = clamp((vTerrainWorldPos.xz - uMapRect.xy) / uMapRect.zw, 0.0, 1.0);
        vec4 tMask = texture2D(uUrbanMask, tMaskUv);
        float sdf = (tMask.r - 0.5) * ${SDF_ENCODE_SPAN.toFixed(1)};
        float tDistCenter = length(vTerrainWorldPos.xz - uMapCenter);
        float blvdCenter = evalBoulevardCenterX(vTerrainWorldPos.z);
        float blvdDx = abs(vTerrainWorldPos.x - blvdCenter);
        bool inBlvdRoad = vTerrainWorldPos.z > -20.5 && vTerrainWorldPos.z < ${BOULEVARD_END_Z.toFixed(2)} && tDistCenter < uMapRadius * 0.946 && blvdDx <= 0.64;
        bool inBlvdSidewalk = vTerrainWorldPos.z > -20.5 && vTerrainWorldPos.z < ${BOULEVARD_END_Z.toFixed(2)} && tDistCenter < uMapRadius * 0.946 && blvdDx > 0.64 && blvdDx <= 0.86;
        bool inPark = evalIsInCentralPark(vTerrainWorldPos.xz) || (tMask.g > 0.58 && sdf > 1.2 && !evalInResidentialRing(vTerrainWorldPos.xz) && blvdDx > 0.88);
        if (inBlvdRoad || (!inPark && sdf < ${curbCutoff.toFixed(2)})) {
          discard;
        }
        float tFineGrain = tNoise2D(vTerrainWorldPos.xz * 24.0);
        diffuseColor.rgb = uCurbCol * (0.90 + tFineGrain * 0.14);
      `;
      roughChunk = `roughnessFactor = 0.93;`;
    } else {
      // Top raised urban sidewalk / lot slab / Parque El Bosque (vectorTop uses true 3D polygon edges with zero discard!)
      const discardGuard =
        layerRole === "vectorTop"
          ? ""
          : `if (inBlvdRoad || (!inAnyPark && sdf < 0.0)) { discard; }`;
      const sdfSpanGlsl = useExactCurbSdf
        ? CURB_SDF_ENCODE_SPAN.toFixed(2)
        : SDF_ENCODE_SPAN.toFixed(1);
      const swW = UNIFORM_SIDEWALK_WIDTH.toFixed(3);
      const outerParkCurbGate = useExactCurbSdf
        ? `smoothstep(0.16, 0.24, curbDist)`
        : `smoothstep(0.65, 1.45, curbDist)`;

      colorChunk = `
        vec2 tMaskUv = clamp((vTerrainWorldPos.xz - uMapRect.xy) / uMapRect.zw, 0.0, 1.0);
        vec4 tMask = texture2D(uUrbanMask, tMaskUv);
        float curbDist = (tMask.r - 0.5) * ${sdfSpanGlsl};
        float sdf = curbDist;
        float tDistCenter = length(vTerrainWorldPos.xz - uMapCenter);
        float blvdCenter = evalBoulevardCenterX(vTerrainWorldPos.z);
        float blvdDx = abs(vTerrainWorldPos.x - blvdCenter);
        bool inBlvdRoad = vTerrainWorldPos.z > -20.5 && vTerrainWorldPos.z < ${BOULEVARD_END_Z.toFixed(2)} && tDistCenter < uMapRadius * 0.946 && blvdDx <= 0.64;
        bool inBlvdSidewalk = vTerrainWorldPos.z > -20.5 && vTerrainWorldPos.z < ${BOULEVARD_END_Z.toFixed(2)} && tDistCenter < uMapRadius * 0.946 && blvdDx > 0.64 && blvdDx <= 0.86;
        bool inCentral = evalIsInCentralPark(vTerrainWorldPos.xz);
        bool inChurchPark = evalIsInChurchMiniPark(vTerrainWorldPos.xz);
        bool inOkayama = evalIsInOkayamaPark(vTerrainWorldPos.xz);
        bool inClavelones = evalIsInClavelonesPark(vTerrainWorldPos.xz);
        bool inSaucitos = evalIsInSauquitosPark(vTerrainWorldPos.xz);
        bool inArpoza = evalIsInArpozaPark(vTerrainWorldPos.xz);
        bool inBosqueTres = evalIsInBosqueTresPark(vTerrainWorldPos.xz);
        bool inAv66bPocket = evalIsInAv66bPocketPark(vTerrainWorldPos.xz);
        bool inWestPockets = evalIsInWestPocketParks(vTerrainWorldPos.xz);
        bool inChurchLot = evalIsInChurchLot(vTerrainWorldPos.xz);
        bool inDiag66Island = evalIsInDiag66MedianIsland(vTerrainWorldPos.xz);
        bool inRuta207WestBank = evalIsInRuta207WestMaleza(vTerrainWorldPos.xz);
        bool inRotondaIsland = evalIsInAv66bRotondaIsland(vTerrainWorldPos.xz);
        bool inTiribiWater = evalIsInTiribiWater(vTerrainWorldPos.xz) || evalIsInTiribiTributaryWater(vTerrainWorldPos.xz);
        bool inTiribiBank = evalIsInTiribiBank(vTerrainWorldPos.xz);
        bool inScoutAccess = evalIsInScoutRiverAccess(vTerrainWorldPos.xz);
        bool inPeriLot = evalIsInPeriSanAntonio(vTerrainWorldPos.xz);
        bool onRuta207BridgeDeck =
          (vTerrainWorldPos.x >= 4.2 && vTerrainWorldPos.z >= 10.6 && vTerrainWorldPos.z <= 16.0 && abs(vTerrainWorldPos.x - evalRuta207X(vTerrainWorldPos.z)) <= 0.41) ||
          (vTerrainWorldPos.x >= 8.8 && vTerrainWorldPos.z >= 14.0 && vTerrainWorldPos.z <= 15.88 && abs(vTerrainWorldPos.x - evalDiag66X(vTerrainWorldPos.z)) <= 0.34);
        float outerParkBlend = (!inCentral && !inChurchPark && !inOkayama && !inClavelones && !inSaucitos && !inArpoza && !inBosqueTres && !inAv66bPocket && !inWestPockets && !inChurchLot && !inDiag66Island && !inRuta207WestBank && !inRotondaIsland && !inTiribiBank && !inPeriLot && !evalInResidentialRing(vTerrainWorldPos.xz))
          ? smoothstep(0.47, 0.55, tMask.g) * ${outerParkCurbGate} * smoothstep(0.84, 0.96, blvdDx)
          : 0.0;
        bool inAnyPark = inCentral || inChurchPark || inOkayama || inClavelones || inSaucitos || inArpoza || inBosqueTres || inAv66bPocket || inWestPockets || inDiag66Island || inRuta207WestBank || inRotondaIsland || inPeriLot || (inTiribiBank && !onRuta207BridgeDeck) || outerParkBlend > 0.5;

        if (inTiribiWater && !onRuta207BridgeDeck) { discard; }
        ${discardGuard}

        vec2 tGridUv = vec2(
          vTerrainWorldPos.x * 0.97366 + vTerrainWorldPos.z * 0.22798,
          -vTerrainWorldPos.x * 0.22798 + vTerrainWorldPos.z * 0.97366
        );
        float tFineGrain = tNoise2D(vTerrainWorldPos.xz * 24.0);
        float tMedPatch = tNoise2D(vTerrainWorldPos.xz * 1.45);

        if (inPeriLot && curbDist > ${swW}) {
          // Clean commercial parking-lot asphalt slab for Peri • San Antonio (strictly behind the 0.22u 3D sidewalk)
          diffuseColor.rgb = uAsphaltLotCol * (0.94 + tFineGrain * 0.12);
        } else if (inScoutAccess && !inTiribiWater) {
          // Warm packed gravel / stone stepping trail down through the muralla verde to Río Tiribí
          vec3 gravelBase = vec3(0.62, 0.56, 0.44) * (0.90 + tFineGrain * 0.22);
          float pebble = tNoise2D(vTerrainWorldPos.xz * 16.0);
          vec3 edgeMoss = evalRealisticGrass(vTerrainWorldPos.xz) * 0.85;
          diffuseColor.rgb = mix(edgeMoss, gravelBase * (0.94 + pebble * 0.14), 0.78);
        } else if (inTiribiWater && !onRuta207BridgeDeck) {
          // Dark mossy riverbed beneath the animated 3D Río Tiribí water ribbon
          float bedNoise = tNoise2D(vTerrainWorldPos.xz * 7.5);
          diffuseColor.rgb = mix(vec3(0.06, 0.14, 0.14), vec3(0.11, 0.22, 0.17), bedNoise);
        } else if (inTiribiBank && !onRuta207BridgeDeck && !(curbDist <= ${swW} && vTerrainWorldPos.z >= 13.90 && abs(vTerrainWorldPos.x - evalRuta207X(vTerrainWorldPos.z)) < 1.15)) {
          // Lush deep riparian canyon turf & damp riverbank earth
          vec3 ripGrass = evalRealisticGrass(vTerrainWorldPos.xz * 1.15) * vec3(0.76, 0.88, 0.66);
          float earthMottle = smoothstep(0.55, 0.90, tNoise2D(vTerrainWorldPos.xz * 4.5));
          float riverBankDist = abs(vTerrainWorldPos.z - evalRioTiribiZ(vTerrainWorldPos.x)) - 0.56;
          float tribBankDist = evalTiribiTributaryDist(vTerrainWorldPos.xz) - 0.42;
          float bankDist = min(riverBankDist, tribBankDist);
          float shoreMud = 1.0 - smoothstep(0.0, 0.26, max(bankDist, 0.0));
          vec3 dampSoil = vec3(0.22, 0.19, 0.13) * (0.92 + tFineGrain * 0.16);
          diffuseColor.rgb = mix(mix(ripGrass, ripGrass * 0.78, earthMottle * 0.45), dampSoil, shoreMud * 0.62);
        } else if (inRotondaIsland) {
          vec3 planterGrass = evalRealisticGrass(vTerrainWorldPos.xz * 1.4) * 1.06;
          float rimCurb = 1.0 - smoothstep(0.012, 0.050, max(curbDist, 0.0));
          diffuseColor.rgb = mix(planterGrass, uCurbCol, rimCurb * 0.65);
        } else if (inDiag66Island || inRuta207WestBank) {
          // Wild overgrown Costa Rican maleza embankment along both sides of Ruta 207 (zero concrete wedge!)
          vec3 wildBase = evalRealisticGrass(vTerrainWorldPos.xz * 1.35) * vec3(0.82, 0.90, 0.62);
          float weedMottle = tNoise2D(vTerrainWorldPos.xz * 8.5);
          vec3 dryWeed = vec3(0.32, 0.37, 0.16);
          vec3 earthEdge = vec3(0.24, 0.22, 0.14);
          vec3 malezaCol = mix(wildBase, dryWeed, smoothstep(0.45, 0.85, weedMottle) * 0.55);
          float curbEdgeTrim = 1.0 - smoothstep(0.015, 0.085, max(curbDist, 0.0));
          diffuseColor.rgb = mix(malezaCol, earthEdge, curbEdgeTrim * 0.45);
        } else if (inCentral || inChurchPark || inOkayama || inClavelones || inSaucitos || inArpoza || inBosqueTres || inAv66bPocket || inWestPockets || inChurchLot) {
          vec3 parkGrass = evalRealisticGrass(vTerrainWorldPos.xz);
          float meadowStripe = 0.97 + 0.045 * sin(tGridUv.x * 5.2 + tMedPatch * 1.6);
          parkGrass *= meadowStripe;
          float pathMask = 0.0;
          if (inCentral) {
            float dWalk = evalParkWalkwayDist(vTerrainWorldPos.xz);
            pathMask = 1.0 - smoothstep(0.125, 0.158, dWalk);
          } else if (inArpoza) {
            float dArp = evalArpozaWalkwayDist(vTerrainWorldPos.xz);
            pathMask = 1.0 - smoothstep(0.085, 0.112, dArp);
            if (abs(vTerrainWorldPos.x - -3.55) <= 0.42 && abs(vTerrainWorldPos.z - -14.88) <= 0.26) {
              pathMask = max(pathMask, 0.85);
            }
          }
          vec3 cPath = evalTiledSidewalk(tGridUv, tFineGrain, 0.22);
          if (inArpoza) {
            cPath = mix(cPath, vec3(0.76, 0.65, 0.48) * (0.94 + tFineGrain * 0.12), 0.45);
          }
          // Uniform 0.22-wide pedestrian perimeter sidewalk flush with the actual 3D street curbs
          float dParkEdge = ${useExactCurbSdf ? "curbDist" : "evalCentralParkEdgeDist(vTerrainWorldPos.xz)"};
          float parkOuterTrim = 1.0 - smoothstep(0.014, 0.036, max(dParkEdge, 0.0));
          float parkEdgeCurb = 1.0 - smoothstep(${swW} - 0.008, ${swW} + 0.012, max(dParkEdge, 0.0));
          float parkInnerSeam = exp(-pow((dParkEdge - (${swW} - 0.004)) / 0.010, 2.0));
          vec3 parkPerimeterSw = evalTiledSidewalk(tGridUv, tFineGrain, parkOuterTrim * 0.42) * (1.0 - parkInnerSeam * 0.24);
          diffuseColor.rgb = mix(mix(parkGrass, cPath, pathMask), parkPerimeterSw, parkEdgeCurb);
        } else if (inBlvdSidewalk) {
          float outerTrim = 1.0 - smoothstep(0.655, 0.680, blvdDx);
          float innerSeam = exp(-pow((blvdDx - 0.852) / 0.011, 2.0));
          diffuseColor.rgb = evalTiledSidewalk(tGridUv, tFineGrain, outerTrim * 0.42) * (1.0 - innerSeam * 0.20);
        } else if (tDistCenter > uMapRadius * 0.954) {
          vec3 outerGrass = evalRealisticGrass(vTerrainWorldPos.xz);
          float rimBlend = smoothstep(uMapRadius * 0.954, uMapRadius * 0.976, tDistCenter);
          vec3 edgeSw = evalTiledSidewalk(tGridUv, tFineGrain, 0.25);
          diffuseColor.rgb = mix(edgeSw, mix(outerGrass, uOuterGrassCol, 0.22), rimBlend);
        } else {
          // Exact uniform-width pedestrian sidewalk strip (0..UNIFORM_SIDEWALK_WIDTH) + crisp inner border + manicured antejardín lawns
          float outerCurbTrim = ${useExactCurbSdf ? "1.0 - smoothstep(0.014, 0.036, max(curbDist, 0.0))" : "0.0"};
          float innerSeam = ${useExactCurbSdf ? `exp(-pow((curbDist - (${swW} - 0.004)) / 0.010, 2.0))` : "0.0"};
          vec3 sidewalkCol = evalTiledSidewalk(tGridUv, tFineGrain, outerCurbTrim * 0.42) * (1.0 - innerSeam * 0.24);

          // Private property zone behind the uniform pedestrian sidewalk:
          // - Concrete foundation porch/apron right around intact GLB buildings (tMask.b)
          // - Clean manicured Costa Rican antejardín / front-yard green lawn on open setbacks so wide corners NEVER look like giant sidewalks!
          float behindSw = ${useExactCurbSdf ? `smoothstep(${swW} - 0.008, ${swW} + 0.012, curbDist)` : "smoothstep(3.4, 4.8, curbDist)"};
          vec3 lotConcrete = evalTiledSidewalk(tGridUv * 0.86, tFineGrain, 0.16) * vec3(0.95, 0.93, 0.89);
          vec3 antejardinGrass = mix(evalRealisticGrass(vTerrainWorldPos.xz) * 1.12, uOuterGrassCol * 1.10, 0.24);
          float bldgApron = smoothstep(0.28, 0.62, tMask.b);
          vec3 privatePropertyCol = mix(antejardinGrass, lotConcrete, bldgApron);
          vec3 urbanCol = mix(sidewalkCol, privatePropertyCol, behindSw);

          // Smooth antialiased outer neighborhood park grass (zero blocky/jagged pixel edges!)
          if (outerParkBlend > 0.005) {
            vec3 outerParkGrass = evalRealisticGrass(vTerrainWorldPos.xz);
            float meadowStripe = 0.97 + 0.045 * sin(tGridUv.x * 5.2 + tMedPatch * 1.6);
            urbanCol = mix(urbanCol, outerParkGrass * meadowStripe, outerParkBlend);
          }
          diffuseColor.rgb = urbanCol;
        }
      `;
      roughChunk = `
        vec2 rMaskUv = clamp((vTerrainWorldPos.xz - uMapRect.xy) / uMapRect.zw, 0.0, 1.0);
        vec4 rMask = texture2D(uUrbanMask, rMaskUv);
        float rCurbDist = (rMask.r - 0.5) * ${sdfSpanGlsl};
        float rDistCenter = length(vTerrainWorldPos.xz - uMapCenter);
        float rBlvdDx = abs(vTerrainWorldPos.x - evalBoulevardCenterX(vTerrainWorldPos.z));
        bool rCentral = evalIsInCentralPark(vTerrainWorldPos.xz);
        float rOuterParkBlend = (!rCentral && !evalInResidentialRing(vTerrainWorldPos.xz))
          ? smoothstep(0.47, 0.55, rMask.g) * ${useExactCurbSdf ? "smoothstep(0.16, 0.24, rCurbDist)" : "smoothstep(0.65, 1.45, rCurbDist)"} * smoothstep(0.84, 0.96, rBlvdDx)
          : 0.0;
        float rBehindSw = ${useExactCurbSdf ? `smoothstep(${swW} - 0.008, ${swW} + 0.012, rCurbDist)` : "0.0"};
        float rYardGrass = rBehindSw * (1.0 - smoothstep(0.28, 0.62, rMask.b));
        float rGrassVar = 0.92 + tNoise2D(vTerrainWorldPos.xz * 12.0) * 0.03;
        if (rCentral) {
          float rdWalk = evalParkWalkwayDist(vTerrainWorldPos.xz);
          float rdParkEdge = ${useExactCurbSdf ? "rCurbDist" : "evalCentralParkEdgeDist(vTerrainWorldPos.xz)"};
          roughnessFactor = (rdWalk <= 0.14 || rdParkEdge <= ${swW}) ? 0.88 : rGrassVar;
        } else if (rDistCenter > uMapRadius * 0.945) {
          roughnessFactor = rGrassVar;
        } else {
          roughnessFactor = mix(0.88, rGrassVar, max(rOuterParkBlend, rYardGrass));
        }
      `;
    }

    if (isCoarse) {
      roughChunk = `roughnessFactor = ${layerRole === "base" ? "0.87" : "0.90"};`;
    }

    const commonGlsl = isCoarse
      ? `#define MOBILE_FAST_GRASS\n${FLAT_TERRAIN_GLSL_COMMON}`
      : FLAT_TERRAIN_GLSL_COMMON;

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${commonGlsl}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${colorChunk}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${roughChunk}`);
  };

  return mat;
}

function createSubdividedTerrainDiscGeometry(radius, mapCenter, radialSegs = 96, angularSegs = 160) {
  const basePositions = [[0, getDiag66ElevationOffset(mapCenter.x, mapCenter.z), 0, 0.5, 0.5]];

  for (let r = 1; r <= radialSegs; r++) {
    const rad = (radius * r) / radialSegs;
    for (let a = 0; a < angularSegs; a++) {
      const theta = (a / angularSegs) * Math.PI * 2;
      const lx = Math.cos(theta) * rad;
      const lz = Math.sin(theta) * rad;
      const wx = mapCenter.x + lx;
      const wz = mapCenter.z + lz;
      basePositions.push([
        lx,
        getDiag66ElevationOffset(wx, wz),
        lz,
        0.5 + lx / (2 * radius),
        0.5 + lz / (2 * radius),
      ]);
    }
  }

  const outPositions = [];
  const outUvs = [];
  const maxHillEdgeSq = 0.20 * 0.20;
  const maxHillSubdivDepth = 4;

  const pushTri = (a, b, c) => {
    outPositions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    outUvs.push(a[3], a[4], b[3], b[4], c[3], c[4]);
  };

  const makeMid = (p, q) => {
    const lx = (p[0] + q[0]) * 0.5;
    const lz = (p[2] + q[2]) * 0.5;
    const wx = mapCenter.x + lx;
    const wz = mapCenter.z + lz;
    return [lx, getDiag66ElevationOffset(wx, wz), lz, (p[3] + q[3]) * 0.5, (p[4] + q[4]) * 0.5];
  };

  // Subdivide triangles straddling the Vía 207 / Diagonal 66 hillside boundary so coarse polar quads
  // never bleed Diagonal 66's elevation onto flat Vía 207 asphalt.
  const emitTri = (a, b, c, depth = 0) => {
    const maxWx = Math.max(a[0], b[0], c[0]) + mapCenter.x;
    const minWz = Math.min(a[2], b[2], c[2]) + mapCenter.z;
    const maxWz = Math.max(a[2], b[2], c[2]) + mapCenter.z;
    if (depth < maxHillSubdivDepth && maxWx > 5.0 && maxWz > 5.0 && minWz < 14.2) {
      const abSq = (b[0] - a[0]) ** 2 + (b[2] - a[2]) ** 2;
      const bcSq = (c[0] - b[0]) ** 2 + (c[2] - b[2]) ** 2;
      const caSq = (a[0] - c[0]) ** 2 + (a[2] - c[2]) ** 2;
      const longest = Math.max(abSq, bcSq, caSq);
      if (longest > maxHillEdgeSq) {
        if (abSq >= bcSq && abSq >= caSq) {
          const m = makeMid(a, b);
          emitTri(a, m, c, depth + 1);
          emitTri(m, b, c, depth + 1);
          return;
        }
        if (bcSq >= caSq) {
          const m = makeMid(b, c);
          emitTri(a, b, m, depth + 1);
          emitTri(a, m, c, depth + 1);
          return;
        }
        const m = makeMid(c, a);
        emitTri(a, b, m, depth + 1);
        emitTri(m, b, c, depth + 1);
        return;
      }
    }
    pushTri(a, b, c);
  };

  // Center fan (ring 1)
  for (let a = 0; a < angularSegs; a++) {
    const aNext = (a + 1) % angularSegs;
    emitTri(basePositions[0], basePositions[1 + aNext], basePositions[1 + a], 0);
  }

  // Concentric quad rings
  for (let r = 1; r < radialSegs; r++) {
    const innerStart = 1 + (r - 1) * angularSegs;
    const outerStart = 1 + r * angularSegs;
    for (let a = 0; a < angularSegs; a++) {
      const aNext = (a + 1) % angularSegs;
      const v0 = basePositions[innerStart + a];
      const v1 = basePositions[innerStart + aNext];
      const v2 = basePositions[outerStart + aNext];
      const v3 = basePositions[outerStart + a];
      emitTri(v0, v1, v2, 0);
      emitTri(v0, v2, v3, 0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(outPositions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(outUvs, 2));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function createFlatTerrainStack({
  mapCenter,
  mapSize,
  mapRadius,
  avgRoadY,
  sidewalkY,
  urbanMaskTex,
  sdfField,
  stoneMaps,
}) {
  const stack = [];
  const noRaycast = () => {};

  // 1) Build 3D extruded vector sidewalk blocks FIRST so exact curb SDF feeds both asphalt gutter AO and raised sidewalks
  const vectorResult = sdfField
    ? buildVectorSidewalkGeometry(sdfField, {
        srcRes: HI_MASK_RES,
        mapCenter,
        mapSize,
        mapRadius,
        curbHeight: sidewalkY - avgRoadY,
        traceRes: 512,
        simplifyEpsilon: 0.078,
        filletRadius: 0.15,
        filletSegments: 6,
      })
    : { geometry: null };

  const hasExactCurbSdf = Boolean(vectorResult.curbSdf);
  if (vectorResult.geometry && vectorResult.curbSdf && urbanMaskTex?.image?.data) {
    // Write exact Euclidean distance-to-3D-vector-curb into urbanMaskTex channel R so asphalt AO & sidewalks match 1:1
    const texData = urbanMaskTex.image.data;
    const texRes = urbanMaskTex.image.width;
    const srcRes = vectorResult.curbSdfRes;
    const srcField = vectorResult.curbSdf;
    const scale = (srcRes - 1) / (texRes - 1);
    for (let hz = 0; hz < texRes; hz++) {
      const fz = hz * scale;
      const row = hz * texRes;
      for (let hx = 0; hx < texRes; hx++) {
        const fx = hx * scale;
        const dWorld = sampleBilinearGrid(srcField, fx, fz, srcRes);
        const norm = THREE.MathUtils.clamp(dWorld / CURB_SDF_ENCODE_SPAN + 0.5, 0, 1);
        texData[(row + hx) * 4] = Math.round(norm * 255);
      }
    }
    urbanMaskTex.needsUpdate = true;
  }

  // 2) Continuous lower asphalt road base disc at avgRoadY + smooth Diag. 66 hillside elevation
  const flatBaseMesh = new THREE.Mesh(
    createSubdividedTerrainDiscGeometry(mapRadius * 0.988, mapCenter),
    createFlatDiscMaterial({
      layerRole: "base",
      urbanMaskTex,
      mapCenter,
      mapSize,
      mapRadius,
      stoneMaps,
      useExactCurbSdf: hasExactCurbSdf,
    })
  );
  flatBaseMesh.name = "flatBaseRoadDisc";
  flatBaseMesh.position.set(mapCenter.x, avgRoadY, mapCenter.z);
  flatBaseMesh.receiveShadow = true;
  flatBaseMesh.castShadow = false;
  stack.push(flatBaseMesh);

  if (vectorResult.geometry) {
    const topMat = createFlatDiscMaterial({
      layerRole: "vectorTop",
      urbanMaskTex,
      mapCenter,
      mapSize,
      mapRadius,
      stoneMaps,
      useExactCurbSdf: hasExactCurbSdf,
    });
    const wallMat = createFlatDiscMaterial({
      layerRole: "curbWall",
      urbanMaskTex,
      mapCenter,
      mapSize,
      mapRadius,
      stoneMaps,
      useExactCurbSdf: hasExactCurbSdf,
    });
    const vectorSidewalkMesh = new THREE.Mesh(vectorResult.geometry, [topMat, wallMat]);
    vectorSidewalkMesh.name = "vectorExtrudedSidewalkBlocks";
    vectorSidewalkMesh.position.set(0, avgRoadY + vectorResult.yOffsetFromRoad, 0);
    vectorSidewalkMesh.receiveShadow = true;
    // Curbs are only ~2.6 cm tall: skip shadow casting on all devices to avoid wasted terrain shadow tris
    vectorSidewalkMesh.castShadow = false;
    vectorSidewalkMesh.raycast = noRaycast;
    stack.push(vectorSidewalkMesh);
    return {
      flatDiscMeshes: stack,
      sampleCurbSignedDist: vectorResult.sampleCurbSignedDist || null,
    };
  }

  // Fallback only if vector extrusion could not build polygons
  const flatRaisedMesh = new THREE.Mesh(
    createSubdividedTerrainDiscGeometry(mapRadius * 0.962, mapCenter),
    createFlatDiscMaterial({
      layerRole: "raised",
      urbanMaskTex,
      mapCenter,
      mapSize,
      mapRadius,
      stoneMaps,
      useExactCurbSdf: false,
    })
  );
  flatRaisedMesh.name = "flatRaisedSidewalkParkDisc";
  flatRaisedMesh.position.set(mapCenter.x, sidewalkY, mapCenter.z);
  flatRaisedMesh.receiveShadow = true;
  flatRaisedMesh.castShadow = false;
  flatRaisedMesh.raycast = noRaycast;
  stack.push(flatRaisedMesh);

  return { flatDiscMeshes: stack, sampleCurbSignedDist: null };
}

export function applyTerrainSemanticColoring(
  obj,
  { mapCenter, mapSize, isInAnyPark, pointInTri2D, parkGrid, roadGrid, recoveredLotGrid = null, obstacleGrid = null }
) {
  const cPlaque = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.plinths.darkConcrete));
  const cUrbanOuter = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.nature.grassDark));
  const cWallCream = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.walls.cream));
  const cWallSand = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.walls.sand));
  const cWallPeach = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.walls.peach));
  const cWallMint = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.walls.mint));
  const cRoofTerracotta = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.roofs.terracotta));
  const cRoofBrick = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.roofs.brick));
  const cRoofGreen = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.roofs.olive));
  const cRoofBrown = new THREE.Color(clampAlbedoHex(WORLD_PALETTE.roofs.brown));
  const cRoofOchre = new THREE.Color(clampAlbedoHex(0xa86b34));
  const tmp = new THREE.Color();
  const vCol = new THREE.Color();
  const stoneMaps = getStoneMasonryMaps();
  const stuccoMaps = getStuccoFacadeMaps();

  const pMinX = mapCenter.x - mapSize.x * 0.5;
  const pMinZ = mapCenter.z - mapSize.z * 0.5;
  const pScaleX = (NAV_RES - 1) / Math.max(mapSize.x, 1e-4);
  const pScaleZ = (NAV_RES - 1) / Math.max(mapSize.z, 1e-4);
  const mapRadius = Math.min(mapSize.x, mapSize.z) * 0.5;

  const isParkPoint = (wx, wz) => {
    if (isInAnyPark && isInAnyPark(wx, wz)) return true;
    if (!parkGrid) return false;
    const gx = Math.max(0, Math.min(NAV_RES - 1, Math.floor((wx - pMinX) * pScaleX)));
    const gz = Math.max(0, Math.min(NAV_RES - 1, Math.floor((wz - pMinZ) * pScaleZ)));
    return parkGrid[gz * NAV_RES + gx] === 1;
  };

  // Pass 0: Measure horizontal street elevation from the untouched GLB mesh
  const roadYSamples = [];
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const pe1 = new THREE.Vector3();
  const pe2 = new THREE.Vector3();
  const pNorm = new THREE.Vector3();

  obj.traverse((child) => {
    if (!child.isMesh) return;
    const posAttr = child.geometry?.attributes?.position;
    if (!posAttr) return;
    for (let i = 0; i < posAttr.count; i += 3) {
      if (i + 2 >= posAttr.count) break;
      p0.fromBufferAttribute(posAttr, i).applyMatrix4(child.matrixWorld);
      p1.fromBufferAttribute(posAttr, i + 1).applyMatrix4(child.matrixWorld);
      p2.fromBufferAttribute(posAttr, i + 2).applyMatrix4(child.matrixWorld);
      const cy = (p0.y + p1.y + p2.y) / 3;
      if (cy < ROAD_MIN_Y || cy > OBSTACLE_HEIGHT_THRESHOLD) continue;
      const cx = (p0.x + p1.x + p2.x) / 3;
      const cz = (p0.z + p1.z + p2.z) / 3;
      if (isParkPoint(cx, cz)) continue;
      pe1.subVectors(p1, p0);
      pe2.subVectors(p2, p0);
      pNorm.crossVectors(pe1, pe2);
      const nLen = pNorm.length();
      if (nLen > 1e-8 && Math.abs(pNorm.y / nLen) > 0.78) {
        roadYSamples.push(cy);
      }
    }
  });

  let avgRoadY = 1.122;
  let sidewalkY = DEFAULT_SIDEWALK_Y;
  if (roadYSamples.length > 0) {
    roadYSamples.sort((a, b) => a - b);
    const p10RoadY = roadYSamples[Math.floor(roadYSamples.length * 0.10)];
    avgRoadY = THREE.MathUtils.clamp(p10RoadY - 0.008, 1.120, 1.126);
    sidewalkY = avgRoadY + CURB_HEIGHT;
  }

  // Pass 1: Build crisp 1024x1024 uniform-width normalized road SDF & urban mask from untouched GLB + nav grids
  const { urbanMaskTex, sdfField, hiRoad, reclaimedMask, centerlineSegments } = buildHiResUrbanMask(obj, {
    mapCenter,
    mapSize,
    mapRadius,
    isInAnyPark,
    pointInTri2D,
    parkGrid,
    roadGrid,
    recoveredLotGrid,
    obstacleGrid,
  });

  // Synchronize 256x256 roadGrid, recoveredLotGrid & obstacleGrid with the exact normalized uniform streets
  // so traffic lanes, road markings, streetlights, GLB stripping, and procedural houses align 1:1!
  const hiCellWorld = mapSize.x / Math.max(1, HI_MASK_RES - 1);
  if (roadGrid) {
    const hiToNavStep = (HI_MASK_RES - 1) / (NAV_RES - 1);
    for (let gz = 0; gz < NAV_RES; gz++) {
      const hz = Math.min(HI_MASK_RES - 1, Math.round(gz * hiToNavStep));
      const wz = pMinZ + (gz / (NAV_RES - 1)) * mapSize.z;
      const row = gz * NAV_RES;
      for (let gx = 0; gx < NAV_RES; gx++) {
        const hx = Math.min(HI_MASK_RES - 1, Math.round(gx * hiToNavStep));
        const wx = pMinX + (gx / (NAV_RES - 1)) * mapSize.x;
        const idx = row + gx;
        const hIdx = hz * HI_MASK_RES + hx;
        const wasRoad = roadGrid[idx] === 1;
        const inChurchMiniPark = isInChurchMiniPark(wx, wz, 0.0);
        const inOkayama = isInOkayamaPark(wx, wz, 0.0);
        const inClavelones = isInClavelonesPark(wx, wz, 0.0);
        const inSaucitos = isInSauquitosPark(wx, wz, 0.0);
        const inArpoza = isInArpozaPark(wx, wz, 0.0);
        const inBosqueTres = isInBosqueTresPark(wx, wz, 0.0);
        const inAv66bPocket = isInAv66bPocketPark(wx, wz, 0.0);
        const inWestPockets = isInWestPocketParks(wx, wz, 0.0);
        const inLosDoradosPark = isInLosDoradosPark(wx, wz, 0.0);
        const inParqueBamboo = isInParqueBamboo(wx, wz, 0.0);
        const inDiag66Island = isInDiag66MedianIsland(wx, wz, 0.0);
        const inRuta207WestBank = isInRuta207WestMaleza(wx, wz, 0.0);
        const inTiribiTrail = isInScoutRiverAccessTrail(wx, wz, 0.0);
        const inTiribiBank = isInTiribiRiverCorridor(wx, wz, 0.0);
        const inTiribiWater = isInTiribiWater(wx, wz, 0.0);
        const isNowRoad =
          hiRoad[hIdx] === 1 &&
          !isInCentralPark(wx, wz) &&
          !isInChurchLot(wx, wz, 0.0) &&
          !inChurchMiniPark &&
          !inOkayama &&
          !inClavelones &&
          !inSaucitos &&
          !inArpoza &&
          !inBosqueTres &&
          !inAv66bPocket &&
          !inWestPockets &&
          !inLosDoradosPark &&
          !inParqueBamboo &&
          !inDiag66Island &&
          !inRuta207WestBank;

        roadGrid[idx] = isNowRoad ? 1 : 0;
        if ((inChurchMiniPark || inOkayama || inClavelones || inSaucitos || inArpoza || inBosqueTres || inAv66bPocket || inWestPockets || inLosDoradosPark || inParqueBamboo || inRuta207WestBank || inTiribiTrail) && parkGrid) {
          parkGrid[idx] = 1;
          if (obstacleGrid) obstacleGrid[idx] = 0;
          if (recoveredLotGrid) recoveredLotGrid[idx] = 0;
        } else if (inTiribiBank && !isNowRoad) {
          if (parkGrid) parkGrid[idx] = 1;
          if (obstacleGrid && !inTiribiWater) obstacleGrid[idx] = 0;
          if (recoveredLotGrid) recoveredLotGrid[idx] = 0;
        } else if (isNowRoad) {
          if (obstacleGrid) obstacleGrid[idx] = 0;
          if (parkGrid && !isInCentralPark(wx, wz)) parkGrid[idx] = 0;
          if (recoveredLotGrid) recoveredLotGrid[idx] = 0;
        } else if ((wasRoad || reclaimedMask[hIdx] === 1) && !isInCentralPark(wx, wz) && !(parkGrid && parkGrid[idx] === 1)) {
          if (recoveredLotGrid) recoveredLotGrid[idx] = 1;
          if (obstacleGrid) obstacleGrid[idx] = 0;
        }
      }
    }
  }

  const sampleNormRoadSdfWorld = (wx, wz) => {
    const hx = Math.max(0, Math.min(HI_MASK_RES - 1, Math.round(((wx - pMinX) / Math.max(mapSize.x, 1e-4)) * (HI_MASK_RES - 1))));
    const hz = Math.max(0, Math.min(HI_MASK_RES - 1, Math.round(((wz - pMinZ) / Math.max(mapSize.z, 1e-4)) * (HI_MASK_RES - 1))));
    return sdfField[hz * HI_MASK_RES + hx] * hiCellWorld;
  };

  let churchPeakPos = null;
  const extractedTreeSpots = [];
  const extractedBucket = new Set();
  const recordExtractedTree = (x, z, inPark, onBlvd) => {
    const bx = Math.round(x / 0.55);
    const bz = Math.round(z / 0.55);
    const key = `${bx},${bz}`;
    if (extractedBucket.has(key)) return;
    extractedBucket.add(key);
    extractedTreeSpots.push({ x, z, inPark, onBlvd });
  };

  // Pass 2: Strip ALL irregular low ground/curb/sidewalk/park triangles & giant bridge/roof shards from GLB,
  // keeping ONLY the outer plaque rim and intact compact GLB buildings!
  // Rebuild obstacleGrid strictly from surviving GLB buildings so stripped wedges leave ZERO ghost obstacles!
  if (obstacleGrid) {
    obstacleGrid.fill(0);
  }
  obj.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = false;
    child.receiveShadow = true;

    const geom = child.geometry;
    geom.computeVertexNormals();
    const posAttr = geom.attributes.position;
    const normAttr = geom.attributes.normal;
    const maxVerts = posAttr.count;
    const keptPositions = new Float32Array(maxVerts * 3);
    const keptColors = new Float32Array(maxVerts * 3);
    const keptUvs = new Float32Array(maxVerts * 2);
    let keptVerts = 0;
    const worldV0 = new THREE.Vector3();
    const worldV1 = new THREE.Vector3();
    const worldV2 = new THREE.Vector3();
    const localTmp = new THREE.Vector3();
    const invWorld = child.matrixWorld.clone().invert();
    const edge1 = new THREE.Vector3();
    const edge2 = new THREE.Vector3();
    const faceNormal = new THREE.Vector3();
    let geometryModified = false;

    const isRoadOrBlvdPoint = (wx, wz) => {
      if (isOnBoulevard(wx, wz, 0.90)) return true;
      if (!roadGrid) return false;
      const gx = Math.max(0, Math.min(NAV_RES - 1, Math.floor((wx - pMinX) * pScaleX)));
      const gz = Math.max(0, Math.min(NAV_RES - 1, Math.floor((wz - pMinZ) * pScaleZ)));
      return roadGrid[gz * NAV_RES + gx] === 1;
    };

    for (let i = 0; i < posAttr.count; i += 3) {
      if (i + 2 >= posAttr.count) break;
      worldV0.fromBufferAttribute(posAttr, i).applyMatrix4(child.matrixWorld);
      worldV1.fromBufferAttribute(posAttr, i + 1).applyMatrix4(child.matrixWorld);
      worldV2.fromBufferAttribute(posAttr, i + 2).applyMatrix4(child.matrixWorld);

      const cx = (worldV0.x + worldV1.x + worldV2.x) / 3;
      const cy = (worldV0.y + worldV1.y + worldV2.y) / 3;
      const cz = (worldV0.z + worldV1.z + worldV2.z) / 3;
      const triMaxY = Math.max(worldV0.y, worldV1.y, worldV2.y);
      const rCenter = Math.hypot(cx - mapCenter.x, cz - mapCenter.z);

      edge1.subVectors(worldV1, worldV0);
      edge2.subVectors(worldV2, worldV0);
      faceNormal.crossVectors(edge1, edge2);
      const nLen = faceNormal.length();
      const worldUpDot = nLen > 1e-8 ? Math.abs(faceNormal.y / nLen) : 1;
      const origUpDot = normAttr
        ? (Math.abs(normAttr.getY(i)) +
            Math.abs(normAttr.getY(i + 1)) +
            Math.abs(normAttr.getY(i + 2))) /
          3
        : worldUpDot;

      const inPark = isParkPoint(cx, cz);
      const onBlvd = isOnBoulevard(cx, cz, 0.84);
      const cgx = Math.max(0, Math.min(NAV_RES - 1, Math.floor((cx - pMinX) * pScaleX)));
      const cgz = Math.max(0, Math.min(NAV_RES - 1, Math.floor((cz - pMinZ) * pScaleZ)));
      const cIdx = cgz * NAV_RES + cgx;
      const triOnHealedRoad = Boolean(roadGrid && roadGrid[cIdx] === 1);
      const inRecoveredLot = Boolean(recoveredLotGrid && recoveredLotGrid[cIdx] === 1);

      const triSpanXZ = Math.max(
        Math.abs(worldV1.x - worldV0.x),
        Math.abs(worldV2.x - worldV0.x),
        Math.abs(worldV1.z - worldV0.z),
        Math.abs(worldV2.z - worldV0.z)
      );
      const isTreeTrunkFacet =
        worldUpDot <= 0.10 &&
        triSpanXZ < 0.26 &&
        triMaxY > OBSTACLE_HEIGHT_THRESHOLD - 0.04 &&
        cy >= ROAD_MIN_Y - 0.12 &&
        cy < 1.56 &&
        (inPark || onBlvd || triSpanXZ < 0.21 || origUpDot > 0.14);

      const isChurchZone =
        isInChurchLot(cx, cz, 0.20) ||
        isInClavelonesPark(cx, cz, 0.08) ||
        isInSauquitosPark(cx, cz, 0.08) ||
        isInArpozaPark(cx, cz, 0.08) ||
        isInBosqueTresPark(cx, cz, 0.08) ||
        isInAv66bPocketPark(cx, cz, 0.08) ||
        isInWestPocketParks(cx, cz, 0.08) ||
        isInBulevarEndLandmark(cx, cz, 0.10) ||
        isInPeriSanAntonio(cx, cz, 0.12) ||
        isInImpactGlobalLot(cx, cz, 0.12) ||
        isInLosDoradosPark(cx, cz, 0.12) ||
        isInParqueBamboo(cx, cz, 0.10) ||
        isInDiag66EastGreenBlock(cx, cz, 0.10) ||
        isInLosDoradosSalonPlazaZone(cx, cz, 0.06) ||
        isInLosDoradosSolidWall(cx, cz, 0.12) ||
        isInEastSouthCommercialFrontage(cx, cz, 0.12) ||
        isInTiribiClearedZone(cx, cz, 0.30) ||
        isInTiribiClearedZone(worldV0.x, worldV0.z, 0.24) ||
        isInTiribiClearedZone(worldV1.x, worldV1.z, 0.24) ||
        isInTiribiClearedZone(worldV2.x, worldV2.z, 0.24) ||
        isInTiribiTributaryCorridor(cx, cz, 0.18) ||
        isInTiribiWater(cx, cz, 0.38) ||
        isInTiribiTributaryWater(cx, cz, 0.24) ||
        isInTiribiWater(worldV0.x, worldV0.z, 0.32) ||
        isInTiribiWater(worldV1.x, worldV1.z, 0.32) ||
        isInTiribiWater(worldV2.x, worldV2.z, 0.32) ||
        isInTiribiTributaryWater(worldV0.x, worldV0.z, 0.20) ||
        isInTiribiTributaryWater(worldV1.x, worldV1.z, 0.20) ||
        isInTiribiTributaryWater(worldV2.x, worldV2.z, 0.20);
      const inOriginalParkPlancheBox =
        inPark && cx >= -4.98 && cx <= -4.20 && cz >= -2.26 && cz <= -1.06;
      const isOldParkConeOrWall =
        inPark &&
        !isChurchZone &&
        ((triMaxY > 1.225 && !inOriginalParkPlancheBox) ||
          (worldUpDot <= 0.65 && cy > 0.80));
      const isRecoveredPoint = (wx, wz) => {
        if (!recoveredLotGrid) return false;
        const gx = Math.max(0, Math.min(NAV_RES - 1, Math.floor((wx - pMinX) * pScaleX)));
        const gz = Math.max(0, Math.min(NAV_RES - 1, Math.floor((wz - pMinZ) * pScaleZ)));
        return recoveredLotGrid[gz * NAV_RES + gx] === 1;
      };
      const triAreaXZ =
        0.5 *
        Math.abs(
          (worldV1.x - worldV0.x) * (worldV2.z - worldV0.z) -
            (worldV2.x - worldV0.x) * (worldV1.z - worldV0.z)
        );
      const isOnNormalizedStreet = (wx, wz, pad = 0.19) => sampleNormRoadSdfWorld(wx, wz) < pad;
      const mid01x = (worldV0.x + worldV1.x) * 0.5;
      const mid01z = (worldV0.z + worldV1.z) * 0.5;
      const mid12x = (worldV1.x + worldV2.x) * 0.5;
      const mid12z = (worldV1.z + worldV2.z) * 0.5;
      const mid20x = (worldV2.x + worldV0.x) * 0.5;
      const mid20z = (worldV2.z + worldV0.z) * 0.5;
      const isBlvdEncroachingWedge =
        !isChurchZone &&
        cy > OBSTACLE_HEIGHT_THRESHOLD - 0.05 &&
        triMaxY > OBSTACLE_HEIGHT_THRESHOLD &&
        (
          isOnBoulevard(cx, cz, 1.05) ||
          isOnBoulevard(worldV0.x, worldV0.z, 1.05) ||
          isOnBoulevard(worldV1.x, worldV1.z, 1.05) ||
          isOnBoulevard(worldV2.x, worldV2.z, 1.05) ||
          triOnHealedRoad ||
          inRecoveredLot ||
          isOnNormalizedStreet(cx, cz, 0.20) ||
          isOnNormalizedStreet(worldV0.x, worldV0.z, 0.19) ||
          isOnNormalizedStreet(worldV1.x, worldV1.z, 0.19) ||
          isOnNormalizedStreet(worldV2.x, worldV2.z, 0.19) ||
          isOnNormalizedStreet(mid01x, mid01z, 0.18) ||
          isOnNormalizedStreet(mid12x, mid12z, 0.18) ||
          isOnNormalizedStreet(mid20x, mid20z, 0.18) ||
          isRecoveredPoint(worldV0.x, worldV0.z) ||
          isRecoveredPoint(worldV1.x, worldV1.z) ||
          isRecoveredPoint(worldV2.x, worldV2.z)
        );
      const midOnRoadOrBlvd =
        triSpanXZ > 0.72 &&
        (isRoadOrBlvdPoint(mid01x, mid01z) ||
          isRoadOrBlvdPoint(mid12x, mid12z) ||
          isRoadOrBlvdPoint(mid20x, mid20z));

      const strip = shouldStripGlbTriangle({
        cx,
        cy,
        cz,
        triMaxY,
        triSpanXZ,
        triAreaXZ,
        worldUpDot,
        rCenter,
        mapRadius,
        inPark,
        onBlvd,
        isTreeTrunkFacet,
        isOldParkConeOrWall,
        isBlvdEncroachingWedge,
        isChurchZone,
        midOnRoadOrBlvd,
      });

      if (strip) {
        const isOldBlockyTree =
          !isChurchZone &&
          (isTreeTrunkFacet ||
            (cy > OBSTACLE_HEIGHT_THRESHOLD &&
              (inPark || onBlvd || (worldUpDot > 0.12 && worldUpDot < 0.84))));
        if (isOldBlockyTree) {
          recordExtractedTree(cx, cz, inPark, onBlvd);
        }
        // Compact out stripped coarse ground/tree/shard triangle instead of keeping degenerate geometry
        geometryModified = true;
        continue;
      }

      const verts = [worldV0, worldV1, worldV2];
      // Seat intact GLB buildings cleanly on flat raised sidewalkY = 1.148 (+ Diag. 66 hill offset) & stamp into rebuilt obstacleGrid
      if (cy > OBSTACLE_HEIGHT_THRESHOLD) {
        const triElev = getDiag66ElevationOffset(cx, cz);
        for (let k = 0; k < 3; k++) {
          const v = verts[k];
          const outIdx = (keptVerts + k) * 3;
          if (triElev > 1e-4) {
            v.y = Math.max(v.y, sidewalkY) + triElev;
            localTmp.copy(v).applyMatrix4(invWorld);
            keptPositions[outIdx] = localTmp.x;
            keptPositions[outIdx + 1] = localTmp.y;
            keptPositions[outIdx + 2] = localTmp.z;
            geometryModified = true;
          } else if (v.y >= 0.80 && v.y < sidewalkY) {
            v.y = sidewalkY;
            localTmp.copy(v).applyMatrix4(invWorld);
            keptPositions[outIdx] = localTmp.x;
            keptPositions[outIdx + 1] = localTmp.y;
            keptPositions[outIdx + 2] = localTmp.z;
            geometryModified = true;
          } else {
            keptPositions[outIdx] = posAttr.getX(i + k);
            keptPositions[outIdx + 1] = posAttr.getY(i + k);
            keptPositions[outIdx + 2] = posAttr.getZ(i + k);
          }
        }
        if (obstacleGrid && triMaxY > OBSTACLE_HEIGHT_THRESHOLD) {
          const g0x = (worldV0.x - pMinX) * pScaleX;
          const g0z = (worldV0.z - pMinZ) * pScaleZ;
          const g1x = (worldV1.x - pMinX) * pScaleX;
          const g1z = (worldV1.z - pMinZ) * pScaleZ;
          const g2x = (worldV2.x - pMinX) * pScaleX;
          const g2z = (worldV2.z - pMinZ) * pScaleZ;
          const minGx = Math.max(0, Math.floor(Math.min(g0x, g1x, g2x)));
          const maxGx = Math.min(NAV_RES - 1, Math.ceil(Math.max(g0x, g1x, g2x)));
          const minGz = Math.max(0, Math.floor(Math.min(g0z, g1z, g2z)));
          const maxGz = Math.min(NAV_RES - 1, Math.ceil(Math.max(g0z, g1z, g2z)));
          const smallTri = maxGx - minGx <= 1 && maxGz - minGz <= 1;
          for (let gz = minGz; gz <= maxGz; gz++) {
            for (let gx = minGx; gx <= maxGx; gx++) {
              if (!smallTri && pointInTri2D && !pointInTri2D(gx + 0.5, gz + 0.5, g0x, g0z, g1x, g1z, g2x, g2z)) {
                continue;
              }
              const oIdx = gz * NAV_RES + gx;
              if (!(roadGrid && roadGrid[oIdx] === 1) && !(parkGrid && parkGrid[oIdx] === 1)) {
                obstacleGrid[oIdx] = 1;
              }
            }
          }
        }
      } else {
        for (let k = 0; k < 3; k++) {
          const outIdx = (keptVerts + k) * 3;
          keptPositions[outIdx] = posAttr.getX(i + k);
          keptPositions[outIdx + 1] = posAttr.getY(i + k);
          keptPositions[outIdx + 2] = posAttr.getZ(i + k);
        }
      }

      const isGlbBuilding = cy > OBSTACLE_HEIGHT_THRESHOLD;
      const isGlbWall = isGlbBuilding && worldUpDot <= 0.25;
      const triBaseY = sidewalkY + (isGlbBuilding ? getDiag66ElevationOffset(cx, cz) : 0);
      const blockHash = Math.abs(
        Math.sin(Math.floor(cx * 0.35) * 12.9898 + Math.floor(cz * 0.35) * 78.233)
      );

      if (cy < 0.72) {
        tmp.copy(cPlaque);
      } else if (!isGlbBuilding) {
        tmp.copy(rCenter > mapRadius * 0.94 ? cUrbanOuter : cPlaque);
      } else if (isGlbWall) {
        if (blockHash < 0.36) tmp.copy(cWallCream);
        else if (blockHash < 0.64) tmp.copy(cWallSand);
        else if (blockHash < 0.84) tmp.copy(cWallPeach);
        else tmp.copy(cWallMint);
      } else {
        if (blockHash < 0.32) tmp.copy(cRoofTerracotta);
        else if (blockHash < 0.54) tmp.copy(cRoofBrick);
        else if (blockHash < 0.74) tmp.copy(cRoofGreen);
        else if (blockHash < 0.88) tmp.copy(cRoofBrown);
        else tmp.copy(cRoofOchre);
      }

      for (let k = 0; k < 3; k++) {
        const v = verts[k];
        const uvIdx = (keptVerts + k) * 2;
        keptUvs[uvIdx] = v.x * 0.22;
        keptUvs[uvIdx + 1] = v.z * 0.22;
        vCol.copy(tmp);
        if (isGlbWall) {
          // Baked vertical contact AO gradient so surviving GLB walls ground cleanly even without shadows on mobile
          const hNorm = THREE.MathUtils.clamp((v.y - triBaseY) / 0.42, 0, 1);
          const ao = 0.76 + 0.27 * Math.sqrt(hNorm);
          vCol.r *= ao * (0.95 + 0.05 * hNorm);
          vCol.g *= ao * (0.97 + 0.03 * hNorm);
          vCol.b *= ao * (1.03 - 0.03 * hNorm);
        } else if (isGlbBuilding) {
          vCol.multiplyScalar(1.04);
        }
        const colIdx = (keptVerts + k) * 3;
        keptColors[colIdx] = Math.min(1, vCol.r);
        keptColors[colIdx + 1] = Math.min(1, vCol.g);
        keptColors[colIdx + 2] = Math.min(1, vCol.b);
      }
      keptVerts += 3;
    }

    const finalPositions = keptVerts < maxVerts ? keptPositions.slice(0, keptVerts * 3) : keptPositions;
    const finalColors = keptVerts < maxVerts ? keptColors.slice(0, keptVerts * 3) : keptColors;
    const finalUvs = keptVerts < maxVerts ? keptUvs.slice(0, keptVerts * 2) : keptUvs;

    if (keptVerts < maxVerts) {
      for (const attrName of Object.keys(geom.attributes)) {
        if (attrName !== "position") {
          geom.deleteAttribute(attrName);
        }
      }
      geom.setAttribute("position", new THREE.BufferAttribute(finalPositions, 3));
      geom.computeVertexNormals();
      geom.computeBoundingBox();
      geom.computeBoundingSphere();
    } else if (geometryModified) {
      geom.setAttribute("position", new THREE.BufferAttribute(finalPositions, 3));
      geom.computeVertexNormals();
      geom.computeBoundingBox();
      geom.computeBoundingSphere();
    }
    geom.setAttribute("color", new THREE.BufferAttribute(finalColors, 3));
    geom.setAttribute("uv", new THREE.BufferAttribute(finalUvs, 2));

    const prevMaterial = child.material;
    child.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      bumpMap: stuccoMaps.bumpMap || stoneMaps.bumpMap || null,
      bumpScale: 0.0055,
      roughness: 0.87,
      metalness: 0.02,
      envMapIntensity: 0.16,
    });
    // Release the original GLTF material(s); textures are left alone (shared/cached elsewhere)
    if (Array.isArray(prevMaterial)) {
      prevMaterial.forEach((m) => m && m.dispose && m.dispose());
    } else if (prevMaterial && prevMaterial.dispose) {
      prevMaterial.dispose();
    }
  });

  const { flatDiscMeshes, sampleCurbSignedDist } = createFlatTerrainStack({
    mapCenter,
    mapSize,
    mapRadius,
    avgRoadY,
    sidewalkY,
    urbanMaskTex,
    sdfField,
    stoneMaps,
  });

  return {
    churchPeakPos,
    avgRoadY,
    sidewalkY,
    extractedTreeSpots,
    flatDiscMeshes,
    sampleCurbSignedDist,
    centerlineSegments,
  };
}

// Keep every street & park 100% open for walking (no stretched house edge or OBJ tree pinching a street!)
export function clearRoadAndParkObstacles(roadGrid, parkGrid, obstacleGrid) {
  for (let idx = 0; idx < NAV_RES * NAV_RES; idx++) {
    if (roadGrid[idx] === 1 || parkGrid[idx] === 1) {
      obstacleGrid[idx] = 0;
    }
  }
}

export function computeGlbRetryDelayMs(attempt, retryAfterHeader = null) {
  if (retryAfterHeader !== null && retryAfterHeader !== undefined) {
    const secs = Number(retryAfterHeader);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(8000, Math.max(500, Math.round(secs * 1000)));
    }
  }
  const idx = Math.max(0, Math.floor(Number(attempt) || 0));
  const schedule = [1200, 2600, 4800, 7000];
  return schedule[Math.min(idx, schedule.length - 1)];
}

async function fetchGlbArrayBufferWithRetry(url, onProgress, maxAttempts = 4) {
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await fetch(url, { credentials: "same-origin" });
      if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
        const delayMs = computeGlbRetryDelayMs(attempt, res.headers?.get?.("retry-after"));
        lastErr = new Error(`HTTP ${res.status}`);
        if (attempt < maxAttempts - 1) {
          if (typeof onProgress === "function") {
            onProgress({
              loaded: 0,
              total: 2566880,
              percent: 12,
              retrying: true,
              status: res.status,
            });
          }
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        throw lastErr;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const contentLength = Number(res.headers?.get?.("content-length")) || 2566880;
      if (res.body && typeof res.body.getReader === "function") {
        const reader = res.body.getReader();
        const chunks = [];
        let loaded = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength) {
            chunks.push(value);
            loaded += value.byteLength;
            if (typeof onProgress === "function") {
              const percent = Math.min(90, Math.round((loaded / Math.max(contentLength, loaded)) * 90));
              onProgress({
                loaded,
                total: Math.max(contentLength, loaded),
                percent: Math.max(12, percent),
              });
            }
          }
        }
        const merged = new Uint8Array(loaded);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        return merged.buffer;
      }

      const buf = await res.arrayBuffer();
      if (typeof onProgress === "function") {
        onProgress({ loaded: buf.byteLength, total: buf.byteLength, percent: 90 });
      }
      return buf;
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts - 1) {
        const delayMs = computeGlbRetryDelayMs(attempt);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
    }
  }
  throw lastErr || new Error("No se pudo descargar el modelo 3D GLB");
}

// --- LOAD 3D MAP MODEL (700m x 700m EL BOSQUE + NEIGHBORHOOD) ---
export function loadTerrainModel({
  scene,
  modelUrl = "./assets/el_bosque.glb",
  buildNavigationGrid,
  getNavData = null,
  isInAnyPark,
  pointInTri2D,
  parkGrid,
  roadGrid,
  syncSidewalkHeights = null,
  onProgress = null,
  onLoaded = null,
  onError = null,
}) {
  const loader = new GLTFLoader();

  const handleError = (err) => {
    console.error("[terrainLoader] Error al cargar o procesar el modelo 3D GLB:", err);
    if (typeof onError === "function") {
      onError(err);
    }
  };

  const handleParsed = (gltf) => {
    try {
      if (!gltf || !gltf.scene) {
        throw new Error("GLB vacío o inválido");
      }
      const obj = gltf.scene;
      obj.traverse((c) => {
        if (c.isMesh && c.geometry?.index) {
          const indexedGeometry = c.geometry;
          c.geometry = indexedGeometry.toNonIndexed();
          indexedGeometry.dispose();
        }
      });
      const terrainInfo = normalizeTerrainObject(obj, MAP_WORLD_SIZE);

      // Build fast O(1) collision, road, park-cluster & street-height grid FIRST from untouched GLB
      const builtNav =
        typeof buildNavigationGrid === "function"
          ? buildNavigationGrid(obj, terrainInfo)
          : null;
      const navData = typeof getNavData === "function" ? getNavData() : builtNav || {};

      const {
        churchPeakPos,
        avgRoadY,
        sidewalkY,
        extractedTreeSpots,
        flatDiscMeshes,
        sampleCurbSignedDist,
      } = applyTerrainSemanticColoring(obj, {
        mapCenter: terrainInfo.mapCenter,
        mapSize: terrainInfo.mapSize,
        isInAnyPark: navData.isInAnyPark || isInAnyPark,
        pointInTri2D: navData.pointInTri2D || pointInTri2D,
        parkGrid: navData.parkGrid || parkGrid,
        roadGrid: navData.roadGrid || roadGrid,
        recoveredLotGrid: navData.recoveredLotGrid || null,
        obstacleGrid: navData.obstacleGrid || null,
      });

      // Synchronize groundHeightGrid with the exact 3D flat asphalt roads & raised concrete sidewalks/parks
      if (typeof syncSidewalkHeights === "function" && navData.groundHeightGrid) {
        syncSidewalkHeights(
          navData.groundHeightGrid,
          navData.roadGrid || roadGrid,
          navData.parkGrid || parkGrid,
          avgRoadY,
          sidewalkY,
          NAV_RES,
          {
            sampleCurbSignedDist,
            mapCenter: terrainInfo.mapCenter,
            mapSize: terrainInfo.mapSize,
          }
        );
      }

      // Wrap GLB buildings/plaque AND the world-space flat base/curb/sidewalk discs in one terrainMeshRoot group
      const worldTerrainGroup = new THREE.Group();
      worldTerrainGroup.name = "worldTerrainGroup";
      worldTerrainGroup.name = "worldTerrainGroup";
      worldTerrainGroup.add(obj);
      if (Array.isArray(flatDiscMeshes)) {
        for (const mesh of flatDiscMeshes) {
          worldTerrainGroup.add(mesh);
        }
      }

      const underPlate = new THREE.Mesh(
        new THREE.CircleGeometry(terrainInfo.mapRadius * 0.975, 48).rotateX(-Math.PI * 0.5),
        new THREE.MeshStandardMaterial({ color: 0x222830, roughness: 0.98, metalness: 0.0 })
      );
      underPlate.position.set(terrainInfo.mapCenter.x, avgRoadY - 0.90, terrainInfo.mapCenter.z);
      underPlate.receiveShadow = true;
      underPlate.castShadow = false;
      worldTerrainGroup.add(underPlate);

      // Ensure every mesh under worldTerrainGroup receives shadows without casting self-shadows
      worldTerrainGroup.traverse((node) => {
        if (!node || !node.isMesh) return;
        node.receiveShadow = true;
        node.castShadow = false;
      });

      if (scene) {
        scene.add(worldTerrainGroup);
      }

      if (typeof onLoaded === "function") {
        onLoaded({
          ...terrainInfo,
          terrainMeshRoot: worldTerrainGroup,
          churchPeakPos,
          avgRoadY,
          sidewalkY,
          extractedTreeSpots,
          sampleCurbSignedDist,
        });
      }
    } catch (err) {
      handleError(err);
    }
  };

  fetchGlbArrayBufferWithRetry(modelUrl, onProgress, 4)
    .then((buffer) => {
      loader.parse(buffer, "", handleParsed, handleError);
    })
    .catch((err) => {
      handleError(err);
    });

  return loader;
}
