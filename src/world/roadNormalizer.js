import {
  AV56_NE_POLYLINE,
  AV58_NE_POLYLINE,
  AV58A_NE_POLYLINE,
  AV60_EAST_POLYLINE,
  AV62_POLYLINE,
  AV62A_POLYLINE,
  AV64A_POLYLINE,
  AV66_WEST_SLOPE,
  AV66_EAST_SLOPE,
  AV66_OKAYAMA_POLYLINE,
  AV66B_CUL_DE_SAC,
  AV68_SLOPE,
  AV68_POLYLINE,
  AV68A_POLYLINE,
  BOULEVARD_END_Z,
  CALLE_35_AV66_X,
  CALLE_35_AV66_Z,
  CALLE_35_NORTH_SLOPE,
  CALLE_35_SOUTH_SLOPE,
  CALLE_41_NORTH_POLYLINE,
  CALLE_41_SOUTH_CONNECTOR,
  CALLE_43_SLOPE,
  CALLE_45_SLOPE,
  CALLE_45A_SLOPE,
  CALLE_45A_NORTH_POLYLINE,
  CALLE_47_SLOPE,
  CALLE_49_POLYLINE,
  CALLE_49A_POLYLINE,
  DIAG_66_POLYLINE,
  RUTA_207_AV66_X,
  RUTA_207_AV66_Z,
  RUTA_207_HALF_WIDTH,
  RUTA_207_POLYLINE,
  CALLE_DAMAS_POLYLINE,
  AV11_SOUTH_POLYLINE,
  LOS_DORADOS_NORTH_POLYLINE,
  LOS_DORADOS_MID_POLYLINE,
  SE_PLAZA_LOOP_POLYLINE,
  isOnAv11TributaryBridge,
  isInTiribiTributaryWater,
  getAv60EastCenterZ,
  getAv62CenterZ,
  getAv62ACenterZ,
  getAv66WestCenterZ,
  getAv66EastCenterZ,
  getAv66AEastCenterZ,
  getAv66BEastCenterZ,
  getAv66CEastCenterZ,
  getAv66OkayamaCenterZ,
  getAv68CenterZ,
  getAv68ACenterZ,
  getRuta207SectorCenterX,
  getDiag66CenterX,
  getBoulevardCenterX,
  getCalle35CenterX,
  getCalle43CenterX,
  getCalle45CenterX,
  getCalle45ACenterX,
  getCalle47CenterX,
  getCalle49CenterX,
  getCalle49ACenterX,
  getCentralParkSignedDist,
  isInCentralPark,
  isInChurchLot,
  isInChurchMiniPark,
  isInOkayamaPark,
  isInClavelonesPark,
  isInSauquitosPark,
  isInArpozaPark,
  isInBosqueTresPark,
  isInAv66bPocketPark,
  isInWestPocketParks,
  getBulevarEndPlazaSignedDist,
  isInBulevarEndLandmark,
  isInPeriSanAntonio,
  isInTiribiRiverCorridor,
  isInTiribiWater,
  isInTiribiClearedZone,
  isInDiag66MedianIsland,
  isInRuta207WestMaleza,
} from "./geometry.js";

// ============================================================================
// UNIFORM-WIDTH URBAN ROAD NORMALIZER (Phase 2)
// Converts raw GLB street masks with inconsistent widths and asphalt-invaded
// corner lots into a Google-Maps-accurate uniform-width road network:
//   1) Seals microscopic pinholes (< 22 px at 512x512)
//   2) Extracts 1-pixel topological medial centerlines via Zhang-Suen thinning
//   3) Prunes short noisy corner-bulge spurs while keeping real cul-de-sacs intact
//   4) Traces & Douglas-Peucker straightens vector street centerline polylines
//   5) Reconstructs exact continuous Euclidean road SDF at uniform residential
//      width (0.49 world units) + analytical Boulevard Calle 39 (1.28 world units)
// ============================================================================

export const UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH = 0.245; // 0.49 world units full width (matches Av. 60 & Google Maps)
export const BOULEVARD_ROAD_HALF_WIDTH = 0.64;            // 1.28 world units full dual-lane Boulevard Calle 39

const WORK_RES = 512;

/**
 * Flood-fills small enclosed non-road pinholes (<= maxHolePixels) inside the binary road mask
 * so Zhang-Suen thinning never wraps spurious mini-donuts around GLB mesh pinholes.
 */
