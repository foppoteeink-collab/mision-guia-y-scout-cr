import * as THREE from "three";
import { CLIENT_ID } from "../config/constants.js";
import { BRANCH_COLORS, ZONES } from "../data/worldData.js";
import { playScoutWhistle, playSuccessFanfare, playClickPop } from "../audio/soundEngine.js";
import { createScoutAvatar, animateScoutAvatar } from "../world/avatarFactory.js";
import {
  session, state, setState, saveGroupState, createDefaultGroupState, getActiveScarfColors,
  hasPendingOfflineSync, setPendingOfflineSync,
} from "../state/groupStore.js";
import {
  scene, rt, fog, playerPos, playerGroup, remotePlayers, zoneCampProps,
  applyScarfColorsEverywhere, reloadGroupFogVisuals, applyFogReveals, paintFogReveal,
  flushPendingFogReveals, syncCampUpgrades, syncCommunityEventVisuals,
} from "../state/runtime.js";
import {
  markersLayer, liveStatusPillEl, scarfPrimaryInput, scarfBorderInput, saveScarfBtn, showMapToast,
  chatDrawerEl, chatMessagesEl, chatFormEl, chatInputEl, chatPingBtn, chatCloseBtn,
  toggleChatBtn, chatUnreadBadgeEl, sidePanel, togglePanelBtn,
} from "../ui/domRefs.js";
import { projectToScreen } from "../ui/markers.js";
import { renderAllUI } from "../ui/hudRenderer.js";
import { walkPlayerTo } from "../controls/inputController.js";
import {
  getPatrolById,
  normalizeAvatarCustomization,
  normalizePatrolId,
} from "../gameplay/neighborhoodExploration.js";

// --- LIVE MULTIPLAYER ROOM CLIENT, GROUP STATE SYNC, SCARF CONFIG, RESET, CHAT & QUICK SIGNALS ---
export function syncAllWorldPropsFromState() {
  if (!rt.terrainBounds) return;
  ZONES.forEach((z) => {
    const prop = zoneCampProps.get(z.id);
    if (prop) prop.visible = (state.completedZones || []).includes(z.id);
  });
  syncCampUpgrades();
  syncCommunityEventVisuals();
  if (rt.exploration) rt.exploration.syncFromState();
}

export function applyServerGroupState(serverState, meta = null) {
  if (!serverState || typeof serverState !== "object") return;
  const incomingFog = Array.isArray(serverState.fogReveals) ? serverState.fogReveals : [];

  state.version = serverState.version || state.version || 1;
  state.updatedAt = serverState.updatedAt || Date.now();
  state.xp = typeof serverState.xp === "number" ? serverState.xp : state.xp;
  state.communityPoints =
    typeof serverState.communityPoints === "number" ? serverState.communityPoints : state.communityPoints;
  state.completedZones = Array.isArray(serverState.completedZones) ? serverState.completedZones : [];
  state.completedLandmarks = Array.isArray(serverState.completedLandmarks) ? serverState.completedLandmarks : [];
  state.collectedSecrets = Array.isArray(serverState.collectedSecrets) ? serverState.collectedSecrets : [];
  state.patrolScores =
    serverState.patrolScores && typeof serverState.patrolScores === "object"
      ? { aguilas: 0, jaguares: 0, quetzales: 0, tucanes: 0, ...serverState.patrolScores }
      : state.patrolScores || { aguilas: 0, jaguares: 0, quetzales: 0, tucanes: 0 };
  state.completedEvents = Array.isArray(serverState.completedEvents) ? serverState.completedEvents : [];
  state.eventCooldowns = serverState.eventCooldowns || {};
  state.completedBranchMissions = Array.isArray(serverState.completedBranchMissions)
    ? serverState.completedBranchMissions
    : [];
  state.groupMissionProgress = serverState.groupMissionProgress || {};
  state.checkedSteps = serverState.checkedSteps || {};
  state.bitacora = Array.isArray(serverState.bitacora) ? serverState.bitacora : [];
  state.fogReveals = incomingFog;
  if (serverState.treeState && typeof serverState.treeState === "object") {
    state.treeState = {
      stage: Number(serverState.treeState.stage) || 0,
      lastCareDate: serverState.treeState.lastCareDate || null,
      treesBloomed: Number(serverState.treeState.treesBloomed) || 0,
    };
  }
  if (serverState.groupConfig && typeof serverState.groupConfig === "object") {
    state.groupConfig = {
      scarfPrimary: serverState.groupConfig.scarfPrimary || "#16a34a",
      scarfBorder: serverState.groupConfig.scarfBorder || "#facc15",
    };
    applyScarfColorsEverywhere();
  }

  if (rt.terrainBounds && !fog.isInBattleFogMode() && fog.isFogLoaded() && incomingFog.length > 0) {
    applyFogReveals(incomingFog, false);
    state.fogDataUrl = fog.getFogState().fogCanvas.toDataURL("image/png");
  }

  saveGroupState();
  syncAllWorldPropsFromState();
  renderAllUI();

  if (meta && meta.fromClientId && meta.fromClientId !== CLIENT_ID && meta.summary) {
    const who = meta.author ? `${meta.author}: ` : "";
    showMapToast(`🌐 ${who}${meta.summary}`, 3400);
    if (meta.summary.includes("✅")) playSuccessFanfare();
  }
}

