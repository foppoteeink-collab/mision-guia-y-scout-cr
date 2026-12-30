import * as THREE from "three";
import { CENTRAL_PARK_BOUNDS, NAV_RES } from "../config/constants.js";
import {
  createTropicalUnderstoryGeometries,
  getSharedFoliageMaterial,
} from "./costaRicanFlora.js";
import { registerCityPropEntries } from "./cityProps.js";
import { mergeStaticGroupByMaterial } from "./staticBatcher.js";
import {
  AV66_WEST_SLOPE,
  AV66_EAST_SLOPE,
  AV68_SLOPE,
  BOULEVARD_END_ENTRANCE_HALF_WIDTH,
  BOULEVARD_END_Z,
  RUTA_207_AV66_X,
  RUTA_207_HALF_WIDTH,
  createSeededRng,
  getAv60EastCenterZ,
  getAv66WestCenterZ,
  getAv66EastCenterZ,
  getAv68CenterZ,
  getBoulevardCenterX,
  getCalle35CenterX,
  getCalle43CenterX,
  getCalle45CenterX,
  getCalle45ACenterX,
  getCalle47CenterX,
  getDiag66CenterX,
  getDiag66ElevationOffset,
  getRuta207SectorCenterX,
  isInBoulevardMedian,
  isInCalle47Via207Block,
  isInCentralPark,
  isInChurchLot,
  isInMiniPlanche,
  isInTiribiTributaryWater,
  isInTiribiWater,
  isInTiribiWaterwayBlocked,
} from "./geometry.js";
import {
  DEFAULT_TOTAL_VEHICLES,
  IMMINENT_DEADLOCK_THRESHOLD,
  INTERSECTION_BOX_RADIUS,
  LA_PERI_BUS_STOPS,
  LA_PERI_ROUTE_NAME,
  SIGNAL_SLOW_DIST,
  STOP_SIGN_PAUSE_S,
  STUCK_RELEASE_THRESHOLD,
  STUCK_RELEASE_WINDOW,
  UNIVERSAL_STOP_LINE_DIST,
  buildConnectedRoadGraph,
  buildTurnTransitionPoints,
  pickNextEdge,
  buildRoamingFleetPlan,
  computeLaneArcLengths,
  computeTurnEntryTrim,
  clampPointInsideAsphalt,
  computeEdgeCruiseSpeed,
  computeIdmAcceleration,
  computeVehicleTargetSpeed,
  createIntersectionReservationManager,
  evaluateBusStopControl,
  evaluateMutualImminentDeadlock,
  evaluateTrafficLightPhase,
  getVehicleColliderDimensions,
  getVehicleScale,
  isMultiStreetJunction,
  isPlayerInCrosswalkZone,
  resolvePlayerVehicleCollision,
} from "./trafficPlan.js";
import { getStoneMasonryMaps, getWoodPlankMaps } from "./proceduralTextures.js";
import { isCoarsePointerDevice } from "./sceneSetup.js";
import {
  WORLD_PALETTE,
  clampAlbedoHex,
  getUnifiedGlassMat,
  getContactShadowPlaneGeo,
  getContactShadowMaterial,
} from "./artDirection.js";

// =========================================================================
// PHASE 3: PARKED CARS (PARK PERIMETER + HOUSE COCHERAS) & LIVE TRAFFIC
// =========================================================================
// =========================================================================
// SHARED VEHICLE GEOMETRIES, MATERIALS & "LA PERI" BUS SIGN TEXTURE CACHE
// =========================================================================
function createBeveledProfileGeometry(
  points2D,
  { bevelThickness = 0.075, bevelSize = 0.036, bevelSegments = 1, curveSegments = 2 } = {}
) {
  const shape = new THREE.Shape();
  shape.moveTo(points2D[0][0], points2D[0][1]);
  for (let i = 1; i < points2D.length; i++) {
    shape.lineTo(points2D[i][0], points2D[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1,
    bevelEnabled: bevelSegments > 0,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments,
  });
  // Map 2D X -> +Z (vehicle forward), 2D Y -> +Y (up), extrusion depth -> X (width)
  geo.rotateY(-Math.PI * 0.5);
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const cx = (bb.min.x + bb.max.x) * 0.5;
  const cy = (bb.min.y + bb.max.y) * 0.5;
  const cz = (bb.min.z + bb.max.z) * 0.5;
  const sx = Math.max(1e-5, bb.max.x - bb.min.x);
  const sy = Math.max(1e-5, bb.max.y - bb.min.y);
  const sz = Math.max(1e-5, bb.max.z - bb.min.z);
  geo.translate(-cx, -cy, -cz);
  geo.scale(1 / sx, 1 / sy, 1 / sz);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

function createRecessedTireGeometry(radialSegments = 14) {
  // Lathe revolved around Y then rotated to X-axle: beveled rubber shoulders + recessed inner rim dish
  const profile = [
    new THREE.Vector2(0.0, -0.35),
    new THREE.Vector2(0.34, -0.35),
    new THREE.Vector2(0.40, -0.50),
    new THREE.Vector2(0.47, -0.48),
    new THREE.Vector2(0.50, -0.36),
    new THREE.Vector2(0.50, 0.36),
    new THREE.Vector2(0.47, 0.48),
    new THREE.Vector2(0.40, 0.50),
    new THREE.Vector2(0.34, 0.35),
    new THREE.Vector2(0.0, 0.35),
  ];
  const geo = new THREE.LatheGeometry(profile, radialSegments);
  geo.rotateZ(Math.PI * 0.5);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

function createWheelArchGeometry(segments = 8) {
  // Semi-circular dark fender arch framing the upper half of each wheel
  const outerR = 0.50;
  const innerR = 0.36;
  const shape = new THREE.Shape();
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segments; i >= 0; i--) {
    const a = (i / segments) * Math.PI;
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  geo.translate(0, 0, -0.5);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const cy = (bb.min.y + bb.max.y) * 0.5;
  const sy = Math.max(1e-5, bb.max.y - bb.min.y);
  geo.translate(0, -cy, 0);
  geo.scale(1, 1 / sy, 1);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

function createSideTriangleGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, -0.5);
  shape.lineTo(0.5, -0.5);
  shape.lineTo(0, 0.5);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  geo.translate(0, 0, -0.5);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function buildSharedVehicleGeometries() {
  const wheelCyl = createRecessedTireGeometry(14);

  // Recessed metallic alloy rim seated inside the tire dish (0.82 < 1.00 tire width)
  const rimCyl = new THREE.CylinderGeometry(0.30, 0.30, 0.82, 10);
  rimCyl.rotateZ(Math.PI * 0.5);

  const spareWheelCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  spareWheelCyl.rotateX(Math.PI * 0.5);

  const roundLightCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  roundLightCyl.rotateX(Math.PI * 0.5);

  // Lower body beveled side profiles (normalized to exact [-0.5, 0.5]^3)
  const chassisSedan = createBeveledProfileGeometry(
    [
      [-0.50, -0.34],
      [-0.43, -0.50],
      [0.43, -0.50],
      [0.50, -0.30],
      [0.50, 0.08],
      [0.43, 0.26],
      [0.14, 0.50],
      [-0.27, 0.50],
      [-0.46, 0.36],
      [-0.50, 0.14],
    ],
    { bevelThickness: 0.08, bevelSize: 0.04, bevelSegments: 1 }
  );

  const chassisHatch = createBeveledProfileGeometry(
    [
      [-0.50, -0.34],
      [-0.42, -0.50],
      [0.42, -0.50],
      [0.50, -0.30],
      [0.50, 0.10],
      [0.43, 0.28],
      [0.21, 0.50],
      [-0.44, 0.50],
      [-0.50, 0.30],
    ],
    { bevelThickness: 0.08, bevelSize: 0.04, bevelSegments: 1 }
  );

  const chassisSuv = createBeveledProfileGeometry(
    [
      [-0.50, -0.32],
      [-0.41, -0.50],
      [0.41, -0.50],
      [0.50, -0.28],
      [0.50, 0.22],
      [0.44, 0.40],
      [0.16, 0.50],
      [-0.47, 0.50],
      [-0.50, 0.34],
    ],
    { bevelThickness: 0.075, bevelSize: 0.038, bevelSegments: 1 }
  );

  // Upper greenhouse/cabin beveled profiles with real windshield rake & soft rooflines
  const cabinSedan = createBeveledProfileGeometry(
    [
      [-0.50, -0.50],
      [0.50, -0.50],
      [0.24, 0.34],
      [0.13, 0.48],
      [-0.14, 0.50],
      [-0.28, 0.42],
    ],
    { bevelThickness: 0.09, bevelSize: 0.036, bevelSegments: 1 }
  );

  const cabinTaxi = createBeveledProfileGeometry(
    [
      [-0.50, -0.50],
      [0.50, -0.50],
      [0.28, 0.36],
      [0.17, 0.50],
      [-0.22, 0.50],
      [-0.34, 0.38],
    ],
    { bevelThickness: 0.09, bevelSize: 0.036, bevelSegments: 1 }
  );

  const cabinHatch = createBeveledProfileGeometry(
    [
      [-0.50, -0.50],
      [0.50, -0.50],
      [0.25, 0.38],
      [0.14, 0.50],
      [-0.34, 0.48],
      [-0.43, 0.34],
    ],
    { bevelThickness: 0.09, bevelSize: 0.036, bevelSegments: 1 }
  );

  const cabinSuv = createBeveledProfileGeometry(
    [
      [-0.50, -0.50],
      [0.50, -0.50],
      [0.32, 0.38],
      [0.22, 0.50],
      [-0.40, 0.50],
      [-0.46, 0.36],
    ],
    { bevelThickness: 0.08, bevelSize: 0.034, bevelSegments: 1 }
  );

  const cabinPickup = createBeveledProfileGeometry(
    [
      [-0.50, -0.50],
      [0.50, -0.50],
      [0.24, 0.38],
      [0.12, 0.50],
      [-0.44, 0.50],
      [-0.50, 0.36],
    ],
    { bevelThickness: 0.08, bevelSize: 0.034, bevelSegments: 1 }
  );

  const cabinTruck = createBeveledProfileGeometry(
    [
      [-0.50, -0.50],
      [0.50, -0.50],
      [0.48, 0.04],
      [0.34, 0.42],
      [0.22, 0.50],
      [-0.46, 0.50],
      [-0.50, 0.40],
    ],
    { bevelThickness: 0.075, bevelSize: 0.032, bevelSegments: 1 }
  );

  const hoodWedge = createBeveledProfileGeometry(
    [
      [-0.50, -0.50],
      [0.50, -0.50],
      [0.48, 0.04],
      [0.24, 0.34],
      [-0.50, 0.50],
    ],
    { bevelThickness: 0.08, bevelSize: 0.035, bevelSegments: 1 }
  );

  const busBodyLower = createBeveledProfileGeometry(
    [
      [-0.50, -0.42],
      [-0.47, -0.50],
      [0.47, -0.50],
      [0.50, -0.40],
      [0.50, 0.46],
      [0.48, 0.50],
      [-0.48, 0.50],
      [-0.50, 0.46],
    ],
    { bevelThickness: 0.055, bevelSize: 0.025, bevelSegments: 1 }
  );

  const busBodyUpper = createBeveledProfileGeometry(
    [
      [-0.50, -0.50],
      [0.50, -0.50],
      [0.48, 0.28],
      [0.42, 0.47],
      [0.34, 0.50],
      [-0.44, 0.50],
      [-0.50, 0.40],
    ],
    { bevelThickness: 0.07, bevelSize: 0.03, bevelSegments: 2 }
  );

  const cargoBox = createBeveledProfileGeometry(
    [
      [-0.50, -0.46],
      [-0.46, -0.50],
      [0.46, -0.50],
      [0.50, -0.46],
      [0.50, 0.46],
      [0.46, 0.50],
      [-0.46, 0.50],
      [-0.50, 0.46],
    ],
    { bevelThickness: 0.045, bevelSize: 0.022, bevelSegments: 1 }
  );

  const bumperBar = createBeveledProfileGeometry(
    [
      [-0.50, -0.36],
      [-0.36, -0.50],
      [0.36, -0.50],
      [0.50, -0.36],
      [0.50, 0.36],
      [0.36, 0.50],
      [-0.36, 0.50],
      [-0.50, 0.36],
    ],
    { bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 1 }
  );

  return {
    unitBox: new THREE.BoxGeometry(1, 1, 1),
    wheelCyl,
    rimCyl,
    spareWheelCyl,
    roundLightCyl,
    wheelArch: createWheelArchGeometry(8),
    chassisSedan,
    chassisHatch,
    chassisSuv,
    cabinSedan,
    cabinTaxi,
    cabinHatch,
    cabinSuv,
    cabinPickup,
    cabinTruck,
    hoodWedge,
    busBodyLower,
    busBodyUpper,
    cargoBox,
    bumperBar,
    taxiTriangle: createSideTriangleGeometry(),
    tubeCyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
    helmetSphere: new THREE.SphereGeometry(0.5, 10, 8),
    signPlane: new THREE.PlaneGeometry(1, 1),
    contactShadowPlane: getContactShadowPlaneGeo(),
  };
}

export const sharedVehicleGeometries = buildSharedVehicleGeometries();

let _sharedVehicleMaterials = null;
const _paintMaterialCache = new Map();
let _vehicleWindshieldTex = null;
let _vehicleWindshieldTexInit = false;
let _vehicleGrilleTex = null;
let _vehicleGrilleTexInit = false;
let _headlightBeamGeo = null;
let _headlightBeamMat = null;
let _activeHeadlightBeamMesh = null;
let _trafficTimeOfDay = "day";
const _beamDummy = new THREE.Object3D();

/**
 * Shared 64x64 procedural windshield glass reflection texture (sky sheen + diagonal glare + rubber trim).
 * Node-safe: returns null when document/canvas 2D context is unavailable.
 */
function getVehicleWindshieldTexture() {
  if (_vehicleWindshieldTexInit) return _vehicleWindshieldTex;
  _vehicleWindshieldTexInit = true;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0.0, "#dceffc");
  grad.addColorStop(0.42, "#9bc2dc");
  grad.addColorStop(0.82, "#5b7d99");
  grad.addColorStop(1.0, "#3c546b");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Twin stylized diagonal sky-reflection bands
  ctx.fillStyle = "rgba(255, 255, 255, 0.34)";
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(26, 0);
  ctx.lineTo(6, 46);
  ctx.lineTo(0, 34);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
  ctx.beginPath();
  ctx.moveTo(32, 0);
  ctx.lineTo(40, 0);
  ctx.lineTo(14, 58);
  ctx.lineTo(8, 58);
  ctx.closePath();
  ctx.fill();

  // Thin dark rubber gasket frame
  ctx.strokeStyle = "rgba(18, 24, 34, 0.62)";
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, size - 3, size - 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 2;
  _vehicleWindshieldTex = tex;
  return tex;
}

/**
 * Shared 64x64 procedural slatted radiator grille texture (crisp horizontal ribs + chrome lip).
 * Node-safe: returns null when document/canvas 2D context is unavailable.
 */
function getVehicleGrilleTexture() {
  if (_vehicleGrilleTexInit) return _vehicleGrilleTex;
  _vehicleGrilleTexInit = true;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#525b68";
  ctx.fillRect(0, 0, size, size);
  for (let y = 6; y < size - 4; y += 10) {
    ctx.fillStyle = "#1a2028";
    ctx.fillRect(4, y, size - 8, 5);
    ctx.fillStyle = "rgba(220, 230, 242, 0.34)";
    ctx.fillRect(4, y + 5, size - 8, 2);
  }
  ctx.strokeStyle = "rgba(215, 224, 236, 0.42)";
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  _vehicleGrilleTex = tex;
  return tex;
}

/**
 * Applies Diorama Tico Vivo stylized car paint finish (subtle vertical roof-highlight / rocker-AO gradient
 * + cheap Fresnel clearcoat sky glint scaled by lighting so cars never glow at night).
 */
function applyStylizedCarPaintShader(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vCarLocalY;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vCarLocalY = position.y;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vCarLocalY;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float carVT = clamp(vCarLocalY + 0.5, 0.0, 1.0);
        vec3 carGrad = mix(vec3(0.83, 0.85, 0.90), vec3(1.11, 1.10, 1.07), smoothstep(0.05, 0.92, carVT));
        diffuseColor.rgb *= carGrad;`
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        float carNdotV = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
        float carFresnel = pow(1.0 - carNdotV, 3.0) * smoothstep(-0.2, 0.6, normal.y);
        float carLit = clamp(dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.333)), 0.0, 1.0);
        reflectedLight.directSpecular += vec3(0.86, 0.94, 1.0) * (carFresnel * 0.24 * carLit);`
      );
  };
  material.customProgramCacheKey = () => "vehicle_paint_diorama_v2";
  return material;
}

function getHeadlightBeamGeometry() {
  if (_headlightBeamGeo) return _headlightBeamGeo;
  // Flat trapezoidal cone lying on Y=0 extending along +Z (origin at z=0, far edge at z=1)
  const positions = new Float32Array([
    -0.16, 0, 0,
    -0.52, 0, 1,
     0.52, 0, 1,
    -0.16, 0, 0,
     0.52, 0, 1,
     0.16, 0, 0,
  ]);
  const uvs = new Float32Array([
    0.34, 1,
    0.00, 0,
    1.00, 0,
    0.34, 1,
    1.00, 0,
    0.66, 1,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  _headlightBeamGeo = geo;
  return geo;
}

function createHeadlightBeamTexture() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  // Radial warm-white cone starting near the headlamp (top-center y=10) fading softly outward
  const grad = ctx.createRadialGradient(64, 14, 3, 64, 62, 62);
  grad.addColorStop(0.0, "rgba(255, 248, 224, 0.92)");
  grad.addColorStop(0.28, "rgba(255, 238, 186, 0.50)");
  grad.addColorStop(0.65, "rgba(255, 226, 152, 0.14)");
  grad.addColorStop(1.0, "rgba(255, 218, 132, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function getHeadlightBeamMaterial() {
  if (_headlightBeamMat) return _headlightBeamMat;
  const beamTex = createHeadlightBeamTexture();
  _headlightBeamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xfff4d2,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return _headlightBeamMat;
}

function getHeadlightBeamProfile(kind) {
  if (kind === "bus") {
    return { frontZ: 0.242, lateralX: 0.050, width: 0.22, length: 0.58, splay: 0.06 };
  }
  if (kind === "truck") {
    return { frontZ: 0.181, lateralX: 0.038, width: 0.19, length: 0.48, splay: 0.06 };
  }
  if (kind === "pickup" || kind === "suv") {
    return { frontZ: 0.120, lateralX: 0.035, width: 0.17, length: 0.42, splay: 0.06 };
  }
  if (kind === "moto") {
    return { frontZ: 0.060, lateralX: 0.004, width: 0.11, length: 0.30, splay: 0.02 };
  }
  return { frontZ: 0.104, lateralX: 0.032, width: 0.16, length: 0.38, splay: 0.05 };
}

function writeVehicleHeadlightBeamMatrices(beamMesh, beamBaseIndex, x, y, z, rotY, kind, vehicleScale) {
  if (!beamMesh) return;
  const prof = getHeadlightBeamProfile(kind);
  const s = vehicleScale || 1;
  const cR = Math.cos(rotY);
  const sR = Math.sin(rotY);
  const fz = prof.frontZ * s;
  const lx = prof.lateralX * s;
  const bw = prof.width * s;
  const bl = prof.length * s;
  const beamY = y + 0.0055;

  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const sign = sideIdx === 0 ? -1 : 1;
    const ox = sign * lx;
    const wx = x + ox * cR + fz * sR;
    const wz = z - ox * sR + fz * cR;
    _beamDummy.position.set(wx, beamY, wz);
    _beamDummy.rotation.set(0, rotY + sign * prof.splay, 0);
    _beamDummy.scale.set(bw, 1, bl);
    _beamDummy.updateMatrix();
    beamMesh.setMatrixAt(beamBaseIndex + sideIdx, _beamDummy.matrix);
  }
}

export function setTrafficTimeOfDay(mode = "day") {
  _trafficTimeOfDay = mode === "night" || mode === "dusk" ? mode : "day";
  const isNight = _trafficTimeOfDay === "night";
  const isDusk = _trafficTimeOfDay === "dusk";
  const visible = isNight || isDusk;
  const mat = getHeadlightBeamMaterial();
  mat.opacity = isNight ? 0.46 : isDusk ? 0.28 : 0;
  if (_activeHeadlightBeamMesh) {
    _activeHeadlightBeamMesh.visible = visible;
  }
  if (_sharedVehicleMaterials) {
    _sharedVehicleMaterials.headlight.emissiveIntensity = isNight ? 2.35 : isDusk ? 1.45 : 0.45;
    _sharedVehicleMaterials.taillight.emissiveIntensity = isNight ? 1.95 : isDusk ? 1.25 : 0.42;
    _sharedVehicleMaterials.glass.color.setHex(
      clampAlbedoHex(isNight ? 0x1e304a : isDusk ? 0x4d5b7a : 0x3f6788)
    );
  }
}

function hexToCss(hex) {
  return `#${clampAlbedoHex(hex).toString(16).padStart(6, "0")}`;
}

function createLaPeriSignTexture() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // Dark LED destination board background (clamped diorama albedo)
  ctx.fillStyle = hexToCss(0x141b29);
  ctx.fillRect(0, 0, 256, 64);

  // Centered amber frame
  ctx.strokeStyle = hexToCss(0xd99b26);
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 56);

  // Centered "LA PERI" route title
  ctx.fillStyle = hexToCss(0xe6cf5a);
  ctx.font = "900 38px system-ui, -apple-system, 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(LA_PERI_ROUTE_NAME, canvas.width * 0.5, canvas.height * 0.5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const _busStopSignTexCache = new Map();
function getBusStopSignTexture(title = "PARADA LA PERI", subtitle = "BULEVAR C. 39") {
  const key = `${title}|${subtitle}`;
  if (_busStopSignTexCache.has(key)) return _busStopSignTexCache.get(key);
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    _busStopSignTexCache.set(key, null);
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) {
    _busStopSignTexCache.set(key, null);
    return null;
  }

  ctx.fillStyle = hexToCss(0x20262e);
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = hexToCss(0xd6ae38);
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 140);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (subtitle) {
    ctx.fillStyle = hexToCss(0xded8ce);
    ctx.font = "900 40px system-ui, -apple-system, 'Segoe UI', sans-serif";
    ctx.fillText(title, 256, 58);
    ctx.fillStyle = hexToCss(0xd6ae38);
    ctx.font = "700 26px system-ui, -apple-system, 'Segoe UI', sans-serif";
    ctx.fillText(subtitle, 256, 108);
  } else {
    ctx.fillStyle = hexToCss(0xded8ce);
    ctx.font = "900 44px system-ui, -apple-system, 'Segoe UI', sans-serif";
    ctx.fillText(title, 256, 80);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _busStopSignTexCache.set(key, tex);
  return tex;
}

function getSharedVehicleMaterials() {
  if (_sharedVehicleMaterials) return _sharedVehicleMaterials;

  const laPeriTex = createLaPeriSignTexture();
  const laPeriSignMat = laPeriTex
    ? new THREE.MeshStandardMaterial({
        map: laPeriTex,
        emissive: 0xfde047,
        emissiveMap: laPeriTex,
        emissiveIntensity: 0.75,
        roughness: 0.25,
        metalness: 0.1,
      })
    : new THREE.MeshStandardMaterial({
        color: clampAlbedoHex(0xfde047),
        emissive: 0xf59e0b,
        emissiveIntensity: 0.65,
        roughness: 0.28,
        metalness: 0.1,
      });

  const windshieldTex = getVehicleWindshieldTexture();
  const grilleTex = getVehicleGrilleTexture();
  const isNight = _trafficTimeOfDay === "night";
  const isDusk = _trafficTimeOfDay === "dusk";

  _sharedVehicleMaterials = {
    glass: new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(isNight ? 0x1e304a : isDusk ? 0x4d5b7a : 0x3f6788),
      map: windshieldTex,
      roughness: 0.14,
      metalness: 0.36,
      envMapIntensity: 1.05,
    }),
    windowFrame: new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(0x222933),
      roughness: 0.68,
      metalness: 0.18,
    }),
    tire: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x1c2128), roughness: 0.90, metalness: 0.05 }),
    rim: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xb8c4d0), roughness: 0.26, metalness: 0.74 }),
    bumper: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x2e3744), roughness: 0.78, metalness: 0.16 }),
    grille: new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(0x262f3b),
      map: grilleTex,
      roughness: 0.62,
      metalness: 0.34,
    }),
    plate: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xd6d2c8), roughness: 0.55, metalness: 0.10 }),
    bedLiner: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x1e293b), roughness: 0.92, metalness: 0.05 }),
    headlight: new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(0xfef9c3),
      emissive: 0xfef08a,
      emissiveIntensity: isNight ? 2.35 : isDusk ? 1.45 : 0.45,
      roughness: 0.16,
      metalness: 0.14,
    }),
    taillight: new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(0xef4444),
      emissive: 0xdc2626,
      emissiveIntensity: isNight ? 1.95 : isDusk ? 1.25 : 0.42,
      roughness: 0.20,
      metalness: 0.12,
    }),
    brakeLightOn: new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(0xff3b30),
      emissive: 0xff1a1a,
      emissiveIntensity: 2.6,
      roughness: 0.18,
      metalness: 0.08,
    }),
    turnSignalOff: new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(0x6b3e06),
      emissive: 0x000000,
      emissiveIntensity: 0.0,
      roughness: 0.45,
      metalness: 0.08,
    }),
    turnSignalOn: new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(0xfbbf24),
      emissive: 0xf59e0b,
      emissiveIntensity: 2.8,
      roughness: 0.20,
      metalness: 0.08,
    }),
    taxiRed: applyStylizedCarPaintShader(new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xdc2626), roughness: 0.32, metalness: 0.22 })),
    taxiYellow: new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(0xfacc15),
      emissive: 0xeab308,
      emissiveIntensity: 0.45,
      roughness: 0.36,
      metalness: 0.16,
    }),
    taxiDoorYellow: applyStylizedCarPaintShader(new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xfacc15), roughness: 0.34, metalness: 0.18 })),
    busWhite: applyStylizedCarPaintShader(new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xf8fafc), roughness: 0.34, metalness: 0.20 })),
    busGold: applyStylizedCarPaintShader(new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xfacc15), roughness: 0.32, metalness: 0.22 })),
    busDoor: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x1e293b), roughness: 0.46, metalness: 0.18 }),
    laPeriSign: laPeriSignMat,
    cargoWhite: applyStylizedCarPaintShader(new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xf1f5f9), roughness: 0.36, metalness: 0.18 })),
    riderJacket: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x1e293b), roughness: 0.84, metalness: 0.06 }),
    riderHelmet: applyStylizedCarPaintShader(new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xf8fafc), roughness: 0.32, metalness: 0.20 })),
    chrome: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xe2e8f0), roughness: 0.22, metalness: 0.78 }),
    contactShadow: getContactShadowMaterial({ opacity: 0.46, polygonOffset: true }),
  };
  return _sharedVehicleMaterials;
}

export function getSharedVehicleMaterialsCache() {
  return getSharedVehicleMaterials();
}

export function getCachedPaintMaterial(colorHex) {
  const key = clampAlbedoHex(Number(colorHex) || 0x3b82f6);
  let mat = _paintMaterialCache.get(key);
  if (!mat) {
    mat = applyStylizedCarPaintShader(
      new THREE.MeshStandardMaterial({ color: key, roughness: 0.32, metalness: 0.22 })
    );
    _paintMaterialCache.set(key, mat);
  }
  return mat;
}

