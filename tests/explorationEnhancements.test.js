import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { AVATAR_SCALE, BIKE_SPEED, SPRINT_SPEED, WALK_SPEED } from "../src/config/constants.js";
import {
  BIKE_ACCEL_TAU,
  BIKE_DECEL_TAU,
  BIKE_TURN_RATE,
  FOOT_ACCEL_TAU,
  FOOT_DECEL_TAU,
  FOOT_TURN_RATE,
  resolveBikeStateTransition,
  resolveLocomotionProfile,
} from "../src/controls/bikeState.js";
import {
  PATH_CHEVRON_Y_OFFSET,
  createPathGuide,
} from "../src/controls/pathGuide.js";
import {
  animateScoutAvatar,
  applyGroupScarfColorsToAllAvatars,
  createScoutAvatar,
  updateAvatarScarf,
} from "../src/world/avatarFactory.js";

test("Player speed hierarchy (walk 0.38 < sprint 0.65 < bike 0.98) and Scout Bike physics use progressive acceleration, braking and turning", () => {
  assert.equal(WALK_SPEED, 0.38);
  assert.equal(SPRINT_SPEED, 0.65);
  assert.equal(BIKE_SPEED, 0.98);
  assert.ok(BIKE_SPEED > SPRINT_SPEED && SPRINT_SPEED > WALK_SPEED);

  const bikeProfile = resolveLocomotionProfile({
    bikeActive: true,
    bikeUnlocked: true,
    minigameActive: false,
    sprinting: false,
  });
  assert.equal(bikeProfile.mode, "bike");
  assert.equal(bikeProfile.bikeActive, true);
  assert.equal(bikeProfile.maxSpeed, BIKE_SPEED);
  assert.equal(bikeProfile.accelTau, BIKE_ACCEL_TAU);
  assert.equal(bikeProfile.decelTau, BIKE_DECEL_TAU);
  assert.equal(bikeProfile.turnRate, BIKE_TURN_RATE);
  assert.ok(BIKE_ACCEL_TAU > FOOT_ACCEL_TAU);
  assert.ok(BIKE_DECEL_TAU > FOOT_DECEL_TAU);
  assert.ok(BIKE_TURN_RATE < FOOT_TURN_RATE);
});

test("resolveBikeStateTransition enforces bikeUnlocked, disables sprint on mount, and blocks mounting during minigames", () => {
  // Unlocked in exploration -> mounts cleanly and turns off sprint toggle
  const mounted = resolveBikeStateTransition(
    { bikeUnlocked: true, bikeActive: false, isMobileSprintOn: true, minigameActive: false },
    true
  );
  assert.equal(mounted.allowed, true);
  assert.equal(mounted.bikeActive, true);
  assert.equal(mounted.isMobileSprintOn, false);

  // Locked -> cannot mount
  const locked = resolveBikeStateTransition(
    { bikeUnlocked: false, bikeActive: false, isMobileSprintOn: false, minigameActive: false },
    true
  );
  assert.equal(locked.allowed, false);
  assert.equal(locked.reason, "locked");
  assert.equal(locked.bikeActive, false);

  // Minigame active -> blocks mounting and forces dismount
  const blocked = resolveBikeStateTransition(
    { bikeUnlocked: true, bikeActive: true, isMobileSprintOn: false, minigameActive: true },
    true
  );
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, "minigame_active");
  assert.equal(blocked.bikeActive, false);

  // Locomotion profile also falls back to foot speed during minigames
  const mgProfile = resolveLocomotionProfile({
    bikeActive: true,
    bikeUnlocked: true,
    minigameActive: true,
    sprinting: false,
  });
  assert.equal(mgProfile.bikeActive, false);
  assert.equal(mgProfile.maxSpeed, WALK_SPEED);
});

test("Scout Bike procedural mesh attaches to self avatar, hides by default, raises posture and spins wheels when active", () => {
  const avatar = createScoutAvatar(0x22c55e, true, { avatarType: "scout" });
  const { bikeGroup, body } = avatar.userData;
  assert.ok(bikeGroup, "self avatar should include procedural bikeGroup");
  assert.equal(bikeGroup.visible, false);

  // Mount and animate forward motion
  avatar.userData.bikeActive = true;
  avatar.userData.bikeSpeed = BIKE_SPEED;
  const { wheelFront, wheelRear } = bikeGroup.userData;
  const frontBefore = wheelFront.rotation.x;
  const rearBefore = wheelRear.rotation.x;

  animateScoutAvatar(avatar, true, false, 0.05, 1.0);
  assert.equal(bikeGroup.visible, true);
  assert.ok(body.position.y >= 0.22, "avatar body should sit raised on the saddle");
  assert.ok(wheelFront.rotation.x > frontBefore, "front wheel must spin forward");
  assert.ok(wheelRear.rotation.x > rearBefore, "rear wheel must spin forward");

  // Dismount hides bike mesh cleanly
  avatar.userData.bikeActive = false;
  avatar.userData.bikeSpeed = 0;
  animateScoutAvatar(avatar, false, false, 0.05, 1.1);
  assert.equal(bikeGroup.visible, false);
});

