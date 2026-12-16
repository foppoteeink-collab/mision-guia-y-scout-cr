import * as THREE from "three";
import { ARGOLLA_COURT, buildArgollaInstancedArena, buildAimArrowIndicator } from "./argollaArena.js";

export function createArgollaIndia(shared) {
  const { createScoutAvatar, animateScoutAvatar, showMapToast, onPlayerTeleport, onCameraZoomOverride, onAwardReward, enterMinigameArena, getPlayerGroup, getPlayerAvatarMesh, getCamera, getDomElement, getTimeOfDay, setMinigameSprinting, gameGroup, bannerEl, bannerTitleEl, bannerStatusEl, bannerScoreEl, bannerActionsEl, touchControlsEl, passBigHudEl, triggerBigPassSplash, getActiveMode, setActiveMode, scheduleStopMinigame, clearGameObjects, createTeamFootRing, stopMinigame } = shared;
  let argolla = null;

  const argollaInput = {
    sprintKey: false,
    sprintBtn: false,
    sprintPointerId: null,
    aimSpaceKey: false,
    aimSecondaryKey: false,
    aimBtn: false,
    aimPointerId: null,
    aimMouseCanvas: false,
    aimMousePointerId: null,
    mouseOnCanvas: false,
    mouseNdc: new THREE.Vector2(),
  };
  const raycaster = new THREE.Raycaster();
  const courtGroundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const rayHitPoint = new THREE.Vector3();



  // =========================================================================
  // MINIJUEGO 2: ARGOLLA INDIA (PLANCHÉ DEL PARQUE EL BOSQUE 14×8)
  // =========================================================================
  function clampArgollaEntityPos(vec, { allowCrease = false, pad = 0.42 } = {}) {
    const maxX = ARGOLLA_COURT.halfW - pad;
    const maxZ = ARGOLLA_COURT.halfD - pad;
    vec.x = THREE.MathUtils.clamp(vec.x, -maxX, maxX);
    vec.z = THREE.MathUtils.clamp(vec.z, -maxZ, maxZ);
    vec.y = 0;

    if (!allowCrease) {
      for (const bx of [-ARGOLLA_COURT.bordonX, ARGOLLA_COURT.bordonX]) {
        const dx = vec.x - bx;
        const dz = vec.z;
        const dist = Math.hypot(dx, dz);
        const minR = ARGOLLA_COURT.bordonCreaseR + 0.22;
        if (dist < minR) {
          if (dist > 1e-4) {
            vec.x = bx + (dx / dist) * minR;
            vec.z = (dz / dist) * minR;
          } else {
            vec.x = bx + (bx > 0 ? -minR : minR);
          }
          vec.x = THREE.MathUtils.clamp(vec.x, -maxX, maxX);
          vec.z = THREE.MathUtils.clamp(vec.z, -maxZ, maxZ);
        }
      }
    }
  }

  function createScaledCourtAvatarRig(colorHex) {
    const rig = new THREE.Group();
    const avatarMesh = createScoutAvatar(colorHex, false);
    const baseS = avatarMesh.scale && avatarMesh.scale.x > 0.001 ? avatarMesh.scale.x : 0.09;
    rig.scale.setScalar(ARGOLLA_COURT.avatarScale / baseS);
    rig.add(avatarMesh);
    return { rig, avatarMesh };
  }

  function startArgollaIndia() {
    stopMinigame(true);
    setActiveMode("argolla");
    clearGameObjects();

    const { arenaGroup, floorMesh } = buildArgollaInstancedArena(
      typeof getTimeOfDay === "function" ? getTimeOfDay() : "day"
    );
    gameGroup.add(arenaGroup);

    if (typeof enterMinigameArena === "function") {
      enterMinigameArena(
        {
          minX: -ARGOLLA_COURT.halfW,
          maxX: ARGOLLA_COURT.halfW,
          minZ: -ARGOLLA_COURT.halfD,
          maxZ: ARGOLLA_COURT.halfD,
          groundY: 0,
          floorMesh,
        },
        {
          spawnX: -2.6,
          spawnZ: 0,
          spawnRotY: Math.PI / 2,
          targetAvatarScale: ARGOLLA_COURT.avatarScale,
          minX: -6.0,
          maxX: 6.0,
          minZ: -3.2,
          maxZ: 3.2,
          zoom: 0.62,
          minZoom: 0.38,
          maxZoom: 1.02,
          azimuth: 0,
          allowRotation: true,
        }
      );
    } else {
      document.body.classList.add("in-minigame-arena");
      onPlayerTeleport(-2.6, 0);
      onCameraZoomOverride(0.62);
    }

    // Proportional team rings under feet (world-space so 5× avatar scale stays crisp)
    const playerFootRing = createTeamFootRing(0x38bdf8, { isSelf: true, radius: 0.5 });
    arenaGroup.add(playerFootRing);

    const carrierHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.67, 32),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    carrierHalo.rotation.x = -Math.PI / 2;
    carrierHalo.position.y = 0.022;
    arenaGroup.add(carrierHalo);

    // Left (Blue) and Right (Red) Bordoneros scaled ~5× with tall Scout staves (bordones)
    function createBordonero(x, z, colorHex) {
      const grp = new THREE.Group();
      grp.position.set(x, 0, z);

      const { rig, avatarMesh } = createScaledCourtAvatarRig(colorHex);
      rig.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      const footRing = createTeamFootRing(colorHex, { radius: 0.46 });

      const staff = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.042, 1.66, 8),
        new THREE.MeshStandardMaterial({ color: 0x854d0e, roughness: 0.72 })
      );
      staff.position.set(x < 0 ? 0.28 : -0.28, 0.83, 0);

      const topTarget = new THREE.Mesh(
        new THREE.TorusGeometry(0.24, 0.038, 10, 24),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      topTarget.position.set(x < 0 ? 0.28 : -0.28, 1.56, 0);
      topTarget.rotation.y = Math.PI / 2;

      grp.add(rig, footRing, staff, topTarget);
      arenaGroup.add(grp);
      return { grp, avatar: avatarMesh, pos: new THREE.Vector3(x, 0, z), topTarget };
    }

    const blueBordonero = createBordonero(-ARGOLLA_COURT.bordonX, 0, 0x3b82f6);
    const redBordonero = createBordonero(ARGOLLA_COURT.bordonX, 0, 0xef4444);

    // 2 Blue Ally Bots + 2 Red Rival Bots scaled ~5× with world-space team foot rings
    function makeCourtBot(x, z, team, id) {
      const colorHex = team === "blue" ? 0x3b82f6 : 0xef4444;
      const { rig, avatarMesh } = createScaledCourtAvatarRig(colorHex);
      rig.position.set(x, 0, z);
      rig.rotation.y = team === "blue" ? Math.PI / 2 : -Math.PI / 2;
      arenaGroup.add(rig);

      const footRing = createTeamFootRing(colorHex, { radius: 0.46 });
      footRing.position.set(x, 0.016, z);
      arenaGroup.add(footRing);

      return {
        id,
        team,
        rig,
        avatarMesh,
        footRing,
        pos: new THREE.Vector3(x, 0, z),
        home: new THREE.Vector3(x, 0, z),
        phase: id * 2.1 + (team === "red" ? 1.1 : 0),
        speed: team === "blue" ? 3.05 : 2.88,
      };
    }

    const allies = [
      makeCourtBot(-0.6, -2.15, "blue", 0),
      makeCourtBot(1.2, 2.15, "blue", 1),
    ];
    const enemies = [
      makeCourtBot(1.4, -1.55, "red", 0),
      makeCourtBot(3.4, 1.45, "red", 1),
    ];

    // Proportional Golden 3D Argolla India ring
    const ringMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.2, 0.048, 12, 26),
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xd97706,
        emissiveIntensity: 0.72,
        roughness: 0.3,
      })
    );
    ringMesh.rotation.x = Math.PI / 2;
    arenaGroup.add(ringMesh);

    const aimArrow = buildAimArrowIndicator();
    arenaGroup.add(aimArrow.root);

    // Magnetic target-lock ring shown under snapped Ally (green) or Red Bordonero (gold)
    const targetLockMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const targetLockRing = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.72, 32), targetLockMat);
    targetLockRing.rotation.x = -Math.PI / 2;
    targetLockRing.position.y = 0.028;
    targetLockRing.visible = false;
    arenaGroup.add(targetLockRing);

    argollaInput.sprintKey = false;
    argollaInput.sprintBtn = false;
    argollaInput.sprintPointerId = null;
    argollaInput.aimSpaceKey = false;
    argollaInput.aimSecondaryKey = false;
    argollaInput.aimBtn = false;
    argollaInput.aimPointerId = null;
    argollaInput.aimMouseCanvas = false;
    argollaInput.aimMousePointerId = null;

    const startPos = ctx.getPlayerPos().clone();
    argolla = {
      arenaGroup,
      blueScore: 0,
      redScore: 0,
      winScore: 3,
      holder: "player", // "player" | "ally0" | "ally1" | "enemy0" | "enemy1" | "flying" | "loose"
      passesChain: 0,
      stepsDist: 0,
      maxStepDist: 6.4, // Generous 3 strides so players have comfortable room to set up passes
      lastPlayerPos: startPos.clone(),
      facingAngle: Math.PI / 2,
      botHoldTimer: 0,
      stealCooldown: 0,
      stamina: 1.0,
      staminaLock: 0,
      sprinting: false,
      fintaBurst: 0,
      isAiming: false,
      aimHoldTime: 0,
      aimAngle: Math.PI / 2,
      aimCharge: 0,
      aimDist: 5.0,
      lockedTarget: null, // null | { kind: "ally", idx: 0|1, pos } | { kind: "goal", pos }
      flight: {
        pos: new THREE.Vector3(-2.6, 0.92, 0),
        vel: new THREE.Vector3(),
        thrownBy: "player",
        homingTarget: null, // null | "ally0" | "ally1" | "player"
        elapsed: 0,
        bounced: false,
      },
      blueBordonero,
      redBordonero,
      allies,
      enemies,
      ringMesh,
      playerFootRing,
      carrierHalo,
      aimArrow,
      targetLockRing,
      targetLockMat,
      hudEls: null,
    };

    bannerEl.classList.remove("hidden");
    bannerEl.classList.add("is-argolla-hud");
    bannerTitleEl.textContent = "⭕ Argolla India — Planché de El Bosque";
    mountArgollaHUD();
    syncArgollaHUD();
    showMapToast(
      "⭕ Toca Espacio/Lanzar para PASE RÁPIDO al aliado • Mantén para apuntar al Bordón • Shift: Sprint",
      4400
    );
  }

  function normalizeAngleDelta(a, b) {
    let d = (a - b + Math.PI) % (Math.PI * 2);
    if (d < 0) d += Math.PI * 2;
    return d - Math.PI;
  }

  // Finds magnetic pass/goal target so passing to teammates feels effortless and accurate
  function evaluateArgollaAimTarget(fromPos, rawAngle, { forceQuickPass = false } = {}) {
    if (!argolla) return null;

    // On quick tap (< 0.25s): shoot at Red Bordonero if passesChain >= 3 and facing it, else auto-pass to best open Ally!
    if (forceQuickPass) {
      const gDx = argolla.redBordonero.pos.x - fromPos.x;
      const gDz = argolla.redBordonero.pos.z - fromPos.z;
      const gDist = Math.hypot(gDx, gDz);
      const gAng = Math.atan2(gDx, gDz);
      if (argolla.passesChain >= 3 && gDist < 8.2 && Math.abs(normalizeAngleDelta(gAng, rawAngle)) < 0.62) {
        return { kind: "goal", pos: argolla.redBordonero.pos, angle: gAng, dist: gDist };
      }

      let bestAlly = null;
      let bestScore = Infinity;
      argolla.allies.forEach((ally, idx) => {
        const dx = ally.pos.x - fromPos.x;
        const dz = ally.pos.z - fromPos.z;
        const dist = Math.hypot(dx, dz);
        const ang = Math.atan2(dx, dz);
        const angDiff = Math.abs(normalizeAngleDelta(ang, rawAngle));
        const score = angDiff * 2.4 + dist * 0.12;
        if (score < bestScore) {
          bestScore = score;
          bestAlly = { kind: "ally", idx, pos: ally.pos, angle: ang, dist };
        }
      });
      return bestAlly;
    }

    // While holding aim: generous 46° magnetic cone for Allies and 30° cone for Red Bordonero
    let locked = null;
    let bestConeMetric = Infinity;

    argolla.allies.forEach((ally, idx) => {
      const dx = ally.pos.x - fromPos.x;
      const dz = ally.pos.z - fromPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.6 || dist > 10.5) return;
      const ang = Math.atan2(dx, dz);
      const angDiff = Math.abs(normalizeAngleDelta(ang, rawAngle));
      // Hold-aim is FREE aim now (no ally magnetism); quick tap handles passes
      void angDiff;
      void idx;
      void ang;
      void bestConeMetric;
    });

    const gDx = argolla.redBordonero.pos.x - fromPos.x;
    const gDz = argolla.redBordonero.pos.z - fromPos.z;
    const gDist = Math.hypot(gDx, gDz);
    if (gDist < 10.2) {
      const gAng = Math.atan2(gDx, gDz);
      const gDiff = Math.abs(normalizeAngleDelta(gAng, rawAngle));
      const goalCone = 0.2; // tiny assist (~11°) only when truly pointing at the Red Bordón
      if (gDiff < goalCone) {
        locked = { kind: "goal", pos: argolla.redBordonero.pos, angle: gAng, dist: gDist };
      }
    }

    return locked;
  }

  function triggerArgollaFintaImpulse() {
    if (!argolla) return;
    if (argolla.stamina > 0.12 && argolla.staminaLock <= 0) {
      argolla.fintaBurst = 0.18;
    }
  }

  function beginArgollaAim() {
    if (!argolla) return;
    if (argolla.holder !== "player") {
      tryArgollaSteal();
      return;
    }
    if (argolla.isAiming) return;
    argolla.isAiming = true;
    argolla.aimHoldTime = 0;
    argolla.aimCharge = 0.12;
    argolla.aimAngle = argolla.facingAngle;
    argolla.aimDist = 4.4;
    argolla.lockedTarget = evaluateArgollaAimTarget(ctx.getPlayerPos(), argolla.aimAngle);
    argolla.aimArrow.root.visible = true;
    syncArgollaHUD();
  }

  function launchArgollaParabolic(fromPos, targetPos, thrownBy, homingTarget = null) {
    if (!argolla) return;
    const dx = targetPos.x - fromPos.x;
    const dz = targetPos.z - fromPos.z;
    const horizDist = Math.max(1.0, Math.hypot(dx, dz));
    const dirX = dx / horizDist;
    const dirZ = dz / horizDist;

    const isFriendlyPass = Boolean(homingTarget);
    const gravity = isFriendlyPass ? 14.5 : 16.5;
    const flightTime = isFriendlyPass
      ? THREE.MathUtils.clamp(0.32 + horizDist * 0.048, 0.34, 0.72)
      : THREE.MathUtils.clamp(0.35 + horizDist * 0.052, 0.38, 0.88);
    const startY = 0.96;
    const endY = isFriendlyPass ? 0.96 : thrownBy === "enemy" || horizDist > 4.6 ? 1.3 : 0.92;
    const vy = (endY - startY + 0.5 * gravity * flightTime * flightTime) / flightTime;

    argolla.holder = "flying";
    argolla.isAiming = false;
    argolla.lockedTarget = null;
    argolla.aimArrow.root.visible = false;
    argolla.targetLockRing.visible = false;
    argolla.flight.pos.set(fromPos.x + dirX * 0.42, startY, fromPos.z + dirZ * 0.42);
    argolla.flight.vel.set((dirX * horizDist) / flightTime, vy, (dirZ * horizDist) / flightTime);
    argolla.flight.thrownBy = thrownBy;
    argolla.flight.homingTarget = homingTarget;
    argolla.flight.gravity = gravity;
    argolla.flight.elapsed = 0;
    argolla.flight.bounced = false;
    argolla.stepsDist = 0;
    syncArgollaHUD();
  }

  function releaseArgollaAimThrow() {
    if (!argolla || !argolla.isAiming) return;
    if (
      argollaInput.aimSpaceKey ||
      argollaInput.aimSecondaryKey ||
      argollaInput.aimBtn ||
      argollaInput.aimMouseCanvas
    ) {
      return; // Still held by another active input
    }
    const wasQuickTap = argolla.aimHoldTime < 0.25 && !argollaInput.aimMouseCanvas;
    argolla.isAiming = false;
    argolla.aimArrow.root.visible = false;
    argolla.targetLockRing.visible = false;
    if (argolla.holder !== "player") {
      syncArgollaHUD();
      return;
    }
    const pPos = ctx.getPlayerPos();
    const lock = wasQuickTap
      ? evaluateArgollaAimTarget(pPos, argolla.aimAngle, { forceQuickPass: true })
      : argolla.lockedTarget;
    argolla.lockedTarget = null;

    if (lock && lock.kind === "ally") {
      const ally = argolla.allies[lock.idx];
      launchArgollaParabolic(pPos, ally.pos, "player", `ally${lock.idx}`);
      return;
    }
    if (lock && lock.kind === "goal") {
      launchArgollaParabolic(pPos, lock.pos, "player", null);
      return;
    }

    const dirX = Math.sin(argolla.aimAngle);
    const dirZ = Math.cos(argolla.aimAngle);
    const target = new THREE.Vector3(
      pPos.x + dirX * argolla.aimDist,
      0,
      pPos.z + dirZ * argolla.aimDist
    );
    launchArgollaParabolic(pPos, target, "player", null);
  }

  function tryArgollaSteal() {
    if (!argolla || argolla.stealCooldown > 0) return;
    const pPos = ctx.getPlayerPos();
    if (argolla.holder.startsWith("enemy")) {
      const idx = argolla.holder === "enemy0" ? 0 : 1;
      const enemy = argolla.enemies[idx];
      const dist = Math.hypot(pPos.x - enemy.pos.x, pPos.z - enemy.pos.z);
      if (dist <= 1.65) {
        argolla.holder = "player";
        argolla.passesChain = 0;
        argolla.stepsDist = 0;
        argolla.stealCooldown = 0.7;
        argolla.lastPlayerPos.copy(pPos);
        showMapToast("⚡ ¡Interceptaste la argolla! Mantén Espacio para apuntar y lanzar", 2100);
        syncArgollaHUD();
      } else {
        showMapToast("🏃 Acércate más al rival con Shift / Sprint para robar la argolla", 1400);
      }
    } else if (argolla.holder === "loose") {
      const dist = Math.hypot(pPos.x - argolla.flight.pos.x, pPos.z - argolla.flight.pos.z);
      if (dist <= 1.45) {
        argolla.holder = "player";
        argolla.stepsDist = 0;
        argolla.lastPlayerPos.copy(pPos);
        syncArgollaHUD();
      }
    }
  }

  // Top banner holds ONLY Score, Stamina bar & Salir; large circular action buttons live in bottom-right thumb zone
  function mountArgollaHUD() {
    if (!argolla) return;
    bannerActionsEl.innerHTML = `
      <div class="mg-stamina-pill" title="Stamina de Sprint / Finta">
        <span style="font-size:12px;color:#bae6fd;">⚡</span>
        <div class="mg-stamina-track">
          <div id="mg-stamina-fill" class="mg-stamina-fill"></div>
        </div>
      </div>
    `;

    const staminaFill = document.getElementById("mg-stamina-fill");
    let sprintBtn = null;
    let throwBtn = null;
    let throwIconEl = null;
    let throwLabelEl = null;
    let throwSubEl = null;

    if (touchControlsEl) {
      touchControlsEl.classList.remove("hidden");
      touchControlsEl.innerHTML = `
        <button id="mg-sprint-btn" type="button" class="mg-circle-btn mg-btn-sprint" aria-label="Sprint y Finta">
          <span class="mg-btn-icon">⚡</span>
          <span class="mg-btn-label">Sprint</span>
          <span class="mg-btn-sub">Finta</span>
        </button>
        <button id="mg-throw-btn" type="button" class="mg-circle-btn mg-btn-throw" aria-label="Apuntar y Lanzar">
          <span class="mg-btn-icon" id="mg-throw-icon">🎯</span>
          <span class="mg-btn-label" id="mg-throw-label">Lanzar</span>
          <span class="mg-btn-sub" id="mg-throw-sub">Mantener</span>
        </button>
      `;

      sprintBtn = document.getElementById("mg-sprint-btn");
      throwBtn = document.getElementById("mg-throw-btn");
      throwIconEl = document.getElementById("mg-throw-icon");
      throwLabelEl = document.getElementById("mg-throw-label");
      throwSubEl = document.getElementById("mg-throw-sub");

      if (sprintBtn) {
        sprintBtn.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            sprintBtn.setPointerCapture(e.pointerId);
          } catch {
            // Ignore capture errors
          }
          argollaInput.sprintBtn = true;
          argollaInput.sprintPointerId = e.pointerId;
          sprintBtn.classList.add("is-held");
          triggerArgollaFintaImpulse();
        });
        const endSprint = (e) => {
          if (argollaInput.sprintPointerId !== null && e.pointerId !== argollaInput.sprintPointerId) return;
          argollaInput.sprintBtn = false;
          argollaInput.sprintPointerId = null;
          sprintBtn.classList.remove("is-held");
        };
        sprintBtn.addEventListener("pointerup", endSprint);
        sprintBtn.addEventListener("pointercancel", endSprint);
      }

      if (throwBtn) {
        throwBtn.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            throwBtn.setPointerCapture(e.pointerId);
          } catch {
            // Ignore capture errors
          }
          if (argolla && argolla.holder === "player") {
            argollaInput.aimBtn = true;
            argollaInput.aimPointerId = e.pointerId;
            throwBtn.classList.add("is-held");
            beginArgollaAim();
          } else {
            tryArgollaSteal();
          }
        });
        const endThrow = (e) => {
          if (argollaInput.aimPointerId !== null && e.pointerId !== argollaInput.aimPointerId) return;
          if (!argollaInput.aimBtn) return;
          e.preventDefault();
          argollaInput.aimBtn = false;
          argollaInput.aimPointerId = null;
          throwBtn.classList.remove("is-held");
          releaseArgollaAimThrow();
        };
        throwBtn.addEventListener("pointerup", endThrow);
        throwBtn.addEventListener("pointercancel", endThrow);
      }
    }

    if (passBigHudEl) {
      passBigHudEl.classList.remove("hidden");
      passBigHudEl.innerHTML = `
        <div id="mg-pass-big-num" class="mg-pass-big-num">0</div>
        <div class="mg-pass-big-meta">
          <span id="mg-pass-big-title" class="mg-pass-big-title">PASES</span>
          <div class="mg-pass-pips">
            <span class="mg-pass-pip" data-pip="1"></span>
            <span class="mg-pass-pip" data-pip="2"></span>
            <span class="mg-pass-pip" data-pip="3"></span>
          </div>
        </div>
      `;
    }

    argolla.hudEls = {
      staminaFill,
      sprintBtn,
      throwBtn,
      throwIconEl,
      throwLabelEl,
      throwSubEl,
      passNumEl: document.getElementById("mg-pass-big-num"),
      passTitleEl: document.getElementById("mg-pass-big-title"),
      passPipEls: passBigHudEl ? Array.from(passBigHudEl.querySelectorAll(".mg-pass-pip")) : [],
    };
  }

  function syncArgollaHUD() {
    if (!argolla) return;
    const stepsUsed = Math.min(3, Math.floor((argolla.stepsDist / argolla.maxStepDist) * 3));
    const controlsHelp = "WASD: Mover • TOCA Espacio = PASE al aliado • MANTÉN Espacio = TIRO al BORDÓN ROJO (🎯 flecha) • Shift: Sprint";

    if (argolla.holder === "player") {
      if (argolla.isAiming) {
        const lockLabel =
          argolla.lockedTarget?.kind === "goal"
            ? "🎯 ¡FLECHA DORADA = apuntas al BORDÓN ROJO! Suelta para TIRAR"
            : "🎯 TIRO: la flecha muestra hacia dónde vuela la argolla. Apunta al aro del BORDÓN ROJO y suelta";
        bannerStatusEl.textContent = lockLabel;
      } else {
        bannerStatusEl.textContent = `${controlsHelp} • Pasos: ${stepsUsed}/3`;
      }
    } else {
      bannerStatusEl.textContent = controlsHelp;
    }

    bannerScoreEl.textContent = `🔵 ${argolla.blueScore} - ${argolla.redScore} 🔴`;

    // Sync Giant Pass Counter Badge
    if (passBigHudEl && argolla.hudEls) {
      const pCount = argolla.passesChain;
      const isReady = pCount >= 3;
      passBigHudEl.classList.toggle("is-ready", isReady);
      if (argolla.hudEls.passNumEl) {
        argolla.hudEls.passNumEl.textContent = String(pCount);
      }
      if (argolla.hudEls.passTitleEl) {
        argolla.hudEls.passTitleEl.textContent = isReady ? "🔥 ¡AL BORDÓN!" : "PASES";
      }
      if (argolla.hudEls.passPipEls) {
        argolla.hudEls.passPipEls.forEach((pip, idx) => {
          pip.classList.toggle("filled", pCount > idx);
        });
      }
    }

    if (argolla.hudEls?.throwBtn) {
      const { throwBtn, throwIconEl, throwLabelEl, throwSubEl } = argolla.hudEls;
      const isCarrier = argolla.holder === "player";
      const isEnemyCarrier = argolla.holder.startsWith("enemy");
      throwBtn.classList.toggle("is-defend", isEnemyCarrier);
      throwBtn.classList.toggle("is-flight", !isCarrier && !isEnemyCarrier);

      if (isCarrier) {
        const isLockedAlly = argolla.isAiming && argolla.lockedTarget?.kind === "ally";
        if (throwIconEl) throwIconEl.textContent = isLockedAlly ? "🤝" : "🎯";
        if (throwLabelEl) {
          throwLabelEl.textContent = argolla.isAiming
            ? isLockedAlly
              ? "Pasar"
              : "Soltar"
            : argolla.passesChain >= 3
              ? "Lanzar"
              : "Pasar";
        }
        if (throwSubEl) {
          throwSubEl.textContent = argolla.isAiming ? "Soltar" : "Toca / Mantén";
        }
      } else if (isEnemyCarrier) {
        if (throwIconEl) throwIconEl.textContent = "🛡️";
        if (throwLabelEl) throwLabelEl.textContent = "Robar";
        if (throwSubEl) throwSubEl.textContent = "Tocar";
      } else {
        if (throwIconEl) throwIconEl.textContent = "⭕";
        if (throwLabelEl) throwLabelEl.textContent = "Argolla";
        if (throwSubEl) throwSubEl.textContent = "En juego";
      }
    }
  }

  function scoreArgollaPoint(scoringTeam) {
    if (!argolla) return;
    argolla.isAiming = false;
    argolla.aimArrow.root.visible = false;
    argolla.passesChain = 0;
    argolla.stepsDist = 0;

    if (scoringTeam === "blue") {
      argolla.blueScore++;
      showMapToast(
        `🎯 ¡ARGOLLA ENCESTADA EN EL BORDÓN ROJO! (🔵 ${argolla.blueScore} - ${argolla.redScore} 🔴)`,
        2800
      );
      syncArgollaHUD();
      if (argolla.blueScore >= argolla.winScore) {
        onAwardReward(
          180,
          40,
          "⭕",
          "Victoria en Argolla India — Planché El Bosque",
          "Ganaste el partido 3v3 de Argolla India en el Planché Reglamentario 14×8 de Parque El Bosque."
        );
        scheduleStopMinigame(1800);
        return;
      }
      argolla.holder = "enemy0";
      argolla.botHoldTimer = 1.4;
      argolla.enemies[0].pos.set(2.4, 0, -1.2);
      argolla.enemies[0].rig.position.copy(argolla.enemies[0].pos);
      argolla.enemies[0].footRing.position.set(2.4, 0.016, -1.2);
    } else {
      argolla.redScore++;
      showMapToast(
        `🔴 Punto Rojo en el Bordón Azul (🔵 ${argolla.blueScore} - ${argolla.redScore} 🔴)`,
        2500
      );
      syncArgollaHUD();
      if (argolla.redScore >= argolla.winScore) {
        showMapToast("💪 ¡Gran partido en el Planché de El Bosque! Ganó el Equipo Rojo — ¡revancha!", 3000);
        scheduleStopMinigame(1800);
        return;
      }
      argolla.holder = "player";
      argolla.lastPlayerPos.copy(ctx.getPlayerPos());
    }
    syncArgollaHUD();
  }

  // Keyboard & Secondary Mouse-Aim listeners for Argolla India (never touches Ctrl/Cmd!)
  window.addEventListener("keydown", (e) => {
    if (getActiveMode() !== "argolla" || !argolla) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = document.activeElement ? document.activeElement.tagName : "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;

    if (e.code === "Space") {
      e.preventDefault();
      if (!argollaInput.aimSpaceKey) {
        argollaInput.aimSpaceKey = true;
        beginArgollaAim();
      }
    } else if (e.code === "KeyF") {
      e.preventDefault();
      if (!argollaInput.aimSecondaryKey) {
        argollaInput.aimSecondaryKey = true;
        beginArgollaAim();
      }
    } else if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
      if (!argollaInput.sprintKey) {
        argollaInput.sprintKey = true;
        triggerArgollaFintaImpulse();
      }
    }
  });

  window.addEventListener("keyup", (e) => {
    if (getActiveMode() !== "argolla" || !argolla) return;
    if (e.code === "Space") {
      if (argollaInput.aimSpaceKey) {
        argollaInput.aimSpaceKey = false;
        releaseArgollaAimThrow();
      }
    } else if (e.code === "KeyF") {
      if (argollaInput.aimSecondaryKey) {
        argollaInput.aimSecondaryKey = false;
        releaseArgollaAimThrow();
      }
    } else if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
      argollaInput.sprintKey = false;
    }
  });

  function updateArgollaMouseNdc(clientX, clientY, domEl) {
    const rect = domEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      argollaInput.mouseOnCanvas = true;
      argollaInput.mouseNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
    }
  }

  // Secondary PC/Mac Left-Click hold & release on 3D canvas to aim & throw when carrying the Argolla
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (getActiveMode() !== "argolla" || !argolla) return;
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      const domEl = typeof getDomElement === "function" ? getDomElement() : null;
      if (!domEl || e.target !== domEl) return;
      if (argolla.holder === "player") {
        e.preventDefault();
        e.stopImmediatePropagation();
        updateArgollaMouseNdc(e.clientX, e.clientY, domEl);
        argollaInput.aimMouseCanvas = true;
        argollaInput.aimMousePointerId = e.pointerId;
        beginArgollaAim();
      }
    },
    true
  );

  window.addEventListener("pointermove", (e) => {
    if (getActiveMode() !== "argolla" || !argolla) return;
    if (e.pointerType === "touch") return;
    const domEl = typeof getDomElement === "function" ? getDomElement() : null;
    if (!domEl) return;
    if (e.target === domEl || argollaInput.aimMouseCanvas) {
      updateArgollaMouseNdc(e.clientX, e.clientY, domEl);
    } else {
      argollaInput.mouseOnCanvas = false;
    }
  });

  window.addEventListener("pointerup", (e) => {
    if (getActiveMode() !== "argolla" || !argolla) return;
    if (argollaInput.aimMouseCanvas && e.pointerId === argollaInput.aimMousePointerId) {
      argollaInput.aimMouseCanvas = false;
      argollaInput.aimMousePointerId = null;
      releaseArgollaAimThrow();
    }
  });

  function update(dt, elapsed, playerPos) {
    if (!argolla) return;
    if (argolla.stealCooldown > 0) argolla.stealCooldown -= dt;
    if (argolla.staminaLock > 0) argolla.staminaLock -= dt;

    // 1) Proportional court pace (~5× scaled Scouts), Sprint/Finta stamina boost & strict 14×8 bounds
    let rawDx = playerPos.x - argolla.lastPlayerPos.x;
    let rawDz = playerPos.z - argolla.lastPlayerPos.z;
    let rawStep = Math.hypot(rawDx, rawDz);

    // Boost base overworld walk delta to match ~0.45 avatar height on 14×8 court
    if (rawStep > 0.0002 && rawStep < 0.35) {
      const courtPaceBoost = 1.35;
      playerPos.x += rawDx * courtPaceBoost;
      playerPos.z += rawDz * courtPaceBoost;
      rawDx = playerPos.x - argolla.lastPlayerPos.x;
      rawDz = playerPos.z - argolla.lastPlayerPos.z;
      rawStep = Math.hypot(rawDx, rawDz);
    }

    if (rawStep > 0.0015) {
      argolla.facingAngle = Math.atan2(rawDx, rawDz);
    } else {
      const av = typeof getPlayerAvatarMesh === "function" ? getPlayerAvatarMesh() : null;
      if (av && typeof av.rotation?.y === "number" && Math.abs(av.rotation.y) > 0.001) {
        argolla.facingAngle = av.rotation.y;
      }
    }

    const wantSprint = argollaInput.sprintKey || argollaInput.sprintBtn || argolla.fintaBurst > 0;
    let isSprintingNow = false;
    if (wantSprint && argolla.stamina > 0.02 && argolla.staminaLock <= 0) {
      isSprintingNow = true;
      argolla.stamina = Math.max(0, argolla.stamina - dt * 0.82);
      if (argolla.stamina <= 0.005) {
        argolla.stamina = 0;
        argolla.staminaLock = 0.45;
      }

      const dirX = rawStep > 0.0015 ? rawDx / rawStep : Math.sin(argolla.facingAngle);
      const dirZ = rawStep > 0.0015 ? rawDz / rawStep : Math.cos(argolla.facingAngle);
      const extraSpeed = argolla.fintaBurst > 0 ? 4.4 : rawStep > 0.001 ? 2.65 : 0;
      if (extraSpeed > 0) {
        playerPos.x += dirX * extraSpeed * dt;
        playerPos.z += dirZ * extraSpeed * dt;
        const avatarMesh = typeof getPlayerAvatarMesh === "function" ? getPlayerAvatarMesh() : null;
        if (avatarMesh) avatarMesh.rotation.y = Math.atan2(dirX, dirZ);
      }
    } else {
      argolla.stamina = Math.min(1, argolla.stamina + dt * 0.76);
    }

    if (argolla.fintaBurst > 0) {
      argolla.fintaBurst = Math.max(0, argolla.fintaBurst - dt);
    }
    argolla.sprinting = isSprintingNow;
    if (typeof setMinigameSprinting === "function") {
      setMinigameSprinting(isSprintingNow);
    }

    // Hard clamp player strictly inside 14×8 court and outside goal creases
    clampArgollaEntityPos(playerPos, { allowCrease: false, pad: 0.44 });
    const pGroup = typeof getPlayerGroup === "function" ? getPlayerGroup() : null;
    if (pGroup) pGroup.position.copy(playerPos);

    // Update live stamina bar fill without rebuilding DOM
    if (argolla.hudEls?.staminaFill) {
      argolla.hudEls.staminaFill.style.width = `${Math.round(argolla.stamina * 100)}%`;
      argolla.hudEls.staminaFill.style.opacity = argolla.staminaLock > 0 ? "0.45" : "1";
    }

    // Position player team foot ring
    argolla.playerFootRing.position.set(playerPos.x, 0.016, playerPos.z);

    // 2) Aiming directional arrow + Magnetic Pass/Goal Lock while holding Espacio / F / Mouse / Lanzar
    if (argolla.isAiming && argolla.holder === "player") {
      argolla.aimHoldTime += dt;
      argolla.aimCharge = Math.min(1, argolla.aimCharge + dt * 1.15);
      let rawAimAngle = argolla.aimAngle;
      let desiredDist = 3.6 + argolla.aimCharge * 5.8;

      const cam = typeof getCamera === "function" ? getCamera() : null;
      if ((argollaInput.aimMouseCanvas || (argollaInput.mouseOnCanvas && !argollaInput.aimBtn)) && cam) {
        raycaster.setFromCamera(argollaInput.mouseNdc, cam);
        if (raycaster.ray.intersectPlane(courtGroundPlane, rayHitPoint)) {
          const mdx = rayHitPoint.x - playerPos.x;
          const mdz = rayHitPoint.z - playerPos.z;
          const mDist = Math.hypot(mdx, mdz);
          if (mDist > 0.3) {
            rawAimAngle = Math.atan2(mdx, mdz);
            desiredDist = THREE.MathUtils.clamp(mDist, 2.2, 9.6);
          }
        }
      } else if (rawStep > 0.0015) {
        rawAimAngle = argolla.facingAngle;
      }

      const lock = evaluateArgollaAimTarget(playerPos, rawAimAngle);
      argolla.lockedTarget = lock;
      if (lock) {
        // Free aim: arrow follows you exactly; turns gold when it points at the Red Bordón
        argolla.aimAngle = rawAimAngle;
        argolla.targetLockRing.visible = true;
        argolla.targetLockRing.position.set(lock.pos.x, 0.028, lock.pos.z);
        argolla.targetLockRing.scale.setScalar(1.15 + Math.sin(elapsed * 11) * 0.12);
        argolla.targetLockMat.color.setHex(0xfacc15);
        argolla.aimArrow.shaftMat.color.setHex(0xfacc15);
      } else {
        argolla.aimAngle = rawAimAngle;
        argolla.targetLockRing.visible = false;
        argolla.aimArrow.shaftMat.color.setHex(0x38bdf8);
      }

      argolla.aimDist = desiredDist;
      const { root, shaftGroup, headMesh, reticleRing } = argolla.aimArrow;
      root.visible = true;
      root.position.set(playerPos.x, 0.026, playerPos.z);
      root.rotation.y = argolla.aimAngle;

      const shaftLen = Math.max(0.75, desiredDist - 0.6);
      shaftGroup.scale.set(1, 1, shaftLen);
      headMesh.position.set(0, 0.002, shaftLen);
      reticleRing.position.set(0, 0.003, desiredDist);
      reticleRing.scale.setScalar(0.92 + Math.sin(elapsed * 9) * 0.08);
    } else {
      argolla.aimArrow.root.visible = false;
      argolla.targetLockRing.visible = false;
    }

    // 3) Step limit & Possession / Parabolic Arc Flight Logic
    const finalMoved = Math.hypot(
      playerPos.x - argolla.lastPlayerPos.x,
      playerPos.z - argolla.lastPlayerPos.z
    );
    argolla.lastPlayerPos.copy(playerPos);

    if (argolla.holder === "player") {
      argolla.stepsDist += finalMoved;
      if (argolla.stepsDist > argolla.maxStepDist) {
        argolla.isAiming = false;
        argolla.lockedTarget = null;
        argolla.aimArrow.root.visible = false;
        argolla.targetLockRing.visible = false;
        argolla.holder = "enemy0";
        argolla.passesChain = 0;
        argolla.stepsDist = 0;
        argolla.botHoldTimer = 1.3;
        showMapToast("⚠️ ¡Más de 3 pasos con la argolla! Posesión para el Equipo Rojo", 2200);
        syncArgollaHUD();
      } else if (finalMoved > 0.02 || argolla.isAiming) {
        syncArgollaHUD();
      }
    } else if (argolla.holder.startsWith("ally")) {
      argolla.botHoldTimer -= dt;
      const allyIdx = argolla.holder === "ally0" ? 0 : 1;
      const holderBot = argolla.allies[allyIdx];
      if (argolla.botHoldTimer <= 0) {
        launchArgollaParabolic(holderBot.pos, playerPos, "ally", "player");
      }
    } else if (argolla.holder.startsWith("enemy")) {
      argolla.botHoldTimer -= dt;
      const enemyIdx = argolla.holder === "enemy0" ? 0 : 1;
      const holderEnemy = argolla.enemies[enemyIdx];

      const dPlayer = Math.hypot(playerPos.x - holderEnemy.pos.x, playerPos.z - holderEnemy.pos.z);
      if (dPlayer < (argolla.sprinting ? 1.0 : 0.72) && argolla.stealCooldown <= 0) {
        argolla.holder = "player";
        argolla.passesChain = 0;
        argolla.stepsDist = 0;
        argolla.stealCooldown = 0.8;
        showMapToast("⚡ ¡Robaste la argolla! Toca Espacio/Pasar para combinar con tus aliados", 1900);
        syncArgollaHUD();
      } else if (argolla.botHoldTimer <= 0) {
        if (argolla.holder === "enemy0" && holderEnemy.pos.x > -0.8) {
          launchArgollaParabolic(holderEnemy.pos, argolla.enemies[1].pos, "enemy", null);
        } else {
          const jitterZ = (Math.random() - 0.5) * 0.95;
          const shotTarget = new THREE.Vector3(
            argolla.blueBordonero.pos.x,
            0,
            argolla.blueBordonero.pos.z + jitterZ
          );
          launchArgollaParabolic(holderEnemy.pos, shotTarget, "enemy", null);
        }
      }
    } else if (argolla.holder === "flying") {
      const fl = argolla.flight;
      fl.elapsed += dt;

      // Smooth horizontal homing for assisted teammate passes & return passes so passing feels crisp
      if (fl.homingTarget) {
        let receiverPos = null;
        if (fl.homingTarget === "player") receiverPos = playerPos;
        else if (fl.homingTarget === "ally0") receiverPos = argolla.allies[0].pos;
        else if (fl.homingTarget === "ally1") receiverPos = argolla.allies[1].pos;

        if (receiverPos) {
          const toX = receiverPos.x - fl.pos.x;
          const toZ = receiverPos.z - fl.pos.z;
          const toDist = Math.hypot(toX, toZ);
          const curSpd = Math.max(5.5, Math.hypot(fl.vel.x, fl.vel.z));
          if (toDist > 0.12) {
            const desiredVx = (toX / toDist) * curSpd;
            const desiredVz = (toZ / toDist) * curSpd;
            const steer = 1 - Math.exp(-9.5 * dt);
            fl.vel.x = THREE.MathUtils.lerp(fl.vel.x, desiredVx, steer);
            fl.vel.z = THREE.MathUtils.lerp(fl.vel.z, desiredVz, steer);
          }
        }
      }

      fl.pos.x += fl.vel.x * dt;
      fl.pos.y += fl.vel.y * dt;
      fl.pos.z += fl.vel.z * dt;
      fl.vel.y -= (fl.gravity || 16.5) * dt;

      // Strict 14×8 perimeter fence collision for flying Argolla
      const wallX = ARGOLLA_COURT.halfW - 0.2;
      const wallZ = ARGOLLA_COURT.halfD - 0.2;
      if (fl.pos.x < -wallX || fl.pos.x > wallX) {
        fl.pos.x = THREE.MathUtils.clamp(fl.pos.x, -wallX, wallX);
        fl.vel.x *= -0.45;
        fl.homingTarget = null;
      }
      if (fl.pos.z < -wallZ || fl.pos.z > wallZ) {
        fl.pos.z = THREE.MathUtils.clamp(fl.pos.z, -wallZ, wallZ);
        fl.vel.z *= -0.45;
        fl.homingTarget = null;
      }

      // Check goal on Red Bordonero (Blue team scores!)
      if (fl.thrownBy === "player" || fl.thrownBy === "ally") {
        const dRedGoal = Math.hypot(
          fl.pos.x - argolla.redBordonero.pos.x,
          fl.pos.z - argolla.redBordonero.pos.z
        );
        if (dRedGoal < 1.05 && fl.pos.y >= 0.3 && fl.pos.y <= 2.2) {
          scoreArgollaPoint("blue");
          return;
        }
      }

      // Check goal on Blue Bordonero (Red team scores!)
      if (fl.thrownBy === "enemy") {
        const dBlueGoal = Math.hypot(
          fl.pos.x - argolla.blueBordonero.pos.x,
          fl.pos.z - argolla.blueBordonero.pos.z
        );
        if (dBlueGoal < 0.88 && fl.pos.y >= 0.35 && fl.pos.y <= 2.05) {
          if (Math.random() < 0.62) {
            scoreArgollaPoint("red");
            return;
          } else {
            showMapToast("🛡️ ¡Tu Bordonero Azul bloqueó el lanzamiento rival!", 1900);
            argolla.holder = "player";
            argolla.stepsDist = 0;
            syncArgollaHUD();
          }
        }
      }

      // Mid-air catches & interceptions (generous friendly catch radius, fair defender delay)
      if (argolla.holder === "flying" && fl.elapsed > 0.1 && fl.pos.y < 2.05) {
        if (fl.thrownBy !== "player") {
          const dp = Math.hypot(fl.pos.x - playerPos.x, fl.pos.z - playerPos.z);
          const playerCatchR = fl.thrownBy === "ally" ? 1.42 : 0.98;
          if (dp < playerCatchR) {
            argolla.holder = "player";
            if (fl.thrownBy === "ally") {
              argolla.passesChain++;
              triggerBigPassSplash(argolla.passesChain);
            } else {
              argolla.passesChain = 0;
              showMapToast("⚡ ¡Interceptaste el pase rival en el aire!", 1600);
            }
            argolla.stepsDist = 0;
            syncArgollaHUD();
          }
        }

        if (argolla.holder === "flying" && fl.thrownBy === "player") {
          for (let i = 0; i < argolla.allies.length; i++) {
            const ally = argolla.allies[i];
            const da = Math.hypot(fl.pos.x - ally.pos.x, fl.pos.z - ally.pos.z);
            if (da < 1.38) {
              argolla.holder = `ally${i}`;
              argolla.passesChain++;
              argolla.botHoldTimer = 0.68;
              triggerBigPassSplash(argolla.passesChain);
              syncArgollaHUD();
              break;
            }
          }
        }

        if (argolla.holder === "flying") {
          for (let i = 0; i < argolla.enemies.length; i++) {
            const enemy = argolla.enemies[i];
            if (fl.thrownBy === "enemy" && i === 0 && fl.elapsed < 0.25) continue;
            // Prevent annoying point-blank blocks on Blue lobbed passes
            if (fl.thrownBy !== "enemy" && (fl.elapsed < 0.36 || fl.pos.y > 1.15)) continue;
            const de = Math.hypot(fl.pos.x - enemy.pos.x, fl.pos.z - enemy.pos.z);
            const catchR = fl.thrownBy === "enemy" ? 0.9 : 0.48;
            if (de < catchR && fl.pos.y < 1.35) {
              argolla.holder = `enemy${i}`;
              argolla.passesChain = 0;
              argolla.botHoldTimer = 1.15;
              if (fl.thrownBy !== "enemy") {
                showMapToast("⚠️ ¡El rival interceptó el pase raso!", 1600);
              }
              syncArgollaHUD();
              break;
            }
          }
        }
      }

      // Court floor bounce -> settles as loose ring inside 14×8
      if (argolla.holder === "flying" && fl.pos.y <= 0.08) {
        fl.pos.y = 0.08;
        if (!fl.bounced && Math.abs(fl.vel.y) > 1.5) {
          fl.vel.y = Math.abs(fl.vel.y) * 0.34;
          fl.vel.x *= 0.52;
          fl.vel.z *= 0.52;
          fl.bounced = true;
        } else {
          fl.vel.set(0, 0, 0);
          argolla.holder = "loose";
          syncArgollaHUD();
        }
      }
    } else if (argolla.holder === "loose") {
      const fl = argolla.flight;
      if (Math.hypot(playerPos.x - fl.pos.x, playerPos.z - fl.pos.z) < 0.85) {
        argolla.holder = "player";
        argolla.stepsDist = 0;
        showMapToast("⭕ ¡Recuperaste la argolla!", 1300);
        syncArgollaHUD();
      } else {
        for (let i = 0; i < argolla.allies.length; i++) {
          const ally = argolla.allies[i];
          if (Math.hypot(ally.pos.x - fl.pos.x, ally.pos.z - fl.pos.z) < 0.78) {
            argolla.holder = `ally${i}`;
            argolla.botHoldTimer = 0.8;
            syncArgollaHUD();
            break;
          }
        }
        if (argolla.holder === "loose") {
          for (let i = 0; i < argolla.enemies.length; i++) {
            const enemy = argolla.enemies[i];
            if (Math.hypot(enemy.pos.x - fl.pos.x, enemy.pos.z - fl.pos.z) < 0.78) {
              argolla.holder = `enemy${i}`;
              argolla.passesChain = 0;
              argolla.botHoldTimer = 1.2;
              syncArgollaHUD();
              break;
            }
          }
        }
      }
    }

    // 4) Tactical 14×8 movement AI for Allies & Enemies (with strict 14×8 clamping & world-space foot rings)
    argolla.allies.forEach((b, idx) => {
      const isHolder = argolla.holder === `ally${idx}`;
      let tx = b.home.x + Math.cos(elapsed * 1.1 + b.phase) * 1.15;
      let tz = b.home.z + Math.sin(elapsed * 1.3 + b.phase) * 0.8;

      if (argolla.holder === "flying" && argolla.flight.thrownBy === "player") {
        const isTargeted = argolla.flight.homingTarget === `ally${idx}`;
        const dRing = Math.hypot(argolla.flight.pos.x - b.pos.x, argolla.flight.pos.z - b.pos.z);
        if (isTargeted || dRing < 5.2) {
          tx = argolla.flight.pos.x;
          tz = argolla.flight.pos.z;
        }
      } else if (argolla.holder === "loose") {
        if (idx === 0) {
          tx = argolla.flight.pos.x;
          tz = argolla.flight.pos.z;
        }
      } else if (argolla.holder === "player") {
        // Stay clearly open on wide wings so passing lanes are clean and easy to read
        tx = THREE.MathUtils.clamp(playerPos.x + (idx === 0 ? 2.4 : 3.3), -3.2, 4.2);
        tz = idx === 0 ? -2.45 : 2.45;
      }

      if (!isHolder) {
        const dx = tx - b.pos.x;
        const dz = tz - b.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.08) {
          const step = Math.min(dist, b.speed * dt);
          b.pos.x += (dx / dist) * step;
          b.pos.z += (dz / dist) * step;
          b.rig.rotation.y = Math.atan2(dx, dz);
        }
        clampArgollaEntityPos(b.pos, { allowCrease: false, pad: 0.44 });
        b.rig.position.copy(b.pos);
        b.footRing.position.set(b.pos.x, 0.016, b.pos.z);
        animateScoutAvatar(b.avatarMesh, dist > 0.1, false, dt, elapsed + b.phase);
      } else {
        b.rig.rotation.y = Math.atan2(playerPos.x - b.pos.x, playerPos.z - b.pos.z);
        b.footRing.position.set(b.pos.x, 0.016, b.pos.z);
        animateScoutAvatar(b.avatarMesh, false, false, dt, elapsed + b.phase);
      }
    });

    argolla.enemies.forEach((b, idx) => {
      const isHolder = argolla.holder === `enemy${idx}`;
      let tx = b.home.x;
      let tz = b.home.z;

      if (isHolder) {
        tx = -2.3;
        tz = idx === 0 ? -1.15 : 1.15;
      } else if (argolla.holder === "loose") {
        if (idx === 0) {
          tx = argolla.flight.pos.x;
          tz = argolla.flight.pos.z;
        }
      } else if (argolla.holder === "player") {
        if (idx === 0) {
          // Keep a fair 1.95m defensive cushion so the player has clean room to pass!
          tx = THREE.MathUtils.clamp(playerPos.x + 1.95, -3.5, 4.4);
          tz = THREE.MathUtils.clamp(playerPos.z + Math.sin(elapsed * 1.6) * 0.85, -2.8, 2.8);
        } else {
          tx = 3.9;
          tz = THREE.MathUtils.clamp(playerPos.z * 0.55, -2.4, 2.4);
        }
      } else if (argolla.holder.startsWith("enemy")) {
        tx = -1.8;
        tz = idx === 0 ? -1.85 : 1.85;
      } else {
        tx = b.home.x + Math.cos(elapsed * 1.2 + b.phase) * 0.95;
        tz = b.home.z + Math.sin(elapsed * 1.4 + b.phase) * 0.85;
      }

      const dx = tx - b.pos.x;
      const dz = tz - b.pos.z;
      const dist = Math.hypot(dx, dz);
      const spd = isHolder ? 2.25 : b.speed;
      if (dist > 0.08) {
        const step = Math.min(dist, spd * dt);
        b.pos.x += (dx / dist) * step;
        b.pos.z += (dz / dist) * step;
        b.rig.rotation.y = Math.atan2(dx, dz);
      }
      clampArgollaEntityPos(b.pos, { allowCrease: false, pad: 0.44 });
      b.rig.position.copy(b.pos);
      b.footRing.position.set(b.pos.x, 0.016, b.pos.z);
      animateScoutAvatar(b.avatarMesh, dist > 0.1, false, dt, elapsed + b.phase);
    });

    // 5) Position golden Argolla ring (proportional ~1.18m height over ~5× avatars) & carrier halo
    if (argolla.holder === "flying" || argolla.holder === "loose") {
      argolla.ringMesh.position.copy(argolla.flight.pos);
      argolla.ringMesh.rotation.x = Math.PI / 2;
      if (argolla.holder === "flying") {
        argolla.ringMesh.rotation.z = elapsed * 12.0;
      }
      argolla.carrierHalo.visible = false;
    } else {
      let holderPos = playerPos;
      if (argolla.holder === "ally0") holderPos = argolla.allies[0].pos;
      else if (argolla.holder === "ally1") holderPos = argolla.allies[1].pos;
      else if (argolla.holder === "enemy0") holderPos = argolla.enemies[0].pos;
      else if (argolla.holder === "enemy1") holderPos = argolla.enemies[1].pos;

      argolla.ringMesh.position.set(
        holderPos.x,
        holderPos.y + 1.18 + Math.sin(elapsed * 6) * 0.05,
        holderPos.z
      );
      argolla.ringMesh.rotation.x = Math.PI / 2;
      argolla.ringMesh.rotation.z = elapsed * 2.5;

      argolla.carrierHalo.visible = true;
      argolla.carrierHalo.position.set(holderPos.x, 0.022, holderPos.z);
      argolla.carrierHalo.scale.setScalar(0.95 + Math.sin(elapsed * 7) * 0.07);
    }
  }

  function stop() {
    argolla = null;
    argollaInput.sprintKey = false;
    argollaInput.sprintBtn = false;
    argollaInput.sprintPointerId = null;
    argollaInput.aimSpaceKey = false;
    argollaInput.aimSecondaryKey = false;
    argollaInput.aimBtn = false;
    argollaInput.aimPointerId = null;
    argollaInput.aimMouseCanvas = false;
    argollaInput.aimMousePointerId = null;
    argollaInput.mouseOnCanvas = false;
    if (typeof setMinigameSprinting === "function") {
      setMinigameSprinting(false);
    }
  }

  return { start: startArgollaIndia, update, stop };
}
