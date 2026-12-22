import * as THREE from "three";
import { DEFAULT_GROUND_Y } from "../config/constants.js";
import { BRANCH_COLORS, GROUP_MISSIONS, ZONES } from "../data/worldData.js";
import {
  applyGroupScarfColorsToAllAvatars,
  createDestRing,
  rebuildPlayerAvatar,
  setAvatarTimeOfDay,
} from "../world/avatarFactory.js";
import { syncCampUpgrades as syncCampUpgradesModule } from "../world/campProps.js";
import { session, state } from "./groupStore.js";

// --- SHARED RUNTIME (replaces the old app.js closure scope) ---
// Mutable primitives / late-bound objects live in `rt`; heavy systems are bound once from main.js.
export const rt = {
  selectedZoneId: ZONES[0].id,
  activeMissionScope: "individual",
  pendingEvidenceAction: null,
  pendingEvidenceMediaData: null,
  terrainBounds: null,
  terrainMeshRoot: null,
  neighborhoodGroup: new THREE.Group(),
  neighborhoodBuildings: [],
  churchPeakPos: null,
  scoutFlagCloth: null,
  valleHorizon: null,
  strategyCamera: null,
  lastBoundaryToastTime: 0,
  mapRadius: 21,
  liveEventSource: null,
  lastSyncTime: 0,
  isMobileSprintOn: false,
  bikeUnlocked: true,
  bikeActive: false,
  campFlameMesh: null,
  isMovingToTarget: false,
  isClickSprinting: false,
  lastClickTime: 0,
  playerLabelEl: null,
  playerAvatarMesh: null,
  scarfMesh: null,
  scarfBorderMesh: null,
  activePath: [],
  labelDisplayMode: "compact", // "compact" | "hidden" (independent game labels switch)
  showSatelliteLabels: true, // independent Google Maps streets & places switch (Satellite view)
  activeBitacoraFilter: "all",
  timeOfDayMode: "day", // "day" | "dusk" | "night"
  minigames: null,
  community: null,
  zoneChallenges: null,
  neighborhoodWindowGlassMat: null,
  streetLampBulbMat: null,
  streetLightHaloMat: null,
  streetLightBulbHaloMat: null,
  streetLightHaloMesh: null,
  streetLightBulbHaloMesh: null,
  selectedEntryAvatar: "scout",
  trafficLanes: [],
  trafficVehicles: [],
  parkedVehicleColliders: [],
  vehicleColliders: [],
  inMinigameArena: false,
  arenaBounds: null,
  arenaSavedPlayer: null,
  arenaSavedTerrainRoot: null,
  arenaHiddenObjects: [],
  minigameSprinting: false,
  enterMinigameArena: null,
  exitMinigameArena: null,
  viewMode: "strategy", // "strategy" | "scout_cam"
  isSoftwareGl: false,
  fireworks: null,
  baseCampGroup: null,
  celebrate: null,
  exploration: null,
  minimap: null,
  chatMessages: [],
  unreadChatCount: 0,
  chatDrawerOpen: false,
  activeMapPings: [],
};

// Shared collections / vectors (stable references)
export const mapCenter = new THREE.Vector3();
export const mapSize = new THREE.Vector3();
export const zoneWorldPositions = new Map();
export const zoneCampProps = new Map();
export const markerElements = new Map();
export const campUpgradeMeshes = new Map();
export const peerActors = [];
export const remotePlayers = new Map(); // Live multiplayer real peers in same Group Number

// Player rig
export const playerGroup = new THREE.Group();
export const playerPos = new THREE.Vector3(0, DEFAULT_GROUND_Y, 0);
export const playerMoveTarget = new THREE.Vector3(0, DEFAULT_GROUND_Y, 0);

// Late-bound three.js scene objects (live ES bindings)
export let scene = null;
export let camera = null;
export let renderer = null;
export let hemiLight = null;
export let sunLight = null;
export let cameraState = null;
export let camTarget = null;
export let nav = null;
export let destRing = null;

export function bindSceneSetup(setup) {
  ({ scene, camera, renderer, hemiLight, sunLight, cameraState } = setup);
  camTarget = setup.camTarget;
}

export function bindNavigation(system) {
  nav = system;
}

export function bindDestRing(sceneRef) {
  destRing = createDestRing(sceneRef);
}

