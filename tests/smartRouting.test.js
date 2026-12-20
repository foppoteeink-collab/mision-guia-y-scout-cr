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
  getRoutingSteeringParams,
  hasSafeLineOfSight,
  smoothSmartPath,
} from "../src/controls/pathSteering.js";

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
  assert.ok(bikeRoad < bikePark && bikePark < bikeSidewalk && bikeSidewalk < bikeLot);
  assert.ok(bikeWallHug > bikeRoad + 2.0, "Bike should strongly penalize hugging walls");

  const walkSidewalk = getRoutingCellCost(ROUTING_SURFACE.SIDEWALK, 3, "walk");
  const walkPark = getRoutingCellCost(ROUTING_SURFACE.PARK, 3, "walk");
  const walkRoad = getRoutingCellCost(ROUTING_SURFACE.ROAD, 3, "walk");
  const walkLot = getRoutingCellCost(ROUTING_SURFACE.LOT, 3, "walk");
  const walkWallHug = getRoutingCellCost(ROUTING_SURFACE.SIDEWALK, 1, "walk");

  assert.equal(walkSidewalk, 1.0);
  assert.ok(walkSidewalk < walkPark && walkPark < walkRoad && walkRoad < walkLot);
  assert.ok(walkWallHug > walkSidewalk + 1.5, "Walk should penalize hugging walls");

  const sprintSidewalk = getRoutingCellCost(ROUTING_SURFACE.SIDEWALK, 3, "sprint");
  const sprintRoad = getRoutingCellCost(ROUTING_SURFACE.ROAD, 3, "sprint");
  assert.equal(sprintSidewalk, 1.0);
  assert.ok(sprintSidewalk < sprintRoad);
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
