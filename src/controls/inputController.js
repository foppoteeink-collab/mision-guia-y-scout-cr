import * as THREE from "three";
import { WALK_SPEED, SPRINT_SPEED, NAV_RES } from "../config/constants.js";
import { DEFAULT_AZIMUTH, ISO_HORIZ_DIST, ISO_HEIGHT } from "../world/sceneSetup.js";
import { createStrategyCameraController } from "../world/cameraController.js";
import { applyTimeOfDay } from "../world/livingWorld.js";
import {
  scene, camera, renderer, camTarget, cameraState, rt, fog, destRing, playerPos, playerGroup,
  playerMoveTarget, mapCenter, mapSize,
  isWalkable, getWalkableGroundY, findNearestWalkable, findWalkablePath, revealAtWorldPos,
} from "../state/runtime.js";
import {
  showMapToast, markersLayer, compassDialEl, sidePanel, togglePanelBtn, toggleFogBtn,
  settingsEdgeScrollBtn,
} from "../ui/domRefs.js";

// --- PRO HYBRID CONTROLS: A* PATHFINDING + 360° ANALOG JOYSTICK + STRATEGY CAMERA BRIDGE ---
const clickRaycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

// Glowing 3D breadcrumb path guide line
const pathLineGeom = new THREE.BufferGeometry();
const pathLineMat = new THREE.LineBasicMaterial({
  color: 0x34d399,
  transparent: true,
  opacity: 0.88,
});
const pathLine = new THREE.Line(pathLineGeom, pathLineMat);
pathLine.visible = false;
pathLine.renderOrder = 4;

function updatePathVisual() {
  if (!rt.isMovingToTarget || rt.activePath.length === 0) {
    pathLine.visible = false;
    return;
  }
  const count = rt.activePath.length + 1;
  const positions = new Float32Array(count * 3);
  positions[0] = playerPos.x;
  positions[1] = playerPos.y + 0.06;
  positions[2] = playerPos.z;
  for (let i = 0; i < rt.activePath.length; i++) {
    positions[(i + 1) * 3] = rt.activePath[i].x;
    positions[(i + 1) * 3 + 1] = rt.activePath[i].y + 0.06;
    positions[(i + 1) * 3 + 2] = rt.activePath[i].z;
  }
  pathLine.geometry.dispose();
  const nextGeom = new THREE.BufferGeometry();
  nextGeom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  pathLine.geometry = nextGeom;
  pathLine.visible = true;
}

export function clearActivePath() {
  rt.activePath = [];
  rt.isMovingToTarget = false;
  rt.isClickSprinting = false;
  destRing.visible = false;
  pathLine.visible = false;
}

export function walkPlayerTo(x, z, sprint = false) {
  let targetX = x;
  let targetZ = z;

  if (!isWalkable(targetX, targetZ)) {
    const snapped = findNearestWalkable(targetX, targetZ, 4.5);
    targetX = snapped.x;
    targetZ = snapped.z;
    showMapToast("🧱 Edificio bloqueado — rodeando hacia la calle/acera cercana");
  }

  rt.activePath = findWalkablePath(playerPos.x, playerPos.z, targetX, targetZ);
  const finalPt = rt.activePath[rt.activePath.length - 1] || new THREE.Vector3(targetX, getWalkableGroundY(targetX, targetZ), targetZ);
  playerMoveTarget.copy(finalPt);
  rt.isMovingToTarget = true;
  rt.isClickSprinting = sprint;
  destRing.position.set(finalPt.x, finalPt.y + 0.04, finalPt.z);
  destRing.visible = true;
  updatePathVisual();
}

const joyContainer = document.getElementById("virtual-joystick");
const joyKnob = document.getElementById("joy-knob");
export const joyInput = { x: 0, y: 0, mag: 0, active: false, pointerId: null };
const JOY_MAX_RADIUS = 38;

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

function zoomBy(factor) {
  cameraState.zoom = THREE.MathUtils.clamp(cameraState.zoom * factor, 0.12, 2.2);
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
  document.getElementById("zoom-in-btn").addEventListener("click", () => zoomBy(0.82));
  document.getElementById("zoom-out-btn").addEventListener("click", () => zoomBy(1.2));
}

