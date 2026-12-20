import * as THREE from "three";
import { createBattleFog, DEFAULT_REVEAL_RADIUS } from "./battleFog.js";

const TOTAL_ROUNDS = 3;
const HIDDEN_FLAG_SCALE = 0.55;
const FLAG_CAPTURE_RADIUS = 0.48;
const MIN_FLAG_RELOCATE_DIST = 2.0;

const BATTLE_FOG_BOUNDS = {
  minX: -6.0,
  maxX: 1.1,
  minZ: -5.3,
  maxZ: 2.4,
};

// Strict interior bounds of Parque El Bosque so every flag spawn stays inside the playable park
const PARK_FLAG_BOUNDS = {
  minX: -5.3,
  maxX: 0.3,
  minZ: -4.5,
  maxZ: 1.35,
};

const RED_FLAG_SPOTS = [
  { x: -1.1, z: -3.2 },
  { x: -2.4, z: -3.8 },
  { x: -0.9, z: -2.0 },
  { x: -3.4, z: -3.4 },
  { x: -4.2, z: -2.4 },
  { x: -1.6, z: -0.6 },
  { x: -3.1, z: -0.9 },
  { x: -2.2, z: 0.55 },
  { x: -0.45, z: -3.4 },
  { x: -4.6, z: -0.5 },
];

const RPS_RULES = {
  fuego: { beats: "madera", icon: "🔥", label: "Fuego" },
  madera: { beats: "agua", icon: "🪵", label: "Madera" },
  agua: { beats: "fuego", icon: "💧", label: "Agua" },
};

