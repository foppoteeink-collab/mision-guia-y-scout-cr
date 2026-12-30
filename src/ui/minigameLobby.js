// Catálogo "Juegos Guía y Scout" y Lobby Universal de Minijuegos
// Pure helpers are exported for unit testing without requiring a DOM.

export const MINIGAME_IDS = Object.freeze([
  "robando_la_caza",
  "argolla_india",
  "duelo_nudos",
  "juego_kim",
]);

const GAME_ID_ALIASES = Object.freeze({
  robando_la_caza: "robando_la_caza",
  caza: "robando_la_caza",
  argolla_india: "argolla_india",
  argolla: "argolla_india",
  duelo_nudos: "duelo_nudos",
  nudos: "duelo_nudos",
  juego_kim: "juego_kim",
  kim: "juego_kim",
});

export const MATCHMAKING_MODES = Object.freeze([
  { id: "red", icon: "🌐", label: "Red Scout" },
  { id: "group", icon: "🏕️", label: "Grupo" },
  { id: "bots", icon: "🤖", label: "Solo vs Bots" },
]);

export const SCOUT_BOT_POOL = Object.freeze([
  { name: "Sofía M.", avatar: "guia", group: 10, patrol: "Águilas" },
  { name: "Carlos V.", avatar: "scout", group: 42, patrol: "Jaguares" },
  { name: "Mateo R.", avatar: "scout", group: 17, patrol: "Quetzales" },
  { name: "Valeria C.", avatar: "guia", group: 25, patrol: "Tucanes" },
  { name: "Diego A.", avatar: "scout", group: 8, patrol: "Águilas" },
  { name: "Camila S.", avatar: "guia", group: 33, patrol: "Jaguares" },
  { name: "Andrés P.", avatar: "scout", group: 51, patrol: "Quetzales" },
  { name: "Lucía F.", avatar: "guia", group: 19, patrol: "Tucanes" },
]);

