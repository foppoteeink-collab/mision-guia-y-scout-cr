import * as THREE from "three";
import { WALK_SPEED, SPRINT_SPEED, BIKE_SPEED, NAV_RES } from "../config/constants.js";
import { DEFAULT_AZIMUTH, ISO_HORIZ_DIST, ISO_HEIGHT } from "../world/sceneSetup.js";
import { createStrategyCameraController } from "../world/cameraController.js";
import { applyTimeOfDay, neighborhoodWalkers } from "../world/livingWorld.js";
import { BOT_COLLISION_RADIUS, resolvePlayerBotCollision } from "../world/pedestrians.js";
import { getTreeColliders, resolvePlayerTreeCollision } from "../world/costaRicanFlora.js";
import {
  getPlayableBoundaryRadius,
  isInBoulevardMedian,
  isInSouthCommercialSolidWall,
  isInTiribiWaterwayBlocked,
} from "../world/geometry.js";
import { resolvePlayerVehicleCollision } from "../world/trafficPlan.js";
import { createPathGuide } from "./pathGuide.js";
import {
  resolveBikeStateTransition,
  resolveLocomotionProfile,
} from "./bikeState.js";
import {
  computeCornerSpeedScale,
  computePurePursuitTarget,
  getRoutingSteeringParams,
  hasSafeLineOfSight,
  smoothSmartPath,
} from "./pathSteering.js";
import {
  scene, camera, renderer, camTarget, cameraState, rt, destRing, playerPos, playerGroup,
  playerMoveTarget, mapCenter, mapSize, peerActors, nav,
  isWalkable, getWalkableGroundY, findNearestWalkable, findWalkablePath, getPathSurfaceCost,
  worldToNavGrid, isInAnyPark,
} from "../state/runtime.js";
import {
  showMapToast, markersLayer, compassDialEl, sidePanel, sidePanelCloseBtn, togglePanelBtn,
  setTogglePanelBtnState, settingsEdgeScrollBtn, toggleSprintBtn, toggleBikeBtn,
} from "../ui/domRefs.js";

// --- PRO HYBRID CONTROLS: ARCADE PHYSICS + STRING-PULLED A* + HOLD-TO-WALK + STRATEGY CAMERA BRIDGE ---
const clickRaycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const groundFallbackPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const rayHitTemp = new THREE.Vector3();

// Velocity state (foot & Scout Bike taus come from bikeState.js)
const playerVelocity = { x: 0, z: 0 };
let latestPlayerMoving = false;
let pathStuckTime = 0;
let pathRerouteCount = 0;
let pathLastRerouteMs = -Infinity;
let lastSafeX = 0;
let lastSafeZ = 0;
let lastSafeReady = false;
let holdGuidePath = [];
let holdLastReplanMs = 0;
let lastVehicleHit = false;
let lastVehiclePushX = 0;
let lastVehiclePushZ = 0;
let vehicleAvoidSide = 0;
let vehicleAvoidTimer = 0;
let vehicleAvoidWaiting = false;

const PATH_STUCK_TIMEOUT_SEC = 0.85;
const PATH_MAX_REROUTES = 2;
const PATH_REROUTE_COOLDOWN_MS = 750;
const VEHICLE_AVOID_HYSTERESIS_SEC = 0.48;
const VEHICLE_AVOID_CLEAR_DIST_A = 0.24;
const VEHICLE_AVOID_CLEAR_DIST_B = 0.48;
const VEHICLE_AVOID_CLEAR_DIST_C = 0.72;
const VEHICLE_AVOID_LOOKAHEAD_WALK = 0.78;
const VEHICLE_AVOID_LOOKAHEAD_BIKE = 0.98;
let vehicleAvoidUrgency = 0;

function getActiveRoutingMode(sprintOverride = false) {
  if (rt.bikeActive && rt.bikeUnlocked && !isMinigameBlockingBike()) {
    return "bike";
  }
  if (sprintOverride || rt.isClickSprinting || keysDown.has("shift") || rt.isMobileSprintOn) {
    return "sprint";
  }
  return "walk";
}

