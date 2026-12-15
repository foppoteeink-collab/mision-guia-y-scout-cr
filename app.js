import * as THREE from "three";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import {
  BRANCH_COLORS,
  BRANCH_LABELS,
  BRANCH_MISSIONS,
  COMMUNITY_EVENTS,
  ERAS,
  GROUP_MISSIONS,
  SIMULATED_PEERS,
  ZONES,
} from "./data.js";
import { createMinigamesController } from "./minigames.js";
import { createCommunityController } from "./community.js";
import { createZoneChallengesController } from "./zone_challenges.js";
import {
  isAudioMuted,
  playClickPop,
  playScoutWhistle,
  playSuccessFanfare,
  toggleAudioMute,
} from "./audio.js";
import { createValleCentralHorizon } from "./src/world/worldHorizon.js";
import { createStrategyCameraController } from "./src/world/cameraController.js";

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

const SESSION_KEY = "escultismocraft_cr_session_v1";
const CLIENT_ID = `sc_${Math.random().toString(36).slice(2, 10)}`;

// --- WORLD & REAL-SCALE CONSTANTS (~700m x 700m = 42 world units -> 1 unit ≈ 16.67 m) ---
const MAP_WORLD_SIZE = 42;
const AVATAR_SCALE = 0.088; // Real human proportion (~1.5m-2.5m readable scale vs 6-10m trees & houses)
const WALK_SPEED = 0.52; // Calibrated brisk walk for 700m x 700m scale
const SPRINT_SPEED = 1.05; // Shift or double-click sprint
const NAV_RES = 256;
// TerraPrinter OBJ exact height bands:
// Base ground / park footpaths: 0.90 - 1.11 | Raised streets & park lawns: 1.12 - 1.31 | Buildings & trees: > 1.32
const ROAD_MIN_Y = 1.12;
const OBSTACLE_HEIGHT_THRESHOLD = 1.32;
const DEFAULT_GROUND_Y = 1.08;

// Exact Boulevard axis measured from OBJ (N-S with two parallel streets on either side):
// z < -4: x ≈ 1.48 | z >= -4: curves smoothly from x ≈ 1.15 down to x ≈ -1.15 at z = 10
function getBoulevardCenterX(wz) {
  if (wz < -4) return 1.48;
  return 0.92 - 0.195 * wz;
}
function isOnBoulevard(wx, wz, halfWidth = 1.05) {
  return Math.abs(wx - getBoulevardCenterX(wz)) < halfWidth && Math.abs(wz) < 18.5;
}

// Primary Central Park (Parque El Bosque) + Mini Planché de Fútbol (future Argolla India court)
const CENTRAL_PARK_BOUNDS = { minX: -6.05, maxX: 0.1, minZ: -4.9, maxZ: 1.55 };
const MINI_PLANCHE = { x: -3.55, z: -0.25, w: 1.15, d: 0.72 };

function isInCentralPark(wx, wz) {
  const eastEdge = Math.min(CENTRAL_PARK_BOUNDS.maxX, getBoulevardCenterX(wz) - 0.58);
  return (
    wx >= CENTRAL_PARK_BOUNDS.minX &&
    wx <= eastEdge &&
    wz >= CENTRAL_PARK_BOUNDS.minZ &&
    wz <= CENTRAL_PARK_BOUNDS.maxZ
  );
}

function isInMiniPlanche(wx, wz, pad = 0) {
  return (
    Math.abs(wx - MINI_PLANCHE.x) <= MINI_PLANCHE.w * 0.5 + pad &&
    Math.abs(wz - MINI_PLANCHE.z) <= MINI_PLANCHE.d * 0.5 + pad
  );
}

let session = loadSession();
let state = loadGroupState(session.groupNumber);
let selectedZoneId = ZONES[0].id;
let activeMissionScope = "individual";
let pendingEvidenceAction = null;
let pendingEvidenceMediaData = null;
let terrainBounds = null;
let terrainMeshRoot = null;
let neighborhoodGroup = new THREE.Group();
let neighborhoodBuildings = [];
let parkedVehiclesGroup = new THREE.Group();
let trafficGroup = new THREE.Group();
let streetDetailsGroup = new THREE.Group();
let neighborhoodWindowGlassMat = null;
let streetLampBulbMat = null;
let streetLightHaloMat = null;
let streetLightHaloMesh = null;
let streetLightBulbHaloMesh = null;
let churchPeakPos = null;
let scoutFlagCloth = null;
let valleHorizon = null;
let strategyCamera = null;
let lastBoundaryToastTime = 0;
const nightGlowLights = [];
const neighborhoodWalkers = [];
const parkFauna = [];
const trafficVehicles = [];
let trafficLanes = [];
let mapCenter = new THREE.Vector3();
let mapSize = new THREE.Vector3();
let mapRadius = 21;

// Navigation, road, park & collision grids (O(1) runtime lookups)
const obstacleGrid = new Uint8Array(NAV_RES * NAV_RES);
const roadGrid = new Uint8Array(NAV_RES * NAV_RES);
const parkGrid = new Uint8Array(NAV_RES * NAV_RES);
const groundHeightGrid = new Float32Array(NAV_RES * NAV_RES);
let navGridReady = false;

const markerElements = new Map();
const zoneWorldPositions = new Map();
const zoneCampProps = new Map();
const communityEventActors = [];
const campUpgradeMeshes = new Map();
const peerActors = [];
const remotePlayers = new Map(); // Live multiplayer real peers in same Group Number
let liveEventSource = null;
let lastSyncTime = 0;
let isMobileSprintOn = false;
let campFlameMesh = null;

// DOM Elements
const canvasContainer = document.getElementById("canvas-container");
const markersLayer = document.getElementById("markers-layer");
const loadingOverlay = document.getElementById("loading-overlay");
const loadingStatus = document.getElementById("loading-status");
const loadingBar = document.getElementById("loading-bar");
const entryModal = document.getElementById("entry-modal");
const playerNameInput = document.getElementById("player-name-input");
const groupNumberInput = document.getElementById("group-number-input");
const entryBranchSelect = document.getElementById("entry-branch-select");
const entryRoleSelect = document.getElementById("entry-role-select");
const leaderPinGroup = document.getElementById("leader-pin-group");
const leaderPinInput = document.getElementById("leader-pin-input");
const avatarPickerEl = document.getElementById("avatar-picker");
const scarfPrimaryInput = document.getElementById("scarf-primary-input");
const scarfBorderInput = document.getElementById("scarf-border-input");
const saveScarfBtn = document.getElementById("save-scarf-btn");
const impactGridEl = document.getElementById("impact-grid");
const copyImpactBtn = document.getElementById("copy-impact-btn");
const bitacoraFiltersEl = document.getElementById("bitacora-filters");
const bitacoraHintEl = document.getElementById("bitacora-hint");
const toggleSoundBtn = document.getElementById("toggle-sound-btn");
const settingsProfileSummaryEl = document.getElementById("settings-profile-summary");
const settingsChangeProfileBtn = document.getElementById("settings-change-profile-btn");
const settingsSoundBtn = document.getElementById("settings-sound-btn");
const settingsFogBtn = document.getElementById("settings-fog-btn");
const settingsFsBtn = document.getElementById("settings-fs-btn");
const settingsEdgeScrollBtn = document.getElementById("settings-edge-scroll-btn");
const demoRolePillEl = document.getElementById("demo-role-pill");
const demoToolsHintEl = document.getElementById("demo-tools-hint");
const demoNextDayBtn = document.getElementById("demo-next-day-btn");
const demoClearCooldownsBtn = document.getElementById("demo-clear-cooldowns-btn");
let activeBitacoraFilter = "all";
const liveStatusPillEl = document.getElementById("live-status-pill");
const hudGroupTag = document.getElementById("hud-group-tag");
const hudPlayerSubtitle = document.getElementById("hud-player-subtitle");
const eraNameEl = document.getElementById("era-name");
const exploreDisplayEl = document.getElementById("explore-display");
const xpDisplayEl = document.getElementById("xp-display");
const communityDisplayEl = document.getElementById("community-display");
const badgesDisplayEl = document.getElementById("badges-display");
const zonePillsEl = document.getElementById("zone-pills");
const missionDetailEl = document.getElementById("mission-detail");
const scopeIndividualEl = document.getElementById("scope-individual-view");
const scopeBranchEl = document.getElementById("scope-branch-view");
const scopeGroupEl = document.getElementById("scope-group-view");
const scopeCommunityEl = document.getElementById("scope-community-view");
const techTreeListEl = document.getElementById("tech-tree-list");
const badgesGridEl = document.getElementById("badges-grid");
const bitacoraListEl = document.getElementById("bitacora-list");
const peersListEl = document.getElementById("peers-list");

// Evidence & Honor Scout Modal DOM
const evidenceModal = document.getElementById("evidence-modal");
const evModalIcon = document.getElementById("ev-modal-icon");
const evModalTitle = document.getElementById("ev-modal-title");
const evModalSubtitle = document.getElementById("ev-modal-subtitle");
const evModalStory = document.getElementById("ev-modal-story");
const evModeBanner = document.getElementById("ev-mode-banner");
const evMediaSection = document.getElementById("ev-media-section");
const evFileInput = document.getElementById("ev-file-input");
const evPreviewBox = document.getElementById("ev-preview-box");
const evNoteInput = document.getElementById("ev-note-input");
const evPledgeCheck = document.getElementById("ev-pledge-check");
const evSubmitBtn = document.getElementById("ev-submit-btn");
const evCancelBtn = document.getElementById("ev-cancel-btn");

// Non-intrusive map toast (e.g. when clicking a building roof)
const mapToastEl = document.createElement("div");
mapToastEl.className = "map-toast";
document.body.appendChild(mapToastEl);
let toastTimer = null;

function showMapToast(msg, durationMs = 2000) {
  mapToastEl.textContent = msg;
  mapToastEl.classList.add("visible");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    mapToastEl.classList.remove("visible");
  }, durationMs);
}

playerNameInput.value = session.playerName;
groupNumberInput.value = session.groupNumber;
entryBranchSelect.value = session.branch;

// --- THREE.JS SCENE SETUP (CRISP COSTA RICAN DAYLIGHT + ISOMETRIC AOE CAMERA) ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcbe5f6);
scene.fog = new THREE.FogExp2(0xd9ebf7, 0.0058);

const camera = new THREE.PerspectiveCamera(
  40,
  window.innerWidth / window.innerHeight,
  0.08,
  360
);

// Closer default isometric camera zoom + rotatable azimuth (World -Z = True North!)
let cameraZoom = 0.27;
const DEFAULT_AZIMUTH = Math.atan2(9.5, 11.0); // ~40.8 deg -> North = upper-right, East = lower-right, South = lower-left, West = upper-left
let targetAzimuth = DEFAULT_AZIMUTH;
let currentAzimuth = DEFAULT_AZIMUTH;
const ISO_HORIZ_DIST = Math.hypot(9.5, 11.0);
const ISO_HEIGHT = 11.5;
const camTarget = new THREE.Vector3(-2.2, DEFAULT_GROUND_Y, -1.2);
const compassDialEl = document.getElementById("compass-dial");

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
canvasContainer.appendChild(renderer.domElement);

// Daylight lighting
const hemiLight = new THREE.HemisphereLight(0xf0f9ff, 0x3b593f, 1.05);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff6e0, 1.65);
sunLight.position.set(22, 38, 18);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 5;
sunLight.shadow.camera.far = 110;
const shadowExtent = 28;
sunLight.shadow.camera.left = -shadowExtent;
sunLight.shadow.camera.right = shadowExtent;
sunLight.shadow.camera.top = shadowExtent;
sunLight.shadow.camera.bottom = -shadowExtent;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

// --- ARTICULATED SCOUT AVATAR ---
const playerGroup = new THREE.Group();
const playerPos = new THREE.Vector3(0, DEFAULT_GROUND_Y, 0);
const playerMoveTarget = new THREE.Vector3(0, DEFAULT_GROUND_Y, 0);
let isMovingToTarget = false;
let isClickSprinting = false;
let lastClickTime = 0;
let playerLabelEl = null;
let scarfMesh = null;
let scarfBorderMesh = null;
let playerAvatarMesh = null;

function getGroupScarfColors() {
  const cfg = (state && state.groupConfig) || {};
  return {
    primary: cfg.scarfPrimary || "#16a34a",
    border: cfg.scarfBorder || "#facc15",
  };
}

function createScoutAvatar(colorHex, isSelf = false, options = {}) {
  const avatarType = options.avatarType === "guia" ? "guia" : "scout";
  const isDirigente = options.role === "dirigente";
  const scarfPrimaryColor = options.scarfPrimary || colorHex || 0x16a34a;
  const scarfBorderColor = options.scarfBorder || 0xfacc15;

  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);

  // Official Guías y Scouts de Costa Rica institutional blue (#0033A0)
  const officialBlue = 0x0033a0;
  const guideLightGray = 0xd1d5db;
  const navyPants = 0x1e293b;

  // Legs (pivoted at hip for walking stride)
  const legMat = new THREE.MeshStandardMaterial({
    color: avatarType === "guia" ? 0x334155 : navyPants,
    roughness: 0.85,
  });
  const legGeo = new THREE.BoxGeometry(0.19, 0.48, 0.19);
  legGeo.translate(0, -0.24, 0);

  const legL = new THREE.Mesh(legGeo, legMat);
  legL.position.set(-0.13, 0.5, 0);
  legL.castShadow = true;

  const legR = new THREE.Mesh(legGeo, legMat);
  legR.position.set(0.13, 0.5, 0);
  legR.castShadow = true;
  body.add(legL, legR);

  // Guía official culotte / skirt detail
  if (avatarType === "guia") {
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.34, 0.28, 12),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.82 })
    );
    skirt.position.y = 0.48;
    skirt.castShadow = true;
    body.add(skirt);
  }

  // Official Uniform Shirt / Blouse (Azul Institucional CR #0033A0)
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(avatarType === "guia" ? 0.48 : 0.52, 0.6, 0.3),
    new THREE.MeshStandardMaterial({ color: officialBlue, roughness: 0.72 })
  );
  torso.position.y = 0.82;
  torso.castShadow = true;
  body.add(torso);

  // Collar / Chest pocket detail (light gray trim for Guía, brass/blue pockets for Scout)
  if (avatarType === "guia") {
    const collarTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.1, 0.32),
      new THREE.MeshStandardMaterial({ color: guideLightGray, roughness: 0.7 })
    );
    collarTrim.position.set(0, 1.07, 0.01);
    body.add(collarTrim);
  } else {
    const pocketMat = new THREE.MeshStandardMaterial({ color: 0x00267a, roughness: 0.75 });
    const pL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.04), pocketMat);
    pL.position.set(-0.13, 0.84, 0.16);
    const pR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.04), pocketMat);
    pR.position.set(0.13, 0.84, 0.16);
    body.add(pL, pR);
  }

  // Belt
  const belt = new THREE.Mesh(
    new THREE.BoxGeometry(0.53, 0.07, 0.33),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 })
  );
  belt.position.y = 0.56;
  body.add(belt);

  // Arms (pivoted at shoulder)
  const armMat = new THREE.MeshStandardMaterial({ color: officialBlue, roughness: 0.74 });
  const armGeo = new THREE.BoxGeometry(0.15, 0.45, 0.15);
  armGeo.translate(0, -0.2, 0);

  const armL = new THREE.Mesh(armGeo, armMat);
  armL.position.set(avatarType === "guia" ? -0.32 : -0.34, 1.04, 0);
  armL.castShadow = true;

  const armR = new THREE.Mesh(armGeo, armMat);
  armR.position.set(avatarType === "guia" ? 0.32 : 0.34, 1.04, 0);
  armR.castShadow = true;
  body.add(armL, armR);

  // Scout backpack (mochila)
  const pack = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.46, 0.22),
    new THREE.MeshStandardMaterial({ color: avatarType === "guia" ? 0x1d4ed8 : 0x3f6212, roughness: 0.88 })
  );
  pack.position.set(0, 0.86, -0.24);
  pack.castShadow = true;
  body.add(pack);

  // Official Group Neckerchief (Pañoleta bicapa: borde + color principal)
  const scarfBorder = new THREE.Mesh(
    new THREE.ConeGeometry(0.35, 0.39, 4),
    new THREE.MeshStandardMaterial({ color: scarfBorderColor, roughness: 0.55 })
  );
  scarfBorder.position.set(0, 1.01, 0.115);
  scarfBorder.rotation.x = Math.PI;
  body.add(scarfBorder);

  const scarf = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.33, 4),
    new THREE.MeshStandardMaterial({ color: scarfPrimaryColor, roughness: 0.55 })
  );
  scarf.position.set(0, 1.03, 0.135);
  scarf.rotation.x = Math.PI;
  body.add(scarf);

  // Woggle / Turco (golden ring for Dirigente, brown leather for youth)
  const woggle = new THREE.Mesh(
    new THREE.TorusGeometry(0.06, 0.022, 8, 12),
    new THREE.MeshStandardMaterial({
      color: isDirigente ? 0xfbbf24 : 0x78350f,
      metalness: isDirigente ? 0.65 : 0.1,
      roughness: 0.4,
    })
  );
  woggle.position.set(0, 1.04, 0.2);
  woggle.rotation.x = Math.PI / 2;
  body.add(woggle);

  if (isSelf) {
    scarfMesh = scarf;
    scarfBorderMesh = scarfBorder;
  }

  // Head
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 14, 14),
    new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 })
  );
  head.position.y = 1.36;
  head.castShadow = true;
  body.add(head);

  if (avatarType === "guia") {
    // Guía hairstyle (ponytail) + Official Guía Beret (Boina azul + emblema dorado)
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.85 });
    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), hairMat);
    hairBack.position.set(0, 1.37, -0.07);
    body.add(hairBack);

    const ponytail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 10), hairMat);
    ponytail.position.set(0, 1.24, -0.24);
    ponytail.rotation.x = -0.35;
    ponytail.castShadow = true;
    body.add(ponytail);

    const beret = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.23, 0.12, 16),
      new THREE.MeshStandardMaterial({ color: officialBlue, roughness: 0.7 })
    );
    beret.position.set(0.03, 1.56, -0.01);
    beret.rotation.z = -0.14;
    beret.castShadow = true;
    body.add(beret);

    const emblem = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.5, roughness: 0.3 })
    );
    emblem.position.set(0.02, 1.56, 0.22);
    body.add(emblem);
  } else {
    // Scout classic wide-brim campaign hat (Sombrero Scout)
    const hatMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.85 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.05, 16), hatMat);
    brim.position.y = 1.54;
    brim.castShadow = true;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.21, 16), hatMat);
    crown.position.y = 1.66;
    crown.castShadow = true;
    const hatBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.245, 0.245, 0.045, 16),
      new THREE.MeshStandardMaterial({ color: isDirigente ? 0xfbbf24 : 0x0033a0, roughness: 0.5 })
    );
    hatBand.position.y = 1.58;
    body.add(brim, crown, hatBand);
  }

  // Selection ring underneath (Age of Empires style — gold for Dirigente/Self, sky blue for peers)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.46, 0.62, 24),
    new THREE.MeshBasicMaterial({
      color: isDirigente ? 0xfbbf24 : isSelf ? 0xf59e0b : 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  g.add(ring);

  g.scale.setScalar(AVATAR_SCALE);
  g.userData = {
    body,
    legL,
    legR,
    armL,
    armR,
    ring,
    scarf,
    scarfBorder,
    avatarType,
    role: isDirigente ? "dirigente" : "joven",
    walkPhase: 0,
  };
  return g;
}

function rebuildPlayerAvatar() {
  if (playerAvatarMesh) {
    playerGroup.remove(playerAvatarMesh);
  }
  const scarfColors = getGroupScarfColors();
  playerAvatarMesh = createScoutAvatar(BRANCH_COLORS[session.branch], true, {
    avatarType: session.avatarType || "scout",
    role: session.role || "joven",
    scarfPrimary: scarfColors.primary,
    scarfBorder: scarfColors.border,
  });
  playerGroup.add(playerAvatarMesh);
}

function applyGroupScarfColorsToAllAvatars() {
  const { primary, border } = getGroupScarfColors();
  const updateAvatarScarf = (av) => {
    if (!av || !av.userData) return;
    if (av.userData.scarf && av.userData.scarf.material) {
      av.userData.scarf.material.color.set(primary);
    }
    if (av.userData.scarfBorder && av.userData.scarfBorder.material) {
      av.userData.scarfBorder.material.color.set(border);
    }
  };
  updateAvatarScarf(playerAvatarMesh);
  peerActors.forEach((p) => updateAvatarScarf(p.mesh));
  remotePlayers.forEach((rp) => updateAvatarScarf(rp.mesh));
}

function animateScoutAvatar(avatar, isMoving, isSprinting, dt, elapsed) {
  const { body, legL, legR, armL, armR, ring } = avatar.userData;
  if (isMoving) {
    const strideFreq = isSprinting ? 14 : 9.5;
    const strideAmp = isSprinting ? 0.85 : 0.6;
    avatar.userData.walkPhase += dt * strideFreq;
    const p = avatar.userData.walkPhase;
    legL.rotation.x = Math.sin(p) * strideAmp;
    legR.rotation.x = -Math.sin(p) * strideAmp;
    armL.rotation.x = -Math.sin(p) * strideAmp * 0.75;
    armR.rotation.x = Math.sin(p) * strideAmp * 0.75;
    body.position.y = Math.abs(Math.sin(p)) * 0.08;
  } else {
    legL.rotation.x = THREE.MathUtils.lerp(legL.rotation.x, 0, 0.2);
    legR.rotation.x = THREE.MathUtils.lerp(legR.rotation.x, 0, 0.2);
    armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, 0, 0.2);
    armR.rotation.x = THREE.MathUtils.lerp(armR.rotation.x, 0, 0.2);
    body.position.y = Math.sin(elapsed * 2.4) * 0.025;
  }
  if (ring) {
    const pulse = 1 + Math.sin(elapsed * 3.2) * 0.05;
    ring.scale.set(pulse, pulse, 1);
  }
}

rebuildPlayerAvatar();
scene.add(playerGroup);

// Click-to-move destination indicator
const destRing = new THREE.Mesh(
  new THREE.RingGeometry(0.055, 0.105, 24),
  new THREE.MeshBasicMaterial({
    color: 0x22c55e,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  })
);
destRing.rotation.x = -Math.PI / 2;
destRing.visible = false;
scene.add(destRing);

// --- NAVIGATION & BUILDING COLLISION GRID (256x256 TRIANGLE RASTERIZER) ---
function worldToNavGrid(wx, wz) {
  const minX = mapCenter.x - mapSize.x * 0.5;
  const minZ = mapCenter.z - mapSize.z * 0.5;
  const gx = Math.floor(((wx - minX) / mapSize.x) * (NAV_RES - 1));
  const gz = Math.floor(((wz - minZ) / mapSize.z) * (NAV_RES - 1));
  return { gx, gz };
}

function pointInTri2D(px, pz, ax, az, bx, bz, cx, cz) {
  const v0x = cx - ax;
  const v0z = cz - az;
  const v1x = bx - ax;
  const v1z = bz - az;
  const v2x = px - ax;
  const v2z = pz - az;

  const dot00 = v0x * v0x + v0z * v0z;
  const dot01 = v0x * v1x + v0z * v1z;
  const dot02 = v0x * v2x + v0z * v2z;
  const dot11 = v1x * v1x + v1z * v1z;
  const dot12 = v1x * v2x + v1z * v2z;

  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < 1e-10) return false;
  const inv = 1 / denom;
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  return u >= -0.02 && v >= -0.02 && u + v <= 1.02;
}

function buildNavigationGrid(rootObj) {
  obstacleGrid.fill(0);
  roadGrid.fill(0);
  parkGrid.fill(0);
  groundHeightGrid.fill(-1);

  const minX = mapCenter.x - mapSize.x * 0.5;
  const minZ = mapCenter.z - mapSize.z * 0.5;
  const scaleX = (NAV_RES - 1) / mapSize.x;
  const scaleZ = (NAV_RES - 1) / mapSize.z;

  // Coarse 48x48 tree-density grid to auto-detect ALL parks across the 700m map
  const COARSE = 48;
  const treeVertCounts = new Uint16Array(COARSE * COARSE);

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const triNormal = new THREE.Vector3();

  rootObj.traverse((child) => {
    if (!child.isMesh) return;
    const geom = child.geometry;
    const pos = geom.attributes.position;
    const index = geom.index;
    const triCount = index ? index.count / 3 : pos.count / 3;

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      v0.fromBufferAttribute(pos, i0).applyMatrix4(child.matrixWorld);
      v1.fromBufferAttribute(pos, i1).applyMatrix4(child.matrixWorld);
      v2.fromBufferAttribute(pos, i2).applyMatrix4(child.matrixWorld);

      const triMaxY = Math.max(v0.y, v1.y, v2.y);
      if (triMaxY < 0.72) continue;

      const cx = (v0.x + v1.x + v2.x) / 3;
      const cz = (v0.z + v1.z + v2.z) / 3;
      const triAvgY = (v0.y + v1.y + v2.y) / 3;

      // Detect organic tree canopies (sloped normals above ground, outside the boulevard)
      if (triMaxY > OBSTACLE_HEIGHT_THRESHOLD && !isOnBoulevard(cx, cz, 0.85)) {
        e1.subVectors(v1, v0);
        e2.subVectors(v2, v0);
        triNormal.crossVectors(e1, e2).normalize();
        const upDot = Math.abs(triNormal.y);
        if (upDot > 0.22 && upDot < 0.88) {
          const cgx = THREE.MathUtils.clamp(Math.floor(((cx - minX) / mapSize.x) * (COARSE - 1)), 0, COARSE - 1);
          const cgz = THREE.MathUtils.clamp(Math.floor(((cz - minZ) / mapSize.z) * (COARSE - 1)), 0, COARSE - 1);
          treeVertCounts[cgz * COARSE + cgx]++;
        }
      }

      const g0x = (v0.x - minX) * scaleX;
      const g0z = (v0.z - minZ) * scaleZ;
      const g1x = (v1.x - minX) * scaleX;
      const g1z = (v1.z - minZ) * scaleZ;
      const g2x = (v2.x - minX) * scaleX;
      const g2z = (v2.z - minZ) * scaleZ;

      const minGx = Math.max(0, Math.floor(Math.min(g0x, g1x, g2x)));
      const maxGx = Math.min(NAV_RES - 1, Math.ceil(Math.max(g0x, g1x, g2x)));
      const minGz = Math.max(0, Math.floor(Math.min(g0z, g1z, g2z)));
      const maxGz = Math.min(NAV_RES - 1, Math.ceil(Math.max(g0z, g1z, g2z)));

      const onBlvd = isOnBoulevard(cx, cz, 0.72);
      const inCentralPark = isInCentralPark(cx, cz);
      // Keep the Boulevard & Parque El Bosque tree canopies freely walkable underneath!
      const isObstacle = triMaxY > OBSTACLE_HEIGHT_THRESHOLD && !onBlvd && !inCentralPark;
      const isRoad = !isObstacle && triMaxY >= ROAD_MIN_Y && !inCentralPark;
      const smallTri = maxGx - minGx <= 1 && maxGz - minGz <= 1;

      for (let gz = minGz; gz <= maxGz; gz++) {
        for (let gx = minGx; gx <= maxGx; gx++) {
          if (!smallTri && !pointInTri2D(gx + 0.5, gz + 0.5, g0x, g0z, g1x, g1z, g2x, g2z)) {
            continue;
          }
          const idx = gz * NAV_RES + gx;
          if (isObstacle) {
            obstacleGrid[idx] = 1;
          } else {
            if (isRoad) roadGrid[idx] = 1;
            const cappedY = onBlvd || inCentralPark ? Math.min(triAvgY, 1.18) : triAvgY;
            if (cappedY > groundHeightGrid[idx]) {
              groundHeightGrid[idx] = cappedY;
            }
          }
        }
      }
    }
  });

  // Mark parkGrid: Central Park + any auto-detected park cluster across the 700m map
  for (let gz = 0; gz < NAV_RES; gz++) {
    const wz = minZ + (gz / (NAV_RES - 1)) * mapSize.z;
    for (let gx = 0; gx < NAV_RES; gx++) {
      const wx = minX + (gx / (NAV_RES - 1)) * mapSize.x;
      const idx = gz * NAV_RES + gx;

      if (groundHeightGrid[idx] < 0.72) {
        groundHeightGrid[idx] = DEFAULT_GROUND_Y;
      }

      // Guarantee the entire Boulevard corridor + its twin streets are 100% crossable
      if (isOnBoulevard(wx, wz, 1.05)) {
        obstacleGrid[idx] = 0;
        if (groundHeightGrid[idx] > 1.24) groundHeightGrid[idx] = 1.18;
      }

      if (isInCentralPark(wx, wz)) {
        parkGrid[idx] = 1;
        roadGrid[idx] = 0;
        continue;
      }

      if (isOnBoulevard(wx, wz, 0.8)) continue;

      const cgx = Math.floor((gx / (NAV_RES - 1)) * (COARSE - 1));
      const cgz = Math.floor((gz / (NAV_RES - 1)) * (COARSE - 1));
      // Check 3x3 neighborhood of coarse cells for tree clusters
      let clusterScore = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cgx + dx;
          const nz = cgz + dz;
          if (nx >= 0 && nx < COARSE && nz >= 0 && nz < COARSE) {
            clusterScore += treeVertCounts[nz * COARSE + nx];
          }
        }
      }
      if (clusterScore >= 165) {
        parkGrid[idx] = 1;
      }
    }
  }

  navGridReady = true;
}

function isInAnyPark(wx, wz) {
  if (isInCentralPark(wx, wz)) return true;
  if (!navGridReady) return false;
  const { gx, gz } = worldToNavGrid(wx, wz);
  if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) return false;
  return parkGrid[gz * NAV_RES + gx] === 1;
}

function isCellWalkable(wx, wz) {
  if (!navGridReady) return true;
  const distFromCenter = Math.hypot(wx - mapCenter.x, wz - mapCenter.z);
  if (distFromCenter > mapRadius * 0.92) return false;
  const { gx, gz } = worldToNavGrid(wx, wz);
  if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
  return obstacleGrid[gz * NAV_RES + gx] === 0;
}

function isWalkable(wx, wz, clearance = 0.042) {
  if (!isCellWalkable(wx, wz)) return false;
  if (clearance <= 0) return true;
  return (
    isCellWalkable(wx + clearance, wz) &&
    isCellWalkable(wx - clearance, wz) &&
    isCellWalkable(wx, wz + clearance) &&
    isCellWalkable(wx, wz - clearance)
  );
}

function getWalkableGroundY(wx, wz) {
  if (!navGridReady) return DEFAULT_GROUND_Y;
  const { gx, gz } = worldToNavGrid(wx, wz);
  if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) return DEFAULT_GROUND_Y;
  const y = groundHeightGrid[gz * NAV_RES + gx];
  return THREE.MathUtils.clamp(y, 0.92, 1.31);
}

// --- MINI PLANCHÉ DE FÚTBOL (GRAY CONCRETE COURT IN PARQUE EL BOSQUE, READY FOR ARGOLLA INDIA) ---
function createMiniPlancheCourt() {
  const baseY = getWalkableGroundY(MINI_PLANCHE.x, MINI_PLANCHE.z) + 0.015;
  const courtGroup = new THREE.Group();
  courtGroup.position.set(MINI_PLANCHE.x, baseY, MINI_PLANCHE.z);

  // Gray concrete slab
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(MINI_PLANCHE.w, 0.03, MINI_PLANCHE.d),
    new THREE.MeshStandardMaterial({ color: 0x7c8691, roughness: 0.92 })
  );
  slab.receiveShadow = true;
  courtGroup.add(slab);

  // Crisp white painted court lines (outer border, halfway line, center circle)
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, side: THREE.DoubleSide });
  const lw = 0.02;
  const innerW = MINI_PLANCHE.w - 0.1;
  const innerD = MINI_PLANCHE.d - 0.1;

  const topLine = new THREE.Mesh(new THREE.PlaneGeometry(innerW, lw), lineMat);
  topLine.rotation.x = -Math.PI / 2;
  topLine.position.set(0, 0.018, -innerD * 0.5);

  const botLine = topLine.clone();
  botLine.position.z = innerD * 0.5;

  const leftLine = new THREE.Mesh(new THREE.PlaneGeometry(lw, innerD), lineMat);
  leftLine.rotation.x = -Math.PI / 2;
  leftLine.position.set(-innerW * 0.5, 0.018, 0);

  const rightLine = leftLine.clone();
  rightLine.position.x = innerW * 0.5;

  const midLine = leftLine.clone();
  midLine.position.x = 0;

  const centerCircle = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.13, 24), lineMat);
  centerCircle.rotation.x = -Math.PI / 2;
  centerCircle.position.set(0, 0.018, 0);

  courtGroup.add(topLine, botLine, leftLine, rightLine, midLine, centerCircle);
  scene.add(courtGroup);
}

