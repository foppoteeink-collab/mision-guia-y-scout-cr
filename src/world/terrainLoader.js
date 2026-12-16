import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import {
  MAP_WORLD_SIZE,
  NAV_RES,
  OBSTACLE_HEIGHT_THRESHOLD,
  ROAD_MIN_Y,
} from "../config/constants.js";
import { isOnBoulevard } from "./geometry.js";

// Auto-orient upright TerraPrinter OBJ onto horizontal X-Z ground plane, scale & center
export function normalizeTerrainObject(obj, targetSize = MAP_WORLD_SIZE) {
  const initialBox = new THREE.Box3().setFromObject(obj);
  const initialSize = new THREE.Vector3();
  initialBox.getSize(initialSize);
  if (initialSize.z < initialSize.y * 0.6) {
    obj.rotation.x = -Math.PI / 2;
    obj.updateMatrixWorld(true);
  }

  const rawBox = new THREE.Box3().setFromObject(obj);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z) || 1;
  const scale = targetSize / maxDim;
  obj.scale.setScalar(scale);

  obj.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(obj);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  obj.position.x -= center.x;
  obj.position.z -= center.z;
  obj.position.y -= scaledBox.min.y;
  obj.updateMatrixWorld(true);

  const terrainBounds = new THREE.Box3().setFromObject(obj);
  const mapCenter = new THREE.Vector3();
  const mapSize = new THREE.Vector3();
  terrainBounds.getCenter(mapCenter);
  terrainBounds.getSize(mapSize);
  const mapRadius = Math.min(mapSize.x, mapSize.z) * 0.5;

  return {
    terrainMeshRoot: obj,
    terrainBounds,
    mapCenter,
    mapSize,
    mapRadius,
  };
}

