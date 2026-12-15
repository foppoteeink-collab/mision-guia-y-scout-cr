import { CENTRAL_PARK_BOUNDS, MINI_PLANCHE } from "../config/constants.js";

// Exact Boulevard axis measured from OBJ (N-S with two parallel streets on either side):
// z < -4: x ≈ 1.48 | z >= -4: curves smoothly from x ≈ 1.15 down to x ≈ -1.15 at z = 10
export function getBoulevardCenterX(wz) {
  if (wz < -4) return 1.48;
  return 0.92 - 0.195 * wz;
}

export function isOnBoulevard(wx, wz, halfWidth = 1.05) {
  return Math.abs(wx - getBoulevardCenterX(wz)) < halfWidth && Math.abs(wz) < 18.5;
}

export function isInCentralPark(wx, wz) {
  const eastEdge = Math.min(CENTRAL_PARK_BOUNDS.maxX, getBoulevardCenterX(wz) - 0.58);
  return (
    wx >= CENTRAL_PARK_BOUNDS.minX &&
    wx <= eastEdge &&
    wz >= CENTRAL_PARK_BOUNDS.minZ &&
    wz <= CENTRAL_PARK_BOUNDS.maxZ
  );
}

export function isInMiniPlanche(wx, wz, pad = 0) {
  return (
    Math.abs(wx - MINI_PLANCHE.x) <= MINI_PLANCHE.w * 0.5 + pad &&
    Math.abs(wz - MINI_PLANCHE.z) <= MINI_PLANCHE.d * 0.5 + pad
  );
}

// Deterministic LCG PRNG for procedural Costa Rican flora & barrio placement
export function createSeededRng(seed = 102026) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
