import {
  getBoulevardCenterX,
  BOULEVARD_END_Z,
  BOULEVARD_MEDIAN_HALF_WIDTH,
  isInBoulevardMedian,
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
  AV11_SOUTH_POLYLINE,
  LOS_DORADOS_NORTH_POLYLINE,
  LOS_DORADOS_MID_POLYLINE,
  SE_PLAZA_LOOP_POLYLINE,
  CALLE_45A_NORTH_POLYLINE,
  CALLE_41_SOUTH_CONNECTOR,
  RUTA_207_HALF_WIDTH,
  isInTiribiWater,
  isInTiribiTributaryWater,
  isOnRuta207Bridge,
  isOnDiag66Bridge,
  isOnAv11TributaryBridge,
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
export const RUTA_207_PERI_BUS_MAX_Z = 16.45;
export const LA_PERI_ALLOWED_STREET_IDS = Object.freeze([
  "ruta_207",
  "bulevar_c39",
  "av60_east",
  "av68_east",
]);
export const LOS_DORADOS_STREET_IDS = Object.freeze([
  "av11_south",
  "los_dorados_north",
  "los_dorados_mid",
]);

export const BUS_STOP_APPROACH_DIST = 1.15;
export const BUS_STOP_TRIGGER_DIST = 0.14;
export const BUS_STOP_DWELL_S = 2.4;
export const BUS_STOP_COOLDOWN_S = 8.0;
export const BUS_STOP_MIN_SPACING = 4.5;
export const BUS_STOP_MIN_JUNCTION_CLEARANCE = 1.1;
export const BUS_STOP_CURB_PULL_OFFSET = 0.085;

// Audited active LA PERI stops: mid-block, well-spaced (>= 4.5u), and clear of intersections/turn zones (>= 1.1u).
// Covers the full outer peripheral ring (Parque El Bosque, Bulevar Sur, Los Saucitos, La Peri,
// Parque Okayama on Vía 207 without entering av66_okayama, Parque Bosque Tres on Av. 60, and Parque Arpoza on Bulevar Norte).
const OKAYAMA_R207_Z = 0.8;
const OKAYAMA_R207_SLOPE =
  getRuta207SectorCenterX(OKAYAMA_R207_Z + 0.5) - getRuta207SectorCenterX(OKAYAMA_R207_Z - 0.5);
const OKAYAMA_R207_NORM = Math.hypot(1, OKAYAMA_R207_SLOPE);
const OKAYAMA_R207_SETBACK = RUTA_207_HALF_WIDTH + 0.165; // strictly on east sidewalk facing Parque Okayama

const AV60_BOSQUE3_X = 11.3;
const AV60_BOSQUE3_SLOPE =
  getAv60EastCenterZ(AV60_BOSQUE3_X + 0.5) - getAv60EastCenterZ(AV60_BOSQUE3_X - 0.5);
const AV60_BOSQUE3_NORM = Math.hypot(1, AV60_BOSQUE3_SLOPE);
const AV60_BOSQUE3_SETBACK = 0.245 + 0.18; // strictly on south sidewalk facing Parque Bosque Tres

export const LA_PERI_BUS_STOPS = Object.freeze([
  Object.freeze({
    id: "blvd_park",
    streetId: "bulevar_c39",
    x: Number((getBoulevardCenterX(-1.6) - 0.78).toFixed(3)),
    z: -1.6,
    label: "Parque El Bosque",
  }),
  Object.freeze({
    id: "blvd_south",
    streetId: "bulevar_c39",
    x: Number((getBoulevardCenterX(4.8) + 0.78).toFixed(3)),
    z: 4.8,
    label: "Bulevar C. 39 Sur",
  }),
  Object.freeze({
    id: "saucitos_av68",
    streetId: "av68_east",
    x: 6.2,
    z: Number((getAv68CenterZ(6.2) + 0.52).toFixed(3)),
    label: "Parque Los Saucitos",
  }),
  Object.freeze({
    id: "peri_r207",
    streetId: "ruta_207",
    x: Number(
      (
        getRuta207SectorCenterX(15.95) -
        (RUTA_207_HALF_WIDTH + 0.265) * Math.hypot(1, 0.96)
      ).toFixed(3)
    ),
    z: 15.95,
    label: "Parada La Peri",
  }),
  Object.freeze({
    id: "okayama_r207",
    streetId: "ruta_207",
    x: Number(
      (getRuta207SectorCenterX(OKAYAMA_R207_Z) + (1 / OKAYAMA_R207_NORM) * OKAYAMA_R207_SETBACK).toFixed(3)
    ),
    z: Number(
      (OKAYAMA_R207_Z + (-OKAYAMA_R207_SLOPE / OKAYAMA_R207_NORM) * OKAYAMA_R207_SETBACK).toFixed(3)
    ),
    label: "Parque Okayama",
  }),
  Object.freeze({
    id: "av60_bosque3",
    streetId: "av60_east",
    x: Number(
      (AV60_BOSQUE3_X + (-AV60_BOSQUE3_SLOPE / AV60_BOSQUE3_NORM) * AV60_BOSQUE3_SETBACK).toFixed(3)
    ),
    z: Number(
      (getAv60EastCenterZ(AV60_BOSQUE3_X) + (1 / AV60_BOSQUE3_NORM) * AV60_BOSQUE3_SETBACK).toFixed(3)
    ),
    label: "Parque Bosque Tres",
  }),
  Object.freeze({
    id: "blvd_north_arpoza",
    streetId: "bulevar_c39",
    x: Number((getBoulevardCenterX(-13.8) - 0.78).toFixed(3)),
    z: -13.8,
    label: "Parque Arpoza",
  }),
]);

/**
 * Filter candidate bus stops enforcing minimum inter-stop spacing and intersection clearance
 * so LA PERI never stops inside turn zones or clusters stops too closely.
 */
export function filterValidBusStops(
  stops = LA_PERI_BUS_STOPS,
  graph = null,
  {
    minSpacing = BUS_STOP_MIN_SPACING,
    minJunctionClearance = BUS_STOP_MIN_JUNCTION_CLEARANCE,
  } = {}
) {
  if (!Array.isArray(stops)) return [];
  const junctions = [];
  if (graph && Array.isArray(graph.nodes) && Array.isArray(graph.edges)) {
    for (const n of graph.nodes) {
      const sts = new Set();
      for (const eid of n.inEdges) {
        const e = graph.edges[eid];
        if (e) sts.add(e.streetId);
      }
      for (const eid of n.outEdges) {
        const e = graph.edges[eid];
        if (e) sts.add(e.streetId);
      }
      if (sts.size >= 2) junctions.push(n);
    }
  }

  const accepted = [];
  for (const stop of stops) {
    if (!stop || !Number.isFinite(stop.x) || !Number.isFinite(stop.z)) continue;
    const tooCloseToStop = accepted.some(
      (other) => Math.hypot(stop.x - other.x, stop.z - other.z) < minSpacing
    );
    if (tooCloseToStop) continue;
    const tooCloseToJunction = junctions.some(
      (jn) => Math.hypot(stop.x - jn.x, stop.z - jn.z) < minJunctionClearance
    );
    if (tooCloseToJunction) continue;
    accepted.push(stop);
  }
  return accepted;
}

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
      centerPts: sampleZLine(-9.58, 18.62, getRuta207SectorCenterX, 0.55),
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
      allowBus: true,
      allowTruck: true,
      centerPts: sampleXLine(1.48, 17.92, getAv60EastCenterZ, 0.55),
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
      allowBus: true,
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
        ...polyToObjects(
          [
            [3.84, -4.50],
            [2.75, getAv66EastCenterZ(2.75)],
            [1.14, 8.68],
            [0.86, getAv68CenterZ(0.86)],
          ],
          10
        ).slice(1),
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
      centerPts: sampleXLine(1.52, 16.65, getAv58ANeCenterZ, 0.55),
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
    // South Sector & Barrio Los Dorados (tier 4, cars & motos only — NO buses, NO trucks, NO Calle Damas)
    {
      id: "av11_south",
      tier: 4,
      weight: 0.75,
      offset: LANE_OFFSET_RESIDENTIAL,
      allowBus: false,
      allowTruck: false,
      centerPts: polyToObjects(AV11_SOUTH_POLYLINE, 5),
    },
    {
      id: "los_dorados_north",
      tier: 4,
      weight: 0.7,
      offset: LANE_OFFSET_RESIDENTIAL,
      allowBus: false,
      allowTruck: false,
      centerPts: polyToObjects(LOS_DORADOS_NORTH_POLYLINE, 5),
    },
    {
      id: "los_dorados_mid",
      tier: 4,
      weight: 0.65,
      offset: LANE_OFFSET_RESIDENTIAL,
      allowBus: false,
      allowTruck: false,
      centerPts: polyToObjects(LOS_DORADOS_MID_POLYLINE, 5),
    },
    {
      id: "se_plaza_loop",
      tier: 4,
      weight: 0.7,
      offset: LANE_OFFSET_RESIDENTIAL,
      allowBus: false,
      allowTruck: false,
      centerPts: polyToObjects(SE_PLAZA_LOOP_POLYLINE, 4),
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

  // Clip each street cleanly inside the circular barrio rim & outside waterways (preserving real bridges!)
  // Allow ruta_207, av60_east, and av58a_ne to reach their exact NE junctions flush with rimRoadCutoff.
  for (const st of rawCatalog) {
    const streetMaxR =
      st.id === "ruta_207" || st.id === "av60_east" || st.id === "av58a_ne"
        ? Math.max(maxR, 19.87)
        : maxR;
    let best = [];
    let cur = [];
    for (const p of st.centerPts) {
      const onBridge =
        isOnRuta207Bridge(p.x, p.z, 0.08) ||
        isOnDiag66Bridge(p.x, p.z, 0.08) ||
        isOnAv11TributaryBridge(p.x, p.z, 0.08);
      const inWater =
        !onBridge &&
        (isInTiribiWater(p.x, p.z, 0.04) || isInTiribiTributaryWater(p.x, p.z, 0.04));
      const ok = Math.hypot(p.x - mapCenter.x, p.z - mapCenter.z) <= streetMaxR && !inWater;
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

  // Pin a clean turnaround split on ruta_207 right after Parada La Peri (z = RUTA_207_PERI_BUS_MAX_Z)
  // so buses serve Peri San Antonio without continuing south toward Av. 11 / Los Dorados.
  for (let i = 0; i < streets.length; i++) {
    const st = streets[i];
    if (st.id !== "ruta_207") continue;
    for (let a = 0; a < st.centerPts.length - 1; a++) {
      const z0 = st.centerPts[a].z;
      const z1 = st.centerPts[a + 1].z;
      if ((z0 <= RUTA_207_PERI_BUS_MAX_Z && z1 >= RUTA_207_PERI_BUS_MAX_Z) ||
          (z1 <= RUTA_207_PERI_BUS_MAX_Z && z0 >= RUTA_207_PERI_BUS_MAX_Z)) {
        const t = Math.abs(z1 - z0) > 1e-6 ? (RUTA_207_PERI_BUS_MAX_Z - z0) / (z1 - z0) : 0;
        const f = (st.cum[a] + t * (st.cum[a + 1] - st.cum[a])) / st.totalLen;
        if (f > 0.02 && f < 0.98) splits[i].push(f);
        break;
      }
    }
  }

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
    // If a point falls off-asphalt, attempt a small lateral recenter onto the true road centerline;
    // if an edge still cuts across a non-asphalt building gap, reject it so cars never vanish through houses!
    const minDepth = street.allowBus ? 0.112 : (street.allowTruck ? 0.094 : 0.076);
    const lanePts = [];
    let offAsphaltCount = 0;
    for (let idx = 0; idx < rawLanePts.length; idx++) {
      const lp = rawLanePts[idx];
      const cp = rawCenterPts[idx] || lp;
      let clamped = clampPointInsideAsphalt(lp.x, lp.z, cp.x, cp.z, sampleCurbSignedDist, minDepth);
      if (!clamped.onAsphalt && typeof sampleCurbSignedDist === "function") {
        // Compute local right normal to search nearby asphalt centerline
        const pPrev = rawCenterPts[Math.max(0, idx - 1)];
        const pNext = rawCenterPts[Math.min(rawCenterPts.length - 1, idx + 1)];
        const tdx = pNext.x - pPrev.x;
        const tdz = pNext.z - pPrev.z;
        const tLen = Math.max(1e-6, Math.hypot(tdx, tdz));
        const nx = -tdz / tLen;
        const nz = tdx / tLen;
        for (const shift of [0.16, -0.16, 0.32, -0.32, 0.48, -0.48]) {
          const candCenterX = cp.x + nx * shift;
          const candCenterZ = cp.z + nz * shift;
          const dc = sampleCurbSignedDist(candCenterX, candCenterZ);
          if (Number.isFinite(dc) && dc < -0.02) {
            const shiftedLaneX = candCenterX + nx * street.offset;
            const shiftedLaneZ = candCenterZ + nz * street.offset;
            const retry = clampPointInsideAsphalt(
              shiftedLaneX,
              shiftedLaneZ,
              candCenterX,
              candCenterZ,
              sampleCurbSignedDist,
              minDepth
            );
            if (retry.onAsphalt) {
              clamped = retry;
              break;
            }
          }
        }
      }
      if (clamped.onAsphalt) {
        if (lanePts.length > 0 && typeof sampleCurbSignedDist === "function") {
          const prevPt = lanePts[lanePts.length - 1];
          const segDist = Math.hypot(clamped.x - prevPt.x, clamped.z - prevPt.z);
          if (segDist > 1.15) {
            const midD = sampleCurbSignedDist((prevPt.x + clamped.x) * 0.5, (prevPt.z + clamped.z) * 0.5);
            if (Number.isFinite(midD) && midD >= 0) {
              // Reject phantom chord bridging across a building/sidewalk block
              return;
            }
          }
        }
        lanePts.push({ x: clamped.x, z: clamped.z });
      } else {
        offAsphaltCount++;
      }
    }
    if (lanePts.length < 2) return;
    if (typeof sampleCurbSignedDist === "function" && offAsphaltCount > Math.max(2, rawLanePts.length * 0.30)) {
      return;
    }

    const { cum, totalLen } = computeLaneArcLengths(lanePts);
    if (totalLen < 0.35) return;

    const p0 = lanePts[0];
    const p1 = lanePts[1];
    const pe0 = lanePts[lanePts.length - 2];
    const pe1 = lanePts[lanePts.length - 1];
    const sLen = Math.max(1e-6, Math.hypot(p1.x - p0.x, p1.z - p0.z));
    const eLen = Math.max(1e-6, Math.hypot(pe1.x - pe0.x, pe1.z - pe0.z));

    const midCenterPt = rawCenterPts[Math.floor(rawCenterPts.length * 0.5)] || rawCenterPts[0];
    // Restrict Ruta 207 bus access strictly to Av. 60 <-> Peri San Antonio (never north of Av. 60 or south into Los Dorados)
    // and keep heavy trucks out of the narrow south residential junction (Av. 11 / SE Plaza Loop) so they never jam in U-turns.
    const edgeAllowBus =
      Boolean(street.allowBus) &&
      !(
        street.id === "ruta_207" &&
        midCenterPt &&
        (midCenterPt.z > RUTA_207_PERI_BUS_MAX_Z + 0.05 || midCenterPt.z < -7.65)
      );
    const edgeAllowTruck =
      Boolean(street.allowTruck) &&
      !(street.id === "ruta_207" && midCenterPt && midCenterPt.z > RUTA_207_PERI_BUS_MAX_Z + 0.05);

    const edge = {
      id: edges.length,
      streetId: street.id,
      direction: dirLabel,
      tier: street.tier,
      weight: street.weight,
      allowBus: edgeAllowBus,
      allowTruck: edgeAllowTruck,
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
export const BOULEVARD_GREEN_WAVE_SPEED = 1.36;
export const STOP_SIGN_PAUSE_S = 0.65;
export const SIGNAL_STOP_LINE_DIST = 0.86;
export const SIGNAL_SLOW_DIST = 1.55;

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
  const addLight = (candidate, label, customPhaseOffset = null) => {
    if (!candidate || usedLightNodeIds.has(candidate.node.id)) return null;
    usedLightNodeIds.add(candidate.node.id);
    const tl = {
      id: `tl_${trafficLights.length}`,
      nodeId: candidate.node.id,
      x: candidate.node.x,
      z: candidate.node.z,
      phaseOffset:
        Number.isFinite(customPhaseOffset)
          ? customPhaseOffset
          : trafficLights.length * 3.3,
      label,
      streets: Array.from(candidate.streetIds),
    };
    trafficLights.push(tl);
    return tl;
  };

  // 1. bulevar_c39 x av60_east / av60_west (anchor phase = 0)
  const tlAv60 = addLight(
    pickBestNode((s) => s.has("bulevar_c39") && (s.has("av60_east") || s.has("av60_west"))),
    "Bulevar C.39 × Av. 60",
    0
  );
  // 2. bulevar_c39 x av66_east (Green Wave synchronized to travel time from Av. 60 at BOULEVARD_GREEN_WAVE_SPEED)
  const candAv66 = pickBestNode((s) => s.has("bulevar_c39") && s.has("av66_east"));
  let av66Offset = 15.0;
  if (tlAv60 && candAv66) {
    const distBlvd = Math.hypot(candAv66.node.x - tlAv60.x, candAv66.node.z - tlAv60.z);
    const travelS = distBlvd / BOULEVARD_GREEN_WAVE_SPEED;
    // Offset so a platoon leaving Av. 60 at NS green start (t=0) hits Av. 66 ~1.0s into its NS green window
    av66Offset = Number(
      (((TRAFFIC_LIGHT_FULL_CYCLE_S - travelS + 1.0) % TRAFFIC_LIGHT_FULL_CYCLE_S) + TRAFFIC_LIGHT_FULL_CYCLE_S)
        .toFixed(2)
    ) % TRAFFIC_LIGHT_FULL_CYCLE_S;
  }
  addLight(candAv66, "Bulevar C.39 × Av. 66", av66Offset);
  // 3. ruta_207 x av66_east (or ruta_207 x av60_east if it has better graph connectivity)
  const r207Av66 = pickBestNode((s) => s.has("ruta_207") && s.has("av66_east"));
  const r207Av60 = pickBestNode((s) => s.has("ruta_207") && s.has("av60_east"));
  const thirdCandidate =
    r207Av60 && (!r207Av66 || r207Av60.degree > r207Av66.degree)
      ? { meta: r207Av60, label: "Ruta 207 × Av. 60" }
      : { meta: r207Av66, label: "Ruta 207 × Av. 66" };
  addLight(thirdCandidate.meta, thirdCandidate.label, 7.5);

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
  pickup: -0.64,    // ~130° max turn (clean south Vía 207 <-> SE Plaza turn)
  suv: -0.64,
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

  // Compute exact ray-ray intersection: p0 + s0*dir0 = p2 - s1*dir1  <=>  s0*dir0 + s1*dir1 = p2 - p0
  const solveCornerRay = (candX, candZ) => {
    if (!fromEndDir) return null;
    const det = fromEndDir.x * dir.z - fromEndDir.z * dir.x;
    if (Math.abs(det) < 0.08) return null;
    const ddx = candX - p0.x;
    const ddz = candZ - p0.z;
    const s0 = (ddx * dir.z - ddz * dir.x) / det;
    const s1 = (fromEndDir.x * ddz - fromEndDir.z * ddx) / det;
    return { s0, s1 };
  };

  const turnDot = fromEndDir ? fromEndDir.x * dir.x + fromEndDir.z * dir.z : 1;
  const isCornerTurn = Boolean(fromEndDir) && turnDot < 0.85 && turnDot > -0.65;
  const ray0 = isCornerTurn ? solveCornerRay(fallbackPt.x, fallbackPt.z) : null;
  const corner0Ok =
    !isCornerTurn ||
    !ray0 ||
    (ray0.s0 >= 0.02 && ray0.s1 >= 0.02 && Math.max(ray0.s0, ray0.s1) <= Math.min(ray0.s0, ray0.s1) * 4.5);

  // Already ahead along the target lane (and forms a clean convex corner if turning)
  if (dotTo0 >= -0.01 && dotFrom0 >= -0.04 && corner0Ok) {
    return { pt: fallbackPt, startDist: 0 };
  }

  // Scale required forward advance along `toEdge` when turning across a wide offset
  // so the turn chord stays aligned with the destination lane instead of dipping backward
  const perpTo0 = Math.abs(dx0 * -dir.z + dz0 * dir.x);
  const adaptiveMinAdvance = Math.max(minAdvance, Math.min(0.42, perpTo0 * 1.1));

  // Compute cumulative lengths on the fly if caller passed a mock edge without `cum`
  let cumDist = 0;
  let firstToForward = null;
  let firstConvexCorner = null;
  let firstOvershootCorner = null;
  const maxScan = Math.min(2.2, (toEdge.totalLen || 1.8) * 0.72);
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
      if (isCornerTurn) {
        const ray = solveCornerRay(candX, candZ);
        if (ray && ray.s0 >= 0.06 && ray.s1 >= 0.06) {
          if (!firstConvexCorner) {
            firstConvexCorner = { pt: { x: candX, z: candZ }, startDist: dCand };
          }
          if (ray.s1 >= Math.min(ray.s0 * 0.72, 0.20) && Math.max(ray.s0, ray.s1) <= Math.min(ray.s0, ray.s1) * 1.65) {
            return { pt: { x: candX, z: candZ }, startDist: dCand };
          }
        } else if (ray && ray.s0 < 0.06 && dTo >= 0.78 && !firstOvershootCorner) {
          firstOvershootCorner = { pt: { x: candX, z: candZ }, startDist: dCand };
        }
      }
      if (dTo >= adaptiveMinAdvance) {
        if (!firstToForward) {
          firstToForward = { pt: { x: candX, z: candZ }, startDist: dCand };
        }
        if (dFrom >= (isCornerTurn ? 0.06 : -0.02)) {
          if (!isCornerTurn) {
            return { pt: { x: candX, z: candZ }, startDist: dCand };
          }
          if (!firstConvexCorner && dTo >= 0.22) {
            firstConvexCorner = { pt: { x: candX, z: candZ }, startDist: dCand };
          }
        }
      }
    }
    cumDist += segLen;
    if (cumDist > maxScan) break;
  }

  return firstConvexCorner || firstOvershootCorner || firstToForward || { pt: fallbackPt, startDist: 0 };
}

/**
 * Sample a point and unit tangent at distance `dist` along an edge's polyline.
 */
function sampleEdgeAtDist(edge, dist) {
  const pts = edge.pts;
  if (!pts || pts.length < 2) {
    return {
      pt: pts && pts[0] ? { x: pts[0].x, z: pts[0].z } : { x: 0, z: 0 },
      dir: edge.endDir || edge.startDir || { x: 0, z: 1 },
    };
  }
  const cum = edge.cum || computeLaneArcLengths(pts).cum;
  const totalLen = edge.totalLen ?? cum[cum.length - 1];
  const d = Math.max(0, Math.min(totalLen, dist));
  let seg = 0;
  for (let i = 1; i < cum.length; i++) {
    if (cum[i] >= d) {
      seg = i - 1;
      break;
    }
  }
  const segLen = Math.max(1e-6, cum[seg + 1] - cum[seg]);
  const t = (d - cum[seg]) / segLen;
  const a = pts[seg];
  const b = pts[seg + 1];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  const dir = len > 1e-6
    ? { x: dx / len, z: dz / len }
    : (edge.endDir || edge.startDir || { x: 0, z: 1 });
  return {
    pt: { x: a.x + dx * t, z: a.z + dz * t },
    dir,
  };
}

/**
 * Resample a dense polyline into `steps` uniform arc-length subdivisions (`steps + 1` points),
 * preserving exact start and end points.
 */
function resamplePolylineUniform(densePts, steps) {
  if (!densePts || densePts.length < 2) return densePts || [];
  const { cum, totalLen } = computeLaneArcLengths(densePts);
  if (totalLen < 1e-6) {
    const out = [];
    for (let i = 0; i <= steps; i++) {
      out.push({ x: densePts[0].x, z: densePts[0].z });
    }
    return out;
  }
  const out = [{ x: densePts[0].x, z: densePts[0].z }];
  let cursor = 1;
  for (let k = 1; k < steps; k++) {
    const target = (totalLen * k) / steps;
    while (cursor < densePts.length - 1 && cum[cursor] < target) cursor++;
    const cPrev = cum[cursor - 1];
    const cCur = cum[cursor];
    const frac = cCur > cPrev + 1e-6 ? Math.max(0, Math.min(1, (target - cPrev) / (cCur - cPrev))) : 1;
    out.push({
      x: densePts[cursor - 1].x + (densePts[cursor].x - densePts[cursor - 1].x) * frac,
      z: densePts[cursor - 1].z + (densePts[cursor].z - densePts[cursor - 1].z) * frac,
    });
  }
  const last = densePts[densePts.length - 1];
  out.push({ x: last.x, z: last.z });
  return out;
}

/**
 * Compute median clearance padding for a turn based on the vehicle's half-width
 * (always >= halfW + 0.04 so neither the chassis nor rear overhang clips the island).
 */
function getTurnMedianPad(fromEdge, toEdge, options = null) {
  let halfW;
  if (options?.kind) {
    halfW = getVehicleHalfWidth(options.kind);
  } else if (fromEdge?.allowBus || toEdge?.allowBus) {
    halfW = getVehicleHalfWidth("bus");
  } else if (fromEdge?.allowTruck || toEdge?.allowTruck) {
    halfW = getVehicleHalfWidth("truck");
  } else {
    halfW = getVehicleHalfWidth("sedan");
  }
  return halfW + 0.045;
}

/**
 * Returns true iff every point and segment midpoint of `pts` stays outside
 * `isInBoulevardMedian(x, z, medianPad)`.
 */
function isArcClearOfBoulevardMedian(pts, medianPad) {
  if (!pts || pts.length === 0) return true;
  for (let i = 0; i < pts.length; i++) {
    if (isInBoulevardMedian(pts[i].x, pts[i].z, medianPad)) return false;
    if (i > 0) {
      const mx = (pts[i - 1].x + pts[i].x) * 0.5;
      const mz = (pts[i - 1].z + pts[i].z) * 0.5;
      if (isInBoulevardMedian(mx, mz, medianPad)) return false;
    }
  }
  return true;
}

/**
 * Push a point outside `isInBoulevardMedian(x, z, medianPad)` while keeping it inside asphalt.
 * Prefers sliding into the intersection clearing along Z toward `anchorZ` before pushing laterally
 * onto the carriageway.
 */
function pushPointOutsideBoulevardMedian(
  px,
  pz,
  anchorX,
  anchorZ,
  medianPad,
  sampleCurbSignedDist = null,
  minDepth = 0.078
) {
  if (!isInBoulevardMedian(px, pz, medianPad)) return { x: px, z: pz };
  const targetDepth = -Math.abs(minDepth);
  const fitsAsphalt = (cx, cz) => {
    if (typeof sampleCurbSignedDist !== "function") return true;
    const d = sampleCurbSignedDist(cx, cz);
    return !Number.isFinite(d) || d <= targetDepth;
  };

  // 1) Slide along Z toward the intersection clearing center (anchorZ)
  if (Number.isFinite(anchorZ)) {
    const dz = anchorZ - pz;
    const dirZ = Math.abs(dz) > 1e-4 ? Math.sign(dz) : 1;
    for (let s = 1; s <= 12; s++) {
      const cz = pz + dirZ * (0.06 * s);
      if (!isInBoulevardMedian(px, cz, medianPad) && fitsAsphalt(px, cz)) {
        return { x: px, z: cz };
      }
      const czOpp = pz - dirZ * (0.06 * s);
      if (!isInBoulevardMedian(px, czOpp, medianPad) && fitsAsphalt(px, czOpp)) {
        return { x: px, z: czOpp };
      }
    }
  }

  // 2) Push laterally outside the boulevard median onto the nearest open carriageway
  const bx = getBoulevardCenterX(pz);
  const sign = px >= bx ? 1 : -1;
  const latOffset = BOULEVARD_MEDIAN_HALF_WIDTH + medianPad + 0.025;
  const candX = bx + sign * latOffset;
  if (!isInBoulevardMedian(candX, pz, medianPad) && fitsAsphalt(candX, pz)) {
    return { x: candX, z: pz };
  }
  const oppX = bx - sign * latOffset;
  if (!isInBoulevardMedian(oppX, pz, medianPad) && fitsAsphalt(oppX, pz)) {
    return { x: oppX, z: pz };
  }
  return { x: candX, z: pz };
}

/**
 * Gently smooth clamped interior points without leaving asphalt or entering the boulevard median
 * so hard clamps never cause kinks.
 */
function smoothClampedArc(pts, sampleCurbSignedDist, minDepth, passes = 2, medianPad = 0) {
  if (!pts || pts.length < 4) return pts;
  const target = -Math.abs(minDepth);
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    const next = [cur[0]];
    for (let i = 1; i < cur.length - 1; i++) {
      const sx = cur[i - 1].x * 0.22 + cur[i].x * 0.56 + cur[i + 1].x * 0.22;
      const sz = cur[i - 1].z * 0.22 + cur[i].z * 0.56 + cur[i + 1].z * 0.22;
      if (medianPad > 0 && isInBoulevardMedian(sx, sz, medianPad)) {
        next.push(cur[i]);
        continue;
      }
      if (typeof sampleCurbSignedDist === "function") {
        const d = sampleCurbSignedDist(sx, sz);
        next.push(Number.isFinite(d) && d <= target ? { x: sx, z: sz } : cur[i]);
      } else {
        next.push({ x: sx, z: sz });
      }
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur;
}

/**
 * Compute how far before the end of `fromEdge` a corner turn arc should begin so that
 * right-hand turns (whose offset lane endpoint overshoots the inner corner apex) and tight
 * junctions start slightly before the corner and form a strictly convex C¹ cubic arc.
 * On Bulevar C. 39 left turns, returns 0 so vehicles enter the open intersection clearing
 * past the median tip before starting to curve.
 */
export function computeTurnEntryTrim(fromEdge, toEdge) {
  if (!fromEdge || !toEdge || !fromEdge.pts || !toEdge.pts || fromEdge.pts.length < 2) return 0;
  const fromLen = fromEdge.totalLen ?? 0;
  if (fromLen < 0.6) return 0;
  const tOut = fromEdge.endDir;
  const tIn = toEdge.startDir;
  if (!tOut || !tIn) return 0;
  const dot = Math.max(-1, Math.min(1, tOut.x * tIn.x + tOut.z * tIn.z));
  const isUturn =
    (fromEdge.streetId === toEdge.streetId && fromEdge.from === toEdge.to) ||
    (fromEdge.streetId === toEdge.streetId && dot <= -0.82);
  if (isUturn) {
    if (fromEdge.streetId === "bulevar_c39") {
      // Check if an open median-free clearing exists just before the terminal node (e.g. Av. 56 gap)
      const medianPad = getTurnMedianPad(fromEdge, toEdge);
      const maxTrim = Math.min(0.95, fromLen * 0.45);
      const testFwdR = fromEdge.allowBus || toEdge.allowBus ? 0.40 : 0.24;
      for (let trim = 0.08; trim <= maxTrim + 1e-4; trim += 0.08) {
        const startSample = sampleEdgeAtDist(fromEdge, fromLen - trim);
        const endSample = sampleEdgeAtDist(toEdge, Math.min(trim, (toEdge.totalLen ?? fromLen) * 0.45));
        const mx = (startSample.pt.x + endSample.pt.x) * 0.5;
        const mz = (startSample.pt.z + endSample.pt.z) * 0.5;
        const fxRaw = startSample.dir.x - endSample.dir.x;
        const fzRaw = startSample.dir.z - endSample.dir.z;
        const fLen = Math.hypot(fxRaw, fzRaw);
        const fx = fLen > 1e-5 ? fxRaw / fLen : startSample.dir.x;
        const fz = fLen > 1e-5 ? fzRaw / fLen : startSample.dir.z;
        const dx = endSample.pt.x - startSample.pt.x;
        const dz = endSample.pt.z - startSample.pt.z;
        const longShift = dx * fx + dz * fz;
        const perpX = dx - longShift * fx;
        const perpZ = dz - longShift * fz;
        const laneSep = Math.hypot(perpX, perpZ);
        const lx = laneSep > 0.03 ? perpX / laneSep : -fz;
        const lz = laneSep > 0.03 ? perpZ / laneSep : fx;
        let clear = true;
        for (let k = 1; k <= 7; k++) {
          const frac = k / 8;
          const th = frac * Math.PI;
          const cx = mx - lx * (laneSep * 0.5) * Math.cos(th) + fx * (testFwdR * Math.sin(th) + longShift * (frac - 0.5));
          const cz = mz - lz * (laneSep * 0.5) * Math.cos(th) + fz * (testFwdR * Math.sin(th) + longShift * (frac - 0.5));
          if (isInBoulevardMedian(cx, cz, medianPad)) {
            clear = false;
            break;
          }
        }
        if (clear) return trim;
      }
      return 0;
    }
    return Math.min(0.08, fromLen * 0.12);
  }
  if (fromEdge.streetId === toEdge.streetId && dot > 0.7) return 0;

  const det = tOut.x * tIn.z - tOut.z * tIn.x;
  if (Math.abs(det) < 0.08) return 0;

  // On Bulevar C. 39 left turns, only allow minimal trim if it stays completely clear of the median tip
  if (fromEdge.streetId === "bulevar_c39" && det < 0) {
    const p0Check = fromEdge.pts[fromEdge.pts.length - 1];
    const p1Check = toEdge.pts[0];
    const s0Check = ((p1Check.x - p0Check.x) * tIn.z - (p1Check.z - p0Check.z) * tIn.x) / det;
    const isBusLeft = Boolean(fromEdge.allowBus || toEdge.allowBus);
    const desiredR = isBusLeft ? 0.24 : 0.16;
    if (s0Check < desiredR) {
      const medianPad = getTurnMedianPad(fromEdge, toEdge);
      const wantTrim = Math.min(desiredR - s0Check, fromLen * 0.25, 0.18);
      const cand = sampleEdgeAtDist(fromEdge, fromLen - wantTrim);
      if (!isInBoulevardMedian(getBoulevardCenterX(cand.pt.z), cand.pt.z, medianPad)) {
        return wantTrim;
      }
    }
    return 0;
  }

  const p0 = fromEdge.pts[fromEdge.pts.length - 1];
  const p1 = toEdge.pts[0];
  const s0 = ((p1.x - p0.x) * tIn.z - (p1.z - p0.z) * tIn.x) / det;
  const isBusTurn = Boolean(fromEdge.allowBus || toEdge.allowBus);
  const desiredCornerR = isBusTurn ? 0.26 : 0.18;
  let maxTrim = isBusTurn ? 0.64 : 0.42;
  if (toEdge.streetId === "bulevar_c39" && det < 0) {
    maxTrim = Math.min(maxTrim, 0.10);
  }
  const maxFrac = s0 < 0 ? 0.68 : 0.45;
  if (s0 < desiredCornerR) {
    return Math.max(0, Math.min(desiredCornerR - s0, fromLen * maxFrac, maxTrim));
  }
  return 0;
}

/**
 * Build a smooth C¹ cubic Bézier turn arc (or clean semicircular 180° U-turn arc)
 * connecting `fromEdge` to `toEdge`.
 * Uses exact exit/entry tangents (c1 = p0 + tOut * h1, c2 = p1 - tIn * h2),
 * uniform arc-length resampling (default 14 subdivisions -> 15 points), and strict
 * boulevard median + asphalt curb clearance so vehicles never cut over the central island.
 */
export function buildTurnTransitionPoints(
  fromEdge,
  toEdge,
  node,
  steps = 14,
  sampleCurbSignedDist = null,
  options = null
) {
  const safeSteps = Math.max(2, Math.round(steps || 14));
  const requestedTrim = Number.isFinite(options?.sourceTrimDist)
    ? Math.max(0, options.sourceTrimDist)
    : computeTurnEntryTrim(fromEdge, toEdge);
  let sourceTrimDist = 0;
  let p0 = fromEdge.pts[fromEdge.pts.length - 1];
  let tOut = fromEdge.endDir;

  if (requestedTrim > 1e-4 && fromEdge.pts && fromEdge.pts.length >= 2) {
    const fromLen = fromEdge.totalLen ?? computeLaneArcLengths(fromEdge.pts).totalLen;
    sourceTrimDist = Math.min(requestedTrim, fromLen * 0.68);
    if (sourceTrimDist > 1e-4) {
      const sampled = sampleEdgeAtDist(fromEdge, fromLen - sourceTrimDist);
      p0 = sampled.pt;
      tOut = sampled.dir;
    }
  }

  let rawP1 = toEdge.pts[0];
  let tIn = toEdge.startDir;
  const turnDot = Math.max(-1, Math.min(1, tOut.x * tIn.x + tOut.z * tIn.z));
  const isUturn =
    (fromEdge.streetId === toEdge.streetId && fromEdge.from === toEdge.to) ||
    (fromEdge.streetId === toEdge.streetId && turnDot <= -0.82);
  const isBusTurn = Boolean(options?.kind === "bus" || fromEdge.allowBus || toEdge.allowBus);
  const isBoulevardTurn = fromEdge.streetId === "bulevar_c39" || toEdge.streetId === "bulevar_c39";
  const medianPad = getTurnMedianPad(fromEdge, toEdge, options);
  const minDepth =
    isBusTurn
      ? 0.114
      : (fromEdge.allowTruck || toEdge.allowTruck ? 0.096 : 0.078);

  if (isUturn) {
    // Clean semicircular 180° turnaround arc completely over open asphalt (outside boulevard median & curbs)
    let uTargetStartDist = 0;
    if (isBoulevardTurn && sourceTrimDist > 0.10 && toEdge.pts && toEdge.pts.length >= 2) {
      const toLen = toEdge.totalLen ?? computeLaneArcLengths(toEdge.pts).totalLen;
      uTargetStartDist = Math.min(sourceTrimDist, toLen * 0.45);
      const endSample = sampleEdgeAtDist(toEdge, uTargetStartDist);
      rawP1 = endSample.pt;
      tIn = endSample.dir;
    }

    const fxRaw = tOut.x - tIn.x;
    const fzRaw = tOut.z - tIn.z;
    const fLen = Math.hypot(fxRaw, fzRaw);
    const fwdX = fLen > 1e-5 ? fxRaw / fLen : tOut.x;
    const fwdZ = fLen > 1e-5 ? fzRaw / fLen : tOut.z;

    const dx = rawP1.x - p0.x;
    const dz = rawP1.z - p0.z;
    const longShift = dx * fwdX + dz * fwdZ;
    const perpX = dx - longShift * fwdX;
    const perpZ = dz - longShift * fwdZ;
    const laneSep = Math.hypot(perpX, perpZ);
    const latX = laneSep > 0.03 ? perpX / laneSep : -fwdZ;
    const latZ = laneSep > 0.03 ? perpZ / laneSep : fwdX;
    const latHalf = Math.max(0.10, laneSep * 0.5);

    const midX = (p0.x + rawP1.x) * 0.5;
    const midZ = (p0.z + rawP1.z) * 0.5;

    // Generous semicircular forward radius realistic for bus length without sharp apex elongation
    const maxAspectFwdR = Math.max(0.28, latHalf * 1.5);
    const baseFwdR = Math.min(maxAspectFwdR, Math.max(latHalf, isBusTurn ? 0.44 : 0.24));
    const targetDepth = -Math.abs(minDepth);

    const evaluateSemicircleCandidate = (shiftAlong, candR) => {
      const sMidX = midX + fwdX * shiftAlong;
      const sMidZ = midZ + fwdZ * shiftAlong;
      for (let k = 1; k <= 9; k++) {
        const frac = k / 10;
        const th = frac * Math.PI;
        const tx =
          sMidX -
          latX * (laneSep > 0.03 ? laneSep * 0.5 : 0) * Math.cos(th) +
          fwdX * (candR * Math.sin(th) + longShift * (frac - 0.5));
        const tz =
          sMidZ -
          latZ * (laneSep > 0.03 ? laneSep * 0.5 : 0) * Math.cos(th) +
          fwdZ * (candR * Math.sin(th) + longShift * (frac - 0.5));
        if (isBoulevardTurn && isInBoulevardMedian(tx, tz, medianPad)) {
          return false;
        }
        if (typeof sampleCurbSignedDist === "function") {
          const d = sampleCurbSignedDist(tx, tz);
          if (Number.isFinite(d) && d > targetDepth) {
            return false;
          }
        }
      }
      return true;
    };

    let chosenShift = 0;
    let fwdRadius = baseFwdR;
    let foundClean = false;

    for (const scale of [1.0, 0.88, 0.76, 0.64, 0.52]) {
      const candR = Math.max(0.14, baseFwdR * scale);
      if (evaluateSemicircleCandidate(0, candR)) {
        fwdRadius = candR;
        chosenShift = 0;
        foundClean = true;
        break;
      }
    }

    // If on Bulevar C. 39 and the median still reaches the terminal node, advance straight
    // along the arrival lane into the first median-free open clearing past the island tip.
    if (!foundClean && isBoulevardTurn) {
      outerShift: for (let shift = 0.16; shift <= 2.65; shift += 0.12) {
        for (const scale of [1.0, 0.86, 0.74]) {
          const candR = Math.max(0.24, baseFwdR * scale);
          if (evaluateSemicircleCandidate(shift, candR)) {
            chosenShift = shift;
            fwdRadius = candR;
            foundClean = true;
            break outerShift;
          }
        }
      }
    }

    const denseN = Math.max(32, safeSteps * 4);
    const dense = [];
    const anchorX = midX + fwdX * chosenShift;
    const anchorZ = midZ + fwdZ * chosenShift;

    // Optional straight lead-in along the east/arrival carriageway (outside the median)
    if (chosenShift > 0.02) {
      const leadSteps = Math.max(4, Math.ceil(chosenShift / 0.18));
      for (let i = 0; i < leadSteps; i++) {
        const f = i / leadSteps;
        const lx = p0.x + fwdX * (chosenShift * f);
        const lz = p0.z + fwdZ * (chosenShift * f);
        dense.push({ x: lx, z: lz });
      }
    }

    const sMidX = midX + fwdX * chosenShift;
    const sMidZ = midZ + fwdZ * chosenShift;
    for (let i = 0; i <= denseN; i++) {
      const frac = i / denseN;
      const theta = frac * Math.PI;
      const rx =
        sMidX -
        latX * (laneSep > 0.03 ? laneSep * 0.5 : 0) * Math.cos(theta) +
        fwdX * (fwdRadius * Math.sin(theta) + longShift * (frac - 0.5));
      const rz =
        sMidZ -
        latZ * (laneSep > 0.03 ? laneSep * 0.5 : 0) * Math.cos(theta) +
        fwdZ * (fwdRadius * Math.sin(theta) + longShift * (frac - 0.5));
      if (chosenShift <= 0.02 && (i === 0 || i === denseN)) {
        dense.push(i === 0 ? { x: p0.x, z: p0.z } : { x: rawP1.x, z: rawP1.z });
      } else {
        let cl = clampPointInsideAsphalt(rx, rz, anchorX, anchorZ, sampleCurbSignedDist, minDepth);
        if (isBoulevardTurn) {
          cl = pushPointOutsideBoulevardMedian(
            cl.x,
            cl.z,
            anchorX,
            anchorZ,
            medianPad,
            sampleCurbSignedDist,
            minDepth
          );
        }
        dense.push({ x: cl.x, z: cl.z });
      }
    }

    // Optional straight lead-out along the west/departure carriageway back to rawP1
    if (chosenShift > 0.02) {
      const leadSteps = Math.max(4, Math.ceil(chosenShift / 0.18));
      for (let i = 1; i <= leadSteps; i++) {
        const f = 1 - i / leadSteps;
        const lx = rawP1.x + fwdX * (chosenShift * f);
        const lz = rawP1.z + fwdZ * (chosenShift * f);
        dense.push({ x: lx, z: lz });
      }
    }

    const smoothed = typeof sampleCurbSignedDist === "function"
      ? smoothClampedArc(dense, sampleCurbSignedDist, minDepth, 1, isBoulevardTurn ? medianPad : 0)
      : dense;
    const uSteps = chosenShift > 0.02
      ? Math.max(safeSteps, Math.ceil((2 * chosenShift + Math.PI * fwdRadius) / 0.12))
      : safeSteps;
    const pts = resamplePolylineUniform(smoothed, uSteps);
    if (isBoulevardTurn && !isArcClearOfBoulevardMedian(pts, medianPad)) {
      for (let i = 1; i < pts.length - 1; i++) {
        pts[i] = pushPointOutsideBoulevardMedian(
          pts[i].x,
          pts[i].z,
          anchorX,
          anchorZ,
          medianPad,
          sampleCurbSignedDist,
          minDepth
        );
      }
    }
    pts.targetStartDist = uTargetStartDist;
    pts.sourceTrimDist = sourceTrimDist;
    pts.isUturn = true;
    return pts;
  }

  // Detect straight-through continuation on the same street (eliminate micro-reversal flips like 179°)
  const isStraightSameStreet = fromEdge.streetId === toEdge.streetId && turnDot > 0.7;

  // Ensure the target entry point lies cleanly ahead along `toEdge` (never backward across the node)
  const entry = resolveForwardEntryOnEdge(p0, tOut, toEdge, isStraightSameStreet ? 0.02 : 0.04);
  let p1 = entry.pt;
  let targetStartDist = entry.startDist;

  // On Bulevar C. 39 left turns (crossing the boulevard centerline), only advance `p1` along
  // the destination street if `s1` is shorter than `s0`, keeping `s0` and `s1` balanced for a smooth arc.
  const turnDet = tOut.x * tIn.z - tOut.z * tIn.x;
  const isBoulevardLeftTurn = isBoulevardTurn && !isStraightSameStreet && turnDet < -0.08;
  const nodeHasMedianGap = !isBoulevardTurn || !isInBoulevardMedian(node.x, node.z, 0);
  if (isBoulevardLeftTurn && fromEdge.streetId === "bulevar_c39" && toEdge.pts && toEdge.pts.length >= 2 && Math.abs(turnDet) >= 0.08) {
    const s0Init = ((p1.x - p0.x) * tIn.z - (p1.z - p0.z) * tIn.x) / turnDet;
    const s1Init = (tOut.x * (p1.z - p0.z) - tOut.z * (p1.x - p0.x)) / turnDet;
    if (s0Init > 0.05 && s1Init < s0Init * 0.9) {
      const toLen = toEdge.totalLen ?? computeLaneArcLengths(toEdge.pts).totalLen;
      const desiredAdvance = Math.min(toLen * 0.42, targetStartDist + (s0Init - s1Init));
      if (desiredAdvance > targetStartDist + 0.02) {
        const advSample = sampleEdgeAtDist(toEdge, desiredAdvance);
        if (!nodeHasMedianGap || !isInBoulevardMedian(advSample.pt.x, advSample.pt.z, medianPad)) {
          p1 = advSample.pt;
          tIn = advSample.dir;
          targetStartDist = desiredAdvance;
        }
      }
    }
  }

  // Helper to build a direct clamped linear interpolation fallback (guaranteed loop-free)
  const buildLinearFallback = () => {
    const pts = [];
    for (let i = 0; i <= safeSteps; i++) {
      const t = i / safeSteps;
      const rx = p0.x + (p1.x - p0.x) * t;
      const rz = p0.z + (p1.z - p0.z) * t;
      let cl = clampPointInsideAsphalt(rx, rz, node.x, node.z, sampleCurbSignedDist, minDepth);
      if (isBoulevardTurn && nodeHasMedianGap && i > 0 && i < safeSteps) {
        cl = pushPointOutsideBoulevardMedian(
          cl.x,
          cl.z,
          node.x,
          node.z,
          medianPad,
          sampleCurbSignedDist,
          minDepth
        );
      }
      pts.push({ x: cl.x, z: cl.z });
    }
    pts.targetStartDist = targetStartDist;
    pts.sourceTrimDist = sourceTrimDist;
    return pts;
  };

  // On Bulevar C. 39 intersections, if `p0` has not yet cleared the median tip, advance straight
  // into the open intersection clearing before starting the cubic turn arc.
  let pCurveStart = p0;
  let straightLeadDist = 0;
  if (isBoulevardLeftTurn && nodeHasMedianGap && fromEdge.streetId === "bulevar_c39") {
    const detCheck = tOut.x * tIn.z - tOut.z * tIn.x;
    const s0Max = Math.abs(detCheck) >= 0.08
      ? ((p1.x - p0.x) * tIn.z - (p1.z - p0.z) * tIn.x) / detCheck
      : 0;
    if (s0Max > 0.08) {
      const bx0 = getBoulevardCenterX(p0.z);
      if (isInBoulevardMedian(bx0, p0.z, medianPad)) {
        const maxLead = Math.min(s0Max * 0.55, 0.45);
        for (let lead = 0.05; lead <= maxLead + 1e-4; lead += 0.04) {
          const cz = p0.z + tOut.z * lead;
          if (!isInBoulevardMedian(getBoulevardCenterX(cz), cz, medianPad)) {
            straightLeadDist = lead;
            pCurveStart = { x: p0.x + tOut.x * lead, z: cz };
            break;
          }
        }
      }
    }
  }

  const chordX = p1.x - pCurveStart.x;
  const chordZ = p1.z - pCurveStart.z;
  const chordLen = Math.hypot(chordX, chordZ);
  if (isStraightSameStreet || chordLen < 0.03) {
    return buildLinearFallback();
  }

  const chordUx = chordX / chordLen;
  const chordUz = chordZ / chordLen;
  const turnAngle = Math.acos(Math.max(-1, Math.min(1, tOut.x * tIn.x + tOut.z * tIn.z)));

  // Compute C¹ cubic Bézier handles: c1 = pCurveStart + tOut * h1, c2 = p1 - tIn * h2
  // When the outgoing and incoming tangent rays intersect cleanly in front of pCurveStart and behind p1,
  // use the exact circular-arc Bézier handle ratio k(theta) = (4/3 * tan(theta/4)) / tan(theta/2),
  // which guarantees a strictly convex control polygon (zero loops, zero S-curves, exact C¹ tangency).
  const det = tOut.x * tIn.z - tOut.z * tIn.x;
  let h1 = 0;
  let h2 = 0;
  let hasConvexHandles = false;

  if (Math.abs(det) >= 0.08) {
    const s0 = (chordX * tIn.z - chordZ * tIn.x) / det;
    const s1 = (tOut.x * chordZ - tOut.z * chordX) / det;
    if (s0 > 0.01 && s1 > 0.01 && s0 < chordLen * 3.0 && s1 < chordLen * 3.0) {
      const tanHalf = Math.tan(Math.min(Math.PI * 0.48, turnAngle * 0.5));
      const k = tanHalf > 1e-4
        ? Math.max(0.42, Math.min(0.64, ((4 / 3) * Math.tan(turnAngle * 0.25)) / tanHalf))
        : 0.5523;
      h1 = Math.min(s0 * k, chordLen * 0.68);
      h2 = Math.min(s1 * k, chordLen * 0.68);
      // Keep cubic Bézier handles balanced so curvature never spikes at one end
      if (h1 > 1e-4 && h2 > 1e-4) {
        const minH = Math.min(h1, h2);
        const capH = Math.max(0.14, minH * 1.85);
        if (h1 > capH) h1 = capH;
        if (h2 > capH) h2 = capH;
      }
      hasConvexHandles = true;
    }
  }

  if (!hasConvexHandles) {
    const d0 = chordUx * tOut.x + chordUz * tOut.z;
    const d1 = chordUx * tIn.x + chordUz * tIn.z;
    if (d0 > 0.05 && d1 > 0.05) {
      const handleLen = Math.min(Math.max(0.03, chordLen * 0.36), 0.42);
      h1 = handleLen;
      h2 = handleLen;
      hasConvexHandles = true;
    }
  }

  if (hasConvexHandles && h1 > 1e-4 && h2 > 1e-4) {
    const c1x = pCurveStart.x + tOut.x * h1;
    const c1z = pCurveStart.z + tOut.z * h1;
    const c2x = p1.x - tIn.x * h2;
    const c2z = p1.z - tIn.z * h2;

    const denseN = Math.max(36, safeSteps * 4);
    const dense = [];
    if (straightLeadDist > 1e-3) {
      const leadSteps = Math.max(3, Math.ceil(straightLeadDist / 0.08));
      for (let i = 0; i < leadSteps; i++) {
        const f = i / leadSteps;
        dense.push({
          x: p0.x + (pCurveStart.x - p0.x) * f,
          z: p0.z + (pCurveStart.z - p0.z) * f,
        });
      }
    }

    let prevProj = -Infinity;
    let monotonic = true;
    for (let i = 0; i <= denseN; i++) {
      const t = i / denseN;
      const u = 1 - t;
      const u2 = u * u;
      const u3 = u2 * u;
      const t2 = t * t;
      const t3 = t2 * t;
      const rx = u3 * pCurveStart.x + 3 * u2 * t * c1x + 3 * u * t2 * c2x + t3 * p1.x;
      const rz = u3 * pCurveStart.z + 3 * u2 * t * c1z + 3 * u * t2 * c2z + t3 * p1.z;
      let cl = clampPointInsideAsphalt(rx, rz, node.x, node.z, sampleCurbSignedDist, minDepth);
      if (isBoulevardTurn && nodeHasMedianGap && i > 0 && i < denseN) {
        cl = pushPointOutsideBoulevardMedian(
          cl.x,
          cl.z,
          node.x,
          node.z,
          medianPad,
          sampleCurbSignedDist,
          minDepth
        );
      }
      const proj = (cl.x - pCurveStart.x) * chordUx + (cl.z - pCurveStart.z) * chordUz;
      if (i > 0 && proj < prevProj - 0.025) {
        monotonic = false;
        break;
      }
      prevProj = proj;
      dense.push({ x: cl.x, z: cl.z });
    }
    if (monotonic) {
      const smoothed = typeof sampleCurbSignedDist === "function"
        ? smoothClampedArc(dense, sampleCurbSignedDist, minDepth, 1, isBoulevardTurn && nodeHasMedianGap ? medianPad : 0)
        : dense;
      const cPts = resamplePolylineUniform(smoothed, safeSteps);
      if (isBoulevardTurn && nodeHasMedianGap && !isArcClearOfBoulevardMedian(cPts, medianPad)) {
        for (let i = 1; i < cPts.length - 1; i++) {
          cPts[i] = pushPointOutsideBoulevardMedian(
            cPts[i].x,
            cPts[i].z,
            node.x,
            node.z,
            medianPad,
            sampleCurbSignedDist,
            minDepth
          );
        }
      }
      cPts.targetStartDist = targetStartDist;
      cPts.sourceTrimDist = sourceTrimDist;
      return cPts;
    }
  }

  return buildLinearFallback();
}

/**
 * Choose the next outgoing directed edge at `node`, weighted by priority tiers & natural forward momentum.
 * Never reverses on the spot unless it's a true dead-end (or bus reaching end of arterial corridor).
 * Respects class-based angular turn limits (`bus`/`truck` vs `sedan`/`moto`).
 */
const TRUCK_PRIORITY_STREETS = new Set([
  "ruta_207",
  "bulevar_c39",
  "av60_east",
  "av60_west",
  "av66_east",
  "av66_west",
]);

export function pickNextEdge(
  graph,
  currentEdge,
  {
    isBus = false,
    kind = undefined,
    deliveryPhase = null,
    recentStreetId0 = null,
    recentStreetId1 = null,
    recentStreetId2 = null,
    rng = Math.random,
    allowUTurnFallback = true,
  } = {}
) {
  const node = graph.nodes[currentEdge.to];
  if (!node || node.outEdges.length === 0) return null;

  const candidates = [];
  const truckFallback = [];
  for (const eid of node.outEdges) {
    const e = graph.edges[eid];
    if (!e) continue;
    if (isBus && !e.allowBus) continue;
    if (kind === "truck") {
      if (e.allowTruck === false) continue;
      if (!Number.isFinite(e.tier) || e.tier <= 2) {
        candidates.push(e);
      } else {
        truckFallback.push(e);
      }
      continue;
    }
    candidates.push(e);
  }
  if (candidates.length === 0 && truckFallback.length > 0) {
    let bestTier = Infinity;
    for (let i = 0; i < truckFallback.length; i++) {
      const t = Number.isFinite(truckFallback[i].tier) ? truckFallback[i].tier : 4;
      if (t < bestTier) bestTier = t;
    }
    for (let i = 0; i < truckFallback.length; i++) {
      const t = Number.isFinite(truckFallback[i].tier) ? truckFallback[i].tier : 4;
      if (t === bestTier) candidates.push(truckFallback[i]);
    }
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

  // Score each outgoing edge: priority weight + straight-ahead continuity + vehicle role weighting
  let total = 0;
  const weights = pool.map((e) => {
    const dot = currentEdge.endDir.x * e.startDir.x + currentEdge.endDir.z * e.startDir.z;
    let sameStreetBonus = e.streetId === currentEdge.streetId ? 1.85 : 1.0;
    const straightBonus = dot > 0.6 ? 1.35 : (dot > -0.2 ? 0.95 : 0.65);
    let roleMult = 1.0;

    if (kind === "truck") {
      if (e.streetId === "ruta_207") roleMult = 2.1;
      else if (e.streetId === "bulevar_c39") roleMult = 1.85;
      else if (TRUCK_PRIORITY_STREETS.has(e.streetId)) roleMult = 1.6;
      else if (!Number.isFinite(e.tier) || e.tier <= 2) roleMult = 1.2;
      else roleMult = 0.25;
    } else if (kind === "taxi") {
      sameStreetBonus = e.streetId === currentEdge.streetId ? 1.15 : 1.35;
      const recentlyVisited =
        Boolean(e.streetId) &&
        (e.streetId === recentStreetId1 || e.streetId === recentStreetId2);
      if (recentlyVisited) {
        roleMult *= 0.42;
      } else if (e.streetId && e.streetId !== currentEdge.streetId) {
        roleMult *= 1.45;
      }
      if (e.tier === 4) roleMult *= 1.35;
    } else if (kind === "moto" && (deliveryPhase === "to_commerce" || deliveryPhase === "to_home")) {
      const eTier = Number.isFinite(e.tier) ? e.tier : 4;
      if (deliveryPhase === "to_commerce") {
        sameStreetBonus = e.streetId === currentEdge.streetId ? 1.35 : 1.1;
        if (eTier <= 2) {
          roleMult = 3.4;
        } else {
          let leadsToCommerce = false;
          const nextNode = graph.nodes[e.to];
          if (nextNode && nextNode.outEdges) {
            for (let k = 0; k < nextNode.outEdges.length; k++) {
              const ne = graph.edges[nextNode.outEdges[k]];
              if (ne && Number.isFinite(ne.tier) && ne.tier <= 2) {
                leadsToCommerce = true;
                break;
              }
            }
          }
          roleMult = leadsToCommerce ? 1.5 : 0.35;
        }
      } else {
        sameStreetBonus = e.streetId === currentEdge.streetId ? 1.05 : 1.3;
        if (eTier === 4) {
          roleMult = 3.8;
          if (
            e.streetId &&
            (e.streetId === recentStreetId1 || e.streetId === recentStreetId2)
          ) {
            roleMult *= 0.5;
          }
        } else {
          let leadsToHome = false;
          const nextNode = graph.nodes[e.to];
          if (nextNode && nextNode.outEdges) {
            for (let k = 0; k < nextNode.outEdges.length; k++) {
              const ne = graph.edges[nextNode.outEdges[k]];
              if (ne && ne.tier === 4) {
                leadsToHome = true;
                break;
              }
            }
          }
          roleMult = leadsToHome ? 1.65 : 0.55;
        }
      }
    }

    const w = Math.max(0.01, (e.weight || 1) * sameStreetBonus * straightBonus * roleMult);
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
export const UNIVERSAL_STOP_LINE_DIST = 0.68;
export const STUCK_RELEASE_THRESHOLD = 2.0;
export const STUCK_RELEASE_WINDOW = 1.6;
export const COURTESY_WAIT_THRESHOLD = 2.5;

function segmentsMinDist2D(ax, az, bx, bz, cx, cz, dx, dz) {
  if (segmentIntersection2D(ax, az, bx, bz, cx, cz, dx, dz)) return 0;
  const d1 = closestPointOnSegment(ax, az, cx, cz, dx, dz).dist;
  const d2 = closestPointOnSegment(bx, bz, cx, cz, dx, dz).dist;
  const d3 = closestPointOnSegment(cx, cz, ax, az, bx, bz).dist;
  const d4 = closestPointOnSegment(dx, dz, ax, az, bx, bz).dist;
  return Math.min(d1, d2, d3, d4);
}

/**
 * Pure conflict predicate between two directed trajectories `(fromEdge -> toEdge)` sharing the same node.
 * - Parallel opposite straight-throughs on the same street do NOT conflict (both pass simultaneously).
 * - Merging onto the same `toEdge`, U-turns, or crossing/close chords DO conflict.
 */
export function doIntersectionTrajectoriesConflict(a, b) {
  if (!a || !b) return false;
  if (a.nodeId !== b.nodeId) return false;
  if (a.toEdgeId !== undefined && b.toEdgeId !== undefined && a.toEdgeId === b.toEdgeId) {
    return true;
  }
  if (a.isUturn || b.isUturn) return true;

  // Opposite straight-through vehicles on the same street (e.g., N-S on Bulevar or E-W on Av. 66) pass cleanly in parallel
  const fromDot = a.fromDir && b.fromDir ? (a.fromDir.x * b.fromDir.x + a.fromDir.z * b.fromDir.z) : 0;
  if (a.isStraight && b.isStraight && fromDot < -0.7) {
    return false;
  }

  // Crossing approaches (perpendicular / skewed cross streets meeting at the same junction node) always conflict
  if (Math.abs(fromDot) < 0.70) {
    return true;
  }

  // Opposite approaches where at least one turns (e.g. left turn across oncoming traffic vs parallel opposite right turns)
  if (a.p0 && a.p1 && b.p0 && b.p1) {
    const clearance = a.isBus || b.isBus ? 0.30 : 0.22;
    const minDist = segmentsMinDist2D(
      a.p0.x, a.p0.z, a.p1.x, a.p1.z,
      b.p0.x, b.p0.z, b.p1.x, b.p1.z
    );
    return minDist < clearance;
  }

  return true;
}

/**
 * Deadlock-free Intersection Reservation Manager (Fase 1).
 * Grants trajectory passage tokens per multi-street junction node with:
 * - Parallel passage for non-conflicting trajectories (e.g. opposite straight-throughs).
 * - Strict backpressure: refuses entry if the exit edge right past the box is occupied by a slow/stopped vehicle.
 * - Priority + "uno y uno" courtesy promotion for waiting secondary vehicles (> 2.5 s).
 */
export function createIntersectionReservationManager(graph) {
  const byNode = new Map(); // nodeId -> Map<vehicleId, Reservation>

  const buildTrajectoryMeta = (vehicleId, fromEdge, toEdge, { isBus = false, tier = 4 } = {}) => {
    const nodeId = fromEdge?.to;
    const fromDir = fromEdge?.endDir || { x: 0, z: 1 };
    const toDir = toEdge?.startDir || fromDir;
    const dot = Math.max(-1, Math.min(1, fromDir.x * toDir.x + fromDir.z * toDir.z));
    const isStraight = Boolean(toEdge && fromEdge.streetId === toEdge.streetId && dot > 0.7);
    const isUturn = Boolean(
      toEdge &&
      fromEdge.streetId === toEdge.streetId &&
      (fromEdge.from === toEdge.to || dot <= -0.82)
    );
    const p0 = fromEdge?.pts?.[fromEdge.pts.length - 1] || null;
    const p1 = toEdge?.pts?.[0] || null;
    return {
      vehicleId,
      nodeId,
      fromEdgeId: fromEdge?.id,
      toEdgeId: toEdge?.id,
      fromStreetId: fromEdge?.streetId,
      toStreetId: toEdge?.streetId,
      fromDir,
      toDir,
      isStraight,
      isUturn,
      isBus: Boolean(isBus),
      tier,
      p0,
      p1,
    };
  };

  const isExitEdgeClear = (toEdge, vehicleSnapshot, selfId, selfKind = "sedan") => {
    if (!toEdge || !Array.isArray(vehicleSnapshot)) return true;
    const myHalfL = getVehicleHalfLength(selfKind);
    const startPt = toEdge.pts?.[0];
    const dir = toEdge.startDir;
    if (!startPt || !dir) return true;
    const rightX = -dir.z;
    const rightZ = dir.x;
    const checkDepth =
      (toEdge.totalLen || 1.2) < 0.95
        ? Math.min((toEdge.totalLen || 0.6) * 0.72, myHalfL + 0.26)
        : Math.min(toEdge.totalLen || 1.2, myHalfL * 2 + 0.52);

    for (let i = 0; i < vehicleSnapshot.length; i++) {
      const ov = vehicleSnapshot[i];
      if (!ov || ov.id === selfId) continue;
      const otherSpeed = Number.isFinite(ov.curSpeed) ? ov.curSpeed : 0;
      if (otherSpeed >= 0.24) continue;
      const dx = ov.posX - startPt.x;
      const dz = ov.posZ - startPt.z;
      const along = dx * dir.x + dz * dir.z;
      const otherHalfL = getVehicleHalfLength(ov.kind);
      if (along < -0.10 || along > checkDepth + otherHalfL) continue;
      const lat = Math.abs(dx * rightX + dz * rightZ);
      if (lat > 0.22) continue;
      const ovFwdX = Math.sin(ov.rotY || 0);
      const ovFwdZ = Math.cos(ov.rotY || 0);
      if (ovFwdX * dir.x + ovFwdZ * dir.z < 0.45) continue;
      return false;
    }
    return true;
  };

  const releaseVehicle = (vehicleId, nodeId = null) => {
    if (nodeId !== null && nodeId !== undefined) {
      const nodeMap = byNode.get(nodeId);
      if (nodeMap) {
        nodeMap.delete(vehicleId);
        if (nodeMap.size === 0) byNode.delete(nodeId);
      }
      return;
    }
    for (const [nid, nodeMap] of byNode.entries()) {
      if (nodeMap.delete(vehicleId) && nodeMap.size === 0) {
        byNode.delete(nid);
      }
    }
  };

  const releaseCleared = (vehicles, simTime = 0) => {
    if (!Array.isArray(vehicles)) return;
    const byId = new Map();
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (v) byId.set(Number.isFinite(v.id) ? v.id : i, v);
    }

    for (const [nid, nodeMap] of byNode.entries()) {
      for (const [vid, res] of nodeMap.entries()) {
        const v = byId.get(vid);
        if (!v) {
          nodeMap.delete(vid);
          continue;
        }
        const vAtBusStop = Boolean(v.isBus && !v.inTurn && (v.busStopState?.dwellTimer || 0) > 0);
        if (vAtBusStop) {
          nodeMap.delete(vid);
          continue;
        }
        const isLarge = Boolean(v.isBus || v.kind === "bus" || v.kind === "truck");
        const stillTurningForNode = Boolean(
          v.inTurn && v.edge && (v.edge.to === nid || v.turnTargetEdge?.from === nid)
        );
        const stillApproachingNode = Boolean(
          !v.inTurn && v.edge && v.edge.to === nid && (v.edge.totalLen - v.dist) <= UNIVERSAL_STOP_LINE_DIST + 0.45
        );
        const exitClearDist = isLarge && (v.curSpeed || 0) >= 0.06 ? 0.40 : 0.26;
        const stillExitingNode = Boolean(
          !v.inTurn && v.edge && v.edge.from === nid && v.dist < exitClearDist
        );
        const stallLimit = v.inTurn ? 5.5 : 3.2;
        const expired =
          simTime > 0 &&
          res.grantedAt > 0 &&
          (simTime - res.grantedAt) > stallLimit &&
          (v.curSpeed || 0) < 0.06 &&
          (v.releaseTimer || 0) <= 0;
        if ((!stillTurningForNode && !stillApproachingNode && !stillExitingNode) || expired) {
          nodeMap.delete(vid);
        }
      }
      if (nodeMap.size === 0) byNode.delete(nid);
    }
  };

  const requestReservation = (
    vehicle,
    fromEdge,
    toEdge,
    vehicleSnapshot = [],
    { simTime = 0, signalRed = false } = {}
  ) => {
    if (!vehicle || !fromEdge) return { granted: true, reason: "no_edge" };
    const nodeId = fromEdge.to;
    if (graph && !isMultiStreetJunction(graph, nodeId)) {
      return { granted: true, reason: "not_junction" };
    }
    const vid = Number.isFinite(vehicle.id) ? vehicle.id : 0;
    const nodeMap = byNode.get(nodeId);
    const vAtBusStop = Boolean(vehicle.isBus && !vehicle.inTurn && (vehicle.busStopState?.dwellTimer || 0) > 0);
    if (vAtBusStop) {
      if (nodeMap) {
        nodeMap.delete(vid);
        if (nodeMap.size === 0) byNode.delete(nodeId);
      }
      return { granted: false, reason: "bus_stop" };
    }
    if (vehicle.inTurn) {
      const existing = nodeMap?.get(vid);
      if (existing) {
        if ((vehicle.curSpeed || 0) >= 0.06 || (vehicle.releaseTimer || 0) > 0 || existing.toEdgeId !== toEdge?.id) {
          existing.grantedAt = simTime;
          existing.toEdgeId = toEdge?.id;
          existing.toStreetId = toEdge?.streetId;
        }
        return { granted: true, reason: "already_turning" };
      }
      const meta = buildTrajectoryMeta(vid, fromEdge, toEdge, {
        isBus: vehicle.isBus || vehicle.kind === "bus",
        tier: fromEdge.tier ?? 4,
      });
      meta.grantedAt = simTime;
      if (!byNode.has(nodeId)) byNode.set(nodeId, new Map());
      byNode.get(nodeId).set(vid, meta);
      return { granted: true, reason: "already_turning" };
    }
    if (nodeMap && nodeMap.has(vid)) {
      if (signalRed) {
        nodeMap.delete(vid);
        if (nodeMap.size === 0) byNode.delete(nodeId);
        return { granted: false, reason: "signal_red" };
      }
      if ((vehicle.releaseTimer || 0) > 0) {
        const existing = nodeMap.get(vid);
        if (existing) existing.grantedAt = simTime;
      }
      return { granted: true, reason: "already_reserved" };
    }
    if (signalRed) {
      return { granted: false, reason: "signal_red" };
    }

    // Backpressure: never reserve entry if the exit edge right past the intersection is blocked
    // (unless this vehicle is the deterministic deadlock-release leader draining a static standoff).
    const isReleasingStandoff =
      (vehicle.releaseTimer || 0) > 0 || (vehicle.stuckTimer || 0) > STUCK_RELEASE_THRESHOLD;
    if (toEdge && !isReleasingStandoff && !isExitEdgeClear(toEdge, vehicleSnapshot, vid, vehicle.kind)) {
      return { granted: false, reason: "exit_blocked" };
    }

    const req = buildTrajectoryMeta(vid, fromEdge, toEdge, {
      isBus: vehicle.isBus || vehicle.kind === "bus",
      tier: fromEdge.tier ?? 4,
    });

    if (nodeMap) {
      const evictIds = [];
      for (const existing of nodeMap.values()) {
        if (doIntersectionTrajectoriesConflict(req, existing)) {
          if ((vehicle.releaseTimer || 0) > 0 && Array.isArray(vehicleSnapshot)) {
            const snapOther = vehicleSnapshot.find((s) => s && s.id === existing.vehicleId);
            if (snapOther && (snapOther.curSpeed || 0) < 0.08 && !snapOther.inTurn && (snapOther.releaseTimer || 0) <= 0) {
              evictIds.push(existing.vehicleId);
              continue;
            }
          }
          return { granted: false, reason: "conflict", conflictingVehicleId: existing.vehicleId };
        }
      }
      for (let i = 0; i < evictIds.length; i++) {
        nodeMap.delete(evictIds[i]);
      }
    }

    req.grantedAt = simTime;
    if (!byNode.has(nodeId)) byNode.set(nodeId, new Map());
    byNode.get(nodeId).set(vid, req);
    return { granted: true, reason: "approved" };
  };

  const getActiveCount = (nodeId = null) => {
    if (nodeId !== null && nodeId !== undefined) {
      return byNode.get(nodeId)?.size || 0;
    }
    let total = 0;
    for (const m of byNode.values()) total += m.size;
    return total;
  };

  return {
    requestReservation,
    releaseCleared,
    releaseVehicle,
    getActiveCount,
  };
}

/**
 * Strict total-order priority comparator for multi-vehicle conflict resolution.
 * Returns < 0 if `a` has higher priority than `b`, > 0 if `b` has higher priority.
 * Lexicographic tuple: (active release window, already mid-turn, already inside intersection,
 * road tier, quantized distance to intersection, deterministic vehicle id) — mathematically
 * acyclic, preventing 3- or 4-car A->B->C->A wait cycles and ensuring turning cars clear first.
 */
export function compareVehiclePriority(a, b) {
  const aRel = (a?.releaseTimer || 0) > 0 ? 0 : 1;
  const bRel = (b?.releaseTimer || 0) > 0 ? 0 : 1;
  if (aRel !== bRel) return aRel - bRel;

  const aTurn = a?.inTurn ? 0 : 1;
  const bTurn = b?.inTurn ? 0 : 1;
  if (aTurn !== bTurn) return aTurn - bTurn;

  const aIn = a?.inIntersection ? 0 : 1;
  const bIn = b?.inIntersection ? 0 : 1;
  if (aIn !== bIn) return aIn - bIn;

  const aBus = a?.isBus || a?.kind === "bus" ? 0 : 1;
  const bBus = b?.isBus || b?.kind === "bus" ? 0 : 1;
  if (aBus !== bBus) return aBus - bBus;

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

export const IMMINENT_DEADLOCK_THRESHOLD = 2.2;

/**
 * Deterministic mutual deadlock resolver when vehicles are halted in `imminentCollision`
 * (not blocked by player, traffic signal, or bus stop).
 * If both vehicles have been stationary (`curSpeed < 0.08`) for > `threshold` seconds (2.2 s),
 * grants evacuation priority strictly to the single highest-priority vehicle via `compareVehiclePriority`
 * (prioritizing releaseTimer > inTurn > inIntersection > LA PERI bus > tier > dist > id) while
 * the conflicting peer waits still until the leader clears.
 */
export function evaluateMutualImminentDeadlock(
  selfIdx,
  vehicleSnapshot,
  { threshold = IMMINENT_DEADLOCK_THRESHOLD } = {}
) {
  const result = {
    isDeadlockLeader: false,
    blockedByLegitStop: false,
    peerHasRelease: false,
    hasMutualStuckPeer: false,
  };
  if (!Array.isArray(vehicleSnapshot)) return result;
  const self = vehicleSnapshot[selfIdx];
  if (!self) return result;
  if (self.blockedByPlayer || self.atBusStop) {
    result.blockedByLegitStop = true;
    return result;
  }

  const selfSpeed = Number.isFinite(self.curSpeed) ? self.curSpeed : 0;
  const selfHalfL = getVehicleHalfLength(self.kind);
  const fwdX = Math.sin(self.rotY || 0);
  const fwdZ = Math.cos(self.rotY || 0);
  const rightX = Math.cos(self.rotY || 0);
  const rightZ = -Math.sin(self.rotY || 0);

  let isHigherThanAll = true;
  let hasMutualStuckPeer = false;

  for (let j = 0; j < vehicleSnapshot.length; j++) {
    if (j === selfIdx) continue;
    const other = vehicleSnapshot[j];
    if (!other) continue;
    const dx = other.posX - self.posX;
    const dz = other.posZ - self.posZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > 2.25) continue;

    const otherHalfL = getVehicleHalfLength(other.kind);
    const conflictRange = selfHalfL + otherHalfL + 0.58;
    if (distSq > conflictRange * conflictRange) continue;

    const along = dx * fwdX + dz * fwdZ;
    const lat = Math.abs(dx * rightX + dz * rightZ);

    if ((other.atBusStop || other.blockedByPlayer) && along > -0.05 && lat < 0.42) {
      result.blockedByLegitStop = true;
      return result;
    }

    if ((other.releaseTimer || 0) > 0) {
      result.peerHasRelease = true;
      return result;
    }

    const otherSpeed = Number.isFinite(other.curSpeed) ? other.curSpeed : 0;
    if (otherSpeed >= 0.08) continue;

    if ((other.stuckTimer || 0) >= threshold) {
      hasMutualStuckPeer = true;
      if (compareVehiclePriority(self, other) > 0) {
        isHigherThanAll = false;
      }
    }
  }

  result.hasMutualStuckPeer = hasMutualStuckPeer;
  if (
    hasMutualStuckPeer &&
    isHigherThanAll &&
    selfSpeed < 0.08 &&
    (self.stuckTimer || 0) >= threshold
  ) {
    result.isDeadlockLeader = true;
  }
  return result;
}

/**
 * Lightweight 2D Oriented Bounding Box (OBB) overlap check (4-axis SAT, zero allocations).
 * Each box: { x, z, fwdX, fwdZ, rightX, rightZ, halfL, halfW }.
 */
export function testObbOverlap2D(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;

  // Axis 1: a.fwd
  if (
    Math.abs(dx * a.fwdX + dz * a.fwdZ) >
    a.halfL +
      b.halfL * Math.abs(b.fwdX * a.fwdX + b.fwdZ * a.fwdZ) +
      b.halfW * Math.abs(b.rightX * a.fwdX + b.rightZ * a.fwdZ)
  ) {
    return false;
  }
  // Axis 2: a.right
  if (
    Math.abs(dx * a.rightX + dz * a.rightZ) >
    a.halfW +
      b.halfL * Math.abs(b.fwdX * a.rightX + b.fwdZ * a.rightZ) +
      b.halfW * Math.abs(b.rightX * a.rightX + b.rightZ * a.rightZ)
  ) {
    return false;
  }
  // Axis 3: b.fwd
  if (
    Math.abs(dx * b.fwdX + dz * b.fwdZ) >
    b.halfL +
      a.halfL * Math.abs(a.fwdX * b.fwdX + a.fwdZ * b.fwdZ) +
      a.halfW * Math.abs(a.rightX * b.fwdX + a.rightZ * b.fwdZ)
  ) {
    return false;
  }
  // Axis 4: b.right
  if (
    Math.abs(dx * b.rightX + dz * b.rightZ) >
    b.halfW +
      a.halfL * Math.abs(a.fwdX * b.rightX + a.fwdZ * b.rightZ) +
      a.halfW * Math.abs(a.rightX * b.rightX + a.rightZ * b.rightZ)
  ) {
    return false;
  }
  return true;
}

/**
 * Intelligent Driver Model (IDM) continuous longitudinal acceleration (Fase 2).
 * Computes smooth, human-like acceleration/braking toward desired speed `v0` while respecting
 * either a real lead vehicle or a virtual stationary leader (red light, stop line, player, bus stop).
 */
export function computeIdmAcceleration(
  v,
  v0,
  leadObstacle = null,
  {
    kind = "sedan",
    aMax = undefined,
    bComf = 1.75,
    bMax = 4.6,
    s0 = undefined,
    timeHeadway = undefined,
  } = {}
) {
  const isHeavy = kind === "bus" || kind === "truck";
  const effA = Number.isFinite(aMax) ? aMax : (isHeavy ? 0.85 : 1.15);
  const effS0 = Number.isFinite(s0) ? s0 : (isHeavy ? 0.22 : 0.16);
  const effT = Number.isFinite(timeHeadway) ? timeHeadway : (isHeavy ? 0.48 : 0.38);
  const safeV = Math.max(0, Number.isFinite(v) ? v : 0);
  const safeV0 = Math.max(0, Number.isFinite(v0) ? v0 : 0);

  // Free-road acceleration term
  let freeTerm;
  if (safeV0 <= 0.01) {
    // Desired speed is 0 (stopped at signal/stop-line/yield): smooth comfortable braking to halt
    freeTerm = safeV > 0.01 ? -Math.min(bMax, Math.max(bComf, safeV * 3.8)) : 0;
  } else {
    const ratio = safeV / safeV0;
    const ratio4 = ratio * ratio * ratio * ratio;
    freeTerm = effA * (1 - Math.min(4.0, ratio4));
  }

  // Interaction term against closest physical or virtual leader
  let interactionTerm = 0;
  if (leadObstacle && Number.isFinite(leadObstacle.gap)) {
    const gap = Math.max(0.03, leadObstacle.gap);
    const leadV = Math.max(0, Number.isFinite(leadObstacle.leadSpeed) ? leadObstacle.leadSpeed : 0);
    const deltaV = safeV - leadV;
    const sStar =
      (leadObstacle.isVirtual ? 0.05 : effS0) +
      Math.max(0, safeV * effT + (safeV * deltaV) / (2 * Math.sqrt(Math.max(0.05, effA * bComf))));
    const ratioGap = sStar / gap;
    interactionTerm = effA * ratioGap * ratioGap;
  }

  const maxBrake = leadObstacle?.urgent ? Math.max(bMax, 6.5) : bMax;
  return Math.max(-maxBrake, Math.min(effA, freeTerm - interactionTerm));
}

/**
 * Returns true if `playerPos` is standing on or stepping into any painted zebra crosswalk zone.
 */
export function isPlayerInCrosswalkZone(playerPos, zebraZones, pad = 0.24) {
  if (!playerPos || !Array.isArray(zebraZones) || zebraZones.length === 0) return false;
  for (let i = 0; i < zebraZones.length; i++) {
    const zf = zebraZones[i];
    if (!zf) continue;
    const dx = playerPos.x - zf.cx;
    const dz = playerPos.z - zf.cz;
    const along = Math.abs(dx * zf.ox + dz * zf.oz);
    const across = Math.abs(dx * zf.rx + dz * zf.rz);
    if (along <= zf.halfLen + pad && across <= zf.halfW + pad) {
      return true;
    }
  }
  return false;
}

/**
 * Directed right-hand lane-graph pathfinder for the player's bicycle auto-navigation.
 * Routes strictly along Costa Rica right-hand directed edges of `graph` (with smooth Bézier
 * corner turns) so cycling follows the proper traffic lane instead of cutting across or going wrong-way.
 * Returns an array of `{ x, z }` waypoints (or `null` if start/goal are too close or off the road network,
 * e.g. inside Parque El Bosque, so the caller can cleanly fall back to grid A*).
 */
export function findDirectedBikePath(
  graph,
  sx,
  sz,
  tx,
  tz,
  { maxConnectDist = 2.8, minDirectDist = 0.55, sampleCurbSignedDist = null } = {}
) {
  if (!graph || !Array.isArray(graph.edges) || !Array.isArray(graph.nodes) || graph.edges.length === 0) {
    return null;
  }
  const directDist = Math.hypot(tx - sx, tz - sz);
  if (!Number.isFinite(directDist) || directDist < minDirectDist) return null;

  const projectOntoEdge = (edge, px, pz) => {
    const pts = edge.pts;
    const cum = edge.cum;
    if (!pts || pts.length < 2 || !cum) return null;
    let bestDist = Infinity;
    let bestAlong = 0;
    let bestPt = pts[0];
    for (let i = 0; i < pts.length - 1; i++) {
      const cp = closestPointOnSegment(px, pz, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z);
      if (cp.dist < bestDist) {
        bestDist = cp.dist;
        bestAlong = cum[i] + cp.t * (cum[i + 1] - cum[i]);
        bestPt = { x: cp.x, z: cp.z };
      }
    }
    return { edge, dist: bestDist, along: bestAlong, pt: bestPt };
  };

  const findNearestCandidates = (px, pz, limit = 3) => {
    const hits = [];
    for (let i = 0; i < graph.edges.length; i++) {
      const e = graph.edges[i];
      if (!e || e.totalLen < 0.35) continue;
      const proj = projectOntoEdge(e, px, pz);
      if (proj && proj.dist <= maxConnectDist) {
        hits.push(proj);
      }
    }
    hits.sort((a, b) => a.dist - b.dist);
    return hits.slice(0, limit);
  };

  const startCands = findNearestCandidates(sx, sz, 6);
  const goalCands = findNearestCandidates(tx, tz, 6);
  if (startCands.length === 0 || goalCands.length === 0) return null;

  const sampleEdgeSlice = (edge, dStart, dEnd) => {
    const pts = edge.pts;
    const cum = edge.cum;
    const total = edge.totalLen;
    if (dEnd <= dStart + 0.05) return [sampleEdgeAtDist(edge, dStart).pt];
    const out = [sampleEdgeAtDist(edge, dStart).pt];
    for (let i = 1; i < pts.length - 1; i++) {
      if (cum[i] > dStart + 0.12 && cum[i] < dEnd - 0.12) {
        out.push({ x: pts[i].x, z: pts[i].z });
      }
    }
    out.push(sampleEdgeAtDist(edge, Math.min(total, dEnd)).pt);
    return out;
  };

  // Fast path: start & goal lie along the exact same directed right-hand edge in forward order
  for (const sc of startCands) {
    for (const gc of goalCands) {
      if (sc.edge.id === gc.edge.id && gc.along > sc.along + 0.10) {
        const slice = sampleEdgeSlice(sc.edge, sc.along, gc.along);
        slice.push({ x: tx, z: tz });
        return slice;
      }
    }
  }

  // Dijkstra over directed edges (minimizing travel distance + mild turn penalty, avoiding U-turns)
  const numEdges = graph.edges.length;
  const distTo = new Float64Array(numEdges).fill(Infinity);
  const prevEdge = new Int32Array(numEdges).fill(-1);
  const visited = new Uint8Array(numEdges);
  const startProjById = new Map();
  const goalProjById = new Map();

  for (const sc of startCands) {
    const rem = Math.max(0.05, sc.edge.totalLen - sc.along);
    const initCost = sc.dist * 1.6 + rem;
    if (initCost < distTo[sc.edge.id]) {
      distTo[sc.edge.id] = initCost;
      startProjById.set(sc.edge.id, sc);
    }
  }
  for (const gc of goalCands) {
    if (!goalProjById.has(gc.edge.id) || gc.dist < goalProjById.get(gc.edge.id).dist) {
      goalProjById.set(gc.edge.id, gc);
    }
  }

  let bestGoalEdgeId = -1;
  let bestTotalCost = Infinity;

  for (let iter = 0; iter < numEdges; iter++) {
    let u = -1;
    let bestD = Infinity;
    for (let e = 0; e < numEdges; e++) {
      if (!visited[e] && distTo[e] < bestD) {
        bestD = distTo[e];
        u = e;
      }
    }
    if (u === -1 || bestD >= bestTotalCost) break;
    visited[u] = 1;

    const curEdge = graph.edges[u];
    const node = graph.nodes[curEdge.to];
    if (!node) continue;

    for (let k = 0; k < node.outEdges.length; k++) {
      const v = node.outEdges[k];
      const nextEdge = graph.edges[v];
      if (!nextEdge) continue;
      const isSameStreetUturn =
        nextEdge.streetId === curEdge.streetId &&
        (nextEdge.to === curEdge.from ||
          (nextEdge.direction && curEdge.direction && nextEdge.direction !== curEdge.direction));
      const dot = curEdge.endDir.x * nextEdge.startDir.x + curEdge.endDir.z * nextEdge.startDir.z;
      const isBoulevardUturn = isSameStreetUturn && curEdge.streetId === "bulevar_c39";
      const turnPenalty = isSameStreetUturn
        ? (isBoulevardUturn ? 6.5 : node.outEdges.length > 1 ? 2.6 : 1.1)
        : (dot > 0.7 ? 0 : 0.25);

      // Check if nextEdge contains one of the goal projections
      const gp = goalProjById.get(v);
      if (gp) {
        const goalCost = bestD + turnPenalty + gp.along + gp.dist * 1.6;
        if (goalCost < bestTotalCost) {
          bestTotalCost = goalCost;
          bestGoalEdgeId = v;
          prevEdge[v] = u;
        }
      }

      const candCost = bestD + turnPenalty + nextEdge.totalLen;
      if (candCost < distTo[v]) {
        distTo[v] = candCost;
        prevEdge[v] = u;
      }
    }
  }

  if (bestGoalEdgeId === -1) return null;
  // Guard: if the road-graph route is disproportionately long (e.g. destination is inside a park), let A* handle it
  if (bestTotalCost > Math.max(10.0, directDist * 3.4)) return null;

  // Reconstruct directed edge chain
  const edgeChain = [];
  let cur = bestGoalEdgeId;
  const guard = new Set();
  while (cur !== -1 && !guard.has(cur)) {
    guard.add(cur);
    edgeChain.push(cur);
    if (startProjById.has(cur)) break;
    cur = prevEdge[cur];
  }
  edgeChain.reverse();
  if (edgeChain.length === 0 || !startProjById.has(edgeChain[0])) return null;

  const startProj = startProjById.get(edgeChain[0]);
  const goalProj = goalProjById.get(bestGoalEdgeId);
  const rawPts = [];

  for (let i = 0; i < edgeChain.length; i++) {
    const e = graph.edges[edgeChain[i]];
    const isFirst = i === 0;
    const isLast = i === edgeChain.length - 1;
    const nextE = !isLast ? graph.edges[edgeChain[i + 1]] : null;
    const prevE = !isFirst ? graph.edges[edgeChain[i - 1]] : null;

    let d0 = isFirst ? startProj.along : 0;
    let d1 = isLast ? goalProj.along : e.totalLen;
    if (prevE) {
      const sameStraight =
        prevE.streetId === e.streetId &&
        prevE.endDir.x * e.startDir.x + prevE.endDir.z * e.startDir.z > 0.7;
      if (!sameStraight) {
        const arc = buildTurnTransitionPoints(prevE, e, graph.nodes[prevE.to], 6, sampleCurbSignedDist, {
          kind: "moto",
        });
        for (let a = 0; a < arc.length; a++) rawPts.push({ x: arc[a].x, z: arc[a].z });
        d0 = Math.min(e.totalLen * 0.85, arc.targetStartDist || 0);
      }
    }
    if (nextE) {
      const sameStraight =
        e.streetId === nextE.streetId &&
        e.endDir.x * nextE.startDir.x + e.endDir.z * nextE.startDir.z > 0.7;
      if (!sameStraight) {
        const trim = computeTurnEntryTrim(e, nextE);
        d1 = Math.max(d0, e.totalLen - trim);
      }
    }

    if (d1 > d0 + 0.05) {
      const seg = sampleEdgeSlice(e, d0, d1);
      for (let s = 0; s < seg.length; s++) rawPts.push(seg[s]);
    }
  }

  rawPts.push({ x: tx, z: tz });

  // Deduplicate very close consecutive points
  const out = [];
  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i];
    if (out.length === 0 || Math.hypot(p.x - out[out.length - 1].x, p.z - out[out.length - 1].z) >= 0.16) {
      out.push(p);
    }
  }
  if (out.length === 0 || Math.hypot(out[out.length - 1].x - tx, out[out.length - 1].z - tz) > 0.05) {
    out.push({ x: tx, z: tz });
  }
  return out;
}

/**
 * Pure, deadlock-free target speed calculator for a vehicle at `vIndex`.
 * - Always yields unconditionally to the player.
 * - Uses real bumper-to-bumper spacing (myHalfL + otherHalfL + safetyGap) and a lightweight
 *   2D frontal projected box vs rotated OBB check so vehicles brake cleanly before touching
 *   a turning, stopped, or U-turning bus or car.
 * - Gives priority to vehicles already inside the intersection box to clear it, and holds
 *   approaching vehicles outside the box when the exit lane is occupied.
 * - Uses strict total-order multi-vehicle priority (tier -> progress -> id) so 3-4 car
 *   intersection cycles cannot form.
 * - Prohibits "ghost mode" through another vehicle during stuckTimer/releaseTimer whenever
 *   physical OBB overlap is imminent (especially against a bus).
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
    waitTimer = 0,
    kind = "sedan",
    inTurn = false,
    inIntersection = undefined,
    distToIntersection = undefined,
    tier = undefined,
    id = undefined,
    signalState = null,
    reservationGranted = undefined,
    playerOnCrosswalk = false,
    streetId = null,
    edgeLen = null,
  } = {}
) {
  const fwdX = Math.sin(pose.rotY);
  const fwdZ = Math.cos(pose.rotY);
  const rightX = Math.cos(pose.rotY);
  const rightZ = -Math.sin(pose.rotY);
  const myHalfLen = getVehicleHalfLength(kind);
  const myHalfW = getVehicleHalfWidth(kind);

  let targetSpeed = inTurn ? baseSpeed * 0.68 : baseSpeed;
  const blockedByPlayer = false;
  let blockedByVehicle = false;
  let blockedBySignal = false;
  let imminentCollision = false;
  let courtesyYielding = false;
  let blockedByMovingCrossTraffic = false;
  let leadObstacle = null;
  const recordLeadObstacle = (gap, leadSpeed = 0, isVirtual = true, urgent = false) => {
    if (!Number.isFinite(gap)) return;
    const safeGap = Math.max(0, gap);
    if (!leadObstacle || safeGap < leadObstacle.gap) {
      leadObstacle = { gap: safeGap, leadSpeed: Math.max(0, leadSpeed), isVirtual, urgent };
    }
  };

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
            imminentCollision: false,
            courtesyYielding: false,
            blockedByMovingCrossTraffic: false,
            leadObstacle: { gap: Math.max(0, longDist - playerStopDist), leadSpeed: 0, isVirtual: true, urgent: true },
          };
        }
        recordLeadObstacle(longDist - playerStopDist, 0, true, true);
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
  const selfStreetId = streetId || selfVeh.streetId || null;
  const effStopLineDist = Number.isFinite(edgeLen) && edgeLen > 0 && edgeLen < 1.05
    ? Math.max(INTERSECTION_BOX_RADIUS + 0.06, Math.min(UNIVERSAL_STOP_LINE_DIST, edgeLen * 0.58))
    : UNIVERSAL_STOP_LINE_DIST;
  const selfReleaseTimer = Math.max(releaseTimer || 0, selfVeh.releaseTimer || 0);
  const selfWaitTimer = Math.max(waitTimer || 0, selfVeh.waitTimer || 0, stuckTimer || 0, selfVeh.stuckTimer || 0);
  const selfSpeed = Number.isFinite(selfVeh.curSpeed) ? selfVeh.curSpeed : 0;

  const selfMeta = {
    id: selfId,
    tier: selfTier,
    inTurn: Boolean(inTurn || selfVeh.inTurn),
    inIntersection: selfInIntersection,
    distToIntersection: selfDistToIntersection,
    releaseTimer: selfReleaseTimer,
  };

  // 1a-crosswalk) Pedestrian crosswalk respect (Fase 3):
  // When the player steps onto the crosswalk of the upcoming intersection, decelerate smoothly
  // and stop cleanly behind the white stop line (SIGNAL_STOP_LINE_DIST).
  if (
    playerOnCrosswalk &&
    !selfInIntersection &&
    selfDistToIntersection !== null &&
    selfDistToIntersection >= 0.42 &&
    selfDistToIntersection <= SIGNAL_SLOW_DIST
  ) {
    if (selfDistToIntersection <= SIGNAL_STOP_LINE_DIST) {
      return {
        targetSpeed: 0,
        blockedByPlayer: true,
        blockedByVehicle: false,
        blockedBySignal: false,
        isJamLeader: false,
        imminentCollision: false,
        courtesyYielding: false,
        blockedByMovingCrossTraffic: false,
        leadObstacle: { gap: 0, leadSpeed: 0, isVirtual: true, urgent: true },
      };
    }
    recordLeadObstacle(selfDistToIntersection - SIGNAL_STOP_LINE_DIST, 0, true, true);
    const cwRatio =
      (selfDistToIntersection - SIGNAL_STOP_LINE_DIST) /
      Math.max(0.01, SIGNAL_SLOW_DIST - SIGNAL_STOP_LINE_DIST);
    targetSpeed = Math.min(targetSpeed, baseSpeed * Math.max(0.14, cwRatio));
  }

  // 1b) Traffic signal control (never stops a vehicle already inside the intersection box or past the crosswalk)
  const pastStopLineClearing =
    selfInIntersection || (selfDistToIntersection !== null && selfDistToIntersection < 0.42);
  if (!pastStopLineClearing && (signalState === "red" || signalState === "yellow")) {
    if (selfDistToIntersection === null || selfDistToIntersection <= SIGNAL_STOP_LINE_DIST) {
      return {
        targetSpeed: 0,
        blockedByPlayer: false,
        blockedByVehicle: false,
        blockedBySignal: true,
        isJamLeader: false,
        imminentCollision: false,
        courtesyYielding: false,
        blockedByMovingCrossTraffic: false,
        leadObstacle: { gap: 0, leadSpeed: 0, isVirtual: true, urgent: false },
      };
    }
    if (selfDistToIntersection <= SIGNAL_SLOW_DIST) {
      recordLeadObstacle(selfDistToIntersection - SIGNAL_STOP_LINE_DIST, 0, true, false);
      const ratio =
        (selfDistToIntersection - SIGNAL_STOP_LINE_DIST) /
        Math.max(0.01, SIGNAL_SLOW_DIST - SIGNAL_STOP_LINE_DIST);
      targetSpeed = Math.min(targetSpeed, baseSpeed * Math.max(0.18, ratio));
      blockedBySignal = true;
    }
  }

  // 1c) Intersection Reservation Manager hold (Fase 1):
  // If the upcoming junction denied passage (conflicting reservation or exit lane blocked by backpressure),
  // decelerate smoothly and wait behind UNIVERSAL_STOP_LINE_DIST without invading the box.
  // When a mutual static standoff persists past STUCK_RELEASE_THRESHOLD, elect the single highest-priority
  // vehicle as jam leader so it receives a release window and drains the junction cleanly.
  if (
    !selfInIntersection &&
    selfReleaseTimer <= 0 &&
    reservationGranted === false &&
    selfDistToIntersection !== null &&
    selfDistToIntersection >= 0.42
  ) {
    const resApproachZone = 0.58 * speedScale;
    if (selfDistToIntersection <= effStopLineDist) {
      let resIsJamLeader = selfWaitTimer > STUCK_RELEASE_THRESHOLD;
      if (resIsJamLeader && Array.isArray(vehicles)) {
        for (let k = 0; k < vehicles.length; k++) {
          if (k === vIndex) continue;
          const ov = vehicles[k];
          if (!ov) continue;
          if (Math.hypot(ov.posX - pose.x, ov.posZ - pose.z) > 2.2) continue;
          const oSpeed = Number.isFinite(ov.curSpeed) ? ov.curSpeed : 0;
          if (oSpeed >= 0.14) continue;
          const oMeta = {
            id: Number.isFinite(ov.id) ? ov.id : k,
            tier: Number.isFinite(ov.tier) ? ov.tier : 4,
            inTurn: Boolean(ov.inTurn),
            inIntersection: Boolean(ov.inIntersection ?? ov.inTurn),
            distToIntersection: Number.isFinite(ov.distToIntersection) ? ov.distToIntersection : null,
            releaseTimer: ov.releaseTimer || 0,
          };
          if (compareVehiclePriority(oMeta, selfMeta) < 0) {
            resIsJamLeader = false;
            break;
          }
        }
      }
      return {
        targetSpeed: 0,
        blockedByPlayer: false,
        blockedByVehicle: true,
        blockedBySignal: false,
        isJamLeader: resIsJamLeader,
        imminentCollision: false,
        courtesyYielding: false,
        blockedByMovingCrossTraffic: false,
        leadObstacle: { gap: 0, leadSpeed: 0, isVirtual: true, urgent: false },
      };
    }
    if (selfDistToIntersection <= effStopLineDist + resApproachZone) {
      recordLeadObstacle(selfDistToIntersection - effStopLineDist, 0, true, false);
      const rT = Math.max(
        0,
        Math.min(1, (selfDistToIntersection - effStopLineDist) / resApproachZone)
      );
      const smoothR = rT * rT * (3 - 2 * rT);
      targetSpeed = Math.min(targetSpeed, baseSpeed * Math.max(0.08, smoothR));
    }
  }

  // 2) Heading-aware, bumper-to-bumper & 2D frontal-OBB vehicle spacing + acyclic tie-breaking
  const isLarge = kind === "bus" || kind === "truck";
  const sameLaneWidth = isLarge ? 0.22 : 0.18;
  const crossLaneWidth = isLarge ? 0.38 : 0.32;
  const baseScanGap = Math.max(1.25 + myHalfLen, 0.90 + myHalfLen + baseSpeed * 0.62);
  const followZone = 0.85 * speedScale;
  const crossApproachZone = 0.55 * speedScale;
  const crossBuffer = 0.14 + speedExcess * 0.18;

  const smoothstep01 = (t) => {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
  };

  let rearQueueChecked = false;
  let rearQueueBlocked = false;
  const hasRearQueueOrBusInIntersection = () => {
    if (rearQueueChecked) return rearQueueBlocked;
    rearQueueChecked = true;
    let followersBehind = 0;
    for (let k = 0; k < vehicles.length; k++) {
      if (k === vIndex) continue;
      const bv = vehicles[k];
      if (!bv) continue;
      const bx = bv.posX - pose.x;
      const bz = bv.posZ - pose.z;
      const bAlong = bx * fwdX + bz * fwdZ;
      if (bAlong >= -0.05 || bAlong < -1.85) continue;
      const bLat = Math.abs(bx * rightX + bz * rightZ);
      if (bLat > sameLaneWidth + 0.12) continue;
      const bFwdX = Math.sin(bv.rotY);
      const bFwdZ = Math.cos(bv.rotY);
      if (fwdX * bFwdX + fwdZ * bFwdZ < 0.50) continue;
      const bInIntersection = Boolean(bv.inIntersection ?? bv.inTurn);
      const bSpeed = Number.isFinite(bv.curSpeed) ? bv.curSpeed : 0;
      // Never block LA PERI inside an intersection or trap a vehicle inside a crossing behind us
      if ((bv.kind === "bus" && bInIntersection) || (bInIntersection && bAlong > -1.35)) {
        rearQueueBlocked = true;
        return true;
      }
      if (bAlong > -1.45) {
        followersBehind++;
        if (followersBehind >= 2 || bSpeed < 0.25) {
          rearQueueBlocked = true;
          return true;
        }
      }
    }
    return false;
  };

  const selfBodyObb = {
    x: pose.x,
    z: pose.z,
    fwdX,
    fwdZ,
    rightX,
    rightZ,
    halfL: myHalfLen,
    halfW: myHalfW,
  };

  let hasSameLaneBlockerAhead = false;
  let hasImminentPhysicalOverlap = false;
  let hasHigherPriorityStuckPeer = false;

  for (let j = 0; j < vehicles.length; j++) {
    if (j === vIndex) continue;
    const other = vehicles[j];
    const otherHalfLen = getVehicleHalfLength(other.kind);
    const otherHalfW = getVehicleHalfWidth(other.kind);
    const involvesBus = kind === "bus" || other.kind === "bus";
    const isBusPair = kind === "bus" && other.kind === "bus";
    const ox = other.posX - pose.x;
    const oz = other.posZ - pose.z;
    const gap = Math.hypot(ox, oz);
    const pairScanGap = baseScanGap + otherHalfLen + (isBusPair ? 0.45 : involvesBus ? 0.18 : 0);
    if (gap <= 0.001 || gap >= pairScanGap + 0.25) continue;

    const otherInTurn = Boolean(other.inTurn);
    const otherAtBusStop = Boolean(other.atBusStop);
    const otherInIntersection = Boolean(other.inIntersection ?? otherInTurn);
    const busTurnaroundConflict =
      isBusPair && (inTurn || selfInIntersection || otherInTurn || otherInIntersection);
    const otherTier = Number.isFinite(other.tier) ? other.tier : 4;
    const otherMeta = {
      id: Number.isFinite(other.id) ? other.id : j,
      tier: otherTier,
      inTurn: otherInTurn,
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

    if (gap >= pairScanGap) continue;

    const along = ox * fwdX + oz * fwdZ;
    const lat = Math.abs(ox * rightX + oz * rightZ);
    const otherFwdX = Math.sin(other.rotY);
    const otherFwdZ = Math.cos(other.rotY);
    const otherRightX = Math.cos(other.rotY);
    const otherRightZ = -Math.sin(other.rotY);
    const headingDot = fwdX * otherFwdX + fwdZ * otherFwdZ;
    const safetyGap = (involvesBus ? 0.22 : 0.17) + speedExcess * 0.09;
    const stopGap = myHalfLen + otherHalfLen + safetyGap;
    const otherSpeed = Number.isFinite(other.curSpeed) ? other.curSpeed : 0;
    const otherWaitTimer = Math.max(other.waitTimer || 0, other.stuckTimer || 0);

    // 2a) Lightweight 2D frontal projected box vs rotated OBB check:
    // Detects any vehicle (especially a turning, U-turning, or bus-stop bus) intruding
    // directly in front of our nose before bumper/flank contact can occur.
    const otherObb = {
      x: other.posX,
      z: other.posZ,
      fwdX: otherFwdX,
      fwdZ: otherFwdZ,
      rightX: otherRightX,
      rightZ: otherRightZ,
      halfL: otherHalfLen,
      halfW: otherHalfW,
    };

    const frontStopProbeLen = involvesBus
      ? 0.22 + (otherInTurn || otherAtBusStop ? 0.05 : 0) + Math.min(0.08, selfSpeed * 0.06)
      : 0.12 + (otherInTurn ? 0.04 : 0);
    const frontStopBox = {
      x: pose.x + fwdX * (myHalfLen + frontStopProbeLen * 0.5),
      z: pose.z + fwdZ * (myHalfLen + frontStopProbeLen * 0.5),
      fwdX,
      fwdZ,
      rightX,
      rightZ,
      halfL: frontStopProbeLen * 0.5,
      halfW: myHalfW + (involvesBus ? 0.025 : 0.005),
    };

    const bodyAlreadyOverlapping = along > -0.02 && testObbOverlap2D(selfBodyObb, otherObb);
    const frontStopHit = testObbOverlap2D(frontStopBox, otherObb);

    // For non-bus exact head-on tie-breaks or narrow-space standoffs where bodies do not overlap:
    // - A vehicle already inside an intersection has absolute priority to exit against an outside car.
    // - A single deterministic leader with active releaseTimer/stuckTimer clears while the peer waits still.
    // - For ANY bus, bus-stop vehicle, same-lane car, or actual body overlap, brake immediately with zero ghosting!
    const isNonBusHeadOnTieBreak =
      !involvesBus && !otherInTurn && !otherAtBusStop && headingDot < -0.35 && !bodyAlreadyOverlapping;
    const isNonBusIntersectionExit =
      !involvesBus && !otherAtBusStop && selfInIntersection && !otherInIntersection && headingDot <= 0.35 && !bodyAlreadyOverlapping;
    const isDifferentStreetAcuteMerge = Boolean(
      headingDot > 0.35 && selfStreetId && other.streetId && selfStreetId !== other.streetId
    );
    const isNarrowOrIntersectionConflict =
      headingDot <= 0.35 || isDifferentStreetAcuteMerge || selfInIntersection || otherInIntersection || inTurn || otherInTurn;
    const isStaticStandoff =
      !otherAtBusStop &&
      isNarrowOrIntersectionConflict &&
      otherSpeed < 0.12 &&
      (selfSpeed < 0.12 || !bodyAlreadyOverlapping);
    // Once the single deterministic leader receives releaseTimer (or crosses STUCK_RELEASE_THRESHOLD),
    // keep clearing continuously even as selfSpeed accelerates past 0.12 u/s while the peer waits still.
    // Never ghosts through a bus parked at a bus stop or a moving vehicle.
    const isLeaderClearingDeadlock =
      !otherAtBusStop &&
      isNarrowOrIntersectionConflict &&
      otherSpeed < 0.12 &&
      iHavePriority &&
      (selfReleaseTimer > 0 || stuckTimer > STUCK_RELEASE_THRESHOLD);
    const isAcuteMergePriorityPass =
      isDifferentStreetAcuteMerge && !otherAtBusStop && iHavePriority && !bodyAlreadyOverlapping && otherSpeed < 0.12;
    const isBusClearingTurnaround =
      isBusPair && selfInIntersection && !otherInIntersection && !bodyAlreadyOverlapping;

    if (
      (bodyAlreadyOverlapping && !isLeaderClearingDeadlock) ||
      (frontStopHit &&
        !isNonBusHeadOnTieBreak &&
        !isNonBusIntersectionExit &&
        !isAcuteMergePriorityPass &&
        !isBusClearingTurnaround &&
        !isLeaderClearingDeadlock)
    ) {
      if (along > -0.02 || frontStopHit) {
        if (isStaticStandoff && !(involvesBus && (selfSpeed >= 0.12 || otherSpeed >= 0.12))) {
          // Yield cleanly in static standoff without resetting stuckTimer so deterministic leader can clear
          targetSpeed = 0;
          blockedByVehicle = true;
          continue;
        }
        hasImminentPhysicalOverlap = true;
        imminentCollision = true;
        if (headingDot > 0.35 || otherAtBusStop) {
          hasSameLaneBlockerAhead = true;
        }
        targetSpeed = 0;
        blockedByVehicle = true;
        continue;
      }
    }

    // Gradual frontal slowdown probe ahead of the hard-stop zone so cars decelerate smoothly behind/beside a bus
    if (
      !isNonBusHeadOnTieBreak &&
      !isNonBusIntersectionExit &&
      !isAcuteMergePriorityPass &&
      !isLeaderClearingDeadlock &&
      !isBusClearingTurnaround &&
      along > 0 &&
      (headingDot > 0.35 || involvesBus || !iHavePriority || otherInIntersection)
    ) {
      const slowProbeLen = frontStopProbeLen + (involvesBus ? 0.50 : 0.36) * speedScale;
      const frontSlowBox = {
        x: pose.x + fwdX * (myHalfLen + slowProbeLen * 0.5),
        z: pose.z + fwdZ * (myHalfLen + slowProbeLen * 0.5),
        fwdX,
        fwdZ,
        rightX,
        rightZ,
        halfL: slowProbeLen * 0.5,
        halfW: myHalfW + (involvesBus ? 0.028 : 0.018),
      };
      if (testObbOverlap2D(frontSlowBox, otherObb)) {
        const bumperDist = Math.max(0, gap - myHalfLen - otherHalfLen);
        const blend = smoothstep01(bumperDist / Math.max(0.08, slowProbeLen));
        const baseFloor = Math.max(0.08, otherSpeed * 0.85);
        const slowCap = baseFloor + (baseSpeed - baseFloor) * blend;
        targetSpeed = Math.min(targetSpeed, slowCap);
      }
    }

    if (along <= 0.04) continue; // Behind or strictly alongside us

    // Account for the other vehicle's real projected lateral half-extent (crucial for long buses!)
    const otherProjLat =
      otherHalfLen * Math.abs(otherFwdX * rightX + otherFwdZ * rightZ) +
      otherHalfW * Math.abs(otherRightX * rightX + otherRightZ * rightZ);
    const effSameLaneWidth = Math.max(sameLaneWidth, myHalfW + otherProjLat + 0.04);
    const effCrossLaneWidth = Math.max(crossLaneWidth, myHalfW + otherProjLat + 0.14);

    if (headingDot > 0.35 && !isDifferentStreetAcuteMerge) {
      // Case A: Same-direction vehicle ahead in our lane corridor (same street)
      if (lat > effSameLaneWidth) continue;
      const minPhysGap = myHalfLen + otherHalfLen + (involvesBus ? 0.18 : 0.10);
      if (along <= stopGap) {
        if (isLeaderClearingDeadlock) {
          continue;
        }
        if (otherSpeed > 0.18 && along > minPhysGap + 0.02 && !otherAtBusStop) {
          // Smooth launch as the lead car starts pulling away with positive clearance
          const launchT = smoothstep01((along - minPhysGap) / Math.max(0.04, stopGap - minPhysGap));
          const launchCap = Math.min(otherSpeed * 0.65, baseSpeed * (0.14 + 0.30 * launchT));
          targetSpeed = Math.min(targetSpeed, launchCap);
        } else {
          hasSameLaneBlockerAhead = true;
          if (along <= minPhysGap && !(isStaticStandoff && selfSpeed < 0.12 && otherSpeed < 0.12)) {
            hasImminentPhysicalOverlap = true;
            imminentCollision = true;
          }
          targetSpeed = 0;
          blockedByVehicle = true;
        }
      } else if (
        !selfInIntersection &&
        selfDistToIntersection !== null &&
        selfDistToIntersection <= UNIVERSAL_STOP_LINE_DIST + 0.50 &&
        otherSpeed < 0.18 &&
        along <= selfDistToIntersection + INTERSECTION_BOX_RADIUS + myHalfLen + otherHalfLen + 0.36
      ) {
        // Don't block the box: decelerate smoothly and wait behind UNIVERSAL_STOP_LINE_DIST when exit lane is occupied
        if (selfDistToIntersection <= UNIVERSAL_STOP_LINE_DIST) {
          hasSameLaneBlockerAhead = true;
          targetSpeed = 0;
          blockedByVehicle = true;
        } else {
          const boxT = smoothstep01((selfDistToIntersection - UNIVERSAL_STOP_LINE_DIST) / 0.50);
          targetSpeed = Math.min(targetSpeed, baseSpeed * Math.max(0.08, boxT));
        }
      } else if (along < stopGap + followZone) {
        // Progressive deceleration zone (anticipation + comfortable stop buffer)
        recordLeadObstacle(along - myHalfLen - otherHalfLen, otherSpeed, false, false);
        const blend = smoothstep01((along - stopGap) / followZone);
        const matchSpeed = Math.max(0.08, otherSpeed * 0.92);
        const followCap = matchSpeed + (baseSpeed - matchSpeed) * blend;
        targetSpeed = Math.min(targetSpeed, followCap);
      }
    } else if (headingDot >= -0.35 || isDifferentStreetAcuteMerge) {
      // Case B: Crossing / merging vehicle at an intersection, T-junction, Y-merge (e.g. Ruta 207 x Diag. 66), or bus turnaround
      const effectiveCrossLaneWidth = busTurnaroundConflict ? 0.78 : effCrossLaneWidth;
      const effectiveCrossBuffer = busTurnaroundConflict
        ? crossBuffer + 0.34
        : (otherInIntersection && !selfInIntersection ? crossBuffer + 0.14 : crossBuffer);
      const hardCrossStop = stopGap + effectiveCrossBuffer;
      const courtesyScanDist = hardCrossStop + 0.95;

      // Courtesy ("uno y uno"): arterial vehicle (tier 1-2) approaching at safe distance yields briefly
      // to a secondary vehicle (tier 3-4) that has waited > 2.5s to cross/merge, without blocking LA PERI or creating a jam
      if (
        selfTier <= 2 &&
        !selfInIntersection &&
        !inTurn &&
        otherTier >= 3 &&
        !otherInIntersection &&
        !other.blockedByPlayer &&
        otherWaitTimer > COURTESY_WAIT_THRESHOLD &&
        otherSpeed < 0.15 &&
        (stuckTimer || 0) < 1.8 &&
        lat <= effectiveCrossLaneWidth + 0.32 &&
        along <= courtesyScanDist
      ) {
        const minSafeCourtesyAlong = stopGap + (kind === "bus" ? 0.28 : 0.10);
        const outsideBox =
          selfDistToIntersection === null || selfDistToIntersection >= INTERSECTION_BOX_RADIUS + 0.06;
        // Verify waiting secondary car is actually facing toward our lane path (not driving away)
        const toPathX = (pose.x + fwdX * along) - other.posX;
        const toPathZ = (pose.z + fwdZ * along) - other.posZ;
        const toPathLen = Math.hypot(toPathX, toPathZ);
        const otherFacingCross =
          toPathLen < 0.08 || (toPathX * otherFwdX + toPathZ * otherFwdZ) / toPathLen > 0.15;

        if (along > minSafeCourtesyAlong && outsideBox && otherFacingCross && !hasRearQueueOrBusInIntersection()) {
          courtesyYielding = true;
          const yieldStopDist = stopGap + 0.18;
          if (along <= yieldStopDist) {
            targetSpeed = 0;
            blockedByVehicle = true;
          } else {
            const cT = smoothstep01((along - yieldStopDist) / Math.max(0.15, courtesyScanDist - yieldStopDist));
            targetSpeed = Math.min(targetSpeed, baseSpeed * cT * 0.72);
          }
          continue;
        }
      }

      // Universal stop-line hold: if we are approaching a junction (!selfInIntersection) and must yield,
      // stop cleanly behind UNIVERSAL_STOP_LINE_DIST so we never encroach on a turning vehicle's arc.
      const applyUniversalStopLineYield = (movingCross = false) => {
        if (!selfInIntersection && selfDistToIntersection !== null) {
          if (selfDistToIntersection <= UNIVERSAL_STOP_LINE_DIST) {
            targetSpeed = 0;
            blockedByVehicle = true;
            if (movingCross) blockedByMovingCrossTraffic = true;
            return;
          }
          if (selfDistToIntersection <= UNIVERSAL_STOP_LINE_DIST + crossApproachZone) {
            const lineT = smoothstep01(
              (selfDistToIntersection - UNIVERSAL_STOP_LINE_DIST) / crossApproachZone
            );
            targetSpeed = Math.min(targetSpeed, baseSpeed * Math.max(0.08, lineT));
            return;
          }
        }
        if (along <= hardCrossStop) {
          targetSpeed = 0;
          blockedByVehicle = true;
          if (movingCross) blockedByMovingCrossTraffic = true;
        } else {
          const approachT = smoothstep01((along - hardCrossStop) / crossApproachZone);
          targetSpeed = Math.min(targetSpeed, baseSpeed * Math.max(0.08, approachT));
        }
      };

      const crossScanLimit = Math.max(
        hardCrossStop + crossApproachZone,
        (!selfInIntersection && (otherInIntersection || otherInTurn) ? UNIVERSAL_STOP_LINE_DIST + crossApproachZone + 0.25 : 0)
      );
      if (lat > effectiveCrossLaneWidth + (otherInTurn ? 0.16 : 0) || along > crossScanLimit) continue;

      if (selfInIntersection && !otherInIntersection) {
        // Absolute priority to clear the intersection/turnaround box (frontal OBB check above already guards physical overlap)
        continue;
      }
      if (!selfInIntersection && (otherInIntersection || otherInTurn)) {
        // Never invade the box or a turning vehicle's arc: wait behind the universal stop line!
        applyUniversalStopLineYield(false);
        continue;
      }
      if (otherMeta.releaseTimer > 0) {
        // Conflicting peer holds the single deterministic release window: wait still until it clears
        applyUniversalStopLineYield(false);
        continue;
      }
      if (selfReleaseTimer > 0 && iHavePriority) {
        continue;
      }

      // Secondary vehicle (tier 3-4) waiting > 2.5s accepts courtesy when the approaching arterial car is yielding safely
      if (
        selfTier >= 3 &&
        !selfInIntersection &&
        selfWaitTimer > COURTESY_WAIT_THRESHOLD &&
        otherTier <= 2 &&
        !otherInIntersection &&
        !other.blockedByPlayer &&
        (other.courtesyYielding || (gap > stopGap + 0.28 && otherSpeed < 0.30))
      ) {
        continue;
      }

      // Same intersection state: strict acyclic priority (inTurn -> inIntersection -> tier -> progress -> id),
      // plus courtesy yield only when stopped and the other car is already cruising freely
      const otherCruisingFreely =
        otherSpeed > 0.38 && (other.stuckTimer || 0) < 0.4 && selfSpeed < 0.08;
      if (!iHavePriority || otherCruisingFreely) {
        applyUniversalStopLineYield(otherSpeed > 0.25);
      }
    } else {
      // Case C: Oncoming / opposite-direction vehicle
      // Never lock on straight opposite lanes (residential 0.25, arterial 0.38+),
      // but guard bus-vs-bus and turning-vehicle head-on overlap inside intersection/turnaround arcs.
      const oncomingLatLimit = busTurnaroundConflict
        ? 0.36
        : ((involvesBus || otherInTurn || inTurn) ? myHalfW + otherProjLat + 0.08 : 0.145);
      const oncomingAlongLimit =
        stopGap + (busTurnaroundConflict ? 0.34 : (otherInTurn && !selfInIntersection ? 0.45 : 0.08));
      if (lat >= oncomingLatLimit || along > oncomingAlongLimit) continue;
      if (busTurnaroundConflict || otherInTurn || inTurn) {
        if (selfInIntersection && !otherInIntersection) continue;
        if (!selfInIntersection && (otherInIntersection || otherInTurn)) {
          if (selfDistToIntersection === null || selfDistToIntersection <= UNIVERSAL_STOP_LINE_DIST) {
            targetSpeed = 0;
            blockedByVehicle = true;
          } else {
            const lineT = smoothstep01((selfDistToIntersection - UNIVERSAL_STOP_LINE_DIST) / 0.45);
            targetSpeed = Math.min(targetSpeed, baseSpeed * Math.max(0.08, lineT));
          }
          continue;
        }
      }
      // Conflicting peer holds the single deterministic release window: wait still until it clears
      if (otherMeta.releaseTimer > 0) {
        targetSpeed = 0;
        blockedByVehicle = true;
        continue;
      }
      // Rare exact head-on bottleneck inside tight U-turn/turn arc: strict priority tie-break
      if (selfReleaseTimer > 0 && iHavePriority) continue;
      if (!iHavePriority) {
        targetSpeed = 0;
        blockedByVehicle = true;
      }
    }
  }

  // 3) Real jam-leader drainage: only the single deterministic jam leader receives a release window
  // (NEVER when blocked by the player, and NEVER allowing ghosting through imminent physical overlap)
  const isJamLeader =
    !blockedByPlayer &&
    !hasSameLaneBlockerAhead &&
    !hasImminentPhysicalOverlap &&
    !hasHigherPriorityStuckPeer &&
    !courtesyYielding &&
    !blockedByMovingCrossTraffic;

  const releaseActive =
    !blockedByPlayer &&
    !hasImminentPhysicalOverlap &&
    !courtesyYielding &&
    (selfReleaseTimer > 0 || (stuckTimer > STUCK_RELEASE_THRESHOLD && isJamLeader));

  if (releaseActive) {
    targetSpeed = Math.max(targetSpeed, baseSpeed * 0.58);
    blockedByVehicle = false;
  }

  return {
    targetSpeed,
    blockedByPlayer,
    blockedByVehicle,
    blockedBySignal,
    isJamLeader,
    imminentCollision,
    courtesyYielding,
    blockedByMovingCrossTraffic,
    leadObstacle,
  };
}

function findBusPathOnStreets(graph, startNodeId, targetNodeId, allowedStreets) {
  if (startNodeId === null || startNodeId === undefined || targetNodeId === null || targetNodeId === undefined) {
    return null;
  }
  if (startNodeId === targetNodeId) return [];
  const visited = new Set([startNodeId]);
  const parentEdge = new Map();
  const queue = [startNodeId];
  while (queue.length > 0) {
    const nid = queue.shift();
    const node = graph.nodes[nid];
    if (!node) continue;
    for (const eid of node.outEdges) {
      const e = graph.edges[eid];
      if (!e || !e.allowBus) continue;
      if (allowedStreets && !allowedStreets.has(e.streetId)) continue;
      if (visited.has(e.to)) continue;
      visited.add(e.to);
      parentEdge.set(e.to, e);
      if (e.to === targetNodeId) {
        const path = [];
        let cur = targetNodeId;
        while (cur !== startNodeId) {
          const pe = parentEdge.get(cur);
          if (!pe) return null;
          path.push(pe);
          cur = pe.from;
        }
        return path.reverse();
      }
      queue.push(e.to);
    }
  }
  return null;
}

/**
 * Build the two opposite deterministic closed perimeter routes for "LA PERI"
 * (clockwise & counter-clockwise), connecting Vía 207 <-> Av. 60 <-> Bulevar C. 39
 * (up to the north end turnaround, back down past Parque El Bosque) <-> Av. 68 East
 * <-> Vía 207 (south to Peri San Antonio) — excluding Parque Okayama (av66_okayama),
 * Los Dorados, AV11_TRIBUTARY_BRIDGE, Calle Damas, and any tier-4 street.
 */
export function buildLaPeriRoutes(graph) {
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    return { clockwise: [], counterClockwise: [] };
  }

  const findJunctionNode = (streetA, streetB) => {
    for (const n of graph.nodes) {
      const sts = new Set();
      for (const eid of n.inEdges) {
        const e = graph.edges[eid];
        if (e && e.allowBus) sts.add(e.streetId);
      }
      for (const eid of n.outEdges) {
        const e = graph.edges[eid];
        if (e && e.allowBus) sts.add(e.streetId);
      }
      if (sts.has(streetA) && sts.has(streetB)) return n.id;
    }
    return null;
  };

  const nodeBlvdAv60 = findJunctionNode("bulevar_c39", "av60_east");
  const nodeBlvdAv68 = findJunctionNode("bulevar_c39", "av68_east");
  const nodeR207Av68 = findJunctionNode("ruta_207", "av68_east");
  const nodeR207Av60 = findJunctionNode("ruta_207", "av60_east");

  // North turnaround at the northernmost allowBus node on Bulevar C. 39 (north edge of the map)
  let nodeBlvdNorth = null;
  let minNorthZ = Infinity;
  for (const e of graph.edges) {
    if (!e.allowBus || e.streetId !== "bulevar_c39") continue;
    for (const nid of [e.from, e.to]) {
      const n = graph.nodes[nid];
      if (n && n.z < minNorthZ) {
        minNorthZ = n.z;
        nodeBlvdNorth = nid;
      }
    }
  }

  // South turnaround on Ruta 207 right at Peri San Antonio (southernmost allowBus node)
  let nodePeriSouth = null;
  let maxPeriZ = -Infinity;
  for (const e of graph.edges) {
    if (!e.allowBus || e.streetId !== "ruta_207") continue;
    for (const nid of [e.from, e.to]) {
      const n = graph.nodes[nid];
      if (n && n.z > maxPeriZ) {
        maxPeriZ = n.z;
        nodePeriSouth = nid;
      }
    }
  }

  if (
    nodeBlvdAv60 === null ||
    nodeBlvdAv68 === null ||
    nodeR207Av68 === null ||
    nodeR207Av60 === null ||
    nodeBlvdNorth === null ||
    nodePeriSouth === null
  ) {
    return { clockwise: [], counterClockwise: [] };
  }

  const stitchLegs = (legs) => {
    const out = [];
    for (const [fromId, toId, streetId] of legs) {
      const seg = findBusPathOnStreets(graph, fromId, toId, new Set([streetId]));
      if (!seg || seg.length === 0) return [];
      out.push(...seg);
    }
    return out;
  };

  // Clockwise: Vía 207 (N) -> Av. 60 (W) -> Bulevar C. 39 (N to north end, U-turn, S past Parque El Bosque)
  //            -> Av. 68 East (E) -> Vía 207 (S to Peri San Antonio, U-turn)
  const clockwise = stitchLegs([
    [nodeBlvdNorth, nodeBlvdAv68, "bulevar_c39"],
    [nodeBlvdAv68, nodeR207Av68, "av68_east"],
    [nodeR207Av68, nodePeriSouth, "ruta_207"],
    [nodePeriSouth, nodeR207Av60, "ruta_207"],
    [nodeR207Av60, nodeBlvdAv60, "av60_east"],
    [nodeBlvdAv60, nodeBlvdNorth, "bulevar_c39"],
  ]);

  // Counter-clockwise: opposite direction around the exact same outer perimeter ring
  const counterClockwise = stitchLegs([
    [nodeR207Av60, nodePeriSouth, "ruta_207"],
    [nodePeriSouth, nodeR207Av68, "ruta_207"],
    [nodeR207Av68, nodeBlvdAv68, "av68_east"],
    [nodeBlvdAv68, nodeBlvdNorth, "bulevar_c39"],
    [nodeBlvdNorth, nodeBlvdAv60, "bulevar_c39"],
    [nodeBlvdAv60, nodeR207Av60, "av60_east"],
  ]);

  return { clockwise, counterClockwise };
}

/**
 * Returns true if `nodeId` connects at least 2 distinct streets (a real intersection/T-junction),
 * and false for single-street terminal turnaround nodes (such as Peri San Antonio or Bulevar North).
 */
export function isMultiStreetJunction(graph, nodeId) {
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) return false;
  const node = graph.nodes[nodeId];
  if (!node) return false;
  const streets = new Set();
  for (const eid of node.inEdges) {
    const e = graph.edges[eid];
    if (e) streets.add(e.streetId);
  }
  for (const eid of node.outEdges) {
    const e = graph.edges[eid];
    if (e) streets.add(e.streetId);
  }
  return streets.size >= 2;
}

/**
 * Pure bus-stop deceleration and brief dwell controller for "LA PERI".
 * Smoothly slows down as the bus approaches any matching shelter along its street,
 * pauses briefly for boarding (BUS_STOP_DWELL_S), then applies a per-stop cooldown.
 */
export function evaluateBusStopControl(
  pose,
  streetId,
  cruiseSpeed,
  state = {},
  dt = 0,
  stops = LA_PERI_BUS_STOPS,
  { distToIntersection = Infinity, distFromIntersection = Infinity } = {}
) {
  if (!state.cooldowns) state.cooldowns = {};
  if (dt > 0) {
    for (const sid of Object.keys(state.cooldowns)) {
      state.cooldowns[sid] = Math.max(0, state.cooldowns[sid] - dt);
    }
  }

  if ((state.dwellTimer || 0) > 0) {
    state.dwellTimer = Math.max(0, state.dwellTimer - dt);
    const activeId = state.activeStopId || null;
    if (state.dwellTimer === 0 && activeId) {
      state.cooldowns[activeId] = BUS_STOP_COOLDOWN_S;
      state.activeStopId = null;
    }
    return {
      targetSpeed: 0,
      atStop: true,
      approachingStop: false,
      stopId: activeId,
      curbPullOffset: BUS_STOP_CURB_PULL_OFFSET,
    };
  }

  if (!pose || !streetId || !Array.isArray(stops)) {
    return { targetSpeed: cruiseSpeed, atStop: false, approachingStop: false, stopId: null, curbPullOffset: 0 };
  }

  // Turn-zone guard: never initiate a stop right inside an intersection or turn transition zone
  if (distToIntersection < 0.72 || distFromIntersection < 0.55) {
    return { targetSpeed: cruiseSpeed, atStop: false, approachingStop: false, stopId: null, curbPullOffset: 0 };
  }

  const fwdX = Math.sin(pose.rotY);
  const fwdZ = Math.cos(pose.rotY);
  const rightX = Math.cos(pose.rotY);
  const rightZ = -Math.sin(pose.rotY);

  let bestSpeed = cruiseSpeed;
  let approachingStop = false;
  let matchedStopId = null;
  let bestCurbPull = 0;

  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i];
    if (!stop || stop.streetId !== streetId) continue;
    if ((state.cooldowns[stop.id] || 0) > 0) continue;

    const dx = stop.x - pose.x;
    const dz = stop.z - pose.z;
    const lat = Math.abs(dx * rightX + dz * rightZ);
    if (lat > 1.25) continue;

    const along = dx * fwdX + dz * fwdZ;
    if (along >= -0.18 && along <= BUS_STOP_TRIGGER_DIST) {
      state.activeStopId = stop.id;
      state.dwellTimer = BUS_STOP_DWELL_S;
      return {
        targetSpeed: 0,
        atStop: true,
        approachingStop: false,
        stopId: stop.id,
        curbPullOffset: BUS_STOP_CURB_PULL_OFFSET,
      };
    }
    if (along > BUS_STOP_TRIGGER_DIST && along <= BUS_STOP_APPROACH_DIST) {
      const ratio =
        (along - BUS_STOP_TRIGGER_DIST) /
        Math.max(0.01, BUS_STOP_APPROACH_DIST - BUS_STOP_TRIGGER_DIST);
      const capped = cruiseSpeed * Math.max(0.22, ratio);
      if (capped < bestSpeed) {
        bestSpeed = capped;
        approachingStop = true;
        matchedStopId = stop.id;
        bestCurbPull = BUS_STOP_CURB_PULL_OFFSET * (1 - ratio);
      }
    }
  }

  return {
    targetSpeed: bestSpeed,
    atStop: false,
    approachingStop,
    stopId: matchedStopId,
    curbPullOffset: bestCurbPull,
  };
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

  // 1) Guarantee 2 clean arterial "LA PERI" buses on opposite deterministic peripheral loops
  const laPeriRoutes = buildLaPeriRoutes(graph);
  const busSpecs = [
    {
      route: laPeriRoutes.clockwise,
      preferredStreet: "bulevar_c39",
      preferredEdgeMatch: (e) =>
        e.streetId === "bulevar_c39" &&
        e.direction === "fwd" &&
        e.totalLen >= 1.2 &&
        e.pts.some((p) => p.z >= -2.5 && p.z <= 0.5),
      fallbackPool: graph.edges.filter((e) => e.streetId === "bulevar_c39" && e.allowBus && e.totalLen >= 1.2),
      directionLabel: "clockwise",
    },
    {
      route: laPeriRoutes.counterClockwise,
      preferredStreet: "ruta_207",
      preferredEdgeMatch: (e) => e.streetId === "ruta_207" && e.totalLen >= 1.2,
      fallbackPool: edgesByTier[1].filter((e) => e.allowBus),
      directionLabel: "counterClockwise",
    },
  ];
  let busesPlaced = 0;
  for (const spec of busSpecs) {
    if (fleet.length >= totalVehicles) break;
    let routeIndex = -1;
    let chosenEdge = null;
    if (spec.route.length > 0) {
      routeIndex = spec.preferredEdgeMatch
        ? spec.route.findIndex(spec.preferredEdgeMatch)
        : -1;
      if (routeIndex < 0) {
        routeIndex = spec.route.findIndex((e) => e.streetId === spec.preferredStreet && e.totalLen >= 1.2);
      }
      if (routeIndex < 0) routeIndex = 0;
      chosenEdge = spec.route[routeIndex];
    } else if (spec.fallbackPool.length > 0) {
      chosenEdge = spec.fallbackPool[Math.floor(rng() * spec.fallbackPool.length)];
    }
    if (!chosenEdge) continue;
    const startDist = (0.25 + rng() * 0.5) * chosenEdge.totalLen;
    usedEdges.add(chosenEdge.id);
    recordSpawn(chosenEdge, startDist);
    const busSpeed = 1.30 + rng() * 0.08; // Arterial bus cruise: 1.30–1.38 u/s
    fleet.push({
      edge: chosenEdge,
      routeEdges: spec.route.length > 0 ? spec.route : null,
      routeIndex: routeIndex >= 0 ? routeIndex : 0,
      routeDirection: spec.directionLabel,
      kind: "bus",
      routeName: LA_PERI_ROUTE_NAME,
      color: BUS_COLORS[busesPlaced % BUS_COLORS.length],
      localSpeed: busSpeed,
      speed: computeEdgeCruiseSpeed(busSpeed, chosenEdge.tier, true),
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