function lerpAngleShortest(current, target, alpha) {
  let diff = (target - current + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  diff -= Math.PI;
  return current + diff * alpha;
}

function hasWalkableLineOfSight(ax, az, bx, bz, mode = "walk") {
  return hasSafeLineOfSight(ax, az, bx, bz, {
    isWalkable,
    mode,
  });
}

// Cost- & clearance-aware string-pulling to strip A* staircase jitter without hugging walls or cutting yards
function smoothWalkablePath(startPos, rawPath, mode = "walk") {
  return smoothSmartPath(startPos, rawPath, {
    isWalkable,
    getCost: getPathSurfaceCost,
    mode,
  });
}

function raycastScreenToGround(clientX, clientY, allowPlaneFallback = false) {
  if (!rt.terrainMeshRoot) return null;
  pointerNDC.x = (clientX / window.innerWidth) * 2 - 1;
  pointerNDC.y = -(clientY / window.innerHeight) * 2 + 1;
  clickRaycaster.setFromCamera(pointerNDC, camera);
  const targets = [rt.terrainMeshRoot, rt.neighborhoodGroup].filter(Boolean);
  const hits = clickRaycaster.intersectObjects(targets, true);
  if (hits.length > 0) {
    return rayHitTemp.copy(hits[0].point);
  }
  if (allowPlaneFallback) {
    groundFallbackPlane.constant = -playerPos.y;
    if (clickRaycaster.ray.intersectPlane(groundFallbackPlane, rayHitTemp)) {
      return rayHitTemp;
    }
  }
  return null;
}

// Tactical InstancedMesh ground chevron path guide + brief destination pulse ring
const pathGuide = createPathGuide();

function updatePathVisual() {
  pathGuide.updatePath(playerPos, rt.activePath, rt.isMovingToTarget);
}

export function clearActivePath() {
  rt.activePath = [];
  rt.isMovingToTarget = false;
  rt.isClickSprinting = false;
  playerVelocity.x = 0;
  playerVelocity.z = 0;
  pathStuckTime = 0;
  pathRerouteCount = 0;
  pathLastRerouteMs = -Infinity;
  holdGuidePath = [];
  vehicleAvoidSide = 0;
  vehicleAvoidTimer = 0;
  vehicleAvoidWaiting = false;
  vehicleAvoidUrgency = 0;
  lastVehicleHit = false;
  lastVehiclePushX = 0;
  lastVehiclePushZ = 0;
  if (destRing) destRing.visible = false;
  pathGuide.clear();
}

function isRoutePointValid(x, z, mode = "walk", clearance = 0.042) {
  if (isInSouthCommercialSolidWall(x, z, Math.max(0, Math.min(0.03, clearance)))) return false;
  if (isInTiribiWaterwayBlocked(x, z, Math.max(0, Math.min(0.04, clearance)))) return false;
  if (mode === "bike" && isInBoulevardMedian(x, z, getPlayerBotRadius())) return false;
  return isWalkable(x, z, clearance);
}

function snapRoutePoint(x, z, mode = "walk", maxRadius = 4.5, clearance = 0.042) {
  if (isRoutePointValid(x, z, mode, clearance)) {
    return new THREE.Vector3(x, getWalkableGroundY(x, z), z);
  }
  return findNearestWalkable(x, z, maxRadius, { mode, clearance });
}

const BLOCKED_BUILDING_TOAST_COOLDOWN_MS = 3500;
let lastBlockedBuildingToastMs = -Infinity;

export function shouldShowBlockedBuildingToast({
  fromClickToWalk = false,
  silentSnap = false,
  clickedX = 0,
  clickedZ = 0,
  snappedX = 0,
  snappedZ = 0,
  isSolidBuilding = false,
  isInWaterway = false,
  isInPark = false,
  nowMs = 0,
  lastToastMs = -Infinity,
  cooldownMs = BLOCKED_BUILDING_TOAST_COOLDOWN_MS,
} = {}) {
  if (!fromClickToWalk || silentSnap) return false;
  if (isInWaterway || isInPark || !isSolidBuilding) return false;
  if (Math.hypot(snappedX - clickedX, snappedZ - clickedZ) < 0.14) return false;
  if (nowMs - lastToastMs < cooldownMs) return false;
  return true;
}

export function walkPlayerTo(
  x,
  z,
  sprint = false,
  { silentSnap = false, resetReroutes = true, fromClickToWalk = false } = {}
) {
  const mode = getActiveRoutingMode(sprint);
  const steerParams = getRoutingSteeringParams(mode);
  let targetX = x;
  let targetZ = z;

  if (!isRoutePointValid(targetX, targetZ, mode, steerParams.snapClearance)) {
    const snapped = snapRoutePoint(targetX, targetZ, mode, 4.5, steerParams.snapClearance);
    targetX = snapped.x;
    targetZ = snapped.z;
    const isInWaterway = isInTiribiWaterwayBlocked(x, z, 0.10);
    const inPark = Boolean(isInAnyPark && isInAnyPark(x, z));
    let isSolidBuilding = isInSouthCommercialSolidWall(x, z, 0.04);
    const navData = nav && typeof nav.getNavData === "function" ? nav.getNavData() : null;
    if (!isSolidBuilding && navData?.obstacleGrid && !isInWaterway && !inPark) {
      const cell = worldToNavGrid(x, z);
      if (cell && cell.gx >= 1 && cell.gx < NAV_RES - 1 && cell.gz >= 1 && cell.gz < NAV_RES - 1) {
        isSolidBuilding = navData.obstacleGrid[cell.gz * NAV_RES + cell.gx] === 1;
      }
    }
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (
      shouldShowBlockedBuildingToast({
        fromClickToWalk,
        silentSnap,
        clickedX: x,
        clickedZ: z,
        snappedX: targetX,
        snappedZ: targetZ,
        isSolidBuilding,
        isInWaterway,
        isInPark: inPark,
        nowMs,
        lastToastMs: lastBlockedBuildingToastMs,
      })
    ) {
      lastBlockedBuildingToastMs = nowMs;
      showMapToast(
        mode === "bike"
          ? "🚲 Edificio bloqueado — buscando ruta por calle cercana"
          : "🧱 Edificio bloqueado — rodeando hacia la calle/acera cercana"
      );
    }
  }

  const rawPath = findWalkablePath(playerPos.x, playerPos.z, targetX, targetZ, { mode });
  const smoothed = smoothWalkablePath(playerPos, rawPath, mode);
  rt.activePath = smoothed.map((pt) => {
    if (isRoutePointValid(pt.x, pt.z, mode, 0.02)) return pt;
    return snapRoutePoint(pt.x, pt.z, mode, 2.5, 0.02);
  });
  const finalPt =
    rt.activePath[rt.activePath.length - 1] ||
    new THREE.Vector3(targetX, getWalkableGroundY(targetX, targetZ), targetZ);
  playerMoveTarget.copy(finalPt);
  rt.isMovingToTarget = true;
  rt.isClickSprinting = sprint;
  pathStuckTime = 0;
  if (resetReroutes) {
    pathRerouteCount = 0;
    pathLastRerouteMs = -Infinity;
  }
  vehicleAvoidSide = 0;
  vehicleAvoidTimer = 0;
  vehicleAvoidWaiting = false;
  vehicleAvoidUrgency = 0;
  if (destRing) {
    destRing.position.set(finalPt.x, finalPt.y + 0.04, finalPt.z);
    destRing.visible = true;
  }
  pathGuide.triggerDestinationPulse(finalPt.x, finalPt.y, finalPt.z);
  if (rt.strategyCamera && !rt.strategyCamera.isFollowingPlayer()) {
    rt.strategyCamera.focusOnPlayer({ snap: false });
  }
  updatePathVisual();
}

function isMinigameBlockingBike() {
  return Boolean(
    rt.inMinigameArena ||
      (rt.minigames && typeof rt.minigames.isActive === "function" && rt.minigames.isActive())
  );
}

function syncMovementToggleButtons() {
  const sprintBtn = toggleSprintBtn || document.getElementById("toggle-sprint-btn");
  if (sprintBtn) {
    const sprintOn = Boolean(rt.isMobileSprintOn);
    sprintBtn.classList.toggle("sprint-active", sprintOn);
    sprintBtn.setAttribute("aria-pressed", String(sprintOn));
    sprintBtn.textContent = sprintOn ? "🏃 Trotando" : "🏃 Trotar";
  }
  const bikeBtn = toggleBikeBtn || document.getElementById("toggle-bike-btn");
  if (bikeBtn) {
    const bikeOn = Boolean(rt.bikeActive);
    bikeBtn.classList.toggle("bike-active", bikeOn);
    bikeBtn.setAttribute("aria-pressed", String(bikeOn));
    bikeBtn.textContent = bikeOn ? "🚲 En Bici" : "🚲 Bici";
    bikeBtn.disabled = !rt.bikeUnlocked;
  }
}

function syncAvatarBikeVisual() {
  const avatar = rt.playerAvatarMesh;
  if (!avatar || !avatar.userData) return;
  const active = Boolean(rt.bikeActive);
  avatar.userData.bikeActive = active;
  if (avatar.userData.bikeGroup) {
    avatar.userData.bikeGroup.visible = active;
  }
}

export function setBikeActive(desiredActive, { silent = false } = {}) {
  const transition = resolveBikeStateTransition(
    {
      bikeUnlocked: Boolean(rt.bikeUnlocked),
      bikeActive: Boolean(rt.bikeActive),
      isMobileSprintOn: Boolean(rt.isMobileSprintOn),
      minigameActive: isMinigameBlockingBike(),
      onBoulevardMedian: isInBoulevardMedian(playerPos.x, playerPos.z),
    },
    desiredActive
  );

  rt.bikeActive = transition.bikeActive;
  rt.isMobileSprintOn = transition.isMobileSprintOn;
  syncAvatarBikeVisual();
  syncMovementToggleButtons();

  // Re-plan any active route so mounting switches to streets and dismounting switches to sidewalks
  if (transition.changed && rt.isMovingToTarget && rt.activePath.length > 0) {
    walkPlayerTo(playerMoveTarget.x, playerMoveTarget.z, rt.isClickSprinting && !rt.bikeActive, {
      silentSnap: true,
    });
  }

  if (!silent) {
    if (!transition.allowed && transition.reason === "minigame_active") {
      showMapToast("🚲 La Bici Scout no se puede usar durante un minijuego", 2000);
    } else if (!transition.allowed && transition.reason === "locked") {
      showMapToast("🔒 Desbloquea la Bici Scout explorando El Bosque", 2000);
    } else if (!transition.allowed && transition.reason === "on_boulevard_median") {
      showMapToast("🚲 Salí de la isla para usar la bici", 2000);
    } else if (transition.changed && transition.bikeActive) {
      showMapToast("🚲 Bici Scout activa — pulsa B para desmontar", 1800);
    }
  }
  return transition;
}

export function toggleBike(options = {}) {
  return setBikeActive(!rt.bikeActive, options);
}

export function setCameraMode(mode, bounds = null) {
  if (rt.strategyCamera && typeof rt.strategyCamera.setCameraMode === "function") {
    rt.strategyCamera.setCameraMode(mode, bounds);
  }
}

const joyContainer = document.getElementById("virtual-joystick");
const joyKnob = document.getElementById("joy-knob");
export const joyInput = { x: 0, y: 0, mag: 0, active: false, pointerId: null };
const JOY_MAX_RADIUS = 38;
const JOYSTICK_MODE_STORAGE_KEY = "escultismocraft_joystick_mode_v1";

export function normalizeJoystickMode(mode) {
  return mode === "show" || mode === "hide" || mode === "auto" ? mode : "auto";
}

export function resolveJoystickVisibility({ mode = "auto", isCoarse = false } = {}) {
  const normalized = normalizeJoystickMode(mode);
  if (normalized === "show") return true;
  if (normalized === "hide") return false;
  return Boolean(isCoarse);
}

function loadJoystickModePref() {
  try {
    return normalizeJoystickMode(localStorage.getItem(JOYSTICK_MODE_STORAGE_KEY));
  } catch {
    return "auto";
  }
}

function saveJoystickModePref(mode) {
  try {
    localStorage.setItem(JOYSTICK_MODE_STORAGE_KEY, normalizeJoystickMode(mode));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function isCoarsePointerNow() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  );
}

function updateJoystickFromPointer(clientX, clientY) {
  if (!joyContainer || !joyKnob) return;
  const base = joyContainer.querySelector(".joy-base");
  const rect = base.getBoundingClientRect();
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(dist, JOY_MAX_RADIUS);
  if (dist > 0.001) {
    dx = (dx / dist) * clamped;
    dy = (dy / dist) * clamped;
  }
  joyKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  const mag = clamped / JOY_MAX_RADIUS;
  joyInput.mag = mag;
  if (mag < 0.14) {
    joyInput.x = 0;
    joyInput.y = 0;
  } else {
    joyInput.x = dx / JOY_MAX_RADIUS;
    joyInput.y = -dy / JOY_MAX_RADIUS; // +Y = forward/up on screen
  }
  joyContainer.classList.toggle("sprinting", mag >= 0.76);
}

function resetJoystick() {
  joyInput.active = false;
  joyInput.pointerId = null;
  joyInput.x = 0;
  joyInput.y = 0;
  joyInput.mag = 0;
  if (joyKnob) joyKnob.style.transform = "translate(0px, 0px)";
  if (joyContainer) {
    joyContainer.classList.remove("active");
    joyContainer.classList.remove("sprinting");
  }
}

export const keysDown = new Set();

function setCameraZoom(nextZoom) {
  const clamped =
    rt.strategyCamera && typeof rt.strategyCamera.clampZoomForMode === "function"
      ? rt.strategyCamera.clampZoomForMode(nextZoom)
      : THREE.MathUtils.clamp(nextZoom, 0.12, 2.2);
  cameraState.zoom = clamped;
}

function zoomBy(factor) {
  setCameraZoom(cameraState.zoom * factor);
}

function isAnyOverlayModalOpen() {
  const modalIds = [
    "entry-modal",
    "evidence-modal",
    "duel-modal",
    "first-aid-modal",
    "recycle-modal",
    "tree-care-modal",
    "challenge-modal",
  ];
  for (let i = 0; i < modalIds.length; i++) {
    const el = document.getElementById(modalIds[i]);
    if (el && !el.classList.contains("hidden")) return true;
  }
  return false;
}

function initJoystick() {
  let joystickMode = loadJoystickModePref();

  function applyJoystickVisibility() {
    const visible = resolveJoystickVisibility({
      mode: joystickMode,
      isCoarse: isCoarsePointerNow(),
    });
    if (joyContainer) {
      joyContainer.classList.toggle("joy-hidden", !visible);
      if (!visible && joyInput.active) {
        resetJoystick();
      }
    }
    if (typeof document !== "undefined" && document.body) {
      document.body.classList.toggle("joystick-visible", visible);
    }
    const modeBtns = document.querySelectorAll("#settings-joystick-mode [data-joystick-mode]");
    modeBtns.forEach((btn) => {
      const isSelected = btn.getAttribute("data-joystick-mode") === joystickMode;
      btn.classList.toggle("active", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    });
  }

  const modeBtns = document.querySelectorAll("#settings-joystick-mode [data-joystick-mode]");
  modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      joystickMode = normalizeJoystickMode(btn.getAttribute("data-joystick-mode"));
      saveJoystickModePref(joystickMode);
      applyJoystickVisibility();
      const label =
        joystickMode === "show"
          ? "🕹️ Joystick virtual: Mostrar siempre"
          : joystickMode === "hide"
          ? "🕹️ Joystick virtual: Oculto"
          : "🕹️ Joystick virtual: Auto (solo táctil)";
      showMapToast(label, 1800);
    });
  });

  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const coarseMq = window.matchMedia("(pointer: coarse)");
    if (typeof coarseMq.addEventListener === "function") {
      coarseMq.addEventListener("change", applyJoystickVisibility);
    } else if (typeof coarseMq.addListener === "function") {
      coarseMq.addListener(applyJoystickVisibility);
    }
  }

  applyJoystickVisibility();

  if (joyContainer) {
    joyContainer.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      joyInput.active = true;
      joyInput.pointerId = e.pointerId;
      joyContainer.setPointerCapture(e.pointerId);
      joyContainer.classList.add("active");
      clearActivePath();
      updateJoystickFromPointer(e.clientX, e.clientY);
    });
    joyContainer.addEventListener("pointermove", (e) => {
      if (!joyInput.active || e.pointerId !== joyInput.pointerId) return;
      e.stopPropagation();
      updateJoystickFromPointer(e.clientX, e.clientY);
    });
    joyContainer.addEventListener("pointerup", (e) => {
      if (e.pointerId === joyInput.pointerId) resetJoystick();
    });
    joyContainer.addEventListener("pointercancel", (e) => {
      if (e.pointerId === joyInput.pointerId) resetJoystick();
    });
  }
}

