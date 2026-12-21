import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BOULEVARD_SIDEWALK_OFFSET,
  BOT_COLLISION_RADIUS,
  NEIGHBORHOOD_WALKER_BASE_SCALE,
  PEDESTRIAN_BOULEVARD_HALF_WIDTH,
  isInSidewalkFreeRuta207Stretch,
  isSafePedestrianPoint,
  snapToSafePedestrian,
  extractSafeSidewalkSegments,
  buildCandidateSidewalkCorridors,
  buildPedestrianProfile,
  buildVerifiedSidewalkRoutes,
  resolvePlayerBotCollision,
  sampleWalkerPose,
  reverseWalkerDirection,
  advanceWalkerOnRoute,
} from "../src/world/pedestrians.js";
import { AVATAR_SCALE } from "../src/config/constants.js";
import {
  getBoulevardCenterX,
  getRuta207SectorCenterX,
  RUTA_207_HALF_WIDTH,
  isInDiag66MedianIsland,
  isInRuta207WestMaleza,
} from "../src/world/geometry.js";
import { createSeededRng } from "../src/world/geometry.js";

function makeGridCtx({ mapRadius = 21, roadFn = null, obstacleFn = null, curbFn = null } = {}) {
  const navRes = 256;
  const mapSize = { x: 42, z: 42 };
  const mapCenter = { x: 0, z: 0 };
  const roadGrid = new Uint8Array(navRes * navRes);
  const obstacleGrid = new Uint8Array(navRes * navRes);

  for (let gz = 0; gz < navRes; gz++) {
    const wz = mapCenter.z - mapSize.z * 0.5 + (gz / (navRes - 1)) * mapSize.z;
    for (let gx = 0; gx < navRes; gx++) {
      const wx = mapCenter.x - mapSize.x * 0.5 + (gx / (navRes - 1)) * mapSize.x;
      if (roadFn && roadFn(wx, wz)) roadGrid[gz * navRes + gx] = 1;
      if (obstacleFn && obstacleFn(wx, wz)) obstacleGrid[gz * navRes + gx] = 1;
    }
  }
  return {
    navData: {
      navRes,
      mapSize,
      mapCenter,
      mapRadius,
      roadGrid,
      obstacleGrid,
      sampleCurbSignedDist: curbFn,
    },
    sampleCurbSignedDist: curbFn,
  };
}

describe("Sidewalk-only pedestrian validator", () => {
  it("keeps Bulevar C. 39 sidewalk offset strictly outside asphalt (0.64)", () => {
    assert.ok(BOULEVARD_SIDEWALK_OFFSET > PEDESTRIAN_BOULEVARD_HALF_WIDTH + 0.08);
    assert.equal(BOULEVARD_SIDEWALK_OFFSET, 0.75);
  });

  it("rejects asphalt streets and accepts concrete sidewalks", () => {
    const ctx = makeGridCtx({
      roadFn: (wx) => Math.abs(wx - getBoulevardCenterX(0)) < 0.64,
      curbFn: (wx) => Math.abs(wx - getBoulevardCenterX(0)) - 0.64,
    });
    // Old buggy ±0.55 pedestrian path MUST be rejected
    assert.equal(isSafePedestrianPoint(getBoulevardCenterX(0) - 0.55, 0, ctx), false);
    assert.equal(isSafePedestrianPoint(getBoulevardCenterX(0) + 0.55, 0, ctx), false);
    // Exact center of sidewalk (±0.75) MUST be accepted
    assert.equal(isSafePedestrianPoint(getBoulevardCenterX(0) - 0.75, 0, ctx, { requireSidewalkStrip: true }), true);
    assert.equal(isSafePedestrianPoint(getBoulevardCenterX(0) + 0.75, 0, ctx, { requireSidewalkStrip: true }), true);
  });

  it("strictly forbids pedestrians on BOTH sidewalk-free Vía 207 stretches", () => {
    const ctx = makeGridCtx({
      curbFn: () => 0.12, // pretend sidewalk SDF is generous; explicit stretch exclusion must still block!
    });

    // 1) East side of Vía 207 from Diagonal 66 heading south
    const eastZ = 7.8;
    const eastX = getRuta207SectorCenterX(eastZ) + RUTA_207_HALF_WIDTH + 0.18;
    assert.equal(isInDiag66MedianIsland(eastX, eastZ, 0.0), true);
    assert.equal(isInSidewalkFreeRuta207Stretch(eastX, eastZ), true);
    assert.equal(isSafePedestrianPoint(eastX, eastZ, ctx), false);

    // 2) West side of Vía 207 between Av. 66A and Av. 68
    const westZ = 9.0;
    const westX = getRuta207SectorCenterX(westZ) - RUTA_207_HALF_WIDTH - 0.16;
    assert.equal(isInRuta207WestMaleza(westX, westZ, 0.0), true);
    assert.equal(isInSidewalkFreeRuta207Stretch(westX, westZ), true);
    assert.equal(isSafePedestrianPoint(westX, westZ, ctx), false);
  });

  it("rejects solid obstacles", () => {
    const ctx = makeGridCtx({
      obstacleFn: (wx, wz) => Math.abs(wx - 4) < 0.5 && Math.abs(wz - 4) < 0.5,
      curbFn: () => 0.12,
    });
    assert.equal(isSafePedestrianPoint(4, 4, ctx), false);
    assert.equal(isSafePedestrianPoint(5.2, 4, ctx), true);
  });

  it("snaps an off-sidewalk (asphalt) point safely onto the concrete sidewalk", () => {
    const ctx = makeGridCtx({
      roadFn: (wx) => Math.abs(wx - 2.0) < 0.245,
      curbFn: (wx) => Math.abs(wx - 2.0) - 0.245,
    });
    const snapped = snapToSafePedestrian(2.0, 0.0, ctx, 1.5, { preferSidewalk: true });
    assert.ok(snapped !== null);
    assert.equal(isSafePedestrianPoint(snapped.x, snapped.z, ctx, { requireSidewalkStrip: true }), true);
    assert.ok(Math.abs(snapped.x - 2.0) >= 0.245 + 0.045);
  });
});

