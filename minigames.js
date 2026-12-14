import * as THREE from "three";

// --- MINIJUEGOS SCOUT 3D VS BOTS ---
// 1) Robando la Caza (Modo Batalla en Parque El Bosque, niebla por equipo, banderín + duelo 🔥 Fuego / 🪵 Madera / 💧 Agua)
// 2) Argolla India (3v3 vs Bots sobre el Mini Planché de Parque El Bosque, máx 3 pasos + 3 pases seguidos para encestar en el bordón)

const RPS_RULES = {
  fuego: { beats: "madera", icon: "🔥", label: "Fuego" },
  madera: { beats: "agua", icon: "🪵", label: "Madera" },
  agua: { beats: "fuego", icon: "💧", label: "Agua" },
};

export function createMinigamesController(ctx) {
  const {
    scene,
    MINI_PLANCHE,
    createScoutAvatar,
    getWalkableGroundY,
    isWalkable,
    findNearestWalkable,
    animateScoutAvatar,
    showMapToast,
    projectToScreen,
    markersLayer,
    onEnterBattleFog,
    onExitBattleFog,
    onRevealBattleFog,
    onPlayerTeleport,
    onCameraZoomOverride,
    onAwardReward,
  } = ctx;

  // Root 3D group for active minigame objects (cleaned up on exit)
  const gameGroup = new THREE.Group();
  scene.add(gameGroup);

  // DOM Elements
  const bannerEl = document.getElementById("minigame-banner");
  const bannerTitleEl = document.getElementById("mg-title");
  const bannerStatusEl = document.getElementById("mg-status");
  const bannerScoreEl = document.getElementById("mg-score");
  const bannerActionsEl = document.getElementById("mg-actions");
  const exitBtn = document.getElementById("mg-exit-btn");

  const duelModal = document.getElementById("duel-modal");
  const duelSubtitle = document.getElementById("duel-subtitle");
  const duelResultEl = document.getElementById("duel-result");
  const duelChoicesEl = document.getElementById("duel-choices");

  // Fase 4 Challenge Modal (Juego de Kim, Duelo de Nudos & Rally de Claves)
  const challengeModal = document.getElementById("challenge-modal");
  const chIconEl = document.getElementById("ch-icon");
  const chTitleEl = document.getElementById("ch-title");
  const chSubtitleEl = document.getElementById("ch-subtitle");
  const chBodyEl = document.getElementById("ch-body");
  const chCloseBtn = document.getElementById("ch-close-btn");

  let activeMode = null; // null | "caza" | "argolla" | "rally"
  let activeLabels = [];

  // --- ROBANDO LA CAZA STATE ---
  let caza = null;

  // --- ARGOLLA INDIA STATE ---
  let argolla = null;

  // --- RALLY DE CLAVES STATE ---
  let rally = null;

  // --- ROBAR EL PAÑUELO STATE ---
  let panuelo = null;

  if (chCloseBtn) {
    chCloseBtn.addEventListener("click", () => {
      challengeModal.classList.add("hidden");
    });
  }

  function clearGameObjects() {
    while (gameGroup.children.length > 0) {
      const child = gameGroup.children[0];
      gameGroup.remove(child);
    }
    activeLabels.forEach((el) => el.remove());
    activeLabels = [];
  }

  function makeFloatingLabel(text, extraClass = "") {
    const el = document.createElement("div");
    el.className = `peer-label ${extraClass}`;
    el.textContent = text;
    markersLayer.appendChild(el);
    activeLabels.push(el);
    return el;
  }

  function createFlagMesh(colorHex) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.018, 0.55, 6),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc })
    );
    pole.position.y = 0.275;
    const cloth = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.26, 3),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.45,
      })
    );
    cloth.rotation.z = -Math.PI / 2;
    cloth.position.set(0.12, 0.44, 0);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.2, 20),
      new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    g.add(pole, cloth, ring);
    return g;
  }

  // =========================================================================
  // MINIJUEGO 1: ROBANDO LA CAZA (MODO BATALLA VS BOTS EN PARQUE EL BOSQUE)
  // =========================================================================
  function startRobandoLaCaza() {
    stopMinigame(true);
    activeMode = "caza";
    clearGameObjects();

    // Strategic opposite corners INSIDE Parque El Bosque
    const blueBase = findNearestWalkable(-4.4, 0.85, 2.5);
    const redBase = findNearestWalkable(-0.75, -3.75, 2.5);

    // Move player to Blue strategic corner & enable battle fog (only circle around player revealed!)
    onPlayerTeleport(blueBase.x, blueBase.z);
    onCameraZoomOverride(0.32);
    onEnterBattleFog(blueBase.x, blueBase.z);

    // Base zone rings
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

    const blueBaseLabel = makeFloatingLabel("🔵 Base Azul (Tu Esquina)", "is-self");
    const redBaseLabel = makeFloatingLabel("🔴 Base Roja (Bots)");

    // Enemy hides Red Flag in a strategic spot near their half of Parque El Bosque
    const redFlagSpots = [
      { x: -1.1, z: -3.2 },
      { x: -2.4, z: -3.8 },
      { x: -0.9, z: -2.0 },
      { x: -3.4, z: -3.4 },
    ];
    const pickedSpot = redFlagSpots[Math.floor(Math.random() * redFlagSpots.length)];
    const redFlagPos = findNearestWalkable(pickedSpot.x, pickedSpot.z, 2.0);
    const redFlagMesh = createFlagMesh(0xef4444);
    redFlagMesh.position.copy(redFlagPos);
    redFlagMesh.visible = false; // Revealed when player gets close!
    gameGroup.add(redFlagMesh);

    const blueFlagMesh = createFlagMesh(0x3b82f6);
    blueFlagMesh.visible = false;
    gameGroup.add(blueFlagMesh);

    // Spawn 2 Red Team Bots patrolling & hunting inside Parque El Bosque
    const bots = [0, 1].map((idx) => {
      const start = findNearestWalkable(redBase.x - idx * 0.6, redBase.z + 0.45, 2.5);
      const mesh = createScoutAvatar(0xef4444, false);
      mesh.position.copy(start);
      gameGroup.add(mesh);
      const label = makeFloatingLabel(`🤖 Bot Rojo ${idx + 1}`);
      return {
        id: idx,
        mesh,
        label,
        pos: start.clone(),
        target: findNearestWalkable(-2.2 + (idx === 0 ? 0.8 : -0.8), -1.5, 2.5),
        stunTimer: 0,
        duelCooldown: 0,
      };
    });

    caza = {
      phase: "hide", // "hide" | "hunt" | "duel" | "ended"
      hideTimer: 12,
      blueBase,
      redBase,
      blueBaseLabel,
      redBaseLabel,
      blueFlagPos: blueBase.clone(),
      blueFlagMesh,
      redFlagPos,
      redFlagMesh,
      redFlagFound: false,
      playerCarryingRedFlag: false,
      duelsWon: 0,
      duelsLost: 0,
      bots,
      activeDuelBot: null,
    };

    bannerEl.classList.remove("hidden");
    bannerTitleEl.textContent = "🚩 Robando la Caza — Parque El Bosque (vs Bots)";
    updateCazaHUD();
    showMapToast("🚩 Fase 1: Camina a un punto de Parque El Bosque y pulsa 'Esconder Banderín' (12s)", 3800);
  }

  function hideBlueFlagNow(playerPos) {
    if (!caza || caza.phase !== "hide") return;
    caza.blueFlagPos.copy(playerPos);
    caza.blueFlagMesh.position.copy(playerPos);
    caza.blueFlagMesh.visible = true;
    caza.phase = "hunt";
    updateCazaHUD();
    showMapToast("🔍 ¡Banderín escondido! Explora la niebla blanca y roba el Banderín Rojo", 3500);
  }

  function updateCazaHUD() {
    if (!caza) return;
    if (caza.phase === "hide") {
      bannerStatusEl.textContent = `Esconde tu Banderín Azul en tu zona (${Math.ceil(caza.hideTimer)}s)`;
      bannerScoreEl.textContent = "Fase: Esconder 🚩";
      bannerActionsEl.innerHTML = `<button id="mg-hide-flag-btn" class="btn-primary" style="width:auto;padding:5px 11px;">🚩 Esconder Banderín Aquí</button>`;
      const btn = document.getElementById("mg-hide-flag-btn");
      if (btn) btn.addEventListener("click", () => hideBlueFlagNow(ctx.getPlayerPos()));
    } else if (caza.phase === "hunt") {
      const pPos = ctx.getPlayerPos();
      const distRed = Math.hypot(pPos.x - caza.redFlagPos.x, pPos.z - caza.redFlagPos.z);
      const radar = caza.playerCarryingRedFlag
        ? "🏃 ¡Llevas el Banderín Rojo! Vuelve a tu Base Azul"
        : distRed < 1.3
        ? "🔥 ¡MUY CALIENTE! Banderín Rojo muy cerca"
        : distRed < 2.8
        ? "🌤️ Tibio — te acercas al Banderín Rojo"
        : "❄️ Frío — explora la niebla hacia el norte/este del parque";
      bannerStatusEl.textContent = radar;
      bannerScoreEl.textContent = `Duelos: ${caza.duelsWon}G / ${caza.duelsLost}P`;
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
      if (caza.playerCarryingRedFlag) {
        caza.playerCarryingRedFlag = false;
        caza.redFlagMesh.position.copy(caza.redFlagPos);
        caza.redFlagMesh.visible = true;
      }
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

  // Wire RPS Duel Buttons
  document.querySelectorAll("[data-rps]").forEach((btn) => {
    btn.addEventListener("click", () => resolveRpsDuel(btn.dataset.rps));
  });

  // =========================================================================
  // MINIJUEGO 2: ARGOLLA INDIA (3v3 VS BOTS EN EL MINI PLANCHÉ DE PARQUE EL BOSQUE)
  // =========================================================================
  function startArgollaIndia() {
    stopMinigame(true);
    activeMode = "argolla";
    clearGameObjects();

    const cx = MINI_PLANCHE.x;
    const cz = MINI_PLANCHE.z;
    const baseY = getWalkableGroundY(cx, cz) + 0.03;

    // Place player on the Blue side of the Mini Planché & focus camera closely
    onPlayerTeleport(cx - 0.22, cz);
    onCameraZoomOverride(0.19);

    // Build Left (Blue) and Right (Red) Bordoneros with tall Scout staves (bordones)
    function createBordonero(x, z, colorHex, title) {
      const m = createScoutAvatar(colorHex, false);
      m.position.set(x, baseY, z);
      const staff = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.016, 0.56, 8),
        new THREE.MeshStandardMaterial({ color: 0x92400e })
      );
      staff.position.set(0.08, 0.28, 0);
      const topTarget = new THREE.Mesh(
        new THREE.TorusGeometry(0.055, 0.012, 8, 16),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      topTarget.position.set(0.08, 0.54, 0);
      const grp = new THREE.Group();
      grp.position.set(x, baseY, z);
      m.position.set(0, 0, 0);
      grp.add(m, staff, topTarget);
      gameGroup.add(grp);
      const label = makeFloatingLabel(title);
      return { grp, pos: new THREE.Vector3(x, baseY, z), label };
    }

    const blueBordonero = createBordonero(cx - MINI_PLANCHE.w * 0.45, cz, 0x3b82f6, "🔵 Bordonero Azul");
    const redBordonero = createBordonero(cx + MINI_PLANCHE.w * 0.45, cz, 0xef4444, "🔴 Bordonero Rojo");

    // 2 Blue Ally Bots + 2 Red Opponent Bots playing inside the Mini Planché
    function makeCourtBot(x, z, team, name) {
      const mesh = createScoutAvatar(team === "blue" ? 0x38bdf8 : 0xef4444, false);
      mesh.position.set(x, baseY, z);
      gameGroup.add(mesh);
      const label = makeFloatingLabel(name);
      return {
        team,
        name,
        mesh,
        label,
        pos: new THREE.Vector3(x, baseY, z),
        home: new THREE.Vector3(x, baseY, z),
        phase: Math.random() * 6,
      };
    }

    const allies = [
      makeCourtBot(cx - 0.1, cz - 0.22, "blue", "🔵 Aliado 1"),
      makeCourtBot(cx + 0.12, cz + 0.2, "blue", "🔵 Aliado 2"),
    ];
    const enemies = [
      makeCourtBot(cx + 0.15, cz - 0.18, "red", "🔴 Rival 1"),
      makeCourtBot(cx + 0.25, cz + 0.15, "red", "🔴 Rival 2"),
    ];

    // Golden 3D Argolla India ring!
    const ringMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.065, 0.018, 10, 20),
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xd97706,
        emissiveIntensity: 0.7,
      })
    );
    ringMesh.rotation.x = Math.PI / 2;
    gameGroup.add(ringMesh);

    argolla = {
      cx,
      cz,
      baseY,
      blueScore: 0,
      redScore: 0,
      winScore: 3,
      holder: "player", // "player" | "ally0" | "ally1" | "enemy0" | "enemy1"
      passesChain: 0, // Must reach 3 consecutive passes before shooting at the Red Bordonero!
      stepsDist: 0,
      maxStepDist: 0.42, // Equivalent to 3 steps on the Mini Planché
      lastPlayerPos: new THREE.Vector3(cx - 0.22, baseY, cz),
      botHoldTimer: 0,
      blueBordonero,
      redBordonero,
      allies,
      enemies,
      ringMesh,
    };

    bannerEl.classList.remove("hidden");
    bannerTitleEl.textContent = "⭕ Argolla India — Mini Planché (vs Bots)";
    updateArgollaHUD();
    showMapToast("⭕ Reglas: Máx. 3 pasos con la argolla • Encadena 3 pases seguidos para encestar en el Bordón Rojo", 4200);
  }

  function updateArgollaHUD() {
    if (!argolla) return;
    const stepsUsed = Math.min(3, Math.floor((argolla.stepsDist / argolla.maxStepDist) * 3));
    const canShoot = argolla.holder === "player" && argolla.passesChain >= 3;
    const holderText =
      argolla.holder === "player"
        ? `¡Tienes la Argolla! Pasos: ${stepsUsed}/3 • Pases seguidos: ${argolla.passesChain}/3`
        : argolla.holder.startsWith("ally")
        ? `Compañero Azul tiene la argolla (Pases: ${argolla.passesChain}/3)...`
        : `⚠️ Equipo Rojo tiene la argolla — acércate y pulsa Interceptar`;

    bannerStatusEl.textContent = holderText;
    bannerScoreEl.textContent = `🔵 ${argolla.blueScore} - ${argolla.redScore} 🔴`;

    if (argolla.holder === "player") {
      bannerActionsEl.innerHTML = `
        <button id="mg-pass-btn" class="btn-mini" style="background:#0284c7;border-color:#38bdf8;">🤝 Pasar (Espacio)</button>
        <button id="mg-shoot-btn" class="btn-primary" style="width:auto;padding:5px 10px;" ${
          canShoot ? "" : "disabled"
        }>🎯 Encestar en Bordón (${argolla.passesChain}/3)</button>
      `;
      document.getElementById("mg-pass-btn")?.addEventListener("click", argollaPlayerPass);
      document.getElementById("mg-shoot-btn")?.addEventListener("click", argollaPlayerShoot);
    } else if (argolla.holder.startsWith("enemy")) {
      bannerActionsEl.innerHTML = `<button id="mg-steal-btn" class="btn-primary" style="width:auto;padding:5px 10px;">⚡ Interceptar (Espacio)</button>`;
      document.getElementById("mg-steal-btn")?.addEventListener("click", argollaPlayerSteal);
    } else {
      bannerActionsEl.innerHTML = `<span style="font-size:11px;color:#93c5fd;">Pidiendo pase...</span>`;
    }
  }

  function argollaPlayerPass() {
    if (!argolla || argolla.holder !== "player") return;
    const targetIdx = Math.random() > 0.5 ? 0 : 1;
    argolla.holder = `ally${targetIdx}`;
    argolla.passesChain = Math.min(3, argolla.passesChain + 1);
    argolla.stepsDist = 0;
    argolla.botHoldTimer = 1.15;
    showMapToast(`🤝 ¡Buen pase! Pases seguidos: ${argolla.passesChain}/3`, 1600);
    updateArgollaHUD();
  }

  function argollaPlayerShoot() {
    if (!argolla || argolla.holder !== "player" || argolla.passesChain < 3) return;
    argolla.blueScore++;
    argolla.passesChain = 0;
    argolla.stepsDist = 0;
    showMapToast(`🎯 ¡ARGOLLA ENCESTADA EN EL BORDÓN! (🔵 ${argolla.blueScore} - ${argolla.redScore} 🔴)`, 2800);

    if (argolla.blueScore >= argolla.winScore) {
      onAwardReward(180, 40, "⭕", "Victoria en Argolla India (vs Bots)", "Ganaste el partido de Argolla India en el Mini Planché de Parque El Bosque.");
      setTimeout(() => stopMinigame(false), 1800);
      return;
    }

    argolla.holder = "enemy0";
    argolla.botHoldTimer = 1.6;
    updateArgollaHUD();
  }

  function argollaPlayerSteal() {
    if (!argolla || !argolla.holder.startsWith("enemy")) return;
    argolla.holder = "player";
    argolla.passesChain = 0;
    argolla.stepsDist = 0;
    argolla.lastPlayerPos.copy(ctx.getPlayerPos());
    showMapToast("⚡ ¡Interceptaste la argolla! Haz 3 pases seguidos para encestar", 2000);
    updateArgollaHUD();
  }

  // Keyboard shortcuts for Argolla India
  window.addEventListener("keydown", (e) => {
    if (activeMode !== "argolla") return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    if (e.code === "Space") {
      e.preventDefault();
      if (argolla.holder === "player") argollaPlayerPass();
      else if (argolla.holder.startsWith("enemy")) argollaPlayerSteal();
    } else if (e.key.toLowerCase() === "f") {
      argollaPlayerShoot();
    }
  });

  // =========================================================================
  // MINIJUEGO 3 (FASE 4): JUEGO DE KIM & DUELO DE NUDOS CONTRARRELOJ
  // =========================================================================
  const KIM_ITEMS = [
    { id: "brujula", icon: "🧭", name: "Brújula" },
    { id: "cuerda", icon: "🪢", name: "Cuerda" },
    { id: "linterna", icon: "🔦", name: "Linterna" },
    { id: "botiquin", icon: "🩹", name: "Botiquín" },
    { id: "fosforos", icon: "🔥", name: "Fósforos" },
    { id: "mapa", icon: "🗺️", name: "Mapa" },
    { id: "panoleta", icon: "⚜️", name: "Pañoleta" },
    { id: "cantimplora", icon: "🥤", name: "Cantimplora" },
    { id: "tienda", icon: "⛺", name: "Tienda" },
    { id: "silbato", icon: "📯", name: "Silbato" },
  ];

  const KNOT_QUESTIONS = [
    {
      q: "Necesitas una gaza fija que NO se corra para rescate o amarrar una carga segura:",
      options: ["As de Guía", "Nudo Corredizo", "Nudo Simple"],
      correct: 0,
    },
    {
      q: "Vas a iniciar un amarre cuadrado fijando la cuerda a un bordón o tronco:",
      options: ["Nudo Cuadrado", "Ballestrinque", "Margarita"],
      correct: 1,
    },
    {
      q: "Quieres unir dos cuerdas del MISMO grosor para cerrar un vendaje o paquete:",
      options: ["Vuelta de Escota", "As de Guía", "Nudo Cuadrado"],
      correct: 2,
    },
  ];

  function startKimAndKnots() {
    const shuffled = [...KIM_ITEMS].sort(() => Math.random() - 0.5);
    const targetItems = shuffled.slice(0, 5);
    const targetIds = new Set(targetItems.map((i) => i.id));

    chIconEl.textContent = "👁️";
    chTitleEl.textContent = "Juego de Kim y Duelo de Nudos";
    chSubtitleEl.textContent = "Ronda 1: ¡Memoriza estos 5 objetos Guías y Scouts en 6 segundos!";
    challengeModal.classList.remove("hidden");

    let countdown = 6;
    chBodyEl.innerHTML = `
      <div class="kim-tray">
        ${targetItems.map((i) => `<div class="kim-chip"><span>${i.icon}</span><small>${i.name}</small></div>`).join("")}
      </div>
      <p id="kim-timer" class="duel-rules" style="margin-top:10px;">Tapando bandeja en <strong>${countdown}s</strong>...</p>
    `;

    const timerInterval = setInterval(() => {
      countdown--;
      const tEl = document.getElementById("kim-timer");
      if (tEl) tEl.innerHTML = `Tapando bandeja en <strong>${countdown}s</strong>...`;
      if (countdown <= 0) {
        clearInterval(timerInterval);
        renderKimRecallPhase(targetIds);
      }
    }, 1000);
  }

  function renderKimRecallPhase(targetIds) {
    chSubtitleEl.textContent = "Ronda 1: Selecciona los 5 objetos que estaban en la bandeja";
    const selected = new Set();
    chBodyEl.innerHTML = `
      <div class="kim-grid">
        ${KIM_ITEMS.map(
          (i) => `<button class="kim-pick-btn" data-kim="${i.id}"><span>${i.icon}</span><small>${i.name}</small></button>`
        ).join("")}
      </div>
      <button id="kim-check-btn" class="btn-primary" style="margin-top:12px;">Verificar Memoria y Pasar a Nudos</button>
    `;

    chBodyEl.querySelectorAll("[data-kim]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.kim;
        if (selected.has(id)) selected.delete(id);
        else if (selected.size < 5) selected.add(id);
        btn.classList.toggle("selected", selected.has(id));
      });
    });

    document.getElementById("kim-check-btn")?.addEventListener("click", () => {
      let kimHits = 0;
      selected.forEach((id) => {
        if (targetIds.has(id)) kimHits++;
      });
      renderKnotsQuizPhase(kimHits, 0, 0);
    });
  }

  function renderKnotsQuizPhase(kimHits, qIdx, knotHits) {
    if (qIdx >= KNOT_QUESTIONS.length) {
      const totalScore = kimHits + knotHits;
      const xp = 90 + totalScore * 15;
      chIconEl.textContent = "🏅";
      chSubtitleEl.textContent = "¡Reto Completado!";
      chBodyEl.innerHTML = `
        <div class="ev-mode-banner is-media">
          <strong>Resultado Final:</strong><br/>
          👁️ Juego de Kim: <strong>${kimHits} / 5</strong> aciertos<br/>
          🪢 Duelo de Nudos: <strong>${knotHits} / ${KNOT_QUESTIONS.length}</strong> aciertos<br/>
          🎉 Recompensa: <strong>+${xp} XP</strong> y +30 pts Comunidad
        </div>
        <button id="kim-finish-btn" class="btn-primary">Guardar en Bitácora y Cerrar</button>
      `;
      document.getElementById("kim-finish-btn")?.addEventListener("click", () => {
        challengeModal.classList.add("hidden");
        onAwardReward(
          xp,
          30,
          "🪢",
          "Juego de Kim y Duelo de Nudos",
          `Lograste ${kimHits}/5 en Juego de Kim y ${knotHits}/${KNOT_QUESTIONS.length} en Duelo de Nudos.`
        );
      });
      return;
    }

    const item = KNOT_QUESTIONS[qIdx];
    chIconEl.textContent = "🪢";
    chSubtitleEl.textContent = `Ronda 2 — Duelo de Nudos (${qIdx + 1}/${KNOT_QUESTIONS.length})`;
    chBodyEl.innerHTML = `
      <p class="mission-desc">${item.q}</p>
      <div class="mission-list-stack">
        ${item.options
          .map((opt, idx) => `<button class="btn-mini quiz-opt-btn" data-opt="${idx}">${opt}</button>`)
          .join("")}
      </div>
    `;
    chBodyEl.querySelectorAll("[data-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const picked = Number(btn.dataset.opt);
        const ok = picked === item.correct;
        showMapToast(ok ? "✅ ¡Nudo correcto!" : `❌ Era: ${item.options[item.correct]}`, 1600);
        renderKnotsQuizPhase(kimHits, qIdx + 1, knotHits + (ok ? 1 : 0));
      });
    });
  }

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
    activeMode = "rally";
    clearGameObjects();

    const beacons = RALLY_STATIONS.map((st, idx) => {
      const p = findNearestWalkable(st.pos.x, st.pos.z, 2.5);
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          emissive: 0xd97706,
          emissiveIntensity: 0.8,
        })
      );
      crystal.position.set(p.x, p.y + 0.25, p.z);
      gameGroup.add(crystal);

      const el = document.createElement("button");
      el.className = "event-marker";
      el.style.borderColor = "#facc15";
      el.innerHTML = `<span>📡</span><span>Baliza ${idx + 1}</span>`;
      el.addEventListener("click", () => {
        ctx.walkPlayerTo(p.x, p.z, true);
        if (rally && idx === rally.currentIdx) openRallyStationModal(idx);
        else showMapToast(`📡 Primero descifra la Baliza ${rally.currentIdx + 1}`, 1800);
      });
      markersLayer.appendChild(el);
      activeLabels.push(el);

      return { st, pos: p, crystal, el };
    });

    rally = { currentIdx: 0, beacons };
    bannerEl.classList.remove("hidden");
    bannerTitleEl.textContent = "📡 Rally de Claves y Pistas Guías y Scouts (El Bosque)";
    updateRallyHUD();
    showMapToast("📡 Camina hasta la Baliza 1 dorada (o haz clic en ella) para descifrar la primera clave", 3500);
  }

  function updateRallyHUD() {
    if (!rally) return;
    const cur = rally.beacons[rally.currentIdx];
    bannerStatusEl.textContent = cur
      ? `Objetivo: ${cur.st.title} — camina a la baliza dorada`
      : "¡Rally Completado!";
    bannerScoreEl.textContent = `Balizas: ${rally.currentIdx} / ${rally.beacons.length}`;
    bannerActionsEl.innerHTML = cur
      ? `<button id="mg-open-baliza-btn" class="btn-primary" style="width:auto;padding:5px 10px;">📡 Descifrar Baliza ${rally.currentIdx + 1}</button>`
      : "";
    document.getElementById("mg-open-baliza-btn")?.addEventListener("click", () => {
      ctx.walkPlayerTo(cur.pos.x, cur.pos.z, true);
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
          rally.beacons[idx].el.classList.add("done");
          rally.beacons[idx].el.innerHTML = `<span>✅</span><span>Baliza ${idx + 1}</span>`;
          rally.beacons[idx].crystal.material.color.setHex(0x22c55e);
          rally.currentIdx++;
          if (rally.currentIdx >= rally.beacons.length) {
            onAwardReward(
              200,
              45,
              "📡",
              "Rally de Claves y Pistas Guías y Scouts",
              "Descifraste Clave Murciélago, Código Morse y Pistas Naturales en Parque El Bosque."
            );
            setTimeout(() => stopMinigame(false), 1400);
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

  // =========================================================================
  // MINIJUEGO 5 (FASE 5): ROBAR EL PAÑUELO / PAÑOLETA 3D (VS BOT EN MINI PLANCHÉ)
  // =========================================================================
  function startRobarElPanuelo() {
    stopMinigame(true);
    activeMode = "panuelo";
    clearGameObjects();

    const cx = MINI_PLANCHE.x;
    const cz = MINI_PLANCHE.z;
    const baseY = getWalkableGroundY(cx, cz) + 0.03;
    const blueLineX = cx - MINI_PLANCHE.w * 0.44;
    const redLineX = cx + MINI_PLANCHE.w * 0.44;

    // Leader/Referee standing in the center holding the Golden Neckerchief!
    const leaderMesh = createScoutAvatar(0xf59e0b, false);
    leaderMesh.position.set(cx, baseY, cz - 0.28);
    gameGroup.add(leaderMesh);
    const leaderLabel = makeFloatingLabel("⚜️ Dirigente (Centro)");

    // Golden 3D Neckerchief (Pañoleta) floating in the middle of the court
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

    // Opponent Red Bot starting on the opposite Red baseline
    const botMesh = createScoutAvatar(0xef4444, false);
    botMesh.position.set(redLineX, baseY, cz);
    gameGroup.add(botMesh);
    const botLabel = makeFloatingLabel("🔴 Bot Rival");

    // Start player on Blue baseline
    onPlayerTeleport(blueLineX, cz);
    onCameraZoomOverride(0.19);

    panuelo = {
      cx,
      cz,
      baseY,
      blueLineX,
      redLineX,
      blueScore: 0,
      redScore: 0,
      winScore: 3,
      phase: "countdown", // "countdown" | "run" | "resetting"
      countdown: 2.6,
      holder: null, // null | "player" | "bot"
      botPos: new THREE.Vector3(redLineX, baseY, cz),
      botMesh,
      botLabel,
      leaderMesh,
      leaderLabel,
      clothMesh,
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
          ctx.walkPlayerTo(panuelo.blueLineX - 0.05, panuelo.cz, true);
        });
      } else if (panuelo.holder === "bot") {
        bannerStatusEl.textContent = "⚡ ¡El Bot Rojo la agarró! TÓCALO antes de que cruce su línea Roja";
        bannerActionsEl.innerHTML = `<button id="mg-chase-bot-btn" class="btn-primary" style="width:auto;padding:5px 10px;">⚡ Perseguir Bot</button>`;
        document.getElementById("mg-chase-bot-btn")?.addEventListener("click", () => {
          ctx.walkPlayerTo(panuelo.botPos.x, panuelo.botPos.z, true);
        });
      } else {
        bannerStatusEl.textContent = "🏃 ¡YA! Corre al centro por la Pañoleta Dorada";
        bannerActionsEl.innerHTML = `<button id="mg-grab-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🏳️ Correr al Centro</button>`;
        document.getElementById("mg-grab-btn")?.addEventListener("click", () => {
          ctx.walkPlayerTo(panuelo.cx, panuelo.cz, true);
        });
      }
    }
  }

  // =========================================================================
  // EXIT / CLEANUP
  // =========================================================================
  function stopMinigame(silent = false) {
    if (!activeMode) return;
    const prev = activeMode;
    activeMode = null;
    caza = null;
    argolla = null;
    rally = null;
    panuelo = null;
    clearGameObjects();
    bannerEl.classList.add("hidden");
    duelModal.classList.add("hidden");
    challengeModal.classList.add("hidden");
    if (prev === "caza") onExitBattleFog();
    onCameraZoomOverride(0.27);
    if (!silent) showMapToast("🏕️ Regresaste al Modo Exploración de Parque El Bosque", 2200);
  }

  if (exitBtn) exitBtn.addEventListener("click", () => stopMinigame(false));

  // =========================================================================
  // FRAME UPDATE
  // =========================================================================
  function update(dt, elapsed, playerPos) {
    if (activeMode === "caza" && caza) {
      // Project base labels
      projectToScreen(caza.blueBase, caza.blueBaseLabel, 0.25);
      projectToScreen(caza.redBase, caza.redBaseLabel, 0.25);

      // Reveal battle fog circle around player continuously
      onRevealBattleFog(playerPos.x, playerPos.z);

      if (caza.phase === "hide") {
        caza.hideTimer -= dt;
        if (caza.hideTimer <= 0) {
          hideBlueFlagNow(playerPos);
        } else {
          bannerStatusEl.textContent = `Esconde tu Banderín Azul en tu zona (${Math.ceil(caza.hideTimer)}s)`;
        }
      } else if (caza.phase === "hunt") {
        // Reveal Red Flag when player gets within 1.45 units
        const dRed = Math.hypot(playerPos.x - caza.redFlagPos.x, playerPos.z - caza.redFlagPos.z);
        if (!caza.redFlagFound && dRed < 1.45) {
          caza.redFlagFound = true;
          caza.redFlagMesh.visible = true;
          showMapToast("🚩 ¡Encontraste el Banderín Rojo! Acércate para capturarlo", 2500);
        }

        // Pick up Red Flag
        if (!caza.playerCarryingRedFlag && dRed < 0.42) {
          caza.playerCarryingRedFlag = true;
          showMapToast("🏃 ¡Capturaste el Banderín Rojo! Corre de vuelta a tu Base Azul", 3200);
          updateCazaHUD();
        }

        // Carry Red Flag visually above player
        if (caza.playerCarryingRedFlag) {
          caza.redFlagMesh.position.set(playerPos.x, playerPos.y + 0.14, playerPos.z);
          caza.redFlagMesh.visible = true;
          const dHome = Math.hypot(playerPos.x - caza.blueBase.x, playerPos.z - caza.blueBase.z);
          if (dHome < 0.55) {
            caza.phase = "ended";
            onAwardReward(
              200,
              50,
              "🚩",
              "Victoria en Robando la Caza (vs Bots)",
              `Capturaste el Banderín Rojo en Parque El Bosque (Duelos ganados: ${caza.duelsWon}).`
            );
            setTimeout(() => stopMinigame(false), 1800);
            return;
          }
        }

        // Update Red Bots patrolling & chasing
        caza.bots.forEach((bot) => {
          if (bot.duelCooldown > 0) bot.duelCooldown -= dt;
          if (bot.stunTimer > 0) {
            bot.stunTimer -= dt;
            animateScoutAvatar(bot.mesh, false, false, dt, elapsed);
            projectToScreen(bot.pos, bot.label, 0.24);
            return;
          }

          const dToPlayer = Math.hypot(playerPos.x - bot.pos.x, playerPos.z - bot.pos.z);
          // Chase player if nearby, otherwise patrol Parque El Bosque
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
          // Only show enemy bot label when reasonably close (Fog of War suspense!)
          const visibleToPlayer = dToPlayer < 2.5;
          bot.mesh.visible = visibleToPlayer;
          if (visibleToPlayer) {
            projectToScreen(bot.pos, bot.label, 0.24);
          } else {
            bot.label.style.display = "none";
          }

          // Trigger 🔥 Fuego / 🪵 Madera / 💧 Agua duel on contact!
          if (dToPlayer < 0.35 && bot.duelCooldown <= 0) {
            triggerRpsDuel(bot);
          }
        });

        // Periodically refresh radar text
        if (Math.floor(elapsed * 3) !== Math.floor((elapsed - dt) * 3)) {
          updateCazaHUD();
        }
      }
    } else if (activeMode === "argolla" && argolla) {
      // Keep player inside/near Mini Planché and count steps while holding the ring!
      if (argolla.holder === "player") {
        const moved = Math.hypot(
          playerPos.x - argolla.lastPlayerPos.x,
          playerPos.z - argolla.lastPlayerPos.z
        );
        argolla.stepsDist += moved;
        argolla.lastPlayerPos.copy(playerPos);

        if (argolla.stepsDist > argolla.maxStepDist) {
          // Exceeded 3 steps -> turnover to Red Bot!
          argolla.holder = "enemy0";
          argolla.passesChain = 0;
          argolla.stepsDist = 0;
          argolla.botHoldTimer = 1.6;
          showMapToast("⚠️ ¡Más de 3 pasos con la argolla! Posesión para el Equipo Rojo", 2200);
          updateArgollaHUD();
        } else if (moved > 0.005) {
          updateArgollaHUD();
        }
      } else {
        argolla.lastPlayerPos.copy(playerPos);
        argolla.botHoldTimer -= dt;
        if (argolla.botHoldTimer <= 0) {
          if (argolla.holder.startsWith("ally")) {
            // Ally passes right back to player to build the 3-pass chain!
            argolla.holder = "player";
            argolla.passesChain = Math.min(3, argolla.passesChain + 1);
            argolla.stepsDist = 0;
            argolla.lastPlayerPos.copy(playerPos);
            showMapToast(
              argolla.passesChain >= 3
                ? "🎯 ¡3 pases seguidos! Ya puedes encestar en el Bordón Rojo (F)"
                : `🤝 Tu compañero te devolvió el pase (${argolla.passesChain}/3)`,
              2000
            );
            updateArgollaHUD();
          } else if (argolla.holder === "enemy0") {
            argolla.holder = "enemy1";
            argolla.botHoldTimer = 1.5;
            updateArgollaHUD();
          } else if (argolla.holder === "enemy1") {
            // Red team attempts shot (55% chance to score, else player intercepts!)
            if (Math.random() < 0.55) {
              argolla.redScore++;
              showMapToast(`🔴 El Equipo Rojo encestó en el Bordón Azul (🔵 ${argolla.blueScore} - ${argolla.redScore} 🔴)`, 2400);
              if (argolla.redScore >= argolla.winScore) {
                showMapToast("💪 ¡Buen partido! Ganaron los Bots Rojos — ¡inténtalo de nuevo!", 3000);
                setTimeout(() => stopMinigame(false), 1800);
                return;
              }
            } else {
              showMapToast("🛡️ ¡Tu Bordonero bloqueó el tiro rojo! Tu turno", 2000);
            }
            argolla.holder = "player";
            argolla.passesChain = 0;
            argolla.stepsDist = 0;
            argolla.lastPlayerPos.copy(playerPos);
            updateArgollaHUD();
          }
        }
      }

      // Gently animate allies & enemies moving around the Mini Planché
      [...argolla.allies, ...argolla.enemies].forEach((b) => {
        const nx = b.home.x + Math.cos(elapsed * 1.4 + b.phase) * 0.14;
        const nz = b.home.z + Math.sin(elapsed * 1.7 + b.phase) * 0.1;
        b.pos.set(nx, argolla.baseY, nz);
        b.mesh.position.copy(b.pos);
        animateScoutAvatar(b.mesh, true, false, dt, elapsed + b.phase);
        projectToScreen(b.pos, b.label, 0.22);
      });

      projectToScreen(argolla.blueBordonero.pos, argolla.blueBordonero.label, 0.34);
      projectToScreen(argolla.redBordonero.pos, argolla.redBordonero.label, 0.34);

      // Position golden Argolla ring above current holder
      let holderPos = playerPos;
      if (argolla.holder === "ally0") holderPos = argolla.allies[0].pos;
      else if (argolla.holder === "ally1") holderPos = argolla.allies[1].pos;
      else if (argolla.holder === "enemy0") holderPos = argolla.enemies[0].pos;
      else if (argolla.holder === "enemy1") holderPos = argolla.enemies[1].pos;

      argolla.ringMesh.position.set(holderPos.x, holderPos.y + 0.22 + Math.sin(elapsed * 6) * 0.02, holderPos.z);
      argolla.ringMesh.rotation.z = elapsed * 2.5;
    } else if (activeMode === "rally" && rally) {
      rally.beacons.forEach((b, idx) => {
        b.crystal.rotation.y = elapsed * 2.2 + idx;
        b.crystal.position.y = b.pos.y + 0.25 + Math.sin(elapsed * 3 + idx) * 0.04;
        projectToScreen(b.pos, b.el, 0.34);
      });
    } else if (activeMode === "panuelo" && panuelo) {
      projectToScreen(panuelo.leaderMesh.position, panuelo.leaderLabel, 0.28);
      projectToScreen(panuelo.botPos, panuelo.botLabel, 0.24);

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

        // Bot AI: sprint for center cloth, then sprint home OR chase player if player grabbed it
        let botTargetX = panuelo.cx;
        let botTargetZ = panuelo.cz;
        let botSpeed = 0.72;
        if (panuelo.holder === "bot") {
          botTargetX = panuelo.redLineX + 0.05;
          botTargetZ = panuelo.cz;
          botSpeed = 0.64;
        } else if (panuelo.holder === "player") {
          botTargetX = playerPos.x;
          botTargetZ = playerPos.z;
          botSpeed = 0.78;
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

        // Check pickup
        if (!panuelo.holder) {
          panuelo.clothMesh.rotation.y = elapsed * 4;
          if (dPlayerToCenter < 0.22) {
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
              setTimeout(() => stopMinigame(false), 1600);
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
              setTimeout(() => stopMinigame(false), 1600);
            } else {
              setTimeout(() => resetPanueloRound(), 1400);
            }
          }
        } else if (panuelo.holder === "bot") {
          panuelo.clothMesh.position.set(panuelo.botPos.x, panuelo.botPos.y + 0.22, panuelo.botPos.z);
          if (dPlayerToBot < 0.22) {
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
              setTimeout(() => stopMinigame(false), 1600);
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
              setTimeout(() => stopMinigame(false), 1600);
            } else {
              setTimeout(() => resetPanueloRound(), 1400);
            }
          }
        }
      }
    }
  }

  return {
    startRobandoLaCaza,
    startArgollaIndia,
    startKimAndKnots,
    startRallyDeClaves,
    startRobarElPanuelo,
    stopMinigame,
    update,
    isActive: () => activeMode !== null,
    getActiveMode: () => activeMode,
  };
}
