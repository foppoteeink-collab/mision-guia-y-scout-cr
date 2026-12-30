import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import {
  BOULEVARD_END_Z,
  BOULEVARD_MEDIAN_CONFIG,
  BOULEVARD_MEDIAN_HALF_WIDTH,
  BOULEVARD_MEDIAN_TOP_OFFSET,
  computeBoulevardMedianSegments,
  createSeededRng,
  getBoulevardCenterX,
  sampleBoulevardMedianCapsulePoints,
  setBoulevardMedianSegments,
  isInArpozaPark,
  isInAv66bPocketPark,
  isInBosqueTresPark,
  isInBoulevardMedian,
  isInBulevarEndLandmark,
  isInCentralPark,
  isInChurchLot,
  isInChurchMiniPark,
  isInEastSouthCommercialFrontage,
  isInMiniPlanche,
  isInNorthernPlayground,
  isInPeriSanAntonio,
  isInScoutRiverAccessTrail,
  isInTiribiTributaryWater,
  isInTiribiWater,
  isInWestPocketParks,
  isOnAv11TributaryBridge,
  isOnDiag66Bridge,
  isOnParqueBambooAccessPoint,
  isOnRuta207Bridge,
  isOnTiribiCorridorAccessPoint,
  isPointOnArpozaWalkway,
  isPointOnParkWalkway,
} from "./geometry.js";
import { getBarkMaps, getSoftContactShadowTexture } from "./proceduralTextures.js";
import { WORLD_PALETTE, clampAlbedoHex } from "./artDirection.js";

// =========================================================================
// NATIVE COSTA RICAN BOTANICAL CATALOG (8 SPECIES WITH DISTINCT SILHOUETTES)
// =========================================================================
export const COSTA_RICAN_TREE_SPECIES = Object.freeze({
  guanacaste: {
    id: "guanacaste",
    commonName: "Guanacaste (Árbol Nacional)",
    silhouette: "umbrella",
    barkHex: 0x6f523b,
    foliageHexes: [0x2b7236, 0x38883e, 0x4b9e45],
    blossomHexes: [],
    shadowScale: 1.55,
    trunkScale: [1.45, 1.12, 1.45],
  },
  roble_sabana: {
    id: "roble_sabana",
    commonName: "Roble de Sabana",
    silhouette: "flowering_broad",
    barkHex: 0x867464,
    foliageHexes: [0x357c3d, 0x469247],
    blossomHexes: [0xf276b4, 0xf8a0cc, 0xfce1ef],
    shadowScale: 1.15,
    trunkScale: [1.02, 1.04, 1.02],
  },
  corteza_amarilla: {
    id: "corteza_amarilla",
    commonName: "Corteza Amarilla",
    silhouette: "flowering_broad",
    barkHex: 0x614734,
    foliageHexes: [0x3f7b35, 0x52923d],
    blossomHexes: [0xfacc15, 0xebb718, 0xfde047],
    shadowScale: 1.12,
    trunkScale: [0.98, 1.02, 0.98],
  },
  jacaranda: {
    id: "jacaranda",
    commonName: "Jacaranda",
    silhouette: "flowering_broad",
    barkHex: 0x766457,
    foliageHexes: [0x327f48, 0x429454],
    blossomHexes: [0x9268f6, 0xae92fa, 0xc8bafd],
    shadowScale: 1.14,
    trunkScale: [0.96, 1.06, 0.96],
  },
  poro: {
    id: "poro",
    commonName: "Poró Gigante",
    silhouette: "flowering_broad",
    barkHex: 0x6e533c,
    foliageHexes: [0x2e7536, 0x3d8b41],
    blossomHexes: [0xec6218, 0xf97a22, 0xfb9644],
    shadowScale: 1.15,
    trunkScale: [1.06, 1.00, 1.06],
  },
  higueron: {
    id: "higueron",
    commonName: "Higuerón / Ceiba",
    silhouette: "dense_rainforest",
    barkHex: 0x6a5544,
    foliageHexes: [0x246835, 0x317d3d, 0x429446],
    blossomHexes: [],
    shadowScale: 1.38,
    trunkScale: [1.34, 1.06, 1.34],
  },
  palma_real: {
    id: "palma_real",
    commonName: "Palma Real",
    silhouette: "palm",
    barkHex: 0x9b9082,
    foliageHexes: [0x2d843a, 0x3c9844, 0x4eab4e],
    blossomHexes: [],
    shadowScale: 0.92,
    trunkScale: [0.80, 1.52, 0.80],
  },
  cipres: {
    id: "cipres",
    commonName: "Ciprés de Montaña",
    silhouette: "conifer",
    barkHex: 0x5c3f2a,
    foliageHexes: [0x1f5934, 0x296e3f, 0x34824a],
    blossomHexes: [],
    shadowScale: 0.86,
    trunkScale: [0.92, 0.92, 0.92],
  },
});

export const COSTA_RICAN_SPECIES_LIST = Object.freeze(Object.keys(COSTA_RICAN_TREE_SPECIES));
export const BOULEVARD_UNIFORM_SPECIES = "roble_sabana";

// =========================================================================
// CENTRALIZED FLORA WORLD CONTEXT & MASTER ROAD/BRIDGE GUARD
// =========================================================================
const _floraWorldCtx = {
  getWalkableGroundY: null,
  isNearRoad: null,
  isRoadCell: null,
  worldToNavGrid: null,
  roadGrid: null,
};
const _floraFilterStats = {
  filteredRoadsOrBridges: 0,
  regrounded: 0,
  sanitizedBoxyBushes: 0,
};

/**
 * Configures global ground-anchoring & anti-road/bridge guard callbacks for all flora swaps.
 * Resets filter statistics for the new world build.
 */
export function setFloraWorldContext(ctx = {}) {
  _floraWorldCtx.getWalkableGroundY =
    typeof ctx.getWalkableGroundY === "function" ? ctx.getWalkableGroundY : null;
  _floraWorldCtx.isNearRoad =
    typeof ctx.isNearRoad === "function" ? ctx.isNearRoad : null;
  _floraWorldCtx.isRoadCell =
    typeof ctx.isRoadCell === "function" ? ctx.isRoadCell : null;
  _floraWorldCtx.worldToNavGrid =
    typeof ctx.worldToNavGrid === "function" ? ctx.worldToNavGrid : null;
  _floraWorldCtx.roadGrid = ctx.roadGrid || null;
  _floraFilterStats.filteredRoadsOrBridges = 0;
  _floraFilterStats.regrounded = 0;
  _floraFilterStats.sanitizedBoxyBushes = 0;
}

export function getFloraFilterStats() {
  return { ..._floraFilterStats };
}

function _isCtxSingleRoadCell(x, z) {
  if (!_floraWorldCtx.worldToNavGrid || !_floraWorldCtx.roadGrid) return false;
  const cell = _floraWorldCtx.worldToNavGrid(x, z);
  if (!cell) return false;
  const { gx, gz } = cell;
  if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) return false;
  return _floraWorldCtx.roadGrid[gz * NAV_RES + gx] === 1;
}

/**
 * Master anti-asphalt and anti-bridge guard used across all city sectors and registerFloraGlbSwap.
 */
export function isFloraSpotClearOfRoadsAndBridges(
  x,
  z,
  { pad = 0.42, allowBoulevardMedian = false, allowBulevarEndIsland = false } = {}
) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const safePad = Math.max(0.42, pad);
  if (
    isOnRuta207Bridge(x, z, safePad) ||
    isOnDiag66Bridge(x, z, safePad) ||
    isOnAv11TributaryBridge(x, z, safePad)
  ) {
    return false;
  }
  if (allowBulevarEndIsland) return true;
  if (
    allowBoulevardMedian &&
    isInBoulevardMedian(x, z, 0.02) &&
    Math.abs(x - getBoulevardCenterX(z)) <= BOULEVARD_MEDIAN_HALF_WIDTH
  ) {
    return true;
  }
  if (_floraWorldCtx.isRoadCell && _floraWorldCtx.isRoadCell(x, z)) return false;
  if (_floraWorldCtx.isNearRoad && _floraWorldCtx.isNearRoad(x, z, safePad)) return false;
  if (_floraWorldCtx.worldToNavGrid && _floraWorldCtx.roadGrid) {
    if (_isCtxSingleRoadCell(x, z)) return false;
    const diag = safePad * 0.7071;
    if (
      _isCtxSingleRoadCell(x + safePad, z) ||
      _isCtxSingleRoadCell(x - safePad, z) ||
      _isCtxSingleRoadCell(x, z + safePad) ||
      _isCtxSingleRoadCell(x, z - safePad) ||
      _isCtxSingleRoadCell(x + diag, z + diag) ||
      _isCtxSingleRoadCell(x + diag, z - diag) ||
      _isCtxSingleRoadCell(x - diag, z + diag) ||
      _isCtxSingleRoadCell(x - diag, z - diag)
    ) {
      return false;
    }
  }
  return true;
}

function sanitizeFloraPrefab(prefab, idx = 0) {
  if (prefab === "sn_arbusto") {
    _floraFilterStats.sanitizedBoxyBushes++;
    return idx % 3 === 0 ? "sn_helecho" : "sotobosque";
  }
  if (prefab === "sn_arbusto_flores") {
    _floraFilterStats.sanitizedBoxyBushes++;
    return idx % 2 === 0 ? "veranera" : "flores_clump";
  }
  return prefab;
}

// =========================================================================
// LIGHTWEIGHT 2D CIRCULAR TREE TRUNK COLLIDER REGISTRY (TRUNKS ONLY, FREE UNDER CANOPY)
// =========================================================================
const treeColliders = [];

/**
 * Computes a calibrated trunk-only collision radius from species and tree scale.
 * Keeps canopies 100% passable underneath while blocking walking/biking through solid trunks.
 */
export function computeTreeTrunkRadius(species, scale = 1.0, prefab = null) {
  const spec = COSTA_RICAN_TREE_SPECIES[species] || COSTA_RICAN_TREE_SPECIES.higueron;
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1.0;
  const trunkX = Array.isArray(spec.trunkScale) && Number.isFinite(spec.trunkScale[0])
    ? spec.trunkScale[0]
    : 1.0;
  // Calibrated trunk-only radius: thicker for Guanacaste, Higuerón & twisted trunks without blocking sidewalks/canopies
  if (prefab === "sn_retorcido_1" || prefab === "sn_retorcido_2") {
    return THREE.MathUtils.clamp(0.088 * s, 0.048, 0.128);
  }
  if (species === "guanacaste" || prefab === "guanacaste") {
    return THREE.MathUtils.clamp(0.062 * s * trunkX, 0.042, 0.118);
  }
  if (species === "higueron" || prefab === "higueron") {
    return THREE.MathUtils.clamp(0.060 * s * trunkX, 0.040, 0.114);
  }
  if (species === "palma_real" || prefab === "palma_1" || prefab === "palma_2") {
    return THREE.MathUtils.clamp(0.052 * s * trunkX, 0.036, 0.080);
  }
  const raw = 0.056 * s * trunkX;
  return THREE.MathUtils.clamp(raw, 0.038, 0.102);
}

/**
 * Clears all registered tree trunk colliders (called at world build start and in tests).
 */
export function resetTreeColliders() {
  treeColliders.length = 0;
}

/**
 * Registers a solid 2D circular tree trunk collider at (x, z) with given radius.
 * Skips invalid values, deduplicates near-identical trunks, and keeps Tiribí/park access trails open.
 */
export function registerTreeCollider(x, z, radius) {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius) || radius <= 0) {
    return false;
  }
  if (
    isOnTiribiCorridorAccessPoint(x, z, 0.14) ||
    isOnParqueBambooAccessPoint(x, z, 0.14) ||
    isInScoutRiverAccessTrail(x, z, 0.06)
  ) {
    return false;
  }
  const r = THREE.MathUtils.clamp(radius, 0.025, 0.130);
  for (let i = 0; i < treeColliders.length; i++) {
    const existing = treeColliders[i];
    const dx = existing.x - x;
    const dz = existing.z - z;
    if (dx * dx + dz * dz < 0.08 * 0.08) {
      if (r > existing.radius) existing.radius = r;
      return false;
    }
  }
  treeColliders.push({ x, z, radius: r });
  return true;
}

/**
 * Returns the live array of registered 2D circular tree trunk colliders ({ x, z, radius }).
 */
export function getTreeColliders() {
  return treeColliders;
}

/**
 * Pure 2D circular push-out collision resolver for tree trunks with smooth tangential sliding.
 * Works identically for walking, sprinting, and Scout Bike without blocking overhead canopies.
 */
export function resolvePlayerTreeCollision(
  px,
  pz,
  playerRadius,
  colliders = treeColliders,
  options = {}
) {
  if (!Array.isArray(colliders) || colliders.length === 0 || !(playerRadius > 0)) {
    return { x: px, z: pz, collided: false };
  }
  const isWalkableFn = typeof options?.isWalkable === "function" ? options.isWalkable : null;
  const hasPrev = Number.isFinite(options?.prevX) && Number.isFinite(options?.prevZ);
  const eps = 1e-4;

  let curX = px;
  let curZ = pz;
  let collided = false;
  let hitTrunk = null;

  for (let pass = 0; pass < 3; pass++) {
    let passHit = false;
    for (let i = 0; i < colliders.length; i++) {
      const t = colliders[i];
      if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.z) || !(t.radius > 0)) continue;
      const minDist = playerRadius + t.radius;
      const minDistSq = minDist * minDist;
      const dx = curX - t.x;
      const dz = curZ - t.z;
      const distSq = dx * dx + dz * dz;

      // Swept segment-vs-circle check so fast bike steps cannot tunnel or pop through trunk centers
      let sweptHit = false;
      let crossedCenter = false;
      if (hasPrev) {
        const vx = curX - options.prevX;
        const vz = curZ - options.prevZ;
        const segLenSq = vx * vx + vz * vz;
        if (segLenSq > 1e-10) {
          const pdx = options.prevX - t.x;
          const pdz = options.prevZ - t.z;
          const u = THREE.MathUtils.clamp((-pdx * vx - pdz * vz) / segLenSq, 0, 1);
          const cx = options.prevX + vx * u - t.x;
          const cz = options.prevZ + vz * u - t.z;
          if (cx * cx + cz * cz < minDistSq) {
            sweptHit = true;
            if (dx * pdx + dz * pdz < 0 || distSq >= minDistSq) {
              crossedCenter = true;
            }
          }
        }
      }

      if (distSq >= minDistSq && !sweptHit) continue;

      let nx = 1;
      let nz = 0;
      if (crossedCenter && hasPrev) {
        const pdx = options.prevX - t.x;
        const pdz = options.prevZ - t.z;
        const pLen = Math.hypot(pdx, pdz);
        if (pLen > 1e-6) {
          nx = pdx / pLen;
          nz = pdz / pLen;
        }
      } else if (distSq > 1e-10) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        nz = dz / dist;
      } else if (hasPrev) {
        const pdx = options.prevX - t.x;
        const pdz = options.prevZ - t.z;
        const pLen = Math.hypot(pdx, pdz);
        if (pLen > 1e-6) {
          nx = pdx / pLen;
          nz = pdz / pLen;
        }
      }

      const pushDist = minDist + eps;
      const candX = t.x + nx * pushDist;
      const candZ = t.z + nz * pushDist;

      if (!isWalkableFn || isWalkableFn(candX, candZ)) {
        curX = candX;
        curZ = candZ;
      } else {
        const baseAng = Math.atan2(nz, nx);
        const angleOffsets = [
          Math.PI * 0.25,
          -Math.PI * 0.25,
          Math.PI * 0.5,
          -Math.PI * 0.5,
          Math.PI * 0.75,
          -Math.PI * 0.75,
          Math.PI,
        ];
        let resolved = false;
        for (let a = 0; a < angleOffsets.length; a++) {
          const ang = baseAng + angleOffsets[a];
          const ax = t.x + Math.cos(ang) * pushDist;
          const az = t.z + Math.sin(ang) * pushDist;
          if (isWalkableFn(ax, az)) {
            curX = ax;
            curZ = az;
            resolved = true;
            break;
          }
        }
        if (!resolved && hasPrev) {
          const prevDistSq =
            (options.prevX - t.x) * (options.prevX - t.x) +
            (options.prevZ - t.z) * (options.prevZ - t.z);
          if (prevDistSq >= (minDist - 1e-4) * (minDist - 1e-4) && isWalkableFn(options.prevX, options.prevZ)) {
            curX = options.prevX;
            curZ = options.prevZ;
            resolved = true;
          }
        }
        if (!resolved) {
          curX = candX;
          curZ = candZ;
        }
      }

      collided = true;
      passHit = true;
      hitTrunk = t;
    }
    if (!passHit) break;
  }

  return { x: curX, z: curZ, collided, hitTrunk };
}

/**
 * Deterministic species picker tuned by ecological zone:
 * - "central_park" (Parque El Bosque): rich showcase of all 8 species with Guanacaste anchors & blooms
 * - "okayama" (Parque Okayama): iconic pink Roble de Sabana (Sakura CR), Corteza Amarilla, Palma Real & Higuerón
 * - "park" (all other neighborhood parks & green pockets): diverse tropical mix of all native species
 * - "boulevard": lush multi-species mix of native Costa Rican trees lining the entire Calle 39 median
 * - "riparian": lush Higuerón, Guanacaste, Poró, Roble de Sabana & Palma Real along Río Tiribí
 */
export function pickNativeCostaRicanSpecies(rng, zoneType = "park") {
  const r = rng();
  if (zoneType === "boulevard") {
    if (r < 0.08) return "roble_sabana";
    if (r < 0.34) return "higueron";
    if (r < 0.56) return "guanacaste";
    if (r < 0.68) return "corteza_amarilla";
    if (r < 0.78) return "jacaranda";
    if (r < 0.90) return "poro";
    return "cipres";
  }
  if (zoneType === "okayama") {
    if (r < 0.16) return "roble_sabana";
    if (r < 0.32) return "corteza_amarilla";
    if (r < 0.48) return "palma_real";
    if (r < 0.58) return "jacaranda";
    if (r < 0.78) return "higueron";
    return "guanacaste";
  }
  if (zoneType === "central_park") {
    if (r < 0.16) return "guanacaste";
    if (r < 0.24) return "roble_sabana";
    if (r < 0.36) return "corteza_amarilla";
    if (r < 0.46) return "jacaranda";
    if (r < 0.60) return "poro";
    if (r < 0.78) return "higueron";
    if (r < 0.88) return "palma_real";
    return "cipres";
  }
  if (zoneType === "riparian") {
    if (r < 0.28) return "higueron";
    if (r < 0.50) return "guanacaste";
    if (r < 0.56) return "roble_sabana";
    if (r < 0.74) return "poro";
    if (r < 0.88) return "palma_real";
    return "cipres";
  }
  // General neighborhood parks & green pockets
  if (r < 0.18) return "guanacaste";
  if (r < 0.25) return "roble_sabana";
  if (r < 0.36) return "corteza_amarilla";
  if (r < 0.46) return "jacaranda";
  if (r < 0.60) return "poro";
  if (r < 0.78) return "higueron";
  if (r < 0.88) return "palma_real";
  return "cipres";
}

/**
 * Pure descriptor generator for a single Costa Rican tree instance.
 * Returns structured arrays of parts (trunk, branches, canopyClumps, umbrellaPads,
 * blossomClumps, palmFronds, coniferTiers) for fast GPU InstancedMesh batching and unit testing.
 */