// --- COSTA RICAN URBAN TREES (EL BOSQUE, SAN FRANCISCO DE DOS RÍOS) ---
// Species: Roble de Sabana (Tabebuia rosea), Poró (Erythrina), Higuerón/Ficus, Ciprés (Cupressus lusitanica)
function populateCostaRicanTrees() {
  const rng = createSeededRng(77105);
  const trees = [];

  // 1) Boulevard tall spaced-out trees (ONLY on grass/median, NEVER on gray asphalt streets!)
  for (let wz = -16.5; wz <= 16.5; wz += 1.55) {
    const bx = getBoulevardCenterX(wz);
    if (Math.hypot(bx - mapCenter.x, wz - mapCenter.z) > mapRadius * 0.88) continue;
    // Skip any spot that lands on or too close to an asphalt street
    if (isNearRoad(bx, wz, 0.24)) continue;
    const speciesRoll = rng();
    const species =
      speciesRoll < 0.42
        ? "roble_sabana"
        : speciesRoll < 0.68
        ? "poro"
        : speciesRoll < 0.85
        ? "ficus"
        : "cipres";
    trees.push({
      x: bx,
      y: getWalkableGroundY(bx, wz),
      z: wz,
      species,
      scale: 1.05 + rng() * 0.32,
    });
  }

  // 2) Trees distributed across Parque El Bosque AND all other auto-detected parks (never on roads)
  const step = 1.15;
  const maxR = mapRadius * 0.86;
  for (let wx = mapCenter.x - maxR; wx <= mapCenter.x + maxR; wx += step) {
    for (let wz = mapCenter.z - maxR; wz <= mapCenter.z + maxR; wz += step) {
      const jx = wx + (rng() - 0.5) * 0.65;
      const jz = wz + (rng() - 0.5) * 0.65;
      if (Math.hypot(jx - mapCenter.x, jz - mapCenter.z) > maxR) continue;
      if (!isInAnyPark(jx, jz)) continue;
      if (isNearRoad(jx, jz, 0.28)) continue;
      if (isInMiniPlanche(jx, jz, 0.35)) continue; // Keep mini soccer court clear
      if (Math.hypot(jx - -2.2, jz - -1.2) < 0.85) continue; // Keep Central Park campfire clearing open
      if (rng() > 0.58) continue;

      const speciesRoll = rng();
      const species =
        speciesRoll < 0.34
          ? "roble_sabana"
          : speciesRoll < 0.56
          ? "ficus"
          : speciesRoll < 0.78
          ? "poro"
          : "cipres";
      trees.push({
        x: jx,
        y: getWalkableGroundY(jx, jz),
        z: jz,
        species,
        scale: 0.9 + rng() * 0.42,
      });
    }
  }

  // 3) Lush green corridor along Río Tiribí / Quebrada Méndez (southwest & outer green rim)
  const rimStep = 1.25;
  for (let wx = mapCenter.x - mapRadius * 0.94; wx <= mapCenter.x + mapRadius * 0.94; wx += rimStep) {
    for (let wz = mapCenter.z - mapRadius * 0.94; wz <= mapCenter.z + mapRadius * 0.94; wz += rimStep) {
      const jx = wx + (rng() - 0.5) * 0.7;
      const jz = wz + (rng() - 0.5) * 0.7;
      const dist = Math.hypot(jx - mapCenter.x, jz - mapCenter.z);
      if (dist < mapRadius * 0.80 || dist > mapRadius * 0.94) continue;
      if (isInAnyPark(jx, jz) || isNearRoad(jx, jz, 0.34)) continue;

      const { gx, gz } = worldToNavGrid(jx, jz);
      if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) continue;
      const idx = gz * NAV_RES + gx;
      if (obstacleGrid[idx] === 1 || roadGrid[idx] === 1) continue;

      // Extra lush density on the south/west Río Tiribí & Quebrada Méndez side
      const isRiverSide = jz > mapCenter.z + 2.0 || jx < mapCenter.x - 4.0;
      if (rng() > (isRiverSide ? 0.62 : 0.28)) continue;

      const speciesRoll = rng();
      const species =
        speciesRoll < 0.38
          ? "ficus"
          : speciesRoll < 0.68
            ? "roble_sabana"
            : speciesRoll < 0.88
              ? "poro"
              : "cipres";
      trees.push({
        x: jx,
        y: getWalkableGroundY(jx, jz),
        z: jz,
        species,
        scale: 0.95 + rng() * 0.45,
      });
    }
  }

  if (trees.length === 0) return;

  // Realistic Costa Rican tree scale: taller than 1-story houses (~0.30), framing 2-story (~0.55),
  // with clean trunk headroom so the player avatar (~0.17) walks comfortably underneath canopies!
  const trunkGeo = new THREE.CylinderGeometry(0.022, 0.036, 0.34, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.92 });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  trunkMesh.castShadow = true;

  const broadTrees = trees.filter((t) => t.species !== "cipres");
  const cipresTrees = trees.filter((t) => t.species === "cipres");
  const floweringTrees = trees.filter((t) => t.species === "roble_sabana" || t.species === "poro");

  const canopyGeo = new THREE.DodecahedronGeometry(0.19, 1);
  const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02 });
  const canopyMesh = broadTrees.length > 0 ? new THREE.InstancedMesh(canopyGeo, canopyMat, broadTrees.length) : null;
  if (canopyMesh) canopyMesh.castShadow = true;

  const cipresGeo = new THREE.ConeGeometry(0.12, 0.42, 8);
  const cipresMat = new THREE.MeshStandardMaterial({ color: 0x1e5631, roughness: 0.88 });
  const cipresMesh = cipresTrees.length > 0 ? new THREE.InstancedMesh(cipresGeo, cipresMat, cipresTrees.length) : null;
  if (cipresMesh) cipresMesh.castShadow = true;

  // Blossom crown accents for Roble de Sabana (pink/white) and Poró (coral-orange)
  const blossomGeo = new THREE.DodecahedronGeometry(0.13, 0);
  const blossomMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  const blossomMesh = floweringTrees.length > 0 ? new THREE.InstancedMesh(blossomGeo, blossomMat, floweringTrees.length) : null;

  const tDummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  let bIdx = 0;
  let cIdx = 0;
  let fIdx = 0;

  trees.forEach((t, i) => {
    const s = t.scale * 0.9;
    const h = 0.34 * s;
    tDummy.position.set(t.x, t.y + h * 0.5, t.z);
    tDummy.rotation.set(0, rng() * Math.PI * 2, 0);
    tDummy.scale.set(s, s, s);
    tDummy.updateMatrix();
    trunkMesh.setMatrixAt(i, tDummy.matrix);

    if (t.species === "cipres" && cipresMesh) {
      tDummy.position.set(t.x, t.y + h * 0.95, t.z);
      tDummy.scale.set(s, s * 1.12, s);
      tDummy.updateMatrix();
      cipresMesh.setMatrixAt(cIdx++, tDummy.matrix);
    } else if (canopyMesh) {
      const widen = t.species === "ficus" ? 1.25 : 1.04;
      tDummy.position.set(t.x, t.y + h + 0.08 * s, t.z);
      tDummy.scale.set(s * widen, s * 0.78, s * widen);
      tDummy.updateMatrix();
      canopyMesh.setMatrixAt(bIdx, tDummy.matrix);

      if (t.species === "ficus") cTmp.setHex(0x23632e);
      else if (t.species === "roble_sabana") cTmp.setHex(0x3f8c46);
      else cTmp.setHex(0x357d3b);
      canopyMesh.setColorAt(bIdx, cTmp);
      bIdx++;

      if (blossomMesh && (t.species === "roble_sabana" || t.species === "poro")) {
        tDummy.position.set(t.x + 0.025 * s, t.y + h + 0.19 * s, t.z - 0.02 * s);
        tDummy.scale.set(s * 1.12, s * 0.68, s * 1.12);
        tDummy.updateMatrix();
        blossomMesh.setMatrixAt(fIdx, tDummy.matrix);
        // Roble de Sabana: vibrant pink/white blossoms; Poró: bright coral-red blossoms
        cTmp.setHex(t.species === "roble_sabana" ? (rng() > 0.25 ? 0xf472b6 : 0xfce7f3) : 0xf97316);
        blossomMesh.setColorAt(fIdx, cTmp);
        fIdx++;
      }
    }
  });

  trunkMesh.instanceMatrix.needsUpdate = true;
  if (canopyMesh) {
    canopyMesh.instanceMatrix.needsUpdate = true;
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
  }
  if (cipresMesh) cipresMesh.instanceMatrix.needsUpdate = true;
  if (blossomMesh) {
    blossomMesh.instanceMatrix.needsUpdate = true;
    if (blossomMesh.instanceColor) blossomMesh.instanceColor.needsUpdate = true;
  }

  scene.add(trunkMesh);
  if (canopyMesh) scene.add(canopyMesh);
  if (cipresMesh) scene.add(cipresMesh);
  if (blossomMesh) scene.add(blossomMesh);
}

// --- PROCEDURAL COSTA RICAN BARRIO (DENSE ROW-HOUSES, 2-STORY, GARDENS, PULPERÍAS, SODAS & FLORISTERÍAS) ---
function createSeededRng(seed = 102026) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function isNearRoad(wx, wz, radius = 0.55) {
  const { gx, gz } = worldToNavGrid(wx, wz);
  const rCells = Math.max(1, Math.round((radius / mapSize.x) * NAV_RES));
  for (let dz = -rCells; dz <= rCells; dz += 2) {
    for (let dx = -rCells; dx <= rCells; dx += 2) {
      const nx = gx + dx;
      const nz = gz + dz;
      if (nx >= 0 && nx < NAV_RES && nz >= 0 && nz < NAV_RES) {
        if (roadGrid[nz * NAV_RES + nx] === 1) return true;
      }
    }
  }
  return false;
}

function isLotClearForBuilding(wx, wz, halfW, halfD, roadMargin = 0.2, obstMargin = 0.03) {
  const minX = mapCenter.x - mapSize.x * 0.5;
  const minZ = mapCenter.z - mapSize.z * 0.5;
  const scaleX = (NAV_RES - 1) / mapSize.x;
  const scaleZ = (NAV_RES - 1) / mapSize.z;

  // Check tight footprint against existing obstacles & parks
  const ogx0 = Math.max(0, Math.floor((wx - halfW - obstMargin - minX) * scaleX));
  const ogx1 = Math.min(NAV_RES - 1, Math.ceil((wx + halfW + obstMargin - minX) * scaleX));
  const ogz0 = Math.max(0, Math.floor((wz - halfD - obstMargin - minZ) * scaleZ));
  const ogz1 = Math.min(NAV_RES - 1, Math.ceil((wz + halfD + obstMargin - minZ) * scaleZ));

  for (let gz = ogz0; gz <= ogz1; gz++) {
    for (let gx = ogx0; gx <= ogx1; gx++) {
      const idx = gz * NAV_RES + gx;
      if (obstacleGrid[idx] === 1 || parkGrid[idx] === 1) return false;
    }
  }

  // Keep clean walkable sidewalk margin next to streets/roads
  const rgx0 = Math.max(0, Math.floor((wx - halfW - roadMargin - minX) * scaleX));
  const rgx1 = Math.min(NAV_RES - 1, Math.ceil((wx + halfW + roadMargin - minX) * scaleX));
  const rgz0 = Math.max(0, Math.floor((wz - halfD - roadMargin - minZ) * scaleZ));
  const rgz1 = Math.min(NAV_RES - 1, Math.ceil((wz + halfD + roadMargin - minZ) * scaleZ));

  for (let gz = rgz0; gz <= rgz1; gz++) {
    for (let gx = rgx0; gx <= rgx1; gx++) {
      if (roadGrid[gz * NAV_RES + gx] === 1) return false;
    }
  }
  return true;
}

function stampBuildingObstacle(wx, wz, halfW, halfD) {
  const minX = mapCenter.x - mapSize.x * 0.5;
  const minZ = mapCenter.z - mapSize.z * 0.5;
  const scaleX = (NAV_RES - 1) / mapSize.x;
  const scaleZ = (NAV_RES - 1) / mapSize.z;

  const gx0 = Math.max(0, Math.floor((wx - halfW - minX) * scaleX));
  const gx1 = Math.min(NAV_RES - 1, Math.ceil((wx + halfW - minX) * scaleX));
  const gz0 = Math.max(0, Math.floor((wz - halfD - minZ) * scaleZ));
  const gz1 = Math.min(NAV_RES - 1, Math.ceil((wz + halfD - minZ) * scaleZ));

  for (let gz = gz0; gz <= gz1; gz++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      obstacleGrid[gz * NAV_RES + gx] = 1;
    }
  }
}

function createWallPlasterTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");

  // Warm near-white base so InstancedMesh instanceColor tints walls cleanly
  ctx.fillStyle = "#f4f3ef";
  ctx.fillRect(0, 0, 128, 128);

  // Subtle Costa Rican stucco / repello plaster grain
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const n = ((x * 37 + y * 91) ^ (x * 13)) & 15;
      if (n < 4) {
        ctx.fillStyle = "rgba(0,0,0,0.03)";
        ctx.fillRect(x, y, 2, 2);
      } else if (n > 13) {
        ctx.fillStyle = "rgba(255,255,255,0.04)";
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  // Subtle shadow band right below the roof eaves (top 8%)
  const topGrad = ctx.createLinearGradient(0, 0, 0, 12);
  topGrad.addColorStop(0, "rgba(20, 20, 25, 0.16)");
  topGrad.addColorStop(1, "rgba(20, 20, 25, 0)");
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, 128, 12);

  // Concrete bottom plinth (zócalo) along bottom 16% of wall
  ctx.fillStyle = "#d5d3cd";
  ctx.fillRect(0, 108, 128, 20);
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  ctx.fillRect(0, 107, 128, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createRoofCorrugatedTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#eeeeee";
  ctx.fillRect(0, 0, 128, 128);

  // Corrugated zinc / tile ribs running down the roof slope
  for (let x = 0; x < 128; x += 8) {
    ctx.fillStyle = "rgba(0,0,0,0.13)";
    ctx.fillRect(x, 0, 2, 128);
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    ctx.fillRect(x + 2, 0, 2, 128);
  }
  // Subtle horizontal sheet/tile overlap lines
  for (let y = 0; y < 128; y += 24) {
    ctx.fillStyle = "rgba(0,0,0,0.08)";
    ctx.fillRect(0, y, 128, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createGarageDoorTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#e8ecf0";
  ctx.fillRect(0, 0, 64, 64);

  // Horizontal rolling-shutter / sectional garage door slats
  for (let y = 0; y < 64; y += 8) {
    ctx.fillStyle = "rgba(30, 41, 59, 0.22)";
    ctx.fillRect(0, y, 64, 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.32)";
    ctx.fillRect(0, y + 2, 64, 1);
  }
  // Subtle recessed handle near bottom center
  ctx.fillStyle = "rgba(30, 41, 59, 0.45)";
  ctx.fillRect(26, 48, 12, 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGableRoofGeometry() {
  const hw = 0.535;
  const hd = 0.535;
  const positions = [];
  const uvs = [];
  const pushTri = (a, b, c, ua, ub, uc) => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
  };
  const pushQuad = (a, b, c, d) => {
    pushTri(a, b, c, [0, 0], [1, 0], [1, 1]);
    pushTri(a, c, d, [0, 0], [1, 1], [0, 1]);
  };

  // Front slope (+Z)
  pushQuad([-hw, 0, hd], [hw, 0, hd], [hw, 1, 0], [-hw, 1, 0]);
  // Back slope (-Z)
  pushQuad([hw, 0, -hd], [-hw, 0, -hd], [-hw, 1, 0], [hw, 1, 0]);
  // Right gable (+X)
  pushTri([hw, 0, hd], [hw, 0, -hd], [hw, 1, 0], [0, 0], [1, 0], [0.5, 1]);
  // Left gable (-X)
  pushTri([-hw, 0, -hd], [-hw, 0, hd], [-hw, 1, 0], [0, 0], [1, 0], [0.5, 1]);
  // Bottom cap (-Y)
  pushQuad([-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function createShedRoofGeometry() {
  const hw = 0.535;
  const hd = 0.535;
  const fH = 0.24;
  const bH = 1.0;
  const positions = [];
  const uvs = [];
  const pushTri = (a, b, c, ua, ub, uc) => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
  };
  const pushQuad = (a, b, c, d) => {
    pushTri(a, b, c, [0, 0], [1, 0], [1, 1]);
    pushTri(a, c, d, [0, 0], [1, 1], [0, 1]);
  };

  // Sloped top facing street (+Z is lower, -Z is higher)
  pushQuad([-hw, fH, hd], [hw, fH, hd], [hw, bH, -hd], [-hw, bH, -hd]);
  // Front fascia (+Z)
  pushQuad([-hw, 0, hd], [hw, 0, hd], [hw, fH, hd], [-hw, fH, hd]);
  // Back fascia (-Z)
  pushQuad([hw, 0, -hd], [-hw, 0, -hd], [-hw, bH, -hd], [hw, bH, -hd]);
  // Right side (+X)
  pushQuad([hw, 0, hd], [hw, 0, -hd], [hw, bH, -hd], [hw, fH, hd]);
  // Left side (-X)
  pushQuad([-hw, 0, -hd], [-hw, 0, hd], [-hw, fH, hd], [-hw, bH, -hd]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function createHipRoofGeometry() {
  const hw = 0.535;
  const hd = 0.535;
  const rw = 0.24;
  const positions = [];
  const uvs = [];
  const pushTri = (a, b, c, ua, ub, uc) => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
  };
  const pushQuad = (a, b, c, d) => {
    pushTri(a, b, c, [0, 0], [1, 0], [1, 1]);
    pushTri(a, c, d, [0, 0], [1, 1], [0, 1]);
  };

  // Front trapezoid (+Z)
  pushQuad([-hw, 0, hd], [hw, 0, hd], [rw, 1, 0], [-rw, 1, 0]);
  // Back trapezoid (-Z)
  pushQuad([hw, 0, -hd], [-hw, 0, -hd], [-rw, 1, 0], [rw, 1, 0]);
  // Right triangle (+X)
  pushTri([hw, 0, hd], [hw, 0, -hd], [rw, 1, 0], [0, 0], [1, 0], [0.5, 1]);
  // Left triangle (-X)
  pushTri([-hw, 0, -hd], [-hw, 0, hd], [-rw, 1, 0], [0, 0], [1, 0], [0.5, 1]);
  // Bottom cap (-Y)
  pushQuad([-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function populateNeighborhoodBuildings() {
  const rng = createSeededRng(42010);
  const buildings = [];
  const gapPatios = [];

  // Align urban lot grid to the exact El Bosque street angle (~13.2 deg)
  const STREET_ANGLE = 0.23;
  const cosA = Math.cos(STREET_ANGLE);
  const sinA = Math.sin(STREET_ANGLE);
  const step = 0.44;
  const maxR = mapRadius * 0.965;

  // Snapshot original terrain obstacles so adjacent houses don't block each other during placement
  const origObstacles = new Uint8Array(obstacleGrid);

  function gridToWorld(u, v) {
    return {
      x: mapCenter.x + u * cosA - v * sinA,
      z: mapCenter.z + u * sinA + v * cosA,
    };
  }

  function isPointFreeForExpand(px, pz) {
    if (Math.hypot(px - mapCenter.x, pz - mapCenter.z) > maxR) return false;
    if (isInAnyPark(px, pz) || isOnBoulevard(px, pz, 0.96) || isInMiniPlanche(px, pz, 0.35)) return false;
    if (isNearRoad(px, pz, 0.075)) return false;
    const { gx, gz } = worldToNavGrid(px, pz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
    const idx = gz * NAV_RES + gx;
    return origObstacles[idx] === 0 && parkGrid[idx] === 0 && roadGrid[idx] === 0;
  }

  function isRotatedLotClear(wx, wz, halfW, halfD, roadMargin = 0.065) {
    const testOffsets = [
      [0, 0],
      [halfW, 0], [-halfW, 0], [0, halfD], [0, -halfD],
      [halfW, halfD], [-halfW, halfD], [halfW, -halfD], [-halfW, -halfD],
    ];
    for (let i = 0; i < testOffsets.length; i++) {
      const lu = testOffsets[i][0];
      const lv = testOffsets[i][1];
      const px = wx + lu * cosA - lv * sinA;
      const pz = wz + lu * sinA + lv * cosA;
      const { gx, gz } = worldToNavGrid(px, pz);
      if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
      const idx = gz * NAV_RES + gx;
      if (origObstacles[idx] === 1 || parkGrid[idx] === 1 || roadGrid[idx] === 1) return false;
    }

    if (roadMargin > 0) {
      const mW = halfW + roadMargin;
      const mD = halfD + roadMargin;
      const edgePts = [
        [mW, 0], [-mW, 0], [0, mD], [0, -mD],
        [mW, mD], [-mW, mD], [mW, -mD], [-mW, -mD],
      ];
      for (let i = 0; i < edgePts.length; i++) {
        const lu = edgePts[i][0];
        const lv = edgePts[i][1];
        const px = wx + lu * cosA - lv * sinA;
        const pz = wz + lu * sinA + lv * cosA;
        const { gx, gz } = worldToNavGrid(px, pz);
        if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
        if (roadGrid[gz * NAV_RES + gx] === 1) return false;
      }
    }
    return true;
  }

  // Cast rays in all 4 street-aligned directions to orient each house's facade toward the nearest street
  function detectStreetFacing(wx, wz) {
    const dirs = [
      { name: "+V", du: 0, dv: 1, rotY: -STREET_ANGLE, axisU: false },
      { name: "-V", du: 0, dv: -1, rotY: -STREET_ANGLE + Math.PI, axisU: false },
      { name: "+U", du: 1, dv: 0, rotY: -STREET_ANGLE + Math.PI * 0.5, axisU: true },
      { name: "-U", du: -1, dv: 0, rotY: -STREET_ANGLE - Math.PI * 0.5, axisU: true },
    ];
    let bestU = 99;
    let bestV = 99;
    let bestDir = dirs[0];
    let bestDist = 99;

    for (const d of dirs) {
      let hitDist = 99;
      for (let dist = 0.22; dist <= 2.6; dist += 0.12) {
        const lu = d.du * dist;
        const lv = d.dv * dist;
        const px = wx + lu * cosA - lv * sinA;
        const pz = wz + lu * sinA + lv * cosA;
        const { gx, gz } = worldToNavGrid(px, pz);
        if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) break;
        if (roadGrid[gz * NAV_RES + gx] === 1) {
          hitDist = dist;
          break;
        }
      }
      if (d.axisU) bestU = Math.min(bestU, hitDist);
      else bestV = Math.min(bestV, hitDist);
      if (hitDist < bestDist) {
        bestDist = hitDist;
        bestDir = d;
      }
    }

    return {
      frontDir: bestDir.name,
      facingRotY: bestDir.rotY,
      axisU: bestDir.axisU,
      distToRoad: bestDist,
      isCorner: bestU < 1.15 && bestV < 1.15,
    };
  }

  function measureEdgeStretch(wx, wz, dirU, dirV, startDist, maxExtra = 0.38) {
    let extra = 0;
    const inc = 0.04;
    while (extra + inc <= maxExtra) {
      const dist = startDist + extra + inc;
      let ok = true;
      for (const perp of [-0.14, 0, 0.14]) {
        const lu = dirU * dist - dirV * perp;
        const lv = dirV * dist + dirU * perp;
        const px = wx + lu * cosA - lv * sinA;
        const pz = wz + lu * sinA + lv * cosA;
        if (!isPointFreeForExpand(px, pz)) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
      extra += inc;
    }
    return extra;
  }

  function stampRotatedBuilding(wx, wz, halfW, halfD) {
    const steps = 4;
    for (let su = -steps; su <= steps; su++) {
      for (let sv = -steps; sv <= steps; sv++) {
        const lu = (su / steps) * halfW;
        const lv = (sv / steps) * halfD;
        const px = wx + lu * cosA - lv * sinA;
        const pz = wz + lu * sinA + lv * cosA;
        const { gx, gz } = worldToNavGrid(px, pz);
        if (gx >= 0 && gx < NAV_RES && gz >= 0 && gz < NAV_RES) {
          obstacleGrid[gz * NAV_RES + gx] = 1;
        }
      }
    }
  }

  const zoneKeepout = ZONES.map((z) => ({
    x: mapCenter.x + z.posRatio.x * mapSize.x,
    z: mapCenter.z + z.posRatio.z * mapSize.z,
  }));

  function isNearZoneKeepout(wx, wz, pad = 0.56) {
    for (let i = 0; i < zoneKeepout.length; i++) {
      if (Math.hypot(wx - zoneKeepout[i].x, wz - zoneKeepout[i].z) < pad) return true;
    }
    return false;
  }

  // Pass 1: Collect valid candidate grid cells aligned to El Bosque streets
  const validCells = new Map();
  const spanCount = Math.ceil((maxR * 1.15) / step);

  for (let iu = -spanCount; iu <= spanCount; iu++) {
    for (let iv = -spanCount; iv <= spanCount; iv++) {
      const { x: wx, z: wz } = gridToWorld(iu * step, iv * step);
      if (Math.hypot(wx - mapCenter.x, wz - mapCenter.z) > maxR) continue;
      if (isInAnyPark(wx, wz) || isOnBoulevard(wx, wz, 0.94) || isInMiniPlanche(wx, wz, 0.35)) continue;
      if (isNearZoneKeepout(wx, wz, 0.56)) continue;
      if (!isRotatedLotClear(wx, wz, 0.18, 0.18, 0.065)) continue;

      const facing = detectStreetFacing(wx, wz);
      validCells.set(`${iu},${iv}`, { iu, iv, x: wx, z: wz, facing, claimed: false });
    }
  }

  // Pass 2 (Option A1): Merge adjacent cells into varied lot sizes (2x2, 2x1, 1x2, 1x1)
  const occupiedSlots = new Map();

  for (const [, cell] of validCells) {
    if (cell.claimed) continue;
    const { iu, iv } = cell;
    const kR = `${iu + 1},${iv}`;
    const kD = `${iu},${iv + 1}`;
    const kRD = `${iu + 1},${iv + 1}`;
    const cR = validCells.get(kR);
    const cD = validCells.get(kD);
    const cRD = validCells.get(kRD);

    let spanU = 1;
    let spanV = 1;
    const mergeRoll = rng();

    if (
      mergeRoll < 0.075 &&
      cR && !cR.claimed &&
      cD && !cD.claimed &&
      cRD && !cRD.claimed
    ) {
      spanU = 2;
      spanV = 2;
    } else if (mergeRoll < 0.24 && cR && !cR.claimed && cR.facing.frontDir === cell.facing.frontDir) {
      spanU = 2;
      spanV = 1;
    } else if (mergeRoll < 0.38 && cD && !cD.claimed && cD.facing.frontDir === cell.facing.frontDir) {
      spanU = 1;
      spanV = 2;
    }

    // Claim cells belonging to this lot
    const cellsInLot = [];
    for (let du = 0; du < spanU; du++) {
      for (let dv = 0; dv < spanV; dv++) {
        const c = validCells.get(`${iu + du},${iv + dv}`);
        if (c) {
          c.claimed = true;
          cellsInLot.push(c);
        }
      }
    }

    // Center of merged lot
    const centerU = (iu + (spanU - 1) * 0.5) * step;
    const centerV = (iv + (spanV - 1) * 0.5) * step;
    const { x: wx, z: wz } = gridToWorld(centerU, centerV);
    const facing = detectStreetFacing(wx, wz);
    const nearStreet = facing.distToRoad < 0.95;
    const isMerged = spanU > 1 || spanV > 1;
    const isBigBlock = spanU === 2 && spanV === 2;

    // Assign one of 6 distinct Costa Rican archetypes (calibrated to real El Bosque satellite photo:
    // predominantly 1-2 story pitched-roof houses, very few tall apartment blocks!)
    const roll = rng();
    let type = "casa_clasica";
    let shopKind = null;
    if ((isBigBlock && roll > 0.55) || (isMerged && nearStreet && roll > 0.92)) {
      type = "apartamentos";
    } else if ((facing.isCorner && roll > 0.35) || (nearStreet && roll > 0.86)) {
      type = "comercio";
      const sRoll = rng();
      if (sRoll < 0.34) shopKind = "pulperia";
      else if (sRoll < 0.62) shopKind = "soda";
      else if (sRoll < 0.82) shopKind = "panaderia";
      else shopKind = "floristeria";
    } else if (nearStreet && roll < 0.27) {
      type = "casa_jardin";
    } else if (nearStreet && roll < 0.44) {
      type = "casa_cochera";
    } else if (roll > 0.72) {
      type = "casa_dos_pisos";
    } else if (!nearStreet && roll < 0.24) {
      type = "casa_jardin";
    } else {
      type = "casa_clasica";
    }

    // Base lot footprint in (U, V) space (slight 0.015 overlap seals wall-to-wall seams)
    const lotW_U = spanU * step + 0.015;
    const lotD_V = spanV * step + 0.015;

    let h = 0.28 + rng() * 0.11;
    if (type === "apartamentos") h = 0.66 + rng() * 0.24;
    else if (type === "casa_dos_pisos") h = 0.50 + rng() * 0.14;
    else if (type === "comercio") h = 0.34 + rng() * 0.10;
    else if (type === "casa_cochera") h = 0.29 + rng() * 0.08;
    else if (type === "casa_jardin") h = 0.27 + rng() * 0.09;

    const roofRoll = rng();
    let roofStyle = "gable";
    if (type === "apartamentos" || type === "comercio") {
      roofStyle = "flat_parapet";
    } else if (type === "casa_dos_pisos") {
      roofStyle = roofRoll < 0.55 ? "shed" : "gable";
    } else if (roofRoll < 0.42) {
      roofStyle = "gable";
    } else if (roofRoll < 0.76) {
      roofStyle = "shed";
    } else {
      roofStyle = "hip";
    }

    // Keep house & storefront foundations flush with raised gray sidewalks (never sunken behind curbs!)
    const baseY = Math.max(getWalkableGroundY(wx, wz), 1.135);
    const bObj = {
      iu,
      iv,
      spanU,
      spanV,
      x: wx,
      y: baseY,
      z: wz,
      lotU: lotW_U,
      lotV: lotD_V,
      h,
      type,
      shopKind,
      roofStyle,
      facing,
      facingRotY: facing.facingRotY,
      hasGarden: type === "casa_jardin" || shopKind === "floristeria",
      hasCarport: type === "casa_cochera",
      carportPos: null,
      seed: rng(),
      seed2: rng(),
    };

    buildings.push(bObj);
    for (let du = 0; du < spanU; du++) {
      for (let dv = 0; dv < spanV; dv++) {
        occupiedSlots.set(`${iu + du},${iv + dv}`, bObj);
      }
    }
  }

  // Pass 3: Stretch outer-edge lots flush to sidewalks/curbs so no dead border strips remain
  buildings.forEach((b) => {
    let freePosU = true;
    let freeNegU = true;
    for (let dv = 0; dv < b.spanV; dv++) {
      if (occupiedSlots.has(`${b.iu + b.spanU},${b.iv + dv}`)) freePosU = false;
      if (occupiedSlots.has(`${b.iu - 1},${b.iv + dv}`)) freeNegU = false;
    }
    let freePosV = true;
    let freeNegV = true;
    for (let du = 0; du < b.spanU; du++) {
      if (occupiedSlots.has(`${b.iu + du},${b.iv + b.spanV}`)) freePosV = false;
      if (occupiedSlots.has(`${b.iu + du},${b.iv - 1}`)) freeNegV = false;
    }

    const extPosU = freePosU ? measureEdgeStretch(b.x, b.z, 1, 0, b.lotU * 0.5, 0.36) : 0;
    const extNegU = freeNegU ? measureEdgeStretch(b.x, b.z, -1, 0, b.lotU * 0.5, 0.36) : 0;
    const extPosV = freePosV ? measureEdgeStretch(b.x, b.z, 0, 1, b.lotV * 0.5, 0.36) : 0;
    const extNegV = freeNegV ? measureEdgeStretch(b.x, b.z, 0, -1, b.lotV * 0.5, 0.36) : 0;

    const shiftU = (extPosU - extNegU) * 0.5;
    const shiftV = (extPosV - extNegV) * 0.5;
    b.x += shiftU * cosA - shiftV * sinA;
    b.z += shiftU * sinA + shiftV * cosA;
    b.lotU += extPosU + extNegU;
    b.lotV += extPosV + extNegV;

    // Oriented local width (along street) & depth (front-to-back toward street +Z)
    b.fw = b.facing.axisU ? b.lotV : b.lotU;
    b.fd = b.facing.axisU ? b.lotU : b.lotV;

    stampRotatedBuilding(b.x, b.z, b.lotU * 0.48, b.lotV * 0.48);
  });

  // Pass 4 (Option A1): Fill leftover interior/corner gaps with walled patios, tapias & pocket green lots
  for (let iu = -spanCount; iu <= spanCount; iu++) {
    for (let iv = -spanCount; iv <= spanCount; iv++) {
      if (occupiedSlots.has(`${iu},${iv}`)) continue;
      // Only fill gaps that touch at least one existing building
      const hasNeighbor =
        occupiedSlots.has(`${iu + 1},${iv}`) ||
        occupiedSlots.has(`${iu - 1},${iv}`) ||
        occupiedSlots.has(`${iu},${iv + 1}`) ||
        occupiedSlots.has(`${iu},${iv - 1}`);
      if (!hasNeighbor) continue;

      const { x: wx, z: wz } = gridToWorld(iu * step, iv * step);
      if (Math.hypot(wx - mapCenter.x, wz - mapCenter.z) > maxR) continue;
      if (isInAnyPark(wx, wz) || isOnBoulevard(wx, wz, 0.94) || isInMiniPlanche(wx, wz, 0.35)) continue;
      if (isNearZoneKeepout(wx, wz, 0.56)) continue;

      const { gx, gz } = worldToNavGrid(wx, wz);
      if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) continue;
      const idx = gz * NAV_RES + gx;
      if (origObstacles[idx] === 1 || parkGrid[idx] === 1 || roadGrid[idx] === 1) continue;
      if (isNearRoad(wx, wz, 0.08)) continue;

      const baseY = Math.max(getWalkableGroundY(wx, wz), 1.13);
      gapPatios.push({
        x: wx,
        y: baseY,
        z: wz,
        w: step * 0.98,
        d: step * 0.98,
        rotY: -STREET_ANGLE,
        isGreen: rng() < 0.62,
        hasTree: rng() < 0.55,
        seed: rng(),
      });
    }
  }

  if (buildings.length === 0) return;

  // Save metadata for Phase 2 (doors/windows) & Phase 3 (parked cars in cocheras)
  neighborhoodBuildings = buildings;

  // Color palettes calibrated to real El Bosque (San Francisco de Dos Ríos) — varied Costa Rican facades!
  const houseWalls = [
    0xf6efe4, // warm cream
    0xf5e5b8, // pastel yellow
    0xf0d5c0, // soft peach terracotta
    0xdbe9f2, // sky pastel blue
    0xd8e9d9, // mint sage
    0xebd9c0, // warm sand
    0xf4e0d8, // dusty rose cream
    0xf8f3eb, // bright stucco white
    0xe6e1ee, // soft lavender gray
    0xf2e4c9, // butter beige
  ];
  const twoStoryWalls = [0xefe8dd, 0xf3e4c6, 0xdde8f0, 0xf1d9cc, 0xdce9df, 0xebe4d8];
  const twoStoryUpperWalls = [0xf8f4ec, 0xf4e8d2, 0xe8eff5, 0xf5e5db, 0xe6efe8];
  const aptWalls = [0xeee8df, 0xe4e9ef, 0xf0e5d6, 0xe4ede8];
  // Authentic El Bosque roofscape: terracotta/red-orange clay, rust-red, weathered light zinc, cacao brown & green zinc
  const roofPalette = [0xc45638, 0xb8482f, 0xd06542, 0x9b302a, 0xcbd1d7, 0xb7c0c8, 0x7c5338, 0x2f6b4f, 0xb97a3d];
  const flatRoofColors = [0x9ca3ab, 0x8e8982, 0x858e96];
  const tapiaColors = [0xe8e2d6, 0xddd6c7, 0xece7dc];
  const shrubColors = [0x2e7d32, 0x3b8c42, 0x43a047, 0x2a6f3d];
  const flowerColors = [0xe11d48, 0xf59e0b, 0xec4899, 0xf97316, 0xa855f7];
  const doorColors = [0x6b3e26, 0x5c3317, 0x2b4c6f, 0x7c2d12, 0x2f5a44, 0x475569, 0x8a4b2a];
  const windowGlassColors = [0x1e3a5f, 0x234569, 0x274c72, 0x1b3454];
  const windowFrameColors = [0xf8fafc, 0xf1f5f9, 0x334155, 0x57534e, 0x78350f];
  const garageColors = [0xe2e8f0, 0xcbd5e1, 0xd9d2c5, 0x94a3b8, 0x64748b];

  // Collect instanced element descriptors so every archetype renders in minimal draw calls
  const wallBoxes = [];       // { x, y, z, sx, sy, sz, rotY, color }
  const gableRoofs = [];      // { x, y, z, sx, sy, sz, rotY, color }
  const shedRoofs = [];       // { x, y, z, sx, sy, sz, rotY, color }
  const hipRoofs = [];        // { x, y, z, sx, sy, sz, rotY, color }
  const flatSlabs = [];       // { x, y, z, sx, sy, sz, rotY, color }
  const trimBoxes = [];       // { x, y, z, sx, sy, sz, rotY, color } (parapets, bands, pillars, signboards, tapias)
  const awningBoxes = [];     // { x, y, z, sx, sy, sz, rotY, color }
  const groundPads = [];      // { x, y, z, sx, sy, sz, rotY, color } (lawns, driveways, walkways, patios)
  const foliageSpheres = [];  // { x, y, z, sx, sy, sz, rotY, color } (garden shrubs, flowers, backyard trees)
  // Phase 2: 3D instanced doors, framed windows, garage doors & storefronts (Option C1 Hybrid)
  const windowFrames = [];    // { x, y, z, sx, sy, sz, rotY, color }
  const windowGlass = [];     // { x, y, z, sx, sy, sz, rotY, color }
  const doorBoxes = [];       // { x, y, z, sx, sy, sz, rotY, color }
  const garageDoorBoxes = []; // { x, y, z, sx, sy, sz, rotY, color }

  // Helper to convert local (lx, lz) in building's street-facing space into world (wx, wz)
  function localToWorld(b, lx, lz) {
    const c = Math.cos(b.facingRotY);
    const s = Math.sin(b.facingRotY);
    return {
      x: b.x + lx * c + lz * s,
      z: b.z - lx * s + lz * c,
    };
  }

  function pushRoof(b, cx, cz, baseY, sx, sz, roofH, style, color) {
    if (style === "gable") {
      gableRoofs.push({ x: cx, y: baseY, z: cz, sx, sy: roofH, sz, rotY: b.facingRotY, color });
    } else if (style === "shed") {
      shedRoofs.push({ x: cx, y: baseY, z: cz, sx, sy: roofH, sz, rotY: b.facingRotY, color });
    } else if (style === "hip") {
      hipRoofs.push({ x: cx, y: baseY, z: cz, sx, sy: roofH, sz, rotY: b.facingRotY, color });
    } else {
      flatSlabs.push({ x: cx, y: baseY + 0.02, z: cz, sx: sx * 1.03, sy: 0.04, sz: sz * 1.03, rotY: b.facingRotY, color });
    }
  }

  // Push a 3D framed window flush on a facade (localZ is the outer wall face; dirSign = +1 front, -1 back)
  function pushWindow(b, lx, ly, localZ, w, h, dirSign = 1, frameColor = 0xf8fafc, glassColor = 0x1e3a5f) {
    const fPos = localToWorld(b, lx, localZ + dirSign * 0.008);
    const gPos = localToWorld(b, lx, localZ + dirSign * 0.013);
    windowFrames.push({ x: fPos.x, y: ly, z: fPos.z, sx: w + 0.018, sy: h + 0.018, sz: 0.014, rotY: b.facingRotY, color: frameColor });
    windowGlass.push({ x: gPos.x, y: ly, z: gPos.z, sx: w, sy: h, sz: 0.010, rotY: b.facingRotY, color: glassColor });
  }

  // Push a 3D framed window on a side wall (localX is side wall face; sideSign = +1 right, -1 left)
  function pushSideWindow(b, localX, ly, lz, w, h, sideSign = 1, frameColor = 0xf8fafc, glassColor = 0x1e3a5f) {
    const fPos = localToWorld(b, localX + sideSign * 0.008, lz);
    const gPos = localToWorld(b, localX + sideSign * 0.013, lz);
    const rot = b.facingRotY + Math.PI * 0.5;
    windowFrames.push({ x: fPos.x, y: ly, z: fPos.z, sx: w + 0.016, sy: h + 0.016, sz: 0.014, rotY: rot, color: frameColor });
    windowGlass.push({ x: gPos.x, y: ly, z: gPos.z, sx: w, sy: h, sz: 0.010, rotY: rot, color: glassColor });
  }

  // Push a 3D entry door with clean frame & optional small entry awning (tejadillo)
  function pushDoor(b, lx, baseY, localZ, w, h, doorColor = 0x6b3e26, frameColor = 0xf1f5f9, withCanopy = false, canopyColor = 0x7c5338) {
    const fPos = localToWorld(b, lx, localZ + 0.007);
    const dPos = localToWorld(b, lx, localZ + 0.012);
    windowFrames.push({ x: fPos.x, y: baseY + h * 0.5, z: fPos.z, sx: w + 0.016, sy: h + 0.010, sz: 0.014, rotY: b.facingRotY, color: frameColor });
    doorBoxes.push({ x: dPos.x, y: baseY + h * 0.5, z: dPos.z, sx: w, sy: h, sz: 0.012, rotY: b.facingRotY, color: doorColor });
    if (withCanopy) {
      const cPos = localToWorld(b, lx, localZ + 0.032);
      trimBoxes.push({ x: cPos.x, y: baseY + h + 0.018, z: cPos.z, sx: w + 0.055, sy: 0.018, sz: 0.058, rotY: b.facingRotY, color: canopyColor });
    }
  }

  // Push a corrugated metallic garage door (portón de cochera)
  function pushGarageDoor(b, lx, baseY, localZ, w, h, color = 0xe2e8f0) {
    const gPos = localToWorld(b, lx, localZ + 0.010);
    garageDoorBoxes.push({ x: gPos.x, y: baseY + h * 0.5, z: gPos.z, sx: w, sy: h, sz: 0.016, rotY: b.facingRotY, color });
  }

  buildings.forEach((b) => {
    const wallColor =
      b.type === "apartamentos"
        ? aptWalls[Math.floor(b.seed * aptWalls.length)]
        : b.type === "casa_dos_pisos"
          ? twoStoryWalls[Math.floor(b.seed * twoStoryWalls.length)]
          : b.type === "comercio"
            ? b.shopKind === "pulperia"
              ? 0xfaf3e0
              : b.shopKind === "soda"
                ? 0xfef3c7
                : b.shopKind === "panaderia"
                  ? 0xfce7d6
                  : 0xecfdf5
            : houseWalls[Math.floor(b.seed * houseWalls.length)];

    const roofColor = roofPalette[Math.floor(b.seed2 * roofPalette.length)];
    const tapiaColor = tapiaColors[Math.floor(b.seed * tapiaColors.length)];
    const doorColor = doorColors[Math.floor(b.seed * doorColors.length)];
    const glassColor = windowGlassColors[Math.floor(b.seed2 * windowGlassColors.length)];
    const frameColor = windowFrameColors[Math.floor(b.seed * windowFrameColors.length)];
    const garageColor = garageColors[Math.floor(b.seed2 * garageColors.length)];

    if (b.type === "casa_clasica") {
      // 1-story Costa Rican house with pitched/sloped/hip roof + door & framed windows
      wallBoxes.push({ x: b.x, y: b.y + b.h * 0.5, z: b.z, sx: b.fw, sy: b.h, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      const roofH = b.roofStyle === "shed" ? 0.11 + b.seed * 0.04 : 0.13 + b.seed * 0.05;
      pushRoof(b, b.x, b.z, b.y + b.h, b.fw, b.fd, roofH, b.roofStyle, roofColor);

      const frontZ = b.fd * 0.5;
      const doorH = Math.min(0.145, b.h * 0.54);
      const winY = b.y + b.h * 0.54;
      const isWideWin = b.seed2 > 0.48;
      const winH = isWideWin ? Math.min(0.082, b.h * 0.30) : Math.min(0.105, b.h * 0.38);
      const hasCanopy = b.seed > 0.52;

      if (b.fw > 0.72) {
        // Wide merged classic house: centered door (some double-width) + 2 varied flanking windows
        pushDoor(b, 0, b.y, frontZ, b.seed2 > 0.65 ? 0.11 : 0.082, doorH, doorColor, frameColor, hasCanopy, roofColor);
        pushWindow(b, -b.fw * 0.28, winY, frontZ, isWideWin ? 0.15 : 0.10, winH, 1, frameColor, glassColor);
        pushWindow(b, b.fw * 0.28, winY, frontZ, isWideWin ? 0.15 : 0.10, winH, 1, frameColor, glassColor);
      } else {
        // Standard house: offset door + either 1 wide horizontal window or 2 slim vertical windows
        const doorSide = b.seed > 0.5 ? -1 : 1;
        pushDoor(b, doorSide * b.fw * 0.24, b.y, frontZ, 0.072, doorH, doorColor, frameColor, hasCanopy, roofColor);
        if (isWideWin) {
          pushWindow(b, -doorSide * b.fw * 0.17, winY, frontZ, Math.min(0.145, b.fw * 0.34), winH, 1, frameColor, glassColor);
        } else {
          const baseX = -doorSide * b.fw * 0.18;
          pushWindow(b, baseX - 0.036, winY, frontZ, 0.052, winH, 1, frameColor, glassColor);
          pushWindow(b, baseX + 0.036, winY, frontZ, 0.052, winH, 1, frameColor, glassColor);
        }
      }
      // Corner buildings get side windows on both exposed side walls so corners never look blank
      if (b.facing.isCorner && b.fd > 0.34) {
        const sWinW = Math.min(0.13, b.fd * 0.30);
        pushSideWindow(b, b.fw * 0.5, winY, 0, sWinW, winH, 1, frameColor, glassColor);
        pushSideWindow(b, -b.fw * 0.5, winY, 0, sWinW, winH, -1, frameColor, glassColor);
      }
    } else if (b.type === "casa_jardin") {
      // Set back from street with front lawn, low tapia/verja, walkway, door, windows & garden shrubs/flowers
      const gardenDepth = Math.min(b.fd * 0.34, 0.22);
      const houseDepth = Math.max(0.24, b.fd - gardenDepth);
      const houseOffZ = -gardenDepth * 0.5;
      const gardenOffZ = b.fd * 0.5 - gardenDepth * 0.5;
      const hPos = localToWorld(b, 0, houseOffZ);
      const gPos = localToWorld(b, 0, gardenOffZ);

      // House body + pitched roof
      wallBoxes.push({ x: hPos.x, y: b.y + b.h * 0.5, z: hPos.z, sx: b.fw, sy: b.h, sz: houseDepth, rotY: b.facingRotY, color: wallColor });
      pushRoof(b, hPos.x, hPos.z, b.y + b.h, b.fw, houseDepth, 0.12 + b.seed * 0.04, b.roofStyle, roofColor);

      // Centered front door (aligned to stone walkway!) + symmetric left & right windows
      const frontWallZ = houseOffZ + houseDepth * 0.5;
      const doorH = Math.min(0.14, b.h * 0.54);
      const winY = b.y + b.h * 0.54;
      const winH = Math.min(0.09, b.h * 0.34);
      pushDoor(b, 0, b.y, frontWallZ, 0.074, doorH, doorColor, frameColor);
      if (b.fw > 0.42) {
        const winW = Math.min(0.115, b.fw * 0.22);
        pushWindow(b, -b.fw * 0.29, winY, frontWallZ, winW, winH, 1, frameColor, glassColor);
        pushWindow(b, b.fw * 0.29, winY, frontWallZ, winW, winH, 1, frameColor, glassColor);
      }

      // Front grass lawn pad
      groundPads.push({ x: gPos.x, y: b.y + 0.012, z: gPos.z, sx: b.fw * 0.98, sy: 0.024, sz: gardenDepth, rotY: b.facingRotY, color: 0x4b9b47 });
      // Stone walkway from street gate to front door
      groundPads.push({ x: gPos.x, y: b.y + 0.018, z: gPos.z, sx: Math.min(0.11, b.fw * 0.22), sy: 0.026, sz: gardenDepth * 0.96, rotY: b.facingRotY, color: 0xd6d3cd });

      // Low front perimeter tapia/verja (left & right of pedestrian gate)
      const wallZ = b.fd * 0.5 - 0.02;
      const segW = b.fw * 0.34;
      const lWall = localToWorld(b, -b.fw * 0.5 + segW * 0.5, wallZ);
      const rWall = localToWorld(b, b.fw * 0.5 - segW * 0.5, wallZ);
      trimBoxes.push({ x: lWall.x, y: b.y + 0.05, z: lWall.z, sx: segW, sy: 0.10, sz: 0.032, rotY: b.facingRotY, color: tapiaColor });
      trimBoxes.push({ x: rWall.x, y: b.y + 0.05, z: rWall.z, sx: segW, sy: 0.10, sz: 0.032, rotY: b.facingRotY, color: tapiaColor });

      // Front garden shrubs, flowers & occasional small ornamental yard tree on wider lots
      const shL = localToWorld(b, -b.fw * 0.31, gardenOffZ);
      const shR = localToWorld(b, b.fw * 0.31, gardenOffZ);
      const isWideYard = b.fw > 0.68;
      foliageSpheres.push({
        x: shL.x,
        y: b.y + (isWideYard ? 0.11 : 0.065),
        z: shL.z,
        sx: isWideYard ? 0.145 : 0.095,
        sy: isWideYard ? 0.155 : 0.085,
        sz: isWideYard ? 0.145 : 0.095,
        rotY: 0,
        color: shrubColors[Math.floor(b.seed * shrubColors.length)],
      });
      foliageSpheres.push({
        x: shR.x,
        y: b.y + 0.06,
        z: shR.z,
        sx: 0.09,
        sy: 0.075,
        sz: 0.09,
        rotY: 0,
        color: b.seed2 > 0.40 ? flowerColors[Math.floor(b.seed2 * flowerColors.length)] : shrubColors[0],
      });
    } else if (b.type === "casa_cochera") {
      // House with covered front carport / cochera, metallic garage door, entry door & window
      const carDepth = Math.min(b.fd * 0.38, 0.24);
      const houseDepth = Math.max(0.24, b.fd - carDepth);
      const houseOffZ = -carDepth * 0.5;
      const carOffZ = b.fd * 0.5 - carDepth * 0.5;
      const hPos = localToWorld(b, 0, houseOffZ);
      const cPos = localToWorld(b, 0, carOffZ);
      b.carportPos = { x: cPos.x, y: b.y + 0.02, z: cPos.z, w: b.fw * 0.62, d: carDepth };

      // Main house body + roof
      wallBoxes.push({ x: hPos.x, y: b.y + b.h * 0.5, z: hPos.z, sx: b.fw, sy: b.h, sz: houseDepth, rotY: b.facingRotY, color: wallColor });
      pushRoof(b, hPos.x, hPos.z, b.y + b.h, b.fw, houseDepth, 0.12, b.roofStyle, roofColor);

      // Concrete driveway slab
      groundPads.push({ x: cPos.x, y: b.y + 0.014, z: cPos.z, sx: b.fw * 0.96, sy: 0.026, sz: carDepth, rotY: b.facingRotY, color: 0xcbd0d6 });

      // Covered carport overhang roof + 2 slim corner pillars
      const cpRoofW = b.fw * 0.64;
      const cpSign = b.seed > 0.5 ? 1 : -1;
      const cpX = cpSign * b.fw * 0.16;
      const cpCenter = localToWorld(b, cpX, carOffZ);
      b.carportPos = { x: cpCenter.x, y: b.y + 0.025, z: cpCenter.z, w: cpRoofW, d: carDepth };
      const cpH = b.h * 0.72;
      flatSlabs.push({ x: cpCenter.x, y: b.y + cpH, z: cpCenter.z, sx: cpRoofW, sy: 0.028, sz: carDepth * 1.02, rotY: b.facingRotY, color: roofColor });

      const p1 = localToWorld(b, cpX - cpRoofW * 0.44, b.fd * 0.5 - 0.03);
      const p2 = localToWorld(b, cpX + cpRoofW * 0.44, b.fd * 0.5 - 0.03);
      trimBoxes.push({ x: p1.x, y: b.y + cpH * 0.5, z: p1.z, sx: 0.026, sy: cpH, sz: 0.026, rotY: b.facingRotY, color: 0x475569 });
      trimBoxes.push({ x: p2.x, y: b.y + cpH * 0.5, z: p2.z, sx: 0.026, sy: cpH, sz: 0.026, rotY: b.facingRotY, color: 0x475569 });

      // Corrugated metallic garage door under carport + pedestrian door/window on the other side
      const frontWallZ = houseOffZ + houseDepth * 0.5;
      pushGarageDoor(b, cpX, b.y, frontWallZ, cpRoofW * 0.78, cpH * 0.84, garageColor);
      pushDoor(b, -cpSign * b.fw * 0.34, b.y, frontWallZ, 0.068, Math.min(0.14, b.h * 0.54), doorColor, frameColor);
    } else if (b.type === "casa_dos_pisos") {
      // 2-story house with stepped/recessed upper floor, balcony & windows on both levels
      const h1 = b.h * 0.52;
      const h2 = b.h * 0.48;
      // Ground floor
      wallBoxes.push({ x: b.x, y: b.y + h1 * 0.5, z: b.z, sx: b.fw, sy: h1, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      // Floor slab molding between 1st and 2nd level
      trimBoxes.push({ x: b.x, y: b.y + h1 + 0.012, z: b.z, sx: b.fw * 1.03, sy: 0.026, sz: b.fd * 1.03, rotY: b.facingRotY, color: 0xd6cfc2 });

      // Ground floor door & windows
      const frontZ = b.fd * 0.5;
      const doorH = Math.min(0.14, h1 * 0.56);
      const winY1 = b.y + h1 * 0.54;
      const winH1 = Math.min(0.088, h1 * 0.36);
      pushDoor(b, -b.fw * 0.22, b.y, frontZ, 0.072, doorH, doorColor, frameColor);
      pushWindow(b, b.fw * 0.18, winY1, frontZ, Math.min(0.14, b.fw * 0.32), winH1, 1, frameColor, glassColor);

      // Second floor: recessed back (front balcony) or L-offset to one side
      const isLShape = b.seed2 > 0.55;
      const w2 = isLShape ? b.fw * 0.72 : b.fw * 0.94;
      const d2 = isLShape ? b.fd * 0.86 : b.fd * 0.70;
      const offX2 = isLShape ? (b.seed > 0.5 ? 1 : -1) * (b.fw - w2) * 0.48 : 0;
      const offZ2 = -(b.fd - d2) * 0.48;
      const p2 = localToWorld(b, offX2, offZ2);

      const upperWallColor = b.seed > 0.45 ? twoStoryUpperWalls[Math.floor(b.seed2 * twoStoryUpperWalls.length)] : wallColor;
      wallBoxes.push({ x: p2.x, y: b.y + h1 + h2 * 0.5, z: p2.z, sx: w2, sy: h2, sz: d2, rotY: b.facingRotY, color: upperWallColor });
      pushRoof(b, p2.x, p2.z, b.y + h1 + h2, w2, d2, 0.11, b.roofStyle, roofColor);

      // Second floor windows (front + side windows so upper volume never looks blank)
      const frontZ2 = offZ2 + d2 * 0.5;
      const winY2 = b.y + h1 + h2 * 0.52;
      const winH2 = Math.min(0.10, h2 * 0.42);
      if (w2 > 0.48) {
        pushWindow(b, offX2 - w2 * 0.24, winY2, frontZ2, Math.min(0.125, w2 * 0.28), winH2, 1, frameColor, glassColor);
        pushWindow(b, offX2 + w2 * 0.24, winY2, frontZ2, Math.min(0.125, w2 * 0.28), winH2, 1, frameColor, glassColor);
      } else {
        pushWindow(b, offX2, winY2, frontZ2, w2 * 0.48, winH2, 1, frameColor, glassColor);
      }
      if (d2 > 0.32) {
        pushSideWindow(b, offX2 + w2 * 0.5, winY2, offZ2, Math.min(0.11, d2 * 0.30), winH2 * 0.9, 1, frameColor, glassColor);
        pushSideWindow(b, offX2 - w2 * 0.5, winY2, offZ2, Math.min(0.11, d2 * 0.30), winH2 * 0.9, -1, frameColor, glassColor);
      }

      // Front balcony railing along the exposed 1st-floor terrace
      const railPos = localToWorld(b, 0, b.fd * 0.5 - 0.025);
      trimBoxes.push({ x: railPos.x, y: b.y + h1 + 0.055, z: railPos.z, sx: b.fw * 0.94, sy: 0.07, sz: 0.022, rotY: b.facingRotY, color: 0x475569 });
    } else if (b.type === "comercio") {
      // Pulpería / Soda / Panadería / Floristería with signboard, colorful awning, display window & door
      wallBoxes.push({ x: b.x, y: b.y + b.h * 0.5, z: b.z, sx: b.fw, sy: b.h, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      flatSlabs.push({ x: b.x, y: b.y + b.h + 0.018, z: b.z, sx: b.fw * 1.03, sy: 0.036, sz: b.fd * 1.03, rotY: b.facingRotY, color: flatRoofColors[0] });

      const signColor =
        b.shopKind === "pulperia"
          ? 0xdc2626
          : b.shopKind === "soda"
            ? 0xd97706
            : b.shopKind === "panaderia"
              ? 0x9a3412
              : 0x059669;
      const signPos = localToWorld(b, 0, b.fd * 0.5 - 0.015);
      trimBoxes.push({ x: signPos.x, y: b.y + b.h + 0.065, z: signPos.z, sx: b.fw * 1.01, sy: 0.09, sz: 0.038, rotY: b.facingRotY, color: signColor });

      // Front storefront awning facing the street
      const awningColor =
        b.shopKind === "pulperia"
          ? b.seed > 0.5
            ? 0x2563eb
            : 0xdc2626
          : b.shopKind === "soda"
            ? 0xea580c
            : b.shopKind === "panaderia"
              ? 0xb45309
              : 0xdb2777;
      const awPos = localToWorld(b, 0, b.fd * 0.5 + 0.055);
      awningBoxes.push({ x: awPos.x, y: b.y + b.h * 0.66, z: awPos.z, sx: b.fw * 0.98, sy: 0.045, sz: 0.13, rotY: b.facingRotY, color: awningColor });

      // Wide storefront display window + shop entrance door under the awning
      const frontZ = b.fd * 0.5;
      pushDoor(b, -b.fw * 0.28, b.y, frontZ, 0.082, Math.min(0.16, b.h * 0.52), 0x334155, 0xf8fafc);
      pushWindow(b, b.fw * 0.14, b.y + b.h * 0.34, frontZ, b.fw * 0.46, b.h * 0.36, 1, 0xf8fafc, 0x1e4068);

      // Corner shops also get side storefront windows facing the intersecting street
      if (b.facing.isCorner && b.fd > 0.34) {
        pushSideWindow(b, b.fw * 0.5, b.y + b.h * 0.38, 0, b.fd * 0.44, b.h * 0.34, 1, 0xf8fafc, 0x1e4068);
        pushSideWindow(b, -b.fw * 0.5, b.y + b.h * 0.38, 0, b.fd * 0.44, b.h * 0.34, -1, 0xf8fafc, 0x1e4068);
      }

      // Floristería gets vibrant front flower planters
      if (b.shopKind === "floristeria") {
        const fl1 = localToWorld(b, -b.fw * 0.3, b.fd * 0.5 + 0.04);
        const fl2 = localToWorld(b, b.fw * 0.3, b.fd * 0.5 + 0.04);
        foliageSpheres.push({ x: fl1.x, y: b.y + 0.05, z: fl1.z, sx: 0.08, sy: 0.07, sz: 0.08, rotY: 0, color: 0xe11d48 });
        foliageSpheres.push({ x: fl2.x, y: b.y + 0.05, z: fl2.z, sx: 0.08, sy: 0.07, sz: 0.08, rotY: 0, color: 0xf59e0b });
      }
    } else if (b.type === "apartamentos") {
      // 2-3 story apartment building with floor bands, parapet, rooftop box & ordered window grid
      wallBoxes.push({ x: b.x, y: b.y + b.h * 0.5, z: b.z, sx: b.fw, sy: b.h, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      const flatColor = flatRoofColors[Math.floor(b.seed2 * flatRoofColors.length)];
      flatSlabs.push({ x: b.x, y: b.y + b.h + 0.015, z: b.z, sx: b.fw * 0.98, sy: 0.03, sz: b.fd * 0.98, rotY: b.facingRotY, color: flatColor });

      // Raised parapet walls along front & back edges
      const pF = localToWorld(b, 0, b.fd * 0.5 - 0.02);
      const pB = localToWorld(b, 0, -b.fd * 0.5 + 0.02);
      trimBoxes.push({ x: pF.x, y: b.y + b.h + 0.045, z: pF.z, sx: b.fw, sy: 0.065, sz: 0.035, rotY: b.facingRotY, color: wallColor });
      trimBoxes.push({ x: pB.x, y: b.y + b.h + 0.045, z: pB.z, sx: b.fw, sy: 0.065, sz: 0.035, rotY: b.facingRotY, color: wallColor });

      // Horizontal floor slab bands (1/3 and 2/3 height)
      trimBoxes.push({ x: b.x, y: b.y + b.h * 0.34, z: b.z, sx: b.fw * 1.025, sy: 0.028, sz: b.fd * 1.025, rotY: b.facingRotY, color: 0xcbd5e1 });
      trimBoxes.push({ x: b.x, y: b.y + b.h * 0.68, z: b.z, sx: b.fw * 1.025, sy: 0.028, sz: b.fd * 1.025, rotY: b.facingRotY, color: 0xcbd5e1 });

      // Lobby entrance door + neat 3-floor window grid on front & back facades
      const frontZ = b.fd * 0.5;
      const backZ = -b.fd * 0.5;
      pushDoor(b, 0, b.y, frontZ, 0.11, Math.min(0.16, b.h * 0.24), 0x334155, 0xf8fafc);

      const cols = Math.max(2, Math.min(4, Math.floor(b.fw / 0.22)));
      const floorYs = [b.y + b.h * 0.18, b.y + b.h * 0.51, b.y + b.h * 0.84];
      const winW = Math.min(0.11, (b.fw / cols) * 0.52);
      const winH = b.h * 0.17;
      for (let f = 0; f < floorYs.length; f++) {
        for (let c = 0; c < cols; c++) {
          const lx = -b.fw * 0.36 + (cols > 1 ? (c / (cols - 1)) * (b.fw * 0.72) : 0);
          // Skip center ground-floor slot where lobby door sits
          if (!(f === 0 && Math.abs(lx) < 0.08)) {
            pushWindow(b, lx, floorYs[f], frontZ, winW, winH, 1, frameColor, glassColor);
          }
          pushWindow(b, lx, floorYs[f], backZ, winW, winH, -1, frameColor, glassColor);
        }
      }

      // Rooftop stairwell / water tank penthouse box
      const rtPos = localToWorld(b, (b.seed - 0.5) * b.fw * 0.35, -b.fd * 0.15);
      trimBoxes.push({ x: rtPos.x, y: b.y + b.h + 0.085, z: rtPos.z, sx: b.fw * 0.28, sy: 0.12, sz: b.fd * 0.28, rotY: b.facingRotY, color: 0xdbe2ea });
    }
  });

  // Add Option A1 gap-fill walled patios & pocket green lots
  gapPatios.forEach((p) => {
    groundPads.push({
      x: p.x,
      y: p.y + 0.012,
      z: p.z,
      sx: p.w,
      sy: 0.024,
      sz: p.d,
      rotY: p.rotY,
      color: p.isGreen ? 0x4f984b : 0xcfc9be,
    });
    // Low perimeter tapia on two edges to enclose backyard/patio cleanly
    const cR = Math.cos(p.rotY);
    const sR = Math.sin(p.rotY);
    const tColor = tapiaColors[Math.floor(p.seed * tapiaColors.length)];
    trimBoxes.push({
      x: p.x + (p.d * 0.46) * sR,
      y: p.y + 0.055,
      z: p.z + (p.d * 0.46) * cR,
      sx: p.w,
      sy: 0.11,
      sz: 0.032,
      rotY: p.rotY,
      color: tColor,
    });
    if (p.hasTree) {
      foliageSpheres.push({
        x: p.x,
        y: p.y + 0.14,
        z: p.z,
        sx: 0.18,
        sy: 0.17,
        sz: 0.18,
        rotY: 0,
        color: shrubColors[Math.floor(p.seed * shrubColors.length)],
      });
    }
  });

  // Helper to bake a list of transforms/colors into one InstancedMesh
  const mDummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  function buildInstanced(list, geo, mat, castShadow = true, receiveShadow = true) {
    if (list.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      mDummy.position.set(it.x, it.y, it.z);
      mDummy.rotation.set(0, it.rotY || 0, 0);
      mDummy.scale.set(it.sx, it.sy, it.sz);
      mDummy.updateMatrix();
      mesh.setMatrixAt(i, mDummy.matrix);
      cTmp.setHex(it.color);
      mesh.setColorAt(i, cTmp);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  // Procedural Canvas textures (Option C1)
  const wallTex = createWallPlasterTexture();
  const roofTex = createRoofCorrugatedTexture();
  const garageTex = createGarageDoorTexture();

  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const gableGeo = createGableRoofGeometry();
  const shedGeo = createShedRoofGeometry();
  const hipGeo = createHipRoofGeometry();
  const shrubGeo = new THREE.DodecahedronGeometry(0.5, 1);

  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.86, metalness: 0.03 });
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.72, metalness: 0.10 });
  const flatRoofMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.04 });
  const trimMat = new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.08 });
  const awningMat = new THREE.MeshStandardMaterial({ roughness: 0.58, metalness: 0.04 });
  const groundPadMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02 });
  const foliageMat = new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0.02 });
  const windowFrameMat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.08 });
  const windowGlassMat = new THREE.MeshStandardMaterial({
    roughness: 0.16,
    metalness: 0.55,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
  neighborhoodWindowGlassMat = windowGlassMat;
  const doorMat = new THREE.MeshStandardMaterial({ roughness: 0.68, metalness: 0.06 });
  const garageMat = new THREE.MeshStandardMaterial({ map: garageTex, roughness: 0.55, metalness: 0.25 });

  neighborhoodGroup = new THREE.Group();
  const meshes = [
    buildInstanced(wallBoxes, unitBoxGeo, wallMat, true, true),
    buildInstanced(gableRoofs, gableGeo, roofMat, true, true),
    buildInstanced(shedRoofs, shedGeo, roofMat, true, true),
    buildInstanced(hipRoofs, hipGeo, roofMat, true, true),
    buildInstanced(flatSlabs, unitBoxGeo, flatRoofMat, true, true),
    buildInstanced(trimBoxes, unitBoxGeo, trimMat, true, true),
    buildInstanced(awningBoxes, unitBoxGeo, awningMat, true, true),
    buildInstanced(groundPads, unitBoxGeo, groundPadMat, false, true),
    buildInstanced(foliageSpheres, shrubGeo, foliageMat, true, true),
    buildInstanced(windowFrames, unitBoxGeo, windowFrameMat, false, true),
    buildInstanced(windowGlass, unitBoxGeo, windowGlassMat, false, false),
    buildInstanced(doorBoxes, unitBoxGeo, doorMat, false, true),
    buildInstanced(garageDoorBoxes, unitBoxGeo, garageMat, false, true),
  ];

  meshes.forEach((m) => {
    if (m) neighborhoodGroup.add(m);
  });

  scene.add(neighborhoodGroup);
}

// =========================================================================
// PHASE 3: PARKED CARS (PARK PERIMETER + HOUSE COCHERAS) & LIVE TRAFFIC
// =========================================================================
const VEHICLE_COLORS = [
  0xdc2626, // red
  0x2563eb, // royal blue
  0xe2e8f0, // silver white
  0x475569, // metallic charcoal
  0xf8fafc, // pearl white
  0x0f766e, // teal
  0xd97706, // warm gold/amber
  0x1e3a8a, // navy
  0x94a3b8, // silver gray
  0x7f1d1d, // burgundy
  0x3f6212, // olive green
  0x0284c7, // sky metallic
  0xd6cbb8, // champagne beige
];

function populateParkedVehicles() {
  const rng = createSeededRng(88421);
  const parked = []; // { x, y, z, rotY, color, style }

  const pickParkedStyle = () => {
    const r = rng();
    if (r < 0.34) return "sedan";
    if (r < 0.56) return "hatchback";
    if (r < 0.78) return "suv";
    if (r < 0.93) return "pickup";
    return "taxi";
  };

  // 1) Parked cars inside house cocheras (~24% of casa_cochera lots for a natural, uncrowded feel)
  for (let i = 0; i < neighborhoodBuildings.length; i++) {
    const b = neighborhoodBuildings[i];
    if (!b.hasCarport || !b.carportPos) continue;
    if (rng() > 0.24) continue;
    const flip = rng() > 0.45 ? 0 : Math.PI;
    const style = pickParkedStyle();
    parked.push({
      x: b.carportPos.x,
      y: b.carportPos.y,
      z: b.carportPos.z,
      rotY: b.facingRotY + flip,
      color: style === "taxi" ? 0xdc2626 : VEHICLE_COLORS[Math.floor(rng() * VEHICLE_COLORS.length)],
      style,
    });
  }

  // 2) Parallel-parked cars strictly ON the gray asphalt street curb around Parque El Bosque (NEVER on park grass!)
  const STREET_ANGLE = 0.23;
  const parkCurbCandidates = [];

  // Scan the exact tilted perimeter of Central Park in roadGrid so every car sits 100% on asphalt
  const minX = mapCenter.x - mapSize.x * 0.5;
  const minZ = mapCenter.z - mapSize.z * 0.5;
  for (let gz = 2; gz < NAV_RES - 2; gz++) {
    const wz = minZ + (gz / (NAV_RES - 1)) * mapSize.z;
    if (wz < CENTRAL_PARK_BOUNDS.minZ - 1.2 || wz > CENTRAL_PARK_BOUNDS.maxZ + 1.2) continue;
    for (let gx = 2; gx < NAV_RES - 2; gx++) {
      const wx = minX + (gx / (NAV_RES - 1)) * mapSize.x;
      if (wx < CENTRAL_PARK_BOUNDS.minX - 1.2 || wx > CENTRAL_PARK_BOUNDS.maxX + 1.2) continue;
      const idx = gz * NAV_RES + gx;
      if (roadGrid[idx] !== 1 || obstacleGrid[idx] === 1 || parkGrid[idx] === 1 || isInAnyPark(wx, wz)) continue;

      // Must be right next to Central Park (curbside) while staying 100% on asphalt
      const nearParkN = parkGrid[(gz + 2) * NAV_RES + gx] === 1;
      const nearParkS = parkGrid[(gz - 2) * NAV_RES + gx] === 1;
      const nearParkW = parkGrid[gz * NAV_RES + (gx + 2)] === 1;
      const nearParkE = parkGrid[gz * NAV_RES + (gx - 2)] === 1;
      if (!nearParkN && !nearParkS && !nearParkW && !nearParkE) continue;

      // Verify all 4 corners + generous 0.18 margin around car are strictly on raised asphalt & outside ALL parks
      const cornersOk = [
        [0, 0], [0.18, 0], [-0.18, 0], [0, 0.18], [0, -0.18],
      ].every(([dx, dz]) => {
        const c = worldToNavGrid(wx + dx, wz + dz);
        if (c.gx < 1 || c.gx >= NAV_RES - 1 || c.gz < 1 || c.gz >= NAV_RES - 1) return false;
        const cIdx = c.gz * NAV_RES + c.gx;
        return (
          roadGrid[cIdx] === 1 &&
          parkGrid[cIdx] === 0 &&
          obstacleGrid[cIdx] === 0 &&
          !isInAnyPark(wx + dx, wz + dz)
        );
      });
      if (!cornersOk) continue;

      const rotY = nearParkN || nearParkS ? -STREET_ANGLE + Math.PI * 0.5 : -STREET_ANGLE;
      parkCurbCandidates.push({ x: wx, z: wz, rotY });
    }
  }

  let parkCurbCount = 0;
  for (let i = 0; i < parkCurbCandidates.length && parkCurbCount < 7; i++) {
    const spot = parkCurbCandidates[i];
    if (rng() > 0.22) continue;

    // Keep generous spacing between parked cars around the park
    let tooClose = false;
    for (let j = 0; j < parked.length; j++) {
      if (Math.hypot(spot.x - parked[j].x, spot.z - parked[j].z) < 1.15) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const style = pickParkedStyle();
    parked.push({
      x: spot.x,
      y: getWalkableGroundY(spot.x, spot.z) + 0.008,
      z: spot.z,
      rotY: spot.rotY,
      color: style === "taxi" ? 0xdc2626 : VEHICLE_COLORS[Math.floor(rng() * VEHICLE_COLORS.length)],
      style,
    });
    parkCurbCount++;
  }

  if (parked.length === 0) return;

  const bodies = [];
  const cabins = [];
  const windows = [];
  const wheels = [];
  const accents = [];

  parked.forEach((car) => {
    const isSUV = car.style === "suv";
    const isPickup = car.style === "pickup";
    const isHatch = car.style === "hatchback";
    const isTaxi = car.style === "taxi";

    const len = isPickup ? 0.23 : isSUV ? 0.215 : isHatch ? 0.175 : 0.20;
    const wid = isPickup || isSUV ? 0.104 : 0.095;
    const bodyH = isPickup || isSUV ? 0.048 : 0.042;
    const cabH = isSUV ? 0.044 : isPickup ? 0.042 : 0.036;
    const cabLen = isSUV ? len * 0.68 : isPickup ? len * 0.38 : isHatch ? len * 0.62 : len * 0.50;
    const cabOffZ = isPickup ? len * 0.08 : isHatch ? -len * 0.08 : isSUV ? -len * 0.06 : -len * 0.03;
    const cR = Math.cos(car.rotY);
    const sR = Math.sin(car.rotY);
    const toW = (lx, lz) => ({ x: car.x + lx * cR + lz * sR, z: car.z - lx * sR + lz * cR });

    // Lower chassis
    bodies.push({ x: car.x, y: car.y + 0.018 + bodyH * 0.5, z: car.z, sx: wid, sy: bodyH, sz: len, rotY: car.rotY, color: car.color });
    // Upper cabin
    const cp = toW(0, cabOffZ);
    cabins.push({ x: cp.x, y: car.y + 0.018 + bodyH + cabH * 0.5, z: cp.z, sx: wid * 0.88, sy: cabH, sz: cabLen, rotY: car.rotY, color: car.color });
    // Dark tinted glass band around cabin
    windows.push({ x: cp.x, y: car.y + 0.018 + bodyH + cabH * 0.46, z: cp.z, sx: wid * 0.90, sy: cabH * 0.62, sz: cabLen * 1.03, rotY: car.rotY, color: 0x1e293b });

    // Style-specific details: pickup bed, SUV roof rack, Costa Rican red taxi yellow roof sign
    if (isPickup) {
      const bedP = toW(0, -len * 0.26);
      accents.push({ x: bedP.x, y: car.y + 0.018 + bodyH + 0.004, z: bedP.z, sx: wid * 0.84, sy: 0.012, sz: len * 0.38, rotY: car.rotY, color: 0x334155 });
    } else if (isSUV) {
      accents.push({ x: cp.x, y: car.y + 0.018 + bodyH + cabH + 0.008, z: cp.z, sx: wid * 0.72, sy: 0.010, sz: cabLen * 0.82, rotY: car.rotY, color: 0x334155 });
    } else if (isTaxi) {
      accents.push({ x: cp.x, y: car.y + 0.018 + bodyH + cabH + 0.012, z: cp.z, sx: 0.044, sy: 0.018, sz: 0.022, rotY: car.rotY, color: 0xfacc15 });
    }

    // 4 dark wheels
    const wxOff = wid * 0.48;
    const wzOff = len * 0.30;
    [[-wxOff, wzOff], [wxOff, wzOff], [-wxOff, -wzOff], [wxOff, -wzOff]].forEach(([lx, lz]) => {
      const wp = toW(lx, lz);
      wheels.push({ x: wp.x, y: car.y + 0.018, z: wp.z, sx: 0.022, sy: 0.036, sz: 0.044, rotY: car.rotY, color: 0x1e293b });
    });

    // Front headlights (warm white) & rear taillights (red)
    const hl = toW(0, len * 0.502);
    const tl = toW(0, -len * 0.502);
    accents.push({ x: hl.x, y: car.y + 0.036, z: hl.z, sx: wid * 0.78, sy: 0.014, sz: 0.008, rotY: car.rotY, color: 0xfef9c3 });
    accents.push({ x: tl.x, y: car.y + 0.036, z: tl.z, sx: wid * 0.78, sy: 0.014, sz: 0.008, rotY: car.rotY, color: 0xef4444 });
  });

  const mDummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  function makeInst(list, mat, castShadow = true) {
    if (list.length === 0) return null;
    const mesh = new THREE.InstancedMesh(boxGeo, mat, list.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      mDummy.position.set(it.x, it.y, it.z);
      mDummy.rotation.set(0, it.rotY, 0);
      mDummy.scale.set(it.sx, it.sy, it.sz);
      mDummy.updateMatrix();
      mesh.setMatrixAt(i, mDummy.matrix);
      cTmp.setHex(it.color);
      mesh.setColorAt(i, cTmp);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  const carPaintMat = new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.32 });
  const glassMat = new THREE.MeshStandardMaterial({ roughness: 0.15, metalness: 0.55 });
  const wheelMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.05 });
  const accentMat = new THREE.MeshStandardMaterial({ roughness: 0.30, metalness: 0.15 });

  parkedVehiclesGroup = new THREE.Group();
  [
    makeInst(bodies, carPaintMat, true),
    makeInst(cabins, carPaintMat, true),
    makeInst(windows, glassMat, false),
    makeInst(wheels, wheelMat, false),
    makeInst(accents, accentMat, false),
  ].forEach((m) => {
    if (m) parkedVehiclesGroup.add(m);
  });
  scene.add(parkedVehiclesGroup);
}

function createTrafficVehicleMesh(kind, colorHex) {
  const g = new THREE.Group();
  const paintMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.32, metalness: 0.34 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.14, metalness: 0.58 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, emissive: 0xfef08a, emissiveIntensity: 0.65 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 0.55 });
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  const addBox = (sx, sy, sz, x, y, z, mat, cast = true) => {
    const m = new THREE.Mesh(unitBox, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  if (kind === "bus") {
    // Costa Rican urban bus (San José style: long body, stripe, panoramic glass, roof AC units)
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.38, metalness: 0.18 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.36, metalness: 0.24 });
    addBox(0.14, 0.075, 0.48, 0, 0.06, 0, stripeMat);
    addBox(0.138, 0.085, 0.476, 0, 0.138, 0, whiteMat);
    addBox(0.143, 0.056, 0.44, 0, 0.135, 0.01, glassMat, false);
    addBox(0.115, 0.058, 0.015, 0, 0.135, 0.238, glassMat, false);
    // Roof AC pods
    addBox(0.08, 0.02, 0.11, 0, 0.188, 0.06, whiteMat, false);
    addBox(0.08, 0.02, 0.09, 0, 0.188, -0.10, whiteMat, false);
    // Wheels
    [[-0.068, 0.14], [0.068, 0.14], [-0.068, -0.14], [0.068, -0.14]].forEach(([wx, wz]) => {
      addBox(0.024, 0.044, 0.056, wx, 0.022, wz, wheelMat, false);
    });
    addBox(0.11, 0.018, 0.01, 0, 0.055, 0.242, headMat, false);
    addBox(0.11, 0.018, 0.01, 0, 0.055, -0.242, tailMat, false);
  } else if (kind === "truck") {
    // Delivery truck (colored cab + tall white cargo box)
    const cargoMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.52, metalness: 0.12 });
    const trimMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.45 });
    // Cab (front +Z)
    addBox(0.12, 0.105, 0.11, 0, 0.075, 0.125, paintMat);
    addBox(0.123, 0.042, 0.06, 0, 0.098, 0.148, glassMat, false);
    // Cargo box (rear -Z)
    addBox(0.132, 0.135, 0.245, 0, 0.095, -0.058, cargoMat);
    addBox(0.134, 0.02, 0.247, 0, 0.115, -0.058, trimMat, false);
    // Wheels
    [[-0.064, 0.12], [0.064, 0.12], [-0.064, -0.11], [0.064, -0.11]].forEach(([wx, wz]) => {
      addBox(0.024, 0.042, 0.052, wx, 0.021, wz, wheelMat, false);
    });
    addBox(0.10, 0.016, 0.01, 0, 0.048, 0.182, headMat, false);
    addBox(0.11, 0.016, 0.01, 0, 0.042, -0.182, tailMat, false);
  } else if (kind === "pickup") {
    // Pickup / 4x4 truck with dark bed & rollbar
    const bedMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
    addBox(0.112, 0.048, 0.245, 0, 0.046, 0, paintMat);
    addBox(0.102, 0.046, 0.095, 0, 0.092, 0.025, paintMat);
    addBox(0.105, 0.032, 0.098, 0, 0.090, 0.025, glassMat, false);
    addBox(0.096, 0.014, 0.095, 0, 0.068, -0.068, bedMat, false);
    // Rollbar behind cab
    addBox(0.096, 0.038, 0.012, 0, 0.092, -0.028, bedMat, false);
    [[-0.056, 0.074], [0.056, 0.074], [-0.056, -0.074], [0.056, -0.074]].forEach(([wx, wz]) => {
      addBox(0.022, 0.04, 0.048, wx, 0.02, wz, wheelMat, false);
    });
    addBox(0.092, 0.015, 0.008, 0, 0.048, 0.124, headMat, false);
    addBox(0.092, 0.015, 0.008, 0, 0.048, -0.124, tailMat, false);
  } else if (kind === "suv") {
    // Family 4x4 SUV with roof rack & rear spare tire
    const rackMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
    addBox(0.11, 0.050, 0.23, 0, 0.046, 0, paintMat);
    addBox(0.10, 0.046, 0.155, 0, 0.092, -0.018, paintMat);
    addBox(0.103, 0.032, 0.158, 0, 0.090, -0.018, glassMat, false);
    addBox(0.082, 0.010, 0.12, 0, 0.120, -0.018, rackMat, false);
    addBox(0.044, 0.044, 0.018, 0, 0.062, -0.120, wheelMat, false);
    [[-0.055, 0.07], [0.055, 0.07], [-0.055, -0.07], [0.055, -0.07]].forEach(([wx, wz]) => {
      addBox(0.022, 0.04, 0.048, wx, 0.02, wz, wheelMat, false);
    });
    addBox(0.090, 0.015, 0.008, 0, 0.048, 0.116, headMat, false);
    addBox(0.090, 0.015, 0.008, 0, 0.048, -0.116, tailMat, false);
  } else if (kind === "taxi") {
    // Iconic Costa Rican Red Taxi with yellow door triangle & glowing yellow TAXI roof sign
    const taxiRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.30, metalness: 0.34 });
    const taxiYellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.45 });
    addBox(0.102, 0.044, 0.215, 0, 0.042, 0, taxiRedMat);
    addBox(0.09, 0.038, 0.112, 0, 0.082, -0.008, taxiRedMat);
    addBox(0.093, 0.026, 0.116, 0, 0.080, -0.008, glassMat, false);
    // Yellow TAXI roof sign + yellow side door emblem
    addBox(0.046, 0.020, 0.024, 0, 0.110, -0.004, taxiYellowMat, false);
    addBox(0.105, 0.018, 0.032, 0, 0.046, 0.01, taxiYellowMat, false);
    [[-0.051, 0.064], [0.051, 0.064], [-0.051, -0.064], [0.051, -0.064]].forEach(([wx, wz]) => {
      addBox(0.020, 0.036, 0.044, wx, 0.018, wz, wheelMat, false);
    });
    addBox(0.084, 0.014, 0.008, 0, 0.042, 0.109, headMat, false);
    addBox(0.084, 0.014, 0.008, 0, 0.042, -0.109, tailMat, false);
  } else if (kind === "moto") {
    // Costa Rican delivery motorcycle with rider & colorful thermal delivery box
    const riderMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
    const helmetMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
    const boxMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.45 });
    addBox(0.030, 0.036, 0.115, 0, 0.036, 0, paintMat);
    addBox(0.018, 0.034, 0.034, 0, 0.017, 0.044, wheelMat, false);
    addBox(0.018, 0.034, 0.034, 0, 0.017, -0.044, wheelMat, false);
    addBox(0.036, 0.046, 0.034, 0, 0.074, 0.008, riderMat);
    addBox(0.028, 0.028, 0.028, 0, 0.108, 0.012, helmetMat, false);
    // Thermal delivery box on rear rack
    addBox(0.046, 0.044, 0.046, 0, 0.072, -0.042, boxMat);
    addBox(0.022, 0.012, 0.008, 0, 0.048, 0.060, headMat, false);
  } else if (kind === "hatchback") {
    // Compact urban hatchback
    addBox(0.098, 0.042, 0.182, 0, 0.040, 0, paintMat);
    addBox(0.088, 0.038, 0.114, 0, 0.078, -0.016, paintMat);
    addBox(0.091, 0.026, 0.118, 0, 0.076, -0.016, glassMat, false);
    [[-0.049, 0.056], [0.049, 0.056], [-0.049, -0.056], [0.049, -0.056]].forEach(([wx, wz]) => {
      addBox(0.019, 0.034, 0.042, wx, 0.017, wz, wheelMat, false);
    });
    addBox(0.080, 0.014, 0.008, 0, 0.040, 0.093, headMat, false);
    addBox(0.080, 0.014, 0.008, 0, 0.040, -0.093, tailMat, false);
  } else {
    // Sedan car
    addBox(0.102, 0.044, 0.215, 0, 0.042, 0, paintMat);
    addBox(0.09, 0.038, 0.112, 0, 0.082, -0.008, paintMat);
    addBox(0.093, 0.026, 0.116, 0, 0.080, -0.008, glassMat, false);
    [[-0.051, 0.064], [0.051, 0.064], [-0.051, -0.064], [0.051, -0.064]].forEach(([wx, wz]) => {
      addBox(0.020, 0.036, 0.044, wx, 0.018, wz, wheelMat, false);
    });
    addBox(0.084, 0.014, 0.008, 0, 0.042, 0.109, headMat, false);
    addBox(0.084, 0.014, 0.008, 0, 0.042, -0.109, tailMat, false);
  }

  return g;
}