// Semantic vertex coloring:
// - Inside ANY park (Parque El Bosque + auto-detected parks):
//   * Raised lawn (1.12..1.31) -> Lush green grass
//   * Recessed footpaths (0.72..1.11) -> Concrete gray walkways
// - Outside parks:
//   * Raised streets (1.12..1.31) -> Crisp asphalt gray + curb
//   * Base urban blocks -> Warm sidewalk/yard earth
// - Elevated (>1.32): Tropical trees vs existing buildings/roofs
export function applyTerrainSemanticColoring(
  obj,
  { mapCenter, mapSize, isInAnyPark, pointInTri2D, parkGrid, roadGrid }
) {
  const cPlaque = new THREE.Color(0x3a434a);
  const cStreet = new THREE.Color(0x4b5563);
  const cStreetCurb = new THREE.Color(0x7c8591);
  const cParkGrass = new THREE.Color(0x3e9145);
  const cParkPath = new THREE.Color(0x8e969e);
  const cUrbanBlock = new THREE.Color(0x8c9b84);
  const cTreeLow = new THREE.Color(0x25622e);
  const cTreeHigh = new THREE.Color(0x3f8c42);
  const cWall = new THREE.Color(0xe6dfd3);
  const cRoofWarm = new THREE.Color(0xb8523a);
  const cRoofGreen = new THREE.Color(0x366952);
  const tmp = new THREE.Color();

  let churchPeakPos = null;

  obj.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;

    const geom = child.geometry;
    geom.computeVertexNormals();
    const posAttr = geom.attributes.position;
    const normAttr = geom.attributes.normal;
    const colors = new Float32Array(posAttr.count * 3);
    const worldV0 = new THREE.Vector3();
    const worldV1 = new THREE.Vector3();
    const worldV2 = new THREE.Vector3();
    const edge1 = new THREE.Vector3();
    const edge2 = new THREE.Vector3();
    const faceNormal = new THREE.Vector3();

    // OBJLoader outputs non-indexed triangles: keep original street/terrain coloring intact,
    // and use true world-space face normals ONLY for elevated buildings/trees (> OBSTACLE_HEIGHT_THRESHOLD).
    for (let i = 0; i < posAttr.count; i += 3) {
      if (i + 2 >= posAttr.count) break;
      worldV0.fromBufferAttribute(posAttr, i).applyMatrix4(child.matrixWorld);
      worldV1.fromBufferAttribute(posAttr, i + 1).applyMatrix4(child.matrixWorld);
      worldV2.fromBufferAttribute(posAttr, i + 2).applyMatrix4(child.matrixWorld);

      const cx = (worldV0.x + worldV1.x + worldV2.x) / 3;
      const cy = (worldV0.y + worldV1.y + worldV2.y) / 3;
      const cz = (worldV0.z + worldV1.z + worldV2.z) / 3;
      const origUpDot = normAttr
        ? (Math.abs(normAttr.getY(i)) +
            Math.abs(normAttr.getY(i + 1)) +
            Math.abs(normAttr.getY(i + 2))) /
          3
        : 1;

      const inPark = isInAnyPark(cx, cz);
      const onBlvd = isOnBoulevard(cx, cz, 0.72);

      if (cy < 0.72) {
        tmp.copy(cPlaque);
      } else if (inPark && cy <= OBSTACLE_HEIGHT_THRESHOLD) {
        tmp.copy(cy < 1.16 ? cParkGrass : cParkPath);
        // Rasterize every green park / park-footpath triangle directly onto parkGrid & clear roadGrid
        // so NO parked or moving vehicle can ever spawn on any corner of a giant park triangle!
        const pMinX = mapCenter.x - mapSize.x * 0.5;
        const pMinZ = mapCenter.z - mapSize.z * 0.5;
        const pScaleX = (NAV_RES - 1) / mapSize.x;
        const pScaleZ = (NAV_RES - 1) / mapSize.z;
        const pg0x = (worldV0.x - pMinX) * pScaleX;
        const pg0z = (worldV0.z - pMinZ) * pScaleZ;
        const pg1x = (worldV1.x - pMinX) * pScaleX;
        const pg1z = (worldV1.z - pMinZ) * pScaleZ;
        const pg2x = (worldV2.x - pMinX) * pScaleX;
        const pg2z = (worldV2.z - pMinZ) * pScaleZ;
        const gx0 = Math.max(0, Math.floor(Math.min(pg0x, pg1x, pg2x)));
        const gx1 = Math.min(NAV_RES - 1, Math.ceil(Math.max(pg0x, pg1x, pg2x)));
        const gz0 = Math.max(0, Math.floor(Math.min(pg0z, pg1z, pg2z)));
        const gz1 = Math.min(NAV_RES - 1, Math.ceil(Math.max(pg0z, pg1z, pg2z)));
        const smallParkTri = gx1 - gx0 <= 1 && gz1 - gz0 <= 1;
        for (let pgz = gz0; pgz <= gz1; pgz++) {
          for (let pgx = gx0; pgx <= gx1; pgx++) {
            if (
              !smallParkTri &&
              !pointInTri2D(pgx + 0.5, pgz + 0.5, pg0x, pg0z, pg1x, pg1z, pg2x, pg2z)
            ) {
              continue;
            }
            const pIdx = pgz * NAV_RES + pgx;
            parkGrid[pIdx] = 1;
            roadGrid[pIdx] = 0;
          }
        }
      } else if (cy < ROAD_MIN_Y) {
        tmp.copy(cUrbanBlock);
      } else if (cy <= OBSTACLE_HEIGHT_THRESHOLD) {
        // Exact original street & curb coloring
        tmp.copy(origUpDot > 0.65 ? cStreet : cStreetCurb);
      } else {
        // Elevated features (>1.32): use true world-space geometric normal for Church, buildings & OBJ trees
        edge1.subVectors(worldV1, worldV0);
        edge2.subVectors(worldV2, worldV0);
        faceNormal.crossVectors(edge1, edge2);
        const nLen = faceNormal.length();
        const worldUpDot = nLen > 1e-8 ? Math.abs(faceNormal.y / nLen) : 1;

        const isSlopedCanopy = worldUpDot > 0.12 && worldUpDot < 0.76;
        if (inPark || onBlvd || isSlopedCanopy) {
          const canopyT = THREE.MathUtils.clamp((cy - 1.32) / 0.9, 0, 1);
          tmp.copy(cTreeLow).lerp(cTreeHigh, canopyT);
        } else if (worldUpDot <= 0.25) {
          tmp.copy(cWall);
        } else {
          const blockHash = Math.abs(
            Math.sin(Math.floor(cx * 0.22) * 12.9898 + Math.floor(cz * 0.22) * 78.233)
          );
          tmp.copy(blockHash > 0.35 ? cRoofWarm : cRoofGreen);
          // Auto-detect exact peak of the Church OBJ roof (southeast of Parque El Bosque)
          if (cx > 0.4 && cx < 6.5 && cz > -0.5 && cz < 6.0 && cy > 1.72) {
            if (!churchPeakPos || cy > churchPeakPos.y) {
              churchPeakPos = new THREE.Vector3(cx, cy, cz);
            }
          }
        }
      }

      for (let k = 0; k < 3; k++) {
        colors[(i + k) * 3] = tmp.r;
        colors[(i + k) * 3 + 1] = tmp.g;
        colors[(i + k) * 3 + 2] = tmp.b;
      }
    }

    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    child.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
    });
  });

  return { churchPeakPos };
}