export function buildNativeTreeParts(tree, rng = () => 0.5) {
  const spec = COSTA_RICAN_TREE_SPECIES[tree.species] || COSTA_RICAN_TREE_SPECIES.higueron;
  const s = (tree.scale || 1.0) * 0.94;
  const cR = Math.cos(tree.rotY || 0);
  const sR = Math.sin(tree.rotY || 0);
  const toWorldXZ = (lx, lz) => ({
    x: tree.x + lx * cR - lz * sR,
    z: tree.z + lx * sR + lz * cR,
  });

  const trunkH = 0.34 * s * spec.trunkScale[1];
  const trunk = {
    x: tree.x,
    y: tree.y + trunkH * 0.5,
    z: tree.z,
    sx: s * spec.trunkScale[0],
    sy: s * spec.trunkScale[1],
    sz: s * spec.trunkScale[2],
    rotY: tree.rotY || 0,
    color: spec.barkHex,
  };

  const shadow = {
    x: tree.x,
    y: tree.y + 0.011,
    z: tree.z,
    scale: s * spec.shadowScale,
  };

  const branches = [];
  const canopyClumps = [];
  const umbrellaPads = [];
  const blossomClumps = [];
  const palmFronds = [];
  const coniferTiers = [];

  if (spec.silhouette === "umbrella") {
    // GUANACASTE: Wide majestic flat-topped umbrella crown + 4 visible radiating Y-branches
    const bCount = 4;
    for (let b = 0; b < bCount; b++) {
      const ang = (tree.rotY || 0) + (b / bCount) * Math.PI * 2 + (rng() - 0.5) * 0.25;
      const bLen = 0.22 * s;
      const bx = tree.x + Math.cos(ang) * (bLen * 0.38);
      const bz = tree.z + Math.sin(ang) * (bLen * 0.38);
      branches.push({
        x: bx,
        y: tree.y + trunkH * 0.86,
        z: bz,
        sx: 0.022 * s,
        sy: bLen,
        sz: 0.022 * s,
        rotX: 0,
        rotY: -ang,
        rotZ: -0.78,
        color: spec.barkHex,
      });
    }
    // 5 wide overlapping umbrella foliage tiers (shaded lower skirts -> bright sunlit wide crown)
    const padDefs = [
      { lx: 0, lz: 0, dy: 0.10, sx: 1.55, sy: 0.52, sz: 1.48, colIdx: 2 },
      { lx: 0.16, lz: 0.06, dy: 0.04, sx: 1.15, sy: 0.44, sz: 1.10, colIdx: 1 },
      { lx: -0.15, lz: 0.09, dy: 0.05, sx: 1.18, sy: 0.45, sz: 1.08, colIdx: 1 },
      { lx: 0.03, lz: -0.16, dy: 0.03, sx: 1.12, sy: 0.43, sz: 1.14, colIdx: 0 },
      { lx: -0.05, lz: 0.03, dy: 0.145, sx: 0.96, sy: 0.42, sz: 0.92, colIdx: 2 },
    ];
    for (let i = 0; i < padDefs.length; i++) {
      const p = padDefs[i];
      const pos = toWorldXZ(p.lx * s, p.lz * s);
      umbrellaPads.push({
        x: pos.x,
        y: tree.y + trunkH + p.dy * s,
        z: pos.z,
        sx: p.sx * s,
        sy: p.sy * s,
        sz: p.sz * s,
        rotY: (tree.rotY || 0) + i * 0.9,
        color: spec.foliageHexes[p.colIdx % spec.foliageHexes.length],
      });
    }
  } else if (spec.silhouette === "palm") {
    // PALMA REAL: Tall ringed trunk + vivid green crownshaft collar + 7 gracefully arching 3D fronds
    branches.push({
      x: tree.x,
      y: tree.y + trunkH + 0.045 * s,
      z: tree.z,
      sx: 0.030 * s,
      sy: 0.11 * s,
      sz: 0.030 * s,
      rotX: 0,
      rotY: tree.rotY || 0,
      rotZ: 0,
      color: 0x358c3c,
    });
    const frondCount = 7;
    for (let f = 0; f < frondCount; f++) {
      const ang = (tree.rotY || 0) + (f / frondCount) * Math.PI * 2 + (rng() - 0.5) * 0.18;
      const isUpper = f % 2 === 0;
      palmFronds.push({
        x: tree.x,
        y: tree.y + trunkH + (isUpper ? 0.095 : 0.072) * s,
        z: tree.z,
        sx: s * (0.95 + rng() * 0.18),
        sy: s * (isUpper ? 1.05 : 0.90),
        sz: s * (1.02 + rng() * 0.18),
        rotX: isUpper ? -0.18 : 0.16,
        rotY: ang,
        rotZ: 0,
        color: spec.foliageHexes[f % spec.foliageHexes.length],
      });
    }
  } else if (spec.silhouette === "conifer") {
    // CIPRÉS DE MONTAÑA: 4-tier layered evergreen conifer spire with shade-to-sun gradient
    const tiers = [
      { dy: 0.62, sx: 1.14, sy: 0.92, colIdx: 0 },
      { dy: 0.96, sx: 0.94, sy: 0.88, colIdx: 1 },
      { dy: 1.28, sx: 0.72, sy: 0.84, colIdx: 1 },
      { dy: 1.56, sx: 0.48, sy: 0.78, colIdx: 2 },
    ];
    for (let t = 0; t < tiers.length; t++) {
      const ti = tiers[t];
      coniferTiers.push({
        x: tree.x,
        y: tree.y + trunkH * ti.dy,
        z: tree.z,
        sx: s * ti.sx,
        sy: s * ti.sy,
        sz: s * ti.sx,
        rotY: (tree.rotY || 0) + t * 0.45,
        color: spec.foliageHexes[ti.colIdx % spec.foliageHexes.length],
      });
    }
  } else if (spec.silhouette === "dense_rainforest") {
    // HIGUERÓN / CEIBA: Thick buttressed trunk, 3 gnarled limbs & 6 layered sculptural foliage puffs
    for (let b = 0; b < 3; b++) {
      const ang = (tree.rotY || 0) + (b / 3) * Math.PI * 2 + 0.35;
      const bLen = 0.17 * s;
      branches.push({
        x: tree.x + Math.cos(ang) * (bLen * 0.35),
        y: tree.y + trunkH * 0.84,
        z: tree.z + Math.sin(ang) * (bLen * 0.35),
        sx: 0.024 * s,
        sy: bLen,
        sz: 0.024 * s,
        rotX: 0,
        rotY: -ang,
        rotZ: -0.62,
        color: spec.barkHex,
      });
    }
    const puffs = [
      { lx: 0, lz: 0, dy: 0.12, sx: 1.32, sy: 0.88, sz: 1.28, colIdx: 1 },
      { lx: 0.12, lz: 0.05, dy: 0.04, sx: 1.02, sy: 0.76, sz: 0.98, colIdx: 0 },
      { lx: -0.11, lz: 0.08, dy: 0.05, sx: 1.04, sy: 0.78, sz: 1.02, colIdx: 1 },
      { lx: -0.04, lz: -0.12, dy: 0.03, sx: 0.98, sy: 0.74, sz: 1.02, colIdx: 0 },
      { lx: 0.08, lz: -0.09, dy: 0.08, sx: 0.92, sy: 0.76, sz: 0.90, colIdx: 2 },
      { lx: -0.02, lz: 0.02, dy: 0.18, sx: 0.88, sy: 0.72, sz: 0.86, colIdx: 2 },
    ];
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      const pos = toWorldXZ(p.lx * s, p.lz * s);
      canopyClumps.push({
        x: pos.x,
        y: tree.y + trunkH + p.dy * s,
        z: pos.z,
        sx: p.sx * s,
        sy: p.sy * s,
        sz: p.sz * s,
        rotY: (tree.rotY || 0) + i * 1.1,
        color: spec.foliageHexes[p.colIdx % spec.foliageHexes.length],
      });
    }
  } else {
    // FLOWERING BROADLEAF (Roble de Sabana, Corteza Amarilla, Jacaranda, Poró)
    // 3 visible forked limbs + 3 lush green under-foliage puffs + 4 sculpted vibrant blossom clouds
    for (let b = 0; b < 3; b++) {
      const ang = (tree.rotY || 0) + (b / 3) * Math.PI * 2 + 0.2;
      const bLen = 0.15 * s;
      branches.push({
        x: tree.x + Math.cos(ang) * (bLen * 0.34),
        y: tree.y + trunkH * 0.85,
        z: tree.z + Math.sin(ang) * (bLen * 0.34),
        sx: 0.017 * s,
        sy: bLen,
        sz: 0.017 * s,
        rotX: 0,
        rotY: -ang,
        rotZ: -0.58,
        color: spec.barkHex,
      });
    }
    const baseClumps = [
      { lx: 0, lz: 0, dy: 0.045, sx: 1.06, sy: 0.72, sz: 1.04, colIdx: 0 },
      { lx: 0.09, lz: 0.04, dy: 0.02, sx: 0.84, sy: 0.66, sz: 0.82, colIdx: 0 },
      { lx: -0.08, lz: -0.05, dy: 0.03, sx: 0.88, sy: 0.68, sz: 0.86, colIdx: 1 },
    ];
    for (let i = 0; i < baseClumps.length; i++) {
      const p = baseClumps[i];
      const pos = toWorldXZ(p.lx * s, p.lz * s);
      canopyClumps.push({
        x: pos.x,
        y: tree.y + trunkH + p.dy * s,
        z: pos.z,
        sx: p.sx * s,
        sy: p.sy * s,
        sz: p.sz * s,
        rotY: (tree.rotY || 0) + i * 1.2,
        color: spec.foliageHexes[p.colIdx % spec.foliageHexes.length],
      });
    }
    const isFullBloom = tree.species === "corteza_amarilla" || tree.species === "roble_sabana" || tree.species === "jacaranda";
    const bloomDefs = [
      { lx: 0.01, lz: 0.01, dy: 0.14, sx: isFullBloom ? 1.18 : 1.02, sy: 0.74, sz: isFullBloom ? 1.14 : 1.00, colIdx: 0 },
      { lx: 0.10, lz: -0.04, dy: 0.085, sx: isFullBloom ? 0.96 : 0.84, sy: 0.64, sz: isFullBloom ? 0.94 : 0.82, colIdx: 1 },
      { lx: -0.09, lz: 0.06, dy: 0.095, sx: isFullBloom ? 0.98 : 0.86, sy: 0.66, sz: isFullBloom ? 0.95 : 0.84, colIdx: 2 },
      { lx: -0.03, lz: -0.09, dy: 0.075, sx: isFullBloom ? 0.88 : 0.78, sy: 0.60, sz: isFullBloom ? 0.88 : 0.76, colIdx: 1 },
    ];
    for (let i = 0; i < bloomDefs.length; i++) {
      const b = bloomDefs[i];
      const pos = toWorldXZ(b.lx * s, b.lz * s);
      const hex = spec.blossomHexes[b.colIdx % spec.blossomHexes.length] || spec.foliageHexes[0];
      blossomClumps.push({
        x: pos.x,
        y: tree.y + trunkH + b.dy * s,
        z: pos.z,
        sx: b.sx * s,
        sy: b.sy * s,
        sz: b.sz * s,
        rotY: (tree.rotY || 0) + i * 1.35,
        color: hex,
      });
    }
  }

  return {
    trunk,
    shadow,
    branches,
    canopyClumps,
    umbrellaPads,
    blossomClumps,
    palmFronds,
    coniferTiers,
  };
}

// =========================================================================
// PROCEDURAL BOTANICAL TEXTURES & SCULPTED GEOMETRIES
// =========================================================================
let _leafMapsCache = null;
export function getLeafClusterMaps() {
  if (_leafMapsCache) return _leafMapsCache;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return { map: null, bumpMap: null };
  }

  const size = 256;
  const colCanvas = document.createElement("canvas");
  colCanvas.width = size;
  colCanvas.height = size;
  const cCtx = colCanvas.getContext && colCanvas.getContext("2d");

  const bmpCanvas = document.createElement("canvas");
  bmpCanvas.width = size;
  bmpCanvas.height = size;
  const bCtx = bmpCanvas.getContext && bmpCanvas.getContext("2d");
  if (!cCtx || !bCtx) return { map: null, bumpMap: null };

  // Luminous painterly base so per-instance greens & blossoms read bright and crisp (zero muddy darks)
  cCtx.fillStyle = "#e8f0e6";
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#7a7a7a";
  bCtx.fillRect(0, 0, size, size);

  const drawPaintedLeaf = (ctx, x, y, len, wid, rot, fillStyle, ribStyle) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, 0);
    ctx.quadraticCurveTo(0, -wid, len * 0.52, 0);
    ctx.quadraticCurveTo(0, wid, -len * 0.5, 0);
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
    if (ribStyle) {
      ctx.strokeStyle = ribStyle;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-len * 0.36, 0);
      ctx.lineTo(len * 0.38, 0);
      ctx.stroke();
    }
    ctx.restore();
  };

  const rng = createSeededRng(50923);
  // Layer 1: Soft cool-teal shaded foliage clusters for painterly depth crevices
  for (let i = 0; i < 65; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const baseRot = rng() * Math.PI * 2;
    const sprigLeaves = 3 + Math.floor(rng() * 3);
    for (let k = 0; k < sprigLeaves; k++) {
      const ang = baseRot + (k / sprigLeaves) * Math.PI * 2 + (rng() - 0.5) * 0.4;
      const dist = 5 + rng() * 9;
      const lx = cx + Math.cos(ang) * dist;
      const ly = cy + Math.sin(ang) * dist;
      const len = 14 + rng() * 10;
      const wid = 6 + rng() * 4;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          const px = lx + ox;
          const py = ly + oy;
          if (px < -24 || px > size + 24 || py < -24 || py > size + 24) continue;
          drawPaintedLeaf(cCtx, px, py, len, wid, ang, "rgba(42, 86, 78, 0.20)", null);
          drawPaintedLeaf(bCtx, px, py, len, wid, ang, "rgba(62, 62, 62, 0.38)", null);
        }
      }
    }
  }

  // Layer 2 & 3: Mid-tone + warm sunlit painterly leaf rosettes with subtle central vein highlights
  for (let i = 0; i < 115; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const baseRot = rng() * Math.PI * 2;
    const isSunlit = rng() > 0.44;
    const sprigLeaves = 3 + Math.floor(rng() * 3);
    for (let k = 0; k < sprigLeaves; k++) {
      const ang = baseRot + (k / sprigLeaves) * Math.PI * 2 + (rng() - 0.5) * 0.35;
      const dist = 4 + rng() * 8;
      const lx = cx + Math.cos(ang) * dist;
      const ly = cy + Math.sin(ang) * dist;
      const len = 11 + rng() * 9;
      const wid = 5 + rng() * 3.5;
      const fill = isSunlit ? "rgba(255, 254, 232, 0.34)" : "rgba(218, 236, 214, 0.24)";
      const rib = isSunlit ? "rgba(255, 255, 245, 0.26)" : "rgba(70, 108, 86, 0.14)";
      const bumpFill = isSunlit ? "rgba(238, 238, 238, 0.48)" : "rgba(176, 176, 176, 0.40)";
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          const px = lx + ox;
          const py = ly + oy;
          if (px < -22 || px > size + 22 || py < -22 || py > size + 22) continue;
          drawPaintedLeaf(cCtx, px, py, len, wid, ang, fill, rib);
          drawPaintedLeaf(bCtx, px, py, len, wid, ang, bumpFill, null);
        }
      }
    }
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.anisotropy = 2;

  const bumpMap = new THREE.CanvasTexture(bmpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);
  bumpMap.anisotropy = 2;

  _leafMapsCache = { map, bumpMap };
  return _leafMapsCache;
}

