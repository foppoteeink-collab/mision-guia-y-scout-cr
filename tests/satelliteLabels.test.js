import test from "node:test";
import assert from "node:assert/strict";
import { NAV_RES } from "../src/config/constants.js";
import {
  SATELLITE_MAP_LABELS,
  computeSatelliteLabelOpacity,
  normalizeUprightLabelAngleDeg,
  computeSatelliteLabelScreenTransform,
  snapStreetLabelsToRoadGrid,
} from "../src/ui/satelliteLabels.js";

test("SATELLITE_MAP_LABELS includes unique curated El Bosque arteries and landmarks", () => {
  assert.ok(SATELLITE_MAP_LABELS.length >= 35, "Expected full neighborhood street & POI catalog");
  const ids = new Set();
  const texts = new Set();
  for (const item of SATELLITE_MAP_LABELS) {
    assert.ok(!ids.has(item.id), `Duplicate label id: ${item.id}`);
    ids.add(item.id);
    texts.add(item.text);
    assert.ok(Number.isFinite(item.x) && Number.isFinite(item.z), `Non-finite coords on ${item.id}`);
    assert.ok(item.maxZoom > item.minZoom, `Invalid zoom bounds on ${item.id}`);
  }
  for (const required of [
    "Parque El Bosque",
    "Parque Okayama",
    "Parque Villa Peperonni",
    "Parque del Grafitti",
    "Iglesia El Bosque",
    "Capilla Católica Santa María",
    "Residencial El Bosque",
    "Río Tiribí",
    "Bulevar C. 39",
    "Vía 207",
    "Ruta Nacional Secundaria 207",
    "Diag. 66",
    "Av. 60",
    "Av. 62",
    "Av. 62A",
    "Av. 64A",
    "Av. 66",
    "Av. 66C",
    "Av. 68A",
    "C. 35",
    "Calle 43",
    "Av. 56",
    "Av. 58",
    "Av. 58A",
    "C. 33A",
    "C. 41",
    "C. 45",
    "C. 45A",
    "Calle 47",
    "C. 49",
    "C. 49A",
  ]) {
    assert.ok(texts.has(required), `Missing required satellite label: ${required}`);
  }
  assert.ok(!texts.has("Polideportivo San Francisco"), "Polideportivo San Francisco must be removed from satellite labels");
  assert.ok(!texts.has("Parque El Bosque 3"), "Parque El Bosque 3 must be renamed to Parque Villa Peperonni");
});

test("computeSatelliteLabelOpacity enforces progressive zoom disclosure with smooth fade", () => {
  assert.equal(computeSatelliteLabelOpacity({ zoom: 0.5, minZoom: 0.12, maxZoom: 2.2 }), 1);
  assert.equal(computeSatelliteLabelOpacity({ zoom: 2.5, minZoom: 0.12, maxZoom: 2.2 }), 0);
  const fadeVal = computeSatelliteLabelOpacity({ zoom: 2.05, minZoom: 0.12, maxZoom: 2.2 });
  assert.ok(fadeVal > 0 && fadeVal < 1, `Expected smooth fade near maxZoom, got ${fadeVal}`);
  assert.equal(computeSatelliteLabelOpacity({ zoom: 0.05, minZoom: 0.12, maxZoom: 2.2 }), 0);
});

test("normalizeUprightLabelAngleDeg keeps street text upright at every compass rotation", () => {
  for (const raw of [-270, -180, -135, -90, -45, 0, 45, 90, 135, 180, 225, 315]) {
    const norm = normalizeUprightLabelAngleDeg(raw);
    assert.ok(norm > -90 && norm <= 90, `Angle ${raw} normalized to out-of-range ${norm}`);
  }
  assert.equal(normalizeUprightLabelAngleDeg(180), 0);
  assert.equal(normalizeUprightLabelAngleDeg(135), -45);
  assert.equal(normalizeUprightLabelAngleDeg(-135), 45);
});

test("computeSatelliteLabelScreenTransform aligns road tangent and keeps POIs horizontal", () => {
  const projectNorthUp = (wx, wz) => ({
    behind: false,
    sx: 640 + wx * 40,
    sy: 400 + wz * 40,
  });

  // Diagonal road heading NE->SW (dx = -1, dz = 1 -> 135 deg raw -> flips to -45 deg upright)
  const roadTf = computeSatelliteLabelScreenTransform({
    x: 0,
    z: 0,
    dx: -1,
    dz: 1,
    kind: "road",
    projectPoint: projectNorthUp,
  });
  assert.equal(roadTf.visible, true);
  assert.ok(Math.abs(roadTf.angleDeg - -45) < 0.01, `Expected -45°, got ${roadTf.angleDeg}`);

  // Park POI stays strictly horizontal
  const parkTf = computeSatelliteLabelScreenTransform({
    x: -2.4,
    z: -2.15,
    dx: -1,
    dz: 1,
    kind: "park",
    projectPoint: projectNorthUp,
  });
  assert.equal(parkTf.visible, true);
  assert.equal(parkTf.angleDeg, 0);
});

test("snapStreetLabelsToRoadGrid locks off-center road labels onto exact asphalt center without moving POIs", () => {
  const roadGrid = new Uint8Array(NAV_RES * NAV_RES);
  const worldToNavGrid = (wx, wz) => ({
    gx: Math.round(((wx + 21) / 42) * (NAV_RES - 1)),
    gz: Math.round(((wz + 21) / 42) * (NAV_RES - 1)),
  });

  // Paint an East-West avenue centered at wz = -6.00 (half-width 0.25)
  for (let gz = 0; gz < NAV_RES; gz++) {
    const wz = (gz / (NAV_RES - 1)) * 42 - 21;
    if (Math.abs(wz - -6.0) <= 0.26) {
      for (let gx = 0; gx < NAV_RES; gx++) {
        roadGrid[gz * NAV_RES + gx] = 1;
      }
    }
  }

  const snapped = snapStreetLabelsToRoadGrid(
    [
      { id: "road-test", text: "Av. 60", kind: "road", x: -2.6, z: -5.45, dx: 1, dz: 0, snapToRoad: true },
      { id: "poi-test", text: "Parque El Bosque", kind: "park", x: -2.4, z: -2.15, snapToRoad: false },
    ],
    { roadGrid, worldToNavGrid }
  );

  assert.ok(Math.abs(snapped[0].z - -6.0) < 0.12, `Expected road label to snap near z=-6.0, got ${snapped[0].z}`);
  assert.equal(snapped[1].x, -2.4);
  assert.equal(snapped[1].z, -2.15);
});
