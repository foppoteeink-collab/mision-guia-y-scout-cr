import * as THREE from "three";
import { createScoutAvatar, getGroupScarfColors } from "./avatarFactory.js";

// --- ZONES & CENTRAL PARK BASE CAMP PROPS ---
export function buildCampfireBaseProp() {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.055, 0), stoneMat);
    stone.position.set(Math.cos(ang) * 0.2, 0.04, Math.sin(ang) * 0.2);
    g.add(stone);
  }
  const logMat = new THREE.MeshStandardMaterial({ color: 0x6b3e26, roughness: 0.95 });
  const log1 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.28, 6), logMat);
  log1.rotation.z = Math.PI / 2;
  log1.position.y = 0.05;
  const log2 = log1.clone();
  log2.rotation.y = Math.PI / 2;
  g.add(log1, log2);

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.3, 7),
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 1.4,
    })
  );
  flame.position.y = 0.19;
  g.add(flame);

  // Scout flagpole beside the campfire
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.018, 0.72, 6),
    new THREE.MeshStandardMaterial({ color: 0x92400e })
  );
  pole.position.set(-0.32, 0.36, -0.2);
  const flag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.28, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x16a34a, side: THREE.DoubleSide })
  );
  flag.position.set(-0.18, 0.62, -0.2);
  g.add(pole, flag);
  g.scale.setScalar(0.62);
  g.userData.flameMesh = flame;

  return { group: g, flameMesh: flame };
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
  if (!terrainBounds) {
    return { zoneWorldPositions, zoneCampProps, markerElements, campFlameMesh };
  }

  zones.forEach((zone) => {
    const rawX = mapCenter.x + zone.posRatio.x * mapSize.x;
    const rawZ = mapCenter.z + zone.posRatio.z * mapSize.z;
    const walkablePos = findNearestWalkable(rawX, rawZ, 5.5);
    const worldPos = new THREE.Vector3(walkablePos.x, walkablePos.y + 0.18, walkablePos.z);
    zoneWorldPositions.set(zone.id, worldPos);

    // Central Park always displays the Base Campfire
    if (zone.id === "fogon") {
      const { group: baseCamp, flameMesh } = buildCampfireBaseProp();
      campFlameMesh = flameMesh;
      baseCamp.position.set(walkablePos.x, walkablePos.y, walkablePos.z);
      scene.add(baseCamp);
    }

    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 14, 14),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.75,
      })
    );
    beacon.position.copy(worldPos);
    scene.add(beacon);

    // Prop that unlocks when mission is completed
    const propGroup = new THREE.Group();
    propGroup.position.set(walkablePos.x, walkablePos.y, walkablePos.z);
    const flagCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.38, 8),
      new THREE.MeshStandardMaterial({
        color: zone.id === "fogon" ? 0xf97316 : 0x22c55e,
        emissive: zone.id === "fogon" ? 0xea580c : 0x15803d,
        emissiveIntensity: 0.85,
      })
    );
    flagCone.position.y = 0.2;
    propGroup.add(flagCone);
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

  return { zoneWorldPositions, zoneCampProps, markerElements, campFlameMesh };
}

// --- FASE 2: 3D CAMPAMENTO BASE UPGRADES (UNLOCKED BY GROUP MISSIONS) ---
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

  // 1) Pioneer Wooden Gate (Portón Pionero)
  const gatePos = findNearestWalkable(bx + 0.55, bz + 0.55, 2.0);
  const gateGroup = new THREE.Group();
  gateGroup.position.copy(gatePos);
  const logMat = new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.9 });
  const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.42, 7), logMat);
  postL.position.set(-0.22, 0.21, 0);
  const postR = postL.clone();
  postR.position.x = 0.22;
  const crossBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.54, 7), logMat);
  crossBeam.rotation.z = Math.PI / 2;
  crossBeam.position.set(0, 0.38, 0);
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.11),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, side: THREE.DoubleSide })
  );
  banner.position.set(0, 0.31, 0.01);
  gateGroup.add(postL, postR, crossBeam, banner);
  gateGroup.visible = false;
  scene.add(gateGroup);
  campUpgradeMeshes.set("gate", gateGroup);

  // 2) Scout A-Frame Tents (Tiendas de Campaña)
  const tentPos = findNearestWalkable(bx - 0.65, bz + 0.35, 2.0);
  const tentsGroup = new THREE.Group();
  tentsGroup.position.copy(tentPos);
  const tentGeo = new THREE.ConeGeometry(0.2, 0.26, 4);
  const tent1 = new THREE.Mesh(
    tentGeo,
    new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 })
  );
  tent1.position.set(-0.18, 0.13, 0);
  tent1.rotation.y = Math.PI / 4;
  tent1.castShadow = true;
  const tent2 = new THREE.Mesh(
    tentGeo,
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.85 })
  );
  tent2.position.set(0.18, 0.13, -0.1);
  tent2.rotation.y = Math.PI / 4;
  tent2.castShadow = true;
  tentsGroup.add(tent1, tent2);
  tentsGroup.visible = false;
  scene.add(tentsGroup);
  campUpgradeMeshes.set("tents", tentsGroup);

  // 3) Community Recycling Station (Estación de Reciclaje)
  const recPos = findNearestWalkable(bx + 0.6, bz - 0.45, 2.0);
  const recGroup = new THREE.Group();
  recGroup.position.copy(recPos);
  const binColors = [0x2563eb, 0x16a34a, 0xeab308];
  binColors.forEach((col, i) => {
    const bin = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.13, 0.08),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 })
    );
    bin.position.set((i - 1) * 0.1, 0.065, 0);
    bin.castShadow = true;
    recGroup.add(bin);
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
    label.textContent = `${p.name} • ${branchShort[p.branch] || p.branch.toUpperCase()}`;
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
