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

// Register Offline PWA Service Worker (works on HTTPS & localhost)
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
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
  260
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
let playerAvatarMesh = null;

function createScoutAvatar(colorHex, isSelf = false) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);

  // Legs (pivoted at hip for walking stride)
  const legMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
  const legGeo = new THREE.BoxGeometry(0.2, 0.48, 0.2);
  legGeo.translate(0, -0.24, 0);

  const legL = new THREE.Mesh(legGeo, legMat);
  legL.position.set(-0.14, 0.5, 0);
  legL.castShadow = true;

  const legR = new THREE.Mesh(legGeo, legMat);
  legR.position.set(0.14, 0.5, 0);
  legR.castShadow = true;
  body.add(legL, legR);

  // Uniform shirt (khaki/olive)
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.52, 0.62, 0.32),
    new THREE.MeshStandardMaterial({ color: 0xc4a97d, roughness: 0.8 })
  );
  torso.position.y = 0.82;
  torso.castShadow = true;
  body.add(torso);

  // Arms (pivoted at shoulder)
  const armMat = new THREE.MeshStandardMaterial({ color: 0xc4a97d, roughness: 0.8 });
  const armGeo = new THREE.BoxGeometry(0.16, 0.46, 0.16);
  armGeo.translate(0, -0.2, 0);

  const armL = new THREE.Mesh(armGeo, armMat);
  armL.position.set(-0.34, 1.04, 0);
  armL.castShadow = true;

  const armR = new THREE.Mesh(armGeo, armMat);
  armR.position.set(0.34, 1.04, 0);
  armR.castShadow = true;
  body.add(armL, armR);

  // Scout backpack (mochila)
  const pack = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.48, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.9 })
  );
  pack.position.set(0, 0.86, -0.24);
  pack.castShadow = true;
  body.add(pack);

  // Branch neckerchief (pañoleta)
  const scarf = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 0.36, 4),
    new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.6 })
  );
  scarf.position.set(0, 1.02, 0.12);
  scarf.rotation.x = Math.PI;
  body.add(scarf);
  if (isSelf) scarfMesh = scarf;

  // Head
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 14, 14),
    new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 })
  );
  head.position.y = 1.36;
  head.castShadow = true;
  body.add(head);

  // Scout hat (sombrero)
  const hatMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.85 });
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.05, 16), hatMat);
  brim.position.y = 1.54;
  brim.castShadow = true;
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.21, 16), hatMat);
  crown.position.y = 1.66;
  crown.castShadow = true;
  body.add(brim, crown);

  // Selection ring underneath (Age of Empires style)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.46, 0.62, 24),
    new THREE.MeshBasicMaterial({
      color: isSelf ? 0xf59e0b : 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  g.add(ring);

  g.scale.setScalar(AVATAR_SCALE);
  g.userData = { body, legL, legR, armL, armR, ring, walkPhase: 0 };
  return g;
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

playerAvatarMesh = createScoutAvatar(BRANCH_COLORS[session.branch], true);
playerGroup.add(playerAvatarMesh);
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
      // Keep the Boulevard freely crossable (don't turn its tree row into a solid wall)
      const isObstacle = triMaxY > OBSTACLE_HEIGHT_THRESHOLD && !onBlvd;
      const isRoad = !isObstacle && triMaxY >= ROAD_MIN_Y && !isInCentralPark(cx, cz);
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
            const cappedY = onBlvd ? Math.min(triAvgY, 1.2) : triAvgY;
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

function isWalkable(wx, wz, clearance = 0.085) {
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

  if (trees.length === 0) return;

  const trunkGeo = new THREE.CylinderGeometry(0.032, 0.052, 0.52, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.92 });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  trunkMesh.castShadow = true;

  const broadTrees = trees.filter((t) => t.species !== "cipres");
  const cipresTrees = trees.filter((t) => t.species === "cipres");
  const floweringTrees = trees.filter((t) => t.species === "roble_sabana" || t.species === "poro");

  const canopyGeo = new THREE.DodecahedronGeometry(0.28, 1);
  const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02 });
  const canopyMesh = broadTrees.length > 0 ? new THREE.InstancedMesh(canopyGeo, canopyMat, broadTrees.length) : null;
  if (canopyMesh) canopyMesh.castShadow = true;

  const cipresGeo = new THREE.ConeGeometry(0.18, 0.62, 8);
  const cipresMat = new THREE.MeshStandardMaterial({ color: 0x1e5631, roughness: 0.88 });
  const cipresMesh = cipresTrees.length > 0 ? new THREE.InstancedMesh(cipresGeo, cipresMat, cipresTrees.length) : null;
  if (cipresMesh) cipresMesh.castShadow = true;

  // Blossom crown accents for Roble de Sabana (pink/white) and Poró (coral-orange)
  const blossomGeo = new THREE.DodecahedronGeometry(0.19, 0);
  const blossomMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  const blossomMesh = floweringTrees.length > 0 ? new THREE.InstancedMesh(blossomGeo, blossomMat, floweringTrees.length) : null;

  const tDummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  let bIdx = 0;
  let cIdx = 0;
  let fIdx = 0;

  trees.forEach((t, i) => {
    const h = 0.52 * t.scale;
    tDummy.position.set(t.x, t.y + h * 0.5, t.z);
    tDummy.rotation.set(0, rng() * Math.PI * 2, 0);
    tDummy.scale.set(t.scale, t.scale, t.scale);
    tDummy.updateMatrix();
    trunkMesh.setMatrixAt(i, tDummy.matrix);

    if (t.species === "cipres" && cipresMesh) {
      tDummy.position.set(t.x, t.y + h * 0.95, t.z);
      tDummy.scale.set(t.scale, t.scale * 1.15, t.scale);
      tDummy.updateMatrix();
      cipresMesh.setMatrixAt(cIdx++, tDummy.matrix);
    } else if (canopyMesh) {
      const widen = t.species === "ficus" ? 1.32 : 1.05;
      tDummy.position.set(t.x, t.y + h + 0.12 * t.scale, t.z);
      tDummy.scale.set(t.scale * widen, t.scale * 0.78, t.scale * widen);
      tDummy.updateMatrix();
      canopyMesh.setMatrixAt(bIdx, tDummy.matrix);

      if (t.species === "ficus") cTmp.setHex(0x23632e);
      else if (t.species === "roble_sabana") cTmp.setHex(0x3f8c46);
      else cTmp.setHex(0x357d3b);
      canopyMesh.setColorAt(bIdx, cTmp);
      bIdx++;

      if (blossomMesh && (t.species === "roble_sabana" || t.species === "poro")) {
        tDummy.position.set(t.x + 0.04 * t.scale, t.y + h + 0.29 * t.scale, t.z - 0.03 * t.scale);
        tDummy.scale.set(t.scale * 1.15, t.scale * 0.7, t.scale * 1.15);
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

function populateNeighborhoodBuildings() {
  const rng = createSeededRng(42010);
  const buildings = [];

  // Align entire urban lot grid to the exact El Bosque street angle (~13.2 deg)
  // so every row of houses runs DEAD PARALLEL to the streets and fills entire blocks wall-to-wall!
  const STREET_ANGLE = 0.23; // ~13.2 degrees matching El Bosque's N-S & E-W street grid
  const cosA = Math.cos(STREET_ANGLE);
  const sinA = Math.sin(STREET_ANGLE);
  const step = 0.44; // Finer street-aligned lot grid so even narrow corners get filled!
  const maxR = mapRadius * 0.87;

  // Snapshot original terrain obstacles so adjacent row-houses don't block each other during placement
  const origObstacles = new Uint8Array(obstacleGrid);

  function isPointFreeForExpand(px, pz) {
    if (Math.hypot(px - mapCenter.x, pz - mapCenter.z) > maxR) return false;
    if (isInAnyPark(px, pz) || isOnBoulevard(px, pz, 0.98) || isInMiniPlanche(px, pz, 0.35)) return false;
    if (isNearRoad(px, pz, 0.1)) return false; // Preserve generous wider street & sidewalk clearance!
    const { gx, gz } = worldToNavGrid(px, pz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
    const idx = gz * NAV_RES + gx;
    return origObstacles[idx] === 0 && parkGrid[idx] === 0 && roadGrid[idx] === 0;
  }

  function isRotatedLotClear(wx, wz, halfW, halfD, roadMargin = 0.015) {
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

  // Measure how far an edge building can stretch toward an adjacent street curb (up to maxExtra)
  function measureEdgeStretch(wx, wz, dirU, dirV, startDist, maxExtra = 0.34) {
    let extra = 0;
    const inc = 0.04;
    while (extra + inc <= maxExtra) {
      const dist = startDist + extra + inc;
      // Sample 3 points along the advancing edge so we never clip a street or corner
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
    // Sample rotated footprint onto obstacleGrid for 100% solid collision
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

  // Track placed (iu, iv) grid slots so we only stretch outer-edge buildings toward streets!
  const placedSlots = new Map();
  const spanCount = Math.ceil((maxR * 1.15) / step);

  for (let iu = -spanCount; iu <= spanCount; iu++) {
    for (let iv = -spanCount; iv <= spanCount; iv++) {
      const u = iu * step;
      const v = iv * step;
      const wx = mapCenter.x + u * cosA - v * sinA;
      const wz = mapCenter.z + u * sinA + v * cosA;

      if (Math.hypot(wx - mapCenter.x, wz - mapCenter.z) > maxR) continue;
      if (isInAnyPark(wx, wz) || isOnBoulevard(wx, wz, 0.95) || isInMiniPlanche(wx, wz, 0.35)) continue;

      let nearZone = false;
      for (let i = 0; i < zoneKeepout.length; i++) {
        if (Math.hypot(wx - zoneKeepout[i].x, wz - zoneKeepout[i].z) < 0.58) {
          nearZone = true;
          break;
        }
      }
      if (nearZone) continue;

      if (!isRotatedLotClear(wx, wz, 0.19, 0.19, 0.095)) continue;

      const nearStreet = isNearRoad(wx, wz, 0.55);
      const roll = rng();

      // Base full-lot footprint (0.455 on 0.44 grid -> wall-to-wall with zero gaps!)
      let type = "house";
      let w = 0.455;
      let d = 0.455;
      let h = 0.28 + rng() * 0.12;
      let hasGarden = false;

      if (nearStreet && roll > 0.88) {
        type = "pulperia";
        h = 0.36 + rng() * 0.08;
      } else if (nearStreet && roll > 0.80) {
        type = "soda";
        h = 0.34 + rng() * 0.08;
      } else if (nearStreet && roll > 0.73) {
        type = "floristeria";
        h = 0.32 + rng() * 0.06;
      } else if (roll > 0.52) {
        type = "two_story";
        h = 0.52 + rng() * 0.22;
      } else if (roll > 0.32) {
        type = "house_garden";
        d = 0.37;
        h = 0.28 + rng() * 0.1;
        hasGarden = true;
      }

      const baseY = getWalkableGroundY(wx, wz);
      const bObj = { iu, iv, x: wx, y: baseY, z: wz, w, d, h, type, hasGarden, seed: rng(), rotY: -STREET_ANGLE };
      buildings.push(bObj);
      placedSlots.set(`${iu},${iv}`, bObj);
    }
  }

  // Pass 2: Stretch outer-edge buildings flush to the sidewalk/curb so ZERO green border strips remain!
  buildings.forEach((b) => {
    const extPosU = !placedSlots.has(`${b.iu + 1},${b.iv}`) ? measureEdgeStretch(b.x, b.z, 1, 0, b.w * 0.5, 0.34) : 0;
    const extNegU = !placedSlots.has(`${b.iu - 1},${b.iv}`) ? measureEdgeStretch(b.x, b.z, -1, 0, b.w * 0.5, 0.34) : 0;
    const extPosV = !placedSlots.has(`${b.iu},${b.iv + 1}`) ? measureEdgeStretch(b.x, b.z, 0, 1, b.d * 0.5, 0.34) : 0;
    const extNegV = !placedSlots.has(`${b.iu},${b.iv - 1}`) ? measureEdgeStretch(b.x, b.z, 0, -1, b.d * 0.5, 0.34) : 0;

    const shiftU = (extPosU - extNegU) * 0.5;
    const shiftV = (extPosV - extNegV) * 0.5;
    b.x += shiftU * cosA - shiftV * sinA;
    b.z += shiftU * sinA + shiftV * cosA;
    b.w += extPosU + extNegU;
    b.d += extPosV + extNegV;

    stampRotatedBuilding(b.x, b.z, b.w * 0.48, b.d * 0.48);
  });

  if (buildings.length === 0) return;

  const houseWalls = [0xf5ede0, 0xedd9bc, 0xdce8d5, 0xf2dfd5, 0xebf2f7, 0xf7f2ea, 0xeadbc7];
  // Warm Costa Rican roof palette (terracotta, zinc red, cacao brown, forest-green zinc, warm ochre) — ZERO gray roofs!
  const houseRoofs = [0xb8523a, 0xc25d3e, 0x9b2c2c, 0x7c5338, 0x2f6b4f, 0xb97a3d];
  const twoStoryWalls = [0xebe5da, 0xf0e7d8, 0xe2e8f0, 0xf3eadc];
  const twoStoryRoofs = [0x8b3a2b, 0x2c5e47, 0x7c4a2d, 0xa13d32];

  const wallGeo = new THREE.BoxGeometry(1, 1, 1);
  const wallMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.04 });
  const wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, buildings.length);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;

  const roofGeo = new THREE.BoxGeometry(1.06, 0.055, 1.06);
  const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.08 });
  const roofMesh = new THREE.InstancedMesh(roofGeo, roofMat, buildings.length);
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;

  const commercial = buildings.filter((b) => ["pulperia", "soda", "floristeria"].includes(b.type));
  const awningGeo = new THREE.BoxGeometry(1.04, 0.055, 0.16);
  const awningMat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
  const awningMesh = commercial.length > 0 ? new THREE.InstancedMesh(awningGeo, awningMat, commercial.length) : null;

  const gardened = buildings.filter((b) => b.hasGarden || b.type === "floristeria");
  const gardenGeo = new THREE.BoxGeometry(1.0, 0.04, 0.14);
  const gardenMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const gardenMesh = gardened.length > 0 ? new THREE.InstancedMesh(gardenGeo, gardenMat, gardened.length) : null;

  const tall = buildings.filter((b) => b.type === "two_story");
  const bandGeo = new THREE.BoxGeometry(1.02, 0.045, 1.02);
  const bandMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 });
  const bandMesh = tall.length > 0 ? new THREE.InstancedMesh(bandGeo, bandMat, tall.length) : null;

  const mDummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  let cIdx = 0;
  let gIdx = 0;
  let tIdx = 0;

  buildings.forEach((b, i) => {
    const rY = b.rotY || 0;
    const cR = Math.cos(-rY);
    const sR = Math.sin(-rY);

    mDummy.position.set(b.x, b.y + b.h * 0.5, b.z);
    mDummy.rotation.set(0, rY, 0);
    mDummy.scale.set(b.w, b.h, b.d);
    mDummy.updateMatrix();
    wallMesh.setMatrixAt(i, mDummy.matrix);

    if (b.type === "two_story") {
      cTmp.setHex(twoStoryWalls[Math.floor(b.seed * twoStoryWalls.length)]);
    } else if (b.type === "pulperia") {
      cTmp.setHex(0xfaf5e8);
    } else if (b.type === "soda") {
      cTmp.setHex(0xfef3c7);
    } else if (b.type === "floristeria") {
      cTmp.setHex(0xf0fdf4);
    } else {
      cTmp.setHex(houseWalls[Math.floor(b.seed * houseWalls.length)]);
    }
    wallMesh.setColorAt(i, cTmp);

    // Roof (aligned with street grid)
    mDummy.position.set(b.x, b.y + b.h + 0.028, b.z);
    mDummy.rotation.set(0, rY, 0);
    mDummy.scale.set(b.w, 1, b.d);
    mDummy.updateMatrix();
    roofMesh.setMatrixAt(i, mDummy.matrix);

    if (b.type === "two_story") {
      cTmp.setHex(twoStoryRoofs[Math.floor(b.seed * twoStoryRoofs.length)]);
    } else if (b.type === "pulperia") {
      cTmp.setHex(0x9b2c2c);
    } else if (b.type === "soda") {
      cTmp.setHex(0xb45309);
    } else if (b.type === "floristeria") {
      cTmp.setHex(0x2f6b4f);
    } else {
      cTmp.setHex(houseRoofs[Math.floor(b.seed * houseRoofs.length)]);
    }
    roofMesh.setColorAt(i, cTmp);

    // Storefront awning (rotated along front facade)
    if (awningMesh && ["pulperia", "soda", "floristeria"].includes(b.type)) {
      const fOff = b.d * 0.51;
      mDummy.position.set(b.x - fOff * sR, b.y + b.h * 0.68, b.z + fOff * cR);
      mDummy.rotation.set(0, rY, 0);
      mDummy.scale.set(b.w, 1, 1);
      mDummy.updateMatrix();
      awningMesh.setMatrixAt(cIdx, mDummy.matrix);
      if (b.type === "pulperia") cTmp.setHex(b.seed > 0.5 ? 0x2563eb : 0xdc2626);
      else if (b.type === "soda") cTmp.setHex(0xd97706);
      else cTmp.setHex(0xdb2777);
      awningMesh.setColorAt(cIdx, cTmp);
      cIdx++;
    }

    // Front garden strip or vibrant flower planters (rotated along front facade)
    if (gardenMesh && (b.hasGarden || b.type === "floristeria")) {
      const gOff = b.d * 0.5 + 0.05;
      mDummy.position.set(b.x - gOff * sR, b.y + 0.02, b.z + gOff * cR);
      mDummy.rotation.set(0, rY, 0);
      mDummy.scale.set(b.w, 1, 1);
      mDummy.updateMatrix();
      gardenMesh.setMatrixAt(gIdx, mDummy.matrix);
      cTmp.setHex(b.type === "floristeria" ? 0xe11d48 : 0x3b8c42);
      gardenMesh.setColorAt(gIdx, cTmp);
      gIdx++;
    }

    // Second-floor window/trim band on 2-story houses & buildings
    if (bandMesh && b.type === "two_story") {
      mDummy.position.set(b.x, b.y + b.h * 0.65, b.z);
      mDummy.rotation.set(0, rY, 0);
      mDummy.scale.set(b.w, 1, b.d);
      mDummy.updateMatrix();
      bandMesh.setMatrixAt(tIdx++, mDummy.matrix);
    }
  });

  wallMesh.instanceMatrix.needsUpdate = true;
  if (wallMesh.instanceColor) wallMesh.instanceColor.needsUpdate = true;
  roofMesh.instanceMatrix.needsUpdate = true;
  if (roofMesh.instanceColor) roofMesh.instanceColor.needsUpdate = true;
  if (awningMesh) {
    awningMesh.instanceMatrix.needsUpdate = true;
    if (awningMesh.instanceColor) awningMesh.instanceColor.needsUpdate = true;
  }
  if (gardenMesh) {
    gardenMesh.instanceMatrix.needsUpdate = true;
    if (gardenMesh.instanceColor) gardenMesh.instanceColor.needsUpdate = true;
  }
  if (bandMesh) bandMesh.instanceMatrix.needsUpdate = true;

  neighborhoodGroup = new THREE.Group();
  neighborhoodGroup.add(wallMesh, roofMesh);
  if (awningMesh) neighborhoodGroup.add(awningMesh);
  if (gardenMesh) neighborhoodGroup.add(gardenMesh);
  if (bandMesh) neighborhoodGroup.add(bandMesh);
  scene.add(neighborhoodGroup);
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

  if (state.fogDataUrl) {
    loadFogFromDataUrl(state.fogDataUrl);
  } else {
    fogLoaded = true;
    syncCloudPuffsFromFogCanvas(true);
  }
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

function loadFogFromDataUrl(dataUrl) {
  fogLoaded = false;
  const img = new Image();
  img.onload = () => {
    fogCtx.globalCompositeOperation = "source-over";
    fogCtx.clearRect(0, 0, FOG_RES, FOG_RES);
    fogCtx.drawImage(img, 0, 0, FOG_RES, FOG_RES);
    fogLoaded = true;
    paintFogReveal(playerPos.x, playerPos.z, 20);
    if (fogTexture) fogTexture.needsUpdate = true;
    syncCloudPuffsFromFogCanvas(true);
    updateExplorePercentage();
  };
  img.src = dataUrl;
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

      // OBJLoader outputs non-indexed triangles: color per triangle using centroid so huge park lawn triangles
      // (whose corner vertices sit at the park perimeter) are classified cleanly!
      for (let i = 0; i < posAttr.count; i += 3) {
        if (i + 2 >= posAttr.count) break;
        worldV0.fromBufferAttribute(posAttr, i).applyMatrix4(child.matrixWorld);
        worldV1.fromBufferAttribute(posAttr, i + 1).applyMatrix4(child.matrixWorld);
        worldV2.fromBufferAttribute(posAttr, i + 2).applyMatrix4(child.matrixWorld);

        const cx = (worldV0.x + worldV1.x + worldV2.x) / 3;
        const cy = (worldV0.y + worldV1.y + worldV2.y) / 3;
        const cz = (worldV0.z + worldV1.z + worldV2.z) / 3;
        const upDot = normAttr
          ? (Math.abs(normAttr.getY(i)) + Math.abs(normAttr.getY(i + 1)) + Math.abs(normAttr.getY(i + 2))) / 3
          : 1;
        const inPark = isInAnyPark(cx, cz);
        const onBlvd = isOnBoulevard(cx, cz, 0.72);

        if (cy < 0.72) {
          tmp.copy(cPlaque);
        } else if (inPark && cy <= OBSTACLE_HEIGHT_THRESHOLD) {
          // Inside parks: main park lawn slab is at Y ≈ 1.157 (< 1.160) -> vibrant green grass;
          // raised internal footpaths (Y ≈ 1.162..1.31) -> concrete gray!
          tmp.copy(cy < 1.16 ? cParkGrass : cParkPath);
        } else if (cy < ROAD_MIN_Y) {
          tmp.copy(cUrbanBlock);
        } else if (cy <= OBSTACLE_HEIGHT_THRESHOLD) {
          // Streets & Boulevard twin roadways -> asphalt gray
          tmp.copy(upDot > 0.65 ? cStreet : cStreetCurb);
        } else {
          // Elevated features (>1.32): trees vs urban houses/buildings
          const isOrganicCanopy = upDot > 0.22 && upDot < 0.88;
          if (inPark || onBlvd || isOrganicCanopy) {
            const canopyT = THREE.MathUtils.clamp((cy - 1.32) / 0.9, 0, 1);
            tmp.copy(cTreeLow).lerp(cTreeHigh, canopyT);
          } else if (upDot <= 0.22) {
            tmp.copy(cWall);
          } else {
            const blockHash = Math.abs(Math.sin(Math.floor(cx * 0.7) * 12.9898 + Math.floor(cz * 0.7) * 78.233));
            tmp.copy(blockHash > 0.45 ? cRoofWarm : cRoofGreen);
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
    camTarget.copy(playerPos);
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

// --- FASE 2: COMUNIDAD VIVA 3D NPCS & NEIGHBORHOOD EVENTS ---
function buildCommunityEventProp(npcType) {
  const g = new THREE.Group();
  const s = AVATAR_SCALE;

  if (npcType === "elder") {
    const dress = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.36, 0.95, 10),
      new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.85 })
    );
    dress.position.y = 0.5;
    dress.castShadow = true;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.23, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xf1c27d })
    );
    head.position.y = 1.18;
    const bun = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0 })
    );
    bun.position.set(0, 1.36, -0.14);
    const cane = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.85, 6),
      new THREE.MeshStandardMaterial({ color: 0x78350f })
    );
    cane.position.set(0.36, 0.42, 0.12);
    const bag = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.32, 0.18),
      new THREE.MeshStandardMaterial({ color: 0xd97706 })
    );
    bag.position.set(-0.34, 0.52, 0.1);
    g.add(dress, head, bun, cane, bag);
    g.scale.setScalar(s);
  } else if (npcType === "dog") {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.32, 0.72),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.9 })
    );
    body.position.y = 0.36;
    body.castShadow = true;
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.3, 0.34),
      new THREE.MeshStandardMaterial({ color: 0xeab308 })
    );
    head.position.set(0, 0.58, 0.38);
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.04, 6, 12),
      new THREE.MeshStandardMaterial({ color: 0xef4444 })
    );
    collar.position.set(0, 0.48, 0.25);
    const tail = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.1, 0.32),
      new THREE.MeshStandardMaterial({ color: 0xd97706 })
    );
    tail.position.set(0, 0.52, -0.42);
    tail.rotation.x = 0.6;
    g.userData.tail = tail;
    g.add(body, head, collar, tail);
    g.scale.setScalar(s * 0.85);
  } else if (npcType === "trash") {
    const dirtyGroup = new THREE.Group();
    const bagColors = [0x334155, 0x38bdf8, 0xfef08a, 0x94a3b8];
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const piece = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.055, 0),
        new THREE.MeshStandardMaterial({ color: bagColors[i % bagColors.length] })
      );
      piece.position.set(Math.cos(ang) * 0.12, 0.045, Math.sin(ang) * 0.12);
      dirtyGroup.add(piece);
    }
    const cleanBin = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.2, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.6 })
    );
    cleanBin.position.y = 0.1;
    cleanBin.visible = false;
    g.userData.dirtyGroup = dirtyGroup;
    g.userData.cleanBin = cleanBin;
    g.add(dirtyGroup, cleanBin);
  } else if (npcType === "cyclist") {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.64, 0.3),
      new THREE.MeshStandardMaterial({ color: 0x0284c7 })
    );
    body.position.y = 0.65;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xf1c27d })
    );
    head.position.y = 1.15;
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: 0xef4444 })
    );
    helmet.position.y = 1.18;
    const wheelGeo = new THREE.TorusGeometry(0.32, 0.06, 8, 16);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b });
    const w1 = new THREE.Mesh(wheelGeo, wheelMat);
    w1.position.set(0.45, 0.34, 0.32);
    const w2 = w1.clone();
    w2.position.z = -0.32;
    g.add(body, head, helmet, w1, w2);
    g.scale.setScalar(s);
  } else {
    // Young Roble de Sabana sapling
    const planter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.11, 0.08, 8),
      new THREE.MeshStandardMaterial({ color: 0x92400e })
    );
    planter.position.y = 0.04;
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.026, 0.24, 6),
      new THREE.MeshStandardMaterial({ color: 0x6b4c35 })
    );
    stem.position.y = 0.16;
    const leaves = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.11, 0),
      new THREE.MeshStandardMaterial({ color: 0x4ade80 })
    );
    leaves.position.y = 0.28;
    const bloom = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.075, 0),
      new THREE.MeshStandardMaterial({ color: 0xf472b6 })
    );
    bloom.position.y = 0.36;
    bloom.visible = false;
    g.userData.bloom = bloom;
    g.add(planter, stem, leaves, bloom);
  }

  // Pulsing blue/green indicator ring underneath
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.11, 0.16, 20),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.025;
  // Keep ring unscaled in world space by attaching to a wrapper
  const wrapper = new THREE.Group();
  wrapper.add(g, ring);
  wrapper.userData = { inner: g, ring };
  return wrapper;
}

