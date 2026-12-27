import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import {
  ROUTING_SURFACE,
  computeWallDistanceGrid,
  createNavigationSystem,
  getRoutingCellCost,
} from "../src/world/navigation.js";
import {
  computeCornerSpeedScale,
  computePurePursuitTarget,
  getRoutingSteeringParams,
  hasSafeLineOfSight,
  smoothSmartPath,
} from "../src/controls/pathSteering.js";
import {
  getBoulevardCenterX,
  isInBoulevardMedian,
} from "../src/world/geometry.js";
import {
  buildConnectedRoadGraph,
  findDirectedBikePath,
} from "../src/world/trafficPlan.js";

test("computeWallDistanceGrid measures exact Manhattan clearance from blocked cells", () => {
  const res = 7;
  const blocked = new Uint8Array(res * res);
  // Single obstacle in the center (3, 3)
  blocked[3 * res + 3] = 1;

  const dist = computeWallDistanceGrid(blocked, res);
  assert.equal(dist[3 * res + 3], 0);
  assert.equal(dist[3 * res + 4], 1);
  assert.equal(dist[3 * res + 2], 1);
  assert.equal(dist[2 * res + 3], 1);
  assert.equal(dist[4 * res + 3], 1);
  assert.equal(dist[2 * res + 2], 2);
  assert.equal(dist[0 * res + 0], 6);
});

test("getRoutingCellCost enforces mode hierarchy (bike->road, walk/sprint->sidewalk) and wall buffer", () => {
  const bikeRoad = getRoutingCellCost(ROUTING_SURFACE.ROAD, 3, "bike");
  const bikePark = getRoutingCellCost(ROUTING_SURFACE.PARK, 3, "bike");
  const bikeSidewalk = getRoutingCellCost(ROUTING_SURFACE.SIDEWALK, 3, "bike");
  const bikeLot = getRoutingCellCost(ROUTING_SURFACE.LOT, 3, "bike");
  const bikeWallHug = getRoutingCellCost(ROUTING_SURFACE.ROAD, 1, "bike");

  assert.equal(bikeRoad, 1.0);
  assert.equal(bikePark, 3.2);
  assert.equal(bikeSidewalk, 4.2);
  assert.ok(bikeLot >= 7.5, `Bike off-road lot cost must be >= 7.5, got ${bikeLot}`);
  assert.ok(bikeRoad < bikePark && bikePark < bikeSidewalk && bikeSidewalk < bikeLot);
  assert.ok(bikeWallHug > bikeRoad + 2.0, "Bike should strongly penalize hugging walls");

  const walkSidewalk = getRoutingCellCost(ROUTING_SURFACE.SIDEWALK, 3, "walk");
  const walkPark = getRoutingCellCost(ROUTING_SURFACE.PARK, 3, "walk");
  const walkRoad = getRoutingCellCost(ROUTING_SURFACE.ROAD, 3, "walk");
  const walkLot = getRoutingCellCost(ROUTING_SURFACE.LOT, 3, "walk");
  const walkWallHug = getRoutingCellCost(ROUTING_SURFACE.SIDEWALK, 1, "walk");

  assert.equal(walkSidewalk, 1.0);
  assert.equal(walkPark, 1.1);
  assert.ok(walkRoad >= 8.0, `Walk road cost must strongly penalize asphalt (>= 8.0), got ${walkRoad}`);
  assert.ok(walkLot >= 12.0, `Walk lot cost must be >= 12.0, got ${walkLot}`);
  assert.ok(walkSidewalk < walkPark && walkPark < walkRoad && walkRoad < walkLot);
  assert.ok(walkWallHug > walkSidewalk + 1.5, "Walk should penalize hugging walls");

  const sprintSidewalk = getRoutingCellCost(ROUTING_SURFACE.SIDEWALK, 3, "sprint");
  const sprintPark = getRoutingCellCost(ROUTING_SURFACE.PARK, 3, "sprint");
  const sprintRoad = getRoutingCellCost(ROUTING_SURFACE.ROAD, 3, "sprint");
  const sprintLot = getRoutingCellCost(ROUTING_SURFACE.LOT, 3, "sprint");
  assert.equal(sprintSidewalk, 1.0);
  assert.equal(sprintPark, 1.1);
  assert.ok(sprintRoad >= 7.5, `Sprint road cost must strongly penalize asphalt (>= 7.5), got ${sprintRoad}`);
  assert.ok(sprintLot >= 11.0, `Sprint lot cost must be >= 11.0, got ${sprintLot}`);
  assert.ok(sprintSidewalk < sprintPark && sprintPark < sprintRoad && sprintRoad < sprintLot);
});

