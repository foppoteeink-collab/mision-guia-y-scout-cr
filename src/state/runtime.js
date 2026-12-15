import * as THREE from "three";
import { DEFAULT_GROUND_Y } from "../config/constants.js";
import { BRANCH_COLORS, GROUP_MISSIONS, ZONES } from "../data/worldData.js";
import {
  applyGroupScarfColorsToAllAvatars,
  createDestRing,
  rebuildPlayerAvatar,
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
  campFlameMesh: null,
  isMovingToTarget: false,
  isClickSprinting: false,
  lastClickTime: 0,
  playerLabelEl: null,
  playerAvatarMesh: null,
  scarfMesh: null,
  scarfBorderMesh: null,
  activePath: [],
  labelDisplayMode: "compact", // "compact" | "hidden" | "normal"
  activeBitacoraFilter: "all",
  timeOfDayMode: "day", // "day" | "dusk" | "night"
  minigames: null,
  community: null,
  zoneChallenges: null,
  neighborhoodWindowGlassMat: null,
  streetLampBulbMat: null,
  streetLightHaloMat: null,
  streetLightHaloMesh: null,
  streetLightBulbHaloMesh: null,
  selectedEntryAvatar: "scout",
  trafficLanes: [],
  trafficVehicles: [],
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
export let fog = null;
export let destRing = null;

export function bindSceneSetup(setup) {
  ({ scene, camera, renderer, hemiLight, sunLight, cameraState } = setup);
  camTarget = setup.camTarget;
}

export function bindNavigation(system) {
  nav = system;
}

export function bindFog(system) {
  fog = system;
}

export function bindDestRing(sceneRef) {
  destRing = createDestRing(sceneRef);
}

// --- Navigation passthroughs (keep original call signatures) ---
export const isWalkable = (wx, wz, clearance) => nav.isWalkable(wx, wz, clearance);
export const getWalkableGroundY = (wx, wz) => nav.getWalkableGroundY(wx, wz);
export const findNearestWalkable = (wx, wz, maxRadius) => nav.findNearestWalkable(wx, wz, maxRadius);
export const findWalkablePath = (sx, sz, tx, tz) => nav.findWalkablePath(sx, sz, tx, tz);
export const worldToNavGrid = (wx, wz) => nav.worldToNavGrid(wx, wz);
export const isInAnyPark = (wx, wz) => nav.isInAnyPark(wx, wz);

// --- Fog of war passthroughs ---
export const revealAtWorldPos = (x, z, forceSave) => fog.revealAtWorldPos(x, z, forceSave);
export const paintFogReveal = (x, z, r) => fog.paintFogReveal(x, z, r);
export const applyFogReveals = (reveals, syncNow) => fog.applyFogReveals(reveals, syncNow);
export const reloadGroupFogVisuals = () => fog.reloadGroupFogVisuals();
export const flushPendingFogReveals = () => fog.flushPendingFogReveals();
export const updateExplorePercentage = () => fog.updateExplorePercentage();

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

