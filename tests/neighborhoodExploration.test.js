import test from "node:test";
import assert from "node:assert/strict";
import {
  PATROLS,
  LANDMARK_QUESTS,
  HIDDEN_COLLECTIBLES,
  AVATAR_CUSTOM_OPTIONS,
  normalizePatrolId,
  getPatrolById,
  isAccessoryUnlocked,
  normalizeAvatarCustomization,
  getPackHexColor,
  computePatrolLeaderboard,
  findNearestUncollectedSecret,
} from "../src/gameplay/neighborhoodExploration.js";
import {
  RADAR_LOCAL_RADIUS,
  RADAR_SPRINT_RADIUS,
  DEFAULT_LAYER_FILTERS,
  DEFAULT_MAP_THEME,
  BASE_MAP_PALETTES,
  resolveMapTheme,
  computeStreetGpsRoute,
  radarDragDeltaToWorldDelta,
  worldToMinimapPixel,
  minimapPixelToWorld,
  resolveMinimapRenderConfig,
  computeCardinalBadgePositions,
  buildFullMapCartographyLabels,
  selectNonOverlappingFullMapLabels,
  computeHorizontalDistanceMeters,
  formatDistanceBadge,
  toggleLayerFilter,
  resolvePlayerSectorLabel,
  stepDynamicRadarRadius,
} from "../src/ui/minimap.js";

test("LANDMARK_QUESTS includes all 4 requested Barrio El Bosque landmarks with valid challenges", () => {
  const ids = LANDMARK_QUESTS.map((l) => l.id);
  assert.deepEqual(ids, ["lm_okayama", "lm_grafitti", "lm_iglesia", "lm_tiribi"]);

  for (const lm of LANDMARK_QUESTS) {
    assert.ok(lm.name && lm.title && lm.story && lm.challengePrompt);
    assert.ok(Number.isFinite(lm.worldPos.x) && Number.isFinite(lm.worldPos.z));
    assert.ok(lm.xpReward > 0 && lm.patrolPoints > 0);
    const correctCount = lm.options.filter((o) => o.correct).length;
    assert.equal(correctCount, 1, `${lm.id} should have exactly one correct option`);
  }
});

test("HIDDEN_COLLECTIBLES defines 8 distinct exploration treasures across blocks", () => {
  assert.equal(HIDDEN_COLLECTIBLES.length, 8);
  const ids = new Set(HIDDEN_COLLECTIBLES.map((c) => c.id));
  assert.equal(ids.size, 8);
  for (const c of HIDDEN_COLLECTIBLES) {
    assert.ok(c.name && c.hint && c.icon);
    assert.ok(Number.isFinite(c.worldPos.x) && Number.isFinite(c.worldPos.z));
    assert.ok(c.xpReward > 0 && c.patrolPoints > 0);
  }
});

test("computePatrolLeaderboard ranks patrols descending and marks current patrol", () => {
  assert.equal(PATROLS.length, 4);
  const board = computePatrolLeaderboard(
    { aguilas: 45, jaguares: 120, quetzales: 120, tucanes: 15 },
    "quetzales"
  );
  assert.equal(board.length, 4);
  // Current patrol wins tie at 120
  assert.equal(board[0].id, "quetzales");
  assert.equal(board[0].rank, 1);
  assert.equal(board[0].medal, "🥇");
  assert.equal(board[0].isCurrent, true);
  assert.equal(board[1].id, "jaguares");
  assert.equal(board[1].rank, 2);
  assert.equal(board[2].id, "aguilas");
  assert.equal(board[3].id, "tucanes");
  assert.equal(board[3].points, 15);
});

test("avatar customization unlocks accessories by collectibles or badges and normalizes invalid inputs", () => {
  assert.equal(normalizePatrolId("invalid_patrol"), "aguilas");
  assert.equal(getPatrolById("tucanes").id, "tucanes");

  assert.equal(isAccessoryUnlocked("bordon", 0, 0), true);
  assert.equal(isAccessoryUnlocked("linterna", 0, 0), false);
  assert.equal(isAccessoryUnlocked("linterna", 1, 0), true);
  assert.equal(isAccessoryUnlocked("brujula", 0, 2), true);

  const lockedFallback = normalizeAvatarCustomization(
    { uniformStyle: "unknown", headgear: "safari", accessory: "brujula", packColor: "rojo", showSash: false },
    0,
    0
  );
  assert.equal(lockedFallback.uniformStyle, "rama");
  assert.equal(lockedFallback.headgear, "safari");
  assert.equal(lockedFallback.accessory, "ninguno");
  assert.equal(lockedFallback.packColor, "rojo");
  assert.equal(lockedFallback.showSash, false);

  const unlocked = normalizeAvatarCustomization(
    { uniformStyle: "expedicion", headgear: "gorra", accessory: "brujula", packColor: "azul" },
    2,
    0
  );
  assert.equal(unlocked.uniformStyle, "expedicion");
  assert.equal(unlocked.accessory, "brujula");
  assert.equal(getPackHexColor("terracota"), "#b45309");
  assert.ok(AVATAR_CUSTOM_OPTIONS.uniformStyles.length === 3);
});

