import { BRANCH_LABELS } from "../data/worldData.js";
import { playSuccessFanfare } from "../audio/soundEngine.js";
import { session, state, saveGroupState } from "../state/groupStore.js";
import { rt, zoneCampProps, syncCampUpgrades, syncCommunityEventVisuals, rebuildLocalPlayerAvatar } from "../state/runtime.js";
import { normalizePatrolId } from "../gameplay/neighborhoodExploration.js";
import { pushGroupUpdate } from "../network/multiplayerClient.js";
import { renderAllUI } from "./hudRenderer.js";
import {
  showMapToast, evidenceModal, evModalIcon, evModalTitle, evModalSubtitle, evModalStory,
  evModeBanner, evMediaSection, evFileInput, evPreviewBox, evNoteInput, evPledgeCheck,
  evSubmitBtn, evCancelBtn,
} from "./domRefs.js";

// --- FASE 2: REAL-WORLD EVIDENCE & HONOR SCOUT MODAL ---
export function openEvidenceModal(config) {
  rt.pendingEvidenceAction = config;
  rt.pendingEvidenceMediaData = null;

  evModalIcon.textContent = config.icon || "⚜️";
  evModalTitle.textContent = config.title;
  evModalSubtitle.textContent = config.subtitle || "Puente Vida Real ↔ Misión Guía y Scout CR";
  evModalStory.textContent = config.story || "";
  evNoteInput.value = "";
  evPledgeCheck.checked = true;
  if (evFileInput) evFileInput.value = "";
  if (evPreviewBox) {
    evPreviewBox.innerHTML = "";
    evPreviewBox.classList.add("hidden");
  }

  if (config.evidenceType === "honor") {
    evModeBanner.className = "ev-mode-banner is-honor";
    evModeBanner.innerHTML = `<strong>⚜️ Validación por Honor Guía y Scout (Sin fotos invasivas):</strong><br/>${
      config.honorNote ||
      "Por respeto y dignidad hacia las personas, esta buena acción no pide fotos. Confírmala con tu palabra de Honor Guía y Scout."
    }`;
    evMediaSection.classList.add("hidden");
  } else {
    evModeBanner.className = "ev-mode-banner is-media";
    evModeBanner.innerHTML = `<strong>📸 Puente Vida Real (Foto o Video corto):</strong><br/>${
      config.evidencePrompt ||
      "Sube una foto o video real de tu logro para ganar +50 XP extra (o regístralo directo por Honor Guía y Scout)."
    }`;
    evMediaSection.classList.remove("hidden");
  }

  evSubmitBtn.textContent = config.submitLabel || "Confirmar y Registrar";
  evidenceModal.classList.remove("hidden");
}

export function openCommunityEventModal(evt) {
  const alreadyDone = (state.completedEvents || []).includes(evt.id);
  openEvidenceModal({
    kind: "community",
    id: evt.id,
    icon: evt.icon,
    title: evt.title,
    subtitle: alreadyDone
      ? "✅ Ya completada por tu grupo • Puedes sumar otra entrada a la Bitácora"
      : `Comunidad Viva • +${evt.xpReward} XP • +${evt.communityPoints} pts Comunidad`,
    story: evt.story,
    evidenceType: evt.evidenceType,
    honorNote: evt.honorNote,
    evidencePrompt: evt.evidencePrompt,
    submitLabel: evt.actionLabel,
    xpReward: alreadyDone ? 25 : evt.xpReward,
    communityPoints: alreadyDone ? 10 : evt.communityPoints,
  });
}