function initKeyboardAndZoom() {
  window.addEventListener("keydown", (e) => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
    keysDown.add(e.key.toLowerCase());
  });
  window.addEventListener("keyup", (e) => {
    keysDown.delete(e.key.toLowerCase());
  });
  const zoomInBtn = document.getElementById("zoom-in-btn");
  const zoomOutBtn = document.getElementById("zoom-out-btn");
  if (zoomInBtn) zoomInBtn.addEventListener("click", () => zoomBy(0.82));
  if (zoomOutBtn) zoomOutBtn.addEventListener("click", () => zoomBy(1.2));
}

function syncOrbitalViewModeUI(mode) {
  const activeMode = mode === "scout_cam" ? "scout_cam" : mode === "satellite" ? "satellite" : "strategy";
  document.querySelectorAll(".radar-view-btn[data-view-mode]").forEach((btn) => {
    const isSelected = btn.getAttribute("data-view-mode") === activeMode;
    btn.classList.toggle("is-active", isSelected);
    btn.setAttribute("aria-pressed", String(isSelected));
  });
}

function initStrategyCamera() {
  rt.strategyCamera = createStrategyCameraController({
    domElement: renderer.domElement,
    camTarget,
    getPlayerPos: () => playerPos,
    getMapCenter: () => mapCenter,
    getMapRadius: () => rt.mapRadius,
    getCurrentAzimuth: () => cameraState.currentAzimuth,
    getTargetAzimuth: () => cameraState.targetAzimuth,
    setTargetAzimuth: (az) => {
      cameraState.targetAzimuth = az;
    },
    addTargetAzimuth: (delta) => {
      cameraState.targetAzimuth += delta;
    },
    getCameraZoom: () => cameraState.zoom,
    setCameraZoom,
    zoomBy,
    isPlayerMoving: () => latestPlayerMoving,
    isUiBlocked: () => !rt.terrainMeshRoot || isAnyOverlayModalOpen(),
    onViewModeChanged: (mode, { silent = false } = {}) => {
      rt.viewMode = mode;
      if (mode === "scout_cam" && playerGroup) {
        const behindPlayerAz = playerGroup.rotation.y - Math.PI;
        cameraState.targetAzimuth = lerpAngleShortest(cameraState.currentAzimuth, behindPlayerAz, 1);
      }
      syncOrbitalViewModeUI(mode);
      if (!silent) {
        showMapToast(
          mode === "scout_cam"
            ? "🎥 Scout Cam activa — camina en 3ª persona sobre El Bosque (pulsa V para volver)"
            : mode === "satellite"
            ? "🛰️ Vista satelital cenital 90° activa — perspectiva plana como Google Maps (pulsa M para volver)"
            : "🗺️ Vista estratégica isométrica 3D restaurada",
          2400
        );
      }
    },
    onFollowChanged: (following) => {
      const freeCamReturnBtn = document.getElementById("free-cam-return-btn");
      if (freeCamReturnBtn) {
        freeCamReturnBtn.classList.toggle("hidden", Boolean(following));
      }
      const fullMapReturnBtn = document.getElementById("fullmap-return-btn");
      if (fullMapReturnBtn) {
        fullMapReturnBtn.classList.toggle("hidden", Boolean(following));
      }
    },
    centerBtnEl: document.getElementById("center-player-btn"),
    settingsEdgeBtnEl: settingsEdgeScrollBtn,
    sidePanelEl: document.getElementById("side-panel"),
    topHudEl: document.querySelector(".hud-top"),
    bottomHudEl: document.querySelector(".hud-bottom"),
    onTapWalk: (clientX, clientY) => {
      const hitPt = raycastScreenToGround(clientX, clientY, false);
      if (!hitPt) return;
      const now = performance.now();
      const isDoubleClick = now - rt.lastClickTime < 340;
      rt.lastClickTime = now;
      walkPlayerTo(
        hitPt.x,
        hitPt.z,
        isDoubleClick || keysDown.has("shift") || rt.isMobileSprintOn,
        { fromClickToWalk: true }
      );
    },
  });
}

function initToolbarControls() {
  const sprintBtn = toggleSprintBtn || document.getElementById("toggle-sprint-btn");
  if (sprintBtn) {
    sprintBtn.addEventListener("click", () => {
      const nextSprint = !rt.isMobileSprintOn;
      if (nextSprint && rt.bikeActive) {
        setBikeActive(false, { silent: true });
      }
      rt.isMobileSprintOn = nextSprint;
      syncMovementToggleButtons();
    });
  }

  const bikeBtn = toggleBikeBtn || document.getElementById("toggle-bike-btn");
  if (bikeBtn) {
    bikeBtn.addEventListener("click", () => {
      toggleBike();
    });
  }
  syncMovementToggleButtons();

  function setSidePanelOpen(open) {
    if (!sidePanel) return;
    sidePanel.classList.toggle("collapsed", !open);
    setTogglePanelBtnState(open);
  }

  if (sidePanel) {
    setSidePanelOpen(!sidePanel.classList.contains("collapsed"));
  }
  if (togglePanelBtn) {
    togglePanelBtn.addEventListener("click", () => {
      setSidePanelOpen(sidePanel.classList.contains("collapsed"));
    });
  }
  if (sidePanelCloseBtn) {
    sidePanelCloseBtn.addEventListener("click", () => {
      setSidePanelOpen(false);
    });
  }
  window.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (tag && ["INPUT", "SELECT", "TEXTAREA"].includes(tag)) return;
    if (isAnyOverlayModalOpen()) return;
    if (e.key === "Tab") {
      e.preventDefault();
      setSidePanelOpen(sidePanel.classList.contains("collapsed"));
    } else if (!e.repeat && (e.key === "b" || e.key === "B")) {
      toggleBike();
    } else if (e.key === "Escape") {
      const fullMapOpen = Boolean(rt.minimap && typeof rt.minimap.isFullMapOpen === "function" && rt.minimap.isFullMapOpen());
      if (!fullMapOpen && sidePanel && !sidePanel.classList.contains("collapsed")) {
        setSidePanelOpen(false);
      } else if (
        !fullMapOpen &&
        rt.strategyCamera &&
        typeof rt.strategyCamera.isFollowingPlayer === "function" &&
        !rt.strategyCamera.isFollowingPlayer()
      ) {
        rt.strategyCamera.focusOnPlayer({ snap: false });
      }
    }
  });

  const freeCamReturnBtn = document.getElementById("free-cam-return-btn");
  if (freeCamReturnBtn) {
    freeCamReturnBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (rt.strategyCamera && typeof rt.strategyCamera.focusOnPlayer === "function") {
        rt.strategyCamera.focusOnPlayer({ snap: false });
      }
    });
  }

  const fullscreenBtn = document.getElementById("fullscreen-btn");
  if (fullscreenBtn) {
    fullscreenBtn.addEventListener("click", () => {
      const docEl = document.documentElement;
      const isNativeFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      if (isNativeFs) {
        if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        document.body.classList.remove("cinema-fullscreen");
        fullscreenBtn.classList.remove("sprint-active");
        fullscreenBtn.setAttribute("aria-pressed", "false");
      } else if (docEl.requestFullscreen || docEl.webkitRequestFullscreen) {
        const p = docEl.requestFullscreen ? docEl.requestFullscreen() : docEl.webkitRequestFullscreen();
        if (p && p.catch) p.catch(() => {});
        document.body.classList.add("cinema-fullscreen");
        fullscreenBtn.classList.add("sprint-active");
        fullscreenBtn.setAttribute("aria-pressed", "true");
      } else {
        // Fallback for iOS Safari: toggle cinema fullscreen mode hiding top HUD!
        const active = document.body.classList.toggle("cinema-fullscreen");
        fullscreenBtn.classList.toggle("sprint-active", active);
        fullscreenBtn.setAttribute("aria-pressed", String(active));
      }
    });
  }

  // Independent Switch 1: Neighborhood streets & places (Google Maps Satellite overlay)
  const toggleMapLabelsBtn = document.getElementById("toggle-map-labels-btn");
  function applySatelliteLabelsSwitch() {
    if (toggleMapLabelsBtn) {
      const isOn = Boolean(rt.showSatelliteLabels);
      toggleMapLabelsBtn.textContent = isOn ? "🗺️ Calles" : "🗺️ Calles";
      toggleMapLabelsBtn.classList.toggle("active", isOn);
      toggleMapLabelsBtn.classList.toggle("inactive", !isOn);
      toggleMapLabelsBtn.classList.toggle("switch-on", isOn);
      toggleMapLabelsBtn.classList.toggle("switch-off", !isOn);
      toggleMapLabelsBtn.setAttribute("aria-pressed", String(isOn));
    }
    if (rt.satelliteLabels) {
      const activeViewMode = rt.strategyCamera ? rt.strategyCamera.getViewMode() : rt.viewMode;
      rt.satelliteLabels.update({
        camera,
        isSatelliteView: activeViewMode === "satellite" && !rt.inMinigameArena,
        showSatelliteLabels: Boolean(rt.showSatelliteLabels),
        zoom: cameraState.zoom,
      });
    }
  }
  applySatelliteLabelsSwitch();
  if (toggleMapLabelsBtn) {
    toggleMapLabelsBtn.addEventListener("click", () => {
      rt.showSatelliteLabels = !rt.showSatelliteLabels;
      applySatelliteLabelsSwitch();
      const activeViewMode = rt.strategyCamera ? rt.strategyCamera.getViewMode() : rt.viewMode;
      if (rt.showSatelliteLabels && activeViewMode !== "satellite") {
        showMapToast("🗺️ Calles y lugares: ON (activalo en 🛰️ Satelital para verlos)", 2400);
      }
    });
  }

  // Independent Switch 2: Game floating labels (player name, Doña María, Perrito perdido, zones, peers)
  const toggleLabelsBtn = document.getElementById("toggle-labels-btn");
  function applyLabelDisplayMode() {
    if (!markersLayer) return;
    const isVisible = rt.labelDisplayMode !== "hidden";
    markersLayer.classList.toggle("labels-compact", rt.labelDisplayMode === "compact");
    markersLayer.classList.toggle("labels-hidden", !isVisible);
    if (toggleLabelsBtn) {
      toggleLabelsBtn.textContent = "🏷️ Etiquetas";
      toggleLabelsBtn.classList.toggle("active", isVisible);
      toggleLabelsBtn.classList.toggle("inactive", !isVisible);
      toggleLabelsBtn.classList.toggle("switch-on", isVisible);
      toggleLabelsBtn.classList.toggle("switch-off", !isVisible);
      toggleLabelsBtn.setAttribute("aria-pressed", String(isVisible));
    }
  }
  applyLabelDisplayMode();
  if (toggleLabelsBtn) {
    toggleLabelsBtn.addEventListener("click", () => {
      rt.labelDisplayMode = rt.labelDisplayMode === "hidden" ? "compact" : "hidden";
      applyLabelDisplayMode();
    });
  }

  // Day / Dusk / Night cycle selector (Radar Upper Arc)
  const radarTimeBtns = document.querySelectorAll(".radar-time-btn[data-time-mode]");
  function syncTimeOfDayUI(mode) {
    const active = mode === "dusk" ? "dusk" : mode === "night" ? "night" : "day";
    radarTimeBtns.forEach((btn) => {
      const isSelected = btn.getAttribute("data-time-mode") === active;
      btn.classList.toggle("is-active", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    });
  }
  function setTimeOfDayMode(nextMode) {
    const resolved = nextMode === "dusk" ? "dusk" : nextMode === "night" ? "night" : "day";
    applyTimeOfDay(resolved);
    syncTimeOfDayUI(resolved);
  }
  syncTimeOfDayUI(rt.timeOfDayMode || "day");
  radarTimeBtns.forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const targetMode = btn.getAttribute("data-time-mode");
      setTimeOfDayMode(targetMode);
    });
  });

  // Radar Lower-Right Arc: Camera View Modes (Scout / Sat / Vert)
  const radarViewBtns = document.querySelectorAll(".radar-view-btn[data-view-mode]");
  syncOrbitalViewModeUI(rt.strategyCamera ? rt.strategyCamera.getViewMode() : rt.viewMode);
  radarViewBtns.forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (!rt.strategyCamera || typeof rt.strategyCamera.setViewMode !== "function") return;
      if (
        rt.inMinigameArena ||
        (typeof rt.strategyCamera.getCameraMode === "function" &&
          rt.strategyCamera.getCameraMode() !== "exploration")
      ) {
        return;
      }
      const targetMode = btn.getAttribute("data-view-mode");
      rt.strategyCamera.setViewMode(targetMode);
      syncOrbitalViewModeUI(rt.strategyCamera.getViewMode());
    });
  });

  // Interactive Scout Compass & Map Orientation Controls
  const rotLeftBtn = document.getElementById("rot-left-btn");
  const rotRightBtn = document.getElementById("rot-right-btn");
  const rotNorthBtn = document.getElementById("rot-north-btn");
  const canRotate = () => !(rt.strategyCamera && rt.strategyCamera.isRotationLocked());
  if (rotLeftBtn) {
    rotLeftBtn.addEventListener("click", () => {
      if (canRotate()) cameraState.targetAzimuth -= Math.PI / 4;
    });
  }
  if (rotRightBtn) {
    rotRightBtn.addEventListener("click", () => {
      if (canRotate()) cameraState.targetAzimuth += Math.PI / 4;
    });
  }
  function alignNorth() {
    if (!canRotate()) return;
    cameraState.targetAzimuth = Math.abs(cameraState.targetAzimuth) < 0.05 ? DEFAULT_AZIMUTH : 0;
  }
  if (rotNorthBtn) rotNorthBtn.addEventListener("click", alignNorth);
  if (compassDialEl) compassDialEl.addEventListener("click", alignNorth);
}

