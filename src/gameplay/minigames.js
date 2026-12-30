import * as THREE from "three";
import { createArgollaIndia } from "./minigames/argollaIndia.js";
import { createKimAndKnots } from "./minigames/kimAndKnots.js";
import { createRobandoLaCaza } from "./minigames/robandoLaCaza.js";
import { createRallyDeClaves } from "./minigames/rallyDeClaves.js";
import { createRobarElPanuelo } from "./minigames/robarElPanuelo.js";

// --- MINIJUEGOS SCOUT 3D VS BOTS ---
// 1) Robando la Caza (Modo Batalla en Parque El Bosque, banderín + duelo 🔥 Fuego / 🪵 Madera / 💧 Agua)
// 2) Argolla India (3v3 vs Bots en Planché Instanciado 14×8 aislado en (0,0,0), anillos de equipo, sprint/finta y tiro parabólico apuntado)

export function createMinigamesController(ctx) {
  const {
    scene,
    MINI_PLANCHE,
    createScoutAvatar,
    getWalkableGroundY,
    isWalkable,
    findNearestWalkable,
    animateScoutAvatar,
    showMapToast,
    markersLayer,
    onPlayerTeleport,
    onCameraZoomOverride,
    onAwardReward,
    enterMinigameArena,
    exitMinigameArena,
    setMarkersLayerVisible,
    setCameraMode,
    getPlayerGroup,
    getPlayerAvatarMesh,
    getCamera,
    getDomElement,
    getTimeOfDay,
    setMinigameSprinting,
    onDismountBike,
  } = ctx;

  // Root 3D group for active minigame objects (tagged so arena isolation keeps it visible)
  const gameGroup = new THREE.Group();
  gameGroup.userData.isMinigameGroup = true;
  scene.add(gameGroup);

  // DOM Elements
  const bannerEl = document.getElementById("minigame-banner");
  const bannerTitleEl = document.getElementById("mg-title");
  const bannerStatusEl = document.getElementById("mg-status");
  const bannerScoreEl = document.getElementById("mg-score");
  const bannerActionsEl = document.getElementById("mg-actions");
  const exitBtn = document.getElementById("mg-exit-btn");

  const duelModal = document.getElementById("duel-modal");
  const duelSubtitle = document.getElementById("duel-subtitle");
  const duelResultEl = document.getElementById("duel-result");
  const duelChoicesEl = document.getElementById("duel-choices");

  // Fase 4 Challenge Modal (Juego de Kim, Duelo de Nudos & Rally de Claves)
  const challengeModal = document.getElementById("challenge-modal");
  const chIconEl = document.getElementById("ch-icon");
  const chTitleEl = document.getElementById("ch-title");
  const chSubtitleEl = document.getElementById("ch-subtitle");
  const chBodyEl = document.getElementById("ch-body");
  const chCloseBtn = document.getElementById("ch-close-btn");

  let activeMode = null; // null | "caza" | "argolla" | "rally" | "panuelo"
  let activeLabels = [];
  let pendingStopTimer = null;

  // --- MINIGAME STATES ---


  // Persistent bottom-right circular touch controls container for right-thumb action gameplay
  let touchControlsEl = document.getElementById("mg-touch-controls");
  if (!touchControlsEl && typeof document !== "undefined") {
    touchControlsEl = document.createElement("div");
    touchControlsEl.id = "mg-touch-controls";
    touchControlsEl.className = "mg-touch-controls hidden";
    document.body.appendChild(touchControlsEl);
  }

  // Giant Pass Counter HUD + Floating Big Number Splash
  let passBigHudEl = document.getElementById("mg-pass-big-hud");
  if (!passBigHudEl && typeof document !== "undefined") {
    passBigHudEl = document.createElement("div");
    passBigHudEl.id = "mg-pass-big-hud";
    passBigHudEl.className = "mg-pass-big-hud hidden";
    document.body.appendChild(passBigHudEl);
  }

  let passSplashEl = document.getElementById("mg-pass-splash");
  let passSplashTimer = null;
  if (!passSplashEl && typeof document !== "undefined") {
    passSplashEl = document.createElement("div");
    passSplashEl.id = "mg-pass-splash";
    passSplashEl.className = "mg-pass-splash";
    document.body.appendChild(passSplashEl);
  }

  function triggerBigPassSplash(count) {
    if (!passSplashEl) return;
    const ready = count >= 3;
    passSplashEl.innerHTML = `
      <strong>${count}</strong>
      <span>${ready ? "🔥 ¡LISTO PARA ENCESTAR!" : count === 1 ? "🤝 ¡PASE!" : "🤝 ¡PASES!"}</span>
    `;
    passSplashEl.classList.add("show");
    if (passSplashTimer) clearTimeout(passSplashTimer);
    passSplashTimer = setTimeout(() => {
      passSplashEl.classList.remove("show");
    }, 850);

    const numEl = document.getElementById("mg-pass-big-num");
    if (numEl) {
      numEl.classList.remove("is-bump");
      void numEl.offsetWidth;
      numEl.classList.add("is-bump");
      setTimeout(() => numEl.classList.remove("is-bump"), 220);
    }
  }

  if (chCloseBtn) {
    chCloseBtn.addEventListener("click", () => {
      challengeModal.classList.add("hidden");
      rallyMod.onModalClose();
    });
  }

  function scheduleStopMinigame(delayMs) {
    if (pendingStopTimer) clearTimeout(pendingStopTimer);
    pendingStopTimer = setTimeout(() => {
      pendingStopTimer = null;
      stopMinigame(false);
    }, delayMs);
  }

  function clearGameObjects() {
    while (gameGroup.children.length > 0) {
      const child = gameGroup.children[0];
      gameGroup.remove(child);
    }
    activeLabels.forEach((el) => el.remove());
    activeLabels = [];
  }

  function lockOpenMapMinigameCamera(bounds) {
    document.body.classList.add("in-minigame-arena");
    if (typeof setMarkersLayerVisible === "function") {
      setMarkersLayerVisible(false);
    } else if (markersLayer) {
      markersLayer.style.display = "none";
    }
    if (typeof setCameraMode === "function") {
      setCameraMode("minigame", bounds);
    }
    if (bounds && typeof bounds.zoom === "number") {
      onCameraZoomOverride(bounds.zoom);
    }
  }

  // Distinct team ring placed under feet for instant visual reading without floating text clutter
  function createTeamFootRing(colorHex, { isSelf = false, radius = 0.28 } = {}) {
    const grp = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.92, 24),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: isSelf ? 0.24 : 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    disc.rotation.x = -Math.PI / 2;

    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.78, radius, 28),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    outerRing.rotation.x = -Math.PI / 2;
    grp.add(disc, outerRing);

    if (isSelf) {
      const innerRing = new THREE.Mesh(
        new THREE.RingGeometry(radius * 0.5, radius * 0.64, 24),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      innerRing.rotation.x = -Math.PI / 2;
      innerRing.position.y = 0.002;
      grp.add(innerRing);
    }

    grp.position.y = 0.014;
    return grp;
  }

  function createFlagMesh(colorHex) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.018, 0.55, 6),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc })
    );
    pole.position.y = 0.275;
    const cloth = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.26, 3),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.45,
      })
    );
    cloth.rotation.z = -Math.PI / 2;
    cloth.position.set(0.12, 0.44, 0);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.2, 20),
      new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    g.add(pole, cloth, ring);
    return g;
  }
  const getActiveMode = () => activeMode;
  const setActiveMode = (mode) => { activeMode = mode; };
  const shared = { scene, getPlayerPos: ctx.getPlayerPos, walkPlayerTo: ctx.walkPlayerTo, MINI_PLANCHE, createScoutAvatar, getWalkableGroundY, isWalkable, findNearestWalkable, animateScoutAvatar, showMapToast, onPlayerTeleport, onCameraZoomOverride, onAwardReward, enterMinigameArena, setCameraMode, getPlayerGroup, getPlayerAvatarMesh, getCamera, getDomElement, getTimeOfDay, setMinigameSprinting, gameGroup, touchControlsEl, passBigHudEl, triggerBigPassSplash, bannerEl, bannerTitleEl, bannerStatusEl, bannerScoreEl, bannerActionsEl, duelModal, duelSubtitle, duelResultEl, duelChoicesEl, challengeModal, chIconEl, chTitleEl, chSubtitleEl, chBodyEl, getActiveMode, setActiveMode, scheduleStopMinigame, clearGameObjects, lockOpenMapMinigameCamera, createTeamFootRing, createFlagMesh, stopMinigame };
  const cazaMod = createRobandoLaCaza(shared);
  const rallyMod = createRallyDeClaves(shared);
  const panueloMod = createRobarElPanuelo(shared);
  const argollaMod = createArgollaIndia(shared);


  // =========================================================================
  // MINIJUEGO 3 (FASE 4): JUEGO DE KIM & DUELO DE NUDOS (MODULAR)
  // =========================================================================
  const { startKimAndKnots, stopKimAndKnots } = createKimAndKnots({
    challengeModal,
    chIconEl,
    chTitleEl,
    chSubtitleEl,
    chBodyEl,
    showMapToast,
    onAwardReward,
  });


  // =========================================================================
  // EXIT / CLEANUP
  // =========================================================================
  function stopMinigame(silent = false) {
    stopKimAndKnots();
    if (pendingStopTimer) {
      clearTimeout(pendingStopTimer);
      pendingStopTimer = null;
    }
    if (!activeMode) return;
    activeMode = null;
    cazaMod.stop();
    argollaMod.stop();
    rallyMod.stop();
    panueloMod.stop();

    clearGameObjects();
    bannerEl.classList.add("hidden");
    bannerEl.classList.remove("is-argolla-hud", "is-caza-hud");
    if (touchControlsEl) {
      touchControlsEl.classList.add("hidden");
      touchControlsEl.innerHTML = "";
    }
    if (passBigHudEl) {
      passBigHudEl.classList.add("hidden");
      passBigHudEl.classList.remove("is-ready");
      passBigHudEl.innerHTML = "";
    }
    if (passSplashEl) {
      passSplashEl.classList.remove("show");
    }
    if (passSplashTimer) {
      clearTimeout(passSplashTimer);
      passSplashTimer = null;
    }
    document.body.classList.remove("in-minigame-arena", "in-caza-hud");
    duelModal.classList.add("hidden");
    challengeModal.classList.add("hidden");

    if (typeof exitMinigameArena === "function") {
      exitMinigameArena();
    } else {
      if (typeof setMarkersLayerVisible === "function") setMarkersLayerVisible(true);
      if (typeof setCameraMode === "function") setCameraMode("exploration");
      onCameraZoomOverride(0.27);
    }

    if (!silent) showMapToast("🏕️ Regresaste al Modo Exploración de Parque El Bosque", 2200);
  }

  if (exitBtn) exitBtn.addEventListener("click", () => stopMinigame(false));

  // =========================================================================
  // FRAME UPDATE
  // =========================================================================
  function update(dt, elapsed, playerPos) {
    if (activeMode === "caza") {
      cazaMod.update(dt, elapsed, playerPos);
    } else if (activeMode === "argolla") {
      argollaMod.update(dt, elapsed, playerPos);
    } else if (activeMode === "rally") {
      rallyMod.update(dt, elapsed, playerPos);
    } else if (activeMode === "panuelo") {
      panueloMod.update(dt, elapsed, playerPos);
    }
  }

  function dismountBikeForMinigame() {
    if (typeof onDismountBike === "function") {
      onDismountBike();
    }
  }

  function startMinigameById(gameId, options = {}) {
    dismountBikeForMinigame();
    switch (gameId) {
      case "robando_la_caza":
      case "caza":
        return cazaMod.start(options);
      case "argolla_india":
      case "argolla":
        return argollaMod.start(options);
      case "duelo_nudos":
      case "nudos":
      case "juego_kim":
      case "kim":
        return startKimAndKnots(options);
      case "rally":
        return rallyMod.start(options);
      case "panuelo":
        return panueloMod.start(options);
      default:
        return null;
    }
  }

  return {
    startMinigameById,
    startRobandoLaCaza: (...args) => {
      dismountBikeForMinigame();
      return cazaMod.start(...args);
    },
    startArgollaIndia: (...args) => {
      dismountBikeForMinigame();
      return argollaMod.start(...args);
    },
    startKimAndKnots: (...args) => {
      dismountBikeForMinigame();
      return startKimAndKnots(...args);
    },
    startRallyDeClaves: (...args) => {
      dismountBikeForMinigame();
      return rallyMod.start(...args);
    },
    startRobarElPanuelo: (...args) => {
      dismountBikeForMinigame();
      return panueloMod.start(...args);
    },
    stopMinigame,
    update,
    isActive: () => activeMode !== null,
    getActiveMode,
  };
}
