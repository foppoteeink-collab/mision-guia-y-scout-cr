import { AVATAR_SCALE } from "../config/constants.js";
import {
  getBoulevardCenterX,
  getAv60EastCenterZ,
  getAv66EastCenterZ,
  getAv66AEastCenterZ,
  getAv68CenterZ,
  getAv68ACenterZ,
  getCalle35CenterX,
  getCalle41NorthCenterX,
  getCalle43CenterX,
  getCalle45CenterX,
  getCalle45ACenterX,
  getCalle47CenterX,
  getRuta207SectorCenterX,
  getDiag66CenterX,
  getAv58ANeCenterZ,
  getAv58NeCenterZ,
  getAv62CenterZ,
  getCalle49CenterX,
  getPlayableBoundaryRadius,
  isInDiag66MedianIsland,
  isInRuta207WestMaleza,
  isInSouthCommercialSolidWall,
  isInTiribiWater,
  isInTiribiWaterwayBlocked,
  isInAnyNeighborhoodPark,
  isInCentralPark,
  isInOkayamaPark,
  isInArpozaPark,
  isInClavelonesPark,
  isInSauquitosPark,
  isInBosqueTresPark,
  isInChurchMiniPark,
  BOULEVARD_END_Z,
  RUTA_207_HALF_WIDTH,
  OKAYAMA_PARK_CENTER,
  ARPOZA_PARK_CENTER,
  CLAVELONES_PARK_CENTER,
  SAUCITOS_PARK_CENTER,
  BOSQUE_TRES_PARK_CENTER,
  PARK_WALKWAY_CIRCLE,
  PARK_WALKWAY_RADIALS,
  createSeededRng,
} from "./geometry.js";

// Shared road half-widths (kept aligned with roadNormalizer.js & vectorSidewalks.js)
export const PEDESTRIAN_BOULEVARD_HALF_WIDTH = 0.64;
export const PEDESTRIAN_RESIDENTIAL_HALF_WIDTH = 0.245;
export const PEDESTRIAN_SIDEWALK_WIDTH = 0.22;
export const PEDESTRIAN_SIDEWALK_CENTER_OFFSET = PEDESTRIAN_SIDEWALK_WIDTH * 0.5; // 0.11

// Safe sidewalk offset from centerline: slightly past curb into concrete strip center
export const BOULEVARD_SIDEWALK_OFFSET = PEDESTRIAN_BOULEVARD_HALF_WIDTH + PEDESTRIAN_SIDEWALK_CENTER_OFFSET; // 0.75
export const RESIDENTIAL_SIDEWALK_OFFSET = PEDESTRIAN_RESIDENTIAL_HALF_WIDTH + PEDESTRIAN_SIDEWALK_CENTER_OFFSET; // 0.355
export const RUTA_207_SIDEWALK_OFFSET = RUTA_207_HALF_WIDTH + PEDESTRIAN_SIDEWALK_CENTER_OFFSET; // 0.485

// Exact minimum clearance from road asphalt curb edge (curbDist < 0 is asphalt)
export const MIN_CURB_CLEARANCE = 0.045;
// Maximum distance from curb edge to still be considered "on a street sidewalk" (outside parks)
export const MAX_SIDEWALK_CURB_DIST = 0.24;

// Strict no-pedestrian zones along the two sidewalk-free stretches of Vía 207
export function isInSidewalkFreeRuta207Stretch(wx, wz, pad = 0.14) {
  return (
    isInDiag66MedianIsland(wx, wz, pad) ||
    isInRuta207WestMaleza(wx, wz, pad)
  );
}

function readGridCell(grid, wx, wz, navData) {
  if (!grid || !navData || !navData.mapSize || !(navData.mapSize.x > 0) || !(navData.mapSize.z > 0)) {
    return 0;
  }
  const res = navData.navRes || 256;
  const cx = navData.mapCenter ? navData.mapCenter.x : 0;
  const cz = navData.mapCenter ? navData.mapCenter.z : 0;
  const u = (wx - (cx - navData.mapSize.x * 0.5)) / navData.mapSize.x;
  const v = (wz - (cz - navData.mapSize.z * 0.5)) / navData.mapSize.z;
  const gx = Math.floor(u * (res - 1));
  const gz = Math.floor(v * (res - 1));
  if (gx < 0 || gx >= res || gz < 0 || gz >= res) return 1;
  return grid[gz * res + gx];
}

function isObstacleClear(wx, wz, clearance, ctx) {
  const navData = ctx.navData;
  if (!navData || !navData.obstacleGrid) return true;
  if (readGridCell(navData.obstacleGrid, wx, wz, navData) === 1) return false;
  if (clearance <= 0) return true;
  return (
    readGridCell(navData.obstacleGrid, wx + clearance, wz, navData) === 0 &&
    readGridCell(navData.obstacleGrid, wx - clearance, wz, navData) === 0 &&
    readGridCell(navData.obstacleGrid, wx, wz + clearance, navData) === 0 &&
    readGridCell(navData.obstacleGrid, wx, wz - clearance, navData) === 0
  );
}

function isRoadClearInGrid(wx, wz, clearance, ctx) {
  const navData = ctx.navData;
  if (!navData || !navData.roadGrid) return true;
  if (readGridCell(navData.roadGrid, wx, wz, navData) === 1) return false;
  if (clearance <= 0) return true;
  return (
    readGridCell(navData.roadGrid, wx + clearance, wz, navData) === 0 &&
    readGridCell(navData.roadGrid, wx - clearance, wz, navData) === 0 &&
    readGridCell(navData.roadGrid, wx, wz + clearance, navData) === 0 &&
    readGridCell(navData.roadGrid, wx, wz - clearance, navData) === 0
  );
}

