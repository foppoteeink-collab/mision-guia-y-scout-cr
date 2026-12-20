import test from "node:test";
import assert from "node:assert/strict";
import {
  KIM_ITEMS,
  KIM_SLOT_COUNT,
  KNOT_CHALLENGES,
  scoreKimSlots,
  getFullGuidePath,
  buildActiveGuideSegment,
  buildUserRopePath,
} from "../src/gameplay/minigames/kimAndKnots.js";

test("Kim items and 5-slot scoring logic work accurately", () => {
  assert.equal(KIM_ITEMS.length, 10);
  assert.equal(KIM_SLOT_COUNT, 5);
  const targets = new Set(["brujula", "cuerda", "mapa", "tienda", "silbato"]);
  assert.equal(scoreKimSlots([null, null, null, null, null], targets), 0);
  assert.equal(scoreKimSlots(["brujula", "linterna", "mapa", null, "silbato"], targets), 3);
  assert.equal(
    scoreKimSlots(["brujula", "brujula", "cuerda", "mapa", "tienda"], targets),
    4
  );
  assert.equal(
    scoreKimSlots(["brujula", "cuerda", "mapa", "tienda", "silbato"], targets),
    5
  );
});

test("All 3 real Scout knots have valid 420x295 waypoints, guides, and tighten tips", () => {
  assert.deepEqual(
    KNOT_CHALLENGES.map((k) => k.id),
    ["llano", "as_de_guia", "ballestrinque"]
  );
  for (const knot of KNOT_CHALLENGES) {
    assert.equal(knot.waypoints.length, 4);
    assert.equal(knot.tightenTips.length, 2);
    assert.ok(knot.structureSummary.length > 10);
    assert.ok(knot.tightenGuide.length > 10);

    const fullPath = getFullGuidePath(knot);
    assert.ok(fullPath.startsWith(`M ${knot.startPoint.x} ${knot.startPoint.y}`));

    for (let i = 0; i < knot.waypoints.length; i++) {
      const wp = knot.waypoints[i];
      assert.ok(wp.x > 20 && wp.x < 400, `${knot.id} wp ${i} x within 420`);
      assert.ok(wp.y > 20 && wp.y < 275, `${knot.id} wp ${i} y within 295`);
      const seg = buildActiveGuideSegment(knot, i);
      assert.ok(seg.startsWith("M "));
    }

    const dragged = buildUserRopePath(knot, 1, "weave", { x: 200, y: 150 });
    assert.ok(dragged.includes("200.0 150.0"));
  }
});
