// DOM node cache + non-intrusive map toast (extracted verbatim from app.js)
export const canvasContainer = document.getElementById("canvas-container");
export const satelliteLabelsLayer = document.getElementById("satellite-labels-layer");
export const markersLayer = document.getElementById("markers-layer");
export const loadingOverlay = document.getElementById("loading-overlay");
export const loadingStatus = document.getElementById("loading-status");
export const loadingBar = document.getElementById("loading-bar");
export const entryModal = document.getElementById("entry-modal");
export const playerNameInput = document.getElementById("player-name-input");
export const groupNumberInput = document.getElementById("group-number-input");
export const entryBranchSelect = document.getElementById("entry-branch-select");
export const entryPatrolSelect = document.getElementById("entry-patrol-select");
export const entryRoleSelect = document.getElementById("entry-role-select");
export const leaderPinGroup = document.getElementById("leader-pin-group");
export const leaderPinInput = document.getElementById("leader-pin-input");
export const avatarPickerEl = document.getElementById("avatar-picker");
export const scarfPrimaryInput = document.getElementById("scarf-primary-input");
export const scarfBorderInput = document.getElementById("scarf-border-input");
export const saveScarfBtn = document.getElementById("save-scarf-btn");
export const impactGridEl = document.getElementById("impact-grid");
export const copyImpactBtn = document.getElementById("copy-impact-btn");
export const bitacoraFiltersEl = document.getElementById("bitacora-filters");
export const bitacoraHintEl = document.getElementById("bitacora-hint");
export const toggleSoundBtn = document.getElementById("toggle-sound-btn");
export const settingsProfileSummaryEl = document.getElementById("settings-profile-summary");
export const settingsChangeProfileBtn = document.getElementById("settings-change-profile-btn");
export const settingsSoundBtn = document.getElementById("settings-sound-btn");
export const settingsFsBtn = document.getElementById("settings-fs-btn");
export const settingsEdgeScrollBtn = document.getElementById("settings-edge-scroll-btn");
export const settingsQualityProfileEl = document.getElementById("settings-quality-profile");
export const settingsPerfBadgeBtn = document.getElementById("settings-perf-badge-btn");
export const perfBadgeEl = document.getElementById("perf-badge");
export const demoRolePillEl = document.getElementById("demo-role-pill");
export const demoToolsHintEl = document.getElementById("demo-tools-hint");
export const demoNextDayBtn = document.getElementById("demo-next-day-btn");
export const demoClearCooldownsBtn = document.getElementById("demo-clear-cooldowns-btn");
export const liveStatusPillEl = document.getElementById("live-status-pill");
export const hudGroupTag = document.getElementById("hud-group-tag");
export const hudPlayerSubtitle = document.getElementById("hud-player-subtitle");
export const eraNameEl = document.getElementById("era-name");
export const xpDisplayEl = document.getElementById("xp-display");
export const communityDisplayEl = document.getElementById("community-display");
export const badgesDisplayEl = document.getElementById("badges-display");
export const zonePillsEl = document.getElementById("zone-pills");
export const missionDetailEl = document.getElementById("mission-detail");
export const scopeIndividualEl = document.getElementById("scope-individual-view");
export const scopeExploreEl = document.getElementById("scope-explore-view");
export const scopeBranchEl = document.getElementById("scope-branch-view");
export const scopeGroupEl = document.getElementById("scope-group-view");
export const scopeCommunityEl = document.getElementById("scope-community-view");
export const patrolLeaderboardEl = document.getElementById("patrol-leaderboard");
export const myPatrolPillEl = document.getElementById("my-patrol-pill");
export const avatarCustomBodyEl = document.getElementById("avatar-custom-body");
export const avatarBadgesChipEl = document.getElementById("avatar-badges-chip");
export const techTreeListEl = document.getElementById("tech-tree-list");
export const badgesGridEl = document.getElementById("badges-grid");
export const bitacoraListEl = document.getElementById("bitacora-list");
export const peersListEl = document.getElementById("peers-list");

