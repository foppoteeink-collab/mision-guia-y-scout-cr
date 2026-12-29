import { CENTRAL_PARK_BOUNDS, MAP_WORLD_SIZE, NAV_RES } from "../config/constants.js";
import {
  BOULEVARD_END_Z,
  RUTA_207_HALF_WIDTH,
  RUTA_207_POLYLINE,
  getBoulevardCenterX,
  getRuta207SectorCenterX,
  isInTiribiWater,
  isOnBoulevard,
} from "../world/geometry.js";
import { SATELLITE_MAP_LABELS } from "./satelliteLabels.js";

export const DEFAULT_MAP_THEME = "tactical";
export const VALID_MAP_THEMES = new Set(["tactical", "classic"]);

export const BASE_MAP_PALETTES = Object.freeze({
  tactical: Object.freeze({
    bgHex: "#0a1017",
    outOfBounds: [10, 16, 23],
    lot: [17, 24, 33],
    obstacle: [24, 34, 46],
    obstacleEdge: [36, 50, 67],
    road: [52, 67, 86],
    roadEdge: [39, 51, 66],
    arterial: [77, 98, 122],
    arterialEdge: [60, 78, 99],
    park: [30, 58, 47],
    parkEdge: [40, 76, 61],
    water: [15, 59, 76],
    waterEdge: [22, 78, 99],
    arterialDash: "rgba(203, 213, 225, 0.28)",
    perimeterRing: "rgba(148, 163, 184, 0.34)",
    radarVoid: "#090f16",
    rangeRing: "rgba(148, 163, 184, 0.16)",
    vignetteEdge: "rgba(4, 9, 15, 0.56)",
  }),
  classic: Object.freeze({
    bgHex: "#0b1e14",
    outOfBounds: [8, 22, 15],
    lot: [22, 58, 40],
    obstacle: [58, 79, 72],
    obstacleEdge: [46, 66, 59],
    road: [54, 69, 82],
    roadEdge: [72, 88, 102],
    arterial: [68, 85, 102],
    arterialEdge: [84, 102, 120],
    park: [30, 116, 58],
    parkEdge: [39, 134, 70],
    water: [18, 75, 92],
    waterEdge: [28, 98, 118],
    arterialDash: "rgba(254, 240, 138, 0.24)",
    perimeterRing: "rgba(250, 204, 21, 0.36)",
    radarVoid: "#08160f",
    rangeRing: "rgba(250, 204, 21, 0.14)",
    vignetteEdge: "rgba(4, 14, 9, 0.44)",
  }),
});

export function resolveMapTheme(theme) {
  return VALID_MAP_THEMES.has(theme) ? theme : DEFAULT_MAP_THEME;
}

/**
 * Local radar visible radius in world units (expands smoothly while jogging/sprinting).
 */
export const RADAR_LOCAL_RADIUS = 8.5;
export const RADAR_SPRINT_RADIUS = 11.5;

/**
 * World-scale conversion (~700m across 42 world units -> ~16.67 m/unit).
 */
export const WORLD_UNIT_TO_METERS = 700 / MAP_WORLD_SIZE;

/**
 * Default visibility state for interactive map layers (shared between Full Map modal & local radar).
 */
export const DEFAULT_LAYER_FILTERS = Object.freeze({
  mission: true,
  landmarks: true,
  collectibles: true,
  group: true,
});

const VALID_LAYER_KEYS = new Set(Object.keys(DEFAULT_LAYER_FILTERS));

/**
 * Pure render resolution helper for uniform HD base map baking and HiDPI canvas scaling.
 * Applies full 1024×1024 baked base map and DPR capped at 2 across all devices (no coarse downgrade).
 */
export function resolveMinimapRenderConfig({ devicePixelRatio = 1 } = {}) {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return {
    baseMapSize: 1024,
    dpr: Math.min(safeDpr, 2),
  };
}

/**
 * Pure helper to toggle an interactive map layer filter immutably.
 */
export function toggleLayerFilter(filters, layerKey) {
  const base = { ...DEFAULT_LAYER_FILTERS, ...(filters || {}) };
  if (!VALID_LAYER_KEYS.has(layerKey)) return base;
  return {
    ...base,
    [layerKey]: !base[layerKey],
  };
}

/**
 * Pure horizontal distance helper in real meters between two world positions.
 */
export function computeHorizontalDistanceMeters(
  fromPos,
  toPos,
  metersPerUnit = WORLD_UNIT_TO_METERS
) {
  if (
    !fromPos ||
    !toPos ||
    !Number.isFinite(fromPos.x) ||
    !Number.isFinite(fromPos.z) ||
    !Number.isFinite(toPos.x) ||
    !Number.isFinite(toPos.z)
  ) {
    return null;
  }
  const distUnits = Math.hypot(toPos.x - fromPos.x, toPos.z - fromPos.z);
  return distUnits * metersPerUnit;
}

/**
 * Formats a distance in meters for compact HUD badges.
 * Below 4 m, returns the concise arrival state ("Aquí").
 */
export function formatDistanceBadge(meters) {
  if (!Number.isFinite(meters) || meters < 0) return "";
  if (meters < 4) return "Aquí";
  return `${Math.round(meters)} m`;
}

/**
 * Smooth exponential interpolation for dynamic sprint/jog radar zoom radius.
 */
export function stepDynamicRadarRadius({
  currentRadius = RADAR_LOCAL_RADIUS,
  isSprinting = false,
  dt = 0.016,
  baseRadius = RADAR_LOCAL_RADIUS,
  sprintRadius = RADAR_SPRINT_RADIUS,
} = {}) {
  const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(0.25, dt)) : 0.016;
  const target = isSprinting ? sprintRadius : baseRadius;
  const alpha = 1 - Math.exp(-5.5 * safeDt);
  const next = currentRadius + (target - currentRadius) * alpha;
  return Math.abs(target - next) < 0.01 ? target : next;
}

/**
 * Pure cardinal positions (N, S, E, O) along an inner circular orbit synchronized with radarYaw.
 * When radarYaw === 0 (North-up), N is top, S is bottom, E is right, O is left.
 */
export function computeCardinalBadgePositions({ cx, cy, orbit, radarYaw = 0 }) {
  const sinA = Math.sin(radarYaw);
  const cosA = Math.cos(radarYaw);
  return [
    { key: "N", x: cx + sinA * orbit, y: cy - cosA * orbit, primary: true },
    { key: "S", x: cx - sinA * orbit, y: cy + cosA * orbit, primary: false },
    { key: "E", x: cx + cosA * orbit, y: cy + sinA * orbit, primary: false },
    { key: "O", x: cx - cosA * orbit, y: cy - sinA * orbit, primary: false },
  ];
}

const FULLMAP_SHORT_NAMES = {
  "road-ruta-207-south": "Ruta 207",
  "poi-parque-villa-peperonni": "P. Villa Peperonni",
  "poi-parque-los-saucitos": "P. Los Saucitos",
  "poi-parque-del-grafitti": "P. del Grafitti",
  "poi-peri-san-antonio": "Peri",
};

const SECTOR_DISPLAY_NAMES = {
  "road-ruta-207-south": "Ruta 207",
  "road-via-207-north": "Ruta 207",
  "poi-rio-tiribi": "Orilla Río Tiribí",
  "poi-peri-san-antonio": "Peri San Antonio",
};

const FULLMAP_PRIORITY_IDS = new Set([
  "poi-parque-el-bosque",
  "poi-iglesia-el-bosque",
  "poi-parque-okayama",
  "poi-parque-del-grafitti",
  "poi-rio-tiribi",
]);

const FULLMAP_EXTRA_IDS = new Set([
  "poi-parque-del-grafitti",
  "poi-parque-villa-peperonni",
]);

/**
 * Resolves the player's current street or neighborhood sector exclusively from the
 * real zones and streets defined in SATELLITE_MAP_LABELS (and CENTRAL_PARK_BOUNDS).
 */
export function resolvePlayerSectorLabel(playerPos, sourceLabels = SATELLITE_MAP_LABELS) {
  if (!playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.z)) {
    return "El Bosque";
  }

  const px = playerPos.x;
  const pz = playerPos.z;

  // Direct containment check for central Parque El Bosque
  if (
    px >= CENTRAL_PARK_BOUNDS.minX &&
    px <= CENTRAL_PARK_BOUNDS.maxX &&
    pz >= CENTRAL_PARK_BOUNDS.minZ &&
    pz <= CENTRAL_PARK_BOUNDS.maxZ
  ) {
    return "Parque El Bosque";
  }

  let bestLabel = null;
  let bestScore = Infinity;

  for (let i = 0; i < sourceLabels.length; i++) {
    const item = sourceLabels[i];
    if (!item || !Number.isFinite(item.x) || !Number.isFinite(item.z)) continue;
    if (item.kind === "park-detail") continue;

    const dist = Math.hypot(px - item.x, pz - item.z);
    let maxRadius = 2.8;
    let weight = 1.0;

    if (item.kind === "water") {
      maxRadius = 3.2;
      weight = 0.85;
    } else if (item.kind === "park" || item.kind === "landmark" || item.kind === "market") {
      maxRadius = 2.9;
      weight = 0.88;
    } else if (item.kind === "boulevard" || item.kind === "road") {
      maxRadius = 3.1;
      weight = item.tier === 1 ? 0.94 : 1.02;
    } else if (item.kind === "neighborhood") {
      maxRadius = 3.4;
      weight = 1.15;
    }

    if (dist > maxRadius) continue;

    const score = dist * weight;
    if (score < bestScore) {
      bestScore = score;
      bestLabel = SECTOR_DISPLAY_NAMES[item.id] || item.text;
    }
  }

  return bestLabel || "El Bosque";
}

/**
 * Builds curated cartographic labels for the Full Map modal strictly from existing
 * SATELLITE_MAP_LABELS (main parks/landmarks + primary streets/arteries).
 */
export function buildFullMapCartographyLabels(sourceLabels = SATELLITE_MAP_LABELS) {
  const result = [];
  for (let i = 0; i < sourceLabels.length; i++) {
    const item = sourceLabels[i];
    if (!item) continue;
    const isIncluded = item.tier === 1 || FULLMAP_EXTRA_IDS.has(item.id);
    if (!isIncluded) continue;

    const isRoad = item.kind === "road" || item.kind === "boulevard";
    let priority = 2;
    if (FULLMAP_PRIORITY_IDS.has(item.id)) {
      priority = 0;
    } else if (!isRoad) {
      priority = 1;
    }

    result.push({
      id: item.id,
      text: FULLMAP_SHORT_NAMES[item.id] || item.text,
      kind: item.kind,
      x: item.x,
      z: item.z,
      priority,
    });
  }
  return result;
}

/**
 * Lightweight 2D collision filter for Full Map modal cartographic labels so no two
 * labels overlap each other or the static N/S/E/O border badges.
 */
export function selectNonOverlappingFullMapLabels(
  items,
  { bounds, size = 380, edgeMargin = 24, padX = 5, padY = 4 } = {}
) {
  if (!Array.isArray(items) || !bounds) return [];
  const sorted = items.slice().sort((a, b) => (a.priority ?? 2) - (b.priority ?? 2));

  // Reserve small boxes for static N/S/E/O badges on the full map border
  const placed = [
    { x: size * 0.5, y: 15, halfW: 14, halfH: 13 },
    { x: size * 0.5, y: size - 15, halfW: 12, halfH: 12 },
    { x: size - 15, y: size * 0.5, halfW: 12, halfH: 12 },
    { x: 15, y: size * 0.5, halfW: 12, halfH: 12 },
  ];

  const selected = [];
  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    const pt = worldToMinimapPixel(item.x, item.z, {
      mapCenter: bounds.mapCenter,
      mapRadius: bounds.mapRadius,
      size,
    });

    const isRoad = item.kind === "road" || item.kind === "boulevard";
    const charW = isRoad ? 4.9 : 5.4;
    const halfW = Math.max(16, (item.text ? item.text.length : 4) * charW * 0.5 + 3);
    const halfH = isRoad ? 6.5 : 7.5;

    if (
      pt.x - halfW < edgeMargin * 0.5 ||
      pt.x + halfW > size - edgeMargin * 0.5 ||
      pt.y - halfH < edgeMargin * 0.5 ||
      pt.y + halfH > size - edgeMargin * 0.5
    ) {
      continue;
    }

    let collides = false;
    for (let j = 0; j < placed.length; j++) {
      const b = placed[j];
      if (
        Math.abs(pt.x - b.x) < halfW + b.halfW + padX &&
        Math.abs(pt.y - b.y) < halfH + b.halfH + padY
      ) {
        collides = true;
        break;
      }
    }
    if (collides) continue;

    placed.push({ x: pt.x, y: pt.y, halfW, halfH });
    selected.push({ ...item, px: pt.x, py: pt.y });
  }

  return selected;
}