export function sealSmallRoadPinholes(mask, res, maxHolePixels = 22) {
  const total = res * res;
  const out = new Uint8Array(mask);
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);

  for (let i = 0; i < total; i++) {
    if (out[i] !== 0 || visited[i]) continue;
    let head = 0;
    let tail = 0;
    let touchesBorder = false;
    queue[tail++] = i;
    visited[i] = 1;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % res;
      const z = (idx - x) / res;
      if (x === 0 || x === res - 1 || z === 0 || z === res - 1) {
        touchesBorder = true;
      }
      if (x > 0) {
        const n = idx - 1;
        if (out[n] === 0 && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (x < res - 1) {
        const n = idx + 1;
        if (out[n] === 0 && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (z > 0) {
        const n = idx - res;
        if (out[n] === 0 && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (z < res - 1) {
        const n = idx + res;
        if (out[n] === 0 && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    if (!touchesBorder && tail <= maxHolePixels) {
      for (let k = 0; k < tail; k++) {
        out[queue[k]] = 1;
      }
    }
  }

  return out;
}

/**
 * Topology-preserving Zhang-Suen 2-subiteration binary thinning.
 * Produces an 8-connected 1-pixel-wide medial centerline skeleton from any road mask.
 */
export function zhangSuenThinning(srcMask, res, maxIters = 64) {
  const img = new Uint8Array(srcMask);
  // Clear 1px outer frame so 8-neighbor lookups need no bounds checks
  for (let i = 0; i < res; i++) {
    img[i] = 0;
    img[(res - 1) * res + i] = 0;
    img[i * res] = 0;
    img[i * res + (res - 1)] = 0;
  }

  // Track active foreground pixels to keep runtime < 20ms at 512x512
  let active = [];
  for (let z = 1; z < res - 1; z++) {
    const row = z * res;
    for (let x = 1; x < res - 1; x++) {
      if (img[row + x] === 1) active.push(row + x);
    }
  }

  const toRemove = [];

  for (let iter = 0; iter < maxIters; iter++) {
    let anyChanged = false;

    for (let step = 0; step < 2; step++) {
      toRemove.length = 0;
      const nextActive = [];

      for (let k = 0; k < active.length; k++) {
        const idx = active[k];
        if (img[idx] === 0) continue;

        const p2 = img[idx - res];
        const p3 = img[idx - res + 1];
        const p4 = img[idx + 1];
        const p5 = img[idx + res + 1];
        const p6 = img[idx + res];
        const p7 = img[idx + res - 1];
        const p8 = img[idx - 1];
        const p9 = img[idx - res - 1];

        const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (b < 2 || b > 6) {
          nextActive.push(idx);
          continue;
        }

        const transitions =
          (p2 === 0 && p3 === 1 ? 1 : 0) +
          (p3 === 0 && p4 === 1 ? 1 : 0) +
          (p4 === 0 && p5 === 1 ? 1 : 0) +
          (p5 === 0 && p6 === 1 ? 1 : 0) +
          (p6 === 0 && p7 === 1 ? 1 : 0) +
          (p7 === 0 && p8 === 1 ? 1 : 0) +
          (p8 === 0 && p9 === 1 ? 1 : 0) +
          (p9 === 0 && p2 === 1 ? 1 : 0);

        if (transitions !== 1) {
          nextActive.push(idx);
          continue;
        }

        const cond =
          step === 0
            ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0
            : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0;

        if (cond) {
          toRemove.push(idx);
        } else {
          nextActive.push(idx);
        }
      }

      if (toRemove.length > 0) {
        for (let k = 0; k < toRemove.length; k++) {
          img[toRemove[k]] = 0;
        }
        anyChanged = true;
      }
      active = nextActive;
    }

    if (!anyChanged) break;
  }

  return img;
}

const OFF_8 = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0],           [1, 0],
  [-1, 1],  [0, 1],  [1, 1],
];

function getNeighbors8(skel, res, idx, outBuf) {
  outBuf.length = 0;
  const x = idx % res;
  const z = (idx - x) / res;
  for (let d = 0; d < 8; d++) {
    const nx = x + OFF_8[d][0];
    const nz = z + OFF_8[d][1];
    if (nx < 0 || nx >= res || nz < 0 || nz >= res) continue;
    const nIdx = nz * res + nx;
    if (skel[nIdx] === 1) outBuf.push(nIdx);
  }
  return outBuf.length;
}

function countRingTransitions8(skel, res, idx) {
  const x = idx % res;
  const z = (idx - x) / res;
  if (x <= 0 || x >= res - 1 || z <= 0 || z >= res - 1) return 0;
  const p2 = skel[idx - res];
  const p3 = skel[idx - res + 1];
  const p4 = skel[idx + 1];
  const p5 = skel[idx + res + 1];
  const p6 = skel[idx + res];
  const p7 = skel[idx + res - 1];
  const p8 = skel[idx - 1];
  const p9 = skel[idx - res - 1];
  return (
    (p2 === 0 && p3 === 1 ? 1 : 0) +
    (p3 === 0 && p4 === 1 ? 1 : 0) +
    (p4 === 0 && p5 === 1 ? 1 : 0) +
    (p5 === 0 && p6 === 1 ? 1 : 0) +
    (p6 === 0 && p7 === 1 ? 1 : 0) +
    (p7 === 0 && p8 === 1 ? 1 : 0) +
    (p8 === 0 && p9 === 1 ? 1 : 0) +
    (p9 === 0 && p2 === 1 ? 1 : 0)
  );
}

/**
 * Branch-length-aware spur pruning:
 * - Removes short dead-end hairs (<= maxSpurSteps) sticking out of junctions into corner bulges
 * - Removes strongly curved U-hook dead-end spurs wrapping around single asphalt-invaded lots
 * - Preserves 100% of genuine straight cul-de-sacs (> maxSpurSteps) to their full real length
 * - Drops tiny disconnected 1..minIslandPixels flecks
 */
export function pruneSkeletonSpurs(srcSkel, res, maxSpurSteps = 8, minIslandPixels = 5, maxCurvedHookSteps = 46) {
  const skel = new Uint8Array(srcSkel);
  const total = res * res;
  const nb = [];
  const maxTrace = Math.max(maxSpurSteps, maxCurvedHookSteps);

  for (let pass = 0; pass < 4; pass++) {
    let removedAny = false;
    const endpoints = [];
    for (let i = 0; i < total; i++) {
      if (skel[i] !== 1) continue;
      if (getNeighbors8(skel, res, i, nb) === 1) {
        endpoints.push(i);
      }
    }

    for (let e = 0; e < endpoints.length; e++) {
      const start = endpoints[e];
      if (skel[start] !== 1) continue;
      if (getNeighbors8(skel, res, start, nb) !== 1) continue;

      const branch = [start];
      const inBranch = new Set([start]);
      let prev = start;
      let curr = nb[0];
      let hitJunction = false;
      let junctionIdx = -1;

      while (branch.length <= maxTrace) {
        const deg = getNeighbors8(skel, res, curr, nb);
        const transitions = deg >= 3 ? countRingTransitions8(skel, res, curr) : deg;
        if (transitions >= 3 || deg >= 4) {
          hitJunction = true;
          junctionIdx = curr;
          break;
        }
        if (deg <= 1) {
          // Short isolated segment (endpoint-to-endpoint): drop only if tiny fleck
          branch.push(curr);
          if (branch.length <= minIslandPixels) {
            hitJunction = true;
          }
          break;
        }
        branch.push(curr);
        inBranch.add(curr);
        // Pick the unvisited neighbor (preferring orthogonal/non-already-visited pixel across 90° L-corners)
        let next = -1;
        for (let d = 0; d < deg; d++) {
          const cand = nb[d];
          if (cand !== prev && !inBranch.has(cand)) {
            next = cand;
            break;
          }
        }
        if (next < 0) {
          hitJunction = true;
          junctionIdx = curr;
          break;
        }
        prev = curr;
        curr = next;
      }

      let shouldPrune = hitJunction && branch.length <= maxSpurSteps;

      // Also prune strongly curved U-hook dead-end spurs wrapping around a single asphalt-invaded house
      // while preserving 100% of genuine straight cul-de-sacs (chord/arc >= 0.78).
      if (!shouldPrune && hitJunction && junctionIdx >= 0 && branch.length <= maxCurvedHookSteps && branch.length >= 10) {
        let arcLen = 0;
        let prevX = branch[0] % res;
        let prevZ = (branch[0] - prevX) / res;
        for (let k = 1; k < branch.length; k++) {
          const bx = branch[k] % res;
          const bz = (branch[k] - bx) / res;
          arcLen += Math.hypot(bx - prevX, bz - prevZ);
          prevX = bx;
          prevZ = bz;
        }
        const jx = junctionIdx % res;
        const jz = (junctionIdx - jx) / res;
        arcLen += Math.hypot(jx - prevX, jz - prevZ);
        const sx = branch[0] % res;
        const sz = (branch[0] - sx) / res;
        const chordDist = Math.hypot(jx - sx, jz - sz);
        if (arcLen > 1e-4 && chordDist / arcLen < 0.76) {
          shouldPrune = true;
        }
      }

      if (shouldPrune) {
        for (let k = 0; k < branch.length; k++) {
          skel[branch[k]] = 0;
        }
        removedAny = true;
      }
    }

    if (!removedAny) break;
  }

  // Drop any tiny isolated disconnected components (<= minIslandPixels)
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  for (let i = 0; i < total; i++) {
    if (skel[i] !== 1 || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;
    while (head < tail) {
      const idx = queue[head++];
      const deg = getNeighbors8(skel, res, idx, nb);
      for (let d = 0; d < deg; d++) {
        const nIdx = nb[d];
        if (!visited[nIdx]) {
          visited[nIdx] = 1;
          queue[tail++] = nIdx;
        }
      }
    }
    if (tail <= minIslandPixels) {
      for (let k = 0; k < tail; k++) {
        skel[queue[k]] = 0;
      }
    }
  }

  return skel;
}

function pointToSegDist2D(px, pz, x0, z0, x1, z1) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-10) return Math.hypot(px - x0, pz - z0);
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / lenSq));
  return Math.hypot(px - (x0 + t * dx), pz - (z0 + t * dz));
}

function douglasPeuckerPolyline(pts, epsilon) {
  if (pts.length <= 2) return pts.slice();
  let maxDist = -1;
  let split = 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = pointToSegDist2D(pts[i][0], pts[i][1], a[0], a[1], b[0], b[1]);
    if (d > maxDist) {
      maxDist = d;
      split = i;
    }
  }
  if (maxDist > epsilon) {
    const left = douglasPeuckerPolyline(pts.slice(0, split + 1), epsilon);
    const right = douglasPeuckerPolyline(pts.slice(split), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [a, b];
}

/**
 * Converts an 8-connected 1-pixel skeleton into clean, Douglas-Peucker straightened
 * world-space street centerline segments `[x0, z0, x1, z1]`, collapsing adjacent
 * pixel junction clusters into crisp single intersection vertices.
 */
export function extractCenterlineSegments(
  skel,
  res,
  minX,
  minZ,
  sizeX,
  sizeZ,
  simplifyEps = 0.12
) {
  const total = res * res;
  const degGrid = new Uint8Array(total);
  const nb = [];

  for (let i = 0; i < total; i++) {
    if (skel[i] !== 1) continue;
    degGrid[i] = getNeighbors8(skel, res, i, nb);
  }

  const cellW = sizeX / (res - 1);
  const cellH = sizeZ / (res - 1);
  const toWorld = (idx) => {
    const x = idx % res;
    const z = (idx - x) / res;
    return [minX + x * cellW, minZ + z * cellH];
  };

  // Group adjacent junction pixels (deg >= 3) into clean single centroid hubs so 4-way crossings
  // never split into tiny offset Y-kinks.
  const hubId = new Int32Array(total).fill(-1);
  const hubPos = [];
  const q = [];
  for (let i = 0; i < total; i++) {
    if (degGrid[i] < 3 || hubId[i] !== -1) continue;
    const id = hubPos.length;
    q.length = 0;
    q.push(i);
    hubId[i] = id;
    let sumX = 0;
    let sumZ = 0;
    let count = 0;
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      const [wx, wz] = toWorld(cur);
      sumX += wx;
      sumZ += wz;
      count++;
      const d = getNeighbors8(skel, res, cur, nb);
      for (let k = 0; k < d; k++) {
        const nIdx = nb[k];
        if (degGrid[nIdx] >= 3 && hubId[nIdx] === -1) {
          hubId[nIdx] = id;
          q.push(nIdx);
        }
      }
    }
    hubPos.push([sumX / count, sumZ / count]);
  }

  const edgeKey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const visitedEdge = new Set();
  const segments = [];

  const emitPolyline = (pts) => {
    if (pts.length < 2) return;
    const simp = douglasPeuckerPolyline(pts, simplifyEps);
    for (let i = 0; i < simp.length - 1; i++) {
      const a = simp[i];
      const b = simp[i + 1];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-4) {
        segments.push([a[0], a[1], b[0], b[1]]);
      }
    }
  };

  // 1) Trace every chain starting from a node pixel (deg === 1 or deg >= 3)
  for (let i = 0; i < total; i++) {
    if (skel[i] !== 1) continue;
    const deg = degGrid[i];
    if (deg === 0 || deg === 2) continue;

    const d = getNeighbors8(skel, res, i, nb);
    const startNeighbors = nb.slice(0, d);

    for (let k = 0; k < startNeighbors.length; k++) {
      const firstStep = startNeighbors[k];
      // Skip internal edges inside the same junction hub cluster
      if (hubId[i] !== -1 && hubId[firstStep] === hubId[i]) continue;

      const ek = edgeKey(i, firstStep);
      if (visitedEdge.has(ek)) continue;
      visitedEdge.add(ek);

      const pts = [hubId[i] !== -1 ? hubPos[hubId[i]] : toWorld(i)];
      let prev = i;
      let curr = firstStep;
      let guard = 0;

      while (guard++ < res * 4) {
        if (degGrid[curr] !== 2) {
          pts.push(hubId[curr] !== -1 ? hubPos[hubId[curr]] : toWorld(curr));
          break;
        }
        pts.push(toWorld(curr));
        const nd = getNeighbors8(skel, res, curr, nb);
        const next = nb[0] === prev ? nb[1] : nb[0];
        if (next === undefined) break;
        const stepKey = edgeKey(curr, next);
        if (visitedEdge.has(stepKey)) {
          pts.push(hubId[next] !== -1 ? hubPos[hubId[next]] : toWorld(next));
          break;
        }
        visitedEdge.add(stepKey);
        prev = curr;
        curr = next;
      }

      emitPolyline(pts);
    }
  }

  // 2) Trace any remaining closed degree-2 loops (e.g., roundabouts without junctions)
  for (let i = 0; i < total; i++) {
    if (degGrid[i] !== 2) continue;
    const d = getNeighbors8(skel, res, i, nb);
    if (d < 2) continue;
    const firstStep = nb[0];
    if (visitedEdge.has(edgeKey(i, firstStep))) continue;

    const pts = [toWorld(i)];
    let prev = i;
    let curr = firstStep;
    visitedEdge.add(edgeKey(i, firstStep));
    let guard = 0;

    while (curr !== i && guard++ < res * 4) {
      pts.push(toWorld(curr));
      const nd = getNeighbors8(skel, res, curr, nb);
      if (nd < 2) break;
      const next = nb[0] === prev ? nb[1] : nb[0];
      const sk = edgeKey(curr, next);
      if (visitedEdge.has(sk)) break;
      visitedEdge.add(sk);
      prev = curr;
      curr = next;
    }
    pts.push(toWorld(i));
    emitPolyline(pts);
  }

  return segments;
}

/**
 * Full Phase 2 uniform-width street & lot-reclamation pipeline at HI_MASK_RES (1024x1024):
 * - Downsamples raw GLB road mask to 512x512, seals pinholes, extracts clean 1px medial centerlines
 * - Prunes short noise spurs (keeping real cul-de-sacs full length) & simplifies chains to straight segments
 * - Evaluates exact continuous Euclidean distance-to-centerline at 1024x1024
 * - Produces:
 *     - hiRoad: normalized binary road mask (uniform 0.49 residential streets + 1.28 Boulevard Calle 39)
 *     - sdfField: exact smooth signed distance field in grid cells (negative inside roads, positive on blocks)
 *     - reclaimedMask: pixels that were previously asphalt-invaded lots and are now reclaimed urban blocks
 *     - centerlineSegments: clean world-space street centerline segments (reusable for Phase 4 labels)
 */
export function normalizeUrbanRoadNetwork(
  rawHiRoad,
  {
    res = 1024,
    mapCenter,
    mapSize,
    mapRadius,
    roadHalfWidth = UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH,
    boulevardHalfWidth = BOULEVARD_ROAD_HALF_WIDTH,
    workRes = WORK_RES,
    simplifyEps = 0.13,
    maxSpurSteps = 11,
  }
) {
  const minX = mapCenter.x - mapSize.x * 0.5;
  const minZ = mapCenter.z - mapSize.z * 0.5;
  const cellWorldScale = mapSize.x / Math.max(1, res - 1);
  const workScale = (res - 1) / Math.max(1, workRes - 1);
  const rimRoadCutoff = mapRadius * 0.946;

  // 1) Downsample rawHiRoad -> workRes (512x512) using 2x2 OR so thin alleys never break before thinning
  const workMask = new Uint8Array(workRes * workRes);
  const c35NorthNormInv = 1 / Math.hypot(1, CALLE_35_NORTH_SLOPE);
  const c35SouthNormInv = 1 / Math.hypot(1, CALLE_35_SOUTH_SLOPE);
  const c35NorthEndZ = -14.10;
  const c35SouthEndZ = 7.88;
  const c35NorthEndX = getCalle35CenterX(c35NorthEndZ);
  const c35SouthEndX = getCalle35CenterX(c35SouthEndZ);

  // Analytical straight spines for the Iglesia El Bosque / Av. 66 East / Calle 47 / Vía 207 / Diag. 66 / Parque Okayama sector
  // (Removes the squeezed redundant C. 45B–Calle 47 block so remaining blocks align cleanly with Av. 62, Av. 62A & Vía 207!)
  const av66WestNormInv = 1 / Math.hypot(1, AV66_WEST_SLOPE);
  const av66NormInv = 1 / Math.hypot(1, AV66_EAST_SLOPE);
  const av68NormInv = 1 / Math.hypot(1, AV68_SLOPE);
  const c43NormInv = 1 / Math.hypot(1, CALLE_43_SLOPE);
  const c45NormInv = 1 / Math.hypot(1, CALLE_45_SLOPE);
  const c45aNormInv = 1 / Math.hypot(1, CALLE_45A_SLOPE);
  const c47NormInv = 1 / Math.hypot(1, CALLE_47_SLOPE);

  // Straight analytical Av. 66 west passing the south edge of Parque El Bosque (C. 33 -> C. 35 -> Bulevar C. 39)
  const av66WestStartX = -11.8;
  const av66WestEndX = 0.65;
  const av66WestStartZ = getAv66WestCenterZ(av66WestStartX);
  const av66WestEndZ = getAv66WestCenterZ(av66WestEndX);

  const av66StartX = 0.65;
  const av66EndX = RUTA_207_AV66_X; // Terminates cleanly on smooth Vía 207 (12.81, 5.058)
  const av66StartZ = getAv66EastCenterZ(av66StartX);
  const av66EndZ = getAv66EastCenterZ(av66EndX);

  const av66aStartX = 6.385; // Exact C. 45 intersection
  const av66aEndX = 11.53;   // Exact smooth Vía 207 intersection (11.53, 6.80)
  const av66aStartZ = getAv66AEastCenterZ(av66aStartX);
  const av66aEndZ = getAv66AEastCenterZ(av66aEndX);

  const av66bStartX = 5.845; // Exact C. 45 intersection
  const av66bEndX = AV66B_CUL_DE_SAC.x; // Short dead-end cul-de-sac (no roundabout island)
  const av66bStartZ = getAv66BEastCenterZ(av66bStartX);
  const av66bEndZ = getAv66BEastCenterZ(av66bEndX);

  const av66cStartX = 5.47;  // Exact C. 45 intersection (5.47, 8.60)
  const av66cEndX = 6.95;    // Clean parallel residential cul-de-sac south of Av. 66B
  const av66cStartZ = getAv66CEastCenterZ(av66cStartX);
  const av66cEndZ = getAv66CEastCenterZ(av66cEndX);

  const c43StartZ = -17.20;
  const c43EndZ = 10.252; // Exact straightened Av. 68 T-junction (2.931, 10.252)
  const c43StartX = getCalle43CenterX(c43StartZ);
  const c43EndX = getCalle43CenterX(c43EndZ);
  const c45StartZ = -15.70;
  const c45EndZ = 10.645; // Exact straightened Av. 68 T-junction (4.870, 10.645)
  const c45StartX = getCalle45CenterX(c45StartZ);
  const c45EndX = getCalle45CenterX(c45EndZ);
  const c45aStartZ = -7.046;
  const c45aEndZ = 3.98;
  const c45aStartX = getCalle45ACenterX(c45aStartZ);
  const c45aEndX = getCalle45ACenterX(c45aEndZ);
  const c47StartZ = -7.394;
  const c47EndZ = 4.57;
  const c47StartX = getCalle47CenterX(c47StartZ);
  const c47EndX = getCalle47CenterX(c47EndZ);

  const buildPolySegs = (pts) => {
    const out = [];
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const lenSq = dx * dx + dz * dz;
      out.push([x0, z0, dx, dz, lenSq > 1e-10 ? 1 / lenSq : 0]);
    }
    return { segs: out, minX, maxX, minZ, maxZ };
  };
  const distToPolySegs = (px, pz, poly, maxRadius = 1.35) => {
    const segs = poly.segs || poly;
    if (poly.minX !== undefined) {
      if (
        px < poly.minX - maxRadius ||
        px > poly.maxX + maxRadius ||
        pz < poly.minZ - maxRadius ||
        pz > poly.maxZ + maxRadius
      ) {
        return 1e9;
      }
    }
    let minD = 1e9;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const vx = px - s[0];
      const vz = pz - s[1];
      let t = (vx * s[2] + vz * s[3]) * s[4];
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const d = Math.hypot(vx - t * s[2], vz - t * s[3]);
      if (d < minD) minD = d;
    }
    return minD;
  };

  const r207PolySegs = buildPolySegs(RUTA_207_POLYLINE);
  const diag66PolySegs = buildPolySegs(DIAG_66_POLYLINE);
  const southPhase2PolySegs = [
    buildPolySegs(CALLE_DAMAS_POLYLINE),
    buildPolySegs(AV11_SOUTH_POLYLINE),
    buildPolySegs(LOS_DORADOS_NORTH_POLYLINE),
    buildPolySegs(LOS_DORADOS_MID_POLYLINE),
    buildPolySegs(SE_PLAZA_LOOP_POLYLINE),
  ];
  const damasPolySegs = southPhase2PolySegs[0];
  const seLoopPolySegs = southPhase2PolySegs[4];
  const av56NePolySegs = buildPolySegs(AV56_NE_POLYLINE);
  const av58NePolySegs = buildPolySegs(AV58_NE_POLYLINE);
  const av58aNePolySegs = buildPolySegs(AV58A_NE_POLYLINE);
  const av60EastPolySegs = buildPolySegs(AV60_EAST_POLYLINE);
  const c41NorthPolySegs = buildPolySegs(CALLE_41_NORTH_POLYLINE);
  const c41SouthConnPolySegs = buildPolySegs(CALLE_41_SOUTH_CONNECTOR);
  const c45aNorthPolySegs = buildPolySegs(CALLE_45A_NORTH_POLYLINE);
  const av62PolySegs = buildPolySegs(AV62_POLYLINE);
  const av62aPolySegs = buildPolySegs(AV62A_POLYLINE);
  const av64aPolySegs = buildPolySegs(AV64A_POLYLINE);
  const av66OkayamaPolySegs = buildPolySegs(AV66_OKAYAMA_POLYLINE);
  const av68PolySegs = buildPolySegs(AV68_POLYLINE);
  // Crisp straight south connector for C. 41 bridging its legacy Av. 68 end (0.95, 9.46) seamlessly down to straightened Av. 68 (0.86, 9.833)
  const c41Av68PolySegs = buildPolySegs([
    [1.14, 8.68],
    [0.86, getAv68CenterZ(0.86)],
  ]);
  const c49PolySegs = buildPolySegs(CALLE_49_POLYLINE);
  const c49aPolySegs = buildPolySegs(CALLE_49A_POLYLINE);
  const av68aPolySegs = buildPolySegs(AV68A_POLYLINE);

  const sampleRaw2x2 = (wxIdx, sz0, sz1) => {
    const sx0 = Math.min(res - 1, Math.floor(wxIdx * workScale));
    const sx1 = Math.min(res - 1, Math.ceil(wxIdx * workScale));
    return (
      rawHiRoad[sz0 * res + sx0] === 1 ||
      rawHiRoad[sz0 * res + sx1] === 1 ||
      rawHiRoad[sz1 * res + sx0] === 1 ||
      rawHiRoad[sz1 * res + sx1] === 1
    );
  };

  for (let wzIdx = 1; wzIdx < workRes - 1; wzIdx++) {
    const wz = minZ + (wzIdx / (workRes - 1)) * mapSize.z;
    const sz0 = Math.min(res - 1, Math.floor(wzIdx * workScale));
    const sz1 = Math.min(res - 1, Math.ceil(wzIdx * workScale));
    const outRow = wzIdx * workRes;
    const c35Cx = getCalle35CenterX(wz);
    const c35NormInv = wz <= CALLE_35_AV66_Z ? c35NorthNormInv : c35SouthNormInv;
    const inCalle35Corridor = wz >= c35NorthEndZ && wz <= c35SouthEndZ;
    // Genuine east-west avenues & connectors crossing Calle 35
    const isCrossStreetBand =
      wz <= -13.85 ||
      (wz >= -12.45 && wz <= -11.65) || // Av. 58
      (wz >= -9.65 && wz <= -8.85) ||   // Av. 58A
      (wz >= -6.95 && wz <= -6.05) ||   // Av. 60
      (wz >= 0.85 && wz <= 1.65) ||     // Av. 66
      wz >= 7.65;                       // Av. 68
    const isC33AConnectorBand = wz >= -4.95 && wz <= -4.15;

    const c43Cx = getCalle43CenterX(wz);
    const c45Cx = getCalle45CenterX(wz);
    const c45aCx = getCalle45ACenterX(wz);
    const c47Cx = getCalle47CenterX(wz);
    const r207Cx = getRuta207SectorCenterX(wz);
    const c49Cx = getCalle49CenterX(wz);
    const inC43Span = wz >= c43StartZ && wz <= c43EndZ;
    const inC45Span = wz >= c45StartZ && wz <= c45EndZ;
    const inC45aSpan = wz >= c45aStartZ && wz <= c45aEndZ;
    const inC47Span = wz >= c47StartZ && wz <= c47EndZ;

    for (let wxIdx = 1; wxIdx < workRes - 1; wxIdx++) {
      const wx = minX + (wxIdx / (workRes - 1)) * mapSize.x;
      if (Math.hypot(wx - mapCenter.x, wz - mapCenter.z) > rimRoadCutoff) continue;
      if (
        isInCentralPark(wx, wz) ||
        isInChurchLot(wx, wz, 0.0) ||
        isInChurchMiniPark(wx, wz, 0.0) ||
        isInOkayamaPark(wx, wz, 0.0) ||
        isInClavelonesPark(wx, wz, 0.0) ||
        isInSauquitosPark(wx, wz, 0.0) ||
        isInArpozaPark(wx, wz, 0.0) ||
        isInBosqueTresPark(wx, wz, 0.0) ||
        isInAv66bPocketPark(wx, wz, 0.0) ||
        isInWestPocketParks(wx, wz, 0.0) ||
        isInBulevarEndLandmark(wx, wz, 0.0) ||
        isInPeriSanAntonio(wx, wz, 0.0) ||
        isInTiribiClearedZone(wx, wz, 0.0)
      ) {
        continue;
      }

      // Clean entire Av. 68 corridor (Clavelones / C. 35 -> C. 35A -> C. 37 -> C. 37A -> Bulevar C. 39 -> C. 41 -> Calle 43 -> C. 45 -> Vía 207)
      // Erases all crooked legacy GLB Av. 68 curves/bulges on both curbs while keeping clean perpendicular north cross-streets!
      const av68Cz = getAv68CenterZ(wx);
      const av68NorthCleanPad = wx >= -0.25 && wx <= 6.85 ? 1.18 : 0.68;
      if (
        wx >= -10.75 &&
        wx <= r207Cx - 0.35 &&
        wz >= av68Cz - av68NorthCleanPad &&
        wz <= av68Cz + 0.72
      ) {
        const onAv68Spine =
          wx >= -10.65 &&
          wx <= 7.66 &&
          Math.abs(wz - av68Cz) * av68NormInv <= 0.14;
        const onC35Feed = inCalle35Corridor && wz <= av68Cz + 0.08 && Math.abs(wx - c35Cx) * c35NormInv <= 0.14;
        const onBlvdFeed = wz <= BOULEVARD_END_Z + 0.08 && Math.abs(wx - getBoulevardCenterX(wz)) <= 0.66;
        const onC41Feed = wz <= av68Cz + 0.08 && distToPolySegs(wx, wz, c41Av68PolySegs) <= 0.14;
        const onC43Feed = inC43Span && wz <= av68Cz + 0.08 && Math.abs(wx - c43Cx) * c43NormInv <= 0.14;
        const onC45Feed = inC45Span && wz <= av68Cz + 0.08 && Math.abs(wx - c45Cx) * c45NormInv <= 0.14;
        // Genuine north-side residential T-junction streets west of Bulevar C. 39 (C. 35A, C. 37, C. 37A):
        // Project north along the authentic -0.215 street grid slope to zProbe = av68Cz - 0.64 (clear of legacy Av. 68 curbs)
        // so C. 35A, C. 37, and C. 37A connect straight into Av. 68 with zero gaps, kinks, or curb bulges!
        let onWestCrossFeed = false;
        if (wx >= -8.35 && wx <= -1.78 && wz <= av68Cz + 0.04) {
          const zProbe = av68Cz - 0.64;
          const xProbe = wx + -0.215 * (zProbe - wz);
          const pxIdx = Math.round(((xProbe - minX) / mapSize.x) * (res - 1));
          const pzIdx = Math.round(((zProbe - minZ) / mapSize.z) * (res - 1));
          if (pxIdx >= 1 && pxIdx < res - 1 && pzIdx >= 1 && pzIdx < res - 1) {
            onWestCrossFeed = rawHiRoad[pzIdx * res + pxIdx] === 1;
          }
        }
        if (
          onAv68Spine ||
          onC35Feed ||
          onBlvdFeed ||
          onC41Feed ||
          onC43Feed ||
          onC45Feed ||
          onWestCrossFeed
        ) {
          workMask[outRow + wxIdx] = 1;
        }
        continue;
      }

      // Replace the crooked raw GLB Calle 35 across its ENTIRE trajectory (Av. 58 -> Av. 68)
      // with a single unbroken ruler-straight spine while keeping all cross-avenues intact
      if (inCalle35Corridor && Math.abs(wx - c35Cx) <= 0.65) {
        const distC35 = Math.abs(wx - c35Cx) * c35NormInv;
        if (distC35 <= 0.14) {
          workMask[outRow + wxIdx] = 1;
        } else if (isCrossStreetBand || (isC33AConnectorBand && wx < c35Cx)) {
          if (sampleRaw2x2(wxIdx, sz0, sz1)) {
            workMask[outRow + wxIdx] = 1;
          }
        }
        continue;
      }

      // Clean entire NE grid east of Bulevar C. 39 and north of Av. 60:
      // Replaces raw GLB Y-forks, crooked stubs, and rim wedges with ruler-straight uniform-width avenues & streets to the circular rim
      const blvdXAtZ = getBoulevardCenterX(wz);
      const av60Cz = getAv60EastCenterZ(wx);
      if (wz >= -20.2 && wz <= av60Cz + 0.55 && wx >= blvdXAtZ + 0.66) {
        const onNeSpine =
          distToPolySegs(wx, wz, av60EastPolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av58aNePolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av58NePolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av56NePolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, c41NorthPolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, c41SouthConnPolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, c45aNorthPolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, r207PolySegs) <= 0.14 ||
          (inC43Span && Math.abs(wx - c43Cx) * c43NormInv <= 0.14) ||
          (inC45Span && Math.abs(wx - c45Cx) * c45NormInv <= 0.14) ||
          (inC45aSpan && wz >= av60Cz - 0.12 && Math.abs(wx - c45aCx) * c45aNormInv <= 0.14) ||
          (inC47Span && wz >= av60Cz - 0.12 && Math.abs(wx - c47Cx) * c47NormInv <= 0.14);
        if (onNeSpine) {
          workMask[outRow + wxIdx] = 1;
        }
        continue;
      }

      // Clean entire east sector (Vía 207 / Ruta 207, continuous Diag. 66, Av. 60 east, Av. 62, Av. 62A, Av. 66 east, C. 49, C. 49A, Av. 68A,
      // and Parque Okayama perimeter) to eliminate white triangle slivers, U-hooks, NE rim horns, double roads, and dead-end stubs
      const inEastOkayamaGrid =
        wz >= -7.9 &&
        wz <= 16.5 &&
        wx >= r207Cx - 0.85;

      if (inEastOkayamaGrid) {
        const onEastSpine =
          distToPolySegs(wx, wz, r207PolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, diag66PolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av60EastPolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av62PolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av62aPolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av64aPolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av66OkayamaPolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, c49PolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, c49aPolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av68PolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av68aPolySegs) <= 0.14;
        if (onEastSpine) {
          workMask[outRow + wxIdx] = 1;
        } else {
          // Keep only genuine cross-avenues without letting phantom horns leak past Vía 207 or north of Av. 60
          const allowEastCross =
            (wx < r207Cx - 0.35 && Math.abs(wz - getAv66EastCenterZ(wx)) <= 0.45) || // Av. 66 west
            (wx < r207Cx - 0.35 && Math.abs(wz - getAv66AEastCenterZ(wx)) <= 0.45) || // Av. 66A west
            (wx > c49Cx + 0.35 && wz >= 1.15 && wz <= 2.15); // Av. 64A east of C. 49
          if (allowEastCross && sampleRaw2x2(wxIdx, sz0, sz1)) {
            workMask[outRow + wxIdx] = 1;
          }
        }
        continue;
      }

      // Clean C. 45 <-> Vía 207 reorder zone (Av. 60 down to Av. 66):
      // Aligns Av. 60, Av. 62, Av. 62A, C. 45A, Calle 47 & Av. 66 with crisp uniform corners and zero incomplete stubs or spikes
      const av66Cz = getAv66EastCenterZ(wx);
      if (
        wx >= c45Cx + 0.32 &&
        wx < r207Cx - 0.35 &&
        wz >= av60Cz - 0.55 &&
        wz <= av66Cz + 0.55
      ) {
        const onCleanReorderSpine =
          distToPolySegs(wx, wz, av60EastPolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av62PolySegs) <= 0.14 ||
          distToPolySegs(wx, wz, av62aPolySegs) <= 0.14 ||
          (inC45aSpan && Math.abs(wx - c45aCx) * c45aNormInv <= 0.14) ||
          (inC47Span && Math.abs(wx - c47Cx) * c47NormInv <= 0.14) ||
          (wx >= av66StartX && wx <= av66EndX && Math.abs(wz - av66Cz) * av66NormInv <= 0.14);
        if (onCleanReorderSpine) {
          workMask[outRow + wxIdx] = 1;
        }
        continue;
      }

      // Straighten Av. 66 West (C. 33 -> C. 35 -> Parque El Bosque south edge -> Bulevar C. 39)
      const av66WestCz = getAv66WestCenterZ(wx);
      if (wx >= av66WestStartX && wx <= 0.15 && Math.abs(wz - av66WestCz) <= 0.56) {
        if (Math.abs(wz - av66WestCz) * av66WestNormInv <= 0.14) {
          workMask[outRow + wxIdx] = 1;
        } else {
          // Preserve genuine perpendicular cross-streets (C. 33, C. 35, C. 35A, C. 37, C. 37A) without wavy curb notches
          const isNorthOfAv66 = wz < av66WestCz - 0.16 && wz > av66WestCz - 0.60;
          const isSouthOfAv66 = wz > av66WestCz + 0.16 && wz < av66WestCz + 0.60;
          const nearWestCross =
            (isNorthOfAv66 && wx <= -7.0 && sampleRaw2x2(wxIdx, sz0, sz1)) ||
            (isSouthOfAv66 && sampleRaw2x2(wxIdx, sz0, sz1));
          if (nearWestCross) {
            workMask[outRow + wxIdx] = 1;
          }
        }
        continue;
      }

      // Straighten Av. 66 East (C. 39 -> Vía 207), Av. 66A, Av. 66B, Av. 66C, Calle 43, C. 45, C. 45A & Calle 47
      const av66aCz = getAv66AEastCenterZ(wx);
      const av66bCz = getAv66BEastCenterZ(wx);
      const av66cCz = getAv66CEastCenterZ(wx);
      const inAv66Corridor = wx >= 0.65 && wx <= av66EndX + 0.35 && Math.abs(wz - av66Cz) <= 0.72;
      const inAv66aCorridor = wx >= 6.15 && wx <= av66aEndX + 0.35 && Math.abs(wz - av66aCz) <= 0.78;
      const inAv66bCorridor = wx >= 5.65 && wx <= 9.60 && Math.abs(wz - av66bCz) <= 0.74;
      const inAv66cCorridor = wx >= 5.30 && wx <= 7.60 && Math.abs(wz - av66cCz) <= 0.65;
      const inC43Corridor = inC43Span && Math.abs(wx - c43Cx) <= 0.62;
      const inC45Corridor = inC45Span && Math.abs(wx - c45Cx) <= 0.72;
      const inC45aCorridor = inC45aSpan && Math.abs(wx - c45aCx) <= 0.65;

      if (
        inAv66Corridor ||
        inAv66aCorridor ||
        inAv66bCorridor ||
        inAv66cCorridor ||
        inC43Corridor ||
        inC45Corridor ||
        inC45aCorridor
      ) {
        const onAv66Spine = wx >= av66StartX && wx <= av66EndX && Math.abs(wz - av66Cz) * av66NormInv <= 0.14;
        const onAv66aSpine = wx >= av66aStartX && wx <= av66aEndX && Math.abs(wz - av66aCz) * av66NormInv <= 0.14;
        const onAv66bSpine = wx >= av66bStartX && wx <= av66bEndX && Math.abs(wz - av66bCz) * av66NormInv <= 0.14;
        const rotDistWork = Math.hypot(wx - AV66B_CUL_DE_SAC.x, wz - AV66B_CUL_DE_SAC.z);
        const onAv66bRotonda = rotDistWork <= AV66B_CUL_DE_SAC.radius - 0.04;
        const onAv66cSpine = wx >= av66cStartX && wx <= av66cEndX && Math.abs(wz - av66cCz) * av66NormInv <= 0.14;
        const onC43Spine = inC43Span && Math.abs(wx - c43Cx) * c43NormInv <= 0.14;
        const onC45Spine = inC45Span && Math.abs(wx - c45Cx) * c45NormInv <= 0.14;
        const onC45aSpine = inC45aSpan && Math.abs(wx - c45aCx) * c45aNormInv <= 0.14;
        const onAv60EastSpine = wx >= 7.45 && distToPolySegs(wx, wz, av60EastPolySegs) <= 0.14;
        const onAv62WestSpine = wx >= 10.95 && wx <= 12.2 && distToPolySegs(wx, wz, av62PolySegs) <= 0.14;
        const onAv62aWestSpine = wx >= 8.55 && wx <= 11.4 && distToPolySegs(wx, wz, av62aPolySegs) <= 0.14;
        if (
          onAv66Spine ||
          onAv66aSpine ||
          onAv66bSpine ||
          onAv66bRotonda ||
          onAv66cSpine ||
          onC43Spine ||
          onC45Spine ||
          onC45aSpine ||
          onAv60EastSpine ||
          onAv62WestSpine ||
          onAv62aWestSpine
        ) {
          workMask[outRow + wxIdx] = 1;
        } else {
          // Preserve genuine perpendicular cross-streets feeding into Av. 66 / C. 43 / C. 45 / C. 45A
          const allowCross =
            (inAv66Corridor && wx >= 2.15 && wx <= 3.35) || // C. 41
            (inC43Corridor && wz <= -6.10) ||
            (inC45Corridor && wz <= -6.10);
          if (allowCross && sampleRaw2x2(wxIdx, sz0, sz1)) {
            workMask[outRow + wxIdx] = 1;
          }
        }
        continue;
      }

      if (sampleRaw2x2(wxIdx, sz0, sz1)) {
        workMask[outRow + wxIdx] = 1;
      }
    }
  }

  // 2) Seal road-splitting slivers & pinholes -> Zhang-Suen thinning -> smart spur & U-hook pruning -> straight vector centerlines
  const sealed = sealSmallRoadPinholes(workMask, workRes, 110);
  const rawSkel = zhangSuenThinning(sealed, workRes, 64);
  const cleanSkel = pruneSkeletonSpurs(rawSkel, workRes, maxSpurSteps, 16, 48);
  const centerlineSegments = extractCenterlineSegments(
    cleanSkel,
    workRes,
    minX,
    minZ,
    mapSize.x,
    mapSize.z,
    simplifyEps
  );

  // 3) Exact continuous narrow-band Euclidean distance to every straight centerline segment at full res (1024x1024)
  const total = res * res;
  const maxBandWorld = Math.max(1.2, roadHalfWidth + 14 * cellWorldScale);
  const segDist = new Float32Array(total).fill(maxBandWorld);
  const invCellX = (res - 1) / Math.max(mapSize.x, 1e-4);
  const invCellZ = (res - 1) / Math.max(mapSize.z, 1e-4);
  const bandWorld = roadHalfWidth + 12 * cellWorldScale;
  const padX = Math.ceil(bandWorld * invCellX);
  const padZ = Math.ceil(bandWorld * invCellZ);

  for (let s = 0; s < centerlineSegments.length; s++) {
    const seg = centerlineSegments[s];
    const x0 = seg[0];
    const z0 = seg[1];
    const x1 = seg[2];
    const z1 = seg[3];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const lenSq = dx * dx + dz * dz;
    const invLenSq = lenSq > 1e-10 ? 1 / lenSq : 0;

    const minEx = Math.min(x0, x1);
    const maxEx = Math.max(x0, x1);
    const minEz = Math.min(z0, z1);
    const maxEz = Math.max(z0, z1);

    const gx0 = Math.max(0, Math.floor((minEx - minX) * invCellX) - padX);
    const gx1 = Math.min(res - 1, Math.ceil((maxEx - minX) * invCellX) + padX);
    const gz0 = Math.max(0, Math.floor((minEz - minZ) * invCellZ) - padZ);
    const gz1 = Math.min(res - 1, Math.ceil((maxEz - minZ) * invCellZ) + padZ);

    for (let gz = gz0; gz <= gz1; gz++) {
      const wz = minZ + (gz / (res - 1)) * mapSize.z;
      const row = gz * res;
      const pz = wz - z0;
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = minX + (gx / (res - 1)) * mapSize.x;
        const px = wx - x0;
        let t = invLenSq > 0 ? (px * dx + pz * dz) * invLenSq : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const d = Math.hypot(px - t * dx, pz - t * dz);
        if (d < segDist[row + gx]) {
          segDist[row + gx] = d;
        }
      }
    }
  }

  // 4) Combine exact uniform residential SDF + analytical Boulevard Calle 39 + strict Parque & Church protection
  const hiRoad = new Uint8Array(total);
  const reclaimedMask = new Uint8Array(total);
  const sdfField = new Float32Array(total);
  const invCellWorld = 1 / Math.max(cellWorldScale, 1e-5);
  const clampCells = 14.0;

  // Precompute analytical straight segments for Calle 35 + Iglesia El Bosque / Av. 66 East sector
  const distToSeg = (px, pz, x0, z0, dx, dz, invLenSq) => {
    const minX = dx >= 0 ? x0 : x0 + dx;
    const maxX = dx >= 0 ? x0 + dx : x0;
    const minZ = dz >= 0 ? z0 : z0 + dz;
    const maxZ = dz >= 0 ? z0 + dz : z0;
    if (px < minX - 1.2 || px > maxX + 1.2 || pz < minZ - 1.2 || pz > maxZ + 1.2) {
      return 1e9;
    }
    const vx = px - x0;
    const vz = pz - z0;
    let t = (vx * dx + vz * dz) * invLenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    return Math.hypot(vx - t * dx, vz - t * dz);
  };

  const c35Seg0Dx = CALLE_35_AV66_X - c35NorthEndX;
  const c35Seg0Dz = CALLE_35_AV66_Z - c35NorthEndZ;
  const c35Seg0InvLenSq = 1 / (c35Seg0Dx * c35Seg0Dx + c35Seg0Dz * c35Seg0Dz);
  const c35Seg1Dx = c35SouthEndX - CALLE_35_AV66_X;
  const c35Seg1Dz = c35SouthEndZ - CALLE_35_AV66_Z;
  const c35Seg1InvLenSq = 1 / (c35Seg1Dx * c35Seg1Dx + c35Seg1Dz * c35Seg1Dz);

  const av66WestDx = av66WestEndX - av66WestStartX;
  const av66WestDz = av66WestEndZ - av66WestStartZ;
  const av66WestInvLenSq = 1 / (av66WestDx * av66WestDx + av66WestDz * av66WestDz);
  const av66Dx = av66EndX - av66StartX;
  const av66Dz = av66EndZ - av66StartZ;
  const av66InvLenSq = 1 / (av66Dx * av66Dx + av66Dz * av66Dz);
  const av66aDx = av66aEndX - av66aStartX;
  const av66aDz = av66aEndZ - av66aStartZ;
  const av66aInvLenSq = 1 / (av66aDx * av66aDx + av66aDz * av66aDz);
  const av66bDx = av66bEndX - av66bStartX;
  const av66bDz = av66bEndZ - av66bStartZ;
  const av66bInvLenSq = 1 / (av66bDx * av66bDx + av66bDz * av66bDz);
  const av66cDx = av66cEndX - av66cStartX;
  const av66cDz = av66cEndZ - av66cStartZ;
  const av66cInvLenSq = 1 / (av66cDx * av66cDx + av66cDz * av66cDz);
  const c43Dx = c43EndX - c43StartX;
  const c43Dz = c43EndZ - c43StartZ;
  const c43InvLenSq = 1 / (c43Dx * c43Dx + c43Dz * c43Dz);
  const c45Dx = c45EndX - c45StartX;
  const c45Dz = c45EndZ - c45StartZ;
  const c45InvLenSq = 1 / (c45Dx * c45Dx + c45Dz * c45Dz);
  const c45aDx = c45aEndX - c45aStartX;
  const c45aDz = c45aEndZ - c45aStartZ;
  const c45aInvLenSq = 1 / (c45aDx * c45aDx + c45aDz * c45aDz);
  const c47Dx = c47EndX - c47StartX;
  const c47Dz = c47EndZ - c47StartZ;
  const c47InvLenSq = 1 / (c47Dx * c47Dx + c47Dz * c47Dz);

  for (let gz = 0; gz < res; gz++) {
    const wz = minZ + (gz / (res - 1)) * mapSize.z;
    const bx = getBoulevardCenterX(wz);
    const inBlvdZ = wz > -20.5 && wz < BOULEVARD_END_Z;
    const inCalle35BandZ = wz >= c35NorthEndZ - 0.8 && wz <= c35SouthEndZ + 0.12;
    const c35ApproxX = getCalle35CenterX(wz);
    const inChurchSectorZ = wz >= -7.9 && wz <= 17.5;
    const inNeSectorZ = wz >= -20.2 && wz <= -5.7;
    const row = gz * res;

    for (let gx = 0; gx < res; gx++) {
      const wx = minX + (gx / (res - 1)) * mapSize.x;
      const idx = row + gx;
      const r = Math.hypot(wx - mapCenter.x, wz - mapCenter.z);

      const localRimCutoff =
        wx >= 15.0 && wz >= -10.3 && wz <= -3.0 ? mapRadius * 0.964 : rimRoadCutoff;
      if (r >= localRimCutoff) {
        sdfField[idx] = clampCells;
        continue;
      }

      // Signed distance in world units: < 0 inside street, > 0 on sidewalk/block
      let roadSdfWorld = segDist[idx] - roadHalfWidth;

      if (inBlvdZ) {
        const blvdSdf = Math.abs(wx - bx) - boulevardHalfWidth;
        if (blvdSdf < roadSdfWorld) {
          roadSdfWorld = blvdSdf;
        }
      }

      // Analytical ruler-straight Calle 35 (continuous 2-segment polyline: Av. 58 -> Av. 66 -> Av. 68)
      if (inCalle35BandZ && Math.abs(wx - c35ApproxX) < 1.1) {
        const d0 = distToSeg(wx, wz, c35NorthEndX, c35NorthEndZ, c35Seg0Dx, c35Seg0Dz, c35Seg0InvLenSq);
        const d1 = distToSeg(wx, wz, CALLE_35_AV66_X, CALLE_35_AV66_Z, c35Seg1Dx, c35Seg1Dz, c35Seg1InvLenSq);
        const c35Sdf = (d0 < d1 ? d0 : d1) - roadHalfWidth;
        if (c35Sdf < roadSdfWorld) {
          roadSdfWorld = c35Sdf;
        }
      }

      // Analytical ruler-straight Av. 66 West (C. 33 -> C. 35 -> south edge of Parque El Bosque -> Bulevar C. 39)
      if (wx >= av66WestStartX - 0.5 && wx <= av66WestEndX + 0.35 && wz >= 0.0 && wz <= 3.0) {
        const av66WestSdf = distToSeg(wx, wz, av66WestStartX, av66WestStartZ, av66WestDx, av66WestDz, av66WestInvLenSq) - roadHalfWidth;
        if (av66WestSdf < roadSdfWorld) {
          roadSdfWorld = av66WestSdf;
        }
      }

      // Analytical NE grid east of Bulevar C. 39 (uniform 0.49 width, straight to circular rim)
      if (inNeSectorZ && wx >= bx + 0.64) {
        const neResSdf =
          Math.min(
            distToPolySegs(wx, wz, av60EastPolySegs),
            distToPolySegs(wx, wz, av58aNePolySegs),
            distToPolySegs(wx, wz, av58NePolySegs),
            distToPolySegs(wx, wz, av56NePolySegs),
            distToPolySegs(wx, wz, c41NorthPolySegs),
            distToPolySegs(wx, wz, c41SouthConnPolySegs),
            distToPolySegs(wx, wz, c45aNorthPolySegs),
            distToSeg(wx, wz, c43StartX, c43StartZ, c43Dx, c43Dz, c43InvLenSq),
            distToSeg(wx, wz, c45StartX, c45StartZ, c45Dx, c45Dz, c45InvLenSq)
          ) - roadHalfWidth;
        if (neResSdf < roadSdfWorld) {
          roadSdfWorld = neResSdf;
        }
      }

      // Analytical C. 41 south T-junction connector into straightened Av. 60 (removes blocking sidewalk slab)
      if (wx >= 3.2 && wx <= 4.55 && wz >= -6.45 && wz <= -4.25) {
        const c41SouthSdf = distToPolySegs(wx, wz, c41SouthConnPolySegs) - roadHalfWidth;
        if (c41SouthSdf < roadSdfWorld) {
          roadSdfWorld = c41SouthSdf;
        }
      }

      // Analytical Av. 68 ruler-straight continuous street centerline (Parque Los Clavelones -> C.35 -> Bulevar C.39 -> C.41 -> Calle 43 -> C.45 -> Vía 207)
      if (wx >= -11.0 && wx <= 8.2 && wz >= 7.0 && wz <= 12.2) {
        let av68Sdf = distToPolySegs(wx, wz, av68PolySegs) - roadHalfWidth;
        if (wx >= 0.3 && wx <= 1.7 && wz >= 8.3 && wz <= 10.2) {
          const c41ConnSdf = distToPolySegs(wx, wz, c41Av68PolySegs) - roadHalfWidth;
          if (c41ConnSdf < av68Sdf) av68Sdf = c41ConnSdf;
        }
        if (av68Sdf < roadSdfWorld) {
          roadSdfWorld = av68Sdf;
        }
      }

      // Dedicated uniform arterial highway width for Vía 207 / Ruta Nacional Secundaria 207 (Av. 58A -> south rim)
      if (wx >= -2.6 && wz >= -10.2 && wz <= 21.0) {
        const r207Sdf = distToPolySegs(wx, wz, r207PolySegs) - RUTA_207_HALF_WIDTH;
        if (r207Sdf < roadSdfWorld) {
          roadSdfWorld = r207Sdf;
        }
      }

      // Analytical ruler-straight Iglesia / Av. 66 / Calle 47 / Av. 62 / Av. 62A / continuous Diag. 66 / C. 49 / C. 49A / Av. 68A grid
      if (inChurchSectorZ && wx >= 0.0) {
        let minChurchRoad =
          Math.min(
            distToSeg(wx, wz, av66StartX, av66StartZ, av66Dx, av66Dz, av66InvLenSq),
            distToSeg(wx, wz, av66aStartX, av66aStartZ, av66aDx, av66aDz, av66aInvLenSq),
            distToSeg(wx, wz, av66bStartX, av66bStartZ, av66bDx, av66bDz, av66bInvLenSq),
            distToSeg(wx, wz, av66cStartX, av66cStartZ, av66cDx, av66cDz, av66cInvLenSq),
            distToSeg(wx, wz, c43StartX, c43StartZ, c43Dx, c43Dz, c43InvLenSq),
            distToSeg(wx, wz, c45StartX, c45StartZ, c45Dx, c45Dz, c45InvLenSq),
            distToSeg(wx, wz, c45aStartX, c45aStartZ, c45aDx, c45aDz, c45aInvLenSq),
            distToSeg(wx, wz, c47StartX, c47StartZ, c47Dx, c47Dz, c47InvLenSq)
          ) - roadHalfWidth;
        if (wx >= 2.2) {
          const eastResSdf =
            Math.min(
              distToPolySegs(wx, wz, diag66PolySegs),
              distToPolySegs(wx, wz, av60EastPolySegs),
              distToPolySegs(wx, wz, av62PolySegs),
              distToPolySegs(wx, wz, av62aPolySegs),
              distToPolySegs(wx, wz, av64aPolySegs),
              distToPolySegs(wx, wz, av66OkayamaPolySegs),
              distToPolySegs(wx, wz, c49PolySegs),
              distToPolySegs(wx, wz, c49aPolySegs),
              distToPolySegs(wx, wz, av68aPolySegs)
            ) - roadHalfWidth;
          if (eastResSdf < minChurchRoad) minChurchRoad = eastResSdf;
        }
        // Solid asphalt turnaround bulb (cul-de-sac, no center island) at the east end of Av. 66B
        const rotDist = Math.hypot(wx - AV66B_CUL_DE_SAC.x, wz - AV66B_CUL_DE_SAC.z);
        const culDeSacSdf = rotDist - AV66B_CUL_DE_SAC.radius;
        if (culDeSacSdf < minChurchRoad) minChurchRoad = culDeSacSdf;

        if (minChurchRoad < roadSdfWorld) {
          roadSdfWorld = minChurchRoad;
        }
      }

      // South Phase 2 & 3.5: Calle Damas, Avenida 11 (Opción A), Los Dorados North & Mid streets,
      // Vía 207 south & SE curved street (uniform 0.49 residential / 0.75 arterial width)
      let onDamasCore = false;
      let onSeLoopCore = false;
      if (wx >= -16.5 && wx <= 7.2 && wz >= 12.6 && wz <= 19.8) {
        let southSdf = 1e9;
        for (let sp = 0; sp < southPhase2PolySegs.length; sp++) {
          const d = distToPolySegs(wx, wz, southPhase2PolySegs[sp]) - roadHalfWidth;
          if (d < southSdf) southSdf = d;
        }
        const r207SouthSdf = distToPolySegs(wx, wz, r207PolySegs) - RUTA_207_HALF_WIDTH;
        if (r207SouthSdf < southSdf) southSdf = r207SouthSdf;
        if (wx <= -4.4) {
          // Replace legacy GLB road blobs inside Los Dorados so no lateral bulge or fused mini-islands survive
          roadSdfWorld = southSdf;
        } else if (wz >= 13.50 && wx >= -4.4 && wx <= 7.2) {
          // Replace legacy GLB asphalt lakes around Impact Global, Calle Damas, Av. 11, Peri,
          // Vía 207 south (from bridge south head) & SE curved street so 3D curbs (0.22u sidewalks) stay crisp & continuous
          roadSdfWorld = southSdf;
        } else if (southSdf < roadSdfWorld) {
          roadSdfWorld = southSdf;
        }
        onDamasCore = distToPolySegs(wx, wz, damasPolySegs) <= roadHalfWidth + 0.02;
        onSeLoopCore = distToPolySegs(wx, wz, seLoopPolySegs) <= roadHalfWidth + 0.02;
      }
      const onAv11Bridge = isOnAv11TributaryBridge(wx, wz, 0.0);

      // Strict analytical protection for Parque El Bosque
      const parkSigned = getCentralParkSignedDist(wx, wz);
      if (parkSigned > -0.02) {
        roadSdfWorld = Math.max(roadSdfWorld, Math.max(0.02, parkSigned));
      }

      // Keep Ruta 207 & Diag. 66 continuous across Río Tiribí as concrete bridges while suppressing phantom canyon streets
      const onRuta207Bridge =
        wx >= -1.0 &&
        wz >= 10.6 &&
        wz <= 19.6 &&
        distToPolySegs(wx, wz, r207PolySegs) <= RUTA_207_HALF_WIDTH + 0.02;
      const onDiag66Bridge =
        wx >= 8.8 &&
        wz >= 12.2 &&
        wz <= 16.8 &&
        distToPolySegs(wx, wz, diag66PolySegs) <= roadHalfWidth + 0.02;

      // Strict protection for rotated Church lot, Parque del Grafitti, Parque Okayama, Clavelones, Saucitos,
      // end-of-Bulevar superhero building, Río Tiribí canyon & Diag. 66 overgrown median island
      const inProtectedNonRoad =
        isInChurchLot(wx, wz, 0.0) ||
        isInChurchMiniPark(wx, wz, 0.0) ||
        isInOkayamaPark(wx, wz, 0.0) ||
        isInClavelonesPark(wx, wz, 0.0) ||
        isInSauquitosPark(wx, wz, 0.0) ||
        isInArpozaPark(wx, wz, 0.0) ||
        isInBosqueTresPark(wx, wz, 0.0) ||
        isInAv66bPocketPark(wx, wz, 0.0) ||
        isInWestPocketParks(wx, wz, 0.0) ||
        isInBulevarEndLandmark(wx, wz, 0.0) ||
        (!onDamasCore && !onSeLoopCore && !onRuta207Bridge && isInPeriSanAntonio(wx, wz, 0.0)) ||
        (!onAv11Bridge && isInTiribiTributaryWater(wx, wz, 0.0)) ||
        isInDiag66MedianIsland(wx, wz, 0.0) ||
        isInRuta207WestMaleza(wx, wz, 0.0) ||
        (!onRuta207Bridge && !onDiag66Bridge && (isInTiribiRiverCorridor(wx, wz, 0.0) || isInTiribiWater(wx, wz, 0.08)));

      if (inProtectedNonRoad) {
        roadSdfWorld = Math.max(roadSdfWorld, 0.02);
      }

      // Carve the exact 1.28-wide Bulevar C. 39 south entrance plaza straight into the real
      // road SDF so it uses flatBaseRoadDisc at avgRoadY seamlessly flush with Av. 68
      // (while keeping SuperHungry, yellow corner house & Río Tiribí canyon strictly protected).
      if (wx >= -2.15 && wx <= 0.15 && wz >= 9.0 && wz <= 11.45) {
        const plazaSdf = getBulevarEndPlazaSignedDist(wx, wz);
        if (plazaSdf < roadSdfWorld) {
          roadSdfWorld = plazaSdf;
        }
      }

      if (roadSdfWorld < 0) {
        hiRoad[idx] = 1;
      } else if (
        rawHiRoad[idx] === 1 &&
        !isInCentralPark(wx, wz) &&
        !inProtectedNonRoad
      ) {
        reclaimedMask[idx] = 1;
      }

      const cells = roadSdfWorld * invCellWorld;
      sdfField[idx] = cells < -clampCells ? -clampCells : cells > clampCells ? clampCells : cells;
    }
  }

  return {
    hiRoad,
    sdfField,
    reclaimedMask,
    centerlineSegments,
  };
}
