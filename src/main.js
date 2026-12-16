import "./styles/main.css";
import * as THREE from "three";
import { AVATAR_SCALE, CLIENT_ID, DEFAULT_GROUND_Y, MINI_PLANCHE } from "./config/constants.js";
import {
  BRANCH_COLORS,
  BRANCH_LABELS,
  COMMUNITY_EVENTS,
  GROUP_MISSIONS,
  SIMULATED_PEERS,
  ZONES,
} from "./data/worldData.js";
import { playClickPop, playSuccessFanfare } from "./audio/soundEngine.js";
import { createSceneSetup, ISO_HORIZ_DIST, ISO_HEIGHT } from "./world/sceneSetup.js";
import { createScoutAvatar, animateScoutAvatar } from "./world/avatarFactory.js";
import { createNavigationSystem } from "./world/navigation.js";
import { createFogOfWarSystem } from "./world/fogOfWar.js";
import { loadTerrainModel, clearRoadAndParkObstacles } from "./world/terrainLoader.js";
import { createMiniPlancheCourt, populateCostaRicanTrees } from "./world/environment.js";
import { populateNeighborhoodBuildings } from "./world/neighborhood.js";
import {
  populateParkedVehicles,
  initTrafficVehicles,
  populateStreetDetails,
  updateTrafficVehicles,
} from "./world/traffic.js";
import { createValleCentralHorizon } from "./world/worldHorizon.js";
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
import { createMinigamesController } from "./gameplay/minigames.js";
import { createCommunityController } from "./gameplay/community.js";
import { createZoneChallengesController } from "./gameplay/zoneChallenges.js";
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
  bindFog,
  bindDestRing,
  scene,
  camera,
  renderer,
  cameraState,
  camTarget,
  nav,
  fog,
  destRing,
  playerGroup,
  playerPos,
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
  revealAtWorldPos,
  rebuildLocalPlayerAvatar,
} from "./state/runtime.js";
import {
  canvasContainer,
  markersLayer,
  loadingOverlay,
  loadingStatus,
  loadingBar,
  compassDialEl,
  exploreDisplayEl,
  sidePanel,
  togglePanelBtn,
  toggleFogBtn,
  showMapToast,
} from "./ui/domRefs.js";
import { projectToScreen, updateFloatingMarkers } from "./ui/markers.js";
import {
  initInputControls,
  updatePlayerMovement,
  walkPlayerTo,
} from "./controls/inputController.js";
import {
  connectLiveRoom,
  initMultiplayerControls,
  pushGroupUpdate,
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

// Register Offline PWA Service Worker + Auto-update so phones NEVER stay stuck on an old cached UI!
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .then((reg) => {
        reg.update().catch(() => {});
      })
      .catch(() => {});
  });
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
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

// --- MINIJUEGOS (minigames.js wiring + Arena Isolation) ---
function setMarkersLayerVisible(visible) {
  if (!markersLayer) return;
  markersLayer.style.display = visible ? "" : "none";
}