function initTrafficVehicles() {
  const rng = createSeededRng(55902);
  const STREET_ANGLE = 0.23;
  const cosA = Math.cos(STREET_ANGLE);
  const sinA = Math.sin(STREET_ANGLE);
  const maxR = mapRadius * 0.92;

  function isStrictAsphalt(wx, wz) {
    if (Math.hypot(wx - mapCenter.x, wz - mapCenter.z) > maxR) return false;
    const { gx, gz } = worldToNavGrid(wx, wz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
    const idx = gz * NAV_RES + gx;
    return roadGrid[idx] === 1 && parkGrid[idx] === 0 && obstacleGrid[idx] === 0 && !isInAnyPark(wx, wz);
  }

  // Re-center every waypoint onto the exact geometric midpoint of the gray asphalt road
  // so vehicles, yellow dashes & crosswalks NEVER drift onto sidewalks or curbs!
  function recenterAndSmoothLane(rawPts) {
    if (rawPts.length < 4) return [];
    const centered = [];
    for (let i = 0; i < rawPts.length; i++) {
      const p = rawPts[i];
      const prev = rawPts[Math.max(0, i - 1)];
      const next = rawPts[Math.min(rawPts.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const tLen = Math.hypot(tx, tz) || 1;
      tx /= tLen;
      tz /= tLen;
      // Perpendicular unit vector
      const nx = -tz;
      const nz = tx;

      // If raw point drifted slightly off asphalt, search laterally first to lock back onto asphalt
      let baseX = p.x;
      let baseZ = p.z;
      if (!isStrictAsphalt(baseX, baseZ)) {
        let found = false;
        for (let off = 0.04; off <= 0.36; off += 0.04) {
          if (isStrictAsphalt(p.x + nx * off, p.z + nz * off)) {
            baseX = p.x + nx * off;
            baseZ = p.z + nz * off;
            found = true;
            break;
          }
          if (isStrictAsphalt(p.x - nx * off, p.z - nz * off)) {
            baseX = p.x - nx * off;
            baseZ = p.z - nz * off;
            found = true;
            break;
          }
        }
        if (!found) continue;
      }

      // Measure asphalt half-widths to both curbs
      let posD = 0;
      while (posD + 0.035 <= 0.52 && isStrictAsphalt(baseX + nx * (posD + 0.035), baseZ + nz * (posD + 0.035))) {
        posD += 0.035;
      }
      let negD = 0;
      while (negD + 0.035 <= 0.52 && isStrictAsphalt(baseX - nx * (negD + 0.035), baseZ - nz * (negD + 0.035))) {
        negD += 0.035;
      }
      const roadWidth = posD + negD;
      if (roadWidth < 0.16) continue; // Skip narrow non-road slivers

      const shift = (posD - negD) * 0.5;
      centered.push({ x: baseX + nx * shift, z: baseZ + nz * shift });
    }

    if (centered.length < 6) return [];

    // Two gentle Laplacian smoothing passes for silky-smooth curves without curb drift
    let pts = centered;
    for (let pass = 0; pass < 2; pass++) {
      const nextPts = [pts[0]];
      for (let i = 1; i < pts.length - 1; i++) {
        const sx = pts[i - 1].x * 0.22 + pts[i].x * 0.56 + pts[i + 1].x * 0.22;
        const sz = pts[i - 1].z * 0.22 + pts[i].z * 0.56 + pts[i + 1].z * 0.22;
        nextPts.push(isStrictAsphalt(sx, sz) ? { x: sx, z: sz } : pts[i]);
      }
      nextPts.push(pts[pts.length - 1]);
      pts = nextPts;
    }
    return pts;
  }

  const lanes = [];

  // 1) Boulevard (Calle 39) twin arteries — full rim-to-rim & snapped to exact asphalt centerlines
  const blvdEastRaw = [];
  const blvdWestRaw = [];
  for (let wz = -18.5; wz <= 18.5; wz += 0.55) {
    const bx = getBoulevardCenterX(wz);
    if (Math.hypot(bx - mapCenter.x, wz - mapCenter.z) > maxR) continue;
    blvdEastRaw.push({ x: bx + 0.34, z: wz });
    blvdWestRaw.push({ x: bx - 0.34, z: wz });
  }
  const blvdNorthPts = recenterAndSmoothLane(blvdEastRaw).reverse();
  const blvdSouthPts = recenterAndSmoothLane(blvdWestRaw);
  if (blvdNorthPts.length >= 10) lanes.push({ id: "blvd_n", pts: blvdNorthPts, isMain: true });
  if (blvdSouthPts.length >= 10) lanes.push({ id: "blvd_s", pts: blvdSouthPts, isMain: true });

  // 2) Trace continuous, curve-following street corridors that reach near the outer rim
  // so vehicles NEVER teleport or pop in/out in the middle of the neighborhood!
  function scanFullCorridors(isAxisU) {
    const found = [];
    const scanStep = 0.36;
    const alongStep = 0.40;
    const limit = maxR * 0.98;

    for (let perp = -limit; perp <= limit; perp += scanStep) {
      let currentRun = [];
      let missCount = 0;
      let curPerp = perp;

      for (let along = -limit; along <= limit; along += alongStep) {
        const u = isAxisU ? along : curPerp;
        const v = isAxisU ? curPerp : along;
        let wx = mapCenter.x + u * cosA - v * sinA;
        let wz = mapCenter.z + u * sinA + v * cosA;
        let ok = isStrictAsphalt(wx, wz);

        // Allow gentle lateral tracking (±0.18) so slightly curved El Bosque streets stay continuous
        if (!ok) {
          for (const dPerp of [0.09, -0.09, 0.18, -0.18]) {
            const tp = curPerp + dPerp;
            const tu = isAxisU ? along : tp;
            const tv = isAxisU ? tp : along;
            const tx = mapCenter.x + tu * cosA - tv * sinA;
            const tz = mapCenter.z + tu * sinA + tv * cosA;
            if (isStrictAsphalt(tx, tz)) {
              curPerp = tp;
              wx = tx;
              wz = tz;
              ok = true;
              break;
            }
          }
        }

        if (ok) {
          currentRun.push({ x: wx, z: wz });
          missCount = 0;
        } else {
          missCount++;
          // Bridge single-cell intersection gaps (<= 1 step), break on real dead-ends
          if (missCount > 1) {
            if (currentRun.length >= 20) {
              found.push({ pts: currentRun, perp });
            }
            currentRun = [];
            curPerp = perp;
            missCount = 0;
          }
        }
      }
      if (currentRun.length >= 20) {
        found.push({ pts: currentRun, perp });
      }
    }

    // Recenter each candidate onto true asphalt and keep long corridors reaching outer zones
    const refined = [];
    for (const cand of found) {
      const cleanPts = recenterAndSmoothLane(cand.pts);
      if (cleanPts.length < 16) continue;
      const startR = Math.hypot(cleanPts[0].x - mapCenter.x, cleanPts[0].z - mapCenter.z);
      const endR = Math.hypot(cleanPts[cleanPts.length - 1].x - mapCenter.x, cleanPts[cleanPts.length - 1].z - mapCenter.z);
      if (startR < mapRadius * 0.52 || endR < mapRadius * 0.52) continue;
      refined.push({ pts: cleanPts, perp: cand.perp, score: cleanPts.length });
    }

    refined.sort((a, b) => b.score - a.score);
    const chosen = [];
    const maxCorridors = isAxisU ? 4 : 3;
    for (let i = 0; i < refined.length && chosen.length < maxCorridors; i++) {
      const cand = refined[i];
      if (chosen.some((c) => Math.abs(c.perp - cand.perp) < 2.1)) continue;
      chosen.push(cand);
    }
    return chosen;
  }

  const ewCorridors = scanFullCorridors(true);
  const nsCorridors = scanFullCorridors(false);

  ewCorridors.forEach((c, idx) => {
    const rev = idx % 2 === 1;
    lanes.push({ id: `ew_${idx}`, pts: rev ? c.pts.slice().reverse() : c.pts, isMain: false });
  });
  nsCorridors.forEach((c, idx) => {
    const rev = idx % 2 === 1;
    lanes.push({ id: `ns_${idx}`, pts: rev ? c.pts.slice().reverse() : c.pts, isMain: false });
  });

  // Compute cumulative arc lengths for each lane
  lanes.forEach((lane) => {
    const cum = [0];
    let total = 0;
    for (let i = 1; i < lane.pts.length; i++) {
      total += Math.hypot(lane.pts[i].x - lane.pts[i - 1].x, lane.pts[i].z - lane.pts[i - 1].z);
      cum.push(total);
    }
    lane.cum = cum;
    lane.totalLen = total;
  });

  trafficLanes = lanes;
  trafficGroup = new THREE.Group();
  trafficVehicles.length = 0;

  const busColors = [0x1d4ed8, 0xdc2626, 0x059669, 0xd97706];
  const motoBoxColors = [0xf97316, 0x16a34a, 0xef4444, 0xeab308];

  // Rich Costa Rican vehicle mix across the calm neighborhood fleet
  let vehicleIdx = 0;
  const crossRoster = ["taxi", "suv", "truck", "moto", "pickup", "hatchback", "sedan"];

  lanes.forEach((lane) => {
    if (lane.totalLen < 8.0) return;
    const count = lane.isMain ? 2 : 1;
    for (let k = 0; k < count; k++) {
      let kind = "sedan";
      let speed = 0.78 + rng() * 0.24;
      let color = VEHICLE_COLORS[Math.floor(rng() * VEHICLE_COLORS.length)];

      if (lane.isMain && k === 0) {
        kind = "bus";
        speed = 0.54 + rng() * 0.10;
        color = busColors[Math.floor(rng() * busColors.length)];
      } else if (lane.isMain && k === 1) {
        kind = lane.id === "blvd_n" ? "taxi" : "truck";
        speed = kind === "truck" ? 0.58 + rng() * 0.10 : 0.84 + rng() * 0.16;
      } else {
        kind = crossRoster[vehicleIdx % crossRoster.length];
        vehicleIdx++;
        if (kind === "truck") speed = 0.58 + rng() * 0.12;
        else if (kind === "moto") {
          speed = 0.96 + rng() * 0.18;
          color = motoBoxColors[Math.floor(rng() * motoBoxColors.length)];
        } else if (kind === "pickup" || kind === "suv") speed = 0.74 + rng() * 0.18;
      }

      const mesh = createTrafficVehicleMesh(kind, color);
      const startDist = ((k + 0.25 + rng() * 0.35) / count) * lane.totalLen;
      trafficGroup.add(mesh);
      trafficVehicles.push({
        lane,
        kind,
        mesh,
        dist: startDist,
        baseSpeed: speed,
        curSpeed: speed,
      });
    }
  });

  scene.add(trafficGroup);
}

function sampleLanePoint(lane, dist) {
  const d = ((dist % lane.totalLen) + lane.totalLen) % lane.totalLen;
  const pts = lane.pts;
  const cum = lane.cum;
  let seg = 0;
  for (let i = 1; i < cum.length; i++) {
    if (cum[i] >= d) {
      seg = i - 1;
      break;
    }
  }
  const segLen = Math.max(1e-5, cum[seg + 1] - cum[seg]);
  const t = (d - cum[seg]) / segLen;
  const p0 = pts[seg];
  const p1 = pts[seg + 1];
  const x = p0.x + (p1.x - p0.x) * t;
  const z = p0.z + (p1.z - p0.z) * t;
  const rotY = Math.atan2(p1.x - p0.x, p1.z - p0.z);
  return { x, z, rotY };
}

function updateTrafficVehicles(dt) {
  if (trafficVehicles.length === 0) return;

  for (let i = 0; i < trafficVehicles.length; i++) {
    const v = trafficVehicles[i];
    const pose = sampleLanePoint(v.lane, v.dist);
    const fwdX = Math.sin(pose.rotY);
    const fwdZ = Math.cos(pose.rotY);

    let targetSpeed = v.baseSpeed;

    // 1) Courtesy stop if the player is crossing directly in front of the vehicle
    const toPlayerX = playerPos.x - pose.x;
    const toPlayerZ = playerPos.z - pose.z;
    const pDist = Math.hypot(toPlayerX, toPlayerZ);
    if (pDist < 0.78) {
      const forwardDot = (toPlayerX * fwdX + toPlayerZ * fwdZ) / Math.max(0.001, pDist);
      if (forwardDot > 0.45) {
        targetSpeed = 0;
      }
    }

    // 2) Safe following distance from another vehicle ahead in the same lane
    if (targetSpeed > 0) {
      for (let j = 0; j < trafficVehicles.length; j++) {
        if (i === j || trafficVehicles[j].lane !== v.lane) continue;
        const other = trafficVehicles[j];
        let gap = other.dist - v.dist;
        if (gap < 0) gap += v.lane.totalLen;
        if (gap > 0 && gap < 0.85) {
          targetSpeed = Math.min(targetSpeed, other.curSpeed * 0.85);
          if (gap < 0.48) targetSpeed = 0;
        }
      }
    }

    v.curSpeed = THREE.MathUtils.lerp(v.curSpeed, targetSpeed, Math.min(1, dt * 6.0));
    v.dist = (v.dist + v.curSpeed * dt) % v.lane.totalLen;

    const nextPose = sampleLanePoint(v.lane, v.dist);
    const gy = getWalkableGroundY(nextPose.x, nextPose.z);
    v.mesh.position.set(nextPose.x, gy + 0.006, nextPose.z);
    v.mesh.rotation.y = nextPose.rotY;

    // Smooth entry/exit scale right at the outer map rim so vehicles NEVER pop in/out abruptly
    const fadeMargin = 1.25;
    const edgeDist = Math.min(v.dist, v.lane.totalLen - v.dist);
    const rimT = THREE.MathUtils.clamp(edgeDist / fadeMargin, 0, 1);
    const smoothScale = rimT * rimT * (3 - 2 * rimT);
    v.mesh.visible = smoothScale > 0.03;
    v.mesh.scale.setScalar(Math.max(0.01, smoothScale));
  }
}

function populateStreetDetails() {
  const markings = [];   // dashed lane lines & white zebra crosswalks (flat on asphalt)
  const poles = [];      // streetlights, bus-stop posts, bench legs
  const canopies = [];   // bus stop roofs, bench seats, lamp arms
  const lampBulbs = [];  // warm glowing streetlamp heads

  // 1) Dashed lane lines along all discovered trafficLanes (yellow on Calle 39 Boulevard, white on neighborhood streets)
  trafficLanes.forEach((lane) => {
    if (lane.totalLen < 4.0) return;
    const isBlvd = lane.isMain;
    const dashStep = 0.72;
    const dashColor = isBlvd ? 0xfacc15 : 0xe2e8f0;

    for (let d = 0.6; d < lane.totalLen - 0.6; d += dashStep) {
      const p = sampleLanePoint(lane, d);
      const { gx, gz } = worldToNavGrid(p.x, p.z);
      if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) continue;
      const idx = gz * NAV_RES + gx;
      if (roadGrid[idx] !== 1 || parkGrid[idx] === 1 || obstacleGrid[idx] === 1) continue;

      const gy = getWalkableGroundY(p.x, p.z);
      markings.push({
        x: p.x,
        y: gy + 0.004,
        z: p.z,
        sx: isBlvd ? 0.024 : 0.018,
        sy: 0.004,
        sz: 0.24,
        rotY: p.rotY,
        color: dashColor,
      });
    }

    // Add white zebra crosswalks at regular intervals along the main Boulevard & major avenues
    if (isBlvd || lane.id === "ew_0" || lane.id === "ew_1") {
      const cwStep = isBlvd ? 4.4 : 5.2;
      for (let d = 2.2; d < lane.totalLen - 2.2; d += cwStep) {
        const p = sampleLanePoint(lane, d);
        const { gx, gz } = worldToNavGrid(p.x, p.z);
        if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) continue;
        const idx = gz * NAV_RES + gx;
        if (roadGrid[idx] !== 1 || parkGrid[idx] === 1 || obstacleGrid[idx] === 1) continue;
        const gy = getWalkableGroundY(p.x, p.z);
        const cR = Math.cos(p.rotY);
        const sR = Math.sin(p.rotY);
        // 4 crisp white zebra bars across the lane
        for (let b = -1.5; b <= 1.5; b += 1.0) {
          const lx = b * 0.068;
          markings.push({
            x: p.x + lx * cR,
            y: gy + 0.005,
            z: p.z - lx * sR,
            sx: 0.036,
            sy: 0.004,
            sz: 0.22,
            rotY: p.rotY,
            color: 0xf8fafc,
          });
        }
      }
    }
  });

  // 2) Alumbrado público (streetlights + warm night light pools) across Boulevard, neighborhood streets & Parque El Bosque
  const lightPools = []; // { x, y, z, size }
  const bulbHalos = [];  // { x, y, z, size }

  function addStreetLampAt(px, pz, poleH, armRotY, isTwinArm = false, isParkGlobe = false) {
    const gy = getWalkableGroundY(px, pz);
    poles.push({ x: px, y: gy + poleH * 0.5, z: pz, sx: 0.022, sy: poleH, sz: 0.022, rotY: 0, color: isParkGlobe ? 0x1e293b : 0x475569 });
    if (isParkGlobe) {
      // Classic park globe lantern
      lampBulbs.push({ x: px, y: gy + poleH + 0.025, z: pz, sx: 0.055, sy: 0.055, sz: 0.055, rotY: 0, color: 0xfef3c7 });
      bulbHalos.push({ x: px, y: gy + poleH + 0.025, z: pz, size: 0.25 });
      lightPools.push({ x: px, y: gy + 0.014, z: pz, size: 1.18 });
    } else if (isTwinArm) {
      const cR = Math.cos(armRotY);
      const sR = Math.sin(armRotY);
      canopies.push({ x: px, y: gy + poleH, z: pz, sx: 0.28, sy: 0.016, sz: 0.018, rotY: armRotY, color: 0x64748b });
      const b1x = px + 0.13 * cR;
      const b1z = pz - 0.13 * sR;
      const b2x = px - 0.13 * cR;
      const b2z = pz + 0.13 * sR;
      lampBulbs.push({ x: b1x, y: gy + poleH - 0.01, z: b1z, sx: 0.042, sy: 0.016, sz: 0.028, rotY: armRotY, color: 0xfef3c7 });
      lampBulbs.push({ x: b2x, y: gy + poleH - 0.01, z: b2z, sx: 0.042, sy: 0.016, sz: 0.028, rotY: armRotY, color: 0xfef3c7 });
      bulbHalos.push({ x: b1x, y: gy + poleH - 0.01, z: b1z, size: 0.24 });
      bulbHalos.push({ x: b2x, y: gy + poleH - 0.01, z: b2z, size: 0.24 });
      lightPools.push({ x: px, y: gy + 0.014, z: pz, size: 1.65 });
    } else {
      // Single-arm neighborhood streetlight leaning toward the asphalt street
      const cR = Math.cos(armRotY);
      const sR = Math.sin(armRotY);
      const armMidX = px + 0.075 * cR;
      const armMidZ = pz - 0.075 * sR;
      const tipX = px + 0.145 * cR;
      const tipZ = pz - 0.145 * sR;
      canopies.push({ x: armMidX, y: gy + poleH, z: armMidZ, sx: 0.16, sy: 0.015, sz: 0.016, rotY: armRotY, color: 0x64748b });
      lampBulbs.push({ x: tipX, y: gy + poleH - 0.01, z: tipZ, sx: 0.042, sy: 0.018, sz: 0.028, rotY: armRotY, color: 0xfef3c7 });
      bulbHalos.push({ x: tipX, y: gy + poleH - 0.01, z: tipZ, size: 0.23 });
      lightPools.push({ x: tipX, y: getWalkableGroundY(tipX, tipZ) + 0.014, z: tipZ, size: 1.48 });
    }
  }

  const placedLampCoords = [];
  function canPlaceLamp(px, pz, minSep = 1.9) {
    if (Math.hypot(px - mapCenter.x, pz - mapCenter.z) > mapRadius * 0.945) return false;
    for (let i = 0; i < placedLampCoords.length; i++) {
      if (Math.hypot(px - placedLampCoords[i].x, pz - placedLampCoords[i].z) < minSep) return false;
    }
    return true;
  }

  // 2a) Calle 39 Boulevard twin-arm median lamps (full length to perimeter)
  for (let wz = -18.5; wz <= 18.5; wz += 2.3) {
    const bx = getBoulevardCenterX(wz);
    if (!canPlaceLamp(bx, wz, 2.0)) continue;
    addStreetLampAt(bx, wz, 0.48, -0.23, true, false);
    placedLampCoords.push({ x: bx, z: wz });
  }

  // 2b) Neighborhood streetlamp posts along all discovered avenues & cross streets
  trafficLanes.forEach((lane) => {
    if (lane.isMain || lane.totalLen < 4.0) return;
    let sideToggle = 1;
    for (let d = 1.2; d < lane.totalLen - 1.2; d += 2.4) {
      const p = sampleLanePoint(lane, d);
      const cR = Math.cos(p.rotY);
      const sR = Math.sin(p.rotY);
      // Step laterally to the curb edge (even where houses hug tight to sidewalks!)
      const side = sideToggle;
      sideToggle *= -1;
      let curbX = p.x + side * 0.24 * cR;
      let curbZ = p.z - side * 0.24 * sR;
      let ok = false;
      for (let off = 0.18; off <= 0.44; off += 0.05) {
        const tx = p.x + side * off * cR;
        const tz = p.z - side * off * sR;
        const g = worldToNavGrid(tx, tz);
        if (g.gx >= 1 && g.gx < NAV_RES - 1 && g.gz >= 1 && g.gz < NAV_RES - 1) {
          const cIdx = g.gz * NAV_RES + g.gx;
          if (roadGrid[cIdx] === 0 && obstacleGrid[cIdx] === 0) {
            curbX = tx;
            curbZ = tz;
            ok = true;
            break;
          }
          if (roadGrid[cIdx] === 0) {
            // Place cleanly on the outer road edge right against the sidewalk curb
            curbX = p.x + side * Math.max(0.14, off - 0.04) * cR;
            curbZ = p.z - side * Math.max(0.14, off - 0.04) * sR;
            ok = true;
            break;
          }
        }
      }
      if (!ok || !canPlaceLamp(curbX, curbZ, 1.95)) continue;
      // Arm points back from curb toward the street center
      const armRot = Math.atan2(-(p.z - curbZ), p.x - curbX);
      addStreetLampAt(curbX, curbZ, 0.44, armRot, false, false);
      placedLampCoords.push({ x: curbX, z: curbZ });
    }
  });

  // 2c) Classic globe park lamps inside & around Parque El Bosque walkways
  const parkLampSpots = [
    { x: -5.2, z: -4.1 },
    { x: -3.0, z: -4.3 },
    { x: -0.9, z: -3.8 },
    { x: -5.4, z: -1.8 },
    { x: -3.2, z: -1.9 },
    { x: -1.0, z: -1.5 },
    { x: -5.2, z: 0.6 },
    { x: -2.8, z: 0.9 },
    { x: -0.9, z: 0.7 },
  ];
  parkLampSpots.forEach((sp) => {
    if (!isInCentralPark(sp.x, sp.z) || isInMiniPlanche(sp.x, sp.z, 0.25)) return;
    if (!canPlaceLamp(sp.x, sp.z, 1.4)) return;
    addStreetLampAt(sp.x, sp.z, 0.36, 0, false, true);
    placedLampCoords.push({ x: sp.x, z: sp.z });
  });

  // 2d) Universal neighborhood alumbrado público across EVERY street & block in El Bosque
  // Scans roadGrid curb boundaries directly so even side streets, cul-de-sacs & outer blocks get full streetlights!
  const cellW = mapSize.x / (NAV_RES - 1);
  const cellD = mapSize.z / (NAV_RES - 1);
  const gridMinX = mapCenter.x - mapSize.x * 0.5;
  const gridMinZ = mapCenter.z - mapSize.z * 0.5;
  const curbDirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (let gz = 4; gz < NAV_RES - 4; gz += 3) {
    for (let gx = 4; gx < NAV_RES - 4; gx += 3) {
      const idx = gz * NAV_RES + gx;
      if (roadGrid[idx] !== 1 || parkGrid[idx] === 1) continue;

      // Detect if this road cell sits right along a sidewalk/curb edge
      let edgeDx = 0;
      let edgeDz = 0;
      for (let k = 0; k < curbDirs.length; k++) {
        const nx = gx + curbDirs[k][0];
        const nz = gz + curbDirs[k][1];
        const nIdx = nz * NAV_RES + nx;
        if (roadGrid[nIdx] === 0 && parkGrid[nIdx] === 0) {
          edgeDx = curbDirs[k][0];
          edgeDz = curbDirs[k][1];
          break;
        }
      }
      if (edgeDx === 0 && edgeDz === 0) continue;

      // Place post cleanly right on the sidewalk lip (never inside a house or blocking lane center)
      const px = gridMinX + (gx + edgeDx * 0.45) * cellW;
      const pz = gridMinZ + (gz + edgeDz * 0.45) * cellD;
      if (isInCentralPark(px, pz) || isOnBoulevard(px, pz, 0.62)) continue;
      if (!canPlaceLamp(px, pz, 1.95)) continue;

      // Arm leans inward from the curb out over the asphalt street
      const armRot = Math.atan2(edgeDz, -edgeDx);
      addStreetLampAt(px, pz, 0.43, armRot, false, false);
      placedLampCoords.push({ x: px, z: pz });
    }
  }

  // 3) Costa Rican bus stop shelters (paradas de bus) placed cleanly on the sidewalk curb beside Calle 39 (never in the lane!)
  const busStopZs = [-6.2, -1.6, 4.8];
  busStopZs.forEach((wz, idx) => {
    const dir = idx % 2 === 0 ? 1 : -1;
    // Start at boulevard center and step outward past the asphalt edge onto the sidewalk curb
    let bx = getBoulevardCenterX(wz) + dir * 0.68;
    for (let stepOut = 0.62; stepOut <= 0.96; stepOut += 0.06) {
      const testX = getBoulevardCenterX(wz) + dir * stepOut;
      const g = worldToNavGrid(testX, wz);
      if (g.gx >= 1 && g.gx < NAV_RES - 1 && g.gz >= 1 && g.gz < NAV_RES - 1) {
        const cIdx = g.gz * NAV_RES + g.gx;
        if (roadGrid[cIdx] === 0 && obstacleGrid[cIdx] === 0) {
          bx = testX;
          break;
        }
      }
    }
    const { gx, gz } = worldToNavGrid(bx, wz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return;
    if (obstacleGrid[gz * NAV_RES + gx] === 1 || roadGrid[gz * NAV_RES + gx] === 1) return;
    const gy = getWalkableGroundY(bx, wz);
    const rotY = -0.23;
    const cR = Math.cos(rotY);
    const sR = Math.sin(rotY);
    // Shelter roof (blue/slate metal) + 2 posts + wooden bench
    canopies.push({ x: bx, y: gy + 0.21, z: wz, sx: 0.12, sy: 0.018, sz: 0.32, rotY, color: 0x1d4ed8 });
    poles.push({ x: bx + 0.12 * sR, y: gy + 0.105, z: wz + 0.12 * cR, sx: 0.018, sy: 0.21, sz: 0.018, rotY, color: 0x475569 });
    poles.push({ x: bx - 0.12 * sR, y: gy + 0.105, z: wz - 0.12 * cR, sx: 0.018, sy: 0.21, sz: 0.018, rotY, color: 0x475569 });
    canopies.push({ x: bx, y: gy + 0.055, z: wz, sx: 0.05, sy: 0.018, sz: 0.22, rotY, color: 0x92400e });
  });

  // 4) Wooden park benches around Parque El Bosque's central clearings & footpaths
  const benchSpots = [
    { x: -3.2, z: -2.4, rotY: -0.23 },
    { x: -1.6, z: -2.6, rotY: -0.23 + Math.PI * 0.5 },
    { x: -4.4, z: -1.3, rotY: -0.23 + Math.PI * 0.5 },
    { x: -2.1, z: 0.15, rotY: -0.23 },
    { x: -4.6, z: -3.4, rotY: -0.23 },
  ];
  benchSpots.forEach((b) => {
    if (!isInCentralPark(b.x, b.z) || isInMiniPlanche(b.x, b.z, 0.25)) return;
    const gy = getWalkableGroundY(b.x, b.z);
    // Bench seat & backrest (warm cedar wood) + dark iron legs
    canopies.push({ x: b.x, y: gy + 0.042, z: b.z, sx: 0.17, sy: 0.016, sz: 0.055, rotY: b.rotY, color: 0x92400e });
    canopies.push({ x: b.x, y: gy + 0.072, z: b.z, sx: 0.17, sy: 0.032, sz: 0.014, rotY: b.rotY, color: 0x78350f });
    poles.push({ x: b.x, y: gy + 0.021, z: b.z, sx: 0.14, sy: 0.042, sz: 0.045, rotY: b.rotY, color: 0x334155 });
  });

  const mDummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  function makeInst(list, mat, castShadow = false) {
    if (list.length === 0) return null;
    const mesh = new THREE.InstancedMesh(boxGeo, mat, list.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      mDummy.position.set(it.x, it.y, it.z);
      mDummy.rotation.set(0, it.rotY || 0, 0);
      mDummy.scale.set(it.sx, it.sy, it.sz);
      mDummy.updateMatrix();
      mesh.setMatrixAt(i, mDummy.matrix);
      cTmp.setHex(it.color);
      mesh.setColorAt(i, cTmp);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  const markMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02 });
  const poleMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.45 });
  const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.12 });
  const bulbMat = new THREE.MeshStandardMaterial({ roughness: 0.2, emissive: 0xfde68a, emissiveIntensity: 0.65 });
  streetLampBulbMat = bulbMat;

  streetDetailsGroup = new THREE.Group();
  [
    makeInst(markings, markMat, false),
    makeInst(poles, poleMat, true),
    makeInst(canopies, canopyMat, true),
    makeInst(lampBulbs, bulbMat, false),
  ].forEach((m) => {
    if (m) streetDetailsGroup.add(m);
  });

  // Soft warm radial glow pools on streets/park paths + glowing lamp halos (1 draw call each, toggled at Dusk/Night!)
  const glowCanvas = document.createElement("canvas");
  glowCanvas.width = 128;
  glowCanvas.height = 128;
  const gctx = glowCanvas.getContext("2d");
  const grad = gctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0.0, "rgba(255, 232, 163, 0.95)");
  grad.addColorStop(0.32, "rgba(255, 200, 102, 0.55)");
  grad.addColorStop(0.70, "rgba(255, 175, 70, 0.16)");
  grad.addColorStop(1.0, "rgba(255, 160, 50, 0.0)");
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, 128, 128);
  const glowTex = new THREE.CanvasTexture(glowCanvas);
  glowTex.colorSpace = THREE.SRGBColorSpace;

  streetLightHaloMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  if (lightPools.length > 0) {
    const poolGeo = new THREE.PlaneGeometry(1, 1);
    poolGeo.rotateX(-Math.PI * 0.5);
    streetLightHaloMesh = new THREE.InstancedMesh(poolGeo, streetLightHaloMat, lightPools.length);
    for (let i = 0; i < lightPools.length; i++) {
      const lp = lightPools[i];
      mDummy.position.set(lp.x, lp.y, lp.z);
      mDummy.rotation.set(0, 0, 0);
      mDummy.scale.set(lp.size, 1, lp.size);
      mDummy.updateMatrix();
      streetLightHaloMesh.setMatrixAt(i, mDummy.matrix);
    }
    streetLightHaloMesh.instanceMatrix.needsUpdate = true;
    streetLightHaloMesh.visible = false;
    streetDetailsGroup.add(streetLightHaloMesh);
  }

  if (bulbHalos.length > 0) {
    const bulbGeo = new THREE.SphereGeometry(0.5, 8, 8);
    streetLightBulbHaloMesh = new THREE.InstancedMesh(bulbGeo, streetLightHaloMat, bulbHalos.length);
    for (let i = 0; i < bulbHalos.length; i++) {
      const bh = bulbHalos[i];
      mDummy.position.set(bh.x, bh.y, bh.z);
      mDummy.rotation.set(0, 0, 0);
      mDummy.scale.setScalar(bh.size);
      mDummy.updateMatrix();
      streetLightBulbHaloMesh.setMatrixAt(i, mDummy.matrix);
    }
    streetLightBulbHaloMesh.instanceMatrix.needsUpdate = true;
    streetLightBulbHaloMesh.visible = false;
    streetDetailsGroup.add(streetLightBulbHaloMesh);
  }

  scene.add(streetDetailsGroup);
}

