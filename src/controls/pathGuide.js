import * as THREE from "three";

export const PATH_CHEVRON_POOL_SIZE = 72;
export const PATH_CHEVRON_SPACING = 0.28;
export const PATH_CHEVRON_Y_OFFSET = 0.04;
export const PATH_CHEVRON_MIN_LEAD = 0.18;
export const PATH_CHEVRON_MIN_TAIL = 0.15;
export const DEST_PULSE_DURATION = 0.52;

/**
 * Discrete ground-hugging tactical chevron pointing along +Z in local XZ plane.
 * Built with indexed vertices so it works cleanly in both browser and Node tests.
 */
export function createChevronGeometry() {
  const geom = new THREE.BufferGeometry();
  // 6 vertices forming a crisp forward-pointing chevron (+Z forward)
  const positions = new Float32Array([
    0.0, 0.0, 0.036,    // 0: front tip
    0.044, 0.0, -0.022, // 1: right outer wing
    0.027, 0.0, -0.035, // 2: right inner tail
    0.0, 0.0, -0.002,   // 3: inner notch
    -0.027, 0.0, -0.035,// 4: left inner tail
    -0.044, 0.0, -0.022,// 5: left outer wing
  ]);
  const normals = new Float32Array([
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
  ]);
  const indices = [
    0, 2, 1,
    0, 3, 2,
    0, 4, 3,
    0, 5, 4,
  ];
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geom.setIndex(indices);
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Reusable InstancedMesh tactical chevron path guide + brief destination pulse ring.
 * Single draw call for chevrons, zero per-frame geometry or vector allocations.
 */
export function createPathGuide({
  poolSize = PATH_CHEVRON_POOL_SIZE,
  spacing = PATH_CHEVRON_SPACING,
  yOffset = PATH_CHEVRON_Y_OFFSET,
  minLead = PATH_CHEVRON_MIN_LEAD,
  minTail = PATH_CHEVRON_MIN_TAIL,
  pulseDuration = DEST_PULSE_DURATION,
} = {}) {
  const chevronGeom = createChevronGeometry();
  const chevronMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const chevronMesh = new THREE.InstancedMesh(chevronGeom, chevronMat, poolSize);
  chevronMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  chevronMesh.frustumCulled = false;
  chevronMesh.count = 0;
  chevronMesh.visible = false;
  chevronMesh.renderOrder = 4;

  const pulseGeom = new THREE.RingGeometry(0.06, 0.105, 28);
  const pulseMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const pulseRing = new THREE.Mesh(pulseGeom, pulseMat);
  pulseRing.rotation.x = -Math.PI / 2;
  pulseRing.visible = false;
  pulseRing.renderOrder = 5;

  // Pre-allocated scratch math objects (zero GC per frame)
  const upAxis = new THREE.Vector3(0, 1, 0);
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3(1, 1, 1);
  const tmpMat = new THREE.Matrix4();

  let pulseActive = false;
  let pulseAge = 0;
  let mountedScene = null;

  function mount(scene) {
    if (!scene || mountedScene === scene) return;
    mountedScene = scene;
    scene.add(chevronMesh);
    scene.add(pulseRing);
  }

  function hideChevrons() {
    chevronMesh.count = 0;
    chevronMesh.visible = false;
  }

  /**
   * Populates the InstancedMesh pool along [playerPos, ...activePath].
   * Spacing is anchored from the destination backwards so chevrons remain fixed on
   * the ground and automatically disappear once the avatar passes over them.
   */
  function updatePath(playerPos, activePath, isMovingToTarget = true) {
    if (!isMovingToTarget || !playerPos || !Array.isArray(activePath) || activePath.length === 0) {
      hideChevrons();
      return 0;
    }

    // Pass 1: total polyline length without allocating any arrays
    let totalLen = 0;
    let prevX = playerPos.x;
    let prevZ = playerPos.z;
    for (let i = 0; i < activePath.length; i++) {
      const wp = activePath[i];
      if (!wp) continue;
      totalLen += Math.hypot(wp.x - prevX, wp.z - prevZ);
      prevX = wp.x;
      prevZ = wp.z;
    }

    if (totalLen <= minLead + minTail) {
      hideChevrons();
      return 0;
    }

    // Anchor chevron positions from destination so markers stay grounded while avatar walks
    const maxK = Math.floor((totalLen - minTail - minLead) / spacing);
    let nextK = maxK;
    let written = 0;

    let segStartDist = 0;
    let ax = playerPos.x;
    let ay = playerPos.y;
    let az = playerPos.z;

    for (let i = 0; i < activePath.length && written < poolSize && nextK >= 0; i++) {
      const wp = activePath[i];
      if (!wp) continue;
      const bx = wp.x;
      const by = wp.y;
      const bz = wp.z;
      const dx = bx - ax;
      const dz = bz - az;
      const segLen = Math.hypot(dx, dz);

      if (segLen > 1e-5) {
        const segEndDist = segStartDist + segLen;
        const yaw = Math.atan2(dx, dz);
        tmpQuat.setFromAxisAngle(upAxis, yaw);

        while (nextK >= 0 && written < poolSize) {
          const targetDist = totalLen - minTail - nextK * spacing;
          if (targetDist < segStartDist - 1e-6) {
            nextK--;
            continue;
          }
          if (targetDist > segEndDist + 1e-6) {
            break;
          }
          if (targetDist >= minLead) {
            const t = THREE.MathUtils.clamp((targetDist - segStartDist) / segLen, 0, 1);
            const cx = ax + dx * t;
            const cy = ay + (by - ay) * t + yOffset;
            const cz = az + dz * t;
            // Subtle scale taper right in front of the avatar for clean fade-out
            const leadFade = THREE.MathUtils.clamp((targetDist - minLead) / 0.22, 0.55, 1.0);
            tmpPos.set(cx, cy, cz);
            tmpScale.set(leadFade, 1, leadFade);
            tmpMat.compose(tmpPos, tmpQuat, tmpScale);
            chevronMesh.setMatrixAt(written, tmpMat);
            written++;
          }
          nextK--;
        }

        segStartDist = segEndDist;
      }

      ax = bx;
      ay = by;
      az = bz;
    }

    chevronMesh.count = written;
    chevronMesh.visible = written > 0;
    if (written > 0) {
      chevronMesh.instanceMatrix.needsUpdate = true;
    }
    return written;
  }

  function triggerDestinationPulse(x, y, z) {
    pulseRing.position.set(x, y + yOffset + 0.005, z);
    pulseRing.scale.set(0.85, 0.85, 1);
    pulseMat.opacity = 0.92;
    pulseRing.visible = true;
    pulseAge = 0;
    pulseActive = true;
  }

  function updatePulse(dt) {
    if (!pulseActive) return false;
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    pulseAge += safeDt;
    if (pulseAge >= pulseDuration) {
      pulseActive = false;
      pulseRing.visible = false;
      pulseMat.opacity = 0;
      return false;
    }
    const t = pulseAge / pulseDuration;
    const eased = 1 - Math.pow(1 - t, 3);
    const scale = 0.85 + eased * 1.85;
    pulseRing.scale.set(scale, scale, 1);
    pulseMat.opacity = (1 - t) * 0.92;
    return true;
  }

  function clear() {
    hideChevrons();
    pulseActive = false;
    pulseAge = 0;
    pulseRing.visible = false;
    pulseMat.opacity = 0;
  }

  function dispose() {
    clear();
    if (chevronMesh.parent) chevronMesh.parent.remove(chevronMesh);
    if (pulseRing.parent) pulseRing.parent.remove(pulseRing);
    mountedScene = null;
    chevronGeom.dispose();
    chevronMat.dispose();
    pulseGeom.dispose();
    pulseMat.dispose();
  }

  return {
    chevronMesh,
    pulseRing,
    mount,
    updatePath,
    triggerDestinationPulse,
    updatePulse,
    clear,
    dispose,
    isPulseActive: () => pulseActive,
  };
}