/**
 * Pure coordinate transforms between world (wx, wz) and global minimap canvas pixels (px, py).
 * North = -Z (top of minimap), East = +X (right of minimap).
 */
export function worldToMinimapPixel(wx, wz, { mapCenter, mapRadius, size }) {
  const span = Math.max(1, (mapRadius || 21) * 1.95);
  const cx = mapCenter ? mapCenter.x : 0;
  const cz = mapCenter ? mapCenter.z : 0;
  const u = (wx - cx) / span + 0.5;
  const v = (wz - cz) / span + 0.5;
  return {
    x: u * size,
    y: v * size,
  };
}

export function minimapPixelToWorld(px, py, { mapCenter, mapRadius, size }) {
  const span = Math.max(1, (mapRadius || 21) * 1.95);
  const cx = mapCenter ? mapCenter.x : 0;
  const cz = mapCenter ? mapCenter.z : 0;
  const u = px / Math.max(1, size) - 0.5;
  const v = py / Math.max(1, size) - 0.5;
  return {
    x: cx + u * span,
    z: cz + v * span,
  };
}

/**
 * Pure helper converting a radar canvas pointer drag delta (dxPx, dyPx) into world-space
 * free-camera pan delta (dx, dz), aligned with radarYaw for natural grab-and-drag panning.
 */
export function radarDragDeltaToWorldDelta(
  dxPx,
  dyPx,
  { radarYaw = 0, radarRadius = RADAR_LOCAL_RADIUS, size = 152 } = {}
) {
  const scale = (Math.max(1, size) * 0.5) / Math.max(1, radarRadius);
  const drx = -dxPx / scale;
  const dry = -dyPx / scale;
  const cosA = Math.cos(radarYaw);
  const sinA = Math.sin(radarYaw);
  return {
    dx: drx * cosA + dry * sinA,
    dz: -drx * sinA + dry * cosA,
  };
}

/**
 * Pure coordinate transform from world (wx, wz) to player-centered, camera-aligned
 * local radar canvas pixels with optional circular magnetic edge clamping.
 *
 * Camera convention (matching inputController.js):
 *   camFwd   = (-sin(cameraYaw), -cos(cameraYaw)) -> Radar UP (-Y)
 *   camRight = ( cos(cameraYaw), -sin(cameraYaw)) -> Radar RIGHT (+X)
 */
export function worldToRadarPixel(
  wx,
  wz,
  { playerPos, cameraYaw = 0, radarRadius = RADAR_LOCAL_RADIUS, size = 152, clampRadius = null }
) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const px = playerPos ? playerPos.x : 0;
  const pz = playerPos ? playerPos.z : 0;

  const dx = wx - px;
  const dz = wz - pz;

  const cosA = Math.cos(cameraYaw);
  const sinA = Math.sin(cameraYaw);
  const rx = dx * cosA - dz * sinA;
  const ry = dx * sinA + dz * cosA;

  const scale = (size * 0.5) / Math.max(1, radarRadius);
  const ox = rx * scale;
  const oy = ry * scale;
  const dist = Math.hypot(ox, oy);
  const angle = Math.atan2(oy, ox);
  const maxR = clampRadius != null ? clampRadius : size * 0.5 - 7;

  if (clampRadius !== Infinity && dist > maxR && dist > 1e-6) {
    const factor = maxR / dist;
    return {
      x: cx + ox * factor,
      y: cy + oy * factor,
      clamped: true,
      angle,
      dist,
    };
  }

  return {
    x: cx + ox,
    y: cy + oy,
    clamped: false,
    angle,
    dist,
  };
}

function simplifyPolyline2D(points, epsilon = 0.24) {
  if (!Array.isArray(points) || points.length <= 2) return points || [];
  let maxDist = 0;
  let splitIdx = 0;
  const first = points[0];
  const last = points[points.length - 1];
  const dx = last.x - first.x;
  const dz = last.z - first.z;
  const segLen = Math.hypot(dx, dz);

  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const dist =
      segLen < 1e-6
        ? Math.hypot(p.x - first.x, p.z - first.z)
        : Math.abs((p.x - first.x) * dz - (p.z - first.z) * dx) / segLen;
    if (dist > maxDist) {
      maxDist = dist;
      splitIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyPolyline2D(points.slice(0, splitIdx + 1), epsilon);
    const right = simplifyPolyline2D(points.slice(splitIdx), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

/**
 * Lightweight 64×64 road-preferring A* street router over navData.roadGrid & obstacleGrid.
 * Prefers real streets (cost 1.0) while smoothly connecting off-street start/goal segments
 * (parks, yards, plazas) at cost 3.6 so missions inside parks always link cleanly to the road.
 */
export function computeStreetGpsRoute({ startPos, targetPos, navData, bounds }) {
  if (
    !startPos ||
    !targetPos ||
    !Number.isFinite(startPos.x) ||
    !Number.isFinite(startPos.z) ||
    !Number.isFinite(targetPos.x) ||
    !Number.isFinite(targetPos.z)
  ) {
    return [];
  }

  const direct = [
    { x: startPos.x, z: startPos.z },
    { x: targetPos.x, z: targetPos.z },
  ];

  const straightDist = Math.hypot(targetPos.x - startPos.x, targetPos.z - startPos.z);
  if (straightDist < 1.1) return direct;

  if (!navData || !navData.roadGrid || !bounds || !bounds.mapSize) return direct;
  const mapCenter = bounds.mapCenter || { x: 0, z: 0 };
  const mapSize = bounds.mapSize;
  if (!(mapSize.x > 0) || !(mapSize.z > 0)) return direct;

  const navRes = navData.navRes || NAV_RES;
  const roadGrid = navData.roadGrid;
  const obstacleGrid = navData.obstacleGrid;
  const RES = 64;
  const block = Math.max(1, Math.floor(navRes / RES));

  const minX = mapCenter.x - mapSize.x * 0.5;
  const minZ = mapCenter.z - mapSize.z * 0.5;

  const toCell = (wx, wz) => ({
    gx: Math.max(0, Math.min(RES - 1, Math.floor(((wx - minX) / mapSize.x) * (RES - 1)))),
    gz: Math.max(0, Math.min(RES - 1, Math.floor(((wz - minZ) / mapSize.z) * (RES - 1)))),
  });
  const toWorld = (gx, gz) => ({
    x: minX + ((gx + 0.5) / RES) * mapSize.x,
    z: minZ + ((gz + 0.5) / RES) * mapSize.z,
  });

  const s = toCell(startPos.x, startPos.z);
  const g = toCell(targetPos.x, targetPos.z);
  const startIdx = s.gz * RES + s.gx;
  const goalIdx = g.gz * RES + g.gx;
  if (startIdx === goalIdx) return direct;

  // Pre-classify each 64×64 cell: 1 = road, 2 = walkable off-road, 3 = obstacle
  const cellCost = new Float32Array(RES * RES);
  for (let gz = 0; gz < RES; gz++) {
    const oz0 = Math.min(navRes - 1, gz * block);
    const oz1 = Math.min(navRes - 1, oz0 + block - 1);
    for (let gx = 0; gx < RES; gx++) {
      const ox0 = Math.min(navRes - 1, gx * block);
      const ox1 = Math.min(navRes - 1, ox0 + block - 1);
      let hasRoad = false;
      let hasFree = false;
      for (let oz = oz0; oz <= oz1 && !hasRoad; oz++) {
        const row = oz * navRes;
        for (let ox = ox0; ox <= ox1; ox++) {
          const idx = row + ox;
          if (roadGrid[idx] === 1) {
            hasRoad = true;
            break;
          }
          if (!obstacleGrid || obstacleGrid[idx] === 0) {
            hasFree = true;
          }
        }
      }
      cellCost[gz * RES + gx] = hasRoad ? 1.0 : hasFree ? 3.6 : 16.0;
    }
  }

  const gScore = new Float32Array(RES * RES).fill(1e9);
  const cameFrom = new Int32Array(RES * RES).fill(-1);
  const closed = new Uint8Array(RES * RES);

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
        const l = i * 2 + 1;
        const r = l + 1;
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

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.4142],
    [-1, 1, 1.4142],
    [1, -1, 1.4142],
    [-1, -1, 1.4142],
  ];

  gScore[startIdx] = 0;
  pushHeap(startIdx, heuristic(s.gx, s.gz));

  let found = false;
  let expansions = 0;

  while (heapIdx.length > 0 && expansions < 3200) {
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
    const curG = gScore[cur];

    for (let d = 0; d < dirs.length; d++) {
      const nx = cx + dirs[d][0];
      const nz = cz + dirs[d][1];
      if (nx < 0 || nx >= RES || nz < 0 || nz >= RES) continue;
      const nIdx = nz * RES + nx;
      if (closed[nIdx]) continue;
      const stepCost = dirs[d][2] * cellCost[nIdx];
      const tentative = curG + stepCost;
      if (tentative < gScore[nIdx]) {
        gScore[nIdx] = tentative;
        cameFrom[nIdx] = cur;
        pushHeap(nIdx, tentative + heuristic(nx, nz));
      }
    }
  }

  if (!found) return direct;

  const rawPts = [];
  let trace = goalIdx;
  while (trace !== -1 && trace !== startIdx) {
    const tx = trace % RES;
    const tz = (trace - tx) / RES;
    rawPts.push(toWorld(tx, tz));
    trace = cameFrom[trace];
  }
  rawPts.reverse();

  const fullPts = [{ x: startPos.x, z: startPos.z }, ...rawPts, { x: targetPos.x, z: targetPos.z }];
  return simplifyPolyline2D(fullPts, 0.26);
}

function clipPolylineToCircle(points, cx, cy, maxR) {
  if (!Array.isArray(points) || points.length < 2) return points || [];
  const out = [points[0]];
  const maxR2 = maxR * maxR;

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const bx = b.x - cx;
    const by = b.y - cy;
    if (bx * bx + by * by <= maxR2) {
      out.push(b);
      continue;
    }
    // Segment exits circle: solve |a + t*(b - a) - c|^2 = maxR^2
    const ax = a.x - cx;
    const ay = a.y - cy;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const A = dx * dx + dy * dy;
    if (A > 1e-6) {
      const B = 2 * (ax * dx + ay * dy);
      const C = ax * ax + ay * ay - maxR2;
      const disc = B * B - 4 * A * C;
      if (disc >= 0) {
        const t = Math.max(0, Math.min(1, (-B + Math.sqrt(disc)) / (2 * A)));
        out.push({ x: a.x + dx * t, y: a.y + dy * t });
      }
    }
    break;
  }

  return out;
}

// ============================================================================
// HD Vector Blip & GPS Route Renderers (Shared by Radar & Full Map Modal)
// ============================================================================

function drawGpsPolyline(
  targetCtx,
  points,
  { casingColor, coreColor, flowColor, width, elapsed, flowSpeed = 28, showChevrons = false }
) {
  if (!points || points.length < 2) return;

  let totalLen = 0;
  for (let i = 1; i < points.length; i++) {
    totalLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  if (totalLen < 7) return;

  const tracePath = () => {
    targetCtx.beginPath();
    targetCtx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      targetCtx.lineTo(points[i].x, points[i].y);
    }
  };

  targetCtx.save();
  targetCtx.lineCap = "round";
  targetCtx.lineJoin = "round";

  // Outer high-contrast dark casing
  targetCtx.strokeStyle = casingColor;
  targetCtx.lineWidth = width * 2.05;
  tracePath();
  targetCtx.stroke();

  // Vibrant GPS core with soft warm bloom
  targetCtx.save();
  targetCtx.shadowColor = coreColor;
  targetCtx.shadowBlur = Math.max(4, width * 2.2);
  targetCtx.strokeStyle = coreColor;
  targetCtx.lineWidth = width;
  tracePath();
  targetCtx.stroke();
  targetCtx.restore();

  // Animated directional flow pulses moving toward target
  targetCtx.strokeStyle = flowColor;
  targetCtx.lineWidth = Math.max(1, width * 0.48);
  targetCtx.setLineDash([width * 2.1, width * 3.2]);
  targetCtx.lineDashOffset = -(elapsed * flowSpeed);
  tracePath();
  targetCtx.stroke();

  // Animated directional chevrons gliding along the route toward the mission
  if (showChevrons && totalLen >= 16) {
    targetCtx.setLineDash([]);
    const spacing = Math.max(16, width * 7.2);
    const offset = (elapsed * flowSpeed * 0.72) % spacing;
    const chevSize = Math.max(2.6, width * 1.15);
    targetCtx.strokeStyle = flowColor;
    targetCtx.lineWidth = Math.max(1.1, width * 0.44);

    let accum = 0;
    let nextMark = offset;
    for (let i = 1; i < points.length; i++) {
      const p0 = points[i - 1];
      const p1 = points[i];
      const segDx = p1.x - p0.x;
      const segDy = p1.y - p0.y;
      const segLen = Math.hypot(segDx, segDy);
      if (segLen < 1e-4) continue;
      const ang = Math.atan2(segDy, segDx);

      while (nextMark <= accum + segLen) {
        const localD = nextMark - accum;
        if (nextMark > 6 && nextMark < totalLen - 6) {
          const t = localD / segLen;
          const mx = p0.x + segDx * t;
          const my = p0.y + segDy * t;
          targetCtx.save();
          targetCtx.translate(mx, my);
          targetCtx.rotate(ang);
          targetCtx.beginPath();
          targetCtx.moveTo(-chevSize * 0.7, -chevSize * 0.72);
          targetCtx.lineTo(chevSize * 0.45, 0);
          targetCtx.lineTo(-chevSize * 0.7, chevSize * 0.72);
          targetCtx.stroke();
          targetCtx.restore();
        }
        nextMark += spacing;
      }
      accum += segLen;
    }
  }

  targetCtx.restore();
}