// =========================================================================
// PHASE 4: DAY/DUSK/NIGHT CYCLE, STROLLING NEIGHBORS, FAUNA & LANDMARKS
// =========================================================================
let timeOfDayMode = "day"; // "day" | "dusk" | "night"

function applyTimeOfDay(mode) {
  timeOfDayMode = mode;
  if (mode === "dusk") {
    // Soft cinematic golden-rose Costa Rican sunset
    scene.background.setHex(0xe2a784);
    scene.fog.color.setHex(0xdca88a);
    hemiLight.color.setHex(0xffe1be);
    hemiLight.groundColor.setHex(0x43354a);
    hemiLight.intensity = 0.94;
    sunLight.color.setHex(0xffb47a);
    sunLight.intensity = 1.32;
    sunLight.position.set(-28, 17, 22);
    renderer.toneMappingExposure = 1.02;
    if (neighborhoodWindowGlassMat) {
      neighborhoodWindowGlassMat.emissive.setHex(0xffb74d);
      neighborhoodWindowGlassMat.emissiveIntensity = 0.72;
    }
    if (streetLampBulbMat) streetLampBulbMat.emissiveIntensity = 2.1;
    if (streetLightHaloMat) streetLightHaloMat.opacity = 0.42;
    if (streetLightHaloMesh) streetLightHaloMesh.visible = true;
    if (streetLightBulbHaloMesh) streetLightBulbHaloMesh.visible = true;
    nightGlowLights.forEach((l) => { l.intensity = 1.1; });
  } else if (mode === "night") {
    // Crisp moonlit night with glowing golden windows & readable streets/park
    scene.background.setHex(0x111c33);
    scene.fog.color.setHex(0x16223c);
    hemiLight.color.setHex(0x8aa4c8);
    hemiLight.groundColor.setHex(0x25334a);
    hemiLight.intensity = 0.78;
    sunLight.color.setHex(0xa8ccf8);
    sunLight.intensity = 0.68;
    sunLight.position.set(-18, 34, -22);
    renderer.toneMappingExposure = 0.98;
    if (neighborhoodWindowGlassMat) {
      neighborhoodWindowGlassMat.emissive.setHex(0xffc966);
      neighborhoodWindowGlassMat.emissiveIntensity = 1.25;
    }
    if (streetLampBulbMat) streetLampBulbMat.emissiveIntensity = 3.4;
    if (streetLightHaloMat) streetLightHaloMat.opacity = 0.78;
    if (streetLightHaloMesh) streetLightHaloMesh.visible = true;
    if (streetLightBulbHaloMesh) streetLightBulbHaloMesh.visible = true;
    nightGlowLights.forEach((l) => { l.intensity = 2.3; });
  } else {
    // Crisp Costa Rican daylight
    scene.background.setHex(0xcbe5f6);
    scene.fog.color.setHex(0xd9ebf7);
    hemiLight.color.setHex(0xf0f9ff);
    hemiLight.groundColor.setHex(0x3b593f);
    hemiLight.intensity = 1.05;
    sunLight.color.setHex(0xfff6e0);
    sunLight.intensity = 1.65;
    sunLight.position.set(22, 38, 18);
    renderer.toneMappingExposure = 1.06;
    if (neighborhoodWindowGlassMat) {
      neighborhoodWindowGlassMat.emissive.setHex(0x000000);
      neighborhoodWindowGlassMat.emissiveIntensity = 0;
    }
    if (streetLampBulbMat) streetLampBulbMat.emissiveIntensity = 0.65;
    if (streetLightHaloMat) streetLightHaloMat.opacity = 0;
    if (streetLightHaloMesh) streetLightHaloMesh.visible = false;
    if (streetLightBulbHaloMesh) streetLightBulbHaloMesh.visible = false;
    nightGlowLights.forEach((l) => { l.intensity = 0; });
  }
  if (valleHorizon) {
    valleHorizon.setTimeOfDay(mode);
  }
}

function createElBosqueLandmarks() {
  const landmarkGroup = new THREE.Group();

  // 1) Costa Rican Octagonal Park Kiosk (Glorieta) in Parque El Bosque
  const kioskSpot = findNearestWalkable(-4.65, -2.55, 1.5);
  if (isInCentralPark(kioskSpot.x, kioskSpot.z)) {
    const kGroup = new THREE.Group();
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xe7e2d8, roughness: 0.85 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c4a2d, roughness: 0.78 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xb8482f, roughness: 0.68 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.35 });

    // Raised octagonal stone base
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.09, 8), stoneMat);
    base.position.y = 0.045;
    base.castShadow = true;
    base.receiveShadow = true;
    kGroup.add(base);

    // 8 slim wooden pillars + decorative iron railing
    const pillarGeo = new THREE.CylinderGeometry(0.018, 0.022, 0.34, 6);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const p = new THREE.Mesh(pillarGeo, woodMat);
      p.position.set(Math.cos(ang) * 0.35, 0.25, Math.sin(ang) * 0.35);
      p.castShadow = true;
      kGroup.add(p);
    }
    const rail = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.012, 6, 8), railMat);
    rail.rotation.x = Math.PI * 0.5;
    rail.position.y = 0.16;
    kGroup.add(rail);

    // Warm terracotta octagonal peaked roof + finial
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.22, 8), roofMat);
    roof.position.y = 0.52;
    roof.castShadow = true;
    kGroup.add(roof);

    // Warm golden kiosk lantern light (activates at Dusk/Night)
    const kLight = new THREE.PointLight(0xffb74d, 0, 3.2, 1.8);
    kLight.position.set(0, 0.34, 0);
    kGroup.add(kLight);
    nightGlowLights.push(kLight);

    kGroup.position.set(kioskSpot.x, kioskSpot.y, kioskSpot.z);
    landmarkGroup.add(kGroup);
  }

  // 2) Waving Guía y Scout Flagpole right beside the Central Park Base Camp
  const campCenter = zoneWorldPositions.get("fogon") || new THREE.Vector3(-2.4, DEFAULT_GROUND_Y, -1.6);
  const flagSpot = findNearestWalkable(campCenter.x - 0.55, campCenter.z - 0.45, 1.4);
  const flagGroup = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.65 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.72, 8), poleMat);
  pole.position.y = 0.36;
  pole.castShadow = true;
  flagGroup.add(pole);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.6, roughness: 0.3 }));
  finial.position.y = 0.73;
  flagGroup.add(finial);

  // Costa Rica Guía y Scout tricolor/scarf flag
  const flagCanvas = document.createElement("canvas");
  flagCanvas.width = 64;
  flagCanvas.height = 40;
  const fctx = flagCanvas.getContext("2d");
  fctx.fillStyle = "#16a34a";
  fctx.fillRect(0, 0, 64, 40);
  fctx.fillStyle = "#0033a0";
  fctx.fillRect(0, 0, 64, 14);
  fctx.fillStyle = "#facc15";
  fctx.fillRect(0, 14, 64, 4);
  fctx.beginPath();
  fctx.arc(32, 27, 7, 0, Math.PI * 2);
  fctx.fill();
  const flagTex = new THREE.CanvasTexture(flagCanvas);
  flagTex.colorSpace = THREE.SRGBColorSpace;
  const flagMat = new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.6 });
  scoutFlagCloth = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.15, 6, 2), flagMat);
  scoutFlagCloth.position.set(0.125, 0.62, 0);
  flagGroup.add(scoutFlagCloth);

  flagGroup.position.set(flagSpot.x, flagSpot.y, flagSpot.z);
  landmarkGroup.add(flagGroup);

  // 3) Golden-Bronze Cross on the real El Bosque Church roof
  if (churchPeakPos) {
    const crossGroup = new THREE.Group();
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.32, metalness: 0.65 });
    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.34, 0.036), goldMat);
    vBar.position.y = 0.17;
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.036, 0.036), goldMat);
    hBar.position.y = 0.24;
    crossGroup.add(vBar, hBar);
    crossGroup.position.set(churchPeakPos.x, churchPeakPos.y, churchPeakPos.z);
    crossGroup.rotation.y = -0.23;
    landmarkGroup.add(crossGroup);
  }

  // Warm ambient night glow lights at Central Park campfire & Boulevard
  const campNightLight = new THREE.PointLight(0xff9e44, 0, 4.5, 1.6);
  campNightLight.position.set(campCenter.x, campCenter.y + 0.45, campCenter.z);
  landmarkGroup.add(campNightLight);
  nightGlowLights.push(campNightLight);

  const blvdLight = new THREE.PointLight(0xfde68a, 0, 5.0, 1.5);
  blvdLight.position.set(getBoulevardCenterX(-1.5), 1.75, -1.5);
  landmarkGroup.add(blvdLight);
  nightGlowLights.push(blvdLight);

  scene.add(landmarkGroup);
}

function initNeighborhoodWalkers() {
  const rng = createSeededRng(33109);
  const shirtColors = [0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0x8b5cf6, 0xec4899, 0x14b8a6, 0xf97316];
  const pantsColors = [0x1e293b, 0x334155, 0x475569, 0x3f3f46];
  const skinColors = [0xf1c27d, 0xe0ac69, 0xc68642, 0xffdbac];

  const routes = [
    // Park perimeter & internal footpaths
    [
      { x: -4.8, z: -3.6 },
      { x: -1.4, z: -3.4 },
      { x: -1.2, z: 0.4 },
      { x: -4.9, z: 0.2 },
    ],
    [
      { x: -3.6, z: -4.1 },
      { x: -2.0, z: -2.2 },
      { x: -3.2, z: -0.6 },
      { x: -5.1, z: -2.0 },
    ],
    // Boulevard Calle 39 pedestrian stroll
    [
      { x: getBoulevardCenterX(-7.5) - 0.55, z: -7.5 },
      { x: getBoulevardCenterX(5.5) - 0.55, z: 5.5 },
    ],
    [
      { x: getBoulevardCenterX(6.0) + 0.55, z: 6.0 },
      { x: getBoulevardCenterX(-6.5) + 0.55, z: -6.5 },
    ],
  ];

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const headGeo = new THREE.SphereGeometry(0.5, 8, 8);
  const walkerGroup = new THREE.Group();
  neighborhoodWalkers.length = 0;

  for (let i = 0; i < 10; i++) {
    const route = routes[i % routes.length];
    const g = new THREE.Group();
    const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColors[i % shirtColors.length], roughness: 0.72 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColors[i % pantsColors.length], roughness: 0.8 });
    const skinMat = new THREE.MeshStandardMaterial({ color: skinColors[i % skinColors.length], roughness: 0.7 });

    const legs = new THREE.Mesh(boxGeo, pantsMat);
    legs.scale.set(0.042, 0.068, 0.032);
    legs.position.y = 0.034;
    const torso = new THREE.Mesh(boxGeo, shirtMat);
    torso.scale.set(0.052, 0.066, 0.036);
    torso.position.y = 0.098;
    const head = new THREE.Mesh(headGeo, skinMat);
    head.scale.setScalar(0.042);
    head.position.y = 0.152;
    g.add(legs, torso, head);
    g.castShadow = true;

    walkerGroup.add(g);
    neighborhoodWalkers.push({
      mesh: g,
      route,
      segIdx: Math.floor(rng() * route.length),
      t: rng(),
      speed: 0.24 + rng() * 0.12,
      phase: rng() * Math.PI * 2,
    });
  }
  scene.add(walkerGroup);
}

function updateNeighborhoodWalkers(dt, elapsed) {
  for (let i = 0; i < neighborhoodWalkers.length; i++) {
    const w = neighborhoodWalkers[i];
    const p0 = w.route[w.segIdx];
    const p1 = w.route[(w.segIdx + 1) % w.route.length];
    const segLen = Math.max(0.2, Math.hypot(p1.x - p0.x, p1.z - p0.z));
    w.t += (w.speed * dt) / segLen;
    if (w.t >= 1) {
      w.t -= 1;
      w.segIdx = (w.segIdx + 1) % w.route.length;
    }
    const a = w.route[w.segIdx];
    const b = w.route[(w.segIdx + 1) % w.route.length];
    const wx = a.x + (b.x - a.x) * w.t;
    const wz = a.z + (b.z - a.z) * w.t;
    const gy = getWalkableGroundY(wx, wz);
    const bob = Math.abs(Math.sin(elapsed * 7.5 + w.phase)) * 0.012;
    w.mesh.position.set(wx, gy + bob, wz);
    w.mesh.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
  }
}

function initParkFauna() {
  const rng = createSeededRng(91204);
  const faunaGroup = new THREE.Group();
  parkFauna.length = 0;

  const wingGeo = new THREE.BoxGeometry(1, 0.08, 0.35);
  const birdColors = [0x38bdf8, 0xfacc15, 0xf8fafc, 0x94a3b8];
  const butterflyColors = [0x3b82f6, 0xf59e0b, 0xec4899, 0xa855f7, 0x22c55e];

  // 8 soaring birds circling gracefully over Parque El Bosque treetops
  for (let i = 0; i < 8; i++) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: birdColors[i % birdColors.length], roughness: 0.6 });
    const wingL = new THREE.Mesh(wingGeo, mat);
    wingL.scale.set(0.055, 0.08, 0.028);
    wingL.position.x = -0.026;
    const wingR = new THREE.Mesh(wingGeo, mat);
    wingR.scale.set(0.055, 0.08, 0.028);
    wingR.position.x = 0.026;
    g.add(wingL, wingR);
    faunaGroup.add(g);

    parkFauna.push({
      kind: "bird",
      mesh: g,
      wingL,
      wingR,
      cx: -3.0 + (rng() - 0.5) * 3.0,
      cz: -1.8 + (rng() - 0.5) * 3.0,
      radius: 1.4 + rng() * 2.2,
      baseY: 2.35 + rng() * 0.85,
      ang: rng() * Math.PI * 2,
      speed: (0.35 + rng() * 0.25) * (rng() > 0.5 ? 1 : -1),
      phase: rng() * Math.PI * 2,
    });
  }

  // 6 colorful Costa Rican Morpho / tropical butterflies fluttering near park flowers
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: butterflyColors[i % butterflyColors.length], roughness: 0.4, side: THREE.DoubleSide });
    const wingL = new THREE.Mesh(wingGeo, mat);
    wingL.scale.set(0.028, 0.06, 0.024);
    wingL.position.x = -0.013;
    const wingR = new THREE.Mesh(wingGeo, mat);
    wingR.scale.set(0.028, 0.06, 0.024);
    wingR.position.x = 0.013;
    g.add(wingL, wingR);
    faunaGroup.add(g);

    parkFauna.push({
      kind: "butterfly",
      mesh: g,
      wingL,
      wingR,
      cx: -3.1 + (rng() - 0.5) * 3.6,
      cz: -1.6 + (rng() - 0.5) * 3.6,
      radius: 0.35 + rng() * 0.55,
      baseY: 1.38 + rng() * 0.22,
      ang: rng() * Math.PI * 2,
      speed: 1.1 + rng() * 0.7,
      phase: rng() * Math.PI * 2,
    });
  }

  scene.add(faunaGroup);
}

function updateParkFauna(dt, elapsed) {
  for (let i = 0; i < parkFauna.length; i++) {
    const f = parkFauna[i];
    f.ang += f.speed * dt;
    const x = f.cx + Math.cos(f.ang) * f.radius;
    const z = f.cz + Math.sin(f.ang) * f.radius;
    const y = f.baseY + Math.sin(elapsed * (f.kind === "bird" ? 1.8 : 4.2) + f.phase) * (f.kind === "bird" ? 0.12 : 0.06);
    f.mesh.position.set(x, y, z);
    f.mesh.rotation.y = Math.atan2(-Math.sin(f.ang) * f.speed, Math.cos(f.ang) * f.speed);

    const flap = Math.sin(elapsed * (f.kind === "bird" ? 10 : 18) + f.phase) * (f.kind === "bird" ? 0.45 : 0.75);
    f.wingL.rotation.z = flap;
    f.wingR.rotation.z = -flap;
  }
}

function findNearestWalkable(wx, wz, maxRadius = 6.0) {
  if (isWalkable(wx, wz)) return new THREE.Vector3(wx, getWalkableGroundY(wx, wz), wz);
  const step = 0.22;
  for (let r = step; r <= maxRadius; r += step) {
    const samples = Math.max(12, Math.round((Math.PI * 2 * r) / step));
    for (let i = 0; i < samples; i++) {
      const ang = (i / samples) * Math.PI * 2;
      const cx = wx + Math.cos(ang) * r;
      const cz = wz + Math.sin(ang) * r;
      if (isWalkable(cx, cz)) {
        return new THREE.Vector3(cx, getWalkableGroundY(cx, cz), cz);
      }
    }
  }
  return new THREE.Vector3(wx, DEFAULT_GROUND_Y, wz);
}

// --- 3D VOLUMETRIC WHITE FOG OF WAR (PERMANENT PER GROUP) ---
const FOG_RES = 256;
const fogCanvas = document.createElement("canvas");
fogCanvas.width = FOG_RES;
fogCanvas.height = FOG_RES;
const fogCtx = fogCanvas.getContext("2d", { willReadFrequently: true });
let fogTexture = null;
let fogLoaded = true;
let fogVisible = true;
let inBattleFogMode = false;
let minigames = null;
let community = null;
let zoneChallenges = null;
const fogLayerMeshes = [];
const fogLayerMaterials = [];
let cloudPuffMesh = null;
const cloudPuffs = [];
const dummyObj = new THREE.Object3D();

const volumetricFogVertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const volumetricFogFragmentShader = `
  uniform sampler2D uFogMask;
  uniform float uTime;
  uniform vec2 uDrift;
  uniform float uOpacity;
  uniform float uNoiseScale;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.04 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    // Only alpha from persistent fog mask matters (compatible with any saved mask)
    float maskAlpha = texture2D(uFogMask, vUv).a;
    if (maskAlpha < 0.02) discard;

    // Circular soft edge around map perimeter
    float edgeDist = length(vUv - 0.5) * 2.0;
    float circleFade = 1.0 - smoothstep(0.86, 1.02, edgeDist);

    vec2 cloudUv = vUv * uNoiseScale + uDrift * uTime;
    float n1 = fbm(cloudUv);
    float n2 = fbm(cloudUv * 1.8 - uDrift * uTime * 0.6);
    float billow = smoothstep(0.22, 0.85, n1 * 0.65 + n2 * 0.35);

    // Sunlit cloud white with gentle cool mountain-mist shading
    vec3 shadowMist = vec3(0.84, 0.90, 0.96);
    vec3 sunlitWhite = vec3(0.99, 0.995, 1.0);
    vec3 col = mix(shadowMist, sunlitWhite, billow);

    float finalAlpha = maskAlpha * circleFade * uOpacity * (0.68 + 0.32 * billow);
    gl_FragColor = vec4(col, finalAlpha);
  }
`;

function initFogOfWar() {
  if (!terrainBounds) return;

  fogTexture = new THREE.CanvasTexture(fogCanvas);
  fogTexture.minFilter = THREE.LinearFilter;
  fogTexture.magFilter = THREE.LinearFilter;
  resetFogCanvas();

  // 1) Three stacked parallax white volumetric mist layers hugging rooftops/treetops
  const planeW = mapSize.x * 1.15;
  const planeD = mapSize.z * 1.15;
  const layerConfigs = [
    { y: 1.42, opacity: 0.72, scale: 9.0, drift: new THREE.Vector2(0.014, 0.008) },
    { y: 1.66, opacity: 0.56, scale: 6.5, drift: new THREE.Vector2(-0.011, 0.012) },
    { y: 1.90, opacity: 0.40, scale: 4.5, drift: new THREE.Vector2(0.009, -0.010) },
  ];

  layerConfigs.forEach((cfg, idx) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uFogMask: { value: fogTexture },
        uTime: { value: 0 },
        uDrift: { value: cfg.drift },
        uOpacity: { value: cfg.opacity },
        uNoiseScale: { value: cfg.scale },
      },
      vertexShader: volumetricFogVertexShader,
      fragmentShader: volumetricFogFragmentShader,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeD), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(mapCenter.x, cfg.y, mapCenter.z);
    mesh.renderOrder = 2 + idx;
    scene.add(mesh);
    fogLayerMeshes.push(mesh);
    fogLayerMaterials.push(mat);
  });

  // 2) Instanced 3D white cumulus cloud puffs across the circular map
  initVolumetricCloudPuffs();

  reloadGroupFogVisuals();
}

function initVolumetricCloudPuffs() {
  cloudPuffs.length = 0;
  const spacing = 1.25;
  const maxR = mapRadius * 1.02;

  for (let wx = mapCenter.x - maxR; wx <= mapCenter.x + maxR; wx += spacing) {
    for (let wz = mapCenter.z - maxR; wz <= mapCenter.z + maxR; wz += spacing) {
      const jx = wx + (Math.random() - 0.5) * spacing * 0.65;
      const jz = wz + (Math.random() - 0.5) * spacing * 0.65;
      if (Math.hypot(jx - mapCenter.x, jz - mapCenter.z) > maxR) continue;

      const baseScale = 0.55 + Math.random() * 0.38;
      cloudPuffs.push({
        x: jx,
        y: 1.54 + Math.random() * 0.34,
        z: jz,
        baseScale,
        currentScale: baseScale,
        targetScale: baseScale,
        rotY: Math.random() * Math.PI * 2,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  const puffGeom = new THREE.SphereGeometry(0.72, 10, 8);
  puffGeom.scale(1.18, 0.38, 1.12); // Smooth, soft 3D cumulus cloud pillows
  const puffMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 0.22,
    roughness: 0.96,
    metalness: 0.0,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });

  cloudPuffMesh = new THREE.InstancedMesh(puffGeom, puffMat, cloudPuffs.length);
  cloudPuffMesh.renderOrder = 6;
  scene.add(cloudPuffMesh);
}

function worldToFogPixel(worldX, worldZ) {
  const u = (worldX - (mapCenter.x - mapSize.x * 0.575)) / (mapSize.x * 1.15);
  const v = (worldZ - (mapCenter.z - mapSize.z * 0.575)) / (mapSize.z * 1.15);
  return {
    px: THREE.MathUtils.clamp(Math.floor(u * FOG_RES), 0, FOG_RES - 1),
    py: THREE.MathUtils.clamp(Math.floor(v * FOG_RES), 0, FOG_RES - 1),
  };
}

function syncCloudPuffsFromFogCanvas(instant = false) {
  if (!cloudPuffMesh || cloudPuffs.length === 0) return;
  const imgData = fogCtx.getImageData(0, 0, FOG_RES, FOG_RES).data;
  for (let i = 0; i < cloudPuffs.length; i++) {
    const p = cloudPuffs[i];
    const { px, py } = worldToFogPixel(p.x, p.z);
    const alpha = imgData[(py * FOG_RES + px) * 4 + 3];
    const fogFactor = THREE.MathUtils.clamp((alpha - 70) / 140, 0, 1);
    p.targetScale = p.baseScale * fogFactor;
    if (instant) p.currentScale = p.targetScale;
  }
}

function loadFogFromDataUrl(dataUrl, onDone = null) {
  fogLoaded = false;
  const img = new Image();
  img.onload = () => {
    fogCtx.globalCompositeOperation = "source-over";
    fogCtx.clearRect(0, 0, FOG_RES, FOG_RES);
    fogCtx.drawImage(img, 0, 0, FOG_RES, FOG_RES);
    fogLoaded = true;
    if (Array.isArray(state.fogReveals) && state.fogReveals.length > 0) {
      applyFogReveals(state.fogReveals, true);
    }
    paintFogReveal(playerPos.x, playerPos.z, 20);
    if (fogTexture) fogTexture.needsUpdate = true;
    syncCloudPuffsFromFogCanvas(true);
    updateExplorePercentage();
    if (onDone) onDone();
  };
  img.src = dataUrl;
}

function fogCellKeyLocal(x, z) {
  return `${Math.round(x * 2)},${Math.round(z * 2)}`;
}

let appliedFogCells = new Set();
let pendingFogReveals = [];
let fogSyncTimer = null;

function applyFogReveals(reveals, syncCloudsNow = false) {
  if (!terrainBounds || inBattleFogMode || !Array.isArray(reveals) || reveals.length === 0) return;
  let changed = false;
  for (let i = 0; i < reveals.length; i++) {
    const pt = reveals[i];
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const x = Number(pt[0]);
    const z = Number(pt[1]);
    const r = Number(pt[2]) || 20;
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const key = fogCellKeyLocal(x, z);
    if (!appliedFogCells.has(key)) {
      appliedFogCells.add(key);
      paintFogReveal(x, z, r);
      changed = true;
    }
  }
  if (changed) {
    if (syncCloudsNow) syncCloudPuffsFromFogCanvas(true);
    updateExplorePercentage();
  }
}

function reloadGroupFogVisuals() {
  if (!terrainBounds || inBattleFogMode) return;
  appliedFogCells.clear();
  resetFogCanvas();
  if (state.fogDataUrl) {
    loadFogFromDataUrl(state.fogDataUrl);
  } else {
    fogLoaded = true;
    if (Array.isArray(state.fogReveals) && state.fogReveals.length > 0) {
      applyFogReveals(state.fogReveals, true);
    }
    revealAtWorldPos(playerPos.x, playerPos.z, true);
    syncCloudPuffsFromFogCanvas(true);
    updateExplorePercentage();
  }
}

function flushPendingFogReveals() {
  if (fogSyncTimer) {
    clearTimeout(fogSyncTimer);
    fogSyncTimer = null;
  }
  if (pendingFogReveals.length === 0) return;
  const batch = pendingFogReveals.splice(0, pendingFogReveals.length);
  fetch("/api/group/fog", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      group: session.groupNumber,
      clientId: CLIENT_ID,
      reveals: batch,
    }),
  }).catch(() => {
    hasPendingOfflineSync = true;
  });
}

