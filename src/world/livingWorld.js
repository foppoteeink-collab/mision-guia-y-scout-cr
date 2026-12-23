import * as THREE from "three";
import { DEFAULT_GROUND_Y, DEFAULT_SIDEWALK_Y } from "../config/constants.js";
import {
  getBoulevardCenterX,
  isInDiag66UrbanWedge,
  isInTiribiClearedZone,
  isInTiribiRiverCorridor,
  createSeededRng,
} from "./geometry.js";
import { animateScoutAvatar, setAvatarTimeOfDay } from "./avatarFactory.js";
import { setTrafficTimeOfDay } from "./traffic.js";
import { setParkFountainTimeOfDay } from "./environment.js";
import { createHeroNativeTree } from "./costaRicanFlora.js";
import { buildRuta207CorridorGroup, getRuta207SlopeFactor } from "./ruta207Corridor.js";
import { buildEastOkayamaDistrictGroup } from "./eastOkayamaDistrict.js";
import { getSoftContactShadowTexture } from "./proceduralTextures.js";
import { getTimeOfDayPreset, MOBILE_HEMI_MULTIPLIER } from "./lightingPresets.js";
import { isCoarsePointerDevice } from "./sceneSetup.js";
import {
  scene, renderer, hemiLight, sunLight, rt, nav, zoneWorldPositions, peerActors,
  findNearestWalkable, getWalkableGroundY, isWalkable, isInAnyPark, getCurbSignedDist,
} from "../state/runtime.js";
import {
  NEIGHBORHOOD_WALKER_BASE_SCALE,
  buildVerifiedSidewalkRoutes,
  advanceWalkerOnRoute,
  sampleWalkerPose,
  reverseWalkerDirection,
  isSafePedestrianPoint,
  snapToSafePedestrian,
} from "./pedestrians.js";
import { projectToScreen } from "../ui/markers.js";

function getPedestrianSafetyCtx() {
  const navData = nav && typeof nav.getNavData === "function" ? nav.getNavData() : null;
  return {
    navData,
    isInAnyPark,
    sampleCurbSignedDist: (wx, wz) => getCurbSignedDist(wx, wz),
  };
}

// PHASE 4: DAY/DUSK/NIGHT CYCLE, EXPRESSIVE RCT3 PEEP NEIGHBORS, FAUNA & LANDMARKS
export const nightGlowLights = [];
export const neighborhoodWalkers = [];
export const parkFauna = [];

const PARK_LANDMARKS_POI = [
  { x: -2.95, z: -2.85 }, // Fuente de El Bosque
  { x: -4.65, z: -2.55 }, // Glorieta
  { x: -2.2, z: -1.2 },   // Fogón Base
];

