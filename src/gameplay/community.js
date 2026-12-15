import * as THREE from "three";

// --- FASE 2.5+: COMUNIDAD VIVA 100% JUGABLE EN 3D + BÚSQUEDA CON VECINOS + BOTIQUÍN TÁCTIL ---
// 1) Elder (Doña Marta / Don José / Doña Carmen / Don Rodrigo): 4 varied quests!
//    - Escolta con ritmo y cruce seguro (pauses if Scout runs too far ahead!)
//    - Recado en la Pulpería (pick up forgotten bag -> escort home)
//    - Anteojos perdidos en Parque El Bosque (find glowing glasses -> return -> escort home)
//    - Entrega de medicamentos de la Farmacia (pick up care package -> deliver to elder)
// 2) Lost Dog (Canela / Toby / Luna / Max): Investigative neighborhood search!
//    - Hidden house far across the neighborhood (~110-195 m)
//    - 6 roaming neighbor NPCs: some say NO, others give real directional clues (compass + left/right + distance)
//    - After 2 helpful clues (or finding the key neighbor), the real family house beacon unlocks!
// 3) Trash Lot: 5 physical 3D trash pieces to walk over & pick up -> turns into clean recycling bin!
// 4) Cyclist: Interactive 3-step touch/mouse First Aid minigame (Clean -> Disinfect -> Bandage)!
// 5) Young Roble de Sabana: fetch water from Campamento Base -> return & water it to watch it grow & bloom pink!

const EVENT_COOLDOWN_MS = 180 * 1000; // 3 minutes anti-farming cooldown

const RANDOM_STREET_SPOTS = [
  { x: 0.9, z: 1.55 },
  { x: 2.35, z: -0.6 },
  { x: -2.1, z: 2.35 },
  { x: 1.45, z: -3.2 },
  { x: -4.2, z: -3.2 },
  { x: -5.6, z: 0.6 },
  { x: 3.4, z: 1.8 },
  { x: -0.6, z: 4.1 },
  { x: 3.8, z: -2.8 },
  { x: -3.5, z: -5.2 },
  { x: 2.6, z: 3.9 },
  { x: -4.8, z: 3.1 },
  // Farther neighborhood blocks (~110m - 195m across El Bosque)
  { x: 6.4, z: 4.8 },
  { x: -6.8, z: -4.6 },
  { x: 7.2, z: -4.2 },
  { x: -7.1, z: 4.5 },
  { x: 0.8, z: 7.6 },
  { x: -1.4, z: -7.4 },
  { x: 8.2, z: 0.9 },
  { x: -8.0, z: -0.8 },
  { x: 5.2, z: -7.2 },
  { x: -5.5, z: 6.8 },
];

const ELDER_NAMES = ["Doña Marta", "Don José", "Doña Carmen", "Don Rodrigo"];
const DOG_NAMES = ["Canela", "Toby", "Luna", "Max"];
const NEIGHBOR_POOL = [
  { name: "Doña Ana", shirt: 0xe11d48 },
  { name: "Don Carlos", shirt: 0x2563eb },
  { name: "Sofía (Vecina)", shirt: 0x9333ea },
  { name: "Luis (Pulpero)", shirt: 0xd97706 },
  { name: "Doña Elena", shirt: 0x059669 },
  { name: "Andrés", shirt: 0x0284c7 },
];

const ELDER_VARIANTS = ["pace_cross", "pulperia_errand", "lost_glasses", "pharmacy_delivery"];

