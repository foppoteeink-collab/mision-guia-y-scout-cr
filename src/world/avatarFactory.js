import * as THREE from "three";
import { AVATAR_SCALE } from "../config/constants.js";

// --- GROUP NECKERCHIEF (PAÑOLETA) UTILITIES ---
export function getGroupScarfColors(state) {
  const cfg = (state && state.groupConfig) || {};
  return {
    primary: cfg.scarfPrimary || "#16a34a",
    border: cfg.scarfBorder || "#facc15",
  };
}

export function updateAvatarScarf(avatar, primary, border) {
  if (!avatar || !avatar.userData) return;
  if (avatar.userData.scarf && avatar.userData.scarf.material) {
    avatar.userData.scarf.material.color.set(primary);
  }
  if (avatar.userData.scarfBorder && avatar.userData.scarfBorder.material) {
    avatar.userData.scarfBorder.material.color.set(border);
  }
}

export function applyGroupScarfColorsToAllAvatars({
  state,
  playerAvatarMesh = null,
  peerActors = [],
  remotePlayers = [],
} = {}) {
  const { primary, border } = getGroupScarfColors(state);
  updateAvatarScarf(playerAvatarMesh, primary, border);
  if (peerActors && typeof peerActors.forEach === "function") {
    peerActors.forEach((p) => updateAvatarScarf(p.mesh, primary, border));
  }
  if (remotePlayers && typeof remotePlayers.forEach === "function") {
    remotePlayers.forEach((rp) => updateAvatarScarf(rp.mesh, primary, border));
  }
}

