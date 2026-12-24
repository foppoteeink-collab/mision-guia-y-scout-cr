import {
  getBoulevardCenterX,
  BOULEVARD_END_Z,
  getAv68CenterZ,
  getAv66WestCenterZ,
  getAv66EastCenterZ,
  getAv66AEastCenterZ,
  getAv66BEastCenterZ,
  getAv66CEastCenterZ,
  getAv66OkayamaCenterZ,
  getAv60EastCenterZ,
  getAv58ANeCenterZ,
  getAv58NeCenterZ,
  getAv56NeCenterZ,
  getAv62CenterZ,
  getAv62ACenterZ,
  getAv68ACenterZ,
  getCalle35CenterX,
  getCalle41NorthCenterX,
  getCalle43CenterX,
  getCalle45CenterX,
  getCalle45ACenterX,
  getCalle47CenterX,
  getCalle49CenterX,
  getCalle49ACenterX,
  getRuta207SectorCenterX,
  getDiag66CenterX,
  AV64A_POLYLINE,
  CALLE_45A_NORTH_POLYLINE,
  CALLE_41_SOUTH_CONNECTOR,
  isInTiribiWater,
  createSeededRng,
} from "./geometry.js";

// Lane offsets from street centerline (Costa Rica right-hand traffic)
export const LANE_OFFSET_RESIDENTIAL = 0.125; // half road 0.245 -> clean gap between opposing cars & curbs
export const LANE_OFFSET_RUTA_207 = 0.19;     // half road 0.375 -> clean gap for buses/trucks too
export const LANE_OFFSET_BOULEVARD = 0.36;    // half road 0.64  -> divided one-way carriageways

// Calm, realistic neighborhood total fleet size (reduced from ~100+ down to 28!)
export const DEFAULT_TOTAL_VEHICLES = 28;

// Arterial (tier 1-2: Ruta 207, Bulevar C. 39, Av. 60, Av. 66) vs local/secondary (tier 3-4) speed scaling
export const ARTERIAL_SPEED_MULTIPLIER = 1.24;

export function computeEdgeCruiseSpeed(localSpeed, edgeTier, isBus = false) {
  if (isBus) {
    return edgeTier && edgeTier > 2 ? localSpeed * 0.85 : localSpeed;
  }
  return edgeTier && edgeTier <= 2 ? localSpeed * ARTERIAL_SPEED_MULTIPLIER : localSpeed;
}

export const TRAFFIC_TIER_SPECS = {
  1: { name: "arterial_principal", allowBus: true, allowTruck: true, weight: 6.0 },
  2: { name: "secundaria_alta", allowBus: false, allowTruck: true, weight: 3.4 },
  3: { name: "colectora_media", allowBus: false, allowTruck: true, weight: 2.0 },
  4: { name: "residencial_baja", allowBus: false, allowTruck: false, weight: 0.9 },
};

const VEHICLE_COLORS = [
  0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0x8b5cf6,
  0xe2e8f0, 0x0f172a, 0x06b6d4, 0xf97316, 0x64748b,
];
const BUS_COLORS = [0x1d4ed8, 0x0284c7, 0x0369a1, 0x1e40af];
const MOTO_BOX_COLORS = [0xf97316, 0x16a34a, 0xef4444, 0xeab308];
export const LA_PERI_ROUTE_NAME = "LA PERI";

/**
 * Shift a centerline polyline laterally to the RIGHT side of its travel direction.
 * In Three.js XZ (X=east, Z=south, looking down -Y):
 *   facing North (0, -1) -> right is East (+1, 0)  => nx = -tz, nz = tx
 *   facing East  (1,  0) -> right is South (0, +1) => nx = -tz, nz = tx
 */
export function buildOffsetLanePoints(centerPts, rightOffset = LANE_OFFSET_RESIDENTIAL) {
  if (!Array.isArray(centerPts) || centerPts.length < 2) return [];
  const out = [];
  for (let i = 0; i < centerPts.length; i++) {
    const pPrev = centerPts[Math.max(0, i - 1)];
    const pNext = centerPts[Math.min(centerPts.length - 1, i + 1)];
    const dx = pNext.x - pPrev.x;
    const dz = pNext.z - pPrev.z;
    const len = Math.max(1e-6, Math.hypot(dx, dz));
    const nx = -dz / len;
    const nz = dx / len;
    out.push({
      x: centerPts[i].x + nx * rightOffset,
      z: centerPts[i].z + nz * rightOffset,
    });
  }
  return out;
}

export function computeLaneArcLengths(pts) {
  const cum = [0];
  let totalLen = 0;
  for (let i = 1; i < pts.length; i++) {
    totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    cum.push(totalLen);
  }
  return { cum, totalLen };
}

function sampleZLine(zStart, zEnd, fnX, step = 0.55) {
  const pts = [];
  const dir = zEnd >= zStart ? 1 : -1;
  const dist = Math.abs(zEnd - zStart);
  const steps = Math.max(2, Math.ceil(dist / step));
  for (let i = 0; i <= steps; i++) {
    const z = zStart + dir * dist * (i / steps);
    pts.push({ x: fnX(z), z });
  }
  return pts;
}

function sampleXLine(xStart, xEnd, fnZ, step = 0.55) {
  const pts = [];
  const dir = xEnd >= xStart ? 1 : -1;
  const dist = Math.abs(xEnd - xStart);
  const steps = Math.max(2, Math.ceil(dist / step));
  for (let i = 0; i <= steps; i++) {
    const x = xStart + dir * dist * (i / steps);
    pts.push({ x, z: fnZ(x) });
  }
  return pts;
}

function polyToObjects(poly, subdivisions = 4) {
  const pts = [];
  for (let i = 0; i < poly.length - 1; i++) {
    const [x0, z0] = poly[i];
    const [x1, z1] = poly[i + 1];
    for (let s = 0; s < subdivisions; s++) {
      const t = s / subdivisions;
      pts.push({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t });
    }
  }
  const last = poly[poly.length - 1];
  pts.push({ x: last[0], z: last[1] });
  return pts;
}

/**
 * Canonical two-way street catalog for El Bosque (endpoints cleanly meeting cross streets & junctions).
 */