export function createCommunityController(ctx) {
  const {
    scene,
    AVATAR_SCALE,
    COMMUNITY_EVENTS,
    getWalkableGroundY,
    isWalkable,
    findNearestWalkable,
    showMapToast,
    projectToScreen,
    markersLayer,
    walkPlayerTo,
    getPlayerPos,
    getCameraYaw = () => 0,
    playClickPop = () => {},
    playSuccessFanfare = () => {},
    getBaseCampPos,
    getCooldownMap,
    setCooldownTimestamp,
    getTreeState = () => ({ stage: 0, lastCareDate: null, treesBloomed: 0 }),
    setTreeState = () => {},
    onOpenValidationModal,
    onStateChanged,
  } = ctx;

  const rootGroup = new THREE.Group();
  scene.add(rootGroup);

  const actors = [];
  let activeQuest = null;
  let lastElderVariantIdx = -1;

  // Active Quest Banner
  const questBannerEl = document.getElementById("quest-banner");
  const questTitleEl = document.getElementById("qb-title");
  const questStatusEl = document.getElementById("qb-status");
  const questActionsEl = document.getElementById("qb-actions");
  const questCancelBtn = document.getElementById("qb-cancel-btn");

  if (questCancelBtn) {
    questCancelBtn.addEventListener("click", () => cancelActiveQuest(false));
  }

  // First Aid Interactive Modal DOM
  const faModal = document.getElementById("first-aid-modal");
  const faCanvas = document.getElementById("fa-canvas");
  const faCtx = faCanvas ? faCanvas.getContext("2d") : null;
  const faStepIcon = document.getElementById("fa-step-icon");
  const faSubtitle = document.getElementById("fa-subtitle");
  const faToolBadge = document.getElementById("fa-tool-badge");
  const faProgressBar = document.getElementById("fa-progress-bar");
  const faProgressPct = document.getElementById("fa-progress-pct");
  const faStepsBar = document.getElementById("fa-steps-bar");
  const faCloseBtn = document.getElementById("fa-close-btn");

  let firstAidState = null;

  if (faCloseBtn) {
    faCloseBtn.addEventListener("click", () => {
      if (faModal) faModal.classList.add("hidden");
    });
  }

  // Recycling Sort Modal DOM
  const rcModal = document.getElementById("recycle-modal");
  const rcItemIcon = document.getElementById("rc-item-icon");
  const rcItemName = document.getElementById("rc-item-name");
  const rcItemCount = document.getElementById("rc-item-count");
  const rcBinsGrid = document.getElementById("rc-bins-grid");
  const rcFeedback = document.getElementById("rc-feedback");
  const rcCloseBtn = document.getElementById("rc-close-btn");

  const RECYCLE_ITEMS = [
    { icon: "🧴", name: "Botella Plástica", bin: "plastic", tip: "Las botellas plásticas van al contenedor Azul (Plástico / Aluminio)." },
    { icon: "🥫", name: "Lata de Aluminio", bin: "plastic", tip: "Las latas de aluminio se reciclan en el contenedor Azul." },
    { icon: "📦", name: "Caja de Cartón Limpia", bin: "paper", tip: "El cartón y papel limpio van al contenedor Gris." },
    { icon: "🍌", name: "Cáscara de Banano", bin: "organic", tip: "Los restos de frutas son compostables: contenedor Café (Orgánico)." },
    { icon: "🧻", name: "Servilleta Sucia", bin: "ordinary", tip: "El papel sucio con grasa o comida no se recicla: contenedor Negro (Ordinario)." },
  ];
  let recycleState = null;

  if (rcCloseBtn) {
    rcCloseBtn.addEventListener("click", () => {
      if (rcModal) rcModal.classList.add("hidden");
    });
  }

  // 4-Day Roble de Sabana Tree Care Modal DOM
  const tcModal = document.getElementById("tree-care-modal");
  const tcCanvas = document.getElementById("tc-canvas");
  const tcCtx = tcCanvas ? tcCanvas.getContext("2d") : null;
  const tcIcon = document.getElementById("tc-icon");
  const tcSubtitle = document.getElementById("tc-subtitle");
  const tcToolBadge = document.getElementById("tc-tool-badge");
  const tcProgressBar = document.getElementById("tc-progress-bar");
  const tcProgressPct = document.getElementById("tc-progress-pct");
  const tcDaysBar = document.getElementById("tc-days-bar");
  const tcCloseBtn = document.getElementById("tc-close-btn");
  let treeCareState = null;

  if (tcCloseBtn) {
    tcCloseBtn.addEventListener("click", () => {
      if (tcModal) tcModal.classList.add("hidden");
    });
  }

  function todayDateKey() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${m}-${day}`;
  }

  function pickFarWalkableSpot(fromPos, minDist = 3.2, maxDist = 7.5) {
    const shuffled = [...RANDOM_STREET_SPOTS].sort(() => Math.random() - 0.5);
    let bestCand = null;
    let bestDiff = Infinity;
    for (const sp of shuffled) {
      const cand = findNearestWalkable(sp.x, sp.z, 3.0);
      const d = Math.hypot(cand.x - fromPos.x, cand.z - fromPos.z);
      if (d >= minDist && d <= maxDist) return cand;
      const diff = d < minDist ? minDist - d : d - maxDist;
      if (diff < bestDiff) {
        bestDiff = diff;
        bestCand = cand;
      }
    }
    return bestCand || findNearestWalkable(fromPos.x + 5.2, fromPos.z - 4.4, 4.0);
  }

  function computeCompassDirection(fromPos, toPos) {
    const dx = toPos.x - fromPos.x;
    const dz = toPos.z - fromPos.z;
    const distMeters = Math.max(15, Math.round(Math.hypot(dx, dz) * 16.6));
    // World -Z is North, +Z is South, +X is East, -X is West
    const angle = Math.atan2(dx, -dz); // 0 = North, PI/2 = East
    const deg = ((angle * 180) / Math.PI + 360) % 360;
    const dirs = [
      "el Norte",
      "el Noreste",
      "el Este",
      "el Sureste",
      "el Sur",
      "el Suroeste",
      "el Oeste",
      "el Noroeste",
    ];
    const cardinal = dirs[Math.round(deg / 45) % 8];

    // Relative left / right / front / back based on current camera yaw
    const camYaw = getCameraYaw();
    const camForwardX = -Math.sin(camYaw);
    const camForwardZ = -Math.cos(camYaw);
    const camRightX = Math.cos(camYaw);
    const camRightZ = -Math.sin(camYaw);
    const len = Math.max(0.001, Math.hypot(dx, dz));
    const nx = dx / len;
    const nz = dz / len;
    const dotRight = nx * camRightX + nz * camRightZ;
    const dotFwd = nx * camForwardX + nz * camForwardZ;

    let relative = "por allá adelante";
    if (Math.abs(dotRight) > Math.abs(dotFwd)) {
      relative = dotRight > 0 ? "hacia tu derecha" : "hacia tu izquierda";
    } else {
      relative = dotFwd > 0 ? "hacia adelante" : "hacia atrás de ti";
    }
    return { cardinal, relative, distMeters };
  }

  function buildNeighborMesh(shirtHex) {
    const g = new THREE.Group();
    const s = AVATAR_SCALE * 0.96;

    const legs = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.2, 0.46, 8),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 })
    );
    legs.position.y = 0.24;
    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.56, 0.28),
      new THREE.MeshStandardMaterial({ color: shirtHex, roughness: 0.75 })
    );
    torso.position.y = 0.74;
    torso.castShadow = true;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 })
    );
    head.position.y = 1.24;
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.23, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.9 })
    );
    hair.position.y = 1.27;

    g.add(legs, torso, head, hair);
    g.scale.setScalar(s);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.11, 0.16, 18),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.025;

    const wrap = new THREE.Group();
    wrap.add(g, ring);
    wrap.userData = { inner: g, ring };
    return wrap;
  }

  function buildEventMesh(npcType) {
    const g = new THREE.Group();
    const s = AVATAR_SCALE;

    if (npcType === "elder") {
      const coat = new THREE.Mesh(
        new THREE.CylinderGeometry(0.25, 0.38, 0.96, 10),
        new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.85 })
      );
      coat.position.y = 0.5;
      coat.castShadow = true;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 12),
        new THREE.MeshStandardMaterial({ color: 0xf1c27d })
      );
      head.position.y = 1.2;
      const hair = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 10, 10),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9 })
      );
      hair.position.set(0, 1.38, -0.12);
      const cane = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 0.88, 6),
        new THREE.MeshStandardMaterial({ color: 0x78350f })
      );
      cane.position.set(0.38, 0.44, 0.14);

      const bag1 = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.44, 0.24),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.7 })
      );
      bag1.position.set(-0.42, 0.46, 0.16);
      bag1.castShadow = true;
      const bag1Top = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.12, 0.2),
        new THREE.MeshStandardMaterial({ color: 0x22c55e })
      );
      bag1Top.position.set(-0.42, 0.72, 0.16);

      const bag2 = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.4, 0.22),
        new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.7 })
      );
      bag2.position.set(0.42, 0.44, -0.05);
      bag2.castShadow = true;

      g.userData.bags = [bag1, bag1Top, bag2];
      g.add(coat, head, hair, cane, bag1, bag1Top, bag2);
      g.scale.setScalar(s * 1.08);
    } else if (npcType === "dog") {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.34, 0.76),
        new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.88 })
      );
      body.position.y = 0.36;
      body.castShadow = true;
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.32, 0.36),
        new THREE.MeshStandardMaterial({ color: 0xeab308 })
      );
      head.position.set(0, 0.6, 0.4);
      const collar = new THREE.Mesh(
        new THREE.TorusGeometry(0.17, 0.045, 6, 12),
        new THREE.MeshStandardMaterial({ color: 0xef4444 })
      );
      collar.position.set(0, 0.49, 0.26);
      const tail = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.11, 0.34),
        new THREE.MeshStandardMaterial({ color: 0xd97706 })
      );
      tail.position.set(0, 0.54, -0.44);
      tail.rotation.x = 0.6;
      g.userData.tail = tail;
      g.add(body, head, collar, tail);
      g.scale.setScalar(s * 0.92);
    } else if (npcType === "trash") {
      const cleanBin = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.22, 0.16),
        new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.6 })
      );
      cleanBin.position.y = 0.11;
      cleanBin.visible = false;
      const pile = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.08, 0),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8 })
      );
      pile.position.y = 0.06;
      g.userData.pile = pile;
      g.userData.cleanBin = cleanBin;
      g.add(pile, cleanBin);
    } else if (npcType === "cyclist") {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.64, 0.3),
        new THREE.MeshStandardMaterial({ color: 0x0284c7 })
      );
      body.position.y = 0.65;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 12),
        new THREE.MeshStandardMaterial({ color: 0xf1c27d })
      );
      head.position.y = 1.15;
      const helmet = new THREE.Mesh(
        new THREE.SphereGeometry(0.26, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshStandardMaterial({ color: 0xef4444 })
      );
      helmet.position.y = 1.18;
      const wheelGeo = new THREE.TorusGeometry(0.32, 0.06, 8, 16);
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b });
      const w1 = new THREE.Mesh(wheelGeo, wheelMat);
      w1.position.set(0.45, 0.34, 0.32);
      const w2 = w1.clone();
      w2.position.z = -0.32;
      g.add(body, head, helmet, w1, w2);
      g.scale.setScalar(s);
    } else {
      const planter = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.11, 0.08, 8),
        new THREE.MeshStandardMaterial({ color: 0x92400e })
      );
      planter.position.y = 0.04;
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.028, 0.24, 6),
        new THREE.MeshStandardMaterial({ color: 0x6b4c35 })
      );
      stem.position.y = 0.16;
      const leaves = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.11, 0),
        new THREE.MeshStandardMaterial({ color: 0x4ade80 })
      );
      leaves.position.y = 0.28;
      const bloom = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.12, 0),
        new THREE.MeshStandardMaterial({ color: 0xf472b6 })
      );
      bloom.position.y = 0.36;
      bloom.visible = false;

      // Wooden tree guard (visible from Day 3+)
      const guard = new THREE.Group();
      const postGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6);
      const postMat = new THREE.MeshStandardMaterial({ color: 0xa16207 });
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(Math.cos(ang) * 0.13, 0.12, Math.sin(ang) * 0.13);
        guard.add(post);
      }
      guard.visible = false;

      // Weeds around base (visible only on Day 1 / Stage 0)
      const weeds = new THREE.Group();
      const weedMat = new THREE.MeshStandardMaterial({ color: 0x65a30d });
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        const w = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 5), weedMat);
        w.position.set(Math.cos(ang) * 0.13, 0.06, Math.sin(ang) * 0.13);
        weeds.add(w);
      }

      g.userData.stem = stem;
      g.userData.leaves = leaves;
      g.userData.bloom = bloom;
      g.userData.guard = guard;
      g.userData.weeds = weeds;
      g.add(planter, stem, leaves, bloom, guard, weeds);
    }

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.17, 20),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.028;

    const wrapper = new THREE.Group();
    wrapper.add(g, ring);
    wrapper.userData = { inner: g, ring };
    return wrapper;
  }

  function createDestinationBeacon(pos, labelText, colorHex = 0x22c55e) {
    const grp = new THREE.Group();
    grp.position.copy(pos);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.28, 24),
      new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.035;
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.08, 0.55, 8),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.55 })
    );
    pillar.position.y = 0.28;
    grp.add(ring, pillar);
    rootGroup.add(grp);

    const el = document.createElement("div");
    el.className = "event-marker done";
    el.style.borderColor = colorHex === 0xf59e0b ? "#f59e0b" : colorHex === 0x38bdf8 ? "#38bdf8" : "#4ade80";
    el.textContent = labelText;
    markersLayer.appendChild(el);
    return { grp, el, pos: pos.clone() };
  }

  function replaceBeacon(pos, labelText, colorHex = 0x22c55e) {
    if (activeQuest && activeQuest.targetBeacon) {
      rootGroup.remove(activeQuest.targetBeacon.grp);
      activeQuest.targetBeacon.el.remove();
    }
    const beacon = createDestinationBeacon(pos, labelText, colorHex);
    if (activeQuest) activeQuest.targetBeacon = beacon;
    return beacon;
  }

  function initEvents() {
    actors.length = 0;
    const cdMap = getCooldownMap();

    COMMUNITY_EVENTS.forEach((evt, idx) => {
      const pos = findNearestWalkable(evt.worldPos.x, evt.worldPos.z, 4.5);
      const mesh = buildEventMesh(evt.npcType);
      mesh.position.copy(pos);
      rootGroup.add(mesh);

      const el = document.createElement("button");
      el.className = "event-marker";
      el.innerHTML = `<span>${evt.icon}</span><span>${evt.label}</span>`;
      markersLayer.appendChild(el);

      const actor = {
        evt,
        displayName: evt.npcType === "elder" ? "Doña Marta" : evt.npcType === "dog" ? "Canela" : evt.label,
        pos: pos.clone(),
        mesh,
        el,
        phase: idx * 1.4,
        cooldownUntil: cdMap[evt.id] || 0,
      };

      el.addEventListener("click", () => {
        startEventQuest(actor);
      });

      actors.push(actor);
    });
    syncCooldownVisibility();
    syncTreeGrowthVisuals();
  }

  function syncTreeGrowthVisuals() {
    const saplingActor = actors.find((a) => a.evt.npcType === "sapling");
    if (!saplingActor) return;
    const inner = saplingActor.mesh.userData.inner;
    if (!inner) return;
    const ts = getTreeState() || { stage: 0, lastCareDate: null, treesBloomed: 0 };
    const stage = Math.max(0, Math.min(4, Number(ts.stage) || 0));

    // Progressive 3D scale & features across the 4 days
    const scales = [1.0, 1.25, 1.65, 2.1, 2.65];
    inner.scale.setScalar(scales[stage] || 1.0);
    if (inner.userData.weeds) inner.userData.weeds.visible = stage === 0;
    if (inner.userData.guard) inner.userData.guard.visible = stage >= 3;
    if (inner.userData.bloom) inner.userData.bloom.visible = stage >= 4;

    const stageLabels = [
      "Día 1/4: Limpiar Roble",
      "Día 2/4: Regar Roble",
      "Día 3/4: Proteger Roble",
      "Día 4/4: ¡Ver Florecer!",
      "🌸 Roble Florecido",
    ];
    saplingActor.el.innerHTML = `<span>${stage >= 4 ? "🌸" : "🌿"}</span><span>${stageLabels[stage]}</span>`;
  }

  function clearAllCooldowns() {
    actors.forEach((a) => {
      a.cooldownUntil = 0;
      a.wasCooling = false;
      a.mesh.visible = true;
    });
    syncCooldownVisibility();
    syncTreeGrowthVisuals();
    onStateChanged();
  }

  function getCooldownRemainingSec(evtId) {
    const actor = actors.find((a) => a.evt.id === evtId);
    if (!actor) return 0;
    return Math.max(0, Math.ceil((actor.cooldownUntil - Date.now()) / 1000));
  }

  function syncCooldownVisibility() {
    const now = Date.now();
    let changed = false;
    actors.forEach((actor) => {
      const isCooling = actor.cooldownUntil > now;
      if (!isCooling && actor.wasCooling) {
        const spot = RANDOM_STREET_SPOTS[Math.floor(Math.random() * RANDOM_STREET_SPOTS.length)];
        const newPos = findNearestWalkable(spot.x, spot.z, 3.5);
        actor.pos.copy(newPos);
        actor.mesh.position.copy(newPos);
        if (actor.evt.npcType === "elder") {
          actor.displayName = ELDER_NAMES[Math.floor(Math.random() * ELDER_NAMES.length)];
          actor.el.innerHTML = `<span>👵</span><span>Ayudar a ${actor.displayName}</span>`;
        } else if (actor.evt.npcType === "dog") {
          actor.displayName = DOG_NAMES[Math.floor(Math.random() * DOG_NAMES.length)];
          actor.el.innerHTML = `<span>🐶</span><span>Rescatar a ${actor.displayName}</span>`;
        }
        const inner = actor.mesh.userData.inner;
        if (inner && inner.userData.bloom) inner.userData.bloom.visible = false;
        if (inner && inner.userData.cleanBin) inner.userData.cleanBin.visible = false;
        if (inner && inner.userData.pile) inner.userData.pile.visible = true;
        changed = true;
      }
      actor.wasCooling = isCooling;
      actor.mesh.visible = !isCooling;
      if (isCooling) actor.el.style.display = "none";
    });
    if (changed) onStateChanged();
  }

  function cleanupActiveQuestObjects() {
    if (!activeQuest) return;
    if (activeQuest.targetBeacon) {
      rootGroup.remove(activeQuest.targetBeacon.grp);
      activeQuest.targetBeacon.el.remove();
    }
    if (activeQuest.trashPieces) {
      activeQuest.trashPieces.forEach((p) => rootGroup.remove(p.mesh));
    }
    if (activeQuest.neighbors) {
      activeQuest.neighbors.forEach((nb) => {
        rootGroup.remove(nb.mesh);
        nb.el.remove();
      });
    }
    if (faModal) faModal.classList.add("hidden");
    firstAidState = null;
    if (rcModal) rcModal.classList.add("hidden");
    recycleState = null;
    if (tcModal) tcModal.classList.add("hidden");
    treeCareState = null;
    if (questBannerEl) questBannerEl.classList.add("hidden");
    activeQuest = null;
  }

  function cancelActiveQuest(silent = false) {
    if (!activeQuest) return;
    cleanupActiveQuestObjects();
    if (!silent) showMapToast("Misión comunitaria pausada — puedes retomarla cuando quieras", 2000);
  }

  // =========================================================================
  // FEATURE 1: CANELA INVESTIGATIVE NEIGHBORHOOD SEARCH (6 ROAMING NEIGHBORS)
  // =========================================================================
  function startDogSearchQuest(actor, dToNpc) {
    // Pick the real family house FAR across the 700x700m neighborhood (~105m - 195m away)
    const hiddenHousePos = pickFarWalkableSpot(actor.pos, 6.2, 11.8);

    // Spawn 6 roaming neighbor NPCs around streets & park edges
    const usedSpots = [];
    const candidateSpots = [...RANDOM_STREET_SPOTS].sort(() => Math.random() - 0.5);
    const neighbors = [];

    // 3 neighbors say YES (give real directional clues), 3 say NO (haven't seen anyone)
    const knowFlags = [true, true, true, false, false, false].sort(() => Math.random() - 0.5);

    NEIGHBOR_POOL.forEach((profile, idx) => {
      let chosen = null;
      for (const sp of candidateSpots) {
        const cand = findNearestWalkable(sp.x, sp.z, 3.0);
        const dHouse = Math.hypot(cand.x - hiddenHousePos.x, cand.z - hiddenHousePos.z);
        const dDog = Math.hypot(cand.x - actor.pos.x, cand.z - actor.pos.z);
        const tooCloseToOther = usedSpots.some((u) => Math.hypot(u.x - cand.x, u.z - cand.z) < 2.2);
        if (dHouse > 1.6 && dDog > 1.4 && !tooCloseToOther) {
          chosen = cand;
          break;
        }
      }
      if (!chosen) {
        const ang = (idx / 6) * Math.PI * 2;
        chosen = findNearestWalkable(actor.pos.x + Math.cos(ang) * 3.8, actor.pos.z + Math.sin(ang) * 3.8, 3.5);
      }
      usedSpots.push(chosen);

      const mesh = buildNeighborMesh(profile.shirt);
      mesh.position.copy(chosen);
      rootGroup.add(mesh);

      const el = document.createElement("button");
      el.className = "event-marker neighbor-clue";
      el.innerHTML = `<span>💬</span><span>Preguntar a ${profile.name}</span>`;
      markersLayer.appendChild(el);

      const nb = {
        id: `nb_${idx}`,
        name: profile.name,
        origin: chosen.clone(),
        pos: chosen.clone(),
        mesh,
        el,
        knows: knowFlags[idx],
        asked: false,
        phase: idx * 1.35,
      };

      el.addEventListener("click", () => handleAskNeighbor(nb));
      neighbors.push(nb);
    });

    activeQuest = {
      actor,
      type: "dog",
      phase: dToNpc <= 1.15 ? "search" : "approach",
      hiddenHousePos,
      houseRevealed: false,
      cluesFound: 0,
      cluesNeeded: 2,
      neighbors,
      targetBeacon: null,
      customTitle: `Rescate e Investigación: ${actor.displayName} con su familia`,
    };

    updateDogBanner();
    if (dToNpc <= 1.15) {
      showMapToast(
        `🐶 ¡${actor.displayName} te sigue! Pregunta a los vecinos del barrio para descubrir dónde vive su familia.`,
        3800
      );
    } else {
      showMapToast(`🐶 Acércate a ${actor.displayName} para iniciar la búsqueda por el barrio.`, 3000);
    }
  }

  function updateDogBanner(lastClueText = null) {
    if (!activeQuest || activeQuest.type !== "dog" || !questBannerEl) return;
    const actor = activeQuest.actor;
    questBannerEl.classList.remove("hidden");
    questTitleEl.textContent = `🐶 Buscando a la familia de ${actor.displayName}`;

    if (activeQuest.phase === "approach") {
      questStatusEl.textContent = `Acércate primero a ${actor.displayName} para que te siga.`;
      questActionsEl.innerHTML = "";
    } else if (!activeQuest.houseRevealed) {
      questStatusEl.textContent =
        lastClueText ||
        `Pistas útiles: ${activeQuest.cluesFound}/${activeQuest.cluesNeeded} • Toca a los vecinos 💬 del barrio para preguntarles.`;
      const unasked = activeQuest.neighbors.find((n) => !n.asked);
      questActionsEl.innerHTML = unasked
        ? `<button id="qb-ask-next-btn" class="btn-primary" style="width:auto;padding:5px 10px;">💬 Ir donde ${unasked.name}</button>`
        : "";
      document.getElementById("qb-ask-next-btn")?.addEventListener("click", () => {
        if (unasked) walkPlayerTo(unasked.pos.x, unasked.pos.z, true);
      });
    } else {
      const pPos = getPlayerPos();
      const d = Math.hypot(pPos.x - activeQuest.hiddenHousePos.x, pPos.z - activeQuest.hiddenHousePos.z);
      const meters = Math.max(0, Math.round(d * 16.6));
      questStatusEl.textContent = `¡Casa ubicada! Lleva a ${actor.displayName} con su familia • Faltan ~${meters} m`;
      questActionsEl.innerHTML = `<button id="qb-walk-house-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🏠 Ir a la Casa</button>`;
      document.getElementById("qb-walk-house-btn")?.addEventListener("click", () => {
        walkPlayerTo(activeQuest.hiddenHousePos.x, activeQuest.hiddenHousePos.z, false);
      });
    }
  }

  function revealDogHouse(reasonMsg) {
    if (!activeQuest || activeQuest.type !== "dog" || activeQuest.houseRevealed) return;
    activeQuest.houseRevealed = true;
    activeQuest.phase = "escort";
    const actor = activeQuest.actor;
    replaceBeacon(activeQuest.hiddenHousePos, `🏠 Familia de ${actor.displayName}`, 0x22c55e);
    playSuccessFanfare();
    showMapToast(reasonMsg, 4200);
    updateDogBanner();
  }

  function handleAskNeighbor(nb) {
    if (!activeQuest || activeQuest.type !== "dog") return;
    const pPos = getPlayerPos();
    const d = Math.hypot(pPos.x - nb.pos.x, pPos.z - nb.pos.z);

    if (activeQuest.phase === "approach") {
      walkPlayerTo(activeQuest.actor.pos.x, activeQuest.actor.pos.z, true);
      showMapToast(`🐶 Primero acércate a ${activeQuest.actor.displayName} para llevarlo contigo.`, 2600);
      return;
    }

    if (d > 1.35) {
      walkPlayerTo(nb.pos.x, nb.pos.z, true);
      showMapToast(`🚶 Caminando hacia ${nb.name} para preguntarle...`, 2000);
      return;
    }

    if (nb.asked) {
      if (nb.lastReply) showMapToast(`${nb.name}: "${nb.lastReply}"`, 3600);
      return;
    }

    nb.asked = true;
    nb.el.classList.remove("neighbor-clue");
    nb.el.classList.add("neighbor-asked");
    nb.el.innerHTML = `<span>✓</span><span>${nb.name}</span>`;
    playClickPop();

    const dogName = activeQuest.actor.displayName;
    if (!nb.knows) {
      const noReplies = [
        `Lo siento, no he visto a nadie buscando a ${dogName} por esta cuadra. Pregúntale a otro vecino.`,
        `Mmm no conozco a esa perrita, pero vi más vecinos hablando por las otras calles.`,
        `Por aquí no ha pasado nadie buscando mascotas hoy. ¡Prueba preguntar más allá!`,
      ];
      nb.lastReply = noReplies[Math.floor(Math.random() * noReplies.length)];
      showMapToast(`💬 ${nb.name}: "${nb.lastReply}"`, 4000);
      updateDogBanner(`❌ ${nb.name} no sabía. Pistas útiles: ${activeQuest.cluesFound}/${activeQuest.cluesNeeded}`);
      return;
    }

    // Helpful clue with REAL compass + relative left/right + distance!
    activeQuest.cluesFound++;
    const dir = computeCompassDirection(nb.pos, activeQuest.hiddenHousePos);

    if (activeQuest.cluesFound >= activeQuest.cluesNeeded) {
      nb.lastReply = `¡Claro que sí! Son mis vecinos, viven hacia ${dir.cardinal} (${dir.relative}, a ~${dir.distMeters} m). ¡Ya te marco su casa en el mapa!`;
      revealDogHouse(`💡 ${nb.name}: "${nb.lastReply}"`);
    } else {
      nb.lastReply = `¡Sí! Hace un rato pasó una familia buscando a ${dogName} hacia ${dir.cardinal} (${dir.relative}, como a ${dir.distMeters} m). Pregunta por ese rumbo.`;
      showMapToast(`💡 ${nb.name}: "${nb.lastReply}"`, 4600);
      updateDogBanner(`💡 Pista (${activeQuest.cluesFound}/${activeQuest.cluesNeeded}): Hacia ${dir.cardinal} (${dir.relative}, ~${dir.distMeters} m)`);
    }
  }

  // =========================================================================
  // FEATURE 2: INTERACTIVE 3-STEP TOUCH/MOUSE FIRST AID MINIGAME (CYCLIST)
  // =========================================================================
  function openFirstAidMinigame() {
    if (!faModal || !faCanvas || !faCtx) return;

    // Step 0: 18 dirt/gravel particles over the scrape
    const dirtSpots = [];
    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const rx = (Math.random() * 0.85 + 0.1) * 58;
      const ry = (Math.random() * 0.85 + 0.1) * 32;
      dirtSpots.push({
        x: 170 + Math.cos(angle) * rx,
        y: 118 + Math.sin(angle) * ry,
        r: 4 + Math.random() * 4.5,
        cleaned: false,
      });
    }

    // Step 1: 16 antiseptic target zones across the wound
    const antiSpots = [];
    for (let i = 0; i < 16; i++) {
      const row = Math.floor(i / 4);
      const col = i % 4;
      antiSpots.push({
        x: 122 + col * 32 + (row % 2 ? 6 : -4),
        y: 94 + row * 16,
        applied: false,
      });
    }

    // Step 2: Bandage unroll progress (0..1 across x: 85 -> 255)
    firstAidState = {
      step: 0, // 0 = clean, 1 = disinfect, 2 = bandage
      dirtSpots,
      antiSpots,
      bandageProgress: 0,
      pointerDown: false,
      cursorX: 170,
      cursorY: 115,
      splashParticles: [],
      completed: false,
    };

    faModal.classList.remove("hidden");
    updateFirstAidHeader();
    drawFirstAidCanvas();
  }

  function updateFirstAidHeader() {
    if (!firstAidState) return;
    const step = firstAidState.step;
    const meta = [
      {
        icon: "💧",
        sub: "Paso 1 de 3: Frota con el dedo o mouse para limpiar la tierra del raspón",
        badge: "💧 Limpiando con agua y gasa",
      },
      {
        icon: "🧴",
        sub: "Paso 2 de 3: Aplica el antiséptico cubriendo toda la herida",
        badge: "🧴 Aplicando antiséptico",
      },
      {
        icon: "🩹",
        sub: "Paso 3 de 3: Desliza de izquierda a derecha para colocar la venda estéril",
        badge: "🩹 Desliza para vendar",
      },
    ][step];

    if (faStepIcon) faStepIcon.textContent = meta.icon;
    if (faSubtitle) faSubtitle.textContent = meta.sub;
    if (faToolBadge) faToolBadge.textContent = meta.badge;
    if (faStepsBar) {
      faStepsBar.querySelectorAll("[data-fa-step]").forEach((pill) => {
        const idx = Number(pill.dataset.faStep);
        pill.classList.toggle("active", idx === step);
        pill.classList.toggle("done", idx < step);
      });
    }
  }

  function getFirstAidStepPct() {
    if (!firstAidState) return 0;
    if (firstAidState.step === 0) {
      const done = firstAidState.dirtSpots.filter((s) => s.cleaned).length;
      return Math.round((done / firstAidState.dirtSpots.length) * 100);
    }
    if (firstAidState.step === 1) {
      const done = firstAidState.antiSpots.filter((s) => s.applied).length;
      return Math.round((done / firstAidState.antiSpots.length) * 100);
    }
    return Math.min(100, Math.round(firstAidState.bandageProgress * 100));
  }

  function drawFirstAidCanvas() {
    if (!faCtx || !faCanvas || !firstAidState) return;
    const w = faCanvas.width;
    const h = faCanvas.height;
    const ctx2 = faCtx;
    ctx2.clearRect(0, 0, w, h);

    // Background mat
    const bgGrad = ctx2.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, "#132a1e");
    bgGrad.addColorStop(1, "#0b1912");
    ctx2.fillStyle = bgGrad;
    ctx2.fillRect(0, 0, w, h);

    // Illustrated cyclist knee / leg
    ctx2.save();
    const skinGrad = ctx2.createLinearGradient(0, 40, 0, 195);
    skinGrad.addColorStop(0, "#f3c699");
    skinGrad.addColorStop(0.5, "#e6b07e");
    skinGrad.addColorStop(1, "#cc915f");
    ctx2.fillStyle = skinGrad;
    ctx2.beginPath();
    ctx2.roundRect(18, 56, w - 36, 122, 58);
    ctx2.fill();

    // Knee cap subtle highlight
    ctx2.fillStyle = "rgba(255,255,255,0.16)";
    ctx2.beginPath();
    ctx2.ellipse(170, 96, 66, 26, 0, 0, Math.PI * 2);
    ctx2.fill();

    // Scrape / wound base
    ctx2.fillStyle = firstAidState.step >= 1 ? "rgba(220, 68, 68, 0.72)" : "rgba(185, 28, 28, 0.85)";
    ctx2.beginPath();
    ctx2.ellipse(170, 118, 64, 34, -0.06, 0, Math.PI * 2);
    ctx2.fill();

    ctx2.fillStyle = "rgba(248, 113, 113, 0.55)";
    ctx2.beginPath();
    ctx2.ellipse(170, 118, 50, 24, -0.06, 0, Math.PI * 2);
    ctx2.fill();

    // Step 0: Dirt & gravel specks
    if (firstAidState.step === 0) {
      firstAidState.dirtSpots.forEach((s) => {
        if (s.cleaned) return;
        ctx2.fillStyle = "#451a03";
        ctx2.beginPath();
        ctx2.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx2.fill();
        ctx2.fillStyle = "#78350f";
        ctx2.beginPath();
        ctx2.arc(s.x - 1, s.y - 1, s.r * 0.55, 0, Math.PI * 2);
        ctx2.fill();
      });
    }

    // Step 1 & 2: Antiseptic soothing glow
    if (firstAidState.step >= 1) {
      firstAidState.antiSpots.forEach((s) => {
        if (s.applied) {
          ctx2.fillStyle = "rgba(56, 189, 248, 0.34)";
          ctx2.beginPath();
          ctx2.arc(s.x, s.y, 18, 0, Math.PI * 2);
          ctx2.fill();
        } else if (firstAidState.step === 1) {
          ctx2.strokeStyle = "rgba(253, 224, 71, 0.75)";
          ctx2.lineWidth = 1.5;
          ctx2.setLineDash([3, 3]);
          ctx2.beginPath();
          ctx2.arc(s.x, s.y, 9, 0, Math.PI * 2);
          ctx2.stroke();
          ctx2.setLineDash([]);
        }
      });
    }

    // Step 2: Bandage unrolling across the wound
    if (firstAidState.step === 2) {
      // Guide arrow
      if (firstAidState.bandageProgress < 0.95) {
        ctx2.strokeStyle = "rgba(255,255,255,0.45)";
        ctx2.lineWidth = 2;
        ctx2.setLineDash([6, 6]);
        ctx2.beginPath();
        ctx2.moveTo(85, 118);
        ctx2.lineTo(255, 118);
        ctx2.stroke();
        ctx2.setLineDash([]);
      }

      const bWidth = Math.max(0, firstAidState.bandageProgress * 184);
      if (bWidth > 4) {
        ctx2.fillStyle = "#f8fafc";
        ctx2.strokeStyle = "#cbd5e1";
        ctx2.lineWidth = 2;
        ctx2.beginPath();
        ctx2.roundRect(78, 86, bWidth, 64, 12);
        ctx2.fill();
        ctx2.stroke();

        // Sterile gauze center pad
        if (bWidth > 44) {
          ctx2.fillStyle = "#e2e8f0";
          ctx2.fillRect(114, 96, Math.min(112, bWidth - 40), 44);
        }
        // Green scout cross on bandage once mostly wrapped
        if (firstAidState.bandageProgress > 0.7) {
          ctx2.fillStyle = "#16a34a";
          ctx2.fillRect(166, 106, 8, 24);
          ctx2.fillRect(158, 114, 24, 8);
        }
      }
    }

    // Active tool cursor indicator
    if (firstAidState.pointerDown) {
      ctx2.fillStyle =
        firstAidState.step === 0
          ? "rgba(56, 189, 248, 0.35)"
          : firstAidState.step === 1
          ? "rgba(250, 204, 21, 0.35)"
          : "rgba(248, 250, 252, 0.45)";
      ctx2.beginPath();
      ctx2.arc(firstAidState.cursorX, firstAidState.cursorY, 22, 0, Math.PI * 2);
      ctx2.fill();
    }

    ctx2.restore();

    const pct = getFirstAidStepPct();
    if (faProgressBar) faProgressBar.style.width = `${pct}%`;
    if (faProgressPct) faProgressPct.textContent = `${pct}%`;
  }

  function applyFirstAidStroke(clientX, clientY) {
    if (!firstAidState || firstAidState.completed || !faCanvas) return;
    const rect = faCanvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * faCanvas.width;
    const y = ((clientY - rect.top) / rect.height) * faCanvas.height;
    firstAidState.cursorX = x;
    firstAidState.cursorY = y;

    if (firstAidState.step === 0) {
      firstAidState.dirtSpots.forEach((s) => {
        if (!s.cleaned && Math.hypot(s.x - x, s.y - y) < 26) {
          s.cleaned = true;
        }
      });
      if (getFirstAidStepPct() >= 100) {
        firstAidState.step = 1;
        playClickPop();
        showMapToast("💧 ¡Herida limpia! Ahora aplica el antiséptico 🧴", 2000);
        updateFirstAidHeader();
      }
    } else if (firstAidState.step === 1) {
      firstAidState.antiSpots.forEach((s) => {
        if (!s.applied && Math.hypot(s.x - x, s.y - y) < 26) {
          s.applied = true;
        }
      });
      if (getFirstAidStepPct() >= 100) {
        firstAidState.step = 2;
        playClickPop();
        showMapToast("🧴 ¡Desinfectada! Ahora desliza para colocar la venda 🩹", 2000);
        updateFirstAidHeader();
      }
    } else if (firstAidState.step === 2) {
      if (y > 68 && y < 168 && x > 70 && x < 275) {
        const norm = (x - 80) / 175;
        if (norm > firstAidState.bandageProgress) {
          firstAidState.bandageProgress = Math.min(1, Math.max(firstAidState.bandageProgress, norm));
        } else {
          // Also reward gentle back-and-forth wrapping motion
          firstAidState.bandageProgress = Math.min(1, firstAidState.bandageProgress + 0.025);
        }
      }
      if (firstAidState.bandageProgress >= 0.98) {
        firstAidState.bandageProgress = 1;
        firstAidState.completed = true;
        drawFirstAidCanvas();
        playSuccessFanfare();
        setTimeout(() => {
          if (faModal) faModal.classList.add("hidden");
          if (activeQuest && activeQuest.type === "cyclist") {
            showMapToast("🩹 ¡Excelente auxilio! El ciclista ya está estable y agradecido.", 3200);
            finishEventQuest(activeQuest.actor, "Primeros Auxilios Completos al Ciclista (3 Pasos)");
          }
        }, 420);
        return;
      }
    }

    drawFirstAidCanvas();
  }

  if (faCanvas) {
    faCanvas.addEventListener("pointerdown", (e) => {
      if (!firstAidState) return;
      faCanvas.setPointerCapture(e.pointerId);
      firstAidState.pointerDown = true;
      applyFirstAidStroke(e.clientX, e.clientY);
    });
    faCanvas.addEventListener("pointermove", (e) => {
      if (!firstAidState || !firstAidState.pointerDown) return;
      applyFirstAidStroke(e.clientX, e.clientY);
    });
    const endStroke = () => {
      if (!firstAidState) return;
      firstAidState.pointerDown = false;
      drawFirstAidCanvas();
    };
    faCanvas.addEventListener("pointerup", endStroke);
    faCanvas.addEventListener("pointercancel", endStroke);
  }

  // =========================================================================
  // FEATURE 3: 4 VARIED ELDER MISSIONS (NEVER REPETITIVE!)
  // =========================================================================
  function startElderQuest(actor, dToNpc) {
    // Rotate through the 4 elder mission variants without repeating the last one
    let vIdx = Math.floor(Math.random() * ELDER_VARIANTS.length);
    if (vIdx === lastElderVariantIdx) vIdx = (vIdx + 1) % ELDER_VARIANTS.length;
    lastElderVariantIdx = vIdx;
    const variant = ELDER_VARIANTS[vIdx];

    const housePos = pickFarWalkableSpot(actor.pos, 4.2, 8.2);
    const name = actor.displayName;

    if (variant === "pace_cross") {
      const beacon = createDestinationBeacon(housePos, `🏠 Casa de ${name}`, 0x22c55e);
      activeQuest = {
        actor,
        type: "elder",
        variant,
        phase: dToNpc <= 1.1 ? "escort" : "approach",
        housePos,
        targetBeacon: beacon,
        pausedForPace: false,
        customTitle: `Cruce Seguro y Acompañamiento a ${name}`,
      };
      updateElderBanner();
      if (dToNpc <= 1.1) {
        showMapToast(`🤝 Camina al ritmo tranquilo de ${name} hasta su casa (¡no te alejes mucho!).`, 3600);
      }
    } else if (variant === "pulperia_errand") {
      const pulperiaPos = pickFarWalkableSpot(actor.pos, 2.4, 4.8);
      const beacon = createDestinationBeacon(pulperiaPos, `🏪 Pulpería (Bolsa de ${name})`, 0xf59e0b);
      activeQuest = {
        actor,
        type: "elder",
        variant,
        phase: "errand_pickup",
        errandPos: pulperiaPos,
        housePos,
        targetBeacon: beacon,
        customTitle: `Recado en la Pulpería y Escolta para ${name}`,
      };
      updateElderBanner();
      showMapToast(`🏪 ${name} olvidó una bolsa en la Pulpería. ¡Recógela y luego acompáñale a casa!`, 3800);
    } else if (variant === "lost_glasses") {
      // Lost glasses near Parque El Bosque
      const campPos = getBaseCampPos();
      const glassesPos = findNearestWalkable(
        campPos.x + (Math.random() - 0.5) * 3.2,
        campPos.z + (Math.random() - 0.5) * 3.2,
        3.0
      );
      const beacon = createDestinationBeacon(glassesPos, `👓 Anteojos de ${name}`, 0x38bdf8);
      activeQuest = {
        actor,
        type: "elder",
        variant,
        phase: "find_item",
        itemPos: glassesPos,
        housePos,
        targetBeacon: beacon,
        customTitle: `Anteojos Encontrados y Ayuda a ${name}`,
      };
      updateElderBanner();
      showMapToast(`👓 ${name} perdió sus anteojos en Parque El Bosque. ¡Encuéntralos y llévaselos!`, 3800);
    } else {
      // pharmacy_delivery
      const pharmacyPos = pickFarWalkableSpot(actor.pos, 3.0, 5.8);
      const beacon = createDestinationBeacon(pharmacyPos, `💊 Farmacia (Receta de ${name})`, 0x38bdf8);
      activeQuest = {
        actor,
        type: "elder",
        variant,
        phase: "pharmacy_pickup",
        pharmacyPos,
        housePos,
        targetBeacon: beacon,
        customTitle: `Entrega de Medicamentos de Farmacia para ${name}`,
      };
      updateElderBanner();
      showMapToast(`💊 Recoge los medicamentos de ${name} en la Farmacia y entrégaselos.`, 3800);
    }
  }

  function updateElderBanner() {
    if (!activeQuest || activeQuest.type !== "elder" || !questBannerEl) return;
    const name = activeQuest.actor.displayName;
    const pPos = getPlayerPos();
    questBannerEl.classList.remove("hidden");

    const titleMap = {
      pace_cross: `👵 Cruce Seguro al Paso de ${name}`,
      pulperia_errand: `🏪 Recado de Pulpería con ${name}`,
      lost_glasses: `👓 Buscar Anteojos de ${name}`,
      pharmacy_delivery: `💊 Entrega de Farmacia para ${name}`,
    };
    questTitleEl.textContent = titleMap[activeQuest.variant] || `👵 Ayudando a ${name}`;

    const targetPos = activeQuest.targetBeacon ? activeQuest.targetBeacon.pos : activeQuest.housePos;
    const meters = Math.max(0, Math.round(Math.hypot(pPos.x - targetPos.x, pPos.z - targetPos.z) * 16.6));

    if (activeQuest.phase === "approach") {
      questStatusEl.textContent = `Acércate a ${name} para acompañarle con calma.`;
      questActionsEl.innerHTML = "";
    } else if (activeQuest.phase === "errand_pickup") {
      questStatusEl.textContent = `Paso 1/2: Recoge la bolsa olvidada en la Pulpería (~${meters} m)`;
      questActionsEl.innerHTML = `<button id="qb-elder-go-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🏪 Ir a Pulpería</button>`;
    } else if (activeQuest.phase === "find_item") {
      questStatusEl.textContent = `Paso 1/2: Busca los anteojos de ${name} en Parque El Bosque (~${meters} m)`;
      questActionsEl.innerHTML = `<button id="qb-elder-go-btn" class="btn-primary" style="width:auto;padding:5px 10px;">👓 Buscar en Parque</button>`;
    } else if (activeQuest.phase === "pharmacy_pickup") {
      questStatusEl.textContent = `Paso 1/2: Recoge la receta en la Farmacia del barrio (~${meters} m)`;
      questActionsEl.innerHTML = `<button id="qb-elder-go-btn" class="btn-primary" style="width:auto;padding:5px 10px;">💊 Ir a Farmacia</button>`;
    } else if (activeQuest.phase === "return_to_elder") {
      questStatusEl.textContent = `Paso 2/2: ¡Ya lo tienes! Regrésale la entrega a ${name} (~${meters} m)`;
      questActionsEl.innerHTML = `<button id="qb-elder-go-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🤝 Volver con ${name}</button>`;
    } else if (activeQuest.phase === "escort") {
      questStatusEl.textContent = activeQuest.pausedForPace
        ? `⚠️ Te alejaste mucho: acércate a ${name} para caminar a su paso (~${meters} m)`
        : `Acompañando a ${name} hasta su casa • Faltan ~${meters} m`;
      questActionsEl.innerHTML = `<button id="qb-elder-go-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🏠 Hacia su casa</button>`;
    }

    document.getElementById("qb-elder-go-btn")?.addEventListener("click", () => {
      walkPlayerTo(targetPos.x, targetPos.z, false);
    });
  }

  // =========================================================================
  // FEATURE 4: RECYCLING SORT MINIGAME (AFTER COLLECTING 5 3D TRASH PIECES)
  // =========================================================================
  function openRecycleSortMinigame() {
    if (!rcModal) return;
    recycleState = {
      items: [...RECYCLE_ITEMS].sort(() => Math.random() - 0.5),
      idx: 0,
      mistakes: 0,
    };
    if (rcFeedback) rcFeedback.classList.add("hidden");
    renderRecycleItem();
    rcModal.classList.remove("hidden");
  }

  function renderRecycleItem() {
    if (!recycleState) return;
    const item = recycleState.items[recycleState.idx];
    if (!item) return;
    if (rcItemIcon) rcItemIcon.textContent = item.icon;
    if (rcItemName) rcItemName.textContent = item.name;
    if (rcItemCount) rcItemCount.textContent = `Residuo ${recycleState.idx + 1} de ${recycleState.items.length}`;
  }

  if (rcBinsGrid) {
    rcBinsGrid.querySelectorAll("[data-bin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!recycleState) return;
        const item = recycleState.items[recycleState.idx];
        if (!item) return;
        const chosen = btn.dataset.bin;
        if (chosen === item.bin) {
          playClickPop();
          if (rcFeedback) {
            rcFeedback.className = "ev-mode-banner is-honor";
            rcFeedback.textContent = `✅ ¡Correcto! ${item.name} clasificado.`;
            rcFeedback.classList.remove("hidden");
          }
          recycleState.idx++;
          if (recycleState.idx >= recycleState.items.length) {
            playSuccessFanfare();
            setTimeout(() => {
              if (rcModal) rcModal.classList.add("hidden");
              if (activeQuest && activeQuest.type === "trash") {
                showMapToast("♻️ ¡Excelente clasificación! El lote quedó limpio y con estación de reciclaje.", 3200);
                finishEventQuest(activeQuest.actor, "Limpieza y Clasificación de Reciclaje (5 Residuos)");
              }
            }, 420);
          } else {
            renderRecycleItem();
          }
        } else {
          recycleState.mistakes++;
          if (rcFeedback) {
            rcFeedback.className = "ev-mode-banner is-media";
            rcFeedback.textContent = `💡 ${item.tip}`;
            rcFeedback.classList.remove("hidden");
          }
        }
      });
    });
  }

  // =========================================================================
  // FEATURE 5: 4-DAY REAL-TIME ROBLE DE SABANA TREE CARE MINIGAME
  // =========================================================================
  function openTreeCareMinigame(stageIndex) {
    if (!tcModal || !tcCanvas || !tcCtx) return;
    // Generate 14 interactive target zones for the current day's care task
    const targets = [];
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      const rad = 28 + (i % 3) * 18;
      targets.push({
        x: 170 + Math.cos(ang) * rad * 1.15,
        y: stageIndex === 3 ? 95 + Math.sin(ang) * rad * 0.7 : 158 + Math.sin(ang) * rad * 0.45,
        done: false,
      });
    }

    treeCareState = {
      stageIndex, // 0 = Day 1 weeds, 1 = Day 2 water, 2 = Day 3 guard/compost, 3 = Day 4 final bloom water
      targets,
      pointerDown: false,
      cursorX: 170,
      cursorY: 150,
      completed: false,
    };

    const meta = [
      { icon: "🌱", sub: "Día 1 de 4: Pasa el dedo o mouse para quitar la maleza del brote", badge: "🌿 Quitando maleza" },
      { icon: "💧", sub: "Día 2 de 4: Riega toda la base del Roble joven con el agua del campamento", badge: "💧 Regando raíz" },
      { icon: "🪵", sub: "Día 3 de 4: Coloca abono orgánico y el protector de madera alrededor", badge: "🪵 Protegiendo tronco" },
      { icon: "🌸", sub: "Día 4 de 4: ¡Riego final! Pasa el dedo sobre la copa para verlo florecer", badge: "🌸 Activando floración" },
    ][stageIndex] || { icon: "🌿", sub: "Cuida el Roble de Sabana", badge: "🌿 Cuidando" };

    if (tcIcon) tcIcon.textContent = meta.icon;
    if (tcSubtitle) tcSubtitle.textContent = meta.sub;
    if (tcToolBadge) tcToolBadge.textContent = meta.badge;
    if (tcDaysBar) {
      tcDaysBar.querySelectorAll("[data-tc-day]").forEach((pill) => {
        const idx = Number(pill.dataset.tcDay);
        pill.classList.toggle("active", idx === stageIndex);
        pill.classList.toggle("done", idx < stageIndex);
      });
    }

    tcModal.classList.remove("hidden");
    drawTreeCareCanvas();
  }

  function getTreeCarePct() {
    if (!treeCareState) return 0;
    const done = treeCareState.targets.filter((t) => t.done).length;
    return Math.round((done / treeCareState.targets.length) * 100);
  }

  function drawTreeCareCanvas() {
    if (!tcCtx || !tcCanvas || !treeCareState) return;
    const w = tcCanvas.width;
    const h = tcCanvas.height;
    const c = tcCtx;
    const st = treeCareState.stageIndex;
    const pct = getTreeCarePct() / 100;

    c.clearRect(0, 0, w, h);

    // Sky + soil background
    const sky = c.createLinearGradient(0, 0, 0, 150);
    sky.addColorStop(0, "#0f291e");
    sky.addColorStop(1, "#1e3a2f");
    c.fillStyle = sky;
    c.fillRect(0, 0, w, 155);

    c.fillStyle = st === 1 || st === 3 ? "#5c3a21" : "#6b4423";
    c.fillRect(0, 145, w, h - 145);

    // Trunk & Canopy growing with stageIndex
    const trunkH = 44 + st * 18;
    const trunkW = 12 + st * 5;
    c.fillStyle = "#7c4a26";
    c.fillRect(170 - trunkW / 2, 160 - trunkH, trunkW, trunkH);

    // Canopy
    const canopyR = 26 + st * 14;
    c.fillStyle = "#22c55e";
    c.beginPath();
    c.arc(170, 152 - trunkH, canopyR, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#4ade80";
    c.beginPath();
    c.arc(154, 146 - trunkH, canopyR * 0.72, 0, Math.PI * 2);
    c.arc(188, 148 - trunkH, canopyR * 0.68, 0, Math.PI * 2);
    c.fill();

    // Wooden guard if Day 3+
    if (st >= 2) {
      const alpha = st === 2 ? Math.max(0.2, pct) : 1;
      c.fillStyle = `rgba(180, 115, 45, ${alpha})`;
      c.fillRect(136, 132, 8, 36);
      c.fillRect(196, 132, 8, 36);
      c.fillRect(136, 144, 68, 6);
    }

    // Target visuals per day
    treeCareState.targets.forEach((t) => {
      if (st === 0) {
        if (!t.done) {
          c.fillStyle = "#84cc16";
          c.beginPath();
          c.moveTo(t.x - 8, t.y + 8);
          c.lineTo(t.x, t.y - 10);
          c.lineTo(t.x + 8, t.y + 8);
          c.fill();
        }
      } else if (st === 1) {
        if (t.done) {
          c.fillStyle = "rgba(56, 189, 248, 0.45)";
          c.beginPath();
          c.arc(t.x, t.y, 11, 0, Math.PI * 2);
          c.fill();
        } else {
          c.strokeStyle = "rgba(56, 189, 248, 0.7)";
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(t.x, t.y, 7, 0, Math.PI * 2);
          c.stroke();
        }
      } else if (st === 2) {
        if (t.done) {
          c.fillStyle = "rgba(217, 119, 6, 0.55)";
          c.beginPath();
          c.arc(t.x, t.y, 10, 0, Math.PI * 2);
          c.fill();
        } else {
          c.strokeStyle = "rgba(250, 204, 21, 0.7)";
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(t.x, t.y, 7, 0, Math.PI * 2);
          c.stroke();
        }
      } else if (st === 3) {
        if (t.done) {
          c.fillStyle = "#f472b6";
          c.beginPath();
          c.arc(t.x, t.y, 11, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = "#fbcfe8";
          c.beginPath();
          c.arc(t.x - 2, t.y - 2, 4, 0, Math.PI * 2);
          c.fill();
        } else {
          c.strokeStyle = "rgba(244, 114, 182, 0.75)";
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(t.x, t.y, 7, 0, Math.PI * 2);
          c.stroke();
        }
      }
    });

    if (treeCareState.pointerDown) {
      c.fillStyle = "rgba(255,255,255,0.28)";
      c.beginPath();
      c.arc(treeCareState.cursorX, treeCareState.cursorY, 22, 0, Math.PI * 2);
      c.fill();
    }

    const pctInt = Math.round(pct * 100);
    if (tcProgressBar) tcProgressBar.style.width = `${pctInt}%`;
    if (tcProgressPct) tcProgressPct.textContent = `${pctInt}%`;
  }

  function applyTreeCareStroke(clientX, clientY) {
    if (!treeCareState || treeCareState.completed || !tcCanvas) return;
    const rect = tcCanvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * tcCanvas.width;
    const y = ((clientY - rect.top) / rect.height) * tcCanvas.height;
    treeCareState.cursorX = x;
    treeCareState.cursorY = y;

    treeCareState.targets.forEach((t) => {
      if (!t.done && Math.hypot(t.x - x, t.y - y) < 26) {
        t.done = true;
      }
    });

    if (getTreeCarePct() >= 100) {
      treeCareState.completed = true;
      drawTreeCareCanvas();
      playSuccessFanfare();

      const cur = getTreeState() || { stage: 0, lastCareDate: null, treesBloomed: 0 };
      const nextStage = Math.min(4, (treeCareState.stageIndex || 0) + 1);
      const bloomedNow = nextStage === 4;
      const nextTreeState = {
        stage: nextStage,
        lastCareDate: todayDateKey(),
        treesBloomed: (cur.treesBloomed || 0) + (bloomedNow ? 1 : 0),
      };
      setTreeState(nextTreeState, false);
      syncTreeGrowthVisuals();

      setTimeout(() => {
        if (tcModal) tcModal.classList.add("hidden");
        const dayTitles = [
          "Día 1/4: Limpieza de Maleza del Roble de Sabana",
          "Día 2/4: Riego del Roble de Sabana Joven",
          "Día 3/4: Protector de Madera y Abono al Roble",
          "Día 4/4: 🌸 ¡Roble de Sabana en Plena Floración!",
        ];
        if (activeQuest && activeQuest.type === "sapling") {
          const actor = activeQuest.actor;
          showMapToast(
            bloomedNow
              ? "🌸 ¡El Roble de Sabana del grupo floreció por completo tras 4 días de cuidado!"
              : `🌿 ¡Cuidado del Día ${nextStage}/4 completado! Vuelve mañana para ver cómo sigue creciendo.`,
            4000
          );
          cleanupActiveQuestObjects();
          onStateChanged();
          onOpenValidationModal(actor.evt, actor.displayName, dayTitles[nextStage - 1]);
        }
      }, 420);
      return;
    }

    drawTreeCareCanvas();
  }

  if (tcCanvas) {
    tcCanvas.addEventListener("pointerdown", (e) => {
      if (!treeCareState) return;
      tcCanvas.setPointerCapture(e.pointerId);
      treeCareState.pointerDown = true;
      applyTreeCareStroke(e.clientX, e.clientY);
    });
    tcCanvas.addEventListener("pointermove", (e) => {
      if (!treeCareState || !treeCareState.pointerDown) return;
      applyTreeCareStroke(e.clientX, e.clientY);
    });
    const endTreeStroke = () => {
      if (!treeCareState) return;
      treeCareState.pointerDown = false;
      drawTreeCareCanvas();
    };
    tcCanvas.addEventListener("pointerup", endTreeStroke);
    tcCanvas.addEventListener("pointercancel", endTreeStroke);
  }

  function startEventQuest(actor) {
    const rem = getCooldownRemainingSec(actor.evt.id);
    if (rem > 0) {
      const mins = Math.floor(rem / 60);
      const secs = rem % 60;
      showMapToast(`⏳ Ya ayudaste en esta acción. Nuevo vecino disponible en ${mins}m ${secs}s`, 2600);
      return;
    }

    cleanupActiveQuestObjects();
    const pPos = getPlayerPos();
    const dToNpc = Math.hypot(pPos.x - actor.pos.x, pPos.z - actor.pos.z);

    const type = actor.evt.npcType;

    if (type === "dog") {
      if (dToNpc > 1.15) walkPlayerTo(actor.pos.x, actor.pos.z, true);
      startDogSearchQuest(actor, dToNpc);
    } else if (type === "elder") {
      if (dToNpc > 1.15) walkPlayerTo(actor.pos.x, actor.pos.z, true);
      startElderQuest(actor, dToNpc);
    } else if (type === "trash") {
      if (dToNpc > 1.1) walkPlayerTo(actor.pos.x, actor.pos.z, true);
      const colors = [0x38bdf8, 0xfef08a, 0x94a3b8, 0xfb7185, 0xa3e635];
      const trashPieces = [];
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        const tp = findNearestWalkable(
          actor.pos.x + Math.cos(ang) * 0.45,
          actor.pos.z + Math.sin(ang) * 0.45,
          1.2
        );
        const m = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.065, 0),
          new THREE.MeshStandardMaterial({ color: colors[i], emissive: colors[i], emissiveIntensity: 0.25 })
        );
        m.position.set(tp.x, tp.y + 0.06, tp.z);
        rootGroup.add(m);
        trashPieces.push({ pos: tp, mesh: m, collected: false });
      }
      activeQuest = { actor, type: "trash", trashPieces, collected: 0 };
      if (questBannerEl) {
        questBannerEl.classList.remove("hidden");
        questTitleEl.textContent = "♻️ Limpieza Física del Lote / Acera";
        questStatusEl.textContent = "Camina sobre los 5 residuos 3D para recogerlos (0 / 5)";
        questActionsEl.innerHTML = "";
      }
      showMapToast("♻️ ¡Camina encima de los 5 residuos brillantes para limpiar el lote!", 3000);
    } else if (type === "cyclist") {
      if (dToNpc > 1.25) walkPlayerTo(actor.pos.x, actor.pos.z, true);
      activeQuest = { actor, type: "cyclist", autoOpened: false };
      renderCyclistBanner();
      if (dToNpc <= 1.25) {
        activeQuest.autoOpened = true;
        openFirstAidMinigame();
      }
    } else if (type === "sapling") {
      const curTree = getTreeState() || { stage: 0, lastCareDate: null, treesBloomed: 0 };
      const today = todayDateKey();

      // Check daily progression lock (1 stage per real calendar day!)
      if (curTree.lastCareDate === today) {
        const msg =
          curTree.stage >= 4
            ? "🌸 ¡El Roble de Sabana floreció hoy! Mañana podrán adoptar un nuevo brote (o usa ⏩ Simular Día en ⚙️ Ajustes)."
            : `🌿 ¡Hoy ya cuidaron el Roble (Etapa ${curTree.stage}/4)! Vuelve mañana para la siguiente etapa (o usa ⏩ Simular Día en ⚙️ Ajustes).`;
        showMapToast(msg, 4600);
        return;
      }

      // If previous tree already bloomed on an earlier day, adopt a fresh sapling!
      let stage = curTree.stage || 0;
      if (stage >= 4) {
        stage = 0;
        setTreeState({ stage: 0, lastCareDate: null, treesBloomed: curTree.treesBloomed || 0 }, true);
        syncTreeGrowthVisuals();
      }

      // Day 2 (stage 1) & Day 4 (stage 3) require fetching water from Campamento Base first!
      const needsWater = stage === 1 || stage === 3;
      if (needsWater) {
        const campPos = getBaseCampPos();
        const waterBeacon = createDestinationBeacon(campPos, "💧 Recoger Agua Aquí", 0x38bdf8);
        activeQuest = { actor, type: "sapling", stage, hasWater: false, targetBeacon: waterBeacon };
        if (questBannerEl) {
          questBannerEl.classList.remove("hidden");
          questTitleEl.textContent = `🌿 Roble de Sabana — Día ${stage + 1} de 4`;
          questStatusEl.textContent = "Paso 1: Ve al Campamento Base en Parque El Bosque por agua 💧";
          questActionsEl.innerHTML = `<button id="qb-get-water-btn" class="btn-primary" style="width:auto;padding:5px 10px;">💧 Ir por Agua</button>`;
          document.getElementById("qb-get-water-btn")?.addEventListener("click", () => {
            walkPlayerTo(campPos.x, campPos.z, true);
          });
        }
        showMapToast(`💧 Día ${stage + 1}/4: Recoge agua en el Campamento Base para regar el Roble.`, 3400);
      } else {
        // Day 1 (clean weeds) or Day 3 (wooden guard & compost) -> walk to tree and open interactive care!
        if (dToNpc > 1.2) walkPlayerTo(actor.pos.x, actor.pos.z, true);
        activeQuest = { actor, type: "sapling", stage, hasWater: true, autoOpened: false };
        if (questBannerEl) {
          questBannerEl.classList.remove("hidden");
          questTitleEl.textContent = `🌿 Roble de Sabana — Día ${stage + 1} de 4`;
          questStatusEl.textContent =
            stage === 0
              ? "Acércate al brote para quitar la maleza con el dedo o mouse."
              : "Acércate al Roble para colocar el abono y protector de madera.";
          questActionsEl.innerHTML = `<button id="qb-care-tree-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🌿 Cuidar Ahora</button>`;
          document.getElementById("qb-care-tree-btn")?.addEventListener("click", () => {
            const p = getPlayerPos();
            if (Math.hypot(p.x - actor.pos.x, p.z - actor.pos.z) > 1.25) {
              walkPlayerTo(actor.pos.x, actor.pos.z, true);
              showMapToast("🌿 Acércate primero al Roble de Sabana", 1800);
              return;
            }
            openTreeCareMinigame(stage);
          });
        }
        if (dToNpc <= 1.2) {
          activeQuest.autoOpened = true;
          openTreeCareMinigame(stage);
        }
      }
    }
  }

  function renderCyclistBanner() {
    if (!activeQuest || activeQuest.type !== "cyclist" || !questBannerEl) return;
    questBannerEl.classList.remove("hidden");
    questTitleEl.textContent = "🩹 Primeros Auxilios — Minijuego 3 Pasos";
    questStatusEl.textContent = "Acércate al ciclista y abre el botiquín interactivo (Limpiar → Desinfectar → Vendar)";
    questActionsEl.innerHTML = `<button id="qb-open-fa-btn" class="btn-primary" style="width:auto;padding:5px 11px;">🩹 Abrir Botiquín</button>`;
    document.getElementById("qb-open-fa-btn")?.addEventListener("click", () => {
      const pPos = getPlayerPos();
      const d = Math.hypot(pPos.x - activeQuest.actor.pos.x, pPos.z - activeQuest.actor.pos.z);
      if (d > 1.35) {
        walkPlayerTo(activeQuest.actor.pos.x, activeQuest.actor.pos.z, true);
        showMapToast("🩹 Acércate primero al ciclista para abrir el botiquín", 2000);
        return;
      }
      openFirstAidMinigame();
    });
  }

  function finishEventQuest(actor, customTitle = null) {
    const evt = actor.evt;
    const inner = actor.mesh.userData.inner;
    if (inner && inner.userData.bloom) inner.userData.bloom.visible = true;
    if (inner && inner.userData.cleanBin) inner.userData.cleanBin.visible = true;
    if (inner && inner.userData.pile) inner.userData.pile.visible = false;

    const nextReady = Date.now() + EVENT_COOLDOWN_MS;
    actor.cooldownUntil = nextReady;
    setCooldownTimestamp(evt.id, nextReady);

    cleanupActiveQuestObjects();
    syncCooldownVisibility();
    onStateChanged();

    onOpenValidationModal(evt, actor.displayName, customTitle);
  }

  function update(dt, elapsed, playerPos) {
    if (Math.floor(elapsed) !== Math.floor(elapsed - dt)) {
      syncCooldownVisibility();
    }

    // Animate & project visible community NPCs
    actors.forEach((actor) => {
      if (!actor.mesh.visible) return;
      const inner = actor.mesh.userData.inner;
      if (inner) {
        if (actor.evt.npcType === "dog" && inner.userData.tail) {
          inner.userData.tail.rotation.y = Math.sin(elapsed * 12 + actor.phase) * 0.55;
        } else if (actor.evt.npcType === "elder" || actor.evt.npcType === "cyclist") {
          inner.position.y = Math.sin(elapsed * 2.5 + actor.phase) * 0.014;
        }
      }
      if (actor.mesh.userData.ring) {
        const pulse = 1 + Math.sin(elapsed * 3.5 + actor.phase) * 0.12;
        actor.mesh.userData.ring.scale.set(pulse, pulse, 1);
      }
      projectToScreen(actor.pos, actor.el, 0.28);
    });

    if (!activeQuest) return;

    if (activeQuest.targetBeacon) {
      activeQuest.targetBeacon.grp.rotation.y = elapsed * 1.5;
      projectToScreen(activeQuest.targetBeacon.pos, activeQuest.targetBeacon.el, 0.42);
    }

    // --- CYCLIST: auto-open First Aid minigame once Scout arrives ---
    if (activeQuest.type === "cyclist") {
      if (!activeQuest.autoOpened) {
        const d = Math.hypot(playerPos.x - activeQuest.actor.pos.x, playerPos.z - activeQuest.actor.pos.z);
        if (d <= 1.2) {
          activeQuest.autoOpened = true;
          openFirstAidMinigame();
        }
      }
      return;
    }

    // --- DOG: Investigative Neighborhood Search ---
    if (activeQuest.type === "dog") {
      const actor = activeQuest.actor;
      const dPlayerToNpc = Math.hypot(playerPos.x - actor.pos.x, playerPos.z - actor.pos.z);

      // Animate & gently stroll roaming neighbors
      activeQuest.neighbors.forEach((nb) => {
        const roamX = nb.origin.x + Math.cos(elapsed * 0.45 + nb.phase) * 0.42;
        const roamZ = nb.origin.z + Math.sin(elapsed * 0.38 + nb.phase) * 0.42;
        if (isWalkable(roamX, roamZ, 0.06)) {
          nb.pos.set(roamX, getWalkableGroundY(roamX, roamZ), roamZ);
          nb.mesh.position.copy(nb.pos);
        }
        if (nb.mesh.userData.inner) {
          nb.mesh.userData.inner.position.y = Math.sin(elapsed * 3.2 + nb.phase) * 0.012;
        }
        projectToScreen(nb.pos, nb.el, 0.34);
      });

      if (activeQuest.phase === "approach" && dPlayerToNpc < 0.95) {
        activeQuest.phase = "search";
        playClickPop();
        showMapToast(
          `🐶 ¡${actor.displayName} te sigue! Pregunta a los vecinos 💬 del barrio dónde vive su familia.`,
          3800
        );
        updateDogBanner();
      }

      if (activeQuest.phase === "search" || activeQuest.phase === "escort") {
        // Canela follows happily behind the Scout
        if (dPlayerToNpc > 0.36) {
          const followSpeed = 0.92 * dt;
          const dx = playerPos.x - actor.pos.x;
          const dz = playerPos.z - actor.pos.z;
          const nx = actor.pos.x + (dx / dPlayerToNpc) * followSpeed;
          const nz = actor.pos.z + (dz / dPlayerToNpc) * followSpeed;
          actor.pos.set(nx, getWalkableGroundY(nx, nz), nz);
          actor.mesh.position.copy(actor.pos);
          actor.mesh.rotation.y = Math.atan2(dx, dz);
        }

        const dToHouse = Math.hypot(
          playerPos.x - activeQuest.hiddenHousePos.x,
          playerPos.z - activeQuest.hiddenHousePos.z
        );

        // If player stumbles near the family's house while exploring, family recognizes Canela!
        if (!activeQuest.houseRevealed && dToHouse < 1.9) {
          revealDogHouse(`🎉 ¡La familia salió al portón y reconoció a ${actor.displayName}! Acércate a la casa.`);
        }

        if (activeQuest.houseRevealed) {
          const metersLeft = Math.max(0, Math.round(dToHouse * 16.6));
          if (questStatusEl) {
            questStatusEl.textContent = `¡Casa ubicada! Lleva a ${actor.displayName} con su familia • Faltan ~${metersLeft} m`;
          }
          if (dToHouse < 0.6) {
            showMapToast(`🎉 ¡${actor.displayName} se reunió feliz con su familia!`, 3200);
            finishEventQuest(actor, activeQuest.customTitle);
          }
        }
      }
      return;
    }

    // --- ELDER: 4 Varied Missions ---
    if (activeQuest.type === "elder") {
      const actor = activeQuest.actor;
      const dPlayerToNpc = Math.hypot(playerPos.x - actor.pos.x, playerPos.z - actor.pos.z);

      if (activeQuest.phase === "approach" && dPlayerToNpc < 0.95) {
        activeQuest.phase = "escort";
        playClickPop();
        showMapToast(`🤝 ¡${actor.displayName} camina contigo! Llévale a su ritmo hasta su casa.`, 3200);
        updateElderBanner();
      } else if (activeQuest.phase === "errand_pickup") {
        const dErrand = Math.hypot(playerPos.x - activeQuest.errandPos.x, playerPos.z - activeQuest.errandPos.z);
        if (dErrand < 0.7) {
          activeQuest.phase = "escort";
          replaceBeacon(activeQuest.housePos, `🏠 Casa de ${actor.displayName}`, 0x22c55e);
          playClickPop();
          showMapToast(`🛍️ ¡Bolsa recogida en la Pulpería! Ahora escolta a ${actor.displayName} hasta su casa.`, 3400);
          updateElderBanner();
        }
      } else if (activeQuest.phase === "find_item") {
        const dItem = Math.hypot(playerPos.x - activeQuest.itemPos.x, playerPos.z - activeQuest.itemPos.z);
        if (dItem < 0.7) {
          activeQuest.phase = "return_to_elder";
          replaceBeacon(actor.pos, `🤝 Entregar a ${actor.displayName}`, 0x22c55e);
          playClickPop();
          showMapToast(`👓 ¡Encontraste los anteojos! Llévaselos a ${actor.displayName}.`, 3200);
          updateElderBanner();
        }
      } else if (activeQuest.phase === "pharmacy_pickup") {
        const dPharm = Math.hypot(playerPos.x - activeQuest.pharmacyPos.x, playerPos.z - activeQuest.pharmacyPos.z);
        if (dPharm < 0.7) {
          activeQuest.phase = "return_to_elder";
          replaceBeacon(actor.pos, `🤝 Entregar a ${actor.displayName}`, 0x22c55e);
          playClickPop();
          showMapToast(`💊 ¡Receta lista! Entrégale los medicamentos a ${actor.displayName}.`, 3200);
          updateElderBanner();
        }
      } else if (activeQuest.phase === "return_to_elder") {
        if (dPlayerToNpc < 0.85) {
          if (activeQuest.variant === "lost_glasses") {
            // After returning glasses, also escort home!
            activeQuest.phase = "escort";
            replaceBeacon(activeQuest.housePos, `🏠 Casa de ${actor.displayName}`, 0x22c55e);
            playClickPop();
            showMapToast(`👓 ¡Qué alegría! ${actor.displayName} ya ve bien — acompáñale ahora hasta su casa.`, 3400);
            updateElderBanner();
          } else {
            showMapToast(`💊 ¡${actor.displayName} recibió sus medicamentos con mucha gratitud!`, 3200);
            finishEventQuest(actor, activeQuest.customTitle);
            return;
          }
        }
      }

      if (activeQuest.phase === "escort") {
        // Respectful pace mechanic on pace_cross variant: elder pauses if Scout runs too far ahead!
        const tooFar = activeQuest.variant === "pace_cross" && dPlayerToNpc > 1.45;
        if (tooFar !== activeQuest.pausedForPace) {
          activeQuest.pausedForPace = tooFar;
          if (tooFar) {
            showMapToast(`👵 ${actor.displayName}: "Espérame un poquito, voy más despacio..."`, 2600);
          }
          updateElderBanner();
        }

        if (!tooFar && dPlayerToNpc > 0.36) {
          const followSpeed = 0.62 * dt;
          const dx = playerPos.x - actor.pos.x;
          const dz = playerPos.z - actor.pos.z;
          const nx = actor.pos.x + (dx / dPlayerToNpc) * followSpeed;
          const nz = actor.pos.z + (dz / dPlayerToNpc) * followSpeed;
          actor.pos.set(nx, getWalkableGroundY(nx, nz), nz);
          actor.mesh.position.copy(actor.pos);
          actor.mesh.rotation.y = Math.atan2(dx, dz);
        }

        const housePos = activeQuest.housePos;
        const dToHouse = Math.hypot(playerPos.x - housePos.x, playerPos.z - housePos.z);
        const metersLeft = Math.max(0, Math.round(dToHouse * 16.6));
        if (questStatusEl && !tooFar) {
          questStatusEl.textContent = `Acompañando a ${actor.displayName} hasta su casa • Faltan ~${metersLeft} m`;
        }

        if (dToHouse < 0.6 && dPlayerToNpc < 1.5) {
          showMapToast(`🎉 ¡${actor.displayName} llegó sano y salvo a su casa!`, 3000);
          finishEventQuest(actor, activeQuest.customTitle);
        }
      }
      return;
    }

    // --- TRASH ---
    if (activeQuest.type === "trash") {
      activeQuest.trashPieces.forEach((piece) => {
        if (piece.collected) return;
        piece.mesh.rotation.y = elapsed * 2.4;
        const d = Math.hypot(playerPos.x - piece.pos.x, playerPos.z - piece.pos.z);
        if (d < 0.35) {
          piece.collected = true;
          piece.mesh.visible = false;
          activeQuest.collected++;
          playClickPop();
          if (questStatusEl) {
            questStatusEl.textContent = `Residuos recogidos: ${activeQuest.collected} / ${activeQuest.trashPieces.length}`;
          }
          showMapToast(`♻️ Residuo recogido (${activeQuest.collected}/${activeQuest.trashPieces.length})`, 1200);
          if (activeQuest.collected >= activeQuest.trashPieces.length) {
            if (questStatusEl) {
              questStatusEl.textContent = "¡Residuos recogidos! Ahora clasifícalos en los contenedores ♻️";
            }
            openRecycleSortMinigame();
          }
        }
      });
    } else if (activeQuest.type === "sapling") {
      if (!activeQuest.hasWater) {
        const campPos = activeQuest.targetBeacon.pos;
        if (Math.hypot(playerPos.x - campPos.x, playerPos.z - campPos.z) < 0.65) {
          activeQuest.hasWater = true;
          replaceBeacon(activeQuest.actor.pos, "🌿 Regar Roble Aquí", 0x22c55e);
          playClickPop();
          if (questStatusEl) {
            questStatusEl.textContent = "Paso 2: ¡Llevas agua! Vuelve al Roble de Sabana para regarlo 🌿";
          }
          questActionsEl.innerHTML = `<button id="qb-return-tree-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🌿 Volver al Árbol</button>`;
          document.getElementById("qb-return-tree-btn")?.addEventListener("click", () => {
            walkPlayerTo(activeQuest.actor.pos.x, activeQuest.actor.pos.z, true);
          });
          showMapToast("💧 ¡Agua recogida! Ahora llévala al Roble de Sabana", 2600);
        }
      } else if (!activeQuest.autoOpened) {
        const treePos = activeQuest.actor.pos;
        if (Math.hypot(playerPos.x - treePos.x, playerPos.z - treePos.z) < 0.85) {
          activeQuest.autoOpened = true;
          openTreeCareMinigame(activeQuest.stage || 0);
        }
      }
    }
  }

  return {
    initEvents,
    startEventQuestById: (evtId) => {
      const a = actors.find((x) => x.evt.id === evtId);
      if (a) startEventQuest(a);
    },
    getActorById: (evtId) => actors.find((x) => x.evt.id === evtId),
    getCooldownRemainingSec,
    cancelActiveQuest,
    syncCooldownVisibility,
    syncTreeGrowthVisuals,
    clearAllCooldowns,
    update,
  };
}
