import * as THREE from "three";

export function createRallyDeClaves(shared) {
  const {
    findNearestWalkable,
    showMapToast,
    onAwardReward,
    gameGroup,
    bannerEl,
    bannerTitleEl,
    bannerStatusEl,
    bannerScoreEl,
    bannerActionsEl,
    challengeModal,
    chIconEl,
    chTitleEl,
    chSubtitleEl,
    chBodyEl,
    getActiveMode,
    setActiveMode,
    scheduleStopMinigame,
    clearGameObjects,
    lockOpenMapMinigameCamera,
    stopMinigame,
    walkPlayerTo,
  } = shared;

  let rally = null;

  const modalTimeouts = new Set();
  const modalCleanups = new Set();
  let activeAudioCtx = null;

  function addModalTimeout(fn, ms) {
    const id = setTimeout(() => {
      modalTimeouts.delete(id);
      fn();
    }, ms);
    modalTimeouts.add(id);
    return id;
  }

  function addModalListener(target, type, handler, options) {
    if (!target) return;
    target.addEventListener(type, handler, options);
    modalCleanups.add(() => target.removeEventListener(type, handler, options));
  }

  function stopMorseAudio() {
    if (activeAudioCtx) {
      try {
        activeAudioCtx.close();
      } catch {}
      activeAudioCtx = null;
    }
  }

  function cleanupModalInteraction() {
    modalTimeouts.forEach((id) => clearTimeout(id));
    modalTimeouts.clear();
    modalCleanups.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
    modalCleanups.clear();
    stopMorseAudio();
  }

  function playMorseBeep(durationMs) {
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      if (!activeAudioCtx || activeAudioCtx.state === "closed") {
        activeAudioCtx = new AudioCtor();
      }
      if (activeAudioCtx.state === "suspended") {
        activeAudioCtx.resume().catch(() => {});
      }
      const osc = activeAudioCtx.createOscillator();
      const gain = activeAudioCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = 720;
      gain.gain.setValueAtTime(0.08, activeAudioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        activeAudioCtx.currentTime + Math.max(0.06, durationMs / 1000)
      );
      osc.connect(gain);
      gain.connect(activeAudioCtx.destination);
      osc.start();
      osc.stop(activeAudioCtx.currentTime + Math.max(0.07, durationMs / 1000));
    } catch {}
  }

  function clientToSvgPoint(svgEl, clientX, clientY) {
    const rect = svgEl.getBoundingClientRect();
    const vb = svgEl.viewBox.baseVal;
    const w = rect.width || 1;
    const h = rect.height || 1;
    return {
      x: vb.x + ((clientX - rect.left) / w) * vb.width,
      y: vb.y + ((clientY - rect.top) / h) * vb.height,
    };
  }

  function buildRopePathD(points) {
    if (!points.length) return "";
    if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const mx = ((prev.x + curr.x) / 2).toFixed(1);
      const my = ((prev.y + curr.y) / 2).toFixed(1);
      d += i === 1
        ? ` Q ${prev.x.toFixed(1)} ${prev.y.toFixed(1)} ${mx} ${my}`
        : ` T ${mx} ${my}`;
    }
    const last = points[points.length - 1];
    d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
    return d;
  }

  const MURCIELAGO_MAP = [
    { letter: "M", digit: "0" },
    { letter: "U", digit: "1" },
    { letter: "R", digit: "2" },
    { letter: "C", digit: "3" },
    { letter: "I", digit: "4" },
    { letter: "E", digit: "5" },
    { letter: "L", digit: "6" },
    { letter: "A", digit: "7" },
    { letter: "G", digit: "8" },
    { letter: "O", digit: "9" },
  ];

  const RALLY_STATIONS = [
    {
      id: "r1",
      type: "murcielago",
      pos: { x: -3.4, z: -2.4 },
      title: "Baliza 1: Clave Murciélago",
      slots: [
        { code: "B", fixed: true, answer: "B" },
        { code: "9", fixed: false, answer: "O" },
        { code: "S", fixed: true, answer: "S" },
        { code: "Q", fixed: true, answer: "Q" },
        { code: "1", fixed: false, answer: "U" },
        { code: "5", fixed: false, answer: "E" },
      ],
    },
    {
      id: "r2",
      type: "morse",
      pos: { x: 0.7, z: -0.6 },
      title: "Baliza 2: Código Morse en el Bulevar",
      sequence: [
        { letter: "S", pattern: "..." },
        { letter: "O", pattern: "---" },
        { letter: "S", pattern: "..." },
      ],
    },
    {
      id: "r3",
      type: "trail_and_lash",
      pos: { x: -1.6, z: 1.1 },
      title: "Baliza 3: Pistas Naturales y Amarre Final",
    },
  ];

  function startRallyDeClaves() {
    stopMinigame(true);
    setActiveMode("rally");
    clearGameObjects();
    cleanupModalInteraction();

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
    showMapToast(
      "📡 Camina hasta la Baliza 1 dorada (o usa el botón superior) para descifrar la clave",
      3500
    );
  }

  function updateRallyHUD() {
    if (!rally) return;
    const cur = rally.beacons[rally.currentIdx];
    bannerStatusEl.textContent = cur
      ? `Objetivo: ${cur.st.title} — camina al cristal dorado`
      : "¡Rally Completado!";
    bannerScoreEl.textContent = `Balizas: ${rally.currentIdx} / ${rally.beacons.length}`;
    bannerActionsEl.innerHTML = cur
      ? `<button type="button" id="mg-open-baliza-btn" class="btn-primary" style="width:auto;padding:5px 10px;">📡 Ir y Descifrar Baliza ${rally.currentIdx + 1}</button>`
      : "";
    const btn = document.getElementById("mg-open-baliza-btn");
    if (btn && cur) {
      btn.addEventListener("click", () => {
        if (!rally || getActiveMode() !== "rally") return;
        walkPlayerTo(cur.pos.x, cur.pos.z, true);
        openRallyStationModal(rally.currentIdx);
      });
    }
  }

  function completeCurrentStation(idx) {
    if (!rally || idx !== rally.currentIdx) return;
    cleanupModalInteraction();
    challengeModal.classList.add("hidden");

    rally.beacons[idx].crystal.material.color.setHex(0x22c55e);
    rally.beacons[idx].crystal.material.emissive.setHex(0x15803d);
    rally.beacons[idx].beaconRing.material.color.setHex(0x22c55e);
    rally.currentIdx++;
    rally.reopenCooldown = 0.8;

    if (rally.currentIdx >= rally.beacons.length) {
      updateRallyHUD();
      onAwardReward(
        200,
        45,
        "📡",
        "Rally de Claves y Pistas Guías y Scouts",
        "Descifraste Clave Murciélago, Código Morse, Pistas Naturales y aseguraste la baliza con Ballestrinque en El Bosque."
      );
      scheduleStopMinigame(1400);
    } else {
      showMapToast(
        `✅ ¡Baliza ${idx + 1} superada! Ahora ve a la Baliza ${rally.currentIdx + 1}`,
        2500
      );
      updateRallyHUD();
    }
  }

  function openRallyStationModal(idx) {
    if (!rally || idx !== rally.currentIdx) return;
    cleanupModalInteraction();

    const st = rally.beacons[idx].st;
    chIconEl.textContent = "📡";
    chTitleEl.textContent = st.title;
    chSubtitleEl.textContent = `Rally de Claves • Estación ${idx + 1} de ${rally.beacons.length}`;
    challengeModal.classList.remove("hidden");

    if (st.type === "murcielago") {
      renderMurcielagoStation(idx, st);
    } else if (st.type === "morse") {
      renderMorseStation(idx, st);
    } else {
      renderTrailAndLashStation(idx);
    }
  }

  function renderMurcielagoStation(idx, st) {
    const editableIndices = st.slots
      .map((s, i) => (s.fixed ? -1 : i))
      .filter((i) => i !== -1);
    const values = st.slots.map((s) => (s.fixed ? s.answer : ""));
    let activeSlot = editableIndices[0];

    chBodyEl.innerHTML = `
      <div class="rally-stage-wrap">
        <div class="rally-instruction">
          Toca una casilla con número y elige su letra equivalente en la <strong>Clave Murciélago</strong> para revelar el código.
        </div>

        <div class="rally-cipher-legend" id="rally-murcielago-legend" aria-label="Tabla Clave Murciélago">
          ${MURCIELAGO_MAP.map(
            (pair) => `
              <div class="rally-legend-cell" data-legend-digit="${pair.digit}">
                <strong>${pair.letter}</strong>
                <span>${pair.digit}</span>
              </div>
            `
          ).join("")}
        </div>

        <div class="rally-slots-row" id="rally-slots-row">
          ${st.slots
            .map((slot, i) =>
              slot.fixed
                ? `
                  <div class="rally-slot is-fixed" aria-label="Letra fija ${slot.answer}">
                    <span class="rally-slot-code">Fija</span>
                    <strong>${slot.answer}</strong>
                  </div>
                `
                : `
                  <button
                    type="button"
                    class="rally-slot is-editable"
                    data-slot-idx="${i}"
                    aria-label="Casilla código ${slot.code}"
                  >
                    <span class="rally-slot-code">#${slot.code}</span>
                    <strong data-slot-val="${i}">?</strong>
                  </button>
                `
            )
            .join("")}
        </div>

        <div class="rally-keypad" id="rally-keypad" aria-label="Teclado Clave Murciélago">
          ${MURCIELAGO_MAP.map(
            (pair) => `
              <button type="button" class="rally-key-btn" data-key-letter="${pair.letter}">
                <strong>${pair.letter}</strong>
                <small>clave ${pair.digit}</small>
              </button>
            `
          ).join("")}
        </div>

        <div class="rally-action-row">
          <button type="button" id="rally-clear-btn" class="btn-mini rally-touch-btn">⌫ Borrar</button>
          <button type="button" id="rally-verify-murcielago" class="btn-primary rally-touch-btn">
            Verificar Código
          </button>
        </div>
      </div>
    `;

    function syncMurcielagoUI() {
      const activeDigit = activeSlot !== null ? st.slots[activeSlot].code : "";

      chBodyEl.querySelectorAll("[data-legend-digit]").forEach((cell) => {
        cell.classList.toggle("is-highlight", cell.dataset.legendDigit === activeDigit);
      });

      chBodyEl.querySelectorAll("[data-slot-idx]").forEach((btn) => {
        const i = Number(btn.dataset.slotIdx);
        const val = values[i];
        const valEl = btn.querySelector(`[data-slot-val="${i}"]`);
        if (valEl) valEl.textContent = val || "?";
        btn.classList.toggle("is-active", i === activeSlot);
        btn.classList.toggle("is-filled", Boolean(val));
        btn.classList.remove("is-wrong");
      });
    }

    chBodyEl.querySelectorAll("[data-slot-idx]").forEach((btn) => {
      addModalListener(btn, "click", () => {
        activeSlot = Number(btn.dataset.slotIdx);
        syncMurcielagoUI();
      });
    });

    chBodyEl.querySelectorAll("[data-key-letter]").forEach((btn) => {
      addModalListener(btn, "click", () => {
        if (activeSlot === null) activeSlot = editableIndices[0];
        values[activeSlot] = btn.dataset.keyLetter;
        const nextEmpty = editableIndices.find((i) => !values[i]);
        if (nextEmpty !== undefined) {
          activeSlot = nextEmpty;
        }
        syncMurcielagoUI();
      });
    });

    const clearBtn = document.getElementById("rally-clear-btn");
    addModalListener(clearBtn, "click", () => {
      if (activeSlot !== null && values[activeSlot]) {
        values[activeSlot] = "";
      } else {
        const lastFilled = [...editableIndices].reverse().find((i) => Boolean(values[i]));
        if (lastFilled !== undefined) {
          values[lastFilled] = "";
          activeSlot = lastFilled;
        }
      }
      syncMurcielagoUI();
    });

    const verifyBtn = document.getElementById("rally-verify-murcielago");
    addModalListener(verifyBtn, "click", () => {
      let allCorrect = true;
      editableIndices.forEach((i) => {
        const slotEl = chBodyEl.querySelector(`[data-slot-idx="${i}"]`);
        const ok = values[i] === st.slots[i].answer;
        if (!ok) allCorrect = false;
        if (slotEl) {
          slotEl.classList.toggle("is-correct", ok);
          slotEl.classList.toggle("is-wrong", !ok);
        }
      });

      if (allCorrect) {
        showMapToast("✅ ¡BOSQUE descifrado con Clave Murciélago!", 1600);
        addModalTimeout(() => completeCurrentStation(idx), 550);
      } else {
        showMapToast("❌ Revisa los números resaltados en la tabla MURCIÉLAGO.", 1800);
      }
    });

    syncMurcielagoUI();
  }

  function renderMorseStation(idx, st) {
    let letterIdx = 0;
    let currentBuffer = "";
    let pressStartMs = 0;
    let isReplaying = false;

    chBodyEl.innerHTML = `
      <div class="rally-stage-wrap">
        <div class="rally-instruction">
          Transmite la señal de auxilio <strong>S O S</strong> usando los botones táctiles o manteniendo presionado el <strong>Manipulador</strong> (corto = •, largo = —).
        </div>

        <div class="rally-morse-beacon-row">
          <div id="rally-morse-lamp" class="rally-morse-lamp" aria-label="Lámpara de señal Morse">💡</div>
          <div class="rally-morse-meta">
            <strong>Baliza Sonora / Luminosa</strong>
            <small id="rally-morse-status">Objetivo actual: Letra S (• • •)</small>
          </div>
          <button type="button" id="rally-morse-replay" class="btn-mini rally-touch-btn">
            🔊 Escuchar
          </button>
        </div>

        <div class="rally-morse-progress" id="rally-morse-progress">
          ${st.sequence
            .map(
              (item, i) => `
                <div class="rally-morse-card ${i === 0 ? "is-current" : ""}" data-morse-card="${i}">
                  <span class="rally-morse-letter">${item.letter}</span>
                  <span class="rally-morse-pattern">${item.pattern.replaceAll(".", "• ").replaceAll("-", "— ").trim()}</span>
                  <span class="rally-morse-entered" data-morse-entered="${i}">—</span>
                </div>
              `
            )
            .join("")}
        </div>

        <div class="rally-morse-controls">
          <button type="button" id="rally-btn-dot" class="rally-morse-pad is-dot">
            <span>•</span>
            <small>Punto</small>
          </button>
          <button type="button" id="rally-btn-dash" class="rally-morse-pad is-dash">
            <span>—</span>
            <small>Raya</small>
          </button>
          <button type="button" id="rally-btn-keyer" class="rally-morse-pad is-keyer">
            <span>📡</span>
            <small>Pulsar</small>
          </button>
        </div>

        <div class="rally-action-row">
          <span class="rally-keyer-hint">En "Pulsar": toque rápido = • | mantener ≥ 0.22s = —</span>
          <button type="button" id="rally-morse-reset" class="btn-mini rally-touch-btn">↺ Borrar letra</button>
        </div>
      </div>
    `;

    const lampEl = document.getElementById("rally-morse-lamp");
    const statusEl = document.getElementById("rally-morse-status");
    const replayBtn = document.getElementById("rally-morse-replay");
    const dotBtn = document.getElementById("rally-btn-dot");
    const dashBtn = document.getElementById("rally-btn-dash");
    const keyerBtn = document.getElementById("rally-btn-keyer");
    const resetBtn = document.getElementById("rally-morse-reset");

    function formatPattern(str) {
      if (!str) return "···";
      return str.replaceAll(".", "• ").replaceAll("-", "— ").trim();
    }

    function flashLamp(durationMs) {
      if (!lampEl) return;
      lampEl.classList.add("is-lit");
      playMorseBeep(durationMs);
      addModalTimeout(() => {
        if (lampEl) lampEl.classList.remove("is-lit");
      }, durationMs);
    }

    function syncMorseUI() {
      st.sequence.forEach((item, i) => {
        const card = chBodyEl.querySelector(`[data-morse-card="${i}"]`);
        const enteredEl = chBodyEl.querySelector(`[data-morse-entered="${i}"]`);
        const isDone = i < letterIdx;
        const isCurrent = i === letterIdx;
        if (card) {
          card.classList.toggle("is-done", isDone);
          card.classList.toggle("is-current", isCurrent);
        }
        if (enteredEl) {
          if (isDone) enteredEl.textContent = "✓";
          else if (isCurrent) enteredEl.textContent = currentBuffer ? formatPattern(currentBuffer) : "_";
          else enteredEl.textContent = "—";
        }
      });

      if (statusEl) {
        if (letterIdx >= st.sequence.length) {
          statusEl.textContent = "✅ ¡Señal SOS transmitida con éxito!";
        } else {
          const target = st.sequence[letterIdx];
          statusEl.textContent = `Objetivo actual: Letra ${target.letter} (${formatPattern(target.pattern)})`;
        }
      }
    }

    function pushSymbol(sym) {
      if (letterIdx >= st.sequence.length) return;
      const target = st.sequence[letterIdx];
      flashLamp(sym === "." ? 120 : 300);

      const candidate = currentBuffer + sym;
      if (!target.pattern.startsWith(candidate)) {
        currentBuffer = "";
        showMapToast(
          `❌ Secuencia incorrecta para ${target.letter}. Intenta: ${formatPattern(target.pattern)}`,
          1500
        );
        syncMorseUI();
        return;
      }

      currentBuffer = candidate;
      if (currentBuffer === target.pattern) {
        letterIdx++;
        currentBuffer = "";
        syncMorseUI();
        if (letterIdx >= st.sequence.length) {
          showMapToast("✅ ¡Señal SOS descifrada y transmitida!", 1600);
          addModalTimeout(() => completeCurrentStation(idx), 600);
        } else {
          showMapToast(`✓ Letra ${target.letter} completada. Sigue con ${st.sequence[letterIdx].letter}`, 1100);
        }
      } else {
        syncMorseUI();
      }
    }

    function replaySosSignal() {
      if (isReplaying) return;
      isReplaying = true;
      let cursorMs = 0;
      st.sequence.forEach((item) => {
        for (const ch of item.pattern) {
          const dur = ch === "." ? 120 : 290;
          addModalTimeout(() => flashLamp(dur), cursorMs);
          cursorMs += dur + 140;
        }
        cursorMs += 220;
      });
      addModalTimeout(() => {
        isReplaying = false;
      }, cursorMs + 50);
    }

    addModalListener(dotBtn, "click", () => pushSymbol("."));
    addModalListener(dashBtn, "click", () => pushSymbol("-"));
    addModalListener(replayBtn, "click", replaySosSignal);
    addModalListener(resetBtn, "click", () => {
      currentBuffer = "";
      syncMorseUI();
    });

    addModalListener(keyerBtn, "pointerdown", (ev) => {
      ev.preventDefault();
      pressStartMs = performance.now();
      keyerBtn.classList.add("is-pressed");
      if (lampEl) lampEl.classList.add("is-lit");
      try {
        keyerBtn.setPointerCapture(ev.pointerId);
      } catch {}
    });

    function releaseKeyer(ev) {
      if (!pressStartMs) return;
      if (ev) ev.preventDefault();
      const heldMs = performance.now() - pressStartMs;
      pressStartMs = 0;
      keyerBtn.classList.remove("is-pressed");
      if (lampEl) lampEl.classList.remove("is-lit");
      pushSymbol(heldMs >= 220 ? "-" : ".");
    }

    addModalListener(keyerBtn, "pointerup", releaseKeyer);
    addModalListener(keyerBtn, "pointercancel", () => {
      pressStartMs = 0;
      keyerBtn.classList.remove("is-pressed");
      if (lampEl) lampEl.classList.remove("is-lit");
    });

    syncMorseUI();
    addModalTimeout(replaySosSignal, 260);
  }

  function renderTrailAndLashStation(idx) {
    renderTrailSignPhase(idx);
  }

  function renderTrailSignPhase(idx) {
    cleanupModalInteraction();

    const stones = [
      { id: "smallTop", label: "Piedra pequeña (arriba)", home: { x: 64, y: 178 }, target: { x: 154, y: 78 }, r: 16 },
      { id: "rightCue", label: "Piedrita guía (derecha)", home: { x: 292, y: 178 }, target: { x: 244, y: 118 }, r: 13 },
    ];
    const placed = new Set();
    const positions = {
      smallTop: { ...stones[0].home },
      rightCue: { ...stones[1].home },
    };
    let draggingId = null;
    let activePointerId = null;
    let trailAssembled = false;

    chBodyEl.innerHTML = `
      <div class="rally-stage-wrap">
        <div class="rally-phase-pills">
          <div class="rally-phase-pill is-active">1. 🪨 Pista Natural</div>
          <div class="rally-phase-pill">2. 🪢 Amarre de Cierre</div>
        </div>

        <div id="rally-trail-msg" class="rally-instruction">
          Arrastra (o toca) las <strong>2 piedras</strong> hacia las siluetas para armar la pista natural de <strong>"Doblar a la derecha"</strong>.
        </div>

        <div class="rally-board-shell">
          <svg
            id="rally-trail-svg"
            class="rally-svg-board"
            viewBox="0 0 360 220"
            role="application"
            aria-label="Tablero interactivo de pistas naturales con piedras"
          >
            <rect x="0" y="0" width="360" height="220" fill="#0d1f16" />
            <ellipse cx="180" cy="146" rx="146" ry="52" fill="rgba(34, 197, 94, 0.1)" />
            <text x="180" y="24" text-anchor="middle" class="rally-svg-title">SENDERO EL BOSQUE — ARMA LA SEÑAL</text>

            <ellipse cx="154" cy="122" rx="44" ry="27" fill="#64748b" stroke="#cbd5e1" stroke-width="2" />
            <ellipse cx="144" cy="113" rx="16" ry="7" fill="rgba(255,255,255,0.16)" />
            <text x="154" y="126" text-anchor="middle" class="rally-stone-label">BASE</text>

            <g data-drop-zone="smallTop">
              <circle cx="154" cy="78" r="24" fill="rgba(250,204,21,0.1)" stroke="#facc15" stroke-width="2" stroke-dasharray="5 4" />
              <text x="154" y="48" text-anchor="middle" class="rally-drop-label">1. Encima</text>
            </g>
            <g data-drop-zone="rightCue">
              <circle cx="244" cy="118" r="24" fill="rgba(250,204,21,0.1)" stroke="#facc15" stroke-width="2" stroke-dasharray="5 4" />
              <text x="244" y="88" text-anchor="middle" class="rally-drop-label">2. Derecha</text>
            </g>

            <path
              id="rally-trail-arrow"
              class="hidden"
              d="M 274 118 L 326 118 M 312 104 L 328 118 L 312 132"
              fill="none"
              stroke="#4ade80"
              stroke-width="4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />

            ${stones
              .map(
                (s, i) => `
                  <g class="rally-stone-handle" data-stone-id="${s.id}" transform="translate(${s.home.x}, ${s.home.y})">
                    <circle cx="0" cy="0" r="28" fill="transparent" />
                    <circle class="rally-node-pulse" cx="0" cy="0" r="22" />
                    <circle cx="0" cy="0" r="${s.r}" fill="#94a3b8" stroke="#fef08a" stroke-width="2.5" />
                    <text x="0" y="4" text-anchor="middle" class="rally-stone-num">${i + 1}</text>
                  </g>
                `
              )
              .join("")}
          </svg>
        </div>

        <div id="rally-trail-confirm" class="rally-trail-confirm hidden">
          <p class="rally-confirm-prompt">¡Pista armada! Confirma su significado scout para pasar al amarre final:</p>
          <div class="rally-confirm-grid">
            <button type="button" class="btn-mini rally-touch-btn" data-trail-meaning="wrong1">⬅️ Peligro, regresar</button>
            <button type="button" class="btn-mini rally-touch-btn" data-trail-meaning="right">➡️ Seguir / Doblar a la derecha</button>
            <button type="button" class="btn-mini rally-touch-btn" data-trail-meaning="wrong2">⛺ Campamento aquí</button>
          </div>
        </div>
      </div>
    `;

    const svgEl = document.getElementById("rally-trail-svg");
    const msgEl = document.getElementById("rally-trail-msg");
    const arrowEl = document.getElementById("rally-trail-arrow");
    const confirmEl = document.getElementById("rally-trail-confirm");

    function updateStoneVisual(stoneId) {
      const el = svgEl.querySelector(`[data-stone-id="${stoneId}"]`);
      if (!el) return;
      const p = positions[stoneId];
      el.setAttribute("transform", `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`);
      const isPlaced = placed.has(stoneId);
      const pulse = el.querySelector(".rally-node-pulse");
      if (pulse) pulse.classList.toggle("hidden", isPlaced);
      const circle = el.querySelectorAll("circle")[2];
      if (circle) {
        circle.setAttribute("stroke", isPlaced ? "#4ade80" : "#fef08a");
        circle.setAttribute("fill", isPlaced ? "#475569" : "#94a3b8");
      }
    }

    function snapStone(stone) {
      placed.add(stone.id);
      positions[stone.id] = { ...stone.target };
      updateStoneVisual(stone.id);
      draggingId = null;
      activePointerId = null;

      if (placed.size >= stones.length && !trailAssembled) {
        trailAssembled = true;
        if (arrowEl) arrowEl.classList.remove("hidden");
        if (confirmEl) confirmEl.classList.remove("hidden");
        if (msgEl) {
          msgEl.innerHTML =
            "✅ <strong>¡Excelente!</strong> Ahora confirma qué indica esta pista para desbloquear el amarre final.";
        }
      }
    }

    addModalListener(svgEl, "pointerdown", (ev) => {
      if (trailAssembled) return;
      const pt = clientToSvgPoint(svgEl, ev.clientX, ev.clientY);

      const hitStone = stones.find(
        (s) => !placed.has(s.id) && Math.hypot(pt.x - positions[s.id].x, pt.y - positions[s.id].y) <= 32
      );
      if (hitStone) {
        ev.preventDefault();
        draggingId = hitStone.id;
        activePointerId = ev.pointerId;
        try {
          svgEl.setPointerCapture(ev.pointerId);
        } catch {}
        return;
      }

      const hitZone = stones.find(
        (s) => !placed.has(s.id) && Math.hypot(pt.x - s.target.x, pt.y - s.target.y) <= 30
      );
      if (hitZone) {
        ev.preventDefault();
        snapStone(hitZone);
      }
    });

    addModalListener(svgEl, "pointermove", (ev) => {
      if (!draggingId || ev.pointerId !== activePointerId || trailAssembled) return;
      ev.preventDefault();
      const pt = clientToSvgPoint(svgEl, ev.clientX, ev.clientY);
      positions[draggingId] = {
        x: Math.max(20, Math.min(340, pt.x)),
        y: Math.max(24, Math.min(200, pt.y)),
      };
      updateStoneVisual(draggingId);

      const stone = stones.find((s) => s.id === draggingId);
      if (stone && Math.hypot(pt.x - stone.target.x, pt.y - stone.target.y) <= 30) {
        snapStone(stone);
      }
    });

    function releaseStone(ev) {
      if (!draggingId) return;
      if (ev && activePointerId !== null && ev.pointerId !== activePointerId) return;
      const stone = stones.find((s) => s.id === draggingId);
      if (stone && !placed.has(stone.id)) {
        const cur = positions[stone.id];
        if (Math.hypot(cur.x - stone.target.x, cur.y - stone.target.y) <= 36) {
          snapStone(stone);
        } else {
          positions[stone.id] = { ...stone.home };
          updateStoneVisual(stone.id);
        }
      }
      draggingId = null;
      activePointerId = null;
    }

    addModalListener(svgEl, "pointerup", releaseStone);
    addModalListener(svgEl, "pointercancel", releaseStone);

    chBodyEl.querySelectorAll("[data-trail-meaning]").forEach((btn) => {
      addModalListener(btn, "click", () => {
        if (btn.dataset.trailMeaning === "right") {
          showMapToast("✅ ¡Correcto! Ahora ejecuta el amarre rápido final en la baliza.", 1800);
          renderFinalQuickLashPhase(idx);
        } else {
          showMapToast("❌ Esa pista señala una dirección. Observa hacia dónde apunta la piedrita.", 1800);
        }
      });
    });
  }

  function renderFinalQuickLashPhase(idx) {
    cleanupModalInteraction();

    const startPoint = { x: 204, y: 146 };
    const waypoints = [
      { x: 252, y: 116, label: "Paso 1/4: Rodea el bordón de la baliza por la derecha." },
      { x: 180, y: 100, label: "Paso 2/4: Cruza en X sobre el firme al frente del bordón." },
      { x: 112, y: 76, label: "Paso 3/4: Completa la vuelta por el costado izquierdo." },
      { x: 268, y: 78, label: "Paso 4/4: Pasa el chicote bajo el cruce para cerrar el Ballestrinque." },
    ];
    const guidePath =
      "M 204 146 Q 254 140 252 116 Q 228 94 180 100 Q 134 106 112 76 Q 172 54 268 78";
    const tightenTips = [
      { id: "left", x: 52, y: 152, label: "Azocar Firme Izq." },
      { id: "right", x: 306, y: 78, label: "Azocar Chicote Der." },
    ];

    let stepIdx = 0;
    let phase = "weave";
    let isDragging = false;
    let activePointerId = null;
    let handlePos = { ...startPoint };
    const pulledTips = new Set();

    chSubtitleEl.textContent = "Reto Final de Cierre • Amarre Rápido de Baliza (Ballestrinque)";
    chBodyEl.innerHTML = `
      <div class="rally-stage-wrap">
        <div class="rally-phase-pills">
          <div class="rally-phase-pill is-done">✓ 1. Pista Natural</div>
          <div class="rally-phase-pill is-active">2. 🪢 Amarre de Cierre</div>
        </div>

        <div id="rally-lash-msg" class="rally-instruction">
          ${waypoints[0].label}
        </div>

        <div class="rally-board-shell">
          <svg
            id="rally-lash-svg"
            class="rally-svg-board"
            viewBox="0 0 360 220"
            role="application"
            aria-label="Tablero de amarre rápido Ballestrinque para cerrar el rally"
          >
            <defs>
              <linearGradient id="rally-pole-grad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#78350f" />
                <stop offset="45%" stop-color="#b45309" />
                <stop offset="100%" stop-color="#451a03" />
              </linearGradient>
            </defs>
            <rect x="0" y="0" width="360" height="220" fill="#0b1d14" />

            <g id="rally-lash-scene">
              <rect x="158" y="16" width="44" height="188" rx="14" fill="url(#rally-pole-grad)" stroke="rgba(253,230,138,0.35)" stroke-width="1.5" />
              <text x="180" y="34" text-anchor="middle" class="rally-svg-title">BALIZA</text>

              <path
                id="rally-lash-guide"
                class="rally-guide-dash"
                d="${guidePath}"
                fill="none"
                stroke="rgba(250, 204, 21, 0.36)"
                stroke-width="5"
                stroke-dasharray="7 6"
                stroke-linecap="round"
              />

              <path d="M 42 152 L 204 146" fill="none" stroke="#06120c" stroke-width="15" stroke-linecap="round" />
              <path d="M 42 152 L 204 146" fill="none" stroke="#d97706" stroke-width="10" stroke-linecap="round" />

              <path id="rally-rope-casing" d="" fill="none" stroke="#06120c" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
              <path id="rally-rope-main" d="" fill="none" stroke="#f59e0b" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
              <path id="rally-rope-tex" d="" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="3" stroke-dasharray="5 6" stroke-linecap="round" />

              ${waypoints
                .map(
                  (wp, i) => `
                    <g class="rally-lash-node ${i === 0 ? "is-active" : ""}" data-lash-wp="${i}">
                      <circle cx="${wp.x}" cy="${wp.y}" r="26" fill="transparent" />
                      <circle class="rally-node-pulse ${i === 0 ? "" : "hidden"}" cx="${wp.x}" cy="${wp.y}" r="20" />
                      <circle class="rally-lash-core" cx="${wp.x}" cy="${wp.y}" r="14" />
                      <text class="rally-node-num" x="${wp.x}" y="${wp.y + 4.5}" text-anchor="middle">${i + 1}</text>
                    </g>
                  `
                )
                .join("")}

              <g id="rally-lash-handle" class="rally-lash-handle" transform="translate(${handlePos.x}, ${handlePos.y})">
                <circle cx="0" cy="0" r="28" fill="transparent" />
                <circle class="rally-node-pulse" cx="0" cy="0" r="20" />
                <circle cx="0" cy="0" r="14" fill="#fef08a" stroke="#b45309" stroke-width="3" />
                <circle cx="0" cy="0" r="5" fill="#78350f" />
              </g>

              <g id="rally-lash-tips" class="hidden">
                ${tightenTips
                  .map(
                    (tip) => `
                      <g class="rally-lash-tip" data-lash-tip="${tip.id}">
                        <circle cx="${tip.x}" cy="${tip.y}" r="27" fill="transparent" />
                        <circle class="rally-node-pulse" cx="${tip.x}" cy="${tip.y}" r="21" />
                        <circle class="rally-tip-core" cx="${tip.x}" cy="${tip.y}" r="16" fill="#f59e0b" stroke="#fef3c7" stroke-width="2.5" />
                        <text class="rally-node-num" x="${tip.x}" y="${tip.y + 4.5}" text-anchor="middle">↔</text>
                      </g>
                    `
                  )
                  .join("")}
              </g>
            </g>
          </svg>
        </div>

        <div id="rally-lash-tighten-bar" class="rally-lash-tighten-bar hidden">
          ${tightenTips
            .map(
              (tip) => `
                <button type="button" class="rally-tighten-btn" data-lash-btn="${tip.id}">
                  🪢 ${tip.label}
                </button>
              `
            )
            .join("")}
        </div>
      </div>
    `;

    const svgEl = document.getElementById("rally-lash-svg");
    const sceneEl = document.getElementById("rally-lash-scene");
    const msgEl = document.getElementById("rally-lash-msg");
    const casingEl = document.getElementById("rally-rope-casing");
    const mainEl = document.getElementById("rally-rope-main");
    const texEl = document.getElementById("rally-rope-tex");
    const handleEl = document.getElementById("rally-lash-handle");
    const tipsGroupEl = document.getElementById("rally-lash-tips");
    const tightenBarEl = document.getElementById("rally-lash-tighten-bar");

    function updateLashRope() {
      const pts = [startPoint];
      for (let i = 0; i < stepIdx; i++) pts.push(waypoints[i]);
      if (phase === "weave") {
        const last = pts[pts.length - 1];
        if (Math.hypot(handlePos.x - last.x, handlePos.y - last.y) > 3) {
          pts.push(handlePos);
        }
      }
      const d = buildRopePathD(pts);
      casingEl.setAttribute("d", d);
      mainEl.setAttribute("d", d);
      texEl.setAttribute("d", d);
      handleEl.setAttribute("transform", `translate(${handlePos.x.toFixed(1)}, ${handlePos.y.toFixed(1)})`);
    }

    function syncLashNodes() {
      svgEl.querySelectorAll("[data-lash-wp]").forEach((nodeEl) => {
        const i = Number(nodeEl.getAttribute("data-lash-wp"));
        const isDone = i < stepIdx;
        const isCurrent = phase === "weave" && i === stepIdx;
        nodeEl.classList.toggle("is-done", isDone);
        nodeEl.classList.toggle("is-active", isCurrent);
        const pulse = nodeEl.querySelector(".rally-node-pulse");
        const num = nodeEl.querySelector(".rally-node-num");
        if (pulse) pulse.classList.toggle("hidden", !isCurrent);
        if (num) num.textContent = isDone ? "✓" : String(i + 1);
      });
    }

    function advanceLashStep(i) {
      if (phase !== "weave") return;
      if (i !== stepIdx) {
        showMapToast(`Primero pasa el chicote por el punto #${stepIdx + 1}.`, 1300);
        return;
      }
      handlePos = { x: waypoints[stepIdx].x, y: waypoints[stepIdx].y };
      stepIdx++;

      if (stepIdx >= waypoints.length) {
        phase = "tighten";
        isDragging = false;
        activePointerId = null;
        handleEl.classList.add("hidden");
        tipsGroupEl.classList.remove("hidden");
        tightenBarEl.classList.remove("hidden");
        if (msgEl) {
          msgEl.innerHTML =
            "<strong>¡Último paso!</strong> Toca ambas puntas para azocar el Ballestrinque y completar el Rally.";
        }
      } else if (msgEl) {
        msgEl.textContent = waypoints[stepIdx].label;
      }
      syncLashNodes();
      updateLashRope();
    }

    function pullTip(tipId) {
      if (phase !== "tighten" || pulledTips.has(tipId)) return;
      pulledTips.add(tipId);

      const svgTip = svgEl.querySelector(`[data-lash-tip="${tipId}"]`);
      if (svgTip) {
        const core = svgTip.querySelector(".rally-tip-core");
        const pulse = svgTip.querySelector(".rally-node-pulse");
        const icon = svgTip.querySelector(".rally-node-num");
        if (core) {
          core.setAttribute("fill", "#16a34a");
          core.setAttribute("stroke", "#bbf7d0");
        }
        if (pulse) pulse.classList.add("hidden");
        if (icon) icon.textContent = "✓";
      }

      const btn = tightenBarEl.querySelector(`[data-lash-btn="${tipId}"]`);
      if (btn) {
        btn.classList.add("is-pulled");
        btn.disabled = true;
        btn.textContent = "✓ Azocado";
      }

      if (sceneEl) {
        sceneEl.style.transformOrigin = "180px 110px";
        sceneEl.style.transition = "transform 0.2s ease";
        sceneEl.style.transform = pulledTips.size === 1 ? "scale(0.97, 0.95)" : "scale(0.93, 0.90)";
      }

      if (pulledTips.size >= tightenTips.length) {
        phase = "done";
        if (msgEl) {
          msgEl.innerHTML = "✅ <strong>¡Baliza asegurada con Ballestrinque! Rally completado.</strong>";
        }
        showMapToast("🏆 ¡Rally de Claves y Amarre Final completados!", 2200);
        addModalTimeout(() => completeCurrentStation(idx), 700);
      }
    }

    addModalListener(svgEl, "pointerdown", (ev) => {
      const pt = clientToSvgPoint(svgEl, ev.clientX, ev.clientY);

      if (phase === "tighten") {
        const hitTip = tightenTips.find(
          (t) => !pulledTips.has(t.id) && Math.hypot(pt.x - t.x, pt.y - t.y) <= 30
        );
        if (hitTip) {
          ev.preventDefault();
          pullTip(hitTip.id);
        }
        return;
      }

      if (phase !== "weave") return;

      if (Math.hypot(pt.x - handlePos.x, pt.y - handlePos.y) <= 34) {
        ev.preventDefault();
        isDragging = true;
        activePointerId = ev.pointerId;
        try {
          svgEl.setPointerCapture(ev.pointerId);
        } catch {}
        return;
      }

      const hitIdx = waypoints.findIndex((wp) => Math.hypot(pt.x - wp.x, pt.y - wp.y) <= 28);
      if (hitIdx !== -1) {
        ev.preventDefault();
        advanceLashStep(hitIdx);
      }
    });

    addModalListener(svgEl, "pointermove", (ev) => {
      if (!isDragging || ev.pointerId !== activePointerId || phase !== "weave") return;
      ev.preventDefault();
      const pt = clientToSvgPoint(svgEl, ev.clientX, ev.clientY);
      handlePos = {
        x: Math.max(18, Math.min(342, pt.x)),
        y: Math.max(18, Math.min(202, pt.y)),
      };
      const target = waypoints[stepIdx];
      if (target && Math.hypot(handlePos.x - target.x, handlePos.y - target.y) <= 28) {
        advanceLashStep(stepIdx);
      } else {
        updateLashRope();
      }
    });

    function releaseLash(ev) {
      if (!isDragging) return;
      if (ev && activePointerId !== null && ev.pointerId !== activePointerId) return;
      isDragging = false;
      activePointerId = null;
      if (phase === "weave") {
        const anchor = stepIdx === 0 ? startPoint : waypoints[stepIdx - 1];
        handlePos = { x: anchor.x, y: anchor.y };
        updateLashRope();
      }
    }

    addModalListener(svgEl, "pointerup", releaseLash);
    addModalListener(svgEl, "pointercancel", releaseLash);

    tightenBarEl.querySelectorAll("[data-lash-btn]").forEach((btn) => {
      addModalListener(btn, "click", () => pullTip(btn.dataset.lashBtn));
    });

    syncLashNodes();
    updateLashRope();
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
    cleanupModalInteraction();
    rally = null;
  }

  function onModalClose() {
    cleanupModalInteraction();
    if (rally) rally.reopenCooldown = 2.0;
  }

  return { start: startRallyDeClaves, update, stop, onModalClose };
}
