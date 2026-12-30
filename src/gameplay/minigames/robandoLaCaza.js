import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createBattleFog, DEFAULT_REVEAL_RADIUS } from "./battleFog.js";

const TOTAL_ROUNDS = 3;
const HIDDEN_FLAG_SCALE = 0.55;
const FLAG_CAPTURE_RADIUS = 0.48;
const MIN_FLAG_RELOCATE_DIST = 2.0;

const MEDIEVAL_MODEL_SPECS = {
  arco: { file: "med_arco.glb", targetHeight: 0.78 },
  enredadera: { file: "med_enredadera.glb", targetHeight: 0.52 },
  carreta: { file: "med_carreta.glb", targetHeight: 0.34 },
  caja: { file: "med_caja.glb", targetHeight: 0.19 },
  cerca1: { file: "med_cerca_1.glb", targetHeight: 0.24 },
  cerca2: { file: "med_cerca_2.glb", targetHeight: 0.24 },
};

// In-memory cache shared across runs so GLBs load on demand only on first Robando la Caza start
const medievalModelCache = new Map();
let sharedMedievalLoader = null;

function resolveMedievalModelUrl(file) {
  const base =
    typeof import.meta !== "undefined" && import.meta.env && typeof import.meta.env.BASE_URL === "string"
      ? import.meta.env.BASE_URL
      : "/";
  return `${base.replace(/\/?$/, "/")}models/minigames/${file}`;
}

function normalizeMedievalTemplate(root, targetHeight) {
  const wrapper = new THREE.Group();
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const refDim = Math.max(size.y, 0.001);
  const scale = targetHeight / refDim;
  root.scale.multiplyScalar(scale);
  root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  root.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  wrapper.add(root);
  return wrapper;
}

function loadMedievalModelCached(key) {
  const spec = MEDIEVAL_MODEL_SPECS[key];
  if (!spec) return Promise.resolve(null);
  if (medievalModelCache.has(key)) {
    return medievalModelCache.get(key);
  }
  // Silent fallback in Node / headless test environments
  if (typeof window === "undefined" || typeof fetch !== "function") {
    return Promise.resolve(null);
  }
  if (!sharedMedievalLoader) {
    sharedMedievalLoader = new GLTFLoader();
  }
  const url = resolveMedievalModelUrl(spec.file);
  const promise = new Promise((resolve) => {
    try {
      sharedMedievalLoader.load(
        url,
        (gltf) => {
          if (!gltf || !gltf.scene) {
            resolve(null);
            return;
          }
          resolve(normalizeMedievalTemplate(gltf.scene, spec.targetHeight));
        },
        undefined,
        () => resolve(null)
      );
    } catch {
      resolve(null);
    }
  });
  medievalModelCache.set(key, promise);
  return promise;
}

const MEDIEVAL_ARCH_PLACEMENTS = [
  { x: -3.65, z: 0.15, rotY: 0.55 },
  { x: -1.65, z: -2.65, rotY: 0.55 },
  { x: -3.55, z: -2.05, rotY: -0.85 },
];

const MEDIEVAL_CART_PLACEMENTS = [
  { x: -2.55, z: -2.65, rotY: 0.4 },
  { x: -0.65, z: -0.95, rotY: -0.7 },
  { x: -3.85, z: -1.15, rotY: 1.2 },
  { x: -1.45, z: 0.45, rotY: -1.1 },
];

const MEDIEVAL_CRATE_PLACEMENTS = [
  { x: -2.25, z: -2.35, rotY: 0.3, scale: 1.0 },
  { x: -2.12, z: -2.44, rotY: 1.1, scale: 0.85 },
  { x: -0.95, z: -0.75, rotY: -0.5, scale: 1.0 },
  { x: -0.82, z: -0.65, rotY: 0.8, scale: 0.82 },
  { x: -4.05, z: -1.42, rotY: 0.2, scale: 0.95 },
  { x: -3.92, z: -1.52, rotY: -0.9, scale: 0.84 },
  { x: -1.22, z: 0.25, rotY: 0.65, scale: 0.96 },
  { x: -1.12, z: 0.15, rotY: -0.35, scale: 0.82 },
];