test("Street-aware A* routes around houses via street (bike) and sidewalk (walk) instead of yards", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });

  // Build an empty synthetic terrain mesh so navGridReady becomes true
  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.08, 0, 0.1, 1.08, 0, 0, 1.08, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const navData = nav.getNavData();
  navData.obstacleGrid.fill(0);
  navData.roadGrid.fill(0);
  navData.parkGrid.fill(0);

  // Stamp a house block in the middle: x in [-2.5, 2.5], z in [-2.5, 2.5]
  nav.stampBuildingObstacle(0, 0, 2.5, 2.5);

  // Exact curb SDF: horizontal street running along z = 5.0 (width 2.0 -> z in [4.0, 6.0])
  // Road interior: sd < 0; sidewalk strip: sd in [0, 0.30] -> z in [3.7, 4.0] and [6.0, 6.3]
  nav.setExactSurfaceSampler((wx, wz) => Math.abs(wz - 5.0) - 1.0, 1.122, 1.148);
  nav.invalidateRoutingCache();

  // Start west of the block near the street/sidewalk, goal east of the block
  const bikePath = nav.findWalkablePath(-8, 4.5, 8, 4.5, { mode: "bike" });
  const walkPath = nav.findWalkablePath(-8, 3.85, 8, 3.85, { mode: "walk" });

  assert.ok(bikePath.length >= 1);
  assert.ok(walkPath.length >= 1);

  // Neither path may enter the house obstacle
  for (const pt of [...bikePath, ...walkPath]) {
    const insideHouse = Math.abs(pt.x) < 2.3 && Math.abs(pt.z) < 2.3;
    assert.equal(insideHouse, false, `Path point (${pt.x.toFixed(2)}, ${pt.z.toFixed(2)}) entered house`);
  }

  // Bike path stays in the road corridor (z in [3.8, 6.2])
  for (const pt of bikePath) {
    assert.ok(pt.z >= 3.6 && pt.z <= 6.4, `Bike deviated off road corridor: z=${pt.z.toFixed(2)}`);
  }

  // Walk path stays in the sidewalk/street corridor (never cuts through the interior lot z < 3.0)
  for (const pt of walkPath) {
    assert.ok(pt.z >= 3.3 && pt.z <= 6.4, `Walk cut through interior lot: z=${pt.z.toFixed(2)}`);
  }
});

test("smoothSmartPath preserves street/sidewalk route and never cuts across thin walls or yards", () => {
  // L-shaped street corridor:
  // Vertical street at x = 0 (z from 0 to 4), horizontal street at z = 4 (x from 0 to 4).
  // Diagonal shortcut from (0,0) to (4,4) passes through a high-cost residential yard (cost 5.0)
  // and a thin fence at x + z ≈ 4 around (2, 2).
  const isWalkable = (x, z, clearance = 0) => {
    const nearFence = Math.hypot(x - 2.0, z - 2.0) < 0.08 + clearance;
    return !nearFence;
  };
  const getCost = (x, z) => {
    const onStreet = Math.abs(x) <= 0.4 || Math.abs(z - 4.0) <= 0.4;
    return onStreet ? 1.0 : 5.0;
  };

  // Straight segment along street SHOULD collapse intermediate colinear points
  const straightRaw = [
    new THREE.Vector3(0, 1.12, 1),
    new THREE.Vector3(0, 1.12, 2),
    new THREE.Vector3(0, 1.12, 3),
    new THREE.Vector3(0, 1.12, 4),
  ];
  const smoothedStraight = smoothSmartPath(new THREE.Vector3(0, 1.12, 0), straightRaw, {
    isWalkable,
    getCost,
    mode: "bike",
  });
  assert.equal(smoothedStraight.length, 1);
  assert.equal(smoothedStraight[0].z, 4);

  // L-shaped street route MUST keep the corner at (0, 4) and NOT cut diagonally across the yard
  const lRaw = [
    new THREE.Vector3(0, 1.12, 2),
    new THREE.Vector3(0, 1.12, 4),
    new THREE.Vector3(2, 1.12, 4),
    new THREE.Vector3(4, 1.12, 4),
  ];
  const smoothedL = smoothSmartPath(new THREE.Vector3(0, 1.12, 0), lRaw, {
    isWalkable,
    getCost,
    mode: "bike",
  });
  assert.equal(smoothedL.length, 2, "Corner waypoint must be preserved to stay on the street");
  assert.equal(smoothedL[0].x, 0);
  assert.equal(smoothedL[0].z, 4);
  assert.equal(smoothedL[1].x, 4);
  assert.equal(smoothedL[1].z, 4);

  // Fine LOS check catches thin obstacle that old 0.18u step could miss
  assert.equal(
    hasSafeLineOfSight(1.5, 1.5, 2.5, 2.5, { isWalkable, mode: "walk" }),
    false
  );
});