// --- ARTICULATED SCOUT & GUÍA AVATAR ---
export function createScoutAvatar(colorHex, isSelf = false, options = {}) {
  const avatarType = options.avatarType === "guia" ? "guia" : "scout";
  const isDirigente = options.role === "dirigente";
  const scarfPrimaryColor = options.scarfPrimary || colorHex || 0x16a34a;
  const scarfBorderColor = options.scarfBorder || 0xfacc15;

  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);

  // Official Guías y Scouts de Costa Rica institutional blue (#0033A0)
  const officialBlue = 0x0033a0;
  const guideLightGray = 0xd1d5db;
  const navyPants = 0x1e293b;

  // Legs (pivoted at hip for walking stride)
  const legMat = new THREE.MeshStandardMaterial({
    color: avatarType === "guia" ? 0x334155 : navyPants,
    roughness: 0.85,
  });
  const legGeo = new THREE.BoxGeometry(0.19, 0.48, 0.19);
  legGeo.translate(0, -0.24, 0);

  const legL = new THREE.Mesh(legGeo, legMat);
  legL.position.set(-0.13, 0.5, 0);
  legL.castShadow = true;

  const legR = new THREE.Mesh(legGeo, legMat);
  legR.position.set(0.13, 0.5, 0);
  legR.castShadow = true;
  body.add(legL, legR);

  // Guía official culotte / skirt detail
  if (avatarType === "guia") {
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.34, 0.28, 12),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.82 })
    );
    skirt.position.y = 0.48;
    skirt.castShadow = true;
    body.add(skirt);
  }

  // Official Uniform Shirt / Blouse (Azul Institucional CR #0033A0)
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(avatarType === "guia" ? 0.48 : 0.52, 0.6, 0.3),
    new THREE.MeshStandardMaterial({ color: officialBlue, roughness: 0.72 })
  );
  torso.position.y = 0.82;
  torso.castShadow = true;
  body.add(torso);

  // Collar / Chest pocket detail (light gray trim for Guía, brass/blue pockets for Scout)
  if (avatarType === "guia") {
    const collarTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.1, 0.32),
      new THREE.MeshStandardMaterial({ color: guideLightGray, roughness: 0.7 })
    );
    collarTrim.position.set(0, 1.07, 0.01);
    body.add(collarTrim);
  } else {
    const pocketMat = new THREE.MeshStandardMaterial({ color: 0x00267a, roughness: 0.75 });
    const pL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.04), pocketMat);
    pL.position.set(-0.13, 0.84, 0.16);
    const pR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.04), pocketMat);
    pR.position.set(0.13, 0.84, 0.16);
    body.add(pL, pR);
  }

  // Belt
  const belt = new THREE.Mesh(
    new THREE.BoxGeometry(0.53, 0.07, 0.33),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 })
  );
  belt.position.y = 0.56;
  body.add(belt);

  // Arms (pivoted at shoulder)
  const armMat = new THREE.MeshStandardMaterial({ color: officialBlue, roughness: 0.74 });
  const armGeo = new THREE.BoxGeometry(0.15, 0.45, 0.15);
  armGeo.translate(0, -0.2, 0);

  const armL = new THREE.Mesh(armGeo, armMat);
  armL.position.set(avatarType === "guia" ? -0.32 : -0.34, 1.04, 0);
  armL.castShadow = true;

  const armR = new THREE.Mesh(armGeo, armMat);
  armR.position.set(avatarType === "guia" ? 0.32 : 0.34, 1.04, 0);
  armR.castShadow = true;
  body.add(armL, armR);

  // Scout backpack (mochila)
  const pack = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.46, 0.22),
    new THREE.MeshStandardMaterial({
      color: avatarType === "guia" ? 0x1d4ed8 : 0x3f6212,
      roughness: 0.88,
    })
  );
  pack.position.set(0, 0.86, -0.24);
  pack.castShadow = true;
  body.add(pack);

  // Official Group Neckerchief (Pañoleta bicapa: borde + color principal)
  const scarfBorder = new THREE.Mesh(
    new THREE.ConeGeometry(0.35, 0.39, 4),
    new THREE.MeshStandardMaterial({ color: scarfBorderColor, roughness: 0.55 })
  );
  scarfBorder.position.set(0, 1.01, 0.115);
  scarfBorder.rotation.x = Math.PI;
  body.add(scarfBorder);

  const scarf = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.33, 4),
    new THREE.MeshStandardMaterial({ color: scarfPrimaryColor, roughness: 0.55 })
  );
  scarf.position.set(0, 1.03, 0.135);
  scarf.rotation.x = Math.PI;
  body.add(scarf);

  // Woggle / Turco (golden ring for Dirigente, brown leather for youth)
  const woggle = new THREE.Mesh(
    new THREE.TorusGeometry(0.06, 0.022, 8, 12),
    new THREE.MeshStandardMaterial({
      color: isDirigente ? 0xfbbf24 : 0x78350f,
      metalness: isDirigente ? 0.65 : 0.1,
      roughness: 0.4,
    })
  );
  woggle.position.set(0, 1.04, 0.2);
  woggle.rotation.x = Math.PI / 2;
  body.add(woggle);

  // Head
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 14, 14),
    new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 })
  );
  head.position.y = 1.36;
  head.castShadow = true;
  body.add(head);

  if (avatarType === "guia") {
    // Guía hairstyle (ponytail) + Official Guía Beret (Boina azul + emblema dorado)
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.85 });
    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), hairMat);
    hairBack.position.set(0, 1.37, -0.07);
    body.add(hairBack);

    const ponytail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 10), hairMat);
    ponytail.position.set(0, 1.24, -0.24);
    ponytail.rotation.x = -0.35;
    ponytail.castShadow = true;
    body.add(ponytail);

    const beret = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.23, 0.12, 16),
      new THREE.MeshStandardMaterial({ color: officialBlue, roughness: 0.7 })
    );
    beret.position.set(0.03, 1.56, -0.01);
    beret.rotation.z = -0.14;
    beret.castShadow = true;
    body.add(beret);

    const emblem = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.5, roughness: 0.3 })
    );
    emblem.position.set(0.02, 1.56, 0.22);
    body.add(emblem);
  } else {
    // Scout classic wide-brim campaign hat (Sombrero Scout)
    const hatMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.85 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.05, 16), hatMat);
    brim.position.y = 1.54;
    brim.castShadow = true;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.21, 16), hatMat);
    crown.position.y = 1.66;
    crown.castShadow = true;
    const hatBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.245, 0.245, 0.045, 16),
      new THREE.MeshStandardMaterial({
        color: isDirigente ? 0xfbbf24 : 0x0033a0,
        roughness: 0.5,
      })
    );
    hatBand.position.y = 1.58;
    body.add(brim, crown, hatBand);
  }

  // Selection ring underneath (Age of Empires style — gold for Dirigente/Self, sky blue for peers)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.46, 0.62, 24),
    new THREE.MeshBasicMaterial({
      color: isDirigente ? 0xfbbf24 : isSelf ? 0xf59e0b : 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  g.add(ring);

  g.scale.setScalar(AVATAR_SCALE);
  g.userData = {
    body,
    legL,
    legR,
    armL,
    armR,
    ring,
    scarf,
    scarfBorder,
    avatarType,
    role: isDirigente ? "dirigente" : "joven",
    walkPhase: 0,
  };
  return g;
}

export function rebuildPlayerAvatar({
  playerGroup,
  currentAvatarMesh = null,
  session,
  state,
  branchColors = {},
}) {
  if (currentAvatarMesh && playerGroup) {
    playerGroup.remove(currentAvatarMesh);
  }
  const scarfColors = getGroupScarfColors(state);
  const avatarMesh = createScoutAvatar(branchColors[session.branch], true, {
    avatarType: session.avatarType || "scout",
    role: session.role || "joven",
    scarfPrimary: scarfColors.primary,
    scarfBorder: scarfColors.border,
  });
  if (playerGroup) {
    playerGroup.add(avatarMesh);
  }
  return {
    avatarMesh,
    scarfMesh: avatarMesh.userData.scarf,
    scarfBorderMesh: avatarMesh.userData.scarfBorder,
  };
}

export function animateScoutAvatar(avatar, isMoving, isSprinting, dt, elapsed) {
  const { body, legL, legR, armL, armR, ring } = avatar.userData;
  if (isMoving) {
    const strideFreq = isSprinting ? 14 : 9.5;
    const strideAmp = isSprinting ? 0.85 : 0.6;
    avatar.userData.walkPhase += dt * strideFreq;
    const p = avatar.userData.walkPhase;
    legL.rotation.x = Math.sin(p) * strideAmp;
    legR.rotation.x = -Math.sin(p) * strideAmp;
    armL.rotation.x = -Math.sin(p) * strideAmp * 0.75;
    armR.rotation.x = Math.sin(p) * strideAmp * 0.75;
    body.position.y = Math.abs(Math.sin(p)) * 0.08;
  } else {
    legL.rotation.x = THREE.MathUtils.lerp(legL.rotation.x, 0, 0.2);
    legR.rotation.x = THREE.MathUtils.lerp(legR.rotation.x, 0, 0.2);
    armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, 0, 0.2);
    armR.rotation.x = THREE.MathUtils.lerp(armR.rotation.x, 0, 0.2);
    body.position.y = Math.sin(elapsed * 2.4) * 0.025;
  }
  if (ring) {
    const pulse = 1 + Math.sin(elapsed * 3.2) * 0.05;
    ring.scale.set(pulse, pulse, 1);
  }
}

// Click-to-move destination indicator
export function createDestRing(scene = null) {
  const destRing = new THREE.Mesh(
    new THREE.RingGeometry(0.055, 0.105, 24),
    new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    })
  );
  destRing.rotation.x = -Math.PI / 2;
  destRing.visible = false;
  if (scene) {
    scene.add(destRing);
  }
  return destRing;
}