// Tapered trunk with flared organic root buttresses at base
export function createFlaredTrunkGeometry() {
  const geo = new THREE.CylinderGeometry(0.019, 0.044, 0.34, 8, 3);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Subtle organic root buttress flare near ground (y < -0.10)
    if (y < -0.09) {
      const ang = Math.atan2(z, x);
      const flare = 1.0 + Math.max(0, (-0.09 - y) / 0.08) * (0.28 + 0.14 * Math.cos(ang * 4));
      pos.setX(i, x * flare);
      pos.setZ(i, z * flare);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Applies stylized upward-biased spherical outward normals + luminous vertical vertex-color gradient
 * (cool luminous teal-emerald underside -> warm sunlit chartreuse crown, never crushed black)
 * directly onto a canopy geometry without alphaTest.
 */
export function applyStylizedCanopyShading(
  geo,
  {
    centerYOffset = -0.42,
    normalBlend = 0.86,
    bottomTint = [0.74, 0.96, 1.02],
    topTint = [1.28, 1.27, 0.86],
  } = {}
) {
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const spanY = Math.max(1e-4, maxY - minY);
  const centerY = minY + spanY * (0.5 + centerYOffset);
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const sx = x;
    const sy = Math.max(y - centerY, spanY * 0.08);
    const sz = z;
    const sLen = Math.hypot(sx, sy, sz) || 1;
    const bx = norm.getX(i) * (1 - normalBlend) + (sx / sLen) * normalBlend;
    const by = norm.getY(i) * (1 - normalBlend) + (sy / sLen) * normalBlend;
    const bz = norm.getZ(i) * (1 - normalBlend) + (sz / sLen) * normalBlend;
    const bLen = Math.hypot(bx, by, bz) || 1;
    norm.setXYZ(i, bx / bLen, by / bLen, bz / bLen);

    const t = THREE.MathUtils.clamp((y - minY) / spanY, 0, 1);
    const s = t * t * (3 - 2 * t);
    colors[i * 3] = bottomTint[0] + (topTint[0] - bottomTint[0]) * s;
    colors[i * 3 + 1] = bottomTint[1] + (topTint[1] - bottomTint[1]) * s;
    colors[i * 3 + 2] = bottomTint[2] + (topTint[2] - bottomTint[2]) * s;
  }
  norm.needsUpdate = true;
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

// Sculpted multi-lobed billowing tropical canopy cloud (breaks spherical/geometric silhouettes)
export function createOrganicCanopyGeometry(radius = 0.145) {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    const lobeA = 0.15 * Math.sin(nx * 5.6 + nz * 4.1) * Math.cos(ny * 4.6);
    const lobeB = 0.08 * Math.cos(nx * 8.4 - ny * 6.2) * Math.sin(nz * 7.1);
    const lobe = 1.0 + lobeA + lobeB;
    const crownFlare = ny > 0.1 ? 1.0 + ny * 0.10 : 1.0;
    const flatBottom = ny < -0.22 ? 0.74 : 1.0;
    pos.setXYZ(i, x * lobe * crownFlare, y * lobe * flatBottom, z * lobe * crownFlare);
  }
  return applyStylizedCanopyShading(geo, {
    centerYOffset: -0.42,
    normalBlend: 0.85,
    bottomTint: [0.82, 1.03, 1.07],
    topTint: [1.26, 1.24, 0.91],
  });
}

// Wide flat-topped scalloped umbrella dome for Costa Rica's National Tree (Guanacaste)
export function createUmbrellaCanopyGeometry() {
  const geo = new THREE.IcosahedronGeometry(0.165, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const radial = Math.hypot(x, z);
    const scallop =
      1.0 +
      0.13 * Math.sin(ang * 5.0 + 0.4) +
      0.08 * Math.cos(ang * 3.0 - 0.5) +
      0.04 * Math.sin(ang * 8.0);
    // Broad sculpted billowing upper crown, softly flattened luminous underside
    const ny = y < 0 ? y * 0.38 : y * 0.88;
    pos.setXYZ(i, x * scallop, ny + radial * 0.06, z * scallop);
  }
  return applyStylizedCanopyShading(geo, {
    centerYOffset: -0.46,
    normalBlend: 0.86,
    bottomTint: [0.80, 1.02, 1.06],
    topTint: [1.28, 1.25, 0.90],
  });
}

// =========================================================================
// CENTRAL REUSABLE FLORA FACTORY (MATERIALS, CLUSTERED CANOPIES, UNDERSTORY)
// =========================================================================
const _sharedFoliageMaterials = new Map();

const FOLIAGE_MATERIAL_PRESETS = Object.freeze({
  canopy: { roughness: 0.90, metalness: 0.02, bumpScale: 0.026, side: THREE.FrontSide },
  cipres: { roughness: 0.91, metalness: 0.02, bumpScale: 0.028, side: THREE.FrontSide },
  blossom: { roughness: 0.88, metalness: 0.02, bumpScale: 0.020, side: THREE.FrontSide },
  shrub: { roughness: 0.92, metalness: 0.02, bumpScale: 0.024, side: THREE.FrontSide },
  understory: { roughness: 0.89, metalness: 0.02, bumpScale: 0.018, side: THREE.DoubleSide },
});

/**
 * Singleton-cached stylized foliage material per variant ("canopy", "cipres", "blossom",
 * "shrub", "understory"). Connects procedural leaf cluster maps safely (Node fallback when
 * document is unavailable), uses vertexColors, roughness 0.88-0.92, and zero alphaTest.
 */
export function getSharedFoliageMaterial(variant = "canopy") {
  const key = Object.prototype.hasOwnProperty.call(FOLIAGE_MATERIAL_PRESETS, variant)
    ? variant
    : "canopy";
  if (_sharedFoliageMaterials.has(key)) {
    return _sharedFoliageMaterials.get(key);
  }

  const preset = FOLIAGE_MATERIAL_PRESETS[key];
  const { map, bumpMap } = getLeafClusterMaps();
  const matOptions = {
    color: 0xffffff,
    vertexColors: true,
    roughness: preset.roughness,
    metalness: preset.metalness,
    side: preset.side,
    fog: true,
  };
  if (map) matOptions.map = map;
  if (bumpMap) {
    matOptions.bumpMap = bumpMap;
    matOptions.bumpScale = preset.bumpScale;
  }

  const mat = new THREE.MeshStandardMaterial(matOptions);
  _sharedFoliageMaterials.set(key, mat);
  return mat;
}

/**
 * Merges multiple BufferGeometries into a single indexed BufferGeometry with valid
 * position, normal, uv, and optional color attributes, disposing temporary sources.
 */
function mergeSimpleGeometries(geometries) {
  let totalVerts = 0;
  let totalIndices = 0;
  let hasColor = false;

  for (const g of geometries) {
    const pos = g.attributes.position;
    totalVerts += pos.count;
    totalIndices += g.index ? g.index.count : pos.count;
    if (g.attributes.color) hasColor = true;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = hasColor ? new Float32Array(totalVerts * 3) : null;
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (const g of geometries) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const col = g.attributes.color;
    const vCount = pos.count;

    positions.set(pos.array, vOffset * 3);
    normals.set(norm.array, vOffset * 3);

    if (uv) {
      uvs.set(uv.array, vOffset * 2);
    } else {
      for (let i = 0; i < vCount; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        uvs[(vOffset + i) * 2] = 0.5 + Math.atan2(vz, vx) / (Math.PI * 2);
        uvs[(vOffset + i) * 2 + 1] = 0.5 + vy * 2.0;
      }
    }

    if (colors) {
      if (col) {
        colors.set(col.array, vOffset * 3);
      } else {
        for (let i = 0; i < vCount; i++) {
          colors[(vOffset + i) * 3] = 1;
          colors[(vOffset + i) * 3 + 1] = 1;
          colors[(vOffset + i) * 3 + 2] = 1;
        }
      }
    }

    if (g.index) {
      const idxArr = g.index.array;
      for (let i = 0; i < idxArr.length; i++) {
        indices[iOffset + i] = idxArr[i] + vOffset;
      }
      iOffset += idxArr.length;
    } else {
      for (let i = 0; i < vCount; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += vCount;
    }

    vOffset += vCount;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  merged.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  if (colors) merged.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Sculpts a single lightweight organic foliage lobe with deterministic surface modulation.
 */
function buildSculptedLobe(radius, detail, phase, flattenBottom = 0.72) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    const mod =
      1.0 +
      0.13 * Math.sin(nx * 5.2 + nz * 3.9 + phase) * Math.cos(ny * 4.2) +
      0.06 * Math.cos(nx * 7.8 - ny * 5.4 - phase);
    const yScale = ny < -0.18 ? flattenBottom : 1.0;
    pos.setXYZ(i, x * mod, y * mod * yScale, z * mod);
  }
  return geo;
}

/**
 * Helper to apply stylized canopy shading tinted by a base/top RGB pair (via clampAlbedoHex)
 * so multi-colored merged geometries (e.g. veranera green leaves + fuchsia bracts) work in 1 draw call.
 */
function applyTintedCanopyShading(geo, baseHex, topHex, { centerYOffset = -0.44, normalBlend = 0.85 } = {}) {
  const baseCol = new THREE.Color(clampAlbedoHex(baseHex));
  const topCol = new THREE.Color(clampAlbedoHex(topHex));
  return applyStylizedCanopyShading(geo, {
    centerYOffset,
    normalBlend,
    bottomTint: [baseCol.r, baseCol.g, baseCol.b],
    topTint: [topCol.r, topCol.g, topCol.b],
  });
}

/**
 * Creates a single merged BufferGeometry with valid UVs and stylized canopy shading
 * (sunlit lime-yellow top -> luminous emerald-turquoise base) for zero-overhead InstancedMesh:
 * - "broad": 3-cluster multi-lobed tropical canopy (breaks single-sphere silhouettes)
 * - "umbrella": wide flat-topped aparasolada canopy (Guanacaste / Higuerón)
 * - "blossom": airy multi-cloud flowering crown (Jacaranda / Corteza / Malinche)
 * - "fruit": compact rounded backyard fruit-tree crown (Mango)
 * - "veranera": asymmetrical cascading tapia/patio bush with fuchsia/magenta bracts
 * - "cipres": 3-tier stepped scalloped mountain conifer silhouette
 * - "shrub": 3-mound low irregular perimeter/patio bush
 */
export function createClusteredCanopyGeometry(variant = "broad", { detail = 0 } = {}) {
  const sub = Math.max(0, Math.min(1, Math.floor(detail || 0)));

  if (variant === "cipres") {
    const radialSegs = sub >= 1 ? 8 : 6;
    const tiers = [
      { r: 0.175, h: 0.21, y: -0.08, rotY: 0.0, scallopAmp: 0.12 },
      { r: 0.135, h: 0.20, y: 0.04, rotY: Math.PI / radialSegs, scallopAmp: 0.11 },
      { r: 0.092, h: 0.21, y: 0.16, rotY: 0.25, scallopAmp: 0.09 },
    ];
    const parts = tiers.map((t, idx) => {
      const cone = new THREE.ConeGeometry(t.r, t.h, radialSegs, 1, false);
      const pos = cone.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        // Subtle skirt flare & organic scallop along lower rim of each conifer tier
        if (vy < 0) {
          const ang = Math.atan2(vz, vx);
          const flare = 1.0 + t.scallopAmp * Math.sin(ang * radialSegs * 0.5 + idx * 1.4);
          pos.setXYZ(i, vx * flare, vy, vz * flare);
        }
      }
      cone.rotateY(t.rotY);
      cone.translate(0, t.y, 0);
      return cone;
    });
    const merged = mergeSimpleGeometries(parts);
    return applyStylizedCanopyShading(merged, {
      centerYOffset: -0.38,
      normalBlend: 0.78,
      bottomTint: [0.68, 0.92, 0.98],
      topTint: [1.24, 1.26, 0.88],
    });
  }

  if (variant === "umbrella") {
    // Wide flat-topped aparasolada crown (Guanacaste / Higuerón)
    const padDefs = [
      { r: 0.175, x: 0.0, y: 0.045, z: 0.0, sx: 1.48, sy: 0.50, sz: 1.42, phase: 0.4 },
      { r: 0.135, x: 0.145, y: -0.015, z: 0.065, sx: 1.26, sy: 0.44, sz: 1.18, phase: 2.0 },
      { r: 0.138, x: -0.142, y: -0.010, z: 0.072, sx: 1.28, sy: 0.45, sz: 1.16, phase: 3.6 },
      { r: 0.130, x: 0.015, y: -0.020, z: -0.138, sx: 1.22, sy: 0.44, sz: 1.24, phase: 5.1 },
    ];
    const parts = padDefs.map((p, idx) => {
      const lobe = buildSculptedLobe(p.r, idx === 0 ? sub : 0, p.phase, 0.44);
      lobe.scale(p.sx, p.sy, p.sz);
      lobe.translate(p.x, p.y, p.z);
      return lobe;
    });
    const merged = mergeSimpleGeometries(parts);
    return applyStylizedCanopyShading(merged, {
      centerYOffset: -0.48,
      normalBlend: 0.86,
      bottomTint: [0.76, 0.98, 1.04],
      topTint: [1.28, 1.26, 0.88],
    });
  }

  if (variant === "blossom") {
    // Lush airy flowering crown (Jacaranda / Corteza Amarilla / Malinche)
    const cloudDefs = [
      { r: 0.160, x: 0.0, y: 0.075, z: 0.0, sx: 1.16, sy: 0.78, sz: 1.12, phase: 0.5 },
      { r: 0.136, x: 0.125, y: 0.005, z: 0.055, sx: 1.08, sy: 0.72, sz: 1.02, phase: 1.8 },
      { r: 0.138, x: -0.118, y: 0.015, z: -0.062, sx: 1.10, sy: 0.74, sz: 1.04, phase: 3.4 },
      { r: 0.120, x: -0.025, y: -0.020, z: 0.115, sx: 1.02, sy: 0.68, sz: 1.00, phase: 4.9 },
    ];
    const parts = cloudDefs.map((c, idx) => {
      const lobe = buildSculptedLobe(c.r, idx === 0 ? sub : 0, c.phase, 0.70);
      lobe.scale(c.sx, c.sy, c.sz);
      lobe.translate(c.x, c.y, c.z);
      return lobe;
    });
    const merged = mergeSimpleGeometries(parts);
    // Neutral-warm shading so purple, yellow, pink & orange instanceColors stay pure
    return applyStylizedCanopyShading(merged, {
      centerYOffset: -0.42,
      normalBlend: 0.86,
      bottomTint: [0.80, 0.82, 0.90],
      topTint: [1.18, 1.17, 1.15],
    });
  }

  if (variant === "fruit") {
    // Compact dense rounded patio fruit-tree crown (Mango)
    const domeDefs = [
      { r: 0.168, x: 0.0, y: 0.068, z: 0.0, sx: 1.04, sy: 0.92, sz: 1.02, phase: 0.7 },
      { r: 0.132, x: 0.095, y: -0.012, z: 0.052, sx: 0.96, sy: 0.86, sz: 0.94, phase: 2.3 },
      { r: 0.134, x: -0.092, y: -0.008, z: -0.048, sx: 0.98, sy: 0.88, sz: 0.96, phase: 3.9 },
      { r: 0.118, x: -0.018, y: 0.018, z: 0.092, sx: 0.94, sy: 0.84, sz: 0.92, phase: 5.4 },
    ];
    const parts = domeDefs.map((d, idx) => {
      const lobe = buildSculptedLobe(d.r, idx === 0 ? sub : 0, d.phase, 0.76);
      lobe.scale(d.sx, d.sy, d.sz);
      lobe.translate(d.x, d.y, d.z);
      return lobe;
    });
    const merged = mergeSimpleGeometries(parts);
    return applyStylizedCanopyShading(merged, {
      centerYOffset: -0.40,
      normalBlend: 0.84,
      bottomTint: [0.72, 0.94, 0.98],
      topTint: [1.28, 1.26, 0.84],
    });
  }

  if (variant === "veranera") {
    // Asymmetrical cascading bougainvillea for tapias & front yards with fuchsia/magenta bracts
    const foliageDefs = [
      { r: 0.25, x: -0.05, y: -0.02, z: -0.03, sx: 1.12, sy: 0.78, sz: 1.04, phase: 0.4 },
      { r: 0.21, x: 0.14, y: -0.04, z: 0.05, sx: 1.02, sy: 0.72, sz: 0.96, phase: 2.2 },
    ];
    const bractDefs = [
      { r: 0.22, x: 0.08, y: 0.08, z: 0.06, sx: 1.18, sy: 0.76, sz: 1.06, phase: 1.3 },
      { r: 0.19, x: -0.17, y: 0.04, z: 0.10, sx: 1.08, sy: 0.72, sz: 1.02, phase: 3.1 },
      { r: 0.17, x: 0.24, y: -0.03, z: -0.08, sx: 1.10, sy: 0.68, sz: 0.94, phase: 4.8 },
    ];
    const parts = [];
    for (let i = 0; i < foliageDefs.length; i++) {
      const f = foliageDefs[i];
      const lobe = buildSculptedLobe(f.r, i === 0 ? sub : 0, f.phase, 0.64);
      lobe.scale(f.sx, f.sy, f.sz);
      lobe.translate(f.x, f.y, f.z);
      applyTintedCanopyShading(lobe, 0x266934, 0x4b9a46, { centerYOffset: -0.45, normalBlend: 0.84 });
      parts.push(lobe);
    }
    for (let i = 0; i < bractDefs.length; i++) {
      const b = bractDefs[i];
      const lobe = buildSculptedLobe(b.r, 0, b.phase, 0.68);
      lobe.scale(b.sx, b.sy, b.sz);
      lobe.translate(b.x, b.y, b.z);
      applyTintedCanopyShading(
        lobe,
        i % 2 === 0 ? 0xc22770 : 0xb3246a,
        i % 2 === 0 ? 0xed569e : 0xe44690,
        { centerYOffset: -0.40, normalBlend: 0.86 }
      );
      parts.push(lobe);
    }
    return mergeSimpleGeometries(parts);
  }

  if (variant === "shrub") {
    const moundDefs = [
      { r: 0.28, x: 0.0, y: 0.05, z: 0.0, sx: 1.15, sy: 0.82, sz: 1.08, phase: 0.3 },
      { r: 0.23, x: 0.19, y: -0.02, z: 0.10, sx: 1.04, sy: 0.74, sz: 0.96, phase: 1.9 },
      { r: 0.24, x: -0.18, y: -0.01, z: -0.09, sx: 1.06, sy: 0.76, sz: 1.02, phase: 3.7 },
    ];
    const parts = moundDefs.map((m, idx) => {
      const lobe = buildSculptedLobe(m.r, idx === 0 ? sub : 0, m.phase, 0.64);
      lobe.scale(m.sx, m.sy, m.sz);
      lobe.translate(m.x, m.y, m.z);
      return lobe;
    });
    const merged = mergeSimpleGeometries(parts);
    return applyStylizedCanopyShading(merged, {
      centerYOffset: -0.46,
      normalBlend: 0.86,
      bottomTint: [0.72, 0.94, 0.98],
      topTint: [1.26, 1.25, 0.88],
    });
  }

  // Default: "broad" — multi-lobed umbrella/tiered tropical canopy (3 staggered clusters)
  const clusterDefs = [
    { r: 0.165, x: 0.0, y: 0.055, z: 0.0, sx: 1.14, sy: 0.76, sz: 1.08, phase: 0.2 },
    { r: 0.132, x: 0.118, y: -0.018, z: 0.062, sx: 1.06, sy: 0.68, sz: 0.98, phase: 2.1 },
    { r: 0.136, x: -0.112, y: -0.012, z: -0.054, sx: 1.08, sy: 0.70, sz: 1.02, phase: 4.3 },
  ];
  const parts = clusterDefs.map((c) => {
    const lobe = buildSculptedLobe(c.r, sub, c.phase, 0.68);
    lobe.scale(c.sx, c.sy, c.sz);
    lobe.translate(c.x, c.y, c.z);
    return lobe;
  });
  const merged = mergeSimpleGeometries(parts);
  return applyStylizedCanopyShading(merged, {
    centerYOffset: -0.44,
    normalBlend: 0.86,
    bottomTint: [0.74, 0.96, 1.02],
    topTint: [1.30, 1.28, 0.86],
  });
}

/**
 * Helper to build a single arched, V-crested tropical blade/leaf with vertex-color gradient.
 */
function buildArchedBladeGeometry({
  length = 0.28,
  maxHalfW = 0.075,
  segs = 4,
  lift = 0.14,
  droop = 0.10,
  vCrest = 0.014,
  widthProfile = (t) => Math.sin(Math.pow(t, 0.72) * Math.PI),
  baseHex = 0x1f6435,
  tipHex = 0x6eb840,
} = {}) {
  const baseCol = new THREE.Color(clampAlbedoHex(baseHex));
  const tipCol = new THREE.Color(clampAlbedoHex(tipHex));
  const tmpCol = new THREE.Color();

  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = t * length;
    const y = Math.sin(t * Math.PI * 0.78) * lift - t * t * droop;
    const halfW = maxHalfW * Math.max(0.04, widthProfile(t));
    const ridgeY = y + vCrest * Math.sin(t * Math.PI);

    tmpCol.copy(baseCol).lerp(tipCol, Math.pow(t, 0.85));

    // Left edge, center spine, right edge
    positions.push(-halfW, y, z);
    uvs.push(0, t);
    colors.push(tmpCol.r * 0.94, tmpCol.g * 0.96, tmpCol.b * 0.96);

    positions.push(0, ridgeY, z);
    uvs.push(0.5, t);
    colors.push(tmpCol.r * 1.05, tmpCol.g * 1.05, tmpCol.b * 0.98);

    positions.push(halfW, y, z);
    uvs.push(1, t);
    colors.push(tmpCol.r * 0.94, tmpCol.g * 0.96, tmpCol.b * 0.96);

    if (i < segs) {
      const a = i * 3;
      const b = (i + 1) * 3;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
      indices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

let _understoryGeosCache = null;

/**
 * Returns lightweight shared vertex-colored tropical understory BufferGeometries
 * (zero alphaTest, ready for InstancedMesh):
 * - broadLeaf: 6-leaf arching tropical fan (Monstera / Bijagua style)
 * - fern: 7-frond radiating tropical fern tuft
 * - bromeliad: outer green rosette cradling warm orange/fuchsia central bracts
 * - heliconia: upright broad tropical leaves with erect orange-red flame bracts
 * - arecaSmall: low multi-stem patio palm clump with arching compact fronds
 */
export function createTropicalUnderstoryGeometries() {
  if (_understoryGeosCache) return _understoryGeosCache;

  // 1) broadLeaf: 6 arching broad tropical leaves radiating from a central crown (Monstera / Bijagua)
  const broadLeafParts = [];
  const leafCount = 6;
  for (let i = 0; i < leafCount; i++) {
    const ang = (i / leafCount) * Math.PI * 2 + (i % 2) * 0.18;
    const isInner = i % 2 === 0;
    const leaf = buildArchedBladeGeometry({
      length: isInner ? 0.30 : 0.26,
      maxHalfW: isInner ? 0.092 : 0.080,
      segs: 3,
      lift: isInner ? 0.20 : 0.13,
      droop: isInner ? 0.08 : 0.11,
      vCrest: 0.017,
      widthProfile: (t) => Math.sin(Math.pow(t, 0.65) * Math.PI) * (0.85 + 0.15 * Math.sin(t * 9.0)),
      baseHex: 0x1e6334,
      tipHex: isInner ? 0x76c242 : 0x5aa83a,
    });
    leaf.rotateX(isInner ? -0.34 : -0.14);
    leaf.rotateY(ang);
    broadLeafParts.push(leaf);
  }
  const broadLeaf = mergeSimpleGeometries(broadLeafParts);

  // 2) fern: 7 slender radiating fronds in outer + inner tiers
  const fernParts = [];
  const frondCount = 7;
  for (let i = 0; i < frondCount; i++) {
    const ang = (i / frondCount) * Math.PI * 2 + (i % 2) * 0.14;
    const isUpper = i % 2 === 1;
    const frond = buildArchedBladeGeometry({
      length: isUpper ? 0.27 : 0.31,
      maxHalfW: isUpper ? 0.036 : 0.042,
      segs: 3,
      lift: isUpper ? 0.16 : 0.10,
      droop: isUpper ? 0.09 : 0.12,
      vCrest: 0.010,
      widthProfile: (t) => Math.sin(Math.pow(t, 0.58) * Math.PI),
      baseHex: 0x206133,
      tipHex: isUpper ? 0x84ca46 : 0x5eb23c,
    });
    frond.rotateX(isUpper ? -0.36 : -0.12);
    frond.rotateY(ang);
    fernParts.push(frond);
  }
  const fern = mergeSimpleGeometries(fernParts);

  // 3) bromeliad: 6 outer green rosette leaves + 5 upright warm orange/fuchsia central bracts
  const bromParts = [];
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const outer = buildArchedBladeGeometry({
      length: 0.22,
      maxHalfW: 0.042,
      segs: 2,
      lift: 0.09,
      droop: 0.09,
      vCrest: 0.008,
      widthProfile: (t) => Math.sin(Math.pow(t, 0.55) * Math.PI),
      baseHex: 0x246b34,
      tipHex: 0x7bc23e,
    });
    outer.rotateX(-0.08);
    outer.rotateY(ang);
    bromParts.push(outer);
  }
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + 0.32;
    const bract = buildArchedBladeGeometry({
      length: 0.165,
      maxHalfW: 0.034,
      segs: 2,
      lift: 0.14,
      droop: 0.03,
      vCrest: 0.009,
      widthProfile: (t) => Math.sin(Math.pow(t, 0.5) * Math.PI),
      baseHex: i % 2 === 0 ? 0xd94848 : 0xe05828,
      tipHex: i % 2 === 0 ? 0xf276a0 : 0xf49334,
    });
    bract.rotateX(-0.62);
    bract.rotateY(ang);
    bromParts.push(bract);
  }
  const bromeliad = mergeSimpleGeometries(bromParts);

  // 4) heliconia: 5 upright broad leaves framing 3 tall orange-red lobster-claw bracts
  const heliconiaParts = [];
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + 0.15;
    const blade = buildArchedBladeGeometry({
      length: 0.29,
      maxHalfW: 0.056,
      segs: 3,
      lift: 0.22,
      droop: 0.06,
      vCrest: 0.012,
      widthProfile: (t) => Math.sin(Math.pow(t, 0.62) * Math.PI),
      baseHex: 0x1d5f31,
      tipHex: i % 2 === 0 ? 0x5fb03e : 0x4b9938,
    });
    blade.rotateX(-0.46);
    blade.rotateY(ang);
    heliconiaParts.push(blade);
  }
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2 + 0.52;
    const bract = buildArchedBladeGeometry({
      length: 0.25,
      maxHalfW: 0.034,
      segs: 3,
      lift: 0.24,
      droop: 0.015,
      vCrest: 0.013,
      widthProfile: (t) => Math.sin(Math.pow(t, 0.52) * Math.PI) * (0.78 + 0.22 * Math.sin(t * 11.0)),
      baseHex: 0xd6361c,
      tipHex: 0xf4882a,
    });
    bract.rotateX(-0.78);
    bract.rotateY(ang);
    bract.translate(Math.cos(ang) * 0.018, 0.035, Math.sin(ang) * 0.018);
    heliconiaParts.push(bract);
  }
  const heliconia = mergeSimpleGeometries(heliconiaParts);

  // 5) arecaSmall: low multi-stem patio palm (3 clustered slender stems + 9 arching compact fronds)
  const arecaParts = [];
  const stemBaseCol = new THREE.Color(clampAlbedoHex(0x6d7448));
  const stemTopCol = new THREE.Color(clampAlbedoHex(0x889e52));
  const stemDefs = [
    { x: 0.0, z: 0.0, h: 0.165, leanX: 0.04, leanZ: 0.02, fronds: 4 },
    { x: 0.034, z: 0.022, h: 0.135, leanX: 0.14, leanZ: -0.10, fronds: 3 },
    { x: -0.032, z: -0.020, h: 0.120, leanX: -0.14, leanZ: 0.12, fronds: 2 },
  ];
  for (let sIdx = 0; sIdx < stemDefs.length; sIdx++) {
    const st = stemDefs[sIdx];
    const cyl = new THREE.CylinderGeometry(0.009, 0.014, st.h, 5, 1);
    const cPos = cyl.attributes.position;
    const cCols = new Float32Array(cPos.count * 3);
    for (let i = 0; i < cPos.count; i++) {
      const t = THREE.MathUtils.clamp((cPos.getY(i) + st.h * 0.5) / st.h, 0, 1);
      cCols[i * 3] = stemBaseCol.r + (stemTopCol.r - stemBaseCol.r) * t;
      cCols[i * 3 + 1] = stemBaseCol.g + (stemTopCol.g - stemBaseCol.g) * t;
      cCols[i * 3 + 2] = stemBaseCol.b + (stemTopCol.b - stemBaseCol.b) * t;
    }
    cyl.setAttribute("color", new THREE.BufferAttribute(cCols, 3));
    cyl.rotateZ(st.leanX);
    cyl.rotateX(st.leanZ);
    cyl.translate(st.x, st.h * 0.5, st.z);
    arecaParts.push(cyl);

    const crownX = st.x - Math.sin(st.leanX) * st.h * 0.45;
    const crownY = st.h * 0.94;
    const crownZ = st.z + Math.sin(st.leanZ) * st.h * 0.45;
    for (let f = 0; f < st.fronds; f++) {
      const ang = (f / st.fronds) * Math.PI * 2 + sIdx * 0.9;
      const frond = buildArchedBladeGeometry({
        length: 0.23,
        maxHalfW: 0.036,
        segs: 3,
        lift: 0.11,
        droop: 0.11,
        vCrest: 0.009,
        widthProfile: (t) => Math.sin(Math.pow(t, 0.62) * Math.PI),
        baseHex: 0x246b36,
        tipHex: f % 2 === 0 ? 0x72c244 : 0x56a83a,
      });
      frond.rotateX(-0.22);
      frond.rotateY(ang);
      frond.translate(crownX, crownY, crownZ);
      arecaParts.push(frond);
    }
  }
  const arecaSmall = mergeSimpleGeometries(arecaParts);

  _understoryGeosCache = { broadLeaf, fern, bromeliad, heliconia, arecaSmall };
  return _understoryGeosCache;
}

