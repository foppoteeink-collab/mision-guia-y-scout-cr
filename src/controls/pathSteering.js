// Pure path-smoothing, clearance line-of-sight, and corner-speed steering helpers
// shared by walking, jogging/sprinting, and Scout Bike locomotion (100% testable in Node).

export function normalizeSteeringMode(mode) {
  if (mode === "bike") return "bike";
  if (mode === "sprint" || mode === "jog") return "sprint";
  return "walk";
}

export function getRoutingSteeringParams(mode = "walk") {
  const m = normalizeSteeringMode(mode);
  if (m === "bike") {
    return {
      mode: "bike",
      losStepSize: 0.06,
      losClearance: 0.16,
      snapClearance: 0.12,
      reachRadius: 0.30,
      finalReachRadius: 0.16,
      cornerLookahead: 0.65,
      minCornerSpeedScale: 0.48,
      maxCostTolerance: 0.38,
    };
  }
  if (m === "sprint") {
    return {
      mode: "sprint",
      losStepSize: 0.06,
      losClearance: 0.12,
      snapClearance: 0.08,
      reachRadius: 0.24,
      finalReachRadius: 0.12,
      cornerLookahead: 0.45,
      minCornerSpeedScale: 0.62,
      maxCostTolerance: 0.35,
    };
  }
  return {
    mode: "walk",
    losStepSize: 0.06,
    losClearance: 0.10,
    snapClearance: 0.06,
    reachRadius: 0.20,
    finalReachRadius: 0.11,
    cornerLookahead: 0.30,
    minCornerSpeedScale: 0.78,
    maxCostTolerance: 0.35,
  };
}

/**
 * Fine-sampled line-of-sight check that enforces wall clearance AND optional surface-cost
 * preservation so string-pulling never pulls a street/sidewalk route through yards or walls.
 */
export function hasSafeLineOfSight(
  ax,
  az,
  bx,
  bz,
  {
    isWalkable,
    getCost = null,
    mode = "walk",
    clearance = null,
    stepSize = null,
    maxAllowedCost = Infinity,
  } = {}
) {
  if (typeof isWalkable !== "function") return true;
  const dist = Math.hypot(bx - ax, bz - az);
  if (dist < 1e-4) return true;

  const params = getRoutingSteeringParams(mode);
  const effStep = typeof stepSize === "number" && stepSize > 0 ? stepSize : params.losStepSize;
  const effClearance =
    typeof clearance === "number" && clearance >= 0 ? clearance : params.losClearance;
  const steps = Math.max(1, Math.ceil(dist / effStep));

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const px = ax + (bx - ax) * t;
    const pz = az + (bz - az) * t;
    if (!isWalkable(px, pz, effClearance)) return false;
    if (typeof getCost === "function" && Number.isFinite(maxAllowedCost)) {
      const sampleCost = getCost(px, pz, params.mode);
      if (sampleCost > maxAllowedCost) return false;
    }
  }
  return true;
}

/**
 * Cost-aware string-pulling: removes A* staircase jitter along straight or gently curved
 * streets/sidewalks while strictly preserving street/sidewalk preference and wall clearance.
 */
export function smoothSmartPath(
  startPos,
  rawPath,
  { isWalkable, getCost = null, mode = "walk" } = {}
) {
  if (!Array.isArray(rawPath) || rawPath.length <= 1) return rawPath || [];
  if (typeof isWalkable !== "function") return rawPath;

  const params = getRoutingSteeringParams(mode);
  const pts = [startPos, ...rawPath];
  const smoothed = [];
  let anchorIdx = 0;

  while (anchorIdx < pts.length - 1) {
    let nextIdx = anchorIdx + 1;
    const anchorPt = pts[anchorIdx];
    const anchorCost =
      typeof getCost === "function" ? getCost(anchorPt.x, anchorPt.z, params.mode) : 1.0;

    for (let probe = pts.length - 1; probe > anchorIdx + 1; probe--) {
      const probePt = pts[probe];
      let maxAllowedCost = Infinity;
      if (typeof getCost === "function") {
        const probeCost = getCost(probePt.x, probePt.z, params.mode);
        const finiteAnchor = Number.isFinite(anchorCost) ? anchorCost : 1.5;
        const finiteProbe = Number.isFinite(probeCost) ? probeCost : 1.5;
        maxAllowedCost = Math.max(finiteAnchor, finiteProbe) + params.maxCostTolerance;
      }

      if (
        hasSafeLineOfSight(anchorPt.x, anchorPt.z, probePt.x, probePt.z, {
          isWalkable,
          getCost,
          mode: params.mode,
          clearance: params.losClearance,
          stepSize: params.losStepSize,
          maxAllowedCost,
        })
      ) {
        nextIdx = probe;
        break;
      }
    }

    smoothed.push(pts[nextIdx]);
    anchorIdx = nextIdx;
  }

  return smoothed;
}

/**
 * Smoothly slows down before sharp corners (especially on Scout Bike and jogging)
 * so momentum never carries the avatar into a building corner during a turn.
 */
export function computeCornerSpeedScale(playerPos, nextWp, afterWp, mode = "walk") {
  if (!playerPos || !nextWp || !afterWp) return 1.0;
  const params = getRoutingSteeringParams(mode);

  const v1x = nextWp.x - playerPos.x;
  const v1z = nextWp.z - playerPos.z;
  const d1 = Math.hypot(v1x, v1z);
  if (d1 < 1e-4 || d1 > params.cornerLookahead) return 1.0;

  const v2x = afterWp.x - nextWp.x;
  const v2z = afterWp.z - nextWp.z;
  const d2 = Math.hypot(v2x, v2z);
  if (d2 < 1e-4) return 1.0;

  const cosAngle = Math.max(-1, Math.min(1, (v1x * v2x + v1z * v2z) / (d1 * d2)));
  // Straight (cos >= 0.85, < ~32 deg) needs no slowdown
  if (cosAngle >= 0.85) return 1.0;

  const turnSeverity = Math.min(1, Math.max(0, (0.85 - cosAngle) / 1.45));
  const proximity = 1 - d1 / params.cornerLookahead;
  const slowdown = turnSeverity * proximity;
  return 1.0 - slowdown * (1.0 - params.minCornerSpeedScale);
}
