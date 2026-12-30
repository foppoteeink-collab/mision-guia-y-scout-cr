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
import {
  computeTreeTrunkRadius,
  createHeroNativeTree,
  isFloraSpotClearOfRoadsAndBridges,
  registerFloraGlbSwap,
  registerTreeCollider,
} from "./costaRicanFlora.js";
import { clampAlbedoHex } from "./artDirection.js";
import { buildRuta207CorridorGroup, getRuta207SlopeFactor } from "./ruta207Corridor.js";
import { buildEastOkayamaDistrictGroup } from "./eastOkayamaDistrict.js";
import { getSoftContactShadowTexture } from "./proceduralTextures.js";
import { getTimeOfDayPreset, MOBILE_HEMI_MULTIPLIER } from "./lightingPresets.js";
import { isCoarsePointerDevice, updateSkyDomeFromPreset } from "./sceneSetup.js";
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
import { evaluateEntityCullState } from "./distanceCulling.js";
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
  updateSkyDomeFromPreset(scene, preset);
  scene.environmentIntensity = preset.environmentIntensity;

  const isCoarsePointer = isCoarsePointerDevice();
  const shadowsActive = Boolean(renderer?.shadowMap?.enabled && sunLight?.castShadow);
  const useMobileShadowCompensation = isCoarsePointer && !shadowsActive;
  hemiLight.color.setHex(preset.hemiSkyHex);
  hemiLight.groundColor.setHex(preset.hemiGroundHex);
  hemiLight.intensity = useMobileShadowCompensation
    ? preset.hemiIntensity * MOBILE_HEMI_MULTIPLIER
    : preset.hemiIntensity;

  const mobileAmbient = isCoarsePointer ? scene.getObjectByName("mobileAmbientFill") : null;
  if (mobileAmbient) {
    mobileAmbient.color.setHex(preset.hemiSkyHex);
    mobileAmbient.intensity = preset.mobileAmbientIntensity;
    mobileAmbient.visible = useMobileShadowCompensation;
  }

  sunLight.color.setHex(preset.sunHex);
  sunLight.intensity = preset.sunIntensity;
  sunLight.userData.presetSunPos = preset.sunPosition;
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
    l.visible = l.intensity > 0.001;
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
  landmarkGroup.name = "livingWorldLandmarkGroup";
  let okayamaGroup = null;
  let eastOkayamaGroup = null;
  let ruta207IslandGroup = null;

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

  // 4) Parque Okayama (East Side Japanese-Costa Rican Park Landmark: Compact Koi Pond + Bridge, Soft Terracotta Torii, Concrete Benches & Open North Lawn)
  const navData = nav ? nav.getNavData() : null;
  const okayama = navData && navData.okayamaCenter;
  if (okayama) {
    const oy = getWalkableGroundY(okayama.x, okayama.z);
    const okGroup = new THREE.Group();
    okGroup.position.set(okayama.x, oy, okayama.z);
    okGroup.rotation.y = -0.23;
    const fitScale = THREE.MathUtils.clamp((okayama.clearRadius || 1.2) * 0.42, 0.46, 0.62);
    okGroup.scale.setScalar(fitScale);

    const stoneMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xc4bdb1), roughness: 0.88, envMapIntensity: 0.14 });
    const concreteBenchMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xb8b3a8), roughness: 0.92, metalness: 0.02 });
    const concreteLegMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x8c887e), roughness: 0.93, metalness: 0.02 });
    const toriiTerracottaMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xc97b5d), roughness: 0.78, metalness: 0.04, envMapIntensity: 0.18 });
    const toriiCapMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xb0664a), roughness: 0.80, metalness: 0.04 });
    const bridgeLacquerMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xb54b37), roughness: 0.54, metalness: 0.06, envMapIntensity: 0.22 });
    const darkCapMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x3a3f47), roughness: 0.68, metalness: 0.10 });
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

    // Anchor 1: Compact koi pond + proportionate arched bridge in centro-sur (toward Vía 207), surrounded directly by green grass
    const pondGroup = new THREE.Group();
    pondGroup.position.set(-0.22, 0, 0.26);
    pondGroup.scale.setScalar(0.82);

    const pondRim = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.69, 0.022, 16), stoneMat);
    pondRim.scale.set(1.20, 1, 0.76);
    pondRim.position.y = 0.011;
    pondRim.receiveShadow = true;
    pondGroup.add(pondRim);

    const pondWater = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.028, 16), pondWaterMat);
    pondWater.scale.set(1.19, 1, 0.74);
    pondWater.position.y = 0.015;
    pondGroup.add(pondWater);

    // Floating water lilies (nenufar.glb) on the koi pond surface, flanking the red arched bridge
    const lilyPadSpots = [
      { x: -0.36, z: -0.14, rotY: 0.4, diameter: 0.14 },
      { x: -0.46, z: 0.06, rotY: 1.9, diameter: 0.12 },
      { x: -0.28, z: 0.19, rotY: 3.1, diameter: 0.15 },
      { x: -0.25, z: -0.23, rotY: 4.7, diameter: 0.11 },
      { x: 0.34, z: -0.16, rotY: 0.9, diameter: 0.14 },
      { x: 0.45, z: 0.04, rotY: 2.5, diameter: 0.13 },
      { x: 0.29, z: 0.20, rotY: 4.1, diameter: 0.15 },
      { x: 0.24, z: -0.23, rotY: 5.4, diameter: 0.11 },
    ];
    registerFloraGlbSwap({
      parent: pondGroup,
      entries: lilyPadSpots.map((lp) => ({
        prefab: "nenufar",
        x: lp.x,
        y: 0.0295,
        z: lp.z,
        rotY: lp.rotY,
        diameter: lp.diameter,
        tintHex: null,
      })),
      castShadow: false,
      receiveShadow: true,
      fitDiameterByPrefab: true,
    });

    // Proportionate arched footbridge spanning the compact pond
    const segs = 7;
    const bridgeSpan = 0.98;
    for (let s = 0; s < segs; s++) {
      const t = (s + 0.5) / segs - 0.5;
      const archY = 0.040 + Math.cos(t * Math.PI) * 0.115;
      const slope = -Math.sin(t * Math.PI) * 0.32;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.022, bridgeSpan / segs + 0.012), bridgeLacquerMat);
      plank.position.set(0, archY, t * bridgeSpan);
      plank.rotation.x = slope;
      plank.castShadow = true;
      plank.receiveShadow = true;
      pondGroup.add(plank);

      [-0.10, 0.10].forEach((rx) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, bridgeSpan / segs + 0.014), bridgeLacquerMat);
        rail.position.set(rx, archY + 0.068, t * bridgeSpan);
        rail.rotation.x = slope;
        rail.castShadow = false;
        pondGroup.add(rail);
      });
    }
    [-0.42, -0.16, 0.16, 0.42].forEach((pz) => {
      const t = pz / bridgeSpan;
      const archY = 0.040 + Math.cos(t * Math.PI) * 0.115;
      [-0.10, 0.10].forEach((rx) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.088, 0.020), bridgeLacquerMat);
        post.position.set(rx, archY + 0.038, pz);
        post.castShadow = false;
        pondGroup.add(post);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.012, 0.026), darkCapMat);
        cap.position.set(rx, archY + 0.086, pz);
        pondGroup.add(cap);
      });
    });

    // Pair of subtle carved stone Japanese lanterns (Toro) flanking the pond
    const lanternMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xffb74d, emissiveIntensity: 0.75 });
    [
      [-0.56, -0.44],
      [0.56, 0.42],
    ].forEach(([lx, lz]) => {
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.042, 0.13, 6), stoneMat);
      ped.position.set(lx, 0.065, lz);
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.062, 0.062), lanternMat);
      box.position.set(lx, 0.158, lz);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.082, 0.050, 6), stoneMat);
      roof.position.set(lx, 0.212, lz);
      pondGroup.add(ped, box, roof);
    });
    okGroup.add(pondGroup);

    // Anchor 2: Authentic soft terracotta/salmon Torii gate in the south/southeast corner (Av. 66 / C. 49 pedestrian access), strictly inside the lawn
    const toriiGroup = new THREE.Group();
    toriiGroup.position.set(0.42, 0, 1.26);
    toriiGroup.rotation.y = -0.45;
    toriiGroup.scale.setScalar(1.06);

    [-0.26, 0.26].forEach((tx) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.033, 0.48, 8), toriiTerracottaMat);
      col.position.set(tx, 0.24, 0);
      col.castShadow = true;
      toriiGroup.add(col);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.052, 0.072), stoneMat);
      foot.position.set(tx, 0.026, 0);
      foot.receiveShadow = true;
      toriiGroup.add(foot);
    });
    const lowerBeam = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.032, 0.038), toriiTerracottaMat);
    lowerBeam.position.set(0, 0.36, 0);
    lowerBeam.castShadow = true;
    const centerStrut = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.082, 0.034), toriiTerracottaMat);
    centerStrut.position.set(0, 0.41, 0);
    centerStrut.castShadow = false;
    const upperBeam = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.044, 0.056), toriiTerracottaMat);
    upperBeam.position.set(0, 0.465, 0);
    upperBeam.castShadow = true;
    const capBeam = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.018, 0.064), toriiCapMat);
    capBeam.position.set(0, 0.494, 0);
    toriiGroup.add(lowerBeam, centerStrut, upperBeam, capBeam);
    okGroup.add(toriiGroup);

    // Anchor 3: Two long backless grey concrete benches along the inner grass edge (strictly off sidewalks)
    const benchSlabGeo = new THREE.BoxGeometry(0.68, 0.036, 0.13);
    const benchLegGeo = new THREE.BoxGeometry(0.08, 0.058, 0.10);
    [
      [0.66, 0.32, Math.PI * 0.5],
      [-0.76, -0.58, Math.PI * 0.5],
    ].forEach(([bx, bz, rot]) => {
      const benchGroup = new THREE.Group();
      benchGroup.position.set(bx, 0, bz);
      benchGroup.rotation.y = rot;

      const slab = new THREE.Mesh(benchSlabGeo, concreteBenchMat);
      slab.position.y = 0.074;
      slab.castShadow = false;
      slab.receiveShadow = true;
      benchGroup.add(slab);

      [-0.24, 0.24].forEach((lx) => {
        const leg = new THREE.Mesh(benchLegGeo, concreteLegMat);
        leg.position.set(lx, 0.029, 0);
        leg.castShadow = false;
        leg.receiveShadow = true;
        benchGroup.add(leg);
      });
      okGroup.add(benchGroup);
    });

    const okLight = new THREE.PointLight(0xffb74d, 0, 3.8, 1.7);
    okLight.position.set(-0.22, 0.38, 0.26);
    okLight.visible = false;
    okGroup.add(okLight);
    nightGlowLights.push(okLight);

    // 3 well-spaced tall native trees keeping the north sector as an open green lawn clearing
    const okCos = Math.cos(okGroup.rotation.y);
    const okSin = Math.sin(okGroup.rotation.y);
    [
      [-0.72, -1.48, "palma_real", 1.50, 2.7],
      [0.58, -1.42, "roble_sabana", 1.52, 0.4],
      [-0.76, 1.38, "jacaranda", 1.48, 4.1],
    ].forEach(([tx, tz, species, sc, ry]) => {
      const heroTree = createHeroNativeTree(species, sc, ry);
      heroTree.position.set(tx, 0, tz);
      okGroup.add(heroTree);
      const wxT = okayama.x + (tx * okCos + tz * okSin) * fitScale;
      const wzT = okayama.z + (-tx * okSin + tz * okCos) * fitScale;
      registerTreeCollider(wxT, wzT, computeTreeTrunkRadius(species, sc * fitScale));
    });

    landmarkGroup.add(okGroup);
    okayamaGroup = okGroup;
  }

  // 4a) Squared east-sector district: Parque Okayama north-edge houses ("en el puro filo" on Av. 62),
  // full Calle 47 <-> Vía 207 street-aligned row houses, and C. 49 east houses inside the rim
  const liveRoadY = Number.isFinite(navData?.roadY) ? navData.roadY : 1.122;
  const liveSidewalkY = Number.isFinite(navData?.sidewalkY) ? navData.sidewalkY : DEFAULT_SIDEWALK_Y;
  eastOkayamaGroup = buildEastOkayamaDistrictGroup({ getWalkableGroundY, sidewalkY: liveSidewalkY, nav });
  landmarkGroup.add(eastOkayamaGroup);

  // 4b) Upgraded Ruta Nacional Secundaria 207 corridor: uniform arterial asphalt + double yellow & white markings,
  // concrete drainage gutters, sculpted green embankments (taludes) rising from Av. 66 along Diag. 66 and dropping
  // toward Parque Los Saucitos, plus lush arching tropical grass clumps, layered shrubs & crest canopy trees.
  {
    const islandGroup = new THREE.Group();
    islandGroup.add(buildRuta207CorridorGroup({ getWalkableGroundY, avgRoadY: liveRoadY, sidewalkY: liveSidewalkY }));

    const retainingMat = new THREE.MeshStandardMaterial({ color: 0x6f6e67, roughness: 0.94, metalness: 0.02 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xded8ce, roughness: 0.92, metalness: 0.0 });
    const doorWoodMat = new THREE.MeshStandardMaterial({ color: 0x6e4a33, roughness: 0.90, metalness: 0.02 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x3d444c, roughness: 0.85, metalness: 0.12 });
    const unitBox = new THREE.BoxGeometry(1, 1, 1);

    // 4c) Opción 2A: Widening urban wedge between Ruta 207's maleza strip and south-bending Diag. 66
    // (small Costa Rican commercial storefronts like Fit Life Gym / Bela consultores + neighborhood houses & trees)
    const wallPalette = [0xded8ce, 0xd6c9ad, 0xd1ae6a, 0xd9b59c, 0xb9ccb4, 0xb8c7d1];
    const roofPalette = [0xa94a2b, 0x8a3a28, 0x7d868d, 0x4d6a50, 0x6e4a33];
    const awningPalette = [0x357e4e, 0x357da6, 0xb53c38, 0xc97336];
    const wallMats = wallPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, metalness: 0.0 }));
    const roofMats = roofPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.90, metalness: 0.06 }));
    const awningMats = awningPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78, metalness: 0.04 }));
    const windowMat = new THREE.MeshStandardMaterial({ color: 0x5c8098, roughness: 0.22, metalness: 0.12 });

    const addFramedWin = (parent, x, y, z, ww, wh, depth, alongZ) => {
      const fr = new THREE.Mesh(unitBox, trimMat);
      fr.scale.set(alongZ ? depth : ww + 0.022, wh + 0.022, alongZ ? ww + 0.022 : depth);
      fr.position.set(x, y, z);
      parent.add(fr);
      const gl = new THREE.Mesh(unitBox, windowMat);
      gl.scale.set(alongZ ? depth + 0.008 : ww, wh, alongZ ? ww : depth + 0.008);
      gl.position.set(x, y, z);
      parent.add(gl);
      const sill = new THREE.Mesh(unitBox, retainingMat);
      sill.scale.set(alongZ ? depth + 0.018 : ww + 0.03, 0.012, alongZ ? ww + 0.03 : depth + 0.018);
      sill.position.set(x, y - wh * 0.5 - 0.012, z);
      parent.add(sill);
    };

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

      // Grounded hillside dark concrete plinth extending downward into the slope so no downhill corner floats
      const baseAbove = 0.035;
      const skirtDepth = 0.20;
      const baseH = baseAbove + skirtDepth;
      const base = new THREE.Mesh(unitBox, retainingMat);
      base.scale.set(lot.w + 0.04, baseH, lot.d + 0.04);
      base.position.y = baseAbove - baseH * 0.5;
      base.receiveShadow = true;
      base.castShadow = false;
      bGroup.add(base);

      const body = new THREE.Mesh(unitBox, wallMats[idx % wallMats.length]);
      body.scale.set(lot.w, lot.h, lot.d);
      body.position.y = baseAbove + lot.h * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      bGroup.add(body);

      // Upper fascia band
      const fascia = new THREE.Mesh(unitBox, trimMat);
      fascia.scale.set(lot.w + 0.03, 0.024, lot.d + 0.03);
      fascia.position.y = baseAbove + lot.h - 0.008;
      bGroup.add(fascia);

      // Authentic rear facade facing Vía 207 (-X): concrete retaining wall / tapia trasera + small high rear windows
      const backX = -lot.w * 0.5 - 0.008;
      addFramedWin(bGroup, backX, baseAbove + lot.h * 0.72, -lot.d * 0.20, 0.095, 0.072, 0.016, true);
      addFramedWin(bGroup, backX, baseAbove + lot.h * 0.72, lot.d * 0.20, 0.095, 0.072, 0.016, true);
      const rearTapia = new THREE.Mesh(unitBox, retainingMat);
      rearTapia.scale.set(0.055, 0.22, lot.d + 0.06);
      rearTapia.position.set(backX - 0.025, baseAbove + 0.08, 0);
      rearTapia.castShadow = true;
      rearTapia.receiveShadow = true;
      bGroup.add(rearTapia);
      const rearCap = new THREE.Mesh(unitBox, trimMat);
      rearCap.scale.set(0.07, 0.018, lot.d + 0.08);
      rearCap.position.set(backX - 0.025, baseAbove + 0.195, 0);
      bGroup.add(rearCap);

      // Side windows on ±Z flanks
      addFramedWin(bGroup, 0, baseAbove + lot.h * 0.58, lot.d * 0.5 + 0.008, 0.13, 0.095, 0.016, false);
      addFramedWin(bGroup, 0, baseAbove + lot.h * 0.58, -lot.d * 0.5 - 0.008, 0.13, 0.095, 0.016, false);

      if (lot.commercial) {
        // Flat parapet cornice + colored storefront awning facing Diag. 66 (+X)
        const parapet = new THREE.Mesh(unitBox, roofMats[(idx + 2) % roofMats.length]);
        parapet.scale.set(lot.w + 0.06, 0.08, lot.d + 0.06);
        parapet.position.y = baseAbove + lot.h + 0.04;
        parapet.castShadow = true;
        bGroup.add(parapet);

        const awning = new THREE.Mesh(unitBox, awningMats[idx % awningMats.length]);
        awning.scale.set(0.18, 0.036, lot.d * 0.82);
        awning.position.set(lot.w * 0.5 + 0.08, baseAbove + lot.h * 0.54, 0);
        awning.rotation.z = -0.22;
        awning.castShadow = false;
        bGroup.add(awning);

        addFramedWin(bGroup, lot.w * 0.5 + 0.008, baseAbove + lot.h * 0.30, lot.d * 0.12, lot.d * 0.42, lot.h * 0.32, 0.016, true);
        const shopDoor = new THREE.Mesh(unitBox, doorWoodMat);
        shopDoor.scale.set(0.022, 0.19, 0.10);
        shopDoor.position.set(lot.w * 0.5 + 0.008, baseAbove + 0.095, -lot.d * 0.24);
        bGroup.add(shopDoor);
      } else {
        // Front door + alero + window facing Diag. 66 (+X)
        const frontX = lot.w * 0.5 + 0.008;
        const doorFr = new THREE.Mesh(unitBox, trimMat);
        doorFr.scale.set(0.018, 0.18, 0.105);
        doorFr.position.set(frontX, baseAbove + 0.09, -lot.d * 0.18);
        bGroup.add(doorFr);
        const door = new THREE.Mesh(unitBox, doorWoodMat);
        door.scale.set(0.024, 0.16, 0.082);
        door.position.set(frontX + 0.003, baseAbove + 0.08, -lot.d * 0.18);
        bGroup.add(door);
        const alero = new THREE.Mesh(unitBox, awningMats[idx % awningMats.length]);
        alero.scale.set(0.11, 0.022, 0.18);
        alero.position.set(lot.w * 0.5 + 0.05, baseAbove + 0.205, -lot.d * 0.18);
        alero.rotation.z = -0.20;
        bGroup.add(alero);
        addFramedWin(bGroup, frontX, baseAbove + lot.h * 0.56, lot.d * 0.16, 0.14, 0.10, 0.016, true);

        // Sloped zinc/teja residential roof with overhanging eaves
        const roof = new THREE.Mesh(unitBox, roofMats[idx % roofMats.length]);
        roof.scale.set(lot.w + 0.14, 0.055, lot.d + 0.14);
        roof.position.y = baseAbove + lot.h + 0.035;
        roof.rotation.z = (idx % 2 === 0 ? 1 : -1) * 0.11;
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
      if (!isFloraSpotClearOfRoadsAndBridges(tx, tz, { pad: 0.42 })) return;
      const tMesh = createHeroNativeTree(sp, sc, idx * 2.1 + 0.9);
      tMesh.position.set(tx, getWalkableGroundY(tx, tz) - 0.02, tz);
      islandGroup.add(tMesh);
      registerTreeCollider(tx, tz, computeTreeTrunkRadius(sp, sc));
    });

    // 4d) Costa Rican houses filling the reclaimed area around the shortened Av. 66B cul-de-sac
    // with authentic rear facades & retaining zócalos overlooking Vía 207's west embankment!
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

      // Grounded dark concrete retaining zócalo extending downward into the west embankment
      const baseAbove = lot.backWall ? 0.10 : 0.035;
      const skirtDepth = 0.14;
      const baseH = baseAbove + skirtDepth;
      const base = new THREE.Mesh(unitBox, retainingMat);
      base.scale.set(lot.w + 0.04, baseH, lot.d + 0.04);
      base.position.y = baseAbove - baseH * 0.5;
      base.receiveShadow = true;
      hGroup.add(base);

      const body = new THREE.Mesh(unitBox, wallMats[(idx + 1) % wallMats.length]);
      body.scale.set(lot.w, lot.h, lot.d);
      body.position.y = baseAbove + lot.h * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      hGroup.add(body);

      const fascia = new THREE.Mesh(unitBox, trimMat);
      fascia.scale.set(lot.w + 0.03, 0.022, lot.d + 0.03);
      fascia.position.y = baseAbove + lot.h - 0.008;
      hGroup.add(fascia);

      // Framed windows on Vía 207 rear (+X), street front (-X), and sides (±Z)
      addFramedWin(hGroup, lot.w * 0.5 + 0.008, baseAbove + lot.h * 0.60, 0, 0.13, 0.095, 0.016, true);
      addFramedWin(hGroup, -lot.w * 0.5 - 0.008, baseAbove + lot.h * 0.58, lot.d * 0.14, 0.12, 0.095, 0.016, true);
      addFramedWin(hGroup, 0, baseAbove + lot.h * 0.58, lot.d * 0.5 + 0.008, 0.12, 0.09, 0.016, false);
      addFramedWin(hGroup, 0, baseAbove + lot.h * 0.58, -lot.d * 0.5 - 0.008, 0.12, 0.09, 0.016, false);

      const roof = new THREE.Mesh(unitBox, roofMats[(idx + 3) % roofMats.length]);
      roof.scale.set(lot.w + 0.12, 0.055, lot.d + 0.12);
      roof.position.y = baseAbove + lot.h + 0.035;
      roof.rotation.z = (idx % 2 === 0 ? 1 : -1) * 0.10;
      roof.castShadow = true;
      roof.receiveShadow = true;
      hGroup.add(roof);

      islandGroup.add(hGroup);
    });

    // 4e) Compact industrial warehouse / bodega on the east side of Vía 207 beside the north end of the Ruta 207 bridge
    // (replaces the non-existent pocket-park plaza opposite Parque Los Saucitos; strictly clear of Vía 207 asphalt)
    {
      const bx = 8.15;
      const bz = 12.15;
      const bw = 0.72;
      const bd = 0.54;
      const bh = 0.44;
      const brot = -0.74;
      const bgy = getWalkableGroundY(bx, bz);

      const bodega = new THREE.Group();
      bodega.name = "bodegaVia207Puente";
      bodega.position.set(bx, bgy, bz);
      bodega.rotation.y = brot;

      const bodegaWallMat = new THREE.MeshStandardMaterial({ color: 0xb9bfc4, roughness: 0.92, metalness: 0.02 });
      const bodegaDadoMat = new THREE.MeshStandardMaterial({ color: 0x6f6e67, roughness: 0.94, metalness: 0.02 });
      const bodegaZincMat = new THREE.MeshStandardMaterial({ color: 0x7d868d, roughness: 0.86, metalness: 0.14 });
      const bodegaDoorMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.78, metalness: 0.22 });

      // Grounded dark concrete foundation plinth extending downward into the bank
      const plinthAbove = 0.030;
      const skirtDepth = 0.22;
      const plinthH = plinthAbove + skirtDepth;
      const plinth = new THREE.Mesh(unitBox, bodegaDadoMat);
      plinth.scale.set(bw + 0.04, plinthH, bd + 0.04);
      plinth.position.y = plinthAbove - plinthH * 0.5;
      plinth.receiveShadow = true;
      plinth.castShadow = false;
      bodega.add(plinth);

      // Main warehouse box + lower concrete block dado band
      const body = new THREE.Mesh(unitBox, bodegaWallMat);
      body.scale.set(bw, bh, bd);
      body.position.y = plinthAbove + bh * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      bodega.add(body);

      const dado = new THREE.Mesh(unitBox, bodegaDadoMat);
      dado.scale.set(bw + 0.014, 0.11, bd + 0.014);
      dado.position.y = plinthAbove + 0.055;
      bodega.add(dado);

      // Gabled corrugated zinc warehouse roof + ridge cap
      const roofY = plinthAbove + bh;
      const rA = new THREE.Mesh(unitBox, bodegaZincMat);
      rA.scale.set(bw + 0.08, 0.028, bd * 0.60);
      rA.position.set(0, roofY + 0.038, bd * 0.23);
      rA.rotation.x = 0.22;
      rA.castShadow = true;
      rA.receiveShadow = true;
      bodega.add(rA);

      const rB = new THREE.Mesh(unitBox, bodegaZincMat);
      rB.scale.set(bw + 0.08, 0.028, bd * 0.60);
      rB.position.set(0, roofY + 0.038, -bd * 0.23);
      rB.rotation.x = -0.22;
      rB.castShadow = true;
      rB.receiveShadow = true;
      bodega.add(rB);

      const ridge = new THREE.Mesh(unitBox, trimMat);
      ridge.scale.set(bw + 0.09, 0.020, 0.036);
      ridge.position.set(0, roofY + 0.075, 0);
      bodega.add(ridge);

      // Compact rolling metal cargo bay door (portón de bodega) facing Vía 207 (-X) + metal canopy
      const rollFrame = new THREE.Mesh(unitBox, railMat);
      rollFrame.scale.set(0.020, 0.24, 0.24);
      rollFrame.position.set(-bw * 0.5 - 0.006, plinthAbove + 0.12, -0.05);
      bodega.add(rollFrame);

      const rollDoor = new THREE.Mesh(unitBox, bodegaDoorMat);
      rollDoor.scale.set(0.026, 0.22, 0.21);
      rollDoor.position.set(-bw * 0.5 - 0.008, plinthAbove + 0.112, -0.05);
      bodega.add(rollDoor);

      const bayCanopy = new THREE.Mesh(unitBox, bodegaZincMat);
      bayCanopy.scale.set(0.11, 0.018, 0.28);
      bayCanopy.position.set(-bw * 0.5 - 0.055, plinthAbove + 0.26, -0.05);
      bayCanopy.rotation.z = 0.16;
      bayCanopy.castShadow = false;
      bodega.add(bayCanopy);

      // Side pedestrian metal door
      const sideDoor = new THREE.Mesh(unitBox, bodegaDoorMat);
      sideDoor.scale.set(0.020, 0.15, 0.08);
      sideDoor.position.set(-bw * 0.5 - 0.006, plinthAbove + 0.075, 0.15);
      bodega.add(sideDoor);

      // High clerestory warehouse ventilation windows along upper walls
      for (const lz of [-0.13, 0.13]) {
        addFramedWin(bodega, -bw * 0.5 - 0.008, plinthAbove + bh - 0.08, lz, 0.11, 0.052, 0.014, true);
        addFramedWin(bodega, bw * 0.5 + 0.008, plinthAbove + bh - 0.08, lz, 0.11, 0.052, 0.014, true);
      }
      for (const lx of [-0.18, 0.18]) {
        addFramedWin(bodega, lx, plinthAbove + bh - 0.08, bd * 0.5 + 0.008, 0.14, 0.052, 0.014, false);
        addFramedWin(bodega, lx, plinthAbove + bh - 0.08, -bd * 0.5 - 0.008, 0.14, 0.052, 0.014, false);
      }

      if (nav && typeof nav.stampBuildingObstacle === "function") {
        nav.stampBuildingObstacle(bx, bz, 0.36, 0.34);
      }
      islandGroup.add(bodega);
    }

    landmarkGroup.add(islandGroup);
    ruta207IslandGroup = islandGroup;
  }



  // Warm ambient night glow lights at Central Park campfire & Boulevard
  const campNightLight = new THREE.PointLight(0xff9e44, 0, 4.5, 1.6);
  campNightLight.position.set(campCenter.x, campCenter.y + 0.45, campCenter.z);
  campNightLight.visible = false;
  landmarkGroup.add(campNightLight);
  nightGlowLights.push(campNightLight);

  const blvdLight = new THREE.PointLight(0xfde68a, 0, 5.0, 1.5);
  blvdLight.position.set(getBoulevardCenterX(-1.5), 1.75, -1.5);
  blvdLight.visible = false;
  landmarkGroup.add(blvdLight);
  nightGlowLights.push(blvdLight);

  scene.add(landmarkGroup);
  return {
    landmarkGroup,
    okayamaGroup,
    eastOkayamaGroup,
    ruta207IslandGroup,
  };
}