// Gracefully arching 3D feathered palm frond radiating from the crownshaft (+Z outward)
export function createPalmFrondGeometry() {
  const segs = 6;
  const length = 0.34;
  const maxHalfW = 0.072;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = t * length;
    // Graceful upward lift near crownshaft, arching droop toward tip
    const y = Math.sin(t * Math.PI * 0.86) * 0.075 - t * t * 0.095;
    // Leaf blade widens quickly then tapers to a sharp tropical tip
    const halfW = Math.sin(Math.pow(t, 0.72) * Math.PI) * maxHalfW;
    const droopEdge = -halfW * 0.36;

    // 3 vertices per cross-section: left leaflet tip, central rachis rib, right leaflet tip (V-shaped 3D frond!)
    positions.push(-halfW, y + droopEdge, z);
    positions.push(0, y + 0.008 * (1 - t), z);
    positions.push(halfW, y + droopEdge, z);

    uvs.push(0, t, 0.5, t, 1, t);

    if (i < segs) {
      const row = i * 3;
      const next = (i + 1) * 3;
      // Left half
      indices.push(row, next, row + 1);
      indices.push(row + 1, next, next + 1);
      // Right half
      indices.push(row + 1, next + 1, row + 2);
      indices.push(row + 2, next + 1, next + 2);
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
 * Helper to create a standalone hero Costa Rican tree THREE.Group (e.g. for Parque Okayama's koi pond showcase)
 * using the exact same detailed multi-part botanical geometry & materials.
 */
export function createHeroNativeTree(speciesId, scale = 1.0, rotY = 0) {
  const rng = createSeededRng(Math.floor(Math.abs(rotY * 1000) + scale * 317));
  const parts = buildNativeTreeParts({ x: 0, y: 0, z: 0, species: speciesId, scale, rotY }, rng);
  const group = new THREE.Group();
  const barkMaps = getBarkMaps();
  const leafMaps = getLeafClusterMaps();

  const trunkGeo = createFlaredTrunkGeometry();
  const trunkMat = new THREE.MeshStandardMaterial({
    color: parts.trunk.color,
    map: barkMaps.map || null,
    bumpMap: barkMaps.bumpMap || null,
    bumpScale: 0.015,
    roughness: 0.92,
  });
  const trunkMesh = new THREE.Mesh(trunkGeo, trunkMat);
  trunkMesh.position.set(parts.trunk.x, parts.trunk.y, parts.trunk.z);
  trunkMesh.rotation.y = parts.trunk.rotY;
  trunkMesh.scale.set(parts.trunk.sx, parts.trunk.sy, parts.trunk.sz);
  trunkMesh.castShadow = true;
  group.add(trunkMesh);

  if (parts.branches.length > 0) {
    const bGeo = new THREE.CylinderGeometry(0.45, 0.85, 1, 6);
    parts.branches.forEach((b) => {
      const m = new THREE.Mesh(
        bGeo,
        new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.88 })
      );
      m.position.set(b.x, b.y, b.z);
      m.rotation.set(b.rotX || 0, b.rotY || 0, b.rotZ || 0);
      m.scale.set(b.sx, b.sy, b.sz);
      m.castShadow = true;
      group.add(m);
    });
  }

  const addFoliageList = (list, geo, roughness = 0.82, doubleSide = false) => {
    const hasVertexColors = Boolean(geo.attributes?.color);
    list.forEach((p) => {
      const mat = new THREE.MeshStandardMaterial({
        color: p.color,
        vertexColors: hasVertexColors,
        map: leafMaps.map || null,
        bumpMap: leafMaps.bumpMap || null,
        bumpScale: 0.010,
        roughness,
        metalness: 0.02,
        envMapIntensity: 0.16,
        side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(p.x, p.y, p.z);
      m.rotation.set(p.rotX || 0, p.rotY || 0, p.rotZ || 0);
      m.scale.set(p.sx, p.sy, p.sz);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    });
  };

  if (parts.canopyClumps.length > 0) addFoliageList(parts.canopyClumps, createOrganicCanopyGeometry(0.145), 0.84);
  if (parts.umbrellaPads.length > 0) addFoliageList(parts.umbrellaPads, createUmbrellaCanopyGeometry(), 0.84);
  if (parts.blossomClumps.length > 0) addFoliageList(parts.blossomClumps, createOrganicCanopyGeometry(0.118), 0.76);
  if (parts.palmFronds.length > 0) addFoliageList(parts.palmFronds, createPalmFrondGeometry(), 0.78, true);
  if (parts.coniferTiers.length > 0) addFoliageList(parts.coniferTiers, new THREE.ConeGeometry(0.118, 0.24, 8), 0.88);

  const heroMapped = resolveTreeSpeciesToGlb(speciesId, Math.round(Math.abs(rotY * 100)));
  registerFloraGlbSwap({
    parent: group,
    proceduralMeshes: [...group.children],
    entries: [
      {
        prefab: heroMapped.prefab,
        x: 0,
        y: -0.015,
        z: 0,
        scale: scale * heroMapped.heightMul,
        rotY,
        tintHex: heroMapped.tintHex,
      },
    ],
  });

  return group;
}

/**
 * Populates detailed native Costa Rican trees across:
 * 1) Parque El Bosque (curated anchor Guanacastes + colorful blooms + Palmas Reales)
 * 2) Parque Okayama & surrounding east-side park lawns
 * 3) ALL auto-detected neighborhood parks & green pockets across the 700m map
 * 4) Boulevard Calle 39 median & Río Tiribí / Quebrada Méndez lush riparian corridor
 */
export function buildCostaRicanArboretum({
  scene,
  mapCenter,
  mapRadius,
  obstacleGrid,
  roadGrid,
  recoveredLotGrid = null,
  extractedTreeSpots = [],
  worldToNavGrid,
  getWalkableGroundY,
  isInAnyPark,
  isNearRoad,
  okayamaCenter = null,
  fountainCenter = { x: -2.95, z: -2.85 },
  applyWindFn = null,
}) {
  const rng = createSeededRng(77105);
  const trees = [];

  if (typeof getWalkableGroundY === "function") _floraWorldCtx.getWalkableGroundY = getWalkableGroundY;
  if (typeof isNearRoad === "function") _floraWorldCtx.isNearRoad = isNearRoad;
  if (typeof worldToNavGrid === "function") _floraWorldCtx.worldToNavGrid = worldToNavGrid;
  if (roadGrid) _floraWorldCtx.roadGrid = roadGrid;

  const isSingleRoadCellAt = (x, z) => {
    const { gx, gz } = worldToNavGrid(x, z);
    if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) return false;
    return roadGrid[gz * NAV_RES + gx] === 1;
  };

  const isRoadCellAt = (x, z, pad = 0) => {
    if (isSingleRoadCellAt(x, z)) return true;
    if (!(pad > 0)) return false;
    const diag = pad * 0.7071;
    return (
      isSingleRoadCellAt(x + pad, z) ||
      isSingleRoadCellAt(x - pad, z) ||
      isSingleRoadCellAt(x, z + pad) ||
      isSingleRoadCellAt(x, z - pad) ||
      isSingleRoadCellAt(x + diag, z + diag) ||
      isSingleRoadCellAt(x + diag, z - diag) ||
      isSingleRoadCellAt(x - diag, z + diag) ||
      isSingleRoadCellAt(x - diag, z - diag)
    );
  };

  const isClearOfRoadAsphalt = (x, z, pad = 0.42) => {
    const safePad = Math.max(0.42, pad);
    if (
      isOnRuta207Bridge(x, z, safePad) ||
      isOnDiag66Bridge(x, z, safePad) ||
      isOnAv11TributaryBridge(x, z, safePad)
    ) {
      return false;
    }
    if (isRoadCellAt(x, z, safePad)) return false;
    if (typeof isNearRoad === "function" && isNearRoad(x, z, safePad)) return false;
    return true;
  };

  const isBlvdCrossStreet = (bx, wz) => {
    return isRoadCellAt(bx + 1.05, wz) || isRoadCellAt(bx - 1.05, wz);
  };

  const isTooCloseToExisting = (x, z, minDist = 0.56) => {
    for (let i = 0; i < trees.length; i++) {
      const dx = trees[i].x - x;
      const dz = trees[i].z - z;
      if (dx * dx + dz * dz < minDist * minDist) return true;
    }
    return false;
  };

  const isParkLandmarkClear = (x, z) => {
    if (!isClearOfRoadAsphalt(x, z, 0.42)) return false;
    if (Math.abs(x - getBoulevardCenterX(z)) < 0.96) return false;
    if (isInMiniPlanche(x, z, 0.36)) return false;
    if (isInNorthernPlayground(x, z, 0.28)) return false;
    // Keep Parque El Bosque and Parque Arpoza walkways / play court clear of trees
    if (isPointOnParkWalkway(x, z, 0.16)) return false;
    if (isPointOnArpozaWalkway(x, z, 0.16)) return false;
    // Keep central circular lawn clearing open for scouts
    if (Math.hypot(x - -2.19, z - -1.25) < 1.02) return false;
    // Keep Central Park campfire base clear
    if (Math.hypot(x - -2.2, z - -1.2) < 0.85) return false;
    // Keep Parque Okayama's smaller Koi Pond, red bridge & Torii gate clear
    if (okayamaCenter && Math.hypot(x - okayamaCenter.x, z - okayamaCenter.z) < 0.85) return false;
    return true;
  };

  // 1) Curated Tall & Lush Hero Native Costa Rican Showcase Trees inside Parque El Bosque
  //    Aligned with Google Maps satellite canopy masses (N Av. 60, NE Av. 60 x C. 39, E C. 39, S Av. 66, W C. 35)
  const elBosqueHeroSpots = [
    // Franja norte (Av. 60) & esquina NO
    { x: -5.05, z: -4.55, species: "guanacaste", glbPrefab: "guanacaste", scale: 1.70 },
    { x: -3.72, z: -4.58, species: "higueron", glbPrefab: "higueron", scale: 1.64 },
    { x: -2.62, z: -4.52, species: "guanacaste", glbPrefab: "copa_2022_b", scale: 1.62 },
    // Gran macizo noreste (Av. 60 x C. 39)
    { x: -1.48, z: -4.42, species: "corteza_amarilla", glbPrefab: "copa_2022_b", scale: 1.54 },
    { x: -1.68, z: -3.52, species: "palma_real", glbPrefab: "palma_1", scale: 1.50 },
    { x: -1.22, z: -3.22, species: "roble_sabana", glbPrefab: "roble_sabana", scale: 1.52 },
    // Borde este (C. 39) & arco este abrazando el claro central
    { x: -1.42, z: -2.05, species: "corteza_amarilla", glbPrefab: "copa_2022_b", scale: 1.48 },
    { x: -1.16, z: -0.92, species: "higueron", glbPrefab: "higueron", scale: 1.58 },
    { x: -1.42, z: 0.36, species: "guanacaste", glbPrefab: "guanacaste", scale: 1.72 },
    // Borde sur (Av. 66)
    { x: -2.85, z: 0.42, species: "jacaranda", glbPrefab: "jacaranda", scale: 1.52 },
    { x: -3.85, z: 0.28, species: "roble_sabana", glbPrefab: "roble_sabana", scale: 1.50 },
    { x: -4.85, z: 0.22, species: "guanacaste", glbPrefab: "guanacaste", scale: 1.66 },
    // Borde oeste (C. 35) & transición interior norte
    { x: -4.15, z: -4.10, species: "palma_real", glbPrefab: "palma_2", scale: 1.56 },
    { x: -5.35, z: -3.65, species: "poro", glbPrefab: "copa_2022_b", scale: 1.50 },
    { x: -5.28, z: -2.42, species: "higueron", glbPrefab: "higueron", scale: 1.60 },
    { x: -5.36, z: -1.28, species: "jacaranda", glbPrefab: "jacaranda", scale: 1.50 },
  ];
  elBosqueHeroSpots.forEach((spot) => {
    if (!isInCentralPark(spot.x, spot.z) || !isParkLandmarkClear(spot.x, spot.z)) return;
    if (isTooCloseToExisting(spot.x, spot.z, 0.56)) return;
    trees.push({
      x: spot.x,
      y: getWalkableGroundY(spot.x, spot.z),
      z: spot.z,
      species: spot.species,
      glbPrefab: spot.glbPrefab || null,
      scale: spot.scale,
      rotY: rng() * Math.PI * 2,
    });
  });

  // 1b) Parque El Bosque organic overlapping tree clusters ("macizos" of 3-5 trees)
  // matching the exact Google Maps satellite canopy density:
  // - North strip (Av. 60) & dense NE mass (Av. 60 x C. 39)
  // - East edge (C. 39) & east arc embracing the central circular lawn clearing
  // - South edge (Av. 66) & punctual clusters along West edge (C. 35)
  // Strictly keeps the central circular lawn, cancha multiuso, play infantil, walkways & campfire 100% clear.
  // Performance-tuned: prioritizes lightweight prefabs and limits sn_retorcido_1/2 to 3 emblematic spots.
  const elBosqueGroves = [
    // Franja norte (Av. 60)
    {
      cx: -4.65, cz: -4.48,
      members: [
        { dx: -0.24, dz: -0.06, species: "guanacaste", prefab: "guanacaste", scale: 1.56, stratum: "tall" },
        { dx: 0.24, dz: -0.04, species: "higueron", prefab: "higueron", scale: 1.44, stratum: "mid" },
        { dx: 0.02, dz: 0.28, species: "cipres", prefab: "copa_2022_b", scale: 1.38, stratum: "tall" },
        { dx: -0.42, dz: 0.26, species: "roble_sabana", prefab: "roble_sabana", scale: 1.26, stratum: "low" },
      ],
    },
    {
      cx: -3.28, cz: -4.46,
      members: [
        { dx: -0.22, dz: -0.06, species: "guanacaste", prefab: "guanacaste", scale: 1.62, stratum: "tall" },
        { dx: 0.28, dz: -0.04, species: "higueron", prefab: "copa_2022_b", scale: 1.50, stratum: "tall" },
        { dx: 0.06, dz: 0.28, species: "poro", prefab: "higueron", scale: 1.34, stratum: "mid" },
      ],
    },
    // Gran macizo noreste (Av. 60 x C. 39)
    {
      cx: -2.25, cz: -4.38,
      members: [
        { dx: -0.28, dz: -0.10, species: "guanacaste", prefab: "guanacaste", scale: 1.66, stratum: "tall" },
        { dx: 0.26, dz: -0.12, species: "higueron", prefab: "higueron", scale: 1.60, stratum: "tall" },
        { dx: -0.04, dz: 0.24, species: "roble_sabana", prefab: "copa_2022_b", scale: 1.46, stratum: "mid" },
        { dx: 0.42, dz: 0.20, species: "palma_real", prefab: "palma_1", scale: 1.44, stratum: "tall" },
        { dx: -0.42, dz: 0.28, species: "corteza_amarilla", prefab: "copa_2022_b", scale: 1.28, stratum: "low" },
      ],
    },
    {
      cx: -1.32, cz: -4.30,
      members: [
        { dx: -0.22, dz: -0.12, species: "guanacaste", prefab: "guanacaste", scale: 1.62, stratum: "tall" },
        { dx: 0.16, dz: -0.08, species: "higueron", prefab: "higueron", scale: 1.56, stratum: "tall" },
        { dx: -0.18, dz: 0.26, species: "jacaranda", prefab: "jacaranda", scale: 1.44, stratum: "mid" },
        { dx: 0.14, dz: 0.28, species: "roble_sabana", prefab: "copa_2022_b", scale: 1.40, stratum: "tall" },
      ],
    },
    {
      cx: -2.18, cz: -3.52,
      members: [
        // Punto emblemático #1 con sn_retorcido_1
        { dx: -0.34, dz: -0.22, species: "higueron", prefab: "sn_retorcido_1", scale: 1.58, stratum: "tall" },
        { dx: 0.20, dz: -0.24, species: "guanacaste", prefab: "copa_2022_b", scale: 1.60, stratum: "tall" },
        { dx: -0.10, dz: 0.24, species: "roble_sabana", prefab: "roble_sabana", scale: 1.42, stratum: "mid" },
        { dx: 0.42, dz: 0.16, species: "poro", prefab: "higueron", scale: 1.32, stratum: "low" },
      ],
    },
    // Borde este (C. 39) y arco este abrazando el claro circular central
    {
      cx: -1.26, cz: -2.82,
      members: [
        { dx: -0.28, dz: -0.24, species: "guanacaste", prefab: "guanacaste", scale: 1.60, stratum: "tall" },
        { dx: 0.12, dz: -0.14, species: "palma_real", prefab: "palma_2", scale: 1.46, stratum: "tall" },
        { dx: -0.24, dz: 0.24, species: "higueron", prefab: "copa_2022_b", scale: 1.52, stratum: "mid" },
        { dx: 0.12, dz: 0.30, species: "roble_sabana", prefab: "roble_sabana", scale: 1.36, stratum: "low" },
      ],
    },
    {
      cx: -1.18, cz: -1.62,
      members: [
        { dx: -0.22, dz: -0.28, species: "higueron", prefab: "higueron", scale: 1.64, stratum: "tall" },
        { dx: 0.10, dz: -0.10, species: "guanacaste", prefab: "guanacaste", scale: 1.56, stratum: "tall" },
        { dx: -0.16, dz: 0.22, species: "corteza_amarilla", prefab: "copa_2022_b", scale: 1.42, stratum: "mid" },
        { dx: 0.10, dz: 0.34, species: "jacaranda", prefab: "jacaranda", scale: 1.32, stratum: "low" },
      ],
    },
    {
      cx: -1.32, cz: -0.45,
      members: [
        { dx: -0.30, dz: -0.20, species: "guanacaste", prefab: "guanacaste", scale: 1.62, stratum: "tall" },
        { dx: 0.14, dz: -0.22, species: "palma_real", prefab: "palma_1", scale: 1.44, stratum: "tall" },
        // Punto emblemático #2 con sn_retorcido_2
        { dx: -0.14, dz: 0.26, species: "higueron", prefab: "sn_retorcido_2", scale: 1.50, stratum: "mid" },
        { dx: 0.18, dz: 0.22, species: "poro", prefab: "copa_2022_b", scale: 1.34, stratum: "low" },
      ],
    },
    // Borde sur (Av. 66) y hombro SO del claro central
    {
      cx: -2.05, cz: 0.20,
      members: [
        { dx: -0.32, dz: -0.16, species: "guanacaste", prefab: "guanacaste", scale: 1.56, stratum: "tall" },
        { dx: 0.18, dz: -0.18, species: "roble_sabana", prefab: "roble_sabana", scale: 1.40, stratum: "mid" },
        { dx: -0.05, dz: 0.16, species: "higueron", prefab: "higueron", scale: 1.48, stratum: "tall" },
        { dx: 0.36, dz: 0.12, species: "corteza_amarilla", prefab: "copa_2022_b", scale: 1.28, stratum: "low" },
      ],
    },
    {
      cx: -3.55, cz: -0.10,
      members: [
        { dx: -0.26, dz: -0.22, species: "higueron", prefab: "higueron", scale: 1.52, stratum: "tall" },
        { dx: 0.24, dz: -0.16, species: "jacaranda", prefab: "jacaranda", scale: 1.42, stratum: "mid" },
        { dx: -0.08, dz: 0.24, species: "guanacaste", prefab: "guanacaste", scale: 1.54, stratum: "tall" },
        { dx: 0.34, dz: 0.22, species: "poro", prefab: "copa_2022_b", scale: 1.26, stratum: "low" },
      ],
    },
    {
      cx: -4.95, cz: 0.18,
      members: [
        { dx: -0.28, dz: -0.14, species: "guanacaste", prefab: "guanacaste", scale: 1.56, stratum: "tall" },
        { dx: 0.16, dz: -0.24, species: "palma_real", prefab: "palma_2", scale: 1.42, stratum: "tall" },
        { dx: -0.10, dz: 0.16, species: "roble_sabana", prefab: "roble_sabana", scale: 1.38, stratum: "mid" },
        { dx: 0.36, dz: 0.14, species: "corteza_amarilla", prefab: "copa_2022_b", scale: 1.26, stratum: "low" },
      ],
    },
    // Grupos puntuales en borde oeste (C. 35)
    {
      cx: -5.18, cz: -3.62,
      members: [
        // Punto emblemático #3 con sn_retorcido_1
        { dx: -0.14, dz: -0.24, species: "higueron", prefab: "sn_retorcido_1", scale: 1.50, stratum: "tall" },
        { dx: 0.26, dz: -0.12, species: "roble_sabana", prefab: "roble_sabana", scale: 1.36, stratum: "mid" },
        { dx: 0.04, dz: 0.26, species: "guanacaste", prefab: "copa_2022_b", scale: 1.40, stratum: "tall" },
      ],
    },
    {
      cx: -5.16, cz: -2.35,
      members: [
        { dx: -0.16, dz: -0.20, species: "guanacaste", prefab: "guanacaste", scale: 1.54, stratum: "tall" },
        { dx: 0.24, dz: -0.14, species: "poro", prefab: "copa_2022_b", scale: 1.32, stratum: "low" },
        { dx: -0.02, dz: 0.26, species: "higueron", prefab: "higueron", scale: 1.46, stratum: "mid" },
      ],
    },
    {
      cx: -5.14, cz: -1.05,
      members: [
        { dx: -0.16, dz: -0.22, species: "jacaranda", prefab: "jacaranda", scale: 1.48, stratum: "tall" },
        { dx: 0.24, dz: -0.10, species: "guanacaste", prefab: "guanacaste", scale: 1.52, stratum: "tall" },
        { dx: 0.06, dz: 0.28, species: "corteza_amarilla", prefab: "copa_2022_b", scale: 1.28, stratum: "low" },
      ],
    },
  ];

  const elBosqueUnderstoryEntries = [];
  const elBosqueUnderstoryPrefabs = [
    "sotobosque",
    "veranera",
    "flores_clump",
    "sn_helecho",
    "sotobosque",
    "veranera",
  ];
  const isClearOfCentralLawnAndPaths = (x, z) =>
    isInCentralPark(x, z) &&
    isParkLandmarkClear(x, z) &&
    Math.hypot(x - -2.19, z - -1.25) >= 1.15;

  let groveUnderstoryIdx = 0;
  for (let g = 0; g < elBosqueGroves.length; g++) {
    const grove = elBosqueGroves[g];
    for (let m = 0; m < grove.members.length; m++) {
      const mem = grove.members[m];
      const tx = grove.cx + mem.dx;
      const tz = grove.cz + mem.dz;
      if (!isInCentralPark(tx, tz) || !isParkLandmarkClear(tx, tz)) continue;
      if (isTooCloseToExisting(tx, tz, 0.38)) continue;
      const ty = getWalkableGroundY(tx, tz);
      trees.push({
        x: tx,
        y: ty,
        z: tz,
        species: mem.species,
        glbPrefab: mem.prefab,
        stratum: mem.stratum,
        scale: mem.scale * (0.94 + rng() * 0.14),
        rotY: rng() * Math.PI * 2,
      });

      // Hug the base of each grove tree with 2-3 instanced low tropical understory plants/shrubs/flowers
      const bushCount = 2 + ((g + m) % 2);
      for (let b = 0; b < bushCount; b++) {
        const ang = rng() * Math.PI * 2;
        const rad = 0.18 + rng() * 0.18;
        const ux = tx + Math.cos(ang) * rad;
        const uz = tz + Math.sin(ang) * rad;
        if (!isClearOfCentralLawnAndPaths(ux, uz)) continue;
        const prefab = elBosqueUnderstoryPrefabs[groveUnderstoryIdx % elBosqueUnderstoryPrefabs.length];
        const isFlowering = prefab === "veranera" || prefab === "flores_clump";
        const baseScale = prefab === "sotobosque"
          ? 0.12 + rng() * 0.045
          : prefab === "sn_helecho"
            ? 0.125 + rng() * 0.04
            : 0.095 + rng() * 0.04;
        elBosqueUnderstoryEntries.push({
          prefab,
          x: ux,
          y: getWalkableGroundY(ux, uz) - 0.015,
          z: uz,
          scale: baseScale,
          rotY: rng() * Math.PI * 2,
          tintHex: isFlowering
            ? null
            : TROPICAL_CANOPY_PALETTE.greens[(groveUnderstoryIdx + 1) % TROPICAL_CANOPY_PALETTE.greens.length],
        });
        groveUnderstoryIdx++;
      }
    }
  }

  // 2) Curated Native Costa Rican Grove framing Parque Okayama's outer park lawn (all around the Japanese garden!)
  if (okayamaCenter) {
    const okayamaRingSpecies = [
      "roble_sabana",
      "corteza_amarilla",
      "palma_real",
      "jacaranda",
      "guanacaste",
      "roble_sabana",
      "higueron",
      "poro",
      "palma_real",
      "corteza_amarilla",
    ];
    for (let i = 0; i < okayamaRingSpecies.length; i++) {
      const ang = (i / okayamaRingSpecies.length) * Math.PI * 2 + 0.18;
      const rad = 1.55 + (i % 2) * 0.52;
      const ox = okayamaCenter.x + Math.cos(ang) * rad;
      const oz = okayamaCenter.z + Math.sin(ang) * rad;
      if (!isInAnyPark(ox, oz) || !isParkLandmarkClear(ox, oz)) continue;
      if (isTooCloseToExisting(ox, oz, 0.72)) continue;
      trees.push({
        x: ox,
        y: getWalkableGroundY(ox, oz),
        z: oz,
        species: okayamaRingSpecies[i],
        scale: 1.05 + rng() * 0.30,
        rotY: rng() * Math.PI * 2,
      });
    }
  }

  // 2b) Curated native Costa Rican showcase trees in Parque Arpoza, Parque El Bosque 3, Av. 66B pocket & West pockets
  const neighborhoodParkShowcase = [
    { x: -4.45, z: -13.65, species: "guanacaste", scale: 1.24, check: isInArpozaPark },
    { x: -2.05, z: -13.85, species: "corteza_amarilla", scale: 1.12, check: isInArpozaPark },
    { x: -1.95, z: -14.92, species: "roble_sabana", scale: 1.08, check: isInArpozaPark },
    { x: -4.25, z: -14.20, species: "palma_real", scale: 1.10, check: isInArpozaPark },
    { x: 10.45, z: -4.80, species: "roble_sabana", scale: 1.06, check: isInBosqueTresPark },
    { x: 9.88, z: -3.72, species: "higueron", scale: 1.04, check: isInBosqueTresPark },
    { x: 10.36, z: 7.42, species: "corteza_amarilla", scale: 0.84, check: isInAv66bPocketPark },
    { x: -12.88, z: -8.35, species: "roble_sabana", scale: 0.98, check: isInWestPocketParks },
    { x: -12.55, z: -4.92, species: "jacaranda", scale: 0.94, check: isInWestPocketParks },
    { x: -15.10, z: 6.45, species: "guanacaste", scale: 1.08, check: isInWestPocketParks },
  ];
  for (const spot of neighborhoodParkShowcase) {
    if (!spot.check(spot.x, spot.z) || !isParkLandmarkClear(spot.x, spot.z)) continue;
    if (isTooCloseToExisting(spot.x, spot.z, 0.62)) continue;
    trees.push({
      x: spot.x,
      y: getWalkableGroundY(spot.x, spot.z),
      z: spot.z,
      species: spot.species,
      scale: spot.scale,
      rotY: rng() * Math.PI * 2,
    });
  }

  // 3) Boulevard Calle 39: Discrete slightly-narrower rounded-capsule grass median islands with yellow curbs
  // broken cleanly at every cross-street intersection (matching real Google Street View C. 39!)
  const blvdMedianSegments = computeBoulevardMedianSegments(isBlvdCrossStreet, BOULEVARD_MEDIAN_CONFIG);
  setBoulevardMedianSegments(blvdMedianSegments);

  const buildCurvedCapsuleGeo = (zStart, zEnd, halfW, height, bevel = false) => {
    const pts = sampleBoulevardMedianCapsulePoints(zStart, zEnd, halfW, 16);
    const shape = new THREE.Shape();
    // Shape lives in (x, -z) because rotateX(-PI/2) maps (x, y, z_ext) -> (x, z_ext, -y)
    shape.moveTo(pts[0].x, -pts[0].z);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i].x, -pts[i].z);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: height,
      bevelEnabled: bevel,
      bevelThickness: bevel ? 0.005 : 0,
      bevelSize: bevel ? 0.003 : 0,
      bevelSegments: bevel ? 2 : 0,
      curveSegments: 16,
    });
    geo.rotateX(-Math.PI / 2);
    return geo;
  };

  const blvdMedianGroup = new THREE.Group();
  blvdMedianGroup.name = "boulevardMedianIslands";
  const blvdYellowCurbMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.roads.lineYellow),
    roughness: 0.68,
    metalness: 0.04,
    envMapIntensity: 0.14,
  });
  const blvdGrassTopMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0x34782e),
    roughness: 0.95,
    metalness: 0.01,
    envMapIntensity: 0.10,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const blvdBaseRoadY = 1.122;

  const blvdFlowers = [];
  const blvdArecaLeafColors = [
    clampAlbedoHex(0x286b2a),
    clampAlbedoHex(0x337d32),
    clampAlbedoHex(0x3e8c3a),
  ];
  const blvdFlowerColors = [
    clampAlbedoHex(0xc93b78), // veranera rosa
    clampAlbedoHex(0xc84b31), // coral / poró
    clampAlbedoHex(0xd8a822), // amarillo corteza
    clampAlbedoHex(0x7c4fc2), // jacaranda / morado
    clampAlbedoHex(0xd8d4cb), // blanco suave
  ];
  // Soft rounded tropical shrub cluster with flowering accents for median end-caps (replaces spiky arecas)
  const pushBlvdEndShrub = (ax, ay, az, scale = 1.0) => {
    const baseLeaf = blvdArecaLeafColors[Math.floor(rng() * blvdArecaLeafColors.length)];
    const accentLeaf = blvdArecaLeafColors[Math.floor(rng() * blvdArecaLeafColors.length)];
    const bloomHex = blvdFlowerColors[Math.floor(rng() * blvdFlowerColors.length)];
    // Central rounded bush dome + two low side cushions
    blvdFlowers.push({
      x: ax,
      y: ay + 0.022 * scale,
      z: az,
      sx: 1.55 * scale,
      sy: 1.15 * scale,
      sz: 1.55 * scale,
      rotY: rng() * Math.PI * 2,
      color: baseLeaf,
    });
    for (const side of [-1, 1]) {
      const ang = rng() * Math.PI * 2;
      blvdFlowers.push({
        x: ax + side * 0.028 * scale,
        y: ay + 0.012 * scale,
        z: az + side * 0.022 * scale,
        sx: 1.15 * scale,
        sy: 0.85 * scale,
        sz: 1.15 * scale,
        rotY: ang,
        color: accentLeaf,
      });
    }
    // Delicate top flowering cluster
    blvdFlowers.push({
      x: ax + (rng() - 0.5) * 0.024 * scale,
      y: ay + 0.056 * scale,
      z: az + (rng() - 0.5) * 0.024 * scale,
      sx: 0.92 * scale,
      sy: 0.72 * scale,
      sz: 0.92 * scale,
      rotY: rng() * Math.PI * 2,
      color: bloomHex,
    });
  };

  const curbRimW = 0.018;
  blvdMedianSegments.forEach((seg) => {
    // Inset straight body endpoints by halfW so the outward semicircular caps finish exactly at [zStart, zEnd]
    const bodyStart = seg.zStart + BOULEVARD_MEDIAN_HALF_WIDTH;
    const bodyEnd = seg.zEnd - BOULEVARD_MEDIAN_HALF_WIDTH;
    if (bodyEnd - bodyStart < 0.12) return;
    const baseY = Math.min(
      getWalkableGroundY(seg.cx, seg.zMid) - BOULEVARD_MEDIAN_TOP_OFFSET,
      blvdBaseRoadY + 0.012
    );

    const curbMesh = new THREE.Mesh(
      buildCurvedCapsuleGeo(bodyStart, bodyEnd, BOULEVARD_MEDIAN_HALF_WIDTH, 0.036, true),
      blvdYellowCurbMat
    );
    curbMesh.position.y = baseY - 0.008;
    curbMesh.receiveShadow = true;
    curbMesh.castShadow = true;
    blvdMedianGroup.add(curbMesh);

    // Concentric grass interior hugs the exact same centerlines [bodyStart, bodyEnd] with radius (halfW - curbRimW)
    const grassMesh = new THREE.Mesh(
      buildCurvedCapsuleGeo(
        bodyStart,
        bodyEnd,
        Math.max(0.032, BOULEVARD_MEDIAN_HALF_WIDTH - curbRimW),
        0.044,
        false
      ),
      blvdGrassTopMat
    );
    grassMesh.position.y = baseY - 0.006;
    grassMesh.receiveShadow = true;
    blvdMedianGroup.add(grassMesh);

    const segLen = bodyEnd - bodyStart;

    // Soft rounded tropical flowering shrubs marking the rounded heads/ends of every median segment
    if (segLen >= 0.34) {
      const capInset = Math.min(0.05, segLen * 0.12);
      for (const endZ of [bodyStart + capInset, bodyEnd - capInset]) {
        const ex = getBoulevardCenterX(endZ);
        if (Math.hypot(ex - mapCenter.x, endZ - mapCenter.z) > mapRadius * 0.94) continue;
        const eBaseY = Math.min(getWalkableGroundY(ex, endZ), 1.155) + 0.034;
        pushBlvdEndShrub(ex, eBaseY, endZ, 0.90 + rng() * 0.22);
      }
    }

    // Flowering tropical plants & low shrubs dotted strictly along the median centerline (jitterX = 0)
    if (segLen >= 0.28) {
      const fStep = 0.34;
      for (let fz = bodyStart + 0.08; fz <= bodyEnd - 0.08; fz += fStep) {
        const fx = getBoulevardCenterX(fz);
        if (Math.hypot(fx - mapCenter.x, fz - mapCenter.z) > mapRadius * 0.94) continue;
        const fBaseY = Math.min(getWalkableGroundY(fx, fz), 1.155) + 0.040;
        const leafHex = blvdArecaLeafColors[Math.floor(rng() * blvdArecaLeafColors.length)];
        const bloomHex = blvdFlowerColors[Math.floor(rng() * blvdFlowerColors.length)];
        blvdFlowers.push({
          x: fx,
          y: fBaseY,
          z: fz,
          sx: 1.35 + rng() * 0.45,
          sy: 0.92 + rng() * 0.32,
          sz: 1.35 + rng() * 0.45,
          rotY: rng() * Math.PI * 2,
          color: leafHex,
        });
        blvdFlowers.push({
          x: fx,
          y: fBaseY + 0.028,
          z: fz,
          sx: 0.85 + rng() * 0.40,
          sy: 0.72 + rng() * 0.25,
          sz: 0.85 + rng() * 0.40,
          rotY: rng() * Math.PI * 2,
          color: bloomHex,
        });
      }
    }

    // Helper matching traffic.js central boulevard lamp cadence so trunks never collide with poles
    const blvdLampMaxZ = Math.max(14.80, BOULEVARD_END_Z - 0.42);
    const isNearBoulevardLampZ = (checkZ, minDist = 0.42) => {
      for (let lz = -18.4; lz <= blvdLampMaxZ; lz += 2.96) {
        if (Math.abs(checkZ - lz) < minDist) {
          if (!isBlvdCrossStreet(getBoulevardCenterX(lz), lz)) return true;
        }
      }
      return false;
    };

    // Populate each real median island with denser multi-species native trees (extra large alongside Parque El Bosque!)
    // Strictly straight-trunk centered prefabs (never sn_retorcido_1/2), jitterX = 0 on getBoulevardCenterX(z)
    const blvdStraightPrefabs = ["guanacaste", "higueron", "copa_2022_b", "roble_sabana", "jacaranda", "palma_1", "palma_2"];
    if (segLen >= 0.36) {
      const treeSpacing = 0.84;
      const treeMargin = Math.min(0.24, segLen * 0.28);
      const minZ = bodyStart + treeMargin;
      const maxZ = bodyEnd - treeMargin;
      const usable = Math.max(0, maxZ - minZ);
      const count = usable < 0.08 ? 1 : Math.floor(usable / treeSpacing) + 1;
      for (let t = 0; t < count; t++) {
        let tz =
          count === 1
            ? (bodyStart + bodyEnd) * 0.5
            : THREE.MathUtils.lerp(minZ, maxZ, t / (count - 1));
        if (isNearBoulevardLampZ(tz, 0.42)) {
          const shiftPos = tz + 0.42;
          const shiftNeg = tz - 0.42;
          if (shiftPos <= maxZ && !isNearBoulevardLampZ(shiftPos, 0.42)) {
            tz = shiftPos;
          } else if (shiftNeg >= minZ && !isNearBoulevardLampZ(shiftNeg, 0.42)) {
            tz = shiftNeg;
          } else {
            continue;
          }
        }
        const tx = getBoulevardCenterX(tz);
        if (Math.hypot(tx - mapCenter.x, tz - mapCenter.z) > mapRadius * 0.94) continue;
        // Guard against cross-street asphalt encroaching into median ends
        if (isBlvdCrossStreet(tx, tz) || isBlvdCrossStreet(tx, tz + 0.28) || isBlvdCrossStreet(tx, tz - 0.28)) continue;
        if (isTooCloseToExisting(tx, tz, 0.44)) continue;
        const tBaseY = Math.min(getWalkableGroundY(tx, tz), 1.155);
        const species = pickNativeCostaRicanSpecies(rng, "boulevard");
        const nearParqueElBosque = tz >= -6.2 && tz <= 2.6;
        const isCanopyGiant = species === "higueron" || species === "guanacaste" || species === "roble_sabana";
        const isCompactMedianPalm = !nearParqueElBosque && (t % 4 === 2);
        const glbPrefab = isCompactMedianPalm
          ? (t % 2 === 0 ? "palma_1" : "palma_2")
          : blvdStraightPrefabs[(trees.length + t) % 5];
        const treeScale = isCompactMedianPalm
          ? 0.72 + rng() * 0.16
          : nearParqueElBosque
            ? isCanopyGiant
              ? 1.36 + rng() * 0.34
              : 1.22 + rng() * 0.30
            : isCanopyGiant
              ? 1.08 + rng() * 0.28
              : 1.02 + rng() * 0.26;
        trees.push({
          x: tx,
          y: tBaseY,
          z: tz,
          species: isCompactMedianPalm ? "palma_real" : species,
          glbPrefab,
          scale: treeScale,
          rotY: rng() * Math.PI * 2,
          allowBoulevardMedian: true,
        });
      }
    }
  });

  // Render all median flowering plants & rounded end-cap shrubs in 1 smooth cached-material InstancedMesh
  let blvdFlowerInst = null;
  if (blvdFlowers.length > 0) {
    const fDummy = new THREE.Object3D();
    const fColor = new THREE.Color();
    const flowerGeo = new THREE.DodecahedronGeometry(0.036, 1);
    const flowerMat = new THREE.MeshStandardMaterial({
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.14,
    });
    const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, blvdFlowers.length);
    flowerInst.castShadow = false;
    flowerInst.receiveShadow = true;
    for (let i = 0; i < blvdFlowers.length; i++) {
      const it = blvdFlowers[i];
      fDummy.position.set(it.x, it.y, it.z);
      fDummy.rotation.set(0, it.rotY || 0, 0);
      fDummy.scale.set(it.sx, it.sy, it.sz);
      fDummy.updateMatrix();
      flowerInst.setMatrixAt(i, fDummy.matrix);
      fColor.setHex(it.color);
      flowerInst.setColorAt(i, fColor);
    }
    flowerInst.instanceMatrix.needsUpdate = true;
    if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
    blvdMedianGroup.add(flowerInst);
    blvdFlowerInst = flowerInst;
  }

  // 3a) Parque del Grafitti (east of Iglesia El Bosque) now has its own curated high-canopy shade trees in parqueDelGrafitti.js

  // 3b) Repopulate 100% of stripped old blocky GLB tree spots across Parque El Bosque, other parks & open corner lots
  // using our sculpted native Costa Rican species (preserving real Google Maps forest density!)
  const MAX_TREES = 470;
  for (let i = 0; i < extractedTreeSpots.length && trees.length < MAX_TREES; i++) {
    const spot = extractedTreeSpots[i];
    if (!spot || spot.onBlvd) continue;
    if (isInChurchMiniPark(spot.x, spot.z, 0.14)) continue;
    if (
      isInTiribiWater(spot.x, spot.z, 0.25) ||
      isInTiribiTributaryWater(spot.x, spot.z, 0.22) ||
      isInScoutRiverAccessTrail(spot.x, spot.z, 0.15) ||
      isInBulevarEndLandmark(spot.x, spot.z, 0.08) ||
      isInPeriSanAntonio(spot.x, spot.z, 0.12) ||
      isInEastSouthCommercialFrontage(spot.x, spot.z, 0.14)
    ) continue;
    if (Math.abs(spot.x - getBoulevardCenterX(spot.z)) < 0.96) continue;
    if (Math.hypot(spot.x - mapCenter.x, spot.z - mapCenter.z) > mapRadius * 0.90) continue;
    if (!isClearOfRoadAsphalt(spot.x, spot.z, 0.42)) continue;

    const inPark = isInAnyPark(spot.x, spot.z) || spot.inPark;
    if (inPark) {
      if (!isParkLandmarkClear(spot.x, spot.z)) continue;
      if (isTooCloseToExisting(spot.x, spot.z, 0.64)) continue;
      const inCentral = isInCentralPark(spot.x, spot.z);
      const nearOkayama = okayamaCenter && Math.hypot(spot.x - okayamaCenter.x, spot.z - okayamaCenter.z) < 4.5;
      const zoneType = inCentral ? "central_park" : nearOkayama ? "okayama" : "park";
      const species = pickNativeCostaRicanSpecies(rng, zoneType);
      const centralScale =
        species === "guanacaste" || species === "higueron"
          ? 1.44 + rng() * 0.34
          : 1.30 + rng() * 0.36;
      trees.push({
        x: spot.x,
        y: getWalkableGroundY(spot.x, spot.z),
        z: spot.z,
        species,
        scale: inCentral ? centralScale : species === "guanacaste" ? 1.16 + rng() * 0.28 : 0.96 + rng() * 0.36,
        rotY: rng() * Math.PI * 2,
      });
    } else {
      // Open neighborhood green lot or recovered corner plaza (strictly off buildings, roads & reserved Church lot)
      if (isInChurchLot(spot.x, spot.z, 0.25)) continue;
      const { gx, gz } = worldToNavGrid(spot.x, spot.z);
      if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) continue;
      const idx = gz * NAV_RES + gx;
      if (obstacleGrid[idx] === 1 || roadGrid[idx] === 1) continue;
      if (isTooCloseToExisting(spot.x, spot.z, 0.78)) continue;
      const species = pickNativeCostaRicanSpecies(rng, "park");
      trees.push({
        x: spot.x,
        y: getWalkableGroundY(spot.x, spot.z),
        z: spot.z,
        species,
        scale: 0.98 + rng() * 0.30,
        rotY: rng() * Math.PI * 2,
      });
    }
  }

  // 4) Dense diverse tall native Costa Rican trees across Parque El Bosque, Parque Okayama & EVERY auto-detected park!
  const step = 0.88;
  const maxR = mapRadius * 0.89;
  for (let wx = mapCenter.x - maxR; wx <= mapCenter.x + maxR && trees.length < MAX_TREES; wx += step) {
    for (let wz = mapCenter.z - maxR; wz <= mapCenter.z + maxR && trees.length < MAX_TREES; wz += step) {
      const jx = wx + (rng() - 0.5) * 0.48;
      const jz = wz + (rng() - 0.5) * 0.48;
      if (Math.hypot(jx - mapCenter.x, jz - mapCenter.z) > maxR) continue;
      if (!isInAnyPark(jx, jz)) continue;
      if (isInChurchMiniPark(jx, jz, 0.14)) continue;
      if (
        isInTiribiWater(jx, jz, 0.25) ||
        isInTiribiTributaryWater(jx, jz, 0.22) ||
        isInScoutRiverAccessTrail(jx, jz, 0.15) ||
        isInBulevarEndLandmark(jx, jz, 0.08) ||
        isInPeriSanAntonio(jx, jz, 0.12) ||
        isInEastSouthCommercialFrontage(jx, jz, 0.14)
      ) continue;
      if (!isParkLandmarkClear(jx, jz)) continue;

      const inCentral = isInCentralPark(jx, jz);
      const nearOkayama = okayamaCenter && Math.hypot(jx - okayamaCenter.x, jz - okayamaCenter.z) < 4.5;
      const zoneType = inCentral ? "central_park" : nearOkayama ? "okayama" : "park";

      const keepChance = inCentral ? 0.68 : 0.68;
      if (rng() > keepChance) continue;
      if (isTooCloseToExisting(jx, jz, inCentral ? 0.66 : 0.68)) continue;

      const species = pickNativeCostaRicanSpecies(rng, zoneType);
      const baseScale = inCentral
        ? species === "guanacaste" || species === "higueron"
          ? 1.46 + rng() * 0.32
          : 1.28 + rng() * 0.38
        : species === "guanacaste"
          ? 1.18 + rng() * 0.28
          : 0.94 + rng() * 0.40;
      trees.push({
        x: jx,
        y: getWalkableGroundY(jx, jz),
        z: jz,
        species,
        scale: baseScale,
        rotY: rng() * Math.PI * 2,
      });
    }
  }

  // 5) Lush riparian native forest corridor along Río Tiribí / Quebrada Méndez & outer green rim
  const rimStep = 1.24;
  for (let wx = mapCenter.x - mapRadius * 0.94; wx <= mapCenter.x + mapRadius * 0.94 && trees.length < MAX_TREES; wx += rimStep) {
    for (let wz = mapCenter.z - mapRadius * 0.94; wz <= mapCenter.z + mapRadius * 0.94 && trees.length < MAX_TREES; wz += rimStep) {
      const jx = wx + (rng() - 0.5) * 0.66;
      const jz = wz + (rng() - 0.5) * 0.66;
      const dist = Math.hypot(jx - mapCenter.x, jz - mapCenter.z);
      if (dist < mapRadius * 0.80 || dist > mapRadius * 0.94) continue;
      if (isInAnyPark(jx, jz) || !isClearOfRoadAsphalt(jx, jz, 0.44)) continue;
      if (
        isInTiribiWater(jx, jz, 0.25) ||
        isInTiribiTributaryWater(jx, jz, 0.22) ||
        isInScoutRiverAccessTrail(jx, jz, 0.15) ||
        isInBulevarEndLandmark(jx, jz, 0.08) ||
        isInPeriSanAntonio(jx, jz, 0.12) ||
        isInEastSouthCommercialFrontage(jx, jz, 0.14)
      ) continue;

      const { gx, gz } = worldToNavGrid(jx, jz);
      if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) continue;
      const idx = gz * NAV_RES + gx;
      if (obstacleGrid[idx] === 1 || roadGrid[idx] === 1) continue;

      const isRiverSide = jz > mapCenter.z + 2.0 || jx < mapCenter.x - 4.0;
      if (rng() > (isRiverSide ? 0.64 : 0.30)) continue;
      if (isTooCloseToExisting(jx, jz, 0.70)) continue;

      trees.push({
        x: jx,
        y: getWalkableGroundY(jx, jz),
        z: jz,
        species: pickNativeCostaRicanSpecies(rng, "riparian"),
        scale: 0.96 + rng() * 0.44,
        rotY: rng() * Math.PI * 2,
      });
    }
  }

  if (trees.length === 0) {
    return { trees: [], meshes: [] };
  }

  // Collect all composite parts across every tree for ultra-fast GPU instanced rendering
  const allTrunks = [];
  const allShadows = [];
  const allBranches = [];
  const allCanopy = [];
  const allUmbrellas = [];
  const allBlossoms = [];
  const allPalmFronds = [];
  const allConifers = [];

  for (let i = 0; i < trees.length; i++) {
    const parts = buildNativeTreeParts(trees[i], rng);
    allTrunks.push(parts.trunk);
    allShadows.push(parts.shadow);
    for (let k = 0; k < parts.branches.length; k++) allBranches.push(parts.branches[k]);
    for (let k = 0; k < parts.canopyClumps.length; k++) allCanopy.push(parts.canopyClumps[k]);
    for (let k = 0; k < parts.umbrellaPads.length; k++) allUmbrellas.push(parts.umbrellaPads[k]);
    for (let k = 0; k < parts.blossomClumps.length; k++) allBlossoms.push(parts.blossomClumps[k]);
    for (let k = 0; k < parts.palmFronds.length; k++) allPalmFronds.push(parts.palmFronds[k]);
    for (let k = 0; k < parts.coniferTiers.length; k++) allConifers.push(parts.coniferTiers[k]);
  }

  const barkMaps = getBarkMaps();
  const leafMaps = getLeafClusterMaps();
  const shadowTex = getSoftContactShadowTexture();
  const dummy = new THREE.Object3D();
  dummy.rotation.order = "YXZ";
  const cTmp = new THREE.Color();

  function bakeInstanced(list, geo, mat, castShadow = true, receiveShadow = true) {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rotX || 0, it.rotY || 0, it.rotZ || 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (typeof it.color === "number") {
        cTmp.setHex(it.color);
        mesh.setColorAt(i, cTmp);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  // 1) Ground contact shadows scaled per species canopy footprint
  const shadowGeo = new THREE.PlaneGeometry(0.46, 0.46).rotateX(-Math.PI * 0.5);
  const shadowMat = shadowTex
    ? new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.44, depthWrite: false })
    : new THREE.MeshBasicMaterial({ color: 0x0b1610, transparent: true, opacity: 0.2, depthWrite: false });
  const treeShadowMesh = new THREE.InstancedMesh(shadowGeo, shadowMat, allShadows.length);
  treeShadowMesh.renderOrder = 1;
  for (let i = 0; i < allShadows.length; i++) {
    const sh = allShadows[i];
    dummy.position.set(sh.x, sh.y, sh.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(sh.scale, 1, sh.scale);
    dummy.updateMatrix();
    treeShadowMesh.setMatrixAt(i, dummy.matrix);
  }
  treeShadowMesh.instanceMatrix.needsUpdate = true;
  treeShadowMesh.computeBoundingSphere();

  // 2) Flared buttressed trunks with textured bark + per-species bark tint
  const trunkMat = new THREE.MeshStandardMaterial({
    map: barkMaps.map || null,
    bumpMap: barkMaps.bumpMap || null,
    bumpScale: 0.016,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.12,
  });
  const trunkMesh = bakeInstanced(allTrunks, createFlaredTrunkGeometry(), trunkMat, true, true);

  // 3) Secondary forked limbs & palm crownshafts
  const branchMat = new THREE.MeshStandardMaterial({
    map: barkMaps.map || null,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.12,
  });
  const branchMesh = bakeInstanced(allBranches, new THREE.CylinderGeometry(0.45, 0.85, 1, 6), branchMat, true, false);

  // 4) Sculpted organic broadleaf clumps (Higuerón + flowering trees under-foliage)
  const canopyMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: leafMaps.map || null,
    bumpMap: leafMaps.bumpMap || null,
    bumpScale: 0.011,
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.16,
  });
  if (typeof applyWindFn === "function") applyWindFn(canopyMat, 0.014);
  const canopyMesh = bakeInstanced(allCanopy, createOrganicCanopyGeometry(0.145), canopyMat, true, true);

  // 5) Guanacaste wide scalloped umbrella canopy pads
  const umbrellaMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: leafMaps.map || null,
    bumpMap: leafMaps.bumpMap || null,
    bumpScale: 0.012,
    roughness: 0.83,
    metalness: 0.02,
    envMapIntensity: 0.16,
  });
  if (typeof applyWindFn === "function") applyWindFn(umbrellaMat, 0.012);
  const umbrellaMesh = bakeInstanced(allUmbrellas, createUmbrellaCanopyGeometry(), umbrellaMat, true, true);

  // 6) Vibrant Costa Rican flowering blossom clouds (Roble pink, Corteza gold, Jacaranda violet, Poró orange)
  const blossomMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: leafMaps.map || null,
    bumpMap: leafMaps.bumpMap || null,
    bumpScale: 0.009,
    roughness: 0.74,
    metalness: 0.02,
    envMapIntensity: 0.18,
  });
  if (typeof applyWindFn === "function") applyWindFn(blossomMat, 0.017);
  const blossomMesh = bakeInstanced(allBlossoms, createOrganicCanopyGeometry(0.118), blossomMat, true, true);

  // 7) Arching 3D Palma Real fronds
  const palmMat = new THREE.MeshStandardMaterial({
    map: leafMaps.map || null,
    bumpMap: leafMaps.bumpMap || null,
    bumpScale: 0.010,
    roughness: 0.78,
    metalness: 0.03,
    envMapIntensity: 0.18,
    side: THREE.DoubleSide,
  });
  if (typeof applyWindFn === "function") applyWindFn(palmMat, 0.022, "radial");
  const palmFrondMesh = bakeInstanced(allPalmFronds, createPalmFrondGeometry(), palmMat, true, true);

  // 8) 4-tier sculpted Ciprés conifer spires
  const cipresMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: leafMaps.map || null,
    bumpMap: leafMaps.bumpMap || null,
    bumpScale: 0.010,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.14,
  });
  if (typeof applyWindFn === "function") applyWindFn(cipresMat, 0.010);
  const coniferGeo = applyStylizedCanopyShading(new THREE.ConeGeometry(0.118, 0.24, 8), {
    centerYOffset: -0.34,
    normalBlend: 0.78,
    bottomTint: [0.82, 1.00, 1.05],
    topTint: [1.22, 1.20, 0.92],
  });
  const cipresMesh = bakeInstanced(allConifers, coniferGeo, cipresMat, true, true);

  // 8a) Zero square concrete alcorques in parks or lawns — trees grow organically from grass & understory
  // 8b) Rounded yellow-curbed grass median islands replace the old flat grey tree-pit cylinders
  const blvdTreeCurbMesh = blvdMedianGroup.children.length > 0 ? blvdMedianGroup : null;

  // 9) Real 3D swaying tropical grass tufts + subtle wildflowers across ALL parks, interior yards & river corridor (strictly off roads & sidewalks!)
  const { grassTuftMesh, wildflowerMesh } = buildParkGrassTufts({
    mapCenter,
    mapRadius,
    obstacleGrid,
    roadGrid,
    recoveredLotGrid,
    worldToNavGrid,
    getWalkableGroundY,
    isInAnyPark,
    isNearRoad,
    okayamaCenter,
    fountainCenter,
    applyWindFn,
    trees,
  });

  const created = [
    treeShadowMesh,
    trunkMesh,
    branchMesh,
    canopyMesh,
    umbrellaMesh,
    blossomMesh,
    palmFrondMesh,
    cipresMesh,
    blvdTreeCurbMesh,
    grassTuftMesh,
    wildflowerMesh,
  ].filter(Boolean);

  if (scene) {
    created.forEach((m) => scene.add(m));

    // Register solid circular trunk colliders for all arboretum trees (trunks only, excludes shrubs/flowers/zacate)
    // and collect grounded GLB InstancedMesh entries (sunk -0.015 u into ground so zero trunks float)
    const arboretumGlbEntries = [];
    const parkUnderstoryPrefabs = ["sotobosque", "veranera", "flores_clump", "sn_helecho"];
    let parkUnderstoryCount = 0;
    const MAX_EXTRA_PARK_UNDERSTORY = 96;
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i];
      const mapped = resolveTreeSpeciesToGlb(t.species, i, t.stratum || null);
      const resolvedPrefab = t.glbPrefab || mapped.prefab;
      registerTreeCollider(t.x, t.z, computeTreeTrunkRadius(t.species, t.scale, resolvedPrefab));
      const glbScale = (t.scale || 1.0) * mapped.heightMul;
      const widthMul = (mapped.widthMul || 1.0) * (0.98 + (i % 3) * 0.045);
      const heightVar = 0.96 + ((i + 1) % 3) * 0.045;
      const groundSink =
        resolvedPrefab === "sn_retorcido_1" || resolvedPrefab === "sn_retorcido_2" ? 0.020 : 0.015;
      arboretumGlbEntries.push({
        prefab: resolvedPrefab,
        x: t.x,
        y: t.y - groundSink,
        z: t.z,
        sx: glbScale * widthMul,
        sy: glbScale * heightVar,
        sz: glbScale * widthMul,
        rotY: t.rotY || 0,
        tintHex: mapped.tintHex,
        allowBoulevardMedian: Boolean(t.allowBoulevardMedian),
        preserveY: Boolean(t.allowBoulevardMedian),
      });

      // Add organic low tropical understory around non-grove park trees (neighborhood parks & El Bosque heroes)
      if (
        parkUnderstoryCount < MAX_EXTRA_PARK_UNDERSTORY &&
        isInAnyPark(t.x, t.z) &&
        !t.stratum &&
        Math.abs(t.x - getBoulevardCenterX(t.z)) >= 0.96
      ) {
        const ang = rng() * Math.PI * 2;
        const rad = 0.18 + rng() * 0.16;
        const ux = t.x + Math.cos(ang) * rad;
        const uz = t.z + Math.sin(ang) * rad;
        if (
          isInAnyPark(ux, uz) &&
          isParkLandmarkClear(ux, uz) &&
          (!isInCentralPark(ux, uz) || Math.hypot(ux - -2.19, uz - -1.25) >= 1.15)
        ) {
          const uPrefab = parkUnderstoryPrefabs[parkUnderstoryCount % parkUnderstoryPrefabs.length];
          const isFlowering = uPrefab !== "sotobosque";
          arboretumGlbEntries.push({
            prefab: uPrefab,
            x: ux,
            y: getWalkableGroundY(ux, uz) - 0.015,
            z: uz,
            scale: uPrefab === "sotobosque" ? 0.115 + rng() * 0.04 : 0.095 + rng() * 0.038,
            rotY: rng() * Math.PI * 2,
            tintHex: isFlowering
              ? null
              : TROPICAL_CANOPY_PALETTE.greens[(parkUnderstoryCount + 2) % TROPICAL_CANOPY_PALETTE.greens.length],
          });
          parkUnderstoryCount++;
        }
      }
    }
    for (let i = 0; i < elBosqueUnderstoryEntries.length; i++) {
      arboretumGlbEntries.push(elBosqueUnderstoryEntries[i]);
    }
    const blvdUnderstoryPrefabs = [
      "sotobosque",
      "veranera",
      "flores_clump",
      "sn_helecho",
    ];
    for (let i = 0; i < blvdFlowers.length; i += 2) {
      const bf = blvdFlowers[i];
      const cx = getBoulevardCenterX(bf.z);
      const prefab = blvdUnderstoryPrefabs[(i >> 1) % blvdUnderstoryPrefabs.length];
      const baseScale = THREE.MathUtils.clamp(((bf.sx + bf.sz) * 0.5) * 0.068, 0.075, 0.145);
      arboretumGlbEntries.push({
        prefab,
        x: cx,
        y: Math.min(getWalkableGroundY(cx, bf.z), 1.155) - 0.015,
        z: bf.z,
        scale: baseScale,
        rotY: bf.rotY || 0,
        tintHex: null,
        allowBoulevardMedian: true,
        preserveY: true,
      });
    }

    registerFloraGlbSwap({
      scene,
      proceduralMeshes: [
        trunkMesh,
        branchMesh,
        canopyMesh,
        umbrellaMesh,
        blossomMesh,
        palmFrondMesh,
        cipresMesh,
        blvdFlowerInst,
      ].filter(Boolean),
      entries: arboretumGlbEntries,
    });
  }

  return {
    trees,
    treeShadowMesh,
    trunkMesh,
    branchMesh,
    canopyMesh,
    umbrellaMesh,
    blossomMesh,
    palmFrondMesh,
    cipresMesh,
    blvdTreeCurbMesh,
    grassTuftMesh,
    wildflowerMesh,
  };
}

