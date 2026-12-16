import * as THREE from "three";
import {
  DEFAULT_GROUND_Y,
  NAV_RES,
  OBSTACLE_HEIGHT_THRESHOLD,
  ROAD_MIN_Y,
} from "../config/constants.js";
import { isInCentralPark, isOnBoulevard } from "./geometry.js";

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

export function createNavigationSystem(options = {}) {
  let mapCenter = options.mapCenter || new THREE.Vector3();
  let mapSize = options.mapSize || new THREE.Vector3();
  let mapRadius = typeof options.mapRadius === "number" ? options.mapRadius : 21;
  const getMapRadius = typeof options.getMapRadius === "function" ? options.getMapRadius : null;

  // Navigation, road, park & collision grids (O(1) runtime lookups)
  const obstacleGrid = new Uint8Array(NAV_RES * NAV_RES);
  const roadGrid = new Uint8Array(NAV_RES * NAV_RES);
  const parkGrid = new Uint8Array(NAV_RES * NAV_RES);
  const groundHeightGrid = new Float32Array(NAV_RES * NAV_RES);
  let navGridReady = false;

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

  function getNavData() {
    return {
      obstacleGrid,
      roadGrid,
      parkGrid,
      groundHeightGrid,
      navGridReady,
      navRes: NAV_RES,
      mapCenter,
      mapSize,
      mapRadius: resolveMapRadius(),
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
        // Keep the Boulevard & Parque El Bosque tree canopies freely walkable underneath!
        const isObstacle = triMaxY > OBSTACLE_HEIGHT_THRESHOLD && !onBlvd && !inCentralPark;
        const isRoad = !isObstacle && triMaxY >= ROAD_MIN_Y && !inCentralPark;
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

        // Guarantee the entire Boulevard corridor + its twin streets are 100% crossable
        if (isOnBoulevard(wx, wz, 1.05)) {
          obstacleGrid[idx] = 0;
          if (groundHeightGrid[idx] > 1.24) groundHeightGrid[idx] = 1.18;
        }

        if (isInCentralPark(wx, wz)) {
          parkGrid[idx] = 1;
          roadGrid[idx] = 0;
          continue;
        }

        if (isOnBoulevard(wx, wz, 0.8)) continue;

        const cgx = Math.floor((gx / (NAV_RES - 1)) * (COARSE - 1));
        const cgz = Math.floor((gz / (NAV_RES - 1)) * (COARSE - 1));
        // Check 3x3 neighborhood of coarse cells for tree clusters
        let clusterScore = 0;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cgx + dx;
            const nz = cgz + dz;
            if (nx >= 0 && nx < COARSE && nz >= 0 && nz < COARSE) {
              clusterScore += treeVertCounts[nz * COARSE + nx];
            }
          }
        }
        if (clusterScore >= 165) {
          parkGrid[idx] = 1;
        }
      }
    }

    navGridReady = true;
  }

  function isInAnyPark(wx, wz) {
    if (isInCentralPark(wx, wz)) return true;
    if (!navGridReady) return false;
    const { gx, gz } = worldToNavGrid(wx, wz);
    if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) return false;
    return parkGrid[gz * NAV_RES + gx] === 1;
  }

  function isCellWalkable(wx, wz) {
    if (!navGridReady) return true;
    const distFromCenter = Math.hypot(wx - mapCenter.x, wz - mapCenter.z);
    if (distFromCenter > resolveMapRadius() * 0.92) return false;
    const { gx, gz } = worldToNavGrid(wx, wz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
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
    if (!navGridReady) return DEFAULT_GROUND_Y;
    const { gx, gz } = worldToNavGrid(wx, wz);
    if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) return DEFAULT_GROUND_Y;
    const y = groundHeightGrid[gz * NAV_RES + gx];
    return THREE.MathUtils.clamp(y, 0.92, 1.31);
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
  }

  function findNearestWalkable(wx, wz, maxRadius = 6.0) {
    if (isWalkable(wx, wz)) return new THREE.Vector3(wx, getWalkableGroundY(wx, wz), wz);
    const step = 0.22;
    for (let r = step; r <= maxRadius; r += step) {
      const samples = Math.max(12, Math.round((Math.PI * 2 * r) / step));
      for (let i = 0; i < samples; i++) {
        const ang = (i / samples) * Math.PI * 2;
        const cx = wx + Math.cos(ang) * r;
        const cz = wz + Math.sin(ang) * r;
        if (isWalkable(cx, cz)) {
          return new THREE.Vector3(cx, getWalkableGroundY(cx, cz), cz);
        }
      }
    }
    return new THREE.Vector3(wx, DEFAULT_GROUND_Y, wz);
  }

  // Fast 128x128 A* Pathfinding around buildings, houses & trees
  function findWalkablePath(sx, sz, tx, tz) {
    if (!navGridReady) return [new THREE.Vector3(tx, getWalkableGroundY(tx, tz), tz)];

    const RES = 128;
    const minX = mapCenter.x - mapSize.x * 0.5;
    const minZ = mapCenter.z - mapSize.z * 0.5;
    const toCell = (wx, wz) => ({
      gx: THREE.MathUtils.clamp(Math.floor(((wx - minX) / mapSize.x) * (RES - 1)), 1, RES - 2),
      gz: THREE.MathUtils.clamp(Math.floor(((wz - minZ) / mapSize.z) * (RES - 1)), 1, RES - 2),
    });
    const toWorld = (gx, gz) => {
      const wx = minX + (gx / (RES - 1)) * mapSize.x;
      const wz = minZ + (gz / (RES - 1)) * mapSize.z;
      return new THREE.Vector3(wx, getWalkableGroundY(wx, wz), wz);
    };
    const cellFree = (gx, gz) => {
      const ox = gx * 2;
      const oz = gz * 2;
      // Strict: ALL 4 subcells must be free (zero house-corner clipping!)
      return (
        obstacleGrid[oz * NAV_RES + ox] === 0 &&
        obstacleGrid[oz * NAV_RES + Math.min(NAV_RES - 1, ox + 1)] === 0 &&
        obstacleGrid[Math.min(NAV_RES - 1, oz + 1) * NAV_RES + ox] === 0 &&
        obstacleGrid[Math.min(NAV_RES - 1, oz + 1) * NAV_RES + Math.min(NAV_RES - 1, ox + 1)] === 0
      );
    };

    // Snap start & goal to nearest strictly-free 128x128 cell if standing right against a curb/wall
    function snapCellToFree(c) {
      if (cellFree(c.gx, c.gz)) return c;
      for (let r = 1; r <= 6; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            const nx = THREE.MathUtils.clamp(c.gx + dx, 1, RES - 2);
            const nz = THREE.MathUtils.clamp(c.gz + dz, 1, RES - 2);
            if (cellFree(nx, nz)) return { gx: nx, gz: nz };
          }
        }
      }
      return c;
    }

    const s = snapCellToFree(toCell(sx, sz));
    const g = snapCellToFree(toCell(tx, tz));
    const startIdx = s.gz * RES + s.gx;
    const goalIdx = g.gz * RES + g.gx;
    if (startIdx === goalIdx) return [new THREE.Vector3(tx, getWalkableGroundY(tx, tz), tz)];

    const gScore = new Float32Array(RES * RES).fill(1e9);
    const cameFrom = new Int32Array(RES * RES).fill(-1);
    const closed = new Uint8Array(RES * RES);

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

    while (heapIdx.length > 0 && expansions < 9500) {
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

        const tentativeG = gScore[cur] + dirs[d][2];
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
      return [new THREE.Vector3(tx, getWalkableGroundY(tx, tz), tz)];
    }

    // Keep every turning corner intact; only collapse strictly colinear straight runs!
    const waypoints = [];
    for (let i = 0; i < rawCells.length; i++) {
      if (i === rawCells.length - 1) {
        waypoints.push(new THREE.Vector3(tx, getWalkableGroundY(tx, tz), tz));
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
    buildNavigationGrid,
    getNavData,
    worldToNavGrid,
    pointInTri2D,
    isInAnyPark,
    isNearRoad,
    isCellWalkable,
    isWalkable,
    getWalkableGroundY,
    isLotClearForBuilding,
    stampBuildingObstacle,
    findNearestWalkable,
    findWalkablePath,
  };
}
