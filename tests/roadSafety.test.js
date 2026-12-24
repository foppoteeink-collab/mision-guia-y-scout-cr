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

test("roadSafety streak transitions reset cleanly without touching earned progress", () => {
  let state = createRoadSafetyState();
  // Reach Level 2
  state = recordSafeCrosswalk(recordSafeCrosswalk(recordSafeCrosswalk(state)));
  state = recordStopCompliance(recordStopCompliance(state, { onBike: true }), { onBike: true });
  assert.equal(getRoadSafetySummary(state).level, 2);
  assert.equal(getRoadSafetySummary(state).counts.cleanStreak, 0);

  // Advance streak to 2/3, then interrupt with a horn alert
  state = recordSafeCrosswalk(state);
  state = recordStopCompliance(state, { onBike: true });
  assert.equal(getRoadSafetySummary(state).counts.cleanStreak, 2);
  assert.equal(getRoadSafetySummary(state).progressText, `Racha limpia: 2/${CLEAN_JOURNEY_TARGET}`);

  state = recordTrafficHornAlert(state);
  assert.equal(getRoadSafetySummary(state).counts.cleanStreak, 0);
  assert.equal(getRoadSafetySummary(state).counts.hornAlerts, 1);
  assert.equal(getRoadSafetySummary(state).counts.safeCrosswalks, 4);
  assert.equal(getRoadSafetySummary(state).counts.bikeStops, 3);
  assert.equal(getRoadSafetySummary(state).level, 2);

  // Rebuild streak from 0 -> 3 to unlock Level 3 badge
  state = recordSafeCrosswalk(state);
  state = recordSafeCrosswalk(state);
  state = recordStopCompliance(state, { onBike: false });
  const unlocked = getRoadSafetySummary(state);
  assert.equal(unlocked.level, 3);
  assert.equal(unlocked.badgeUnlocked, true);
  assert.equal(unlocked.counts.cleanJourneys, 1);
});

test("roadSafety preserves earned badge and mid-streak state across JSON persistence", () => {
  // Mid-streak serialization at Level 2
  let mid = createRoadSafetyState();
  mid = recordSafeCrosswalk(mid, { count: 3 });
  mid = recordStopCompliance(mid, { onBike: true, count: 2 });
  mid = recordSafeCrosswalk(mid);
  mid = recordTrafficHornAlert(mid);
  mid = recordSafeCrosswalk(mid);

  const restoredMid = createRoadSafetyState(JSON.parse(JSON.stringify(mid)));
  assert.deepEqual(restoredMid, mid);
  assert.equal(getRoadSafetySummary(restoredMid).level, 2);
  assert.equal(getRoadSafetySummary(restoredMid).counts.cleanStreak, 1);
  assert.equal(getRoadSafetySummary(restoredMid).counts.hornAlerts, 1);

  // Completed badge survives repeated horn alerts and JSON round-trip
  let done = recordStopCompliance(recordSafeCrosswalk(restoredMid), { onBike: true });
  assert.equal(done.badgeUnlocked, true);
  done = recordTrafficHornAlert(recordTrafficHornAlert(recordTrafficHornAlert(done)));
  const restoredDone = createRoadSafetyState(JSON.parse(JSON.stringify(done)));

  assert.equal(restoredDone.badgeUnlocked, true);
  assert.deepEqual(restoredDone.unlockedLevels, [1, 2, 3]);
  assert.equal(restoredDone.cleanStreak, 0);
  assert.equal(restoredDone.hornAlerts, 4);
  assert.ok(restoredDone.cleanJourneys >= 1);

  // Malformed payload degrades safely without crashing or granting invalid levels
  const sanitized = createRoadSafetyState({
    safeCrosswalks: -5,
    bikeStops: "bad",
    unlockedLevels: [99, "1", 2],
    badgeUnlocked: true,
  });
  assert.equal(sanitized.safeCrosswalks, 0);
  assert.equal(sanitized.bikeStops, 0);
  assert.deepEqual(sanitized.unlockedLevels, [1, 2]);
  assert.equal(sanitized.badgeUnlocked, true);
});
