import * as THREE from "three";
import { createScoutAvatar, getGroupScarfColors } from "./avatarFactory.js";
import {
  getSoftSparkTexture,
  getStoneMasonryMaps,
  getWoodPlankMaps,
} from "./proceduralTextures.js";
import {
  WORLD_PALETTE,
  clampAlbedoHex,
  getContactShadowPlaneGeo,
  getContactShadowMaterial,
} from "./artDirection.js";

// --- ZONES & CENTRAL PARK BASE CAMP PROPS (Diorama Tico Vivo Craftsmanship) ---

let cachedTentCanvasTex = null;
let tentCanvasTexInit = false;

/**
 * Shared 128x128 procedural warm woven scout tent canvas texture (weave + ridge/hem stitch + subtle vertical AO).
 * Node-safe: returns null when document/canvas 2D context is unavailable.
 */
function getTentCanvasTexture() {
  if (tentCanvasTexInit) return cachedTentCanvasTex;
  tentCanvasTexInit = true;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#f4efe4";
  ctx.fillRect(0, 0, size, size);

  // Subtle cross-woven cotton canvas grain
  for (let y = 0; y < size; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? "rgba(62, 48, 30, 0.055)" : "rgba(255, 252, 244, 0.06)";
    ctx.fillRect(0, y, size, 1);
  }
  for (let x = 0; x < size; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? "rgba(62, 48, 30, 0.045)" : "rgba(255, 252, 244, 0.05)";
    ctx.fillRect(x, 0, 1, size);
  }

  // Stitched canvas panel seams & subtle fold highlights
  for (const sx of [32, 64, 96]) {
    ctx.fillStyle = "rgba(48, 36, 22, 0.14)";
    ctx.fillRect(sx, 0, 1, size);
    ctx.fillStyle = "rgba(255, 252, 244, 0.16)";
    ctx.fillRect(sx + 1, 0, 1, size);
  }

  // Soft vertical ground-contact AO gradient along bottom hem
  const gGrad = ctx.createLinearGradient(0, 0, 0, size);
  gGrad.addColorStop(0.0, "rgba(255, 252, 240, 0.10)");
  gGrad.addColorStop(0.72, "rgba(0, 0, 0, 0.0)");
  gGrad.addColorStop(1.0, "rgba(38, 30, 20, 0.24)");
  ctx.fillStyle = gGrad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 2;
  cachedTentCanvasTex = tex;
  return tex;
}

function addContactShadow(group, radiusX, radiusZ = radiusX, opacity = 0.42) {
  const mat = getContactShadowMaterial({ opacity, polygonOffset: true });
  const mesh = new THREE.Mesh(getContactShadowPlaneGeo(), mat);
  mesh.scale.set(radiusX * 2, 1, radiusZ * 2);
  mesh.position.y = 0.006;
  mesh.renderOrder = 1;
  mesh.raycast = () => {};
  group.add(mesh);
  return mesh;
}