export const MINIGAME_CATALOG = Object.freeze([
  {
    id: "robando_la_caza",
    starter: "startRobandoLaCaza",
    title: "ROBANDO LA CAZA",
    shortTitle: "Robando la Caza",
    subtitle: "Niebla, sigilo y duelo en El Bosque",
    cardTag: "1v1 / 2v2 / 4v4",
    ctaLabel: "¡JUGAR AHORA!",
    featured: true,
    image: "/ui/minigames/card_robando_la_caza.webp",
    emblem: "flags",
    kind: "team",
    defaultFormat: "2v2",
    formats: [
      { id: "1v1", label: "1v1", teamSize: 1, scope: "park", meta: "Parque El Bosque" },
      { id: "2v2", label: "2v2", teamSize: 2, scope: "park", meta: "Parque El Bosque" },
      { id: "4v4", label: "4v4 Gran Juego", teamSize: 4, scope: "neighborhood", meta: "Todo el Barrio" },
    ],
    durationLabel: "Al mejor de 3 rondas · Duración: ~3 min",
    hasElementalCycle: true,
    steps: [
      {
        num: 1,
        icon: "🚩",
        title: "1. Esconde tu banderín (12 s)",
        desc: "Elige un escondite en tu territorio antes de que empiece la caza.",
      },
      {
        num: 2,
        icon: "🧭",
        title: "2. Explora la niebla densa",
        desc: "Avanza con sigilo siguiendo el pulso de brújula hacia el banderín rival.",
      },
      {
        num: 3,
        icon: "⚔️",
        title: "3. Duelo al cruzarse",
        desc: "🔥 Fuego → 🪵 Madera → 💧 Agua → 🔥 Fuego",
        isCycle: true,
      },
    ],
    controls: [
      { keys: "WASD / 🕹️", label: "Moverse / Correr" },
      { keys: "E / 👆", label: "Esconder / Capturar Banderín" },
      { keys: "🔥 🪵 💧", label: "Duelo Elemental" },
    ],
  },
  {
    id: "argolla_india",
    starter: "startArgollaIndia",
    title: "ARGOLLA INDIA",
    shortTitle: "Argolla India",
    subtitle: "Puntería, agilidad y destreza con aros",
    cardTag: "1v1 / 2v2",
    ctaLabel: "ENTRAR",
    featured: false,
    image: "/ui/minigames/card_argolla_india.webp",
    emblem: "rings",
    kind: "team",
    defaultFormat: "2v2",
    formats: [
      { id: "1v1", label: "1v1", teamSize: 1, scope: "park", meta: "Mini Planché" },
      { id: "2v2", label: "2v2", teamSize: 2, scope: "park", meta: "Mini Planché" },
    ],
    durationLabel: "A 3 goles · Máx. 3 pasos · Duración: ~3 min",
    hasElementalCycle: false,
    steps: [
      {
        num: 1,
        icon: "⭕",
        title: "1. Toma la argolla",
        desc: "Recoge el aro en el centro y muévete máximo 3 pasos antes de pasar.",
      },
      {
        num: 2,
        icon: "🤝",
        title: "2. Encadena 3 pases",
        desc: "Combina 3 pases seguidos con tus aliados para habilitar el tiro al bordón.",
      },
      {
        num: 3,
        icon: "🎯",
        title: "3. Encesta en el bordón",
        desc: "Apunta el tiro parabólico al bordón rival para sumar puntos de equipo.",
      },
    ],
    controls: [
      { keys: "WASD / 🕹️", label: "Moverse / Fintar" },
      { keys: "Shift / ⚡", label: "Sprint táctico" },
      { keys: "Espacio / 🎯", label: "Pasar / Lanzar Argolla" },
    ],
  },
  {
    id: "duelo_nudos",
    starter: "startKimAndKnots",
    title: "DUELO DE NUDOS",
    shortTitle: "Duelo de Nudos",
    subtitle: "Domina los nudos contra el reloj",
    cardTag: "Solo",
    ctaLabel: "ENTRAR",
    featured: false,
    image: "/ui/minigames/card_duelo_nudos.webp",
    emblem: "knot",
    kind: "solo",
    defaultFormat: "solo",
    formats: [
      { id: "solo", label: "Solo", teamSize: 1, scope: "park", meta: "Contrarreloj" },
    ],
    difficulties: [
      { id: "explorador", label: "Explorador", hint: "Nudos base · Ritmo cómodo" },
      { id: "pionero", label: "Pionero", hint: "Contrarreloj clásico" },
      { id: "maestro", label: "Maestro", hint: "Alta velocidad · +XP" },
    ],
    defaultDifficulty: "pionero",
    durationLabel: "Modo Solo · Contrarreloj · Duración: ~2 min",
    hasElementalCycle: false,
    steps: [
      {
        num: 1,
        icon: "🪢",
        title: "1. Identifica el reto",
        desc: "Lee el uso en campamento (unión, amarre, rescate o anclaje).",
      },
      {
        num: 2,
        icon: "⏱️",
        title: "2. Responde rápido",
        desc: "Elige el nudo oficial correcto antes de que se agote el tiempo.",
      },
      {
        num: 3,
        icon: "🏅",
        title: "3. Suma racha scout",
        desc: "Encadena aciertos para ganar XP e insignias para tu patrulla.",
      },
    ],
    controls: [
      { keys: "Clic / 👆", label: "Seleccionar nudo" },
      { keys: "1 – 4", label: "Atajo rápido en PC" },
      { keys: "Esc", label: "Pausar / Volver" },
    ],
  },
  {
    id: "juego_kim",
    starter: "startKimAndKnots",
    title: "JUEGO DE KIM",
    shortTitle: "Juego de Kim",
    subtitle: "Memoria, observación y agudeza scout",
    cardTag: "Solo",
    ctaLabel: "ENTRAR",
    featured: false,
    image: "/ui/minigames/card_juego_kim.webp",
    emblem: "kim",
    kind: "solo",
    defaultFormat: "solo",
    formats: [
      { id: "solo", label: "Solo", teamSize: 1, scope: "park", meta: "Observación" },
    ],
    difficulties: [
      { id: "explorador", label: "Explorador", hint: "8 s de observación" },
      { id: "pionero", label: "Pionero", hint: "6 s clásicos de Kim" },
      { id: "maestro", label: "Maestro", hint: "4 s · Memoria experta" },
    ],
    defaultDifficulty: "pionero",
    durationLabel: "Modo Solo · Observación 6 s · Duración: ~2 min",
    hasElementalCycle: false,
    steps: [
      {
        num: 1,
        icon: "🔍",
        title: "1. Observa la mesa (6 s)",
        desc: "Memoriza los objetos scouts sobre la mesa antes de cubrirlos.",
      },
      {
        num: 2,
        icon: "🧠",
        title: "2. Detecta qué cambió",
        desc: "Responde con precisión qué objetos estaban o desaparecieron.",
      },
      {
        num: 3,
        icon: "🧭",
        title: "3. Supera tu marca",
        desc: "Consigue puntaje perfecto para sumar puntos de comunidad.",
      },
    ],
    controls: [
      { keys: "Clic / 👆", label: "Elegir objetos recordados" },
      { keys: "Enter", label: "Confirmar respuesta" },
      { keys: "Esc", label: "Pausar / Volver" },
    ],
  },
]);