// Wires joystick, keyboard, zoom, strategy camera (edge-scroll/drag/pinch live in cameraController.js) & toolbar
export function initInputControls() {
  pathGuide.mount(scene);
  initJoystick();
  initKeyboardAndZoom();
  initStrategyCamera();
  initToolbarControls();
}

function getPlayerVehicleRadius() {
  return rt.bikeActive && rt.bikeUnlocked && !isMinigameBlockingBike() ? 0.068 : 0.056;
}

function getPlayerBotRadius() {
  return rt.bikeActive && rt.bikeUnlocked && !isMinigameBlockingBike() ? 0.044 : 0.032;
}

function getPlayerTreeRadius() {
  return rt.bikeActive && rt.bikeUnlocked && !isMinigameBlockingBike() ? 0.066 : 0.044;
}

const _botColliderScratch = [];

function applyBotCollision(prevX, prevZ) {
  if (rt.inMinigameArena) return false;
  let count = 0;

  for (let i = 0; i < neighborhoodWalkers.length; i++) {
    const w = neighborhoodWalkers[i];
    if (!w || !w.mesh || !w.mesh.visible) continue;
    let entry = _botColliderScratch[count];
    if (!entry) {
      entry = { x: 0, z: 0, radius: BOT_COLLISION_RADIUS };
      _botColliderScratch[count] = entry;
    }
    entry.x = w.mesh.position.x;
    entry.z = w.mesh.position.z;
    entry.radius = BOT_COLLISION_RADIUS;
    count++;
  }

  for (let i = 0; i < peerActors.length; i++) {
    const p = peerActors[i];
    if (!p || !p.mesh || !p.mesh.visible) continue;
    let entry = _botColliderScratch[count];
    if (!entry) {
      entry = { x: 0, z: 0, radius: BOT_COLLISION_RADIUS };
      _botColliderScratch[count] = entry;
    }
    entry.x = p.mesh.position.x;
    entry.z = p.mesh.position.z;
    entry.radius = BOT_COLLISION_RADIUS;
    count++;
  }

  const communityActors =
    rt.community && typeof rt.community.getSolidActors === "function"
      ? rt.community.getSolidActors()
      : null;
  if (communityActors) {
    for (let i = 0; i < communityActors.length; i++) {
      const a = communityActors[i];
      if (!a || !a.pos) continue;
      let entry = _botColliderScratch[count];
      if (!entry) {
        entry = { x: 0, z: 0, radius: BOT_COLLISION_RADIUS };
        _botColliderScratch[count] = entry;
      }
      entry.x = a.pos.x;
      entry.z = a.pos.z;
      entry.radius = BOT_COLLISION_RADIUS;
      count++;
    }
  }

  _botColliderScratch.length = count;
  if (count === 0) return false;

  const res = resolvePlayerBotCollision(
    playerPos.x,
    playerPos.z,
    getPlayerBotRadius(),
    _botColliderScratch,
    { isWalkable, prevX, prevZ }
  );
  if (res.collided) {
    playerPos.x = res.x;
    playerPos.z = res.z;
  }
  return res.collided;
}

function applyVehicleCollision(prevX, prevZ) {
  lastVehicleHit = false;
  lastVehiclePushX = 0;
  lastVehiclePushZ = 0;
  if (rt.inMinigameArena) return false;
  const colliders = rt.vehicleColliders;
  if (!Array.isArray(colliders) || colliders.length === 0) return false;
  const preX = playerPos.x;
  const preZ = playerPos.z;
  const res = resolvePlayerVehicleCollision(
    preX,
    preZ,
    getPlayerVehicleRadius(),
    colliders,
    { isWalkable, prevX, prevZ }
  );
  if (res.collided) {
    lastVehicleHit = true;
    lastVehiclePushX = res.x - preX;
    lastVehiclePushZ = res.z - preZ;
    playerPos.x = res.x;
    playerPos.z = res.z;
  }
  return res.collided;
}

function isSpotBlockedByVehicle(x, z, radius) {
  if (rt.inMinigameArena) return false;
  const colliders = rt.vehicleColliders;
  if (!Array.isArray(colliders) || colliders.length === 0) return false;
  return resolvePlayerVehicleCollision(x, z, radius, colliders).collided;
}

function canAutopilotProbe(x, z, isBikeMode, bikeMedianRadius, vehRadius) {
  return (
    !isInSouthCommercialSolidWall(x, z, 0.03) &&
    (!isBikeMode || !isInBoulevardMedian(x, z, bikeMedianRadius)) &&
    isWalkable(x, z) &&
    !isSpotBlockedByVehicle(x, z, vehRadius)
  );
}

function scoreVehicleDetourSide(side, dirX, dirZ, isBikeMode, bikeMedianRadius, vehRadius, afterWp) {
  const tanX = -dirZ * side;
  const tanZ = dirX * side;
  const step0X = playerPos.x + tanX * 0.18;
  const step0Z = playerPos.z + tanZ * 0.18;
  const diag0X = playerPos.x + (tanX * 0.8 + dirX * 0.2) * 0.22;
  const diag0Z = playerPos.z + (tanZ * 0.8 + dirZ * 0.2) * 0.22;
  const immediateOk =
    canAutopilotProbe(step0X, step0Z, isBikeMode, bikeMedianRadius, vehRadius) ||
    canAutopilotProbe(diag0X, diag0Z, isBikeMode, bikeMedianRadius, vehRadius);
  if (!immediateOk) return { ok: false, score: -1 };

  let score = 0;
  const routeMode = isBikeMode ? "bike" : "walk";
  const probes = [
    [0.16, 0.0],
    [0.30, 0.0],
    [0.44, 0.0],
    [0.24, 0.22],
    [0.38, 0.30],
  ];
  for (let i = 0; i < probes.length; i++) {
    const [tDist, fDist] = probes[i];
    const px = playerPos.x + tanX * tDist + dirX * fDist;
    const pz = playerPos.z + tanZ * tDist + dirZ * fDist;
    if (canAutopilotProbe(px, pz, isBikeMode, bikeMedianRadius, vehRadius)) {
      const surfCost = getPathSurfaceCost(px, pz, routeMode);
      // Strongly prefer dodging within our own valid surface (sidewalk on foot, road on bike)
      score += Number.isFinite(surfCost) && surfCost <= 2.2 ? 1.25 : 0.45;
    }
  }
  // Small tie-break toward the side aligned with the next waypoint after the current one
  if (afterWp) {
    const toAfterX = afterWp.x - playerPos.x;
    const toAfterZ = afterWp.z - playerPos.z;
    const afterDot = toAfterX * tanX + toAfterZ * tanZ;
    if (afterDot > 0.05) score += 0.25;
  }
  // Small tie-break aligned with the push-out normal if the vehicle nudged us laterally
  const pushDot = lastVehiclePushX * tanX + lastVehiclePushZ * tanZ;
  if (pushDot > 1e-4) score += 0.15;
  return { ok: true, score };
}

