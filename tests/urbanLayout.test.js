import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { getTimeOfDayPreset } from "../src/world/lightingPresets.js";
import {
  createNavigationSystem,
  healRoadGridGaps,
  syncSidewalkHeights,
  sealEnclosedMicroGaps,
  expandParkLawnSeeds,
  findLargestEastParkCenter,
  pruneAsphaltInvadedLots,
} from "../src/world/navigation.js";
import { AVATAR_SCALE, MINI_PLANCHE, NORTH_PLAYGROUND } from "../src/config/constants.js";
import {
  COMMERCIAL_DOOR_TRIGGERS,
  DIAG_66_BRIDGE_CENTER_X,
  DIAG_66_BRIDGE_CENTER_Z,
  getAv68CenterZ,
  getBoulevardCenterX,
  getDiag66CenterX,
  getDiag66ElevationOffset,
  getPlayableBoundaryRadius,
  getRioTiribiCenterZ,
  getRioTiribiMeanderOffset,
  getRuta207SectorCenterX,
  isInCalle47Via207Block,
  isInCentralPark,
  getCentralParkSignedDist,
  isInCentralParkResidentialRing,
  isInNorthernPlayground,
  isPointOnParkWalkway,
  isInLaCopaPark,
  isInSaucesPark,
  isInAnyNeighborhoodPark,
  isInChurchLot,
  isInSouthCommercialSolidWall,
  isInTiribiClearedZone,
  isInTiribiTributaryWater,
  isInTiribiWaterwayBlocked,
  isOnDiag66Bridge,
  isOnAv11TributaryBridge,
  AV11_TRIBUTARY_BRIDGE,
  AV11_SOUTH_POLYLINE,
  CALLE_DAMAS_POLYLINE,
  EAST_MINI_PLAZA_LOT,
  LOS_DORADOS_MID_POLYLINE,
  LOS_DORADOS_NORTH_POLYLINE,
  LOS_DORADOS_SOLID_COLLIDERS,
  PARQUE_BAMBOO_ACCESS_POINT,
  PARQUE_BAMBOO_CENTER,
  PARQUE_LOS_DORADOS_CENTER,
  SALON_COMUNAL_LOS_DORADOS_CENTER,
  SE_PLAZA_LOOP_POLYLINE,
  SOUTH_EAST_COMMERCIAL_SOLID_COLLIDERS,
  getPolylineDistance,
  getTiribiTributaryDistance,
  isInDiag66MedianIsland,
  isInEastSouthCommercialFrontage,
  isInLosDoradosPark,
  isInLosDoradosSalonPlazaZone,
  isInLosDoradosSolidWall,
  isInParqueBamboo,
  isPointInObb2D,
  isOnRuta207Bridge,
  isOnScoutTributaryFootbridge,
  isOnWestPedestrianBridge,
  RIO_TIRIBI_HALF_WIDTH,
  RUTA_207_BRIDGE_CENTER_X,
  RUTA_207_BRIDGE_CENTER_Z,
  RUTA_207_HALF_WIDTH,
  SAUCITOS_PARK_CENTER,
  SCOUT_TRIBUTARY_FOOTBRIDGE,
  SOUTH_COMMERCIAL_SOLID_COLLIDERS,
  TIRIBI_CORRIDOR_ACCESS_POINTS,
  TIRIBI_TRIBUTARY_CONFLUENCE,
  TIRIBI_TRIBUTARY_HALF_WIDTH,
  TIRIBI_TRIBUTARY_POLYLINE,
  WEST_PEDESTRIAN_BRIDGE,
} from "../src/world/geometry.js";
import { createTiribiRiverSector, SAUCITOS_YELLOW_RAIL_HEIGHT } from "../src/world/tiribiRiverSector.js";
import { isSafePedestrianPoint } from "../src/world/pedestrians.js";
import { computeCameraPose } from "../src/world/cameraController.js";
import {
  computeLeveledVertexY,
  isNearStreetGrid,
  computeRoadDistanceField,
  buildSignedRoadDistanceField,
  straightenRoadSdfAlongTangents,
  classifyTerrainSurfaceType,
  shouldStripGlbTriangle,
} from "../src/world/terrainLoader.js";
import {
  extractIsoContours,
  simplifyClosedPolygon,
  regularizeBlockEdgesToStreetGrid,
  filletPolygonCorners,
  buildVectorSidewalkGeometry,
  buildVectorCurbDistanceField,
  UNIFORM_SIDEWALK_WIDTH,
} from "../src/world/vectorSidewalks.js";
import { isRotatedRectClear, measureSpanEdgeStretch } from "../src/world/neighborhood.js";
import {
  isFootprintRoadClear,
  isBoulevardMedianClear,
  isPlanterSpotSafe,
  isStreetlightSpotSafe,
} from "../src/world/traffic.js";
import { LA_PERI_BUS_STOPS } from "../src/world/trafficPlan.js";
import {
  COSTA_RICAN_TREE_SPECIES,
  COSTA_RICAN_SPECIES_LIST,
  BOULEVARD_UNIFORM_SPECIES,
  pickNativeCostaRicanSpecies,
  buildNativeTreeParts,
  computeTreeTrunkRadius,
  registerTreeCollider,
  registerFloraGlbSwap,
  getTreeColliders,
  resetTreeColliders,
  resolvePlayerTreeCollision,
  createGrassTuftGeometry,
  createPalmFrondGeometry,
} from "../src/world/costaRicanFlora.js";
import {
  isDistantHouseOutsideMainMap,
  sampleValleCentralProfile,
} from "../src/world/worldHorizon.js";

test("lightingPresets maintain cinematic Key-to-Fill contrast and restrained studio IBL", () => {
  const day = getTimeOfDayPreset("day");
  const dusk = getTimeOfDayPreset("dusk");
  const night = getTimeOfDayPreset("night");

  assert.ok(day.sunIntensity / day.hemiIntensity >= 3.0, "Day key-to-fill contrast must carve clear shadows");
  assert.ok(dusk.sunIntensity / dusk.hemiIntensity >= 3.0, "Dusk sunset sun must contrast warm/cool fill");
  assert.ok(day.environmentIntensity <= 0.25 && dusk.environmentIntensity <= 0.20);
  assert.ok(night.environmentIntensity <= 0.10);
  assert.ok(day.toneMappingExposure <= 1.05 && dusk.toneMappingExposure < day.toneMappingExposure);
  assert.ok(night.toneMappingExposure < dusk.toneMappingExposure);

  assert.equal(day.lampHaloOpacity, 0);
  assert.ok(dusk.lampHaloOpacity > 0 && night.lampHaloOpacity > dusk.lampHaloOpacity);
  assert.equal(day.windowEmissiveIntensity, 0);
  assert.ok(dusk.windowEmissiveIntensity > 0.5 && night.windowEmissiveIntensity > dusk.windowEmissiveIntensity);
});

test("healRoadGridGaps seals broken street dips while preserving parks, obstacles, and low lots", () => {
  const res = 7;
  const roadGrid = new Uint8Array(res * res);
  const obstacleGrid = new Uint8Array(res * res);
  const parkGrid = new Uint8Array(res * res);
  const heightGrid = new Float32Array(res * res).fill(1.13);

  // Horizontal street along gz = 4 with a 1-cell dip at gx = 3
  for (let gx = 0; gx < res; gx++) roadGrid[4 * res + gx] = 1;
  roadGrid[4 * res + 3] = 0;
  heightGrid[4 * res + 3] = 1.10; // slight crack above minRoadY = 1.085

  // Vertical street along gx = 5 with an obstacle cell at gz = 2 (must NOT become road)
  for (let gz = 0; gz < res; gz++) roadGrid[gz * res + 5] = 1;
  roadGrid[2 * res + 5] = 0;
  obstacleGrid[2 * res + 5] = 1;

  // Urban block dip surrounded by two opposite streets (gz = 1 and gz = 3) BELOW minRoadY (must remain lot, not road)
  roadGrid[1 * res + 1] = 1;
  roadGrid[3 * res + 1] = 1;
  heightGrid[2 * res + 1] = 1.02;

  healRoadGridGaps(roadGrid, obstacleGrid, parkGrid, heightGrid, res, 1.085);

  assert.equal(roadGrid[4 * res + 3], 1, "Single-cell street dip should heal cleanly");
  assert.equal(roadGrid[2 * res + 5], 0, "Obstacle cell must never turn into road");
  assert.equal(roadGrid[2 * res + 1], 0, "Deep non-road terrain below minRoadY must stay non-road");
});

test("isRotatedRectClear and measureSpanEdgeStretch prevent wide merged lots and corners crossing streets", () => {
  const cosA = Math.cos(0.23);
  const sinA = Math.sin(0.23);
  // Thin diagonal road strip cutting strictly across the interior center line (u in [0.10, 0.22])
  const isClear = (px, pz) => {
    const u = px * cosA + pz * sinA;
    return !(u >= 0.10 && u <= 0.22);
  };

  // Corners only might miss an interior strip at u=0.16, whereas full rotated grid catches it
  assert.equal(isRotatedRectClear(isClear, 0, 0, 0.44, 0.44, cosA, sinA, 0.07), false);
  assert.equal(isRotatedRectClear(isClear, -0.40, 0, 0.20, 0.20, cosA, sinA, 0.07), true);

  // If a road intrudes ONLY near the outer corner (perp = +0.34, dist = 0.30), full-span stretch stops early
  const cornerRoadClear = (px, pz) => {
    const u = px * cosA + pz * sinA;
    const v = -px * sinA + pz * cosA;
    return !(u > 0.24 && v > 0.25);
  };
  const extra = measureSpanEdgeStretch(cornerRoadClear, 0, 0, 1, 0, 0.20, 0.38, cosA, sinA, 0.36);
  assert.equal(extra, 0, "Stretch must stop when an outer corner meets a street edge");
});

test("Streetlight guards reject asphalt cells, obstacles, parks, and boulevard intersections", () => {
  // Street runs horizontally across z in [-0.20, +0.20], curb outside that
  const isRoad = (_x, z) => Math.abs(z) <= 0.20;
  const isObst = (x, _z) => x >= 2.0;
  const isPark = (x, _z) => x <= -2.0;

  assert.equal(isFootprintRoadClear(isRoad, isObst, isPark, 0, 0.18), false, "Base pole on asphalt rejected");
  assert.equal(isFootprintRoadClear(isRoad, isObst, isPark, 0, 0.23), false, "Pole touching asphalt within 0.06 margin rejected");
  assert.equal(isFootprintRoadClear(isRoad, isObst, isPark, 0, 0.30), true, "Clean sidewalk curb pole accepted");
  assert.equal(isFootprintRoadClear(isRoad, isObst, isPark, 2.02, 0.30), false, "Pole clipping house obstacle rejected");

  // Cross street cuts across boulevard median at z in [-0.45, -0.25]
  assert.equal(isBoulevardMedianClear(isRoad, 0, -0.10, 0.11, 0.22), false, "Median lamp inside intersection rejected");
  assert.equal(isBoulevardMedianClear(isRoad, 0, 0.80, 0.11, 0.22), true, "Median lamp safely past intersection accepted");
});

test("computeLeveledVertexY elevates sunken urban trenches to raised sidewalk without altering parks, roads, or plaque rim", () => {
  const opts = { avgRoadY: 1.148, sidewalkY: 1.175 };
  assert.equal(computeLeveledVertexY(0.98, { ...opts, inPark: false }), 1.175, "Sunken urban trench lifts to sidewalkY");
  assert.equal(computeLeveledVertexY(1.06, { ...opts, inPark: false, isHealedRoadTri: true }), 1.148, "Healed road dip flattens to avgRoadY");
  assert.equal(computeLeveledVertexY(1.02, { ...opts, inPark: true }), 1.02, "Park terrain stays untouched");
  assert.equal(computeLeveledVertexY(0.45, { ...opts, inPark: false }), 0.45, "Plaque rim below 0.80 stays untouched");
  assert.equal(computeLeveledVertexY(1.145, { ...opts, inPark: false }), 1.145, "Asphalt road vertex stays untouched");
  assert.equal(computeLeveledVertexY(1.62, { ...opts, inPark: false }), 1.62, "Building roof stays untouched");
});

test("syncSidewalkHeights and sealEnclosedMicroGaps keep sidewalks elevated & open while sealing interior house crevices", () => {
  const res = 7;
  const heightGrid = new Float32Array(res * res).fill(1.00);
  const roadGrid = new Uint8Array(res * res);
  const parkGrid = new Uint8Array(res * res);
  const obstacleGrid = new Uint8Array(res * res);

  // Street along row gz = 1
  for (let gx = 0; gx < res; gx++) {
    roadGrid[1 * res + gx] = 1;
    heightGrid[1 * res + gx] = 1.135;
  }
  // Park cell at (5, 5)
  parkGrid[5 * res + 5] = 1;
  heightGrid[5 * res + 5] = 1.05;

  // Two houses flanking a 1-cell interior crevice at (3, 4) (NOT touching road)
  obstacleGrid[4 * res + 2] = 1;
  obstacleGrid[4 * res + 4] = 1;

  // Two houses flanking a street-adjacent sidewalk cell at (3, 2) (touches road at gz=1)
  obstacleGrid[2 * res + 2] = 1;
  obstacleGrid[2 * res + 4] = 1;

  syncSidewalkHeights(heightGrid, roadGrid, parkGrid, 1.148, 1.175, res);
  sealEnclosedMicroGaps(obstacleGrid, roadGrid, parkGrid, res);

  assert.ok(Math.abs(heightGrid[2 * res + 3] - 1.175) < 1e-5, "Sidewalk cell rises to sidewalkY");
  assert.ok(Math.abs(heightGrid[1 * res + 3] - 1.148) < 1e-5, "Road cell syncs up to avgRoadY");
  assert.ok(Math.abs(heightGrid[5 * res + 5] - 1.175) < 1e-5, "Park cell unifies cleanly onto flat Level 2 (sidewalkY)");

  assert.equal(obstacleGrid[4 * res + 3], 1, "Interior crevice pinched between houses is sealed");
  assert.equal(obstacleGrid[2 * res + 3], 0, "Street-fronting pedestrian sidewalk stays open");
  assert.equal(obstacleGrid[1 * res + 3], 0, "Street stays open");
});