function snapCameraImmediate() {
  if (!camera || !camTarget || !cameraState) return;
  camera.position.set(
    camTarget.x + Math.sin(cameraState.currentAzimuth) * ISO_HORIZ_DIST * cameraState.zoom,
    camTarget.y + ISO_HEIGHT * cameraState.zoom,
    camTarget.z + Math.cos(cameraState.currentAzimuth) * ISO_HORIZ_DIST * cameraState.zoom
  );
  camera.lookAt(camTarget);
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

  // Coherent Parque El Bosque sky & soft horizon fog (eliminates any black void)
  const tod = rt.timeOfDayMode || "day";
  if (tod === "night") {
    scene.background = new THREE.Color(0x183040);
    scene.fog = new THREE.Fog(0x1d394a, 22, 58);
  } else if (tod === "dusk") {
    scene.background = new THREE.Color(0xdfa37e);
    scene.fog = new THREE.Fog(0xd8a386, 24, 60);
  } else {
    scene.background = new THREE.Color(0x95dfea);
    scene.fog = new THREE.Fog(0xb2ebd9, 26, 66);
  }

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

  rt.isMovingToTarget = false;
  rt.activePath = [];
  if (destRing) destRing.visible = false;

  setMarkersLayerVisible(false);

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
    enterMinigameArena,
    exitMinigameArena,
    setMarkersLayerVisible,
    setCameraMode: (mode, bounds) => {
      if (rt.strategyCamera) {
        rt.strategyCamera.setCameraMode(mode, bounds);
      }
    },
    onPlayerTeleport: (wx, wz) => {
      rt.isMovingToTarget = false;
      rt.activePath = [];
      destRing.visible = false;
      const py = getWalkableGroundY(wx, wz);
      playerPos.set(wx, py, wz);
      playerGroup.position.copy(playerPos);
      camTarget.copy(playerPos);
    },
    onCameraZoomOverride: (z) => {
      cameraState.zoom = z;
    },
    onEnterBattleFog: (sx, sz) => {
      fog.enterBattleFog(sx, sz);
      if (toggleFogBtn) toggleFogBtn.textContent = "👁️ Vista Libre";
    },
    onRevealBattleFog: (wx, wz) => {
      fog.revealBattleFog(wx, wz);
    },
    onExitBattleFog: () => {
      fog.exitBattleFog();
    },
    onAwardReward: (xp, commPts, icon, title, note) => {
      state.xp += xp;
      state.communityPoints = (state.communityPoints || 0) + commPts;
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
        bitacoraEntries: [bitacoraEntry],
      });
      renderAllUI();
      playSuccessFanfare();
      showMapToast(`🏆 ¡${title}! +${xp} XP • +${commPts} pts Comunidad`, 3600);
    },
  });

  const wireMinigameBtn = (id, starter, collapsePanel = true) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener("click", () => {
      if (collapsePanel) {
        sidePanel.classList.add("collapsed");
        togglePanelBtn.textContent = "🎯 Menú";
      }
      rt.minigames[starter]();
    });
  };
  wireMinigameBtn("play-caza-btn", "startRobandoLaCaza");
  wireMinigameBtn("play-argolla-btn", "startArgollaIndia");
  wireMinigameBtn("play-kim-btn", "startKimAndKnots", false);
  wireMinigameBtn("play-rally-btn", "startRallyDeClaves");
  wireMinigameBtn("play-panuelo-btn", "startRobarElPanuelo");

  // Connect live multiplayer room for current Group Number
  connectLiveRoom();
}

// --- 1) SCENE, LIGHTS, ISOMETRIC CAMERA ---
bindSceneSetup(
  createSceneSetup({
    canvasContainer,
    defaultGroundY: DEFAULT_GROUND_Y,
    compassDialEl,
    width: window.innerWidth,
    height: window.innerHeight,
  })
);

// --- 2) PLAYER AVATAR + DESTINATION RING ---
rebuildLocalPlayerAvatar();
scene.add(playerGroup);
bindDestRing(scene);

// --- 3) NAVIGATION GRID SYSTEM (A*, walkability, collision) ---
bindNavigation(createNavigationSystem({}));

// --- 4) 3D VOLUMETRIC FOG OF WAR ---
bindFog(
  createFogOfWarSystem({
    scene,
    getState: () => state,
    getPlayerPos: () => playerPos,
    getMapBounds: () => ({
      terrainBounds: rt.terrainBounds,
      mapCenter,
      mapSize,
      mapRadius: rt.mapRadius,
    }),
    exploreDisplayEl,
    onSaveGroupState: saveGroupState,
    getGroupNumber: () => session.groupNumber,
    clientId: CLIENT_ID,
    onOfflineSyncNeeded: () => setPendingOfflineSync(true),
  })
);

// --- 5) CONTROLS (A* tap-to-walk, joystick, WASD/Q/E, strategy camera bridge) ---
initInputControls();

// --- 6) MODALS, HUD & MULTIPLAYER CONTROLS ---
initEntryModal();
initEvidenceModal();
initHudControls();
initMultiplayerControls();

