import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const INTERACTIVE_USERDATA_KEYS = Object.freeze([
  "skipStaticBatch",
  "isFloraProceduralFallback",
  "interactive",
  "clickable",
  "onClick",
  "zoneId",
  "landmarkId",
  "secretId",
  "questId",
  "doorTrigger",
  "busStop",
  "animated",
  "isAnimated",
]);

function hasExcludedUserData(obj) {
  const ud = obj?.userData;
  if (!ud) return false;
  for (let i = 0; i < INTERACTIVE_USERDATA_KEYS.length; i++) {
    if (ud[INTERACTIVE_USERDATA_KEYS[i]]) return true;
  }
  return false;
}

function isObjectExcluded(obj, root, excludeSet) {
  let cur = obj;
  while (cur) {
    if (excludeSet && excludeSet.has(cur)) return true;
    if (cur.visible === false) return true;
    if (hasExcludedUserData(cur)) return true;
    if (cur === root) break;
    cur = cur.parent;
  }
  return false;
}

function normalizeGeometryForBatch(srcGeo, relMatrix, { keepUv, keepColor }) {
  const g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  g.applyMatrix4(relMatrix);

  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }

  // Strip all attributes except the exact signature set so mergeGeometries never mismatches
  const allowed = new Set(["position", "normal"]);
  if (keepUv) allowed.add("uv");
  if (keepColor) allowed.add("color");

  for (const attrName of Object.keys(g.attributes)) {
    if (!allowed.has(attrName)) {
      g.deleteAttribute(attrName);
    }
  }

  // Normalize vertex color itemSize/type if present (some geometries use vec3, others vec4)
  if (keepColor && g.attributes.color && g.attributes.color.itemSize !== 3) {
    const col = g.attributes.color;
    const count = col.count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = col.getX(i);
      arr[i * 3 + 1] = col.getY(i);
      arr[i * 3 + 2] = col.getZ(i);
    }
    g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  }

  return g;
}

/**
 * Safely merges static THREE.Mesh leaves inside `group` by shared material,
 * shadow flags (`castShadow`, `receiveShadow`), `renderOrder`, and vertex attribute layout.
 *
 * Strictly skips:
 * - Lights, cameras, InstancedMesh, SkinnedMesh, Sprite, Points, Line*, LOD
 * - Hidden meshes or subtrees
 * - Multi-material meshes and ShaderMaterials
 * - Morph-target geometries and negative-determinant (mirrored) transforms
 * - Objects in `excludeSet` or carrying interactive/dynamic `userData` flags
 *
 * Does NOT dispose original shared geometries (they may be reused elsewhere).
 */
export function mergeStaticGroupByMaterial(
  group,
  { excludeSet = null, minBucketSize = 2, namePrefix = "staticBatch" } = {}
) {
  const stats = {
    inputMeshes: 0,
    mergedMeshes: 0,
    outputBatches: 0,
    skippedMeshes: 0,
  };
  if (!group) return stats;

  group.updateMatrixWorld(true);
  const invRootMatrix = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const relMatrix = new THREE.Matrix4();

  const buckets = new Map();

  group.traverse((obj) => {
    if (!obj || obj === group) return;
    if (!obj.isMesh) return;
    if (
      obj.isInstancedMesh ||
      obj.isSkinnedMesh ||
      obj.isSprite ||
      obj.isPoints ||
      obj.isLine ||
      obj.isLOD
    ) {
      return;
    }

    stats.inputMeshes += 1;

    if (isObjectExcluded(obj, group, excludeSet)) {
      stats.skippedMeshes += 1;
      return;
    }

    const mat = obj.material;
    const geo = obj.geometry;
    if (
      !mat ||
      Array.isArray(mat) ||
      mat.isShaderMaterial ||
      !geo ||
      !geo.attributes?.position ||
      geo.attributes.position.count === 0
    ) {
      stats.skippedMeshes += 1;
      return;
    }

    if (geo.morphAttributes && Object.keys(geo.morphAttributes).length > 0) {
      stats.skippedMeshes += 1;
      return;
    }

    relMatrix.multiplyMatrices(invRootMatrix, obj.matrixWorld);
    if (relMatrix.determinant() <= 1e-8) {
      // Negative or degenerate scale flips triangle winding; skip to preserve exact appearance
      stats.skippedMeshes += 1;
      return;
    }

    const keepUv = Boolean(geo.attributes.uv);
    const keepColor = Boolean(geo.attributes.color);
    const castKey = obj.castShadow ? 1 : 0;
    const recvKey = obj.receiveShadow ? 1 : 0;
    const orderKey = obj.renderOrder || 0;
    const key = `${mat.uuid}|${castKey}|${recvKey}|${orderKey}|${keepUv ? 1 : 0}|${keepColor ? 1 : 0}`;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: mat,
        castShadow: Boolean(obj.castShadow),
        receiveShadow: Boolean(obj.receiveShadow),
        renderOrder: orderKey,
        keepUv,
        keepColor,
        entries: [],
      };
      buckets.set(key, bucket);
    }
    bucket.entries.push({
      mesh: obj,
      relMatrix: relMatrix.clone(),
    });
  });

  let batchIndex = 0;
  for (const bucket of buckets.values()) {
    if (bucket.entries.length < minBucketSize) continue;

    const preparedGeos = [];
    let failed = false;
    for (let i = 0; i < bucket.entries.length; i++) {
      const { mesh, relMatrix: m } = bucket.entries[i];
      try {
        preparedGeos.push(
          normalizeGeometryForBatch(mesh.geometry, m, {
            keepUv: bucket.keepUv,
            keepColor: bucket.keepColor,
          })
        );
      } catch {
        failed = true;
        break;
      }
    }

    if (failed || preparedGeos.length < minBucketSize) {
      for (let i = 0; i < preparedGeos.length; i++) preparedGeos[i].dispose();
      continue;
    }

    const mergedGeo = mergeGeometries(preparedGeos, false);
    for (let i = 0; i < preparedGeos.length; i++) preparedGeos[i].dispose();

    if (!mergedGeo) continue;

    mergedGeo.computeBoundingBox();
    mergedGeo.computeBoundingSphere();

    const mergedMesh = new THREE.Mesh(mergedGeo, bucket.material);
    mergedMesh.name = `${namePrefix}_${batchIndex++}`;
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.renderOrder = bucket.renderOrder;
    mergedMesh.userData.isStaticBatch = true;

    group.add(mergedMesh);

    for (let i = 0; i < bucket.entries.length; i++) {
      const origMesh = bucket.entries[i].mesh;
      if (origMesh.parent) {
        origMesh.parent.remove(origMesh);
      }
    }

    stats.mergedMeshes += bucket.entries.length;
    stats.outputBatches += 1;
  }

  return stats;
}