test("isNearStreetGrid limits sidewalk painting to street-adjacent strips and leaves interior block yards green", () => {
  const res = 9;
  const roadGrid = new Uint8Array(res * res);
  // Horizontal street at gz = 1
  for (let gx = 0; gx < res; gx++) roadGrid[1 * res + gx] = 1;

  assert.equal(isNearStreetGrid(roadGrid, 4, 2, 1, res), true, "Immediate 1-cell curb strip is near street");
  assert.equal(isNearStreetGrid(roadGrid, 4, 3, 1, res), false, "Interior block yard 2 cells away stays green lawn");
  assert.equal(isNearStreetGrid(roadGrid, 4, 5, 1, res), false, "Deep block interior stays green lawn");
});

test("expandParkLawnSeeds expands mini-parks across open lawns while stopping strictly at streets and buildings", () => {
  const res = 9;
  const parkGrid = new Uint8Array(res * res);
  const roadGrid = new Uint8Array(res * res);
  const obstacleGrid = new Uint8Array(res * res);

  // Seed at (4, 4)
  parkGrid[4 * res + 4] = 1;
  // Road barrier at gx = 6
  for (let gz = 0; gz < res; gz++) roadGrid[gz * res + 6] = 1;
  // Building barrier at gz = 2
  for (let gx = 0; gx < res; gx++) obstacleGrid[2 * res + gx] = 1;

  expandParkLawnSeeds(parkGrid, roadGrid, obstacleGrid, res, 3);

  assert.equal(parkGrid[4 * res + 5], 1, "Adjacent open lawn becomes protected park");
  assert.equal(parkGrid[4 * res + 6], 0, "Park expansion stops at street");
  assert.equal(parkGrid[4 * res + 7], 0, "Park expansion never leaks across street");
  assert.equal(parkGrid[2 * res + 4], 0, "Park expansion stops at GLB building");
  assert.equal(parkGrid[1 * res + 4], 0, "Park expansion never leaks past building");
});

test("findLargestEastParkCenter locates the largest open east-side park clearing without ever landing on a building", () => {
  const res = 32;
  const parkGrid = new Uint8Array(res * res);
  const roadGrid = new Uint8Array(res * res);
  const obstacleGrid = new Uint8Array(res * res);
  const mapCenter = { x: 0, y: 0, z: 0 };
  const mapSize = { x: 40, y: 5, z: 40 };
  const mapRadius = 20;

  // Smaller west park (should be ignored because west of Boulevard)
  for (let gz = 10; gz <= 18; gz++) {
    for (let gx = 4; gx <= 10; gx++) parkGrid[gz * res + gx] = 1;
  }

  // Hollow east park surrounding a warehouse obstacle at gx=24..25, gz=14..15
  for (let gz = 12; gz <= 17; gz++) {
    for (let gx = 22; gx <= 27; gx++) parkGrid[gz * res + gx] = 1;
  }
  for (let gz = 14; gz <= 15; gz++) {
    for (let gx = 24; gx <= 25; gx++) {
      obstacleGrid[gz * res + gx] = 1;
      parkGrid[gz * res + gx] = 0;
    }
  }

  // Genuine wide unobstructed east park at gx=21..27, gz=20..26 (no obstacles inside!)
  for (let gz = 20; gz <= 26; gz++) {
    for (let gx = 21; gx <= 27; gx++) parkGrid[gz * res + gx] = 1;
  }

  const center = findLargestEastParkCenter(parkGrid, roadGrid, obstacleGrid, mapCenter, mapSize, mapRadius, res);
  assert.ok(center, "Should find an unobstructed east-side park center");
  assert.ok(center.x > 5 && center.x < 18, `Expected east-side X, got ${center.x}`);
  assert.ok(center.z > 5, `Should pick the unobstructed clearing (z > 5) rather than hollow building ring, got z=${center.z}`);
  assert.ok(center.clearRadius >= 1.5, `Expected generous obstacle-free clearRadius, got ${center.clearRadius}`);
});

test("isInCentralPark rotated polygon covers full NW green lawn while protecting north residential houses", () => {
  // NW wedge of Parque El Bosque (previously clipped by flat minZ = -4.9)
  assert.equal(isInCentralPark(-4.5, -5.4), true, "NW green lawn of Parque El Bosque must be inside rotated polygon");
  assert.equal(isInCentralPark(-2.5, -2.5), true, "Center of Parque El Bosque must be inside polygon");

  // North residential block across the northern street (must stay residential so houses spawn!)
  assert.equal(isInCentralPark(-3.0, -6.8), false, "North residential block must stay outside Central Park");
  assert.equal(isInCentralParkResidentialRing(-3.0, -6.8), true, "North residential block must be guarded from park seed spill");
  assert.equal(isInCentralParkResidentialRing(-2.5, -2.5), false, "Park interior is not part of the outer residential ring");
});

test("computeRoadDistanceField accurately computes 2-pass Chamfer road distances", () => {
  const res = 9;
  const roadGrid = new Uint8Array(res * res);
  // Single road cell at center (4, 4)
  roadGrid[4 * res + 4] = 1;

  const dist = computeRoadDistanceField(roadGrid, res, 6);
  assert.equal(dist[4 * res + 4], 0, "Road cell itself has distance 0");
  assert.equal(dist[4 * res + 5], 1, "Cardinal neighbor has distance 1");
  assert.ok(Math.abs(dist[5 * res + 5] - 1.414) < 0.01, "Diagonal neighbor has distance ~1.414");
  assert.equal(dist[4 * res + 6], 2, "Two cells away cardinally has distance 2");
  assert.ok(dist[0] <= 6 && dist[0] >= 5.5, "Far cells clamp cleanly at maxDistCells");
});

test("costaRicanFlora catalog defines 8 distinct native species across all ecological zones", () => {
  assert.equal(COSTA_RICAN_SPECIES_LIST.length, 8, "Catalog must provide all 8 native Costa Rican tree species");
  const expected = [
    "guanacaste",
    "roble_sabana",
    "corteza_amarilla",
    "jacaranda",
    "poro",
    "higueron",
    "palma_real",
    "cipres",
  ];
  for (const id of expected) {
    assert.ok(COSTA_RICAN_TREE_SPECIES[id], `Species ${id} must exist in catalog`);
  }

  const parkZones = ["central_park", "okayama", "park", "riparian"];
  for (const zone of parkZones) {
    const picked = new Set();
    for (let i = 0; i < 100; i++) {
      const sp = pickNativeCostaRicanSpecies(() => i / 100, zone);
      assert.ok(COSTA_RICAN_TREE_SPECIES[sp], `Zone ${zone} returned invalid species ${sp}`);
      picked.add(sp);
    }
    assert.ok(picked.size >= 6, `Zone ${zone} must produce rich biodiversity (got ${picked.size} species)`);
  }

  // Boulevard Calle 39 MUST use a single uniform native species down the dead center
  const blvdPicked = new Set();
  for (let i = 0; i < 50; i++) {
    blvdPicked.add(pickNativeCostaRicanSpecies(() => i / 50, "boulevard"));
  }
  assert.ok(blvdPicked.size >= 3, "Boulevard Calle 39 must use multiple native tree species");
  assert.ok(blvdPicked.has(BOULEVARD_UNIFORM_SPECIES), "Boulevard mix must include BOULEVARD_UNIFORM_SPECIES");
});

test("pruneAsphaltInvadedLots reclaims wide asphalt lakes inside lots/plazas while preserving straight streets", () => {
  const res = 24;
  const roadGrid = new Uint8Array(res * res);
  const recoveredLotGrid = new Uint8Array(res * res);
  const mapCenter = { x: 10, y: 0, z: 10 };
  const mapSize = { x: 24, y: 5, z: 24 };

  // Narrow 2-cell straight street along gz = 3..4 (must stay road!)
  for (let gx = 2; gx < res - 2; gx++) {
    roadGrid[3 * res + gx] = 1;
    roadGrid[4 * res + gx] = 1;
  }
  // Wide 9x9 asphalt lake invading an open plaza/lot at gx = 10..18, gz = 10..18
  for (let gz = 10; gz <= 18; gz++) {
    for (let gx = 10; gx <= 18; gx++) {
      roadGrid[gz * res + gx] = 1;
    }
  }

  const reclaimed = pruneAsphaltInvadedLots(roadGrid, recoveredLotGrid, mapCenter, mapSize, res, 3);
  assert.ok(reclaimed > 0, "Wide asphalt lake must be detected and reclaimed");
  assert.equal(roadGrid[3 * res + 12], 1, "Straight 2-cell street must remain intact asphalt");
  assert.equal(roadGrid[14 * res + 14], 0, "Center of asphalt-invaded lot must be cleared from roadGrid");
  assert.equal(recoveredLotGrid[14 * res + 14], 1, "Reclaimed lot must be marked in recoveredLotGrid");
  assert.equal(roadGrid[10 * res + 14], 1, "Outer perimeter street around lot must stay intact");
});

test("classifyTerrainSurfaceType assigns exact triangle surface types without wavy road-mask bleeding", () => {
  assert.equal(classifyTerrainSurfaceType({ cy: 1.14, worldUpDot: 0.99, inPark: false, inRecoveredLot: false, triOnHealedRoad: true }), 0, "Flat road triangle = 0");
  assert.equal(classifyTerrainSurfaceType({ cy: 1.05, worldUpDot: 0.99, inPark: true, inRecoveredLot: false }), 1, "Park lawn triangle = 1");
  assert.equal(classifyTerrainSurfaceType({ cy: 1.14, worldUpDot: 0.99, inPark: false, inRecoveredLot: true }), 2, "Recovered flat lot/plaza = 2 (NOT asphalt)");
  assert.equal(classifyTerrainSurfaceType({ cy: 1.06, worldUpDot: 0.99, inPark: false, inRecoveredLot: false }), 2, "Urban sidewalk/block slab = 2");
  assert.equal(classifyTerrainSurfaceType({ cy: 1.65, worldUpDot: 0.99, inPark: false, inRecoveredLot: false }), 3, "Building roof = 3");
  assert.equal(classifyTerrainSurfaceType({ cy: 1.14, worldUpDot: 0.25, inPark: false, inRecoveredLot: false }), 3, "Vertical wall = 3");
});

test("isStreetlightSpotSafe blocks building roofs, wall ledges, and obstacle overlaps while allowing clean curbs", () => {
  const isRoad = (_x, z) => Math.abs(z) <= 0.18;
  const isObst = (x, _z) => x >= 1.5;
  const isPark = (x, _z) => x <= -3.0;
  const getGroundY = (x, _z) => (x >= 1.2 ? 1.58 : 1.15);

  assert.equal(isStreetlightSpotSafe(isRoad, isObst, isPark, getGroundY, 1.35, 0.40), false, "Elevated roof (y=1.58) must be rejected");
  assert.equal(isStreetlightSpotSafe(isRoad, isObst, isPark, () => 1.15, 1.38, 0.40), false, "Spot within 0.18 of building obstacle must be rejected");
  assert.equal(isStreetlightSpotSafe(isRoad, isObst, isPark, () => 1.15, 0.0, 0.22), false, "Spot within 0.08 of asphalt must be rejected");
  assert.equal(isStreetlightSpotSafe(isRoad, isObst, isPark, () => 1.15, 0.0, 0.34), true, "Clean level sidewalk curb must be accepted");
  assert.equal(
    isStreetlightSpotSafe(isRoad, isObst, isPark, () => 1.15, 0.0, 0.0, { allowRoadCenter: true }),
    true,
    "Boulevard center lamp allowed when allowRoadCenter is true"
  );
});

test("buildNativeTreeParts constructs authentic multi-part silhouettes for Guanacaste, Palma Real, flowering trees, Higuerón, and Ciprés", () => {
  const guan = buildNativeTreeParts({ x: 0, y: 1.0, z: 0, species: "guanacaste", scale: 1.2, rotY: 0.4 });
  assert.equal(guan.branches.length, 4, "Guanacaste builds 4 radiating Y-branches");
  assert.equal(guan.umbrellaPads.length, 5, "Guanacaste builds 5 overlapping umbrella canopy pads");
  assert.ok(guan.shadow.scale > 1.5, "Guanacaste casts wide canopy shadow");

  const palm = buildNativeTreeParts({ x: 1, y: 1.0, z: 2, species: "palma_real", scale: 1.1, rotY: 0.1 });
  assert.equal(palm.branches.length, 1, "Palma Real includes green crownshaft collar");
  assert.equal(palm.palmFronds.length, 7, "Palma Real builds 7 arching 3D fronds");

  for (const sp of ["roble_sabana", "corteza_amarilla", "jacaranda", "poro"]) {
    const fl = buildNativeTreeParts({ x: 0, y: 1.0, z: 0, species: sp, scale: 1.0, rotY: 0 });
    assert.equal(fl.branches.length, 3, `${sp} builds 3 forked branches`);
    assert.equal(fl.canopyClumps.length, 3, `${sp} builds 3 green under-foliage puffs`);
    assert.equal(fl.blossomClumps.length, 4, `${sp} builds 4 blossom clouds`);
  }

  const hig = buildNativeTreeParts({ x: 0, y: 1.0, z: 0, species: "higueron", scale: 1.0, rotY: 0 });
  assert.equal(hig.branches.length, 3, "Higuerón builds 3 gnarled limbs");
  assert.equal(hig.canopyClumps.length, 6, "Higuerón builds 6 rainforest canopy puffs");

  const cip = buildNativeTreeParts({ x: 0, y: 1.0, z: 0, species: "cipres", scale: 1.0, rotY: 0 });
  assert.equal(cip.coniferTiers.length, 4, "Ciprés builds 4 evergreen conifer tiers");
});

test("3D grass tuft and palm frond procedural geometries build valid non-empty indexed meshes anchored at origin", () => {
  const tuft = createGrassTuftGeometry();
  const tuftPos = tuft.attributes.position;
  assert.ok(tuftPos && tuftPos.count === 35, "7-blade grass tuft must have 35 vertices");
  assert.ok(tuft.attributes.color && tuft.attributes.color.count === 35, "7-blade grass tuft must carry root-to-tip vertex colors");
  assert.ok(tuft.index && tuft.index.count === 63, "7-blade grass tuft must have 21 triangles (63 indices)");
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < tuftPos.count; i++) {
    minY = Math.min(minY, tuftPos.getY(i));
    maxY = Math.max(maxY, tuftPos.getY(i));
  }
  assert.equal(minY, 0, "Grass tuft root must sit cleanly at y = 0");
  assert.ok(maxY > 0.07 && maxY < 0.15, `Grass tuft height must be realistic scale (got ${maxY})`);

  const frond = createPalmFrondGeometry();
  const frondPos = frond.attributes.position;
  assert.ok(frondPos && frondPos.count === 21, "Arching palm frond must have 21 vertices across 7 cross-sections");
  assert.ok(frond.index && frond.index.count === 72, "Arching palm frond must have 24 triangles (72 indices)");
});