export function buildCampfireBaseProp() {
  const g = new THREE.Group();
  const stoneMaps = getStoneMasonryMaps();
  const woodMaps = getWoodPlankMaps();

  addContactShadow(g, 0.36, 0.36, 0.44);

  // 1) Ring of 10 sculpted river stones with stone masonry map & warm-cool mineral variation
  const stoneMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.plinths.concrete),
    map: stoneMaps?.map || null,
    roughness: 0.88,
    metalness: 0.04,
    bumpMap: stoneMaps?.bumpMap || null,
    bumpScale: 0.016,
  });
  const warmStoneMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(0x9a9387),
    map: stoneMaps?.map || null,
    roughness: 0.90,
    metalness: 0.03,
    bumpMap: stoneMaps?.bumpMap || null,
    bumpScale: 0.016,
  });
  const stoneGeo = new THREE.IcosahedronGeometry(0.052, 1);
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2;
    const r = 0.205 + (i % 2 === 0 ? 0.01 : -0.008);
    const stone = new THREE.Mesh(stoneGeo, i % 3 === 0 ? warmStoneMat : stoneMat);
    stone.position.set(Math.cos(ang) * r, 0.034, Math.sin(ang) * r);
    stone.scale.set(1.16, 0.68 + (i % 3) * 0.1, 0.95);
    stone.rotation.set(i * 0.35, ang + 0.3, (i % 2) * 0.22);
    stone.castShadow = true;
    stone.receiveShadow = true;
    g.add(stone);
  }

  // 2) Glowing ember & ash pit bed
  const ashMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.plinths.darkConcrete),
    emissive: WORLD_PALETTE.camp.fire,
    emissiveIntensity: 0.95,
    roughness: 0.92,
  });
  const emberBed = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.165, 0.024, 12), ashMat);
  emberBed.position.y = 0.014;
  emberBed.receiveShadow = true;
  g.add(emberBed);

  // 3) Pyramid of 4 crossed firewood logs with wood plank texture & bump
  const logMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.camp.wood),
    map: woodMaps?.map || null,
    roughness: 0.88,
    bumpMap: woodMaps?.bumpMap || null,
    bumpScale: 0.015,
  });
  const logGeo = new THREE.CylinderGeometry(0.024, 0.03, 0.28, 7);
  for (let i = 0; i < 4; i++) {
    const log = new THREE.Mesh(logGeo, logMat);
    const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    log.position.set(Math.cos(ang) * 0.045, 0.068, Math.sin(ang) * 0.045);
    log.rotation.order = "YXZ";
    log.rotation.y = ang;
    log.rotation.z = 1.05;
    log.castShadow = true;
    g.add(log);
  }

  // 4) Dual-layer animated Scout campfire flames
  const outerFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.115, 0.28, 8),
    new THREE.MeshStandardMaterial({
      color: WORLD_PALETTE.camp.fire,
      emissive: WORLD_PALETTE.camp.fire,
      emissiveIntensity: 1.55,
      roughness: 0.4,
    })
  );
  outerFlame.position.y = 0.175;
  g.add(outerFlame);

  const innerFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.062, 0.19, 7),
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 1.9,
      roughness: 0.25,
    })
  );
  innerFlame.position.y = 0.155;
  g.add(innerFlame);

  // 5) Rising embers/sparks particle system (18 sparks, zero per-frame allocation)
  const sparkCount = 18;
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkSeeds = new Float32Array(sparkCount * 3);
  for (let i = 0; i < sparkCount; i++) {
    sparkSeeds[i * 3] = (i / sparkCount) * 6.283; // phase
    sparkSeeds[i * 3 + 1] = 0.35 + ((i * 37) % 10) * 0.055; // speed
    sparkSeeds[i * 3 + 2] = 0.04 + ((i * 53) % 7) * 0.015; // swirl radius
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = new THREE.PointsMaterial({
    size: 0.048,
    map: getSoftSparkTexture(),
    color: 0xffb347,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  g.add(sparks);

  // 6) Detailed Scout flagpole beside campfire (collar + wooden pole + finial + pennant)
  const poleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.04, 8), stoneMat);
  poleBase.position.set(-0.34, 0.02, -0.22);
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.018, 0.76, 8),
    new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.camp.wood), map: woodMaps?.map || null, roughness: 0.86, bumpMap: woodMaps?.bumpMap || null, bumpScale: 0.010 })
  );
  pole.position.set(-0.34, 0.38, -0.22);
  pole.castShadow = true;
  const finial = new THREE.Mesh(
    new THREE.SphereGeometry(0.026, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.65, roughness: 0.28 })
  );
  finial.position.set(-0.34, 0.77, -0.22);
  const flag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 0.16),
    new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.nature.foliage), roughness: 0.9, side: THREE.DoubleSide })
  );
  flag.position.set(-0.19, 0.65, -0.22);
  g.add(poleBase, pole, finial, flag);

  g.scale.setScalar(0.68);
  g.userData.flameMesh = outerFlame;
  g.userData.innerFlameMesh = innerFlame;
  g.userData.emberMat = ashMat;
  g.userData.updateSparks = (elapsed) => {
    const posAttr = sparkGeo.attributes.position;
    for (let i = 0; i < sparkCount; i++) {
      const phase = sparkSeeds[i * 3];
      const spd = sparkSeeds[i * 3 + 1];
      const rad = sparkSeeds[i * 3 + 2];
      const life = ((elapsed * spd + phase * 0.19) % 1.0);
      const ang = phase + elapsed * 1.9;
      posAttr.array[i * 3] = Math.cos(ang) * rad * (0.4 + life * 0.9);
      posAttr.array[i * 3 + 1] = 0.12 + life * 0.52;
      posAttr.array[i * 3 + 2] = Math.sin(ang) * rad * (0.4 + life * 0.9);
    }
    posAttr.needsUpdate = true;
    innerFlame.scale.y = 0.88 + Math.sin(elapsed * 14.5) * 0.18;
    innerFlame.scale.x = 0.92 + Math.cos(elapsed * 11.2) * 0.12;
    ashMat.emissiveIntensity = 0.65 + Math.sin(elapsed * 5.2) * 0.22;
    flag.rotation.y = Math.sin(elapsed * 3.1) * 0.14;
  };

  return { group: g, flameMesh: outerFlame, baseCampGroup: g };
}