export const VEHICLE_COLORS = [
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

function resolveDistinctVehicleColor(preferredHex, prevClampedHex, paletteOffset = 0) {
  let clamped = clampAlbedoHex(Number(preferredHex) || VEHICLE_COLORS[0]);
  if (prevClampedHex !== null && clamped === prevClampedHex) {
    for (let step = 1; step <= VEHICLE_COLORS.length; step++) {
      const candidate = clampAlbedoHex(VEHICLE_COLORS[(paletteOffset + step) % VEHICLE_COLORS.length]);
      if (candidate !== prevClampedHex) {
        clamped = candidate;
        break;
      }
    }
  }
  return clamped;
}

export function populateParkedVehicles({
  scene,
  nav,
  neighborhoodBuildings = [],
  mapCenter: mapCenterOpt,
  mapSize: mapSizeOpt,
  roadGrid: roadGridOpt,
  obstacleGrid: obstacleGridOpt,
  parkGrid: parkGridOpt,
  worldToNavGrid: worldToNavGridOpt,
  isInAnyPark: isInAnyParkOpt,
  getWalkableGroundY: getWalkableGroundYOpt,
} = {}) {
  const navData = nav ? nav.getNavData() : {};
  const mapCenter = mapCenterOpt || navData.mapCenter;
  const mapSize = mapSizeOpt || navData.mapSize;
  const roadGrid = roadGridOpt || navData.roadGrid;
  const obstacleGrid = obstacleGridOpt || navData.obstacleGrid;
  const parkGrid = parkGridOpt || navData.parkGrid;
  const worldToNavGrid = worldToNavGridOpt || nav.worldToNavGrid;
  const isInAnyPark = isInAnyParkOpt || nav.isInAnyPark;
  const getWalkableGroundY = getWalkableGroundYOpt || nav.getWalkableGroundY;

  const rng = createSeededRng(88421);
  const parked = []; // { x, y, z, rotY, color, style }
  let lastParkedColor = null;
  let parkedPaletteIdx = 0;

  const pickParkedStyle = () => {
    const r = rng();
    if (r < 0.34) return "sedan";
    if (r < 0.56) return "hatchback";
    if (r < 0.78) return "suv";
    if (r < 0.93) return "pickup";
    return "taxi";
  };

  const pickParkedColor = (style) => {
    if (style === "taxi") {
      lastParkedColor = clampAlbedoHex(0xdc2626);
      return 0xdc2626;
    }
    const raw = VEHICLE_COLORS[Math.floor(rng() * VEHICLE_COLORS.length)];
    const chosen = resolveDistinctVehicleColor(raw, lastParkedColor, parkedPaletteIdx++);
    lastParkedColor = chosen;
    return chosen;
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
      color: pickParkedColor(style),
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
      y: getWalkableGroundY(spot.x, spot.z) + 0.002,
      z: spot.z,
      rotY: spot.rotY,
      color: pickParkedColor(style),
      style,
    });
    parkCurbCount++;
  }

  if (parked.length === 0) {
    return { parkedVehiclesGroup: null, parkedCount: 0, parkedVehicleColliders: [] };
  }

  const sedanBodies = [];
  const hatchBodies = [];
  const suvBodies = [];
  const sedanCabins = [];
  const taxiCabins = [];
  const hatchCabins = [];
  const suvCabins = [];
  const pickupCabins = [];
  const sedanWindows = [];
  const taxiWindows = [];
  const hatchWindows = [];
  const suvWindows = [];
  const pickupWindows = [];
  const windowFrames = [];
  const wheels = [];
  const rims = [];
  const wheelArches = [];
  const bumpers = [];
  const trimBoxes = [];
  const accents = [];
  const taxiTriangles = [];
  const parkedShadows = [];
  const parkedVehicleColliders = [];

  parked.forEach((car) => {
    const isSUV = car.style === "suv";
    const isPickup = car.style === "pickup";
    const isHatch = car.style === "hatchback";
    const isTaxi = car.style === "taxi";

    const s = getVehicleScale(car.style);
    const len = (isPickup ? 0.235 : isSUV ? 0.22 : isHatch ? 0.18 : 0.208) * s;
    const wid = (isPickup || isSUV ? 0.106 : 0.098) * s;
    const bodyH = (isPickup || isSUV ? 0.044 : 0.041) * s;
    const cabH = (isSUV ? 0.046 : isPickup ? 0.042 : isTaxi ? 0.041 : 0.039) * s;
    const cabLen = isSUV ? len * 0.66 : isPickup ? len * 0.39 : isHatch ? len * 0.62 : isTaxi ? len * 0.55 : len * 0.52;
    const cabOffZ = isPickup ? len * 0.09 : isHatch ? -len * 0.09 : isSUV ? -len * 0.08 : isTaxi ? -len * 0.03 : -len * 0.05;
    const cR = Math.cos(car.rotY);
    const sR = Math.sin(car.rotY);
    const toW = (lx, lz) => ({ x: car.x + lx * cR + lz * sR, z: car.z - lx * sR + lz * cR });

    const { halfW, halfL } = getVehicleColliderDimensions(car.style);
    parkedVehicleColliders.push({
      x: car.x,
      z: car.z,
      yaw: car.rotY,
      halfW,
      halfL,
      kind: car.style,
      isParked: true,
    });

    const baseY = car.y + 0.018 * s;
    // Ground-contact AO shadow footprint
    parkedShadows.push({ x: car.x, y: car.y + 0.003, z: car.z, sx: wid * 1.28, sy: 1, sz: len * 1.18, rotY: car.rotY });

    // Beveled lower body silhouette per vehicle class
    const bodyBucket = isHatch ? hatchBodies : isSUV || isPickup ? suvBodies : sedanBodies;
    bodyBucket.push({ x: car.x, y: baseY + bodyH * 0.5, z: car.z, sx: wid, sy: bodyH, sz: len, rotY: car.rotY, color: car.color });

    // Molded dark graphite front & rear bumpers
    const fb = toW(0, len * 0.502);
    const rb = toW(0, -len * 0.502);
    bumpers.push({ x: fb.x, y: baseY + 0.011 * s, z: fb.z, sx: wid * 0.96, sy: 0.014 * s, sz: 0.015 * s, rotY: car.rotY, color: 0x2e3744 });
    bumpers.push({ x: rb.x, y: baseY + 0.011 * s, z: rb.z, sx: wid * 0.96, sy: 0.014 * s, sz: 0.015 * s, rotY: car.rotY, color: 0x2e3744 });

    // Dark front grille + simple front/rear license plates
    const grilleP = toW(0, len * 0.500);
    trimBoxes.push({ x: grilleP.x, y: baseY + bodyH * 0.52, z: grilleP.z, sx: wid * 0.38, sy: 0.013 * s, sz: 0.007 * s, rotY: car.rotY, color: 0x1e242d });
    const fPlate = toW(0, len * 0.509);
    const rPlate = toW(0, -len * 0.509);
    accents.push({ x: fPlate.x, y: baseY + 0.011 * s, z: fPlate.z, sx: 0.022 * s, sy: 0.007 * s, sz: 0.004 * s, rotY: car.rotY, color: 0xd6d2c8 });
    accents.push({ x: rPlate.x, y: baseY + 0.013 * s, z: rPlate.z, sx: 0.022 * s, sy: 0.007 * s, sz: 0.004 * s, rotY: car.rotY, color: 0xd6d2c8 });

    // Beveled upper greenhouse + dark window surround + slate-blue glass + B-pillar
    const cp = toW(0, cabOffZ);
    const cabList = isSUV ? suvCabins : isPickup ? pickupCabins : isHatch ? hatchCabins : isTaxi ? taxiCabins : sedanCabins;
    const winList = isSUV ? suvWindows : isPickup ? pickupWindows : isHatch ? hatchWindows : isTaxi ? taxiWindows : sedanWindows;
    const cabW = wid * 0.86;
    const cabY = baseY + bodyH + cabH * 0.44;
    cabList.push({ x: cp.x, y: cabY, z: cp.z, sx: cabW, sy: cabH, sz: cabLen, rotY: car.rotY, color: car.color });
    // Dark window frame slightly proud of cabin, then slate-blue glass slightly inset vertically
    winList.push({ x: cp.x, y: cabY - 0.002 * s, z: cp.z, sx: cabW * 1.032, sy: cabH * 0.62, sz: cabLen * 0.99, rotY: car.rotY, color: 0x2d4a66 });
    // Dark B-pillar separating front & rear side windows
    const bp = toW(0, cabOffZ + cabLen * 0.04);
    windowFrames.push({ x: bp.x, y: cabY - 0.001 * s, z: bp.z, sx: cabW * 1.045, sy: cabH * 0.66, sz: 0.007 * s, rotY: car.rotY, color: 0x222933 });

    // Side mirrors
    const mirZ = cabOffZ + cabLen * 0.34;
    const mirL = toW(-wid * 0.505, mirZ);
    const mirR = toW(wid * 0.505, mirZ);
    windowFrames.push({ x: mirL.x, y: baseY + bodyH + 0.004 * s, z: mirL.z, sx: 0.009 * s, sy: 0.007 * s, sz: 0.011 * s, rotY: car.rotY, color: 0x222933 });
    windowFrames.push({ x: mirR.x, y: baseY + bodyH + 0.004 * s, z: mirR.z, sx: 0.009 * s, sy: 0.007 * s, sz: 0.011 * s, rotY: car.rotY, color: 0x222933 });

    // Style-specific details
    if (isPickup) {
      const bedP = toW(0, -len * 0.27);
      trimBoxes.push({ x: bedP.x, y: baseY + bodyH - 0.002 * s, z: bedP.z, sx: wid * 0.80, sy: 0.010 * s, sz: len * 0.36, rotY: car.rotY, color: 0x1e293b });
      const rollP = toW(0, -len * 0.11);
      trimBoxes.push({ x: rollP.x, y: baseY + bodyH + 0.022 * s, z: rollP.z, sx: wid * 0.82, sy: 0.036 * s, sz: 0.010 * s, rotY: car.rotY, color: 0x2e3744 });
    } else if (isSUV) {
      trimBoxes.push({ x: cp.x, y: baseY + bodyH + cabH + 0.001 * s, z: cp.z, sx: wid * 0.68, sy: 0.007 * s, sz: cabLen * 0.74, rotY: car.rotY, color: 0x2e3744 });
    } else if (isTaxi) {
      accents.push({ x: cp.x, y: baseY + bodyH + cabH + 0.006 * s, z: cp.z, sx: 0.042 * s, sy: 0.015 * s, sz: 0.020 * s, rotY: car.rotY, color: 0xfacc15 });
      const triL = toW(-wid * 0.506, 0.006 * s);
      const triR = toW(wid * 0.506, 0.006 * s);
      taxiTriangles.push({ x: triL.x, y: baseY + bodyH * 0.52, z: triL.z, sx: 0.004 * s, sy: 0.019 * s, sz: 0.023 * s, rotY: car.rotY, color: 0xfacc15 });
      taxiTriangles.push({ x: triR.x, y: baseY + bodyH * 0.52, z: triR.z, sx: 0.004 * s, sy: 0.019 * s, sz: 0.023 * s, rotY: car.rotY, color: 0xfacc15 });
    }

    // 4 volumetric tires with recessed metallic rims + dark wheel arches
    const wxOff = wid * 0.455;
    const wzOff = len * 0.30;
    const wheelD = (isPickup || isSUV ? 0.040 : 0.036) * s;
    const wheelW = (isPickup || isSUV ? 0.024 : 0.022) * s;
    [[-wxOff, wzOff], [wxOff, wzOff], [-wxOff, -wzOff], [wxOff, -wzOff]].forEach(([lx, lz]) => {
      const wp = toW(lx, lz);
      const archP = toW(lx * 1.03, lz);
      wheels.push({ x: wp.x, y: car.y + wheelD * 0.5, z: wp.z, sx: wheelW, sy: wheelD, sz: wheelD, rotY: car.rotY, color: 0x1c2128 });
      rims.push({ x: wp.x, y: car.y + wheelD * 0.5, z: wp.z, sx: wheelW, sy: wheelD, sz: wheelD, rotY: car.rotY, color: 0xb8c4d0 });
      wheelArches.push({ x: archP.x, y: car.y + wheelD * 0.78, z: archP.z, sx: 0.010 * s, sy: wheelD * 0.56, sz: wheelD * 1.18, rotY: car.rotY, color: 0x222933 });
    });

    // Recessed headlight & taillight housings + lamps
    const hlL = toW(-wid * 0.33, len * 0.498);
    const hlR = toW(wid * 0.33, len * 0.498);
    const tlL = toW(-wid * 0.33, -len * 0.498);
    const tlR = toW(wid * 0.33, -len * 0.498);
    trimBoxes.push({ x: hlL.x, y: baseY + bodyH * 0.56, z: hlL.z, sx: wid * 0.25, sy: 0.013 * s, sz: 0.008 * s, rotY: car.rotY, color: 0x1e242d });
    trimBoxes.push({ x: hlR.x, y: baseY + bodyH * 0.56, z: hlR.z, sx: wid * 0.25, sy: 0.013 * s, sz: 0.008 * s, rotY: car.rotY, color: 0x1e242d });
    trimBoxes.push({ x: tlL.x, y: baseY + bodyH * 0.56, z: tlL.z, sx: wid * 0.25, sy: 0.013 * s, sz: 0.008 * s, rotY: car.rotY, color: 0x1e242d });
    trimBoxes.push({ x: tlR.x, y: baseY + bodyH * 0.56, z: tlR.z, sx: wid * 0.25, sy: 0.013 * s, sz: 0.008 * s, rotY: car.rotY, color: 0x1e242d });

    const hlL2 = toW(-wid * 0.33, len * 0.502);
    const hlR2 = toW(wid * 0.33, len * 0.502);
    const tlL2 = toW(-wid * 0.33, -len * 0.502);
    const tlR2 = toW(wid * 0.33, -len * 0.502);
    accents.push({ x: hlL2.x, y: baseY + bodyH * 0.56, z: hlL2.z, sx: wid * 0.20, sy: 0.009 * s, sz: 0.006 * s, rotY: car.rotY, color: 0xfef9c3 });
    accents.push({ x: hlR2.x, y: baseY + bodyH * 0.56, z: hlR2.z, sx: wid * 0.20, sy: 0.009 * s, sz: 0.006 * s, rotY: car.rotY, color: 0xfef9c3 });
    accents.push({ x: tlL2.x, y: baseY + bodyH * 0.56, z: tlL2.z, sx: wid * 0.20, sy: 0.009 * s, sz: 0.006 * s, rotY: car.rotY, color: 0xef4444 });
    accents.push({ x: tlR2.x, y: baseY + bodyH * 0.56, z: tlR2.z, sx: wid * 0.20, sy: 0.009 * s, sz: 0.006 * s, rotY: car.rotY, color: 0xef4444 });
  });

  const mDummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  function makeInst(geo, list, mat, castShadow = true) {
    if (list.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      mDummy.position.set(it.x, it.y, it.z);
      mDummy.rotation.set(0, it.rotY, 0);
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

  const carPaintMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.21 });
  const glassMat = new THREE.MeshStandardMaterial({ roughness: 0.15, metalness: 0.30 });
  const wheelMat = new THREE.MeshStandardMaterial({ roughness: 0.90, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.72 });
  const bumperMat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.14 });
  const frameMat = new THREE.MeshStandardMaterial({ roughness: 0.68, metalness: 0.18 });
  const accentMat = new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.16 });
  const parkedShadowMat = getContactShadowMaterial({ opacity: 0.44, polygonOffset: true });

  const parkedVehiclesGroup = new THREE.Group();
  parkedVehiclesGroup.name = "parkedVehiclesGroup";
  [
    makeInst(sharedVehicleGeometries.chassisSedan, sedanBodies, carPaintMat, true),
    makeInst(sharedVehicleGeometries.chassisHatch, hatchBodies, carPaintMat, true),
    makeInst(sharedVehicleGeometries.chassisSuv, suvBodies, carPaintMat, true),
    makeInst(sharedVehicleGeometries.cabinSedan, sedanCabins, carPaintMat, true),
    makeInst(sharedVehicleGeometries.cabinTaxi, taxiCabins, carPaintMat, true),
    makeInst(sharedVehicleGeometries.cabinHatch, hatchCabins, carPaintMat, true),
    makeInst(sharedVehicleGeometries.cabinSuv, suvCabins, carPaintMat, true),
    makeInst(sharedVehicleGeometries.cabinPickup, pickupCabins, carPaintMat, true),
    makeInst(sharedVehicleGeometries.cabinSedan, sedanWindows, glassMat, false),
    makeInst(sharedVehicleGeometries.cabinTaxi, taxiWindows, glassMat, false),
    makeInst(sharedVehicleGeometries.cabinHatch, hatchWindows, glassMat, false),
    makeInst(sharedVehicleGeometries.cabinSuv, suvWindows, glassMat, false),
    makeInst(sharedVehicleGeometries.cabinPickup, pickupWindows, glassMat, false),
    makeInst(sharedVehicleGeometries.unitBox, windowFrames, frameMat, false),
    makeInst(sharedVehicleGeometries.wheelCyl, wheels, wheelMat, false),
    makeInst(sharedVehicleGeometries.rimCyl, rims, rimMat, false),
    makeInst(sharedVehicleGeometries.wheelArch, wheelArches, frameMat, false),
    makeInst(sharedVehicleGeometries.bumperBar, bumpers, bumperMat, false),
    makeInst(sharedVehicleGeometries.unitBox, trimBoxes, bumperMat, false),
    makeInst(sharedVehicleGeometries.unitBox, accents, accentMat, false),
    makeInst(sharedVehicleGeometries.taxiTriangle, taxiTriangles, accentMat, false),
  ].forEach((m) => {
    if (m) parkedVehiclesGroup.add(m);
  });

  if (parkedShadows.length > 0) {
    const shadowMesh = new THREE.InstancedMesh(getContactShadowPlaneGeo(), parkedShadowMat, parkedShadows.length);
    shadowMesh.name = "parkedVehicleContactShadows";
    shadowMesh.castShadow = false;
    shadowMesh.receiveShadow = false;
    shadowMesh.renderOrder = 1;
    shadowMesh.raycast = () => {};
    for (let i = 0; i < parkedShadows.length; i++) {
      const it = parkedShadows[i];
      mDummy.position.set(it.x, it.y, it.z);
      mDummy.rotation.set(0, it.rotY, 0);
      mDummy.scale.set(it.sx, 1, it.sz);
      mDummy.updateMatrix();
      shadowMesh.setMatrixAt(i, mDummy.matrix);
    }
    shadowMesh.instanceMatrix.needsUpdate = true;
    parkedVehiclesGroup.add(shadowMesh);
  }
  if (scene) {
    scene.add(parkedVehiclesGroup);
  }

  return { parkedVehiclesGroup, parkedCount: parked.length, parkedVehicleColliders };
}

