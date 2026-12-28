import { CENTRAL_PARK_BOUNDS, MINI_PLANCHE, NORTH_PLAYGROUND } from "../config/constants.js";

// Smooth C1-continuous Calle 39 Boulevard centerline (matches GLB road & median trees with zero kinks)
export function getBoulevardCenterX(wz) {
  if (wz <= -14.0) return 1.18 + 0.065 * (wz + 14.0);
  if (wz >= 10.0) return -1.16 - 0.234 * (wz - 10.0);

  let z0, x0, m0, z1, x1, m1;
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
  const h = z1 - z0;
  const t = (wz - z0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * x0 +
    (t3 - 2 * t2 + t) * h * m0 +
    (-2 * t3 + 3 * t2) * x1 +
    (t3 - t2) * h * m1
  );
}

// Authentic south termination of Bulevar C. 39 right at the REAL Av. 68 T-junction (decoded from el_bosque.glb)
export const BOULEVARD_END_Z = 9.45;
export const BOULEVARD_END_ENTRANCE_HALF_WIDTH = 0.64; // Matches BOULEVARD_ROAD_HALF_WIDTH (full 1.28 entrance toward Río Tiribí)
export const BOULEVARD_MEDIAN_HALF_WIDTH = 0.072; // Slightly narrower rounded yellow-curbed grass island (0.144 total vs old 0.176)
export const BOULEVARD_MEDIAN_TOP_OFFSET = 0.038; // Raised top of grass island relative to road baseY (depth 0.044 - offset 0.006)
export const BOULEVARD_MEDIAN_CONFIG = {
  startZ: -18.8,
  endZ: BOULEVARD_END_Z - 0.42,
  step: 0.08,
  gapPad: 0.24,
  minLen: 0.36,
};

// Default real-world Bulevar C. 39 median stretches (broken cleanly at cross-streets Av. 66, 66A, 66B, 66C).
// costaRicanFlora.js syncs the exact roadGrid-derived segments here at runtime so rendering & physics share 1 source of truth.
const DEFAULT_BOULEVARD_MEDIAN_SEGMENTS = [
  { zStart: -18.8, zEnd: 1.48, halfWidth: BOULEVARD_MEDIAN_HALF_WIDTH },
  { zStart: 2.48, zEnd: 3.48, halfWidth: BOULEVARD_MEDIAN_HALF_WIDTH },
  { zStart: 4.48, zEnd: 5.29, halfWidth: BOULEVARD_MEDIAN_HALF_WIDTH },
  { zStart: 6.29, zEnd: 6.60, halfWidth: BOULEVARD_MEDIAN_HALF_WIDTH },
  { zStart: 7.60, zEnd: BOULEVARD_END_Z - 0.42, halfWidth: BOULEVARD_MEDIAN_HALF_WIDTH },
].map((seg) => {
  const zMid = (seg.zStart + seg.zEnd) * 0.5;
  const xStart = getBoulevardCenterX(seg.zStart);
  const xEnd = getBoulevardCenterX(seg.zEnd);
  return {
    ...seg,
    zMid,
    len: Math.hypot(xEnd - xStart, seg.zEnd - seg.zStart),
    cx: (xStart + xEnd) * 0.5,
    rotY: Math.atan2(xEnd - xStart, seg.zEnd - seg.zStart),
  };
});

let activeBoulevardMedianSegments = DEFAULT_BOULEVARD_MEDIAN_SEGMENTS;

export function getBoulevardMedianSegments() {
  return activeBoulevardMedianSegments;
}

export function setBoulevardMedianSegments(segments) {
  if (Array.isArray(segments) && segments.length > 0) {
    activeBoulevardMedianSegments = segments;
  } else {
    activeBoulevardMedianSegments = DEFAULT_BOULEVARD_MEDIAN_SEGMENTS;
  }
}

export function resetBoulevardMedianSegments() {
  activeBoulevardMedianSegments = DEFAULT_BOULEVARD_MEDIAN_SEGMENTS;
}

/**
 * Pure check returning true iff (wx, wz) lies inside one of the real Bulevar C. 39
 * rounded-capsule median island stretches (expanded by `pad`). Returns false at all cross-streets.
 */
export function isInBoulevardMedian(wx, wz, pad = 0) {
  const segments = activeBoulevardMedianSegments;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (wz < seg.zStart - pad || wz > seg.zEnd + pad) continue;
    const halfW = seg.halfWidth ?? BOULEVARD_MEDIAN_HALF_WIDTH;
    const bodyStart = seg.zStart + halfW;
    const bodyEnd = seg.zEnd - halfW;
    const maxR = halfW + pad;
    if (wz >= bodyStart && wz <= bodyEnd) {
      if (Math.abs(wx - getBoulevardCenterX(wz)) <= maxR) return true;
      continue;
    }
    const cz = wz < bodyStart ? bodyStart : bodyEnd;
    const dx = wx - getBoulevardCenterX(cz);
    const dz = wz - cz;
    if (dx * dx + dz * dz <= maxR * maxR) return true;
  }
  return false;
}

export const AV68_BOULEVARD_JUNCTION = {
  x: getBoulevardCenterX(BOULEVARD_END_Z),
  z: BOULEVARD_END_Z,
};

export function isOnBoulevard(wx, wz, halfWidth = 1.05) {
  return Math.abs(wx - getBoulevardCenterX(wz)) < halfWidth && wz >= -20.5 && wz <= BOULEVARD_END_Z + 0.1;
}

/**
 * Pure helper computing discrete rounded-capsule median island segments along Bulevar C. 39,
 * broken cleanly wherever cross-streets/avenues cut across the boulevard.
 */
export function computeBoulevardMedianSegments(
  isCrossStreetFn,
  {
    startZ = -17.0,
    endZ = BOULEVARD_END_Z - 0.56,
    step = 0.08,
    gapPad = 0.42,
    minLen = 0.48,
  } = {}
) {
  if (typeof isCrossStreetFn !== "function") return [];
  const rawSamples = [];
  for (let wz = startZ; wz <= endZ + 1e-6; wz += step) {
    const bx = getBoulevardCenterX(wz);
    rawSamples.push({ wz, blocked: Boolean(isCrossStreetFn(bx, wz)) });
  }
  // Dilate blocked samples by gapPad so every rounded cap stops cleanly outside cross-street asphalt
  const padSteps = Math.max(0, Math.round(gapPad / step));
  const blocked = new Uint8Array(rawSamples.length);
  for (let i = 0; i < rawSamples.length; i++) {
    if (!rawSamples[i].blocked) continue;
    const lo = Math.max(0, i - padSteps);
    const hi = Math.min(rawSamples.length - 1, i + padSteps);
    for (let j = lo; j <= hi; j++) blocked[j] = 1;
  }

  const segments = [];
  let segStartIdx = -1;
  for (let i = 0; i <= rawSamples.length; i++) {
    const open = i < rawSamples.length && blocked[i] === 0;
    if (open && segStartIdx === -1) {
      segStartIdx = i;
    } else if (!open && segStartIdx !== -1) {
      const zStart = rawSamples[segStartIdx].wz;
      const zEnd = rawSamples[i - 1].wz;
      const len = zEnd - zStart;
      if (len >= minLen) {
        const zMid = (zStart + zEnd) * 0.5;
        const xStart = getBoulevardCenterX(zStart);
        const xEnd = getBoulevardCenterX(zEnd);
        const cx = (xStart + xEnd) * 0.5;
        const chordLen = Math.hypot(xEnd - xStart, zEnd - zStart);
        const rotY = Math.atan2(xEnd - xStart, zEnd - zStart);
        segments.push({ zStart, zEnd, zMid, len: chordLen, cx, rotY, halfWidth: BOULEVARD_MEDIAN_HALF_WIDTH });
      }
      segStartIdx = -1;
    }
  }
  return segments;
}

/**
 * Computes closed world-space (wx, wz) outline points for a curved boulevard median island
 * with guaranteed strictly-OUTWARD semicircular rounded end caps at zStart and zEnd.
 */
export function sampleBoulevardMedianCapsulePoints(zStart, zEnd, halfW, arcSegs = 16) {
  const samples = Math.max(4, Math.ceil((zEnd - zStart) / 0.20));
  const spine = [];
  for (let i = 0; i <= samples; i++) {
    const z = zStart + (zEnd - zStart) * (i / samples);
    const x = getBoulevardCenterX(z);
    const slope = (getBoulevardCenterX(z + 0.15) - getBoulevardCenterX(z - 0.15)) / 0.30;
    const tLen = Math.hypot(slope, 1);
    const tx = slope / tLen; // tangent pointing toward +wz (south)
    const tz = 1 / tLen;
    const nx = tz;         // right normal pointing toward +wx (east)
    const nz = -tx;
    spine.push({ x, z, tx, tz, nx, nz });
  }

  const pts = [];
  // East (+n) edge from zStart -> zEnd
  for (let i = 0; i < spine.length; i++) {
    const s = spine[i];
    pts.push({ x: s.x + s.nx * halfW, z: s.z + s.nz * halfW });
  }
  // South (zEnd) strictly-OUTWARD semicircular cap: theta 0 -> PI sweeps +n -> +t -> -n
  const end = spine[spine.length - 1];
  for (let k = 1; k <= arcSegs; k++) {
    const theta = (Math.PI * k) / arcSegs;
    const c = Math.cos(theta) * halfW;
    const s = Math.sin(theta) * halfW;
    pts.push({
      x: end.x + end.nx * c + end.tx * s,
      z: end.z + end.nz * c + end.tz * s,
    });
  }
  // West (-n) edge returning from zEnd -> zStart
  for (let i = spine.length - 2; i >= 0; i--) {
    const s = spine[i];
    pts.push({ x: s.x - s.nx * halfW, z: s.z - s.nz * halfW });
  }
  // North (zStart) strictly-OUTWARD semicircular cap: theta 0 -> PI sweeps -n -> -t -> +n
  const start = spine[0];
  for (let k = 1; k < arcSegs; k++) {
    const theta = (Math.PI * k) / arcSegs;
    const c = Math.cos(theta) * halfW;
    const s = Math.sin(theta) * halfW;
    pts.push({
      x: start.x - start.nx * c - start.tx * s,
      z: start.z - start.nz * c - start.tz * s,
    });
  }
  return pts;
}

// Authentic Av. 68 ruler-straight continuous street centerline (Parque Los Clavelones -> C.35 -> C.37A -> Bulevar C.39 -> C.41 -> Calle 43 -> C.45 -> Vía 207)
// Eliminates the old S-bend/dog-leg east of Bulevar C. 39 and sharp elbow before Vía 207
export const AV68_ANCHOR_X = -1.03;
export const AV68_ANCHOR_Z = BOULEVARD_END_Z; // 9.45 (exact Bulevar C. 39 T-junction)
export const AV68_SLOPE = (9.45 - 7.88) / (-1.03 - -8.78); // 0.2025806 -> passes dead-center through C.35 (-8.78, 7.88), Bulevar (-1.03, 9.45) & Vía 207 (7.643, 11.207)!

export const AV68_POLYLINE = [
  [-10.65, AV68_ANCHOR_Z + AV68_SLOPE * (-10.65 - AV68_ANCHOR_X)], // West dead-end gate beside Parque Los Clavelones (7.501)
  [-8.78, AV68_ANCHOR_Z + AV68_SLOPE * (-8.78 - AV68_ANCHOR_X)],   // C. 35 south intersection (7.880)
  [-6.25, AV68_ANCHOR_Z + AV68_SLOPE * (-6.25 - AV68_ANCHOR_X)],   // C. 35A (8.393)
  [-4.25, AV68_ANCHOR_Z + AV68_SLOPE * (-4.25 - AV68_ANCHOR_X)],   // C. 37 (8.798)
  [-2.25, AV68_ANCHOR_Z + AV68_SLOPE * (-2.25 - AV68_ANCHOR_X)],   // C. 37A (9.203)
  [-1.03, AV68_ANCHOR_Z],                                          // Exact Bulevar C. 39 T-junction (9.450)
  [0.86, AV68_ANCHOR_Z + AV68_SLOPE * (0.86 - AV68_ANCHOR_X)],     // C. 41 (9.833)
  [2.931, AV68_ANCHOR_Z + AV68_SLOPE * (2.931 - AV68_ANCHOR_X)],   // Exact Calle 43 intersection (10.252)
  [4.87, AV68_ANCHOR_Z + AV68_SLOPE * (4.87 - AV68_ANCHOR_X)],     // Exact C. 45 intersection (10.645)
  [7.643, AV68_ANCHOR_Z + AV68_SLOPE * (7.643 - AV68_ANCHOR_X)],   // Exact Vía 207 junction beside Parque Los Saucitos (11.207)
];