test("isPointOnParkWalkway accurately identifies widened original GLB circular loop and radial walkways while preserving central lawn", () => {
  // Center of GLB circle (-2.19, -1.25) is inside the open lawn clearing, NOT on the walkway rim
  assert.equal(isPointOnParkWalkway(-2.19, -1.25), false, "Center of circle is grass lawn");

  // On the circle ring at radius 1.18 (e.g. -2.19, -1.25 + 1.18 = -0.07)
  assert.equal(isPointOnParkWalkway(-2.19, -0.07), true, "Walkway circular loop rim is on walkway");

  // On radial paths connecting NW & NE Av. 60 park entrances
  assert.equal(isPointOnParkWalkway(-5.58, -5.56), true, "NW entrance path reaches Av. 60 / C. 35 corner");
  assert.equal(isPointOnParkWalkway(0.46, -5.54), true, "NE entrance path reaches Av. 60 / C. 39 corner");

  // Far outside park
  assert.equal(isPointOnParkWalkway(2.0, 2.0), false, "Outside park is not on park walkway");
});

test("computeCameraPose calculates 90-degree top-down satellite view directly over focus", () => {
  const pose = computeCameraPose({
    viewMode: "satellite",
    camTarget: { x: -2.5, y: 1.14, z: -1.6 },
    currentAzimuth: 0,
    zoom: 0.25,
    isoHorizDist: 14,
    isoHeight: 14.5,
  });

  // In satellite view, camX and camZ must sit directly above focus within epsilon
  assert.ok(Math.abs(pose.camX - -2.5) < 0.01, "Camera X sits directly overhead in satellite view");
  assert.ok(Math.abs(pose.camZ - -1.6) < 0.01, "Camera Z sits directly overhead in satellite view");

  // Altitude must be high above ground for full bird's eye vista
  assert.ok(pose.camY > 15, `Camera altitude must be overhead (> 15), got ${pose.camY}`);

  // Look target must be identical to focus
  assert.equal(pose.lookX, -2.5);
  assert.equal(pose.lookY, 1.14);
  assert.equal(pose.lookZ, -1.6);
});

test("isInAnyNeighborhoodPark strictly protects residential and commercial blocks from artificial park lawns", () => {
  // Inside real Parque El Bosque
  assert.equal(isInAnyNeighborhoodPark(-2.5, -2.5), true, "Central park is recognized");

  // Outside residential blocks (must be false so houses and stores exist)
  assert.equal(isInAnyNeighborhoodPark(0.0, -8.0), false, "Residential block is not a park");
  assert.equal(isInAnyNeighborhoodPark(-7.2, -5.7), false, "Northwest residential block is not a park");
  assert.equal(isInAnyNeighborhoodPark(10.0, 10.0), false);
});

test("computeCameraPose calculates centered Call of Duty / PUBG chase view with forward horizon sightline", () => {
  const player = { x: 0, y: 1.15, z: 0 };
  const pose = computeCameraPose({
    viewMode: "scout_cam",
    playerPos: player,
    currentAzimuth: 0,
    zoom: 0.25,
  });

  // At azimuth 0 (looking north along -Z):
  // Camera should be directly behind (+Z) and centered (X = player.x)
  assert.ok(pose.camZ > 0.45 && pose.camZ < 0.65, `Camera must sit close behind player, got ${pose.camZ}`);
  assert.ok(Math.abs(pose.camX - player.x) < 0.01, `Camera must be centered directly behind player, got ${pose.camX}`);
  assert.ok(pose.camY > player.y + 0.16 && pose.camY < player.y + 0.25, `Camera elevation must match eye level, got ${pose.camY}`);

  // Look target must look far forward down the street (-Z) along horizon level
  assert.ok(pose.lookZ < -3.0, `Look target must project far down street ahead, got ${pose.lookZ}`);
  assert.ok(Math.abs(pose.lookY - (player.y + 0.19)) < 0.01, `Sightline must remain level with street horizon`);
});

test("getBoulevardCenterX is strictly C1-continuous across wz = -4 and all spline knots without street kinks", () => {
  const eps = 1e-3;
  for (const zCheck of [-14, -8, -4, -2, 0, 4, 10]) {
    const xMinus = getBoulevardCenterX(zCheck - eps);
    const xCenter = getBoulevardCenterX(zCheck);
    const xPlus = getBoulevardCenterX(zCheck + eps);

    assert.ok(Math.abs(xPlus - xMinus) < 0.001, `No positional step jump allowed at z=${zCheck}`);
    const slopeLeft = (xCenter - xMinus) / eps;
    const slopeRight = (xPlus - xCenter) / eps;
    assert.ok(
      Math.abs(slopeRight - slopeLeft) < 0.005,
      `Derivative must remain continuous at z=${zCheck} (dL=${slopeLeft}, dR=${slopeRight})`
    );
  }
});

test("inverted curb levels lower asphalt roads below raised sidewalks (~3-4 cm curb step)", () => {
  const avgRoadY = 1.122;
  const sidewalkY = avgRoadY + 0.026; // 1.148

  // Bumped road vertex (previously sticking up above sidewalks) must drop DOWN to avgRoadY
  assert.equal(
    computeLeveledVertexY(1.185, { avgRoadY, sidewalkY, inPark: false, isRoadVertex: true, isSidewalkVertex: false }),
    avgRoadY,
    "High asphalt vertex must flatten down to lowered avgRoadY"
  );
  // Urban sidewalk vertex must sit at sidewalkY strictly ABOVE avgRoadY
  const swY = computeLeveledVertexY(1.132, { avgRoadY, sidewalkY, inPark: false, isRoadVertex: false, isSidewalkVertex: true });
  assert.equal(swY, sidewalkY, "Urban sidewalk vertex must level to sidewalkY");
  assert.ok(swY - avgRoadY >= 0.022 && swY - avgRoadY <= 0.036, "Curb step must stay realistic (~3-4 cm)");

  // Roofs (>1.24) and plaque rim (<0.80) stay untouched even when marked non-road
  assert.equal(computeLeveledVertexY(1.62, { avgRoadY, sidewalkY, inPark: false, isRoadVertex: false, isSidewalkVertex: true }), 1.62);
  assert.equal(computeLeveledVertexY(0.45, { avgRoadY, sidewalkY, inPark: false, isRoadVertex: false, isSidewalkVertex: true }), 0.45);

  // Navigation heightGrid sync must lower high road cells down to avgRoadY
  const res = 5;
  const heightGrid = new Float32Array(res * res).fill(1.135);
  const roadGrid = new Uint8Array(res * res);
  const parkGrid = new Uint8Array(res * res);
  roadGrid[2 * res + 2] = 1;
  heightGrid[2 * res + 2] = 1.168; // Old raised road cell
  syncSidewalkHeights(heightGrid, roadGrid, parkGrid, avgRoadY, sidewalkY, res);
  assert.ok(Math.abs(heightGrid[2 * res + 2] - avgRoadY) < 1e-5, "Nav heightGrid road cell must lower to avgRoadY");
  assert.ok(Math.abs(heightGrid[2 * res + 3] - sidewalkY) < 1e-5, "Nav heightGrid sidewalk cell must sit above road");
});

test("isDistantHouseOutsideMainMap excludes all marginal & corner rim streets inside circular map perimeter", () => {
  const mapRadius = 20;
  // Diagonal point at r ≈ 19.8 (< mapRadius) where old square halfBox (0.705*20 = 14.1) failed!
  assert.equal(
    isDistantHouseOutsideMainMap(14.5, 13.5, 0, 0, mapRadius),
    false,
    "Diagonal peripheral rim point inside circle must be excluded"
  );
  // Barely outside rim inside 1.045 safety buffer (r = 20.6)
  assert.equal(isDistantHouseOutsideMainMap(20.6, 0, 0, 0, mapRadius), false, "Perimeter safety buffer must block edge clipping");
  // Safely outside on surrounding valley slope (r = 22.0 > 20 * 1.045 = 20.9)
  assert.equal(isDistantHouseOutsideMainMap(22.0, 0, 0, 0, mapRadius), true, "Houses cleanly outside perimeter must be allowed");
});

test("sampleValleCentralProfile sculptures Costa Rican cardinal green mountains (Barva, Carpintera, Pico Blanco, Cruz de Alajuelita, Desamparados)", () => {
  const R = 21;
  const northBarva = sampleValleCentralProfile(0, -R * 3.5, 0, 0, R);
  const eastCartago = sampleValleCentralProfile(R * 3.5, 0, 0, 0, R);
  const westEscazu = sampleValleCentralProfile(-R * 3.5, 0, 0, 0, R);
  const southDesamparados = sampleValleCentralProfile(0, R * 3.5, 0, 0, R);

  // North Macizo Barva & West Escazú tower well above the lower open South (Desamparados)
  assert.ok(northBarva.y > southDesamparados.y + 4.0, `North Macizo Barva (${northBarva.y}) must tower over South hills (${southDesamparados.y})`);
  assert.ok(westEscazu.y > southDesamparados.y + 3.0, `West Escazú (${westEscazu.y}) must rise steeply above South hills (${southDesamparados.y})`);
  assert.ok(eastCartago.y > southDesamparados.y + 2.0, `East Cartago ridges (${eastCartago.y}) must exceed open South valley`);

  // Cerro Chompipe NNE (-1.18 rad, 3.72*R) elevates distinctly above adjacent flank
  const chompipe = sampleValleCentralProfile(Math.cos(-1.18) * R * 3.72, Math.sin(-1.18) * R * 3.72, 0, 0, R);
  const chompipeFlank = sampleValleCentralProfile(Math.cos(-0.72) * R * 3.72, Math.sin(-0.72) * R * 3.72, 0, 0, R);
  assert.ok(chompipe.chompipeWeight > 0.9 && chompipe.y > chompipeFlank.y + 2.0, "Cerro Chompipe must crest distinctly above flank");

  // Cerro Pico Blanco WSW (2.76 rad, 3.58*R) rises as a high sharp triangular western summit
  const picoBlanco = sampleValleCentralProfile(Math.cos(2.76) * R * 3.58, Math.sin(2.76) * R * 3.58, 0, 0, R);
  const picoFlank = sampleValleCentralProfile(Math.cos(2.05) * R * 3.58, Math.sin(2.05) * R * 3.58, 0, 0, R);
  assert.ok(picoBlanco.picoBlancoWeight > 0.9 && picoBlanco.y > picoFlank.y + 4.0, "Cerro Pico Blanco must rise cleanly above flank");

  // Cerro San Miguel / Cruz de Alajuelita SW (2.38 rad, 3.18*R) creates a distinct summit near Pico Blanco
  const cruz = sampleValleCentralProfile(Math.cos(2.38) * R * 3.18, Math.sin(2.38) * R * 3.18, 0, 0, R);
  assert.ok(cruz.alajuelitaWeight > 0.9 && cruz.y > southDesamparados.y + 4.0, "Cruz de Alajuelita ridge must crest clearly");
});

test("flattenPark unifies Parque El Bosque flush with sidewalkY and locates relocated NW planché & northern playground", () => {
  const opts = { avgRoadY: 1.122, sidewalkY: 1.148, inPark: true, isParkVertex: true, flattenPark: true };
  assert.equal(computeLeveledVertexY(1.05, opts), 1.148, "Sunken park lawn lifts flush to sidewalkY");
  assert.equal(computeLeveledVertexY(1.175, opts), 1.148, "Raised old park path flattens flush to sidewalkY");
  assert.equal(computeLeveledVertexY(1.252, opts), 1.148, "Old elevated GLB gray planché flattens flush to sidewalkY");

  // Relocated MINI_PLANCHE sits inside NW Parque El Bosque
  assert.ok(isInCentralPark(MINI_PLANCHE.x, MINI_PLANCHE.z), "Relocated planché must sit inside Parque El Bosque");
  // Northern Playground sits inside northern Parque El Bosque and avoids the central circle
  assert.ok(isInCentralPark(NORTH_PLAYGROUND.x, NORTH_PLAYGROUND.z), "Northern playground must sit inside Parque El Bosque");
  assert.equal(isInNorthernPlayground(NORTH_PLAYGROUND.x, NORTH_PLAYGROUND.z), true);
  assert.equal(isInNorthernPlayground(-2.19, -1.25), false, "Central campfire clearing stays outside northern playground");
});

test("shouldStripGlbTriangle removes all low GLB ground triangles & oversized stray bridges while keeping Church & compact buildings", () => {
  // Irregular GLB street/lot/park ground triangles inside disc must be stripped
  assert.equal(
    shouldStripGlbTriangle({ cy: 1.135, triSpanXZ: 1.8, worldUpDot: 0.99, rCenter: 8.5, mapRadius: 21 }),
    true,
    "Low GLB ground triangle inside disc must be stripped in favor of flat discs"
  );
  // Outer dark plaque rim (< 0.72) stays intact
  assert.equal(
    shouldStripGlbTriangle({ cy: 0.45, triSpanXZ: 1.5, worldUpDot: 0.5, rCenter: 20.5, mapRadius: 21 }),
    false,
    "Dark diorama plaque rim must remain intact"
  );
  // Giant SW stray orange bridge triangle crossing streets/blocks (> 1.65 span) must be stripped
  assert.equal(
    shouldStripGlbTriangle({ cy: 1.62, triSpanXZ: 2.35, worldUpDot: 0.92, rCenter: 10.0, mapRadius: 21, isChurchZone: false }),
    true,
    "Oversized stray bridge shard outside church zone must be stripped"
  );
  // Compact intact GLB building stays intact
  assert.equal(
    shouldStripGlbTriangle({ cy: 1.65, triSpanXZ: 0.72, worldUpDot: 0.95, rCenter: 12.0, mapRadius: 21, isChurchZone: false }),
    false,
    "Compact GLB house roof must remain intact"
  );
  // Old ugly GLB church structure AND its stray dark street-level ground slabs must be stripped completely
  assert.equal(
    shouldStripGlbTriangle({ cy: 1.95, triSpanXZ: 2.2, worldUpDot: 0.90, rCenter: 6.5, mapRadius: 21, isChurchZone: true }),
    true,
    "Old low-poly GLB church mesh must be stripped cleanly"
  );
  assert.equal(
    shouldStripGlbTriangle({ cy: 1.15, triSpanXZ: 0.9, worldUpDot: 0.95, rCenter: 6.5, mapRadius: 21, isChurchZone: true }),
    true,
    "Stray GLB ground slabs inside old church zone must be stripped so streets stay flat"
  );
  // Slanted low diorama skirt peeking up into streets (cy < 0.72 but triMaxY >= 1.05) must also be stripped
  assert.equal(
    shouldStripGlbTriangle({ cy: 0.45, triMaxY: 1.18, triSpanXZ: 0.8, worldUpDot: 0.25, rCenter: 8.0, mapRadius: 21 }),
    true,
    "Slanted GLB shard poking above avgRoadY must be stripped"
  );
});

