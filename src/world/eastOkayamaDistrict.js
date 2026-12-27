import * as THREE from "three";
import { NAV_RES } from "../config/constants.js";
import {
  WORLD_PALETTE,
  clampAlbedoHex,
  createContactPlinth,
  getUnifiedAccentMat,
  getUnifiedGlassMat,
  getUnifiedRoofMat,
  getUnifiedWallMat,
} from "./artDirection.js";
import { getStripedAwningTexture, getWindowGlassTexture } from "./neighborhood.js";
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

  // Cached artDirection materials (coherent with neighborhood.js, zero duplicate PBR shaders)
  const wallKeys = ["cream", "sand", "ochre", "peach", "stone", "mint"];
  const roofKeys = ["terracotta", "brick", "zinc", "brown", "olive"];
  const awningKeys = ["papaGreen", "acuarioBlue", "periRed", "awningOrange"];

  const wallMats = wallKeys.map((k) => getUnifiedWallMat(k));
  const roofMats = roofKeys.map((k) => getUnifiedRoofMat(k));
  const stripedAwningTex = getStripedAwningTexture();
  const awningMats = awningKeys.map((k) =>
    stripedAwningTex
      ? new THREE.MeshStandardMaterial({
          color: clampAlbedoHex(WORLD_PALETTE.commercialAccents[k]),
          map: stripedAwningTex,
          roughness: 0.72,
          metalness: 0.02,
        })
      : getUnifiedAccentMat(k)
  );
  const creamWallMat = getUnifiedWallMat("cream");
  const ochreWallMat = getUnifiedWallMat("ochre");
  const terracottaRoofMat = getUnifiedRoofMat("terracotta");
  const brickRoofMat = getUnifiedRoofMat("brick");
  const parkWallMat = getUnifiedWallMat("sand");
  const parkWallCapMat = getUnifiedWallMat("stone", { textured: false });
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
  const frameMat = getUnifiedWallMat("slate", { textured: false });
  const doorMat = getUnifiedRoofMat("brown", { textured: false });

  // Shared unit geometries to keep draw calls & geometry allocations minimal (+0 draw calls for framed sills)
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const unitWindowFrameSillGeo = (() => {
    const pos = [];
    const pushBox = (x, y, z, sx, sy, sz) => {
      const x0 = x - sx * 0.5, x1 = x + sx * 0.5;
      const y0 = y - sy * 0.5, y1 = y + sy * 0.5;
      const z0 = z - sz * 0.5, z1 = z + sz * 0.5;
      const q = (a, b, c, d) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); };
      q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
      q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
      q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
      q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
      q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
      q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    };
    // Deeper window frame surround + protruding lower sill (alféizar) in a single BufferGeometry
    pushBox(0, 0, 0, 1.0, 1.0, 1.0);
    pushBox(0, -0.56, 0, 1.12, 0.14, 1.40);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
  })();
  const unitGableXGeo = (() => {
    // Triangular prism with ridge along X: x in [-0.5, 0.5], y in [0, 1], z in [-0.5, 0.5]
    const pos = new Float32Array([
      // -X gable triangle
      -0.5, 0, -0.5,  -0.5, 0, 0.5,  -0.5, 1, 0,
      // +X gable triangle
       0.5, 0,  0.5,   0.5, 0, -0.5,  0.5, 1, 0,
      // -Z slope
      -0.5, 0, -0.5,  -0.5, 1, 0,     0.5, 1, 0,
      -0.5, 0, -0.5,   0.5, 1, 0,     0.5, 0, -0.5,
      // +Z slope
       0.5, 0,  0.5,   0.5, 1, 0,    -0.5, 1, 0,
       0.5, 0,  0.5,  -0.5, 1, 0,    -0.5, 0,  0.5,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
  })();

  const sampleGround = (x, z) => {
    if (!getWalkableGroundY) return sidewalkY;
    return Math.max(getWalkableGroundY(x, z), sidewalkY);
  };

  function addFramedWindow(parent, cx, cy, cz, width, height, axis = "z") {
    const isZ = axis === "z";
    const frame = new THREE.Mesh(unitWindowFrameSillGeo, frameMat);
    frame.scale.set(width + 0.024, height + 0.024, 0.022);
    if (!isZ) frame.rotation.y = Math.PI * 0.5;
    frame.position.set(cx, cy, cz);
    parent.add(frame);

    const glass = new THREE.Mesh(unitBoxGeo, glassMat);
    glass.scale.set(isZ ? width : 0.026, height, isZ ? 0.026 : width);
    glass.position.set(cx, cy, cz);
    parent.add(glass);
  }

  function addPitchedRoof(parent, w, d, h, roofMat, wallMat, faceDirZ, monoPitch = false) {
    const ridgeAlongX = faceDirZ === -1 || faceDirZ === 1;
    const roofGroup = new THREE.Group();
    roofGroup.position.y = h;
    if (!ridgeAlongX) roofGroup.rotation.y = Math.PI * 0.5;

    const rw = ridgeAlongX ? w : d;
    const rd = ridgeAlongX ? d : w;
    const eaveX = 0.056;
    const eaveZ = 0.062;

    if (monoPitch) {
      const pitchH = Math.min(0.088, rd * 0.19);
      const slopeLen = Math.hypot(rd + eaveZ * 2, pitchH);
      const slopeAng = Math.atan2(pitchH, rd + eaveZ * 2);
      const slab = new THREE.Mesh(unitBoxGeo, roofMat);
      slab.scale.set(rw + eaveX * 2, 0.026, slopeLen);
      slab.position.set(0, pitchH * 0.5 + 0.008, 0);
      slab.rotation.x = slopeAng;
      slab.castShadow = true;
      slab.receiveShadow = true;
      roofGroup.add(slab);
    } else {
      const pitchH = Math.min(0.142, rd * 0.29);
      const halfSpan = rd * 0.5 + eaveZ;
      const slopeLen = Math.hypot(halfSpan, pitchH);
      const slopeAng = Math.atan2(pitchH, halfSpan);

      const gable = new THREE.Mesh(unitGableXGeo, wallMat);
      gable.scale.set(rw, pitchH, rd);
      gable.castShadow = true;
      gable.receiveShadow = true;
      roofGroup.add(gable);

      [-1, 1].forEach((sgn) => {
        const plane = new THREE.Mesh(unitBoxGeo, roofMat);
        plane.scale.set(rw + eaveX * 2, 0.024, slopeLen);
        plane.position.set(0, pitchH * 0.5 + 0.006, sgn * halfSpan * 0.5);
        plane.rotation.x = sgn * slopeAng;
        plane.castShadow = true;
        plane.receiveShadow = true;
        roofGroup.add(plane);
      });
    }
    parent.add(roofGroup);
  }

  function addRowHouse({
    x,
    z,
    w,
    d,
    h,
    rotY,
    idx,
    commercial = false,
    paulistaCorner = false,
    twoStory = false,
    wallMatOverride = null,
    roofMatOverride = null,
    faceDirZ = -1, // -1 = faces -Z local, +1 = faces +Z local, 2 = faces +X, -2 = faces -X
    addSidewalkPad = false,
  }) {
    const g = new THREE.Group();
    const gy = sampleGround(x, z);
    g.position.set(x, gy, z);
    g.rotation.y = rotY;

    const plinthH = paulistaCorner ? 0.068 : 0.044;
    const plinth = createContactPlinth(
      w + (addSidewalkPad ? 0.02 : 0.012),
      d + (addSidewalkPad ? 0.02 : 0.012),
      plinthH,
      { colorKey: "darkConcrete", skirtMargin: 0.026 }
    );
    g.add(plinth);

    const wallMat = wallMatOverride || (paulistaCorner ? creamWallMat : wallMats[idx % wallMats.length]);
    const roofMat = roofMatOverride || (paulistaCorner ? terracottaRoofMat : roofMats[idx % roofMats.length]);

    const bodyH = Math.max(0.18, h - plinthH);
    const body = new THREE.Mesh(unitBoxGeo, wallMat);
    body.scale.set(w, bodyH, d);
    body.position.y = plinthH + bodyH * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    if (paulistaCorner) {
      // Corner local "Paulista" (Av. 62 x Vía 207): high grey plinth, cream stucco,
      // wood-wainscot glazed terrace + dark roof sign bar facing Vía 207, terracotta eave
      addPitchedRoof(g, w, d, h, terracottaRoofMat, wallMat, faceDirZ, true);

      // Terracotta fascia/eave trim along Av. 62 (-Z) and Vía 207 (-X)
      const sgn = faceDirZ === 1 ? 1 : -1;
      const frontEave = new THREE.Mesh(unitBoxGeo, terracottaRoofMat);
      frontEave.scale.set(w + 0.044, 0.024, 0.052);
      frontEave.position.set(0, h - 0.014, sgn * (d * 0.5 + 0.018));
      frontEave.rotation.x = sgn * 0.16;
      frontEave.castShadow = true;
      g.add(frontEave);

      // Av. 62 side (-Z): cream wall with corner shutter/door + compact window
      const zFront = sgn * (d * 0.5 + 0.005);
      const shutter = new THREE.Mesh(unitBoxGeo, doorMat);
      shutter.scale.set(w * 0.24, bodyH * 0.72, 0.018);
      shutter.position.set(-w * 0.24, plinthH + bodyH * 0.36, zFront);
      g.add(shutter);
      addFramedWindow(g, w * 0.18, plinthH + bodyH * 0.56, zFront, w * 0.34, bodyH * 0.36, "z");

      // Vía 207 side (-X): warm wood half-wall + wide glazed terrace + dark roofline sign bar
      const xWest = -(w * 0.5 + 0.005);
      const wainscot = new THREE.Mesh(unitBoxGeo, doorMat);
      wainscot.scale.set(0.018, bodyH * 0.36, d * 0.84);
      wainscot.position.set(xWest, plinthH + bodyH * 0.18, 0);
      g.add(wainscot);

      addFramedWindow(g, xWest, plinthH + bodyH * 0.60, 0, d * 0.80, bodyH * 0.42, "x");

      const signBar = new THREE.Mesh(unitBoxGeo, frameMat);
      signBar.scale.set(0.022, 0.036, d * 0.56);
      signBar.position.set(-(w * 0.5 + 0.008), h + 0.046, 0);
      signBar.castShadow = true;
      g.add(signBar);
    } else if (commercial) {
      addPitchedRoof(g, w, d, h, roofMat, wallMat, faceDirZ, true);

      const awningMat = awningMats[idx % awningMats.length];
      if (faceDirZ === -1 || faceDirZ === 1) {
        const sgn = faceDirZ;
        const zFace = sgn * (d * 0.5 + 0.005);
        const awning = new THREE.Mesh(unitBoxGeo, awningMat);
        awning.scale.set(w * 0.84, 0.022, 0.052);
        awning.position.set(0, plinthH + bodyH * 0.72, sgn * (d * 0.5 + 0.024));
        awning.rotation.x = sgn * 0.22;
        awning.castShadow = true;
        g.add(awning);

        addFramedWindow(g, -w * 0.12, plinthH + bodyH * 0.42, zFace, w * 0.44, bodyH * 0.40, "z");
        const door = new THREE.Mesh(unitBoxGeo, doorMat);
        door.scale.set(Math.min(0.085, w * 0.24), bodyH * 0.62, 0.018);
        door.position.set(w * 0.26, plinthH + bodyH * 0.31, zFace);
        g.add(door);
      } else {
        const sgn = faceDirZ > 0 ? 1 : -1;
        const xFace = sgn * (w * 0.5 + 0.005);
        const awning = new THREE.Mesh(unitBoxGeo, awningMat);
        awning.scale.set(0.052, 0.022, d * 0.84);
        awning.position.set(sgn * (w * 0.5 + 0.024), plinthH + bodyH * 0.72, 0);
        awning.rotation.z = -sgn * 0.22;
        awning.castShadow = true;
        g.add(awning);

        addFramedWindow(g, xFace, plinthH + bodyH * 0.42, -d * 0.12, d * 0.44, bodyH * 0.40, "x");
        const door = new THREE.Mesh(unitBoxGeo, doorMat);
        door.scale.set(0.018, bodyH * 0.62, Math.min(0.085, d * 0.24));
        door.position.set(xFace, plinthH + bodyH * 0.31, d * 0.26);
        g.add(door);
      }
    } else {
      // Costa Rican neighborhood house: pitched gable or mono-pitch roof with eaves, framed glass windows & front porch canopy
      addPitchedRoof(g, w, d, h, roofMat, wallMat, faceDirZ, idx % 3 === 1);

      if (faceDirZ === -1 || faceDirZ === 1) {
        const sgn = faceDirZ;
        const zFace = sgn * (d * 0.5 + 0.005);
        const doorW = Math.min(0.082, w * 0.24);
        const doorH = bodyH * 0.58;
        const door = new THREE.Mesh(unitBoxGeo, doorMat);
        door.scale.set(doorW, doorH, 0.018);
        door.position.set(-w * 0.20, plinthH + doorH * 0.5, zFace);
        g.add(door);

        const porch = new THREE.Mesh(unitBoxGeo, roofMat);
        porch.scale.set(doorW + 0.056, 0.018, 0.062);
        porch.position.set(-w * 0.20, plinthH + doorH + 0.022, sgn * (d * 0.5 + 0.028));
        porch.rotation.x = sgn * 0.22;
        porch.castShadow = true;
        g.add(porch);

        addFramedWindow(g, w * 0.18, plinthH + bodyH * (twoStory ? 0.34 : 0.56), zFace, Math.min(0.115, w * 0.32), bodyH * (twoStory ? 0.24 : 0.32), "z");
        if (twoStory) {
          addFramedWindow(g, -w * 0.16, plinthH + bodyH * 0.76, zFace, Math.min(0.105, w * 0.28), bodyH * 0.22, "z");
          addFramedWindow(g, w * 0.18, plinthH + bodyH * 0.76, zFace, Math.min(0.105, w * 0.28), bodyH * 0.22, "z");
        }
      } else {
        const sgn = faceDirZ > 0 ? 1 : -1;
        const xFace = sgn * (w * 0.5 + 0.005);
        const doorW = Math.min(0.082, d * 0.24);
        const doorH = bodyH * 0.58;
        const door = new THREE.Mesh(unitBoxGeo, doorMat);
        door.scale.set(0.018, doorH, doorW);
        door.position.set(xFace, plinthH + doorH * 0.5, -d * 0.20);
        g.add(door);

        const porch = new THREE.Mesh(unitBoxGeo, roofMat);
        porch.scale.set(0.062, 0.018, doorW + 0.056);
        porch.position.set(sgn * (w * 0.5 + 0.028), plinthH + doorH + 0.022, -d * 0.20);
        porch.rotation.z = -sgn * 0.22;
        porch.castShadow = true;
        g.add(porch);

        addFramedWindow(g, xFace, plinthH + bodyH * 0.56, d * 0.18, Math.min(0.115, d * 0.32), bodyH * 0.32, "x");
      }
    }

    // Register solid collision for every house so players cannot walk through walls!
    stampBuildingCollision(x, z, w, d, rotY, 0.025);
    group.add(g);
  }

  // ------------------------------------------------------------------
  // 1) NORTH EDGE ("en el puro filo") OF PARQUE OKAYAMA ALONG AV. 62
  //    Strictly behind the concrete sidewalks of Av. 62, Vía 207, and C. 49
  //    Sequential non-overlapping layout: Pizzería Paulista corner + 2-story ochre neighbor
  // ------------------------------------------------------------------
  const av62Rot = -Math.atan(AV62_SLOPE); // Aligned dead-parallel to Av. 62!
  const cosAv62 = Math.cos(av62Rot);

  const AV62_SIDEWALK_CLEAR = 0.48;     // 0.245 asphalt + ~0.235 concrete sidewalk
  const RUTA207_SIDEWALK_CLEAR = 0.30;  // beyond RUTA_207_HALF_WIDTH (sidewalk + corner fillet)
  const C49_SIDEWALK_CLEAR = 0.40;      // 0.245 asphalt + ~0.155 inner margin

  // Compute exact sidewalk-clear X span at the actual lot Z band (behind Av. 62 sidewalk down to park line)
  let northWestEdgeX = 17.75;
  for (let k = 0; k < 4; k++) {
    const zFront = getAv62CenterZ(northWestEdgeX) + AV62_SIDEWALK_CLEAR;
    const zBack = getOkayamaNorthLineZ(northWestEdgeX) - 0.04;
    northWestEdgeX =
      Math.max(getRuta207SectorCenterX(zFront), getRuta207SectorCenterX(zBack)) +
      RUTA_207_HALF_WIDTH +
      RUTA207_SIDEWALK_CLEAR;
  }
  let northEastEdgeX = 18.80;
  for (let k = 0; k < 4; k++) {
    const zFront = getAv62CenterZ(northEastEdgeX) + AV62_SIDEWALK_CLEAR;
    const zBack = getOkayamaNorthLineZ(northEastEdgeX) - 0.04;
    northEastEdgeX = Math.min(getCalle49CenterX(zFront), getCalle49CenterX(zBack)) - C49_SIDEWALK_CLEAR;
  }

  // Refine west/east bounds against live 3D vector curb SDF across both front & back of the strip
  if (sampleCurb) {
    for (let step = 0; step < 30; step++) {
      const zF = getAv62CenterZ(northWestEdgeX) + AV62_SIDEWALK_CLEAR + 0.04;
      const zB = getOkayamaNorthLineZ(northWestEdgeX) - 0.05;
      const sdF = sampleCurb(northWestEdgeX, zF);
      const sdB = sampleCurb(northWestEdgeX, zB);
      const minSd = Math.min(Number.isFinite(sdF) ? sdF : 1, Number.isFinite(sdB) ? sdB : 1);
      if (minSd >= 0.23) break;
      northWestEdgeX += 0.02;
    }
    for (let step = 0; step < 30; step++) {
      const zF = getAv62CenterZ(northEastEdgeX) + AV62_SIDEWALK_CLEAR + 0.04;
      const zB = getOkayamaNorthLineZ(northEastEdgeX) - 0.05;
      const sdF = sampleCurb(northEastEdgeX, zF);
      const sdB = sampleCurb(northEastEdgeX, zB);
      const minSd = Math.min(Number.isFinite(sdF) ? sdF : 1, Number.isFinite(sdB) ? sdB : 1);
      if (minSd >= 0.23) break;
      northEastEdgeX -= 0.02;
    }
  }

  // Always lay out 2 clean, non-overlapping buildings west-to-east inside [westInner, eastInner]:
  // 1) Pizzería Paulista corner (Vía 207 x Av. 62) + 2) 2-story ochre neighbor toward C. 49
  const endEavePad = 0.036;
  const lotGap = 0.036;
  const westInner = northWestEdgeX + endEavePad;
  const eastInner = northEastEdgeX - endEavePad;
  const totalSpan = Math.max(0.64, eastInner - westInner);

  const w1 = Math.max(0.32, Math.min(0.44, (totalSpan - lotGap) * 0.54));
  const w2 = Math.max(0.28, Math.min(0.40, totalSpan - lotGap - w1));
  const northBuildings = [
    { cx: westInner + w1 * 0.5, w: w1, d: 0.42, h: 0.34, paulistaCorner: true, commercial: true },
    { cx: westInner + w1 + lotGap + w2 * 0.5, w: w2, d: 0.40, h: 0.46, twoStory: true, wallMatOverride: ochreWallMat, roofMatOverride: brickRoofMat },
  ];

  northBuildings.forEach((b, i) => {
    let frontClearZ = getAv62CenterZ(b.cx) + AV62_SIDEWALK_CLEAR;
    if (sampleCurb) {
      for (let step = 0; step < 15; step++) {
        const sd = sampleCurb(b.cx, frontClearZ);
        if (!Number.isFinite(sd) || sd >= 0.24) break;
        frontClearZ += 0.02;
      }
    }
    const parkLineZ = getOkayamaNorthLineZ(b.cx);
    const frontEaveMargin = 0.052;
    const backWallMargin = 0.055;
    const maxAvailD = Math.max(0.28, (parkLineZ - backWallMargin - frontClearZ) * cosAv62 - frontEaveMargin);
    const lotD = Math.min(b.d, maxAvailD);
    const midZ = frontClearZ + (lotD * 0.5 + frontEaveMargin) / cosAv62;

    addRowHouse({
      x: b.cx,
      z: midZ,
      w: b.w,
      d: lotD,
      h: b.h,
      rotY: av62Rot,
      idx: i,
      commercial: Boolean(b.commercial),
      paulistaCorner: Boolean(b.paulistaCorner),
      twoStory: Boolean(b.twoStory),
      wallMatOverride: b.wallMatOverride || null,
      roofMatOverride: b.roofMatOverride || null,
      faceDirZ: -1, // Facing north onto Av. 62!
      addSidewalkPad: false,
    });
  });

  // Clean low masonry back wall separating the north-edge houses from Parque Okayama's green lawn
  {
    let xStart = northWestEdgeX + 0.02;
    let xEnd = northEastEdgeX - 0.02;
    if (sampleCurb) {
      for (let s = 0; s < 15 && xStart < xEnd; s++) {
        const sd = sampleCurb(xStart, getOkayamaNorthLineZ(xStart));
        if (!Number.isFinite(sd) || sd >= 0.24) break;
        xStart += 0.02;
      }
      for (let s = 0; s < 15 && xEnd > xStart; s++) {
        const sd = sampleCurb(xEnd, getOkayamaNorthLineZ(xEnd));
        if (!Number.isFinite(sd) || sd >= 0.24) break;
        xEnd -= 0.02;
      }
    }
    if (xEnd > xStart + 0.2) {
      const zStart = getOkayamaNorthLineZ(xStart);
      const zEnd = getOkayamaNorthLineZ(xEnd);
      const len = Math.hypot(xEnd - xStart, zEnd - zStart);
      const mx = (xStart + xEnd) * 0.5;
      const mz = (zStart + zEnd) * 0.5;
      const baseY = sampleGround(mx, mz);

      const wall = new THREE.Mesh(unitBoxGeo, parkWallMat);
      wall.scale.set(len, 0.14, 0.045);
      wall.position.set(mx, baseY + 0.07, mz);
      wall.rotation.y = av62Rot;
      wall.castShadow = true;
      wall.receiveShadow = true;

      const cap = new THREE.Mesh(unitBoxGeo, parkWallCapMat);
      cap.scale.set(len + 0.01, 0.022, 0.062);
      cap.position.set(mx, baseY + 0.148, mz);
      cap.rotation.y = av62Rot;
      cap.castShadow = true;
      cap.receiveShadow = true;

      stampBuildingCollision(mx, mz, len, 0.055, av62Rot, 0.02);
      group.add(wall, cap);
    }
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
    if (Math.abs(z - getAv62CenterZ(x)) < 0.245 + pad * 0.6 && x >= 10.8) return false;
    if (Math.abs(x - getRuta207SectorCenterX(z)) < RUTA_207_HALF_WIDTH + pad * 0.65 && z >= -9.95) return false;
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

  // 4c) Fill rim edge strip right north of Av. 60 east (west of Vía 207 north extension to Av. 58A)
  const av60SlopeAngle = -Math.atan2(
    getAv60EastCenterZ(18.0) - getAv60EastCenterZ(14.0),
    4.0
  );
  for (const wz of [-8.88, -8.22]) {
    const r207WestLimit = getRuta207SectorCenterX(wz) - RUTA_207_HALF_WIDTH - 0.56;
    for (let wx = 15.15; wx <= r207WestLimit; wx += 0.58) {
      if (!isClearOfNeRoads(wx, wz, 0.34)) continue;
      neHouseIdx++;
      addRowHouse({
        x: wx,
        z: wz,
        w: 0.44,
        d: 0.44,
        h: 0.35 + (neHouseIdx % 3) * 0.048,
        rotY: av60SlopeAngle,
        idx: neHouseIdx + 3,
        commercial: wx >= 16.4 && wz > -8.5,
        faceDirZ: wz > -8.5 ? 1 : -1,
      });
    }
  }

  // 4d) Fill empty triangular lot NORTH of Av. 58A & east of C. 45A toward NE rim
  const av58aSlopeAngle = -Math.atan2(
    getAv58ANeCenterZ(17.0) - getAv58ANeCenterZ(13.5),
    3.5
  );
  for (const rowOff of [-0.72, -1.36, -2.0]) {
    for (let wx = 14.05; wx <= 17.15; wx += 0.58) {
      const wz = getAv58ANeCenterZ(wx) + rowOff;
      if (!isClearOfNeRoads(wx, wz, 0.34)) continue;
      neHouseIdx++;
      addRowHouse({
        x: wx,
        z: wz,
        w: 0.44,
        d: 0.44,
        h: 0.33 + (neHouseIdx % 4) * 0.042,
        rotY: av58aSlopeAngle,
        idx: neHouseIdx + 1,
        commercial: rowOff === -0.72 && wx >= 15.7,
        faceDirZ: 1, // Facing south onto Av. 58A
      });
    }
  }

  // 4e) Fill empty triangular green block EAST of Vía 207 between Av. 62 and Av. 60
  for (let wz = -6.45; wz <= -3.45; wz += 0.62) {
    const r207X = getRuta207SectorCenterX(wz);
    const slopeX = getRuta207SectorCenterX(wz + 0.3) - getRuta207SectorCenterX(wz - 0.3);
    const r207Rot = Math.atan2(slopeX, 0.6);
    const xStart = r207X + RUTA_207_HALF_WIDTH + 0.60;
    for (let col = 0; col < 2; col++) {
      const wx = xStart + col * 0.58;
      if (Math.hypot(wx, wz) > 19.30) continue;
      if (!isClearOfNeRoads(wx, wz, 0.34)) continue;
      neHouseIdx++;
      addRowHouse({
        x: wx,
        z: wz,
        w: 0.44,
        d: 0.46,
        h: 0.36 + (neHouseIdx % 4) * 0.045,
        rotY: r207Rot,
        idx: neHouseIdx + 4,
        commercial: col === 0,
        faceDirZ: -2, // Facing west onto Vía 207!
      });
    }
  }

  return group;
}