/**
 * Pure predicate returning true ONLY when (wx, wz) is strictly safe for a pedestrian:
 * - inside playable world radius
 * - NOT in Río Tiribí water
 * - NOT in either sidewalk-free Vía 207 embankment (east south of Diag. 66; west between Av. 66A & Av. 68)
 * - NOT inside a solid building/obstacle
 * - NOT on street asphalt (via exact 3D curb SDF when available, plus roadGrid check)
 * - Outside parks, optionally enforces staying within the concrete sidewalk strip (requireSidewalkStrip)
 */
export function isSafePedestrianPoint(wx, wz, ctx = {}, opts = {}) {
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
  const cx = ctx.navData && ctx.navData.mapCenter ? ctx.navData.mapCenter.x : 0;
  const cz = ctx.navData && ctx.navData.mapCenter ? ctx.navData.mapCenter.z : 0;
  const baseMapR = ctx.navData && ctx.navData.mapRadius ? ctx.navData.mapRadius : 21;
  const maxRadius = opts.maxRadius ?? getPlayableBoundaryRadius(wx, wz, { x: cx, z: cz }, baseMapR, 0.90);
  if (Math.hypot(wx - cx, wz - cz) > maxRadius) return false;

  if (isInTiribiWater(wx, wz, opts.waterPad ?? 0.08)) return false;
  if (isInTiribiWaterwayBlocked(wx, wz, opts.waterPad ?? 0.08)) return false;
  if (isInSidewalkFreeRuta207Stretch(wx, wz, opts.malezaPad ?? 0.14)) return false;

  const obsClearance = opts.obsClearance ?? 0.045;
  if (isInSouthCommercialSolidWall(wx, wz, obsClearance)) return false;
  if (!isObstacleClear(wx, wz, obsClearance, ctx)) return false;

  const inPark =
    (typeof ctx.isInAnyPark === "function" && ctx.isInAnyPark(wx, wz)) ||
    isInAnyNeighborhoodPark(wx, wz);

  const sampleCurb =
    typeof ctx.sampleCurbSignedDist === "function"
      ? ctx.sampleCurbSignedDist
      : ctx.navData && typeof ctx.navData.sampleCurbSignedDist === "function"
        ? ctx.navData.sampleCurbSignedDist
        : null;

  const curbMargin = opts.curbMargin ?? MIN_CURB_CLEARANCE;
  let usedExactCurb = false;
  if (sampleCurb) {
    const d = sampleCurb(wx, wz);
    if (Number.isFinite(d)) {
      usedExactCurb = true;
      if (d < curbMargin) return false;
      if (opts.requireSidewalkStrip && !inPark && d > (opts.maxSidewalkDist ?? MAX_SIDEWALK_CURB_DIST)) {
        return false;
      }
    }
  }

  // Fallback to coarse roadGrid only when exact 3D curb SDF isn't available (roadGrid cells are ~0.165 wide, nearly full sidewalk width)
  if (!usedExactCurb || opts.forceRoadGridCheck) {
    const roadClearance = opts.roadClearance ?? 0.08;
    if (!isRoadClearInGrid(wx, wz, roadClearance, ctx)) return false;
  }

  return true;
}

/**
 * Snap an arbitrary world coordinate to the nearest safe sidewalk or park spot.
 * Prefers concrete sidewalk strips near streets when `preferSidewalk` is true.
 */
export function snapToSafePedestrian(wx, wz, ctx = {}, maxRadius = 2.8, opts = {}) {
  const safeOpts = {
    curbMargin: opts.curbMargin ?? MIN_CURB_CLEARANCE,
    obsClearance: opts.obsClearance ?? 0.05,
    requireSidewalkStrip: Boolean(opts.preferSidewalk),
  };
  if (isSafePedestrianPoint(wx, wz, ctx, safeOpts)) {
    return { x: wx, z: wz };
  }
  const step = 0.14;
  for (let r = step; r <= maxRadius; r += step) {
    const count = Math.max(8, Math.round(r * 22));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const tx = wx + Math.cos(a) * r;
      const tz = wz + Math.sin(a) * r;
      if (isSafePedestrianPoint(tx, tz, ctx, safeOpts)) {
        return { x: tx, z: tz };
      }
    }
  }
  // Fallback without strict maxSidewalkDist (e.g., park lawn)
  if (opts.preferSidewalk) {
    return snapToSafePedestrian(wx, wz, ctx, maxRadius, { ...opts, preferSidewalk: false });
  }
  return null;
}

/**
 * Sample a candidate corridor polyline and split it into contiguous safe sidewalk/park segments.
 * Every point inside each returned segment is strictly safe (never asphalt, never obstacle,
 * never inside sidewalk-free Vía 207 stretches).
 */
