import * as THREE from "three";
import { MINI_PLANCHE, NORTH_PLAYGROUND } from "../config/constants.js";
import {
  createSeededRng,
  isInCentralPark,
  isInMiniPlanche,
  isInNorthernPlayground,
} from "./geometry.js";
import { getStoneMasonryMaps, getWoodPlankMaps } from "./proceduralTextures.js";
import {
  buildCostaRicanArboretum,
  createOrganicCanopyGeometry,
  getLeafClusterMaps,
  registerFloraGlbSwap,
} from "./costaRicanFlora.js";
import { WORLD_PALETTE, clampAlbedoHex } from "./artDirection.js";

const FOUNTAIN_CENTER = { x: -2.95, z: -2.85 };
const windUniforms = { uWindTime: { value: 0 } };
let parkFountainState = null;
let playgroundAnimState = null;

function applyFoliageWindShader(material, amplitude = 0.018, pinMode = "canopy") {
  const maskExpr =
    pinMode === "root"
      ? "clamp(transformed.y * 16.0, 0.0, 1.0)"
      : pinMode === "radial"
        ? "clamp(length(transformed.xz) * 3.0, 0.0, 1.0)"
        : "clamp((transformed.y + 0.16) * 2.2, 0.0, 1.0)";

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.vertexShader = `uniform float uWindTime;\n${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float wPhase = instanceMatrix[3][0] * 1.7 + instanceMatrix[3][2] * 1.3;
      #else
        float wPhase = 0.0;
      #endif
      float swayMask = ${maskExpr};
      transformed.x += sin(uWindTime * 1.65 + wPhase) * ${amplitude.toFixed(4)} * swayMask;
      transformed.z += cos(uWindTime * 1.25 + wPhase * 0.8) * ${(amplitude * 0.72).toFixed(4)} * swayMask;`
    );
    // Cheap solar rim-light (pow(1 - NdotV)) + luminous emerald-turquoise shadow bounce lift (<= 6 ops, night-safe)
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
      float fNdotV = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
      float fRim = pow(1.0 - fNdotV, 2.4) * smoothstep(-0.35, 0.55, normal.y);
      float fLit = clamp(dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.333)), 0.0, 1.0);
      reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.16, 1.09, 0.72) * (fRim * 0.42 * fLit);
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.24, 0.48, 0.46) * (0.36 * fLit);`
    );
  };
  material.customProgramCacheKey = () => `foliage_wind_rim_v2_${amplitude}_${pinMode}`;
}

let _goalNetTexCache = null;
function getGoalNetTexture() {
  if (_goalNetTexCache) return _goalNetTexCache;
  if (typeof document === "undefined") return null;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(248, 250, 252, 0.88)";
  ctx.lineWidth = 2.2;
  const step = 16;
  for (let i = -size; i <= size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + size, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  _goalNetTexCache = tex;
  return tex;
}

function createPapifutbolGoal(netMat, steelMat) {
  const goal = new THREE.Group();
  const goalW = 0.27;
  const goalH = 0.135;
  const goalD = 0.105;
  const rPost = 0.010;

  const postGeo = new THREE.CylinderGeometry(rPost, rPost, goalH, 8);
  const leftPost = new THREE.Mesh(postGeo, steelMat);
  leftPost.position.set(-goalW * 0.5, goalH * 0.5, 0);
  leftPost.castShadow = true;

  const rightPost = new THREE.Mesh(postGeo, steelMat);
  rightPost.position.set(goalW * 0.5, goalH * 0.5, 0);
  rightPost.castShadow = true;

  const crossbar = new THREE.Mesh(
    new THREE.CylinderGeometry(rPost, rPost, goalW + rPost * 2, 8),
    steelMat
  );
  crossbar.rotation.z = Math.PI * 0.5;
  crossbar.position.set(0, goalH, 0);
  crossbar.castShadow = true;

  const backBottomBar = new THREE.Mesh(
    new THREE.CylinderGeometry(rPost * 0.72, rPost * 0.72, goalW, 8),
    steelMat
  );
  backBottomBar.rotation.z = Math.PI * 0.5;
  backBottomBar.position.set(0, rPost * 0.7, -goalD);

  const sideGroundGeo = new THREE.CylinderGeometry(rPost * 0.72, rPost * 0.72, goalD, 6);
  const sideL = new THREE.Mesh(sideGroundGeo, steelMat);
  sideL.rotation.x = Math.PI * 0.5;
  sideL.position.set(-goalW * 0.5, rPost * 0.7, -goalD * 0.5);

  const sideR = sideL.clone();
  sideR.position.x = goalW * 0.5;

  const diagLen = Math.hypot(goalH, goalD);
  const diagGeo = new THREE.CylinderGeometry(rPost * 0.68, rPost * 0.68, diagLen, 6);
  const diagTilt = Math.atan2(goalD, goalH);
  const diagL = new THREE.Mesh(diagGeo, steelMat);
  diagL.position.set(-goalW * 0.5, goalH * 0.5, -goalD * 0.5);
  diagL.rotation.x = -diagTilt;

  const diagR = diagL.clone();
  diagR.position.x = goalW * 0.5;

  // Translucent woven back & side netting
  const backNet = new THREE.Mesh(new THREE.PlaneGeometry(goalW, diagLen), netMat);
  backNet.position.set(0, goalH * 0.5, -goalD * 0.5);
  backNet.rotation.x = -diagTilt;

  const sideNetGeo = new THREE.BufferGeometry();
  const sVerts = new Float32Array([
    0, 0, 0,
    0, goalH, 0,
    0, 0, -goalD,
  ]);
  const sUvs = new Float32Array([0, 0, 0, 1, 1, 0]);
  sideNetGeo.setAttribute("position", new THREE.BufferAttribute(sVerts, 3));
  sideNetGeo.setAttribute("uv", new THREE.BufferAttribute(sUvs, 2));
  sideNetGeo.computeVertexNormals();

  const sideNetL = new THREE.Mesh(sideNetGeo, netMat);
  sideNetL.position.x = -goalW * 0.5;
  const sideNetR = new THREE.Mesh(sideNetGeo, netMat);
  sideNetR.position.x = goalW * 0.5;

  goal.add(
    leftPost,
    rightPost,
    crossbar,
    backBottomBar,
    sideL,
    sideR,
    diagL,
    diagR,
    backNet,
    sideNetL,
    sideNetR
  );
  return goal;
}

// --- PLANCHÉ DE PAPIFÚTBOL REUBICADO EN SECTOR NOROESTE DE PARQUE EL BOSQUE ---
export function createMiniPlancheCourt({ scene, getWalkableGroundY }) {
  const baseY = getWalkableGroundY(MINI_PLANCHE.x, MINI_PLANCHE.z) + 0.008;
  const courtGroup = new THREE.Group();
  courtGroup.name = "papifutbolCourtGroup";
  courtGroup.position.set(MINI_PLANCHE.x, baseY, MINI_PLANCHE.z);

  const stoneMaps = getStoneMasonryMaps();

  // Flush concrete slab (tactile stone-textured court concrete)
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(MINI_PLANCHE.w, 0.016, MINI_PLANCHE.d),
    new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(WORLD_PALETTE.plinths.concrete),
      map: stoneMaps.map || null,
      bumpMap: stoneMaps.bumpMap || null,
      bumpScale: 0.008,
      roughness: 0.86,
      metalness: 0.04,
    })
  );
  slab.receiveShadow = true;
  courtGroup.add(slab);

  // Crisp calibrated court lines oriented North-South (d > w)
  const lineMat = new THREE.MeshBasicMaterial({ color: clampAlbedoHex(0xded8ce), side: THREE.DoubleSide });
  const lw = 0.017;
  const innerW = MINI_PLANCHE.w - 0.075;
  const innerD = MINI_PLANCHE.d - 0.09;
  const lineY = 0.0095;

  const topLine = new THREE.Mesh(new THREE.PlaneGeometry(innerW, lw), lineMat);
  topLine.rotation.x = -Math.PI / 2;
  topLine.position.set(0, lineY, -innerD * 0.5);

  const botLine = topLine.clone();
  botLine.position.z = innerD * 0.5;

  const leftLine = new THREE.Mesh(new THREE.PlaneGeometry(lw, innerD), lineMat);
  leftLine.rotation.x = -Math.PI / 2;
  leftLine.position.set(-innerW * 0.5, lineY, 0);

  const rightLine = leftLine.clone();
  rightLine.position.x = innerW * 0.5;

  // Halfway line runs across X (East-West) dividing North and South halves
  const midLine = topLine.clone();
  midLine.position.z = 0;

  const centerCircle = new THREE.Mesh(new THREE.RingGeometry(0.088, 0.104, 24), lineMat);
  centerCircle.rotation.x = -Math.PI / 2;
  centerCircle.position.set(0, lineY, 0);

  // Goal area boxes at North & South endlines
  const boxW = 0.34;
  const boxD = 0.12;
  const addGoalBox = (endSign) => {
    const zEdge = endSign * (innerD * 0.5 - boxD);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(boxW, lw * 0.85), lineMat);
    front.rotation.x = -Math.PI / 2;
    front.position.set(0, lineY, zEdge);

    const sideA = new THREE.Mesh(new THREE.PlaneGeometry(lw * 0.85, boxD), lineMat);
    sideA.rotation.x = -Math.PI / 2;
    sideA.position.set(-boxW * 0.5, lineY, endSign * (innerD * 0.5 - boxD * 0.5));

    const sideB = sideA.clone();
    sideB.position.x = boxW * 0.5;
    courtGroup.add(front, sideA, sideB);
  };
  addGoalBox(-1);
  addGoalBox(1);

  courtGroup.add(topLine, botLine, leftLine, rightLine, midLine, centerCircle);

  // Two 3D metallic papifútbol goals with woven nets facing inward at North (-Z) and South (+Z) ends
  const steelMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0xd8dfe6),
    roughness: 0.30,
    metalness: 0.55,
  });
  const netMat = new THREE.MeshBasicMaterial({
    map: getGoalNetTexture(),
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const northGoal = createPapifutbolGoal(netMat, steelMat);
  northGoal.position.set(0, 0.008, -innerD * 0.5);
  northGoal.rotation.y = 0; // faces +Z (into court)

  const southGoal = createPapifutbolGoal(netMat, steelMat);
  southGoal.position.set(0, 0.008, innerD * 0.5);
  southGoal.rotation.y = Math.PI; // faces -Z (into court)

  courtGroup.add(northGoal, southGoal);
  scene.add(courtGroup);
  return courtGroup;
}

// --- PARQUE INFANTIL EN EL SECTOR NORTE DE PARQUE EL BOSQUE ---
export function createNorthernPlayground({ scene, getWalkableGroundY }) {
  const baseY = getWalkableGroundY(NORTH_PLAYGROUND.x, NORTH_PLAYGROUND.z);
  const pgGroup = new THREE.Group();
  pgGroup.name = "playgroundGroup";
  pgGroup.position.set(NORTH_PLAYGROUND.x, baseY, NORTH_PLAYGROUND.z);

  const stoneMaps = getStoneMasonryMaps();
  const woodMaps = getWoodPlankMaps();

  // 1) Warm sand-mulch safety ground pad + textured timber perimeter border
  const padW = NORTH_PLAYGROUND.w - 0.12;
  const padD = NORTH_PLAYGROUND.d - 0.12;
  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(padW, 0.014, padD),
    new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(0x9b825e),
      bumpMap: stoneMaps.bumpMap || null,
      bumpScale: 0.007,
      roughness: 0.92,
      metalness: 0.01,
    })
  );
  pad.position.y = 0.007;
  pad.receiveShadow = true;
  pgGroup.add(pad);

  const timberMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.camp.wood),
    map: woodMaps.map || null,
    bumpMap: woodMaps.bumpMap || null,
    bumpScale: 0.010,
    roughness: 0.86,
  });
  const railH = 0.028;
  const railT = 0.036;
  const railN = new THREE.Mesh(new THREE.BoxGeometry(padW + railT, railH, railT), timberMat);
  railN.position.set(0, railH * 0.5, -padD * 0.5);
  const railS = railN.clone();
  railS.position.z = padD * 0.5;
  const railW = new THREE.Mesh(new THREE.BoxGeometry(railT, railH, padD), timberMat);
  railW.position.set(-padW * 0.5, railH * 0.5, 0);
  const railE = railW.clone();
  railE.position.x = padW * 0.5;
  pgGroup.add(railN, railS, railW, railE);

  // Materials palette for joyful Costa Rican playground (clamped to world albedo band)
  const redSteel = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xef4444), roughness: 0.36, metalness: 0.38 });
  const blueSteel = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x0284c7), roughness: 0.36, metalness: 0.38 });
  const yellowSlide = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xfacc15), roughness: 0.26, metalness: 0.14 });
  const greenRoof = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x10b981), roughness: 0.62, metalness: 0.08 });
  const purpleSteel = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x8b5cf6), roughness: 0.38, metalness: 0.32 });
  const orangeMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xf97316), roughness: 0.38, metalness: 0.18 });
  const chainMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xdbeafe), roughness: 0.34, metalness: 0.72 });

  // 2) Double Swing Set (Hamacas) on West Zone
  const swingFrame = new THREE.Group();
  swingFrame.position.set(-0.34, 0.012, -0.08);
  const swW = 0.38;
  const swH = 0.31;
  const legGeo = new THREE.CylinderGeometry(0.012, 0.014, 0.35, 7);
  [
    [-swW * 0.5, -0.10, 0.28],
    [-swW * 0.5, 0.10, -0.28],
    [swW * 0.5, -0.10, 0.28],
    [swW * 0.5, 0.10, -0.28],
  ].forEach(([lx, lz, tilt]) => {
    const leg = new THREE.Mesh(legGeo, blueSteel);
    leg.position.set(lx, swH * 0.5, lz * 0.55);
    leg.rotation.x = tilt;
    leg.castShadow = true;
    swingFrame.add(leg);
  });
  const topBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, swW + 0.05, 8),
    redSteel
  );
  topBeam.rotation.z = Math.PI * 0.5;
  topBeam.position.y = swH;
  topBeam.castShadow = true;
  swingFrame.add(topBeam);

  const swingPivots = [];
  [-0.085, 0.085].forEach((sx, idx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx, swH, 0);
    const dropLen = 0.22;
    const chGeo = new THREE.CylinderGeometry(0.003, 0.003, dropLen, 5);
    const chL = new THREE.Mesh(chGeo, chainMat);
    chL.position.set(-0.028, -dropLen * 0.5, 0);
    const chR = chL.clone();
    chR.position.x = 0.028;
    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(0.072, 0.012, 0.036),
      idx === 0 ? yellowSlide : orangeMat
    );
    seat.position.set(0, -dropLen, 0);
    seat.castShadow = true;
    pivot.add(chL, chR, seat);
    swingFrame.add(pivot);
    swingPivots.push({ pivot, phase: idx * 2.1 });
  });
  pgGroup.add(swingFrame);

  // 3) Slide Tower with Roof Canopy & Yellow Chute (Tobogán) on East Zone
  const slideTower = new THREE.Group();
  slideTower.position.set(0.32, 0.012, -0.08);
  const deckH = 0.175;
  const deckSize = 0.18;
  const postGeo = new THREE.CylinderGeometry(0.011, 0.012, 0.34, 7);
  [
    [-deckSize * 0.5, -deckSize * 0.5],
    [deckSize * 0.5, -deckSize * 0.5],
    [-deckSize * 0.5, deckSize * 0.5],
    [deckSize * 0.5, deckSize * 0.5],
  ].forEach(([px, pz]) => {
    const post = new THREE.Mesh(postGeo, blueSteel);
    post.position.set(px, 0.17, pz);
    post.castShadow = true;
    slideTower.add(post);
  });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(deckSize + 0.02, 0.02, deckSize + 0.02), timberMat);
  deck.position.y = deckH;
  deck.castShadow = true;
  slideTower.add(deck);

  const canopyRoof = new THREE.Mesh(new THREE.ConeGeometry(0.165, 0.10, 4), greenRoof);
  canopyRoof.rotation.y = Math.PI * 0.25;
  canopyRoof.position.y = 0.38;
  canopyRoof.castShadow = true;
  slideTower.add(canopyRoof);

  // Sloped slide chute extending forward (+Z)
  const chuteLen = 0.28;
  const chuteGroup = new THREE.Group();
  chuteGroup.position.set(0, deckH * 0.52, deckSize * 0.5 + 0.105);
  chuteGroup.rotation.x = 0.58;
  const chuteBed = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.014, chuteLen), yellowSlide);
  chuteBed.castShadow = true;
  const chuteRailL = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.028, chuteLen), redSteel);
  chuteRailL.position.set(-0.048, 0.012, 0);
  const chuteRailR = chuteRailL.clone();
  chuteRailR.position.x = 0.048;
  chuteGroup.add(chuteBed, chuteRailL, chuteRailR);
  slideTower.add(chuteGroup);

  // Rear access ladder (-Z)
  for (let r = 0; r < 4; r++) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.012, 0.014), redSteel);
    rung.position.set(0, 0.04 + r * 0.042, -deckSize * 0.5 - 0.02);
    slideTower.add(rung);
  }
  pgGroup.add(slideTower);

  // 4) Spinning Merry-Go-Round (Carrusel) in North-Center
  const spinnerGroup = new THREE.Group();
  spinnerGroup.position.set(-0.01, 0.018, -0.18);
  const spinDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.016, 12), purpleSteel);
  spinDisc.position.y = 0.025;
  spinDisc.castShadow = true;
  const centerHub = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.09, 8), yellowSlide);
  centerHub.position.y = 0.065;
  spinnerGroup.add(spinDisc, centerHub);
  for (let h = 0; h < 4; h++) {
    const a = (h / 4) * Math.PI * 2;
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.042, 0.007, 5, 10, Math.PI),
      h % 2 === 0 ? redSteel : yellowSlide
    );
    handle.position.set(Math.cos(a) * 0.078, 0.055, Math.sin(a) * 0.078);
    handle.rotation.y = a;
    spinnerGroup.add(handle);
  }
  pgGroup.add(spinnerGroup);

  // 5) Colorful Seesaw (Sube y Baja) in South-Center
  const seesawBase = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.068, 6), blueSteel);
  seesawBase.position.set(-0.02, 0.044, 0.19);
  pgGroup.add(seesawBase);

  const seesawPlankPivot = new THREE.Group();
  seesawPlankPivot.position.set(-0.02, 0.076, 0.19);
  const seesawBeam = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.016, 0.052), orangeMat);
  seesawBeam.castShadow = true;
  const seatL = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.014, 0.068), yellowSlide);
  seatL.position.set(-0.17, 0.012, 0);
  const seatR = seatL.clone();
  seatR.position.x = 0.17;
  const handleL = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.042, 0.048), redSteel);
  handleL.position.set(-0.125, 0.028, 0);
  const handleR = handleL.clone();
  handleR.position.x = 0.125;
  seesawPlankPivot.add(seesawBeam, seatL, seatR, handleL, handleR);
  pgGroup.add(seesawPlankPivot);

  // 6) Two wooden park benches bordering playground for Scout leaders / parents
  const addBench = (lx, lz, ry) => {
    const bench = new THREE.Group();
    bench.position.set(lx, 0.012, lz);
    bench.rotation.y = ry;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.014, 0.055), timberMat);
    seat.position.y = 0.042;
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.036, 0.012), timberMat);
    back.position.set(0, 0.068, -0.024);
    const legGeoB = new THREE.BoxGeometry(0.018, 0.042, 0.048);
    const legMatB = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.plinths.darkConcrete), roughness: 0.88 });
    const legL = new THREE.Mesh(legGeoB, legMatB);
    legL.position.set(-0.072, 0.021, 0);
    const legR = legL.clone();
    legR.position.x = 0.072;
    bench.add(seat, back, legL, legR);
    pgGroup.add(bench);
  };
  addBench(-0.36, 0.30, 0);
  addBench(0.36, 0.30, 0);

  playgroundAnimState = { swingPivots, spinnerGroup, seesawPlankPivot };
  scene.add(pgGroup);
  return pgGroup;
}

// --- RCT3-STYLE PARK PLAZA FOUNTAIN + COLORFUL FLOWER BEDS ---
export function createParkFountainAndFlora({
  scene,
  getWalkableGroundY,
  isNearRoad,
}) {
  const group = new THREE.Group();
  group.name = "environmentPlantersGroup";
  const rng = createSeededRng(41109);
  const stoneMaps = getStoneMasonryMaps();

  // (Fountain removed to match authentic Google Maps layout of Parque El Bosque)
  parkFountainState = null;

  // 2) RCT3-inspired Ornamental Flower Beds & Park Bushes along El Bosque clearings
  const bedSpots = [
    { x: -3.55, z: -3.35 },
    { x: -2.35, z: -3.35 },
    { x: -3.65, z: -2.30 },
    { x: -2.20, z: -2.35 },
    { x: -5.15, z: -3.15 },
    { x: -4.15, z: -2.05 },
    { x: -1.65, z: -3.05 },
    { x: -1.45, z: -0.65 },
    { x: -4.85, z: -0.95 },
    { x: -2.75, z: 0.42 },
  ];

  const validBeds = bedSpots.filter(
    (b) =>
      isInCentralPark(b.x, b.z) &&
      !isNearRoad(b.x, b.z, 0.24) &&
      !isInMiniPlanche(b.x, b.z, 0.28) &&
      !isInNorthernPlayground(b.x, b.z, 0.22)
  );

  if (validBeds.length > 0) {
    const leafMaps = getLeafClusterMaps();
    const borderGeo = new THREE.CylinderGeometry(0.16, 0.18, 0.032, 10);
    const borderMat = new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(WORLD_PALETTE.plinths.concrete),
      map: stoneMaps.map || null,
      bumpMap: stoneMaps.bumpMap || null,
      bumpScale: 0.011,
      roughness: 0.88,
    });
    const bushGeo = createOrganicCanopyGeometry(0.105);
    const bushMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: leafMaps.map || null,
      bumpMap: leafMaps.bumpMap || null,
      bumpScale: 0.009,
      roughness: 0.84,
      metalness: 0.02,
    });
    applyFoliageWindShader(bushMat, 0.008);
    const bloomGeo = new THREE.DodecahedronGeometry(0.038, 0);
    const bloomMat = new THREE.MeshStandardMaterial({ roughness: 0.68, metalness: 0.02 });

    const puffsPerBed = 3;
    const borderInst = new THREE.InstancedMesh(borderGeo, borderMat, validBeds.length);
    const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, validBeds.length * puffsPerBed);
    const bloomsPerBed = 5;
    const bloomInst = new THREE.InstancedMesh(
      bloomGeo,
      bloomMat,
      validBeds.length * bloomsPerBed
    );
    borderInst.receiveShadow = true;
    bushInst.castShadow = false;

    const bushGreens = [
      WORLD_PALETTE.nature.grassDark,
      WORLD_PALETTE.nature.foliage,
      WORLD_PALETTE.nature.grassLight,
    ];
    const puffLayouts = [
      { dx: -0.042, dy: 0.045, dz: 0.022, sx: 0.92, sy: 0.54, sz: 0.80 },
      { dx: 0.044, dy: 0.052, dz: -0.018, sx: 0.80, sy: 0.50, sz: 0.74 },
      { dx: -0.006, dy: 0.058, dz: -0.034, sx: 0.68, sy: 0.46, sz: 0.66 },
    ];
    const palette = [0xc95264, 0xd4ad42, 0xb85f83, 0xc97336, 0x8a64b3, 0xd9cb6a];
    const dummy = new THREE.Object3D();
    const cTmp = new THREE.Color();
    let bushIdx = 0;
    let blIdx = 0;
    const planterGlbEntries = [];

    validBeds.forEach((b, i) => {
      const gy = getWalkableGroundY(b.x, b.z);
      const bedRot = rng() * Math.PI;
      const cR = Math.cos(bedRot);
      const sR = Math.sin(bedRot);
      dummy.position.set(b.x, gy + 0.014, b.z);
      dummy.rotation.set(0, bedRot, 0);
      dummy.scale.set(1.15, 1, 0.92);
      dummy.updateMatrix();
      borderInst.setMatrixAt(i, dummy.matrix);

      // Stylized organic instanced GLB shrubs & flowers seated inside the stone planter bed
      const mainPrefab = i % 2 === 0 ? "veranera" : "sotobosque";
      planterGlbEntries.push({
        prefab: mainPrefab,
        x: b.x,
        y: gy + 0.004,
        z: b.z,
        scale: 0.145 + rng() * 0.035,
        rotY: bedRot,
        tintHex: mainPrefab === "sotobosque" ? bushGreens[i % bushGreens.length] : null,
        preserveY: true,
      });
      const flowerCount = 3;
      for (let f = 0; f < flowerCount; f++) {
        const ang = bedRot + (f / flowerCount) * Math.PI * 2 + rng() * 0.45;
        const rad = 0.055 + rng() * 0.045;
        planterGlbEntries.push({
          prefab: (i + f) % 2 === 0 ? "sn_flores_3" : "sn_flores_4",
          x: b.x + Math.cos(ang) * rad,
          y: gy + 0.004,
          z: b.z + Math.sin(ang) * rad,
          scale: 0.095 + rng() * 0.032,
          rotY: rng() * Math.PI * 2,
          tintHex: null,
          preserveY: true,
        });
      }

      for (let p = 0; p < puffsPerBed; p++) {
        const pl = puffLayouts[p];
        const jScale = 0.88 + rng() * 0.24;
        dummy.position.set(
          b.x + pl.dx * cR - pl.dz * sR,
          gy + pl.dy,
          b.z + pl.dx * sR + pl.dz * cR
        );
        dummy.rotation.set(0, bedRot + p * 1.4, 0);
        dummy.scale.set(pl.sx * jScale, pl.sy * jScale, pl.sz * jScale);
        dummy.updateMatrix();
        bushInst.setMatrixAt(bushIdx, dummy.matrix);
        cTmp.setHex(clampAlbedoHex(bushGreens[(i + p) % bushGreens.length]));
        bushInst.setColorAt(bushIdx, cTmp);
        bushIdx++;
      }

      const bedColor = palette[i % palette.length];
      const altColor = palette[(i + 2) % palette.length];
      for (let k = 0; k < bloomsPerBed; k++) {
        const ang = (k / bloomsPerBed) * Math.PI * 2 + rng() * 0.4;
        const rad = 0.045 + rng() * 0.055;
        dummy.position.set(
          b.x + Math.cos(ang) * rad,
          gy + 0.075 + rng() * 0.025,
          b.z + Math.sin(ang) * rad
        );
        dummy.scale.setScalar(0.85 + rng() * 0.45);
        dummy.updateMatrix();
        bloomInst.setMatrixAt(blIdx, dummy.matrix);
        cTmp.setHex(clampAlbedoHex(k % 2 === 0 ? bedColor : altColor));
        bloomInst.setColorAt(blIdx, cTmp);
        blIdx++;
      }
    });

    borderInst.instanceMatrix.needsUpdate = true;
    bushInst.instanceMatrix.needsUpdate = true;
    if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
    bloomInst.instanceMatrix.needsUpdate = true;
    if (bloomInst.instanceColor) bloomInst.instanceColor.needsUpdate = true;

    group.add(borderInst, bushInst, bloomInst);

    if (scene && planterGlbEntries.length > 0) {
      registerFloraGlbSwap({
        scene,
        proceduralMeshes: [bushInst, bloomInst],
        entries: planterGlbEntries,
      });
    }
  }

  scene.add(group);
  return group;
}

export function setParkFountainTimeOfDay(mode) {
  if (!parkFountainState) return;
  if (mode === "night") {
    parkFountainState.fLight.intensity = 1.65;
    parkFountainState.waterMat.color.setHex(0x164e63);
    parkFountainState.rippleMat.opacity = 0.65;
  } else if (mode === "dusk") {
    parkFountainState.fLight.intensity = 0.9;
    parkFountainState.waterMat.color.setHex(0x4b7494);
    parkFountainState.rippleMat.opacity = 0.6;
  } else {
    parkFountainState.fLight.intensity = 0;
    parkFountainState.waterMat.color.setHex(clampAlbedoHex(WORLD_PALETTE.nature.water));
    parkFountainState.rippleMat.opacity = 0.55;
  }
}

export function updateParkEnvironment(elapsed, options = {}) {
  windUniforms.uWindTime.value = elapsed;

  if (playgroundAnimState && options.animatePlayground !== false) {
    for (let i = 0; i < playgroundAnimState.swingPivots.length; i++) {
      const s = playgroundAnimState.swingPivots[i];
      s.pivot.rotation.x = Math.sin(elapsed * 2.1 + s.phase) * 0.24;
    }
    playgroundAnimState.spinnerGroup.rotation.y = elapsed * 0.48;
    playgroundAnimState.seesawPlankPivot.rotation.z = Math.sin(elapsed * 1.45) * 0.14;
  }

  if (parkFountainState && options.animateFountain !== false) {
    const { dropMesh, droplets, rippleRing, rippleMat, dummy } = parkFountainState;
    const rippleT = (elapsed * 0.72) % 1;
    const rScale = 0.55 + rippleT * 1.9;
    rippleRing.scale.set(rScale, rScale, 1);
    rippleMat.opacity = (1 - rippleT) * 0.52;

    for (let i = 0; i < droplets.length; i++) {
      const d = droplets[i];
      const life = (elapsed * 1.15 + d.phase) % 1;
      const arcY = 0.28 + 4 * d.height * life * (1 - life) - life * 0.21;
      const dist = life * d.radialSpeed;
      dummy.position.set(Math.cos(d.ang) * dist, Math.max(0.055, arcY), Math.sin(d.ang) * dist);
      const sc = Math.sin(life * Math.PI) * 1.15;
      dummy.scale.setScalar(Math.max(0.05, sc));
      dummy.updateMatrix();
      dropMesh.setMatrixAt(i, dummy.matrix);
    }
    dropMesh.instanceMatrix.needsUpdate = true;
  }
}

// --- COSTA RICAN NATIVE ARBORETUM (EL BOSQUE, PARQUE OKAYAMA & ALL NEIGHBORHOOD PARKS) ---
// 8 native species (Guanacaste, Roble de Sabana, Corteza Amarilla, Jacaranda, Poró, Higuerón, Palma Real, Ciprés) + 3D swaying grass tufts
export function populateCostaRicanTrees({
  scene,
  mapCenter,
  mapRadius,
  obstacleGrid,
  roadGrid,
  recoveredLotGrid = null,
  extractedTreeSpots = [],
  worldToNavGrid,
  getWalkableGroundY,
  isInAnyPark,
  isNearRoad,
  okayamaCenter = null,
}) {
  return buildCostaRicanArboretum({
    scene,
    mapCenter,
    mapRadius,
    obstacleGrid,
    roadGrid,
    recoveredLotGrid,
    extractedTreeSpots,
    worldToNavGrid,
    getWalkableGroundY,
    isInAnyPark,
    isNearRoad,
    okayamaCenter,
    fountainCenter: FOUNTAIN_CENTER,
    applyWindFn: applyFoliageWindShader,
  });
}
