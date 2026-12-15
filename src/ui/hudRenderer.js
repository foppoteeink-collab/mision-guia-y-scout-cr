import * as THREE from "three";
import {
  BRANCH_COLORS, BRANCH_LABELS, BRANCH_MISSIONS, COMMUNITY_EVENTS, ERAS, GROUP_MISSIONS, SIMULATED_PEERS, ZONES,
} from "../data/worldData.js";
import { isAudioMuted, playClickPop, toggleAudioMute } from "../audio/soundEngine.js";
import { session, state, saveGroupState, getCurrentEra, getActiveScarfColors } from "../state/groupStore.js";
import {
  rt, playerPos, remotePlayers, peerActors, zoneWorldPositions, zoneCampProps,
  updateExplorePercentage, syncCampUpgrades, syncCommunityEventVisuals,
} from "../state/runtime.js";
import { pushGroupUpdate, reviewBitacoraEntry } from "../network/multiplayerClient.js";
import { openEvidenceModal } from "./evidenceModal.js";
import { walkPlayerTo } from "../controls/inputController.js";
import {
  showMapToast, sidePanel, togglePanelBtn, scopeIndividualEl, scopeBranchEl, scopeGroupEl,
  scopeCommunityEl, hudGroupTag, hudPlayerSubtitle, eraNameEl, xpDisplayEl, communityDisplayEl,
  badgesDisplayEl, zonePillsEl, missionDetailEl, techTreeListEl, peersListEl, badgesGridEl,
  settingsProfileSummaryEl, settingsSoundBtn, settingsFogBtn, settingsFsBtn, demoRolePillEl,
  demoToolsHintEl, demoNextDayBtn, demoClearCooldownsBtn, scarfPrimaryInput, scarfBorderInput,
  impactGridEl, bitacoraHintEl, bitacoraListEl, copyImpactBtn, exploreDisplayEl,
  bitacoraFiltersEl, toggleSoundBtn,
} from "./domRefs.js";

// --- UI RENDERING: HUD, TABS, BITÁCORA, IMPACTO, AJUSTES & HERRAMIENTAS DEMO ---
export function setMissionScope(scope) {
  rt.activeMissionScope = scope;
  document.querySelectorAll(".scope-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.scope === scope);
  });
  scopeIndividualEl.classList.toggle("hidden", scope !== "individual");
  scopeBranchEl.classList.toggle("hidden", scope !== "branch");
  scopeGroupEl.classList.toggle("hidden", scope !== "group");
  scopeCommunityEl.classList.toggle("hidden", scope !== "community");
}

export function selectZone(zoneId) {
  rt.selectedZoneId = zoneId;
  switchTab("missions");
  renderAllUI();
}

export function switchTab(tabName) {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  document.querySelectorAll(".panel-body").forEach((body) => {
    body.classList.toggle("hidden", body.id !== `tab-${tabName}`);
  });
}

