import * as THREE from "three";
import { DEFAULT_GROUND_Y } from "../config/constants.js";
import { getBoulevardCenterX, isInCentralPark, createSeededRng } from "./geometry.js";
import { animateScoutAvatar } from "./avatarFactory.js";
import {
  scene, renderer, hemiLight, sunLight, rt, zoneWorldPositions, peerActors,
  findNearestWalkable, getWalkableGroundY, isWalkable,
} from "../state/runtime.js";
import { projectToScreen } from "../ui/markers.js";

// PHASE 4: DAY/DUSK/NIGHT CYCLE, STROLLING NEIGHBORS, FAUNA & LANDMARKS (extracted from app.js)
export const nightGlowLights = [];
export const neighborhoodWalkers = [];
export const parkFauna = [];

export function applyTimeOfDay(mode) {
  rt.timeOfDayMode = mode;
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
    if (rt.neighborhoodWindowGlassMat) {
      rt.neighborhoodWindowGlassMat.emissive.setHex(0xffb74d);
      rt.neighborhoodWindowGlassMat.emissiveIntensity = 0.72;
    }
    if (rt.streetLampBulbMat) rt.streetLampBulbMat.emissiveIntensity = 2.1;
    if (rt.streetLightHaloMat) rt.streetLightHaloMat.opacity = 0.42;
    if (rt.streetLightHaloMesh) rt.streetLightHaloMesh.visible = true;
    if (rt.streetLightBulbHaloMesh) rt.streetLightBulbHaloMesh.visible = true;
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
    if (rt.neighborhoodWindowGlassMat) {
      rt.neighborhoodWindowGlassMat.emissive.setHex(0xffc966);
      rt.neighborhoodWindowGlassMat.emissiveIntensity = 1.25;
    }
    if (rt.streetLampBulbMat) rt.streetLampBulbMat.emissiveIntensity = 3.4;
    if (rt.streetLightHaloMat) rt.streetLightHaloMat.opacity = 0.78;
    if (rt.streetLightHaloMesh) rt.streetLightHaloMesh.visible = true;
    if (rt.streetLightBulbHaloMesh) rt.streetLightBulbHaloMesh.visible = true;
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
    if (rt.neighborhoodWindowGlassMat) {
      rt.neighborhoodWindowGlassMat.emissive.setHex(0x000000);
      rt.neighborhoodWindowGlassMat.emissiveIntensity = 0;
    }
    if (rt.streetLampBulbMat) rt.streetLampBulbMat.emissiveIntensity = 0.65;
    if (rt.streetLightHaloMat) rt.streetLightHaloMat.opacity = 0;
    if (rt.streetLightHaloMesh) rt.streetLightHaloMesh.visible = false;
    if (rt.streetLightBulbHaloMesh) rt.streetLightBulbHaloMesh.visible = false;
    nightGlowLights.forEach((l) => { l.intensity = 0; });
  }
  if (rt.valleHorizon) {
    rt.valleHorizon.setTimeOfDay(mode);
  }
}

export function createElBosqueLandmarks() {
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
  rt.scoutFlagCloth = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.15, 6, 2), flagMat);
  rt.scoutFlagCloth.position.set(0.125, 0.62, 0);
  flagGroup.add(rt.scoutFlagCloth);

  flagGroup.position.set(flagSpot.x, flagSpot.y, flagSpot.z);
  landmarkGroup.add(flagGroup);

  // 3) Golden-Bronze Cross on the real El Bosque Church roof
  if (rt.churchPeakPos) {
    const crossGroup = new THREE.Group();
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.32, metalness: 0.65 });
    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.34, 0.036), goldMat);
    vBar.position.y = 0.17;
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.036, 0.036), goldMat);
    hBar.position.y = 0.24;
    crossGroup.add(vBar, hBar);
    crossGroup.position.set(rt.churchPeakPos.x, rt.churchPeakPos.y, rt.churchPeakPos.z);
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

export function initNeighborhoodWalkers() {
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

export function updateNeighborhoodWalkers(dt, elapsed) {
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

export function initParkFauna() {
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

// Animate simulated group peers gently patrolling walkable park/street paths
export function updateSimulatedPeers(dt, elapsed) {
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
}
