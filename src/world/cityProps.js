import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clampAlbedoHex } from "./artDirection.js";

/**
 * 5 active lightweight urban props from /models/city/ (strict allowlist).
 * rejilla_drenaje.glb is intentionally excluded.
 */
export const CITY_PROP_PREFABS = Object.freeze({
  tapa_alcantarilla: {
    url: "/models/city/tapa_alcantarilla.glb",
    roughness: 0.88,
    metalness: 0.12,
    polygonOffset: true,
    castShadow: false,
    receiveShadow: true,
  },
  bolardo: {
    url: "/models/city/bolardo.glb",
    roughness: 0.87,
    metalness: 0.10,
    polygonOffset: false,
    castShadow: true,
    receiveShadow: true,
  },
  macetero_acera: {
    url: "/models/city/macetero_acera.glb",
    roughness: 0.90,
    metalness: 0.02,
    polygonOffset: false,
    castShadow: true,
    receiveShadow: true,
  },
  jardinera_acera: {
    url: "/models/city/jardinera_acera.glb",
    roughness: 0.90,
    metalness: 0.02,
    polygonOffset: false,
    castShadow: true,
    receiveShadow: true,
  },
  ac_unit: {
    url: "/models/city/ac_unit.glb",
    roughness: 0.86,
    metalness: 0.12,
    polygonOffset: false,
    castShadow: true,
    receiveShadow: true,
  },
});

const assetPromiseCache = new Map();
const sceneBatchMap = new WeakMap();
let sharedLoader = null;

function isBrowserRuntime() {
  return typeof window !== "undefined" && typeof fetch === "function";
}

function getLoader() {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
  }
  return sharedLoader;
}

/**
 * Normalizes a GLB sub-mesh material to the world's matte PBR range:
 * roughness: 0.85–0.92, metalness: 0.0–0.12, envMapIntensity: 0.25.
 */
export function normalizeCityPropMaterial(srcMat, cfg) {
  const base = srcMat && srcMat.isMeshStandardMaterial
    ? srcMat.clone()
    : new THREE.MeshStandardMaterial({
        color: srcMat && srcMat.color ? srcMat.color.clone() : new THREE.Color(0x9a958d),
        map: (srcMat && srcMat.map) || null,
        normalMap: (srcMat && srcMat.normalMap) || null,
        roughnessMap: (srcMat && srcMat.roughnessMap) || null,
      });

  base.roughness = THREE.MathUtils.clamp(cfg.roughness ?? 0.88, 0.85, 0.92);
  base.metalness = THREE.MathUtils.clamp(
    typeof base.metalness === "number" ? Math.min(base.metalness, cfg.metalness ?? 0.10) : (cfg.metalness ?? 0.04),
    0.0,
    0.12
  );
  base.envMapIntensity = 0.25;

  if (!base.map && base.color) {
    base.color.setHex(clampAlbedoHex(base.color.getHex()));
  }

  if (cfg.polygonOffset) {
    base.polygonOffset = true;
    base.polygonOffsetFactor = -2;
    base.polygonOffsetUnits = -2;
  }

  base.needsUpdate = true;
  return base;
}

function loadCityPropAsset(prefabName) {
  const cfg = CITY_PROP_PREFABS[prefabName];
  if (!cfg || !isBrowserRuntime()) return Promise.resolve(null);
  if (assetPromiseCache.has(prefabName)) return assetPromiseCache.get(prefabName);

  const promise = new Promise((resolve) => {
    try {
      const loader = getLoader();
      loader.load(
        cfg.url,
        (gltf) => {
          try {
            const root = gltf && gltf.scene;
            if (!root) {
              resolve(null);
              return;
            }
            root.updateMatrixWorld(true);
            const bbox = new THREE.Box3().setFromObject(root);
            const cx = Number.isFinite(bbox.min.x) ? (bbox.min.x + bbox.max.x) * 0.5 : 0;
            const cz = Number.isFinite(bbox.min.z) ? (bbox.min.z + bbox.max.z) * 0.5 : 0;
            const minY = Number.isFinite(bbox.min.y) ? bbox.min.y : 0;

            const parts = [];
            root.traverse((obj) => {
              if (!obj.isMesh || !obj.geometry) return;
              const geo = obj.geometry.clone();
              geo.applyMatrix4(obj.matrixWorld);
              geo.translate(-cx, -minY, -cz);
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              const normalizedMats = mats.map((m) => normalizeCityPropMaterial(m, cfg));
              parts.push({
                geometry: geo,
                material: normalizedMats.length === 1 ? normalizedMats[0] : normalizedMats,
              });
            });
            resolve(parts.length > 0 ? { parts, cfg } : null);
          } catch {
            resolve(null);
          }
        },
        undefined,
        () => resolve(null)
      );
    } catch {
      resolve(null);
    }
  });

  assetPromiseCache.set(prefabName, promise);
  return promise;
}