function createScoutWaypointTotem(zoneId) {
  const g = new THREE.Group();
  const stoneMaps = getStoneMasonryMaps();
  const woodMaps = getWoodPlankMaps();
  const stoneMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.plinths.concrete),
    map: stoneMaps?.map || null,
    roughness: 0.88,
    bumpMap: stoneMaps?.bumpMap || null,
    bumpScale: 0.012,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.camp.wood),
    map: woodMaps?.map || null,
    roughness: 0.86,
    bumpMap: woodMaps?.bumpMap || null,
    bumpScale: 0.012,
  });
  const ironMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.plinths.darkConcrete), roughness: 0.5, metalness: 0.55 });

  // Stone base plinth + carved post + lantern cage
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.082, 0.045, 6), stoneMat);
  base.position.y = 0.0225;
  base.castShadow = false;
  base.receiveShadow = true;

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, 0.16, 6), woodMat);
  post.position.y = 0.115;
  post.castShadow = false;

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.045, 6), ironMat);
  cap.position.y = 0.268;
  cap.castShadow = false;

  const gemColor = zoneId === "fogon" ? 0xfb923c : 0xfbbf24;
  const gemMat = new THREE.MeshStandardMaterial({
    color: gemColor,
    emissive: gemColor,
    emissiveIntensity: 0.95,
    roughness: 0.22,
    metalness: 0.15,
  });
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.044, 0), gemMat);
  gem.position.y = 0.215;

  g.add(base, post, gem, cap);
  g.scale.setScalar(0.84);
  return { totem: g, gem };
}