function findVehicleAheadOnPath(dirX, dirZ, maxLookDist, isBikeMode, bikeMedianRadius, vehRadius) {
  if (rt.inMinigameArena) return { blocked: false, dist: Infinity };
  const colliders = rt.vehicleColliders;
  if (!Array.isArray(colliders) || colliders.length === 0) return { blocked: false, dist: Infinity };

  const probeRadius = vehRadius + (isBikeMode ? 0.045 : 0.035);
  const stepDists = [0.20, 0.38, 0.56, 0.76, 0.96];
  for (let i = 0; i < stepDists.length; i++) {
    const d = stepDists[i];
    if (d > maxLookDist) break;
    const px = playerPos.x + dirX * d;
    const pz = playerPos.z + dirZ * d;
    if (
      isInSouthCommercialSolidWall(px, pz, 0.03) ||
      (isBikeMode && isInBoulevardMedian(px, pz, bikeMedianRadius)) ||
      !isWalkable(px, pz)
    ) {
      break;
    }
    if (isSpotBlockedByVehicle(px, pz, probeRadius)) {
      return { blocked: true, dist: d };
    }
  }
  return { blocked: false, dist: Infinity };
}

function chooseVehicleDetourSide(dirX, dirZ, isBikeMode, bikeMedianRadius, vehRadius, afterWp) {
  const left = scoreVehicleDetourSide(1, dirX, dirZ, isBikeMode, bikeMedianRadius, vehRadius, afterWp);
  const right = scoreVehicleDetourSide(-1, dirX, dirZ, isBikeMode, bikeMedianRadius, vehRadius, afterWp);
  if (!left.ok && !right.ok) return 0;
  if (left.ok && !right.ok) return 1;
  if (right.ok && !left.ok) return -1;

  // Hysteresis: keep current detour side while it remains valid to avoid left-right oscillation
  if (vehicleAvoidSide === 1 && vehicleAvoidTimer > 0) return 1;
  if (vehicleAvoidSide === -1 && vehicleAvoidTimer > 0) return -1;

  return left.score >= right.score ? 1 : -1;
}

let lastTreeHit = false;
let lastTreeTrunk = null;

function isSpotBlockedByTree(x, z, radius = getPlayerTreeRadius()) {
  if (rt.inMinigameArena) return false;
  const colliders = getTreeColliders();
  if (!Array.isArray(colliders) || colliders.length === 0) return false;
  for (let i = 0; i < colliders.length; i++) {
    const t = colliders[i];
    if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.z) || !(t.radius > 0)) continue;
    const minDist = radius + t.radius;
    const dx = x - t.x;
    if (dx >= minDist || dx <= -minDist) continue;
    const dz = z - t.z;
    if (dz >= minDist || dz <= -minDist) continue;
    if (dx * dx + dz * dz < minDist * minDist) return true;
  }
  return false;
}

function applyTreeCollision(prevX, prevZ) {
  lastTreeHit = false;
  lastTreeTrunk = null;
  if (rt.inMinigameArena) return false;
  const colliders = getTreeColliders();
  if (!Array.isArray(colliders) || colliders.length === 0) return false;
  const res = resolvePlayerTreeCollision(
    playerPos.x,
    playerPos.z,
    getPlayerTreeRadius(),
    colliders,
    {
      isWalkable: (x, z) => isWalkable(x, z, 0),
      prevX,
      prevZ,
    }
  );
  if (res.collided) {
    playerPos.x = res.x;
    playerPos.z = res.z;
    lastTreeHit = true;
    lastTreeTrunk = res.hitTrunk || null;
  }
  return res.collided;
}

function applyDynamicCollisions(prevX, prevZ) {
  const hitTreeFirst = applyTreeCollision(prevX, prevZ);
  const firstTrunk = lastTreeTrunk;
  const hitBot = applyBotCollision(prevX, prevZ);
  const hitVehicle = applyVehicleCollision(prevX, prevZ);
  // Re-enforce solid tree trunk barrier in case bot or vehicle push-out nudged player into a trunk
  const hitTreeSecond = (hitBot || hitVehicle) ? applyTreeCollision(prevX, prevZ) : false;
  if (hitTreeFirst && !hitTreeSecond) {
    lastTreeHit = true;
    lastTreeTrunk = firstTrunk;
  }
  return hitTreeFirst || hitTreeSecond || hitBot || hitVehicle;
}

export function tryMovePlayer(dx, dz) {
  const stepLen = Math.hypot(dx, dz);
  if (stepLen < 1e-6) return false;

  const bikeOn = rt.bikeActive && rt.bikeUnlocked && !isMinigameBlockingBike();
  const activeMode = bikeOn ? "bike" : "walk";
  const bikeMedianRadius = getPlayerBotRadius();
  const canStepTo = (x, z, clearance = undefined) =>
    !isInSouthCommercialSolidWall(x, z, clearance === 0 ? 0.01 : 0.03) &&
    !isInTiribiWaterwayBlocked(x, z, clearance === 0 ? 0.02 : 0.04) &&
    (!bikeOn || !isInBoulevardMedian(x, z, clearance === 0 ? 0 : bikeMedianRadius)) &&
    (clearance === undefined ? isWalkable(x, z) : isWalkable(x, z, clearance));

  const recordSafePos = () => {
    if (
      canStepTo(playerPos.x, playerPos.z, 0.02) &&
      !isSpotBlockedByVehicle(playerPos.x, playerPos.z, getPlayerVehicleRadius()) &&
      !isSpotBlockedByTree(playerPos.x, playerPos.z)
    ) {
      lastSafeX = playerPos.x;
      lastSafeZ = playerPos.z;
      lastSafeReady = true;
    }
  };

  // Auto-unstuck: if player somehow grazed an obstacle corner, median (bike) or river edge, nudge to nearest valid cell
  if (!canStepTo(playerPos.x, playerPos.z, 0.02)) {
    const safe = findNearestWalkable(playerPos.x, playerPos.z, 0.75, {
      mode: activeMode,
      clearance: 0.02,
    });
    if (canStepTo(safe.x, safe.z, 0)) {
      playerPos.x = THREE.MathUtils.lerp(playerPos.x, safe.x, 0.5);
      playerPos.z = THREE.MathUtils.lerp(playerPos.z, safe.z, 0.5);
    } else if (lastSafeReady && canStepTo(lastSafeX, lastSafeZ, 0)) {
      playerPos.x = lastSafeX;
      playerPos.z = lastSafeZ;
    }
  } else {
    recordSafePos();
  }

  const prevX = playerPos.x;
  const prevZ = playerPos.z;
  const commitMove = () => {
    const hitDynamic = applyDynamicCollisions(prevX, prevZ);
    if (hitDynamic && lastVehicleHit) {
      const disp = Math.hypot(playerPos.x - prevX, playerPos.z - prevZ);
      if (disp < stepLen * 0.2) {
        // Prioritize free tangential slide around the vehicle before giving up
        const vehRadius = getPlayerVehicleRadius();
        const tx = -dz / stepLen;
        const tz = dx / stepLen;
        for (const sign of [1, -1]) {
          const candX = prevX + tx * sign * stepLen * 0.85;
          const candZ = prevZ + tz * sign * stepLen * 0.85;
          if (
            canStepTo(candX, candZ) &&
            !isSpotBlockedByVehicle(candX, candZ, vehRadius) &&
            !isSpotBlockedByTree(candX, candZ)
          ) {
            playerPos.x = candX;
            playerPos.z = candZ;
            recordSafePos();
            return true;
          }
        }
      }
    }
    if (hitDynamic && lastTreeHit && !lastVehicleHit && lastTreeTrunk) {
      const fwdDisp = ((playerPos.x - prevX) * dx + (playerPos.z - prevZ) * dz) / stepLen;
      if (fwdDisp < stepLen * 0.45) {
        // Smooth circular tangential slide around the tree trunk so neither WASD nor autopilot sticks
        let rnx = prevX - lastTreeTrunk.x;
        let rnz = prevZ - lastTreeTrunk.z;
        const rLen = Math.hypot(rnx, rnz);
        if (rLen > 1e-6) {
          rnx /= rLen;
          rnz /= rLen;
        } else {
          rnx = -dx / stepLen;
          rnz = -dz / stepLen;
        }
        const t1x = -rnz;
        const t1z = rnx;
        const t2x = rnz;
        const t2z = -rnx;
        const dot1 = t1x * dx + t1z * dz;
        const dot2 = t2x * dx + t2z * dz;
        const tangents =
          dot1 >= dot2
            ? [
                { x: t1x, z: t1z },
                { x: t2x, z: t2z },
              ]
            : [
                { x: t2x, z: t2z },
                { x: t1x, z: t1z },
              ];
        const vehRadius = getPlayerVehicleRadius();
        for (let ti = 0; ti < tangents.length; ti++) {
          const candX = prevX + tangents[ti].x * stepLen * 0.88;
          const candZ = prevZ + tangents[ti].z * stepLen * 0.88;
          if (!canStepTo(candX, candZ, 0) || isSpotBlockedByVehicle(candX, candZ, vehRadius)) {
            continue;
          }
          const savedX = playerPos.x;
          const savedZ = playerPos.z;
          playerPos.x = candX;
          playerPos.z = candZ;
          applyTreeCollision(prevX, prevZ);
          if (
            canStepTo(playerPos.x, playerPos.z, 0) &&
            !isSpotBlockedByVehicle(playerPos.x, playerPos.z, vehRadius) &&
            Math.hypot(playerPos.x - prevX, playerPos.z - prevZ) > stepLen * 0.25
          ) {
            lastTreeHit = true;
            recordSafePos();
            return true;
          }
          playerPos.x = savedX;
          playerPos.z = savedZ;
        }
      }
    }
    if (!canStepTo(playerPos.x, playerPos.z, 0)) {
      if (lastSafeReady && canStepTo(lastSafeX, lastSafeZ, 0)) {
        playerPos.x = lastSafeX;
        playerPos.z = lastSafeZ;
      } else {
        const safe = findNearestWalkable(playerPos.x, playerPos.z, 0.75, {
          mode: activeMode,
          clearance: 0.02,
        });
        playerPos.x = safe.x;
        playerPos.z = safe.z;
      }
      applyTreeCollision(prevX, prevZ);
      return false;
    }
    if (!hitDynamic) {
      recordSafePos();
      return true;
    }
    const movedEnough = Math.hypot(playerPos.x - prevX, playerPos.z - prevZ) > 1e-5;
    if (movedEnough) recordSafePos();
    return movedEnough;
  };

  const nextX = playerPos.x + dx;
  const nextZ = playerPos.z + dz;
  if (canStepTo(nextX, nextZ)) {
    playerPos.x = nextX;
    playerPos.z = nextZ;
    return commitMove();
  }

  // Axis-decomposed wall-sliding: try moving strictly along dx first, then strictly along dz
  if (Math.abs(dx) > 1e-6 && canStepTo(nextX, playerPos.z)) {
    playerPos.x = nextX;
    return commitMove();
  }
  if (Math.abs(dz) > 1e-6 && canStepTo(playerPos.x, nextZ)) {
    playerPos.z = nextZ;
    return commitMove();
  }

  // Smooth 360° angular tangent wall-sliding (handles El Bosque's 13.2° tilted building walls & corners!)
  const baseAng = Math.atan2(dz, dx);
  const slideAngles = [0.32, -0.32, 0.64, -0.64, 0.96, -0.96, 1.28, -1.28];
  for (let i = 0; i < slideAngles.length; i++) {
    const off = slideAngles[i];
    const scale = Math.max(0.35, Math.cos(off));
    const sx = Math.cos(baseAng + off) * stepLen * scale;
    const sz = Math.sin(baseAng + off) * stepLen * scale;
    if (canStepTo(playerPos.x + sx, playerPos.z + sz)) {
      playerPos.x += sx;
      playerPos.z += sz;
      return commitMove();
    }
  }

  // Fallback axis slide with zero clearance for tight curb corners
  if (Math.abs(dx) > 1e-5 && canStepTo(nextX, playerPos.z, 0)) {
    playerPos.x = nextX;
    return commitMove();
  }
  if (Math.abs(dz) > 1e-5 && canStepTo(playerPos.x, nextZ, 0)) {
    playerPos.z = nextZ;
    return commitMove();
  }

  // Friendly diegetic toast when trying to cross the outer patrol perimeter
  const nextDist = Math.hypot(nextX - mapCenter.x, nextZ - mapCenter.z);
  const currDist = Math.hypot(playerPos.x - mapCenter.x, playerPos.z - mapCenter.z);
  const boundaryLimit = getPlayableBoundaryRadius(nextX, nextZ, mapCenter, rt.mapRadius, 0.915);
  if (nextDist > boundaryLimit && nextDist > currDist) {
    const now = performance.now();
    if (now - rt.lastBoundaryToastTime > 4500) {
      rt.lastBoundaryToastTime = now;
      showMapToast("⚜️ Límite de patrulla de El Bosque — ¡Más sectores del Valle Central próximamente!", 2800);
    }
  }
  return false;
}

