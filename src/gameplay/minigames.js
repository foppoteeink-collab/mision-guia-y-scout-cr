import * as THREE from "three";

// --- MINIJUEGOS SCOUT 3D VS BOTS ---
// 1) Robando la Caza (Modo Batalla en Parque El Bosque, niebla por equipo, banderín + duelo 🔥 Fuego / 🪵 Madera / 💧 Agua)
// 2) Argolla India (3v3 vs Bots en Planché Instanciado 14×8 aislado en (0,0,0), anillos de equipo, sprint/finta y tiro parabólico apuntado)

const RPS_RULES = {
  fuego: { beats: "madera", icon: "🔥", label: "Fuego" },
  madera: { beats: "agua", icon: "🪵", label: "Madera" },
  agua: { beats: "fuego", icon: "💧", label: "Agua" },
};

const ARGOLLA_COURT = {
  width: 14,
  depth: 8,
  halfW: 7,
  halfD: 4,
  endZoneX: 5.2,
  bordonX: 6.1,
  bordonCreaseR: 0.86,
  avatarScale: 0.45, // ~5× overworld AVATAR_SCALE for crisp readability on 14×8 court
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
    markersLayer,
    onEnterBattleFog,
    onExitBattleFog,
    onRevealBattleFog,
    onPlayerTeleport,
    onCameraZoomOverride,
    onAwardReward,
    enterMinigameArena,
    exitMinigameArena,
    setMarkersLayerVisible,
    setCameraMode,
    getPlayerGroup,
    getPlayerAvatarMesh,
    getCamera,
    getDomElement,
    getTimeOfDay,
    setMinigameSprinting,
  } = ctx;

  // Root 3D group for active minigame objects (tagged so arena isolation keeps it visible)
  const gameGroup = new THREE.Group();
  gameGroup.userData.isMinigameGroup = true;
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

  let activeMode = null; // null | "caza" | "argolla" | "rally" | "panuelo"
  let activeLabels = [];
  let pendingStopTimer = null;

  // --- MINIGAME STATES ---
  let caza = null;
  let argolla = null;
  let rally = null;
  let panuelo = null;

  // Live input state for Argolla India (Sprint/Finta + Aimed Parabolic Throw)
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

  // Persistent bottom-right circular touch controls container for right-thumb action gameplay
  let touchControlsEl = document.getElementById("mg-touch-controls");
  if (!touchControlsEl && typeof document !== "undefined") {
    touchControlsEl = document.createElement("div");
    touchControlsEl.id = "mg-touch-controls";
    touchControlsEl.className = "mg-touch-controls hidden";
    document.body.appendChild(touchControlsEl);
  }

  // Giant Pass Counter HUD + Floating Big Number Splash
  let passBigHudEl = document.getElementById("mg-pass-big-hud");
  if (!passBigHudEl && typeof document !== "undefined") {
    passBigHudEl = document.createElement("div");
    passBigHudEl.id = "mg-pass-big-hud";
    passBigHudEl.className = "mg-pass-big-hud hidden";
    document.body.appendChild(passBigHudEl);
  }

  let passSplashEl = document.getElementById("mg-pass-splash");
  let passSplashTimer = null;
  if (!passSplashEl && typeof document !== "undefined") {
    passSplashEl = document.createElement("div");
    passSplashEl.id = "mg-pass-splash";
    passSplashEl.className = "mg-pass-splash";
    document.body.appendChild(passSplashEl);
  }

  function triggerBigPassSplash(count) {
    if (!passSplashEl) return;
    const ready = count >= 3;
    passSplashEl.innerHTML = `
      <strong>${count}</strong>
      <span>${ready ? "🔥 ¡LISTO PARA ENCESTAR!" : count === 1 ? "🤝 ¡PASE!" : "🤝 ¡PASES!"}</span>
    `;
    passSplashEl.classList.add("show");
    if (passSplashTimer) clearTimeout(passSplashTimer);
    passSplashTimer = setTimeout(() => {
      passSplashEl.classList.remove("show");
    }, 850);

    const numEl = document.getElementById("mg-pass-big-num");
    if (numEl) {
      numEl.classList.remove("is-bump");
      void numEl.offsetWidth;
      numEl.classList.add("is-bump");
      setTimeout(() => numEl.classList.remove("is-bump"), 220);
    }
  }

  if (chCloseBtn) {
    chCloseBtn.addEventListener("click", () => {
      challengeModal.classList.add("hidden");
      if (rally) {
        rally.reopenCooldown = 2.0;
      }
    });
  }

  function scheduleStopMinigame(delayMs) {
    if (pendingStopTimer) clearTimeout(pendingStopTimer);
    pendingStopTimer = setTimeout(() => {
      pendingStopTimer = null;
      stopMinigame(false);
    }, delayMs);
  }

  function clearGameObjects() {
    while (gameGroup.children.length > 0) {
      const child = gameGroup.children[0];
      gameGroup.remove(child);
    }
    activeLabels.forEach((el) => el.remove());
    activeLabels = [];
  }

  function lockOpenMapMinigameCamera(bounds) {
    document.body.classList.add("in-minigame-arena");
    if (typeof setMarkersLayerVisible === "function") {
      setMarkersLayerVisible(false);
    } else if (markersLayer) {
      markersLayer.style.display = "none";
    }
    if (typeof setCameraMode === "function") {
      setCameraMode("minigame", bounds);
    }
    if (bounds && typeof bounds.zoom === "number") {
      onCameraZoomOverride(bounds.zoom);
    }
  }

  // Distinct team ring placed under feet for instant visual reading without floating text clutter
  function createTeamFootRing(colorHex, { isSelf = false, radius = 0.28 } = {}) {
    const grp = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.92, 24),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: isSelf ? 0.24 : 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    disc.rotation.x = -Math.PI / 2;

    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.78, radius, 28),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    outerRing.rotation.x = -Math.PI / 2;
    grp.add(disc, outerRing);

    if (isSelf) {
      const innerRing = new THREE.Mesh(
        new THREE.RingGeometry(radius * 0.5, radius * 0.64, 24),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      innerRing.rotation.x = -Math.PI / 2;
      innerRing.position.y = 0.002;
      grp.add(innerRing);
    }

    grp.position.y = 0.014;
    return grp;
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

    const blueBase = findNearestWalkable(-4.4, 0.85, 2.5);
    const redBase = findNearestWalkable(-0.75, -3.75, 2.5);

    onPlayerTeleport(blueBase.x, blueBase.z);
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
    onEnterBattleFog(blueBase.x, blueBase.z);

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
      blueBase,
      redBase,
      playerFootRing,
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

  document.querySelectorAll("[data-rps]").forEach((btn) => {
    btn.addEventListener("click", () => resolveRpsDuel(btn.dataset.rps));
  });

  // =========================================================================
  // MINIJUEGO 2: ARGOLLA INDIA (PLANCHÉ DEL PARQUE EL BOSQUE 14×8)
  // =========================================================================
  let cachedPlancheCourtTex = null;
  let cachedParkLawnTex = null;
  let cachedChainLinkTex = null;

  function getWeatheredPlancheTexture() {
    if (cachedPlancheCourtTex) return cachedPlancheCourtTex;
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 512;
    const g = c.getContext("2d");

    // Classic weathered Parque El Bosque concrete slab base
    g.fillStyle = "#6c7975";
    g.fillRect(0, 0, c.width, c.height);

    // Subtle concrete aggregate & sun-weathered patches
    for (let i = 0; i < 4200; i++) {
      const rx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const ry = (Math.sin(i * 78.233) * 29432.135) % 1;
      const x = Math.abs(rx) * c.width;
      const y = Math.abs(ry) * c.height;
      const sz = 1 + (i % 4);
      g.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.045)" : "rgba(30,41,38,0.055)";
      g.fillRect(x, y, sz, sz);
    }

    // Concrete expansion joint lines (classic neighborhood slabs)
    g.strokeStyle = "rgba(42, 52, 49, 0.28)";
    g.lineWidth = 2;
    for (let ix = 1; ix < 7; ix++) {
      const px = (ix / 7) * c.width;
      g.beginPath();
      g.moveTo(px, 0);
      g.lineTo(px, c.height);
      g.stroke();
    }
    for (let iz = 1; iz < 4; iz++) {
      const py = (iz / 4) * c.height;
      g.beginPath();
      g.moveTo(0, py);
      g.lineTo(c.width, py);
      g.stroke();
    }

    // Slightly weathered painted End Zones (left Blue [-7..-5.2], right Red [5.2..7])
    const ezPx = (1.8 / 14) * c.width;
    g.fillStyle = "rgba(45, 102, 172, 0.56)";
    g.fillRect(6, 6, ezPx - 6, c.height - 12);
    g.fillStyle = "rgba(182, 68, 62, 0.56)";
    g.fillRect(c.width - ezPx, 6, ezPx - 6, c.height - 12);

    // Subtle paint wear scuffs over end zones & center
    for (let i = 0; i < 900; i++) {
      const x = Math.abs((Math.sin(i * 45.17) * 19341.7) % 1) * c.width;
      const y = Math.abs((Math.sin(i * 91.31) * 61523.3) % 1) * c.height;
      g.fillStyle = "rgba(108, 121, 117, 0.16)";
      g.fillRect(x, y, 3 + (i % 6), 2 + (i % 4));
    }

    // Regulatory white lines (slightly warm weathered park paint)
    g.strokeStyle = "rgba(244, 246, 238, 0.86)";
    g.lineWidth = 5;
    g.strokeRect(5, 5, c.width - 10, c.height - 10);

    // Center line
    g.beginPath();
    g.moveTo(c.width * 0.5, 5);
    g.lineTo(c.width * 0.5, c.height - 5);
    g.stroke();

    // End-zone lines
    g.beginPath();
    g.moveTo(ezPx, 5);
    g.lineTo(ezPx, c.height - 5);
    g.moveTo(c.width - ezPx, 5);
    g.lineTo(c.width - ezPx, c.height - 5);
    g.stroke();

    // Center circle & Bordonero creases
    const pxPerUnitX = c.width / 14;
    const pxPerUnitZ = c.height / 8;
    g.save();
    g.translate(c.width * 0.5, c.height * 0.5);
    g.scale(pxPerUnitX, pxPerUnitZ);
    g.lineWidth = 0.075;
    g.beginPath();
    g.arc(0, 0, 1.15, 0, Math.PI * 2);
    g.stroke();
    g.restore();

    for (const side of [-1, 1]) {
      g.save();
      const bx = (0.5 + (side * ARGOLLA_COURT.bordonX) / 14) * c.width;
      g.translate(bx, c.height * 0.5);
      g.scale(pxPerUnitX, pxPerUnitZ);
      g.lineWidth = 0.075;
      g.strokeStyle = side < 0 ? "rgba(191, 219, 254, 0.88)" : "rgba(254, 202, 202, 0.88)";
      g.beginPath();
      g.arc(0, 0, ARGOLLA_COURT.bordonCreaseR, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    cachedPlancheCourtTex = tex;
    return tex;
  }

  function getParkLawnTexture() {
    if (cachedParkLawnTex) return cachedParkLawnTex;
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = "#4d8c45";
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1600; i++) {
      const x = Math.abs((Math.sin(i * 19.73) * 31847.9) % 1) * 256;
      const y = Math.abs((Math.sin(i * 63.11) * 57123.4) % 1) * 256;
      g.fillStyle = i % 2 === 0 ? "rgba(96, 165, 76, 0.22)" : "rgba(45, 98, 44, 0.2)";
      g.fillRect(x, y, 3 + (i % 5), 3 + (i % 5));
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10, 10);
    tex.needsUpdate = true;
    cachedParkLawnTex = tex;
    return tex;
  }

  function getChainLinkTexture() {
    if (cachedChainLinkTex) return cachedChainLinkTex;
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const g = c.getContext("2d");
    g.clearRect(0, 0, 64, 64);
    g.strokeStyle = "rgba(215, 226, 234, 0.58)";
    g.lineWidth = 2;
    for (let o = -64; o <= 64; o += 16) {
      g.beginPath();
      g.moveTo(o, 0);
      g.lineTo(o + 64, 64);
      g.stroke();
      g.beginPath();
      g.moveTo(o + 64, 0);
      g.lineTo(o, 64);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(16, 2);
    tex.needsUpdate = true;
    cachedChainLinkTex = tex;
    return tex;
  }

  function buildArgollaInstancedArena() {
    const arenaGroup = new THREE.Group();
    arenaGroup.position.set(0, 0, 0);

    const W = ARGOLLA_COURT.width; // 14
    const D = ARGOLLA_COURT.depth; // 8
    const HW = ARGOLLA_COURT.halfW; // 7
    const HD = ARGOLLA_COURT.halfD; // 4
    const dummy = new THREE.Object3D();

    // 1) Broad Parque El Bosque green lawn (~52×52 active park + 120×120 outer meadow so zero black void exists)
    const outerMeadow = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120),
      new THREE.MeshStandardMaterial({ color: 0x3f7b3a, roughness: 0.96, metalness: 0.0 })
    );
    outerMeadow.rotation.x = -Math.PI / 2;
    outerMeadow.position.y = -0.065;
    arenaGroup.add(outerMeadow);

    const parkLawn = new THREE.Mesh(
      new THREE.PlaneGeometry(52, 52),
      new THREE.MeshStandardMaterial({
        map: getParkLawnTexture(),
        roughness: 0.94,
        metalness: 0.0,
      })
    );
    parkLawn.rotation.x = -Math.PI / 2;
    parkLawn.position.y = -0.045;
    arenaGroup.add(parkLawn);

    // Soft green Parque El Bosque rolling hills ring on the distant perimeter
    const hillGeo = new THREE.SphereGeometry(7.5, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x3a7338, roughness: 0.95 });
    const hillCount = 14;
    const instancedHills = new THREE.InstancedMesh(hillGeo, hillMat, hillCount);
    for (let i = 0; i < hillCount; i++) {
      const ang = (i / hillCount) * Math.PI * 2;
      const rad = 36 + (i % 3) * 3.5;
      dummy.position.set(Math.cos(ang) * rad, -0.4, Math.sin(ang) * rad);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.set(1.6 + (i % 2) * 0.4, 0.36 + (i % 3) * 0.12, 1.1);
      dummy.updateMatrix();
      instancedHills.setMatrixAt(i, dummy.matrix);
    }
    instancedHills.instanceMatrix.needsUpdate = true;
    arenaGroup.add(instancedHills);

    // 2) Park walkways (senderos de parque de concreto/piedra clara)
    const pathDefs = [
      { x: 0, z: -(HD + 2.15), sx: 46, sz: 1.45 }, // North park promenade
      { x: 0, z: HD + 2.15, sx: 46, sz: 1.45 }, // South park promenade
      { x: -(HW + 2.4), z: 0, sx: 1.5, sz: 46 }, // West park walkway
      { x: HW + 2.4, z: 0, sx: 1.5, sz: 46 }, // East park walkway
    ];
    const pathUnitGeo = new THREE.PlaneGeometry(1, 1);
    pathUnitGeo.rotateX(-Math.PI / 2);
    const pathMat = new THREE.MeshStandardMaterial({ color: 0xc5beb0, roughness: 0.9 });
    const instancedPaths = new THREE.InstancedMesh(pathUnitGeo, pathMat, pathDefs.length);
    pathDefs.forEach((pd, i) => {
      dummy.position.set(pd.x, -0.032, pd.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(pd.sx, 1, pd.sz);
      dummy.updateMatrix();
      instancedPaths.setMatrixAt(i, dummy.matrix);
    });
    instancedPaths.instanceMatrix.needsUpdate = true;
    arenaGroup.add(instancedPaths);

    // 3) Concrete planché surround apron (also acts as raycast floor target)
    const apronMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(W + 3.4, D + 3.2),
      new THREE.MeshStandardMaterial({ color: 0x9aa29f, roughness: 0.88, metalness: 0.02 })
    );
    apronMesh.rotation.x = -Math.PI / 2;
    apronMesh.position.y = -0.02;
    arenaGroup.add(apronMesh);

    // 4) Main 14×8 Planché de El Bosque weathered concrete court slab (top surface at y = 0)
    const courtSideMat = new THREE.MeshStandardMaterial({ color: 0x7c8683, roughness: 0.88 });
    const courtTopMat = new THREE.MeshStandardMaterial({
      map: getWeatheredPlancheTexture(),
      roughness: 0.84,
      metalness: 0.02,
    });
    const courtSlab = new THREE.Mesh(
      new THREE.BoxGeometry(W, 0.06, D),
      [courtSideMat, courtSideMat, courtTopMat, courtSideMat, courtSideMat, courtSideMat]
    );
    courtSlab.position.y = -0.03;
    arenaGroup.add(courtSlab);

    // 5) Simple Park Chain-Link Perimeter Fence (malla perimetral sencilla de parque)
    const fenceX = HW + 0.36;
    const fenceZ = HD + 0.36;
    const fenceH = 1.25;
    const chainMat = new THREE.MeshBasicMaterial({
      map: getChainLinkTexture(),
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    // Full baseline chain-link backstops (behind Blue & Red Bordoneros) + corner sideline wings
    const meshPanels = [
      { x: -fenceX, z: 0, w: D + 0.72, h: fenceH, ry: Math.PI / 2 },
      { x: fenceX, z: 0, w: D + 0.72, h: fenceH, ry: Math.PI / 2 },
      { x: -HW + 1.1, z: -fenceZ, w: 2.9, h: 0.92, ry: 0 },
      { x: HW - 1.1, z: -fenceZ, w: 2.9, h: 0.92, ry: 0 },
      { x: -HW + 1.1, z: fenceZ, w: 2.9, h: 0.92, ry: 0 },
      { x: HW - 1.1, z: fenceZ, w: 2.9, h: 0.92, ry: 0 },
    ];
    meshPanels.forEach((mp) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(mp.w, mp.h), chainMat);
      p.position.set(mp.x, mp.h * 0.5, mp.z);
      p.rotation.y = mp.ry;
      arenaGroup.add(p);
    });

    // Galvanized steel fence posts & top horizontal pipe rails
    const postSpecs = [];
    for (let z = -fenceZ; z <= fenceZ + 0.01; z += 2.18) {
      postSpecs.push({ x: -fenceX, z, h: fenceH }, { x: fenceX, z, h: fenceH });
    }
    for (const sx of [-HW + 2.55, -HW + 1.1, HW - 1.1, HW - 2.55]) {
      postSpecs.push({ x: sx, z: -fenceZ, h: 0.92 }, { x: sx, z: fenceZ, h: 0.92 });
    }
    const galvMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.45 });
    const postGeo = new THREE.CylinderGeometry(0.042, 0.046, 1, 8);
    const instancedPosts = new THREE.InstancedMesh(postGeo, galvMat, postSpecs.length);
    postSpecs.forEach((ps, i) => {
      dummy.position.set(ps.x, ps.h * 0.5, ps.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, ps.h, 1);
      dummy.updateMatrix();
      instancedPosts.setMatrixAt(i, dummy.matrix);
    });
    instancedPosts.instanceMatrix.needsUpdate = true;
    arenaGroup.add(instancedPosts);

    const railGeo = new THREE.BoxGeometry(1, 0.05, 0.05);
    const instancedRails = new THREE.InstancedMesh(railGeo, galvMat, meshPanels.length);
    meshPanels.forEach((mp, i) => {
      dummy.position.set(mp.x, mp.h, mp.z);
      dummy.rotation.set(0, mp.ry, 0);
      dummy.scale.set(mp.w, 1, 1);
      dummy.updateMatrix();
      instancedRails.setMatrixAt(i, dummy.matrix);
    });
    instancedRails.instanceMatrix.needsUpdate = true;
    arenaGroup.add(instancedRails);

    // Low concrete park curb along entire court apron edge
    const curbMat = new THREE.MeshStandardMaterial({ color: 0xb4bcb8, roughness: 0.85 });
    const curbDefs = [
      { x: 0, z: -(HD + 0.14), sx: W + 0.36, sy: 0.1, sz: 0.12 },
      { x: 0, z: HD + 0.14, sx: W + 0.36, sy: 0.1, sz: 0.12 },
      { x: -(HW + 0.14), z: 0, sx: 0.12, sy: 0.1, sz: D + 0.28 },
      { x: HW + 0.14, z: 0, sx: 0.12, sy: 0.1, sz: D + 0.28 },
    ];
    const instancedCurbs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), curbMat, curbDefs.length);
    curbDefs.forEach((cd, i) => {
      dummy.position.set(cd.x, cd.sy * 0.5, cd.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(cd.sx, cd.sy, cd.sz);
      dummy.updateMatrix();
      instancedCurbs.setMatrixAt(i, dummy.matrix);
    });
    instancedCurbs.instanceMatrix.needsUpdate = true;
    arenaGroup.add(instancedCurbs);

    // 6) Classic Wood & Concrete Park Benches (bancas de madera y concreto de El Bosque)
    const benchSpecs = [
      { x: -2.4, z: -(HD + 0.95) },
      { x: 2.4, z: -(HD + 0.95) },
      { x: -2.4, z: HD + 0.95 },
      { x: 2.4, z: HD + 0.95 },
    ];
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.78 });
    const concreteBenchMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.88 });
    const instancedSeats = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.08, 0.48), woodMat, benchSpecs.length);
    const instancedBacks = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.26, 0.07), woodMat, benchSpecs.length);
    const instancedLegs = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.18, 0.38, 0.46),
      concreteBenchMat,
      benchSpecs.length * 2
    );

    benchSpecs.forEach((b, idx) => {
      dummy.position.set(b.x, 0.38, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      instancedSeats.setMatrixAt(idx, dummy.matrix);

      const backZ = b.z < 0 ? b.z - 0.21 : b.z + 0.21;
      dummy.position.set(b.x, 0.62, backZ);
      dummy.updateMatrix();
      instancedBacks.setMatrixAt(idx, dummy.matrix);

      [-0.95, 0.95].forEach((ox, lIdx) => {
        dummy.position.set(b.x + ox, 0.19, b.z);
        dummy.updateMatrix();
        instancedLegs.setMatrixAt(idx * 2 + lIdx, dummy.matrix);
      });
    });
    instancedSeats.instanceMatrix.needsUpdate = true;
    instancedBacks.instanceMatrix.needsUpdate = true;
    instancedLegs.instanceMatrix.needsUpdate = true;
    arenaGroup.add(instancedSeats, instancedBacks, instancedLegs);

    // 7) Stylized Parque El Bosque Perimeter Trees & Bushes (outside paths, ~45×45 park frame)
    const treeSpots = [
      { x: -12.5, z: -8.8, s: 1.15 },
      { x: -7.5, z: -9.6, s: 0.95 },
      { x: -2.2, z: -10.4, s: 1.25 },
      { x: 3.4, z: -10.1, s: 1.05 },
      { x: 8.6, z: -9.4, s: 1.18 },
      { x: 13.2, z: -8.5, s: 1.0 },
      { x: -13.4, z: -3.6, s: 1.2 },
      { x: -13.8, z: 2.8, s: 1.05 },
      { x: 13.6, z: -3.2, s: 1.1 },
      { x: 14.0, z: 3.1, s: 1.22 },
      { x: -12.2, z: 8.8, s: 1.1 },
      { x: -6.8, z: 9.8, s: 0.92 },
      { x: 6.8, z: 9.8, s: 0.96 },
      { x: 12.4, z: 8.7, s: 1.15 },
      { x: -18.5, z: -14.5, s: 1.35 },
      { x: -9.5, z: -16.8, s: 1.28 },
      { x: 0.5, z: -17.5, s: 1.4 },
      { x: 10.5, z: -16.2, s: 1.3 },
      { x: 18.8, z: -14.0, s: 1.35 },
      { x: -19.2, z: 0.4, s: 1.32 },
      { x: 19.4, z: -0.5, s: 1.38 },
      { x: -18.0, z: 14.5, s: 1.3 },
      { x: -5.0, z: 16.5, s: 1.25 },
      { x: 7.5, z: 16.2, s: 1.28 },
      { x: 18.2, z: 14.2, s: 1.34 },
    ];

    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.55, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
    const crownLowerGeo = new THREE.IcosahedronGeometry(1.18, 1);
    const crownLowerMat = new THREE.MeshStandardMaterial({ color: 0x2f7032, roughness: 0.86 });
    const crownTopGeo = new THREE.IcosahedronGeometry(0.88, 1);
    const crownTopMat = new THREE.MeshStandardMaterial({ color: 0x458b3d, roughness: 0.84 });

    const trunksMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
    const crownsLowerMesh = new THREE.InstancedMesh(crownLowerGeo, crownLowerMat, treeSpots.length);
    const crownsTopMesh = new THREE.InstancedMesh(crownTopGeo, crownTopMat, treeSpots.length);

    treeSpots.forEach((t, i) => {
      dummy.position.set(t.x, 0.75 * t.s, t.z);
      dummy.rotation.set(0, i * 0.7, 0);
      dummy.scale.set(t.s, t.s, t.s);
      dummy.updateMatrix();
      trunksMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(t.x, 1.95 * t.s, t.z);
      dummy.scale.set(t.s * 1.12, t.s * 0.92, t.s * 1.12);
      dummy.updateMatrix();
      crownsLowerMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(t.x + 0.18 * t.s, 2.68 * t.s, t.z - 0.12 * t.s);
      dummy.scale.set(t.s, t.s * 0.95, t.s);
      dummy.updateMatrix();
      crownsTopMesh.setMatrixAt(i, dummy.matrix);
    });
    trunksMesh.instanceMatrix.needsUpdate = true;
    crownsLowerMesh.instanceMatrix.needsUpdate = true;
    crownsTopMesh.instanceMatrix.needsUpdate = true;
    arenaGroup.add(trunksMesh, crownsLowerMesh, crownsTopMesh);

    // Low ornamental park bushes bordering the walkways
    const bushSpots = [
      { x: -6.2, z: -7.2, s: 0.85 },
      { x: 0.0, z: -7.3, s: 0.95 },
      { x: 6.2, z: -7.2, s: 0.85 },
      { x: -6.2, z: 7.2, s: 0.85 },
      { x: 6.2, z: 7.2, s: 0.85 },
      { x: -10.6, z: -5.4, s: 0.9 },
      { x: -10.6, z: 5.4, s: 0.9 },
      { x: 10.6, z: -5.4, s: 0.9 },
      { x: 10.6, z: 5.4, s: 0.9 },
    ];
    const bushGeo = new THREE.IcosahedronGeometry(0.55, 1);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x3b7d36, roughness: 0.88 });
    const instancedBushes = new THREE.InstancedMesh(bushGeo, bushMat, bushSpots.length);
    bushSpots.forEach((bs, i) => {
      dummy.position.set(bs.x, 0.28 * bs.s, bs.z);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.set(bs.s * 1.25, bs.s * 0.78, bs.s * 1.1);
      dummy.updateMatrix();
      instancedBushes.setMatrixAt(i, dummy.matrix);
    });
    instancedBushes.instanceMatrix.needsUpdate = true;
    arenaGroup.add(instancedBushes);

    return { arenaGroup, floorMesh: parkLawn };
  }

  function buildAimArrowIndicator() {
    const root = new THREE.Group();
    root.position.y = 0.026;
    root.visible = false;

    const shaftGroup = new THREE.Group();
    const shaftMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shaftMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 1), shaftMat);
    shaftMesh.rotation.x = -Math.PI / 2;
    shaftMesh.position.z = 0.5;
    shaftGroup.add(shaftMesh);

    const headShape = new THREE.BufferGeometry();
    headShape.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [-0.36, 0, 0, 0.36, 0, 0, 0, 0, 0.58],
        3
      )
    );
    headShape.computeVertexNormals();
    const headMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const headMesh = new THREE.Mesh(headShape, headMat);

    const reticleMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const reticleRing = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.46, 28), reticleMat);
    reticleRing.rotation.x = -Math.PI / 2;

    root.add(shaftGroup, headMesh, reticleRing);
    return { root, shaftGroup, shaftMat, headMesh, headMat, reticleRing };
  }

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
    activeMode = "argolla";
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
    if (activeMode !== "argolla" || !argolla) return;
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
    if (activeMode !== "argolla" || !argolla) return;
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
      if (activeMode !== "argolla" || !argolla) return;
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
    if (activeMode !== "argolla" || !argolla) return;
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
    if (activeMode !== "argolla" || !argolla) return;
    if (argollaInput.aimMouseCanvas && e.pointerId === argollaInput.aimMousePointerId) {
      argollaInput.aimMouseCanvas = false;
      argollaInput.aimMousePointerId = null;
      releaseArgollaAimThrow();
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
    if (pendingStopTimer) {
      clearTimeout(pendingStopTimer);
      pendingStopTimer = null;
    }
    if (!activeMode) return;
    const prev = activeMode;
    activeMode = null;
    caza = null;
    argolla = null;
    rally = null;
    panuelo = null;
    argollaInput.sprintKey = false;
    argollaInput.sprintBtn = false;
    argollaInput.sprintPointerId = null;
    argollaInput.aimSpaceKey = false;
    argollaInput.aimSecondaryKey = false;
    argollaInput.aimBtn = false;
    argollaInput.aimPointerId = null;
    argollaInput.aimMouseCanvas = false;
    argollaInput.aimMousePointerId = null;
    if (typeof setMinigameSprinting === "function") {
      setMinigameSprinting(false);
    }

    clearGameObjects();
    bannerEl.classList.add("hidden");
    bannerEl.classList.remove("is-argolla-hud");
    if (touchControlsEl) {
      touchControlsEl.classList.add("hidden");
      touchControlsEl.innerHTML = "";
    }
    if (passBigHudEl) {
      passBigHudEl.classList.add("hidden");
      passBigHudEl.classList.remove("is-ready");
      passBigHudEl.innerHTML = "";
    }
    if (passSplashEl) {
      passSplashEl.classList.remove("show");
    }
    if (passSplashTimer) {
      clearTimeout(passSplashTimer);
      passSplashTimer = null;
    }
    document.body.classList.remove("in-minigame-arena");
    duelModal.classList.add("hidden");
    challengeModal.classList.add("hidden");

    if (prev === "caza") onExitBattleFog();

    if (typeof exitMinigameArena === "function") {
      exitMinigameArena();
    } else {
      if (typeof setMarkersLayerVisible === "function") setMarkersLayerVisible(true);
      if (typeof setCameraMode === "function") setCameraMode("exploration");
      onCameraZoomOverride(0.27);
    }

    if (!silent) showMapToast("🏕️ Regresaste al Modo Exploración de Parque El Bosque", 2200);
  }

  if (exitBtn) exitBtn.addEventListener("click", () => stopMinigame(false));

  // =========================================================================
  // FRAME UPDATE
  // =========================================================================
  function update(dt, elapsed, playerPos) {
    if (activeMode === "caza" && caza) {
      caza.playerFootRing.position.set(playerPos.x, playerPos.y + 0.015, playerPos.z);
      onRevealBattleFog(playerPos.x, playerPos.z);

      if (caza.phase === "hide") {
        caza.hideTimer -= dt;
        if (caza.hideTimer <= 0) {
          hideBlueFlagNow(playerPos);
        } else {
          bannerStatusEl.textContent = `Esconde tu Banderín Azul en tu zona (${Math.ceil(caza.hideTimer)}s)`;
        }
      } else if (caza.phase === "hunt") {
        const dRed = Math.hypot(playerPos.x - caza.redFlagPos.x, playerPos.z - caza.redFlagPos.z);
        if (!caza.redFlagFound && dRed < 1.45) {
          caza.redFlagFound = true;
          caza.redFlagMesh.visible = true;
          showMapToast("🚩 ¡Encontraste el Banderín Rojo! Acércate para capturarlo", 2500);
        }

        if (!caza.playerCarryingRedFlag && dRed < 0.42) {
          caza.playerCarryingRedFlag = true;
          showMapToast("🏃 ¡Capturaste el Banderín Rojo! Corre de vuelta a tu Base Azul", 3200);
          updateCazaHUD();
        }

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
            scheduleStopMinigame(1800);
            return;
          }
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
    } else if (activeMode === "argolla" && argolla) {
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
    } else if (activeMode === "rally" && rally) {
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
    } else if (activeMode === "panuelo" && panuelo) {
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