export function renderAllUI() {
  hudGroupTag.textContent = `Grupo ${session.groupNumber}`;
  const avatarLabel = session.avatarType === "guia" ? "⚜️ Guía" : "🏕️ Scout";
  const roleLabel = session.role === "dirigente" ? " • 🧭 Dirigente" : "";
  hudPlayerSubtitle.textContent = `${avatarLabel}${roleLabel} • ${BRANCH_LABELS[session.branch]}`;
  document.getElementById("group-panel-title").textContent = `Grupo ${session.groupNumber} — Compañeros y Logros`;

  const era = getCurrentEra();
  eraNameEl.textContent = era.name;
  xpDisplayEl.textContent = `${state.xp} XP`;
  if (communityDisplayEl) communityDisplayEl.textContent = `${state.communityPoints || 0} pts`;
  badgesDisplayEl.textContent = `${state.completedZones.length} / ${ZONES.length}`;
  updateExplorePercentage();

  zonePillsEl.innerHTML = "";
  ZONES.forEach((z) => {
    const btn = document.createElement("button");
    btn.className = `zone-pill ${z.id === rt.selectedZoneId ? "active" : ""}`;
    const doneMark = state.completedZones.includes(z.id) ? " ✓" : "";
    btn.textContent = `${z.icon} ${z.badgeName}${doneMark}`;
    btn.addEventListener("click", () => {
      selectZone(z.id);
      const wp = zoneWorldPositions.get(z.id);
      if (wp) walkPlayerTo(wp.x, wp.z, false);
    });
    zonePillsEl.appendChild(btn);
  });

  const zone = ZONES.find((z) => z.id === rt.selectedZoneId) || ZONES[0];
  document.getElementById("zone-icon").textContent = zone.icon;
  document.getElementById("zone-title").textContent = zone.title;
  document.getElementById("zone-desc").textContent = zone.desc;

  const mission = zone.missionsByBranch[session.branch];
  const isCompleted = state.completedZones.includes(zone.id);
  const isLocked = state.xp < zone.requiredXp && !isCompleted;
  const stepKey = `${zone.id}_${session.branch}`;
  const checked = state.checkedSteps[stepKey] || [];

  const stepsHtml = mission.steps
    .map(
      (step, idx) => `
      <label class="step-item">
        <input type="checkbox" data-step="${idx}" ${
        checked.includes(idx) || isCompleted ? "checked" : ""
      } ${isLocked || isCompleted ? "disabled" : ""} />
        <span>${step}</span>
      </label>
    `
    )
    .join("");

  const allChecked = isCompleted || checked.length === mission.steps.length;

  missionDetailEl.innerHTML = `
    <h3>${mission.title}</h3>
    <div class="mission-meta">Insignia: ${zone.badgeName} • +${zone.xpReward} XP</div>
    <p class="mission-desc">${mission.summary}</p>
    <div class="step-list">${stepsHtml}</div>
    <button id="complete-mission-btn" class="btn-primary ${
      isCompleted ? "completed-btn" : ""
    }" ${isLocked || !allChecked || isCompleted ? "disabled" : ""}>
      ${
        isLocked
          ? `🔒 Requiere ${zone.requiredXp} XP para desbloquear`
          : isCompleted
          ? "🏅 Insignia Obtenida"
          : "🎮 Practicar Reto y Ganar Insignia"
      }
    </button>
  `;

  missionDetailEl.querySelectorAll("input[type='checkbox']").forEach((cb) => {
    cb.addEventListener("change", (e) => {
      const idx = Number(e.target.dataset.step);
      const arr = new Set(state.checkedSteps[stepKey] || []);
      if (e.target.checked) arr.add(idx);
      else arr.delete(idx);
      state.checkedSteps[stepKey] = Array.from(arr);
      saveGroupState();
      pushGroupUpdate({
        replaceCheckedSteps: true,
        patch: { checkedSteps: { [stepKey]: state.checkedSteps[stepKey] } },
      });
      renderAllUI();
    });
  });

  const completeBtn = document.getElementById("complete-mission-btn");
  if (completeBtn && !isCompleted && !isLocked) {
    completeBtn.addEventListener("click", () => {
      const launchEvidence = () =>
        openEvidenceModal({
          kind: "zone",
          id: zone.id,
          icon: zone.icon,
          title: mission.title,
          subtitle: `Insignia Individual: ${zone.badgeName} • +${zone.xpReward} XP`,
          story: mission.summary,
          evidenceType: zone.evidenceType || "media",
          evidencePrompt: zone.evidencePrompt,
          submitLabel: "🏅 Validar y Ganar Insignia",
          xpReward: zone.xpReward,
          communityPoints: 15,
        });

      if (rt.zoneChallenges) {
        rt.zoneChallenges.startZoneChallenge(zone, launchEvidence);
      } else {
        launchEvidence();
      }
    });
  }

  // Render Branch Missions (⚜️ Rama)
  const branchList = BRANCH_MISSIONS[session.branch] || [];
  scopeBranchEl.innerHTML = `
    <h3 class="section-title">⚜️ Retos de ${BRANCH_LABELS[session.branch]}</h3>
    <p class="section-hint">Misiones diseñadas para tu edad y etapa dentro del movimiento.</p>
    <div class="mission-list-stack">
      ${branchList
        .map((bm) => {
          const done = (state.completedBranchMissions || []).includes(bm.id);
          return `
            <div class="task-card ${done ? "done" : ""}">
              <div class="task-card-head">
                <h4>${bm.icon} ${bm.title}</h4>
                <span class="task-pill ${bm.evidenceType}">${
            bm.evidenceType === "honor" ? "⚜️ Honor Guía y Scout" : "📸 Evidencia Real"
          }</span>
              </div>
              <p>${bm.desc}</p>
              <div class="task-card-actions">
                <button class="btn-primary ${done ? "completed-btn" : ""}" data-branch-mission="${bm.id}" ${
            done ? "disabled" : ""
          }>
                  ${done ? "✅ Reto de Rama Completado" : `Completar Reto (+${bm.xpReward} XP)`}
                </button>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
  scopeBranchEl.querySelectorAll("[data-branch-mission]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const bm = branchList.find((x) => x.id === btn.dataset.branchMission);
      if (!bm) return;
      openEvidenceModal({
        kind: "branch",
        id: bm.id,
        icon: bm.icon,
        title: bm.title,
        subtitle: `Misión de Rama • ${BRANCH_LABELS[session.branch]} • +${bm.xpReward} XP`,
        story: bm.desc,
        evidenceType: bm.evidenceType,
        honorNote: bm.honorNote,
        evidencePrompt: bm.evidencePrompt,
        submitLabel: "Registrar Reto de Rama",
        xpReward: bm.xpReward,
        communityPoints: 20,
      });
    });
  });

  // Render Collective Group Missions (🏕️ Grupo — builds 3D Campamento Base!)
  scopeGroupEl.innerHTML = `
    <h3 class="section-title">🏕️ Metas del Grupo ${session.groupNumber}</h3>
    <p class="section-hint">Cada aporte real hace crecer el Campamento Base 3D en Parque El Bosque.</p>
    <div class="mission-list-stack">
      ${GROUP_MISSIONS.map((gm) => {
        const count = (state.groupMissionProgress && state.groupMissionProgress[gm.id]) || 0;
        const pct = Math.min(100, Math.round((count / gm.targetContributions) * 100));
        const done = count >= gm.targetContributions;
        return `
          <div class="task-card ${done ? "done" : ""}">
            <div class="task-card-head">
              <h4>${gm.icon} ${gm.title}</h4>
              <span class="task-pill ${gm.evidenceType}">${
          gm.evidenceType === "honor" ? "⚜️ Honor Guía y Scout" : "📸 Evidencia Real"
        }</span>
            </div>
            <p>${gm.desc}</p>
            <div class="task-progress-row">
              <span>${count}/${gm.targetContributions} aportes</span>
              <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
              <span>${done ? "✨ En 3D!" : gm.campUpgradeLabel}</span>
            </div>
            <div class="task-card-actions">
              <button class="btn-primary ${done ? "completed-btn" : ""}" data-group-mission="${gm.id}">
                ${done ? "🏕️ ¡Construido en Parque El Bosque! (+Aportar)" : `Aportar al Grupo (+${gm.xpReward} XP)`}
              </button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
  scopeGroupEl.querySelectorAll("[data-group-mission]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const gm = GROUP_MISSIONS.find((x) => x.id === btn.dataset.groupMission);
      if (!gm) return;
      openEvidenceModal({
        kind: "group",
        id: gm.id,
        icon: gm.icon,
        title: gm.title,
        subtitle: `Meta Colectiva Grupo ${session.groupNumber} • Desbloquea: ${gm.campUpgradeLabel}`,
        story: gm.desc,
        evidenceType: gm.evidenceType,
        honorNote: gm.honorNote,
        evidencePrompt: gm.evidencePrompt,
        submitLabel: "Sumar Aporte al Grupo",
        xpReward: gm.xpReward,
        communityPoints: gm.communityPoints,
      });
    });
  });

  // Render Comunidad Viva Events (🏘️ Barrio — playable 3D quests with 3-min anti-farming cooldown!)
  scopeCommunityEl.innerHTML = `
    <h3 class="section-title">🏘️ Comunidad Viva — Barrio El Bosque</h3>
    <p class="section-hint">Misiones 3D reales en las calles (escoltar hasta su casa, recoger residuos, regar). Tienen enfriamiento de 3 min para evitar farmeo.</p>
    <div class="mission-list-stack">
      ${COMMUNITY_EVENTS.map((evt) => {
        const remSec = rt.community ? rt.community.getCooldownRemainingSec(evt.id) : 0;
        const cooling = remSec > 0;
        const mins = Math.floor(remSec / 60);
        const secs = remSec % 60;
        const actor = rt.community ? rt.community.getActorById(evt.id) : null;
        const title =
          actor && evt.npcType === "elder"
            ? `Acompañar a ${actor.displayName} hasta su casa`
            : actor && evt.npcType === "dog"
            ? `Llevar a ${actor.displayName} con su familia`
            : evt.title;
        return `
          <div class="task-card ${cooling ? "done" : ""}">
            <div class="task-card-head">
              <h4>${evt.icon} ${title}</h4>
              <span class="task-pill ${evt.evidenceType}">${
          evt.evidenceType === "honor" ? "⚜️ Honor Guía y Scout" : "📸 Evidencia Real"
        }</span>
            </div>
            <p>${evt.story}</p>
            <div class="task-card-actions">
              <button class="btn-primary ${cooling ? "completed-btn" : ""}" data-start-evt="${evt.id}" ${
          cooling ? "disabled" : ""
        }>
                ${
                  cooling
                    ? `⏳ Nuevo vecino en ${mins}m ${secs}s`
                    : `🤝 Iniciar Misión 3D (+${evt.communityPoints} pts)`
                }
              </button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
  scopeCommunityEl.querySelectorAll("[data-start-evt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (rt.community) {
        if (window.innerWidth <= 820) {
          sidePanel.classList.add("collapsed");
          togglePanelBtn.textContent = "🎯 Menú";
        }
        rt.community.startEventQuestById(btn.dataset.startEvt);
      }
    });
  });

  techTreeListEl.innerHTML = ERAS.map((eItem) => {
    const unlocked = state.xp >= eItem.minXp;
    return `
      <div class="era-card ${unlocked ? "unlocked" : ""}">
        <h4>${unlocked ? "✅" : "🔒"} ${eItem.name} (${eItem.minXp} XP)</h4>
        <p>${eItem.unlocks}</p>
      </div>
    `;
  }).join("");

  const liveOthers = Array.from(remotePlayers.values());
  peersListEl.innerHTML = `
    <div class="peer-row"><span><span class="peer-dot"></span>${session.playerName} (Tú)</span><strong>${BRANCH_LABELS[session.branch]}</strong></div>
    ${liveOthers
      .map(
        (rp) =>
          `<div class="peer-row" style="border:1px solid rgba(34,197,94,0.45);"><span><span class="peer-dot"></span>🟢 ${rp.name} (En vivo)</span><strong>${
            BRANCH_LABELS[rp.branch] || rp.branch
          }</strong></div>`
      )
      .join("")}
    ${SIMULATED_PEERS.map(
      (p) => `<div class="peer-row"><span><span class="peer-dot" style="background:#38bdf8;"></span>${p.name} (Bot)</span><span>${BRANCH_LABELS[p.branch]}</span></div>`
    ).join("")}
  `;

  badgesGridEl.innerHTML = ZONES.map((z) => {
    const earned = state.completedZones.includes(z.id);
    return `
      <div class="badge-tile ${earned ? "earned" : ""}">
        <span class="b-icon">${z.icon}</span>
        <div class="b-name">${z.badgeName}</div>
        <small>${earned ? "Obtenida" : "Pendiente"}</small>
      </div>
    `;
  }).join("");

  // Sync Settings Tab summary & Demo Mode availability
  if (settingsProfileSummaryEl) {
    const avText = session.avatarType === "guia" ? "⚜️ Guía" : "🏕️ Scout";
    const rlText = session.role === "dirigente" ? "🧭 Dirigente" : "🎒 Joven";
    const ts = state.treeState || { stage: 0, treesBloomed: 0 };
    settingsProfileSummaryEl.textContent = `${session.playerName} • ${avText} • ${rlText} • Grupo ${session.groupNumber} • 🌿 Roble: Etapa ${ts.stage}/4 (${ts.treesBloomed || 0} florecidos)`;
  }
  if (settingsSoundBtn) {
    settingsSoundBtn.textContent = isAudioMuted() ? "🔇 Sonido: Silenciado" : "🔊 Sonido: Activado";
  }
  const isLeader = session.role === "dirigente";
  if (demoRolePillEl) {
    demoRolePillEl.textContent = isLeader ? "🧭 Dirigente" : "🔒 Solo Dirigente";
    demoRolePillEl.className = `status-chip ${isLeader ? "approved" : "pending"}`;
  }
  if (demoToolsHintEl) {
    demoToolsHintEl.textContent = isLeader
      ? "Herramientas activas para demostrar en vivo el crecimiento diario del Roble y las misiones del barrio."
      : "Entra con Rol 🧭 Dirigente (PIN demo: 1915) desde Cambiar Perfil para activar los botones de demostración.";
  }
  if (demoNextDayBtn) demoNextDayBtn.disabled = !isLeader;
  if (demoClearCooldownsBtn) demoClearCooldownsBtn.disabled = !isLeader;

  // Sync Official Group Neckerchief inputs
  const scarfColors = getActiveScarfColors();
  if (scarfPrimaryInput) scarfPrimaryInput.value = scarfColors.primary;
  if (scarfBorderInput) scarfBorderInput.value = scarfColors.border;

  // Render Impact Real del Grupo card
  const allEntries = state.bitacora || [];
  const approvedCount = allEntries.filter((e) => e.status === "approved").length;
  const pendingCount = allEntries.filter((e) => !e.status || e.status === "pending").length;
  const realPhotoCount = allEntries.filter((e) => Boolean(e.thumb)).length;
  const minigameCount = allEntries.filter((e) => (e.mode || "").includes("Minijuego")).length;
  const estHours = Math.max(
    0,
    Math.round(((allEntries.length - minigameCount) * 0.5 + (state.communityPoints || 0) / 40) * 10) / 10
  );

  if (impactGridEl) {
    impactGridEl.innerHTML = `
      <div class="impact-metric"><strong>${approvedCount} / ${allEntries.length}</strong><span>✅ Evidencias aprobadas (${pendingCount} pend.)</span></div>
      <div class="impact-metric"><strong>${estHours} h</strong><span>⏱️ Servicio comunitario est.</span></div>
      <div class="impact-metric"><strong>${realPhotoCount} 📸</strong><span>Fotos reales verificables</span></div>
      <div class="impact-metric"><strong>${state.communityPoints || 0} pts</strong><span>🏘️ Impacto en el Barrio</span></div>
    `;
  }

  if (bitacoraHintEl) {
    bitacoraHintEl.textContent =
      session.role === "dirigente"
        ? "🧭 Modo Dirigente activo: puedes aprobar evidencias (+25 XP) o pedir mejora en vivo."
        : "Evidencias reales y buenas acciones registradas por tu Grupo Guía y Scout.";
  }

  if (bitacoraListEl) {
    const filtered = allEntries.filter((item) => {
      if (rt.activeBitacoraFilter === "pending") return !item.status || item.status === "pending";
      if (rt.activeBitacoraFilter === "approved") return item.status === "approved";
      return true;
    });

    if (filtered.length === 0) {
      bitacoraListEl.innerHTML = `<div class="bitacora-item"><p>No hay registros en este filtro todavía.</p></div>`;
    } else {
      bitacoraListEl.innerHTML = filtered
        .slice(0, 12)
        .map((item) => {
          const st = item.status || "pending";
          const statusChip =
            st === "approved"
              ? `<span class="status-chip approved">✅ Aprobada${item.reviewedBy ? ` (${item.reviewedBy})` : ""}</span>`
              : st === "needs_review"
              ? `<span class="status-chip needs_review">🔄 Mejorar${item.reviewedBy ? ` (${item.reviewedBy})` : ""}</span>`
              : `<span class="status-chip pending">⏳ Pendiente</span>`;

          const leaderBtns =
            session.role === "dirigente" && item.id
              ? `
                <div class="dirigente-actions">
                  ${
                    st !== "approved"
                      ? `<button class="btn-mini btn-approve" data-review-id="${item.id}" data-review-status="approved">✅ Aprobar (+25 XP)</button>`
                      : ""
                  }
                  ${
                    st !== "needs_review"
                      ? `<button class="btn-mini btn-review" data-review-id="${item.id}" data-review-status="needs_review">🔄 Pedir mejora</button>`
                      : ""
                  }
                </div>
              `
              : "";

          return `
            <div class="bitacora-item">
              <div class="bitacora-item-head">
                <span>${item.icon} ${item.title}</span>
                ${statusChip}
              </div>
              <p>${item.note}</p>
              <p style="margin-top:3px;opacity:0.75;">${item.author} • ${item.mode} • +${item.xp} XP • ${item.date}</p>
              ${item.thumb ? `<img class="bitacora-thumb" src="${item.thumb}" alt="Evidencia" />` : ""}
              ${leaderBtns}
            </div>
          `;
        })
        .join("");

      if (session.role === "dirigente") {
        bitacoraListEl.querySelectorAll("[data-review-id]").forEach((btn) => {
          btn.addEventListener("click", () => {
            reviewBitacoraEntry(btn.dataset.reviewId, btn.dataset.reviewStatus);
          });
        });
      }
    }
  }
}