export function createZoneMarkers({
  scene,
  terrainBounds,
  mapCenter,
  mapSize,
  zones,
  state,
  markersLayer,
  findNearestWalkable,
  walkPlayerTo,
  selectZone,
  zoneWorldPositions = new Map(),
  zoneCampProps = new Map(),
  markerElements = new Map(),
}) {
  let campFlameMesh = null;
  let baseCampGroup = null;
  if (!terrainBounds) {
    return { zoneWorldPositions, zoneCampProps, markerElements, campFlameMesh, baseCampGroup };
  }

  const woodMaps = getWoodPlankMaps();
  const totemGems = [];

  zones.forEach((zone, idx) => {
    const rawX = mapCenter.x + zone.posRatio.x * mapSize.x;
    const rawZ = mapCenter.z + zone.posRatio.z * mapSize.z;
    const walkablePos = findNearestWalkable(rawX, rawZ, 5.5);
    const worldPos = new THREE.Vector3(walkablePos.x, walkablePos.y + 0.22, walkablePos.z);
    zoneWorldPositions.set(zone.id, worldPos);

    // Central Park always displays the Base Campfire
    if (zone.id === "fogon") {
      const built = buildCampfireBaseProp();
      campFlameMesh = built.flameMesh;
      baseCampGroup = built.baseCampGroup;
      built.group.position.set(walkablePos.x, walkablePos.y, walkablePos.z);
      scene.add(built.group);
    }

    // Scout Waypoint Totem anchored cleanly on ground (offset slightly for fogon so it sits beside campfire)
    const beaconOffsetX = zone.id === "fogon" ? 0.34 : 0;
    const beaconOffsetZ = zone.id === "fogon" ? 0.26 : 0;
    const bx = walkablePos.x + beaconOffsetX;
    const bz = walkablePos.z + beaconOffsetZ;
    const { totem, gem } = createScoutWaypointTotem(zone.id);
    totem.position.set(bx, walkablePos.y, bz);
    scene.add(totem);
    totemGems.push({ gem, phase: idx * 1.3 });

    // Composite Scout Victory Pennant Totem unlocked when mission is completed
    const propGroup = new THREE.Group();
    propGroup.position.set(walkablePos.x + 0.16, walkablePos.y, walkablePos.z - 0.14);
    const staff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.015, 0.42, 6),
      new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.camp.wood), roughness: 0.9, bumpMap: woodMaps?.bumpMap || null, bumpScale: 0.008 })
    );
    staff.position.y = 0.21;
    staff.castShadow = true;
    const flagCol = zone.id === "fogon" ? WORLD_PALETTE.camp.fire : WORLD_PALETTE.camp.scarf;
    const pennant = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.26, 4),
      new THREE.MeshStandardMaterial({
        color: clampAlbedoHex(flagCol),
        emissive: zone.id === "fogon" ? WORLD_PALETTE.camp.fire : WORLD_PALETTE.nature.foliage,
        emissiveIntensity: 0.55,
        roughness: 0.88,
      })
    );
    pennant.position.set(0.06, 0.34, 0);
    pennant.rotation.z = -Math.PI * 0.5;
    const crest = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.036, 0),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.7, metalness: 0.5, roughness: 0.25 })
    );
    crest.position.y = 0.435;
    propGroup.add(staff, pennant, crest);
    propGroup.visible = state.completedZones.includes(zone.id);
    scene.add(propGroup);
    zoneCampProps.set(zone.id, propGroup);

    const el = document.createElement("button");
    el.className = "zone-marker";
    el.innerHTML = `<span>${zone.icon}</span><span>${zone.badgeName}</span>`;
    el.addEventListener("click", () => {
      walkPlayerTo(walkablePos.x, walkablePos.z, false);
      selectZone(zone.id);
    });
    markersLayer.appendChild(el);
    markerElements.set(zone.id, el);
  });

  if (baseCampGroup) {
    baseCampGroup.userData.updateTotemGems = (elapsed) => {
      for (let i = 0; i < totemGems.length; i++) {
        const tg = totemGems[i];
        tg.gem.rotation.y = elapsed * 1.4 + tg.phase;
        tg.gem.position.y = 0.215 + Math.sin(elapsed * 2.6 + tg.phase) * 0.012;
      }
    };
  }

  return { zoneWorldPositions, zoneCampProps, markerElements, campFlameMesh, baseCampGroup };
}