export function getAv68CenterZ(wx) {
  return AV68_ANCHOR_Z + AV68_SLOPE * (wx - AV68_ANCHOR_X);
}

// Authentic Río Tiribí winding centerline shifted further south behind Av. 68
// Base trend polyline + smooth organic S-meanders pinned under Ruta 207 bridge (x ≈ 5.61, z ≈ 13.33)
export const RIO_TIRIBI_HALF_WIDTH = 0.56;
const RIO_TIRIBI_BASE_POLYLINE = [
  [-18.8, 9.75],   // West canyon exit beyond rim
  [-15.2, 10.15],
  [-12.0, 10.65],  // Behind west end of Parque Los Clavelones
  [-9.5, 11.15],   // South border of Parque Los Clavelones
  [-6.8, 11.75],   // Behind thin house row south of Av. 68
  [-4.0, 12.45],   // Gentle bend south behind C. 37
  [-1.03, 12.95],  // Right behind Bulevar C. 39 end (superhero bldg + big tree + Scout trail)
  [1.40, 12.70],   // Authentic curve hugging the north edge of Peri • San Antonio
  [3.85, 12.95],   // Along north rim of Peri parking lot
  [6.20, 13.45],   // Right behind Parque Los Saucitos crossing beneath Ruta 207 bridge
  [8.60, 14.35],   // East exit toward Tiribí rim
  [11.60, 15.65],
];

function getRioTiribiBaseZ(wx) {
  const pts = RIO_TIRIBI_BASE_POLYLINE;
  if (wx <= pts[0][0]) {
    const slope = (pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0]);
    return pts[0][1] + slope * (wx - pts[0][0]);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    if (wx <= x1) {
      return z0 + ((z1 - z0) / (x1 - x0)) * (wx - x0);
    }
  }
  const [xa, za] = pts[pts.length - 2];
  const [xb, zb] = pts[pts.length - 1];
  return zb + ((zb - za) / (xb - xa)) * (wx - xb);
}

/**
 * Deterministic organic S-meander offset for Río Tiribí (~0.35–0.58 u amplitude).
 * Smoothly pinned to 0 under the Ruta 207 bridge (x ≈ 5.61) and damped on northward bends
 * so no meander ever encroaches on Av. 68, south houses, or Parque Los Saucitos.
 */
export function getRioTiribiMeanderOffset(wx) {
  const dxBridge = wx - 5.61;
  const bridgePin = 1.0 - Math.exp(-(dxBridge * dxBridge) / 2.2);
  const raw =
    0.38 * Math.sin(wx * 0.42 + 0.55) +
    0.20 * Math.sin(wx * 0.89 - 1.10);
  const shaped = raw < 0 ? raw * 0.52 : raw * 1.05;
  return shaped * bridgePin;
}

export function getRioTiribiCenterZ(wx) {
  return getRioTiribiBaseZ(wx) + getRioTiribiMeanderOffset(wx);
}

// Dense curved centerline polyline matching getRioTiribiCenterZ(wx) across the full map
export const RIO_TIRIBI_POLYLINE = (() => {
  const pts = [];
  const xStart = -18.8;
  const xEnd = 11.6;
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const x = xStart + ((xEnd - xStart) * i) / steps;
    pts.push([Number(x.toFixed(3)), Number(getRioTiribiCenterZ(x).toFixed(4))]);
  }
  return pts;
})();

// End-of-Bulevar-C.39 landmark footprint (facing SOUTH down C. 39):
// Screen-LEFT (+X east): 2-story Super Hungry superhero mural building + blue back fence
// CENTER: short paved dead-end plaza (~40m scaled) + yellow-curbed planter island w/ huge Guanacaste tree
// Screen-RIGHT (-X west): curved yellow/orange corner house with oval cutouts & wrought-iron grilles
export const BULEVAR_END_LANDMARK_CENTER = { x: -0.95, z: 10.65 };

export function isInBulevarEndLandmark(wx, wz, pad = 0) {
  const avZ = getAv68CenterZ(wx);
  const northEdge = avZ + 0.25;
  const southEdge = getRioTiribiCenterZ(wx) - RIO_TIRIBI_HALF_WIDTH - 0.14;
  return (
    wx >= -2.92 - pad &&
    wx <= 1.32 + pad &&
    wz >= northEdge - pad &&
    wz <= southEdge + pad
  );
}

/**
 * Signed distance (< 0 inside) for the Bulevar C. 39 south entrance plaza leading
 * from Av. 68 straight to the Río Tiribí trail. Matches tiribiRiverSector.js local
 * frame exactly so the asphalt renders flush on flatBaseRoadDisc (avgRoadY) with
 * zero floating slab, seam, or sidewalk step.
 */
export function getBulevarEndPlazaSignedDist(wx, wz) {
  const ox = AV68_BOULEVARD_JUNCTION.x;
  const oz = getAv68CenterZ(ox) + 0.34;
  const avRotY = -Math.atan2(AV68_SLOPE, 1.0);
  const cosR = Math.cos(avRotY);
  const sinR = Math.sin(avRotY);
  const dx = wx - ox;
  const dz = wz - oz;
  const lx = dx * cosR - dz * sinR;
  const lz = dx * sinR + dz * cosR;
  const halfW = BOULEVARD_END_ENTRANCE_HALF_WIDTH;
  const zMin = -0.34;
  const zMax = 1.28;
  const zCenter = (zMin + zMax) * 0.5;
  const halfD = (zMax - zMin) * 0.5;
  const qx = Math.abs(lx) - halfW;
  const qz = Math.abs(lz - zCenter) - halfD;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
}

// Walkable green Scout ecological access trail descending beside the big central tree straight to deep Río Tiribí canyon
export function isInScoutRiverAccessTrail(wx, wz, pad = 0) {
  const avZ = getAv68CenterZ(wx);
  const riverNorth = getRioTiribiCenterZ(wx) - RIO_TIRIBI_HALF_WIDTH;
  const mainTrail =
    wx >= -1.68 - pad &&
    wx <= -1.12 + pad &&
    wz >= avZ + 0.24 - pad &&
    wz <= riverNorth - 0.08 + pad;
  const westParkTrail =
    wx >= -10.55 - pad &&
    wx <= -9.75 + pad &&
    wz >= 8.70 - pad &&
    wz <= riverNorth - 0.08 + pad;
  const saucitosTrail =
    wx >= 5.45 - pad &&
    wx <= 6.08 + pad &&
    wz >= 11.45 - pad &&
    wz <= riverNorth - 0.08 + pad;
  return mainTrail || westParkTrail || saucitosTrail;
}

// Relocated Centro Comercial San Antonio (Peri • San Antonio + 1-level L-wing + parking lot)
// Shifted cleanly west of Ruta 207, south of Río Tiribí, and east of Calle Damas / Impact Global
export const PERI_SAN_ANTONIO_CENTER = { x: 1.05, z: 15.95 };

export function isInPeriSanAntonio(wx, wz, pad = 0) {
  if (wx < -1.05 - pad || wx > 4.60 + pad || wz < 13.50 - pad || wz > 18.20 + pad) return false;
  const riverSouth = getRioTiribiCenterZ(wx) + RIO_TIRIBI_HALF_WIDTH + 0.16;
  const r207West = getRuta207SectorCenterX(wz) - RUTA_207_HALF_WIDTH - 0.22;
  return (
    wx >= -0.92 - pad &&
    wx <= r207West + pad &&
    wz >= riverSouth - pad &&
    wz <= 17.95 + pad
  );
}

/**
 * Full lot + open front parking keepout for Iglesia Evangélica Impact Global
 * (strictly west of Calle Damas's west sidewalk, clearing all legacy GLB/neighborhood houses).
 */
export function isInImpactGlobalLot(wx, wz, pad = 0) {
  const damasWestSidewalk = -1.26 - SOUTH_STREET_HALF_WIDTH - SOUTH_STREET_SIDEWALK_WIDTH - 0.01;
  return (
    wx >= -3.72 - pad &&
    wx <= damasWestSidewalk + pad &&
    wz >= 14.55 - pad &&
    wz <= 18.42 + pad
  );
}

// Smoothly expanded playable boundary radius in the south sector (+2.4u bell around Peri & Impact Global)
// without altering Av. 68, Parque Los Saucitos, or the north/east/west map perimeter.
export function getPlayableBoundaryRadius(wx, wz, mapCenter = { x: 0, z: 0 }, mapRadius = 21, baseMult = 0.92) {
  const cx = mapCenter ? mapCenter.x : 0;
  const cz = mapCenter ? mapCenter.z : 0;
  const baseR = mapRadius * baseMult;
  const dz = wz - cz;
  if (dz <= 11.5) return baseR;
  const dx = wx - cx;
  const ang = Math.atan2(dx, dz); // 0 = due south (+Z)
  const angDelta = Math.abs(ang + 0.08);
  const angSpread = 0.62;
  if (angDelta >= angSpread) return baseR;
  const angWeight = Math.pow(Math.cos((angDelta / angSpread) * Math.PI * 0.5), 2);
  const zWeight = Math.min(1, (dz - 11.5) / 2.5);
  const southBoost = 2.4 * angWeight * zWeight;
  return Math.min(mapRadius * 0.985, baseR + southBoost);
}

// -------------------------------------------------------------------------
// CENTRO COMERCIAL SAN ANTONIO (1-LEVEL L-SHAPE), IMPACT GLOBAL & SOLID WALLS
// -------------------------------------------------------------------------
export const SOUTH_COMMERCIAL_SOLID_COLLIDERS = Object.freeze([
  // Anchor: Peri San Antonio supermarket (1 level, west arm of the "L", well west of Ruta 207)
  Object.freeze({ id: "peri_anchor", kind: "building", levels: 1, x: -0.05, z: 16.225, halfW: 0.65, halfD: 1.375, rotY: 0 }),
  // Phase 3.7: south extension of the Peri nave up to the Av. 11 north sidewalk (z = 18.10), narrowed so the 0.22u Vía 207 / Av. 11 corner sidewalk stays continuous
  Object.freeze({ id: "peri_south_extension", kind: "building", levels: 1, x: -0.30, z: 17.85, halfW: 0.48, halfD: 0.25, rotY: 0 }),
  // North L-wing (1 level): Pops, Papa John's & Acuario facing south onto parking lot
  Object.freeze({ id: "san_antonio_wing_north", kind: "building", levels: 1, x: 1.65, z: 14.62, halfW: 1.05, halfD: 0.32, rotY: 0 }),
  // PERI totem pylon base tucked inside parking lot behind the west sidewalk
  Object.freeze({ id: "peri_totem_base", kind: "totem", levels: 1, x: 2.90, z: 15.02, halfW: 0.11, halfD: 0.11, rotY: 0 }),
  // Continuous terracotta fence only at the lateral ends of Peri frontage, leaving a wide open central car entrance (z in [15.88, 16.82])
  Object.freeze({ id: "peri_fence_north", kind: "fence", levels: 1, x: 3.309, z: 14.84, halfW: 0.045, halfD: 0.443, rotY: -0.765 }),
  Object.freeze({ id: "peri_fence_south", kind: "fence", levels: 1, x: 1.053, z: 17.19, halfW: 0.045, halfD: 0.513, rotY: -0.765 }),
  // Iglesia Evangélica Impact Global (reclassified volume at (-2.55, 16.10), separated from Peri by Calle Damas)
  Object.freeze({ id: "impact_global_hall", kind: "church", levels: 1, x: -2.9085, z: 16.55, halfW: 0.60, halfD: 1.68, rotY: -0.017 }),
]);

export const COMMERCIAL_DOOR_TRIGGERS = Object.freeze([
  Object.freeze({ id: "peri", label: "Peri San Antonio", x: 0.86, z: 16.10, radius: 0.45, levels: 1 }),
  Object.freeze({ id: "pops", label: "Pops", x: 0.95, z: 15.18, radius: 0.36, levels: 1 }),
  Object.freeze({ id: "papa_johns", label: "Papa John's", x: 1.65, z: 15.18, radius: 0.36, levels: 1 }),
  Object.freeze({ id: "acuario", label: "Acuario", x: 2.35, z: 15.18, radius: 0.36, levels: 1 }),
  Object.freeze({ id: "impact_global", label: "Impact Global", x: -1.34, z: 16.28, radius: 0.44, levels: 1 }),
]);