export function extractSafeSidewalkSegments(points, ctx = {}, opts = {}) {
  if (!Array.isArray(points) || points.length < 2) return [];
  const stepLen = opts.stepLen ?? 0.16;
  const minSegLen = opts.minSegLen ?? 0.85;
  const requireSidewalkStrip = Boolean(opts.requireSidewalkStrip);
  const lateralOffsets = opts.lateralOffsets ?? [0];

  const sampled = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const steps = Math.max(1, Math.ceil(len / stepLen));
    const nx = -dz / len;
    const nz = dx / len;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      sampled.push({ x: a.x + dx * t, z: a.z + dz * t, nx, nz });
    }
  }
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  const ldx = last.x - prev.x;
  const ldz = last.z - prev.z;
  const llen = Math.max(1e-4, Math.hypot(ldx, ldz));
  sampled.push({ x: last.x, z: last.z, nx: -ldz / llen, nz: ldx / llen });

  const safeOpts = {
    curbMargin: opts.curbMargin ?? MIN_CURB_CLEARANCE,
    obsClearance: opts.obsClearance ?? 0.045,
    requireSidewalkStrip,
    maxSidewalkDist: opts.maxSidewalkDist ?? MAX_SIDEWALK_CURB_DIST,
  };

  const segments = [];
  let current = [];

  const flush = () => {
    if (current.length < 2) {
      current = [];
      return;
    }
    let totalLen = 0;
    for (let k = 1; k < current.length; k++) {
      totalLen += Math.hypot(current[k].x - current[k - 1].x, current[k].z - current[k - 1].z);
    }
    if (totalLen >= minSegLen) {
      segments.push(current);
    }
    current = [];
  };

  for (let i = 0; i < sampled.length; i++) {
    const p = sampled[i];
    let hit = null;
    for (let j = 0; j < lateralOffsets.length; j++) {
      const off = lateralOffsets[j];
      const cx = p.x + p.nx * off;
      const cz = p.z + p.nz * off;
      if (isSafePedestrianPoint(cx, cz, ctx, safeOpts)) {
        hit = { x: cx, z: cz };
        break;
      }
    }
    if (hit) {
      // Split if lateral snap jumped abruptly across a gap
      if (current.length > 0) {
        const prevPt = current[current.length - 1];
        if (Math.hypot(hit.x - prevPt.x, hit.z - prevPt.z) > stepLen * 2.4) {
          flush();
        }
      }
      current.push(hit);
    } else {
      flush();
    }
  }
  flush();
  return segments;
}

function sampleFnLineZ(zStart, zEnd, fnX, offsetX = 0, step = 0.5) {
  const pts = [];
  const dir = zEnd >= zStart ? 1 : -1;
  const dist = Math.abs(zEnd - zStart);
  const steps = Math.max(2, Math.ceil(dist / step));
  for (let i = 0; i <= steps; i++) {
    const z = zStart + dir * (dist * (i / steps));
    pts.push({ x: fnX(z) + offsetX, z });
  }
  return pts;
}

function sampleFnLineX(xStart, xEnd, fnZ, offsetZ = 0, step = 0.5) {
  const pts = [];
  const dir = xEnd >= xStart ? 1 : -1;
  const dist = Math.abs(xEnd - xStart);
  const steps = Math.max(2, Math.ceil(dist / step));
  for (let i = 0; i <= steps; i++) {
    const x = xStart + dir * (dist * (i / steps));
    pts.push({ x, z: fnZ(x) + offsetZ });
  }
  return pts;
}

function sampleCircle(cx, cz, radius, segs = 28) {
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * radius, z: cz + Math.sin(a) * radius });
  }
  return pts;
}

/**
 * Build candidate sidewalk & park walkway corridors spanning ALL sectors of El Bosque:
 * - Bulevar C. 39 (west & east sidewalks at ±0.75, strictly OUTSIDE 0.64 asphalt!)
 * - East grid: C. 41, Calle 43, C. 45, C. 45A, Calle 47, Calle 49, Av. 58, Av. 58A, Av. 60, Av. 62, Av. 66, Av. 66A, Av. 68A, Diag. 66
 * - Vía 207 (only stretches WITH real sidewalks; NO pedestrians on east south of Diag. 66 or west Av. 66A–Av. 68!)
 * - South: Av. 68 full length (Parque Clavelones -> Bulevar -> Saucitos)
 * - West/North: C. 35, C. 35A, C. 37, C. 37A, Av. 60 west, Av. 66 west, Av. 58 west
 * - Parks: Parque El Bosque, Okayama, Arpoza, Clavelones, Saucitos, Bosque Tres, Iglesia mini-park
 */
