import "./styles/main.css";
import * as THREE from "three";
import { AVATAR_SCALE, CLIENT_ID, DEFAULT_GROUND_Y, DEFAULT_SIDEWALK_Y, MINI_PLANCHE, NAV_RES } from "./config/constants.js";
import {
  BRANCH_COLORS,
  BRANCH_LABELS,
  COMMUNITY_EVENTS,
  GROUP_MISSIONS,
  SIMULATED_PEERS,
  ZONES,
} from "./data/worldData.js";
import { playClickPop, playSuccessFanfare } from "./audio/soundEngine.js";
import {
  createSceneSetup,
  getNextLowerPixelRatioStep,
  ISO_HORIZ_DIST,
  ISO_HEIGHT,
  updateSunShadowFrustum,
} from "./world/sceneSetup.js";
import { getTimeOfDayPreset } from "./world/lightingPresets.js";
import { createScoutAvatar, animateScoutAvatar } from "./world/avatarFactory.js";
import {
  createNavigationSystem,
  syncSidewalkHeights,
  sealEnclosedMicroGaps,
} from "./world/navigation.js";
import { loadTerrainModel, clearRoadAndParkObstacles } from "./world/terrainLoader.js";
import {
  createMiniPlancheCourt,
  createNorthernPlayground,
  createParkFountainAndFlora,
  populateCostaRicanTrees,
  updateParkEnvironment,
} from "./world/environment.js";
import { populateNeighborhoodBuildings } from "./world/neighborhood.js";
import {
  resetTreeColliders,
  setFloraWorldContext,
  updateFloraShadowAndLod,
} from "./world/costaRicanFlora.js";
import { mergeStaticGroupByMaterial } from "./world/staticBatcher.js";
import { createElBosqueChurchComplex } from "./world/elBosqueChurch.js";
import { createParqueDelGrafitti } from "./world/parqueDelGrafitti.js";
import { createTiribiRiverSector } from "./world/tiribiRiverSector.js";
import {
  populateParkedVehicles,
  initTrafficVehicles,
  populateStreetDetails,
  updateTrafficVehicles,
  getActiveTrafficControlsSnapshot,
  findBoardableLaPeriBus,
  canAlightLaPeriBus,
  resolveLaPeriRideTransition,
  resolveSafeBusAlightPosition,
} from "./world/traffic.js";
import {
  createRoadSafetyState,
  recordSafeCrosswalk,
  recordStopCompliance,
  recordTrafficHornAlert,
  getRoadSafetySummary,
} from "./gameplay/roadSafety.js";
import { createValleCentralHorizon } from "./world/worldHorizon.js";
import { createScoutFireworksSystem } from "./world/fireworks.js";
import { computeCameraPose, computeScoutCamClearance } from "./world/cameraController.js";
import { createSectorVisibilityController } from "./world/distanceCulling.js";
import {
  createZoneMarkers,
  createCampUpgrades,
  createSimulatedPeers,
} from "./world/campProps.js";
import {
  createElBosqueLandmarks,
  initNeighborhoodWalkers,
  initParkFauna,
  updateNeighborhoodWalkers,
  updateParkFauna,
  updateSimulatedPeers,
} from "./world/livingWorld.js";
import { isSafePedestrianPoint, snapToSafePedestrian } from "./world/pedestrians.js";
import { createMinigamesController } from "./gameplay/minigames.js";
import { createMinigameLobbyController } from "./ui/minigameLobby.js";
import { createCommunityController } from "./gameplay/community.js";
import { createZoneChallengesController } from "./gameplay/zoneChallenges.js";
import {
  HIDDEN_COLLECTIBLES,
  getPatrolById,
  normalizePatrolId,
} from "./gameplay/neighborhoodExploration.js";
import { createExplorationWorldController } from "./world/explorationProps.js";
import { createTactileMinimapController } from "./ui/minimap.js";
import {
  session,
  state,
  saveGroupState,
  getActiveScarfColors,
} from "./state/groupStore.js";
import {
  rt,
  bindSceneSetup,
  bindNavigation,
  bindDestRing,
  scene,
  camera,
  renderer,
  sunLight,
  cameraState,
  camTarget,
  nav,
  destRing,
  playerGroup,
  playerPos,
  remotePlayers,
  mapCenter,
  mapSize,
  zoneWorldPositions,
  zoneCampProps,
  markerElements,
  campUpgradeMeshes,
  peerActors,
  isWalkable,
  getWalkableGroundY,
  findNearestWalkable,
  worldToNavGrid,
  isInAnyPark,
  rebuildLocalPlayerAvatar,
} from "./state/runtime.js";
import {
  canvasContainer,
  satelliteLabelsLayer,
  markersLayer,
  loadingOverlay,
  loadingStatus,
  loadingBar,
  compassDialEl,
  sidePanel,
  setTogglePanelBtnState,
  openGamesLobbyBtn,
  minigameLobbyModal,
  minimapWidgetEl,
  minimapCanvasEl,
  minimapToggleBtn,
  minimapDistanceBadgeEl,
  minimapSectorNameEl,
  fullMapModalEl,
  fullMapCanvasEl,
  fullMapCloseBtn,
  fullMapDistanceBadgeEl,
  perfBadgeEl,
  showMapToast,
} from "./ui/domRefs.js";
import {
  beginFloatingMarkerFrame,
  flushFloatingMarkers,
  projectToScreen,
  updateFloatingMarkers,
} from "./ui/markers.js";
import { createSatelliteLabelsController } from "./ui/satelliteLabels.js";
import {
  clearActivePath,
  initInputControls,
  setBikeActive,
  updatePlayerMovement,
  walkPlayerTo,
} from "./controls/inputController.js";
import {
  connectLiveRoom,
  initMultiplayerControls,
  pushGroupUpdate,
  sendGroupChat,
  syncSelfToServer,
  updateRemotePlayers,
} from "./network/multiplayerClient.js";
import { openCommunityEventModal } from "./ui/evidenceModal.js";
import { initEvidenceModal } from "./ui/evidenceModal.js";
import { initEntryModal } from "./ui/entryModal.js";
import {
  renderAllUI,
  selectZone,
  initHudControls,
  autoSelectNearbyZone,
} from "./ui/hudRenderer.js";
import { setPendingOfflineSync } from "./state/groupStore.js";

if (typeof window.__setLoadingStage === "function") {
  window.__setLoadingStage("main-loaded");
}

// Register Offline PWA Service Worker only on standalone top-level production origins;
// inside preview iframes / dev / ais-* hosts, safely unregister stale SWs & purge old caches without reload loops.
function isPreviewOrIframeHost() {
  try {
    if (window.self !== window.top) return true;
  } catch {
    return true;
  }
  try {
    const host = String(window.location?.hostname || "").toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.startsWith("ais-dev-") ||
      host.startsWith("ais-pre-")
    );
  } catch {
    return true;
  }
}

try {
  if ("serviceWorker" in navigator) {
    if (import.meta.env.PROD && !isPreviewOrIframeHost()) {
      window.addEventListener("load", () => {
        try {
          navigator.serviceWorker
            .register("./sw.js")
            .then((reg) => {
              reg.update().catch(() => {});
            })
            .catch(() => {});
        } catch {
          // ignore
        }
      });
      let refreshing = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });
    } else {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => {
          for (const reg of registrations) reg.unregister().catch(() => {});
        })
        .catch(() => {});
      if ("caches" in window) {
        caches
          .keys()
          .then((keys) => {
            for (const k of keys) {
              if (k.includes("mision-guia-y-scout")) caches.delete(k).catch(() => {});
            }
          })
          .catch(() => {});
      }
    }
  }
} catch {
  // Ignore SecurityError when Service Worker API is blocked in sandboxed iframes
}

// --- COMUNIDAD VIVA + RETOS DE ZONA (community.js / zoneChallenges.js wiring) ---
function createCommunityEvents() {
  rt.community = createCommunityController({
    scene,
    AVATAR_SCALE,
    COMMUNITY_EVENTS,
    getWalkableGroundY,
    isWalkable,
    findNearestWalkable,
    isSafePedestrian: (wx, wz) => {
      const navData = nav && typeof nav.getNavData === "function" ? nav.getNavData() : null;
      return isWalkable(wx, wz, 0.06) && isSafePedestrianPoint(wx, wz, {
        navData,
        isInAnyPark,
        sampleCurbSignedDist: nav && typeof nav.getCurbSignedDist === "function" ? (x, z) => nav.getCurbSignedDist(x, z) : null,
      }, { curbMargin: 0.05, obsClearance: 0.05 });
    },
    findNearestSidewalk: (wx, wz, maxRadius = 3.0) => {
      const navData = nav && typeof nav.getNavData === "function" ? nav.getNavData() : null;
      const snapped = snapToSafePedestrian(wx, wz, {
        navData,
        isInAnyPark,
        sampleCurbSignedDist: nav && typeof nav.getCurbSignedDist === "function" ? (x, z) => nav.getCurbSignedDist(x, z) : null,
      }, maxRadius, { preferSidewalk: true });
      if (snapped) {
        return new THREE.Vector3(snapped.x, Math.max(getWalkableGroundY(snapped.x, snapped.z), DEFAULT_SIDEWALK_Y), snapped.z);
      }
      return findNearestWalkable(wx, wz, maxRadius);
    },
    showMapToast,
    projectToScreen,
    markersLayer,
    walkPlayerTo,
    getPlayerPos: () => playerPos,
    // FIX: read the real active azimuth (old code referenced an undefined `cameraYaw`)
    getCameraYaw: () => cameraState.currentAzimuth,
    playClickPop,
    playSuccessFanfare,
    getBaseCampPos: () => zoneWorldPositions.get("fogon") || findNearestWalkable(-2.2, -1.2),
    getCooldownMap: () => state.eventCooldowns || {},
    setCooldownTimestamp: (evtId, ts) => {
      state.eventCooldowns = state.eventCooldowns || {};
      state.eventCooldowns[evtId] = ts;
      saveGroupState();
      pushGroupUpdate({
        patch: { eventCooldowns: { [evtId]: ts } },
      });
    },
    getTreeState: () => state.treeState || { stage: 0, lastCareDate: null, treesBloomed: 0 },
    setTreeState: (nextTreeState, replace = false) => {
      state.treeState = {
        stage: nextTreeState.stage || 0,
        lastCareDate: nextTreeState.lastCareDate || null,
        treesBloomed: nextTreeState.treesBloomed || 0,
      };
      saveGroupState();
      pushGroupUpdate({
        replaceTreeState: replace,
        summary:
          state.treeState.stage >= 4
            ? "🌸 ¡El Roble de Sabana del grupo floreció!"
            : `🌿 Cuidó el Roble de Sabana (Etapa ${state.treeState.stage}/4)`,
        patch: { treeState: state.treeState },
      });
    },
    onOpenValidationModal: (evt, displayName, customTitle = null) => {
      openCommunityEventModal({
        ...evt,
        title:
          customTitle ||
          (evt.npcType === "elder"
            ? `Acompañamiento Seguro: ${displayName} hasta su casa`
            : evt.npcType === "dog"
            ? `Rescate de ${displayName} hasta su familia`
            : evt.title),
      });
    },
    onStateChanged: () => renderAllUI(),
  });
  rt.community.initEvents();
  rt.zoneChallenges = createZoneChallengesController({
    showMapToast,
    playClickPop,
    playSuccessFanfare,
  });
}