function createCommunityEvents() {
  if (!terrainBounds) return;
  communityEventActors.length = 0;

  COMMUNITY_EVENTS.forEach((evt, idx) => {
    const pos = findNearestWalkable(evt.worldPos.x, evt.worldPos.z, 4.5);
    const mesh = buildCommunityEventProp(evt.npcType);
    mesh.position.copy(pos);
    scene.add(mesh);

    const el = document.createElement("button");
    el.className = "event-marker";
    el.innerHTML = `<span>${evt.icon}</span><span>${evt.label}</span>`;
    el.addEventListener("click", () => {
      walkPlayerTo(pos.x, pos.z, false);
      openCommunityEventModal(evt);
    });
    markersLayer.appendChild(el);

    communityEventActors.push({
      evt,
      pos,
      mesh,
      el,
      phase: idx * 1.4,
    });
  });

  syncCommunityEventVisuals();
}

function syncCommunityEventVisuals() {
  const doneList = state.completedEvents || [];
  communityEventActors.forEach((actor) => {
    const isDone = doneList.includes(actor.evt.id);
    actor.el.classList.toggle("done", isDone);
    actor.el.innerHTML = `<span>${actor.evt.icon}</span><span>${actor.evt.label}${isDone ? " ✓" : ""}</span>`;
    if (actor.mesh.userData.ring) {
      actor.mesh.userData.ring.material.color.setHex(isDone ? 0x22c55e : 0x38bdf8);
    }
    const inner = actor.mesh.userData.inner;
    if (inner && inner.userData.dirtyGroup && inner.userData.cleanBin) {
      inner.userData.dirtyGroup.visible = !isDone;
      inner.userData.cleanBin.visible = isDone;
    }
    if (inner && inner.userData.bloom) {
      inner.userData.bloom.visible = isDone;
    }
  });
}