function drawTreasureBlip(targetCtx, pt, { scale, elapsed, seed = 0 }) {
  const r = (pt.clamped ? 3.5 : 4.4) * scale;
  const sparkle = 0.5 + 0.5 * Math.sin(elapsed * 4.4 + seed);

  targetCtx.save();
  targetCtx.translate(pt.x, pt.y);
  targetCtx.globalAlpha = pt.clamped ? 0.9 : 1;

  // Soft golden ambient glow
  const glow = targetCtx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.9);
  glow.addColorStop(0, `rgba(250, 204, 21, ${(0.28 + sparkle * 0.24).toFixed(2)})`);
  glow.addColorStop(1, "rgba(250, 204, 21, 0)");
  targetCtx.fillStyle = glow;
  targetCtx.beginPath();
  targetCtx.arc(0, 0, r * 1.9, 0, Math.PI * 2);
  targetCtx.fill();

  // Subtle drop shadow
  targetCtx.shadowColor = "rgba(0, 0, 0, 0.55)";
  targetCtx.shadowBlur = 3.5;
  targetCtx.shadowOffsetY = 1;

  // Faceted golden diamond body
  const bodyGrad = targetCtx.createLinearGradient(-r, -r, r, r);
  bodyGrad.addColorStop(0, "#fef9c3");
  bodyGrad.addColorStop(0.45, "#facc15");
  bodyGrad.addColorStop(1, "#b45309");

  targetCtx.beginPath();
  targetCtx.moveTo(0, -r * 1.12);
  targetCtx.lineTo(r * 0.96, -r * 0.08);
  targetCtx.lineTo(0, r * 1.12);
  targetCtx.lineTo(-r * 0.96, -r * 0.08);
  targetCtx.closePath();
  targetCtx.fillStyle = bodyGrad;
  targetCtx.fill();

  targetCtx.shadowColor = "transparent";
  targetCtx.strokeStyle = "#1c1917";
  targetCtx.lineWidth = 1.15;
  targetCtx.stroke();

  // Upper facet specular highlight
  targetCtx.beginPath();
  targetCtx.moveTo(0, -r * 0.84);
  targetCtx.lineTo(r * 0.52, -r * 0.14);
  targetCtx.lineTo(0, -r * 0.18);
  targetCtx.lineTo(-r * 0.52, -r * 0.14);
  targetCtx.closePath();
  targetCtx.fillStyle = "rgba(255, 255, 255, 0.62)";
  targetCtx.fill();

  // Gentle animated 4-point sparkle glint
  if (!pt.clamped && sparkle > 0.35) {
    const sp = r * (0.45 + sparkle * 0.45);
    targetCtx.save();
    targetCtx.translate(r * 0.55, -r * 0.6);
    targetCtx.fillStyle = `rgba(255, 251, 235, ${(0.45 + sparkle * 0.55).toFixed(2)})`;
    targetCtx.beginPath();
    targetCtx.moveTo(0, -sp);
    targetCtx.quadraticCurveTo(0, 0, sp, 0);
    targetCtx.quadraticCurveTo(0, 0, 0, sp);
    targetCtx.quadraticCurveTo(0, 0, -sp, 0);
    targetCtx.quadraticCurveTo(0, 0, 0, -sp);
    targetCtx.fill();
    targetCtx.restore();
  }

  targetCtx.restore();
}

function drawLandmarkBlip(targetCtx, pt, { scale, done = false }) {
  const r = (pt.clamped ? 3.8 : 4.8) * scale;

  targetCtx.save();
  targetCtx.translate(pt.x, pt.y);
  targetCtx.globalAlpha = pt.clamped ? (done ? 0.78 : 0.95) : 1;

  // Subtle drop shadow
  targetCtx.shadowColor = "rgba(0, 0, 0, 0.58)";
  targetCtx.shadowBlur = 4;
  targetCtx.shadowOffsetY = 1.2;

  // Clean two-tone map pin silhouette
  const pinGrad = targetCtx.createLinearGradient(0, -r * 1.45, 0, r * 0.9);
  if (done) {
    pinGrad.addColorStop(0, "#fef08a");
    pinGrad.addColorStop(0.55, "#eab308");
    pinGrad.addColorStop(1, "#a16207");
  } else {
    pinGrad.addColorStop(0, "#6ee7b7");
    pinGrad.addColorStop(0.55, "#10b981");
    pinGrad.addColorStop(1, "#047857");
  }

  targetCtx.beginPath();
  targetCtx.arc(0, -r * 0.42, r * 0.88, Math.PI * 0.82, Math.PI * 2.18, false);
  targetCtx.quadraticCurveTo(r * 0.45, r * 0.45, 0, r * 1.15);
  targetCtx.quadraticCurveTo(-r * 0.45, r * 0.45, -r * 0.74, r * 0.05);
  targetCtx.closePath();
  targetCtx.fillStyle = pinGrad;
  targetCtx.fill();

  targetCtx.shadowColor = "transparent";
  targetCtx.strokeStyle = "#052e16";
  targetCtx.lineWidth = 1.2;
  targetCtx.stroke();

  // Inner contrasting emblem dot
  targetCtx.fillStyle = done ? "#422006" : "#ecfdf5";
  targetCtx.beginPath();
  targetCtx.arc(0, -r * 0.42, r * 0.34, 0, Math.PI * 2);
  targetCtx.fill();

  // Specular highlight arc on top-left
  targetCtx.strokeStyle = "rgba(255, 255, 255, 0.58)";
  targetCtx.lineWidth = Math.max(0.85, r * 0.16);
  targetCtx.lineCap = "round";
  targetCtx.beginPath();
  targetCtx.arc(0, -r * 0.42, r * 0.62, Math.PI * 1.08, Math.PI * 1.52);
  targetCtx.stroke();

  targetCtx.restore();
}

function drawTeammateBlip(targetCtx, pt, { scale, headingRad = null }) {
  const r = (pt.clamped ? 3.2 : 4.0) * scale;

  targetCtx.save();
  targetCtx.translate(pt.x, pt.y);

  // Luminous outer cyan ring
  targetCtx.strokeStyle = "rgba(125, 211, 252, 0.58)";
  targetCtx.lineWidth = 1.5;
  targetCtx.beginPath();
  targetCtx.arc(0, 0, r * 1.38, 0, Math.PI * 2);
  targetCtx.stroke();

  // Directional heading wedge when teammate yaw is available and on-map
  if (!pt.clamped && Number.isFinite(headingRad)) {
    targetCtx.save();
    targetCtx.rotate(headingRad);
    targetCtx.fillStyle = "#e0f2fe";
    targetCtx.strokeStyle = "#082f49";
    targetCtx.lineWidth = 0.95;
    targetCtx.beginPath();
    targetCtx.moveTo(0, r * 1.85);
    targetCtx.lineTo(-r * 0.62, r * 0.92);
    targetCtx.lineTo(r * 0.62, r * 0.92);
    targetCtx.closePath();
    targetCtx.fill();
    targetCtx.stroke();
    targetCtx.restore();
  }

  // Solid sphere body with depth shadow & gradient
  targetCtx.shadowColor = "rgba(0, 0, 0, 0.5)";
  targetCtx.shadowBlur = 3.5;
  targetCtx.shadowOffsetY = 1;

  const grad = targetCtx.createRadialGradient(-r * 0.3, -r * 0.32, r * 0.12, 0, 0, r);
  grad.addColorStop(0, "#bae6fd");
  grad.addColorStop(0.5, "#38bdf8");
  grad.addColorStop(1, "#0369a1");

  targetCtx.fillStyle = grad;
  targetCtx.beginPath();
  targetCtx.arc(0, 0, r, 0, Math.PI * 2);
  targetCtx.fill();

  targetCtx.shadowColor = "transparent";
  targetCtx.strokeStyle = "#082f49";
  targetCtx.lineWidth = 1.25;
  targetCtx.stroke();

  // Specular highlight dot
  targetCtx.fillStyle = "rgba(255, 255, 255, 0.76)";
  targetCtx.beginPath();
  targetCtx.arc(-r * 0.28, -r * 0.3, r * 0.24, 0, Math.PI * 2);
  targetCtx.fill();

  targetCtx.restore();
}

function drawWalkTargetBlip(targetCtx, pt, { scale, elapsed }) {
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 6.0);
  const r = (pt.clamped ? 3.8 : 4.8) * scale;

  targetCtx.save();
  targetCtx.translate(pt.x, pt.y);

  // Soft pulsing emerald outer ring
  targetCtx.strokeStyle = `rgba(74, 222, 128, ${(0.36 + pulse * 0.48).toFixed(2)})`;
  targetCtx.lineWidth = 1.6;
  targetCtx.beginPath();
  targetCtx.arc(0, 0, r + 1.5 + pulse * 2.2, 0, Math.PI * 2);
  targetCtx.stroke();

  // Dark rim + emerald ring + crisp center
  targetCtx.fillStyle = "rgba(22, 163, 74, 0.34)";
  targetCtx.strokeStyle = "#052e16";
  targetCtx.lineWidth = 2.6;
  targetCtx.beginPath();
  targetCtx.arc(0, 0, r, 0, Math.PI * 2);
  targetCtx.fill();
  targetCtx.stroke();

  targetCtx.strokeStyle = "#4ade80";
  targetCtx.lineWidth = 1.45;
  targetCtx.stroke();

  targetCtx.fillStyle = "#dcfce7";
  targetCtx.beginPath();
  targetCtx.arc(0, 0, Math.max(1.5, r * 0.34), 0, Math.PI * 2);
  targetCtx.fill();

  targetCtx.restore();
}