// Per-frame player locomotion: Q/E rotation, compass, camera-relative WASD/Joystick, Hold-to-Walk & String-Pulled A*
export function updatePlayerMovement(dt) {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.08);
  pathGuide.updatePulse(safeDt);
  const rotLocked = Boolean(rt.strategyCamera && rt.strategyCamera.isRotationLocked());

  // Safety guard: force dismount if a minigame became active
  const minigameActive = isMinigameBlockingBike();
  if (minigameActive && rt.bikeActive) {
    setBikeActive(false, { silent: true });
  }

  // Smooth Q/E keyboard map rotation
  if (!rotLocked) {
    if (keysDown.has("q")) cameraState.targetAzimuth -= 1.6 * safeDt;
    if (keysDown.has("e")) cameraState.targetAzimuth += 1.6 * safeDt;
  }
  cameraState.currentAzimuth = THREE.MathUtils.lerp(
    cameraState.currentAzimuth,
    cameraState.targetAzimuth,
    1 - Math.exp(-10.5 * safeDt)
  );

  // Update Scout Compass needle/dial live (World -Z = True North!)
  if (compassDialEl) {
    compassDialEl.style.transform = `rotate(${THREE.MathUtils.radToDeg(cameraState.currentAzimuth).toFixed(1)}deg)`;
  }

  const isShiftDown = keysDown.has("shift") || rt.isMobileSprintOn;
  const activeMgMode = rt.minigames && typeof rt.minigames.getActiveMode === "function" ? rt.minigames.getActiveMode() : null;
  const walkProfile = resolveLocomotionProfile({
    bikeActive: rt.bikeActive,
    bikeUnlocked: rt.bikeUnlocked,
    minigameActive,
    activeMgMode,
    sprinting: false,
  });
  const sprintProfile = resolveLocomotionProfile({
    bikeActive: rt.bikeActive,
    bikeUnlocked: rt.bikeUnlocked,
    minigameActive,
    activeMgMode,
    sprinting: true,
  });
  const isBikeMode = walkProfile.bikeActive;
  const effWalkSpeed = walkProfile.maxSpeed;
  const effSprintSpeed = sprintProfile.maxSpeed;
  const activeAccelTau = walkProfile.accelTau;
  const activeDecelTau = walkProfile.decelTau;
  const activeTurnRate = walkProfile.turnRate;
  let playerSprinting = false;
  let hasMoveIntent = false;
  let targetVx = 0;
  let targetVz = 0;
  let desiredYawDirX = 0;
  let desiredYawDirZ = 0;
  let pathArrivalClampDist = Infinity;
  let activePathMode = false;
  let activeWpDirX = 0;
  let activeWpDirZ = 0;
  let activeWpDist = Infinity;
  let activeWpIsFinal = false;
  let activeAfterWp = null;
  const activeVehRadius = getPlayerVehicleRadius();
  const activeBikeMedianRadius = getPlayerBotRadius();

  const isScoutCam = Boolean(rt.strategyCamera && rt.strategyCamera.getViewMode() === "scout_cam");
  const scoutSteerRate = isBikeMode ? 1.95 : 2.2;

  if (isScoutCam && !rotLocked) {
    // Camera forward is (-sin(az), -cos(az)): +azimuth turns LEFT, -azimuth turns RIGHT
    if (keysDown.has("a") || keysDown.has("arrowleft")) {
      cameraState.targetAzimuth += scoutSteerRate * safeDt;
    }
    if (keysDown.has("d") || keysDown.has("arrowright")) {
      cameraState.targetAzimuth -= scoutSteerRate * safeDt;
    }
  }

  // 1) Camera-relative WASD / Arrow keys & 360° Virtual Joystick
  let forwardInput = 0;
  let rightInput = 0;
  let analogFactor = 1.0;

  if (joyInput.active && joyInput.mag >= 0.14) {
    if (isScoutCam) {
      forwardInput = joyInput.y;
      if (!rotLocked) {
        cameraState.targetAzimuth -= joyInput.x * scoutSteerRate * safeDt;
      }
      analogFactor = joyInput.mag >= 0.76 ? 1.0 : 0.45 + 0.55 * joyInput.mag;
    } else {
      forwardInput = joyInput.y;
      rightInput = joyInput.x;
      analogFactor = joyInput.mag >= 0.76 ? 1.0 : 0.45 + 0.55 * joyInput.mag;
    }
  } else if (isScoutCam) {
    if (keysDown.has("w") || keysDown.has("arrowup")) forwardInput += 1;
    if (keysDown.has("s") || keysDown.has("arrowdown")) forwardInput -= 0.75;
  } else {
    if (keysDown.has("w") || keysDown.has("arrowup")) forwardInput += 1;
    if (keysDown.has("s") || keysDown.has("arrowdown")) forwardInput -= 1;
    if (keysDown.has("d") || keysDown.has("arrowright")) rightInput += 1;
    if (keysDown.has("a") || keysDown.has("arrowleft")) rightInput -= 1;
    const keyMag = Math.hypot(forwardInput, rightInput);
    if (keyMag > 1) {
      forwardInput /= keyMag;
      rightInput /= keyMag;
    }
  }

  const camFwdX = -Math.sin(cameraState.currentAzimuth);
  const camFwdZ = -Math.cos(cameraState.currentAzimuth);
  const camRightX = Math.cos(cameraState.currentAzimuth);
  const camRightZ = -Math.sin(cameraState.currentAzimuth);
  const kx = forwardInput * camFwdX + rightInput * camRightX;
  const kz = forwardInput * camFwdZ + rightInput * camRightZ;
  const manualMag = Math.hypot(kx, kz);

  const isHoldWalking = Boolean(rt.strategyCamera && rt.strategyCamera.isHoldWalking());
  if (manualMag > 0.01) {
    clearActivePath();
    if (rt.strategyCamera) {
      rt.strategyCamera.cancelHoldWalk();
      if (!rt.strategyCamera.isFollowingPlayer()) {
        rt.strategyCamera.focusOnPlayer({ snap: false });
      }
    }
    playerSprinting = isShiftDown || (joyInput.active && joyInput.mag >= 0.76);
    const maxSpeed = playerSprinting ? effSprintSpeed : effWalkSpeed * analogFactor;
    const dirX = kx / manualMag;
    const dirZ = kz / manualMag;
    targetVx = dirX * maxSpeed;
    targetVz = dirZ * maxSpeed;
    desiredYawDirX = dirX;
    desiredYawDirZ = dirZ;
    hasMoveIntent = true;
  } else if (isHoldWalking) {
    // 2) Continuous Hold-to-Walk towards live cursor (routes via street/sidewalk A* if buildings block LOS)
    if (rt.isMovingToTarget) clearActivePath();
    const ptr = rt.strategyCamera.getHoldPointer();
    const groundPt = raycastScreenToGround(ptr.x, ptr.y, true);
    if (groundPt) {
      const dx = groundPt.x - playerPos.x;
      const dz = groundPt.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.16) {
        playerSprinting = isShiftDown;
        const holdMode = isBikeMode ? "bike" : playerSprinting ? "sprint" : "walk";
        const holdParams = getRoutingSteeringParams(holdMode);
        const maxSpeed = playerSprinting ? effSprintSpeed : effWalkSpeed;
        const arrivalScale = THREE.MathUtils.clamp((dist - 0.14) / 0.42, 0, 1);

        let steerX = groundPt.x;
        let steerZ = groundPt.z;
        const directClear =
          dist <= 0.42 || hasWalkableLineOfSight(playerPos.x, playerPos.z, groundPt.x, groundPt.z, holdMode);

        if (directClear) {
          holdGuidePath = [];
        } else {
          const nowMs = performance.now();
          if (holdGuidePath.length === 0 || nowMs - holdLastReplanMs > 240) {
            holdLastReplanMs = nowMs;
            const snappedGoal = isRoutePointValid(groundPt.x, groundPt.z, holdMode, holdParams.snapClearance)
              ? groundPt
              : snapRoutePoint(groundPt.x, groundPt.z, holdMode, 3.5, holdParams.snapClearance);
            const rawHold = findWalkablePath(playerPos.x, playerPos.z, snappedGoal.x, snappedGoal.z, {
              mode: holdMode,
            });
            holdGuidePath = smoothWalkablePath(playerPos, rawHold, holdMode);
          }
          while (
            holdGuidePath.length > 1 &&
            Math.hypot(holdGuidePath[0].x - playerPos.x, holdGuidePath[0].z - playerPos.z) <
              holdParams.reachRadius
          ) {
            holdGuidePath.shift();
          }
          if (holdGuidePath.length > 0) {
            const pursuit = computePurePursuitTarget(playerPos, holdGuidePath, holdMode, {
              isWalkable: (px, pz, clr) => isRoutePointValid(px, pz, holdMode, clr),
              getCost: getPathSurfaceCost,
            });
            steerX = pursuit ? pursuit.x : holdGuidePath[0].x;
            steerZ = pursuit ? pursuit.z : holdGuidePath[0].z;
          }
        }

        const sdx = steerX - playerPos.x;
        const sdz = steerZ - playerPos.z;
        const sDist = Math.hypot(sdx, sdz);
        if (sDist > 1e-4) {
          const dirX = sdx / sDist;
          const dirZ = sdz / sDist;
          targetVx = dirX * maxSpeed * arrivalScale;
          targetVz = dirZ * maxSpeed * arrivalScale;
          desiredYawDirX = dirX;
          desiredYawDirZ = dirZ;
          hasMoveIntent = arrivalScale > 0.02;
        }
      }
    }
  } else if (rt.isMovingToTarget && rt.activePath.length > 0) {
    // 3) Street/Sidewalk-Aware A* Tap-to-Walk path following with corner speed control
    holdGuidePath = [];
    const activeRouteMode = isBikeMode ? "bike" : rt.isClickSprinting || isShiftDown ? "sprint" : "walk";
    const steerParams = getRoutingSteeringParams(activeRouteMode);

    while (rt.activePath.length > 0) {
      const wp = rt.activePath[0];
      if (!isRoutePointValid(wp.x, wp.z, activeRouteMode, 0.02)) {
        const snappedWp = snapRoutePoint(wp.x, wp.z, activeRouteMode, 2.5, 0.02);
        if (isRoutePointValid(snappedWp.x, snappedWp.z, activeRouteMode, 0)) {
          wp.copy(snappedWp);
          updatePathVisual();
        } else if (rt.activePath.length > 1) {
          rt.activePath.shift();
          updatePathVisual();
          continue;
        }
      }
      const isFinal = rt.activePath.length === 1;
      const reachRadius = isFinal ? steerParams.finalReachRadius : steerParams.reachRadius;
      if (Math.hypot(wp.x - playerPos.x, wp.z - playerPos.z) < reachRadius) {
        rt.activePath.shift();
        pathStuckTime = 0;
        if (rt.activePath.length === 0) {
          clearActivePath();
        } else {
          updatePathVisual();
        }
      } else {
        break;
      }
    }

    if (rt.isMovingToTarget && rt.activePath.length > 0) {
      activePathMode = true;
      const nextWp = rt.activePath[0];
      const afterWp = rt.activePath.length > 1 ? rt.activePath[1] : null;
      const isFinal = rt.activePath.length === 1;
      const wpDist = Math.hypot(nextWp.x - playerPos.x, nextWp.z - playerPos.z);
      const pursuitPt = !isFinal
        ? computePurePursuitTarget(playerPos, rt.activePath, activeRouteMode, {
            isWalkable: (px, pz, clr) => isRoutePointValid(px, pz, activeRouteMode, clr),
            getCost: getPathSurfaceCost,
          })
        : null;
      const steerTargetX = pursuitPt ? pursuitPt.x : nextWp.x;
      const steerTargetZ = pursuitPt ? pursuitPt.z : nextWp.z;
      const dx = steerTargetX - playerPos.x;
      const dz = steerTargetZ - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1e-4) {
        playerSprinting = rt.isClickSprinting || isShiftDown;
        const maxSpeed = playerSprinting ? effSprintSpeed : effWalkSpeed;
        const approachScale = isFinal ? THREE.MathUtils.clamp(wpDist / 0.34, 0.22, 1) : 1;
        const cornerScale = afterWp
          ? computeCornerSpeedScale(playerPos, nextWp, afterWp, activeRouteMode)
          : 1;
        const dirX = dx / dist;
        const dirZ = dz / dist;
        activeWpDirX = dirX;
        activeWpDirZ = dirZ;
        activeWpDist = wpDist;
        activeWpIsFinal = isFinal;
        activeAfterWp = afterWp;

        const lookaheadMax = Math.min(
          isBikeMode ? VEHICLE_AVOID_LOOKAHEAD_BIKE : VEHICLE_AVOID_LOOKAHEAD_WALK,
          Math.max(dist, wpDist)
        );
        const ahead = findVehicleAheadOnPath(
          dirX,
          dirZ,
          lookaheadMax,
          isBikeMode,
          activeBikeMedianRadius,
          activeVehRadius
        );
        const clearProbeRadius = activeVehRadius + (isBikeMode ? 0.04 : 0.03);
        const clearMax = Math.min(VEHICLE_AVOID_CLEAR_DIST_C, Math.max(dist, wpDist));
        const clearDists = [VEHICLE_AVOID_CLEAR_DIST_A, VEHICLE_AVOID_CLEAR_DIST_B, clearMax];
        let directClearAhead = true;
        for (let ci = 0; ci < clearDists.length; ci++) {
          const cd = clearDists[ci];
          if (cd > dist) continue;
          if (
            !canAutopilotProbe(
              playerPos.x + dirX * cd,
              playerPos.z + dirZ * cd,
              isBikeMode,
              activeBikeMedianRadius,
              clearProbeRadius
            )
          ) {
            directClearAhead = false;
            break;
          }
        }

        if (ahead.blocked) {
          vehicleAvoidUrgency = THREE.MathUtils.clamp(1 - ahead.dist / Math.max(lookaheadMax, 0.5), 0.15, 1);
        }

        if (vehicleAvoidWaiting) {
          if (directClearAhead && !ahead.blocked) {
            vehicleAvoidWaiting = false;
            vehicleAvoidSide = 0;
            vehicleAvoidTimer = 0;
            vehicleAvoidUrgency = 0;
          } else {
            const reopenSide = chooseVehicleDetourSide(
              dirX,
              dirZ,
              isBikeMode,
              activeBikeMedianRadius,
              activeVehRadius,
              afterWp
            );
            if (reopenSide !== 0) {
              vehicleAvoidWaiting = false;
              vehicleAvoidSide = reopenSide;
              vehicleAvoidTimer = VEHICLE_AVOID_HYSTERESIS_SEC;
            }
          }
        } else if (vehicleAvoidTimer > 0 && vehicleAvoidSide !== 0) {
          vehicleAvoidTimer = Math.max(0, vehicleAvoidTimer - safeDt);
          if (directClearAhead && !ahead.blocked) {
            vehicleAvoidSide = 0;
            vehicleAvoidTimer = 0;
            vehicleAvoidUrgency = 0;
          } else if (ahead.blocked) {
            // Refresh hysteresis while the vehicle is still ahead in our corridor
            vehicleAvoidTimer = Math.max(vehicleAvoidTimer, 0.35);
          }
        } else if (ahead.blocked) {
          // Proactive evasion: spot the vehicle from afar and glide sideways before making contact
          const proactiveSide = chooseVehicleDetourSide(
            dirX,
            dirZ,
            isBikeMode,
            activeBikeMedianRadius,
            activeVehRadius,
            afterWp
          );
          if (proactiveSide !== 0) {
            vehicleAvoidSide = proactiveSide;
            vehicleAvoidTimer = VEHICLE_AVOID_HYSTERESIS_SEC;
            vehicleAvoidWaiting = false;
          } else if (ahead.dist < 0.62) {
            vehicleAvoidWaiting = true;
            vehicleAvoidSide = 0;
            vehicleAvoidTimer = 0;
          }
        }

        if (vehicleAvoidWaiting) {
          // Both sides temporarily blocked by traffic: pause softly without cancelling destination
          targetVx = 0;
          targetVz = 0;
          desiredYawDirX = dirX;
          desiredYawDirZ = dirZ;
          hasMoveIntent = false;
        } else if (vehicleAvoidSide !== 0 && vehicleAvoidTimer > 0) {
          let side = vehicleAvoidSide;
          const tanCheckX = -dirZ * side;
          const tanCheckZ = dirX * side;
          const keepSideOk = canAutopilotProbe(
            playerPos.x + tanCheckX * 0.18,
            playerPos.z + tanCheckZ * 0.18,
            isBikeMode,
            activeBikeMedianRadius,
            activeVehRadius
          );
          if (!keepSideOk) {
            const nextSide = chooseVehicleDetourSide(
              dirX,
              dirZ,
              isBikeMode,
              activeBikeMedianRadius,
              activeVehRadius,
              afterWp
            );
            if (nextSide === 0) {
              vehicleAvoidWaiting = true;
              vehicleAvoidSide = 0;
              vehicleAvoidTimer = 0;
              side = 0;
            } else {
              side = nextSide;
              vehicleAvoidSide = nextSide;
              vehicleAvoidTimer = VEHICLE_AVOID_HYSTERESIS_SEC;
            }
          }

          if (side === 0) {
            targetVx = 0;
            targetVz = 0;
            desiredYawDirX = dirX;
            desiredYawDirZ = dirZ;
            hasMoveIntent = false;
          } else {
            const tanX = -dirZ * side;
            const tanZ = dirX * side;
            // Smooth gentle curve when far away; firmer lateral dodge only when close
            const tanWeight = THREE.MathUtils.lerp(0.38, 0.68, vehicleAvoidUrgency);
            const fwdWeight = 1 - tanWeight;
            let detourX = tanX * tanWeight + dirX * fwdWeight;
            let detourZ = tanZ * tanWeight + dirZ * fwdWeight;
            const dLen = Math.hypot(detourX, detourZ) || 1;
            detourX /= dLen;
            detourZ /= dLen;
            const detourSpeed = maxSpeed * Math.min(0.92, approachScale);
            targetVx = detourX * detourSpeed;
            targetVz = detourZ * detourSpeed;
            desiredYawDirX = detourX;
            desiredYawDirZ = detourZ;
            hasMoveIntent = true;
          }
        } else {
          targetVx = dirX * maxSpeed * approachScale * cornerScale;
          targetVz = dirZ * maxSpeed * approachScale * cornerScale;
          desiredYawDirX = dirX;
          desiredYawDirZ = dirZ;
          if (isFinal) pathArrivalClampDist = dist;
          hasMoveIntent = true;
        }
      }
    }
  }

  // Exponential acceleration & braking (snappy on foot, smoother momentum on Scout Bike)
  const currSpeedBefore = Math.hypot(playerVelocity.x, playerVelocity.z);
  const targetSpeed = Math.hypot(targetVx, targetVz);
  const reversing =
    currSpeedBefore > 0.15 &&
    targetSpeed > 0.15 &&
    playerVelocity.x * targetVx + playerVelocity.z * targetVz < 0;
  const tau = !hasMoveIntent || targetSpeed < currSpeedBefore - 0.05 || reversing ? activeDecelTau : activeAccelTau;
  const velAlpha = 1 - Math.exp(-safeDt / tau);

  playerVelocity.x = THREE.MathUtils.lerp(playerVelocity.x, targetVx, velAlpha);
  playerVelocity.z = THREE.MathUtils.lerp(playerVelocity.z, targetVz, velAlpha);

  let currSpeed = Math.hypot(playerVelocity.x, playerVelocity.z);
  if (!hasMoveIntent && currSpeed < 0.035) {
    playerVelocity.x = 0;
    playerVelocity.z = 0;
    currSpeed = 0;
  }

  let playerMoving = false;
  if (currSpeed > 0.02) {
    let stepX = playerVelocity.x * safeDt;
    let stepZ = playerVelocity.z * safeDt;
    const stepLen = Math.hypot(stepX, stepZ);
    if (stepLen > pathArrivalClampDist && stepLen > 1e-6) {
      const s = pathArrivalClampDist / stepLen;
      stepX *= s;
      stepZ *= s;
    }

    const prevPosX = playerPos.x;
    const prevPosZ = playerPos.z;
    let moved = tryMovePlayer(stepX, stepZ);
    const vehicleBlockedStep =
      activePathMode &&
      lastVehicleHit &&
      (!moved ||
        (playerPos.x - prevPosX) * activeWpDirX + (playerPos.z - prevPosZ) * activeWpDirZ <
          stepLen * 0.25);

    if (vehicleBlockedStep) {
      // If the current intermediate waypoint is literally covered by a parked vehicle, advance past it
      if (
        !activeWpIsFinal &&
        activeWpDist < 0.78 &&
        rt.activePath.length > 1 &&
        isSpotBlockedByVehicle(rt.activePath[0].x, rt.activePath[0].z, activeVehRadius)
      ) {
        rt.activePath.shift();
        updatePathVisual();
      }
      const side = chooseVehicleDetourSide(
        activeWpDirX,
        activeWpDirZ,
        isBikeMode,
        activeBikeMedianRadius,
        activeVehRadius,
        activeAfterWp
      );
      pathStuckTime = 0;
      if (side !== 0) {
        vehicleAvoidSide = side;
        vehicleAvoidTimer = VEHICLE_AVOID_HYSTERESIS_SEC;
        vehicleAvoidWaiting = false;
      } else {
        vehicleAvoidWaiting = true;
        vehicleAvoidSide = 0;
        vehicleAvoidTimer = 0;
        playerVelocity.x *= 0.2;
        playerVelocity.z *= 0.2;
      }
    } else if (
      activePathMode &&
      !vehicleAvoidWaiting &&
      (!moved ||
        (lastTreeHit &&
          (playerPos.x - prevPosX) * activeWpDirX + (playerPos.z - prevPosZ) * activeWpDirZ <
            stepLen * 0.35))
    ) {
      const baseAng = Math.atan2(stepZ, stepX);
      for (const offset of [0.55, -0.55, 1.05, -1.05, 1.45, -1.45]) {
        const sx = Math.cos(baseAng + offset) * stepLen;
        const sz = Math.sin(baseAng + offset) * stepLen;
        if (tryMovePlayer(sx, sz)) {
          moved = true;
          break;
        }
      }
    }

    if (activePathMode) {
      const activeWp = rt.activePath[0];
      const currWpDist = activeWp
        ? Math.hypot(activeWp.x - playerPos.x, activeWp.z - playerPos.z)
        : 0;
      const progressTowardWp = activeWp ? activeWpDist - currWpDist : 0;
      const progressThreshold = Math.max(0.002, stepLen * 0.16);
      const isAvoidingVehicle =
        vehicleBlockedStep || vehicleAvoidWaiting || (vehicleAvoidSide !== 0 && vehicleAvoidTimer > 0);
      if (isAvoidingVehicle) {
        pathStuckTime = 0;
      } else if (!moved || progressTowardWp < progressThreshold) {
        pathStuckTime += safeDt;
        if (pathStuckTime >= PATH_STUCK_TIMEOUT_SEC) {
          const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
          if (
            pathRerouteCount < PATH_MAX_REROUTES &&
            nowMs - pathLastRerouteMs >= PATH_REROUTE_COOLDOWN_MS
          ) {
            pathStuckTime = 0;
            pathRerouteCount += 1;
            pathLastRerouteMs = nowMs;
            walkPlayerTo(playerMoveTarget.x, playerMoveTarget.z, rt.isClickSprinting, {
              silentSnap: true,
              resetReroutes: false,
            });
          } else if (pathRerouteCount >= PATH_MAX_REROUTES) {
            pathStuckTime = 0;
            if (rt.activePath.length > 1) {
              rt.activePath.shift();
              pathRerouteCount = 0;
              updatePathVisual();
            } else {
              clearActivePath();
            }
          }
        }
      } else {
        pathStuckTime = Math.max(0, pathStuckTime - safeDt * 2.5);
      }
    }

    if (moved) {
      playerMoving = currSpeed > 0.14 || hasMoveIntent;
      const rawGroundY = getWalkableGroundY(playerPos.x, playerPos.z);
      playerPos.y = rawGroundY;
      playerGroup.position.copy(playerPos);
      if (activePathMode) updatePathVisual();
    } else {
      // Absorb momentum cleanly when pressed straight into an impassable perimeter
      playerVelocity.x *= 0.35;
      playerVelocity.z *= 0.35;
      currSpeed = Math.hypot(playerVelocity.x, playerVelocity.z);
    }
  } else if (applyDynamicCollisions(playerPos.x, playerPos.z)) {
    // Stationary player gently pushed aside if a vehicle or walking bot brushes past
    playerPos.y = getWalkableGroundY(playerPos.x, playerPos.z);
    playerGroup.position.copy(playerPos);
  }

  // Smooth shortest-angle avatar yaw interpolation:
  // Avatar & bike local forward is +Z; camera forward is (-sin(az), -cos(az)), which corresponds to yaw = az + PI.
  const prevYaw = playerGroup.rotation.y;
  const scoutCamForwardYaw = cameraState.currentAzimuth + Math.PI;
  const isReversingInScoutCam = isScoutCam && forwardInput < -0.05 && !activePathMode && !isHoldWalking;

  if (isBikeMode) {
    if (currSpeed > 0.05 && !isReversingInScoutCam) {
      // Bike always aligns with its real displacement direction (no sideways strafing)
      const travelYaw = Math.atan2(playerVelocity.x, playerVelocity.z);
      const bikeAlignRate = isScoutCam ? 16.0 : Math.max(activeTurnRate, 12.0);
      playerGroup.rotation.y = lerpAngleShortest(
        playerGroup.rotation.y,
        travelYaw,
        1 - Math.exp(-bikeAlignRate * safeDt)
      );
      if (isScoutCam && (activePathMode || isHoldWalking) && !rotLocked) {
        const desiredCamAz = travelYaw - Math.PI;
        cameraState.targetAzimuth = lerpAngleShortest(
          cameraState.targetAzimuth,
          desiredCamAz,
          1 - Math.exp(-5.5 * safeDt)
        );
      }
    } else if (isScoutCam) {
      playerGroup.rotation.y = lerpAngleShortest(
        playerGroup.rotation.y,
        scoutCamForwardYaw,
        1 - Math.exp(-12.0 * safeDt)
      );
    } else if (hasMoveIntent && Math.hypot(desiredYawDirX, desiredYawDirZ) > 0.06) {
      const targetYaw = Math.atan2(desiredYawDirX, desiredYawDirZ);
      playerGroup.rotation.y = lerpAngleShortest(
        playerGroup.rotation.y,
        targetYaw,
        1 - Math.exp(-activeTurnRate * safeDt)
      );
    }
  } else if (isScoutCam) {
    if ((activePathMode || isHoldWalking) && currSpeed > 0.05) {
      const travelYaw = Math.atan2(playerVelocity.x, playerVelocity.z);
      playerGroup.rotation.y = lerpAngleShortest(
        playerGroup.rotation.y,
        travelYaw,
        1 - Math.exp(-18.0 * safeDt)
      );
      if (!rotLocked) {
        cameraState.targetAzimuth = lerpAngleShortest(
          cameraState.targetAzimuth,
          travelYaw - Math.PI,
          1 - Math.exp(-5.5 * safeDt)
        );
      }
    } else {
      playerGroup.rotation.y = lerpAngleShortest(
        playerGroup.rotation.y,
        scoutCamForwardYaw,
        1 - Math.exp(-22.0 * safeDt)
      );
    }
  } else {
    const rotVecX = hasMoveIntent ? desiredYawDirX : playerVelocity.x;
    const rotVecZ = hasMoveIntent ? desiredYawDirZ : playerVelocity.z;
    if (Math.hypot(rotVecX, rotVecZ) > 0.06) {
      const targetYaw = Math.atan2(rotVecX, rotVecZ);
      const turnAlpha = 1 - Math.exp(-activeTurnRate * safeDt);
      playerGroup.rotation.y = lerpAngleShortest(playerGroup.rotation.y, targetYaw, turnAlpha);
    }
  }

  let yawDiff = (playerGroup.rotation.y - prevYaw + Math.PI) % (Math.PI * 2);
  if (yawDiff < 0) yawDiff += Math.PI * 2;
  yawDiff -= Math.PI;
  const bikeTurnRate = isBikeMode && playerMoving && !isReversingInScoutCam ? yawDiff / safeDt : 0;

  // Feed normalized speed ratio & Scout Bike telemetry to avatarFactory
  if (rt.playerAvatarMesh && rt.playerAvatarMesh.userData) {
    const speedNormBase = isBikeMode ? BIKE_SPEED : SPRINT_SPEED;
    rt.playerAvatarMesh.userData.speedRatio = playerMoving ? currSpeed / speedNormBase : 0;
    rt.playerAvatarMesh.userData.bikeActive = isBikeMode;
    rt.playerAvatarMesh.userData.bikeSpeed = isBikeMode && playerMoving ? currSpeed : 0;
    rt.playerAvatarMesh.userData.bikeTurnRate = bikeTurnRate;
    if (rt.playerAvatarMesh.userData.bikeGroup) {
      rt.playerAvatarMesh.userData.bikeGroup.visible = isBikeMode;
    }
  }

  latestPlayerMoving = playerMoving;
  return {
    playerMoving,
    playerSprinting: !isBikeMode && playerMoving && (playerSprinting || currSpeed > WALK_SPEED * 1.12),
    bikeActive: isBikeMode,
  };
}
