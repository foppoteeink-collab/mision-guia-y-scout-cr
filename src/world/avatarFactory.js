import * as THREE from "three";
import { AVATAR_SCALE } from "../config/constants.js";
import {
  getPackHexColor,
  normalizeAvatarCustomization,
} from "../gameplay/neighborhoodExploration.js";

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

// Shared soft radial contact shadow geometry & material (anchors avatar feet to ground)
let sharedContactShadowGeo = null;
let sharedContactShadowMat = null;

function getContactShadowResources() {
  if (!sharedContactShadowGeo) {
    sharedContactShadowGeo = new THREE.CircleGeometry(0.44, 24);
  }
  if (!sharedContactShadowMat) {
    let shadowTex = null;
    if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
        grad.addColorStop(0, "rgba(8, 13, 23, 0.58)");
        grad.addColorStop(0.55, "rgba(8, 13, 23, 0.30)");
        grad.addColorStop(1, "rgba(8, 13, 23, 0.0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 64, 64);
        shadowTex = new THREE.CanvasTexture(canvas);
      }
    }
    sharedContactShadowMat = shadowTex
      ? new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
        })
      : new THREE.MeshBasicMaterial({
          color: 0x080d17,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        });
  }
  return { geo: sharedContactShadowGeo, mat: sharedContactShadowMat };
}