export function buildTwoWayStreetCatalog() {
  return [
    // === TIER 1: HIGHEST FLOW — Vía 207 (Ruta Nacional Secundaria 207) ===
    {
      id: "ruta_207",
      tier: 1,
      weight: 6.0,
      offset: LANE_OFFSET_RUTA_207,
      allowBus: true,
      allowTruck: true,
      centerPts: sampleZLine(-5.2, 16.0, getRuta207SectorCenterX, 0.55),
    },

    // === TIER 2: SECOND — Bulevar C. 39, Av. 60, Av. 66 (south of Okayama -> Vía 207) ===
    {
      id: "bulevar_c39",
      tier: 2,
      weight: 3.6,
      offset: LANE_OFFSET_BOULEVARD,
      allowBus: true,
      allowTruck: true,
      // Terminates cleanly at Av. 68 T-junction (never crosses into Río Tiribí canyon!)
      centerPts: sampleZLine(-16.8, BOULEVARD_END_Z, getBoulevardCenterX, 0.55),
    },
    {
      id: "av60_east",
      tier: 2,
      weight: 3.4,
      offset: LANE_OFFSET_RESIDENTIAL,
      allowBus: false,
      allowTruck: true,
      centerPts: sampleXLine(1.48, 18.2, getAv60EastCenterZ, 0.55),
    },
    {
      id: "av60_west",
      tier: 2,
      weight: 3.0,
      offset: LANE_OFFSET_RESIDENTIAL,
      allowBus: false,
      allowTruck: true,
      centerPts: sampleXLine(-16.0, 1.48, (x) => -5.94 - 0.04 * (x - 1.48), 0.6),
    },
    {
      id: "av66_east",
      tier: 2,
      weight: 3.4,
      offset: LANE_OFFSET_RESIDENTIAL,
      allowBus: false,
      allowTruck: true,
      centerPts: sampleXLine(0.55, 12.88, getAv66EastCenterZ, 0.55),
    },
    {
      id: "av66_okayama",
      tier: 2,
      weight: 3.4,
      offset: LANE_OFFSET_RESIDENTIAL,
      allowBus: false,
      allowTruck: true,
      centerPts: sampleXLine(14.32, 18.45, getAv66OkayamaCenterZ, 0.45),
    },

    // === TIER 3: THIRD — Av. 68 from Bulevar C. 39 toward Ruta 207 ===
    {
      id: "av68_east",
      tier: 3,
      weight: 2.1,
      offset: LANE_OFFSET_RESIDENTIAL,
      allowBus: false,
      allowTruck: true,
      centerPts: sampleXLine(-1.03, 7.65, getAv68CenterZ, 0.45),
    },

    // === TIER 4: RESIDENTIAL STREETS (connected for neighborhood-wide roaming!) ===
    {
      id: "av68_west",
      tier: 4,
      weight: 0.9,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(-10.65, -1.03, getAv68CenterZ, 0.5),
    },
    {
      id: "av66_west",
      tier: 4,
      weight: 1.0,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(-15.5, 0.65, getAv66WestCenterZ, 0.55),
    },
    // East N-S streets
    {
      id: "c41_north",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(-18.2, -11.4, getCalle41NorthCenterX, 0.55),
    },
    {
      id: "c41_south",
      tier: 4,
      weight: 1.0,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: [
        ...polyToObjects(CALLE_41_SOUTH_CONNECTOR, 3),
        ...sampleZLine(-4.2, 9.83, (z) => 3.84 - 0.29 * (z + 4.5), 0.55).slice(1),
      ],
    },
    {
      id: "calle_43",
      tier: 4,
      weight: 1.0,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(-16.0, 10.252, getCalle43CenterX, 0.55),
    },
    {
      id: "c45",
      tier: 4,
      weight: 1.0,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(-15.0, 10.645, getCalle45CenterX, 0.55),
    },
    {
      id: "c45a",
      tier: 4,
      weight: 0.9,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(-9.35, 7.6, getCalle45ACenterX, 0.55),
    },
    {
      id: "c45a_north",
      tier: 4,
      weight: 0.75,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: polyToObjects(CALLE_45A_NORTH_POLYLINE, 5),
    },
    {
      id: "calle_47",
      tier: 4,
      weight: 0.9,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(-9.0, 5.1, getCalle47CenterX, 0.55),
    },
    {
      id: "calle_49",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(-2.85, 8.42, getCalle49CenterX, 0.55),
    },
    {
      id: "calle_49a",
      tier: 4,
      weight: 0.75,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(4.38, 8.68, getCalle49ACenterX, 0.5),
    },
    // East E-W avenues & diagonals
    {
      id: "av56_ne",
      tier: 4,
      weight: 0.75,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(1.02, 12.55, getAv56NeCenterZ, 0.55),
    },
    {
      id: "av58_ne",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(1.38, 11.42, getAv58NeCenterZ, 0.55),
    },
    {
      id: "av58a_ne",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(1.52, 17.0, getAv58ANeCenterZ, 0.55),
    },
    {
      id: "av62",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(10.95, 19.1, getAv62CenterZ, 0.55),
    },
    {
      id: "av62a",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(8.77, 16.32, getAv62ACenterZ, 0.55),
    },
    {
      id: "av64a",
      tier: 4,
      weight: 0.65,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: polyToObjects(AV64A_POLYLINE, 4),
    },
    {
      id: "av66a",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(6.35, 11.62, getAv66AEastCenterZ, 0.45),
    },
    {
      id: "av66b",
      tier: 4,
      weight: 0.65,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(5.85, 8.2, getAv66BEastCenterZ, 0.45),
    },
    {
      id: "av66c",
      tier: 4,
      weight: 0.65,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(5.45, 7.6, getAv66CEastCenterZ, 0.45),
    },
    {
      id: "av68a",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(12.63, 17.1, getAv68ACenterZ, 0.45),
    },
    {
      id: "diag_66",
      tier: 4,
      weight: 0.95,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(3.2, 16.8, getDiag66CenterX, 0.55),
    },
    // West & North streets
    {
      id: "c35",
      tier: 4,
      weight: 1.0,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(-14.0, 7.88, getCalle35CenterX, 0.55),
    },
    {
      id: "c35a_south",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(1.45, 8.40, () => -6.25, 0.5),
    },
    {
      id: "c37_south",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(1.56, 8.79, () => -4.25, 0.5),
    },
    {
      id: "c37a_south",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleZLine(1.67, 9.22, () => -2.25, 0.5),
    },
    {
      id: "av58_west",
      tier: 4,
      weight: 0.85,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(-14.2, 1.52, () => -8.85, 0.55),
    },
    {
      id: "av58a_west",
      tier: 4,
      weight: 0.8,
      offset: LANE_OFFSET_RESIDENTIAL,
      centerPts: sampleXLine(-12.8, 1.38, () => -11.15, 0.55),
    },
  ];
}

// ---------------------------------------------------------------------------
// CONNECTED ROAD GRAPH ENGINE (Real intersection turns, U-turns, zero pop/shrink)
// ---------------------------------------------------------------------------

function segmentIntersection2D(ax, az, bx, bz, cx, cz, dx, dz) {
  const rX = bx - ax;
  const rZ = bz - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-8) return null;
  const qpx = cx - ax;
  const qpz = cz - az;
  const t = (qpx * sZ - qpz * sX) / denom;
  const u = (qpx * rZ - qpz * rX) / denom;
  if (t >= -0.02 && t <= 1.02 && u >= -0.02 && u <= 1.02) {
    const tc = Math.max(0, Math.min(1, t));
    const uc = Math.max(0, Math.min(1, u));
    return { t: tc, u: uc, x: ax + rX * tc, z: az + rZ * tc };
  }
  return null;
}

function closestPointOnSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) return { t: 0, x: ax, z: az, dist: Math.hypot(px - ax, pz - az) };
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const x = ax + dx * t;
  const z = az + dz * t;
  return { t, x, z, dist: Math.hypot(px - x, pz - z) };
}

function slicePolylineByFractions(pts, cum, f0, f1) {
  const totalLen = cum[cum.length - 1];
  const d0 = f0 * totalLen;
  const d1 = f1 * totalLen;
  const out = [];

  const sampleAt = (d) => {
    const clamped = Math.max(0, Math.min(totalLen, d));
    for (let i = 1; i < cum.length; i++) {
      if (cum[i] >= clamped) {
        const segLen = Math.max(1e-6, cum[i] - cum[i - 1]);
        const t = (clamped - cum[i - 1]) / segLen;
        return {
          x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
          z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t,
        };
      }
    }
    return { ...pts[pts.length - 1] };
  };

  out.push(sampleAt(d0));
  for (let i = 1; i < cum.length - 1; i++) {
    if (cum[i] > d0 + 0.08 && cum[i] < d1 - 0.08) {
      out.push({ ...pts[i] });
    }
  }
  out.push(sampleAt(d1));
  return out;
}

/**
 * Pull a candidate lane/turn point back toward a safe anchor (e.g. centerline or intersection center)
 * if it would ever come closer than `minAsphaltDepth` to a rendered 3D sidewalk curb.
 * Remember: sampleCurbSignedDist < 0 means INSIDE asphalt; >= 0 means ON raised concrete sidewalk!
 */
export function clampPointInsideAsphalt(px, pz, anchorX, anchorZ, sampleCurbSignedDist, minAsphaltDepth = 0.055) {
  if (typeof sampleCurbSignedDist !== "function") return { x: px, z: pz, onAsphalt: true };
  const target = -Math.abs(minAsphaltDepth);
  const d0 = sampleCurbSignedDist(px, pz);
  if (Number.isFinite(d0) && d0 <= target) return { x: px, z: pz, onAsphalt: true };

  // Lerp smoothly toward the centerline/intersection anchor until strictly inside asphalt
  for (let s = 1; s <= 5; s++) {
    const t = s / 5;
    const cx = px + (anchorX - px) * t;
    const cz = pz + (anchorZ - pz) * t;
    const dc = sampleCurbSignedDist(cx, cz);
    if (Number.isFinite(dc) && dc <= target) {
      return { x: cx, z: cz, onAsphalt: true };
    }
  }
  const dAnchor = sampleCurbSignedDist(anchorX, anchorZ);
  return { x: anchorX, z: anchorZ, onAsphalt: Number.isFinite(dAnchor) ? dAnchor < 0 : false };
}

/**
 * Build a connected directed road graph over all El Bosque streets.
 * Intersections and T-junctions become real graph nodes; vehicles turn seamlessly
 * across streets using smooth right-hand quadratic Bézier corner arcs!
 */