let _walkerInstMeshes = null;
const _walkerHiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
const _walkerColorTmp = new THREE.Color();

function syncWalkerInstances(w, visible, dirtyFlags) {
  if (!w || !w.parts || !w.parts.length) return;
  if (visible) {
    w.mesh.updateMatrixWorld(true);
    for (let j = 0; j < w.parts.length; j++) {
      const part = w.parts[j];
      part.inst.setMatrixAt(part.idx, part.node.matrixWorld);
      if (dirtyFlags) dirtyFlags[part.kind] = true;
    }
  } else {
    for (let j = 0; j < w.parts.length; j++) {
      const part = w.parts[j];
      part.inst.setMatrixAt(part.idx, _walkerHiddenMatrix);
      if (dirtyFlags) dirtyFlags[part.kind] = true;
    }
  }
}

export function initNeighborhoodWalkers() {
  const pedCtx = getPedestrianSafetyCtx();
  const walkerCount = isCoarsePointerDevice() ? 28 : 60;
  const assignments = buildVerifiedSidewalkRoutes(pedCtx, walkerCount, 33109);

  // Shared lightweight geometries batched into 4 InstancedMeshes (box, head, cyl, shadow)
  // -> drops ~555 individual meshes (180 shadow meshes) down to 4 draw calls while keeping
  //    exact limb articulation, per-part colors, and w.mesh.position/visible collisions.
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

  const walkerGroup = new THREE.Group();
  walkerGroup.name = "neighborhoodWalkerGroup";
  neighborhoodWalkers.length = 0;

  const stagedParts = { box: [], head: [], cyl: [], shadow: [] };
  const addPartNode = (kind, parent, wParts, { px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, colorHex = 0xffffff }) => {
    const node = new THREE.Object3D();
    node.position.set(px, py, pz);
    if (rx || ry || rz) node.rotation.set(rx, ry, rz);
    node.scale.set(sx, sy, sz);
    parent.add(node);
    const rec = { kind, node, colorHex, inst: null, idx: stagedParts[kind].length };
    stagedParts[kind].push(rec);
    wParts.push(rec);
    return node;
  };

  for (let i = 0; i < assignments.length; i++) {
    const assign = assignments[i];
    const p = assign.profile;
    const g = new THREE.Group();
    const wParts = [];

    if (shadowMat) {
      addPartNode("shadow", g, wParts, { py: 0.005, rx: -Math.PI * 0.5 });
    }

    // Inner body group enables natural forward lean (runners/seniors) & height variation synced with AVATAR_SCALE
    const body = new THREE.Group();
    body.scale.setScalar(p.scale * NEIGHBORHOOD_WALKER_BASE_SCALE);
    body.rotation.x = p.lean;
    g.add(body);

    // Articulated limbs (pivoted at hip/shoulder)
    const legL = new THREE.Group();
    legL.position.set(-0.012, 0.068, 0);
    addPartNode("box", legL, wParts, { py: -0.034, sx: 0.019, sy: 0.068, sz: 0.022, colorHex: p.pantsColor });

    const legR = new THREE.Group();
    legR.position.set(0.012, 0.068, 0);
    addPartNode("box", legR, wParts, { py: -0.034, sx: 0.019, sy: 0.068, sz: 0.022, colorHex: p.pantsColor });

    addPartNode("box", body, wParts, { py: 0.101, sx: 0.052, sy: 0.066, sz: 0.034, colorHex: p.shirtColor });

    const armL = new THREE.Group();
    armL.position.set(-0.034, 0.128, 0);
    addPartNode("box", armL, wParts, { py: -0.026, sx: 0.016, sy: 0.056, sz: 0.018, colorHex: p.shirtColor });

    const armR = new THREE.Group();
    armR.position.set(0.034, 0.128, 0);
    addPartNode("box", armR, wParts, { py: -0.026, sx: 0.016, sy: 0.056, sz: 0.018, colorHex: p.shirtColor });

    addPartNode("head", body, wParts, { py: 0.156, sx: 0.042, sy: 0.042, sz: 0.042, colorHex: p.skinColor });

    body.add(legL, legR, armL, armR);

    // Optional Scout neckerchief
    if (p.scarfColor) {
      addPartNode("box", body, wParts, { py: 0.132, pz: 0.004, sx: 0.048, sy: 0.014, sz: 0.040, colorHex: p.scarfColor });
    }

    // Varied headwear: cap, sunhat, ponytail, or short hair
    if (p.headwear === "cap" || p.headwear === "sunhat") {
      const isSunhat = p.headwear === "sunhat";
      addPartNode("cyl", body, wParts, { py: 0.174, sx: 0.024, sy: 0.016, sz: 0.024, colorHex: p.hatColor });
      addPartNode("cyl", body, wParts, {
        py: 0.168,
        pz: isSunhat ? 0 : 0.009,
        sx: isSunhat ? 0.042 : 0.030,
        sy: 0.005,
        sz: isSunhat ? 0.042 : 0.034,
        colorHex: p.hatColor,
      });
    } else if (p.headwear === "ponytail") {
      addPartNode("head", body, wParts, { py: 0.163, pz: -0.005, sx: 0.045, sy: 0.038, sz: 0.042, colorHex: p.hairColor });
      addPartNode("head", body, wParts, { py: 0.148, pz: -0.026, sx: 0.020, sy: 0.032, sz: 0.020, colorHex: p.hairColor });
    } else {
      addPartNode("head", body, wParts, { py: 0.164, pz: -0.004, sx: 0.044, sy: 0.036, sz: 0.042, colorHex: p.hairColor });
    }

    // Archetype props: backpack, shopping tote bag, or walking cane
    if (p.prop === "backpack") {
      addPartNode("box", body, wParts, { py: 0.104, pz: -0.025, sx: 0.040, sy: 0.052, sz: 0.022, colorHex: p.propColor });
    } else if (p.prop === "tote") {
      addPartNode("box", body, wParts, { px: 0.045, py: 0.072, pz: 0.008, sx: 0.018, sy: 0.036, sz: 0.034, colorHex: p.propColor });
    } else if (p.prop === "cane") {
      addPartNode("cyl", body, wParts, { px: 0.044, py: 0.048, pz: 0.018, rx: 0.08, sx: 0.0045, sy: 0.095, sz: 0.0045, colorHex: 0x5c3a21 });
    }

    // Mini camera flash prop for occasional tourist/neighbor photos (hidden 99.9% of the time)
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
      parts: wParts,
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

  // Build shared InstancedMeshes for all walker parts (4 draw calls total, 0 shadow draws)
  const buildWalkerInst = (kind, geo, mat, useColor) => {
    const list = stagedParts[kind];
    if (!list.length || !mat) return null;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    inst.name = `neighborhoodWalkers_${kind}`;
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = false;
    for (let k = 0; k < list.length; k++) {
      list[k].inst = inst;
      if (useColor) {
        _walkerColorTmp.setHex(list[k].colorHex);
        inst.setColorAt(k, _walkerColorTmp);
      }
    }
    if (useColor && inst.instanceColor) inst.instanceColor.needsUpdate = true;
    walkerGroup.add(inst);
    return inst;
  };

  _walkerInstMeshes = {
    box: buildWalkerInst("box", boxGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.76 }), true),
    head: buildWalkerInst("head", headGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 }), true),
    cyl: buildWalkerInst("cyl", cylGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.76 }), true),
    shadow: buildWalkerInst("shadow", shadowGeo, shadowMat, false),
  };

  for (let i = 0; i < neighborhoodWalkers.length; i++) {
    syncWalkerInstances(neighborhoodWalkers[i], true, null);
  }
  Object.values(_walkerInstMeshes).forEach((inst) => {
    if (inst) inst.instanceMatrix.needsUpdate = true;
  });

  scene.add(walkerGroup);
}