export function isPointInObb2D(wx, wz, box, pad = 0) {
  const dx = wx - box.x;
  const dz = wz - box.z;
  const rotY = box.rotY || 0;
  let lx = dx;
  let lz = dz;
  if (rotY !== 0) {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    // Inverse of THREE.Object3D rotation.y: world (dx, dz) -> local (lx, lz)
    lx = dx * c - dz * s;
    lz = dx * s + dz * c;
  }
  return Math.abs(lx) <= box.halfW + pad && Math.abs(lz) <= box.halfD + pad;
}

export const SOUTH_EAST_COMMERCIAL_SOLID_COLLIDERS = Object.freeze([
  // Phase 3.5: Restaurante Chino "El Mundo Feliz" enlarged into yellow zone, parking apron behind Vía 207 east sidewalk
  Object.freeze({ id: "el_mundo_feliz", kind: "building", levels: 1, x: 5.42, z: 15.32, halfW: 0.40, halfD: 0.72, rotY: -0.765 }),
  // Phase 3.6b / 4: Centro comercial en "L" ensanchado hacia la zona celeste detrás del brazo largo
  Object.freeze({ id: "east_mini_plaza_long", kind: "building", levels: 1, x: 4.74, z: 16.92, halfW: 0.50, halfD: 1.00, rotY: 0.12 }),
  // Short arm (1.78u, ensanchado hacia la esquina SW despejada, paralelo al tramo SW de la curva: Salón de Belleza)
  Object.freeze({ id: "east_mini_plaza_short", kind: "building", levels: 1, x: 3.455, z: 18.001, halfW: 0.89, halfD: 0.23, rotY: 0.12 }),
]);

/** Open (100% walkable) interior front parking of the "L" plaza — not a collider. */
export const EAST_MINI_PLAZA_LOT = Object.freeze({ x: 3.598, z: 16.936, halfW: 0.44, halfD: 0.56, rotY: 0.12 });

/** Keepout footprint for El Mundo Feliz + East Mini Plaza + their front parking aprons & SW corner (blocks neighborhood.js/terrainLoader.js overlaps) */
export function isInEastSouthCommercialFrontage(wx, wz, pad = 0) {
  for (let i = 0; i < SOUTH_EAST_COMMERCIAL_SOLID_COLLIDERS.length; i++) {
    const b = SOUTH_EAST_COMMERCIAL_SOLID_COLLIDERS[i];
    if (b.id !== "el_mundo_feliz" && b.id !== "east_mini_plaza_long" && b.id !== "east_mini_plaza_short") continue;
    if (isPointInObb2D(wx, wz, { ...b, halfW: b.halfW + 0.42, halfD: b.halfD + 0.22 }, pad)) return true;
  }
  if (isPointInObb2D(wx, wz, { ...EAST_MINI_PLAZA_LOT, halfW: EAST_MINI_PLAZA_LOT.halfW + 0.25, halfD: EAST_MINI_PLAZA_LOT.halfD + 0.12 }, pad)) return true;
  // Clear the entire SW corner wedge of the L-Plaza lot (removes stray red-roof shed & props)
  if (wz >= 16.20 - pad && wz <= 18.85 + pad && wx <= 5.85 + pad) {
    const r207East = getRuta207SectorCenterX(wz) + RUTA_207_HALF_WIDTH - 0.05;
    if (wx >= r207East - pad) return true;
  }
  return false;
}

export function isInSouthCommercialSolidWall(wx, wz, pad = 0) {
  if (wx < -4.10 - pad || wx > 6.20 + pad || wz < 13.90 - pad || wz > 18.60 + pad) return false;
  for (let i = 0; i < SOUTH_COMMERCIAL_SOLID_COLLIDERS.length; i++) {
    if (isPointInObb2D(wx, wz, SOUTH_COMMERCIAL_SOLID_COLLIDERS[i], pad)) return true;
  }
  for (let i = 0; i < SOUTH_EAST_COMMERCIAL_SOLID_COLLIDERS.length; i++) {
    if (isPointInObb2D(wx, wz, SOUTH_EAST_COMMERCIAL_SOLID_COLLIDERS[i], pad)) return true;
  }
  return false;
}

// Flowing water ribbon inside the sunken Río Tiribí canyon
export function isInTiribiWater(wx, wz, pad = 0) {
  if (wx < -19.2 - pad || wx > 12.2 + pad) return false;
  const rz = getRioTiribiCenterZ(wx);
  return Math.abs(wz - rz) <= RIO_TIRIBI_HALF_WIDTH + pad;
}

// Unnamed tributary creek ("Quebrada Afluente") flowing from SW/S behind the grey warehouse
// (west/NW flank of Impact Global hall contiguous to Peri) with natural S-meanders into the "Y" confluence
export const TIRIBI_TRIBUTARY_HALF_WIDTH = 0.34;
export const TIRIBI_TRIBUTARY_CONFLUENCE = {
  x: -3.60,
  z: getRioTiribiCenterZ(-3.60),
};
export const TIRIBI_TRIBUTARY_POLYLINE = [
  [-5.65, 19.35], // SW origin near southern map rim
  [-4.62, 18.25], // Eastward meander behind southern residential edge
  [-4.78, 17.20], // Westward S-bend behind SW corner of grey warehouse
  [-4.06, 16.00], // Eastward bend hugging west flank of grey warehouse (clear of wall)
  [-4.28, 14.70], // Westward swing behind NW corner of grey warehouse
  [-3.68, 13.55], // Smooth curve approaching "Y" confluence
  [TIRIBI_TRIBUTARY_CONFLUENCE.x, TIRIBI_TRIBUTARY_CONFLUENCE.z], // Exact "Y" confluence with Río Tiribí
];

export function getTiribiTributaryDistance(wx, wz) {
  let minD = Infinity;
  const pts = TIRIBI_TRIBUTARY_POLYLINE;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distToSegment2D(wx, wz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < minD) minD = d;
  }
  return minD;
}

export function isInTiribiTributaryWater(wx, wz, pad = 0) {
  if (wx < -6.6 - pad || wx > -2.6 + pad || wz < 11.8 - pad || wz > 20.2 + pad) return false;
  return getTiribiTributaryDistance(wx, wz) <= TIRIBI_TRIBUTARY_HALF_WIDTH + pad;
}

export function isInTiribiTributaryCorridor(wx, wz, pad = 0) {
  if (wx < -7.2 - pad || wx > -2.1 + pad || wz < 11.4 - pad || wz > 20.6 + pad) return false;
  return getTiribiTributaryDistance(wx, wz) <= TIRIBI_TRIBUTARY_HALF_WIDTH + 0.44 + pad;
}

// Narrow biological corridor strictly hugging the Río Tiribí banks without invading Los Dorados or Parque Los Dorados
export function isInTiribiRiverCorridor(wx, wz, pad = 0) {
  if (wx < -19.2 - pad || wx > 11.8 + pad) return false;
  const rz = getRioTiribiCenterZ(wx);
  if (wz < rz - RIO_TIRIBI_HALF_WIDTH - 0.34 - pad) return false;
  if (wz > rz + RIO_TIRIBI_HALF_WIDTH + 0.48 + pad) return false;
  const r207X = getRuta207SectorCenterX(wz);
  const diag66X = getDiag66CenterX(wz);
  const between207AndDiag66 = wx >= r207X - 0.30 && wx <= diag66X + 0.55;
  if (!between207AndDiag66) {
    if (wx > r207X - 0.32 && wz < rz - RIO_TIRIBI_HALF_WIDTH - 0.12) return false;
    if (wx > r207X + 0.42 && wz > rz + RIO_TIRIBI_HALF_WIDTH + 0.44 + pad) return false;
  }
  return true;
}

// Houses south of the thin Av. 68 row & directly over Río Tiribí / tributary creek / Diag. 66 crossing must be cleared
export function isInTiribiClearedZone(wx, wz, pad = 0) {
  if (isInTiribiTributaryCorridor(wx, wz, 0.14 + pad)) return true;
  if (wx < -16.8 - pad || wx > 11.8 + pad) return false;
  const avZ = getAv68CenterZ(wx);
  const riverZ = getRioTiribiCenterZ(wx);
  const r207X = getRuta207SectorCenterX(wz);
  const diag66X = getDiag66CenterX(wz);
  // Extra-clean bank clearance between Vía 207 and Diagonal 66 so zero houses sit on the river or either talud
  const between207AndDiag66 = wx >= r207X - 0.30 - pad && wx <= diag66X + 0.95 + pad;
  const bankClearPad = between207AndDiag66 ? 1.18 : wz < riverZ ? 0.74 : 0.48;
  if (Math.abs(wz - riverZ) <= RIO_TIRIBI_HALF_WIDTH + bankClearPad + pad) return true;
  // Never clear houses east of Ruta 207 outside the river canyon itself
  if (wz < 12.2 && wx > r207X - 0.35) return false;
  if (wz >= 12.2 && wx > r207X + 0.42) return false;
  const thinRowSouthLimit = Math.min(avZ + 1.48, riverZ - RIO_TIRIBI_HALF_WIDTH - 0.24);
  return wz >= thinRowSouthLimit - pad && wz <= riverZ + RIO_TIRIBI_HALF_WIDTH + bankClearPad + pad;
}

// Parque Los Clavelones (west end of Av. 68, absorbing the former C. 35 south dead-end stub, backing onto Río Tiribí)
export const CLAVELONES_PARK_CENTER = { x: -10.12, z: 8.88 };

export function isInClavelonesPark(wx, wz, pad = 0) {
  if (wx < -11.45 - pad || wx > -8.45 + pad) return false;
  const avZ = getAv68CenterZ(wx);
  const riverNorth = getRioTiribiCenterZ(wx) - RIO_TIRIBI_HALF_WIDTH - 0.08;
  const westLimit = -11.35 + (wz - 7.8) * 0.15;
  // Absorb the former C. 35 stub south of Av. 68 right up to the neighboring house curb
  const eastLimit = getCalle35CenterX(wz) + 0.34;
  return (
    wx >= westLimit - pad &&
    wx <= eastLimit + pad &&
    wz >= avZ + 0.24 - pad &&
    wz <= riverNorth + pad
  );
}

// Parque Los Saucitos (east end wedge between straight Av. 68 meeting Ruta 207 and Río Tiribí)
export const SAUCITOS_PARK_CENTER = { x: 6.08, z: 11.78 };

export function isInSauquitosPark(wx, wz, pad = 0) {
  if (wx < 4.75 - pad || wx > 7.45 + pad || wz < 10.10 - pad || wz > 13.10 + pad) return false;
  const avZ = getAv68CenterZ(wx);
  const riverNorth = getRioTiribiCenterZ(wx) - RIO_TIRIBI_HALF_WIDTH - 0.04;
  const r207West = getRuta207SectorCenterX(wz) - RUTA_207_HALF_WIDTH - 0.08;
  return (
    wx >= 4.88 - pad &&
    wx <= r207West + pad &&
    wz >= avZ + 0.28 - pad &&
    wz <= riverNorth + pad
  );
}

// Exact ruler-straight street centerlines in the Iglesia El Bosque / Av. 66 East sector
// (aligned to real Google Maps grid & perpendicular ~90° intersections)
export const AV66_WEST_SLOPE = 0.115;   // Exact south border of Parque El Bosque (C. 33 -> C. 35 -> Bulevar C. 39)
export const AV66_WEST_NORM_INV = 1 / Math.hypot(1, AV66_WEST_SLOPE); // 0.9934524
export const AV66_EAST_SLOPE = 0.252;   // z(x) = 1.83 + 0.252 * x (Bulevar C. 39 -> Calle 47 -> Vía 207)
export const CALLE_43_SLOPE = -0.275;   // x(z) = 5.75 - 0.275 * z
export const CALLE_45_SLOPE = -0.295;   // x(z) = 8.01 - 0.295 * z
export const CALLE_45A_SLOPE = -0.365;  // x(z) = 10.04 - 0.365 * z

const AV66_EAST_NORM_INV = 1 / Math.hypot(1, AV66_EAST_SLOPE);   // 0.969666
const CALLE_43_NORM_INV = 1 / Math.hypot(1, CALLE_43_SLOPE);     // 0.964196
const CALLE_45_NORM_INV = 1 / Math.hypot(1, CALLE_45_SLOPE);     // 0.959112
const CALLE_45A_NORM_INV = 1 / Math.hypot(1, CALLE_45A_SLOPE);   // 0.939337

export function getAv66WestCenterZ(wx) {
  return 1.20 + AV66_WEST_SLOPE * (wx + 5.8) + 0.245 / AV66_WEST_NORM_INV;
}

export function getAv66EastCenterZ(wx) {
  return 1.83 + AV66_EAST_SLOPE * wx;
}