export function buildConnectedRoadGraph({
  mapCenter = { x: 0, z: 0 },
  maxR = 19.6,
  sampleCurbSignedDist = null,
} = {}) {
  const rawCatalog = buildTwoWayStreetCatalog();
  const streets = [];

  // Clip each street cleanly inside the circular barrio rim & outside Río Tiribí water
  for (const st of rawCatalog) {
    let best = [];
    let cur = [];
    for (const p of st.centerPts) {
      const ok = Math.hypot(p.x - mapCenter.x, p.z - mapCenter.z) <= maxR && !isInTiribiWater(p.x, p.z, 0.04);
      if (ok) {
        cur.push(p);
      } else {
        if (cur.length > best.length) best = cur;
        cur = [];
      }
    }
    if (cur.length > best.length) best = cur;
    if (best.length >= 2) {
      const { cum, totalLen } = computeLaneArcLengths(best);
      if (totalLen >= 1.2) {
        streets.push({ ...st, centerPts: best, cum, totalLen });
      }
    }
  }

  // Per-street split fractions (always include start 0 and end 1)
  const splits = streets.map(() => [0, 1]);

  // 1) Detect all pairwise street intersections
  for (let i = 0; i < streets.length; i++) {
    const si = streets[i];
    for (let j = i + 1; j < streets.length; j++) {
      const sj = streets[j];
      for (let a = 0; a < si.centerPts.length - 1; a++) {
        const pa = si.centerPts[a];
        const pb = si.centerPts[a + 1];
        for (let b = 0; b < sj.centerPts.length - 1; b++) {
          const pc = sj.centerPts[b];
          const pd = sj.centerPts[b + 1];
          const hit = segmentIntersection2D(pa.x, pa.z, pb.x, pb.z, pc.x, pc.z, pd.x, pd.z);
          if (!hit) continue;
          const fi = (si.cum[a] + hit.t * (si.cum[a + 1] - si.cum[a])) / si.totalLen;
          const fj = (sj.cum[b] + hit.u * (sj.cum[b + 1] - sj.cum[b])) / sj.totalLen;
          splits[i].push(fi);
          splits[j].push(fj);
        }
      }
    }
  }

  // 2) Snap near-miss T-junction endpoints (e.g. side streets meeting avenues within 0.55 units)
  const T_SNAP_DIST = 0.55;
  for (let i = 0; i < streets.length; i++) {
    const si = streets[i];
    const endpoints = [si.centerPts[0], si.centerPts[si.centerPts.length - 1]];
    for (const ep of endpoints) {
      for (let j = 0; j < streets.length; j++) {
        if (i === j) continue;
        const sj = streets[j];
        let bestD = T_SNAP_DIST;
        let bestF = -1;
        for (let b = 0; b < sj.centerPts.length - 1; b++) {
          const cp = closestPointOnSegment(
            ep.x, ep.z,
            sj.centerPts[b].x, sj.centerPts[b].z,
            sj.centerPts[b + 1].x, sj.centerPts[b + 1].z
          );
          if (cp.dist < bestD) {
            bestD = cp.dist;
            bestF = (sj.cum[b] + cp.t * (sj.cum[b + 1] - sj.cum[b])) / sj.totalLen;
          }
        }
        if (bestF >= 0) {
          splits[j].push(bestF);
        }
      }
    }
  }

  // Helper: cluster intersection points into unique graph nodes
  const nodes = [];
  const NODE_CLUSTER_DIST = 0.44;
  const getOrCreateNode = (x, z) => {
    for (let k = 0; k < nodes.length; k++) {
      if (Math.hypot(nodes[k].x - x, nodes[k].z - z) <= NODE_CLUSTER_DIST) {
        return nodes[k].id;
      }
    }
    const id = nodes.length;
    nodes.push({ id, x, z, outEdges: [], inEdges: [] });
    return id;
  };

  // 3) Build directed right-hand edges between consecutive split nodes on every street
  const edges = [];
  const addDirectedEdge = (fromId, toId, street, rawCenterPts, dirLabel) => {
    if (fromId === toId) return;
    const rawLanePts = buildOffsetLanePoints(rawCenterPts, street.offset);
    if (rawLanePts.length < 2) return;

    // Guarantee every single lane point stays strictly inside black asphalt (including scaled tire half-width margin!)
    const minDepth = street.allowBus ? 0.112 : (street.allowTruck ? 0.094 : 0.076);
    const lanePts = [];
    for (let idx = 0; idx < rawLanePts.length; idx++) {
      const lp = rawLanePts[idx];
      const cp = rawCenterPts[idx] || lp;
      const clamped = clampPointInsideAsphalt(lp.x, lp.z, cp.x, cp.z, sampleCurbSignedDist, minDepth);
      if (clamped.onAsphalt) {
        lanePts.push({ x: clamped.x, z: clamped.z });
      }
    }
    if (lanePts.length < 2) return;

    const { cum, totalLen } = computeLaneArcLengths(lanePts);
    if (totalLen < 0.35) return;

    const p0 = lanePts[0];
    const p1 = lanePts[1];
    const pe0 = lanePts[lanePts.length - 2];
    const pe1 = lanePts[lanePts.length - 1];
    const sLen = Math.max(1e-6, Math.hypot(p1.x - p0.x, p1.z - p0.z));
    const eLen = Math.max(1e-6, Math.hypot(pe1.x - pe0.x, pe1.z - pe0.z));

    const edge = {
      id: edges.length,
      streetId: street.id,
      direction: dirLabel,
      tier: street.tier,
      weight: street.weight,
      allowBus: Boolean(street.allowBus),
      allowTruck: Boolean(street.allowTruck),
      from: fromId,
      to: toId,
      pts: lanePts,
      cum,
      totalLen,
      startDir: { x: (p1.x - p0.x) / sLen, z: (p1.z - p0.z) / sLen },
      endDir: { x: (pe1.x - pe0.x) / eLen, z: (pe1.z - pe0.z) / eLen },
    };
    edges.push(edge);
    nodes[fromId].outEdges.push(edge.id);
    nodes[toId].inEdges.push(edge.id);
  };

  for (let i = 0; i < streets.length; i++) {
    const st = streets[i];
    const sorted = [...splits[i]].sort((a, b) => a - b);
    const dedup = [sorted[0]];
    for (let k = 1; k < sorted.length; k++) {
      if ((sorted[k] - dedup[dedup.length - 1]) * st.totalLen >= 0.42) {
        dedup.push(sorted[k]);
      } else if (k === sorted.length - 1) {
        dedup[dedup.length - 1] = 1;
      }
    }

    for (let k = 0; k < dedup.length - 1; k++) {
      const f0 = dedup[k];
      const f1 = dedup[k + 1];
      const segPts = slicePolylineByFractions(st.centerPts, st.cum, f0, f1);
      if (segPts.length < 2) continue;
      const nA = getOrCreateNode(segPts[0].x, segPts[0].z);
      const nB = getOrCreateNode(segPts[segPts.length - 1].x, segPts[segPts.length - 1].z);
      addDirectedEdge(nA, nB, st, segPts, "fwd");
      addDirectedEdge(nB, nA, st, segPts.slice().reverse(), "rev");
    }
  }

  const trafficControls = buildTrafficControls(nodes, edges);

  return { nodes, edges, streets, mapCenter, maxR, trafficControls };
}

export const TRAFFIC_LIGHT_GREEN_S = 7.5;
export const TRAFFIC_LIGHT_YELLOW_S = 1.8;
export const TRAFFIC_LIGHT_ALL_RED_S = 0.7;
export const TRAFFIC_LIGHT_AXIS_CYCLE_S =
  TRAFFIC_LIGHT_GREEN_S + TRAFFIC_LIGHT_YELLOW_S + TRAFFIC_LIGHT_ALL_RED_S;
export const TRAFFIC_LIGHT_FULL_CYCLE_S = TRAFFIC_LIGHT_AXIS_CYCLE_S * 2;
export const STOP_SIGN_PAUSE_S = 0.65;
export const SIGNAL_STOP_LINE_DIST = 0.78;
export const SIGNAL_SLOW_DIST = 1.38;

/**
 * Agile two-axis traffic light controller (NS / EW).
 * Never returns simultaneous green on both axes and enforces an all-red clearance phase.
 */
export function evaluateTrafficLightPhase(simTime, phaseOffset = 0) {
  const raw = (Number.isFinite(simTime) ? simTime : 0) + (Number.isFinite(phaseOffset) ? phaseOffset : 0);
  const t = ((raw % TRAFFIC_LIGHT_FULL_CYCLE_S) + TRAFFIC_LIGHT_FULL_CYCLE_S) % TRAFFIC_LIGHT_FULL_CYCLE_S;
  const gEnd = TRAFFIC_LIGHT_GREEN_S;
  const yEnd = gEnd + TRAFFIC_LIGHT_YELLOW_S;
  const aEnd = TRAFFIC_LIGHT_AXIS_CYCLE_S;

  if (t < gEnd) return { ns: "green", ew: "red" };
  if (t < yEnd) return { ns: "yellow", ew: "red" };
  if (t < aEnd) return { ns: "red", ew: "red" };

  const t2 = t - aEnd;
  if (t2 < gEnd) return { ns: "red", ew: "green" };
  if (t2 < yEnd) return { ns: "red", ew: "yellow" };
  return { ns: "red", ew: "red" };
}