export function buildCandidateSidewalkCorridors() {
  const bOff = BOULEVARD_SIDEWALK_OFFSET;
  const rOff = RESIDENTIAL_SIDEWALK_OFFSET;
  const vOff = RUTA_207_SIDEWALK_OFFSET;

  const corridors = [
    // --- CENTRAL: Bulevar C. 39 sidewalks (NEVER inside ±0.64 asphalt!) ---
    { name: "bulevar_west_n", sector: "central", kind: "sidewalk", weight: 3, pts: sampleFnLineZ(-15.5, -0.5, getBoulevardCenterX, -bOff) },
    { name: "bulevar_west_s", sector: "central", kind: "sidewalk", weight: 3, pts: sampleFnLineZ(-0.5, BOULEVARD_END_Z - 0.35, getBoulevardCenterX, -bOff) },
    { name: "bulevar_east_n", sector: "central", kind: "sidewalk", weight: 3, pts: sampleFnLineZ(-15.5, -0.5, getBoulevardCenterX, +bOff) },
    { name: "bulevar_east_s", sector: "central", kind: "sidewalk", weight: 3, pts: sampleFnLineZ(-0.5, BOULEVARD_END_Z - 0.35, getBoulevardCenterX, +bOff) },

    // --- PARKS (walkways & open lawns, never roads) ---
    { name: "park_el_bosque_circle", sector: "park", kind: "park", weight: 3, closed: true, pts: sampleCircle(PARK_WALKWAY_CIRCLE.cx, PARK_WALKWAY_CIRCLE.cz, PARK_WALKWAY_CIRCLE.radius, 32) },
    ...PARK_WALKWAY_RADIALS.slice(0, 4).map((r, i) => ({
      name: `park_el_bosque_rad_${i}`,
      sector: "park",
      kind: "park",
      weight: 1,
      pts: [{ x: r[0], z: r[1] }, { x: r[2], z: r[3] }],
    })),
    { name: "park_okayama_loop", sector: "east", kind: "park", weight: 2, closed: true, pts: sampleCircle(OKAYAMA_PARK_CENTER.x, OKAYAMA_PARK_CENTER.z, 1.05, 24) },
    { name: "park_arpoza_loop", sector: "north", kind: "park", weight: 1, closed: true, pts: sampleCircle(ARPOZA_PARK_CENTER.x, ARPOZA_PARK_CENTER.z, 0.92, 20) },
    { name: "park_clavelones_loop", sector: "south", kind: "park", weight: 1, closed: true, pts: sampleCircle(CLAVELONES_PARK_CENTER.x, CLAVELONES_PARK_CENTER.z, 0.95, 20) },
    { name: "park_saucitos_loop", sector: "south", kind: "park", weight: 1, closed: true, pts: sampleCircle(SAUCITOS_PARK_CENTER.x, SAUCITOS_PARK_CENTER.z, 0.92, 20) },
    { name: "park_bosque_tres", sector: "east", kind: "park", weight: 1, closed: true, pts: sampleCircle(BOSQUE_TRES_PARK_CENTER.x, BOSQUE_TRES_PARK_CENTER.z, 0.55, 16) },

    // --- EAST & SE CORRIDORS (C.41, Calle 43, C.45, C.45A, Calle 47, Calle 49) ---
    { name: "c41_west", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineZ(-12.5, 8.8, getCalle41NorthCenterX, -rOff) },
    { name: "c41_east", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineZ(-12.5, 8.8, getCalle41NorthCenterX, +rOff) },
    { name: "c43_west", sector: "east", kind: "sidewalk", weight: 2, pts: sampleFnLineZ(-12.0, 9.2, getCalle43CenterX, -rOff) },
    { name: "c43_east", sector: "east", kind: "sidewalk", weight: 2, pts: sampleFnLineZ(-12.0, 9.2, getCalle43CenterX, +rOff) },
    { name: "c45_west", sector: "east", kind: "sidewalk", weight: 2, pts: sampleFnLineZ(-11.0, 9.6, getCalle45CenterX, -rOff) },
    { name: "c45_east", sector: "east", kind: "sidewalk", weight: 2, pts: sampleFnLineZ(-11.0, 9.6, getCalle45CenterX, +rOff) },
    { name: "c45a_west", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineZ(-10.0, 7.5, getCalle45ACenterX, -rOff) },
    { name: "c45a_east", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineZ(-10.0, 7.5, getCalle45ACenterX, +rOff) },
    { name: "c47_west", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineZ(-8.5, 4.8, getCalle47CenterX, -rOff) },
    { name: "c47_east", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineZ(-8.5, 4.8, getCalle47CenterX, +rOff) },
    { name: "c49_west", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineZ(-6.0, 2.0, getCalle49CenterX, -rOff) },

    // --- EAST AVENUES (Av. 58, Av. 58A, Av. 60, Av. 62, Av. 66, Av. 66A, Av. 68A) ---
    { name: "av60_east_n", sector: "east", kind: "sidewalk", weight: 2, pts: sampleFnLineX(2.1, 17.5, getAv60EastCenterZ, -rOff) },
    { name: "av60_east_s", sector: "east", kind: "sidewalk", weight: 2, pts: sampleFnLineX(2.1, 17.5, getAv60EastCenterZ, +rOff) },
    { name: "av58a_ne_n", sector: "north", kind: "sidewalk", weight: 1, pts: sampleFnLineX(2.2, 16.5, getAv58ANeCenterZ, -rOff) },
    { name: "av58a_ne_s", sector: "north", kind: "sidewalk", weight: 1, pts: sampleFnLineX(2.2, 16.5, getAv58ANeCenterZ, +rOff) },
    { name: "av58_ne_s", sector: "north", kind: "sidewalk", weight: 1, pts: sampleFnLineX(2.2, 13.5, getAv58NeCenterZ, +rOff) },
    { name: "av62_n", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineX(10.0, 16.5, getAv62CenterZ, -rOff) },
    { name: "av62_s", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineX(10.0, 16.5, getAv62CenterZ, +rOff) },
    { name: "av66_east_n", sector: "east", kind: "sidewalk", weight: 2, pts: sampleFnLineX(1.1, 12.2, getAv66EastCenterZ, -rOff) },
    { name: "av66_east_s", sector: "east", kind: "sidewalk", weight: 2, pts: sampleFnLineX(1.1, 12.2, getAv66EastCenterZ, +rOff) },
    { name: "av66a_n", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineX(7.2, 11.2, getAv66AEastCenterZ, -rOff) },
    { name: "av68a_n", sector: "south", kind: "sidewalk", weight: 1, pts: sampleFnLineX(8.0, 12.2, getAv68ACenterZ, -rOff) },

    // --- SOUTH: Av. 68 (Parque Clavelones -> Bulevar C. 39 -> Saucitos / Ruta 207) ---
    { name: "av68_n_west", sector: "south", kind: "sidewalk", weight: 2, pts: sampleFnLineX(-10.2, -1.6, getAv68CenterZ, -rOff) },
    { name: "av68_s_west", sector: "south", kind: "sidewalk", weight: 2, pts: sampleFnLineX(-10.2, -1.6, getAv68CenterZ, +rOff) },
    { name: "av68_n_east", sector: "south", kind: "sidewalk", weight: 2, pts: sampleFnLineX(0.0, 7.0, getAv68CenterZ, -rOff) },
    { name: "av68_s_east", sector: "south", kind: "sidewalk", weight: 2, pts: sampleFnLineX(0.0, 7.0, getAv68CenterZ, +rOff) },

    // --- VÍA 207 (ONLY stretches with real sidewalks; validator ALSO enforces strict exclusion) ---
    { name: "ruta207_west_north", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineZ(-4.5, 6.2, getRuta207SectorCenterX, -vOff) },
    { name: "ruta207_east_north", sector: "east", kind: "sidewalk", weight: 1, pts: sampleFnLineZ(-4.5, 2.8, getRuta207SectorCenterX, +vOff) },
    { name: "ruta207_west_south", sector: "south", kind: "sidewalk", weight: 1, pts: sampleFnLineZ(11.1, 15.2, getRuta207SectorCenterX, -vOff) },
    { name: "diag66_east", sector: "south", kind: "sidewalk", weight: 1, pts: sampleFnLineZ(5.5, 16.0, getDiag66CenterX, +rOff) },

    // --- WEST & NW SECTOR (C. 35, Av. 60 west, Av. 66 west, C. 35A, C. 37, C. 37A) ---
    { name: "c35_west", sector: "west", kind: "sidewalk", weight: 2, pts: sampleFnLineZ(-11.0, 7.2, getCalle35CenterX, -rOff) },
    { name: "c35_east", sector: "west", kind: "sidewalk", weight: 2, pts: sampleFnLineZ(-11.0, 7.2, getCalle35CenterX, +rOff) },
    { name: "av60_west_n", sector: "west", kind: "sidewalk", weight: 2, pts: [{ x: -13.5, z: -5.75 }, { x: 0.4, z: -6.15 }] },
    { name: "av60_west_s", sector: "west", kind: "sidewalk", weight: 2, pts: [{ x: -13.5, z: -5.05 }, { x: 0.4, z: -5.45 }] },
    { name: "av66_west_n", sector: "west", kind: "sidewalk", weight: 2, pts: [{ x: -13.5, z: 0.80 }, { x: -0.6, z: 1.50 }] },
    { name: "av66_west_s", sector: "west", kind: "sidewalk", weight: 2, pts: [{ x: -13.5, z: 1.52 }, { x: -0.6, z: 2.22 }] },
    { name: "c37_west_n", sector: "west", kind: "sidewalk", weight: 1, pts: [{ x: -4.25 - rOff, z: -13.0 }, { x: -4.25 - rOff, z: -6.8 }] },
    { name: "c37_east_s", sector: "south", kind: "sidewalk", weight: 1, pts: [{ x: -4.25 + rOff, z: 2.6 }, { x: -4.25 + rOff, z: 8.2 }] },
    { name: "c37a_east_s", sector: "south", kind: "sidewalk", weight: 1, pts: [{ x: -2.25 + rOff, z: 2.6 }, { x: -2.25 + rOff, z: 8.6 }] },
    { name: "c35a_west_s", sector: "west", kind: "sidewalk", weight: 1, pts: [{ x: -6.25 - rOff, z: 2.5 }, { x: -6.25 - rOff, z: 8.0 }] },
    { name: "av58_west_s", sector: "north", kind: "sidewalk", weight: 1, pts: [{ x: -11.5, z: -8.6 }, { x: 0.4, z: -8.9 }] },
    { name: "av64_west_s", sector: "west", kind: "sidewalk", weight: 1, pts: [{ x: -14.5, z: -2.4 }, { x: -7.5, z: -2.4 }] },
  ];

  return corridors;
}

