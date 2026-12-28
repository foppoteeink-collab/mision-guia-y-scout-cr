import * as THREE from "three";
import {
  DEFAULT_GROUND_Y,
  DEFAULT_SIDEWALK_Y,
  NAV_RES,
  OBSTACLE_HEIGHT_THRESHOLD,
  ROAD_MIN_Y,
} from "../config/constants.js";
import {
  BOULEVARD_END_Z,
  BOULEVARD_MEDIAN_TOP_OFFSET,
  OKAYAMA_PARK_CENTER,
  RUTA_207_HALF_WIDTH,
  getBoulevardCenterX,
  getDiag66ElevationOffset,
  getPlayableBoundaryRadius,
  getRuta207SectorCenterX,
  isInCentralPark,
  isInCentralParkResidentialRing,
  isInAnyNeighborhoodPark,
  isInBoulevardMedian,
  isInChurchLot,
  isInDiag66MedianIsland,
  isInLosDoradosSolidWall,
  isInRuta207WestMaleza,
  isInSouthCommercialSolidWall,
  isInTiribiWaterwayBlocked,
  isOnBoulevard,
  isOnDiag66Bridge,
  isOnAv11TributaryBridge,
  isOnRuta207Bridge,
  isOnScoutTributaryFootbridge,
  isOnWestPedestrianBridge,
} from "./geometry.js";
import { findDirectedBikePath, isPlayerInCrosswalkZone } from "./trafficPlan.js";

export function pointInTri2D(px, pz, ax, az, bx, bz, cx, cz) {
  const v0x = cx - ax;
  const v0z = cz - az;
  const v1x = bx - ax;
  const v1z = bz - az;
  const v2x = px - ax;
  const v2z = pz - az;

  const dot00 = v0x * v0x + v0z * v0z;
  const dot01 = v0x * v1x + v0z * v1z;
  const dot02 = v0x * v2x + v0z * v2z;
  const dot11 = v1x * v1x + v1z * v1z;
  const dot12 = v1x * v2x + v1z * v2z;

  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < 1e-10) return false;
  const inv = 1 / denom;
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  return u >= -0.02 && v >= -0.02 && u + v <= 1.02;
}

// Pure morphological closing for broken single-cell cracks/dips in rasterized streets
export function healRoadGridGaps(roadGrid, obstacleGrid, parkGrid, groundHeightGrid = null, res = NAV_RES, minRoadY = ROAD_MIN_Y - 0.03) {
  const copy = new Uint8Array(roadGrid);
  for (let pass = 0; pass < 2; pass++) {
    const src = pass === 0 ? copy : new Uint8Array(roadGrid);
    for (let gz = 1; gz < res - 1; gz++) {
      for (let gx = 1; gx < res - 1; gx++) {
        const idx = gz * res + gx;
        if (src[idx] === 1 || obstacleGrid[idx] === 1 || parkGrid[idx] === 1) continue;
        if (groundHeightGrid && groundHeightGrid[idx] < minRoadY) continue;

        const n = src[(gz - 1) * res + gx];
        const s = src[(gz + 1) * res + gx];
        const w = src[gz * res + (gx - 1)];
        const e = src[gz * res + (gx + 1)];
        const nw = src[(gz - 1) * res + (gx - 1)];
        const ne = src[(gz - 1) * res + (gx + 1)];
        const sw = src[(gz + 1) * res + (gx - 1)];
        const se = src[(gz + 1) * res + (gx + 1)];
        const count8 = n + s + w + e + nw + ne + sw + se;

        if ((n && s) || (w && e) || count8 >= 5) {
          roadGrid[idx] = 1;
        }
      }
    }
  }
}

/**
 * Morphological opening (erosion -> constrained dilation) that detects wide asphalt "lakes"
 * falsely invading flat urban lots, church atriums, or corner plazas while preserving narrow
 * linear streets and the wide Boulevard Calle 39 roadway intact.
 */
export function pruneAsphaltInvadedLots(
  roadGrid,
  recoveredLotGrid,
  mapCenter,
  mapSize,
  res = NAV_RES,
  erodeRadius = 3
) {
  const total = res * res;
  if (recoveredLotGrid) recoveredLotGrid.fill(0);
  const core = new Uint8Array(total);
  const minX = mapCenter ? mapCenter.x - mapSize.x * 0.5 : 0;
  const minZ = mapCenter ? mapCenter.z - mapSize.z * 0.5 : 0;
  const hasWorld = Boolean(mapCenter && mapSize && mapSize.x > 0 && mapSize.z > 0);

  // Step 1: Erode roadGrid by erodeRadius (a 7x7 solid road square is wider than any real street or normal 4-way intersection!)
  for (let gz = erodeRadius; gz < res - erodeRadius; gz++) {
    const wz = hasWorld ? minZ + (gz / (res - 1)) * mapSize.z : 0;
    for (let gx = erodeRadius; gx < res - erodeRadius; gx++) {
      const idx = gz * res + gx;
      if (roadGrid[idx] !== 1) continue;
      if (hasWorld) {
        const wx = minX + (gx / (res - 1)) * mapSize.x;
        // Never erode Boulevard Calle 39's wide dual-lane roadway
        if (isOnBoulevard(wx, wz, 0.92)) continue;
      }
      let allRoad = true;
      for (let dz = -erodeRadius; dz <= erodeRadius && allRoad; dz++) {
        const row = (gz + dz) * res;
        for (let dx = -erodeRadius; dx <= erodeRadius; dx++) {
          if (roadGrid[row + gx + dx] !== 1) {
            allRoad = false;
            break;
          }
        }
      }
      if (allRoad) core[idx] = 1;
    }
  }

  // Step 2: Dilate blob cores strictly inside roadGrid by (erodeRadius - 1), leaving a clean 1-2 cell perimeter street intact!
  const dilateR = Math.max(1, erodeRadius - 1);
  let recoveredCount = 0;
  for (let gz = 1; gz < res - 1; gz++) {
    const wz = hasWorld ? minZ + (gz / (res - 1)) * mapSize.z : 0;
    for (let gx = 1; gx < res - 1; gx++) {
      const idx = gz * res + gx;
      if (roadGrid[idx] !== 1) continue;
      if (hasWorld) {
        const wx = minX + (gx / (res - 1)) * mapSize.x;
        if (isOnBoulevard(wx, wz, 0.72)) continue;
      }
      let nearCore = false;
      for (let dz = -dilateR; dz <= dilateR && !nearCore; dz++) {
        const nz = gz + dz;
        if (nz < 0 || nz >= res) continue;
        const row = nz * res;
        for (let dx = -dilateR; dx <= dilateR; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= res) continue;
          if (core[row + nx] === 1) {
            nearCore = true;
            break;
          }
        }
      }
      if (nearCore) {
        roadGrid[idx] = 0;
        if (recoveredLotGrid) recoveredLotGrid[idx] = 1;
        recoveredCount++;
      }
    }
  }
  return recoveredCount;
}

