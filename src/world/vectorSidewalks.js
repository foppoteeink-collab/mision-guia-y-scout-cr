import * as THREE from "three";
import { CURB_HEIGHT } from "../config/constants.js";
import {
  BOULEVARD_END_Z,
  RUTA_207_AV66_X,
  RUTA_207_HALF_WIDTH,
  SOUTH_PHASE2_POLYLINES,
  SOUTH_STREET_HALF_WIDTH,
  getPolylineDistance,
  getAv62ACenterZ,
  getAv62CenterZ,
  getAv66AEastCenterZ,
  getAv66EastCenterZ,
  getAv66WestCenterZ,
  getAv68CenterZ,
  getBulevarEndPlazaSignedDist,
  getBoulevardCenterX,
  getCalle43CenterX,
  getCalle45ACenterX,
  getCalle45CenterX,
  getCalle47CenterX,
  getCentralParkSignedDist,
  getDiag66ElevationOffset,
  getRuta207SectorCenterX,
} from "./geometry.js";
import { WORLD_PALETTE, clampAlbedoHex } from "./artDirection.js";

// ============================================================================
// 3D VECTOR SIDEWALK & CURB EXTRUSION ENGINE (Option 1 — Ruler-Straight Curbs)
// Converts the smooth road SDF into clean, Douglas-Peucker straightened,
// corner-filleted 2D urban block polygons and extrudes them into real 3D
// solid sidewalk slabs with crisp vertical beveled curb walls (zero discard!).
// ============================================================================

// Canonical uniform pedestrian sidewalk width (world units) shared by the 3D curb shader & house setbacks
export const UNIFORM_SIDEWALK_WIDTH = 0.22;
// World-unit span encoded into urbanMaskTex channel R (0.5 = exact 3D curb, +/-1.2 world units)
export const CURB_SDF_ENCODE_SPAN = 2.4;

export function computeSignedPolygonArea(pts) {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.z - b.x * a.z;
  }
  return area * 0.5;
}

export function isPointInPolygonXZ(px, pz, poly) {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect =
      zi > pz !== zj > pz &&
      px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// Point-to-segment perpendicular distance in XZ
function pointToSegmentDistXZ(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-12) return Math.hypot(p.x - a.x, p.z - a.z);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

function douglasPeuckerOpen(pts, epsilon) {
  if (pts.length <= 2) return pts.slice();
  let maxDist = -1;
  let splitIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = pointToSegmentDistXZ(pts[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }
  if (maxDist > epsilon) {
    const left = douglasPeuckerOpen(pts.slice(0, splitIdx + 1), epsilon);
    const right = douglasPeuckerOpen(pts.slice(splitIdx), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

/**
 * Closed-loop architectural simplification:
 * 1) Anchors the loop at its sharpest true corner so straight block edges are never split
 * 2) Runs Douglas-Peucker to collapse wavy pixel ripples into ruler-straight segments
 * 3) Merges nearly-collinear vertices and tiny micro-jogs (< minEdgeLen)
 */
export function simplifyClosedPolygon(pts, epsilon = 0.068, minEdgeLen = 0.09) {
  if (!pts || pts.length < 3) return [];

  // Deduplicate near-identical consecutive points first
  const clean = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) > 1e-4) {
      clean.push({ x: p.x, z: p.z });
    }
  }
  if (clean.length > 2) {
    const first = clean[0];
    const last = clean[clean.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) <= 1e-4) {
      clean.pop();
    }
  }
  if (clean.length < 3) return [];

  // Find sharpest corner using local chord window so DP anchors on true street corners
  const n = clean.length;
  const step = Math.min(4, Math.max(1, Math.floor(n / 16)));
  let anchorIdx = 0;
  let minDot = 2.0;
  for (let i = 0; i < n; i++) {
    const prev = clean[(i - step + n) % n];
    const curr = clean[i];
    const next = clean[(i + step) % n];
    const v1x = curr.x - prev.x;
    const v1z = curr.z - prev.z;
    const v2x = next.x - curr.x;
    const v2z = next.z - curr.z;
    const l1 = Math.hypot(v1x, v1z);
    const l2 = Math.hypot(v2x, v2z);
    if (l1 < 1e-6 || l2 < 1e-6) continue;
    const dot = (v1x * v2x + v1z * v2z) / (l1 * l2);
    if (dot < minDot) {
      minDot = dot;
      anchorIdx = i;
    }
  }

  // Rotate loop to start at anchorIdx and find farthest vertex to split into 2 open chains
  const rotated = [];
  for (let i = 0; i < n; i++) {
    rotated.push(clean[(anchorIdx + i) % n]);
  }
  let farIdx = Math.floor(n / 2);
  let maxDistSq = -1;
  const a0 = rotated[0];
  for (let i = 1; i < n; i++) {
    const dx = rotated[i].x - a0.x;
    const dz = rotated[i].z - a0.z;
    const dSq = dx * dx + dz * dz;
    if (dSq > maxDistSq) {
      maxDistSq = dSq;
      farIdx = i;
    }
  }

  const chainA = rotated.slice(0, farIdx + 1);
  const chainB = rotated.slice(farIdx).concat([rotated[0]]);
  const simpA = douglasPeuckerOpen(chainA, epsilon);
  const simpB = douglasPeuckerOpen(chainB, epsilon);
  let poly = simpA.slice(0, -1).concat(simpB.slice(0, -1));

  // Iterative collinear & micro-jog cleanup (keeps true 90-degree corners sharp, removes tiny residual kinks)
  for (let pass = 0; pass < 3 && poly.length >= 4; pass++) {
    const nextPoly = [];
    const m = poly.length;
    for (let i = 0; i < m; i++) {
      const prev = poly[(i - 1 + m) % m];
      const curr = poly[i];
      const next = poly[(i + 1) % m];
      const d1 = Math.hypot(curr.x - prev.x, curr.z - prev.z);
      const d2 = Math.hypot(next.x - curr.x, next.z - curr.z);
      if (d1 < 1e-4) continue;
      const dot =
        ((curr.x - prev.x) * (next.x - curr.x) + (curr.z - prev.z) * (next.z - curr.z)) /
        Math.max(1e-8, d1 * d2);
      const dev = pointToSegmentDistXZ(curr, prev, next);
      // Drop nearly collinear mid-points (dot > 0.992) or tiny scan bumps (dev < epsilon * 0.72)
      if ((dot > 0.992 && dev < epsilon * 1.15) || (Math.min(d1, d2) < minEdgeLen && dev < epsilon * 0.85)) {
        continue;
      }
      nextPoly.push(curr);
    }
    if (nextPoly.length === poly.length || nextPoly.length < 3) break;
    poly = nextPoly;
  }

  return poly.length >= 3 ? poly : [];
}

function wrapAnglePi(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function segmentsProperlyIntersectXZ(a, b, c, d) {
  const cross = (p, q, r) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
    ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

function hasSelfIntersectionXZ(pts) {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j];
      const d = pts[(j + 1) % n];
      if (segmentsProperlyIntersectXZ(a, b, c, d)) return true;
    }
  }
  return false;
}

