import * as THREE from "three";

export function createRobarElPanuelo(shared) {
  const { MINI_PLANCHE, createScoutAvatar, getWalkableGroundY, animateScoutAvatar, showMapToast, onPlayerTeleport, onAwardReward, gameGroup, bannerEl, bannerTitleEl, bannerStatusEl, bannerScoreEl, bannerActionsEl, getActiveMode, setActiveMode, scheduleStopMinigame, clearGameObjects, lockOpenMapMinigameCamera, createTeamFootRing, stopMinigame, walkPlayerTo } = shared;
  let panuelo = null;


  // =========================================================================
  // MINIJUEGO 5 (FASE 5): ROBAR EL PAÑUELO / PAÑOLETA 3D (VS BOT EN MINI PLANCHÉ)
  // =========================================================================
  function startRobarElPanuelo() {
    stopMinigame(true);
    setActiveMode("panuelo");
    clearGameObjects();

    const cx = MINI_PLANCHE.x;
    const cz = MINI_PLANCHE.z;
    const baseY = getWalkableGroundY(cx, cz) + 0.03;
    const blueLineX = cx - MINI_PLANCHE.w * 0.44;
    const redLineX = cx + MINI_PLANCHE.w * 0.44;

    const leaderMesh = createScoutAvatar(0xf59e0b, false);
    leaderMesh.position.set(cx, baseY, cz - 0.28);
    gameGroup.add(leaderMesh);

    const clothMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.18, 4),
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xd97706,
        emissiveIntensity: 0.75,
      })
    );
    clothMesh.rotation.x = Math.PI;
    clothMesh.position.set(cx, baseY + 0.18, cz);
    gameGroup.add(clothMesh);

    const botMesh = createScoutAvatar(0xef4444, false);
    botMesh.add(createTeamFootRing(0xef4444, { radius: 0.16 }));
    botMesh.position.set(redLineX, baseY, cz);
    gameGroup.add(botMesh);

    const playerFootRing = createTeamFootRing(0x38bdf8, { isSelf: true, radius: 0.17 });
    gameGroup.add(playerFootRing);

    onPlayerTeleport(blueLineX, cz);
    lockOpenMapMinigameCamera({
      minX: cx - MINI_PLANCHE.w * 0.75,
      maxX: cx + MINI_PLANCHE.w * 0.75,
      minZ: cz - MINI_PLANCHE.d * 0.75,
      maxZ: cz + MINI_PLANCHE.d * 0.75,
      zoom: 0.19,
      minZoom: 0.15,
      maxZoom: 0.3,
      snap: true,
    });

    panuelo = {
      cx,
      cz,
      baseY,
      blueLineX,
      redLineX,
      blueScore: 0,
      redScore: 0,
      winScore: 3,
      phase: "countdown",
      countdown: 2.6,
      holder: null,
      botPos: new THREE.Vector3(redLineX, baseY, cz),
      botMesh,
      leaderMesh,
      clothMesh,
      playerFootRing,
    };

    bannerEl.classList.remove("hidden");
    bannerTitleEl.textContent = "🏳️ Robar el Pañuelo — Mini Planché (vs Bot)";
    updatePanueloHUD();
    showMapToast("🏳️ ¡Prepárate! Cuando el Dirigente diga ¡YA!, corre por la pañoleta dorada y regresa a tu lado Azul", 3500);
  }

  function resetPanueloRound() {
    if (!panuelo) return;
    panuelo.phase = "countdown";
    panuelo.countdown = 2.4;
    panuelo.holder = null;
    panuelo.botPos.set(panuelo.redLineX, panuelo.baseY, panuelo.cz);
    panuelo.botMesh.position.copy(panuelo.botPos);
    panuelo.clothMesh.position.set(panuelo.cx, panuelo.baseY + 0.18, panuelo.cz);
    onPlayerTeleport(panuelo.blueLineX, panuelo.cz);
    updatePanueloHUD();
  }

  function updatePanueloHUD() {
    if (!panuelo) return;
    bannerScoreEl.textContent = `🔵 ${panuelo.blueScore} - ${panuelo.redScore} 🔴`;
    if (panuelo.phase === "countdown") {
      bannerStatusEl.textContent = `⚜️ Dirigente: "¡En sus marcas... ${Math.ceil(panuelo.countdown)}!"`;
      bannerActionsEl.innerHTML = "";
    } else if (panuelo.phase === "run") {
      if (panuelo.holder === "player") {
        bannerStatusEl.textContent = "🏃 ¡Tienes la Pañoleta! Corre a tu línea Azul (izquierda) sin que te toquen";
        bannerActionsEl.innerHTML = `<button id="mg-dash-home-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🔵 Correr a mi Base</button>`;
        document.getElementById("mg-dash-home-btn")?.addEventListener("click", () => {
          walkPlayerTo(panuelo.blueLineX - 0.05, panuelo.cz, true);
        });
      } else if (panuelo.holder === "bot") {
        bannerStatusEl.textContent = "⚡ ¡El Bot Rojo la agarró! TÓCALO antes de que cruce su línea Roja";
        bannerActionsEl.innerHTML = `<button id="mg-chase-bot-btn" class="btn-primary" style="width:auto;padding:5px 10px;">⚡ Perseguir Bot</button>`;
        document.getElementById("mg-chase-bot-btn")?.addEventListener("click", () => {
          walkPlayerTo(panuelo.botPos.x, panuelo.botPos.z, true);
        });
      } else {
        bannerStatusEl.textContent = "🏃 ¡YA! Corre al centro por la Pañoleta Dorada";
        bannerActionsEl.innerHTML = `<button id="mg-grab-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🏳️ Correr al Centro</button>`;
        document.getElementById("mg-grab-btn")?.addEventListener("click", () => {
          walkPlayerTo(panuelo.cx, panuelo.cz, true);
        });
      }
    }
  }

  function update(dt, elapsed, playerPos) {
    if (!panuelo) return;
    panuelo.playerFootRing.position.set(playerPos.x, playerPos.y + 0.012, playerPos.z);

    if (panuelo.phase === "countdown") {
      panuelo.countdown -= dt;
      panuelo.clothMesh.rotation.y = elapsed * 3;
      if (panuelo.countdown <= 0) {
        panuelo.phase = "run";
        showMapToast("📣 ¡YA! ¡A correr por la pañoleta!", 1600);
        updatePanueloHUD();
      } else {
        bannerStatusEl.textContent = `⚜️ Dirigente: "¡En sus marcas... ${Math.ceil(panuelo.countdown)}!"`;
      }
    } else if (panuelo.phase === "run") {
      const dPlayerToCenter = Math.hypot(playerPos.x - panuelo.cx, playerPos.z - panuelo.cz);
      const dBotToCenter = Math.hypot(panuelo.botPos.x - panuelo.cx, panuelo.botPos.z - panuelo.cz);
      const dPlayerToBot = Math.hypot(playerPos.x - panuelo.botPos.x, playerPos.z - panuelo.botPos.z);

      let botTargetX = panuelo.cx;
      let botTargetZ = panuelo.cz;
      let botSpeed = 0.65;
      if (panuelo.holder === "bot") {
        botTargetX = panuelo.redLineX + 0.05;
        botTargetZ = panuelo.cz;
        botSpeed = 0.58;
      } else if (panuelo.holder === "player") {
        botTargetX = playerPos.x;
        botTargetZ = playerPos.z;
        botSpeed = 0.72;
      }

      const bdx = botTargetX - panuelo.botPos.x;
      const bdz = botTargetZ - panuelo.botPos.z;
      const bDist = Math.hypot(bdx, bdz);
      if (bDist > 0.03) {
        panuelo.botPos.x += (bdx / bDist) * botSpeed * dt;
        panuelo.botPos.z += (bdz / bDist) * botSpeed * dt;
        panuelo.botMesh.position.copy(panuelo.botPos);
        panuelo.botMesh.rotation.y = Math.atan2(bdx, bdz);
        animateScoutAvatar(panuelo.botMesh, true, true, dt, elapsed);
      }

      if (!panuelo.holder) {
        panuelo.clothMesh.rotation.y = elapsed * 4;
        if (dPlayerToCenter < 0.28) {
          panuelo.holder = "player";
          showMapToast("🏳️ ¡Agarraste la pañoleta! ¡Corre a tu línea Azul!", 1800);
          updatePanueloHUD();
        } else if (dBotToCenter < 0.2) {
          panuelo.holder = "bot";
          showMapToast("⚡ ¡El Bot Rojo la agarró! ¡Tócalo antes de que llegue a su línea!", 1800);
          updatePanueloHUD();
        }
      } else if (panuelo.holder === "player") {
        panuelo.clothMesh.position.set(playerPos.x, playerPos.y + 0.22, playerPos.z);
        if (playerPos.x <= panuelo.blueLineX + 0.04) {
          panuelo.blueScore++;
          panuelo.phase = "resetting";
          showMapToast(`🔵 ¡PUNTO AZUL! Llevaste la pañoleta a salvo (🔵 ${panuelo.blueScore} - ${panuelo.redScore} 🔴)`, 2400);
          updatePanueloHUD();
          if (panuelo.blueScore >= panuelo.winScore) {
            onAwardReward(
              175,
              35,
              "🏳️",
              "Victoria en Robar el Pañuelo (vs Bot)",
              "Ganaste el clásico juego Guía y Scout de Robar el Pañuelo en Parque El Bosque."
            );
            scheduleStopMinigame(1600);
          } else {
            setTimeout(() => resetPanueloRound(), 1400);
          }
        } else if (dPlayerToBot < 0.19) {
          panuelo.redScore++;
          panuelo.phase = "resetting";
          showMapToast(`🔴 ¡Te tocó el Bot Rojo! Punto Rojo (🔵 ${panuelo.blueScore} - ${panuelo.redScore} 🔴)`, 2400);
          updatePanueloHUD();
          if (panuelo.redScore >= panuelo.winScore) {
            showMapToast("💪 ¡Buen duelo! Ganó el Bot Rojo — ¡inténtalo de nuevo!", 2600);
            scheduleStopMinigame(1600);
          } else {
            setTimeout(() => resetPanueloRound(), 1400);
          }
        }
      } else if (panuelo.holder === "bot") {
        panuelo.clothMesh.position.set(panuelo.botPos.x, panuelo.botPos.y + 0.22, panuelo.botPos.z);
        if (dPlayerToBot < 0.28) {
          panuelo.blueScore++;
          panuelo.phase = "resetting";
          showMapToast(`⚡ ¡ATRAPASTE AL BOT! Punto Azul (🔵 ${panuelo.blueScore} - ${panuelo.redScore} 🔴)`, 2400);
          updatePanueloHUD();
          if (panuelo.blueScore >= panuelo.winScore) {
            onAwardReward(
              175,
              35,
              "🏳️",
              "Victoria en Robar el Pañuelo (vs Bot)",
              "Ganaste el clásico juego Guía y Scout de Robar el Pañuelo en Parque El Bosque."
            );
            scheduleStopMinigame(1600);
          } else {
            setTimeout(() => resetPanueloRound(), 1400);
          }
        } else if (panuelo.botPos.x >= panuelo.redLineX - 0.04) {
          panuelo.redScore++;
          panuelo.phase = "resetting";
          showMapToast(`🔴 El Bot Rojo escapó con la pañoleta (🔵 ${panuelo.blueScore} - ${panuelo.redScore} 🔴)`, 2400);
          updatePanueloHUD();
          if (panuelo.redScore >= panuelo.winScore) {
            showMapToast("💪 ¡Buen duelo! Ganó el Bot Rojo — ¡inténtalo de nuevo!", 2600);
            scheduleStopMinigame(1600);
          } else {
            setTimeout(() => resetPanueloRound(), 1400);
          }
        }
      }
    }
  }

  function stop() {
    panuelo = null;
  }

  return { start: startRobarElPanuelo, update, stop };
}