test("Scout Bike aligns strictly with avatar +Z forward axis, banks rider+bike together in turns, and returns lean to 0 at rest", () => {
  const avatar = createScoutAvatar(0x22c55e, true, { avatarType: "scout" });
  const { riderRig, body, bikeGroup, scarf } = avatar.userData;
  const { wheelFront, wheelRear, handlebar, lamp, saddle } = bikeGroup.userData;

  // Avatar front (+Z): neckerchief sits at +Z; bike front parts (+Z) and rear parts (-Z) match 100%
  assert.ok(scarf.position.z > 0, "avatar front axis must be +Z");
  assert.ok(wheelFront.position.z > 0, "front wheel must sit ahead on +Z");
  assert.ok(wheelRear.position.z < 0, "rear wheel must sit behind on -Z");
  assert.ok(wheelFront.position.z > wheelRear.position.z, "front wheel must be ahead of rear wheel");
  assert.equal(wheelFront.position.x, 0, "front wheel must be centered on X");
  assert.equal(wheelRear.position.x, 0, "rear wheel must be centered on X");
  assert.ok(lamp.position.z > 0 && handlebar.position.z > 0, "lamp and handlebar must be in front (+Z)");
  assert.ok(saddle.position.z < 0, "saddle must be in rear (-Z)");

  // Rider and bike share the same tilt rig so banking never decouples them
  assert.equal(body.parent, riderRig);
  assert.equal(bikeGroup.parent, riderRig);

  // Turning at speed induces subtle longitudinal roll (<= 0.22 rad)
  avatar.userData.bikeActive = true;
  avatar.userData.bikeSpeed = BIKE_SPEED;
  avatar.userData.bikeTurnRate = 2.0; // turning left
  for (let i = 0; i < 12; i++) {
    animateScoutAvatar(avatar, true, false, 0.05, 1.0 + i * 0.05);
  }
  assert.ok(riderRig.rotation.z < -0.02, "left turn must bank cyclist+bike left (-Z roll)");
  assert.ok(Math.abs(riderRig.rotation.z) <= 0.22, "bank angle must remain subtle (<= 0.22 rad)");
  assert.equal(bikeGroup.rotation.z, 0, "bike mesh itself must not twist independently of riderRig");

  // Stopping returns lean smoothly back to exact 0 at rest
  avatar.userData.bikeSpeed = 0;
  avatar.userData.bikeTurnRate = 0;
  for (let i = 0; i < 30; i++) {
    animateScoutAvatar(avatar, false, false, 0.05, 2.0 + i * 0.05);
  }
  assert.equal(riderRig.rotation.z, 0, "cyclist+bike lean must return cleanly to 0 at rest");
  assert.equal(avatar.userData.bikeLean, 0, "stored bikeLean must return cleanly to 0 at rest");
});

