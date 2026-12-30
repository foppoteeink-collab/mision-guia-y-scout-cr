import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  BOULEVARD_GREEN_WAVE_SPEED,
  BUS_STOP_CURB_PULL_OFFSET,
  BUS_STOP_DWELL_S,
  BUS_STOP_MIN_JUNCTION_CLEARANCE,
  BUS_STOP_MIN_SPACING,
  COURTESY_WAIT_THRESHOLD,
  DEFAULT_TOTAL_VEHICLES,
  IMMINENT_DEADLOCK_THRESHOLD,
  INTERSECTION_BOX_RADIUS,
  LA_PERI_ALLOWED_STREET_IDS,
  LA_PERI_BUS_STOPS,
  LA_PERI_ROUTE_NAME,
  LANE_OFFSET_RESIDENTIAL,
  LANE_OFFSET_RUTA_207,
  LANE_OFFSET_BOULEVARD,
  LOS_DORADOS_STREET_IDS,
  RUTA_207_PERI_BUS_MAX_Z,
  STUCK_RELEASE_THRESHOLD,
  STUCK_RELEASE_WINDOW,
  TRAFFIC_LIGHT_ALL_RED_S,
  TRAFFIC_LIGHT_AXIS_CYCLE_S,
  TRAFFIC_LIGHT_FULL_CYCLE_S,
  TRAFFIC_LIGHT_GREEN_S,
  TRAFFIC_LIGHT_YELLOW_S,
  UNIVERSAL_STOP_LINE_DIST,
  VEHICLE_SCALE_BY_KIND,
  buildLaPeriRoutes,
  buildOffsetLanePoints,
  buildTwoWayStreetCatalog,
  buildConnectedRoadGraph,
  buildTurnTransitionPoints,
  filterValidBusStops,
  getTurnMaxAngleDot,
  pickNextEdge,
  buildRoamingFleetPlan,
  clampPointInsideAsphalt,
  compareVehiclePriority,
  computeEdgeCruiseSpeed,
  computeIdmAcceleration,
  computeVehicleTargetSpeed,
  createIntersectionReservationManager,
  doIntersectionTrajectoriesConflict,
  evaluateBusStopControl,
  evaluateMutualImminentDeadlock,
  evaluateTrafficLightPhase,
  getVehicleColliderDimensions,
  getVehicleScale,
  isMultiStreetJunction,
  isPlayerInCrosswalkZone,
  resolvePlayerVehicleCollision,
  testObbOverlap2D,
} from "../src/world/trafficPlan.js";
import {
  canAlightLaPeriBus,
  createTrafficVehicleMesh,
  findBoardableLaPeriBus,
  initTrafficVehicles,
  isPlanterSpotSafe,
  populateStreetDetails,
  resolveLaPeriRideTransition,
  resolveSafeBusAlightPosition,
  sharedVehicleGeometries,
  updateTrafficVehicles,
} from "../src/world/traffic.js";
import { AVATAR_SCALE, BIKE_SPEED, SPRINT_SPEED, WALK_SPEED } from "../src/config/constants.js";
import {
  AV11_TRIBUTARY_BRIDGE,
  BOULEVARD_END_Z,
  BOULEVARD_MEDIAN_CONFIG,
  RUTA_207_HALF_WIDTH,
  SALON_COMUNAL_LOS_DORADOS_CENTER,
  computeBoulevardMedianSegments,
  createSeededRng,
  getAv56NeCenterZ,
  getAv58ANeCenterZ,
  getAv58NeCenterZ,
  getAv60EastCenterZ,
  getAv66EastCenterZ,
  getAv68CenterZ,
  getBoulevardCenterX,
  getRuta207SectorCenterX,
  isInBoulevardMedian,
  isInTiribiWaterwayBlocked,
  isOnAv11TributaryBridge,
  resetBoulevardMedianSegments,
  setBoulevardMedianSegments,
} from "../src/world/geometry.js";

describe("Right-hand lane geometry & sidewalk/curb asphalt clamping", () => {
  it("offsets right-hand lanes accurately in all 4 Costa Rican travel headings", () => {
    const off = 0.125;
    const north = buildOffsetLanePoints([{ x: 0, z: 2 }, { x: 0, z: -2 }], off);
    assert.ok(Math.abs(north[0].x - off) < 1e-6);
    const east = buildOffsetLanePoints([{ x: -2, z: 0 }, { x: 2, z: 0 }], off);
    assert.ok(Math.abs(east[0].z - off) < 1e-6);
    const south = buildOffsetLanePoints([{ x: 0, z: -2 }, { x: 0, z: 2 }], off);
    assert.ok(Math.abs(south[0].x + off) < 1e-6);
    const west = buildOffsetLanePoints([{ x: 2, z: 0 }, { x: -2, z: 0 }], off);
    assert.ok(Math.abs(west[0].z + off) < 1e-6);
  });

  it("keeps opposing lanes cleanly separated inside asphalt (no curb clipping)", () => {
    const sedan = getVehicleColliderDimensions("sedan");
    const pickup = getVehicleColliderDimensions("pickup");
    const truck = getVehicleColliderDimensions("truck");
    const bus = getVehicleColliderDimensions("bus");

    // Residential lanes (±0.125 inside ±0.245 asphalt) keep cars, pickups & delivery trucks off curbs and opposing lanes
    assert.ok(LANE_OFFSET_RESIDENTIAL * 2 > sedan.halfW * 2 + 0.10);
    assert.ok(LANE_OFFSET_RESIDENTIAL + pickup.halfW < 0.245);
    assert.ok(LANE_OFFSET_RESIDENTIAL * 2 > truck.halfW * 2 + 0.05);
    assert.ok(LANE_OFFSET_RESIDENTIAL + truck.halfW < 0.245);

    // Arterial Ruta 207 (±0.19 inside ±0.375) & Bulevar C. 39 (±0.36 inside ±0.64) comfortably fit scaled "La Peri" buses
    assert.ok(LANE_OFFSET_RUTA_207 * 2 > bus.halfW * 2 + 0.14);
    assert.ok(LANE_OFFSET_RUTA_207 + bus.halfW < 0.375);
    assert.ok(LANE_OFFSET_BOULEVARD > 0.28 && LANE_OFFSET_BOULEVARD + bus.halfW < 0.64);
  });

  it("pulls any off-curb lane or turn point safely back onto black asphalt", () => {
    // Straight N-S road along x=0, halfWidth=0.245 -> asphalt is d < 0 where d = |x| - 0.245
    const curbFn = (x) => Math.abs(x) - 0.245;
    const cl = clampPointInsideAsphalt(0.28, 0, 0, 0, curbFn, 0.055);
    assert.equal(cl.onAsphalt, true);
    assert.ok(curbFn(cl.x, cl.z) <= -0.055, `Expected <= -0.055, got ${curbFn(cl.x, cl.z)}`);
  });

  it("stops Bulevar C. 39 road segments cleanly before Av. 68 / Río Tiribí canyon", () => {
    const blvd = buildTwoWayStreetCatalog().find((s) => s.id === "bulevar_c39");
    assert.ok(blvd);
    const maxZ = Math.max(...blvd.centerPts.map((p) => p.z));
    assert.ok(maxZ <= BOULEVARD_END_Z);
  });
});