// --- LANDMARK QUEST MODAL & HIDDEN COLLECTIBLES ---
function openLandmarkQuestModal(lm) {
  if (!lm) return;
  const modal = document.getElementById("challenge-modal");
  const iconEl = document.getElementById("ch-icon");
  const titleEl = document.getElementById("ch-title");
  const subEl = document.getElementById("ch-subtitle");
  const bodyEl = document.getElementById("ch-body");
  const closeBtn = document.getElementById("ch-close-btn");
  if (!modal || !bodyEl) return;

  const alreadyDone = (state.completedLandmarks || []).includes(lm.id);
  if (iconEl) iconEl.textContent = lm.icon;
  if (titleEl) titleEl.textContent = lm.title;
  if (subEl) {
    subEl.textContent = alreadyDone
      ? `✅ Ya completada • ${lm.sector}`
      : `${lm.sector} • +${lm.xpReward} XP • +${lm.patrolPoints} pts Patrulla`;
  }

  bodyEl.innerHTML = "";
  const storyP = document.createElement("p");
  storyP.className = "ch-story";
  storyP.textContent = lm.story;
  bodyEl.appendChild(storyP);

  const promptP = document.createElement("p");
  promptP.style.cssText = "font-size:13px;font-weight:700;color:#fef3c7;margin:10px 0;";
  promptP.textContent = lm.challengePrompt;
  bodyEl.appendChild(promptP);

  const feedbackEl = document.createElement("div");
  feedbackEl.className = "ch-feedback";
  feedbackEl.style.cssText = "margin-top:10px;font-size:12.5px;line-height:1.4;min-height:20px;";

  const optionsWrap = document.createElement("div");
  optionsWrap.style.cssText = "display:flex;flex-direction:column;gap:8px;";

  let resolved = false;
  lm.options.forEach((opt) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-secondary";
    btn.style.cssText = "text-align:left;padding:10px 12px;line-height:1.35;white-space:normal;";
    btn.textContent = opt.text;
    btn.addEventListener("click", () => {
      if (resolved) return;
      if (!opt.correct) {
        playClickPop();
        btn.style.borderColor = "#f87171";
        btn.style.background = "rgba(127, 29, 29, 0.45)";
        feedbackEl.style.color = "#fca5a5";
        feedbackEl.textContent = `⚠️ ${opt.feedback}`;
        return;
      }

      resolved = true;
      btn.style.borderColor = "#4ade80";
      btn.style.background = "rgba(22, 163, 74, 0.42)";
      feedbackEl.style.color = "#86efac";
      feedbackEl.textContent = `✅ ${opt.feedback}`;

      if (!alreadyDone) {
        const patrolId = normalizePatrolId(session.patrol);
        const patrolObj = getPatrolById(patrolId);
        state.completedLandmarks = state.completedLandmarks || [];
        state.completedLandmarks.push(lm.id);
        state.xp += lm.xpReward;
        state.communityPoints = (state.communityPoints || 0) + (lm.communityPoints || 0);
        state.patrolScores = state.patrolScores || { aguilas: 0, jaguares: 0, quetzales: 0, tucanes: 0 };
        state.patrolScores[patrolId] = (state.patrolScores[patrolId] || 0) + lm.patrolPoints;

        const bitacoraEntry = {
          id: `b_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ts: Date.now(),
          icon: lm.icon,
          title: lm.title,
          author: session.playerName,
          branch: BRANCH_LABELS[session.branch],
          mode: "🗺️ Exploración El Bosque",
          note: `Completó el reto en ${lm.name} sumando +${lm.patrolPoints} pts para ${patrolObj.name}.`,
          thumb: null,
          xp: lm.xpReward,
          date: new Date().toLocaleDateString("es-CR"),
          status: "approved",
          reviewedBy: "Reto del Barrio",
        };
        state.bitacora = state.bitacora || [];
        state.bitacora.unshift(bitacoraEntry);
        if (state.bitacora.length > 40) state.bitacora.pop();

        saveGroupState();
        pushGroupUpdate({
          summary: `${lm.icon} Completó ${lm.name} (+${lm.xpReward} XP • +${lm.patrolPoints} pts ${patrolObj.name})`,
          xpDelta: lm.xpReward,
          communityPointsDelta: lm.communityPoints || 0,
          patrolPointsDelta: { [patrolId]: lm.patrolPoints },
          patch: { completedLandmarks: state.completedLandmarks },
          bitacoraEntries: [bitacoraEntry],
        });
        sendGroupChat(`${lm.icon} ¡Completé el reto en ${lm.name} (+${lm.patrolPoints} pts ${patrolObj.name})!`, {
          includePing: false,
          kind: "chat",
        });
        if (rt.exploration) rt.exploration.syncFromState();
        rebuildLocalPlayerAvatar();
        renderAllUI();
        playSuccessFanfare();
        if (rt.celebrate) rt.celebrate(playerPos.x, playerPos.z);
        showMapToast(`🏅 ¡${lm.name} completado! +${lm.xpReward} XP • +${lm.patrolPoints} pts ${patrolObj.name}`, 3600);
      } else {
        playSuccessFanfare();
      }

      const doneBtn = document.createElement("button");
      doneBtn.type = "button";
      doneBtn.className = "btn-primary";
      doneBtn.style.marginTop = "12px";
      doneBtn.textContent = "⚜️ Continuar Exploración";
      doneBtn.addEventListener("click", () => {
        modal.classList.add("hidden");
        playClickPop();
      });
      bodyEl.appendChild(doneBtn);
    });
    optionsWrap.appendChild(btn);
  });

  bodyEl.appendChild(optionsWrap);
  bodyEl.appendChild(feedbackEl);

  if (closeBtn) {
    closeBtn.onclick = () => {
      modal.classList.add("hidden");
      playClickPop();
    };
  }
  modal.classList.remove("hidden");
}

rt.openLandmarkQuest = openLandmarkQuestModal;

function handleCollectSecret(item, worldPos) {
  if (!item) return;
  state.collectedSecrets = state.collectedSecrets || [];
  if (state.collectedSecrets.includes(item.id)) return;

  const prevCount = state.collectedSecrets.length;
  state.collectedSecrets.push(item.id);
  const nextCount = state.collectedSecrets.length;
  const patrolId = normalizePatrolId(session.patrol);
  const patrolObj = getPatrolById(patrolId);

  state.xp += item.xpReward;
  state.patrolScores = state.patrolScores || { aguilas: 0, jaguares: 0, quetzales: 0, tucanes: 0 };
  state.patrolScores[patrolId] = (state.patrolScores[patrolId] || 0) + item.patrolPoints;

  const bitacoraEntry = {
    id: `b_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ts: Date.now(),
    icon: item.icon,
    title: `Tesoro: ${item.name}`,
    author: session.playerName,
    branch: BRANCH_LABELS[session.branch],
    mode: "🧭 Secreto de Barrio",
    note: `Encontró ${item.name} (${nextCount}/${HIDDEN_COLLECTIBLES.length}) para ${patrolObj.name}.`,
    thumb: null,
    xp: item.xpReward,
    date: new Date().toLocaleDateString("es-CR"),
    status: "approved",
    reviewedBy: "Exploración",
  };
  state.bitacora = state.bitacora || [];
  state.bitacora.unshift(bitacoraEntry);
  if (state.bitacora.length > 40) state.bitacora.pop();

  saveGroupState();
  pushGroupUpdate({
    summary: `${item.icon} Encontró ${item.name} (${nextCount}/${HIDDEN_COLLECTIBLES.length})`,
    xpDelta: item.xpReward,
    patrolPointsDelta: { [patrolId]: item.patrolPoints },
    patch: { collectedSecrets: state.collectedSecrets },
    bitacoraEntries: [bitacoraEntry],
  });
  sendGroupChat(`${item.icon} ¡Encontré el tesoro "${item.name}" (${nextCount}/${HIDDEN_COLLECTIBLES.length})!`, {
    includePing: false,
    kind: "chat",
  });
  if (rt.exploration) rt.exploration.syncFromState();
  rebuildLocalPlayerAvatar();
  renderAllUI();
  playSuccessFanfare();
  if (rt.celebrate) rt.celebrate(worldPos?.x ?? playerPos.x, worldPos?.z ?? playerPos.z);

  let unlockBonus = "";
  if (prevCount < 1 && nextCount >= 1) unlockBonus = " • 🔓 ¡Linterna Campo desbloqueada en Ajustes!";
  else if (prevCount < 2 && nextCount >= 2) unlockBonus = " • 🔓 ¡Brújula Dorada desbloqueada en Ajustes!";
  showMapToast(
    `${item.icon} ¡${item.name} (${nextCount}/${HIDDEN_COLLECTIBLES.length})! +${item.xpReward} XP • +${item.patrolPoints} pts ${patrolObj.name}${unlockBonus}`,
    4200
  );
}

// --- MINIJUEGOS (minigames.js wiring + Arena Isolation) ---
function setMarkersLayerVisible(visible) {
  if (markersLayer) {
    markersLayer.style.display = visible ? "" : "none";
  }
  if (satelliteLabelsLayer && !visible) {
    satelliteLabelsLayer.classList.remove("is-visible");
  }
}

const _desiredCam = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();
const _currentLook = new THREE.Vector3();
let _hasInitLook = false;

function snapCameraImmediate() {
  if (!camera || !camTarget || !cameraState) return;
  const activeViewMode = rt.strategyCamera ? rt.strategyCamera.getViewMode() : rt.viewMode;
  const activeCamMode = rt.strategyCamera
    ? rt.strategyCamera.getCameraMode()
    : rt.inMinigameArena
      ? "minigame"
      : "exploration";
  const pose = computeCameraPose({
    viewMode: activeViewMode,
    cameraMode: activeCamMode,
    camTarget,
    playerPos,
    currentAzimuth: cameraState.currentAzimuth,
    zoom: cameraState.zoom,
    isoHorizDist: ISO_HORIZ_DIST,
    isoHeight: ISO_HEIGHT,
    laPeriRiding: Boolean(rt.laPeriRiding && !rt.inMinigameArena),
    laPeriRideBlend: rt.inMinigameArena ? 0 : (rt.laPeriCamBlend || 0),
  });
  camera.position.set(pose.camX, pose.camY, pose.camZ);
  _currentLook.set(pose.lookX, pose.lookY, pose.lookZ);
  _hasInitLook = true;
  camera.lookAt(_currentLook);
  camera.updateMatrixWorld(true);
}

export function enterMinigameArena(bounds = {}, cameraPreset = {}) {
  if (!rt.inMinigameArena) {
    rt.arenaSavedPlayer = {
      pos: playerPos.clone(),
      groupRotY: playerGroup.rotation.y,
      avatarRotY: rt.playerAvatarMesh ? rt.playerAvatarMesh.rotation.y : 0,
      groupScale: playerGroup.scale.clone(),
      avatarScale: rt.playerAvatarMesh ? rt.playerAvatarMesh.scale.clone() : null,
    };
    rt.arenaSavedEnv = {
      background: scene.background,
      fog: scene.fog,
    };
    rt.arenaSavedTerrainRoot = rt.terrainMeshRoot;
    const seen = new Set();
    const recordAndHide = (obj) => {
      if (!obj || seen.has(obj)) return;
      if (obj.isLight || obj === playerGroup || obj === destRing || obj.userData?.isMinigameGroup) return;
      seen.add(obj);
      rt.arenaHiddenObjects.push({ obj, visible: obj.visible });
      obj.visible = false;
    };
    scene.children.forEach(recordAndHide);
    [
      rt.terrainMeshRoot,
      rt.neighborhoodGroup,
      rt.campFlameMesh,
      rt.scoutFlagCloth,
      rt.streetLightHaloMesh,
      rt.streetLightBulbHaloMesh,
    ].forEach(recordAndHide);
  }

  rt.inMinigameArena = true;
  document.body.classList.add("in-minigame-arena");

  // Coherent Parque El Bosque sky & seamless horizon fog (single source of truth from lightingPresets)
  const todPreset = getTimeOfDayPreset(rt.timeOfDayMode || "day");
  scene.background = new THREE.Color(todPreset.backgroundHex);
  const arenaFogNear = todPreset.mode === "night" ? 22 : todPreset.mode === "dusk" ? 24 : 26;
  const arenaFogFar = todPreset.mode === "night" ? 58 : todPreset.mode === "dusk" ? 60 : 66;
  scene.fog = new THREE.Fog(todPreset.fogHex, arenaFogNear, arenaFogFar);

  // Proportionally scale player avatar for the 14×8 court (~0.45 base scale, ~5× overworld)
  if (typeof cameraPreset.targetAvatarScale === "number" && cameraPreset.targetAvatarScale > 0) {
    const baseAvatarScale =
      rt.arenaSavedPlayer?.avatarScale && rt.arenaSavedPlayer.avatarScale.x > 0.001
        ? rt.arenaSavedPlayer.avatarScale.x
        : rt.playerAvatarMesh && rt.playerAvatarMesh.scale.x > 0.001
          ? rt.playerAvatarMesh.scale.x
          : 0.09;
    const mult = cameraPreset.targetAvatarScale / baseAvatarScale;
    playerGroup.scale.setScalar(mult);
  }
  rt.arenaBounds = {
    minX: bounds.minX ?? -7,
    maxX: bounds.maxX ?? 7,
    minZ: bounds.minZ ?? -4,
    maxZ: bounds.maxZ ?? 4,
    groundY: bounds.groundY ?? 0,
  };
  if (bounds.floorMesh) {
    rt.terrainMeshRoot = bounds.floorMesh;
  }

  clearActivePath();
  setBikeActive(false, { silent: true });
  dismountLaPeriBus({ forced: true, silent: true });

  setMarkersLayerVisible(false);
  if (rt.exploration) rt.exploration.setVisible(false);
  if (rt.minimap) rt.minimap.setVisible(false);

  if (typeof cameraPreset.spawnX === "number" && typeof cameraPreset.spawnZ === "number") {
    const py = rt.arenaBounds.groundY;
    playerPos.set(cameraPreset.spawnX, py, cameraPreset.spawnZ);
    playerGroup.position.copy(playerPos);
    if (typeof cameraPreset.spawnRotY === "number") {
      if (rt.playerAvatarMesh) rt.playerAvatarMesh.rotation.y = cameraPreset.spawnRotY;
      else playerGroup.rotation.y = cameraPreset.spawnRotY;
    }
    camTarget.copy(playerPos);
  }

  const mergedCamBounds = {
    minX: rt.arenaBounds.minX,
    maxX: rt.arenaBounds.maxX,
    minZ: rt.arenaBounds.minZ,
    maxZ: rt.arenaBounds.maxZ,
    ...cameraPreset,
    snap: true,
  };
  if (typeof mergedCamBounds.zoom === "number") {
    cameraState.zoom = mergedCamBounds.zoom;
  }
  if (rt.strategyCamera) {
    rt.strategyCamera.setCameraMode("minigame", mergedCamBounds);
  }
  snapCameraImmediate();
}

export function exitMinigameArena() {
  const wasArena = rt.inMinigameArena;
  document.body.classList.remove("in-minigame-arena");
  if (wasArena) {
    if (rt.arenaSavedEnv) {
      scene.background = rt.arenaSavedEnv.background;
      scene.fog = rt.arenaSavedEnv.fog;
      rt.arenaSavedEnv = null;
    }
    rt.terrainMeshRoot = rt.arenaSavedTerrainRoot;
    rt.arenaSavedTerrainRoot = null;
    for (const item of rt.arenaHiddenObjects) {
      if (item && item.obj) item.obj.visible = item.visible;
    }
    rt.arenaHiddenObjects = [];
    rt.inMinigameArena = false;
    rt.arenaBounds = null;
    rt.minigameSprinting = false;

    if (rt.arenaSavedPlayer) {
      rt.isMovingToTarget = false;
      rt.activePath = [];
      if (destRing) destRing.visible = false;
      if (rt.arenaSavedPlayer.groupScale) {
        playerGroup.scale.copy(rt.arenaSavedPlayer.groupScale);
      } else {
        playerGroup.scale.set(1, 1, 1);
      }
      if (rt.playerAvatarMesh && rt.arenaSavedPlayer.avatarScale) {
        rt.playerAvatarMesh.scale.copy(rt.arenaSavedPlayer.avatarScale);
      }
      playerPos.copy(rt.arenaSavedPlayer.pos);
      playerGroup.position.copy(playerPos);
      playerGroup.rotation.y = rt.arenaSavedPlayer.groupRotY;
      if (rt.playerAvatarMesh) {
        rt.playerAvatarMesh.rotation.y = rt.arenaSavedPlayer.avatarRotY;
      }
      camTarget.copy(playerPos);
      rt.arenaSavedPlayer = null;
    }
  }

  setMarkersLayerVisible(true);
  if (rt.exploration) rt.exploration.setVisible(true);
  if (rt.minimap) rt.minimap.setVisible(true);
  if (rt.strategyCamera) {
    rt.strategyCamera.setCameraMode("exploration", { snap: wasArena });
  }
  if (wasArena) {
    snapCameraImmediate();
  }
}

rt.enterMinigameArena = enterMinigameArena;
rt.exitMinigameArena = exitMinigameArena;

function initMinigames() {
  rt.minigames = createMinigamesController({
    scene,
    MINI_PLANCHE,
    createScoutAvatar,
    getWalkableGroundY,
    isWalkable,
    findNearestWalkable,
    animateScoutAvatar,
    showMapToast,
    projectToScreen,
    markersLayer,
    walkPlayerTo,
    getPlayerPos: () => playerPos,
    getPlayerGroup: () => playerGroup,
    getPlayerAvatarMesh: () => rt.playerAvatarMesh,
    getCamera: () => camera,
    getDomElement: () => renderer.domElement,
    getTimeOfDay: () => rt.timeOfDayMode || "day",
    setMinigameSprinting: (flag) => {
      rt.minigameSprinting = Boolean(flag);
    },
    onDismountBike: () => {
      setBikeActive(false, { silent: true });
    },
    enterMinigameArena,
    exitMinigameArena,
    setMarkersLayerVisible,
    setCameraMode: (mode, bounds) => {
      if (rt.strategyCamera) {
        rt.strategyCamera.setCameraMode(mode, bounds);
      }
    },
    onPlayerTeleport: (wx, wz) => {
      clearActivePath();
      const py = getWalkableGroundY(wx, wz);
      playerPos.set(wx, py, wz);
      playerGroup.position.copy(playerPos);
      camTarget.copy(playerPos);
    },
    onCameraZoomOverride: (z) => {
      cameraState.zoom = z;
    },
    onAwardReward: (xp, commPts, icon, title, note) => {
      const patrolId = normalizePatrolId(session.patrol);
      const patrolPts = 30;
      state.xp += xp;
      state.communityPoints = (state.communityPoints || 0) + commPts;
      state.patrolScores = state.patrolScores || { aguilas: 0, jaguares: 0, quetzales: 0, tucanes: 0 };
      state.patrolScores[patrolId] = (state.patrolScores[patrolId] || 0) + patrolPts;
      const bitacoraEntry = {
        id: `b_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ts: Date.now(),
        icon,
        title,
        author: session.playerName,
        branch: BRANCH_LABELS[session.branch],
        mode: "🎮 Minijuego vs Bots",
        note,
        thumb: null,
        xp,
        date: new Date().toLocaleDateString("es-CR"),
      };
      state.bitacora = state.bitacora || [];
      state.bitacora.unshift(bitacoraEntry);
      if (state.bitacora.length > 40) state.bitacora.pop();
      saveGroupState();
      pushGroupUpdate({
        summary: `${icon} ${title} (+${xp} XP)`,
        xpDelta: xp,
        communityPointsDelta: commPts,
        patrolPointsDelta: { [patrolId]: patrolPts },
        bitacoraEntries: [bitacoraEntry],
      });
      renderAllUI();
      playSuccessFanfare();
      if (rt.celebrate) rt.celebrate(playerPos.x, playerPos.z);
      showMapToast(`🏆 ¡${title}! +${xp} XP • +${patrolPts} pts Patrulla • +${commPts} pts Comunidad`, 3600);
    },
  });

  rt.minigameLobby = createMinigameLobbyController({
    containerEl: minigameLobbyModal,
    getPlayerProfile: () => {
      const patrol = getPatrolById(normalizePatrolId(session.patrol));
      return {
        name: session.playerName || "Scout",
        groupNumber: session.groupNumber || 10,
        patrolLabel: patrol ? patrol.name : "Águilas",
        avatar: session.avatar || "scout",
      };
    },
    getOnlinePeers: () => {
      const peers = [];
      if (remotePlayers && typeof remotePlayers.forEach === "function") {
        remotePlayers.forEach((p, id) => {
          if (!p) return;
          const patrol = getPatrolById(normalizePatrolId(p.patrol));
          peers.push({
            id,
            name: p.name || "Scout",
            groupNumber: p.groupNumber || session.groupNumber || 10,
            patrolLabel: patrol ? patrol.name : "Tropa",
            avatar: p.avatar || "scout",
          });
        });
      }
      return peers;
    },
    getOnlineCount: () => {
      const remoteCount = remotePlayers && typeof remotePlayers.size === "number" ? remotePlayers.size : 0;
      const simCount = Array.isArray(SIMULATED_PEERS) ? SIMULATED_PEERS.length : 0;
      return Math.max(1, 1 + remoteCount + simCount);
    },
    onLaunchMinigame: (gameId, launchOptions) => {
      sidePanel.classList.add("collapsed");
      setTogglePanelBtnState(false);
      rt.minigames.startMinigameById(gameId, launchOptions);
    },
  });

  rt.openMinigameCatalog = () => {
    playClickPop();
    rt.minigameLobby.openCatalog();
  };

  rt.openMinigameLobby = (gameId, initialOptions) => {
    playClickPop();
    rt.minigameLobby.openGameLobby(gameId, initialOptions);
  };

  if (openGamesLobbyBtn) {
    openGamesLobbyBtn.addEventListener("click", () => {
      sidePanel.classList.add("collapsed");
      setTogglePanelBtnState(false);
      rt.openMinigameCatalog();
    });
  }

  const wireLobbyMinigameBtn = (id, gameId) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener("click", () => {
      sidePanel.classList.add("collapsed");
      setTogglePanelBtnState(false);
      rt.openMinigameLobby(gameId);
    });
  };

  const wireMinigameBtn = (id, starter, collapsePanel = true) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener("click", () => {
      if (collapsePanel) {
        sidePanel.classList.add("collapsed");
        setTogglePanelBtnState(false);
      }
      rt.minigames[starter]();
    });
  };
  wireLobbyMinigameBtn("play-caza-btn", "robando_la_caza");
  wireLobbyMinigameBtn("play-argolla-btn", "argolla_india");
  wireLobbyMinigameBtn("play-kim-btn", "juego_kim");
  wireMinigameBtn("play-rally-btn", "startRallyDeClaves");
  wireMinigameBtn("play-panuelo-btn", "startRobarElPanuelo");

  // Connect live multiplayer room for current Group Number
  connectLiveRoom();
}

let _startupFailed = false;
let _terrainLoadedOnce = false;
let _terrainAttemptId = 0;

function showStartupError(message, onRetry = null) {
  if (loadingStatus) loadingStatus.textContent = message;
  const act = document.getElementById("loading-actions");
  if (!act) return;
  act.dataset.ready = "1";
  act.style.display = "flex";
  act.style.flexWrap = "wrap";
  act.innerHTML = "";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-primary";
  btn.textContent = onRetry ? "Reintentar carga 3D" : "Recargar mapa 3D";
  btn.style.cssText =
    "padding:8px 18px;border-radius:8px;background:#f59e0b;color:#111;font-weight:700;cursor:pointer;border:none;";
  btn.onclick = () => {
    if (onRetry) {
      act.style.display = "none";
      act.dataset.ready = "";
      onRetry();
    } else if (typeof window.__clearCachesAndReload === "function") {
      btn.disabled = true;
      btn.textContent = "Limpiando caché...";
      window.__clearCachesAndReload();
    } else {
      window.location.reload();
    }
  };
  act.appendChild(btn);
}

try {
  if (typeof window.__setLoadingStage === "function") {
    window.__setLoadingStage("scene-init");
  }
  // --- 1) SCENE, LIGHTS, ISOMETRIC CAMERA ---
  const sceneSetup = createSceneSetup({
    canvasContainer,
    defaultGroundY: DEFAULT_GROUND_Y,
    compassDialEl,
    width: window.innerWidth,
    height: window.innerHeight,
  });
  bindSceneSetup(sceneSetup);
  rt.sceneSetup = sceneSetup;
  rt.qualityState = sceneSetup.qualityState;
  rt.isSoftwareGl = Boolean(sceneSetup.isSoftwareGl);

  // Adaptive FPS Governor (EverRealm-style) & Lightweight Perf Badge (?perf=1 or Settings toggle)
  const PERF_WARMUP_MS = 6000;
  const PERF_WINDOW_MS = 4000;
  const PERF_LOW_FPS_THRESHOLD = 38;
  const PERF_REQUIRED_LOW_WINDOWS = 2;

  const initNowMs = performance.now();
  const perfGovernor = {
    warmupMs: PERF_WARMUP_MS,
    windowMs: PERF_WINDOW_MS,
    lowFpsThreshold: PERF_LOW_FPS_THRESHOLD,
    requiredLowWindows: PERF_REQUIRED_LOW_WINDOWS,
    warmupUntilMs: initNowMs + PERF_WARMUP_MS,
    windowStartMs: initNowMs,
    windowFrames: 0,
    lowDprStreak: 0,
    lowShadowStreak: 0,
    smoothedFps: 60,
    lastBadgeMs: 0,
    reset(nowMs = performance.now()) {
      this.windowStartMs = nowMs;
      this.windowFrames = 0;
      this.lowDprStreak = 0;
      this.lowShadowStreak = 0;
    },
    armWarmup(nowMs = performance.now()) {
      this.reset(nowMs);
      this.warmupUntilMs = nowMs + this.warmupMs;
    },
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      const now = performance.now();
      if (document.visibilityState === "visible") {
        perfGovernor.armWarmup(now);
      } else {
        perfGovernor.reset(now);
      }
    });
  }

  rt.setQualityProfile = (profile) => {
    perfGovernor.armWarmup(performance.now());
    const next = sceneSetup.applyQualityRuntime({
      profile,
      timeOfDayMode: rt.timeOfDayMode,
      persist: true,
      governorAdjusted: false,
    });
    rt.qualityState = sceneSetup.qualityState;
    return next;
  };

  const urlPerfParam = (() => {
    try {
      return new URLSearchParams(window.location.search).get("perf") === "1";
    } catch {
      return false;
    }
  })();

  const runPerfAudit = () => {
    const getGeoTris = (geo) => {
      if (!geo) return 0;
      if (geo.index) return geo.index.count / 3;
      if (geo.attributes?.position) return geo.attributes.position.count / 3;
      return 0;
    };

    const totals = {
      visibleMeshes: 0,
      visibleInstanced: 0,
      castShadowMeshes: 0,
      castShadowInstanced: 0,
      visibleMeshTris: 0,
      visibleInstancedTris: 0,
      castShadowMeshTris: 0,
      castShadowInstancedTris: 0,
      hiddenObjects: 0,
    };
    const groups = [];

    const walkGroup = (root, label) => {
      const rec = {
        group: label,
        meshes: 0,
        instanced: 0,
        shMeshes: 0,
        shInstanced: 0,
        meshTris: 0,
        instTris: 0,
        shTris: 0,
        totalTris: 0,
      };
      const visit = (obj, parentVisible) => {
        if (!obj) return;
        const vis = parentVisible && obj.visible !== false;
        if (!vis) {
          totals.hiddenObjects += 1;
          return;
        }
        if (obj.isInstancedMesh) {
          const t = Math.round(getGeoTris(obj.geometry) * (obj.count || 0));
          rec.instanced += 1;
          rec.instTris += t;
          totals.visibleInstanced += 1;
          totals.visibleInstancedTris += t;
          if (obj.castShadow) {
            rec.shInstanced += 1;
            rec.shTris += t;
            totals.castShadowInstanced += 1;
            totals.castShadowInstancedTris += t;
          }
        } else if (obj.isMesh) {
          const t = Math.round(getGeoTris(obj.geometry));
          rec.meshes += 1;
          rec.meshTris += t;
          totals.visibleMeshes += 1;
          totals.visibleMeshTris += t;
          if (obj.castShadow) {
            rec.shMeshes += 1;
            rec.shTris += t;
            totals.castShadowMeshes += 1;
            totals.castShadowMeshTris += t;
          }
        }
        const ch = obj.children;
        for (let i = 0; i < ch.length; i++) {
          visit(ch[i], vis);
        }
      };
      visit(root, true);
      // Per-child breakdown (top 6 by triangles) so anonymous/large groups can be traced to their source module
      const kids = [];
      for (let ci = 0; ci < root.children.length; ci++) {
        const kid = root.children[ci];
        let kt = 0;
        let km = 0;
        kid.traverse((o) => {
          if (!o.visible) return;
          if (o.isInstancedMesh) kt += getGeoTris(o.geometry) * (o.count || 0);
          else if (o.isMesh) kt += getGeoTris(o.geometry);
          if (o.isMesh) km += 1;
        });
        kids.push({ name: kid.name || kid.type, tris: Math.round(kt), meshes: km, inst: kid.isInstancedMesh ? kid.count : 0, verts: kid.geometry?.attributes?.position?.count ?? 0, col: kid.material?.color?.getHexString?.() ?? "", x: Math.round(kid.position.x), z: Math.round(kid.position.z) });
      }
      kids.sort((a, b) => b.tris - a.tris);
      rec.topChildren = kids.slice(0, 80);
      rec.totalTris = rec.meshTris + rec.instTris;
      if (rec.meshes > 0 || rec.instanced > 0) {
        groups.push(rec);
      }
    };

    for (let i = 0; i < scene.children.length; i++) {
      const child = scene.children[i];
      const label = child.name || `${child.type}_${i}`;
      walkGroup(child, label);
    }

    const byTris = [...groups].sort((a, b) => b.totalTris - a.totalTris);
    const byCalls = [...groups].sort(
      (a, b) => (b.meshes + b.instanced + b.shMeshes + b.shInstanced) - (a.meshes + a.instanced + a.shMeshes + a.shInstanced)
    );
    const renderInfo = renderer?.info?.render
      ? { ...renderer.info.render }
      : null;

    if (typeof console !== "undefined" && typeof console.table === "function") {
      console.groupCollapsed(
        `[perfAudit] calls=${renderInfo?.calls ?? "?"} tris=${renderInfo?.triangles ?? "?"} | visibleMeshes=${totals.visibleMeshes} visibleInst=${totals.visibleInstanced} | meshTris=${totals.visibleMeshTris} instTris=${totals.visibleInstancedTris}`
      );
      console.table(byTris.slice(0, 15));
      console.groupEnd();
    }

    return {
      renderInfo,
      totals,
      topByTriangles: byTris.slice(0, 15),
      topByCalls: byCalls.slice(0, 15),
      staticBatchStats: rt._staticBatchStats || null,
    };
  };

  rt.perfAudit = runPerfAudit;
  rt.perfBadgeEnabled = urlPerfParam;
  rt.setPerfBadgeEnabled = (enabled) => {
    rt.perfBadgeEnabled = Boolean(enabled);
    if (perfBadgeEl) {
      perfBadgeEl.classList.toggle("hidden", !rt.perfBadgeEnabled);
    }
    if (typeof window !== "undefined") {
      if (rt.perfBadgeEnabled) {
        window.__perfAudit = runPerfAudit;
      } else if (!urlPerfParam) {
        delete window.__perfAudit;
      }
    }
    return rt.perfBadgeEnabled;
  };
  rt.togglePerfBadge = () => rt.setPerfBadgeEnabled(!rt.perfBadgeEnabled);
  rt.setPerfBadgeEnabled(urlPerfParam);
  rt._perfGovernor = perfGovernor;

  // --- 2) PLAYER AVATAR, DESTINATION RING & SCOUT FIREWORKS ---
  rebuildLocalPlayerAvatar();
  scene.add(playerGroup);
  bindDestRing(scene);
  rt.fireworks = createScoutFireworksSystem({ scene });
  rt.celebrate = (wx, wz) => {
    if (rt.fireworks && !rt.inMinigameArena) {
      rt.fireworks.launchCelebrationSalvo(wx ?? playerPos.x, wz ?? playerPos.z, 5);
    }
  };

  // --- 3) NAVIGATION GRID SYSTEM (A*, walkability, collision) ---
  bindNavigation(createNavigationSystem({}));

  // --- 4) CONTROLS (A* tap-to-walk, joystick, WASD/Q/E, strategy camera bridge) ---
  initInputControls();

  // --- 6) MODALS, HUD, SATELLITE LABELS & MULTIPLAYER CONTROLS ---
  rt.satelliteLabels = createSatelliteLabelsController({
    containerEl: satelliteLabelsLayer,
  });
  initEntryModal();
  initEvidenceModal();
  initHudControls();
  initMultiplayerControls();
} catch (startupErr) {
  _startupFailed = true;
  console.error("[main] Error during synchronous startup:", startupErr);
  showStartupError(
    `No se pudo iniciar el entorno 3D: ${startupErr?.message || "error inesperado"}`
  );
}

// --- 7) LOAD 3D MAP MODEL (700m x 700m EL BOSQUE + NEIGHBORHOOD) ---
function startTerrainLoad(retryCount = 0) {
  if (_startupFailed || _terrainLoadedOnce || !scene || !nav) return;
  const attemptId = ++_terrainAttemptId;
  const modelUrl =
    retryCount > 1
      ? `./assets/el_bosque.glb?v=${Date.now()}`
      : "./assets/el_bosque.glb";

  if (typeof window.__setLoadingStage === "function") {
    window.__setLoadingStage("terrain-fetch", retryCount > 0 ? "Reintentando descarga del terreno 3D..." : "Descargando terreno 3D...");
  }
  if (loadingBar && retryCount === 0) {
    loadingBar.style.width = "10%";
  }

  let stallTimer = null;
  const resetStallTimer = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = window.setTimeout(() => {
      if (attemptId !== _terrainAttemptId || _terrainLoadedOnce) return;
      if (retryCount < 1) {
        startTerrainLoad(retryCount + 1);
        return;
      }
      showStartupError(
        "El terreno 3D está tardando demasiado en cargar. Puedes reintentar.",
        () => startTerrainLoad(retryCount + 1)
      );
    }, 22000);
  };
  resetStallTimer();

  loadTerrainModel({
    scene,
    modelUrl,
    buildNavigationGrid: nav.buildNavigationGrid,
    getNavData: nav.getNavData,
    isInAnyPark: nav.isInAnyPark,
    pointInTri2D: nav.pointInTri2D,
    parkGrid: nav.getNavData().parkGrid,
    roadGrid: nav.getNavData().roadGrid,
    syncSidewalkHeights,
    onProgress: ({ loaded, total, percent, retrying }) => {
      if (attemptId !== _terrainAttemptId || _terrainLoadedOnce) return;
      resetStallTimer();
      const p = Math.max(12, Math.min(95, percent || 0));
      loadingBar.style.width = `${p}%`;
      if (retrying) {
        loadingStatus.textContent = "Esperando turno del servidor para descargar el mapa 3D...";
        return;
      }
      const kb = loaded > 0 ? Math.round(loaded / 1024) : 0;
      loadingStatus.textContent = kb > 0 ? `Descargando terreno 3D (${kb} KB)...` : `Descargando terreno 3D (${p}%)...`;
    },
    onError: () => {
      clearTimeout(stallTimer);
      if (attemptId !== _terrainAttemptId || _terrainLoadedOnce) return;
      if (retryCount < 1) {
        loadingStatus.textContent = "Reintentando conexión con el mapa 3D...";
        window.setTimeout(() => {
          if (attemptId === _terrainAttemptId && !_terrainLoadedOnce) {
            startTerrainLoad(retryCount + 1);
          }
        }, 1800);
        return;
      }
      showStartupError(
        "No se pudo cargar el terreno 3D. Revisa tu conexión.",
        () => startTerrainLoad(retryCount + 1)
      );
    },
    onLoaded: (info) => {
      clearTimeout(stallTimer);
      if (attemptId !== _terrainAttemptId || _terrainLoadedOnce) {
        if (info && info.terrainMeshRoot && scene) {
          scene.remove(info.terrainMeshRoot);
        }
        return;
      }
      _terrainLoadedOnce = true;
      try {
      const hasValidTerrain =
        info &&
        info.mapSize &&
        Number.isFinite(info.mapRadius) &&
        info.mapRadius > 0.5 &&
        info.mapSize.x > 0.5 &&
        info.mapSize.z > 0.5;

      if (!hasValidTerrain) {
        _terrainLoadedOnce = false;
        if (info && info.terrainMeshRoot && scene) {
          scene.remove(info.terrainMeshRoot);
        }
        if (retryCount < 1) {
          loadingStatus.textContent = "Actualizando caché del terreno 3D...";
          const clearCaches =
            "caches" in window
              ? caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
              : Promise.resolve();
          clearCaches
            .catch(() => {})
            .finally(() => {
              startTerrainLoad(retryCount + 1);
            });
          return;
        }
        showStartupError(
          "El modelo 3D del terreno llegó vacío. Recarga la página para volver a descargarlo."
        );
        return;
      }

      if (typeof window.__setLoadingStage === "function") {
        window.__setLoadingStage("world-build", "Calibrando escala 700m y calles de El Bosque...");
      }
      loadingBar.style.width = "100%";

      rt.terrainMeshRoot = info.terrainMeshRoot;
      rt.terrainBounds = info.terrainBounds;
      mapCenter.copy(info.mapCenter);
      mapSize.copy(info.mapSize);
      rt.mapRadius = info.mapRadius;
      rt.churchPeakPos = info.churchPeakPos;
      if (info.sampleCurbSignedDist && typeof nav.setExactSurfaceSampler === "function") {
        nav.setExactSurfaceSampler(info.sampleCurbSignedDist, info.avgRoadY, info.sidewalkY);
      }

    const navData = nav.getNavData();
    if (rt.satelliteLabels && navData.roadGrid) {
      rt.satelliteLabels.calibrateToRoadGrid(navData.roadGrid, worldToNavGrid);
    }

    // Clear any prior tree trunk colliders & configure global flora ground/road/bridge guards before rebuilding world flora
    resetTreeColliders();
    setFloraWorldContext({
      getWalkableGroundY,
      isNearRoad: nav.isNearRoad,
      isRoadCell: nav.isRoadCell,
      worldToNavGrid,
      roadGrid: navData?.roadGrid || null,
    });

    // Mini Planché de Papifútbol (reubicado en sector NW) y Parque Infantil Norte en Parque El Bosque
    rt.miniPlancheGroup = createMiniPlancheCourt({ scene, getWalkableGroundY });
    rt.northernPlaygroundGroup = createNorthernPlayground({ scene, getWalkableGroundY });

    // Parque El Bosque Central Stone Fountain & RCT3 Ornamental Flower Beds
    rt.parkFountainGroup = createParkFountainAndFlora({
      scene,
      getWalkableGroundY,
      isNearRoad: nav.isNearRoad,
    });

    // Dense Costa Rican houses, 2-story, pulperías, sodas & floristerías
    const hood = populateNeighborhoodBuildings({
      scene,
      nav,
      zones: ZONES,
      sidewalkY: info.sidewalkY,
      sampleCurbSignedDist: info.sampleCurbSignedDist || null,
    });
    rt.neighborhoodGroup = hood.neighborhoodGroup;
    rt.neighborhoodBuildings = hood.neighborhoodBuildings;
    rt.neighborhoodWindowGlassMat = hood.neighborhoodWindowGlassMat;

    // Authentic 3D Templo Católico de El Bosque, Capilla Santa María, perimeter slate-blue wall & tropical gardens
    rt.elBosqueChurch = createElBosqueChurchComplex({
      scene,
      sidewalkY: info.sidewalkY,
      getWalkableGroundY,
      nav,
    });
    rt.elBosqueChurch.setTimeOfDay(rt.timeOfDayMode);

    // Keep every street & park 100% open for walking, and seal narrow enclosed dead-end gaps between houses
    clearRoadAndParkObstacles(navData.roadGrid, navData.parkGrid, navData.obstacleGrid);
    sealEnclosedMicroGaps(navData.obstacleGrid, navData.roadGrid, navData.parkGrid);
    if (typeof nav.invalidateRoutingCache === "function") {
      nav.invalidateRoutingCache();
    }

    // Authentic 3D Parque del Grafitti (full-length north graffiti mural, concrete picnic tables with red benches,
    // painted sunflower & Costa Rica flag poles, Seguridad Comunitaria sign & airy high-canopy shade trees)
    rt.parqueDelGrafitti = createParqueDelGrafitti({
      scene,
      sidewalkY: info.sidewalkY,
      getWalkableGroundY,
      nav,
    });
    rt.parqueDelGrafitti.setTimeOfDay(rt.timeOfDayMode);

    // Authentic Río Tiribí canyon, Ruta 207 bridge, end-of-Bulevar C. 39 superhero building + Scout trail,
    // Parque Los Clavelones & Parque Los Saucitos
    rt.tiribiRiverSector = createTiribiRiverSector({
      scene,
      avgRoadY: info.avgRoadY,
      sidewalkY: info.sidewalkY,
      nav,
    });
    rt.tiribiRiverSector.setTimeOfDay(rt.timeOfDayMode);

    // Authentic El Bosque / San Francisco de Dos Ríos 3D native trees & map-wide 3D zacate
    // (runs after procedural houses are stamped into obstacleGrid so yard grass & lot trees never overlap houses!)
    populateCostaRicanTrees({
      scene,
      mapCenter,
      mapRadius: rt.mapRadius,
      obstacleGrid: navData.obstacleGrid,
      roadGrid: navData.roadGrid,
      recoveredLotGrid: navData.recoveredLotGrid,
      extractedTreeSpots: info.extractedTreeSpots || [],
      worldToNavGrid,
      getWalkableGroundY,
      isInAnyPark,
      isNearRoad: nav.isNearRoad,
      okayamaCenter: navData.okayamaCenter,
    });

    // Phase 3: Parked cars, live moving traffic & street details
    const parked = populateParkedVehicles({ scene, nav, neighborhoodBuildings: rt.neighborhoodBuildings });
    const traffic = initTrafficVehicles({ scene, nav });
    if (typeof nav.setRoadGraph === "function") {
      nav.setRoadGraph(traffic.roadGraph, traffic.zebraZones);
    }
    rt.trafficLanes = traffic.trafficLanes;
    rt.trafficVehicles = traffic.trafficVehicles;
    rt.parkedVehicleColliders = parked.parkedVehicleColliders || [];
    rt.vehicleColliders = [
      ...rt.parkedVehicleColliders,
      ...(traffic.trafficVehicleColliders || []),
    ];
    const street = populateStreetDetails({
      scene,
      nav,
      trafficLanes: rt.trafficLanes,
      avgRoadY: info.avgRoadY,
      sidewalkY: info.sidewalkY,
    });
    rt.streetLampBulbMat = street.streetLampBulbMat;
    rt.streetLightHaloMat = street.streetLightHaloMat;
    rt.streetLightHaloMesh = street.streetLightHaloMesh;
    rt.streetLightBulbHaloMesh = street.streetLightBulbHaloMesh;

    // Phase 4: El Bosque landmarks, strolling neighbors & park fauna
    rt.landmarkSectors = createElBosqueLandmarks();
    initNeighborhoodWalkers();
    initParkFauna();

    // Phase 5: Horizonte del Valle Central + Frontera de Patrulla
    rt.valleHorizon = createValleCentralHorizon({
      scene,
      mapCenter,
      mapRadius: rt.mapRadius,
      roadGrid: navData.roadGrid,
      worldToNavGrid,
      getWalkableGroundY,
      getGroupScarfColors: getActiveScarfColors,
      pixelRatio: renderer.getPixelRatio(),
    });
    rt.valleHorizon.setTimeOfDay(rt.timeOfDayMode);

    // Central Park camp, Comunidad Viva NPCs & peers
    const markers = createZoneMarkers({
      scene,
      terrainBounds: rt.terrainBounds,
      mapCenter,
      mapSize,
      zones: ZONES,
      state,
      markersLayer,
      findNearestWalkable,
      walkPlayerTo,
      selectZone,
      zoneWorldPositions,
      zoneCampProps,
      markerElements,
    });
    rt.campFlameMesh = markers.campFlameMesh;
    rt.baseCampGroup = markers.baseCampGroup;
    createCampUpgrades({
      scene,
      zoneWorldPositions,
      findNearestWalkable,
      groupMissions: GROUP_MISSIONS,
      state,
      campUpgradeMeshes,
    });
    createCommunityEvents();
    rt.exploration = createExplorationWorldController({
      scene,
      getWalkableGroundY,
      findNearestWalkable,
      markersLayer,
      projectToScreen,
      walkPlayerTo,
      getCompletedLandmarks: () => state.completedLandmarks || [],
      getCollectedSecrets: () => state.collectedSecrets || [],
      onOpenLandmarkQuest: (lm) => openLandmarkQuestModal(lm),
      onCollectSecret: (item, pos) => handleCollectSecret(item, pos),
    });
    rt.minimap = createTactileMinimapController({
      widgetEl: minimapWidgetEl,
      canvasEl: minimapCanvasEl,
      toggleBtnEl: minimapToggleBtn,
      distanceBadgeEl: minimapDistanceBadgeEl,
      sectorNameEl: minimapSectorNameEl,
      fullMapModalEl,
      fullMapCanvasEl,
      fullMapCloseBtnEl: fullMapCloseBtn,
      fullMapDistanceBadgeEl,
      getMapBounds: () => ({ mapCenter, mapSize, mapRadius: rt.mapRadius }),
      getNavData: () => nav.getNavData(),
      getPlayerPos: () => playerPos,
      getPlayerYaw: () => playerGroup.rotation.y,
      getCameraYaw: () => cameraState.currentAzimuth,
      getWalkTarget: () =>
        rt.isMovingToTarget && rt.activePath && rt.activePath.length > 0
          ? rt.activePath[rt.activePath.length - 1]
          : null,
      getWalkPath: () =>
        rt.isMovingToTarget && rt.activePath && rt.activePath.length > 0 ? rt.activePath : null,
      getIsSprinting: () => Boolean(rt.isPlayerSprinting),
      getRemotePlayers: () => remotePlayers,
      getExplorationPoints: () => (rt.exploration ? rt.exploration.getMinimapPoints() : null),
      getActivePings: () => rt.activeMapPings || [],
      getActiveMission: () => {
        const zoneId = rt.selectedZoneId;
        if (!zoneId) return null;
        const pos = zoneWorldPositions.get(zoneId);
        if (!pos) return null;
        const zone = ZONES.find((z) => z.id === zoneId);
        return {
          id: zoneId,
          name: zone ? zone.title || zone.name || zoneId : zoneId,
          x: pos.x,
          z: pos.z,
        };
      },
      onTapWorld: (wx, wz) => {
        walkPlayerTo(wx, wz, false);
        playClickPop();
      },
      onPanCameraToWorld: (wx, wz) => {
        if (rt.strategyCamera && typeof rt.strategyCamera.panCameraToWorld === "function") {
          rt.strategyCamera.panCameraToWorld(wx, wz);
        }
      },
      onPanCameraByDelta: (dx, dz) => {
        if (rt.strategyCamera && typeof rt.strategyCamera.panCameraByWorldDelta === "function") {
          rt.strategyCamera.panCameraByWorldDelta(dx, dz);
        }
      },
      getCameraFocusPos: () =>
        rt.strategyCamera && typeof rt.strategyCamera.getFocusTarget === "function"
          ? rt.strategyCamera.getFocusTarget()
          : camTarget,
      isCameraFollowingPlayer: () =>
        rt.strategyCamera && typeof rt.strategyCamera.isFollowingPlayer === "function"
          ? rt.strategyCamera.isFollowingPlayer()
          : true,
      onReturnToPlayer: () => {
        if (rt.strategyCamera && typeof rt.strategyCamera.focusOnPlayer === "function") {
          rt.strategyCamera.focusOnPlayer({ snap: false });
          playClickPop();
        }
      },
    });
    rt.minimap.bakeBaseMap();

    createSimulatedPeers({
      scene,
      terrainBounds: rt.terrainBounds,
      mapCenter,
      mapSize,
      simulatedPeers: SIMULATED_PEERS,
      branchColors: BRANCH_COLORS,
      state,
      markersLayer,
      findNearestWalkable,
      peerActors,
    });

    // GPU Hygiene: merge strictly static sector hierarchies by material (preserves shadows, collisions, lights, InstancedMesh, & interactive/animated objects), then freeze matrices
    const animatedExclusions = new Set(
      [
        playerGroup,
        rt.playerAvatarMesh,
        rt.scoutFlagCloth,
        rt.campFlameMesh,
        rt.baseCampGroup,
        rt.fireworks?.points,
      ].filter(Boolean)
    );

    const staticBatchTargets = [
      { name: "losDorados", group: rt.tiribiRiverSector?.losDoradosGroup },
      {
        name: "tiribiRiver",
        group: rt.tiribiRiverSector?.group,
        extraExclude: rt.tiribiRiverSector?.losDoradosGroup ? [rt.tiribiRiverSector.losDoradosGroup] : [],
      },
      { name: "eastOkayama", group: rt.landmarkSectors?.eastOkayamaGroup },
      { name: "okayama", group: rt.landmarkSectors?.okayamaGroup },
      { name: "ruta207Island", group: rt.landmarkSectors?.ruta207IslandGroup },
      { name: "elBosqueChurch", group: rt.elBosqueChurch?.churchGroup },
      { name: "parqueDelGrafitti", group: rt.parqueDelGrafitti?.parkGroup },
      { name: "neighborhood", group: rt.neighborhoodGroup },
      { name: "miniPlanche", group: rt.miniPlancheGroup },
    ];
    rt._staticBatchStats = {};
    for (let i = 0; i < staticBatchTargets.length; i++) {
      const target = staticBatchTargets[i];
      if (!target.group) continue;
      const excl =
        target.extraExclude && target.extraExclude.length > 0
          ? new Set([...animatedExclusions, ...target.extraExclude])
          : animatedExclusions;
      rt._staticBatchStats[target.name] = mergeStaticGroupByMaterial(target.group, {
        excludeSet: excl,
        namePrefix: `batch_${target.name}`,
      });
    }

    const freezeStaticSubtree = (root, excluded) => {
      if (!root || excluded.has(root)) return;
      root.traverse((obj) => {
        if (!obj || excluded.has(obj) || obj.isLight || obj.isCamera) return;
        let p = obj.parent;
        while (p) {
          if (excluded.has(p)) return;
          p = p.parent;
        }
        obj.updateMatrix();
        obj.matrixAutoUpdate = false;
      });
    };
    [
      rt.terrainMeshRoot,
      rt.neighborhoodGroup,
      rt.elBosqueChurch?.churchGroup,
      rt.parqueDelGrafitti?.parkGroup,
      rt.tiribiRiverSector?.group,
      rt.landmarkSectors?.eastOkayamaGroup,
      rt.landmarkSectors?.okayamaGroup,
      rt.landmarkSectors?.ruta207IslandGroup,
      rt.miniPlancheGroup,
      rt.valleHorizon?.group,
    ].forEach((staticRoot) => freezeStaticSubtree(staticRoot, animatedExclusions));

    // Phase 2: Visual-only sector visibility culling (active only in Scout Cam; vertical/satellite keep 100% visible)
    const sectorVisibility = createSectorVisibilityController();
    sectorVisibility.registerSector({
      id: "elBosqueChurch",
      group: rt.elBosqueChurch?.churchGroup,
      hideDist: 20.5,
      showDist: 18.5,
      animDist: 15.0,
    });
    sectorVisibility.registerSector({
      id: "parqueDelGrafitti",
      group: rt.parqueDelGrafitti?.parkGroup,
      hideDist: 20.5,
      showDist: 18.5,
      animDist: 15.0,
    });
    sectorVisibility.registerSector({
      id: "tiribiRiverSector",
      group: rt.tiribiRiverSector?.group,
      hideDist: 22.0,
      showDist: 20.0,
      animDist: 15.0,
    });
    sectorVisibility.registerSector({
      id: "losDoradosDistrict",
      group: rt.tiribiRiverSector?.losDoradosGroup,
      hideDist: 21.0,
      showDist: 19.0,
      animDist: 15.0,
    });
    sectorVisibility.registerSector({
      id: "okayamaPark",
      group: rt.landmarkSectors?.okayamaGroup,
      hideDist: 20.5,
      showDist: 18.5,
      animDist: 15.0,
    });
    sectorVisibility.registerSector({
      id: "eastOkayamaDistrict",
      group: rt.landmarkSectors?.eastOkayamaGroup,
      hideDist: 21.5,
      showDist: 19.5,
      animDist: 15.0,
    });
    sectorVisibility.registerSector({
      id: "ruta207Island",
      group: rt.landmarkSectors?.ruta207IslandGroup,
      hideDist: 21.5,
      showDist: 19.5,
      animDist: 15.0,
    });
    sectorVisibility.registerSector({
      id: "miniPlancheCourt",
      group: rt.miniPlancheGroup,
      hideDist: 20.0,
      showDist: 18.0,
      animDist: 15.0,
    });
    sectorVisibility.registerSector({
      id: "northernPlayground",
      group: rt.northernPlaygroundGroup,
      hideDist: 20.0,
      showDist: 18.0,
      animDist: 15.0,
    });
    sectorVisibility.registerSector({
      id: "parkFountain",
      group: rt.parkFountainGroup,
      hideDist: 20.0,
      showDist: 18.0,
      animDist: 15.0,
    });
    rt.sectorVisibility = sectorVisibility;

    // Place player safely in walkable heart of wooded Central Park
    const baseCamp = zoneWorldPositions.get("fogon") || findNearestWalkable(-2.2, -1.2);
    const spawnPos = findNearestWalkable(baseCamp.x + 0.35, baseCamp.z + 0.35, 3.0);
    playerPos.copy(spawnPos);
    playerGroup.position.copy(playerPos);
    if (rt.strategyCamera) {
      rt.strategyCamera.focusOnPlayer({ snap: true });
    } else {
      camTarget.copy(playerPos);
    }

    // Self floating label
    rt.playerLabelEl = document.createElement("div");
    rt.playerLabelEl.className = "peer-label is-self";
    rt.playerLabelEl.textContent = `${session.playerName} (Tú)`;
    markersLayer.appendChild(rt.playerLabelEl);

    renderAllUI();
    initMinigames();
    if (typeof window.__setLoadingStage === "function") {
      window.__setLoadingStage("ready");
    }
    setTimeout(() => {
      loadingOverlay.classList.add("hidden");
    }, 150);
      } catch (err) {
        console.error("Error setting up 3D world:", err);
        showStartupError(
          `Error construyendo el mapa 3D: ${err?.message || "fallo interno"}`
        );
      }
    },
  });
}

startTerrainLoad(0);

// Emergency watchdog timer: if loading overlay takes > 10 seconds after start, offer retry & enter
setTimeout(() => {
  if (!_startupFailed && loadingOverlay && !loadingOverlay.classList.contains("hidden")) {
    const act = document.getElementById("loading-actions");
    if (act && act.dataset.ready !== "1") {
      act.dataset.ready = "1";
      act.style.display = "flex";
      act.style.flexWrap = "wrap";
      act.innerHTML = `<button type="button" id="wd-retry-btn" class="btn-primary" style="padding:8px 18px;border-radius:8px;background:#f59e0b;color:#111;font-weight:700;cursor:pointer;border:none;">Reintentar carga 3D</button><button type="button" id="wd-enter-btn" class="btn-primary" style="padding:8px 18px;border-radius:8px;background:#10b981;color:#fff;font-weight:700;cursor:pointer;border:none;">Entrar al Campamento</button>`;
      const retryBtn = document.getElementById("wd-retry-btn");
      if (retryBtn) {
        retryBtn.onclick = () => {
          act.style.display = "none";
          act.dataset.ready = "";
          if (_terrainLoadedOnce) {
            loadingOverlay.classList.add("hidden");
          } else {
            startTerrainLoad(1);
          }
        };
      }
      const enterBtn = document.getElementById("wd-enter-btn");
      if (enterBtn) {
        enterBtn.onclick = () => {
          loadingOverlay.classList.add("hidden");
        };
      }
    }
  }
}, 10000);

// --- 8) PROJECTION & ANIMATION LOOP ---
let lastFrameMs = performance.now();
let elapsed = 0;
let _rafId = null;
let _swTimer = null;
let _lastCrosswalkRewardAt = -10;
let _lastStopRewardAt = -10;

function ensureRoadSafetyState() {
  state.roadSafety = createRoadSafetyState(state.roadSafety);
  return state.roadSafety;
}

function applyRoadSafetyTransition(nextState, reason = null) {
  const prev = ensureRoadSafetyState();
  const prevSummary = getRoadSafetySummary(prev);
  const nextSummary = getRoadSafetySummary(nextState);
  state.roadSafety = nextState;
  saveGroupState();

  if (nextSummary.badgeUnlocked && !prevSummary.badgeUnlocked) {
    showMapToast("🚦 ¡Insignia Vial desbloqueada: Guía Vial del Bosque!", 3800);
    renderAllUI();
  } else if (nextSummary.level > prevSummary.level) {
    showMapToast(
      `${nextSummary.icon} ¡Educación Vial Nivel ${nextSummary.level}: ${nextSummary.title}!`,
      3200
    );
    renderAllUI();
  } else if (
    reason === "horn" &&
    prevSummary.counts.cleanStreak > 0 &&
    nextSummary.counts.cleanStreak === 0
  ) {
    showMapToast("⚠️ ¡Atención! Racha vial reiniciada (sin multa).", 2200);
    renderAllUI();
  } else if (reason === "progress") {
    renderAllUI();
  }
}

function updateRoadSafetyProximity(playerMoving) {
  const controls = getActiveTrafficControlsSnapshot();
  if (!controls || !playerPos) return;

  // 1) Safe green-light crosswalk detection (4s cooldown to avoid standing-still spam)
  if (playerMoving && elapsed - _lastCrosswalkRewardAt >= 4.0) {
    const lights = controls.trafficLights || [];
    for (let i = 0; i < lights.length; i++) {
      const tl = lights[i];
      const dx = playerPos.x - tl.x;
      const dz = playerPos.z - tl.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.58) {
        const ph = controls.phaseByNodeId?.get(tl.nodeId);
        if (!ph) continue;
        const walkGreen =
          Math.abs(dx) >= Math.abs(dz)
            ? ph.ns === "red" && ph.ew === "green"
            : ph.ew === "red" && ph.ns === "green";
        if (walkGreen) {
          _lastCrosswalkRewardAt = elapsed;
          applyRoadSafetyTransition(
            recordSafeCrosswalk(ensureRoadSafetyState()),
            "progress"
          );
          break;
        }
      }
    }
  }

  // 2) ALTO stop-line compliance pause (especially on bicycle for Level 2)
  if (!playerMoving && elapsed - _lastStopRewardAt >= 4.0) {
    const stops = controls.stopSigns || [];
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i];
      const dist = Math.hypot(playerPos.x - stop.approachX, playerPos.z - stop.approachZ);
      if (dist <= 0.62) {
        _lastStopRewardAt = elapsed;
        const bikeBtn = document.getElementById("toggle-bike-btn");
        const onBike = Boolean(
          rt.isBikeActive ||
            rt.bikeActive ||
            rt.isRidingBike ||
            bikeBtn?.classList.contains("active") ||
            bikeBtn?.getAttribute("aria-pressed") === "true"
        );
        applyRoadSafetyTransition(
          recordStopCompliance(ensureRoadSafetyState(), { onBike }),
          "progress"
        );
        break;
      }
    }
  }
}

function afterDraw(cb) {
  const gl = renderer?.getContext?.();
  if (!gl || gl.isContextLost?.() || typeof gl.fenceSync !== "function") {
    _swTimer = window.setTimeout(() => {
      _swTimer = null;
      cb();
    }, 80);
    return;
  }
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  const poll = () => {
    if (gl.isContextLost?.()) {
      _swTimer = window.setTimeout(() => {
        _swTimer = null;
        cb();
      }, 200);
      return;
    }
    const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
    if (status === gl.UNSIGNALED) {
      _swTimer = window.setTimeout(poll, 5);
    } else {
      if (sync) gl.deleteSync(sync);
      _swTimer = window.setTimeout(() => {
        _swTimer = null;
        cb();
      }, 80);
    }
  };
  _swTimer = window.setTimeout(poll, 5);
}

// =========================================================================
// FASE T2: ABORDAJE Y DESCENSO DE "LA PERI" EN PARADAS
// =========================================================================
let _laPeriBusBtn = null;
function ensureLaPeriBusButton() {
  if (_laPeriBusBtn || typeof document === "undefined") return _laPeriBusBtn;
  const host = document.querySelector(".hud-bottom-bike") || document.querySelector("footer");
  if (!host) return null;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "la-peri-bus-btn";
  btn.className = "hud-pill-btn";
  btn.style.display = "none";
  btn.title = "Subir o bajar de La Peri en parada (F)";
  btn.textContent = "🚌 La Peri";
  btn.addEventListener("click", () => handleLaPeriBusAction("toggle"));
  host.appendChild(btn);
  _laPeriBusBtn = btn;
  return btn;
}

function dismountLaPeriBus({ forced = false, silent = false, stop = null } = {}) {
  const bus = rt.ridingLaPeriBus;
  if (!bus) return false;
  rt.ridingLaPeriBus = null;
  rt.laPeriRiding = false;
  if (!forced) {
    const spot = resolveSafeBusAlightPosition(bus, {
      stop,
      nav,
      trafficVehicles: rt.trafficVehicles,
    });
    playerPos.set(spot.x, spot.y, spot.z);
    playerGroup.position.copy(playerPos);
  }
  playerGroup.visible = true;
  if (!silent) {
    const label = stop?.label ? ` en ${stop.label}` : "";
    showMapToast(`🚏 Bajaste de La Peri${label}`, 2800);
  }
  return true;
}

function handleLaPeriBusAction(action = "toggle") {
  const currentBus = rt.ridingLaPeriBus || null;
  const boardable = currentBus
    ? null
    : findBoardableLaPeriBus(rt.trafficVehicles, playerPos, {
        inMinigameArena: rt.inMinigameArena,
      });
  const alightCheck = currentBus
    ? canAlightLaPeriBus(currentBus, { inMinigameArena: rt.inMinigameArena })
    : null;
  const res = resolveLaPeriRideTransition({
    ridingBusId: currentBus ? currentBus.id : null,
    action,
    inMinigameArena: rt.inMinigameArena,
    boardable,
    alightCheck,
  });

  if (res.boarded && boardable?.bus) {
    if (res.disableBike) setBikeActive(false, { silent: true });
    clearActivePath();
    rt.ridingLaPeriBus = boardable.bus;
    rt.laPeriRiding = true;
    playerGroup.visible = false;
    if (rt.strategyCamera && typeof rt.strategyCamera.focusOnPlayer === "function") {
      rt.strategyCamera.focusOnPlayer({ snap: false });
    }
    showMapToast(`🚌 Abordaste La Peri (${boardable.stop?.label || "Parada"}) • Bajá en parada (F)`, 3200);
    return true;
  }
  if (res.dismounted) {
    return dismountLaPeriBus({ forced: Boolean(alightCheck?.forced), stop: res.stop });
  }
  if (res.reason === "bus_in_motion") {
    showMapToast("🚌 Esperá a que La Peri se detenga en una parada para bajar", 2200);
  }
  return false;
}

if (typeof window !== "undefined") {
  window.addEventListener("keydown", (ev) => {
    if (ev.repeat) return;
    const tag = ev.target && ev.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (ev.key === "f" || ev.key === "F") {
      handleLaPeriBusAction("toggle");
    }
  });
}

function syncLaPeriBusUiAndPose() {
  const btn = ensureLaPeriBusButton();
  if (rt.inMinigameArena) {
    if (rt.ridingLaPeriBus) dismountLaPeriBus({ forced: true, silent: true });
    if (btn) btn.style.display = "none";
    return;
  }
  const ridingBus = rt.ridingLaPeriBus;
  if (ridingBus) {
    const by = ridingBus.mesh ? ridingBus.mesh.position.y : DEFAULT_GROUND_Y;
    playerPos.set(ridingBus.posX, by, ridingBus.posZ);
    playerGroup.position.copy(playerPos);
    playerGroup.visible = false;
    const alight = canAlightLaPeriBus(ridingBus, { inMinigameArena: false });
    if (btn) {
      btn.style.display = "";
      btn.classList.toggle("active", true);
      btn.textContent = alight.allowed ? "🚏 Bajar (F)" : "🚌 En ruta";
      btn.disabled = !alight.allowed;
    }
    return;
  }
  const boardable = findBoardableLaPeriBus(rt.trafficVehicles, playerPos, {
    inMinigameArena: false,
  });
  if (btn) {
    if (boardable) {
      btn.style.display = "";
      btn.classList.remove("active");
      btn.disabled = false;
      btn.textContent = "🚌 Subir (F)";
    } else {
      btn.style.display = "none";
    }
  }
}

const _cullCtx = {
  targetX: 0,
  targetZ: 0,
  viewMode: "strategy",
  camFwdX: 0,
  camFwdZ: -1,
  frameTick: 0,
};

function animate(nowMs = performance.now()) {
  _rafId = null;
  if (window.__capturePause) return;
  if (!rt.isSoftwareGl) {
    _rafId = requestAnimationFrame(animate);
  }
  const dt = Math.min(Math.max((nowMs - lastFrameMs) * 0.001, 0), 0.05);
  lastFrameMs = nowMs;
  elapsed += dt;

  const frameViewMode = rt.strategyCamera ? rt.strategyCamera.getViewMode() : rt.viewMode;
  const frameCamMode = rt.strategyCamera
    ? rt.strategyCamera.getCameraMode()
    : rt.inMinigameArena
      ? "minigame"
      : "exploration";
  const effectiveCullViewMode = frameCamMode === "minigame" ? "strategy" : frameViewMode;

  const fwdX = _currentLook.x - camera.position.x;
  const fwdZ = _currentLook.z - camera.position.z;
  const fwdLen = Math.hypot(fwdX, fwdZ);
  _cullCtx.targetX = camTarget.x;
  _cullCtx.targetZ = camTarget.z;
  _cullCtx.viewMode = effectiveCullViewMode;
  _cullCtx.camFwdX = fwdLen > 1e-4 ? fwdX / fwdLen : 0;
  _cullCtx.camFwdZ = fwdLen > 1e-4 ? fwdZ / fwdLen : -1;
  _cullCtx.frameTick = (_cullCtx.frameTick + 1) & 0x3fffffff;

  if (!rt.inMinigameArena) {
    // Visual-only sector visibility culling (Scout Cam only; vertical & satellite keep all sectors visible)
    if (rt.sectorVisibility) {
      rt.sectorVisibility.updateSectorVisibility(camTarget, effectiveCullViewMode, rt.inMinigameArena);
    }
    // Spatial flora quadrant shadow radius + Scout Cam cull + high-altitude satellite LOD
    updateFloraShadowAndLod(scene, camTarget, camera.position, effectiveCullViewMode, rt.inMinigameArena);

    // Distance-gated ambient animations for Central Park (campfire, sparks, flag, fountain & playground)
    const isScoutCull = effectiveCullViewMode === "scout_cam";
    const centralParkDist = isScoutCull ? Math.hypot(camTarget.x - (-2.8), camTarget.z - (-2.2)) : 0;
    const centralParkAnimActive = !isScoutCull || centralParkDist <= 15.5;

    if (centralParkAnimActive) {
      if (rt.campFlameMesh) {
        rt.campFlameMesh.scale.y = 0.9 + Math.sin(elapsed * 11) * 0.16;
        rt.campFlameMesh.scale.x = 0.95 + Math.cos(elapsed * 8) * 0.08;
      }
      if (rt.baseCampGroup && rt.baseCampGroup.userData) {
        if (rt.baseCampGroup.userData.updateSparks) rt.baseCampGroup.userData.updateSparks(elapsed);
        if (rt.baseCampGroup.userData.updateTotemGems) rt.baseCampGroup.userData.updateTotemGems(elapsed);
      }
    }

    // Animate moving El Bosque traffic (cars, pickups, San José urban buses & delivery trucks)
    updateTrafficVehicles(dt, {
      trafficVehicles: rt.trafficVehicles,
      playerPos: rt.ridingLaPeriBus ? null : playerPos,
      nav,
      onHornAlert: () => {
        applyRoadSafetyTransition(
          recordTrafficHornAlert(ensureRoadSafetyState()),
          "horn"
        );
      },
    });

    // Phase 4: Strolling RCT3 Peeps, park fauna, waving flag, wind-swaying trees, fountain spray & fireworks
    updateNeighborhoodWalkers(dt, elapsed, _cullCtx);
    updateParkFauna(dt, elapsed, _cullCtx);
    const playgroundAnimActive = rt.sectorVisibility
      ? rt.sectorVisibility.isSectorAnimActive("northernPlayground", camTarget, effectiveCullViewMode, rt.inMinigameArena)
      : true;
    const fountainAnimActive = rt.sectorVisibility
      ? rt.sectorVisibility.isSectorAnimActive("parkFountain", camTarget, effectiveCullViewMode, rt.inMinigameArena)
      : true;
    updateParkEnvironment(elapsed, {
      animatePlayground: playgroundAnimActive,
      animateFountain: fountainAnimActive,
    });
    if (rt.fireworks) {
      rt.fireworks.update(dt);
    }
    if (rt.scoutFlagCloth && centralParkAnimActive) {
      rt.scoutFlagCloth.rotation.y = Math.sin(elapsed * 3.4) * 0.16;
    }
    if (rt.valleHorizon) {
      rt.valleHorizon.update(dt, elapsed);
    }
    const riverAnimActive = rt.sectorVisibility
      ? rt.sectorVisibility.isSectorAnimActive("tiribiRiverSector", camTarget, effectiveCullViewMode, rt.inMinigameArena)
      : true;
    if (rt.tiribiRiverSector && riverAnimActive) {
      rt.tiribiRiverSector.update(elapsed);
    }
  }

  syncLaPeriBusUiAndPose();

  // Keep camera azimuth interpolation active while riding LA PERI so Scout/Vert/Sat & zoom stay 100% responsive
  if (rt.laPeriRiding && !rt.inMinigameArena) {
    cameraState.currentAzimuth = THREE.MathUtils.lerp(
      cameraState.currentAzimuth,
      cameraState.targetAzimuth,
      1 - Math.exp(-10.5 * Math.max(dt, 0.001))
    );
  }

  // Player movement (Q/E rotation, compass, joystick/WASD, A* tap-to-walk)
  const { playerMoving, playerSprinting } = rt.laPeriRiding
    ? { playerMoving: false, playerSprinting: false }
    : updatePlayerMovement(dt);
  rt.isPlayerSprinting = Boolean(playerSprinting || rt.minigameSprinting);
  animateScoutAvatar(
    rt.playerAvatarMesh,
    playerMoving || rt.minigameSprinting,
    rt.isPlayerSprinting,
    dt,
    elapsed
  );

  if (!rt.inMinigameArena) {
    updateRoadSafetyProximity(playerMoving);
    beginFloatingMarkerFrame();
    syncSelfToServer(false, playerMoving);

    // Smoothly animate live connected multiplayer teammates
    updateRemotePlayers(dt, elapsed);

    // Auto-select zone when player walks close to a station
    autoSelectNearbyZone();

    // Simulated group peers
    updateSimulatedPeers(dt, elapsed, _cullCtx);
  }

  // Smooth rotatable strategy isometric camera OR RCT3 Scout Cam (zero-GC pre-allocated vectors)
  if (rt.strategyCamera) {
    rt.strategyCamera.update(dt);
  } else {
    camTarget.lerp(playerPos, 1 - Math.exp(-8.5 * dt));
  }
  const activeViewMode = rt.strategyCamera ? rt.strategyCamera.getViewMode() : rt.viewMode;
  const activeCamMode = rt.strategyCamera ? rt.strategyCamera.getCameraMode() : (rt.inMinigameArena ? "minigame" : "exploration");
  const isRidingBusExplore = Boolean(rt.laPeriRiding && !rt.inMinigameArena);
  if (rt.inMinigameArena) {
    rt.laPeriCamBlend = 0;
  } else {
    const rideTarget = isRidingBusExplore ? 1 : 0;
    rt.laPeriCamBlend = THREE.MathUtils.lerp(
      rt.laPeriCamBlend || 0,
      rideTarget,
      1 - Math.exp(-5.5 * Math.max(dt, 0.001))
    );
  }
  const camPose = computeCameraPose({
    viewMode: activeViewMode,
    cameraMode: activeCamMode,
    camTarget,
    playerPos,
    currentAzimuth: cameraState.currentAzimuth,
    zoom: cameraState.zoom,
    isoHorizDist: ISO_HORIZ_DIST,
    isoHeight: ISO_HEIGHT,
    pitchDeg: rt.strategyCamera ? rt.strategyCamera.getPitchDeg() : null,
    laPeriRiding: isRidingBusExplore,
    laPeriRideBlend: rt.laPeriCamBlend,
  });
  _desiredCam.set(camPose.camX, camPose.camY, camPose.camZ);
  _desiredLook.set(camPose.lookX, camPose.lookY, camPose.lookZ);
  if (activeViewMode === "scout_cam" && activeCamMode !== "minigame" && !rt.inMinigameArena && nav) {
    // Anti-clipping: never let the Scout Cam pass through walls/buildings hugging the player
    const navDataCam = typeof nav.getNavData === "function" ? nav.getNavData() : null;
    const keep = computeScoutCamClearance(playerPos.x, playerPos.z, _desiredCam.x, _desiredCam.z, {
      obstacleGrid: navDataCam?.obstacleGrid,
      worldToGrid: worldToNavGrid,
      res: NAV_RES,
    });
    if (keep < 1) {
      _desiredCam.x = playerPos.x + (_desiredCam.x - playerPos.x) * keep;
      _desiredCam.z = playerPos.z + (_desiredCam.z - playerPos.z) * keep;
      _desiredCam.y = playerPos.y + (_desiredCam.y - playerPos.y) * Math.max(0.6, keep);
    }
  }
  if (!_hasInitLook) {
    _currentLook.copy(_desiredLook);
    _hasInitLook = true;
  }
  const dampRate = activeViewMode === "scout_cam" && activeCamMode !== "minigame" ? 10.5 : 8.5;
  const camAlpha = 1 - Math.exp(-dampRate * dt);
  camera.position.lerp(_desiredCam, camAlpha);
  _currentLook.lerp(_desiredLook, camAlpha);
  camera.lookAt(_currentLook);

  // Dynamic COD/PUBG FOV: 68° wide peripheral sightline in Scout Cam, 42° in Strategy/Satellite
  const targetFov = activeViewMode === "scout_cam" && activeCamMode !== "minigame" ? 68 : 42;
  if (Math.abs(camera.fov - targetFov) > 0.1) {
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-8.0 * dt));
    camera.updateProjectionMatrix();
  }

  if (!rt.inMinigameArena) {
    updateFloatingMarkers();
    if (rt.satelliteLabels) {
      rt.satelliteLabels.update({
        camera,
        isSatelliteView: activeViewMode === "satellite" && activeCamMode !== "minigame",
        showSatelliteLabels: rt.showSatelliteLabels,
        zoom: cameraState.zoom,
        groundY: DEFAULT_GROUND_Y,
      });
    }

    // Update playable 3D Comunidad Viva quests & anti-farming cooldowns
    if (rt.community) {
      rt.community.update(dt, elapsed, playerPos);
    }
    if (rt.exploration) {
      rt.exploration.update(dt, elapsed, playerPos, rt.labelDisplayMode !== "hidden");
    }
    flushFloatingMarkers({
      viewMode: activeCamMode === "minigame" ? "strategy" : activeViewMode,
      zoom: cameraState.zoom,
    });
    if (rt.minimap) {
      rt.minimap.update(elapsed);
    }
  }

  if (rt.minigames && rt.minigames.isActive()) {
    rt.minigames.update(dt, elapsed, playerPos);
  }

  // Gildrook-style camera-following tight shadow frustum with texel snapping
  updateSunShadowFrustum({
    sunLight,
    targetPos: camTarget,
    cameraPos: camera.position,
    viewMode: activeViewMode,
    inMinigameArena: rt.inMinigameArena,
    mapCenterPos: mapCenter,
    dt,
  });

  const activeGl = renderer.getContext?.();
  if (activeGl && !activeGl.isContextLost?.()) {
    renderer.render(scene, camera);
  }

  // Adaptive FPS Governor (EverRealm-style) & Lightweight Perf Badge (?perf=1)
  const gov = rt._perfGovernor;
  if (gov) {
    const instFps = dt > 0.0005 ? 1 / dt : 60;
    gov.smoothedFps = gov.smoothedFps * 0.9 + Math.min(120, instFps) * 0.1;

    if (
      !rt.isSoftwareGl &&
      !window.__capturePause &&
      typeof document !== "undefined" &&
      document.visibilityState === "visible"
    ) {
      if (nowMs < gov.warmupUntilMs) {
        gov.windowStartMs = nowMs;
        gov.windowFrames = 0;
      } else {
        gov.windowFrames += 1;
        const winElapsed = nowMs - gov.windowStartMs;
        if (winElapsed >= gov.windowMs) {
          const avgFps = (gov.windowFrames * 1000) / winElapsed;
          const qs = rt.qualityState;
          if (qs && rt.sceneSetup) {
            const nextLowerPr = getNextLowerPixelRatioStep(
              renderer.getPixelRatio(),
              qs.isCoarsePointer
            );
            if (avgFps < gov.lowFpsThreshold && nextLowerPr !== null) {
              gov.lowDprStreak += 1;
              if (gov.lowDprStreak >= gov.requiredLowWindows) {
                rt.sceneSetup.applyQualityRuntime({
                  profile: qs.profile,
                  pixelRatio: nextLowerPr,
                  shadowsEnabled: qs.shadowsEnabled,
                  timeOfDayMode: rt.timeOfDayMode,
                  persist: false,
                  governorAdjusted: true,
                });
                gov.lowDprStreak = 0;
                gov.lowShadowStreak = 0;
              }
            } else {
              gov.lowDprStreak = 0;
              if (
                qs.isCoarsePointer &&
                nextLowerPr === null &&
                qs.shadowsEnabled &&
                avgFps < 32
              ) {
                gov.lowShadowStreak += 1;
                if (gov.lowShadowStreak >= gov.requiredLowWindows) {
                  rt.sceneSetup.applyQualityRuntime({
                    profile: qs.profile,
                    pixelRatio: 1.0,
                    shadowsEnabled: false,
                    timeOfDayMode: rt.timeOfDayMode,
                    persist: false,
                    governorAdjusted: true,
                  });
                  gov.lowShadowStreak = 0;
                }
              } else {
                gov.lowShadowStreak = 0;
              }
            }
          }
          gov.windowStartMs = nowMs;
          gov.windowFrames = 0;
        }
      }
    }

    if (rt.perfBadgeEnabled && perfBadgeEl && nowMs - gov.lastBadgeMs >= 500) {
      gov.lastBadgeMs = nowMs;
      const info = renderer.info?.render;
      const calls = info ? info.calls : 0;
      const tris = info ? info.triangles : 0;
      const trisStr = tris >= 1000 ? `${(tris / 1000).toFixed(1)}k` : String(tris);
      const dpr = renderer.getPixelRatio().toFixed(2);
      const qs = rt.qualityState;
      const profLabel = qs ? `${qs.profile}${qs.governorAdjusted ? "*" : ""}` : "n/a";
      const shLabel = renderer.shadowMap?.enabled && sunLight?.castShadow ? "ON" : "OFF";
      perfBadgeEl.textContent = `${Math.round(gov.smoothedFps)} FPS | ${calls} calls | ${trisStr} tris | DPR ${dpr} | ${profLabel} | Sh ${shLabel}`;
    }
  }
  if (window.__capturePause) return;
  if (rt.isSoftwareGl) {
    afterDraw(() => {
      if (!window.__capturePause) _rafId = requestAnimationFrame(animate);
    });
  }
}

window.__pauseRender = () => {
  window.__capturePause = true;
  if (_swTimer) {
    clearTimeout(_swTimer);
    _swTimer = null;
  }
  if (_rafId) {
    cancelAnimationFrame(_rafId);
    _rafId = null;
  }
  const activeGl = renderer.getContext?.();
  if (activeGl && !activeGl.isContextLost?.()) {
    renderer.render(scene, camera);
  }
};

window.__resumeAnimate = () => {
  window.__capturePause = false;
  if (!_rafId && !_swTimer) {
    _rafId = requestAnimationFrame(animate);
  }
};

window.__setCameraZoom = (z, targetX = null, targetZ = null) => {
  cameraState.zoom = z;
  if (typeof targetX === "number" && typeof targetZ === "number") {
    camTarget.set(targetX, DEFAULT_GROUND_Y, targetZ);
  }
  snapCameraImmediate();
  if (rt.satelliteLabels) {
    const activeViewMode = rt.strategyCamera ? rt.strategyCamera.getViewMode() : rt.viewMode;
    rt.satelliteLabels.update({
      camera,
      isSatelliteView: activeViewMode === "satellite" && !rt.inMinigameArena,
      showSatelliteLabels: rt.showSatelliteLabels,
      zoom: cameraState.zoom,
      groundY: DEFAULT_GROUND_Y,
    });
  }
  if (window.__capturePause) {
    const activeViewMode = rt.strategyCamera ? rt.strategyCamera.getViewMode() : rt.viewMode;
    updateSunShadowFrustum({
      sunLight,
      targetPos: camTarget,
      cameraPos: camera.position,
      viewMode: activeViewMode,
      inMinigameArena: rt.inMinigameArena,
      mapCenterPos: mapCenter,
      dt: 0.016,
    });
    const activeGl = renderer.getContext?.();
    if (activeGl && !activeGl.isContextLost?.()) {
      renderer.render(scene, camera);
    }
  }
};

window.addEventListener("resize", () => {
  if (!camera || !renderer) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (h <= 0) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  const activeGl = renderer.getContext?.();
  if (scene && activeGl && !activeGl.isContextLost?.()) {
    renderer.render(scene, camera);
  }
});

if (!_startupFailed && renderer && scene && camera) {
  if (rt._perfGovernor) {
    rt._perfGovernor.armWarmup(performance.now());
  }
  animate();
}

// Dynamic HUD top & bottom offsets so panels/joystick never overlap wrapped bars
(() => {
  const hudTop = document.querySelector(".hud-top");
  const hudBottom = document.querySelector(".hud-bottom");
  const sync = () => {
    if (hudTop && hudTop.offsetHeight > 0) {
      document.documentElement.style.setProperty("--hud-top-offset", `${hudTop.offsetTop + hudTop.offsetHeight + 10}px`);
    }
    if (hudBottom && hudBottom.offsetHeight > 0) {
      document.documentElement.style.setProperty("--hud-bottom-offset", `${hudBottom.offsetHeight + 16}px`);
    }
  };
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(sync);
    if (hudTop) ro.observe(hudTop);
    if (hudBottom) ro.observe(hudBottom);
  }
  window.addEventListener("resize", sync);
  sync();
})();