test("buildSignedRoadDistanceField produces negative road interiors, positive sidewalk exteriors, and smooth zero-crossing", () => {
  const res = 15;
  const roadMask = new Uint8Array(res * res);
  // Horizontal 4-cell wide road across rows 6..9
  for (let z = 6; z <= 9; z++) {
    for (let x = 2; x < res - 2; x++) {
      roadMask[z * res + x] = 1;
    }
  }
  const sdf = buildSignedRoadDistanceField(roadMask, res, 8);
  assert.ok(sdf[7 * res + 7] < -0.5, `Road center must be strictly negative SDF, got ${sdf[7 * res + 7]}`);
  assert.ok(sdf[4 * res + 7] > 1.0, `Sidewalk/block interior must be positive SDF, got ${sdf[4 * res + 7]}`);
  // Boundary transition between road edge (z=6) and sidewalk edge (z=5) straddles 0 cleanly
  assert.ok(sdf[6 * res + 7] < 0 && sdf[5 * res + 7] > 0, "Zero crossing must occur cleanly between road cell and sidewalk cell");
});

test("straightenRoadSdfAlongTangents irons out wavy zig-zag curb ripples while preserving road centerline and sharp 90-degree corners", () => {
  const res = 64;
  const roadMask = new Uint8Array(res * res);
  // Horizontal street with periodic ±1px wavy scalloped edges (period = 8px)
  for (let x = 4; x < res - 4; x++) {
    const wave = Math.round(Math.sin((x / 8) * Math.PI * 2));
    const zMin = 26 + wave;
    const zMax = 38 + wave;
    for (let z = zMin; z <= zMax; z++) {
      roadMask[z * res + x] = 1;
    }
  }
  const rawSdf = buildSignedRoadDistanceField(roadMask, res, 14);
  const straightSdf = straightenRoadSdfAlongTangents(rawSdf, res, 3, 7);

  // Measure zero-crossing Z variance along the north curb (x = 14..50)
  const measureEdgeVariance = (field) => {
    const zs = [];
    for (let x = 14; x <= 50; x++) {
      for (let z = 20; z < 32; z++) {
        const a = field[z * res + x];
        const b = field[(z + 1) * res + x];
        if (a >= 0 && b < 0) {
          zs.push(z + a / (a - b));
          break;
        }
      }
    }
    const mean = zs.reduce((acc, v) => acc + v, 0) / zs.length;
    return zs.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / zs.length;
  };

  const rawVar = measureEdgeVariance(rawSdf);
  const straightVar = measureEdgeVariance(straightSdf);
  assert.ok(
    straightVar < rawVar * 0.35,
    `Expected wavy curb variance to drop by >65% (raw=${rawVar.toFixed(4)}, straight=${straightVar.toFixed(4)})`
  );
  // Road center must stay strictly negative
  assert.ok(
    straightSdf[32 * res + 32] < -4.0,
    `Road centerline must remain strongly negative, got ${straightSdf[32 * res + 32]}`
  );
});

test("vectorSidewalks simplifies wavy block contours into ruler-straight edges and smooth corner fillets", () => {
  // Construct a noisy wavy 4m x 2m rectangle with 120 vertices along its perimeter
  const wavy = [];
  for (let i = 0; i < 30; i++) {
    const t = i / 30;
    wavy.push({ x: t * 4.0, z: Math.sin(i * 1.3) * 0.03 });
  }
  for (let i = 0; i < 30; i++) {
    const t = i / 30;
    wavy.push({ x: 4.0 + Math.sin(i * 1.1) * 0.03, z: t * 2.0 });
  }
  for (let i = 0; i < 30; i++) {
    const t = i / 30;
    wavy.push({ x: (1 - t) * 4.0, z: 2.0 + Math.sin(i * 1.4) * 0.03 });
  }
  for (let i = 0; i < 30; i++) {
    const t = i / 30;
    wavy.push({ x: Math.sin(i * 1.2) * 0.03, z: (1 - t) * 2.0 });
  }

  const straight = simplifyClosedPolygon(wavy, 0.068, 0.085);
  assert.ok(
    straight.length >= 4 && straight.length <= 6,
    `Expected wavy 120-pt block to collapse to ~4 clean corners, got ${straight.length}`
  );

  const filleted = filletPolygonCorners(straight, 0.13, 4);
  assert.ok(
    filleted.length > straight.length,
    `Corner filleting should replace sharp corners with smooth arcs (got ${filleted.length} verts)`
  );
});

test("buildVectorSidewalkGeometry extracts closed 3D extruded curb blocks with 2 material groups", () => {
  const res = 64;
  const roadMask = new Uint8Array(res * res);
  // Outer perimeter road + cross-shaped street dividing the map into 4 crisp closed urban blocks
  for (let i = 0; i < res; i++) {
    roadMask[i] = 1;
    roadMask[(res - 1) * res + i] = 1;
    roadMask[i * res] = 1;
    roadMask[i * res + (res - 1)] = 1;
    for (let w = 29; w <= 34; w++) {
      roadMask[w * res + i] = 1;
      roadMask[i * res + w] = 1;
    }
  }
  const sdf = buildSignedRoadDistanceField(roadMask, res, 14);
  const loops = extractIsoContours(sdf, res, -10, -10, 20, 20, 0);
  assert.ok(loops.length >= 4, `Marching Squares must extract 4 closed block contours, got ${loops.length}`);

  const result = buildVectorSidewalkGeometry(sdf, {
    srcRes: res,
    mapCenter: { x: 0, z: 0 },
    mapSize: { x: 20, z: 20 },
    mapRadius: 10,
    curbHeight: 0.026,
    traceRes: 64,
    simplifyEpsilon: 0.06,
    filletRadius: 0.12,
  });
  assert.ok(result.geometry, "Must produce a merged THREE.ExtrudeGeometry");
  assert.ok(result.blockCount >= 3, `Expected >= 3 extruded blocks (Parque El Bosque merges central-west), got ${result.blockCount}`);
  assert.ok(result.geometry.attributes.position.count > 100, "Extruded geometry must have valid vertices");
  assert.ok(
    result.geometry.groups.length >= 2 &&
      new Set(result.geometry.groups.map((g) => g.materialIndex)).size === 2,
    "ExtrudeGeometry must expose 2 distinct material groups (top cap + vertical curb wall)"
  );
  result.geometry.dispose();
});

test("regularizeBlockEdgesToStreetGrid collapses mid-block dog-legs and aligns residential block edges to exact 0.23 rad street grid", () => {
  const angle = 0.23;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const rot = (u, v) => ({ x: u * c - v * s, z: u * s + v * c });

  // 8m x 3m block rotated at 0.23 rad, with a mid-block 0.11m dog-leg bend on the north edge and slight ~3 deg skew on east edge
  const blockWithDogLeg = [
    rot(0.0, 0.0),
    rot(4.0, 0.11), // mid-block dog-leg bump
    rot(8.0, -0.02),
    rot(8.12, 3.0), // slight angular drift (~2.3 deg)
    rot(4.2, 2.91), // mid-block wobble on south edge
    rot(0.0, 3.0),
  ];

  const reg = regularizeBlockEdgesToStreetGrid(blockWithDogLeg, {
    streetAngle: 0.23,
    maxAngleDeg: 8.5,
    minEdgeLen: 0.45,
    maxMergeOffset: 0.16,
    maxVertexShift: 0.18,
  });

  assert.equal(reg.length, 4, `Expected mid-block dog-legs to collapse cleanly to 4 crisp corners, got ${reg.length}`);

  // Every edge must be aligned to 0.23 + k*(PI/2) within < 0.5 degrees!
  for (let i = 0; i < reg.length; i++) {
    const a = reg[i];
    const b = reg[(i + 1) % reg.length];
    const edgeAng = Math.atan2(b.z - a.z, b.x - a.x);
    const k = Math.round((edgeAng - angle) / (Math.PI * 0.5));
    let diff = edgeAng - (angle + k * Math.PI * 0.5);
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const degErr = Math.abs((diff * 180) / Math.PI);
    assert.ok(degErr < 0.5, `Edge ${i} must align to exact 0.23 rad street grid (<0.5 deg), got ${degErr.toFixed(3)} deg`);
  }
});

test("getCentralParkSignedDist matches isInCentralPark sign and vanishes smoothly along all 4 boundaries", () => {
  // Deep inside Parque El Bosque -> strictly positive
  const dInside = getCentralParkSignedDist(-2.5, -2.0);
  assert.ok(dInside > 1.0, `Park interior signed distance must be > 1.0, got ${dInside}`);
  assert.equal(isInCentralPark(-2.5, -2.0), true);

  // Outside park (north across Av. 60) -> strictly negative
  const dOutside = getCentralParkSignedDist(-2.5, -7.0);
  assert.ok(dOutside < -1.0, `Outside park signed distance must be < -1.0, got ${dOutside}`);
  assert.equal(isInCentralPark(-2.5, -7.0), false);

  // Northern green strip of Parque El Bosque right up to Av. 60 (where stray houses used to spawn) MUST be inside the park!
  assert.equal(isInCentralPark(-2.39, -5.54), true, "NW-center northern park lawn must be inside Parque El Bosque");
  assert.equal(isInCentralPark(0.25, -4.91), true, "NE corner northern park lawn must be inside Parque El Bosque");
  assert.equal(isInCentralPark(0.31, -5.35), true, "NE Av. 60 edge inside park must be inside Parque El Bosque");

  // Exact point on straight horizontal Av. 60 northEdge (z = -5.74) -> ~0
  const dOnBorder = getCentralParkSignedDist(-2.5, -5.74);
  assert.ok(Math.abs(dOnBorder) < 1e-5, `Signed distance right on straight Av. 60 northEdge must be 0, got ${dOnBorder}`);

  // Reserved church lot bounds match cleared GLB church footprint
  assert.equal(isInChurchLot(6.3, 2.2), true);
  assert.equal(isInChurchLot(-2.5, -2.0), false);
});

test("buildVectorCurbDistanceField computes exact world-unit signed distance to 3D vector curbs for uniform sidewalk width", () => {
  // Single crisp 6m x 4m raised urban block from x in [-3, 3], z in [-2, 2]
  const block = {
    pts: [
      { x: -3, z: -2 },
      { x: 3, z: -2 },
      { x: 3, z: 2 },
      { x: -3, z: 2 },
    ],
    holes: [],
  };
  const { sampleCurbSignedDist } = buildVectorCurbDistanceField([block], [], {
    res: 256,
    mapCenter: { x: 0, z: 0 },
    mapSize: { x: 12, z: 12 },
    mapRadius: 6,
    bandRadius: 0.85,
    maxBand: 1.2,
  });

  // Exactly UNIFORM_SIDEWALK_WIDTH (0.22) inside north curb (z = -2 + 0.22 = -1.78)
  const dInsideSw = sampleCurbSignedDist(0, -2 + UNIFORM_SIDEWALK_WIDTH);
  assert.ok(
    Math.abs(dInsideSw - UNIFORM_SIDEWALK_WIDTH) < 0.025,
    `Expected exact +${UNIFORM_SIDEWALK_WIDTH} world distance at sidewalk inner line, got ${dInsideSw.toFixed(4)}`
  );

  // Right on curb edge (z = -2.0) -> ~0
  const dOnCurb = sampleCurbSignedDist(0, -2.0);
  assert.ok(Math.abs(dOnCurb) < 0.03, `Expected ~0 right on curb wall, got ${dOnCurb.toFixed(4)}`);

  // Inside street (0.40 outside north curb, z = -2.40) -> ~ -0.40
  const dInStreet = sampleCurbSignedDist(0, -2.40);
  assert.ok(
    Math.abs(dInStreet - -0.40) < 0.03,
    `Expected exact -0.40 world distance inside street, got ${dInStreet.toFixed(4)}`
  );
});

test("Navigation strictly blocks Río Tiribí, tributary creek behind grey warehouse, and Y-confluence while keeping Ruta 207 bridge walkable", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });

  // Build synthetic terrain root so navGridReady becomes true
  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.12, 0, 0.1, 1.12, 0, 0, 1.12, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  // 1) Points inside Río Tiribí channel and banks must return isWalkable === false
  const riverSamples = [
    [-8.0, getRioTiribiCenterZ(-8.0)],
    [-1.03, getRioTiribiCenterZ(-1.03)],
    [2.2, getRioTiribiCenterZ(2.2)],
    [2.2, getRioTiribiCenterZ(2.2) + 0.62], // South talud
    [-1.03, getRioTiribiCenterZ(-1.03) - 0.62], // North talud
  ];
  for (const [rx, rz] of riverSamples) {
    assert.equal(
      nav.isWalkable(rx, rz),
      false,
      `Río Tiribí point (${rx.toFixed(2)}, ${rz.toFixed(2)}) must NOT be walkable`
    );
  }

  // 2) Points inside the tributary creek behind the grey warehouse and at the Y-confluence must return isWalkable === false
  const tributarySamples = [
    [-4.52, 17.20], // Behind SW corner of grey warehouse
    [-4.22, 15.95], // Directly behind west flank of grey warehouse
    [-3.96, 14.65], // Behind NW corner of grey warehouse
    [-3.76, 13.55], // Approaching Y-confluence
    [TIRIBI_TRIBUTARY_CONFLUENCE.x, TIRIBI_TRIBUTARY_CONFLUENCE.z], // Exact Y-confluence
  ];
  for (const [tx, tz] of tributarySamples) {
    assert.equal(isInTiribiTributaryWater(tx, tz), true, `Expected (${tx}, ${tz}) inside tributary water`);
    assert.equal(isInTiribiWaterwayBlocked(tx, tz), true, `Expected (${tx}, ${tz}) blocked by waterway guard`);
    assert.equal(
      nav.isWalkable(tx, tz),
      false,
      `Tributary/confluence point (${tx.toFixed(2)}, ${tz.toFixed(2)}) must NOT be walkable`
    );
    assert.equal(
      isSafePedestrianPoint(tx, tz, { navData: nav.getNavData() }),
      false,
      `Pedestrians must NOT spawn or walk on tributary point (${tx.toFixed(2)}, ${tz.toFixed(2)})`
    );
  }

  // 3) Ruta 207 bridge deck (roadway center + bridge approaches) must return isWalkable === true
  const bridgeCenterX = RUTA_207_BRIDGE_CENTER_X;
  const bridgeCenterZ = RUTA_207_BRIDGE_CENTER_Z;
  assert.equal(isOnRuta207Bridge(bridgeCenterX, bridgeCenterZ), true);
  assert.equal(
    nav.isWalkable(bridgeCenterX, bridgeCenterZ),
    true,
    `Ruta 207 bridge center (${bridgeCenterX.toFixed(2)}, ${bridgeCenterZ.toFixed(2)}) must be walkable`
  );
  const bridgeNorthZ = bridgeCenterZ - 0.35;
  assert.equal(
    nav.isWalkable(getRuta207SectorCenterX(bridgeNorthZ), bridgeNorthZ),
    true,
    "Ruta 207 bridge north span must be walkable"
  );
  const bridgeSouthZ = bridgeCenterZ + 0.35;
  assert.equal(
    nav.isWalkable(getRuta207SectorCenterX(bridgeSouthZ), bridgeSouthZ),
    true,
    "Ruta 207 bridge south span must be walkable"
  );
});