// Auto-select zone when player walks close to a station
export function autoSelectNearbyZone() {
    // Auto-select zone when player walks close to a station
    ZONES.forEach((zone) => {
      const zp = zoneWorldPositions.get(zone.id);
      if (!zp) return;
      const dZone = Math.hypot(playerPos.x - zp.x, playerPos.z - zp.z);
      if (dZone < 1.35 && rt.selectedZoneId !== zone.id) {
        rt.selectedZoneId = zone.id;
        renderAllUI();
      }
    });
}

export function initHudControls() {
  document.querySelectorAll(".scope-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      setMissionScope(btn.dataset.scope);
      renderAllUI();
    });
  });

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  if (copyImpactBtn) {
    copyImpactBtn.addEventListener("click", () => {
      const entries = state.bitacora || [];
      const approved = entries.filter((e) => e.status === "approved").length;
      const photos = entries.filter((e) => Boolean(e.thumb)).length;
      const estHours = Math.max(
        0,
        Math.round((entries.length * 0.5 + (state.communityPoints || 0) / 40) * 10) / 10
      );
      const report = [
        `⚜️ REPORTE DE IMPACTO — GRUPO ${session.groupNumber} (Guías y Scouts de CR)`,
        `📅 Fecha: ${new Date().toLocaleDateString("es-CR")}`,
        `🌟 Era actual: ${getCurrentEra().name} (${state.xp} XP)`,
        `🗺️ Exploración El Bosque: ${exploreDisplayEl ? exploreDisplayEl.textContent : "—"}`,
        `🏘️ Impacto Comunitario: ${state.communityPoints || 0} pts (~${estHours} horas de servicio)`,
        `✅ Evidencias aprobadas por Dirigente: ${approved} de ${entries.length} (${photos} fotos reales)`,
        `🏅 Insignias de Zona: ${(state.completedZones || []).length} / ${ZONES.length}`,
      ].join("\n");

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(report)
          .then(() => {
            playClickPop();
            showMapToast("📋 ¡Reporte de Impacto copiado! Listo para WhatsApp o Patrocinadores", 3200);
          })
          .catch(() => showMapToast(report, 5000));
      } else {
        showMapToast("📋 Reporte listo en consola", 2600);
      }
    });
  }

  if (bitacoraFiltersEl) {
    bitacoraFiltersEl.querySelectorAll("[data-bfilter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        rt.activeBitacoraFilter = btn.dataset.bfilter || "all";
        bitacoraFiltersEl.querySelectorAll("[data-bfilter]").forEach((b) => {
          b.classList.toggle("active", b.dataset.bfilter === rt.activeBitacoraFilter);
        });
        renderAllUI();
      });
    });
  }

  if (toggleSoundBtn) {
    toggleSoundBtn.textContent = isAudioMuted() ? "🔇" : "🔊";
    toggleSoundBtn.addEventListener("click", () => {
      const nowMuted = toggleAudioMute();
      toggleSoundBtn.textContent = nowMuted ? "🔇" : "🔊";
      if (settingsSoundBtn) {
        settingsSoundBtn.textContent = nowMuted ? "🔇 Sonido: Silenciado" : "🔊 Sonido: Activado";
      }
      showMapToast(nowMuted ? "🔇 Sonidos silenciados" : "🔊 Sonidos Guías y Scouts activados", 1800);
    });
  }

  if (settingsSoundBtn) {
    settingsSoundBtn.addEventListener("click", () => {
      if (toggleSoundBtn) toggleSoundBtn.click();
    });
  }

  if (settingsFogBtn) {
    settingsFogBtn.addEventListener("click", () => {
      const btn = document.getElementById("toggle-fog-btn");
      if (btn) btn.click();
    });
  }

  if (settingsFsBtn) {
    settingsFsBtn.addEventListener("click", () => {
      const btn = document.getElementById("fullscreen-btn");
      if (btn) btn.click();
    });
  }

  if (demoNextDayBtn) {
    demoNextDayBtn.addEventListener("click", () => {
      if (session.role !== "dirigente") {
        showMapToast("🔒 Entra en Modo Dirigente (PIN: 1915) para usar controles de demostración", 2800);
        return;
      }
      const cur = state.treeState || { stage: 0, lastCareDate: null, treesBloomed: 0 };
      const nextStage = cur.stage >= 4 ? 0 : cur.stage;
      state.treeState = {
        stage: nextStage,
        lastCareDate: null,
        treesBloomed: cur.treesBloomed || 0,
      };
      saveGroupState();
      syncCommunityEventVisuals();
      renderAllUI();
      playClickPop();
      pushGroupUpdate({
        replaceTreeState: true,
        summary: `⏩ Simuló el día siguiente para el Roble de Sabana (listo Día ${nextStage + 1}/4)`,
        patch: { treeState: state.treeState },
      });
      showMapToast(`⏩ Día simulado: ¡el Roble de Sabana está listo para el Día ${nextStage + 1}/4!`, 3400);
    });
  }

  if (demoClearCooldownsBtn) {
    demoClearCooldownsBtn.addEventListener("click", () => {
      if (session.role !== "dirigente") {
        showMapToast("🔒 Entra en Modo Dirigente (PIN: 1915) para usar controles de demostración", 2800);
        return;
      }
      state.eventCooldowns = {};
      saveGroupState();
      if (rt.community) rt.community.clearAllCooldowns();
      renderAllUI();
      playClickPop();
      pushGroupUpdate({
        clearCooldowns: true,
        summary: "⏱️ Reactivó todas las misiones del barrio para demostración",
      });
      showMapToast("⏱️ ¡Todas las misiones de Comunidad Viva reactivadas al instante!", 3000);
    });
  }
}