const MEDIEVAL_FENCE_PLACEMENTS = [
  { key: "cerca1", x: -4.85, z: -1.55, rotY: 1.45 },
  { key: "cerca2", x: -4.75, z: -1.95, rotY: 1.55 },
  { key: "cerca1", x: -2.85, z: -4.15, rotY: 0.15 },
  { key: "cerca2", x: -1.85, z: -4.1, rotY: -0.12 },
  { key: "cerca1", x: -0.25, z: -2.55, rotY: 1.65 },
  { key: "cerca2", x: -0.25, z: -1.45, rotY: 1.5 },
  { key: "cerca1", x: -3.05, z: 0.95, rotY: -0.18 },
  { key: "cerca2", x: -2.55, z: 0.98, rotY: 0.08 },
];

const MEDIEVAL_BANNER_COLORS = [0xb91c1c, 0xeab308, 0x1d4ed8]; // Crimson, Gold, Royal Blue

function createPennantGeometry() {
  const geo = new THREE.BufferGeometry();
  const vertices = new Float32Array([
    0, 0.09, 0,
    0, -0.09, 0,
    0.26, 0.01, 0,
  ]);
  const normals = new Float32Array([
    0, 0, 1,
    0, 0, 1,
    0, 0, 1,
  ]);
  geo.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  return geo;
}

const BATTLE_FOG_BOUNDS = {
  minX: -6.0,
  maxX: 1.1,
  minZ: -5.3,
  maxZ: 2.4,
};

// Strict interior bounds of Parque El Bosque so every flag spawn stays inside the playable park
const PARK_FLAG_BOUNDS = {
  minX: -5.3,
  maxX: 0.3,
  minZ: -4.5,
  maxZ: 1.35,
};

const RED_FLAG_SPOTS = [
  { x: -1.1, z: -3.2 },
  { x: -2.4, z: -3.8 },
  { x: -0.9, z: -2.0 },
  { x: -3.4, z: -3.4 },
  { x: -4.2, z: -2.4 },
  { x: -1.6, z: -0.6 },
  { x: -3.1, z: -0.9 },
  { x: -2.2, z: 0.55 },
  { x: -0.45, z: -3.4 },
  { x: -4.6, z: -0.5 },
];

const RPS_RULES = {
  fuego: { beats: "madera", icon: "🔥", label: "Fuego" },
  madera: { beats: "agua", icon: "🪵", label: "Madera" },
  agua: { beats: "fuego", icon: "💧", label: "Agua" },
};