export function normalizeMinigameId(gameId) {
  if (typeof gameId !== "string") return null;
  const key = gameId.trim().toLowerCase();
  return GAME_ID_ALIASES[key] || null;
}

export function getMinigameConfig(gameId) {
  const canonicalId = normalizeMinigameId(gameId);
  if (!canonicalId) return null;
  return MINIGAME_CATALOG.find((g) => g.id === canonicalId) || null;
}

export function resolveMatchConfig(gameId, options = {}) {
  const game = getMinigameConfig(gameId);
  if (!game) {
    throw new Error(`Unknown minigame id: ${String(gameId)}`);
  }

  if (game.kind === "solo") {
    const validDiff = game.difficulties?.some((d) => d.id === options.difficulty)
      ? options.difficulty
      : game.defaultDifficulty || "pionero";
    return {
      gameId: game.id,
      starter: game.starter,
      kind: "solo",
      format: "solo",
      scope: "park",
      teamSize: 1,
      totalPlayers: 1,
      matchmakingMode: "solo",
      difficulty: validDiff,
    };
  }

  const requestedFormat = options.format || game.defaultFormat;
  const formatSpec =
    game.formats.find((f) => f.id === requestedFormat) ||
    game.formats.find((f) => f.id === game.defaultFormat) ||
    game.formats[0];

  const validMode = MATCHMAKING_MODES.some((m) => m.id === options.matchmakingMode)
    ? options.matchmakingMode
    : "red";

  const scope =
    formatSpec.id === "4v4" ? "neighborhood" : formatSpec.scope || "park";

  return {
    gameId: game.id,
    starter: game.starter,
    kind: "team",
    format: formatSpec.id,
    scope,
    teamSize: formatSpec.teamSize,
    totalPlayers: formatSpec.teamSize * 2,
    matchmakingMode: validMode,
  };
}

function formatGroupPatrol(group, patrol) {
  const gText = group ? `Grupo ${group}` : "Grupo 10";
  const pText = patrol ? ` · ${patrol}` : "";
  return `${gText}${pText}`;
}