// Sculpted low-profile 3D tuft of 7 angled tapered tropical grass blades (zacate)
// Scaled to ~33% of legacy height/width so grass hugs the ground and never competes with avatar height
export function createGrassTuftGeometry() {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const bladeCount = 7;

  // Luminous emerald-teal root -> fresh lush mid-green -> warm sunlit lime tip
  const rootC = [0.34, 0.56, 0.36];
  const midC = [0.68, 0.88, 0.52];
  const tipC = [1.08, 1.06, 0.82];

  for (let b = 0; b < bladeCount; b++) {
    const ang = (b / bladeCount) * Math.PI * 2 + (b % 2) * 0.24;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const px = -sa;
    const pz = ca;
    const w = 0.018 + (b % 2) * 0.003;
    const h = 0.072 + (b % 3) * 0.022;
    const lean = 0.032 + (b % 3) * 0.012;
    const ox = ca * (0.015 + (b % 2) * 0.008);
    const oz = sa * (0.015 + (b % 2) * 0.008);

    const base = b * 5;
    // Bottom-left, bottom-right, mid-left, mid-right, pointed tip leaning outward
    positions.push(
      ox - px * w, 0, oz - pz * w,
      ox + px * w, 0, oz + pz * w,
      ox + ca * (lean * 0.48) - px * (w * 0.62), h * 0.56, oz + sa * (lean * 0.48) - pz * (w * 0.62),
      ox + ca * (lean * 0.48) + px * (w * 0.62), h * 0.56, oz + sa * (lean * 0.48) + pz * (w * 0.62),
      ox + ca * lean, h, oz + sa * lean
    );
    uvs.push(0, 0, 1, 0, 0.15, 0.56, 0.85, 0.56, 0.5, 1);
    colors.push(
      ...rootC,
      ...rootC,
      ...midC,
      ...midC,
      ...tipC
    );
    indices.push(
      base, base + 1, base + 2,
      base + 1, base + 3, base + 2,
      base + 2, base + 3, base + 4
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildParkGrassTufts({
  mapCenter,
  mapRadius,
  obstacleGrid = null,
  roadGrid = null,
  recoveredLotGrid = null,
  worldToNavGrid = null,
  getWalkableGroundY,
  isInAnyPark,
  isNearRoad,
  okayamaCenter = null,
  fountainCenter = { x: -2.95, z: -2.85 },
  applyWindFn = null,
  trees = [],
}) {
  const rng = createSeededRng(88421);
  const tufts = [];
  const wildflowers = [];
  const step = 0.46;
  const maxR = mapRadius * 0.91;
  const MAX_TUFTS = 1850;
  // Brighter painterly zacate tints (multiplied with luminous root-to-tip vertex shading!)
  const grassPalette = [0x50a441, 0x62b447, 0x42923c, 0x74be4a, 0x4b993f, 0x82bc46];
  const flowerPalette = [0xfefce8, 0xfef08a, 0xfbcfe8, 0xfde68a, 0xfba772, 0xc4b5fd];

  const isNearTreeBase = (x, z, maxDist = 0.52) => {
    const maxDistSq = maxDist * maxDist;
    for (let i = 0; i < trees.length; i++) {
      const dx = trees[i].x - x;
      const dz = trees[i].z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= 0.014 && d2 <= maxDistSq) return true;
    }
    return false;
  };

  const isNearParkPerimeter = (x, z, probe = 0.48) => {
    return (
      !isInAnyPark(x + probe, z) ||
      !isInAnyPark(x - probe, z) ||
      !isInAnyPark(x, z + probe) ||
      !isInAnyPark(x, z - probe)
    );
  };

  // Dedicated low-profile grass clusters hugging park tree bases (keeps central lawns clean)
  for (let i = 0; i < trees.length && tufts.length < MAX_TUFTS * 0.45; i++) {
    const tr = trees[i];
    if (!tr || !isInAnyPark(tr.x, tr.z)) continue;
    const baseCount = 3 + Math.floor(rng() * 3);
    for (let k = 0; k < baseCount && tufts.length < MAX_TUFTS * 0.45; k++) {
      const ang = (k / baseCount) * Math.PI * 2 + (rng() - 0.5) * 0.55;
      const rad = 0.14 + rng() * 0.24;
      const tx = tr.x + Math.cos(ang) * rad;
      const tz = tr.z + Math.sin(ang) * rad;
      if (!isInAnyPark(tx, tz) || isNearRoad(tx, tz, 0.22)) continue;
      if (isPointOnParkWalkway(tx, tz, 0.08) || isPointOnArpozaWalkway(tx, tz, 0.08)) continue;
      const gy = getWalkableGroundY(tx, tz);
      if (gy < 0.88 || gy >= 1.158) continue;
      const scale = 0.34 + rng() * 0.16;
      tufts.push({
        x: tx,
        y: gy - 0.002,
        z: tz,
        scale,
        rotY: rng() * Math.PI * 2,
        color: grassPalette[Math.floor(rng() * grassPalette.length)],
      });
      if (rng() < 0.24) {
        wildflowers.push({
          x: tx + (rng() - 0.5) * 0.03,
          y: gy + 0.056 * scale,
          z: tz + (rng() - 0.5) * 0.03,
          scale: 0.72 + rng() * 0.45,
          color: flowerPalette[Math.floor(rng() * flowerPalette.length)],
        });
      }
    }
  }

  for (let wx = mapCenter.x - maxR; wx <= mapCenter.x + maxR && tufts.length < MAX_TUFTS; wx += step) {
    for (let wz = mapCenter.z - maxR; wz <= mapCenter.z + maxR && tufts.length < MAX_TUFTS; wz += step) {
      const jx = wx + (rng() - 0.5) * 0.38;
      const jz = wz + (rng() - 0.5) * 0.38;
      const dist = Math.hypot(jx - mapCenter.x, jz - mapCenter.z);
      if (dist > maxR) continue;

      // Strict road, boulevard & landmark exclusion so ZERO 3D zacate ever touches asphalt or concrete sidewalks!
      if (Math.abs(jx - getBoulevardCenterX(jz)) < 0.94) continue;
      if (isNearRoad(jx, jz, 0.24)) continue;
      if (isInMiniPlanche(jx, jz, 0.22)) continue;
      if (isInNorthernPlayground(jx, jz, 0.16)) continue;
      if (Math.hypot(jx - fountainCenter.x, jz - fountainCenter.z) < 0.58) continue;
      if (Math.hypot(jx - -4.65, jz - -2.55) < 0.54) continue;
      if (okayamaCenter && Math.hypot(jx - okayamaCenter.x, jz - okayamaCenter.z) < 1.18) continue;

      let idx = -1;
      if (worldToNavGrid) {
        const { gx, gz } = worldToNavGrid(jx, jz);
        if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) continue;
        idx = gz * NAV_RES + gx;
        if (roadGrid && roadGrid[idx] === 1) continue;
        if (obstacleGrid && obstacleGrid[idx] === 1) continue;
      }

      if (isInChurchLot(jx, jz, 0.20)) continue;
      if (isInTiribiWater(jx, jz, 0.42) || isInTiribiTributaryWater(jx, jz, 0.30)) continue;
      if (isInScoutRiverAccessTrail(jx, jz, 0.14)) continue;
      if (isInPeriSanAntonio(jx, jz, 0.14) || isInEastSouthCommercialFrontage(jx, jz, 0.14)) continue;
      const gy = getWalkableGroundY(jx, jz);
      if (gy < 0.88 || gy >= 1.168) continue;

      const inPark = isInAnyPark(jx, jz);
      const inRecoveredLot = idx >= 0 && recoveredLotGrid && recoveredLotGrid[idx] === 1;
      const inRiparian = !inPark && dist >= mapRadius * 0.78 && dist <= mapRadius * 0.91;

      const clumpWave = Math.sin(jx * 1.35 + jz * 0.95) * Math.cos(jz * 1.25 - jx * 0.8);
      let keepProb = 0;
      let scaleBase = 0.32;
      let scaleSpan = 0.16;

      if (inPark) {
        // Keep tufts off raised park concrete footpaths (y >= 1.158) and concrete/arpoza walkways
        if (gy >= 1.158 || isPointOnParkWalkway(jx, jz, 0.10) || isPointOnArpozaWalkway(jx, jz, 0.10)) continue;
        const nearWalkwayBorder = isPointOnParkWalkway(jx, jz, 0.34) || isPointOnArpozaWalkway(jx, jz, 0.30);
        const nearTree = isNearTreeBase(jx, jz, 0.56);
        const nearPerimeter = isNearParkPerimeter(jx, jz, 0.52);
        // Cluster around tree bases, walkway borders, and park perimeters; keep central lawns clean & manicured
        if (nearTree || nearWalkwayBorder || nearPerimeter) {
          keepProb = (nearTree ? 0.68 : nearWalkwayBorder ? 0.58 : 0.48) + clumpWave * 0.12;
        } else {
          keepProb = 0.04 + Math.max(0, clumpWave) * 0.03;
        }
      } else if (inRiparian) {
        if (isNearRoad(jx, jz, 0.36)) continue;
        keepProb = 0.36 + clumpWave * 0.12;
        scaleBase = 0.36;
        scaleSpan = 0.18;
      } else {
        // Interior residential block gardens & recovered open corner lots (strictly off concrete sidewalks!)
        if (isNearRoad(jx, jz, 0.38)) continue;
        keepProb = (inRecoveredLot ? 0.34 : 0.22) + clumpWave * 0.08;
        scaleBase = 0.28;
        scaleSpan = 0.14;
      }

      if (rng() > keepProb) continue;

      const scale = scaleBase + rng() * scaleSpan;
      tufts.push({
        x: jx,
        y: gy - 0.002,
        z: jz,
        scale,
        rotY: rng() * Math.PI * 2,
        color: grassPalette[Math.floor(rng() * grassPalette.length)],
      });

      if (inPark && rng() < 0.20) {
        wildflowers.push({
          x: jx + (rng() - 0.5) * 0.035,
          y: gy + 0.056 * scale,
          z: jz + (rng() - 0.5) * 0.035,
          scale: 0.70 + rng() * 0.45,
          color: flowerPalette[Math.floor(rng() * flowerPalette.length)],
        });
      }
    }
  }

  if (tufts.length === 0) return { grassTuftMesh: null, wildflowerMesh: null };

  const geo = createGrassTuftGeometry();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.18,
    side: THREE.DoubleSide,
  });
  if (typeof applyWindFn === "function") applyWindFn(mat, 0.012, "root");

  const mesh = new THREE.InstancedMesh(geo, mat, tufts.length);
  mesh.castShadow = false;
  mesh.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  for (let i = 0; i < tufts.length; i++) {
    const tf = tufts[i];
    dummy.position.set(tf.x, tf.y, tf.z);
    dummy.rotation.set(0, tf.rotY, 0);
    dummy.scale.set(tf.scale, tf.scale * (0.88 + (i % 3) * 0.12), tf.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(tf.color);
    mesh.setColorAt(i, cTmp);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();

  let wildflowerMesh = null;
  if (wildflowers.length > 0) {
    const flGeo = new THREE.DodecahedronGeometry(0.0075, 0);
    const flMat = new THREE.MeshStandardMaterial({
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.18,
    });
    wildflowerMesh = new THREE.InstancedMesh(flGeo, flMat, wildflowers.length);
    wildflowerMesh.castShadow = false;
    wildflowerMesh.receiveShadow = false;
    for (let i = 0; i < wildflowers.length; i++) {
      const fl = wildflowers[i];
      dummy.position.set(fl.x, fl.y, fl.z);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.setScalar(fl.scale);
      dummy.updateMatrix();
      wildflowerMesh.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(fl.color);
      wildflowerMesh.setColorAt(i, cTmp);
    }
    wildflowerMesh.instanceMatrix.needsUpdate = true;
    if (wildflowerMesh.instanceColor) wildflowerMesh.instanceColor.needsUpdate = true;
    wildflowerMesh.computeBoundingSphere();
  }

  return { grassTuftMesh: mesh, wildflowerMesh };
}

// =========================================================================
// HYBRID INSTANCED .GLB FLORA CATALOG (QUATERNIUS MAY 2022 + SAFE FALLBACK)
// =========================================================================
export const FLORA_GLB_PREFABS = Object.freeze({
  // Frondosos / río / parque (May 2022, textured leaves)
  guanacaste: "guanacaste.glb",
  higueron: "higueron.glb",
  copa_2022_a: "copa_2022_a.glb",
  copa_2022_b: "copa_2022_b.glb",
  copa_2022_c: "copa_2022_c.glb",
  // Altos / esbeltos / floridos (May 2022, textured leaves)
  jacaranda: "jacaranda.glb",
  roble_sabana: "roble_sabana.glb",
  alto_2022_a: "alto_2022_a.glb",
  alto_2022_b: "alto_2022_b.glb",
  alto_2022_c: "alto_2022_c.glb",
  // Stylized Nature (sn_*.glb — troncos oscuros coherentes, sotobosque, flores y rocas)
  sn_arbol_1: "sn_arbol_1.glb",
  sn_arbol_2: "sn_arbol_2.glb",
  sn_arbol_3: "sn_arbol_3.glb",
  sn_retorcido_1: "sn_retorcido_1.glb",
  sn_retorcido_2: "sn_retorcido_2.glb",
  sn_cipres_1: "sn_cipres_1.glb",
  sn_cipres_2: "sn_cipres_2.glb",
  sn_helecho: "sn_helecho.glb",
  sn_planta_1: "sn_planta_1.glb",
  sn_planta_7: "sn_planta_7.glb",
  sn_flores_3: "sn_flores_3.glb",
  sn_flores_4: "sn_flores_4.glb",
  sn_roca_1: "sn_roca_1.glb",
  sn_roca_2: "sn_roca_2.glb",
  // Palmeras
  palma_1: "palma_1.glb",
  palma_2: "palma_2.glb",
  // Arbustos / sotobosque (May 2022) & detalles de estanque/río
  sotobosque: "sotobosque.glb",
  veranera: "veranera.glb",
  flores_clump: "flores_clump.glb",
  roca_musgo: "roca_musgo.glb",
  nenufar: "nenufar.glb",
});

const HERO_ALPHA_LEAF_PREFABS = new Set([
  "guanacaste",
  "higueron",
  "copa_2022_a",
  "copa_2022_b",
  "copa_2022_c",
  "jacaranda",
  "roble_sabana",
  "alto_2022_a",
  "alto_2022_b",
  "alto_2022_c",
  "sn_arbol_1",
  "sn_arbol_2",
  "sn_arbol_3",
  "sn_retorcido_1",
  "sn_retorcido_2",
  "sn_cipres_1",
  "sn_cipres_2",
]);
const SOLID_FOLIAGE_TREE_PREFABS = new Set([
  "palma_1",
  "palma_2",
  "sotobosque",
  "sn_helecho",
  "sn_planta_1",
  "sn_planta_7",
]);
const PRESERVE_COLOR_FLORA_PREFABS = new Set([
  "sn_flores_3",
  "sn_flores_4",
  "veranera",
  "flores_clump",
  "nenufar",
]);
// Small decorative flora (flowers, ferns, understory plants, small shrubs, rocks & lily pads)
// never cast shadows so they don't saturate sunLight's short shadow pass on mobile/PC.
export const SMALL_DECORATIVE_FLORA_PREFABS = new Set([
  "sn_arbusto",
  "sn_arbusto_flores",
  "sn_helecho",
  "sn_planta_1",
  "sn_planta_7",
  "sn_flores_3",
  "sn_flores_4",
  "sn_roca_1",
  "sn_roca_2",
  "sotobosque",
  "veranera",
  "flores_clump",
  "roca_musgo",
  "nenufar",
]);
const TREE_COLLIDER_GLB_PREFABS = new Set([
  "guanacaste",
  "higueron",
  "copa_2022_a",
  "copa_2022_b",
  "copa_2022_c",
  "jacaranda",
  "roble_sabana",
  "alto_2022_a",
  "alto_2022_b",
  "alto_2022_c",
  "sn_arbol_1",
  "sn_arbol_2",
  "sn_arbol_3",
  "sn_retorcido_1",
  "sn_retorcido_2",
  "sn_cipres_1",
  "sn_cipres_2",
  "palma_1",
  "palma_2",
]);

function computeGlbTreeTrunkRadius(prefab, entry, worldScaleMul = 1.0) {
  if (!TREE_COLLIDER_GLB_PREFABS.has(prefab)) return 0;
  let hs = 1.0;
  if (Number.isFinite(entry?.sx) && Number.isFinite(entry?.sz)) {
    hs = (Math.abs(entry.sx) + Math.abs(entry.sz)) * 0.5;
  } else if (Number.isFinite(entry?.scale) && entry.scale > 0) {
    hs = Math.abs(entry.scale);
  } else if (Number.isFinite(entry?.diameter) && entry.diameter > 0) {
    hs = Math.abs(entry.diameter);
  }
  const ws = Number.isFinite(worldScaleMul) && worldScaleMul > 0 ? worldScaleMul : 1.0;
  let factor = 0.074;
  if (prefab === "sn_retorcido_1" || prefab === "sn_retorcido_2") factor = 0.108;
  else if (prefab === "guanacaste") factor = 0.098;
  else if (prefab === "higueron") factor = 0.094;
  else if (prefab === "palma_1" || prefab === "palma_2") factor = 0.058;
  return THREE.MathUtils.clamp(hs * ws * factor, 0.036, 0.128);
}

const _tmpTreeWorldPos = new THREE.Vector3();
const _tmpTreeWorldScale = new THREE.Vector3();

function registerGlbEntriesTreeColliders(entries, parent = null) {
  if (!Array.isArray(entries) || entries.length === 0) return;
  let worldScaleMul = 1.0;
  if (parent) {
    parent.updateWorldMatrix(true, false);
    parent.getWorldScale(_tmpTreeWorldScale);
    worldScaleMul = (Math.abs(_tmpTreeWorldScale.x) + Math.abs(_tmpTreeWorldScale.z)) * 0.5 || 1.0;
  }
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!e || !TREE_COLLIDER_GLB_PREFABS.has(e.prefab)) continue;
    const radius = computeGlbTreeTrunkRadius(e.prefab, e, worldScaleMul);
    if (!(radius > 0)) continue;
    if (parent) {
      _tmpTreeWorldPos.set(e.x || 0, e.y || 0, e.z || 0).applyMatrix4(parent.matrixWorld);
      registerTreeCollider(_tmpTreeWorldPos.x, _tmpTreeWorldPos.z, radius);
    } else {
      registerTreeCollider(e.x, e.z, radius);
    }
  }
}