/**
 * Architectural street-grid regularization:
 * 1) Collapses wavy mid-block multi-segment chains into single mathematically straight faces
 *    while preserving genuine curves (circular map rim, Boulevard Calle 39, roundabouts)
 * 2) Snaps straight block faces within ±maxAngleDeg to the block's dominant orthogonal street grid
 *    (aligning with El Bosque's 0.23 rad axis when consistent so opposite street curbs are 100% parallel)
 * 3) Merges co-axial dog-legs and micro-step notches (<= maxMergeOffset) into unbroken ruler-straight curbs
 * 4) Recomputes corner vertices via exact line-line intersection with strict vertex-shift & self-intersection guards
 */
export function regularizeBlockEdgesToStreetGrid(
  pts,
  {
    streetAngle = 0.23,
    maxAngleDeg = 8.5,
    minEdgeLen = 0.45,
    maxMergeOffset = 0.16,
    maxVertexShift = 0.18,
    collinearTurnDeg = 11.5,
    collinearMaxDev = 0.15,
    isProtectedPoint = null,
  } = {}
) {
  if (!pts || pts.length < 4) return pts ? pts.slice() : [];

  const origArea = computeSignedPolygonArea(pts);
  const origAbsArea = Math.abs(origArea);
  if (origAbsArea < 0.05) return pts.slice();

  const isEdgeProtected = (a, b) => {
    if (!isProtectedPoint) return false;
    return (
      isProtectedPoint(a.x, a.z) ||
      isProtectedPoint(b.x, b.z) ||
      isProtectedPoint((a.x + b.x) * 0.5, (a.z + b.z) * 0.5)
    );
  };

  // Phase 1: Collapse wavy mid-block near-collinear chains into single straight segments
  const turnMaxRad = (collinearTurnDeg * Math.PI) / 180;
  const maxCumTurnRad = (14.5 * Math.PI) / 180;
  let poly = pts.map((p) => ({ x: p.x, z: p.z }));

  {
    const n = poly.length;
    // Rotate loop to start on a sharp corner or protected point so straight faces aren't split across index 0
    let startIdx = 0;
    for (let i = 0; i < n; i++) {
      const prev = poly[(i - 1 + n) % n];
      const curr = poly[i];
      const next = poly[(i + 1) % n];
      if (isProtectedPoint && isProtectedPoint(curr.x, curr.z)) {
        startIdx = i;
        break;
      }
      const a1 = Math.atan2(curr.z - prev.z, curr.x - prev.x);
      const a2 = Math.atan2(next.z - curr.z, next.x - curr.x);
      if (Math.abs(wrapAnglePi(a2 - a1)) > turnMaxRad) {
        startIdx = i;
        break;
      }
    }
    const rot = [];
    for (let i = 0; i < n; i++) rot.push(poly[(startIdx + i) % n]);

    const merged = [rot[0]];
    let i = 0;
    while (i < n) {
      let end = i + 1;
      let cumTurn = 0;
      let prevAng = Math.atan2(
        rot[end % n].z - rot[i].z,
        rot[end % n].x - rot[i].x
      );
      if (!isEdgeProtected(rot[i], rot[end % n])) {
        while (end < n) {
          const nextIdx = end + 1;
          const pCurr = rot[end % n];
          const pNext = rot[nextIdx % n];
          if (isEdgeProtected(pCurr, pNext)) break;
          const nextAng = Math.atan2(pNext.z - pCurr.z, pNext.x - pCurr.x);
          const turn = wrapAnglePi(nextAng - prevAng);
          if (Math.abs(turn) > turnMaxRad) break;
          if (Math.abs(cumTurn + turn) > maxCumTurnRad) break;

          // Verify all intermediate points stay within collinearMaxDev of chord rot[i] -> pNext
          let maxDev = 0;
          for (let k = i + 1; k <= end; k++) {
            const d = pointToSegmentDistXZ(rot[k % n], rot[i], pNext);
            if (d > maxDev) maxDev = d;
          }
          if (maxDev > collinearMaxDev) break;

          cumTurn += turn;
          prevAng = nextAng;
          end = nextIdx;
        }
      }
      if (end < n) {
        merged.push(rot[end]);
      }
      i = end;
    }
    if (merged.length >= 3) {
      poly = merged;
    }
  }

  if (poly.length < 3) return pts.slice();

  // Phase 2: Detect dominant orthogonal street orientation (4-fold circular mean)
  let sumCos4 = 0;
  let sumSin4 = 0;
  let totalW = 0;
  const m = poly.length;
  for (let i = 0; i < m; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % m];
    if (isEdgeProtected(a, b)) continue;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.85) continue;
    const ang = Math.atan2(b.z - a.z, b.x - a.x);
    const w = len * len;
    sumCos4 += w * Math.cos(4 * ang);
    sumSin4 += w * Math.sin(4 * ang);
    totalW += w;
  }

  let baseAngle = streetAngle;
  if (totalW > 0) {
    const coherence = Math.hypot(sumCos4, sumSin4) / totalW;
    if (coherence > 0.35) {
      const domAngle = 0.25 * Math.atan2(sumSin4, sumCos4);
      // Compare domAngle to global El Bosque streetAngle modulo PI/2
      const kNearest = Math.round((domAngle - streetAngle) / (Math.PI * 0.5));
      const diff = Math.abs(wrapAnglePi(domAngle - (streetAngle + kNearest * Math.PI * 0.5)));
      baseAngle = diff <= (7.5 * Math.PI) / 180 ? streetAngle : domAngle;
    }
  }

  // Phase 3: Snap qualifying edges to exact orthogonal axes (baseAngle + k * PI/2)
  const maxAngleRad = (maxAngleDeg * Math.PI) / 180;
  let edges = [];
  for (let i = 0; i < m; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % m];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const prot = isEdgeProtected(a, b);
    const ang = Math.atan2(dz, dx);
    const mid = { x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 };

    let snapped = false;
    let axis = -1;
    let ux = dx / len;
    let uz = dz / len;

    if (!prot && len >= minEdgeLen) {
      const k = Math.round((ang - baseAngle) / (Math.PI * 0.5));
      const snappedAng = baseAngle + k * Math.PI * 0.5;
      const err = Math.abs(wrapAnglePi(ang - snappedAng));
      if (err <= maxAngleRad) {
        snapped = true;
        axis = ((k % 4) + 4) % 4;
        ux = Math.cos(snappedAng);
        uz = Math.sin(snappedAng);
      }
    }

    const nx = -uz;
    const nz = ux;
    const offset = mid.x * nx + mid.z * nz;
    edges.push({
      a,
      b,
      p0: mid,
      ux,
      uz,
      nx,
      nz,
      offset,
      len,
      snapped,
      axis,
      prot,
    });
  }

  if (edges.length < 3) return pts.slice();

  // Merge consecutive co-axial snapped edges AND eliminate tiny step notches (<= maxMergeOffset)
  for (let pass = 0; pass < 3 && edges.length >= 4; pass++) {
    let changed = false;
    const nextEdges = [];
    const kLen = edges.length;
    const skip = new Uint8Array(kLen);

    for (let i = 0; i < kLen; i++) {
      if (skip[i]) continue;
      const e0 = edges[i];
      const i1 = (i + 1) % kLen;
      const e1 = edges[i1];

      // Case A: Two directly consecutive edges snapped to the same axis within maxMergeOffset
      if (
        !skip[i1] &&
        e0.snapped &&
        e1.snapped &&
        e0.axis === e1.axis &&
        Math.abs(e0.offset - e1.offset) <= maxMergeOffset
      ) {
        const wSum = e0.len + e1.len;
        const avgOff = (e0.offset * e0.len + e1.offset * e1.len) / wSum;
        const avgMid = {
          x: (e0.p0.x * e0.len + e1.p0.x * e1.len) / wSum,
          z: (e0.p0.z * e0.len + e1.p0.z * e1.len) / wSum,
        };
        const curOff = avgMid.x * e0.nx + avgMid.z * e0.nz;
        avgMid.x += (avgOff - curOff) * e0.nx;
        avgMid.z += (avgOff - curOff) * e0.nz;
        nextEdges.push({
          ...e0,
          b: e1.b,
          p0: avgMid,
          offset: avgOff,
          len: wSum,
        });
        skip[i1] = 1;
        changed = true;
        continue;
      }

      // Case B: Tiny perpendicular notch/jog between two same-axis straight curb segments
      if (edges.length >= 5) {
        const i2 = (i + 2) % kLen;
        const e2 = edges[i2];
        if (
          !skip[i1] &&
          !skip[i2] &&
          e0.snapped &&
          e2.snapped &&
          !e1.prot &&
          e0.axis === e2.axis &&
          e1.len <= maxMergeOffset * 1.45 &&
          Math.abs(e0.offset - e2.offset) <= maxMergeOffset
        ) {
          const wSum = e0.len + e2.len;
          const avgOff = (e0.offset * e0.len + e2.offset * e2.len) / wSum;
          const avgMid = {
            x: (e0.p0.x * e0.len + e2.p0.x * e2.len) / wSum,
            z: (e0.p0.z * e0.len + e2.p0.z * e2.len) / wSum,
          };
          const curOff = avgMid.x * e0.nx + avgMid.z * e0.nz;
          avgMid.x += (avgOff - curOff) * e0.nx;
          avgMid.z += (avgOff - curOff) * e0.nz;
          nextEdges.push({
            ...e0,
            b: e2.b,
            p0: avgMid,
            offset: avgOff,
            len: wSum,
          });
          skip[i1] = 1;
          skip[i2] = 1;
          changed = true;
          continue;
        }
      }

      nextEdges.push(e0);
    }

    if (!changed || nextEdges.length < 3) break;
    edges = nextEdges;
  }

  // Reconstruct corners by intersecting adjacent lines with strict maxVertexShift safety clamp
  const out = [];
  const eCount = edges.length;
  for (let i = 0; i < eCount; i++) {
    const ePrev = edges[(i - 1 + eCount) % eCount];
    const eCurr = edges[i];
    const orig = eCurr.a;

    // Leave corners between two protected/unsnapped edges untouched
    if (!ePrev.snapped && !eCurr.snapped) {
      out.push({ x: orig.x, z: orig.z });
      continue;
    }

    const det = ePrev.ux * eCurr.uz - ePrev.uz * eCurr.ux;
    let vx = orig.x;
    let vz = orig.z;

    if (Math.abs(det) > 0.18) {
      const dx = eCurr.p0.x - ePrev.p0.x;
      const dz = eCurr.p0.z - ePrev.p0.z;
      const t = (dx * eCurr.uz - dz * eCurr.ux) / det;
      const ix = ePrev.p0.x + t * ePrev.ux;
      const iz = ePrev.p0.z + t * ePrev.uz;
      const shift = Math.hypot(ix - orig.x, iz - orig.z);
      if (Number.isFinite(shift)) {
        if (shift <= maxVertexShift) {
          vx = ix;
          vz = iz;
        } else {
          const clampScale = maxVertexShift / shift;
          vx = orig.x + (ix - orig.x) * clampScale;
          vz = orig.z + (iz - orig.z) * clampScale;
        }
      }
    } else if (eCurr.snapped) {
      // Nearly parallel: project orig onto eCurr line (clamped)
      const distOff = eCurr.offset - (orig.x * eCurr.nx + orig.z * eCurr.nz);
      const clamped = Math.max(-maxVertexShift, Math.min(maxVertexShift, distOff));
      vx = orig.x + clamped * eCurr.nx;
      vz = orig.z + clamped * eCurr.nz;
    }

    const last = out[out.length - 1];
    if (!last || Math.hypot(vx - last.x, vz - last.z) > 0.03) {
      out.push({ x: vx, z: vz });
    }
  }

  if (out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) <= 0.03) {
      out.pop();
    }
  }

  if (out.length < 3) return pts.slice();

  // Strict geometric sanity & non-self-intersection guard
  const newArea = computeSignedPolygonArea(out);
  const newAbsArea = Math.abs(newArea);
  if (
    !Number.isFinite(newArea) ||
    newAbsArea < 0.05 ||
    Math.sign(newArea) !== Math.sign(origArea) ||
    newAbsArea < origAbsArea * 0.65 ||
    newAbsArea > origAbsArea * 1.35 ||
    hasSelfIntersectionXZ(out)
  ) {
    return pts.slice();
  }

  return out;
}

