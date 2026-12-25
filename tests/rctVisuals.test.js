import test from "node:test";
import assert from "node:assert/strict";
import { deterministicHash2D, generateTileableNoiseGrid } from "../src/world/proceduralTextures.js";
import { createFireworkBurstSpec } from "../src/world/fireworks.js";
import {
  SATELLITE_MAX_ZOOM,
  computeCameraPose,
  computeSoftWorldPanClamp,
} from "../src/world/cameraController.js";

test("deterministicHash2D returns normalized [0, 1) values deterministically", () => {
  const a = deterministicHash2D(12, 34, 99);
  const b = deterministicHash2D(12, 34, 99);
  const c = deterministicHash2D(13, 34, 99);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.ok(a >= 0 && a < 1);
  assert.ok(c >= 0 && c < 1);
});

test("generateTileableNoiseGrid produces size*size values within [0, 1]", () => {
  const grid = generateTileableNoiseGrid(32, 404);
  assert.equal(grid.length, 32 * 32);
  for (let i = 0; i < grid.length; i++) {
    assert.ok(grid[i] >= 0 && grid[i] <= 1);
  }
});

test("createFireworkBurstSpec emits spherical outward burst trajectories", () => {
  const origin = { x: -2.95, y: 2.8, z: -2.15 };
  const specs = createFireworkBurstSpec(origin, 0xfacc15, 7, 40);
  assert.equal(specs.length, 40);
  let avgVx = 0;
  let avgVz = 0;
  for (const s of specs) {
    assert.equal(s.x, origin.x);
    assert.equal(s.y, origin.y);
    assert.equal(s.z, origin.z);
    assert.ok(s.lifetime > 0.8);
    const speed = Math.hypot(s.vx, s.vy - 0.35, s.vz);
    assert.ok(speed >= 0.85 && speed <= 1.85);
    avgVx += s.vx;
    avgVz += s.vz;
  }
  assert.ok(Math.abs(avgVx / specs.length) < 0.3);
  assert.ok(Math.abs(avgVz / specs.length) < 0.3);
});

test("computeCameraPose places Scout Cam behind player looking forward along azimuth", () => {
  const playerPos = { x: -2.0, y: 1.3, z: -1.5 };
  const strategy = computeCameraPose({
    viewMode: "strategy",
    cameraMode: "exploration",
    camTarget: playerPos,
    playerPos,
    currentAzimuth: 0,
    zoom: 0.25,
    isoHorizDist: 14,
    isoHeight: 14.5,
  });
  const scout = computeCameraPose({
    viewMode: "scout_cam",
    cameraMode: "exploration",
    camTarget: playerPos,
    playerPos,
    currentAzimuth: 0,
    zoom: 0.25,
    isoHorizDist: 14,
    isoHeight: 14.5,
  });

  // Strategy sits higher and further than Scout Cam
  assert.ok(strategy.camY > scout.camY + 2.0);
  assert.ok(scout.camY > playerPos.y && scout.camY < playerPos.y + 1.0);
  // At azimuth 0, camera stands at +Z looking toward -Z
  assert.ok(scout.camZ > playerPos.z);
  assert.ok(scout.lookZ < playerPos.z);

  // Minigame mode ignores scout_cam and falls back to strategy framing
  const minigame = computeCameraPose({
    viewMode: "scout_cam",
    cameraMode: "minigame",
    camTarget: playerPos,
    playerPos,
    currentAzimuth: 0,
    zoom: 0.25,
    isoHorizDist: 14,
    isoHeight: 14.5,
  });
  assert.deepEqual(minigame, strategy);

  // Riding LA PERI widens Scout Cam back distance & roof-clearing height and returns to base on dismount
  const scoutOnBus = computeCameraPose({
    viewMode: "scout_cam",
    cameraMode: "exploration",
    camTarget: playerPos,
    playerPos,
    currentAzimuth: 0,
    zoom: 0.16, // tight zoom still respects bus anti-clipping floor
    laPeriRiding: true,
  });
  const footDist = Math.hypot(scout.camX - playerPos.x, scout.camZ - playerPos.z);
  const busDist = Math.hypot(scoutOnBus.camX - playerPos.x, scoutOnBus.camZ - playerPos.z);
  assert.ok(busDist > footDist + 0.7, `Bus Scout Cam distance (${busDist.toFixed(2)}) must exceed on-foot (${footDist.toFixed(2)})`);
  assert.ok(scoutOnBus.camY > playerPos.y + 0.55, "Bus Scout Cam must sit cleanly above the 1.48x bus roof");
  assert.ok(scoutOnBus.lookZ < scout.lookZ, "Bus Scout Cam lookAt must look slightly further ahead on the street");

  const scoutAfterDismount = computeCameraPose({
    viewMode: "scout_cam",
    cameraMode: "exploration",
    camTarget: playerPos,
    playerPos,
    currentAzimuth: 0,
    zoom: 0.25,
    laPeriRiding: false,
  });
  assert.deepEqual(scoutAfterDismount, scout);
});