test("computeCornerSpeedScale slows smoothly before 90-degree turns (strongest on bike)", () => {
  const player = new THREE.Vector3(0, 0, 0.25);
  const corner = new THREE.Vector3(0, 0, 0);
  const straightNext = new THREE.Vector3(0, 0, -2);
  const rightTurnNext = new THREE.Vector3(2, 0, 0);

  // Straight ahead -> full speed
  assert.equal(computeCornerSpeedScale(player, corner, straightNext, "bike"), 1.0);

  // Approaching 90-degree turn -> slows down, strongest on bike
  const bikeScale = computeCornerSpeedScale(player, corner, rightTurnNext, "bike");
  const sprintScale = computeCornerSpeedScale(player, corner, rightTurnNext, "sprint");
  const walkScale = computeCornerSpeedScale(player, corner, rightTurnNext, "walk");

  assert.ok(bikeScale < 0.85 && bikeScale >= getRoutingSteeringParams("bike").minCornerSpeedScale);
  assert.ok(bikeScale < sprintScale && sprintScale < walkScale);
});

test("Strict surface routing: bike prefers longer asphalt road over shorter sidewalk shortcut; walk/sprint prefer longer sidewalk over shorter asphalt shortcut", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });

  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.08, 0, 0.1, 1.08, 0, 0, 1.08, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const navData = nav.getNavData();
  navData.obstacleGrid.fill(0);
  navData.roadGrid.fill(0);
  navData.parkGrid.fill(0);

  // Scenario 1 (Bike): direct straight path along z = 0 is SIDEWALK (sd = +0.10),
  // while a slightly longer U-shaped asphalt road loops south at z in [1.4, 2.8] (sd < -0.02),
  // connected by vertical asphalt legs at x in [-6.5, -5.2] and [5.2, 6.5].
  const bikeCurbSampler = (wx, wz) => {
    const onSouthRoad = Math.abs(wz - 2.1) <= 0.7 && Math.abs(wx) <= 6.5;
    const onWestLeg = Math.abs(wx + 5.85) <= 0.65 && wz >= -0.3 && wz <= 2.8;
    const onEastLeg = Math.abs(wx - 5.85) <= 0.65 && wz >= -0.3 && wz <= 2.8;
    if (onSouthRoad || onWestLeg || onEastLeg) return -0.25; // ROAD
    if (Math.abs(wz) <= 0.8 && Math.abs(wx) <= 7.0) return 0.10; // SIDEWALK shortcut
    return 1.5; // LOT
  };
  nav.setExactSurfaceSampler(bikeCurbSampler, 1.122, 1.148);
  nav.invalidateRoutingCache();

  const bikePath = nav.findWalkablePath(-5.85, 0.0, 5.85, 0.0, { mode: "bike" });
  assert.ok(bikePath.length >= 2);
  const maxBikeZ = Math.max(...bikePath.map((p) => p.z));
  assert.ok(
    maxBikeZ >= 1.4,
    `Bike should detour onto asphalt road (z >= 1.4) instead of cutting across shorter sidewalk (maxZ=${maxBikeZ.toFixed(2)})`
  );

  // Scenario 2 (Walk & Sprint): direct straight path along z = 0 is ROAD (sd = -0.25),
  // while a slightly longer U-shaped SIDEWALK loops north at z in [-2.6, -1.4] (sd = +0.10),
  // connected by sidewalk legs at x in [-6.5, -5.2] and [5.2, 6.5].
  const pedCurbSampler = (wx, wz) => {
    const onNorthSidewalk = Math.abs(wz + 2.0) <= 0.6 && Math.abs(wx) <= 6.5;
    const onWestLeg = Math.abs(wx + 5.85) <= 0.65 && wz >= -2.6 && wz <= 0.3;
    const onEastLeg = Math.abs(wx - 5.85) <= 0.65 && wz >= -2.6 && wz <= 0.3;
    if (onNorthSidewalk || onWestLeg || onEastLeg) return 0.10; // SIDEWALK
    if (Math.abs(wz) <= 0.7 && Math.abs(wx) <= 7.0) return -0.25; // ROAD shortcut
    return 1.5; // LOT
  };
  nav.setExactSurfaceSampler(pedCurbSampler, 1.122, 1.148);
  nav.invalidateRoutingCache();

  const walkPath = nav.findWalkablePath(-5.85, 0.0, 5.85, 0.0, { mode: "walk" });
  const sprintPath = nav.findWalkablePath(-5.85, 0.0, 5.85, 0.0, { mode: "sprint" });
  assert.ok(walkPath.length >= 2);
  assert.ok(sprintPath.length >= 2);

  const minWalkZ = Math.min(...walkPath.map((p) => p.z));
  const minSprintZ = Math.min(...sprintPath.map((p) => p.z));
  assert.ok(
    minWalkZ <= -1.4,
    `Walk should follow longer sidewalk (z <= -1.4) instead of cutting across shorter asphalt road (minZ=${minWalkZ.toFixed(2)})`
  );
  assert.ok(
    minSprintZ <= -1.4,
    `Sprint should follow longer sidewalk (z <= -1.4) instead of cutting across shorter asphalt road (minZ=${minSprintZ.toFixed(2)})`
  );
});