/**
 * Derive arterial traffic lights (3 main junctions) and residential ALTO stop signs
 * strictly from real connected graph nodes and directed edges.
 */
export function buildTrafficControls(nodes, edges) {
  const nodeMeta = nodes.map((node) => {
    const streetIds = new Set();
    let minTier = 4;
    for (const eid of node.inEdges) {
      const e = edges[eid];
      if (!e) continue;
      streetIds.add(e.streetId);
      if (e.tier < minTier) minTier = e.tier;
    }
    for (const eid of node.outEdges) {
      const e = edges[eid];
      if (!e) continue;
      streetIds.add(e.streetId);
      if (e.tier < minTier) minTier = e.tier;
    }
    return {
      node,
      streetIds,
      minTier,
      degree: node.inEdges.length + node.outEdges.length,
    };
  });

  const pickBestNode = (matchFn) => {
    let best = null;
    for (const m of nodeMeta) {
      if (!matchFn(m.streetIds)) continue;
      if (!best || m.degree > best.degree) best = m;
    }
    return best;
  };

  const trafficLights = [];
  const usedLightNodeIds = new Set();
  const addLight = (candidate, label) => {
    if (!candidate || usedLightNodeIds.has(candidate.node.id)) return;
    usedLightNodeIds.add(candidate.node.id);
    trafficLights.push({
      id: `tl_${trafficLights.length}`,
      nodeId: candidate.node.id,
      x: candidate.node.x,
      z: candidate.node.z,
      phaseOffset: trafficLights.length * 3.3,
      label,
      streets: Array.from(candidate.streetIds),
    });
  };

  // 1. bulevar_c39 x av60_east / av60_west
  addLight(
    pickBestNode((s) => s.has("bulevar_c39") && (s.has("av60_east") || s.has("av60_west"))),
    "Bulevar C.39 × Av. 60"
  );
  // 2. bulevar_c39 x av66_east
  addLight(
    pickBestNode((s) => s.has("bulevar_c39") && s.has("av66_east")),
    "Bulevar C.39 × Av. 66"
  );
  // 3. ruta_207 x av66_east (or ruta_207 x av60_east if it has better graph connectivity)
  const r207Av66 = pickBestNode((s) => s.has("ruta_207") && s.has("av66_east"));
  const r207Av60 = pickBestNode((s) => s.has("ruta_207") && s.has("av60_east"));
  const thirdCandidate =
    r207Av60 && (!r207Av66 || r207Av60.degree > r207Av66.degree)
      ? { meta: r207Av60, label: "Ruta 207 × Av. 60" }
      : { meta: r207Av66, label: "Ruta 207 × Av. 66" };
  addLight(thirdCandidate.meta, thirdCandidate.label);

  // Stop signs ("ALTO") where residential streets (tier 4) enter arterials (tier <= 2) without a signal
  const stopSigns = [];
  const MIN_STOP_SPACING = 0.55;
  for (const m of nodeMeta) {
    if (usedLightNodeIds.has(m.node.id)) continue;
    if (m.minTier > 2) continue;

    // Skip corners very close to a signalized intersection
    let nearLight = false;
    for (const tl of trafficLights) {
      if (Math.hypot(tl.x - m.node.x, tl.z - m.node.z) < 0.95) {
        nearLight = true;
        break;
      }
    }
    if (nearLight) continue;

    for (const eid of m.node.inEdges) {
      const e = edges[eid];
      if (!e || e.tier !== 4) continue;
      const lastPt = e.pts[e.pts.length - 1];
      if (!lastPt) continue;

      let duplicate = false;
      for (const s of stopSigns) {
        if (Math.hypot(s.approachX - lastPt.x, s.approachZ - lastPt.z) < MIN_STOP_SPACING) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) continue;

      stopSigns.push({
        id: `stop_${stopSigns.length}`,
        nodeId: m.node.id,
        edgeId: e.id,
        streetId: e.streetId,
        nodeX: m.node.x,
        nodeZ: m.node.z,
        approachX: lastPt.x,
        approachZ: lastPt.z,
        dirX: e.endDir.x,
        dirZ: e.endDir.z,
      });
    }
  }

  return { trafficLights, stopSigns };
}

export const TURN_MAX_ANGLE_DOT_BY_KIND = Object.freeze({
  bus: -0.26,       // ~105° max turn (no sharp hooks/U-turns for "La Peri")
  truck: -0.42,     // ~115° max turn
  pickup: -0.60,    // ~127° max turn
  suv: -0.60,
  sedan: -0.64,     // ~130° max turn
  taxi: -0.64,
  hatchback: -0.64,
  moto: -0.70,      // ~134° max turn
});

export function getTurnMaxAngleDot(kind, isBus = false) {
  if (isBus || kind === "bus") return TURN_MAX_ANGLE_DOT_BY_KIND.bus;
  return TURN_MAX_ANGLE_DOT_BY_KIND[kind] ?? TURN_MAX_ANGLE_DOT_BY_KIND.sedan;
}

/**
 * Find a forward entry point along `toEdge` so a turn transition starting at `p0`
 * never jumps backward against `toEdge.startDir` (common on skewed intersections).
 */
function resolveForwardEntryOnEdge(p0, fromEndDir, toEdge, minAdvance = 0.04) {
  const pts = toEdge.pts;
  const fallbackPt = pts[0];
  if (!pts || pts.length < 2) {
    return { pt: fallbackPt, startDist: 0 };
  }
  const dir = toEdge.startDir;
  const dx0 = fallbackPt.x - p0.x;
  const dz0 = fallbackPt.z - p0.z;
  const dotTo0 = dx0 * dir.x + dz0 * dir.z;
  const dotFrom0 = fromEndDir ? dx0 * fromEndDir.x + dz0 * fromEndDir.z : 1;

  // Already ahead along the target lane (and not strongly reversing along arrival dir)
  if (dotTo0 >= -0.01 && dotFrom0 >= -0.04) {
    return { pt: fallbackPt, startDist: 0 };
  }

  // Scale required forward advance along `toEdge` when turning across a wide offset
  // so the turn chord stays aligned with the destination lane instead of dipping backward
  const perpTo0 = Math.abs(dx0 * -dir.z + dz0 * dir.x);
  const adaptiveMinAdvance = Math.max(minAdvance, Math.min(0.42, perpTo0 * 1.1));

  // Compute cumulative lengths on the fly if caller passed a mock edge without `cum`
  let cumDist = 0;
  let firstToForward = null;
  const maxScan = Math.min(1.8, (toEdge.totalLen || 1.8) * 0.65);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    if (segLen < 1e-5) continue;

    // Sample along segment for the first point cleanly ahead of p0
    const subSteps = Math.max(1, Math.ceil(segLen / 0.08));
    for (let s = 1; s <= subSteps; s++) {
      const t = s / subSteps;
      const candX = a.x + (b.x - a.x) * t;
      const candZ = a.z + (b.z - a.z) * t;
      const dCand = cumDist + segLen * t;
      if (dCand > maxScan) break;

      const ddx = candX - p0.x;
      const ddz = candZ - p0.z;
      const dTo = ddx * dir.x + ddz * dir.z;
      const dFrom = fromEndDir ? ddx * fromEndDir.x + ddz * fromEndDir.z : 1;
      if (dTo >= adaptiveMinAdvance) {
        if (!firstToForward) {
          firstToForward = { pt: { x: candX, z: candZ }, startDist: dCand };
        }
        if (dFrom >= -0.02) {
          return { pt: { x: candX, z: candZ }, startDist: dCand };
        }
      }
    }
    cumDist += segLen;
    if (cumDist > maxScan) break;
  }

  return firstToForward || { pt: fallbackPt, startDist: 0 };
}

/**
 * Build a smooth quadratic Bézier turn arc connecting the end of `fromEdge` to the start of `toEdge`.
 * Prevents sharp teleporting angles AND gives smooth Costa Rican street-corner steering!
 */