// --- FASE 2: 3D CAMPAMENTO BASE UPGRADES (UNLOCKED BY GROUP MISSIONS) ---
function createAFrameTent(canvasHex, trimHex, woodMaps) {
  const tent = new THREE.Group();
  addContactShadow(tent, 0.24, 0.26, 0.36);

  // Ground moisture tarp
  const tarp = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.01, 0.36),
    new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.plinths.darkConcrete), roughness: 0.92 })
  );
  tarp.position.y = 0.005;
  tarp.receiveShadow = true;
  tent.add(tarp);

  // Real triangular A-frame prism using ExtrudeGeometry along Z
  const shape = new THREE.Shape();
  shape.moveTo(-0.145, 0);
  shape.lineTo(0, 0.23);
  shape.lineTo(0.145, 0);
  shape.closePath();

  const tentGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.32,
    bevelEnabled: false,
  });
  tentGeo.translate(0, 0.008, -0.16);
  const tentCanvasTex = getTentCanvasTexture();
  const tentMesh = new THREE.Mesh(
    tentGeo,
    new THREE.MeshStandardMaterial({
      color: clampAlbedoHex(canvasHex),
      map: tentCanvasTex,
      roughness: 0.88,
      metalness: 0.01,
    })
  );
  tentMesh.castShadow = true;
  tentMesh.receiveShadow = true;
  tent.add(tentMesh);

  // Darker open entrance triangle at front (+Z)
  const doorShape = new THREE.Shape();
  doorShape.moveTo(-0.075, 0.01);
  doorShape.lineTo(0, 0.175);
  doorShape.lineTo(0.075, 0.01);
  doorShape.closePath();
  const doorGeo = new THREE.ShapeGeometry(doorShape);
  const door = new THREE.Mesh(
    doorGeo,
    new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.plinths.shadowSkirt), roughness: 0.94, side: THREE.DoubleSide })
  );
  door.position.set(0, 0.008, 0.162);
  tent.add(door);

  // Rolled-back front canopy flaps in trim color
  const flapGeo = new THREE.BoxGeometry(0.025, 0.17, 0.02);
  const flapMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(trimHex), roughness: 0.9 });
  const flapL = new THREE.Mesh(flapGeo, flapMat);
  flapL.position.set(-0.056, 0.095, 0.165);
  flapL.rotation.z = -0.34;
  const flapR = new THREE.Mesh(flapGeo, flapMat);
  flapR.position.set(0.056, 0.095, 0.165);
  flapR.rotation.z = 0.34;
  tent.add(flapL, flapR);

  // Wooden ridge pole + front/rear upright poles
  const poleMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.camp.wood),
    map: woodMaps?.map || null,
    roughness: 0.86,
    bumpMap: woodMaps?.bumpMap || null,
    bumpScale: 0.010,
  });
  const ridgePole = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.38, 6), poleMat);
  ridgePole.rotation.x = Math.PI * 0.5;
  ridgePole.position.set(0, 0.238, 0);
  ridgePole.castShadow = true;
  tent.add(ridgePole);

  const uprightGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.24, 6);
  const upFront = new THREE.Mesh(uprightGeo, poleMat);
  upFront.position.set(0, 0.125, 0.17);
  const upBack = new THREE.Mesh(uprightGeo, poleMat);
  upBack.position.set(0, 0.125, -0.17);
  tent.add(upFront, upBack);

  // 4 corner tent stakes/pegs
  const pegMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 });
  const pegGeo = new THREE.CylinderGeometry(0.006, 0.004, 0.04, 5);
  [
    [-0.17, 0.16],
    [0.17, 0.16],
    [-0.17, -0.16],
    [0.17, -0.16],
  ].forEach(([px, pz]) => {
    const peg = new THREE.Mesh(pegGeo, pegMat);
    peg.position.set(px, 0.018, pz);
    peg.rotation.z = px > 0 ? -0.35 : 0.35;
    tent.add(peg);
  });

  return tent;
}