test("smoothSmartPath never cuts corners onto sidewalk (bike) or road (walk/sprint) even from high-cost endpoints", () => {
  const alwaysWalkable = () => true;

  // Bike starts on sidewalk (x = 0, z = -0.5 -> cost 4.2), drops onto L-shaped road
  // (x in [-0.35, 0.35], z in [0, 4] and z in [3.65, 4.35], x in [0, 4] -> cost 1.0).
  const bikeCost = (x, z) => {
    const onRoad =
      (Math.abs(x) <= 0.35 && z >= 0 && z <= 4.35) ||
      (Math.abs(z - 4.0) <= 0.35 && x >= -0.35 && x <= 4.35);
    return onRoad ? 1.0 : 4.2;
  };
  const bikeRaw = [
    new THREE.Vector3(0, 1.12, 0.2),
    new THREE.Vector3(0, 1.12, 2.0),
    new THREE.Vector3(0, 1.12, 4.0),
    new THREE.Vector3(2, 1.12, 4.0),
    new THREE.Vector3(4, 1.12, 4.0),
  ];
  const bikeSmooth = smoothSmartPath(new THREE.Vector3(0, 1.15, -0.5), bikeRaw, {
    isWalkable: alwaysWalkable,
    getCost: bikeCost,
    mode: "bike",
  });
  assert.ok(
    bikeSmooth.some((p) => Math.abs(p.x) < 0.2 && Math.abs(p.z - 4.0) < 0.2),
    "Bike smoothing must preserve road corner (0, 4) and never cut diagonally across sidewalk"
  );

  // Walk follows L-shaped sidewalk (cost 1.0) and finishes on road (x = 4.6, z = 4.0 -> cost 3.0).
  const walkCost = (x, z) => {
    const onSidewalk =
      (Math.abs(x) <= 0.35 && z >= -0.35 && z <= 4.35) ||
      (Math.abs(z - 4.0) <= 0.35 && x >= -0.35 && x <= 4.1);
    return onSidewalk ? 1.0 : 3.0;
  };
  const walkRaw = [
    new THREE.Vector3(0, 1.15, 2.0),
    new THREE.Vector3(0, 1.15, 4.0),
    new THREE.Vector3(2, 1.15, 4.0),
    new THREE.Vector3(4, 1.15, 4.0),
    new THREE.Vector3(4.6, 1.12, 4.0),
  ];
  const walkSmooth = smoothSmartPath(new THREE.Vector3(0, 1.15, 0), walkRaw, {
    isWalkable: alwaysWalkable,
    getCost: walkCost,
    mode: "walk",
  });
  assert.ok(
    walkSmooth.some((p) => Math.abs(p.x) < 0.2 && Math.abs(p.z - 4.0) < 0.2),
    "Walk smoothing must preserve sidewalk corner (0, 4) and never cut diagonally across the street"
  );
});