export function createTrafficVehicleMesh(kind, colorHex) {
  const g = new THREE.Group();
  g.userData.kind = kind;
  const taillightMeshes = [];
  const leftSignalMeshes = [];
  const rightSignalMeshes = [];
  g.userData.taillightMeshes = taillightMeshes;
  g.userData.leftSignalMeshes = leftSignalMeshes;
  g.userData.rightSignalMeshes = rightSignalMeshes;
  const geo = sharedVehicleGeometries;
  const mats = getSharedVehicleMaterials();
  const paintMat = getCachedPaintMaterial(colorHex);

  const addPart = (geometry, sx, sy, sz, x, y, z, mat, cast = true, rotX = 0, rotY = 0, rotZ = 0) => {
    const m = new THREE.Mesh(geometry, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    if (rotX || rotY || rotZ) m.rotation.set(rotX, rotY, rotZ);
    m.castShadow = cast;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  const addWheelWithRim = (x, y, z, width, diameter, addArch = true) => {
    addPart(geo.wheelCyl, width, diameter, diameter, x, y, z, mats.tire, false);
    addPart(geo.rimCyl, width, diameter, diameter, x, y, z, mats.rim, false);
    if (addArch) {
      const archX = x + Math.sign(x) * (width * 0.16);
      addPart(geo.wheelArch, width * 0.48, diameter * 0.56, diameter * 1.18, archX, y + diameter * 0.28, z, mats.windowFrame, false);
    }
  };

  const addHeadAndTailLights = (halfW, y, frontZ, rearZ, lightW = 0.022, lightH = 0.012) => {
    const lx = halfW * 0.65;
    // Dark recessed lamp housings + inset glowing lenses
    addPart(geo.unitBox, lightW + 0.005, lightH + 0.004, 0.007, -lx, y, frontZ - 0.002, mats.grille, false);
    addPart(geo.unitBox, lightW + 0.005, lightH + 0.004, 0.007, lx, y, frontZ - 0.002, mats.grille, false);
    addPart(geo.unitBox, lightW, lightH, 0.006, -lx, y, frontZ + 0.001, mats.headlight, false);
    addPart(geo.unitBox, lightW, lightH, 0.006, lx, y, frontZ + 0.001, mats.headlight, false);

    addPart(geo.unitBox, lightW + 0.005, lightH + 0.004, 0.007, -lx, y, rearZ + 0.002, mats.grille, false);
    addPart(geo.unitBox, lightW + 0.005, lightH + 0.004, 0.007, lx, y, rearZ + 0.002, mats.grille, false);
    taillightMeshes.push(
      addPart(geo.unitBox, lightW, lightH, 0.006, -lx, y, rearZ - 0.001, mats.taillight, false),
      addPart(geo.unitBox, lightW, lightH, 0.006, lx, y, rearZ - 0.001, mats.taillight, false)
    );
    // Compact front & rear amber turn-signal lamps (local +X = left side, local -X = right side)
    const sigX = halfW * 0.90;
    const sigW = Math.max(0.007, lightW * 0.42);
    const sigH = Math.max(0.007, lightH * 0.72);
    rightSignalMeshes.push(
      addPart(geo.unitBox, sigW, sigH, 0.006, -sigX, y, frontZ + 0.001, mats.turnSignalOff, false),
      addPart(geo.unitBox, sigW, sigH, 0.006, -sigX, y, rearZ - 0.001, mats.turnSignalOff, false)
    );
    leftSignalMeshes.push(
      addPart(geo.unitBox, sigW, sigH, 0.006, sigX, y, frontZ + 0.001, mats.turnSignalOff, false),
      addPart(geo.unitBox, sigW, sigH, 0.006, sigX, y, rearZ - 0.001, mats.turnSignalOff, false)
    );
  };

  const addBumpers = (w, y, frontZ, rearZ, h = 0.015, depth = 0.015) => {
    addPart(geo.bumperBar, w, h, depth, 0, y, frontZ, mats.bumper, false);
    addPart(geo.bumperBar, w, h, depth, 0, y, rearZ, mats.bumper, false);
  };

  const addGrilleAndPlates = (grilleW, grilleH, grilleY, frontZ, rearZ, plateY = 0.025) => {
    addPart(geo.unitBox, grilleW, grilleH, 0.007, 0, grilleY, frontZ - 0.001, mats.grille, false);
    addPart(geo.unitBox, 0.024, 0.008, 0.004, 0, plateY, frontZ + 0.005, mats.plate, false);
    addPart(geo.unitBox, 0.024, 0.008, 0.004, 0, plateY + 0.002, rearZ - 0.005, mats.plate, false);
  };

  const addSideMirrors = (xOff, y, z, mat = mats.windowFrame) => {
    addPart(geo.unitBox, 0.009, 0.007, 0.011, -xOff, y, z, mat, false);
    addPart(geo.unitBox, 0.009, 0.007, 0.011, xOff, y, z, mat, false);
  };

  const addGreenhouse = (cabinGeo, w, h, l, y, z, bodyMat, pillarOffsets = [0.04]) => {
    // Beveled painted roof & pillar shell
    addPart(cabinGeo, w, h, l, 0, y, z, bodyMat);
    // Dark window frame surround + slate-blue reflective glass
    addPart(cabinGeo, w * 1.022, h * 0.66, l * 1.005, 0, y - 0.002, z, mats.windowFrame, false);
    addPart(cabinGeo, w * 1.036, h * 0.56, l * 0.992, 0, y - 0.002, z, mats.glass, false);
    // Differentiated dark B/C pillars across side windows
    for (let i = 0; i < pillarOffsets.length; i++) {
      addPart(geo.unitBox, w * 1.046, h * 0.60, 0.0065, 0, y - 0.001, z + l * pillarOffsets[i], mats.windowFrame, false);
    }
  };

  if (kind === "bus") {
    // Official "LA PERI" Costa Rican urban bus (San José / El Bosque Tier 1-2 arterials)
    g.userData.routeName = LA_PERI_ROUTE_NAME;
    const stripeMat = paintMat;
    // Beveled lower skirt & signature blue/gold lateral belt stripe
    addPart(geo.busBodyLower, 0.138, 0.068, 0.474, 0, 0.056, 0, stripeMat);
    addPart(geo.busBodyLower, 0.141, 0.011, 0.476, 0, 0.091, 0, mats.busGold, false);
    // Smoothly beveled white upper body
    addPart(geo.busBodyUpper, 0.136, 0.088, 0.472, 0, 0.140, 0, mats.busWhite);
    // Panoramic side window surround + slate-blue glass + vertical mullions
    addPart(geo.unitBox, 0.139, 0.052, 0.422, 0, 0.132, -0.006, mats.windowFrame, false);
    addPart(geo.unitBox, 0.141, 0.044, 0.416, 0, 0.132, -0.006, mats.glass, false);
    for (const mz of [0.115, 0.025, -0.065, -0.155]) {
      addPart(geo.unitBox, 0.142, 0.050, 0.007, 0, 0.132, mz, mats.windowFrame, false);
    }
    // Front panoramic windshield (frame + slate-blue glass + simple twin wipers)
    addPart(geo.unitBox, 0.120, 0.058, 0.010, 0, 0.126, 0.233, mats.windowFrame, false, -0.06, 0, 0);
    addPart(geo.unitBox, 0.112, 0.050, 0.010, 0, 0.126, 0.235, mats.glass, false, -0.06, 0, 0);
    addPart(geo.unitBox, 0.036, 0.003, 0.004, -0.026, 0.106, 0.241, mats.windowFrame, false, 0, 0, 0.18);
    addPart(geo.unitBox, 0.036, 0.003, 0.004, 0.024, 0.106, 0.241, mats.windowFrame, false, 0, 0, 0.18);
    // Rear window frame + slate-blue glass
    addPart(geo.unitBox, 0.116, 0.044, 0.010, 0, 0.136, -0.234, mats.windowFrame, false);
    addPart(geo.unitBox, 0.108, 0.036, 0.010, 0, 0.136, -0.236, mats.glass, false);
    // Side passenger doors (right-hand curb side +X)
    addPart(geo.unitBox, 0.006, 0.098, 0.044, 0.070, 0.094, 0.175, mats.busDoor, false);
    addPart(geo.unitBox, 0.006, 0.098, 0.044, 0.070, 0.094, -0.040, mats.busDoor, false);
    // Illuminated front "LA PERI" route sign box above windshield
    addPart(geo.unitBox, 0.118, 0.024, 0.014, 0, 0.168, 0.233, mats.windowFrame, false);
    const signMesh = addPart(geo.signPlane, 0.110, 0.020, 1, 0, 0.168, 0.241, mats.laPeriSign, false);
    signMesh.name = "la_peri_sign";
    // Beveled roof A/C units
    addPart(geo.cargoBox, 0.082, 0.018, 0.105, 0, 0.192, 0.075, mats.busWhite, false);
    addPart(geo.cargoBox, 0.076, 0.016, 0.088, 0, 0.191, -0.095, mats.busWhite, false);
    // Bus arm mirrors (espejos de brazo) on front pillars
    addPart(geo.unitBox, 0.016, 0.004, 0.014, -0.073, 0.140, 0.234, mats.windowFrame, false);
    addPart(geo.unitBox, 0.006, 0.024, 0.010, -0.078, 0.128, 0.238, mats.windowFrame, false);
    addPart(geo.unitBox, 0.016, 0.004, 0.014, 0.073, 0.140, 0.234, mats.windowFrame, false);
    addPart(geo.unitBox, 0.006, 0.024, 0.010, 0.078, 0.128, 0.238, mats.windowFrame, false);
    // Defined molded bumpers, dark front grille & license plates
    addBumpers(0.142, 0.028, 0.238, -0.238, 0.017, 0.015);
    addGrilleAndPlates(0.068, 0.020, 0.052, 0.238, -0.238, 0.028);
    // Twin round headlights per side in dark housings + vertical double rear taillights
    addPart(geo.unitBox, 0.032, 0.015, 0.007, -0.051, 0.051, 0.237, mats.grille, false);
    addPart(geo.unitBox, 0.032, 0.015, 0.007, 0.051, 0.051, 0.237, mats.grille, false);
    for (const hx of [-0.057, -0.045, 0.045, 0.057]) {
      addPart(geo.roundLightCyl, 0.010, 0.010, 0.006, hx, 0.051, 0.240, mats.headlight, false);
    }
    addPart(geo.unitBox, 0.014, 0.028, 0.007, -0.056, 0.054, -0.237, mats.grille, false);
    addPart(geo.unitBox, 0.014, 0.028, 0.007, 0.056, 0.054, -0.237, mats.grille, false);
    taillightMeshes.push(
      addPart(geo.unitBox, 0.010, 0.022, 0.006, -0.056, 0.054, -0.240, mats.taillight, false),
      addPart(geo.unitBox, 0.010, 0.022, 0.006, 0.056, 0.054, -0.240, mats.taillight, false)
    );
    rightSignalMeshes.push(
      addPart(geo.unitBox, 0.008, 0.010, 0.006, -0.064, 0.068, 0.240, mats.turnSignalOff, false),
      addPart(geo.unitBox, 0.008, 0.010, 0.006, -0.064, 0.068, -0.240, mats.turnSignalOff, false)
    );
    leftSignalMeshes.push(
      addPart(geo.unitBox, 0.008, 0.010, 0.006, 0.064, 0.068, 0.240, mats.turnSignalOff, false),
      addPart(geo.unitBox, 0.008, 0.010, 0.006, 0.064, 0.068, -0.240, mats.turnSignalOff, false)
    );
    // 4 volumetric wheels with recessed metallic rims & wheel arches
    [[-0.063, 0.142], [0.063, 0.142], [-0.063, -0.142], [0.063, -0.142]].forEach(([wx, wz]) => {
      addWheelWithRim(wx, 0.024, wz, 0.026, 0.048, true);
    });
  } else if (kind === "truck") {
    // Stylized delivery truck: beveled forward-control cab + beveled cargo box
    addPart(geo.unitBox, 0.116, 0.022, 0.350, 0, 0.032, 0.002, mats.bumper);
    // Beveled front cab (+Z)
    addPart(geo.chassisSuv, 0.120, 0.050, 0.106, 0, 0.066, 0.126, paintMat);
    addGreenhouse(geo.cabinTruck, 0.112, 0.046, 0.096, 0.110, 0.120, paintMat, [-0.10]);
    addSideMirrors(0.065, 0.102, 0.156, mats.windowFrame);
    // Beveled tall cargo box (rear -Z) with color trim band
    addPart(geo.cargoBox, 0.132, 0.130, 0.238, 0, 0.102, -0.058, mats.cargoWhite);
    addPart(geo.unitBox, 0.134, 0.018, 0.232, 0, 0.116, -0.058, paintMat, false);
    addBumpers(0.126, 0.026, 0.181, -0.179, 0.015, 0.014);
    addGrilleAndPlates(0.068, 0.022, 0.056, 0.179, -0.178, 0.026);
    addHeadAndTailLights(0.058, 0.050, 0.179, -0.178, 0.021, 0.012);
    [[-0.059, 0.122], [0.059, 0.122], [-0.059, -0.112], [0.059, -0.112]].forEach(([wx, wz]) => {
      addWheelWithRim(wx, 0.023, wz, 0.026, 0.046, true);
    });
  } else if (kind === "pickup") {
    // Stylized 4x4 pickup: beveled hood & cab, recessed dark bed with side walls + rollbar
    addPart(geo.chassisSuv, 0.110, 0.028, 0.242, 0, 0.036, 0, paintMat);
    addPart(geo.hoodWedge, 0.106, 0.022, 0.074, 0, 0.058, 0.082, paintMat);
    addGreenhouse(geo.cabinPickup, 0.098, 0.046, 0.092, 0.087, 0.018, paintMat, [-0.08]);
    addSideMirrors(0.056, 0.068, 0.048, mats.windowFrame);
    // Sunken/recessed cargo bed (left wall, right wall, tailgate + dark bed liner)
    addPart(geo.unitBox, 0.014, 0.024, 0.102, -0.048, 0.060, -0.069, paintMat);
    addPart(geo.unitBox, 0.014, 0.024, 0.102, 0.048, 0.060, -0.069, paintMat);
    addPart(geo.unitBox, 0.110, 0.024, 0.014, 0, 0.060, -0.114, paintMat);
    addPart(geo.unitBox, 0.086, 0.008, 0.090, 0, 0.051, -0.068, mats.bedLiner, false);
    // Tubular rollbar behind cab (2 uprights + top bar)
    addPart(geo.tubeCyl, 0.008, 0.038, 0.008, -0.042, 0.086, -0.026, mats.bumper, false);
    addPart(geo.tubeCyl, 0.008, 0.038, 0.008, 0.042, 0.086, -0.026, mats.bumper, false);
    addPart(geo.tubeCyl, 0.008, 0.086, 0.008, 0, 0.104, -0.026, mats.bumper, false, 0, 0, Math.PI * 0.5);
    addBumpers(0.112, 0.026, 0.122, -0.122, 0.015, 0.014);
    addGrilleAndPlates(0.046, 0.015, 0.049, 0.121, -0.121, 0.026);
    addHeadAndTailLights(0.053, 0.049, 0.121, -0.121, 0.021, 0.011);
    [[-0.052, 0.074], [0.052, 0.074], [-0.052, -0.074], [0.052, -0.074]].forEach(([wx, wz]) => {
      addWheelWithRim(wx, 0.021, wz, 0.024, 0.042, true);
    });
  } else if (kind === "suv") {
    // Stylized 4x4 SUV: muscular beveled profile, spacious greenhouse with B/C pillars, roof rails & spare tire
    addPart(geo.chassisSuv, 0.108, 0.044, 0.226, 0, 0.044, 0, paintMat);
    addGreenhouse(geo.cabinSuv, 0.096, 0.048, 0.148, 0.087, -0.020, paintMat, [0.08, -0.24]);
    addSideMirrors(0.055, 0.068, 0.034, mats.windowFrame);
    // Roof rack side rails
    addPart(geo.unitBox, 0.007, 0.008, 0.112, -0.035, 0.114, -0.020, mats.bumper, false);
    addPart(geo.unitBox, 0.007, 0.008, 0.112, 0.035, 0.114, -0.020, mats.bumper, false);
    // Cylindrical rear spare tire
    addPart(geo.spareWheelCyl, 0.040, 0.040, 0.018, 0, 0.062, -0.119, mats.tire, false);
    addBumpers(0.110, 0.026, 0.114, -0.114, 0.015, 0.014);
    addGrilleAndPlates(0.044, 0.015, 0.049, 0.113, -0.113, 0.026);
    addHeadAndTailLights(0.052, 0.049, 0.113, -0.113, 0.021, 0.011);
    [[-0.051, 0.070], [0.051, 0.070], [-0.051, -0.070], [0.051, -0.070]].forEach(([wx, wz]) => {
      addWheelWithRim(wx, 0.021, wz, 0.024, 0.042, true);
    });
  } else if (kind === "taxi") {
    // Iconic Costa Rican Red Taxi: distinct upright-sedan cabin, yellow door triangles & glowing roof sign
    addPart(geo.chassisSedan, 0.102, 0.042, 0.212, 0, 0.040, 0, mats.taxiRed);
    addGreenhouse(geo.cabinTaxi, 0.088, 0.042, 0.118, 0.077, -0.008, mats.taxiRed, [0.04]);
    addSideMirrors(0.052, 0.062, 0.032, mats.windowFrame);
    // Luminous yellow TAXI roof sign
    addPart(geo.bumperBar, 0.044, 0.015, 0.022, 0, 0.105, -0.008, mats.taxiYellow, false);
    // Iconic Costa Rican yellow triangles on left & right doors
    addPart(geo.taxiTriangle, 0.004, 0.019, 0.023, -0.052, 0.043, 0.006, mats.taxiDoorYellow, false);
    addPart(geo.taxiTriangle, 0.004, 0.019, 0.023, 0.052, 0.043, 0.006, mats.taxiDoorYellow, false);
    addBumpers(0.104, 0.024, 0.107, -0.107, 0.014, 0.014);
    addGrilleAndPlates(0.040, 0.013, 0.043, 0.106, -0.106, 0.024);
    addHeadAndTailLights(0.049, 0.043, 0.106, -0.106, 0.019, 0.010);
    [[-0.048, 0.064], [0.048, 0.064], [-0.048, -0.064], [0.048, -0.064]].forEach(([wx, wz]) => {
      addWheelWithRim(wx, 0.019, wz, 0.022, 0.038, true);
    });
  } else if (kind === "moto") {
    // Costa Rican delivery motorcycle: real cylindrical wheels, fork, handlebars, rider & thermal box
    addWheelWithRim(0, 0.019, 0.044, 0.015, 0.038, false);
    addWheelWithRim(0, 0.019, -0.044, 0.015, 0.038, false);
    // Sculpted frame & tank
    addPart(geo.bumperBar, 0.026, 0.028, 0.096, 0, 0.036, 0, paintMat);
    // Front fork + chrome handlebars (manubrio)
    addPart(geo.tubeCyl, 0.007, 0.050, 0.007, 0, 0.044, 0.038, mats.chrome, false, -0.26, 0, 0);
    addPart(geo.tubeCyl, 0.006, 0.054, 0.006, 0, 0.066, 0.032, mats.bumper, false, 0, 0, Math.PI * 0.5);
    // Rider torso & rounded helmet
    addPart(geo.unitBox, 0.034, 0.042, 0.030, 0, 0.072, 0.006, mats.riderJacket);
    addPart(geo.helmetSphere, 0.030, 0.030, 0.030, 0, 0.106, 0.010, mats.riderHelmet, false);
    // Thermal delivery box on rear rack
    addPart(geo.cargoBox, 0.046, 0.044, 0.046, 0, 0.070, -0.042, paintMat);
    // Headlight & rear taillight
    addPart(geo.roundLightCyl, 0.014, 0.012, 0.008, 0, 0.052, 0.058, mats.headlight, false);
    taillightMeshes.push(
      addPart(geo.unitBox, 0.018, 0.010, 0.008, 0, 0.044, -0.062, mats.taillight, false)
    );
    rightSignalMeshes.push(
      addPart(geo.unitBox, 0.006, 0.006, 0.006, -0.016, 0.044, -0.060, mats.turnSignalOff, false)
    );
    leftSignalMeshes.push(
      addPart(geo.unitBox, 0.006, 0.006, 0.006, 0.016, 0.044, -0.060, mats.turnSignalOff, false)
    );
  } else if (kind === "hatchback") {
    // Stylized compact urban hatchback: short sloped nose, long roofline, steep rear hatch
    addPart(geo.chassisHatch, 0.098, 0.042, 0.180, 0, 0.038, 0, paintMat);
    addGreenhouse(geo.cabinHatch, 0.086, 0.042, 0.116, 0.075, -0.018, paintMat, [0.06]);
    addSideMirrors(0.050, 0.060, 0.022, mats.windowFrame);
    addBumpers(0.100, 0.023, 0.091, -0.091, 0.014, 0.013);
    addGrilleAndPlates(0.038, 0.012, 0.041, 0.090, -0.090, 0.023);
    addHeadAndTailLights(0.047, 0.041, 0.090, -0.090, 0.018, 0.010);
    [[-0.046, 0.056], [0.046, 0.056], [-0.046, -0.056], [0.046, -0.056]].forEach(([wx, wz]) => {
      addWheelWithRim(wx, 0.018, wz, 0.021, 0.036, true);
    });
  } else {
    // Stylized urban sedan: beveled 3-box profile with sloped hood, raked windshield & distinct trunk
    addPart(geo.chassisSedan, 0.102, 0.042, 0.212, 0, 0.040, 0, paintMat);
    addGreenhouse(geo.cabinSedan, 0.088, 0.041, 0.114, 0.077, -0.010, paintMat, [0.04]);
    addSideMirrors(0.052, 0.062, 0.030, mats.windowFrame);
    addBumpers(0.104, 0.024, 0.107, -0.107, 0.014, 0.014);
    addGrilleAndPlates(0.040, 0.013, 0.043, 0.106, -0.106, 0.024);
    addHeadAndTailLights(0.049, 0.043, 0.106, -0.106, 0.019, 0.010);
    [[-0.048, 0.064], [0.048, 0.064], [-0.048, -0.064], [0.048, -0.064]].forEach(([wx, wz]) => {
      addWheelWithRim(wx, 0.019, wz, 0.022, 0.038, true);
    });
  }

  // Draw-call diet: fuse every static body part of this vehicle by material/shadow flags into a handful of meshes.
  // Taillights & turn-signal lamps keep their own meshes because their material is swapped per frame.
  mergeStaticGroupByMaterial(g, {
    excludeSet: new Set([...taillightMeshes, ...leftSignalMeshes, ...rightSignalMeshes]),
    namePrefix: `vehicleBatch_${kind}`,
  });

  // Cheap shared ground-contact shadow anchored directly under every live vehicle
  // (sized within the chassis+bumper footprint so OBB visual bounds stay exact)
  const shadowFootprints = {
    bus: [0.142, 0.478],
    truck: [0.132, 0.358],
    pickup: [0.112, 0.244],
    suv: [0.110, 0.228],
    taxi: [0.104, 0.214],
    moto: [0.048, 0.118],
    hatchback: [0.100, 0.182],
  };
  const [shadowW, shadowL] = shadowFootprints[kind] || [0.104, 0.214];
  const contactShadow = new THREE.Mesh(geo.contactShadowPlane, mats.contactShadow);
  contactShadow.name = "vehicleContactShadow";
  contactShadow.scale.set(shadowW, 1, shadowL);
  contactShadow.position.set(0, 0.003, 0);
  contactShadow.castShadow = false;
  contactShadow.receiveShadow = false;
  contactShadow.renderOrder = 1;
  contactShadow.raycast = () => {};
  g.add(contactShadow);

  const vehicleScale = getVehicleScale(kind);
  g.scale.setScalar(vehicleScale);
  g.userData.vehicleScale = vehicleScale;
  return g;
}

export function initTrafficVehicles({
  scene,
  nav,
  mapCenter: mapCenterOpt,
  mapRadius: mapRadiusOpt,
  roadGrid: roadGridOpt,
  parkGrid: parkGridOpt,
  obstacleGrid: obstacleGridOpt,
  worldToNavGrid: worldToNavGridOpt,
  isInAnyPark: isInAnyParkOpt,
} = {}) {
  const navData = nav ? nav.getNavData() : {};
  const mapCenter = mapCenterOpt || navData.mapCenter;
  const mapRadius = typeof mapRadiusOpt === "number" ? mapRadiusOpt : navData.mapRadius;
  const roadGrid = roadGridOpt || navData.roadGrid;
  const parkGrid = parkGridOpt || navData.parkGrid;
  const obstacleGrid = obstacleGridOpt || navData.obstacleGrid;
  const worldToNavGrid = worldToNavGridOpt || nav.worldToNavGrid;
  const isInAnyPark = isInAnyParkOpt || nav.isInAnyPark;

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

  // 1) Boulevard (Calle 39) wide dual arteries — exact analytical lanes centered at bx ± 0.36 (stops cleanly before Av. 68 / Río Tiribí canyon)
  const blvdEastPts = [];
  const blvdWestPts = [];
  for (let wz = -17.4; wz <= BOULEVARD_END_Z - 0.15; wz += 0.35) {
    const bx = getBoulevardCenterX(wz);
    if (Math.hypot(bx - mapCenter.x, wz - mapCenter.z) > maxR) continue;
    const ex = bx + 0.36;
    const wx = bx - 0.36;
    if (isStrictAsphalt(ex, wz)) blvdEastPts.push({ x: ex, z: wz });
    if (isStrictAsphalt(wx, wz)) blvdWestPts.push({ x: wx, z: wz });
  }
  const blvdNorthPts = blvdEastPts.reverse();
  const blvdSouthPts = blvdWestPts;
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
      if (startR < mapRadius * 0.40 || endR < mapRadius * 0.40) continue;
      refined.push({ pts: cleanPts, perp: cand.perp, score: cleanPts.length });
    }

    refined.sort((a, b) => b.score - a.score);
    const chosen = [];
    const maxCorridors = isAxisU ? 6 : 5;
    for (let i = 0; i < refined.length && chosen.length < maxCorridors; i++) {
      const cand = refined[i];
      if (chosen.some((c) => Math.abs(c.perp - cand.perp) < 1.55)) continue;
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

  const trafficLanes = lanes;
  const trafficGroup = new THREE.Group();
  trafficGroup.name = "trafficGroup_vehiclesSignsPeds";
  const trafficVehicles = [];

  // Connected road graph decoupled from `trafficLanes` so road markings/arrows/lamps stay centered!
  const sampleCurbSignedDist = nav && typeof nav.getCurbSignedDist === "function"
    ? (x, z) => nav.getCurbSignedDist(x, z)
    : null;
  const roadGraph = buildConnectedRoadGraph({
    mapCenter,
    maxR: Math.max(12.0, mapRadius * 0.94),
    sampleCurbSignedDist,
  });
  const reservationManager = createIntersectionReservationManager(roadGraph);
  const isCoarsePointer = isCoarsePointerDevice();
  const totalVehicles = isCoarsePointer
    ? Math.max(1, Math.round(DEFAULT_TOTAL_VEHICLES * 0.48))
    : DEFAULT_TOTAL_VEHICLES;
  const fleetPlan = buildRoamingFleetPlan(roadGraph, totalVehicles, 40812);

  let lastTrafficColor = null;
  for (let i = 0; i < fleetPlan.length; i++) {
    const entry = fleetPlan[i];
    const assignedColor =
      entry.kind === "taxi"
        ? clampAlbedoHex(0xdc2626)
        : resolveDistinctVehicleColor(entry.color, lastTrafficColor, i);
    lastTrafficColor = assignedColor;
    const mesh = createTrafficVehicleMesh(entry.kind, assignedColor);
    const vehicleScale = getVehicleScale(entry.kind);
    mesh.visible = true;
    mesh.scale.setScalar(vehicleScale);
    trafficGroup.add(mesh);

    const initPose = sampleLanePoint(entry.edge, entry.startDist);
    const { halfW, halfL } = getVehicleColliderDimensions(entry.kind);
    const collider = {
      x: initPose.x,
      z: initPose.z,
      yaw: initPose.rotY,
      halfW,
      halfL,
      kind: entry.kind,
      isParked: false,
    };
    trafficVehicles.push({
      id: i,
      graph: roadGraph,
      reservationManager,
      sampleCurbSignedDist,
      edge: entry.edge,
      lane: entry.edge, // keep alias for any external readers
      turnPts: null,
      turnCum: null,
      turnTotalLen: 0,
      turnTargetEdge: null,
      turnTargetStartDist: 0,
      inTurn: false,
      isBus: entry.isBus,
      routeName: entry.routeName || null,
      routeEdges: Array.isArray(entry.routeEdges) ? entry.routeEdges : null,
      routeIndex: Number.isFinite(entry.routeIndex) ? entry.routeIndex : 0,
      routeDirection: entry.routeDirection || null,
      busStopState: entry.isBus ? { activeStopId: null, dwellTimer: 0, cooldowns: {} } : null,
      kind: entry.kind,
      vehicleScale,
      mesh,
      collider,
      dist: entry.startDist,
      localSpeed: entry.localSpeed ?? entry.speed,
      baseSpeed: entry.speed,
      curSpeed: entry.speed,
      posX: initPose.x,
      posZ: initPose.z,
      rotY: initPose.rotY,
      lastSafeX: initPose.x,
      lastSafeZ: initPose.z,
      stuckTimer: 0,
      releaseTimer: 0,
      rngSeed: 90127 + i * 7919,
      deliveryPhase: entry.kind === "moto" ? (i % 2 === 0 ? "to_commerce" : "to_home") : null,
      roleStopTimer: 0,
      roleStopCooldown:
        entry.kind === "truck" || entry.kind === "taxi" || entry.kind === "moto"
          ? 4.0 + ((i * 2.3) % 7.0)
          : 0,
      roleStopEdgeId: -1,
      recentStreetId0: entry.edge?.streetId || null,
      recentStreetId1: null,
      recentStreetId2: null,
    });
  }

  const headlightBeamMesh =
    trafficVehicles.length > 0
      ? new THREE.InstancedMesh(
          getHeadlightBeamGeometry(),
          getHeadlightBeamMaterial(),
          trafficVehicles.length * 2
        )
      : null;

  if (headlightBeamMesh) {
    headlightBeamMesh.name = "trafficHeadlightBeams";
    headlightBeamMesh.castShadow = false;
    headlightBeamMesh.receiveShadow = false;
    headlightBeamMesh.renderOrder = 2;
    headlightBeamMesh.frustumCulled = false;
    headlightBeamMesh.raycast = () => {};
    for (let i = 0; i < trafficVehicles.length; i++) {
      const tv = trafficVehicles[i];
      tv._beamMesh = headlightBeamMesh;
      tv._beamBaseIndex = i * 2;
      writeVehicleHeadlightBeamMatrices(
        headlightBeamMesh,
        tv._beamBaseIndex,
        tv.posX,
        1.122,
        tv.posZ,
        tv.rotY,
        tv.kind,
        tv.vehicleScale
      );
    }
    headlightBeamMesh.instanceMatrix.needsUpdate = true;
    _activeHeadlightBeamMesh = headlightBeamMesh;
    setTrafficTimeOfDay(_trafficTimeOfDay);
    trafficGroup.add(headlightBeamMesh);
  }

  // Build 3D arterial traffic lights and Costa Rica "ALTO" octagonal stop signs
  const getGroundY = nav && typeof nav.getWalkableGroundY === "function"
    ? (x, z) => nav.getWalkableGroundY(x, z)
    : () => 1.12;
  const trafficControls = roadGraph.trafficControls || { trafficLights: [], stopSigns: [] };
  const signalVisuals = buildTrafficControls3D(
    trafficGroup,
    trafficControls,
    roadGraph,
    sampleCurbSignedDist,
    getGroundY,
    {
      roadGrid,
      obstacleGrid,
      worldToNavGrid,
    }
  );
  _activeTrafficSignalState = {
    simTime: 0,
    trafficLights: trafficControls.trafficLights,
    stopSigns: trafficControls.stopSigns,
    zebraZones: signalVisuals.zebraZones || [],
    tlByNodeId: new Map(trafficControls.trafficLights.map((tl) => [tl.nodeId, tl])),
    stopEdgeIds: new Set(trafficControls.stopSigns.map((s) => s.edgeId)),
    phaseByNodeId: new Map(),
    visuals: signalVisuals,
  };

  if (scene) {
    scene.add(trafficGroup);
  }

  const trafficVehicleColliders = trafficVehicles.map((v) => v.collider);
  return {
    trafficGroup,
    trafficLanes,
    trafficVehicles,
    trafficVehicleColliders,
    roadGraph,
    trafficControls,
    zebraZones: signalVisuals.zebraZones || [],
    headlightBeamMesh,
    setTimeOfDay: setTrafficTimeOfDay,
  };
}

export function sampleLanePoint(lane, dist) {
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

let mobileTrafficTick = 0;
let _activeTrafficSignalState = null;

// Shared geometries/materials/textures for arterial traffic lights & Costa Rica "ALTO" signs
let _sharedSignalGeos = null;
let _sharedSignalMats = null;
let _sharedAltoTexture = undefined;
let _sharedAltoPostTexture = undefined;

function getSharedSignalGeometries() {
  if (_sharedSignalGeos) return _sharedSignalGeos;
  // Use thetaStart = Math.PI / 8 so BOTH vertex positions and UVs align with flat horizontal top/bottom edges
  // without rotating the "ALTO" text texture.
  const altoDisc = new THREE.CircleGeometry(0.045, 8, Math.PI / 8);
  const altoPlateBody = new THREE.CylinderGeometry(0.046, 0.046, 0.004, 8);
  altoPlateBody.rotateX(Math.PI / 2);
  altoPlateBody.rotateZ(Math.PI / 8);

  _sharedSignalGeos = {
    tlPole: new THREE.CylinderGeometry(0.020, 0.025, 0.56, 8),
    tlBase: new THREE.CylinderGeometry(0.042, 0.050, 0.04, 8),
    tlArm: new THREE.BoxGeometry(0.38, 0.026, 0.026),
    tlHead: new THREE.BoxGeometry(0.084, 0.21, 0.072),
    tlLens: new THREE.CircleGeometry(0.024, 10),
    pedPost: new THREE.CylinderGeometry(0.013, 0.016, 0.36, 6),
    pedHead: new THREE.BoxGeometry(0.056, 0.115, 0.046),
    pedLens: new THREE.CircleGeometry(0.018, 10),
    altoBase: new THREE.CylinderGeometry(0.026, 0.034, 0.028, 8),
    // Compact Costa Rica MOPT R-1-1 "ALTO" stop sign scaled proportionally to the Scout avatar (~0.227 total height)
    altoFooting: new THREE.BoxGeometry(0.036, 0.005, 0.036),
    altoCollar: new THREE.BoxGeometry(0.017, 0.010, 0.013),
    altoPost: new THREE.BoxGeometry(0.011, 0.168, 0.0065),
    altoBracket: new THREE.BoxGeometry(0.013, 0.022, 0.003),
    altoPlateBody,
    altoDisc,
    shelterSignFrame: new THREE.BoxGeometry(0.34, 0.085, 0.020),
    shelterSignFace: new THREE.PlaneGeometry(0.328, 0.075),
    shelterPostBase: new THREE.CylinderGeometry(0.018, 0.024, 0.022, 8),
  };
  return _sharedSignalGeos;
}

function getAltoPostTexture() {
  if (_sharedAltoPostTexture !== undefined) return _sharedAltoPostTexture;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    _sharedAltoPostTexture = null;
    return null;
  }
  const w = 64;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) {
    _sharedAltoPostTexture = null;
    return null;
  }

  // Light galvanized U-channel profile (multiplied by material color clampAlbedoHex(0xb4bcc4))
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, "#d4dae0");
  grad.addColorStop(0.16, "#f4f7fa");
  grad.addColorStop(0.24, "#cfd6dd");
  grad.addColorStop(0.5, "#e4e9ee");
  grad.addColorStop(0.76, "#cfd6dd");
  grad.addColorStop(0.84, "#f4f7fa");
  grad.addColorStop(1.0, "#d4dae0");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical channel flange lines
  ctx.fillStyle = "rgba(65, 76, 88, 0.22)";
  ctx.fillRect(11, 0, 2, h);
  ctx.fillRect(w - 13, 0, 2, h);

  // Vertical row of circular perforations with subtle stamped relief/shadow
  const holeCount = 13;
  const topMargin = 26;
  const bottomMargin = 26;
  const step = (h - topMargin - bottomMargin) / (holeCount - 1);
  const cx = w * 0.5;
  const r = 7.5;
  for (let i = 0; i < holeCount; i++) {
    const cy = topMargin + i * step;
    // Lower-right bevel highlight
    ctx.beginPath();
    ctx.arc(cx + 1.0, cy + 1.2, r + 1.1, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.62)";
    ctx.fill();
    // Upper-left inner shadow ring
    ctx.beginPath();
    ctx.arc(cx - 0.8, cy - 0.8, r + 0.8, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(38, 46, 56, 0.52)";
    ctx.fill();
    // Dark through-hole core
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = "#2b323b";
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  _sharedAltoPostTexture = tex;
  return tex;
}

function getAltoSignTexture() {
  if (_sharedAltoTexture !== undefined) return _sharedAltoTexture;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    _sharedAltoTexture = null;
    return null;
  }
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) {
    _sharedAltoTexture = null;
    return null;
  }

  const cx = size * 0.5;
  const cy = size * 0.5;
  const drawOctagon = (r, fillStyle) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
  };

  // Authentic Costa Rica MOPT R-1-1 crisp white/light-grey outer border & clean vivid red core
  const redCss = "#d42323";
  const borderCss = "#f2f4f6";
  const rimCss = "#d6dce2";
  const textCss = "#ffffff";
  ctx.fillStyle = rimCss;
  ctx.fillRect(0, 0, size, size);
  drawOctagon(256, rimCss);
  drawOctagon(249, borderCss);
  drawOctagon(222, redCss);

  // Bold highway-style condensed uppercase "ALTO" centered strictly horizontally
  ctx.save();
  ctx.translate(cx, cy + 4);
  ctx.scale(0.86, 1.04);
  ctx.fillStyle = textCss;
  ctx.font = "900 144px 'Arial Narrow', 'Helvetica Neue', system-ui, -apple-system, 'Segoe UI', Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("ALTO", 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  _sharedAltoTexture = tex;
  return tex;
}

function getSharedSignalMaterials() {
  if (_sharedSignalMats) return _sharedSignalMats;
  const altoTex = getAltoSignTexture();
  const altoPostTex = getAltoPostTexture();
  const altoPostFace = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0xb4bcc4),
    map: altoPostTex || null,
    roughness: 0.42,
    metalness: 0.62,
  });
  const altoPostSide = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0xb4bcc4),
    roughness: 0.42,
    metalness: 0.62,
  });
  _sharedSignalMats = {
    pole: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x2f3540), roughness: 0.65, metalness: 0.55 }),
    housing: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x1e232b), roughness: 0.62, metalness: 0.38 }),
    altoFooting: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xa8b1ba), roughness: 0.52, metalness: 0.48 }),
    altoPost: altoPostFace,
    altoPostMats: [altoPostSide, altoPostSide, altoPostSide, altoPostSide, altoPostFace, altoPostFace],
    altoBracket: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x98a2ac), roughness: 0.46, metalness: 0.58 }),
    altoBack: new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xc6cdd4), roughness: 0.42, metalness: 0.56 }),
    altoFace: new THREE.MeshStandardMaterial({
      color: altoTex ? 0xffffff : 0xd42323,
      map: altoTex || null,
      roughness: 0.38,
      metalness: 0.06,
    }),
  };
  return _sharedSignalMats;
}

export function createAltoSignGroup(name = "altoSign") {
  const geos = getSharedSignalGeometries();
  const mats = getSharedSignalMaterials();
  const signGroup = new THREE.Group();
  signGroup.name = name;

  const base = new THREE.Mesh(geos.altoFooting, mats.altoFooting);
  base.position.set(0, 0.0025, 0);
  signGroup.add(base);

  const collar = new THREE.Mesh(geos.altoCollar, mats.altoFooting);
  collar.position.set(0, 0.010, 0);
  signGroup.add(collar);

  // Perforated galvanized rectangular post strictly behind the plate (z = 0, top y = 0.173 < plate center 0.184)
  // Uses single shared material `mats.altoPost` so static batching merges all ALTO posts into 1 draw call
  const post = new THREE.Mesh(geos.altoPost, mats.altoPost);
  post.position.set(0, 0.089, 0);
  post.castShadow = true;
  signGroup.add(post);

  const bracket = new THREE.Mesh(geos.altoBracket, mats.altoBracket);
  bracket.position.set(0, 0.166, 0.0048);
  signGroup.add(bracket);

  const plateBody = new THREE.Mesh(geos.altoPlateBody, mats.altoBack);
  plateBody.position.set(0, 0.184, 0.0085);
  plateBody.castShadow = true;
  signGroup.add(plateBody);

  // Front face separated by 0.0027 from plateBody front (+0.0105) to prevent z-fighting
  const face = new THREE.Mesh(geos.altoDisc, mats.altoFace);
  face.position.set(0, 0.184, 0.0132);
  signGroup.add(face);

  return signGroup;
}

function createLensMaterial(hexOn) {
  return new THREE.MeshStandardMaterial({
    color: hexOn,
    emissive: hexOn,
    emissiveIntensity: 0.08,
    roughness: 0.25,
    metalness: 0.1,
  });
}

function getCorridorPerpDist(px, pz, centerXFn) {
  const slope = (centerXFn(pz + 0.25) - centerXFn(pz - 0.25)) / 0.5;
  return Math.abs(px - centerXFn(pz)) / Math.hypot(1, slope);
}

function isOutsideMajorCorridorAsphalt(px, pz, margin = 0.06) {
  if (pz >= -20.5 && pz <= BOULEVARD_END_Z + 0.35) {
    if (getCorridorPerpDist(px, pz, getBoulevardCenterX) < BOULEVARD_END_ENTRANCE_HALF_WIDTH + margin) {
      return false;
    }
    if (isInBoulevardMedian(px, pz, margin)) {
      return false;
    }
  }
  if (pz >= -8.0 && pz <= 21.0) {
    if (getCorridorPerpDist(px, pz, getRuta207SectorCenterX) < RUTA_207_HALF_WIDTH + margin) {
      return false;
    }
  }
  if (pz >= 3.0 && pz <= 17.8) {
    if (getCorridorPerpDist(px, pz, getDiag66CenterX) < 0.245 + margin) {
      return false;
    }
  }
  return true;
}

function isGridCellFlagged(grid, worldToNavGrid, px, pz) {
  if (!grid || !worldToNavGrid) return false;
  const { gx, gz } = worldToNavGrid(px, pz);
  if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) return false;
  return grid[gz * NAV_RES + gx] === 1;
}

function isInZebraFootprint(px, pz, zebraZones, pad = 0.08) {
  if (!zebraZones || zebraZones.length === 0) return false;
  for (let i = 0; i < zebraZones.length; i++) {
    const zf = zebraZones[i];
    const dx = px - zf.cx;
    const dz = pz - zf.cz;
    const along = Math.abs(dx * zf.ox + dz * zf.oz);
    const across = Math.abs(dx * zf.rx + dz * zf.rz);
    if (along <= zf.halfLen + pad && across <= zf.halfW + pad) {
      return true;
    }
  }
  return false;
}

function isSafeSidewalkControlSpot(
  px,
  pz,
  guardCtx,
  {
    minCurbDist = 0.08,
    corridorMargin = 0.06,
    roadPad = 0.05,
    obstPad = 0.10,
    zebraPad = 0.08,
    minGroundY = 0.90,
    maxGroundY = 1.24,
  } = {}
) {
  if (!isOutsideMajorCorridorAsphalt(px, pz, corridorMargin)) return false;
  if (isInTiribiWaterwayBlocked(px, pz, 0.14)) return false;
  if (isInZebraFootprint(px, pz, guardCtx.zebraZones, zebraPad)) return false;

  const diagPad = roadPad * Math.SQRT1_2;
  const footprintRing = roadPad > 0
    ? [
        [roadPad, 0],
        [-roadPad, 0],
        [0, roadPad],
        [0, -roadPad],
        [diagPad, diagPad],
        [-diagPad, diagPad],
        [diagPad, -diagPad],
        [-diagPad, -diagPad],
      ]
    : [];

  for (let i = 0; i < footprintRing.length; i++) {
    const rx = px + footprintRing[i][0];
    const rz = pz + footprintRing[i][1];
    if (!isOutsideMajorCorridorAsphalt(rx, rz, Math.max(0.02, corridorMargin - 0.02))) return false;
  }

  if (guardCtx.sampleCurbSignedDist) {
    const s = guardCtx.sampleCurbSignedDist(px, pz);
    if (Number.isFinite(s) && s < minCurbDist) return false;
    const edgeMinCurb = Math.min(0.035, minCurbDist * 0.5);
    for (let i = 0; i < footprintRing.length; i++) {
      const se = guardCtx.sampleCurbSignedDist(px + footprintRing[i][0], pz + footprintRing[i][1]);
      if (Number.isFinite(se) && se < edgeMinCurb) return false;
    }
  }

  if (guardCtx.getGroundY) {
    const gy = guardCtx.getGroundY(px, pz);
    if (!Number.isFinite(gy) || gy < minGroundY || gy > maxGroundY) return false;
  }

  if (guardCtx.roadGrid && guardCtx.worldToNavGrid) {
    if (isGridCellFlagged(guardCtx.roadGrid, guardCtx.worldToNavGrid, px, pz)) return false;
    for (let i = 0; i < footprintRing.length; i++) {
      if (
        isGridCellFlagged(
          guardCtx.roadGrid,
          guardCtx.worldToNavGrid,
          px + footprintRing[i][0],
          pz + footprintRing[i][1]
        )
      ) {
        return false;
      }
    }
  }

  if (guardCtx.obstacleGrid && guardCtx.worldToNavGrid) {
    if (isGridCellFlagged(guardCtx.obstacleGrid, guardCtx.worldToNavGrid, px, pz)) return false;
    if (obstPad > 0) {
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        if (
          isGridCellFlagged(
            guardCtx.obstacleGrid,
            guardCtx.worldToNavGrid,
            px + Math.cos(ang) * obstPad,
            pz + Math.sin(ang) * obstPad
          )
        ) {
          return false;
        }
      }
    }
  }

  return true;
}