// Av. 66A East (C. 45 -> Ruta Secundaria 207), strictly parallel to Av. 66 East
export function getAv66AEastCenterZ(wx) {
  return 3.90 + AV66_EAST_SLOPE * wx;
}

// Av. 66B East cul-de-sac (branching east from C. 45), strictly parallel to Av. 66 / Av. 66A
export function getAv66BEastCenterZ(wx) {
  return 5.83 + AV66_EAST_SLOPE * wx;
}

// Short dead-end cul-de-sac at the east end of Av. 66B (no roundabout island, matches Google Maps)
export const AV66B_CUL_DE_SAC = {
  x: 8.28,
  z: getAv66BEastCenterZ(8.28),
  radius: 0.34,
};
export const AV66B_ROTONDA = {
  x: AV66B_CUL_DE_SAC.x,
  z: AV66B_CUL_DE_SAC.z,
  outerRadius: AV66B_CUL_DE_SAC.radius,
  innerRadius: 0,
};

// Av. 66C East cul-de-sac (branching east from C. 45 south of Av. 66B), strictly parallel to Av. 66
export function getAv66CEastCenterZ(wx) {
  return 7.22 + AV66_EAST_SLOPE * wx;
}

// Ruler-straight Calle 47 centered cleanly between C. 45A and Vía 207
// (removes the squeezed redundant block between C. 45B and Calle 47 for clean uniform blocks)
export const CALLE_45B_SLOPE = -0.455;
export const CALLE_47_SLOPE = -0.455;

export function getCalle45BCenterX(wz) {
  return 12.95 + CALLE_45B_SLOPE * wz;
}

export function getCalle47CenterX(wz) {
  return 12.95 + CALLE_47_SLOPE * wz;
}

// Unified smooth quadratic arterial curve for Vía 207 / Ruta Nacional Secundaria 207
// Passes smoothly through Av. 62 (17.05, -2.70) -> Av. 66 East (14.35, 2.70)
// -> Av. 66 West (12.80, 5.06) -> Av. 66A (11.53, 6.78) -> continuous SW past rim (no dead-end cap)
export const RUTA_207_AV66_X = 12.81;
export const RUTA_207_AV66_Z = 1.83 + AV66_EAST_SLOPE * RUTA_207_AV66_X; // 5.05812
export const RUTA_207_HALF_WIDTH = 0.375; // 0.75 uniform arterial width (clearly wider than 0.49 residential, slimmer than 1.28 boulevard)
export const RUTA_207_NORTH_SLOPE = -0.648;
export const RUTA_207_SOUTH_SLOPE = -0.85;

export const RUTA_207_POLYLINE = [
  [16.65, -9.58],  // Clean Av. 58A NE junction (r=19.21, full east sidewalk inside rim!)
  [17.30, -8.58],  // Smooth NE curve between Av. 58A and Av. 60 (r=19.31)
  [17.92, -7.546], // Clean Av. 60 NE junction (r=19.44, full east lane + sidewalk inside rim!)
  [17.88, -6.15],  // Gentle transition south of Av. 60
  [17.65, -4.75],  // North approach between Av. 60 and Av. 62
  [17.05, -2.70],  // Av. 62 / north corner of Parque Okayama
  [16.55, -1.51],
  [16.01, -0.32],
  [15.40, 0.86],
  [14.75, 2.03],
  [14.05, 3.20],  // Smooth Y-branch origin for Diag. 66
  [13.29, 4.36],
  [12.48, 5.52],
  [11.62, 6.67],  // Near Av. 66A junction
  [10.70, 7.81],
  [9.74, 8.95],
  [8.72, 10.08],
  [7.65, 11.20],
  [5.40, 13.55],  // Continuous SW extension toward Av. 68 / Tiribí
  [3.00, 16.05],  // Fronting Peri San Antonio & East Mini Plaza
  [1.08, 18.05],  // Past Súper Baterías south cap
  [-0.84, 20.05], // Continuous to southern map rim (r > 20)
  [-1.80, 21.05],
];

export function getRuta207SectorCenterX(wz) {
  const pts = RUTA_207_POLYLINE;
  if (wz <= pts[0][1]) {
    const slope = (pts[1][0] - pts[0][0]) / (pts[1][1] - pts[0][1]);
    return pts[0][0] + slope * (wz - pts[0][1]);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    if (wz <= z1) {
      return x0 + ((x1 - x0) / (z1 - z0)) * (wz - z0);
    }
  }
  const [xa, za] = pts[pts.length - 2];
  const [xb, zb] = pts[pts.length - 1];
  return xb + ((xb - xa) / (zb - za)) * (wz - zb);
}

// Diag. 66 (forks tightly off Vía 207 near Av. 66, then bends clearly SOUTH after Av. 68A,
// opening a widening triangular wedge from narrow maleza -> urban houses & comercios!)
export const DIAG_66_POLYLINE = [
  [14.05, 3.20],  // Smooth Y-branch straight off Vía 207 south of Av. 66 East
  [13.80, 4.71],
  [13.39, 6.18],
  [12.63, 7.45],  // Av. 68A smooth junction
  [11.96, 8.70],  // Smooth bend south diverging from SW-bound Ruta 207
  [11.42, 10.00],
  [10.98, 11.40],
  [10.62, 12.85],
  [10.28, 14.35],
  [9.95, 15.95],  // Continuous south extension right to the circular rim
  [9.60, 17.60],
];

export function getDiag66CenterX(wz) {
  const pts = DIAG_66_POLYLINE;
  if (wz <= pts[0][1]) return pts[0][0];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    if (wz <= z1) {
      return x0 + ((x1 - x0) / (z1 - z0)) * (wz - z0);
    }
  }
  const [xa, za] = pts[pts.length - 2];
  const [xb, zb] = pts[pts.length - 1];
  return xb + ((xb - xa) / (zb - za)) * (wz - zb);
}

// Ruta 207 bridge deck geometry over Río Tiribí (strictly aligned with Ruta 207 roadway & sidewalks)
export const RUTA_207_BRIDGE_CENTER_Z = 13.33;
export const RUTA_207_BRIDGE_CENTER_X = getRuta207SectorCenterX(RUTA_207_BRIDGE_CENTER_Z);
export const RUTA_207_BRIDGE_LENGTH = 1.96;
export const RUTA_207_BRIDGE_DECK_HALF_WIDTH = RUTA_207_HALF_WIDTH + 0.12;

export function isOnRuta207Bridge(wx, wz, pad = 0) {
  const cx = RUTA_207_BRIDGE_CENTER_X;
  const cz = RUTA_207_BRIDGE_CENTER_Z;
  const slopeX = getRuta207SectorCenterX(cz + 0.5) - getRuta207SectorCenterX(cz - 0.5);
  const rotY = Math.atan2(slopeX, 1.0);
  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);
  const dx = wx - cx;
  const dz = wz - cz;
  const lx = dx * cosR - dz * sinR;
  const lz = dx * sinR + dz * cosR;
  return (
    Math.abs(lx) <= RUTA_207_BRIDGE_DECK_HALF_WIDTH + pad &&
    Math.abs(lz) <= RUTA_207_BRIDGE_LENGTH * 0.5 + pad
  );
}

// Clean short concrete bridge for Diag. 66 over Río Tiribí (replaces flat unrailed river invasion)
export const DIAG_66_BRIDGE_CENTER_Z = 14.94;
export const DIAG_66_BRIDGE_CENTER_X = getDiag66CenterX(DIAG_66_BRIDGE_CENTER_Z);
export const DIAG_66_BRIDGE_LENGTH = 1.88;
export const DIAG_66_BRIDGE_DECK_HALF_WIDTH = 0.34;

export function isOnDiag66Bridge(wx, wz, pad = 0) {
  const halfLen = DIAG_66_BRIDGE_LENGTH * 0.5;
  return (
    wz >= DIAG_66_BRIDGE_CENTER_Z - halfLen - pad &&
    wz <= DIAG_66_BRIDGE_CENTER_Z + halfLen + pad &&
    Math.abs(wx - getDiag66CenterX(wz)) <= DIAG_66_BRIDGE_DECK_HALF_WIDTH + pad
  );
}

// ---------------------------------------------------------------------------
// South Phase 2: Calle Damas, Avenida 11 (Opción A, strictly inside r <= 19.25),
// Los Dorados internal streets & the new Av. 11 bridge over the tributary creek
// ---------------------------------------------------------------------------
export const SOUTH_STREET_HALF_WIDTH = 0.245;
export const SOUTH_STREET_SIDEWALK_WIDTH = 0.22;

export const CALLE_DAMAS_POLYLINE = [
  [-1.22, 14.10], // North end, just south of Río Tiribí bank (between Impact Global and Peri)
  [-1.26, 16.40],
  [-1.30, 18.70], // T-junction with Avenida 11
];

export const AV11_SOUTH_POLYLINE = [
  [0.552, 18.600], // Collinear with Av. 11 axis from Los Dorados, meeting Vía 207 cleanly
  [-0.40, 18.68],
  [-1.30, 18.75],
  [-2.80, 18.88],
  [-4.70, 18.334], // Strictly collinear with bridge chord [-2.80, 18.88] -> [-7.60, 17.50]
  [-7.60, 17.50],
  [-9.00, 16.90], // rounded SW curve hugging the perimeter arc (r <= 19.25)
  [-9.90, 16.40], // shortened tip, closes parallel to the perimeter
];

export const LOS_DORADOS_NORTH_POLYLINE = [
  [-15.20, 13.01], // Extends Av. 17 straight to the western circular map rim
  [-11.80, 13.25], // Runs just below the top lime-green strip
  [-8.95, 13.45],
  [-6.35, 14.10], // Clears the red (Salón Comunal) & yellow (Parque Los Dorados) spaces north of it
  [-6.35, 15.80], // West edge of the big right lime-green polygon
  [-6.35, 17.91], // T-junction with Avenida 11
];

export const LOS_DORADOS_MID_POLYLINE = [
  [-13.80, 14.42], // Extends Av. 15 straight to the western circular map rim
  [-11.20, 14.85], // Single thin intermediate street separating western blocks
  [-8.80, 15.25],
  [-6.35, 15.80], // T-junction with Los Dorados North
];

// Phase 3.7: Nueva calle residencial curva sureste (celeste): sale alineada con el eje de Av. 11
// desde Los Dorados al cruzar Vía 207, eliminando el pico triangular verde exterior y rodeando la Plaza en "L".
export const SE_PLAZA_LOOP_POLYLINE = Object.freeze([
  Object.freeze([0.552, 18.600]), // Smooth aligned continuation of Avenida 11 across Vía 207
  Object.freeze([1.720, 18.720]),
  Object.freeze([2.980, 18.880]),
  Object.freeze([4.260, 18.900]),
  Object.freeze([5.350, 18.584]),
  Object.freeze([6.077, 17.784]),
  Object.freeze([6.361, 16.809]),
  Object.freeze([6.279, 15.898]), // North rise toward east residential sector
]);

export const SOUTH_PHASE2_POLYLINES = Object.freeze([
  CALLE_DAMAS_POLYLINE,
  AV11_SOUTH_POLYLINE,
  LOS_DORADOS_NORTH_POLYLINE,
  LOS_DORADOS_MID_POLYLINE,
  SE_PLAZA_LOOP_POLYLINE,
]);

// ---------------------------------------------------------------------------
// South Phase 4: Los Dorados (Salón Comunal, Parque Los Dorados, 5 residential zones)
// & 2 Southeast residential infill zones (strictly clear of streets, sidewalks,
// Río Tiribí, tributary creek & all Phase 3 landmarks)
// ---------------------------------------------------------------------------
export const SALON_COMUNAL_LOS_DORADOS_CENTER = Object.freeze({ x: -7.12, z: 12.92 });
export const PARQUE_LOS_DORADOS_CENTER = Object.freeze({ x: -5.28, z: 13.26 });
export const PARQUE_BAMBOO_CENTER = Object.freeze({ x: 7.18, z: 14.95 });
export const PARQUE_BAMBOO_ACCESS_POINT = Object.freeze({
  id: "se_parque_bamboo",
  x: 7.18,
  z: 14.36,
  radius: 0.26,
});

export function isOnParqueBambooAccessPoint(wx, wz, pad = 0) {
  return Math.hypot(wx - PARQUE_BAMBOO_ACCESS_POINT.x, wz - PARQUE_BAMBOO_ACCESS_POINT.z) <= PARQUE_BAMBOO_ACCESS_POINT.radius + pad;
}

