import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createBattleFog, DEFAULT_REVEAL_RADIUS } from "./battleFog.js";

const TOTAL_ROUNDS = 3;
const WINS_NEEDED = 2;
const HIDE_DURATION_SEC = 12;
const DUEL_DURATION_SEC = 3.0;
const RESPAWN_LOCK_SEC = 4.0;
const BOT_STUN_SEC = 4.0;
const COMPASS_PULSE_INTERVAL_SEC = 25;
const FLAG_CAPTURE_RADIUS = 0.48;
const DUEL_TRIGGER_RADIUS = 0.42;
const MIN_FLAG_RELOCATE_DIST = 2.0;

// Temporary cool dense atmospheric mist applied only while Robando la Caza is active
const TACTICAL_SCENE_FOG_COLOR = 0xc4d4e0;
const TACTICAL_SCENE_FOG_DENSITY = 0.25;

// Proportions calibrated directly against live Scout avatar height (AVATAR_SCALE)
const MEDIEVAL_MODEL_SPECS = {
  arco: { file: "med_arco.glb", heightRatio: 2.15 },
  enredadera: { file: "med_enredadera.glb", heightRatio: 1.45 },
  carreta: { file: "med_carreta.glb", heightRatio: 0.80 },
  caja: { file: "med_caja.glb", heightRatio: 0.52 },
  cerca1: { file: "med_cerca_1.glb", heightRatio: 0.48 },
  cerca2: { file: "med_cerca_2.glb", heightRatio: 0.48 },
};

const FORMAT_TEAM_SIZES = {
  "1v1": 1,
  "2v2": 2,
  "4v4": 4,
};

const PARK_CONFIG = {
  scope: "park",
  fogBounds: { minX: -6.0, maxX: 1.1, minZ: -5.3, maxZ: 2.4 },
  flagBounds: { minX: -5.3, maxX: 0.3, minZ: -4.5, maxZ: 1.35 },
  cameraBounds: { minX: -5.5, maxX: 0.6, minZ: -4.8, maxZ: 1.9 },
  blueBaseHint: { x: -4.4, z: 0.85 },
  redBaseHint: { x: -0.75, z: -3.75 },
  blueSpots: [
    { x: -4.2, z: 0.6 },
    { x: -3.1, z: 0.7 },
    { x: -2.2, z: 0.55 },
    { x: -4.6, z: -0.5 },
    { x: -3.5, z: -0.35 },
    { x: -1.6, z: -0.25 },
  ],
  redSpots: [
    { x: -1.1, z: -3.2 },
    { x: -2.4, z: -3.8 },
    { x: -0.9, z: -2.0 },
    { x: -3.4, z: -3.4 },
    { x: -4.2, z: -2.4 },
    { x: -0.45, z: -3.4 },
    { x: -3.1, z: -2.1 },
  ],
  zoom: 0.27,
  minZoom: 0.18,
  maxZoom: 0.36,
};

const NEIGHBORHOOD_CONFIG = {
  scope: "neighborhood",
  fogBounds: { minX: -14.0, maxX: 9.0, minZ: -12.0, maxZ: 10.0 },
  flagBounds: { minX: -12.5, maxX: 7.5, minZ: -10.5, maxZ: 8.5 },
  cameraBounds: { minX: -13.5, maxX: 8.5, minZ: -11.5, maxZ: 9.5 },
  blueBaseHint: { x: -8.5, z: 6.2 },
  redBaseHint: { x: 4.5, z: -8.0 },
  blueSpots: [
    { x: -9.5, z: 5.5 },
    { x: -6.5, z: 4.8 },
    { x: -4.4, z: 0.85 },
    { x: -10.2, z: 2.2 },
    { x: -2.0, z: 5.8 },
    { x: 1.5, z: 3.4 },
  ],
  redSpots: [
    { x: 4.2, z: -7.2 },
    { x: 1.8, z: -6.4 },
    { x: -0.9, z: -3.6 },
    { x: 5.2, z: -3.2 },
    { x: -5.4, z: -7.6 },
    { x: -8.2, z: -5.2 },
  ],
  zoom: 0.25,
  minZoom: 0.16,
  maxZoom: 0.38,
};

export const ELEMENTAL_DUEL_RULES = {
  fuego: { beats: "madera", icon: "🔥", label: "Fuego", verb: "quema" },
  madera: { beats: "agua", icon: "🪵", label: "Madera", verb: "absorbe" },
  agua: { beats: "fuego", icon: "💧", label: "Agua", verb: "apaga" },
};

const RPS_RULES = ELEMENTAL_DUEL_RULES;
const ELEMENT_PICKS = ["fuego", "madera", "agua"];

export function resolveElementalDuel(playerPick, opponentPick) {
  const playerRule = ELEMENTAL_DUEL_RULES[playerPick];
  const opponentRule = ELEMENTAL_DUEL_RULES[opponentPick];
  if (!playerRule || !opponentRule) {
    throw new Error(`Invalid elemental duel pick: ${String(playerPick)} vs ${String(opponentPick)}`);
  }

  let outcome = "tie";
  if (playerPick === opponentPick) {
    outcome = "tie";
  } else if (playerRule.beats === opponentPick) {
    outcome = "win";
  } else {
    outcome = "lose";
  }

  return {
    outcome,
    playerPick,
    opponentPick,
    playerRule,
    opponentRule,
  };
}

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