/**
 * Architectural curb corner rounding:
 * Replaces sharp street-intersection corners (turning angle 24..148 deg) with smooth
 * circular-like quadratic Bezier curb returns while keeping straight block edges 100% ruler-straight.
 */
export function filletPolygonCorners(pts, radius = 0.15, arcSegments = 6) {
  if (!pts || pts.length < 3 || radius <= 0) return pts ? pts.slice() : [];
  const n = pts.length;
  const out = [];

  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const v1x = prev.x - curr.x;
    const v1z = prev.z - curr.z;
    const v2x = next.x - curr.x;
    const v2z = next.z - curr.z;
    const l1 = Math.hypot(v1x, v1z);
    const l2 = Math.hypot(v2x, v2z);
    if (l1 < 1e-4 || l2 < 1e-4) continue;

    const u1x = v1x / l1;
    const u1z = v1z / l1;
    const u2x = v2x / l2;
    const u2z = v2z / l2;

    // Cosine of interior corner angle between incoming (-u1) and outgoing (u2) -> dot(u1, u2) = -cos(turn)
    const dot = Math.max(-1, Math.min(1, u1x * u2x + u1z * u2z));
    // Nearly straight (dot < -0.92 -> turn < ~23 deg) or hairpin spike (dot > 0.85): keep crisp vertex
    if (dot < -0.92 || dot > 0.85) {
      out.push({ x: curr.x, z: curr.z });
      continue;
    }

    // Clamp trim to <= 32% of each adjacent straight edge so adjacent fillets NEVER overlap or self-intersect
    const trim = Math.min(radius, l1 * 0.32, l2 * 0.32);
    if (trim < 0.025) {
      out.push({ x: curr.x, z: curr.z });
      continue;
    }

    const pStartX = curr.x + u1x * trim;
    const pStartZ = curr.z + u1z * trim;
    const pEndX = curr.x + u2x * trim;
    const pEndZ = curr.z + u2z * trim;

    // Quadratic Bezier curve anchored on straight-edge tangents (pStart -> curr -> pEnd)
    for (let s = 0; s <= arcSegments; s++) {
      const t = s / arcSegments;
      const omt = 1 - t;
      const x = omt * omt * pStartX + 2 * omt * t * curr.x + t * t * pEndX;
      const z = omt * omt * pStartZ + 2 * omt * t * curr.z + t * t * pEndZ;
      const last = out[out.length - 1];
      if (!last || Math.hypot(x - last.x, z - last.z) > 1e-4) {
        out.push({ x, z });
      }
    }
  }

  return out;
}