test("createTiribiRiverSector builds tributary canyon, instanced bamboo/rocks, grey concrete Ruta 207 bridge, yellow Saucitos rail, and removes 5 invasive houses", () => {
  const scene = new THREE.Scene();
  const sector = createTiribiRiverSector({ scene, avgRoadY: 1.122, sidewalkY: 1.148 });
  const root = sector.group;

  assert.ok(root.getObjectByName("rioTiribiCanyon"), "Río Tiribí canyon mesh must exist");
  assert.ok(root.getObjectByName("rioTiribiWater"), "Río Tiribí water mesh must exist");
  assert.ok(root.getObjectByName("tiribiTributaryCanyon"), "Tributary creek canyon mesh must exist");
  assert.ok(root.getObjectByName("tiribiTributaryWater"), "Tributary creek water mesh must exist");
  assert.ok(root.getObjectByName("tiribiCanyonRocks")?.isInstancedMesh, "Riverbed rocks must use InstancedMesh");
  assert.ok(root.getObjectByName("tiribiBambooCulms")?.isInstancedMesh, "Bamboo culms must use InstancedMesh");
  assert.ok(root.getObjectByName("tiribiBambooFoliage")?.isInstancedMesh, "Bamboo foliage must use InstancedMesh");
  assert.ok(root.getObjectByName("tiribiRiparianBushes")?.isInstancedMesh, "Riparian bushes must use InstancedMesh");
  assert.ok(root.getObjectByName("ruta207Bridge"), "Ruta 207 bridge group must exist");
  assert.ok(root.getObjectByName("saucitosYellowPedestrianRail"), "Parque Los Saucitos yellow tubular rail must exist");

  // 5 invasive houses behind/west of grey warehouse & on river bank + 4 cramped south fringe houses removed -> Impact Global remains
  const neighborhood = root.getObjectByName("periSurroundingNeighborhood");
  assert.ok(neighborhood);
  assert.equal(neighborhood.children.length, 1, "Only Impact Global church should remain in periSurroundingNeighborhood after clearing cramped south fringe houses");
});

test("Parque Los Saucitos allows free passage from park interior to river overlook while keeping Río Tiribí channel blocked", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });

  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.12, 0, 0.1, 1.12, 0, 0, 1.12, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const parkInterior = [SAUCITOS_PARK_CENTER.x, SAUCITOS_PARK_CENTER.z];
  const parkMidPath = [SAUCITOS_PARK_CENTER.x, SAUCITOS_PARK_CENTER.z + 0.45];
  const parkOverlookRim = [SAUCITOS_PARK_CENTER.x, getRioTiribiCenterZ(SAUCITOS_PARK_CENTER.x) - 0.80];

  for (const [wx, wz] of [parkInterior, parkMidPath, parkOverlookRim]) {
    assert.equal(
      nav.isWalkable(wx, wz),
      true,
      `Parque Los Saucitos point (${wx.toFixed(2)}, ${wz.toFixed(2)}) toward river overlook must be walkable`
    );
  }

  // Directly south of the park overlook (off the Ruta 207 bridge deck), the Río Tiribí channel must remain blocked
  const riverSampleX = 4.95;
  const riverCenterZ = getRioTiribiCenterZ(riverSampleX);
  assert.equal(
    nav.isWalkable(riverSampleX, riverCenterZ),
    false,
    "Río Tiribí water channel below Parque Los Saucitos must remain blocked"
  );
});

test("saucitosYellowPedestrianRail height stays proportional to AVATAR_SCALE (waist height, well below cyclist chest)", () => {
  const scene = new THREE.Scene();
  const sidewalkY = 1.148;
  const sector = createTiribiRiverSector({ scene, avgRoadY: 1.122, sidewalkY });
  const rail = sector.group.getObjectByName("saucitosYellowPedestrianRail");
  assert.ok(rail, "saucitosYellowPedestrianRail must exist");

  rail.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rail);
  const railTopHeightAboveSidewalk = box.max.y - sidewalkY;
  const maxCalibratedHeight = AVATAR_SCALE * 1.15; // ~0.0667 (waist-height pedestrian rail, well below cyclist chest)

  assert.ok(
    SAUCITOS_YELLOW_RAIL_HEIGHT <= maxCalibratedHeight,
    `SAUCITOS_YELLOW_RAIL_HEIGHT (${SAUCITOS_YELLOW_RAIL_HEIGHT}) must be <= ${maxCalibratedHeight.toFixed(4)}`
  );
  assert.ok(
    railTopHeightAboveSidewalk > 0.035 && railTopHeightAboveSidewalk <= maxCalibratedHeight,
    `Rendered rail height (${railTopHeightAboveSidewalk.toFixed(4)}) must sit in calibrated waist range (0.035..${maxCalibratedHeight.toFixed(4)}]`
  );
});

test("Tributary creek and Río Tiribí water meshes face upward (+Y), sit above riverbed, and intersect cleanly at Y-confluence", () => {
  const scene = new THREE.Scene();
  const avgRoadY = 1.122;
  const sidewalkY = 1.148;
  const sector = createTiribiRiverSector({ scene, avgRoadY, sidewalkY });
  const root = sector.group;

  const riverWater = root.getObjectByName("rioTiribiWater");
  const tribWater = root.getObjectByName("tiribiTributaryWater");
  const tribCanyon = root.getObjectByName("tiribiTributaryCanyon");
  assert.ok(riverWater && tribWater && tribCanyon);

  const avgNormalY = (mesh) => {
    const n = mesh.geometry.attributes.normal;
    let sum = 0;
    for (let i = 0; i < n.count; i++) sum += n.getY(i);
    return sum / n.count;
  };

  assert.ok(avgNormalY(riverWater) > 0.95, `rioTiribiWater normals must face +Y (got ${avgNormalY(riverWater).toFixed(3)})`);
  assert.ok(avgNormalY(tribWater) > 0.95, `tiribiTributaryWater normals must face +Y (got ${avgNormalY(tribWater).toFixed(3)})`);
  assert.ok(avgNormalY(tribCanyon) > 0.5, `tiribiTributaryCanyon normals must face upward (got ${avgNormalY(tribCanyon).toFixed(3)})`);

  const riverBox = new THREE.Box3().setFromObject(riverWater);
  const tribWaterBox = new THREE.Box3().setFromObject(tribWater);
  const tribCanyonBox = new THREE.Box3().setFromObject(tribCanyon);

  assert.ok(
    tribWaterBox.min.y > tribCanyonBox.min.y + 0.05,
    `Tributary water (${tribWaterBox.min.y.toFixed(3)}) must sit clearly above canyon riverbed (${tribCanyonBox.min.y.toFixed(3)})`
  );
  const xzIntersects =
    tribWaterBox.min.x <= riverBox.max.x &&
    tribWaterBox.max.x >= riverBox.min.x &&
    tribWaterBox.min.z <= riverBox.max.z &&
    tribWaterBox.max.z >= riverBox.min.z;
  assert.ok(
    xzIntersects && Math.abs(tribWaterBox.min.y - riverBox.min.y) < 0.01,
    "Tributary water mesh must intersect Río Tiribí water mesh in XZ at matching water elevation at the Y-confluence"
  );
  assert.ok(
    tribWaterBox.containsPoint(new THREE.Vector3(TIRIBI_TRIBUTARY_CONFLUENCE.x, tribWaterBox.min.y, TIRIBI_TRIBUTARY_CONFLUENCE.z + 0.15)),
    "Tributary water must reach the Y-confluence mouth behind the grey warehouse"
  );
});

test("Río Tiribí and tributary creek have organic non-linear meanders while preserving Ruta 207 bridge passability and Av. 68 north clearance", () => {
  // Verify non-linear S-meander amplitude along Río Tiribí
  let minOffset = Infinity;
  let maxOffset = -Infinity;
  for (let wx = -14.0; wx <= 9.0; wx += 0.5) {
    const off = getRioTiribiMeanderOffset(wx);
    minOffset = Math.min(minOffset, off);
    maxOffset = Math.max(maxOffset, off);
    // Strict north limit: river center must stay well south of Av. 68 across the entire corridor
    const avZ = getAv68CenterZ(wx);
    const riverZ = getRioTiribiCenterZ(wx);
    assert.ok(
      riverZ - avZ >= 2.0,
      `Río Tiribí at x=${wx.toFixed(1)} (z=${riverZ.toFixed(2)}) must stay well south of Av. 68 (z=${avZ.toFixed(2)})`
    );
  }
  assert.ok(
    maxOffset - minOffset >= 0.45,
    `Río Tiribí must exhibit genuine organic meander range >= 0.45 (got ${(maxOffset - minOffset).toFixed(3)})`
  );

  // Ruta 207 bridge anchor remains pinned cleanly under the bridge deck
  const bridgeRiverZ = getRioTiribiCenterZ(RUTA_207_BRIDGE_CENTER_X);
  assert.ok(
    Math.abs(bridgeRiverZ - RUTA_207_BRIDGE_CENTER_Z) < 0.08,
    `Río Tiribí must stay pinned under Ruta 207 bridge (riverZ=${bridgeRiverZ.toFixed(3)}, bridgeZ=${RUTA_207_BRIDGE_CENTER_Z})`
  );

  // Tributary creek polyline exhibits non-linear S-bends (not a straight chord)
  const [x0, z0] = TIRIBI_TRIBUTARY_POLYLINE[0];
  const [x1, z1] = TIRIBI_TRIBUTARY_POLYLINE[TIRIBI_TRIBUTARY_POLYLINE.length - 1];
  let maxTribDev = 0;
  for (let i = 1; i < TIRIBI_TRIBUTARY_POLYLINE.length - 1; i++) {
    const [px, pz] = TIRIBI_TRIBUTARY_POLYLINE[i];
    const t = (pz - z0) / (z1 - z0);
    const chordX = x0 + (x1 - x0) * t;
    maxTribDev = Math.max(maxTribDev, Math.abs(px - chordX));
  }
  assert.ok(
    maxTribDev >= 0.25,
    `Tributary creek must curve organically away from straight chord (>= 0.25, got ${maxTribDev.toFixed(3)})`
  );

  // Verify navigation blocks the curved axes while keeping Ruta 207 bridge walkable
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });
  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.12, 0, 0.1, 1.12, 0, 0, 1.12, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  for (const wx of [-9.5, -6.8, -1.03, 1.4, 3.2]) {
    assert.equal(nav.isWalkable(wx, getRioTiribiCenterZ(wx)), false, `Curved Río Tiribí at x=${wx} must be blocked`);
  }
  for (const [tx, tz] of TIRIBI_TRIBUTARY_POLYLINE.slice(1, -1)) {
    if (isOnAv11TributaryBridge(tx, tz)) continue; // Av. 11 bridge deck spans the creek here (South Phase 2)
    assert.equal(nav.isWalkable(tx, tz), false, `Curved tributary waypoint (${tx}, ${tz}) must be blocked`);
  }
  assert.equal(nav.isWalkable(RUTA_207_BRIDGE_CENTER_X, RUTA_207_BRIDGE_CENTER_Z), true, "Ruta 207 bridge must remain walkable");
});

test("Río Tiribí water flow is inverted downstream (East->West), tributary flows into Y-confluence, and artificial foam rings are removed", () => {
  const scene = new THREE.Scene();
  const sector = createTiribiRiverSector({ scene, avgRoadY: 1.122, sidewalkY: 1.148 });
  const root = sector.group;

  const riverWater = root.getObjectByName("rioTiribiWater");
  const tribWater = root.getObjectByName("tiribiTributaryWater");
  assert.ok(riverWater && tribWater);

  // Separate materials so each waterway controls its own physical flow direction
  assert.notEqual(riverWater.material, tribWater.material, "Río Tiribí and tributary must use decoupled flow materials");
  assert.equal(
    riverWater.material.uniforms.uFlowDir.value,
    -1.0,
    "Río Tiribí flow must be inverted (uFlowDir = -1.0: East -> West downstream)"
  );
  assert.equal(
    tribWater.material.uniforms.uFlowDir.value,
    1.0,
    "Tributary creek flow must run South -> North into the Y-confluence (uFlowDir = +1.0)"
  );

  // Verify update(elapsed) animates both decoupled water materials
  sector.update(4.25);
  assert.equal(riverWater.material.uniforms.uTime.value, 4.25);
  assert.equal(tribWater.material.uniforms.uTime.value, 4.25);

  // Artificial circular white rock foam rings must be completely removed
  assert.equal(root.getObjectByName("tiribiRockFoamRings"), undefined, "Artificial white foam rings must be removed");
});