export function buildTurnTransitionPoints(fromEdge, toEdge, node, steps = 6, sampleCurbSignedDist = null) {
  const p0 = fromEdge.pts[fromEdge.pts.length - 1];
  const rawP2 = toEdge.pts[0];
  const isUturn = fromEdge.streetId === toEdge.streetId && fromEdge.from === toEdge.to;
  const minDepth =
    fromEdge.allowBus || toEdge.allowBus
      ? 0.114
      : (fromEdge.allowTruck || toEdge.allowTruck ? 0.096 : 0.078);

  if (isUturn) {
    // Compact smooth U-turn curving inside road/cul-de-sac asphalt (never climbs sidewalk curbs!)
    const midX = (p0.x + rawP2.x) * 0.5 + fromEdge.endDir.x * 0.14;
    const midZ = (p0.z + rawP2.z) * 0.5 + fromEdge.endDir.z * 0.14;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      const rx = u * u * p0.x + 2 * u * t * midX + t * t * rawP2.x;
      const rz = u * u * p0.z + 2 * u * t * midZ + t * t * rawP2.z;
      const cl = clampPointInsideAsphalt(rx, rz, node.x, node.z, sampleCurbSignedDist, minDepth);
      pts.push({ x: cl.x, z: cl.z });
    }
    pts.targetStartDist = 0;
    return pts;
  }

  // Detect straight-through continuation on the same street (eliminate micro-reversal flips like 179°)
  const turnDot = fromEdge.endDir.x * toEdge.startDir.x + fromEdge.endDir.z * toEdge.startDir.z;
  const isStraightSameStreet = fromEdge.streetId === toEdge.streetId && turnDot > 0.7;

  // Ensure the target entry point lies cleanly ahead along `toEdge` (never backward across the node)
  const entry = resolveForwardEntryOnEdge(p0, fromEdge.endDir, toEdge, isStraightSameStreet ? 0.02 : 0.04);
  const p2 = entry.pt;
  const targetStartDist = entry.startDist;

  // Helper to build a direct clamped linear interpolation fallback (guaranteed loop-free)
  const buildLinearFallback = () => {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const rx = p0.x + (p2.x - p0.x) * t;
      const rz = p0.z + (p2.z - p0.z) * t;
      const cl = clampPointInsideAsphalt(rx, rz, node.x, node.z, sampleCurbSignedDist, minDepth);
      pts.push({ x: cl.x, z: cl.z });
    }
    pts.targetStartDist = targetStartDist;
    return pts;
  };

  const chordX = p2.x - p0.x;
  const chordZ = p2.z - p0.z;
  const chordLen = Math.hypot(chordX, chordZ);
  if (isStraightSameStreet || chordLen < 0.08) {
    return buildLinearFallback();
  }

  // Control point pulled toward intersection center so corner arcs stay cleanly inside black asphalt
  const ctrlX = (p0.x + p2.x) * 0.16 + node.x * 0.68;
  const ctrlZ = (p0.z + p2.z) * 0.16 + node.z * 0.68;

  // Verify the control point advances cleanly from p0 toward p2 without reversing or forming a loop
  const v0x = ctrlX - p0.x;
  const v0z = ctrlZ - p0.z;
  const v1x = p2.x - ctrlX;
  const v1z = p2.z - ctrlZ;
  const chordUx = chordX / chordLen;
  const chordUz = chordZ / chordLen;
  const ctrlChordProj = v0x * chordUx + v0z * chordUz;
  const dir0Dot = v0x * fromEdge.endDir.x + v0z * fromEdge.endDir.z;
  const dir1Dot = v1x * toEdge.startDir.x + v1z * toEdge.startDir.z;
  if (ctrlChordProj < 0 || ctrlChordProj > chordLen || dir0Dot < -0.01 || dir1Dot < -0.01) {
    return buildLinearFallback();
  }

  const pts = [];
  let prevProj = -Infinity;
  let hasBackwardStep = false;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const rx = u * u * p0.x + 2 * u * t * ctrlX + t * t * p2.x;
    const rz = u * u * p0.z + 2 * u * t * ctrlZ + t * t * p2.z;
    const cl = clampPointInsideAsphalt(rx, rz, node.x, node.z, sampleCurbSignedDist, minDepth);
    const proj = (cl.x - p0.x) * chordUx + (cl.z - p0.z) * chordUz;
    if (i > 0 && proj < prevProj - 0.015) {
      hasBackwardStep = true;
      break;
    }
    prevProj = proj;
    pts.push({ x: cl.x, z: cl.z });
  }
  if (hasBackwardStep) return buildLinearFallback();
  pts.targetStartDist = targetStartDist;
  return pts;
}

/**
 * Choose the next outgoing directed edge at `node`, weighted by priority tiers & natural forward momentum.
 * Never reverses on the spot unless it's a true dead-end (or bus reaching end of arterial corridor).
 * Respects class-based angular turn limits (`bus`/`truck` vs `sedan`/`moto`).
 */
export function pickNextEdge(
  graph,
  currentEdge,
  { isBus = false, kind = undefined, rng = Math.random, allowUTurnFallback = true } = {}
) {
  const node = graph.nodes[currentEdge.to];
  if (!node || node.outEdges.length === 0) return null;

  const candidates = [];
  for (const eid of node.outEdges) {
    const e = graph.edges[eid];
    if (!e) continue;
    if (isBus && !e.allowBus) continue;
    candidates.push(e);
  }
  if (candidates.length === 0) return null;

  const minTurnDot = getTurnMaxAngleDot(kind, isBus);

  // Strictly forbid U-turns (returning on opposite lane of same street) whenever ANY other exit exists
  const isSameStreetUTurn = (e) =>
    e.streetId === currentEdge.streetId &&
    (e.to === currentEdge.from ||
      (e.direction && currentEdge.direction && e.direction !== currentEdge.direction));
  const isSharpReversal = (e) => {
    const dot = currentEdge.endDir.x * e.startDir.x + currentEdge.endDir.z * e.startDir.z;
    return dot < minTurnDot;
  };
  const nonReverseStrict = candidates.filter((e) => !isSameStreetUTurn(e) && !isSharpReversal(e));
  const nonSameStreetUTurn = candidates.filter((e) => !isSameStreetUTurn(e));
  const pool =
    nonReverseStrict.length > 0
      ? nonReverseStrict
      : (allowUTurnFallback
          ? (nonSameStreetUTurn.length > 0 ? nonSameStreetUTurn : candidates)
          : []);
  if (pool.length === 0) return null;

  // Score each outgoing edge: priority weight + straight-ahead continuity bonus
  let total = 0;
  const weights = pool.map((e) => {
    const dot = currentEdge.endDir.x * e.startDir.x + currentEdge.endDir.z * e.startDir.z;
    const sameStreetBonus = e.streetId === currentEdge.streetId ? 1.85 : 1.0;
    const straightBonus = dot > 0.6 ? 1.35 : (dot > -0.2 ? 0.95 : 0.65);
    const w = e.weight * sameStreetBonus * straightBonus;
    total += w;
    return w;
  });

  let roll = rng() * total;
  for (let i = 0; i < pool.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return pool[i];
  }
  return pool[0];
}

export const VEHICLE_SCALE_BY_KIND = Object.freeze({
  bus: 1.48,
  truck: 1.36,
  pickup: 1.26,
  suv: 1.26,
  sedan: 1.24,
  taxi: 1.24,
  hatchback: 1.24,
  moto: 1.10,
});

export function getVehicleScale(kind) {
  return VEHICLE_SCALE_BY_KIND[kind] ?? VEHICLE_SCALE_BY_KIND.sedan;
}

export function getVehicleHalfLength(kind) {
  const s = getVehicleScale(kind);
  if (kind === "bus") return Number((0.242 * s).toFixed(4));
  if (kind === "truck") return Number((0.185 * s).toFixed(4));
  if (kind === "pickup") return Number((0.125 * s).toFixed(4));
  if (kind === "suv") return Number((0.118 * s).toFixed(4));
  if (kind === "taxi" || kind === "sedan") return Number((0.11 * s).toFixed(4));
  if (kind === "hatchback") return Number((0.095 * s).toFixed(4));
  if (kind === "moto") return Number((0.064 * s).toFixed(4));
  return Number((0.11 * s).toFixed(4));
}

export function getVehicleHalfWidth(kind) {
  const s = getVehicleScale(kind);
  if (kind === "bus") return Number((0.074 * s).toFixed(4));
  if (kind === "truck") return Number((0.068 * s).toFixed(4));
  if (kind === "pickup") return Number((0.058 * s).toFixed(4));
  if (kind === "suv") return Number((0.057 * s).toFixed(4));
  if (kind === "taxi" || kind === "sedan") return Number((0.053 * s).toFixed(4));
  if (kind === "hatchback") return Number((0.051 * s).toFixed(4));
  if (kind === "moto") return Number((0.028 * s).toFixed(4));
  return Number((0.053 * s).toFixed(4));
}

export function getVehicleColliderDimensions(kind) {
  return {
    halfW: getVehicleHalfWidth(kind),
    halfL: getVehicleHalfLength(kind),
  };
}