function drawMissionBlip(targetCtx, pt, { scale, elapsed }) {
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.2);
  const pulse2 = 0.5 + 0.5 * Math.sin(elapsed * 5.2 - 1.4);

  targetCtx.save();
  targetCtx.translate(pt.x, pt.y);

  // Dual animated pulsing halos
  const baseHaloR = (pt.clamped ? 6.0 : 6.8 * scale) + pulse * 2.8;
  targetCtx.strokeStyle = `rgba(251, 146, 60, ${(0.42 + pulse * 0.48).toFixed(2)})`;
  targetCtx.lineWidth = 1.85;
  targetCtx.beginPath();
  targetCtx.arc(0, 0, baseHaloR, 0, Math.PI * 2);
  targetCtx.stroke();

  targetCtx.strokeStyle = `rgba(253, 224, 71, ${(0.18 + pulse2 * 0.34).toFixed(2)})`;
  targetCtx.lineWidth = 1.1;
  targetCtx.beginPath();
  targetCtx.arc(0, 0, baseHaloR + 2.4 + pulse2 * 1.8, 0, Math.PI * 2);
  targetCtx.stroke();

  targetCtx.shadowColor = "rgba(0, 0, 0, 0.62)";
  targetCtx.shadowBlur = 4.5;
  targetCtx.shadowOffsetY = 1.2;

  if (pt.clamped) {
    // Sleek directional magnetic rim pointer with glowing core
    targetCtx.rotate(pt.angle);
    const arrowGrad = targetCtx.createLinearGradient(-4, 0, 6.5, 0);
    arrowGrad.addColorStop(0, "#ea580c");
    arrowGrad.addColorStop(0.6, "#f97316");
    arrowGrad.addColorStop(1, "#fef08a");

    targetCtx.beginPath();
    targetCtx.moveTo(6.6, 0);
    targetCtx.lineTo(-3.8, -4.6);
    targetCtx.lineTo(-1.8, 0);
    targetCtx.lineTo(-3.8, 4.6);
    targetCtx.closePath();
    targetCtx.fillStyle = arrowGrad;
    targetCtx.fill();

    targetCtx.shadowColor = "transparent";
    targetCtx.strokeStyle = "#1c1917";
    targetCtx.lineWidth = 1.3;
    targetCtx.stroke();

    // Inner bright specular ridge
    targetCtx.fillStyle = "#fef9c3";
    targetCtx.beginPath();
    targetCtx.arc(1.1, 0, 1.45, 0, Math.PI * 2);
    targetCtx.fill();
  } else {
    // Vibrant 5-point mission star with orange-gold gradient & specular highlight
    const outerR = 6.2 * scale;
    const innerR = 2.75 * scale;
    const spikes = 5;

    const starGrad = targetCtx.createRadialGradient(
      -outerR * 0.2,
      -outerR * 0.25,
      outerR * 0.1,
      0,
      0,
      outerR
    );
    starGrad.addColorStop(0, "#fef9c3");
    starGrad.addColorStop(0.45, "#fb923c");
    starGrad.addColorStop(1, "#c2410c");

    targetCtx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const rad = i % 2 === 0 ? outerR : innerR;
      const ang = -Math.PI / 2 + (i * Math.PI) / spikes;
      const sx = Math.cos(ang) * rad;
      const sy = Math.sin(ang) * rad;
      if (i === 0) targetCtx.moveTo(sx, sy);
      else targetCtx.lineTo(sx, sy);
    }
    targetCtx.closePath();
    targetCtx.fillStyle = starGrad;
    targetCtx.fill();

    targetCtx.shadowColor = "transparent";
    targetCtx.strokeStyle = "#1c1917";
    targetCtx.lineWidth = 1.35;
    targetCtx.stroke();

    // Specular star core highlight
    targetCtx.fillStyle = "rgba(255, 255, 255, 0.85)";
    targetCtx.beginPath();
    targetCtx.arc(-outerR * 0.12, -outerR * 0.14, outerR * 0.22, 0, Math.PI * 2);
    targetCtx.fill();
  }

  targetCtx.restore();
}

function drawPlayerBlip(targetCtx, pt, { rotation, scale, theme = DEFAULT_MAP_THEME }) {
  targetCtx.save();
  targetCtx.translate(pt.x, pt.y);
  targetCtx.rotate(rotation);
  targetCtx.scale(scale, scale);

  const isTactical = theme !== "classic";

  targetCtx.shadowColor = isTactical ? "rgba(56, 189, 248, 0.52)" : "rgba(0, 0, 0, 0.65)";
  targetCtx.shadowBlur = isTactical ? 6 : 4.5;
  targetCtx.shadowOffsetY = 1.0;

  const grad = targetCtx.createLinearGradient(0, -5, 0, 7);
  if (isTactical) {
    grad.addColorStop(0, "#0284c7");
    grad.addColorStop(0.55, "#38bdf8");
    grad.addColorStop(1, "#e0f2fe");
  } else {
    grad.addColorStop(0, "#ca8a04");
    grad.addColorStop(0.5, "#facc15");
    grad.addColorStop(1, "#fef9c3");
  }

  targetCtx.fillStyle = grad;
  targetCtx.strokeStyle = isTactical ? "#082f49" : "#1c1917";
  targetCtx.lineWidth = 1.25;
  targetCtx.beginPath();
  targetCtx.moveTo(0, 6.8);
  targetCtx.lineTo(-4.7, -4.6);
  targetCtx.lineTo(0, -2.0);
  targetCtx.lineTo(4.7, -4.6);
  targetCtx.closePath();
  targetCtx.fill();

  targetCtx.shadowColor = "transparent";
  targetCtx.stroke();

  // Crisp specular ridge along center spine
  targetCtx.strokeStyle = "rgba(255, 255, 255, 0.78)";
  targetCtx.lineWidth = 0.9;
  targetCtx.lineCap = "round";
  targetCtx.beginPath();
  targetCtx.moveTo(0, 4.4);
  targetCtx.lineTo(0, -0.6);
  targetCtx.stroke();

  targetCtx.restore();
}

function drawCameraFocusReticle(targetCtx, pt, { elapsed }) {
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.5);
  const r = 8.5 + pulse * 1.4;
  targetCtx.save();
  targetCtx.translate(pt.x, pt.y);

  // Subtle cyan camera viewfinder frame
  targetCtx.strokeStyle = "rgba(56, 189, 248, 0.92)";
  targetCtx.lineWidth = 1.6;
  targetCtx.shadowColor = "rgba(56, 189, 248, 0.65)";
  targetCtx.shadowBlur = 6;
  targetCtx.beginPath();
  targetCtx.arc(0, 0, r, 0, Math.PI * 2);
  targetCtx.stroke();

  targetCtx.shadowColor = "transparent";
  targetCtx.strokeStyle = "#e0f2fe";
  targetCtx.lineWidth = 1.1;
  const arm = 4.2;
  targetCtx.beginPath();
  targetCtx.moveTo(-r - arm, 0);
  targetCtx.lineTo(-r + 2.5, 0);
  targetCtx.moveTo(r - 2.5, 0);
  targetCtx.lineTo(r + arm, 0);
  targetCtx.moveTo(0, -r - arm);
  targetCtx.lineTo(0, -r + 2.5);
  targetCtx.moveTo(0, r - 2.5);
  targetCtx.lineTo(0, r + arm);
  targetCtx.stroke();

  targetCtx.restore();
}

/**
 * Interactive GTA-style local radar + full-map modal over Barrio El Bosque's real road & park grids.
 * Tapping the circular radar opens the full Barrio El Bosque map modal where clicking navigates the Scout.
 */