export function isInParqueBamboo(wx, wz, pad = 0) {
  // Strictly the red rectangle east of SE_PLAZA_LOOP_POLYLINE and south of Río Tiribí
  return (
    wx >= 6.62 - pad &&
    wx <= 7.78 + pad &&
    wz >= 14.32 - pad &&
    wz <= 15.65 + pad
  );
}

/**
 * Clean residential block east of Diag. 66, south of Av. 68A, north of Río Tiribí
 * (replaces messy overlapping legacy GLB roofs with proper Barrio El Bosque houses,
 * yards & front planters bordering Diag. 66 and Av. 68A).
 */
export function isInDiag66EastGreenBlock(wx, wz, pad = 0) {
  if (wx < 10.6 - pad || wx > 16.6 + pad || wz < 8.1 - pad || wz > 14.6 + pad) return false;
  const westEdge = getDiag66CenterX(wz) + 0.32;
  const northEdge = getAv68ACenterZ(wx) + 0.30;
  const southEdge = getRioTiribiCenterZ(wx) - RIO_TIRIBI_HALF_WIDTH - 0.36;
  return (
    wx >= westEdge - pad &&
    wz >= northEdge - pad &&
    wz <= southEdge + pad &&
    Math.hypot(wx, wz) <= 19.15 + pad
  );
}

export function isInLosDoradosPark(wx, wz, pad = 0) {
  return (
    wx >= -5.92 - pad &&
    wx <= -4.64 + pad &&
    wz >= 12.76 - pad &&
    wz <= 13.72 + pad
  );
}

/**
 * Full north frontage keepout around Salón Comunal Los Dorados, its east entrance
 * plaza/sign, and Parque Los Dorados — prevents legacy GLB/procedural filler houses
 * from squeezing beside the hall or blocking its entrance sign.
 */
export function isInLosDoradosSalonPlazaZone(wx, wz, pad = 0) {
  const mainPlaza =
    wx >= -8.18 - pad &&
    wx <= -4.55 + pad &&
    wz >= 12.15 - pad &&
    wz <= 13.85 + pad;
  const parkSouthEdge =
    wx >= -6.12 - pad &&
    wx <= -4.55 + pad &&
    wz >= 13.60 - pad &&
    wz <= 14.28 + pad;
  return mainPlaza || parkSouthEdge;
}