test("isInBoulevardMedian matches real Bulevar C. 39 island stretches and stays open at cross-streets", () => {
  // Middle of island stretch between Av. 66 (z≈1.98) and Av. 66A (z≈3.98)
  const islandZ = 3.0;
  const islandX = getBoulevardCenterX(islandZ);
  assert.equal(isInBoulevardMedian(islandX, islandZ), true);
  assert.equal(isInBoulevardMedian(islandX + 0.35, islandZ), false);

  // Cross-street opening at Av. 66 (z≈1.98) and Av. 66A (z≈3.98)
  assert.equal(isInBoulevardMedian(getBoulevardCenterX(2.0), 2.0), false);
  assert.equal(isInBoulevardMedian(getBoulevardCenterX(4.0), 4.0), false);

  // Pad expands detection footprint for cyclist collision radius
  assert.equal(isInBoulevardMedian(islandX + 0.10, islandZ, 0), false);
  assert.equal(isInBoulevardMedian(islandX + 0.10, islandZ, 0.044), true);
});

test("A* bike mode detours around Bulevar C. 39 median via cross-street while walk mode crosses it freely", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });

  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.08, 0, 0.1, 1.08, 0, 0, 1.08, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const navData = nav.getNavData();
  navData.obstacleGrid.fill(0);
  navData.roadGrid.fill(0);
  navData.parkGrid.fill(0);

  // Treat the whole boulevard & cross-streets as open flat asphalt/walkable surface
  nav.setExactSurfaceSampler(() => -0.25, 1.122, 1.148);
  nav.invalidateRoutingCache();

  // Cross Bulevar C. 39 east-to-west at z = 3.0 (middle of the Av. 66–66A median stretch)
  const crossZ = 3.0;
  const cx = getBoulevardCenterX(crossZ);
  const bikePath = nav.findWalkablePath(cx - 0.5, crossZ, cx + 0.5, crossZ, { mode: "bike" });
  const walkPath = nav.findWalkablePath(cx - 0.5, crossZ, cx + 0.5, crossZ, { mode: "walk" });

  assert.ok(bikePath.length >= 2);
  assert.ok(walkPath.length >= 1);

  // Bike path must never step on any median island cell and must route through a cross-street gap
  for (const pt of bikePath) {
    assert.equal(
      isInBoulevardMedian(pt.x, pt.z),
      false,
      `Bike path stepped on median island at (${pt.x.toFixed(2)}, ${pt.z.toFixed(2)})`
    );
  }
  assert.ok(
    bikePath.some((pt) => pt.z <= 2.48 || pt.z >= 3.48),
    "Bike path should detour to the nearest cross-street opening around the median"
  );

  // Cost API reflects bike-blocked vs walk-penalized-but-finite rule
  assert.equal(nav.getPathSurfaceCost(cx, crossZ, "bike"), Infinity);
  assert.ok(Number.isFinite(nav.getPathSurfaceCost(cx, crossZ, "walk")));
  assert.ok(nav.getPathSurfaceCost(cx, crossZ, "walk") > nav.getPathSurfaceCost(cx + 0.5, crossZ, "walk") + 10.0);

  // Ground Y rises onto the raised median top so avatars walking across never sink inside it
  assert.ok(
    nav.getWalkableGroundY(cx, crossZ) > nav.getWalkableGroundY(cx + 0.5, crossZ) + 0.03,
    "getWalkableGroundY should lift feet onto the raised yellow-curbed median island"
  );

  // Walk click-to-move A* avoids walking through the median and prefers the nearby cross-street opening
  assert.ok(
    walkPath.some((pt) => pt.z <= 2.48 || pt.z >= 3.48),
    "Walk path should prefer routing around the median via a cross-street opening"
  );
});