/**
 * Unified Costa Rican tropical canopy palette (~90%+ rich varied greens tuned to contrast
 * clearly against park grass 0x286234–0x55963a, plus restrained floral accents).
 */
export const TROPICAL_CANOPY_PALETTE = Object.freeze({
  greens: Object.freeze([
    clampAlbedoHex(0x144528), // 0: verde selva profundo (sombra rica para copas altas)
    clampAlbedoHex(0x1b5c52), // 1: verde jade-bosque frío (contraste azulado frente al zacate)
    clampAlbedoHex(0x226342), // 2: verde esmeralda tropical
    clampAlbedoHex(0x2c6e3b), // 3: verde cafetal / hoja madura
    clampAlbedoHex(0x467a28), // 4: verde oliva-bosque cálido
    clampAlbedoHex(0x6b942b), // 5: verde musgo-lima soleado (acento cálido en bordes/copas bajas)
    clampAlbedoHex(0x3a7d5c), // 6: verde salvia-pino fresco
  ]),
  willowGreens: Object.freeze([
    clampAlbedoHex(0x1b5c52),
    clampAlbedoHex(0x3a7d5c),
    clampAlbedoHex(0x467a28),
    clampAlbedoHex(0x6b942b),
  ]),
  cipresGreens: Object.freeze([
    clampAlbedoHex(0x133e25),
    clampAlbedoHex(0x18524a),
    clampAlbedoHex(0x215c38),
  ]),
  palmGreens: Object.freeze([
    clampAlbedoHex(0x1e5c34),
    clampAlbedoHex(0x3c7d32),
    clampAlbedoHex(0x548a2e),
  ]),
  roblePink: Object.freeze([
    clampAlbedoHex(0xdfa0be),
    clampAlbedoHex(0xe6b0ca),
  ]),
  cortezaYellow: Object.freeze([
    clampAlbedoHex(0xe6c858),
    clampAlbedoHex(0xedd36b),
  ]),
  jacarandaLilac: Object.freeze([
    clampAlbedoHex(0xb8a0ea),
    clampAlbedoHex(0xc4b0f0),
  ]),
});