function createCompactBulbHaloGeometry(radius = 0.125) {
  const r = radius;
  const positions = new Float32Array([
    // XY plane
    -r, -r, 0,  r, -r, 0,  r, r, 0,  -r, r, 0,
    // ZY plane
    0, -r, -r,  0, -r, r,  0, r, r,  0, r, -r,
    // XZ plane
    -r, 0, -r,  r, 0, -r,  r, 0, r,  -r, 0, r,
  ]);
  const uvs = new Float32Array([
    0, 0,  1, 0,  1, 1,  0, 1,
    0, 0,  1, 0,  1, 1,  0, 1,
    0, 0,  1, 0,  1, 1,  0, 1,
  ]);
  const indices = [
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
    8, 9, 10, 8, 10, 11,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function createCompactBulbHaloTexture() {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 60);
  grad.addColorStop(0.0, "rgba(255, 240, 195, 0.78)");
  grad.addColorStop(0.18, "rgba(255, 214, 130, 0.38)");
  grad.addColorStop(0.40, "rgba(255, 185, 88, 0.10)");
  grad.addColorStop(0.62, "rgba(255, 165, 60, 0.0)");
  grad.addColorStop(1.0, "rgba(255, 160, 50, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function ensureCompactStreetBulbHalos(mesh) {
  if (!mesh || mesh.userData?.compactBulbHaloApplied) return;
  if (!rt.streetLightBulbHaloMat) {
    rt.streetLightBulbHaloMat = new THREE.MeshBasicMaterial({
      map: createCompactBulbHaloTexture(),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }
  if (mesh.geometry && typeof mesh.geometry.dispose === "function") {
    mesh.geometry.dispose();
  }
  mesh.geometry = createCompactBulbHaloGeometry(0.125);
  mesh.material = rt.streetLightBulbHaloMat;
  mesh.userData = { ...(mesh.userData || {}), compactBulbHaloApplied: true };
}

export function applyTimeOfDay(mode) {
  const preset = getTimeOfDayPreset(mode);
  rt.timeOfDayMode = preset.mode;

  scene.background.setHex(preset.backgroundHex);
  scene.fog.color.setHex(preset.fogHex);
  if (typeof scene.fog.density === "number") {
    scene.fog.density = preset.fogDensity;
  }
  scene.environmentIntensity = preset.environmentIntensity;

  const isCoarsePointer = isCoarsePointerDevice();
  hemiLight.color.setHex(preset.hemiSkyHex);
  hemiLight.groundColor.setHex(preset.hemiGroundHex);
  hemiLight.intensity = isCoarsePointer
    ? preset.hemiIntensity * MOBILE_HEMI_MULTIPLIER
    : preset.hemiIntensity;

  const mobileAmbient = isCoarsePointer ? scene.getObjectByName("mobileAmbientFill") : null;
  if (mobileAmbient) {
    mobileAmbient.color.setHex(preset.hemiSkyHex);
    mobileAmbient.intensity = preset.mobileAmbientIntensity;
  }

  sunLight.color.setHex(preset.sunHex);
  sunLight.intensity = preset.sunIntensity;
  sunLight.position.set(...preset.sunPosition);

  renderer.toneMappingExposure = preset.toneMappingExposure;

  if (rt.neighborhoodWindowGlassMat) {
    rt.neighborhoodWindowGlassMat.emissive.setHex(preset.windowEmissiveHex);
    rt.neighborhoodWindowGlassMat.emissiveIntensity = preset.windowEmissiveIntensity;
  }
  if (rt.streetLampBulbMat) {
    rt.streetLampBulbMat.emissiveIntensity = preset.lampBulbEmissiveIntensity;
  }
  const showHalos = preset.lampHaloOpacity > 0;
  if (rt.streetLightHaloMat) rt.streetLightHaloMat.opacity = preset.lampHaloOpacity;
  if (rt.streetLightHaloMesh) rt.streetLightHaloMesh.visible = showHalos;

  ensureCompactStreetBulbHalos(rt.streetLightBulbHaloMesh);
  const bulbHaloOpacity = preset.lampBulbHaloOpacity ?? 0;
  if (rt.streetLightBulbHaloMat) rt.streetLightBulbHaloMat.opacity = bulbHaloOpacity;
  if (rt.streetLightBulbHaloMesh) rt.streetLightBulbHaloMesh.visible = bulbHaloOpacity > 0;

  nightGlowLights.forEach((l) => {
    l.intensity = preset.nightLightIntensity;
  });

  if (rt.elBosqueChurch) {
    rt.elBosqueChurch.setTimeOfDay(preset.mode);
  }
  if (rt.parqueDelGrafitti) {
    rt.parqueDelGrafitti.setTimeOfDay(preset.mode);
  }
  if (rt.tiribiRiverSector) {
    rt.tiribiRiverSector.setTimeOfDay(preset.mode);
  }
  if (rt.valleHorizon) {
    rt.valleHorizon.setTimeOfDay(preset.mode);
  }
  setParkFountainTimeOfDay(preset.mode);
  setTrafficTimeOfDay(preset.mode);
  if (rt.playerAvatarMesh) {
    setAvatarTimeOfDay(rt.playerAvatarMesh, preset.mode);
  }
  if (Array.isArray(peerActors)) {
    peerActors.forEach((p) => {
      if (p && p.mesh) setAvatarTimeOfDay(p.mesh, preset.mode);
    });
  }
  if (rt.fireworks) {
    rt.fireworks.setNightShowEnabled(preset.mode === "night");
  }
}

export function createElBosqueLandmarks() {
  const landmarkGroup = new THREE.Group();

  // (Park kiosk / glorieta removed to match authentic Google Maps layout of Parque El Bosque)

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
  rt.scoutFlagCloth = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.15, 6, 2), flagMat);
  rt.scoutFlagCloth.position.set(0.125, 0.62, 0);
  flagGroup.add(rt.scoutFlagCloth);

  flagGroup.position.set(flagSpot.x, flagSpot.y, flagSpot.z);
  landmarkGroup.add(flagGroup);

  // 3) Templo Católico de El Bosque now includes its own integrated modern roof cross & portico lighting (see elBosqueChurch.js)

  // 4) Parque Okayama (East Side Japanese-Costa Rican Park Landmark: Koi Pond, Red Arched Bridge, Torii Gate & Lanterns)
  const navData = nav ? nav.getNavData() : null;
  const okayama = navData && navData.okayamaCenter;
  if (okayama) {
    const oy = getWalkableGroundY(okayama.x, okayama.z);
    const okGroup = new THREE.Group();
    okGroup.position.set(okayama.x, oy, okayama.z);
    okGroup.rotation.y = -0.23;
    const fitScale = THREE.MathUtils.clamp((okayama.clearRadius || 1.2) * 0.42, 0.46, 0.62);
    okGroup.scale.setScalar(fitScale);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcbc4b8, roughness: 0.86, envMapIntensity: 0.16 });
    const gravelMat = new THREE.MeshStandardMaterial({ color: 0xd6cdb8, roughness: 0.94, envMapIntensity: 0.12 });
    const woodBenchMat = new THREE.MeshStandardMaterial({ color: 0x6f4328, roughness: 0.84 });
    const redLacquerMat = new THREE.MeshStandardMaterial({ color: 0xc4281f, roughness: 0.42, metalness: 0.08, envMapIntensity: 0.25 });
    const darkRoofMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.58, metalness: 0.14 });
    const pondWaterMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e889e,
      roughness: 0.07,
      metalness: 0.10,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.45,
      transparent: true,
      opacity: 0.90,
    });

    // Subtle zen gravel courtyard surrounding the koi pond
    const gravelPad = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.15, 0.012, 20), gravelMat);
    gravelPad.scale.set(1.18, 1, 0.88);
    gravelPad.position.y = 0.006;
    gravelPad.receiveShadow = true;
    okGroup.add(gravelPad);

    // Pair of warm timber garden benches overlooking the koi pond
    [
      [-0.92, -0.02, Math.PI * 0.5],
      [0.96, 0.08, -Math.PI * 0.5],
    ].forEach(([bx, bz, rot]) => {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.055, 0.09), woodBenchMat);
      bench.position.set(bx, 0.045, bz);
      bench.rotation.y = rot;
      bench.castShadow = true;
      okGroup.add(bench);
    });

    // Organic stone-rimmed koi pond
    const pondRim = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 0.026, 16), stoneMat);
    pondRim.scale.set(1.25, 1, 0.78);
    pondRim.position.y = 0.013;
    pondRim.receiveShadow = true;
    okGroup.add(pondRim);

    const pondWater = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.032, 16), pondWaterMat);
    pondWater.scale.set(1.24, 1, 0.76);
    pondWater.position.y = 0.018;
    okGroup.add(pondWater);

    // Iconic vermilion arched footbridge spanning the pond
    const segs = 7;
    const bridgeSpan = 1.08;
    for (let s = 0; s < segs; s++) {
      const t = (s + 0.5) / segs - 0.5; // -0.5..+0.5
      const archY = 0.045 + Math.cos(t * Math.PI) * 0.125;
      const slope = -Math.sin(t * Math.PI) * 0.34;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.024, bridgeSpan / segs + 0.012), redLacquerMat);
      plank.position.set(0, archY, t * bridgeSpan);
      plank.rotation.x = slope;
      plank.castShadow = true;
      plank.receiveShadow = true;
      okGroup.add(plank);

      [-0.11, 0.11].forEach((rx) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, bridgeSpan / segs + 0.015), redLacquerMat);
        rail.position.set(rx, archY + 0.075, t * bridgeSpan);
        rail.rotation.x = slope;
        rail.castShadow = true;
        okGroup.add(rail);
      });
    }
    [-0.46, -0.18, 0.18, 0.46].forEach((pz) => {
      const t = pz / bridgeSpan;
      const archY = 0.045 + Math.cos(t * Math.PI) * 0.125;
      [-0.11, 0.11].forEach((rx) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.095, 0.022), redLacquerMat);
        post.position.set(rx, archY + 0.042, pz);
        post.castShadow = true;
        okGroup.add(post);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.014, 0.028), darkRoofMat);
        cap.position.set(rx, archY + 0.094, pz);
        okGroup.add(cap);
      });
    });

    // Traditional vermilion Torii gate beside the east path
    const toriiZ = -0.82;
    [-0.24, 0.24].forEach((tx) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.030, 0.44, 8), redLacquerMat);
      col.position.set(tx, 0.22, toriiZ);
      col.castShadow = true;
      okGroup.add(col);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.05, 8), darkRoofMat);
      foot.position.set(tx, 0.025, toriiZ);
      okGroup.add(foot);
    });
    const lowerBeam = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.028, 0.034), redLacquerMat);
    lowerBeam.position.set(0, 0.35, toriiZ);
    lowerBeam.castShadow = true;
    const upperBeam = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.036, 0.048), redLacquerMat);
    upperBeam.position.set(0, 0.44, toriiZ);
    upperBeam.castShadow = true;
    const capBeam = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.020, 0.056), darkRoofMat);
    capBeam.position.set(0, 0.464, toriiZ);
    okGroup.add(lowerBeam, upperBeam, capBeam);

    // Pair of carved stone Japanese lanterns (Toro) + warm dusk/night glow
    const lanternMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xffb74d, emissiveIntensity: 0.75 });
    [
      [-0.62, -0.58],
      [0.64, 0.52],
    ].forEach(([lx, lz]) => {
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.045, 0.14, 6), stoneMat);
      ped.position.set(lx, 0.07, lz);
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.068, 0.068), lanternMat);
      box.position.set(lx, 0.17, lz);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.055, 6), stoneMat);
      roof.position.set(lx, 0.23, lz);
      okGroup.add(ped, box, roof);
    });

    const okLight = new THREE.PointLight(0xffb74d, 0, 3.8, 1.7);
    okLight.position.set(0, 0.38, 0);
    okGroup.add(okLight);
    nightGlowLights.push(okLight);

    // Sculpted native Costa Rican hero trees strictly inside Parque Okayama's lawn (clear of Vía 207, C. 49 & koi pond)
    [
      [-0.85, 1.65, "roble_sabana", 1.50, 0.4],
      [0.55, -1.55, "corteza_amarilla", 1.44, 1.9],
      [-0.55, -1.55, "palma_real", 1.42, 2.7],
      [0.55, 1.55, "jacaranda", 1.44, 4.1],
    ].forEach(([tx, tz, species, sc, ry]) => {
      const heroTree = createHeroNativeTree(species, sc, ry);
      heroTree.position.set(tx, 0, tz);
      okGroup.add(heroTree);
    });

    landmarkGroup.add(okGroup);
  }

  // 4a) Squared east-sector district: Parque Okayama north-edge houses ("en el puro filo" on Av. 62),
  // full Calle 47 <-> Vía 207 street-aligned row houses, and C. 49 east houses inside the rim
  landmarkGroup.add(buildEastOkayamaDistrictGroup({ getWalkableGroundY, sidewalkY: DEFAULT_SIDEWALK_Y, nav }));

  // 4b) Upgraded Ruta Nacional Secundaria 207 corridor: uniform arterial asphalt + double yellow & white markings,
  // concrete drainage gutters, sculpted green embankments (taludes) rising from Av. 66 along Diag. 66 and dropping
  // toward Parque Los Saucitos, plus lush arching tropical grass clumps, layered shrubs & crest canopy trees.
  {
    const islandGroup = new THREE.Group();
    islandGroup.add(buildRuta207CorridorGroup({ getWalkableGroundY, avgRoadY: 1.122 }));

    const retainingMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.92, metalness: 0.04 });

    // 4c) Opción 2A: Widening urban wedge between Ruta 207's maleza strip and south-bending Diag. 66
    // (small Costa Rican commercial storefronts like Fit Life Gym / Bela consultores + neighborhood houses & trees)
    const wallPalette = [0xf2ece1, 0xe8dfd1, 0xdfe7ea, 0xefe3cf, 0xdbe3d8, 0xe9dcd8];
    const roofPalette = [0xa84129, 0x8f3421, 0x9e632f, 0x2a5c44, 0x6b432b, 0x4c5866];
    const awningPalette = [0x1f6b56, 0x2c5282, 0x9b2c2c, 0xc05621];
    const wallMats = wallPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88, metalness: 0.02 }));
    const roofMats = roofPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.65, metalness: 0.18 }));
    const awningMats = awningPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72, metalness: 0.05 }));
    const windowMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.25, metalness: 0.35 });

    const wedgeLots = [
      // Small commercial storefronts facing Diag. 66 (north/mid wedge)
      { x: 10.30, z: 10.95, w: 0.78, d: 0.68, h: 0.56, rot: -0.22, commercial: true },
      { x: 10.22, z: 11.75, w: 0.92, d: 0.78, h: 0.64, rot: -0.22, commercial: true },
      { x: 9.86, z: 13.05, w: 0.96, d: 0.82, h: 0.68, rot: -0.22, commercial: true },
      { x: 9.52, z: 14.35, w: 0.90, d: 0.78, h: 0.58, rot: -0.22, commercial: true },
      // Residential Costa Rican houses filling the widening inner triangle west toward Ruta 207
      { x: 9.22, z: 11.95, w: 0.76, d: 0.66, h: 0.42, rot: -0.22, commercial: false },
      { x: 8.78, z: 13.10, w: 0.80, d: 0.70, h: 0.44, rot: -0.22, commercial: false },
      { x: 8.38, z: 14.25, w: 0.78, d: 0.68, h: 0.46, rot: -0.22, commercial: false },
      { x: 7.72, z: 13.55, w: 0.74, d: 0.64, h: 0.40, rot: -0.35, commercial: false },
      { x: 7.28, z: 14.65, w: 0.78, d: 0.66, h: 0.42, rot: -0.35, commercial: false },
    ];

    wedgeLots.forEach((lot, idx) => {
      if (!isInDiag66UrbanWedge(lot.x, lot.z, 0.26)) return;
      if (isInTiribiClearedZone(lot.x, lot.z, 0.25) || isInTiribiRiverCorridor(lot.x, lot.z, 0.25)) return;
      const bGroup = new THREE.Group();
      const gy = getWalkableGroundY(lot.x, lot.z);
      bGroup.position.set(lot.x, gy, lot.z);
      bGroup.rotation.y = lot.rot;

      // Subtle hillside concrete retaining base stepping upward along Diag. 66 and dropping toward Parque Los Saucitos
      const slopeRise = getRuta207SlopeFactor(lot.z) * 0.24;
      const baseH = 0.03 + slopeRise;
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(lot.w + 0.04, baseH, lot.d + 0.04),
        retainingMat
      );
      base.position.y = baseH * 0.5;
      base.receiveShadow = true;
      bGroup.add(base);

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(lot.w, lot.h, lot.d),
        wallMats[idx % wallMats.length]
      );
      body.position.y = baseH + lot.h * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      bGroup.add(body);

      if (lot.commercial) {
        // Flat parapet cornice + colored storefront awning facing Diag. 66 (+X)
        const parapet = new THREE.Mesh(
          new THREE.BoxGeometry(lot.w + 0.06, 0.09, lot.d + 0.06),
          roofMats[(idx + 2) % roofMats.length]
        );
        parapet.position.y = baseH + lot.h + 0.045;
        parapet.castShadow = true;
        bGroup.add(parapet);

        const awning = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.04, lot.d * 0.82),
          awningMats[idx % awningMats.length]
        );
        awning.position.set(lot.w * 0.5 + 0.08, baseH + lot.h * 0.52, 0);
        awning.rotation.z = -0.22;
        awning.castShadow = true;
        bGroup.add(awning);

        const win = new THREE.Mesh(
          new THREE.BoxGeometry(0.03, lot.h * 0.34, lot.d * 0.64),
          windowMat
        );
        win.position.set(lot.w * 0.5 + 0.01, baseH + lot.h * 0.28, 0);
        bGroup.add(win);
      } else {
        // Sloped zinc/teja residential roof
        const roof = new THREE.Mesh(
          new THREE.BoxGeometry(lot.w + 0.14, 0.08, lot.d + 0.14),
          roofMats[idx % roofMats.length]
        );
        roof.position.y = baseH + lot.h + 0.04;
        roof.rotation.z = (idx % 2 === 0 ? 1 : -1) * 0.09;
        roof.castShadow = true;
        roof.receiveShadow = true;
        bGroup.add(roof);
      }

      islandGroup.add(bGroup);
    });

    // Scatter a few backyard shade trees inside the wedge's open corners
    [
      [9.42, 10.95, "roble_sabana", 0.52],
      [8.02, 12.60, "corteza_amarilla", 0.56],
      [8.60, 15.05, "higueron", 0.58],
    ].forEach(([tx, tz, sp, sc], idx) => {
      if (!isInDiag66UrbanWedge(tx, tz, 0.08)) return;
      const tMesh = createHeroNativeTree(sp, sc, idx * 2.1 + 0.9);
      tMesh.position.set(tx, getWalkableGroundY(tx, tz) + getRuta207SlopeFactor(tz) * 0.16, tz);
      islandGroup.add(tMesh);
    });

    // 4d) Costa Rican houses filling the reclaimed area around the shortened Av. 66B cul-de-sac
    // (where the old fake roundabout & oversized green triangle were) with backs perched on concrete
    // retaining walls rising behind Ruta 207's lush sloped maleza!
    const av66bHouseLots = [
      { x: 9.18, z: 7.22, w: 0.62, d: 0.54, h: 0.44, rot: -0.25 },
      { x: 9.72, z: 7.36, w: 0.48, d: 0.48, h: 0.40, rot: -0.25 },
      { x: 9.16, z: 7.88, w: 0.60, d: 0.52, h: 0.46, rot: -0.25 },
      { x: 9.58, z: 8.10, w: 0.44, d: 0.48, h: 0.44, rot: -0.68, backWall: true },
      { x: 8.92, z: 8.50, w: 0.60, d: 0.52, h: 0.44, rot: -0.25 },
      { x: 8.36, z: 8.80, w: 0.56, d: 0.48, h: 0.42, rot: -0.25 },
      { x: 8.62, z: 9.08, w: 0.44, d: 0.46, h: 0.44, rot: -0.68, backWall: true },
    ];
    av66bHouseLots.forEach((lot, idx) => {
      const hGroup = new THREE.Group();
      const gy = getWalkableGroundY(lot.x, lot.z);
      hGroup.position.set(lot.x, gy, lot.z);
      hGroup.rotation.y = lot.rot;

      // Taller concrete retaining wall plinth when backing onto the sloped Ruta 207 embankment
      const baseH = lot.backWall
        ? 0.16 + getRuta207SlopeFactor(lot.z) * 0.16
        : 0.03 + getRuta207SlopeFactor(lot.z) * 0.06;
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(lot.w + 0.04, baseH, lot.d + 0.04),
        retainingMat
      );
      base.position.y = baseH * 0.5;
      base.receiveShadow = true;
      hGroup.add(base);

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(lot.w, lot.h, lot.d),
        wallMats[(idx + 1) % wallMats.length]
      );
      body.position.y = baseH + lot.h * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      hGroup.add(body);

      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(lot.w + 0.12, 0.08, lot.d + 0.12),
        roofMats[(idx + 3) % roofMats.length]
      );
      roof.position.y = baseH + lot.h + 0.04;
      roof.rotation.z = (idx % 2 === 0 ? 1 : -1) * 0.09;
      roof.castShadow = true;
      roof.receiveShadow = true;
      hGroup.add(roof);

      islandGroup.add(hGroup);
    });

    landmarkGroup.add(islandGroup);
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