function queueFogRevealForServer(worldX, worldZ, radiusPx = 20, immediate = false) {
  const x = Math.round(worldX * 100) / 100;
  const z = Math.round(worldZ * 100) / 100;
  const key = fogCellKeyLocal(x, z);
  state.fogReveals = Array.isArray(state.fogReveals) ? state.fogReveals : [];
  if (!appliedFogCells.has(key)) {
    appliedFogCells.add(key);
    const entry = [x, z, radiusPx];
    if (state.fogReveals.length < 6000) {
      state.fogReveals.push(entry);
    }
    pendingFogReveals.push(entry);
  }
  if (immediate) {
    flushPendingFogReveals();
  } else if (!fogSyncTimer && pendingFogReveals.length > 0) {
    fogSyncTimer = setTimeout(flushPendingFogReveals, 700);
  }
}

function resetFogCanvas() {
  fogCtx.globalCompositeOperation = "source-over";
  fogCtx.clearRect(0, 0, FOG_RES, FOG_RES);
  fogCtx.fillStyle = "rgba(255, 255, 255, 1.0)";
  fogCtx.fillRect(0, 0, FOG_RES, FOG_RES);
  if (fogTexture) fogTexture.needsUpdate = true;
}

function paintFogReveal(worldX, worldZ, radiusPx = 20) {
  if (!terrainBounds) return;
  const u = (worldX - (mapCenter.x - mapSize.x * 0.575)) / (mapSize.x * 1.15);
  const v = (worldZ - (mapCenter.z - mapSize.z * 0.575)) / (mapSize.z * 1.15);
  const px = u * FOG_RES;
  const py = v * FOG_RES;

  fogCtx.save();
  fogCtx.globalCompositeOperation = "destination-out";
  const grad = fogCtx.createRadialGradient(px, py, radiusPx * 0.4, px, py, radiusPx);
  grad.addColorStop(0, "rgba(0,0,0,1)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  fogCtx.fillStyle = grad;
  fogCtx.beginPath();
  fogCtx.arc(px, py, radiusPx, 0, Math.PI * 2);
  fogCtx.fill();
  fogCtx.restore();

  if (fogTexture) fogTexture.needsUpdate = true;

  // Quickly clear nearby 3D cloud puffs with generous sightline clearance
  const clearWorldRadius = (radiusPx / FOG_RES) * mapSize.x * 1.15 * 1.12;
  for (let i = 0; i < cloudPuffs.length; i++) {
    const p = cloudPuffs[i];
    if (p.targetScale <= 0.001) continue;
    const d = Math.hypot(p.x - worldX, p.z - worldZ);
    if (d < clearWorldRadius) {
      p.targetScale = 0;
    }
  }
}

let lastRevealPos = null;
let lastFogSaveTime = 0;

function revealAtWorldPos(worldX, worldZ, forceSave = false) {
  if (!fogLoaded) return;
  if (inBattleFogMode) {
    // In battle mode (Robando la Caza), reveal ONLY the battle fog circle without overwriting saved group exploration!
    paintFogReveal(worldX, worldZ, 13);
    return;
  }
  paintFogReveal(worldX, worldZ, 20);
  const dist = lastRevealPos
    ? Math.hypot(lastRevealPos.x - worldX, lastRevealPos.z - worldZ)
    : 999;
  const now = performance.now();
  if (forceSave || (dist > 0.55 && now - lastFogSaveTime > 350)) {
    lastRevealPos = { x: worldX, z: worldZ };
    lastFogSaveTime = now;
    queueFogRevealForServer(worldX, worldZ, 20, forceSave);
    state.fogDataUrl = fogCanvas.toDataURL("image/png");
    saveGroupState();
    updateExplorePercentage();
  }
}

function updateExplorePercentage() {
  try {
    const imgData = fogCtx.getImageData(0, 0, FOG_RES, FOG_RES).data;
    let cleared = 0;
    const total = FOG_RES * FOG_RES;
    for (let i = 3; i < imgData.length; i += 16) {
      if (imgData[i] < 120) cleared++;
    }
    const pct = Math.min(100, Math.max(1, Math.round((cleared / (total / 4)) * 100)));
    exploreDisplayEl.textContent = `${pct}%`;
  } catch {
    exploreDisplayEl.textContent = "—";
  }
}

// --- LOAD 3D MAP MODEL (700m x 700m EL BOSQUE + NEIGHBORHOOD) ---
const loader = new OBJLoader();
loader.load(
  "./assets/el_bosque_terraprinter.com.obj",
  (obj) => {
    loadingStatus.textContent = "Calibrando escala 700m, calles y niebla blanca 3D...";
    loadingBar.style.width = "100%";

    // Auto-orient upright TerraPrinter OBJ onto horizontal X-Z ground plane
    const initialBox = new THREE.Box3().setFromObject(obj);
    const initialSize = new THREE.Vector3();
    initialBox.getSize(initialSize);
    if (initialSize.z < initialSize.y * 0.6) {
      obj.rotation.x = -Math.PI / 2;
      obj.updateMatrixWorld(true);
    }

    const rawBox = new THREE.Box3().setFromObject(obj);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);
    const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z) || 1;
    const scale = MAP_WORLD_SIZE / maxDim;
    obj.scale.setScalar(scale);

    obj.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(obj);
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);

    obj.position.x -= center.x;
    obj.position.z -= center.z;
    obj.position.y -= scaledBox.min.y;
    obj.updateMatrixWorld(true);

    terrainMeshRoot = obj;
    terrainBounds = new THREE.Box3().setFromObject(obj);
    terrainBounds.getCenter(mapCenter);
    terrainBounds.getSize(mapSize);
    mapRadius = Math.min(mapSize.x, mapSize.z) * 0.5;

    // Build fast O(1) collision, road, park-cluster & street-height grid FIRST so coloring knows every park
    buildNavigationGrid(obj);

    // Semantic vertex coloring:
    // - Inside ANY park (Parque El Bosque + auto-detected parks):
    //   * Raised lawn (1.12..1.31) -> Lush green grass
    //   * Recessed footpaths (0.72..1.11) -> Concrete gray walkways
    // - Outside parks:
    //   * Raised streets (1.12..1.31) -> Crisp asphalt gray + curb
    //   * Base urban blocks -> Warm sidewalk/yard earth
    // - Elevated (>1.32): Tropical trees vs existing buildings/roofs
    const cPlaque = new THREE.Color(0x3a434a);
    const cStreet = new THREE.Color(0x4b5563);
    const cStreetCurb = new THREE.Color(0x7c8591);
    const cParkGrass = new THREE.Color(0x3e9145);
    const cParkPath = new THREE.Color(0x8e969e);
    const cUrbanBlock = new THREE.Color(0x8c9b84);
    const cTreeLow = new THREE.Color(0x25622e);
    const cTreeHigh = new THREE.Color(0x3f8c42);
    const cWall = new THREE.Color(0xe6dfd3);
    const cRoofWarm = new THREE.Color(0xb8523a);
    const cRoofGreen = new THREE.Color(0x366952);
    const tmp = new THREE.Color();

    obj.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;

      const geom = child.geometry;
      geom.computeVertexNormals();
      const posAttr = geom.attributes.position;
      const normAttr = geom.attributes.normal;
      const colors = new Float32Array(posAttr.count * 3);
      const worldV0 = new THREE.Vector3();
      const worldV1 = new THREE.Vector3();
      const worldV2 = new THREE.Vector3();
      const edge1 = new THREE.Vector3();
      const edge2 = new THREE.Vector3();
      const faceNormal = new THREE.Vector3();

      // OBJLoader outputs non-indexed triangles: keep original street/terrain coloring intact,
      // and use true world-space face normals ONLY for elevated buildings/trees (> OBSTACLE_HEIGHT_THRESHOLD).
      for (let i = 0; i < posAttr.count; i += 3) {
        if (i + 2 >= posAttr.count) break;
        worldV0.fromBufferAttribute(posAttr, i).applyMatrix4(child.matrixWorld);
        worldV1.fromBufferAttribute(posAttr, i + 1).applyMatrix4(child.matrixWorld);
        worldV2.fromBufferAttribute(posAttr, i + 2).applyMatrix4(child.matrixWorld);

        const cx = (worldV0.x + worldV1.x + worldV2.x) / 3;
        const cy = (worldV0.y + worldV1.y + worldV2.y) / 3;
        const cz = (worldV0.z + worldV1.z + worldV2.z) / 3;
        const origUpDot = normAttr
          ? (Math.abs(normAttr.getY(i)) + Math.abs(normAttr.getY(i + 1)) + Math.abs(normAttr.getY(i + 2))) / 3
          : 1;

        const inPark = isInAnyPark(cx, cz);
        const onBlvd = isOnBoulevard(cx, cz, 0.72);

        if (cy < 0.72) {
          tmp.copy(cPlaque);
        } else if (inPark && cy <= OBSTACLE_HEIGHT_THRESHOLD) {
          tmp.copy(cy < 1.16 ? cParkGrass : cParkPath);
          // Rasterize every green park / park-footpath triangle directly onto parkGrid & clear roadGrid
          // so NO parked or moving vehicle can ever spawn on any corner of a giant park triangle!
          const pMinX = mapCenter.x - mapSize.x * 0.5;
          const pMinZ = mapCenter.z - mapSize.z * 0.5;
          const pScaleX = (NAV_RES - 1) / mapSize.x;
          const pScaleZ = (NAV_RES - 1) / mapSize.z;
          const pg0x = (worldV0.x - pMinX) * pScaleX;
          const pg0z = (worldV0.z - pMinZ) * pScaleZ;
          const pg1x = (worldV1.x - pMinX) * pScaleX;
          const pg1z = (worldV1.z - pMinZ) * pScaleZ;
          const pg2x = (worldV2.x - pMinX) * pScaleX;
          const pg2z = (worldV2.z - pMinZ) * pScaleZ;
          const gx0 = Math.max(0, Math.floor(Math.min(pg0x, pg1x, pg2x)));
          const gx1 = Math.min(NAV_RES - 1, Math.ceil(Math.max(pg0x, pg1x, pg2x)));
          const gz0 = Math.max(0, Math.floor(Math.min(pg0z, pg1z, pg2z)));
          const gz1 = Math.min(NAV_RES - 1, Math.ceil(Math.max(pg0z, pg1z, pg2z)));
          const smallParkTri = gx1 - gx0 <= 1 && gz1 - gz0 <= 1;
          for (let pgz = gz0; pgz <= gz1; pgz++) {
            for (let pgx = gx0; pgx <= gx1; pgx++) {
              if (!smallParkTri && !pointInTri2D(pgx + 0.5, pgz + 0.5, pg0x, pg0z, pg1x, pg1z, pg2x, pg2z)) {
                continue;
              }
              const pIdx = pgz * NAV_RES + pgx;
              parkGrid[pIdx] = 1;
              roadGrid[pIdx] = 0;
            }
          }
        } else if (cy < ROAD_MIN_Y) {
          tmp.copy(cUrbanBlock);
        } else if (cy <= OBSTACLE_HEIGHT_THRESHOLD) {
          // Exact original street & curb coloring
          tmp.copy(origUpDot > 0.65 ? cStreet : cStreetCurb);
        } else {
          // Elevated features (>1.32): use true world-space geometric normal for Church, buildings & OBJ trees
          edge1.subVectors(worldV1, worldV0);
          edge2.subVectors(worldV2, worldV0);
          faceNormal.crossVectors(edge1, edge2);
          const nLen = faceNormal.length();
          const worldUpDot = nLen > 1e-8 ? Math.abs(faceNormal.y / nLen) : 1;

          const isSlopedCanopy = worldUpDot > 0.12 && worldUpDot < 0.76;
          if (inPark || onBlvd || isSlopedCanopy) {
            const canopyT = THREE.MathUtils.clamp((cy - 1.32) / 0.9, 0, 1);
            tmp.copy(cTreeLow).lerp(cTreeHigh, canopyT);
          } else if (worldUpDot <= 0.25) {
            tmp.copy(cWall);
          } else {
            const blockHash = Math.abs(Math.sin(Math.floor(cx * 0.22) * 12.9898 + Math.floor(cz * 0.22) * 78.233));
            tmp.copy(blockHash > 0.35 ? cRoofWarm : cRoofGreen);
            // Auto-detect exact peak of the Church OBJ roof (southeast of Parque El Bosque)
            if (cx > 0.4 && cx < 6.5 && cz > -0.5 && cz < 6.0 && cy > 1.72) {
              if (!churchPeakPos || cy > churchPeakPos.y) {
                churchPeakPos = new THREE.Vector3(cx, cy, cz);
              }
            }
          }
        }

        for (let k = 0; k < 3; k++) {
          colors[(i + k) * 3] = tmp.r;
          colors[(i + k) * 3 + 1] = tmp.g;
          colors[(i + k) * 3 + 2] = tmp.b;
        }
      }

      geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      child.material = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.04,
      });
    });

    scene.add(obj);

    // Add Mini Planché de Fútbol (gray concrete court in Parque El Bosque for future Argolla India)
    createMiniPlancheCourt();

    // Plant authentic El Bosque / San Francisco de Dos Ríos 3D trees in Boulevard & ALL parks
    populateCostaRicanTrees();

    // Populate surrounding urban blocks with dense Costa Rican houses, 2-story, pulperías, sodas & floristerías
    populateNeighborhoodBuildings();

    // Keep every street & park 100% open for walking (no stretched house edge or OBJ tree pinching a street!)
    for (let idx = 0; idx < NAV_RES * NAV_RES; idx++) {
      if (roadGrid[idx] === 1 || parkGrid[idx] === 1) {
        obstacleGrid[idx] = 0;
      }
    }

    // Phase 3: Parked cars (house cocheras + Parque El Bosque perimeter), live moving traffic & street details
    populateParkedVehicles();
    initTrafficVehicles();
    populateStreetDetails();

    // Phase 4: El Bosque landmarks (Kiosco, Scout Flag, Church Cross), strolling neighbors & park fauna
    createElBosqueLandmarks();
    initNeighborhoodWalkers();
    initParkFauna();

    // Phase 5: Horizonte del Valle Central + Frontera de Patrulla (Tiribí canyon, Cerros, mist ring & night lights)
    valleHorizon = createValleCentralHorizon({
      scene,
      mapCenter,
      mapRadius,
      roadGrid,
      worldToNavGrid,
      getWalkableGroundY,
      getGroupScarfColors,
      pixelRatio: renderer.getPixelRatio(),
    });
    valleHorizon.setTimeOfDay(timeOfDayMode);

    // Initialize 3D white volumetric Fog of War, Central Park camp, Comunidad Viva NPCs & peers
    initFogOfWar();
    createZoneMarkers();
    createCampUpgrades();
    createCommunityEvents();
    createSimulatedPeers();

    // Place player safely in walkable heart of wooded Central Park
    const baseCamp = zoneWorldPositions.get("fogon") || findNearestWalkable(-2.2, -1.2);
    const spawnPos = findNearestWalkable(baseCamp.x + 0.35, baseCamp.z + 0.35, 3.0);
    playerPos.copy(spawnPos);
    playerGroup.position.copy(playerPos);
    if (strategyCamera) {
      strategyCamera.focusOnPlayer({ snap: true });
    } else {
      camTarget.copy(playerPos);
    }
    revealAtWorldPos(playerPos.x, playerPos.z, true);

    // Self floating label
    playerLabelEl = document.createElement("div");
    playerLabelEl.className = "peer-label is-self";
    playerLabelEl.textContent = `${session.playerName} (Tú)`;
    markersLayer.appendChild(playerLabelEl);

    renderAllUI();
    initMinigames();
    setTimeout(() => {
      loadingOverlay.classList.add("hidden");
    }, 300);
  },
  (xhr) => {
    if (xhr.total > 0) {
      const pct = Math.round((xhr.loaded / xhr.total) * 90);
      loadingBar.style.width = `${pct}%`;
      loadingStatus.textContent = `Descargando terreno 3D (${pct}%)...`;
    }
  }
);

// --- ZONES & CENTRAL PARK BASE CAMP PROPS ---
function buildCampfireBaseProp() {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.055, 0), stoneMat);
    stone.position.set(Math.cos(ang) * 0.2, 0.04, Math.sin(ang) * 0.2);
    g.add(stone);
  }
  const logMat = new THREE.MeshStandardMaterial({ color: 0x6b3e26, roughness: 0.95 });
  const log1 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.28, 6), logMat);
  log1.rotation.z = Math.PI / 2;
  log1.position.y = 0.05;
  const log2 = log1.clone();
  log2.rotation.y = Math.PI / 2;
  g.add(log1, log2);

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.3, 7),
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 1.4,
    })
  );
  flame.position.y = 0.19;
  campFlameMesh = flame;
  g.add(flame);

  // Scout flagpole beside the campfire
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.018, 0.72, 6),
    new THREE.MeshStandardMaterial({ color: 0x92400e })
  );
  pole.position.set(-0.32, 0.36, -0.2);
  const flag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.28, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x16a34a, side: THREE.DoubleSide })
  );
  flag.position.set(-0.18, 0.62, -0.2);
  g.add(pole, flag);
  g.scale.setScalar(0.62);
  return g;
}

function createZoneMarkers() {
  if (!terrainBounds) return;

  ZONES.forEach((zone) => {
    const rawX = mapCenter.x + zone.posRatio.x * mapSize.x;
    const rawZ = mapCenter.z + zone.posRatio.z * mapSize.z;
    const walkablePos = findNearestWalkable(rawX, rawZ, 5.5);
    const worldPos = new THREE.Vector3(walkablePos.x, walkablePos.y + 0.18, walkablePos.z);
    zoneWorldPositions.set(zone.id, worldPos);

    // Central Park always displays the Base Campfire
    if (zone.id === "fogon") {
      const baseCamp = buildCampfireBaseProp();
      baseCamp.position.set(walkablePos.x, walkablePos.y, walkablePos.z);
      scene.add(baseCamp);
    }

    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 14, 14),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.75,
      })
    );
    beacon.position.copy(worldPos);
    scene.add(beacon);

    // Prop that unlocks when mission is completed
    const propGroup = new THREE.Group();
    propGroup.position.set(walkablePos.x, walkablePos.y, walkablePos.z);
    const flagCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.38, 8),
      new THREE.MeshStandardMaterial({
        color: zone.id === "fogon" ? 0xf97316 : 0x22c55e,
        emissive: zone.id === "fogon" ? 0xea580c : 0x15803d,
        emissiveIntensity: 0.85,
      })
    );
    flagCone.position.y = 0.2;
    propGroup.add(flagCone);
    propGroup.visible = state.completedZones.includes(zone.id);
    scene.add(propGroup);
    zoneCampProps.set(zone.id, propGroup);

    const el = document.createElement("button");
    el.className = "zone-marker";
    el.innerHTML = `<span>${zone.icon}</span><span>${zone.badgeName}</span>`;
    el.addEventListener("click", () => {
      walkPlayerTo(walkablePos.x, walkablePos.z, false);
      selectZone(zone.id);
    });
    markersLayer.appendChild(el);
    markerElements.set(zone.id, el);
  });
}

// --- FASE 2: 3D CAMPAMENTO BASE UPGRADES (UNLOCKED BY GROUP MISSIONS) ---
function createCampUpgrades() {
  const baseCamp = zoneWorldPositions.get("fogon") || findNearestWalkable(-2.2, -1.2);
  const bx = baseCamp.x;
  const bz = baseCamp.z;

  // 1) Pioneer Wooden Gate (Portón Pionero)
  const gatePos = findNearestWalkable(bx + 0.55, bz + 0.55, 2.0);
  const gateGroup = new THREE.Group();
  gateGroup.position.copy(gatePos);
  const logMat = new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.9 });
  const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.42, 7), logMat);
  postL.position.set(-0.22, 0.21, 0);
  const postR = postL.clone();
  postR.position.x = 0.22;
  const crossBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.54, 7), logMat);
  crossBeam.rotation.z = Math.PI / 2;
  crossBeam.position.set(0, 0.38, 0);
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.11),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, side: THREE.DoubleSide })
  );
  banner.position.set(0, 0.31, 0.01);
  gateGroup.add(postL, postR, crossBeam, banner);
  gateGroup.visible = false;
  scene.add(gateGroup);
  campUpgradeMeshes.set("gate", gateGroup);

  // 2) Scout A-Frame Tents (Tiendas de Campaña)
  const tentPos = findNearestWalkable(bx - 0.65, bz + 0.35, 2.0);
  const tentsGroup = new THREE.Group();
  tentsGroup.position.copy(tentPos);
  const tentGeo = new THREE.ConeGeometry(0.2, 0.26, 4);
  const tent1 = new THREE.Mesh(tentGeo, new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 }));
  tent1.position.set(-0.18, 0.13, 0);
  tent1.rotation.y = Math.PI / 4;
  tent1.castShadow = true;
  const tent2 = new THREE.Mesh(tentGeo, new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.85 }));
  tent2.position.set(0.18, 0.13, -0.1);
  tent2.rotation.y = Math.PI / 4;
  tent2.castShadow = true;
  tentsGroup.add(tent1, tent2);
  tentsGroup.visible = false;
  scene.add(tentsGroup);
  campUpgradeMeshes.set("tents", tentsGroup);

  // 3) Community Recycling Station (Estación de Reciclaje)
  const recPos = findNearestWalkable(bx + 0.6, bz - 0.45, 2.0);
  const recGroup = new THREE.Group();
  recGroup.position.copy(recPos);
  const binColors = [0x2563eb, 0x16a34a, 0xeab308];
  binColors.forEach((col, i) => {
    const bin = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.13, 0.08),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 })
    );
    bin.position.set((i - 1) * 0.1, 0.065, 0);
    bin.castShadow = true;
    recGroup.add(bin);
  });
  recGroup.visible = false;
  scene.add(recGroup);
  campUpgradeMeshes.set("recycling", recGroup);

  syncCampUpgrades();
}

function syncCampUpgrades() {
  GROUP_MISSIONS.forEach((gm) => {
    const mesh = campUpgradeMeshes.get(gm.campUpgrade);
    if (!mesh) return;
    const count = (state.groupMissionProgress && state.groupMissionProgress[gm.id]) || 0;
    mesh.visible = count >= gm.targetContributions;
  });
}

function createCommunityEvents() {
  community = createCommunityController({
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
    getCameraYaw: () => cameraYaw,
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
  community.initEvents();
  zoneChallenges = createZoneChallengesController({
    showMapToast,
    playClickPop,
    playSuccessFanfare,
  });
}

function syncCommunityEventVisuals() {
  if (community) {
    community.syncCooldownVisibility();
    community.syncTreeGrowthVisuals();
  }
}

function createSimulatedPeers() {
  if (!terrainBounds) return;

  const scarfColors = getGroupScarfColors();
  SIMULATED_PEERS.forEach((p, idx) => {
    const rawX = mapCenter.x + p.posRatio.x * mapSize.x;
    const rawZ = mapCenter.z + p.posRatio.z * mapSize.z;
    const startPos = findNearestWalkable(rawX, rawZ, 5.0);
    const peerAvatarType = p.name.startsWith("Sofía") || p.name.startsWith("Valeria") ? "guia" : "scout";

    const mesh = createScoutAvatar(BRANCH_COLORS[p.branch], false, {
      avatarType: peerAvatarType,
      scarfPrimary: scarfColors.primary,
      scarfBorder: scarfColors.border,
    });
    mesh.position.copy(startPos);
    scene.add(mesh);

    const branchShort = { manada: "MANADA", tropa: "TROPA", caminantes: "TSÚRI", rovers: "ROVERS" };
    const label = document.createElement("div");
    label.className = "peer-label";
    label.textContent = `${p.name} • ${branchShort[p.branch] || p.branch.toUpperCase()}`;
    markersLayer.appendChild(label);

    peerActors.push({
      mesh,
      label,
      origin: startPos.clone(),
      current: startPos.clone(),
      phase: idx * 2.1,
    });
  });
}

// --- PRO HYBRID CONTROLS: A* PATHFINDING + 360° ANALOG JOYSTICK + DRAG-ROTATE CAMERA ---
const clickRaycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
let activePath = []; // Array of THREE.Vector3 waypoints from A*

// Glowing 3D breadcrumb path guide line
const pathLineGeom = new THREE.BufferGeometry();
const pathLineMat = new THREE.LineBasicMaterial({
  color: 0x34d399,
  transparent: true,
  opacity: 0.88,
});
const pathLine = new THREE.Line(pathLineGeom, pathLineMat);
pathLine.visible = false;
pathLine.renderOrder = 4;
scene.add(pathLine);

function updatePathVisual() {
  if (!isMovingToTarget || activePath.length === 0) {
    pathLine.visible = false;
    return;
  }
  const count = activePath.length + 1;
  const positions = new Float32Array(count * 3);
  positions[0] = playerPos.x;
  positions[1] = playerPos.y + 0.06;
  positions[2] = playerPos.z;
  for (let i = 0; i < activePath.length; i++) {
    positions[(i + 1) * 3] = activePath[i].x;
    positions[(i + 1) * 3 + 1] = activePath[i].y + 0.06;
    positions[(i + 1) * 3 + 2] = activePath[i].z;
  }
  pathLine.geometry.dispose();
  const nextGeom = new THREE.BufferGeometry();
  nextGeom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  pathLine.geometry = nextGeom;
  pathLine.visible = true;
}

function clearActivePath() {
  activePath = [];
  isMovingToTarget = false;
  isClickSprinting = false;
  destRing.visible = false;
  pathLine.visible = false;
}

// Fast 128x128 A* Pathfinding around buildings, houses & trees
function findWalkablePath(sx, sz, tx, tz) {
  if (!navGridReady) return [new THREE.Vector3(tx, getWalkableGroundY(tx, tz), tz)];

  const RES = 128;
  const minX = mapCenter.x - mapSize.x * 0.5;
  const minZ = mapCenter.z - mapSize.z * 0.5;
  const toCell = (wx, wz) => ({
    gx: THREE.MathUtils.clamp(Math.floor(((wx - minX) / mapSize.x) * (RES - 1)), 1, RES - 2),
    gz: THREE.MathUtils.clamp(Math.floor(((wz - minZ) / mapSize.z) * (RES - 1)), 1, RES - 2),
  });
  const toWorld = (gx, gz) => {
    const wx = minX + (gx / (RES - 1)) * mapSize.x;
    const wz = minZ + (gz / (RES - 1)) * mapSize.z;
    return new THREE.Vector3(wx, getWalkableGroundY(wx, wz), wz);
  };
  const cellFree = (gx, gz) => {
    const ox = gx * 2;
    const oz = gz * 2;
    // Strict: ALL 4 subcells must be free (zero house-corner clipping!)
    return (
      obstacleGrid[oz * NAV_RES + ox] === 0 &&
      obstacleGrid[oz * NAV_RES + Math.min(NAV_RES - 1, ox + 1)] === 0 &&
      obstacleGrid[Math.min(NAV_RES - 1, oz + 1) * NAV_RES + ox] === 0 &&
      obstacleGrid[Math.min(NAV_RES - 1, oz + 1) * NAV_RES + Math.min(NAV_RES - 1, ox + 1)] === 0
    );
  };

  // Snap start & goal to nearest strictly-free 128x128 cell if standing right against a curb/wall
  function snapCellToFree(c) {
    if (cellFree(c.gx, c.gz)) return c;
    for (let r = 1; r <= 6; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = THREE.MathUtils.clamp(c.gx + dx, 1, RES - 2);
          const nz = THREE.MathUtils.clamp(c.gz + dz, 1, RES - 2);
          if (cellFree(nx, nz)) return { gx: nx, gz: nz };
        }
      }
    }
    return c;
  }

  const s = snapCellToFree(toCell(sx, sz));
  const g = snapCellToFree(toCell(tx, tz));
  const startIdx = s.gz * RES + s.gx;
  const goalIdx = g.gz * RES + g.gx;
  if (startIdx === goalIdx) return [new THREE.Vector3(tx, getWalkableGroundY(tx, tz), tz)];

  const gScore = new Float32Array(RES * RES).fill(1e9);
  const cameFrom = new Int32Array(RES * RES).fill(-1);
  const closed = new Uint8Array(RES * RES);

  // Lightweight binary min-heap for fast O(N log N) expansion
  const heapIdx = [];
  const heapF = [];
  const pushHeap = (idx, f) => {
    let i = heapIdx.length;
    heapIdx.push(idx);
    heapF.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= f) break;
      heapIdx[i] = heapIdx[p];
      heapF[i] = heapF[p];
      i = p;
    }
    heapIdx[i] = idx;
    heapF[i] = f;
  };
  const popHeap = () => {
    const top = heapIdx[0];
    const lastI = heapIdx.pop();
    const lastF = heapF.pop();
    if (heapIdx.length > 0) {
      let i = 0;
      const n = heapIdx.length;
      while (true) {
        let l = i * 2 + 1;
        let r = l + 1;
        let sm = i;
        if (l < n && heapF[l] < lastF) sm = l;
        if (r < n && heapF[r] < (sm === i ? lastF : heapF[l])) sm = r;
        if (sm === i) break;
        heapIdx[i] = heapIdx[sm];
        heapF[i] = heapF[sm];
        i = sm;
      }
      heapIdx[i] = lastI;
      heapF[i] = lastF;
    }
    return top;
  };

  const heuristic = (ax, az) => {
    const dx = Math.abs(ax - g.gx);
    const dz = Math.abs(az - g.gz);
    return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz);
  };

  gScore[startIdx] = 0;
  pushHeap(startIdx, heuristic(s.gx, s.gz));

  const dirs = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, 1.4142], [-1, 1, 1.4142], [1, -1, 1.4142], [-1, -1, 1.4142],
  ];

  let found = false;
  let bestIdx = startIdx;
  let bestH = heuristic(s.gx, s.gz);
  let expansions = 0;

  while (heapIdx.length > 0 && expansions < 9500) {
    const cur = popHeap();
    if (closed[cur]) continue;
    closed[cur] = 1;
    expansions++;

    if (cur === goalIdx) {
      found = true;
      break;
    }

    const cx = cur % RES;
    const cz = (cur - cx) / RES;
    const hCur = heuristic(cx, cz);
    if (hCur < bestH) {
      bestH = hCur;
      bestIdx = cur;
    }

    for (let d = 0; d < 8; d++) {
      const dx = dirs[d][0];
      const dz = dirs[d][1];
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 1 || nx >= RES - 1 || nz < 1 || nz >= RES - 1) continue;
      const nIdx = nz * RES + nx;
      if (closed[nIdx]) continue;
      if (nIdx !== goalIdx && !cellFree(nx, nz)) continue;

      // Prevent diagonal corner-cutting through house/building corners!
      if (dx !== 0 && dz !== 0) {
        if (!cellFree(cx + dx, cz) || !cellFree(cx, cz + dz)) continue;
      }

      const tentativeG = gScore[cur] + dirs[d][2];
      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = cur;
        gScore[nIdx] = tentativeG;
        pushHeap(nIdx, tentativeG + heuristic(nx, nz));
      }
    }
  }

  let trace = found ? goalIdx : bestIdx;
  const rawCells = [];
  while (trace !== -1 && trace !== startIdx) {
    const cx = trace % RES;
    const cz = (trace - cx) / RES;
    rawCells.push({ gx: cx, gz: cz });
    trace = cameFrom[trace];
  }
  rawCells.reverse();

  if (rawCells.length === 0) {
    return [new THREE.Vector3(tx, getWalkableGroundY(tx, tz), tz)];
  }

  // Keep every turning corner intact; only collapse strictly colinear straight runs!
  const waypoints = [];
  for (let i = 0; i < rawCells.length; i++) {
    if (i === rawCells.length - 1) {
      waypoints.push(new THREE.Vector3(tx, getWalkableGroundY(tx, tz), tz));
    } else if (i === 0) {
      waypoints.push(toWorld(rawCells[i].gx, rawCells[i].gz));
    } else {
      const prev = rawCells[i - 1];
      const curr = rawCells[i];
      const next = rawCells[i + 1];
      const sameDir = curr.gx - prev.gx === next.gx - curr.gx && curr.gz - prev.gz === next.gz - curr.gz;
      if (!sameDir) {
        waypoints.push(toWorld(curr.gx, curr.gz));
      }
    }
  }
  return waypoints;
}

function walkPlayerTo(x, z, sprint = false) {
  let targetX = x;
  let targetZ = z;

  if (!isWalkable(targetX, targetZ)) {
    const snapped = findNearestWalkable(targetX, targetZ, 4.5);
    targetX = snapped.x;
    targetZ = snapped.z;
    showMapToast("🧱 Edificio bloqueado — rodeando hacia la calle/acera cercana");
  }

  activePath = findWalkablePath(playerPos.x, playerPos.z, targetX, targetZ);
  const finalPt = activePath[activePath.length - 1] || new THREE.Vector3(targetX, getWalkableGroundY(targetX, targetZ), targetZ);
  playerMoveTarget.copy(finalPt);
  isMovingToTarget = true;
  isClickSprinting = sprint;
  destRing.position.set(finalPt.x, finalPt.y + 0.04, finalPt.z);
  destRing.visible = true;
  updatePathVisual();
}

// --- 360° VIRTUAL ANALOG JOYSTICK ---
const joyContainer = document.getElementById("virtual-joystick");
const joyKnob = document.getElementById("joy-knob");
const joyInput = { x: 0, y: 0, mag: 0, active: false, pointerId: null };
const JOY_MAX_RADIUS = 38;

function updateJoystickFromPointer(clientX, clientY) {
  if (!joyContainer || !joyKnob) return;
  const base = joyContainer.querySelector(".joy-base");
  const rect = base.getBoundingClientRect();
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(dist, JOY_MAX_RADIUS);
  if (dist > 0.001) {
    dx = (dx / dist) * clamped;
    dy = (dy / dist) * clamped;
  }
  joyKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  const mag = clamped / JOY_MAX_RADIUS;
  joyInput.mag = mag;
  if (mag < 0.14) {
    joyInput.x = 0;
    joyInput.y = 0;
  } else {
    joyInput.x = dx / JOY_MAX_RADIUS;
    joyInput.y = -dy / JOY_MAX_RADIUS; // +Y = forward/up on screen
  }
  joyContainer.classList.toggle("sprinting", mag >= 0.76);
}

function resetJoystick() {
  joyInput.active = false;
  joyInput.pointerId = null;
  joyInput.x = 0;
  joyInput.y = 0;
  joyInput.mag = 0;
  if (joyKnob) joyKnob.style.transform = "translate(0px, 0px)";
  if (joyContainer) {
    joyContainer.classList.remove("active");
    joyContainer.classList.remove("sprinting");
  }
}

if (joyContainer) {
  joyContainer.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    joyInput.active = true;
    joyInput.pointerId = e.pointerId;
    joyContainer.setPointerCapture(e.pointerId);
    joyContainer.classList.add("active");
    clearActivePath();
    updateJoystickFromPointer(e.clientX, e.clientY);
  });
  joyContainer.addEventListener("pointermove", (e) => {
    if (!joyInput.active || e.pointerId !== joyInput.pointerId) return;
    e.stopPropagation();
    updateJoystickFromPointer(e.clientX, e.clientY);
  });
  joyContainer.addEventListener("pointerup", (e) => {
    if (e.pointerId === joyInput.pointerId) resetJoystick();
  });
  joyContainer.addEventListener("pointercancel", (e) => {
    if (e.pointerId === joyInput.pointerId) resetJoystick();
  });
}

// --- STRATEGY CAMERA (ROLLERCOASTER TYCOON EDGE-SCROLL + DRAG-PAN + MOBILE 2-FINGER PINCH/ROTATE) ---
const keysDown = new Set();
window.addEventListener("keydown", (e) => {
  if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
  keysDown.add(e.key.toLowerCase());
});
window.addEventListener("keyup", (e) => {
  keysDown.delete(e.key.toLowerCase());
});

