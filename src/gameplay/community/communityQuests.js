import { DEFAULT_SIDEWALK_Y } from "../../config/constants.js";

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

const NEIGHBOR_POOL = [
  { name: "Doña Ana", shirt: 0xe11d48 },
  { name: "Don Carlos", shirt: 0x2563eb },
  { name: "Sofía (Vecina)", shirt: 0x9333ea },
  { name: "Luis (Pulpero)", shirt: 0xd97706 },
  { name: "Doña Elena", shirt: 0x059669 },
  { name: "Andrés", shirt: 0x0284c7 },
];

const ELDER_VARIANTS = ["pace_cross", "pulperia_errand", "lost_glasses", "pharmacy_delivery"];

export function createCommunityQuests(shared) {
  const { rootGroup, markersLayer, getActiveQuest, setActiveQuest, pickFarWalkableSpot, findNearestWalkable, isWalkable, isSafePedestrian, findNearestSidewalk, getWalkableGroundY, computeCompassDirection, buildNeighborMesh, createDestinationBeacon, replaceBeacon, showMapToast, playClickPop, playSuccessFanfare, walkPlayerTo, getPlayerPos, getBaseCampPos, projectToScreen, questBannerEl, questTitleEl, questStatusEl, questActionsEl, finishEventQuest } = shared;
  let lastElderVariantIdx = -1;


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
        const cand = (findNearestSidewalk || findNearestWalkable)(sp.x, sp.z, 3.0);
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
        chosen = (findNearestSidewalk || findNearestWalkable)(actor.pos.x + Math.cos(ang) * 3.8, actor.pos.z + Math.sin(ang) * 3.8, 3.5);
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

    setActiveQuest({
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
    });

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
    if (!getActiveQuest() || getActiveQuest().type !== "dog" || !questBannerEl) return;
    const actor = getActiveQuest().actor;
    questBannerEl.classList.remove("hidden");
    questTitleEl.textContent = `🐶 Buscando a la familia de ${actor.displayName}`;

    if (getActiveQuest().phase === "approach") {
      questStatusEl.textContent = `Acércate primero a ${actor.displayName} para que te siga.`;
      questActionsEl.innerHTML = "";
    } else if (!getActiveQuest().houseRevealed) {
      questStatusEl.textContent =
        lastClueText ||
        `Pistas útiles: ${getActiveQuest().cluesFound}/${getActiveQuest().cluesNeeded} • Toca a los vecinos 💬 del barrio para preguntarles.`;
      const unasked = getActiveQuest().neighbors.find((n) => !n.asked);
      questActionsEl.innerHTML = unasked
        ? `<button id="qb-ask-next-btn" class="btn-primary" style="width:auto;padding:5px 10px;">💬 Ir donde ${unasked.name}</button>`
        : "";
      document.getElementById("qb-ask-next-btn")?.addEventListener("click", () => {
        if (unasked) walkPlayerTo(unasked.pos.x, unasked.pos.z, true);
      });
    } else {
      const pPos = getPlayerPos();
      const d = Math.hypot(pPos.x - getActiveQuest().hiddenHousePos.x, pPos.z - getActiveQuest().hiddenHousePos.z);
      const meters = Math.max(0, Math.round(d * 16.6));
      questStatusEl.textContent = `¡Casa ubicada! Lleva a ${actor.displayName} con su familia • Faltan ~${meters} m`;
      questActionsEl.innerHTML = `<button id="qb-walk-house-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🏠 Ir a la Casa</button>`;
      document.getElementById("qb-walk-house-btn")?.addEventListener("click", () => {
        walkPlayerTo(getActiveQuest().hiddenHousePos.x, getActiveQuest().hiddenHousePos.z, false);
      });
    }
  }

  function revealDogHouse(reasonMsg) {
    if (!getActiveQuest() || getActiveQuest().type !== "dog" || getActiveQuest().houseRevealed) return;
    getActiveQuest().houseRevealed = true;
    getActiveQuest().phase = "escort";
    const actor = getActiveQuest().actor;
    replaceBeacon(getActiveQuest().hiddenHousePos, `🏠 Familia de ${actor.displayName}`, 0x22c55e);
    playSuccessFanfare();
    showMapToast(reasonMsg, 4200);
    updateDogBanner();
  }

  function handleAskNeighbor(nb) {
    if (!getActiveQuest() || getActiveQuest().type !== "dog") return;
    const pPos = getPlayerPos();
    const d = Math.hypot(pPos.x - nb.pos.x, pPos.z - nb.pos.z);

    if (getActiveQuest().phase === "approach") {
      walkPlayerTo(getActiveQuest().actor.pos.x, getActiveQuest().actor.pos.z, true);
      showMapToast(`🐶 Primero acércate a ${getActiveQuest().actor.displayName} para llevarlo contigo.`, 2600);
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

    const dogName = getActiveQuest().actor.displayName;
    if (!nb.knows) {
      const noReplies = [
        `Lo siento, no he visto a nadie buscando a ${dogName} por esta cuadra. Pregúntale a otro vecino.`,
        `Mmm no conozco a esa perrita, pero vi más vecinos hablando por las otras calles.`,
        `Por aquí no ha pasado nadie buscando mascotas hoy. ¡Prueba preguntar más allá!`,
      ];
      nb.lastReply = noReplies[Math.floor(Math.random() * noReplies.length)];
      showMapToast(`💬 ${nb.name}: "${nb.lastReply}"`, 4000);
      updateDogBanner(`❌ ${nb.name} no sabía. Pistas útiles: ${getActiveQuest().cluesFound}/${getActiveQuest().cluesNeeded}`);
      return;
    }

    // Helpful clue with REAL compass + relative left/right + distance!
    getActiveQuest().cluesFound++;
    const dir = computeCompassDirection(nb.pos, getActiveQuest().hiddenHousePos);

    if (getActiveQuest().cluesFound >= getActiveQuest().cluesNeeded) {
      nb.lastReply = `¡Claro que sí! Son mis vecinos, viven hacia ${dir.cardinal} (${dir.relative}, a ~${dir.distMeters} m). ¡Ya te marco su casa en el mapa!`;
      revealDogHouse(`💡 ${nb.name}: "${nb.lastReply}"`);
    } else {
      nb.lastReply = `¡Sí! Hace un rato pasó una familia buscando a ${dogName} hacia ${dir.cardinal} (${dir.relative}, como a ${dir.distMeters} m). Pregunta por ese rumbo.`;
      showMapToast(`💡 ${nb.name}: "${nb.lastReply}"`, 4600);
      updateDogBanner(`💡 Pista (${getActiveQuest().cluesFound}/${getActiveQuest().cluesNeeded}): Hacia ${dir.cardinal} (${dir.relative}, ~${dir.distMeters} m)`);
    }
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
      setActiveQuest({
        actor,
        type: "elder",
        variant,
        phase: dToNpc <= 1.1 ? "escort" : "approach",
        housePos,
        targetBeacon: beacon,
        pausedForPace: false,
        customTitle: `Cruce Seguro y Acompañamiento a ${name}`,
      });
      updateElderBanner();
      if (dToNpc <= 1.1) {
        showMapToast(`🤝 Camina al ritmo tranquilo de ${name} hasta su casa (¡no te alejes mucho!).`, 3600);
      }
    } else if (variant === "pulperia_errand") {
      const pulperiaPos = pickFarWalkableSpot(actor.pos, 2.4, 4.8);
      const beacon = createDestinationBeacon(pulperiaPos, `🏪 Pulpería (Bolsa de ${name})`, 0xf59e0b);
      setActiveQuest({
        actor,
        type: "elder",
        variant,
        phase: "errand_pickup",
        errandPos: pulperiaPos,
        housePos,
        targetBeacon: beacon,
        customTitle: `Recado en la Pulpería y Escolta para ${name}`,
      });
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
      setActiveQuest({
        actor,
        type: "elder",
        variant,
        phase: "find_item",
        itemPos: glassesPos,
        housePos,
        targetBeacon: beacon,
        customTitle: `Anteojos Encontrados y Ayuda a ${name}`,
      });
      updateElderBanner();
      showMapToast(`👓 ${name} perdió sus anteojos en Parque El Bosque. ¡Encuéntralos y llévaselos!`, 3800);
    } else {
      // pharmacy_delivery
      const pharmacyPos = pickFarWalkableSpot(actor.pos, 3.0, 5.8);
      const beacon = createDestinationBeacon(pharmacyPos, `💊 Farmacia (Receta de ${name})`, 0x38bdf8);
      setActiveQuest({
        actor,
        type: "elder",
        variant,
        phase: "pharmacy_pickup",
        pharmacyPos,
        housePos,
        targetBeacon: beacon,
        customTitle: `Entrega de Medicamentos de Farmacia para ${name}`,
      });
      updateElderBanner();
      showMapToast(`💊 Recoge los medicamentos de ${name} en la Farmacia y entrégaselos.`, 3800);
    }
  }

  function updateElderBanner() {
    if (!getActiveQuest() || getActiveQuest().type !== "elder" || !questBannerEl) return;
    const name = getActiveQuest().actor.displayName;
    const pPos = getPlayerPos();
    questBannerEl.classList.remove("hidden");

    const titleMap = {
      pace_cross: `👵 Cruce Seguro al Paso de ${name}`,
      pulperia_errand: `🏪 Recado de Pulpería con ${name}`,
      lost_glasses: `👓 Buscar Anteojos de ${name}`,
      pharmacy_delivery: `💊 Entrega de Farmacia para ${name}`,
    };
    questTitleEl.textContent = titleMap[getActiveQuest().variant] || `👵 Ayudando a ${name}`;

    const targetPos = getActiveQuest().targetBeacon ? getActiveQuest().targetBeacon.pos : getActiveQuest().housePos;
    const meters = Math.max(0, Math.round(Math.hypot(pPos.x - targetPos.x, pPos.z - targetPos.z) * 16.6));

    if (getActiveQuest().phase === "approach") {
      questStatusEl.textContent = `Acércate a ${name} para acompañarle con calma.`;
      questActionsEl.innerHTML = "";
    } else if (getActiveQuest().phase === "errand_pickup") {
      questStatusEl.textContent = `Paso 1/2: Recoge la bolsa olvidada en la Pulpería (~${meters} m)`;
      questActionsEl.innerHTML = `<button id="qb-elder-go-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🏪 Ir a Pulpería</button>`;
    } else if (getActiveQuest().phase === "find_item") {
      questStatusEl.textContent = `Paso 1/2: Busca los anteojos de ${name} en Parque El Bosque (~${meters} m)`;
      questActionsEl.innerHTML = `<button id="qb-elder-go-btn" class="btn-primary" style="width:auto;padding:5px 10px;">👓 Buscar en Parque</button>`;
    } else if (getActiveQuest().phase === "pharmacy_pickup") {
      questStatusEl.textContent = `Paso 1/2: Recoge la receta en la Farmacia del barrio (~${meters} m)`;
      questActionsEl.innerHTML = `<button id="qb-elder-go-btn" class="btn-primary" style="width:auto;padding:5px 10px;">💊 Ir a Farmacia</button>`;
    } else if (getActiveQuest().phase === "return_to_elder") {
      questStatusEl.textContent = `Paso 2/2: ¡Ya lo tienes! Regrésale la entrega a ${name} (~${meters} m)`;
      questActionsEl.innerHTML = `<button id="qb-elder-go-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🤝 Volver con ${name}</button>`;
    } else if (getActiveQuest().phase === "escort") {
      questStatusEl.textContent = getActiveQuest().pausedForPace
        ? `⚠️ Te alejaste mucho: acércate a ${name} para caminar a su paso (~${meters} m)`
        : `Acompañando a ${name} hasta su casa • Faltan ~${meters} m`;
      questActionsEl.innerHTML = `<button id="qb-elder-go-btn" class="btn-primary" style="width:auto;padding:5px 10px;">🏠 Hacia su casa</button>`;
    }

    document.getElementById("qb-elder-go-btn")?.addEventListener("click", () => {
      walkPlayerTo(targetPos.x, targetPos.z, false);
    });
  }


  function updateDogQuest(dt, elapsed, playerPos) {
    const actor = getActiveQuest().actor;
    const dPlayerToNpc = Math.hypot(playerPos.x - actor.pos.x, playerPos.z - actor.pos.z);

    // Animate & gently stroll roaming neighbors
    getActiveQuest().neighbors.forEach((nb) => {
      const roamX = nb.origin.x + Math.cos(elapsed * 0.45 + nb.phase) * 0.36;
      const roamZ = nb.origin.z + Math.sin(elapsed * 0.38 + nb.phase) * 0.36;
      if ((isSafePedestrian || isWalkable)(roamX, roamZ, 0.06)) {
        nb.pos.set(roamX, Math.max(getWalkableGroundY(roamX, roamZ), DEFAULT_SIDEWALK_Y), roamZ);
        nb.mesh.position.copy(nb.pos);
      }
      if (nb.mesh.userData.inner) {
        nb.mesh.userData.inner.position.y = Math.sin(elapsed * 3.2 + nb.phase) * 0.012;
      }
      projectToScreen(nb.pos, nb.el, 0.34, {
        kind: "npc",
        clickable: true,
        priorityBoost: !nb.asked,
      });
    });

    if (getActiveQuest().phase === "approach" && dPlayerToNpc < 0.95) {
      getActiveQuest().phase = "search";
      playClickPop();
      showMapToast(
        `🐶 ¡${actor.displayName} te sigue! Pregunta a los vecinos 💬 del barrio dónde vive su familia.`,
        3800
      );
      updateDogBanner();
    }

    if (getActiveQuest().phase === "search" || getActiveQuest().phase === "escort") {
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
        playerPos.x - getActiveQuest().hiddenHousePos.x,
        playerPos.z - getActiveQuest().hiddenHousePos.z
      );

      // If player stumbles near the family's house while exploring, family recognizes Canela!
      if (!getActiveQuest().houseRevealed && dToHouse < 1.9) {
        revealDogHouse(`🎉 ¡La familia salió al portón y reconoció a ${actor.displayName}! Acércate a la casa.`);
      }

      if (getActiveQuest().houseRevealed) {
        const metersLeft = Math.max(0, Math.round(dToHouse * 16.6));
        if (questStatusEl) {
          questStatusEl.textContent = `¡Casa ubicada! Lleva a ${actor.displayName} con su familia • Faltan ~${metersLeft} m`;
        }
        if (dToHouse < 0.6) {
          showMapToast(`🎉 ¡${actor.displayName} se reunió feliz con su familia!`, 3200);
          finishEventQuest(actor, getActiveQuest().customTitle);
        }
      }
    }
    return;
  }

  function updateElderQuest(dt, elapsed, playerPos) {
    const actor = getActiveQuest().actor;
    const dPlayerToNpc = Math.hypot(playerPos.x - actor.pos.x, playerPos.z - actor.pos.z);

    if (getActiveQuest().phase === "approach" && dPlayerToNpc < 0.95) {
      getActiveQuest().phase = "escort";
      playClickPop();
      showMapToast(`🤝 ¡${actor.displayName} camina contigo! Llévale a su ritmo hasta su casa.`, 3200);
      updateElderBanner();
    } else if (getActiveQuest().phase === "errand_pickup") {
      const dErrand = Math.hypot(playerPos.x - getActiveQuest().errandPos.x, playerPos.z - getActiveQuest().errandPos.z);
      if (dErrand < 0.7) {
        getActiveQuest().phase = "escort";
        replaceBeacon(getActiveQuest().housePos, `🏠 Casa de ${actor.displayName}`, 0x22c55e);
        playClickPop();
        showMapToast(`🛍️ ¡Bolsa recogida en la Pulpería! Ahora escolta a ${actor.displayName} hasta su casa.`, 3400);
        updateElderBanner();
      }
    } else if (getActiveQuest().phase === "find_item") {
      const dItem = Math.hypot(playerPos.x - getActiveQuest().itemPos.x, playerPos.z - getActiveQuest().itemPos.z);
      if (dItem < 0.7) {
        getActiveQuest().phase = "return_to_elder";
        replaceBeacon(actor.pos, `🤝 Entregar a ${actor.displayName}`, 0x22c55e);
        playClickPop();
        showMapToast(`👓 ¡Encontraste los anteojos! Llévaselos a ${actor.displayName}.`, 3200);
        updateElderBanner();
      }
    } else if (getActiveQuest().phase === "pharmacy_pickup") {
      const dPharm = Math.hypot(playerPos.x - getActiveQuest().pharmacyPos.x, playerPos.z - getActiveQuest().pharmacyPos.z);
      if (dPharm < 0.7) {
        getActiveQuest().phase = "return_to_elder";
        replaceBeacon(actor.pos, `🤝 Entregar a ${actor.displayName}`, 0x22c55e);
        playClickPop();
        showMapToast(`💊 ¡Receta lista! Entrégale los medicamentos a ${actor.displayName}.`, 3200);
        updateElderBanner();
      }
    } else if (getActiveQuest().phase === "return_to_elder") {
      if (dPlayerToNpc < 0.85) {
        if (getActiveQuest().variant === "lost_glasses") {
          // After returning glasses, also escort home!
          getActiveQuest().phase = "escort";
          replaceBeacon(getActiveQuest().housePos, `🏠 Casa de ${actor.displayName}`, 0x22c55e);
          playClickPop();
          showMapToast(`👓 ¡Qué alegría! ${actor.displayName} ya ve bien — acompáñale ahora hasta su casa.`, 3400);
          updateElderBanner();
        } else {
          showMapToast(`💊 ¡${actor.displayName} recibió sus medicamentos con mucha gratitud!`, 3200);
          finishEventQuest(actor, getActiveQuest().customTitle);
          return;
        }
      }
    }

    if (getActiveQuest().phase === "escort") {
      // Respectful pace mechanic on pace_cross variant: elder pauses if Scout runs too far ahead!
      const tooFar = getActiveQuest().variant === "pace_cross" && dPlayerToNpc > 1.45;
      if (tooFar !== getActiveQuest().pausedForPace) {
        getActiveQuest().pausedForPace = tooFar;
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

      const housePos = getActiveQuest().housePos;
      const dToHouse = Math.hypot(playerPos.x - housePos.x, playerPos.z - housePos.z);
      const metersLeft = Math.max(0, Math.round(dToHouse * 16.6));
      if (questStatusEl && !tooFar) {
        questStatusEl.textContent = `Acompañando a ${actor.displayName} hasta su casa • Faltan ~${metersLeft} m`;
      }

      if (dToHouse < 0.6 && dPlayerToNpc < 1.5) {
        showMapToast(`🎉 ¡${actor.displayName} llegó sano y salvo a su casa!`, 3000);
        finishEventQuest(actor, getActiveQuest().customTitle);
      }
    }
    return;
  }

  return { startDogSearchQuest, startElderQuest, updateDogQuest, updateElderQuest };
}