export function buildLobbyRoster(gameId, options = {}) {
  const config = resolveMatchConfig(gameId, options);
  const player = options.player || {};
  const peers = Array.isArray(options.peers) ? options.peers : [];

  const selfName = player.name || "Tú";
  const selfGroup = player.groupNumber || 10;
  const selfPatrol = player.patrolLabel || "Águilas";
  const selfAvatar = player.avatar || "scout";

  const selfSlot = {
    id: "self",
    name: selfName,
    displayName: "Tú",
    subtitle: formatGroupPatrol(selfGroup, selfPatrol),
    avatar: selfAvatar,
    isSelf: true,
    isBot: false,
    ready: true,
    badge: "LISTO",
  };

  if (config.kind === "solo") {
    return {
      ...config,
      allyTeam: [selfSlot],
      rivalTeam: [],
      readyCount: 1,
      botCount: 0,
      humanCount: 1,
    };
  }

  const teamSize = config.teamSize;
  const allyTeam = [selfSlot];
  const rivalTeam = [];

  // Select eligible real peers based on matchmakingMode
  let eligiblePeers = [];
  if (config.matchmakingMode === "bots") {
    eligiblePeers = [];
  } else if (config.matchmakingMode === "group") {
    eligiblePeers = peers.filter(
      (p) => p && (p.groupNumber == null || Number(p.groupNumber) === Number(selfGroup))
    );
  } else {
    eligiblePeers = peers.filter(Boolean);
  }

  let peerIdx = 0;
  const takeNextPeerSlot = () => {
    if (peerIdx >= eligiblePeers.length) return null;
    const p = eligiblePeers[peerIdx++];
    return {
      id: p.id || `peer_${peerIdx}`,
      name: p.name || `Scout ${peerIdx}`,
      displayName: p.name || `Scout ${peerIdx}`,
      subtitle: formatGroupPatrol(p.groupNumber || selfGroup, p.patrolLabel || "Tropa"),
      avatar: p.avatar || "scout",
      isSelf: false,
      isBot: false,
      ready: true,
      badge: "LISTO",
    };
  };

  let botIdx = 0;
  const takeNextBotSlot = () => {
    const template = SCOUT_BOT_POOL[botIdx % SCOUT_BOT_POOL.length];
    botIdx += 1;
    return {
      id: `bot_${botIdx}`,
      name: template.name,
      displayName: template.name,
      subtitle: "[BOT]",
      avatar: template.avatar,
      isSelf: false,
      isBot: true,
      ready: true,
      badge: "LISTO",
    };
  };

  // Fill ally team first with peers (if any), then Bots
  while (allyTeam.length < teamSize) {
    const peerSlot = takeNextPeerSlot();
    allyTeam.push(peerSlot || takeNextBotSlot());
  }

  // Fill rival team with remaining peers (for "red" or "group" scrimmage), then Bots
  while (rivalTeam.length < teamSize) {
    const peerSlot = takeNextPeerSlot();
    rivalTeam.push(peerSlot || takeNextBotSlot());
  }

  const allSlots = [...allyTeam, ...rivalTeam];
  const botCount = allSlots.filter((s) => s.isBot).length;
  const humanCount = allSlots.length - botCount;

  return {
    ...config,
    allyTeam,
    rivalTeam,
    readyCount: allSlots.filter((s) => s.ready).length,
    botCount,
    humanCount,
  };
}

// =========================================================================
// SVG EMBLEMS & UI RENDERING
// =========================================================================

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderCardEmblemSvg(emblem) {
  switch (emblem) {
    case "flags":
      return `<svg viewBox="0 0 40 40" aria-hidden="true">
        <line x1="12" y1="31" x2="27" y2="11" stroke="#5c361a" stroke-width="2.6" stroke-linecap="round"/>
        <line x1="28" y1="31" x2="13" y2="11" stroke="#5c361a" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M13 11 L23 14 L18 20 Z" fill="#f8fafc" stroke="#3f2712" stroke-width="1"/>
        <path d="M27 11 L17 14 L22 20 Z" fill="#dc2626" stroke="#3f2712" stroke-width="1"/>
      </svg>`;
    case "rings":
      return `<svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="15" cy="17" r="7" fill="none" stroke="#c2410c" stroke-width="3.2"/>
        <circle cx="15" cy="17" r="7" fill="none" stroke="#fed7aa" stroke-width="1" stroke-dasharray="3 3"/>
        <line x1="14" y1="30" x2="28" y2="12" stroke="#5c361a" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M25 14 L30 10 L29 17 Z" fill="#dc2626"/>
      </svg>`;
    case "knot":
      return `<svg viewBox="0 0 40 40" aria-hidden="true">
        <path d="M7 20 C11 12, 20 12, 20 20 C20 28, 29 28, 33 20" fill="none" stroke="#e7c389" stroke-width="4" stroke-linecap="round"/>
        <path d="M7 20 C11 28, 20 28, 20 20 C20 12, 29 12, 33 20" fill="none" stroke="#c49552" stroke-width="3.4" stroke-linecap="round"/>
        <circle cx="20" cy="20" r="2.2" fill="#7c4d21"/>
      </svg>`;
    case "kim":
    default:
      return `<svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="17" cy="17" r="7.5" fill="#bae6fd" fill-opacity="0.55" stroke="#475569" stroke-width="2.6"/>
        <line x1="22.5" y1="22.5" x2="30" y2="30" stroke="#78350f" stroke-width="3.4" stroke-linecap="round"/>
        <circle cx="26" cy="13" r="5" fill="#fef3c7" stroke="#b45309" stroke-width="1.6"/>
        <path d="M26 9.5 L27.3 13 L26 16.5 L24.7 13 Z" fill="#dc2626"/>
      </svg>`;
  }
}