// --- 7) LOAD 3D MAP MODEL (700m x 700m EL BOSQUE + NEIGHBORHOOD) ---
function startTerrainLoad(retryCount = 0) {
  const modelUrl =
    retryCount > 0
      ? `./assets/el_bosque.glb?v=${Date.now()}`
      : "./assets/el_bosque.glb";

  loadTerrainModel({
    scene,
    modelUrl,
    buildNavigationGrid: nav.buildNavigationGrid,
    getNavData: nav.getNavData,
    isInAnyPark: nav.isInAnyPark,
    pointInTri2D: nav.pointInTri2D,
    parkGrid: nav.getNavData().parkGrid,
    roadGrid: nav.getNavData().roadGrid,
    onProgress: ({ total, percent }) => {
      if (total > 0) {
        loadingBar.style.width = `${percent}%`;
        loadingStatus.textContent = `Descargando terreno 3D (${percent}%)...`;
      }
    },
    onError: () => {
      loadingStatus.textContent = "No se pudo cargar el terreno 3D. Revisa tu conexión.";
    },
    onLoaded: (info) => {
      const hasValidTerrain =
        info &&
        info.mapSize &&
        Number.isFinite(info.mapRadius) &&
        info.mapRadius > 0.5 &&
        info.mapSize.x > 0.5 &&
        info.mapSize.z > 0.5;

      if (!hasValidTerrain) {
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
        loadingStatus.textContent =
          "El modelo 3D del terreno llegó vacío. Recarga la página para volver a descargarlo.";
        return;
      }

      loadingStatus.textContent = "Calibrando escala 700m, calles y niebla blanca 3D...";
      loadingBar.style.width = "100%";

      rt.terrainMeshRoot = info.terrainMeshRoot;
      rt.terrainBounds = info.terrainBounds;
      mapCenter.copy(info.mapCenter);
      mapSize.copy(info.mapSize);
      rt.mapRadius = info.mapRadius;
      rt.churchPeakPos = info.churchPeakPos;

    const navData = nav.getNavData();

    // Mini Planché de Fútbol (gray concrete court in Parque El Bosque for future Argolla India)
    createMiniPlancheCourt({ scene, getWalkableGroundY });

    // Authentic El Bosque / San Francisco de Dos Ríos 3D trees in Boulevard & ALL parks
    populateCostaRicanTrees({
      scene,
      mapCenter,
      mapRadius: rt.mapRadius,
      obstacleGrid: navData.obstacleGrid,
      roadGrid: navData.roadGrid,
      worldToNavGrid,
      getWalkableGroundY,
      isInAnyPark,
      isNearRoad: nav.isNearRoad,
    });

    // Dense Costa Rican houses, 2-story, pulperías, sodas & floristerías
    const hood = populateNeighborhoodBuildings({ scene, nav, zones: ZONES });
    rt.neighborhoodGroup = hood.neighborhoodGroup;
    rt.neighborhoodBuildings = hood.neighborhoodBuildings;
    rt.neighborhoodWindowGlassMat = hood.neighborhoodWindowGlassMat;

    // Keep every street & park 100% open for walking
    clearRoadAndParkObstacles(navData.roadGrid, navData.parkGrid, navData.obstacleGrid);

    // Phase 3: Parked cars, live moving traffic & street details
    populateParkedVehicles({ scene, nav, neighborhoodBuildings: rt.neighborhoodBuildings });
    const traffic = initTrafficVehicles({ scene, nav });
    rt.trafficLanes = traffic.trafficLanes;
    rt.trafficVehicles = traffic.trafficVehicles;
    const street = populateStreetDetails({ scene, nav, trafficLanes: rt.trafficLanes });
    rt.streetLampBulbMat = street.streetLampBulbMat;
    rt.streetLightHaloMat = street.streetLightHaloMat;
    rt.streetLightHaloMesh = street.streetLightHaloMesh;
    rt.streetLightBulbHaloMesh = street.streetLightBulbHaloMesh;

    // Phase 4: El Bosque landmarks, strolling neighbors & park fauna
    createElBosqueLandmarks();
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

    // 3D white volumetric Fog of War, Central Park camp, Comunidad Viva NPCs & peers
    fog.initFogOfWar();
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
    createCampUpgrades({
      scene,
      zoneWorldPositions,
      findNearestWalkable,
      groupMissions: GROUP_MISSIONS,
      state,
      campUpgradeMeshes,
    });
    createCommunityEvents();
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
    revealAtWorldPos(playerPos.x, playerPos.z, true);

    // Self floating label
    rt.playerLabelEl = document.createElement("div");
    rt.playerLabelEl.className = "peer-label is-self";
    rt.playerLabelEl.textContent = `${session.playerName} (Tú)`;
    markersLayer.appendChild(rt.playerLabelEl);

    renderAllUI();
    initMinigames();
      setTimeout(() => {
        loadingOverlay.classList.add("hidden");
      }, 300);
    },
  });
}

