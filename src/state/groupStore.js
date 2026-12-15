import { ERAS } from "../data/worldData.js";
import { SESSION_KEY } from "../config/constants.js";
import { getGroupScarfColors } from "../world/avatarFactory.js";

// --- GROUP & SESSION STATE (localStorage-backed, shared via live ES bindings) ---
export let hasPendingOfflineSync = false;
export function setPendingOfflineSync(value) {
  hasPendingOfflineSync = Boolean(value);
}

export function loadSession() {
  try {
    const saved = localStorage.getItem(SESSION_KEY);
    if (saved) {
      return {
        playerName: "Juan Diego",
        groupNumber: 10,
        branch: "tropa",
        avatarType: "scout",
        role: "joven",
        leaderPin: "",
        ...JSON.parse(saved),
      };
    }
  } catch {
    // ignore
  }
  return {
    playerName: "Juan Diego",
    groupNumber: 10,
    branch: "tropa",
    avatarType: "scout",
    role: "joven",
    leaderPin: "",
  };
}

export function saveSession() {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function groupStorageKey(groupNum) {
  return `escultismocraft_cr_group_${groupNum}_v1`;
}

export function createDefaultGroupState() {
  return {
    version: 0,
    updatedAt: 0,
    xp: 0,
    communityPoints: 0,
    completedZones: [],
    completedEvents: [],
    eventCooldowns: {},
    completedBranchMissions: [],
    groupMissionProgress: {},
    checkedSteps: {},
    bitacora: [],
    fogReveals: [],
    fogDataUrl: null,
    treeState: {
      stage: 0,
      lastCareDate: null,
      treesBloomed: 0,
    },
    groupConfig: {
      scarfPrimary: "#16a34a",
      scarfBorder: "#facc15",
    },
  };
}


export function loadGroupState(groupNum) {
  try {
    const saved = localStorage.getItem(groupStorageKey(groupNum));
    if (saved) return { ...createDefaultGroupState(), ...JSON.parse(saved) };
  } catch {
    // ignore
  }
  return createDefaultGroupState();
}

export function saveGroupState() {
  try {
    localStorage.setItem(groupStorageKey(session.groupNumber), JSON.stringify(state));
  } catch {
    // If localStorage is near quota due to legacy fogDataUrl, drop fogDataUrl (fogReveals is compact!)
    try {
      const compact = { ...state, fogDataUrl: null };
      localStorage.setItem(groupStorageKey(session.groupNumber), JSON.stringify(compact));
    } catch {
      // ignore
    }
  }
}

export let session = loadSession();
export let state = loadGroupState(session.groupNumber);

export function setSession(next) {
  session = next;
}

export function setState(next) {
  state = next;
}

export function getCurrentEra() {
  let current = ERAS[0];
  for (const era of ERAS) {
    if (state.xp >= era.minXp) current = era;
  }
  return current;
}

// Scarf colors of the active group state (zero-arg helper for UI & world code)
export function getActiveScarfColors() {
  return getGroupScarfColors(state);
}
