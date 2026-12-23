import test from "node:test";
import assert from "node:assert/strict";
import { NAV_RES } from "../src/config/constants.js";
import {
  SATELLITE_MAP_LABELS,
  SCOUT_LABEL_LOD_CONFIG,
  SATELLITE_LABEL_LOD_CONFIG,
  computeSatelliteLabelOpacity,
  normalizeUprightLabelAngleDeg,
  computeSatelliteLabelScreenTransform,
  snapStreetLabelsToRoadGrid,
  resolveScoutMarkersLod,
  resolveSatelliteMarkersLod,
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
    "Impact Global",
    "Salón Comunal Los Dorados",
    "Parque Los Dorados",
    "Parque Bamboo",
    "Residencial Los Dorados",
    "Av. 17",
    "Av. 15",
    "C. 2",
    "Calle Damas",
    "C. Pómez",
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
    "Av. 11",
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

test("resolveScoutMarkersLod hides self, prioritizes active mission & nearest landmark, and downgrades distant items", () => {
  const entries = [
    { kind: "self", dist: 0, sx: 640, sy: 480, onScreen: true, clickable: false },
    { kind: "mission", dist: 24, sx: 400, sy: 240, onScreen: true, clickable: true },
    { kind: "landmark", dist: 5, sx: 650, sy: 240, onScreen: true, clickable: true },
    { kind: "landmark", dist: 22, sx: 920, sy: 240, onScreen: true, clickable: true },
    { kind: "npc", dist: 10, sx: 220, sy: 340, onScreen: true, clickable: false },
    { kind: "npc", dist: 19, sx: 840, sy: 340, onScreen: true, clickable: false },
    { kind: "player", dist: 19, sx: 1020, sy: 340, onScreen: true, clickable: false },
  ];

  const out = resolveScoutMarkersLod(entries, { isCoarse: false });
  assert.equal(out[0].mode, "hidden", "Self label ('Tú') must be hidden in Scout Cam");
  assert.equal(out[1].mode, "full", "Active mission must always show full label");
  assert.equal(out[2].mode, "full", "Nearest landmark within 16u must show full label");
  assert.equal(out[3].mode, "pin", "Far landmark (>16u) must downgrade to compact pin");
  assert.equal(out[4].mode, "full", "Nearby NPC (<=15u) must show short name");
  assert.equal(out[5].mode, "hidden", "Distant NPC (>15u) must be hidden");
  assert.equal(out[6].mode, "dot", "Distant teammate (15u-26u) must show subtle dot");
});

test("resolveScoutMarkersLod enforces simultaneous full-text cap and screen-space anti-stacking", () => {
  // 8 landmarks clustered near the horizon in Scout Cam on a coarse mobile screen
  const entries = Array.from({ length: 8 }, (_, idx) => ({
    kind: "landmark",
    dist: 4 + idx,
    sx: 400 + idx * 14,
    sy: 300,
    onScreen: true,
    clickable: true,
  }));

  const outCoarse = resolveScoutMarkersLod(entries, { isCoarse: true });
  const fullCount = outCoarse.filter((r) => r.mode === "full").length;
  assert.ok(
    fullCount <= SCOUT_LABEL_LOD_CONFIG.maxTextLabelsCoarse,
    `Expected at most ${SCOUT_LABEL_LOD_CONFIG.maxTextLabelsCoarse} full labels on mobile, got ${fullCount}`
  );
  assert.equal(outCoarse[0].mode, "full", "Closest landmark should win full text");
  assert.ok(
    outCoarse.slice(1).every((r) => r.mode !== "full"),
    "Tightly stacked horizon landmarks must not pile up as full text"
  );
});

test("resolveSatelliteMarkersLod renders compact self badge, keeps active mission & major landmarks full when zoomed out, and reveals secondary labels on zoom-in", () => {
  const entries = [
    { kind: "self", dist: 0, sx: 640, sy: 400, onScreen: true, clickable: false },
    { kind: "mission", dist: 12, sx: 260, sy: 220, onScreen: true, clickable: true },
    { kind: "landmark", isMajorLandmark: true, dist: 14, sx: 520, sy: 220, onScreen: true, clickable: true },
    { kind: "landmark", isMajorLandmark: false, dist: 9, sx: 820, sy: 220, onScreen: true, clickable: true },
    { kind: "player", dist: 8, sx: 360, sy: 520, onScreen: true, clickable: false },
    { kind: "npc", dist: 7, sx: 780, sy: 520, onScreen: true, clickable: false },
  ];

  // Zoomed out overview
  const zoomedOut = resolveSatelliteMarkersLod(entries, { zoom: 1.45, isCoarse: false });
  assert.equal(zoomedOut[0].mode, "self-compact", "Self marker must use compact indicator in Satellite/Vertical view");
  assert.equal(zoomedOut[1].mode, "full", "Active mission stays full when zoomed out");
  assert.equal(zoomedOut[2].mode, "full", "Major landmark stays full when zoomed out");
  assert.equal(zoomedOut[3].mode, "pin", "Secondary landmark downgrades to compact pin when zoomed out");
  assert.equal(zoomedOut[4].mode, "dot", "Remote player downgrades to compact dot when zoomed out");
  assert.equal(zoomedOut[5].mode, "dot", "NPC downgrades to compact dot when zoomed out");

  // Zoomed in close
  const zoomedIn = resolveSatelliteMarkersLod(entries, {
    zoom: SATELLITE_LABEL_LOD_CONFIG.zoomInRevealThresholdDesktop - 0.2,
    isCoarse: false,
  });
  assert.equal(zoomedIn[0].mode, "self-compact");
  assert.equal(zoomedIn[3].mode, "full", "Secondary landmark reveals text on zoom-in");
  assert.equal(zoomedIn[4].mode, "full", "Remote player reveals text on zoom-in");
  assert.equal(zoomedIn[5].mode, "full", "NPC reveals text on zoom-in");
});

test("resolveSatelliteMarkersLod prevents 2D bounding-box overlap between higher and lower priority labels", () => {
  const entries = [
    { kind: "mission", dist: 10, sx: 500, sy: 300, onScreen: true, clickable: true },
    { kind: "landmark", isMajorLandmark: true, dist: 6, sx: 510, sy: 305, onScreen: true, clickable: true },
    { kind: "landmark", isMajorLandmark: false, dist: 4, sx: 515, sy: 302, onScreen: true, clickable: true },
  ];

  const out = resolveSatelliteMarkersLod(entries, { zoom: 0.35, isCoarse: false });
  assert.equal(out[0].mode, "full", "Active mission wins collision");
  assert.notEqual(out[1].mode, "full", "Colliding major landmark must downgrade instead of overlapping");
  assert.notEqual(out[2].mode, "full", "Colliding secondary landmark must not render full text on top");
});
