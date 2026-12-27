import * as THREE from "three";
import { AVATAR_SCALE } from "../config/constants.js";
import {
  getPackHexColor,
  normalizeAvatarCustomization,
} from "../gameplay/neighborhoodExploration.js";
import { clampAlbedoHex, getContactShadowTexture } from "./artDirection.js";

// --- GROUP NECKERCHIEF (PAÑOLETA) UTILITIES ---
export function getGroupScarfColors(state) {
  const cfg = (state && state.groupConfig) || {};
  return {
    primary: cfg.scarfPrimary || "#16a34a",
    border: cfg.scarfBorder || "#facc15",
  };
}

export function updateAvatarScarf(avatar, primary, border) {
  if (!avatar || !avatar.userData) return;
  if (avatar.userData.scarf && avatar.userData.scarf.material) {
    avatar.userData.scarf.material.color.setHex(clampAlbedoHex(primary));
  }
  if (avatar.userData.scarfBorder && avatar.userData.scarfBorder.material) {
    avatar.userData.scarfBorder.material.color.setHex(clampAlbedoHex(border));
  }
}

export function applyGroupScarfColorsToAllAvatars({
  state,
  playerAvatarMesh = null,
  peerActors = [],
  remotePlayers = [],
} = {}) {
  const { primary, border } = getGroupScarfColors(state);
  updateAvatarScarf(playerAvatarMesh, primary, border);
  if (peerActors && typeof peerActors.forEach === "function") {
    peerActors.forEach((p) => updateAvatarScarf(p.mesh, primary, border));
  }
  if (remotePlayers && typeof remotePlayers.forEach === "function") {
    remotePlayers.forEach((rp) => updateAvatarScarf(rp.mesh, primary, border));
  }
}

// --- MODULE-LEVEL SHARED GEOMETRY & PROCEDURAL FABRIC CACHE (ZERO DUPLICATION ACROSS AVATARS/BOTS) ---
const sharedGeometries = new Map();
let _uniformFabricMaps = null;
let _uniformFabricInit = false;
let _packCanvasMaps = null;
let _packCanvasInit = false;

/**
 * Shared 128x128 procedural Scout uniform twill fabric texture (micro-weave + subtle seam/fold shading).
 * Neutral near-white so institutional blue & scarf colors tint accurately and work with updateAvatarScarf.
 */
function getUniformFabricMaps() {
  if (_uniformFabricInit) return _uniformFabricMaps;
  _uniformFabricInit = true;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    _uniformFabricMaps = { map: null, bumpMap: null };
    return _uniformFabricMaps;
  }
  const size = 128;
  const col = document.createElement("canvas");
  col.width = size;
  col.height = size;
  const ctx = col.getContext && col.getContext("2d");
  const bmp = document.createElement("canvas");
  bmp.width = size;
  bmp.height = size;
  const bctx = bmp.getContext && bmp.getContext("2d");
  if (!ctx || !bctx) {
    _uniformFabricMaps = { map: null, bumpMap: null };
    return _uniformFabricMaps;
  }

  ctx.fillStyle = "#f4f5f7";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, size, size);

  // Fine diagonal cotton-twill weave micro-grain
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const diag = ((x + y) >> 1) & 3;
      if (diag === 0) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
        ctx.fillRect(x, y, 2, 2);
        bctx.fillStyle = "#969696";
        bctx.fillRect(x, y, 2, 2);
      } else if (diag === 2) {
        ctx.fillStyle = "rgba(18, 28, 46, 0.065)";
        ctx.fillRect(x, y, 2, 2);
        bctx.fillStyle = "#6c6c6c";
        bctx.fillRect(x, y, 2, 2);
      }
    }
  }

  // Subtle vertical cloth fold & tailored stitch seam highlights
  for (const sx of [32, 64, 96]) {
    ctx.fillStyle = "rgba(18, 28, 46, 0.10)";
    ctx.fillRect(sx, 0, 1, size);
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.fillRect(sx + 1, 0, 1, size);
    bctx.fillStyle = "#545454";
    bctx.fillRect(sx, 0, 1, size);
  }
  // Soft top-to-bottom fabric shading (lit shoulders -> soft waist crease)
  const vGrad = ctx.createLinearGradient(0, 0, 0, size);
  vGrad.addColorStop(0.0, "rgba(255, 255, 255, 0.10)");
  vGrad.addColorStop(0.65, "rgba(0, 0, 0, 0.0)");
  vGrad.addColorStop(1.0, "rgba(16, 24, 40, 0.14)");
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 2;

  const bumpMap = new THREE.CanvasTexture(bmp);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 2;

  _uniformFabricMaps = { map, bumpMap };
  return _uniformFabricMaps;
}

/**
 * Shared 128x128 procedural expedition backpack canvas texture (coarser weave + stitched pocket seams).
 */
function getPackCanvasMaps() {
  if (_packCanvasInit) return _packCanvasMaps;
  _packCanvasInit = true;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    _packCanvasMaps = { map: null, bumpMap: null };
    return _packCanvasMaps;
  }
  const size = 128;
  const col = document.createElement("canvas");
  col.width = size;
  col.height = size;
  const ctx = col.getContext && col.getContext("2d");
  const bmp = document.createElement("canvas");
  bmp.width = size;
  bmp.height = size;
  const bctx = bmp.getContext && bmp.getContext("2d");
  if (!ctx || !bctx) {
    _packCanvasMaps = { map: null, bumpMap: null };
    return _packCanvasMaps;
  }

  ctx.fillStyle = "#f2f1ec";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? "rgba(24, 28, 34, 0.075)" : "rgba(255, 255, 250, 0.07)";
    ctx.fillRect(0, y, size, 1);
    bctx.fillStyle = y % 6 === 0 ? "#666666" : "#9c9c9c";
    bctx.fillRect(0, y, size, 1);
  }
  for (let x = 0; x < size; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? "rgba(24, 28, 34, 0.065)" : "rgba(255, 255, 250, 0.06)";
    ctx.fillRect(x, 0, 1, size);
    bctx.fillStyle = x % 6 === 0 ? "#6e6e6e" : "#949494";
    bctx.fillRect(x, 0, 1, size);
  }
  // Horizontal flap & pocket stitch seams
  for (const sy of [36, 86]) {
    ctx.fillStyle = "rgba(20, 24, 30, 0.22)";
    ctx.fillRect(0, sy, size, 2);
    ctx.fillStyle = "rgba(255, 252, 244, 0.18)";
    ctx.fillRect(0, sy + 2, size, 1);
    bctx.fillStyle = "#484848";
    bctx.fillRect(0, sy, size, 2);
  }

  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 2;

  const bumpMap = new THREE.CanvasTexture(bmp);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 2;

  _packCanvasMaps = { map, bumpMap };
  return _packCanvasMaps;
}

/**
 * Adds a cheap silhouette rim-light (pow(1 - NdotV)) so Scout & Guía avatars pop instantaneously
 * against grass, asphalt, and tree shadows in both Scout Cam and Vert/Sat without glowing at night.
 */
