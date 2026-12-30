import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import {
  LOS_DORADOS_SOLID_COLLIDERS,
  PARQUE_BAMBOO_ACCESS_POINT,
  PARQUE_BAMBOO_CENTER,
  PARQUE_LOS_DORADOS_CENTER,
  RUTA_207_HALF_WIDTH,
  SALON_COMUNAL_LOS_DORADOS_CENTER,
  SE_PLAZA_LOOP_POLYLINE,
  TIRIBI_CORRIDOR_ACCESS_POINTS,
  createSeededRng,
  getDiag66CenterX,
  getDiag66ElevationOffset,
  getPolylineDistance,
  getRuta207SectorCenterX,
} from "./geometry.js";
import {
  WORLD_PALETTE,
  clampAlbedoHex,
  createContactPlinth,
  getUnifiedAccentMat,
  getUnifiedGlassMat,
  getUnifiedRoadMat,
  getUnifiedRoofMat,
  getUnifiedWallMat,
} from "./artDirection.js";
import {
  buildNativeTreeParts,
  computeTreeTrunkRadius,
  createFlaredTrunkGeometry,
  createOrganicCanopyGeometry,
  createPalmFrondGeometry,
  createUmbrellaCanopyGeometry,
  getLeafClusterMaps,
  registerFloraGlbSwap,
  registerTreeCollider,
  resolveTreeSpeciesToGlb,
} from "./costaRicanFlora.js";
import { getBarkMaps } from "./proceduralTextures.js";
import { getStripedAwningTexture, getWindowGlassTexture } from "./neighborhood.js";

// =========================================================================
// SOUTH PHASE 4 — LOS DORADOS & SOUTHEAST INFILL
// Isolated, modular district built strictly from geometry.js colliders and
// artDirection.js clamped matte materials. Zero edits to Phase 3 landmarks.
// Sized to authentic Barrio El Bosque / Av. 17 Street View proportions.
// =========================================================================

function hexToCss(hex) {
  return `#${clampAlbedoHex(hex).toString(16).padStart(6, "0")}`;
}

function createSalonComunalSignTexture() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext && c.getContext("2d");
  if (!ctx) return null;

  // Authentic blue-and-white metal signboard seen at Av. 17 entrance (Street View)
  ctx.fillStyle = hexToCss(0xded8ce);
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.strokeStyle = hexToCss(0x1f4987);
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, c.width - 20, c.height - 20);

  ctx.fillStyle = hexToCss(0x1f4987);
  ctx.fillRect(10, 10, c.width - 20, 74);

  ctx.fillStyle = hexToCss(0xded8ce);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 22px system-ui, sans-serif";
  ctx.fillText("ASOCIACIÓN DE DESARROLLO INTEGRAL", c.width * 0.5, 34);
  ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillText("RESIDENCIAL LOS DORADOS", c.width * 0.5, 62);

  ctx.fillStyle = hexToCss(0x1a3a6b);
  ctx.font = "900 50px system-ui, sans-serif";
  ctx.fillText("SALÓN COMUNAL", c.width * 0.5, 138);

  ctx.font = "800 38px system-ui, sans-serif";
  ctx.fillStyle = hexToCss(0x27518e);
  ctx.fillText("LOS DORADOS", c.width * 0.5, 198);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createConcreteBlockTexture() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext && c.getContext("2d");
  if (!ctx) return null;

  // Exposed painted cream-sand concrete blocks matching the Salón Comunal vestibule
  ctx.fillStyle = hexToCss(0xd7c998);
  ctx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const cols = 4;
  const rh = 256 / rows;
  const cw = 256 / cols;
  ctx.strokeStyle = hexToCss(0xafa073);
  ctx.lineWidth = 4;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
    const offset = r % 2 === 0 ? 0 : cw * 0.5;
    for (let col = -1; col <= cols; col++) {
      const x = col * cw + offset;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + rh);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1.5);
  return tex;
}

function stampObbIntoGrid(obstacleGrid, worldToNavGrid, box, pad = 0.025) {
  if (!obstacleGrid || !worldToNavGrid) return;
  const hw = box.halfW + pad;
  const hd = box.halfD + pad;
  const rotY = box.rotY || 0;
  const cR = Math.cos(rotY);
  const sR = Math.sin(rotY);
  const step = 0.065;
  for (let lx = -hw; lx <= hw + 1e-4; lx += step) {
    for (let lz = -hd; lz <= hd + 1e-4; lz += step) {
      const wx = box.x + lx * cR + lz * sR;
      const wz = box.z - lx * sR + lz * cR;
      const { gx, gz } = worldToNavGrid(wx, wz);
      if (gx >= 0 && gx < NAV_RES && gz >= 0 && gz < NAV_RES) {
        obstacleGrid[gz * NAV_RES + gx] = 1;
      }
    }
  }
}