function findSafeSidewalkControlSpot(
  x,
  z,
  dirX,
  dirZ,
  guardCtx,
  {
    minCurbDist = 0.08,
    corridorMargin = 0.06,
    roadPad = 0.05,
    obstPad = 0.10,
    zebraPad = 0.08,
    maxStep = 0.85,
    step = 0.04,
  } = {}
) {
  const opts = { minCurbDist, corridorMargin, roadPad, obstPad, zebraPad };
  if (isSafeSidewalkControlSpot(x, z, guardCtx, opts)) {
    return { x, z, moved: false };
  }
  const len = Math.max(1e-6, Math.hypot(dirX, dirZ));
  const ux = dirX / len;
  const uz = dirZ / len;
  for (let d = step; d <= maxStep + 1e-6; d += step) {
    const px = x + ux * d;
    const pz = z + uz * d;
    if (isSafeSidewalkControlSpot(px, pz, guardCtx, opts)) {
      return { x: px, z: pz, moved: true };
    }
  }
  return null;
}

function updateSignalLensColors(axisMats, phaseColor) {
  axisMats.red.emissiveIntensity = phaseColor === "red" ? 2.4 : 0.06;
  axisMats.red.color.setHex(phaseColor === "red" ? 0xff3b30 : 0x3b1313);
  axisMats.yellow.emissiveIntensity = phaseColor === "yellow" ? 2.2 : 0.06;
  axisMats.yellow.color.setHex(phaseColor === "yellow" ? 0xfacc15 : 0x3d3210);
  axisMats.green.emissiveIntensity = phaseColor === "green" ? 2.2 : 0.06;
  axisMats.green.color.setHex(phaseColor === "green" ? 0x22c55e : 0x10331d);
}

// Accessible Costa Rica pedestrian traffic light audio synthesizer (Web Audio API, zero external files)
const _signalAudio = {
  ctx: null,
  listenerAttached: false,
  beepAccum: 0,
  maxAudibleDist: 3.2,
};

function unlockSignalAudio() {
  if (typeof window === "undefined") return;
  try {
    if (!_signalAudio.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      _signalAudio.ctx = new AudioCtx();
    }
    if (_signalAudio.ctx.state === "suspended") {
      const p = _signalAudio.ctx.resume();
      if (p && typeof p.catch === "function") p.catch(() => {});
    }
  } catch {
    // Ignore autoplay or Web Audio restrictions safely
  }
}

function attachSignalAudioUnlockListeners() {
  if (_signalAudio.listenerAttached || typeof window === "undefined") return;
  _signalAudio.listenerAttached = true;
  const opts = { once: true, passive: true };
  try {
    window.addEventListener("pointerdown", unlockSignalAudio, opts);
    window.addEventListener("keydown", unlockSignalAudio, opts);
    window.addEventListener("touchstart", unlockSignalAudio, opts);
  } catch {
    // Ignore non-browser environments safely
  }
}

function playSignalBeep(freqHz, durationS, gainPeak) {
  const ctx = _signalAudio.ctx;
  if (!ctx || ctx.state !== "running" || gainPeak <= 0.002) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freqHz, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationS);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationS + 0.01);
  } catch {
    // Never throw if audio playback is blocked
  }
}

function updateTrafficSignalAudio(dt, signalStateCtx, playerPos) {
  if (!signalStateCtx || !playerPos || typeof window === "undefined") return;
  const lights = signalStateCtx.trafficLights;
  if (!lights || lights.length === 0) return;

  attachSignalAudioUnlockListeners();

  let nearest = null;
  let minDist = _signalAudio.maxAudibleDist;
  for (let k = 0; k < lights.length; k++) {
    const tl = lights[k];
    const d = Math.hypot(playerPos.x - tl.x, playerPos.z - tl.z);
    if (d < minDist) {
      minDist = d;
      nearest = tl;
    }
  }
  if (!nearest) {
    _signalAudio.beepAccum = 0;
    return;
  }

  const ph = signalStateCtx.phaseByNodeId.get(nearest.nodeId);
  if (!ph) return;

  // Match the pedestrian axis aligned with the player's approach to the crossing
  const dx = Math.abs(playerPos.x - nearest.x);
  const dz = Math.abs(playerPos.z - nearest.z);
  const walkGreen = dx >= dz ? ph.ew === "green" : ph.ns === "green";

  const norm = 1 - minDist / _signalAudio.maxAudibleDist;
  const vol = norm * norm * 0.14;
  const interval = walkGreen ? 0.26 : 1.15;

  _signalAudio.beepAccum += dt;
  if (_signalAudio.beepAccum >= interval) {
    _signalAudio.beepAccum = 0;
    if (walkGreen) {
      playSignalBeep(960, 0.075, vol);
    } else {
      playSignalBeep(520, 0.065, vol * 0.45);
    }
  }
}

// Short synthesized vehicle alert horn (Web Audio API, pitch differentiated by vehicle kind)
const VEHICLE_HORN_COOLDOWN_S = 3.8;
const VEHICLE_HORN_MAX_DIST = 4.2;
const VEHICLE_HORN_SPECS = Object.freeze({
  bus: { freq: 185, detuneFreq: 233, duration: 0.24, gain: 0.15, type: "sawtooth" },
  truck: { freq: 205, detuneFreq: 258, duration: 0.22, gain: 0.14, type: "sawtooth" },
  pickup: { freq: 340, detuneFreq: 428, duration: 0.16, gain: 0.11, type: "triangle" },
  suv: { freq: 355, detuneFreq: 447, duration: 0.16, gain: 0.11, type: "triangle" },
  sedan: { freq: 390, detuneFreq: 492, duration: 0.15, gain: 0.10, type: "triangle" },
  taxi: { freq: 410, detuneFreq: 516, duration: 0.15, gain: 0.10, type: "triangle" },
  hatchback: { freq: 430, detuneFreq: 540, duration: 0.14, gain: 0.095, type: "triangle" },
  moto: { freq: 660, detuneFreq: 740, duration: 0.11, gain: 0.08, type: "square" },
});

function playVehicleHornAlert(kind, distToPlayer) {
  if (typeof window === "undefined") return false;
  attachSignalAudioUnlockListeners();
  const ctx = _signalAudio.ctx;
  if (!ctx || ctx.state !== "running") return false;
  if (!Number.isFinite(distToPlayer) || distToPlayer >= VEHICLE_HORN_MAX_DIST) return false;

  const spec = VEHICLE_HORN_SPECS[kind] || VEHICLE_HORN_SPECS.sedan;
  const norm = Math.max(0, 1 - distToPlayer / VEHICLE_HORN_MAX_DIST);
  const gainPeak = spec.gain * norm * norm;
  if (gainPeak <= 0.002) return false;

  try {
    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(kind === "bus" || kind === "truck" ? 720 : 1450, now);

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = spec.type;
    oscB.type = spec.type;
    oscA.frequency.setValueAtTime(spec.freq, now);
    oscB.frequency.setValueAtTime(spec.detuneFreq, now);

    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    masterGain.gain.setValueAtTime(gainPeak * 0.85, now + spec.duration * 0.65);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + spec.duration);

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    oscA.start(now);
    oscB.start(now);
    const stopAt = now + spec.duration + 0.02;
    oscA.stop(stopAt);
    oscB.stop(stopAt);
    return true;
  } catch {
    // Safe fallback if AudioContext is locked, muted or unavailable
    return false;
  }
}

export function getActiveTrafficControlsSnapshot() {
  if (!_activeTrafficSignalState) return null;
  return {
    trafficLights: _activeTrafficSignalState.trafficLights || [],
    stopSigns: _activeTrafficSignalState.stopSigns || [],
    phaseByNodeId: _activeTrafficSignalState.phaseByNodeId,
  };
}

function updatePedLensColors(pedMats, canWalk) {
  pedMats.red.emissiveIntensity = canWalk ? 0.06 : 2.2;
  pedMats.red.color.setHex(canWalk ? 0x3b1313 : 0xff3b30);
  pedMats.green.emissiveIntensity = canWalk ? 2.4 : 0.06;
  pedMats.green.color.setHex(canWalk ? 0x22c55e : 0x10331d);
}

function buildTrafficControls3D(
  trafficGroup,
  trafficControls,
  roadGraph,
  sampleCurbSignedDist,
  getGroundY,
  gridCtx = {}
) {
  const geos = getSharedSignalGeometries();
  const mats = getSharedSignalMaterials();
  const visuals = [];
  const staticControlsGroup = new THREE.Group();
  staticControlsGroup.name = "trafficControlsStatic";

  // Precompute crosswalk zebras + white ALTO stop lines FIRST so poles and ALTO signs never invade them.
  // Only 2 crosswalks total on Bulevar C. 39 (one at each boulevard traffic light, on the park side,
  // skipping the raised median island so it runs cleanly from the park sidewalk to the opposite street).
  const markingItems = [];
  const zebraZones = [];
  const ZEBRA_LENGTH = 0.22;
  const ZEBRA_STRIPE_W = 0.044;
  const ZEBRA_PITCH = 0.102;
  const STOP_LINE_LENGTH = 0.052;
  const CURB_MARGIN = 0.05;
  const MEDIAN_CLEAR_HALF = 0.10;
  const parkCx = (CENTRAL_PARK_BOUNDS.minX + CENTRAL_PARK_BOUNDS.maxX) * 0.5;
  const parkCz = (CENTRAL_PARK_BOUNDS.minZ + CENTRAL_PARK_BOUNDS.maxZ) * 0.5;

  const measureHalfWidth = (cx, cz, ux, uz, fallback) => {
    if (!sampleCurbSignedDist) return fallback;
    let best = 0;
    for (let d = 0.04; d <= 1.25; d += 0.04) {
      const sd = sampleCurbSignedDist(cx + ux * d, cz + uz * d);
      if (Number.isFinite(sd) && sd < -0.015) {
        best = d;
      } else if (d > 0.16) {
        // Keep scanning slightly past a thin center median strip on divided boulevards
        const beyond = sampleCurbSignedDist(cx + ux * (d + 0.16), cz + uz * (d + 0.16));
        if (!(Number.isFinite(beyond) && beyond < -0.015)) {
          break;
        }
      }
    }
    return best > 0.12 ? best : fallback;
  };

  if (roadGraph && Array.isArray(roadGraph.nodes) && Array.isArray(roadGraph.edges)) {
    for (const tl of trafficControls.trafficLights || []) {
      const node = roadGraph.nodes[tl.nodeId];
      if (!node) continue;

      // Only draw crosswalks on the 2 Bulevar C. 39 traffic lights
      const hasBoulevard = Array.isArray(tl.streets) && tl.streets.includes("bulevar_c39");
      if (!hasBoulevard) continue;

      // Group all incident edges (in + out) by unique outward arm direction
      const arms = [];
      const addArmEdge = (edge, outX, outZ, isIncoming) => {
        const len = Math.max(1e-6, Math.hypot(outX, outZ));
        const ux = outX / len;
        const uz = outZ / len;
        let arm = null;
        for (let a = 0; a < arms.length; a++) {
          if (arms[a].ux * ux + arms[a].uz * uz > 0.75) {
            arm = arms[a];
            break;
          }
        }
        if (!arm) {
          arm = { ux, uz, streetId: edge.streetId, inEdges: [] };
          arms.push(arm);
        }
        if (isIncoming) arm.inEdges.push(edge);
      };

      for (const eid of node.inEdges || []) {
        const edge = roadGraph.edges[eid];
        if (!edge || !edge.endDir) continue;
        addArmEdge(edge, -edge.endDir.x, -edge.endDir.z, true);
      }
      for (const eid of node.outEdges || []) {
        const edge = roadGraph.edges[eid];
        if (!edge || !edge.startDir) continue;
        addArmEdge(edge, edge.startDir.x, edge.startDir.z, false);
      }

      // Pick strictly the ONE bulevar_c39 arm facing toward the central park (the other 3 arms are skipped)
      let parkArm = null;
      let bestDot = -Infinity;
      for (const arm of arms) {
        if (arm.streetId !== "bulevar_c39") continue;
        const dotPark = (parkCx - tl.x) * arm.ux + (parkCz - tl.z) * arm.uz;
        if (dotPark > bestDot) {
          bestDot = dotPark;
          parkArm = arm;
        }
      }
      if (!parkArm) continue;

      const ox = parkArm.ux;
      const oz = parkArm.uz;
      const rx = -oz;
      const rz = ox;
      const yaw = Math.atan2(ox, oz);

      const defaultHalfW = 0.62;
      const crossDist = 0.42;
      const baseX = tl.x + ox * crossDist;
      const baseZ = tl.z + oz * crossDist;

      // Measure exact asphalt span from left curb to right curb
      const posHalf = measureHalfWidth(baseX, baseZ, rx, rz, defaultHalfW);
      const negHalf = measureHalfWidth(baseX, baseZ, -rx, -rz, defaultHalfW);
      const shift = (posHalf - negHalf) * 0.5;
      const totalW = Math.max(0.28, (posHalf + negHalf) - CURB_MARGIN * 2);
      const centerX = baseX + rx * shift;
      const centerZ = baseZ + rz * shift;

      const stripeCount = Math.max(4, Math.floor(totalW / ZEBRA_PITCH) + 1);
      const span = (stripeCount - 1) * ZEBRA_PITCH;
      zebraZones.push({
        cx: centerX,
        cz: centerZ,
        ox,
        oz,
        rx,
        rz,
        halfW: span * 0.5 + ZEBRA_STRIPE_W * 0.5,
        halfLen: ZEBRA_LENGTH * 0.5,
      });

      const zebraRoadCapY = Number.isFinite(gridCtx?.roadY) ? gridCtx.roadY + 0.002 : 1.126;
      for (let s = 0; s < stripeCount; s++) {
        const off = -span * 0.5 + s * ZEBRA_PITCH;
        // Leave a clean gap so the crosswalk never paints over the boulevard median island
        if (Math.abs(off) < MEDIAN_CLEAR_HALF) continue;
        const px = centerX + rx * off;
        const pz = centerZ + rz * off;
        if (sampleCurbSignedDist) {
          const sd = sampleCurbSignedDist(px, pz);
          if (Number.isFinite(sd) && sd >= -0.02) continue;
        }
        const gy = Math.min(getGroundY(px, pz), zebraRoadCapY);
        markingItems.push({ x: px, y: gy + 0.0045, z: pz, yaw, sx: ZEBRA_STRIPE_W, sz: ZEBRA_LENGTH });
      }

      // White transverse ALTO stop line behind the zebra on each incoming boulevard lane
      const stopLineDist = crossDist + ZEBRA_LENGTH * 0.5 + 0.11;
      for (const edge of parkArm.inEdges) {
        const laneW = 0.44;
        const halfDistFromCenter = 0.34;
        const slX = (tl.x + ox * stopLineDist) - rx * halfDistFromCenter + rx * shift;
        const slZ = (tl.z + oz * stopLineDist) - rz * halfDistFromCenter + rz * shift;
        if (sampleCurbSignedDist) {
          const sd = sampleCurbSignedDist(slX, slZ);
          if (Number.isFinite(sd) && sd >= -0.01) continue;
        }
        const slGy = Math.min(getGroundY(slX, slZ), zebraRoadCapY);
        markingItems.push({ x: slX, y: slGy + 0.0045, z: slZ, yaw, sx: laneW, sz: STOP_LINE_LENGTH });
      }
    }
  }

  const guardCtx = {
    sampleCurbSignedDist,
    getGroundY,
    roadGrid: gridCtx.roadGrid || null,
    obstacleGrid: gridCtx.obstacleGrid || null,
    worldToNavGrid: gridCtx.worldToNavGrid || null,
    zebraZones,
  };

  // 1) Arterial Traffic Lights + Pedestrian Signals (strictly on sidewalk corners outside asphalt, obstacles & zebras)
  for (const tl of trafficControls.trafficLights || []) {
    const cornerCandidates = [
      [1, 1],
      [-1, -1],
      [-1, 1],
      [1, -1],
    ];
    let placed = null;
    let placedCorner = [1, 1];
    for (const [sx, sz] of cornerCandidates) {
      const startX = tl.x + sx * 0.62;
      const startZ = tl.z + sz * 0.62;
      const pos = findSafeSidewalkControlSpot(startX, startZ, sx, sz, guardCtx, {
        minCurbDist: 0.12,
        corridorMargin: 0.08,
        roadPad: 0.06,
        obstPad: 0.11,
        zebraPad: 0.08,
        maxStep: 0.95,
      });
      if (pos) {
        placed = pos;
        placedCorner = [sx, sz];
        break;
      }
    }
    if (!placed) {
      continue;
    }

    const gy = getGroundY(placed.x, placed.z);
    const root = new THREE.Group();
    root.name = `trafficLight_${tl.id}`;
    root.position.set(placed.x, gy, placed.z);

    const base = new THREE.Mesh(geos.tlBase, mats.pole);
    base.position.y = 0.02;
    root.add(base);

    const pole = new THREE.Mesh(geos.tlPole, mats.pole);
    pole.position.y = 0.28;
    pole.castShadow = false;
    root.add(pole);

    // Orient horizontal arm toward intersection center
    const toCenterYaw = Math.atan2(tl.x - placed.x, tl.z - placed.z);
    const armPivot = new THREE.Group();
    armPivot.position.y = 0.54;
    armPivot.rotation.y = toCenterYaw - Math.PI * 0.5;
    const arm = new THREE.Mesh(geos.tlArm, mats.pole);
    arm.position.x = 0.17;
    armPivot.add(arm);
    root.add(armPivot);

    // Per-light axis lens materials (only 3 controllers total -> minimal state changes)
    const nsMats = {
      red: createLensMaterial(0xff3b30),
      yellow: createLensMaterial(0xfacc15),
      green: createLensMaterial(0x22c55e),
    };
    const ewMats = {
      red: createLensMaterial(0xff3b30),
      yellow: createLensMaterial(0xfacc15),
      green: createLensMaterial(0x22c55e),
    };
    // Pedestrian crossing lights:
    // pedCrossNsMats = for pedestrians crossing the NS street (green when EW vehicles are green)
    // pedCrossEwMats = for pedestrians crossing the EW street (green when NS vehicles are green)
    const pedCrossNsMats = {
      red: createLensMaterial(0xff3b30),
      green: createLensMaterial(0x22c55e),
    };
    const pedCrossEwMats = {
      red: createLensMaterial(0xff3b30),
      green: createLensMaterial(0x22c55e),
    };

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.52, 0);
    // Attach head toward intersection center along shorter mast arm
    const dxC = tl.x - placed.x;
    const dzC = tl.z - placed.z;
    const dcLen = Math.max(1e-6, Math.hypot(dxC, dzC));
    headGroup.position.x = (dxC / dcLen) * 0.29;
    headGroup.position.z = (dzC / dcLen) * 0.29;

    const housing = new THREE.Mesh(geos.tlHead, mats.housing);
    headGroup.add(housing);

    const addLensFace = (axisMats, rotY, offsetX, offsetZ) => {
      const specs = [
        [axisMats.red, 0.064],
        [axisMats.yellow, 0.0],
        [axisMats.green, -0.064],
      ];
      for (const [m, ly] of specs) {
        const lens = new THREE.Mesh(geos.tlLens, m);
        lens.position.set(offsetX, ly, offsetZ);
        lens.rotation.y = rotY;
        lens.userData.isAnimated = true;
        headGroup.add(lens);
      }
    };
    // NS faces (+Z and -Z)
    addLensFace(nsMats, 0, 0, 0.038);
    addLensFace(nsMats, Math.PI, 0, -0.038);
    // EW faces (+X and -X)
    addLensFace(ewMats, Math.PI * 0.5, 0.044, 0);
    addLensFace(ewMats, -Math.PI * 0.5, -0.044, 0);

    root.add(headGroup);

    // Helper to build a compact pedestrian signal head (red stop / green walk)
    const addPedHead = (parent, px, py, pz, pedMats, rotY) => {
      const pedG = new THREE.Group();
      pedG.position.set(px, py, pz);
      pedG.rotation.y = rotY;
      const box = new THREE.Mesh(geos.pedHead, mats.housing);
      pedG.add(box);
      const rLens = new THREE.Mesh(geos.pedLens, pedMats.red);
      rLens.position.set(0, 0.025, 0.025);
      rLens.userData.isAnimated = true;
      pedG.add(rLens);
      const gLens = new THREE.Mesh(geos.pedLens, pedMats.green);
      gLens.position.set(0, -0.025, 0.025);
      gLens.userData.isAnimated = true;
      pedG.add(gLens);
      // Mirror on back side so readable from either sidewalk perspective
      const rLensB = new THREE.Mesh(geos.pedLens, pedMats.red);
      rLensB.position.set(0, 0.025, -0.025);
      rLensB.rotation.y = Math.PI;
      rLensB.userData.isAnimated = true;
      pedG.add(rLensB);
      const gLensB = new THREE.Mesh(geos.pedLens, pedMats.green);
      gLensB.position.set(0, -0.025, -0.025);
      gLensB.rotation.y = Math.PI;
      gLensB.userData.isAnimated = true;
      pedG.add(gLensB);
      parent.add(pedG);
    };

    // Mount pedestrian heads on the main signal pole facing across both streets
    addPedHead(root, 0, 0.30, 0, pedCrossNsMats, Math.PI * 0.5);
    addPedHead(root, 0, 0.30, 0, pedCrossEwMats, 0);
    staticControlsGroup.add(root);

    // Companion pedestrian signal post on the opposite diagonal sidewalk corner (omit if no safe sidewalk)
    const oppSx = -placedCorner[0];
    const oppSz = -placedCorner[1];
    const oppStartX = tl.x + oppSx * 0.60;
    const oppStartZ = tl.z + oppSz * 0.60;
    const oppPos = findSafeSidewalkControlSpot(oppStartX, oppStartZ, oppSx, oppSz, guardCtx, {
      minCurbDist: 0.12,
      corridorMargin: 0.08,
      roadPad: 0.06,
      obstPad: 0.11,
      zebraPad: 0.08,
      maxStep: 0.95,
    });
    if (oppPos) {
      const oppGy = getGroundY(oppPos.x, oppPos.z);
      const pedRoot = new THREE.Group();
      pedRoot.name = `pedSignal_${tl.id}`;
      pedRoot.position.set(oppPos.x, oppGy, oppPos.z);

      const pedBase = new THREE.Mesh(geos.altoBase, mats.housing);
      pedBase.position.y = 0.014;
      pedRoot.add(pedBase);

      const pedPost = new THREE.Mesh(geos.pedPost, mats.pole);
      pedPost.position.y = 0.18;
      pedRoot.add(pedPost);
      addPedHead(pedRoot, 0, 0.35, 0, pedCrossNsMats, Math.PI * 0.5);
      addPedHead(pedRoot, 0, 0.35, 0, pedCrossEwMats, 0);
      staticControlsGroup.add(pedRoot);
    }

    const initPhase = evaluateTrafficLightPhase(0, tl.phaseOffset);
    updateSignalLensColors(nsMats, initPhase.ns);
    updateSignalLensColors(ewMats, initPhase.ew);
    const initWalkNs = initPhase.ns === "red" && initPhase.ew === "green";
    const initWalkEw = initPhase.ew === "red" && initPhase.ns === "green";
    updatePedLensColors(pedCrossNsMats, initWalkNs);
    updatePedLensColors(pedCrossEwMats, initWalkEw);

    visuals.push({
      nodeId: tl.nodeId,
      phaseOffset: tl.phaseOffset,
      nsMats,
      ewMats,
      pedCrossNsMats,
      pedCrossEwMats,
      lastNs: initPhase.ns,
      lastEw: initPhase.ew,
      lastWalkNs: initWalkNs,
      lastWalkEw: initWalkEw,
    });
  }

  // 2) Costa Rica octagonal "ALTO" stop signs on right-hand exterior sidewalk of approaches
  // Validated outside asphalt (including Bulevar C. 39, Vía 207 & Diag. 66), walls/facades & zebras.
  // Omitted cleanly if no safe sidewalk spot exists (e.g. narrow Vía 207 junctions).
  const altoStats = {
    total: 0,
    placed: 0,
    moved: 0,
    omitted: 0,
    via207Moved: 0,
    via207Omitted: 0,
    blvdMoved: 0,
    blvdOmitted: 0,
  };
  for (const s of trafficControls.stopSigns || []) {
    altoStats.total++;
    // Right-hand perpendicular vector for traffic traveling along (dirX, dirZ)
    const dirLen = Math.max(1e-6, Math.hypot(s.dirX, s.dirZ));
    const dx = s.dirX / dirLen;
    const dz = s.dirZ / dirLen;
    const rightX = -dz;
    const rightZ = dx;

    const nearBlvd =
      s.nodeZ >= -20.5 &&
      s.nodeZ <= BOULEVARD_END_Z + 0.5 &&
      getCorridorPerpDist(s.nodeX, s.nodeZ, getBoulevardCenterX) <= BOULEVARD_END_ENTRANCE_HALF_WIDTH + 1.2;
    const nearVia207 =
      s.nodeZ >= -8.0 &&
      s.nodeZ <= 21.0 &&
      getCorridorPerpDist(s.nodeX, s.nodeZ, getRuta207SectorCenterX) <= RUTA_207_HALF_WIDTH + 1.2;

    const altoOpts = {
      minCurbDist: 0.08,
      corridorMargin: 0.06,
      roadPad: 0.05,
      obstPad: 0.09,
      zebraPad: 0.08,
      maxStep: 0.28,
    };

    // Always place strictly on the RIGHT-HAND sidewalk curb of the incoming approach,
    // stepping upstream (-dir) to clear the cross-street/crosswalk instead of drifting sideways.
    const startBackOff = nearBlvd ? 0.66 : nearVia207 ? 0.42 : 0.28;
    const maxBackOff = nearBlvd ? 1.28 : 1.04;
    let pos = null;
    for (let backOff = startBackOff; backOff <= maxBackOff + 1e-6; backOff += 0.06) {
      const candX = s.approachX - dx * backOff + rightX * 0.18;
      const candZ = s.approachZ - dz * backOff + rightZ * 0.18;
      const found = findSafeSidewalkControlSpot(candX, candZ, rightX, rightZ, guardCtx, altoOpts);
      if (!found) continue;
      // Verify strictly on the right-hand side of the incoming street and before the intersection
      const relX = found.x - s.nodeX;
      const relZ = found.z - s.nodeZ;
      const alongRight = relX * rightX + relZ * rightZ;
      const alongDir = relX * dx + relZ * dz;
      if (alongRight >= 0.18 && alongDir <= -0.18) {
        pos = {
          x: found.x,
          z: found.z,
          moved: found.moved || backOff > startBackOff + 1e-4,
        };
        break;
      }
    }

    if (!pos) {
      altoStats.omitted++;
      if (nearVia207) altoStats.via207Omitted++;
      if (nearBlvd) altoStats.blvdOmitted++;
      continue;
    }

    altoStats.placed++;
    if (pos.moved) {
      altoStats.moved++;
      if (nearVia207) altoStats.via207Moved++;
      if (nearBlvd) altoStats.blvdMoved++;
    }

    const gy = getGroundY(pos.x, pos.z);
    const signGroup = createAltoSignGroup(`altoSign_${s.id}`);
    signGroup.position.set(pos.x, gy, pos.z);
    // Face oncoming traffic traveling along (dx, dz)
    signGroup.rotation.y = Math.atan2(-dx, -dz);

    staticControlsGroup.add(signGroup);
  }
  trafficGroup.add(staticControlsGroup);
  // Batch 100% static traffic control geometry (ALTO signs + traffic-light poles/arms/housings)
  // while leaving all animated signal lenses (`userData.isAnimated = true`) and vehicles untouched.
  mergeStaticGroupByMaterial(staticControlsGroup, {
    namePrefix: "batch_trafficControls",
  });
  trafficGroup.userData.altoPlacementStats = altoStats;

  // 3) Single shared InstancedMesh for crosswalk zebras + white ALTO stop lines (computed above)

  if (markingItems.length > 0) {
    const markingGeo = new THREE.BoxGeometry(1, 0.004, 1);
    const markingMat = new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(0xf1f5f9),
      roughness: 0.85,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const markingMesh = new THREE.InstancedMesh(markingGeo, markingMat, markingItems.length);
    markingMesh.name = "trafficSignalMarkings";
    markingMesh.castShadow = false;
    markingMesh.receiveShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < markingItems.length; i++) {
      const m = markingItems[i];
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(0, m.yaw, 0);
      dummy.scale.set(m.sx, 1, m.sz);
      dummy.updateMatrix();
      markingMesh.setMatrixAt(i, dummy.matrix);
    }
    markingMesh.instanceMatrix.needsUpdate = true;
    trafficGroup.add(markingMesh);
  }

  visuals.zebraZones = zebraZones;
  return visuals;
}

