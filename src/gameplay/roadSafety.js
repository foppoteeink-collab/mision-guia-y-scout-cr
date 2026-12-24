// Pure, serializable Road Safety & Education Badge module (zero DOM or Three.js dependencies)

export const CLEAN_JOURNEY_TARGET = 3;

export const ROAD_SAFETY_LEVELS = Object.freeze([
  Object.freeze({
    level: 1,
    id: "peaton_atento",
    name: "Peatón Atento",
    icon: "🚶",
    requirement: "3 cruces limpios por cebra con luz verde",
  }),
  Object.freeze({
    level: 2,
    id: "ciclista_seguro",
    name: "Ciclista Seguro",
    icon: "🚲",
    requirement: "2 pausas en línea de ALTO en bici + 2 cruces seguros",
  }),
  Object.freeze({
    level: 3,
    id: "guia_vial",
    name: "Guía Vial del Bosque",
    icon: "🚦",
    requirement: "1 trayecto limpio sin sustos",
  }),
]);

function toNonNegInt(val) {
  const n = Math.floor(Number(val));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function normalizeUnlockedLevels(raw) {
  if (!Array.isArray(raw)) return [];
  const valid = new Set();
  for (const item of raw) {
    const lvl = Number(item);
    if (lvl === 1 || lvl === 2 || lvl === 3) valid.add(lvl);
  }
  return Array.from(valid).sort((a, b) => a - b);
}

function evaluateUnlockedLevels(state) {
  const unlocked = new Set(normalizeUnlockedLevels(state.unlockedLevels));
  if (state.safeCrosswalks >= 3) {
    unlocked.add(1);
  }
  if (unlocked.has(1) && state.bikeStops >= 2 && state.safeCrosswalks >= 2) {
    unlocked.add(2);
  }
  if (unlocked.has(2) && state.cleanJourneys >= 1) {
    unlocked.add(3);
  }
  return Array.from(unlocked).sort((a, b) => a - b);
}

export function createRoadSafetyState(initial = null) {
  const src = initial && typeof initial === "object" ? initial : {};
  const base = {
    safeCrosswalks: toNonNegInt(src.safeCrosswalks),
    bikeStops: toNonNegInt(src.bikeStops),
    stopCompliances: toNonNegInt(src.stopCompliances),
    cleanStreak: toNonNegInt(src.cleanStreak),
    cleanJourneys: toNonNegInt(src.cleanJourneys),
    hornAlerts: toNonNegInt(src.hornAlerts),
    unlockedLevels: normalizeUnlockedLevels(src.unlockedLevels),
    badgeUnlocked: Boolean(src.badgeUnlocked),
  };
  const unlockedLevels = evaluateUnlockedLevels(base);
  const badgeUnlocked = base.badgeUnlocked || unlockedLevels.includes(3);
  return {
    ...base,
    unlockedLevels,
    badgeUnlocked,
  };
}

export function recordSafeCrosswalk(state, options = {}) {
  const base = createRoadSafetyState(state);
  const amount = Math.max(1, toNonNegInt(options.count ?? 1));
  const safeCrosswalks = base.safeCrosswalks + amount;
  const level2Ready = base.unlockedLevels.includes(2);
  const cleanStreak = level2Ready ? base.cleanStreak + amount : 0;
  const nextCleanJourneys =
    level2Ready && cleanStreak >= CLEAN_JOURNEY_TARGET
      ? base.cleanJourneys + 1
      : base.cleanJourneys;
  const next = {
    ...base,
    safeCrosswalks,
    cleanStreak,
    cleanJourneys: nextCleanJourneys,
  };
  const unlockedLevels = evaluateUnlockedLevels(next);
  return {
    ...next,
    unlockedLevels,
    badgeUnlocked: base.badgeUnlocked || unlockedLevels.includes(3),
  };
}

export function recordStopCompliance(state, options = {}) {
  const base = createRoadSafetyState(state);
  const onBike = options.onBike !== undefined ? Boolean(options.onBike) : true;
  const amount = Math.max(1, toNonNegInt(options.count ?? 1));
  const stopCompliances = base.stopCompliances + amount;
  const bikeStops = onBike ? base.bikeStops + amount : base.bikeStops;
  const level2Ready = base.unlockedLevels.includes(2);
  const cleanStreak = level2Ready ? base.cleanStreak + amount : 0;
  const nextCleanJourneys =
    level2Ready && cleanStreak >= CLEAN_JOURNEY_TARGET
      ? base.cleanJourneys + 1
      : base.cleanJourneys;
  const next = {
    ...base,
    stopCompliances,
    bikeStops,
    cleanStreak,
    cleanJourneys: nextCleanJourneys,
  };
  const unlockedLevels = evaluateUnlockedLevels(next);
  return {
    ...next,
    unlockedLevels,
    badgeUnlocked: base.badgeUnlocked || unlockedLevels.includes(3),
  };
}

export function recordTrafficHornAlert(state) {
  const base = createRoadSafetyState(state);
  // Friendly reset: only resets the active clean-journey streak, never subtracts earned badges or levels
  return {
    ...base,
    cleanStreak: 0,
    hornAlerts: base.hornAlerts + 1,
  };
}

export function getRoadSafetySummary(state) {
  const s = createRoadSafetyState(state);
  const level = s.unlockedLevels.length > 0 ? Math.max(...s.unlockedLevels) : 0;
  const currentMeta =
    level > 0 ? ROAD_SAFETY_LEVELS.find((item) => item.level === level) : null;
  const nextMeta =
    level < 3 ? ROAD_SAFETY_LEVELS.find((item) => item.level === level + 1) : null;

  let progressText = "";
  if (s.badgeUnlocked || level >= 3) {
    progressText = "🚦 Insignia Vial Completa";
  } else if (level === 0) {
    progressText = `Cruces verdes: ${Math.min(3, s.safeCrosswalks)}/3`;
  } else if (level === 1) {
    progressText = `ALTO bici: ${Math.min(2, s.bikeStops)}/2 • Cruces: ${Math.min(2, s.safeCrosswalks)}/2`;
  } else {
    progressText = `Racha limpia: ${Math.min(CLEAN_JOURNEY_TARGET, s.cleanStreak)}/${CLEAN_JOURNEY_TARGET}`;
  }

  return {
    level,
    badgeUnlocked: s.badgeUnlocked,
    title: currentMeta ? currentMeta.name : "Educación Vial",
    icon: currentMeta ? currentMeta.icon : "🛣️",
    nextLevel: nextMeta ? nextMeta.level : null,
    nextLabel: nextMeta ? `${nextMeta.icon} ${nextMeta.name}` : null,
    progressText,
    counts: {
      safeCrosswalks: s.safeCrosswalks,
      bikeStops: s.bikeStops,
      stopCompliances: s.stopCompliances,
      cleanStreak: s.cleanStreak,
      cleanJourneys: s.cleanJourneys,
      hornAlerts: s.hornAlerts,
    },
    levels: ROAD_SAFETY_LEVELS.map((meta) => {
      const unlocked = s.unlockedLevels.includes(meta.level);
      let progress = 0;
      let target = 1;
      if (meta.level === 1) {
        progress = Math.min(3, s.safeCrosswalks);
        target = 3;
      } else if (meta.level === 2) {
        progress = Math.min(2, s.bikeStops) + Math.min(2, s.safeCrosswalks);
        target = 4;
      } else if (meta.level === 3) {
        progress = unlocked ? CLEAN_JOURNEY_TARGET : Math.min(CLEAN_JOURNEY_TARGET, s.cleanStreak);
        target = CLEAN_JOURNEY_TARGET;
      }
      return {
        ...meta,
        unlocked,
        progress,
        target,
      };
    }),
  };
}