export function buildLosDoradosDistrictGroup({
  sidewalkY = 1.136,
  getWalkableGroundY = null,
  nav = null,
} = {}) {
  const group = new THREE.Group();
  group.name = "losDoradosDistrict";

  const navData = nav && typeof nav.getNavData === "function" ? nav.getNavData() : null;
  const obstacleGrid = navData && navData.obstacleGrid ? navData.obstacleGrid : null;
  const worldToNavGrid = nav && typeof nav.worldToNavGrid === "function" ? nav.worldToNavGrid : null;

  const sampleGround = (x, z) => {
    const diagGround = sidewalkY + getDiag66ElevationOffset(x, z);
    if (typeof getWalkableGroundY === "function") {
      return Math.max(getWalkableGroundY(x, z), diagGround);
    }
    return diagGround;
  };

  // Shared geometries & artDirection.js clamped matte materials
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);

  const wallKeys = ["cream", "sand", "ochre", "peach", "mint", "sky", "stone"];
  const roofKeys = ["terracotta", "brick", "zinc", "brown", "olive", "graphite"];
  const diag66WallKeys = ["cream", "sand", "ochre", "peach", "mint", "stone"];
  const diag66RoofKeys = ["terracotta", "brick", "zinc", "olive", "brown"];
  const doorMat = getUnifiedRoofMat("brown");
  const darkMetalMat = getUnifiedRoofMat("graphite", { metalness: 0.14 });
  const darkPlinthMat = getUnifiedWallMat(WORLD_PALETTE.plinths.darkConcrete);
  const fasciaMat = getUnifiedWallMat("cream");
  const stripedAwningTex = getStripedAwningTexture();
  const awningMats = [
    WORLD_PALETTE.commercialAccents.papaGreen,
    WORLD_PALETTE.commercialAccents.acuarioBlue,
    WORLD_PALETTE.commercialAccents.awningOrange,
    WORLD_PALETTE.commercialAccents.periRed,
  ].map((hex) =>
    stripedAwningTex
      ? new THREE.MeshStandardMaterial({
          color: clampAlbedoHex(hex),
          map: stripedAwningTex,
          roughness: 0.72,
          metalness: 0.02,
        })
      : getUnifiedAccentMat(hex)
  );
  const concreteMat = getUnifiedRoadMat("sidewalk");
  const curbMat = getUnifiedRoadMat("curb");
  const grassMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.nature.grassLight),
    roughness: 0.94,
    metalness: 0.0,
  });
  const parkAccentRedMat = getUnifiedAccentMat(clampAlbedoHex(0xb04133));
  const parkSlideBlueMat = getUnifiedAccentMat(clampAlbedoHex(0x3674ad));
  const fencePostMat = getUnifiedRoofMat("zinc", { metalness: 0.14 });
  const fenceMeshMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0x8e969e),
    roughness: 0.80,
    metalness: 0.15,
    transparent: true,
    opacity: 0.44,
    side: THREE.DoubleSide,
  });

  // Authentic Street View palette for Salón Comunal Los Dorados
  const salonWallMat = getUnifiedWallMat(clampAlbedoHex(0xd8c98e));
  const salonBayShadowMat = getUnifiedWallMat(clampAlbedoHex(0xcab97c));
  const blockTex = createConcreteBlockTexture();
  const salonBlockMat = new THREE.MeshStandardMaterial({
    color: blockTex ? 0xffffff : clampAlbedoHex(0xd7c998),
    map: blockTex || null,
    roughness: 0.93,
    metalness: 0.0,
  });
  const salonRoofMat = getUnifiedRoofMat(clampAlbedoHex(0xaa382c));
  const canopyMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0xc2ccd1),
    roughness: 0.46,
    metalness: 0.08,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });
  const posterBlueMat = getUnifiedAccentMat(clampAlbedoHex(0x2f6096));
  const posterPinkMat = getUnifiedAccentMat(clampAlbedoHex(0xb05a7a));
  const windowGlassTex = getWindowGlassTexture();
  const glassMat = windowGlassTex
    ? new THREE.MeshStandardMaterial({
        color: clampAlbedoHex(WORLD_PALETTE.glass.day),
        map: windowGlassTex,
        roughness: 0.20,
        metalness: 0.30,
        envMapIntensity: 0.82,
      })
    : getUnifiedGlassMat("day");
  const barkMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.nature.bark),
    roughness: 0.94,
    metalness: 0.0,
  });
  const foliageMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.nature.foliage),
    roughness: 0.90,
    metalness: 0.0,
  });

  // -----------------------------------------------------------------------
  // 1) SALÓN COMUNAL LOS DORADOS (red rectangle — matches Av. 17 Street View)
  // -----------------------------------------------------------------------
  const salonBox = LOS_DORADOS_SOLID_COLLIDERS.find((b) => b.id === "salon_comunal_los_dorados");
  if (salonBox) {
    const salon = new THREE.Group();
    salon.name = "salonComunalLosDorados";
    salon.userData.levels = 1;
    salon.position.set(salonBox.x, sampleGround(salonBox.x, salonBox.z), salonBox.z);
    salon.rotation.y = salonBox.rotY || 0;

    const w = salonBox.halfW * 2; // 1.60 (enlarged community hall)
    const d = salonBox.halfD * 2; // 0.54
    const h = 0.50;               // Full 1-level Costa Rican community hall scale (matches neighborhood!)

    salon.add(createContactPlinth(w + 0.05, d + 0.05, 0.032));

    // Clean concrete front apron/porch connecting the east entrance to the Av. 17 sidewalk
    const entranceApron = new THREE.Mesh(unitBox, concreteMat);
    entranceApron.name = "salonEntranceApron";
    entranceApron.scale.set(0.56, 0.018, 0.54);
    entranceApron.position.set(w * 0.56, 0.008, d * 0.28);
    entranceApron.receiveShadow = true;
    salon.add(entranceApron);

    // Main long cream-yellow stucco hall (west 76% of length)
    const hallW = w * 0.76;
    const hallX = -w * 0.12;
    const body = new THREE.Mesh(unitBox, salonWallMat);
    body.name = "salonMainBody";
    body.scale.set(hallW, h, d);
    body.position.set(hallX, h * 0.5 + 0.015, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    salon.add(body);

    // 6 recessed bays + vertical cream pilasters + top horizontal beam (exact Street View look!)
    const bayCount = 6;
    for (let i = 0; i <= bayCount; i++) {
      const px = hallX - hallW * 0.5 + hallW * (i / bayCount);
      const pilaster = new THREE.Mesh(unitBox, fasciaMat);
      pilaster.scale.set(0.036, h, 0.032);
      pilaster.position.set(px, h * 0.5 + 0.015, d * 0.5 + 0.010);
      pilaster.castShadow = true;
      salon.add(pilaster);
    }
    for (let i = 0; i < bayCount; i++) {
      const bx = hallX - hallW * 0.5 + hallW * ((i + 0.5) / bayCount);
      const panel = new THREE.Mesh(unitBox, salonBayShadowMat);
      panel.scale.set(hallW / bayCount - 0.038, h * 0.86, 0.012);
      panel.position.set(bx, h * 0.45 + 0.015, d * 0.5 + 0.004);
      salon.add(panel);
    }
    const headerBeam = new THREE.Mesh(unitBox, fasciaMat);
    headerBeam.scale.set(hallW + 0.04, 0.038, 0.038);
    headerBeam.position.set(hallX, h - 0.005, d * 0.5 + 0.012);
    salon.add(headerBeam);

    // East-end exposed concrete block masonry vestibule + barred window + flyers
    const vestW = w * 0.26;
    const vestX = w * 0.37;
    const vestibule = new THREE.Mesh(unitBox, salonBlockMat);
    vestibule.name = "salonVestibule";
    vestibule.scale.set(vestW, h * 0.96, d * 0.92);
    vestibule.position.set(vestX, h * 0.48 + 0.015, d * 0.04);
    vestibule.castShadow = true;
    vestibule.receiveShadow = true;
    salon.add(vestibule);

    // Barred window on vestibule street wall
    const winX = vestX - vestW * 0.14;
    const sideWin = new THREE.Mesh(unitBox, glassMat);
    sideWin.scale.set(0.14, 0.125, 0.018);
    sideWin.position.set(winX, h * 0.55, d * 0.505);
    salon.add(sideWin);
    for (let b = -2; b <= 2; b++) {
      const bar = new THREE.Mesh(unitBox, darkMetalMat);
      bar.scale.set(0.008, 0.13, 0.022);
      bar.position.set(winX + b * 0.028, h * 0.55, d * 0.51);
      salon.add(bar);
    }
    for (const hbar of [-0.035, 0.035]) {
      const bar = new THREE.Mesh(unitBox, darkMetalMat);
      bar.scale.set(0.145, 0.008, 0.022);
      bar.position.set(winX, h * 0.55 + hbar, d * 0.51);
      salon.add(bar);
    }

    // Small community flyers/posters on vestibule & fence (subtle Street View detail)
    const poster1 = new THREE.Mesh(unitBox, posterPinkMat);
    poster1.scale.set(0.11, 0.085, 0.010);
    poster1.position.set(w * 0.52, 0.19, d * 0.54);
    salon.add(poster1);
    const poster2 = new THREE.Mesh(unitBox, posterBlueMat);
    poster2.scale.set(0.10, 0.075, 0.010);
    poster2.position.set(w * 0.65, 0.19, d * 0.54);
    salon.add(poster2);

    // East-end entrance door & white gable parapet with curved polycarbonate awning
    const porchDoor = new THREE.Mesh(unitBox, doorMat);
    porchDoor.scale.set(0.11, 0.24, 0.020);
    porchDoor.position.set(w * 0.505, 0.13, d * 0.22);
    porchDoor.rotation.y = Math.PI * 0.5;
    salon.add(porchDoor);

    // White gable triangle end-cap over the east porch
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-d * 0.52, 0);
    gableShape.lineTo(d * 0.52, 0);
    gableShape.lineTo(0, 0.125);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.035, bevelEnabled: false });
    const gableMesh = new THREE.Mesh(gableGeo, fasciaMat);
    gableMesh.rotation.y = Math.PI * 0.5;
    gableMesh.position.set(w * 0.49, h + 0.01, 0);
    salon.add(gableMesh);

    const awning = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 0.34, 14, 1, false, 0, Math.PI),
      canopyMat
    );
    awning.rotation.z = Math.PI * 0.5;
    awning.rotation.y = Math.PI * 0.5;
    awning.position.set(w * 0.52, h * 0.72, d * 0.26);
    awning.castShadow = true;
    salon.add(awning);

    // Bright red/crimson corrugated gable roof overhanging the sidewalk with white fascia
    const roofLen = w + 0.14;
    const roofSlopeL = new THREE.Mesh(unitBox, salonRoofMat);
    roofSlopeL.name = "salonRoofFront";
    roofSlopeL.scale.set(roofLen, 0.032, d * 0.68);
    roofSlopeL.position.set(0, h + 0.068, d * 0.26);
    roofSlopeL.rotation.x = 0.24;
    roofSlopeL.castShadow = true;
    roofSlopeL.receiveShadow = true;
    salon.add(roofSlopeL);

    const roofSlopeR = new THREE.Mesh(unitBox, salonRoofMat);
    roofSlopeR.name = "salonRoofBack";
    roofSlopeR.scale.set(roofLen, 0.032, d * 0.68);
    roofSlopeR.position.set(0, h + 0.068, -d * 0.26);
    roofSlopeR.rotation.x = -0.24;
    roofSlopeR.castShadow = true;
    roofSlopeR.receiveShadow = true;
    salon.add(roofSlopeR);

    const ridgeCap = new THREE.Mesh(unitBox, salonRoofMat);
    ridgeCap.scale.set(roofLen + 0.01, 0.028, 0.055);
    ridgeCap.position.set(0, h + 0.132, 0);
    salon.add(ridgeCap);

    const fasciaFront = new THREE.Mesh(unitBox, fasciaMat);
    fasciaFront.scale.set(roofLen, 0.036, 0.022);
    fasciaFront.position.set(0, h + 0.016, d * 0.59);
    salon.add(fasciaFront);

    // Prominent blue-and-white sign at the east entrance (unobstructed; NO roof sign)
    const signTex = createSalonComunalSignTexture();
    const signMat = getUnifiedAccentMat(clampAlbedoHex(0x1f4987), {
      map: signTex || undefined,
      roughness: 0.72,
    });
    const signBoard = new THREE.Mesh(unitBox, signMat);
    signBoard.name = "salonComunalSign";
    signBoard.scale.set(0.46, 0.23, 0.028);
    signBoard.position.set(w * 0.58, 0.29, d * 0.58);
    signBoard.castShadow = true;
    salon.add(signBoard);

    for (const sx of [-0.18, 0.18]) {
      const post = new THREE.Mesh(unitCyl, fencePostMat);
      post.scale.set(0.020, 0.38, 0.020);
      post.position.set(w * 0.58 + sx, 0.19, d * 0.58);
      salon.add(post);
    }

    stampObbIntoGrid(obstacleGrid, worldToNavGrid, salonBox, 0.02);
    group.add(salon);
  }

  // -----------------------------------------------------------------------
  // 2) PARQUE LOS DORADOS (yellow box — 100% walkable West Biological Corridor Access)
  // -----------------------------------------------------------------------
  const parkGroup = new THREE.Group();
  parkGroup.name = "parqueLosDorados";
  const parkY = sampleGround(PARQUE_LOS_DORADOS_CENTER.x, PARQUE_LOS_DORADOS_CENTER.z);
  parkGroup.position.set(PARQUE_LOS_DORADOS_CENTER.x, parkY, PARQUE_LOS_DORADOS_CENTER.z);

  const parkW = 1.24;
  const parkD = 0.92;
  // Lawn is rendered flush at sidewalkY by terrainLoader (removed redundant raised green slab)

  // Pedestrian concrete walkway linking Av. 17 sidewalk toward Acceso 1 (west corridor point), flush with sidewalkY
  const pathMain = new THREE.Mesh(unitBox, concreteMat);
  pathMain.scale.set(0.24, 0.003, parkD * 0.92);
  pathMain.position.set(0.18, 0.0015, -0.02);
  pathMain.receiveShadow = true;
  parkGroup.add(pathMain);

  const westAccess = TIRIBI_CORRIDOR_ACCESS_POINTS[0];
  const accessLink = new THREE.Mesh(unitBox, concreteMat);
  accessLink.scale.set(0.28, 0.003, 0.20);
  accessLink.position.set(
    westAccess.x - PARQUE_LOS_DORADOS_CENTER.x - 0.08,
    0.0015,
    westAccess.z - PARQUE_LOS_DORADOS_CENTER.z
  );
  accessLink.receiveShadow = true;
  parkGroup.add(accessLink);

  // Low red concrete planter border edge (matching Street View right side of park)
  const redEdge = new THREE.Mesh(unitBox, parkAccentRedMat);
  redEdge.scale.set(0.46, 0.085, 0.05);
  redEdge.position.set(0.28, 0.042, 0.34);
  redEdge.castShadow = true;
  redEdge.receiveShadow = true;
  parkGroup.add(redEdge);

  // Chain-link fence (malla ciclón) framing the street edge, leaving wide open central access (visual only)
  for (const [fxCenter, spanW] of [[-0.42, 0.36], [0.42, 0.32]]) {
    const fenceSpan = new THREE.Mesh(unitBox, fenceMeshMat);
    fenceSpan.scale.set(spanW, 0.24, 0.008);
    fenceSpan.position.set(fxCenter, 0.125, parkD * 0.48);
    parkGroup.add(fenceSpan);
    for (const side of [-0.5, 0, 0.5]) {
      const fPost = new THREE.Mesh(unitCyl, fencePostMat);
      fPost.scale.set(0.016, 0.26, 0.016);
      fPost.position.set(fxCenter + side * spanW, 0.13, parkD * 0.48);
      parkGroup.add(fPost);
    }
    const topRail = new THREE.Mesh(unitCyl, fencePostMat);
    topRail.scale.set(0.012, spanW, 0.012);
    topRail.rotation.z = Math.PI * 0.5;
    topRail.position.set(fxCenter, 0.245, parkD * 0.48);
    parkGroup.add(topRail);
  }

  // Two concrete benches flanking the pedestrian path
  for (const [bx, bz, ry] of [[-0.08, 0.08, Math.PI * 0.5], [0.42, -0.10, Math.PI * 0.5]]) {
    const bench = new THREE.Group();
    bench.position.set(bx, 0, bz);
    bench.rotation.y = ry;
    const seat = new THREE.Mesh(unitBox, curbMat);
    seat.scale.set(0.24, 0.026, 0.085);
    seat.position.y = 0.055;
    seat.castShadow = true;
    seat.receiveShadow = true;
    bench.add(seat);
    for (const lx of [-0.085, 0.085]) {
      const leg = new THREE.Mesh(unitBox, curbMat);
      leg.scale.set(0.030, 0.055, 0.072);
      leg.position.set(lx, 0.027, 0);
      bench.add(leg);
    }
    parkGroup.add(bench);
  }

  // Playground (blue slide + compact swing frame) matching Street View
  const playGroup = new THREE.Group();
  playGroup.name = "parqueLosDoradosPlayground";
  playGroup.position.set(-0.24, 0, 0.14);
  const slideChute = new THREE.Mesh(unitBox, parkSlideBlueMat);
  slideChute.scale.set(0.095, 0.020, 0.26);
  slideChute.position.set(0, 0.085, 0.05);
  slideChute.rotation.x = 0.44;
  slideChute.castShadow = true;
  playGroup.add(slideChute);
  const slideTower = new THREE.Mesh(unitBox, fencePostMat);
  slideTower.scale.set(0.09, 0.155, 0.085);
  slideTower.position.set(0, 0.078, -0.07);
  slideTower.castShadow = true;
  playGroup.add(slideTower);
  const swingBar = new THREE.Mesh(unitCyl, fencePostMat);
  swingBar.scale.set(0.018, 0.26, 0.018);
  swingBar.rotation.z = Math.PI * 0.5;
  swingBar.position.set(0.24, 0.19, -0.07);
  playGroup.add(swingBar);
  for (const sx of [0.12, 0.36]) {
    const leg = new THREE.Mesh(unitCyl, fencePostMat);
    leg.scale.set(0.016, 0.20, 0.016);
    leg.position.set(sx, 0.10, -0.07);
    playGroup.add(leg);
  }
  parkGroup.add(playGroup);

  // Native Costa Rican biological-corridor flora (connected to May 2022 GLB swap + 9-point road safety pad >= 0.42 u)
  const nativeTreesGroup = new THREE.Group();
  nativeTreesGroup.name = "parqueLosDoradosCorridorFlora";
  const isLosDoradosSingleRoadPoint = (wx, wz) => {
    const r207Perp = Math.abs(wx - getRuta207SectorCenterX(wz)) / Math.hypot(1, 0.96);
    if (r207Perp < RUTA_207_HALF_WIDTH + 0.04) return true;
    if (getPolylineDistance(wx, wz, SE_PLAZA_LOOP_POLYLINE) < 0.245 + 0.04) return true;
    if (nav && typeof nav.isRoadCell === "function" && nav.isRoadCell(wx, wz)) return true;
    return false;
  };
  const isLosDoradosTreeRoadClear = (wx, wz, pad = 0.42) => {
    const safePad = Math.max(0.42, pad);
    const diag = safePad * 0.7071;
    if (
      isLosDoradosSingleRoadPoint(wx, wz) ||
      isLosDoradosSingleRoadPoint(wx + safePad, wz) ||
      isLosDoradosSingleRoadPoint(wx - safePad, wz) ||
      isLosDoradosSingleRoadPoint(wx, wz + safePad) ||
      isLosDoradosSingleRoadPoint(wx, wz - safePad) ||
      isLosDoradosSingleRoadPoint(wx + diag, wz + diag) ||
      isLosDoradosSingleRoadPoint(wx + diag, wz - diag) ||
      isLosDoradosSingleRoadPoint(wx - diag, wz + diag) ||
      isLosDoradosSingleRoadPoint(wx - diag, wz - diag)
    ) {
      return false;
    }
    if (nav && typeof nav.getCurbSignedDist === "function") {
      const sd = nav.getCurbSignedDist(wx, wz);
      if (Number.isFinite(sd) && sd < 0.14) return false;
    }
    return true;
  };

  const nativeTreeSpecs = [
    { x: -0.48, z: -0.34, species: "higueron", scale: 1.05, rotY: 0.4 },
    { x: -0.10, z: -0.38, species: "guanacaste", scale: 1.08, rotY: 1.8 },
    { x: 0.28, z: -0.36, species: "corteza_amarilla", scale: 0.96, rotY: 2.9 },
    { x: 0.52, z: -0.22, species: "palma_real", scale: 1.02, rotY: 0.9 },
    { x: -0.52, z: 0.22, species: "roble_sabana", scale: 0.88, rotY: 4.1 },
    { x: 0.48, z: 0.26, species: "higueron", scale: 0.90, rotY: 5.2 },
  ];
  const buckets = {
    trunks: [],
    branches: [],
    canopyClumps: [],
    umbrellaPads: [],
    blossomClumps: [],
    palmFronds: [],
  };
  const losDoradosGlbEntries = [];
  const losDoradosUnderstoryPrefabs = ["sotobosque", "veranera", "flores_clump", "sn_helecho"];
  for (let idx = 0; idx < nativeTreeSpecs.length; idx++) {
    const spec = nativeTreeSpecs[idx];
    const wx = PARQUE_LOS_DORADOS_CENTER.x + spec.x;
    const wz = PARQUE_LOS_DORADOS_CENTER.z + spec.z;
    if (!isLosDoradosTreeRoadClear(wx, wz, 0.42)) continue;
    const localGroundY = sampleGround(wx, wz) - parkY;
    const mapped = resolveTreeSpeciesToGlb(spec.species, idx);
    registerTreeCollider(wx, wz, computeTreeTrunkRadius(spec.species, spec.scale, mapped.prefab));
    const glbScale = spec.scale * mapped.heightMul;
    const widthMul = mapped.widthMul || 1.0;
    losDoradosGlbEntries.push({
      prefab: mapped.prefab,
      x: spec.x,
      y: localGroundY - 0.015,
      z: spec.z,
      sx: glbScale * widthMul,
      sy: glbScale,
      sz: glbScale * widthMul,
      rotY: spec.rotY,
      tintHex: mapped.tintHex,
    });
    // Low tropical flowering understory beside each Parque Los Dorados tree (castShadow = false via SMALL_DECORATIVE_FLORA_PREFABS)
    const uAng = spec.rotY + 1.1;
    const ux = spec.x + Math.cos(uAng) * 0.16;
    const uz = spec.z + Math.sin(uAng) * 0.16;
    if (isLosDoradosTreeRoadClear(PARQUE_LOS_DORADOS_CENTER.x + ux, PARQUE_LOS_DORADOS_CENTER.z + uz, 0.42)) {
      losDoradosGlbEntries.push({
        prefab: losDoradosUnderstoryPrefabs[idx % losDoradosUnderstoryPrefabs.length],
        x: ux,
        y: localGroundY - 0.012,
        z: uz,
        scale: 0.105,
        rotY: spec.rotY * 1.3,
        tintHex: null,
      });
    }
    const parts = buildNativeTreeParts({
      x: spec.x,
      y: localGroundY,
      z: spec.z,
      species: spec.species,
      scale: spec.scale,
      rotY: spec.rotY,
    });
    buckets.trunks.push(parts.trunk);
    for (const b of parts.branches) buckets.branches.push(b);
    for (const c of parts.canopyClumps) buckets.canopyClumps.push(c);
    for (const u of parts.umbrellaPads) buckets.umbrellaPads.push(u);
    for (const fl of parts.blossomClumps) buckets.blossomClumps.push(fl);
    for (const pf of parts.palmFronds) buckets.palmFronds.push(pf);
  }
  const barkMaps = getBarkMaps();
  const leafMaps = getLeafClusterMaps();
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const losDoradosProceduralMeshes = [];
  const addBucket = (items, geo, mat, cast = true, receive = true) => {
    if (!items.length) return;
    const im = new THREE.InstancedMesh(geo, mat, items.length);
    im.castShadow = cast;
    im.receiveShadow = receive;
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rotX || 0, it.rotY || 0, it.rotZ || 0);
      dummy.scale.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      col.setHex(clampAlbedoHex(it.color));
      im.setColorAt(i, col);
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    nativeTreesGroup.add(im);
    losDoradosProceduralMeshes.push(im);
  };
  const corridorBarkMat = new THREE.MeshStandardMaterial({
    map: barkMaps.map || null,
    bumpMap: barkMaps.bumpMap || null,
    bumpScale: 0.014,
    roughness: 0.92,
    metalness: 0.0,
  });
  const corridorLeafMat = new THREE.MeshStandardMaterial({
    map: leafMaps.map || null,
    bumpMap: leafMaps.bumpMap || null,
    bumpScale: 0.012,
    roughness: 0.88,
    metalness: 0.0,
  });
  addBucket(buckets.trunks, createFlaredTrunkGeometry(), corridorBarkMat, true, true);
  addBucket(buckets.branches, new THREE.CylinderGeometry(0.016, 0.026, 0.24, 6), corridorBarkMat, true, false);
  addBucket(buckets.canopyClumps, createOrganicCanopyGeometry(0.16, 1, 71), corridorLeafMat, true, true);
  addBucket(buckets.umbrellaPads, createUmbrellaCanopyGeometry(), corridorLeafMat, true, true);
  addBucket(buckets.blossomClumps, createOrganicCanopyGeometry(0.145, 1, 83), corridorLeafMat, true, true);
  addBucket(
    buckets.palmFronds,
    createPalmFrondGeometry(),
    new THREE.MeshStandardMaterial({
      map: leafMaps.map || null,
      bumpMap: leafMaps.bumpMap || null,
      bumpScale: 0.010,
      roughness: 0.82,
      metalness: 0.0,
      side: THREE.DoubleSide,
    }),
    true,
    true
  );
  parkGroup.add(nativeTreesGroup);
  if (losDoradosGlbEntries.length > 0) {
    registerFloraGlbSwap({
      parent: nativeTreesGroup,
      proceduralMeshes: losDoradosProceduralMeshes,
      entries: losDoradosGlbEntries,
    });
  }
  group.add(parkGroup);

  // -----------------------------------------------------------------------
  // 2b) PARQUE BAMBOO (strictly the red rectangle east of SE curve, south of Río Tiribí)
  // -----------------------------------------------------------------------
  const bambooPark = new THREE.Group();
  bambooPark.name = "parqueBamboo";
  const bambooY = sampleGround(PARQUE_BAMBOO_CENTER.x, PARQUE_BAMBOO_CENTER.z);
  bambooPark.position.set(PARQUE_BAMBOO_CENTER.x, bambooY, PARQUE_BAMBOO_CENTER.z);

  // Lawn is rendered flush at sidewalkY by terrainLoader (removed redundant raised green slab)

  // Stone stepping-stone path through Parque Bamboo straight to the Río Tiribí biological corridor, flush with sidewalkY
  const bambooPathPts = [
    [0.04, 0.52], [0.02, 0.24], [0.00, -0.04], [-0.02, -0.32],
    [PARQUE_BAMBOO_ACCESS_POINT.x - PARQUE_BAMBOO_CENTER.x, PARQUE_BAMBOO_ACCESS_POINT.z - PARQUE_BAMBOO_CENTER.z],
  ];
  for (let i = 0; i < bambooPathPts.length; i++) {
    const [px, pz] = bambooPathPts[i];
    const stone = new THREE.Mesh(unitCyl, concreteMat);
    stone.scale.set(0.20, 0.003, 0.16);
    stone.position.set(px, 0.0015, pz);
    stone.rotation.y = i * 0.45;
    stone.receiveShadow = true;
    bambooPark.add(stone);
  }

  // Two rustic benches inside Parque Bamboo
  const bambooWoodMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.camp.wood),
    roughness: 0.90,
    metalness: 0.0,
  });
  for (const [bx, bz, ry] of [[-0.24, 0.16, Math.PI * 0.5], [0.24, -0.14, Math.PI * 0.5]]) {
    const bench = new THREE.Group();
    bench.position.set(bx, 0, bz);
    bench.rotation.y = ry;
    const seat = new THREE.Mesh(unitBox, bambooWoodMat);
    seat.scale.set(0.24, 0.024, 0.085);
    seat.position.y = 0.055;
    seat.castShadow = true;
    seat.receiveShadow = true;
    bench.add(seat);
    for (const lx of [-0.085, 0.085]) {
      const leg = new THREE.Mesh(unitBox, curbMat);
      leg.scale.set(0.028, 0.055, 0.07);
      leg.position.set(lx, 0.027, 0);
      bench.add(leg);
    }
    bambooPark.add(bench);
  }

  // Controlled, realistic bamboo groves strictly inside Parque Bamboo + 1 clump by the bridge (Street View)
  const bambooRng = createSeededRng(20261224);
  const bambooClustersWorld = [
    // Inside Parque Bamboo (red rectangle edges, leaving central stepping-stone path open)
    [6.74, 15.22, 6], [6.76, 14.68, 6], [7.56, 15.25, 6],
    [7.58, 14.72, 6], [6.96, 14.44, 5], [7.42, 14.44, 5],
    // Signature bamboo clump beside the Vía 207 bridge & El Mundo Feliz (seen in Street View)
    [5.35, 14.35, 8], [5.78, 14.30, 7],
  ];

  const culms = [];
  const plumes = [];
  const culmPalette = [0x4b7a34, 0x5c8c3d, 0x3f6e2d, 0x6a9646];
  const plumePalette = [0x2f6a35, 0x3b7b3c, 0x4b8a38, 0x265c2c];
  const isBambooSpotRoadClear = (wx, wz) => {
    const r207Perp = Math.abs(wx - getRuta207SectorCenterX(wz)) / Math.hypot(1, 0.96);
    if (r207Perp < RUTA_207_HALF_WIDTH + 0.16) return false;
    if (getPolylineDistance(wx, wz, SE_PLAZA_LOOP_POLYLINE) < 0.245 + 0.16) return false;
    if (nav && typeof nav.isRoadCell === "function" && nav.isRoadCell(wx, wz)) return false;
    if (nav && typeof nav.getCurbSignedDist === "function") {
      const sd = nav.getCurbSignedDist(wx, wz);
      if (Number.isFinite(sd) && sd < 0.08) return false;
    }
    return true;
  };
  for (const [cx, cz, count] of bambooClustersWorld) {
    for (let k = 0; k < count; k++) {
      const ang = bambooRng() * Math.PI * 2;
      const rad = 0.03 + bambooRng() * 0.22;
      const wx = cx + Math.cos(ang) * rad;
      const wz = cz + Math.sin(ang) * rad;
      const lx = wx - PARQUE_BAMBOO_CENTER.x;
      const lz = wz - PARQUE_BAMBOO_CENTER.z;
      const h = 0.42 + bambooRng() * 0.44;
      const leanX = (bambooRng() - 0.5) * 0.22;
      const leanZ = (bambooRng() - 0.5) * 0.22;
      const thick = 0.011 + bambooRng() * 0.008;
      const culmColor = culmPalette[Math.floor(bambooRng() * culmPalette.length)];
      const plumeSx = 0.11 + bambooRng() * 0.07;
      const plumeSy = 0.07 + bambooRng() * 0.05;
      const plumeSz = 0.11 + bambooRng() * 0.07;
      const plumeRx = (bambooRng() - 0.5) * 0.4;
      const plumeRy = bambooRng() * Math.PI * 2;
      const plumeRz = (bambooRng() - 0.5) * 0.4;
      const plumeColor = plumePalette[Math.floor(bambooRng() * plumePalette.length)];
      if (!isBambooSpotRoadClear(wx, wz)) continue;
      culms.push({
        x: lx,
        y: h * 0.5,
        z: lz,
        sx: thick,
        sy: h,
        sz: thick,
        rotX: leanX,
        rotY: bambooRng() * Math.PI,
        rotZ: leanZ,
        color: culmColor,
      });
      // Delicate arching bamboo leaf canopy cluster near the upper third
      plumes.push({
        x: lx + Math.sin(leanZ) * -h * 0.42,
        y: h * 0.84,
        z: lz + Math.sin(leanX) * h * 0.42,
        sx: plumeSx,
        sy: plumeSy,
        sz: plumeSz,
        rotX: plumeRx,
        rotY: plumeRy,
        rotZ: plumeRz,
        color: plumeColor,
      });
    }
  }

  const bambooGroves = new THREE.Group();
  bambooGroves.name = "parqueBambooGroves";
  const culmGeo = new THREE.CylinderGeometry(0.42, 0.56, 1, 6);
  const culmMat = new THREE.MeshStandardMaterial({
    roughness: 0.78,
    metalness: 0.02,
  });
  const culmInst = new THREE.InstancedMesh(culmGeo, culmMat, culms.length);
  culmInst.castShadow = false;
  culmInst.receiveShadow = true;
  culms.forEach((it, i) => {
    dummy.position.set(it.x, it.y, it.z);
    dummy.rotation.set(it.rotX, it.rotY, it.rotZ);
    dummy.scale.set(it.sx, it.sy, it.sz);
    dummy.updateMatrix();
    culmInst.setMatrixAt(i, dummy.matrix);
    col.setHex(clampAlbedoHex(it.color));
    culmInst.setColorAt(i, col);
  });
  culmInst.instanceMatrix.needsUpdate = true;
  if (culmInst.instanceColor) culmInst.instanceColor.needsUpdate = true;
  bambooGroves.add(culmInst);

  const plumeInst = new THREE.InstancedMesh(
    createOrganicCanopyGeometry(0.95, 1, 91),
    corridorLeafMat,
    plumes.length
  );
  plumeInst.castShadow = false;
  plumeInst.receiveShadow = true;
  plumes.forEach((it, i) => {
    dummy.position.set(it.x, it.y, it.z);
    dummy.rotation.set(it.rotX, it.rotY, it.rotZ);
    dummy.scale.set(it.sx, it.sy, it.sz);
    dummy.updateMatrix();
    plumeInst.setMatrixAt(i, dummy.matrix);
    col.setHex(clampAlbedoHex(it.color));
    plumeInst.setColorAt(i, col);
  });
  plumeInst.instanceMatrix.needsUpdate = true;
  if (plumeInst.instanceColor) plumeInst.instanceColor.needsUpdate = true;
  bambooGroves.add(plumeInst);

  bambooPark.add(bambooGroves);
  group.add(bambooPark);

  // -----------------------------------------------------------------------
  // 3) & 4) RESIDENTIAL HOUSES (Los Dorados 5 zones + Southeast 2 zones)
  // Sized to match eastOkayamaDistrict.js / Barrio El Bosque (1-story ~0.34, 2-story ~0.58)
  // -----------------------------------------------------------------------
  const losDoradosHouses = new THREE.Group();
  losDoradosHouses.name = "losDoradosHouses";
  const seHouses = new THREE.Group();
  seHouses.name = "southeastInfillHouses";
  const diag66EastHouses = new THREE.Group();
  diag66EastHouses.name = "diag66EastHouses";
  const flowerMats = [0xc95a7e, 0xd4783a, 0xd6b244, 0x3b7b3c].map((hex) =>
    getUnifiedAccentMat(clampAlbedoHex(hex), { roughness: 0.88 })
  );

  const rng = createSeededRng(20261223);
  const houseColliders = LOS_DORADOS_SOLID_COLLIDERS.filter((b) => b.kind === "house");
  // Batched trims (window frames, sills, door canopies) for non-diag66 houses -> +1 single InstancedMesh draw call
  const batchedTrims = [];
  const pushWorldTrim = (box, baseY, lx, ly, lz, sx, sy, sz, localRotX = 0, localRotZ = 0, colorHex = WORLD_PALETTE.walls.cream) => {
    const rotY = box.rotY || 0;
    const cR = Math.cos(rotY);
    const sR = Math.sin(rotY);
    batchedTrims.push({
      x: box.x + lx * cR + lz * sR,
      y: baseY + ly,
      z: box.z - lx * sR + lz * cR,
      sx,
      sy,
      sz,
      rotX: localRotX,
      rotY,
      rotZ: localRotZ,
      color: colorHex,
    });
  };

  houseColliders.forEach((box, idx) => {
    const hGroup = new THREE.Group();
    hGroup.name = box.id;
    hGroup.userData.levels = box.levels;
    hGroup.userData.zone = box.zone;

    const isDiag66East = box.zone === "diag66_east";
    let baseY = sampleGround(box.x, box.z);
    let slopeDrop = 0;
    if (isDiag66East) {
      const rotY = box.rotY || 0;
      const cR = Math.cos(rotY);
      const sR = Math.sin(rotY);
      let maxY = baseY;
      let minY = baseY;
      for (const sx of [-box.halfW, box.halfW]) {
        for (const sz of [-box.halfD, box.halfD]) {
          const cx = box.x + sx * cR + sz * sR;
          const cz = box.z - sx * sR + sz * cR;
          const cy = sampleGround(cx, cz);
          if (cy > maxY) maxY = cy;
          if (cy < minY) minY = cy;
        }
      }
      baseY = maxY;
      slopeDrop = Math.max(0, maxY - minY);
    }

    hGroup.position.set(box.x, baseY, box.z);
    hGroup.rotation.y = box.rotY || 0;

    const w = box.halfW * 2;
    const d = box.halfD * 2;
    const isTwoStory = box.levels === 2;
    const h = isTwoStory ? 0.56 + rng() * 0.08 : 0.34 + rng() * 0.06;

    const wallMat = isDiag66East
      ? getUnifiedWallMat(diag66WallKeys[(idx * 5 + Math.floor(rng() * 2)) % diag66WallKeys.length])
      : getUnifiedWallMat(wallKeys[(idx * 3 + Math.floor(rng() * 2)) % wallKeys.length]);
    const roofMat = isDiag66East
      ? getUnifiedRoofMat(diag66RoofKeys[(idx * 3 + Math.floor(rng() * 2)) % diag66RoofKeys.length])
      : getUnifiedRoofMat(roofKeys[(idx * 2 + Math.floor(rng() * 3)) % roofKeys.length]);

    if (isDiag66East) {
      // Dark concrete zócalo extending downward into the hillside so no corner floats and main floor stays above terrain
      const plinthAbove = 0.028;
      const skirtDepth = Math.max(0.14, slopeDrop + 0.08);
      const plinthH = plinthAbove + skirtDepth;
      const slopePlinth = new THREE.Mesh(unitBox, darkPlinthMat);
      slopePlinth.scale.set(w + 0.036, plinthH, d + 0.036);
      slopePlinth.position.y = plinthAbove - plinthH * 0.5;
      slopePlinth.receiveShadow = true;
      slopePlinth.castShadow = true;
      hGroup.add(slopePlinth);

      // Helper to add a framed stylized window on any facade
      const addFramedWindow = (wx, wy, wz, ww, wh, wd, alongX) => {
        const frame = new THREE.Mesh(unitBox, fasciaMat);
        frame.scale.set(
          alongX ? ww + 0.024 : wd,
          wh + 0.024,
          alongX ? wd : ww + 0.024
        );
        frame.position.set(wx, wy, wz);
        hGroup.add(frame);

        const pane = new THREE.Mesh(unitBox, glassMat);
        pane.scale.set(
          alongX ? ww : wd + 0.008,
          wh,
          alongX ? wd + 0.008 : ww
        );
        pane.position.set(wx, wy, wz);
        hGroup.add(pane);

        const sill = new THREE.Mesh(unitBox, darkPlinthMat);
        sill.scale.set(
          alongX ? ww + 0.032 : wd + 0.018,
          0.012,
          alongX ? wd + 0.018 : ww + 0.032
        );
        sill.position.set(wx, wy - wh * 0.5 - 0.012, wz);
        hGroup.add(sill);
      };

      const body = new THREE.Mesh(unitBox, wallMat);
      body.scale.set(w, h, d);
      body.position.y = plinthAbove + h * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      hGroup.add(body);

      const roofBaseY = plinthAbove + h;

      // Crisp fascia band around upper roofline
      const fascia = new THREE.Mesh(unitBox, fasciaMat);
      fascia.scale.set(w + 0.03, 0.024, d + 0.03);
      fascia.position.y = roofBaseY - 0.008;
      hGroup.add(fascia);

      // Characterful pitched Costa Rican roofs (wider generous eaves + ridge cap)
      const roofStyle = idx % 3;
      if (roofStyle !== 2) {
        const pitchAlongZ = (box.faceDir || -2) === -2;
        if (pitchAlongZ) {
          const rA = new THREE.Mesh(unitBox, roofMat);
          rA.scale.set(w * 0.66, 0.032, d + 0.13);
          rA.position.set(w * 0.25, roofBaseY + 0.048, 0);
          rA.rotation.z = -0.26;
          rA.castShadow = true;
          rA.receiveShadow = true;
          hGroup.add(rA);

          const rB = new THREE.Mesh(unitBox, roofMat);
          rB.scale.set(w * 0.66, 0.032, d + 0.13);
          rB.position.set(-w * 0.25, roofBaseY + 0.048, 0);
          rB.rotation.z = 0.26;
          rB.castShadow = true;
          rB.receiveShadow = true;
          hGroup.add(rB);

          const ridge = new THREE.Mesh(unitBox, fasciaMat);
          ridge.scale.set(0.044, 0.024, d + 0.14);
          ridge.position.set(0, roofBaseY + 0.102, 0);
          hGroup.add(ridge);
        } else {
          const rA = new THREE.Mesh(unitBox, roofMat);
          rA.scale.set(w + 0.13, 0.032, d * 0.66);
          rA.position.set(0, roofBaseY + 0.048, d * 0.25);
          rA.rotation.x = 0.26;
          rA.castShadow = true;
          rA.receiveShadow = true;
          hGroup.add(rA);

          const rB = new THREE.Mesh(unitBox, roofMat);
          rB.scale.set(w + 0.13, 0.032, d * 0.66);
          rB.position.set(0, roofBaseY + 0.048, -d * 0.25);
          rB.rotation.x = -0.26;
          rB.castShadow = true;
          rB.receiveShadow = true;
          hGroup.add(rB);

          const ridge = new THREE.Mesh(unitBox, fasciaMat);
          ridge.scale.set(w + 0.14, 0.024, 0.044);
          ridge.position.set(0, roofBaseY + 0.102, 0);
          hGroup.add(ridge);
        }
      } else {
        const monoRoof = new THREE.Mesh(unitBox, roofMat);
        monoRoof.scale.set(w + 0.14, 0.036, d + 0.14);
        monoRoof.position.set(0, roofBaseY + 0.038, 0);
        monoRoof.rotation.z = (box.faceDir || -2) === -2 ? 0.13 : 0;
        monoRoof.rotation.x = (box.faceDir || -2) === -2 ? 0 : -0.13;
        monoRoof.castShadow = true;
        monoRoof.receiveShadow = true;
        hGroup.add(monoRoof);
      }

      if (isTwoStory) {
        const belt = new THREE.Mesh(unitBox, fasciaMat);
        belt.scale.set(w + 0.028, 0.026, d + 0.028);
        belt.position.y = plinthAbove + h * 0.49;
        hGroup.add(belt);
      }

      const fDir = box.faceDir || -2;
      const awningMat = awningMats[idx % awningMats.length];
      if (fDir === -2) {
        // Faces -X (west onto Diag. 66)
        const frontX = -w * 0.5 - 0.008;

        // Main door with frame + porch canopy/alero
        const doorFrame = new THREE.Mesh(unitBox, fasciaMat);
        doorFrame.scale.set(0.018, 0.185, 0.105);
        doorFrame.position.set(frontX, plinthAbove + 0.095, -d * 0.18);
        hGroup.add(doorFrame);

        const door = new THREE.Mesh(unitBox, doorMat);
        door.scale.set(0.024, 0.165, 0.082);
        door.position.set(frontX - 0.003, plinthAbove + 0.085, -d * 0.18);
        hGroup.add(door);

        const porchAlero = new THREE.Mesh(unitBox, idx % 2 === 0 ? awningMat : roofMat);
        porchAlero.scale.set(0.11, 0.022, 0.19);
        porchAlero.position.set(-w * 0.5 - 0.05, plinthAbove + 0.215, -d * 0.18);
        porchAlero.rotation.z = 0.20;
        porchAlero.castShadow = true;
        hGroup.add(porchAlero);

        // Front windows (1st floor + 2nd floor for 2-story)
        addFramedWindow(frontX, plinthAbove + (isTwoStory ? 0.15 : h * 0.56), d * 0.16, 0.12, 0.10, 0.016, false);
        if (isTwoStory) {
          addFramedWindow(frontX, plinthAbove + h * 0.74, -d * 0.16, 0.11, 0.10, 0.016, false);
          addFramedWindow(frontX, plinthAbove + h * 0.74, d * 0.16, 0.11, 0.10, 0.016, false);
        }

        // Side & rear windows so every aerial angle shows lived-in diorama facades
        addFramedWindow(0, plinthAbove + (isTwoStory ? h * 0.74 : h * 0.58), d * 0.5 + 0.008, 0.13, 0.095, 0.016, true);
        addFramedWindow(0, plinthAbove + (isTwoStory ? h * 0.74 : h * 0.58), -d * 0.5 - 0.008, 0.13, 0.095, 0.016, true);
        if (isTwoStory) {
          addFramedWindow(0, plinthAbove + 0.15, d * 0.5 + 0.008, 0.12, 0.09, 0.016, true);
          addFramedWindow(0, plinthAbove + 0.15, -d * 0.5 - 0.008, 0.12, 0.09, 0.016, true);
        }

        // Compact front walk + safe planter box
        const frontWalk = new THREE.Mesh(unitBox, concreteMat);
        frontWalk.scale.set(0.14, 0.016, 0.11);
        frontWalk.position.set(-w * 0.5 - 0.06, 0.008, -d * 0.18);
        frontWalk.receiveShadow = true;
        hGroup.add(frontWalk);

        const cBox = Math.cos(box.rotY || 0);
        const sBox = Math.sin(box.rotY || 0);
        const plWorldX = box.x + (-w * 0.5 - 0.045) * cBox + (d * 0.18) * sBox;
        const plWorldZ = box.z - (-w * 0.5 - 0.045) * sBox + (d * 0.18) * cBox;
        if (Math.abs(plWorldX - getDiag66CenterX(plWorldZ)) >= 0.245 + 0.14) {
          const planter = new THREE.Mesh(unitBox, curbMat);
          planter.scale.set(0.055, 0.055, d * 0.44);
          planter.position.set(-w * 0.5 - 0.045, 0.028, d * 0.18);
          planter.castShadow = true;
          hGroup.add(planter);

          const shrub = new THREE.Mesh(unitBox, flowerMats[idx % flowerMats.length]);
          shrub.scale.set(0.045, 0.045, d * 0.36);
          shrub.position.set(-w * 0.5 - 0.045, 0.068, d * 0.18);
          hGroup.add(shrub);
        }
      } else {
        // Faces -Z (north onto Av. 68A)
        const sgn = fDir < 0 ? -1 : 1;
        const frontZ = sgn * (d * 0.5 + 0.008);

        const doorFrame = new THREE.Mesh(unitBox, fasciaMat);
        doorFrame.scale.set(0.105, 0.185, 0.018);
        doorFrame.position.set(-w * 0.18, plinthAbove + 0.095, frontZ);
        hGroup.add(doorFrame);

        const door = new THREE.Mesh(unitBox, doorMat);
        door.scale.set(0.082, 0.165, 0.024);
        door.position.set(-w * 0.18, plinthAbove + 0.085, frontZ + sgn * 0.003);
        hGroup.add(door);

        const porchAlero = new THREE.Mesh(unitBox, idx % 2 === 0 ? awningMat : roofMat);
        porchAlero.scale.set(0.19, 0.022, 0.11);
        porchAlero.position.set(-w * 0.18, plinthAbove + 0.215, sgn * (d * 0.5 + 0.05));
        porchAlero.rotation.x = sgn * 0.20;
        porchAlero.castShadow = true;
        hGroup.add(porchAlero);

        addFramedWindow(w * 0.17, plinthAbove + (isTwoStory ? 0.15 : h * 0.56), frontZ, 0.12, 0.10, 0.016, true);
        if (isTwoStory) {
          addFramedWindow(-w * 0.16, plinthAbove + h * 0.74, frontZ, 0.11, 0.10, 0.016, true);
          addFramedWindow(w * 0.17, plinthAbove + h * 0.74, frontZ, 0.11, 0.10, 0.016, true);
        }

        // Side windows on +X and -X facades
        addFramedWindow(w * 0.5 + 0.008, plinthAbove + (isTwoStory ? h * 0.74 : h * 0.58), 0, 0.12, 0.095, 0.016, false);
        addFramedWindow(-w * 0.5 - 0.008, plinthAbove + (isTwoStory ? h * 0.74 : h * 0.58), 0, 0.12, 0.095, 0.016, false);
        if (isTwoStory) {
          addFramedWindow(w * 0.5 + 0.008, plinthAbove + 0.15, 0, 0.11, 0.09, 0.016, false);
          addFramedWindow(-w * 0.5 - 0.008, plinthAbove + 0.15, 0, 0.11, 0.09, 0.016, false);
        }

        const planter = new THREE.Mesh(unitBox, curbMat);
        planter.scale.set(w * 0.44, 0.055, 0.055);
        planter.position.set(w * 0.17, 0.028, sgn * (d * 0.5 + 0.045));
        planter.castShadow = true;
        hGroup.add(planter);

        const shrub = new THREE.Mesh(unitBox, flowerMats[idx % flowerMats.length]);
        shrub.scale.set(w * 0.36, 0.045, 0.045);
        shrub.position.set(w * 0.17, 0.068, sgn * (d * 0.5 + 0.045));
        hGroup.add(shrub);
      }

      stampObbIntoGrid(obstacleGrid, worldToNavGrid, box, 0.02);
      diag66EastHouses.add(hGroup);
      return;
    }

    hGroup.add(createContactPlinth(w + 0.03, d + 0.03, 0.025));

    const body = new THREE.Mesh(unitBox, wallMat);
    body.scale.set(w, h, d);
    body.position.y = h * 0.5 + 0.01;
    body.castShadow = true;
    body.receiveShadow = true;
    hGroup.add(body);

    // Gable/pitched zinc or clay-tile roof with generous Costa Rican overhanging eaves (aligned to neighborhood.js)
    const roofStyle = idx % 3;
    const roofKeyForTrim = roofKeys[(idx * 2 + Math.floor(rng() * 3)) % roofKeys.length];
    const roofHexForTrim = WORLD_PALETTE.roofs[roofKeyForTrim] || WORLD_PALETTE.roofs.terracotta;
    if (roofStyle === 0) {
      const rA = new THREE.Mesh(unitBox, roofMat);
      rA.scale.set(w + 0.11, 0.028, d * 0.68);
      rA.position.set(0, h + 0.048, d * 0.24);
      rA.rotation.x = 0.25;
      rA.castShadow = true;
      rA.receiveShadow = true;
      hGroup.add(rA);

      const rB = new THREE.Mesh(unitBox, roofMat);
      rB.scale.set(w + 0.11, 0.028, d * 0.68);
      rB.position.set(0, h + 0.048, -d * 0.24);
      rB.rotation.x = -0.25;
      rB.castShadow = true;
      rB.receiveShadow = true;
      hGroup.add(rB);

      pushWorldTrim(box, baseY, 0, h + 0.102, 0, w + 0.115, 0.022, 0.038, 0, 0, WORLD_PALETTE.walls.cream);
    } else {
      const monoRoof = new THREE.Mesh(unitBox, roofMat);
      monoRoof.scale.set(w + 0.11, 0.034, d + 0.13);
      monoRoof.position.set(0, h + 0.034, 0);
      monoRoof.rotation.x = roofStyle === 1 ? 0.12 : -0.10;
      monoRoof.castShadow = true;
      monoRoof.receiveShadow = true;
      hGroup.add(monoRoof);
    }
    // Crisp upper eave fascia trim batched into single district InstancedMesh
    pushWorldTrim(box, baseY, 0, h + 0.002, 0, w + 0.036, 0.022, d + 0.036, 0, 0, WORLD_PALETTE.walls.cream);

    // Front door, cochera grille & framed windows — oriented toward street (faceDir: +1/+Z default, -1/-Z, -2/-X)
    const fDir = box.faceDir || 1;
    if (fDir === -2) {
      // Faces -X (west onto Diag. 66): front yard patio, low wall, jardineras & flowers
      const yard = new THREE.Mesh(unitBox, grassMat);
      if (box.zone === "diag66_east") {
        yard.scale.set(w + 0.16, 0.12, d + 0.16);
        yard.position.set(-0.04, -0.048, 0);
      } else {
        yard.scale.set(w + 0.16, 0.012, d + 0.16);
        yard.position.set(-0.04, 0.006, 0);
      }
      yard.receiveShadow = true;
      hGroup.add(yard);

      const frontWalk = new THREE.Mesh(unitBox, concreteMat);
      frontWalk.scale.set(0.14, 0.016, 0.11);
      frontWalk.position.set(-w * 0.5 - 0.06, 0.008, -d * 0.16);
      frontWalk.receiveShadow = true;
      hGroup.add(frontWalk);

      const cBox = Math.cos(box.rotY || 0);
      const sBox = Math.sin(box.rotY || 0);
      const plWorldX = box.x + (-w * 0.5 - 0.045) * cBox + (d * 0.18) * sBox;
      const plWorldZ = box.z - (-w * 0.5 - 0.045) * sBox + (d * 0.18) * cBox;
      if (Math.abs(plWorldX - getDiag66CenterX(plWorldZ)) >= 0.245 + 0.14) {
        const planter = new THREE.Mesh(unitBox, curbMat);
        planter.scale.set(0.055, 0.055, d * 0.52);
        planter.position.set(-w * 0.5 - 0.045, 0.028, d * 0.18);
        planter.castShadow = true;
        hGroup.add(planter);

        const shrub = new THREE.Mesh(unitBox, flowerMats[idx % flowerMats.length]);
        shrub.scale.set(0.045, 0.045, d * 0.44);
        shrub.position.set(-w * 0.5 - 0.045, 0.068, d * 0.18);
        hGroup.add(shrub);
      }

      const door = new THREE.Mesh(unitBox, doorMat);
      door.scale.set(0.018, 0.16, 0.075);
      door.position.set(-w * 0.5 - 0.008, 0.09, -d * 0.16);
      hGroup.add(door);
      pushWorldTrim(box, baseY, -w * 0.5 - 0.004, 0.092, -d * 0.16, 0.016, 0.174, 0.094, 0, 0, WORLD_PALETTE.walls.cream);
      pushWorldTrim(box, baseY, -w * 0.5 - 0.036, 0.192, -d * 0.16, 0.064, 0.018, 0.125, 0, 0.22, roofHexForTrim);

      const winY = isTwoStory ? h * 0.72 : h * 0.56;
      const win = new THREE.Mesh(unitBox, glassMat);
      win.scale.set(0.018, 0.095, 0.11);
      win.position.set(-w * 0.5 - 0.010, winY, d * 0.16);
      hGroup.add(win);
      pushWorldTrim(box, baseY, -w * 0.5 - 0.006, winY, d * 0.16, 0.020, 0.118, 0.134, 0, 0, WORLD_PALETTE.walls.cream);
      pushWorldTrim(box, baseY, -w * 0.5 - 0.012, winY - 0.060, d * 0.16, 0.026, 0.014, 0.144, 0, 0, WORLD_PALETTE.plinths.concrete);

      if (isTwoStory) {
        const lowWin = new THREE.Mesh(unitBox, glassMat);
        lowWin.scale.set(0.018, 0.095, 0.11);
        lowWin.position.set(-w * 0.5 - 0.010, 0.16, d * 0.16);
        hGroup.add(lowWin);
        pushWorldTrim(box, baseY, -w * 0.5 - 0.006, 0.16, d * 0.16, 0.020, 0.118, 0.134, 0, 0, WORLD_PALETTE.walls.cream);
        pushWorldTrim(box, baseY, -w * 0.5 - 0.012, 0.100, d * 0.16, 0.026, 0.014, 0.144, 0, 0, WORLD_PALETTE.plinths.concrete);
      }
    } else {
      const sgn = fDir < 0 ? -1 : 1;
      if (box.zone === "diag66_east") {
        const yard = new THREE.Mesh(unitBox, grassMat);
        yard.scale.set(w + 0.14, 0.12, d + 0.16);
        yard.position.set(0, -0.048, sgn * 0.04);
        yard.receiveShadow = true;
        hGroup.add(yard);

        const planter = new THREE.Mesh(unitBox, curbMat);
        planter.scale.set(w * 0.50, 0.055, 0.055);
        planter.position.set(w * 0.18, 0.028, sgn * (d * 0.5 + 0.045));
        planter.castShadow = true;
        hGroup.add(planter);

        const shrub = new THREE.Mesh(unitBox, flowerMats[idx % flowerMats.length]);
        shrub.scale.set(w * 0.42, 0.045, 0.045);
        shrub.position.set(w * 0.18, 0.068, sgn * (d * 0.5 + 0.045));
        hGroup.add(shrub);
      }

      const door = new THREE.Mesh(unitBox, doorMat);
      door.scale.set(0.075, 0.16, 0.018);
      door.position.set(-w * 0.18, 0.09, sgn * (d * 0.5 + 0.008));
      hGroup.add(door);
      pushWorldTrim(box, baseY, -w * 0.18, 0.092, sgn * (d * 0.5 + 0.004), 0.094, 0.174, 0.016, 0, 0, WORLD_PALETTE.walls.cream);
      pushWorldTrim(box, baseY, -w * 0.18, 0.012, sgn * (d * 0.5 + 0.015), 0.106, 0.016, 0.028, 0, 0, WORLD_PALETTE.plinths.concrete);
      pushWorldTrim(box, baseY, -w * 0.18, 0.192, sgn * (d * 0.5 + 0.036), 0.125, 0.018, 0.064, sgn * 0.22, 0, roofHexForTrim);

      const winY = isTwoStory ? h * 0.72 : h * 0.56;
      const win = new THREE.Mesh(unitBox, glassMat);
      win.scale.set(0.11, 0.095, 0.018);
      win.position.set(w * 0.18, winY, sgn * (d * 0.5 + 0.010));
      hGroup.add(win);
      pushWorldTrim(box, baseY, w * 0.18, winY, sgn * (d * 0.5 + 0.006), 0.134, 0.118, 0.020, 0, 0, WORLD_PALETTE.walls.cream);
      pushWorldTrim(box, baseY, w * 0.18, winY - 0.060, sgn * (d * 0.5 + 0.012), 0.144, 0.014, 0.026, 0, 0, WORLD_PALETTE.plinths.concrete);

      if (isTwoStory) {
        const lowWin = new THREE.Mesh(unitBox, glassMat);
        lowWin.scale.set(0.11, 0.095, 0.018);
        lowWin.position.set(w * 0.18, 0.16, sgn * (d * 0.5 + 0.010));
        hGroup.add(lowWin);
        pushWorldTrim(box, baseY, w * 0.18, 0.16, sgn * (d * 0.5 + 0.006), 0.134, 0.118, 0.020, 0, 0, WORLD_PALETTE.walls.cream);
        pushWorldTrim(box, baseY, w * 0.18, 0.100, sgn * (d * 0.5 + 0.012), 0.144, 0.014, 0.026, 0, 0, WORLD_PALETTE.plinths.concrete);
      }
      if (idx % 2 === 0) {
        const grille = new THREE.Mesh(unitBox, darkMetalMat);
        grille.scale.set(w * 0.42, 0.11, 0.012);
        grille.position.set(-w * 0.22, 0.068, sgn * (d * 0.5 + 0.025));
        hGroup.add(grille);
      }
    }

    if (isTwoStory) {
      const belt = new THREE.Mesh(unitBox, fasciaMat);
      belt.scale.set(w + 0.02, 0.024, d + 0.02);
      belt.position.y = h * 0.49;
      hGroup.add(belt);
    }

    stampObbIntoGrid(obstacleGrid, worldToNavGrid, box, 0.02);

    if (box.zone === "diag66_east") {
      diag66EastHouses.add(hGroup);
    } else if (box.zone.startsWith("se_")) {
      seHouses.add(hGroup);
    } else {
      losDoradosHouses.add(hGroup);
    }
  });

  if (batchedTrims.length > 0) {
    const trimInstMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.04,
    });
    const trimInst = new THREE.InstancedMesh(unitBox, trimInstMat, batchedTrims.length);
    trimInst.name = "losDoradosHouseTrims";
    trimInst.castShadow = false;
    trimInst.receiveShadow = true;
    const tDummy = new THREE.Object3D();
    tDummy.rotation.order = "YXZ";
    const tCol = new THREE.Color();
    for (let i = 0; i < batchedTrims.length; i++) {
      const t = batchedTrims[i];
      tDummy.position.set(t.x, t.y, t.z);
      tDummy.rotation.set(t.rotX, t.rotY, t.rotZ);
      tDummy.scale.set(t.sx, t.sy, t.sz);
      tDummy.updateMatrix();
      trimInst.setMatrixAt(i, tDummy.matrix);
      tCol.setHex(clampAlbedoHex(t.color));
      trimInst.setColorAt(i, tCol);
    }
    trimInst.instanceMatrix.needsUpdate = true;
    if (trimInst.instanceColor) trimInst.instanceColor.needsUpdate = true;
    group.add(trimInst);
  }

  group.add(losDoradosHouses);
  group.add(seHouses);
  group.add(diag66EastHouses);

  return group;
}

export { SALON_COMUNAL_LOS_DORADOS_CENTER, PARQUE_LOS_DORADOS_CENTER, PARQUE_BAMBOO_CENTER };