// --- Navigation passthroughs (keep original call signatures) ---
export const isWalkable = (wx, wz, clearance) => {
  if (rt.inMinigameArena && rt.arenaBounds) {
    const pad = Math.max(0.18, clearance || 0);
    return (
      wx >= rt.arenaBounds.minX + pad &&
      wx <= rt.arenaBounds.maxX - pad &&
      wz >= rt.arenaBounds.minZ + pad &&
      wz <= rt.arenaBounds.maxZ - pad
    );
  }
  return nav.isWalkable(wx, wz, clearance);
};
export const getCurbSignedDist = (wx, wz) => {
  if (rt.inMinigameArena) return 1.0;
  return nav && typeof nav.getCurbSignedDist === "function" ? nav.getCurbSignedDist(wx, wz) : null;
};
export const getWalkableGroundY = (wx, wz) => {
  if (rt.inMinigameArena && rt.arenaBounds) {
    return rt.arenaBounds.groundY ?? 0;
  }
  return nav.getWalkableGroundY(wx, wz);
};
export const findNearestWalkable = (wx, wz, maxRadius) => {
  if (rt.inMinigameArena && rt.arenaBounds) {
    const pad = 0.24;
    const cx = THREE.MathUtils.clamp(wx, rt.arenaBounds.minX + pad, rt.arenaBounds.maxX - pad);
    const cz = THREE.MathUtils.clamp(wz, rt.arenaBounds.minZ + pad, rt.arenaBounds.maxZ - pad);
    return new THREE.Vector3(cx, rt.arenaBounds.groundY ?? 0, cz);
  }
  return nav.findNearestWalkable(wx, wz, maxRadius);
};
export const findWalkablePath = (sx, sz, tx, tz, options = undefined) => {
  if (rt.inMinigameArena && rt.arenaBounds) {
    const pad = 0.24;
    const cx = THREE.MathUtils.clamp(tx, rt.arenaBounds.minX + pad, rt.arenaBounds.maxX - pad);
    const cz = THREE.MathUtils.clamp(tz, rt.arenaBounds.minZ + pad, rt.arenaBounds.maxZ - pad);
    return [new THREE.Vector3(cx, rt.arenaBounds.groundY ?? 0, cz)];
  }
  return nav.findWalkablePath(sx, sz, tx, tz, options);
};
export const getPathSurfaceCost = (wx, wz, mode = "walk") => {
  if (rt.inMinigameArena) return 1.0;
  return nav && typeof nav.getPathSurfaceCost === "function"
    ? nav.getPathSurfaceCost(wx, wz, mode)
    : 1.0;
};
export const worldToNavGrid = (wx, wz) => nav.worldToNavGrid(wx, wz);
export const isInAnyPark = (wx, wz) => (rt.inMinigameArena ? false : nav.isInAnyPark(wx, wz));

// --- Avatar helpers bound to the active session/state ---
export function rebuildLocalPlayerAvatar() {
  const built = rebuildPlayerAvatar({
    playerGroup,
    currentAvatarMesh: rt.playerAvatarMesh,
    session,
    state,
    branchColors: BRANCH_COLORS,
  });
  rt.playerAvatarMesh = built.avatarMesh;
  rt.scarfMesh = built.scarfMesh;
  rt.scarfBorderMesh = built.scarfBorderMesh;
  if (rt.playerAvatarMesh && rt.playerAvatarMesh.userData) {
    rt.playerAvatarMesh.userData.bikeActive = Boolean(rt.bikeActive);
    if (rt.playerAvatarMesh.userData.bikeGroup) {
      rt.playerAvatarMesh.userData.bikeGroup.visible = Boolean(rt.bikeActive);
    }
    setAvatarTimeOfDay(rt.playerAvatarMesh, rt.timeOfDayMode || "day");
  }
}

export function applyScarfColorsEverywhere() {
  applyGroupScarfColorsToAllAvatars({
    state,
    playerAvatarMesh: rt.playerAvatarMesh,
    peerActors,
    remotePlayers,
  });
}

// --- World prop sync helpers ---
export function syncCampUpgrades() {
  syncCampUpgradesModule({ groupMissions: GROUP_MISSIONS, state, campUpgradeMeshes });
}

export function syncCommunityEventVisuals() {
  if (rt.community) {
    rt.community.syncCooldownVisibility();
    rt.community.syncTreeGrowthVisuals();
  }
}

