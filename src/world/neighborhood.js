import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import {
  BOULEVARD_END_Z,
  createSeededRng,
  getBoulevardCenterX,
  getRuta207SectorCenterX,
  isInAnyNeighborhoodPark,
  isInBulevarEndLandmark,
  isInChurchLot,
  isInClavelonesPark,
  isInDiag66EastGreenBlock,
  isInEastSouthCommercialFrontage,
  isInImpactGlobalLot,
  isInLosDoradosPark,
  isInLosDoradosSalonPlazaZone,
  isInLosDoradosSolidWall,
  isInMiniPlanche,
  isInOkayamaNorthRow,
  isInParqueBamboo,
  isInPeriSanAntonio,
  isInRuta207WestMaleza,
  isInSauquitosPark,
  isInScoutRiverAccessTrail,
  isInTiribiClearedZone,
  isInTiribiRiverCorridor,
  isOnAv11TributaryBridge,
  isOnBoulevard,
  isOnDiag66Bridge,
  isOnRuta207Bridge,
} from "./geometry.js";
import {
  UNIFORM_SIDEWALK_WIDTH,
  createBoulevardSoutheastCrosswalk,
} from "./vectorSidewalks.js";
import {
  computeTreeTrunkRadius,
  createClusteredCanopyGeometry,
  createTropicalUnderstoryGeometries,
  getSharedFoliageMaterial,
  registerFloraGlbSwap,
  registerTreeCollider,
} from "./costaRicanFlora.js";
import { registerCityPropEntries } from "./cityProps.js";
import {
  WORLD_PALETTE,
  clampAlbedoHex,
  createContactPlinth,
  getContactShadowTexture,
  getContactShadowPlaneGeo,
  getContactShadowMaterial,
  getUnifiedWallMat,
  getUnifiedRoofMat,
  getUnifiedAccentMat,
  getUnifiedGlassMat,
} from "./artDirection.js";
import {
  getRoofCorrugatedMaps,
  getStuccoFacadeMaps,
  getWoodPlankMaps,
} from "./proceduralTextures.js";

export function createWallPlasterTexture() {
  return getStuccoFacadeMaps().map;
}

export function createRoofCorrugatedTexture() {
  return getRoofCorrugatedMaps().map;
}

let cachedStripedAwningTex = null;
let stripedAwningTexInit = false;

/**
 * Shared 128x128 procedural striped canvas awning texture (tints cleanly with instanceColor/material color).
 * Node-safe: returns null when document/canvas 2D context is unavailable.
 */
export function getStripedAwningTexture() {
  if (stripedAwningTexInit) return cachedStripedAwningTex;
  stripedAwningTexInit = true;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#f4f2ec";
  ctx.fillRect(0, 0, size, size);

  // Bold diorama awning stripes (alternating warm cream & neutral gray so material/instance color pops)
  const stripeW = 16;
  for (let x = 0; x < size; x += stripeW * 2) {
    ctx.fillStyle = "#b8bcc4";
    ctx.fillRect(x, 0, stripeW, size);
    ctx.fillStyle = "rgba(18, 24, 34, 0.14)";
    ctx.fillRect(x, 0, 2, size);
    ctx.fillRect(x + stripeW - 1, 0, 1, size);
  }

  // Subtle woven fabric horizontal grain
  for (let y = 0; y < size; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? "rgba(255, 255, 255, 0.08)" : "rgba(16, 22, 32, 0.05)";
    ctx.fillRect(0, y, size, 2);
  }

  // Sunlit top fold -> shaded scalloped valance hem along bottom edge
  const vGrad = ctx.createLinearGradient(0, 0, 0, size);
  vGrad.addColorStop(0.0, "rgba(255, 252, 244, 0.12)");
  vGrad.addColorStop(0.74, "rgba(0, 0, 0, 0.0)");
  vGrad.addColorStop(1.0, "rgba(14, 20, 32, 0.26)");
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = "rgba(16, 22, 34, 0.22)";
  ctx.fillRect(0, size - 6, size, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 2;
  cachedStripedAwningTex = tex;
  return tex;
}

let cachedWindowGlassTex = null;
let windowGlassTexInit = false;

/**
 * Shared 64x64 procedural stylized diorama window glass texture:
 * sky-reflection upper sheen -> cool recessed room shadow + subtle sunlit glint + crisp mullion bars.
 * Node-safe: returns null when document/canvas 2D context is unavailable.
 */
export function getWindowGlassTexture() {
  if (windowGlassTexInit) return cachedWindowGlassTex;
  windowGlassTexInit = true;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return null;

  // Vertical sky-to-interior depth gradient (tints cleanly with windowGlassColors & night emissive)
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0.0, "#eef7ff");
  grad.addColorStop(0.38, "#cddfeb");
  grad.addColorStop(0.75, "#92adc2");
  grad.addColorStop(1.0, "#6d8599");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle diagonal daylight reflection slash
  ctx.fillStyle = "rgba(255, 255, 255, 0.26)";
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(24, 0);
  ctx.lineTo(4, 34);
  ctx.lineTo(0, 24);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  ctx.beginPath();
  ctx.moveTo(30, 0);
  ctx.lineTo(39, 0);
  ctx.lineTo(12, 48);
  ctx.lineTo(5, 48);
  ctx.closePath();
  ctx.fill();

  // Recessed dark frame shadow & subtle window muntin crossbars
  ctx.strokeStyle = "rgba(18, 26, 38, 0.56)";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  ctx.fillStyle = "rgba(22, 30, 42, 0.44)";
  ctx.fillRect(size * 0.5 - 1.5, 2, 3, size - 4);
  ctx.fillRect(2, Math.round(size * 0.44), size - 4, 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 2;
  cachedWindowGlassTex = tex;
  return tex;
}

export function createGarageDoorTexture() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return null;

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

export function createContactShadowTexture() {
  return getContactShadowTexture();
}

let cachedFloristeriaSignTex = null;
let floristeriaSignTexInit = false;

/**
 * Shared dark horizontal signboard texture for Floristería El Bosque.
 * Node-safe: returns null when document/canvas 2D context is unavailable.
 */
function getFloristeriaSignTexture() {
  if (floristeriaSignTexInit) return cachedFloristeriaSignTex;
  floristeriaSignTexInit = true;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#1c2128";
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = "#a94a2b";
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 502, 86);

  // Subtle botanical leaf accents on left & right
  ctx.fillStyle = "#4b8a38";
  ctx.beginPath();
  ctx.ellipse(38, 48, 18, 9, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(474, 48, 18, 9, 0.45, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#ded8ce";
  ctx.font = "bold 34px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("FLORISTERÍA EL BOSQUE", 256, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  cachedFloristeriaSignTex = tex;
  return tex;
}

/**
 * Fase B2 context anchors for Bulevar C. 39 & Parque El Bosque SE corner:
 * - Floristería El Bosque (diagonal SE across Bulevar C. 39 × Av. 66, 1 story)
 * - Casa esquinera de referencia (2 levels, facing Parque El Bosque across Bulevar C. 39)
 * - White pedestrian crosswalk on Bulevar C. 39 at the SE corner of the park
 */
const B2_FLORISTERIA_POS = { x: 1.76, z: 3.06 };
const B2_REF_HOUSE_POS = { x: 1.88, z: 1.54 };

function buildBoulevardPhaseB2Landmarks({
  neighborhoodGroup,
  sidewalkY,
  getWalkableGroundY,
  unitBoxGeo,
  shrubGeo,
  cityPropEntries = null,
}) {
  const streetRotY = -0.23;
  const darkIronHex = clampAlbedoHex(WORLD_PALETTE.plinths.shadowSkirt);
  const ironMat = getUnifiedWallMat(darkIronHex, { textured: false, roughness: 0.88 });
  const creamWallMat = getUnifiedWallMat("cream");
  const stoneWallMat = getUnifiedWallMat("stone");
  const terracottaRoofMat = getUnifiedRoofMat("terracotta");
  const brickMat = getUnifiedRoofMat("brick", { textured: false });
  const graphiteMat = getUnifiedRoofMat("graphite", { textured: false });
  const signFrameMat = getUnifiedAccentMat("signFrame");
  const glassMat = getUnifiedGlassMat("day");
  const barkMat = getUnifiedWallMat(WORLD_PALETTE.nature.bark, { textured: false, roughness: 0.94 });
  const foliageMat = getSharedFoliageMaterial("canopy");
  const foliageLightMat = getSharedFoliageMaterial("blossom");
  const patioCanopyGeos = {
    fruit: createClusteredCanopyGeometry("fruit", { detail: 1 }),
    umbrella: createClusteredCanopyGeometry("umbrella", { detail: 1 }),
    blossom: createClusteredCanopyGeometry("blossom", { detail: 1 }),
  };
  const patioCanopyDummy = new THREE.Object3D();
  const patioCanopyColor = new THREE.Color();

  // Collect all iron grille bars/rails into a single InstancedMesh (1 draw call vs ~29)
  const grilleParts = [];
  function addGrille(parent, cx, cy, cz, w, h, rotY = 0, bars = 4) {
    const basePos = parent.position;
    const pRotY = parent.rotation.y || 0;
    const cosP = Math.cos(pRotY);
    const sinP = Math.sin(pRotY);
    const pushPart = (lx, ly, lz, sx, sy, sz, localRotY) => {
      grilleParts.push({
        x: basePos.x + lx * cosP + lz * sinP,
        y: basePos.y + ly,
        z: basePos.z - lx * sinP + lz * cosP,
        sx,
        sy,
        sz,
        rotY: pRotY + localRotY,
      });
    };
    for (let i = 0; i < bars; i++) {
      const t = bars > 1 ? i / (bars - 1) - 0.5 : 0;
      pushPart(
        cx + t * (w - 0.02) * Math.cos(rotY),
        cy,
        cz - t * (w - 0.02) * Math.sin(rotY),
        0.011,
        h,
        0.011,
        rotY
      );
    }
    pushPart(cx, cy + h * 0.25, cz, w, 0.012, 0.012, rotY);
  }

  // 1) FLORISTERÍA EL BOSQUE (1-story corner shop diagonal SE to Parque El Bosque)
  {
    const baseY = Math.max(getWalkableGroundY(B2_FLORISTERIA_POS.x, B2_FLORISTERIA_POS.z), sidewalkY);
    const group = new THREE.Group();
    group.name = "floristeriaElBosque";
    group.position.set(B2_FLORISTERIA_POS.x, baseY, B2_FLORISTERIA_POS.z);
    group.rotation.y = streetRotY;

    const w = 0.56;
    const d = 0.46;
    const h = 0.28;

    group.add(createContactPlinth(w + 0.04, d + 0.04, 0.022, { colorKey: "darkConcrete", skirtMargin: 0.06 }));

    // Zócalo de piedra
    const zocalo = new THREE.Mesh(unitBoxGeo, stoneWallMat);
    zocalo.scale.set(w + 0.018, 0.075, d + 0.018);
    zocalo.position.y = 0.022 + 0.0375;
    zocalo.castShadow = true;
    zocalo.receiveShadow = true;
    group.add(zocalo);

    // Main 1-story body
    const body = new THREE.Mesh(unitBoxGeo, creamWallMat);
    body.scale.set(w, h, d);
    body.position.y = 0.022 + h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Flat roof cap + pitched terracotta tile eave overhang (alero de teja terracota)
    const roofCap = new THREE.Mesh(unitBoxGeo, graphiteMat);
    roofCap.scale.set(w + 0.02, 0.028, d + 0.02);
    roofCap.position.y = 0.022 + h + 0.014;
    roofCap.receiveShadow = true;
    group.add(roofCap);

    if (Array.isArray(cityPropEntries)) {
      const cR = Math.cos(streetRotY);
      const sR = Math.sin(streetRotY);
      const lx = w * 0.22;
      const lz = d * 0.16;
      cityPropEntries.push({
        prefab: "ac_unit",
        x: B2_FLORISTERIA_POS.x + lx * cR + lz * sR,
        y: baseY + 0.022 + h + 0.028,
        z: B2_FLORISTERIA_POS.z - lx * sR + lz * cR,
        scale: 0.115,
        rotY: streetRotY,
      });
    }

    const eaveFront = new THREE.Mesh(unitBoxGeo, terracottaRoofMat);
    eaveFront.scale.set(w + 0.08, 0.028, 0.14);
    eaveFront.position.set(0, 0.022 + h - 0.012, -(d * 0.5 + 0.045));
    eaveFront.rotation.x = 0.34;
    eaveFront.castShadow = true;
    group.add(eaveFront);

    const eaveWest = new THREE.Mesh(unitBoxGeo, terracottaRoofMat);
    eaveWest.scale.set(0.14, 0.028, d + 0.08);
    eaveWest.position.set(-(w * 0.5 + 0.045), 0.022 + h - 0.012, 0);
    eaveWest.rotation.z = -0.34;
    eaveWest.castShadow = true;
    group.add(eaveWest);

    // Rótulo oscuro horizontal (shared CanvasTexture, Node-safe fallback)
    // Use neutral clamped white base when map is present so dark signboard + cream text are not double-darkened
    const signTex = getFloristeriaSignTexture();
    const signMat = signTex
      ? getUnifiedWallMat(clampAlbedoHex(0xffffff), { map: signTex, textured: false, roughness: 0.78 })
      : signFrameMat;
    const sign = new THREE.Mesh(unitBoxGeo, signMat);
    sign.scale.set(w * 0.96, 0.085, 0.028);
    sign.position.set(0, 0.022 + h + 0.074, -(d * 0.5 + 0.005));
    sign.castShadow = true;
    group.add(sign);

    // Storefront glass & black iron bars (rejas negras) on north & west faces
    const winN = new THREE.Mesh(unitBoxGeo, glassMat);
    winN.scale.set(w * 0.54, 0.12, 0.014);
    winN.position.set(0.06, 0.165, -(d * 0.5 + 0.006));
    group.add(winN);
    addGrille(group, 0.06, 0.165, -(d * 0.5 + 0.022), w * 0.54, 0.12, 0, 5);

    const doorN = new THREE.Mesh(unitBoxGeo, ironMat);
    doorN.scale.set(0.11, 0.17, 0.016);
    doorN.position.set(-0.18, 0.107, -(d * 0.5 + 0.006));
    group.add(doorN);

    const winW = new THREE.Mesh(unitBoxGeo, glassMat);
    winW.scale.set(0.014, 0.12, d * 0.48);
    winW.position.set(-(w * 0.5 + 0.006), 0.165, 0);
    group.add(winW);
    addGrille(group, -(w * 0.5 + 0.022), 0.165, 0, d * 0.48, 0.12, Math.PI * 0.5, 4);

    // Árbol grande en la esquina frontal (inside corner setback, zero road invasion)
    const tx = -(w * 0.5 + 0.02);
    const tz = -(d * 0.5 + 0.04);
    const trunk = new THREE.Mesh(unitBoxGeo, barkMat);
    trunk.scale.set(0.048, 0.34, 0.048);
    trunk.position.set(tx, 0.17, tz);
    trunk.castShadow = true;
    group.add(trunk);

    const silhouetteIdx = Math.abs(Math.round((tx * 17 + tz * 11) * 10)) % 3;
    const silhouetteKey = silhouetteIdx === 0 ? "fruit" : silhouetteIdx === 1 ? "umbrella" : "blossom";
    const isJacaranda = Math.abs(Math.round((tx * 7 - tz * 13) * 10)) % 2 === 0;
    const canopyPalette =
      silhouetteKey === "fruit"
        ? [0x2e7d36, 0x3e933e, 0x52a644]
        : silhouetteKey === "umbrella"
          ? [0x2b7236, 0x38883e, 0x4b9e45]
          : isJacaranda
            ? [0x9268f6, 0xae92fa, 0xc8bafd]
            : [0xfacc15, 0xebb718, 0xfde047];
    const canopyOffsets = [
      [0, 0.39, 0, 0.24, 0.19, 0.24, 0],
      [-0.08, 0.35, 0.06, 0.17, 0.15, 0.17, 1],
      [0.09, 0.41, -0.05, 0.16, 0.14, 0.16, 2],
    ];
    const canopyMesh = new THREE.InstancedMesh(
      patioCanopyGeos[silhouetteKey],
      silhouetteKey === "blossom" ? foliageLightMat : foliageMat,
      canopyOffsets.length
    );
    canopyMesh.castShadow = true;
    canopyMesh.receiveShadow = true;
    for (let ci = 0; ci < canopyOffsets.length; ci++) {
      const [ox, oy, oz, sx, sy, sz, cIdx] = canopyOffsets[ci];
      patioCanopyDummy.position.set(tx + ox, oy, tz + oz);
      patioCanopyDummy.rotation.set(0, ci * 1.25 + silhouetteIdx * 0.7, 0);
      patioCanopyDummy.scale.set(sx * 1.85, sy * 1.85, sz * 1.85);
      patioCanopyDummy.updateMatrix();
      canopyMesh.setMatrixAt(ci, patioCanopyDummy.matrix);
      patioCanopyColor.setHex(clampAlbedoHex(canopyPalette[cIdx % canopyPalette.length]));
      canopyMesh.setColorAt(ci, patioCanopyColor);
    }
    canopyMesh.instanceMatrix.needsUpdate = true;
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
    group.add(canopyMesh);

    const b2TreePrefab =
      silhouetteKey === "umbrella"
        ? "guanacaste"
        : silhouetteKey === "blossom"
          ? "roble_sabana"
          : "copa_2022_a";
    const cRTree = Math.cos(streetRotY);
    const sRTree = Math.sin(streetRotY);
    registerTreeCollider(
      group.position.x + tx * cRTree + tz * sRTree,
      group.position.z - tx * sRTree + tz * cRTree,
      computeTreeTrunkRadius(silhouetteKey === "umbrella" ? "guanacaste" : "roble_sabana", 0.95)
    );
    registerFloraGlbSwap({
      parent: group,
      proceduralMeshes: [trunk, canopyMesh],
      entries: [
        {
          prefab: b2TreePrefab,
          x: tx,
          y: 0,
          z: tz,
          scale: 0.56,
          rotY: silhouetteIdx * 1.15,
          tintHex: silhouetteKey === "blossom" ? clampAlbedoHex(canopyPalette[0]) : null,
        },
      ],
    });

    neighborhoodGroup.add(group);
  }

  // 2) CASA ESQUINERA DE REFERENCIA (2 niveles, frente al Parque El Bosque)
  {
    const baseY = Math.max(getWalkableGroundY(B2_REF_HOUSE_POS.x, B2_REF_HOUSE_POS.z), sidewalkY);
    const group = new THREE.Group();
    group.name = "casaEsquineraReferenciaBulevar";
    group.position.set(B2_REF_HOUSE_POS.x, baseY, B2_REF_HOUSE_POS.z);
    group.rotation.y = streetRotY;

    const w = 0.56;
    const d = 0.48;
    const h1 = 0.27;
    const h2 = 0.25;

    group.add(createContactPlinth(w + 0.04, d + 0.04, 0.022, { colorKey: "darkConcrete", skirtMargin: 0.06 }));

    // Ground floor (cream/white <= #ded8ce) + dark gray band/trim
    const lvl1 = new THREE.Mesh(unitBoxGeo, creamWallMat);
    lvl1.scale.set(w, h1, d);
    lvl1.position.y = 0.022 + h1 * 0.5;
    lvl1.castShadow = true;
    lvl1.receiveShadow = true;
    group.add(lvl1);

    const midBand = new THREE.Mesh(unitBoxGeo, graphiteMat);
    midBand.scale.set(w + 0.026, 0.028, d + 0.026);
    midBand.position.y = 0.022 + h1 + 0.01;
    group.add(midBand);

    // Second level
    const lvl2 = new THREE.Mesh(unitBoxGeo, creamWallMat);
    lvl2.scale.set(w * 0.94, h2, d * 0.88);
    lvl2.position.set(0, 0.022 + h1 + 0.02 + h2 * 0.5, -0.02);
    lvl2.castShadow = true;
    lvl2.receiveShadow = true;
    group.add(lvl2);

    // Dark gray cornice & corner trim strips
    const topBand = new THREE.Mesh(unitBoxGeo, graphiteMat);
    topBand.scale.set(w * 0.98, 0.026, d * 0.92);
    topBand.position.set(0, 0.022 + h1 + 0.02 + h2 + 0.01, -0.02);
    group.add(topBand);

    // Upper rear red/terracotta volume
    const rearRed = new THREE.Mesh(unitBoxGeo, terracottaRoofMat);
    rearRed.scale.set(w * 0.58, 0.16, d * 0.42);
    rearRed.position.set(w * 0.14, 0.022 + h1 + 0.02 + h2 + 0.095, d * 0.22);
    rearRed.castShadow = true;
    rearRed.receiveShadow = true;
    group.add(rearRed);

    // Windows facing the park (-X) seated flush on each level's actual wall plane (lvl1=-0.5w, lvl2=-0.47w)
    const parkWinSpecs = [
      { wy: 0.165, wallX: -(w * 0.5) },
      { wy: 0.022 + h1 + 0.145, wallX: -(w * 0.47) },
    ];
    for (const { wy, wallX } of parkWinSpecs) {
      const win = new THREE.Mesh(unitBoxGeo, glassMat);
      win.scale.set(0.014, 0.10, 0.18);
      win.position.set(wallX - 0.004, wy, -0.02);
      group.add(win);
      addGrille(group, wallX - 0.020, wy, -0.02, 0.18, 0.10, Math.PI * 0.5, 4);
    }

    // Perimeter tapia with brick accent cap & dark iron grille section
    const tapiaBase = new THREE.Mesh(unitBoxGeo, stoneWallMat);
    tapiaBase.scale.set(0.032, 0.11, d + 0.08);
    tapiaBase.position.set(-(w * 0.5 + 0.07), 0.055, 0);
    tapiaBase.castShadow = true;
    group.add(tapiaBase);

    const brickAccent = new THREE.Mesh(unitBoxGeo, brickMat);
    brickAccent.scale.set(0.038, 0.036, d + 0.086);
    brickAccent.position.set(-(w * 0.5 + 0.07), 0.125, 0);
    group.add(brickAccent);

    addGrille(group, -(w * 0.5 + 0.07), 0.185, 0, d + 0.04, 0.09, Math.PI * 0.5, 7);

    neighborhoodGroup.add(group);
  }

  // Single InstancedMesh for all Fase B2 iron grille bars & rails (1 draw call total)
  if (grilleParts.length > 0) {
    const grilleMesh = new THREE.InstancedMesh(unitBoxGeo, ironMat, grilleParts.length);
    grilleMesh.name = "b2IronGrilles";
    grilleMesh.castShadow = false;
    grilleMesh.receiveShadow = false;
    const gDummy = new THREE.Object3D();
    for (let i = 0; i < grilleParts.length; i++) {
      const p = grilleParts[i];
      gDummy.position.set(p.x, p.y, p.z);
      gDummy.rotation.set(0, p.rotY, 0);
      gDummy.scale.set(p.sx, p.sy, p.sz);
      gDummy.updateMatrix();
      grilleMesh.setMatrixAt(i, gDummy.matrix);
    }
    grilleMesh.instanceMatrix.needsUpdate = true;
    neighborhoodGroup.add(grilleMesh);
  }

  // 4) White pedestrian crosswalk at SE corner of Parque El Bosque crossing Bulevar C. 39
  const roadY = sidewalkY - 0.014;
  neighborhoodGroup.add(createBoulevardSoutheastCrosswalk(roadY));
}

function buildColoredMergedBoxGeometry(parts) {
  const positions = [];
  const colors = [];
  const pushTri = (a, b, c, col) => {
    positions.push(...a, ...b, ...c);
    colors.push(...col, ...col, ...col);
  };
  const pushQuad = (a, b, c, d, col) => {
    pushTri(a, b, c, col);
    pushTri(a, c, d, col);
  };
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const x0 = p.x - p.sx * 0.5;
    const x1 = p.x + p.sx * 0.5;
    const y0 = p.y - p.sy * 0.5;
    const y1 = p.y + p.sy * 0.5;
    const z0 = p.z - p.sz * 0.5;
    const z1 = p.z + p.sz * 0.5;
    const cTop = p.topColor || p.color;
    const cSide = p.color;
    const cBot = p.botColor || [p.color[0] * 0.72, p.color[1] * 0.74, p.color[2] * 0.78];
    // +Z front
    pushQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], cSide);
    // -Z back
    pushQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], cSide);
    // +X right
    pushQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], cSide);
    // -X left
    pushQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], cSide);
    // +Y top
    pushQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], cTop);
    // -Y bottom
    pushQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], cBot);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function createUrbanBollardGeometry() {
  const darkSlate = [0.24, 0.28, 0.34];
  const slateTop = [0.34, 0.39, 0.46];
  const warmBand = [0.88, 0.74, 0.30];
  const basePlate = [0.58, 0.56, 0.52];
  return buildColoredMergedBoxGeometry([
    { x: 0, y: 0.008, z: 0, sx: 0.044, sy: 0.016, sz: 0.044, color: basePlate },
    { x: 0, y: 0.056, z: 0, sx: 0.028, sy: 0.088, sz: 0.028, color: darkSlate, topColor: slateTop },
    { x: 0, y: 0.084, z: 0, sx: 0.032, sy: 0.014, sz: 0.032, color: warmBand, topColor: warmBand },
    { x: 0, y: 0.104, z: 0, sx: 0.030, sy: 0.010, sz: 0.030, color: slateTop, topColor: slateTop },
  ]);
}