startTerrainLoad(0);

// --- 8) PROJECTION & ANIMATION LOOP ---
let lastFrameMs = performance.now();
let elapsed = 0;

function animate(nowMs = performance.now()) {
  requestAnimationFrame(animate);
  const dt = Math.min(Math.max((nowMs - lastFrameMs) * 0.001, 0), 0.05);
  lastFrameMs = nowMs;
  elapsed += dt;

  if (!rt.inMinigameArena) {
    // 3D white volumetric mist shaders + instanced cloud puffs (smooth dissolve as map is explored)
    fog.updateFogVisuals(dt, elapsed);

    // Animate Central Park campfire flame
    if (rt.campFlameMesh) {
      rt.campFlameMesh.scale.y = 0.9 + Math.sin(elapsed * 11) * 0.16;
      rt.campFlameMesh.scale.x = 0.95 + Math.cos(elapsed * 8) * 0.08;
    }

    // Animate moving El Bosque traffic (cars, pickups, San José urban buses & delivery trucks)
    updateTrafficVehicles(dt, { trafficVehicles: rt.trafficVehicles, playerPos, nav });

    // Phase 4: Strolling neighborhood walkers, park birds/butterflies & gentle Scout flag wave
    updateNeighborhoodWalkers(dt, elapsed);
    updateParkFauna(dt, elapsed);
    if (rt.scoutFlagCloth) {
      rt.scoutFlagCloth.rotation.y = Math.sin(elapsed * 3.4) * 0.16;
    }
    if (rt.valleHorizon) {
      rt.valleHorizon.update(dt, elapsed);
    }
  }

  // Player movement (Q/E rotation, compass, joystick/WASD, A* tap-to-walk)
  const { playerMoving, playerSprinting } = updatePlayerMovement(dt);
  animateScoutAvatar(
    rt.playerAvatarMesh,
    playerMoving || rt.minigameSprinting,
    playerSprinting || rt.minigameSprinting,
    dt,
    elapsed
  );

  if (!rt.inMinigameArena) {
    syncSelfToServer(false, playerMoving);

    // Smoothly animate live connected multiplayer teammates
    updateRemotePlayers(dt, elapsed);

    // Auto-select zone when player walks close to a station
    autoSelectNearbyZone();

    // Simulated group peers
    updateSimulatedPeers(dt, elapsed);
  }

  // Smooth rotatable strategy isometric camera (Follow Scout OR Free Pan / RCT Edge-Scroll)
  if (rt.strategyCamera) {
    rt.strategyCamera.update(dt);
  } else {
    camTarget.lerp(playerPos, 0.09);
  }
  const desiredCam = new THREE.Vector3(
    camTarget.x + Math.sin(cameraState.currentAzimuth) * ISO_HORIZ_DIST * cameraState.zoom,
    camTarget.y + ISO_HEIGHT * cameraState.zoom,
    camTarget.z + Math.cos(cameraState.currentAzimuth) * ISO_HORIZ_DIST * cameraState.zoom
  );
  camera.position.lerp(desiredCam, 0.12);
  camera.lookAt(camTarget);

  if (!rt.inMinigameArena) {
    updateFloatingMarkers();

    // Update playable 3D Comunidad Viva quests & anti-farming cooldowns
    if (rt.community) {
      rt.community.update(dt, elapsed, playerPos);
    }
  }

  if (rt.minigames && rt.minigames.isActive()) {
    rt.minigames.update(dt, elapsed, playerPos);
  }

  renderer.render(scene, camera);
}

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();

// Dynamic HUD top offset so side-panel never overlaps wrapped .hud-top
(() => {
  const hudTop = document.querySelector(".hud-top");
  if (!hudTop) return;
  const sync = () => {
    if (hudTop.offsetHeight > 0) {
      document.documentElement.style.setProperty("--hud-top-offset", `${hudTop.offsetTop + hudTop.offsetHeight + 10}px`);
    }
  };
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(sync).observe(hudTop);
  window.addEventListener("resize", sync);
  sync();
})();