export function initNeighborhoodWalkers() {
  const pedCtx = getPedestrianSafetyCtx();
  const walkerCount = isCoarsePointerDevice() ? 28 : 60;
  const assignments = buildVerifiedSidewalkRoutes(pedCtx, walkerCount, 33109);

  // Shared lightweight geometries & color-cached materials for crisp performance
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const headGeo = new THREE.SphereGeometry(0.5, 9, 9);
  const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
  const shadowSize = 0.11 * NEIGHBORHOOD_WALKER_BASE_SCALE;
  const shadowGeo = new THREE.PlaneGeometry(shadowSize, shadowSize);
  const shadowTex = getSoftContactShadowTexture();
  const shadowMat = shadowTex
    ? new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.34, depthWrite: false })
    : null;
  const flashGeo = new THREE.SphereGeometry(0.022, 6, 6);
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const caneMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.85 });

  const matCache = new Map();
  const getMat = (hex, roughness = 0.75) => {
    const key = `${hex}_${roughness}`;
    if (!matCache.has(key)) {
      matCache.set(key, new THREE.MeshStandardMaterial({ color: hex, roughness }));
    }
    return matCache.get(key);
  };

  const walkerGroup = new THREE.Group();
  neighborhoodWalkers.length = 0;

  for (let i = 0; i < assignments.length; i++) {
    const assign = assignments[i];
    const p = assign.profile;
    const g = new THREE.Group();
    const shirtMat = getMat(p.shirtColor, 0.7);
    const pantsMat = getMat(p.pantsColor, 0.82);
    const skinMat = getMat(p.skinColor, 0.68);
    const hairMat = getMat(p.hairColor, 0.86);

    if (shadowMat) {
      const sh = new THREE.Mesh(shadowGeo, shadowMat);
      sh.rotation.x = -Math.PI * 0.5;
      sh.position.y = 0.005;
      g.add(sh);
    }

    // Inner body group enables natural forward lean (runners/seniors) & height variation synced with AVATAR_SCALE
    const body = new THREE.Group();
    body.scale.setScalar(p.scale * NEIGHBORHOOD_WALKER_BASE_SCALE);
    body.rotation.x = p.lean;
    g.add(body);

    // Articulated limbs (pivoted at hip/shoulder)
    const legL = new THREE.Group();
    legL.position.set(-0.012, 0.068, 0);
    const legLMesh = new THREE.Mesh(boxGeo, pantsMat);
    legLMesh.scale.set(0.019, 0.068, 0.022);
    legLMesh.position.y = -0.034;
    legLMesh.castShadow = true;
    legL.add(legLMesh);

    const legR = new THREE.Group();
    legR.position.set(0.012, 0.068, 0);
    const legRMesh = new THREE.Mesh(boxGeo, pantsMat);
    legRMesh.scale.set(0.019, 0.068, 0.022);
    legRMesh.position.y = -0.034;
    legRMesh.castShadow = true;
    legR.add(legRMesh);

    const torso = new THREE.Mesh(boxGeo, shirtMat);
    torso.scale.set(0.052, 0.066, 0.034);
    torso.position.y = 0.101;
    torso.castShadow = true;

    const armL = new THREE.Group();
    armL.position.set(-0.034, 0.128, 0);
    const armLMesh = new THREE.Mesh(boxGeo, shirtMat);
    armLMesh.scale.set(0.016, 0.056, 0.018);
    armLMesh.position.y = -0.026;
    armLMesh.castShadow = true;
    armL.add(armLMesh);

    const armR = new THREE.Group();
    armR.position.set(0.034, 0.128, 0);
    const armRMesh = new THREE.Mesh(boxGeo, shirtMat);
    armRMesh.scale.set(0.016, 0.056, 0.018);
    armRMesh.position.y = -0.026;
    armRMesh.castShadow = true;
    armR.add(armRMesh);

    const head = new THREE.Mesh(headGeo, skinMat);
    head.scale.setScalar(0.042);
    head.position.y = 0.156;
    head.castShadow = true;

    body.add(legL, legR, torso, armL, armR, head);

    // Optional Scout neckerchief
    if (p.scarfColor) {
      const scarf = new THREE.Mesh(boxGeo, getMat(p.scarfColor, 0.65));
      scarf.scale.set(0.048, 0.014, 0.040);
      scarf.position.set(0, 0.132, 0.004);
      body.add(scarf);
    }

    // Varied headwear: cap, sunhat, ponytail, or short hair
    if (p.headwear === "cap" || p.headwear === "sunhat") {
      const hatMat = getMat(p.hatColor, 0.72);
      const crown = new THREE.Mesh(cylGeo, hatMat);
      crown.scale.set(0.024, 0.016, 0.024);
      crown.position.y = 0.174;
      const brim = new THREE.Mesh(cylGeo, hatMat);
      const isSunhat = p.headwear === "sunhat";
      brim.scale.set(isSunhat ? 0.042 : 0.030, 0.005, isSunhat ? 0.042 : 0.034);
      brim.position.set(0, 0.168, isSunhat ? 0 : 0.009);
      body.add(crown, brim);
    } else if (p.headwear === "ponytail") {
      const hair = new THREE.Mesh(headGeo, hairMat);
      hair.scale.set(0.045, 0.038, 0.042);
      hair.position.set(0, 0.163, -0.005);
      const tail = new THREE.Mesh(headGeo, hairMat);
      tail.scale.set(0.020, 0.032, 0.020);
      tail.position.set(0, 0.148, -0.026);
      body.add(hair, tail);
    } else {
      const hair = new THREE.Mesh(headGeo, hairMat);
      hair.scale.set(0.044, 0.036, 0.042);
      hair.position.set(0, 0.164, -0.004);
      body.add(hair);
    }

    // Archetype props: backpack, shopping tote bag, or walking cane
    if (p.prop === "backpack") {
      const pack = new THREE.Mesh(boxGeo, getMat(p.propColor, 0.78));
      pack.scale.set(0.040, 0.052, 0.022);
      pack.position.set(0, 0.104, -0.025);
      pack.castShadow = true;
      body.add(pack);
    } else if (p.prop === "tote") {
      const tote = new THREE.Mesh(boxGeo, getMat(p.propColor, 0.72));
      tote.scale.set(0.018, 0.036, 0.034);
      tote.position.set(0.045, 0.072, 0.008);
      tote.castShadow = true;
      body.add(tote);
    } else if (p.prop === "cane") {
      const cane = new THREE.Mesh(cylGeo, caneMat);
      cane.scale.set(0.0045, 0.095, 0.0045);
      cane.position.set(0.044, 0.048, 0.018);
      cane.rotation.x = 0.08;
      body.add(cane);
    }

    // Mini camera flash prop for occasional tourist/neighbor photos
    const photoFlash = new THREE.Mesh(flashGeo, flashMat);
    photoFlash.position.set(0.026, 0.148, 0.042);
    photoFlash.visible = false;
    body.add(photoFlash);

    const walkerState = {
      mesh: g,
      legL,
      legR,
      armL,
      armR,
      photoFlash,
      route: assign.route,
      segIdx: assign.startSegIdx,
      dir: assign.startDir,
      t: assign.startT,
      speed: p.speed,
      strideFreq: p.strideFreq,
      strideAmp: p.strideAmp,
      phase: assign.phase,
      pauseTimer: 0,
      pauseCooldown: 5 + (i % 9) * 1.3,
      lookYaw: 0,
      behavior: p.behavior,
      lastSafeX: 0,
      lastSafeZ: 0,
    };
    const initPose = sampleWalkerPose(walkerState);
    const startGy = getWalkableGroundY(initPose.x, initPose.z);
    g.position.set(initPose.x, Math.max(startGy, DEFAULT_SIDEWALK_Y), initPose.z);
    g.rotation.y = Math.atan2(initPose.dirX, initPose.dirZ);
    walkerState.lastSafeX = initPose.x;
    walkerState.lastSafeZ = initPose.z;

    walkerGroup.add(g);
    neighborhoodWalkers.push(walkerState);
  }
  scene.add(walkerGroup);
}

