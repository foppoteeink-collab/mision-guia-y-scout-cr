import * as THREE from "three";
import { CENTRAL_PARK_BOUNDS, NAV_RES } from "../config/constants.js";
import {
  createSeededRng,
  getBoulevardCenterX,
  isInCentralPark,
  isInMiniPlanche,
} from "./geometry.js";

// =========================================================================
// PHASE 3: PARKED CARS (PARK PERIMETER + HOUSE COCHERAS) & LIVE TRAFFIC
// =========================================================================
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

  if (parked.length === 0) {
    return { parkedVehiclesGroup: null, parkedCount: 0 };
  }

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

  const parkedVehiclesGroup = new THREE.Group();
  [
    makeInst(bodies, carPaintMat, true),
    makeInst(cabins, carPaintMat, true),
    makeInst(windows, glassMat, false),
    makeInst(wheels, wheelMat, false),
    makeInst(accents, accentMat, false),
  ].forEach((m) => {
    if (m) parkedVehiclesGroup.add(m);
  });
  if (scene) {
    scene.add(parkedVehiclesGroup);
  }

  return { parkedVehiclesGroup, parkedCount: parked.length };
}

export function createTrafficVehicleMesh(kind, colorHex) {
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
  const trafficVehicles = [];

  const busColors = [0x1d4ed8, 0xdc2626, 0x059669, 0xd97706];
  const motoBoxColors = [0xf97316, 0x16a34a, 0xef4444, 0xeab308];

  // Rich Costa Rican vehicle mix across the calm neighborhood fleet
  let vehicleIdx = 0;
  const crossRoster = ["moto", "taxi", "suv", "moto", "sedan", "pickup", "truck", "moto", "hatchback", "taxi"];

  lanes.forEach((lane) => {
    if (lane.totalLen < 6.0) return;
    const count = lane.isMain ? 4 : (lane.totalLen > 16.0 ? 3 : 2);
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

  if (scene) {
    scene.add(trafficGroup);
  }

  return { trafficGroup, trafficLanes, trafficVehicles };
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

export function updateTrafficVehicles(
  dt,
  { trafficVehicles = [], playerPos, nav, getWalkableGroundY: getWalkableGroundYOpt } = {}
) {
  if (trafficVehicles.length === 0) return;
  const getWalkableGroundY = getWalkableGroundYOpt || (nav && nav.getWalkableGroundY);

  for (let i = 0; i < trafficVehicles.length; i++) {
    const v = trafficVehicles[i];
    const pose = sampleLanePoint(v.lane, v.dist);
    const fwdX = Math.sin(pose.rotY);
    const fwdZ = Math.cos(pose.rotY);

    let targetSpeed = v.baseSpeed;

    // 1) Courtesy stop if the player is crossing directly in front of the vehicle
    if (playerPos) {
      const toPlayerX = playerPos.x - pose.x;
      const toPlayerZ = playerPos.z - pose.z;
      const pDist = Math.hypot(toPlayerX, toPlayerZ);
      if (pDist < 0.78) {
        const forwardDot = (toPlayerX * fwdX + toPlayerZ * fwdZ) / Math.max(0.001, pDist);
        if (forwardDot > 0.45) {
          targetSpeed = 0;
        }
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

export function populateStreetDetails({
  scene,
  nav,
  trafficLanes = [],
  mapCenter: mapCenterOpt,
  mapRadius: mapRadiusOpt,
  roadGrid: roadGridOpt,
  parkGrid: parkGridOpt,
  obstacleGrid: obstacleGridOpt,
  worldToNavGrid: worldToNavGridOpt,
  getWalkableGroundY: getWalkableGroundYOpt,
} = {}) {
  const navData = nav ? nav.getNavData() : {};
  const mapCenter = mapCenterOpt || navData.mapCenter;
  const mapRadius = typeof mapRadiusOpt === "number" ? mapRadiusOpt : navData.mapRadius;
  const roadGrid = roadGridOpt || navData.roadGrid;
  const parkGrid = parkGridOpt || navData.parkGrid;
  const obstacleGrid = obstacleGridOpt || navData.obstacleGrid;
  const worldToNavGrid = worldToNavGridOpt || nav.worldToNavGrid;
  const getWalkableGroundY = getWalkableGroundYOpt || nav.getWalkableGroundY;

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
    poles.push({ x: px, y: gy + poleH * 0.5, z: pz, sx: 0.036, sy: poleH, sz: 0.036, rotY: 0, color: isParkGlobe ? 0x1e293b : 0x64748b });
    if (isParkGlobe) {
      // Classic park globe lantern
      lampBulbs.push({ x: px, y: gy + poleH + 0.035, z: pz, sx: 0.085, sy: 0.085, sz: 0.085, rotY: 0, color: 0xfef3c7 });
      bulbHalos.push({ x: px, y: gy + poleH + 0.025, z: pz, size: 0.24 });
      lightPools.push({ x: px, y: gy + 0.012, z: pz, size: 1.05 });
    } else if (isTwinArm) {
      const cR = Math.cos(armRotY);
      const sR = Math.sin(armRotY);
      canopies.push({ x: px, y: gy + poleH, z: pz, sx: 0.34, sy: 0.026, sz: 0.028, rotY: armRotY, color: 0x94a3b8 });
      const b1x = px + 0.13 * cR;
      const b1z = pz - 0.13 * sR;
      const b2x = px - 0.13 * cR;
      const b2z = pz + 0.13 * sR;
      lampBulbs.push({ x: b1x, y: gy + poleH - 0.01, z: b1z, sx: 0.068, sy: 0.026, sz: 0.046, rotY: armRotY, color: 0xfef3c7 });
      lampBulbs.push({ x: b2x, y: gy + poleH - 0.01, z: b2z, sx: 0.068, sy: 0.026, sz: 0.046, rotY: armRotY, color: 0xfef3c7 });
      bulbHalos.push({ x: b1x, y: gy + poleH - 0.01, z: b1z, size: 0.22 });
      bulbHalos.push({ x: b2x, y: gy + poleH - 0.01, z: b2z, size: 0.22 });
      lightPools.push({ x: px, y: gy + 0.012, z: pz, size: 1.45 });
    } else {
      // Single-arm neighborhood streetlight leaning toward the asphalt street
      const cR = Math.cos(armRotY);
      const sR = Math.sin(armRotY);
      const armMidX = px + 0.075 * cR;
      const armMidZ = pz - 0.075 * sR;
      const tipX = px + 0.145 * cR;
      const tipZ = pz - 0.145 * sR;
      canopies.push({ x: armMidX, y: gy + poleH, z: armMidZ, sx: 0.20, sy: 0.024, sz: 0.026, rotY: armRotY, color: 0x94a3b8 });
      lampBulbs.push({ x: tipX, y: gy + poleH - 0.01, z: tipZ, sx: 0.064, sy: 0.024, sz: 0.042, rotY: armRotY, color: 0xfef3c7 });
      bulbHalos.push({ x: tipX, y: gy + poleH - 0.01, z: tipZ, size: 0.26 });
      lightPools.push({ x: tipX, y: getWalkableGroundY(tipX, tipZ) + 0.012, z: tipZ, size: 1.52 });
    }
  }

  const placedLampCoords = [];
  function canPlaceLamp(px, pz, minSep = 2.0) {
    if (Math.hypot(px - mapCenter.x, pz - mapCenter.z) > mapRadius * 0.99) return false;
    for (let i = 0; i < placedLampCoords.length; i++) {
      if (Math.hypot(px - placedLampCoords[i].x, pz - placedLampCoords[i].z) < minSep) return false;
    }
    return true;
  }

  // 2a) Calle 39 Boulevard twin-arm median lamps
  for (let wz = -14.0; wz <= 14.0; wz += 2.6) {
    const bx = getBoulevardCenterX(wz);
    if (!canPlaceLamp(bx, wz, 2.2)) continue;
    addStreetLampAt(bx, wz, 0.56, -0.23, true, false);
    placedLampCoords.push({ x: bx, z: wz });
  }

  // 2b) Neighborhood streetlamp posts along all discovered avenues & cross streets
  trafficLanes.forEach((lane) => {
    if (lane.isMain || lane.totalLen < 2.2) return;
    let sideToggle = 1;
    for (let d = 1.4; d < lane.totalLen - 1.4; d += 2.6) {
      const p = sampleLanePoint(lane, d);
      const cR = Math.cos(p.rotY);
      const sR = Math.sin(p.rotY);
      // Step laterally off asphalt onto sidewalk curb
      const side = sideToggle;
      sideToggle *= -1;
      let curbX = p.x + side * 0.30 * cR;
      let curbZ = p.z - side * 0.30 * sR;
      let ok = false;
      for (let off = 0.24; off <= 0.48; off += 0.06) {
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
        }
      }
      if (!ok || !canPlaceLamp(curbX, curbZ, 1.85)) continue;
      // Arm points back from curb toward the street center
      const armRot = Math.atan2(-(p.z - curbZ), p.x - curbX);
      addStreetLampAt(curbX, curbZ, 0.50, armRot, false, false);
      placedLampCoords.push({ x: curbX, z: curbZ });
    }
  });

  // 2b-extra) Cobertura fina de alumbrado en todas las calles (alineada a 0.23 rad)
  const scanHalf = mapRadius * 0.74;
  const cS = Math.cos(0.23);
  const sS = Math.sin(0.23);
  const perpDirs = [[cS, sS], [-cS, -sS], [-sS, cS], [sS, -cS]];
  for (let wx = mapCenter.x - scanHalf; wx <= mapCenter.x + scanHalf; wx += 0.55) {
    for (let wz = mapCenter.z - scanHalf; wz <= mapCenter.z + scanHalf; wz += 0.55) {
      if (isInCentralPark(wx, wz)) continue;
      const g = worldToNavGrid(wx, wz);
      if (g.gx < 1 || g.gx >= NAV_RES - 1 || g.gz < 1 || g.gz >= NAV_RES - 1) continue;
      const cIdx = g.gz * NAV_RES + g.gx;
      if (roadGrid[cIdx] !== 1 || obstacleGrid[cIdx] !== 0) continue;

      let curbPos = null;
      let backDir = null;
      for (let d = 0; d < perpDirs.length && !curbPos; d++) {
        const dx = perpDirs[d][0];
        const dz = perpDirs[d][1];
        for (const off of [0.18, 0.26, 0.34, 0.42]) {
          const tx = wx + dx * off;
          const tz = wz + dz * off;
          const ng = worldToNavGrid(tx, tz);
          if (ng.gx < 1 || ng.gx >= NAV_RES - 1 || ng.gz < 1 || ng.gz >= NAV_RES - 1) continue;
          const nIdx = ng.gz * NAV_RES + ng.gx;
          if (roadGrid[nIdx] === 0 && obstacleGrid[nIdx] === 0) {
            curbPos = { x: tx, z: tz };
            backDir = { x: -dx, z: -dz };
            break;
          }
          if (roadGrid[nIdx] === 0 && obstacleGrid[nIdx] === 1) {
            // Calle angosta donde la casa toca el cordón: colocar poste justo en la orilla
            curbPos = { x: wx + dx * Math.max(0.10, off - 0.08), z: wz + dz * Math.max(0.10, off - 0.08) };
            backDir = { x: -dx, z: -dz };
            break;
          }
        }
      }
      if (!curbPos || !canPlaceLamp(curbPos.x, curbPos.z, 1.85)) continue;
      const armRot = Math.atan2(-backDir.z, backDir.x);
      addStreetLampAt(curbPos.x, curbPos.z, 0.50, armRot, false, false);
      placedLampCoords.push({ x: curbPos.x, z: curbPos.z });
    }
  }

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
  const streetLampBulbMat = bulbMat;

  const streetDetailsGroup = new THREE.Group();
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