describe("Contiguous sidewalk segment extraction & neighborhood coverage", () => {
  it("splits sidewalk segments cleanly across cross streets so no point hits asphalt", () => {
    // Street running E-W across z in [-0.25, 0.25]
    const ctx = makeGridCtx({
      roadFn: (_wx, wz) => Math.abs(wz) < 0.25,
      curbFn: (_wx, wz) => Math.abs(wz) - 0.25,
    });
    const line = [
      { x: 3.0, z: -4.0 },
      { x: 3.0, z: 4.0 },
    ];
    const segs = extractSafeSidewalkSegments(line, ctx, { stepLen: 0.16, minSegLen: 0.8 });
    assert.equal(segs.length, 2);
    for (const seg of segs) {
      for (const p of seg) {
        assert.equal(isSafePedestrianPoint(p.x, p.z, ctx), true);
        assert.ok(Math.abs(p.z) >= 0.295);
      }
    }
  });

  it("covers all neighborhood sectors and avoids ±0.55 Bulevar C. 39 asphalt", () => {
    const corridors = buildCandidateSidewalkCorridors();
    const sectors = new Set(corridors.map((c) => c.sector));
    for (const required of ["central", "park", "east", "south", "west", "north"]) {
      assert.equal(sectors.has(required), true, `Missing sector: ${required}`);
    }
    const blvdCorridors = corridors.filter((c) => c.name.startsWith("bulevar_"));
    assert.equal(blvdCorridors.length, 4);
    for (const bc of blvdCorridors) {
      for (const p of bc.pts) {
        const dx = Math.abs(p.x - getBoulevardCenterX(p.z));
        assert.ok(dx >= 0.72, `Boulevard sidewalk corridor ${bc.name} too close to asphalt: ${dx.toFixed(3)}`);
      }
    }
  });

  it("generates diverse citizen archetypes with distinct speeds and scales", () => {
    const rng = createSeededRng(77123);
    const seenTypes = new Set();
    let minSpeed = Infinity;
    let maxSpeed = -Infinity;
    for (let i = 0; i < 60; i++) {
      const p = buildPedestrianProfile(i, rng);
      seenTypes.add(p.archetype);
      minSpeed = Math.min(minSpeed, p.speed);
      maxSpeed = Math.max(maxSpeed, p.speed);
    }
    assert.ok(seenTypes.size >= 6, `Expected >=6 diverse archetypes, got ${seenTypes.size}`);
    assert.ok(maxSpeed > minSpeed * 2.2, "Expected clear speed variety (seniors strolling vs runners jogging)");
  });

  it("assigns walkers across all sectors and advances strictly within verified segments", () => {
    const ctx = makeGridCtx({
      roadFn: (wx, wz) => Math.abs(wx - getBoulevardCenterX(wz)) < 0.64,
      curbFn: (wx, wz) => {
        const dBlvd = Math.abs(wx - getBoulevardCenterX(wz)) - 0.64;
        return dBlvd < 0.35 ? dBlvd : 0.12;
      },
    });
    const routes = buildVerifiedSidewalkRoutes(ctx, 56, 33109);
    assert.ok(routes.length >= 48);
    const usedSectors = new Set(routes.map((r) => r.route.sector));
    for (const s of ["central", "park", "east", "south", "west", "north"]) {
      assert.equal(usedSectors.has(s), true, `No walkers assigned to sector ${s}`);
    }

    // Ping-pong & safety check across 200 simulation steps
    for (let i = 0; i < Math.min(routes.length, 20); i++) {
      const a = routes[i];
      const walker = {
        route: a.route,
        segIdx: a.startSegIdx,
        dir: a.startDir,
        t: a.startT,
        speed: a.profile.speed,
      };
      for (let step = 0; step < 30; step++) {
        const pos = advanceWalkerOnRoute(walker, 0.25);
        assert.equal(
          isSafePedestrianPoint(pos.x, pos.z, ctx),
          true,
          `Walker on ${a.route.id} stepped on unsafe point (${pos.x.toFixed(2)}, ${pos.z.toFixed(2)})`
        );
      }
    }
  });

  it("reverses walkers cleanly in place without teleporting or walking backwards", () => {
    const openRoute = {
      closed: false,
      points: [
        { x: 0, z: 0 },
        { x: 0, z: 1 },
        { x: 0, z: 2 },
        { x: 0, z: 3 },
      ],
    };
    const w = { route: openRoute, segIdx: 1, dir: 1, t: 0.72, speed: 0.3 };
    const before = sampleWalkerPose(w);
    const after = reverseWalkerDirection(w);

    assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 1e-9, "Reversal must NOT jump/teleport!");
    const dirDot = before.dirX * after.dirX + before.dirZ * after.dirZ;
    assert.ok(dirDot < -0.999, `Expected opposite heading after reversal, got dot=${dirDot}`);

    // Step forward after in-place reversal and verify displacement matches forward direction
    const next = advanceWalkerOnRoute(w, 0.4);
    const dx = next.x - after.x;
    const dz = next.z - after.z;
    const stepLen = Math.hypot(dx, dz);
    assert.ok(stepLen > 0.05);
    const moveAlign = (dx * next.dirX + dz * next.dirZ) / stepLen;
    assert.ok(moveAlign > 0.999, `Walker walked backwards after reversal! align=${moveAlign}`);

    // Closed loop reversal also preserves exact position and reverses heading
    const closedRoute = {
      closed: true,
      points: [
        { x: 0, z: 0 },
        { x: 1, z: 0 },
        { x: 1, z: 1 },
        { x: 0, z: 1 },
      ],
    };
    const wc = { route: closedRoute, segIdx: 3, dir: 1, t: 0.4, speed: 0.35 };
    const cBefore = sampleWalkerPose(wc);
    const cAfter = reverseWalkerDirection(wc);
    assert.ok(Math.hypot(cAfter.x - cBefore.x, cAfter.z - cBefore.z) < 1e-9);
    assert.ok(cBefore.dirX * cAfter.dirX + cBefore.dirZ * cAfter.dirZ < -0.999);
  });

  it("matches neighborhood walker height to player AVATAR_SCALE and blocks player-bot overlap with smooth sliding", () => {
    const playerHatH = 1.715 * AVATAR_SCALE;
    const walkerAvgHeadH = 0.177 * NEIGHBORHOOD_WALKER_BASE_SCALE * 0.92;
    const ratio = walkerAvgHeadH / playerHatH;
    assert.ok(
      ratio >= 1.05 && ratio <= 1.30,
      `Expected average adult walker height (${walkerAvgHeadH.toFixed(4)}) slightly above youth player (${playerHatH.toFixed(4)}), got ratio ${ratio.toFixed(2)}`
    );

    const playerR = 0.032;
    const bot = { x: 1.0, z: 2.0, radius: BOT_COLLISION_RADIUS };

    // Overlapping player is pushed cleanly outside playerR + bot.radius
    const hit = resolvePlayerBotCollision(1.02, 2.01, playerR, [bot]);
    assert.equal(hit.collided, true);
    const sep = Math.hypot(hit.x - bot.x, hit.z - bot.z);
    assert.ok(sep >= playerR + bot.radius - 1e-4, `Expected separation >= ${playerR + bot.radius}, got ${sep.toFixed(4)}`);

    // Non-overlapping player is untouched
    const clear = resolvePlayerBotCollision(1.2, 2.0, playerR, [bot]);
    assert.equal(clear.collided, false);
    assert.equal(clear.x, 1.2);
    assert.equal(clear.z, 2.0);

    // Anti-soft-lock: if direct push-out hits a wall, escapes onto a walkable sidestep or prevX/prevZ
    const isWalkable = (x) => x < 1.04;
    const walled = resolvePlayerBotCollision(1.02, 2.0, playerR, [bot], {
      isWalkable,
      prevX: 0.9,
      prevZ: 2.0,
    });
    assert.equal(walled.collided, true);
    assert.equal(isWalkable(walled.x, walled.z), true, "Must never push player into a wall");
  });
});