export const LOS_DORADOS_SOLID_COLLIDERS = Object.freeze([
  // Salón Comunal Los Dorados (1-level community hall, red box — enlarged)
  Object.freeze({ id: "salon_comunal_los_dorados", kind: "community_hall", zone: "salon", levels: 1, x: -7.12, z: 12.90, halfW: 0.80, halfD: 0.27, rotY: -0.245 }),

  // Los Dorados Zone 1: north lime strip parallel to Río Tiribí (west of Salón Comunal to rim)
  Object.freeze({ id: "ld_north_0a", kind: "house", zone: "ld_north", levels: 1, x: -13.15, z: 12.22, halfW: 0.25, halfD: 0.20, rotY: -0.070 }),
  Object.freeze({ id: "ld_north_0b", kind: "house", zone: "ld_north", levels: 2, x: -12.48, z: 12.30, halfW: 0.25, halfD: 0.20, rotY: -0.070 }),
  Object.freeze({ id: "ld_north_0c", kind: "house", zone: "ld_north", levels: 1, x: -11.80, z: 12.38, halfW: 0.25, halfD: 0.20, rotY: -0.070 }),
  Object.freeze({ id: "ld_north_1", kind: "house", zone: "ld_north", levels: 1, x: -11.15, z: 12.44, halfW: 0.26, halfD: 0.20, rotY: -0.070 }),
  Object.freeze({ id: "ld_north_2", kind: "house", zone: "ld_north", levels: 2, x: -10.50, z: 12.49, halfW: 0.25, halfD: 0.20, rotY: -0.070 }),
  Object.freeze({ id: "ld_north_3", kind: "house", zone: "ld_north", levels: 1, x: -9.85, z: 12.48, halfW: 0.26, halfD: 0.20, rotY: -0.070 }),
  Object.freeze({ id: "ld_north_4", kind: "house", zone: "ld_north", levels: 1, x: -9.18, z: 12.50, halfW: 0.25, halfD: 0.20, rotY: -0.070 }),
  Object.freeze({ id: "ld_north_5", kind: "house", zone: "ld_north", levels: 2, x: -8.50, z: 12.58, halfW: 0.24, halfD: 0.20, rotY: -0.245 }),

  // Los Dorados Zone 2: western pocket south of Av. 15 / north of Av. 11 to rim
  Object.freeze({ id: "ld_west_0a", kind: "house", zone: "ld_west", levels: 1, x: -11.15, z: 15.55, halfW: 0.22, halfD: 0.16, rotY: -0.165 }),
  Object.freeze({ id: "ld_west_0b", kind: "house", zone: "ld_west", levels: 2, x: -10.50, z: 15.66, halfW: 0.22, halfD: 0.16, rotY: -0.165 }),
  Object.freeze({ id: "ld_west_0c", kind: "house", zone: "ld_west", levels: 1, x: -9.88, z: 15.76, halfW: 0.21, halfD: 0.15, rotY: -0.165 }),
  Object.freeze({ id: "ld_west_1", kind: "house", zone: "ld_west", levels: 1, x: -9.28, z: 15.96, halfW: 0.18, halfD: 0.12, rotY: -0.18 }),

  // Los Dorados Zone 3: full row between Av. 17 & Av. 15 to rim
  Object.freeze({ id: "ld_mid_west_0a", kind: "house", zone: "ld_mid_west", levels: 1, x: -12.15, z: 13.94, halfW: 0.24, halfD: 0.20, rotY: -0.165 }),
  Object.freeze({ id: "ld_mid_west_0b", kind: "house", zone: "ld_mid_west", levels: 2, x: -11.50, z: 14.02, halfW: 0.24, halfD: 0.20, rotY: -0.165 }),
  Object.freeze({ id: "ld_mid_west_0c", kind: "house", zone: "ld_mid_west", levels: 1, x: -10.85, z: 14.08, halfW: 0.24, halfD: 0.20, rotY: -0.165 }),
  Object.freeze({ id: "ld_mid_west_0d", kind: "house", zone: "ld_mid_west", levels: 2, x: -10.22, z: 14.15, halfW: 0.24, halfD: 0.20, rotY: -0.165 }),
  Object.freeze({ id: "ld_mid_west_0e", kind: "house", zone: "ld_mid_west", levels: 1, x: -9.60, z: 14.23, halfW: 0.24, halfD: 0.20, rotY: -0.165 }),
  Object.freeze({ id: "ld_mid_west_1", kind: "house", zone: "ld_mid_west", levels: 1, x: -8.98, z: 14.32, halfW: 0.24, halfD: 0.21, rotY: -0.165 }),
  Object.freeze({ id: "ld_mid_west_2", kind: "house", zone: "ld_mid_west", levels: 2, x: -8.38, z: 14.48, halfW: 0.24, halfD: 0.21, rotY: -0.165 }),
  Object.freeze({ id: "ld_mid_west_3", kind: "house", zone: "ld_mid_west", levels: 1, x: -7.78, z: 14.66, halfW: 0.24, halfD: 0.21, rotY: -0.165 }),
  Object.freeze({ id: "ld_mid_west_4", kind: "house", zone: "ld_mid_west", levels: 2, x: -7.22, z: 14.80, halfW: 0.22, halfD: 0.20, rotY: -0.165 }),

  // Los Dorados Zone 4: central blocks between LDM & Av. 11
  Object.freeze({ id: "ld_mid_center_1", kind: "house", zone: "ld_mid_center", levels: 1, x: -8.72, z: 16.12, halfW: 0.24, halfD: 0.21, rotY: -0.165 }),
  Object.freeze({ id: "ld_mid_center_2", kind: "house", zone: "ld_mid_center", levels: 2, x: -8.06, z: 16.32, halfW: 0.24, halfD: 0.22, rotY: -0.165 }),
  Object.freeze({ id: "ld_mid_center_3", kind: "house", zone: "ld_mid_center", levels: 1, x: -7.36, z: 16.58, halfW: 0.25, halfD: 0.22, rotY: 0.280 }),

  // Los Dorados Zone 5: larger eastern block west of tributary creek
  Object.freeze({ id: "ld_east_1", kind: "house", zone: "ld_east", levels: 1, x: -5.54, z: 14.62, halfW: 0.26, halfD: 0.22, rotY: 0 }),
  Object.freeze({ id: "ld_east_2", kind: "house", zone: "ld_east", levels: 2, x: -5.54, z: 15.22, halfW: 0.26, halfD: 0.22, rotY: 0 }),
  Object.freeze({ id: "ld_east_3", kind: "house", zone: "ld_east", levels: 1, x: -5.58, z: 15.86, halfW: 0.26, halfD: 0.22, rotY: 0 }),
  Object.freeze({ id: "ld_east_4", kind: "house", zone: "ld_east", levels: 2, x: -5.60, z: 16.50, halfW: 0.26, halfD: 0.22, rotY: 0 }),
  Object.freeze({ id: "ld_east_5", kind: "house", zone: "ld_east", levels: 1, x: -5.60, z: 17.16, halfW: 0.26, halfD: 0.22, rotY: 0 }),

  // Southeast Polygon 1: east of SE curved street remate, south of Parque Bamboo / Río Tiribí
  Object.freeze({ id: "se_curve_1", kind: "house", zone: "se_curve", levels: 1, x: 7.12, z: 16.10, halfW: 0.26, halfD: 0.22, rotY: -0.15 }),
  Object.freeze({ id: "se_curve_2", kind: "house", zone: "se_curve", levels: 2, x: 7.14, z: 16.72, halfW: 0.26, halfD: 0.22, rotY: -0.15 }),
  Object.freeze({ id: "se_curve_3", kind: "house", zone: "se_curve", levels: 1, x: 7.16, z: 17.34, halfW: 0.26, halfD: 0.22, rotY: -0.15 }),
  Object.freeze({ id: "se_curve_4", kind: "house", zone: "se_curve", levels: 2, x: 7.78, z: 16.32, halfW: 0.25, halfD: 0.22, rotY: -0.22 }),
  Object.freeze({ id: "se_curve_5", kind: "house", zone: "se_curve", levels: 1, x: 7.80, z: 16.96, halfW: 0.25, halfD: 0.22, rotY: -0.22 }),
  Object.freeze({ id: "se_curve_6", kind: "house", zone: "se_curve", levels: 2, x: 7.05, z: 17.92, halfW: 0.25, halfD: 0.21, rotY: -0.15 }),
  Object.freeze({ id: "se_curve_7", kind: "house", zone: "se_curve", levels: 1, x: 7.72, z: 17.60, halfW: 0.25, halfD: 0.21, rotY: -0.22 }),

  // Southeast Polygon 2: empty lot east of Vía 207 near south end of bridge (west of Diag. 66)
  Object.freeze({ id: "se_bridge_1", kind: "house", zone: "se_bridge", levels: 1, x: 8.62, z: 15.68, halfW: 0.26, halfD: 0.22, rotY: -0.22 }),
  Object.freeze({ id: "se_bridge_2", kind: "house", zone: "se_bridge", levels: 2, x: 8.54, z: 16.32, halfW: 0.26, halfD: 0.22, rotY: -0.22 }),
  Object.freeze({ id: "se_bridge_3", kind: "house", zone: "se_bridge", levels: 1, x: 8.46, z: 16.94, halfW: 0.26, halfD: 0.22, rotY: -0.22 }),
  Object.freeze({ id: "se_bridge_4", kind: "house", zone: "se_bridge", levels: 1, x: 7.92, z: 15.65, halfW: 0.24, halfD: 0.21, rotY: -0.22 }),
  Object.freeze({ id: "se_bridge_5", kind: "house", zone: "se_bridge", levels: 1, x: 9.02, z: 16.05, halfW: 0.24, halfD: 0.20, rotY: -0.22 }),
  Object.freeze({ id: "se_bridge_6", kind: "house", zone: "se_bridge", levels: 2, x: 9.00, z: 16.70, halfW: 0.24, halfD: 0.20, rotY: -0.22 }),

  // Diag. 66 East / Av. 68A Green Block: normal Costa Rican neighborhood houses with yards & planters
  Object.freeze({ id: "d66e_1", kind: "house", zone: "diag66_east", levels: 1, x: 12.66, z: 9.20, halfW: 0.30, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_2", kind: "house", zone: "diag66_east", levels: 2, x: 12.42, z: 9.92, halfW: 0.30, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_3", kind: "house", zone: "diag66_east", levels: 1, x: 12.18, z: 10.65, halfW: 0.30, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_4", kind: "house", zone: "diag66_east", levels: 2, x: 11.98, z: 11.38, halfW: 0.30, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_5", kind: "house", zone: "diag66_east", levels: 1, x: 11.78, z: 12.12, halfW: 0.30, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_6", kind: "house", zone: "diag66_east", levels: 2, x: 11.58, z: 12.86, halfW: 0.30, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_7", kind: "house", zone: "diag66_east", levels: 1, x: 11.40, z: 13.60, halfW: 0.30, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_8", kind: "house", zone: "diag66_east", levels: 2, x: 13.42, z: 9.10, halfW: 0.28, halfD: 0.25, rotY: -0.216, faceDir: -1 }),
  Object.freeze({ id: "d66e_9", kind: "house", zone: "diag66_east", levels: 1, x: 14.14, z: 9.26, halfW: 0.28, halfD: 0.25, rotY: -0.216, faceDir: -1 }),
  Object.freeze({ id: "d66e_10", kind: "house", zone: "diag66_east", levels: 2, x: 14.86, z: 9.42, halfW: 0.28, halfD: 0.25, rotY: -0.216, faceDir: -1 }),
  Object.freeze({ id: "d66e_11", kind: "house", zone: "diag66_east", levels: 1, x: 15.56, z: 9.58, halfW: 0.26, halfD: 0.24, rotY: -0.216, faceDir: -1 }),
  Object.freeze({ id: "d66e_12", kind: "house", zone: "diag66_east", levels: 1, x: 13.38, z: 10.15, halfW: 0.28, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_13", kind: "house", zone: "diag66_east", levels: 2, x: 14.14, z: 10.35, halfW: 0.28, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_14", kind: "house", zone: "diag66_east", levels: 1, x: 13.14, z: 11.00, halfW: 0.28, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_15", kind: "house", zone: "diag66_east", levels: 2, x: 13.86, z: 11.20, halfW: 0.28, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_16", kind: "house", zone: "diag66_east", levels: 1, x: 12.90, z: 11.88, halfW: 0.28, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
  Object.freeze({ id: "d66e_17", kind: "house", zone: "diag66_east", levels: 2, x: 12.68, z: 12.72, halfW: 0.28, halfD: 0.24, rotY: -0.254, faceDir: -2 }),
]);

export function isInLosDoradosSolidWall(wx, wz, pad = 0) {
  if (wx < -14.2 - pad || wx > 16.6 + pad || wz < 8.2 - pad || wz > 18.2 + pad) return false;
  for (let i = 0; i < LOS_DORADOS_SOLID_COLLIDERS.length; i++) {
    if (isPointInObb2D(wx, wz, LOS_DORADOS_SOLID_COLLIDERS[i], pad)) return true;
  }
  return false;
}

export function getPolylineDistance(wx, wz, pts) {
  let minD = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distToSegment2D(wx, wz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < minD) minD = d;
  }
  return minD;
}

export function getAv11CenterZ(wx) {
  const pts = AV11_SOUTH_POLYLINE;
  if (wx >= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    if (wx >= x1) return z0 + ((z1 - z0) / (x1 - x0)) * (wx - x0);
  }
  return pts[pts.length - 1][1];
}

// Av. 11 bridge over the tributary creek: deck = asphalt (±0.245) + raised sidewalks (0.22) + parapets
const AV11_BRIDGE_AXIS = (() => {
  const dx = -7.60 - -2.80;
  const dz = 17.50 - 18.88;
  const len = Math.hypot(dx, dz);
  return { ux: dx / len, uz: dz / len };
})();
export const AV11_TRIBUTARY_BRIDGE = Object.freeze({
  x: -4.70,
  z: 18.334,
  length: 1.80,
  roadHalfWidth: SOUTH_STREET_HALF_WIDTH,
  sidewalkWidth: SOUTH_STREET_SIDEWALK_WIDTH,
  deckHalfWidth: SOUTH_STREET_HALF_WIDTH + SOUTH_STREET_SIDEWALK_WIDTH + 0.06,
  axisX: AV11_BRIDGE_AXIS.ux,
  axisZ: AV11_BRIDGE_AXIS.uz,
  rotY: Math.atan2(AV11_BRIDGE_AXIS.ux, AV11_BRIDGE_AXIS.uz),
});

export function isOnAv11TributaryBridge(wx, wz, pad = 0) {
  const b = AV11_TRIBUTARY_BRIDGE;
  const dx = wx - b.x;
  const dz = wz - b.z;
  const along = dx * b.axisX + dz * b.axisZ;
  const lateral = -dx * b.axisZ + dz * b.axisX;
  return Math.abs(along) <= b.length * 0.5 + pad && Math.abs(lateral) <= b.deckHalfWidth + pad;
}

// Removed in South Phase 1 (kept as disabled exports for import compatibility)
export const WEST_PEDESTRIAN_BRIDGE = Object.freeze({
  x: -10.55,
  z: Number(getRioTiribiCenterZ(-10.55).toFixed(3)),
  halfWidth: 0.26,
  halfLength: 0.96,
  rotY: 0,
});

export function isOnWestPedestrianBridge() {
  return false;
}

export const SCOUT_TRIBUTARY_FOOTBRIDGE = Object.freeze({
  x: -3.98,
  z: 14.12,
  halfLength: 0.78,
  halfWidth: 0.24,
  rotY: 0,
});

export function isOnScoutTributaryFootbridge() {
  return false;
}

// Exactly 3 walkable access points along the narrow Río Tiribí Biological Corridor
export const TIRIBI_CORRIDOR_ACCESS_POINTS = Object.freeze([
  Object.freeze({ id: "west_parque_los_dorados", x: -4.85, z: 13.05, radius: 0.20 }),
  Object.freeze({ id: "center_calle_damas", x: -1.26, z: 13.75, radius: 0.20 }),
  Object.freeze({ id: "east_via_207_saucitos", x: 5.68, z: 12.15, radius: 0.20 }),
]);

export function isOnTiribiCorridorAccessPoint(wx, wz, pad = 0) {
  for (const pt of TIRIBI_CORRIDOR_ACCESS_POINTS) {
    if (Math.hypot(wx - pt.x, wz - pt.z) <= pt.radius + pad) return true;
  }
  return false;
}

/**
 * Strict navigation blocker for BOTH waterways:
 * - Full Río Tiribí channel + canyon taludes
 * - Full tributary creek behind Impact Global + taludes + "Y" confluence
 * - Leaves Ruta 207 bridge, Diag. 66 concrete bridge, and the 3 Tiribí corridor access points passable.
 */
export function isInTiribiWaterwayBlocked(wx, wz, pad = 0) {
  if (
    isOnRuta207Bridge(wx, wz, 0.02) ||
    isOnDiag66Bridge(wx, wz, 0.02) ||
    isOnAv11TributaryBridge(wx, wz, 0.02) ||
    isOnTiribiCorridorAccessPoint(wx, wz, 0) ||
    isOnParqueBambooAccessPoint(wx, wz, 0)
  ) {
    return false;
  }
  return (
    isInTiribiWater(wx, wz, 0.14 + pad) ||
    isInTiribiTributaryWater(wx, wz, 0.16 + pad)
  );
}

// NO sidewalk on east side of Vía 207 from Diagonal 66 heading south — road meets wild grass embankment directly.
// Narrow full-width strip near the Av. 66/Av. 68A fork, then capped at ~1.02 wide along Ruta 207
// so the widening eastern triangle opens cleanly into real houses & small commercial storefronts!
export const DIAG_66_MALEZA_MAX_WIDTH = 1.02;

function smoothstep01(edge0, edge1, x) {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export const DIAG_66_MAX_ELEVATION = 0.36;

/**
 * Pure C1-continuous elevation offset (world units) for the real 3D hillside rising
 * from Vía 207 eastward up onto Diagonal 66 and its eastern residential block (`diag66_east`).
 * - Strictly 0 on Vía 207 and everywhere west of Vía 207
 * - Strictly 0 north of Av. 66 (wz <= 5.20)
 * - Strictly 0 on and south of the Diagonal 66 bridge over Río Tiribí (wz >= 13.85)
 * - Smoothly rises up to DIAG_66_MAX_ELEVATION (~0.36u) along Diagonal 66 (z ~ 8..11.4) and `diag66_east`
 */
export function getDiag66ElevationOffset(wx, wz) {
  if (wz <= 5.20 || wz >= 13.85 || wx <= 5.0) return 0;
  if (
    isOnRuta207Bridge(wx, wz, 0.25) ||
    isInSauquitosPark(wx, wz, 0.10) ||
    isInOkayamaPark(wx, wz, 0.10) ||
    isInParqueBamboo(wx, wz, 0.10) ||
    isInCentralPark(wx, wz) ||
    isInChurchMiniPark(wx, wz, 0.10)
  ) {
    return 0;
  }
  const r207East = getRuta207SectorCenterX(wz) + RUTA_207_HALF_WIDTH + 0.12;
  if (wx <= r207East) return 0;
  const diagWestEdge = getDiag66CenterX(wz) - 0.28;
  const rampEnd = Math.max(r207East + 0.35, diagWestEdge);
  const xFactor = smoothstep01(r207East, rampEnd, wx);
  const zRise = smoothstep01(5.20, 8.20, wz);
  const zFall = 1.0 - smoothstep01(11.40, 13.85, wz);
  return DIAG_66_MAX_ELEVATION * xFactor * zRise * zFall;
}

export function isInDiag66MedianIsland(wx, wz, pad = 0) {
  if (wz < 4.35 - pad || wz > 14.25 + pad) return false;
  const westEdge = getRuta207SectorCenterX(wz) + RUTA_207_HALF_WIDTH + 0.015;
  const diagWestEdge = getDiag66CenterX(wz) - 0.245 - 0.04;
  const cappedEast = wz >= 8.4 ? Math.min(diagWestEdge, westEdge + DIAG_66_MALEZA_MAX_WIDTH) : diagWestEdge;
  if (cappedEast - westEdge < 0.08) return false;
  return wx >= westEdge - pad && wx <= cappedEast + pad;
}

// NO sidewalk on west side of Vía 207 between Av. 66A and Av. 68 — road meets wild grass embankment directly.
export const RUTA_207_WEST_MALEZA_WIDTH = 0.44;

export function isInRuta207WestMaleza(wx, wz, pad = 0) {
  if (wz < 7.25 - pad || wz > 10.50 + pad) return false;
  const eastEdge = getRuta207SectorCenterX(wz) - RUTA_207_HALF_WIDTH - 0.015;
  const westEdge = eastEdge - RUTA_207_WEST_MALEZA_WIDTH;
  if (wx < westEdge - pad || wx > eastEdge + pad) return false;
  // Stay strictly south of Av. 66A sidewalk and north of Av. 68 sidewalk
  if (wz < getAv66AEastCenterZ(wx) + 0.50 - pad) return false;
  if (wz > getAv68CenterZ(wx) - 0.50 + pad) return false;
  return true;
}

// Buildable urban wedge between Ruta 207's narrow maleza embankment and south-bending Diag. 66
// (matches Fit Life Gym / Bela consultores / residential triangle in Google Maps!)
export function isInDiag66UrbanWedge(wx, wz, pad = 0) {
  if (wz < 8.45 - pad || wz > 16.2 + pad) return false;
  const malezaEastEdge = getRuta207SectorCenterX(wz) + RUTA_207_HALF_WIDTH + 0.04 + DIAG_66_MALEZA_MAX_WIDTH;
  const diagWestEdge = getDiag66CenterX(wz) - 0.245 - 0.08;
  if (diagWestEdge - malezaEastEdge < 0.35) return false;
  if (Math.hypot(wx, wz) > 19.0 - pad) return false;
  return wx >= malezaEastEdge + pad && wx <= diagWestEdge - pad;
}

// NE Grid analytical centerlines (matching Google Maps reference, uniform 0.49 width, running straight to circular rim)
// Av. 60 (single ruler-straight secondary artery from C. 39 -> C. 41 -> Calle 43 -> C. 45 -> C. 45A -> Calle 47 -> Vía 207)
export const AV60_EAST_SLOPE = -0.094;
export const AV60_EAST_ANCHOR_X = 1.48;
export const AV60_EAST_ANCHOR_Z = -6.00;
export function getAv60EastCenterZ(wx) {
  return AV60_EAST_ANCHOR_Z + AV60_EAST_SLOPE * (wx - AV60_EAST_ANCHOR_X);
}
export const AV60_EAST_POLYLINE = [
  [AV60_EAST_ANCHOR_X, AV60_EAST_ANCHOR_Z], // Exact Bulevar C. 39 junction
  [3.88, getAv60EastCenterZ(3.88)],         // C. 41 south T-junction
  [7.557, getAv60EastCenterZ(7.557)],       // Calle 43 junction
  [10.017, getAv60EastCenterZ(10.017)],     // C. 45 junction
  [12.612, getAv60EastCenterZ(12.612)],     // C. 45A junction
  [16.314, getAv60EastCenterZ(16.314)],     // Calle 47 junction
  [17.92, getAv60EastCenterZ(17.92)],       // Exact Vía 207 NE junction (r=19.44)
];

// Av. 58A NE (C. 39 -> Calle 43 -> C. 45 -> C. 45A -> Vía 207 NE junction)
export const AV58A_NE_POLYLINE = [
  [1.52, -8.85],  // Exact Bulevar C. 39 junction
  [8.25, -9.20],  // Calle 43 junction
  [10.80, -9.35], // C. 45 junction
  [13.45, -9.50], // C. 45A junction
  [16.65, -9.58], // Exact Vía 207 NE junction (r=19.21)
];

export function getAv58ANeCenterZ(wx) {
  const pts = AV58A_NE_POLYLINE;
  if (wx <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    if (wx <= x1) return z0 + ((z1 - z0) / (x1 - x0)) * (wx - x0);
  }
  return pts[pts.length - 1][1];
}

// Av. 58 NE (C. 39 -> C. 41 -> Calle 43 -> C. 45)
export const AV58_NE_POLYLINE = [
  [1.38, -11.15], // Exact Bulevar C. 39 junction
  [4.95, -11.40], // C. 41 north start junction
  [8.85, -11.65], // Calle 43 junction
  [11.42, -11.82], // C. 45 junction
];

export function getAv58NeCenterZ(wx) {
  const [[x0, z0], , , [x1, z1]] = AV58_NE_POLYLINE;
  return z0 + ((z1 - z0) / (x1 - x0)) * (wx - x0);
}

// Av. 56 NE (C. 39 -> C. 41 -> Calle 43 -> C. 45 -> NE circular rim)
export const AV56_NE_POLYLINE = [
  [1.02, -16.45], // Exact Bulevar C. 39 junction
  [5.85, -16.05], // C. 41 junction
  [10.12, -15.70], // Calle 43 junction
  [12.55, -15.50], // C. 45 / NE rim junction (r=19.94 -> clipped cleanly at rim)
];

export function getAv56NeCenterZ(wx) {
  const [[x0, z0], , , [x1, z1]] = AV56_NE_POLYLINE;
  return z0 + ((z1 - z0) / (x1 - x0)) * (wx - x0);
}

// C. 41 North (Av. 58 -> Av. 56 -> north circular rim)
export const CALLE_41_NORTH_POLYLINE = [
  [4.95, -11.40], // Exact Av. 58 junction
  [5.85, -16.05], // Exact Av. 56 junction
  [6.38, -18.78], // North circular rim (r=19.83)
];

export function getCalle41NorthCenterX(wz) {
  const [[x0, z0], , [x1, z1]] = CALLE_41_NORTH_POLYLINE;
  return x0 + ((x1 - x0) / (z1 - z0)) * (wz - z0);
}

// C. 41 South connector opening cleanly into straightened Av. 60 (removes dead-end cap/sidewalk slab)
export const CALLE_41_SOUTH_CONNECTOR = [
  [3.88, getAv60EastCenterZ(3.88)], // Exact T-junction on Av. 60
  [3.84, -4.50],                    // Clean merge into straight C. 41 corridor south of Av. 60
];

// C. 45A North (Av. 58A -> NE circular rim)
export const CALLE_45A_NORTH_POLYLINE = [
  [13.45, -9.50],  // Exact Av. 58A junction
  [14.85, -13.20], // NE circular rim (r=19.87)
];

export function getCalle45ANorthCenterX(wz) {
  const [[x0, z0], [x1, z1]] = CALLE_45A_NORTH_POLYLINE;
  return x0 + ((x1 - x0) / (z1 - z0)) * (wz - z0);
}

// Av. 62 (continuous straight avenue from dead-end west of C. 45A across Calle 47 & Vía 207 to C. 49)
// Aligned directly along the north edge of Parque Okayama's northern house row
export const AV62_SLOPE = 0.1683;
export const AV62_ANCHOR_X = 17.26; // Exact Vía 207 centerline at z = -3.20
export const AV62_ANCHOR_Z = -3.20;
export const AV62_POLYLINE = [
  [10.95, AV62_ANCHOR_Z + AV62_SLOPE * (10.95 - AV62_ANCHOR_X)], // Crisp dead-end east of Parque Villa Peperonni / west of C. 45A
  [AV62_ANCHOR_X, AV62_ANCHOR_Z],                                 // Exact Vía 207 junction
  [19.32, -2.85],                                                 // Exact C. 49 NE corner of Parque Okayama (r=19.53, inside rim!)
];

export function getAv62CenterZ(wx) {
  return AV62_ANCHOR_Z + AV62_SLOPE * (wx - AV62_ANCHOR_X);
}

// Av. 62A (ruler-straight parallel avenue connecting C. 45 -> C. 45A -> Calle 47 -> Vía 207)
export const AV62A_SLOPE = 0.2119;
export const AV62A_POLYLINE = [
  [8.77, -2.58],  // Exact C. 45 junction
  [10.82, -2.14], // Exact C. 45A junction
  [13.65, -1.55], // Exact Calle 47 junction
  [16.32, -0.98], // Exact Vía 207 junction
];

export function getAv62ACenterZ(wx) {
  const [[x0, z0], , , [x1, z1]] = AV62A_POLYLINE;
  return z0 + ((z1 - z0) / (x1 - x0)) * (wx - x0);
}

// Av. 64A (short east branch off C. 49 across from Parque Okayama)
export const AV64A_POLYLINE = [
  [17.58, 1.50], // Exact C. 49 junction
  [18.95, 1.86], // East toward rim
];

// Av. 66 East continuation (south border of Parque Okayama: Vía 207 -> C. 49 -> C. 49A)
export const AV66_OKAYAMA_POLYLINE = [
  [14.35, 2.70], // Smooth junction dead-center on Vía 207
  [16.64, 3.84], // C. 49 junction
  [18.45, 4.38], // C. 49A junction
];

export function getAv66OkayamaCenterZ(wx) {
  const pts = AV66_OKAYAMA_POLYLINE;
  if (wx <= pts[1][0]) {
    return pts[0][1] + ((pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0])) * (wx - pts[0][0]);
  }
  return pts[1][1] + ((pts[2][1] - pts[1][1]) / (pts[2][0] - pts[1][0])) * (wx - pts[1][0]);
}

// C. 49 (east border of Parque Okayama from Av. 62 across Av. 66 East down to Av. 68A)
// Extended straight north collinear with [18.18, 0.00] -> [16.64, 3.84] to meet the aligned Av. 62!
export const CALLE_49_POLYLINE = [
  [19.32, -2.85], // Exact Av. 62 NE corner of Parque Okayama (r=19.53, inside rim!)
  [18.18, 0.00],  // Mid-north Parque Okayama east border (collinear)
  [16.64, 3.84],  // Av. 66 East junction
  [14.36, 8.42],  // Av. 68A junction
];

export function getCalle49CenterX(wz) {
  const pts = CALLE_49_POLYLINE;
  if (wz <= pts[2][1]) {
    return pts[1][0] + ((pts[2][0] - pts[1][0]) / (pts[2][1] - pts[1][1])) * (wz - pts[1][1]);
  }
  return pts[2][0] + ((pts[3][0] - pts[2][0]) / (pts[3][1] - pts[2][1])) * (wz - pts[2][1]);
}

// C. 49A (one block east of C. 49, south of Av. 66 East toward Av. 68A)
export const CALLE_49A_POLYLINE = [
  [18.45, 4.38], // Av. 66 East junction
  [17.15, 8.68], // South toward Av. 68A (clipped cleanly by circular rim)
];

export function getCalle49ACenterX(wz) {
  const [[x0, z0], [x1, z1]] = CALLE_49A_POLYLINE;
  return x0 + ((x1 - x0) / (z1 - z0)) * (wz - z0);
}

// Av. 68A (curves smoothly SE from Diag. 66 across C. 49 toward C. 49A)
export const AV68A_POLYLINE = [
  [12.63, 7.45], // Smooth junction dead-center on Diag. 66
  [13.42, 8.02], // Gentle curve apex
  [14.36, 8.42], // C. 49 junction
  [17.10, 9.02], // East toward C. 49A
];

export function getAv68ACenterZ(wx) {
  const pts = AV68A_POLYLINE;
  if (wx <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    if (wx <= x1) {
      return z0 + ((z1 - z0) / (x1 - x0)) * (wx - x0);
    }
  }
  const [xa, za] = pts[pts.length - 2];
  const [xb, zb] = pts[pts.length - 1];
  return zb + ((zb - za) / (xb - xa)) * (wx - xb);
}

export function getCalle43CenterX(wz) {
  return 5.75 + CALLE_43_SLOPE * wz;
}

export function getCalle45CenterX(wz) {
  return 8.01 + CALLE_45_SLOPE * wz;
}

export function getCalle45ACenterX(wz) {
  return 10.04 + CALLE_45A_SLOPE * wz;
}

export const CHURCH_LOT_BOUNDS = { minX: 5.30, maxX: 7.20, minZ: 1.35, maxZ: 3.15 };

// Rotated Iglesia El Bosque lot flush with Calle 43 (west), C. 45 (east), and Av. 66 (south)
export function isInChurchLot(wx, wz, pad = 0) {
  const westCurb = getCalle43CenterX(wz) + 0.245 / CALLE_43_NORM_INV;
  const eastCurb = getCalle45CenterX(wz) - 0.245 / CALLE_45_NORM_INV;
  const southCurb = getAv66EastCenterZ(wx) - 0.245 / AV66_EAST_NORM_INV;
  const northLine = getAv66EastCenterZ(wx) - 2.08;
  return (
    wx >= westCurb - pad &&
    wx <= eastCurb + pad &&
    wz >= northLine - pad &&
    wz <= southCurb + pad
  );
}

// Parque del Grafitti east of Iglesia El Bosque (between C. 45 and C. 45A on the north side of Av. 66)
export function isInChurchMiniPark(wx, wz, pad = 0) {
  const westCurb = getCalle45CenterX(wz) + 0.245 / CALLE_45_NORM_INV;
  const eastCurb = getCalle45ACenterX(wz) - 0.245 / CALLE_45A_NORM_INV;
  const southCurb = getAv66EastCenterZ(wx) - 0.245 / AV66_EAST_NORM_INV;
  const northLine = getAv66EastCenterZ(wx) - 2.18;
  return (
    wx >= westCurb - pad &&
    wx <= eastCurb + pad &&
    wz >= northLine - pad &&
    wz <= southCurb + pad
  );
}

// Authentic Parque Okayama footprint (San Francisco de Dos Ríos, east of Vía 207,
// north of Av. 66 East, west of C. 49, extended north to sit flush behind the north-edge house row on Av. 62)
export const OKAYAMA_PARK_CENTER = {
  x: 16.82,
  z: 0.55,
  count: 460,
  radius: 1.55,
  clearRadius: 1.32,
};

export function getOkayamaNorthLineZ(wx) {
  return -2.10 + AV62_SLOPE * (wx - AV62_ANCHOR_X);
}

export function isInOkayamaPark(wx, wz, pad = 0) {
  if (wx < 14.0 - pad || wx > 19.5 + pad || wz < -3.4 - pad || wz > 3.9 + pad) return false;
  const westCurb = getRuta207SectorCenterX(wz) + RUTA_207_HALF_WIDTH + 0.03;
  const eastCurb = getCalle49CenterX(wz) - 0.285;
  const southCurb = getAv66OkayamaCenterZ(wx) - 0.285;
  const northLine = getOkayamaNorthLineZ(wx);
  return (
    wx >= westCurb - pad &&
    wx <= eastCurb + pad &&
    wz >= northLine - pad &&
    wz <= southCurb + pad
  );
}

// Buildable north-edge strip ("en el puro filo") right between aligned Av. 62 and Parque Okayama's lawn
export function isInOkayamaNorthRow(wx, wz, pad = 0) {
  if (wx < 16.6 - pad || wx > 19.4 + pad || wz < -3.2 - pad || wz > -1.5 + pad) return false;
  const westCurb = getRuta207SectorCenterX(wz) + RUTA_207_HALF_WIDTH + 0.04;
  const eastCurb = getCalle49CenterX(wz) - 0.285;
  const northCurb = getAv62CenterZ(wx) + 0.245;
  const southLine = getOkayamaNorthLineZ(wx);
  return (
    wx >= westCurb - pad &&
    wx <= eastCurb + pad &&
    wz >= northCurb - pad &&
    wz <= southLine + pad
  );
}

// Slanted urban corridor between Calle 47 and Vía 207 (Av. 62 down to Av. 66), filled with
// street-parallel row houses in eastOkayamaDistrict.js so there are zero crooked gaps
export function isInCalle47Via207Block(wx, wz, pad = 0) {
  // Keep traffic.js mini-plaza islands out of Peri San Antonio, East Mini Plaza,
  // Parque Los Dorados / Salón Comunal frontage, and the tributary creek canyon banks
  if (
    isInPeriSanAntonio(wx, wz, pad) ||
    isInEastSouthCommercialFrontage(wx, wz, pad) ||
    isInLosDoradosSalonPlazaZone(wx, wz, pad + 0.45) ||
    isInTiribiTributaryCorridor(wx, wz, pad + 0.55)
  ) return true;
  if (wz < -3.85 - pad || wz > 4.65 + pad) return false;
  if (wz < getAv62CenterZ(wx) + 0.24 - pad) return false;
  if (wz > getAv66EastCenterZ(wx) - 0.24 + pad) return false;
  const westEdge = getCalle47CenterX(wz) + 0.24;
  const eastEdge = getRuta207SectorCenterX(wz) - RUTA_207_HALF_WIDTH - 0.04;
  if (eastEdge <= westEdge) return false;
  return wx >= westEdge - pad && wx <= eastEdge + pad;
}

export const CALLE_35_AV66_Z = 1.30;
export const CALLE_35_AV66_X = -7.24;
export const CALLE_35_NORTH_SLOPE = -0.116; // Straight Av. 58 -> Av. 58A -> Av. 60 -> Parque El Bosque -> Av. 66
export const CALLE_35_SOUTH_SLOPE = -0.233; // Straight Av. 66 -> Av. 68 (matches southern urban grid)
const CALLE_35_NORTH_NORM_INV = 1 / Math.hypot(1, CALLE_35_NORTH_SLOPE); // 0.993339

export function getCalle35CenterX(wz) {
  if (wz <= CALLE_35_AV66_Z) {
    return CALLE_35_AV66_X + CALLE_35_NORTH_SLOPE * (wz - CALLE_35_AV66_Z);
  }
  return CALLE_35_AV66_X + CALLE_35_SOUTH_SLOPE * (wz - CALLE_35_AV66_Z);
}

export function getParkWestEdgeX(wz) {
  // Exact east curb of ruler-straight Calle 35 (half-width 0.245 projected onto X)
  // Aligns dead-straight with Calle 35 north of Av. 60 and south of Av. 66 with zero jog
  return getCalle35CenterX(wz) + 0.245 / CALLE_35_NORTH_NORM_INV;
}

export function isInCentralPark(wx, wz) {
  // Av. 60 runs straight horizontally along z = -5.74 on the north edge of Parque El Bosque
  const northEdge = -5.74;
  const southEdge = 1.20 + 0.115 * (wx + 5.8);
  const westEdge = getParkWestEdgeX(wz);
  const eastEdge = getBoulevardCenterX(wz) - 0.66;
  return (
    wx >= westEdge &&
    wx <= eastEdge &&
    wz >= northEdge &&
    wz <= southEdge
  );
}

// Exact analytical signed distance to Parque El Bosque's 4 boundaries (>0 inside, 0 on border, <0 outside)
export function getCentralParkSignedDist(wx, wz) {
  const northEdge = -5.74;
  const southEdge = 1.20 + 0.115 * (wx + 5.8);
  const westEdge = getParkWestEdgeX(wz);
  const eastEdge = getBoulevardCenterX(wz) - 0.66;
  const dNorth = wz - northEdge;
  const dSouth = (southEdge - wz) * 0.9934524; // 1 / hypot(1, 0.115)
  const dWest = (wx - westEdge) * CALLE_35_NORTH_NORM_INV;
  const dEast = (eastEdge - wx) * 0.989;
  return Math.min(dNorth, dSouth, dWest, dEast);
}

export function isInCentralParkResidentialRing(wx, wz) {
  if (isInCentralPark(wx, wz)) return false;
  return wx >= -8.8 && wx <= 2.4 && wz >= -9.0 && wz <= 4.2;
}

export function isInMiniPlanche(wx, wz, pad = 0) {
  return (
    Math.abs(wx - MINI_PLANCHE.x) <= MINI_PLANCHE.w * 0.5 + pad &&
    Math.abs(wz - MINI_PLANCHE.z) <= MINI_PLANCHE.d * 0.5 + pad
  );
}

export function isInNorthernPlayground(wx, wz, pad = 0) {
  return (
    Math.abs(wx - NORTH_PLAYGROUND.x) <= NORTH_PLAYGROUND.w * 0.5 + pad &&
    Math.abs(wz - NORTH_PLAYGROUND.z) <= NORTH_PLAYGROUND.d * 0.5 + pad
  );
}

// Parque Arpoza / Parque La Copa (NW block between C. 35, Av. 56, C. 39 frontage & Av. 58)
export const ARPOZA_PARK_CENTER = { x: -3.20, z: -14.15 };

export function isInArpozaPark(wx, wz, pad = 0) {
  if (wx < -5.80 - pad || wx > -1.00 + pad || wz < -15.70 - pad || wz > -12.60 + pad) return false;
  const westEdge = getCalle35CenterX(wz) + 0.26;
  const eastEdge = -1.18;
  const northEdge = -15.35 + 0.06 * (wx + 3.20);
  const southEdge = -12.95 + 0.08 * (wx + 3.20);
  return (
    wx >= westEdge - pad &&
    wx <= eastEdge + pad &&
    wz >= northEdge - pad &&
    wz <= southEdge + pad
  );
}

// Parque Villa Peperonni (NE block east of C. 45, north of Av. 62A, south of Av. 60 house row)
export const BOSQUE_TRES_PARK_CENTER = { x: 10.02, z: -4.15 };

export function isInBosqueTresPark(wx, wz, pad = 0) {
  if (wx < 8.80 - pad || wx > 11.40 + pad || wz < -5.60 - pad || wz > -2.35 + pad) return false;
  const westEdge = getCalle45CenterX(wz) + 0.265;
  const eastEdge = Math.min(getCalle45ACenterX(wz) - 0.265, 10.68);
  const northEdge = -5.25 + 0.08 * (wx - 10.20);
  const southEdge = getAv62ACenterZ(wx) - 0.265;
  return (
    wx >= westEdge - pad &&
    wx <= eastEdge + pad &&
    wz >= northEdge - pad &&
    wz <= southEdge + pad
  );
}

// Compact corner green pocket east of Av. 66A/66B houses hugging Ruta 207 (matches Google Maps)
export const AV66B_POCKET_CENTER = { x: 10.36, z: 7.42 };

export function isInAv66bPocketPark(wx, wz, pad = 0) {
  if (wx < 9.95 - pad || wx > 11.20 + pad || wz < 6.90 - pad || wz > 7.90 + pad) return false;
  const r207West = getRuta207SectorCenterX(wz) - RUTA_207_HALF_WIDTH - 0.08;
  const northEdge = Math.max(getAv66AEastCenterZ(wx) + 0.52, 7.04);
  const southEdge = 7.80;
  return (
    wx >= 10.02 - pad &&
    wx <= r207West + pad &&
    wz >= northEdge - pad &&
    wz <= southEdge + pad
  );
}

// Western neighborhood green pockets from TerraPrinter / OSM (C. 31, C. 31A, Quebrada Méndez)
export const WEST_POCKET_CENTERS = [
  { id: "c31", x: -12.88, z: -8.30 },
  { id: "c31a", x: -12.55, z: -4.90 },
  { id: "quebrada_mendez", x: -14.85, z: 6.45 },
];

export function isInWestPocketParks(wx, wz, pad = 0) {
  const p1 =
    wx >= -13.28 - pad &&
    wx <= -12.48 + pad &&
    wz >= -9.05 - pad &&
    wz <= -7.55 + pad;
  const p2 =
    wx >= -13.05 - pad &&
    wx <= -12.05 + pad &&
    wz >= -5.35 - pad &&
    wz <= -4.45 + pad;
  const av66aWestSouth = 6.30 + 0.48 * (wx + 12.60) + 0.44;
  const p3 =
    wx >= -16.10 - pad &&
    wx <= -13.65 + pad &&
    wz >= Math.max(5.55, av66aWestSouth) - pad &&
    wz <= 7.15 + pad;
  return p1 || p2 || p3;
}

export function isInLaCopaPark(wx, wz) {
  return isInArpozaPark(wx, wz);
}

export function isInLaCopaCourt(wx, wz, pad = 0) {
  return (
    Math.abs(wx - -3.55) <= 0.42 + pad &&
    Math.abs(wz - -14.88) <= 0.26 + pad
  );
}

export function isInSaucesPark(wx, wz) {
  return false;
}

export function isInAnyNeighborhoodPark(wx, wz) {
  return (
    isInCentralPark(wx, wz) ||
    isInChurchMiniPark(wx, wz) ||
    isInOkayamaPark(wx, wz) ||
    isInClavelonesPark(wx, wz) ||
    isInSauquitosPark(wx, wz) ||
    isInLosDoradosPark(wx, wz) ||
    isInParqueBamboo(wx, wz) ||
    isInArpozaPark(wx, wz) ||
    isInBosqueTresPark(wx, wz) ||
    isInAv66bPocketPark(wx, wz) ||
    isInWestPocketParks(wx, wz)
  );
}

// Exact widened original GLB walkway layout for Parque El Bosque:
// Circle centered at (-2.19, -1.25), radius ~1.18, slightly wider halfWidth 0.132,
// plus its original 4 corner/perimeter radials & planché link — 100% flush with grass!
export const PARK_WALKWAY_CIRCLE = { cx: -2.19, cz: -1.25, radius: 1.18, halfWidth: 0.132 };

export const PARK_WALKWAY_RADIALS = [
  [-2.19 - 0.84, -1.25 - 0.84, -5.58, -5.56], // NW to Av.60 / C.35
  [-2.19 + 0.84, -1.25 - 0.84, 0.46, -5.54],  // NE to Av.60 / C.39
  [-2.19 - 0.84, -1.25 + 0.84, -5.75, 0.92],  // SW to Av.66 / C.35
  [-2.19 + 0.84, -1.25 + 0.84, -0.52, 1.50],  // SE to Av.66 / C.39
  [-2.19 - 1.18, -1.25, -4.25, -1.66],        // West connector to Planché NW
];

function distToSegment2D(px, pz, x0, z0, x1, z1) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - x0, pz - z0);
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / lenSq));
  const qx = x0 + t * dx;
  const qz = z0 + t * dz;
  return Math.hypot(px - qx, pz - qz);
}