export function updateNeighborhoodWalkers(dt, elapsed) {
  const pedCtx = getPedestrianSafetyCtx();
  for (let i = 0; i < neighborhoodWalkers.length; i++) {
    const w = neighborhoodWalkers[i];
    if (w.pauseTimer > 0) {
      w.pauseTimer -= dt;
      w.legL.rotation.x *= 0.8;
      w.legR.rotation.x *= 0.8;
      w.mesh.rotation.y = w.lookYaw;

      if (w.behavior === "wave") {
        w.armR.rotation.x = -2.35 + Math.sin(elapsed * 10 + w.phase) * 0.35;
        w.armL.rotation.x = 0.1;
        w.photoFlash.visible = false;
      } else if (w.behavior === "photo") {
        w.armR.rotation.x = -1.35;
        w.armL.rotation.x = -1.15;
        w.photoFlash.visible = w.pauseTimer > 0.9 && w.pauseTimer < 1.08;
      }
      continue;
    }

    w.photoFlash.visible = false;
    w.pauseCooldown -= dt;

    const prevX = w.lastSafeX;
    const prevZ = w.lastSafeZ;
    const next = advanceWalkerOnRoute(w, dt);
    let wx = next.x;
    let wz = next.z;
    let faceX = next.dirX;
    let faceZ = next.dirZ;

    // Runtime safety fence: reverse cleanly IN PLACE (zero segment jump or backwards facing)
    if (!isSafePedestrianPoint(wx, wz, pedCtx, { curbMargin: 0.03, obsClearance: 0.02 })) {
      const rev = reverseWalkerDirection(w);
      wx = prevX;
      wz = prevZ;
      faceX = rev.dirX;
      faceZ = rev.dirZ;
    } else {
      w.lastSafeX = wx;
      w.lastSafeZ = wz;
    }

    const rawGy = getWalkableGroundY(wx, wz);
    const gy = Math.max(rawGy, DEFAULT_SIDEWALK_Y);

    // Check if strolling near an El Bosque landmark to pause & react
    if (w.behavior !== "none" && w.pauseCooldown <= 0) {
      for (let k = 0; k < PARK_LANDMARKS_POI.length; k++) {
        const poi = PARK_LANDMARKS_POI[k];
        if (Math.hypot(poi.x - wx, poi.z - wz) < 1.05) {
          w.pauseTimer = 1.9;
          w.pauseCooldown = 9 + ((i * 3) % 7);
          w.lookYaw = Math.atan2(poi.x - wx, poi.z - wz);
          break;
        }
      }
    }

    const stride = elapsed * w.strideFreq + w.phase;
    const bob =
      Math.abs(Math.sin(stride)) *
      (w.strideAmp > 0.7 ? 0.017 : 0.011) *
      NEIGHBORHOOD_WALKER_BASE_SCALE;
    const swing = Math.sin(stride) * w.strideAmp;
    w.legL.rotation.x = swing;
    w.legR.rotation.x = -swing;
    w.armL.rotation.x = -swing * 0.72;
    w.armR.rotation.x = swing * 0.72;

    // Always face the exact rendered forward displacement vector when moving
    const moveX = wx - prevX;
    const moveZ = wz - prevZ;
    const moveDist = Math.hypot(moveX, moveZ);
    if (moveDist > 1e-4) {
      faceX = moveX;
      faceZ = moveZ;
    }

    w.mesh.position.set(wx, gy + bob, wz);
    w.mesh.rotation.y = Math.atan2(faceX, faceZ);
  }
}

