import * as THREE from "three";

/**
 * Distance-culling & AI/animation throttle configuration per camera mode
 * (World Explorer / Lunexus-style optimization adapted to Guía y Scout Rush's 3 cameras).
 *
 * All distances are measured in 2D XZ world units from `camTarget`.
 */
export const CAMERA_CULL_RADII = Object.freeze({
  scout_cam: Object.freeze({
    // Full limb/wing animation & per-frame AI update radius
    entityActiveRadius: 13.5,
    // Beyond activeRadius up to hideRadius: skip limb/wing animation & throttle position updates
    entityHideRadius: 21.0,
    // Behind-camera culling in Scout Cam (only beyond safe near buffer so fast camera turns never pop)
    behindThrottleRadius: 8.5,
    behindHideRadius: 14.0,
    // Ambient sector animation pause radius (distance to sector XZ AABB)
    ambientAnimRadius: 15.0,
    // Peripheral sector visual hide / show radii (with hysteresis to prevent boundary flicker)
    sectorHideDist: 21.0,
    sectorShowDist: 19.0,
  }),
  strategy: Object.freeze({
    // Medium "vertical" camera: wider active radius, never hides sectors or entities
    entityActiveRadius: 22.0,
    entityHideRadius: Infinity,
    behindThrottleRadius: Infinity,
    behindHideRadius: Infinity,
    ambientAnimRadius: Infinity,
    sectorHideDist: Infinity,
    sectorShowDist: Infinity,
  }),
  satellite: Object.freeze({
    // Top-down satellite overview: full neighborhood visible & active
    entityActiveRadius: 36.0,
    entityHideRadius: Infinity,
    behindThrottleRadius: Infinity,
    behindHideRadius: Infinity,
    ambientAnimRadius: Infinity,
    sectorHideDist: Infinity,
    sectorShowDist: Infinity,
  }),
});

export function getCullConfigForViewMode(viewMode) {
  if (viewMode === "scout_cam") return CAMERA_CULL_RADII.scout_cam;
  if (viewMode === "satellite") return CAMERA_CULL_RADII.satellite;
  return CAMERA_CULL_RADII.strategy;
}

/**
 * Exact 2D XZ distance from point (px, pz) to an axis-aligned box [minX, maxX] x [minZ, maxZ].
 * Returns 0 if the point is inside the box.
 */
export function distanceToXZBox(px, pz, box) {
  const dx = px < box.minX ? box.minX - px : px > box.maxX ? px - box.maxX : 0;
  const dz = pz < box.minZ ? box.minZ - pz : pz > box.maxZ ? pz - box.maxZ : 0;
  return Math.hypot(dx, dz);
}

/**
 * Evaluates entity update tier ("full" | "throttle" | "sleep_hidden") for a single
 * pedestrian or fauna actor using 2D XZ distance from camTarget and optional camera forward vector.
 */
export function evaluateEntityCullState(entityX, entityZ, cullCtx) {
  if (!cullCtx) return "full";
  const cfg = getCullConfigForViewMode(cullCtx.viewMode);
  const dx = entityX - cullCtx.targetX;
  const dz = entityZ - cullCtx.targetZ;
  const distSq = dx * dx + dz * dz;

  const isScout = cullCtx.viewMode === "scout_cam";
  if (isScout) {
    const hideR = cfg.entityHideRadius;
    if (distSq > hideR * hideR) return "sleep_hidden";

    if (
      Number.isFinite(cullCtx.camFwdX) &&
      Number.isFinite(cullCtx.camFwdZ) &&
      distSq > cfg.behindThrottleRadius * cfg.behindThrottleRadius
    ) {
      const dist = Math.sqrt(distSq);
      const dot = dx * cullCtx.camFwdX + dz * cullCtx.camFwdZ;
      if (dot < -0.35 * dist) {
        if (dist > cfg.behindHideRadius) return "sleep_hidden";
        return "throttle";
      }
    }
  }

  const activeR = cfg.entityActiveRadius;
  if (distSq > activeR * activeR) return "throttle";
  return "full";
}

const _tmpBox3 = new THREE.Box3();

/**
 * Creates a lightweight visual-only sector visibility manager.
 * - Never touches collision grids, triggers, bus stops, or mission logic.
 * - Keeps ALL registered sectors visible in `satellite` and `strategy` (vertical) cameras.
 * - In `scout_cam`, hides distant peripheral sectors beyond their calibrated XZ edge distance
 *   (with hysteresis) and restores `visible = true` smoothly when approaching.
 */
export function createSectorVisibilityController() {
  const sectors = [];

  function registerSector({
    id,
    group,
    hideDist = CAMERA_CULL_RADII.scout_cam.sectorHideDist,
    showDist = CAMERA_CULL_RADII.scout_cam.sectorShowDist,
    animDist = CAMERA_CULL_RADII.scout_cam.ambientAnimRadius,
    bounds = null,
  }) {
    if (!group) return null;

    let xzBounds = bounds;
    if (!xzBounds) {
      group.updateMatrixWorld(true);
      _tmpBox3.setFromObject(group);
      if (_tmpBox3.isEmpty()) return null;
      xzBounds = {
        minX: _tmpBox3.min.x,
        maxX: _tmpBox3.max.x,
        minZ: _tmpBox3.min.z,
        maxZ: _tmpBox3.max.z,
      };
    }

    const entry = {
      id: id || group.name || `sector_${sectors.length}`,
      group,
      bounds: xzBounds,
      hideDist,
      showDist: Math.min(showDist, hideDist - 1.0),
      animDist,
      lastDist: 0,
      isAnimActive: true,
    };
    sectors.push(entry);
    return entry;
  }

  /**
   * Updates `group.visible` for all registered sectors based on `camTarget` and `cameraMode`.
   * Also updates each sector's `isAnimActive` flag so ambient animations can pause when out of range.
   */
  function updateSectorVisibility(camTarget, cameraMode, inMinigameArena = false) {
    const isScout = cameraMode === "scout_cam" && !inMinigameArena;
    const tx = camTarget ? camTarget.x : 0;
    const tz = camTarget ? camTarget.z : 0;

    for (let i = 0; i < sectors.length; i++) {
      const s = sectors[i];
      if (!isScout) {
        if (!s.group.visible) s.group.visible = true;
        s.isAnimActive = true;
        s.lastDist = 0;
        continue;
      }

      const dist = distanceToXZBox(tx, tz, s.bounds);
      s.lastDist = dist;

      if (s.group.visible) {
        if (dist > s.hideDist) {
          s.group.visible = false;
        }
      } else if (dist <= s.showDist) {
        s.group.visible = true;
      }

      s.isAnimActive = s.group.visible && dist <= s.animDist;
    }
  }

  function isSectorAnimActive(id, camTarget, cameraMode, inMinigameArena = false) {
    if (cameraMode !== "scout_cam" || inMinigameArena) return true;
    for (let i = 0; i < sectors.length; i++) {
      const s = sectors[i];
      if (s.id === id) return s.isAnimActive;
    }
    return true;
  }

  return {
    registerSector,
    updateSectorVisibility,
    isSectorAnimActive,
    getSectors: () => sectors,
  };
}