test("Blocked edge destination snaps cleanly to nearest walkable point without dead target", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });

  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.08, 0, 0.1, 1.08, 0, 0, 1.08, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const navData = nav.getNavData();
  navData.obstacleGrid.fill(0);
  navData.roadGrid.fill(0);
  navData.parkGrid.fill(0);

  // Stamp a solid commercial block around (0, 0)
  nav.stampBuildingObstacle(0, 0, 2.0, 2.0);
  nav.setExactSurfaceSampler(() => 0.10, 1.122, 1.148);
  nav.invalidateRoutingCache();

  // Destination placed inside the blocked building interior
  const snapped = nav.findNearestWalkable(0.2, 0.2, 4.5, { mode: "walk", clearance: 0.042 });
  assert.equal(nav.isWalkable(snapped.x, snapped.z, 0.042), true, "Snapped destination must be walkable");
  assert.ok(Math.hypot(snapped.x, snapped.z) > 1.8, "Snapped destination must lie outside the building");

  const path = nav.findWalkablePath(-5.0, 0.0, 0.2, 0.2, { mode: "walk" });
  assert.ok(path.length >= 1, "Path to blocked destination must still produce a valid snapped route");
  const lastPt = path[path.length - 1];
  assert.equal(nav.isWalkable(lastPt.x, lastPt.z, 0.02), true, "Final waypoint must never sit inside a blocked wall");
});

test("Bike mode snaps median-island destinations off the island and avoids median on entire route", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });

  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.08, 0, 0.1, 1.08, 0, 0, 1.08, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const navData = nav.getNavData();
  navData.obstacleGrid.fill(0);
  navData.roadGrid.fill(0);
  navData.parkGrid.fill(0);
  nav.setExactSurfaceSampler(() => -0.25, 1.122, 1.148);
  nav.invalidateRoutingCache();

  const islandZ = 3.0;
  const islandX = getBoulevardCenterX(islandZ);
  assert.equal(isInBoulevardMedian(islandX, islandZ), true);

  const snappedBike = nav.findNearestWalkable(islandX, islandZ, 3.0, { mode: "bike", clearance: 0.042 });
  assert.equal(isInBoulevardMedian(snappedBike.x, snappedBike.z, 0.04), false, "Bike snap must move target off median");

  const path = nav.findWalkablePath(islandX - 0.8, islandZ, islandX, islandZ, { mode: "bike" });
  assert.ok(path.length >= 1);
  for (const pt of path) {
    assert.equal(
      isInBoulevardMedian(pt.x, pt.z),
      false,
      `Bike path waypoint (${pt.x.toFixed(2)}, ${pt.z.toFixed(2)}) must avoid boulevard median`
    );
  }
});

test("Route recovers cleanly when starting jammed against a blocked corner or median in bike mode", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });

  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.08, 0, 0.1, 1.08, 0, 0, 1.08, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const navData = nav.getNavData();
  navData.obstacleGrid.fill(0);
  navData.roadGrid.fill(0);
  navData.parkGrid.fill(0);
  nav.stampBuildingObstacle(-2.0, 0.0, 1.2, 1.2);
  nav.setExactSurfaceSampler(() => -0.25, 1.122, 1.148);
  nav.invalidateRoutingCache();

  // Start stuck right inside the corner of the stamped obstacle and route around to (4, 0)
  const recoveredPath = nav.findWalkablePath(-1.2, 0.8, 4.0, 0.0, { mode: "bike" });
  assert.ok(recoveredPath.length >= 1, "Recovered path must contain reachable waypoints");
  const goalPt = recoveredPath[recoveredPath.length - 1];
  assert.ok(Math.hypot(goalPt.x - 4.0, goalPt.z - 0.0) < 0.5, "Recovered path must reach the goal");
  for (const pt of recoveredPath) {
    assert.equal(nav.isWalkable(pt.x, pt.z, 0), true, "Recovered waypoints must remain walkable");
  }
});