export function updateNeighborhoodWalkers(dt, elapsed, cullCtx = null) {
  const pedCtx = getPedestrianSafetyCtx();
  const frameTick = cullCtx && Number.isFinite(cullCtx.frameTick) ? cullCtx.frameTick : 0;
  const dirtyFlags = { box: false, head: false, cyl: false, shadow: false };

  for (let i = 0; i < neighborhoodWalkers.length; i++) {
    const w = neighborhoodWalkers[i];
    const cullState = evaluateEntityCullState(w.lastSafeX, w.lastSafeZ, cullCtx);

    if (cullState === "sleep_hidden") {
      if (w.mesh.visible) {
        w.mesh.visible = false;
        syncWalkerInstances(w, false, dirtyFlags);
      }
      w._sleepDt = 0;
      continue;
    }
    const justRevealed = !w.mesh.visible;
    if (justRevealed) w.mesh.visible = true;

    const isThrottled = cullState === "throttle";
    if (isThrottled && !justRevealed) {
      w._sleepDt = (w._sleepDt || 0) + dt;
      if (((frameTick + i) & 3) !== 0) {
        continue;
      }
    }

    const stepDt = isThrottled ? Math.min(w._sleepDt || dt, 0.25) : Math.min(dt + (w._sleepDt || 0), 0.12);
    w._sleepDt = 0;

    if (w.pauseTimer > 0) {
      w.pauseTimer -= stepDt;
      if (isThrottled) {
        if (w.photoFlash.visible) w.photoFlash.visible = false;
        if (justRevealed) syncWalkerInstances(w, true, dirtyFlags);
        continue;
      }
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
      syncWalkerInstances(w, true, dirtyFlags);
      continue;
    }

    if (w.photoFlash.visible) w.photoFlash.visible = false;
    w.pauseCooldown -= stepDt;

    const prevX = w.lastSafeX;
    const prevZ = w.lastSafeZ;
    const next = advanceWalkerOnRoute(w, stepDt);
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

    let bob = 0;
    if (!isThrottled) {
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
      bob =
        Math.abs(Math.sin(stride)) *
        (w.strideAmp > 0.7 ? 0.017 : 0.011) *
        NEIGHBORHOOD_WALKER_BASE_SCALE;
      const swing = Math.sin(stride) * w.strideAmp;
      w.legL.rotation.x = swing;
      w.legR.rotation.x = -swing;
      w.armL.rotation.x = -swing * 0.72;
      w.armR.rotation.x = swing * 0.72;
    }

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
    syncWalkerInstances(w, true, dirtyFlags);
  }

  if (_walkerInstMeshes) {
    if (dirtyFlags.box && _walkerInstMeshes.box) _walkerInstMeshes.box.instanceMatrix.needsUpdate = true;
    if (dirtyFlags.head && _walkerInstMeshes.head) _walkerInstMeshes.head.instanceMatrix.needsUpdate = true;
    if (dirtyFlags.cyl && _walkerInstMeshes.cyl) _walkerInstMeshes.cyl.instanceMatrix.needsUpdate = true;
    if (dirtyFlags.shadow && _walkerInstMeshes.shadow) _walkerInstMeshes.shadow.instanceMatrix.needsUpdate = true;
  }
}