test("findNearestUncollectedSecret skips already found secrets", () => {
  const nearOkayama = findNearestUncollectedSecret(14.0, 3.8, []);
  assert.equal(nearOkayama.item.id, "col_origami_okayama");

  const nextNear = findNearestUncollectedSecret(14.0, 3.8, ["col_origami_okayama"]);
  assert.notEqual(nextNear.item.id, "col_origami_okayama");

  const allFound = findNearestUncollectedSecret(
    0,
    0,
    HIDDEN_COLLECTIBLES.map((c) => c.id)
  );
  assert.equal(allFound, null);
});

test("tactile minimap world <-> pixel transforms round-trip accurately", () => {
  const cfg = { mapCenter: { x: 2.5, z: 1.5 }, mapRadius: 20, size: 152 };
  const sample = { x: 8.65, z: 2.35 };
  const px = worldToMinimapPixel(sample.x, sample.z, cfg);
  const back = minimapPixelToWorld(px.x, px.y, cfg);
  assert.ok(Math.abs(back.x - sample.x) < 1e-6);
  assert.ok(Math.abs(back.z - sample.z) < 1e-6);

  // Center of map maps to exact center pixel
  const centerPx = worldToMinimapPixel(cfg.mapCenter.x, cfg.mapCenter.z, cfg);
  assert.ok(Math.abs(centerPx.x - cfg.size / 2) < 1e-6);
  assert.ok(Math.abs(centerPx.y - cfg.size / 2) < 1e-6);
});

test("computeGlbRetryDelayMs respects Retry-After and backs off cleanly on 429", async () => {
  const { computeGlbRetryDelayMs } = await import("../src/world/terrainLoader.js");
  assert.equal(computeGlbRetryDelayMs(0), 1200);
  assert.equal(computeGlbRetryDelayMs(1), 2600);
  assert.equal(computeGlbRetryDelayMs(2), 4800);
  assert.equal(computeGlbRetryDelayMs(0, "3"), 3000);
  assert.equal(computeGlbRetryDelayMs(0, "20"), 8000);
});

test("resolveMinimapRenderConfig keeps uniform HD 1024/2x across desktop and touch devices", () => {
  assert.deepEqual(resolveMinimapRenderConfig({ isCoarse: false, devicePixelRatio: 3 }), {
    baseMapSize: 1024,
    dpr: 2,
  });
  assert.deepEqual(resolveMinimapRenderConfig({ isCoarse: true, devicePixelRatio: 3 }), {
    baseMapSize: 1024,
    dpr: 2,
  });
  assert.deepEqual(resolveMinimapRenderConfig({ isCoarse: true, devicePixelRatio: 1.5 }), {
    baseMapSize: 1024,
    dpr: 1.5,
  });
  assert.deepEqual(resolveMinimapRenderConfig({ isCoarse: false, devicePixelRatio: 1 }), {
    baseMapSize: 1024,
    dpr: 1,
  });
});

test("computeHorizontalDistanceMeters & formatDistanceBadge show real meters and arrival state (<4m)", () => {
  const near = computeHorizontalDistanceMeters({ x: 0, z: 0 }, { x: 0.1, z: 0.1 });
  assert.ok(near < 4);
  assert.equal(formatDistanceBadge(near), "Aquí");
  assert.equal(formatDistanceBadge(3.9), "Aquí");
  assert.equal(formatDistanceBadge(4.0), "4 m");
  assert.equal(formatDistanceBadge(28.4), "28 m");
  assert.equal(formatDistanceBadge(115.2), "115 m");
  assert.equal(formatDistanceBadge(null), "");

  const far = computeHorizontalDistanceMeters({ x: 0, z: 0 }, { x: 3, z: 4 }, 10);
  assert.equal(far, 50);
});