test("computeCameraPose interpolates verticality smoothly with clamped pitchDeg", () => {
  const focus = { x: 2, y: 0, z: -3 };
  const low = computeCameraPose({
    viewMode: "strategy",
    camTarget: focus,
    currentAzimuth: 0,
    zoom: 0.4,
    pitchDeg: 10, // clamped to MIN_PITCH_DEG (30)
  });
  const high = computeCameraPose({
    viewMode: "strategy",
    camTarget: focus,
    currentAzimuth: 0,
    zoom: 0.4,
    pitchDeg: 95, // clamped to MAX_PITCH_DEG (88)
  });
  assert.ok(high.camY > low.camY, "higher pitchDeg raises camera altitude");
  assert.ok(low.camZ > high.camZ, "lower pitchDeg moves camera further horizontally");
  const rLow = Math.hypot(low.camX - focus.x, low.camY - focus.y, low.camZ - focus.z);
  const rHigh = Math.hypot(high.camX - focus.x, high.camY - focus.y, high.camZ - focus.z);
  assert.ok(Math.abs(rLow - rHigh) < 0.01, "pitch change preserves radial distance");
});

test("SATELLITE_MAX_ZOOM widens satellite framing safely and computeSoftWorldPanClamp softens vertical edge panning", () => {
  assert.ok(SATELLITE_MAX_ZOOM >= 0.75 && SATELLITE_MAX_ZOOM <= 0.85, "Satellite max zoom should widen framing safely within horizon");

  const center = { x: 0, z: 0 };
  const radius = 21;
  const lowPitch = computeSoftWorldPanClamp(16, 0, center, radius, { viewMode: "strategy", zoom: 0.95, pitchDeg: 45 });
  const vertPitch = computeSoftWorldPanClamp(16, 0, center, radius, { viewMode: "strategy", zoom: 0.95, pitchDeg: 86 });
  assert.ok(vertPitch.maxPanR > lowPitch.maxPanR + 5, "Vertical pitch must allow wider rim panning");
  assert.ok(vertPitch.x > lowPitch.x + 4, "Vertical view near edge must not feel locked to a small inner radius");

  const nearRim = computeSoftWorldPanClamp(18.5, 0, center, radius, { viewMode: "satellite", zoom: SATELLITE_MAX_ZOOM });
  const farRim = computeSoftWorldPanClamp(25.0, 0, center, radius, { viewMode: "satellite", zoom: SATELLITE_MAX_ZOOM });
  assert.ok(farRim.x > nearRim.x, "Soft edge clamp should remain monotonic near border");
  assert.ok(farRim.x <= nearRim.maxPanR * 1.04 + 1e-6, "Soft edge clamp must never exceed outer horizon hard bound");
});