test("South Phase 2: zero houses over Río Tiribí between Diagonal 66 and Vía 207, clean Diag. 66 concrete bridge, and east Ruta 207 houses strictly south of talud", () => {
  const scene = new THREE.Scene();
  const sector = createTiribiRiverSector({ scene, avgRoadY: 1.122, sidewalkY: 1.148 });
  const root = sector.group;

  // Every point along Río Tiribí channel & both taludes between Vía 207 and Diagonal 66 must be cleared of houses
  for (let wx = 6.0; wx <= 10.2; wx += 0.6) {
    const rz = getRioTiribiCenterZ(wx);
    assert.equal(isInTiribiClearedZone(wx, rz), true, `River center at x=${wx.toFixed(1)} must be cleared`);
    assert.equal(
      isInTiribiClearedZone(wx, rz - RIO_TIRIBI_HALF_WIDTH - 0.55),
      true,
      `North talud between Vía 207 and Diag. 66 at x=${wx.toFixed(1)} must be cleared of houses`
    );
    assert.equal(
      isInTiribiClearedZone(wx, rz + RIO_TIRIBI_HALF_WIDTH + 0.55),
      true,
      `South talud between Vía 207 and Diag. 66 at x=${wx.toFixed(1)} must be cleared of houses`
    );
  }

  // Diag. 66 crossing must be a clean concrete bridge with parapets (not an unrailed flat invasion)
  const diagBridge = root.getObjectByName("diag66Bridge");
  assert.ok(diagBridge, "diag66Bridge concrete bridge group must exist");
  assert.equal(isOnDiag66Bridge(DIAG_66_BRIDGE_CENTER_X, DIAG_66_BRIDGE_CENTER_Z), true);
  assert.ok(
    Math.abs(DIAG_66_BRIDGE_CENTER_X - getDiag66CenterX(DIAG_66_BRIDGE_CENTER_Z)) < 0.05,
    "Diag. 66 bridge must align with Diag. 66 centerline"
  );

  // Phase 3.5: Old houses obstructing SE_PLAZA_LOOP_POLYLINE (celeste) and eastMiniCommercialPlaza (azul) were removed
  const east207 = root.getObjectByName("ruta207EastSouthHouses");
  assert.ok(east207 && east207.children.length === 0, "Old SE houses obstructing celeste curve & blue plaza must be cleared for Phase 3.5");
});

test("South Phase 2: Centro Comercial San Antonio is strictly 1-level L-shape outside Ruta 207, with Impact Global at (-2.55, 16.10)", () => {
  const scene = new THREE.Scene();
  const sector = createTiribiRiverSector({ scene, avgRoadY: 1.122, sidewalkY: 1.148 });
  const root = sector.group;

  const periGroup = root.getObjectByName("periSanAntonio");
  const periAnchor = root.getObjectByName("periAnchor");
  const northWing = root.getObjectByName("sanAntonioNorthWing");
  const kiosk = root.getObjectByName("sanAntonioKiosk");
  const fence = root.getObjectByName("periTerracottaFence");
  const totem = root.getObjectByName("periTotem");
  const busStop = root.getObjectByName("laPeriBusStop");
  const impactGlobal = root.getObjectByName("impactGlobalChurch");

  assert.ok(periGroup && periAnchor && northWing && kiosk && fence && totem && busStop, "All Centro Comercial San Antonio parts must exist");
  assert.equal(periGroup.userData.levels, 1, "Centro Comercial San Antonio must be 1 level");
  assert.equal(periAnchor.userData.levels, 1, "Peri anchor must be 1 level");
  assert.equal(northWing.userData.levels, 1, "North L-wing must be strictly 1 level");
  assert.equal(kiosk.userData.levels, 1, "NE kiosk must be 1 level");

  assert.ok(impactGlobal, "Impact Global Evangelical Church must exist");
  assert.ok(
    Math.hypot(impactGlobal.position.x - -2.55, impactGlobal.position.z - 16.10) < 0.05,
    "Impact Global must preserve the (-2.55, 16.10) volume"
  );

  // Every commercial building collider must have levels === 1 and stay strictly west of Ruta 207
  for (const box of SOUTH_COMMERCIAL_SOLID_COLLIDERS) {
    assert.equal(box.levels, 1, `Collider ${box.id} must have levels === 1`);
    const cR = Math.cos(box.rotY || 0);
    const sR = Math.sin(box.rotY || 0);
    const localCorners = [
      [-box.halfW, -box.halfD],
      [box.halfW, -box.halfD],
      [-box.halfW, box.halfD],
      [box.halfW, box.halfD],
    ];
    for (const [lx, lz] of localCorners) {
      const cx = box.x + lx * cR + lz * sR;
      const cz = box.z - lx * sR + lz * cR;
      const r207West = getRuta207SectorCenterX(cz) - RUTA_207_HALF_WIDTH;
      assert.ok(
        cx < r207West - 0.02,
        `Collider ${box.id} corner (${cx.toFixed(2)}, ${cz.toFixed(2)}) must stay strictly west of Ruta 207 (west edge ${r207West.toFixed(2)})`
      );
    }
  }
});

test("South Phase 2: solid walls block movement, COMMERCIAL_DOOR_TRIGGERS & pedestrian bridges are walkable, waterways stay blocked, and south arc expands without touching Av. 68", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });

  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.12, 0, 0.1, 1.12, 0, 0, 1.12, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const scene = new THREE.Scene();
  const sector = createTiribiRiverSector({ scene, avgRoadY: 1.122, sidewalkY: 1.148, nav });
  assert.equal(sector.group.getObjectByName("westPedestrianBridge"), undefined, "West pedestrian bridge must be removed");
  assert.equal(sector.group.getObjectByName("scoutTributaryFootbridge"), undefined, "Scout tributary footbridge must be removed");
  assert.equal(sector.group.getObjectByName("swBiologicalCorridor"), undefined, "SW biological corridor must be removed");
  assert.equal(sector.group.getObjectByName("calleDamasWalkway"), undefined, "Provisional Calle Damas slab must be removed (native 3D sidewalks)");
  assert.ok(sector.group.getObjectByName("av11TributaryBridge"), "Av. 11 tributary bridge must exist");

  // South Phase 2: Av. 11 bridge deck, both elevated sidewalks walkable; adjacent creek water still blocked
  {
    const b = AV11_TRIBUTARY_BRIDGE;
    const nx = -b.axisZ;
    const nz = b.axisX;
    for (const off of [0, 0.35, -0.35]) {
      const px = b.x + nx * off;
      const pz = b.z + nz * off;
      assert.equal(isOnAv11TributaryBridge(px, pz), true, `Bridge point offset ${off} must be on deck`);
      assert.equal(isInTiribiWaterwayBlocked(px, pz), false, `Bridge offset ${off} must not be blocked`);
      assert.equal(nav.isWalkable(px, pz), true, `Bridge offset ${off} must be walkable`);
    }
    assert.equal(isInTiribiWaterwayBlocked(-4.78, 17.20), true, "Adjacent tributary water must stay blocked");
    assert.equal(nav.isWalkable(-4.78, 17.20), false, "Adjacent tributary water must not be walkable");
    for (const [x, z] of AV11_SOUTH_POLYLINE) {
      assert.ok(Math.hypot(x, z) <= 19.25 + 1e-9, `Av. 11 vertex (${x}, ${z}) must stay within r <= 19.25`);
    }
  }

  // 1) Solid walls (Peri, L-wing, kiosk, totem, closed fence spans, Impact Global) -> isWalkable === false
  for (const box of SOUTH_COMMERCIAL_SOLID_COLLIDERS) {
    assert.equal(isInSouthCommercialSolidWall(box.x, box.z), true, `${box.id} center must register as solid wall`);
    assert.equal(nav.isWalkable(box.x, box.z), false, `Solid collider ${box.id} must NOT be walkable`);
    assert.equal(
      isSafePedestrianPoint(box.x, box.z, { navData: nav.getNavData() }),
      false,
      `Pedestrians must NOT walk inside solid collider ${box.id}`
    );
  }

  // 2) All 5 COMMERCIAL_DOOR_TRIGGERS exist and their thresholds are walkable (isWalkable === true)
  const triggerIds = COMMERCIAL_DOOR_TRIGGERS.map((t) => t.id).sort();
  assert.deepEqual(triggerIds, ["acuario", "impact_global", "papa_johns", "peri", "pops"]);
  for (const trig of COMMERCIAL_DOOR_TRIGGERS) {
    assert.equal(
      isInSouthCommercialSolidWall(trig.x, trig.z, 0.04),
      false,
      `Door trigger ${trig.id} must sit cleanly outside solid walls`
    );
    assert.equal(
      nav.isWalkable(trig.x, trig.z),
      true,
      `Door trigger ${trig.id} at (${trig.x}, ${trig.z}) must be walkable`
    );
  }

  // 3) Former pedestrian bridges are removed (water returns isWalkable === false) and exact 3 corridor access points are walkable
  assert.equal(isOnWestPedestrianBridge(WEST_PEDESTRIAN_BRIDGE.x, WEST_PEDESTRIAN_BRIDGE.z), false);
  assert.equal(
    nav.isWalkable(WEST_PEDESTRIAN_BRIDGE.x, WEST_PEDESTRIAN_BRIDGE.z),
    false,
    "Water at former west pedestrian bridge must return isWalkable === false"
  );
  assert.equal(
    nav.isWalkable(WEST_PEDESTRIAN_BRIDGE.x + 0.95, getRioTiribiCenterZ(WEST_PEDESTRIAN_BRIDGE.x + 0.95)),
    false,
    "Río Tiribí water immediately beside former west pedestrian bridge must remain blocked"
  );

  assert.equal(isOnScoutTributaryFootbridge(SCOUT_TRIBUTARY_FOOTBRIDGE.x, SCOUT_TRIBUTARY_FOOTBRIDGE.z), false);
  assert.equal(
    nav.isWalkable(SCOUT_TRIBUTARY_FOOTBRIDGE.x, SCOUT_TRIBUTARY_FOOTBRIDGE.z),
    false,
    "Water at former Scout tributary footbridge must return isWalkable === false"
  );
  assert.equal(
    nav.isWalkable(-4.06, 16.00),
    false,
    "Tributary creek water away from former Pasarela Scout must remain blocked"
  );

  assert.equal(TIRIBI_CORRIDOR_ACCESS_POINTS.length, 3, "Must define exactly 3 Tiribí corridor access points");
  for (const pt of TIRIBI_CORRIDOR_ACCESS_POINTS) {
    assert.equal(
      nav.isWalkable(pt.x, pt.z),
      true,
      `Corridor access point ${pt.id} at (${pt.x}, ${pt.z}) must be walkable`
    );
  }

  // 4) South boundary arc gives real walkable margin south of Peri/Impact Global without shifting Av. 68 or Saucitos
  const southMarginR = getPlayableBoundaryRadius(-1.5, 19.8, mapCenter, 21, 0.92);
  assert.ok(southMarginR > 21 * 0.92 + 1.0, `South playable arc must expand beyond default 19.32 (got ${southMarginR.toFixed(2)})`);
  assert.equal(nav.isWalkable(-1.5, 19.6), true, "Expanded south margin behind Impact Global/Peri must be walkable");
  const av68BoundaryR = getPlayableBoundaryRadius(-1.03, getAv68CenterZ(-1.03), mapCenter, 21, 0.92);
  assert.equal(av68BoundaryR, 21 * 0.92, "Av. 68 boundary radius must remain completely untouched");
});