test("createPathGuide uses a reusable InstancedMesh pool, hides passed chevrons, pulses destination, and clears safely", () => {
  const scene = new THREE.Scene();
  const guide = createPathGuide({ poolSize: 40, spacing: 0.3 });
  guide.mount(scene);

  const initialGeometry = guide.chevronMesh.geometry;
  assert.ok(guide.chevronMesh.isInstancedMesh);
  assert.equal(guide.chevronMesh.visible, false);
  assert.equal(guide.chevronMesh.count, 0);

  const path = [
    new THREE.Vector3(0, 1.12, 1.5),
    new THREE.Vector3(1.5, 1.12, 1.5),
  ];
  const countStart = guide.updatePath(new THREE.Vector3(0, 1.12, 0), path, true);
  assert.ok(countStart > 0 && countStart <= 40);
  assert.equal(guide.chevronMesh.visible, true);
  assert.equal(guide.chevronMesh.geometry, initialGeometry, "must reuse geometry without reallocating");

  // Verify chevron Y sits at ground + 0.04
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  guide.chevronMesh.getMatrixAt(0, m);
  pos.setFromMatrixPosition(m);
  assert.ok(Math.abs(pos.y - (1.12 + PATH_CHEVRON_Y_OFFSET)) < 1e-4);

  // Advancing avatar along path automatically hides passed chevrons
  const countMid = guide.updatePath(new THREE.Vector3(0, 1.12, 1.1), path, true);
  assert.ok(countMid < countStart, "passed chevrons should be hidden as avatar advances");
  assert.equal(guide.chevronMesh.geometry, initialGeometry);

  // Destination pulse animates briefly and auto-hides after its duration
  guide.triggerDestinationPulse(1.5, 1.12, 1.5);
  assert.equal(guide.pulseRing.visible, true);
  assert.equal(guide.isPulseActive(), true);
  guide.updatePulse(0.08);
  assert.equal(guide.pulseRing.visible, true);
  for (let i = 0; i < 8; i++) {
    guide.updatePulse(0.08);
  }
  assert.equal(guide.pulseRing.visible, false);
  assert.equal(guide.isPulseActive(), false);

  // Clearing path leaves zero instances and does not throw when called repeatedly
  guide.triggerDestinationPulse(1.5, 1.12, 1.5);
  guide.clear();
  guide.clear();
  assert.equal(guide.chevronMesh.count, 0);
  assert.equal(guide.chevronMesh.visible, false);
  assert.equal(guide.pulseRing.visible, false);
  assert.equal(guide.isPulseActive(), false);

  // Dispose detaches meshes cleanly from scene without leaving dangling children
  guide.dispose();
  assert.equal(scene.children.includes(guide.chevronMesh), false);
  assert.equal(scene.children.includes(guide.pulseRing), false);
});

test("Articulated stylized avatar exposes 2-segment knee/elbow joints, keeps +Z front, shares geometries, and preserves scarf updates", () => {
  const scoutA = createScoutAvatar(0x22c55e, true, {
    avatarType: "scout",
    avatarCustom: {
      uniformStyle: "expedicion",
      headgear: "gorra",
      accessory: "bordon",
      packColor: "oliva",
      showSash: true,
    },
    badgeCount: 4,
  });
  const scoutB = createScoutAvatar(0x38bdf8, false, {
    avatarType: "scout",
    avatarCustom: {
      uniformStyle: "rama",
      headgear: "default",
      accessory: "linterna",
      packColor: "azul",
      showSash: false,
    },
  });
  const guia = createScoutAvatar(0xf97316, false, {
    avatarType: "guia",
    role: "dirigente",
    avatarCustom: {
      uniformStyle: "rama",
      headgear: "default",
      accessory: "cantimplora",
      packColor: "azul",
      showSash: true,
    },
    badgeCount: 2,
  });

  const ud = scoutA.userData;
  // 2-segment hierarchy: hip -> knee -> foot & shoulder -> elbow -> hand
  assert.equal(ud.kneeL.parent, ud.legL);
  assert.equal(ud.kneeR.parent, ud.legR);
  assert.equal(ud.footL.parent, ud.kneeL);
  assert.equal(ud.footR.parent, ud.kneeR);
  assert.equal(ud.elbowL.parent, ud.armL);
  assert.equal(ud.elbowR.parent, ud.armR);
  assert.equal(ud.handL.parent, ud.elbowL);
  assert.equal(ud.handR.parent, ud.elbowR);
  assert.equal(ud.headGroup.parent, ud.upperBody);

  // Hand-held accessories attach to handR (forearm/hand pivot)
  assert.ok(ud.handR.children.length > 1, "bordon staff should attach to handR");
  assert.ok(scoutB.userData.handR.children.length > 1, "linterna should attach to handR");

  // Front axis strictly +Z
  assert.ok(ud.scarf.position.z > 0, "scarf must face +Z");
  assert.ok(ud.scarfBorder.position.z > 0, "scarf border must face +Z");
  assert.ok(guia.userData.scarf.position.z > 0, "guia scarf must face +Z");

  // Shared module-level geometry cache: two scout avatars reuse exact BufferGeometry references
  assert.equal(scoutA.userData.torso.geometry, scoutB.userData.torso.geometry, "torso geometry must be shared");
  assert.equal(
    scoutA.userData.legL.children[0].geometry,
    scoutB.userData.legL.children[0].geometry,
    "thigh geometry must be shared"
  );
  assert.equal(
    scoutA.userData.kneeL.children[0].geometry,
    guia.userData.kneeL.children[0].geometry,
    "shin geometry must be shared across scout and guia"
  );
  assert.equal(
    scoutA.userData.elbowL.children[0].geometry,
    guia.userData.elbowL.children[0].geometry,
    "forearm geometry must be shared across scout and guia"
  );

  // Dynamic group neckerchief updates remain 100% compatible
  updateAvatarScarf(scoutA, "#dc2626", "#facc15");
  assert.equal(scoutA.userData.scarf.material.color.getHexString(), "dc2626");
  assert.equal(scoutA.userData.scarfBorder.material.color.getHexString(), "facc15");

  applyGroupScarfColorsToAllAvatars({
    state: { groupConfig: { scarfPrimary: "#2563eb", scarfBorder: "#ffffff" } },
    playerAvatarMesh: scoutA,
    peerActors: [{ mesh: scoutB }],
    remotePlayers: [{ mesh: guia }],
  });
  assert.equal(scoutA.userData.scarf.material.color.getHexString(), "2563eb");
  assert.equal(scoutB.userData.scarfBorder.material.color.getHexString(), "d9d9d9");
  assert.equal(guia.userData.scarf.material.color.getHexString(), "2563eb");
});