// Diverse citizen archetypes representing real daily life across El Bosque
export const PEDESTRIAN_ARCHETYPES = [
  {
    id: "vecino",
    weight: 22,
    speedRange: [0.22, 0.31],
    scaleRange: [0.94, 1.04],
    shirts: [0x2563eb, 0x059669, 0xe11d48, 0xd97706, 0x7c3aed, 0x0891b2, 0xec4899, 0xf97316, 0x64748b],
    pants: [0x1e293b, 0x334155, 0x1d4ed8, 0x3f3f46, 0x57534e],
    skins: [0xf1c27d, 0xe0ac69, 0xc68642, 0xffdbac, 0x8d5524],
    hairColors: [0x1e293b, 0x451a03, 0x292524, 0x78350f],
    headwear: "hair_or_cap",
    prop: "none",
    lean: 0.0,
    strideFreq: 7.6,
    strideAmp: 0.52,
  },
  {
    id: "corredor",
    weight: 14,
    speedRange: [0.46, 0.60],
    scaleRange: [0.94, 1.05],
    shirts: [0xf97316, 0x22c55e, 0x06b6d4, 0xfacc15, 0xf43f5e, 0xe2e8f0],
    pants: [0x0f172a, 0x1e293b, 0x334155],
    skins: [0xf1c27d, 0xe0ac69, 0xc68642, 0xffdbac],
    hairColors: [0x1e293b, 0x451a03, 0x78350f],
    headwear: "cap",
    prop: "none",
    lean: 0.14,
    strideFreq: 13.0,
    strideAmp: 0.82,
  },
  {
    id: "estudiante",
    weight: 16,
    speedRange: [0.27, 0.36],
    scaleRange: [0.80, 0.94],
    shirts: [0xf8fafc, 0xe0f2fe, 0xdcfce7, 0xfef9c3],
    pants: [0x1e3a8a, 0x0f172a, 0x14532d, 0x374151],
    skins: [0xf1c27d, 0xe0ac69, 0xc68642, 0xffdbac],
    hairColors: [0x1e293b, 0x451a03, 0x292524],
    headwear: "hair_or_ponytail",
    prop: "backpack",
    lean: 0.04,
    strideFreq: 9.0,
    strideAmp: 0.58,
  },
  {
    id: "adulto_mayor",
    weight: 12,
    speedRange: [0.15, 0.21],
    scaleRange: [0.88, 0.97],
    shirts: [0x94a3b8, 0xcbd5e1, 0xb45309, 0x6b7280, 0x9f1239, 0x0f766e],
    pants: [0x334155, 0x44403c, 0x475569],
    skins: [0xf1c27d, 0xe0ac69, 0xc68642, 0xffdbac],
    hairColors: [0xe2e8f0, 0xcbd5e1, 0x94a3b8],
    headwear: "sunhat",
    prop: "cane",
    lean: 0.07,
    strideFreq: 5.2,
    strideAmp: 0.32,
  },
  {
    id: "compradora",
    weight: 14,
    speedRange: [0.21, 0.29],
    scaleRange: [0.90, 1.00],
    shirts: [0xec4899, 0xa855f7, 0x14b8a6, 0xf59e0b, 0xf43f5e, 0x38bdf8],
    pants: [0x1e293b, 0x374151, 0x4b5563, 0x1d4ed8],
    skins: [0xf1c27d, 0xe0ac69, 0xc68642, 0xffdbac],
    hairColors: [0x1e293b, 0x451a03, 0x713f12, 0x292524],
    headwear: "hair_or_ponytail",
    prop: "tote",
    lean: 0.0,
    strideFreq: 7.0,
    strideAmp: 0.45,
  },
  {
    id: "trabajador",
    weight: 10,
    speedRange: [0.27, 0.35],
    scaleRange: [0.98, 1.07],
    shirts: [0xeab308, 0x0284c7, 0x475569, 0x16a34a, 0xea580c],
    pants: [0x1e293b, 0x334155, 0x44403c],
    skins: [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524],
    hairColors: [0x1e293b, 0x292524, 0x451a03],
    headwear: "cap",
    prop: "none",
    lean: 0.02,
    strideFreq: 8.2,
    strideAmp: 0.54,
  },
  {
    id: "nino",
    weight: 6,
    speedRange: [0.30, 0.40],
    scaleRange: [0.72, 0.80],
    shirts: [0xef4444, 0x38bdf8, 0xfacc15, 0x22c55e, 0xf472b6],
    pants: [0x1d4ed8, 0x1e293b, 0x0f766e],
    skins: [0xf1c27d, 0xe0ac69, 0xc68642, 0xffdbac],
    hairColors: [0x1e293b, 0x451a03, 0x78350f],
    headwear: "cap",
    prop: "backpack",
    lean: 0.04,
    strideFreq: 10.5,
    strideAmp: 0.66,
  },
  {
    id: "scout",
    weight: 6,
    speedRange: [0.28, 0.36],
    scaleRange: [0.88, 1.00],
    shirts: [0x16a34a, 0x0ea5e9, 0xa16207, 0x7c2d12],
    pants: [0x1e293b, 0x3f3f46, 0x365314],
    skins: [0xf1c27d, 0xe0ac69, 0xc68642, 0xffdbac],
    hairColors: [0x1e293b, 0x451a03, 0x292524],
    headwear: "cap",
    prop: "backpack",
    scarfColor: 0xfacc15,
    lean: 0.03,
    strideFreq: 8.8,
    strideAmp: 0.58,
  },
];

