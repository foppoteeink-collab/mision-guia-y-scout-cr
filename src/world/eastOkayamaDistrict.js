import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import {
  AV62_SLOPE,
  CALLE_45_SLOPE,
  CALLE_47_SLOPE,
  RUTA_207_HALF_WIDTH,
  getAv56NeCenterZ,
  getAv58ANeCenterZ,
  getAv60EastCenterZ,
  getAv62CenterZ,
  getAv62ACenterZ,
  getAv66EastCenterZ,
  getBoulevardCenterX,
  getCalle41NorthCenterX,
  getCalle43CenterX,
  getCalle45CenterX,
  getCalle45ANorthCenterX,
  getCalle47CenterX,
  getCalle49CenterX,
  getOkayamaNorthLineZ,
  getRuta207SectorCenterX,
} from "./geometry.js";

/**
 * Builds ruler-straight, street-aligned Costa Rican houses & storefronts closing:
 * 1) North edge ("en el puro filo") of Parque Okayama between Av. 62 and the park lawn
 * 2) The full Calle 47 <-> Vía 207 block (north and south of Av. 62A down to Av. 66)
 * 3) The east-side house row across C. 49 framing Parque Okayama (north & south of Av. 64A)
 */
export function buildEastOkayamaDistrictGroup({
  getWalkableGroundY,
  sidewalkY = 1.136,
  nav = null,
} = {}) {
  const group = new THREE.Group();
  group.name = "eastOkayamaDistrict";

  const navData = nav && typeof nav.getNavData === "function" ? nav.getNavData() : null;
  const obstacleGrid = navData && navData.obstacleGrid ? navData.obstacleGrid : null;
  const worldToNavGrid = nav && typeof nav.worldToNavGrid === "function" ? nav.worldToNavGrid : null;
  const sampleCurb = nav && typeof nav.getCurbSignedDist === "function"
    ? (x, z) => nav.getCurbSignedDist(x, z)
    : null;

  // Stamp rotated building footprint into obstacleGrid so players CANNOT walk through any house!
  const stampBuildingCollision = (cx, cz, w, d, rotY, pad = 0.03) => {
    if (!obstacleGrid || !worldToNavGrid) return;
    const hw = w * 0.5 + pad;
    const hd = d * 0.5 + pad;
    const cR = Math.cos(rotY);
    const sR = Math.sin(rotY);
    const step = 0.07;
    for (let lx = -hw; lx <= hw + 1e-4; lx += step) {
      for (let lz = -hd; lz <= hd + 1e-4; lz += step) {
        const wx = cx + lx * cR + lz * sR;
        const wz = cz - lx * sR + lz * cR;
        const { gx, gz } = worldToNavGrid(wx, wz);
        if (gx >= 0 && gx < NAV_RES && gz >= 0 && gz < NAV_RES) {
          obstacleGrid[gz * NAV_RES + gx] = 1;
        }
      }
    }
  };

  // Ensure every corner of a candidate house stays behind concrete sidewalks (never encroaches on road/sidewalk!)
  const isHouseClearOfSidewalks = (cx, cz, w, d, rotY, minCurbDist = 0.21) => {
    if (!sampleCurb) return true;
    const hw = w * 0.5;
    const hd = d * 0.5;
    const cR = Math.cos(rotY);
    const sR = Math.sin(rotY);
    const checks = [
      [-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd],
      [0, -hd], [0, hd], [-hw, 0], [hw, 0],
    ];
    for (let i = 0; i < checks.length; i++) {
      const [lx, lz] = checks[i];
      const wx = cx + lx * cR + lz * sR;
      const wz = cz - lx * sR + lz * cR;
      const sd = sampleCurb(wx, wz);
      if (Number.isFinite(sd) && sd < minCurbDist) return false;
    }
    return true;
  };

  const wallPalette = [0xf4efe6, 0xebdfc8, 0xe1e8ed, 0xf2e4d8, 0xdde5da, 0xe8dfd5, 0xf6eed4];
  const roofPalette = [0xb04327, 0x8f3421, 0x9c5e2c, 0x2f5f47, 0x6c442b, 0x4b5563, 0xa23b26];
  const awningPalette = [0x1d6a54, 0x274f82, 0x9e2b2b, 0xc25d1f, 0x805ad5];

  const wallMats = wallPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.86, metalness: 0.02 }));
  const roofMats = roofPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.64, metalness: 0.16 }));
  const awningMats = awningPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72, metalness: 0.05 }));
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc8c4bc, roughness: 0.90, metalness: 0.02 });
  const parkWallMat = new THREE.MeshStandardMaterial({ color: 0xd9d3c7, roughness: 0.92, metalness: 0.02 });
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.28, metalness: 0.35 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.78 });

  const sampleGround = (x, z) => {
    if (!getWalkableGroundY) return sidewalkY;
    return Math.max(getWalkableGroundY(x, z), sidewalkY);
  };

  function addRowHouse({
    x,
    z,
    w,
    d,
    h,
    rotY,
    idx,
    commercial = false,
    faceDirZ = -1, // -1 = faces -Z local, +1 = faces +Z local, 2 = faces +X, -2 = faces -X
    addSidewalkPad = false,
  }) {
    const g = new THREE.Group();
    const gy = sampleGround(x, z);
    g.position.set(x, gy, z);
    g.rotation.y = rotY;

    if (addSidewalkPad) {
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.04, 0.016, d + 0.04),
        concreteMat
      );
      pad.position.y = 0.008;
      pad.receiveShadow = true;
      g.add(pad);
    }

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      wallMats[idx % wallMats.length]
    );
    body.position.y = h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    if (commercial) {
      const parapet = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.04, 0.085, d + 0.04),
        roofMats[(idx + 2) % roofMats.length]
      );
      parapet.position.y = h + 0.042;
      parapet.castShadow = true;
      parapet.receiveShadow = true;
      g.add(parapet);

      const awningMat = awningMats[idx % awningMats.length];
      if (faceDirZ === -1 || faceDirZ === 1) {
        const sgn = faceDirZ;
        const awning = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, 0.026, 0.056), awningMat);
        awning.position.set(0, h * 0.56, sgn * (d * 0.5 + 0.026));
        awning.rotation.x = sgn * 0.22;
        awning.castShadow = true;
        g.add(awning);

        const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, h * 0.34, 0.020), windowMat);
        win.position.set(0, h * 0.28, sgn * (d * 0.5 + 0.008));
        g.add(win);
      } else {
        const sgn = faceDirZ > 0 ? 1 : -1;
        const awning = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.026, d * 0.84), awningMat);
        awning.position.set(sgn * (w * 0.5 + 0.026), h * 0.56, 0);
        awning.rotation.z = -sgn * 0.22;
        awning.castShadow = true;
        g.add(awning);

        const win = new THREE.Mesh(new THREE.BoxGeometry(0.020, h * 0.34, d * 0.62), windowMat);
        win.position.set(sgn * (w * 0.5 + 0.008), h * 0.28, 0);
        g.add(win);
      }
    } else {
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.08, 0.075, d + 0.09),
        roofMats[idx % roofMats.length]
      );
      roof.position.y = h + 0.038;
      roof.rotation.z = (idx % 2 === 0 ? 1 : -1) * 0.08;
      roof.castShadow = true;
      roof.receiveShadow = true;
      g.add(roof);

      // Subtle front door & window facing street
      if (faceDirZ === -1 || faceDirZ === 1) {
        const sgn = faceDirZ;
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.08, h * 0.42, 0.02), doorMat);
        door.position.set(-w * 0.18, h * 0.21, sgn * (d * 0.5 + 0.006));
        g.add(door);
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.11, h * 0.24, 0.02), windowMat);
        win.position.set(w * 0.16, h * 0.52, sgn * (d * 0.5 + 0.006));
        g.add(win);
      } else {
        const sgn = faceDirZ > 0 ? 1 : -1;
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.02, h * 0.42, 0.08), doorMat);
        door.position.set(sgn * (w * 0.5 + 0.006), h * 0.21, -d * 0.16);
        g.add(door);
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.02, h * 0.24, 0.11), windowMat);
        win.position.set(sgn * (w * 0.5 + 0.006), h * 0.52, d * 0.16);
        g.add(win);
      }
    }

    // Register solid collision for every house so players cannot walk through walls!
    stampBuildingCollision(x, z, w, d, rotY, 0.025);
    group.add(g);
  }

  // ------------------------------------------------------------------
  // 1) NORTH EDGE ("en el puro filo") OF PARQUE OKAYAMA ALONG AV. 62
  //    Between Vía 207 (west), C. 49 (east), aligned Av. 62 (north), and Parque Okayama lawn (south)
  // ------------------------------------------------------------------
  const av62Rot = -Math.atan(AV62_SLOPE); // Aligned dead-parallel to Av. 62!
  const northEdgeLots = [
    { x: 17.58, w: 0.33, d: 0.56, h: 0.46, commercial: true },
    { x: 17.92, w: 0.33, d: 0.56, h: 0.40, commercial: false },
    { x: 18.26, w: 0.33, d: 0.58, h: 0.48, commercial: true },
    { x: 18.58, w: 0.29, d: 0.54, h: 0.38, commercial: false },
  ];
  northEdgeLots.forEach((lot, i) => {
    const zN = getAv62CenterZ(lot.x) + 0.245;
    const midZ = zN + 0.34; // Flush along Av. 62 sidewalk, backyard down to northLine
    addRowHouse({
      x: lot.x,
      z: midZ,
      w: lot.w,
      d: lot.d,
      h: lot.h,
      rotY: av62Rot,
      idx: i,
      commercial: lot.commercial,
      faceDirZ: -1, // Facing north onto Av. 62!
      addSidewalkPad: true,
    });
  });

  // Clean low masonry back wall separating the north-edge houses from Parque Okayama's green lawn
  {
    const xStart = 17.18;
    const xEnd = 18.82;
    const zStart = getOkayamaNorthLineZ(xStart);
    const zEnd = getOkayamaNorthLineZ(xEnd);
    const len = Math.hypot(xEnd - xStart, zEnd - zStart);
    const mx = (xStart + xEnd) * 0.5;
    const mz = (zStart + zEnd) * 0.5;
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(len, 0.14, 0.045),
      parkWallMat
    );
    wall.position.set(mx, sampleGround(mx, mz) + 0.07, mz);
    wall.rotation.y = av62Rot;
    wall.castShadow = true;
    wall.receiveShadow = true;
    stampBuildingCollision(mx, mz, len, 0.055, av62Rot, 0.02);
    group.add(wall);
  }

  // ------------------------------------------------------------------
  // 2) CALLE 47 <-> VÍA 207 CORRIDOR (WEST OF PARQUE OKAYAMA)
  //    Populated directly by neighborhood.js so houses, roofs, gardens,
  //    tapias, cocheras & solid collision match the rest of Barrio El Bosque!
  // ------------------------------------------------------------------

  // ------------------------------------------------------------------
  // 3) EAST SIDE OF C. 49 FRAMING PARQUE OKAYAMA (AV. 62 -> AV. 64A -> AV. 66)
  //    Strictly kept inside the circular map rim (r <= 19.35)
  // ------------------------------------------------------------------
  const c49Rot = Math.atan2(-1.54, 3.84); // Aligned dead-parallel to C. 49
  const c49EastStations = [
    { z: -0.95, h: 0.40, commercial: true },
    { z: -0.35, h: 0.34, commercial: false },
    { z: 0.25, h: 0.38, commercial: false },
    { z: 0.85, h: 0.36, commercial: false },
    { z: 2.38, h: 0.42, commercial: true },
    { z: 2.98, h: 0.35, commercial: false },
  ];
  c49EastStations.forEach((st, i) => {
    const x49E = getCalle49CenterX(st.z) + 0.245;
    const wx = x49E + 0.38;
    if (Math.hypot(wx, st.z) > 19.35) return;
    addRowHouse({
      x: wx,
      z: st.z,
      w: 0.44,
      d: 0.48,
      h: st.h,
      rotY: c49Rot,
      idx: i + 2,
      commercial: st.commercial,
      faceDirZ: -2, // Facing west onto C. 49 overlooking Parque Okayama!
    });
  });

  // ------------------------------------------------------------------
  // 4) NE MAP-EDGE & RIM HOUSES (NORTH OF AV. 56 & EAST OF C. 45)
  //    Strictly inside r <= 19.20 and well clear of all uniform roads & sidewalks
  // ------------------------------------------------------------------
  const isClearOfNeRoads = (x, z, pad = 0.44) => {
    if (Math.hypot(x, z) > 19.20) return false;
    if (Math.abs(x - getBoulevardCenterX(z)) < 0.88 + pad * 0.5) return false;
    if (Math.abs(x - getCalle41NorthCenterX(z)) < 0.245 + pad * 0.6 && z <= -11.2) return false;
    if (Math.abs(x - getCalle43CenterX(z)) < 0.245 + pad * 0.6) return false;
    if (Math.abs(x - getCalle45CenterX(z)) < 0.245 + pad * 0.6) return false;
    if (Math.abs(x - getCalle45ANorthCenterX(z)) < 0.245 + pad * 0.6 && z <= -9.3 && z >= -13.5) return false;
    if (Math.abs(z - getAv56NeCenterZ(x)) < 0.245 + pad * 0.6 && x >= 1.0 && x <= 13.0) return false;
    if (Math.abs(z - getAv58ANeCenterZ(x)) < 0.245 + pad * 0.6 && x >= 1.2 && x <= 17.6) return false;
    if (Math.abs(z - getAv60EastCenterZ(x)) < 0.245 + pad * 0.6 && x >= 1.2) return false;
    if (Math.abs(x - getRuta207SectorCenterX(z)) < RUTA_207_HALF_WIDTH + pad * 0.6 && z >= -7.8) return false;
    return true;
  };

  // 4a) North border blocks right above Av. 56 (C. 39 <-> C. 41 <-> Calle 43 <-> C. 45)
  const av56SlopeAngle = -Math.atan2(-15.50 - -16.45, 12.55 - 1.02);
  let neHouseIdx = 0;
  for (const wx of [2.45, 3.05, 3.65, 4.25, 4.85, 6.85, 7.45, 8.05, 8.65, 9.25]) {
    const zAv56 = getAv56NeCenterZ(wx);
    for (const rowOff of [-0.78, -1.42, -2.06]) {
      const wz = zAv56 + rowOff;
      if (!isClearOfNeRoads(wx, wz, 0.34)) continue;
      neHouseIdx++;
      addRowHouse({
        x: wx,
        z: wz,
        w: 0.44,
        d: 0.44,
        h: 0.33 + (neHouseIdx % 4) * 0.045,
        rotY: av56SlopeAngle,
        idx: neHouseIdx,
        commercial: rowOff === -0.78 && neHouseIdx % 5 === 0,
        faceDirZ: 1, // Facing south onto Av. 56
      });
    }
  }

  // 4b) East edge of C. 45 (between Av. 58A and NE rim, both sides of C. 45A north)
  const c45Rot = Math.atan2(CALLE_45_SLOPE, 1);
  for (let wz = -14.8; wz <= -10.15; wz += 0.68) {
    const x45E = getCalle45CenterX(wz) + 0.245;
    const x45aW = getCalle45ANorthCenterX(wz) - 0.245;
    const x45aE = getCalle45ANorthCenterX(wz) + 0.245;
    // West side of C. 45A (east of C. 45)
    for (let wx = x45E + 0.56; wx <= Math.min(x45aW - 0.48, 17.5); wx += 0.62) {
      if (!isClearOfNeRoads(wx, wz, 0.34)) continue;
      neHouseIdx++;
      addRowHouse({
        x: wx,
        z: wz,
        w: 0.42,
        d: 0.46,
        h: 0.32 + (neHouseIdx % 5) * 0.036,
        rotY: c45Rot,
        idx: neHouseIdx + 2,
        commercial: false,
        faceDirZ: -2,
      });
    }
    // East side of C. 45A toward NE circular rim
    for (let wx = x45aE + 0.54; wx <= 18.0; wx += 0.62) {
      if (!isClearOfNeRoads(wx, wz, 0.34)) continue;
      neHouseIdx++;
      addRowHouse({
        x: wx,
        z: wz,
        w: 0.42,
        d: 0.46,
        h: 0.34 + (neHouseIdx % 4) * 0.038,
        rotY: c45Rot,
        idx: neHouseIdx + 5,
        commercial: false,
        faceDirZ: -2,
      });
    }
  }

  // 4c) Fill rim edge strip right north of Av. 60 east (x = 15.0..18.2, z = -8.6..-7.4)
  for (const wx of [15.45, 16.05, 16.65, 17.25]) {
    for (const wz of [-8.45, -7.80]) {
      if (!isClearOfNeRoads(wx, wz, 0.34)) continue;
      neHouseIdx++;
      addRowHouse({
        x: wx,
        z: wz,
        w: 0.42,
        d: 0.44,
        h: 0.36 + (neHouseIdx % 3) * 0.05,
        rotY: 0,
        idx: neHouseIdx + 3,
        commercial: wx >= 16.6 && wz === -7.8,
        faceDirZ: 1,
      });
    }
  }

  return group;
}