export function initParkFauna() {
  const rng = createSeededRng(91204);
  const faunaGroup = new THREE.Group();
  parkFauna.length = 0;

  const wingGeo = new THREE.BoxGeometry(1, 0.08, 0.35);
  const birdColors = [0x38bdf8, 0xfacc15, 0xf8fafc, 0x94a3b8];
  const butterflyColors = [0x3b82f6, 0xf59e0b, 0xec4899, 0xa855f7, 0x22c55e];

  const isCoarsePointer = isCoarsePointerDevice();
  const birdCount = isCoarsePointer ? 3 : 8;
  const butterflyCount = isCoarsePointer ? 2 : 6;

  // Soaring birds circling gracefully over Parque El Bosque treetops (8 desktop, 3 touch)
  for (let i = 0; i < birdCount; i++) {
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

  // Colorful Costa Rican Morpho / tropical butterflies fluttering near park flowers (6 desktop, 2 touch)
  for (let i = 0; i < butterflyCount; i++) {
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

export function updateParkFauna(dt, elapsed) {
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

// Animate simulated group peers strictly along safe sidewalk/park paths (never asphalt streets)
export function updateSimulatedPeers(dt, elapsed) {
  const pedCtx = getPedestrianSafetyCtx();
  peerActors.forEach((peer) => {
    if (!peer._safeSnapped) {
      peer._safeSnapped = true;
      const snapped = snapToSafePedestrian(peer.origin.x, peer.origin.z, pedCtx, 3.0);
      if (snapped) {
        peer.origin.x = snapped.x;
        peer.origin.z = snapped.z;
        const rawOrigGy = getWalkableGroundY(snapped.x, snapped.z);
        peer.origin.y = Math.max(rawOrigGy, DEFAULT_SIDEWALK_Y);
        peer.current.copy(peer.origin);
        peer.mesh.position.copy(peer.current);
      }
    }

    const targetX = peer.origin.x + Math.cos(elapsed * 0.4 + peer.phase) * 0.48;
    const targetZ = peer.origin.z + Math.sin(elapsed * 0.32 + peer.phase) * 0.48;
    let peerMoved = false;
    if (
      isWalkable(targetX, targetZ, 0.08) &&
      isSafePedestrianPoint(targetX, targetZ, pedCtx, { curbMargin: 0.05, obsClearance: 0.05 })
    ) {
      const dx = targetX - peer.current.x;
      const dz = targetZ - peer.current.z;
      if (Math.hypot(dx, dz) > 0.002) {
        peer.mesh.rotation.y = Math.atan2(dx, dz);
        peerMoved = true;
      }
      const rawPeerGy = getWalkableGroundY(targetX, targetZ);
      const peerGy = Math.max(rawPeerGy, DEFAULT_SIDEWALK_Y);
      peer.current.set(targetX, peerGy, targetZ);
      peer.mesh.position.copy(peer.current);
    }
    animateScoutAvatar(peer.mesh, peerMoved, false, dt, elapsed + peer.phase);
    projectToScreen(peer.mesh.position, peer.label, 0.24, { kind: "npc" });
  });
}