// Evidence & Honor Scout Modal DOM
export const evidenceModal = document.getElementById("evidence-modal");
export const evModalIcon = document.getElementById("ev-modal-icon");
export const evModalTitle = document.getElementById("ev-modal-title");
export const evModalSubtitle = document.getElementById("ev-modal-subtitle");
export const evModalStory = document.getElementById("ev-modal-story");
export const evModeBanner = document.getElementById("ev-mode-banner");
export const evMediaSection = document.getElementById("ev-media-section");
export const evFileInput = document.getElementById("ev-file-input");
export const evPreviewBox = document.getElementById("ev-preview-box");
export const evNoteInput = document.getElementById("ev-note-input");
export const evPledgeCheck = document.getElementById("ev-pledge-check");
export const evSubmitBtn = document.getElementById("ev-submit-btn");
export const evCancelBtn = document.getElementById("ev-cancel-btn");

export const compassDialEl = document.getElementById("compass-dial");
export const sidePanel = document.getElementById("side-panel");
export const sidePanelCloseBtn = document.getElementById("side-panel-close-btn");
export const togglePanelBtn = document.getElementById("toggle-panel-btn");
export const openGamesLobbyBtn = document.getElementById("open-games-lobby-btn");
export const minigameLobbyModal = document.getElementById("minigame-lobby-modal");

// Minimap, Full Map Modal & Live Group Chat
export const minimapWidgetEl = document.getElementById("minimap-widget");
export const minimapCanvasEl = document.getElementById("minimap-canvas");
export const minimapToggleBtn = document.getElementById("minimap-toggle-btn");
export const minimapDistanceBadgeEl = document.getElementById("minimap-distance-badge");
export const minimapSectorNameEl = document.getElementById("minimap-sector-name");
export const fullMapModalEl = document.getElementById("fullmap-modal");
export const fullMapCanvasEl = document.getElementById("fullmap-canvas");
export const fullMapCloseBtn = document.getElementById("fullmap-close-btn");
export const fullMapDistanceBadgeEl = document.getElementById("fullmap-distance-badge");
export const chatDrawerEl = document.getElementById("chat-drawer");
export const chatMessagesEl = document.getElementById("chat-messages");
export const chatFormEl = document.getElementById("chat-form");
export const chatInputEl = document.getElementById("chat-input");
export const chatPingBtn = document.getElementById("chat-ping-btn");
export const chatCloseBtn = document.getElementById("chat-close-btn");
export const toggleChatBtn = document.getElementById("toggle-chat-btn");
export const shareLocationBtn = document.getElementById("share-location-btn");
export const chatUnreadBadgeEl = document.getElementById("chat-unread-badge");
export const toggleSprintBtn = document.getElementById("toggle-sprint-btn");
export const toggleBikeBtn = document.getElementById("toggle-bike-btn");

export function setTogglePanelBtnState(open) {
  if (!togglePanelBtn) return;
  const iconEl = togglePanelBtn.querySelector(".hud-panel-btn-icon");
  if (iconEl) {
    iconEl.textContent = open ? "◀" : "🎯";
  } else {
    togglePanelBtn.textContent = open ? "◀ Panel" : "🎯 Panel";
  }
  togglePanelBtn.setAttribute("aria-expanded", open ? "true" : "false");
  togglePanelBtn.classList.toggle("cam-active", Boolean(open));
}

// Non-intrusive map toast (e.g. when clicking a building roof)
const mapToastEl = document.createElement("div");
mapToastEl.className = "map-toast";
document.body.appendChild(mapToastEl);
let toastTimer = null;

export function showMapToast(msg, durationMs = 2000) {
  mapToastEl.textContent = msg;
  mapToastEl.classList.add("visible");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    mapToastEl.classList.remove("visible");
  }, durationMs);
}
