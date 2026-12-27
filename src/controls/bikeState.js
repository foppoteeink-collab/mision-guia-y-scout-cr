import { WALK_SPEED, SPRINT_SPEED, BIKE_SPEED } from "../config/constants.js";

// Dedicated locomotion physics constants (foot vs Scout Bike)
export const FOOT_ACCEL_TAU = 0.048;
export const FOOT_DECEL_TAU = 0.036;
export const FOOT_TURN_RATE = 16.5;

export const BIKE_ACCEL_TAU = 0.105;
export const BIKE_DECEL_TAU = 0.095;
export const BIKE_TURN_RATE = 11.5;

/**
 * Pure state transition for mounting/dismounting the Scout Bike.
 * - Requires `bikeUnlocked === true` to mount.
 * - Blocks mounting while any minigame is active.
 * - Dismounting is always allowed.
 * - Activating bike disables sprint toggle (`isMobileSprintOn = false`).
 */
export function resolveBikeStateTransition(
  {
    bikeUnlocked = true,
    bikeActive = false,
    isMobileSprintOn = false,
    minigameActive = false,
    onBoulevardMedian = false,
  } = {},
  desiredActive
) {
  const target = Boolean(desiredActive);

  if (!target) {
    return {
      changed: Boolean(bikeActive),
      allowed: true,
      reason: "dismounted",
      bikeActive: false,
      isMobileSprintOn: Boolean(isMobileSprintOn),
    };
  }

  if (!bikeUnlocked) {
    return {
      changed: false,
      allowed: false,
      reason: "locked",
      bikeActive: false,
      isMobileSprintOn: Boolean(isMobileSprintOn),
    };
  }

  if (minigameActive) {
    return {
      changed: Boolean(bikeActive),
      allowed: false,
      reason: "minigame_active",
      bikeActive: false,
      isMobileSprintOn: Boolean(isMobileSprintOn),
    };
  }

  if (onBoulevardMedian) {
    return {
      changed: Boolean(bikeActive),
      allowed: false,
      reason: "on_boulevard_median",
      bikeActive: false,
      isMobileSprintOn: Boolean(isMobileSprintOn),
    };
  }

  return {
    changed: !bikeActive || Boolean(isMobileSprintOn),
    allowed: true,
    reason: "mounted",
    bikeActive: true,
    isMobileSprintOn: false,
  };
}

/**
 * Resolves effective max movement speed & physics parameters for the current frame.
 */
export function resolveLocomotionProfile({
  bikeActive = false,
  bikeUnlocked = true,
  minigameActive = false,
  activeMgMode = null,
  sprinting = false,
} = {}) {
  const effectiveBike = Boolean(bikeActive && bikeUnlocked && !minigameActive);
  if (effectiveBike) {
    return {
      mode: "bike",
      bikeActive: true,
      maxSpeed: BIKE_SPEED,
      accelTau: BIKE_ACCEL_TAU,
      decelTau: BIKE_DECEL_TAU,
      turnRate: BIKE_TURN_RATE,
    };
  }

  const effWalkSpeed = activeMgMode === "panuelo" ? WALK_SPEED * 1.55 : WALK_SPEED;
  const effSprintSpeed = activeMgMode === "panuelo" ? SPRINT_SPEED * 1.15 : SPRINT_SPEED;
  return {
    mode: sprinting ? "sprint" : "walk",
    bikeActive: false,
    maxSpeed: sprinting ? effSprintSpeed : effWalkSpeed,
    accelTau: FOOT_ACCEL_TAU,
    decelTau: FOOT_DECEL_TAU,
    turnRate: FOOT_TURN_RATE,
  };
}