export function updateTrafficVehicles(
  dt,
  {
    trafficVehicles = [],
    playerPos,
    nav,
    getWalkableGroundY: getWalkableGroundYOpt,
    onHornAlert = null,
    audioMuted = false,
  } = {}
) {
  if (trafficVehicles.length === 0) return;

  // Update traffic light cycle clock and lens emissives (zero allocations)
  const signalStateCtx = _activeTrafficSignalState;
  if (signalStateCtx) {
    signalStateCtx.simTime += dt;
    signalStateCtx.phaseByNodeId.clear();
    const visuals = signalStateCtx.visuals;
    for (let k = 0; k < visuals.length; k++) {
      const vis = visuals[k];
      const ph = evaluateTrafficLightPhase(signalStateCtx.simTime, vis.phaseOffset);
      signalStateCtx.phaseByNodeId.set(vis.nodeId, ph);
      if (ph.ns !== vis.lastNs) {
        updateSignalLensColors(vis.nsMats, ph.ns);
        vis.lastNs = ph.ns;
      }
      if (ph.ew !== vis.lastEw) {
        updateSignalLensColors(vis.ewMats, ph.ew);
        vis.lastEw = ph.ew;
      }
      const walkNs = ph.ns === "red" && ph.ew === "green";
      if (walkNs !== vis.lastWalkNs && vis.pedCrossNsMats) {
        updatePedLensColors(vis.pedCrossNsMats, walkNs);
        vis.lastWalkNs = walkNs;
      }
      const walkEw = ph.ew === "red" && ph.ns === "green";
      if (walkEw !== vis.lastWalkEw && vis.pedCrossEwMats) {
        updatePedLensColors(vis.pedCrossEwMats, walkEw);
        vis.lastWalkEw = walkEw;
      }
    }
    updateTrafficSignalAudio(dt, signalStateCtx, playerPos);
  }
  const isCoarsePointer = isCoarsePointerDevice();
  const runHeavyChecks = !isCoarsePointer || (mobileTrafficTick++ % 2 === 0);
  const getWalkableGroundY = getWalkableGroundYOpt || (nav && nav.getWalkableGroundY);
  const sampleCurb = nav && typeof nav.getCurbSignedDist === "function"
    ? (x, z) => nav.getCurbSignedDist(x, z)
    : null;

  const nextRand = (v) => {
    v.rngSeed = (v.rngSeed * 1664525 + 1013904223) >>> 0;
    return v.rngSeed / 4294967296;
  };

  const samplePolylinePointAt = (pts, cum, totalLen, dist) => {
    const d = Math.max(0, Math.min(totalLen, dist));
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
    return {
      x: p0.x + (p1.x - p0.x) * t,
      z: p0.z + (p1.z - p0.z) * t,
      seg,
    };
  };

  const samplePolylinePose = (
    pts,
    cum,
    totalLen,
    dist,
    fallbackRotY = 0,
    lookahead = 0,
    nextEdge = null,
    nextStartDist = 0
  ) => {
    const base = samplePolylinePointAt(pts, cum, totalLen, dist);
    let rotY = fallbackRotY;

    if (lookahead > 0.01) {
      const targetD = dist + lookahead;
      let lx = base.x;
      let lz = base.z;
      if (targetD <= totalLen) {
        const ahead = samplePolylinePointAt(pts, cum, totalLen, targetD);
        lx = ahead.x;
        lz = ahead.z;
      } else if (nextEdge && nextEdge.pts && nextEdge.cum) {
        const overflow = targetD - totalLen;
        const ahead = samplePolylinePointAt(
          nextEdge.pts,
          nextEdge.cum,
          nextEdge.totalLen,
          Math.min(nextEdge.totalLen, (nextStartDist || 0) + overflow)
        );
        lx = ahead.x;
        lz = ahead.z;
      } else {
        const ahead = samplePolylinePointAt(pts, cum, totalLen, totalLen);
        lx = ahead.x;
        lz = ahead.z;
      }
      const ldx = lx - base.x;
      const ldz = lz - base.z;
      if (Math.hypot(ldx, ldz) >= 0.015) {
        return { x: base.x, z: base.z, rotY: Math.atan2(ldx, ldz) };
      }
    }

    const seg = base.seg;
    const p0 = pts[seg];
    const p1 = pts[seg + 1];
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    if (Math.hypot(dx, dz) >= 1e-4) {
      rotY = Math.atan2(dx, dz);
    } else {
      // Avoid Math.atan2(0, 0) snapping heading to 0 (South) on duplicate/clamped points
      for (let k = seg + 1; k < pts.length - 1; k++) {
        const ndx = pts[k + 1].x - pts[k].x;
        const ndz = pts[k + 1].z - pts[k].z;
        if (Math.hypot(ndx, ndz) >= 1e-4) {
          rotY = Math.atan2(ndx, ndz);
          break;
        }
      }
      if (rotY === fallbackRotY) {
        for (let k = seg - 1; k >= 0; k--) {
          const pdx = pts[k + 1].x - pts[k].x;
          const pdz = pts[k + 1].z - pts[k].z;
          if (Math.hypot(pdx, pdz) >= 1e-4) {
            rotY = Math.atan2(pdx, pdz);
            break;
          }
        }
      }
    }
    return { x: base.x, z: base.z, rotY };
  };

  const shortestAngleDiff = (a, b) => {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  };

  const resolvePlannedNextEdge = (v) => {
    if (!v.graph || !v.edge) return null;
    if (v.edge.streetId && v.edge.streetId !== v.recentStreetId0) {
      v.recentStreetId2 = v.recentStreetId1;
      v.recentStreetId1 = v.recentStreetId0;
      v.recentStreetId0 = v.edge.streetId;
    }
    if (
      v.plannedForEdgeId === v.edge.id &&
      v.plannedNextEdge &&
      v.plannedNextEdge.from === v.edge.to
    ) {
      return v.plannedNextEdge;
    }
    let nextEdge = null;
    let plannedRouteIdx = null;
    if (v.routeEdges && v.routeEdges.length > 0) {
      const nextIdx = (v.routeIndex + 1) % v.routeEdges.length;
      const planned = v.routeEdges[nextIdx];
      if (planned && planned.from === v.edge.to && (!v.isBus || planned.allowBus)) {
        nextEdge = planned;
        plannedRouteIdx = nextIdx;
      }
    }
    if (!nextEdge) {
      nextEdge = pickNextEdge(v.graph, v.edge, {
        isBus: v.isBus,
        kind: v.kind,
        deliveryPhase: v.deliveryPhase,
        recentStreetId0: v.recentStreetId0,
        recentStreetId1: v.recentStreetId1,
        recentStreetId2: v.recentStreetId2,
        rng: () => nextRand(v),
      });
    }
    v.plannedForEdgeId = v.edge.id;
    v.plannedNextEdge = nextEdge;
    v._plannedRouteIndex = plannedRouteIdx;
    if (nextEdge && v.edge.endDir && nextEdge.startDir) {
      const dot = Math.max(
        -1,
        Math.min(1, v.edge.endDir.x * nextEdge.startDir.x + v.edge.endDir.z * nextEdge.startDir.z)
      );
      v.plannedTurnAngle = Math.acos(dot);
      v.plannedIsUturn =
        (v.edge.streetId === nextEdge.streetId && v.edge.from === nextEdge.to) ||
        (v.edge.streetId === nextEdge.streetId && dot <= -0.82);
      v.plannedSameStreetStraight = v.edge.streetId === nextEdge.streetId && dot > 0.7;
    } else {
      v.plannedTurnAngle = 0;
      v.plannedIsUturn = false;
      v.plannedSameStreetStraight = false;
    }
    return nextEdge;
  };

  const sampleContinuousPathPoint = (v, targetDist) => {
    const activePts = v.inTurn ? v.turnPts : v.edge.pts;
    const activeCum = v.inTurn ? v.turnCum : v.edge.cum;
    const activeLen = v.inTurn ? v.turnTotalLen : v.edge.totalLen;
    const activeStart = v.inTurn ? 0 : (v.activeStartDist || 0);

    if (targetDist < activeStart) {
      const underflow = activeStart - targetDist;
      if (v.prevPathPts && v.prevPathCum && v.prevPathLen > 1e-4) {
        const prevEnd = Number.isFinite(v.prevPathEndDist) ? v.prevPathEndDist : v.prevPathLen;
        return samplePolylinePointAt(
          v.prevPathPts,
          v.prevPathCum,
          v.prevPathLen,
          Math.max(0, prevEnd - underflow)
        );
      }
      const pStart = samplePolylinePointAt(activePts, activeCum, activeLen, activeStart);
      const pAhead = samplePolylinePointAt(activePts, activeCum, activeLen, Math.min(activeLen, activeStart + 0.08));
      const dx = pAhead.x - pStart.x;
      const dz = pAhead.z - pStart.z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-5) {
        return { x: pStart.x - (dx / len) * underflow, z: pStart.z - (dz / len) * underflow };
      }
      return pStart;
    }

    if (targetDist > activeLen) {
      const overflow = targetDist - activeLen;
      if (v.inTurn && v.turnTargetEdge && v.turnTargetEdge.pts && v.turnTargetEdge.cum) {
        const nextD = Math.min(v.turnTargetEdge.totalLen, (v.turnTargetStartDist || 0) + overflow);
        return samplePolylinePointAt(
          v.turnTargetEdge.pts,
          v.turnTargetEdge.cum,
          v.turnTargetEdge.totalLen,
          nextD
        );
      }
      if (!v.inTurn && v.plannedSameStreetStraight && v.plannedNextEdge && v.plannedNextEdge.pts && v.plannedNextEdge.cum) {
        const nextD = Math.min(v.plannedNextEdge.totalLen, overflow);
        return samplePolylinePointAt(
          v.plannedNextEdge.pts,
          v.plannedNextEdge.cum,
          v.plannedNextEdge.totalLen,
          nextD
        );
      }
      const pEnd = samplePolylinePointAt(activePts, activeCum, activeLen, activeLen);
      const pBack = samplePolylinePointAt(activePts, activeCum, activeLen, Math.max(0, activeLen - 0.08));
      const dx = pEnd.x - pBack.x;
      const dz = pEnd.z - pBack.z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-5) {
        return { x: pEnd.x + (dx / len) * overflow, z: pEnd.z + (dz / len) * overflow };
      }
      return pEnd;
    }

    return samplePolylinePointAt(activePts, activeCum, activeLen, targetDist);
  };

  // Snapshot positions/headings/intersection state before stepping so loop order never causes asymmetric yielding
  const vehicleSnapshot = runHeavyChecks
    ? trafficVehicles.map((tv, idx) => {
        const remEdgeDist = tv.inTurn
          ? 0
          : Math.max(0, (tv.edge?.totalLen || 0) - tv.dist);
        const inIntersection = Boolean(
          tv.inTurn || (tv.edge && remEdgeDist <= INTERSECTION_BOX_RADIUS)
        );
        return {
          id: Number.isFinite(tv.id) ? tv.id : idx,
          posX: tv.posX,
          posZ: tv.posZ,
          rotY: tv.rotY,
          curSpeed: tv.curSpeed,
          kind: tv.kind,
          isBus: Boolean(tv.isBus),
          tier: tv.edge?.tier ?? 4,
          streetId: tv.edge?.streetId || null,
          inTurn: Boolean(tv.inTurn),
          isUturn: Boolean(tv.inTurn && tv.activeTurnIsUturn),
          atBusStop: Boolean(tv.isBus && (tv.busStopState?.dwellTimer || 0) > 0),
          inIntersection,
          distToIntersection: remEdgeDist,
          stuckTimer: tv.stuckTimer || 0,
          releaseTimer: tv.releaseTimer || 0,
          waitTimer: tv.yieldWaitTimer || 0,
          courtesyYielding: Boolean(tv._lastSpeedCheck?.courtesyYielding),
          blockedByPlayer: Boolean(tv._lastSpeedCheck?.blockedByPlayer),
        };
      })
    : null;

  const simTime = signalStateCtx?.simTime || 0;
  const reservationManager = trafficVehicles[0]?.reservationManager || null;
  const reservationGrantedByIdx = new Array(trafficVehicles.length);

  if (runHeavyChecks && reservationManager && vehicleSnapshot) {
    reservationManager.releaseCleared(trafficVehicles, simTime);

    // Pre-resolve approaching vehicles in priority order (already turning -> courtesy-waiting secondary -> arterial -> closest -> id)
    // so array order never causes lower-priority vehicles to steal an intersection slot.
    const candidates = [];
    for (let idx = 0; idx < trafficVehicles.length; idx++) {
      const tv = trafficVehicles[idx];
      if (!tv || !tv.edge || !tv.graph) continue;
      const snap = vehicleSnapshot[idx];
      if (tv.inTurn) {
        reservationManager.requestReservation(tv, tv.edge, tv.turnTargetEdge, vehicleSnapshot, { simTime });
        reservationGrantedByIdx[idx] = true;
        continue;
      }
      if (!isMultiStreetJunction(tv.graph, tv.edge.to)) continue;
      if (snap.distToIntersection > UNIVERSAL_STOP_LINE_DIST + 0.62) continue;

      let isSignalRed = false;
      if (signalStateCtx) {
        const ph = signalStateCtx.phaseByNodeId.get(tv.edge.to);
        if (ph) {
          const isNS = Math.abs(tv.edge.endDir.z) >= Math.abs(tv.edge.endDir.x);
          const st = isNS ? ph.ns : ph.ew;
          isSignalRed = st === "red" || st === "yellow";
        }
      }
      const nextEdge = resolvePlannedNextEdge(tv);
      const waitT = tv.yieldWaitTimer || 0;
      const courtesyBoost = (tv.edge.tier ?? 4) >= 3 && waitT > 2.5 && !isSignalRed ? 0 : 1;
      candidates.push({
        idx,
        tv,
        nextEdge,
        isSignalRed,
        courtesyBoost,
        isBus: tv.isBus ? 0 : 1,
        tier: tv.edge.tier ?? 4,
        dist: snap.distToIntersection,
        id: Number.isFinite(tv.id) ? tv.id : idx,
      });
    }

    candidates.sort((a, b) => {
      if (a.isBus !== b.isBus) return a.isBus - b.isBus;
      if (a.courtesyBoost !== b.courtesyBoost) return a.courtesyBoost - b.courtesyBoost;
      if (a.tier !== b.tier) return a.tier - b.tier;
      const dDiff = Math.round(a.dist * 20) - Math.round(b.dist * 20);
      if (dDiff !== 0) return dDiff;
      return a.id - b.id;
    });

    for (let c = 0; c < candidates.length; c++) {
      const cand = candidates[c];
      const res = reservationManager.requestReservation(
        cand.tv,
        cand.tv.edge,
        cand.nextEdge,
        vehicleSnapshot,
        { simTime, signalRed: cand.isSignalRed }
      );
      reservationGrantedByIdx[cand.idx] = res.granted;
    }
  }

  for (let i = 0; i < trafficVehicles.length; i++) {
    const v = trafficVehicles[i];
    const cruiseSpeed = computeEdgeCruiseSpeed(
      v.localSpeed ?? v.baseSpeed,
      v.edge?.tier,
      v.isBus
    );
    v.baseSpeed = cruiseSpeed;
    let speedCheck = v._lastSpeedCheck;
    if (runHeavyChecks || !speedCheck) {
      const activePts = v.inTurn ? v.turnPts : v.edge.pts;
      const activeCum = v.inTurn ? v.turnCum : v.edge.cum;
      const activeLen = v.inTurn ? v.turnTotalLen : v.edge.totalLen;
      const sampledPose = samplePolylinePose(activePts, activeCum, activeLen, v.dist, v.rotY);
      const pose =
        Number.isFinite(v.posX) && Number.isFinite(v.posZ) && Number.isFinite(v.rotY)
          ? { x: v.posX, z: v.posZ, rotY: v.rotY }
          : sampledPose;
      const snapSelf = vehicleSnapshot ? vehicleSnapshot[i] : null;
      let vehicleSignalState = null;
      let playerOnCrosswalk = false;
      if (
        signalStateCtx &&
        !v.inTurn &&
        v.edge &&
        snapSelf &&
        snapSelf.distToIntersection <= SIGNAL_SLOW_DIST + 0.1
      ) {
        const ph = signalStateCtx.phaseByNodeId.get(v.edge.to);
        if (ph) {
          const isNS = Math.abs(v.edge.endDir.z) >= Math.abs(v.edge.endDir.x);
          vehicleSignalState = isNS ? ph.ns : ph.ew;
        }
        if (playerPos && signalStateCtx.zebraZones && signalStateCtx.zebraZones.length > 0) {
          const toNode = v.graph?.nodes?.[v.edge.to];
          if (
            toNode &&
            Math.hypot(playerPos.x - toNode.x, playerPos.z - toNode.z) <= 1.65 &&
            isPlayerInCrosswalkZone(playerPos, signalStateCtx.zebraZones, 0.24)
          ) {
            playerOnCrosswalk = true;
          }
        }
      }

      speedCheck = vehicleSnapshot
        ? computeVehicleTargetSpeed(
            i,
            vehicleSnapshot,
            pose,
            cruiseSpeed,
            {
              playerPos,
              stuckTimer: v.stuckTimer || 0,
              releaseTimer: v.releaseTimer || 0,
              waitTimer: v.yieldWaitTimer || 0,
              kind: v.kind,
              inTurn: v.inTurn,
              inIntersection: snapSelf?.inIntersection,
              distToIntersection: snapSelf?.distToIntersection,
              tier: v.edge?.tier ?? 4,
              id: Number.isFinite(v.id) ? v.id : i,
              signalState: vehicleSignalState,
              reservationGranted: reservationGrantedByIdx[i],
              playerOnCrosswalk,
              streetId: v.edge?.streetId || null,
              edgeLen: v.edge?.totalLen ?? null,
            }
          )
        : {
            targetSpeed: cruiseSpeed,
            blockedByVehicle: false,
            blockedByPlayer: false,
            blockedBySignal: false,
            isJamLeader: false,
          };

      // Brief courtesy pause (~0.65 s) at residential "ALTO" signs behind the universal stop line
      if (
        signalStateCtx &&
        !v.inTurn &&
        v.edge &&
        v.edge.tier === 4 &&
        signalStateCtx.stopEdgeIds.has(v.edge.id)
      ) {
        const remDist = snapSelf ? snapSelf.distToIntersection : Math.max(0, v.edge.totalLen - v.dist);
        const stopSlowDist = UNIVERSAL_STOP_LINE_DIST + 0.48;
        if (remDist <= UNIVERSAL_STOP_LINE_DIST) {
          if (v._stopSignEdgeId !== v.edge.id) {
            v._stopSignEdgeId = v.edge.id;
            v._stopSignTimer = STOP_SIGN_PAUSE_S;
          }
          if (v._stopSignTimer > 0) {
            v._stopSignTimer = Math.max(0, v._stopSignTimer - dt);
            speedCheck = {
              targetSpeed: 0,
              blockedByVehicle: false,
              blockedByPlayer: false,
              blockedBySignal: true,
              isJamLeader: false,
            };
          }
        } else if (remDist <= stopSlowDist && v._stopSignEdgeId !== v.edge.id) {
          const stopT = (remDist - UNIVERSAL_STOP_LINE_DIST) / Math.max(0.01, stopSlowDist - UNIVERSAL_STOP_LINE_DIST);
          speedCheck = {
            ...speedCheck,
            targetSpeed: Math.min(speedCheck.targetSpeed, cruiseSpeed * Math.max(0.18, stopT * stopT * (3 - 2 * stopT))),
          };
        }
      } else if (v._stopSignEdgeId !== -1 && (!v.edge || v.edge.id !== v._stopSignEdgeId)) {
        v._stopSignEdgeId = -1;
        v._stopSignTimer = 0;
      }

      v._lastSpeedCheck = speedCheck;
    }
    let targetSpeed = speedCheck.targetSpeed;
    const isLargeVeh = v.isBus || v.kind === "truck";
    if (!v.inTurn && v.edge && v.graph && targetSpeed > 0) {
      const remEdgeDist = Math.max(0, v.edge.totalLen - v.dist);
      const preBrakeDist = isLargeVeh ? 1.25 : 0.98;
      if (remEdgeDist <= preBrakeDist) {
        const planned = resolvePlannedNextEdge(v);
        if (planned && (v.plannedIsUturn || v.plannedTurnAngle > 0.6109)) {
          let cornerFactor;
          if (v.plannedIsUturn) {
            cornerFactor = isLargeVeh ? 0.34 : 0.42;
          } else {
            const severity = Math.min(1, Math.max(0, (v.plannedTurnAngle - 0.6109) / (Math.PI * 0.5 - 0.6109)));
            cornerFactor = isLargeVeh
              ? (0.70 - 0.26 * severity)
              : (0.78 - 0.22 * severity);
          }
          const approachT = Math.max(0, Math.min(1, remEdgeDist / preBrakeDist));
          const preTurnCap = cruiseSpeed * (cornerFactor + (1 - cornerFactor) * approachT);
          targetSpeed = Math.min(targetSpeed, preTurnCap);
        }
      }
    } else if (v.inTurn && targetSpeed > 0) {
      const turnFrac = v.turnTotalLen > 1e-4 ? Math.max(0, Math.min(1, v.dist / v.turnTotalLen)) : 1;
      const minCurveFactor = v.activeTurnIsUturn
        ? (isLargeVeh ? 0.35 : 0.44)
        : (isLargeVeh ? 0.46 : 0.56);
      const exitRamp = turnFrac > 0.68 ? (turnFrac - 0.68) / 0.32 : 0;
      const curveFactor = minCurveFactor + (1 - minCurveFactor) * exitRamp * 0.65;
      targetSpeed = Math.min(targetSpeed, cruiseSpeed * curveFactor);
    }
    let atBusStop = false;
    let targetBusCurbPull = 0;
    if (v.isBus && !v.inTurn && v.edge && v.busStopState) {
      const remEdgeDist = Math.max(0, (v.edge.totalLen || 0) - v.dist);
      const toIsJunction = !v.graph || isMultiStreetJunction(v.graph, v.edge.to);
      const fromIsJunction = !v.graph || isMultiStreetJunction(v.graph, v.edge.from);
      const stopCtrl = evaluateBusStopControl(
        { x: v.posX, z: v.posZ, rotY: v.rotY },
        v.edge.streetId,
        cruiseSpeed,
        v.busStopState,
        dt,
        LA_PERI_BUS_STOPS,
        {
          distToIntersection: toIsJunction ? remEdgeDist : Infinity,
          distFromIntersection: fromIsJunction ? v.dist : Infinity,
        }
      );
      atBusStop = stopCtrl.atStop;
      targetBusCurbPull = stopCtrl.curbPullOffset || 0;
      if (stopCtrl.atStop || stopCtrl.approachingStop) {
        targetSpeed = Math.min(targetSpeed, stopCtrl.targetSpeed);
      }
    }
    if (v.isBus) {
      const pullAlpha = 1 - Math.exp(-dt * 5.0);
      v._busCurbPull = THREE.MathUtils.lerp(v._busCurbPull || 0, targetBusCurbPull, pullAlpha);
    }

    // Intelligent mid-block role pauses (truck unloading, taxi passenger pickup/dropoff, moto courier cycle)
    // Strictly forbidden inside INTERSECTION_BOX_RADIUS, during v.inTurn, on crosswalks, or ahead of LA PERI.
    let atRoleStop = false;
    if (v.kind === "truck" || v.kind === "taxi" || v.kind === "moto") {
      if ((v.roleStopCooldown || 0) > 0) {
        v.roleStopCooldown = Math.max(0, v.roleStopCooldown - dt);
      }

      const checkRearTraffic = () => {
        let laPeriBehind = false;
        let tightBehind = false;
        const fwdX = Math.sin(v.rotY || 0);
        const fwdZ = Math.cos(v.rotY || 0);
        const rightX = Math.cos(v.rotY || 0);
        const rightZ = -Math.sin(v.rotY || 0);
        for (let k = 0; k < trafficVehicles.length; k++) {
          const ov = trafficVehicles[k];
          if (!ov || ov.id === v.id) continue;
          const dx = ov.posX - v.posX;
          const dz = ov.posZ - v.posZ;
          const distSq = dx * dx + dz * dz;
          if (distSq > 16.0) continue;
          const along = dx * fwdX + dz * fwdZ;
          if (along >= -0.05) continue;
          const lat = Math.abs(dx * rightX + dz * rightZ);
          if (lat > 0.34) continue;
          const ovFwdDot = Math.sin(ov.rotY || 0) * fwdX + Math.cos(ov.rotY || 0) * fwdZ;
          if (ovFwdDot < 0.72) continue;
          if (ov.isBus && along >= -3.8) {
            laPeriBehind = true;
            tightBehind = true;
            break;
          }
          if (along >= -1.45 && ((ov.curSpeed || 0) < 0.38 || along >= -0.95)) {
            tightBehind = true;
          }
        }
        return { laPeriBehind, tightBehind };
      };

      if ((v.roleStopTimer || 0) > 0) {
        const rear = checkRearTraffic();
        if (v.inTurn || rear.laPeriBehind) {
          v.roleStopTimer = 0;
          v.roleStopCooldown = 5.0;
        } else {
          const drainRate = rear.tightBehind ? 3.5 : 1.0;
          v.roleStopTimer = Math.max(0, v.roleStopTimer - dt * drainRate);
          if (v.roleStopTimer > 0) {
            atRoleStop = true;
            targetSpeed = 0;
          } else {
            if (v.kind === "truck") {
              v.roleStopCooldown = 11.0 + nextRand(v) * 6.0;
            } else if (v.kind === "taxi") {
              v.roleStopCooldown = 7.5 + nextRand(v) * 5.5;
            } else {
              v.roleStopCooldown = 4.5 + nextRand(v) * 3.5;
              v.deliveryPhase = v.deliveryPhase === "to_commerce" ? "to_home" : "to_commerce";
              v.plannedForEdgeId = -1;
            }
          }
        }
      } else if (
        !v.inTurn &&
        v.edge &&
        (v.roleStopCooldown || 0) <= 0 &&
        v.roleStopEdgeId !== v.edge.id &&
        !speedCheck.blockedByPlayer &&
        !speedCheck.blockedBySignal &&
        !speedCheck.blockedByVehicle &&
        !speedCheck.imminentCollision &&
        targetSpeed > 0.2
      ) {
        const edgeLen = v.edge.totalLen || 0;
        const minEndClearance = Math.max(INTERSECTION_BOX_RADIUS + 0.45, UNIVERSAL_STOP_LINE_DIST + 0.35);
        const midBlockSafe =
          edgeLen >= minEndClearance * 2 + 0.35 &&
          v.dist >= minEndClearance &&
          edgeLen - v.dist >= minEndClearance;
        if (midBlockSafe) {
          const edgeTier = Number.isFinite(v.edge.tier) ? v.edge.tier : 4;
          let roleMatch = false;
          let pauseDuration = 0;
          if (v.kind === "truck" && edgeTier <= 2 && v.edge.allowTruck !== false) {
            roleMatch = true;
            pauseDuration = 2.5 + nextRand(v) * 1.0;
          } else if (v.kind === "taxi") {
            roleMatch = nextRand(v) < 0.04;
            pauseDuration = 2.0 + nextRand(v) * 1.0;
          } else if (v.kind === "moto") {
            if (v.deliveryPhase === "to_commerce" && edgeTier <= 2) {
              roleMatch = true;
              pauseDuration = 1.8 + nextRand(v) * 0.7;
            } else if (v.deliveryPhase === "to_home" && edgeTier === 4) {
              roleMatch = true;
              pauseDuration = 1.8 + nextRand(v) * 0.7;
            }
          }
          if (roleMatch) {
            const zebras = signalStateCtx?.zebras || v.graph?.trafficControls?.zebras;
            const onCrosswalk =
              Array.isArray(zebras) && zebras.length > 0
                ? isPlayerInCrosswalkZone({ x: v.posX, z: v.posZ }, zebras)
                : false;
            if (!onCrosswalk) {
              const rear = checkRearTraffic();
              if (!rear.laPeriBehind && !rear.tightBehind) {
                v.roleStopTimer = pauseDuration;
                v.roleStopEdgeId = v.edge.id;
                atRoleStop = true;
                targetSpeed = 0;
              }
            }
          }
        }
      }
    }

    // Short synthesized emergency horn when blocked by player inside the short stop zone (never at a red light)
    v._hornCooldown = Math.max(0, (v._hornCooldown || 0) - dt);
    if (
      speedCheck.blockedByPlayer &&
      !speedCheck.blockedBySignal &&
      !atBusStop &&
      !atRoleStop &&
      playerPos &&
      v._hornCooldown <= 0
    ) {
      const distToPlayer = Math.hypot(playerPos.x - v.posX, playerPos.z - v.posZ);
      const emergencyDist = getVehicleColliderDimensions(v.kind).halfL + 0.72;
      if (distToPlayer <= emergencyDist) {
        v._hornCooldown = VEHICLE_HORN_COOLDOWN_S;
        if (!audioMuted) {
          playVehicleHornAlert(v.kind, distToPlayer);
        }
        if (typeof onHornAlert === "function") {
          onHornAlert({ vehicleId: v.id, kind: v.kind, distance: distToPlayer });
        }
      }
    }

    // Real jam-leader drainage & secondary-road courtesy wait timer:
    // - yieldWaitTimer tracks prolonged waits at crossings for the "uno y uno" courtesy rule.
    // - stuckTimer tracks mutual vehicle-on-vehicle deadlocks (including imminentCollision standoffs
    //   when both vehicles have curSpeed < 0.08 for > 2.2 s) and grants a clean evacuation window
    //   strictly to the single highest-priority leader via compareVehiclePriority (NEVER when
    //   yielding to the player, red signal, or bus/role stop).
    if (speedCheck.blockedByPlayer || speedCheck.blockedBySignal || atBusStop || atRoleStop) {
      v.yieldWaitTimer = 0;
    } else if ((speedCheck.blockedByVehicle || speedCheck.imminentCollision) && v.curSpeed < 0.12 && !v.inTurn) {
      v.yieldWaitTimer = (v.yieldWaitTimer || 0) + dt;
    } else if (v.curSpeed > 0.22 || v.inTurn) {
      v.yieldWaitTimer = 0;
    }

    let imminentEvacActive = false;
    if (speedCheck.blockedByPlayer || speedCheck.blockedBySignal || atBusStop || atRoleStop) {
      v.stuckTimer = 0;
      v.releaseTimer = 0;
    } else if ((v.releaseTimer || 0) > 0) {
      v.releaseTimer = Math.max(0, v.releaseTimer - dt);
      v.stuckTimer = 0;
      if (speedCheck.imminentCollision && !speedCheck.blockedByMovingCrossTraffic) {
        const dlCheck = vehicleSnapshot
          ? evaluateMutualImminentDeadlock(i, vehicleSnapshot, { threshold: IMMINENT_DEADLOCK_THRESHOLD })
          : null;
        if (!dlCheck || (!dlCheck.blockedByLegitStop && !dlCheck.peerHasRelease)) {
          imminentEvacActive = true;
          targetSpeed = Math.max(targetSpeed, Math.min(cruiseSpeed * 0.62, 0.72));
        }
      }
    } else if (
      speedCheck.imminentCollision &&
      v.curSpeed < 0.08 &&
      !speedCheck.blockedByMovingCrossTraffic
    ) {
      v.stuckTimer = (v.stuckTimer || 0) + dt;
      if (v.stuckTimer >= IMMINENT_DEADLOCK_THRESHOLD && vehicleSnapshot) {
        const dl = evaluateMutualImminentDeadlock(i, vehicleSnapshot, {
          threshold: IMMINENT_DEADLOCK_THRESHOLD,
        });
        if (dl.blockedByLegitStop || dl.peerHasRelease) {
          v.stuckTimer = Math.min(v.stuckTimer, IMMINENT_DEADLOCK_THRESHOLD * 0.5);
        } else if (dl.isDeadlockLeader) {
          v.releaseTimer = isLargeVeh ? Math.max(STUCK_RELEASE_WINDOW, 2.6) : STUCK_RELEASE_WINDOW;
          v.stuckTimer = 0;
          imminentEvacActive = true;
          targetSpeed = Math.max(targetSpeed, Math.min(cruiseSpeed * 0.62, 0.72));
        }
      }
    } else if (speedCheck.blockedByVehicle && v.curSpeed < 0.10 && !speedCheck.blockedByMovingCrossTraffic) {
      v.stuckTimer = (v.stuckTimer || 0) + dt;
      if (v.stuckTimer > STUCK_RELEASE_THRESHOLD && speedCheck.isJamLeader) {
        v.releaseTimer = isLargeVeh ? Math.max(STUCK_RELEASE_WINDOW, 2.4) : STUCK_RELEASE_WINDOW;
        v.stuckTimer = 0;
      }
    } else if (v.curSpeed > 0.20) {
      v.stuckTimer = Math.max(0, (v.stuckTimer || 0) - dt * 1.8);
    }

    if (speedCheck.imminentCollision && targetSpeed === 0 && !imminentEvacActive) {
      v.curAccel = v.curSpeed > 0.02 ? -6.0 : 0;
      v.curSpeed = 0;
    } else {
      // Fase 2: Intelligent Driver Model (IDM) continuous acceleration toward targetSpeed & leadObstacle
      const prevSpeed = v.curSpeed;
      const idmAccel = computeIdmAcceleration(
        prevSpeed,
        targetSpeed,
        imminentEvacActive ? null : (speedCheck.leadObstacle || null),
        { kind: v.kind }
      );
      let nextSpeed = Math.max(0, prevSpeed + idmAccel * dt);
      // Never overshoot desired targetSpeed cap on acceleration (preserves cornering/bus-stop/cruise limits)
      if (idmAccel > 0 && nextSpeed > targetSpeed) {
        nextSpeed = targetSpeed;
      }
      // Clean rest snap when desired speed is 0 and speed has tapered to negligible crawl
      if (targetSpeed <= 0.01 && nextSpeed < 0.02) {
        nextSpeed = 0;
      }
      v.curAccel = dt > 1e-4 ? (nextSpeed - prevSpeed) / dt : 0;
      v.curSpeed = nextSpeed;
    }
    v.dist += v.curSpeed * dt;

    // Seamlessly transition edge -> C¹ cubic Bézier turn arc -> next connected street edge!
    v._turnExitTimer = Math.max(0, (v._turnExitTimer || 0) - dt);
    if (v.inTurn) {
      if (v.dist >= v.turnTotalLen) {
        const overflow = Math.max(0, v.dist - v.turnTotalLen);
        const startDist = Math.min(v.turnTargetEdge.totalLen * 0.9, v.turnTargetStartDist || 0);
        v.prevPathPts = v.turnPts;
        v.prevPathCum = v.turnCum;
        v.prevPathLen = v.turnTotalLen;
        v.prevPathEndDist = v.turnTotalLen;
        v.activeStartDist = startDist;
        v.dist = Math.min(v.turnTargetEdge.totalLen, startDist + overflow);
        v.edge = v.turnTargetEdge;
        v.lane = v.edge;
        v.inTurn = false;
        v.activeTurnIsUturn = false;
        v.turnPts = null;
        v.turnCum = null;
        v.turnTotalLen = 0;
        v.turnTargetEdge = null;
        v.turnTargetStartDist = 0;
        v.plannedNextEdge = null;
        v.plannedForEdgeId = -1;
        v._plannedRouteIndex = null;
        v._turnExitTimer = isLargeVeh ? 0.55 : 0.40;
      }
    } else if (v.edge && v.graph) {
      if (v.edge.totalLen - v.dist <= 0.72) {
        resolvePlannedNextEdge(v);
      }
      const entryTrim =
        v.plannedNextEdge && !v.plannedSameStreetStraight && !speedCheck.blockedBySignal && !atBusStop
          ? computeTurnEntryTrim(v.edge, v.plannedNextEdge)
          : 0;
      if (v.dist >= v.edge.totalLen - entryTrim) {
        const nextEdge = resolvePlannedNextEdge(v);
        if (v._plannedRouteIndex !== null && v._plannedRouteIndex !== undefined) {
          v.routeIndex = v._plannedRouteIndex;
        }
        v.plannedNextEdge = null;
        v.plannedForEdgeId = -1;
        v._plannedRouteIndex = null;
        if (nextEdge) {
          const node = v.graph.nodes[v.edge.to];
          const curbFn = sampleCurb || v.sampleCurbSignedDist;
          const turnPts = buildTurnTransitionPoints(v.edge, nextEdge, node, 14, curbFn, {
            sourceTrimDist: entryTrim,
            kind: v.kind,
          });
          const actualTrim = turnPts.sourceTrimDist || 0;
          const turnArc = computeLaneArcLengths(turnPts);
          const targetStartDist = Math.min(nextEdge.totalLen * 0.9, turnPts.targetStartDist || 0);
          const sameStreetStraight =
            v.edge.streetId === nextEdge.streetId &&
            (v.edge.endDir.x * nextEdge.startDir.x + v.edge.endDir.z * nextEdge.startDir.z) > 0.7;
          if (turnArc.totalLen > 0.05 && !sameStreetStraight) {
            const transitionStart = Math.max(0, v.edge.totalLen - actualTrim);
            v.prevPathPts = v.edge.pts;
            v.prevPathCum = v.edge.cum;
            v.prevPathLen = v.edge.totalLen;
            v.prevPathEndDist = transitionStart;
            v.activeStartDist = 0;
            v.dist = Math.max(0, v.dist - transitionStart);
            v.turnPts = turnPts;
            v.turnCum = turnArc.cum;
            v.turnTotalLen = turnArc.totalLen;
            v.turnTargetEdge = nextEdge;
            v.turnTargetStartDist = targetStartDist;
            v.activeTurnIsUturn = Boolean(turnPts.isUturn);
            v.inTurn = true;
          } else {
            const overflow = Math.max(0, v.dist - v.edge.totalLen);
            v.prevPathPts = v.edge.pts;
            v.prevPathCum = v.edge.cum;
            v.prevPathLen = v.edge.totalLen;
            v.prevPathEndDist = v.edge.totalLen;
            v.activeStartDist = targetStartDist;
            v.dist = Math.min(nextEdge.totalLen, targetStartDist + overflow);
            v.edge = nextEdge;
            v.lane = nextEdge;
          }
        } else {
          // Hold cleanly in lane when no valid turn within class angle limits is available
          v.dist = Math.max(0, v.edge.totalLen - 0.01);
          v.curSpeed = 0;
        }
      }
    }

    // Front/rear axle (wheelbase) path sampling for true chassis alignment without crab-walking
    const halfL = v.collider ? v.collider.halfL : getVehicleColliderDimensions(v.kind).halfL;
    const wheelbase = Math.max(0.08, halfL * 1.18);
    const rearAxle = sampleContinuousPathPoint(v, v.dist - wheelbase * 0.5);
    const frontAxle = sampleContinuousPathPoint(v, v.dist + wheelbase * 0.5);
    const axleDx = frontAxle.x - rearAxle.x;
    const axleDz = frontAxle.z - rearAxle.z;
    const axleRotY = Math.hypot(axleDx, axleDz) >= 1e-4 ? Math.atan2(axleDx, axleDz) : v.rotY;

    // Extra runtime curb safeguard: ensure vehicle tires never climb onto concrete sidewalk
    let drawX = (rearAxle.x + frontAxle.x) * 0.5;
    let drawZ = (rearAxle.z + frontAxle.z) * 0.5;
    if (v.isBus && (v._busCurbPull || 0) > 1e-4) {
      // Pull cleanly toward the right-hand outer curb when approaching/stopping at a bus shelter
      const pull = v._busCurbPull;
      drawX += -Math.cos(axleRotY) * pull;
      drawZ += Math.sin(axleRotY) * pull;
    }
    const curbFn = sampleCurb || v.sampleCurbSignedDist;
    if (curbFn) {
      const halfW = v.collider ? v.collider.halfW : getVehicleColliderDimensions(v.kind).halfW;
      const tireMargin = halfW + 0.005;
      const d = curbFn(drawX, drawZ);
      if (Number.isFinite(d) && d > -tireMargin) {
        const cl = clampPointInsideAsphalt(drawX, drawZ, v.lastSafeX, v.lastSafeZ, curbFn, tireMargin);
        drawX = cl.x;
        drawZ = cl.z;
      } else {
        v.lastSafeX = drawX;
        v.lastSafeZ = drawZ;
      }
    }

    let roadY = v._lastRoadY;
    const diagElev = getDiag66ElevationOffset(drawX, drawZ);
    if (runHeavyChecks || !Number.isFinite(roadY) || diagElev > 1e-4) {
      const rawGy = getWalkableGroundY(drawX, drawZ);
      const minRoadY = 1.116 + diagElev;
      const maxRoadY = 1.128 + diagElev;
      roadY = Number.isFinite(rawGy) && rawGy >= 0.92
        ? Math.max(minRoadY, Math.min(rawGy, maxRoadY))
        : 1.122 + diagElev;
      v._lastRoadY = roadY;
    }
    if (!Number.isFinite(drawX) || !Number.isFinite(drawZ)) {
      drawX = Number.isFinite(v.lastSafeX) ? v.lastSafeX : (v.posX || 0);
      drawZ = Number.isFinite(v.lastSafeZ) ? v.lastSafeZ : (v.posZ || 0);
    }
    if (Number.isFinite(v.posX) && Number.isFinite(v.posZ) && Math.hypot(drawX - v.posX, drawZ - v.posZ) < 0.5) {
      const posAlpha = 1 - Math.exp(-dt * 24.0);
      drawX = v.posX + (drawX - v.posX) * posAlpha;
      drawZ = v.posZ + (drawZ - v.posZ) * posAlpha;
    }
    if (v.curSpeed > 0.02 || v.inTurn || (v._turnExitTimer || 0) > 0) {
      const rotRate = isLargeVeh ? 12.0 : 16.0;
      const rotAlpha = 1 - Math.exp(-dt * rotRate);
      v.rotY = v.rotY + shortestAngleDiff(v.rotY, axleRotY) * rotAlpha;
    }
    v.posX = drawX;
    v.posZ = drawZ;
    if (v.collider) {
      v.collider.x = drawX;
      v.collider.z = drawZ;
      v.collider.yaw = v.rotY;
    }

    // Full scaled size ALWAYS — never shrink or vanish mid-neighborhood!
    v.mesh.visible = true;
    v.mesh.scale.setScalar(v.vehicleScale || getVehicleScale(v.kind));
    v.mesh.position.set(drawX, roadY + 0.002, drawZ);
    v.mesh.rotation.y = v.rotY;

    // Fase 3: Dynamic brake lights & blinking amber turn signals (zero allocations, shared materials)
    const vehMats = _sharedVehicleMaterials;
    if (vehMats && v.mesh.userData) {
      const wantBrake =
        (v.curAccel || 0) < -0.35 ||
        (v.curSpeed < 0.08 &&
          (speedCheck.blockedByVehicle || speedCheck.blockedBySignal || speedCheck.blockedByPlayer || atBusStop));
      if (wantBrake !== Boolean(v.brakeLightOn)) {
        v.brakeLightOn = wantBrake;
        const tailList = v.mesh.userData.taillightMeshes;
        if (tailList) {
          const mat = wantBrake ? vehMats.brakeLightOn : vehMats.taillight;
          for (let m = 0; m < tailList.length; m++) tailList[m].material = mat;
        }
      }

      let sigDir = 0; // -1 = left, +1 = right, 0 = off
      if (v.inTurn) {
        if (v.activeTurnIsUturn) {
          sigDir = -1;
        } else if (v.edge?.endDir && v.turnTargetEdge?.startDir) {
          const det =
            v.edge.endDir.x * v.turnTargetEdge.startDir.z -
            v.edge.endDir.z * v.turnTargetEdge.startDir.x;
          if (det > 0.22) sigDir = 1;
          else if (det < -0.22) sigDir = -1;
        }
      } else if (v.edge && v.plannedNextEdge && !v.plannedSameStreetStraight) {
        const remD = Math.max(0, v.edge.totalLen - v.dist);
        if (remD <= 1.65) {
          if (v.plannedIsUturn) {
            sigDir = -1;
          } else if (v.edge.endDir && v.plannedNextEdge.startDir) {
            const det =
              v.edge.endDir.x * v.plannedNextEdge.startDir.z -
              v.edge.endDir.z * v.plannedNextEdge.startDir.x;
            if (det > 0.22) sigDir = 1;
            else if (det < -0.22) sigDir = -1;
          }
        }
      }
      v.turnSignalDir = sigDir;
      const blinkOn = sigDir !== 0 && (Math.floor(simTime * 2.8) % 2 === 0);
      const leftOn = sigDir < 0 && blinkOn;
      const rightOn = sigDir > 0 && blinkOn;
      if (leftOn !== Boolean(v._leftSigOn)) {
        v._leftSigOn = leftOn;
        const lList = v.mesh.userData.leftSignalMeshes;
        if (lList) {
          const mat = leftOn ? vehMats.turnSignalOn : vehMats.turnSignalOff;
          for (let m = 0; m < lList.length; m++) lList[m].material = mat;
        }
      }
      if (rightOn !== Boolean(v._rightSigOn)) {
        v._rightSigOn = rightOn;
        const rList = v.mesh.userData.rightSignalMeshes;
        if (rList) {
          const mat = rightOn ? vehMats.turnSignalOn : vehMats.turnSignalOff;
          for (let m = 0; m < rList.length; m++) rList[m].material = mat;
        }
      }
    }

    if (v._beamMesh) {
      writeVehicleHeadlightBeamMatrices(
        v._beamMesh,
        v._beamBaseIndex,
        drawX,
        roadY,
        drawZ,
        v.rotY,
        v.kind,
        v.vehicleScale || getVehicleScale(v.kind)
      );
    }
  }
  const sharedBeamMesh = trafficVehicles[0]?._beamMesh;
  if (sharedBeamMesh) {
    sharedBeamMesh.instanceMatrix.needsUpdate = true;
  }
}