function createUrbanPlanterGeometry() {
  const potWall = [0.84, 0.80, 0.76];
  const potRim = [0.98, 0.96, 0.93];
  const soil = [0.32, 0.24, 0.17];
  return buildColoredMergedBoxGeometry([
    { x: 0, y: 0.026, z: 0, sx: 0.092, sy: 0.052, sz: 0.068, color: potWall, topColor: soil },
    { x: 0, y: 0.054, z: 0, sx: 0.104, sy: 0.014, sz: 0.078, color: potRim, topColor: potRim },
    { x: 0, y: 0.058, z: 0, sx: 0.084, sy: 0.008, sz: 0.058, color: soil, topColor: soil },
  ]);
}

function createUrbanBenchGeometry() {
  const concrete = [0.64, 0.62, 0.58];
  const wood = [0.62, 0.42, 0.24];
  const woodTop = [0.72, 0.50, 0.30];
  return buildColoredMergedBoxGeometry([
    // Left & right concrete supports
    { x: -0.068, y: 0.024, z: 0, sx: 0.020, sy: 0.048, sz: 0.054, color: concrete },
    { x: 0.068, y: 0.024, z: 0, sx: 0.020, sy: 0.048, sz: 0.054, color: concrete },
    // Slatted wooden seat
    { x: 0, y: 0.052, z: 0.012, sx: 0.176, sy: 0.012, sz: 0.024, color: wood, topColor: woodTop },
    { x: 0, y: 0.052, z: -0.015, sx: 0.176, sy: 0.012, sz: 0.024, color: wood, topColor: woodTop },
    // Wooden backrest + rear brackets
    { x: -0.062, y: 0.072, z: -0.026, sx: 0.012, sy: 0.036, sz: 0.010, color: concrete },
    { x: 0.062, y: 0.072, z: -0.026, sx: 0.012, sy: 0.036, sz: 0.010, color: concrete },
    { x: 0, y: 0.080, z: -0.024, sx: 0.176, sy: 0.024, sz: 0.011, color: wood, topColor: woodTop },
  ]);
}

export function createGableRoofGeometry() {
  const hw = 0.585;
  const hd = 0.585;
  const eaveDrop = -0.075;
  const positions = [];
  const uvs = [];
  const colors = [];
  const cRidge = [1.06, 1.05, 1.00];
  const cEave = [0.95, 0.96, 0.99];
  const cFascia = [0.80, 0.82, 0.87];
  const cSoffit = [0.56, 0.60, 0.68];
  const pushTri = (a, b, c, ua, ub, uc, ca, cb, cc) => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
    colors.push(...ca, ...cb, ...cc);
  };
  const pushQuad = (a, b, c, d, ca, cb, cc, cd) => {
    pushTri(a, b, c, [0, 0], [1, 0], [1, 1], ca, cb, cc);
    pushTri(a, c, d, [0, 0], [1, 1], [0, 1], ca, cc, cd);
  };

  // Front slope (+Z)
  pushQuad([-hw, 0, hd], [hw, 0, hd], [hw, 1, 0], [-hw, 1, 0], cEave, cEave, cRidge, cRidge);
  // Back slope (-Z)
  pushQuad([hw, 0, -hd], [-hw, 0, -hd], [-hw, 1, 0], [hw, 1, 0], cEave, cEave, cRidge, cRidge);
  // Right gable (+X)
  pushTri([hw, 0, hd], [hw, 0, -hd], [hw, 1, 0], [0, 0], [1, 0], [0.5, 1], cFascia, cFascia, cEave);
  // Left gable (-X)
  pushTri([-hw, 0, -hd], [-hw, 0, hd], [-hw, 1, 0], [0, 0], [1, 0], [0.5, 1], cFascia, cFascia, cEave);
  // Crisp eave fascia rim around front/back/sides
  pushQuad([-hw, eaveDrop, hd], [hw, eaveDrop, hd], [hw, 0, hd], [-hw, 0, hd], cFascia, cFascia, cFascia, cFascia);
  pushQuad([hw, eaveDrop, -hd], [-hw, eaveDrop, -hd], [-hw, 0, -hd], [hw, 0, -hd], cFascia, cFascia, cFascia, cFascia);
  pushQuad([hw, eaveDrop, hd], [hw, eaveDrop, -hd], [hw, 0, -hd], [hw, 0, hd], cFascia, cFascia, cFascia, cFascia);
  pushQuad([-hw, eaveDrop, -hd], [-hw, eaveDrop, hd], [-hw, 0, hd], [-hw, 0, -hd], cFascia, cFascia, cFascia, cFascia);
  // Shaded under-eave soffit (-Y)
  pushQuad([-hw, eaveDrop, -hd], [hw, eaveDrop, -hd], [hw, eaveDrop, hd], [-hw, eaveDrop, hd], cSoffit, cSoffit, cSoffit, cSoffit);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function createShedRoofGeometry() {
  const hw = 0.585;
  const hd = 0.585;
  const eaveDrop = -0.065;
  const fH = 0.24;
  const bH = 1.0;
  const positions = [];
  const uvs = [];
  const colors = [];
  const cHigh = [1.06, 1.05, 1.00];
  const cLow = [0.94, 0.95, 0.99];
  const cFascia = [0.80, 0.82, 0.87];
  const cSoffit = [0.56, 0.60, 0.68];
  const pushTri = (a, b, c, ua, ub, uc, ca, cb, cc) => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
    colors.push(...ca, ...cb, ...cc);
  };
  const pushQuad = (a, b, c, d, ca, cb, cc, cd) => {
    pushTri(a, b, c, [0, 0], [1, 0], [1, 1], ca, cb, cc);
    pushTri(a, c, d, [0, 0], [1, 1], [0, 1], ca, cc, cd);
  };

  // Sloped top facing street (+Z is lower, -Z is higher)
  pushQuad([-hw, fH, hd], [hw, fH, hd], [hw, bH, -hd], [-hw, bH, -hd], cLow, cLow, cHigh, cHigh);
  // Front fascia (+Z)
  pushQuad([-hw, eaveDrop, hd], [hw, eaveDrop, hd], [hw, fH, hd], [-hw, fH, hd], cFascia, cFascia, cFascia, cFascia);
  // Back fascia (-Z)
  pushQuad([hw, eaveDrop, -hd], [-hw, eaveDrop, -hd], [-hw, bH, -hd], [hw, bH, -hd], cFascia, cFascia, cEaveColor(cFascia), cEaveColor(cFascia));
  // Right side (+X)
  pushQuad([hw, eaveDrop, hd], [hw, eaveDrop, -hd], [hw, bH, -hd], [hw, fH, hd], cFascia, cFascia, cFascia, cFascia);
  // Left side (-X)
  pushQuad([-hw, eaveDrop, -hd], [-hw, eaveDrop, hd], [-hw, fH, hd], [-hw, bH, -hd], cFascia, cFascia, cFascia, cFascia);
  // Shaded under-eave soffit (-Y)
  pushQuad([-hw, eaveDrop, -hd], [hw, eaveDrop, -hd], [hw, eaveDrop, hd], [-hw, eaveDrop, hd], cSoffit, cSoffit, cSoffit, cSoffit);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function cEaveColor(base) {
  return [base[0] * 1.06, base[1] * 1.06, base[2] * 1.04];
}