function applyAvatarSilhouetteRim(material, rimStrength = 0.36) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
      float avNdotV = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
      float avRim = pow(1.0 - avNdotV, 2.3);
      float avLit = clamp(dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.333)), 0.14, 1.0);
      reflectedLight.directDiffuse += mix(diffuseColor.rgb, vec3(1.0, 0.96, 0.86), 0.52) * (avRim * ${rimStrength.toFixed(2)} * avLit);`
    );
  };
  material.customProgramCacheKey = () => `avatar_rim_v2_${rimStrength}`;
  return material;
}

function getSharedGeometry(key, factory) {
  let geo = sharedGeometries.get(key);
  if (!geo) {
    geo = factory();
    sharedGeometries.set(key, geo);
  }
  return geo;
}

// Shared soft radial contact shadow geometry & material (anchors avatar feet to ground)
let sharedContactShadowGeo = null;
let sharedContactShadowMat = null;

function getContactShadowResources() {
  if (!sharedContactShadowGeo) {
    sharedContactShadowGeo = new THREE.CircleGeometry(0.44, 24);
  }
  if (!sharedContactShadowMat) {
    const shadowTex = getContactShadowTexture();
    sharedContactShadowMat = shadowTex
      ? new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
        })
      : new THREE.MeshBasicMaterial({
          color: 0x080d17,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        });
  }
  return { geo: sharedContactShadowGeo, mat: sharedContactShadowMat };
}

// --- ARTICULATED STYLIZED SCOUT & GUÍA AVATAR (+Z FORWARD) ---
export function createScoutAvatar(colorHex, isSelf = false, options = {}) {
  const avatarType = options.avatarType === "guia" ? "guia" : "scout";
  const isGuia = avatarType === "guia";
  const isDirigente = options.role === "dirigente";
  const scarfPrimaryColor = options.scarfPrimary || colorHex || 0x16a34a;
  const scarfBorderColor = options.scarfBorder || 0xfacc15;
  const branchAccentHex = colorHex || 0x22c55e;
  const badgeCount = Math.max(0, Math.min(12, Math.round(Number(options.badgeCount) || 0)));
  const custom = options.avatarCustom || {
    uniformStyle: "rama",
    headgear: "default",
    accessory: "ninguno",
    packColor: isGuia ? "azul" : "oliva",
    showSash: true,
  };

  // Root -> riderRig (unified bike+rider roll) -> body (pelvis/legs) -> upperBody (waist pivot)
  const g = new THREE.Group();
  const riderRig = new THREE.Group();
  const body = new THREE.Group();
  const upperBody = new THREE.Group();
  upperBody.position.y = 0.56; // Waist pivot for athletic forward lean & torso twist
  body.add(upperBody);
  riderRig.add(body);
  g.add(riderRig);

  // Palette (Official Guías y Scouts de Costa Rica institutional blue #0033A0)
  const officialBlue = clampAlbedoHex(0x0033a0);
  const guideLightGray = clampAlbedoHex(0xd1d5db);
  const navyPants = clampAlbedoHex(0x1e293b);
  const skinColor = clampAlbedoHex(0xf1c27d);
  const hairColor = clampAlbedoHex(0x3b2314);

  const fabricMaps = getUniformFabricMaps();
  const packCanvasMaps = getPackCanvasMaps();

  const uniformMat = applyAvatarSilhouetteRim(
    new THREE.MeshStandardMaterial({
      color: officialBlue,
      map: fabricMaps.map || null,
      bumpMap: fabricMaps.bumpMap || null,
      bumpScale: fabricMaps.bumpMap ? 0.008 : 0,
      emissive: officialBlue,
      emissiveIntensity: 0,
      roughness: 0.84,
    }),
    0.38
  );
  const skinMat = applyAvatarSilhouetteRim(
    new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.80 }),
    0.24
  );
  const legMat = applyAvatarSilhouetteRim(
    new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(isGuia ? 0x334155 : navyPants),
      map: fabricMaps.map || null,
      bumpMap: fabricMaps.bumpMap || null,
      bumpScale: fabricMaps.bumpMap ? 0.006 : 0,
      roughness: 0.86,
    }),
    0.28
  );
  const bootMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x2b1d14), roughness: 0.86 });
  const soleMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x0f172a), roughness: 0.90 });
  const sockMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xe2e8f0), roughness: 0.88 });

  // --- PELVIS / SHORTS / CULOTTE ---
  const pelvisGeo = getSharedGeometry(isGuia ? "pelvis_guia" : "pelvis_scout", () => {
    const geo = new THREE.CylinderGeometry(
      isGuia ? 0.165 : 0.185,
      isGuia ? 0.195 : 0.175,
      0.14,
      14
    );
    geo.scale(1, 1, 0.72);
    return geo;
  });
  const pelvis = new THREE.Mesh(pelvisGeo, legMat);
  pelvis.position.y = 0.55;
  pelvis.castShadow = true;
  body.add(pelvis);

  if (isGuia) {
    // Stylized flared Guía culotte / skirt
    const skirtGeo = getSharedGeometry("skirt_guia", () => {
      const geo = new THREE.CylinderGeometry(0.175, 0.275, 0.25, 16);
      geo.scale(1, 1, 0.82);
      return geo;
    });
    const skirt = new THREE.Mesh(skirtGeo, legMat);
    skirt.position.y = 0.47;
    skirt.castShadow = true;
    body.add(skirt);
  }

  // --- 2-SEGMENT ARTICULATED LEGS (hipPivot -> thigh -> kneePivot -> shin + boot) ---
  const thighGeo = getSharedGeometry("limb_thigh", () => {
    const geo = new THREE.CapsuleGeometry(0.064, 0.13, 6, 10);
    geo.translate(0, -0.13, 0);
    return geo;
  });
  const shortCuffGeo = getSharedGeometry("scout_short_cuff", () => {
    const geo = new THREE.CylinderGeometry(0.082, 0.074, 0.15, 10);
    geo.translate(0, -0.075, 0);
    return geo;
  });
  const shinGeo = getSharedGeometry("limb_shin", () => {
    const geo = new THREE.CapsuleGeometry(0.052, 0.13, 6, 10);
    geo.translate(0, -0.125, 0);
    return geo;
  });
  const sockCuffGeo = getSharedGeometry("boot_sock_cuff", () => {
    return new THREE.CylinderGeometry(0.057, 0.059, 0.045, 10);
  });
  const bootAnkleGeo = getSharedGeometry("boot_ankle", () => {
    return new THREE.CylinderGeometry(0.06, 0.066, 0.068, 10);
  });
  const bootVampGeo = getSharedGeometry("boot_vamp", () => {
    const geo = new THREE.CapsuleGeometry(0.05, 0.09, 6, 10);
    geo.rotateX(Math.PI / 2);
    return geo;
  });
  const bootSoleGeo = getSharedGeometry("boot_sole", () => {
    const geo = new THREE.CapsuleGeometry(0.054, 0.102, 4, 10);
    geo.rotateX(Math.PI / 2);
    geo.scale(1, 0.42, 1);
    return geo;
  });
  const bootToeGeo = getSharedGeometry("boot_toe", () => {
    const geo = new THREE.SphereGeometry(0.046, 8, 8);
    geo.scale(1, 0.68, 0.85);
    return geo;
  });

  function buildArticulatedLeg(sideSign) {
    const hipPivot = new THREE.Group();
    const hipX = (isGuia ? 0.108 : 0.118) * sideSign;
    hipPivot.position.set(hipX, 0.58, 0);

    const thighMesh = new THREE.Mesh(thighGeo, legMat);
    thighMesh.castShadow = true;
    hipPivot.add(thighMesh);

    if (!isGuia) {
      const shortCuff = new THREE.Mesh(shortCuffGeo, legMat);
      shortCuff.castShadow = true;
      hipPivot.add(shortCuff);
    }

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.26, 0);
    hipPivot.add(kneePivot);

    const shinMesh = new THREE.Mesh(shinGeo, legMat);
    shinMesh.castShadow = true;
    kneePivot.add(shinMesh);

    // Boot / hiking shoe with sole and forward +Z toe cap
    const footGroup = new THREE.Group();
    footGroup.position.set(0, -0.245, 0);
    kneePivot.add(footGroup);

    const sockCuff = new THREE.Mesh(sockCuffGeo, sockMat);
    sockCuff.position.y = 0.05;
    footGroup.add(sockCuff);

    const ankle = new THREE.Mesh(bootAnkleGeo, bootMat);
    ankle.position.y = 0.012;
    ankle.castShadow = true;
    footGroup.add(ankle);

    const vamp = new THREE.Mesh(bootVampGeo, bootMat);
    vamp.position.set(0, -0.025, 0.044);
    vamp.castShadow = true;
    footGroup.add(vamp);

    const sole = new THREE.Mesh(bootSoleGeo, soleMat);
    sole.position.set(0, -0.053, 0.042);
    footGroup.add(sole);

    const toeCap = new THREE.Mesh(bootToeGeo, soleMat);
    toeCap.position.set(0, -0.032, 0.095);
    footGroup.add(toeCap);

    return { hipPivot, kneePivot, footGroup, thighMesh, shinMesh };
  }

  const leftLeg = buildArticulatedLeg(-1);
  const rightLeg = buildArticulatedLeg(1);
  const legL = leftLeg.hipPivot;
  const legR = rightLeg.hipPivot;
  const kneeL = leftLeg.kneePivot;
  const kneeR = rightLeg.kneePivot;
  body.add(legL, legR);

  // --- SCULPTED TORSO & WAIST (DISTINGUISHING GUÍA / SCOUT) ---
  const torsoGroup = new THREE.Group();
  const waistGeo = getSharedGeometry(isGuia ? "torso_waist_guia" : "torso_waist_scout", () => {
    const geo = new THREE.CylinderGeometry(
      isGuia ? 0.185 : 0.21,
      isGuia ? 0.155 : 0.175,
      0.20,
      14
    );
    geo.scale(1, 1, 0.66);
    return geo;
  });
  const chestGeo = getSharedGeometry(isGuia ? "torso_chest_guia" : "torso_chest_scout", () => {
    const geo = new THREE.CylinderGeometry(
      isGuia ? 0.215 : 0.245,
      isGuia ? 0.185 : 0.21,
      0.30,
      14
    );
    geo.scale(1, 1, 0.66);
    return geo;
  });
  const yokeGeo = getSharedGeometry(isGuia ? "torso_yoke_guia" : "torso_yoke_scout", () => {
    const geo = new THREE.CapsuleGeometry(isGuia ? 0.128 : 0.142, isGuia ? 0.17 : 0.20, 6, 12);
    geo.rotateZ(Math.PI / 2);
    geo.scale(1, 0.62, 0.90);
    return geo;
  });

  const waistMesh = new THREE.Mesh(waistGeo, uniformMat);
  waistMesh.position.y = 0.10;
  waistMesh.castShadow = true;

  const chestMesh = new THREE.Mesh(chestGeo, uniformMat);
  chestMesh.position.y = 0.35;
  chestMesh.castShadow = true;

  const yokeMesh = new THREE.Mesh(yokeGeo, uniformMat);
  yokeMesh.position.y = 0.49;
  yokeMesh.castShadow = true;

  torsoGroup.add(waistMesh, chestMesh, yokeMesh);
  upperBody.add(torsoGroup);
  const torso = chestMesh;

  // Visible neck & collar ring
  const neckGeo = getSharedGeometry("avatar_neck", () => {
    return new THREE.CylinderGeometry(0.062, 0.072, 0.12, 12);
  });
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.y = 0.59;
  neck.castShadow = true;
  upperBody.add(neck);

  // Uniform collar / pockets
  if (isGuia) {
    const collarTrimGeo = getSharedGeometry("guia_collar_trim", () => {
      const geo = new THREE.TorusGeometry(0.125, 0.032, 8, 16);
      geo.rotateX(Math.PI / 2);
      geo.scale(1.18, 1, 0.92);
      return geo;
    });
    const collarTrim = new THREE.Mesh(
      collarTrimGeo,
      new THREE.MeshStandardMaterial({ color: guideLightGray, roughness: 0.86 })
    );
    collarTrim.position.set(0, 0.54, 0.01);
    upperBody.add(collarTrim);
  } else {
    const pocketMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x00267a), roughness: 0.86 });
    const pocketGeo = getSharedGeometry("scout_pocket", () => {
      return new THREE.CapsuleGeometry(0.045, 0.036, 4, 8);
    });
    const pL = new THREE.Mesh(pocketGeo, pocketMat);
    pL.position.set(-0.105, 0.34, 0.132);
    pL.scale.set(1.1, 1, 0.42);
    const pR = new THREE.Mesh(pocketGeo, pocketMat);
    pR.position.set(0.105, 0.34, 0.132);
    pR.scale.set(1.1, 1, 0.42);
    upperBody.add(pL, pR);
  }

  // Sculpted Belt + brass buckle (+Z)
  const beltGeo = getSharedGeometry(isGuia ? "belt_guia" : "belt_scout", () => {
    const r = isGuia ? 0.172 : 0.192;
    const geo = new THREE.CylinderGeometry(r, r, 0.062, 16);
    geo.scale(1, 1, 0.69);
    return geo;
  });
  const belt = new THREE.Mesh(
    beltGeo,
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.58 })
  );
  belt.position.y = 0.032;
  upperBody.add(belt);

  const buckleGeo = getSharedGeometry("belt_buckle", () => {
    return new THREE.CylinderGeometry(0.034, 0.034, 0.022, 8);
  });
  const buckle = new THREE.Mesh(
    buckleGeo,
    new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.65, roughness: 0.32 })
  );
  buckle.rotation.x = Math.PI / 2;
  buckle.position.set(0, 0.032, (isGuia ? 0.172 : 0.192) * 0.69 + 0.008);
  upperBody.add(buckle);

  // Branch uniform accents (epaulets / field vest / merit badge sash)
  if (custom.uniformStyle === "rama" || custom.uniformStyle === "expedicion") {
    const epMat = new THREE.MeshStandardMaterial({ color: branchAccentHex, roughness: 0.45 });
    const epGeo = getSharedGeometry("uniform_epaulet", () => {
      const geo = new THREE.CapsuleGeometry(0.032, 0.075, 4, 8);
      geo.rotateZ(Math.PI / 2);
      geo.scale(1, 0.48, 1.15);
      return geo;
    });
    const epX = isGuia ? 0.175 : 0.195;
    const epL = new THREE.Mesh(epGeo, epMat);
    epL.position.set(-epX, 0.555, 0);
    epL.rotation.z = 0.18;
    const epR = new THREE.Mesh(epGeo, epMat);
    epR.position.set(epX, 0.555, 0);
    epR.rotation.z = -0.18;
    upperBody.add(epL, epR);
  }

  if (custom.uniformStyle === "expedicion") {
    const vestMat = new THREE.MeshStandardMaterial({ color: 0x6b705c, roughness: 0.85 });
    const vestPanelGeo = getSharedGeometry(isGuia ? "vest_panel_guia" : "vest_panel_scout", () => {
      const geo = new THREE.CapsuleGeometry(isGuia ? 0.078 : 0.088, 0.28, 6, 10);
      geo.scale(1, 1, 1.38);
      return geo;
    });
    const vx = isGuia ? 0.115 : 0.132;
    const vestL = new THREE.Mesh(vestPanelGeo, vestMat);
    vestL.position.set(-vx, 0.30, 0.008);
    vestL.castShadow = true;
    const vestR = new THREE.Mesh(vestPanelGeo, vestMat);
    vestR.position.set(vx, 0.30, 0.008);
    vestR.castShadow = true;
    upperBody.add(vestL, vestR);
  }

  if (custom.showSash && badgeCount > 0) {
    const sashGroup = new THREE.Group();
    const sashMat = new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.65 });
    const sashGeo = getSharedGeometry("sash_band", () => {
      const geo = new THREE.CylinderGeometry(0.056, 0.056, 0.58, 10);
      geo.scale(1, 1, 2.75);
      return geo;
    });
    const sashBand = new THREE.Mesh(sashGeo, sashMat);
    sashBand.position.set(0, 0.30, 0.006);
    sashBand.rotation.z = -0.44;
    sashGroup.add(sashBand);

    const pinGeo = getSharedGeometry("sash_badge_pin", () => {
      return new THREE.CylinderGeometry(0.03, 0.03, 0.022, 10);
    });
    const badgePalette = [0xfacc15, 0x38bdf8, 0xf97316, 0x22c55e, 0xec4899, 0xa855f7];
    const shownBadges = Math.min(6, badgeCount);
    for (let bi = 0; bi < shownBadges; bi++) {
      const t = (bi - (shownBadges - 1) * 0.5) * 0.082;
      const pin = new THREE.Mesh(
        pinGeo,
        new THREE.MeshStandardMaterial({
          color: badgePalette[bi % badgePalette.length],
          emissive: badgePalette[bi % badgePalette.length],
          emissiveIntensity: 0.25,
          roughness: 0.35,
          metalness: 0.35,
        })
      );
      pin.rotation.x = Math.PI / 2;
      pin.position.set(-t * 0.42, 0.30 + t * 0.88, 0.165);
      sashGroup.add(pin);
    }
    upperBody.add(sashGroup);
  }

  // --- 2-SEGMENT ARTICULATED ARMS (shoulderPivot -> upperArm -> elbowPivot -> forearm + hand) ---
  const upperArmGeo = getSharedGeometry("limb_upper_arm", () => {
    const geo = new THREE.CapsuleGeometry(0.054, 0.115, 6, 10);
    geo.translate(0, -0.105, 0);
    return geo;
  });
  const sleeveCuffGeo = getSharedGeometry("limb_sleeve_cuff", () => {
    return new THREE.CylinderGeometry(0.059, 0.058, 0.035, 10);
  });
  const forearmGeo = getSharedGeometry("limb_forearm", () => {
    const geo = new THREE.CapsuleGeometry(0.043, 0.108, 6, 10);
    geo.translate(0, -0.095, 0);
    return geo;
  });
  const handGeo = getSharedGeometry("limb_hand", () => {
    const geo = new THREE.SphereGeometry(0.047, 10, 10);
    geo.scale(0.92, 1.12, 0.96);
    return geo;
  });

  function buildArticulatedArm(sideSign) {
    const shoulderPivot = new THREE.Group();
    const shoulderX = (isGuia ? 0.242 : 0.268) * sideSign;
    shoulderPivot.position.set(shoulderX, 0.495, 0);

    const upperArmMesh = new THREE.Mesh(upperArmGeo, uniformMat);
    upperArmMesh.castShadow = true;
    shoulderPivot.add(upperArmMesh);

    const sleeveCuff = new THREE.Mesh(sleeveCuffGeo, uniformMat);
    sleeveCuff.position.y = -0.165;
    shoulderPivot.add(sleeveCuff);

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, -0.21, 0);
    shoulderPivot.add(elbowPivot);

    const forearmMesh = new THREE.Mesh(forearmGeo, skinMat);
    forearmMesh.castShadow = true;
    elbowPivot.add(forearmMesh);

    const handPivot = new THREE.Group();
    handPivot.position.set(0, -0.195, 0);
    elbowPivot.add(handPivot);

    const handMesh = new THREE.Mesh(handGeo, skinMat);
    handMesh.castShadow = true;
    handPivot.add(handMesh);

    return { shoulderPivot, elbowPivot, handPivot, upperArmMesh, forearmMesh, handMesh };
  }

  const leftArm = buildArticulatedArm(-1);
  const rightArm = buildArticulatedArm(1);
  const armL = leftArm.shoulderPivot;
  const armR = rightArm.shoulderPivot;
  const elbowL = leftArm.elbowPivot;
  const elbowR = rightArm.elbowPivot;
  const handL = leftArm.handPivot;
  const handR = rightArm.handPivot;
  upperBody.add(armL, armR);

  // --- SCOUT ACCESSORIES (hand props attached to forearm/hand!) ---
  if (custom.accessory === "bordon") {
    const staffGeo = getSharedGeometry("acc_bordon_staff", () => {
      return new THREE.CylinderGeometry(0.024, 0.028, 1.38, 8);
    });
    const gripGeo = getSharedGeometry("acc_bordon_grip", () => {
      return new THREE.CylinderGeometry(0.033, 0.033, 0.16, 8);
    });
    const staff = new THREE.Mesh(
      staffGeo,
      new THREE.MeshStandardMaterial({ color: 0x7c4a21, roughness: 0.82 })
    );
    staff.position.set(0.025, 0.08, 0.07);
    staff.rotation.x = 0.14;
    staff.castShadow = true;
    const grip = new THREE.Mesh(
      gripGeo,
      new THREE.MeshStandardMaterial({ color: branchAccentHex, roughness: 0.5 })
    );
    grip.position.set(0.025, 0.03, 0.07);
    grip.rotation.x = 0.14;
    handR.add(staff, grip);
  } else if (custom.accessory === "linterna") {
    const lanternBodyGeo = getSharedGeometry("acc_lantern_body", () => {
      const geo = new THREE.CylinderGeometry(0.044, 0.052, 0.14, 8);
      geo.rotateX(Math.PI / 2);
      return geo;
    });
    const lanternGlowGeo = getSharedGeometry("acc_lantern_glow", () => {
      return new THREE.SphereGeometry(0.042, 8, 8);
    });
    const lanternBody = new THREE.Mesh(
      lanternBodyGeo,
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 })
    );
    lanternBody.position.set(0, -0.01, 0.065);
    const lanternGlow = new THREE.Mesh(
      lanternGlowGeo,
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xfacc15,
        emissiveIntensity: 0.9,
      })
    );
    lanternGlow.position.set(0, -0.01, 0.135);
    handR.add(lanternBody, lanternGlow);
  } else if (custom.accessory === "cantimplora") {
    const canteenGeo = getSharedGeometry("acc_canteen", () => {
      const geo = new THREE.CylinderGeometry(0.085, 0.085, 0.062, 12);
      geo.rotateZ(Math.PI / 2);
      return geo;
    });
    const capGeo = getSharedGeometry("acc_canteen_cap", () => {
      return new THREE.CylinderGeometry(0.022, 0.022, 0.035, 8);
    });
    const canteen = new THREE.Mesh(
      canteenGeo,
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.32 })
    );
    canteen.position.set(isGuia ? -0.22 : -0.24, 0.045, 0.03);
    const canteenCap = new THREE.Mesh(
      capGeo,
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 })
    );
    canteenCap.position.set(isGuia ? -0.22 : -0.24, 0.135, 0.03);
    upperBody.add(canteen, canteenCap);
  } else if (custom.accessory === "brujula") {
    const compassGeo = getSharedGeometry("acc_compass", () => {
      const geo = new THREE.CylinderGeometry(0.075, 0.075, 0.03, 14);
      geo.rotateX(Math.PI / 2);
      return geo;
    });
    const compass = new THREE.Mesh(
      compassGeo,
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xb45309,
        emissiveIntensity: 0.35,
        metalness: 0.78,
        roughness: 0.22,
      })
    );
    compass.position.set(0.145, 0.14, 0.16);
    upperBody.add(compass);
  }

  // --- STYLIZED SCOUT BACKPACK (MOCHILA) WITH SHOULDER STRAPS + REFLECTIVE SAFETY STRIP ---
  const packColorHex = clampAlbedoHex(getPackHexColor(custom.packColor, avatarType));
  const packMat = applyAvatarSilhouetteRim(
    new THREE.MeshStandardMaterial({
      color: packColorHex,
      map: packCanvasMaps.map || null,
      bumpMap: packCanvasMaps.bumpMap || null,
      bumpScale: packCanvasMaps.bumpMap ? 0.009 : 0,
      emissive: packColorHex,
      emissiveIntensity: 0,
      roughness: 0.85,
    }),
    0.34
  );
  const packReflectorMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0xdbeafe),
    emissive: 0xbae6fd,
    emissiveIntensity: 0,
    roughness: 0.42,
    metalness: 0.18,
  });
  const strapMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x1f2937), roughness: 0.88 });

  const packBodyGeo = getSharedGeometry("pack_body", () => {
    const geo = new THREE.CapsuleGeometry(0.15, 0.18, 6, 12);
    geo.scale(1.18, 1.0, 0.66);
    return geo;
  });
  const packFlapGeo = getSharedGeometry("pack_flap", () => {
    const geo = new THREE.CapsuleGeometry(0.145, 0.05, 4, 10);
    geo.scale(1.15, 0.65, 0.7);
    return geo;
  });
  const packPocketGeo = getSharedGeometry("pack_pocket", () => {
    const geo = new THREE.CapsuleGeometry(0.082, 0.06, 4, 10);
    geo.scale(1.35, 0.85, 0.55);
    return geo;
  });
  const packReflectorGeo = getSharedGeometry("pack_reflector_strip", () => {
    return new THREE.BoxGeometry(0.24, 0.036, 0.024);
  });
  const strapGeo = getSharedGeometry("pack_strap", () => {
    const geo = new THREE.TorusGeometry(0.17, 0.02, 6, 14, Math.PI * 1.15);
    geo.rotateY(Math.PI / 2);
    geo.scale(1, 1.32, 0.82);
    return geo;
  });

  const packGroup = new THREE.Group();
  packGroup.position.set(0, 0.31, -0.215);

  const packMain = new THREE.Mesh(packBodyGeo, packMat);
  packMain.castShadow = true;
  packGroup.add(packMain);

  const packFlap = new THREE.Mesh(packFlapGeo, packMat);
  packFlap.position.set(0, 0.165, -0.01);
  packGroup.add(packFlap);

  const packPocket = new THREE.Mesh(packPocketGeo, packMat);
  packPocket.position.set(0, -0.055, -0.09);
  packGroup.add(packPocket);

  // Subtle horizontal reflective safety strip on backpack back (boosted in dusk/night for mobile readability)
  const packReflector = new THREE.Mesh(packReflectorGeo, packReflectorMat);
  packReflector.position.set(0, 0.085, -0.102);
  packGroup.add(packReflector);
  upperBody.add(packGroup);

  const strapX = isGuia ? 0.132 : 0.148;
  const strapL = new THREE.Mesh(strapGeo, strapMat);
  strapL.position.set(-strapX, 0.32, -0.02);
  strapL.rotation.x = -0.25;
  const strapR = new THREE.Mesh(strapGeo, strapMat);
  strapR.position.set(strapX, 0.32, -0.02);
  strapR.rotation.x = -0.25;
  upperBody.add(strapL, strapR);

  // --- OFFICIAL GROUP NECKERCHIEF (PAÑOLETA TRIANGULAR + BORDE DINÁMICO + WOGGLE) ---
  const scarfPrimaryMat = applyAvatarSilhouetteRim(
    new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(scarfPrimaryColor),
      map: fabricMaps.map || null,
      bumpMap: fabricMaps.bumpMap || null,
      bumpScale: fabricMaps.bumpMap ? 0.006 : 0,
      roughness: 0.82,
    }),
    0.42
  );
  const scarfBorderMat = applyAvatarSilhouetteRim(
    new THREE.MeshStandardMaterial({ color: clampAlbedoHex(scarfBorderColor), roughness: 0.82 }),
    0.36
  );

  const scarfBorderGeo = getSharedGeometry("scarf_border", () => {
    const geo = new THREE.ConeGeometry(0.31, 0.35, 4);
    geo.rotateX(Math.PI);
    geo.scale(1.05, 1, 0.56);
    return geo;
  });
  const scarfPrimaryGeo = getSharedGeometry("scarf_primary", () => {
    const geo = new THREE.ConeGeometry(0.245, 0.295, 4);
    geo.rotateX(Math.PI);
    geo.scale(1.05, 1, 0.56);
    return geo;
  });
  const scarfRollGeo = getSharedGeometry("scarf_roll", () => {
    const geo = new THREE.TorusGeometry(0.115, 0.026, 8, 16);
    geo.rotateX(Math.PI / 2);
    return geo;
  });
  const woggleGeo = getSharedGeometry("scarf_woggle", () => {
    const geo = new THREE.TorusGeometry(0.048, 0.018, 8, 12);
    geo.rotateX(Math.PI / 2);
    return geo;
  });

  const scarfBorder = new THREE.Mesh(scarfBorderGeo, scarfBorderMat);
  scarfBorder.position.set(0, 0.455, 0.125);
  upperBody.add(scarfBorder);

  const scarf = new THREE.Mesh(scarfPrimaryGeo, scarfPrimaryMat);
  scarf.position.set(0, 0.475, 0.145);
  upperBody.add(scarf);

  // Collar roll shares scarfPrimaryMat so updateAvatarScarf updates both automatically
  const scarfRoll = new THREE.Mesh(scarfRollGeo, scarfPrimaryMat);
  scarfRoll.position.set(0, 0.555, 0.01);
  upperBody.add(scarfRoll);

  // Woggle / Turco (golden ring for Dirigente, brown leather for youth)
  const woggle = new THREE.Mesh(
    woggleGeo,
    new THREE.MeshStandardMaterial({
      color: isDirigente ? 0xfbbf24 : 0x78350f,
      metalness: isDirigente ? 0.65 : 0.1,
      roughness: 0.4,
    })
  );
  woggle.position.set(0, 0.495, 0.185);
  upperBody.add(woggle);

  // --- HEAD & EXPRESSIVE STYLIZED FACE (PROPORTIONED, NOT CHIBI) ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.635, 0);
  upperBody.add(headGroup);

  const headGeo = getSharedGeometry("avatar_head", () => {
    const geo = new THREE.SphereGeometry(0.195, 16, 14);
    geo.scale(0.95, 1.06, 0.98);
    return geo;
  });
  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.y = 0.16;
  head.castShadow = true;
  headGroup.add(head);

  // Discreet ears
  const earGeo = getSharedGeometry("avatar_ear", () => {
    const geo = new THREE.SphereGeometry(0.04, 8, 8);
    geo.scale(0.55, 1.0, 0.78);
    return geo;
  });
  const earL = new THREE.Mesh(earGeo, skinMat);
  earL.position.set(-0.182, 0.15, -0.008);
  const earR = new THREE.Mesh(earGeo, skinMat);
  earR.position.set(0.182, 0.15, -0.008);
  headGroup.add(earL, earR);

  // Subtle nose (+Z)
  const noseGeo = getSharedGeometry("avatar_nose", () => {
    const geo = new THREE.SphereGeometry(0.024, 8, 8);
    geo.scale(0.9, 0.78, 1.1);
    return geo;
  });
  const nose = new THREE.Mesh(noseGeo, skinMat);
  nose.position.set(0, 0.138, 0.188);
  headGroup.add(nose);

  // Expressive eyes with subtle specular sparkle (+Z)
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.22 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const eyeGeo = getSharedGeometry("avatar_eye", () => {
    const geo = new THREE.SphereGeometry(0.026, 10, 8);
    geo.scale(0.84, 1.18, 0.52);
    return geo;
  });
  const glintGeo = getSharedGeometry("avatar_eye_glint", () => {
    return new THREE.SphereGeometry(0.009, 6, 6);
  });

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(0.066 * side, 0.172, 0.168);
    headGroup.add(eye);

    const glint = new THREE.Mesh(glintGeo, glintMat);
    glint.position.set(0.066 * side + 0.009, 0.184, 0.182);
    headGroup.add(glint);
  }

  // Light expressive eyebrows (+Z)
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.88 });
  const browGeo = getSharedGeometry("avatar_brow", () => {
    const geo = new THREE.CapsuleGeometry(0.009, 0.036, 4, 6);
    geo.rotateZ(Math.PI / 2);
    return geo;
  });
  const browL = new THREE.Mesh(browGeo, hairMat);
  browL.position.set(-0.068, 0.222, 0.168);
  browL.rotation.z = 0.08;
  const browR = new THREE.Mesh(browGeo, hairMat);
  browR.position.set(0.068, 0.222, 0.168);
  browR.rotation.z = -0.08;
  headGroup.add(browL, browR);

  // Hair volume (back cap + side tufts + Guía ponytail)
  const hairCapGeo = getSharedGeometry("avatar_hair_cap", () => {
    const geo = new THREE.SphereGeometry(0.202, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
    geo.scale(0.97, 1.06, 1.0);
    return geo;
  });
  const hairCap = new THREE.Mesh(hairCapGeo, hairMat);
  hairCap.position.set(0, 0.175, -0.015);
  hairCap.rotation.x = -0.28;
  hairCap.castShadow = true;
  headGroup.add(hairCap);

  const hairFringeGeo = getSharedGeometry("avatar_hair_fringe", () => {
    const geo = new THREE.CapsuleGeometry(0.034, 0.13, 4, 8);
    geo.rotateZ(Math.PI / 2);
    geo.scale(1, 0.72, 0.78);
    return geo;
  });
  const hairFringe = new THREE.Mesh(hairFringeGeo, hairMat);
  hairFringe.position.set(0, 0.275, 0.125);
  hairFringe.rotation.x = 0.2;
  headGroup.add(hairFringe);

  if (isGuia) {
    // Stylized sculpted Guía ponytail with branch-colored hair tie
    const ponytailGeo = getSharedGeometry("guia_ponytail", () => {
      const geo = new THREE.CapsuleGeometry(0.068, 0.19, 6, 10);
      return geo;
    });
    const hairTieGeo = getSharedGeometry("guia_hair_tie", () => {
      return new THREE.TorusGeometry(0.048, 0.016, 6, 12);
    });
    const hairTie = new THREE.Mesh(
      hairTieGeo,
      new THREE.MeshStandardMaterial({ color: branchAccentHex, roughness: 0.45 })
    );
    hairTie.position.set(0, 0.18, -0.20);
    headGroup.add(hairTie);

    const ponytail = new THREE.Mesh(ponytailGeo, hairMat);
    ponytail.position.set(0, 0.075, -0.245);
    ponytail.rotation.x = -0.32;
    ponytail.castShadow = true;
    headGroup.add(ponytail);
  }

  // --- HEADGEAR (GORRA / SAFARI / BOINA GUÍA / SOMBRERO SCOUT) ---
  let headgearAccentMat = null;
  if (custom.headgear === "gorra") {
    const capMat = new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(branchAccentHex),
      emissive: clampAlbedoHex(branchAccentHex),
      emissiveIntensity: 0,
      roughness: 0.62,
    });
    headgearAccentMat = capMat;
    const domeGeo = getSharedGeometry("hat_cap_dome", () => {
      return new THREE.SphereGeometry(0.208, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
    });
    const visorGeo = getSharedGeometry("hat_cap_visor", () => {
      const geo = new THREE.CylinderGeometry(0.185, 0.20, 0.026, 14, 1, false, -Math.PI * 0.42, Math.PI * 0.84);
      geo.scale(1.0, 1, 1.38);
      return geo;
    });
    const pinGeo = getSharedGeometry("hat_pin", () => {
      return new THREE.SphereGeometry(0.036, 8, 8);
    });
    const dome = new THREE.Mesh(domeGeo, capMat);
    dome.position.set(0, 0.235, 0);
    dome.castShadow = true;
    const visor = new THREE.Mesh(visorGeo, capMat);
    visor.position.set(0, 0.265, 0.055);
    visor.rotation.x = 0.08;
    const pin = new THREE.Mesh(
      pinGeo,
      new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.6, roughness: 0.3 })
    );
    pin.position.set(0, 0.335, 0.185);
    headGroup.add(dome, visor, pin);
  } else if (custom.headgear === "safari") {
    const safMat = new THREE.MeshStandardMaterial({ color: 0xb79b6b, roughness: 0.82 });
    const brimGeo = getSharedGeometry("hat_safari_brim", () => {
      return new THREE.CylinderGeometry(0.36, 0.38, 0.038, 16);
    });
    const crownGeo = getSharedGeometry("hat_safari_crown", () => {
      return new THREE.CylinderGeometry(0.165, 0.21, 0.17, 16);
    });
    const bandGeo = getSharedGeometry("hat_band", () => {
      return new THREE.CylinderGeometry(0.214, 0.214, 0.04, 16);
    });
    const brim = new THREE.Mesh(brimGeo, safMat);
    brim.position.y = 0.325;
    brim.castShadow = true;
    const crown = new THREE.Mesh(crownGeo, safMat);
    crown.position.y = 0.415;
    crown.castShadow = true;
    const band = new THREE.Mesh(
      bandGeo,
      (headgearAccentMat = new THREE.MeshStandardMaterial({
        color: clampAlbedoHex(branchAccentHex),
        emissive: clampAlbedoHex(branchAccentHex),
        emissiveIntensity: 0,
        roughness: 0.5,
      }))
    );
    band.position.y = 0.355;
    headGroup.add(brim, crown, band);
  } else if (isGuia) {
    // Official Guía Beret (Boina azul + emblema dorado)
    const beretGeo = getSharedGeometry("hat_guia_beret", () => {
      const geo = new THREE.CylinderGeometry(0.245, 0.195, 0.105, 16);
      geo.scale(1.04, 1, 1.0);
      return geo;
    });
    const emblemGeo = getSharedGeometry("hat_guia_emblem", () => {
      return new THREE.SphereGeometry(0.042, 8, 8);
    });
    const beret = new THREE.Mesh(beretGeo, uniformMat);
    beret.position.set(0.025, 0.34, -0.01);
    beret.rotation.z = -0.15;
    beret.castShadow = true;
    headGroup.add(beret);

    const emblem = new THREE.Mesh(
      emblemGeo,
      (headgearAccentMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xfacc15,
        emissiveIntensity: 0,
        metalness: 0.5,
        roughness: 0.3,
      }))
    );
    emblem.position.set(0.02, 0.34, 0.19);
    headGroup.add(emblem);
  } else {
    // Scout classic wide-brim campaign hat (Sombrero Scout)
    const hatMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.85 });
    const brimGeo = getSharedGeometry("hat_scout_brim", () => {
      return new THREE.CylinderGeometry(0.34, 0.34, 0.042, 16);
    });
    const crownGeo = getSharedGeometry("hat_scout_crown", () => {
      return new THREE.CylinderGeometry(0.17, 0.21, 0.19, 16);
    });
    const bandGeo = getSharedGeometry("hat_band", () => {
      return new THREE.CylinderGeometry(0.214, 0.214, 0.04, 16);
    });
    const brim = new THREE.Mesh(brimGeo, hatMat);
    brim.position.y = 0.325;
    brim.castShadow = true;
    const crown = new THREE.Mesh(crownGeo, hatMat);
    crown.position.y = 0.425;
    crown.castShadow = true;
    const hatBandColor = isDirigente ? 0xfbbf24 : officialBlue;
    const hatBand = new THREE.Mesh(
      bandGeo,
      (headgearAccentMat = new THREE.MeshStandardMaterial({
        color: hatBandColor,
        emissive: hatBandColor,
        emissiveIntensity: 0,
        roughness: 0.5,
      }))
    );
    hatBand.position.y = 0.355;
    headGroup.add(brim, crown, hatBand);
  }

  const hatReflectorGeo = getSharedGeometry("hat_reflector_patch", () => {
    return new THREE.BoxGeometry(0.088, 0.024, 0.018);
  });
  // Subtle rear reflective safety patch on hat/cap/beret for low-light third-person silhouette readability
  const hatReflector = new THREE.Mesh(hatReflectorGeo, packReflectorMat);
  hatReflector.position.set(
    0,
    custom.headgear === "gorra" ? 0.295 : 0.352,
    custom.headgear === "gorra" ? -0.205 : -0.214
  );
  headGroup.add(hatReflector);

  // Semitransparent circular contact shadow pinned right above the ground (y = 0.015, depthWrite: false)
  const shadowRes = getContactShadowResources();
  const contactShadow = new THREE.Mesh(shadowRes.geo, shadowRes.mat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  contactShadow.renderOrder = 1;
  g.add(contactShadow);

  // Selection ring underneath (Age of Empires style — gold for Dirigente/Self, sky blue for peers)
  const ringGeo = getSharedGeometry("avatar_selection_ring", () => {
    return new THREE.RingGeometry(0.46, 0.62, 24);
  });
  const ring = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({
      color: isDirigente ? 0xfbbf24 : isSelf ? 0xf59e0b : 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  ring.renderOrder = 2;
  g.add(ring);

  // Optional procedural low-poly Scout Bike attached to player avatar (hidden until mounted)
  let bikeGroup = null;
  if (isSelf) {
    bikeGroup = createScoutBikeMesh();
    bikeGroup.visible = false;
    riderRig.add(bikeGroup);
  }

  g.scale.setScalar(AVATAR_SCALE);
  g.userData = {
    riderRig,
    body,
    upperBody,
    torso,
    headGroup,
    legL,
    legR,
    hipL: legL,
    hipR: legR,
    kneeL,
    kneeR,
    footL: leftLeg.footGroup,
    footR: rightLeg.footGroup,
    armL,
    armR,
    shoulderL: armL,
    shoulderR: armR,
    elbowL,
    elbowR,
    handL,
    handR,
    ring,
    contactShadow,
    bikeGroup,
    scarf,
    scarfBorder,
    avatarType,
    role: isDirigente ? "dirigente" : "joven",
    walkPhase: 0,
    pedalPhase: 0,
    leanSpeed: 0,
    bikeLean: 0,
    bikeTurnRate: 0,
    bikeActive: false,
    bikeSpeed: 0,
    lowLightAccents: {
      packMat,
      packReflectorMat,
      uniformMat,
      headgearAccentMat,
      bikeHeadlampMat: bikeGroup?.userData?.headlampMat || null,
      bikeTailLampMat: bikeGroup?.userData?.tailLampMat || null,
    },
  };
  return g;
}

export function setAvatarTimeOfDay(avatar, mode = "day") {
  const accents = avatar?.userData?.lowLightAccents;
  if (!accents) return;
  const isNight = mode === "night";
  const isDusk = mode === "dusk";

  if (accents.packReflectorMat) {
    accents.packReflectorMat.emissiveIntensity = isNight ? 1.35 : isDusk ? 0.68 : 0;
  }
  if (accents.packMat) {
    accents.packMat.emissiveIntensity = isNight ? 0.20 : isDusk ? 0.10 : 0;
  }
  if (accents.uniformMat) {
    accents.uniformMat.emissiveIntensity = isNight ? 0.16 : isDusk ? 0.07 : 0;
  }
  if (accents.headgearAccentMat) {
    accents.headgearAccentMat.emissiveIntensity = isNight ? 0.52 : isDusk ? 0.25 : 0;
  }
  if (accents.bikeHeadlampMat) {
    accents.bikeHeadlampMat.emissiveIntensity = isNight ? 2.45 : isDusk ? 1.40 : 0.15;
  }
  if (accents.bikeTailLampMat) {
    accents.bikeTailLampMat.emissiveIntensity = isNight ? 2.85 : isDusk ? 1.55 : 0.18;
  }
}

// --- PROCEDURAL LOW-POLY SCOUT BIKE (NO EXTERNAL .GLB) ---
export function createScoutBikeMesh() {
  const bike = new THREE.Group();
  const wheelRadius = 0.28;

  const tireMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x1e293b), roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xcbd5e1), metalness: 0.55, roughness: 0.58 });
  const frameMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x15803d), roughness: 0.60, metalness: 0.22 });
  const darkMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x0f172a), roughness: 0.84 });

  const tireGeo = getSharedGeometry("bike_tire", () => {
    const geo = new THREE.TorusGeometry(wheelRadius, 0.052, 7, 16);
    geo.rotateY(Math.PI / 2);
    return geo;
  });
  const rimGeo = getSharedGeometry("bike_rim", () => {
    const geo = new THREE.TorusGeometry(wheelRadius - 0.055, 0.018, 6, 12);
    geo.rotateY(Math.PI / 2);
    return geo;
  });
  const spokeGeo = getSharedGeometry("bike_spoke", () => {
    return new THREE.BoxGeometry(0.018, (wheelRadius - 0.05) * 2, 0.022);
  });
  const hubGeo = getSharedGeometry("bike_hub", () => {
    const geo = new THREE.CylinderGeometry(0.04, 0.04, 0.12, 8);
    geo.rotateZ(Math.PI / 2);
    return geo;
  });
  const unitTubeGeo = getSharedGeometry("bike_unit_tube", () => {
    return new THREE.CylinderGeometry(1, 1, 1, 7);
  });

  function createWheel() {
    const wheel = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    wheel.add(tire);

    const rim = new THREE.Mesh(rimGeo, rimMat);
    wheel.add(rim);

    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.x = (i * Math.PI) / 3;
      wheel.add(spoke);
    }

    const hub = new THREE.Mesh(hubGeo, darkMat);
    wheel.add(hub);
    return wheel;
  }

  const wheelRear = createWheel();
  wheelRear.position.set(0, wheelRadius, -0.44);
  bike.add(wheelRear);

  const wheelFront = createWheel();
  wheelFront.position.set(0, wheelRadius, 0.44);
  bike.add(wheelFront);

  // Helper to place a frame tube between two 3D points using shared unit cylinder
  function addTube(a, b, radius, mat) {
    const start = new THREE.Vector3(a[0], a[1], a[2]);
    const end = new THREE.Vector3(b[0], b[1], b[2]);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const mesh = new THREE.Mesh(unitTubeGeo, mat);
    mesh.scale.set(radius, len, radius);
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    bike.add(mesh);
    return mesh;
  }

  // Main diamond frame
  const bb = [0, 0.28, -0.05];      // bottom bracket
  const seatTop = [0, 0.64, -0.15]; // seat post clamp
  const headBot = [0, 0.58, 0.29];  // head tube bottom
  const headTop = [0, 0.72, 0.27];  // head tube top

  addTube(bb, seatTop, 0.032, frameMat);       // seat tube
  addTube(seatTop, headTop, 0.03, frameMat);   // top tube
  addTube(bb, headBot, 0.034, frameMat);       // down tube
  addTube(headBot, headTop, 0.032, frameMat);  // head tube

  // Rear stays (left & right)
  addTube([-0.055, 0.28, -0.05], [-0.055, wheelRadius, -0.44], 0.02, frameMat);
  addTube([0.055, 0.28, -0.05], [0.055, wheelRadius, -0.44], 0.02, frameMat);
  addTube([-0.045, 0.60, -0.14], [-0.055, wheelRadius, -0.44], 0.02, frameMat);
  addTube([0.045, 0.60, -0.14], [0.055, wheelRadius, -0.44], 0.02, frameMat);

  // Front fork (left & right)
  addTube([-0.045, 0.62, 0.29], [-0.055, wheelRadius, 0.44], 0.022, frameMat);
  addTube([0.045, 0.62, 0.29], [0.055, wheelRadius, 0.44], 0.022, frameMat);

  // Stem & Handlebars
  addTube(headTop, [0, 0.80, 0.25], 0.024, rimMat);
  const handlebarGeo = getSharedGeometry("bike_handlebar", () => {
    const geo = new THREE.CylinderGeometry(0.022, 0.022, 0.56, 8);
    geo.rotateZ(Math.PI / 2);
    return geo;
  });
  const handlebar = new THREE.Mesh(handlebarGeo, rimMat);
  handlebar.position.set(0, 0.80, 0.25);
  bike.add(handlebar);

  const gripGeo = getSharedGeometry("bike_grip", () => {
    const geo = new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8);
    geo.rotateZ(Math.PI / 2);
    return geo;
  });
  const gripL = new THREE.Mesh(gripGeo, darkMat);
  gripL.position.set(-0.24, 0.80, 0.25);
  const gripR = new THREE.Mesh(gripGeo, darkMat);
  gripR.position.set(0.24, 0.80, 0.25);
  bike.add(gripL, gripR);

  // Compact white front headlamp + red rear taillight (emissive boosted in dusk/night)
  const headlampMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    emissive: 0xfff8e7,
    emissiveIntensity: 0.15,
    roughness: 0.32,
    metalness: 0.15,
  });
  const tailLampMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0xef4444),
    emissive: 0xff2222,
    emissiveIntensity: 0.18,
    roughness: 0.30,
    metalness: 0.12,
  });
  const lampGeo = getSharedGeometry("bike_lamp", () => {
    return new THREE.SphereGeometry(0.042, 8, 8);
  });
  const lamp = new THREE.Mesh(lampGeo, headlampMat);
  lamp.position.set(0, 0.74, 0.32);
  bike.add(lamp);

  const tailLampGeo = getSharedGeometry("bike_taillamp", () => {
    return new THREE.BoxGeometry(0.064, 0.036, 0.032);
  });
  const tailLamp = new THREE.Mesh(tailLampGeo, tailLampMat);
  tailLamp.position.set(0, 0.67, -0.255);
  bike.add(tailLamp);

  // Saddle & post
  addTube(seatTop, [0, 0.70, -0.16], 0.022, rimMat);
  const saddleGeo = getSharedGeometry("bike_saddle", () => {
    const geo = new THREE.CapsuleGeometry(0.055, 0.13, 4, 8);
    geo.rotateX(Math.PI / 2);
    geo.scale(1.35, 0.52, 1.0);
    return geo;
  });
  const saddle = new THREE.Mesh(saddleGeo, darkMat);
  saddle.position.set(0, 0.72, -0.17);
  saddle.castShadow = true;
  bike.add(saddle);

  // Crankset / chainring accent
  const crankGeo = getSharedGeometry("bike_crank", () => {
    const geo = new THREE.CylinderGeometry(0.075, 0.075, 0.04, 10);
    geo.rotateZ(Math.PI / 2);
    return geo;
  });
  const crank = new THREE.Mesh(crankGeo, darkMat);
  crank.position.set(0.04, 0.28, -0.05);
  bike.add(crank);

  bike.userData = {
    wheelFront,
    wheelRear,
    wheelRadius,
    handlebar,
    lamp,
    tailLamp,
    headlampMat,
    tailLampMat,
    saddle,
  };
  return bike;
}

export function rebuildPlayerAvatar({
  playerGroup,
  currentAvatarMesh = null,
  session,
  state,
  branchColors = {},
}) {
  if (currentAvatarMesh && playerGroup) {
    playerGroup.remove(currentAvatarMesh);
  }
  const scarfColors = getGroupScarfColors(state);
  const collectedCount = Array.isArray(state?.collectedSecrets) ? state.collectedSecrets.length : 0;
  const badgeCount =
    (Array.isArray(state?.completedZones) ? state.completedZones.length : 0) +
    (Array.isArray(state?.completedLandmarks) ? state.completedLandmarks.length : 0);
  const avatarCustom = normalizeAvatarCustomization(
    session?.avatarCustom,
    collectedCount,
    badgeCount
  );
  const avatarMesh = createScoutAvatar(branchColors[session.branch], true, {
    avatarType: session.avatarType || "scout",
    role: session.role || "joven",
    scarfPrimary: scarfColors.primary,
    scarfBorder: scarfColors.border,
    avatarCustom,
    badgeCount,
  });
  if (playerGroup) {
    playerGroup.add(avatarMesh);
  }
  return {
    avatarMesh,
    scarfMesh: avatarMesh.userData.scarf,
    scarfBorderMesh: avatarMesh.userData.scarfBorder,
  };
}

export function animateScoutAvatar(avatar, isMoving, isSprinting, dt, elapsed) {
  if (!avatar || !avatar.userData) return;
  const {
    riderRig,
    body,
    upperBody,
    headGroup,
    legL,
    legR,
    kneeL,
    kneeR,
    armL,
    armR,
    elbowL,
    elbowR,
    ring,
    contactShadow,
    bikeGroup,
  } = avatar.userData;
  const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.08);
  const isBiking = Boolean(avatar.userData.bikeActive && bikeGroup);
  const MAX_BIKE_BANK = 0.2;

  if (bikeGroup) {
    bikeGroup.visible = isBiking;
  }

  // Smooth velocity ratio for subtle forward torso lean (proportional to jog/sprint/bike speed)
  const rawSpeedRatio =
    typeof avatar.userData.speedRatio === "number"
      ? avatar.userData.speedRatio
      : isMoving
        ? isSprinting
          ? 1.0
          : 0.48
        : 0;
  const leanAlpha = 1 - Math.exp(-12.5 * safeDt);
  avatar.userData.leanSpeed = THREE.MathUtils.lerp(
    avatar.userData.leanSpeed || 0,
    THREE.MathUtils.clamp(rawSpeedRatio, 0, 1.15),
    leanAlpha
  );

  const settleAlpha = 1 - Math.exp(-14.0 * safeDt);
  let targetBikeBank = 0;

  if (isBiking) {
    const bikeSpeed =
      typeof avatar.userData.bikeSpeed === "number"
        ? avatar.userData.bikeSpeed
        : isMoving
          ? 1.2
          : 0;
    const { wheelFront, wheelRear, wheelRadius = 0.28 } = bikeGroup.userData || {};

    // Seat rider cleanly over saddle (-Z) and splay thighs slightly to clear frame
    body.position.z = THREE.MathUtils.lerp(body.position.z, -0.14, settleAlpha);
    legL.rotation.z = THREE.MathUtils.lerp(legL.rotation.z, -0.075, settleAlpha);
    legR.rotation.z = THREE.MathUtils.lerp(legR.rotation.z, 0.075, settleAlpha);

    if (bikeSpeed > 0.015) {
      const wheelSpin = (bikeSpeed / AVATAR_SCALE / wheelRadius) * safeDt;
      if (wheelFront) wheelFront.rotation.x += wheelSpin;
      if (wheelRear) wheelRear.rotation.x += wheelSpin;
      avatar.userData.pedalPhase = (avatar.userData.pedalPhase || 0) + safeDt * (5.2 + bikeSpeed * 4.2);
      const pp = avatar.userData.pedalPhase;
      const liftL = Math.sin(pp);
      const liftR = -liftL;

      // Synchronized hip + knee pedaling kinematics (no frame clipping)
      legL.rotation.x = THREE.MathUtils.lerp(legL.rotation.x, -0.62 - liftL * 0.40, settleAlpha);
      legR.rotation.x = THREE.MathUtils.lerp(legR.rotation.x, -0.62 - liftR * 0.40, settleAlpha);
      if (kneeL) {
        kneeL.rotation.x = THREE.MathUtils.lerp(kneeL.rotation.x, 0.78 + liftL * 0.44, settleAlpha);
      }
      if (kneeR) {
        kneeR.rotation.x = THREE.MathUtils.lerp(kneeR.rotation.x, 0.78 + liftR * 0.44, settleAlpha);
      }
      body.position.y = 0.24 + Math.abs(liftL) * 0.022;

      const rawTurnRate =
        typeof avatar.userData.bikeTurnRate === "number" ? avatar.userData.bikeTurnRate : 0;
      const speedFactor = THREE.MathUtils.clamp(bikeSpeed / 0.65, 0, 1);
      // Roll cyclist + bike together around the longitudinal +Z axis (+turnRate = left turn -> negative Z roll)
      targetBikeBank = THREE.MathUtils.clamp(-rawTurnRate * 0.11 * speedFactor, -MAX_BIKE_BANK, MAX_BIKE_BANK);
    } else {
      legL.rotation.x = THREE.MathUtils.lerp(legL.rotation.x, -0.52, settleAlpha);
      legR.rotation.x = THREE.MathUtils.lerp(legR.rotation.x, -0.22, settleAlpha);
      if (kneeL) kneeL.rotation.x = THREE.MathUtils.lerp(kneeL.rotation.x, 0.62, settleAlpha);
      if (kneeR) kneeR.rotation.x = THREE.MathUtils.lerp(kneeR.rotation.x, 0.26, settleAlpha);
      body.position.y = 0.24 + Math.sin(elapsed * 2.0) * 0.008;
    }

    // Extended arms + flexed elbows gripping the handlebars (+Z)
    armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, -0.92, settleAlpha);
    armR.rotation.x = THREE.MathUtils.lerp(armR.rotation.x, -0.92, settleAlpha);
    armL.rotation.z = THREE.MathUtils.lerp(armL.rotation.z, -0.05, settleAlpha);
    armR.rotation.z = THREE.MathUtils.lerp(armR.rotation.z, 0.05, settleAlpha);
    if (elbowL) elbowL.rotation.x = THREE.MathUtils.lerp(elbowL.rotation.x, -0.34, settleAlpha);
    if (elbowR) elbowR.rotation.x = THREE.MathUtils.lerp(elbowR.rotation.x, -0.34, settleAlpha);

    if (upperBody) {
      upperBody.rotation.x = THREE.MathUtils.lerp(
        upperBody.rotation.x,
        0.30 + avatar.userData.leanSpeed * 0.12,
        settleAlpha
      );
      upperBody.rotation.y = THREE.MathUtils.lerp(upperBody.rotation.y, 0, settleAlpha);
      upperBody.scale.y = THREE.MathUtils.lerp(upperBody.scale.y, 1, settleAlpha);
    }
    if (headGroup) {
      headGroup.rotation.x = THREE.MathUtils.lerp(headGroup.rotation.x, -0.20, settleAlpha);
      headGroup.rotation.y = THREE.MathUtils.lerp(headGroup.rotation.y, 0, settleAlpha);
    }
  } else if (isMoving) {
    const strideFreq = isSprinting ? 9.6 : 5.6;
    const strideAmp = isSprinting ? 0.68 : 0.46;
    avatar.userData.walkPhase += safeDt * strideFreq;
    const p = avatar.userData.walkPhase;
    const sinL = Math.sin(p);
    const sinR = -sinL;
    const swingL = Math.max(0, -Math.cos(p));
    const swingR = Math.max(0, Math.cos(p));

    body.position.z = THREE.MathUtils.lerp(body.position.z, 0, settleAlpha);
    legL.rotation.z = THREE.MathUtils.lerp(legL.rotation.z, 0, settleAlpha);
    legR.rotation.z = THREE.MathUtils.lerp(legR.rotation.z, 0, settleAlpha);

    // Fluid stride with real knee flexion during swing phase
    legL.rotation.x = sinL * strideAmp;
    legR.rotation.x = sinR * strideAmp;
    const kneeBase = isSprinting ? 0.14 : 0.06;
    const kneeAmp = isSprinting ? 1.02 : 0.58;
    if (kneeL) kneeL.rotation.x = kneeBase + swingL * kneeAmp;
    if (kneeR) kneeR.rotation.x = kneeBase + swingR * kneeAmp;

    // Athletic arm swing with natural elbow bend (bends deeper on forward swing & sprint)
    armL.rotation.x = -sinL * strideAmp * 0.78;
    armR.rotation.x = -sinR * strideAmp * 0.78;
    armL.rotation.z = THREE.MathUtils.lerp(armL.rotation.z, -0.06, settleAlpha);
    armR.rotation.z = THREE.MathUtils.lerp(armR.rotation.z, 0.06, settleAlpha);
    const elbowBase = isSprinting ? -0.66 : -0.24;
    const elbowSwing = isSprinting ? 0.40 : 0.22;
    if (elbowL) elbowL.rotation.x = elbowBase - Math.max(0, sinL) * elbowSwing;
    if (elbowR) elbowR.rotation.x = elbowBase - Math.max(0, sinR) * elbowSwing;

    body.position.y = Math.abs(sinL) * (isSprinting ? 0.046 : 0.032);
    if (upperBody) {
      // Subtle forward lean proportional to velocity when trotting/running (+X tilts +Y forward along +Z)
      upperBody.rotation.x = avatar.userData.leanSpeed * (isSprinting ? 0.20 : 0.16);
      upperBody.rotation.y = sinL * (isSprinting ? 0.095 : 0.052);
      upperBody.scale.y = THREE.MathUtils.lerp(upperBody.scale.y, 1, settleAlpha);
    }
    if (headGroup) {
      headGroup.rotation.x = THREE.MathUtils.lerp(
        headGroup.rotation.x,
        -avatar.userData.leanSpeed * 0.08,
        settleAlpha
      );
      headGroup.rotation.y = THREE.MathUtils.lerp(headGroup.rotation.y, 0, settleAlpha);
    }
  } else {
    // Alive Idle: subtle breathing in torso, shoulders, elbows, and relaxed knees
    const idleAlpha = 1 - Math.exp(-13.0 * safeDt);
    const breath = Math.sin(elapsed * 2.2);

    body.position.z = THREE.MathUtils.lerp(body.position.z, 0, idleAlpha);
    body.position.y = THREE.MathUtils.lerp(body.position.y, breath * 0.015, idleAlpha);

    legL.rotation.x = THREE.MathUtils.lerp(legL.rotation.x, 0, idleAlpha);
    legR.rotation.x = THREE.MathUtils.lerp(legR.rotation.x, 0, idleAlpha);
    legL.rotation.z = THREE.MathUtils.lerp(legL.rotation.z, 0, idleAlpha);
    legR.rotation.z = THREE.MathUtils.lerp(legR.rotation.z, 0, idleAlpha);
    if (kneeL) kneeL.rotation.x = THREE.MathUtils.lerp(kneeL.rotation.x, 0.04, idleAlpha);
    if (kneeR) kneeR.rotation.x = THREE.MathUtils.lerp(kneeR.rotation.x, 0.04, idleAlpha);

    armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, 0, idleAlpha);
    armR.rotation.x = THREE.MathUtils.lerp(armR.rotation.x, 0, idleAlpha);
    armL.rotation.z = THREE.MathUtils.lerp(armL.rotation.z, -0.075 - breath * 0.022, idleAlpha);
    armR.rotation.z = THREE.MathUtils.lerp(armR.rotation.z, 0.075 + breath * 0.022, idleAlpha);
    if (elbowL) elbowL.rotation.x = THREE.MathUtils.lerp(elbowL.rotation.x, -0.14 - breath * 0.03, idleAlpha);
    if (elbowR) elbowR.rotation.x = THREE.MathUtils.lerp(elbowR.rotation.x, -0.14 - breath * 0.03, idleAlpha);

    if (upperBody) {
      upperBody.rotation.x = avatar.userData.leanSpeed * 0.16 + breath * 0.014;
      upperBody.rotation.y = THREE.MathUtils.lerp(upperBody.rotation.y, 0, idleAlpha);
      upperBody.scale.y = 1 + breath * 0.014;
    }
    if (headGroup) {
      headGroup.rotation.x = THREE.MathUtils.lerp(headGroup.rotation.x, -breath * 0.012, idleAlpha);
      headGroup.rotation.y = THREE.MathUtils.lerp(
        headGroup.rotation.y,
        Math.sin(elapsed * 0.85) * 0.045,
        idleAlpha
      );
    }
  }

  // Smooth unified cyclist+bike roll banking (always settles cleanly to 0 at rest or on foot)
  const bankAlpha = 1 - Math.exp(-10.0 * safeDt);
  let nextBank = THREE.MathUtils.lerp(avatar.userData.bikeLean || 0, targetBikeBank, bankAlpha);
  if (targetBikeBank === 0 && Math.abs(nextBank) < 1e-4) {
    nextBank = 0;
  }
  avatar.userData.bikeLean = nextBank;
  if (riderRig) {
    riderRig.rotation.z = nextBank;
  }

  if (contactShadow) {
    const shadowScale = isBiking ? 1.18 : 1 - Math.min(0.11, Math.max(0, body.position.y) * 0.85);
    contactShadow.scale.set(shadowScale, shadowScale, 1);
  }

  if (ring) {
    const pulse = 1 + Math.sin(elapsed * 3.2) * 0.05;
    ring.scale.set(pulse, pulse, 1);
  }
}

// Click-to-move destination indicator
export function createDestRing(scene = null) {
  const destRingGeo = getSharedGeometry("dest_ring", () => {
    return new THREE.RingGeometry(0.055, 0.105, 24);
  });
  const destRing = new THREE.Mesh(
    destRingGeo,
    new THREE.MeshBasicMaterial({
      color: 0x34d399,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  destRing.rotation.x = -Math.PI / 2;
  destRing.renderOrder = 4;
  destRing.visible = false;
  if (scene) {
    scene.add(destRing);
  }
  return destRing;
}