export function createRobandoLaCaza(shared) {
  const { scene, createScoutAvatar, getWalkableGroundY, isWalkable, findNearestWalkable, animateScoutAvatar, showMapToast, onPlayerTeleport, onAwardReward, setCameraMode, gameGroup, bannerEl, bannerTitleEl, bannerStatusEl, bannerScoreEl, bannerActionsEl, duelModal, duelSubtitle, duelResultEl, duelChoicesEl, getActiveMode, setActiveMode, scheduleStopMinigame, clearGameObjects, lockOpenMapMinigameCamera, createTeamFootRing, createFlagMesh, stopMinigame, getPlayerPos } = shared;
  const battleFog = createBattleFog();
  let caza = null;
  let medievalArenaGroup = null;
  let medievalMountToken = 0;
  let bannerInstancedMesh = null;
  let bannerPoleInstancedMesh = null;
  let bannerConfigs = [];
  const bannerDummy = new THREE.Object3D();

  function disposeMedievalArena() {
    medievalMountToken += 1;
    if (bannerInstancedMesh) {
      bannerInstancedMesh.geometry?.dispose?.();
      bannerInstancedMesh.material?.dispose?.();
      bannerInstancedMesh = null;
    }
    if (bannerPoleInstancedMesh) {
      bannerPoleInstancedMesh.geometry?.dispose?.();
      bannerPoleInstancedMesh.material?.dispose?.();
      bannerPoleInstancedMesh = null;
    }
    bannerConfigs = [];
    if (medievalArenaGroup) {
      if (medievalArenaGroup.parent) {
        medievalArenaGroup.parent.remove(medievalArenaGroup);
      }
      medievalArenaGroup.clear();
      medievalArenaGroup = null;
    }
  }

  function buildMedievalBanners(group) {
    const configs = [];
    let colorIdx = 0;

    // Pair pennants flanking each stone arch
    for (const arch of MEDIEVAL_ARCH_PLACEMENTS) {
      const cosR = Math.cos(arch.rotY);
      const sinR = Math.sin(arch.rotY);
      for (const side of [-0.36, 0.36]) {
        const x = arch.x + cosR * side;
        const z = arch.z - sinR * side;
        const y = getWalkableGroundY(x, z);
        configs.push({
          x,
          y,
          z,
          poleHeight: 0.72,
          baseYaw: arch.rotY + (side > 0 ? 0.35 : -0.35),
          phase: configs.length * 0.9,
          speed: 2.6 + (configs.length % 3) * 0.35,
          color: MEDIEVAL_BANNER_COLORS[colorIdx++ % MEDIEVAL_BANNER_COLORS.length],
        });
      }
    }

    // Add a medieval pennant beside each wooden cart
    for (const cart of MEDIEVAL_CART_PLACEMENTS) {
      const x = cart.x + Math.cos(cart.rotY) * 0.32;
      const z = cart.z - Math.sin(cart.rotY) * 0.32;
      const y = getWalkableGroundY(x, z);
      configs.push({
        x,
        y,
        z,
        poleHeight: 0.58,
        baseYaw: cart.rotY + 0.5,
        phase: configs.length * 1.15,
        speed: 2.4 + (configs.length % 3) * 0.4,
        color: MEDIEVAL_BANNER_COLORS[colorIdx++ % MEDIEVAL_BANNER_COLORS.length],
      });
    }

    if (configs.length === 0) return;

    const poleGeo = new THREE.CylinderGeometry(0.011, 0.014, 1.0, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.85 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, configs.length);
    poles.userData.isMedievalArena = true;

    const pennantGeo = createPennantGeometry();
    const pennantMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.6,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const pennants = new THREE.InstancedMesh(pennantGeo, pennantMat, configs.length);
    pennants.userData.isMedievalArena = true;
    const tmpColor = new THREE.Color();

    configs.forEach((cfg, idx) => {
      bannerDummy.position.set(cfg.x, cfg.y + cfg.poleHeight * 0.5, cfg.z);
      bannerDummy.rotation.set(0, 0, 0);
      bannerDummy.scale.set(1, cfg.poleHeight, 1);
      bannerDummy.updateMatrix();
      poles.setMatrixAt(idx, bannerDummy.matrix);

      bannerDummy.position.set(cfg.x, cfg.y + cfg.poleHeight - 0.1, cfg.z);
      bannerDummy.rotation.set(0, cfg.baseYaw, 0);
      bannerDummy.scale.set(1, 1, 1);
      bannerDummy.updateMatrix();
      pennants.setMatrixAt(idx, bannerDummy.matrix);
      pennants.setColorAt(idx, tmpColor.setHex(cfg.color));
    });

    poles.instanceMatrix.needsUpdate = true;
    pennants.instanceMatrix.needsUpdate = true;
    if (pennants.instanceColor) pennants.instanceColor.needsUpdate = true;

    group.add(poles, pennants);
    bannerPoleInstancedMesh = poles;
    bannerInstancedMesh = pennants;
    bannerConfigs = configs;
  }

  function updateMedievalBanners(elapsed) {
    if (!bannerInstancedMesh || bannerConfigs.length === 0) return;
    for (let i = 0; i < bannerConfigs.length; i++) {
      const cfg = bannerConfigs[i];
      const wave = Math.sin(elapsed * cfg.speed + cfg.phase);
      const flutter = Math.sin(elapsed * cfg.speed * 1.9 + cfg.phase * 1.3);
      bannerDummy.position.set(cfg.x, cfg.y + cfg.poleHeight - 0.1, cfg.z);
      bannerDummy.rotation.set(0, cfg.baseYaw + wave * 0.24, flutter * 0.07);
      bannerDummy.scale.set(1 + flutter * 0.06, 1, 1);
      bannerDummy.updateMatrix();
      bannerInstancedMesh.setMatrixAt(i, bannerDummy.matrix);
    }
    bannerInstancedMesh.instanceMatrix.needsUpdate = true;
  }

  function mountMedievalArena() {
    disposeMedievalArena();
    const token = ++medievalMountToken;
    const group = new THREE.Group();
    group.name = "medievalArenaGroup";
    group.userData.isMinigameGroup = true;
    group.userData.isMedievalArena = true;
    medievalArenaGroup = group;
    scene.add(group);

    buildMedievalBanners(group);

    const keys = Object.keys(MEDIEVAL_MODEL_SPECS);
    Promise.all(keys.map((k) => loadMedievalModelCached(k)))
      .then((loaded) => {
        if (token !== medievalMountToken || !medievalArenaGroup || medievalArenaGroup !== group) {
          return;
        }
        const templates = {};
        keys.forEach((k, i) => {
          templates[k] = loaded[i];
        });

        const placeClone = (tpl, x, z, rotY = 0, scale = 1, yOffset = 0) => {
          if (!tpl) return;
          const inst = tpl.clone(true);
          inst.position.set(x, getWalkableGroundY(x, z) + yOffset, z);
          inst.rotation.y = rotY;
          if (scale !== 1) inst.scale.setScalar(scale);
          group.add(inst);
        };

        // 3 stone arches framing central clearing entrances + draped vines
        for (const arch of MEDIEVAL_ARCH_PLACEMENTS) {
          placeClone(templates.arco, arch.x, arch.z, arch.rotY, 1.0);
          if (templates.enredadera) {
            const cosR = Math.cos(arch.rotY);
            const sinR = Math.sin(arch.rotY);
            placeClone(
              templates.enredadera,
              arch.x + cosR * 0.24,
              arch.z - sinR * 0.24,
              arch.rotY,
              0.92,
              0.12
            );
            placeClone(
              templates.enredadera,
              arch.x - cosR * 0.24,
              arch.z + sinR * 0.24,
              arch.rotY + Math.PI,
              0.86,
              0.18
            );
          }
        }

        // 4 medieval carts around the rotunda & clearing edges
        for (const cart of MEDIEVAL_CART_PLACEMENTS) {
          placeClone(templates.carreta, cart.x, cart.z, cart.rotY, 1.0);
        }

        // Crate clusters near carts as visual hiding spots
        for (const crate of MEDIEVAL_CRATE_PLACEMENTS) {
          placeClone(templates.caja, crate.x, crate.z, crate.rotY, crate.scale);
        }

        // Short wooden fence segments along clearing borders
        for (const fence of MEDIEVAL_FENCE_PLACEMENTS) {
          placeClone(templates[fence.key], fence.x, fence.z, fence.rotY, 1.0);
        }
      })
      .catch(() => {
        // Silent fallback in offline/headless environments
      });
  }

  function isInsideParkBounds(pos) {
    return (
      pos.x >= PARK_FLAG_BOUNDS.minX &&
      pos.x <= PARK_FLAG_BOUNDS.maxX &&
      pos.z >= PARK_FLAG_BOUNDS.minZ &&
      pos.z <= PARK_FLAG_BOUNDS.maxZ
    );
  }

  function pickNextFlagPos(avoidPositions = [], minDist = MIN_FLAG_RELOCATE_DIST) {
    const validCandidates = [];
    for (const spot of RED_FLAG_SPOTS) {
      const resolved = findNearestWalkable(spot.x, spot.z, 1.5);
      if (isInsideParkBounds(resolved) && isWalkable(resolved.x, resolved.z, 0.08)) {
        validCandidates.push(resolved);
      }
    }

    if (validCandidates.length === 0) {
      return findNearestWalkable(-2.2, -1.8, 2.0);
    }

    const farCandidates = validCandidates.filter((cand) =>
      avoidPositions.every((ref) => Math.hypot(cand.x - ref.x, cand.z - ref.z) >= minDist)
    );

    if (farCandidates.length > 0) {
      return farCandidates[Math.floor(Math.random() * farCandidates.length)].clone();
    }

    // Fallback: choose the candidate that maximizes minimum distance from avoidPositions
    let best = validCandidates[0];
    let bestMinDist = -1;
    for (const cand of validCandidates) {
      const d = avoidPositions.length > 0
        ? Math.min(...avoidPositions.map((ref) => Math.hypot(cand.x - ref.x, cand.z - ref.z)))
        : Infinity;
      if (d > bestMinDist) {
        bestMinDist = d;
        best = cand;
      }
    }
    return best.clone();
  }


  // =========================================================================
  // MINIJUEGO 1: ROBANDO LA CAZA (MODO BATALLA VS BOTS EN PARQUE EL BOSQUE)
  // =========================================================================
  function startRobandoLaCaza() {
    stopMinigame(true);
    setActiveMode("caza");
    clearGameObjects();

    const blueBase = findNearestWalkable(-4.4, 0.85, 2.5);
    const redBase = findNearestWalkable(-0.75, -3.75, 2.5);

    onPlayerTeleport(blueBase.x, blueBase.z);
    battleFog.mount(scene, {
      ...BATTLE_FOG_BOUNDS,
      baseY: Math.max(1.28, Math.max(blueBase.y, redBase.y) + 0.16),
    });
    battleFog.revealAt(blueBase.x, blueBase.z, DEFAULT_REVEAL_RADIUS);

    lockOpenMapMinigameCamera({
      minX: -5.5,
      maxX: 0.6,
      minZ: -4.8,
      maxZ: 1.9,
      lockViewMode: "scout_cam",
      lockPan: true,
      allowRotation: true,
      zoom: 0.27,
      minZoom: 0.18,
      maxZoom: 0.36,
      snap: true,
    });

    if (typeof document !== "undefined" && document.body) {
      document.body.classList.add("in-caza-hud");
    }

    mountMedievalArena();

    const blueRing = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.46, 24),
      new THREE.MeshBasicMaterial({ color: 0x3b82f6, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    blueRing.rotation.x = -Math.PI / 2;
    blueRing.position.set(blueBase.x, blueBase.y + 0.03, blueBase.z);
    gameGroup.add(blueRing);

    const redRing = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.46, 24),
      new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    redRing.rotation.x = -Math.PI / 2;
    redRing.position.set(redBase.x, redBase.y + 0.03, redBase.z);
    gameGroup.add(redRing);

    const playerFootRing = createTeamFootRing(0x38bdf8, { isSelf: true, radius: 0.22 });
    gameGroup.add(playerFootRing);

    const redFlagPos = pickNextFlagPos([blueBase], MIN_FLAG_RELOCATE_DIST);
    const redFlagMesh = createFlagMesh(0xef4444);
    redFlagMesh.scale.setScalar(HIDDEN_FLAG_SCALE);
    redFlagMesh.position.copy(redFlagPos);
    redFlagMesh.visible = false;
    gameGroup.add(redFlagMesh);

    const blueFlagMesh = createFlagMesh(0x3b82f6);
    blueFlagMesh.visible = false;
    gameGroup.add(blueFlagMesh);

    const bots = [0, 1].map((idx) => {
      const start = findNearestWalkable(redBase.x - idx * 0.6, redBase.z + 0.45, 2.5);
      const mesh = createScoutAvatar(0xef4444, false);
      const footRing = createTeamFootRing(0xef4444, { radius: 0.2 });
      mesh.add(footRing);
      mesh.position.copy(start);
      gameGroup.add(mesh);
      return {
        id: idx,
        mesh,
        pos: start.clone(),
        target: findNearestWalkable(-2.2 + (idx === 0 ? 0.8 : -0.8), -1.5, 2.5),
        stunTimer: 0,
        duelCooldown: 0,
      };
    });

    caza = {
      phase: "hide",
      hideTimer: 12,
      currentRound: 1,
      totalRounds: TOTAL_ROUNDS,
      blueBase,
      redBase,
      playerFootRing,
      blueFlagPos: blueBase.clone(),
      blueFlagMesh,
      redFlagPos,
      redFlagMesh,
      redFlagFound: false,
      duelsWon: 0,
      duelsLost: 0,
      bots,
      activeDuelBot: null,
    };

    bannerEl.classList.remove("hidden", "is-argolla-hud");
    bannerEl.classList.add("is-caza-hud");
    bannerTitleEl.textContent = `🚩 Robando la Caza`;
    updateCazaHUD();
    showMapToast(`🚩 Ronda 1/${TOTAL_ROUNDS}: Esconde tu banderín y busca la bandera oculta en Parque El Bosque`, 3800);
  }

  function hideBlueFlagNow(playerPos) {
    if (!caza || caza.phase !== "hide") return;
    caza.blueFlagPos.copy(playerPos);
    caza.blueFlagMesh.position.copy(playerPos);
    caza.blueFlagMesh.visible = true;
    caza.phase = "hunt";
    updateCazaHUD();
    showMapToast("🔍 ¡Banderín escondido! Explora Parque El Bosque y roba el Banderín Rojo", 3500);
  }

  function updateCazaHUD() {
    if (!caza) return;
    bannerTitleEl.textContent = `🚩 Robando la Caza`;
    if (caza.phase === "hide") {
      bannerStatusEl.textContent = `Esconde tu Banderín Azul (${Math.ceil(caza.hideTimer)}s)`;
      bannerScoreEl.textContent = `Ronda ${caza.currentRound}/${caza.totalRounds}`;
      bannerActionsEl.innerHTML = `<button id="mg-hide-flag-btn" class="btn-primary" style="width:auto;padding:5px 11px;">🚩 Esconder Aquí</button>`;
      const btn = document.getElementById("mg-hide-flag-btn");
      if (btn) btn.addEventListener("click", () => hideBlueFlagNow(getPlayerPos()));
    } else if (caza.phase === "hunt") {
      const pPos = getPlayerPos();
      const distRed = Math.hypot(pPos.x - caza.redFlagPos.x, pPos.z - caza.redFlagPos.z);
      const radar = distRed < 1.3
        ? "🔥 ¡Muy caliente! Bandera muy cerca"
        : distRed < 2.8
          ? "🌤️ Tibio — te acercas a la bandera"
          : "❄️ Frío — explora bajo la niebla";
      bannerStatusEl.textContent = radar;
      bannerScoreEl.textContent = `Ronda ${caza.currentRound}/${caza.totalRounds}`;
      bannerActionsEl.innerHTML = "";
    }
  }

  function triggerRpsDuel(bot) {
    if (!caza || caza.phase !== "hunt") return;
    caza.phase = "duel";
    caza.activeDuelBot = bot;
    duelSubtitle.textContent = `Te cruzaste con 🤖 Bot Rojo ${bot.id + 1} — ¡Elige tu elemento!`;
    duelResultEl.classList.add("hidden");
    duelChoicesEl.classList.remove("hidden");
    duelModal.classList.remove("hidden");
  }

  function resolveRpsDuel(playerPick) {
    if (!caza || caza.phase !== "duel" || !caza.activeDuelBot) return;
    const picks = ["fuego", "madera", "agua"];
    const botPick = picks[Math.floor(Math.random() * picks.length)];
    const pRule = RPS_RULES[playerPick];
    const bRule = RPS_RULES[botPick];

    let msg = "";
    let outcome = "tie";
    if (playerPick === botPick) {
      msg = `🤝 ¡Empate! Ambos eligieron ${pRule.icon} ${pRule.label}. ¡Intenta de nuevo!`;
    } else if (pRule.beats === botPick) {
      outcome = "win";
      caza.duelsWon++;
      caza.activeDuelBot.stunTimer = 6.0;
      caza.activeDuelBot.duelCooldown = 8.0;
      caza.activeDuelBot.pos.copy(caza.redBase);
      caza.activeDuelBot.mesh.position.copy(caza.redBase);
      msg = `🏆 ¡Ganaste! ${pRule.icon} ${pRule.label} vence a ${bRule.icon} ${bRule.label}. El Bot vuelve a su base.`;
    } else {
      outcome = "lose";
      caza.duelsLost++;
      caza.activeDuelBot.duelCooldown = 5.0;
      onPlayerTeleport(caza.blueBase.x, caza.blueBase.z);
      msg = `💥 Perdiste el duelo: ${bRule.icon} ${bRule.label} vence a ${pRule.icon} ${pRule.label}. Vuelves a tu Base Azul.`;
    }

    duelResultEl.textContent = msg;
    duelResultEl.classList.remove("hidden");

    if (outcome !== "tie") {
      duelChoicesEl.classList.add("hidden");
      setTimeout(() => {
        duelModal.classList.add("hidden");
        if (caza && caza.phase === "duel") {
          caza.phase = "hunt";
          caza.activeDuelBot = null;
          updateCazaHUD();
        }
      }, 1500);
    }
  }

  document.querySelectorAll("[data-rps]").forEach((btn) => {
    btn.addEventListener("click", () => resolveRpsDuel(btn.dataset.rps));
  });

  function handleFlagCaptured(playerPos) {
    if (!caza || caza.phase !== "hunt") return;

    if (caza.currentRound < caza.totalRounds) {
      const completedRound = caza.currentRound;
      const prevFlagPos = caza.redFlagPos.clone();
      caza.currentRound += 1;
      battleFog.reset();
      battleFog.revealAt(playerPos.x, playerPos.z, DEFAULT_REVEAL_RADIUS);

      const nextFlagPos = pickNextFlagPos([prevFlagPos, playerPos], MIN_FLAG_RELOCATE_DIST);
      caza.redFlagPos = nextFlagPos;
      caza.redFlagFound = false;
      caza.redFlagMesh.position.copy(nextFlagPos);
      caza.redFlagMesh.visible = false;

      showMapToast(
        `✅ ¡Ronda ${completedRound}/${caza.totalRounds} superada! La niebla vuelve — busca la bandera (Ronda ${caza.currentRound}/${caza.totalRounds})`,
        3000
      );
      updateCazaHUD();
      return;
    }

    caza.phase = "ended";
    battleFog.dispose();
    disposeMedievalArena();
    onAwardReward(
      200,
      50,
      "🚩",
      `Victoria en Robando la Caza (${caza.totalRounds}/${caza.totalRounds})`,
      `Completaste las ${caza.totalRounds} rondas en Parque El Bosque (Duelos ganados: ${caza.duelsWon}).`
    );
    scheduleStopMinigame(1800);
  }

  function update(dt, elapsed, playerPos) {
    if (!caza) return;
    if (caza.phase !== "ended") {
      battleFog.update(dt);
      battleFog.revealAt(playerPos.x, playerPos.z, DEFAULT_REVEAL_RADIUS);
      updateMedievalBanners(elapsed);
    }
    caza.playerFootRing.position.set(playerPos.x, playerPos.y + 0.015, playerPos.z);

    if (caza.phase === "hide") {
      caza.hideTimer -= dt;
      if (caza.hideTimer <= 0) {
        hideBlueFlagNow(playerPos);
      } else {
        bannerStatusEl.textContent = `Esconde tu Banderín Azul (${Math.ceil(caza.hideTimer)}s)`;
      }
    } else if (caza.phase === "hunt") {
      const dRed = Math.hypot(playerPos.x - caza.redFlagPos.x, playerPos.z - caza.redFlagPos.z);
      if (!caza.redFlagFound && dRed < DEFAULT_REVEAL_RADIUS) {
        caza.redFlagFound = true;
        caza.redFlagMesh.visible = true;
        showMapToast("🚩 ¡Encontraste el Banderín Rojo! Acércate para capturarlo", 2200);
      }

      if (dRed < FLAG_CAPTURE_RADIUS) {
        handleFlagCaptured(playerPos);
        return;
      }

      caza.bots.forEach((bot) => {
        if (bot.duelCooldown > 0) bot.duelCooldown -= dt;
        if (bot.stunTimer > 0) {
          bot.stunTimer -= dt;
          animateScoutAvatar(bot.mesh, false, false, dt, elapsed);
          return;
        }

        const dToPlayer = Math.hypot(playerPos.x - bot.pos.x, playerPos.z - bot.pos.z);
        if (dToPlayer < 2.2 && bot.duelCooldown <= 0) {
          bot.target.set(playerPos.x, playerPos.y, playerPos.z);
        } else if (Math.hypot(bot.target.x - bot.pos.x, bot.target.z - bot.pos.z) < 0.35) {
          const rx = -4.6 + Math.random() * 4.2;
          const rz = -4.2 + Math.random() * 5.0;
          bot.target.copy(findNearestWalkable(rx, rz, 2.0));
        }

        const dx = bot.target.x - bot.pos.x;
        const dz = bot.target.z - bot.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.05) {
          const spd = 0.42 * dt;
          const nx = bot.pos.x + (dx / dist) * spd;
          const nz = bot.pos.z + (dz / dist) * spd;
          if (isWalkable(nx, nz, 0.06)) {
            bot.pos.set(nx, getWalkableGroundY(nx, nz), nz);
            bot.mesh.position.copy(bot.pos);
            bot.mesh.rotation.y = Math.atan2(dx, dz);
          }
        }
        animateScoutAvatar(bot.mesh, true, false, dt, elapsed + bot.id);
        bot.mesh.visible = dToPlayer < 2.5;

        if (dToPlayer < 0.35 && bot.duelCooldown <= 0) {
          triggerRpsDuel(bot);
        }
      });

      if (Math.floor(elapsed * 3) !== Math.floor((elapsed - dt) * 3)) {
        updateCazaHUD();
      }
    }
  }

  function stop() {
    const wasActive = caza !== null || medievalArenaGroup !== null;
    battleFog.dispose();
    disposeMedievalArena();
    if (typeof document !== "undefined" && document.body) {
      document.body.classList.remove("in-caza-hud");
    }
    if (bannerEl) {
      bannerEl.classList.remove("is-caza-hud");
    }
    if (wasActive && typeof setCameraMode === "function") {
      setCameraMode("exploration");
    }
    caza = null;
  }

  return { start: startRobandoLaCaza, update, stop };
}