test("toggleLayerFilter toggles valid map layers immutably and ignores unknown keys", () => {
  const f1 = toggleLayerFilter(DEFAULT_LAYER_FILTERS, "mission");
  assert.equal(f1.mission, false);
  assert.equal(f1.landmarks, true);
  assert.equal(DEFAULT_LAYER_FILTERS.mission, true);

  const f2 = toggleLayerFilter(f1, "mission");
  assert.equal(f2.mission, true);

  const f3 = toggleLayerFilter(f2, "nonexistent");
  assert.deepEqual(f3, DEFAULT_LAYER_FILTERS);
});

test("resolvePlayerSectorLabel resolves real El Bosque zones & streets and falls back cleanly", () => {
  assert.equal(resolvePlayerSectorLabel({ x: -2.2, z: -1.2 }), "Parque El Bosque");
  assert.equal(resolvePlayerSectorLabel({ x: 16.8, z: 0.6 }), "Parque Okayama");
  assert.equal(resolvePlayerSectorLabel({ x: 11.2, z: 7.2 }), "Ruta 207");
  assert.equal(resolvePlayerSectorLabel({ x: -4.0, z: 12.4 }), "Orilla Río Tiribí");
  assert.equal(resolvePlayerSectorLabel({ x: 25, z: -25 }), "El Bosque");
  assert.equal(resolvePlayerSectorLabel(null), "El Bosque");
});

test("stepDynamicRadarRadius smoothly interpolates between walk and sprint radii", () => {
  assert.equal(RADAR_LOCAL_RADIUS, 8.5);
  assert.equal(RADAR_SPRINT_RADIUS, 11.5);

  const r1 = stepDynamicRadarRadius({
    currentRadius: RADAR_LOCAL_RADIUS,
    isSprinting: true,
    dt: 0.1,
  });
  assert.ok(r1 > 8.5 && r1 < 11.5);

  let rSprint = RADAR_LOCAL_RADIUS;
  for (let i = 0; i < 40; i++) {
    rSprint = stepDynamicRadarRadius({ currentRadius: rSprint, isSprinting: true, dt: 0.05 });
  }
  assert.equal(rSprint, 11.5);

  let rWalk = rSprint;
  for (let i = 0; i < 40; i++) {
    rWalk = stepDynamicRadarRadius({ currentRadius: rWalk, isSprinting: false, dt: 0.05 });
  }
  assert.equal(rWalk, 8.5);
});

test("computeCardinalBadgePositions places N/S/E/O on inner border and rotates with radarYaw", () => {
  const northUp = computeCardinalBadgePositions({ cx: 76, cy: 76, orbit: 66, radarYaw: 0 });
  assert.deepEqual(
    northUp.map((c) => c.key),
    ["N", "S", "E", "O"]
  );
  assert.equal(northUp[0].primary, true);
  assert.ok(Math.abs(northUp[0].x - 76) < 1e-6 && Math.abs(northUp[0].y - 10) < 1e-6, "N at top");
  assert.ok(Math.abs(northUp[1].x - 76) < 1e-6 && Math.abs(northUp[1].y - 142) < 1e-6, "S at bottom");
  assert.ok(Math.abs(northUp[2].x - 142) < 1e-6 && Math.abs(northUp[2].y - 76) < 1e-6, "E at right");
  assert.ok(Math.abs(northUp[3].x - 10) < 1e-6 && Math.abs(northUp[3].y - 76) < 1e-6, "O at left");

  const rotated90 = computeCardinalBadgePositions({
    cx: 76,
    cy: 76,
    orbit: 66,
    radarYaw: Math.PI / 2,
  });
  assert.ok(Math.abs(rotated90[0].x - 142) < 1e-6 && Math.abs(rotated90[0].y - 76) < 1e-6, "N rotates to right");
  assert.ok(Math.abs(rotated90[1].x - 10) < 1e-6 && Math.abs(rotated90[1].y - 76) < 1e-6, "S rotates to left");
});