function overlapsAnyVehicleOBB(px, pz, playerRadius, vehicles, ignoreIndex = -1) {
  const rSq = playerRadius * playerRadius;
  for (let i = 0; i < vehicles.length; i++) {
    if (i === ignoreIndex) continue;
    const v = vehicles[i];
    if (!v) continue;
    const vx = Number.isFinite(v.x) ? v.x : v.posX;
    const vz = Number.isFinite(v.z) ? v.z : v.posZ;
    if (!Number.isFinite(vx) || !Number.isFinite(vz)) continue;
    const halfW = Number.isFinite(v.halfW) ? v.halfW : getVehicleHalfWidth(v.kind);
    const halfL = Number.isFinite(v.halfL) ? v.halfL : getVehicleHalfLength(v.kind);
    const dx = px - vx;
    const dz = pz - vz;
    const maxR = Math.hypot(halfW, halfL) + playerRadius;
    if (dx * dx + dz * dz >= maxR * maxR) continue;

    const yaw = Number.isFinite(v.yaw) ? v.yaw : (Number.isFinite(v.rotY) ? v.rotY : 0);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const cx = Math.max(-halfW, Math.min(halfW, lx));
    const cz = Math.max(-halfL, Math.min(halfL, lz));
    const ex = lx - cx;
    const ez = lz - cz;
    if (ex * ex + ez * ez < rSq - 1e-9) return true;
  }
  return false;
}

/**
 * Pure 2D circle-vs-OBB collision resolver for player against moving and parked vehicles.
 * Projects the player into each vehicle's local frame (local +Z = forward (sin yaw, cos yaw),
 * local +X = right (cos yaw, -sin yaw)) and applies minimum push-out so diagonal impacts
 * glide smoothly along the vehicle sides without snagging.
 *
 * Optional soft-lock protection via `options`:
 *  - `isWalkable(x, z)`: if minimum push-out would push the player into a wall or non-walkable cell,
 *    tries alternate free axes before falling back to `(prevX, prevZ)`.
 */