// =========================================================================
// FASE T2: "LA PERI" BUS BOARDING, SAFE SIDEWALK ALIGHTING & MINIGAME GUARD
// =========================================================================
export const BUS_BOARDING_STOP_RADIUS = 1.65;
export const BUS_BOARDING_PLAYER_RADIUS = 1.75;
export const BUS_BOARDING_MAX_SPEED = 0.45;

export function findBoardableLaPeriBus(
  trafficVehicles,
  playerPos,
  { stops = LA_PERI_BUS_STOPS, inMinigameArena = false } = {}
) {
  if (inMinigameArena || !Array.isArray(trafficVehicles) || !playerPos) return null;
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < trafficVehicles.length; i++) {
    const bus = trafficVehicles[i];
    if (!bus || !bus.isBus) continue;
    const busSlowOrDwelling =
      (bus.busStopState?.dwellTimer || 0) > 0 || (bus.curSpeed ?? 0) <= BUS_BOARDING_MAX_SPEED;
    if (!busSlowOrDwelling) continue;

    for (let s = 0; s < stops.length; s++) {
      const stop = stops[s];
      const dBusStop = Math.hypot(bus.posX - stop.x, bus.posZ - stop.z);
      if (dBusStop > BUS_BOARDING_STOP_RADIUS) continue;
      const dPlayerStop = Math.hypot(playerPos.x - stop.x, playerPos.z - stop.z);
      const dPlayerBus = Math.hypot(playerPos.x - bus.posX, playerPos.z - bus.posZ);
      if (dPlayerStop > BUS_BOARDING_PLAYER_RADIUS && dPlayerBus > BUS_BOARDING_PLAYER_RADIUS) continue;
      const score = Math.min(dPlayerStop, dPlayerBus) + dBusStop * 0.25;
      if (score < bestDist) {
        bestDist = score;
        best = { bus, stop };
      }
    }
  }
  return best;
}

export function canAlightLaPeriBus(
  bus,
  { stops = LA_PERI_BUS_STOPS, inMinigameArena = false } = {}
) {
  if (inMinigameArena) {
    return { allowed: true, forced: true, stop: null };
  }
  if (!bus || !bus.isBus) {
    return { allowed: false, forced: false, stop: null };
  }
  const busSlowOrDwelling =
    (bus.busStopState?.dwellTimer || 0) > 0 || (bus.curSpeed ?? 0) <= BUS_BOARDING_MAX_SPEED;
  if (!busSlowOrDwelling) {
    return { allowed: false, forced: false, stop: null };
  }
  let nearestStop = null;
  let nearestDist = Infinity;
  for (let s = 0; s < stops.length; s++) {
    const stop = stops[s];
    const d = Math.hypot(bus.posX - stop.x, bus.posZ - stop.z);
    if (d <= BUS_BOARDING_STOP_RADIUS + 0.25 && d < nearestDist) {
      nearestDist = d;
      nearestStop = stop;
    }
  }
  return { allowed: Boolean(nearestStop), forced: false, stop: nearestStop };
}

export function resolveLaPeriRideTransition({
  ridingBusId = null,
  action = "toggle",
  inMinigameArena = false,
  boardable = null,
  alightCheck = null,
} = {}) {
  if (inMinigameArena) {
    return {
      ridingBusId: null,
      changed: ridingBusId !== null,
      dismounted: ridingBusId !== null,
      boarded: false,
      disableBike: false,
      reason: ridingBusId !== null ? "minigame_dismount" : "minigame_blocked",
    };
  }
  if (ridingBusId === null) {
    if ((action === "board" || action === "toggle") && boardable && boardable.bus) {
      return {
        ridingBusId: boardable.bus.id ?? 0,
        changed: true,
        boarded: true,
        dismounted: false,
        disableBike: true,
        stop: boardable.stop || null,
        reason: "boarded",
      };
    }
    return { ridingBusId: null, changed: false, boarded: false, dismounted: false, disableBike: false, reason: "no_bus_at_stop" };
  }
  if (action === "alight" || action === "toggle") {
    if (alightCheck && alightCheck.allowed) {
      return {
        ridingBusId: null,
        changed: true,
        boarded: false,
        dismounted: true,
        disableBike: false,
        stop: alightCheck.stop || null,
        reason: "alighted",
      };
    }
    return { ridingBusId, changed: false, boarded: false, dismounted: false, disableBike: false, reason: "bus_in_motion" };
  }
  return { ridingBusId, changed: false, boarded: false, dismounted: false, disableBike: false, reason: "noop" };
}

export function resolveSafeBusAlightPosition(
  bus,
  {
    stop = null,
    nav = null,
    trafficVehicles = [],
    playerRadius = 0.06,
    isWalkable = null,
    isRoad = null,
    getGroundY = null,
  } = {}
) {
  const bx = Number.isFinite(bus?.posX) ? bus.posX : (stop?.x ?? 0);
  const bz = Number.isFinite(bus?.posZ) ? bus.posZ : (stop?.z ?? 0);
  const yaw = Number.isFinite(bus?.rotY) ? bus.rotY : 0;
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const fwdX = Math.sin(yaw);
  const fwdZ = Math.cos(yaw);

  const walkFn = typeof isWalkable === "function" ? isWalkable : (nav && typeof nav.isWalkable === "function" ? (x, z) => nav.isWalkable(x, z) : null);
  const roadFn = typeof isRoad === "function" ? isRoad : (nav && typeof nav.isRoadCell === "function" ? (x, z) => nav.isRoadCell(x, z) : null);
  const groundFn = typeof getGroundY === "function" ? getGroundY : (nav && typeof nav.getWalkableGroundY === "function" ? (x, z) => nav.getWalkableGroundY(x, z) : () => 1.16);

  const colliders = [];
  if (Array.isArray(trafficVehicles)) {
    for (let i = 0; i < trafficVehicles.length; i++) {
      const v = trafficVehicles[i];
      if (!v) continue;
      if (v.collider) colliders.push(v.collider);
      else if (Number.isFinite(v.posX) && Number.isFinite(v.posZ)) {
        const dims = getVehicleColliderDimensions(v.kind || (v.isBus ? "bus" : "sedan"));
        colliders.push({ x: v.posX, z: v.posZ, yaw: v.rotY || 0, halfW: dims.halfW, halfL: dims.halfL, kind: v.kind || "bus" });
      }
    }
  }
  if (bus && !colliders.some((c) => c === bus.collider)) {
    const dims = getVehicleColliderDimensions("bus");
    colliders.push({ x: bx, z: bz, yaw, halfW: dims.halfW, halfL: dims.halfL, kind: "bus" });
  }

  const isSpotSafe = (cx, cz, requireSidewalk = true) => {
    if (!Number.isFinite(cx) || !Number.isFinite(cz)) return false;
    if (
      isInTiribiWaterwayBlocked(cx, cz, 0.14) ||
      isInTiribiWater(cx, cz, 0.14) ||
      isInTiribiTributaryWater(cx, cz, 0.14) ||
      isInBoulevardMedian(cx, cz, 0.10)
    ) {
      return false;
    }
    if (colliders.length > 0) {
      const hit = resolvePlayerVehicleCollision(cx, cz, playerRadius + 0.04, colliders);
      if (hit.collided) return false;
    }
    if (walkFn && !walkFn(cx, cz)) return false;
    if (requireSidewalk && roadFn && roadFn(cx, cz)) return false;
    return true;
  };

  const candidates = [];
  if (stop && Number.isFinite(stop.x) && Number.isFinite(stop.z)) {
    candidates.push({ x: stop.x, z: stop.z });
    for (const rOff of [0.22, -0.22, 0.40, -0.40]) {
      candidates.push({ x: stop.x + rightX * rOff, z: stop.z + rightZ * rOff });
      candidates.push({ x: stop.x + fwdX * rOff, z: stop.z + fwdZ * rOff });
    }
  }
  for (const lat of [0.58, 0.78, 0.98, -0.58, -0.78, -0.98]) {
    for (const lng of [0, 0.35, -0.35]) {
      candidates.push({
        x: bx + rightX * lat + fwdX * lng,
        z: bz + rightZ * lat + fwdZ * lng,
      });
    }
  }

  // Pass 1: strictly off-road safe sidewalk spot
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (isSpotSafe(c.x, c.z, true)) {
      return { x: c.x, y: groundFn(c.x, c.z), z: c.z, safe: true, onSidewalk: true };
    }
  }
  // Pass 2: any walkable safe spot clear of water, median, and vehicle OBBs
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (isSpotSafe(c.x, c.z, false)) {
      return { x: c.x, y: groundFn(c.x, c.z), z: c.z, safe: true, onSidewalk: !(roadFn && roadFn(c.x, c.z)) };
    }
  }
  // Pass 3: nav.findNearestWalkable fallback
  if (nav && typeof nav.findNearestWalkable === "function") {
    const fb = nav.findNearestWalkable(stop ? stop.x : bx + rightX * 0.75, stop ? stop.z : bz + rightZ * 0.75, 3.0);
    if (fb && isSpotSafe(fb.x, fb.z, false)) {
      return { x: fb.x, y: fb.y ?? groundFn(fb.x, fb.z), z: fb.z, safe: true, onSidewalk: !(roadFn && roadFn(fb.x, fb.z)) };
    }
  }
  const fx = bx + rightX * 0.78;
  const fz = bz + rightZ * 0.78;
  return { x: fx, y: groundFn(fx, fz), z: fz, safe: isSpotSafe(fx, fz, false), onSidewalk: false };
}