test("buildFullMapCartographyLabels & selectNonOverlappingFullMapLabels use real El Bosque names without overlaps", () => {
  const raw = buildFullMapCartographyLabels();
  const names = new Set(raw.map((l) => l.text));
  assert.ok(names.has("Parque El Bosque"));
  assert.ok(names.has("Iglesia El Bosque"));
  assert.ok(names.has("Bulevar C. 39"));
  assert.ok(names.has("Av. 60"));

  // Overlapping synthetic labels at identical coordinates must be deduplicated
  const selected = selectNonOverlappingFullMapLabels(
    [
      { id: "a", text: "Parque El Bosque", kind: "park", x: 0, z: 0, priority: 0 },
      { id: "b", text: "Av. 60", kind: "road", x: 0.1, z: 0.1, priority: 2 },
      { id: "c", text: "Parque Okayama", kind: "park", x: 10, z: 4, priority: 0 },
    ],
    { bounds: { mapCenter: { x: 0, z: 0 }, mapRadius: 21 }, size: 380 }
  );
  assert.equal(selected.length, 2, "Colliding lower-priority label must be skipped");
  assert.equal(selected[0].id, "a");
  assert.equal(selected[1].id, "c");
});

test("resolveMapTheme defaults to Tactical Dark and exposes both tactical and classic palettes", () => {
  assert.equal(DEFAULT_MAP_THEME, "tactical");
  assert.equal(resolveMapTheme("tactical"), "tactical");
  assert.equal(resolveMapTheme("classic"), "classic");
  assert.equal(resolveMapTheme("unknown"), "tactical");
  assert.ok(BASE_MAP_PALETTES.tactical && BASE_MAP_PALETTES.classic);
  assert.deepEqual(BASE_MAP_PALETTES.tactical.road, [52, 67, 86]);
  assert.deepEqual(BASE_MAP_PALETTES.tactical.arterial, [77, 98, 122]);
  assert.deepEqual(BASE_MAP_PALETTES.tactical.park, [30, 58, 47]);
  assert.deepEqual(BASE_MAP_PALETTES.tactical.water, [15, 59, 76]);
});

test("computeStreetGpsRoute prefers real road cells around obstacles and connects exact endpoints", () => {
  const navRes = 64;
  const roadGrid = new Uint8Array(navRes * navRes);
  const obstacleGrid = new Uint8Array(navRes * navRes);

  // Place a solid building block in the center between (-6, 0) and (+6, 0)
  for (let gz = 24; gz <= 40; gz++) {
    for (let gx = 24; gx <= 40; gx++) {
      obstacleGrid[gz * navRes + gx] = 1;
    }
  }
  // Carve an L-shaped/U-shaped street corridor along the north side (gz = 18..20)
  for (let gx = 10; gx <= 54; gx++) {
    roadGrid[18 * navRes + gx] = 1;
    roadGrid[19 * navRes + gx] = 1;
  }
  for (let gz = 18; gz <= 34; gz++) {
    roadGrid[gz * navRes + 10] = 1;
    roadGrid[gz * navRes + 54] = 1;
  }

  const startPos = { x: -12, z: 0 };
  const targetPos = { x: 12, z: 0 };
  const route = computeStreetGpsRoute({
    startPos,
    targetPos,
    navData: { navRes, roadGrid, obstacleGrid },
    bounds: { mapCenter: { x: 0, z: 0 }, mapSize: { x: 40, z: 40 }, mapRadius: 20 },
  });

  assert.ok(route.length >= 3, "Route should bend along the street corridor instead of a straight line");
  assert.deepEqual(route[0], startPos);
  assert.deepEqual(route[route.length - 1], targetPos);
  // Midpoint should detour north (z < -4) along the road rather than cutting through z = 0 obstacle
  const minZ = Math.min(...route.map((p) => p.z));
  assert.ok(minZ < -4, `Expected street detour north (z < -4), got minZ=${minZ}`);
});

test("radarDragDeltaToWorldDelta converts screen drag deltas to yaw-aligned world camera pan deltas", () => {
  // North-up (radarYaw = 0): dragging right (+76px = half radar) pans camera West (-12 world units)
  const d0 = radarDragDeltaToWorldDelta(76, 0, {
    radarYaw: 0,
    radarRadius: 12,
    size: 152,
  });
  assert.ok(Math.abs(d0.dx - -12) < 1e-6);
  assert.ok(Math.abs(d0.dz - 0) < 1e-6);

  // Rotated 90° CW (radarYaw = PI/2): dragging right (+76px) pans camera North/South along rotated axis
  const d90 = radarDragDeltaToWorldDelta(76, 0, {
    radarYaw: Math.PI / 2,
    radarRadius: 12,
    size: 152,
  });
  assert.ok(Math.abs(d90.dx - 0) < 1e-6);
  assert.ok(Math.abs(d90.dz - 12) < 1e-6);
});