test("South Phase 3: Impact Global & Peri reach Av. 11 without invading streets; east L-plaza has 2 solid arms and a clean walkable lot", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });
  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.12, 0, 0.1, 1.12, 0, 0, 1.12, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });
  const scene = new THREE.Scene();
  const sector = createTiribiRiverSector({ scene, avgRoadY: 1.122, sidewalkY: 1.148, nav });

  const corners = (b) => {
    const c = Math.cos(b.rotY || 0);
    const sn = Math.sin(b.rotY || 0);
    return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([kx, kz]) => {
      const lx = kx * b.halfW;
      const lz = kz * b.halfD;
      return [b.x + lx * c + lz * sn, b.z - lx * sn + lz * c];
    });
  };
  const damasClear = 0.245 + 0.22;
  const byId = (id) => [...SOUTH_COMMERCIAL_SOLID_COLLIDERS, ...SOUTH_EAST_COMMERCIAL_SOLID_COLLIDERS].find((b) => b.id === id);

  // Removed props / super baterias cap
  for (const id of ["super_baterias_south_cap", "peri_security_booth", "peri_moto_corral", "east_mini_plaza"]) {
    assert.equal(byId(id), undefined, `${id} must be removed in Phase 3`);
  }
  assert.equal(sector.group.getObjectByName("superBateriasSouthCap"), undefined);
  assert.equal(sector.group.getObjectByName("periSecurityBooth"), undefined);
  assert.equal(sector.group.getObjectByName("periMotoCorral"), undefined);
  assert.equal(sector.group.getObjectByName("impactGlobal10KphDecal"), undefined);
  assert.ok(sector.group.getObjectByName("periFarmaciaStorefront"), "Farmacia storefront must be kept");
  assert.ok(sector.group.getObjectByName("periTotem") && sector.group.getObjectByName("laPeriBusStop"));

  // Impact Global + Peri: reach Av. 11 north sidewalk, never invade Calle Damas, Av. 11 asphalt or the Vía 207 west sidewalk
  for (const [id, maxZ] of [["impact_global_hall", 18.26], ["peri_anchor", 18.10], ["peri_south_extension", 18.10]]) {
    const box = byId(id);
    assert.ok(box, `${id} collider must exist`);
    for (const [cx, cz] of corners(box)) {
      assert.ok(cz <= maxZ + 1e-6, `${id} corner z ${cz.toFixed(2)} must stay north of Av. 11 sidewalk (<= ${maxZ})`);
      assert.ok(getPolylineDistance(cx, cz, CALLE_DAMAS_POLYLINE) >= damasClear - 1e-6, `${id} must not invade Calle Damas road/sidewalks`);
      assert.ok(getPolylineDistance(cx, cz, AV11_SOUTH_POLYLINE) >= 0.245, `${id} must not invade Av. 11 asphalt`);
      const r207Inner = getRuta207SectorCenterX(cz) - RUTA_207_HALF_WIDTH - 0.22;
      assert.ok(cx <= r207Inner, `${id} must leave the Vía 207 west sidewalk free`);
    }
  }
  assert.ok(Math.max(...corners(byId("impact_global_hall")).map((c) => c[1])) >= 18.0, "Impact Global must extend south toward Av. 11");
  assert.ok(Math.max(...corners(byId("peri_south_extension")).map((c) => c[1])) >= 18.05, "Peri must extend south toward Av. 11");

  // "L" plaza: exactly 2 solid OBBs
  const longArm = byId("east_mini_plaza_long");
  const shortArm = byId("east_mini_plaza_short");
  assert.ok(longArm && shortArm, "East plaza must have long and short arms");
  assert.equal(SOUTH_EAST_COMMERCIAL_SOLID_COLLIDERS.filter((b) => b.id.startsWith("east_mini_plaza")).length, 2);
  assert.ok(longArm.halfD * 2 >= 1.95, "Long arm ~2.00u");
  assert.ok(longArm.halfW * 2 >= 0.95, "Long arm widened into cyan zone (~1.00u)");
  assert.ok(Math.abs(shortArm.halfW * 2 - 1.78) < 0.02, "Short arm widened to ~1.78u");
  for (const arm of [longArm, shortArm]) {
    assert.equal(arm.levels, 1);
    assert.equal(isInSouthCommercialSolidWall(arm.x, arm.z), true, `${arm.id} must register as solid`);
    assert.equal(nav.isWalkable(arm.x, arm.z), false, `${arm.id} must not be walkable`);
    for (const [cx, cz] of corners(arm)) {
      const d = (cx + 0.96 * cz - 18.408) / Math.hypot(1, 0.96); // signed distance east of Vía 207 axis
      assert.ok(d >= 0.375 + 0.22, `${arm.id} corner must stay off Vía 207 asphalt/sidewalk`);
      assert.ok(getPolylineDistance(cx, cz, SE_PLAZA_LOOP_POLYLINE) >= 0.245 + 0.22, `${arm.id} corner must stay clear of SE curve asphalt/sidewalk`);
    }
  }
  // Phase 3.7: east sidewalk south of bridge is free of Diag. 66 maleza bulge, SW corner of L-plaza is cleared, and SE curve aligns with Av. 11
  assert.equal(isInDiag66MedianIsland(getRuta207SectorCenterX(15.5) + RUTA_207_HALF_WIDTH + 0.12, 15.5), false, "East Vía 207 south of bridge must allow continuous 3D sidewalk without bulge");
  assert.equal(isInEastSouthCommercialFrontage(2.15, 18.10), true, "SW corner of L-plaza lot must be cleared of stray red-roof shed/props");
  assert.deepEqual(SE_PLAZA_LOOP_POLYLINE[0], AV11_SOUTH_POLYLINE[0], "SE curve must start cleanly aligned with Av. 11 on Vía 207");
  assert.equal(sector.group.getObjectByName("ruta207SouthArterialOverlay"), undefined, "Duplicate south arterial overlay must be removed in favor of unified ruta207Corridor.js");
  assert.equal(sector.group.getObjectByName("periSwCornerApron"), undefined, "Overlapping flat Peri sidewalk patch must be removed");
  assert.equal(sector.group.getObjectByName("impactGlobalSouthApron"), undefined, "Overlapping flat Impact Global sidewalk patch must be removed");
  // Interior front lot: clean and 100% walkable, not solid
  for (const [kx, kz] of [[0, 0], [-0.6, -0.6], [0.6, 0.6], [-0.6, 0.6], [0.6, -0.6]]) {
    const c = Math.cos(EAST_MINI_PLAZA_LOT.rotY);
    const sn = Math.sin(EAST_MINI_PLAZA_LOT.rotY);
    const lx = kx * EAST_MINI_PLAZA_LOT.halfW;
    const lz = kz * EAST_MINI_PLAZA_LOT.halfD;
    const px = EAST_MINI_PLAZA_LOT.x + lx * c + lz * sn;
    const pz = EAST_MINI_PLAZA_LOT.z - lx * sn + lz * c;
    assert.equal(isInSouthCommercialSolidWall(px, pz), false, `Plaza lot point (${px.toFixed(2)}, ${pz.toFixed(2)}) must not be solid`);
    assert.equal(nav.isWalkable(px, pz), true, `Plaza lot point (${px.toFixed(2)}, ${pz.toFixed(2)}) must be walkable`);
  }
  assert.equal(isPointInObb2D(EAST_MINI_PLAZA_LOT.x, EAST_MINI_PLAZA_LOT.z, longArm), false);
  assert.equal(isPointInObb2D(EAST_MINI_PLAZA_LOT.x, EAST_MINI_PLAZA_LOT.z, shortArm), false);
  assert.ok(sector.group.getObjectByName("eastMiniCommercialPlaza"));
  assert.ok(sector.group.getObjectByName("eastPlazaOpticaSign") && sector.group.getObjectByName("eastPlazaFotocopiasSign") && sector.group.getObjectByName("eastPlazaSalonSign"));
  sector.group.traverse((o) => {
    assert.ok(!/aeropost/i.test(o.name || ""), "No Aeropost objects allowed");
  });

  // Door triggers still reachable (Farmacia/Peri access included)
  for (const trig of COMMERCIAL_DOOR_TRIGGERS) {
    assert.equal(isInSouthCommercialSolidWall(trig.x, trig.z, 0.04), false, `Trigger ${trig.id} outside solids`);
    assert.equal(nav.isWalkable(trig.x, trig.z), true, `Trigger ${trig.id} walkable`);
  }
  assert.ok(COMMERCIAL_DOOR_TRIGGERS.some((t) => t.id === "peri"), "Peri/Farmacia access trigger must remain");
});

test("South Phase 4: Salón Comunal Los Dorados is solid and clear of streets, Parque Los Dorados is walkable, and all new houses stay clear of streets/waterways", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });
  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.12, 0, 0.1, 1.12, 0, 0, 1.12, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const scene = new THREE.Scene();
  const sector = createTiribiRiverSector({ scene, avgRoadY: 1.122, sidewalkY: 1.148, nav });
  const district = sector.group.getObjectByName("losDoradosDistrict");
  assert.ok(district, "losDoradosDistrict module must be mounted");
  assert.ok(district.getObjectByName("salonComunalLosDorados"), "Salón Comunal Los Dorados must exist");
  assert.ok(district.getObjectByName("parqueLosDorados"), "Parque Los Dorados must exist");
  assert.ok(district.getObjectByName("parqueLosDoradosCorridorFlora"), "Parque Los Dorados must use native biological-corridor flora");
  assert.ok(district.getObjectByName("parqueBamboo"), "Parque Bamboo must exist");
  assert.ok(district.getObjectByName("parqueBambooGroves"), "Parque Bamboo must include dense bamboo groves");
  assert.equal(district.getObjectByName("losDoradosHouses").children.length, 29, "Expected 29 houses across the 5 Los Dorados zones to the western rim");
  assert.equal(district.getObjectByName("southeastInfillHouses").children.length, 13, "Expected 13 houses across the 2 Southeast zones");
  assert.equal(district.getObjectByName("diag66EastHouses").children.length, 17, "Expected 17 houses in the Diag. 66 / Av. 68A green block");
  assert.equal(isInCalle47Via207Block(-4.85, 14.05), true, "Concrete mini-plaza south of Parque Los Dorados must be blocked");
  assert.equal(isInCalle47Via207Block(-4.25, 16.50), true, "Concrete mini-plaza over tributary creek must be blocked");
  assert.equal(isInParqueBamboo(PARQUE_BAMBOO_CENTER.x, PARQUE_BAMBOO_CENTER.z), true, "Parque Bamboo center recognized as park");
  assert.equal(nav.isWalkable(PARQUE_BAMBOO_CENTER.x, PARQUE_BAMBOO_CENTER.z), true, "Parque Bamboo must be walkable");
  assert.equal(nav.isWalkable(PARQUE_BAMBOO_ACCESS_POINT.x, PARQUE_BAMBOO_ACCESS_POINT.z), true, "Parque Bamboo corridor access must be walkable");

  const corners = (b) => {
    const c = Math.cos(b.rotY || 0);
    const sn = Math.sin(b.rotY || 0);
    return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([kx, kz]) => {
      const lx = kx * b.halfW;
      const lz = kz * b.halfD;
      return [b.x + lx * c + lz * sn, b.z - lx * sn + lz * c];
    });
  };
  const swClear = 0.245 + 0.22;

  // (a) Salón Comunal Los Dorados has solid collider, enlarged footprint, entrance sign ONLY (no roof sign), and clears flanking gaps
  const salon = LOS_DORADOS_SOLID_COLLIDERS.find((b) => b.id === "salon_comunal_los_dorados");
  assert.ok(salon && salon.halfW >= 0.78, "Salón Comunal collider must be enlarged");
  assert.ok(district.getObjectByName("salonComunalSign"), "Entrance blue-and-white sign must exist");
  assert.equal(district.getObjectByName("salonComunalAerialSign"), undefined, "Roof-mounted sign must be removed");
  assert.equal(isInLosDoradosSalonPlazaZone(-7.95, 13.00), true, "West flanking gap cleared of stray houses");
  assert.equal(isInLosDoradosSalonPlazaZone(-6.10, 13.25), true, "East entrance gap cleared of stray house blocking sign");
  assert.equal(isInLosDoradosSolidWall(SALON_COMUNAL_LOS_DORADOS_CENTER.x, SALON_COMUNAL_LOS_DORADOS_CENTER.z), true);
  assert.equal(nav.isWalkable(SALON_COMUNAL_LOS_DORADOS_CENTER.x, SALON_COMUNAL_LOS_DORADOS_CENTER.z), false);

  // (b) Parque Los Dorados and all 3 corridor access points are 100% walkable
  assert.equal(isInLosDoradosPark(PARQUE_LOS_DORADOS_CENTER.x, PARQUE_LOS_DORADOS_CENTER.z), true);
  assert.equal(nav.isWalkable(PARQUE_LOS_DORADOS_CENTER.x, PARQUE_LOS_DORADOS_CENTER.z), true, "Parque Los Dorados center must be walkable");
  for (const [px, pz] of [[-5.6, 13.2], [-5.2, 13.5], [-4.85, 13.05]]) {
    assert.equal(nav.isWalkable(px, pz), true, `Parque Los Dorados point (${px}, ${pz}) must be walkable`);
  }
  for (const pt of TIRIBI_CORRIDOR_ACCESS_POINTS) {
    assert.equal(nav.isWalkable(pt.x, pt.z), true, `Biological corridor access ${pt.id} must stay walkable`);
  }

  // (c) Salón Comunal and every new house stay clear of streets, sidewalks, tributary creek, and Río Tiribí
  for (const b of LOS_DORADOS_SOLID_COLLIDERS) {
    assert.equal(nav.isWalkable(b.x, b.z), false, `${b.id} must register as solid obstacle`);
    for (const [cx, cz] of corners(b)) {
      assert.ok(getPolylineDistance(cx, cz, LOS_DORADOS_NORTH_POLYLINE) >= swClear - 1e-6, `${b.id} clear of Los Dorados North`);
      assert.ok(getPolylineDistance(cx, cz, LOS_DORADOS_MID_POLYLINE) >= swClear - 1e-6, `${b.id} clear of Los Dorados Mid`);
      assert.ok(getPolylineDistance(cx, cz, AV11_SOUTH_POLYLINE) >= swClear - 1e-6, `${b.id} clear of Av. 11`);
      assert.ok(getPolylineDistance(cx, cz, SE_PLAZA_LOOP_POLYLINE) >= swClear - 1e-6, `${b.id} clear of SE curve`);
      assert.ok(getPolylineDistance(cx, cz, CALLE_DAMAS_POLYLINE) >= swClear - 1e-6, `${b.id} clear of Calle Damas`);
      assert.ok(Math.abs(cx - getDiag66CenterX(cz)) >= swClear - 1e-6, `${b.id} clear of Diag. 66`);
      assert.ok(Math.abs(cx - getRuta207SectorCenterX(cz)) >= RUTA_207_HALF_WIDTH + 0.22 - 1e-6, `${b.id} clear of Vía 207`);
      assert.ok(Math.abs(cz - getRioTiribiCenterZ(cx)) >= RIO_TIRIBI_HALF_WIDTH + 0.14 - 1e-6, `${b.id} clear of Río Tiribí`);
      assert.ok(getTiribiTributaryDistance(cx, cz) >= TIRIBI_TRIBUTARY_HALF_WIDTH + 0.16 - 1e-6, `${b.id} clear of tributary creek`);
      assert.equal(isInTiribiWaterwayBlocked(cx, cz), false, `${b.id} not in blocked waterway`);
      assert.equal(isInSouthCommercialSolidWall(cx, cz, 0.02), false, `${b.id} must not overlap Phase 3 buildings`);
    }
  }
});

test("Diag. 66 / Vía 207 median talud blocks traversal while adjacent Diagonal 66 stays walkable", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });
  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.12, 0, 0.1, 1.12, 0, 0, 1.12, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const wz = 7.0;
  const westEdge = getRuta207SectorCenterX(wz) + RUTA_207_HALF_WIDTH + 0.015;
  const diagCenterX = getDiag66CenterX(wz);
  const diagWestEdge = diagCenterX - 0.245 - 0.04;
  const taludMidX = (westEdge + diagWestEdge) * 0.5;

  assert.equal(isInDiag66MedianIsland(taludMidX, wz), true, "Sample point must lie inside the Diag. 66 / Vía 207 talud");
  assert.equal(nav.isWalkable(taludMidX, wz), false, "Median talud must not be walkable");
  assert.equal(nav.isWalkable(diagCenterX, wz), true, "Adjacent Diagonal 66 roadway must stay walkable");
});