// Keep every street & park 100% open for walking (no stretched house edge or OBJ tree pinching a street!)
export function clearRoadAndParkObstacles(roadGrid, parkGrid, obstacleGrid) {
  for (let idx = 0; idx < NAV_RES * NAV_RES; idx++) {
    if (roadGrid[idx] === 1 || parkGrid[idx] === 1) {
      obstacleGrid[idx] = 0;
    }
  }
}

// --- LOAD 3D MAP MODEL (700m x 700m EL BOSQUE + NEIGHBORHOOD) ---
export function loadTerrainModel({
  scene,
  modelUrl = "./assets/el_bosque.glb",
  buildNavigationGrid,
  getNavData = null,
  isInAnyPark,
  pointInTri2D,
  parkGrid,
  roadGrid,
  onProgress = null,
  onLoaded = null,
  onError = null,
}) {
  const loader = new GLTFLoader();
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath("./draco/");
  loader.setDRACOLoader(dracoLoader);

  const handleError = (err) => {
    console.error("[terrainLoader] Error al cargar o procesar el modelo 3D OBJ:", err);
    if (typeof onError === "function") {
      onError(err);
    }
  };

  loader.load(
    modelUrl,
    (gltf) => {
      try {
        const obj = gltf.scene;
        obj.traverse((c) => { if (c.isMesh && c.geometry?.index) c.geometry = c.geometry.toNonIndexed(); });
        dracoLoader.dispose();
        const terrainInfo = normalizeTerrainObject(obj, MAP_WORLD_SIZE);

        // Build fast O(1) collision, road, park-cluster & street-height grid FIRST so coloring knows every park
        const builtNav =
          typeof buildNavigationGrid === "function"
            ? buildNavigationGrid(obj, terrainInfo)
            : null;
        const navData = typeof getNavData === "function" ? getNavData() : builtNav || {};

        const { churchPeakPos } = applyTerrainSemanticColoring(obj, {
          mapCenter: terrainInfo.mapCenter,
          mapSize: terrainInfo.mapSize,
          isInAnyPark: navData.isInAnyPark || isInAnyPark,
          pointInTri2D: navData.pointInTri2D || pointInTri2D,
          parkGrid: navData.parkGrid || parkGrid,
          roadGrid: navData.roadGrid || roadGrid,
        });

        if (scene) {
          scene.add(obj);
        }

        if (typeof onLoaded === "function") {
          onLoaded({
            ...terrainInfo,
            churchPeakPos,
          });
        }
      } catch (err) {
        handleError(err);
      }
    },
    (xhr) => {
      if (typeof onProgress === "function") {
        const percent =
          xhr && xhr.total > 0 ? Math.round((xhr.loaded / xhr.total) * 90) : 0;
        onProgress({
          loaded: xhr ? xhr.loaded : 0,
          total: xhr ? xhr.total : 0,
          percent,
          xhr,
        });
      }
    },
    (err) => {
      handleError(err);
    }
  );

  return loader;
}
