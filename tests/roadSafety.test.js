import test from "node:test";
import assert from "node:assert/strict";
import {
  CLEAN_JOURNEY_TARGET,
  createRoadSafetyState,
  recordSafeCrosswalk,
  recordStopCompliance,
  recordTrafficHornAlert,
  getRoadSafetySummary,
} from "../src/gameplay/roadSafety.js";

test("roadSafety progresses cleanly through all 3 levels and unlocks final badge", () => {
  let state = createRoadSafetyState();
  let summary = getRoadSafetySummary(state);
  assert.equal(summary.level, 0);
  assert.equal(summary.badgeUnlocked, false);
  assert.equal(summary.progressText, "Cruces verdes: 0/3");

  // Level 1: Peatón Atento (3 green-light crosswalks)
  state = recordSafeCrosswalk(state);
  state = recordSafeCrosswalk(state);
  assert.equal(getRoadSafetySummary(state).level, 0);
  state = recordSafeCrosswalk(state);
  summary = getRoadSafetySummary(state);
  assert.equal(summary.level, 1);
  assert.equal(summary.title, "Peatón Atento");
  assert.equal(summary.badgeUnlocked, false);

  // Level 2: Ciclista Seguro (2 bike ALTO stops + 2 safe crossings already covered by Level 1)
  state = recordStopCompliance(state, { onBike: true });
  assert.equal(getRoadSafetySummary(state).level, 1);
  state = recordStopCompliance(state, { onBike: true });
  summary = getRoadSafetySummary(state);
  assert.equal(summary.level, 2);
  assert.equal(summary.title, "Ciclista Seguro");
  assert.equal(summary.badgeUnlocked, false);

  // Level 3: Guía Vial del Bosque (clean journey without horn alert, tracked after Level 2)
  assert.equal(summary.counts.cleanJourneys, 0);
  // Trigger fresh clean journey progression explicitly after resetting streak
  state = recordTrafficHornAlert(state);
  assert.equal(getRoadSafetySummary(state).counts.cleanStreak, 0);
  for (let i = 0; i < CLEAN_JOURNEY_TARGET; i++) {
    state = recordSafeCrosswalk(state);
  }
  summary = getRoadSafetySummary(state);
  assert.equal(summary.level, 3);
  assert.equal(summary.title, "Guía Vial del Bosque");
  assert.equal(summary.badgeUnlocked, true);
  assert.equal(summary.nextLevel, null);
});

test("roadSafety horn alert resets active streak without revoking earned levels or badge", () => {
  let state = createRoadSafetyState();

  // Earn Level 1 and Level 2
  state = recordSafeCrosswalk(state);
  state = recordSafeCrosswalk(state);
  state = recordSafeCrosswalk(state);
  state = recordStopCompliance(state, { onBike: true });
  state = recordStopCompliance(state, { onBike: true });
  assert.equal(getRoadSafetySummary(state).level, 2);

  // Receive horn alert (susto)
  const before = getRoadSafetySummary(state);
  state = recordTrafficHornAlert(state);
  const after = getRoadSafetySummary(state);

  assert.equal(after.counts.cleanStreak, 0);
  assert.equal(after.counts.hornAlerts, before.counts.hornAlerts + 1);
  assert.equal(after.level, 2);
  assert.deepEqual(after.levels.filter((l) => l.unlocked).map((l) => l.level), [1, 2]);

  // Complete a clean journey to unlock Level 3, then verify another horn alert does NOT revoke it
  state = recordSafeCrosswalk(state);
  state = recordSafeCrosswalk(state);
  state = recordStopCompliance(state, { onBike: true });
  assert.equal(getRoadSafetySummary(state).badgeUnlocked, true);

  state = recordTrafficHornAlert(state);
  const finalSummary = getRoadSafetySummary(state);
  assert.equal(finalSummary.badgeUnlocked, true);
  assert.equal(finalSummary.level, 3);
  assert.equal(finalSummary.counts.cleanStreak, 0);
});

test("roadSafety state is serializable and ignores non-bike stops for Level 2 bike quota", () => {
  let state = createRoadSafetyState();
  state = recordSafeCrosswalk(state);
  state = recordSafeCrosswalk(state);
  state = recordSafeCrosswalk(state);
  state = recordStopCompliance(state, { onBike: false });
  state = recordStopCompliance(state, { onBike: false });
  assert.equal(getRoadSafetySummary(state).level, 1);

  const roundTrip = createRoadSafetyState(JSON.parse(JSON.stringify(state)));
  assert.equal(roundTrip.stopCompliances, 2);
  assert.equal(roundTrip.bikeStops, 0);
  assert.equal(getRoadSafetySummary(roundTrip).level, 1);

  const upgraded = recordStopCompliance(recordStopCompliance(roundTrip, { onBike: true }), {
    onBike: true,
  });
  assert.equal(getRoadSafetySummary(upgraded).level, 2);
});