function renderScoutAvatarSvg(avatar, isBot) {
  const hatColor = avatar === "guia" ? "#1e40af" : "#78512b";
  const scarfColor = isBot ? "#dc2626" : "#15803d";
  const shirtColor = "#2563eb";
  return `<svg viewBox="0 0 44 44" aria-hidden="true">
    <rect width="44" height="44" rx="8" fill="${isBot ? "#e7dcc5" : "#dce8d5"}"/>
    <path d="M10 42 C11 32, 33 32, 34 42 Z" fill="${shirtColor}"/>
    <path d="M16 32 L22 39 L28 32 Z" fill="${scarfColor}"/>
    <circle cx="22" cy="22" r="8.5" fill="#f3c69f"/>
    <circle cx="19" cy="22" r="1.2" fill="#1e293b"/>
    <circle cx="25" cy="22" r="1.2" fill="#1e293b"/>
    <path d="M19.5 25.5 Q22 27.5 24.5 25.5" fill="none" stroke="#7c2d12" stroke-width="1.2" stroke-linecap="round"/>
    ${
      avatar === "guia"
        ? `<ellipse cx="22" cy="13.5" rx="9.5" ry="4.5" fill="${hatColor}"/>`
        : `<ellipse cx="22" cy="14.5" rx="12" ry="2.8" fill="${hatColor}"/><path d="M15 14 L18 8 L26 8 L29 14 Z" fill="${hatColor}"/>`
    }
  </svg>`;
}

function renderElementalCycleSvg() {
  return `<div class="mgl-cycle-box" aria-label="Ciclo elemental: Fuego vence a Madera, Madera vence a Agua, Agua vence a Fuego">
    <div class="mgl-cycle-node is-fire"><span>🔥</span><small>Fuego</small></div>
    <span class="mgl-cycle-arrow" aria-hidden="true">➜</span>
    <div class="mgl-cycle-node is-wood"><span>🪵</span><small>Madera</small></div>
    <span class="mgl-cycle-arrow" aria-hidden="true">➜</span>
    <div class="mgl-cycle-node is-water"><span>💧</span><small>Agua</small></div>
  </div>`;
}