// Synchronize groundHeightGrid into the unified 2-level flat world:
// Level 1 (lower): Vehicle roads at avgRoadY (~1.122)
// Level 2 (+3cm flat): ALL sidewalks, residential lots/yards, AND parks at sidewalkY (~1.148)
export function syncSidewalkHeights(
  groundHeightGrid,
  roadGrid,
  parkGrid,
  avgRoadY = 1.122,
  sidewalkY = DEFAULT_SIDEWALK_Y,
  res = NAV_RES,
  exactOpts = null
) {
  const total = res * res;
  const sampleCurbSignedDist = exactOpts && typeof exactOpts.sampleCurbSignedDist === "function"
    ? exactOpts.sampleCurbSignedDist
    : null;
  const mapCenter = exactOpts && exactOpts.mapCenter;
  const mapSize = exactOpts && exactOpts.mapSize;
  const hasExact = Boolean(sampleCurbSignedDist && mapCenter && mapSize && mapSize.x > 0 && mapSize.z > 0);
  const minX = hasExact ? mapCenter.x - mapSize.x * 0.5 : 0;
  const minZ = hasExact ? mapCenter.z - mapSize.z * 0.5 : 0;

  for (let idx = 0; idx < total; idx++) {
    if (hasExact) {
      const gx = idx % res;
      const gz = (idx - gx) / res;
      const wx = minX + (gx / (res - 1)) * mapSize.x;
      const wz = minZ + (gz / (res - 1)) * mapSize.z;
      const isPark = Boolean(parkGrid && parkGrid[idx] === 1);
      groundHeightGrid[idx] = !isPark && sampleCurbSignedDist(wx, wz) < 0 ? avgRoadY : sidewalkY;
    } else if (roadGrid[idx] === 1 && !(parkGrid && parkGrid[idx] === 1)) {
      groundHeightGrid[idx] = avgRoadY;
    } else {
      groundHeightGrid[idx] = sidewalkY;
    }
  }
}

// Seal tiny enclosed dead-end crevices wedged between houses without blocking streets, parks, or curb sidewalks
export function sealEnclosedMicroGaps(obstacleGrid, roadGrid, parkGrid, res = NAV_RES) {
  for (let pass = 0; pass < 2; pass++) {
    const src = new Uint8Array(obstacleGrid);
    for (let gz = 1; gz < res - 1; gz++) {
      for (let gx = 1; gx < res - 1; gx++) {
        const idx = gz * res + gx;
        if (src[idx] === 1 || roadGrid[idx] === 1 || parkGrid[idx] === 1) continue;

        // Always keep street-fronting pedestrian sidewalks 100% open & walkable
        const touchesRoad =
          roadGrid[(gz - 1) * res + gx] === 1 ||
          roadGrid[(gz + 1) * res + gx] === 1 ||
          roadGrid[gz * res + (gx - 1)] === 1 ||
          roadGrid[gz * res + (gx + 1)] === 1;
        if (touchesRoad) continue;

        const n = src[(gz - 1) * res + gx];
        const s = src[(gz + 1) * res + gx];
        const w = src[gz * res + (gx - 1)];
        const e = src[gz * res + (gx + 1)];
        const nw = src[(gz - 1) * res + (gx - 1)];
        const ne = src[(gz - 1) * res + (gx + 1)];
        const sw = src[(gz + 1) * res + (gx - 1)];
        const se = src[(gz + 1) * res + (gx + 1)];
        const count8 = n + s + w + e + nw + ne + sw + se;

        if ((n && s) || (w && e) || count8 >= 6) {
          obstacleGrid[idx] = 1;
        }
      }
    }
  }
}

// Expand detected tree-cluster park seeds across open park lawns while stopping strictly at streets & GLB buildings
export function expandParkLawnSeeds(parkGrid, roadGrid, obstacleGrid, res = NAV_RES, passes = 4) {
  for (let p = 0; p < passes; p++) {
    const src = new Uint8Array(parkGrid);
    for (let gz = 1; gz < res - 1; gz++) {
      for (let gx = 1; gx < res - 1; gx++) {
        const idx = gz * res + gx;
        if (src[idx] === 1 || roadGrid[idx] === 1 || obstacleGrid[idx] === 1) continue;
        if (
          src[(gz - 1) * res + gx] === 1 ||
          src[(gz + 1) * res + gx] === 1 ||
          src[gz * res + (gx - 1)] === 1 ||
          src[gz * res + (gx + 1)] === 1
        ) {
          parkGrid[idx] = 1;
        }
      }
    }
  }
}

// Find the largest unobstructed open park clearing east of the Boulevard (Parque Okayama)
// Uses pole-of-inaccessibility clearance so the landmark NEVER lands on a building or road.
export function findLargestEastParkCenter(
  parkGrid,
  roadGrid,
  obstacleGrid,
  mapCenter,
  mapSize,
  mapRadius,
  res = NAV_RES
) {
  const minX = mapCenter.x - mapSize.x * 0.5;
  const minZ = mapCenter.z - mapSize.z * 0.5;
  const cellSize = mapSize.x / Math.max(1, res - 1);
  const maxR = mapRadius * 0.90;
  const maxCheckCells = Math.max(2, Math.ceil(2.4 / cellSize));
  let best = null;

  for (let gz = 2; gz < res - 2; gz++) {
    const wz = minZ + (gz / (res - 1)) * mapSize.z;
    const minEastX = Math.max(1.5, getBoulevardCenterX(wz) + 0.85);
    for (let gx = 2; gx < res - 2; gx++) {
      const idx = gz * res + gx;
      if (parkGrid[idx] !== 1 || roadGrid[idx] === 1 || obstacleGrid[idx] === 1) continue;
      const wx = minX + (gx / (res - 1)) * mapSize.x;
      if (wx < minEastX || isInCentralPark(wx, wz)) continue;
      if (Math.hypot(wx - mapCenter.x, wz - mapCenter.z) > maxR) continue;

      // Measure exact inscribed clear radius (in cells) free of any obstacle or street
      let clearCells = 0;
      for (let r = 1; r <= maxCheckCells; r++) {
        let ringClear = true;
        for (let dz = -r; dz <= r && ringClear; dz++) {
          const nz = gz + dz;
          if (nz < 1 || nz >= res - 1) {
            ringClear = false;
            break;
          }
          for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
            if (dx * dx + dz * dz > (r + 0.35) * (r + 0.35)) continue;
            const nx = gx + dx;
            if (nx < 1 || nx >= res - 1) {
              ringClear = false;
              break;
            }
            const nIdx = nz * res + nx;
            if (obstacleGrid[nIdx] === 1 || roadGrid[nIdx] === 1 || parkGrid[nIdx] !== 1) {
              ringClear = false;
              break;
            }
          }
        }
        if (!ringClear) break;
        clearCells = r;
      }

      const clearRadius = (clearCells + 0.5) * cellSize;
      if (clearRadius >= 0.72 && (!best || clearRadius > best.clearRadius)) {
        best = {
          x: wx,
          z: wz,
          count: Math.round(Math.PI * clearCells * clearCells),
          radius: clearRadius,
          clearRadius,
        };
      }
    }
  }

  return best;
}

// --- ROUTING SURFACE & WALL-CLEARANCE HELPERS (Pure & Unit-Testable) ---
export const ROUTING_SURFACE = Object.freeze({
  LOT: 0,
  ROAD: 1,
  SIDEWALK: 2,
  PARK: 3,
});