export function createRobandoLaCaza(shared) {
  const { scene, createScoutAvatar, getWalkableGroundY, isWalkable, findNearestWalkable, animateScoutAvatar, showMapToast, onPlayerTeleport, onAwardReward, gameGroup, bannerEl, bannerTitleEl, bannerStatusEl, bannerScoreEl, bannerActionsEl, duelModal, duelSubtitle, duelResultEl, duelChoicesEl, getActiveMode, setActiveMode, scheduleStopMinigame, clearGameObjects, lockOpenMapMinigameCamera, createTeamFootRing, createFlagMesh, stopMinigame, getPlayerPos } = shared;
  const battleFog = createBattleFog();
  let caza = null;

  function isInsideParkBounds(pos) {
    return (
      pos.x >= PARK_FLAG_BOUNDS.minX &&
      pos.x <= PARK_FLAG_BOUNDS.maxX &&
      pos.z >= PARK_FLAG_BOUNDS.minZ &&
      pos.z <= PARK_FLAG_BOUNDS.maxZ
    );
  }

  function pickNextFlagPos(avoidPositions = [], minDist = MIN_FLAG_RELOCATE_DIST) {
    const validCandidates = [];
    for (const spot of RED_FLAG_SPOTS) {
      const resolved = findNearestWalkable(spot.x, spot.z, 1.5);
      if (isInsideParkBounds(resolved) && isWalkable(resolved.x, resolved.z, 0.08)) {
        validCandidates.push(resolved);
      }
    }

    if (validCandidates.length === 0) {
      return findNearestWalkable(-2.2, -1.8, 2.0);
    }

    const farCandidates = validCandidates.filter((cand) =>
      avoidPositions.every((ref) => Math.hypot(cand.x - ref.x, cand.z - ref.z) >= minDist)
    );

    if (farCandidates.length > 0) {
      return farCandidates[Math.floor(Math.random() * farCandidates.length)].clone();
    }

    // Fallback: choose the candidate that maximizes minimum distance from avoidPositions
    let best = validCandidates[0];
    let bestMinDist = -1;
    for (const cand of validCandidates) {
      const d = avoidPositions.length > 0
        ? Math.min(...avoidPositions.map((ref) => Math.hypot(cand.x - ref.x, cand.z - ref.z)))
        : Infinity;
      if (d > bestMinDist) {
        bestMinDist = d;
        best = cand;
      }
    }
    return best.clone();
  }


  // =========================================================================
  // MINIJUEGO 1: ROBANDO LA CAZA (MODO BATALLA VS BOTS EN PARQUE EL BOSQUE)
  // =========================================================================
  function startRobandoLaCaza() {
    stopMinigame(true);
    setActiveMode("caza");
    clearGameObjects();

    const blueBase = findNearestWalkable(-4.4, 0.85, 2.5);
    const redBase = findNearestWalkable(-0.75, -3.75, 2.5);

    onPlayerTeleport(blueBase.x, blueBase.z);
    battleFog.mount(scene, {
      ...BATTLE_FOG_BOUNDS,
      baseY: Math.max(1.28, Math.max(blueBase.y, redBase.y) + 0.16),
    });
    battleFog.revealAt(blueBase.x, blueBase.z, DEFAULT_REVEAL_RADIUS);

    lockOpenMapMinigameCamera({
      minX: -5.5,
      maxX: 0.6,
      minZ: -4.8,
      maxZ: 1.9,
      zoom: 0.32,
      minZoom: 0.2,
      maxZoom: 0.52,
      snap: true,
    });

    const blueRing = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.46, 24),
      new THREE.MeshBasicMaterial({ color: 0x3b82f6, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    blueRing.rotation.x = -Math.PI / 2;
    blueRing.position.set(blueBase.x, blueBase.y + 0.03, blueBase.z);
    gameGroup.add(blueRing);

    const redRing = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.46, 24),
      new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    redRing.rotation.x = -Math.PI / 2;
    redRing.position.set(redBase.x, redBase.y + 0.03, redBase.z);
    gameGroup.add(redRing);

    const playerFootRing = createTeamFootRing(0x38bdf8, { isSelf: true, radius: 0.22 });
    gameGroup.add(playerFootRing);

    const redFlagPos = pickNextFlagPos([blueBase], MIN_FLAG_RELOCATE_DIST);
    const redFlagMesh = createFlagMesh(0xef4444);
    redFlagMesh.scale.setScalar(HIDDEN_FLAG_SCALE);
    redFlagMesh.position.copy(redFlagPos);
    redFlagMesh.visible = false;
    gameGroup.add(redFlagMesh);

    const blueFlagMesh = createFlagMesh(0x3b82f6);
    blueFlagMesh.visible = false;
    gameGroup.add(blueFlagMesh);

    const bots = [0, 1].map((idx) => {
      const start = findNearestWalkable(redBase.x - idx * 0.6, redBase.z + 0.45, 2.5);
      const mesh = createScoutAvatar(0xef4444, false);
      const footRing = createTeamFootRing(0xef4444, { radius: 0.2 });
      mesh.add(footRing);
      mesh.position.copy(start);
      gameGroup.add(mesh);
      return {
        id: idx,
        mesh,
        pos: start.clone(),
        target: findNearestWalkable(-2.2 + (idx === 0 ? 0.8 : -0.8), -1.5, 2.5),
        stunTimer: 0,
        duelCooldown: 0,
      };
    });

    caza = {
      phase: "hide",
      hideTimer: 12,
      currentRound: 1,
      totalRounds: TOTAL_ROUNDS,
      blueBase,
      redBase,
      playerFootRing,
      blueFlagPos: blueBase.clone(),
      blueFlagMesh,
      redFlagPos,
      redFlagMesh,
      redFlagFound: false,
      duelsWon: 0,
      duelsLost: 0,
      bots,
      activeDuelBot: null,
    };

    bannerEl.classList.remove("hidden");
    bannerTitleEl.textContent = `🚩 Robando la Caza — Parque El Bosque (Ronda 1/${TOTAL_ROUNDS})`;
    updateCazaHUD();
    showMapToast(`🚩 Ronda 1/${TOTAL_ROUNDS}: Esconde tu banderín y busca la bandera oculta en Parque El Bosque`, 3800);
  }

  function hideBlueFlagNow(playerPos) {
    if (!caza || caza.phase !== "hide") return;
    caza.blueFlagPos.copy(playerPos);
    caza.blueFlagMesh.position.copy(playerPos);
    caza.blueFlagMesh.visible = true;
    caza.phase = "hunt";
    updateCazaHUD();
    showMapToast("🔍 ¡Banderín escondido! Explora Parque El Bosque y roba el Banderín Rojo", 3500);
  }

  function updateCazaHUD() {
    if (!caza) return;
    bannerTitleEl.textContent = `🚩 Robando la Caza — Parque El Bosque (Ronda ${caza.currentRound}/${caza.totalRounds})`;
    if (caza.phase === "hide") {
      bannerStatusEl.textContent = `Esconde tu Banderín Azul en tu zona (${Math.ceil(caza.hideTimer)}s)`;
      bannerScoreEl.textContent = `Ronda ${caza.currentRound}/${caza.totalRounds} · Fase: Esconder 🚩`;
      bannerActionsEl.innerHTML = `<button id="mg-hide-flag-btn" class="btn-primary" style="width:auto;padding:5px 11px;">🚩 Esconder Banderín Aquí</button>`;
      const btn = document.getElementById("mg-hide-flag-btn");
      if (btn) btn.addEventListener("click", () => hideBlueFlagNow(getPlayerPos()));
    } else if (caza.phase === "hunt") {
      const pPos = getPlayerPos();
      const distRed = Math.hypot(pPos.x - caza.redFlagPos.x, pPos.z - caza.redFlagPos.z);
      const radar = distRed < 1.3
        ? "🔥 ¡MUY CALIENTE! Banderín Rojo muy cerca"
        : distRed < 2.8
          ? "🌤️ Tibio — te acercas al Banderín Rojo"
          : "❄️ Frío — explora Parque El Bosque bajo la niebla";
      bannerStatusEl.textContent = radar;
      bannerScoreEl.textContent = `Ronda ${caza.currentRound}/${caza.totalRounds} · Duelos: ${caza.duelsWon}G / ${caza.duelsLost}P`;
      bannerActionsEl.innerHTML = "";
    }
  }

  function triggerRpsDuel(bot) {
    if (!caza || caza.phase !== "hunt") return;
    caza.phase = "duel";
    caza.activeDuelBot = bot;
    duelSubtitle.textContent = `Te cruzaste con 🤖 Bot Rojo ${bot.id + 1} — ¡Elige tu elemento!`;
    duelResultEl.classList.add("hidden");
    duelChoicesEl.classList.remove("hidden");
    duelModal.classList.remove("hidden");
  }

  function resolveRpsDuel(playerPick) {
    if (!caza || caza.phase !== "duel" || !caza.activeDuelBot) return;
    const picks = ["fuego", "madera", "agua"];
    const botPick = picks[Math.floor(Math.random() * picks.length)];
    const pRule = RPS_RULES[playerPick];
    const bRule = RPS_RULES[botPick];

    let msg = "";
    let outcome = "tie";
    if (playerPick === botPick) {
      msg = `🤝 ¡Empate! Ambos eligieron ${pRule.icon} ${pRule.label}. ¡Intenta de nuevo!`;
    } else if (pRule.beats === botPick) {
      outcome = "win";
      caza.duelsWon++;
      caza.activeDuelBot.stunTimer = 6.0;
      caza.activeDuelBot.duelCooldown = 8.0;
      caza.activeDuelBot.pos.copy(caza.redBase);
      caza.activeDuelBot.mesh.position.copy(caza.redBase);
      msg = `🏆 ¡Ganaste! ${pRule.icon} ${pRule.label} vence a ${bRule.icon} ${bRule.label}. El Bot vuelve a su base.`;
    } else {
      outcome = "lose";
      caza.duelsLost++;
      caza.activeDuelBot.duelCooldown = 5.0;
      onPlayerTeleport(caza.blueBase.x, caza.blueBase.z);
      msg = `💥 Perdiste el duelo: ${bRule.icon} ${bRule.label} vence a ${pRule.icon} ${pRule.label}. Vuelves a tu Base Azul.`;
    }

    duelResultEl.textContent = msg;
    duelResultEl.classList.remove("hidden");

    if (outcome !== "tie") {
      duelChoicesEl.classList.add("hidden");
      setTimeout(() => {
        duelModal.classList.add("hidden");
        if (caza && caza.phase === "duel") {
          caza.phase = "hunt";
          caza.activeDuelBot = null;
          updateCazaHUD();
        }
      }, 1500);
    }
  }

  document.querySelectorAll("[data-rps]").forEach((btn) => {
    btn.addEventListener("click", () => resolveRpsDuel(btn.dataset.rps));
  });

  function handleFlagCaptured(playerPos) {
    if (!caza || caza.phase !== "hunt") return;

    if (caza.currentRound < caza.totalRounds) {
      const completedRound = caza.currentRound;
      const prevFlagPos = caza.redFlagPos.clone();
      caza.currentRound += 1;
      battleFog.reset();
      battleFog.revealAt(playerPos.x, playerPos.z, DEFAULT_REVEAL_RADIUS);

      const nextFlagPos = pickNextFlagPos([prevFlagPos, playerPos], MIN_FLAG_RELOCATE_DIST);
      caza.redFlagPos = nextFlagPos;
      caza.redFlagFound = false;
      caza.redFlagMesh.position.copy(nextFlagPos);
      caza.redFlagMesh.visible = false;

      showMapToast(
        `✅ ¡Ronda ${completedRound}/${caza.totalRounds} superada! La niebla vuelve — busca la bandera (Ronda ${caza.currentRound}/${caza.totalRounds})`,
        3000
      );
      updateCazaHUD();
      return;
    }

    caza.phase = "ended";
    battleFog.dispose();
    onAwardReward(
      200,
      50,
      "🚩",
      `Victoria en Robando la Caza (${caza.totalRounds}/${caza.totalRounds})`,
      `Completaste las ${caza.totalRounds} rondas en Parque El Bosque (Duelos ganados: ${caza.duelsWon}).`
    );
    scheduleStopMinigame(1800);
  }

  function update(dt, elapsed, playerPos) {
    if (!caza) return;
    if (caza.phase !== "ended") {
      battleFog.update(dt);
      battleFog.revealAt(playerPos.x, playerPos.z, DEFAULT_REVEAL_RADIUS);
    }
    caza.playerFootRing.position.set(playerPos.x, playerPos.y + 0.015, playerPos.z);

    if (caza.phase === "hide") {
      caza.hideTimer -= dt;
      if (caza.hideTimer <= 0) {
        hideBlueFlagNow(playerPos);
      } else {
        bannerStatusEl.textContent = `Esconde tu Banderín Azul en tu zona (${Math.ceil(caza.hideTimer)}s)`;
      }
    } else if (caza.phase === "hunt") {
      const dRed = Math.hypot(playerPos.x - caza.redFlagPos.x, playerPos.z - caza.redFlagPos.z);
      if (!caza.redFlagFound && dRed < DEFAULT_REVEAL_RADIUS) {
        caza.redFlagFound = true;
        caza.redFlagMesh.visible = true;
        showMapToast("🚩 ¡Encontraste el Banderín Rojo! Acércate para capturarlo", 2200);
      }

      if (dRed < FLAG_CAPTURE_RADIUS) {
        handleFlagCaptured(playerPos);
        return;
      }

      caza.bots.forEach((bot) => {
        if (bot.duelCooldown > 0) bot.duelCooldown -= dt;
        if (bot.stunTimer > 0) {
          bot.stunTimer -= dt;
          animateScoutAvatar(bot.mesh, false, false, dt, elapsed);
          return;
        }

        const dToPlayer = Math.hypot(playerPos.x - bot.pos.x, playerPos.z - bot.pos.z);
        if (dToPlayer < 2.2 && bot.duelCooldown <= 0) {
          bot.target.set(playerPos.x, playerPos.y, playerPos.z);
        } else if (Math.hypot(bot.target.x - bot.pos.x, bot.target.z - bot.pos.z) < 0.35) {
          const rx = -4.6 + Math.random() * 4.2;
          const rz = -4.2 + Math.random() * 5.0;
          bot.target.copy(findNearestWalkable(rx, rz, 2.0));
        }

        const dx = bot.target.x - bot.pos.x;
        const dz = bot.target.z - bot.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.05) {
          const spd = 0.42 * dt;
          const nx = bot.pos.x + (dx / dist) * spd;
          const nz = bot.pos.z + (dz / dist) * spd;
          if (isWalkable(nx, nz, 0.06)) {
            bot.pos.set(nx, getWalkableGroundY(nx, nz), nz);
            bot.mesh.position.copy(bot.pos);
            bot.mesh.rotation.y = Math.atan2(dx, dz);
          }
        }
        animateScoutAvatar(bot.mesh, true, false, dt, elapsed + bot.id);
        bot.mesh.visible = dToPlayer < 2.5;

        if (dToPlayer < 0.35 && bot.duelCooldown <= 0) {
          triggerRpsDuel(bot);
        }
      });

      if (Math.floor(elapsed * 3) !== Math.floor((elapsed - dt) * 3)) {
        updateCazaHUD();
      }
    }
  }

  function stop() {
    battleFog.dispose();
    caza = null;
  }

  return { start: startRobandoLaCaza, update, stop };
}