export function createHipRoofGeometry() {
  const hw = 0.585;
  const hd = 0.585;
  const eaveDrop = -0.072;
  const rw = 0.26;
  const positions = [];
  const uvs = [];
  const colors = [];
  const cRidge = [1.06, 1.05, 1.00];
  const cEave = [0.95, 0.96, 0.99];
  const cFascia = [0.80, 0.82, 0.87];
  const cSoffit = [0.56, 0.60, 0.68];
  const pushTri = (a, b, c, ua, ub, uc, ca, cb, cc) => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
    colors.push(...ca, ...cb, ...cc);
  };
  const pushQuad = (a, b, c, d, ca, cb, cc, cd) => {
    pushTri(a, b, c, [0, 0], [1, 0], [1, 1], ca, cb, cc);
    pushTri(a, c, d, [0, 0], [1, 1], [0, 1], ca, cc, cd);
  };

  // Front trapezoid (+Z)
  pushQuad([-hw, 0, hd], [hw, 0, hd], [rw, 1, 0], [-rw, 1, 0], cEave, cEave, cRidge, cRidge);
  // Back trapezoid (-Z)
  pushQuad([hw, 0, -hd], [-hw, 0, -hd], [-rw, 1, 0], [rw, 1, 0], cEave, cEave, cRidge, cRidge);
  // Right triangle (+X)
  pushTri([hw, 0, hd], [hw, 0, -hd], [rw, 1, 0], [0, 0], [1, 0], [0.5, 1], cEave, cEave, cRidge);
  // Left triangle (-X)
  pushTri([-hw, 0, -hd], [-hw, 0, hd], [-rw, 1, 0], [0, 0], [1, 0], [0.5, 1], cEave, cEave, cRidge);
  // Crisp eave fascia rim around all 4 sides
  pushQuad([-hw, eaveDrop, hd], [hw, eaveDrop, hd], [hw, 0, hd], [-hw, 0, hd], cFascia, cFascia, cFascia, cFascia);
  pushQuad([hw, eaveDrop, -hd], [-hw, eaveDrop, -hd], [-hw, 0, -hd], [hw, 0, -hd], cFascia, cFascia, cFascia, cFascia);
  pushQuad([hw, eaveDrop, hd], [hw, eaveDrop, -hd], [hw, 0, -hd], [hw, 0, hd], cFascia, cFascia, cFascia, cFascia);
  pushQuad([-hw, eaveDrop, -hd], [-hw, eaveDrop, hd], [-hw, 0, hd], [-hw, 0, -hd], cFascia, cFascia, cFascia, cFascia);
  // Shaded under-eave soffit (-Y)
  pushQuad([-hw, eaveDrop, -hd], [hw, eaveDrop, -hd], [hw, eaveDrop, hd], [-hw, eaveDrop, hd], cSoffit, cSoffit, cSoffit, cSoffit);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function isRotatedRectClear(isPointClearFn, wx, wz, halfW, halfD, cosA, sinA, step = 0.07) {
  const nu = Math.max(2, Math.ceil((halfW * 2) / step));
  const nv = Math.max(2, Math.ceil((halfD * 2) / step));
  for (let su = 0; su <= nu; su++) {
    const lu = -halfW + (su / nu) * (halfW * 2);
    for (let sv = 0; sv <= nv; sv++) {
      const lv = -halfD + (sv / nv) * (halfD * 2);
      const px = wx + lu * cosA - lv * sinA;
      const pz = wz + lu * sinA + lv * cosA;
      if (!isPointClearFn(px, pz)) return false;
    }
  }
  return true;
}

export function measureSpanEdgeStretch(
  isPointClearFn,
  wx,
  wz,
  dirU,
  dirV,
  startDist,
  perpHalf,
  cosA,
  sinA,
  maxExtra = 0.36,
  inc = 0.04
) {
  let extra = 0;
  const nPerp = Math.max(2, Math.ceil((perpHalf * 2) / 0.07));
  while (extra + inc <= maxExtra) {
    const dist = startDist + extra + inc;
    let ok = true;
    for (let s = 0; s <= nPerp; s++) {
      const perp = -perpHalf + (s / nPerp) * (perpHalf * 2);
      const lu = dirU * dist - dirV * perp;
      const lv = dirV * dist + dirU * perp;
      const px = wx + lu * cosA - lv * sinA;
      const pz = wz + lu * sinA + lv * cosA;
      if (!isPointClearFn(px, pz)) {
        ok = false;
        break;
      }
    }
    if (!ok) break;
    extra += inc;
  }
  return extra;
}

