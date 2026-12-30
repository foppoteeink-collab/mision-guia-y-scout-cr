import * as THREE from "three";

const EDGE_SCROLL_STORAGE_KEY = "escultismocraft_edge_scroll_v1";
export const SATELLITE_MAX_ZOOM = 0.78;
export const STRATEGY_MAX_ZOOM = 1.05;
export const SCOUT_CAM_BUS_MIN_ZOOM = 0.34;
export const MIN_PITCH_DEG = 30;
export const MAX_PITCH_DEG = 88;
export const DEFAULT_STRATEGY_PITCH_DEG = (Math.atan2(14.5, 14) * 180) / Math.PI;

/**
 * Pure soft-edge world pan clamp for vertical / satellite / strategy camera modes.
 * Widens usable rim radius in vertical/high-pitch & satellite views and cushions
 * radial overshoot smoothly so panning near map edges never feels abruptly stuck.
 */
export function computeSoftWorldPanClamp(
  wx,
  wz,
  center,
  radius = 21,
  { viewMode = "strategy", zoom = 0.4, pitchDeg = DEFAULT_STRATEGY_PITCH_DEG } = {}
) {
  if (!center) return { x: wx, z: wz, maxPanR: radius, clamped: false };
  const isSat = viewMode === "satellite";
  const maxZ = isSat ? SATELLITE_MAX_ZOOM : STRATEGY_MAX_ZOOM;
  const zoomT = THREE.MathUtils.clamp((zoom - 0.27) / Math.max(0.1, maxZ - 0.27), 0, 1);
  const pitchT = THREE.MathUtils.clamp(
    ((Number.isFinite(pitchDeg) ? pitchDeg : DEFAULT_STRATEGY_PITCH_DEG) - 45) /
      Math.max(1, MAX_PITCH_DEG - 45),
    0,
    1
  );
  const zoomedOutFactor = isSat ? 0.86 : THREE.MathUtils.lerp(0.45, 0.88, pitchT);
  const maxPanR = radius * THREE.MathUtils.lerp(0.96, zoomedOutFactor, zoomT);
  const softR = maxPanR * 0.9;
  const hardR = maxPanR * 1.04;

  const dx = wx - center.x;
  const dz = wz - center.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= softR || dist <= 1e-5) {
    return { x: wx, z: wz, maxPanR, clamped: false };
  }
  const excess = dist - softR;
  const span = Math.max(1e-4, hardR - softR);
  const easedDist = softR + span * Math.tanh(excess / span);
  const s = easedDist / dist;
  return {
    x: center.x + dx * s,
    z: center.z + dz * s,
    maxPanR,
    clamped: dist > maxPanR,
  };
}

function isCoarsePointerDevice() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  );
}

function loadEdgeScrollPref() {
  try {
    const raw = localStorage.getItem(EDGE_SCROLL_STORAGE_KEY);
    if (raw === "0") return false;
    if (raw === "1") return true;
  } catch {
    // Ignore storage errors in restricted contexts
  }
  // Enabled by default on desktop/mouse devices; off on pure touch devices
  return !isCoarsePointerDevice();
}

function saveEdgeScrollPref(enabled) {
  try {
    localStorage.setItem(EDGE_SCROLL_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage errors
  }
}

/**
 * Pure camera pose calculator for both Isometric Strategy mode and RCT3-inspired Scout Cam mode.
 * Tested deterministically under node:test without WebGL.
 */
export function computeCameraPose({
  viewMode = "strategy",
  cameraMode = "exploration",
  camTarget,
  playerPos,
  currentAzimuth = 0,
  zoom = 0.25,
  isoHorizDist = 14,
  isoHeight = 14.5,
  pitchDeg = null,
  laPeriRiding = false,
  laPeriRideBlend = null,
}) {
  const focus = camTarget || playerPos || { x: 0, y: 0, z: 0 };
  const activeScoutCam = viewMode === "scout_cam" && cameraMode !== "minigame";
  if (activeScoutCam) {
    const p = playerPos || focus;
    const rideT = THREE.MathUtils.clamp(
      typeof laPeriRideBlend === "number" && Number.isFinite(laPeriRideBlend)
        ? laPeriRideBlend
        : laPeriRiding
          ? 1
          : 0,
      0,
      1
    );
    const footScale = THREE.MathUtils.clamp(zoom / 0.25, 0.65, 1.45);
    const footBackDist = 0.58 * footScale;
    const footCamHeight = 0.195 + 0.055 * (footScale - 0.65);

    // Wider, roof-clearing framing proportional to the 1.48x LA PERI bus with anti-clipping min zoom
    const busZoom = Math.max(zoom, SCOUT_CAM_BUS_MIN_ZOOM);
    const busScale = THREE.MathUtils.clamp(busZoom / 0.25, 1.36, 2.35);
    const busBackDist = 1.12 * busScale;
    const busCamHeight = 0.64 + 0.22 * (busScale - 1.36);

    const backDist = THREE.MathUtils.lerp(footBackDist, busBackDist, rideT);
    const camHeight = THREE.MathUtils.lerp(footCamHeight, busCamHeight, rideT);
    const lookAhead = THREE.MathUtils.lerp(3.8, 4.6, rideT);
    const lookY = THREE.MathUtils.lerp(0.19, 0.30, rideT);
    const sinAz = Math.sin(currentAzimuth);
    const cosAz = Math.cos(currentAzimuth);
    // Centered directly behind the avatar or LA PERI bus (no shoulder offset)
    return {
      camX: p.x + sinAz * backDist,
      camY: p.y + camHeight,
      camZ: p.z + cosAz * backDist,
      lookX: p.x - sinAz * lookAhead,
      lookY: p.y + lookY,
      lookZ: p.z - cosAz * lookAhead,
    };
  }
  if (viewMode === "satellite" && pitchDeg === null) {
    // 90° Top-Down vertical overhead view (cenital Google Maps view)
    const sinAz = Math.sin(currentAzimuth);
    const cosAz = Math.cos(currentAzimuth);
    const satZoom = Math.min(zoom, SATELLITE_MAX_ZOOM);
    const altitude = (isoHeight + isoHorizDist * 0.5) * (satZoom / 0.25) * 1.25;
    return {
      camX: focus.x + sinAz * 0.005,
      camY: focus.y + altitude,
      camZ: focus.z + cosAz * 0.005,
      lookX: focus.x,
      lookY: focus.y,
      lookZ: focus.z,
    };
  }
  if (typeof pitchDeg === "number" && Number.isFinite(pitchDeg)) {
    const clampedPitch = THREE.MathUtils.clamp(pitchDeg, MIN_PITCH_DEG, MAX_PITCH_DEG);
    const pitchRad = (clampedPitch * Math.PI) / 180;
    const baseRadius = Math.hypot(isoHorizDist, isoHeight) * zoom;
    const horizDist = Math.max(0.005, baseRadius * Math.cos(pitchRad));
    const height = baseRadius * Math.sin(pitchRad);
    return {
      camX: focus.x + Math.sin(currentAzimuth) * horizDist,
      camY: focus.y + height,
      camZ: focus.z + Math.cos(currentAzimuth) * horizDist,
      lookX: focus.x,
      lookY: focus.y,
      lookZ: focus.z,
    };
  }
  return {
    camX: focus.x + Math.sin(currentAzimuth) * isoHorizDist * zoom,
    camY: focus.y + isoHeight * zoom,
    camZ: focus.z + Math.cos(currentAzimuth) * isoHorizDist * zoom,
    lookX: focus.x,
    lookY: focus.y,
    lookZ: focus.z,
  };
}

/**
 * Scout Cam anti-clipping: marches from the player toward the desired camera XZ over the
 * nav obstacleGrid and returns the fraction (0.3..1) of the player->camera offset that stays
 * clear of walls/buildings (plus a small margin). Pure & allocation-free for node:test.
 */
export function computeScoutCamClearance(
  playerX,
  playerZ,
  camX,
  camZ,
  { obstacleGrid = null, worldToGrid = null, res = 256, margin = 0.1, minFraction = 0.3 } = {}
) {
  if (!obstacleGrid || typeof worldToGrid !== "function") return 1;
  const dx = camX - playerX;
  const dz = camZ - playerZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) return 1;
  const step = 0.03;
  const steps = Math.max(1, Math.ceil(dist / step));
  let sawClear = false;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const g = worldToGrid(playerX + dx * t, playerZ + dz * t);
    const inside = g.gx >= 0 && g.gx < res && g.gz >= 0 && g.gz < res;
    const blocked = inside && obstacleGrid[g.gz * res + g.gx] === 1;
    if (!blocked) {
      sawClear = true;
      continue;
    }
    if (!sawClear) return 1; // player already hugging a wall: don't collapse the camera onto them
    const hitDist = Math.max(0, t * dist - margin);
    return THREE.MathUtils.clamp(hitDist / dist, minFraction, 1);
  }
  return 1;
}