const HAT_PALETTE = [0xfef3c7, 0x1d4ed8, 0xdc2626, 0x0f766e, 0xd97706, 0x334155, 0xf8fafc];
const PROP_PALETTE = [0x047857, 0x1e40af, 0xb45309, 0x7c3aed, 0xbe123c, 0x0e7490];

export function pickPedestrianArchetype(rng) {
  let total = 0;
  for (let i = 0; i < PEDESTRIAN_ARCHETYPES.length; i++) total += PEDESTRIAN_ARCHETYPES[i].weight;
  let roll = rng() * total;
  for (let i = 0; i < PEDESTRIAN_ARCHETYPES.length; i++) {
    roll -= PEDESTRIAN_ARCHETYPES[i].weight;
    if (roll <= 0) return PEDESTRIAN_ARCHETYPES[i];
  }
  return PEDESTRIAN_ARCHETYPES[0];
}

export function buildPedestrianProfile(index, rng = createSeededRng(42077 + index * 31)) {
  const arch = pickPedestrianArchetype(rng);
  const pick = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  const speed = arch.speedRange[0] + rng() * (arch.speedRange[1] - arch.speedRange[0]);
  const scale = arch.scaleRange[0] + rng() * (arch.scaleRange[1] - arch.scaleRange[0]);
  let headwear = arch.headwear;
  if (headwear === "hair_or_cap") headwear = rng() < 0.45 ? "cap" : "hair";
  if (headwear === "hair_or_ponytail") headwear = rng() < 0.5 ? "ponytail" : "hair";
  return {
    archetype: arch.id,
    shirtColor: pick(arch.shirts),
    pantsColor: pick(arch.pants),
    skinColor: pick(arch.skins),
    hairColor: pick(arch.hairColors),
    hatColor: pick(HAT_PALETTE),
    propColor: pick(PROP_PALETTE),
    scarfColor: arch.scarfColor || null,
    headwear,
    prop: arch.prop,
    scale,
    speed,
    lean: arch.lean,
    strideFreq: arch.strideFreq,
    strideAmp: arch.strideAmp,
    behavior: arch.id === "adulto_mayor" || arch.id === "corredor" ? "none" : (index % 2 === 0 ? "wave" : "photo"),
  };
}

