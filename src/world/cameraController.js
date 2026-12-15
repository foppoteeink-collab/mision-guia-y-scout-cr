import * as THREE from "three";

const EDGE_SCROLL_STORAGE_KEY = "escultismocraft_edge_scroll_v1";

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
 * Strategy-game camera controller (RollerCoaster Tycoon / Age of Empires feel + Mobile Touch):
 * - PC Edge-Scroll: hovering near any of the 4 visible viewport edges (or corners) smoothly glides
 *   the camera across the map, pausing automatically over HUD/panels/modals or outside the window.
 * - Universal Drag-Pan: left-click or middle-click drag (PC) and 1-finger drag (Mobile) pan the map
 *   with smooth momentum/inertia.
 * - Rotation & Zoom: right-click drag + Q/E (PC), 2-finger pinch + twist rotation (Mobile).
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
  addTargetAzimuth,
  getCameraZoom,
  zoomBy,
  onTapWalk,
  isUiBlocked,
  centerBtnEl = null,
  settingsEdgeBtnEl = null,
  sidePanelEl = null,
  topHudEl = null,
  bottomHudEl = null,
} = {}) {
  let followPlayer = true;
  let edgeScrollEnabled = loadEdgeScrollPref();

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
    if (!centerBtnEl) return;
    centerBtnEl.classList.toggle("free-cam-active", !followPlayer);
    centerBtnEl.title = followPlayer
      ? "Centrar en mí (Espacio)"
      : "Cámara libre activa — Clic o Espacio para volver a tu Scout";
  }

  function syncSettingsButtonUI() {
    if (!settingsEdgeBtnEl) return;
    settingsEdgeBtnEl.textContent = edgeScrollEnabled
      ? "🖱️ Borde RCT: Activado"
      : "🖱️ Borde RCT: Apagado";
    settingsEdgeBtnEl.classList.toggle("sprint-active", edgeScrollEnabled);
  }

  function clampToWorldBounds(vec) {
    const center = typeof getMapCenter === "function" ? getMapCenter() : null;
    const radius = typeof getMapRadius === "function" ? getMapRadius() : 21;
    if (!center) return;
    const maxPanR = radius * 1.18;
    const dx = vec.x - center.x;
    const dz = vec.z - center.z;
    const dist = Math.hypot(dx, dz);
    if (dist > maxPanR && dist > 1e-5) {
      const s = maxPanR / dist;
      vec.x = center.x + dx * s;
      vec.z = center.z + dz * s;
    }
  }

  function enterFreeCamera() {
    if (followPlayer) {
      followPlayer = false;
      freeTarget.copy(camTarget);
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
      if (snap) {
        camTarget.copy(p);
      }
    }
    syncCenterButtonUI();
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
    const az = typeof getCurrentAzimuth === "function" ? getCurrentAzimuth() : 0;
    const fwdX = -Math.sin(az);
    const fwdZ = -Math.cos(az);
    const rightX = Math.cos(az);
    const rightZ = -Math.sin(az);

    freeTarget.x += screenRight * rightX + screenUp * fwdX;
    freeTarget.z += screenRight * rightZ + screenUp * fwdZ;
    clampToWorldBounds(freeTarget);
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

  // --- POINTER EVENTS (LEFT/MIDDLE DRAG PAN, RIGHT DRAG ROTATE, SHORT TAP WALK) ---
  let dragState = {
    active: false,
    pointerId: null,
    pointerType: "mouse",
    button: 0,
    mode: "none", // "pan" | "rotate" | "none"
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
    if (e.pointerType === "touch") {
      activeTouchCount++;
      if (activeTouchCount > 1) {
        // Second finger down -> switch cleanly to 2-finger pinch/rotate, cancel 1-finger pan/tap
        dragState.active = false;
        suppressNextTap = true;
        return;
      }
    }

    if (e.button === 1) {
      e.preventDefault(); // Prevent browser autoscroll icon on middle-click pan
    }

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
      lastTime: performance.now(),
      dragged: false,
    };

    if (dragState.mode === "pan") {
      velX = 0;
      velZ = 0;
    }
  });

  // Track mouse globally so leaving the canvas into HUD/panels immediately pauses edge-scroll
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.inWindow = true;
      mouse.overCanvas = e.target === domElement;
    }

    if (!dragState.active || e.pointerId !== dragState.pointerId) return;
    if (dragState.pointerType === "touch" && activeTouchCount > 1) return;

    const now = performance.now();
    const stepDt = Math.max(0.008, (now - dragState.lastTime) / 1000);
    const dx = e.clientX - dragState.lastX;
    const dy = e.clientY - dragState.lastY;
    const totalMove = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
    const threshold = dragState.pointerType === "touch" ? 10 : 7;

    if (dragState.mode === "none" && totalMove >= threshold) {
      dragState.mode = "pan";
      velX = 0;
      velZ = 0;
    }

    if (dragState.mode === "rotate") {
      dragState.dragged = true;
      if (typeof addTargetAzimuth === "function") {
        addTargetAzimuth(-dx * 0.0085);
      }
    } else if (dragState.mode === "pan") {
      dragState.dragged = true;
      enterFreeCamera();
      const zoom = typeof getCameraZoom === "function" ? getCameraZoom() : 0.4;
      // Scale pixel drag to world ground units so map feels anchored 1:1 under cursor/finger
      const worldPerPx = (0.013 * Math.max(0.18, zoom) * 900) / Math.max(480, window.innerHeight);
      const prevX = freeTarget.x;
      const prevZ = freeTarget.z;
      // Dragging canvas right moves camera target left; dragging down moves target up (world-grab feel)
      applyScreenPan(-dx * worldPerPx, dy * worldPerPx);

      // Blend inertial velocity for smooth, controlled settle on release
      const instVx = (freeTarget.x - prevX) / stepDt;
      const instVz = (freeTarget.z - prevZ) / stepDt;
      velX = THREE.MathUtils.lerp(velX, THREE.MathUtils.clamp(instVx, -12, 12), 0.35);
      velZ = THREE.MathUtils.lerp(velZ, THREE.MathUtils.clamp(instVz, -12, 12), 0.35);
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
      dragState.button === 0 && !dragState.dragged && !suppressNextTap && e.target === domElement;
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

        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);

        if (lastPinchDist !== null && Math.abs(dist - lastPinchDist) > 1.8) {
          const factor = dist > lastPinchDist ? 0.965 : 1.036;
          if (typeof zoomBy === "function") zoomBy(factor);
        }
        if (lastPinchAngle !== null && typeof addTargetAzimuth === "function") {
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
      if (typeof zoomBy === "function") {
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

  window.addEventListener("keydown", (e) => {
    const tag = document.activeElement ? document.activeElement.tagName : "";
    if (["INPUT", "SELECT", "TEXTAREA"].includes(tag)) return;
    if (e.code === "Space") {
      if (typeof isUiBlocked === "function" && isUiBlocked()) return;
      e.preventDefault();
      focusOnPlayer({ snap: false });
    }
  });

  syncCenterButtonUI();
  syncSettingsButtonUI();

  // --- PER-FRAME UPDATE (RCT EDGE-SCROLL + INERTIA + SMOOTH FOLLOW/FREE LERP) ---
  function update(dt) {
    const blocked = typeof isUiBlocked === "function" ? isUiBlocked() : false;

    // 1) RollerCoaster Tycoon Edge-Scroll (PC mouse near any edge of the live 3D viewport)
    let edgeX = 0;
    let edgeY = 0;
    let bounds = null;

    if (edgeScrollEnabled && mouse.inWindow && mouse.overCanvas && !dragState.active && !blocked) {
      bounds = getPlayableViewportRect();
      const margin = 36; // Generous 36px rim around the unobstructed 3D viewport

      const distLeft = mouse.x - bounds.left;
      const distRight = bounds.right - mouse.x;
      const distTop = mouse.y - bounds.top;
      const distBottom = bounds.bottom - mouse.y;

      if (distLeft >= 0 && distLeft < margin) {
        edgeX -= 0.22 + 0.78 * (1 - distLeft / margin);
      } else if (distRight >= 0 && distRight < margin) {
        edgeX += 0.22 + 0.78 * (1 - distRight / margin);
      }

      if (distTop >= 0 && distTop < margin) {
        edgeY += 0.22 + 0.78 * (1 - distTop / margin);
      } else if (distBottom >= 0 && distBottom < margin) {
        edgeY -= 0.22 + 0.78 * (1 - distBottom / margin);
      }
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
    if (!followPlayer && !dragState.active && (Math.abs(velX) > 0.02 || Math.abs(velZ) > 0.02)) {
      freeTarget.x += velX * dt;
      freeTarget.z += velZ * dt;
      clampToWorldBounds(freeTarget);
      const damping = Math.exp(-9.5 * dt);
      velX *= damping;
      velZ *= damping;
    }

    // 3) Smoothly update camTarget depending on Follow vs Free mode
    const playerPos = typeof getPlayerPos === "function" ? getPlayerPos() : null;
    if (followPlayer && playerPos) {
      camTarget.lerp(playerPos, Math.min(1, dt * 6.2));
      freeTarget.copy(camTarget);
    } else {
      if (playerPos) {
        freeTarget.y = playerPos.y;
      }
      camTarget.lerp(freeTarget, Math.min(1, dt * 9.5));
    }
  }

  return {
    update,
    focusOnPlayer,
    enterFreeCamera,
    isFollowingPlayer: () => followPlayer,
    isEdgeScrollEnabled: () => edgeScrollEnabled,
    setEdgeScrollEnabled,
    toggleEdgeScroll,
  };
}