export function isFootprintRoadClear(
  isRoadFn,
  isObstacleFn,
  isParkFn,
  px,
  pz,
  halfR = 0.06,
  {
    sampleCurbSignedDist = null,
    minCurbDist = 0.04,
    allowPark = false,
    halfX = 0,
    halfZ = 0,
    rotY = 0,
  } = {}
) {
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
  if (halfX > 0 && halfZ > 0) {
    const cR = Math.cos(rotY);
    const sR = Math.sin(rotY);
    for (const [lx, lz] of [
      [-halfX, -halfZ],
      [halfX, -halfZ],
      [-halfX, halfZ],
      [halfX, halfZ],
      [0, halfZ],
      [0, -halfZ],
      [halfX, 0],
      [-halfX, 0],
    ]) {
      probes.push([lx * cR + lz * sR, -lx * sR + lz * cR]);
    }
  }
  for (let i = 0; i < probes.length; i++) {
    const x = px + probes[i][0];
    const z = pz + probes[i][1];
    if (isRoadFn(x, z) || isObstacleFn(x, z) || (!allowPark && isParkFn(x, z))) return false;
    if (typeof sampleCurbSignedDist === "function") {
      const sd = sampleCurbSignedDist(x, z);
      if (Number.isFinite(sd) && sd < (i === 0 ? minCurbDist : Math.min(0.035, minCurbDist * 0.5))) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Strict sidewalk planter guard: verifies full footprint radius (>= 0.17) + oriented box corners,
 * curb SDF margin, major arterial asphalt clearance, corner/turning-radius clearance, and bus stops.
 */
export function isPlanterSpotSafe(
  isRoadFn,
  isObstacleFn,
  isParkFn,
  getGroundYFn,
  px,
  pz,
  {
    rotY = 0,
    radius = 0.175,
    halfX = 0.115,
    halfZ = 0.145,
    sampleCurbSignedDist = null,
    minCurbDist = 0.14,
    corridorMargin = 0.16,
    maxGroundY = 1.24,
    minGroundY = 0.92,
    busStops = LA_PERI_BUS_STOPS,
    minBusStopDist = 1.20,
    isZebraFn = null,
  } = {}
) {
  if (!Number.isFinite(px) || !Number.isFinite(pz)) return false;
  if (!isOutsideMajorCorridorAsphalt(px, pz, corridorMargin)) return false;
  if (isInTiribiWaterwayBlocked(px, pz, 0.22)) return false;
  if (isInChurchLot(px, pz, 0.22) || isInCalle47Via207Block(px, pz, 0.18)) return false;
  if (typeof isZebraFn === "function" && isZebraFn(px, pz)) return false;

  if (Array.isArray(busStops)) {
    for (let i = 0; i < busStops.length; i++) {
      const st = busStops[i];
      if (st && Math.hypot(px - st.x, pz - st.z) < minBusStopDist) return false;
    }
  }

  const gy = typeof getGroundYFn === "function" ? getGroundYFn(px, pz) : 1.15;
  if (!Number.isFinite(gy) || gy > maxGroundY || gy < minGroundY) return false;

  if (
    !isFootprintRoadClear(isRoadFn, isObstacleFn, isParkFn, px, pz, radius, {
      sampleCurbSignedDist,
      minCurbDist,
      halfX,
      halfZ,
      rotY,
    })
  ) {
    return false;
  }

  // Verify corner/turning-radius clearance along street direction so planters never sit on intersection corners
  const fwdX = Math.sin(rotY);
  const fwdZ = Math.cos(rotY);
  for (const ahead of [-0.52, 0.52]) {
    const ax = px + fwdX * ahead;
    const az = pz + fwdZ * ahead;
    if (isRoadFn(ax, az)) return false;
    if (typeof sampleCurbSignedDist === "function") {
      const sdA = sampleCurbSignedDist(ax, az);
      if (Number.isFinite(sdA) && sdA < 0.03) return false;
    }
  }

  return true;
}

export function isBoulevardMedianClear(isRoadFn, bx, wz, halfX = 0.11, halfZ = 0.22) {
  for (let dx = -halfX; dx <= halfX + 1e-4; dx += halfX) {
    for (let dz = -halfZ; dz <= halfZ + 1e-4; dz += halfZ) {
      if (isRoadFn(bx + dx, wz + dz)) return false;
    }
  }
  return true;
}

/**
 * Strict streetlight placement guard preventing poles from ever spawning on building roofs,
 * elevated wall ledges, asphalt roadways, or inside building footprints.
 */
export function isStreetlightSpotSafe(
  isRoadFn,
  isObstacleFn,
  isParkFn,
  getGroundYFn,
  px,
  pz,
  {
    maxGroundY = 1.24,
    minGroundY = 0.90,
    roadPad = 0.08,
    obstPad = 0.18,
    allowRoadCenter = false,
    allowPark = false,
    sampleCurbSignedDist = null,
    minCurbDist = 0.08,
  } = {}
) {
  const gy = getGroundYFn(px, pz);
  if (!Number.isFinite(gy) || gy > maxGroundY || gy < minGroundY) return false;
  if (isObstacleFn(px, pz)) return false;

  // 8-point obstacle clearance ring around pole base so no lamp clips a facade or roof edge
  for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2;
    const ox = px + Math.cos(ang) * obstPad;
    const oz = pz + Math.sin(ang) * obstPad;
    if (isObstacleFn(ox, oz)) return false;
    const oy = getGroundYFn(ox, oz);
    if (oy > maxGroundY + 0.04) return false;
  }

  if (!allowRoadCenter) {
    const diagPad = roadPad * Math.SQRT1_2;
    const rProbes = [
      [0, 0],
      [roadPad, 0],
      [-roadPad, 0],
      [0, roadPad],
      [0, -roadPad],
      [diagPad, diagPad],
      [-diagPad, diagPad],
      [diagPad, -diagPad],
      [-diagPad, -diagPad],
    ];
    for (let i = 0; i < rProbes.length; i++) {
      const rx = px + rProbes[i][0];
      const rz = pz + rProbes[i][1];
      if (isRoadFn(rx, rz)) return false;
      if (typeof sampleCurbSignedDist === "function") {
        const sd = sampleCurbSignedDist(rx, rz);
        if (Number.isFinite(sd) && sd < (i === 0 ? minCurbDist : Math.min(0.03, minCurbDist * 0.45))) {
          return false;
        }
      }
    }
  }

  if (!allowPark) {
    if (
      isParkFn(px, pz) ||
      isParkFn(px + roadPad, pz) ||
      isParkFn(px - roadPad, pz) ||
      isParkFn(px, pz + roadPad) ||
      isParkFn(px, pz - roadPad)
    ) {
      return false;
    }
  }
  return true;
}

export function populateStreetDetails({
  scene,
  nav,
  trafficLanes = [],
  avgRoadY = 1.122,
  sidewalkY = 1.136,
  mapCenter: mapCenterOpt,
  mapRadius: mapRadiusOpt,
  roadGrid: roadGridOpt,
  parkGrid: parkGridOpt,
  obstacleGrid: obstacleGridOpt,
  worldToNavGrid: worldToNavGridOpt,
  isInAnyPark: isInAnyParkOpt,
  getWalkableGroundY: getWalkableGroundYOpt,
  sampleCurbSignedDist: sampleCurbSignedDistOpt = null,
} = {}) {
  const navData = nav ? nav.getNavData() : {};
  const mapCenter = mapCenterOpt || navData.mapCenter;
  const mapRadius = typeof mapRadiusOpt === "number" ? mapRadiusOpt : navData.mapRadius;
  const roadGrid = roadGridOpt || navData.roadGrid;
  const parkGrid = parkGridOpt || navData.parkGrid;
  const obstacleGrid = obstacleGridOpt || navData.obstacleGrid;
  const worldToNavGrid = worldToNavGridOpt || nav.worldToNavGrid;
  const isInAnyPark = isInAnyParkOpt || (nav && nav.isInAnyPark) || ((x, z) => isInCentralPark(x, z));
  const getWalkableGroundY = getWalkableGroundYOpt || nav.getWalkableGroundY;
  const sampleCurbSignedDist =
    typeof sampleCurbSignedDistOpt === "function"
      ? sampleCurbSignedDistOpt
      : nav && typeof nav.getCurbSignedDist === "function"
        ? (x, z) => nav.getCurbSignedDist(x, z)
        : null;

  const markings = [];       // dashed lane lines & white zebra crosswalks (flush on asphalt)
  const poles = [];          // bus-stop posts & park bench iron frames
  const canopies = [];       // bus stop roofs
  const benchesWood = [];    // slatted cedar park benches & shelter seats
  const lampMasts = [];      // tapered cylindrical streetlight masts
  const lampBases = [];      // stepped cast-iron plinth bases
  const lampArms = [];       // angled cantilever arms
  const lampHoods = [];      // sleek cobra luminaire caps
  const lampBulbs = [];      // warm glowing luminaire lenses
  const lampGlobes = [];     // spherical colonial park lantern globes
  const lampFinials = [];    // pointed conical finials on park globes
  const planterBoxes = [];   // warm terracotta/brick urban sidewalk planter boxes
  const planterTrunks = [];  // small ornamental street tree trunks
  const planterFoliage = []; // lush sidewalk shrubs, flowering bushes & small street tree crowns
  const crFlagBands = [];    // Costa Rica flag stripes (blue-white-red-white-blue) on Bulevar C. 39 lamp masts
  const hydrantBodies = [];  // yellow Costa Rican fire hydrants along Bulevar C. 39 curbs
  const drainGrates = [];    // double metallic storm drain grates flush at Bulevar C. 39 corners
  const zebraSpots = [];     // recorded zebra crosswalk centers so sidewalk props never obstruct crossings
  const cityPropEntries = []; // shared InstancedMesh GLB entries (tapa_alcantarilla, macetero_acera, jardinera_acera)

  function isRoadCell(wx, wz) {
    if (Math.hypot(wx - mapCenter.x, wz - mapCenter.z) > mapRadius * 0.96) return false;
    const { gx, gz } = worldToNavGrid(wx, wz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
    const idx = gz * NAV_RES + gx;
    return roadGrid[idx] === 1 && parkGrid[idx] === 0 && !isInAnyPark(wx, wz);
  }

  function isObstacleCell(wx, wz) {
    if (Math.hypot(wx - mapCenter.x, wz - mapCenter.z) > mapRadius * 0.97) return true;
    const { gx, gz } = worldToNavGrid(wx, wz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return true;
    return obstacleGrid[gz * NAV_RES + gx] === 1;
  }

  function isParkCell(wx, wz) {
    if (isInAnyPark(wx, wz)) return true;
    const { gx, gz } = worldToNavGrid(wx, wz);
    if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) return false;
    return parkGrid[gz * NAV_RES + gx] === 1;
  }

  function isStrictAsphalt(wx, wz) {
    return isRoadCell(wx, wz) && !isObstacleCell(wx, wz);
  }

  // 0) Legacy stepped asphaltRibbons removed: flatBaseRoadDisc already provides a seamless
  //    continuous asphalt surface at avgRoadY without overlapping dark boxes or stepped seams.

  // 1) Lane markings:
  //    - Bulevar C. 39 divided carriageways (one-way each side of the median): flush white directional arrows
  //    - Neighborhood streets: flush white dashed centerlines
  const lineWhiteHex = clampAlbedoHex(WORLD_PALETTE.roads.lineWhite);
  const lineDashHex = clampAlbedoHex(0xd2cec5);
  trafficLanes.forEach((lane) => {
    if (lane.totalLen < 4.0) return;
    const isBlvd = lane.isMain;

    if (isBlvd) {
      const arrowStep = 2.6;
      for (let d = 1.4; d < lane.totalLen - 1.2; d += arrowStep) {
        const p = sampleLanePoint(lane, d);
        if (!isStrictAsphalt(p.x, p.z)) continue;
        const gy = getWalkableGroundY(p.x, p.z);
        const markY = THREE.MathUtils.clamp(gy + 0.0012, avgRoadY + 0.0008, avgRoadY + 0.0022);
        const fwdX = Math.sin(p.rotY);
        const fwdZ = Math.cos(p.rotY);
        const rightX = Math.cos(p.rotY);
        const rightZ = -Math.sin(p.rotY);
        // Arrow shaft aligned with travel direction (one-way per carriageway!)
        markings.push({
          x: p.x,
          y: markY,
          z: p.z,
          sx: 0.028,
          sy: 1,
          sz: 0.24,
          rotY: p.rotY,
          color: lineWhiteHex,
        });
        // Two chevron wings forming a crisp forward arrowhead
        for (const side of [-1, 1]) {
          markings.push({
            x: p.x + fwdX * 0.115 + rightX * (side * 0.044),
            y: markY,
            z: p.z + fwdZ * 0.115 + rightZ * (side * 0.044),
            sx: 0.026,
            sy: 1,
            sz: 0.125,
            rotY: p.rotY - side * 0.68,
            color: lineWhiteHex,
          });
        }
      }
    } else {
      const dashStep = 0.72;
      for (let d = 0.6; d < lane.totalLen - 0.6; d += dashStep) {
        const p = sampleLanePoint(lane, d);
        if (!isStrictAsphalt(p.x, p.z)) continue;
        // Skip grid-scanned dashes on Av. 66 & Av. 68 (replaced by exact ruler-straight analytical dashes below!)
        if (p.x >= -11.8 && p.x <= 0.65 && Math.abs(p.z - getAv66WestCenterZ(p.x)) < 0.45) continue;
        if (p.x >= 0.65 && p.x <= RUTA_207_AV66_X + 0.3 && Math.abs(p.z - getAv66EastCenterZ(p.x)) < 0.45) continue;
        if (p.x >= -10.8 && p.x <= 7.8 && Math.abs(p.z - getAv68CenterZ(p.x)) < 0.50) continue;

        const gy = getWalkableGroundY(p.x, p.z);
        const markY = THREE.MathUtils.clamp(gy + 0.0012, avgRoadY + 0.0008, avgRoadY + 0.0022);
        markings.push({
          x: p.x,
          y: markY,
          z: p.z,
          sx: 0.018,
          sy: 1,
          sz: 0.24,
          rotY: p.rotY,
          color: lineDashHex,
        });
      }
    }

    // Add clean zebra crosswalks strictly on Bulevar C. 39 straight segments OUTSIDE all cross-street intersections!
    // (Removes overlapping white square pileup at Av. 66/Bulevar and crooked mid-block crosswalks on Av. 66!)
    if (isBlvd) {
      const isClearOfBlvdCrossings = (x, z) => {
        if (Math.abs(z - getAv66WestCenterZ(x)) < 0.68) return false;
        if (Math.abs(z - getAv66EastCenterZ(x)) < 0.68) return false;
        if (Math.abs(z - getAv60EastCenterZ(x)) < 0.68) return false;
        if (Math.abs(z - getAv68CenterZ(x)) < 0.68) return false;
        // Verify perpendicular side curbs aren't open cross-streets (e.g. C. 37A / C. 41 / Av. 58 / Av. 58A)
        const bx = getBoulevardCenterX(z);
        if (isRoadCell(bx - 0.88, z) || isRoadCell(bx + 0.88, z)) return false;
        return true;
      };
      const cwStep = 4.2;
      for (let d = 2.4; d < lane.totalLen - 2.4; d += cwStep) {
        const p = sampleLanePoint(lane, d);
        if (!isStrictAsphalt(p.x, p.z) || !isClearOfBlvdCrossings(p.x, p.z)) continue;
        const gy = getWalkableGroundY(p.x, p.z);
        const zebraY = THREE.MathUtils.clamp(gy + 0.0014, avgRoadY + 0.0010, avgRoadY + 0.0024);
        zebraSpots.push({ x: p.x, z: p.z, rotY: p.rotY });
        const cR = Math.cos(p.rotY);
        const sR = Math.sin(p.rotY);
        for (let b = -1.5; b <= 1.5; b += 1.0) {
          const lx = b * 0.068;
          markings.push({
            x: p.x + lx * cR,
            y: zebraY,
            z: p.z - lx * sR,
            sx: 0.034,
            sy: 1,
            sz: 0.22,
            rotY: p.rotY,
            color: lineWhiteHex,
          });
        }
      }
    }
  });

  // 1b) Ruler-straight analytical white dashed centerlines along Av. 66 (C. 33 -> Parque El Bosque -> Bulevar -> Vía 207)
  // Cleanly skips inside every cross-street intersection so dashes never pile up or bend!
  const addAnalyticalAv66Dashes = (xStart, xEnd, fnZ, slope, isEast) => {
    const rotY = Math.atan2(1, slope);
    const stepX = 0.68 / Math.hypot(1, slope);
    for (let wx = xStart; wx <= xEnd; wx += stepX) {
      const wz = fnZ(wx);
      if (!isStrictAsphalt(wx, wz)) continue;
      // Skip inside perpendicular intersections
      const bx = getBoulevardCenterX(wz);
      if (Math.abs(wx - bx) < 0.78) continue;
      if (!isEast && Math.abs(wx - getCalle35CenterX(wz)) < 0.36) continue;
      if (isEast) {
        if (Math.abs(wx - getCalle43CenterX(wz)) < 0.36) continue;
        if (Math.abs(wx - getCalle45CenterX(wz)) < 0.36) continue;
        if (Math.abs(wx - getCalle45ACenterX(wz)) < 0.36) continue;
        if (Math.abs(wx - getCalle47CenterX(wz)) < 0.36) continue;
        if (Math.abs(wx - getRuta207SectorCenterX(wz)) < 0.48) continue;
      }
      const gy = getWalkableGroundY(wx, wz);
      const markY = THREE.MathUtils.clamp(gy + 0.0012, avgRoadY + 0.0008, avgRoadY + 0.0022);
      markings.push({
        x: wx,
        y: markY,
        z: wz,
        sx: 0.020,
        sy: 1,
        sz: 0.26,
        rotY,
        color: lineDashHex,
      });
    }
  };
  addAnalyticalAv66Dashes(-11.2, -0.15, getAv66WestCenterZ, AV66_WEST_SLOPE, false);
  addAnalyticalAv66Dashes(1.55, RUTA_207_AV66_X - 0.55, getAv66EastCenterZ, AV66_EAST_SLOPE, true);

  // 1c) Ruler-straight analytical white dashed centerlines along Av. 68 (C. 35 -> Bulevar C. 39 -> C. 41 -> Calle 43 -> C. 45 -> Vía 207)
  // Cleanly divides both lanes without crooked dashes or intersection clutter!
  {
    const rotY = Math.atan2(1, AV68_SLOPE);
    const invLen = 1 / Math.hypot(1, AV68_SLOPE);
    const tx = invLen;
    const tz = AV68_SLOPE * invLen;
    // Northward unit normal perpendicular to Av. 68
    const nx = AV68_SLOPE * invLen;
    const nz = -invLen;
    const stepX = 0.68 * invLen;
    for (let wx = -10.25; wx <= 7.10; wx += stepX) {
      const wz = getAv68CenterZ(wx);
      if (!isStrictAsphalt(wx, wz)) continue;
      if (Math.abs(wx - getBoulevardCenterX(wz)) < 0.84) continue;
      if (Math.abs(wx - getCalle35CenterX(wz)) < 0.38) continue;
      if (Math.abs(wx - getCalle43CenterX(wz)) < 0.38) continue;
      if (Math.abs(wx - getCalle45CenterX(wz)) < 0.38) continue;
      if (Math.abs(wx - getRuta207SectorCenterX(wz)) < 0.52) continue;
      // Pause dashes cleanly inside any north T-junction (C. 35A, C. 37, C. 37A, C. 41, etc.)
      if (
        isStrictAsphalt(wx + nx * 0.48, wz + nz * 0.48) ||
        isStrictAsphalt(wx + nx * 0.48 + tx * 0.16, wz + nz * 0.48 + tz * 0.16) ||
        isStrictAsphalt(wx + nx * 0.48 - tx * 0.16, wz + nz * 0.48 - tz * 0.16)
      ) {
        continue;
      }
      const gy = getWalkableGroundY(wx, wz);
      const markY = THREE.MathUtils.clamp(gy + 0.0012, avgRoadY + 0.0008, avgRoadY + 0.0022);
      markings.push({
        x: wx,
        y: markY,
        z: wz,
        sx: 0.020,
        sy: 1,
        sz: 0.26,
        rotY,
        color: lineDashHex,
      });
    }
  }

  // 2) Alumbrado público (sculpted composite streetlights + warm night light pools)
  const lightPools = []; // { x, y, z, size }
  const bulbHalos = [];  // { x, y, z, size }

  function addStreetLampAt(px, pz, poleH, armRotY, isTwinArm = false, isParkGlobe = false) {
    const gy = getWalkableGroundY(px, pz);
    const mastColor = isParkGlobe ? 0x1e293b : 0x566374;
    const baseColor = isParkGlobe ? 0x0f172a : 0x334155;
    const hoodColor = 0x334155;

    lampMasts.push({ x: px, y: gy + poleH * 0.5, z: pz, sx: 0.022, sy: poleH, sz: 0.022, rotY: 0, color: mastColor });
    lampBases.push({ x: px, y: gy + 0.024, z: pz, sx: 0.038, sy: 0.048, sz: 0.038, rotY: 0, color: baseColor });

    if (isParkGlobe) {
      // Colonial park lantern: dark collar, warm frosted glass globe & conical finial cap
      lampBases.push({ x: px, y: gy + poleH - 0.012, z: pz, sx: 0.042, sy: 0.018, sz: 0.042, rotY: 0, color: 0x334155 });
      lampGlobes.push({ x: px, y: gy + poleH + 0.038, z: pz, sx: 0.088, sy: 0.092, sz: 0.088, rotY: 0, color: 0xfef3c7 });
      lampFinials.push({ x: px, y: gy + poleH + 0.096, z: pz, sx: 0.068, sy: 0.038, sz: 0.068, rotY: 0, color: 0x0f172a });
      bulbHalos.push({ x: px, y: gy + poleH + 0.036, z: pz, size: 0.28 });
      lightPools.push({ x: px, y: gy + 0.012, z: pz, size: 1.15 });
    } else if (isTwinArm) {
      const pitch = 0.14;
      const armLen = 0.16;
      const reach = 0.145;
      const cR = Math.cos(armRotY);
      const sR = Math.sin(armRotY);

      lampArms.push({
        x: px + (armLen * 0.45) * cR,
        y: gy + poleH + 0.008,
        z: pz - (armLen * 0.45) * sR,
        sx: armLen,
        sy: 0.016,
        sz: 0.018,
        rotY: armRotY,
        rotZ: pitch,
        color: 0x7c8a99,
      });
      lampArms.push({
        x: px - (armLen * 0.45) * cR,
        y: gy + poleH + 0.008,
        z: pz + (armLen * 0.45) * sR,
        sx: armLen,
        sy: 0.016,
        sz: 0.018,
        rotY: armRotY + Math.PI,
        rotZ: pitch,
        color: 0x7c8a99,
      });

      const b1x = px + reach * cR;
      const b1z = pz - reach * sR;
      const b2x = px - reach * cR;
      const b2z = pz + reach * sR;
      const tipY = gy + poleH + 0.020;

      lampHoods.push({ x: b1x, y: tipY + 0.008, z: b1z, sx: 0.072, sy: 0.016, sz: 0.044, rotY: armRotY, color: hoodColor });
      lampHoods.push({ x: b2x, y: tipY + 0.008, z: b2z, sx: 0.072, sy: 0.016, sz: 0.044, rotY: armRotY, color: hoodColor });
      lampBulbs.push({ x: b1x, y: tipY - 0.004, z: b1z, sx: 0.056, sy: 0.014, sz: 0.036, rotY: armRotY, color: 0xfef3c7 });
      lampBulbs.push({ x: b2x, y: tipY - 0.004, z: b2z, sx: 0.056, sy: 0.014, sz: 0.036, rotY: armRotY, color: 0xfef3c7 });
      bulbHalos.push({ x: b1x, y: tipY - 0.006, z: b1z, size: 0.22 });
      bulbHalos.push({ x: b2x, y: tipY - 0.006, z: b2z, size: 0.22 });
      lightPools.push({ x: px, y: gy + 0.012, z: pz, size: 1.45 });
    } else {
      // Single angled cantilever neighborhood streetlight leaning cleanly over the asphalt
      const cR = Math.cos(armRotY);
      const sR = Math.sin(armRotY);
      const armLen = 0.175;
      const armMidX = px + 0.078 * cR;
      const armMidZ = pz - 0.078 * sR;
      const tipX = px + 0.155 * cR;
      const tipZ = pz - 0.155 * sR;
      const tipY = gy + poleH + 0.018;

      lampArms.push({
        x: armMidX,
        y: gy + poleH + 0.006,
        z: armMidZ,
        sx: armLen,
        sy: 0.016,
        sz: 0.018,
        rotY: armRotY,
        rotZ: 0.14,
        color: 0x7c8a99,
      });
      lampHoods.push({ x: tipX, y: tipY + 0.008, z: tipZ, sx: 0.068, sy: 0.016, sz: 0.042, rotY: armRotY, color: hoodColor });
      lampBulbs.push({ x: tipX, y: tipY - 0.004, z: tipZ, sx: 0.052, sy: 0.014, sz: 0.034, rotY: armRotY, color: 0xfef3c7 });
      bulbHalos.push({ x: tipX, y: tipY - 0.006, z: tipZ, size: 0.25 });
      lightPools.push({
        x: tipX,
        y: THREE.MathUtils.clamp(getWalkableGroundY(tipX, tipZ) + 0.010, avgRoadY + 0.006, sidewalkY + 0.02),
        z: tipZ,
        size: 1.48,
      });
    }
  }

  const placedLampCoords = [];
  function canPlaceLamp(px, pz, minSep = 2.0) {
    if (Math.hypot(px - mapCenter.x, pz - mapCenter.z) > mapRadius * 0.96) return false;
    for (let i = 0; i < placedLampCoords.length; i++) {
      if (Math.hypot(px - placedLampCoords[i].x, pz - placedLampCoords[i].z) < minSep) return false;
    }
    return true;
  }

  // Helper to detect cross-street intersections cutting perpendicular across Boulevard Calle 39
  function isBlvdCrossStreet(bx, wz) {
    return isRoadCell(bx + 1.05, wz) || isRoadCell(bx - 1.05, wz);
  }

  // 2a) Calle 39 Boulevard twin-arm center lamps alternating cleanly half-phase between the lush median trees
  const crFlagStripes = [
    { dy: 0.044, h: 0.020, color: clampAlbedoHex(0x1f4b99) },
    { dy: 0.024, h: 0.020, color: clampAlbedoHex(0xd8d4cb) },
    { dy: 0.000, h: 0.028, color: clampAlbedoHex(0xb82e35) },
    { dy: -0.024, h: 0.020, color: clampAlbedoHex(0xd8d4cb) },
    { dy: -0.044, h: 0.020, color: clampAlbedoHex(0x1f4b99) },
  ];
  for (let wz = -18.4; wz <= Math.max(14.80, BOULEVARD_END_Z - 0.42); wz += 2.96) {
    const bx = getBoulevardCenterX(wz);
    if (isBlvdCrossStreet(bx, wz)) continue;
    if (
      isStreetlightSpotSafe(isRoadCell, isObstacleCell, isParkCell, getWalkableGroundY, bx, wz, {
        allowRoadCenter: true,
        obstPad: 0.18,
      }) &&
      canPlaceLamp(bx, wz, 2.2)
    ) {
      addStreetLampAt(bx, wz, 0.56, -0.23, true, false);
      const lgy = getWalkableGroundY(bx, wz);
      const bandBaseY = lgy + 0.56 * 0.44;
      for (let s = 0; s < crFlagStripes.length; s++) {
        const st = crFlagStripes[s];
        crFlagBands.push({
          x: bx,
          y: bandBaseY + st.dy,
          z: wz,
          sx: 1,
          sy: st.h,
          sz: 1,
          rotY: 0,
          color: st.color,
        });
      }
      placedLampCoords.push({ x: bx, z: wz });
    }
  }

  // 2b) Neighborhood streetlamp posts along all discovered avenues & cross streets (strict curb + roof guard)
  trafficLanes.forEach((lane) => {
    if (lane.isMain || lane.totalLen < 2.2) return;
    let sideToggle = 1;
    for (let d = 1.4; d < lane.totalLen - 1.4; d += 2.6) {
      const p = sampleLanePoint(lane, d);
      const cR = Math.cos(p.rotY);
      const sR = Math.sin(p.rotY);
      const side = sideToggle;
      sideToggle *= -1;

      let curbX = 0;
      let curbZ = 0;
      let ok = false;
      for (const sTry of [side, -side]) {
        for (let off = 0.26; off <= 0.50; off += 0.04) {
          const tx = p.x + sTry * off * cR;
          const tz = p.z - sTry * off * sR;
          if (
            !isStrictAsphalt(tx, tz) &&
            isOutsideMajorCorridorAsphalt(tx, tz, 0.06) &&
            !LA_PERI_BUS_STOPS.some((st) => Math.hypot(tx - st.x, tz - st.z) < 0.72) &&
            isStreetlightSpotSafe(isRoadCell, isObstacleCell, isParkCell, getWalkableGroundY, tx, tz, {
              roadPad: 0.08,
              obstPad: 0.18,
              sampleCurbSignedDist,
              minCurbDist: 0.08,
            })
          ) {
            curbX = tx;
            curbZ = tz;
            ok = true;
            break;
          }
        }
        if (ok) break;
      }
      if (!ok || !canPlaceLamp(curbX, curbZ, 1.95)) continue;
      const armRot = Math.atan2(-(p.z - curbZ), p.x - curbX);
      addStreetLampAt(curbX, curbZ, 0.50, armRot, false, false);
      placedLampCoords.push({ x: curbX, z: curbZ });
    }
  });

  // 2b-extra) Cobertura fina de alumbrado en calles secundarias (STRICT curb-only: ZERO poles on asphalt or roofs!)
  const scanHalf = mapRadius * 0.74;
  const cS = Math.cos(0.23);
  const sS = Math.sin(0.23);
  const perpDirs = [[cS, sS], [-cS, -sS], [-sS, cS], [sS, -cS]];
  for (let wx = mapCenter.x - scanHalf; wx <= mapCenter.x + scanHalf; wx += 0.55) {
    for (let wz = mapCenter.z - scanHalf; wz <= mapCenter.z + scanHalf; wz += 0.55) {
      if (isInCentralPark(wx, wz)) continue;
      if (Math.abs(wx - getBoulevardCenterX(wz)) < 0.95) continue;
      if (!isStrictAsphalt(wx, wz)) continue;

      let curbPos = null;
      let backDir = null;
      for (let d = 0; d < perpDirs.length && !curbPos; d++) {
        const dx = perpDirs[d][0];
        const dz = perpDirs[d][1];
        for (const off of [0.24, 0.30, 0.36, 0.42, 0.48]) {
          const tx = wx + dx * off;
          const tz = wz + dz * off;
          if (
            !isStrictAsphalt(tx, tz) &&
            isOutsideMajorCorridorAsphalt(tx, tz, 0.06) &&
            !LA_PERI_BUS_STOPS.some((st) => Math.hypot(tx - st.x, tz - st.z) < 0.72) &&
            isStreetlightSpotSafe(isRoadCell, isObstacleCell, isParkCell, getWalkableGroundY, tx, tz, {
              roadPad: 0.08,
              obstPad: 0.18,
              sampleCurbSignedDist,
              minCurbDist: 0.08,
            })
          ) {
            curbPos = { x: tx, z: tz };
            backDir = { x: -dx, z: -dz };
            break;
          }
        }
      }
      if (!curbPos || !canPlaceLamp(curbPos.x, curbPos.z, 1.95)) continue;
      const armRot = Math.atan2(-backDir.z, backDir.x);
      addStreetLampAt(curbPos.x, curbPos.z, 0.50, armRot, false, false);
      placedLampCoords.push({ x: curbPos.x, z: curbPos.z });
    }
  }

  // 2c) Classic globe park lamps inside & around Parque El Bosque walkways
  const parkLampSpots = [
    { x: -5.2, z: -4.1 },
    { x: -3.0, z: -4.3 },
    { x: -1.1, z: -3.8 },
    { x: -5.4, z: -1.8 },
    { x: -3.2, z: -1.9 },
    { x: -1.1, z: -1.5 },
    { x: -5.2, z: 0.6 },
    { x: -2.8, z: 0.9 },
    { x: -1.1, z: 0.7 },
  ];
  parkLampSpots.forEach((sp) => {
    if (!isInCentralPark(sp.x, sp.z) || isInMiniPlanche(sp.x, sp.z, 0.25)) return;
    if (
      !isStreetlightSpotSafe(isRoadCell, isObstacleCell, isParkCell, getWalkableGroundY, sp.x, sp.z, {
        allowPark: true,
        obstPad: 0.14,
      })
    ) {
      return;
    }
    if (!canPlaceLamp(sp.x, sp.z, 1.4)) return;
    addStreetLampAt(sp.x, sp.z, 0.36, 0, false, true);
    placedLampCoords.push({ x: sp.x, z: sp.z });
  });

  // 3) Costa Rican "LA PERI" bus stop shelters synchronized with LA_PERI_BUS_STOPS
  //    (Bulevar C. 39, Vía 207 Parque Okayama, Av. 60 Parque Bosque Tres; Saucitos & Peri are built in losDoradosDistrict.js)
  //    Aligned parallel to the real street tangent at each stop with strict sidewalk setback & centered sign plaques
  const blvdStops = LA_PERI_BUS_STOPS.filter((s) => s.streetId === "bulevar_c39");
  const busStopZs = blvdStops.map((s) => s.z);
  const streetDetailStops = LA_PERI_BUS_STOPS.filter(
    (s) => s.id !== "saucitos_av68" && s.id !== "peri_r207"
  );
  const placedShelters = [];
  const shelterSignMeshes = [];
  const signalGeos = getSharedSignalGeometries();
  const signalMats = getSharedSignalMaterials();

  streetDetailStops.forEach((stop) => {
    let rotY = 0;
    let centerX = stop.x;
    let centerZ = stop.z;
    if (stop.streetId === "bulevar_c39") {
      centerX = getBoulevardCenterX(stop.z);
      centerZ = stop.z;
      const slope = getBoulevardCenterX(stop.z + 0.5) - getBoulevardCenterX(stop.z - 0.5);
      rotY = Math.atan2(slope, 1.0);
    } else if (stop.streetId === "ruta_207") {
      centerX = getRuta207SectorCenterX(stop.z);
      centerZ = stop.z;
      const slope = getRuta207SectorCenterX(stop.z + 0.5) - getRuta207SectorCenterX(stop.z - 0.5);
      rotY = Math.atan2(slope, 1.0);
    } else if (stop.streetId === "av60_east") {
      centerX = stop.x;
      centerZ = getAv60EastCenterZ(stop.x);
      const slope = getAv60EastCenterZ(stop.x + 0.5) - getAv60EastCenterZ(stop.x - 0.5);
      rotY = Math.atan2(1.0, slope);
    }

    const cR = Math.cos(rotY);
    const sR = Math.sin(rotY);
    // Local +X = (cR, -sR); dot with (stop - streetCenter) gives outward sidewalk side (+1 or -1)
    const sideDot = (stop.x - centerX) * cR + (stop.z - centerZ) * -sR;
    const dir = sideDot >= 0 ? 1 : -1;
    const outX = dir * cR;
    const outZ = -dir * sR;

    let bx = null;
    let bz = null;
    const candidateOffsets = [0, 0.03, 0.06, 0.09, 0.12];
    for (let oi = 0; oi < candidateOffsets.length; oi++) {
      const testX = stop.x + outX * candidateOffsets[oi];
      const testZ = stop.z + outZ * candidateOffsets[oi];
      const gyTest = getWalkableGroundY(testX, testZ);
      if (!Number.isFinite(gyTest) || gyTest > 1.24 || gyTest < 0.92) continue;
      if (isStrictAsphalt(testX, testZ)) continue;
      if (
        isFootprintRoadClear(isRoadCell, isObstacleCell, isParkCell, testX, testZ, 0.075, {
          sampleCurbSignedDist,
          minCurbDist: 0.06,
          allowPark: stop.id === "blvd_park" || stop.id === "okayama_r207",
          halfX: 0.07,
          halfZ: 0.17,
          rotY,
        })
      ) {
        bx = testX;
        bz = testZ;
        break;
      }
    }
    if (bx === null) {
      // Fallback strictly anchored to stop center if sidewalk SDF is unavailable in minimal mocks
      if (!isStrictAsphalt(stop.x, stop.z) && !isObstacleCell(stop.x, stop.z)) {
        bx = stop.x;
        bz = stop.z;
      } else {
        return;
      }
    }

    const gy = getWalkableGroundY(bx, bz);
    const backSign = dir; // back wall sits on outer side away from street
    const canopyHex = clampAlbedoHex(0x28568f);
    const postHex = clampAlbedoHex(0x3f4a59);
    const backHex = clampAlbedoHex(0xc8c2b6);
    const benchHex = clampAlbedoHex(0x8a4b1f);

    canopies.push({ x: bx, y: gy + 0.24, z: bz, sx: 0.15, sy: 0.022, sz: 0.42, rotY, color: canopyHex });
    // Back windscreen panel on the outer edge away from asphalt
    poles.push({
      x: bx + backSign * 0.055 * cR,
      y: gy + 0.125,
      z: bz - backSign * 0.055 * sR,
      sx: 0.022,
      sy: 0.23,
      sz: 0.36,
      rotY,
      color: backHex,
    });
    // Twin support posts + base plinth collars
    for (const lz of [-0.15, 0.15]) {
      const px = bx + lz * sR;
      const pz = bz + lz * cR;
      poles.push({ x: px, y: gy + 0.12, z: pz, sx: 0.020, sy: 0.24, sz: 0.020, rotY, color: postHex });
      lampBases.push({ x: px, y: gy + 0.014, z: pz, sx: 0.036, sy: 0.028, sz: 0.036, rotY: 0, color: clampAlbedoHex(0x272e38) });
    }
    benchesWood.push({
      x: bx + backSign * 0.015 * cR,
      y: gy + 0.062,
      z: bz - backSign * 0.015 * sR,
      sx: 0.065,
      sy: 0.022,
      sz: 0.28,
      rotY,
      color: benchHex,
    });

    // Centered Diorama "PARADA LA PERI" sign plaque facing the street roadway with dark back housing
    const signGroup = new THREE.Group();
    signGroup.name = `laPeriShelterSign_${stop.id}`;
    const frontOffset = -backSign * 0.058;
    signGroup.position.set(bx + frontOffset * cR, gy + 0.295, bz - frontOffset * sR);
    // Local +Z faces toward the street centerline (-dir along local X)
    signGroup.rotation.y = rotY + (dir > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);

    const frame = new THREE.Mesh(signalGeos.shelterSignFrame, signalMats.housing);
    signGroup.add(frame);

    const signTex = getBusStopSignTexture("PARADA LA PERI", stop.label.toUpperCase());
    const faceMat = new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(signTex ? 0xffffff : 0x20262e),
      map: signTex || null,
      roughness: 0.55,
      metalness: 0.08,
    });
    const face = new THREE.Mesh(signalGeos.shelterSignFace, faceMat);
    face.position.set(0, 0, 0.011);
    signGroup.add(face);

    shelterSignMeshes.push(signGroup);
    placedShelters.push({ id: stop.id, x: bx, z: bz, rotY });
  });

  // 3b) Mobiliario tico a lo largo de TODO Bulevar C. 39:
  //     - Hidrantes amarillos periódicos
  //     - Rejillas metálicas dobles de alcantarilla en las esquinas
  //     - Plantas puntuales bajas en el borde de acera (sin invadir asfalto ni paradas de bus)
  {
    const blvdRotY = -0.23;
    const cB = Math.cos(blvdRotY);
    const sB = Math.sin(blvdRotY);
    const hydrantYellow = clampAlbedoHex(WORLD_PALETTE.roads.lineYellow);
    const hydrantCapHex = clampAlbedoHex(0x3a424b);
    const grateFrameHex = clampAlbedoHex(0x3b444e);
    const grateSlotHex = clampAlbedoHex(0x1f252c);
    const blvdEndZ = Math.max(14.80, BOULEVARD_END_Z - 0.42);
    const placedHydrants = [];

    // Periodic yellow fire hydrants along both sides of the entire C. 39 corridor
    let hydIdx = 0;
    for (let wz = -18.2; wz <= blvdEndZ; wz += 3.6) {
      const dir = hydIdx++ % 2 === 0 ? 1 : -1;
      const bx = getBoulevardCenterX(wz);
      if (isBlvdCrossStreet(bx, wz)) continue;
      if (busStopZs.some((bsz) => Math.abs(wz - bsz) < 0.75)) continue;
      for (let off = 0.74; off <= 0.92; off += 0.04) {
        const hx = bx + dir * off;
        if (Math.hypot(hx - mapCenter.x, wz - mapCenter.z) > mapRadius * 0.94) continue;
        if (isStrictAsphalt(hx, wz) || !isOutsideMajorCorridorAsphalt(hx, wz, 0.06)) continue;
        if (
          !isFootprintRoadClear(isRoadCell, isObstacleCell, isParkCell, hx, wz, 0.08, {
            sampleCurbSignedDist,
            minCurbDist: 0.06,
            allowPark: true,
          })
        ) {
          continue;
        }
        const gy = getWalkableGroundY(hx, wz);
        if (gy > 1.24 || gy < 0.94) continue;
        if (placedLampCoords.some((lp) => Math.hypot(hx - lp.x, wz - lp.z) < 0.45)) continue;
        if (LA_PERI_BUS_STOPS.some((st) => Math.hypot(hx - st.x, wz - st.z) < 0.85)) continue;
        hydrantBodies.push({ x: hx, y: gy + 0.056, z: wz, sx: 1, sy: 0.112, sz: 1, rotY: blvdRotY, color: hydrantYellow });
        hydrantBodies.push({ x: hx, y: gy + 0.116, z: wz, sx: 0.74, sy: 0.022, sz: 0.74, rotY: blvdRotY, color: hydrantYellow });
        poles.push({ x: hx, y: gy + 0.088, z: wz, sx: 0.068, sy: 0.018, sz: 0.018, rotY: blvdRotY, color: hydrantCapHex });
        poles.push({ x: hx, y: gy + 0.130, z: wz, sx: 0.018, sy: 0.014, sz: 0.018, rotY: blvdRotY, color: hydrantCapHex });
        placedHydrants.push({ x: hx, z: wz });
        break;
      }
    }

    // Double metallic storm drain grates flush against the curb at every Bulevar C. 39 corner
    let prevCross = isBlvdCrossStreet(getBoulevardCenterX(-18.8), -18.8);
    const placedGrates = [];
    for (let wz = -18.58; wz <= blvdEndZ; wz += 0.22) {
      const bx = getBoulevardCenterX(wz);
      const curCross = isBlvdCrossStreet(bx, wz);
      if (curCross !== prevCross) {
        const gzEdge = prevCross ? wz + 0.36 : wz - 0.36;
        const gbx = getBoulevardCenterX(gzEdge);
        if (!isBlvdCrossStreet(gbx, gzEdge)) {
          for (const dir of [-1, 1]) {
            const gx = gbx + dir * 0.62;
            if (Math.hypot(gx - mapCenter.x, gzEdge - mapCenter.z) > mapRadius * 0.94) continue;
            if (!isStrictAsphalt(gx, gzEdge)) continue;
            if (placedGrates.some((pg) => Math.hypot(gx - pg.x, gzEdge - pg.z) < 0.75)) continue;
            const gy = getWalkableGroundY(gx, gzEdge);
            const grateY = THREE.MathUtils.clamp(gy + 0.0024, avgRoadY + 0.0018, avgRoadY + 0.0034);
            // Outer steel frame for double grate
            drainGrates.push({ x: gx, y: grateY, z: gzEdge, sx: 0.11, sy: 1, sz: 0.28, rotY: blvdRotY, color: grateFrameHex });
            // Two dark recessed grate panels with center divider bar
            for (const sub of [-0.068, 0.068]) {
              const px = gx + sB * sub;
              const pz = gzEdge + cB * sub;
              drainGrates.push({ x: px, y: grateY + 0.0005, z: pz, sx: 0.078, sy: 1, sz: 0.112, rotY: blvdRotY, color: grateSlotHex });
            }
            // Twin cross-slat highlights
            for (const bar of [-0.092, -0.044, 0.044, 0.092]) {
              const px = gx + sB * bar;
              const pz = gzEdge + cB * bar;
              drainGrates.push({ x: px, y: grateY + 0.0008, z: pz, sx: 0.076, sy: 1, sz: 0.012, rotY: blvdRotY, color: grateFrameHex });
            }
            placedGrates.push({ x: gx, z: gzEdge });
          }
        }
      }
      prevCross = curCross;
    }
  }

  // 4) Slatted cedar park benches with iron legs & armrests around Parque El Bosque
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
    const cR = Math.cos(b.rotY);
    const sR = Math.sin(b.rotY);
    benchesWood.push({ x: b.x + sR * 0.014, y: gy + 0.042, z: b.z + cR * 0.014, sx: 0.18, sy: 0.012, sz: 0.024, rotY: b.rotY, color: 0xa15c24 });
    benchesWood.push({ x: b.x - sR * 0.014, y: gy + 0.042, z: b.z - cR * 0.014, sx: 0.18, sy: 0.012, sz: 0.024, rotY: b.rotY, color: 0x92400e });
    benchesWood.push({ x: b.x - sR * 0.024, y: gy + 0.075, z: b.z - cR * 0.024, sx: 0.18, sy: 0.032, sz: 0.012, rotY: b.rotY, color: 0x78350f });
    [-0.072, 0.072].forEach((lx) => {
      const fx = b.x + cR * lx;
      const fz = b.z - sR * lx;
      poles.push({ x: fx, y: gy + 0.024, z: fz, sx: 0.016, sy: 0.048, sz: 0.056, rotY: b.rotY, color: 0x1e293b });
      poles.push({ x: fx, y: gy + 0.058, z: fz, sx: 0.012, sy: 0.012, sz: 0.056, rotY: b.rotY, color: 0x334155 });
    });
  });

  // 5) Urban sidewalk planter boxes (jardineras urbanas) & small ornamental street trees along wide sidewalks
  //    Strict anti-invasion guard: full footprint radius >= 0.175 + oriented corners + curb SDF + corner/turning guard.
  //    Any planter touching asphalt, crosswalks, corners, turning radii, or narrow sidewalks is omitted.
  const planterRng = createSeededRng(73109);
  const placedPlanters = [];
  const planterShrubPalette = [0x266e2c, 0x307d36, 0x3b8a3f, 0x225f34];
  const planterFlowerPalette = [0xd6244b, 0xe08a14, 0xd9468f, 0xea6718, 0x9c4be0];
  trafficLanes.forEach((lane) => {
    if (lane.isMain || lane.totalLen < 3.4) return;
    let sideFlip = 1;
    for (let d = 1.65; d < lane.totalLen - 1.65; d += 1.85) {
      const p = sampleLanePoint(lane, d);
      const cR = Math.cos(p.rotY);
      const sR = Math.sin(p.rotY);
      const side = sideFlip;
      sideFlip *= -1;
      for (const sTry of [side, -side]) {
        let placed = false;
        for (let off = 0.36; off <= 0.58; off += 0.05) {
          const tx = p.x + sTry * off * cR;
          const tz = p.z - sTry * off * sR;
          // Keep the entire Bulevar C. 39 corridor (including Parque El Bosque -> Av. 68) completely free of street planter boxes
          if (Math.abs(tx - getBoulevardCenterX(tz)) < 1.18 && tz >= -20.5 && tz <= BOULEVARD_END_Z + 0.6) continue;
          if (isStrictAsphalt(tx, tz)) continue;
          if (
            !isPlanterSpotSafe(isRoadCell, isObstacleCell, isParkCell, getWalkableGroundY, tx, tz, {
              rotY: p.rotY,
              radius: 0.175,
              halfX: 0.115,
              halfZ: 0.145,
              sampleCurbSignedDist,
              minCurbDist: 0.14,
              corridorMargin: 0.16,
            })
          ) {
            continue;
          }
          if (placedLampCoords.some((lp) => Math.hypot(tx - lp.x, tz - lp.z) < 0.68)) continue;
          if (placedPlanters.some((pp) => Math.hypot(tx - pp.x, tz - pp.z) < 1.25)) continue;
          if (zebraSpots.some((zb) => Math.hypot(tx - zb.x, tz - zb.z) < 0.72)) continue;

          const gy = getWalkableGroundY(tx, tz);
          if (gy > 1.24 || gy < 0.92) continue;
          const isTreePlanter = planterRng() < 0.42;
          const boxColor = planterRng() < 0.55 ? 0x9e593e : 0xb29e88;
          planterBoxes.push({ x: tx, y: gy + 0.022, z: tz, sx: 0.11, sy: 0.044, sz: 0.17, rotY: p.rotY, color: boxColor });
          const useJardinera = placedPlanters.length % 2 === 0;
          cityPropEntries.push({
            prefab: useJardinera ? "jardinera_acera" : "macetero_acera",
            x: tx,
            y: gy,
            z: tz,
            scale: useJardinera ? 0.076 : 0.060,
            rotY: p.rotY,
          });
          if (isTreePlanter) {
            const baseLeaf = planterShrubPalette[Math.floor(planterRng() * planterShrubPalette.length)];
            const bloomCrown = planterRng() < 0.32 ? planterFlowerPalette[Math.floor(planterRng() * planterFlowerPalette.length)] : baseLeaf;
            planterTrunks.push({ x: tx, y: gy + 0.095, z: tz, sx: 0.018, sy: 0.15, sz: 0.018, rotY: 0, color: 0x5c3e26 });
            // Multi-lobe organic street tree crown matching our Costa Rican arboretum style
            planterFoliage.push({ x: tx, y: gy + 0.175, z: tz, sx: 0.16, sy: 0.11, sz: 0.16, rotY: planterRng() * Math.PI, color: baseLeaf });
            planterFoliage.push({ x: tx + 0.032, y: gy + 0.215, z: tz - 0.024, sx: 0.12, sy: 0.10, sz: 0.12, rotY: 0.8, color: bloomCrown });
            planterFoliage.push({ x: tx - 0.030, y: gy + 0.205, z: tz + 0.026, sx: 0.11, sy: 0.095, sz: 0.11, rotY: 2.1, color: bloomCrown });
          } else {
            planterFoliage.push({
              x: tx,
              y: gy + 0.068,
              z: tz,
              sx: 0.11,
              sy: 0.075,
              sz: 0.15,
              rotY: p.rotY,
              color: planterShrubPalette[Math.floor(planterRng() * planterShrubPalette.length)],
            });
            if (planterRng() < 0.72) {
              planterFoliage.push({
                x: tx,
                y: gy + 0.098,
                z: tz,
                sx: 0.065,
                sy: 0.045,
                sz: 0.085,
                rotY: p.rotY,
                color: planterFlowerPalette[Math.floor(planterRng() * planterFlowerPalette.length)],
              });
            }
          }
          placedPlanters.push({ x: tx, z: tz });
          placed = true;
          break;
        }
        if (placed) break;
      }
    }
  });

  // 6) Neighborhood Mini-Plazas & Shaded Pocket Parks (turns open triangular corners & urban pockets into lively native Costa Rican pocket parks)
  const plazaRng = createSeededRng(91247);
  const placedPlazas = [];
  const plazaTreeColors = [0x1c5925, 0x276e30, 0x35853b, 0x164c23];
  // Authentic native blooms: Roble de Sabana pink, Corteza Amarilla gold, Jacaranda violet, Poró coral-orange
  const plazaBloomColors = [0xf270b0, 0xfacc15, 0x8b5cf6, 0xf97316];
  const plazaMinX = mapCenter.x - mapRadius * 0.82;
  const plazaMaxX = mapCenter.x + mapRadius * 0.82;
  const plazaMinZ = mapCenter.z - mapRadius * 0.82;
  const plazaMaxZ = mapCenter.z + mapRadius * 0.82;

  function isOpenUrbanPocket(px, pz, rad = 0.48) {
    if (
      isStrictAsphalt(px, pz) ||
      isRoadCell(px, pz) ||
      isObstacleCell(px, pz) ||
      isParkCell(px, pz) ||
      isInAnyPark(px, pz) ||
      isInChurchLot(px, pz, 0.45) ||
      isInCalle47Via207Block(px, pz, 0.35) ||
      isInTiribiWaterwayBlocked(px, pz, 0.35) ||
      !isOutsideMajorCorridorAsphalt(px, pz, 0.42)
    ) {
      return false;
    }
    if (Math.abs(px - getBoulevardCenterX(pz)) < 1.18) return false;
    // Never place auto pocket-park plazas on the east side of Vía 207 beside the Río Tiribí bridge (real warehouse lot)
    if (pz >= 10.4 && pz <= 14.6 && px >= getRuta207SectorCenterX(pz) - 0.1) return false;
    if (sampleCurbSignedDist) {
      const s0 = sampleCurbSignedDist(px, pz);
      if (Number.isFinite(s0) && s0 < 0.46) return false;
    }
    for (let ring = 1; ring <= 2; ring++) {
      const r = rad * (ring * 0.5);
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        const tx = px + Math.cos(ang) * r;
        const tz = pz + Math.sin(ang) * r;
        if (
          isStrictAsphalt(tx, tz) ||
          isRoadCell(tx, tz) ||
          isObstacleCell(tx, tz) ||
          isParkCell(tx, tz) ||
          isInAnyPark(tx, tz) ||
          isInChurchLot(tx, tz, 0.35) ||
          isInCalle47Via207Block(tx, tz, 0.25) ||
          !isOutsideMajorCorridorAsphalt(tx, tz, 0.14)
        ) {
          return false;
        }
        if (sampleCurbSignedDist) {
          const sr = sampleCurbSignedDist(tx, tz);
          if (Number.isFinite(sr) && sr < 0.08) return false;
        }
      }
    }
    return true;
  }

  for (let pz = plazaMinZ; pz <= plazaMaxZ; pz += 0.62) {
    for (let px = plazaMinX; px <= plazaMaxX; px += 0.62) {
      if (Math.hypot(px - mapCenter.x, pz - mapCenter.z) > mapRadius * 0.84) continue;
      if (!isOpenUrbanPocket(px, pz, 0.44)) continue;
      if (placedPlazas.some((pp) => Math.hypot(px - pp.x, pz - pp.z) < 2.15)) continue;

      const gy = getWalkableGroundY(px, pz);
      if (gy < 1.08 || gy > 1.24) continue;
      const rotY = -0.23;
      const cR = Math.cos(rotY);
      const sR = Math.sin(rotY);

      // Architectural stone paver pad + darker cobblestone trim border
      planterBoxes.push({ x: px, y: gy + 0.006, z: pz, sx: 0.78, sy: 0.012, sz: 0.78, rotY, color: 0x8d8982 });
      planterBoxes.push({ x: px, y: gy + 0.012, z: pz, sx: 0.68, sy: 0.016, sz: 0.68, rotY, color: 0xbcb7ae });

      // 2-3 native Costa Rican shade / flowering trees framing the mini-plaza corners with 3-lobe layered crowns
      const treeOffsets = [
        [-0.27, -0.25],
        [0.27, -0.24],
        [-0.24, 0.27],
      ];
      const treeCount = plazaRng() < 0.65 ? 3 : 2;
      for (let t = 0; t < treeCount; t++) {
        const [lx, lz] = treeOffsets[t];
        const tx = px + lx * cR + lz * sR;
        const tz = pz - lx * sR + lz * cR;
        const tScale = 0.94 + plazaRng() * 0.30;
        const isBloom = t === 1 || (t === 2 && plazaRng() < 0.48);
        const baseLeaf = plazaTreeColors[Math.floor(plazaRng() * plazaTreeColors.length)];
        const crownColor = isBloom
          ? plazaBloomColors[Math.floor(plazaRng() * plazaBloomColors.length)]
          : baseLeaf;
        planterBoxes.push({ x: tx, y: gy + 0.022, z: tz, sx: 0.14, sy: 0.032, sz: 0.14, rotY, color: 0x8f523a });
        planterTrunks.push({ x: tx, y: gy + 0.115 * tScale, z: tz, sx: 0.024, sy: 0.19 * tScale, sz: 0.024, rotY: 0, color: 0x5c3e26 });
        // Shaded lower green canopy skirt + two sculpted upper crown puffs
        planterFoliage.push({
          x: tx,
          y: gy + 0.215 * tScale,
          z: tz,
          sx: 0.23 * tScale,
          sy: 0.15 * tScale,
          sz: 0.23 * tScale,
          rotY: plazaRng() * Math.PI,
          color: baseLeaf,
        });
        planterFoliage.push({
          x: tx + 0.048 * tScale,
          y: gy + 0.265 * tScale,
          z: tz - 0.036 * tScale,
          sx: 0.17 * tScale,
          sy: 0.14 * tScale,
          sz: 0.17 * tScale,
          rotY: 0.6,
          color: crownColor,
        });
        planterFoliage.push({
          x: tx - 0.045 * tScale,
          y: gy + 0.255 * tScale,
          z: tz + 0.042 * tScale,
          sx: 0.15 * tScale,
          sy: 0.13 * tScale,
          sz: 0.15 * tScale,
          rotY: 1.9,
          color: crownColor,
        });
      }

      // 1-2 cedar park benches facing inward around the plaza
      const benchDefs = [
        { lx: 0.02, lz: 0.18, bRot: rotY },
        { lx: 0.20, lz: 0.02, bRot: rotY + Math.PI * 0.5 },
      ];
      benchDefs.forEach((bd) => {
        const bx = px + bd.lx * cR + bd.lz * sR;
        const bz = pz - bd.lx * sR + bd.lz * cR;
        const bc = Math.cos(bd.bRot);
        const bs = Math.sin(bd.bRot);
        benchesWood.push({ x: bx, y: gy + 0.044, z: bz, sx: 0.16, sy: 0.014, sz: 0.038, rotY: bd.bRot, color: 0x9a5522 });
        benchesWood.push({ x: bx - bs * 0.02, y: gy + 0.072, z: bz - bc * 0.02, sx: 0.16, sy: 0.028, sz: 0.012, rotY: bd.bRot, color: 0x78350f });
        poles.push({ x: bx + bc * 0.064, y: gy + 0.024, z: bz - bs * 0.064, sx: 0.014, sy: 0.044, sz: 0.046, rotY: bd.bRot, color: 0x1e293b });
        poles.push({ x: bx - bc * 0.064, y: gy + 0.024, z: bz + bs * 0.064, sx: 0.014, sy: 0.044, sz: 0.046, rotY: bd.bRot, color: 0x1e293b });
      });

      // Terracotta flower planter accent in the remaining corner
      const fx = px + 0.25 * cR + 0.25 * sR;
      const fz = pz - 0.25 * sR + 0.25 * cR;
      planterBoxes.push({ x: fx, y: gy + 0.024, z: fz, sx: 0.14, sy: 0.044, sz: 0.14, rotY, color: 0x9e593e });
      planterFoliage.push({ x: fx, y: gy + 0.066, z: fz, sx: 0.12, sy: 0.075, sz: 0.12, rotY: 0, color: 0x2c7a33 });
      planterFoliage.push({
        x: fx,
        y: gy + 0.098,
        z: fz,
        sx: 0.075,
        sy: 0.048,
        sz: 0.075,
        rotY: 0,
        color: planterFlowerPalette[Math.floor(plazaRng() * planterFlowerPalette.length)],
      });

      // Warm colonial globe lantern lighting the plaza at dusk/night
      const lx = px - 0.03 * cR - 0.03 * sR;
      const lz = pz + 0.03 * sR - 0.03 * cR;
      if (canPlaceLamp(lx, lz, 1.15)) {
        addStreetLampAt(lx, lz, 0.34, 0, false, true);
        placedLampCoords.push({ x: lx, z: lz });
      }

      placedPlazas.push({ x: px, z: pz });
    }
  }

  // 7) Lightweight GLB urban props: tapa_alcantarilla (flush on asphalt)
  {
    const placedManholes = [];
    const blvdRotY = -0.23;
    const blvdEndZ = Math.max(14.4, BOULEVARD_END_Z - 0.6);

    // 7a) tapa_alcantarilla.glb flush on asphalt (y + 0.004, polygonOffset) along Bulevar C. 39
    let blvdSide = 1;
    for (let wz = -17.2; wz <= blvdEndZ; wz += 3.6) {
      const bx = getBoulevardCenterX(wz);
      if (isBlvdCrossStreet(bx, wz)) continue;
      const mx = bx + blvdSide * 0.34;
      blvdSide *= -1;
      if (Math.hypot(mx - mapCenter.x, wz - mapCenter.z) > mapRadius * 0.94) continue;
      if (!isStrictAsphalt(mx, wz)) continue;
      if (placedManholes.some((pm) => Math.hypot(mx - pm.x, wz - pm.z) < 2.4)) continue;
      const gy = getWalkableGroundY(mx, wz);
      const mhY = THREE.MathUtils.clamp(gy, avgRoadY - 0.004, avgRoadY + 0.006) + 0.004;
      cityPropEntries.push({
        prefab: "tapa_alcantarilla",
        x: mx,
        y: mhY,
        z: wz,
        sx: 0.06,
        sy: 0.04,
        sz: 0.06,
        rotY: blvdRotY,
      });
      placedManholes.push({ x: mx, z: wz });
    }

    // 7b) tapa_alcantarilla.glb along main neighborhood streets (Av. 66, Av. 68, Ruta 207, etc.)
    trafficLanes.forEach((lane) => {
      if (lane.isMain || lane.totalLen < 4.4) return;
      for (let d = 2.0; d < lane.totalLen - 1.8; d += 4.8) {
        const p = sampleLanePoint(lane, d);
        if (Math.hypot(p.x - mapCenter.x, p.z - mapCenter.z) > mapRadius * 0.93) continue;
        if (!isStrictAsphalt(p.x, p.z)) continue;
        if (placedManholes.some((pm) => Math.hypot(p.x - pm.x, p.z - pm.z) < 2.8)) continue;
        const gy = getWalkableGroundY(p.x, p.z);
        const mhY = THREE.MathUtils.clamp(gy, avgRoadY - 0.004, avgRoadY + 0.006) + 0.004;
        cityPropEntries.push({
          prefab: "tapa_alcantarilla",
          x: p.x,
          y: mhY,
          z: p.z,
          sx: 0.06,
          sy: 0.04,
          sz: 0.06,
          rotY: p.rotY || 0,
        });
        placedManholes.push({ x: p.x, z: p.z });
      }
    });
  }

  const mDummy = new THREE.Object3D();
  mDummy.rotation.order = "YXZ";
  const cTmp = new THREE.Color();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const markPlaneGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5);
  const mastGeo = new THREE.CylinderGeometry(0.55, 1.0, 1, 8);
  const baseGeo = new THREE.CylinderGeometry(0.82, 1.0, 1, 8);
  const globeGeo = new THREE.SphereGeometry(0.5, 10, 10);
  const finialGeo = new THREE.ConeGeometry(0.5, 1, 8);
  const planterUnderstoryGeos = createTropicalUnderstoryGeometries();

  function makeInst(list, geo, mat, castShadow = false, receiveShadow = true) {
    if (list.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      mDummy.position.set(it.x, it.y, it.z);
      mDummy.rotation.set(0, it.rotY || 0, it.rotZ || 0);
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

  const stoneMaps = getStoneMasonryMaps();
  const woodMaps = getWoodPlankMaps();
  const markMat = new THREE.MeshStandardMaterial({
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.12,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const poleMat = new THREE.MeshStandardMaterial({ roughness: 0.48, metalness: 0.50, envMapIntensity: 0.30 });
  const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.12, envMapIntensity: 0.20 });
  const woodInstMat = new THREE.MeshStandardMaterial({
    roughness: 0.78,
    metalness: 0.04,
    envMapIntensity: 0.16,
    bumpMap: woodMaps?.bumpMap || null,
    bumpScale: 0.01,
  });
  const bulbMat = new THREE.MeshStandardMaterial({ roughness: 0.2, emissive: 0xfde68a, emissiveIntensity: 0.65 });
  const streetLampBulbMat = bulbMat;
  const planterMat = new THREE.MeshStandardMaterial({
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.14,
    bumpMap: stoneMaps?.bumpMap || null,
    bumpScale: 0.008,
  });
  const planterFoliageMat = getSharedFoliageMaterial("understory");
  const planterBroadLeaf = [];
  const planterHeliconia = [];
  for (let i = 0; i < planterFoliage.length; i++) {
    const it = planterFoliage[i];
    const entry = {
      x: it.x,
      y: it.y - it.sy * 0.42,
      z: it.z,
      sx: it.sx * 1.42,
      sy: it.sy * 1.65,
      sz: it.sz * 1.42,
      rotY: it.rotY || 0,
      rotZ: 0,
      color: 0xffffff,
    };
    if (i % 2 === 0) planterBroadLeaf.push(entry);
    else planterHeliconia.push(entry);
  }
  const flagBandGeo = new THREE.CylinderGeometry(0.0112, 0.0120, 1, 8);
  const flagBandMat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.08, envMapIntensity: 0.18 });
  const hydrantGeo = new THREE.CylinderGeometry(0.022, 0.027, 1, 8);
  const hydrantMat = new THREE.MeshStandardMaterial({ roughness: 0.46, metalness: 0.32, envMapIntensity: 0.24 });
  const drainGrateMat = new THREE.MeshStandardMaterial({
    roughness: 0.55,
    metalness: 0.68,
    envMapIntensity: 0.28,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const streetDetailsGroup = new THREE.Group();
  streetDetailsGroup.name = "streetDetailsGroup";
  streetDetailsGroup.userData.placedPlanters = placedPlanters;
  streetDetailsGroup.userData.placedShelters = placedShelters;
  [
    makeInst(markings, markPlaneGeo, markMat, false, true),
    makeInst(poles, boxGeo, poleMat, true, true),
    makeInst(canopies, boxGeo, canopyMat, true, true),
    makeInst(benchesWood, boxGeo, woodInstMat, true, true),
    makeInst(lampMasts, mastGeo, poleMat, true, true),
    makeInst(lampBases, baseGeo, poleMat, true, true),
    makeInst(lampArms, boxGeo, poleMat, true, true),
    makeInst(lampHoods, boxGeo, poleMat, true, true),
    makeInst(lampBulbs, boxGeo, bulbMat, false, false),
    makeInst(lampGlobes, globeGeo, bulbMat, false, false),
    makeInst(lampFinials, finialGeo, poleMat, true, true),
    makeInst(planterBoxes, boxGeo, planterMat, true, true),
    makeInst(planterTrunks, mastGeo, woodInstMat, true, true),
    makeInst(planterBroadLeaf, planterUnderstoryGeos.broadLeaf, planterFoliageMat, false, true),
    makeInst(planterHeliconia, planterUnderstoryGeos.heliconia, planterFoliageMat, false, true),
    makeInst(crFlagBands, flagBandGeo, flagBandMat, false, true),
    makeInst(hydrantBodies, hydrantGeo, hydrantMat, true, true),
    makeInst(drainGrates, markPlaneGeo, drainGrateMat, false, true),
  ].forEach((m) => {
    if (m) streetDetailsGroup.add(m);
  });
  shelterSignMeshes.forEach((sg) => streetDetailsGroup.add(sg));

  // Soft warm radial glow pools on streets/park paths + glowing lamp halos (1 draw call each, toggled at Dusk/Night!)
  let glowTex = null;
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const glowCanvas = document.createElement("canvas");
    glowCanvas.width = 128;
    glowCanvas.height = 128;
    const gctx = glowCanvas.getContext && glowCanvas.getContext("2d");
    if (gctx) {
      const grad = gctx.createRadialGradient(64, 64, 2, 64, 64, 62);
      grad.addColorStop(0.0, "rgba(255, 232, 163, 0.95)");
      grad.addColorStop(0.32, "rgba(255, 200, 102, 0.55)");
      grad.addColorStop(0.70, "rgba(255, 175, 70, 0.16)");
      grad.addColorStop(1.0, "rgba(255, 160, 50, 0.0)");
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, 128, 128);
      glowTex = new THREE.CanvasTexture(glowCanvas);
      glowTex.colorSpace = THREE.SRGBColorSpace;
    }
  }

  const streetLightHaloMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  let streetLightHaloMesh = null;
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

  let streetLightBulbHaloMesh = null;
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

  const { counts: cityPropCounts } = registerCityPropEntries({
    scene,
    entries: cityPropEntries,
  });
  streetDetailsGroup.userData.cityPropCounts = cityPropCounts;

  if (scene) {
    scene.add(streetDetailsGroup);
  }

  return {
    streetDetailsGroup,
    streetLampBulbMat,
    streetLightHaloMat,
    streetLightHaloMesh,
    streetLightBulbHaloMesh,
  };
}