/**
 * Exact topological Marching Squares iso-contour extractor (isoLevel = 0):
 * - Extracts sub-pixel zero-crossing loops around positive regions (sidewalks/blocks/parks >= 0)
 * - Uses asymptotic center-average saddle disambiguation (cases 5 & 10)
 * - Stitches segments via exact canonical grid-edge integer keys (zero floating-point seam gaps)
 */
export function extractIsoContours(field, res, minX, minZ, sizeX, sizeZ, isoLevel = 0) {
  const cellW = sizeX / (res - 1);
  const cellH = sizeZ / (res - 1);

  // Canonical grid edge key -> { x, z } world position & outgoing directed edges
  // Horizontal edge (between (gx, gz) and (gx+1, gz)): key = (gz * res + gx) * 2
  // Vertical edge   (between (gx, gz) and (gx, gz+1)): key = (gz * res + gx) * 2 + 1
  const hKey = (gx, gz) => (gz * res + gx) * 2;
  const vKey = (gx, gz) => (gz * res + gx) * 2 + 1;

  const edgePos = new Map();
  const nextMap = new Map();

  const interpH = (gx, gz, vA, vB) => {
    const k = hKey(gx, gz);
    if (!edgePos.has(k)) {
      const denom = vB - vA;
      const t = Math.abs(denom) > 1e-9 ? Math.max(0.001, Math.min(0.999, (isoLevel - vA) / denom)) : 0.5;
      edgePos.set(k, { x: minX + (gx + t) * cellW, z: minZ + gz * cellH });
    }
    return k;
  };

  const interpV = (gx, gz, vA, vB) => {
    const k = vKey(gx, gz);
    if (!edgePos.has(k)) {
      const denom = vB - vA;
      const t = Math.abs(denom) > 1e-9 ? Math.max(0.001, Math.min(0.999, (isoLevel - vA) / denom)) : 0.5;
      edgePos.set(k, { x: minX + gx * cellW, z: minZ + (gz + t) * cellH });
    }
    return k;
  };

  // Directed segment (from -> to) with positive interior on the LEFT side of travel in (X, Z)
  const addSeg = (fromK, toK) => {
    if (fromK === toK) return;
    nextMap.set(fromK, toK);
  };

  // Cell corners:
  // v0 = (gx, gz)     top-left     bit 1
  // v1 = (gx+1, gz)   top-right    bit 2
  // v2 = (gx+1, gz+1) bottom-right bit 4
  // v3 = (gx, gz+1)   bottom-left  bit 8
  // Edges: T = top(v0-v1), R = right(v1-v2), B = bottom(v3-v2), L = left(v0-v3)
  for (let gz = 0; gz < res - 1; gz++) {
    const row0 = gz * res;
    const row1 = (gz + 1) * res;
    for (let gx = 0; gx < res - 1; gx++) {
      const v0 = field[row0 + gx];
      const v1 = field[row0 + gx + 1];
      const v2 = field[row1 + gx + 1];
      const v3 = field[row1 + gx];

      const mask =
        (v0 >= isoLevel ? 1 : 0) |
        (v1 >= isoLevel ? 2 : 0) |
        (v2 >= isoLevel ? 4 : 0) |
        (v3 >= isoLevel ? 8 : 0);

      if (mask === 0 || mask === 15) continue;

      const T = () => interpH(gx, gz, v0, v1);
      const R = () => interpV(gx + 1, gz, v1, v2);
      const B = () => interpH(gx, gz + 1, v3, v2);
      const L = () => interpV(gx, gz, v0, v3);

      // Consistent CCW orientation around positive region (in standard X-right, Z-down screen coords,
      // keeping positive interior on the right of directed travel -> positive signed area in XZ)
      switch (mask) {
        case 1:  addSeg(L(), T()); break;
        case 2:  addSeg(T(), R()); break;
        case 3:  addSeg(L(), R()); break;
        case 4:  addSeg(R(), B()); break;
        case 5: {
          const avg = 0.25 * (v0 + v1 + v2 + v3);
          if (avg >= isoLevel) {
            addSeg(L(), B());
            addSeg(R(), T());
          } else {
            addSeg(L(), T());
            addSeg(R(), B());
          }
          break;
        }
        case 6:  addSeg(T(), B()); break;
        case 7:  addSeg(L(), B()); break;
        case 8:  addSeg(B(), L()); break;
        case 9:  addSeg(B(), T()); break;
        case 10: {
          const avg = 0.25 * (v0 + v1 + v2 + v3);
          if (avg >= isoLevel) {
            addSeg(T(), L());
            addSeg(B(), R());
          } else {
            addSeg(T(), R());
            addSeg(B(), L());
          }
          break;
        }
        case 11: addSeg(B(), R()); break;
        case 12: addSeg(R(), L()); break;
        case 13: addSeg(R(), T()); break;
        case 14: addSeg(T(), L()); break;
      }
    }
  }

  // Trace all closed loops
  const visited = new Set();
  const loops = [];
  for (const startKey of nextMap.keys()) {
    if (visited.has(startKey)) continue;
    const loop = [];
    let cur = startKey;
    let closed = false;
    let guard = 0;
    const maxSteps = res * res;
    while (cur !== undefined && guard++ < maxSteps) {
      if (visited.has(cur)) {
        if (cur === startKey) closed = true;
        break;
      }
      visited.add(cur);
      const pt = edgePos.get(cur);
      if (pt) loop.push(pt);
      cur = nextMap.get(cur);
    }
    if (closed && loop.length >= 3) {
      loops.push(loop);
    }
  }

  return loops;
}