function createSimulatedPeers() {
  if (!terrainBounds) return;

  SIMULATED_PEERS.forEach((p, idx) => {
    const rawX = mapCenter.x + p.posRatio.x * mapSize.x;
    const rawZ = mapCenter.z + p.posRatio.z * mapSize.z;
    const startPos = findNearestWalkable(rawX, rawZ, 5.0);

    const mesh = createScoutAvatar(BRANCH_COLORS[p.branch], false);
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
  const pts = [new THREE.Vector3(playerPos.x, playerPos.y + 0.06, playerPos.z)];
  for (let i = 0; i < activePath.length; i++) {
    pts.push(new THREE.Vector3(activePath[i].x, activePath[i].y + 0.06, activePath[i].z));
  }
  pathLineGeom.setFromPoints(pts);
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
    const blocked =
      obstacleGrid[oz * NAV_RES + ox] +
      obstacleGrid[oz * NAV_RES + Math.min(NAV_RES - 1, ox + 1)] +
      obstacleGrid[Math.min(NAV_RES - 1, oz + 1) * NAV_RES + ox] +
      obstacleGrid[Math.min(NAV_RES - 1, oz + 1) * NAV_RES + Math.min(NAV_RES - 1, ox + 1)];
    return blocked <= 1;
  };

  const s = toCell(sx, sz);
  const g = toCell(tx, tz);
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

  while (heapIdx.length > 0 && expansions < 4200) {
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
      const nx = cx + dirs[d][0];
      const nz = cz + dirs[d][1];
      if (nx < 1 || nx >= RES - 1 || nz < 1 || nz >= RES - 1) continue;
      const nIdx = nz * RES + nx;
      if (closed[nIdx]) continue;
      if (nIdx !== goalIdx && !cellFree(nx, nz)) continue;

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

  // Smooth/thin out colinear cells so movement looks natural and fluid
  const waypoints = [];
  for (let i = 0; i < rawCells.length; i++) {
    if (i === rawCells.length - 1) {
      waypoints.push(new THREE.Vector3(tx, getWalkableGroundY(tx, tz), tz));
    } else if (i % 2 === 1) {
      waypoints.push(toWorld(rawCells[i].gx, rawCells[i].gz));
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

// --- CANVAS TAP-TO-WALK (A*) + DRAG-TO-ROTATE CAMERA (TOUCH & RIGHT-CLICK) ---
let dragState = { active: false, pointerId: null, button: 0, startX: 0, startY: 0, lastX: 0, dragged: false };

renderer.domElement.addEventListener("contextmenu", (e) => e.preventDefault());

renderer.domElement.addEventListener("pointerdown", (e) => {
  if (!terrainMeshRoot) return;
  if (e.button !== 0 && e.button !== 2) return;
  dragState = {
    active: true,
    pointerId: e.pointerId,
    button: e.button,
    startX: e.clientX,
    startY: e.clientY,
    lastX: e.clientX,
    dragged: false,
  };
});

renderer.domElement.addEventListener("pointermove", (e) => {
  if (!dragState.active || e.pointerId !== dragState.pointerId) return;
  const totalMove = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
  // Dragging with right-click (desktop) OR dragging >10px on touch rotates camera smoothly!
  if (dragState.button === 2 || (e.pointerType === "touch" && totalMove > 10)) {
    dragState.dragged = true;
    const dx = e.clientX - dragState.lastX;
    targetAzimuth -= dx * 0.0085;
  }
  dragState.lastX = e.clientX;
});

renderer.domElement.addEventListener("pointerup", (e) => {
  if (!dragState.active || e.pointerId !== dragState.pointerId) return;
  const wasShortLeftTap = dragState.button === 0 && !dragState.dragged;
  dragState.active = false;
  if (!wasShortLeftTap || !terrainMeshRoot) return;

  const now = performance.now();
  const isDoubleClick = now - lastClickTime < 340;
  lastClickTime = now;

  pointerNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointerNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
  clickRaycaster.setFromCamera(pointerNDC, camera);
  const targets = [terrainMeshRoot, neighborhoodGroup].filter(Boolean);
  const hits = clickRaycaster.intersectObjects(targets, true);
  if (hits.length > 0) {
    walkPlayerTo(hits[0].point.x, hits[0].point.z, isDoubleClick || keysDown.has("shift") || isMobileSprintOn);
  }
});

renderer.domElement.addEventListener("pointercancel", () => {
  dragState.active = false;
});

const keysDown = new Set();
window.addEventListener("keydown", (e) => {
  if (["INPUT", "SELECT"].includes(document.activeElement.tagName)) return;
  keysDown.add(e.key.toLowerCase());
});
window.addEventListener("keyup", (e) => {
  keysDown.delete(e.key.toLowerCase());
});

// Zoom & Center buttons
function zoomBy(factor) {
  cameraZoom = THREE.MathUtils.clamp(cameraZoom * factor, 0.12, 2.2);
}
document.getElementById("zoom-in-btn").addEventListener("click", () => zoomBy(0.82));
document.getElementById("zoom-out-btn").addEventListener("click", () => zoomBy(1.2));
document.getElementById("center-player-btn").addEventListener("click", () => {
  camTarget.copy(playerPos);
});
renderer.domElement.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    zoomBy(e.deltaY > 0 ? 1.08 : 0.92);
  },
  { passive: false }
);

// Mobile 2-finger pinch-to-zoom on canvas
let lastPinchDist = null;
renderer.domElement.addEventListener(
  "touchmove",
  (e) => {
    if (e.touches.length === 2) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (lastPinchDist !== null && Math.abs(dist - lastPinchDist) > 2) {
        zoomBy(dist > lastPinchDist ? 0.96 : 1.04);
      }
      lastPinchDist = dist;
    }
  },
  { passive: false }
);
renderer.domElement.addEventListener("touchend", () => {
  lastPinchDist = null;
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
    if (saved) return JSON.parse(saved);
  } catch {
    // ignore
  }
  return { playerName: "Juan Diego", groupNumber: 10, branch: "tropa" };
}

function saveSession() {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function groupStorageKey(groupNum) {
  return `escultismocraft_cr_group_${groupNum}_v1`;
}

function createDefaultGroupState() {
  return {
    xp: 0,
    communityPoints: 0,
    completedZones: [],
    completedEvents: [],
    completedBranchMissions: [],
    groupMissionProgress: {},
    checkedSteps: {},
    bitacora: [],
    fogDataUrl: null,
  };
}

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
  localStorage.setItem(groupStorageKey(session.groupNumber), JSON.stringify(state));
}

document.getElementById("enter-camp-btn").addEventListener("click", () => {
  const name = playerNameInput.value.trim() || "Scout";
  const gNum = Math.max(1, parseInt(groupNumberInput.value, 10) || 10);
  const branch = entryBranchSelect.value;

  session = { playerName: name, groupNumber: gNum, branch };
  saveSession();
  state = loadGroupState(gNum);

  if (scarfMesh) {
    scarfMesh.material.color.setHex(BRANCH_COLORS[branch]);
  }
  if (playerLabelEl) {
    playerLabelEl.textContent = `${session.playerName} (Tú)`;
  }

  // Reload group fog & props
  if (terrainBounds) {
    resetFogCanvas();
    if (state.fogDataUrl) {
      loadFogFromDataUrl(state.fogDataUrl);
    } else {
      fogLoaded = true;
      revealAtWorldPos(playerPos.x, playerPos.z, true);
      syncCloudPuffsFromFogCanvas(true);
    }
    ZONES.forEach((z) => {
      const prop = zoneCampProps.get(z.id);
      if (prop) prop.visible = state.completedZones.includes(z.id);
    });
    syncCampUpgrades();
    syncCommunityEventVisuals();
  }

  entryModal.classList.add("hidden");
  // On mobile phones, start with the side panel collapsed so the 3D world fills the whole screen!
  if (window.innerWidth <= 820) {
    sidePanel.classList.add("collapsed");
    togglePanelBtn.textContent = "🎯 Menú";
  }
  connectLiveRoom();
  renderAllUI();
});

document.getElementById("change-group-btn").addEventListener("click", () => {
  entryModal.classList.remove("hidden");
});

document.getElementById("reset-progress-btn").addEventListener("click", () => {
  state = createDefaultGroupState();
  saveGroupState();
  resetFogCanvas();
  revealAtWorldPos(playerPos.x, playerPos.z, true);
  syncCloudPuffsFromFogCanvas(true);
  ZONES.forEach((z) => {
    const prop = zoneCampProps.get(z.id);
    if (prop) prop.visible = false;
  });
  syncCampUpgrades();
  syncCommunityEventVisuals();
  renderAllUI();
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

    state.bitacora = state.bitacora || [];
    state.bitacora.unshift({
      icon: cfg.icon,
      title: cfg.title,
      author: session.playerName,
      branch: BRANCH_LABELS[session.branch],
      mode: hasRealMedia ? "📸 Evidencia Real" : "⚜️ Honor Guía y Scout",
      note: noteText,
      thumb: pendingEvidenceMediaData && pendingEvidenceMediaData.startsWith("data:image") ? pendingEvidenceMediaData : null,
      xp: totalXp,
      date: new Date().toLocaleDateString("es-CR"),
    });
    if (state.bitacora.length > 20) state.bitacora.pop();

    saveGroupState();
    renderAllUI();
    evidenceModal.classList.add("hidden");
    pendingEvidenceAction = null;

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
  hudPlayerSubtitle.textContent = `El Bosque (700m) • ${BRANCH_LABELS[session.branch]}`;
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
          : "Completar Misión y Ganar Insignia"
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
      renderAllUI();
    });
  });

  const completeBtn = document.getElementById("complete-mission-btn");
  if (completeBtn && !isCompleted && !isLocked) {
    completeBtn.addEventListener("click", () => {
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

  // Render Comunidad Viva Events (🏘️ Barrio)
  scopeCommunityEl.innerHTML = `
    <h3 class="section-title">🏘️ Comunidad Viva — Barrio El Bosque</h3>
    <p class="section-hint">Vecinos y situaciones reales alrededor del parque. Camina hasta ellos para ayudar.</p>
    <div class="mission-list-stack">
      ${COMMUNITY_EVENTS.map((evt) => {
        const done = (state.completedEvents || []).includes(evt.id);
        return `
          <div class="task-card ${done ? "done" : ""}">
            <div class="task-card-head">
              <h4>${evt.icon} ${evt.title}</h4>
              <span class="task-pill ${evt.evidenceType}">${
          evt.evidenceType === "honor" ? "⚜️ Honor Guía y Scout" : "📸 Evidencia Real"
        }</span>
            </div>
            <p>${evt.story}</p>
            <div class="task-card-actions">
              <button class="btn-mini" data-walk-evt="${evt.id}">📍 Ir en mapa</button>
              <button class="btn-primary ${done ? "completed-btn" : ""}" data-open-evt="${evt.id}">
                ${done ? "✅ Atendido (+Registrar)" : `Ayudar (+${evt.communityPoints} pts)`}
              </button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
  scopeCommunityEl.querySelectorAll("[data-walk-evt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const actor = communityEventActors.find((a) => a.evt.id === btn.dataset.walkEvt);
      if (actor) walkPlayerTo(actor.pos.x, actor.pos.z, true);
    });
  });
  scopeCommunityEl.querySelectorAll("[data-open-evt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const actor = communityEventActors.find((a) => a.evt.id === btn.dataset.openEvt);
      if (actor) {
        walkPlayerTo(actor.pos.x, actor.pos.z, false);
        openCommunityEventModal(actor.evt);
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

  if (bitacoraListEl) {
    const entries = state.bitacora || [];
    if (entries.length === 0) {
      bitacoraListEl.innerHTML = `<div class="bitacora-item"><p>Aún no hay registros. Completa una buena acción en <strong>🏘️ Barrio</strong> o sube una evidencia real.</p></div>`;
    } else {
      bitacoraListEl.innerHTML = entries
        .slice(0, 8)
        .map(
          (item) => `
          <div class="bitacora-item">
            <div class="bitacora-item-head">
              <span>${item.icon} ${item.title}</span>
              <span>${item.mode}</span>
            </div>
            <p>${item.note}</p>
            <p style="margin-top:3px;opacity:0.75;">${item.author} • +${item.xp} XP • ${item.date}</p>
            ${item.thumb ? `<img class="bitacora-thumb" src="${item.thumb}" alt="Evidencia" />` : ""}
          </div>
        `
        )
        .join("");
    }
  }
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
      resetFogCanvas();
      if (state.fogDataUrl) {
        loadFogFromDataUrl(state.fogDataUrl);
      } else {
        fogLoaded = true;
        revealAtWorldPos(playerPos.x, playerPos.z, true);
        syncCloudPuffsFromFogCanvas(true);
      }
    },
    onAwardReward: (xp, commPts, icon, title, note) => {
      state.xp += xp;
      state.communityPoints = (state.communityPoints || 0) + commPts;
      state.bitacora = state.bitacora || [];
      state.bitacora.unshift({
        icon,
        title,
        author: session.playerName,
        branch: BRANCH_LABELS[session.branch],
        mode: "🎮 Minijuego vs Bots",
        note,
        thumb: null,
        xp,
        date: new Date().toLocaleDateString("es-CR"),
      });
      if (state.bitacora.length > 20) state.bitacora.pop();
      saveGroupState();
      renderAllUI();
      showMapToast(`🏆 ¡${title}! +${xp} XP • +${commPts} pts Comunidad`, 3600);
    },
  });

  const playCazaBtn = document.getElementById("play-caza-btn");
  const playArgollaBtn = document.getElementById("play-argolla-btn");
  const playKimBtn = document.getElementById("play-kim-btn");
  const playRallyBtn = document.getElementById("play-rally-btn");
  if (playCazaBtn) {
    playCazaBtn.addEventListener("click", () => {
      sidePanel.classList.add("collapsed");
      togglePanelBtn.textContent = "🎯 Mostrar Misiones";
      minigames.startRobandoLaCaza();
    });
  }
  if (playArgollaBtn) {
    playArgollaBtn.addEventListener("click", () => {
      sidePanel.classList.add("collapsed");
      togglePanelBtn.textContent = "🎯 Mostrar Misiones";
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
      togglePanelBtn.textContent = "🎯 Mostrar Misiones";
      minigames.startRallyDeClaves();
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
            const mesh = createScoutAvatar(BRANCH_COLORS[p.branch] || 0x22c55e, false);
            mesh.position.set(p.x, p.y, p.z);
            scene.add(mesh);
            const label = document.createElement("div");
            label.className = "peer-label";
            label.style.borderColor = "#22c55e";
            label.textContent = `🟢 ${p.name}`;
            markersLayer.appendChild(label);
            rp = {
              id: p.id,
              name: p.name,
              branch: p.branch,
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
              rp.label.textContent = `🟢 ${p.name}`;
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
        showMapToast(`${sig.name}: ${sig.text}`, 3600);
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
  const nextX = playerPos.x + dx;
  const nextZ = playerPos.z + dz;
  if (isWalkable(nextX, nextZ)) {
    playerPos.x = nextX;
    playerPos.z = nextZ;
    return true;
  }
  // Smooth wall sliding along X or Z axis
  if (Math.abs(dx) > 1e-5 && isWalkable(nextX, playerPos.z)) {
    playerPos.x = nextX;
    return true;
  }
  if (Math.abs(dz) > 1e-5 && isWalkable(playerPos.x, nextZ)) {
    playerPos.z = nextZ;
    return true;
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
        for (const offset of [0.6, -0.6, 1.15, -1.15]) {
          const sx = Math.cos(baseAng + offset) * speed;
          const sz = Math.sin(baseAng + offset) * speed;
          if (tryMovePlayer(sx, sz)) {
            moved = true;
            break;
          }
        }
      }

      if (!moved) {
        clearActivePath();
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

  // Smooth rotatable isometric camera follow
  camTarget.lerp(playerPos, 0.09);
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

  // Animate & project Comunidad Viva 3D NPCs & neighborhood event markers
  communityEventActors.forEach((actor) => {
    const inner = actor.mesh.userData.inner;
    if (inner) {
      if (actor.evt.npcType === "dog" && inner.userData.tail) {
        inner.userData.tail.rotation.y = Math.sin(elapsed * 12 + actor.phase) * 0.55;
      } else if (actor.evt.npcType === "elder" || actor.evt.npcType === "cyclist") {
        inner.position.y = Math.sin(elapsed * 2.5 + actor.phase) * 0.015;
      }
    }
    if (actor.mesh.userData.ring) {
      const pulse = 1 + Math.sin(elapsed * 3.5 + actor.phase) * 0.12;
      actor.mesh.userData.ring.scale.set(pulse, pulse, 1);
    }
    projectToScreen(actor.pos, actor.el, 0.26);
  });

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