export function pushGroupUpdate(payload) {
  return fetch("/api/group/state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      group: session.groupNumber,
      clientId: CLIENT_ID,
      author: session.playerName,
      ...payload,
    }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data && data.ok && data.state) {
        setPendingOfflineSync(false);
        applyServerGroupState(data.state);
      }
    })
    .catch(() => {
      setPendingOfflineSync(true);
    });
}

export function syncLocalStateWithServer() {
  const hasLocalProgress =
    hasPendingOfflineSync ||
    (state.xp || 0) > 0 ||
    (state.bitacora || []).length > 0 ||
    (state.fogReveals || []).length > 0 ||
    (state.completedZones || []).length > 0 ||
    (state.completedLandmarks || []).length > 0 ||
    (state.collectedSecrets || []).length > 0;

  if (hasLocalProgress) {
    // Merge any offline progress cleanly into the shared group state
    const { fogDataUrl, ...shareableState } = state;
    pushGroupUpdate({ state: shareableState });
  } else {
    fetch(`/api/group/state?group=${encodeURIComponent(session.groupNumber)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && data.ok && data.state) {
          applyServerGroupState(data.state);
        }
      })
      .catch(() => {});
  }
}

export function reviewBitacoraEntry(entryId, status) {
  fetch("/api/group/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      group: session.groupNumber,
      clientId: CLIENT_ID,
      entryId,
      status,
      reviewer: session.playerName,
      pin: session.leaderPin || "1915",
    }),
  })
    .then((r) => r.json())
    .then((data) => {
      if (!data.ok) {
        showMapToast(`🔒 ${data.error || "No se pudo validar el PIN de Dirigente"}`, 3200);
        return;
      }
      applyServerGroupState(data.state);
      if (status === "approved") {
        playSuccessFanfare();
        showMapToast(`✅ Evidencia aprobada${data.bonusXp ? ` (+${data.bonusXp} XP al grupo)` : ""}`, 2800);
      } else {
        playClickPop();
        showMapToast("🔄 Se marcó para mejora y se notificó al grupo", 2600);
      }
    })
    .catch(() => {
      showMapToast("📴 Necesitas conexión al servidor para aprobar evidencias del grupo", 2800);
    });
}

export function clearRemotePlayers() {
  remotePlayers.forEach((rp) => {
    scene.remove(rp.mesh);
    rp.label.remove();
  });
  remotePlayers.clear();
}

export function updateLiveStatusPill(online) {
  if (!liveStatusPillEl) return;
  if (!online) {
    liveStatusPillEl.textContent = "📴 Modo Offline";
    liveStatusPillEl.classList.add("offline");
  } else {
    const total = remotePlayers.size + 1;
    liveStatusPillEl.textContent = `🟢 En vivo: ${total}`;
    liveStatusPillEl.classList.remove("offline");
  }
}

export function connectLiveRoom() {
  if (rt.liveEventSource) {
    rt.liveEventSource.close();
    rt.liveEventSource = null;
  }
  clearRemotePlayers();

  try {
    const url = `/api/events?group=${encodeURIComponent(session.groupNumber)}&id=${encodeURIComponent(CLIENT_ID)}`;
    rt.liveEventSource = new EventSource(url);

    rt.liveEventSource.addEventListener("open", () => {
      updateLiveStatusPill(true);
      syncSelfToServer(true);
      syncLocalStateWithServer();
      flushPendingFogReveals();
    });

    rt.liveEventSource.addEventListener("error", () => {
      updateLiveStatusPill(false);
    });

    rt.liveEventSource.addEventListener("roster", (e) => {
      try {
        const list = JSON.parse(e.data);
        const activeIds = new Set();
        let rosterChanged = false;

        list.forEach((p) => {
          if (p.id === CLIENT_ID) return;
          activeIds.add(p.id);
          let rp = remotePlayers.get(p.id);
          if (!rp) {
            const scarfColors = getActiveScarfColors();
            const remoteCustom = p.avatarCustom && typeof p.avatarCustom === "object" ? p.avatarCustom : null;
            const mesh = createScoutAvatar(BRANCH_COLORS[p.branch] || 0x22c55e, false, {
              avatarType: p.avatarType === "guia" ? "guia" : "scout",
              role: p.role === "dirigente" ? "dirigente" : "joven",
              scarfPrimary: scarfColors.primary,
              scarfBorder: scarfColors.border,
              avatarCustom: remoteCustom || undefined,
              badgeCount: Number(remoteCustom?.badgeCount) || 0,
            });
            mesh.position.set(p.x, p.y, p.z);
            scene.add(mesh);
            const label = document.createElement("div");
            label.className = "peer-label";
            label.style.borderColor = p.role === "dirigente" ? "#fbbf24" : "#22c55e";
            const badgePrefix = p.role === "dirigente" ? "🧭" : p.avatarType === "guia" ? "⚜️" : "🟢";
            label.textContent = `${badgePrefix} ${p.name}`;
            markersLayer.appendChild(label);
            rp = {
              id: p.id,
              name: p.name,
              branch: p.branch,
              patrol: p.patrol || "aguilas",
              avatarType: p.avatarType || "scout",
              avatarCustomSig: JSON.stringify(remoteCustom || {}),
              role: p.role || "joven",
              mesh,
              label,
              targetPos: new THREE.Vector3(p.x, p.y, p.z),
              targetRotY: p.rotY || 0,
              moving: Boolean(p.moving),
            };
            remotePlayers.set(p.id, rp);
            rosterChanged = true;
            showMapToast(`🟢 ${p.name} se conectó al Grupo ${session.groupNumber}`, 2600);
          } else {
            rp.targetPos.set(p.x, p.y, p.z);
            rp.targetRotY = p.rotY || 0;
            rp.moving = Boolean(p.moving);
            const nextSig = JSON.stringify(p.avatarCustom || {});
            if (nextSig !== rp.avatarCustomSig && p.avatarCustom) {
              rp.avatarCustomSig = nextSig;
              const prevPos = rp.mesh.position.clone();
              const prevRot = rp.mesh.rotation.y;
              scene.remove(rp.mesh);
              const scarfColors = getActiveScarfColors();
              rp.mesh = createScoutAvatar(BRANCH_COLORS[p.branch] || 0x22c55e, false, {
                avatarType: p.avatarType === "guia" ? "guia" : "scout",
                role: p.role === "dirigente" ? "dirigente" : "joven",
                scarfPrimary: scarfColors.primary,
                scarfBorder: scarfColors.border,
                avatarCustom: p.avatarCustom,
                badgeCount: Number(p.avatarCustom?.badgeCount) || 0,
              });
              rp.mesh.position.copy(prevPos);
              rp.mesh.rotation.y = prevRot;
              scene.add(rp.mesh);
            }
            if (rp.name !== p.name) {
              rp.name = p.name;
              const badgePrefix = rp.role === "dirigente" ? "🧭" : rp.avatarType === "guia" ? "⚜️" : "🟢";
              rp.label.textContent = `${badgePrefix} ${p.name}`;
            }
          }
          // Real teammate footsteps also reveal shared group Fog of War!
          if (!fog.isInBattleFogMode() && fog.isFogLoaded()) {
            paintFogReveal(p.x, p.z, 16);
          }
        });

        for (const [id, rp] of remotePlayers.entries()) {
          if (!activeIds.has(id)) {
            scene.remove(rp.mesh);
            rp.label.remove();
            remotePlayers.delete(id);
            rosterChanged = true;
          }
        }

        updateLiveStatusPill(true);
        if (rosterChanged) renderAllUI();
      } catch {
        // ignore parse errors
      }
    });

    rt.liveEventSource.addEventListener("signal", (e) => {
      try {
        const sig = JSON.parse(e.data);
        if (sig.fromId !== CLIENT_ID) playScoutWhistle();
        if (typeof sig.x === "number" && typeof sig.z === "number") {
          registerMapPing(sig.x, sig.z, sig.name, sig.text);
        }
        showMapToast(`${sig.name}: ${sig.text}`, 3600);
      } catch {
        // ignore
      }
    });

    rt.liveEventSource.addEventListener("chat_history", (e) => {
      try {
        const history = JSON.parse(e.data);
        if (Array.isArray(history)) {
          rt.chatMessages = history.slice(-30);
          renderChatDrawer();
        }
      } catch {
        // ignore
      }
    });

    rt.liveEventSource.addEventListener("chat", (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (!msg || !msg.text) return;
        appendChatMessage(msg);
      } catch {
        // ignore
      }
    });

    rt.liveEventSource.addEventListener("group_state", (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (String(msg.group) !== String(session.groupNumber)) return;
        applyServerGroupState(msg.state, msg);
      } catch {
        // ignore
      }
    });

    rt.liveEventSource.addEventListener("fog_reveal", (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (String(msg.group) !== String(session.groupNumber)) return;
        if (msg.fromClientId === CLIENT_ID) return;
        if (Array.isArray(msg.reveals) && msg.reveals.length > 0) {
          state.fogReveals = Array.isArray(state.fogReveals) ? state.fogReveals : [];
          msg.reveals.forEach((pt) => {
            if (state.fogReveals.length < 6000) state.fogReveals.push(pt);
          });
          applyFogReveals(msg.reveals, false);
          if (rt.terrainBounds && !fog.isInBattleFogMode() && fog.isFogLoaded()) {
            state.fogDataUrl = fog.getFogState().fogCanvas.toDataURL("image/png");
          }
          saveGroupState();
        }
      } catch {
        // ignore
      }
    });

    rt.liveEventSource.addEventListener("group_reset", (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (String(msg.group) !== String(session.groupNumber)) return;
        if (msg.fromClientId === CLIENT_ID) return;
        setState(createDefaultGroupState());
        saveGroupState();
        reloadGroupFogVisuals();
        syncAllWorldPropsFromState();
        renderAllUI();
        showMapToast(`🔄 ${msg.author || "Un dirigente"} reinició el mapa del Grupo ${session.groupNumber}`, 3600);
      } catch {
        // ignore
      }
    });
  } catch {
    updateLiveStatusPill(false);
  }
}

export function syncSelfToServer(force = false, moving = false) {
  if (!rt.terrainBounds) return;
  const now = performance.now();
  const interval = moving ? 320 : 4000;
  if (!force && now - rt.lastSyncTime < interval) return;
  rt.lastSyncTime = now;

  const collectedCount = (state.collectedSecrets || []).length;
  const badgeCount = (state.completedZones || []).length + (state.completedLandmarks || []).length;
  const normalizedCustom = normalizeAvatarCustomization(session.avatarCustom, collectedCount, badgeCount);

  fetch("/api/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: CLIENT_ID,
      group: session.groupNumber,
      name: session.playerName,
      branch: session.branch,
      patrol: normalizePatrolId(session.patrol),
      avatarType: session.avatarType || "scout",
      avatarCustom: { ...normalizedCustom, badgeCount },
      role: session.role || "joven",
      x: playerPos.x,
      y: playerPos.y,
      z: playerPos.z,
      rotY: playerGroup.rotation.y,
      moving,
    }),
  }).catch(() => {});
}

// --- LIVE GROUP CHAT & INTERACTIVE MAP PINGS ---
function updateChatUnreadBadge() {
  if (!chatUnreadBadgeEl) return;
  const count = rt.unreadChatCount || 0;
  chatUnreadBadgeEl.textContent = count > 9 ? "9+" : String(count);
  chatUnreadBadgeEl.classList.toggle("hidden", count <= 0);
}

export function registerMapPing(x, z, name, text) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return;
  rt.activeMapPings = (rt.activeMapPings || []).filter((p) => Date.now() - p.ts < 20000);
  rt.activeMapPings.push({ x, z, name: name || "Scout", text: text || "Alerta", ts: Date.now() });
  if (rt.activeMapPings.length > 8) rt.activeMapPings.shift();
}

export function renderChatDrawer() {
  if (!chatMessagesEl) return;
  chatMessagesEl.innerHTML = "";
  const list = rt.chatMessages || [];
  if (list.length === 0) {
    const empty = document.createElement("div");
    empty.className = "chat-empty";
    empty.textContent = "Aún no hay mensajes. Envía un saludo, aviso o tu ubicación en el barrio.";
    chatMessagesEl.appendChild(empty);
    return;
  }

  for (const msg of list) {
    const isMine = msg.fromId === CLIENT_ID;
    const item = document.createElement("div");
    item.className = `chat-msg ${isMine ? "is-mine" : ""} ${msg.kind === "signal" || msg.kind === "ping" ? "is-ping" : ""}`;

    const head = document.createElement("div");
    head.className = "chat-msg-head";
    const patrol = getPatrolById(msg.patrol);
    const authorSpan = document.createElement("span");
    authorSpan.textContent = `${patrol.icon} ${msg.name || "Scout"}${isMine ? " (Tú)" : ""}`;
    const timeSpan = document.createElement("span");
    const d = new Date(msg.ts || Date.now());
    timeSpan.textContent = d.toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" });
    head.appendChild(authorSpan);
    head.appendChild(timeSpan);
    item.appendChild(head);

    const body = document.createElement("div");
    body.className = "chat-msg-body";
    body.textContent = msg.text || "";
    item.appendChild(body);

    if (typeof msg.x === "number" && typeof msg.z === "number") {
      const goBtn = document.createElement("button");
      goBtn.type = "button";
      goBtn.className = "chat-go-ping-btn";
      goBtn.textContent = "📍 Ir a ubicación";
      goBtn.addEventListener("click", () => {
        walkPlayerTo(msg.x, msg.z, false);
        registerMapPing(msg.x, msg.z, msg.name, msg.text);
        playClickPop();
        showMapToast(`🧭 Caminando hacia la alerta de ${msg.name || "tu compañero"}`, 2400);
        if (window.innerWidth <= 820 && chatDrawerEl) {
          rt.chatDrawerOpen = false;
          chatDrawerEl.classList.add("hidden");
        }
      });
      item.appendChild(goBtn);
    }

    chatMessagesEl.appendChild(item);
  }
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
}

function appendChatMessage(msg) {
  rt.chatMessages = rt.chatMessages || [];
  if (msg.id && rt.chatMessages.some((m) => m.id === msg.id)) return;
  rt.chatMessages.push(msg);
  if (rt.chatMessages.length > 30) rt.chatMessages.shift();

  if (typeof msg.x === "number" && typeof msg.z === "number") {
    registerMapPing(msg.x, msg.z, msg.name, msg.text);
  }

  if (!rt.chatDrawerOpen && msg.fromId !== CLIENT_ID) {
    rt.unreadChatCount = (rt.unreadChatCount || 0) + 1;
    updateChatUnreadBadge();
    if (msg.kind === "ping") {
      playScoutWhistle();
      showMapToast(`📍 ${msg.name}: ${msg.text}`, 3400);
    } else if (msg.kind !== "signal") {
      playClickPop();
      showMapToast(`💬 ${msg.name}: ${msg.text}`, 2800);
    }
  }
  renderChatDrawer();
}

export function sendGroupChat(text, { includePing = false, kind = "chat" } = {}) {
  const clean = String(text || "").trim().slice(0, 180);
  if (!clean) return;
  const payload = {
    id: CLIENT_ID,
    group: session.groupNumber,
    name: session.playerName,
    patrol: normalizePatrolId(session.patrol),
    kind: includePing ? "ping" : kind,
    text: clean,
    x: includePing ? playerPos.x : null,
    z: includePing ? playerPos.z : null,
  };
  if (includePing) {
    registerMapPing(playerPos.x, playerPos.z, session.playerName, clean);
  }
  fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data && data.ok && data.message) {
        appendChatMessage(data.message);
      }
    })
    .catch(() => {
      // Offline fallback: show locally so user always gets feedback
      appendChatMessage({
        id: `local_${Date.now()}`,
        fromId: CLIENT_ID,
        name: session.playerName,
        patrol: normalizePatrolId(session.patrol),
        kind: includePing ? "ping" : kind,
        text: clean,
        x: includePing ? playerPos.x : null,
        z: includePing ? playerPos.z : null,
        ts: Date.now(),
      });
    });
}

// Smoothly animate live connected multiplayer teammates
export function updateRemotePlayers(dt, elapsed) {
    // Smoothly animate live connected multiplayer teammates
    remotePlayers.forEach((rp) => {
      rp.mesh.position.lerp(rp.targetPos, Math.min(1, dt * 10));
      rp.mesh.rotation.y = rp.targetRotY;
      animateScoutAvatar(rp.mesh, rp.moving, false, dt, elapsed);
      projectToScreen(rp.mesh.position, rp.label, 0.25, { kind: "player" });
    });
}

function openConfirmModal({
  title = "Confirmar acción",
  subtitle = "Esta acción afecta al progreso compartido del grupo",
  message = "",
  confirmLabel = "Confirmar",
}) {
  const modal = document.getElementById("confirm-modal");
  const titleEl = document.getElementById("confirm-modal-title");
  const subtitleEl = document.getElementById("confirm-modal-subtitle");
  const msgEl = document.getElementById("confirm-modal-message");
  const cancelBtn = document.getElementById("confirm-cancel-btn");
  const okBtn = document.getElementById("confirm-ok-btn");

  if (!modal || !cancelBtn || !okBtn) {
    return Promise.resolve(false);
  }

  if (titleEl) titleEl.textContent = title;
  if (subtitleEl) subtitleEl.textContent = subtitle;
  if (msgEl) msgEl.textContent = message;
  okBtn.textContent = confirmLabel;
  modal.classList.remove("hidden");

  return new Promise((resolve) => {
    const cleanup = (accepted) => {
      modal.classList.add("hidden");
      cancelBtn.removeEventListener("click", onCancel);
      okBtn.removeEventListener("click", onConfirm);
      modal.removeEventListener("click", onBackdrop);
      document.removeEventListener("keydown", onKeyDown);
      resolve(accepted);
    };
    const onCancel = () => cleanup(false);
    const onConfirm = () => cleanup(true);
    const onBackdrop = (e) => {
      if (e.target === modal) cleanup(false);
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") cleanup(false);
    };
    cancelBtn.addEventListener("click", onCancel);
    okBtn.addEventListener("click", onConfirm);
    modal.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKeyDown);
  });
}

// Scarf config, group reset and quick scout signals
export function initMultiplayerControls() {
  if (saveScarfBtn) {
    saveScarfBtn.addEventListener("click", () => {
      const scarfPrimary = scarfPrimaryInput ? scarfPrimaryInput.value : "#16a34a";
      const scarfBorder = scarfBorderInput ? scarfBorderInput.value : "#facc15";
      state.groupConfig = { scarfPrimary, scarfBorder };
      saveGroupState();
      applyScarfColorsEverywhere();
      playClickPop();
      showMapToast(`🧣 Pañoleta oficial aplicada al Grupo ${session.groupNumber}`, 2600);

      fetch("/api/group/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          group: session.groupNumber,
          clientId: CLIENT_ID,
          author: session.playerName,
          scarfPrimary,
          scarfBorder,
        }),
      }).catch(() => {});
    });
  }

  const resetBtn = document.getElementById("reset-progress-btn");
  if (resetBtn) {
    resetBtn.addEventListener("click", async () => {
      const confirmed = await openConfirmModal({
        title: `Reiniciar Grupo ${session.groupNumber}`,
        subtitle: "Mapa, campamento y bitácora compartida",
        message: `¿Seguro que quieres reiniciar el mapa, campamento y bitácora compartida del Grupo ${session.groupNumber} para todos los compañeros?`,
        confirmLabel: "Sí, reiniciar grupo",
      });
      if (!confirmed) return;

      setState(createDefaultGroupState());
      saveGroupState();
      reloadGroupFogVisuals();
      syncAllWorldPropsFromState();
      renderAllUI();

      fetch("/api/group/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          group: session.groupNumber,
          clientId: CLIENT_ID,
          author: session.playerName,
        }),
      }).catch(() => {});
    });
  }

  document.querySelectorAll("[data-signal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const text = btn.dataset.signal;
      playScoutWhistle();
      registerMapPing(playerPos.x, playerPos.z, session.playerName, text);
      showMapToast(`Tú: ${text}`, 2400);
      fetch("/api/signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: CLIENT_ID,
          group: session.groupNumber,
          name: session.playerName,
          patrol: normalizePatrolId(session.patrol),
          text,
          x: playerPos.x,
          z: playerPos.z,
        }),
      }).catch(() => {});
    });
  });

  // Live Group Chat Drawer controls
  const setChatOpen = (open) => {
    rt.chatDrawerOpen = open;
    if (chatDrawerEl) chatDrawerEl.classList.toggle("hidden", !open);
    if (open) {
      rt.unreadChatCount = 0;
      updateChatUnreadBadge();
      renderChatDrawer();
      if (window.innerWidth <= 820 && sidePanel && !sidePanel.classList.contains("collapsed")) {
        sidePanel.classList.add("collapsed");
        if (togglePanelBtn) togglePanelBtn.textContent = "🎯 Menú";
      }
      if (chatInputEl) chatInputEl.focus();
    }
  };

  if (toggleChatBtn) {
    toggleChatBtn.addEventListener("click", () => {
      setChatOpen(!rt.chatDrawerOpen);
      playClickPop();
    });
  }
  if (chatCloseBtn) {
    chatCloseBtn.addEventListener("click", () => {
      setChatOpen(false);
      playClickPop();
    });
  }
  if (chatFormEl && chatInputEl) {
    chatFormEl.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const val = chatInputEl.value.trim();
      if (!val) return;
      chatInputEl.value = "";
      playClickPop();
      sendGroupChat(val, { includePing: false, kind: "chat" });
    });
  }
  if (chatPingBtn) {
    chatPingBtn.addEventListener("click", () => {
      const customText = chatInputEl && chatInputEl.value.trim() ? chatInputEl.value.trim() : "📍 ¡Reunámonos aquí en El Bosque!";
      if (chatInputEl) chatInputEl.value = "";
      playScoutWhistle();
      sendGroupChat(customText, { includePing: true, kind: "ping" });
      showMapToast("📍 Ubicación compartida en el minimapa y chat del grupo", 2400);
    });
  }

  renderChatDrawer();
}
