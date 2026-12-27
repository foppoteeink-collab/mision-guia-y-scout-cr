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
      losClearance: 0.14,
      snapClearance: 0.10,
      reachRadius: 0.34,
      finalReachRadius: 0.16,
      lookaheadDist: 0.56,
      cornerLookahead: 0.62,
      minCornerSpeedScale: 0.54,
      maxCostTolerance: 0.50,
    };
  }
  if (m === "sprint") {
    return {
      mode: "sprint",
      losStepSize: 0.06,
      losClearance: 0.10,
      snapClearance: 0.07,
      reachRadius: 0.28,
      finalReachRadius: 0.12,
      lookaheadDist: 0.46,
      cornerLookahead: 0.44,
      minCornerSpeedScale: 0.70,
      maxCostTolerance: 0.45,
    };
  }
  return {
    mode: "walk",
    losStepSize: 0.06,
    losClearance: 0.08,
    snapClearance: 0.05,
    reachRadius: 0.24,
    finalReachRadius: 0.11,
    lookaheadDist: 0.36,
    cornerLookahead: 0.30,
    minCornerSpeedScale: 0.84,
    maxCostTolerance: 0.45,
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
 * Samples the integrated surface cost along a straight segment [a -> b].
 * Returns Infinity if any sample is non-walkable or exceeds maxAllowedCost.
 */
function evaluateSegmentSurfaceCost(ax, az, bx, bz, getCost, mode, stepSize) {
  const dist = Math.hypot(bx - ax, bz - az);
  if (dist < 1e-4) return 0;
  const steps = Math.max(1, Math.ceil(dist / stepSize));
  const segStep = dist / steps;
  let total = 0;
  for (let i = 1; i <= steps; i++) {
    const t = (i - 0.5) / steps;
    const px = ax + (bx - ax) * t;
    const pz = az + (bz - az) * t;
    const c = getCost(px, pz, mode);
    if (!Number.isFinite(c)) return Infinity;
    total += c * segStep;
  }
  return total;
}

/**
 * Cost-aware string-pulling: removes A* staircase jitter along straight or gently curved
 * streets/sidewalks while strictly preserving street/sidewalk preference and wall clearance.
 * Never cuts corners across sidewalks (bike) or roads (walk/sprint), even when start or
 * destination sits on a non-preferred transition surface.
 */
export function smoothSmartPath(
  startPos,
  rawPath,
  { isWalkable, getCost = null, mode = "walk" } = {}
) {
  if (!Array.isArray(rawPath) || rawPath.length <= 1) return rawPath || [];
  if (rawPath.isDirectedLanePath) return rawPath;
  if (typeof isWalkable !== "function") return rawPath;

  const params = getRoutingSteeringParams(mode);
  const pts = [startPos, ...rawPath];
  const hasCost = typeof getCost === "function";

  // Precompute per-point surface cost and cumulative integrated cost along the raw A* polyline
  const ptCosts = hasCost
    ? pts.map((p) => {
        const c = getCost(p.x, p.z, params.mode);
        return Number.isFinite(c) ? c : 1.5;
      })
    : null;
  const cumRawCost = hasCost ? new Float64Array(pts.length) : null;
  if (hasCost) {
    cumRawCost[0] = 0;
    for (let i = 1; i < pts.length; i++) {
      const segCost = evaluateSegmentSurfaceCost(
        pts[i - 1].x,
        pts[i - 1].z,
        pts[i].x,
        pts[i].z,
        getCost,
        params.mode,
        params.losStepSize
      );
      cumRawCost[i] = cumRawCost[i - 1] + (Number.isFinite(segCost) ? segCost : 1e6);
    }
  }

  const smoothed = [];
  let anchorIdx = 0;

  while (anchorIdx < pts.length - 1) {
    let nextIdx = anchorIdx + 1;
    const anchorPt = pts[anchorIdx];
    const anchorCost = hasCost ? ptCosts[anchorIdx] : 1.0;

    for (let probe = pts.length - 1; probe > anchorIdx + 1; probe--) {
      const probePt = pts[probe];
      let maxAllowedCost = Infinity;
      if (hasCost) {
        const probeCost = ptCosts[probe];
        let maxInteriorCost = 0;
        for (let k = anchorIdx + 1; k < probe; k++) {
          if (ptCosts[k] > maxInteriorCost) maxInteriorCost = ptCosts[k];
        }
        // Cap per-sample cost tightly: if interior points sit on a preferred surface
        // (e.g. road for bike, sidewalk for walk), do not let a high-cost endpoint
        // relax the tolerance and pull the whole segment off that surface.
        const endpointCeiling = Math.max(anchorCost, probeCost);
        const strictCeiling =
          maxInteriorCost > 0 && maxInteriorCost + 0.5 < endpointCeiling
            ? Math.max(Math.min(anchorCost, probeCost), maxInteriorCost)
            : endpointCeiling;
        maxAllowedCost = strictCeiling + params.maxCostTolerance;
      }

      if (
        !hasSafeLineOfSight(anchorPt.x, anchorPt.z, probePt.x, probePt.z, {
          isWalkable,
          getCost,
          mode: params.mode,
          clearance: params.losClearance,
          stepSize: params.losStepSize,
          maxAllowedCost,
        })
      ) {
        continue;
      }

      // Reject any shortcut whose integrated surface cost is worse than the A* polyline
      if (hasCost) {
        const rawSpanCost = cumRawCost[probe] - cumRawCost[anchorIdx];
        const directSpanCost = evaluateSegmentSurfaceCost(
          anchorPt.x,
          anchorPt.z,
          probePt.x,
          probePt.z,
          getCost,
          params.mode,
          params.losStepSize
        );
        if (directSpanCost > rawSpanCost * 1.02 + 1e-4) {
          continue;
        }
      }

      nextIdx = probe;
      break;
    }

    smoothed.push(pts[nextIdx]);
    anchorIdx = nextIdx;
  }

  return smoothed;
}

/**
 * Smoothly slows down before real sharp corners (> ~44 deg, especially on Scout Bike)
 * while ignoring minor polyline kinks so travel along curves stays fluid.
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
  // Gentle curves (cos >= 0.72, < ~44 deg) need no slowdown
  if (cosAngle >= 0.72) return 1.0;

  const turnSeverity = Math.min(1, Math.max(0, (0.72 - cosAngle) / 1.05));
  const proximity = 1 - d1 / params.cornerLookahead;
  const slowdown = turnSeverity * proximity;
  return 1.0 - slowdown * (1.0 - params.minCornerSpeedScale);
}

/**
 * Pure Pursuit lookahead steering: picks a smooth target point along the active polyline
 * at `lookaheadDist` ahead of `playerPos` so walking, jogging, and cycling flow naturally
 * around curves instead of jerking vertex-to-vertex. Never cuts across walls/obstacles.
 */
export function computePurePursuitTarget(
  playerPos,
  path,
  mode = "walk",
  { isWalkable = null, getCost = null } = {}
) {
  if (!playerPos || !Array.isArray(path) || path.length === 0) return null;
  const firstWp = path[0];
  if (path.length === 1) return { x: firstWp.x, z: firstWp.z };

  const params = getRoutingSteeringParams(mode);
  const lookahead = params.lookaheadDist || 0.4;
  const distToFirst = Math.hypot(firstWp.x - playerPos.x, firstWp.z - playerPos.z);

  // If the first waypoint is already farther than our lookahead distance, steer straight toward it
  if (distToFirst >= lookahead) {
    return { x: firstWp.x, z: firstWp.z };
  }

  let remaining = lookahead - distToFirst;
  let candX = firstWp.x;
  let candZ = firstWp.z;

  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    if (segLen < 1e-5) continue;
    if (remaining <= segLen) {
      const t = remaining / segLen;
      candX = a.x + (b.x - a.x) * t;
      candZ = a.z + (b.z - a.z) * t;
      break;
    }
    remaining -= segLen;
    candX = b.x;
    candZ = b.z;
  }

  // Guard: never let Pure Pursuit cut diagonally across a wall, median, or off-surface corner
  if (typeof isWalkable === "function") {
    let maxAllowedCost = Infinity;
    if (typeof getCost === "function") {
      const c0 = getCost(playerPos.x, playerPos.z, params.mode);
      const c1 = getCost(firstWp.x, firstWp.z, params.mode);
      const base = Math.max(Number.isFinite(c0) ? c0 : 1.0, Number.isFinite(c1) ? c1 : 1.0);
      maxAllowedCost = base + params.maxCostTolerance;
    }
    if (
      !hasSafeLineOfSight(playerPos.x, playerPos.z, candX, candZ, {
        isWalkable,
        getCost,
        mode: params.mode,
        clearance: Math.max(0.04, params.losClearance * 0.65),
        stepSize: params.losStepSize,
        maxAllowedCost,
      })
    ) {
      return { x: firstWp.x, z: firstWp.z };
    }
  }

  return { x: candX, z: candZ };
}
