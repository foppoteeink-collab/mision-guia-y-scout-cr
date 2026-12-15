import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import { createSeededRng, isInMiniPlanche, isOnBoulevard } from "./geometry.js";

export function createWallPlasterTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");

  // Warm near-white base so InstancedMesh instanceColor tints walls cleanly
  ctx.fillStyle = "#f4f3ef";
  ctx.fillRect(0, 0, 128, 128);

  // Subtle Costa Rican stucco / repello plaster grain
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const n = ((x * 37 + y * 91) ^ (x * 13)) & 15;
      if (n < 4) {
        ctx.fillStyle = "rgba(0,0,0,0.03)";
        ctx.fillRect(x, y, 2, 2);
      } else if (n > 13) {
        ctx.fillStyle = "rgba(255,255,255,0.04)";
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  // Subtle shadow band right below the roof eaves (top 8%)
  const topGrad = ctx.createLinearGradient(0, 0, 0, 12);
  topGrad.addColorStop(0, "rgba(20, 20, 25, 0.16)");
  topGrad.addColorStop(1, "rgba(20, 20, 25, 0)");
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, 128, 12);

  // Concrete bottom plinth (zócalo) along bottom 16% of wall
  ctx.fillStyle = "#d5d3cd";
  ctx.fillRect(0, 108, 128, 20);
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  ctx.fillRect(0, 107, 128, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createRoofCorrugatedTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#eeeeee";
  ctx.fillRect(0, 0, 128, 128);

  // Corrugated zinc / tile ribs running down the roof slope
  for (let x = 0; x < 128; x += 8) {
    ctx.fillStyle = "rgba(0,0,0,0.13)";
    ctx.fillRect(x, 0, 2, 128);
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    ctx.fillRect(x + 2, 0, 2, 128);
  }
  // Subtle horizontal sheet/tile overlap lines
  for (let y = 0; y < 128; y += 24) {
    ctx.fillStyle = "rgba(0,0,0,0.08)";
    ctx.fillRect(0, y, 128, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

export function createGarageDoorTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");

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

export function createGableRoofGeometry() {
  const hw = 0.535;
  const hd = 0.535;
  const positions = [];
  const uvs = [];
  const pushTri = (a, b, c, ua, ub, uc) => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
  };
  const pushQuad = (a, b, c, d) => {
    pushTri(a, b, c, [0, 0], [1, 0], [1, 1]);
    pushTri(a, c, d, [0, 0], [1, 1], [0, 1]);
  };

  // Front slope (+Z)
  pushQuad([-hw, 0, hd], [hw, 0, hd], [hw, 1, 0], [-hw, 1, 0]);
  // Back slope (-Z)
  pushQuad([hw, 0, -hd], [-hw, 0, -hd], [-hw, 1, 0], [hw, 1, 0]);
  // Right gable (+X)
  pushTri([hw, 0, hd], [hw, 0, -hd], [hw, 1, 0], [0, 0], [1, 0], [0.5, 1]);
  // Left gable (-X)
  pushTri([-hw, 0, -hd], [-hw, 0, hd], [-hw, 1, 0], [0, 0], [1, 0], [0.5, 1]);
  // Bottom cap (-Y)
  pushQuad([-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export function createShedRoofGeometry() {
  const hw = 0.535;
  const hd = 0.535;
  const fH = 0.24;
  const bH = 1.0;
  const positions = [];
  const uvs = [];
  const pushTri = (a, b, c, ua, ub, uc) => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
  };
  const pushQuad = (a, b, c, d) => {
    pushTri(a, b, c, [0, 0], [1, 0], [1, 1]);
    pushTri(a, c, d, [0, 0], [1, 1], [0, 1]);
  };

  // Sloped top facing street (+Z is lower, -Z is higher)
  pushQuad([-hw, fH, hd], [hw, fH, hd], [hw, bH, -hd], [-hw, bH, -hd]);
  // Front fascia (+Z)
  pushQuad([-hw, 0, hd], [hw, 0, hd], [hw, fH, hd], [-hw, fH, hd]);
  // Back fascia (-Z)
  pushQuad([hw, 0, -hd], [-hw, 0, -hd], [-hw, bH, -hd], [hw, bH, -hd]);
  // Right side (+X)
  pushQuad([hw, 0, hd], [hw, 0, -hd], [hw, bH, -hd], [hw, fH, hd]);
  // Left side (-X)
  pushQuad([-hw, 0, -hd], [-hw, 0, hd], [-hw, fH, hd], [-hw, bH, -hd]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export function createHipRoofGeometry() {
  const hw = 0.535;
  const hd = 0.535;
  const rw = 0.24;
  const positions = [];
  const uvs = [];
  const pushTri = (a, b, c, ua, ub, uc) => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
  };
  const pushQuad = (a, b, c, d) => {
    pushTri(a, b, c, [0, 0], [1, 0], [1, 1]);
    pushTri(a, c, d, [0, 0], [1, 1], [0, 1]);
  };

  // Front trapezoid (+Z)
  pushQuad([-hw, 0, hd], [hw, 0, hd], [rw, 1, 0], [-rw, 1, 0]);
  // Back trapezoid (-Z)
  pushQuad([hw, 0, -hd], [-hw, 0, -hd], [-rw, 1, 0], [rw, 1, 0]);
  // Right triangle (+X)
  pushTri([hw, 0, hd], [hw, 0, -hd], [rw, 1, 0], [0, 0], [1, 0], [0.5, 1]);
  // Left triangle (-X)
  pushTri([-hw, 0, -hd], [-hw, 0, hd], [-rw, 1, 0], [0, 0], [1, 0], [0.5, 1]);
  // Bottom cap (-Y)
  pushQuad([-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export function populateNeighborhoodBuildings({
  scene,
  nav,
  zones = [],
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
} = {}) {
  const navData = nav ? nav.getNavData() : {};
  const mapCenter = mapCenterOpt || navData.mapCenter;
  const mapSize = mapSizeOpt || navData.mapSize;
  const mapRadius = typeof mapRadiusOpt === "number" ? mapRadiusOpt : navData.mapRadius;
  const obstacleGrid = obstacleGridOpt || navData.obstacleGrid;
  const roadGrid = roadGridOpt || navData.roadGrid;
  const parkGrid = parkGridOpt || navData.parkGrid;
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
  const maxR = mapRadius * 0.87;

  // Snapshot original terrain obstacles so adjacent houses don't block each other during placement
  const origObstacles = new Uint8Array(obstacleGrid);

  function gridToWorld(u, v) {
    return {
      x: mapCenter.x + u * cosA - v * sinA,
      z: mapCenter.z + u * sinA + v * cosA,
    };
  }

  function isPointFreeForExpand(px, pz) {
    if (Math.hypot(px - mapCenter.x, pz - mapCenter.z) > maxR) return false;
    if (isInAnyPark(px, pz) || isOnBoulevard(px, pz, 0.96) || isInMiniPlanche(px, pz, 0.35)) return false;
    if (isNearRoad(px, pz, 0.075)) return false;
    const { gx, gz } = worldToNavGrid(px, pz);
    if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) return false;
    const idx = gz * NAV_RES + gx;
    return origObstacles[idx] === 0 && parkGrid[idx] === 0 && roadGrid[idx] === 0;
  }

  function isRotatedLotClear(wx, wz, halfW, halfD, roadMargin = 0.065) {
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

    for (const d of dirs) {
      let hitDist = 99;
      for (let dist = 0.22; dist <= 2.6; dist += 0.12) {
        const lu = d.du * dist;
        const lv = d.dv * dist;
        const px = wx + lu * cosA - lv * sinA;
        const pz = wz + lu * sinA + lv * cosA;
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

  function measureEdgeStretch(wx, wz, dirU, dirV, startDist, maxExtra = 0.38) {
    let extra = 0;
    const inc = 0.04;
    while (extra + inc <= maxExtra) {
      const dist = startDist + extra + inc;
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

  // Pass 1: Collect valid candidate grid cells aligned to El Bosque streets
  const validCells = new Map();
  const spanCount = Math.ceil((maxR * 1.15) / step);

  for (let iu = -spanCount; iu <= spanCount; iu++) {
    for (let iv = -spanCount; iv <= spanCount; iv++) {
      const { x: wx, z: wz } = gridToWorld(iu * step, iv * step);
      if (Math.hypot(wx - mapCenter.x, wz - mapCenter.z) > maxR) continue;
      if (isInAnyPark(wx, wz) || isOnBoulevard(wx, wz, 0.94) || isInMiniPlanche(wx, wz, 0.35)) continue;
      if (isNearZoneKeepout(wx, wz, 0.56)) continue;
      if (!isRotatedLotClear(wx, wz, 0.18, 0.18, 0.065)) continue;

      const facing = detectStreetFacing(wx, wz);
      validCells.set(`${iu},${iv}`, { iu, iv, x: wx, z: wz, facing, claimed: false });
    }
  }

  // Pass 2 (Option A1): Merge adjacent cells into varied lot sizes (2x2, 2x1, 1x2, 1x1)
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

    if (
      mergeRoll < 0.075 &&
      cR && !cR.claimed &&
      cD && !cD.claimed &&
      cRD && !cRD.claimed
    ) {
      spanU = 2;
      spanV = 2;
    } else if (mergeRoll < 0.24 && cR && !cR.claimed && cR.facing.frontDir === cell.facing.frontDir) {
      spanU = 2;
      spanV = 1;
    } else if (mergeRoll < 0.38 && cD && !cD.claimed && cD.facing.frontDir === cell.facing.frontDir) {
      spanU = 1;
      spanV = 2;
    }

    // Claim cells belonging to this lot
    const cellsInLot = [];
    for (let du = 0; du < spanU; du++) {
      for (let dv = 0; dv < spanV; dv++) {
        const c = validCells.get(`${iu + du},${iv + dv}`);
        if (c) {
          c.claimed = true;
          cellsInLot.push(c);
        }
      }
    }

    // Center of merged lot
    const centerU = (iu + (spanU - 1) * 0.5) * step;
    const centerV = (iv + (spanV - 1) * 0.5) * step;
    const { x: wx, z: wz } = gridToWorld(centerU, centerV);
    const facing = detectStreetFacing(wx, wz);
    const nearStreet = facing.distToRoad < 0.95;
    const isMerged = spanU > 1 || spanV > 1;
    const isBigBlock = spanU === 2 && spanV === 2;

    // Assign one of 6 distinct Costa Rican archetypes (calibrated to real El Bosque satellite photo:
    // predominantly 1-2 story pitched-roof houses, very few tall apartment blocks!)
    const roll = rng();
    let type = "casa_clasica";
    let shopKind = null;
    if ((isBigBlock && roll > 0.55) || (isMerged && nearStreet && roll > 0.92)) {
      type = "apartamentos";
    } else if ((facing.isCorner && roll > 0.35) || (nearStreet && roll > 0.86)) {
      type = "comercio";
      const sRoll = rng();
      if (sRoll < 0.34) shopKind = "pulperia";
      else if (sRoll < 0.62) shopKind = "soda";
      else if (sRoll < 0.82) shopKind = "panaderia";
      else shopKind = "floristeria";
    } else if (nearStreet && roll < 0.27) {
      type = "casa_jardin";
    } else if (nearStreet && roll < 0.44) {
      type = "casa_cochera";
    } else if (roll > 0.72) {
      type = "casa_dos_pisos";
    } else if (!nearStreet && roll < 0.24) {
      type = "casa_jardin";
    } else {
      type = "casa_clasica";
    }

    // Base lot footprint in (U, V) space (slight 0.015 overlap seals wall-to-wall seams)
    const lotW_U = spanU * step + 0.015;
    const lotD_V = spanV * step + 0.015;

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

    // Keep house & storefront foundations flush with raised gray sidewalks (never sunken behind curbs!)
    const baseY = Math.max(getWalkableGroundY(wx, wz), 1.135);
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

  // Pass 3: Stretch outer-edge lots flush to sidewalks/curbs so no dead border strips remain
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

    const extPosU = freePosU ? measureEdgeStretch(b.x, b.z, 1, 0, b.lotU * 0.5, 0.36) : 0;
    const extNegU = freeNegU ? measureEdgeStretch(b.x, b.z, -1, 0, b.lotU * 0.5, 0.36) : 0;
    const extPosV = freePosV ? measureEdgeStretch(b.x, b.z, 0, 1, b.lotV * 0.5, 0.36) : 0;
    const extNegV = freeNegV ? measureEdgeStretch(b.x, b.z, 0, -1, b.lotV * 0.5, 0.36) : 0;

    const shiftU = (extPosU - extNegU) * 0.5;
    const shiftV = (extPosV - extNegV) * 0.5;
    b.x += shiftU * cosA - shiftV * sinA;
    b.z += shiftU * sinA + shiftV * cosA;
    b.lotU += extPosU + extNegU;
    b.lotV += extPosV + extNegV;

    // Oriented local width (along street) & depth (front-to-back toward street +Z)
    b.fw = b.facing.axisU ? b.lotV : b.lotU;
    b.fd = b.facing.axisU ? b.lotU : b.lotV;

    stampRotatedBuilding(b.x, b.z, b.lotU * 0.48, b.lotV * 0.48);
  });

  // Pass 4 (Option A1): Fill leftover interior/corner gaps with walled patios, tapias & pocket green lots
  for (let iu = -spanCount; iu <= spanCount; iu++) {
    for (let iv = -spanCount; iv <= spanCount; iv++) {
      if (occupiedSlots.has(`${iu},${iv}`)) continue;
      // Only fill gaps that touch at least one existing building
      const hasNeighbor =
        occupiedSlots.has(`${iu + 1},${iv}`) ||
        occupiedSlots.has(`${iu - 1},${iv}`) ||
        occupiedSlots.has(`${iu},${iv + 1}`) ||
        occupiedSlots.has(`${iu},${iv - 1}`);
      if (!hasNeighbor) continue;

      const { x: wx, z: wz } = gridToWorld(iu * step, iv * step);
      if (Math.hypot(wx - mapCenter.x, wz - mapCenter.z) > maxR) continue;
      if (isInAnyPark(wx, wz) || isOnBoulevard(wx, wz, 0.94) || isInMiniPlanche(wx, wz, 0.35)) continue;
      if (isNearZoneKeepout(wx, wz, 0.56)) continue;

      const { gx, gz } = worldToNavGrid(wx, wz);
      if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) continue;
      const idx = gz * NAV_RES + gx;
      if (origObstacles[idx] === 1 || parkGrid[idx] === 1 || roadGrid[idx] === 1) continue;
      if (isNearRoad(wx, wz, 0.08)) continue;

      const baseY = Math.max(getWalkableGroundY(wx, wz), 1.13);
      gapPatios.push({
        x: wx,
        y: baseY,
        z: wz,
        w: step * 0.98,
        d: step * 0.98,
        rotY: -STREET_ANGLE,
        isGreen: rng() < 0.62,
        hasTree: rng() < 0.55,
        seed: rng(),
      });
    }
  }

  if (buildings.length === 0) {
    return {
      neighborhoodGroup: null,
      neighborhoodBuildings: [],
      neighborhoodWindowGlassMat: null,
    };
  }

  // Color palettes calibrated to real El Bosque (San Francisco de Dos Ríos) — varied Costa Rican facades!
  const houseWalls = [
    0xf6efe4, // warm cream
    0xf5e5b8, // pastel yellow
    0xf0d5c0, // soft peach terracotta
    0xdbe9f2, // sky pastel blue
    0xd8e9d9, // mint sage
    0xebd9c0, // warm sand
    0xf4e0d8, // dusty rose cream
    0xf8f3eb, // bright stucco white
    0xe6e1ee, // soft lavender gray
    0xf2e4c9, // butter beige
  ];
  const twoStoryWalls = [0xefe8dd, 0xf3e4c6, 0xdde8f0, 0xf1d9cc, 0xdce9df, 0xebe4d8];
  const twoStoryUpperWalls = [0xf8f4ec, 0xf4e8d2, 0xe8eff5, 0xf5e5db, 0xe6efe8];
  const aptWalls = [0xeee8df, 0xe4e9ef, 0xf0e5d6, 0xe4ede8];
  // Authentic El Bosque roofscape: terracotta/red-orange clay, rust-red, weathered light zinc, cacao brown & green zinc
  const roofPalette = [0xc45638, 0xb8482f, 0xd06542, 0x9b302a, 0xcbd1d7, 0xb7c0c8, 0x7c5338, 0x2f6b4f, 0xb97a3d];
  const flatRoofColors = [0x9ca3ab, 0x8e8982, 0x858e96];
  const tapiaColors = [0xe8e2d6, 0xddd6c7, 0xece7dc];
  const shrubColors = [0x2e7d32, 0x3b8c42, 0x43a047, 0x2a6f3d];
  const flowerColors = [0xe11d48, 0xf59e0b, 0xec4899, 0xf97316, 0xa855f7];
  const doorColors = [0x6b3e26, 0x5c3317, 0x2b4c6f, 0x7c2d12, 0x2f5a44, 0x475569, 0x8a4b2a];
  const windowGlassColors = [0x1e3a5f, 0x234569, 0x274c72, 0x1b3454];
  const windowFrameColors = [0xf8fafc, 0xf1f5f9, 0x334155, 0x57534e, 0x78350f];
  const garageColors = [0xe2e8f0, 0xcbd5e1, 0xd9d2c5, 0x94a3b8, 0x64748b];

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
  // Phase 2: 3D instanced doors, framed windows, garage doors & storefronts (Option C1 Hybrid)
  const windowFrames = [];    // { x, y, z, sx, sy, sz, rotY, color }
  const windowGlass = [];     // { x, y, z, sx, sy, sz, rotY, color }
  const doorBoxes = [];       // { x, y, z, sx, sy, sz, rotY, color }
  const garageDoorBoxes = []; // { x, y, z, sx, sy, sz, rotY, color }

  // Helper to convert local (lx, lz) in building's street-facing space into world (wx, wz)
  function localToWorld(b, lx, lz) {
    const c = Math.cos(b.facingRotY);
    const s = Math.sin(b.facingRotY);
    return {
      x: b.x + lx * c + lz * s,
      z: b.z - lx * s + lz * c,
    };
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

  // Push a 3D framed window flush on a facade (localZ is the outer wall face; dirSign = +1 front, -1 back)
  function pushWindow(b, lx, ly, localZ, w, h, dirSign = 1, frameColor = 0xf8fafc, glassColor = 0x1e3a5f) {
    const fPos = localToWorld(b, lx, localZ + dirSign * 0.008);
    const gPos = localToWorld(b, lx, localZ + dirSign * 0.013);
    windowFrames.push({ x: fPos.x, y: ly, z: fPos.z, sx: w + 0.018, sy: h + 0.018, sz: 0.014, rotY: b.facingRotY, color: frameColor });
    windowGlass.push({ x: gPos.x, y: ly, z: gPos.z, sx: w, sy: h, sz: 0.010, rotY: b.facingRotY, color: glassColor });
  }

  // Push a 3D framed window on a side wall (localX is side wall face; sideSign = +1 right, -1 left)
  function pushSideWindow(b, localX, ly, lz, w, h, sideSign = 1, frameColor = 0xf8fafc, glassColor = 0x1e3a5f) {
    const fPos = localToWorld(b, localX + sideSign * 0.008, lz);
    const gPos = localToWorld(b, localX + sideSign * 0.013, lz);
    const rot = b.facingRotY + Math.PI * 0.5;
    windowFrames.push({ x: fPos.x, y: ly, z: fPos.z, sx: w + 0.016, sy: h + 0.016, sz: 0.014, rotY: rot, color: frameColor });
    windowGlass.push({ x: gPos.x, y: ly, z: gPos.z, sx: w, sy: h, sz: 0.010, rotY: rot, color: glassColor });
  }

  // Push a 3D entry door with clean frame & optional small entry awning (tejadillo)
  function pushDoor(b, lx, baseY, localZ, w, h, doorColor = 0x6b3e26, frameColor = 0xf1f5f9, withCanopy = false, canopyColor = 0x7c5338) {
    const fPos = localToWorld(b, lx, localZ + 0.007);
    const dPos = localToWorld(b, lx, localZ + 0.012);
    windowFrames.push({ x: fPos.x, y: baseY + h * 0.5, z: fPos.z, sx: w + 0.016, sy: h + 0.010, sz: 0.014, rotY: b.facingRotY, color: frameColor });
    doorBoxes.push({ x: dPos.x, y: baseY + h * 0.5, z: dPos.z, sx: w, sy: h, sz: 0.012, rotY: b.facingRotY, color: doorColor });
    if (withCanopy) {
      const cPos = localToWorld(b, lx, localZ + 0.032);
      trimBoxes.push({ x: cPos.x, y: baseY + h + 0.018, z: cPos.z, sx: w + 0.055, sy: 0.018, sz: 0.058, rotY: b.facingRotY, color: canopyColor });
    }
  }

  // Push a corrugated metallic garage door (portón de cochera)
  function pushGarageDoor(b, lx, baseY, localZ, w, h, color = 0xe2e8f0) {
    const gPos = localToWorld(b, lx, localZ + 0.010);
    garageDoorBoxes.push({ x: gPos.x, y: baseY + h * 0.5, z: gPos.z, sx: w, sy: h, sz: 0.016, rotY: b.facingRotY, color });
  }

  buildings.forEach((b) => {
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

    if (b.type === "casa_clasica") {
      // 1-story Costa Rican house with pitched/sloped/hip roof + door & framed windows
      wallBoxes.push({ x: b.x, y: b.y + b.h * 0.5, z: b.z, sx: b.fw, sy: b.h, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      const roofH = b.roofStyle === "shed" ? 0.11 + b.seed * 0.04 : 0.13 + b.seed * 0.05;
      pushRoof(b, b.x, b.z, b.y + b.h, b.fw, b.fd, roofH, b.roofStyle, roofColor);

      const frontZ = b.fd * 0.5;
      const doorH = Math.min(0.145, b.h * 0.54);
      const winY = b.y + b.h * 0.54;
      const isWideWin = b.seed2 > 0.48;
      const winH = isWideWin ? Math.min(0.082, b.h * 0.30) : Math.min(0.105, b.h * 0.38);
      const hasCanopy = b.seed > 0.52;

      if (b.fw > 0.72) {
        // Wide merged classic house: centered door (some double-width) + 2 varied flanking windows
        pushDoor(b, 0, b.y, frontZ, b.seed2 > 0.65 ? 0.11 : 0.082, doorH, doorColor, frameColor, hasCanopy, roofColor);
        pushWindow(b, -b.fw * 0.28, winY, frontZ, isWideWin ? 0.15 : 0.10, winH, 1, frameColor, glassColor);
        pushWindow(b, b.fw * 0.28, winY, frontZ, isWideWin ? 0.15 : 0.10, winH, 1, frameColor, glassColor);
      } else {
        // Standard house: offset door + either 1 wide horizontal window or 2 slim vertical windows
        const doorSide = b.seed > 0.5 ? -1 : 1;
        pushDoor(b, doorSide * b.fw * 0.24, b.y, frontZ, 0.072, doorH, doorColor, frameColor, hasCanopy, roofColor);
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
    } else if (b.type === "casa_jardin") {
      // Set back from street with front lawn, low tapia/verja, walkway, door, windows & garden shrubs/flowers
      const gardenDepth = Math.min(b.fd * 0.34, 0.22);
      const houseDepth = Math.max(0.24, b.fd - gardenDepth);
      const houseOffZ = -gardenDepth * 0.5;
      const gardenOffZ = b.fd * 0.5 - gardenDepth * 0.5;
      const hPos = localToWorld(b, 0, houseOffZ);
      const gPos = localToWorld(b, 0, gardenOffZ);

      // House body + pitched roof
      wallBoxes.push({ x: hPos.x, y: b.y + b.h * 0.5, z: hPos.z, sx: b.fw, sy: b.h, sz: houseDepth, rotY: b.facingRotY, color: wallColor });
      pushRoof(b, hPos.x, hPos.z, b.y + b.h, b.fw, houseDepth, 0.12 + b.seed * 0.04, b.roofStyle, roofColor);

      // Centered front door (aligned to stone walkway!) + symmetric left & right windows
      const frontWallZ = houseOffZ + houseDepth * 0.5;
      const doorH = Math.min(0.14, b.h * 0.54);
      const winY = b.y + b.h * 0.54;
      const winH = Math.min(0.09, b.h * 0.34);
      pushDoor(b, 0, b.y, frontWallZ, 0.074, doorH, doorColor, frameColor);
      if (b.fw > 0.42) {
        const winW = Math.min(0.115, b.fw * 0.22);
        pushWindow(b, -b.fw * 0.29, winY, frontWallZ, winW, winH, 1, frameColor, glassColor);
        pushWindow(b, b.fw * 0.29, winY, frontWallZ, winW, winH, 1, frameColor, glassColor);
      }

      // Front grass lawn pad
      groundPads.push({ x: gPos.x, y: b.y + 0.012, z: gPos.z, sx: b.fw * 0.98, sy: 0.024, sz: gardenDepth, rotY: b.facingRotY, color: 0x4b9b47 });
      // Stone walkway from street gate to front door
      groundPads.push({ x: gPos.x, y: b.y + 0.018, z: gPos.z, sx: Math.min(0.11, b.fw * 0.22), sy: 0.026, sz: gardenDepth * 0.96, rotY: b.facingRotY, color: 0xd6d3cd });

      // Low front perimeter tapia/verja (left & right of pedestrian gate)
      const wallZ = b.fd * 0.5 - 0.02;
      const segW = b.fw * 0.34;
      const lWall = localToWorld(b, -b.fw * 0.5 + segW * 0.5, wallZ);
      const rWall = localToWorld(b, b.fw * 0.5 - segW * 0.5, wallZ);
      trimBoxes.push({ x: lWall.x, y: b.y + 0.05, z: lWall.z, sx: segW, sy: 0.10, sz: 0.032, rotY: b.facingRotY, color: tapiaColor });
      trimBoxes.push({ x: rWall.x, y: b.y + 0.05, z: rWall.z, sx: segW, sy: 0.10, sz: 0.032, rotY: b.facingRotY, color: tapiaColor });

      // Front garden shrubs, flowers & occasional small ornamental yard tree on wider lots
      const shL = localToWorld(b, -b.fw * 0.31, gardenOffZ);
      const shR = localToWorld(b, b.fw * 0.31, gardenOffZ);
      const isWideYard = b.fw > 0.68;
      foliageSpheres.push({
        x: shL.x,
        y: b.y + (isWideYard ? 0.11 : 0.065),
        z: shL.z,
        sx: isWideYard ? 0.145 : 0.095,
        sy: isWideYard ? 0.155 : 0.085,
        sz: isWideYard ? 0.145 : 0.095,
        rotY: 0,
        color: shrubColors[Math.floor(b.seed * shrubColors.length)],
      });
      foliageSpheres.push({
        x: shR.x,
        y: b.y + 0.06,
        z: shR.z,
        sx: 0.09,
        sy: 0.075,
        sz: 0.09,
        rotY: 0,
        color: b.seed2 > 0.40 ? flowerColors[Math.floor(b.seed2 * flowerColors.length)] : shrubColors[0],
      });
    } else if (b.type === "casa_cochera") {
      // House with covered front carport / cochera, metallic garage door, entry door & window
      const carDepth = Math.min(b.fd * 0.38, 0.24);
      const houseDepth = Math.max(0.24, b.fd - carDepth);
      const houseOffZ = -carDepth * 0.5;
      const carOffZ = b.fd * 0.5 - carDepth * 0.5;
      const hPos = localToWorld(b, 0, houseOffZ);
      const cPos = localToWorld(b, 0, carOffZ);
      b.carportPos = { x: cPos.x, y: b.y + 0.02, z: cPos.z, w: b.fw * 0.62, d: carDepth };

      // Main house body + roof
      wallBoxes.push({ x: hPos.x, y: b.y + b.h * 0.5, z: hPos.z, sx: b.fw, sy: b.h, sz: houseDepth, rotY: b.facingRotY, color: wallColor });
      pushRoof(b, hPos.x, hPos.z, b.y + b.h, b.fw, houseDepth, 0.12, b.roofStyle, roofColor);

      // Concrete driveway slab
      groundPads.push({ x: cPos.x, y: b.y + 0.014, z: cPos.z, sx: b.fw * 0.96, sy: 0.026, sz: carDepth, rotY: b.facingRotY, color: 0xcbd0d6 });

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
      pushDoor(b, -cpSign * b.fw * 0.34, b.y, frontWallZ, 0.068, Math.min(0.14, b.h * 0.54), doorColor, frameColor);
    } else if (b.type === "casa_dos_pisos") {
      // 2-story house with stepped/recessed upper floor, balcony & windows on both levels
      const h1 = b.h * 0.52;
      const h2 = b.h * 0.48;
      // Ground floor
      wallBoxes.push({ x: b.x, y: b.y + h1 * 0.5, z: b.z, sx: b.fw, sy: h1, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      // Floor slab molding between 1st and 2nd level
      trimBoxes.push({ x: b.x, y: b.y + h1 + 0.012, z: b.z, sx: b.fw * 1.03, sy: 0.026, sz: b.fd * 1.03, rotY: b.facingRotY, color: 0xd6cfc2 });

      // Ground floor door & windows
      const frontZ = b.fd * 0.5;
      const doorH = Math.min(0.14, h1 * 0.56);
      const winY1 = b.y + h1 * 0.54;
      const winH1 = Math.min(0.088, h1 * 0.36);
      pushDoor(b, -b.fw * 0.22, b.y, frontZ, 0.072, doorH, doorColor, frameColor);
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

      // Front balcony railing along the exposed 1st-floor terrace
      const railPos = localToWorld(b, 0, b.fd * 0.5 - 0.025);
      trimBoxes.push({ x: railPos.x, y: b.y + h1 + 0.055, z: railPos.z, sx: b.fw * 0.94, sy: 0.07, sz: 0.022, rotY: b.facingRotY, color: 0x475569 });
    } else if (b.type === "comercio") {
      // Pulpería / Soda / Panadería / Floristería with signboard, colorful awning, display window & door
      wallBoxes.push({ x: b.x, y: b.y + b.h * 0.5, z: b.z, sx: b.fw, sy: b.h, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      flatSlabs.push({ x: b.x, y: b.y + b.h + 0.018, z: b.z, sx: b.fw * 1.03, sy: 0.036, sz: b.fd * 1.03, rotY: b.facingRotY, color: flatRoofColors[0] });

      const signColor =
        b.shopKind === "pulperia"
          ? 0xdc2626
          : b.shopKind === "soda"
            ? 0xd97706
            : b.shopKind === "panaderia"
              ? 0x9a3412
              : 0x059669;
      const signPos = localToWorld(b, 0, b.fd * 0.5 - 0.015);
      trimBoxes.push({ x: signPos.x, y: b.y + b.h + 0.065, z: signPos.z, sx: b.fw * 1.01, sy: 0.09, sz: 0.038, rotY: b.facingRotY, color: signColor });

      // Front storefront awning facing the street
      const awningColor =
        b.shopKind === "pulperia"
          ? b.seed > 0.5
            ? 0x2563eb
            : 0xdc2626
          : b.shopKind === "soda"
            ? 0xea580c
            : b.shopKind === "panaderia"
              ? 0xb45309
              : 0xdb2777;
      const awPos = localToWorld(b, 0, b.fd * 0.5 + 0.055);
      awningBoxes.push({ x: awPos.x, y: b.y + b.h * 0.66, z: awPos.z, sx: b.fw * 0.98, sy: 0.045, sz: 0.13, rotY: b.facingRotY, color: awningColor });

      // Wide storefront display window + shop entrance door under the awning
      const frontZ = b.fd * 0.5;
      pushDoor(b, -b.fw * 0.28, b.y, frontZ, 0.082, Math.min(0.16, b.h * 0.52), 0x334155, 0xf8fafc);
      pushWindow(b, b.fw * 0.14, b.y + b.h * 0.34, frontZ, b.fw * 0.46, b.h * 0.36, 1, 0xf8fafc, 0x1e4068);

      // Corner shops also get side storefront windows facing the intersecting street
      if (b.facing.isCorner && b.fd > 0.34) {
        pushSideWindow(b, b.fw * 0.5, b.y + b.h * 0.38, 0, b.fd * 0.44, b.h * 0.34, 1, 0xf8fafc, 0x1e4068);
        pushSideWindow(b, -b.fw * 0.5, b.y + b.h * 0.38, 0, b.fd * 0.44, b.h * 0.34, -1, 0xf8fafc, 0x1e4068);
      }

      // Floristería gets vibrant front flower planters
      if (b.shopKind === "floristeria") {
        const fl1 = localToWorld(b, -b.fw * 0.3, b.fd * 0.5 + 0.04);
        const fl2 = localToWorld(b, b.fw * 0.3, b.fd * 0.5 + 0.04);
        foliageSpheres.push({ x: fl1.x, y: b.y + 0.05, z: fl1.z, sx: 0.08, sy: 0.07, sz: 0.08, rotY: 0, color: 0xe11d48 });
        foliageSpheres.push({ x: fl2.x, y: b.y + 0.05, z: fl2.z, sx: 0.08, sy: 0.07, sz: 0.08, rotY: 0, color: 0xf59e0b });
      }
    } else if (b.type === "apartamentos") {
      // 2-3 story apartment building with floor bands, parapet, rooftop box & ordered window grid
      wallBoxes.push({ x: b.x, y: b.y + b.h * 0.5, z: b.z, sx: b.fw, sy: b.h, sz: b.fd, rotY: b.facingRotY, color: wallColor });
      const flatColor = flatRoofColors[Math.floor(b.seed2 * flatRoofColors.length)];
      flatSlabs.push({ x: b.x, y: b.y + b.h + 0.015, z: b.z, sx: b.fw * 0.98, sy: 0.03, sz: b.fd * 0.98, rotY: b.facingRotY, color: flatColor });

      // Raised parapet walls along front & back edges
      const pF = localToWorld(b, 0, b.fd * 0.5 - 0.02);
      const pB = localToWorld(b, 0, -b.fd * 0.5 + 0.02);
      trimBoxes.push({ x: pF.x, y: b.y + b.h + 0.045, z: pF.z, sx: b.fw, sy: 0.065, sz: 0.035, rotY: b.facingRotY, color: wallColor });
      trimBoxes.push({ x: pB.x, y: b.y + b.h + 0.045, z: pB.z, sx: b.fw, sy: 0.065, sz: 0.035, rotY: b.facingRotY, color: wallColor });

      // Horizontal floor slab bands (1/3 and 2/3 height)
      trimBoxes.push({ x: b.x, y: b.y + b.h * 0.34, z: b.z, sx: b.fw * 1.025, sy: 0.028, sz: b.fd * 1.025, rotY: b.facingRotY, color: 0xcbd5e1 });
      trimBoxes.push({ x: b.x, y: b.y + b.h * 0.68, z: b.z, sx: b.fw * 1.025, sy: 0.028, sz: b.fd * 1.025, rotY: b.facingRotY, color: 0xcbd5e1 });

      // Lobby entrance door + neat 3-floor window grid on front & back facades
      const frontZ = b.fd * 0.5;
      const backZ = -b.fd * 0.5;
      pushDoor(b, 0, b.y, frontZ, 0.11, Math.min(0.16, b.h * 0.24), 0x334155, 0xf8fafc);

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

      // Rooftop stairwell / water tank penthouse box
      const rtPos = localToWorld(b, (b.seed - 0.5) * b.fw * 0.35, -b.fd * 0.15);
      trimBoxes.push({ x: rtPos.x, y: b.y + b.h + 0.085, z: rtPos.z, sx: b.fw * 0.28, sy: 0.12, sz: b.fd * 0.28, rotY: b.facingRotY, color: 0xdbe2ea });
    }
  });

  // Add Option A1 gap-fill walled patios & pocket green lots
  gapPatios.forEach((p) => {
    groundPads.push({
      x: p.x,
      y: p.y + 0.012,
      z: p.z,
      sx: p.w,
      sy: 0.024,
      sz: p.d,
      rotY: p.rotY,
      color: p.isGreen ? 0x4f984b : 0xcfc9be,
    });
    // Low perimeter tapia on two edges to enclose backyard/patio cleanly
    const cR = Math.cos(p.rotY);
    const sR = Math.sin(p.rotY);
    const tColor = tapiaColors[Math.floor(p.seed * tapiaColors.length)];
    trimBoxes.push({
      x: p.x + (p.d * 0.46) * sR,
      y: p.y + 0.055,
      z: p.z + (p.d * 0.46) * cR,
      sx: p.w,
      sy: 0.11,
      sz: 0.032,
      rotY: p.rotY,
      color: tColor,
    });
    if (p.hasTree) {
      foliageSpheres.push({
        x: p.x,
        y: p.y + 0.14,
        z: p.z,
        sx: 0.18,
        sy: 0.17,
        sz: 0.18,
        rotY: 0,
        color: shrubColors[Math.floor(p.seed * shrubColors.length)],
      });
    }
  });

  // Helper to bake a list of transforms/colors into one InstancedMesh
  const mDummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  function buildInstanced(list, geo, mat, castShadow = true, receiveShadow = true) {
    if (list.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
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

  // Procedural Canvas textures (Option C1)
  const wallTex = createWallPlasterTexture();
  const roofTex = createRoofCorrugatedTexture();
  const garageTex = createGarageDoorTexture();

  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const gableGeo = createGableRoofGeometry();
  const shedGeo = createShedRoofGeometry();
  const hipGeo = createHipRoofGeometry();
  const shrubGeo = new THREE.DodecahedronGeometry(0.5, 1);

  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.86, metalness: 0.03 });
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.72, metalness: 0.10 });
  const flatRoofMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.04 });
  const trimMat = new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.08 });
  const awningMat = new THREE.MeshStandardMaterial({ roughness: 0.58, metalness: 0.04 });
  const groundPadMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02 });
  const foliageMat = new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0.02 });
  const windowFrameMat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.08 });
  const windowGlassMat = new THREE.MeshStandardMaterial({
    roughness: 0.16,
    metalness: 0.55,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
  const doorMat = new THREE.MeshStandardMaterial({ roughness: 0.68, metalness: 0.06 });
  const garageMat = new THREE.MeshStandardMaterial({ map: garageTex, roughness: 0.55, metalness: 0.25 });

  const neighborhoodGroup = new THREE.Group();
  const meshes = [
    buildInstanced(wallBoxes, unitBoxGeo, wallMat, true, true),
    buildInstanced(gableRoofs, gableGeo, roofMat, true, true),
    buildInstanced(shedRoofs, shedGeo, roofMat, true, true),
    buildInstanced(hipRoofs, hipGeo, roofMat, true, true),
    buildInstanced(flatSlabs, unitBoxGeo, flatRoofMat, true, true),
    buildInstanced(trimBoxes, unitBoxGeo, trimMat, true, true),
    buildInstanced(awningBoxes, unitBoxGeo, awningMat, true, true),
    buildInstanced(groundPads, unitBoxGeo, groundPadMat, false, true),
    buildInstanced(foliageSpheres, shrubGeo, foliageMat, true, true),
    buildInstanced(windowFrames, unitBoxGeo, windowFrameMat, false, true),
    buildInstanced(windowGlass, unitBoxGeo, windowGlassMat, false, false),
    buildInstanced(doorBoxes, unitBoxGeo, doorMat, false, true),
    buildInstanced(garageDoorBoxes, unitBoxGeo, garageMat, false, true),
  ];

  meshes.forEach((m) => {
    if (m) neighborhoodGroup.add(m);
  });

  if (scene) {
    scene.add(neighborhoodGroup);
  }

  return {
    neighborhoodGroup,
    neighborhoodBuildings: buildings,
    neighborhoodWindowGlassMat: windowGlassMat,
  };
}