export function initParkFauna() {
  const rng = createSeededRng(91204);
  const faunaGroup = new THREE.Group();
  faunaGroup.name = "faunaGroup";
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

export function updateParkFauna(dt, elapsed, cullCtx = null) {
  const frameTick = cullCtx && Number.isFinite(cullCtx.frameTick) ? cullCtx.frameTick : 0;

  for (let i = 0; i < parkFauna.length; i++) {
    const f = parkFauna[i];
    const cullState = evaluateEntityCullState(f.cx, f.cz, cullCtx);

    if (cullState === "sleep_hidden") {
      if (f.mesh.visible) f.mesh.visible = false;
      f._sleepDt = 0;
      continue;
    }
    if (!f.mesh.visible) f.mesh.visible = true;

    const isThrottled = cullState === "throttle";
    if (isThrottled) {
      f._sleepDt = (f._sleepDt || 0) + dt;
      if (((frameTick + i) & 3) !== 0) {
        continue;
      }
    }

    const stepDt = isThrottled ? Math.min(f._sleepDt || dt, 0.25) : Math.min(dt + (f._sleepDt || 0), 0.12);
    f._sleepDt = 0;

    f.ang += f.speed * stepDt;
    const x = f.cx + Math.cos(f.ang) * f.radius;
    const z = f.cz + Math.sin(f.ang) * f.radius;
    const y = f.baseY + Math.sin(elapsed * (f.kind === "bird" ? 1.8 : 4.2) + f.phase) * (f.kind === "bird" ? 0.12 : 0.06);
    f.mesh.position.set(x, y, z);
    f.mesh.rotation.y = Math.atan2(-Math.sin(f.ang) * f.speed, Math.cos(f.ang) * f.speed);

    if (!isThrottled) {
      const flap = Math.sin(elapsed * (f.kind === "bird" ? 10 : 18) + f.phase) * (f.kind === "bird" ? 0.45 : 0.75);
      f.wingL.rotation.z = flap;
      f.wingR.rotation.z = -flap;
    }
  }
}

// Animate simulated group peers strictly along safe sidewalk/park paths (never asphalt streets)
export function updateSimulatedPeers(dt, elapsed, cullCtx = null) {
  const pedCtx = getPedestrianSafetyCtx();
  const frameTick = cullCtx && Number.isFinite(cullCtx.frameTick) ? cullCtx.frameTick : 0;

  peerActors.forEach((peer, idx) => {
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

    const cullState = evaluateEntityCullState(peer.current.x, peer.current.z, cullCtx);
    const isNear = cullState === "full";
    if (!isNear && ((frameTick + idx) & 3) !== 0) {
      projectToScreen(peer.mesh.position, peer.label, 0.24, { kind: "npc" });
      return;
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
    if (isNear) {
      animateScoutAvatar(peer.mesh, peerMoved, false, dt, elapsed + peer.phase);
    }
    projectToScreen(peer.mesh.position, peer.label, 0.24, { kind: "npc" });
  });
}