function initStrategyCamera() {
  rt.strategyCamera = createStrategyCameraController({
    domElement: renderer.domElement,
    camTarget,
    getPlayerPos: () => playerPos,
    getMapCenter: () => mapCenter,
    getMapRadius: () => rt.mapRadius,
    getCurrentAzimuth: () => cameraState.currentAzimuth,
    addTargetAzimuth: (delta) => {
      cameraState.targetAzimuth += delta;
    },
    getCameraZoom: () => cameraState.zoom,
    zoomBy,
    isUiBlocked: () => !rt.terrainMeshRoot || isAnyOverlayModalOpen(),
    centerBtnEl: document.getElementById("center-player-btn"),
    settingsEdgeBtnEl: settingsEdgeScrollBtn,
    sidePanelEl: document.getElementById("side-panel"),
    topHudEl: document.querySelector(".hud-top"),
    bottomHudEl: document.querySelector(".hud-bottom"),
    onTapWalk: (clientX, clientY) => {
      if (!rt.terrainMeshRoot) return;
      const now = performance.now();
      const isDoubleClick = now - rt.lastClickTime < 340;
      rt.lastClickTime = now;

      pointerNDC.x = (clientX / window.innerWidth) * 2 - 1;
      pointerNDC.y = -(clientY / window.innerHeight) * 2 + 1;
      clickRaycaster.setFromCamera(pointerNDC, camera);
      const targets = [rt.terrainMeshRoot, rt.neighborhoodGroup].filter(Boolean);
      const hits = clickRaycaster.intersectObjects(targets, true);
      if (hits.length > 0) {
        walkPlayerTo(
          hits[0].point.x,
          hits[0].point.z,
          isDoubleClick || keysDown.has("shift") || rt.isMobileSprintOn
        );
      }
    },
  });
}

function initToolbarControls() {
  const toggleSprintBtn = document.getElementById("toggle-sprint-btn");
  if (toggleSprintBtn) {
    toggleSprintBtn.addEventListener("click", () => {
      rt.isMobileSprintOn = !rt.isMobileSprintOn;
      toggleSprintBtn.classList.toggle("sprint-active", rt.isMobileSprintOn);
      toggleSprintBtn.textContent = rt.isMobileSprintOn ? "🏃 Trotando" : "🏃 Trotar";
    });
  }

  togglePanelBtn.addEventListener("click", () => {
    const collapsed = sidePanel.classList.toggle("collapsed");
    togglePanelBtn.textContent = collapsed ? "🎯 Menú" : "◀ Panel";
  });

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
      } else if (docEl.requestFullscreen || docEl.webkitRequestFullscreen) {
        const p = docEl.requestFullscreen ? docEl.requestFullscreen() : docEl.webkitRequestFullscreen();
        if (p && p.catch) p.catch(() => {});
        document.body.classList.add("cinema-fullscreen");
        fullscreenBtn.classList.add("sprint-active");
      } else {
        // Fallback for iOS Safari: toggle cinema fullscreen mode hiding top HUD!
        const active = document.body.classList.toggle("cinema-fullscreen");
        fullscreenBtn.classList.toggle("sprint-active", active);
      }
    });
  }

  if (toggleFogBtn) {
    toggleFogBtn.addEventListener("click", () => {
      const fogVisible = fog.toggleFogVisible();
      toggleFogBtn.textContent = fogVisible ? "👁️ Libre" : "☁️ Niebla";
    });
  }

  // 3-state floating labels control: Compacto (default for cleaner park view) -> Ocultas (Vista limpia) -> Normal
  const toggleLabelsBtn = document.getElementById("toggle-labels-btn");
  function applyLabelDisplayMode() {
    if (!markersLayer) return;
    markersLayer.classList.toggle("labels-compact", rt.labelDisplayMode === "compact");
    markersLayer.classList.toggle("labels-hidden", rt.labelDisplayMode === "hidden");
    if (toggleLabelsBtn) {
      toggleLabelsBtn.textContent =
        rt.labelDisplayMode === "compact"
          ? "🏷️ Compacto"
          : rt.labelDisplayMode === "hidden"
            ? "🏞️ Limpia"
            : "🏷️ Normal";
    }
  }
  applyLabelDisplayMode();
  if (toggleLabelsBtn) {
    toggleLabelsBtn.addEventListener("click", () => {
      rt.labelDisplayMode =
        rt.labelDisplayMode === "compact" ? "hidden" : rt.labelDisplayMode === "hidden" ? "normal" : "compact";
      applyLabelDisplayMode();
    });
  }

  // Day / Dusk / Night cycle selector button
  const toggleTimeBtn = document.getElementById("toggle-time-btn");
  if (toggleTimeBtn) {
    toggleTimeBtn.addEventListener("click", () => {
      const nextMode = rt.timeOfDayMode === "day" ? "dusk" : rt.timeOfDayMode === "dusk" ? "night" : "day";
      applyTimeOfDay(nextMode);
      toggleTimeBtn.textContent =
        nextMode === "day" ? "☀️ Día" : nextMode === "dusk" ? "🌅 Tarde" : "🌙 Noche";
    });
  }

  // Interactive Scout Compass & Map Orientation Controls
  const rotLeftBtn = document.getElementById("rot-left-btn");
  const rotRightBtn = document.getElementById("rot-right-btn");
  const rotNorthBtn = document.getElementById("rot-north-btn");
  if (rotLeftBtn) rotLeftBtn.addEventListener("click", () => { cameraState.targetAzimuth -= Math.PI / 4; });
  if (rotRightBtn) rotRightBtn.addEventListener("click", () => { cameraState.targetAzimuth += Math.PI / 4; });
  function alignNorth() {
    cameraState.targetAzimuth = Math.abs(cameraState.targetAzimuth) < 0.05 ? DEFAULT_AZIMUTH : 0;
  }
  if (rotNorthBtn) rotNorthBtn.addEventListener("click", alignNorth);
  if (compassDialEl) compassDialEl.addEventListener("click", alignNorth);
}