export function normalizeRoutingMode(mode) {
  if (mode === "bike") return "bike";
  if (mode === "sprint" || mode === "jog") return "sprint";
  return "walk";
}

/**
 * Computes per-cell Manhattan distance (0..15) to the nearest blocked cell on an A* grid.
 * 0 = blocked obstacle/perimeter, 1 = immediately hugging a wall/building, >=2 = safe margin.
 */
export function computeWallDistanceGrid(blockedGrid, res) {
  const total = res * res;
  const dist = new Uint8Array(total);
  dist.fill(15);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < total; i++) {
    if (blockedGrid[i] === 1) {
      dist[i] = 0;
      queue[tail++] = i;
    }
  }

  while (head < tail) {
    const cur = queue[head++];
    const nextDist = dist[cur] + 1;
    if (nextDist >= 15) continue;
    const cx = cur % res;
    const cz = (cur - cx) / res;

    if (cx > 0) {
      const ni = cur - 1;
      if (dist[ni] > nextDist) {
        dist[ni] = nextDist;
        queue[tail++] = ni;
      }
    }
    if (cx < res - 1) {
      const ni = cur + 1;
      if (dist[ni] > nextDist) {
        dist[ni] = nextDist;
        queue[tail++] = ni;
      }
    }
    if (cz > 0) {
      const ni = cur - res;
      if (dist[ni] > nextDist) {
        dist[ni] = nextDist;
        queue[tail++] = ni;
      }
    }
    if (cz < res - 1) {
      const ni = cur + res;
      if (dist[ni] > nextDist) {
        dist[ni] = nextDist;
        queue[tail++] = ni;
      }
    }
  }

  return dist;
}

/**
 * Returns the movement cost multiplier (>= 1.0, admissible for octile A* heuristic)
 * for traversing a cell of the given surface type and wall distance in walk/sprint/bike mode.
 */
export function getRoutingCellCost(surface, wallDist, mode = "walk") {
  const m = normalizeRoutingMode(mode);
  let baseCost = 1.0;

  if (m === "bike") {
    if (surface === ROUTING_SURFACE.ROAD) baseCost = 1.0;
    else if (surface === ROUTING_SURFACE.PARK) baseCost = 3.2;
    else if (surface === ROUTING_SURFACE.SIDEWALK) baseCost = 4.2;
    else baseCost = 7.5;

    if (wallDist <= 1) baseCost += 3.2;
    else if (wallDist === 2) baseCost += 0.45;
  } else if (m === "sprint") {
    if (surface === ROUTING_SURFACE.SIDEWALK) baseCost = 1.0;
    else if (surface === ROUTING_SURFACE.PARK) baseCost = 1.1;
    else if (surface === ROUTING_SURFACE.ROAD) baseCost = 8.5;
    else baseCost = 13.0;

    if (wallDist <= 1) baseCost += 2.2;
    else if (wallDist === 2) baseCost += 0.25;
  } else {
    if (surface === ROUTING_SURFACE.SIDEWALK) baseCost = 1.0;
    else if (surface === ROUTING_SURFACE.PARK) baseCost = 1.1;
    else if (surface === ROUTING_SURFACE.ROAD) baseCost = 9.5;
    else baseCost = 14.0;

    if (wallDist <= 1) baseCost += 2.0;
    else if (wallDist === 2) baseCost += 0.2;
  }

  return baseCost;
}

