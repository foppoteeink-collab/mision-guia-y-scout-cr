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
  worldToMinimapPixel,
  minimapPixelToWorld,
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