// Wires joystick, keyboard, zoom, strategy camera (edge-scroll/drag/pinch live in cameraController.js) & toolbar
export function initInputControls() {
  scene.add(pathLine);
  initJoystick();
  initKeyboardAndZoom();
  initStrategyCamera();
  initToolbarControls();
}

export function tryMovePlayer(dx, dz) {
  const stepLen = Math.hypot(dx, dz);
  if (stepLen < 1e-6) return false;

  // Auto-unstuck: if player somehow grazed an obstacle corner, gently nudge to nearest walkable cell
  if (!isWalkable(playerPos.x, playerPos.z, 0.02)) {
    const safe = findNearestWalkable(playerPos.x, playerPos.z, 0.65);
    playerPos.x = THREE.MathUtils.lerp(playerPos.x, safe.x, 0.45);
    playerPos.z = THREE.MathUtils.lerp(playerPos.z, safe.z, 0.45);
  }

  const nextX = playerPos.x + dx;
  const nextZ = playerPos.z + dz;
  if (isWalkable(nextX, nextZ)) {
    playerPos.x = nextX;
    playerPos.z = nextZ;
    return true;
  }

  // Smooth 360° angular wall-sliding (handles El Bosque's 13.2° tilted streets & corners effortlessly!)
  const baseAng = Math.atan2(dz, dx);
  const slideAngles = [0.32, -0.32, 0.64, -0.64, 0.96, -0.96, 1.28, -1.28];
  for (let i = 0; i < slideAngles.length; i++) {
    const off = slideAngles[i];
    const scale = Math.max(0.35, Math.cos(off));
    const sx = Math.cos(baseAng + off) * stepLen * scale;
    const sz = Math.sin(baseAng + off) * stepLen * scale;
    if (isWalkable(playerPos.x + sx, playerPos.z + sz)) {
      playerPos.x += sx;
      playerPos.z += sz;
      return true;
    }
  }

  // Fallback axis slide with zero clearance for tight curb corners
  if (Math.abs(dx) > 1e-5 && isWalkable(nextX, playerPos.z, 0)) {
    playerPos.x = nextX;
    return true;
  }
  if (Math.abs(dz) > 1e-5 && isWalkable(playerPos.x, nextZ, 0)) {
    playerPos.z = nextZ;
    return true;
  }

  // Friendly diegetic toast when trying to cross the outer patrol perimeter
  const nextDist = Math.hypot(nextX - mapCenter.x, nextZ - mapCenter.z);
  const currDist = Math.hypot(playerPos.x - mapCenter.x, playerPos.z - mapCenter.z);
  if (nextDist > rt.mapRadius * 0.915 && nextDist > currDist) {
    const now = performance.now();
    if (now - rt.lastBoundaryToastTime > 4500) {
      rt.lastBoundaryToastTime = now;
      showMapToast("⚜️ Límite de patrulla de El Bosque — ¡Más sectores del Valle Central próximamente!", 2800);
    }
  }
  return false;
}