export function createNavigationSystem(options = {}) {
  let mapCenter = options.mapCenter || new THREE.Vector3();
  let mapSize = options.mapSize || new THREE.Vector3();
  let mapRadius = typeof options.mapRadius === "number" ? options.mapRadius : 21;
  const getMapRadius = typeof options.getMapRadius === "function" ? options.getMapRadius : null;

  // Navigation, road, park, recovered-lot & collision grids (O(1) runtime lookups)
  const obstacleGrid = new Uint8Array(NAV_RES * NAV_RES);
  const roadGrid = new Uint8Array(NAV_RES * NAV_RES);
  const parkGrid = new Uint8Array(NAV_RES * NAV_RES);
  const recoveredLotGrid = new Uint8Array(NAV_RES * NAV_RES);
  const groundHeightGrid = new Float32Array(NAV_RES * NAV_RES);
  let navGridReady = false;
  let okayamaCenter = null;
  let exactCurbSampler = null;
  let exactRoadY = 1.122;
  let exactSidewalkY = DEFAULT_SIDEWALK_Y;
  let linkedRoadGraph = null;
  let linkedZebraZones = [];

  function setRoadGraph(graph, zebraZones = []) {
    linkedRoadGraph = graph || null;
    linkedZebraZones = Array.isArray(zebraZones) ? zebraZones : [];
  }

  // Cached 256x256 street- & sidewalk-aware A* routing layers (rebuilt lazily after world stamping)
  // Full 256x256 resolution (~0.165u/cell) preserves narrow 0.22u concrete sidewalks without building bleed.
  const ASTAR_RES = NAV_RES;
  const ASTAR_TOTAL = ASTAR_RES * ASTAR_RES;
  const blockedGrid = new Uint8Array(ASTAR_TOTAL);
  const surfaceGrid = new Uint8Array(ASTAR_TOTAL);
  let wallDistGrid = new Uint8Array(ASTAR_TOTAL);
  const astarGScore = new Float32Array(ASTAR_TOTAL);
  const astarCameFrom = new Int32Array(ASTAR_TOTAL);
  const astarClosed = new Uint8Array(ASTAR_TOTAL);
  let routingCacheDirty = true;

  function invalidateRoutingCache() {
    routingCacheDirty = true;
  }

  function setExactSurfaceSampler(sampleFn, roadY = 1.122, sidewalkY = DEFAULT_SIDEWALK_Y) {
    exactCurbSampler = typeof sampleFn === "function" ? sampleFn : null;
    if (Number.isFinite(roadY)) exactRoadY = roadY;
    if (Number.isFinite(sidewalkY)) exactSidewalkY = sidewalkY;
    routingCacheDirty = true;
  }

  function resolveMapRadius() {
    return getMapRadius ? getMapRadius() : mapRadius;
  }

  function setMapBounds(bounds = {}) {
    if (bounds.mapCenter) {
      if (bounds.mapCenter instanceof THREE.Vector3) {
        mapCenter = bounds.mapCenter;
      } else {
        mapCenter.set(bounds.mapCenter.x, bounds.mapCenter.y, bounds.mapCenter.z);
      }
    }
    if (bounds.mapSize) {
      if (bounds.mapSize instanceof THREE.Vector3) {
        mapSize = bounds.mapSize;
      } else {
        mapSize.set(bounds.mapSize.x, bounds.mapSize.y, bounds.mapSize.z);
      }
    }
    if (typeof bounds.mapRadius === "number") {
      mapRadius = bounds.mapRadius;
    }
  }

  function getCurbSignedDist(wx, wz) {
    if (!exactCurbSampler) return null;
    return exactCurbSampler(wx, wz);
  }

  function getNavData() {
    return {
      obstacleGrid,
      roadGrid,
      parkGrid,
      recoveredLotGrid,
      groundHeightGrid,
      navGridReady,
      navRes: NAV_RES,
      mapCenter,
      mapSize,
      mapRadius: resolveMapRadius(),
      okayamaCenter,
      sampleCurbSignedDist: exactCurbSampler,
      roadY: exactRoadY,
      sidewalkY: exactSidewalkY,
    };
  }

  // --- NAVIGATION & BUILDING COLLISION GRID (256x256 TRIANGLE RASTERIZER) ---
  function worldToNavGrid(wx, wz) {
    if (!(mapSize.x > 0) || !(mapSize.z > 0)) {
      return { gx: 0, gz: 0 };
    }
    const minX = mapCenter.x - mapSize.x * 0.5;
    const minZ = mapCenter.z - mapSize.z * 0.5;
    const gx = Math.floor(((wx - minX) / mapSize.x) * (NAV_RES - 1));
    const gz = Math.floor(((wz - minZ) / mapSize.z) * (NAV_RES - 1));
    return { gx, gz };
  }

  function buildNavigationGrid(rootObj, bounds = null) {
    if (bounds) {
      setMapBounds(bounds);
    }

    obstacleGrid.fill(0);
    roadGrid.fill(0);
    parkGrid.fill(0);
    recoveredLotGrid.fill(0);
    groundHeightGrid.fill(-1);

    if (!(mapSize.x > 0) || !(mapSize.z > 0)) {
      groundHeightGrid.fill(DEFAULT_GROUND_Y);
      navGridReady = false;
      return getNavData();
    }

    const minX = mapCenter.x - mapSize.x * 0.5;
    const minZ = mapCenter.z - mapSize.z * 0.5;
    const scaleX = (NAV_RES - 1) / mapSize.x;
    const scaleZ = (NAV_RES - 1) / mapSize.z;

    // Coarse 48x48 tree-density grid to auto-detect ALL parks across the 700m map
    const COARSE = 48;
    const treeVertCounts = new Uint16Array(COARSE * COARSE);

    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const triNormal = new THREE.Vector3();

    rootObj.traverse((child) => {
      if (!child.isMesh) return;
      const geom = child.geometry;
      const pos = geom.attributes.position;
      const index = geom.index;
      const triCount = index ? index.count / 3 : pos.count / 3;

      for (let t = 0; t < triCount; t++) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

        v0.fromBufferAttribute(pos, i0).applyMatrix4(child.matrixWorld);
        v1.fromBufferAttribute(pos, i1).applyMatrix4(child.matrixWorld);
        v2.fromBufferAttribute(pos, i2).applyMatrix4(child.matrixWorld);

        const triMaxY = Math.max(v0.y, v1.y, v2.y);
        if (triMaxY < 0.72) continue;

        const cx = (v0.x + v1.x + v2.x) / 3;
        const cz = (v0.z + v1.z + v2.z) / 3;
        const triAvgY = (v0.y + v1.y + v2.y) / 3;

        // Detect organic tree canopies (sloped normals above ground, outside the boulevard)
        if (triMaxY > OBSTACLE_HEIGHT_THRESHOLD && !isOnBoulevard(cx, cz, 0.85)) {
          e1.subVectors(v1, v0);
          e2.subVectors(v2, v0);
          triNormal.crossVectors(e1, e2).normalize();
          const upDot = Math.abs(triNormal.y);
          if (upDot > 0.22 && upDot < 0.88) {
            const cgx = THREE.MathUtils.clamp(Math.floor(((cx - minX) / mapSize.x) * (COARSE - 1)), 0, COARSE - 1);
            const cgz = THREE.MathUtils.clamp(Math.floor(((cz - minZ) / mapSize.z) * (COARSE - 1)), 0, COARSE - 1);
            treeVertCounts[cgz * COARSE + cgx]++;
          }
        }

        const g0x = (v0.x - minX) * scaleX;
        const g0z = (v0.z - minZ) * scaleZ;
        const g1x = (v1.x - minX) * scaleX;
        const g1z = (v1.z - minZ) * scaleZ;
        const g2x = (v2.x - minX) * scaleX;
        const g2z = (v2.z - minZ) * scaleZ;

        const minGx = Math.max(0, Math.floor(Math.min(g0x, g1x, g2x)));
        const maxGx = Math.min(NAV_RES - 1, Math.ceil(Math.max(g0x, g1x, g2x)));
        const minGz = Math.max(0, Math.floor(Math.min(g0z, g1z, g2z)));
        const maxGz = Math.min(NAV_RES - 1, Math.ceil(Math.max(g0z, g1z, g2z)));

        const onBlvd = isOnBoulevard(cx, cz, 0.72);
        const inCentralPark = isInCentralPark(cx, cz);
        const inStrippedChurch = isInChurchLot(cx, cz, 0.18);
        // Keep the Boulevard, Parque El Bosque canopies & stripped old church lot freely walkable without phantom walls!
        const isObstacle = triMaxY > OBSTACLE_HEIGHT_THRESHOLD && !onBlvd && !inCentralPark && !inStrippedChurch;
        const isRoad = !isObstacle && triMaxY >= ROAD_MIN_Y && !inCentralPark && !inStrippedChurch;
        const smallTri = maxGx - minGx <= 1 && maxGz - minGz <= 1;

        for (let gz = minGz; gz <= maxGz; gz++) {
          for (let gx = minGx; gx <= maxGx; gx++) {
            if (!smallTri && !pointInTri2D(gx + 0.5, gz + 0.5, g0x, g0z, g1x, g1z, g2x, g2z)) {
              continue;
            }
            const idx = gz * NAV_RES + gx;
            if (isObstacle) {
              obstacleGrid[idx] = 1;
            } else {
              if (isRoad) roadGrid[idx] = 1;
              const cappedY = onBlvd || inCentralPark ? Math.min(triAvgY, 1.18) : triAvgY;
              if (cappedY > groundHeightGrid[idx]) {
                groundHeightGrid[idx] = cappedY;
              }
            }
          }
        }
      }
    });

    // Mark parkGrid: Central Park + any auto-detected park cluster across the 700m map
    for (let gz = 0; gz < NAV_RES; gz++) {
      const wz = minZ + (gz / (NAV_RES - 1)) * mapSize.z;
      for (let gx = 0; gx < NAV_RES; gx++) {
        const wx = minX + (gx / (NAV_RES - 1)) * mapSize.x;
        const idx = gz * NAV_RES + gx;

        if (groundHeightGrid[idx] < 0.72) {
          groundHeightGrid[idx] = DEFAULT_GROUND_Y;
        }

        // Guarantee the wide dual-lane Boulevard Calle 39 roadway is 100% open & continuous,
        // flanked by two normal-width sidewalks outside |x - bx| > 0.65
        const blvdDx = Math.abs(wx - getBoulevardCenterX(wz));
        const inBlvdLen = wz > -20.5 && wz < BOULEVARD_END_Z && Math.hypot(wx - mapCenter.x, wz - mapCenter.z) < resolveMapRadius() * 0.946;
        if (inBlvdLen && blvdDx <= 0.92) {
          obstacleGrid[idx] = 0;
          if (groundHeightGrid[idx] > 1.24) groundHeightGrid[idx] = 1.16;
          if (blvdDx <= 0.64 && !isInCentralPark(wx, wz)) {
            roadGrid[idx] = 1;
            parkGrid[idx] = 0;
          }
        }

        if (isInAnyNeighborhoodPark(wx, wz)) {
          parkGrid[idx] = 1;
          roadGrid[idx] = 0;
          if (!isInTiribiWaterwayBlocked(wx, wz, 0)) {
            obstacleGrid[idx] = 0;
          }
          continue;
        }

        // Strict waterway blocking: Río Tiribí + taludes + tributary creek + Y-confluence
        // while keeping Ruta 207 bridge, Diag. 66 concrete bridge, West Pedestrian Bridge & Scout Footbridge traversable
        if (isOnRuta207Bridge(wx, wz, 0) || isOnDiag66Bridge(wx, wz, 0) || isOnAv11TributaryBridge(wx, wz, 0)) {
          obstacleGrid[idx] = 0;
          parkGrid[idx] = 0;
          roadGrid[idx] = 1;
        } else if (isOnWestPedestrianBridge(wx, wz, 0) || isOnScoutTributaryFootbridge(wx, wz, 0)) {
          obstacleGrid[idx] = 0;
          parkGrid[idx] = 1;
          roadGrid[idx] = 0;
        } else if (
          isInTiribiWaterwayBlocked(wx, wz, 0) ||
          isInSouthCommercialSolidWall(wx, wz, 0) ||
          isInLosDoradosSolidWall(wx, wz, 0) ||
          isInDiag66MedianIsland(wx, wz, 0) ||
          isInRuta207WestMaleza(wx, wz, 0)
        ) {
          obstacleGrid[idx] = 1;
          roadGrid[idx] = 0;
          parkGrid[idx] = 0;
        }
      }
    }

    // Reclaim wide asphalt "lakes" falsely invading flat lots, church atrium & corner plazas while keeping straight streets intact!
    pruneAsphaltInvadedLots(roadGrid, recoveredLotGrid, mapCenter, mapSize, NAV_RES, 3);

    healRoadGridGaps(roadGrid, obstacleGrid, parkGrid, groundHeightGrid, NAV_RES, ROAD_MIN_Y - 0.035);

    // Lock Parque Okayama to its authentic Google Maps block (Vía 207 / Av. 66 East / C. 49 / Av. 62)
    okayamaCenter = { ...OKAYAMA_PARK_CENTER };

    navGridReady = true;
    routingCacheDirty = true;
  }

  function isInAnyPark(wx, wz) {
    if (isInAnyNeighborhoodPark(wx, wz)) return true;
    if (!navGridReady) return false;
    const { gx, gz } = worldToNavGrid(wx, wz);
    if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) return false;
    return parkGrid[gz * NAV_RES + gx] === 1;
  }

  function isCellWalkable(wx, wz) {
    if (isInSouthCommercialSolidWall(wx, wz, 0)) return false;
    if (isInLosDoradosSolidWall(wx, wz, 0)) return false;
    if (isInTiribiWaterwayBlocked(wx, wz, 0)) return false;
    if (isInDiag66MedianIsland(wx, wz, 0)) return false;
    if (isInRuta207WestMaleza(wx, wz, 0)) return false;
    if (!navGridReady) return true;
    const distFromCenter = Math.hypot(wx - mapCenter.x, wz - mapCenter.z);
    const maxPlayableR = getPlayableBoundaryRadius(wx, wz, mapCenter, resolveMapRadius(), 0.92);
    if (distFromCenter > maxPlayableR) return false;
    const { gx, gz } = worldToNavGrid(wx, wz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
    if (isOnWestPedestrianBridge(wx, wz, 0) || isOnScoutTributaryFootbridge(wx, wz, 0)) return true;
    return obstacleGrid[gz * NAV_RES + gx] === 0;
  }

  function isWalkable(wx, wz, clearance = 0.042) {
    if (!isCellWalkable(wx, wz)) return false;
    if (clearance <= 0) return true;
    return (
      isCellWalkable(wx + clearance, wz) &&
      isCellWalkable(wx - clearance, wz) &&
      isCellWalkable(wx, wz + clearance) &&
      isCellWalkable(wx, wz - clearance)
    );
  }

  function getWalkableGroundY(wx, wz) {
    let baseY;
    const onRoadBridge =
      isOnRuta207Bridge(wx, wz, 0) ||
      isOnDiag66Bridge(wx, wz, 0) ||
      isOnAv11TributaryBridge(wx, wz, 0);
    if (isOnRuta207Bridge(wx, wz, 0)) {
      const distFromR207 = Math.abs(wx - getRuta207SectorCenterX(wz));
      baseY = distFromR207 <= RUTA_207_HALF_WIDTH ? exactRoadY : exactSidewalkY;
    } else if (exactCurbSampler) {
      if (!onRoadBridge && (isInCentralPark(wx, wz) || isInAnyNeighborhoodPark(wx, wz))) {
        baseY = exactSidewalkY;
      } else {
        baseY = exactCurbSampler(wx, wz) < 0 ? exactRoadY : exactSidewalkY;
      }
    } else if (!navGridReady) {
      baseY = DEFAULT_GROUND_Y;
    } else {
      const { gx, gz } = worldToNavGrid(wx, wz);
      if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) baseY = DEFAULT_GROUND_Y;
      else baseY = THREE.MathUtils.clamp(groundHeightGrid[gz * NAV_RES + gx], 0.92, 1.31);
    }
    if (isInBoulevardMedian(wx, wz)) {
      return Math.min(baseY, exactRoadY + 0.012) + BOULEVARD_MEDIAN_TOP_OFFSET;
    }
    return baseY + getDiag66ElevationOffset(wx, wz);
  }

  function isNearRoad(wx, wz, radius = 0.55) {
    const { gx, gz } = worldToNavGrid(wx, wz);
    const rCells = Math.max(1, Math.round((radius / mapSize.x) * NAV_RES));
    for (let dz = -rCells; dz <= rCells; dz += 2) {
      for (let dx = -rCells; dx <= rCells; dx += 2) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx >= 0 && nx < NAV_RES && nz >= 0 && nz < NAV_RES) {
          if (roadGrid[nz * NAV_RES + nx] === 1) return true;
        }
      }
    }
    return false;
  }

  function isLotClearForBuilding(wx, wz, halfW, halfD, roadMargin = 0.2, obstMargin = 0.03) {
    const minX = mapCenter.x - mapSize.x * 0.5;
    const minZ = mapCenter.z - mapSize.z * 0.5;
    const scaleX = (NAV_RES - 1) / mapSize.x;
    const scaleZ = (NAV_RES - 1) / mapSize.z;

    // Check tight footprint against existing obstacles & parks
    const ogx0 = Math.max(0, Math.floor((wx - halfW - obstMargin - minX) * scaleX));
    const ogx1 = Math.min(NAV_RES - 1, Math.ceil((wx + halfW + obstMargin - minX) * scaleX));
    const ogz0 = Math.max(0, Math.floor((wz - halfD - obstMargin - minZ) * scaleZ));
    const ogz1 = Math.min(NAV_RES - 1, Math.ceil((wz + halfD + obstMargin - minZ) * scaleZ));

    for (let gz = ogz0; gz <= ogz1; gz++) {
      for (let gx = ogx0; gx <= ogx1; gx++) {
        const idx = gz * NAV_RES + gx;
        if (obstacleGrid[idx] === 1 || parkGrid[idx] === 1) return false;
      }
    }

    // Keep clean walkable sidewalk margin next to streets/roads
    const rgx0 = Math.max(0, Math.floor((wx - halfW - roadMargin - minX) * scaleX));
    const rgx1 = Math.min(NAV_RES - 1, Math.ceil((wx + halfW + roadMargin - minX) * scaleX));
    const rgz0 = Math.max(0, Math.floor((wz - halfD - roadMargin - minZ) * scaleZ));
    const rgz1 = Math.min(NAV_RES - 1, Math.ceil((wz + halfD + roadMargin - minZ) * scaleZ));

    for (let gz = rgz0; gz <= rgz1; gz++) {
      for (let gx = rgx0; gx <= rgx1; gx++) {
        if (roadGrid[gz * NAV_RES + gx] === 1) return false;
      }
    }
    return true;
  }

  function stampBuildingObstacle(wx, wz, halfW, halfD) {
    const minX = mapCenter.x - mapSize.x * 0.5;
    const minZ = mapCenter.z - mapSize.z * 0.5;
    const scaleX = (NAV_RES - 1) / mapSize.x;
    const scaleZ = (NAV_RES - 1) / mapSize.z;

    const gx0 = Math.max(0, Math.floor((wx - halfW - minX) * scaleX));
    const gx1 = Math.min(NAV_RES - 1, Math.ceil((wx + halfW - minX) * scaleX));
    const gz0 = Math.max(0, Math.floor((wz - halfD - minZ) * scaleZ));
    const gz1 = Math.min(NAV_RES - 1, Math.ceil((wz + halfD - minZ) * scaleZ));

    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        obstacleGrid[gz * NAV_RES + gx] = 1;
      }
    }
    routingCacheDirty = true;
  }

  function ensureRoutingCache() {
    if (!routingCacheDirty || !navGridReady || !(mapSize.x > 0) || !(mapSize.z > 0)) return;
    const minX = mapCenter.x - mapSize.x * 0.5;
    const minZ = mapCenter.z - mapSize.z * 0.5;
    const resolvedRadius = resolveMapRadius();

    for (let gz = 0; gz < ASTAR_RES; gz++) {
      const wz = minZ + (gz / (ASTAR_RES - 1)) * mapSize.z;
      const rowOffset = gz * NAV_RES;
      for (let gx = 0; gx < ASTAR_RES; gx++) {
        const idx = rowOffset + gx;
        const wx = minX + (gx / (ASTAR_RES - 1)) * mapSize.x;
        const dxC = wx - mapCenter.x;
        const dzC = wz - mapCenter.z;
        const localMaxR = getPlayableBoundaryRadius(wx, wz, mapCenter, resolvedRadius, 0.92);

        const outOfBounds =
          gx === 0 ||
          gx === ASTAR_RES - 1 ||
          gz === 0 ||
          gz === ASTAR_RES - 1 ||
          dxC * dxC + dzC * dzC > localMaxR * localMaxR;

        const onPedBridge =
          isOnWestPedestrianBridge(wx, wz, 0.04) ||
          isOnScoutTributaryFootbridge(wx, wz, 0.04);

        const hasObstacle = onPedBridge
          ? false
          : isInTiribiWaterwayBlocked(wx, wz, 0.04) ||
            isInSouthCommercialSolidWall(wx, wz, 0.02) ||
            obstacleGrid[idx] === 1;

        blockedGrid[idx] = outOfBounds || hasObstacle ? 1 : 0;

        if (blockedGrid[idx] === 1) {
          surfaceGrid[idx] = ROUTING_SURFACE.LOT;
          continue;
        }

        const isPark = parkGrid[idx] === 1;
        const isRoad = roadGrid[idx] === 1;

        if (isPark) {
          surfaceGrid[idx] = ROUTING_SURFACE.PARK;
        } else if (exactCurbSampler) {
          const sd = exactCurbSampler(wx, wz);
          if (sd < -0.02) {
            surfaceGrid[idx] = ROUTING_SURFACE.ROAD;
          } else if (sd <= 0.30) {
            surfaceGrid[idx] = ROUTING_SURFACE.SIDEWALK;
          } else if (isRoad) {
            surfaceGrid[idx] = ROUTING_SURFACE.ROAD;
          } else {
            surfaceGrid[idx] = ROUTING_SURFACE.LOT;
          }
        } else if (isRoad) {
          surfaceGrid[idx] = ROUTING_SURFACE.ROAD;
        } else {
          // Without exactCurbSampler, check if adjacent to roadGrid (sidewalk strip)
          const rN = roadGrid[Math.max(0, gz - 1) * NAV_RES + gx];
          const rS = roadGrid[Math.min(NAV_RES - 1, gz + 1) * NAV_RES + gx];
          const rW = roadGrid[rowOffset + Math.max(0, gx - 1)];
          const rE = roadGrid[rowOffset + Math.min(NAV_RES - 1, gx + 1)];
          const rN2 = roadGrid[Math.max(0, gz - 2) * NAV_RES + gx];
          const rS2 = roadGrid[Math.min(NAV_RES - 1, gz + 2) * NAV_RES + gx];
          const rW2 = roadGrid[rowOffset + Math.max(0, gx - 2)];
          const rE2 = roadGrid[rowOffset + Math.min(NAV_RES - 1, gx + 2)];
          surfaceGrid[idx] =
            rN || rS || rW || rE || rN2 || rS2 || rW2 || rE2
              ? ROUTING_SURFACE.SIDEWALK
              : ROUTING_SURFACE.LOT;
        }
      }
    }

    wallDistGrid = computeWallDistanceGrid(blockedGrid, ASTAR_RES);
    routingCacheDirty = false;
  }

  function getPathSurfaceCost(wx, wz, mode = "walk") {
    if (!navGridReady || !(mapSize.x > 0) || !(mapSize.z > 0)) return 1.0;
    ensureRoutingCache();
    const minX = mapCenter.x - mapSize.x * 0.5;
    const minZ = mapCenter.z - mapSize.z * 0.5;
    const gx = THREE.MathUtils.clamp(
      Math.round(((wx - minX) / mapSize.x) * (ASTAR_RES - 1)),
      0,
      ASTAR_RES - 1
    );
    const gz = THREE.MathUtils.clamp(
      Math.round(((wz - minZ) / mapSize.z) * (ASTAR_RES - 1)),
      0,
      ASTAR_RES - 1
    );
    const idx = gz * ASTAR_RES + gx;
    if (blockedGrid[idx] === 1) return Infinity;
    const normMode = normalizeRoutingMode(mode);
    if (isInBoulevardMedian(wx, wz)) {
      if (normMode === "bike") return Infinity;
      return getRoutingCellCost(surfaceGrid[idx], wallDistGrid[idx], normMode) + 14.0;
    }
    const surf = surfaceGrid[idx];
    const effWallDist =
      normMode !== "bike" && surf === ROUTING_SURFACE.SIDEWALK
        ? Math.max(2, wallDistGrid[idx])
        : wallDistGrid[idx];
    return getRoutingCellCost(surf, effWallDist, normMode);
  }

  function findNearestWalkable(wx, wz, maxRadius = 6.0, options = {}) {
    const mode = normalizeRoutingMode(options && options.mode);
    const clearance =
      options && typeof options.clearance === "number" ? options.clearance : 0.042;
    const medianPad = mode === "bike" ? 0.06 : 0;
    const isValid = (cx, cz, clr) => {
      if (isInSouthCommercialSolidWall(cx, cz, Math.max(0, Math.min(0.03, clr)))) return false;
      if (isInTiribiWaterwayBlocked(cx, cz, Math.max(0, Math.min(0.04, clr)))) return false;
      if (mode === "bike" && isInBoulevardMedian(cx, cz, medianPad)) return false;
      return isWalkable(cx, cz, clr);
    };

    if (isValid(wx, wz, clearance)) {
      return new THREE.Vector3(wx, getWalkableGroundY(wx, wz), wz);
    }
    const step = 0.22;
    for (let r = step; r <= maxRadius; r += step) {
      const samples = Math.max(12, Math.round((Math.PI * 2 * r) / step));
      for (let i = 0; i < samples; i++) {
        const ang = (i / samples) * Math.PI * 2;
        const cx = wx + Math.cos(ang) * r;
        const cz = wz + Math.sin(ang) * r;
        if (isValid(cx, cz, clearance)) {
          return new THREE.Vector3(cx, getWalkableGroundY(cx, cz), cz);
        }
      }
    }
    if (clearance > 0) {
      for (let r = step; r <= maxRadius; r += step) {
        const samples = Math.max(12, Math.round((Math.PI * 2 * r) / step));
        for (let i = 0; i < samples; i++) {
          const ang = (i / samples) * Math.PI * 2;
          const cx = wx + Math.cos(ang) * r;
          const cz = wz + Math.sin(ang) * r;
          if (isValid(cx, cz, 0)) {
            return new THREE.Vector3(cx, getWalkableGroundY(cx, cz), cz);
          }
        }
      }
    }
    return new THREE.Vector3(wx, DEFAULT_GROUND_Y, wz);
  }

  // Street- & sidewalk-aware 256x256 A* Pathfinding around buildings, houses & trees
  function findWalkablePath(sx, sz, tx, tz, options = {}) {
    if (!navGridReady) return [new THREE.Vector3(tx, getWalkableGroundY(tx, tz), tz)];
    ensureRoutingCache();

    const mode = normalizeRoutingMode(options && options.mode);
    const isSegmentClearForBike = (ax, az, bx, bz) => {
      const dist = Math.hypot(bx - ax, bz - az);
      if (dist < 0.05) return true;
      const steps = Math.max(2, Math.ceil(dist / 0.12));
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const px = ax + (bx - ax) * t;
        const pz = az + (bz - az) * t;
        if (
          !isWalkable(px, pz, 0.02) ||
          isInBoulevardMedian(px, pz, 0.04) ||
          isInTiribiWaterwayBlocked(px, pz, 0.04)
        ) {
          return false;
        }
      }
      return true;
    };

    // Bike mode: route strictly along Costa Rica right-hand directed lanes on the connected road graph
    if (mode === "bike" && linkedRoadGraph) {
      const safeGoalBike = findNearestWalkable(tx, tz, 4.5, { mode: "bike", clearance: 0.042 });
      const directedPts = findDirectedBikePath(
        linkedRoadGraph,
        sx,
        sz,
        safeGoalBike.x,
        safeGoalBike.z,
        { sampleCurbSignedDist: exactCurbSampler }
      );
      if (directedPts && directedPts.length >= 2) {
        const bikeWaypoints = [];
        let allSafe = isSegmentClearForBike(sx, sz, directedPts[0].x, directedPts[0].z);
        if (allSafe) {
          const lastDirPt = directedPts[directedPts.length - 1];
          const prevDirPt = directedPts[directedPts.length - 2];
          if (!isSegmentClearForBike(prevDirPt.x, prevDirPt.z, lastDirPt.x, lastDirPt.z)) {
            allSafe = false;
          }
        }
        for (let i = 0; i < directedPts.length && allSafe; i++) {
          const p = directedPts[i];
          if (
            isInBoulevardMedian(p.x, p.z, 0.04) ||
            isInTiribiWaterwayBlocked(p.x, p.z, 0.04) ||
            !isWalkable(p.x, p.z, 0.01)
          ) {
            allSafe = false;
            break;
          }
          bikeWaypoints.push(new THREE.Vector3(p.x, getWalkableGroundY(p.x, p.z), p.z));
        }
        if (allSafe && bikeWaypoints.length >= 2) {
          bikeWaypoints.isDirectedLanePath = true;
          return bikeWaypoints;
        }
      }
    }

    const RES = ASTAR_RES;
    const minX = mapCenter.x - mapSize.x * 0.5;
    const minZ = mapCenter.z - mapSize.z * 0.5;
    const toCell = (wx, wz) => ({
      gx: THREE.MathUtils.clamp(Math.round(((wx - minX) / mapSize.x) * (RES - 1)), 1, RES - 2),
      gz: THREE.MathUtils.clamp(Math.round(((wz - minZ) / mapSize.z) * (RES - 1)), 1, RES - 2),
    });
    const toWorld = (gx, gz) => {
      const wx = minX + (gx / (RES - 1)) * mapSize.x;
      const wz = minZ + (gz / (RES - 1)) * mapSize.z;
      return new THREE.Vector3(wx, getWalkableGroundY(wx, wz), wz);
    };
    const bikeMedianPad = Math.max(0.05, (Math.max(mapSize.x, mapSize.z) / (RES - 1)) * 0.5);
    const cellFree = (gx, gz) => {
      if (blockedGrid[gz * RES + gx] !== 0) return false;
      if (mode === "bike") {
        const wx = minX + (gx / (RES - 1)) * mapSize.x;
        const wz = minZ + (gz / (RES - 1)) * mapSize.z;
        if (isInBoulevardMedian(wx, wz, bikeMedianPad)) return false;
      }
      return true;
    };

    // Snap start & goal to nearest strictly-free 256x256 cell, preferring low-cost / higher wall clearance
    function snapCellToFree(c) {
      if (cellFree(c.gx, c.gz)) return c;
      let best = null;
      let bestScore = Infinity;
      for (let r = 1; r <= 18; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
            const nx = THREE.MathUtils.clamp(c.gx + dx, 1, RES - 2);
            const nz = THREE.MathUtils.clamp(c.gz + dz, 1, RES - 2);
            if (!cellFree(nx, nz)) continue;
            const nIdx = nz * RES + nx;
            const cost = getRoutingCellCost(surfaceGrid[nIdx], wallDistGrid[nIdx], mode);
            const score = Math.hypot(dx, dz) * 1.4 + cost * 0.25;
            if (score < bestScore) {
              bestScore = score;
              best = { gx: nx, gz: nz };
            }
          }
        }
        if (best) return best;
      }
      return c;
    }

    const s = snapCellToFree(toCell(sx, sz));
    const g = snapCellToFree(toCell(tx, tz));
    const isRawTargetValid =
      isWalkable(tx, tz, 0.02) &&
      !isInSouthCommercialSolidWall(tx, tz, 0.02) &&
      !isInTiribiWaterwayBlocked(tx, tz, 0.04) &&
      (mode !== "bike" || !isInBoulevardMedian(tx, tz, bikeMedianPad));
    const safeGoalPt = isRawTargetValid
      ? new THREE.Vector3(tx, getWalkableGroundY(tx, tz), tz)
      : findNearestWalkable(tx, tz, 4.5, { mode, clearance: 0.042 });

    const startIdx = s.gz * RES + s.gx;
    const goalIdx = g.gz * RES + g.gx;
    if (startIdx === goalIdx) return [safeGoalPt];

    astarGScore.fill(1e9);
    astarCameFrom.fill(-1);
    astarClosed.fill(0);
    const gScore = astarGScore;
    const cameFrom = astarCameFrom;
    const closed = astarClosed;

    // Lightweight binary min-heap for fast O(N log N) expansion
    const heapIdx = [];
    const heapF = [];
    const pushHeap = (idx, f) => {
      let i = heapIdx.length;
      heapIdx.push(idx);
      heapF.push(f);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= f) break;
        heapIdx[i] = heapIdx[p];
        heapF[i] = heapF[p];
        i = p;
      }
      heapIdx[i] = idx;
      heapF[i] = f;
    };
    const popHeap = () => {
      const top = heapIdx[0];
      const lastI = heapIdx.pop();
      const lastF = heapF.pop();
      if (heapIdx.length > 0) {
        let i = 0;
        const n = heapIdx.length;
        while (true) {
          let l = i * 2 + 1;
          let r = l + 1;
          let sm = i;
          if (l < n && heapF[l] < lastF) sm = l;
          if (r < n && heapF[r] < (sm === i ? lastF : heapF[l])) sm = r;
          if (sm === i) break;
          heapIdx[i] = heapIdx[sm];
          heapF[i] = heapF[sm];
          i = sm;
        }
        heapIdx[i] = lastI;
        heapF[i] = lastF;
      }
      return top;
    };

    const heuristic = (ax, az) => {
      const dx = Math.abs(ax - g.gx);
      const dz = Math.abs(az - g.gz);
      return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz);
    };

    gScore[startIdx] = 0;
    pushHeap(startIdx, heuristic(s.gx, s.gz));

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.4142], [-1, 1, 1.4142], [1, -1, 1.4142], [-1, -1, 1.4142],
    ];

    let found = false;
    let bestIdx = startIdx;
    let bestH = heuristic(s.gx, s.gz);
    let expansions = 0;
    const maxExpansions = 48000;

    while (heapIdx.length > 0 && expansions < maxExpansions) {
      const cur = popHeap();
      if (closed[cur]) continue;
      closed[cur] = 1;
      expansions++;

      if (cur === goalIdx) {
        found = true;
        break;
      }

      const cx = cur % RES;
      const cz = (cur - cx) / RES;
      const hCur = heuristic(cx, cz);
      if (hCur < bestH) {
        bestH = hCur;
        bestIdx = cur;
      }

      for (let d = 0; d < 8; d++) {
        const dx = dirs[d][0];
        const dz = dirs[d][1];
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 1 || nx >= RES - 1 || nz < 1 || nz >= RES - 1) continue;
        const nIdx = nz * RES + nx;
        if (closed[nIdx]) continue;
        if (nIdx !== goalIdx && !cellFree(nx, nz)) continue;

        // Prevent diagonal corner-cutting through house/building corners!
        if (dx !== 0 && dz !== 0) {
          if (!cellFree(cx + dx, cz) || !cellFree(cx, cz + dz)) continue;
        }

        const nwx = minX + (nx / (RES - 1)) * mapSize.x;
        const nwz = minZ + (nz / (RES - 1)) * mapSize.z;
        const curSurf = surfaceGrid[cur];
        const nextSurf = surfaceGrid[nIdx];
        const onZebra =
          mode !== "bike" &&
          nextSurf === ROUTING_SURFACE.ROAD &&
          linkedZebraZones.length > 0 &&
          isPlayerInCrosswalkZone({ x: nwx, z: nwz }, linkedZebraZones, 0.10);
        const effWallDist =
          mode !== "bike" && nextSurf === ROUTING_SURFACE.SIDEWALK
            ? Math.max(2, wallDistGrid[nIdx])
            : wallDistGrid[nIdx];
        let baseCellCost =
          nIdx === goalIdx
            ? 1.0
            : (onZebra
                ? 1.25
                : getRoutingCellCost(nextSurf, effWallDist, mode));
        // Gentle curb step-off penalty: discourages strolling in the street while still allowing short crossings
        if (
          mode !== "bike" &&
          nIdx !== goalIdx &&
          !onZebra &&
          curSurf !== ROUTING_SURFACE.ROAD &&
          nextSurf === ROUTING_SURFACE.ROAD
        ) {
          baseCellCost += 1.5;
        }
        const medianPenalty =
          nIdx !== goalIdx && mode !== "bike" && isInBoulevardMedian(nwx, nwz, bikeMedianPad)
            ? 45.0
            : 0;
        const cellCost = baseCellCost + medianPenalty;
        const tentativeG = gScore[cur] + dirs[d][2] * cellCost;
        if (tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = cur;
          gScore[nIdx] = tentativeG;
          pushHeap(nIdx, tentativeG + heuristic(nx, nz));
        }
      }
    }

    let trace = found ? goalIdx : bestIdx;
    const rawCells = [];
    while (trace !== -1 && trace !== startIdx) {
      const cx = trace % RES;
      const cz = (trace - cx) / RES;
      rawCells.push({ gx: cx, gz: cz });
      trace = cameFrom[trace];
    }
    rawCells.reverse();

    if (rawCells.length === 0) {
      return [safeGoalPt];
    }

    // Keep every turning corner intact; only collapse strictly colinear straight runs!
    const waypoints = [];
    for (let i = 0; i < rawCells.length; i++) {
      if (i === rawCells.length - 1) {
        if (found) {
          waypoints.push(safeGoalPt);
        } else {
          waypoints.push(toWorld(rawCells[i].gx, rawCells[i].gz));
        }
      } else if (i === 0) {
        waypoints.push(toWorld(rawCells[i].gx, rawCells[i].gz));
      } else {
        const prev = rawCells[i - 1];
        const curr = rawCells[i];
        const next = rawCells[i + 1];
        const sameDir = curr.gx - prev.gx === next.gx - curr.gx && curr.gz - prev.gz === next.gz - curr.gz;
        if (!sameDir) {
          waypoints.push(toWorld(curr.gx, curr.gz));
        }
      }
    }
    return waypoints;
  }

  return {
    setMapBounds,
    setExactSurfaceSampler,
    setRoadGraph,
    buildNavigationGrid,
    invalidateRoutingCache,
    getNavData,
    worldToNavGrid,
    pointInTri2D,
    isInAnyPark,
    isNearRoad,
    isCellWalkable,
    isWalkable,
    getCurbSignedDist,
    getWalkableGroundY,
    getPathSurfaceCost,
    isLotClearForBuilding,
    stampBuildingObstacle,
    findNearestWalkable,
    findWalkablePath,
  };
}
