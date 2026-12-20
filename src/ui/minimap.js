import { CENTRAL_PARK_BOUNDS, MAP_WORLD_SIZE, NAV_RES } from "../config/constants.js";
import { SATELLITE_MAP_LABELS } from "./satelliteLabels.js";

/**
 * Local radar visible radius in world units (expands smoothly while jogging/sprinting).
 */
export const RADAR_LOCAL_RADIUS = 12;
export const RADAR_SPRINT_RADIUS = 15.5;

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

// ============================================================================
// HD Vector Blip & GPS Route Renderers (Shared by Radar & Full Map Modal)
// ============================================================================

function drawGpsPolyline(
  targetCtx,
  points,
  { casingColor, coreColor, flowColor, width, elapsed, flowSpeed = 28 }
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
  targetCtx.lineWidth = width * 1.95;
  tracePath();
  targetCtx.stroke();

  // Vibrant GPS core
  targetCtx.strokeStyle = coreColor;
  targetCtx.lineWidth = width;
  tracePath();
  targetCtx.stroke();

  // Subtle animated directional flow pulses moving toward target
  targetCtx.strokeStyle = flowColor;
  targetCtx.lineWidth = Math.max(1, width * 0.48);
  targetCtx.setLineDash([width * 2.1, width * 3.2]);
  targetCtx.lineDashOffset = -(elapsed * flowSpeed);
  tracePath();
  targetCtx.stroke();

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

function drawPlayerBlip(targetCtx, pt, { rotation, scale }) {
  targetCtx.save();
  targetCtx.translate(pt.x, pt.y);
  targetCtx.rotate(rotation);
  targetCtx.scale(scale, scale);

  targetCtx.shadowColor = "rgba(0, 0, 0, 0.65)";
  targetCtx.shadowBlur = 4.5;
  targetCtx.shadowOffsetY = 1.2;

  const grad = targetCtx.createLinearGradient(0, -5, 0, 7);
  grad.addColorStop(0, "#ca8a04");
  grad.addColorStop(0.5, "#facc15");
  grad.addColorStop(1, "#fef9c3");

  targetCtx.fillStyle = grad;
  targetCtx.strokeStyle = "#1c1917";
  targetCtx.lineWidth = 1.35;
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
  targetCtx.strokeStyle = "rgba(255, 255, 255, 0.72)";
  targetCtx.lineWidth = 0.9;
  targetCtx.lineCap = "round";
  targetCtx.beginPath();
  targetCtx.moveTo(0, 4.4);
  targetCtx.lineTo(0, -0.6);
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

  let baseCanvas = null;
  let collapsed = false;
  let fullMapOpen = false;
  let rotateSync = Boolean(rotateWithCamera);
  let lastDrawMs = 0;
  let lastElapsed = 0;
  let currentRadarRadius = radarRadius;
  let sprintGlow = 0;
  let layerFilters = { ...DEFAULT_LAYER_FILTERS };
  let lastSectorText = "";
  let lastDistanceKey = "";

  const fullMapRawLabels = buildFullMapCartographyLabels();
  let cachedFullMapLabels = null;
  let cachedFullMapBoundsKey = "";

  if (toggleBtnEl && widgetEl) {
    toggleBtnEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      collapsed = !collapsed;
      widgetEl.classList.toggle("collapsed", collapsed);
      toggleBtnEl.textContent = collapsed ? "🗺️ Mapa" : "✕";
      toggleBtnEl.title = collapsed ? "Mostrar radar local" : "Ocultar radar";
    });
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
    syncLayerFilterUI();
  }

  function bakeBaseMap() {
    const navData = getNavData ? getNavData() : null;
    if (!navData || !navData.roadGrid) return;

    const off = document.createElement("canvas");
    off.width = BASE_MAP_SIZE;
    off.height = BASE_MAP_SIZE;
    const octx = off.getContext("2d");

    // Deep botanical dark background
    octx.fillStyle = "#0b1e14";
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

    for (let py = 0; py < BASE_MAP_SIZE; py++) {
      const wz = cz + ((py + 0.5) * invBase - 0.5) * span;
      const dz = wz - cz;
      const dz2 = dz * dz;
      const gzRaw = Math.floor((wz - minZ) * invSizeZ);
      const clampedZ = gzRaw < 0 ? 0 : gzRaw > maxIdx ? maxIdx : gzRaw;
      const rowOffset = clampedZ * res;
      const pyOffset = py * BASE_MAP_SIZE;

      for (let px = 0; px < BASE_MAP_SIZE; px++) {
        const wx = cx + ((px + 0.5) * invBase - 0.5) * span;
        const dx = wx - cx;
        const idx4 = (pyOffset + px) * 4;

        if (dx * dx + dz2 > maxR2) {
          data[idx4] = 8;
          data[idx4 + 1] = 22;
          data[idx4 + 2] = 15;
          data[idx4 + 3] = 255;
          continue;
        }

        const gxRaw = Math.floor((wx - minX) * invSizeX);
        const clampedX = gxRaw < 0 ? 0 : gxRaw > maxIdx ? maxIdx : gxRaw;
        const gIdx = rowOffset + clampedX;

        if (roadGrid[gIdx] === 1) {
          // Crisp asphalt with subtle curb highlight along road edges
          const isEdge =
            (clampedX > 0 && roadGrid[gIdx - 1] !== 1) ||
            (clampedX < maxIdx && roadGrid[gIdx + 1] !== 1) ||
            (clampedZ > 0 && roadGrid[gIdx - res] !== 1) ||
            (clampedZ < maxIdx && roadGrid[gIdx + res] !== 1);
          data[idx4] = isEdge ? 72 : 54;
          data[idx4 + 1] = isEdge ? 88 : 69;
          data[idx4 + 2] = isEdge ? 102 : 82;
          data[idx4 + 3] = 255;
        } else if (parkGrid && parkGrid[gIdx] === 1) {
          data[idx4] = 30;
          data[idx4 + 1] = 116;
          data[idx4 + 2] = 58;
          data[idx4 + 3] = 255;
        } else if (obstacleGrid && obstacleGrid[gIdx] === 1) {
          data[idx4] = 58;
          data[idx4 + 1] = 79;
          data[idx4 + 2] = 72;
          data[idx4 + 3] = 255;
        } else {
          data[idx4] = 22;
          data[idx4 + 1] = 58;
          data[idx4 + 2] = 40;
          data[idx4 + 3] = 255;
        }
      }
    }

    octx.putImageData(imgData, 0, 0);

    // Subtle map perimeter ring scaled proportionally to HD base map size
    octx.strokeStyle = "rgba(250, 204, 21, 0.36)";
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
        resolvedDistanceBadgeEl.textContent = `${icon} ${formatted}`;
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

  /**
   * Shared overlay renderer used by both the circular local radar and the full-map modal.
   */
  function renderMapOverlays(
    targetCtx,
    { size, elapsed, projectPoint, projectRawPoint, isRadar, radarYaw, snapshot }
  ) {
    const { pPos, playerYaw, exp, pings, remotes, walkTarget, walkPath, activeMission } = snapshot;
    const s = isRadar ? 1 : 1.28;
    const playerPt = pPos
      ? isRadar
        ? { x: size * 0.5, y: size * 0.5 }
        : projectPoint(pPos.x, pPos.z)
      : null;

    // 0A. Animated GPS route to Active Mission (connects to edge-clamped blip if off-radar)
    if (
      playerPt &&
      layerFilters.mission &&
      activeMission &&
      Number.isFinite(activeMission.x) &&
      Number.isFinite(activeMission.z)
    ) {
      const missionPt = projectPoint(activeMission.x, activeMission.z);
      drawGpsPolyline(targetCtx, [playerPt, missionPt], {
        casingColor: "rgba(8, 18, 13, 0.92)",
        coreColor: "#f97316",
        flowColor: "#fef08a",
        width: isRadar ? 2.5 : 3.3,
        elapsed,
        flowSpeed: 26,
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

    // 6. Local player directional arrow (golden chevron with depth & specular ridge)
    if (playerPt) {
      drawPlayerBlip(targetCtx, playerPt, {
        rotation: (isRadar ? radarYaw : 0) - playerYaw,
        scale: isRadar ? 1.05 : 1.24,
      });
    }
  }

  function drawCardinalBadge(targetCtx, { key, x, y, primary, isRadar }) {
    const r = primary ? (isRadar ? 7.2 : 9.5) : isRadar ? 5.7 : 7.8;
    targetCtx.save();
    targetCtx.fillStyle = primary ? "rgba(10, 26, 18, 0.94)" : "rgba(10, 26, 18, 0.8)";
    targetCtx.strokeStyle = primary
      ? "rgba(250, 204, 21, 0.88)"
      : "rgba(148, 163, 184, 0.52)";
    targetCtx.lineWidth = primary ? (isRadar ? 1.2 : 1.3) : 0.95;
    targetCtx.beginPath();
    targetCtx.arc(x, y, r, 0, Math.PI * 2);
    targetCtx.fill();
    targetCtx.stroke();

    targetCtx.fillStyle = primary ? "#fef08a" : "rgba(226, 232, 240, 0.92)";
    targetCtx.font = primary
      ? `bold ${isRadar ? 9 : 11}px sans-serif`
      : `600 ${isRadar ? 7.6 : 9.2}px sans-serif`;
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

  function drawLocalRadar(elapsed, bounds, snapshot) {
    if (!ctx) return;
    const cx = SIZE * 0.5;
    const cy = SIZE * 0.5;
    const pPos = snapshot.pPos || bounds.mapCenter || { x: 0, z: 0 };
    const radarYaw = rotateSync ? snapshot.cameraYaw : 0;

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
    ctx.fillStyle = "#08160f";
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

    // Subtle GTA-style concentric range ring
    ctx.strokeStyle = "rgba(250, 204, 21, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, SIZE * 0.26, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle camera vision cone always centered on player
    // Points straight UP (-PI/2) when synced with camera; rotates with camera when north-up.
    const coneCenterAngle = -Math.PI / 2 + (radarYaw - snapshot.cameraYaw);
    const coneHalfAngle = 0.46; // ~26 deg half-FOV
    const coneRadius = SIZE * 0.42;
    const coneGrad = ctx.createRadialGradient(cx, cy, 3, cx, cy, coneRadius);
    coneGrad.addColorStop(0, "rgba(250, 204, 21, 0.24)");
    coneGrad.addColorStop(0.65, "rgba(250, 204, 21, 0.08)");
    coneGrad.addColorStop(1, "rgba(250, 204, 21, 0)");
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, coneRadius, coneCenterAngle - coneHalfAngle, coneCenterAngle + coneHalfAngle);
    ctx.closePath();
    ctx.fill();

    // Shared map overlays with magnetic edge clamping on the circular rim
    const clampRadius = SIZE * 0.5 - 8.5;
    renderMapOverlays(ctx, {
      size: SIZE,
      elapsed,
      isRadar: true,
      radarYaw,
      snapshot,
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

    // Subtle vignette around circular rim for polish & icon legibility
    const rimGrad = ctx.createRadialGradient(cx, cy, SIZE * 0.34, cx, cy, SIZE * 0.5);
    rimGrad.addColorStop(0, "rgba(0, 0, 0, 0)");
    rimGrad.addColorStop(1, "rgba(4, 14, 9, 0.42)");
    ctx.fillStyle = rimGrad;
    ctx.fillRect(0, 0, SIZE, SIZE);

    // Dynamic sprint radial gradient ring & speed arcs around radar rim
    drawSprintRadialRing(ctx, {
      cx,
      cy,
      size: SIZE,
      elapsed,
      intensity: sprintGlow,
    });

    // Rotating cardinal badges (N, S, E, O) orbiting the inner radar border
    const cardinals = computeCardinalBadgePositions({
      cx,
      cy,
      orbit: SIZE * 0.5 - 10,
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

    fullCtx.save();
    fullCtx.scale(dpr, dpr);
    fullCtx.imageSmoothingEnabled = true;
    fullCtx.imageSmoothingQuality = "high";
    fullCtx.clearRect(0, 0, FULL_MAP_SIZE, FULL_MAP_SIZE);

    if (baseCanvas) {
      fullCtx.drawImage(baseCanvas, 0, 0, FULL_MAP_SIZE, FULL_MAP_SIZE);
    } else {
      fullCtx.fillStyle = "#0b1e14";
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

  function handleFullMapTap(clientX, clientY) {
    if (!fullMapCanvasEl || typeof onTapWorld !== "function") return;
    const rect = fullMapCanvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = ((clientX - rect.left) / rect.width) * FULL_MAP_SIZE;
    const py = ((clientY - rect.top) / rect.height) * FULL_MAP_SIZE;
    const bounds = getMapBounds();
    const world = minimapPixelToWorld(px, py, {
      mapCenter: bounds.mapCenter,
      mapRadius: bounds.mapRadius,
      size: FULL_MAP_SIZE,
    });
    onTapWorld(world.x, world.z);
    const snapshot = collectSnapshot();
    updateHudBadges(snapshot);
    drawFullMap(lastElapsed, bounds, snapshot);
  }

  // Clicking or tapping the circular radar opens the Full Map modal
  canvasEl.addEventListener("pointerdown", (ev) => {
    ev.stopPropagation();
    if (collapsed) return;
    if (fullMapModalEl) {
      openFullMap();
    } else if (typeof onTapWorld === "function") {
      // Fallback if modal element is absent
      const rect = canvasEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = ((ev.clientX - rect.left) / rect.width) * SIZE;
      const py = ((ev.clientY - rect.top) / rect.height) * SIZE;
      const { mapCenter, mapRadius } = getMapBounds();
      const world = minimapPixelToWorld(px, py, { mapCenter, mapRadius, size: SIZE });
      onTapWorld(world.x, world.z);
    }
  });

  if (fullMapCanvasEl) {
    fullMapCanvasEl.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation();
      handleFullMapTap(ev.clientX, ev.clientY);
    });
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

  function update(elapsed) {
    const dt = lastElapsed > 0 ? Math.max(0, Math.min(0.25, elapsed - lastElapsed)) : 0.016;
    lastElapsed = elapsed;
    if ((collapsed && !fullMapOpen) || !ctx) return;

    const now = performance.now();
    if (now - lastDrawMs < 20) return; // Smooth ~50fps for fluid GPS flow, halos & sprint zoom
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
  };
}