// Per-frame player locomotion: Q/E rotation, compass, joystick/WASD and A* tap-to-walk
export function updatePlayerMovement(dt) {
    // Smooth Q/E keyboard map rotation
    if (keysDown.has("q")) cameraState.targetAzimuth -= 1.6 * dt;
    if (keysDown.has("e")) cameraState.targetAzimuth += 1.6 * dt;
    cameraState.currentAzimuth = THREE.MathUtils.lerp(cameraState.currentAzimuth, cameraState.targetAzimuth, 0.14);

    // Update Scout Compass needle/dial live (World -Z = True North!)
    if (compassDialEl) {
      compassDialEl.style.transform = `rotate(${THREE.MathUtils.radToDeg(cameraState.currentAzimuth).toFixed(1)}deg)`;
    }

    // Player Movement (360° Virtual Joystick + Camera-relative WASD/Arrows + Smart A* Tap-to-Walk)
    const isShiftDown = keysDown.has("shift") || rt.isMobileSprintOn;
    let playerMoving = false;
    let playerSprinting = false;

    let forwardInput = 0;
    let rightInput = 0;
    let analogFactor = 1.0;

    if (joyInput.active && joyInput.mag >= 0.14) {
      forwardInput = joyInput.y;
      rightInput = joyInput.x;
      analogFactor = joyInput.mag >= 0.76 ? 1.0 : 0.45 + 0.55 * joyInput.mag;
    } else {
      if (keysDown.has("w") || keysDown.has("arrowup")) forwardInput += 1;
      if (keysDown.has("s") || keysDown.has("arrowdown")) forwardInput -= 1;
      if (keysDown.has("d") || keysDown.has("arrowright")) rightInput += 1;
      if (keysDown.has("a") || keysDown.has("arrowleft")) rightInput -= 1;
    }

    const camFwdX = -Math.sin(cameraState.currentAzimuth);
    const camFwdZ = -Math.cos(cameraState.currentAzimuth);
    const camRightX = Math.cos(cameraState.currentAzimuth);
    const camRightZ = -Math.sin(cameraState.currentAzimuth);
    const kx = forwardInput * camFwdX + rightInput * camRightX;
    const kz = forwardInput * camFwdZ + rightInput * camRightZ;

    if (Math.hypot(kx, kz) > 0.01) {
      clearActivePath();
      if (rt.strategyCamera && !rt.strategyCamera.isFollowingPlayer()) {
        rt.strategyCamera.focusOnPlayer({ snap: false });
      }
      playerSprinting = isShiftDown || (joyInput.active && joyInput.mag >= 0.76);
      const baseSpeed = playerSprinting ? SPRINT_SPEED : WALK_SPEED * analogFactor;
      const speed = baseSpeed * dt;
      const dir = new THREE.Vector3(kx, 0, kz).normalize();
      const moved = tryMovePlayer(dir.x * speed, dir.z * speed);
      playerMoving = moved;
      playerPos.y = getWalkableGroundY(playerPos.x, playerPos.z);
      playerGroup.position.copy(playerPos);
      playerGroup.rotation.y = Math.atan2(dir.x, dir.z);
      if (moved) revealAtWorldPos(playerPos.x, playerPos.z);
    } else if (rt.isMovingToTarget && rt.activePath.length > 0) {
      const nextWp = rt.activePath[0];
      const delta = new THREE.Vector3(nextWp.x - playerPos.x, 0, nextWp.z - playerPos.z);
      const dist = delta.length();
      if (dist < 0.14) {
        rt.activePath.shift();
        if (rt.activePath.length === 0) {
          clearActivePath();
        } else {
          updatePathVisual();
        }
      } else {
        playerSprinting = rt.isClickSprinting || isShiftDown;
        const speed = Math.min(dist, (playerSprinting ? SPRINT_SPEED : WALK_SPEED) * dt);
        delta.normalize();

        let moved = tryMovePlayer(delta.x * speed, delta.z * speed);
        if (!moved) {
          const baseAng = Math.atan2(delta.z, delta.x);
          for (const offset of [0.55, -0.55, 1.1, -1.1, 1.55, -1.55]) {
            const sx = Math.cos(baseAng + offset) * speed;
            const sz = Math.sin(baseAng + offset) * speed;
            if (tryMovePlayer(sx, sz)) {
              moved = true;
              break;
            }
          }
        }

        if (!moved) {
          // Skip jammed intermediate corner or cleanly re-path once instead of stopping dead!
          if (rt.activePath.length > 1) {
            rt.activePath.shift();
            updatePathVisual();
          } else {
            clearActivePath();
          }
        } else {
          playerMoving = true;
          playerPos.y = getWalkableGroundY(playerPos.x, playerPos.z);
          playerGroup.position.copy(playerPos);
          playerGroup.rotation.y = Math.atan2(delta.x, delta.z);
          revealAtWorldPos(playerPos.x, playerPos.z);
          updatePathVisual();
        }
      }
    }
  return { playerMoving, playerSprinting };
}