test("Articulated avatar bends knees/elbows while running, breathes in idle, and grips handlebars with synchronized pedaling in bike mode", () => {
  const avatar = createScoutAvatar(0x22c55e, true, { avatarType: "scout" });
  const { riderRig, body, upperBody, legL, legR, kneeL, kneeR, armL, armR, elbowL, elbowR } =
    avatar.userData;

  // Running stride activates knee flexion (>0) and elbow flexion (<0)
  for (let i = 0; i < 6; i++) {
    animateScoutAvatar(avatar, true, true, 0.04, 0.5 + i * 0.04);
  }
  assert.ok(kneeL.rotation.x > 0.1 || kneeR.rotation.x > 0.1, "running must flex knees");
  assert.ok(elbowL.rotation.x < -0.3 && elbowR.rotation.x < -0.3, "running must flex elbows");
  assert.ok(upperBody.rotation.x > 0.05, "running must lean torso forward");

  // Idle breathing keeps torso/arms alive without freezing
  animateScoutAvatar(avatar, false, false, 0.04, 0.2);
  const breathScaleA = upperBody.scale.y;
  animateScoutAvatar(avatar, false, false, 0.04, 1.4);
  const breathScaleB = upperBody.scale.y;
  assert.notEqual(breathScaleA, breathScaleB, "idle breathing should subtly modulate torso scale");

  // Bike mode: forward torso lean, arms reaching handlebars with bent elbows, knees synchronized to pedaling
  avatar.userData.bikeActive = true;
  avatar.userData.bikeSpeed = BIKE_SPEED;
  for (let i = 0; i < 10; i++) {
    animateScoutAvatar(avatar, true, false, 0.05, 2.0 + i * 0.05);
  }
  const kneeLPhaseA = kneeL.rotation.x;
  const legLPhaseA = legL.rotation.x;
  assert.ok(upperBody.rotation.x > 0.2, "cyclist torso must lean forward toward handlebars");
  assert.ok(armL.rotation.x < -0.6 && armR.rotation.x < -0.6, "arms must extend forward to handlebars");
  assert.ok(elbowL.rotation.x < -0.15 && elbowR.rotation.x < -0.15, "elbows must flex on handlebars");
  assert.ok(kneeL.rotation.x > 0.2 && kneeR.rotation.x > 0.2, "knees must flex during pedaling");
  assert.equal(body.parent, riderRig, "riderRig hierarchy must remain intact");

  // Advance pedal phase and confirm synchronized knee/hip cycle changes
  for (let i = 0; i < 6; i++) {
    animateScoutAvatar(avatar, true, false, 0.05, 2.5 + i * 0.05);
  }
  assert.notEqual(kneeL.rotation.x, kneeLPhaseA, "knee flexion must animate with pedal phase");
  assert.notEqual(legL.rotation.x, legLPhaseA, "hip angle must animate with pedal phase");

  // Balanced avatar scale keeps aerial & Scout Cam legibility while preserving real-world proportion vs curbs, doors & vehicles
  assert.ok(AVATAR_SCALE >= 0.065 && AVATAR_SCALE <= 0.078, `AVATAR_SCALE (${AVATAR_SCALE}) should stay in balanced [0.065, 0.078] range`);
  assert.equal(avatar.scale.x, AVATAR_SCALE);
  assert.equal(avatar.scale.y, AVATAR_SCALE);
  assert.equal(avatar.scale.z, AVATAR_SCALE);
});