// --- ARTICULATED SCOUT & GUÍA AVATAR ---
export function createScoutAvatar(colorHex, isSelf = false, options = {}) {
  const avatarType = options.avatarType === "guia" ? "guia" : "scout";
  const isDirigente = options.role === "dirigente";
  const scarfPrimaryColor = options.scarfPrimary || colorHex || 0x16a34a;
  const scarfBorderColor = options.scarfBorder || 0xfacc15;
  const branchAccentHex = colorHex || 0x22c55e;
  const badgeCount = Math.max(0, Math.min(12, Math.round(Number(options.badgeCount) || 0)));
  const custom = options.avatarCustom || {
    uniformStyle: "rama",
    headgear: "default",
    accessory: "ninguno",
    packColor: avatarType === "guia" ? "azul" : "oliva",
    showSash: true,
  };

  const g = new THREE.Group();
  const riderRig = new THREE.Group();
  const body = new THREE.Group();
  const upperBody = new THREE.Group();
  upperBody.position.y = 0.52; // Waist pivot for velocity-proportional forward torso lean
  body.add(upperBody);
  riderRig.add(body);
  g.add(riderRig);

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
  torso.position.y = 0.3;
  torso.castShadow = true;
  upperBody.add(torso);

  // Collar / Chest pocket detail (light gray trim for Guía, brass/blue pockets for Scout)
  if (avatarType === "guia") {
    const collarTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.1, 0.32),
      new THREE.MeshStandardMaterial({ color: guideLightGray, roughness: 0.7 })
    );
    collarTrim.position.set(0, 0.55, 0.01);
    upperBody.add(collarTrim);
  } else {
    const pocketMat = new THREE.MeshStandardMaterial({ color: 0x00267a, roughness: 0.75 });
    const pL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.04), pocketMat);
    pL.position.set(-0.13, 0.32, 0.16);
    const pR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.04), pocketMat);
    pR.position.set(0.13, 0.32, 0.16);
    upperBody.add(pL, pR);
  }

  // Belt
  const belt = new THREE.Mesh(
    new THREE.BoxGeometry(0.53, 0.07, 0.33),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 })
  );
  belt.position.y = 0.04;
  upperBody.add(belt);

  // Branch uniform accents (epaulets / field vest / merit badge sash)
  if (custom.uniformStyle === "rama" || custom.uniformStyle === "expedicion") {
    const epMat = new THREE.MeshStandardMaterial({ color: branchAccentHex, roughness: 0.45 });
    const epL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.14), epMat);
    epL.position.set(-0.22, 0.61, 0);
    const epR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.14), epMat);
    epR.position.set(0.22, 0.61, 0);
    upperBody.add(epL, epR);
  }
  if (custom.uniformStyle === "expedicion") {
    const vestMat = new THREE.MeshStandardMaterial({ color: 0x6b705c, roughness: 0.85 });
    const vestL = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.48, 0.33), vestMat);
    vestL.position.set(-0.15, 0.31, 0.005);
    const vestR = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.48, 0.33), vestMat);
    vestR.position.set(0.15, 0.31, 0.005);
    upperBody.add(vestL, vestR);
  }
  if (custom.showSash && badgeCount > 0) {
    const sashGroup = new THREE.Group();
    const sashMat = new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.65 });
    const sashBand = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.62, 0.33), sashMat);
    sashBand.position.set(0, 0.31, 0.006);
    sashBand.rotation.z = -0.46;
    sashGroup.add(sashBand);
    const badgePalette = [0xfacc15, 0x38bdf8, 0xf97316, 0x22c55e, 0xec4899, 0xa855f7];
    const shownBadges = Math.min(6, badgeCount);
    for (let bi = 0; bi < shownBadges; bi++) {
      const t = (bi - (shownBadges - 1) * 0.5) * 0.085;
      const pin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.025, 10),
        new THREE.MeshStandardMaterial({
          color: badgePalette[bi % badgePalette.length],
          emissive: badgePalette[bi % badgePalette.length],
          emissiveIntensity: 0.25,
          roughness: 0.35,
          metalness: 0.35,
        })
      );
      pin.rotation.x = Math.PI / 2;
      pin.position.set(-t * 0.45, 0.31 + t * 0.9, 0.175);
      sashGroup.add(pin);
    }
    upperBody.add(sashGroup);
  }

  // Arms (pivoted at shoulder)
  const armMat = new THREE.MeshStandardMaterial({ color: officialBlue, roughness: 0.74 });
  const armGeo = new THREE.BoxGeometry(0.15, 0.45, 0.15);
  armGeo.translate(0, -0.2, 0);

  const armL = new THREE.Mesh(armGeo, armMat);
  armL.position.set(avatarType === "guia" ? -0.32 : -0.34, 0.52, 0);
  armL.castShadow = true;

  const armR = new THREE.Mesh(armGeo, armMat);
  armR.position.set(avatarType === "guia" ? 0.32 : 0.34, 0.52, 0);
  armR.castShadow = true;
  upperBody.add(armL, armR);

  // Scout Accessories (Bordón, Cantimplora, Linterna, Brújula Dorada)
  if (custom.accessory === "bordon") {
    const staff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.032, 1.38, 8),
      new THREE.MeshStandardMaterial({ color: 0x7c4a21, roughness: 0.82 })
    );
    staff.position.set(0.04, -0.15, 0.12);
    staff.rotation.x = 0.12;
    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.16, 8),
      new THREE.MeshStandardMaterial({ color: branchAccentHex, roughness: 0.5 })
    );
    grip.position.set(0.04, -0.18, 0.12);
    grip.rotation.x = 0.12;
    armR.add(staff, grip);
  } else if (custom.accessory === "cantimplora") {
    const canteen = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.095, 0.07, 12),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.32 })
    );
    canteen.rotation.z = Math.PI / 2;
    canteen.position.set(-0.29, 0.06, 0.04);
    upperBody.add(canteen);
  } else if (custom.accessory === "linterna") {
    const lanternBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.065, 0.16, 8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 })
    );
    lanternBody.position.set(0.28, 0.05, 0.07);
    const lanternGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 8, 8),
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xfacc15,
        emissiveIntensity: 0.9,
      })
    );
    lanternGlow.position.set(0.28, 0.02, 0.07);
    upperBody.add(lanternBody, lanternGlow);
  } else if (custom.accessory === "brujula") {
    const compass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.035, 14),
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xb45309,
        emissiveIntensity: 0.35,
        metalness: 0.78,
        roughness: 0.22,
      })
    );
    compass.rotation.x = Math.PI / 2;
    compass.position.set(0.16, 0.12, 0.18);
    upperBody.add(compass);
  }

  // Scout backpack (mochila) with customizable color
  const pack = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.46, 0.22),
    new THREE.MeshStandardMaterial({
      color: getPackHexColor(custom.packColor, avatarType),
      roughness: 0.86,
    })
  );
  pack.position.set(0, 0.34, -0.24);
  pack.castShadow = true;
  upperBody.add(pack);

  // Official Group Neckerchief (Pañoleta bicapa: borde + color principal)
  const scarfBorder = new THREE.Mesh(
    new THREE.ConeGeometry(0.35, 0.39, 4),
    new THREE.MeshStandardMaterial({ color: scarfBorderColor, roughness: 0.55 })
  );
  scarfBorder.position.set(0, 0.49, 0.115);
  scarfBorder.rotation.x = Math.PI;
  upperBody.add(scarfBorder);

  const scarf = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.33, 4),
    new THREE.MeshStandardMaterial({ color: scarfPrimaryColor, roughness: 0.55 })
  );
  scarf.position.set(0, 0.51, 0.135);
  scarf.rotation.x = Math.PI;
  upperBody.add(scarf);

  // Woggle / Turco (golden ring for Dirigente, brown leather for youth)
  const woggle = new THREE.Mesh(
    new THREE.TorusGeometry(0.06, 0.022, 8, 12),
    new THREE.MeshStandardMaterial({
      color: isDirigente ? 0xfbbf24 : 0x78350f,
      metalness: isDirigente ? 0.65 : 0.1,
      roughness: 0.4,
    })
  );
  woggle.position.set(0, 0.52, 0.2);
  woggle.rotation.x = Math.PI / 2;
  upperBody.add(woggle);

  // Head
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 14, 14),
    new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 })
  );
  head.position.y = 0.84;
  head.castShadow = true;
  upperBody.add(head);

  if (avatarType === "guia") {
    // Guía hairstyle (ponytail)
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.85 });
    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), hairMat);
    hairBack.position.set(0, 0.85, -0.07);
    upperBody.add(hairBack);

    const ponytail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 10), hairMat);
    ponytail.position.set(0, 0.72, -0.24);
    ponytail.rotation.x = -0.35;
    ponytail.castShadow = true;
    upperBody.add(ponytail);
  }

  if (custom.headgear === "gorra") {
    const capMat = new THREE.MeshStandardMaterial({ color: branchAccentHex, roughness: 0.65 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.245, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), capMat);
    dome.position.set(0, 0.90, 0);
    dome.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.24), capMat);
    visor.position.set(0, 0.96, 0.21);
    const pin = new THREE.Mesh(
      new THREE.SphereGeometry(0.042, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.6, roughness: 0.3 })
    );
    pin.position.set(0, 1.02, 0.22);
    upperBody.add(dome, visor, pin);
  } else if (custom.headgear === "safari") {
    const safMat = new THREE.MeshStandardMaterial({ color: 0xb79b6b, roughness: 0.82 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.43, 0.045, 16), safMat);
    brim.position.y = 1.02;
    brim.castShadow = true;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.24, 0.19, 16), safMat);
    crown.position.y = 1.12;
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.245, 0.245, 0.045, 16),
      new THREE.MeshStandardMaterial({ color: branchAccentHex, roughness: 0.5 })
    );
    band.position.y = 1.055;
    upperBody.add(brim, crown, band);
  } else if (avatarType === "guia") {
    // Official Guía Beret (Boina azul + emblema dorado)
    const beret = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.23, 0.12, 16),
      new THREE.MeshStandardMaterial({ color: officialBlue, roughness: 0.7 })
    );
    beret.position.set(0.03, 1.04, -0.01);
    beret.rotation.z = -0.14;
    beret.castShadow = true;
    upperBody.add(beret);

    const emblem = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.5, roughness: 0.3 })
    );
    emblem.position.set(0.02, 1.04, 0.22);
    upperBody.add(emblem);
  } else {
    // Scout classic wide-brim campaign hat (Sombrero Scout)
    const hatMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.85 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.05, 16), hatMat);
    brim.position.y = 1.02;
    brim.castShadow = true;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.21, 16), hatMat);
    crown.position.y = 1.14;
    crown.castShadow = true;
    const hatBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.245, 0.245, 0.045, 16),
      new THREE.MeshStandardMaterial({
        color: isDirigente ? 0xfbbf24 : 0x0033a0,
        roughness: 0.5,
      })
    );
    hatBand.position.y = 1.06;
    upperBody.add(brim, crown, hatBand);
  }

  // Semitransparent circular contact shadow pinned right above the ground (y = 0.015, depthWrite: false)
  const shadowRes = getContactShadowResources();
  const contactShadow = new THREE.Mesh(shadowRes.geo, shadowRes.mat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  contactShadow.renderOrder = 1;
  g.add(contactShadow);

  // Selection ring underneath (Age of Empires style — gold for Dirigente/Self, sky blue for peers)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.46, 0.62, 24),
    new THREE.MeshBasicMaterial({
      color: isDirigente ? 0xfbbf24 : isSelf ? 0xf59e0b : 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  ring.renderOrder = 2;
  g.add(ring);

  // Optional procedural low-poly Scout Bike attached to player avatar (hidden until mounted)
  let bikeGroup = null;
  if (isSelf) {
    bikeGroup = createScoutBikeMesh();
    bikeGroup.visible = false;
    riderRig.add(bikeGroup);
  }

  g.scale.setScalar(AVATAR_SCALE);
  g.userData = {
    riderRig,
    body,
    upperBody,
    torso,
    legL,
    legR,
    armL,
    armR,
    ring,
    contactShadow,
    bikeGroup,
    scarf,
    scarfBorder,
    avatarType,
    role: isDirigente ? "dirigente" : "joven",
    walkPhase: 0,
    pedalPhase: 0,
    leanSpeed: 0,
    bikeLean: 0,
    bikeTurnRate: 0,
    bikeActive: false,
    bikeSpeed: 0,
  };
  return g;
}

// --- PROCEDURAL LOW-POLY SCOUT BIKE (NO EXTERNAL .GLB) ---
export function createScoutBikeMesh() {
  const bike = new THREE.Group();
  const wheelRadius = 0.28;

  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.88 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.55, roughness: 0.35 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.48, metalness: 0.22 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.72 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xb45309,
    emissiveIntensity: 0.22,
    roughness: 0.35,
    metalness: 0.4,
  });

  function createWheel() {
    const wheel = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.TorusGeometry(wheelRadius, 0.052, 7, 16), tireMat);
    tire.rotation.y = Math.PI / 2;
    tire.castShadow = true;
    wheel.add(tire);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(wheelRadius - 0.055, 0.018, 6, 12), rimMat);
    rim.rotation.y = Math.PI / 2;
    wheel.add(rim);

    const spokeGeo = new THREE.BoxGeometry(0.018, (wheelRadius - 0.05) * 2, 0.022);
    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.x = (i * Math.PI) / 3;
      wheel.add(spoke);
    }

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 8), darkMat);
    hub.rotation.z = Math.PI / 2;
    wheel.add(hub);
    return wheel;
  }

  const wheelRear = createWheel();
  wheelRear.position.set(0, wheelRadius, -0.44);
  bike.add(wheelRear);

  const wheelFront = createWheel();
  wheelFront.position.set(0, wheelRadius, 0.44);
  bike.add(wheelFront);

  // Helper to place a frame tube between two 3D points
  function addTube(a, b, radius, mat) {
    const start = new THREE.Vector3(a[0], a[1], a[2]);
    const end = new THREE.Vector3(b[0], b[1], b[2]);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 7), mat);
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    bike.add(mesh);
    return mesh;
  }

  // Main diamond frame
  const bb = [0, 0.28, -0.05];      // bottom bracket
  const seatTop = [0, 0.64, -0.15]; // seat post clamp
  const headBot = [0, 0.58, 0.29];  // head tube bottom
  const headTop = [0, 0.72, 0.27];  // head tube top

  addTube(bb, seatTop, 0.032, frameMat);       // seat tube
  addTube(seatTop, headTop, 0.03, frameMat);   // top tube
  addTube(bb, headBot, 0.034, frameMat);       // down tube
  addTube(headBot, headTop, 0.032, frameMat);  // head tube

  // Rear stays (left & right)
  addTube([-0.055, 0.28, -0.05], [-0.055, wheelRadius, -0.44], 0.02, frameMat);
  addTube([0.055, 0.28, -0.05], [0.055, wheelRadius, -0.44], 0.02, frameMat);
  addTube([-0.045, 0.60, -0.14], [-0.055, wheelRadius, -0.44], 0.02, frameMat);
  addTube([0.045, 0.60, -0.14], [0.055, wheelRadius, -0.44], 0.02, frameMat);

  // Front fork (left & right)
  addTube([-0.045, 0.62, 0.29], [-0.055, wheelRadius, 0.44], 0.022, frameMat);
  addTube([0.045, 0.62, 0.29], [0.055, wheelRadius, 0.44], 0.022, frameMat);

  // Stem & Handlebars
  addTube(headTop, [0, 0.80, 0.25], 0.024, rimMat);
  const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.56, 8), rimMat);
  handlebar.rotation.z = Math.PI / 2;
  handlebar.position.set(0, 0.80, 0.25);
  bike.add(handlebar);

  const gripGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8);
  gripGeo.rotateZ(Math.PI / 2);
  const gripL = new THREE.Mesh(gripGeo, darkMat);
  gripL.position.set(-0.24, 0.80, 0.25);
  const gripR = new THREE.Mesh(gripGeo, darkMat);
  gripR.position.set(0.24, 0.80, 0.25);
  bike.add(gripL, gripR);

  // Small golden scout headlamp
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), accentMat);
  lamp.position.set(0, 0.74, 0.32);
  bike.add(lamp);

  // Saddle & post
  addTube(seatTop, [0, 0.70, -0.16], 0.022, rimMat);
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.25), darkMat);
  saddle.position.set(0, 0.72, -0.17);
  saddle.castShadow = true;
  bike.add(saddle);

  // Crankset / chainring accent
  const crank = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 10), darkMat);
  crank.rotation.z = Math.PI / 2;
  crank.position.set(0.04, 0.28, -0.05);
  bike.add(crank);

  bike.userData = {
    wheelFront,
    wheelRear,
    wheelRadius,
    handlebar,
    lamp,
    saddle,
  };
  return bike;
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
  const collectedCount = Array.isArray(state?.collectedSecrets) ? state.collectedSecrets.length : 0;
  const badgeCount =
    (Array.isArray(state?.completedZones) ? state.completedZones.length : 0) +
    (Array.isArray(state?.completedLandmarks) ? state.completedLandmarks.length : 0);
  const avatarCustom = normalizeAvatarCustomization(
    session?.avatarCustom,
    collectedCount,
    badgeCount
  );
  const avatarMesh = createScoutAvatar(branchColors[session.branch], true, {
    avatarType: session.avatarType || "scout",
    role: session.role || "joven",
    scarfPrimary: scarfColors.primary,
    scarfBorder: scarfColors.border,
    avatarCustom,
    badgeCount,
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
  if (!avatar || !avatar.userData) return;
  const { riderRig, body, upperBody, legL, legR, armL, armR, ring, contactShadow, bikeGroup } = avatar.userData;
  const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.08);
  const isBiking = Boolean(avatar.userData.bikeActive && bikeGroup);
  const MAX_BIKE_BANK = 0.2;

  if (bikeGroup) {
    bikeGroup.visible = isBiking;
  }

  // Smooth velocity ratio for subtle forward torso lean (proportional to jog/sprint/bike speed)
  const rawSpeedRatio =
    typeof avatar.userData.speedRatio === "number"
      ? avatar.userData.speedRatio
      : isMoving
        ? isSprinting
          ? 1.0
          : 0.48
        : 0;
  const leanAlpha = 1 - Math.exp(-12.5 * safeDt);
  avatar.userData.leanSpeed = THREE.MathUtils.lerp(
    avatar.userData.leanSpeed || 0,
    THREE.MathUtils.clamp(rawSpeedRatio, 0, 1.15),
    leanAlpha
  );

  let targetBikeBank = 0;

  if (isBiking) {
    const bikeSpeed =
      typeof avatar.userData.bikeSpeed === "number"
        ? avatar.userData.bikeSpeed
        : isMoving
          ? 1.2
          : 0;
    const settleAlpha = 1 - Math.exp(-14.0 * safeDt);
    const { wheelFront, wheelRear, wheelRadius = 0.28 } = bikeGroup.userData || {};

    if (bikeSpeed > 0.015) {
      const wheelSpin = (bikeSpeed / AVATAR_SCALE / wheelRadius) * safeDt;
      if (wheelFront) wheelFront.rotation.x += wheelSpin;
      if (wheelRear) wheelRear.rotation.x += wheelSpin;
      avatar.userData.pedalPhase = (avatar.userData.pedalPhase || 0) + safeDt * (5.2 + bikeSpeed * 4.2);
      const pp = avatar.userData.pedalPhase;
      legL.rotation.x = THREE.MathUtils.lerp(legL.rotation.x, -0.58 + Math.sin(pp) * 0.36, settleAlpha);
      legR.rotation.x = THREE.MathUtils.lerp(legR.rotation.x, -0.58 - Math.sin(pp) * 0.36, settleAlpha);
      body.position.y = 0.24 + Math.abs(Math.sin(pp)) * 0.022;

      const rawTurnRate =
        typeof avatar.userData.bikeTurnRate === "number" ? avatar.userData.bikeTurnRate : 0;
      const speedFactor = THREE.MathUtils.clamp(bikeSpeed / 0.65, 0, 1);
      // Roll cyclist + bike together around the longitudinal +Z axis (+turnRate = left turn -> negative Z roll)
      targetBikeBank = THREE.MathUtils.clamp(-rawTurnRate * 0.11 * speedFactor, -MAX_BIKE_BANK, MAX_BIKE_BANK);
    } else {
      legL.rotation.x = THREE.MathUtils.lerp(legL.rotation.x, -0.44, settleAlpha);
      legR.rotation.x = THREE.MathUtils.lerp(legR.rotation.x, -0.22, settleAlpha);
      body.position.y = 0.24 + Math.sin(elapsed * 2.0) * 0.008;
    }

    // Hands gripping the handlebars & slight athletic forward lean
    armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, -0.82, settleAlpha);
    armR.rotation.x = THREE.MathUtils.lerp(armR.rotation.x, -0.82, settleAlpha);
    if (upperBody) {
      upperBody.rotation.x = THREE.MathUtils.lerp(
        upperBody.rotation.x,
        0.24 + avatar.userData.leanSpeed * 0.12,
        settleAlpha
      );
    }
  } else if (isMoving) {
    const strideFreq = isSprinting ? 9.5 : 5.4;
    const strideAmp = isSprinting ? 0.65 : 0.45;
    avatar.userData.walkPhase += safeDt * strideFreq;
    const p = avatar.userData.walkPhase;
    legL.rotation.x = Math.sin(p) * strideAmp;
    legR.rotation.x = -Math.sin(p) * strideAmp;
    armL.rotation.x = -Math.sin(p) * strideAmp * 0.75;
    armR.rotation.x = Math.sin(p) * strideAmp * 0.75;
    body.position.y = Math.abs(Math.sin(p)) * 0.038;
    if (upperBody) {
      // Subtle forward lean proportional to velocity when trotting/running (+X tilts +Y forward along +Z)
      upperBody.rotation.x = avatar.userData.leanSpeed * 0.16;
    }
  } else {
    const settleAlpha = 1 - Math.exp(-13.0 * safeDt);
    legL.rotation.x = THREE.MathUtils.lerp(legL.rotation.x, 0, settleAlpha);
    legR.rotation.x = THREE.MathUtils.lerp(legR.rotation.x, 0, settleAlpha);
    armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, 0, settleAlpha);
    armR.rotation.x = THREE.MathUtils.lerp(armR.rotation.x, 0, settleAlpha);
    body.position.y = Math.sin(elapsed * 2.4) * 0.025;
    if (upperBody) {
      upperBody.rotation.x = avatar.userData.leanSpeed * 0.16;
    }
  }

  // Smooth unified cyclist+bike roll banking (always settles cleanly to 0 at rest or on foot)
  const bankAlpha = 1 - Math.exp(-10.0 * safeDt);
  let nextBank = THREE.MathUtils.lerp(avatar.userData.bikeLean || 0, targetBikeBank, bankAlpha);
  if (targetBikeBank === 0 && Math.abs(nextBank) < 1e-4) {
    nextBank = 0;
  }
  avatar.userData.bikeLean = nextBank;
  if (riderRig) {
    riderRig.rotation.z = nextBank;
  }

  if (contactShadow) {
    const shadowScale = isBiking ? 1.18 : 1 - Math.min(0.11, Math.max(0, body.position.y) * 0.85);
    contactShadow.scale.set(shadowScale, shadowScale, 1);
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
      color: 0x34d399,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  destRing.rotation.x = -Math.PI / 2;
  destRing.renderOrder = 4;
  destRing.visible = false;
  if (scene) {
    scene.add(destRing);
  }
  return destRing;
}