export function getParkWalkwayDistance(wx, wz) {
  const dCircle = Math.abs(Math.hypot(wx - PARK_WALKWAY_CIRCLE.cx, wz - PARK_WALKWAY_CIRCLE.cz) - PARK_WALKWAY_CIRCLE.radius);
  let minD = dCircle;
  for (let i = 0; i < PARK_WALKWAY_RADIALS.length; i++) {
    const r = PARK_WALKWAY_RADIALS[i];
    const d = distToSegment2D(wx, wz, r[0], r[1], r[2], r[3]);
    if (d < minD) minD = d;
  }
  return minD;
}

export function isPointOnParkWalkway(wx, wz, halfWidth = PARK_WALKWAY_CIRCLE.halfWidth) {
  if (!isInCentralPark(wx, wz)) return false;
  return getParkWalkwayDistance(wx, wz) <= halfWidth;
}

export function getArpozaWalkwayDistance(wx, wz) {
  const d1 = distToSegment2D(wx, wz, -4.65, -15.05, -3.20, -14.48);
  const d2 = distToSegment2D(wx, wz, -3.20, -14.48, -1.62, -14.82);
  const d3 = distToSegment2D(wx, wz, -3.20, -14.48, -3.05, -13.22);
  return Math.min(d1, d2, d3);
}

export function isPointOnArpozaWalkway(wx, wz, halfWidth = 0.095) {
  if (!isInArpozaPark(wx, wz)) return false;
  return getArpozaWalkwayDistance(wx, wz) <= halfWidth || isInLaCopaCourt(wx, wz, 0.02);
}

// Deterministic LCG PRNG for procedural Costa Rican flora & barrio placement
export function createSeededRng(seed = 102026) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