/**
 * Computes an exact world-unit Signed Distance Field directly against the final
 * regularized & filleted 3D vector curb polygons:
 * - > 0 inside raised sidewalk blocks (exact Euclidean distance to nearest 3D street curb!)
 * - = 0 right on the 3D beveled concrete curb wall
 * - < 0 inside sunken asphalt streets
 * Excludes outer circular diorama rim edges so only true street curbs measure sidewalk width.
 */
export function buildVectorCurbDistanceField(
  outerPolys,
  holePolys,
  { res = 512, mapCenter, mapSize, mapRadius, bandRadius = 0.85, maxBand = 1.2 }
) {
  const minX = mapCenter.x - mapSize.x * 0.5;
  const minZ = mapCenter.z - mapSize.z * 0.5;
  const cellW = mapSize.x / (res - 1);
  const cellH = mapSize.z / (res - 1);
  const total = res * res;

  // Collect all polygon loops for exact scanline inside/outside parity, plus street-curb segments
  const allLoops = [];
  for (let i = 0; i < outerPolys.length; i++) {
    allLoops.push(outerPolys[i].pts);
  }
  for (let i = 0; i < holePolys.length; i++) {
    allLoops.push(holePolys[i].pts);
  }

  const allEdges = [];
  const streetCurbEdges = [];
  const rimExcludeR = mapRadius * 0.942;

  for (let l = 0; l < allLoops.length; l++) {
    const pts = allLoops[l];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      allEdges.push([a, b]);
      const midX = (a.x + b.x) * 0.5;
      const midZ = (a.z + b.z) * 0.5;
      if (Math.hypot(midX - mapCenter.x, midZ - mapCenter.z) <= rimExcludeR) {
        streetCurbEdges.push([a, b]);
      }
    }
  }

  // 1) Fast exact even-odd scanline fill across all outer blocks & street holes
  const insideMask = new Uint8Array(total);
  const xs = [];
  for (let gz = 0; gz < res; gz++) {
    const wz = minZ + gz * cellH + 1e-6; // tiny epsilon avoids exact vertex ties
    xs.length = 0;
    for (let e = 0; e < allEdges.length; e++) {
      const a = allEdges[e][0];
      const b = allEdges[e][1];
      if ((a.z <= wz && b.z > wz) || (b.z <= wz && a.z > wz)) {
        const t = (wz - a.z) / (b.z - a.z);
        xs.push(a.x + t * (b.x - a.x));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((u, v) => u - v);
    const row = gz * res;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const gx0 = Math.max(0, Math.ceil((xs[k] - minX) / cellW));
      const gx1 = Math.min(res - 1, Math.floor((xs[k + 1] - minX) / cellW));
      for (let gx = gx0; gx <= gx1; gx++) {
        insideMask[row + gx] = 1;
      }
    }
  }

  // 2) Exact narrow-band Euclidean distance to every 3D vector street curb segment
  const unsignedDist = new Float32Array(total).fill(maxBand);
  const padX = Math.ceil(bandRadius / cellW);
  const padZ = Math.ceil(bandRadius / cellH);
  const pt = { x: 0, z: 0 };

  for (let e = 0; e < streetCurbEdges.length; e++) {
    const a = streetCurbEdges[e][0];
    const b = streetCurbEdges[e][1];
    const minEx = Math.min(a.x, b.x);
    const maxEx = Math.max(a.x, b.x);
    const minEz = Math.min(a.z, b.z);
    const maxEz = Math.max(a.z, b.z);

    const gx0 = Math.max(0, Math.floor((minEx - minX) / cellW) - padX);
    const gx1 = Math.min(res - 1, Math.ceil((maxEx - minX) / cellW) + padX);
    const gz0 = Math.max(0, Math.floor((minEz - minZ) / cellH) - padZ);
    const gz1 = Math.min(res - 1, Math.ceil((maxEz - minZ) / cellH) + padZ);

    for (let gz = gz0; gz <= gz1; gz++) {
      pt.z = minZ + gz * cellH;
      const row = gz * res;
      for (let gx = gx0; gx <= gx1; gx++) {
        pt.x = minX + gx * cellW;
        const d = pointToSegmentDistXZ(pt, a, b);
        if (d < unsignedDist[row + gx]) {
          unsignedDist[row + gx] = d;
        }
      }
    }
  }

  // 3) 2-pass Chamfer propagation beyond narrow band for smooth monotonic interior distances up to maxBand
  const diagStep = Math.hypot(cellW, cellH);
  for (let gz = 0; gz < res; gz++) {
    const row = gz * res;
    for (let gx = 0; gx < res; gx++) {
      let d = unsignedDist[row + gx];
      if (gx > 0) d = Math.min(d, unsignedDist[row + gx - 1] + cellW);
      if (gz > 0) {
        const prev = (gz - 1) * res;
        d = Math.min(d, unsignedDist[prev + gx] + cellH);
        if (gx > 0) d = Math.min(d, unsignedDist[prev + gx - 1] + diagStep);
        if (gx < res - 1) d = Math.min(d, unsignedDist[prev + gx + 1] + diagStep);
      }
      unsignedDist[row + gx] = Math.min(maxBand, d);
    }
  }
  for (let gz = res - 1; gz >= 0; gz--) {
    const row = gz * res;
    for (let gx = res - 1; gx >= 0; gx--) {
      let d = unsignedDist[row + gx];
      if (gx < res - 1) d = Math.min(d, unsignedDist[row + gx + 1] + cellW);
      if (gz < res - 1) {
        const next = (gz + 1) * res;
        d = Math.min(d, unsignedDist[next + gx] + cellH);
        if (gx > 0) d = Math.min(d, unsignedDist[next + gx - 1] + diagStep);
        if (gx < res - 1) d = Math.min(d, unsignedDist[next + gx + 1] + diagStep);
      }
      unsignedDist[row + gx] = Math.min(maxBand, d);
    }
  }

  // Apply exact signed parity (+ inside raised sidewalk block, - inside asphalt road)
  const curbSdf = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    curbSdf[i] = insideMask[i] === 1 ? unsignedDist[i] : -unsignedDist[i];
  }

  const invSizeX = (res - 1) / Math.max(mapSize.x, 1e-4);
  const invSizeZ = (res - 1) / Math.max(mapSize.z, 1e-4);

  const sampleCurbSignedDist = (wx, wz) => {
    const fx = (wx - minX) * invSizeX;
    const fz = (wz - minZ) * invSizeZ;
    if (fx < 0 || fx >= res - 1 || fz < 0 || fz >= res - 1) return -maxBand;
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const tx = fx - x0;
    const tz = fz - z0;
    const r0 = z0 * res + x0;
    const r1 = (z0 + 1) * res + x0;
    return (
      (curbSdf[r0] * (1 - tx) + curbSdf[r0 + 1] * tx) * (1 - tz) +
      (curbSdf[r1] * (1 - tx) + curbSdf[r1 + 1] * tx) * tz
    );
  };

  return { curbSdf, curbSdfRes: res, sampleCurbSignedDist };
}

