import * as THREE from "three";

export function createRallyDeClaves(shared) {
  const { findNearestWalkable, showMapToast, onAwardReward, gameGroup, bannerEl, bannerTitleEl, bannerStatusEl, bannerScoreEl, bannerActionsEl, challengeModal, chIconEl, chTitleEl, chSubtitleEl, chBodyEl, getActiveMode, setActiveMode, scheduleStopMinigame, clearGameObjects, lockOpenMapMinigameCamera, stopMinigame, walkPlayerTo } = shared;
  let rally = null;


  // =========================================================================
  // MINIJUEGO 4 (FASE 4): RALLY DE CLAVES Y PISTAS SCOUT EN 3D
  // =========================================================================
  const RALLY_STATIONS = [
    {
      id: "r1",
      pos: { x: -3.4, z: -2.4 },
      title: "Baliza 1: Clave Murciélago",
      hint: "M=0 U=1 R=2 C=3 I=4 E=5 L=6 A=7 G=8 O=9",
      prompt: "Descifra el código de esta baliza: B - 9 - S - Q - 1 - 5",
      options: ["BOSQUE", "BOTIQUÍN", "BRÚJULA"],
      correct: 0,
    },
    {
      id: "r2",
      pos: { x: 0.7, z: -0.6 },
      title: "Baliza 2: Código Morse en el Bulevar",
      hint: "3 puntos, 3 rayas, 3 puntos (• • •  — — —  • • •)",
      prompt: "¿Qué señal internacional de auxilio acaba de sonar?",
      options: ["FIN", "SOS", "PAZ"],
      correct: 1,
    },
    {
      id: "r3",
      pos: { x: -1.6, z: 1.1 },
      title: "Baliza 3: Pistas Naturales de Campo",
      hint: "Encuentras una piedra pequeña encima de una piedra grande y otra piedrita colocada a la derecha.",
      prompt: "¿Qué indica esta pista natural scout?",
      options: ["Peligro, regresar", "Campamento aquí", "Seguir / Doblar a la derecha"],
      correct: 2,
    },
  ];

  function startRallyDeClaves() {
    stopMinigame(true);
    setActiveMode("rally");
    clearGameObjects();

    lockOpenMapMinigameCamera({
      minX: -5.0,
      maxX: 1.8,
      minZ: -4.2,
      maxZ: 2.2,
      zoom: 0.34,
      minZoom: 0.22,
      maxZoom: 0.58,
    });

    const beacons = RALLY_STATIONS.map((st) => {
      const p = findNearestWalkable(st.pos.x, st.pos.z, 2.5);
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.16, 0),
        new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          emissive: 0xd97706,
          emissiveIntensity: 0.85,
        })
      );
      crystal.position.set(p.x, p.y + 0.26, p.z);
      gameGroup.add(crystal);

      const beaconRing = new THREE.Mesh(
        new THREE.RingGeometry(0.22, 0.32, 24),
        new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        })
      );
      beaconRing.rotation.x = -Math.PI / 2;
      beaconRing.position.set(p.x, p.y + 0.025, p.z);
      gameGroup.add(beaconRing);

      return { st, pos: p, crystal, beaconRing };
    });

    rally = { currentIdx: 0, beacons, reopenCooldown: 0 };
    bannerEl.classList.remove("hidden");
    bannerTitleEl.textContent = "📡 Rally de Claves y Pistas Guías y Scouts (El Bosque)";
    updateRallyHUD();
    showMapToast("📡 Camina hasta la Baliza 1 dorada (o usa el botón del panel superior) para descifrar la clave", 3500);
  }

  function updateRallyHUD() {
    if (!rally) return;
    const cur = rally.beacons[rally.currentIdx];
    bannerStatusEl.textContent = cur
      ? `Objetivo: ${cur.st.title} — camina al cristal dorado`
      : "¡Rally Completado!";
    bannerScoreEl.textContent = `Balizas: ${rally.currentIdx} / ${rally.beacons.length}`;
    bannerActionsEl.innerHTML = cur
      ? `<button id="mg-open-baliza-btn" class="btn-primary" style="width:auto;padding:5px 10px;">📡 Ir y Descifrar Baliza ${rally.currentIdx + 1}</button>`
      : "";
    document.getElementById("mg-open-baliza-btn")?.addEventListener("click", () => {
      walkPlayerTo(cur.pos.x, cur.pos.z, true);
      openRallyStationModal(rally.currentIdx);
    });
  }

  function openRallyStationModal(idx) {
    if (!rally || idx !== rally.currentIdx) return;
    const st = rally.beacons[idx].st;
    chIconEl.textContent = "📡";
    chTitleEl.textContent = st.title;
    chSubtitleEl.textContent = `Rally de Claves • Estación ${idx + 1} de ${rally.beacons.length}`;
    chBodyEl.innerHTML = `
      <div class="ev-mode-banner is-honor"><strong>Pista Guía y Scout:</strong> ${st.hint}</div>
      <p class="mission-desc">${st.prompt}</p>
      <div class="mission-list-stack">
        ${st.options
          .map((opt, i) => `<button class="btn-mini quiz-opt-btn" data-rally-opt="${i}">${opt}</button>`)
          .join("")}
      </div>
    `;
    challengeModal.classList.remove("hidden");

    chBodyEl.querySelectorAll("[data-rally-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (Number(btn.dataset.rallyOpt) === st.correct) {
          challengeModal.classList.add("hidden");
          rally.beacons[idx].crystal.material.color.setHex(0x22c55e);
          rally.beacons[idx].crystal.material.emissive.setHex(0x15803d);
          rally.beacons[idx].beaconRing.material.color.setHex(0x22c55e);
          rally.currentIdx++;
          rally.reopenCooldown = 0.8;
          if (rally.currentIdx >= rally.beacons.length) {
            onAwardReward(
              200,
              45,
              "📡",
              "Rally de Claves y Pistas Guías y Scouts",
              "Descifraste Clave Murciélago, Código Morse y Pistas Naturales en Parque El Bosque."
            );
            scheduleStopMinigame(1400);
          } else {
            showMapToast(`✅ ¡Clave descifrada! Ahora ve a la Baliza ${rally.currentIdx + 1}`, 2500);
            updateRallyHUD();
          }
        } else {
          showMapToast("❌ Clave incorrecta, revisa la pista e intenta de nuevo", 1800);
        }
      });
    });
  }

  function update(dt, elapsed, playerPos) {
    if (!rally) return;
    if (rally.reopenCooldown > 0) rally.reopenCooldown -= dt;
    rally.beacons.forEach((b, idx) => {
      b.crystal.rotation.y = elapsed * 2.2 + idx;
      b.crystal.position.y = b.pos.y + 0.26 + Math.sin(elapsed * 3 + idx) * 0.04;
      if (idx === rally.currentIdx) {
        b.beaconRing.scale.setScalar(1.0 + Math.sin(elapsed * 5) * 0.12);
      } else {
        b.beaconRing.scale.setScalar(1.0);
      }
    });

    const cur = rally.beacons[rally.currentIdx];
    if (
      cur &&
      rally.reopenCooldown <= 0 &&
      challengeModal.classList.contains("hidden") &&
      Math.hypot(playerPos.x - cur.pos.x, playerPos.z - cur.pos.z) < 0.48
    ) {
      openRallyStationModal(rally.currentIdx);
    }
  }

  function stop() {
    rally = null;
  }

  return { start: startRallyDeClaves, update, stop, onModalClose: () => { if (rally) rally.reopenCooldown = 2.0; } };
}