/**
 * Resolve all verified, strictly safe sidewalk & park walkway segments across the whole neighborhood.
 * Never returns segments on asphalt or inside the two sidewalk-free Vía 207 embankments.
 */
export const BOT_COLLISION_RADIUS = 0.036;
// Scale neighborhood walker base mesh (~0.177 unscaled head height) so youth match player (~0.10 u) and adults stand slightly taller (~0.118 u)
export const NEIGHBORHOOD_WALKER_BASE_SCALE = Number(((2.22 * AVATAR_SCALE) / 0.177).toFixed(4));

function overlapsAnyBotCircle(px, pz, playerRadius, bots, ignoreIndex = -1) {
  for (let i = 0; i < bots.length; i++) {
    if (i === ignoreIndex) continue;
    const b = bots[i];
    if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.z)) continue;
    const r = playerRadius + (Number.isFinite(b.radius) ? b.radius : BOT_COLLISION_RADIUS);
    const dx = px - b.x;
    const dz = pz - b.z;
    if (dx * dx + dz * dz < r * r - 1e-9) return true;
  }
  return false;
}

/**
 * Pure 2D circle-vs-circle collision resolver preventing the player from walking through
 * neighborhood walkers, simulated peers, or community NPCs, with smooth radial sliding
 * and anti-soft-lock fallbacks for narrow sidewalks.
 */
export function resolvePlayerBotCollision(px, pz, playerRadius, bots, options = {}) {
  if (!Array.isArray(bots) || bots.length === 0 || !(playerRadius > 0)) {
    return { x: px, z: pz, collided: false };
  }

  const isWalkableFn = typeof options?.isWalkable === "function" ? options.isWalkable : null;
  const hasPrev = Number.isFinite(options?.prevX) && Number.isFinite(options?.prevZ);
  const eps = 1e-4;

  let curX = px;
  let curZ = pz;
  let collided = false;

  for (let pass = 0; pass < 3; pass++) {
    let passHit = false;
    for (let i = 0; i < bots.length; i++) {
      const b = bots[i];
      if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.z)) continue;
      const botR = Number.isFinite(b.radius) ? b.radius : BOT_COLLISION_RADIUS;
      const minDist = playerRadius + botR;

      const dx = curX - b.x;
      const dz = curZ - b.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) continue;

      let nx = 1;
      let nz = 0;
      if (distSq > 1e-10) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        nz = dz / dist;
      } else if (hasPrev) {
        const pdx = options.prevX - b.x;
        const pdz = options.prevZ - b.z;
        const pLen = Math.hypot(pdx, pdz);
        if (pLen > 1e-6) {
          nx = pdx / pLen;
          nz = pdz / pLen;
        }
      }

      const pushDist = minDist + eps;
      const candX = b.x + nx * pushDist;
      const candZ = b.z + nz * pushDist;

      if (!isWalkableFn || isWalkableFn(candX, candZ)) {
        curX = candX;
        curZ = candZ;
      } else {
        // Sidewalk/wall beside bot: try perpendicular sidestep escapes before falling back to prev
        const perpX = -nz;
        const perpZ = nx;
        const altCandidates = [
          { x: b.x + perpX * pushDist, z: b.z + perpZ * pushDist },
          { x: b.x - perpX * pushDist, z: b.z - perpZ * pushDist },
          { x: b.x - nx * pushDist, z: b.z - nz * pushDist },
        ];
        let resolved = false;
        for (let c = 0; c < altCandidates.length; c++) {
          const ac = altCandidates[c];
          if (isWalkableFn(ac.x, ac.z) && !overlapsAnyBotCircle(ac.x, ac.z, playerRadius, bots)) {
            curX = ac.x;
            curZ = ac.z;
            resolved = true;
            break;
          }
        }
        if (!resolved && hasPrev && isWalkableFn(options.prevX, options.prevZ)) {
          curX = options.prevX;
          curZ = options.prevZ;
        }
      }

      collided = true;
      passHit = true;
    }
    if (!passHit) break;
  }

  return { x: curX, z: curZ, collided };
}

