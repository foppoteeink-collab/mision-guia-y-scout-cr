import * as THREE from "three";
import { WORLD_PALETTE, clampAlbedoHex } from "../../world/artDirection.js";

export const ARGOLLA_COURT = {
  width: 14,
  depth: 8,
  halfW: 7,
  halfD: 4,
  endZoneX: 5.2,
  bordonX: 6.1,
  bordonCreaseR: 0.86,
  avatarScale: 0.45, // ~5× overworld AVATAR_SCALE for crisp readability on 14×8 court
};

let cachedPlancheCourtTex = null;
let cachedParkLawnTex = null;
let cachedChainLinkTex = null;

function getWeatheredPlancheTexture() {
  if (cachedPlancheCourtTex) return cachedPlancheCourtTex;
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const g = c.getContext("2d");

  // Classic weathered Parque El Bosque concrete slab base
  g.fillStyle = "#6c7975";
  g.fillRect(0, 0, c.width, c.height);

  // Subtle concrete aggregate & sun-weathered patches
  for (let i = 0; i < 4200; i++) {
    const rx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const ry = (Math.sin(i * 78.233) * 29432.135) % 1;
    const x = Math.abs(rx) * c.width;
    const y = Math.abs(ry) * c.height;
    const sz = 1 + (i % 4);
    g.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.045)" : "rgba(30,41,38,0.055)";
    g.fillRect(x, y, sz, sz);
  }

  // Concrete expansion joint lines (classic neighborhood slabs)
  g.strokeStyle = "rgba(42, 52, 49, 0.28)";
  g.lineWidth = 2;
  for (let ix = 1; ix < 7; ix++) {
    const px = (ix / 7) * c.width;
    g.beginPath();
    g.moveTo(px, 0);
    g.lineTo(px, c.height);
    g.stroke();
  }
  for (let iz = 1; iz < 4; iz++) {
    const py = (iz / 4) * c.height;
    g.beginPath();
    g.moveTo(0, py);
    g.lineTo(c.width, py);
    g.stroke();
  }

  // Slightly weathered painted End Zones (left Blue [-7..-5.2], right Red [5.2..7])
  const ezPx = (1.8 / 14) * c.width;
  g.fillStyle = "rgba(45, 102, 172, 0.56)";
  g.fillRect(6, 6, ezPx - 6, c.height - 12);
  g.fillStyle = "rgba(182, 68, 62, 0.56)";
  g.fillRect(c.width - ezPx, 6, ezPx - 6, c.height - 12);

  // Subtle paint wear scuffs over end zones & center
  for (let i = 0; i < 900; i++) {
    const x = Math.abs((Math.sin(i * 45.17) * 19341.7) % 1) * c.width;
    const y = Math.abs((Math.sin(i * 91.31) * 61523.3) % 1) * c.height;
    g.fillStyle = "rgba(108, 121, 117, 0.16)";
    g.fillRect(x, y, 3 + (i % 6), 2 + (i % 4));
  }

  // Regulatory white lines (slightly warm weathered park paint)
  g.strokeStyle = "rgba(244, 246, 238, 0.86)";
  g.lineWidth = 5;
  g.strokeRect(5, 5, c.width - 10, c.height - 10);

  // Center line
  g.beginPath();
  g.moveTo(c.width * 0.5, 5);
  g.lineTo(c.width * 0.5, c.height - 5);
  g.stroke();

  // End-zone lines
  g.beginPath();
  g.moveTo(ezPx, 5);
  g.lineTo(ezPx, c.height - 5);
  g.moveTo(c.width - ezPx, 5);
  g.lineTo(c.width - ezPx, c.height - 5);
  g.stroke();

  // Center circle & Bordonero creases
  const pxPerUnitX = c.width / 14;
  const pxPerUnitZ = c.height / 8;
  g.save();
  g.translate(c.width * 0.5, c.height * 0.5);
  g.scale(pxPerUnitX, pxPerUnitZ);
  g.lineWidth = 0.075;
  g.beginPath();
  g.arc(0, 0, 1.15, 0, Math.PI * 2);
  g.stroke();
  g.restore();

  for (const side of [-1, 1]) {
    g.save();
    const bx = (0.5 + (side * ARGOLLA_COURT.bordonX) / 14) * c.width;
    g.translate(bx, c.height * 0.5);
    g.scale(pxPerUnitX, pxPerUnitZ);
    g.lineWidth = 0.075;
    g.strokeStyle = side < 0 ? "rgba(191, 219, 254, 0.88)" : "rgba(254, 202, 202, 0.88)";
    g.beginPath();
    g.arc(0, 0, ARGOLLA_COURT.bordonCreaseR, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedPlancheCourtTex = tex;
  return tex;
}

function getParkLawnTexture() {
  if (cachedParkLawnTex) return cachedParkLawnTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#4d8c45";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) {
    const x = Math.abs((Math.sin(i * 19.73) * 31847.9) % 1) * 256;
    const y = Math.abs((Math.sin(i * 63.11) * 57123.4) % 1) * 256;
    g.fillStyle = i % 2 === 0 ? "rgba(96, 165, 76, 0.22)" : "rgba(45, 98, 44, 0.2)";
    g.fillRect(x, y, 3 + (i % 5), 3 + (i % 5));
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  tex.needsUpdate = true;
  cachedParkLawnTex = tex;
  return tex;
}

function getChainLinkTexture() {
  if (cachedChainLinkTex) return cachedChainLinkTex;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = "rgba(215, 226, 234, 0.58)";
  g.lineWidth = 2;
  for (let o = -64; o <= 64; o += 16) {
    g.beginPath();
    g.moveTo(o, 0);
    g.lineTo(o + 64, 64);
    g.stroke();
    g.beginPath();
    g.moveTo(o + 64, 0);
    g.lineTo(o, 64);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 2);
  tex.needsUpdate = true;
  cachedChainLinkTex = tex;
  return tex;
}

export function buildArgollaInstancedArena() {
  const arenaGroup = new THREE.Group();
  arenaGroup.position.set(0, 0, 0);

  const W = ARGOLLA_COURT.width; // 14
  const D = ARGOLLA_COURT.depth; // 8
  const HW = ARGOLLA_COURT.halfW; // 7
  const HD = ARGOLLA_COURT.halfD; // 4
  const dummy = new THREE.Object3D();

  // 1) Broad Parque El Bosque green lawn (~52×52 active park + 120×120 outer meadow so zero black void exists)
  const outerMeadow = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 120),
    new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.nature.grassDark), roughness: 0.94, metalness: 0.0 })
  );
  outerMeadow.rotation.x = -Math.PI / 2;
  outerMeadow.position.y = -0.065;
  arenaGroup.add(outerMeadow);

  const parkLawn = new THREE.Mesh(
    new THREE.PlaneGeometry(52, 52),
    new THREE.MeshStandardMaterial({
      map: getParkLawnTexture(),
      roughness: 0.92,
      metalness: 0.0,
    })
  );
  parkLawn.rotation.x = -Math.PI / 2;
  parkLawn.position.y = -0.045;
  arenaGroup.add(parkLawn);

  // Soft green Parque El Bosque rolling hills ring on the distant perimeter
  const hillGeo = new THREE.SphereGeometry(7.5, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const hillMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x3a7338), roughness: 0.94 });
  const hillCount = 14;
  const instancedHills = new THREE.InstancedMesh(hillGeo, hillMat, hillCount);
  for (let i = 0; i < hillCount; i++) {
    const ang = (i / hillCount) * Math.PI * 2;
    const rad = 36 + (i % 3) * 3.5;
    dummy.position.set(Math.cos(ang) * rad, -0.4, Math.sin(ang) * rad);
    dummy.rotation.set(0, ang, 0);
    dummy.scale.set(1.6 + (i % 2) * 0.4, 0.36 + (i % 3) * 0.12, 1.1);
    dummy.updateMatrix();
    instancedHills.setMatrixAt(i, dummy.matrix);
  }
  instancedHills.instanceMatrix.needsUpdate = true;
  arenaGroup.add(instancedHills);

  // 2) Park walkways (senderos de parque de concreto/piedra clara)
  const pathDefs = [
    { x: 0, z: -(HD + 2.15), sx: 46, sz: 1.45 }, // North park promenade
    { x: 0, z: HD + 2.15, sx: 46, sz: 1.45 }, // South park promenade
    { x: -(HW + 2.4), z: 0, sx: 1.5, sz: 46 }, // West park walkway
    { x: HW + 2.4, z: 0, sx: 1.5, sz: 46 }, // East park walkway
  ];
  const pathUnitGeo = new THREE.PlaneGeometry(1, 1);
  pathUnitGeo.rotateX(-Math.PI / 2);
  const pathMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0xc5beb0), roughness: 0.92 });
  const instancedPaths = new THREE.InstancedMesh(pathUnitGeo, pathMat, pathDefs.length);
  pathDefs.forEach((pd, i) => {
    dummy.position.set(pd.x, -0.032, pd.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(pd.sx, 1, pd.sz);
    dummy.updateMatrix();
    instancedPaths.setMatrixAt(i, dummy.matrix);
  });
  instancedPaths.instanceMatrix.needsUpdate = true;
  arenaGroup.add(instancedPaths);

  // 3) Concrete planché surround apron (also acts as raycast floor target)
  const apronMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(W + 3.4, D + 3.2),
    new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x9aa29f), roughness: 0.92, metalness: 0.02 })
  );
  apronMesh.rotation.x = -Math.PI / 2;
  apronMesh.position.y = -0.02;
  arenaGroup.add(apronMesh);

  // 4) Main 14×8 Planché de El Bosque weathered concrete court slab (top surface at y = 0)
  const courtSideMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x7c8683), roughness: 0.92 });
  const courtTopMat = new THREE.MeshStandardMaterial({
    map: getWeatheredPlancheTexture(),
    roughness: 0.88,
    metalness: 0.02,
  });
  const courtSlab = new THREE.Mesh(
    new THREE.BoxGeometry(W, 0.06, D),
    [courtSideMat, courtSideMat, courtTopMat, courtSideMat, courtSideMat, courtSideMat]
  );
  courtSlab.position.y = -0.03;
  arenaGroup.add(courtSlab);

  // 5) Simple Park Chain-Link Perimeter Fence (malla perimetral sencilla de parque)
  const fenceX = HW + 0.36;
  const fenceZ = HD + 0.36;
  const fenceH = 1.25;
  const chainMat = new THREE.MeshBasicMaterial({
    map: getChainLinkTexture(),
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // Full baseline chain-link backstops (behind Blue & Red Bordoneros) + corner sideline wings
  const meshPanels = [
    { x: -fenceX, z: 0, w: D + 0.72, h: fenceH, ry: Math.PI / 2 },
    { x: fenceX, z: 0, w: D + 0.72, h: fenceH, ry: Math.PI / 2 },
    { x: -HW + 1.1, z: -fenceZ, w: 2.9, h: 0.92, ry: 0 },
    { x: HW - 1.1, z: -fenceZ, w: 2.9, h: 0.92, ry: 0 },
    { x: -HW + 1.1, z: fenceZ, w: 2.9, h: 0.92, ry: 0 },
    { x: HW - 1.1, z: fenceZ, w: 2.9, h: 0.92, ry: 0 },
  ];
  meshPanels.forEach((mp) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(mp.w, mp.h), chainMat);
    p.position.set(mp.x, mp.h * 0.5, mp.z);
    p.rotation.y = mp.ry;
    arenaGroup.add(p);
  });

  // Galvanized steel fence posts & top horizontal pipe rails
  const postSpecs = [];
  for (let z = -fenceZ; z <= fenceZ + 0.01; z += 2.18) {
    postSpecs.push({ x: -fenceX, z, h: fenceH }, { x: fenceX, z, h: fenceH });
  }
  for (const sx of [-HW + 2.55, -HW + 1.1, HW - 1.1, HW - 2.55]) {
    postSpecs.push({ x: sx, z: -fenceZ, h: 0.92 }, { x: sx, z: fenceZ, h: 0.92 });
  }
  const galvMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.45 });
  const postGeo = new THREE.CylinderGeometry(0.042, 0.046, 1, 8);
  const instancedPosts = new THREE.InstancedMesh(postGeo, galvMat, postSpecs.length);
  postSpecs.forEach((ps, i) => {
    dummy.position.set(ps.x, ps.h * 0.5, ps.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, ps.h, 1);
    dummy.updateMatrix();
    instancedPosts.setMatrixAt(i, dummy.matrix);
  });
  instancedPosts.instanceMatrix.needsUpdate = true;
  arenaGroup.add(instancedPosts);

  const railGeo = new THREE.BoxGeometry(1, 0.05, 0.05);
  const instancedRails = new THREE.InstancedMesh(railGeo, galvMat, meshPanels.length);
  meshPanels.forEach((mp, i) => {
    dummy.position.set(mp.x, mp.h, mp.z);
    dummy.rotation.set(0, mp.ry, 0);
    dummy.scale.set(mp.w, 1, 1);
    dummy.updateMatrix();
    instancedRails.setMatrixAt(i, dummy.matrix);
  });
  instancedRails.instanceMatrix.needsUpdate = true;
  arenaGroup.add(instancedRails);

  // Low concrete park curb along entire court apron edge
  const curbMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.roads.curb), roughness: 0.92 });
  const curbDefs = [
    { x: 0, z: -(HD + 0.14), sx: W + 0.36, sy: 0.1, sz: 0.12 },
    { x: 0, z: HD + 0.14, sx: W + 0.36, sy: 0.1, sz: 0.12 },
    { x: -(HW + 0.14), z: 0, sx: 0.12, sy: 0.1, sz: D + 0.28 },
    { x: HW + 0.14, z: 0, sx: 0.12, sy: 0.1, sz: D + 0.28 },
  ];
  const instancedCurbs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), curbMat, curbDefs.length);
  curbDefs.forEach((cd, i) => {
    dummy.position.set(cd.x, cd.sy * 0.5, cd.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(cd.sx, cd.sy, cd.sz);
    dummy.updateMatrix();
    instancedCurbs.setMatrixAt(i, dummy.matrix);
  });
  instancedCurbs.instanceMatrix.needsUpdate = true;
  arenaGroup.add(instancedCurbs);

  // 6) Classic Wood & Concrete Park Benches (bancas de madera y concreto de El Bosque)
  const benchSpecs = [
    { x: -2.4, z: -(HD + 0.95) },
    { x: 2.4, z: -(HD + 0.95) },
    { x: -2.4, z: HD + 0.95 },
    { x: 2.4, z: HD + 0.95 },
  ];
  const woodMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.camp.wood), roughness: 0.90 });
  const concreteBenchMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x9ca3af), roughness: 0.92 });
  const instancedSeats = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.08, 0.48), woodMat, benchSpecs.length);
  const instancedBacks = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.26, 0.07), woodMat, benchSpecs.length);
  const instancedLegs = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.18, 0.38, 0.46),
    concreteBenchMat,
    benchSpecs.length * 2
  );

  benchSpecs.forEach((b, idx) => {
    dummy.position.set(b.x, 0.38, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    instancedSeats.setMatrixAt(idx, dummy.matrix);

    const backZ = b.z < 0 ? b.z - 0.21 : b.z + 0.21;
    dummy.position.set(b.x, 0.62, backZ);
    dummy.updateMatrix();
    instancedBacks.setMatrixAt(idx, dummy.matrix);

    [-0.95, 0.95].forEach((ox, lIdx) => {
      dummy.position.set(b.x + ox, 0.19, b.z);
      dummy.updateMatrix();
      instancedLegs.setMatrixAt(idx * 2 + lIdx, dummy.matrix);
    });
  });
  instancedSeats.instanceMatrix.needsUpdate = true;
  instancedBacks.instanceMatrix.needsUpdate = true;
  instancedLegs.instanceMatrix.needsUpdate = true;
  arenaGroup.add(instancedSeats, instancedBacks, instancedLegs);

  // 7) Stylized Parque El Bosque Perimeter Trees & Bushes (outside paths, ~45×45 park frame)
  const treeSpots = [
    { x: -12.5, z: -8.8, s: 1.15 },
    { x: -7.5, z: -9.6, s: 0.95 },
    { x: -2.2, z: -10.4, s: 1.25 },
    { x: 3.4, z: -10.1, s: 1.05 },
    { x: 8.6, z: -9.4, s: 1.18 },
    { x: 13.2, z: -8.5, s: 1.0 },
    { x: -13.4, z: -3.6, s: 1.2 },
    { x: -13.8, z: 2.8, s: 1.05 },
    { x: 13.6, z: -3.2, s: 1.1 },
    { x: 14.0, z: 3.1, s: 1.22 },
    { x: -12.2, z: 8.8, s: 1.1 },
    { x: -6.8, z: 9.8, s: 0.92 },
    { x: 6.8, z: 9.8, s: 0.96 },
    { x: 12.4, z: 8.7, s: 1.15 },
    { x: -18.5, z: -14.5, s: 1.35 },
    { x: -9.5, z: -16.8, s: 1.28 },
    { x: 0.5, z: -17.5, s: 1.4 },
    { x: 10.5, z: -16.2, s: 1.3 },
    { x: 18.8, z: -14.0, s: 1.35 },
    { x: -19.2, z: 0.4, s: 1.32 },
    { x: 19.4, z: -0.5, s: 1.38 },
    { x: -18.0, z: 14.5, s: 1.3 },
    { x: -5.0, z: 16.5, s: 1.25 },
    { x: 7.5, z: 16.2, s: 1.28 },
    { x: 18.2, z: 14.2, s: 1.34 },
  ];

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.55, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.nature.bark), roughness: 0.92 });
  const crownLowerGeo = new THREE.IcosahedronGeometry(1.18, 1);
  const crownLowerMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x2f7032), roughness: 0.90 });
  const crownTopGeo = new THREE.IcosahedronGeometry(0.88, 1);
  const crownTopMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.nature.foliage), roughness: 0.88 });

  const trunksMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
  const crownsLowerMesh = new THREE.InstancedMesh(crownLowerGeo, crownLowerMat, treeSpots.length);
  const crownsTopMesh = new THREE.InstancedMesh(crownTopGeo, crownTopMat, treeSpots.length);

  treeSpots.forEach((t, i) => {
    dummy.position.set(t.x, 0.75 * t.s, t.z);
    dummy.rotation.set(0, i * 0.7, 0);
    dummy.scale.set(t.s, t.s, t.s);
    dummy.updateMatrix();
    trunksMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, 1.95 * t.s, t.z);
    dummy.scale.set(t.s * 1.12, t.s * 0.92, t.s * 1.12);
    dummy.updateMatrix();
    crownsLowerMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x + 0.18 * t.s, 2.68 * t.s, t.z - 0.12 * t.s);
    dummy.scale.set(t.s, t.s * 0.95, t.s);
    dummy.updateMatrix();
    crownsTopMesh.setMatrixAt(i, dummy.matrix);
  });
  trunksMesh.instanceMatrix.needsUpdate = true;
  crownsLowerMesh.instanceMatrix.needsUpdate = true;
  crownsTopMesh.instanceMatrix.needsUpdate = true;
  arenaGroup.add(trunksMesh, crownsLowerMesh, crownsTopMesh);

  // Low ornamental park bushes bordering the walkways
  const bushSpots = [
    { x: -6.2, z: -7.2, s: 0.85 },
    { x: 0.0, z: -7.3, s: 0.95 },
    { x: 6.2, z: -7.2, s: 0.85 },
    { x: -6.2, z: 7.2, s: 0.85 },
    { x: 6.2, z: 7.2, s: 0.85 },
    { x: -10.6, z: -5.4, s: 0.9 },
    { x: -10.6, z: 5.4, s: 0.9 },
    { x: 10.6, z: -5.4, s: 0.9 },
    { x: 10.6, z: 5.4, s: 0.9 },
  ];
  const bushGeo = new THREE.IcosahedronGeometry(0.55, 1);
  const bushMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(0x3b7d36), roughness: 0.90 });
  const instancedBushes = new THREE.InstancedMesh(bushGeo, bushMat, bushSpots.length);
  bushSpots.forEach((bs, i) => {
    dummy.position.set(bs.x, 0.28 * bs.s, bs.z);
    dummy.rotation.set(0, i * 1.1, 0);
    dummy.scale.set(bs.s * 1.25, bs.s * 0.78, bs.s * 1.1);
    dummy.updateMatrix();
    instancedBushes.setMatrixAt(i, dummy.matrix);
  });
  instancedBushes.instanceMatrix.needsUpdate = true;
  arenaGroup.add(instancedBushes);

  return { arenaGroup, floorMesh: parkLawn };
}

export function buildAimArrowIndicator() {
  const root = new THREE.Group();
  root.position.y = 0.026;
  root.visible = false;

  const shaftGroup = new THREE.Group();
  const shaftMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const shaftMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 1), shaftMat);
  shaftMesh.rotation.x = -Math.PI / 2;
  shaftMesh.position.z = 0.5;
  shaftGroup.add(shaftMesh);

  const headShape = new THREE.BufferGeometry();
  headShape.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [-0.36, 0, 0, 0.36, 0, 0, 0, 0, 0.58],
      3
    )
  );
  headShape.computeVertexNormals();
  const headMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const headMesh = new THREE.Mesh(headShape, headMat);

  const reticleMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const reticleRing = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.46, 28), reticleMat);
  reticleRing.rotation.x = -Math.PI / 2;

  root.add(shaftGroup, headMesh, reticleRing);
  return { root, shaftGroup, shaftMat, headMesh, headMat, reticleRing };
}