function zoomBy(factor) {
  cameraZoom = THREE.MathUtils.clamp(cameraZoom * factor, 0.12, 2.2);
}
document.getElementById("zoom-in-btn").addEventListener("click", () => zoomBy(0.82));
document.getElementById("zoom-out-btn").addEventListener("click", () => zoomBy(1.2));

function isAnyOverlayModalOpen() {
  const modalIds = [
    "entry-modal",
    "evidence-modal",
    "duel-modal",
    "first-aid-modal",
    "recycle-modal",
    "tree-care-modal",
    "challenge-modal",
  ];
  for (let i = 0; i < modalIds.length; i++) {
    const el = document.getElementById(modalIds[i]);
    if (el && !el.classList.contains("hidden")) return true;
  }
  return false;
}

strategyCamera = createStrategyCameraController({
  domElement: renderer.domElement,
  camTarget,
  getPlayerPos: () => playerPos,
  getMapCenter: () => mapCenter,
  getMapRadius: () => mapRadius,
  getCurrentAzimuth: () => currentAzimuth,
  addTargetAzimuth: (delta) => {
    targetAzimuth += delta;
  },
  getCameraZoom: () => cameraZoom,
  zoomBy,
  isUiBlocked: () => !terrainMeshRoot || isAnyOverlayModalOpen(),
  centerBtnEl: document.getElementById("center-player-btn"),
  settingsEdgeBtnEl: settingsEdgeScrollBtn,
  sidePanelEl: document.getElementById("side-panel"),
  topHudEl: document.querySelector(".hud-top"),
  bottomHudEl: document.querySelector(".hud-bottom"),
  onTapWalk: (clientX, clientY) => {
    if (!terrainMeshRoot) return;
    const now = performance.now();
    const isDoubleClick = now - lastClickTime < 340;
    lastClickTime = now;

    pointerNDC.x = (clientX / window.innerWidth) * 2 - 1;
    pointerNDC.y = -(clientY / window.innerHeight) * 2 + 1;
    clickRaycaster.setFromCamera(pointerNDC, camera);
    const targets = [terrainMeshRoot, neighborhoodGroup].filter(Boolean);
    const hits = clickRaycaster.intersectObjects(targets, true);
    if (hits.length > 0) {
      walkPlayerTo(
        hits[0].point.x,
        hits[0].point.z,
        isDoubleClick || keysDown.has("shift") || isMobileSprintOn
      );
    }
  },
});

const toggleSprintBtn = document.getElementById("toggle-sprint-btn");
if (toggleSprintBtn) {
  toggleSprintBtn.addEventListener("click", () => {
    isMobileSprintOn = !isMobileSprintOn;
    toggleSprintBtn.classList.toggle("sprint-active", isMobileSprintOn);
    toggleSprintBtn.textContent = isMobileSprintOn ? "🏃 Trotando" : "🏃 Trotar";
  });
}

const sidePanel = document.getElementById("side-panel");
const togglePanelBtn = document.getElementById("toggle-panel-btn");
togglePanelBtn.addEventListener("click", () => {
  const collapsed = sidePanel.classList.toggle("collapsed");
  togglePanelBtn.textContent = collapsed ? "🎯 Menú" : "◀ Panel";
});

const fullscreenBtn = document.getElementById("fullscreen-btn");
if (fullscreenBtn) {
  fullscreenBtn.addEventListener("click", () => {
    const docEl = document.documentElement;
    const isNativeFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    if (isNativeFs) {
      if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      document.body.classList.remove("cinema-fullscreen");
      fullscreenBtn.classList.remove("sprint-active");
    } else if (docEl.requestFullscreen || docEl.webkitRequestFullscreen) {
      const p = docEl.requestFullscreen ? docEl.requestFullscreen() : docEl.webkitRequestFullscreen();
      if (p && p.catch) p.catch(() => {});
      document.body.classList.add("cinema-fullscreen");
      fullscreenBtn.classList.add("sprint-active");
    } else {
      // Fallback for iOS Safari: toggle cinema fullscreen mode hiding top HUD!
      const active = document.body.classList.toggle("cinema-fullscreen");
      fullscreenBtn.classList.toggle("sprint-active", active);
    }
  });
}

const toggleFogBtn = document.getElementById("toggle-fog-btn");
if (toggleFogBtn) {
  toggleFogBtn.addEventListener("click", () => {
    fogVisible = !fogVisible;
    fogLayerMeshes.forEach((m) => {
      m.visible = fogVisible;
    });
    if (cloudPuffMesh) cloudPuffMesh.visible = fogVisible;
    toggleFogBtn.textContent = fogVisible ? "👁️ Libre" : "☁️ Niebla";
  });
}

// 3-state floating labels control: Compacto (default for cleaner park view) -> Ocultas (Vista limpia) -> Normal
const toggleLabelsBtn = document.getElementById("toggle-labels-btn");
let labelDisplayMode = "compact"; // "compact" | "hidden" | "normal"
function applyLabelDisplayMode() {
  if (!markersLayer) return;
  markersLayer.classList.toggle("labels-compact", labelDisplayMode === "compact");
  markersLayer.classList.toggle("labels-hidden", labelDisplayMode === "hidden");
  if (toggleLabelsBtn) {
    toggleLabelsBtn.textContent =
      labelDisplayMode === "compact"
        ? "🏷️ Compacto"
        : labelDisplayMode === "hidden"
          ? "🏞️ Limpia"
          : "🏷️ Normal";
  }
}
applyLabelDisplayMode();
if (toggleLabelsBtn) {
  toggleLabelsBtn.addEventListener("click", () => {
    labelDisplayMode =
      labelDisplayMode === "compact" ? "hidden" : labelDisplayMode === "hidden" ? "normal" : "compact";
    applyLabelDisplayMode();
  });
}

// Day / Dusk / Night cycle selector button
const toggleTimeBtn = document.getElementById("toggle-time-btn");
if (toggleTimeBtn) {
  toggleTimeBtn.addEventListener("click", () => {
    const nextMode = timeOfDayMode === "day" ? "dusk" : timeOfDayMode === "dusk" ? "night" : "day";
    applyTimeOfDay(nextMode);
    toggleTimeBtn.textContent =
      nextMode === "day" ? "☀️ Día" : nextMode === "dusk" ? "🌅 Tarde" : "🌙 Noche";
  });
}

// Interactive Scout Compass & Map Orientation Controls
const rotLeftBtn = document.getElementById("rot-left-btn");
const rotRightBtn = document.getElementById("rot-right-btn");
const rotNorthBtn = document.getElementById("rot-north-btn");
if (rotLeftBtn) rotLeftBtn.addEventListener("click", () => { targetAzimuth -= Math.PI / 4; });
if (rotRightBtn) rotRightBtn.addEventListener("click", () => { targetAzimuth += Math.PI / 4; });
function alignNorth() {
  targetAzimuth = Math.abs(targetAzimuth) < 0.05 ? DEFAULT_AZIMUTH : 0;
}
if (rotNorthBtn) rotNorthBtn.addEventListener("click", alignNorth);
if (compassDialEl) compassDialEl.addEventListener("click", alignNorth);

// --- GROUP & SESSION MANAGEMENT ---
function loadSession() {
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

function saveSession() {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function groupStorageKey(groupNum) {
  return `escultismocraft_cr_group_${groupNum}_v1`;
}

function createDefaultGroupState() {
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

let hasPendingOfflineSync = false;

function loadGroupState(groupNum) {
  try {
    const saved = localStorage.getItem(groupStorageKey(groupNum));
    if (saved) return { ...createDefaultGroupState(), ...JSON.parse(saved) };
  } catch {
    // ignore
  }
  return createDefaultGroupState();
}

function saveGroupState() {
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

function syncAllWorldPropsFromState() {
  if (!terrainBounds) return;
  ZONES.forEach((z) => {
    const prop = zoneCampProps.get(z.id);
    if (prop) prop.visible = (state.completedZones || []).includes(z.id);
  });
  syncCampUpgrades();
  syncCommunityEventVisuals();
}

function applyServerGroupState(serverState, meta = null) {
  if (!serverState || typeof serverState !== "object") return;
  const incomingFog = Array.isArray(serverState.fogReveals) ? serverState.fogReveals : [];

  state.version = serverState.version || state.version || 1;
  state.updatedAt = serverState.updatedAt || Date.now();
  state.xp = typeof serverState.xp === "number" ? serverState.xp : state.xp;
  state.communityPoints =
    typeof serverState.communityPoints === "number" ? serverState.communityPoints : state.communityPoints;
  state.completedZones = Array.isArray(serverState.completedZones) ? serverState.completedZones : [];
  state.completedEvents = Array.isArray(serverState.completedEvents) ? serverState.completedEvents : [];
  state.eventCooldowns = serverState.eventCooldowns || {};
  state.completedBranchMissions = Array.isArray(serverState.completedBranchMissions)
    ? serverState.completedBranchMissions
    : [];
  state.groupMissionProgress = serverState.groupMissionProgress || {};
  state.checkedSteps = serverState.checkedSteps || {};
  state.bitacora = Array.isArray(serverState.bitacora) ? serverState.bitacora : [];
  state.fogReveals = incomingFog;
  if (serverState.treeState && typeof serverState.treeState === "object") {
    state.treeState = {
      stage: Number(serverState.treeState.stage) || 0,
      lastCareDate: serverState.treeState.lastCareDate || null,
      treesBloomed: Number(serverState.treeState.treesBloomed) || 0,
    };
  }
  if (serverState.groupConfig && typeof serverState.groupConfig === "object") {
    state.groupConfig = {
      scarfPrimary: serverState.groupConfig.scarfPrimary || "#16a34a",
      scarfBorder: serverState.groupConfig.scarfBorder || "#facc15",
    };
    applyGroupScarfColorsToAllAvatars();
  }

  if (terrainBounds && !inBattleFogMode && fogLoaded && incomingFog.length > 0) {
    applyFogReveals(incomingFog, false);
    state.fogDataUrl = fogCanvas.toDataURL("image/png");
  }

  saveGroupState();
  syncAllWorldPropsFromState();
  renderAllUI();

  if (meta && meta.fromClientId && meta.fromClientId !== CLIENT_ID && meta.summary) {
    const who = meta.author ? `${meta.author}: ` : "";
    showMapToast(`🌐 ${who}${meta.summary}`, 3400);
    if (meta.summary.includes("✅")) playSuccessFanfare();
  }
}

function pushGroupUpdate(payload) {
  return fetch("/api/group/state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      group: session.groupNumber,
      clientId: CLIENT_ID,
      author: session.playerName,
      ...payload,
    }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data && data.ok && data.state) {
        hasPendingOfflineSync = false;
        applyServerGroupState(data.state);
      }
    })
    .catch(() => {
      hasPendingOfflineSync = true;
    });
}

function syncLocalStateWithServer() {
  const hasLocalProgress =
    hasPendingOfflineSync ||
    (state.xp || 0) > 0 ||
    (state.bitacora || []).length > 0 ||
    (state.fogReveals || []).length > 0 ||
    (state.completedZones || []).length > 0;

  if (hasLocalProgress) {
    // Merge any offline progress cleanly into the shared group state
    const { fogDataUrl, ...shareableState } = state;
    pushGroupUpdate({ state: shareableState });
  } else {
    fetch(`/api/group/state?group=${encodeURIComponent(session.groupNumber)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && data.ok && data.state) {
          applyServerGroupState(data.state);
        }
      })
      .catch(() => {});
  }
}

// Entry Modal: Avatar Picker & Role/PIN toggle
let selectedEntryAvatar = session.avatarType || "scout";

function syncEntryModalInputs() {
  if (playerNameInput) playerNameInput.value = session.playerName || "Juan Diego";
  if (groupNumberInput) groupNumberInput.value = session.groupNumber || 10;
  if (entryBranchSelect) entryBranchSelect.value = session.branch || "tropa";
  selectedEntryAvatar = session.avatarType || "scout";
  if (avatarPickerEl) {
    avatarPickerEl.querySelectorAll("[data-avatar]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.avatar === selectedEntryAvatar);
    });
  }
  if (entryRoleSelect) entryRoleSelect.value = session.role || "joven";
  if (leaderPinGroup) {
    leaderPinGroup.classList.toggle("hidden", (entryRoleSelect && entryRoleSelect.value) !== "dirigente");
  }
  if (leaderPinInput && session.leaderPin) leaderPinInput.value = session.leaderPin;
}

if (avatarPickerEl) {
  avatarPickerEl.querySelectorAll("[data-avatar]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedEntryAvatar = btn.dataset.avatar === "guia" ? "guia" : "scout";
      avatarPickerEl.querySelectorAll("[data-avatar]").forEach((b) => {
        b.classList.toggle("active", b.dataset.avatar === selectedEntryAvatar);
      });
      playClickPop();
    });
  });
}

if (entryRoleSelect) {
  entryRoleSelect.addEventListener("change", () => {
    if (leaderPinGroup) {
      leaderPinGroup.classList.toggle("hidden", entryRoleSelect.value !== "dirigente");
    }
  });
}

syncEntryModalInputs();

document.getElementById("enter-camp-btn").addEventListener("click", () => {
  const name = playerNameInput.value.trim() || "Scout";
  const gNum = Math.max(1, parseInt(groupNumberInput.value, 10) || 10);
  const branch = entryBranchSelect.value;
  const role = entryRoleSelect ? entryRoleSelect.value : "joven";
  const leaderPin = role === "dirigente" && leaderPinInput ? leaderPinInput.value.trim() || "1915" : "";

  session = {
    playerName: name,
    groupNumber: gNum,
    branch,
    avatarType: selectedEntryAvatar,
    role,
    leaderPin,
  };
  saveSession();
  state = loadGroupState(gNum);

  rebuildPlayerAvatar();
  applyGroupScarfColorsToAllAvatars();

  if (playerLabelEl) {
    const roleIcon = role === "dirigente" ? "🧭 " : "";
    playerLabelEl.textContent = `${roleIcon}${session.playerName} (Tú)`;
  }

  // Reload group fog & props
  if (terrainBounds) {
    reloadGroupFogVisuals();
    syncAllWorldPropsFromState();
  }

  entryModal.classList.add("hidden");
  // On mobile phones, start with the side panel collapsed so the 3D world fills the whole screen!
  if (window.innerWidth <= 820) {
    sidePanel.classList.add("collapsed");
    togglePanelBtn.textContent = "🎯 Menú";
  }
  playClickPop();
  connectLiveRoom();
  renderAllUI();
});

document.getElementById("change-group-btn").addEventListener("click", () => {
  syncEntryModalInputs();
  entryModal.classList.remove("hidden");
});

document.getElementById("reset-progress-btn").addEventListener("click", () => {
  const confirmed = window.confirm(
    `¿Seguro que quieres reiniciar el mapa, campamento y bitácora compartida del Grupo ${session.groupNumber} para todos los compañeros?`
  );
  if (!confirmed) return;

  state = createDefaultGroupState();
  appliedFogCells.clear();
  pendingFogReveals.length = 0;
  saveGroupState();
  reloadGroupFogVisuals();
  syncAllWorldPropsFromState();
  renderAllUI();

  fetch("/api/group/reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      group: session.groupNumber,
      clientId: CLIENT_ID,
      author: session.playerName,
    }),
  }).catch(() => {});
});

// --- FASE 2: REAL-WORLD EVIDENCE & HONOR SCOUT MODAL ---
function openEvidenceModal(config) {
  pendingEvidenceAction = config;
  pendingEvidenceMediaData = null;

  evModalIcon.textContent = config.icon || "⚜️";
  evModalTitle.textContent = config.title;
  evModalSubtitle.textContent = config.subtitle || "Puente Vida Real ↔ Misión Guía y Scout CR";
  evModalStory.textContent = config.story || "";
  evNoteInput.value = "";
  evPledgeCheck.checked = true;
  if (evFileInput) evFileInput.value = "";
  if (evPreviewBox) {
    evPreviewBox.innerHTML = "";
    evPreviewBox.classList.add("hidden");
  }

  if (config.evidenceType === "honor") {
    evModeBanner.className = "ev-mode-banner is-honor";
    evModeBanner.innerHTML = `<strong>⚜️ Validación por Honor Guía y Scout (Sin fotos invasivas):</strong><br/>${
      config.honorNote ||
      "Por respeto y dignidad hacia las personas, esta buena acción no pide fotos. Confírmala con tu palabra de Honor Guía y Scout."
    }`;
    evMediaSection.classList.add("hidden");
  } else {
    evModeBanner.className = "ev-mode-banner is-media";
    evModeBanner.innerHTML = `<strong>📸 Puente Vida Real (Foto o Video corto):</strong><br/>${
      config.evidencePrompt ||
      "Sube una foto o video real de tu logro para ganar +50 XP extra (o regístralo directo por Honor Guía y Scout)."
    }`;
    evMediaSection.classList.remove("hidden");
  }

  evSubmitBtn.textContent = config.submitLabel || "Confirmar y Registrar";
  evidenceModal.classList.remove("hidden");
}

function openCommunityEventModal(evt) {
  const alreadyDone = (state.completedEvents || []).includes(evt.id);
  openEvidenceModal({
    kind: "community",
    id: evt.id,
    icon: evt.icon,
    title: evt.title,
    subtitle: alreadyDone
      ? "✅ Ya completada por tu grupo • Puedes sumar otra entrada a la Bitácora"
      : `Comunidad Viva • +${evt.xpReward} XP • +${evt.communityPoints} pts Comunidad`,
    story: evt.story,
    evidenceType: evt.evidenceType,
    honorNote: evt.honorNote,
    evidencePrompt: evt.evidencePrompt,
    submitLabel: evt.actionLabel,
    xpReward: alreadyDone ? 25 : evt.xpReward,
    communityPoints: alreadyDone ? 10 : evt.communityPoints,
  });
}

if (evFileInput) {
  evFileInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) {
      pendingEvidenceMediaData = null;
      evPreviewBox.classList.add("hidden");
      return;
    }
    if (file.type.startsWith("image/")) {
      const reader = new FileReader();
      reader.onload = () => {
        // Compress thumbnail to keep localStorage fast & lightweight
        const img = new Image();
        img.onload = () => {
          const c = document.createElement("canvas");
          const maxW = 320;
          const scale = Math.min(1, maxW / img.width);
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          pendingEvidenceMediaData = c.toDataURL("image/jpeg", 0.72);
          evPreviewBox.innerHTML = `<img src="${pendingEvidenceMediaData}" alt="Evidencia real" />`;
          evPreviewBox.classList.remove("hidden");
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    } else {
      pendingEvidenceMediaData = "video_attached";
      evPreviewBox.innerHTML = `<div style="padding:10px;font-size:12px;color:#fcd34d;">🎬 Video real adjuntado: ${file.name}</div>`;
      evPreviewBox.classList.remove("hidden");
    }
  });
}

if (evCancelBtn) {
  evCancelBtn.addEventListener("click", () => {
    evidenceModal.classList.add("hidden");
    pendingEvidenceAction = null;
  });
}

if (evSubmitBtn) {
  evSubmitBtn.addEventListener("click", () => {
    if (!pendingEvidenceAction) return;
    if (!evPledgeCheck.checked) {
      showMapToast("⚜️ Marca tu compromiso de Honor Guía y Scout para registrar la acción");
      return;
    }

    const cfg = pendingEvidenceAction;
    const hasRealMedia = Boolean(pendingEvidenceMediaData);
    const bonusXp = cfg.evidenceType === "media" && hasRealMedia ? 50 : 0;
    const totalXp = (cfg.xpReward || 0) + bonusXp;
    const commPts = cfg.communityPoints || 0;

    state.xp += totalXp;
    state.communityPoints = (state.communityPoints || 0) + commPts;

    if (cfg.kind === "zone" && !state.completedZones.includes(cfg.id)) {
      state.completedZones.push(cfg.id);
      const prop = zoneCampProps.get(cfg.id);
      if (prop) prop.visible = true;
    } else if (cfg.kind === "community" && !state.completedEvents.includes(cfg.id)) {
      state.completedEvents.push(cfg.id);
      syncCommunityEventVisuals();
    } else if (cfg.kind === "branch" && !state.completedBranchMissions.includes(cfg.id)) {
      state.completedBranchMissions.push(cfg.id);
    } else if (cfg.kind === "group") {
      state.groupMissionProgress = state.groupMissionProgress || {};
      state.groupMissionProgress[cfg.id] = (state.groupMissionProgress[cfg.id] || 0) + 1;
      syncCampUpgrades();
    }

    // Record in Group Bitácora
    const noteText =
      evNoteInput.value.trim() ||
      (cfg.evidenceType === "honor"
        ? "Buena acción confirmada por Honor Guía y Scout."
        : hasRealMedia
        ? "Evidencia real adjuntada con éxito."
        : "Misión completada y confirmada por Honor Guía y Scout.");

    const bitacoraEntry = {
      id: `b_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ts: Date.now(),
      icon: cfg.icon,
      title: cfg.title,
      author: session.playerName,
      branch: BRANCH_LABELS[session.branch],
      mode: hasRealMedia ? "📸 Evidencia Real" : "⚜️ Honor Guía y Scout",
      note: noteText,
      thumb: pendingEvidenceMediaData && pendingEvidenceMediaData.startsWith("data:image") ? pendingEvidenceMediaData : null,
      xp: totalXp,
      date: new Date().toLocaleDateString("es-CR"),
      status: session.role === "dirigente" ? "approved" : "pending",
      reviewedBy: session.role === "dirigente" ? session.playerName : null,
    };
    state.bitacora = state.bitacora || [];
    state.bitacora.unshift(bitacoraEntry);
    if (state.bitacora.length > 40) state.bitacora.pop();

    saveGroupState();
    pushGroupUpdate({
      summary: `${cfg.icon || "⚜️"} ${cfg.title} (+${totalXp} XP)`,
      xpDelta: totalXp,
      communityPointsDelta: commPts,
      patch: {
        completedZones: state.completedZones,
        completedEvents: state.completedEvents,
        completedBranchMissions: state.completedBranchMissions,
      },
      groupMissionDeltas: cfg.kind === "group" ? { [cfg.id]: 1 } : undefined,
      bitacoraEntries: [bitacoraEntry],
    });
    renderAllUI();
    evidenceModal.classList.add("hidden");
    pendingEvidenceAction = null;

    playSuccessFanfare();
    showMapToast(
      `🎉 ¡Registrado! +${totalXp} XP${commPts ? ` • +${commPts} pts Comunidad` : ""}${
        bonusXp ? " (incluye +50 XP Evidencia Real)" : ""
      }`,
      3200
    );
  });
}

// Mission Scope Sub-tabs (Individual | Rama | Grupo | Barrio)
function setMissionScope(scope) {
  activeMissionScope = scope;
  document.querySelectorAll(".scope-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.scope === scope);
  });
  scopeIndividualEl.classList.toggle("hidden", scope !== "individual");
  scopeBranchEl.classList.toggle("hidden", scope !== "branch");
  scopeGroupEl.classList.toggle("hidden", scope !== "group");
  scopeCommunityEl.classList.toggle("hidden", scope !== "community");
}

document.querySelectorAll(".scope-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    setMissionScope(btn.dataset.scope);
    renderAllUI();
  });
});

// --- UI RENDERING ---
function getCurrentEra() {
  let current = ERAS[0];
  for (const era of ERAS) {
    if (state.xp >= era.minXp) current = era;
  }
  return current;
}

function selectZone(zoneId) {
  selectedZoneId = zoneId;
  switchTab("missions");
  renderAllUI();
}

function switchTab(tabName) {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  document.querySelectorAll(".panel-body").forEach((body) => {
    body.classList.toggle("hidden", body.id !== `tab-${tabName}`);
  });
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

function renderAllUI() {
  hudGroupTag.textContent = `Grupo ${session.groupNumber}`;
  const avatarLabel = session.avatarType === "guia" ? "⚜️ Guía" : "🏕️ Scout";
  const roleLabel = session.role === "dirigente" ? " • 🧭 Dirigente" : "";
  hudPlayerSubtitle.textContent = `${avatarLabel}${roleLabel} • ${BRANCH_LABELS[session.branch]}`;
  document.getElementById("group-panel-title").textContent = `Grupo ${session.groupNumber} — Compañeros y Logros`;

  const era = getCurrentEra();
  eraNameEl.textContent = era.name;
  xpDisplayEl.textContent = `${state.xp} XP`;
  if (communityDisplayEl) communityDisplayEl.textContent = `${state.communityPoints || 0} pts`;
  badgesDisplayEl.textContent = `${state.completedZones.length} / ${ZONES.length}`;
  updateExplorePercentage();

  zonePillsEl.innerHTML = "";
  ZONES.forEach((z) => {
    const btn = document.createElement("button");
    btn.className = `zone-pill ${z.id === selectedZoneId ? "active" : ""}`;
    const doneMark = state.completedZones.includes(z.id) ? " ✓" : "";
    btn.textContent = `${z.icon} ${z.badgeName}${doneMark}`;
    btn.addEventListener("click", () => {
      selectZone(z.id);
      const wp = zoneWorldPositions.get(z.id);
      if (wp) walkPlayerTo(wp.x, wp.z, false);
    });
    zonePillsEl.appendChild(btn);
  });

  const zone = ZONES.find((z) => z.id === selectedZoneId) || ZONES[0];
  document.getElementById("zone-icon").textContent = zone.icon;
  document.getElementById("zone-title").textContent = zone.title;
  document.getElementById("zone-desc").textContent = zone.desc;

  const mission = zone.missionsByBranch[session.branch];
  const isCompleted = state.completedZones.includes(zone.id);
  const isLocked = state.xp < zone.requiredXp && !isCompleted;
  const stepKey = `${zone.id}_${session.branch}`;
  const checked = state.checkedSteps[stepKey] || [];

  const stepsHtml = mission.steps
    .map(
      (step, idx) => `
      <label class="step-item">
        <input type="checkbox" data-step="${idx}" ${
        checked.includes(idx) || isCompleted ? "checked" : ""
      } ${isLocked || isCompleted ? "disabled" : ""} />
        <span>${step}</span>
      </label>
    `
    )
    .join("");

  const allChecked = isCompleted || checked.length === mission.steps.length;

  missionDetailEl.innerHTML = `
    <h3>${mission.title}</h3>
    <div class="mission-meta">Insignia: ${zone.badgeName} • +${zone.xpReward} XP</div>
    <p class="mission-desc">${mission.summary}</p>
    <div class="step-list">${stepsHtml}</div>
    <button id="complete-mission-btn" class="btn-primary ${
      isCompleted ? "completed-btn" : ""
    }" ${isLocked || !allChecked || isCompleted ? "disabled" : ""}>
      ${
        isLocked
          ? `🔒 Requiere ${zone.requiredXp} XP para desbloquear`
          : isCompleted
          ? "🏅 Insignia Obtenida"
          : "🎮 Practicar Reto y Ganar Insignia"
      }
    </button>
  `;

  missionDetailEl.querySelectorAll("input[type='checkbox']").forEach((cb) => {
    cb.addEventListener("change", (e) => {
      const idx = Number(e.target.dataset.step);
      const arr = new Set(state.checkedSteps[stepKey] || []);
      if (e.target.checked) arr.add(idx);
      else arr.delete(idx);
      state.checkedSteps[stepKey] = Array.from(arr);
      saveGroupState();
      pushGroupUpdate({
        replaceCheckedSteps: true,
        patch: { checkedSteps: { [stepKey]: state.checkedSteps[stepKey] } },
      });
      renderAllUI();
    });
  });

  const completeBtn = document.getElementById("complete-mission-btn");
  if (completeBtn && !isCompleted && !isLocked) {
    completeBtn.addEventListener("click", () => {
      const launchEvidence = () =>
        openEvidenceModal({
          kind: "zone",
          id: zone.id,
          icon: zone.icon,
          title: mission.title,
          subtitle: `Insignia Individual: ${zone.badgeName} • +${zone.xpReward} XP`,
          story: mission.summary,
          evidenceType: zone.evidenceType || "media",
          evidencePrompt: zone.evidencePrompt,
          submitLabel: "🏅 Validar y Ganar Insignia",
          xpReward: zone.xpReward,
          communityPoints: 15,
        });

      if (zoneChallenges) {
        zoneChallenges.startZoneChallenge(zone, launchEvidence);
      } else {
        launchEvidence();
      }
    });
  }

  // Render Branch Missions (⚜️ Rama)
  const branchList = BRANCH_MISSIONS[session.branch] || [];
  scopeBranchEl.innerHTML = `
    <h3 class="section-title">⚜️ Retos de ${BRANCH_LABELS[session.branch]}</h3>
    <p class="section-hint">Misiones diseñadas para tu edad y etapa dentro del movimiento.</p>
    <div class="mission-list-stack">
      ${branchList
        .map((bm) => {
          const done = (state.completedBranchMissions || []).includes(bm.id);
          return `
            <div class="task-card ${done ? "done" : ""}">
              <div class="task-card-head">
                <h4>${bm.icon} ${bm.title}</h4>
                <span class="task-pill ${bm.evidenceType}">${
            bm.evidenceType === "honor" ? "⚜️ Honor Guía y Scout" : "📸 Evidencia Real"
          }</span>
              </div>
              <p>${bm.desc}</p>
              <div class="task-card-actions">
                <button class="btn-primary ${done ? "completed-btn" : ""}" data-branch-mission="${bm.id}" ${
            done ? "disabled" : ""
          }>
                  ${done ? "✅ Reto de Rama Completado" : `Completar Reto (+${bm.xpReward} XP)`}
                </button>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
  scopeBranchEl.querySelectorAll("[data-branch-mission]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const bm = branchList.find((x) => x.id === btn.dataset.branchMission);
      if (!bm) return;
      openEvidenceModal({
        kind: "branch",
        id: bm.id,
        icon: bm.icon,
        title: bm.title,
        subtitle: `Misión de Rama • ${BRANCH_LABELS[session.branch]} • +${bm.xpReward} XP`,
        story: bm.desc,
        evidenceType: bm.evidenceType,
        honorNote: bm.honorNote,
        evidencePrompt: bm.evidencePrompt,
        submitLabel: "Registrar Reto de Rama",
        xpReward: bm.xpReward,
        communityPoints: 20,
      });
    });
  });

  // Render Collective Group Missions (🏕️ Grupo — builds 3D Campamento Base!)
  scopeGroupEl.innerHTML = `
    <h3 class="section-title">🏕️ Metas del Grupo ${session.groupNumber}</h3>
    <p class="section-hint">Cada aporte real hace crecer el Campamento Base 3D en Parque El Bosque.</p>
    <div class="mission-list-stack">
      ${GROUP_MISSIONS.map((gm) => {
        const count = (state.groupMissionProgress && state.groupMissionProgress[gm.id]) || 0;
        const pct = Math.min(100, Math.round((count / gm.targetContributions) * 100));
        const done = count >= gm.targetContributions;
        return `
          <div class="task-card ${done ? "done" : ""}">
            <div class="task-card-head">
              <h4>${gm.icon} ${gm.title}</h4>
              <span class="task-pill ${gm.evidenceType}">${
          gm.evidenceType === "honor" ? "⚜️ Honor Guía y Scout" : "📸 Evidencia Real"
        }</span>
            </div>
            <p>${gm.desc}</p>
            <div class="task-progress-row">
              <span>${count}/${gm.targetContributions} aportes</span>
              <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
              <span>${done ? "✨ En 3D!" : gm.campUpgradeLabel}</span>
            </div>
            <div class="task-card-actions">
              <button class="btn-primary ${done ? "completed-btn" : ""}" data-group-mission="${gm.id}">
                ${done ? "🏕️ ¡Construido en Parque El Bosque! (+Aportar)" : `Aportar al Grupo (+${gm.xpReward} XP)`}
              </button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
  scopeGroupEl.querySelectorAll("[data-group-mission]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const gm = GROUP_MISSIONS.find((x) => x.id === btn.dataset.groupMission);
      if (!gm) return;
      openEvidenceModal({
        kind: "group",
        id: gm.id,
        icon: gm.icon,
        title: gm.title,
        subtitle: `Meta Colectiva Grupo ${session.groupNumber} • Desbloquea: ${gm.campUpgradeLabel}`,
        story: gm.desc,
        evidenceType: gm.evidenceType,
        honorNote: gm.honorNote,
        evidencePrompt: gm.evidencePrompt,
        submitLabel: "Sumar Aporte al Grupo",
        xpReward: gm.xpReward,
        communityPoints: gm.communityPoints,
      });
    });
  });

  // Render Comunidad Viva Events (🏘️ Barrio — playable 3D quests with 3-min anti-farming cooldown!)
  scopeCommunityEl.innerHTML = `
    <h3 class="section-title">🏘️ Comunidad Viva — Barrio El Bosque</h3>
    <p class="section-hint">Misiones 3D reales en las calles (escoltar hasta su casa, recoger residuos, regar). Tienen enfriamiento de 3 min para evitar farmeo.</p>
    <div class="mission-list-stack">
      ${COMMUNITY_EVENTS.map((evt) => {
        const remSec = community ? community.getCooldownRemainingSec(evt.id) : 0;
        const cooling = remSec > 0;
        const mins = Math.floor(remSec / 60);
        const secs = remSec % 60;
        const actor = community ? community.getActorById(evt.id) : null;
        const title =
          actor && evt.npcType === "elder"
            ? `Acompañar a ${actor.displayName} hasta su casa`
            : actor && evt.npcType === "dog"
            ? `Llevar a ${actor.displayName} con su familia`
            : evt.title;
        return `
          <div class="task-card ${cooling ? "done" : ""}">
            <div class="task-card-head">
              <h4>${evt.icon} ${title}</h4>
              <span class="task-pill ${evt.evidenceType}">${
          evt.evidenceType === "honor" ? "⚜️ Honor Guía y Scout" : "📸 Evidencia Real"
        }</span>
            </div>
            <p>${evt.story}</p>
            <div class="task-card-actions">
              <button class="btn-primary ${cooling ? "completed-btn" : ""}" data-start-evt="${evt.id}" ${
          cooling ? "disabled" : ""
        }>
                ${
                  cooling
                    ? `⏳ Nuevo vecino en ${mins}m ${secs}s`
                    : `🤝 Iniciar Misión 3D (+${evt.communityPoints} pts)`
                }
              </button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
  scopeCommunityEl.querySelectorAll("[data-start-evt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (community) {
        if (window.innerWidth <= 820) {
          sidePanel.classList.add("collapsed");
          togglePanelBtn.textContent = "🎯 Menú";
        }
        community.startEventQuestById(btn.dataset.startEvt);
      }
    });
  });

  techTreeListEl.innerHTML = ERAS.map((eItem) => {
    const unlocked = state.xp >= eItem.minXp;
    return `
      <div class="era-card ${unlocked ? "unlocked" : ""}">
        <h4>${unlocked ? "✅" : "🔒"} ${eItem.name} (${eItem.minXp} XP)</h4>
        <p>${eItem.unlocks}</p>
      </div>
    `;
  }).join("");

  const liveOthers = Array.from(remotePlayers.values());
  peersListEl.innerHTML = `
    <div class="peer-row"><span><span class="peer-dot"></span>${session.playerName} (Tú)</span><strong>${BRANCH_LABELS[session.branch]}</strong></div>
    ${liveOthers
      .map(
        (rp) =>
          `<div class="peer-row" style="border:1px solid rgba(34,197,94,0.45);"><span><span class="peer-dot"></span>🟢 ${rp.name} (En vivo)</span><strong>${
            BRANCH_LABELS[rp.branch] || rp.branch
          }</strong></div>`
      )
      .join("")}
    ${SIMULATED_PEERS.map(
      (p) => `<div class="peer-row"><span><span class="peer-dot" style="background:#38bdf8;"></span>${p.name} (Bot)</span><span>${BRANCH_LABELS[p.branch]}</span></div>`
    ).join("")}
  `;

  badgesGridEl.innerHTML = ZONES.map((z) => {
    const earned = state.completedZones.includes(z.id);
    return `
      <div class="badge-tile ${earned ? "earned" : ""}">
        <span class="b-icon">${z.icon}</span>
        <div class="b-name">${z.badgeName}</div>
        <small>${earned ? "Obtenida" : "Pendiente"}</small>
      </div>
    `;
  }).join("");

  // Sync Settings Tab summary & Demo Mode availability
  if (settingsProfileSummaryEl) {
    const avText = session.avatarType === "guia" ? "⚜️ Guía" : "🏕️ Scout";
    const rlText = session.role === "dirigente" ? "🧭 Dirigente" : "🎒 Joven";
    const ts = state.treeState || { stage: 0, treesBloomed: 0 };
    settingsProfileSummaryEl.textContent = `${session.playerName} • ${avText} • ${rlText} • Grupo ${session.groupNumber} • 🌿 Roble: Etapa ${ts.stage}/4 (${ts.treesBloomed || 0} florecidos)`;
  }
  if (settingsSoundBtn) {
    settingsSoundBtn.textContent = isAudioMuted() ? "🔇 Sonido: Silenciado" : "🔊 Sonido: Activado";
  }
  const isLeader = session.role === "dirigente";
  if (demoRolePillEl) {
    demoRolePillEl.textContent = isLeader ? "🧭 Dirigente" : "🔒 Solo Dirigente";
    demoRolePillEl.className = `status-chip ${isLeader ? "approved" : "pending"}`;
  }
  if (demoToolsHintEl) {
    demoToolsHintEl.textContent = isLeader
      ? "Herramientas activas para demostrar en vivo el crecimiento diario del Roble y las misiones del barrio."
      : "Entra con Rol 🧭 Dirigente (PIN demo: 1915) desde Cambiar Perfil para activar los botones de demostración.";
  }
  if (demoNextDayBtn) demoNextDayBtn.disabled = !isLeader;
  if (demoClearCooldownsBtn) demoClearCooldownsBtn.disabled = !isLeader;

  // Sync Official Group Neckerchief inputs
  const scarfColors = getGroupScarfColors();
  if (scarfPrimaryInput) scarfPrimaryInput.value = scarfColors.primary;
  if (scarfBorderInput) scarfBorderInput.value = scarfColors.border;

  // Render Impact Real del Grupo card
  const allEntries = state.bitacora || [];
  const approvedCount = allEntries.filter((e) => e.status === "approved").length;
  const pendingCount = allEntries.filter((e) => !e.status || e.status === "pending").length;
  const realPhotoCount = allEntries.filter((e) => Boolean(e.thumb)).length;
  const minigameCount = allEntries.filter((e) => (e.mode || "").includes("Minijuego")).length;
  const estHours = Math.max(
    0,
    Math.round(((allEntries.length - minigameCount) * 0.5 + (state.communityPoints || 0) / 40) * 10) / 10
  );

  if (impactGridEl) {
    impactGridEl.innerHTML = `
      <div class="impact-metric"><strong>${approvedCount} / ${allEntries.length}</strong><span>✅ Evidencias aprobadas (${pendingCount} pend.)</span></div>
      <div class="impact-metric"><strong>${estHours} h</strong><span>⏱️ Servicio comunitario est.</span></div>
      <div class="impact-metric"><strong>${realPhotoCount} 📸</strong><span>Fotos reales verificables</span></div>
      <div class="impact-metric"><strong>${state.communityPoints || 0} pts</strong><span>🏘️ Impacto en el Barrio</span></div>
    `;
  }

  if (bitacoraHintEl) {
    bitacoraHintEl.textContent =
      session.role === "dirigente"
        ? "🧭 Modo Dirigente activo: puedes aprobar evidencias (+25 XP) o pedir mejora en vivo."
        : "Evidencias reales y buenas acciones registradas por tu Grupo Guía y Scout.";
  }

  if (bitacoraListEl) {
    const filtered = allEntries.filter((item) => {
      if (activeBitacoraFilter === "pending") return !item.status || item.status === "pending";
      if (activeBitacoraFilter === "approved") return item.status === "approved";
      return true;
    });

    if (filtered.length === 0) {
      bitacoraListEl.innerHTML = `<div class="bitacora-item"><p>No hay registros en este filtro todavía.</p></div>`;
    } else {
      bitacoraListEl.innerHTML = filtered
        .slice(0, 12)
        .map((item) => {
          const st = item.status || "pending";
          const statusChip =
            st === "approved"
              ? `<span class="status-chip approved">✅ Aprobada${item.reviewedBy ? ` (${item.reviewedBy})` : ""}</span>`
              : st === "needs_review"
              ? `<span class="status-chip needs_review">🔄 Mejorar${item.reviewedBy ? ` (${item.reviewedBy})` : ""}</span>`
              : `<span class="status-chip pending">⏳ Pendiente</span>`;

          const leaderBtns =
            session.role === "dirigente" && item.id
              ? `
                <div class="dirigente-actions">
                  ${
                    st !== "approved"
                      ? `<button class="btn-mini btn-approve" data-review-id="${item.id}" data-review-status="approved">✅ Aprobar (+25 XP)</button>`
                      : ""
                  }
                  ${
                    st !== "needs_review"
                      ? `<button class="btn-mini btn-review" data-review-id="${item.id}" data-review-status="needs_review">🔄 Pedir mejora</button>`
                      : ""
                  }
                </div>
              `
              : "";

          return `
            <div class="bitacora-item">
              <div class="bitacora-item-head">
                <span>${item.icon} ${item.title}</span>
                ${statusChip}
              </div>
              <p>${item.note}</p>
              <p style="margin-top:3px;opacity:0.75;">${item.author} • ${item.mode} • +${item.xp} XP • ${item.date}</p>
              ${item.thumb ? `<img class="bitacora-thumb" src="${item.thumb}" alt="Evidencia" />` : ""}
              ${leaderBtns}
            </div>
          `;
        })
        .join("");

      if (session.role === "dirigente") {
        bitacoraListEl.querySelectorAll("[data-review-id]").forEach((btn) => {
          btn.addEventListener("click", () => {
            reviewBitacoraEntry(btn.dataset.reviewId, btn.dataset.reviewStatus);
          });
        });
      }
    }
  }
}