/**
 * Strategy-game camera controller (RollerCoaster Tycoon / Age of Empires feel + Scout Cam + Mobile Touch):
 * - PC Edge-Scroll: hovering near any of the 4 visible viewport edges (or corners) smoothly glides
 *   the camera across the map, pausing automatically over HUD/panels/modals or outside the window.
 * - Universal Drag-Pan: left-click or middle-click drag (PC) and 1-finger drag (Mobile) pan the map
 *   with smooth momentum/inertia.
 * - Rotation & Zoom: right-click drag + Q/E (PC), 2-finger pinch + twist rotation (Mobile).
 * - Scout Cam (V key / button): drops to RCT3 Coaster-Cam behind-the-shoulder walking view.
 * - Smart Follow/Free modes: auto-releases to Free Camera on pan/edge-scroll; Space, 📍 button,
 *   or WASD/Joystick movement smoothly re-engages Scout follow.
 */
export function createStrategyCameraController({
  domElement,
  camTarget,
  getPlayerPos,
  getMapCenter,
  getMapRadius,
  getCurrentAzimuth,
  getTargetAzimuth,
  setTargetAzimuth,
  addTargetAzimuth,
  getCameraZoom,
  setCameraZoom,
  zoomBy,
  onTapWalk,
  isPlayerMoving,
  isUiBlocked,
  onViewModeChanged = null,
  onFollowChanged = null,
  centerBtnEl = null,
  settingsEdgeBtnEl = null,
  scoutCamBtnEl = null,
  satelliteBtnEl = null,
  sidePanelEl = null,
  topHudEl = null,
  bottomHudEl = null,
} = {}) {
  let followPlayer = true;
  let edgeScrollEnabled = loadEdgeScrollPref();
  let cameraMode = "exploration"; // "exploration" | "minigame" | "minigame_scout"
  let viewMode = "strategy"; // "strategy" | "scout_cam" | "satellite"
  const isMinigameMode = () => cameraMode === "minigame" || cameraMode === "minigame_scout";
  let currentPitchDeg = DEFAULT_STRATEGY_PITCH_DEG;
  let targetPitchDeg = DEFAULT_STRATEGY_PITCH_DEG;
  function addTargetPitch(deltaDeg) {
    targetPitchDeg = THREE.MathUtils.clamp(targetPitchDeg + deltaDeg, MIN_PITCH_DEG, MAX_PITCH_DEG);
  }
  let minigameBounds = null;
  let desiredZoomOverride = null;
  let savedExplorationZoom = null;
  let savedExplorationViewMode = null;
  let lastPointerWasTouch = isCoarsePointerDevice();

  // Hold-to-walk live pointer state (left button held on ground without camera drag)
  const holdWalk = {
    pending: false,
    active: false,
    pointerId: null,
    clientX: 0,
    clientY: 0,
    downTime: 0,
  };
  const HOLD_WALK_DELAY_MS = 155;

  // Free-camera desired position & inertial pan velocity (world X/Z)
  const freeTarget = camTarget.clone();
  let velX = 0;
  let velZ = 0;

  // RCT Edge-Scroll live pointer state
  const mouse = {
    x: 0,
    y: 0,
    overCanvas: false,
    inWindow: false,
  };
  let edgeDwellSec = 0;
  let edgeRamp = 0;

  // Subtle translucent edge-scroll visual feedback glow (4 thin overlays around 3D viewport)
  const edgeIndicators = {};
  if (typeof document !== "undefined") {
    const container = document.createElement("div");
    container.id = "edge-scroll-indicators";
    container.className = "edge-scroll-indicators";
    ["top", "bottom", "left", "right"].forEach((dir) => {
      const el = document.createElement("div");
      el.className = `edge-glow edge-glow-${dir}`;
      container.appendChild(el);
      edgeIndicators[dir] = el;
    });
    document.body.appendChild(container);
  }

  function updateEdgeGlowUI(dirX, dirY, strength, bounds) {
    if (!edgeIndicators.top) return;
    const active = strength > 0.02;
    const topOp = active && dirY > 0.15 ? Math.min(1, dirY * strength) : 0;
    const botOp = active && dirY < -0.15 ? Math.min(1, -dirY * strength) : 0;
    const rightOp = active && dirX > 0.15 ? Math.min(1, dirX * strength) : 0;
    const leftOp = active && dirX < -0.15 ? Math.min(1, -dirX * strength) : 0;

    edgeIndicators.top.style.opacity = topOp.toFixed(2);
    edgeIndicators.top.style.top = `${bounds.top}px`;
    edgeIndicators.top.style.left = `${bounds.left}px`;
    edgeIndicators.top.style.width = `${Math.max(0, bounds.right - bounds.left)}px`;

    edgeIndicators.bottom.style.opacity = botOp.toFixed(2);
    edgeIndicators.bottom.style.top = `${Math.max(0, bounds.bottom - 26)}px`;
    edgeIndicators.bottom.style.left = `${bounds.left}px`;
    edgeIndicators.bottom.style.width = `${Math.max(0, bounds.right - bounds.left)}px`;

    edgeIndicators.left.style.opacity = leftOp.toFixed(2);
    edgeIndicators.left.style.top = `${bounds.top}px`;
    edgeIndicators.left.style.left = `${bounds.left}px`;
    edgeIndicators.left.style.height = `${Math.max(0, bounds.bottom - bounds.top)}px`;

    edgeIndicators.right.style.opacity = rightOp.toFixed(2);
    edgeIndicators.right.style.top = `${bounds.top}px`;
    edgeIndicators.right.style.left = `${Math.max(0, bounds.right - 26)}px`;
    edgeIndicators.right.style.height = `${Math.max(0, bounds.bottom - bounds.top)}px`;
  }

  function clearEdgeGlowUI() {
    if (!edgeIndicators.top) return;
    edgeIndicators.top.style.opacity = "0";
    edgeIndicators.bottom.style.opacity = "0";
    edgeIndicators.left.style.opacity = "0";
    edgeIndicators.right.style.opacity = "0";
  }

  function syncCenterButtonUI() {
    if (centerBtnEl) {
      centerBtnEl.classList.toggle("free-cam-active", !followPlayer);
      centerBtnEl.title = followPlayer
        ? "Centrar en mí (Espacio)"
        : "Cámara libre activa — Clic o Espacio para volver a tu Scout";
    }
    if (typeof onFollowChanged === "function") {
      onFollowChanged(followPlayer);
    }
  }

  function syncSettingsButtonUI() {
    if (!settingsEdgeBtnEl) return;
    settingsEdgeBtnEl.textContent = edgeScrollEnabled
      ? "🖱️ Borde RCT: Activado"
      : "🖱️ Borde RCT: Apagado";
    settingsEdgeBtnEl.classList.toggle("sprint-active", edgeScrollEnabled);
  }

  function syncScoutCamButtonUI() {
    if (!scoutCamBtnEl) return;
    const active = viewMode === "scout_cam" && cameraMode !== "minigame";
    scoutCamBtnEl.classList.toggle("cam-active", active);
    scoutCamBtnEl.textContent = active ? "🗺️ Vista Mapa" : "🎥 Scout Cam";
  }

  function syncSatelliteButtonUI() {
    if (!satelliteBtnEl) return;
    const active = viewMode === "satellite" && !isMinigameMode();
    satelliteBtnEl.classList.toggle("cam-active", active);
    satelliteBtnEl.textContent = active ? "📐 Vista 3D" : "🛰️ Satelital";
  }

  function setViewMode(nextMode) {
    if (isMinigameMode()) {
      return cameraMode === "minigame_scout" ? "scout_cam" : "strategy";
    }
    const targetMode = nextMode === "scout_cam" ? "scout_cam" : nextMode === "satellite" ? "satellite" : "strategy";
    if (viewMode === targetMode) return viewMode;
    viewMode = targetMode;
    if (viewMode === "satellite") {
      targetPitchDeg = MAX_PITCH_DEG;
    } else if (viewMode === "strategy" && targetPitchDeg > 80) {
      targetPitchDeg = DEFAULT_STRATEGY_PITCH_DEG;
    }
    if (viewMode === "scout_cam") {
      focusOnPlayer({ snap: false });
    } else if (
      viewMode === "satellite" &&
      typeof getCameraZoom === "function" &&
      typeof setCameraZoom === "function"
    ) {
      const currZ = getCameraZoom();
      if (currZ > SATELLITE_MAX_ZOOM) {
        setCameraZoom(SATELLITE_MAX_ZOOM);
      }
    }
    syncScoutCamButtonUI();
    syncSatelliteButtonUI();
    if (typeof onViewModeChanged === "function") {
      onViewModeChanged(viewMode);
    }
    return viewMode;
  }

  function toggleViewMode() {
    if (isMinigameMode()) return cameraMode === "minigame_scout" ? "scout_cam" : "strategy";
    return setViewMode(viewMode === "scout_cam" ? "strategy" : "scout_cam");
  }

  function toggleSatelliteView() {
    if (isMinigameMode()) return cameraMode === "minigame_scout" ? "scout_cam" : "strategy";
    return setViewMode(viewMode === "satellite" ? "strategy" : "satellite");
  }

  function clampToWorldBounds(vec) {
    const center = typeof getMapCenter === "function" ? getMapCenter() : null;
    const radius = typeof getMapRadius === "function" ? getMapRadius() : 21;
    if (!center) return;
    const z = typeof getCameraZoom === "function" ? getCameraZoom() : 0.4;
    const res = computeSoftWorldPanClamp(vec.x, vec.z, center, radius, {
      viewMode,
      zoom: z,
      pitchDeg: currentPitchDeg,
    });
    vec.x = res.x;
    vec.z = res.z;
    // Damp only outward radial inertia at the soft edge while preserving smooth tangential sliding
    if (res.clamped && (Math.abs(velX) > 1e-4 || Math.abs(velZ) > 1e-4)) {
      const dx = vec.x - center.x;
      const dz = vec.z - center.z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-5) {
        const nx = dx / len;
        const nz = dz / len;
        const outward = velX * nx + velZ * nz;
        if (outward > 0) {
          velX -= nx * outward;
          velZ -= nz * outward;
        }
      }
    }
  }

  function clampToMinigameBounds(vec) {
    if (!isMinigameMode()) return;
    const b = minigameBounds;
    if (!b) {
      const p = typeof getPlayerPos === "function" ? getPlayerPos() : null;
      if (p) {
        vec.x = p.x;
        vec.z = p.z;
      }
      return;
    }
    if (typeof b.minX === "number" && typeof b.maxX === "number") {
      vec.x = THREE.MathUtils.clamp(vec.x, Math.min(b.minX, b.maxX), Math.max(b.minX, b.maxX));
    }
    if (typeof b.minZ === "number" && typeof b.maxZ === "number") {
      vec.z = THREE.MathUtils.clamp(vec.z, Math.min(b.minZ, b.maxZ), Math.max(b.minZ, b.maxZ));
    }
    if (b.min && b.max) {
      if (typeof b.min.x === "number" && typeof b.max.x === "number") {
        vec.x = THREE.MathUtils.clamp(vec.x, Math.min(b.min.x, b.max.x), Math.max(b.min.x, b.max.x));
      }
      if (typeof b.min.z === "number" && typeof b.max.z === "number") {
        vec.z = THREE.MathUtils.clamp(vec.z, Math.min(b.min.z, b.max.z), Math.max(b.min.z, b.max.z));
      }
    }
    if (typeof b.radius === "number" && b.radius >= 0) {
      const c = b.center || (typeof b.x === "number" && typeof b.z === "number" ? b : getPlayerPos?.());
      if (c) {
        const dx = vec.x - c.x;
        const dz = vec.z - c.z;
        const dist = Math.hypot(dx, dz);
        if (dist > b.radius && dist > 1e-5) {
          const s = b.radius / dist;
          vec.x = c.x + dx * s;
          vec.z = c.z + dz * s;
        } else if (b.radius === 0) {
          vec.x = c.x;
          vec.z = c.z;
        }
      }
    }
  }

  function clampTargetBounds(vec) {
    clampToWorldBounds(vec);
    clampToMinigameBounds(vec);
  }

  function isPanLocked() {
    if (!isMinigameMode()) return false;
    if (cameraMode === "minigame_scout") return true;
    if (!minigameBounds) return true;
    if (minigameBounds.lockPan === true || minigameBounds.radius === 0) return true;
    return false;
  }

  function isRotationLocked() {
    if (!isMinigameMode() || !minigameBounds) return false;
    if (minigameBounds.lockRotation === true) return true;
    if (typeof minigameBounds.azimuth === "number" && minigameBounds.allowRotation !== true) return true;
    return false;
  }

  function clampZoomForMode(nextZoom) {
    const modeMaxZoom =
      viewMode === "satellite" && !isMinigameMode() ? SATELLITE_MAX_ZOOM : STRATEGY_MAX_ZOOM;
    let z = THREE.MathUtils.clamp(nextZoom, 0.12, modeMaxZoom);
    if (isMinigameMode() && minigameBounds) {
      if (minigameBounds.lockZoom === true && typeof minigameBounds.zoom === "number") {
        return THREE.MathUtils.clamp(minigameBounds.zoom, 0.12, STRATEGY_MAX_ZOOM);
      }
      const minZ = typeof minigameBounds.minZoom === "number" ? minigameBounds.minZoom : 0.12;
      const maxZ = typeof minigameBounds.maxZoom === "number" ? minigameBounds.maxZoom : STRATEGY_MAX_ZOOM;
      z = THREE.MathUtils.clamp(z, minZ, maxZ);
    }
    return z;
  }

  function cancelHoldWalk() {
    holdWalk.pending = false;
    holdWalk.active = false;
    holdWalk.pointerId = null;
  }

  function enterFreeCamera() {
    if (isPanLocked() || viewMode === "scout_cam") return;
    if (followPlayer) {
      followPlayer = false;
      freeTarget.copy(camTarget);
      clampTargetBounds(freeTarget);
      syncCenterButtonUI();
    }
  }

  function panCameraToWorld(wx, wz) {
    if (isPanLocked()) return;
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return;
    if (viewMode === "satellite") {
      targetPitchDeg = MAX_PITCH_DEG;
    } else if (viewMode === "strategy" && targetPitchDeg > 80) {
      targetPitchDeg = DEFAULT_STRATEGY_PITCH_DEG;
    }
    if (viewMode === "scout_cam") {
      setViewMode("strategy");
    }
    const wasFollowing = followPlayer;
    followPlayer = false;
    velX = 0;
    velZ = 0;
    edgeDwellSec = 0;
    edgeRamp = 0;
    clearEdgeGlowUI();
    freeTarget.x = wx;
    freeTarget.z = wz;
    clampTargetBounds(freeTarget);
    if (wasFollowing) {
      syncCenterButtonUI();
    }
  }

  function panCameraByWorldDelta(dx, dz) {
    if (isPanLocked()) return;
    if (!Number.isFinite(dx) || !Number.isFinite(dz)) return;
    if (viewMode === "satellite") {
      targetPitchDeg = MAX_PITCH_DEG;
    } else if (viewMode === "strategy" && targetPitchDeg > 80) {
      targetPitchDeg = DEFAULT_STRATEGY_PITCH_DEG;
    }
    if (viewMode === "scout_cam") {
      setViewMode("strategy");
    }
    const wasFollowing = followPlayer;
    if (followPlayer) {
      followPlayer = false;
      freeTarget.copy(camTarget);
    }
    velX = 0;
    velZ = 0;
    edgeDwellSec = 0;
    edgeRamp = 0;
    clearEdgeGlowUI();
    freeTarget.x += dx;
    freeTarget.z += dz;
    clampTargetBounds(freeTarget);
    if (wasFollowing) {
      syncCenterButtonUI();
    }
  }

  function focusOnPlayer({ snap = false } = {}) {
    followPlayer = true;
    velX = 0;
    velZ = 0;
    edgeDwellSec = 0;
    edgeRamp = 0;
    clearEdgeGlowUI();
    const p = typeof getPlayerPos === "function" ? getPlayerPos() : null;
    if (p) {
      freeTarget.copy(p);
      clampTargetBounds(freeTarget);
      if (snap) {
        camTarget.copy(freeTarget);
      }
    }
    syncCenterButtonUI();
  }

  function setCameraMode(mode, bounds = null) {
    const nextMode = mode === "minigame" ? "minigame" : "exploration";
    const wasMinigame = isMinigameMode();

    edgeDwellSec = 0;
    edgeRamp = 0;
    velX = 0;
    velZ = 0;
    clearEdgeGlowUI();
    cancelHoldWalk();

    if (nextMode === "minigame") {
      if (!wasMinigame && typeof getCameraZoom === "function") {
        savedExplorationZoom = getCameraZoom();
      }
      const lockScoutCam = Boolean(bounds && bounds.lockViewMode === "scout_cam");
      if (lockScoutCam) {
        if (savedExplorationViewMode === null) {
          savedExplorationViewMode = viewMode;
        }
        viewMode = "scout_cam";
        cameraMode = "minigame_scout";
      } else {
        cameraMode = "minigame";
      }
      minigameBounds = bounds ? { ...bounds } : null;

      if (minigameBounds && typeof minigameBounds.zoom === "number") {
        desiredZoomOverride = clampZoomForMode(minigameBounds.zoom);
      } else {
        desiredZoomOverride = null;
      }

      if (
        minigameBounds &&
        typeof minigameBounds.azimuth === "number" &&
        typeof setTargetAzimuth === "function"
      ) {
        const currAz =
          typeof getTargetAzimuth === "function"
            ? getTargetAzimuth()
            : typeof getCurrentAzimuth === "function"
              ? getCurrentAzimuth()
              : 0;
        let diff = (minigameBounds.azimuth - currAz + Math.PI) % (Math.PI * 2);
        if (diff < 0) diff += Math.PI * 2;
        diff -= Math.PI;
        setTargetAzimuth(currAz + diff);
      }

      const fixedFocus =
        !lockScoutCam &&
        minigameBounds &&
        (minigameBounds.target || (minigameBounds.focusCenter && minigameBounds.center));
      if (fixedFocus) {
        followPlayer = false;
        freeTarget.x = fixedFocus.x;
        freeTarget.z = fixedFocus.z;
        if (typeof fixedFocus.y === "number") freeTarget.y = fixedFocus.y;
        clampTargetBounds(freeTarget);
      } else {
        followPlayer = true;
        const p = typeof getPlayerPos === "function" ? getPlayerPos() : null;
        if (p) freeTarget.copy(p);
        clampTargetBounds(freeTarget);
      }
      if (minigameBounds && minigameBounds.snap) {
        camTarget.copy(freeTarget);
      } else {
        clampTargetBounds(camTarget);
      }
      if (lockScoutCam && typeof onViewModeChanged === "function") {
        onViewModeChanged("scout_cam", { silent: true });
      }
    } else {
      const snapBack = Boolean(bounds && bounds.snap);
      cameraMode = "exploration";
      minigameBounds = null;
      if (savedExplorationViewMode !== null) {
        viewMode = savedExplorationViewMode;
        savedExplorationViewMode = null;
        if (viewMode === "satellite") {
          targetPitchDeg = MAX_PITCH_DEG;
        } else if (viewMode === "strategy" && targetPitchDeg > 80) {
          targetPitchDeg = DEFAULT_STRATEGY_PITCH_DEG;
        }
        if (typeof onViewModeChanged === "function") {
          onViewModeChanged(viewMode, { silent: true });
        }
      }
      if (savedExplorationZoom !== null) {
        desiredZoomOverride = THREE.MathUtils.clamp(savedExplorationZoom, 0.12, 2.2);
        savedExplorationZoom = null;
      } else {
        desiredZoomOverride = null;
      }
      focusOnPlayer({ snap: snapBack });
    }
    syncCenterButtonUI();
    syncScoutCamButtonUI();
    syncSatelliteButtonUI();
  }

  function setEdgeScrollEnabled(enabled) {
    edgeScrollEnabled = Boolean(enabled);
    saveEdgeScrollPref(edgeScrollEnabled);
    if (!edgeScrollEnabled) {
      edgeDwellSec = 0;
      edgeRamp = 0;
      clearEdgeGlowUI();
    }
    syncSettingsButtonUI();
  }

  function toggleEdgeScroll() {
    setEdgeScrollEnabled(!edgeScrollEnabled);
    return edgeScrollEnabled;
  }

  // Convert screen-space pan delta (right, up) into camera-relative world XZ movement
  function applyScreenPan(screenRight, screenUp) {
    if (isPanLocked()) return;
    const az = typeof getCurrentAzimuth === "function" ? getCurrentAzimuth() : 0;
    const fwdX = -Math.sin(az);
    const fwdZ = -Math.cos(az);
    const rightX = Math.cos(az);
    const rightZ = -Math.sin(az);

    freeTarget.x += screenRight * rightX + screenUp * fwdX;
    freeTarget.z += screenRight * rightZ + screenUp * fwdZ;
    clampTargetBounds(freeTarget);
  }

  // Compute the unobstructed 3D viewport rect (between top HUD, bottom HUD, and open side panel)
  function getPlayableViewportRect() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let top = 0;
    let bottom = vh;
    let left = 0;
    let right = vw;

    if (topHudEl) {
      const r = topHudEl.getBoundingClientRect();
      if (r.height > 0 && r.bottom < vh * 0.35) {
        top = Math.max(top, Math.round(r.bottom));
      }
    }
    if (bottomHudEl) {
      const r = bottomHudEl.getBoundingClientRect();
      if (r.height > 0 && r.top > vh * 0.65) {
        bottom = Math.min(bottom, Math.round(r.top));
      }
    }
    if (sidePanelEl && !sidePanelEl.classList.contains("collapsed")) {
      const r = sidePanelEl.getBoundingClientRect();
      // Only treat as right-edge blocker on desktop side-docked layout
      if (r.width > 0 && r.left > vw * 0.45 && r.height > vh * 0.45) {
        right = Math.min(right, Math.round(r.left));
      }
    }
    return { left, right, top, bottom };
  }

  // --- POINTER EVENTS (LEFT/MIDDLE DRAG PAN, RIGHT DRAG ROTATE, HOLD-TO-WALK, SHORT TAP WALK) ---
  let dragState = {
    active: false,
    pointerId: null,
    pointerType: "mouse",
    button: 0,
    mode: "none", // "pan" | "rotate" | "holdwalk" | "none"
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    dragged: false,
  };
  let activeTouchCount = 0;
  let suppressNextTap = false;

  domElement.addEventListener("contextmenu", (e) => e.preventDefault());

  domElement.addEventListener("pointerdown", (e) => {
    // Allow left (0), middle (1), right (2)
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    lastPointerWasTouch = e.pointerType === "touch";

    if (e.pointerType === "touch") {
      activeTouchCount++;
      if (activeTouchCount > 1) {
        // Second finger down -> switch cleanly to 2-finger pinch/rotate, cancel 1-finger pan/tap/hold
        dragState.active = false;
        cancelHoldWalk();
        suppressNextTap = true;
        return;
      }
    }

    if (e.button === 1) {
      e.preventDefault(); // Prevent browser autoscroll icon on middle-click pan
    }

    const now = performance.now();
    dragState = {
      active: true,
      pointerId: e.pointerId,
      pointerType: e.pointerType || "mouse",
      button: e.button,
      mode: e.button === 2 ? "rotate" : e.button === 1 ? "pan" : "none",
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTime: now,
      dragged: false,
    };

    cancelHoldWalk();

    if (dragState.mode === "pan") {
      velX = 0;
      velZ = 0;
    }
  });

  // Track mouse globally so leaving window pauses edge-scroll
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") {
      lastPointerWasTouch = false;
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.inWindow = true;
      mouse.overCanvas = true;
    } else if (e.pointerType === "touch") {
      lastPointerWasTouch = true;
    }

    if (!dragState.active || e.pointerId !== dragState.pointerId) return;
    if (dragState.pointerType === "touch" && activeTouchCount > 1) return;

    const now = performance.now();
    const stepDt = Math.max(0.008, (now - dragState.lastTime) / 1000);
    const dx = e.clientX - dragState.lastX;
    const dy = e.clientY - dragState.lastY;
    const totalMove = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
    const threshold = dragState.pointerType === "touch" ? 8 : 4;

    if (dragState.mode === "none") {
      if (totalMove >= threshold) {
        if (viewMode === "satellite") {
      targetPitchDeg = MAX_PITCH_DEG;
    } else if (viewMode === "strategy" && targetPitchDeg > 80) {
      targetPitchDeg = DEFAULT_STRATEGY_PITCH_DEG;
    }
    if (viewMode === "scout_cam") {
          dragState.mode = "rotate";
        } else if (isPanLocked()) {
          dragState.mode = "none";
        } else {
          dragState.mode = "pan";
          velX = 0;
          velZ = 0;
        }
      }
    }

    if (dragState.mode === "rotate") {
      dragState.dragged = true;
      if (!isRotationLocked() && typeof addTargetAzimuth === "function") {
        addTargetAzimuth(-dx * 0.0075);
      }
      if (viewMode !== "scout_cam" && !isMinigameMode()) {
        addTargetPitch(dy * 0.22);
      }
    } else if (dragState.mode === "pan") {
      dragState.dragged = true;
      if (!isPanLocked()) {
        enterFreeCamera();
        const zoom = typeof getCameraZoom === "function" ? getCameraZoom() : 0.4;
        // Scale pixel drag to world ground units for authentic 1:1 Google Maps drag feel
        const worldPerPx = (0.015 * Math.max(0.18, zoom) * 900) / Math.max(480, window.innerHeight);
        const prevX = freeTarget.x;
        const prevZ = freeTarget.z;
        applyScreenPan(-dx * worldPerPx, dy * worldPerPx);

        // Blend inertial velocity for smooth settle on release
        const instVx = (freeTarget.x - prevX) / stepDt;
        const instVz = (freeTarget.z - prevZ) / stepDt;
        velX = THREE.MathUtils.lerp(velX, THREE.MathUtils.clamp(instVx, -12, 12), 0.35);
        velZ = THREE.MathUtils.lerp(velZ, THREE.MathUtils.clamp(instVz, -12, 12), 0.35);
      }
    }

    dragState.lastX = e.clientX;
    dragState.lastY = e.clientY;
    dragState.lastTime = now;
  });

  window.addEventListener("pointerup", (e) => {
    if (e.pointerType === "touch") {
      activeTouchCount = Math.max(0, activeTouchCount - 1);
      if (activeTouchCount === 0 && suppressNextTap) {
        suppressNextTap = false;
        dragState.active = false;
        return;
      }
    }

    if (!dragState.active || e.pointerId !== dragState.pointerId) return;

    const wasShortLeftTap =
      dragState.button === 0 &&
      !dragState.dragged &&
      !suppressNextTap &&
      e.target === domElement;
    dragState.active = false;

    if (wasShortLeftTap && typeof onTapWalk === "function") {
      onTapWalk(e.clientX, e.clientY);
    }
  });

  window.addEventListener("pointercancel", (e) => {
    if (e.pointerType === "touch") {
      activeTouchCount = Math.max(0, activeTouchCount - 1);
    }
    dragState.active = false;
    cancelHoldWalk();
  });

  document.addEventListener("mouseleave", () => {
    mouse.inWindow = false;
    mouse.overCanvas = false;
    edgeDwellSec = 0;
    edgeRamp = 0;
    clearEdgeGlowUI();
  });

  window.addEventListener("blur", () => {
    mouse.inWindow = false;
    mouse.overCanvas = false;
    dragState.active = false;
    cancelHoldWalk();
    edgeDwellSec = 0;
    edgeRamp = 0;
    clearEdgeGlowUI();
  });

  // --- MOBILE 2-FINGER PINCH-TO-ZOOM + 2-FINGER TWIST ROTATION ---
  let lastPinchDist = null;
  let lastPinchAngle = null;

  domElement.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        suppressNextTap = true;
        dragState.active = false;
        cancelHoldWalk();

        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);

        if (lastPinchDist !== null && Math.abs(dist - lastPinchDist) > 1.8) {
          const factor = dist > lastPinchDist ? 0.965 : 1.036;
          if (typeof zoomBy === "function") {
            desiredZoomOverride = null;
            zoomBy(factor);
          }
        }
        if (!isRotationLocked() && lastPinchAngle !== null && typeof addTargetAzimuth === "function") {
          let dAng = angle - lastPinchAngle;
          while (dAng > Math.PI) dAng -= Math.PI * 2;
          while (dAng < -Math.PI) dAng += Math.PI * 2;
          if (Math.abs(dAng) > 0.004 && Math.abs(dAng) < 0.45) {
            addTargetAzimuth(dAng * 0.9);
          }
        }
        lastPinchDist = dist;
        lastPinchAngle = angle;
      }
    },
    { passive: false }
  );

  domElement.addEventListener("touchend", (e) => {
    if (e.touches.length < 2) {
      lastPinchDist = null;
      lastPinchAngle = null;
    }
    if (e.touches.length === 0) {
      activeTouchCount = 0;
    }
  });

  // --- MOUSE WHEEL ZOOM ---
  domElement.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (e.shiftKey && viewMode !== "scout_cam" && !isMinigameMode()) {
        addTargetPitch(e.deltaY > 0 ? 4 : -4);
        return;
      }
      if (typeof zoomBy === "function") {
        desiredZoomOverride = null;
        zoomBy(e.deltaY > 0 ? 1.08 : 0.92);
      }
    },
    { passive: false }
  );

  // --- BUTTONS & KEYBOARD (SPACE = SNAP BACK TO SCOUT) ---
  if (centerBtnEl) {
    centerBtnEl.addEventListener("click", () => {
      focusOnPlayer({ snap: false });
    });
  }

  if (settingsEdgeBtnEl) {
    settingsEdgeBtnEl.addEventListener("click", () => {
      toggleEdgeScroll();
    });
  }

  if (scoutCamBtnEl) {
    scoutCamBtnEl.addEventListener("click", () => {
      toggleViewMode();
    });
  }

  if (satelliteBtnEl) {
    satelliteBtnEl.addEventListener("click", () => {
      toggleSatelliteView();
    });
  }

  window.addEventListener("keydown", (e) => {
    const tag = document.activeElement ? document.activeElement.tagName : "";
    if (["INPUT", "SELECT", "TEXTAREA"].includes(tag)) return;
    if (e.code === "Space") {
      if (isMinigameMode()) return;
      if (typeof isUiBlocked === "function" && isUiBlocked()) return;
      e.preventDefault();
      focusOnPlayer({ snap: false });
    } else if (e.code === "KeyV") {
      if (isMinigameMode()) return;
      if (typeof isUiBlocked === "function" && isUiBlocked()) return;
      e.preventDefault();
      toggleViewMode();
    } else if (e.code === "KeyM") {
      if (isMinigameMode()) return;
      if (typeof isUiBlocked === "function" && isUiBlocked()) return;
      e.preventDefault();
      toggleSatelliteView();
    }
  });

  syncCenterButtonUI();
  syncSettingsButtonUI();
  syncScoutCamButtonUI();
  syncSatelliteButtonUI();

  // --- PER-FRAME UPDATE (RCT EDGE-SCROLL + INERTIA + EXPONENTIAL FOLLOW/FREE LERP) ---
  function update(dt) {
    const blocked = typeof isUiBlocked === "function" ? isUiBlocked() : false;

    // Promote left-click hold on ground to continuous hold-to-walk once dwell threshold passes
    if (
      holdWalk.pending &&
      dragState.active &&
      dragState.mode === "none" &&
      !blocked &&
      performance.now() - holdWalk.downTime >= HOLD_WALK_DELAY_MS
    ) {
      holdWalk.pending = false;
      holdWalk.active = true;
      dragState.mode = "holdwalk";
    } else if (blocked && (holdWalk.pending || holdWalk.active)) {
      cancelHoldWalk();
    }

    const playerWalking = typeof isPlayerMoving === "function" ? isPlayerMoving() : false;
    const activelyPanning = dragState.active && dragState.mode === "pan";
    const hasFixedMinigameFocus =
      cameraMode === "minigame" &&
      minigameBounds &&
      Boolean(minigameBounds.target || (minigameBounds.focusCenter && minigameBounds.center));

    // Automatically re-engage smooth player follow whenever the Scout walks (unless actively dragging pan or fixed arena camera)
    if (playerWalking && !followPlayer && !activelyPanning && !hasFixedMinigameFocus) {
      followPlayer = true;
      velX = 0;
      velZ = 0;
      syncCenterButtonUI();
    }

    // Smoothly interpolate verticality (pitch)
    currentPitchDeg = THREE.MathUtils.lerp(currentPitchDeg, targetPitchDeg, 1 - Math.exp(-10.0 * dt));

    // Smoothly animate optimal zoom override when set by setCameraMode, and enforce minigame zoom bounds
    if (typeof getCameraZoom === "function" && typeof setCameraZoom === "function") {
      if (desiredZoomOverride !== null) {
        const currZ = getCameraZoom();
        const targetZ = clampZoomForMode(desiredZoomOverride);
        const nextZ = THREE.MathUtils.lerp(currZ, targetZ, 1 - Math.exp(-9.0 * dt));
        setCameraZoom(nextZ);
        if (Math.abs(nextZ - targetZ) < 0.003) {
          setCameraZoom(targetZ);
          if (cameraMode === "exploration") desiredZoomOverride = null;
        }
      } else if (isMinigameMode() || viewMode === "satellite") {
        const currZ = getCameraZoom();
        const clampedZ = clampZoomForMode(currZ);
        if (Math.abs(clampedZ - currZ) > 0.0005) {
          setCameraZoom(clampedZ);
        }
      }
    }

    // 1) RollerCoaster Tycoon Edge-Scroll (disabled while player is walking, on touch/mobile, or in minigame mode)
    let edgeX = 0;
    let edgeY = 0;
    let bounds = null;
    const allowEdgeScroll =
      edgeScrollEnabled &&
      cameraMode === "exploration" &&
      viewMode !== "scout_cam" &&
      !playerWalking &&
      !lastPointerWasTouch &&
      !isCoarsePointerDevice() &&
      mouse.inWindow &&
      !dragState.active &&
      !blocked;

    if (allowEdgeScroll) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 48;

      if (mouse.x < margin) {
        edgeX -= 0.22 + 0.78 * (1 - Math.max(0, mouse.x) / margin);
      } else if (mouse.x > vw - margin) {
        edgeX += 0.22 + 0.78 * (1 - Math.max(0, vw - mouse.x) / margin);
      }

      if (mouse.y < margin) {
        edgeY += 0.22 + 0.78 * (1 - Math.max(0, mouse.y) / margin);
      } else if (mouse.y > vh - margin) {
        edgeY -= 0.22 + 0.78 * (1 - Math.max(0, vh - mouse.y) / margin);
      }
      bounds = { left: 0, right: vw, top: 0, bottom: vh };
    }

    const edgeMag = Math.hypot(edgeX, edgeY);
    if (edgeMag > 0.01) {
      edgeDwellSec += dt;
      // Tiny 130ms dwell + gentle ease-in ramp so cursor motion never feels jumpy
      if (edgeDwellSec >= 0.13) {
        edgeRamp = Math.min(1, edgeRamp + dt * 2.8);
        const normX = edgeX / Math.max(1, edgeMag);
        const normY = edgeY / Math.max(1, edgeMag);
        const zoom = typeof getCameraZoom === "function" ? getCameraZoom() : 0.4;
        // Smooth RollerCoaster Tycoon cruise speed calibrated for El Bosque's 700m scale
        const panSpeed = (1.6 + 5.2 * Math.max(0.15, zoom)) * Math.min(1, edgeMag) * edgeRamp;

        enterFreeCamera();
        velX = 0;
        velZ = 0;
        applyScreenPan(normX * panSpeed * dt, normY * panSpeed * dt);
        updateEdgeGlowUI(normX, normY, edgeRamp, bounds);
      }
    } else {
      edgeDwellSec = 0;
      if (edgeRamp > 0) {
        edgeRamp = Math.max(0, edgeRamp - dt * 8);
        if (edgeRamp <= 0.01) clearEdgeGlowUI();
      }
    }

    // 2) Smooth inertial glide after mouse/touch drag release
    if (
      !followPlayer &&
      !isPanLocked() &&
      !dragState.active &&
      (Math.abs(velX) > 0.02 || Math.abs(velZ) > 0.02)
    ) {
      freeTarget.x += velX * dt;
      freeTarget.z += velZ * dt;
      clampTargetBounds(freeTarget);
      const damping = Math.exp(-9.5 * dt);
      velX *= damping;
      velZ *= damping;
    }

    // 3) Exponentially smooth camTarget depending on Follow vs Free mode, strictly clamped to bounds
    const playerPos = typeof getPlayerPos === "function" ? getPlayerPos() : null;
    if (followPlayer && playerPos) {
      freeTarget.copy(playerPos);
      clampTargetBounds(freeTarget);
      const followAlpha = 1 - Math.exp(-8.5 * dt);
      camTarget.lerp(freeTarget, followAlpha);
      if (!isMinigameMode()) {
        clampToWorldBounds(camTarget);
      } else {
        clampTargetBounds(camTarget);
      }
    } else {
      if (playerPos) {
        freeTarget.y = playerPos.y;
      }
      clampTargetBounds(freeTarget);
      const freeAlpha = 1 - Math.exp(-11.0 * dt);
      camTarget.lerp(freeTarget, freeAlpha);
      if (!isMinigameMode()) {
        clampToWorldBounds(camTarget);
      } else {
        clampTargetBounds(camTarget);
      }
    }
  }

  return {
    update,
    focusOnPlayer,
    enterFreeCamera,
    panCameraToWorld,
    panCameraByWorldDelta,
    getFocusTarget: () => (followPlayer ? camTarget : freeTarget),
    setCameraMode,
    getCameraMode: () => cameraMode,
    isRotationLocked,
    clampZoomForMode,
    isHoldWalking: () => holdWalk.active && !(typeof isUiBlocked === "function" && isUiBlocked()),
    getHoldPointer: () => ({ x: holdWalk.clientX, y: holdWalk.clientY }),
    cancelHoldWalk,
    isFollowingPlayer: () => followPlayer,
    isEdgeScrollEnabled: () => edgeScrollEnabled,
    setEdgeScrollEnabled,
    toggleEdgeScroll,
    getViewMode: () => {
      if (cameraMode === "minigame_scout") return "scout_cam";
      if (cameraMode === "minigame") return "strategy";
      return viewMode;
    },
    setViewMode,
    toggleViewMode,
    toggleSatelliteView,
    isSatelliteView: () => viewMode === "satellite",
    getPitchDeg: () => currentPitchDeg,
    setPitchDeg: (deg) => {
      targetPitchDeg = THREE.MathUtils.clamp(deg, MIN_PITCH_DEG, MAX_PITCH_DEG);
    },
    addTargetPitch,
  };
}
