import * as THREE from "three";

// --- FASE 2.5: COMUNIDAD VIVA 100% JUGABLE EN 3D + COOLDOWN ANTI-FARMEO ---
// Every neighborhood event is a real playable 3D quest on the 700x700m El Bosque map:
// 1) Elder (Doña Marta / Don José): visible shopping bags + cane -> escort all the way to their house 2-3 blocks away!
// 2) Lost Dog (Canela / Toby): wagging dog follows you -> escort home to their family!
// 3) Trash Lot: 5 physical 3D trash pieces to walk over & pick up -> turns into clean recycling bin!
// 4) Cyclist: 3-step PAS/First Aid action right beside the fallen bike!
// 5) Young Roble de Sabana: fetch water from Campamento Base -> return & water it to watch it grow & bloom pink!
// Anti-farming: Completed events enter a 3-minute cooldown (180s) before respawning in a new random street/park!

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
    getBaseCampPos,
    getCooldownMap,
    setCooldownTimestamp,
    onOpenValidationModal,
    onStateChanged,
  } = ctx;

  const rootGroup = new THREE.Group();
  scene.add(rootGroup);

  const actors = [];
  let activeQuest = null; // { actor, type, step, targetPos, targetMesh, targetLabel, trashPieces, hasWater }

  // Active Quest Banner (reuses minigame-banner when no minigame is running)
  const questBannerEl = document.getElementById("quest-banner");
  const questTitleEl = document.getElementById("qb-title");
  const questStatusEl = document.getElementById("qb-status");
  const questActionsEl = document.getElementById("qb-actions");
  const questCancelBtn = document.getElementById("qb-cancel-btn");

  if (questCancelBtn) {
    questCancelBtn.addEventListener("click", () => cancelActiveQuest(false));
  }

  function pickFarWalkableSpot(fromPos, minDist = 2.6, maxDist = 6.2) {
    const shuffled = [...RANDOM_STREET_SPOTS].sort(() => Math.random() - 0.5);
    for (const sp of shuffled) {
      const cand = findNearestWalkable(sp.x, sp.z, 3.0);
      const d = Math.hypot(cand.x - fromPos.x, cand.z - fromPos.z);
      if (d >= minDist && d <= maxDist) return cand;
    }
    // Fallback offset along street/park
    return findNearestWalkable(fromPos.x + 2.8, fromPos.z - 2.2, 4.0);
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

      // TWO clearly visible colorful grocery shopping bags!
      const bag1 = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.44, 0.24),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.7 })
      );
      bag1.position.set(-0.42, 0.46, 0.16);
      bag1.castShadow = true;
      const bag1Top = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.12, 0.2),
        new THREE.MeshStandardMaterial({ color: 0x22c55e }) // fresh veggies peeking out!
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
        new THREE.DodecahedronGeometry(0.09, 0),
        new THREE.MeshStandardMaterial({ color: 0xf472b6 })
      );
      bloom.position.y = 0.37;
      bloom.visible = false;
      g.userData.bloom = bloom;
      g.add(planter, stem, leaves, bloom);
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
    el.style.borderColor = "#4ade80";
    el.textContent = labelText;
    markersLayer.appendChild(el);
    return { grp, el, pos: pos.clone() };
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
        // Cooldown finished! Respawn this event at a FRESH random street/park in the 700x700m neighborhood!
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

    // If far away, walk Scout to the neighbor first!
    if (dToNpc > 1.1) {
      walkPlayerTo(actor.pos.x, actor.pos.z, true);
    }

    const type = actor.evt.npcType;

    if (type === "elder" || type === "dog") {
      // Pick their house 2-3 blocks away across streets!
      const housePos = pickFarWalkableSpot(actor.pos, 2.8, 6.0);
      const houseLabel = type === "elder" ? `🏠 Casa de ${actor.displayName}` : `🏠 Familia de ${actor.displayName}`;
      const beacon = createDestinationBeacon(housePos, houseLabel, 0x22c55e);

      activeQuest = {
        actor,
        type,
        phase: "approach", // "approach" -> once close -> "escort" -> arrive at house!
        targetBeacon: beacon,
      };

      if (questBannerEl) {
        questBannerEl.classList.remove("hidden");
        questTitleEl.textContent =
          type === "elder"
            ? `👵 Escolta Segura: ${actor.displayName} (con bolsas)`
            : `🐶 Rescate: Llevar a ${actor.displayName} a casa`;
        questStatusEl.textContent =
          dToNpc <= 1.1
            ? `¡Te sigue! Guíalo/a hasta ${houseLabel}`
            : `Acércate primero a ${actor.displayName} para acompañarlo/a`;
        questActionsEl.innerHTML = `<button id="qb-walk-house-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🧭 Caminar hacia ${houseLabel}</button>`;
        document.getElementById("qb-walk-house-btn")?.addEventListener("click", () => {
          walkPlayerTo(housePos.x, housePos.z, false);
        });
      }
      if (dToNpc <= 1.1) {
        activeQuest.phase = "escort";
        showMapToast(
          type === "elder"
            ? `🤝 Tomaste una bolsa de ${actor.displayName}. ¡Guíala con calma hasta su casa!`
            : `🐶 ¡${actor.displayName} te sigue feliz! Llévalo hasta su familia.`,
          3400
        );
      }
    } else if (type === "trash") {
      // Spawn 5 physical 3D trash items around the sidewalk/lot to collect!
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
      activeQuest = { actor, type: "cyclist", step: 0 };
      renderCyclistBanner();
    } else if (type === "sapling") {
      const campPos = getBaseCampPos();
      const waterBeacon = createDestinationBeacon(campPos, "💧 Recoger Agua Aquí", 0x38bdf8);
      activeQuest = { actor, type: "sapling", hasWater: false, targetBeacon: waterBeacon };
      if (questBannerEl) {
        questBannerEl.classList.remove("hidden");
        questTitleEl.textContent = "🌿 Riego de Roble de Sabana";
        questStatusEl.textContent = "Paso 1: Ve al Campamento Base en Parque El Bosque a recoger agua 💧";
        questActionsEl.innerHTML = `<button id="qb-get-water-btn" class="btn-primary" style="width:auto;padding:5px 10px;">💧 Ir por Agua</button>`;
        document.getElementById("qb-get-water-btn")?.addEventListener("click", () => {
          walkPlayerTo(campPos.x, campPos.z, true);
        });
      }
      showMapToast("💧 Ve primero al Campamento Base por agua y tráela al Roble de Sabana", 3200);
    }
  }

  function renderCyclistBanner() {
    if (!activeQuest || activeQuest.type !== "cyclist" || !questBannerEl) return;
    const steps = [
      { btn: "1️⃣ Asegurar escena y calmar", msg: "Paso 1/3: Acércate al ciclista y asegura la escena" },
      { btn: "2️⃣ Limpiar raspón con agua", msg: "Paso 2/3: Limpia la herida con agua limpia del botiquín" },
      { btn: "3️⃣ Colocar gasa limpia", msg: "Paso 3/3: Coloca gasa estéril para terminar el auxilio" },
    ];
    const cur = steps[activeQuest.step];
    questBannerEl.classList.remove("hidden");
    questTitleEl.textContent = "🩹 Primeros Auxilios — Protocolo PAS";
    questStatusEl.textContent = cur.msg;
    questActionsEl.innerHTML = `<button id="qb-pas-btn" class="btn-primary" style="width:auto;padding:5px 11px;">${cur.btn}</button>`;
    document.getElementById("qb-pas-btn")?.addEventListener("click", () => {
      const pPos = getPlayerPos();
      const d = Math.hypot(pPos.x - activeQuest.actor.pos.x, pPos.z - activeQuest.actor.pos.z);
      if (d > 1.25) {
        walkPlayerTo(activeQuest.actor.pos.x, activeQuest.actor.pos.z, true);
        showMapToast("🩹 Acércate primero al ciclista para aplicar el botiquín", 2000);
        return;
      }
      activeQuest.step++;
      if (activeQuest.step >= 3) {
        finishEventQuest(activeQuest.actor);
      } else {
        showMapToast("✅ Paso aplicado correctamente", 1400);
        renderCyclistBanner();
      }
    });
  }

  function finishEventQuest(actor) {
    const evt = actor.evt;
    const inner = actor.mesh.userData.inner;
    if (inner && inner.userData.bloom) inner.userData.bloom.visible = true;
    if (inner && inner.userData.cleanBin) inner.userData.cleanBin.visible = true;
    if (inner && inner.userData.pile) inner.userData.pile.visible = false;

    // Start 3-minute anti-farming cooldown!
    const nextReady = Date.now() + EVENT_COOLDOWN_MS;
    actor.cooldownUntil = nextReady;
    setCooldownTimestamp(evt.id, nextReady);

    cleanupActiveQuestObjects();
    syncCooldownVisibility();
    onStateChanged();

    // Open Honor Guía y Scout OR Real-World Evidence modal for final log & XP!
    onOpenValidationModal(evt, actor.displayName);
  }

  function update(dt, elapsed, playerPos) {
    // Periodically check if any cooled-down event is ready to respawn on a new street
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

    // Update active playable 3D quest!
    if (!activeQuest) return;

    if (activeQuest.targetBeacon) {
      activeQuest.targetBeacon.grp.rotation.y = elapsed * 1.5;
      projectToScreen(activeQuest.targetBeacon.pos, activeQuest.targetBeacon.el, 0.42);
    }

    if (activeQuest.type === "elder" || activeQuest.type === "dog") {
      const actor = activeQuest.actor;
      const dPlayerToNpc = Math.hypot(playerPos.x - actor.pos.x, playerPos.z - actor.pos.z);

      if (activeQuest.phase === "approach" && dPlayerToNpc < 0.85) {
        activeQuest.phase = "escort";
        showMapToast(
          activeQuest.type === "elder"
            ? `🤝 ¡${actor.displayName} camina contigo! Llévala hasta su casa marcada en verde`
            : `🐶 ¡${actor.displayName} te sigue! Guíalo hasta su familia`,
          3000
        );
      }

      if (activeQuest.phase === "escort") {
        // NPC follows smoothly behind the Scout across streets & sidewalks!
        if (dPlayerToNpc > 0.36) {
          const followSpeed = (activeQuest.type === "dog" ? 0.85 : 0.65) * dt;
          const dx = playerPos.x - actor.pos.x;
          const dz = playerPos.z - actor.pos.z;
          const nx = actor.pos.x + (dx / dPlayerToNpc) * followSpeed;
          const nz = actor.pos.z + (dz / dPlayerToNpc) * followSpeed;
          if (isWalkable(nx, nz, 0.04)) {
            actor.pos.set(nx, getWalkableGroundY(nx, nz), nz);
          } else {
            // Keep escort close without getting stuck on narrow corners
            actor.pos.set(nx, getWalkableGroundY(nx, nz), nz);
          }
          actor.mesh.position.copy(actor.pos);
          actor.mesh.rotation.y = Math.atan2(dx, dz);
        }

        const housePos = activeQuest.targetBeacon.pos;
        const dToHouse = Math.hypot(playerPos.x - housePos.x, playerPos.z - housePos.z);
        const metersLeft = Math.max(0, Math.round(dToHouse * 16.6));
        if (questStatusEl) {
          questStatusEl.textContent = `Escoltando a ${actor.displayName} hasta su casa • Faltan ~${metersLeft} m`;
        }

        if (dToHouse < 0.55) {
          showMapToast(`🎉 ¡${actor.displayName} llegó sano y salvo a su casa!`, 2800);
          finishEventQuest(actor);
        }
      }
    } else if (activeQuest.type === "trash") {
      activeQuest.trashPieces.forEach((piece) => {
        if (piece.collected) return;
        piece.mesh.rotation.y = elapsed * 2.4;
        const d = Math.hypot(playerPos.x - piece.pos.x, playerPos.z - piece.pos.z);
        if (d < 0.35) {
          piece.collected = true;
          piece.mesh.visible = false;
          activeQuest.collected++;
          if (questStatusEl) {
            questStatusEl.textContent = `Residuos recogidos: ${activeQuest.collected} / ${activeQuest.trashPieces.length}`;
          }
          showMapToast(`♻️ Residuo recogido (${activeQuest.collected}/${activeQuest.trashPieces.length})`, 1200);
          if (activeQuest.collected >= activeQuest.trashPieces.length) {
            finishEventQuest(activeQuest.actor);
          }
        }
      });
    } else if (activeQuest.type === "sapling") {
      if (!activeQuest.hasWater) {
        const campPos = activeQuest.targetBeacon.pos;
        if (Math.hypot(playerPos.x - campPos.x, playerPos.z - campPos.z) < 0.65) {
          activeQuest.hasWater = true;
          rootGroup.remove(activeQuest.targetBeacon.grp);
          activeQuest.targetBeacon.el.remove();
          activeQuest.targetBeacon = createDestinationBeacon(activeQuest.actor.pos, "🌿 Regar Árbol Aquí", 0x22c55e);
          if (questStatusEl) {
            questStatusEl.textContent = "Paso 2: ¡Llevas agua! Vuelve al Roble de Sabana para regarlo 🌿";
          }
          questActionsEl.innerHTML = `<button id="qb-return-tree-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🌿 Volver al Árbol</button>`;
          document.getElementById("qb-return-tree-btn")?.addEventListener("click", () => {
            walkPlayerTo(activeQuest.actor.pos.x, activeQuest.actor.pos.z, true);
          });
          showMapToast("💧 ¡Agua recogida! Ahora llévala al Roble de Sabana", 2600);
        }
      } else {
        const treePos = activeQuest.actor.pos;
        if (Math.hypot(playerPos.x - treePos.x, playerPos.z - treePos.z) < 0.6) {
          showMapToast("🌸 ¡El Roble de Sabana floreció gracias a tu cuidado!", 2800);
          finishEventQuest(activeQuest.actor);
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
    update,
  };
}