export function createCampUpgrades({
  scene,
  zoneWorldPositions,
  findNearestWalkable,
  groupMissions,
  state,
  campUpgradeMeshes = new Map(),
}) {
  const baseCamp = zoneWorldPositions.get("fogon") || findNearestWalkable(-2.2, -1.2);
  const bx = baseCamp.x;
  const bz = baseCamp.z;
  const woodMaps = getWoodPlankMaps();
  const stoneMaps = getStoneMasonryMaps();

  // 1) Pioneer Wooden Gate (Portón Pionero con amarres y faroles)
  const gatePos = findNearestWalkable(bx + 0.55, bz + 0.55, 2.0);
  const gateGroup = new THREE.Group();
  gateGroup.name = "camp_gateGroup";
  gateGroup.position.copy(gatePos);
  addContactShadow(gateGroup, 0.38, 0.18, 0.36);

  const logMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.camp.wood),
    map: woodMaps?.map || null,
    roughness: 0.86,
    bumpMap: woodMaps?.bumpMap || null,
    bumpScale: 0.014,
  });
  const ropeMat = new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.camp.rope), roughness: 0.92 });
  const stonePadMat = new THREE.MeshStandardMaterial({
    color: clampAlbedoHex(WORLD_PALETTE.plinths.concrete),
    map: stoneMaps?.map || null,
    roughness: 0.88,
    bumpMap: stoneMaps?.bumpMap || null,
    bumpScale: 0.012,
  });

  [-0.24, 0.24].forEach((px) => {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.032, 7), stonePadMat);
    pad.position.set(px, 0.016, 0);
    pad.receiveShadow = true;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.031, 0.48, 8), logMat);
    post.position.set(px, 0.24, 0);
    post.castShadow = true;
    // Rope lashing ring at top joint
    const lashing = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.008, 6, 10), ropeMat);
    lashing.rotation.x = Math.PI * 0.5;
    lashing.position.set(px, 0.4, 0);
    // Warm pioneer gate lantern orb
    const lantern = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: 0.85, roughness: 0.25 })
    );
    lantern.position.set(px, 0.49, 0.03);
    gateGroup.add(pad, post, lashing, lantern);
  });

  // Diagonal pioneer side braces
  [-1, 1].forEach((dir) => {
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.24, 6), logMat);
    brace.position.set(dir * 0.16, 0.34, 0);
    brace.rotation.z = dir * 0.78;
    brace.castShadow = true;
    gateGroup.add(brace);
  });

  const crossBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.62, 8), logMat);
  crossBeam.rotation.z = Math.PI / 2;
  crossBeam.position.set(0, 0.41, 0);
  crossBeam.castShadow = true;
  const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.028, 0.075), new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.nature.foliage), roughness: 0.9 }));
  ridgeCap.position.set(0, 0.445, 0);
  ridgeCap.castShadow = true;

  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.105, 0.018),
    new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.camp.scarf), roughness: 0.9 })
  );
  banner.position.set(0, 0.325, 0.018);
  banner.castShadow = true;
  gateGroup.add(crossBeam, ridgeCap, banner);
  gateGroup.visible = false;
  scene.add(gateGroup);
  campUpgradeMeshes.set("gate", gateGroup);

  // 2) Scout A-Frame Tents (2 tiendas A-frame reales con cumbrera, abertura y estacas)
  const tentPos = findNearestWalkable(bx - 0.65, bz + 0.35, 2.0);
  const tentsGroup = new THREE.Group();
  tentsGroup.name = "camp_tentsGroup";
  tentsGroup.position.copy(tentPos);
  const tent1 = createAFrameTent(WORLD_PALETTE.camp.canvas, WORLD_PALETTE.camp.scarf, woodMaps);
  tent1.position.set(-0.2, 0, 0.05);
  tent1.rotation.y = 0.35;
  const tent2 = createAFrameTent(WORLD_PALETTE.camp.rope, WORLD_PALETTE.nature.grassDark, woodMaps);
  tent2.position.set(0.21, 0, -0.09);
  tent2.rotation.y = -0.28;
  tentsGroup.add(tent1, tent2);
  tentsGroup.visible = false;
  scene.add(tentsGroup);
  campUpgradeMeshes.set("tents", tentsGroup);

  // 3) Community Recycling Station (Base de piedra, techo de madera y 3 contenedores con tapa)
  const recPos = findNearestWalkable(bx + 0.6, bz - 0.45, 2.0);
  const recGroup = new THREE.Group();
  recGroup.name = "camp_recGroup";
  recGroup.position.copy(recPos);
  addContactShadow(recGroup, 0.28, 0.18, 0.35);

  const concretePad = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.022, 0.2),
    stonePadMat
  );
  concretePad.position.y = 0.011;
  concretePad.receiveShadow = true;
  recGroup.add(concretePad);

  // Wooden shelter frame + pitched roof
  [-0.18, 0.18].forEach((px) => {
    const sPost = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.24, 6), logMat);
    sPost.position.set(px, 0.13, -0.075);
    sPost.castShadow = true;
    recGroup.add(sPost);
  });
  const shelterRoof = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.02, 0.21),
    new THREE.MeshStandardMaterial({ color: clampAlbedoHex(WORLD_PALETTE.camp.wood), roughness: 0.9, bumpMap: woodMaps?.bumpMap || null, bumpScale: 0.01 })
  );
  shelterRoof.position.set(0, 0.245, -0.005);
  shelterRoof.rotation.x = 0.16;
  shelterRoof.castShadow = true;
  recGroup.add(shelterRoof);

  const binConfigs = [
    { body: 0x2563eb, lid: 0x1d4ed8 },
    { body: 0x16a34a, lid: 0x15803d },
    { body: 0xeab308, lid: 0xca8a04 },
  ];
  const badgeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  binConfigs.forEach((cfg, i) => {
    const bxOff = (i - 1) * 0.115;
    const bin = new THREE.Mesh(
      new THREE.BoxGeometry(0.088, 0.13, 0.088),
      new THREE.MeshStandardMaterial({ color: cfg.body, roughness: 0.55 })
    );
    bin.position.set(bxOff, 0.085, 0.01);
    bin.castShadow = true;
    const lid = new THREE.Mesh(
      new THREE.BoxGeometry(0.096, 0.02, 0.096),
      new THREE.MeshStandardMaterial({ color: cfg.lid, roughness: 0.45 })
    );
    lid.position.set(bxOff, 0.158, 0.01);
    lid.castShadow = true;
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.044, 0.008), badgeMat);
    badge.position.set(bxOff, 0.095, 0.056);
    recGroup.add(bin, lid, badge);
  });
  recGroup.visible = false;
  scene.add(recGroup);
  campUpgradeMeshes.set("recycling", recGroup);

  if (groupMissions && state) {
    syncCampUpgrades({ groupMissions, state, campUpgradeMeshes });
  }

  return campUpgradeMeshes;
}