function reviewBitacoraEntry(entryId, status) {
  fetch("/api/group/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      group: session.groupNumber,
      clientId: CLIENT_ID,
      entryId,
      status,
      reviewer: session.playerName,
      pin: session.leaderPin || "1915",
    }),
  })
    .then((r) => r.json())
    .then((data) => {
      if (!data.ok) {
        showMapToast(`🔒 ${data.error || "No se pudo validar el PIN de Dirigente"}`, 3200);
        return;
      }
      applyServerGroupState(data.state);
      if (status === "approved") {
        playSuccessFanfare();
        showMapToast(`✅ Evidencia aprobada${data.bonusXp ? ` (+${data.bonusXp} XP al grupo)` : ""}`, 2800);
      } else {
        playClickPop();
        showMapToast("🔄 Se marcó para mejora y se notificó al grupo", 2600);
      }
    })
    .catch(() => {
      showMapToast("📴 Necesitas conexión al servidor para aprobar evidencias del grupo", 2800);
    });
}

if (saveScarfBtn) {
  saveScarfBtn.addEventListener("click", () => {
    const scarfPrimary = scarfPrimaryInput ? scarfPrimaryInput.value : "#16a34a";
    const scarfBorder = scarfBorderInput ? scarfBorderInput.value : "#facc15";
    state.groupConfig = { scarfPrimary, scarfBorder };
    saveGroupState();
    applyGroupScarfColorsToAllAvatars();
    playClickPop();
    showMapToast(`🧣 Pañoleta oficial aplicada al Grupo ${session.groupNumber}`, 2600);

    fetch("/api/group/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        group: session.groupNumber,
        clientId: CLIENT_ID,
        author: session.playerName,
        scarfPrimary,
        scarfBorder,
      }),
    }).catch(() => {});
  });
}

if (copyImpactBtn) {
  copyImpactBtn.addEventListener("click", () => {
    const entries = state.bitacora || [];
    const approved = entries.filter((e) => e.status === "approved").length;
    const photos = entries.filter((e) => Boolean(e.thumb)).length;
    const estHours = Math.max(
      0,
      Math.round((entries.length * 0.5 + (state.communityPoints || 0) / 40) * 10) / 10
    );
    const report = [
      `⚜️ REPORTE DE IMPACTO — GRUPO ${session.groupNumber} (Guías y Scouts de CR)`,
      `📅 Fecha: ${new Date().toLocaleDateString("es-CR")}`,
      `🌟 Era actual: ${getCurrentEra().name} (${state.xp} XP)`,
      `🗺️ Exploración El Bosque: ${exploreDisplayEl ? exploreDisplayEl.textContent : "—"}`,
      `🏘️ Impacto Comunitario: ${state.communityPoints || 0} pts (~${estHours} horas de servicio)`,
      `✅ Evidencias aprobadas por Dirigente: ${approved} de ${entries.length} (${photos} fotos reales)`,
      `🏅 Insignias de Zona: ${(state.completedZones || []).length} / ${ZONES.length}`,
    ].join("\n");

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(report)
        .then(() => {
          playClickPop();
          showMapToast("📋 ¡Reporte de Impacto copiado! Listo para WhatsApp o Patrocinadores", 3200);
        })
        .catch(() => showMapToast(report, 5000));
    } else {
      showMapToast("📋 Reporte listo en consola", 2600);
    }
  });
}

if (bitacoraFiltersEl) {
  bitacoraFiltersEl.querySelectorAll("[data-bfilter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeBitacoraFilter = btn.dataset.bfilter || "all";
      bitacoraFiltersEl.querySelectorAll("[data-bfilter]").forEach((b) => {
        b.classList.toggle("active", b.dataset.bfilter === activeBitacoraFilter);
      });
      renderAllUI();
    });
  });
}

if (toggleSoundBtn) {
  toggleSoundBtn.textContent = isAudioMuted() ? "🔇" : "🔊";
  toggleSoundBtn.addEventListener("click", () => {
    const nowMuted = toggleAudioMute();
    toggleSoundBtn.textContent = nowMuted ? "🔇" : "🔊";
    if (settingsSoundBtn) {
      settingsSoundBtn.textContent = nowMuted ? "🔇 Sonido: Silenciado" : "🔊 Sonido: Activado";
    }
    showMapToast(nowMuted ? "🔇 Sonidos silenciados" : "🔊 Sonidos Guías y Scouts activados", 1800);
  });
}

if (settingsChangeProfileBtn) {
  settingsChangeProfileBtn.addEventListener("click", () => {
    syncEntryModalInputs();
    entryModal.classList.remove("hidden");
  });
}

if (settingsSoundBtn) {
  settingsSoundBtn.addEventListener("click", () => {
    if (toggleSoundBtn) toggleSoundBtn.click();
  });
}

if (settingsFogBtn) {
  settingsFogBtn.addEventListener("click", () => {
    const btn = document.getElementById("toggle-fog-btn");
    if (btn) btn.click();
  });
}

if (settingsFsBtn) {
  settingsFsBtn.addEventListener("click", () => {
    const btn = document.getElementById("fullscreen-btn");
    if (btn) btn.click();
  });
}

if (demoNextDayBtn) {
  demoNextDayBtn.addEventListener("click", () => {
    if (session.role !== "dirigente") {
      showMapToast("🔒 Entra en Modo Dirigente (PIN: 1915) para usar controles de demostración", 2800);
      return;
    }
    const cur = state.treeState || { stage: 0, lastCareDate: null, treesBloomed: 0 };
    const nextStage = cur.stage >= 4 ? 0 : cur.stage;
    state.treeState = {
      stage: nextStage,
      lastCareDate: null,
      treesBloomed: cur.treesBloomed || 0,
    };
    saveGroupState();
    syncCommunityEventVisuals();
    renderAllUI();
    playClickPop();
    pushGroupUpdate({
      replaceTreeState: true,
      summary: `⏩ Simuló el día siguiente para el Roble de Sabana (listo Día ${nextStage + 1}/4)`,
      patch: { treeState: state.treeState },
    });
    showMapToast(`⏩ Día simulado: ¡el Roble de Sabana está listo para el Día ${nextStage + 1}/4!`, 3400);
  });
}

if (demoClearCooldownsBtn) {
  demoClearCooldownsBtn.addEventListener("click", () => {
    if (session.role !== "dirigente") {
      showMapToast("🔒 Entra en Modo Dirigente (PIN: 1915) para usar controles de demostración", 2800);
      return;
    }
    state.eventCooldowns = {};
    saveGroupState();
    if (community) community.clearAllCooldowns();
    renderAllUI();
    playClickPop();
    pushGroupUpdate({
      clearCooldowns: true,
      summary: "⏱️ Reactivó todas las misiones del barrio para demostración",
    });
    showMapToast("⏱️ ¡Todas las misiones de Comunidad Viva reactivadas al instante!", 3000);
  });
}

function initMinigames() {
  minigames = createMinigamesController({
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
    onPlayerTeleport: (wx, wz) => {
      isMovingToTarget = false;
      destRing.visible = false;
      const py = getWalkableGroundY(wx, wz);
      playerPos.set(wx, py, wz);
      playerGroup.position.copy(playerPos);
      camTarget.copy(playerPos);
    },
    onCameraZoomOverride: (z) => {
      cameraZoom = z;
    },
    onEnterBattleFog: (sx, sz) => {
      inBattleFogMode = true;
      fogVisible = true;
      fogLayerMeshes.forEach((m) => { m.visible = true; });
      if (cloudPuffMesh) cloudPuffMesh.visible = true;
      if (toggleFogBtn) toggleFogBtn.textContent = "👁️ Vista Libre";
      resetFogCanvas();
      paintFogReveal(sx, sz, 13); // ONLY the starting circle around player is revealed!
      syncCloudPuffsFromFogCanvas(true);
    },
    onRevealBattleFog: (wx, wz) => {
      if (inBattleFogMode) paintFogReveal(wx, wz, 13);
    },
    onExitBattleFog: () => {
      inBattleFogMode = false;
      reloadGroupFogVisuals();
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

  const playCazaBtn = document.getElementById("play-caza-btn");
  const playArgollaBtn = document.getElementById("play-argolla-btn");
  const playKimBtn = document.getElementById("play-kim-btn");
  const playRallyBtn = document.getElementById("play-rally-btn");
  const playPanueloBtn = document.getElementById("play-panuelo-btn");
  if (playCazaBtn) {
    playCazaBtn.addEventListener("click", () => {
      sidePanel.classList.add("collapsed");
      togglePanelBtn.textContent = "🎯 Menú";
      minigames.startRobandoLaCaza();
    });
  }
  if (playArgollaBtn) {
    playArgollaBtn.addEventListener("click", () => {
      sidePanel.classList.add("collapsed");
      togglePanelBtn.textContent = "🎯 Menú";
      minigames.startArgollaIndia();
    });
  }
  if (playKimBtn) {
    playKimBtn.addEventListener("click", () => {
      minigames.startKimAndKnots();
    });
  }
  if (playRallyBtn) {
    playRallyBtn.addEventListener("click", () => {
      sidePanel.classList.add("collapsed");
      togglePanelBtn.textContent = "🎯 Menú";
      minigames.startRallyDeClaves();
    });
  }
  if (playPanueloBtn) {
    playPanueloBtn.addEventListener("click", () => {
      sidePanel.classList.add("collapsed");
      togglePanelBtn.textContent = "🎯 Menú";
      minigames.startRobarElPanuelo();
    });
  }

  // Connect live multiplayer room for current Group Number
  connectLiveRoom();
}

// --- FASE 6: LIVE MULTIPLAYER ROOM CLIENT (2-3+ REAL PLAYERS PER GROUP) ---
function clearRemotePlayers() {
  remotePlayers.forEach((rp) => {
    scene.remove(rp.mesh);
    rp.label.remove();
  });
  remotePlayers.clear();
}

function updateLiveStatusPill(online) {
  if (!liveStatusPillEl) return;
  if (!online) {
    liveStatusPillEl.textContent = "📴 Modo Offline";
    liveStatusPillEl.classList.add("offline");
  } else {
    const total = remotePlayers.size + 1;
    liveStatusPillEl.textContent = `🟢 En vivo: ${total}`;
    liveStatusPillEl.classList.remove("offline");
  }
}

function connectLiveRoom() {
  if (liveEventSource) {
    liveEventSource.close();
    liveEventSource = null;
  }
  clearRemotePlayers();

  try {
    const url = `/api/events?group=${encodeURIComponent(session.groupNumber)}&id=${encodeURIComponent(CLIENT_ID)}`;
    liveEventSource = new EventSource(url);

    liveEventSource.addEventListener("open", () => {
      updateLiveStatusPill(true);
      syncSelfToServer(true);
      syncLocalStateWithServer();
      flushPendingFogReveals();
    });

    liveEventSource.addEventListener("error", () => {
      updateLiveStatusPill(false);
    });

    liveEventSource.addEventListener("roster", (e) => {
      try {
        const list = JSON.parse(e.data);
        const activeIds = new Set();
        let rosterChanged = false;

        list.forEach((p) => {
          if (p.id === CLIENT_ID) return;
          activeIds.add(p.id);
          let rp = remotePlayers.get(p.id);
          if (!rp) {
            const scarfColors = getGroupScarfColors();
            const mesh = createScoutAvatar(BRANCH_COLORS[p.branch] || 0x22c55e, false, {
              avatarType: p.avatarType === "guia" ? "guia" : "scout",
              role: p.role === "dirigente" ? "dirigente" : "joven",
              scarfPrimary: scarfColors.primary,
              scarfBorder: scarfColors.border,
            });
            mesh.position.set(p.x, p.y, p.z);
            scene.add(mesh);
            const label = document.createElement("div");
            label.className = "peer-label";
            label.style.borderColor = p.role === "dirigente" ? "#fbbf24" : "#22c55e";
            const badgePrefix = p.role === "dirigente" ? "🧭" : p.avatarType === "guia" ? "⚜️" : "🟢";
            label.textContent = `${badgePrefix} ${p.name}`;
            markersLayer.appendChild(label);
            rp = {
              id: p.id,
              name: p.name,
              branch: p.branch,
              avatarType: p.avatarType || "scout",
              role: p.role || "joven",
              mesh,
              label,
              targetPos: new THREE.Vector3(p.x, p.y, p.z),
              targetRotY: p.rotY || 0,
              moving: Boolean(p.moving),
            };
            remotePlayers.set(p.id, rp);
            rosterChanged = true;
            showMapToast(`🟢 ${p.name} se conectó al Grupo ${session.groupNumber}`, 2600);
          } else {
            rp.targetPos.set(p.x, p.y, p.z);
            rp.targetRotY = p.rotY || 0;
            rp.moving = Boolean(p.moving);
            if (rp.name !== p.name) {
              rp.name = p.name;
              const badgePrefix = rp.role === "dirigente" ? "🧭" : rp.avatarType === "guia" ? "⚜️" : "🟢";
              rp.label.textContent = `${badgePrefix} ${p.name}`;
            }
          }
          // Real teammate footsteps also reveal shared group Fog of War!
          if (!inBattleFogMode && fogLoaded) {
            paintFogReveal(p.x, p.z, 16);
          }
        });

        for (const [id, rp] of remotePlayers.entries()) {
          if (!activeIds.has(id)) {
            scene.remove(rp.mesh);
            rp.label.remove();
            remotePlayers.delete(id);
            rosterChanged = true;
          }
        }

        updateLiveStatusPill(true);
        if (rosterChanged) renderAllUI();
      } catch {
        // ignore parse errors
      }
    });

    liveEventSource.addEventListener("signal", (e) => {
      try {
        const sig = JSON.parse(e.data);
        if (sig.fromId !== CLIENT_ID) playScoutWhistle();
        showMapToast(`${sig.name}: ${sig.text}`, 3600);
      } catch {
        // ignore
      }
    });

    liveEventSource.addEventListener("group_state", (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (String(msg.group) !== String(session.groupNumber)) return;
        applyServerGroupState(msg.state, msg);
      } catch {
        // ignore
      }
    });

    liveEventSource.addEventListener("fog_reveal", (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (String(msg.group) !== String(session.groupNumber)) return;
        if (msg.fromClientId === CLIENT_ID) return;
        if (Array.isArray(msg.reveals) && msg.reveals.length > 0) {
          state.fogReveals = Array.isArray(state.fogReveals) ? state.fogReveals : [];
          msg.reveals.forEach((pt) => {
            if (state.fogReveals.length < 6000) state.fogReveals.push(pt);
          });
          applyFogReveals(msg.reveals, false);
          if (terrainBounds && !inBattleFogMode && fogLoaded) {
            state.fogDataUrl = fogCanvas.toDataURL("image/png");
          }
          saveGroupState();
        }
      } catch {
        // ignore
      }
    });

    liveEventSource.addEventListener("group_reset", (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (String(msg.group) !== String(session.groupNumber)) return;
        if (msg.fromClientId === CLIENT_ID) return;
        state = createDefaultGroupState();
        appliedFogCells.clear();
        pendingFogReveals.length = 0;
        saveGroupState();
        reloadGroupFogVisuals();
        syncAllWorldPropsFromState();
        renderAllUI();
        showMapToast(`🔄 ${msg.author || "Un dirigente"} reinició el mapa del Grupo ${session.groupNumber}`, 3600);
      } catch {
        // ignore
      }
    });
  } catch {
    updateLiveStatusPill(false);
  }
}

function syncSelfToServer(force = false, moving = false) {
  const now = performance.now();
  const interval = moving ? 160 : 2800;
  if (!force && now - lastSyncTime < interval) return;
  lastSyncTime = now;

  fetch("/api/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: CLIENT_ID,
      group: session.groupNumber,
      name: session.playerName,
      branch: session.branch,
      avatarType: session.avatarType || "scout",
      role: session.role || "joven",
      x: playerPos.x,
      y: playerPos.y,
      z: playerPos.z,
      rotY: playerGroup.rotation.y,
      moving,
    }),
  }).catch(() => {});
}

document.querySelectorAll("[data-signal]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const text = btn.dataset.signal;
    playScoutWhistle();
    showMapToast(`Tú: ${text}`, 2400);
    fetch("/api/signal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: CLIENT_ID,
        group: session.groupNumber,
        name: session.playerName,
        text,
        x: playerPos.x,
        z: playerPos.z,
      }),
    }).catch(() => {});
  });
});

// --- COLLISION-AWARE MOVEMENT HELPER ---
function tryMovePlayer(dx, dz) {
  const stepLen = Math.hypot(dx, dz);
  if (stepLen < 1e-6) return false;

  // Auto-unstuck: if player somehow grazed an obstacle corner, gently nudge to nearest walkable cell
  if (!isWalkable(playerPos.x, playerPos.z, 0.02)) {
    const safe = findNearestWalkable(playerPos.x, playerPos.z, 0.65);
    playerPos.x = THREE.MathUtils.lerp(playerPos.x, safe.x, 0.45);
    playerPos.z = THREE.MathUtils.lerp(playerPos.z, safe.z, 0.45);
  }

  const nextX = playerPos.x + dx;
  const nextZ = playerPos.z + dz;
  if (isWalkable(nextX, nextZ)) {
    playerPos.x = nextX;
    playerPos.z = nextZ;
    return true;
  }

  // Smooth 360° angular wall-sliding (handles El Bosque's 13.2° tilted streets & corners effortlessly!)
  const baseAng = Math.atan2(dz, dx);
  const slideAngles = [0.32, -0.32, 0.64, -0.64, 0.96, -0.96, 1.28, -1.28];
  for (let i = 0; i < slideAngles.length; i++) {
    const off = slideAngles[i];
    const scale = Math.max(0.35, Math.cos(off));
    const sx = Math.cos(baseAng + off) * stepLen * scale;
    const sz = Math.sin(baseAng + off) * stepLen * scale;
    if (isWalkable(playerPos.x + sx, playerPos.z + sz)) {
      playerPos.x += sx;
      playerPos.z += sz;
      return true;
    }
  }

  // Fallback axis slide with zero clearance for tight curb corners
  if (Math.abs(dx) > 1e-5 && isWalkable(nextX, playerPos.z, 0)) {
    playerPos.x = nextX;
    return true;
  }
  if (Math.abs(dz) > 1e-5 && isWalkable(playerPos.x, nextZ, 0)) {
    playerPos.z = nextZ;
    return true;
  }

  // Friendly diegetic toast when trying to cross the outer patrol perimeter
  const nextDist = Math.hypot(nextX - mapCenter.x, nextZ - mapCenter.z);
  const currDist = Math.hypot(playerPos.x - mapCenter.x, playerPos.z - mapCenter.z);
  if (nextDist > mapRadius * 0.915 && nextDist > currDist) {
    const now = performance.now();
    if (now - lastBoundaryToastTime > 4500) {
      lastBoundaryToastTime = now;
      showMapToast("⚜️ Límite de patrulla de El Bosque — ¡Más sectores del Valle Central próximamente!", 2800);
    }
  }
  return false;
}

// --- PROJECTION & ANIMATION LOOP ---
function projectToScreen(worldPos, labelEl, yOffset = 0) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const p = worldPos.clone();
  p.y += yOffset;
  p.project(camera);
  if (p.z > 1) {
    labelEl.style.display = "none";
    return;
  }
  labelEl.style.display = "flex";
  labelEl.style.left = `${(p.x * 0.5 + 0.5) * w}px`;
  labelEl.style.top = `${(-p.y * 0.5 + 0.5) * h}px`;
}

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  // Update 3D white volumetric mist shaders
  for (let i = 0; i < fogLayerMaterials.length; i++) {
    fogLayerMaterials[i].uniforms.uTime.value = elapsed;
  }

  // Update 3D instanced cloud puffs (smooth dissolve as map is explored)
  if (cloudPuffMesh && cloudPuffs.length > 0) {
    for (let i = 0; i < cloudPuffs.length; i++) {
      const p = cloudPuffs[i];
      p.currentScale = THREE.MathUtils.lerp(p.currentScale, p.targetScale, Math.min(1, dt * 4.5));
      if (p.currentScale < 0.01) {
        dummyObj.scale.set(0, 0, 0);
        dummyObj.position.set(p.x, -50, p.z);
      } else {
        const driftX = Math.sin(elapsed * 0.25 + p.phase) * 0.14;
        const driftY = Math.cos(elapsed * 0.45 + p.phase) * 0.06;
        dummyObj.position.set(p.x + driftX, p.y + driftY, p.z);
        dummyObj.rotation.set(0, p.rotY + elapsed * 0.04, 0);
        dummyObj.scale.setScalar(p.currentScale);
      }
      dummyObj.updateMatrix();
      cloudPuffMesh.setMatrixAt(i, dummyObj.matrix);
    }
    cloudPuffMesh.instanceMatrix.needsUpdate = true;
  }

  // Animate Central Park campfire flame
  if (campFlameMesh) {
    campFlameMesh.scale.y = 0.9 + Math.sin(elapsed * 11) * 0.16;
    campFlameMesh.scale.x = 0.95 + Math.cos(elapsed * 8) * 0.08;
  }

  // Animate moving El Bosque traffic (cars, pickups, San José urban buses & delivery trucks)
  updateTrafficVehicles(dt);

  // Phase 4: Strolling neighborhood walkers, park birds/butterflies & gentle Scout flag wave
  updateNeighborhoodWalkers(dt, elapsed);
  updateParkFauna(dt, elapsed);
  if (scoutFlagCloth) {
    scoutFlagCloth.rotation.y = Math.sin(elapsed * 3.4) * 0.16;
  }
  if (valleHorizon) {
    valleHorizon.update(dt, elapsed);
  }

  // Smooth Q/E keyboard map rotation
  if (keysDown.has("q")) targetAzimuth -= 1.6 * dt;
  if (keysDown.has("e")) targetAzimuth += 1.6 * dt;
  currentAzimuth = THREE.MathUtils.lerp(currentAzimuth, targetAzimuth, 0.14);

  // Update Scout Compass needle/dial live (World -Z = True North!)
  if (compassDialEl) {
    compassDialEl.style.transform = `rotate(${THREE.MathUtils.radToDeg(currentAzimuth).toFixed(1)}deg)`;
  }

  // Player Movement (360° Virtual Joystick + Camera-relative WASD/Arrows + Smart A* Tap-to-Walk)
  const isShiftDown = keysDown.has("shift") || isMobileSprintOn;
  let playerMoving = false;
  let playerSprinting = false;

  let forwardInput = 0;
  let rightInput = 0;
  let analogFactor = 1.0;

  if (joyInput.active && joyInput.mag >= 0.14) {
    forwardInput = joyInput.y;
    rightInput = joyInput.x;
    analogFactor = joyInput.mag >= 0.76 ? 1.0 : 0.45 + 0.55 * joyInput.mag;
  } else {
    if (keysDown.has("w") || keysDown.has("arrowup")) forwardInput += 1;
    if (keysDown.has("s") || keysDown.has("arrowdown")) forwardInput -= 1;
    if (keysDown.has("d") || keysDown.has("arrowright")) rightInput += 1;
    if (keysDown.has("a") || keysDown.has("arrowleft")) rightInput -= 1;
  }

  const camFwdX = -Math.sin(currentAzimuth);
  const camFwdZ = -Math.cos(currentAzimuth);
  const camRightX = Math.cos(currentAzimuth);
  const camRightZ = -Math.sin(currentAzimuth);
  const kx = forwardInput * camFwdX + rightInput * camRightX;
  const kz = forwardInput * camFwdZ + rightInput * camRightZ;

  if (Math.hypot(kx, kz) > 0.01) {
    clearActivePath();
    if (strategyCamera && !strategyCamera.isFollowingPlayer()) {
      strategyCamera.focusOnPlayer({ snap: false });
    }
    playerSprinting = isShiftDown || (joyInput.active && joyInput.mag >= 0.76);
    const baseSpeed = playerSprinting ? SPRINT_SPEED : WALK_SPEED * analogFactor;
    const speed = baseSpeed * dt;
    const dir = new THREE.Vector3(kx, 0, kz).normalize();
    const moved = tryMovePlayer(dir.x * speed, dir.z * speed);
    playerMoving = moved;
    playerPos.y = getWalkableGroundY(playerPos.x, playerPos.z);
    playerGroup.position.copy(playerPos);
    playerGroup.rotation.y = Math.atan2(dir.x, dir.z);
    if (moved) revealAtWorldPos(playerPos.x, playerPos.z);
  } else if (isMovingToTarget && activePath.length > 0) {
    const nextWp = activePath[0];
    const delta = new THREE.Vector3(nextWp.x - playerPos.x, 0, nextWp.z - playerPos.z);
    const dist = delta.length();
    if (dist < 0.14) {
      activePath.shift();
      if (activePath.length === 0) {
        clearActivePath();
      } else {
        updatePathVisual();
      }
    } else {
      playerSprinting = isClickSprinting || isShiftDown;
      const speed = Math.min(dist, (playerSprinting ? SPRINT_SPEED : WALK_SPEED) * dt);
      delta.normalize();

      let moved = tryMovePlayer(delta.x * speed, delta.z * speed);
      if (!moved) {
        const baseAng = Math.atan2(delta.z, delta.x);
        for (const offset of [0.55, -0.55, 1.1, -1.1, 1.55, -1.55]) {
          const sx = Math.cos(baseAng + offset) * speed;
          const sz = Math.sin(baseAng + offset) * speed;
          if (tryMovePlayer(sx, sz)) {
            moved = true;
            break;
          }
        }
      }

      if (!moved) {
        // Skip jammed intermediate corner or cleanly re-path once instead of stopping dead!
        if (activePath.length > 1) {
          activePath.shift();
          updatePathVisual();
        } else {
          clearActivePath();
        }
      } else {
        playerMoving = true;
        playerPos.y = getWalkableGroundY(playerPos.x, playerPos.z);
        playerGroup.position.copy(playerPos);
        playerGroup.rotation.y = Math.atan2(delta.x, delta.z);
        revealAtWorldPos(playerPos.x, playerPos.z);
        updatePathVisual();
      }
    }
  }

  animateScoutAvatar(playerAvatarMesh, playerMoving, playerSprinting, dt, elapsed);
  syncSelfToServer(false, playerMoving);

  // Smoothly animate live connected multiplayer teammates
  remotePlayers.forEach((rp) => {
    rp.mesh.position.lerp(rp.targetPos, Math.min(1, dt * 10));
    rp.mesh.rotation.y = rp.targetRotY;
    animateScoutAvatar(rp.mesh, rp.moving, false, dt, elapsed);
    projectToScreen(rp.mesh.position, rp.label, 0.25);
  });

  // Auto-select zone when player walks close to a station
  ZONES.forEach((zone) => {
    const zp = zoneWorldPositions.get(zone.id);
    if (!zp) return;
    const dZone = Math.hypot(playerPos.x - zp.x, playerPos.z - zp.z);
    if (dZone < 1.35 && selectedZoneId !== zone.id) {
      selectedZoneId = zone.id;
      renderAllUI();
    }
  });

  // Animate simulated group peers gently patrolling walkable park/street paths
  peerActors.forEach((peer) => {
    const targetX = peer.origin.x + Math.cos(elapsed * 0.4 + peer.phase) * 0.65;
    const targetZ = peer.origin.z + Math.sin(elapsed * 0.32 + peer.phase) * 0.65;
    let peerMoved = false;
    if (isWalkable(targetX, targetZ, 0.08)) {
      const dx = targetX - peer.current.x;
      const dz = targetZ - peer.current.z;
      if (Math.hypot(dx, dz) > 0.002) {
        peer.mesh.rotation.y = Math.atan2(dx, dz);
        peerMoved = true;
      }
      peer.current.set(targetX, getWalkableGroundY(targetX, targetZ), targetZ);
      peer.mesh.position.copy(peer.current);
    }
    animateScoutAvatar(peer.mesh, peerMoved, false, dt, elapsed + peer.phase);
    projectToScreen(peer.mesh.position, peer.label, 0.24);
  });

  // Smooth rotatable strategy isometric camera (Follow Scout OR Free Pan / RCT Edge-Scroll)
  if (strategyCamera) {
    strategyCamera.update(dt);
  } else {
    camTarget.lerp(playerPos, 0.09);
  }
  const desiredCam = new THREE.Vector3(
    camTarget.x + Math.sin(currentAzimuth) * ISO_HORIZ_DIST * cameraZoom,
    camTarget.y + ISO_HEIGHT * cameraZoom,
    camTarget.z + Math.cos(currentAzimuth) * ISO_HORIZ_DIST * cameraZoom
  );
  camera.position.lerp(desiredCam, 0.12);
  camera.lookAt(camTarget);

  if (playerLabelEl) {
    projectToScreen(playerPos, playerLabelEl, 0.25);
  }

  ZONES.forEach((zone) => {
    const el = markerElements.get(zone.id);
    const pos = zoneWorldPositions.get(zone.id);
    if (!el || !pos) return;
    projectToScreen(pos, el, 0.22);
    const isDone = state.completedZones.includes(zone.id);
    const isLocked = state.xp < zone.requiredXp;
    el.classList.toggle("active", zone.id === selectedZoneId);
    el.classList.toggle("completed", isDone);
    el.classList.toggle("locked", isLocked && !isDone);
  });

  // Update playable 3D Comunidad Viva quests & anti-farming cooldowns
  if (community) {
    community.update(dt, elapsed, playerPos);
  }

  if (minigames && minigames.isActive()) {
    minigames.update(dt, elapsed, playerPos);
  }

  renderer.render(scene, camera);
}

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();