const _floraGlbCatalogCache = new Map();
const _floraGlbLoadPromises = new Map();
const _neutralizedLeafTextureCache = new Map();
let _lastLoadedFloraGlbCatalog = {};

function pickFromPalette(arr, idx) {
  return arr[Math.abs(Math.floor(idx || 0)) % arr.length];
}

const LEAFY_2022_PREFABS = Object.freeze(["copa_2022_a", "copa_2022_b", "copa_2022_c"]);
const TALL_2022_PREFABS = Object.freeze(["alto_2022_a", "alto_2022_b", "alto_2022_c"]);

/**
 * Maps a logical Costa Rican tree species to a May 2022 GLB prefab key, height multiplier,
 * and unified luminous Costa Rican tropical tintHex (~80-85% greens, ~15-20% soft yellow/pink/lilac).
 */
export function resolveTreeSpeciesToGlb(species, variantIndex = 0, stratum = null) {
  const idx = Math.abs(Math.floor(variantIndex || 0));
  // Deterministic 7-tone green ramp tuned to stand out clearly from park lawns (0x286234–0x55963a):
  // 0 selva profunda, 1 jade-bosque frío, 2 esmeralda, 3 cafetal, 4 oliva cálido, 5 musgo-lima, 6 salvia-pino.
  const canopyGreenOrder = [0, 1, 4, 2, 6, 3, 5, 1, 0, 4];
  const greenTint = TROPICAL_CANOPY_PALETTE.greens[canopyGreenOrder[idx % canopyGreenOrder.length]];
  const deepContrastGreen = TROPICAL_CANOPY_PALETTE.greens[[0, 1, 2, 0, 3, 1, 6][idx % 7]];
  const edgeSunlitGreen = TROPICAL_CANOPY_PALETTE.greens[[4, 5, 6, 2, 4, 1, 5][idx % 7]];
  const stratumGreen =
    stratum === "tall"
      ? deepContrastGreen
      : stratum === "low"
      ? edgeSunlitGreen
      : greenTint;

  switch (species) {
    case "guanacaste": {
      const pool = ["guanacaste", "copa_2022_b", "guanacaste", "copa_2022_a", "higueron"];
      return {
        prefab: pool[idx % pool.length],
        heightMul: 0.76,
        widthMul: 1.08,
        tintHex: stratum === "low" ? edgeSunlitGreen : deepContrastGreen,
      };
    }
    case "higueron": {
      const pool = ["higueron", "copa_2022_b", "higueron", "copa_2022_c", "guanacaste"];
      return {
        prefab: pool[idx % pool.length],
        heightMul: 0.74,
        widthMul: 1.06,
        tintHex: stratum === "low" ? stratumGreen : deepContrastGreen,
      };
    }
    case "poro": {
      const pool = ["copa_2022_b", "copa_2022_a", "higueron", "copa_2022_c", "guanacaste"];
      return {
        prefab: pool[idx % pool.length],
        heightMul: 0.72,
        widthMul: 1.04,
        tintHex: idx % 2 === 0 ? edgeSunlitGreen : greenTint,
      };
    }
    case "roble_sabana": {
      const inBloom = idx % 9 === 0;
      const pool = ["roble_sabana", "copa_2022_b", "copa_2022_a", "roble_sabana", "higueron"];
      return {
        prefab: pool[idx % pool.length],
        heightMul: 0.71,
        widthMul: 1.05,
        tintHex: inBloom ? pickFromPalette(TROPICAL_CANOPY_PALETTE.roblePink, idx) : stratumGreen,
      };
    }
    case "corteza_amarilla":
    case "malinche": {
      const inBloom = idx % 6 === 0;
      const pool = ["copa_2022_b", "guanacaste", "copa_2022_c", "higueron", "roble_sabana"];
      return {
        prefab: pool[idx % pool.length],
        heightMul: 0.71,
        widthMul: 1.05,
        tintHex: inBloom ? pickFromPalette(TROPICAL_CANOPY_PALETTE.cortezaYellow, idx) : edgeSunlitGreen,
      };
    }
    case "jacaranda": {
      const inBloom = idx % 7 === 0;
      const pool = ["jacaranda", "copa_2022_b", "copa_2022_c", "jacaranda", "copa_2022_a"];
      return {
        prefab: pool[idx % pool.length],
        heightMul: 0.71,
        widthMul: 1.04,
        tintHex: inBloom ? pickFromPalette(TROPICAL_CANOPY_PALETTE.jacarandaLilac, idx) : stratumGreen,
      };
    }
    case "cipres": {
      const pool = ["sn_cipres_1", "sn_cipres_2", "copa_2022_b", "higueron"];
      return {
        prefab: pool[idx % pool.length],
        heightMul: 0.77,
        widthMul: 1.02,
        tintHex: pickFromPalette(TROPICAL_CANOPY_PALETTE.cipresGreens, idx),
      };
    }
    case "palma_real":
      return {
        prefab: idx % 2 === 0 ? "palma_1" : "palma_2",
        heightMul: 0.80,
        widthMul: 1.0,
        tintHex: pickFromPalette(TROPICAL_CANOPY_PALETTE.palmGreens, idx),
      };
    case "sauce": {
      const pool = ["copa_2022_b", "higueron", "copa_2022_a", "guanacaste", "copa_2022_c"];
      return {
        prefab: pool[idx % pool.length],
        heightMul: 0.74,
        widthMul: 1.06,
        tintHex: pickFromPalette(TROPICAL_CANOPY_PALETTE.willowGreens, idx),
      };
    }
    default: {
      const pool = ["copa_2022_b", "guanacaste", "higueron", "copa_2022_a", "copa_2022_c"];
      return {
        prefab: pool[idx % pool.length],
        heightMul: 0.72,
        widthMul: 1.04,
        tintHex: stratumGreen,
      };
    }
  }
}

/**
 * Desaturates & lifts a leaf PNG texture into a neutral luminous grayscale albedo (256x256)
 * once at load time while preserving its exact alpha cutout mask. This removes baked Quaternius
 * autumn reds/oranges/dark browns so per-instance Costa Rican tropical tints render cleanly.
 */
function createNeutralizedLeafTexture(srcTex) {
  if (!srcTex || typeof document === "undefined" || typeof document.createElement !== "function") {
    return srcTex;
  }
  const cacheKey = srcTex.uuid || srcTex.id;
  if (cacheKey && _neutralizedLeafTextureCache.has(cacheKey)) {
    return _neutralizedLeafTextureCache.get(cacheKey);
  }
  const img = srcTex.image;
  if (!img || (!img.width && !img.naturalWidth)) {
    return srcTex;
  }

  try {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx) return srcTex;

    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    const imgData = ctx.getImageData(0, 0, size, size);
    const data = imgData.data;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a === 0) continue;
      const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
      // Lift dark autumn pigments into a bright neutral [0.76..1.00] leaf-shading range
      const neutral = Math.round((0.76 + Math.pow(lum, 0.72) * 0.24) * 255);
      data[i] = neutral;
      data[i + 1] = neutral;
      data[i + 2] = neutral;
    }
    ctx.putImageData(imgData, 0, 0);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = srcTex.wrapS;
    tex.wrapT = srcTex.wrapT;
    tex.repeat.copy(srcTex.repeat);
    tex.offset.copy(srcTex.offset);
    tex.flipY = srcTex.flipY;
    tex.anisotropy = 2;
    tex.needsUpdate = true;

    if (cacheKey) _neutralizedLeafTextureCache.set(cacheKey, tex);
    return tex;
  } catch {
    return srcTex;
  }
}

function classifyAndCalibrateGlbMaterial(rawMat, meshName = "", prefabId = "", normMinY = 0, normMaxY = 1) {
  const mat = rawMat && typeof rawMat.clone === "function" ? rawMat.clone() : new THREE.MeshStandardMaterial();
  const label = `${meshName || ""} ${rawMat?.name || ""}`.toLowerCase();

  const hasAlphaTexture = Boolean(
    rawMat &&
      rawMat.map &&
      (rawMat.transparent === true ||
        (typeof rawMat.alphaTest === "number" && rawMat.alphaTest > 0) ||
        Boolean(rawMat.alphaMap) ||
        (HERO_ALPHA_LEAF_PREFABS.has(prefabId) &&
          /leaf|leaves|foliage|canopy|crown|blossom|flower|petal/.test(label)))
  );

  let isTrunk = false;
  if (/bark|trunk|wood|stem|log|branch|stump|brown/.test(label)) {
    isTrunk = true;
  } else if (
    !hasAlphaTexture &&
    !/leaf|leaves|foliage|canopy|crown|blossom|flower|petal|frond|green|red|orange|yellow|autumn|berry|fruit|lily|pad|rock|stone|moss/.test(
      label
    )
  ) {
    if (HERO_ALPHA_LEAF_PREFABS.has(prefabId) && rawMat?.map) {
      isTrunk = true;
    } else if (rawMat?.color) {
      const { r, g, b } = rawMat.color;
      if (r > g * 1.06 && g >= b * 0.9 && normMinY < 0.08 && normMaxY < 0.82) {
        isTrunk = true;
      }
    }
  }

  const preserveNaturalColor = PRESERVE_COLOR_FLORA_PREFABS.has(prefabId);
  const isFoliage =
    !isTrunk &&
    !preserveNaturalColor &&
    (hasAlphaTexture ||
      HERO_ALPHA_LEAF_PREFABS.has(prefabId) ||
      SOLID_FOLIAGE_TREE_PREFABS.has(prefabId));

  if (hasAlphaTexture && !isTrunk) {
    if (!preserveNaturalColor) {
      mat.map = createNeutralizedLeafTexture(mat.map);
      if (mat.color) mat.color.setHex(0xffffff);
      mat.vertexColors = false;
    }
    mat.alphaTest = 0.45;
    mat.transparent = false;
    mat.depthWrite = true;
    mat.side = THREE.DoubleSide;
    if ("roughness" in mat) mat.roughness = 0.88;
    if ("metalness" in mat) mat.metalness = 0.0;
    if ("envMapIntensity" in mat) mat.envMapIntensity = 0.25;
  } else if (isFoliage) {
    // Solid low-poly foliage (Jun 2019 / Stylized Nature trees, shrubs & ferns): reset baked dark/autumn albedo
    // to neutral white so instanceColor paints exact luminous Costa Rican greens / soft blossoms without darkening.
    if (mat.color) mat.color.setHex(0xffffff);
    mat.vertexColors = false;
    mat.transparent = false;
    mat.alphaTest = 0;
    mat.side = THREE.DoubleSide;
    if ("roughness" in mat) {
      mat.roughness = THREE.MathUtils.clamp(
        typeof mat.roughness === "number" ? mat.roughness : 0.90,
        0.88,
        0.92
      );
    }
    if ("metalness" in mat) mat.metalness = 0.0;
    if ("envMapIntensity" in mat) mat.envMapIntensity = 0.25;
  } else {
    // Trunks (warm natural wood tones, untouched by instanceColor) & non-tree details (flowers/rocks/lilies)
    mat.transparent = false;
    mat.alphaTest = 0;
    if (preserveNaturalColor) {
      mat.side = THREE.DoubleSide;
    }
    if ("roughness" in mat) {
      mat.roughness = THREE.MathUtils.clamp(
        typeof mat.roughness === "number" ? mat.roughness : 0.91,
        0.88,
        0.92
      );
    }
    if ("metalness" in mat) mat.metalness = 0.0;
    if ("envMapIntensity" in mat) mat.envMapIntensity = preserveNaturalColor ? 0.25 : 0.22;
    if (mat.color && !mat.map) {
      mat.color.setHex(clampAlbedoHex(mat.color.getHex()));
    }
  }

  mat.fog = true;
  mat.needsUpdate = true;
  return { material: mat, isTrunk, isFoliage, hasAlphaTexture };
}

const GROUNDED_BUSH_GLB_PREFABS = new Set([
  "sotobosque",
  "veranera",
  "flores_clump",
  "sn_helecho",
]);