test("Directed right-hand bike routing follows Costa Rica right-hand lane on Bulevar C. 39 and preserves lane path in smoothSmartPath", () => {
  const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });

  // Travel northbound along Bulevar C. 39 from z = 5.0 to z = -4.0 -> right-hand lane is EAST (+X of centerline)
  const startX = getBoulevardCenterX(5.0) + 0.36;
  const endX = getBoulevardCenterX(-4.0) + 0.36;
  const northBikePts = findDirectedBikePath(graph, startX, 5.0, endX, -4.0);
  assert.ok(Array.isArray(northBikePts) && northBikePts.length >= 2, "Expected directed right-hand bike route");
  for (let i = 0; i < northBikePts.length - 1; i++) {
    const p = northBikePts[i];
    const centerX = getBoulevardCenterX(p.z);
    assert.ok(
      p.x > centerX + 0.10,
      `Northbound bike on Bulevar C. 39 must stay on east right-hand lane (x=${p.x.toFixed(2)} > ${centerX.toFixed(2)})`
    );
  }

  // Travel southbound along Bulevar C. 39 from z = -4.0 to z = 5.0 -> right-hand lane is WEST (-X of centerline)
  const sStartX = getBoulevardCenterX(-4.0) - 0.36;
  const sEndX = getBoulevardCenterX(5.0) - 0.36;
  const southBikePts = findDirectedBikePath(graph, sStartX, -4.0, sEndX, 5.0);
  assert.ok(Array.isArray(southBikePts) && southBikePts.length >= 2);
  for (let i = 0; i < southBikePts.length - 1; i++) {
    const p = southBikePts[i];
    const centerX = getBoulevardCenterX(p.z);
    assert.ok(
      p.x < centerX - 0.10,
      `Southbound bike on Bulevar C. 39 must stay on west right-hand lane (x=${p.x.toFixed(2)} < ${centerX.toFixed(2)})`
    );
  }

  // smoothSmartPath preserves directed lane paths without string-pulling across opposing lanes
  const tagged = northBikePts.map((p) => new THREE.Vector3(p.x, 1.12, p.z));
  tagged.isDirectedLanePath = true;
  const preserved = smoothSmartPath(new THREE.Vector3(startX, 1.12, 5.0), tagged, {
    isWalkable: () => true,
    mode: "bike",
  });
  assert.equal(preserved, tagged);
});

test("Walk mode prefers painted zebra crosswalk when crossing a street between two sidewalks", () => {
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });

  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.08, 0, 0.1, 1.08, 0, 0, 1.08, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const navData = nav.getNavData();
  navData.obstacleGrid.fill(0);
  navData.roadGrid.fill(0);
  navData.parkGrid.fill(0);

  // Horizontal street along z = 5.0 (road z in [4.3, 5.7], sidewalks at z in [3.6, 4.3] and [5.7, 6.4]), away from Bulevar median
  nav.setExactSurfaceSampler((wx, wz) => {
    const az = Math.abs(wz - 5.0);
    if (az < 0.7) return -0.25;
    if (az <= 1.4) return 0.10;
    return 1.5;
  }, 1.122, 1.148);

  // Place a painted zebra crosswalk at x = -3.5 spanning across the road
  nav.setRoadGraph(null, [
    { cx: -3.5, cz: 5.0, ox: 1, oz: 0, rx: 0, rz: 1, halfLen: 0.35, halfW: 0.85 },
  ]);
  nav.invalidateRoutingCache();

  // Pedestrian starts on north sidewalk at (-5.2, 4.1) and crosses to south sidewalk at (-5.2, 5.9)
  const walkPath = nav.findWalkablePath(-5.2, 4.1, -5.2, 5.9, { mode: "walk" });
  assert.ok(walkPath.length >= 2);
  assert.ok(
    walkPath.some((p) => p.x >= -4.0),
    `Pedestrian should walk along the sidewalk to cross via the nearby painted zebra crosswalk (maxX=${Math.max(...walkPath.map((p) => p.x)).toFixed(2)})`
  );
});