/**
 * Builds ONE single merged THREE.ExtrudeGeometry for all raised 3D vector urban blocks,
 * sidewalks, and parks across the circular El Bosque map:
 * - Material group 0: Flat raised top cap (sidewalks, lots, Parque El Bosque, outer rim)
 * - Material group 1: Real 3D beveled vertical concrete curb walls!
 */
export function buildVectorSidewalkGeometry(
  sdfField,
  {
    srcRes,
    mapCenter,
    mapSize,
    mapRadius,
    curbHeight = CURB_HEIGHT,
    traceRes = 512,
    simplifyEpsilon = 0.078,
    filletRadius = 0.15,
    filletSegments = 6,
  }
) {
  const minX = mapCenter.x - mapSize.x * 0.5;
  const minZ = mapCenter.z - mapSize.z * 0.5;
  const rimR = mapRadius * 0.962;
  const field = new Float32Array(traceRes * traceRes);

  const scaleToSrc = (srcRes - 1) / (traceRes - 1);
  const cellWorldScale = mapSize.x / (srcRes - 1);

  // Build exact world-unit composite scalar field:
  // > 0 = raised sidewalk / urban block / park / rim
  // < 0 = sunken asphalt street / Boulevard Calle 39 / outside circular rim
  for (let gz = 0; gz < traceRes; gz++) {
    const wz = minZ + (gz / (traceRes - 1)) * mapSize.z;
    const bx = getBoulevardCenterX(wz);
    const szF = gz * scaleToSrc;
    const sz0 = Math.min(srcRes - 2, Math.floor(szF));
    const tz = szF - sz0;
    const r0 = sz0 * srcRes;
    const r1 = (sz0 + 1) * srcRes;
    const outRow = gz * traceRes;

    for (let gx = 0; gx < traceRes; gx++) {
      // Strictly negative outer frame so every Marching Squares contour closes cleanly
      if (gx === 0 || gx === traceRes - 1 || gz === 0 || gz === traceRes - 1) {
        field[outRow + gx] = -5.0;
        continue;
      }
      const wx = minX + (gx / (traceRes - 1)) * mapSize.x;
      const distCenter = Math.hypot(wx - mapCenter.x, wz - mapCenter.z);
      const rimSigned = rimR - distCenter;
      if (rimSigned <= -0.25) {
        field[outRow + gx] = rimSigned;
        continue;
      }

      const sxF = gx * scaleToSrc;
      const sx0 = Math.min(srcRes - 2, Math.floor(sxF));
      const tx = sxF - sx0;
      const sdfCells =
        (sdfField[r0 + sx0] * (1 - tx) + sdfField[r0 + sx0 + 1] * tx) * (1 - tz) +
        (sdfField[r1 + sx0] * (1 - tx) + sdfField[r1 + sx0 + 1] * tx) * tz;

      let val = sdfCells * cellWorldScale;

      // Exact analytical Parque El Bosque signed distance (sub-millimeter straight perimeter!)
      const parkSigned = getCentralParkSignedDist(wx, wz);
      if (parkSigned > -0.18) {
        val = Math.max(val, parkSigned);
      }

      // Exact analytical Boulevard Calle 39 roadway carve (dx <= 0.64, ending cleanly at Av. 68)
      if (wz > -20.5 && wz < BOULEVARD_END_Z && distCenter < mapRadius * 0.946) {
        const blvdSigned = Math.abs(wx - bx) - 0.64;
        if (blvdSigned < 0.08) {
          val = Math.min(val, blvdSigned);
        }
      }

      // Exact analytical Bulevar C. 39 south entrance plaza carve (flush with Av. 68 asphalt at avgRoadY)
      if (wx >= -2.15 && wx <= 0.15 && wz >= 9.0 && wz <= 11.45) {
        const plazaSigned = getBulevarEndPlazaSignedDist(wx, wz);
        if (plazaSigned < 0.08) {
          val = Math.min(val, plazaSigned);
        }
      }

      // Clip cleanly to the circular map rim
      field[outRow + gx] = Math.min(val, rimSigned);
    }
  }

  const rawLoops = extractIsoContours(field, traceRes, minX, minZ, mapSize.x, mapSize.z, 0);

  // Protect genuinely curved geometry (circular rim, Boulevard C. 39, Vía 207)
  // AND exact analytical straight streets so regularization never warps C. 43 / C. 45 / C. 45A / Calle 47 / Av. 66 corners
  const isCurvedFeaturePoint = (wx, wz) => {
    const r = Math.hypot(wx - mapCenter.x, wz - mapCenter.z);
    if (r > mapRadius * 0.91) return true;
    if (wz > -20.5 && wz < BOULEVARD_END_Z && Math.abs(wx - getBoulevardCenterX(wz)) < 0.80) return true;
    // Exact analytical Av. 66 West (C. 33 -> Bulevar C. 39) & Av. 66 East (Bulevar -> Vía 207)
    if (wx >= -11.9 && wx <= 0.75 && Math.abs(wz - getAv66WestCenterZ(wx)) < 0.42) return true;
    if (wx >= 0.55 && wx <= RUTA_207_AV66_X + 0.35 && Math.abs(wz - getAv66EastCenterZ(wx)) < 0.42) return true;
    // Exact analytical cross-streets & avenues in the Iglesia / Parque del Grafitti / Calle 47 / Vía 207 sector
    if (wx >= 6.2 && wx <= 11.7 && Math.abs(wz - getAv66AEastCenterZ(wx)) < 0.42) return true;
    if (wz >= -7.5 && wz <= 10.2) {
      if (Math.abs(wx - getCalle43CenterX(wz)) < 0.42) return true;
      if (Math.abs(wx - getCalle45CenterX(wz)) < 0.42) return true;
    }
    if (wz >= -7.2 && wz <= 4.3 && Math.abs(wx - getCalle45ACenterX(wz)) < 0.42) return true;
    if (wz >= -7.5 && wz <= 4.8 && Math.abs(wx - getCalle47CenterX(wz)) < 0.42) return true;
    if (wx >= 10.8 && wx <= 17.6 && Math.abs(wz - getAv62CenterZ(wx)) < 0.42) return true;
    if (wx >= 8.6 && wx <= 16.6 && Math.abs(wz - getAv62ACenterZ(wx)) < 0.42) return true;
    if (wx >= -10.85 && wx <= 7.85 && Math.abs(wz - getAv68CenterZ(wx)) < 0.42) return true;
    if (wx >= -2.15 && wx <= 0.15 && wz >= 9.0 && wz <= 11.45 && Math.abs(getBulevarEndPlazaSignedDist(wx, wz)) < 0.35) return true;
    if (wz >= -10.0 && wz <= 20.5 && Math.abs(wx - getRuta207SectorCenterX(wz)) < RUTA_207_HALF_WIDTH * 1.45 + 0.18) return true;
    // South Phase 2 & 3.5: Calle Damas, Av. 11 (Opción A), Los Dorados streets & SE plaza loop keep exact analytical curves
    if (wx >= -11.9 && wx <= 6.9 && wz >= 13.3 && wz <= 19.7) {
      for (const poly of SOUTH_PHASE2_POLYLINES) {
        if (getPolylineDistance(wx, wz, poly) < SOUTH_STREET_HALF_WIDTH + 0.22 + 0.12) return true;
      }
    }
    return false;
  };

  // Simplify, regularize onto straight parallel street grid, & add silky 6-segment corner fillets
  const outerPolys = [];
  const holePolys = [];

  for (const raw of rawLoops) {
    const rawArea = computeSignedPolygonArea(raw);
    const absArea = Math.abs(rawArea);
    if (absArea < 0.06) continue; // Ignore microscopic dust specks

    // Use tighter epsilon on smaller islands so compact medians/corners stay faithful
    const localEps = absArea < 1.2 ? Math.min(simplifyEpsilon, 0.045) : simplifyEpsilon;
    const simplified = simplifyClosedPolygon(raw, localEps, 0.085);
    if (simplified.length < 3) continue;

    const regularized =
      absArea >= 0.45
        ? regularizeBlockEdgesToStreetGrid(simplified, {
            streetAngle: 0.23,
            maxAngleDeg: 8.5,
            minEdgeLen: 0.45,
            maxMergeOffset: 0.16,
            maxVertexShift: 0.18,
            collinearTurnDeg: 11.5,
            collinearMaxDev: 0.15,
            isProtectedPoint: isCurvedFeaturePoint,
          })
        : simplified;

    const filleted = filletPolygonCorners(regularized, filletRadius, filletSegments);
    if (filleted.length < 3) continue;

    const area = computeSignedPolygonArea(filleted);
    if (Math.abs(area) < 0.05) continue;

    // In MS above, positive-interior outer loops have negative signed area in (X-right, Z-down),
    // and street holes have positive signed area.
    const isOuter = area < 0;
    if (isOuter) {
      outerPolys.push({ pts: filleted, absArea: Math.abs(area), holes: [] });
    } else {
      holePolys.push({ pts: filleted, absArea: Math.abs(area) });
    }
  }

  // Sort outer polygons smallest-first so each hole attaches to its tightest enclosing parent block
  outerPolys.sort((a, b) => a.absArea - b.absArea);
  for (const hole of holePolys) {
    const probe = hole.pts[0];
    for (const outer of outerPolys) {
      if (outer.absArea <= hole.absArea) continue;
      if (isPointInPolygonXZ(probe.x, probe.z, outer.pts)) {
        outer.holes.push(hole.pts);
        break;
      }
    }
  }

  // Convert into THREE.Shape array in (sx = wx, sy = -wz) plane so rotateX(-PI/2) maps back to exact (wx, +y, wz)
  const shapes = [];
  const toShapeVec2 = (pts, wantClockwise) => {
    const vecs = pts.map((p) => new THREE.Vector2(p.x, -p.z));
    if (THREE.ShapeUtils.isClockWise(vecs) !== wantClockwise) {
      vecs.reverse();
    }
    return vecs;
  };

  for (const outer of outerPolys) {
    const outerVecs = toShapeVec2(outer.pts, false); // CCW outer shape
    if (outerVecs.length < 3) continue;
    const shape = new THREE.Shape(outerVecs);
    for (const holePts of outer.holes) {
      const holeVecs = toShapeVec2(holePts, true); // CW hole path
      if (holeVecs.length < 3) continue;
      shape.holes.push(new THREE.Path(holeVecs));
    }
    shapes.push(shape);
  }

  if (shapes.length === 0) {
    return { geometry: null, blockCount: 0, holeCount: 0 };
  }

  const bevelThickness = Math.min(0.0025, curbHeight * 0.22);
  const bevelSize = 0.004;
  const yOffsetFromRoad = Math.max(0.001, bevelThickness - 0.0015);
  const extrudeDepth = Math.max(0.004, curbHeight - yOffsetFromRoad - bevelThickness);

  const geometry = new THREE.ExtrudeGeometry(shapes, {
    depth: extrudeDepth,
    steps: 1,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 2,
    curveSegments: 1,
  });

  // Rotate from XY-extruded-along-+Z into world XZ-extruded-along-+Y
  geometry.rotateX(-Math.PI * 0.5);

  // Subdivide triangles overlapping the Diagonal 66 hillside so 3D sidewalks & curb walls
  // follow getDiag66ElevationOffset smoothly with zero broken steps or z-fighting against asphalt.
  const srcPos = geometry.attributes.position;
  const srcUv = geometry.attributes.uv;
  const groups = geometry.groups && geometry.groups.length > 0
    ? geometry.groups
    : [{ start: 0, count: srcPos.count, materialIndex: 0 }];

  const outPositions = [];
  const outUvs = [];
  const newGroups = [];
  const maxEdgeSq = 0.45 * 0.45;
  const maxSubdivDepth = 5;

  const pushTri = (a, b, c) => {
    outPositions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    outUvs.push(a[3], a[4], b[3], b[4], c[3], c[4]);
  };

  const subdivHillTri = (a, b, c, depth) => {
    const abSq = (b[0] - a[0]) ** 2 + (b[2] - a[2]) ** 2;
    const bcSq = (c[0] - b[0]) ** 2 + (c[2] - b[2]) ** 2;
    const caSq = (a[0] - c[0]) ** 2 + (a[2] - c[2]) ** 2;
    const longest = Math.max(abSq, bcSq, caSq);
    if (depth >= maxSubdivDepth || longest <= maxEdgeSq) {
      pushTri(a, b, c);
      return;
    }
    const mid = (p, q) => [
      (p[0] + q[0]) * 0.5,
      (p[1] + q[1]) * 0.5,
      (p[2] + q[2]) * 0.5,
      (p[3] + q[3]) * 0.5,
      (p[4] + q[4]) * 0.5,
    ];
    if (abSq >= bcSq && abSq >= caSq) {
      const m = mid(a, b);
      subdivHillTri(a, m, c, depth + 1);
      subdivHillTri(m, b, c, depth + 1);
    } else if (bcSq >= caSq) {
      const m = mid(b, c);
      subdivHillTri(a, b, m, depth + 1);
      subdivHillTri(a, m, c, depth + 1);
    } else {
      const m = mid(c, a);
      subdivHillTri(a, b, m, depth + 1);
      subdivHillTri(m, b, c, depth + 1);
    }
  };

  const readVert = (idx) => [
    srcPos.getX(idx),
    srcPos.getY(idx),
    srcPos.getZ(idx),
    srcUv ? srcUv.getX(idx) : 0,
    srcUv ? srcUv.getY(idx) : 0,
  ];

  for (const grp of groups) {
    const newStart = outPositions.length / 3;
    const end = grp.start + grp.count;
    for (let i = grp.start; i + 2 < end; i += 3) {
      const a = readVert(i);
      const b = readVert(i + 1);
      const c = readVert(i + 2);
      const maxX = Math.max(a[0], b[0], c[0]);
      const minZ = Math.min(a[2], b[2], c[2]);
      const maxZ = Math.max(a[2], b[2], c[2]);
      if (maxX > 5.0 && maxZ > 5.1 && minZ < 14.0) {
        subdivHillTri(a, b, c, 0);
      } else {
        pushTri(a, b, c);
      }
    }
    const newCount = outPositions.length / 3 - newStart;
    if (newCount > 0) {
      newGroups.push({ start: newStart, count: newCount, materialIndex: grp.materialIndex });
    }
  }

  // Apply smooth Diagonal 66 hillside elevation to all sidewalk vertices
  for (let i = 0; i < outPositions.length; i += 3) {
    const dy = getDiag66ElevationOffset(outPositions[i], outPositions[i + 2]);
    if (dy !== 0) {
      outPositions[i + 1] += dy;
    }
  }

  geometry.setAttribute("position", new THREE.Float32BufferAttribute(outPositions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(outUvs, 2));
  geometry.clearGroups();
  for (const grp of newGroups) {
    geometry.addGroup(grp.start, grp.count, grp.materialIndex);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  // Build exact Euclidean world-unit SDF directly against the final 3D vector curb walls
  const curbField = buildVectorCurbDistanceField(outerPolys, holePolys, {
    res: traceRes,
    mapCenter,
    mapSize,
    mapRadius,
    bandRadius: 0.85,
    maxBand: CURB_SDF_ENCODE_SPAN * 0.5,
  });

  return {
    geometry,
    blockCount: shapes.length,
    holeCount: holePolys.length,
    yOffsetFromRoad, // bottom anchored below avgRoadY, top = avgRoadY + curbHeight = sidewalkY
    curbSdf: curbField.curbSdf,
    curbSdfRes: curbField.curbSdfRes,
    sampleCurbSignedDist: curbField.sampleCurbSignedDist,
  };
}

let cachedCrosswalkMat = null;
let cachedCrosswalkGeo = null;

/**
 * White pedestrian crosswalk at the SE corner of Parque El Bosque crossing Bulevar C. 39
 * (just north of the Av. 66 junction). Rendered as a single InstancedMesh (1 draw call).
 * Leaves the south sector & curb SDF untouched.
 */
export function createBoulevardSoutheastCrosswalk(roadY = 1.122) {
  const zCross = 1.88;
  const cx = getBoulevardCenterX(zCross);
  const slope = (getBoulevardCenterX(zCross + 0.12) - getBoulevardCenterX(zCross - 0.12)) / 0.24;
  const rotY = Math.atan2(slope, 1);

  if (!cachedCrosswalkGeo) {
    cachedCrosswalkGeo = new THREE.PlaneGeometry(0.11, 0.44).rotateX(-Math.PI * 0.5);
  }
  if (!cachedCrosswalkMat) {
    cachedCrosswalkMat = new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(WORLD_PALETTE.roads.lineWhite),
      roughness: 0.88,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
  }

  const stripeCount = 6;
  const span = 0.96;
  const mesh = new THREE.InstancedMesh(cachedCrosswalkGeo, cachedCrosswalkMat, stripeCount);
  mesh.name = "boulevardSeCrosswalk";
  mesh.castShadow = false;
  mesh.receiveShadow = true;

  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < stripeCount; i++) {
    const t = i / (stripeCount - 1) - 0.5;
    const offset = t * span;
    dummy.position.set(cx + offset * cosR, roadY + 0.004, zCross - offset * sinR);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}