export function buildVerifiedSidewalkRoutes(ctx = {}, targetCount = 60, seed = 33109) {
  const rng = createSeededRng(seed);
  const corridors = buildCandidateSidewalkCorridors();
  const pool = [];

  for (let i = 0; i < corridors.length; i++) {
    const c = corridors[i];
    const isPark = c.kind === "park";
    const segs = extractSafeSidewalkSegments(c.pts, ctx, {
      stepLen: 0.16,
      minSegLen: isPark ? 0.9 : 1.05,
      requireSidewalkStrip: !isPark,
      lateralOffsets: isPark ? [0, 0.08, -0.08] : [0, 0.04, -0.04, 0.08, -0.08],
      curbMargin: isPark ? 0.045 : 0.05,
      maxSidewalkDist: 0.25,
    });
    segs.forEach((points, si) => {
      let length = 0;
      for (let k = 1; k < points.length; k++) {
        length += Math.hypot(points[k].x - points[k - 1].x, points[k].z - points[k - 1].z);
      }
      const isClosedLoop =
        Boolean(c.closed) &&
        Math.hypot(
          points[0].x - points[points.length - 1].x,
          points[0].z - points[points.length - 1].z
        ) < 0.35;
      pool.push({
        id: `${c.name}_${si}`,
        sector: c.sector,
        kind: c.kind,
        weight: c.weight || 1,
        closed: isClosedLoop,
        length,
        points,
      });
    });
  }

  // Sort by longest clean segments per sector and ensure even distribution across ALL sectors
  const bySector = new Map();
  pool.forEach((seg) => {
    if (!bySector.has(seg.sector)) bySector.set(seg.sector, []);
    bySector.get(seg.sector).push(seg);
  });
  bySector.forEach((arr) => arr.sort((a, b) => b.length * b.weight - a.length * a.weight));

  const assignments = [];
  const sectorKeys = ["central", "park", "east", "south", "west", "north"];
  const sectorCursors = Object.fromEntries(sectorKeys.map((k) => [k, 0]));

  // Round-robin pick across all sectors so every part of El Bosque feels alive
  let guard = 0;
  while (assignments.length < targetCount && pool.length > 0 && guard < targetCount * 6) {
    guard++;
    const key = sectorKeys[guard % sectorKeys.length];
    const bucket = bySector.get(key);
    if (!bucket || bucket.length === 0) continue;
    const idx = sectorCursors[key] % bucket.length;
    sectorCursors[key]++;
    const seg = bucket[idx];
    assignments.push({
      route: seg,
      profile: buildPedestrianProfile(assignments.length, rng),
      startSegIdx: Math.floor(rng() * Math.max(1, seg.points.length - 1)),
      startDir: rng() < 0.5 ? 1 : -1,
      startT: rng(),
      phase: rng() * Math.PI * 2,
    });
  }

  return assignments;
}

/**
 * Sample a walker's exact interpolated position and forward unit direction
 * at its current (segIdx, dir, t) without mutating walker state.
 */
export function sampleWalkerPose(walker) {
  const pts = walker.route.points;
  const maxIdx = pts.length - 1;
  if (maxIdx < 1) return { x: pts[0].x, z: pts[0].z, dirX: 0, dirZ: 1 };

  const aIdx = Math.max(0, Math.min(maxIdx, walker.segIdx));
  const bIdx = walker.route.closed
    ? (aIdx + walker.dir + pts.length) % pts.length
    : Math.max(0, Math.min(maxIdx, aIdx + walker.dir));
  const a = pts[aIdx];
  const b = pts[bIdx];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.max(1e-5, Math.hypot(dx, dz));
  const t = Math.max(0, Math.min(1, walker.t || 0));
  return {
    x: a.x + dx * t,
    z: a.z + dz * t,
    dirX: dx / len,
    dirZ: dz / len,
  };
}

/**
 * Reverse a walker's travel direction IN PLACE without teleporting across a segment:
 * before flip: p = pts[i0] + t * (pts[i1] - pts[i0])
 * after flip:  p = pts[i1] + (1 - t) * (pts[i0] - pts[i1]) (exact same coordinates!).
 */
export function reverseWalkerDirection(walker) {
  const pts = walker.route.points;
  const maxIdx = pts.length - 1;
  if (maxIdx < 1) return sampleWalkerPose(walker);

  const i0 = Math.max(0, Math.min(maxIdx, walker.segIdx));
  const i1 = walker.route.closed
    ? (i0 + walker.dir + pts.length) % pts.length
    : i0 + walker.dir;

  if (walker.route.closed || (i1 >= 0 && i1 <= maxIdx)) {
    walker.segIdx = i1;
    walker.dir = -walker.dir;
    walker.t = 1 - Math.max(0, Math.min(1, walker.t || 0));
  } else {
    walker.dir = -walker.dir;
    walker.t = 0;
  }
  return sampleWalkerPose(walker);
}

/**
 * Advance a walker along a verified polyline segment using smooth ping-pong (for open sidewalks)
 * or continuous looping (for closed park paths). Never leaves the polyline.
 */
export function advanceWalkerOnRoute(walker, dt) {
  const pts = walker.route.points;
  const maxIdx = pts.length - 1;
  if (maxIdx < 1) return { x: pts[0].x, z: pts[0].z, dirX: 0, dirZ: 1 };

  let rem = walker.speed * dt;
  let guard = 0;
  while (rem > 0 && guard < 8) {
    guard++;
    const i0 = walker.segIdx;
    const i1 = walker.route.closed
      ? (i0 + walker.dir + pts.length) % pts.length
      : i0 + walker.dir;

    if (!walker.route.closed && (i1 < 0 || i1 > maxIdx)) {
      walker.dir = -walker.dir;
      walker.t = 0;
      continue;
    }

    const a = pts[i0];
    const b = pts[i1];
    const segLen = Math.max(0.02, Math.hypot(b.x - a.x, b.z - a.z));
    const stepT = rem / segLen;
    if (walker.t + stepT < 1) {
      walker.t += stepT;
      rem = 0;
    } else {
      rem -= (1 - walker.t) * segLen;
      walker.t = 0;
      walker.segIdx = i1;
      if (!walker.route.closed && (walker.segIdx === 0 || walker.segIdx === maxIdx)) {
        walker.dir = -walker.dir;
      }
    }
  }

  return sampleWalkerPose(walker);
}