// Normalize every prop to unit height (1.0), centered in X/Z and resting on y = 0
function normalizeMedievalTemplate(root) {
  const wrapper = new THREE.Group();
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const refDim = Math.max(size.y, 0.001);
  const scale = 1.0 / refDim;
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
          resolve(normalizeMedievalTemplate(gltf.scene));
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
  { x: -2.10, z: -2.45, rotY: 1.1, scale: 0.88 },
  { x: -0.95, z: -0.75, rotY: -0.5, scale: 1.0 },
  { x: -0.80, z: -0.64, rotY: 0.8, scale: 0.84 },
  { x: -4.05, z: -1.42, rotY: 0.2, scale: 0.96 },
  { x: -3.90, z: -1.54, rotY: -0.9, scale: 0.85 },
  { x: -1.22, z: 0.25, rotY: 0.65, scale: 0.96 },
  { x: -1.10, z: 0.14, rotY: -0.35, scale: 0.84 },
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

function createTrianglePennantGeometry(length, halfHeight, zOffset = 0) {
  const geo = new THREE.BufferGeometry();
  const vertices = new Float32Array([
    0, halfHeight, zOffset,
    0, -halfHeight, zOffset,
    length, 0, zOffset,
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

function createHeroicFlagMesh(team = "rival") {
  const isRival = team === "rival";
  const primaryColor = isRival ? 0xdc2626 : 0x16a34a;
  const secondaryColor = isRival ? 0xb91c1c : 0x0284c7;
  const goldColor = 0xfbbf24;
  const haloColor = isRival ? 0xf59e0b : 0x38bdf8;

  const group = new THREE.Group();
  group.name = isRival ? "caza-hero-flag-rival" : "caza-hero-flag-ally";

  // Wooden pioneer pole
  const poleHeight = 0.78;
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x7c4a21, roughness: 0.82 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, poleHeight, 8), poleMat);
  pole.position.y = poleHeight * 0.5;
  pole.castShadow = true;

  // Golden collar + spear finial
  const goldMat = new THREE.MeshStandardMaterial({
    color: goldColor,
    emissive: 0x92400e,
    emissiveIntensity: 0.35,
    metalness: 0.78,
    roughness: 0.25,
  });
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.023, 0.007, 6, 12), goldMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = poleHeight - 0.01;

  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.095, 6), goldMat);
  tip.position.y = poleHeight + 0.045;
  tip.castShadow = true;

  // Double triangular pennant with golden trim border
  const clothPivot = new THREE.Group();
  clothPivot.position.set(0.012, poleHeight - 0.14, 0);

  const trimGeo = createTrianglePennantGeometry(0.39, 0.125, 0);
  const trimMat = new THREE.MeshStandardMaterial({
    color: goldColor,
    emissive: 0xb45309,
    emissiveIntensity: 0.35,
    metalness: 0.55,
    roughness: 0.35,
    side: THREE.DoubleSide,
  });
  const trimBack = new THREE.Mesh(trimGeo, trimMat);
  trimBack.position.set(-0.005, 0, -0.004);

  const mainMat = new THREE.MeshStandardMaterial({
    color: primaryColor,
    emissive: primaryColor,
    emissiveIntensity: 0.32,
    roughness: 0.55,
    side: THREE.DoubleSide,
  });
  const mainGeo = createTrianglePennantGeometry(0.34, 0.1, 0.003);
  const mainCloth = new THREE.Mesh(mainGeo, mainMat);

  // Second lower accent pennant for heroic silhouette
  const subMat = new THREE.MeshStandardMaterial({
    color: secondaryColor,
    emissive: secondaryColor,
    emissiveIntensity: 0.28,
    roughness: 0.58,
    side: THREE.DoubleSide,
  });
  const subGeo = createTrianglePennantGeometry(0.24, 0.068, 0.004);
  const subCloth = new THREE.Mesh(subGeo, subMat);
  subCloth.position.set(0, -0.085, 0.004);
  subCloth.rotation.z = -0.14;

  const subTrim = new THREE.Mesh(createTrianglePennantGeometry(0.275, 0.086, 0), trimMat);
  subTrim.position.set(-0.004, -0.085, -0.002);
  subTrim.rotation.z = -0.14;

  clothPivot.add(trimBack, mainCloth, subTrim, subCloth);

  // Subtle warm ground halo (revealed smoothly when player clears nearby fog)
  const halo = new THREE.Group();
  halo.position.y = 0.028;

  const haloRingMat = new THREE.MeshBasicMaterial({
    color: isRival ? 0xfde68a : 0xbae6fd,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const haloRing = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.27, 28), haloRingMat);
  haloRing.rotation.x = -Math.PI / 2;

  const haloCoreMat = new THREE.MeshBasicMaterial({
    color: haloColor,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const haloCore = new THREE.Mesh(new THREE.CircleGeometry(0.24, 24), haloCoreMat);
  haloCore.rotation.x = -Math.PI / 2;
  haloCore.position.y = -0.004;

  halo.add(haloCore, haloRing);
  group.add(pole, collar, tip, clothPivot, halo);

  group.userData.clothPivot = clothPivot;
  group.userData.halo = halo;
  group.userData.haloRingMat = haloRingMat;
  group.userData.haloCoreMat = haloCoreMat;
  group.userData.team = team;
  return group;
}

function createBotTagSprite(label, colorHex) {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 48;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
  ctx.strokeStyle = `#${colorHex.toString(16).padStart(6, "0")}`;
  ctx.lineWidth = 4;

  const x = 14;
  const y = 8;
  const w = 100;
  const h = 32;
  const r = 12;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 20px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 64, 24);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.36, 0.14, 1);
  sprite.position.set(0, 0.66, 0);
  sprite.renderOrder = 10;
  return sprite;
}

function getCardinalDirection(dx, dz) {
  // In Three.js world space: -Z is North, +Z is South, +X is East, -X is West
  const deg = (Math.atan2(dx, -dz) * 180) / Math.PI;
  const dirs = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return dirs[idx];
}