test("computePurePursuitTarget curves smoothly along open path and never cuts across walls", () => {
  const path = [
    new THREE.Vector3(0, 1.15, 0.15),
    new THREE.Vector3(0.6, 1.15, 0.15),
    new THREE.Vector3(1.2, 1.15, 0.15),
  ];

  // Open corridor -> lookahead advances smoothly past first waypoint onto the next segment
  const openTarget = computePurePursuitTarget(new THREE.Vector3(0, 1.15, 0), path, "bike", {
    isWalkable: () => true,
  });
  assert.ok(openTarget.x > 0.25, `Expected smooth lookahead past wp[0], got x=${openTarget.x.toFixed(3)}`);

  // Wall blocking the diagonal chord -> falls back cleanly to path[0] without cutting the corner
  const wallTarget = computePurePursuitTarget(new THREE.Vector3(0, 1.15, 0), path, "walk", {
    isWalkable: (x, z) => !(x > 0.08 && z < 0.12),
  });
  assert.equal(wallTarget.x, 0);
  assert.equal(wallTarget.z, 0.15);
});

test("Short-range bike hops stay on Costa Rica right-hand lane and 256x256 A* preserves narrow 0.22u sidewalks", () => {
  const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
  // Short 1.1u hop northbound on Bulevar C. 39 (previously fell back to grid A* because < 1.6u)
  const sx = getBoulevardCenterX(2.0) + 0.36;
  const ex = getBoulevardCenterX(0.9) + 0.36;
  const shortBikePts = findDirectedBikePath(graph, sx, 2.0, ex, 0.9);
  assert.ok(Array.isArray(shortBikePts) && shortBikePts.length >= 2, "Short bike hop should stay on right-hand graph");
  for (let i = 0; i < shortBikePts.length - 1; i++) {
    const p = shortBikePts[i];
    assert.ok(p.x > getBoulevardCenterX(p.z) + 0.10, "Short northbound bike hop must stay on east right-hand lane");
  }

  // Narrow 0.22u concrete sidewalk directly adjacent to a solid building
  const mapCenter = new THREE.Vector3(0, 0, 0);
  const mapSize = new THREE.Vector3(42, 4, 42);
  const nav = createNavigationSystem({ mapCenter, mapSize, mapRadius: 21 });
  const dummyGeom = new THREE.BufferGeometry();
  dummyGeom.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.08, 0, 0.1, 1.08, 0, 0, 1.08, 0.1], 3));
  const dummyRoot = new THREE.Mesh(dummyGeom);
  dummyRoot.updateMatrixWorld(true);
  nav.buildNavigationGrid(dummyRoot, { mapCenter, mapSize, mapRadius: 21 });

  const navData = nav.getNavData();
  navData.obstacleGrid.fill(0);
  navData.roadGrid.fill(0);
  navData.parkGrid.fill(0);
  // Building covers x in [-10, -4], z in [0.95, 2.85] (away from Bulevar C. 39 median);
  // narrow 0.22u sidewalk sits at z in [2.98, 3.20]; road at z in [3.22, 4.2]
  nav.stampBuildingObstacle(-7.0, 1.90, 3.0, 0.95);
  nav.setExactSurfaceSampler((wx, wz) => {
    if (wz >= 3.22 && wz <= 4.2) return -0.25; // road
    if (wz >= 2.96 && wz < 3.22) return 0.11;  // narrow 0.22u sidewalk right next to building
    return 1.5;
  }, 1.122, 1.148);
  nav.invalidateRoutingCache();

  const narrowWalk = nav.findWalkablePath(-9.5, 3.10, -4.5, 3.10, { mode: "walk" });
  assert.ok(narrowWalk.length >= 1);
  // Every point along the narrow sidewalk stays off the asphalt road (z < 3.24)
  for (const pt of narrowWalk) {
    assert.ok(pt.z < 3.24, `Walk should stay on narrow 0.22u sidewalk instead of spilling onto road (z=${pt.z.toFixed(2)})`);
  }
});