export function createTactileMinimapController({
  widgetEl,
  canvasEl,
  toggleBtnEl,
  distanceBadgeEl,
  sectorNameEl,
  fullMapModalEl,
  fullMapCanvasEl,
  fullMapCloseBtnEl,
  fullMapDistanceBadgeEl,
  getMapBounds,
  getNavData,
  getPlayerPos,
  getPlayerYaw,
  getCameraYaw,
  getWalkTarget,
  getWalkPath,
  getIsSprinting,
  getRemotePlayers,
  getExplorationPoints,
  getActivePings,
  getActiveMission,
  onTapWorld,
  onPanCameraToWorld,
  onPanCameraByDelta,
  getCameraFocusPos,
  isCameraFollowingPlayer,
  onReturnToPlayer,
  radarRadius = RADAR_LOCAL_RADIUS,
  rotateWithCamera = true,
}) {
  if (!canvasEl) {
    return {
      bakeBaseMap() {},
      update() {},
      setVisible() {},
      openFullMap() {},
      closeFullMap() {},
      isFullMapOpen() {
        return false;
      },
      setRotateWithCamera() {},
      getLayerFilters() {
        return { ...DEFAULT_LAYER_FILTERS };
      },
      setLayerFilter() {},
      getMapTheme() {
        return DEFAULT_MAP_THEME;
      },
      setMapTheme() {},
    };
  }

  const SIZE = 152;
  const FULL_MAP_SIZE = 380;
  const { baseMapSize: BASE_MAP_SIZE, dpr } = resolveMinimapRenderConfig({
    devicePixelRatio: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
  });

  canvasEl.width = Math.round(SIZE * dpr);
  canvasEl.height = Math.round(SIZE * dpr);
  canvasEl.style.width = `${SIZE}px`;
  canvasEl.style.height = `${SIZE}px`;
  const ctx = canvasEl.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
  }

  let fullCtx = null;
  if (fullMapCanvasEl) {
    fullMapCanvasEl.width = Math.round(FULL_MAP_SIZE * dpr);
    fullMapCanvasEl.height = Math.round(FULL_MAP_SIZE * dpr);
    fullCtx = fullMapCanvasEl.getContext("2d");
    if (fullCtx) {
      fullCtx.imageSmoothingEnabled = true;
      fullCtx.imageSmoothingQuality = "high";
    }
  }

  // Fallback DOM lookup if caller did not pass the optional badge/sector refs directly
  const resolvedDistanceBadgeEl =
    distanceBadgeEl || (widgetEl ? widgetEl.querySelector("#minimap-distance-badge") : null);
  const resolvedSectorNameEl =
    sectorNameEl || (widgetEl ? widgetEl.querySelector("#minimap-sector-name") : null);
  const resolvedFullDistanceBadgeEl =
    fullMapDistanceBadgeEl ||
    (fullMapModalEl ? fullMapModalEl.querySelector("#fullmap-distance-badge") : null);
  const fullMapModeHintEl = fullMapModalEl
    ? fullMapModalEl.querySelector("#fullmap-mode-hint")
    : null;
  const fullMapReturnBtnEl = fullMapModalEl
    ? fullMapModalEl.querySelector("#fullmap-return-btn")
    : null;

  let baseCanvas = null;
  let collapsed = false;
  let fullMapOpen = false;
  let rotateSync = Boolean(rotateWithCamera);
  let lastDrawMs = 0;
  let lastElapsed = 0;
  let currentRadarRadius = radarRadius;
  let sprintGlow = 0;
  let layerFilters = { ...DEFAULT_LAYER_FILTERS };
  let mapTheme = DEFAULT_MAP_THEME;
  let interactionMode = "walk"; // "walk" ("Ir aquí") | "camera" ("Mover cámara")
  let lastSectorText = "";
  let lastDistanceKey = "";

  // Cached street-following GPS route toward active mission
  let cachedMissionRoute = null;
  let cachedMissionKey = "";
  let cachedMissionOrigin = null;

  const fullMapRawLabels = buildFullMapCartographyLabels();
  let cachedFullMapLabels = null;
  let cachedFullMapBoundsKey = "";

  if (toggleBtnEl && widgetEl) {
    toggleBtnEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      collapsed = !collapsed;
      widgetEl.classList.toggle("collapsed", collapsed);
      toggleBtnEl.textContent = collapsed ? "🗺️ Radar" : "✕";
      toggleBtnEl.title = collapsed ? "Mostrar radar local" : "Ocultar radar";
    });
  }

  function syncThemeUI() {
    if (!fullMapModalEl) return;
    fullMapModalEl.classList.toggle("is-classic-theme", mapTheme === "classic");
    const themeBtns = fullMapModalEl.querySelectorAll("[data-map-theme]");
    themeBtns.forEach((btn) => {
      const key = btn.getAttribute("data-map-theme");
      const active = key === mapTheme;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
  }

  function setMapTheme(nextTheme) {
    const resolved = resolveMapTheme(nextTheme);
    if (resolved === mapTheme && baseCanvas) return mapTheme;
    mapTheme = resolved;
    syncThemeUI();
    bakeBaseMap();
    redrawNow();
    return mapTheme;
  }

  function syncLayerFilterUI() {
    if (fullMapModalEl) {
      const filterBtns = fullMapModalEl.querySelectorAll("[data-map-layer]");
      filterBtns.forEach((btn) => {
        const key = btn.getAttribute("data-map-layer");
        if (!VALID_LAYER_KEYS.has(key)) return;
        const active = Boolean(layerFilters[key]);
        btn.classList.toggle("active", active);
        btn.classList.toggle("inactive", !active);
        btn.setAttribute("aria-pressed", String(active));
      });
    }
    if (widgetEl) {
      const legendItems = widgetEl.querySelectorAll("[data-legend-layer]");
      legendItems.forEach((item) => {
        const key = item.getAttribute("data-legend-layer");
        if (!VALID_LAYER_KEYS.has(key)) return;
        item.classList.toggle("layer-off", !layerFilters[key]);
      });
    }
  }

  function redrawNow() {
    const bounds = getMapBounds ? getMapBounds() : null;
    if (!bounds || !bounds.mapRadius) return;
    const snapshot = collectSnapshot();
    updateHudBadges(snapshot);
    if (!collapsed) {
      drawLocalRadar(lastElapsed, bounds, snapshot);
    }
    if (fullMapOpen) {
      drawFullMap(lastElapsed, bounds, snapshot);
    }
  }

  function syncInteractionModeUI() {
    if (fullMapCanvasEl) {
      fullMapCanvasEl.classList.toggle("mode-camera", interactionMode === "camera");
    }
    if (fullMapModeHintEl) {
      fullMapModeHintEl.textContent =
        interactionMode === "camera"
          ? "Toca o arrastra en el mapa para mover la cámara libre sin mover tu avatar"
          : "Toca o haz clic para caminar • Arrastra en PC para mover cámara";
    }
    if (fullMapModalEl) {
      fullMapModalEl.querySelectorAll("[data-map-interaction]").forEach((btn) => {
        const active = btn.getAttribute("data-map-interaction") === interactionMode;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
      });
    }
  }

  function syncReturnButtonUI() {
    if (!fullMapReturnBtnEl || typeof isCameraFollowingPlayer !== "function") return;
    const isFree = !isCameraFollowingPlayer();
    fullMapReturnBtnEl.classList.toggle("hidden", !isFree);
  }

  if (fullMapModalEl) {
    const filterBtns = fullMapModalEl.querySelectorAll("[data-map-layer]");
    filterBtns.forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const key = btn.getAttribute("data-map-layer");
        if (!VALID_LAYER_KEYS.has(key)) return;
        layerFilters = toggleLayerFilter(layerFilters, key);
        syncLayerFilterUI();
        redrawNow();
      });
    });
    const themeBtns = fullMapModalEl.querySelectorAll("[data-map-theme]");
    themeBtns.forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const next = btn.getAttribute("data-map-theme");
        setMapTheme(next);
      });
    });
    const modeBtns = fullMapModalEl.querySelectorAll("[data-map-interaction]");
    modeBtns.forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const next = btn.getAttribute("data-map-interaction");
        interactionMode = next === "camera" ? "camera" : "walk";
        syncInteractionModeUI();
      });
    });
    if (fullMapReturnBtnEl) {
      fullMapReturnBtnEl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (typeof onReturnToPlayer === "function") {
          onReturnToPlayer();
        }
        syncReturnButtonUI();
        redrawNow();
      });
    }
    syncLayerFilterUI();
    syncThemeUI();
    syncInteractionModeUI();
    syncReturnButtonUI();
  }

  function bakeBaseMap() {
    const navData = getNavData ? getNavData() : null;
    if (!navData || !navData.roadGrid) return;

    const palette = BASE_MAP_PALETTES[mapTheme] || BASE_MAP_PALETTES.tactical;

    const off = document.createElement("canvas");
    off.width = BASE_MAP_SIZE;
    off.height = BASE_MAP_SIZE;
    const octx = off.getContext("2d");

    octx.fillStyle = palette.bgHex;
    octx.fillRect(0, 0, BASE_MAP_SIZE, BASE_MAP_SIZE);

    const { mapCenter, mapSize, mapRadius } = getMapBounds();
    const res = NAV_RES;
    const imgData = octx.createImageData(BASE_MAP_SIZE, BASE_MAP_SIZE);
    const data = imgData.data;

    const cx = mapCenter ? mapCenter.x : 0;
    const cz = mapCenter ? mapCenter.z : 0;
    const span = Math.max(1, (mapRadius || 21) * 1.95);
    const maxR = (mapRadius || 21) * 0.99;
    const maxR2 = maxR * maxR;
    const minX = cx - mapSize.x * 0.5;
    const minZ = cz - mapSize.z * 0.5;
    const invSizeX = (res - 1) / Math.max(0.001, mapSize.x);
    const invSizeZ = (res - 1) / Math.max(0.001, mapSize.z);
    const invBase = 1 / BASE_MAP_SIZE;
    const roadGrid = navData.roadGrid;
    const parkGrid = navData.parkGrid;
    const obstacleGrid = navData.obstacleGrid;
    const maxIdx = res - 1;

    const {
      outOfBounds,
      lot,
      obstacle,
      obstacleEdge,
      road,
      roadEdge,
      arterial,
      arterialEdge,
      park,
      parkEdge,
      water,
      waterEdge,
    } = palette;

    for (let py = 0; py < BASE_MAP_SIZE; py++) {
      const wz = cz + ((py + 0.5) * invBase - 0.5) * span;
      const dz = wz - cz;
      const dz2 = dz * dz;
      const gzRaw = Math.floor((wz - minZ) * invSizeZ);
      const clampedZ = gzRaw < 0 ? 0 : gzRaw > maxIdx ? maxIdx : gzRaw;
      const rowOffset = clampedZ * res;
      const pyOffset = py * BASE_MAP_SIZE;
      const blvdCx = wz >= -20.5 && wz <= BOULEVARD_END_Z + 0.15 ? getBoulevardCenterX(wz) : 9999;
      const r207Cx = wz >= -7.8 && wz <= 16.2 ? getRuta207SectorCenterX(wz) : 9999;

      for (let px = 0; px < BASE_MAP_SIZE; px++) {
        const wx = cx + ((px + 0.5) * invBase - 0.5) * span;
        const dx = wx - cx;
        const idx4 = (pyOffset + px) * 4;

        if (dx * dx + dz2 > maxR2) {
          data[idx4] = outOfBounds[0];
          data[idx4 + 1] = outOfBounds[1];
          data[idx4 + 2] = outOfBounds[2];
          data[idx4 + 3] = 255;
          continue;
        }

        // Río Tiribí channel (dark cyan in Tactical Dark)
        if (wz > 8.6 && isInTiribiWater(wx, wz, 0.08)) {
          const isBank = !isInTiribiWater(wx, wz, -0.1);
          const col = isBank ? waterEdge : water;
          data[idx4] = col[0];
          data[idx4 + 1] = col[1];
          data[idx4 + 2] = col[2];
          data[idx4 + 3] = 255;
          continue;
        }

        const gxRaw = Math.floor((wx - minX) * invSizeX);
        const clampedX = gxRaw < 0 ? 0 : gxRaw > maxIdx ? maxIdx : gxRaw;
        const gIdx = rowOffset + clampedX;

        const onBlvd = Math.abs(wx - blvdCx) <= 0.66 && isOnBoulevard(wx, wz, 0.68);
        const onRuta207 = Math.abs(wx - r207Cx) <= RUTA_207_HALF_WIDTH + 0.09;
        const isArterial = onBlvd || onRuta207;

        if (isArterial && !(parkGrid && parkGrid[gIdx] === 1 && !onBlvd)) {
          const distCenter = onBlvd ? Math.abs(wx - blvdCx) : Math.abs(wx - r207Cx);
          const edgeLimit = onBlvd ? 0.54 : RUTA_207_HALF_WIDTH - 0.02;
          const col = distCenter >= edgeLimit ? arterialEdge : arterial;
          data[idx4] = col[0];
          data[idx4 + 1] = col[1];
          data[idx4 + 2] = col[2];
          data[idx4 + 3] = 255;
        } else if (roadGrid[gIdx] === 1) {
          const isEdge =
            (clampedX > 0 && roadGrid[gIdx - 1] !== 1) ||
            (clampedX < maxIdx && roadGrid[gIdx + 1] !== 1) ||
            (clampedZ > 0 && roadGrid[gIdx - res] !== 1) ||
            (clampedZ < maxIdx && roadGrid[gIdx + res] !== 1);
          const col = isEdge ? roadEdge : road;
          data[idx4] = col[0];
          data[idx4 + 1] = col[1];
          data[idx4 + 2] = col[2];
          data[idx4 + 3] = 255;
        } else if (parkGrid && parkGrid[gIdx] === 1) {
          const isEdge =
            (clampedX > 0 && parkGrid[gIdx - 1] !== 1) ||
            (clampedX < maxIdx && parkGrid[gIdx + 1] !== 1) ||
            (clampedZ > 0 && parkGrid[gIdx - res] !== 1) ||
            (clampedZ < maxIdx && parkGrid[gIdx + res] !== 1);
          const col = isEdge ? parkEdge : park;
          data[idx4] = col[0];
          data[idx4 + 1] = col[1];
          data[idx4 + 2] = col[2];
          data[idx4 + 3] = 255;
        } else if (obstacleGrid && obstacleGrid[gIdx] === 1) {
          const isEdge =
            (clampedX > 0 && obstacleGrid[gIdx - 1] !== 1) ||
            (clampedX < maxIdx && obstacleGrid[gIdx + 1] !== 1) ||
            (clampedZ > 0 && obstacleGrid[gIdx - res] !== 1) ||
            (clampedZ < maxIdx && obstacleGrid[gIdx + res] !== 1);
          const col = isEdge ? obstacleEdge : obstacle;
          data[idx4] = col[0];
          data[idx4 + 1] = col[1];
          data[idx4 + 2] = col[2];
          data[idx4 + 3] = 255;
        } else {
          data[idx4] = lot[0];
          data[idx4 + 1] = lot[1];
          data[idx4 + 2] = lot[2];
          data[idx4 + 3] = 255;
        }
      }
    }

    octx.putImageData(imgData, 0, 0);

    // Subtle dashed centerlines along primary arteries (Ruta 207 & Bulevar C. 39)
    octx.save();
    octx.beginPath();
    octx.arc(BASE_MAP_SIZE / 2, BASE_MAP_SIZE / 2, BASE_MAP_SIZE * 0.482, 0, Math.PI * 2);
    octx.clip();
    octx.strokeStyle = palette.arterialDash;
    octx.lineWidth = Math.max(1.5, BASE_MAP_SIZE * 0.0022);
    octx.lineCap = "round";
    octx.setLineDash([BASE_MAP_SIZE * 0.012, BASE_MAP_SIZE * 0.011]);

    // Ruta 207 centerline
    octx.beginPath();
    for (let i = 0; i < RUTA_207_POLYLINE.length; i++) {
      const [rx, rz] = RUTA_207_POLYLINE[i];
      const pt = worldToMinimapPixel(rx, rz, { mapCenter, mapRadius, size: BASE_MAP_SIZE });
      if (i === 0) octx.moveTo(pt.x, pt.y);
      else octx.lineTo(pt.x, pt.y);
    }
    octx.stroke();

    // Bulevar C. 39 centerline
    octx.beginPath();
    const blvdSteps = 32;
    for (let i = 0; i <= blvdSteps; i++) {
      const wz = -17.8 + ((BOULEVARD_END_Z - -17.8) * i) / blvdSteps;
      const wx = getBoulevardCenterX(wz);
      const pt = worldToMinimapPixel(wx, wz, { mapCenter, mapRadius, size: BASE_MAP_SIZE });
      if (i === 0) octx.moveTo(pt.x, pt.y);
      else octx.lineTo(pt.x, pt.y);
    }
    octx.stroke();
    octx.restore();

    // Subtle map perimeter ring scaled proportionally to HD base map size
    octx.strokeStyle = palette.perimeterRing;
    octx.lineWidth = Math.max(2.4, BASE_MAP_SIZE * 0.0052);
    octx.beginPath();
    octx.arc(BASE_MAP_SIZE / 2, BASE_MAP_SIZE / 2, BASE_MAP_SIZE * 0.485, 0, Math.PI * 2);
    octx.stroke();

    baseCanvas = off;
  }

  function collectSnapshot() {
    return {
      pPos: getPlayerPos ? getPlayerPos() : null,
      playerYaw: getPlayerYaw ? getPlayerYaw() : 0,
      cameraYaw: getCameraYaw ? getCameraYaw() : 0,
      exp: getExplorationPoints ? getExplorationPoints() : null,
      pings: getActivePings ? getActivePings() : [],
      remotes: getRemotePlayers ? getRemotePlayers() : null,
      walkTarget: getWalkTarget ? getWalkTarget() : null,
      walkPath: getWalkPath ? getWalkPath() : null,
      activeMission: getActiveMission ? getActiveMission() : null,
      isSprinting: Boolean(getIsSprinting && getIsSprinting()),
    };
  }

  function updateHudBadges(snapshot) {
    // 1. Dynamic street / sector pill below radar
    if (resolvedSectorNameEl) {
      const sectorText = resolvePlayerSectorLabel(snapshot.pPos);
      if (sectorText !== lastSectorText) {
        lastSectorText = sectorText;
        resolvedSectorNameEl.textContent = sectorText;
      }
    }

    // 2. Distance in meters badge (radar + Full Map modal)
    let target = null;
    let mode = "mission";
    let targetName = "";

    if (
      snapshot.walkTarget &&
      Number.isFinite(snapshot.walkTarget.x) &&
      Number.isFinite(snapshot.walkTarget.z)
    ) {
      target = snapshot.walkTarget;
      mode = "walk";
      targetName = "Ruta";
    } else if (
      layerFilters.mission &&
      snapshot.activeMission &&
      Number.isFinite(snapshot.activeMission.x) &&
      Number.isFinite(snapshot.activeMission.z)
    ) {
      target = snapshot.activeMission;
      mode = "mission";
      targetName = snapshot.activeMission.name || "Misión";
    }

    const meters = target ? computeHorizontalDistanceMeters(snapshot.pPos, target) : null;
    const formatted = formatDistanceBadge(meters);
    const isArrived = formatted === "Aquí";
    const key = `${mode}|${formatted}|${targetName}`;

    if (key === lastDistanceKey) return;
    lastDistanceKey = key;

    const icon = mode === "walk" ? "📍" : "🎯";

    if (resolvedDistanceBadgeEl) {
      if (!formatted) {
        resolvedDistanceBadgeEl.classList.add("hidden");
      } else {
        resolvedDistanceBadgeEl.classList.remove("hidden");
        resolvedDistanceBadgeEl.classList.toggle("is-walk", mode === "walk");
        resolvedDistanceBadgeEl.classList.toggle("is-arrived", isArrived);
        resolvedDistanceBadgeEl.textContent = formatted;
      }
    }

    if (resolvedFullDistanceBadgeEl) {
      if (!formatted) {
        resolvedFullDistanceBadgeEl.classList.add("hidden");
      } else {
        resolvedFullDistanceBadgeEl.classList.remove("hidden");
        resolvedFullDistanceBadgeEl.classList.toggle("is-walk", mode === "walk");
        resolvedFullDistanceBadgeEl.classList.toggle("is-arrived", isArrived);
        resolvedFullDistanceBadgeEl.textContent = targetName
          ? `${icon} ${targetName} • ${formatted}`
          : `${icon} ${formatted}`;
      }
    }
  }

  function getMissionGpsRoute(pPos, activeMission, bounds) {
    if (
      !pPos ||
      !activeMission ||
      !Number.isFinite(pPos.x) ||
      !Number.isFinite(pPos.z) ||
      !Number.isFinite(activeMission.x) ||
      !Number.isFinite(activeMission.z)
    ) {
      return null;
    }
    const missionKey = `${activeMission.id || ""}:${activeMission.x.toFixed(2)}:${activeMission.z.toFixed(2)}`;
    const originMoved =
      !cachedMissionOrigin ||
      Math.hypot(pPos.x - cachedMissionOrigin.x, pPos.z - cachedMissionOrigin.z) > 0.45;

    if (!cachedMissionRoute || cachedMissionKey !== missionKey || originMoved) {
      const navData = getNavData ? getNavData() : null;
      cachedMissionRoute = computeStreetGpsRoute({
        startPos: pPos,
        targetPos: activeMission,
        navData,
        bounds,
      });
      cachedMissionKey = missionKey;
      cachedMissionOrigin = { x: pPos.x, z: pPos.z };
    }

    if (!cachedMissionRoute || cachedMissionRoute.length < 2) {
      return [
        { x: pPos.x, z: pPos.z },
        { x: activeMission.x, z: activeMission.z },
      ];
    }
    // Always anchor the first vertex smoothly to live player position
    const liveRoute = cachedMissionRoute.slice();
    liveRoute[0] = { x: pPos.x, z: pPos.z };
    return liveRoute;
  }

  /**
   * Shared overlay renderer used by both the circular local radar and the full-map modal.
   */
  function renderMapOverlays(
    targetCtx,
    { size, elapsed, projectPoint, projectRawPoint, isRadar, radarYaw, snapshot, bounds, clampRadius }
  ) {
    const { pPos, playerYaw, exp, pings, remotes, walkTarget, walkPath, activeMission } = snapshot;
    const s = isRadar ? 1 : 1.28;
    const playerPt = pPos
      ? isRadar
        ? { x: size * 0.5, y: size * 0.5 }
        : projectPoint(pPos.x, pPos.z)
      : null;

    // 0A. Animated GPS route to Active Mission following real streets (with chevrons & circular edge clipping)
    if (
      playerPt &&
      layerFilters.mission &&
      activeMission &&
      Number.isFinite(activeMission.x) &&
      Number.isFinite(activeMission.z)
    ) {
      const missionPt = projectPoint(activeMission.x, activeMission.z);
      const worldRoute = getMissionGpsRoute(pPos, activeMission, bounds);
      let screenPts = [playerPt, missionPt];

      if (worldRoute && worldRoute.length >= 2) {
        const projected = [playerPt];
        for (let i = 1; i < worldRoute.length - 1; i++) {
          const wp = worldRoute[i];
          const pt = projectRawPoint ? projectRawPoint(wp.x, wp.z) : projectPoint(wp.x, wp.z);
          projected.push({ x: pt.x, y: pt.y });
        }
        const rawEnd = projectRawPoint
          ? projectRawPoint(activeMission.x, activeMission.z)
          : missionPt;
        projected.push({ x: rawEnd.x, y: rawEnd.y });

        if (isRadar && missionPt.clamped) {
          const maxR = clampRadius || size * 0.5 - 8.5;
          const clipped = clipPolylineToCircle(projected, size * 0.5, size * 0.5, maxR);
          screenPts = clipped.length >= 2 ? clipped : [playerPt, missionPt];
        } else {
          projected[projected.length - 1] = { x: missionPt.x, y: missionPt.y };
          screenPts = projected;
        }
      }

      drawGpsPolyline(targetCtx, screenPts, {
        casingColor: "rgba(8, 14, 22, 0.92)",
        coreColor: "#f97316",
        flowColor: "#fef08a",
        width: isRadar ? 2.5 : 3.3,
        elapsed,
        flowSpeed: 26,
        showChevrons: true,
      });
    }

    // 0B. Differentiated animated GPS route for Click-to-Walk destination
    if (playerPt && walkTarget && Number.isFinite(walkTarget.x) && Number.isFinite(walkTarget.z)) {
      const walkEndPt = projectPoint(walkTarget.x, walkTarget.z);
      const routePts = [playerPt];
      if (Array.isArray(walkPath) && walkPath.length > 1) {
        for (let i = 0; i < walkPath.length - 1; i++) {
          const wp = walkPath[i];
          if (!wp || !Number.isFinite(wp.x) || !Number.isFinite(wp.z)) continue;
          const pt = projectRawPoint ? projectRawPoint(wp.x, wp.z) : projectPoint(wp.x, wp.z);
          if (!isRadar || !pt.clamped) {
            routePts.push(pt);
          }
        }
      }
      routePts.push(walkEndPt);

      drawGpsPolyline(targetCtx, routePts, {
        casingColor: "rgba(5, 22, 14, 0.9)",
        coreColor: "#22c55e",
        flowColor: "#dcfce7",
        width: isRadar ? 2.2 : 3.0,
        elapsed,
        flowSpeed: 32,
      });
    }

    // 1. Hidden collectibles / Tesoros (faceted golden diamonds with sparkle; edge-clamped on radar)
    if (layerFilters.collectibles && exp && exp.collectibles) {
      for (const c of exp.collectibles) {
        const pt = projectPoint(c.x, c.z);
        drawTreasureBlip(targetCtx, pt, { scale: s, elapsed, seed: c.x * 1.7 + c.z * 0.9 });
      }
    }

    // 2. Main landmarks / Hitos (clean two-tone map pins; edge-clamped on radar)
    if (layerFilters.landmarks && exp && exp.landmarks) {
      for (const lm of exp.landmarks) {
        const pt = projectPoint(lm.x, lm.z);
        drawLandmarkBlip(targetCtx, pt, { scale: s, done: Boolean(lm.done) });
      }
    }

    // 3. Active live group alert pings & remote teammates / Grupo
    if (layerFilters.group) {
      const nowMs = Date.now();
      for (const ping of pings) {
        const age = (nowMs - ping.ts) / 1000;
        if (age < 0 || age > 18) continue;
        const pt = projectPoint(ping.x, ping.z);
        const r = (pt.clamped ? 3.5 : 4 * s) + ((age * 16) % (pt.clamped ? 9 : 16 * s));
        const maxSpan = pt.clamped ? 9 : 16 * s;
        const alpha = Math.max(0, 1 - (r - (pt.clamped ? 3.5 : 4 * s)) / maxSpan);
        targetCtx.strokeStyle = `rgba(249, 115, 22, ${alpha.toFixed(2)})`;
        targetCtx.lineWidth = 1.8;
        targetCtx.beginPath();
        targetCtx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        targetCtx.stroke();

        targetCtx.fillStyle = "#fb923c";
        targetCtx.beginPath();
        targetCtx.arc(pt.x, pt.y, pt.clamped ? 2.8 : 3.2 * s, 0, Math.PI * 2);
        targetCtx.fill();
      }

      if (remotes && typeof remotes.forEach === "function") {
        remotes.forEach((rp) => {
          if (!rp || !rp.mesh) return;
          const pt = projectPoint(rp.mesh.position.x, rp.mesh.position.z);
          const rawYaw = Number.isFinite(rp.mesh.rotation?.y)
            ? rp.mesh.rotation.y
            : Number.isFinite(rp.targetRotY)
              ? rp.targetRotY
              : null;
          const headingRad =
            rawYaw !== null ? (isRadar ? radarYaw : 0) - rawYaw : null;
          drawTeammateBlip(targetCtx, pt, { scale: s, headingRad });
        });
      }
    }

    // 4. Active walk destination crosshair
    if (walkTarget && Number.isFinite(walkTarget.x) && Number.isFinite(walkTarget.z)) {
      const pt = projectPoint(walkTarget.x, walkTarget.z);
      drawWalkTargetBlip(targetCtx, pt, { scale: s, elapsed });
    }

    // 5. Active Mission waypoint (vibrant star/flame with pulsing halo; magnetically clamped to rim)
    if (
      layerFilters.mission &&
      activeMission &&
      Number.isFinite(activeMission.x) &&
      Number.isFinite(activeMission.z)
    ) {
      const pt = projectPoint(activeMission.x, activeMission.z);
      drawMissionBlip(targetCtx, pt, { scale: s, elapsed });
    }

    // 6. Local player directional arrow (cyan in Tactical Dark, gold in Classic Scout)
    if (playerPt) {
      drawPlayerBlip(targetCtx, playerPt, {
        rotation: (isRadar ? radarYaw : 0) - playerYaw,
        scale: isRadar ? 1.08 : 1.24,
        theme: mapTheme,
      });
    }

    // 7. Free-camera focus reticle on Full Map modal when camera is decoupled from avatar
    if (
      !isRadar &&
      typeof isCameraFollowingPlayer === "function" &&
      !isCameraFollowingPlayer() &&
      typeof getCameraFocusPos === "function"
    ) {
      const camPos = getCameraFocusPos();
      if (camPos && Number.isFinite(camPos.x) && Number.isFinite(camPos.z)) {
        const camPt = projectPoint(camPos.x, camPos.z);
        drawCameraFocusReticle(targetCtx, camPt, { elapsed });
      }
    }
  }

  function drawCardinalBadge(targetCtx, { key, x, y, primary, isRadar }) {
    targetCtx.save();
    if (isRadar) {
      // Clean floating cardinal typography inside the precision compass ruler (no opaque pill)
      targetCtx.font = primary
        ? '800 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
        : '700 8.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      targetCtx.textAlign = "center";
      targetCtx.textBaseline = "middle";
      targetCtx.lineJoin = "round";
      targetCtx.lineWidth = 2.6;
      targetCtx.strokeStyle = "rgba(7, 11, 17, 0.92)";
      targetCtx.strokeText(key, x, y + 0.3);
      targetCtx.fillStyle = primary ? "#f5c76b" : "rgba(218, 228, 240, 0.92)";
      targetCtx.fillText(key, x, y + 0.3);
      targetCtx.restore();
      return;
    }

    const r = primary ? 9.5 : 7.8;
    targetCtx.fillStyle = primary ? "rgba(10, 18, 28, 0.94)" : "rgba(10, 18, 28, 0.82)";
    targetCtx.strokeStyle = primary
      ? "rgba(245, 199, 107, 0.88)"
      : "rgba(148, 163, 184, 0.52)";
    targetCtx.lineWidth = primary ? 1.3 : 0.95;
    targetCtx.beginPath();
    targetCtx.arc(x, y, r, 0, Math.PI * 2);
    targetCtx.fill();
    targetCtx.stroke();

    targetCtx.fillStyle = primary ? "#f5c76b" : "rgba(226, 232, 240, 0.92)";
    targetCtx.font = primary ? "bold 11px sans-serif" : "600 9.2px sans-serif";
    targetCtx.textAlign = "center";
    targetCtx.textBaseline = "middle";
    targetCtx.fillText(key, x, y + 0.4);
    targetCtx.restore();
  }

  function drawSprintRadialRing(targetCtx, { cx, cy, size, elapsed, intensity }) {
    if (intensity <= 0.02) return;
    const outerR = size * 0.5;
    const innerR = outerR - 11;

    targetCtx.save();

    // Soft radial energy glow hugging the circular radar rim
    const ringGrad = targetCtx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
    ringGrad.addColorStop(0, "rgba(250, 204, 21, 0)");
    ringGrad.addColorStop(0.65, `rgba(251, 146, 60, ${(0.22 * intensity).toFixed(3)})`);
    ringGrad.addColorStop(1, `rgba(253, 224, 71, ${(0.56 * intensity).toFixed(3)})`);
    targetCtx.fillStyle = ringGrad;
    targetCtx.beginPath();
    targetCtx.arc(cx, cy, outerR, 0, Math.PI * 2);
    targetCtx.fill();

    // Animated twin radial speed arcs along the rim
    const arcR = outerR - 2.3;
    const spin = elapsed * 2.4;
    const arcGrad = targetCtx.createLinearGradient(cx - arcR, cy - arcR, cx + arcR, cy + arcR);
    arcGrad.addColorStop(0, `rgba(254, 240, 138, ${(0.95 * intensity).toFixed(3)})`);
    arcGrad.addColorStop(0.5, `rgba(249, 115, 22, ${(0.88 * intensity).toFixed(3)})`);
    arcGrad.addColorStop(1, `rgba(74, 222, 128, ${(0.82 * intensity).toFixed(3)})`);

    targetCtx.strokeStyle = arcGrad;
    targetCtx.lineWidth = 2.6;
    targetCtx.lineCap = "round";
    targetCtx.shadowColor = `rgba(250, 204, 21, ${(0.72 * intensity).toFixed(3)})`;
    targetCtx.shadowBlur = 7;

    targetCtx.beginPath();
    targetCtx.arc(cx, cy, arcR, spin, spin + Math.PI * 0.78);
    targetCtx.stroke();

    targetCtx.beginPath();
    targetCtx.arc(cx, cy, arcR, spin + Math.PI, spin + Math.PI * 1.78);
    targetCtx.stroke();

    targetCtx.restore();
  }

  function drawFullMapCartography(targetCtx, bounds) {
    const cx = bounds.mapCenter ? bounds.mapCenter.x : 0;
    const cz = bounds.mapCenter ? bounds.mapCenter.z : 0;
    const boundsKey = `${cx.toFixed(2)}:${cz.toFixed(2)}:${(bounds.mapRadius || 21).toFixed(2)}`;
    if (!cachedFullMapLabels || cachedFullMapBoundsKey !== boundsKey) {
      cachedFullMapLabels = selectNonOverlappingFullMapLabels(fullMapRawLabels, {
        bounds,
        size: FULL_MAP_SIZE,
      });
      cachedFullMapBoundsKey = boundsKey;
    }

    targetCtx.save();
    targetCtx.textAlign = "center";
    targetCtx.textBaseline = "middle";
    targetCtx.lineJoin = "round";
    targetCtx.miterLimit = 2;

    for (let i = 0; i < cachedFullMapLabels.length; i++) {
      const lb = cachedFullMapLabels[i];
      const isRoad = lb.kind === "road" || lb.kind === "boulevard";
      const isWater = lb.kind === "water";
      const isPark = lb.kind === "park";

      targetCtx.font = isRoad
        ? '600 8.5px "Plus Jakarta Sans", sans-serif'
        : '700 9.4px "Plus Jakarta Sans", sans-serif';
      targetCtx.lineWidth = isRoad ? 2.6 : 3.0;
      targetCtx.strokeStyle = "rgba(6, 18, 12, 0.92)";
      targetCtx.strokeText(lb.text, lb.px, lb.py);

      if (isWater) {
        targetCtx.fillStyle = "#7dd3fc";
      } else if (isPark) {
        targetCtx.fillStyle = "#bbf7d0";
      } else if (isRoad) {
        targetCtx.fillStyle = "rgba(226, 232, 240, 0.92)";
      } else {
        targetCtx.fillStyle = "#fef3c7";
      }
      targetCtx.fillText(lb.text, lb.px, lb.py);
    }

    targetCtx.restore();
  }

  function drawCompassBezel(targetCtx, { cx, cy, size, radarYaw = 0 }) {
    const outerR = size * 0.5 - 1.2;
    targetCtx.save();

    // Subtle metallic inner bezel hairline
    targetCtx.strokeStyle = "rgba(186, 200, 218, 0.26)";
    targetCtx.lineWidth = 0.9;
    targetCtx.beginPath();
    targetCtx.arc(cx, cy, outerR, 0, Math.PI * 2);
    targetCtx.stroke();

    // Fine precision graduated compass ruler: micro ticks every 5°, medium every 15°, long every 45°/90°
    for (let deg = 0; deg < 360; deg += 5) {
      const rad = -Math.PI / 2 + (deg * Math.PI) / 180 + radarYaw;
      const isCardinal = deg % 90 === 0;
      const isNorth = deg === 0;
      const isIntercardinal = !isCardinal && deg % 45 === 0;
      const isMajor15 = !isCardinal && !isIntercardinal && deg % 15 === 0;

      const tickLen = isCardinal ? 6.2 : isIntercardinal ? 4.8 : isMajor15 ? 3.8 : 2.1;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const r1 = outerR - 0.5;
      const r0 = r1 - tickLen;

      targetCtx.strokeStyle = isNorth
        ? "rgba(245, 199, 107, 0.96)"
        : isCardinal
        ? "rgba(226, 232, 240, 0.88)"
        : isIntercardinal
        ? "rgba(203, 213, 225, 0.65)"
        : isMajor15
        ? "rgba(148, 163, 184, 0.48)"
        : "rgba(148, 163, 184, 0.28)";
      targetCtx.lineWidth = isNorth ? 1.55 : isCardinal ? 1.3 : isIntercardinal ? 1.05 : isMajor15 ? 0.85 : 0.65;
      targetCtx.lineCap = "round";

      targetCtx.beginPath();
      targetCtx.moveTo(cx + cos * r0, cy + sin * r0);
      targetCtx.lineTo(cx + cos * r1, cy + sin * r1);
      targetCtx.stroke();
    }

    targetCtx.restore();
  }

  function drawLocalRadar(elapsed, bounds, snapshot) {
    if (!ctx) return;
    const cx = SIZE * 0.5;
    const cy = SIZE * 0.5;
    const pPos = snapshot.pPos || bounds.mapCenter || { x: 0, z: 0 };
    const radarYaw = rotateSync ? snapshot.cameraYaw : 0;
    const palette = BASE_MAP_PALETTES[mapTheme] || BASE_MAP_PALETTES.tactical;
    const isTactical = mapTheme !== "classic";

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, SIZE, SIZE);

    // Circular radar mask
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, SIZE * 0.5, 0, Math.PI * 2);
    ctx.clip();

    // Base fill for areas beyond map perimeter
    ctx.fillStyle = palette.radarVoid;
    ctx.fillRect(0, 0, SIZE, SIZE);

    // Draw zoomed, player-centered, camera-rotated base terrain map (with dynamic sprint radius)
    if (baseCanvas) {
      const span = Math.max(1, (bounds.mapRadius || 21) * 1.95);
      const basePxPerUnit = BASE_MAP_SIZE / span;
      const radarPxPerUnit = (SIZE * 0.5) / Math.max(1, currentRadarRadius);
      const imgScale = radarPxPerUnit / basePxPerUnit;
      const pBase = worldToMinimapPixel(pPos.x, pPos.z, {
        mapCenter: bounds.mapCenter,
        mapRadius: bounds.mapRadius,
        size: BASE_MAP_SIZE,
      });

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(radarYaw);
      ctx.scale(imgScale, imgScale);
      ctx.drawImage(baseCanvas, -pBase.x, -pBase.y, BASE_MAP_SIZE, BASE_MAP_SIZE);
      ctx.restore();
    }

    // Subtle tactical crosshair axes & twin concentric range rings (reference style)
    ctx.save();
    ctx.strokeStyle = isTactical ? "rgba(148, 163, 184, 0.14)" : "rgba(250, 204, 21, 0.1)";
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(cx, 12);
    ctx.lineTo(cx, SIZE - 12);
    ctx.moveTo(12, cy);
    ctx.lineTo(SIZE - 12, cy);
    ctx.stroke();

    ctx.strokeStyle = isTactical ? "rgba(56, 189, 248, 0.18)" : palette.rangeRing;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(cx, cy, SIZE * 0.22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, SIZE * 0.39, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Subtle camera vision cone always centered on player
    // Points straight UP (-PI/2) when synced with camera; rotates with camera when north-up.
    const coneCenterAngle = -Math.PI / 2 + (radarYaw - snapshot.cameraYaw);
    const coneHalfAngle = 0.44; // ~25 deg half-FOV
    const coneRadius = SIZE * 0.36;
    const coneGrad = ctx.createRadialGradient(cx, cy, 3, cx, cy, coneRadius);
    if (isTactical) {
      coneGrad.addColorStop(0, "rgba(56, 189, 248, 0.34)");
      coneGrad.addColorStop(0.62, "rgba(56, 189, 248, 0.10)");
      coneGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
    } else {
      coneGrad.addColorStop(0, "rgba(250, 204, 21, 0.24)");
      coneGrad.addColorStop(0.65, "rgba(250, 204, 21, 0.08)");
      coneGrad.addColorStop(1, "rgba(250, 204, 21, 0)");
    }
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, coneRadius, coneCenterAngle - coneHalfAngle, coneCenterAngle + coneHalfAngle);
    ctx.closePath();
    ctx.fill();

    if (isTactical) {
      ctx.save();
      ctx.strokeStyle = "rgba(125, 211, 252, 0.28)";
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(
        cx + Math.cos(coneCenterAngle - coneHalfAngle) * coneRadius,
        cy + Math.sin(coneCenterAngle - coneHalfAngle) * coneRadius
      );
      ctx.moveTo(cx, cy);
      ctx.lineTo(
        cx + Math.cos(coneCenterAngle + coneHalfAngle) * coneRadius,
        cy + Math.sin(coneCenterAngle + coneHalfAngle) * coneRadius
      );
      ctx.stroke();
      ctx.restore();
    }

    // Shared map overlays with magnetic edge clamping on the circular rim
    const clampRadius = SIZE * 0.5 - 10.5;
    renderMapOverlays(ctx, {
      size: SIZE,
      elapsed,
      isRadar: true,
      radarYaw,
      snapshot,
      bounds,
      clampRadius,
      projectPoint: (wx, wz) =>
        worldToRadarPixel(wx, wz, {
          playerPos: pPos,
          cameraYaw: radarYaw,
          radarRadius: currentRadarRadius,
          size: SIZE,
          clampRadius,
        }),
      projectRawPoint: (wx, wz) =>
        worldToRadarPixel(wx, wz, {
          playerPos: pPos,
          cameraYaw: radarYaw,
          radarRadius: currentRadarRadius,
          size: SIZE,
          clampRadius: Infinity,
        }),
    });

    // Subtle radial vignette around circular rim for polish & icon legibility
    const rimGrad = ctx.createRadialGradient(cx, cy, SIZE * 0.30, cx, cy, SIZE * 0.5);
    rimGrad.addColorStop(0, "rgba(0, 0, 0, 0)");
    rimGrad.addColorStop(0.75, "rgba(6, 12, 20, 0.22)");
    rimGrad.addColorStop(1, palette.vignetteEdge);
    ctx.fillStyle = rimGrad;
    ctx.fillRect(0, 0, SIZE, SIZE);

    // Precision 5°/15°/45°/90° graduated compass bezel
    drawCompassBezel(ctx, { cx, cy, size: SIZE, radarYaw });

    // Dynamic sprint radial gradient ring & speed arcs around radar rim
    drawSprintRadialRing(ctx, {
      cx,
      cy,
      size: SIZE,
      elapsed,
      intensity: sprintGlow,
    });

    // Clean floating cardinal letters (N, S, E, O) orbiting neatly inside the graduated compass ruler
    const cardinals = computeCardinalBadgePositions({
      cx,
      cy,
      orbit: SIZE * 0.5 - 13.5,
      radarYaw,
    });
    for (let i = 0; i < cardinals.length; i++) {
      drawCardinalBadge(ctx, { ...cardinals[i], isRadar: true });
    }

    ctx.restore();
    ctx.restore();
  }

  function drawFullMap(elapsed, bounds, snapshot) {
    if (!fullCtx || !fullMapOpen) return;
    const palette = BASE_MAP_PALETTES[mapTheme] || BASE_MAP_PALETTES.tactical;

    fullCtx.save();
    fullCtx.scale(dpr, dpr);
    fullCtx.imageSmoothingEnabled = true;
    fullCtx.imageSmoothingQuality = "high";
    fullCtx.clearRect(0, 0, FULL_MAP_SIZE, FULL_MAP_SIZE);

    if (baseCanvas) {
      fullCtx.drawImage(baseCanvas, 0, 0, FULL_MAP_SIZE, FULL_MAP_SIZE);
    } else {
      fullCtx.fillStyle = palette.bgHex;
      fullCtx.fillRect(0, 0, FULL_MAP_SIZE, FULL_MAP_SIZE);
    }

    // Cartographic place & street names (exclusive to the Full Map modal)
    drawFullMapCartography(fullCtx, bounds);

    const projectFull = (wx, wz) => ({
      ...worldToMinimapPixel(wx, wz, {
        mapCenter: bounds.mapCenter,
        mapRadius: bounds.mapRadius,
        size: FULL_MAP_SIZE,
      }),
      clamped: false,
    });

    renderMapOverlays(fullCtx, {
      size: FULL_MAP_SIZE,
      elapsed,
      isRadar: false,
      radarYaw: 0,
      snapshot,
      bounds,
      projectPoint: projectFull,
      projectRawPoint: projectFull,
    });

    // Static cardinal badges (N top, S bottom, E right, O left) on the full map border
    const fullCardinals = computeCardinalBadgePositions({
      cx: FULL_MAP_SIZE * 0.5,
      cy: FULL_MAP_SIZE * 0.5,
      orbit: FULL_MAP_SIZE * 0.5 - 15,
      radarYaw: 0,
    });
    for (let i = 0; i < fullCardinals.length; i++) {
      drawCardinalBadge(fullCtx, { ...fullCardinals[i], isRadar: false });
    }

    fullCtx.restore();
  }

  function openFullMap() {
    if (!fullMapModalEl) return;
    fullMapOpen = true;
    fullMapModalEl.classList.remove("hidden");
    syncLayerFilterUI();
    syncInteractionModeUI();
    syncReturnButtonUI();
    const bounds = getMapBounds ? getMapBounds() : null;
    if (bounds && bounds.mapRadius) {
      const snapshot = collectSnapshot();
      updateHudBadges(snapshot);
      drawFullMap(lastElapsed, bounds, snapshot);
    }
  }

  function closeFullMap() {
    if (!fullMapModalEl) return;
    fullMapOpen = false;
    fullMapModalEl.classList.add("hidden");
  }

  function clientToFullMapWorld(clientX, clientY) {
    if (!fullMapCanvasEl) return null;
    const rect = fullMapCanvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const px = ((clientX - rect.left) / rect.width) * FULL_MAP_SIZE;
    const py = ((clientY - rect.top) / rect.height) * FULL_MAP_SIZE;
    const bounds = getMapBounds();
    return minimapPixelToWorld(px, py, {
      mapCenter: bounds.mapCenter,
      mapRadius: bounds.mapRadius,
      size: FULL_MAP_SIZE,
    });
  }

  function handleFullMapTap(clientX, clientY) {
    if (!fullMapCanvasEl || typeof onTapWorld !== "function") return;
    const world = clientToFullMapWorld(clientX, clientY);
    if (!world) return;
    onTapWorld(world.x, world.z);
    syncReturnButtonUI();
    const bounds = getMapBounds();
    const snapshot = collectSnapshot();
    updateHudBadges(snapshot);
    drawFullMap(lastElapsed, bounds, snapshot);
  }

  function handleFullMapCameraPan(clientX, clientY) {
    if (typeof onPanCameraToWorld !== "function") return;
    const world = clientToFullMapWorld(clientX, clientY);
    if (!world) return;
    onPanCameraToWorld(world.x, world.z);
    syncReturnButtonUI();
    const bounds = getMapBounds();
    const snapshot = collectSnapshot();
    drawFullMap(lastElapsed, bounds, snapshot);
  }

  function isDesktopFinePointer(ev) {
    if (ev && ev.pointerType === "touch") return false;
    if (ev && ev.pointerType === "mouse") return true;
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: fine)").matches
    );
  }

  // Small Circular Radar: short tap/click opens Full Map; PC left-drag (> 6 px) pans free camera
  const radarDrag = {
    active: false,
    dragging: false,
    pointerId: null,
    canDrag: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  };

  canvasEl.addEventListener("pointerdown", (ev) => {
    ev.stopPropagation();
    if (collapsed) return;
    radarDrag.active = true;
    radarDrag.dragging = false;
    radarDrag.pointerId = ev.pointerId;
    radarDrag.canDrag =
      typeof onPanCameraByDelta === "function" && ev.button === 0 && isDesktopFinePointer(ev);
    radarDrag.startX = ev.clientX;
    radarDrag.startY = ev.clientY;
    radarDrag.lastX = ev.clientX;
    radarDrag.lastY = ev.clientY;
  });

  canvasEl.addEventListener("pointermove", (ev) => {
    if (!radarDrag.active || ev.pointerId !== radarDrag.pointerId || !radarDrag.canDrag) return;
    ev.stopPropagation();
    const totalMove = Math.hypot(ev.clientX - radarDrag.startX, ev.clientY - radarDrag.startY);
    if (!radarDrag.dragging && totalMove > 6) {
      radarDrag.dragging = true;
      canvasEl.classList.add("is-dragging");
      try {
        canvasEl.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore capture errors in synthetic test environments
      }
    }
    if (radarDrag.dragging) {
      const dxPx = ev.clientX - radarDrag.lastX;
      const dyPx = ev.clientY - radarDrag.lastY;
      radarDrag.lastX = ev.clientX;
      radarDrag.lastY = ev.clientY;
      const rect = canvasEl.getBoundingClientRect();
      const cssSize = rect.width || SIZE;
      const radarYaw = rotateSync && getCameraYaw ? getCameraYaw() : 0;
      const delta = radarDragDeltaToWorldDelta(dxPx, dyPx, {
        radarYaw,
        radarRadius: currentRadarRadius,
        size: cssSize,
      });
      onPanCameraByDelta(delta.dx, delta.dz);
      syncReturnButtonUI();
    }
  });

  function finishRadarPointer(ev, cancelled = false) {
    if (!radarDrag.active || ev.pointerId !== radarDrag.pointerId) return;
    ev.stopPropagation();
    const wasDragging = radarDrag.dragging;
    radarDrag.active = false;
    radarDrag.dragging = false;
    radarDrag.pointerId = null;
    canvasEl.classList.remove("is-dragging");

    if (cancelled || wasDragging) return;

    if (fullMapModalEl) {
      openFullMap();
    } else if (typeof onTapWorld === "function") {
      const rect = canvasEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = ((ev.clientX - rect.left) / rect.width) * SIZE;
      const py = ((ev.clientY - rect.top) / rect.height) * SIZE;
      const { mapCenter, mapRadius } = getMapBounds();
      const world = minimapPixelToWorld(px, py, { mapCenter, mapRadius, size: SIZE });
      onTapWorld(world.x, world.z);
    }
  }

  canvasEl.addEventListener("pointerup", (ev) => finishRadarPointer(ev, false));
  canvasEl.addEventListener("pointercancel", (ev) => finishRadarPointer(ev, true));

  // Full Map Modal Canvas: "Ir aquí" (tap walks, PC drag > 6px pans free camera) | "Mover cámara" (tap/drag pans free camera)
  if (fullMapCanvasEl) {
    const fullDrag = {
      active: false,
      dragging: false,
      pointerId: null,
      canDrag: false,
      startX: 0,
      startY: 0,
    };

    fullMapCanvasEl.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation();
      fullDrag.active = true;
      fullDrag.dragging = false;
      fullDrag.pointerId = ev.pointerId;
      fullDrag.startX = ev.clientX;
      fullDrag.startY = ev.clientY;
      fullDrag.canDrag =
        typeof onPanCameraToWorld === "function" &&
        (interactionMode === "camera" || (ev.button === 0 && isDesktopFinePointer(ev)));

      if (interactionMode === "camera") {
        fullDrag.dragging = true;
        try {
          fullMapCanvasEl.setPointerCapture(ev.pointerId);
        } catch {
          // ignore
        }
        handleFullMapCameraPan(ev.clientX, ev.clientY);
      }
    });

    fullMapCanvasEl.addEventListener("pointermove", (ev) => {
      if (!fullDrag.active || ev.pointerId !== fullDrag.pointerId || !fullDrag.canDrag) return;
      ev.stopPropagation();
      if (interactionMode === "camera") {
        handleFullMapCameraPan(ev.clientX, ev.clientY);
        return;
      }
      const totalMove = Math.hypot(ev.clientX - fullDrag.startX, ev.clientY - fullDrag.startY);
      if (!fullDrag.dragging && totalMove > 6) {
        fullDrag.dragging = true;
        try {
          fullMapCanvasEl.setPointerCapture(ev.pointerId);
        } catch {
          // ignore
        }
      }
      if (fullDrag.dragging) {
        handleFullMapCameraPan(ev.clientX, ev.clientY);
      }
    });

    function finishFullMapPointer(ev, cancelled = false) {
      if (!fullDrag.active || ev.pointerId !== fullDrag.pointerId) return;
      ev.stopPropagation();
      const wasDragging = fullDrag.dragging;
      fullDrag.active = false;
      fullDrag.dragging = false;
      fullDrag.pointerId = null;

      if (cancelled) return;
      if (interactionMode === "walk" && !wasDragging) {
        handleFullMapTap(ev.clientX, ev.clientY);
      }
    }

    fullMapCanvasEl.addEventListener("pointerup", (ev) => finishFullMapPointer(ev, false));
    fullMapCanvasEl.addEventListener("pointercancel", (ev) => finishFullMapPointer(ev, true));
  }

  if (fullMapCloseBtnEl) {
    fullMapCloseBtnEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      closeFullMap();
    });
  }

  if (fullMapModalEl) {
    fullMapModalEl.addEventListener("click", (ev) => {
      if (ev.target === fullMapModalEl) {
        closeFullMap();
      }
    });
  }

  window.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && fullMapOpen) {
      ev.stopPropagation();
      closeFullMap();
    }
  });

  const _isCoarsePointer =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches;
  const MINIMAP_FRAME_INTERVAL_MS = _isCoarsePointer ? 55 : 33;

  function update(elapsed) {
    const dt = lastElapsed > 0 ? Math.max(0, Math.min(0.25, elapsed - lastElapsed)) : 0.016;
    lastElapsed = elapsed;
    if ((collapsed && !fullMapOpen) || !ctx) return;

    const now = performance.now();
    if (now - lastDrawMs < MINIMAP_FRAME_INTERVAL_MS) return; // ~18fps mobile / ~30fps desktop to spare WebGL budget
    lastDrawMs = now;

    const bounds = getMapBounds();
    if (!bounds || !bounds.mapRadius) return;

    const snapshot = collectSnapshot();

    // Smooth dynamic zoom & radial glow interpolation while jogging/sprinting
    currentRadarRadius = stepDynamicRadarRadius({
      currentRadius: currentRadarRadius,
      isSprinting: snapshot.isSprinting,
      dt,
      baseRadius: radarRadius,
      sprintRadius: RADAR_SPRINT_RADIUS,
    });
    const glowTarget = snapshot.isSprinting ? 1 : 0;
    const glowAlpha = 1 - Math.exp(-7.0 * dt);
    sprintGlow += (glowTarget - sprintGlow) * glowAlpha;
    if (Math.abs(glowTarget - sprintGlow) < 0.01) sprintGlow = glowTarget;
    canvasEl.classList.toggle("sprinting", sprintGlow > 0.14);

    updateHudBadges(snapshot);

    if (!collapsed) {
      drawLocalRadar(elapsed, bounds, snapshot);
    }
    if (fullMapOpen) {
      drawFullMap(elapsed, bounds, snapshot);
    }
  }

  function setVisible(visible) {
    if (widgetEl) widgetEl.classList.toggle("hidden", !visible);
    if (!visible && fullMapOpen) {
      closeFullMap();
    }
  }

  function setRotateWithCamera(enabled) {
    rotateSync = Boolean(enabled);
  }

  function setLayerFilter(layerKey, enabled) {
    if (!VALID_LAYER_KEYS.has(layerKey)) return;
    layerFilters = { ...layerFilters, [layerKey]: Boolean(enabled) };
    syncLayerFilterUI();
    redrawNow();
  }

  return {
    bakeBaseMap,
    update,
    setVisible,
    openFullMap,
    closeFullMap,
    isFullMapOpen: () => fullMapOpen,
    setRotateWithCamera,
    getLayerFilters: () => ({ ...layerFilters }),
    setLayerFilter,
    getMapTheme: () => mapTheme,
    setMapTheme,
  };
}