export function syncCampUpgrades({ groupMissions, state, campUpgradeMeshes }) {
  groupMissions.forEach((gm) => {
    const mesh = campUpgradeMeshes.get(gm.campUpgrade);
    if (!mesh) return;
    const count = (state.groupMissionProgress && state.groupMissionProgress[gm.id]) || 0;
    mesh.visible = count >= gm.targetContributions;
  });
}

export function createSimulatedPeers({
  scene,
  terrainBounds,
  mapCenter,
  mapSize,
  simulatedPeers,
  branchColors,
  state,
  markersLayer,
  findNearestWalkable,
  peerActors = [],
}) {
  if (!terrainBounds) return peerActors;

  const scarfColors = getGroupScarfColors(state);
  simulatedPeers.forEach((p, idx) => {
    const rawX = mapCenter.x + p.posRatio.x * mapSize.x;
    const rawZ = mapCenter.z + p.posRatio.z * mapSize.z;
    const startPos = findNearestWalkable(rawX, rawZ, 5.0);
    const peerAvatarType =
      p.name.startsWith("Sofía") || p.name.startsWith("Valeria") ? "guia" : "scout";

    const mesh = createScoutAvatar(branchColors[p.branch], false, {
      avatarType: peerAvatarType,
      scarfPrimary: scarfColors.primary,
      scarfBorder: scarfColors.border,
    });
    mesh.position.copy(startPos);
    scene.add(mesh);

    const branchShort = {
      manada: "MANADA",
      tropa: "TROPA",
      caminantes: "TSÚRI",
      rovers: "ROVERS",
    };
    const label = document.createElement("div");
    label.className = "peer-label";
    label.innerHTML = `<span class="peer-short-name">${p.name}</span><span class="peer-branch-tag"> • ${branchShort[p.branch] || p.branch.toUpperCase()}</span>`;
    markersLayer.appendChild(label);

    peerActors.push({
      mesh,
      label,
      origin: startPos.clone(),
      current: startPos.clone(),
      phase: idx * 2.1,
    });
  });

  return peerActors;
}