function flushSceneCityPropBatch(scene) {
  const batch = sceneBatchMap.get(scene);
  if (!batch) return;
  batch.scheduled = false;

  const pendingPrefabs = Array.from(batch.byPrefab.keys());
  if (pendingPrefabs.length === 0) return;

  let group = batch.group;
  if (!group) {
    group = new THREE.Group();
    group.name = "cityUrbanPropsGlb";
    batch.group = group;
    scene.add(group);
  }

  pendingPrefabs.forEach((prefabName) => {
    const entries = batch.byPrefab.get(prefabName);
    if (!entries || entries.length === 0) return;
    batch.byPrefab.delete(prefabName);

    const procToHide = batch.hideByPrefab.get(prefabName) || [];
    batch.hideByPrefab.delete(prefabName);

    loadCityPropAsset(prefabName).then((asset) => {
      if (!asset || !asset.parts || asset.parts.length === 0) return;

      const dummy = new THREE.Object3D();
      dummy.rotation.order = "YXZ";

      asset.parts.forEach((part, subIdx) => {
        const inst = new THREE.InstancedMesh(part.geometry, part.material, entries.length);
        inst.name = `cityProp_${prefabName}_${subIdx}`;
        inst.castShadow = Boolean(asset.cfg.castShadow);
        inst.receiveShadow = Boolean(asset.cfg.receiveShadow);
        if (asset.cfg.polygonOffset) {
          inst.renderOrder = 2;
        }
        for (let i = 0; i < entries.length; i++) {
          const e = entries[i];
          const sx = e.sx ?? e.scale ?? 1;
          const sy = e.sy ?? e.scale ?? 1;
          const sz = e.sz ?? e.scale ?? 1;
          dummy.position.set(e.x, e.y, e.z);
          dummy.rotation.set(e.rotX || 0, e.rotY || 0, e.rotZ || 0);
          dummy.scale.set(sx, sy, sz);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        }
        inst.instanceMatrix.needsUpdate = true;
        group.add(inst);
      });

      procToHide.forEach((m) => {
        if (m) m.visible = false;
      });
    });
  });
}

/**
 * Registers urban prop placements for asynchronous shared InstancedMesh rendering.
 * Silent fallback in Node (records counts in scene.userData.cityPropCounts without loading GLBs).
 */
export function registerCityPropEntries({ scene, entries = [], hideProceduralByPrefab = null } = {}) {
  const counts = {
    tapa_alcantarilla: 0,
    bolardo: 0,
    macetero_acera: 0,
    jardinera_acera: 0,
    ac_unit: 0,
  };
  if (!Array.isArray(entries) || entries.length === 0) {
    return { counts };
  }

  const validEntries = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!e || !Object.prototype.hasOwnProperty.call(CITY_PROP_PREFABS, e.prefab)) continue;
    if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.z)) continue;
    counts[e.prefab] += 1;
    validEntries.push(e);
  }

  if (scene) {
    if (!scene.userData) scene.userData = {};
    if (!scene.userData.cityPropCounts) {
      scene.userData.cityPropCounts = {
        tapa_alcantarilla: 0,
        bolardo: 0,
        macetero_acera: 0,
        jardinera_acera: 0,
        ac_unit: 0,
      };
    }
    for (const key of Object.keys(counts)) {
      scene.userData.cityPropCounts[key] += counts[key];
    }
  }

  if (!scene || !isBrowserRuntime() || validEntries.length === 0) {
    return { counts };
  }

  let batch = sceneBatchMap.get(scene);
  if (!batch) {
    batch = {
      group: null,
      byPrefab: new Map(),
      hideByPrefab: new Map(),
      scheduled: false,
    };
    sceneBatchMap.set(scene, batch);
  }

  for (let i = 0; i < validEntries.length; i++) {
    const e = validEntries[i];
    let list = batch.byPrefab.get(e.prefab);
    if (!list) {
      list = [];
      batch.byPrefab.set(e.prefab, list);
    }
    list.push(e);
  }

  if (hideProceduralByPrefab && typeof hideProceduralByPrefab === "object") {
    for (const [prefabName, meshes] of Object.entries(hideProceduralByPrefab)) {
      if (!Object.prototype.hasOwnProperty.call(CITY_PROP_PREFABS, prefabName)) continue;
      const arr = Array.isArray(meshes) ? meshes : [meshes];
      let target = batch.hideByPrefab.get(prefabName);
      if (!target) {
        target = [];
        batch.hideByPrefab.set(prefabName, target);
      }
      arr.forEach((m) => {
        if (m) target.push(m);
      });
    }
  }

  if (!batch.scheduled) {
    batch.scheduled = true;
    Promise.resolve().then(() => flushSceneCityPropBatch(scene));
  }

  return { counts };
}
