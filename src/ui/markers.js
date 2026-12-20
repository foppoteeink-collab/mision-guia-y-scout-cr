import * as THREE from "three";
import { ZONES } from "../data/worldData.js";
import { camera, rt, markerElements, zoneWorldPositions, playerPos } from "../state/runtime.js";
import { state } from "../state/groupStore.js";
import { markersLayer } from "./domRefs.js";
import { resolveScoutMarkersLod, resolveSatelliteMarkersLod } from "./satelliteLabels.js";

const _projVec = new THREE.Vector3();
const _domStateCache = new WeakMap();
const _frameQueue = [];
let _frameCount = 0;
let _frameBatchActive = false;
let _lastLodMode = null;

const VIEWPORT_MARGIN_PX = 64;

const isCoarsePointerDevice = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

function getDomState(el) {
  let cached = _domStateCache.get(el);
  if (!cached) {
    cached = {
      display: el.style?.display || "",
      transform: "",
      opacity: "",
      isPin: false,
      isDot: false,
      isSelfCompact: false,
    };
    _domStateCache.set(el, cached);
  }
  return cached;
}

export function hideMarkerElement(labelEl) {
  if (!labelEl) return;
  const cached = getDomState(labelEl);
  if (cached.display !== "none") {
    labelEl.style.display = "none";
    cached.display = "none";
  }
}

function applyVisibleMarker(labelEl, sx, sy, { mode = "full", opacity = 1, isCoarse = false }) {
  const cached = getDomState(labelEl);
  if (cached.display !== "flex") {
    labelEl.style.display = "flex";
    cached.display = "flex";
  }

  const rx = isCoarse ? Math.round(sx) : sx.toFixed(1);
  const ry = isCoarse ? Math.round(sy) : sy.toFixed(1);
  const nextTransform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
  if (cached.transform !== nextTransform) {
    labelEl.style.transform = nextTransform;
    cached.transform = nextTransform;
  }

  const nextOpacity = opacity >= 0.99 ? "" : opacity.toFixed(2);
  if (cached.opacity !== nextOpacity) {
    labelEl.style.opacity = nextOpacity;
    cached.opacity = nextOpacity;
  }

  const wantPin = mode === "pin";
  if (cached.isPin !== wantPin) {
    labelEl.classList.toggle("is-pin", wantPin);
    cached.isPin = wantPin;
  }

  const wantDot = mode === "dot";
  if (cached.isDot !== wantDot) {
    labelEl.classList.toggle("is-dot", wantDot);
    cached.isDot = wantDot;
  }

  const wantSelfCompact = mode === "self-compact";
  if (cached.isSelfCompact !== wantSelfCompact) {
    labelEl.classList.toggle("is-self-compact", wantSelfCompact);
    cached.isSelfCompact = wantSelfCompact;
  }
}

export function beginFloatingMarkerFrame() {
  _frameCount = 0;
  _frameBatchActive = true;
}

export function projectToScreen(worldPos, labelEl, yOffset = 0, options = null) {
  if (!worldPos || !labelEl) return;

  if (rt.labelDisplayMode === "hidden") {
    hideMarkerElement(labelEl);
    return;
  }

  if (_frameBatchActive) {
    let slot = _frameQueue[_frameCount];
    if (!slot) {
      slot = {
        x: 0,
        y: 0,
        z: 0,
        el: null,
        kind: "npc",
        clickable: false,
        priorityBoost: false,
        isMajorLandmark: false,
        dist: 0,
        sx: 0,
        sy: 0,
        onScreen: false,
      };
      _frameQueue[_frameCount] = slot;
    }
    slot.x = worldPos.x;
    slot.y = worldPos.y + yOffset;
    slot.z = worldPos.z;
    slot.el = labelEl;
    slot.kind = options?.kind || "npc";
    slot.clickable = Boolean(options?.clickable);
    slot.priorityBoost = Boolean(options?.priorityBoost);
    slot.isMajorLandmark = Boolean(options?.isMajorLandmark);
    _frameCount++;
    return;
  }

  if (!camera) return;
  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 800;
  _projVec.set(worldPos.x, worldPos.y + yOffset, worldPos.z);
  _projVec.project(camera);
  if (_projVec.z > 1 || _projVec.z < -1) {
    hideMarkerElement(labelEl);
    return;
  }
  const sx = (_projVec.x * 0.5 + 0.5) * w;
  const sy = (-_projVec.y * 0.5 + 0.5) * h;
  if (
    sx < -VIEWPORT_MARGIN_PX ||
    sx > w + VIEWPORT_MARGIN_PX ||
    sy < -VIEWPORT_MARGIN_PX ||
    sy > h + VIEWPORT_MARGIN_PX
  ) {
    hideMarkerElement(labelEl);
    return;
  }
  applyVisibleMarker(labelEl, sx, sy, {
    mode: "full",
    opacity: 1,
    isCoarse: isCoarsePointerDevice(),
  });
}

