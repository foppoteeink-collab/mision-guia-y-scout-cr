import { playClickPop } from "../audio/soundEngine.js";
import { session, setSession, setState, saveSession, loadGroupState } from "../state/groupStore.js";
import {
  rt, rebuildLocalPlayerAvatar, applyScarfColorsEverywhere, reloadGroupFogVisuals,
} from "../state/runtime.js";
import { connectLiveRoom, syncAllWorldPropsFromState } from "../network/multiplayerClient.js";
import { renderAllUI } from "./hudRenderer.js";
import {
  entryModal, playerNameInput, groupNumberInput, entryBranchSelect, entryPatrolSelect, entryRoleSelect,
  leaderPinGroup, leaderPinInput, avatarPickerEl, sidePanel, togglePanelBtn,
  settingsChangeProfileBtn,
} from "./domRefs.js";
import { normalizePatrolId } from "../gameplay/neighborhoodExploration.js";

// --- ENTRY MODAL: PERSISTENCE, AVATAR PICKER & ROLE/PIN TOGGLE ---
export function syncEntryModalInputs() {
  if (playerNameInput) playerNameInput.value = session.playerName || "Juan Diego";
  if (groupNumberInput) groupNumberInput.value = session.groupNumber || 10;
  if (entryBranchSelect) entryBranchSelect.value = session.branch || "tropa";
  if (entryPatrolSelect) entryPatrolSelect.value = normalizePatrolId(session.patrol);
  rt.selectedEntryAvatar = session.avatarType || "scout";
  if (avatarPickerEl) {
    avatarPickerEl.querySelectorAll("[data-avatar]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.avatar === rt.selectedEntryAvatar);
    });
  }
  if (entryRoleSelect) entryRoleSelect.value = session.role || "joven";
  if (leaderPinGroup) {
    leaderPinGroup.classList.toggle("hidden", (entryRoleSelect && entryRoleSelect.value) !== "dirigente");
  }
  if (leaderPinInput && session.leaderPin) leaderPinInput.value = session.leaderPin;
}

export function initEntryModal() {
  rt.selectedEntryAvatar = session.avatarType || "scout";

  if (avatarPickerEl) {
    avatarPickerEl.querySelectorAll("[data-avatar]").forEach((btn) => {
      btn.addEventListener("click", () => {
        rt.selectedEntryAvatar = btn.dataset.avatar === "guia" ? "guia" : "scout";
        avatarPickerEl.querySelectorAll("[data-avatar]").forEach((b) => {
          b.classList.toggle("active", b.dataset.avatar === rt.selectedEntryAvatar);
        });
        playClickPop();
      });
    });
  }

  if (entryRoleSelect) {
    entryRoleSelect.addEventListener("change", () => {
      if (leaderPinGroup) {
        leaderPinGroup.classList.toggle("hidden", entryRoleSelect.value !== "dirigente");
      }
    });
  }

  syncEntryModalInputs();

  document.getElementById("enter-camp-btn").addEventListener("click", () => {
    const name = playerNameInput.value.trim() || "Scout";
    const gNum = Math.max(1, parseInt(groupNumberInput.value, 10) || 10);
    const branch = entryBranchSelect.value;
    const patrol = normalizePatrolId(entryPatrolSelect ? entryPatrolSelect.value : session.patrol);
    const role = entryRoleSelect ? entryRoleSelect.value : "joven";
    const leaderPin = role === "dirigente" && leaderPinInput ? leaderPinInput.value.trim() || "1915" : "";

    setSession({
      playerName: name,
      groupNumber: gNum,
      branch,
      patrol,
      avatarType: rt.selectedEntryAvatar,
      avatarCustom: session.avatarCustom,
      role,
      leaderPin,
    });
    saveSession();
    setState(loadGroupState(gNum));

    rebuildLocalPlayerAvatar();
    applyScarfColorsEverywhere();

    if (rt.playerLabelEl) {
      const roleIcon = role === "dirigente" ? "🧭 " : "";
      rt.playerLabelEl.textContent = `${roleIcon}${session.playerName} (Tú)`;
    }

    // Reload group fog & props
    if (rt.terrainBounds) {
      reloadGroupFogVisuals();
      syncAllWorldPropsFromState();
    }

    entryModal.classList.add("hidden");
    // Start with side panel collapsed on desktop & mobile so 85-90% of the screen is the 3D world
    if (sidePanel) {
      sidePanel.classList.add("collapsed");
    }
    if (togglePanelBtn) {
      togglePanelBtn.textContent = "🎯 Panel";
      togglePanelBtn.setAttribute("aria-expanded", "false");
      togglePanelBtn.classList.remove("cam-active");
    }
    playClickPop();
    connectLiveRoom();
    renderAllUI();
  });

  document.getElementById("change-group-btn").addEventListener("click", () => {
    syncEntryModalInputs();
    entryModal.classList.remove("hidden");
  });

  if (settingsChangeProfileBtn) {
    settingsChangeProfileBtn.addEventListener("click", () => {
      syncEntryModalInputs();
      entryModal.classList.remove("hidden");
    });
  }

  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("autostart") === "1") {
      document.getElementById("enter-camp-btn").click();
    }
  } catch {
    // Ignore URLSearchParams issues in non-browser environments
  }
}