function normalizeGlbSceneToPrefabParts(rootScene, prefabId = "") {
  rootScene.updateMatrixWorld(true);
  const rawMeshes = [];
  rootScene.traverse((obj) => {
    if (obj && obj.isMesh && obj.geometry) {
      rawMeshes.push(obj);
    }
  });
  if (rawMeshes.length === 0) return { parts: [], normalizedXZ: 1.0 };

  const bounds = new THREE.Box3();
  const tmpBox = new THREE.Box3();
  for (const mesh of rawMeshes) {
    mesh.geometry.computeBoundingBox();
    if (!mesh.geometry.boundingBox) continue;
    tmpBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    bounds.union(tmpBox);
  }
  if (bounds.isEmpty()) return { parts: [], normalizedXZ: 1.0 };

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bounds.getSize(size);
  bounds.getCenter(center);

  // Center tree pivots by the trunk base (bottom 18% of vertices) so asymmetric canopies never push trunks onto asphalt
  let pivotX = center.x;
  let pivotZ = center.z;
  if (TREE_COLLIDER_GLB_PREFABS.has(prefabId) && size.y > 1e-4) {
    const cutoffY = bounds.min.y + size.y * 0.18;
    const vTmp = new THREE.Vector3();
    let bMinX = Infinity;
    let bMaxX = -Infinity;
    let bMinZ = Infinity;
    let bMaxZ = -Infinity;
    let baseCount = 0;
    for (const mesh of rawMeshes) {
      const posAttr = mesh.geometry?.attributes?.position;
      if (!posAttr) continue;
      for (let i = 0; i < posAttr.count; i++) {
        vTmp.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
        if (vTmp.y <= cutoffY) {
          if (vTmp.x < bMinX) bMinX = vTmp.x;
          if (vTmp.x > bMaxX) bMaxX = vTmp.x;
          if (vTmp.z < bMinZ) bMinZ = vTmp.z;
          if (vTmp.z > bMaxZ) bMaxZ = vTmp.z;
          baseCount++;
        }
      }
    }
    if (baseCount >= 3) {
      pivotX = (bMinX + bMaxX) * 0.5;
      pivotZ = (bMinZ + bMaxZ) * 0.5;
    }
  }

  // Normalize base to y = 0 (centered XZ on trunk base for trees) and total height = 1.0
  // Sink low understory/bush alphaTest prefabs so transparent bottom card margins sit flush in the ground
  const invHeight = 1.0 / Math.max(1e-4, size.y);
  const extraBaseSink = GROUNDED_BUSH_GLB_PREFABS.has(prefabId) ? -0.16 : 0;
  const normMatrix = new THREE.Matrix4().compose(
    new THREE.Vector3(-pivotX * invHeight, -bounds.min.y * invHeight + extraBaseSink, -pivotZ * invHeight),
    new THREE.Quaternion(),
    new THREE.Vector3(invHeight, invHeight, invHeight)
  );

  const parts = [];
  for (const mesh of rawMeshes) {
    const geo = mesh.geometry.clone();
    const bakedMatrix = new THREE.Matrix4().multiplyMatrices(normMatrix, mesh.matrixWorld);
    geo.applyMatrix4(bakedMatrix);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const normMinY = geo.boundingBox ? geo.boundingBox.min.y : 0;
    const normMaxY = geo.boundingBox ? geo.boundingBox.max.y : 1;
    const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const { material, isTrunk, isFoliage, hasAlphaTexture } = classifyAndCalibrateGlbMaterial(
      srcMat,
      mesh.name,
      prefabId,
      normMinY,
      normMaxY
    );
    parts.push({ geometry: geo, material, isTrunk, isFoliage, hasAlphaTexture });
  }

  const normalizedXZ = Math.max(size.x, size.z) * invHeight;
  return { parts, normalizedXZ };
}

/**
 * Loads all 21 Quaternius CC0 flora .glb prefabs asynchronously from `basePath`
 * (default `/models/flora/`) with silent Node/404 fallback so missing assets never
 * break the procedural pipeline.
 */
export async function loadFloraGlbCatalog(basePath = "/models/flora/") {
  const normalizedBase = basePath.endsWith("/") ? basePath : `${basePath}/`;
  if (_floraGlbCatalogCache.has(normalizedBase)) {
    return _floraGlbCatalogCache.get(normalizedBase);
  }
  if (_floraGlbLoadPromises.has(normalizedBase)) {
    return _floraGlbLoadPromises.get(normalizedBase);
  }

  // Silent skip in headless Node / unit test environments
  if (typeof window === "undefined" || typeof fetch !== "function") {
    const empty = {};
    _floraGlbCatalogCache.set(normalizedBase, empty);
    _lastLoadedFloraGlbCatalog = empty;
    return empty;
  }

  const loadPromise = (async () => {
    let GLTFLoaderCtor = null;
    try {
      const mod = await import("three/examples/jsm/loaders/GLTFLoader.js");
      GLTFLoaderCtor = mod.GLTFLoader;
    } catch {
      const empty = {};
      _floraGlbCatalogCache.set(normalizedBase, empty);
      _lastLoadedFloraGlbCatalog = empty;
      return empty;
    }

    const loader = new GLTFLoaderCtor();
    const catalog = {};

    await Promise.all(
      Object.entries(FLORA_GLB_PREFABS).map(async ([key, filename]) => {
        const url = `${normalizedBase}${filename}`;
        try {
          const headRes = await fetch(url, { method: "HEAD" });
          if (!headRes || !headRes.ok) return;
          const gltf = await loader.loadAsync(url);
          if (!gltf || !gltf.scene) return;
          const { parts, normalizedXZ } = normalizeGlbSceneToPrefabParts(gltf.scene, key);
          if (parts.length > 0) {
            catalog[key] = { id: key, url, parts, normalizedXZ };
          }
        } catch {
          // Silent fallback to procedural geometry
        }
      })
    );

    _floraGlbCatalogCache.set(normalizedBase, catalog);
    _lastLoadedFloraGlbCatalog = catalog;
    return catalog;
  })();

  _floraGlbLoadPromises.set(normalizedBase, loadPromise);
  return loadPromise;
}

/**
 * Returns the most recently loaded flora GLB catalog (empty object before load or in Node).
 */
export function getLoadedFloraGlbCatalog() {
  return _lastLoadedFloraGlbCatalog;
}

/**
 * Builds a low-draw-call THREE.Group of InstancedMeshes from a normalized GLB prefab entry
 * and an array of precomputed flora transforms ({ x, y, z, scale, sx, sy, sz, rotX, rotY, rotZ, color, tintHex }).
 * Trunks (part.isTrunk) are never tinted with instanceColor.
 */
export function createInstancedFloraFromGlb(
  prefabEntry,
  transforms = [],
  { castShadow = true, receiveShadow = true } = {}
) {
  if (!prefabEntry || !Array.isArray(prefabEntry.parts) || prefabEntry.parts.length === 0) {
    return null;
  }
  if (!Array.isArray(transforms) || transforms.length === 0) {
    return null;
  }

  const group = new THREE.Group();
  group.name = `glbFloraInstanced_${prefabEntry.id || "prefab"}`;

  const dummy = new THREE.Object3D();
  dummy.rotation.order = "YXZ";
  const cTmp = new THREE.Color();

  for (let p = 0; p < prefabEntry.parts.length; p++) {
    const part = prefabEntry.parts[p];
    const inst = new THREE.InstancedMesh(part.geometry, part.material, transforms.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;

    const allowTint = !part.isTrunk;
    const defaultFoliageHex = part.isFoliage
      ? TROPICAL_CANOPY_PALETTE.greens[0]
      : 0xffffff;
    const anyTint =
      allowTint &&
      (part.isFoliage || transforms.some((t) => typeof (t.tintHex ?? t.color) === "number"));

    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i];
      const baseScale = typeof t.scale === "number" ? t.scale : 1.0;
      dummy.position.set(t.x || 0, t.y || 0, t.z || 0);
      dummy.rotation.set(t.rotX || 0, t.rotY || 0, t.rotZ || 0);
      dummy.scale.set(
        typeof t.sx === "number" ? t.sx : baseScale,
        typeof t.sy === "number" ? t.sy : baseScale,
        typeof t.sz === "number" ? t.sz : baseScale
      );
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      if (anyTint) {
        const hex = t.tintHex ?? t.color;
        if (typeof hex === "number") {
          cTmp.setHex(clampAlbedoHex(hex));
        } else if (part.isFoliage) {
          cTmp.setHex(pickFromPalette(TROPICAL_CANOPY_PALETTE.greens, i));
        } else {
          cTmp.setHex(defaultFoliageHex);
        }
        inst.setColorAt(i, cTmp);
      }
    }

    inst.instanceMatrix.needsUpdate = true;
    if (anyTint && inst.instanceColor) {
      inst.instanceColor.needsUpdate = true;
    }
    inst.computeBoundingBox();
    inst.computeBoundingSphere();
    group.add(inst);
  }

  return group;
}

/**
 * Partitions world-space flora entries into a `gridDim × gridDim` XZ spatial grid
 * so each cell gets its own tight bounding sphere for real Three.js frustum culling
 * and short-radius dynamic shadow toggling.
 */
export function partitionFloraEntriesIntoGrid(entries = [], gridDim = 3, bounds = null) {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const dim = Math.max(1, Math.floor(gridDim) || 1);

  let minX = bounds ? bounds.minX : Infinity;
  let maxX = bounds ? bounds.maxX : -Infinity;
  let minZ = bounds ? bounds.minZ : Infinity;
  let maxZ = bounds ? bounds.maxZ : -Infinity;
  if (!bounds) {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const x = e.x || 0;
      const z = e.z || 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }

  const spanX = Math.max(1e-3, maxX - minX);
  const spanZ = Math.max(1e-3, maxZ - minZ);
  const cellMap = new Map();

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const x = e.x || 0;
    const z = e.z || 0;
    const gx = dim === 1 ? 0 : Math.min(dim - 1, Math.max(0, Math.floor(((x - minX) / spanX) * dim)));
    const gz = dim === 1 ? 0 : Math.min(dim - 1, Math.max(0, Math.floor(((z - minZ) / spanZ) * dim)));
    const key = `${gx}_${gz}`;
    let cell = cellMap.get(key);
    if (!cell) {
      cell = {
        key,
        gx,
        gz,
        minX: x,
        maxX: x,
        minZ: z,
        maxZ: z,
        entries: [],
      };
      cellMap.set(key, cell);
    } else {
      if (x < cell.minX) cell.minX = x;
      if (x > cell.maxX) cell.maxX = x;
      if (z < cell.minZ) cell.minZ = z;
      if (z > cell.maxZ) cell.maxZ = z;
    }
    cell.entries.push(e);
  }

  return Array.from(cellMap.values());
}

function getPrefabTriangleCount(prefabEntry) {
  if (!prefabEntry || !Array.isArray(prefabEntry.parts)) return 0;
  let tris = 0;
  for (let i = 0; i < prefabEntry.parts.length; i++) {
    const g = prefabEntry.parts[i]?.geometry;
    if (!g) continue;
    if (g.index) {
      tris += g.index.count / 3;
    } else if (g.attributes?.position) {
      tris += g.attributes.position.count / 3;
    }
  }
  return Math.round(tris);
}

// Shared per-scene world-space batcher partitioned into spatial quadrants so Three.js
// frustum-culls trees behind the camera and only casts shadows within the short shadow radius.
const _sceneGlbFloraBatches = new WeakMap();

function getSceneGlbFloraBatch(scene) {
  let batch = _sceneGlbFloraBatches.get(scene);
  if (!batch) {
    const container = new THREE.Group();
    container.name = "worldGlbFloraInstanced";
    scene.add(container);
    batch = {
      container,
      entriesByPrefab: new Map(),
      proceduralMeshes: new Set(),
      cells: [],
      usingSatelliteProxy: false,
      scheduled: false,
      loaded: false,
    };
    _sceneGlbFloraBatches.set(scene, batch);
  }
  return batch;
}

function markFloraProceduralFallback(obj) {
  if (!obj) return;
  obj.traverse?.((node) => {
    if (!node) return;
    node.userData = node.userData || {};
    node.userData.isFloraProceduralFallback = true;
    node.userData.skipStaticBatch = true;
  });
}

function rebuildSceneGlbFloraBatch(batch, catalog) {
  if (!catalog || Object.keys(catalog).length === 0) return;

  // Clear previous instanced meshes if rebuilt after late registration
  while (batch.container.children.length > 0) {
    batch.container.remove(batch.container.children[0]);
  }
  batch.cells = [];

  // Compute global XZ bounds across all world-space flora entries for consistent spatial quadrants
  const globalBounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const list of batch.entriesByPrefab.values()) {
    for (let i = 0; i < list.length; i++) {
      const x = list[i].x || 0;
      const z = list[i].z || 0;
      if (x < globalBounds.minX) globalBounds.minX = x;
      if (x > globalBounds.maxX) globalBounds.maxX = x;
      if (z < globalBounds.minZ) globalBounds.minZ = z;
      if (z > globalBounds.maxZ) globalBounds.maxZ = z;
    }
  }
  const hasBounds = Number.isFinite(globalBounds.minX) && Number.isFinite(globalBounds.maxX);

  let builtAny = false;
  for (const [prefabKey, list] of batch.entriesByPrefab.entries()) {
    const prefabEntry = catalog[prefabKey];
    if (!prefabEntry || !list.length) continue;

    const isSmall = SMALL_DECORATIVE_FLORA_PREFABS.has(prefabKey);
    const prefabTris = getPrefabTriangleCount(prefabEntry);
    const isHeavyTree = !isSmall && prefabTris >= 1500;
    const totalTris = prefabTris * list.length;

    let gridDim = 1;
    if (isHeavyTree && list.length >= 12) {
      gridDim = 3;
    } else if ((isHeavyTree || totalTris >= 12000) && list.length >= 6) {
      gridDim = 2;
    } else if (list.length >= 24) {
      gridDim = 2;
    }

    const cells = partitionFloraEntriesIntoGrid(list, gridDim, hasBounds ? globalBounds : null);
    for (let c = 0; c < cells.length; c++) {
      const cell = cells[c];
      const instGroup = createInstancedFloraFromGlb(prefabEntry, cell.entries, {
        castShadow: !isSmall,
        receiveShadow: true,
      });
      if (!instGroup) continue;
      instGroup.name = `glbFlora_${prefabKey}_c${cell.gx}_${cell.gz}`;
      batch.container.add(instGroup);
      batch.cells.push({
        prefabKey,
        minX: cell.minX,
        maxX: cell.maxX,
        minZ: cell.minZ,
        maxZ: cell.maxZ,
        isShadowEligible: !isSmall,
        isHeavyTree,
        group: instGroup,
        meshes: instGroup.children,
        lastCastShadow: !isSmall,
        lastVisible: true,
      });
      builtAny = true;
    }
  }

  if (builtAny) {
    batch.usingSatelliteProxy = false;
    for (const mesh of batch.proceduralMeshes) {
      if (mesh) mesh.visible = false;
    }
  }
}

const isCoarsePointerFlora = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

/**
 * Per-frame lightweight controller for spatial flora cells:
 * 1) Enables `castShadow = true` ONLY on spatial quadrants within the short sun shadow radius around `camTarget` (<= 8.5 u).
 * 2) In `scout_cam` and on mobile (`isCoarsePointer`), hides distant heavy `.glb` tree quadrants beyond ~17–18 u (with hysteresis),
 *    while keeping `.glb` 2022 trees always visible at all zoom levels in `strategy`/`vertical`/`satellite` (no proxy swap).
 */
export function updateFloraShadowAndLod(
  scene,
  camTarget,
  cameraPos = null,
  viewMode = "strategy",
  inMinigameArena = false
) {
  if (!scene) return;
  const batch = _sceneGlbFloraBatches.get(scene);
  if (!batch || !batch.loaded || !batch.cells || batch.cells.length === 0) return;

  const tx = camTarget ? camTarget.x : 0;
  const tz = camTarget ? camTarget.z : 0;
  const isScout = viewMode === "scout_cam" && !inMinigameArena;
  const isMobile = isCoarsePointerFlora();
  const isTopDownOverview = viewMode === "vertical" || viewMode === "satellite";

  // Tight shadow radius matching the real short shadow frustum (<= 8.5 u in normal view -> ~12-18 shadow batches instead of 65)
  const shadowRadius = inMinigameArena || viewMode === "satellite" ? 11.5 : 7.2;
  const cullHeavyGlb = !inMinigameArena && !isTopDownOverview && (isScout || isMobile);
  const heavyHideDist = 17.8;
  const heavyShowDist = 16.2;
  const scoutLightHideDist = 22.0;
  const scoutLightShowDist = 20.0;

  const cells = batch.cells;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const dx = tx < cell.minX ? cell.minX - tx : tx > cell.maxX ? tx - cell.maxX : 0;
    const dz = tz < cell.minZ ? cell.minZ - tz : tz > cell.maxZ ? tz - cell.maxZ : 0;
    const dist = Math.hypot(dx, dz);

    let wantVisible = true;
    if (cullHeavyGlb && cell.isHeavyTree) {
      wantVisible = cell.lastVisible ? dist <= heavyHideDist : dist <= heavyShowDist;
    } else if (isScout) {
      wantVisible = cell.lastVisible ? dist <= scoutLightHideDist : dist <= scoutLightShowDist;
    }

    if (wantVisible !== cell.lastVisible) {
      cell.lastVisible = wantVisible;
      cell.group.visible = wantVisible;
    }

    const wantShadow = wantVisible && cell.isShadowEligible && dist <= shadowRadius;
    if (wantShadow !== cell.lastCastShadow) {
      cell.lastCastShadow = wantShadow;
      const meshes = cell.meshes;
      for (let m = 0; m < meshes.length; m++) {
        meshes[m].castShadow = wantShadow;
      }
    }
  }
}

/**
 * Registers flora transforms + procedural fallback meshes for asynchronous GLB InstancedMesh swap.
 * - Pass `scene` (world-space) to merge into the shared scene-wide spatial InstancedMesh batch (optimal draw calls & culling).
 * - Or pass `parent` (local-space transformed group, e.g. Parque Okayama pond or patio house group)
 *   to attach a compact local InstancedMesh directly to that parent.
 */
export function registerFloraGlbSwap({
  scene = null,
  parent = null,
  proceduralMeshes = [],
  entries = [],
  castShadow = true,
  receiveShadow = true,
  basePath = "/models/flora/",
  fitDiameterByPrefab = false,
} = {}) {
  if (!Array.isArray(entries) || entries.length === 0) return;

  for (let i = 0; i < proceduralMeshes.length; i++) {
    markFloraProceduralFallback(proceduralMeshes[i]);
  }

  if (scene && !parent) {
    const waterOrRockPrefabs = new Set(["nenufar", "roca_musgo", "sn_roca_1", "sn_roca_2"]);
    const acceptedEntries = [];
    for (let i = 0; i < entries.length; i++) {
      const raw = entries[i];
      if (!raw || !raw.prefab) continue;
      const prefab = sanitizeFloraPrefab(raw.prefab, i);
      const isWaterOrRock = waterOrRockPrefabs.has(prefab);
      let entryY = raw.y;
      if (!isWaterOrRock) {
        if (
          !isFloraSpotClearOfRoadsAndBridges(raw.x, raw.z, {
            pad: 0.42,
            allowBoulevardMedian: Boolean(raw.allowBoulevardMedian),
            allowBulevarEndIsland: Boolean(raw.allowBulevarEndIsland),
          })
        ) {
          _floraFilterStats.filteredRoadsOrBridges++;
          continue;
        }
        if (
          isInTiribiWater(raw.x, raw.z, -0.12) ||
          isInTiribiTributaryWater(raw.x, raw.z, -0.04)
        ) {
          continue;
        }
        const inTiribiCanyonSlope =
          isInTiribiWater(raw.x, raw.z, 0.36) ||
          isInTiribiTributaryWater(raw.x, raw.z, 0.28);
        if (
          !raw.preserveY &&
          !(inTiribiCanyonSlope && Number.isFinite(raw.y)) &&
          typeof _floraWorldCtx.getWalkableGroundY === "function"
        ) {
          const groundSink =
            prefab === "sn_retorcido_1" || prefab === "sn_retorcido_2" ? 0.020 : 0.015;
          const anchoredY = _floraWorldCtx.getWalkableGroundY(raw.x, raw.z) - groundSink;
          if (Math.abs((entryY ?? anchoredY) - anchoredY) > 0.002) {
            _floraFilterStats.regrounded++;
          }
          entryY = anchoredY;
        }
      }
      acceptedEntries.push(
        prefab === raw.prefab && entryY === raw.y
          ? raw
          : { ...raw, prefab, y: entryY }
      );
    }

    if (scene.userData) {
      scene.userData.floraFilterStats = { ..._floraFilterStats };
    }
    if (acceptedEntries.length === 0) return;

    // Ensure every accepted world-space GLB tree entry has a solid trunk collider (deduplicates existing entries)
    registerGlbEntriesTreeColliders(acceptedEntries, null);
    const batch = getSceneGlbFloraBatch(scene);
    for (let i = 0; i < proceduralMeshes.length; i++) {
      if (proceduralMeshes[i]) batch.proceduralMeshes.add(proceduralMeshes[i]);
    }
    for (let i = 0; i < acceptedEntries.length; i++) {
      const e = acceptedEntries[i];
      let list = batch.entriesByPrefab.get(e.prefab);
      if (!list) {
        list = [];
        batch.entriesByPrefab.set(e.prefab, list);
      }
      list.push(e);
    }

    if (batch.loaded) {
      rebuildSceneGlbFloraBatch(batch, getLoadedFloraGlbCatalog());
      return;
    }
    if (!batch.scheduled) {
      batch.scheduled = true;
      loadFloraGlbCatalog(basePath).then((catalog) => {
        batch.loaded = true;
        rebuildSceneGlbFloraBatch(batch, catalog);
      });
    }
    return;
  }

  if (parent) {
    const sanitizedLocal = entries.map((e, i) =>
      e && e.prefab ? { ...e, prefab: sanitizeFloraPrefab(e.prefab, i) } : e
    );
    // Register local-space tree colliders immediately if parent is already positioned, and again after async load
    // (when caller has attached and positioned the group in the scene).
    if (parent.parent || parent.position.lengthSq() > 1e-6) {
      registerGlbEntriesTreeColliders(sanitizedLocal, parent);
    }
    loadFloraGlbCatalog(basePath).then((catalog) => {
      registerGlbEntriesTreeColliders(sanitizedLocal, parent);
      if (!catalog || Object.keys(catalog).length === 0) return;
      const byPrefab = new Map();
      for (let i = 0; i < sanitizedLocal.length; i++) {
        const e = sanitizedLocal[i];
        if (!e || !e.prefab || !catalog[e.prefab]) continue;
        let list = byPrefab.get(e.prefab);
        if (!list) {
          list = [];
          byPrefab.set(e.prefab, list);
        }
        if (fitDiameterByPrefab && typeof e.diameter === "number") {
          const xz = Math.max(1e-3, catalog[e.prefab].normalizedXZ || 1.0);
          const s = e.diameter / xz;
          list.push({ ...e, scale: s });
        } else {
          list.push(e);
        }
      }
      let builtAny = false;
      for (const [prefabKey, list] of byPrefab.entries()) {
        const instGroup = createInstancedFloraFromGlb(catalog[prefabKey], list, {
          castShadow: castShadow && !SMALL_DECORATIVE_FLORA_PREFABS.has(prefabKey),
          receiveShadow,
        });
        if (instGroup) {
          parent.add(instGroup);
          builtAny = true;
        }
      }
      if (builtAny) {
        for (let i = 0; i < proceduralMeshes.length; i++) {
          if (proceduralMeshes[i]) proceduralMeshes[i].visible = false;
        }
      }
    });
  }
}