describe("Connected road graph roaming & calm fleet", () => {
  it("connects the vast majority of El Bosque streets into ONE navigable road graph", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    assert.ok(graph.nodes.length >= 25);
    assert.ok(graph.edges.length >= 80);

    // BFS from a Bulevar C. 39 node to verify seamless multi-street roaming across the barrio
    const startEdge = graph.edges.find((e) => e.streetId === "bulevar_c39");
    assert.ok(startEdge);
    const visitedNodes = new Set([startEdge.from]);
    const visitedStreets = new Set();
    const queue = [startEdge.from];
    while (queue.length > 0) {
      const nid = queue.shift();
      for (const eid of graph.nodes[nid].outEdges) {
        const e = graph.edges[eid];
        visitedStreets.add(e.streetId);
        if (!visitedNodes.has(e.to)) {
          visitedNodes.add(e.to);
          queue.push(e.to);
        }
      }
    }
    const allStreets = new Set(graph.edges.map((e) => e.streetId));
    assert.ok(
      visitedStreets.size >= allStreets.size * 0.9,
      `Expected >=90% streets reachable from Bulevar, got ${visitedStreets.size}/${allStreets.size}`
    );
    // Spot-check key connected arteries across West, Central, East, and South
    for (const sid of ["ruta_207", "bulevar_c39", "av60_east", "av60_west", "av66_east", "av66_okayama", "av68_east", "calle_43", "c45", "c35", "diag_66"]) {
      assert.equal(visitedStreets.has(sid), true, `Street ${sid} is disconnected from main graph!`);
    }
  });

  it("produces smooth Bézier corner turns strictly inside intersection asphalt", () => {
    // Plus intersection of x=0 and z=0, halfWidth=0.245
    const crossCurbFn = (x, z) => Math.min(Math.abs(x), Math.abs(z)) - 0.245;
    const node = { id: 0, x: 0, z: 0 };
    const fromEdge = {
      streetId: "ns", from: 1, to: 0, allowBus: false,
      pts: [{ x: 0.125, z: 2.0 }, { x: 0.125, z: 0.15 }],
      endDir: { x: 0, z: -1 },
    };
    const toEdge = {
      streetId: "ew", from: 0, to: 2, allowBus: false,
      pts: [{ x: 0.15, z: 0.125 }, { x: 2.0, z: 0.125 }],
      startDir: { x: 1, z: 0 },
    };
    const arc = buildTurnTransitionPoints(fromEdge, toEdge, node, 6, crossCurbFn);
    assert.equal(arc.length, 7);
    for (const p of arc) {
      assert.ok(crossCurbFn(p.x, p.z) <= -0.065, `Turn arc too close to curb at (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
    }
  });

  it("reduces total vehicle count to calm 28-vehicle roaming fleet and keeps buses on arterial roads", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    const fleet = buildRoamingFleetPlan(graph, DEFAULT_TOTAL_VEHICLES, 40812);
    assert.equal(fleet.length, 28);

    const rng = createSeededRng(12345);
    for (const v of fleet) {
      if (v.isBus) {
        assert.ok(v.edge.allowBus, `Bus spawned on non-bus street ${v.edge.streetId}`);
        let cur = v.edge;
        for (let step = 0; step < 12; step++) {
          const next = pickNextEdge(graph, cur, { isBus: true, rng });
          assert.ok(next && next.allowBus, "Bus left arterial network!");
          cur = next;
        }
      }
    }

    // Confirm a normal car visits multiple distinct streets seamlessly via graph turns
    let carEdge = fleet.find((v) => !v.isBus).edge;
    const visited = new Set([carEdge.streetId]);
    for (let step = 0; step < 40; step++) {
      const next = pickNextEdge(graph, carEdge, { isBus: false, rng });
      assert.ok(next);
      carEdge = next;
      visited.add(next.streetId);
    }
    assert.ok(visited.size >= 4, `Expected roaming car to visit >=4 streets, got ${visited.size}`);
  });

  it("maintains coherent speed hierarchy: walk < sprint < bike < local traffic (1.05–1.20) < arterial traffic (1.30–1.50)", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    const fleet = buildRoamingFleetPlan(graph, DEFAULT_TOTAL_VEHICLES, 40812);
    assert.ok(WALK_SPEED < SPRINT_SPEED && SPRINT_SPEED < BIKE_SPEED);

    for (const v of fleet) {
      if (v.edge.tier <= 2) {
        assert.ok(
          v.speed >= 1.30 && v.speed <= 1.50,
          `Arterial ${v.kind} speed ${v.speed.toFixed(3)} out of [1.30, 1.50]`
        );
      } else {
        assert.ok(
          v.speed >= 1.05 && v.speed <= 1.20,
          `Local ${v.kind} speed ${v.speed.toFixed(3)} out of [1.05, 1.20]`
        );
      }
      assert.ok(v.speed > BIKE_SPEED, `Vehicle ${v.kind} (${v.speed}) must be faster than BIKE_SPEED (${BIKE_SPEED})`);

      if (!v.isBus) {
        const localCruise = computeEdgeCruiseSpeed(v.localSpeed, 4, false);
        const arterialCruise = computeEdgeCruiseSpeed(v.localSpeed, 1, false);
        assert.ok(localCruise >= 1.05 && localCruise <= 1.20);
        assert.ok(arterialCruise >= 1.30 && arterialCruise <= 1.50);
        assert.ok(arterialCruise > localCruise);
      }
    }
  });
});

describe("Deadlock-free vehicle spacing & intersection right-of-way", () => {
  it("lets opposing vehicles on narrow residential lanes (±0.125) pass at full speed", () => {
    const vehicles = [
      { posX: 0.125, posZ: 0.25, rotY: Math.PI, curSpeed: 0.7, kind: "sedan", stuckTimer: 0 }, // heading -Z
      { posX: -0.125, posZ: -0.15, rotY: 0, curSpeed: 0.7, kind: "sedan", stuckTimer: 0 },     // heading +Z
    ];
    const r0 = computeVehicleTargetSpeed(0, vehicles, { x: 0.125, z: 0.25, rotY: Math.PI }, 0.75, { kind: "sedan" });
    const r1 = computeVehicleTargetSpeed(1, vehicles, { x: -0.125, z: -0.15, rotY: 0 }, 0.75, { kind: "sedan" });
    assert.ok(r0.targetSpeed >= 0.74, `Expected opposing car 0 unobstructed, got ${r0.targetSpeed}`);
    assert.ok(r1.targetSpeed >= 0.74, `Expected opposing car 1 unobstructed, got ${r1.targetSpeed}`);
  });

  it("never mutually deadlocks two crossing vehicles at an intersection", () => {
    const vehicles = [
      { posX: 0.0, posZ: -0.25, rotY: 0, curSpeed: 0.02, kind: "sedan", stuckTimer: 0.2 },          // heading +Z toward (0,0)
      { posX: -0.25, posZ: 0.0, rotY: Math.PI * 0.5, curSpeed: 0.02, kind: "sedan", stuckTimer: 0.2 }, // heading +X toward (0,0)
    ];
    const r0 = computeVehicleTargetSpeed(0, vehicles, { x: 0.0, z: -0.25, rotY: 0 }, 0.75, { kind: "sedan" });
    const r1 = computeVehicleTargetSpeed(1, vehicles, { x: -0.25, z: 0.0, rotY: Math.PI * 0.5 }, 0.75, { kind: "sedan" });
    assert.ok(r0.targetSpeed > 0 || r1.targetSpeed > 0, "At least one crossing vehicle MUST have right-of-way!");
    assert.ok(r0.targetSpeed > 0.7, `Lower-index vehicle 0 should proceed, got ${r0.targetSpeed}`);
    assert.equal(r1.targetSpeed, 0, "Higher-index vehicle 1 should yield cleanly");
  });

  it("breaks exact head-on bottlenecks deterministically and releases via stuckTimer", () => {
    const vehicles = [
      { posX: 0, posZ: -0.16, rotY: 0, curSpeed: 0.0, kind: "sedan", stuckTimer: 0.0 },
      { posX: 0, posZ: 0.16, rotY: Math.PI, curSpeed: 0.0, kind: "sedan", stuckTimer: 0.0 },
    ];
    const r0 = computeVehicleTargetSpeed(0, vehicles, { x: 0, z: -0.16, rotY: 0 }, 0.75, { kind: "sedan" });
    const r1 = computeVehicleTargetSpeed(1, vehicles, { x: 0, z: 0.16, rotY: Math.PI }, 0.75, { kind: "sedan" });
    assert.ok(r0.targetSpeed > 0, "Vehicle 0 must clear head-on bottleneck first");
    assert.equal(r1.targetSpeed, 0, "Vehicle 1 must yield temporarily");

    // Universal stuckTimer release frees even a blocked higher-index vehicle after 2s
    const freed = computeVehicleTargetSpeed(1, vehicles, { x: 0, z: 0.16, rotY: Math.PI }, 0.75, { kind: "sedan", stuckTimer: 2.3 });
    assert.ok(freed.targetSpeed > 0.3, `Expected stuckTimer release to resume motion, got ${freed.targetSpeed}`);
  });

  it("maintains safe same-lane follow distance and always yields to the player", () => {
    const vehicles = [
      { posX: 0, posZ: 0, rotY: 0, curSpeed: 0.0, kind: "sedan", stuckTimer: 0 },
      { posX: 0, posZ: 0.34, rotY: 0, curSpeed: 0.0, kind: "sedan", stuckTimer: 0 },
    ];
    const follow = computeVehicleTargetSpeed(0, vehicles, { x: 0, z: 0, rotY: 0 }, 0.75, { kind: "sedan" });
    assert.equal(follow.targetSpeed, 0, "Follower should stop behind stopped lead car inside same lane");

    const playerYield = computeVehicleTargetSpeed(
      0,
      vehicles,
      { x: 0, z: 0, rotY: 0 },
      0.75,
      { kind: "sedan", stuckTimer: 5.0, playerPos: { x: 0, z: 0.4 } }
    );
    assert.equal(playerYield.targetSpeed, 0);
    assert.equal(playerYield.blockedByPlayer, true);
  });

  it("enforces strict acyclic multi-vehicle priority (inIntersection -> tier -> progress -> id) and holds outside box when exit is occupied", () => {
    // Already inside intersection beats approaching arterial car
    const insideTier4 = { id: 9, tier: 4, inIntersection: true, distToIntersection: 0, releaseTimer: 0 };
    const outsideTier1 = { id: 0, tier: 1, inIntersection: false, distToIntersection: 0.45, releaseTimer: 0 };
    assert.ok(compareVehiclePriority(insideTier4, outsideTier1) < 0);

    // Arterial tier 2 beats residential tier 4 outside intersection
    const arterial = { id: 8, tier: 2, inIntersection: false, distToIntersection: 0.5, releaseTimer: 0 };
    const residential = { id: 1, tier: 4, inIntersection: false, distToIntersection: 0.25, releaseTimer: 0 };
    assert.ok(compareVehiclePriority(arterial, residential) < 0);

    // Don't block the box: approaching car waits outside intersection if exit lane has a stopped car
    const boxScenario = [
      { id: 0, posX: 0, posZ: -0.45, rotY: 0, curSpeed: 0.6, kind: "sedan", tier: 4, inIntersection: false, distToIntersection: 0.45, stuckTimer: 0 },
      { id: 1, posX: 0, posZ: 0.35, rotY: 0, curSpeed: 0.0, kind: "sedan", tier: 4, inIntersection: false, distToIntersection: 2.0, stuckTimer: 0 },
    ];
    const waitOutside = computeVehicleTargetSpeed(0, boxScenario, { x: 0, z: -0.45, rotY: 0 }, 1.1, {
      kind: "sedan",
      tier: 4,
      inIntersection: false,
      distToIntersection: 0.45,
    });
    assert.equal(waitOutside.targetSpeed, 0, "Approaching car should wait outside box when exit is blocked");
    assert.equal(waitOutside.blockedByVehicle, true);

    // In a same-lane queue of 2 cars, only the jam leader gets isJamLeader = true
    const queue = [
      { id: 0, posX: 0, posZ: 0.0, rotY: 0, curSpeed: 0.0, kind: "sedan", tier: 4, stuckTimer: 2.5 },
      { id: 1, posX: 0, posZ: -0.34, rotY: 0, curSpeed: 0.0, kind: "sedan", tier: 4, stuckTimer: 2.5 },
    ];
    const leaderCheck = computeVehicleTargetSpeed(0, queue, { x: 0, z: 0.0, rotY: 0 }, 1.1, { kind: "sedan", stuckTimer: 2.5 });
    const followerCheck = computeVehicleTargetSpeed(1, queue, { x: 0, z: -0.34, rotY: 0 }, 1.1, { kind: "sedan", stuckTimer: 2.5 });
    assert.equal(leaderCheck.isJamLeader, true);
    assert.equal(followerCheck.isJamLeader, false);
    assert.equal(followerCheck.targetSpeed, 0, "Follower must not surge into the leader");
  });

  it("resolves a 4-vehicle simultaneous intersection convergence stress test within a few simulated seconds without deadlock", () => {
    // 4 vehicles converging on (0, 0) from North, South, East, West simultaneously
    // Cars 0 & 1 on Tier 2 arterial (N-S); Cars 2 & 3 on Tier 4 residential (E-W)
    const simVehicles = [
      { id: 0, posX: -0.125, posZ: -0.58, rotY: 0, baseSpeed: 1.35, curSpeed: 0.05, kind: "sedan", tier: 2, stuckTimer: 0, releaseTimer: 0 },
      { id: 1, posX: 0.125, posZ: 0.62, rotY: Math.PI, baseSpeed: 1.35, curSpeed: 0.05, kind: "suv", tier: 2, stuckTimer: 0, releaseTimer: 0 },
      { id: 2, posX: -0.52, posZ: 0.125, rotY: Math.PI * 0.5, baseSpeed: 1.12, curSpeed: 0.05, kind: "taxi", tier: 4, stuckTimer: 0, releaseTimer: 0 },
      { id: 3, posX: 0.54, posZ: -0.125, rotY: -Math.PI * 0.5, baseSpeed: 1.12, curSpeed: 0.05, kind: "hatchback", tier: 4, stuckTimer: 0, releaseTimer: 0 },
    ];

    const dt = 0.05;
    const totalSteps = 120; // 6.0 simulated seconds
    let arterialClearedFirst = false;

    for (let step = 0; step < totalSteps; step++) {
      const snapshot = simVehicles.map((v) => {
        const fwdX = Math.sin(v.rotY);
        const fwdZ = Math.cos(v.rotY);
        const signedAlongToCenter = -v.posX * fwdX - v.posZ * fwdZ;
        const distToIntersection = Math.max(0, signedAlongToCenter);
        const inIntersection =
          Math.hypot(v.posX, v.posZ) <= INTERSECTION_BOX_RADIUS && signedAlongToCenter >= -0.22;
        return {
          id: v.id,
          posX: v.posX,
          posZ: v.posZ,
          rotY: v.rotY,
          curSpeed: v.curSpeed,
          kind: v.kind,
          tier: v.tier,
          inTurn: false,
          inIntersection,
          distToIntersection,
          stuckTimer: v.stuckTimer,
          releaseTimer: v.releaseTimer,
          blockedByPlayer: false,
        };
      });

      const checks = simVehicles.map((v, idx) =>
        computeVehicleTargetSpeed(
          idx,
          snapshot,
          { x: v.posX, z: v.posZ, rotY: v.rotY },
          v.baseSpeed,
          {
            stuckTimer: v.stuckTimer,
            releaseTimer: v.releaseTimer,
            kind: v.kind,
            tier: v.tier,
            id: v.id,
            inIntersection: snapshot[idx].inIntersection,
            distToIntersection: snapshot[idx].distToIntersection,
          }
        )
      );

      for (let i = 0; i < simVehicles.length; i++) {
        const v = simVehicles[i];
        const sc = checks[i];
        if (v.releaseTimer > 0) {
          v.releaseTimer = Math.max(0, v.releaseTimer - dt);
          v.stuckTimer = 0;
        } else if (sc.blockedByVehicle && v.curSpeed < 0.10) {
          v.stuckTimer += dt;
          if (v.stuckTimer > STUCK_RELEASE_THRESHOLD && sc.isJamLeader) {
            v.releaseTimer = STUCK_RELEASE_WINDOW;
            v.stuckTimer = 0;
          }
        } else if (v.curSpeed > 0.20) {
          v.stuckTimer = Math.max(0, v.stuckTimer - dt * 1.8);
        }

        const rate = sc.targetSpeed < v.curSpeed ? 8.5 : 5.5;
        v.curSpeed = Math.max(0, v.curSpeed + (sc.targetSpeed - v.curSpeed) * Math.min(1, dt * rate));
        v.posX += Math.sin(v.rotY) * v.curSpeed * dt;
        v.posZ += Math.cos(v.rotY) * v.curSpeed * dt;
      }

      if (!arterialClearedFirst && simVehicles[0].posZ > 0.45 && simVehicles[2].posX < 0.45) {
        arterialClearedFirst = true;
      }
    }

    assert.equal(arterialClearedFirst, true, "Tier 2 arterial vehicle should clear before Tier 4 residential vehicle");
    assert.ok(simVehicles[0].posZ > 1.2, `Car 0 failed to clear intersection: z=${simVehicles[0].posZ.toFixed(2)}`);
    assert.ok(simVehicles[1].posZ < -1.2, `Car 1 failed to clear intersection: z=${simVehicles[1].posZ.toFixed(2)}`);
    assert.ok(simVehicles[2].posX > 1.2, `Car 2 failed to clear intersection: x=${simVehicles[2].posX.toFixed(2)}`);
    assert.ok(simVehicles[3].posX < -1.2, `Car 3 failed to clear intersection: x=${simVehicles[3].posX.toFixed(2)}`);
  });

  it("resolves narrow-space mutual deadlocks with a single deterministic release leader while the peer waits still", () => {
    // Two sedans in a tight turning/narrow-space standoff where both noses are within frontStopBox range
    // and both have stuckTimer > 2.0 s (without player involvement).
    const standoff = [
      {
        id: 2, posX: 0.0, posZ: -0.22, rotY: 0, curSpeed: 0.0, kind: "sedan", tier: 4,
        inTurn: true, inIntersection: true, distToIntersection: 0, stuckTimer: 2.3, releaseTimer: 0,
      },
      {
        id: 5, posX: -0.21, posZ: 0.02, rotY: Math.PI * 0.5, curSpeed: 0.0, kind: "sedan", tier: 4,
        inTurn: true, inIntersection: true, distToIntersection: 0, stuckTimer: 2.3, releaseTimer: 0,
      },
    ];

    const c0 = computeVehicleTargetSpeed(0, standoff, { x: standoff[0].posX, z: standoff[0].posZ, rotY: standoff[0].rotY }, 1.1, {
      kind: "sedan", tier: 4, id: 2, inTurn: true, inIntersection: true, distToIntersection: 0, stuckTimer: 2.3,
    });
    const c1 = computeVehicleTargetSpeed(1, standoff, { x: standoff[1].posX, z: standoff[1].posZ, rotY: standoff[1].rotY }, 1.1, {
      kind: "sedan", tier: 4, id: 5, inTurn: true, inIntersection: true, distToIntersection: 0, stuckTimer: 2.3,
    });

    assert.equal(c0.isJamLeader, true, "Only the deterministic higher-priority vehicle (id=2) must be jam leader");
    assert.ok(c0.targetSpeed > 0.4, `Deterministic leader should advance cleanly, got ${c0.targetSpeed}`);
    assert.equal(c1.isJamLeader, false, "Conflicting peer (id=5) must NOT simultaneously become jam leader");
    assert.equal(c1.targetSpeed, 0, "Conflicting peer must wait still while leader clears");

    // Once leader holds active releaseTimer, conflicting peer continues waiting at targetSpeed = 0
    standoff[0].releaseTimer = STUCK_RELEASE_WINDOW;
    standoff[0].stuckTimer = 0;
    const c1DuringRelease = computeVehicleTargetSpeed(1, standoff, { x: standoff[1].posX, z: standoff[1].posZ, rotY: standoff[1].rotY }, 1.1, {
      kind: "sedan", tier: 4, id: 5, inTurn: true, inIntersection: true, distToIntersection: 0, stuckTimer: 2.4,
    });
    assert.equal(c1DuringRelease.targetSpeed, 0, "Peer must stay stopped while leader holds releaseTimer");
    assert.equal(c1DuringRelease.isJamLeader, false);

    // Progressive deceleration: approaching a stopped car in same lane tapers smoothly instead of cutting abruptly
    const approachPair = [
      { id: 0, posX: 0, posZ: 0.0, rotY: 0, curSpeed: 1.1, kind: "sedan", tier: 4, stuckTimer: 0 },
      { id: 1, posX: 0, posZ: 0.85, rotY: 0, curSpeed: 0.0, kind: "sedan", tier: 4, stuckTimer: 0 },
    ];
    const smoothDecel = computeVehicleTargetSpeed(0, approachPair, { x: 0, z: 0, rotY: 0 }, 1.1, { kind: "sedan", tier: 4, id: 0 });
    assert.ok(
      smoothDecel.targetSpeed > 0.05 && smoothDecel.targetSpeed < 1.05,
      `Expected progressive deceleration inside followZone, got ${smoothDecel.targetSpeed}`
    );
  });

  it("applies 'uno y uno' courtesy yielding to a waiting secondary vehicle (>2.5s) without trapping LA PERI in a crossing", () => {
    // Tier 4 secondary car waiting > 2.5 s at crossing; Tier 2 arterial car approaching at safe distance
    const courtesyScenario = [
      {
        id: 1, posX: 0.0, posZ: -0.95, rotY: 0, curSpeed: 1.25, kind: "sedan", tier: 2,
        inIntersection: false, distToIntersection: 0.95, stuckTimer: 0, waitTimer: 0, courtesyYielding: false,
      },
      {
        id: 2, posX: -0.34, posZ: 0.0, rotY: Math.PI * 0.5, curSpeed: 0.0, kind: "sedan", tier: 4,
        inIntersection: false, distToIntersection: 0.34, stuckTimer: 0, waitTimer: COURTESY_WAIT_THRESHOLD + 0.4,
      },
    ];

    const arterialCheck = computeVehicleTargetSpeed(
      0,
      courtesyScenario,
      { x: 0.0, z: -0.95, rotY: 0 },
      1.35,
      { kind: "sedan", tier: 2, id: 1, inIntersection: false, distToIntersection: 0.95 }
    );
    assert.equal(arterialCheck.courtesyYielding, true, "Approaching arterial car at safe distance should yield courteously");
    assert.ok(
      arterialCheck.targetSpeed < 1.0,
      `Expected arterial car to slow smoothly for courtesy yield, got ${arterialCheck.targetSpeed}`
    );

    // Waiting secondary car accepts courtesy once arterial car is yielding
    courtesyScenario[0].courtesyYielding = true;
    const secondaryCheck = computeVehicleTargetSpeed(
      1,
      courtesyScenario,
      { x: -0.34, z: 0.0, rotY: Math.PI * 0.5 },
      1.12,
      { kind: "sedan", tier: 4, id: 2, inIntersection: false, distToIntersection: 0.34, waitTimer: COURTESY_WAIT_THRESHOLD + 0.4 }
    );
    assert.ok(secondaryCheck.targetSpeed > 0.5, `Waiting secondary car should proceed on courtesy yield, got ${secondaryCheck.targetSpeed}`);

    // Guardrail: if LA PERI bus is behind the arterial car inside an intersection, NEVER yield (avoid trapping bus)
    const busBehindScenario = [
      ...courtesyScenario,
      {
        id: 9, posX: 0.0, posZ: -1.65, rotY: 0, curSpeed: 1.1, kind: "bus", tier: 2,
        inIntersection: true, distToIntersection: 0, stuckTimer: 0,
      },
    ];
    const blockedCourtesy = computeVehicleTargetSpeed(
      0,
      busBehindScenario,
      { x: 0.0, z: -0.95, rotY: 0 },
      1.35,
      { kind: "sedan", tier: 2, id: 1, inIntersection: false, distToIntersection: 0.95 }
    );
    assert.equal(blockedCourtesy.courtesyYielding, false, "Must NOT yield when LA PERI bus behind is inside an intersection");
    assert.ok(blockedCourtesy.targetSpeed >= 1.30, `Arterial car should keep flowing, got ${blockedCourtesy.targetSpeed}`);
  });

  it("holds approaching vehicles behind UNIVERSAL_STOP_LINE_DIST while a car turns and escapes static nose-to-nose OBB deadlocks", () => {
    // 1) Universal stop-line rule: pickup approaching corner holds behind UNIVERSAL_STOP_LINE_DIST while taxi is mid-turn
    const cornerApproach = [
      {
        id: 1, posX: 0.0, posZ: 0.0, rotY: Math.PI * 0.35, curSpeed: 0.45, kind: "taxi", tier: 4,
        inTurn: true, inIntersection: true, distToIntersection: 0, stuckTimer: 0, releaseTimer: 0,
      },
      {
        id: 2, posX: 0.60, posZ: 0.05, rotY: -Math.PI * 0.5, curSpeed: 0.95, kind: "pickup", tier: 2,
        inTurn: false, inIntersection: false, distToIntersection: UNIVERSAL_STOP_LINE_DIST - 0.04, stuckTimer: 0, releaseTimer: 0,
      },
    ];
    const pickupHold = computeVehicleTargetSpeed(
      1,
      cornerApproach,
      { x: cornerApproach[1].posX, z: cornerApproach[1].posZ, rotY: cornerApproach[1].rotY },
      1.35,
      { kind: "pickup", tier: 2, id: 2, inTurn: false, inIntersection: false, distToIntersection: UNIVERSAL_STOP_LINE_DIST - 0.04 }
    );
    assert.equal(pickupHold.targetSpeed, 0, "Approaching pickup must stop behind universal stop line while taxi is turning");

    // 2) Static 3-car corner deadlock (turning taxi + nose-to-nose pickup touching OBB + yellow car behind taxi):
    //    Turning taxi must NOT have imminentCollision freeze its stuckTimer, and after >2s ONLY taxi releases while pickup & follower wait.
    const staticLock = [
      {
        id: 10, posX: 0.0, posZ: 0.0, rotY: Math.PI * 0.5, curSpeed: 0.0, kind: "taxi", tier: 4,
        inTurn: true, inIntersection: true, distToIntersection: 0, stuckTimer: 2.3, releaseTimer: 0,
      },
      {
        id: 11, posX: 0.25, posZ: 0.0, rotY: -Math.PI * 0.5, curSpeed: 0.0, kind: "pickup", tier: 2,
        inTurn: false, inIntersection: true, distToIntersection: 0.25, stuckTimer: 2.3, releaseTimer: 0,
      },
      {
        id: 12, posX: -0.34, posZ: 0.0, rotY: Math.PI * 0.5, curSpeed: 0.0, kind: "sedan", tier: 4,
        inTurn: false, inIntersection: false, distToIntersection: 0.34, stuckTimer: 2.3, releaseTimer: 0,
      },
    ];
    const taxiCheck = computeVehicleTargetSpeed(
      0,
      staticLock,
      { x: staticLock[0].posX, z: staticLock[0].posZ, rotY: staticLock[0].rotY },
      1.1,
      { kind: "taxi", tier: 4, id: 10, inTurn: true, inIntersection: true, distToIntersection: 0, stuckTimer: 2.3 }
    );
    const pickupCheck = computeVehicleTargetSpeed(
      1,
      staticLock,
      { x: staticLock[1].posX, z: staticLock[1].posZ, rotY: staticLock[1].rotY },
      1.35,
      { kind: "pickup", tier: 2, id: 11, inTurn: false, inIntersection: true, distToIntersection: 0.25, stuckTimer: 2.3 }
    );
    const followerCheck = computeVehicleTargetSpeed(
      2,
      staticLock,
      { x: staticLock[2].posX, z: staticLock[2].posZ, rotY: staticLock[2].rotY },
      1.1,
      { kind: "sedan", tier: 4, id: 12, inTurn: false, inIntersection: false, distToIntersection: 0.34, stuckTimer: 2.3 }
    );

    assert.equal(taxiCheck.imminentCollision, false, "Static non-bus deadlock must not reset stuckTimer via imminentCollision");
    assert.equal(taxiCheck.isJamLeader, true, "Turning taxi must be the unique deterministic leader to clear first");
    assert.ok(taxiCheck.targetSpeed > 0.3, `Turning taxi leader must clear the corner, got ${taxiCheck.targetSpeed}`);
    assert.equal(pickupCheck.targetSpeed, 0, "Pickup must wait still while turning taxi clears");
    assert.equal(followerCheck.targetSpeed, 0, "Follower behind taxi must wait still");

    // 3) Closed-loop multi-frame simulation: two nose-to-nose vehicles touching OBBs (blue car vs green pickup on crosswalk)
    //    must accumulate stuckTimer > 2.0s, grant releaseTimer to ONLY the leader, and keep accelerating past 0.08 u/s
    //    until completely separated (no 2-frame twitch self-cancellation!).
    const simLock = [
      { id: 3, posX: 0.0, posZ: -0.12, rotY: 0, curSpeed: 0.0, baseSpeed: 1.1, kind: "sedan", tier: 2, stuckTimer: 0, releaseTimer: 0 },
      { id: 7, posX: 0.0, posZ: 0.12, rotY: Math.PI, curSpeed: 0.0, baseSpeed: 1.1, kind: "pickup", tier: 2, stuckTimer: 0, releaseTimer: 0 },
    ];
    const dt = 0.05;
    for (let step = 0; step < 90; step++) {
      const snap = simLock.map((v) => ({
        id: v.id, posX: v.posX, posZ: v.posZ, rotY: v.rotY, curSpeed: v.curSpeed,
        kind: v.kind, tier: v.tier, inTurn: false, inIntersection: true, distToIntersection: 0,
        stuckTimer: v.stuckTimer, releaseTimer: v.releaseTimer, blockedByPlayer: false,
      }));
      const checks = simLock.map((v, idx) =>
        computeVehicleTargetSpeed(idx, snap, { x: v.posX, z: v.posZ, rotY: v.rotY }, v.baseSpeed, {
          kind: v.kind, tier: v.tier, id: v.id, inIntersection: true, distToIntersection: 0,
          stuckTimer: v.stuckTimer, releaseTimer: v.releaseTimer,
        })
      );
      for (let i = 0; i < simLock.length; i++) {
        const v = simLock[i];
        const sc = checks[i];
        if (sc.imminentCollision) {
          v.stuckTimer = 0;
          v.releaseTimer = 0;
          v.curSpeed = 0;
          continue;
        }
        if (v.releaseTimer > 0) {
          v.releaseTimer = Math.max(0, v.releaseTimer - dt);
          v.stuckTimer = 0;
        } else if (sc.blockedByVehicle && v.curSpeed < 0.10) {
          v.stuckTimer += dt;
          if (v.stuckTimer > STUCK_RELEASE_THRESHOLD && sc.isJamLeader) {
            v.releaseTimer = STUCK_RELEASE_WINDOW;
            v.stuckTimer = 0;
          }
        }
        const alpha = 1 - Math.exp(-dt * (sc.targetSpeed < v.curSpeed ? 6.2 : 2.3));
        v.curSpeed = Math.max(0, v.curSpeed + (sc.targetSpeed - v.curSpeed) * alpha);
        v.posZ += Math.cos(v.rotY) * v.curSpeed * dt;
      }
    }
    assert.ok(simLock[0].posZ > 0.65, `Leader must physically clear nose-to-nose OBB deadlock, got z=${simLock[0].posZ.toFixed(2)}`);
  });

  it("Fase 1: IntersectionReservationManager allows parallel non-crossing flows, blocks conflicting trajectories, and enforces exit backpressure", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    const mgr = createIntersectionReservationManager(graph);

    // Find Bulevar C. 39 x Av. 66 node (4-way junction with opposite straight-throughs and cross streets)
    const tl = graph.trafficControls.trafficLights.find((t) => t.label.includes("Av. 66"));
    assert.ok(tl, "Expected Bulevar x Av. 66 junction");
    const node = graph.nodes[tl.nodeId];

    const blvdInFwd = node.inEdges.map((id) => graph.edges[id]).find((e) => e.streetId === "bulevar_c39" && e.direction === "fwd");
    const blvdOutFwd = node.outEdges.map((id) => graph.edges[id]).find((e) => e.streetId === "bulevar_c39" && e.direction === "fwd");
    const blvdInRev = node.inEdges.map((id) => graph.edges[id]).find((e) => e.streetId === "bulevar_c39" && e.direction === "rev");
    const blvdOutRev = node.outEdges.map((id) => graph.edges[id]).find((e) => e.streetId === "bulevar_c39" && e.direction === "rev");
    const av66In = node.inEdges.map((id) => graph.edges[id]).find((e) => e.streetId === "av66_east");
    const av66Out = node.outEdges.map((id) => graph.edges[id]).find((e) => e.streetId === "av66_west");
    assert.ok(blvdInFwd && blvdOutFwd && blvdInRev && blvdOutRev && av66In && av66Out);

    const vNorth = { id: 1, kind: "sedan", isBus: false, inTurn: false, edge: blvdInRev, dist: blvdInRev.totalLen - 0.6 };
    const vSouth = { id: 2, kind: "sedan", isBus: false, inTurn: false, edge: blvdInFwd, dist: blvdInFwd.totalLen - 0.6 };
    const vCross = { id: 3, kind: "sedan", isBus: false, inTurn: false, edge: av66In, dist: av66In.totalLen - 0.6 };

    // 1) Opposite straight-throughs on Bulevar C. 39 are both approved in parallel
    const r1 = mgr.requestReservation(vNorth, blvdInRev, blvdOutRev, []);
    const r2 = mgr.requestReservation(vSouth, blvdInFwd, blvdOutFwd, []);
    assert.equal(r1.granted, true);
    assert.equal(r2.granted, true);

    // 2) Conflicting perpendicular crossing is denied while Bulevar vehicles hold reservations
    const r3 = mgr.requestReservation(vCross, av66In, av66Out, []);
    assert.equal(r3.granted, false);
    assert.equal(r3.reason, "conflict");

    // 3) Once Bulevar vehicles clear the node, releaseCleared frees the junction and vCross is approved
    vNorth.edge = blvdOutRev;
    vNorth.dist = 1.0;
    vSouth.edge = blvdOutFwd;
    vSouth.dist = 1.0;
    mgr.releaseCleared([vNorth, vSouth, vCross]);
    assert.equal(mgr.getActiveCount(tl.nodeId), 0);

    // 4) Backpressure: if a stopped car occupies the start of av66Out, vCross is denied with reason 'exit_blocked'
    const exitBlocker = {
      id: 99,
      posX: av66Out.pts[0].x + av66Out.startDir.x * 0.25,
      posZ: av66Out.pts[0].z + av66Out.startDir.z * 0.25,
      rotY: Math.atan2(av66Out.startDir.x, av66Out.startDir.z),
      curSpeed: 0,
      kind: "sedan",
    };
    const r3Blocked = mgr.requestReservation(vCross, av66In, av66Out, [exitBlocker]);
    assert.equal(r3Blocked.granted, false);
    assert.equal(r3Blocked.reason, "exit_blocked");

    // 5) With exit clear, vCross is approved
    const r3Clear = mgr.requestReservation(vCross, av66In, av66Out, []);
    assert.equal(r3Clear.granted, true);

    // 6) Verify doIntersectionTrajectoriesConflict symmetry
    assert.equal(
      doIntersectionTrajectoriesConflict(
        { nodeId: 1, toEdgeId: 10, isStraight: false, isUturn: false },
        { nodeId: 1, toEdgeId: 10, isStraight: false, isUturn: false }
      ),
      true
    );
  });

  it("Fase 2: IDM computes smooth continuous acceleration/braking and Bulevar C. 39 traffic lights form a coordinated Green Wave", () => {
    // 1) Free-road launch from rest accelerates smoothly (sedan faster than bus)
    const aSedan = computeIdmAcceleration(0, 1.35, null, { kind: "sedan" });
    const aBus = computeIdmAcceleration(0, 1.35, null, { kind: "bus" });
    assert.ok(aSedan > 0.8 && aSedan <= 1.2, `Expected smooth sedan launch accel, got ${aSedan}`);
    assert.ok(aBus > 0.5 && aBus < aSedan, `Expected bus to accelerate gentler than sedan, got ${aBus} vs ${aSedan}`);

    // 2) Approaching a virtual stationary leader (red light / stop line) produces smooth deceleration
    const aApproach = computeIdmAcceleration(1.30, 1.35, { gap: 0.55, leadSpeed: 0, isVirtual: true, urgent: false }, { kind: "sedan" });
    assert.ok(aApproach < -0.5 && aApproach >= -4.6, `Expected smooth IDM deceleration toward stop line, got ${aApproach}`);

    // 3) Closed-loop IDM approach to a stationary virtual leader comes to a clean smooth stop without overshoot
    let v = 1.35;
    let gap = 1.2;
    const dt = 0.05;
    for (let step = 0; step < 80; step++) {
      const a = computeIdmAcceleration(v, 1.35, { gap, leadSpeed: 0, isVirtual: true }, { kind: "sedan" });
      v = Math.max(0, v + a * dt);
      gap -= v * dt;
      assert.ok(gap > -0.05, `IDM overshot stop line at step ${step}: gap=${gap.toFixed(3)}`);
    }
    assert.ok(v < 0.08, `IDM should slow nearly to rest at stop line, got v=${v.toFixed(3)}`);

    // 4) Bulevar C. 39 Green Wave: a vehicle leaving Av. 60 at NS green start (t=0) hits Av. 66 on NS green
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    const tlAv60 = graph.trafficControls.trafficLights.find((t) => t.label.includes("Av. 60"));
    const tlAv66 = graph.trafficControls.trafficLights.find((t) => t.label.includes("Av. 66"));
    assert.ok(tlAv60 && tlAv66);
    const dist = Math.hypot(tlAv66.x - tlAv60.x, tlAv66.z - tlAv60.z);
    const travelTime = dist / BOULEVARD_GREEN_WAVE_SPEED;
    const phStart = evaluateTrafficLightPhase(0, tlAv60.phaseOffset);
    const phArrival = evaluateTrafficLightPhase(travelTime, tlAv66.phaseOffset);
    assert.equal(phStart.ns, "green", "Bulevar Av. 60 should be NS green at t=0");
    assert.equal(phArrival.ns, "green", `Bulevar Av. 66 should be NS green upon arrival at t=${travelTime.toFixed(2)}s`);
  });

  it("Fase 3: supports dynamic brake lights, turn signals, crosswalk pedestrian yielding, and 120s 28-vehicle stress test with zero permanent jams", () => {
    // 1) Crosswalk pedestrian detection & stop-line yielding
    const mockZebras = [
      { cx: 0.65, cz: 1.56, ox: 0, oz: -1, rx: 1, rz: 0, halfW: 0.55, halfLen: 0.11 },
    ];
    assert.equal(isPlayerInCrosswalkZone({ x: 0.85, z: 1.58 }, mockZebras), true);
    assert.equal(isPlayerInCrosswalkZone({ x: 3.5, z: 1.58 }, mockZebras), false);

    const cwYield = computeVehicleTargetSpeed(
      0,
      [{ id: 0, posX: 0.65, posZ: 2.75, rotY: Math.PI, curSpeed: 1.2, kind: "sedan", tier: 2, distToIntersection: 0.80, stuckTimer: 0 }],
      { x: 0.65, z: 2.75, rotY: Math.PI },
      1.35,
      { kind: "sedan", tier: 2, id: 0, distToIntersection: 0.80, playerOnCrosswalk: true }
    );
    assert.equal(cwYield.targetSpeed, 0, "Vehicle approaching crosswalk with player on zebra must stop at stop line");
    assert.equal(cwYield.blockedByPlayer, true);

    // 2) Vehicle meshes expose taillight & left/right turn signal arrays
    const sedanMesh = createTrafficVehicleMesh("sedan", 0x2563eb);
    assert.ok(sedanMesh.userData.taillightMeshes.length >= 2);
    assert.ok(sedanMesh.userData.leftSignalMeshes.length >= 2);
    assert.ok(sedanMesh.userData.rightSignalMeshes.length >= 2);

    // 3) 120-second (2400-frame) full 28-vehicle neighborhood stress test
    const scene = new THREE.Scene();
    const res = 256;
    const roadGrid = new Uint8Array(res * res);
    const parkGrid = new Uint8Array(res * res);
    const obstacleGrid = new Uint8Array(res * res);
    const mapCenter = { x: 0, y: 0, z: 0 };
    const mapSize = { x: 42, y: 4, z: 42 };
    const nav = {
      getNavData: () => ({ mapCenter, mapSize, mapRadius: 21, roadGrid, parkGrid, obstacleGrid }),
      worldToNavGrid: (wx, wz) => ({
        gx: Math.round(((wx - (mapCenter.x - mapSize.x * 0.5)) / mapSize.x) * (res - 1)),
        gz: Math.round(((wz - (mapCenter.z - mapSize.z * 0.5)) / mapSize.z) * (res - 1)),
      }),
      isInAnyPark: () => false,
      getWalkableGroundY: () => 1.122,
    };
    const { trafficVehicles } = initTrafficVehicles({ scene, nav });
    assert.equal(trafficVehicles.length, 28);

    const prevPos = trafficVehicles.map((v) => ({ x: v.posX, z: v.posZ }));
    const zeroTime = trafficVehicles.map(() => 0);
    let jumps = 0;
    let sawBrakeLight = false;
    let sawTurnSignal = false;

    for (let step = 0; step < 2400; step++) {
      updateTrafficVehicles(0.05, { trafficVehicles, nav });
      for (let i = 0; i < trafficVehicles.length; i++) {
        const v = trafficVehicles[i];
        assert.ok(Number.isFinite(v.posX) && Number.isFinite(v.posZ), `Vehicle ${v.id} produced non-finite position`);
        if (Math.hypot(v.posX - prevPos[i].x, v.posZ - prevPos[i].z) > 0.35) jumps++;
        if (v.brakeLightOn) sawBrakeLight = true;
        if (v.turnSignalDir !== 0) sawTurnSignal = true;
        if (v.curSpeed < 0.05 && !(v.isBus && (v.busStopState?.dwellTimer || 0) > 0) && !v._lastSpeedCheck?.blockedBySignal) {
          zeroTime[i] += 0.05;
        } else {
          zeroTime[i] = 0;
        }
        prevPos[i] = { x: v.posX, z: v.posZ };
      }
    }

    const stuckAtEnd = trafficVehicles.filter((_, i) => zeroTime[i] > 5.0).length;
    assert.equal(jumps, 0, `Expected 0 position jumps in 120s simulation, got ${jumps}`);
    assert.equal(stuckAtEnd, 0, `Expected 0 vehicles permanently stuck at end of 120s simulation, got ${stuckAtEnd}`);
    assert.equal(sawBrakeLight, true, "Expected dynamic brake lights to activate during simulation");
    assert.equal(sawTurnSignal, true, "Expected amber turn signals to activate before/during turns");

    // 4) Acute-angle Y-merge (Ruta 207 tier 1 vs Diag. 66 tier 4, ~22° angle -> headingDot > 0.9):
    //    Ruta 207 vehicle keeps flowing without treating a waiting Diag. 66 car as a same-lane blocker,
    //    while Diag. 66 yields cleanly behind its merge line.
    const yMerge = [
      {
        id: 1, posX: 14.22, posZ: 3.35, rotY: Math.atan2(0.57, -0.82), curSpeed: 1.25, kind: "sedan",
        tier: 1, streetId: "ruta_207", inIntersection: false, distToIntersection: 0.45, stuckTimer: 0,
      },
      {
        id: 2, posX: 14.44, posZ: 3.48, rotY: Math.atan2(0.24, -0.97), curSpeed: 0.0, kind: "sedan",
        tier: 4, streetId: "diag_66", inIntersection: false, distToIntersection: 0.45, stuckTimer: 0,
      },
    ];
    const r207Merge = computeVehicleTargetSpeed(
      0,
      yMerge,
      { x: yMerge[0].posX, z: yMerge[0].posZ, rotY: yMerge[0].rotY },
      1.35,
      { kind: "sedan", tier: 1, id: 1, streetId: "ruta_207", edgeLen: 0.58, distToIntersection: 0.45 }
    );
    const diag66Merge = computeVehicleTargetSpeed(
      1,
      yMerge,
      { x: yMerge[1].posX, z: yMerge[1].posZ, rotY: yMerge[1].rotY },
      1.12,
      { kind: "sedan", tier: 4, id: 2, streetId: "diag_66", distToIntersection: 0.35 }
    );
    assert.ok(r207Merge.targetSpeed > 0.8, `Ruta 207 arterial must not deadlock for waiting Diag. 66 merge car, got ${r207Merge.targetSpeed}`);
    assert.equal(diag66Merge.targetSpeed, 0, "Tier 4 Diag. 66 car must yield to Tier 1 Ruta 207 at acute Y-merge");
  });
});

describe("2D OBB player-vehicle collision & stylized shared-geometry fleet", () => {
  it("blocks penetrating a rotated vehicle OBB, pushes out to the nearest exterior, and allows smooth diagonal sliding", () => {
    const yaw = Math.PI / 4; // 45° rotated bus
    const dims = getVehicleColliderDimensions("bus");
    const bus = { x: 2.0, z: -1.0, yaw, halfW: dims.halfW, halfL: dims.halfL, kind: "bus" };
    const playerR = 0.06;

    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);

    // Place player slightly inside the right-hand (+localX) flank of the rotated bus
    const insideX = bus.x + rightX * (dims.halfW + playerR * 0.4) + fwdX * 0.05;
    const insideZ = bus.z + rightZ * (dims.halfW + playerR * 0.4) + fwdZ * 0.05;
    const res = resolvePlayerVehicleCollision(insideX, insideZ, playerR, [bus]);

    assert.equal(res.collided, true);
    // Project resolved point back to bus local space: must be outside halfW + playerR
    const lx = (res.x - bus.x) * rightX + (res.z - bus.z) * rightZ;
    const lz = (res.x - bus.x) * fwdX + (res.z - bus.z) * fwdZ;
    assert.ok(lx >= dims.halfW + playerR - 1e-4, `Expected pushed outside right flank, got lx=${lx.toFixed(4)}`);
    // Longitudinal coordinate along the bus side is preserved -> smooth diagonal sliding!
    assert.ok(Math.abs(lz - 0.05) < 1e-3, `Expected tangential slide preserved (lz≈0.05), got ${lz.toFixed(4)}`);

    // Anti-soft-lock: if a wall blocks the +X push-out side, fallback keeps player walkable and un-trapped
    const wallCar = { x: 0, z: 0, yaw: 0, halfW: 0.053, halfL: 0.11, kind: "sedan" };
    const isWalkable = (x) => x < 0.08; // Wall at x >= 0.08
    const safePrev = { x: -0.15, z: 0.02 };
    const blocked = resolvePlayerVehicleCollision(0.06, 0.02, playerR, [wallCar], {
      isWalkable,
      prevX: safePrev.x,
      prevZ: safePrev.z,
    });
    assert.equal(blocked.collided, true);
    assert.equal(isWalkable(blocked.x, blocked.z), true, "Must never push player into a non-walkable wall");
  });

  it("builds all stylized vehicle kinds including 'LA PERI' bus with shared BufferGeometries and cylindrical wheels", () => {
    const kinds = ["sedan", "hatchback", "suv", "taxi", "pickup", "truck", "moto", "bus"];
    const validGeos = new Set(Object.values(sharedVehicleGeometries));

    const meshesA = kinds.map((k) => createTrafficVehicleMesh(k, 0x2563eb));
    const meshesB = kinds.map((k) => createTrafficVehicleMesh(k, 0xdc2626));

    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[i];
      const groupA = meshesA[i];
      const groupB = meshesB[i];
      assert.ok(groupA.children.length >= 6, `Expected stylized multi-part mesh for ${kind}`);
      assert.equal(groupA.children.length, groupB.children.length);

      let hasCylWheel = false;
      let hasBatchedBody = false;
      for (let c = 0; c < groupA.children.length; c++) {
        const meshA = groupA.children[c];
        const meshB = groupB.children[c];
        if (meshA.name && meshA.name.startsWith("vehicleBatch_")) {
          hasBatchedBody = true;
          assert.ok(meshA.geometry?.attributes?.position?.count > 0, `${kind} batched part ${c} must have geometry`);
          assert.equal(meshA.geometry.attributes.position.count, meshB.geometry?.attributes?.position?.count, `${kind} batched part ${c} must match vertex count`);
        } else {
          assert.ok(validGeos.has(meshA.geometry), `${kind} part ${c} must reuse sharedVehicleGeometries`);
          assert.equal(meshA.geometry, meshB.geometry, `${kind} part ${c} must share exact BufferGeometry instance`);
          if (meshA.geometry === sharedVehicleGeometries.wheelCyl) {
            hasCylWheel = true;
          }
        }
      }
      assert.equal(hasCylWheel || hasBatchedBody, true, `${kind} must use real cylindrical wheels or batched body`);
    }

    // Verify "LA PERI" bus identity & front sign mesh
    const busMesh = meshesA[kinds.indexOf("bus")];
    assert.equal(busMesh.userData.routeName, LA_PERI_ROUTE_NAME);
    const sign = busMesh.getObjectByName("la_peri_sign");
    assert.ok(sign, "La Peri bus must include a front 'la_peri_sign' mesh");
  });

  it("enforces realistic vehicle size hierarchy (moto < sedan/taxi < truck < bus 'La Peri') and coherent OBB colliders", () => {
    const kinds = ["moto", "hatchback", "sedan", "taxi", "suv", "pickup", "truck", "bus"];
    const measured = {};

    for (const kind of kinds) {
      const mesh = createTrafficVehicleMesh(kind, 0x2563eb);
      mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh);
      const size = new THREE.Vector3();
      box.getSize(size);
      const collider = getVehicleColliderDimensions(kind);

      assert.equal(mesh.scale.x, getVehicleScale(kind), `${kind} mesh scale must match getVehicleScale`);
      assert.equal(mesh.userData.vehicleScale, VEHICLE_SCALE_BY_KIND[kind]);

      // Collider halfW/halfL must stay tightly coherent with the scaled visual mesh footprint
      const halfVisW = size.x * 0.5;
      const halfVisL = size.z * 0.5;
      assert.ok(
        Math.abs(collider.halfW - halfVisW) <= 0.015,
        `${kind} collider halfW (${collider.halfW}) diverged from visual halfW (${halfVisW.toFixed(4)})`
      );
      assert.ok(
        Math.abs(collider.halfL - halfVisL) <= 0.02,
        `${kind} collider halfL (${collider.halfL}) diverged from visual halfL (${halfVisL.toFixed(4)})`
      );

      measured[kind] = { size, collider };
    }

    // Strict size hierarchy across vehicle classes: moto < sedan/taxi < truck < bus ("La Peri")
    assert.ok(measured.moto.collider.halfL < measured.sedan.collider.halfL);
    assert.ok(measured.moto.collider.halfW < measured.sedan.collider.halfW);
    assert.equal(measured.sedan.collider.halfL, measured.taxi.collider.halfL);
    assert.equal(measured.sedan.collider.halfW, measured.taxi.collider.halfW);
    assert.ok(measured.sedan.collider.halfL < measured.truck.collider.halfL);
    assert.ok(measured.sedan.collider.halfW < measured.truck.collider.halfW);
    assert.ok(measured.truck.collider.halfL < measured.bus.collider.halfL);
    assert.ok(measured.truck.collider.halfW < measured.bus.collider.halfW);

    // Visual presence vs pedestrian avatar (~1.72 * AVATAR_SCALE height with hat)
    const avatarApproxH = 1.72 * AVATAR_SCALE;
    assert.ok(
      measured.sedan.size.y >= avatarApproxH * 0.90,
      `Sedan height (${measured.sedan.size.y.toFixed(3)}) should stay realistically near youth avatar height (${avatarApproxH.toFixed(3)})`
    );
    assert.ok(
      measured.truck.size.y > avatarApproxH * 1.75,
      `Truck height (${measured.truck.size.y.toFixed(3)}) should clearly tower over avatar (${avatarApproxH.toFixed(3)})`
    );
    assert.ok(
      measured.bus.size.y > avatarApproxH * 2.0,
      `La Peri bus height (${measured.bus.size.y.toFixed(3)}) should have strong presence over avatar (${avatarApproxH.toFixed(3)})`
    );

    // Scaled "La Peri" bus yields early enough in front of a pedestrian ahead of its longer nose
    const busYield = computeVehicleTargetSpeed(
      0,
      [{ posX: 0, posZ: 0, rotY: 0, curSpeed: 1.35, kind: "bus", stuckTimer: 0 }],
      { x: 0, z: 0, rotY: 0 },
      1.35,
      { kind: "bus", playerPos: { x: 0, z: measured.bus.collider.halfL + 0.6 } }
    );
    assert.equal(busYield.targetSpeed, 0);
    assert.equal(busYield.blockedByPlayer, true);
  });
});

describe("Arterial traffic lights & Costa Rica ALTO stop signs (Bloque Vial 1B)", () => {
  it("never returns simultaneous NS/EW green and enforces all-red clearance phases", () => {
    let sawAllRedNS = false;
    let sawAllRedEW = false;
    let sawNsGreen = false;
    let sawEwGreen = false;

    for (let t = 0; t <= TRAFFIC_LIGHT_FULL_CYCLE_S * 2; t += 0.1) {
      const ph = evaluateTrafficLightPhase(t, 0);
      assert.ok(
        !(ph.ns === "green" && ph.ew === "green"),
        `Simultaneous green at t=${t.toFixed(1)}`
      );
      if (ph.ns === "green") sawNsGreen = true;
      if (ph.ew === "green") sawEwGreen = true;
      if (ph.ns === "red" && ph.ew === "red") {
        const mod = t % TRAFFIC_LIGHT_FULL_CYCLE_S;
        if (mod >= TRAFFIC_LIGHT_GREEN_S + TRAFFIC_LIGHT_YELLOW_S && mod < TRAFFIC_LIGHT_AXIS_CYCLE_S) {
          sawAllRedNS = true;
        }
        if (mod >= TRAFFIC_LIGHT_AXIS_CYCLE_S + TRAFFIC_LIGHT_GREEN_S + TRAFFIC_LIGHT_YELLOW_S) {
          sawAllRedEW = true;
        }
      }
    }

    assert.equal(sawNsGreen, true);
    assert.equal(sawEwGreen, true);
    assert.equal(sawAllRedNS, true, "Expected all-red clearance after NS yellow");
    assert.equal(sawAllRedEW, true, "Expected all-red clearance after EW yellow");
    assert.ok(TRAFFIC_LIGHT_ALL_RED_S > 0);
  });

  it("stops approaching vehicles before the intersection on red while letting inside vehicles clear", () => {
    const vehicles = [
      { id: 0, posX: 0, posZ: -0.5, rotY: 0, curSpeed: 0.9, kind: "sedan", tier: 2, inIntersection: false, distToIntersection: 0.5, stuckTimer: 0 },
    ];
    const approachingRed = computeVehicleTargetSpeed(
      0,
      vehicles,
      { x: 0, z: -0.5, rotY: 0 },
      1.35,
      { kind: "sedan", tier: 2, inIntersection: false, distToIntersection: 0.5, signalState: "red" }
    );
    assert.equal(approachingRed.targetSpeed, 0);
    assert.equal(approachingRed.blockedBySignal, true);

    const insideRed = computeVehicleTargetSpeed(
      0,
      vehicles,
      { x: 0, z: -0.1, rotY: 0 },
      1.35,
      { kind: "sedan", tier: 2, inIntersection: true, distToIntersection: 0.1, signalState: "red" }
    );
    assert.ok(insideRed.targetSpeed > 0.5, "Vehicle already inside intersection must clear even on red");
    assert.equal(insideRed.blockedBySignal, false);
  });

  it("generates the expected arterial traffic lights and residential ALTO stop signs on the connected graph", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    assert.ok(graph.trafficControls);
    const { trafficLights, stopSigns } = graph.trafficControls;

    assert.equal(trafficLights.length, 3, `Expected 3 arterial traffic lights, got ${trafficLights.length}`);
    const lightNodeIds = new Set(trafficLights.map((tl) => tl.nodeId));
    assert.equal(lightNodeIds.size, 3, "Each traffic light must sit on a distinct intersection node");

    assert.ok(stopSigns.length >= 1, "Expected residential ALTO stop signs entering arterials");
    for (const s of stopSigns) {
      assert.equal(lightNodeIds.has(s.nodeId), false, "ALTO sign must not duplicate a traffic light node");
      const edge = graph.edges[s.edgeId];
      assert.equal(edge.tier, 4, "ALTO signs must only guard tier-4 residential approaches");
    }
  });

  it("never picks a U-turn in pickNextEdge when forward or lateral exits exist (allows U-turn only in dead-ends)", () => {
    const mockGraph = {
      nodes: [
        { id: 0, x: 0, z: 0, outEdges: [1, 2], inEdges: [0] },
        { id: 1, x: 0, z: 1, outEdges: [], inEdges: [] },
        { id: 2, x: 1, z: 0, outEdges: [], inEdges: [] },
      ],
      edges: [
        {
          id: 0, streetId: "main", direction: "fwd", from: 1, to: 0, weight: 1, allowBus: true,
          endDir: { x: 0, z: -1 }, startDir: { x: 0, z: -1 },
        },
        {
          id: 1, streetId: "main", direction: "rev", from: 0, to: 1, weight: 100, allowBus: true,
          endDir: { x: 0, z: 1 }, startDir: { x: 0, z: 1 },
        },
        {
          id: 2, streetId: "side", direction: "fwd", from: 0, to: 2, weight: 0.5, allowBus: true,
          endDir: { x: 1, z: 0 }, startDir: { x: 1, z: 0 },
        },
      ],
    };

    const current = mockGraph.edges[0];
    for (let i = 0; i < 20; i++) {
      const next = pickNextEdge(mockGraph, current, { isBus: false, rng: () => (i % 10) / 10 });
      assert.equal(next.id, 2, "Must take lateral exit instead of U-turn on same street");
    }

    // True dead-end: only U-turn edge available
    const deadEndGraph = {
      nodes: [{ id: 0, x: 0, z: 0, outEdges: [1], inEdges: [0] }],
      edges: mockGraph.edges.slice(0, 2),
    };
    const rev = pickNextEdge(deadEndGraph, current, { isBus: false, rng: () => 0.5 });
    assert.equal(rev.id, 1, "Must allow U-turn in a true dead-end");
  });

  it("produces clean loop-free turn transitions even when p0 and p2 are close or past node center", () => {
    const node = { id: 0, x: 0, z: 0 };
    const fromEdge = {
      streetId: "ns", from: 1, to: 0, allowBus: false, allowTruck: false,
      pts: [{ x: 0.125, z: 1.0 }, { x: 0.125, z: -0.06 }], // slightly past node center z=0
      endDir: { x: 0, z: -1 },
    };
    const toEdge = {
      streetId: "ew", from: 0, to: 2, allowBus: false, allowTruck: false,
      pts: [{ x: 0.22, z: -0.08 }, { x: 1.5, z: -0.08 }], // also slightly past node center z=0
      startDir: { x: 1, z: 0 },
    };

    const arc = buildTurnTransitionPoints(fromEdge, toEdge, node, 6, null);
    assert.equal(arc.length, 7);

    const p0 = fromEdge.pts[fromEdge.pts.length - 1];
    const p2 = toEdge.pts[0];
    const chordX = p2.x - p0.x;
    const chordZ = p2.z - p0.z;
    const chordLen = Math.hypot(chordX, chordZ);
    const ux = chordX / chordLen;
    const uz = chordZ / chordLen;

    let prevProj = -Infinity;
    for (const p of arc) {
      const proj = (p.x - p0.x) * ux + (p.z - p0.z) * uz;
      assert.ok(
        proj >= prevProj - 1e-6,
        `Turn transition reversed backward along chord: ${proj.toFixed(4)} < ${prevProj.toFixed(4)}`
      );
      prevProj = proj;
    }

    // Very close endpoints case
    const closeToEdge = {
      streetId: "ew", from: 0, to: 2, allowBus: false, allowTruck: false,
      pts: [{ x: 0.15, z: -0.09 }, { x: 1.0, z: -0.09 }],
      startDir: { x: 1, z: 0 },
    };
    const closeArc = buildTurnTransitionPoints(fromEdge, closeToEdge, node, 6, null);
    assert.equal(closeArc.length, 7);
    assert.ok(Math.hypot(closeArc[0].x - p0.x, closeArc[0].z - p0.z) < 1e-6);
    assert.ok(Math.hypot(closeArc[6].x - 0.15, closeArc[6].z - (-0.09)) < 1e-6);
  });

  it("enforces class-based turn limits and eliminates spurious U/heading inversions on left/right intersection turns (including bus)", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    const angDiff = (a, b) => {
      let d = b - a;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return d;
    };

    // 1. Class angular threshold hierarchy: bus/truck stricter than sedan/moto
    assert.ok(getTurnMaxAngleDot("bus", true) > getTurnMaxAngleDot("truck"));
    assert.ok(getTurnMaxAngleDot("truck") > getTurnMaxAngleDot("sedan"));
    assert.ok(getTurnMaxAngleDot("sedan") > getTurnMaxAngleDot("moto"));

    // 2. When a valid left/right turn exists, pickNextEdge never chooses a U-turn or over-threshold hook for bus/sedan
    const intersectGraph = {
      nodes: [
        { id: 0, x: 0, z: 0, outEdges: [1, 2, 3], inEdges: [0] },
        { id: 1, x: 0, z: 2, outEdges: [], inEdges: [] },
        { id: 2, x: 2, z: 0, outEdges: [], inEdges: [] },
        { id: 3, x: -1, z: 1.8, outEdges: [], inEdges: [] },
      ],
      edges: [
        {
          id: 0, streetId: "arterial", direction: "fwd", from: 1, to: 0, weight: 2, allowBus: true,
          pts: [{ x: 0.19, z: 2 }, { x: 0.19, z: 0.1 }],
          endDir: { x: 0, z: -1 }, startDir: { x: 0, z: -1 },
        },
        {
          id: 1, streetId: "arterial", direction: "rev", from: 0, to: 1, weight: 100, allowBus: true,
          pts: [{ x: -0.19, z: 0.1 }, { x: -0.19, z: 2 }],
          endDir: { x: 0, z: 1 }, startDir: { x: 0, z: 1 },
        },
        {
          id: 2, streetId: "cross_ew", direction: "fwd", from: 0, to: 2, weight: 1, allowBus: true,
          pts: [{ x: 0.15, z: 0.19 }, { x: 2, z: 0.19 }],
          endDir: { x: 1, z: 0 }, startDir: { x: 1, z: 0 },
        },
        {
          id: 3, streetId: "sharp_hook", direction: "fwd", from: 0, to: 3, weight: 50, allowBus: true,
          pts: [{ x: -0.15, z: 0.1 }, { x: -1, z: 1.8 }],
          endDir: { x: -0.49, z: 0.87 }, startDir: { x: -0.49, z: 0.87 },
        },
      ],
    };
    const arr = intersectGraph.edges[0];
    for (let i = 0; i < 10; i++) {
      const r = () => i / 10;
      const busNext = pickNextEdge(intersectGraph, arr, { isBus: true, kind: "bus", rng: r });
      assert.equal(busNext.id, 2, "Bus must reject U-turn and sharp hook when a valid right turn exists");
      const truckNext = pickNextEdge(intersectGraph, arr, { isBus: false, kind: "truck", rng: r });
      assert.equal(truckNext.id, 2, "Truck must reject sharp hook (>115°) when a valid right turn exists");
    }

    // 3. Skewed real-world intersection turn (ruta_207 -> av66_east) advances forward with no 170° flip
    const r207Av66Node = graph.nodes.find((n) => {
      const hasR207In = n.inEdges.some((id) => graph.edges[id]?.streetId === "ruta_207");
      const hasAv66Out = n.outEdges.some((id) => graph.edges[id]?.streetId === "av66_east");
      return hasR207In && hasAv66Out;
    });
    assert.ok(r207Av66Node, "Expected ruta_207 x av66_east junction node");
    const r207Edge = r207Av66Node.inEdges
      .map((id) => graph.edges[id])
      .find((e) => e.streetId === "ruta_207" && e.direction === "fwd");
    assert.ok(r207Edge, "Expected ruta_207 fwd edge meeting av66_east");
    const av66Out = r207Av66Node.outEdges.map((id) => graph.edges[id]).find((e) => e.streetId === "av66_east");
    assert.ok(av66Out, "Expected av66_east outgoing edge at ruta_207 x av66_east junction");
    const skewArc = buildTurnTransitionPoints(r207Edge, av66Out, r207Av66Node, 6, null);
    assert.ok((skewArc.targetStartDist || 0) > 0, "Expected forward entry advance on skewed av66_east turn");
    const skewEnd = skewArc[skewArc.length - 1];
    const skewStart = skewArc[0];
    assert.ok(
      (skewEnd.x - skewStart.x) * av66Out.startDir.x + (skewEnd.z - skewStart.z) * av66Out.startDir.z > 0,
      "Turn transition chord must advance forward along av66_east instead of reversing backward"
    );

    // 3b. Vía 207 extends north to Av. 58A and restricts heavy trucks south of Peri San Antonio
    const r207Av58aNode = graph.nodes.find((n) => {
      const s = new Set([...n.inEdges, ...n.outEdges].map((id) => graph.edges[id]?.streetId));
      return s.has("ruta_207") && s.has("av58a_ne");
    });
    assert.ok(r207Av58aNode, "Expected ruta_207 to connect north to av58a_ne");
    const southR207TruckEdges = graph.edges.filter(
      (e) => e.streetId === "ruta_207" && e.allowTruck && e.pts[0].z > 16.6 && e.pts[e.pts.length - 1].z > 16.6
    );
    assert.equal(southR207TruckEdges.length, 0, "Heavy trucks must not enter south Vía 207 residential dead-end");

    // 4. All mid-corridor bus ("La Peri") transitions stay free of spurious heading reversals
    for (const e of graph.edges.filter((x) => x.allowBus)) {
      const n = graph.nodes[e.to];
      const busOuts = n.outEdges.map((id) => graph.edges[id]).filter((x) => x && x.allowBus);
      if (busOuts.length <= 1) continue;
      for (const o of busOuts) {
        const dot = e.endDir.x * o.startDir.x + e.endDir.z * o.startDir.z;
        if (dot <= -0.5) continue;
        const arc = buildTurnTransitionPoints(e, o, n, 6, null);
        let prevAng = Math.atan2(e.endDir.x, e.endDir.z);
        for (let i = 1; i < arc.length; i++) {
          const dx = arc[i].x - arc[i - 1].x;
          const dz = arc[i].z - arc[i - 1].z;
          if (Math.hypot(dx, dz) < 1e-3) continue;
          const ang = Math.atan2(dx, dz);
          const stepDeg = Math.abs(angDiff(prevAng, ang)) * 180 / Math.PI;
          assert.ok(
            stepDeg < 35,
            `Unexpected bus heading jump (${stepDeg.toFixed(1)}°) at node ${n.id} (${e.streetId}->${o.streetId})`
          );
          prevAng = ang;
        }
      }
    }
  });

  it("generates C1 cubic arcs (>= 12 pts) with bounded segment angle deltas on 90° corners and LA PERI 180° U-turns", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    const angDiff = (a, b) => {
      let d = b - a;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return d;
    };

    // 1. Synthetic 90° right-hand turn with default subdivisions (>= 12 points)
    const node90 = { id: 0, x: 0, z: 0 };
    const from90 = {
      streetId: "ns", from: 1, to: 0, allowBus: true,
      pts: [{ x: 0.19, z: 2.5 }, { x: 0.19, z: 0.35 }],
      endDir: { x: 0, z: -1 },
    };
    const to90 = {
      streetId: "ew", from: 0, to: 2, allowBus: true,
      pts: [{ x: 0.35, z: 0.19 }, { x: 2.5, z: 0.19 }],
      startDir: { x: 1, z: 0 },
    };
    const arc90 = buildTurnTransitionPoints(from90, to90, node90);
    assert.ok(arc90.length >= 12, `Expected >= 12 points on 90° turn, got ${arc90.length}`);

    let prevAng90 = Math.atan2(from90.endDir.x, from90.endDir.z);
    let totalTurn90 = 0;
    let prevSign90 = 0;
    for (let i = 1; i < arc90.length; i++) {
      const dx = arc90[i].x - arc90[i - 1].x;
      const dz = arc90[i].z - arc90[i - 1].z;
      assert.ok(Math.hypot(dx, dz) > 1e-4, "Expected non-degenerate segment on 90° cubic arc");
      const ang = Math.atan2(dx, dz);
      const delta = angDiff(prevAng90, ang);
      const stepDeg = Math.abs(delta) * 180 / Math.PI;
      assert.ok(stepDeg < 18, `90° cubic arc segment ${i} jumped by ${stepDeg.toFixed(1)}°`);
      if (Math.abs(delta) > 1e-3) {
        const sign = Math.sign(delta);
        if (prevSign90 !== 0) {
          assert.equal(sign, prevSign90, `90° cubic arc inverted turn direction at segment ${i}`);
        }
        prevSign90 = sign;
      }
      totalTurn90 += Math.abs(delta);
      prevAng90 = ang;
    }
    const endErr90 = Math.abs(angDiff(prevAng90, Math.atan2(to90.startDir.x, to90.startDir.z))) * 180 / Math.PI;
    assert.ok(endErr90 < 12, `90° cubic arc exit tangent misaligned by ${endErr90.toFixed(1)}°`);
    assert.ok(totalTurn90 * 180 / Math.PI >= 75 && totalTurn90 * 180 / Math.PI <= 105);

    // 2. All real LA PERI transitions (90° corners + 180° U-turns at Peri south & Bulevar C. 39 north)
    const { clockwise, counterClockwise } = buildLaPeriRoutes(graph);
    let uTurnCount = 0;
    let cornerCount = 0;
    for (const route of [clockwise, counterClockwise]) {
      for (let idx = 0; idx < route.length; idx++) {
        const cur = route[idx];
        const next = route[(idx + 1) % route.length];
        const node = graph.nodes[cur.to];
        const dot = Math.max(-1, Math.min(1, cur.endDir.x * next.startDir.x + cur.endDir.z * next.startDir.z));
        const isStraight = cur.streetId === next.streetId && dot > 0.7;
        if (isStraight) continue;

        const isUturn = cur.streetId === next.streetId && cur.from === next.to;
        const arc = buildTurnTransitionPoints(cur, next, node);
        assert.ok(
          arc.length >= 12,
          `Expected >= 12 points on LA PERI ${cur.streetId}->${next.streetId}, got ${arc.length}`
        );

        let prevAng = Math.atan2(cur.endDir.x, cur.endDir.z);
        let arcLen = 0;
        let maxStepDeg = 0;
        let turnSign = 0;
        for (let i = 1; i < arc.length; i++) {
          const dx = arc[i].x - arc[i - 1].x;
          const dz = arc[i].z - arc[i - 1].z;
          const segLen = Math.hypot(dx, dz);
          arcLen += segLen;
          if (segLen < 1e-4) continue;
          const ang = Math.atan2(dx, dz);
          const delta = angDiff(prevAng, ang);
          const stepDeg = Math.abs(delta) * 180 / Math.PI;
          if (stepDeg > maxStepDeg) maxStepDeg = stepDeg;
          assert.ok(
            stepDeg < 26,
            `Sharp heading spike (${stepDeg.toFixed(1)}°) on LA PERI ${cur.streetId}->${next.streetId} (isUturn=${isUturn}) at seg ${i}`
          );
          if (isUturn && Math.abs(delta) > 0.02) {
            const sign = Math.sign(delta);
            if (turnSign !== 0) {
              assert.equal(
                sign,
                turnSign,
                `LA PERI 180° U-turn on ${cur.streetId} folded/inverted at segment ${i}`
              );
            }
            turnSign = sign;
          }
          prevAng = ang;
        }

        if (isUturn) {
          uTurnCount++;
          const chord = Math.hypot(
            arc[arc.length - 1].x - arc[0].x,
            arc[arc.length - 1].z - arc[0].z
          );
          assert.ok(
            arcLen > Math.max(0.55, chord * 1.35),
            `LA PERI 180° U-turn on ${cur.streetId} must be a wide semicircular arc (arcLen=${arcLen.toFixed(2)}, chord=${chord.toFixed(2)})`
          );
          const exitErrDeg = Math.abs(angDiff(prevAng, Math.atan2(next.startDir.x, next.startDir.z))) * 180 / Math.PI;
          assert.ok(
            exitErrDeg < 22,
            `LA PERI 180° U-turn on ${cur.streetId} exit tangent off by ${exitErrDeg.toFixed(1)}°`
          );
        } else {
          cornerCount++;
        }
      }
    }
    assert.equal(uTurnCount, 4, "Expected 4 total 180° LA PERI U-turns (2 clockwise + 2 counter-clockwise)");
    assert.ok(cornerCount >= 8, `Expected >= 8 LA PERI arterial corner turns, got ${cornerCount}`);
  });
});

describe("Fase T1: Los Dorados circuit, bus/truck restrictions, and La Peri peripheral loop", () => {
  it("connects ruta_207 -> av11_south (over AV11_TRIBUTARY_BRIDGE) -> Los Dorados closed circuit to Salón Comunal without Calle Damas", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    const streetIds = new Set(graph.edges.map((e) => e.streetId));

    // Calle Damas must remain strictly excluded from AI traffic
    assert.equal(streetIds.has("calle_damas"), false, "CALLE_DAMAS_POLYLINE must not be in AI road graph");

    // South sector & Los Dorados streets must exist in the graph
    for (const sid of ["av11_south", "los_dorados_north", "los_dorados_mid", "se_plaza_loop"]) {
      assert.equal(streetIds.has(sid), true, `Expected ${sid} in connected road graph`);
    }

    // Verify av11_south crosses AV11_TRIBUTARY_BRIDGE cleanly (not pruned by waterway check)
    const av11Edges = graph.edges.filter((e) => e.streetId === "av11_south");
    const crossesBridge = av11Edges.some((e) =>
      e.pts.some((p) => isOnAv11TributaryBridge(p.x, p.z, 0.12))
    );
    assert.equal(
      crossesBridge,
      true,
      `av11_south must cross AV11_TRIBUTARY_BRIDGE at (${AV11_TRIBUTARY_BRIDGE.x}, ${AV11_TRIBUTARY_BRIDGE.z})`
    );

    // Verify los_dorados_north reaches directly in front of Salón Comunal Los Dorados
    const ldnEdges = graph.edges.filter((e) => e.streetId === "los_dorados_north");
    let minSalonDist = Infinity;
    for (const e of ldnEdges) {
      for (const p of e.pts) {
        const d = Math.hypot(
          p.x - SALON_COMUNAL_LOS_DORADOS_CENTER.x,
          p.z - SALON_COMUNAL_LOS_DORADOS_CENTER.z
        );
        if (d < minSalonDist) minSalonDist = d;
      }
    }
    assert.ok(
      minSalonDist < 1.35,
      `los_dorados_north must pass in front of Salón Comunal Los Dorados (minDist=${minSalonDist.toFixed(2)})`
    );

    // Strongly connected (no dead-end sink nodes): from ruta_207 we can reach Los Dorados and return to ruta_207
    const r207Start = graph.edges.find((e) => e.streetId === "ruta_207").from;
    const bfs = (startNode) => {
      const seen = new Set([startNode]);
      const q = [startNode];
      while (q.length > 0) {
        const u = q.shift();
        for (const eid of graph.nodes[u].outEdges) {
          const to = graph.edges[eid].to;
          if (!seen.has(to)) {
            seen.add(to);
            q.push(to);
          }
        }
      }
      return seen;
    };
    const fromR207 = bfs(r207Start);
    const ldnNode = ldnEdges[0].from;
    assert.equal(fromR207.has(ldnNode), true, "Los Dorados must be reachable from ruta_207");
    const backFromLdn = bfs(ldnNode);
    assert.equal(backFromLdn.has(r207Start), true, "Must be able to return from Los Dorados to ruta_207 (no sink)");
    for (const sid of ["av11_south", "los_dorados_north", "los_dorados_mid", "se_plaza_loop"]) {
      for (const e of graph.edges.filter((x) => x.streetId === sid)) {
        assert.ok(graph.nodes[e.to].outEdges.length >= 1, `Node ${e.to} on ${sid} must not be a sink`);
      }
    }
  });

  it("forbids buses and trucks on ALL Los Dorados, av11_south, se_plaza_loop, and tier-4 edges, and restricts allowBus strictly to the 4 LA PERI arterials", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    const restrictedStreets = new Set([...LOS_DORADOS_STREET_IDS, "se_plaza_loop"]);
    const allowedBusSet = new Set(["bulevar_c39", "av68_east", "ruta_207", "av60_east"]);
    assert.deepEqual([...LA_PERI_ALLOWED_STREET_IDS].sort(), [...allowedBusSet].sort());

    for (const e of graph.edges) {
      if (restrictedStreets.has(e.streetId) || e.tier === 4) {
        assert.equal(e.allowBus, false, `Street ${e.streetId} (tier ${e.tier}) must NEVER allow buses`);
        assert.equal(e.allowTruck, false, `Street ${e.streetId} (tier ${e.tier}) must NEVER allow trucks`);
      }
      if (!allowedBusSet.has(e.streetId)) {
        assert.equal(e.allowBus, false, `Non-peripheral street ${e.streetId} must have allowBus=false`);
      }
      if (e.streetId === "av66_okayama" || e.streetId === "av66_east") {
        assert.equal(e.allowBus, false, `Okayama corridor ${e.streetId} must have allowBus=false`);
      }
      if (e.streetId === "ruta_207") {
        const midPt = e.pts[Math.floor(e.pts.length * 0.5)];
        if (midPt && midPt.z > RUTA_207_PERI_BUS_MAX_Z + 0.05) {
          assert.equal(e.allowBus, false, "ruta_207 south of Peri San Antonio must NOT allow buses");
        }
      }
    }
  });

  it("builds opposite closed perimeter routes for LA PERI via Vía 207 <-> Av. 60 <-> Bulevar North (excluding Parque Okayama) with stop control", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    const { clockwise, counterClockwise } = buildLaPeriRoutes(graph);
    assert.ok(clockwise.length >= 10, `Expected full clockwise LA PERI loop, got ${clockwise.length} edges`);
    assert.ok(counterClockwise.length >= 10, `Expected full counterClockwise LA PERI loop, got ${counterClockwise.length} edges`);
    assert.notEqual(clockwise[0].id, counterClockwise[0].id, "Clockwise and counter-clockwise routes must differ");

    const losDoradosSet = new Set([...LOS_DORADOS_STREET_IDS, "se_plaza_loop"]);
    for (const [label, route] of [["clockwise", clockwise], ["counterClockwise", counterClockwise]]) {
      const streets = new Set();
      let uTurns = 0;
      let hasNorthReturn = false;
      let hasR207ToAv60 = false;
      let hasAv60ToR207 = false;
      for (let i = 0; i < route.length; i++) {
        const cur = route[i];
        const next = route[(i + 1) % route.length];
        assert.equal(cur.to, next.from, `${label} route broken between edge ${cur.id} and ${next.id}`);
        assert.equal(cur.allowBus, true, `${label} edge ${cur.id} (${cur.streetId}) must have allowBus=true`);
        assert.ok(cur.tier <= 3, `${label} must never enter tier 4 street ${cur.streetId}`);
        assert.equal(losDoradosSet.has(cur.streetId), false, `${label} must never enter ${cur.streetId}`);
        assert.notEqual(cur.streetId, "av66_okayama", `${label} must NOT enter Parque Okayama (av66_okayama)`);
        assert.notEqual(cur.streetId, "av66_east", `${label} must NOT enter av66_east`);
        streets.add(cur.streetId);

        if (cur.streetId === "ruta_207" && next.streetId === "av60_east") hasR207ToAv60 = true;
        if (cur.streetId === "av60_east" && next.streetId === "ruta_207") hasAv60ToR207 = true;

        const isUTurn = cur.streetId === next.streetId && cur.from === next.to;
        if (isUTurn) {
          uTurns++;
          const turnNode = graph.nodes[cur.to];
          const isNorthTerminal = cur.streetId === "bulevar_c39" && turnNode.z <= -15.0;
          const isPeriTerminal = cur.streetId === "ruta_207" && turnNode.z >= 15.6;
          if (isNorthTerminal) hasNorthReturn = true;
          assert.ok(
            isNorthTerminal || isPeriTerminal,
            `${label} has unjustified U-turn on ${cur.streetId} at (${turnNode.x.toFixed(2)}, ${turnNode.z.toFixed(2)})`
          );
        }
      }
      // Must cover the outer peripheral ring via Av. 60 and exclude Parque Okayama
      for (const reqStreet of ["bulevar_c39", "av68_east", "ruta_207", "av60_east"]) {
        assert.equal(streets.has(reqStreet), true, `${label} missing required arterial ${reqStreet}`);
      }
      assert.equal(streets.has("av66_okayama"), false, `${label} must exclude Parque Okayama (av66_okayama)`);
      assert.equal(streets.has("av66_east"), false, `${label} must exclude av66_east`);
      assert.equal(hasNorthReturn, true, `${label} must make a clean turnaround at the north end of Bulevar C. 39`);
      // Exact compressed street sequence around the peripheral ring
      const collapsed = [];
      for (const e of route) {
        if (collapsed.length === 0 || collapsed[collapsed.length - 1] !== e.streetId) {
          collapsed.push(e.streetId);
        }
      }
      if (label === "clockwise") {
        assert.equal(hasR207ToAv60, true, "clockwise must link ruta_207 -> av60_east");
        assert.deepEqual(collapsed, ["bulevar_c39", "av68_east", "ruta_207", "av60_east", "bulevar_c39"]);
      } else {
        assert.equal(hasAv60ToR207, true, "counterClockwise must link av60_east -> ruta_207");
        assert.deepEqual(collapsed, ["ruta_207", "av68_east", "bulevar_c39", "av60_east"]);
      }
      assert.equal(uTurns, 2, `${label} should only reverse at the 2 terminals (Bulevar North & Peri South)`);
    }

    // Verify counterClockwise visits the exact reverse edge sequence of clockwise (on opposite lanes)
    assert.equal(clockwise.length, counterClockwise.length);
    const cwNodeCycle = clockwise.map((e) => e.from);
    const ccwNodeCycleRev = counterClockwise.map((e) => e.to).reverse();
    const rotStart = ccwNodeCycleRev.indexOf(cwNodeCycle[0]);
    assert.ok(rotStart >= 0, "counterClockwise must traverse the exact same node ring in reverse");
    for (let i = 0; i < cwNodeCycle.length; i++) {
      assert.equal(
        ccwNodeCycleRev[(rotStart + i) % ccwNodeCycleRev.length],
        cwNodeCycle[i],
        `counterClockwise diverged from exact reverse of clockwise at step ${i}`
      );
    }

    // Verify real graph-edge stop activation for all strategic stops around the full peripheral ring
    for (const stopId of ["blvd_park", "saucitos_av68", "peri_r207", "okayama_r207", "av60_bosque3", "blvd_north_arpoza"]) {
      const stop = LA_PERI_BUS_STOPS.find((s) => s.id === stopId);
      assert.ok(stop, `Missing required stop ${stopId}`);
      const matchingEdge = clockwise.find((e) => {
        if (e.streetId !== stop.streetId) return false;
        return e.pts.some((p) => Math.hypot(p.x - stop.x, p.z - stop.z) < 1.15);
      });
      assert.ok(matchingEdge, `No clockwise edge passes stop ${stopId}`);
      // Sample closest point on that real edge and check evaluateBusStopControl with isMultiStreetJunction
      let bestDistAlong = 0;
      let bestD = Infinity;
      let bestPose = null;
      for (let i = 0; i < matchingEdge.pts.length - 1; i++) {
        const a = matchingEdge.pts[i];
        const b = matchingEdge.pts[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const l2 = Math.max(1e-8, dx * dx + dz * dz);
        const t = Math.max(0, Math.min(1, ((stop.x - a.x) * dx + (stop.z - a.z) * dz) / l2));
        const px = a.x + dx * t;
        const pz = a.z + dz * t;
        const d = Math.hypot(stop.x - px, stop.z - pz);
        if (d < bestD) {
          bestD = d;
          bestDistAlong = matchingEdge.cum[i] + Math.sqrt(l2) * t;
          bestPose = { x: px, z: pz, rotY: Math.atan2(dx, dz) };
        }
      }
      const rem = matchingEdge.totalLen - bestDistAlong;
      const toIsJunction = isMultiStreetJunction(graph, matchingEdge.to);
      const fromIsJunction = isMultiStreetJunction(graph, matchingEdge.from);
      const ctrl = evaluateBusStopControl(
        bestPose,
        matchingEdge.streetId,
        1.34,
        { activeStopId: null, dwellTimer: 0, cooldowns: {} },
        0.05,
        LA_PERI_BUS_STOPS,
        {
          distToIntersection: toIsJunction ? rem : Infinity,
          distFromIntersection: fromIsJunction ? bestDistAlong : Infinity,
        }
      );
      assert.equal(ctrl.atStop, true, `Bus on real graph edge must dwell at ${stopId} (toIsJunction=${toIsJunction}, rem=${rem.toFixed(2)})`);
      assert.equal(ctrl.stopId, stopId);
    }

    // Verify bus-vs-bus turnaround priority prevents head-on lock/collision at Peri & Bulevar North
    const busAtTurnaround = [
      { id: 0, posX: 1.0, posZ: -16.82, rotY: Math.PI * 0.5, curSpeed: 0.72, kind: "bus", tier: 2, inTurn: true, inIntersection: true, distToIntersection: 0, stuckTimer: 0, releaseTimer: 0 },
      { id: 1, posX: 1.35, posZ: -16.20, rotY: Math.PI, curSpeed: 0.9, kind: "bus", tier: 2, inTurn: false, inIntersection: false, distToIntersection: 0.62, stuckTimer: 0, releaseTimer: 0 },
    ];
    const turningBusRes = computeVehicleTargetSpeed(0, busAtTurnaround, { x: 1.0, z: -16.82, rotY: Math.PI * 0.5 }, 1.34, {
      kind: "bus", tier: 2, id: 0, inTurn: true, inIntersection: true, distToIntersection: 0,
    });
    const approachingBusRes = computeVehicleTargetSpeed(1, busAtTurnaround, { x: 1.35, z: -16.20, rotY: Math.PI }, 1.34, {
      kind: "bus", tier: 2, id: 1, inTurn: false, inIntersection: false, distToIntersection: 0.62,
    });
    assert.ok(turningBusRes.targetSpeed > 0.5, "Turning LA PERI bus must have priority to clear turnaround");
    assert.equal(approachingBusRes.targetSpeed, 0, "Approaching LA PERI bus must hold cleanly outside turnaround");

    const periHeadOn = [
      { id: 0, posX: 2.95, posZ: 16.08, rotY: Math.PI * 0.75, curSpeed: 0.7, kind: "bus", tier: 1, inTurn: true, inIntersection: true, distToIntersection: 0, stuckTimer: 0, releaseTimer: 0 },
      { id: 1, posX: 3.45, posZ: 15.55, rotY: -Math.PI * 0.25, curSpeed: 0.85, kind: "bus", tier: 1, inTurn: false, inIntersection: false, distToIntersection: 0.7, stuckTimer: 0, releaseTimer: 0 },
    ];
    const periTurning = computeVehicleTargetSpeed(0, periHeadOn, { x: 2.95, z: 16.08, rotY: Math.PI * 0.75 }, 1.34, {
      kind: "bus", tier: 1, id: 0, inTurn: true, inIntersection: true, distToIntersection: 0,
    });
    const periApproaching = computeVehicleTargetSpeed(1, periHeadOn, { x: 3.45, z: 15.55, rotY: -Math.PI * 0.25 }, 1.34, {
      kind: "bus", tier: 1, id: 1, inTurn: false, inIntersection: false, distToIntersection: 0.7,
    });
    assert.ok(periTurning.targetSpeed > 0.5, "Bus turning at Peri must clear cleanly without head-on lock");
    assert.equal(periApproaching.targetSpeed, 0, "Approaching bus at Peri must wait until turning bus clears");

    // Fleet plan assigns the 2 LA PERI buses to opposite deterministic routes
    const fleet = buildRoamingFleetPlan(graph, DEFAULT_TOTAL_VEHICLES, 40812);
    const buses = fleet.filter((v) => v.isBus);
    assert.equal(buses.length, 2);
    assert.equal(buses[0].routeDirection, "clockwise");
    assert.equal(buses[1].routeDirection, "counterClockwise");
    assert.ok(Array.isArray(buses[0].routeEdges) && buses[0].routeEdges.length >= 10);
    assert.ok(Array.isArray(buses[1].routeEdges) && buses[1].routeEdges.length >= 10);

    // Verify all 7 audited bus stops (including Parque Okayama on Vía 207, Bosque Tres on Av. 60, and Parque Arpoza on Bulevar Norte; av66_okayama excluded)
    assert.equal(LA_PERI_BUS_STOPS.length, 7);
    assert.equal(LA_PERI_BUS_STOPS.some((s) => s.streetId === "av66_okayama" || s.id === "okayama_av66"), false);
    const validatedStops = filterValidBusStops(LA_PERI_BUS_STOPS, graph);
    assert.equal(validatedStops.length, LA_PERI_BUS_STOPS.length, "All active LA PERI stops must pass spacing & junction clearance guard");
    for (let i = 0; i < LA_PERI_BUS_STOPS.length; i++) {
      for (let j = i + 1; j < LA_PERI_BUS_STOPS.length; j++) {
        const d = Math.hypot(
          LA_PERI_BUS_STOPS[i].x - LA_PERI_BUS_STOPS[j].x,
          LA_PERI_BUS_STOPS[i].z - LA_PERI_BUS_STOPS[j].z
        );
        assert.ok(
          d >= BUS_STOP_MIN_SPACING,
          `Stops ${LA_PERI_BUS_STOPS[i].id} and ${LA_PERI_BUS_STOPS[j].id} too close (${d.toFixed(2)} < ${BUS_STOP_MIN_SPACING})`
        );
      }
    }
    const periStop = LA_PERI_BUS_STOPS.find((s) => s.id === "peri_r207");
    assert.ok(periStop && Math.hypot(periStop.x, periStop.z) <= 19.2, "Parada La Peri must sit inside playable radius");
    assert.ok(BUS_STOP_MIN_JUNCTION_CLEARANCE >= 1.0);
    // Turn-zone guard blocks stopping inside an intersection
    const inTurnZone = evaluateBusStopControl(
      { x: periStop.x - 0.5, z: periStop.z - 0.1, rotY: 0 },
      periStop.streetId,
      1.34,
      { activeStopId: null, dwellTimer: 0, cooldowns: {} },
      0.05,
      LA_PERI_BUS_STOPS,
      { distToIntersection: 0.3, distFromIntersection: 1.5 }
    );
    assert.equal(inTurnZone.atStop, false, "Bus must not stop inside intersection turn zone");
    assert.equal(inTurnZone.curbPullOffset, 0);

    for (const stop of LA_PERI_BUS_STOPS) {
      const state = { activeStopId: null, dwellTimer: 0, cooldowns: {} };
      // Approaching from 0.8u behind along +Z (facing north-south)
      const approach = evaluateBusStopControl(
        { x: stop.x - 0.5, z: stop.z - 0.8, rotY: 0 },
        stop.streetId,
        1.34,
        state,
        0.05
      );
      assert.equal(approach.approachingStop, true, `Bus should decelerate approaching ${stop.id}`);
      assert.ok(approach.targetSpeed < 1.34 && approach.targetSpeed > 0);
      assert.ok(approach.curbPullOffset > 0 && approach.curbPullOffset <= BUS_STOP_CURB_PULL_OFFSET);

      // Arriving beside the shelter triggers dwell stop with full curb pull-in offset
      const arrive = evaluateBusStopControl(
        { x: stop.x - 0.5, z: stop.z - 0.1, rotY: 0 },
        stop.streetId,
        1.34,
        state,
        0.05
      );
      assert.equal(arrive.atStop, true, `Bus should pause at ${stop.id}`);
      assert.equal(arrive.targetSpeed, 0);
      assert.equal(arrive.curbPullOffset, BUS_STOP_CURB_PULL_OFFSET);

      // After BUS_STOP_DWELL_S elapses, bus resumes with cooldown active
      evaluateBusStopControl(
        { x: stop.x - 0.5, z: stop.z - 0.1, rotY: 0 },
        stop.streetId,
        1.34,
        state,
        BUS_STOP_DWELL_S + 0.1
      );
      const resume = evaluateBusStopControl(
        { x: stop.x - 0.5, z: stop.z - 0.1, rotY: 0 },
        stop.streetId,
        1.34,
        state,
        0.05
      );
      assert.equal(resume.atStop, false, `Bus should resume after dwell at ${stop.id}`);
      assert.equal(resume.targetSpeed, 1.34);
    }
  });

  it("Fase T2: boards/alights LA PERI only at stops, disables bike, enforces safe sidewalk alighting, and dismounts/blocks in minigames", () => {
    const periStop = LA_PERI_BUS_STOPS.find((s) => s.id === "peri_r207");
    const bus = {
      id: 0,
      isBus: true,
      kind: "bus",
      posX: periStop.x + 0.55,
      posZ: periStop.z,
      rotY: 0,
      curSpeed: 0,
      busStopState: { activeStopId: periStop.id, dwellTimer: 1.8, cooldowns: {} },
    };

    // Boardable at stop when bus is stopped and player is nearby
    const boardable = findBoardableLaPeriBus([bus], { x: periStop.x, z: periStop.z });
    assert.ok(boardable && boardable.stop.id === periStop.id);

    // Blocked when inMinigameArena is true
    assert.equal(findBoardableLaPeriBus([bus], { x: periStop.x, z: periStop.z }, { inMinigameArena: true }), null);

    // Boarding transition disables Bici Scout
    const boardRes = resolveLaPeriRideTransition({
      ridingBusId: null,
      action: "toggle",
      inMinigameArena: false,
      boardable,
    });
    assert.equal(boardRes.boarded, true);
    assert.equal(boardRes.disableBike, true);
    assert.equal(boardRes.ridingBusId, 0);

    // Cannot manually alight while bus is cruising between stops
    const movingBus = { ...bus, curSpeed: 1.32, busStopState: { dwellTimer: 0 } };
    const movingAlight = canAlightLaPeriBus(movingBus, { inMinigameArena: false });
    assert.equal(movingAlight.allowed, false);
    const stayRes = resolveLaPeriRideTransition({
      ridingBusId: 0,
      action: "toggle",
      inMinigameArena: false,
      alightCheck: movingAlight,
    });
    assert.equal(stayRes.dismounted, false);
    assert.equal(stayRes.reason, "bus_in_motion");

    // Entering a minigame forces automatic dismount
    const mgRes = resolveLaPeriRideTransition({
      ridingBusId: 0,
      action: "toggle",
      inMinigameArena: true,
    });
    assert.equal(mgRes.dismounted, true);
    assert.equal(mgRes.ridingBusId, null);
    assert.equal(mgRes.reason, "minigame_dismount");

    // Safe sidewalk alighting across all 5 shelters: never on water, boulevard median, or vehicle OBB
    for (const stop of LA_PERI_BUS_STOPS) {
      const stoppedBus = {
        id: 1,
        isBus: true,
        kind: "bus",
        posX: stop.x + (stop.streetId === "bulevar_c39" ? -0.45 : 0.45),
        posZ: stop.z,
        rotY: 0,
        curSpeed: 0,
        busStopState: { activeStopId: stop.id, dwellTimer: 2.0, cooldowns: {} },
      };
      const spot = resolveSafeBusAlightPosition(stoppedBus, {
        stop,
        trafficVehicles: [stoppedBus],
        isWalkable: () => true,
        isRoad: (x, z) => Math.hypot(x - stoppedBus.posX, z - stoppedBus.posZ) < 0.32,
      });
      assert.equal(spot.safe, true, `Expected safe alight spot at ${stop.id}`);
      assert.equal(isInTiribiWaterwayBlocked(spot.x, spot.z, 0.10), false, `Alight spot at ${stop.id} must not be in water`);
      assert.equal(isInBoulevardMedian(spot.x, spot.z, 0.08), false, `Alight spot at ${stop.id} must not be on boulevard median`);
      const dims = getVehicleColliderDimensions("bus");
      const obbHit = resolvePlayerVehicleCollision(spot.x, spot.z, 0.06, [
        { x: stoppedBus.posX, z: stoppedBus.posZ, yaw: 0, halfW: dims.halfW, halfL: dims.halfL, kind: "bus" },
      ]);
      assert.equal(obbHit.collided, false, `Alight spot at ${stop.id} must not overlap bus OBB`);
    }
  });

  it("Limpieza Vial: enforces !isStrictAsphalt & full-radius curb clearance for planters, centers Bulevar C. 39 LA PERI shelters, and builds Diorama signs", () => {
    // 1) isPlanterSpotSafe rejects asphalt, narrow sidewalks, corners/turning radii, zebras, and bus stops
    const isRoad = (_x, z) => Math.abs(z) <= 0.245;
    const isObst = (_x, z) => z >= 0.90;
    const isPark = () => false;
    const getGroundY = () => 1.15;
    const curbSdf = (_x, z) => Math.abs(z) - 0.245;

    assert.equal(
      isPlanterSpotSafe(isRoad, isObst, isPark, getGroundY, 5.0, 0.20, { sampleCurbSignedDist: curbSdf }),
      false,
      "Planter on asphalt must be rejected"
    );
    assert.equal(
      isPlanterSpotSafe(isRoad, isObst, isPark, getGroundY, 5.0, 0.34, { sampleCurbSignedDist: curbSdf }),
      false,
      "Planter overlapping curb within 0.14 margin / 0.175 radius must be rejected"
    );
    assert.equal(
      isPlanterSpotSafe(isRoad, isObst, isPark, getGroundY, 5.0, 0.56, {
        rotY: Math.PI * 0.5,
        sampleCurbSignedDist: curbSdf,
        isZebraFn: () => true,
      }),
      false,
      "Planter on zebra crosswalk must be rejected"
    );
    // Cross street at x=5.45 (corner/turning radius) rejects planter at x=5.0
    const isRoadWithCorner = (x, z) => Math.abs(z) <= 0.245 || Math.abs(x - 5.45) <= 0.245;
    assert.equal(
      isPlanterSpotSafe(isRoadWithCorner, isObst, isPark, getGroundY, 5.0, 0.56, {
        rotY: Math.PI * 0.5,
        sampleCurbSignedDist: (x, z) => Math.min(Math.abs(z), Math.abs(x - 5.45)) - 0.245,
      }),
      false,
      "Planter near corner/turning radius must be rejected"
    );
    assert.equal(
      isPlanterSpotSafe(isRoad, isObst, isPark, getGroundY, 5.0, 0.56, {
        rotY: Math.PI * 0.5,
        sampleCurbSignedDist: curbSdf,
      }),
      true,
      "Planter cleanly centered on wide mid-block sidewalk must be accepted"
    );

    // 2) populateStreetDetails synchronizes Bulevar C. 39 shelters with LA_PERI_BUS_STOPS and keeps all planters off asphalt
    const res = 256;
    const roadGrid = new Uint8Array(res * res);
    const parkGrid = new Uint8Array(res * res);
    const obstacleGrid = new Uint8Array(res * res);
    const mapCenter = { x: 0, y: 0, z: 0 };
    const mapSize = { x: 42, y: 4, z: 42 };
    const worldToNavGrid = (wx, wz) => ({
      gx: Math.round(((wx - (mapCenter.x - mapSize.x * 0.5)) / mapSize.x) * (res - 1)),
      gz: Math.round(((wz - (mapCenter.z - mapSize.z * 0.5)) / mapSize.z) * (res - 1)),
    });
    // Mark a horizontal residential street at z=5.0 (x in [-8, -2]) as road
    for (let gz = 0; gz < res; gz++) {
      const wz = -21 + (gz / (res - 1)) * 42;
      for (let gx = 0; gx < res; gx++) {
        const wx = -21 + (gx / (res - 1)) * 42;
        if (wx >= -8 && wx <= -2 && Math.abs(wz - 5.0) <= 0.25) {
          roadGrid[gz * res + gx] = 1;
        }
      }
    }
    const sampleCurbSignedDist = (wx, wz) => {
      if (wx >= -8.5 && wx <= -1.5 && Math.abs(wz - 5.0) < 1.2) {
        return Math.abs(wz - 5.0) - 0.25;
      }
      return 0.30;
    };
    const pts = [{ x: -7.5, z: 5.0 }, { x: -2.5, z: 5.0 }];
    const lane = { pts, cum: [0, 5.0], totalLen: 5.0, isMain: false };
    const { streetDetailsGroup } = populateStreetDetails({
      trafficLanes: [lane],
      mapCenter,
      mapRadius: 21,
      roadGrid,
      parkGrid,
      obstacleGrid,
      worldToNavGrid,
      isInAnyPark: () => false,
      getWalkableGroundY: () => 1.15,
      sampleCurbSignedDist,
    });

    const streetDetailStops = LA_PERI_BUS_STOPS.filter(
      (s) => s.id !== "saucitos_av68" && s.id !== "peri_r207"
    );
    const shelters = streetDetailsGroup.userData.placedShelters || [];
    assert.equal(shelters.length, streetDetailStops.length, "All Bulevar, Okayama (Vía 207) & Av. 60 LA PERI shelters must be placed on sidewalks");
    for (const stop of streetDetailStops) {
      const sh = shelters.find((s) => s.id === stop.id);
      assert.ok(sh, `Shelter ${stop.id} must be placed`);
      assert.ok(
        Math.hypot(sh.x - stop.x, sh.z - stop.z) <= 0.14,
        `Shelter ${stop.id} must be centered at LA_PERI_BUS_STOPS (${stop.x}, ${stop.z}), got (${sh.x}, ${sh.z})`
      );
      const { gx: sgx, gz: sgz } = worldToNavGrid(sh.x, sh.z);
      assert.equal(roadGrid[sgz * res + sgx], 0, `Shelter ${stop.id} must sit strictly on sidewalk, never on asphalt`);
      const sign = streetDetailsGroup.getObjectByName(`laPeriShelterSign_${stop.id}`);
      assert.ok(sign, `Shelter ${stop.id} must include a centered PARADA LA PERI sign`);
    }

    const planters = streetDetailsGroup.userData.placedPlanters || [];
    for (const pl of planters) {
      const { gx, gz } = worldToNavGrid(pl.x, pl.z);
      assert.equal(roadGrid[gz * res + gx], 0, `Planter at (${pl.x.toFixed(2)}, ${pl.z.toFixed(2)}) must never sit on asphalt`);
      assert.ok(
        sampleCurbSignedDist(pl.x, pl.z) >= 0.14 - 1e-6,
        `Planter at (${pl.x.toFixed(2)}, ${pl.z.toFixed(2)}) must respect curb margin`
      );
    }
  });

  it("keeps all LA PERI turn arcs at Bulevar C. 39 intersections and both 180° U-turns outside isInBoulevardMedian and inside asphalt", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    const { clockwise, counterClockwise } = buildLaPeriRoutes(graph);
    const busDims = getVehicleColliderDimensions("bus");
    const medianPad = busDims.halfW + 0.04;

    // Realistic asphalt curb SDF covering Bulevar C. 39, Av. 60, Av. 68, and Ruta 207
    const asphaltCurbSdf = (x, z) => {
      const dBlvd = z >= -20.2 && z <= BOULEVARD_END_Z + 0.45
        ? Math.abs(x - getBoulevardCenterX(z)) - 0.64
        : Infinity;
      const dAv60 = x >= 0.6 && x <= 18.8
        ? Math.abs(z - getAv60EastCenterZ(x)) - 0.245
        : Infinity;
      const dAv68 = x >= -1.8 && x <= 8.2
        ? Math.abs(z - getAv68CenterZ(x)) - 0.245
        : Infinity;
      const dR207 = z >= -8.0 && z <= 18.5
        ? Math.abs(x - getRuta207SectorCenterX(z)) - RUTA_207_HALF_WIDTH
        : Infinity;
      return Math.min(dBlvd, dAv60, dAv68, dR207);
    };

    // Build runtime-equivalent boulevard median segments broken cleanly at cross-streets
    const isCrossStreetAtBoulevard = (bx, wz) =>
      Math.abs(wz - getAv56NeCenterZ(bx)) <= 0.245 ||
      Math.abs(wz - getAv58NeCenterZ(bx)) <= 0.245 ||
      Math.abs(wz - getAv58ANeCenterZ(bx)) <= 0.245 ||
      Math.abs(wz - getAv60EastCenterZ(bx)) <= 0.245 ||
      Math.abs(wz - getAv66EastCenterZ(bx)) <= 0.245 ||
      Math.abs(wz - getAv68CenterZ(bx)) <= 0.245;
    const runtimeSegments = computeBoulevardMedianSegments(isCrossStreetAtBoulevard, BOULEVARD_MEDIAN_CONFIG);

    try {
      setBoulevardMedianSegments(runtimeSegments);

      let checkedBlvdIntersections = 0;
      let checkedUTurns = 0;

      for (const route of [clockwise, counterClockwise]) {
        for (let i = 0; i < route.length; i++) {
          const cur = route[i];
          const next = route[(i + 1) % route.length];
          const node = graph.nodes[cur.to];
          const dot = cur.endDir.x * next.startDir.x + cur.endDir.z * next.startDir.z;
          const isStraight = cur.streetId === next.streetId && dot > 0.7;
          if (isStraight) continue;

          const isUturn = cur.streetId === next.streetId && cur.from === next.to;
          const isBlvdIntersection = !isUturn && (cur.streetId === "bulevar_c39" || next.streetId === "bulevar_c39");
          if (!isUturn && !isBlvdIntersection) continue;

          const arc = buildTurnTransitionPoints(cur, next, node, 14, asphaltCurbSdf, { kind: "bus" });
          assert.ok(arc.length >= 12, `Expected >= 12 points on ${cur.streetId}->${next.streetId}`);

          for (let k = 0; k < arc.length; k++) {
            const p = arc[k];
            assert.equal(
              isInBoulevardMedian(p.x, p.z, medianPad),
              false,
              `LA PERI ${cur.streetId}->${next.streetId} (isUturn=${isUturn}) point ${k} (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) entered boulevard median (pad=${medianPad.toFixed(3)})`
            );
            const curbD = asphaltCurbSdf(p.x, p.z);
            assert.ok(
              curbD <= -busDims.halfW + 0.005,
              `LA PERI ${cur.streetId}->${next.streetId} (isUturn=${isUturn}) point ${k} (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) left asphalt (curbD=${curbD.toFixed(3)})`
            );
          }

          if (isUturn) checkedUTurns++;
          if (isBlvdIntersection) checkedBlvdIntersections++;
        }
      }

      assert.equal(checkedUTurns, 4, "Expected 4 total LA PERI 180° U-turns (Bulevar North + Peri South, CW + CCW)");
      assert.ok(checkedBlvdIntersections >= 4, `Expected >= 4 Bulevar C. 39 LA PERI intersections, got ${checkedBlvdIntersections}`);

      // Also verify both 180° U-turns clear isInBoulevardMedian even under default (unbroken north) median segments
      resetBoulevardMedianSegments();
      for (const route of [clockwise, counterClockwise]) {
        for (let i = 0; i < route.length; i++) {
          const cur = route[i];
          const next = route[(i + 1) % route.length];
          if (!(cur.streetId === next.streetId && cur.from === next.to)) continue;
          const node = graph.nodes[cur.to];
          const arc = buildTurnTransitionPoints(cur, next, node, 14, asphaltCurbSdf, { kind: "bus" });
          for (let k = 0; k < arc.length; k++) {
            assert.equal(
              isInBoulevardMedian(arc[k].x, arc[k].z, medianPad),
              false,
              `Default-median U-turn on ${cur.streetId} hit boulevard median at pt ${k}`
            );
          }
        }
      }
    } finally {
      resetBoulevardMedianSegments();
    }
  });

  it("brakes cars behind or crossing a LA PERI bus (halfL ≈ 0.358) before OBBs overlap and forbids ghosting through the bus", () => {
    const busDims = getVehicleColliderDimensions("bus");
    const sedanDims = getVehicleColliderDimensions("sedan");
    assert.ok(Math.abs(busDims.halfL - 0.358) < 0.005, `Expected bus halfL ≈ 0.358, got ${busDims.halfL}`);

    const makeObb = (v, dims) => ({
      x: v.posX,
      z: v.posZ,
      fwdX: Math.sin(v.rotY),
      fwdZ: Math.cos(v.rotY),
      rightX: Math.cos(v.rotY),
      rightZ: -Math.sin(v.rotY),
      halfL: dims.halfL,
      halfW: dims.halfW,
    });

    // 1) Sedan following directly behind a bus stopped at a bus stop (even with stuckTimer & releaseTimer active)
    const stoppedBus = {
      id: 0, posX: 0, posZ: 0.65, rotY: 0, curSpeed: 0, kind: "bus", tier: 2,
      inTurn: false, atBusStop: true, inIntersection: false, stuckTimer: 0, releaseTimer: 0,
    };
    const followingCar = {
      id: 1, posX: 0, posZ: 0.0, rotY: 0, curSpeed: 1.2, kind: "sedan", tier: 2,
      inTurn: false, inIntersection: false, stuckTimer: 5.0, releaseTimer: 1.0,
    };
    assert.equal(testObbOverlap2D(makeObb(followingCar, sedanDims), makeObb(stoppedBus, busDims)), false);
    const followCheck = computeVehicleTargetSpeed(
      1,
      [stoppedBus, followingCar],
      { x: followingCar.posX, z: followingCar.posZ, rotY: followingCar.rotY },
      1.35,
      { kind: "sedan", tier: 2, id: 1, stuckTimer: 5.0, releaseTimer: 1.0 }
    );
    assert.equal(followCheck.targetSpeed, 0, "Car behind stopped bus must brake to 0 and never ghost through it");
    assert.equal(followCheck.imminentCollision, true);

    // 2) Sedan crossing perpendicular toward the flank/tail of a turning bus (rotated 90° across car's lane)
    const turningBus = {
      id: 0, posX: -0.22, posZ: 0.36, rotY: Math.PI * 0.5, curSpeed: 0.55, kind: "bus", tier: 2,
      inTurn: true, inIntersection: true, stuckTimer: 0, releaseTimer: 0,
    };
    const crossingCar = {
      id: 1, posX: 0.0, posZ: 0.0, rotY: 0, curSpeed: 1.15, kind: "sedan", tier: 2,
      inTurn: false, inIntersection: true, stuckTimer: 4.5, releaseTimer: 1.2,
    };
    assert.equal(testObbOverlap2D(makeObb(crossingCar, sedanDims), makeObb(turningBus, busDims)), false);
    const crossCheck = computeVehicleTargetSpeed(
      1,
      [turningBus, crossingCar],
      { x: crossingCar.posX, z: crossingCar.posZ, rotY: crossingCar.rotY },
      1.35,
      { kind: "sedan", tier: 2, id: 1, inIntersection: true, stuckTimer: 4.5, releaseTimer: 1.2 }
    );
    assert.equal(crossCheck.targetSpeed, 0, "Car approaching turning bus flank must brake to 0 even with releaseTimer");
    assert.equal(crossCheck.imminentCollision, true);

    // 3) Closed-loop braking simulation: car cruising at 1.35 u/s toward stopped bus stops with zero OBB overlap
    const simCar = {
      id: 1, posX: 0, posZ: -1.1, rotY: 0, curSpeed: 1.35, kind: "sedan", tier: 2,
      inTurn: false, inIntersection: false, stuckTimer: 0, releaseTimer: 0,
    };
    const simBus = {
      id: 0, posX: 0, posZ: 0.5, rotY: 0, curSpeed: 0, kind: "bus", tier: 2,
      inTurn: false, atBusStop: true, inIntersection: false, stuckTimer: 0, releaseTimer: 0,
    };
    const dt = 0.05;
    for (let step = 0; step < 80; step++) {
      const check = computeVehicleTargetSpeed(
        1,
        [simBus, simCar],
        { x: simCar.posX, z: simCar.posZ, rotY: simCar.rotY },
        1.35,
        { kind: "sedan", tier: 2, id: 1, stuckTimer: simCar.stuckTimer, releaseTimer: simCar.releaseTimer }
      );
      if (check.imminentCollision && check.targetSpeed === 0) {
        simCar.curSpeed = 0;
        simCar.stuckTimer = 0;
        simCar.releaseTimer = 0;
      } else {
        const rate = check.targetSpeed < simCar.curSpeed ? 11.0 : 2.8;
        simCar.curSpeed = Math.max(0, simCar.curSpeed + (check.targetSpeed - simCar.curSpeed) * Math.min(1, dt * rate));
      }
      simCar.posZ += simCar.curSpeed * dt;
      assert.equal(
        testObbOverlap2D(makeObb(simCar, sedanDims), makeObb(simBus, busDims)),
        false,
        `Sedan OBB overlapped bus OBB at step ${step} (carZ=${simCar.posZ.toFixed(3)}, busZ=${simBus.posZ.toFixed(3)})`
      );
    }
    assert.equal(simCar.curSpeed, 0, "Sedan should come to a complete stop behind stopped bus");
    assert.ok(
      simBus.posZ - simCar.posZ > sedanDims.halfL + busDims.halfL + 0.05,
      "Sedan must maintain positive bumper-to-bumper clearance behind bus"
    );
  });

  it("resolves mutual imminentCollision deadlock between LA PERI and another vehicle deterministically without freezing", () => {
    // 1) Priority order: LA PERI beats a same-level sedan (even when sedan has a lower id),
    //    and a vehicle already inTurn / inIntersection clears before one approaching.
    const busSnap = {
      id: 9, posX: 0.0, posZ: -0.22, rotY: 0, curSpeed: 0.0, kind: "bus", isBus: true, tier: 2,
      inTurn: false, inIntersection: true, distToIntersection: 0, stuckTimer: 2.3, releaseTimer: 0,
      atBusStop: false, blockedByPlayer: false,
    };
    const sedanSnap = {
      id: 1, posX: -0.24, posZ: 0.02, rotY: Math.PI * 0.5, curSpeed: 0.0, kind: "sedan", isBus: false, tier: 2,
      inTurn: false, inIntersection: true, distToIntersection: 0, stuckTimer: 2.3, releaseTimer: 0,
      atBusStop: false, blockedByPlayer: false,
    };
    assert.ok(
      compareVehiclePriority(busSnap, sedanSnap) < 0,
      "LA PERI must have strictly higher priority than a same-level sedan"
    );

    const busDl = evaluateMutualImminentDeadlock(0, [busSnap, sedanSnap]);
    const sedanDl = evaluateMutualImminentDeadlock(1, [busSnap, sedanSnap]);
    assert.equal(busDl.isDeadlockLeader, true, "LA PERI must be selected as the unique deadlock leader");
    assert.equal(sedanDl.isDeadlockLeader, false, "Conflicting sedan must wait still while LA PERI evacuates");

    // 2) Closed-loop simulation with mutual imminentCollision active (nose-to-nose LA PERI vs sedan):
    //    both start halted with imminentCollision = true, accumulate stuckTimer past 2.2s,
    //    then ONLY LA PERI receives releaseTimer and physically evacuates while sedan stays stopped.
    const simVehicles = [
      {
        id: 9, posX: -0.22, posZ: 0.36, rotY: Math.PI * 0.5, curSpeed: 0.0, kind: "bus", isBus: true, tier: 2,
        inTurn: false, inIntersection: true, distToIntersection: 0, stuckTimer: 0, releaseTimer: 0,
        atBusStop: false, blockedByPlayer: false, cruise: 1.25,
      },
      {
        id: 1, posX: 0.22, posZ: 0.36, rotY: -Math.PI * 0.5, curSpeed: 0.0, kind: "sedan", isBus: false, tier: 2,
        inTurn: false, inIntersection: true, distToIntersection: 0, stuckTimer: 0, releaseTimer: 0,
        atBusStop: false, blockedByPlayer: false, cruise: 1.2,
      },
    ];
    const dt = 0.05;
    let busGotRelease = false;
    let sedanGotRelease = false;
    let step0Checks = null;
    for (let step = 0; step < 100; step++) {
      const snap = simVehicles.map((v) => ({ ...v }));
      const checks = simVehicles.map((v, idx) =>
        computeVehicleTargetSpeed(idx, snap, { x: v.posX, z: v.posZ, rotY: v.rotY }, v.cruise, {
          kind: v.kind, tier: v.tier, id: v.id, inTurn: v.inTurn, inIntersection: v.inIntersection,
          distToIntersection: v.distToIntersection, stuckTimer: v.stuckTimer, releaseTimer: v.releaseTimer,
        })
      );
      if (step === 0) step0Checks = checks;
      for (let i = 0; i < simVehicles.length; i++) {
        const v = simVehicles[i];
        const sc = checks[i];
        // Simulate imminentCollision active while both vehicles are tightly nose-to-nose (< 0.52 u)
        const distBetween = Math.hypot(
          simVehicles[0].posX - simVehicles[1].posX,
          simVehicles[0].posZ - simVehicles[1].posZ
        );
        const effImminent = sc.imminentCollision || (distBetween < 0.52);
        let targetSpeed = effImminent && v.releaseTimer <= 0 ? 0 : sc.targetSpeed;
        let evac = false;
        if (v.releaseTimer > 0) {
          v.releaseTimer = Math.max(0, v.releaseTimer - dt);
          v.stuckTimer = 0;
          if (effImminent) {
            evac = true;
            targetSpeed = Math.max(targetSpeed, 0.72);
          }
        } else if (effImminent && v.curSpeed < 0.08) {
          v.stuckTimer += dt;
          if (v.stuckTimer >= IMMINENT_DEADLOCK_THRESHOLD) {
            const dl = evaluateMutualImminentDeadlock(i, snap);
            if (dl.isDeadlockLeader) {
              v.releaseTimer = Math.max(STUCK_RELEASE_WINDOW, 2.6);
              v.stuckTimer = 0;
              evac = true;
              targetSpeed = Math.max(targetSpeed, 0.72);
              if (i === 0) busGotRelease = true;
              else sedanGotRelease = true;
            }
          }
        }
        if (effImminent && targetSpeed === 0 && !evac) {
          v.curSpeed = 0;
        } else {
          const a = computeIdmAcceleration(v.curSpeed, targetSpeed, evac ? null : (sc.leadObstacle || null), { kind: v.kind });
          v.curSpeed = Math.max(0, Math.min(targetSpeed, v.curSpeed + a * dt));
        }
        v.posX += Math.sin(v.rotY) * v.curSpeed * dt;
        v.posZ += Math.cos(v.rotY) * v.curSpeed * dt;
      }
    }
    assert.ok(
      step0Checks[0].targetSpeed === 0 &&
        step0Checks[1].targetSpeed === 0 &&
        step0Checks[0].blockedByVehicle &&
        step0Checks[1].blockedByVehicle,
      `Scenario must start in a genuine mutual standoff, got step0=${JSON.stringify(step0Checks)}`
    );
    assert.equal(busGotRelease, true, "LA PERI should receive the evacuation release window");
    assert.equal(sedanGotRelease, false, "Sedan must not simultaneously trigger release while LA PERI clears");
    assert.ok(simVehicles[0].posX > 0.6, `LA PERI should have cleared the crossing, got x=${simVehicles[0].posX.toFixed(2)}`);
  });

  it("restricts trucks strictly to commercial/allowed arterial edges (tier <= 2 & allowTruck !== false)", () => {
    const graph = buildConnectedRoadGraph({ mapCenter: { x: 0, z: 0 }, maxR: 19.6 });
    const startEdge = graph.edges.find(
      (e) => e.streetId === "bulevar_c39" && e.allowTruck !== false && e.tier <= 2
    );
    assert.ok(startEdge, "Expected commercial arterial starting edge on Bulevar C. 39");

    let cur = startEdge;
    let seed = 1337;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const visitedStreets = new Set();
    for (let step = 0; step < 80; step++) {
      const next = pickNextEdge(graph, cur, { isBus: false, kind: "truck", rng });
      assert.ok(next, `Truck should always find a valid outgoing edge from ${cur.streetId}`);
      assert.notEqual(next.allowTruck, false, `Truck picked disallowed edge on ${next.streetId}`);
      assert.ok(next.tier <= 2, `Truck entered non-commercial tier-${next.tier} street ${next.streetId}`);
      assert.equal(LOS_DORADOS_STREET_IDS.includes(next.streetId), false, "Truck must never enter Los Dorados");
      visitedStreets.add(next.streetId);
      cur = next;
    }
    assert.ok(visitedStreets.size >= 2, "Truck should circulate across commercial arterial corridors");
  });

  it("weights moto courier routing alternately toward commercial arterials (to_commerce) and residential streets (to_home)", () => {
    const mockGraph = {
      nodes: [
        { id: 0, x: 0, z: 0, outEdges: [1, 2], inEdges: [0] },
        { id: 1, x: 0, z: 2, outEdges: [], inEdges: [] },
        { id: 2, x: 2, z: 0, outEdges: [], inEdges: [] },
        { id: 3, x: -2, z: 0, outEdges: [], inEdges: [] },
      ],
      edges: [
        {
          id: 0, streetId: "av66_east", direction: "fwd", from: 1, to: 0, tier: 2, weight: 1,
          allowBus: true, allowTruck: true, endDir: { x: 0, z: -1 }, startDir: { x: 0, z: -1 },
        },
        {
          id: 1, streetId: "ruta_207", direction: "fwd", from: 0, to: 2, tier: 1, weight: 1,
          allowBus: true, allowTruck: true, endDir: { x: 1, z: 0 }, startDir: { x: 1, z: 0 },
        },
        {
          id: 2, streetId: "calle_dorados_1", direction: "fwd", from: 0, to: 3, tier: 4, weight: 1,
          allowBus: false, allowTruck: false, endDir: { x: -1, z: 0 }, startDir: { x: -1, z: 0 },
        },
      ],
    };

    const current = mockGraph.edges[0];
    let commercePicksInCommercePhase = 0;
    let homePicksInHomePhase = 0;
    const samples = 40;
    for (let i = 0; i < samples; i++) {
      const r = (i + 0.5) / samples;
      const eComm = pickNextEdge(mockGraph, current, {
        kind: "moto",
        deliveryPhase: "to_commerce",
        rng: () => r,
      });
      if (eComm.tier <= 2) commercePicksInCommercePhase++;

      const eHome = pickNextEdge(mockGraph, current, {
        kind: "moto",
        deliveryPhase: "to_home",
        rng: () => r,
      });
      if (eHome.tier === 4) homePicksInHomePhase++;
    }

    assert.ok(
      commercePicksInCommercePhase >= Math.floor(samples * 0.75),
      `Expected moto in to_commerce phase to strongly prefer tier <= 2, got ${commercePicksInCommercePhase}/${samples}`
    );
    assert.ok(
      homePicksInHomePhase >= Math.floor(samples * 0.70),
      `Expected moto in to_home phase to strongly prefer tier === 4 residential, got ${homePicksInHomePhase}/${samples}`
    );
  });
});