export function resolvePlayerVehicleCollision(px, pz, playerRadius, vehicles, options = {}) {
  if (!Array.isArray(vehicles) || vehicles.length === 0 || !(playerRadius > 0)) {
    return { x: px, z: pz, collided: false };
  }

  const isWalkableFn = typeof options?.isWalkable === "function" ? options.isWalkable : null;
  const hasPrev = Number.isFinite(options?.prevX) && Number.isFinite(options?.prevZ);
  const eps = 1e-4;
  const rSq = playerRadius * playerRadius;

  let curX = px;
  let curZ = pz;
  let collided = false;

  for (let pass = 0; pass < 3; pass++) {
    let passHit = false;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!v) continue;
      const vx = Number.isFinite(v.x) ? v.x : v.posX;
      const vz = Number.isFinite(v.z) ? v.z : v.posZ;
      if (!Number.isFinite(vx) || !Number.isFinite(vz)) continue;

      const halfW = Number.isFinite(v.halfW) ? v.halfW : getVehicleHalfWidth(v.kind);
      const halfL = Number.isFinite(v.halfL) ? v.halfL : getVehicleHalfLength(v.kind);

      const dx = curX - vx;
      const dz = curZ - vz;
      const maxR = Math.hypot(halfW, halfL) + playerRadius + eps;
      if (dx * dx + dz * dz >= maxR * maxR) continue;

      const yaw = Number.isFinite(v.yaw) ? v.yaw : (Number.isFinite(v.rotY) ? v.rotY : 0);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);

      // Project world offset into vehicle local space
      const lx = dx * rightX + dz * rightZ;
      const lz = dx * fwdX + dz * fwdZ;

      const cx = Math.max(-halfW, Math.min(halfW, lx));
      const cz = Math.max(-halfL, Math.min(halfL, lz));
      const ex = lx - cx;
      const ez = lz - cz;
      const distSq = ex * ex + ez * ez;

      if (distSq >= rSq) continue;

      let pushLX = 0;
      let pushLZ = 0;
      let altLX = 0;
      let altLZ = 0;

      if (distSq > 1e-10) {
        const dist = Math.sqrt(distSq);
        const pen = playerRadius - dist + eps;
        pushLX = (ex / dist) * pen;
        pushLZ = (ez / dist) * pen;
        // Alternate tangent-aligned escape along vehicle's other axis if primary is blocked by a wall
        const signX = lx >= 0 ? 1 : -1;
        const signZ = lz >= 0 ? 1 : -1;
        if (Math.abs(ex) >= Math.abs(ez)) {
          altLZ = signZ * (halfL + playerRadius + eps - Math.abs(lz));
        } else {
          altLX = signX * (halfW + playerRadius + eps - Math.abs(lx));
        }
      } else {
        // Player center is inside the OBB: push out along nearest face
        const penX = halfW - Math.abs(lx) + playerRadius + eps;
        const penZ = halfL - Math.abs(lz) + playerRadius + eps;
        const signX = lx >= 0 ? 1 : -1;
        const signZ = lz >= 0 ? 1 : -1;
        if (penX <= penZ) {
          pushLX = signX * penX;
          altLZ = signZ * penZ;
        } else {
          pushLZ = signZ * penZ;
          altLX = signX * penX;
        }
      }

      const candX = curX + pushLX * rightX + pushLZ * fwdX;
      const candZ = curZ + pushLX * rightZ + pushLZ * fwdZ;

      if (!isWalkableFn || isWalkableFn(candX, candZ)) {
        curX = candX;
        curZ = candZ;
      } else {
        // Primary push-out hits a wall or non-walkable area: try alternate free axes to prevent soft-lock
        const altCandidates = [
          {
            x: curX + altLX * rightX + altLZ * fwdX,
            z: curZ + altLX * rightZ + altLZ * fwdZ,
          },
          {
            x: curX - pushLX * rightX - pushLZ * fwdX,
            z: curZ - pushLX * rightZ - pushLZ * fwdZ,
          },
          { x: candX, z: curZ },
          { x: curX, z: candZ },
        ];
        let resolved = false;
        for (let c = 0; c < altCandidates.length; c++) {
          const ac = altCandidates[c];
          if (isWalkableFn(ac.x, ac.z) && !overlapsAnyVehicleOBB(ac.x, ac.z, playerRadius, vehicles)) {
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

export const INTERSECTION_BOX_RADIUS = 0.36;
export const STUCK_RELEASE_THRESHOLD = 2.2;
export const STUCK_RELEASE_WINDOW = 1.4;

/**
 * Strict total-order priority comparator for multi-vehicle conflict resolution.
 * Returns < 0 if `a` has higher priority than `b`, > 0 if `b` has higher priority.
 * Lexicographic tuple: (active release window, already inside intersection, road tier,
 * quantized distance to intersection, deterministic vehicle id) — mathematically
 * acyclic, preventing 3- or 4-car A->B->C->A wait cycles.
 */
export function compareVehiclePriority(a, b) {
  const aRel = (a?.releaseTimer || 0) > 0 ? 0 : 1;
  const bRel = (b?.releaseTimer || 0) > 0 ? 0 : 1;
  if (aRel !== bRel) return aRel - bRel;

  const aIn = a?.inIntersection ? 0 : 1;
  const bIn = b?.inIntersection ? 0 : 1;
  if (aIn !== bIn) return aIn - bIn;

  const aTier = Number.isFinite(a?.tier) ? a.tier : 4;
  const bTier = Number.isFinite(b?.tier) ? b.tier : 4;
  if (aTier !== bTier) return aTier - bTier;

  const aDist = Number.isFinite(a?.distToIntersection)
    ? Math.round(Math.max(0, a.distToIntersection) * 20)
    : 99999;
  const bDist = Number.isFinite(b?.distToIntersection)
    ? Math.round(Math.max(0, b.distToIntersection) * 20)
    : 99999;
  if (aDist !== bDist) return aDist - bDist;

  const aId = Number.isFinite(a?.id) ? a.id : 0;
  const bId = Number.isFinite(b?.id) ? b.id : 0;
  return aId - bId;
}

/**
 * Pure, deadlock-free target speed calculator for a vehicle at `vIndex`.
 * - Always yields unconditionally to the player.
 * - Gives absolute priority to vehicles already inside the intersection box to clear it,
 *   and holds approaching vehicles outside the box when the exit lane is occupied.
 * - Uses strict total-order multi-vehicle priority (tier -> progress -> id) so 3-4 car
 *   intersection cycles cannot form.
 * - Grants a short jam-release window strictly to the jam leader after sustained waits
 *   (> STUCK_RELEASE_THRESHOLD) without rear-end overlaps.
 */
export function computeVehicleTargetSpeed(
  vIndex,
  vehicles,
  pose,
  baseSpeed,
  {
    playerPos = null,
    stuckTimer = 0,
    releaseTimer = 0,
    kind = "sedan",
    inTurn = false,
    inIntersection = undefined,
    distToIntersection = undefined,
    tier = undefined,
    id = undefined,
    signalState = null,
  } = {}
) {
  const fwdX = Math.sin(pose.rotY);
  const fwdZ = Math.cos(pose.rotY);
  const rightX = Math.cos(pose.rotY);
  const rightZ = -Math.sin(pose.rotY);
  const myHalfLen = getVehicleHalfLength(kind);

  let targetSpeed = inTurn ? baseSpeed * 0.68 : baseSpeed;
  const blockedByPlayer = false;
  let blockedByVehicle = false;
  let blockedBySignal = false;

  // Scale lookahead and braking buffers proportionally with cruise speed so faster traffic never overlaps
  const speedScale = Math.max(1, baseSpeed / 0.85);
  const speedExcess = Math.max(0, baseSpeed - 0.85);

  // 1) Smart 2-zone courtesy braking strictly inside the vehicle's lane corridor (ignores sidewalk & opposite lane)
  if (playerPos) {
    const toPlayerX = playerPos.x - pose.x;
    const toPlayerZ = playerPos.z - pose.z;
    const longDist = toPlayerX * fwdX + toPlayerZ * fwdZ;
    const playerStopDist = Math.max(myHalfLen + 0.85, myHalfLen + 0.78 + baseSpeed * 0.34);
    const playerSlowDist = playerStopDist + Math.max(0.85, baseSpeed * 0.9);
    if (longDist > 0 && longDist < playerSlowDist) {
      const latDist = Math.abs(toPlayerX * rightX + toPlayerZ * rightZ);
      const laneHalfW =
        (kind === "bus" ? 0.115 : kind === "truck" ? 0.095 : kind === "moto" ? 0.05 : 0.072) + 0.13;
      if (latDist <= laneHalfW) {
        if (longDist < playerStopDist) {
          return {
            targetSpeed: 0,
            blockedByPlayer: true,
            blockedByVehicle: false,
            blockedBySignal: false,
            isJamLeader: false,
          };
        }
        const ratio = (longDist - playerStopDist) / Math.max(0.01, playerSlowDist - playerStopDist);
        targetSpeed = Math.min(targetSpeed, baseSpeed * Math.max(0.18, ratio));
      }
    }
  }

  const selfVeh = vehicles[vIndex] || {};
  const selfInIntersection = Boolean(
    inIntersection !== undefined
      ? inIntersection
      : (selfVeh.inIntersection ?? (inTurn || selfVeh.inTurn))
  );
  const selfDistToIntersection = Number.isFinite(distToIntersection)
    ? distToIntersection
    : (Number.isFinite(selfVeh.distToIntersection)
        ? selfVeh.distToIntersection
        : (selfInIntersection ? 0 : null));
  const selfTier = Number.isFinite(tier)
    ? tier
    : (Number.isFinite(selfVeh.tier) ? selfVeh.tier : 4);
  const selfId = Number.isFinite(id)
    ? id
    : (Number.isFinite(selfVeh.id) ? selfVeh.id : vIndex);
  const selfReleaseTimer = Math.max(releaseTimer || 0, selfVeh.releaseTimer || 0);
  const selfSpeed = Number.isFinite(selfVeh.curSpeed) ? selfVeh.curSpeed : 0;

  const selfMeta = {
    id: selfId,
    tier: selfTier,
    inIntersection: selfInIntersection,
    distToIntersection: selfDistToIntersection,
    releaseTimer: selfReleaseTimer,
  };

  // 1b) Traffic signal control (never stops a vehicle already inside the intersection box)
  if (!selfInIntersection && (signalState === "red" || signalState === "yellow")) {
    if (selfDistToIntersection === null || selfDistToIntersection <= SIGNAL_STOP_LINE_DIST) {
      return {
        targetSpeed: 0,
        blockedByPlayer: false,
        blockedByVehicle: false,
        blockedBySignal: true,
        isJamLeader: false,
      };
    }
    if (selfDistToIntersection <= SIGNAL_SLOW_DIST) {
      const ratio =
        (selfDistToIntersection - SIGNAL_STOP_LINE_DIST) /
        Math.max(0.01, SIGNAL_SLOW_DIST - SIGNAL_STOP_LINE_DIST);
      targetSpeed = Math.min(targetSpeed, baseSpeed * Math.max(0.18, ratio));
      blockedBySignal = true;
    }
  }

  // 2) Heading-aware, corridor-scoped vehicle spacing & acyclic multi-vehicle tie-breaking
  const isLarge = kind === "bus" || kind === "truck";
  const sameLaneWidth = isLarge ? 0.22 : 0.18;
  const crossLaneWidth = isLarge ? 0.38 : 0.32;
  const maxScanGap = Math.max(0.94 + myHalfLen, 0.70 + myHalfLen + baseSpeed * 0.50);
  const followZone = 0.48 * speedScale;
  const crossBuffer = 0.14 + speedExcess * 0.18;

  let hasSameLaneBlockerAhead = false;
  let hasImminentRearEnd = false;
  let hasHigherPriorityStuckPeer = false;

  for (let j = 0; j < vehicles.length; j++) {
    if (j === vIndex) continue;
    const other = vehicles[j];
    const ox = other.posX - pose.x;
    const oz = other.posZ - pose.z;
    const gap = Math.hypot(ox, oz);
    if (gap <= 0.001 || gap >= maxScanGap + 0.25) continue;

    const otherInIntersection = Boolean(other.inIntersection ?? other.inTurn);
    const otherMeta = {
      id: Number.isFinite(other.id) ? other.id : j,
      tier: Number.isFinite(other.tier) ? other.tier : 4,
      inIntersection: otherInIntersection,
      distToIntersection: Number.isFinite(other.distToIntersection)
        ? other.distToIntersection
        : (otherInIntersection ? 0 : null),
      releaseTimer: other.releaseTimer || 0,
    };
    const iHavePriority = compareVehiclePriority(selfMeta, otherMeta) < 0;

    // Only one leader per local jam cluster should enter a release window at a time
    if (
      otherMeta.releaseTimer > 0 ||
      ((other.stuckTimer || 0) > 1.2 && !other.blockedByPlayer && !iHavePriority)
    ) {
      hasHigherPriorityStuckPeer = true;
    }

    if (gap >= maxScanGap) continue;

    const along = ox * fwdX + oz * fwdZ;
    if (along <= 0.04) continue; // Behind or strictly alongside us

    const lat = Math.abs(ox * rightX + oz * rightZ);
    const otherFwdX = Math.sin(other.rotY);
    const otherFwdZ = Math.cos(other.rotY);
    const headingDot = fwdX * otherFwdX + fwdZ * otherFwdZ;
    const otherHalfLen = getVehicleHalfLength(other.kind);
    const stopGap = myHalfLen + otherHalfLen + 0.17 + speedExcess * 0.08;
    const otherSpeed = Number.isFinite(other.curSpeed) ? other.curSpeed : 0;

    if (headingDot > 0.35) {
      // Case A: Same-direction vehicle ahead in our lane corridor
      if (lat > sameLaneWidth) continue;
      if (along <= stopGap) {
        hasSameLaneBlockerAhead = true;
        if (along <= myHalfLen + otherHalfLen + 0.09) {
          hasImminentRearEnd = true;
        }
        targetSpeed = 0;
        blockedByVehicle = true;
      } else if (
        !selfInIntersection &&
        selfDistToIntersection !== null &&
        selfDistToIntersection <= 0.58 &&
        otherSpeed < 0.14 &&
        along <= selfDistToIntersection + 0.52 + otherHalfLen
      ) {
        // Don't block the box: wait outside intersection when exit lane is occupied
        hasSameLaneBlockerAhead = true;
        targetSpeed = 0;
        blockedByVehicle = true;
      } else if (along < stopGap + followZone) {
        const blend = (along - stopGap) / followZone;
        const followCap = otherSpeed * 0.9 + (baseSpeed - otherSpeed * 0.9) * blend;
        targetSpeed = Math.min(targetSpeed, Math.max(0.08, followCap));
      }
    } else if (headingDot >= -0.35) {
      // Case B: Crossing / merging vehicle at an intersection or T-junction
      const effectiveCrossBuffer =
        otherInIntersection && !selfInIntersection ? crossBuffer + 0.12 : crossBuffer;
      if (lat > crossLaneWidth || along > stopGap + effectiveCrossBuffer) continue;

      if (selfInIntersection && !otherInIntersection) {
        // Absolute priority to clear the intersection box
        continue;
      }
      if (!selfInIntersection && otherInIntersection) {
        // Always wait outside the box while a crossing vehicle clears it
        targetSpeed = 0;
        blockedByVehicle = true;
        continue;
      }
      if (selfReleaseTimer > 0 && iHavePriority) {
        continue;
      }

      // Same intersection state: strict acyclic priority (tier -> progress -> id),
      // plus courtesy yield only when stopped and the other car is already cruising freely
      const otherCruisingFreely =
        otherSpeed > 0.38 && (other.stuckTimer || 0) < 0.4 && selfSpeed < 0.08;
      if (!iHavePriority || otherCruisingFreely) {
        targetSpeed = 0;
        blockedByVehicle = true;
      }
    } else {
      // Case C: Oncoming / opposite-direction vehicle
      // Never lock on opposite lanes (residential lane spacing is 0.25, arterial is 0.38+)
      if (lat >= 0.145 || along > stopGap + 0.08) continue;
      // Rare exact head-on bottleneck inside tight U-turn/turn arc: strict priority tie-break
      if (selfReleaseTimer > 0 && iHavePriority) continue;
      if (!iHavePriority) {
        targetSpeed = 0;
        blockedByVehicle = true;
      }
    }
  }

  // 3) Real jam-leader drainage: only the local jam leader receives a release window
  // (never when blocked by the player, and never overriding imminent rear-end overlap)
  const isJamLeader =
    !blockedByPlayer &&
    !hasSameLaneBlockerAhead &&
    !hasHigherPriorityStuckPeer;

  const releaseActive =
    !blockedByPlayer &&
    !hasImminentRearEnd &&
    (selfReleaseTimer > 0 || (stuckTimer > STUCK_RELEASE_THRESHOLD && isJamLeader));

  if (releaseActive) {
    targetSpeed = Math.max(targetSpeed, baseSpeed * 0.58);
    blockedByVehicle = false;
  }

  return { targetSpeed, blockedByPlayer, blockedByVehicle, blockedBySignal, isJamLeader };
}

function sampleEdgePointSimple(edge, dist) {
  const pts = edge.pts;
  const cum = edge.cum;
  const d = Math.max(0, Math.min(edge.totalLen, dist));
  for (let i = 1; i < cum.length; i++) {
    if (cum[i] >= d) {
      const segLen = Math.max(1e-6, cum[i] - cum[i - 1]);
      const t = (d - cum[i - 1]) / segLen;
      return {
        x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
        z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t,
      };
    }
  }
  return { ...pts[pts.length - 1] };
}

/**
 * Spawn a calm, well-distributed fleet (default 28 vehicles) roaming continuously across the graph.
 * Prioritizes starting on Vía 207 -> Tier 2 (Bulevar, Av. 60, Av. 66) -> Tier 3 (Av. 68 east) -> residential!
 */
export function buildRoamingFleetPlan(graph, totalVehicles = DEFAULT_TOTAL_VEHICLES, seed = 40812) {
  const rng = createSeededRng(seed);
  const roster = ["sedan", "suv", "taxi", "moto", "hatchback", "pickup", "sedan", "moto", "taxi", "suv", "truck"];
  const fleet = [];
  const spawnCoords = [];
  const MIN_SPAWN_SEP = 1.05;

  const isSpawnClear = (edge, startDist) => {
    const p = sampleEdgePointSimple(edge, startDist);
    for (let i = 0; i < spawnCoords.length; i++) {
      if (Math.hypot(p.x - spawnCoords[i].x, p.z - spawnCoords[i].z) < MIN_SPAWN_SEP) return false;
    }
    return true;
  };

  const recordSpawn = (edge, startDist) => {
    spawnCoords.push(sampleEdgePointSimple(edge, startDist));
  };

  const edgesByTier = {
    1: graph.edges.filter((e) => e.tier === 1 && e.totalLen >= 1.2),
    2: graph.edges.filter((e) => e.tier === 2 && e.totalLen >= 1.2),
    3: graph.edges.filter((e) => e.tier === 3 && e.totalLen >= 1.0),
    4: graph.edges.filter((e) => e.tier === 4 && e.totalLen >= 1.0),
  };

  // Weighted initial spawn allocation summing to DEFAULT_TOTAL_VEHICLES (28)
  const allocations = [
    { tier: 1, share: 5 / 28 }, // ~5 on Vía 207 (busiest!)
    { tier: 2, share: 10 / 28 }, // ~10 across Bulevar C. 39, Av. 60, Av. 66
    { tier: 3, share: 3 / 28 }, // ~3 on Av. 68 east (Bulevar -> Ruta 207)
    { tier: 4, share: 10 / 28 }, // ~10 spread throughout ALL residential blocks
  ];

  const counts = allocations.map((a) => Math.max(1, Math.round(totalVehicles * a.share)));
  let diff = counts.reduce((s, c) => s + c, 0) - totalVehicles;
  let adjIdx = counts.length - 1;
  while (diff > 0) {
    if (counts[adjIdx] > 1) {
      counts[adjIdx]--;
      diff--;
    }
    adjIdx = (adjIdx + counts.length - 1) % counts.length;
  }
  while (diff < 0) {
    counts[1]++;
    diff++;
  }

  const usedEdges = new Set();
  let vIdx = 0;

  // 1) Guarantee 2 clean arterial buses (1 on Vía 207, 1 on Bulevar C. 39)
  const busSeeds = [
    edgesByTier[1],
    graph.edges.filter((e) => e.streetId === "bulevar_c39" && e.totalLen >= 1.2),
  ];
  let busesPlaced = 0;
  for (const pool of busSeeds) {
    if (fleet.length >= totalVehicles || pool.length === 0) break;
    const e = pool[Math.floor(rng() * pool.length)];
    const startDist = (0.25 + rng() * 0.5) * e.totalLen;
    usedEdges.add(e.id);
    recordSpawn(e, startDist);
    const busSpeed = 1.30 + rng() * 0.08; // Arterial bus cruise: 1.30–1.38 u/s
    fleet.push({
      edge: e,
      kind: "bus",
      routeName: LA_PERI_ROUTE_NAME,
      color: BUS_COLORS[busesPlaced % BUS_COLORS.length],
      localSpeed: busSpeed,
      speed: computeEdgeCruiseSpeed(busSpeed, e.tier, true),
      startDist,
      isBus: true,
    });
    busesPlaced++;
  }

  // 2) Fill remaining vehicles cleanly across tiers without piling on the same edge or node
  allocations.forEach((alloc, ai) => {
    const rawPool = edgesByTier[alloc.tier];
    if (!rawPool || rawPool.length === 0) return;
    let target = counts[ai];
    if (alloc.tier === 1) target = Math.max(0, target - 1);
    if (alloc.tier === 2) target = Math.max(0, target - 1);

    for (let k = 0; k < target && fleet.length < totalVehicles; k++) {
      let pool = rawPool.filter((e) => !usedEdges.has(e.id));
      if (pool.length === 0) pool = rawPool;

      let chosenEdge = pool[Math.floor(rng() * pool.length)];
      let chosenDist = (0.2 + rng() * 0.6) * chosenEdge.totalLen;
      for (let attempt = 0; attempt < 16; attempt++) {
        const candEdge = pool[Math.floor(rng() * pool.length)];
        const candDist = (0.2 + rng() * 0.6) * candEdge.totalLen;
        if (isSpawnClear(candEdge, candDist)) {
          chosenEdge = candEdge;
          chosenDist = candDist;
          break;
        }
      }

      usedEdges.add(chosenEdge.id);
      recordSpawn(chosenEdge, chosenDist);

      let kind = roster[vIdx % roster.length];
      vIdx++;
      if (kind === "truck" && !chosenEdge.allowTruck) kind = "pickup";

      let color = VEHICLE_COLORS[Math.floor(rng() * VEHICLE_COLORS.length)];
      // Local/secondary street cruise speeds (1.05–1.20 u/s); scales to 1.30–1.49 u/s on main avenues (tier 1–2)
      let localSpeed = 1.08 + rng() * 0.10;
      if (kind === "moto") {
        color = MOTO_BOX_COLORS[Math.floor(rng() * MOTO_BOX_COLORS.length)];
        localSpeed = 1.14 + rng() * 0.06;
      } else if (kind === "truck") {
        localSpeed = 1.05 + rng() * 0.05;
      }
      const speed = computeEdgeCruiseSpeed(localSpeed, chosenEdge.tier, false);

      fleet.push({
        edge: chosenEdge,
        kind,
        color,
        localSpeed,
        speed,
        startDist: chosenDist,
        isBus: false,
      });
    }
  });

  return fleet;
}