export function initEvidenceModal() {
  if (evFileInput) {
    evFileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) {
        rt.pendingEvidenceMediaData = null;
        evPreviewBox.classList.add("hidden");
        return;
      }
      if (file.type.startsWith("image/")) {
        const reader = new FileReader();
        reader.onload = () => {
          // Compress thumbnail to keep localStorage fast & lightweight
          const img = new Image();
          img.onload = () => {
            const c = document.createElement("canvas");
            const maxW = 320;
            const scale = Math.min(1, maxW / img.width);
            c.width = Math.round(img.width * scale);
            c.height = Math.round(img.height * scale);
            c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
            rt.pendingEvidenceMediaData = c.toDataURL("image/jpeg", 0.72);
            evPreviewBox.innerHTML = `<img src="${rt.pendingEvidenceMediaData}" alt="Evidencia real" />`;
            evPreviewBox.classList.remove("hidden");
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      } else {
        rt.pendingEvidenceMediaData = "video_attached";
        evPreviewBox.innerHTML = `<div style="padding:10px;font-size:12px;color:#fcd34d;">🎬 Video real adjuntado: ${file.name}</div>`;
        evPreviewBox.classList.remove("hidden");
      }
    });
  }

  if (evCancelBtn) {
    evCancelBtn.addEventListener("click", () => {
      evidenceModal.classList.add("hidden");
      rt.pendingEvidenceAction = null;
    });
  }

  if (evSubmitBtn) {
    evSubmitBtn.addEventListener("click", () => {
      if (!rt.pendingEvidenceAction) return;
      if (!evPledgeCheck.checked) {
        showMapToast("⚜️ Marca tu compromiso de Honor Guía y Scout para registrar la acción");
        return;
      }

      const cfg = rt.pendingEvidenceAction;
      const hasRealMedia = Boolean(rt.pendingEvidenceMediaData);
      const bonusXp = cfg.evidenceType === "media" && hasRealMedia ? 50 : 0;
      const totalXp = (cfg.xpReward || 0) + bonusXp;
      const commPts = cfg.communityPoints || 0;

      const patrolId = normalizePatrolId(session.patrol);
      const patrolPts = cfg.patrolPoints || 25;

      state.xp += totalXp;
      state.communityPoints = (state.communityPoints || 0) + commPts;
      state.patrolScores = state.patrolScores || { aguilas: 0, jaguares: 0, quetzales: 0, tucanes: 0 };
      state.patrolScores[patrolId] = (state.patrolScores[patrolId] || 0) + patrolPts;

      let earnedNewBadge = false;
      if (cfg.kind === "zone" && !state.completedZones.includes(cfg.id)) {
        state.completedZones.push(cfg.id);
        earnedNewBadge = true;
        const prop = zoneCampProps.get(cfg.id);
        if (prop) prop.visible = true;
      } else if (cfg.kind === "community" && !state.completedEvents.includes(cfg.id)) {
        state.completedEvents.push(cfg.id);
        syncCommunityEventVisuals();
      } else if (cfg.kind === "branch" && !state.completedBranchMissions.includes(cfg.id)) {
        state.completedBranchMissions.push(cfg.id);
      } else if (cfg.kind === "group") {
        state.groupMissionProgress = state.groupMissionProgress || {};
        state.groupMissionProgress[cfg.id] = (state.groupMissionProgress[cfg.id] || 0) + 1;
        syncCampUpgrades();
      }

      if (earnedNewBadge) {
        rebuildLocalPlayerAvatar();
      }

      // Record in Group Bitácora
      const noteText =
        evNoteInput.value.trim() ||
        (cfg.evidenceType === "honor"
          ? "Buena acción confirmada por Honor Guía y Scout."
          : hasRealMedia
          ? "Evidencia real adjuntada con éxito."
          : "Misión completada y confirmada por Honor Guía y Scout.");

      const bitacoraEntry = {
        id: `b_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ts: Date.now(),
        icon: cfg.icon,
        title: cfg.title,
        author: session.playerName,
        branch: BRANCH_LABELS[session.branch],
        mode: hasRealMedia ? "📸 Evidencia Real" : "⚜️ Honor Guía y Scout",
        note: noteText,
        thumb: rt.pendingEvidenceMediaData && rt.pendingEvidenceMediaData.startsWith("data:image") ? rt.pendingEvidenceMediaData : null,
        xp: totalXp,
        date: new Date().toLocaleDateString("es-CR"),
        status: session.role === "dirigente" ? "approved" : "pending",
        reviewedBy: session.role === "dirigente" ? session.playerName : null,
      };
      state.bitacora = state.bitacora || [];
      state.bitacora.unshift(bitacoraEntry);
      if (state.bitacora.length > 40) state.bitacora.pop();

      saveGroupState();
      pushGroupUpdate({
        summary: `${cfg.icon || "⚜️"} ${cfg.title} (+${totalXp} XP)`,
        xpDelta: totalXp,
        communityPointsDelta: commPts,
        patrolPointsDelta: { [patrolId]: patrolPts },
        patch: {
          completedZones: state.completedZones,
          completedEvents: state.completedEvents,
          completedBranchMissions: state.completedBranchMissions,
        },
        groupMissionDeltas: cfg.kind === "group" ? { [cfg.id]: 1 } : undefined,
        bitacoraEntries: [bitacoraEntry],
      });
      renderAllUI();
      evidenceModal.classList.add("hidden");
      rt.pendingEvidenceAction = null;

      playSuccessFanfare();
      if (rt.celebrate) rt.celebrate();
      showMapToast(
        `🎉 ¡Registrado! +${totalXp} XP • +${patrolPts} pts Patrulla${commPts ? ` • +${commPts} pts Comunidad` : ""}${
          bonusXp ? " (+50 XP Evidencia Real)" : ""
        }`,
        3200
      );
    });
  }
}