export function createMinigameLobbyController(options = {}) {
  const {
    containerEl,
    getPlayerProfile = () => ({ name: "Scout", groupNumber: 10, patrolLabel: "Águilas", avatar: "scout" }),
    getOnlinePeers = () => [],
    getOnlineCount = () => 1,
    getBestScore = () => null,
    onLaunchMinigame = () => {},
    onClose = () => {},
  } = options;

  let rootEl = containerEl;
  if (!rootEl && typeof document !== "undefined") {
    rootEl = document.getElementById("minigame-lobby-modal");
  }

  let view = "catalog"; // "catalog" | "lobby"
  let selectedGameId = "robando_la_caza";
  let selectedFormat = "2v2";
  let selectedMode = "red";
  let selectedDifficulty = "pionero";
  let open = false;

  function renderOnlinePill() {
    const count = Math.max(1, Number(getOnlineCount()) || 1);
    return `<div class="mgl-online-pill" aria-live="polite">
      <span class="mgl-online-dot" aria-hidden="true"></span>
      <span>RED GUÍA Y SCOUT · ${count} EN LÍNEA</span>
    </div>`;
  }

  function renderCatalogHtml() {
    const cardsHtml = MINIGAME_CATALOG.map((game) => {
      const featuredClass = game.featured ? "is-featured" : "";
      const ctaClass = game.featured ? "mgl-card-cta is-primary" : "mgl-card-cta";
      const ctaIcon = game.featured ? "⚔️ " : "";
      return `
        <article class="mgl-game-card ${featuredClass}" data-mgl-game="${game.id}" tabindex="0" role="button" aria-label="Abrir lobby de ${escapeHtml(game.shortTitle)}">
          <div class="mgl-card-emblem">${renderCardEmblemSvg(game.emblem)}</div>
          <div class="mgl-card-inner">
            <span class="mgl-card-tag">${escapeHtml(game.cardTag)}</span>
            <h3 class="mgl-card-title">${escapeHtml(game.title)}</h3>
            <div class="mgl-card-art-frame">
              <img src="${game.image}" alt="${escapeHtml(game.shortTitle)}" loading="eager" decoding="async" />
            </div>
            <p class="mgl-card-sub">${escapeHtml(game.subtitle)}</p>
            <button type="button" class="${ctaClass}" data-mgl-open="${game.id}">
              ${ctaIcon}${escapeHtml(game.ctaLabel)}
            </button>
          </div>
        </article>
      `;
    }).join("");

    return `
      <div class="mgl-shell mgl-shell-catalog" role="dialog" aria-modal="true" aria-labelledby="mgl-catalog-heading">
        <header class="mgl-topbar">
          <button type="button" class="mgl-wood-btn" data-mgl-action="close">
            <span aria-hidden="true">←</span> Volver al Barrio
          </button>

          <div class="mgl-crest-banner">
            <div class="mgl-fleur-crest" aria-hidden="true">⚜️</div>
            <div class="mgl-wood-plaque">
              <h2 id="mgl-catalog-heading">JUEGOS GUÍA Y SCOUT</h2>
            </div>
            <div class="mgl-sub-plaque">MINIJUEGOS Y DESAFÍOS DE PATRULLA</div>
          </div>

          ${renderOnlinePill()}
        </header>

        <div class="mgl-catalog-grid" role="list">
          ${cardsHtml}
        </div>

        <footer class="mgl-bottom-ribbon">
          <span>🏆 ¡GANA INSIGNIAS Y PUNTOS DE COMUNIDAD PARA TU GRUPO!</span>
        </footer>
      </div>
    `;
  }

  function renderSlotCard(slot) {
    return `
      <div class="mgl-slot-card ${slot.isSelf ? "is-self" : ""} ${slot.isBot ? "is-bot" : ""}">
        <div class="mgl-slot-avatar">${renderScoutAvatarSvg(slot.avatar, slot.isBot)}</div>
        <div class="mgl-slot-meta">
          <strong class="mgl-slot-name">${escapeHtml(slot.displayName)}</strong>
          <span class="mgl-slot-sub">${escapeHtml(slot.subtitle)}</span>
          <span class="mgl-ready-badge">${escapeHtml(slot.badge)}</span>
        </div>
      </div>
    `;
  }

  function renderLobbyHtml() {
    const game = getMinigameConfig(selectedGameId) || MINIGAME_CATALOG[0];
    const player = getPlayerProfile();
    const peers = getOnlinePeers();
    const roster = buildLobbyRoster(game.id, {
      format: selectedFormat,
      matchmakingMode: selectedMode,
      difficulty: selectedDifficulty,
      player,
      peers,
    });

    const isTeam = roster.kind === "team";

    let leftBodyHtml = "";
    if (isTeam) {
      const modeTabsHtml = MATCHMAKING_MODES.map((m) => {
        const active = roster.matchmakingMode === m.id ? "is-active" : "";
        return `<button type="button" class="mgl-mode-tab ${active}" data-mgl-mode="${m.id}" aria-pressed="${roster.matchmakingMode === m.id}">
          <span aria-hidden="true">${m.icon}</span> ${escapeHtml(m.label)}
        </button>`;
      }).join("");

      const formatPillsHtml = game.formats.map((f) => {
        const active = roster.format === f.id ? "is-active" : "";
        const scopeTag = f.scope === "neighborhood" ? " · Todo el Barrio" : "";
        return `<button type="button" class="mgl-format-pill ${active}" data-mgl-format="${f.id}" aria-pressed="${roster.format === f.id}">
          <strong>${escapeHtml(f.label)}</strong>
          ${scopeTag ? `<small>Barrio</small>` : ""}
        </button>`;
      }).join("");

      leftBodyHtml = `
        <div class="mgl-mode-tabs" role="tablist" aria-label="Modo de emparejamiento">
          ${modeTabsHtml}
        </div>
        <div class="mgl-format-row" role="group" aria-label="Formato de partida">
          <span class="mgl-format-label">Formato:</span>
          <div class="mgl-format-pills">${formatPillsHtml}</div>
        </div>
        <div class="mgl-teams-stack">
          <section class="mgl-team-section">
            <div class="mgl-team-heading is-ally">
              <span class="mgl-team-dot">⚜️</span>
              <span>TU EQUIPO</span>
            </div>
            <div class="mgl-slots-grid">
              ${roster.allyTeam.map(renderSlotCard).join("")}
            </div>
          </section>

          <section class="mgl-team-section">
            <div class="mgl-team-heading is-rival">
              <span class="mgl-team-dot">🐺</span>
              <span>EQUIPO RIVAL</span>
            </div>
            <div class="mgl-slots-grid">
              ${roster.rivalTeam.map(renderSlotCard).join("")}
            </div>
          </section>
        </div>
      `;
    } else {
      const bestMark = getBestScore(game.id);
      const diffHtml = (game.difficulties || []).map((d) => {
        const active = roster.difficulty === d.id ? "is-active" : "";
        return `<button type="button" class="mgl-format-pill ${active}" data-mgl-diff="${d.id}" aria-pressed="${roster.difficulty === d.id}">
          <strong>${escapeHtml(d.label)}</strong>
          <small>${escapeHtml(d.hint)}</small>
        </button>`;
      }).join("");

      leftBodyHtml = `
        <div class="mgl-solo-header">
          <span class="mgl-solo-mode-badge">🧭 Modo Solo · Desafío Individual</span>
          <span class="mgl-best-badge">${bestMark ? `🏆 Mejor marca: ${escapeHtml(bestMark)}` : "🌟 Sin marca aún"}</span>
        </div>
        <section class="mgl-team-section">
          <div class="mgl-team-heading is-ally">
            <span class="mgl-team-dot">⚜️</span>
            <span>TU FICHA SCOUT</span>
          </div>
          <div class="mgl-slots-grid is-solo">
            ${renderSlotCard(roster.allyTeam[0])}
          </div>
        </section>
        <section class="mgl-team-section">
          <div class="mgl-team-heading is-ally">
            <span class="mgl-team-dot">🎯</span>
            <span>DIFICULTAD DEL RETO</span>
          </div>
          <div class="mgl-diff-grid">${diffHtml}</div>
        </section>
      `;
    }

    const stepsHtml = game.steps.map((step) => {
      return `
        <div class="mgl-step-card">
          <div class="mgl-step-visual">
            ${step.isCycle ? renderElementalCycleSvg() : `<span class="mgl-step-emoji" aria-hidden="true">${step.icon}</span>`}
          </div>
          <strong class="mgl-step-title">${escapeHtml(step.title)}</strong>
          <p class="mgl-step-desc">${escapeHtml(step.desc)}</p>
        </div>
      `;
    }).join("");

    const controlsHtml = game.controls.map((c) => {
      return `
        <div class="mgl-control-item">
          <span class="mgl-control-keys">${escapeHtml(c.keys)}</span>
          <span class="mgl-control-label">${escapeHtml(c.label)}</span>
        </div>
      `;
    }).join("");

    const activeFormatSpec = game.formats.find((f) => f.id === roster.format) || game.formats[0];
    const scopeLabel = roster.scope === "neighborhood" ? "Gran Juego · Todo el Barrio" : activeFormatSpec.meta;
    const footerMeta = isTeam
      ? `Formato: ${activeFormatSpec.label} · ${scopeLabel} · ${game.durationLabel}`
      : game.durationLabel;
    const readyPillText = isTeam
      ? `LISTO · ${roster.readyCount} / ${roster.totalPlayers} JUGADORES`
      : `LISTO · MODO SOLO`;

    return `
      <div class="mgl-shell mgl-shell-lobby" role="dialog" aria-modal="true" aria-labelledby="mgl-lobby-heading">
        <header class="mgl-topbar">
          <div class="mgl-topbar-left-actions">
            <button type="button" class="mgl-wood-btn" data-mgl-action="back-catalog">
              <span aria-hidden="true">←</span> Juegos
            </button>
            <button type="button" class="mgl-wood-btn is-subtle" data-mgl-action="close">
              Barrio
            </button>
          </div>

          <div class="mgl-crest-banner is-lobby">
            <div class="mgl-fleur-crest" aria-hidden="true">
              <span class="mgl-scarf-left"></span>
              <span>⚜️</span>
              <span class="mgl-scarf-right"></span>
            </div>
            <div class="mgl-wood-plaque">
              <h2 id="mgl-lobby-heading">${escapeHtml(game.title)}</h2>
            </div>
            <div class="mgl-sub-plaque">${escapeHtml(game.subtitle.toUpperCase())}</div>
          </div>

          ${renderOnlinePill()}
        </header>

        <div class="mgl-lobby-columns">
          <section class="mgl-panel mgl-panel-left">
            <div class="mgl-panel-ribbon">SALA DE PARTIDA</div>
            <div class="mgl-parchment">
              ${leftBodyHtml}
            </div>
          </section>

          <section class="mgl-panel mgl-panel-right">
            <div class="mgl-panel-ribbon">CONTROLES &amp; REGLAS</div>
            <div class="mgl-parchment">
              <div class="mgl-section-label">CÓMO SE JUEGA</div>
              <div class="mgl-steps-grid">
                ${stepsHtml}
              </div>

              <div class="mgl-section-label">CONTROLES DE JUEGO</div>
              <div class="mgl-controls-bar">
                ${controlsHtml}
              </div>

              <div class="mgl-meta-strip">${escapeHtml(footerMeta)}</div>
            </div>
          </section>
        </div>

        <footer class="mgl-lobby-footer">
          <button type="button" class="mgl-start-btn" data-mgl-action="launch">
            ¡INICIAR PARTIDA!
          </button>
          <div class="mgl-ready-footer-pill">${escapeHtml(readyPillText)}</div>
        </footer>
      </div>
    `;
  }

  function render() {
    if (!rootEl) return;
    rootEl.innerHTML = view === "catalog" ? renderCatalogHtml() : renderLobbyHtml();
  }

  function handleClick(ev) {
    if (!open || !rootEl) return;
    if (ev.target === rootEl) {
      close();
      return;
    }

    const actionEl = ev.target.closest("[data-mgl-action]");
    if (actionEl) {
      const action = actionEl.dataset.mglAction;
      if (action === "close") {
        close();
        return;
      }
      if (action === "back-catalog") {
        view = "catalog";
        render();
        return;
      }
      if (action === "launch") {
        const config = resolveMatchConfig(selectedGameId, {
          format: selectedFormat,
          matchmakingMode: selectedMode,
          difficulty: selectedDifficulty,
        });
        close({ silent: true });
        onLaunchMinigame(config.gameId, {
          format: config.format,
          scope: config.scope,
          matchmakingMode: config.matchmakingMode,
          difficulty: config.difficulty,
        });
        return;
      }
    }

    const openBtn = ev.target.closest("[data-mgl-open], [data-mgl-game]");
    if (openBtn && view === "catalog") {
      const gid = openBtn.dataset.mglOpen || openBtn.dataset.mglGame;
      if (gid) {
        openGameLobby(gid);
        return;
      }
    }

    const modeBtn = ev.target.closest("[data-mgl-mode]");
    if (modeBtn) {
      selectedMode = modeBtn.dataset.mglMode;
      render();
      return;
    }

    const formatBtn = ev.target.closest("[data-mgl-format]");
    if (formatBtn) {
      selectedFormat = formatBtn.dataset.mglFormat;
      render();
      return;
    }

    const diffBtn = ev.target.closest("[data-mgl-diff]");
    if (diffBtn) {
      selectedDifficulty = diffBtn.dataset.mglDiff;
      render();
    }
  }

  function handleKeyDown(ev) {
    if (!open) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      close();
      return;
    }
    if ((ev.key === "Enter" || ev.key === " ") && view === "catalog") {
      const card = ev.target && ev.target.closest && ev.target.closest("[data-mgl-game]");
      if (card) {
        ev.preventDefault();
        openGameLobby(card.dataset.mglGame);
      }
    }
  }

  if (rootEl) {
    rootEl.addEventListener("click", handleClick);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("keydown", handleKeyDown);
  }

  function openCatalog() {
    if (!rootEl) return;
    view = "catalog";
    open = true;
    render();
    rootEl.classList.remove("hidden");
  }

  function openGameLobby(gameId, initial = {}) {
    if (!rootEl) return;
    const game = getMinigameConfig(gameId) || MINIGAME_CATALOG[0];
    selectedGameId = game.id;
    selectedFormat = initial.format || game.defaultFormat;
    selectedMode = initial.matchmakingMode || (game.kind === "solo" ? "solo" : "red");
    selectedDifficulty = initial.difficulty || game.defaultDifficulty || "pionero";
    view = "lobby";
    open = true;
    render();
    rootEl.classList.remove("hidden");
  }

  function close({ silent = false } = {}) {
    if (!open) return;
    open = false;
    if (rootEl) {
      rootEl.classList.add("hidden");
    }
    if (!silent) {
      onClose();
    }
  }

  return {
    openCatalog,
    openGameLobby,
    close,
    isOpen: () => open,
    refresh: () => {
      if (open) render();
    },
  };
}