export function populateNeighborhoodBuildings({
  scene,
  nav,
  zones = [],
  sidewalkY = 1.136,
  mapCenter: mapCenterOpt,
  mapSize: mapSizeOpt,
  mapRadius: mapRadiusOpt,
  obstacleGrid: obstacleGridOpt,
  roadGrid: roadGridOpt,
  parkGrid: parkGridOpt,
  worldToNavGrid: worldToNavGridOpt,
  isInAnyPark: isInAnyParkOpt,
  isNearRoad: isNearRoadOpt,
  getWalkableGroundY: getWalkableGroundYOpt,
  sampleCurbSignedDist = null,
} = {}) {
  const navData = nav ? nav.getNavData() : {};
  const mapCenter = mapCenterOpt || navData.mapCenter;
  const mapSize = mapSizeOpt || navData.mapSize;
  const mapRadius = typeof mapRadiusOpt === "number" ? mapRadiusOpt : navData.mapRadius;
  const obstacleGrid = obstacleGridOpt || navData.obstacleGrid;
  const roadGrid = roadGridOpt || navData.roadGrid;
  const parkGrid = parkGridOpt || navData.parkGrid;
  const recoveredLotGrid = navData.recoveredLotGrid || null;
  const worldToNavGrid = worldToNavGridOpt || nav.worldToNavGrid;
  const isInAnyPark = isInAnyParkOpt || nav.isInAnyPark;
  const isNearRoad = isNearRoadOpt || nav.isNearRoad;
  const getWalkableGroundY = getWalkableGroundYOpt || nav.getWalkableGroundY;

  const rng = createSeededRng(42010);
  const buildings = [];
  const gapPatios = [];

  // Align urban lot grid to the exact El Bosque street angle (~13.2 deg)
  const STREET_ANGLE = 0.23;
  const cosA = Math.cos(STREET_ANGLE);
  const sinA = Math.sin(STREET_ANGLE);
  const step = 0.44;
  const maxR = mapRadius * 0.89;
  const hasExactCurbSdf = typeof sampleCurbSignedDist === "function";
  // Exact uniform sidewalk setback matched 1:1 with the 3D vector curb & shader pedestrian strip!
  const curbMargin = hasExactCurbSdf ? UNIFORM_SIDEWALK_WIDTH : 0.145;
  // Boulevard Calle 39 roadway ends at 0.64; 0.64 + 0.22 = 0.86 exact uniform sidewalk outer edge
  const blvdClearHalf = hasExactCurbSdf ? 0.64 + UNIFORM_SIDEWALK_WIDTH : 1.04;

  // Snapshot original terrain obstacles so adjacent houses don't block each other during placement
  const origObstacles = new Uint8Array(obstacleGrid);

  function gridToWorld(u, v) {
    return {
      x: mapCenter.x + u * cosA - v * sinA,
      z: mapCenter.z + u * sinA + v * cosA,
    };
  }

  function isInChurchAtrium(px, pz) {
    return isInChurchLot(px, pz, 0.14);
  }

  function isBaseLotPointClear(px, pz) {
    if (Math.hypot(px - mapCenter.x, pz - mapCenter.z) > maxR) return false;
    if (
      isInAnyPark(px, pz) ||
      isInAnyNeighborhoodPark(px, pz) ||
      isInOkayamaNorthRow(px, pz, 0.06) ||
      isInRuta207WestMaleza(px, pz, 0.06) ||
      isInTiribiClearedZone(px, pz, 0.14) ||
      isInTiribiRiverCorridor(px, pz, 0.14) ||
      isInPeriSanAntonio(px, pz, 0.16) ||
      isInImpactGlobalLot(px, pz, 0.12) ||
      isInLosDoradosPark(px, pz, 0.12) ||
      isInParqueBamboo(px, pz, 0.10) ||
      isInDiag66EastGreenBlock(px, pz, 0.10) ||
      isInLosDoradosSalonPlazaZone(px, pz, 0.08) ||
      isInLosDoradosSolidWall(px, pz, 0.12) ||
      isInEastSouthCommercialFrontage(px, pz, 0.14) ||
      isOnBoulevard(px, pz, blvdClearHalf) ||
      isInMiniPlanche(px, pz, 0.35) ||
      isInChurchAtrium(px, pz)
    ) return false;
    if (hasExactCurbSdf && sampleCurbSignedDist(px, pz) < curbMargin) return false;
    const { gx, gz } = worldToNavGrid(px, pz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
    const idx = gz * NAV_RES + gx;
    const isRecovered = Boolean(recoveredLotGrid && recoveredLotGrid[idx] === 1);
    return (origObstacles[idx] === 0 || isRecovered) && parkGrid[idx] === 0 && (hasExactCurbSdf || roadGrid[idx] === 0);
  }

  function isRoadFreePoint(px, pz, minCurbDist = 0.02) {
    if (isInAnyPark(px, pz) || isOnBoulevard(px, pz, 0.64 + minCurbDist)) return false;
    if (hasExactCurbSdf) {
      if (sampleCurbSignedDist(px, pz) < minCurbDist) return false;
    }
    const { gx, gz } = worldToNavGrid(px, pz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
    const idx = gz * NAV_RES + gx;
    return parkGrid[idx] === 0 && (hasExactCurbSdf || roadGrid[idx] === 0);
  }

  function isPointFreeForExpand(px, pz) {
    if (Math.hypot(px - mapCenter.x, pz - mapCenter.z) > maxR) return false;
    if (isInAnyPark(px, pz) || isOnBoulevard(px, pz, blvdClearHalf) || isInMiniPlanche(px, pz, 0.35) || isInChurchAtrium(px, pz)) return false;
    if (hasExactCurbSdf) {
      // Exact Euclidean clearance to the real 3D vector curb wall (zero 256x256 staircase drift!)
      if (sampleCurbSignedDist(px, pz) < curbMargin) return false;
    } else {
      const curbPad = curbMargin;
      const diagPad = curbMargin * 0.78;
      if (
        !isRoadFreePoint(px + curbPad, pz) ||
        !isRoadFreePoint(px - curbPad, pz) ||
        !isRoadFreePoint(px, pz + curbPad) ||
        !isRoadFreePoint(px, pz - curbPad) ||
        !isRoadFreePoint(px + diagPad, pz + diagPad) ||
        !isRoadFreePoint(px - diagPad, pz + diagPad) ||
        !isRoadFreePoint(px + diagPad, pz - diagPad) ||
        !isRoadFreePoint(px - diagPad, pz - diagPad)
      ) {
        return false;
      }
    }
    const { gx, gz } = worldToNavGrid(px, pz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
    const idx = gz * NAV_RES + gx;
    const isRecovered = Boolean(recoveredLotGrid && recoveredLotGrid[idx] === 1);
    return (origObstacles[idx] === 0 || isRecovered) && parkGrid[idx] === 0 && (hasExactCurbSdf || roadGrid[idx] === 0);
  }

  function isRotatedLotClear(wx, wz, halfW, halfD, roadMargin = curbMargin) {
    if (hasExactCurbSdf) {
      // Check exact Euclidean curb distance on every point of the building's own footprint (zero corner over-padding!)
      return isRotatedRectClear(
        (px, pz) => {
          if (Math.hypot(px - mapCenter.x, pz - mapCenter.z) > maxR) return false;
          if (
            isInAnyPark(px, pz) ||
            isInAnyNeighborhoodPark(px, pz) ||
            isInTiribiClearedZone(px, pz, 0.14) ||
            isInTiribiRiverCorridor(px, pz, 0.14) ||
            isInPeriSanAntonio(px, pz, 0.16) ||
            isInImpactGlobalLot(px, pz, 0.12) ||
            isInLosDoradosPark(px, pz, 0.12) ||
            isInParqueBamboo(px, pz, 0.10) ||
            isInDiag66EastGreenBlock(px, pz, 0.10) ||
            isInLosDoradosSalonPlazaZone(px, pz, 0.08) ||
            isInLosDoradosSolidWall(px, pz, 0.12) ||
            isInEastSouthCommercialFrontage(px, pz, 0.14) ||
            isOnBoulevard(px, pz, 0.64 + roadMargin) ||
            isInMiniPlanche(px, pz, 0.35) ||
            isInChurchAtrium(px, pz)
          ) return false;
          if (sampleCurbSignedDist(px, pz) < roadMargin) return false;
          const { gx, gz } = worldToNavGrid(px, pz);
          if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
          const idx = gz * NAV_RES + gx;
          const isRecovered = Boolean(recoveredLotGrid && recoveredLotGrid[idx] === 1);
          return (origObstacles[idx] === 0 || isRecovered) && parkGrid[idx] === 0;
        },
        wx,
        wz,
        halfW,
        halfD,
        cosA,
        sinA,
        0.055
      );
    }
    if (!isRotatedRectClear(isBaseLotPointClear, wx, wz, halfW, halfD, cosA, sinA, 0.055)) {
      return false;
    }
    if (roadMargin > 0) {
      if (!isRotatedRectClear(isRoadFreePoint, wx, wz, halfW + roadMargin, halfD + roadMargin, cosA, sinA, 0.055)) {
        return false;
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

    const r207X = getRuta207SectorCenterX(wz);
    const inVia207EmbankmentZone = wz >= 5.2 && wz <= 14.5 && Math.abs(wx - r207X) < 2.6;
    const toVia207X = r207X - wx;

    for (const d of dirs) {
      // Along the Vía 207 cut/embankment, houses turn their BACKS to Vía 207 and face Diag. 66 / Av. 66B
      if (inVia207EmbankmentZone) {
        const fwdX = Math.sin(d.rotY);
        if (fwdX * toVia207X > 0.25 * Math.abs(toVia207X)) continue;
      }
      let hitDist = 99;
      for (let dist = 0.18; dist <= 2.6; dist += 0.10) {
        const lu = d.du * dist;
        const lv = d.dv * dist;
        const px = wx + lu * cosA - lv * sinA;
        const pz = wz + lu * sinA + lv * cosA;
        if (hasExactCurbSdf) {
          if (sampleCurbSignedDist(px, pz) <= 0.02) {
            hitDist = dist;
            break;
          }
          continue;
        }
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

  function stampRotatedBuilding(wx, wz, halfW, halfD) {
    const nu = Math.max(4, Math.ceil((halfW * 2) / 0.08));
    const nv = Math.max(4, Math.ceil((halfD * 2) / 0.08));
    for (let su = 0; su <= nu; su++) {
      const lu = -halfW + (su / nu) * (halfW * 2);
      for (let sv = 0; sv <= nv; sv++) {
        const lv = -halfD + (sv / nv) * (halfD * 2);
        const px = wx + lu * cosA - lv * sinA;
        const pz = wz + lu * sinA + lv * cosA;
        const { gx, gz } = worldToNavGrid(px, pz);
        if (gx >= 0 && gx < NAV_RES && gz >= 0 && gz < NAV_RES) {
          obstacleGrid[gz * NAV_RES + gx] = 1;
        }
      }
    }
  }

  const zoneKeepout = zones.map((z) => ({
    x: mapCenter.x + z.posRatio.x * mapSize.x,
    z: mapCenter.z + z.posRatio.z * mapSize.z,
  }));

  function isNearZoneKeepout(wx, wz, pad = 0.56) {
    for (let i = 0; i < zoneKeepout.length; i++) {
      if (Math.hypot(wx - zoneKeepout[i].x, wz - zoneKeepout[i].z) < pad) return true;
    }
    return false;
  }

  // Pass 1: Collect valid candidate grid cells aligned to El Bosque streets (with gentle inward nudge near angled curbs)
  const validCells = new Map();
  const spanCount = Math.ceil((maxR * 1.15) / step);
  const nudgeOffsets = [
    [0.06, 0], [-0.06, 0], [0, 0.06], [0, -0.06],
    [0.06, 0.06], [-0.06, 0.06], [0.06, -0.06], [-0.06, -0.06],
    [0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12],
    [0.12, 0.12], [-0.12, 0.12], [0.12, -0.12], [-0.12, -0.12],
  ];

  for (let iu = -spanCount; iu <= spanCount; iu++) {
    for (let iv = -spanCount; iv <= spanCount; iv++) {
      const baseU = iu * step;
      const baseV = iv * step;
      const basePos = gridToWorld(baseU, baseV);
      if (Math.hypot(basePos.x - mapCenter.x, basePos.z - mapCenter.z) > maxR) continue;
      if (
        isInAnyPark(basePos.x, basePos.z) ||
        isInAnyNeighborhoodPark(basePos.x, basePos.z) ||
        isOnBoulevard(basePos.x, basePos.z, blvdClearHalf) ||
        isInMiniPlanche(basePos.x, basePos.z, 0.35) ||
        isInChurchAtrium(basePos.x, basePos.z) ||
        isInTiribiClearedZone(basePos.x, basePos.z, 0.08) ||
        isInTiribiRiverCorridor(basePos.x, basePos.z, 0.08) ||
        isInClavelonesPark(basePos.x, basePos.z, 0.08) ||
        isInSauquitosPark(basePos.x, basePos.z, 0.08) ||
        isInBulevarEndLandmark(basePos.x, basePos.z, 0.08) ||
        isInPeriSanAntonio(basePos.x, basePos.z, 0.12) ||
        isInImpactGlobalLot(basePos.x, basePos.z, 0.10) ||
        isInLosDoradosPark(basePos.x, basePos.z, 0.12) ||
        isInParqueBamboo(basePos.x, basePos.z, 0.10) ||
        isInDiag66EastGreenBlock(basePos.x, basePos.z, 0.10) ||
        isInLosDoradosSalonPlazaZone(basePos.x, basePos.z, 0.08) ||
        isInLosDoradosSolidWall(basePos.x, basePos.z, 0.12) ||
        isInEastSouthCommercialFrontage(basePos.x, basePos.z, 0.12) ||
        isInScoutRiverAccessTrail(basePos.x, basePos.z, 0.12) ||
        isInOkayamaNorthRow(basePos.x, basePos.z, 0.06) ||
        isInRuta207WestMaleza(basePos.x, basePos.z, 0.08) ||
        (basePos.x >= 8.20 && basePos.x <= 9.95 && basePos.z >= 6.95 && basePos.z <= 9.20)
      ) continue;
      if (isNearZoneKeepout(basePos.x, basePos.z, 0.56)) continue;

      if (isRotatedLotClear(basePos.x, basePos.z, 0.18, 0.18, curbMargin)) {
        const facing = detectStreetFacing(basePos.x, basePos.z);
        validCells.set(`${iu},${iv}`, {
          iu,
          iv,
          x: basePos.x,
          z: basePos.z,
          lotU: step + 0.012,
          lotV: step + 0.012,
          nudged: false,
          facing,
          claimed: false,
        });
      } else {
        let placedSlim = false;
        for (let k = 0; k < nudgeOffsets.length; k++) {
          const candPos = gridToWorld(baseU + nudgeOffsets[k][0], baseV + nudgeOffsets[k][1]);
          if (isNearZoneKeepout(candPos.x, candPos.z, 0.56)) continue;
          if (isRotatedLotClear(candPos.x, candPos.z, 0.155, 0.155, curbMargin)) {
            const facing = detectStreetFacing(candPos.x, candPos.z);
            validCells.set(`${iu},${iv}`, {
              iu,
              iv,
              x: candPos.x,
              z: candPos.z,
              lotU: 0.32,
              lotV: 0.32,
              nudged: true,
              facing,
              claimed: false,
            });
            placedSlim = true;
            break;
          }
        }
        if (!placedSlim) {
          const slimDims = [
            [0.12, 0.155, 0.25, 0.32],
            [0.155, 0.12, 0.32, 0.25],
            [0.12, 0.12, 0.25, 0.25],
          ];
          for (let s = 0; s < slimDims.length && !placedSlim; s++) {
            const [hu, hv, lu, lv] = slimDims[s];
            for (let k = 0; k < nudgeOffsets.length; k++) {
              const candPos = gridToWorld(baseU + nudgeOffsets[k][0], baseV + nudgeOffsets[k][1]);
              if (isNearZoneKeepout(candPos.x, candPos.z, 0.56)) continue;
              if (isRotatedLotClear(candPos.x, candPos.z, hu, hv, curbMargin)) {
                const facing = detectStreetFacing(candPos.x, candPos.z);
                validCells.set(`${iu},${iv}`, {
                  iu,
                  iv,
                  x: candPos.x,
                  z: candPos.z,
                  lotU: lu,
                  lotV: lv,
                  nudged: true,
                  facing,
                  claimed: false,
                });
                placedSlim = true;
                break;
              }
            }
          }
        }
      }
    }
  }

  // Pass 2 (Option A1): Merge adjacent clear cells into varied lot sizes (2x2, 2x1, 1x2, 1x1)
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

    if (!cell.nudged) {
      if (
        mergeRoll < 0.075 &&
        cR && !cR.claimed && !cR.nudged &&
        cD && !cD.claimed && !cD.nudged &&
        cRD && !cRD.claimed && !cRD.nudged
      ) {
        const mc = gridToWorld((iu + 0.5) * step, (iv + 0.5) * step);
        if (isRotatedLotClear(mc.x, mc.z, step, step, curbMargin)) {
          spanU = 2;
          spanV = 2;
        }
      }
      if (
        spanU === 1 && spanV === 1 &&
        mergeRoll < 0.24 &&
        cR && !cR.claimed && !cR.nudged &&
        cR.facing.frontDir === cell.facing.frontDir
      ) {
        const mc = gridToWorld((iu + 0.5) * step, iv * step);
        if (isRotatedLotClear(mc.x, mc.z, step, step * 0.5, curbMargin)) {
          spanU = 2;
          spanV = 1;
        }
      }
      if (
        spanU === 1 && spanV === 1 &&
        mergeRoll < 0.38 &&
        cD && !cD.claimed && !cD.nudged &&
        cD.facing.frontDir === cell.facing.frontDir
      ) {
        const mc = gridToWorld(iu * step, (iv + 0.5) * step);
        if (isRotatedLotClear(mc.x, mc.z, step * 0.5, step, curbMargin)) {
          spanU = 1;
          spanV = 2;
        }
      }
    }

    // Claim cells belonging to this lot
    for (let du = 0; du < spanU; du++) {
      for (let dv = 0; dv < spanV; dv++) {
        const c = validCells.get(`${iu + du},${iv + dv}`);
        if (c) {
          c.claimed = true;
        }
      }
    }

    // Center & dimensions of lot
    let wx = cell.x;
    let wz = cell.z;
    let lotW_U = cell.lotU;
    let lotD_V = cell.lotV;
    if (spanU > 1 || spanV > 1) {
      const centerU = (iu + (spanU - 1) * 0.5) * step;
      const centerV = (iv + (spanV - 1) * 0.5) * step;
      const mc = gridToWorld(centerU, centerV);
      wx = mc.x;
      wz = mc.z;
      lotW_U = spanU * step + 0.012;
      lotD_V = spanV * step + 0.012;
    }

    const facing = detectStreetFacing(wx, wz);
    const nearStreet = facing.distToRoad < 0.95;
    const isMerged = spanU > 1 || spanV > 1;
    const isBigBlock = spanU === 2 && spanV === 2;
    const backsOntoVia207 = wz >= 5.2 && wz <= 14.5 && Math.abs(wx - getRuta207SectorCenterX(wz)) < 2.3;

    const roll = rng();
    let type = "casa_clasica";
    let shopKind = null;
    if (backsOntoVia207) {
      type = roll > 0.58 ? "casa_dos_pisos" : "casa_clasica";
    } else if ((isBigBlock && roll > 0.62) || (isMerged && nearStreet && roll > 0.94)) {
      type = "apartamentos";
    } else if ((facing.isCorner && roll > 0.42) || (nearStreet && roll > 0.89)) {
      type = "comercio";
      const sRoll = rng();
      if (sRoll < 0.34) shopKind = "pulperia";
      else if (sRoll < 0.62) shopKind = "soda";
      else if (sRoll < 0.82) shopKind = "panaderia";
      else shopKind = "floristeria";
    } else if (nearStreet && roll < 0.36) {
      type = "casa_jardin";
    } else if (nearStreet && roll < 0.64) {
      type = "casa_cochera";
    } else if (roll > 0.78) {
      type = "casa_dos_pisos";
    } else if (!nearStreet && roll < 0.34) {
      type = "casa_jardin";
    } else if (!nearStreet && roll < 0.52) {
      type = "casa_cochera";
    } else {
      type = "casa_clasica";
    }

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

    const baseY = Math.max(getWalkableGroundY(wx, wz), sidewalkY);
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
      tightFront: false,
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

  // Pass 3: Full-span flush stretching to curbs + front awning/eave road clearance validation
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

    // Stretch smoothly in fine 0.025 steps right up to the exact uniform 0.22 sidewalk setback line!
    const stretchInc = hasExactCurbSdf ? 0.025 : 0.04;
    const maxExtraU = Math.max(0.08, Math.min(0.56, (b.spanU > 1 ? 1.38 : 0.88) - b.lotU));
    const maxExtraV = Math.max(0.08, Math.min(0.56, (b.spanV > 1 ? 1.38 : 0.88) - b.lotV));

    const extPosU = freePosU ? measureSpanEdgeStretch(isPointFreeForExpand, b.x, b.z, 1, 0, b.lotU * 0.5, b.lotV * 0.5 + 0.015, cosA, sinA, maxExtraU, stretchInc) : 0;
    const extNegU = freeNegU ? measureSpanEdgeStretch(isPointFreeForExpand, b.x, b.z, -1, 0, b.lotU * 0.5, b.lotV * 0.5 + 0.015, cosA, sinA, maxExtraU, stretchInc) : 0;
    const shiftU = (extPosU - extNegU) * 0.5;
    const candX = b.x + shiftU * cosA;
    const candZ = b.z + shiftU * sinA;
    const candLotU = b.lotU + extPosU + extNegU;

    const extPosV = freePosV ? measureSpanEdgeStretch(isPointFreeForExpand, candX, candZ, 0, 1, b.lotV * 0.5, candLotU * 0.5 + 0.015, cosA, sinA, maxExtraV, stretchInc) : 0;
    const extNegV = freeNegV ? measureSpanEdgeStretch(isPointFreeForExpand, candX, candZ, 0, -1, b.lotV * 0.5, candLotU * 0.5 + 0.015, cosA, sinA, maxExtraV, stretchInc) : 0;
    const shiftV = (extPosV - extNegV) * 0.5;
    const finalX = candX - shiftV * sinA;
    const finalZ = candZ + shiftV * cosA;
    const finalLotV = b.lotV + extPosV + extNegV;

    if (isRotatedLotClear(finalX, finalZ, candLotU * 0.495, finalLotV * 0.495, curbMargin * 0.96)) {
      b.x = finalX;
      b.z = finalZ;
      b.lotU = candLotU;
      b.lotV = finalLotV;
    }

    b.fw = b.facing.axisU ? b.lotV : b.lotU;
    b.fd = b.facing.axisU ? b.lotU : b.lotV;

    // Ensure front commerce awnings & floristeria planters NEVER overhang asphalt streets
    const cF = Math.cos(b.facingRotY);
    const sF = Math.sin(b.facingRotY);
    const checkZ = b.fd * 0.5 + 0.14;
    for (let sx = -b.fw * 0.45; sx <= b.fw * 0.45 + 1e-4; sx += Math.max(0.08, b.fw * 0.3)) {
      const px = b.x + sx * cF + checkZ * sF;
      const pz = b.z - sx * sF + checkZ * cF;
      if (!isRoadFreePoint(px, pz, hasExactCurbSdf ? 0.09 : 0.02)) {
        b.tightFront = true;
        break;
      }
    }

    stampRotatedBuilding(b.x, b.z, b.lotU * 0.48, b.lotV * 0.48);
  });

  // Pass 4 (Option A1): Fill leftover interior/corner block gaps with enclosed tapias, patios & pocket gardens
  const patioSlots = new Set();
  for (let iu = -spanCount; iu <= spanCount; iu++) {
    for (let iv = -spanCount; iv <= spanCount; iv++) {
      if (occupiedSlots.has(`${iu},${iv}`)) continue;
      const hasNeighbor =
        occupiedSlots.has(`${iu + 1},${iv}`) ||
        occupiedSlots.has(`${iu - 1},${iv}`) ||
        occupiedSlots.has(`${iu},${iv + 1}`) ||
        occupiedSlots.has(`${iu},${iv - 1}`) ||
        occupiedSlots.has(`${iu + 1},${iv + 1}`) ||
        occupiedSlots.has(`${iu - 1},${iv + 1}`) ||
        occupiedSlots.has(`${iu + 1},${iv - 1}`) ||
        occupiedSlots.has(`${iu - 1},${iv - 1}`);
      if (!hasNeighbor) continue;

      const baseU = iu * step;
      const baseV = iv * step;
      let chosen = null;
      const patioOffsets = [
        [0, 0], [0.07, 0], [-0.07, 0], [0, 0.07], [0, -0.07],
        [0.08, 0.08], [-0.08, 0.08], [0.08, -0.08], [-0.08, -0.08],
      ];
      for (let k = 0; k < patioOffsets.length; k++) {
        const cand = gridToWorld(baseU + patioOffsets[k][0], baseV + patioOffsets[k][1]);
        if (Math.hypot(cand.x - mapCenter.x, cand.z - mapCenter.z) > maxR) continue;
        if (
          isInAnyPark(cand.x, cand.z) ||
          isOnBoulevard(cand.x, cand.z, blvdClearHalf) ||
          isInMiniPlanche(cand.x, cand.z, 0.35) ||
          isInChurchAtrium(cand.x, cand.z) ||
          isInTiribiClearedZone(cand.x, cand.z, 0.08) ||
          isInTiribiRiverCorridor(cand.x, cand.z, 0.08) ||
          isInClavelonesPark(cand.x, cand.z, 0.08) ||
          isInSauquitosPark(cand.x, cand.z, 0.08) ||
          isInBulevarEndLandmark(cand.x, cand.z, 0.08) ||
          isInPeriSanAntonio(cand.x, cand.z, 0.12) ||
          isInImpactGlobalLot(cand.x, cand.z, 0.10) ||
          isInLosDoradosPark(cand.x, cand.z, 0.12) ||
          isInParqueBamboo(cand.x, cand.z, 0.10) ||
          isInDiag66EastGreenBlock(cand.x, cand.z, 0.10) ||
          isInLosDoradosSalonPlazaZone(cand.x, cand.z, 0.08) ||
          isInLosDoradosSolidWall(cand.x, cand.z, 0.12) ||
          isInEastSouthCommercialFrontage(cand.x, cand.z, 0.12) ||
          isInScoutRiverAccessTrail(cand.x, cand.z, 0.12)
        ) continue;
        if (isNearZoneKeepout(cand.x, cand.z, 0.56)) continue;
        if (isRotatedLotClear(cand.x, cand.z, 0.15, 0.15, curbMargin)) {
          chosen = cand;
          break;
        }
      }
      if (!chosen) continue;

      patioSlots.add(`${iu},${iv}`);
      const baseY = Math.max(getWalkableGroundY(chosen.x, chosen.z), sidewalkY);
      const pw = step * 0.94;
      const pd = step * 0.94;
      gapPatios.push({
        iu,
        iv,
        x: chosen.x,
        y: baseY,
        z: chosen.z,
        w: pw,
        d: pd,
        rotY: -STREET_ANGLE,
        isGreen: rng() < 0.66,
        hasTree: rng() < 0.58,
        seed: rng(),
      });
      stampRotatedBuilding(chosen.x, chosen.z, pw * 0.45, pd * 0.45);
    }
  }

  if (buildings.length === 0) {
    return {
      neighborhoodGroup: null,
      neighborhoodBuildings: [],
      neighborhoodWindowGlassMat: null,
    };
  }

  // Authentic vibrant Costa Rican neighborhood facade & roofscape palettes sourced from WORLD_PALETTE
  const houseWalls = [
    WORLD_PALETTE.walls.cream,
    WORLD_PALETTE.walls.sky,
    WORLD_PALETTE.walls.mint,
    WORLD_PALETTE.walls.ochre,
    WORLD_PALETTE.walls.peach,
    WORLD_PALETTE.walls.stone,
    WORLD_PALETTE.walls.sand,
    WORLD_PALETTE.walls.slate,
  ];
  const twoStoryWalls = [
    WORLD_PALETTE.walls.cream,
    WORLD_PALETTE.walls.sky,
    WORLD_PALETTE.walls.mint,
    WORLD_PALETTE.walls.ochre,
    WORLD_PALETTE.walls.peach,
    WORLD_PALETTE.walls.sand,
  ];
  const twoStoryUpperWalls = [
    WORLD_PALETTE.walls.cream,
    WORLD_PALETTE.walls.sky,
    WORLD_PALETTE.walls.mint,
    WORLD_PALETTE.walls.sand,
    WORLD_PALETTE.walls.peach,
  ];
  const aptWalls = [
    WORLD_PALETTE.walls.stone,
    WORLD_PALETTE.walls.sky,
    WORLD_PALETTE.walls.mint,
    WORLD_PALETTE.walls.sand,
  ];
  // Authentic warm Costa Rican roofs sourced from WORLD_PALETTE
  const roofPalette = [
    WORLD_PALETTE.roofs.terracotta,
    WORLD_PALETTE.roofs.brick,
    WORLD_PALETTE.roofs.brown,
    WORLD_PALETTE.roofs.olive,
    WORLD_PALETTE.roofs.zinc,
    WORLD_PALETTE.roofs.graphite,
  ];
  const flatRoofColors = [
    WORLD_PALETTE.roofs.terracotta,
    WORLD_PALETTE.roofs.brown,
    WORLD_PALETTE.roofs.graphite,
  ];
  const tapiaColors = [
    WORLD_PALETTE.plinths.concrete,
    WORLD_PALETTE.walls.stone,
    WORLD_PALETTE.walls.cream,
  ];
  const shrubColors = [
    WORLD_PALETTE.nature.grassDark,
    WORLD_PALETTE.nature.foliage,
    WORLD_PALETTE.nature.grassLight,
  ];
  const flowerColors = [
    WORLD_PALETTE.commercialAccents.periRed,
    WORLD_PALETTE.commercialAccents.sodaYellow,
    WORLD_PALETTE.commercialAccents.popsPink,
    WORLD_PALETTE.commercialAccents.awningOrange,
  ];
  const doorColors = [
    WORLD_PALETTE.camp.wood,
    WORLD_PALETTE.roofs.brown,
    WORLD_PALETTE.commercialAccents.impactNavy,
    WORLD_PALETTE.roofs.brick,
    WORLD_PALETTE.nature.grassDark,
    WORLD_PALETTE.roofs.graphite,
  ];
  const windowGlassColors = [
    0x4f7189,
    0x5c8098,
    0x45637a,
    0x678ba2,
  ];
  const windowFrameColors = [
    WORLD_PALETTE.walls.cream,
    WORLD_PALETTE.walls.stone,
    WORLD_PALETTE.roofs.graphite,
    WORLD_PALETTE.plinths.darkConcrete,
  ];
  const garageColors = [
    WORLD_PALETTE.roads.sidewalk,
    WORLD_PALETTE.plinths.concrete,
    WORLD_PALETTE.roofs.zinc,
    WORLD_PALETTE.roads.curb,
    WORLD_PALETTE.roofs.graphite,
  ];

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
  const contactShadows = [];  // { x, y, z, sx, sy, sz, rotY } (soft ground contact AO planes anchoring every building)
  // Phase 2: 3D instanced doors, framed windows, garage doors, storefronts & sidewalk micro-props
  const windowFrames = [];    // { x, y, z, sx, sy, sz, rotY, color }
  const windowGlass = [];     // { x, y, z, sx, sy, sz, rotY, color }
  const doorBoxes = [];       // { x, y, z, sx, sy, sz, rotY, color }
  const garageDoorBoxes = []; // { x, y, z, sx, sy, sz, rotY, color }
  const urbanBollards = [];   // { x, y, z, sx, sy, sz, rotY, color }
  const urbanPlanters = [];   // { x, y, z, sx, sy, sz, rotY, color }
  const urbanBenches = [];    // { x, y, z, sx, sy, sz, rotY, color }
  const placedMicroProps = [];
  const cityPropEntries = []; // shared InstancedMesh GLB entries (macetero_acera, jardinera_acera, ac_unit)

  function isMicroPropSpacingClear(px, pz, minDist = 0.24) {
    for (let i = 0; i < placedMicroProps.length; i++) {
      const m = placedMicroProps[i];
      if (Math.hypot(px - m.x, pz - m.z) < minDist) return false;
    }
    return true;
  }

  function isSidewalkMicroPropClear(px, pz, halfR = 0.095, minCurb = 0.085) {
    if (!isFrontPropRoadClear(px, pz, halfR)) return false;
    if (hasExactCurbSdf && sampleCurbSignedDist(px, pz) < minCurb) return false;
    if (isNearZoneKeepout(px, pz, 0.45)) return false;
    return isMicroPropSpacingClear(px, pz, 0.28);
  }

  function isFrontPropRoadClear(px, pz, halfR = 0.085) {
    const minCurb = hasExactCurbSdf ? 0.08 : 0.02;
    const diag = halfR * Math.SQRT1_2;
    const probes = [
      [0, 0],
      [halfR, 0],
      [-halfR, 0],
      [0, halfR],
      [0, -halfR],
      [diag, diag],
      [-diag, diag],
      [diag, -diag],
      [-diag, -diag],
    ];
    for (let i = 0; i < probes.length; i++) {
      if (!isRoadFreePoint(px + probes[i][0], pz + probes[i][1], i === 0 ? minCurb : Math.min(0.04, minCurb * 0.5))) {
        return false;
      }
    }
    return true;
  }

  // Helper to convert local (lx, lz) in building's street-facing space into world (wx, wz)
  function localToWorld(b, lx, lz) {
    const c = Math.cos(b.facingRotY);
    const s = Math.sin(b.facingRotY);
    return {
      x: b.x + lx * c + lz * s,
      z: b.z - lx * s + lz * c,
    };
  }

  function pushPlinthBase(b, cx, cz, sx, sz, baseY, color = WORLD_PALETTE.plinths.darkConcrete) {
    const plinthH = 0.042;
    trimBoxes.push({
      x: cx,
      y: baseY + plinthH * 0.5,
      z: cz,
      sx: sx + 0.016,
      sy: plinthH,
      sz: sz + 0.016,
      rotY: b.facingRotY,
      color,
    });
  }

  function pushRoofCornice(b, cx, cz, topY, sx, sz, color = WORLD_PALETTE.plinths.concrete, isFlat = false) {
    const corniceH = isFlat ? 0.024 : 0.020;
    const overhang = isFlat ? 1.055 : 1.046;
    trimBoxes.push({
      x: cx,
      y: topY - (isFlat ? 0.002 : 0.008),
      z: cz,
      sx: sx * overhang,
      sy: corniceH,
      sz: sz * overhang,
      rotY: b.facingRotY,
      color,
    });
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

  // Push a 3D deeply-framed window with protruding sill (alféizar) & gradient glass
  function pushWindow(b, lx, ly, localZ, w, h, dirSign = 1, frameColor = 0xdad6ce, glassColor = 0x5c8098) {
    const fPos = localToWorld(b, lx, localZ + dirSign * 0.010);
    const gPos = localToWorld(b, lx, localZ + dirSign * 0.016);
    const sPos = localToWorld(b, lx, localZ + dirSign * 0.017);
    windowFrames.push({ x: fPos.x, y: ly, z: fPos.z, sx: w + 0.026, sy: h + 0.026, sz: 0.022, rotY: b.facingRotY, color: frameColor });
    windowGlass.push({ x: gPos.x, y: ly, z: gPos.z, sx: w, sy: h, sz: 0.012, rotY: b.facingRotY, color: glassColor });
    trimBoxes.push({ x: sPos.x, y: ly - h * 0.5 - 0.015, z: sPos.z, sx: w + 0.036, sy: 0.014, sz: 0.026, rotY: b.facingRotY, color: WORLD_PALETTE.plinths.concrete });
  }

  // Push a 3D deeply-framed window with sill on a side wall (localX is side wall face; sideSign = +1 right, -1 left)
  function pushSideWindow(b, localX, ly, lz, w, h, sideSign = 1, frameColor = 0xdad6ce, glassColor = 0x5c8098) {
    const fPos = localToWorld(b, localX + sideSign * 0.010, lz);
    const gPos = localToWorld(b, localX + sideSign * 0.016, lz);
    const sPos = localToWorld(b, localX + sideSign * 0.017, lz);
    const rot = b.facingRotY + Math.PI * 0.5;
    windowFrames.push({ x: fPos.x, y: ly, z: fPos.z, sx: w + 0.024, sy: h + 0.024, sz: 0.022, rotY: rot, color: frameColor });
    windowGlass.push({ x: gPos.x, y: ly, z: gPos.z, sx: w, sy: h, sz: 0.012, rotY: rot, color: glassColor });
    trimBoxes.push({ x: sPos.x, y: ly - h * 0.5 - 0.015, z: sPos.z, sx: w + 0.034, sy: 0.014, sz: 0.024, rotY: rot, color: WORLD_PALETTE.plinths.concrete });
  }

  // Push a 3D entry door with deep frame, stone threshold step (umbral) & optional pitched tejadillo canopy
  function pushDoor(b, lx, baseY, localZ, w, h, doorColor = 0x6b3e26, frameColor = 0xf1f5f9, withCanopy = false, canopyColor = 0x7c5338) {
    const fPos = localToWorld(b, lx, localZ + 0.009);
    const dPos = localToWorld(b, lx, localZ + 0.014);
    const tPos = localToWorld(b, lx, localZ + 0.016);
    windowFrames.push({ x: fPos.x, y: baseY + h * 0.5, z: fPos.z, sx: w + 0.022, sy: h + 0.014, sz: 0.020, rotY: b.facingRotY, color: frameColor });
    doorBoxes.push({ x: dPos.x, y: baseY + h * 0.5, z: dPos.z, sx: w, sy: h, sz: 0.014, rotY: b.facingRotY, color: doorColor });
    trimBoxes.push({ x: tPos.x, y: baseY + 0.009, z: tPos.z, sx: w + 0.034, sy: 0.018, sz: 0.030, rotY: b.facingRotY, color: WORLD_PALETTE.plinths.concrete });
    if (withCanopy) {
      const cPos = localToWorld(b, lx, localZ + 0.038);
      trimBoxes.push({ x: cPos.x, y: baseY + h + 0.022, z: cPos.z, sx: w + 0.068, sy: 0.018, sz: 0.072, rotX: 0.24, rotY: b.facingRotY, color: canopyColor });
    }
  }

  // Push a corrugated metallic garage door (portón de cochera)
  function pushGarageDoor(b, lx, baseY, localZ, w, h, color = 0xe2e8f0) {
    const gPos = localToWorld(b, lx, localZ + 0.010);
    garageDoorBoxes.push({ x: gPos.x, y: baseY + h * 0.5, z: gPos.z, sx: w, sy: h, sz: 0.016, rotY: b.facingRotY, color });
  }

  // Push varied Costa Rican tropical garden/tapia flora (veranera, shrub, broadLeaf, fern, heliconia, arecaSmall)
  function pushShrubCluster(cx, cy, cz, sx, sy, sz, seed, { puffs = 3, baseColor = null, flowerColor = null } = {}) {
    const baseIdx = Math.floor(seed * shrubColors.length) % shrubColors.length;
    const ang = seed * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);

    if (flowerColor !== null) {
      // Flowering front-yard / tapia accent -> cascading fuchsia veranera + optional heliconia tuft
      foliageSpheres.push({
        x: cx,
        y: cy + 0.04 * sy,
        z: cz,
        sx: sx * 1.05,
        sy: sy * 1.02,
        sz: sz * 1.05,
        rotY: ang,
        color: 0xffffff,
        kind: "veranera",
      });
      if (seed > 0.55) {
        foliageSpheres.push({
          x: cx + 0.16 * sx * ca,
          y: cy,
          z: cz + 0.16 * sz * sa,
          sx: sx * 0.72,
          sy: sy * 0.85,
          sz: sz * 0.72,
          rotY: ang + 0.9,
          color: 0xffffff,
          kind: "heliconia",
        });
      }
      return;
    }

    const r = (seed * 13.37) % 1;
    if (r < 0.18) {
      foliageSpheres.push({ x: cx, y: cy + 0.04 * sy, z: cz, sx: sx * 1.04, sy: sy * 1.02, sz: sz * 1.04, rotY: ang, color: 0xffffff, kind: "veranera" });
      return;
    }
    if (r < 0.36) {
      foliageSpheres.push({ x: cx, y: cy, z: cz, sx: sx * 0.96, sy: sy * 1.02, sz: sz * 0.96, rotY: ang, color: 0xffffff, kind: "broadLeaf" });
      return;
    }
    if (r < 0.52) {
      foliageSpheres.push({ x: cx, y: cy, z: cz, sx: sx * 0.96, sy: sy * 0.95, sz: sz * 0.96, rotY: ang, color: 0xffffff, kind: "fern" });
      return;
    }
    if (r < 0.66) {
      foliageSpheres.push({ x: cx, y: cy, z: cz, sx: sx * 0.92, sy: sy * 1.08, sz: sz * 0.92, rotY: ang, color: 0xffffff, kind: "heliconia" });
      return;
    }
    if (r < 0.78) {
      foliageSpheres.push({ x: cx, y: cy, z: cz, sx: sx * 0.95, sy: sy * 1.12, sz: sz * 0.95, rotY: ang, color: 0xffffff, kind: "arecaSmall" });
      return;
    }

    const count = Math.max(2, Math.min(3, puffs));
    const offsets = [
      { dx: -0.20, dy: -0.05, dz: 0.12, rx: 0.78, ry: 0.84, rz: 0.76, cOff: 0 },
      { dx: 0.18, dy: 0.07, dz: -0.09, rx: 0.68, ry: 0.74, rz: 0.72, cOff: 1 },
      { dx: -0.04, dy: 0.12, dz: -0.15, rx: 0.58, ry: 0.66, rz: 0.62, cOff: 2 },
    ];
    for (let i = 0; i < count; i++) {
      const o = offsets[i];
      const ox = (o.dx * ca - o.dz * sa) * sx;
      const oz = (o.dx * sa + o.dz * ca) * sz;
      const col =
        i === 0 && baseColor !== null
          ? clampAlbedoHex(baseColor)
          : shrubColors[(baseIdx + o.cOff) % shrubColors.length];
      foliageSpheres.push({
        x: cx + ox,
        y: cy + o.dy * sy,
        z: cz + oz,
        sx: sx * o.rx,
        sy: sy * o.ry,
        sz: sz * o.rz,
        rotY: ang + i * 1.35,
        color: col,
        kind: "shrub",
      });
    }
  }

  buildings.forEach((b) => {
    if (isInTiribiClearedZone(b.x, b.z, 0.28) || isInTiribiRiverCorridor(b.x, b.z, 0.28)) return;
    // Skip procedural buildings overlapping Fase B2 hero corner landmarks
    if (
      Math.hypot(b.x - B2_FLORISTERIA_POS.x, b.z - B2_FLORISTERIA_POS.z) < 0.42 ||
      Math.hypot(b.x - B2_REF_HOUSE_POS.x, b.z - B2_REF_HOUSE_POS.z) < 0.40
    ) {
      return;
    }

    // Detect Bulevar C. 39 frontage for residential height, eave & zócalo variation
    const isBlvdFrontage =
      Math.abs(b.x - getBoulevardCenterX(b.z)) < 2.05 &&
      b.z >= -12.0 &&
      b.z <= BOULEVARD_END_Z;
    const blvdLotHash = Math.abs(Math.floor(b.iu * 7 + b.iv * 13));
    if (isBlvdFrontage) {
      // Diversify heights, eaves & zócalos along Bulevar C. 39 to avoid cloning
      if (b.type === "casa_clasica" || b.type === "casa_jardin" || b.type === "casa_cochera") {
        b.h = Math.max(0.24, Math.min(0.42, b.h + ((blvdLotHash % 5) - 2) * 0.025));
      }
    }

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
    const plinthColor = isBlvdFrontage
      ? (blvdLotHash % 3 === 0
          ? WORLD_PALETTE.plinths.darkConcrete
          : blvdLotHash % 3 === 1
            ? WORLD_PALETTE.walls.stone
            : 0x555c65)
      : b.seed > 0.5
        ? WORLD_PALETTE.plinths.darkConcrete
        : 0x555c65;
    const corniceColor = isBlvdFrontage
      ? (blvdLotHash % 3 === 0
          ? WORLD_PALETTE.walls.cream
          : blvdLotHash % 3 === 1
            ? WORLD_PALETTE.plinths.concrete
            : WORLD_PALETTE.roofs.graphite)
      : b.seed2 > 0.5
        ? WORLD_PALETTE.plinths.concrete
        : WORLD_PALETTE.walls.cream;

    // Ground contact AO apron anchoring every procedural building cleanly onto the sidewalk/lawn
    contactShadows.push({
      x: b.x,
      y: b.y + 0.008,
      z: b.z,
      sx: b.fw + 0.11,
      sy: 1,
      sz: b.fd + 0.11,
      rotY: b.facingRotY,
    });

    if (b.type === "casa_clasica") {
      // 1-story Costa Rican house with pitched/sloped/hip roof + plinth base, eave cornice, door & framed windows
      wallBoxes.push({ x: b.x, y: b.y + b.h * 0.5, z: b.z, sx: b.fw, sy: b.h, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      pushPlinthBase(b, b.x, b.z, b.fw, b.fd, b.y, plinthColor);
      pushRoofCornice(b, b.x, b.z, b.y + b.h, b.fw, b.fd, corniceColor, false);
      const roofH = b.roofStyle === "shed" ? 0.11 + b.seed * 0.04 : 0.13 + b.seed * 0.05;
      pushRoof(b, b.x, b.z, b.y + b.h, b.fw, b.fd, roofH, b.roofStyle, roofColor);

      const frontZ = b.fd * 0.5;
      const doorH = Math.min(0.185, Math.max(0.165, b.h * 0.62));
      const winY = b.y + b.h * 0.54;
      const isWideWin = b.seed2 > 0.48;
      const winH = isWideWin ? Math.min(0.082, b.h * 0.30) : Math.min(0.105, b.h * 0.38);
      const hasCanopy = b.seed > 0.32;

      if (b.fw > 0.72) {
        // Wide merged classic house: centered door (some double-width) + 2 varied flanking windows
        pushDoor(b, 0, b.y, frontZ, b.seed2 > 0.65 ? 0.13 : 0.098, doorH, doorColor, frameColor, hasCanopy, roofColor);
        pushWindow(b, -b.fw * 0.28, winY, frontZ, isWideWin ? 0.15 : 0.10, winH, 1, frameColor, glassColor);
        pushWindow(b, b.fw * 0.28, winY, frontZ, isWideWin ? 0.15 : 0.10, winH, 1, frameColor, glassColor);
      } else {
        // Standard house: offset door + either 1 wide horizontal window or 2 slim vertical windows
        const doorSide = b.seed > 0.5 ? -1 : 1;
        pushDoor(b, doorSide * b.fw * 0.24, b.y, frontZ, 0.092, doorH, doorColor, frameColor, hasCanopy, roofColor);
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
      // Front facade terracotta planter box + organic clustered shrub when sidewalk clearance permits
      if (!b.tightFront) {
        const pSign = b.seed > 0.5 ? 1 : -1;
        const pPos = localToWorld(b, pSign * b.fw * 0.24, frontZ + 0.032);
        if (isFrontPropRoadClear(pPos.x, pPos.z, 0.09)) {
          trimBoxes.push({ x: pPos.x, y: b.y + 0.022, z: pPos.z, sx: Math.min(0.16, b.fw * 0.36), sy: 0.044, sz: 0.048, rotY: b.facingRotY, color: 0x9c553b });
          pushShrubCluster(pPos.x, b.y + 0.058, pPos.z, 0.082, 0.066, 0.072, b.seed2, {
            puffs: 3,
            flowerColor: b.seed2 > 0.45 ? flowerColors[Math.floor(b.seed * flowerColors.length)] : null,
          });
        }
      }
    } else if (b.type === "casa_jardin") {
      // Set back from street with front lawn, low tapia/verja, walkway, door, windows & garden shrubs/flowers
      const gardenDepth = Math.min(b.fd * 0.34, 0.22);
      const houseDepth = Math.max(0.24, b.fd - gardenDepth);
      const houseOffZ = -gardenDepth * 0.5;
      const gardenOffZ = b.fd * 0.5 - gardenDepth * 0.5;
      const hPos = localToWorld(b, 0, houseOffZ);
      const gPos = localToWorld(b, 0, gardenOffZ);

      // House body + plinth base, eave cornice & pitched roof
      wallBoxes.push({ x: hPos.x, y: b.y + b.h * 0.5, z: hPos.z, sx: b.fw, sy: b.h, sz: houseDepth, rotY: b.facingRotY, color: wallColor });
      pushPlinthBase(b, hPos.x, hPos.z, b.fw, houseDepth, b.y, plinthColor);
      pushRoofCornice(b, hPos.x, hPos.z, b.y + b.h, b.fw, houseDepth, corniceColor, false);
      pushRoof(b, hPos.x, hPos.z, b.y + b.h, b.fw, houseDepth, 0.12 + b.seed * 0.04, b.roofStyle, roofColor);

      // Centered front door (aligned to stone walkway!) + symmetric left & right windows
      const frontWallZ = houseOffZ + houseDepth * 0.5;
      const doorH = Math.min(0.185, Math.max(0.165, b.h * 0.62));
      const winY = b.y + b.h * 0.54;
      const winH = Math.min(0.09, b.h * 0.34);
      pushDoor(b, 0, b.y, frontWallZ, 0.094, doorH, doorColor, frameColor, b.seed2 > 0.42, roofColor);
      if (b.fw > 0.42) {
        const winW = Math.min(0.115, b.fw * 0.22);
        pushWindow(b, -b.fw * 0.29, winY, frontWallZ, winW, winH, 1, frameColor, glassColor);
        pushWindow(b, b.fw * 0.29, winY, frontWallZ, winW, winH, 1, frameColor, glassColor);
      }

      // Front grass lawn pad
      groundPads.push({ x: gPos.x, y: b.y + 0.012, z: gPos.z, sx: b.fw * 0.98, sy: 0.024, sz: gardenDepth, rotY: b.facingRotY, color: 0x3c7d3a });
      // Stone walkway from street gate to front door
      groundPads.push({ x: gPos.x, y: b.y + 0.018, z: gPos.z, sx: Math.min(0.11, b.fw * 0.22), sy: 0.026, sz: gardenDepth * 0.96, rotY: b.facingRotY, color: 0xbcb6aa });

      // Low front + side perimeter tapias/verjas enclosing yard flanks cleanly
      const wallZ = b.fd * 0.5 - 0.02;
      const segW = b.fw * 0.34;
      const lWall = localToWorld(b, -b.fw * 0.5 + segW * 0.5, wallZ);
      const rWall = localToWorld(b, b.fw * 0.5 - segW * 0.5, wallZ);
      trimBoxes.push({ x: lWall.x, y: b.y + 0.05, z: lWall.z, sx: segW, sy: 0.10, sz: 0.032, rotY: b.facingRotY, color: tapiaColor });
      trimBoxes.push({ x: rWall.x, y: b.y + 0.05, z: rWall.z, sx: segW, sy: 0.10, sz: 0.032, rotY: b.facingRotY, color: tapiaColor });
      const sTapL = localToWorld(b, -b.fw * 0.485, gardenOffZ);
      const sTapR = localToWorld(b, b.fw * 0.485, gardenOffZ);
      trimBoxes.push({ x: sTapL.x, y: b.y + 0.05, z: sTapL.z, sx: 0.028, sy: 0.10, sz: gardenDepth, rotY: b.facingRotY, color: tapiaColor });
      trimBoxes.push({ x: sTapR.x, y: b.y + 0.05, z: sTapR.z, sx: 0.028, sy: 0.10, sz: gardenDepth, rotY: b.facingRotY, color: tapiaColor });

      // Front garden shrubs, flowers & occasional small ornamental yard bush cluster on wider lots
      const shL = localToWorld(b, -b.fw * 0.31, gardenOffZ);
      const shR = localToWorld(b, b.fw * 0.31, gardenOffZ);
      const isWideYard = b.fw > 0.68;
      pushShrubCluster(
        shL.x,
        b.y + (isWideYard ? 0.10 : 0.062),
        shL.z,
        isWideYard ? 0.14 : 0.095,
        isWideYard ? 0.145 : 0.082,
        isWideYard ? 0.14 : 0.095,
        b.seed,
        { puffs: 3 }
      );
      pushShrubCluster(shR.x, b.y + 0.058, shR.z, 0.09, 0.074, 0.09, b.seed2, {
        puffs: 2,
        flowerColor: b.seed2 > 0.40 ? flowerColors[Math.floor(b.seed2 * flowerColors.length)] : null,
      });
    } else if (b.type === "casa_cochera") {
      // House with covered front carport / cochera, side boundary tapias, metallic garage door, entry door & window
      const carDepth = Math.min(b.fd * 0.38, 0.24);
      const houseDepth = Math.max(0.24, b.fd - carDepth);
      const houseOffZ = -carDepth * 0.5;
      const carOffZ = b.fd * 0.5 - carDepth * 0.5;
      const hPos = localToWorld(b, 0, houseOffZ);
      const cPos = localToWorld(b, 0, carOffZ);
      b.carportPos = { x: cPos.x, y: b.y + 0.02, z: cPos.z, w: b.fw * 0.62, d: carDepth };

      // Main house body + plinth base, eave cornice & roof
      wallBoxes.push({ x: hPos.x, y: b.y + b.h * 0.5, z: hPos.z, sx: b.fw, sy: b.h, sz: houseDepth, rotY: b.facingRotY, color: wallColor });
      pushPlinthBase(b, hPos.x, hPos.z, b.fw, houseDepth, b.y, plinthColor);
      pushRoofCornice(b, hPos.x, hPos.z, b.y + b.h, b.fw, houseDepth, corniceColor, false);
      pushRoof(b, hPos.x, hPos.z, b.y + b.h, b.fw, houseDepth, 0.12, b.roofStyle, roofColor);

      // Concrete driveway slab + low side boundary tapias
      groundPads.push({ x: cPos.x, y: b.y + 0.014, z: cPos.z, sx: b.fw * 0.96, sy: 0.026, sz: carDepth, rotY: b.facingRotY, color: 0xb0b5bc });
      const cTapL = localToWorld(b, -b.fw * 0.485, carOffZ);
      const cTapR = localToWorld(b, b.fw * 0.485, carOffZ);
      trimBoxes.push({ x: cTapL.x, y: b.y + 0.048, z: cTapL.z, sx: 0.026, sy: 0.095, sz: carDepth, rotY: b.facingRotY, color: tapiaColor });
      trimBoxes.push({ x: cTapR.x, y: b.y + 0.048, z: cTapR.z, sx: 0.026, sy: 0.095, sz: carDepth, rotY: b.facingRotY, color: tapiaColor });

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
      pushDoor(b, -cpSign * b.fw * 0.34, b.y, frontWallZ, 0.092, Math.min(0.185, Math.max(0.165, b.h * 0.62)), doorColor, frameColor);
    } else if (b.type === "casa_dos_pisos") {
      // 2-story house with stepped/recessed upper floor, balcony & windows on both levels
      const h1 = b.h * 0.52;
      const h2 = b.h * 0.48;
      // Ground floor + plinth base
      wallBoxes.push({ x: b.x, y: b.y + h1 * 0.5, z: b.z, sx: b.fw, sy: h1, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      pushPlinthBase(b, b.x, b.z, b.fw, b.fd, b.y, plinthColor);
      // Floor slab molding between 1st and 2nd level
      trimBoxes.push({ x: b.x, y: b.y + h1 + 0.012, z: b.z, sx: b.fw * 1.03, sy: 0.026, sz: b.fd * 1.03, rotY: b.facingRotY, color: 0xd6cfc2 });

      // Ground floor door & windows
      const frontZ = b.fd * 0.5;
      const doorH = Math.min(0.185, Math.max(0.165, h1 * 0.72));
      const winY1 = b.y + h1 * 0.54;
      const winH1 = Math.min(0.088, h1 * 0.36);
      pushDoor(b, -b.fw * 0.22, b.y, frontZ, 0.095, doorH, doorColor, frameColor, b.seed > 0.38, roofColor);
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
      pushRoofCornice(b, p2.x, p2.z, b.y + h1 + h2, w2, d2, corniceColor, false);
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

      // Front balcony railing along the exposed 1st-floor terrace + street-level planter box
      const railPos = localToWorld(b, 0, b.fd * 0.5 - 0.025);
      trimBoxes.push({ x: railPos.x, y: b.y + h1 + 0.055, z: railPos.z, sx: b.fw * 0.94, sy: 0.07, sz: 0.022, rotY: b.facingRotY, color: 0x475569 });
      if (!b.tightFront) {
        const p2Pos = localToWorld(b, b.fw * 0.24, frontZ + 0.030);
        if (isFrontPropRoadClear(p2Pos.x, p2Pos.z, 0.085)) {
          trimBoxes.push({ x: p2Pos.x, y: b.y + 0.022, z: p2Pos.z, sx: Math.min(0.15, b.fw * 0.32), sy: 0.044, sz: 0.046, rotY: b.facingRotY, color: 0x9c553b });
          pushShrubCluster(p2Pos.x, b.y + 0.058, p2Pos.z, 0.078, 0.062, 0.070, b.seed, { puffs: 3 });
        }
      }
    } else if (b.type === "comercio") {
      // Pulpería / Soda / Panadería / Floristería with plinth, cornice, signboard, colorful awning, display window & door
      wallBoxes.push({ x: b.x, y: b.y + b.h * 0.5, z: b.z, sx: b.fw, sy: b.h, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      pushPlinthBase(b, b.x, b.z, b.fw, b.fd, b.y, plinthColor);
      pushRoofCornice(b, b.x, b.z, b.y + b.h, b.fw, b.fd, corniceColor, true);
      flatSlabs.push({ x: b.x, y: b.y + b.h + 0.018, z: b.z, sx: b.fw * 1.03, sy: 0.036, sz: b.fd * 1.03, rotY: b.facingRotY, color: flatRoofColors[0] });

      // Desaturated barrio-integrated commercial signboards & awnings (clamped to world albedo band)
      const signColor = clampAlbedoHex(
        b.shopKind === "pulperia"
          ? 0xa83b36
          : b.shopKind === "soda"
            ? 0xc27c32
            : b.shopKind === "panaderia"
              ? 0x8c4428
              : 0x3a7a5c
      );
      const signPos = localToWorld(b, 0, b.fd * 0.5 - 0.015);
      trimBoxes.push({ x: signPos.x, y: b.y + b.h + 0.065, z: signPos.z, sx: b.fw * 1.01, sy: 0.09, sz: 0.038, rotY: b.facingRotY, color: signColor });

      // Front storefront awning facing the street (pulled tight if curb is right outside)
      const awningColor = clampAlbedoHex(
        b.shopKind === "pulperia"
          ? b.seed > 0.5
            ? 0x3d638a
            : 0xad423d
          : b.shopKind === "soda"
            ? 0xc76e38
            : b.shopKind === "panaderia"
              ? 0x9e5d2a
              : 0xa85572
      );
      const awDepth = b.tightFront ? 0.072 : 0.128;
      const awOff = b.tightFront ? 0.028 : 0.054;
      const awPos = localToWorld(b, 0, b.fd * 0.5 + awOff);
      awningBoxes.push({ x: awPos.x, y: b.y + b.h * 0.66, z: awPos.z, sx: b.fw * 0.96, sy: 0.042, sz: awDepth, rotX: 0.25, rotY: b.facingRotY, color: awningColor });

      // Wide storefront display window + shop entrance door under the awning
      const frontZ = b.fd * 0.5;
      pushDoor(b, -b.fw * 0.28, b.y, frontZ, 0.105, Math.min(0.195, Math.max(0.175, b.h * 0.60)), 0x334155, 0xe8edf2);
      pushWindow(b, b.fw * 0.14, b.y + b.h * 0.34, frontZ, b.fw * 0.46, b.h * 0.36, 1, 0xe8edf2, 0x1e4068);

      // Corner shops also get side storefront windows facing the intersecting street
      if (b.facing.isCorner && b.fd > 0.34) {
        pushSideWindow(b, b.fw * 0.5, b.y + b.h * 0.38, 0, b.fd * 0.44, b.h * 0.34, 1, 0xe8edf2, 0x1e4068);
        pushSideWindow(b, -b.fw * 0.5, b.y + b.h * 0.38, 0, b.fd * 0.44, b.h * 0.34, -1, 0xe8edf2, 0x1e4068);
      }

      // Floristería gets clustered front flower planters kept cleanly inside curb line
      if (b.shopKind === "floristeria" && !b.tightFront) {
        const planterOff = 0.04;
        const fl1 = localToWorld(b, -b.fw * 0.3, b.fd * 0.5 + planterOff);
        const fl2 = localToWorld(b, b.fw * 0.3, b.fd * 0.5 + planterOff);
        if (isFrontPropRoadClear(fl1.x, fl1.z, 0.085)) {
          pushShrubCluster(fl1.x, b.y + 0.048, fl1.z, 0.076, 0.068, 0.074, b.seed, {
            puffs: 2,
            flowerColor: 0xb34758,
          });
        }
        if (isFrontPropRoadClear(fl2.x, fl2.z, 0.085)) {
          pushShrubCluster(fl2.x, b.y + 0.048, fl2.z, 0.076, 0.068, 0.074, b.seed2, {
            puffs: 2,
            flowerColor: 0xc98b32,
          });
        }
      }
    } else if (b.type === "apartamentos") {
      // 2-3 story apartment building with plinth, cornice, floor bands, parapet, rooftop box & ordered window grid
      wallBoxes.push({ x: b.x, y: b.y + b.h * 0.5, z: b.z, sx: b.fw, sy: b.h, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      pushPlinthBase(b, b.x, b.z, b.fw, b.fd, b.y, plinthColor);
      pushRoofCornice(b, b.x, b.z, b.y + b.h, b.fw, b.fd, WORLD_PALETTE.plinths.concrete, true);
      const flatColor = flatRoofColors[Math.floor(b.seed2 * flatRoofColors.length)];
      flatSlabs.push({ x: b.x, y: b.y + b.h + 0.015, z: b.z, sx: b.fw * 0.98, sy: 0.03, sz: b.fd * 0.98, rotY: b.facingRotY, color: flatColor });

      // Raised parapet walls + coping caps along front & back edges
      const pF = localToWorld(b, 0, b.fd * 0.5 - 0.02);
      const pB = localToWorld(b, 0, -b.fd * 0.5 + 0.02);
      trimBoxes.push({ x: pF.x, y: b.y + b.h + 0.045, z: pF.z, sx: b.fw, sy: 0.065, sz: 0.035, rotY: b.facingRotY, color: wallColor });
      trimBoxes.push({ x: pB.x, y: b.y + b.h + 0.045, z: pB.z, sx: b.fw, sy: 0.065, sz: 0.035, rotY: b.facingRotY, color: wallColor });
      trimBoxes.push({ x: pF.x, y: b.y + b.h + 0.082, z: pF.z, sx: b.fw * 1.03, sy: 0.014, sz: 0.048, rotY: b.facingRotY, color: plinthColor });
      trimBoxes.push({ x: pB.x, y: b.y + b.h + 0.082, z: pB.z, sx: b.fw * 1.03, sy: 0.014, sz: 0.048, rotY: b.facingRotY, color: plinthColor });

      // Horizontal floor slab bands (1/3 and 2/3 height)
      trimBoxes.push({ x: b.x, y: b.y + b.h * 0.34, z: b.z, sx: b.fw * 1.025, sy: 0.028, sz: b.fd * 1.025, rotY: b.facingRotY, color: 0xcbd5e1 });
      trimBoxes.push({ x: b.x, y: b.y + b.h * 0.68, z: b.z, sx: b.fw * 1.025, sy: 0.028, sz: b.fd * 1.025, rotY: b.facingRotY, color: 0xcbd5e1 });

      // Lobby entrance door + neat 3-floor window grid on front & back facades
      const frontZ = b.fd * 0.5;
      const backZ = -b.fd * 0.5;
      pushDoor(b, 0, b.y, frontZ, 0.13, Math.min(0.20, Math.max(0.175, b.h * 0.32)), 0x334155, 0xf8fafc);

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

      // Rooftop stairwell + warm rooftop garden planter + entry planter boxes
      const rtPos = localToWorld(b, (b.seed - 0.5) * b.fw * 0.35, -b.fd * 0.15);
      trimBoxes.push({ x: rtPos.x, y: b.y + b.h + 0.085, z: rtPos.z, sx: b.fw * 0.28, sy: 0.12, sz: b.fd * 0.28, rotY: b.facingRotY, color: 0xe3d6c3 });
      const rGardenPos = localToWorld(b, -(b.seed - 0.5) * b.fw * 0.30, b.fd * 0.18);
      pushShrubCluster(rGardenPos.x, b.y + b.h + 0.062, rGardenPos.z, 0.12, 0.08, 0.12, b.seed2, { puffs: 3 });
      if (!b.tightFront) {
        [-0.24, 0.24].forEach((fx, fi) => {
          const ep = localToWorld(b, fx * b.fw, frontZ + 0.032);
          if (!isFrontPropRoadClear(ep.x, ep.z, 0.085)) return;
          trimBoxes.push({ x: ep.x, y: b.y + 0.024, z: ep.z, sx: 0.08, sy: 0.048, sz: 0.052, rotY: b.facingRotY, color: 0x9c553b });
          pushShrubCluster(ep.x, b.y + 0.064, ep.z, 0.074, 0.066, 0.072, (b.seed + fi * 0.37) % 1, { puffs: 3 });
        });
      }
    }

    // Authentic Costa Rican rear facades for houses overlooking Vía 207 / Diagonal 66:
    // concrete retaining wall / tapia trasera + small high service windows (no storefronts facing Vía 207)
    if (
      b.type !== "apartamentos" &&
      b.z >= 5.0 &&
      b.z <= 14.8 &&
      Math.abs(b.x - getRuta207SectorCenterX(b.z)) < 2.6
    ) {
      const backZ = -b.fd * 0.5;
      const rearWinW = Math.min(0.085, b.fw * 0.20);
      const rearWinH = Math.min(0.068, b.h * 0.18);
      if (b.fw >= 0.38) {
        pushWindow(b, -b.fw * 0.24, b.y + b.h * 0.68, backZ, rearWinW, rearWinH, -1, frameColor, glassColor);
        pushWindow(b, b.fw * 0.24, b.y + b.h * 0.68, backZ, rearWinW, rearWinH, -1, frameColor, glassColor);
      } else {
        pushWindow(b, 0, b.y + b.h * 0.68, backZ, rearWinW, rearWinH, -1, frameColor, glassColor);
      }
      // Concrete retaining wall + rear property tapia overlooking Vía 207 embankment
      const backWallPos = localToWorld(b, 0, backZ - 0.028);
      trimBoxes.push({
        x: backWallPos.x,
        y: b.y + 0.04,
        z: backWallPos.z,
        sx: b.fw + 0.06,
        sy: 0.24,
        sz: 0.055,
        rotY: b.facingRotY,
        color: b.seed > 0.5 ? WORLD_PALETTE.plinths.darkConcrete : WORLD_PALETTE.plinths.concrete,
      });
      // Concrete cap trim along top of rear tapia
      trimBoxes.push({
        x: backWallPos.x,
        y: b.y + 0.165,
        z: backWallPos.z,
        sx: b.fw + 0.075,
        sy: 0.018,
        sz: 0.068,
        rotY: b.facingRotY,
        color: WORLD_PALETTE.walls.stone,
      });
    }

    // Flat commercial & apartment rooftop AC units (ac_unit.glb)
    if (b.type === "comercio" || b.type === "apartamentos" || b.roofStyle === "flat_parapet") {
      const roofTopY =
        b.type === "comercio"
          ? b.y + b.h + 0.036
          : b.type === "apartamentos"
            ? b.y + b.h + 0.030
            : b.y + b.h + 0.040;
      const ac1 = localToWorld(b, (b.seed > 0.5 ? 1 : -1) * b.fw * 0.22, -b.fd * 0.18);
      cityPropEntries.push({
        prefab: "ac_unit",
        x: ac1.x,
        y: roofTopY,
        z: ac1.z,
        scale: 0.12,
        rotY: b.facingRotY,
      });
      if (b.type === "comercio" && b.fw >= 0.58 && b.fd >= 0.36) {
        const ac2 = localToWorld(b, (b.seed > 0.5 ? -1 : 1) * b.fw * 0.20, -b.fd * 0.16);
        cityPropEntries.push({
          prefab: "ac_unit",
          x: ac2.x,
          y: roofTopY,
          z: ac2.z,
          scale: 0.11,
          rotY: b.facingRotY + Math.PI * 0.5,
        });
      }
    }

    // Phase 2 Urban Micro-Props (strictly on safe sidewalks/corners; zero road/collision intrusion)
    if (!b.tightFront && b.facing.distToRoad < 1.05) {
      const frontEdgeZ = b.fd * 0.5;
      // 1) Corner safety bollards framing commercial / apartment / 2-story street corners
      if (b.facing.isCorner && (b.type === "comercio" || b.type === "apartamentos" || b.type === "casa_dos_pisos")) {
        const bSide = b.seed > 0.5 ? 1 : -1;
        const bPos = localToWorld(b, bSide * (b.fw * 0.44), frontEdgeZ + 0.055);
        if (isSidewalkMicroPropClear(bPos.x, bPos.z, 0.085, 0.08)) {
          urbanBollards.push({ x: bPos.x, y: b.y, z: bPos.z, sx: 1, sy: 1, sz: 1, rotY: b.facingRotY, color: 0xffffff });
          placedMicroProps.push({ x: bPos.x, z: bPos.z });
        }
      }
      // 2) Sculpted terracotta/stone street planters with organic foliage along wider non-tight facades (never blocking corners)
      if (!b.facing.isCorner && (b.type === "comercio" || b.type === "casa_dos_pisos" || isBlvdFrontage) && b.seed2 > 0.68 && b.fw >= 0.42) {
        const pSide = b.seed > 0.5 ? -1 : 1;
        const pPos = localToWorld(b, pSide * (b.fw * 0.34), frontEdgeZ + 0.048);
        if (isSidewalkMicroPropClear(pPos.x, pPos.z, 0.095, 0.085)) {
          const potTint = b.seed > 0.5 ? 0xb86646 : 0xb4ada0;
          urbanPlanters.push({ x: pPos.x, y: b.y, z: pPos.z, sx: 1, sy: 1, sz: 1, rotY: b.facingRotY, color: potTint });
          cityPropEntries.push({
            prefab: "macetero_acera",
            x: pPos.x,
            y: b.y,
            z: pPos.z,
            scale: 0.056,
            rotY: b.facingRotY,
          });
          pushShrubCluster(pPos.x, b.y + 0.072, pPos.z, 0.068, 0.056, 0.062, b.seed, {
            puffs: 2,
            flowerColor: b.seed2 > 0.80 ? flowerColors[Math.floor(b.seed * flowerColors.length)] : null,
          });
          placedMicroProps.push({ x: pPos.x, z: pPos.z });
        }
      }
      // 2b) Commercial storefront jardinera_acera.glb along wide non-corner shopfronts (hard anti-asphalt guard)
      if (!b.facing.isCorner && b.type === "comercio" && b.fw >= 0.46) {
        const jSide = b.seed > 0.5 ? 1 : -1;
        const jPos = localToWorld(b, jSide * (b.fw * 0.32), frontEdgeZ + 0.052);
        if (isSidewalkMicroPropClear(jPos.x, jPos.z, 0.105, 0.10) && !isOnBoulevard(jPos.x, jPos.z)) {
          cityPropEntries.push({
            prefab: "jardinera_acera",
            x: jPos.x,
            y: b.y,
            z: jPos.z,
            scale: 0.068,
            rotY: b.facingRotY,
          });
          placedMicroProps.push({ x: jPos.x, z: jPos.z });
        }
      }
      // 3) Stylized wood-and-concrete sidewalk benches along wider boulevard / corner plazas (capped cleanly)
      if (
        urbanBenches.length < 22 &&
        (isBlvdFrontage || (b.facing.isCorner && b.fw >= 0.56)) &&
        b.type !== "casa_cochera" &&
        b.seed > 0.72
      ) {
        const benchSide = b.seed2 > 0.5 ? 1 : -1;
        const bnPos = localToWorld(b, benchSide * (b.fw * 0.22), frontEdgeZ + 0.058);
        if (isSidewalkMicroPropClear(bnPos.x, bnPos.z, 0.115, 0.105)) {
          urbanBenches.push({ x: bnPos.x, y: b.y, z: bnPos.z, sx: 1, sy: 1, sz: 1, rotY: b.facingRotY, color: 0xffffff });
          placedMicroProps.push({ x: bnPos.x, z: bnPos.z });
        }
      }
    }
  });

  // Add Option A1 gap-fill walled patios & pocket green lots with perimeter framing tapias
  gapPatios.forEach((p) => {
    groundPads.push({
      x: p.x,
      y: p.y + 0.012,
      z: p.z,
      sx: p.w,
      sy: 0.024,
      sz: p.d,
      rotY: p.rotY,
      color: p.isGreen ? 0x3c7d3a : 0xbab3a6,
    });
    const cR = Math.cos(p.rotY);
    const sR = Math.sin(p.rotY);
    const tColor = tapiaColors[Math.floor(p.seed * tapiaColors.length)];
    trimBoxes.push({
      x: p.x + (p.d * 0.46) * sR,
      y: p.y + 0.055,
      z: p.z + (p.d * 0.46) * cR,
      sx: p.w,
      sy: 0.11,
      sz: 0.030,
      rotY: p.rotY,
      color: tColor,
    });
    if (!patioSlots.has(`${p.iu + 1},${p.iv}`)) {
      trimBoxes.push({
        x: p.x + (p.w * 0.46) * cR,
        y: p.y + 0.055,
        z: p.z - (p.w * 0.46) * sR,
        sx: 0.030,
        sy: 0.11,
        sz: p.d,
        rotY: p.rotY,
        color: tColor,
      });
    }
    if (!patioSlots.has(`${p.iu - 1},${p.iv}`)) {
      trimBoxes.push({
        x: p.x - (p.w * 0.46) * cR,
        y: p.y + 0.055,
        z: p.z + (p.w * 0.46) * sR,
        sx: 0.030,
        sy: 0.11,
        sz: p.d,
        rotY: p.rotY,
        color: tColor,
      });
    }
    if (p.hasTree) {
      pushShrubCluster(p.x, p.y + 0.135, p.z, 0.18, 0.165, 0.18, p.seed, { puffs: 3 });
    }
  });

  // Helper to bake a list of transforms/colors into one InstancedMesh
  const mDummy = new THREE.Object3D();
  mDummy.rotation.order = "YXZ";
  const cTmp = new THREE.Color();

  function buildInstanced(list, geo, mat, castShadow = true, receiveShadow = true) {
    if (list.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      mDummy.position.set(it.x, it.y, it.z);
      mDummy.rotation.set(it.rotX || 0, it.rotY || 0, it.rotZ || 0);
      mDummy.scale.set(it.sx, it.sy, it.sz);
      mDummy.updateMatrix();
      mesh.setMatrixAt(i, mDummy.matrix);
      cTmp.setHex(clampAlbedoHex(it.color));
      mesh.setColorAt(i, cTmp);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  // Shared procedural Canvas textures (cached, <= 256px, zero VRAM duplication)
  const stuccoMaps = getStuccoFacadeMaps();
  const roofMaps = getRoofCorrugatedMaps();
  const woodMaps = getWoodPlankMaps();
  const wallTex = stuccoMaps.map;
  const roofTex = roofMaps.map;
  const garageTex = createGarageDoorTexture();
  const stripedAwningTex = getStripedAwningTexture();
  const windowGlassTex = getWindowGlassTexture();

  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const gableGeo = createGableRoofGeometry();
  const shedGeo = createShedRoofGeometry();
  const hipGeo = createHipRoofGeometry();
  const bollardGeo = createUrbanBollardGeometry();
  const planterGeo = createUrbanPlanterGeometry();
  const benchGeo = createUrbanBenchGeometry();
  const shrubGeo = createClusteredCanopyGeometry("shrub", { detail: 1 });
  const veraneraGeo = createClusteredCanopyGeometry("veranera", { detail: 1 });
  const understoryGeos = createTropicalUnderstoryGeometries();
  const shadowPlaneGeo = getContactShadowPlaneGeo();

  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    bumpMap: stuccoMaps.bumpMap || null,
    bumpScale: stuccoMaps.bumpMap ? 0.005 : 0,
    roughness: 0.90,
    metalness: 0.02,
    envMapIntensity: 0.15,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: roofTex,
    bumpMap: roofMaps.bumpMap || null,
    bumpScale: roofMaps.bumpMap ? 0.009 : 0,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.08,
    envMapIntensity: 0.18,
  });
  const flatRoofMat = new THREE.MeshStandardMaterial({
    bumpMap: stuccoMaps.bumpMap || null,
    bumpScale: stuccoMaps.bumpMap ? 0.0035 : 0,
    roughness: 0.90,
    metalness: 0.02,
    envMapIntensity: 0.14,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    bumpMap: stuccoMaps.bumpMap || null,
    bumpScale: stuccoMaps.bumpMap ? 0.0038 : 0,
    roughness: 0.89,
    metalness: 0.03,
    envMapIntensity: 0.15,
  });
  const awningMat = new THREE.MeshStandardMaterial({
    map: stripedAwningTex,
    roughness: 0.72,
    metalness: 0.02,
    envMapIntensity: 0.18,
  });
  const groundPadMat = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0.02, envMapIntensity: 0.12 });
  const foliageMat = getSharedFoliageMaterial("shrub");
  const understoryMat = getSharedFoliageMaterial("understory");
  const windowFrameMat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.04, envMapIntensity: 0.18 });
  const windowGlassMat = new THREE.MeshStandardMaterial({
    map: windowGlassTex,
    roughness: 0.20,
    metalness: 0.34,
    envMapIntensity: 0.88,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    map: woodMaps.map || null,
    bumpMap: woodMaps.bumpMap || null,
    bumpScale: woodMaps.bumpMap ? 0.006 : 0,
    roughness: 0.86,
    metalness: 0.04,
    envMapIntensity: 0.16,
  });
  const garageMat = new THREE.MeshStandardMaterial({ map: garageTex, roughness: 0.86, metalness: 0.12, envMapIntensity: 0.18 });
  const microPropMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    bumpMap: stuccoMaps.bumpMap || null,
    bumpScale: stuccoMaps.bumpMap ? 0.003 : 0,
    roughness: 0.84,
    metalness: 0.06,
    envMapIntensity: 0.16,
  });
  const contactShadowMat = getContactShadowMaterial({ opacity: 0.36, polygonOffset: true });

  // Partition foliageSpheres into tropical InstancedMesh buckets while strictly preserving safe positions
  const shrubBucket = [];
  const veraneraBucket = [];
  const broadLeafBucket = [];
  const fernBucket = [];
  const heliconiaBucket = [];
  const arecaSmallBucket = [];
  const patioFloraGlbEntries = [];
  const patioTreePrefabs = [
    "copa_2022_a",
    "roble_sabana",
    "guanacaste",
    "copa_2022_b",
    "alto_2022_a",
    "higueron",
    "copa_2022_c",
    "jacaranda",
  ];
  for (let i = 0; i < foliageSpheres.length; i++) {
    const it = foliageSpheres[i];
    let kind = it.kind;
    if (!kind) {
      const h = Math.abs(Math.sin(it.x * 41.3 + it.z * 27.7 + i * 1.13)) % 1;
      if (it.sy >= 0.14 || it.sx >= 0.16) {
        kind = h < 0.24 ? "veranera" : "shrub";
      } else if (h < 0.22) {
        kind = "veranera";
      } else if (h < 0.42) {
        kind = "broadLeaf";
      } else if (h < 0.58) {
        kind = "fern";
      } else if (h < 0.72) {
        kind = "heliconia";
      } else if (h < 0.84) {
        kind = "arecaSmall";
      } else {
        kind = "shrub";
      }
    }
    if (
      isOnRuta207Bridge(it.x, it.z, 0.42) ||
      isOnDiag66Bridge(it.x, it.z, 0.42) ||
      isOnAv11TributaryBridge(it.x, it.z, 0.42) ||
      (typeof isNearRoad === "function" && isNearRoad(it.x, it.z, 0.42))
    ) {
      continue;
    }
    const baseY = it.y - it.sy * 0.42;
    const groundY = (typeof getWalkableGroundY === "function" ? getWalkableGroundY(it.x, it.z) : baseY) - 0.015;
    if (kind === "veranera") {
      veraneraBucket.push({
        x: it.x,
        y: it.y,
        z: it.z,
        sx: it.sx * 1.12,
        sy: it.sy * 1.22,
        sz: it.sz * 1.12,
        rotY: it.rotY,
        color: 0xffffff,
      });
      patioFloraGlbEntries.push({
        prefab: "veranera",
        x: it.x,
        y: groundY,
        z: it.z,
        scale: THREE.MathUtils.clamp(it.sy * 1.55, 0.14, 0.28),
        rotY: it.rotY || 0,
        tintHex: null,
      });
    } else if (kind === "broadLeaf" || kind === "fern" || kind === "heliconia" || kind === "arecaSmall") {
      const targetBucket =
        kind === "broadLeaf"
          ? broadLeafBucket
          : kind === "fern"
            ? fernBucket
            : kind === "heliconia"
              ? heliconiaBucket
              : arecaSmallBucket;
      targetBucket.push({
        x: it.x,
        y: baseY,
        z: it.z,
        sx: it.sx * 1.42,
        sy: it.sy * 1.65,
        sz: it.sz * 1.42,
        rotY: it.rotY,
        color: 0xffffff,
      });
      const understoryPrefab =
        kind === "heliconia"
          ? "flores_clump"
          : kind === "broadLeaf" || kind === "fern"
            ? "sotobosque"
            : i % 2 === 0
              ? "sotobosque"
              : "flores_clump";
      patioFloraGlbEntries.push({
        prefab: understoryPrefab,
        x: it.x,
        y: groundY,
        z: it.z,
        scale: THREE.MathUtils.clamp(it.sy * 1.45, 0.11, 0.24),
        rotY: it.rotY || 0,
        tintHex: null,
      });
    } else {
      shrubBucket.push({
        x: it.x,
        y: it.y,
        z: it.z,
        sx: it.sx * 1.14,
        sy: it.sy * 1.24,
        sz: it.sz * 1.14,
        rotY: it.rotY,
        color: it.color,
      });
      if (it.sy >= 0.155 && it.sx >= 0.165) {
        const treePrefab = patioTreePrefabs[i % patioTreePrefabs.length];
        registerTreeCollider(it.x, it.z, computeTreeTrunkRadius(treePrefab, it.sy * 5.2));
        patioFloraGlbEntries.push({
          prefab: treePrefab,
          x: it.x,
          y: groundY,
          z: it.z,
          scale: THREE.MathUtils.clamp(it.sy * 2.25, 0.34, 0.44),
          rotY: it.rotY || 0,
          tintHex:
            treePrefab === "roble_sabana" && i % 2 === 0
              ? clampAlbedoHex(0xe89ec0)
              : treePrefab === "jacaranda" && i % 2 === 0
                ? clampAlbedoHex(0xb8a0ea)
                : null,
        });
      } else {
        patioFloraGlbEntries.push({
          prefab: "sotobosque",
          x: it.x,
          y: groundY,
          z: it.z,
          scale: THREE.MathUtils.clamp(it.sy * 1.50, 0.13, 0.26),
          rotY: it.rotY || 0,
          tintHex: null,
        });
      }
    }
  }

  const neighborhoodGroup = new THREE.Group();
  neighborhoodGroup.name = "neighborhoodGroup";
  const shrubMesh = buildInstanced(shrubBucket, shrubGeo, foliageMat, false, true);
  const veraneraMesh = buildInstanced(veraneraBucket, veraneraGeo, foliageMat, false, true);
  const broadLeafMesh = buildInstanced(broadLeafBucket, understoryGeos.broadLeaf, understoryMat, false, true);
  const fernMesh = buildInstanced(fernBucket, understoryGeos.fern, understoryMat, false, true);
  const heliconiaMesh = buildInstanced(heliconiaBucket, understoryGeos.heliconia, understoryMat, false, true);
  const arecaSmallMesh = buildInstanced(arecaSmallBucket, understoryGeos.arecaSmall, understoryMat, false, true);

  const urbanBollardMesh = buildInstanced(urbanBollards, bollardGeo, microPropMat, false, true);
  const urbanPlanterMesh = buildInstanced(urbanPlanters, planterGeo, microPropMat, false, true);
  const urbanBenchMesh = buildInstanced(urbanBenches, benchGeo, microPropMat, false, true);

  const meshes = [
    buildInstanced(wallBoxes, unitBoxGeo, wallMat, true, true),
    buildInstanced(gableRoofs, gableGeo, roofMat, true, true),
    buildInstanced(shedRoofs, shedGeo, roofMat, true, true),
    buildInstanced(hipRoofs, hipGeo, roofMat, true, true),
    buildInstanced(flatSlabs, unitBoxGeo, flatRoofMat, true, true),
    buildInstanced(trimBoxes, unitBoxGeo, trimMat, false, true),
    buildInstanced(awningBoxes, unitBoxGeo, awningMat, false, true),
    buildInstanced(groundPads, unitBoxGeo, groundPadMat, false, true),
    shrubMesh,
    veraneraMesh,
    broadLeafMesh,
    fernMesh,
    heliconiaMesh,
    arecaSmallMesh,
    buildInstanced(windowFrames, unitBoxGeo, windowFrameMat, false, true),
    buildInstanced(windowGlass, unitBoxGeo, windowGlassMat, false, false),
    buildInstanced(doorBoxes, unitBoxGeo, doorMat, false, true),
    buildInstanced(garageDoorBoxes, unitBoxGeo, garageMat, false, true),
    urbanBollardMesh,
    urbanPlanterMesh,
    urbanBenchMesh,
  ];

  meshes.forEach((m) => {
    if (m) neighborhoodGroup.add(m);
  });

  if (scene && patioFloraGlbEntries.length > 0) {
    registerFloraGlbSwap({
      scene,
      proceduralMeshes: [
        shrubMesh,
        veraneraMesh,
        broadLeafMesh,
        fernMesh,
        heliconiaMesh,
        arecaSmallMesh,
      ].filter(Boolean),
      entries: patioFloraGlbEntries,
    });
  }

  if (contactShadows.length > 0) {
    const shadowMesh = new THREE.InstancedMesh(shadowPlaneGeo, contactShadowMat, contactShadows.length);
    shadowMesh.castShadow = false;
    shadowMesh.receiveShadow = false;
    shadowMesh.renderOrder = 1;
    for (let i = 0; i < contactShadows.length; i++) {
      const it = contactShadows[i];
      mDummy.position.set(it.x, it.y, it.z);
      mDummy.rotation.set(0, it.rotY || 0, 0);
      mDummy.scale.set(it.sx, 1, it.sz);
      mDummy.updateMatrix();
      shadowMesh.setMatrixAt(i, mDummy.matrix);
    }
    shadowMesh.instanceMatrix.needsUpdate = true;
    neighborhoodGroup.add(shadowMesh);
  }

  // Fase B2: Floristería El Bosque, casa esquinera de referencia & cruce peatonal blanco
  buildBoulevardPhaseB2Landmarks({
    neighborhoodGroup,
    sidewalkY,
    getWalkableGroundY,
    unitBoxGeo,
    shrubGeo,
    cityPropEntries,
  });

  const { counts: cityPropCounts } = registerCityPropEntries({
    scene,
    entries: cityPropEntries,
    hideProceduralByPrefab: {
      macetero_acera: urbanPlanterMesh,
    },
  });
  neighborhoodGroup.userData.cityPropCounts = cityPropCounts;

  if (scene) {
    scene.add(neighborhoodGroup);
  }

  return {
    neighborhoodGroup,
    neighborhoodBuildings: buildings,
    neighborhoodWindowGlassMat: windowGlassMat,
  };
}