export function createRobandoLaCaza(shared) {
  const {
    scene,
    createScoutAvatar,
    getWalkableGroundY,
    isWalkable,
    findNearestWalkable,
    animateScoutAvatar,
    showMapToast,
    onPlayerTeleport,
    onAwardReward,
    setCameraMode,
    getPlayerAvatarMesh,
    getPlayerGroup,
    gameGroup,
    touchControlsEl,
    bannerEl,
    bannerTitleEl,
    bannerStatusEl,
    bannerScoreEl,
    bannerActionsEl,
    duelModal,
    duelSubtitle,
    duelResultEl,
    duelChoicesEl,
    setActiveMode,
    scheduleStopMinigame,
    clearGameObjects,
    lockOpenMapMinigameCamera,
    createTeamFootRing,
    stopMinigame,
    getPlayerPos,
  } = shared;

  const battleFog = createBattleFog();
  let caza = null;
  let medievalArenaGroup = null;
  let medievalMountToken = 0;
  let hasSavedSceneFog = false;
  let savedSceneFog = null;
  let duelCloseTimer = null;
  let keydownHandler = null;
  let rpsClickBindings = [];

  function applyTacticalSceneFog() {
    if (!scene) return;
    if (!hasSavedSceneFog) {
      savedSceneFog = scene.fog ?? null;
      hasSavedSceneFog = true;
    }
    scene.fog = new THREE.FogExp2(TACTICAL_SCENE_FOG_COLOR, TACTICAL_SCENE_FOG_DENSITY);
  }

  function restoreSceneFog() {
    if (!scene || !hasSavedSceneFog) return;
    scene.fog = savedSceneFog;
    savedSceneFog = null;
    hasSavedSceneFog = false;
  }

  function measureAvatarHeight() {
    const candidates = [
      typeof getPlayerAvatarMesh === "function" ? getPlayerAvatarMesh() : null,
      typeof getPlayerGroup === "function" ? getPlayerGroup() : null,
    ];
    for (const candidate of candidates) {
      if (!candidate || typeof candidate.updateMatrixWorld !== "function") continue;
      candidate.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(candidate);
      const h = box.max.y - box.min.y;
      if (Number.isFinite(h) && h > 0.15 && h < 3.0) {
        return h;
      }
    }
    if (typeof createScoutAvatar === "function") {
      try {
        const temp = createScoutAvatar(0x3b82f6, false);
        if (temp && typeof temp.updateMatrixWorld === "function") {
          temp.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(temp);
          const h = box.max.y - box.min.y;
          if (Number.isFinite(h) && h > 0.15 && h < 3.0) {
            return h;
          }
        }
      } catch {
        // Fallback below
      }
    }
    return 0.55;
  }

  function disposeMedievalArena() {
    medievalMountToken += 1;
    if (medievalArenaGroup) {
      if (medievalArenaGroup.parent) {
        medievalArenaGroup.parent.remove(medievalArenaGroup);
      }
      medievalArenaGroup.clear();
      medievalArenaGroup = null;
    }
  }

  function mountMedievalArena() {
    disposeMedievalArena();
    if (!scene) return;
    const token = ++medievalMountToken;
    const group = new THREE.Group();
    group.name = "medievalArenaGroup";
    group.userData.isMinigameGroup = true;
    group.userData.isMedievalArena = true;
    medievalArenaGroup = group;
    scene.add(group);

    const avatarHeight = measureAvatarHeight();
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

        const placeClone = (key, x, z, rotY = 0, instanceScale = 1, yOffset = 0) => {
          const tpl = templates[key];
          const spec = MEDIEVAL_MODEL_SPECS[key];
          if (!tpl || !spec) return;
          const inst = tpl.clone(true);
          const finalHeight = avatarHeight * spec.heightRatio * instanceScale;
          inst.scale.setScalar(finalHeight);
          inst.position.set(x, getWalkableGroundY(x, z) + yOffset, z);
          inst.rotation.y = rotY;
          group.add(inst);
        };

        const archHeight = avatarHeight * MEDIEVAL_MODEL_SPECS.arco.heightRatio;
        const archHalfSpan = archHeight * 0.34;

        // 3 stone arches framing central clearing entrances + draped vines
        for (const arch of MEDIEVAL_ARCH_PLACEMENTS) {
          placeClone("arco", arch.x, arch.z, arch.rotY, 1.0);
          const cosR = Math.cos(arch.rotY);
          const sinR = Math.sin(arch.rotY);
          placeClone(
            "enredadera",
            arch.x + cosR * archHalfSpan,
            arch.z - sinR * archHalfSpan,
            arch.rotY,
            0.94,
            archHeight * 0.14
          );
          placeClone(
            "enredadera",
            arch.x - cosR * archHalfSpan,
            arch.z + sinR * archHalfSpan,
            arch.rotY + Math.PI,
            0.88,
            archHeight * 0.22
          );
        }

        // 4 medieval carts (shoulder height = ideal tactical cover)
        for (const cart of MEDIEVAL_CART_PLACEMENTS) {
          placeClone("carreta", cart.x, cart.z, cart.rotY, 1.0);
        }

        // Crate clusters near carts (waist height)
        for (const crate of MEDIEVAL_CRATE_PLACEMENTS) {
          placeClone("caja", crate.x, crate.z, crate.rotY, crate.scale);
        }

        // Short wooden fence segments along clearing borders (hip height)
        for (const fence of MEDIEVAL_FENCE_PLACEMENTS) {
          placeClone(fence.key, fence.x, fence.z, fence.rotY, 1.0);
        }
      })
      .catch(() => {
        // Silent fallback in offline/headless environments
      });
  }

  function isInsideBounds(pos, bounds) {
    return (
      pos.x >= bounds.minX &&
      pos.x <= bounds.maxX &&
      pos.z >= bounds.minZ &&
      pos.z <= bounds.maxZ
    );
  }

  function isInBlueHalf(pos, midZ) {
    return pos.z >= midZ;
  }

  function pickSpotFromList(spots, bounds, avoidPositions = [], minDist = MIN_FLAG_RELOCATE_DIST) {
    const validCandidates = [];
    for (const spot of spots) {
      const resolved = findNearestWalkable(spot.x, spot.z, 2.0);
      if (isInsideBounds(resolved, bounds) && isWalkable(resolved.x, resolved.z, 0.08)) {
        validCandidates.push(resolved);
      }
    }

    if (validCandidates.length === 0) {
      return findNearestWalkable(spots[0].x, spots[0].z, 3.0).clone();
    }

    const farCandidates = validCandidates.filter((cand) =>
      avoidPositions.every((ref) => Math.hypot(cand.x - ref.x, cand.z - ref.z) >= minDist)
    );

    if (farCandidates.length > 0) {
      return farCandidates[Math.floor(Math.random() * farCandidates.length)].clone();
    }

    let best = validCandidates[0];
    let bestMinDist = -1;
    for (const cand of validCandidates) {
      const d =
        avoidPositions.length > 0
          ? Math.min(...avoidPositions.map((ref) => Math.hypot(cand.x - ref.x, cand.z - ref.z)))
          : Infinity;
      if (d > bestMinDist) {
        bestMinDist = d;
        best = cand;
      }
    }
    return best.clone();
  }

  function createBotEntity(id, team, startPos, targetPos) {
    const isRival = team === "rival";
    const color = isRival ? 0xef4444 : 0x2563eb;
    const ringColor = isRival ? 0xef4444 : 0x38bdf8;
    const mesh = createScoutAvatar(color, false);
    if (typeof createTeamFootRing === "function") {
      const footRing = createTeamFootRing(ringColor, { radius: 0.2 });
      mesh.add(footRing);
    }
    const tagSprite = createBotTagSprite("BOT", color);
    if (tagSprite) {
      mesh.add(tagSprite);
    }
    mesh.position.copy(startPos);
    gameGroup.add(mesh);

    return {
      id,
      team,
      mesh,
      pos: startPos.clone(),
      target: targetPos.clone(),
      stunTimer: 0,
      duelCooldown: 0,
    };
  }

  function clearDuelCloseTimer() {
    if (duelCloseTimer) {
      clearTimeout(duelCloseTimer);
      duelCloseTimer = null;
    }
  }

  function clearTouchHideButton() {
    if (touchControlsEl) {
      touchControlsEl.innerHTML = "";
      touchControlsEl.classList.add("hidden");
    }
  }

  function renderTouchHideButton() {
    if (!touchControlsEl || !caza || caza.phase !== "hide") {
      clearTouchHideButton();
      return;
    }
    touchControlsEl.classList.remove("hidden");
    touchControlsEl.innerHTML = `<button id="caza-touch-hide-btn" class="caza-touch-hide-btn" type="button">🚩 Esconder [E]</button>`;
    const touchBtn =
      typeof document !== "undefined" ? document.getElementById("caza-touch-hide-btn") : null;
    if (touchBtn) {
      touchBtn.addEventListener("click", () => hideBlueFlagNow(getPlayerPos()));
    }
  }

  function attachRpsBindings() {
    if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
    detachRpsBindings();
    document.querySelectorAll("[data-rps]").forEach((btn) => {
      const handler = () => resolveActiveDuel(btn.dataset.rps);
      btn.addEventListener("click", handler);
      rpsClickBindings.push({ btn, handler });
    });
  }

  function detachRpsBindings() {
    for (const { btn, handler } of rpsClickBindings) {
      btn.removeEventListener("click", handler);
    }
    rpsClickBindings = [];
  }

  function attachKeydownHandler() {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
    detachKeydownHandler();
    keydownHandler = (e) => {
      if (!caza) return;
      const key = (e.key || "").toLowerCase();
      if (caza.phase === "hide" && key === "e") {
        hideBlueFlagNow(getPlayerPos());
      } else if (caza.phase === "duel") {
        if (key === "1") resolveActiveDuel("fuego");
        else if (key === "2") resolveActiveDuel("madera");
        else if (key === "3") resolveActiveDuel("agua");
      }
    };
    window.addEventListener("keydown", keydownHandler);
  }

  function detachKeydownHandler() {
    if (keydownHandler && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("keydown", keydownHandler);
    }
    keydownHandler = null;
  }

  function resetUnitsToBases() {
    if (!caza) return;
    onPlayerTeleport(caza.blueBase.x, caza.blueBase.z);
    caza.playerRespawnTimer = 0;

    caza.allyBots.forEach((bot, idx) => {
      const p = findNearestWalkable(caza.blueBase.x + (idx + 1) * 0.45, caza.blueBase.z - 0.35, 2.5);
      bot.pos.copy(p);
      bot.mesh.position.copy(p);
      bot.stunTimer = 0;
      bot.duelCooldown = 0;
      bot.target.copy(
        pickSpotFromList(caza.config.redSpots, caza.config.flagBounds, [], 0)
      );
    });

    caza.rivalBots.forEach((bot, idx) => {
      const p = findNearestWalkable(caza.redBase.x - idx * 0.45, caza.redBase.z + 0.4, 2.5);
      bot.pos.copy(p);
      bot.mesh.position.copy(p);
      bot.stunTimer = 0;
      bot.duelCooldown = 0;
      bot.target.copy(
        pickSpotFromList(caza.config.blueSpots, caza.config.flagBounds, [], 0)
      );
    });
  }

  function setupRoundFlags(prevRivalPos = null) {
    if (!caza) return;
    const avoid = prevRivalPos ? [prevRivalPos, caza.blueBase] : [caza.blueBase];
    const redFlagPos = pickSpotFromList(caza.config.redSpots, caza.config.flagBounds, avoid, MIN_FLAG_RELOCATE_DIST);
    caza.redFlagPos.copy(redFlagPos);
    caza.redFlagMesh.position.copy(redFlagPos);
    caza.redFlagMesh.visible = false;
    caza.redFlagFound = false;
    caza.blueFlagMesh.visible = false;
    caza.blueFlagPlaced = false;
    setFlagHaloIntensity(caza.redFlagMesh, 0);
    setFlagHaloIntensity(caza.blueFlagMesh, 0.35);
  }

  function setFlagHaloIntensity(flagMesh, intensity) {
    if (!flagMesh || !flagMesh.userData) return;
    const clamped = Math.max(0, Math.min(1, intensity));
    if (flagMesh.userData.haloRingMat) {
      flagMesh.userData.haloRingMat.opacity = clamped * 0.68;
    }
    if (flagMesh.userData.haloCoreMat) {
      flagMesh.userData.haloCoreMat.opacity = clamped * 0.24;
    }
  }

  function updateFlagAnimation(flagMesh, elapsed, speedOffset = 0, haloIntensity = 0) {
    if (!flagMesh || !flagMesh.visible) return;
    const pivot = flagMesh.userData?.clothPivot;
    if (pivot) {
      const wave = Math.sin(elapsed * 4.2 + speedOffset);
      const flutter = Math.sin(elapsed * 8.1 + speedOffset * 1.4);
      pivot.rotation.y = wave * 0.28;
      pivot.rotation.z = flutter * 0.06;
    }
    const pulse = 0.86 + 0.14 * Math.sin(elapsed * 3.1 + speedOffset);
    setFlagHaloIntensity(flagMesh, haloIntensity * pulse);
  }

  function updateDuelTimerText() {
    if (!caza || !duelSubtitle || caza.phase !== "duel" || !caza.activeDuelBot) return;
    const secs = Math.max(0, Math.ceil(caza.duelTimer));
    duelSubtitle.textContent = `🤖 Bot Rojo ${caza.activeDuelBot.id + 1} frente a frente — ¡Elige rápido! (${secs}s) [1/2/3]`;
  }

  function updateCazaHUD() {
    if (!caza) return;
    const formatLabel = `${caza.format.toUpperCase()}${caza.scope === "neighborhood" ? " · Barrio" : ""}`;
    if (bannerTitleEl) {
      bannerTitleEl.textContent = `🚩 Robando la Caza · ${formatLabel}`;
    }
    if (bannerScoreEl) {
      bannerScoreEl.textContent = `R${caza.currentRound}/${caza.totalRounds} · ${caza.blueScore}–${caza.redScore}`;
    }

    if (caza.phase === "hide") {
      if (bannerStatusEl) {
        bannerStatusEl.textContent = `Esconde tu banderín en tu mitad (${Math.ceil(caza.hideTimer)}s) [E]`;
      }
      if (bannerActionsEl) {
        bannerActionsEl.innerHTML = `<button id="mg-hide-flag-btn" class="btn-primary" style="width:auto;padding:5px 11px;">🚩 Esconder [E]</button>`;
        const btn = typeof document !== "undefined" ? document.getElementById("mg-hide-flag-btn") : null;
        if (btn) btn.addEventListener("click", () => hideBlueFlagNow(getPlayerPos()));
      }
      renderTouchHideButton();
    } else if (caza.phase === "hunt") {
      clearTouchHideButton();
      const pPos = getPlayerPos();
      const distRed = Math.hypot(pPos.x - caza.redFlagPos.x, pPos.z - caza.redFlagPos.z);
      let statusText =
        distRed < 1.35
          ? "🔥 ¡Muy cerca! La Caza está aquí"
          : distRed < 3.0
            ? "🌤️ Tibio — te acercas a la bandera"
            : "❄️ Explora bajo la niebla";
      if (caza.playerRespawnTimer > 0) {
        statusText = `⏳ En base (${Math.ceil(caza.playerRespawnTimer)}s)`;
      } else if (caza.scope === "neighborhood" && caza.lastPulseDir) {
        statusText += ` · 🧭 ${caza.lastPulseDir}`;
      }
      if (bannerStatusEl) {
        bannerStatusEl.textContent = statusText;
      }
      if (bannerActionsEl) {
        bannerActionsEl.innerHTML = "";
      }
    }
  }

  // =========================================================================
  // MINIJUEGO 1: ROBANDO LA CAZA (BOTS + NIEBLA REAL + DUELO ELEMENTAL)
  // =========================================================================
  function startRobandoLaCaza(options = {}) {
    stopMinigame(true);
    setActiveMode("caza");
    clearGameObjects();

    const format = FORMAT_TEAM_SIZES[options?.format] ? options.format : "2v2";
    const teamSize = FORMAT_TEAM_SIZES[format];
    const scope =
      options?.scope === "neighborhood" || options?.scope === "park"
        ? options.scope
        : format === "4v4"
          ? "neighborhood"
          : "park";
    const config = scope === "neighborhood" ? NEIGHBORHOOD_CONFIG : PARK_CONFIG;

    const blueBase = findNearestWalkable(config.blueBaseHint.x, config.blueBaseHint.z, 2.5);
    const redBase = findNearestWalkable(config.redBaseHint.x, config.redBaseHint.z, 2.5);
    const midZ = (blueBase.z + redBase.z) * 0.5;

    onPlayerTeleport(blueBase.x, blueBase.z);

    // Save existing scene.fog and apply dense cool atmospheric mist for Scout Cam
    applyTacticalSceneFog();

    battleFog.mount(scene, {
      ...config.fogBounds,
      baseY: Math.min(blueBase.y, redBase.y) + 0.05,
    });
    battleFog.revealAt(blueBase.x, blueBase.z, DEFAULT_REVEAL_RADIUS);

    lockOpenMapMinigameCamera({
      ...config.cameraBounds,
      lockViewMode: "scout_cam",
      lockPan: true,
      allowRotation: true,
      zoom: config.zoom,
      minZoom: config.minZoom,
      maxZoom: config.maxZoom,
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

    const playerFootRing =
      typeof createTeamFootRing === "function"
        ? createTeamFootRing(0x38bdf8, { isSelf: true, radius: 0.22 })
        : null;
    if (playerFootRing) {
      gameGroup.add(playerFootRing);
    }

    const redFlagMesh = createHeroicFlagMesh("rival");
    redFlagMesh.visible = false;
    gameGroup.add(redFlagMesh);

    const blueFlagMesh = createHeroicFlagMesh("ally");
    blueFlagMesh.visible = false;
    gameGroup.add(blueFlagMesh);

    const allyBots = [];
    for (let idx = 0; idx < teamSize - 1; idx++) {
      const start = findNearestWalkable(blueBase.x + (idx + 1) * 0.45, blueBase.z - 0.35, 2.5);
      const target = pickSpotFromList(config.redSpots, config.flagBounds, [], 0);
      allyBots.push(createBotEntity(idx, "ally", start, target));
    }

    const rivalBots = [];
    for (let idx = 0; idx < teamSize; idx++) {
      const start = findNearestWalkable(redBase.x - idx * 0.45, redBase.z + 0.4, 2.5);
      const target = pickSpotFromList(config.blueSpots, config.flagBounds, [], 0);
      rivalBots.push(createBotEntity(idx, "rival", start, target));
    }

    caza = {
      format,
      scope,
      teamSize,
      config,
      midZ,
      phase: "hide",
      hideTimer: HIDE_DURATION_SEC,
      duelTimer: 0,
      playerRespawnTimer: 0,
      compassPulseTimer: COMPASS_PULSE_INTERVAL_SEC,
      lastPulseDir: "",
      currentRound: 1,
      totalRounds: TOTAL_ROUNDS,
      winsNeeded: WINS_NEEDED,
      blueScore: 0,
      redScore: 0,
      blueBase,
      redBase,
      playerFootRing,
      blueFlagPos: blueBase.clone(),
      blueFlagMesh,
      blueFlagPlaced: false,
      redFlagPos: redBase.clone(),
      redFlagMesh,
      redFlagFound: false,
      duelsWon: 0,
      duelsLost: 0,
      allyBots,
      rivalBots,
      activeDuelBot: null,
    };

    setupRoundFlags(null);
    attachRpsBindings();
    attachKeydownHandler();

    if (bannerEl) {
      bannerEl.classList.remove("hidden", "is-argolla-hud");
      bannerEl.classList.add("is-caza-hud");
    }
    updateCazaHUD();
    showMapToast(
      `🚩 Ronda 1/${TOTAL_ROUNDS} (${format}): Esconde tu banderín en tu mitad (${HIDE_DURATION_SEC}s)`,
      3800
    );
  }

  function hideBlueFlagNow(playerPos, { forceAuto = false } = {}) {
    if (!caza || caza.phase !== "hide") return;

    let plantPos = playerPos;
    if (!isInBlueHalf(playerPos, caza.midZ)) {
      if (!forceAuto) {
        showMapToast("⚠️ Debes esconder tu banderín en tu mitad azul", 1800);
        return;
      }
      plantPos = pickSpotFromList(caza.config.blueSpots, caza.config.flagBounds, [], 0);
    }

    caza.blueFlagPos.copy(plantPos);
    caza.blueFlagMesh.position.copy(plantPos);
    caza.blueFlagMesh.visible = true;
    caza.blueFlagPlaced = true;
    caza.phase = "hunt";
    caza.compassPulseTimer = COMPASS_PULSE_INTERVAL_SEC;
    updateCazaHUD();
    showMapToast("🔍 ¡Caza iniciada! Busca el banderín rival en la niebla", 3200);
  }

  function triggerRpsDuel(bot) {
    if (!caza || caza.phase !== "hunt" || !bot) return;
    clearDuelCloseTimer();
    caza.phase = "duel";
    caza.activeDuelBot = bot;
    caza.duelTimer = DUEL_DURATION_SEC;

    updateDuelTimerText();
    duelResultEl?.classList.add("hidden");
    duelChoicesEl?.classList.remove("hidden");
    duelModal?.classList.remove("hidden");
  }

  function finishDuelModalSoon(delayMs) {
    clearDuelCloseTimer();
    duelCloseTimer = setTimeout(() => {
      duelCloseTimer = null;
      duelModal?.classList.add("hidden");
      if (caza && caza.phase === "duel") {
        caza.phase = "hunt";
        caza.activeDuelBot = null;
        caza.duelTimer = 0;
        updateCazaHUD();
      }
    }, delayMs);
  }

  function applyDuelLose(bot, msg) {
    caza.duelsLost += 1;
    caza.playerRespawnTimer = RESPAWN_LOCK_SEC;
    if (bot) bot.duelCooldown = 5.0;
    onPlayerTeleport(caza.blueBase.x, caza.blueBase.z);
    if (duelResultEl) {
      duelResultEl.textContent = msg;
      duelResultEl.classList.remove("hidden");
    }
    duelChoicesEl?.classList.add("hidden");
    finishDuelModalSoon(1200);
  }

  function resolveActiveDuel(playerPick) {
    if (!caza || caza.phase !== "duel" || !caza.activeDuelBot) return;
    const bot = caza.activeDuelBot;
    const botPick = ELEMENT_PICKS[Math.floor(Math.random() * ELEMENT_PICKS.length)];
    const result = resolveElementalDuel(playerPick, botPick);
    const { outcome, playerRule, opponentRule } = result;

    if (outcome === "tie") {
      // Push both slightly apart so they can immediately disengage or re-route
      const pPos = getPlayerPos();
      let dx = bot.pos.x - pPos.x;
      let dz = bot.pos.z - pPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      dx /= dist;
      dz /= dist;

      const botPushX = bot.pos.x + dx * 0.75;
      const botPushZ = bot.pos.z + dz * 0.75;
      if (isWalkable(botPushX, botPushZ, 0.06)) {
        bot.pos.set(botPushX, getWalkableGroundY(botPushX, botPushZ), botPushZ);
        bot.mesh.position.copy(bot.pos);
      }

      const playerPushX = pPos.x - dx * 0.45;
      const playerPushZ = pPos.z - dz * 0.45;
      if (isWalkable(playerPushX, playerPushZ, 0.06)) {
        onPlayerTeleport(playerPushX, playerPushZ);
      }

      bot.duelCooldown = 2.5;
      if (duelResultEl) {
        duelResultEl.textContent = `🤝 ¡Empate! Ambos usaron ${playerRule.icon} ${playerRule.label}. Se separan.`;
        duelResultEl.classList.remove("hidden");
      }
      duelChoicesEl?.classList.add("hidden");
      finishDuelModalSoon(900);
      return;
    }

    if (outcome === "win") {
      caza.duelsWon += 1;
      bot.stunTimer = BOT_STUN_SEC;
      bot.duelCooldown = 6.0;
      bot.pos.copy(caza.redBase);
      bot.mesh.position.copy(caza.redBase);
      if (duelResultEl) {
        duelResultEl.textContent = `🏆 ¡Ganaste! ${playerRule.icon} ${playerRule.label} ${playerRule.verb} ${opponentRule.icon} ${opponentRule.label}. Bot vuelve a su base (${BOT_STUN_SEC}s).`;
        duelResultEl.classList.remove("hidden");
      }
      duelChoicesEl?.classList.add("hidden");
      finishDuelModalSoon(1200);
      return;
    }

    applyDuelLose(
      bot,
      `💥 Perdiste: ${opponentRule.icon} ${opponentRule.label} ${opponentRule.verb} ${playerRule.icon} ${playerRule.label}. Regresas a tu base (${RESPAWN_LOCK_SEC}s).`
    );
  }

  function resolveRound(winnerTeam) {
    if (!caza || caza.phase !== "hunt") return;

    const prevRivalPos = caza.redFlagPos.clone();
    if (winnerTeam === "blue") {
      caza.blueScore += 1;
    } else {
      caza.redScore += 1;
    }

    const matchOver =
      caza.blueScore >= caza.winsNeeded ||
      caza.redScore >= caza.winsNeeded ||
      caza.currentRound >= caza.totalRounds;

    if (matchOver) {
      caza.phase = "ended";
      clearDuelCloseTimer();
      duelModal?.classList.add("hidden");
      clearTouchHideButton();
      restoreSceneFog();
      battleFog.dispose();
      disposeMedievalArena();

      const blueWon = caza.blueScore > caza.redScore;
      const xp = blueWon ? 200 : 80;
      const coins = blueWon ? 50 : 20;
      const title = blueWon
        ? `Victoria en Robando la Caza (${caza.blueScore}–${caza.redScore})`
        : `Fin de Robando la Caza (${caza.blueScore}–${caza.redScore})`;
      const desc = `Formato ${caza.format.toUpperCase()} · Duelos ganados: ${caza.duelsWon}, perdidos: ${caza.duelsLost}.`;
      onAwardReward(xp, coins, blueWon ? "🚩" : "🏕️", title, desc);
      scheduleStopMinigame(1800);
      return;
    }

    const finishedRound = caza.currentRound;
    caza.currentRound += 1;
    battleFog.reset();
    resetUnitsToBases();
    battleFog.revealAt(caza.blueBase.x, caza.blueBase.z, DEFAULT_REVEAL_RADIUS);
    setupRoundFlags(prevRivalPos);
    caza.phase = "hide";
    caza.hideTimer = HIDE_DURATION_SEC;

    showMapToast(
      winnerTeam === "blue"
        ? `✅ ¡Ronda ${finishedRound} para tu equipo! (${caza.blueScore}–${caza.redScore}) Esconde tu banderín`
        : `⚠️ El rival capturó tu banderín (${caza.blueScore}–${caza.redScore}). Ronda ${caza.currentRound}`,
      3200
    );
    updateCazaHUD();
  }

  function updateBotMovement(bot, dt, elapsed, speed, searchSpots, playerPos) {
    if (bot.duelCooldown > 0) bot.duelCooldown = Math.max(0, bot.duelCooldown - dt);
    if (bot.stunTimer > 0) {
      bot.stunTimer = Math.max(0, bot.stunTimer - dt);
      animateScoutAvatar(bot.mesh, false, false, dt, elapsed + bot.id);
      return;
    }

    const isRival = bot.team === "rival";
    const dToPlayer = Math.hypot(playerPos.x - bot.pos.x, playerPos.z - bot.pos.z);

    if (isRival && caza.playerRespawnTimer <= 0 && dToPlayer < 2.0 && bot.duelCooldown <= 0) {
      bot.target.set(playerPos.x, playerPos.y, playerPos.z);
    } else if (isRival && Math.hypot(caza.blueFlagPos.x - bot.pos.x, caza.blueFlagPos.z - bot.pos.z) < 1.35) {
      bot.target.copy(caza.blueFlagPos);
    } else if (!isRival && Math.hypot(caza.redFlagPos.x - bot.pos.x, caza.redFlagPos.z - bot.pos.z) < 1.35) {
      bot.target.copy(caza.redFlagPos);
    } else if (Math.hypot(bot.target.x - bot.pos.x, bot.target.z - bot.pos.z) < 0.35) {
      bot.target.copy(pickSpotFromList(searchSpots, caza.config.flagBounds, [], 0));
    }

    const dx = bot.target.x - bot.pos.x;
    const dz = bot.target.z - bot.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.05) {
      const step = speed * dt;
      const nx = bot.pos.x + (dx / dist) * step;
      const nz = bot.pos.z + (dz / dist) * step;
      if (isWalkable(nx, nz, 0.06)) {
        bot.pos.set(nx, getWalkableGroundY(nx, nz), nz);
        bot.mesh.position.copy(bot.pos);
        bot.mesh.rotation.y = Math.atan2(dx, dz);
      } else {
        bot.target.copy(pickSpotFromList(searchSpots, caza.config.flagBounds, [], 0));
      }
    }

    animateScoutAvatar(bot.mesh, true, false, dt, elapsed + bot.id);
    if (isRival) {
      bot.mesh.visible = dToPlayer < 2.75;
    } else {
      bot.mesh.visible = true;
      battleFog.revealAt(bot.pos.x, bot.pos.z, DEFAULT_REVEAL_RADIUS * 0.72);
    }
  }

  function update(dt, elapsed, playerPos) {
    if (!caza) return;

    if (caza.phase !== "ended") {
      battleFog.update(dt);
      battleFog.revealAt(playerPos.x, playerPos.z, DEFAULT_REVEAL_RADIUS);
    }

    if (caza.playerFootRing) {
      caza.playerFootRing.position.set(playerPos.x, playerPos.y + 0.015, playerPos.z);
    }

    const dRed = Math.hypot(playerPos.x - caza.redFlagPos.x, playerPos.z - caza.redFlagPos.z);
    const rivalHalo = Math.max(0, 1 - dRed / (DEFAULT_REVEAL_RADIUS * 1.15));
    updateFlagAnimation(caza.redFlagMesh, elapsed, 0.3, rivalHalo);
    updateFlagAnimation(caza.blueFlagMesh, elapsed, 1.8, 0.52);

    if (caza.phase === "duel") {
      if (!duelCloseTimer && caza.activeDuelBot) {
        caza.duelTimer -= dt;
        if (caza.duelTimer <= 0) {
          caza.duelTimer = 0;
          applyDuelLose(
            caza.activeDuelBot,
            `⏰ ¡Se agotó el tiempo! Regresas a tu base (${RESPAWN_LOCK_SEC}s).`
          );
        } else {
          updateDuelTimerText();
        }
      }
      return;
    }

    if (caza.phase === "hide") {
      caza.hideTimer -= dt;
      if (caza.hideTimer <= 0) {
        hideBlueFlagNow(playerPos, { forceAuto: true });
      } else if (bannerStatusEl) {
        bannerStatusEl.textContent = `Esconde tu banderín en tu mitad (${Math.ceil(caza.hideTimer)}s) [E]`;
      }
      return;
    }

    if (caza.phase === "hunt") {
      if (caza.playerRespawnTimer > 0) {
        caza.playerRespawnTimer = Math.max(0, caza.playerRespawnTimer - dt);
        const distBase = Math.hypot(playerPos.x - caza.blueBase.x, playerPos.z - caza.blueBase.z);
        if (distBase > 0.25) {
          onPlayerTeleport(caza.blueBase.x, caza.blueBase.z);
        }
      }

      // Neighborhood 4v4 directional compass pulse every 25s
      if (caza.scope === "neighborhood") {
        caza.compassPulseTimer -= dt;
        if (caza.compassPulseTimer <= 0) {
          caza.compassPulseTimer = COMPASS_PULSE_INTERVAL_SEC;
          const dir = getCardinalDirection(
            caza.redFlagPos.x - playerPos.x,
            caza.redFlagPos.z - playerPos.z
          );
          caza.lastPulseDir = dir;
          showMapToast(`🧭 Pulso de brújula: La Caza rival está hacia el ${dir}`, 3000);
        }
      }

      if (!caza.redFlagFound && dRed < DEFAULT_REVEAL_RADIUS) {
        caza.redFlagFound = true;
        caza.redFlagMesh.visible = true;
        showMapToast("🚩 ¡Encontraste el banderín rival! Acércate para capturarlo", 2200);
      }

      if (caza.playerRespawnTimer <= 0 && dRed < FLAG_CAPTURE_RADIUS) {
        resolveRound("blue");
        return;
      }

      // Allied bots search rival half
      for (const ally of caza.allyBots) {
        updateBotMovement(ally, dt, elapsed, 0.44, caza.config.redSpots, playerPos);
        if (Math.hypot(ally.pos.x - caza.redFlagPos.x, ally.pos.z - caza.redFlagPos.z) < FLAG_CAPTURE_RADIUS) {
          resolveRound("blue");
          return;
        }
      }

      // Rival bots patrol & search blue half; trigger 3s elemental duel on close encounter
      for (const rival of caza.rivalBots) {
        updateBotMovement(rival, dt, elapsed, 0.42, caza.config.blueSpots, playerPos);

        if (
          caza.blueFlagPlaced &&
          Math.hypot(rival.pos.x - caza.blueFlagPos.x, rival.pos.z - caza.blueFlagPos.z) < FLAG_CAPTURE_RADIUS
        ) {
          resolveRound("red");
          return;
        }

        const dToPlayer = Math.hypot(playerPos.x - rival.pos.x, playerPos.z - rival.pos.z);
        if (caza.playerRespawnTimer <= 0 && dToPlayer < DUEL_TRIGGER_RADIUS && rival.duelCooldown <= 0) {
          triggerRpsDuel(rival);
          return;
        }
      }

      if (Math.floor(elapsed * 3) !== Math.floor((elapsed - dt) * 3)) {
        updateCazaHUD();
      }
    }
  }

  function stop() {
    const wasActive = caza !== null || medievalArenaGroup !== null || hasSavedSceneFog;
    clearDuelCloseTimer();
    detachKeydownHandler();
    detachRpsBindings();
    clearTouchHideButton();
    restoreSceneFog();
    battleFog.dispose();
    disposeMedievalArena();
    if (typeof document !== "undefined" && document.body) {
      document.body.classList.remove("in-caza-hud");
    }
    if (bannerEl) {
      bannerEl.classList.remove("is-caza-hud");
    }
    if (duelModal) {
      duelModal.classList.add("hidden");
    }
    if (wasActive && typeof setCameraMode === "function") {
      setCameraMode("exploration");
    }
    caza = null;
  }

  return { start: startRobandoLaCaza, update, stop, resolveElementalDuel };
}