// Per-frame floating labels: player tag + zone station markers
export function updateFloatingMarkers() {
  if (rt.playerLabelEl) {
    projectToScreen(playerPos, rt.playerLabelEl, 0.25, { kind: "self" });
  }

  ZONES.forEach((zone) => {
    const el = markerElements.get(zone.id);
    const pos = zoneWorldPositions.get(zone.id);
    if (!el || !pos) return;
    const isActive = zone.id === rt.selectedZoneId;
    const isDone = state.completedZones.includes(zone.id);
    const isLocked = state.xp < zone.requiredXp;
    el.classList.toggle("active", isActive);
    el.classList.toggle("completed", isDone);
    el.classList.toggle("locked", isLocked && !isDone);
    projectToScreen(pos, el, 0.22, {
      kind: isActive ? "mission" : "landmark",
      clickable: true,
    });
  });
}

export function flushFloatingMarkers({ viewMode = "strategy", zoom = 0.45 } = {}) {
  _frameBatchActive = false;
  const isScoutCam = viewMode === "scout_cam";
  const nextLodMode = isScoutCam ? "scout" : "satellite";

  if (markersLayer && _lastLodMode !== nextLodMode) {
    markersLayer.classList.toggle("scout-cam-lod", isScoutCam);
    markersLayer.classList.toggle("satellite-lod", !isScoutCam);
    _lastLodMode = nextLodMode;
  }

  if (_frameCount === 0 || !camera) return;

  if (rt.labelDisplayMode === "hidden") {
    for (let i = 0; i < _frameCount; i++) {
      hideMarkerElement(_frameQueue[i].el);
    }
    _frameCount = 0;
    return;
  }

  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 800;
  const isCoarse = isCoarsePointerDevice();
  const px = playerPos.x;
  const pz = playerPos.z;

  for (let i = 0; i < _frameCount; i++) {
    const item = _frameQueue[i];
    item.dist = Math.hypot(item.x - px, item.z - pz);
    _projVec.set(item.x, item.y, item.z);
    _projVec.project(camera);
    if (_projVec.z > 1 || _projVec.z < -1) {
      item.onScreen = false;
      continue;
    }
    const sx = (_projVec.x * 0.5 + 0.5) * w;
    const sy = (-_projVec.y * 0.5 + 0.5) * h;
    item.sx = sx;
    item.sy = sy;
    item.onScreen =
      sx >= -VIEWPORT_MARGIN_PX &&
      sx <= w + VIEWPORT_MARGIN_PX &&
      sy >= -VIEWPORT_MARGIN_PX &&
      sy <= h + VIEWPORT_MARGIN_PX;
  }

  const slice = _frameQueue.slice(0, _frameCount);
  const decisions = isScoutCam
    ? resolveScoutMarkersLod(slice, { isCoarse })
    : resolveSatelliteMarkersLod(slice, { zoom, isCoarse });

  for (let i = 0; i < _frameCount; i++) {
    const item = _frameQueue[i];
    const dec = decisions[i];
    if (!dec || dec.mode === "hidden") {
      hideMarkerElement(item.el);
    } else {
      applyVisibleMarker(item.el, item.sx, item.sy, {
        mode: dec.mode,
        opacity: dec.opacity,
        isCoarse,
      });
    }
  }

  _frameCount = 0;
}