test("South sector LA PERI shelters (Saucitos & Peri) sync with LA_PERI_BUS_STOPS, stay off asphalt, and use centered Diorama signs", () => {
  const scene = new THREE.Scene();
  const sector = createTiribiRiverSector({ scene, avgRoadY: 1.122, sidewalkY: 1.148 });
  const root = sector.group;

  const saucStopDef = LA_PERI_BUS_STOPS.find((s) => s.id === "saucitos_av68");
  const periStopDef = LA_PERI_BUS_STOPS.find((s) => s.id === "peri_r207");
  assert.ok(saucStopDef && periStopDef);

  const saucShelter = root.getObjectByName("saucitosBusStop");
  const periShelter = root.getObjectByName("laPeriBusStop");
  assert.ok(saucShelter, "saucitosBusStop shelter must exist");
  assert.ok(periShelter, "laPeriBusStop shelter must exist");

  // Exact synchronization with LA_PERI_BUS_STOPS centers
  assert.ok(
    Math.hypot(saucShelter.position.x - saucStopDef.x, saucShelter.position.z - saucStopDef.z) < 0.02,
    `saucitosBusStop must match saucitos_av68 (${saucStopDef.x}, ${saucStopDef.z}), got (${saucShelter.position.x.toFixed(3)}, ${saucShelter.position.z.toFixed(3)})`
  );
  assert.ok(
    Math.hypot(periShelter.position.x - periStopDef.x, periShelter.position.z - periStopDef.z) < 0.02,
    `laPeriBusStop must match peri_r207 (${periStopDef.x}, ${periStopDef.z}), got (${periShelter.position.x.toFixed(3)}, ${periShelter.position.z.toFixed(3)})`
  );

  // Off-asphalt setback verification
  assert.ok(
    saucShelter.position.z - getAv68CenterZ(saucShelter.position.x) >= 0.48,
    "saucitosBusStop must sit cleanly on Av. 68 south sidewalk outside asphalt"
  );
  const periPerp = Math.abs(periShelter.position.x - getRuta207SectorCenterX(periShelter.position.z)) / Math.hypot(1, 0.96);
  assert.ok(
    periPerp >= RUTA_207_HALF_WIDTH + 0.24,
    `laPeriBusStop must sit cleanly off Ruta 207 asphalt (perp=${periPerp.toFixed(3)})`
  );

  // Centered Diorama signs exist on both shelters + Clavelones ALTO sign has base/collar/dark back
  assert.ok(root.getObjectByName("saucitosBusStopSign"), "Saucitos shelter must include centered PARADA LA PERI sign");
  assert.ok(root.getObjectByName("laPeriBusStopSign"), "Peri shelter must include centered PARADA LA PERI sign");
  const clavAlto = root.getObjectByName("clavelonesAltoSign");
  assert.ok(clavAlto && clavAlto.children.length >= 5, "Clavelones ALTO sign must include base, post, collar, face, and dark back");

  // Planter guard exported and active across neighborhood
  assert.equal(typeof isPlanterSpotSafe, "function");
});

test("Diagonal 66 real 3D hillside offset is 0 on Vía 207 / Tiribí bridge, smooth on Diag 66 (z~8..11), and synced with getWalkableGroundY", () => {
  // Strictly 0 on Vía 207, north of Av. 66, and on the Diagonal 66 Tiribí bridge
  for (const wz of [5.0, 7.5, 9.5, 11.5]) {
    const r207X = getRuta207SectorCenterX(wz);
    assert.equal(getDiag66ElevationOffset(r207X, wz), 0, `Vía 207 must stay flat at z=${wz}`);
  }
  assert.equal(getDiag66ElevationOffset(getDiag66CenterX(4.8), 4.8), 0, "North of Av. 66 must stay flat");
  assert.equal(
    getDiag66ElevationOffset(DIAG_66_BRIDGE_CENTER_X, DIAG_66_BRIDGE_CENTER_Z),
    0,
    "Diagonal 66 bridge over Río Tiribí must stay flat"
  );

  // Smooth positive climb up Diagonal 66 into z ~ 8..11 plateau (~0.32..0.38u)
  const midClimb = getDiag66ElevationOffset(getDiag66CenterX(6.7), 6.7);
  const z8 = getDiag66ElevationOffset(getDiag66CenterX(8.0), 8.0);
  const z95 = getDiag66ElevationOffset(getDiag66CenterX(9.5), 9.5);
  const z11 = getDiag66ElevationOffset(getDiag66CenterX(11.0), 11.0);
  assert.ok(midClimb > 0 && midClimb < z8, `Expected smooth climb (mid=${midClimb}, z8=${z8})`);
  assert.ok(z8 >= 0.32 && z8 <= 0.38, `Expected moderate hill at z=8, got ${z8}`);
  assert.ok(z95 >= 0.32 && z95 <= 0.38, `Expected moderate hill at z=9.5, got ${z95}`);
  assert.ok(z11 >= 0.32 && z11 <= 0.38, `Expected moderate hill at z=11, got ${z11}`);

  // getWalkableGroundY reflects the exact Diag 66 elevation offset
  const nav = createNavigationSystem();
  const wz = 9.5;
  const r207X = getRuta207SectorCenterX(wz);
  const diagX = getDiag66CenterX(wz);
  const yVia207 = nav.getWalkableGroundY(r207X, wz);
  const yDiag66 = nav.getWalkableGroundY(diagX, wz);
  assert.ok(
    Math.abs((yDiag66 - yVia207) - z95) < 1e-4,
    `getWalkableGroundY delta (${(yDiag66 - yVia207).toFixed(4)}) must match getDiag66ElevationOffset (${z95.toFixed(4)})`
  );
});

test("Vía 207 stays strictly flat (getDiag66ElevationOffset === 0) and getWalkableGroundY is continuous along Vía 207 and inside main parks", () => {
  // 1) getDiag66ElevationOffset must be 0 across the entire length of Vía 207 (center & both lane edges) + bridge
  for (let wz = -9.5; wz <= 19.0; wz += 0.75) {
    const cx = getRuta207SectorCenterX(wz);
    for (const dx of [-RUTA_207_HALF_WIDTH, 0, RUTA_207_HALF_WIDTH]) {
      assert.equal(
        getDiag66ElevationOffset(cx + dx, wz),
        0,
        `getDiag66ElevationOffset must be 0 on Vía 207 at x=${(cx + dx).toFixed(2)}, z=${wz.toFixed(2)}`
      );
    }
  }
  assert.equal(
    getDiag66ElevationOffset(RUTA_207_BRIDGE_CENTER_X, RUTA_207_BRIDGE_CENTER_Z),
    0,
    "Vía 207 bridge over Río Tiribí must have 0 elevation offset"
  );

  // 2) getWalkableGroundY must stay continuous on Vía 207 (including the Tiribí bridge) and flush at sidewalkY inside main parks
  const roadY = 1.123;
  const sidewalkY = 1.137;
  const nav = createNavigationSystem();
  nav.setExactSurfaceSampler(
    (wx, wz) => {
      const distR207 = Math.abs(wx - getRuta207SectorCenterX(wz)) - RUTA_207_HALF_WIDTH;
      return distR207 < 0 ? distR207 : 0.25;
    },
    roadY,
    sidewalkY
  );

  let prevY = null;
  for (let wz = -9.0; wz <= 19.0; wz += 0.5) {
    const cx = getRuta207SectorCenterX(wz);
    const gy = nav.getWalkableGroundY(cx, wz);
    assert.ok(Math.abs(gy - roadY) < 1e-6, `Vía 207 ground Y at z=${wz} must equal roadY (${roadY}), got ${gy}`);
    if (prevY !== null) {
      assert.ok(Math.abs(gy - prevY) < 1e-5, `Vía 207 must have zero vertical step between samples at z=${wz}`);
    }
    prevY = gy;
  }

  // Main parks must return exact sidewalkY continuously (no sunken/raised green plates)
  const parkProbes = [
    ["Parque El Bosque", -3.0, -2.5],
    ["Parque Los Saucitos", SAUCITOS_PARK_CENTER.x, SAUCITOS_PARK_CENTER.z],
    ["Parque Los Dorados", PARQUE_LOS_DORADOS_CENTER.x, PARQUE_LOS_DORADOS_CENTER.z],
    ["Parque Bamboo", PARQUE_BAMBOO_CENTER.x, PARQUE_BAMBOO_CENTER.z],
  ];
  for (const [label, px, pz] of parkProbes) {
    const gy = nav.getWalkableGroundY(px, pz);
    assert.ok(
      Math.abs(gy - sidewalkY) < 1e-6,
      `${label} ground Y (${gy}) must stay flush with sidewalkY (${sidewalkY})`
    );
  }
});

test("treeColliders registers positive finite trunk radii and resolvePlayerTreeCollision pushes player/bike smoothly out of trunks", () => {
  resetTreeColliders();
  const scene = new THREE.Scene();
  createTiribiRiverSector({ scene, avgRoadY: 1.122, sidewalkY: 1.136 });

  const colliders = getTreeColliders();
  assert.ok(colliders.length > 0, "getTreeColliders() must be populated after building sector trees");
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z), "Tree collider coordinates must be finite");
    assert.ok(Number.isFinite(c.radius) && c.radius > 0 && c.radius <= 0.095, `Tree trunk radius must be positive finite & tight (got ${c.radius})`);
  }

  // Explicit trunk registration + circular push-out verification (foot & Scout Bike)
  const testTrunks = [{ x: 2.0, z: -3.0, radius: computeTreeTrunkRadius("guanacaste", 1.1) }];
  assert.ok(testTrunks[0].radius >= 0.03 && testTrunks[0].radius <= 0.085);

  const playerRadius = 0.036;
  const pushedWalk = resolvePlayerTreeCollision(2.02, -3.0, playerRadius, testTrunks);
  assert.equal(pushedWalk.collided, true, "Player overlapping tree trunk must trigger collision");
  const distAfterWalk = Math.hypot(pushedWalk.x - 2.0, pushedWalk.z - -3.0);
  assert.ok(
    distAfterWalk >= playerRadius + testTrunks[0].radius,
    `Push-out distance (${distAfterWalk.toFixed(4)}) must clear playerRadius + trunkRadius`
  );

  // Outside trunk (under canopy) must stay completely free
  const underCanopy = resolvePlayerTreeCollision(2.22, -3.0, playerRadius, testTrunks);
  assert.equal(underCanopy.collided, false, "Space under tree canopy outside trunk must remain passable");

  // Scout Bike larger radius also pushes cleanly out of trunk
  const bikeRadius = 0.052;
  const pushedBike = resolvePlayerTreeCollision(2.0, -2.97, bikeRadius, testTrunks);
  assert.equal(pushedBike.collided, true, "Scout Bike overlapping trunk must trigger collision");
  assert.ok(
    Math.hypot(pushedBike.x - 2.0, pushedBike.z - -3.0) >= bikeRadius + testTrunks[0].radius,
    "Scout Bike must be pushed cleanly outside trunk radius"
  );

  // registerTreeCollider ignores invalid radii and keeps access trails open
  const beforeCount = getTreeColliders().length;
  assert.equal(registerTreeCollider(0, 0, -0.05), false);
  assert.equal(registerTreeCollider(NaN, 0, 0.05), false);
  assert.equal(registerTreeCollider(PARQUE_BAMBOO_ACCESS_POINT.x, PARQUE_BAMBOO_ACCESS_POINT.z, 0.05), false);
  assert.equal(getTreeColliders().length, beforeCount);

  resetTreeColliders();
});

test("resolvePlayerTreeCollision pushes player out of trunk from every angle and preserves colliders across multiple sectors", () => {
  resetTreeColliders();
  const trunk = { x: -3.5, z: -2.2, radius: computeTreeTrunkRadius("guanacaste", 1.65) };
  const radii = [0.044, 0.060]; // foot & Bici Scout

  // 1) All 16 radial approach angles + exact center must push player completely outside trunk
  for (const playerR of radii) {
    const minDist = playerR + trunk.radius;
    for (let k = 0; k < 16; k++) {
      const ang = (k / 16) * Math.PI * 2;
      const insideDist = minDist * 0.45;
      const res = resolvePlayerTreeCollision(
        trunk.x + Math.cos(ang) * insideDist,
        trunk.z + Math.sin(ang) * insideDist,
        playerR,
        [trunk]
      );
      assert.equal(res.collided, true, `Angle ${k} must register trunk collision`);
      const outDist = Math.hypot(res.x - trunk.x, res.z - trunk.z);
      assert.ok(
        outDist >= minDist - 1e-6,
        `Angle ${k} push-out (${outDist.toFixed(4)}) must be >= ${minDist.toFixed(4)}`
      );
    }

    // Dead-center overlap + blocked direct push-out still pushes player outside trunk
    const blockedRes = resolvePlayerTreeCollision(
      trunk.x,
      trunk.z,
      playerR,
      [trunk],
      {
        prevX: trunk.x - minDist - 0.05,
        prevZ: trunk.z,
        isWalkable: (x, z) => x < trunk.x + 0.01 || z > trunk.z + 0.01,
      }
    );
    assert.equal(blockedRes.collided, true);
    assert.ok(
      Math.hypot(blockedRes.x - trunk.x, blockedRes.z - trunk.z) >= minDist - 1e-6,
      "Restricted walkable fallback must never leave player embedded inside trunk"
    );
  }

  // 2) Multi-sector registration: Tiribí sector + Parque El Bosque world GLB swap + parent-group hero tree
  const scene = new THREE.Scene();
  createTiribiRiverSector({ scene, avgRoadY: 1.122, sidewalkY: 1.136 });
  const afterTiribiCount = getTreeColliders().length;
  assert.ok(afterTiribiCount > 0, "Tiribí sector must register tree colliders");

  registerFloraGlbSwap({
    scene,
    entries: [
      { prefab: "guanacaste", x: -5.15, y: 1.14, z: -4.85, sx: 1.4, sy: 1.3, sz: 1.4 },
      { prefab: "roble_sabana", x: -3.85, y: 1.14, z: 0.35, sx: 1.1, sy: 1.1, sz: 1.1 },
      { prefab: "sotobosque", x: -3.20, y: 1.14, z: 0.20, scale: 0.12 }, // shrub: must NOT add trunk collider
    ],
  });
  const afterElBosqueCount = getTreeColliders().length;
  assert.equal(
    afterElBosqueCount,
    afterTiribiCount + 2,
    "World-space GLB swap must add tree colliders without losing prior sector colliders or blocking shrubs"
  );

  const heroGroup = new THREE.Group();
  heroGroup.position.set(-1.42, 1.14, 0.48);
  scene.add(heroGroup);
  registerFloraGlbSwap({
    parent: heroGroup,
    entries: [{ prefab: "higueron", x: 0, y: 0, z: 0, scale: 1.25 }],
  });
  const afterHeroCount = getTreeColliders().length;
  assert.equal(
    afterHeroCount,
    afterElBosqueCount + 1,
    "Parent-group GLB swap must register collider at world (x, z) and preserve all earlier colliders"
  );

  // Verify the newly registered Parque El Bosque hero tree actually blocks the player
  const hitHero = resolvePlayerTreeCollision(-1.40, 0.48, 0.044, getTreeColliders());
  assert.equal(hitHero.collided, true, "Player overlapping Parque El Bosque hero tree must collide");

  resetTreeColliders();
});
