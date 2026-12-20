import * as THREE from "three";
import { createCommunityMeshes } from "./community/communityMeshes.js";
import { createFirstAidMinigame } from "./community/firstAidMinigame.js";
import { createRecycleMinigame } from "./community/recycleMinigame.js";
import { createTreeCareMinigame } from "./community/treeCareMinigame.js";
import { createCommunityQuests } from "./community/communityQuests.js";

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
    isSafePedestrian = null,
    findNearestSidewalk = null,
  } = ctx;

  const rootGroup = new THREE.Group();
  scene.add(rootGroup);

  const actors = [];
  let activeQuest = null;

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

  const snapSidewalk = (x, z, r = 3.0) => (findNearestSidewalk || findNearestWalkable)(x, z, r);

  function pickFarWalkableSpot(fromPos, minDist = 3.2, maxDist = 7.5) {
    const shuffled = [...RANDOM_STREET_SPOTS].sort(() => Math.random() - 0.5);
    let bestCand = null;
    let bestDiff = Infinity;
    for (const sp of shuffled) {
      const cand = snapSidewalk(sp.x, sp.z, 3.0);
      const d = Math.hypot(cand.x - fromPos.x, cand.z - fromPos.z);
      if (d >= minDist && d <= maxDist) return cand;
      const diff = d < minDist ? minDist - d : d - maxDist;
      if (diff < bestDiff) {
        bestDiff = diff;
        bestCand = cand;
      }
    }
    return bestCand || snapSidewalk(fromPos.x + 5.2, fromPos.z - 4.4, 4.0);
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

  const getActiveQuest = () => activeQuest;
  const setActiveQuest = (q) => { activeQuest = q; };
  const communityShared = {
    AVATAR_SCALE, markersLayer, rootGroup, getActiveQuest,
    showMapToast, playClickPop, playSuccessFanfare,
    getTreeState, setTreeState, onOpenValidationModal, onStateChanged,
    faModal, faCanvas, faCtx, faStepIcon, faSubtitle, faToolBadge,
    faProgressBar, faProgressPct, faStepsBar,
    rcModal, rcItemIcon, rcItemName, rcItemCount, rcBinsGrid, rcFeedback,
    tcModal, tcCanvas, tcCtx, tcIcon, tcSubtitle, tcToolBadge,
    tcProgressBar, tcProgressPct, tcDaysBar, todayDateKey,
    setActiveQuest, pickFarWalkableSpot, findNearestWalkable, isWalkable, getWalkableGroundY,
    isSafePedestrian: isSafePedestrian || isWalkable,
    findNearestSidewalk: findNearestSidewalk || findNearestWalkable,
    computeCompassDirection, walkPlayerTo, getPlayerPos, getBaseCampPos, projectToScreen,
    questBannerEl, questTitleEl, questStatusEl, questActionsEl,
    cleanupActiveQuestObjects, finishEventQuest,
  };
  const { buildNeighborMesh, buildEventMesh, createDestinationBeacon, replaceBeacon } = createCommunityMeshes(communityShared);
  Object.assign(communityShared, { buildNeighborMesh, createDestinationBeacon, replaceBeacon });
  const { startDogSearchQuest, startElderQuest, updateDogQuest, updateElderQuest } = createCommunityQuests(communityShared);
  const firstAidMod = createFirstAidMinigame(communityShared);
  const openFirstAidMinigame = firstAidMod.open;
  const recycleMod = createRecycleMinigame(communityShared);
  const openRecycleSortMinigame = recycleMod.open;
  const treeCareMod = createTreeCareMinigame(communityShared);
  const openTreeCareMinigame = treeCareMod.open;

  function initEvents() {
    actors.length = 0;
    const cdMap = getCooldownMap();

    COMMUNITY_EVENTS.forEach((evt, idx) => {
      const pos = snapSidewalk(evt.worldPos.x, evt.worldPos.z, 4.5);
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
        const newPos = snapSidewalk(spot.x, spot.z, 3.5);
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
    firstAidMod.stop();
    recycleMod.stop();
    treeCareMod.stop();
    if (questBannerEl) questBannerEl.classList.add("hidden");
    activeQuest = null;
  }

  function cancelActiveQuest(silent = false) {
    if (!activeQuest) return;
    cleanupActiveQuestObjects();
    if (!silent) showMapToast("Misión comunitaria pausada — puedes retomarla cuando quieras", 2000);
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
        const tp = snapSidewalk(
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
      const isQuestActor = Boolean(activeQuest && activeQuest.actor === actor);
      projectToScreen(actor.pos, actor.el, 0.28, {
        kind: isQuestActor ? "mission" : "npc",
        clickable: true,
      });
    });

    if (!activeQuest) return;

    if (activeQuest.targetBeacon) {
      activeQuest.targetBeacon.grp.rotation.y = elapsed * 1.5;
      projectToScreen(activeQuest.targetBeacon.pos, activeQuest.targetBeacon.el, 0.42, {
        kind: "mission",
      });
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

    if (activeQuest.type === "dog") {
      updateDogQuest(dt, elapsed, playerPos);
      return;
    }

    if (activeQuest.type === "elder") {
      updateElderQuest(dt, elapsed, playerPos);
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
    getSolidActors: () => actors.filter((x) => x.mesh && x.mesh.visible && x.pos),
    getCooldownRemainingSec,
    cancelActiveQuest,
    syncCooldownVisibility,
    syncTreeGrowthVisuals,
    clearAllCooldowns,
    update,
  };
}
