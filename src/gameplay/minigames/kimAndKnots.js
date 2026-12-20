// =========================================================================
// MINIJUEGO 3 (FASE 4): JUEGO DE KIM & TABLERO INTERACTIVO DE NUDOS SCOUT
// =========================================================================
export const KIM_ITEMS = [
  { id: "brujula", icon: "🧭", name: "Brújula" },
  { id: "cuerda", icon: "🪢", name: "Cuerda" },
  { id: "linterna", icon: "🔦", name: "Linterna" },
  { id: "botiquin", icon: "🩹", name: "Botiquín" },
  { id: "fosforos", icon: "🔥", name: "Fósforos" },
  { id: "mapa", icon: "🗺️", name: "Mapa" },
  { id: "panoleta", icon: "⚜️", name: "Pañoleta" },
  { id: "cantimplora", icon: "🥤", name: "Cantimplora" },
  { id: "tienda", icon: "⛺", name: "Tienda" },
  { id: "silbato", icon: "📯", name: "Silbato" },
];

const KIM_ITEM_MAP = new Map(KIM_ITEMS.map((item) => [item.id, item]));
export const KIM_SLOT_COUNT = 5;

export const KNOT_CHALLENGES = [
  {
    id: "llano",
    name: "Nudo Llano / Rizo",
    badge: "Unión de cuerdas",
    usage: "Une dos cuerdas del mismo grosor para vendajes o paquetes.",
    mnemonic: "Derecho sobre izquierdo, pasa por debajo; luego izquierdo sobre derecho.",
    structureSummary:
      "Dos senos opuestos se abrazan de forma plana y simétrica: cada chicote sale paralelo a su propio firme.",
    structureChecks: [
      "Los dos lazos enfrentados se muerden al tensar.",
      "El cabo azul sale a la izquierda y el dorado a la derecha.",
    ],
    tightenGuide:
      "Tira con firmeza de ambos extremos hacia afuera al mismo tiempo para que los dos senos se acoplen parejos sin torcerse.",
    ropeAColor: "#f59e0b",
    ropeBColor: "#38bdf8",
    pole: null,
    boardTags: [
      { x: 76, y: 66, text: "CABO AZUL" },
      { x: 344, y: 244, text: "FIRME DORADO" },
    ],
    basePaths: [
      "M 36 206 C 98 206, 138 192, 178 160 C 214 130, 244 102, 276 106 C 310 110, 314 166, 274 186 C 230 206, 160 184, 108 126 C 82 98, 58 92, 36 92",
    ],
    overBasePaths: [
      "M 220 124 C 242 108, 258 103, 276 106",
      "M 152 178 C 166 170, 180 158, 196 144",
    ],
    startPoint: { x: 380, y: 208 },
    waypoints: [
      {
        x: 286,
        y: 158,
        shortTitle: "Cruzar sobre el cabo azul",
        label: "1. Lleva el chicote dorado por encima del cabo azul derecho.",
        detail:
          "Este primer cruce apoya la cuerda dorada sobre el seno azul para iniciar el entrelazado.",
        segmentCmd: "Q 342 198 286 158",
      },
      {
        x: 210,
        y: 92,
        shortTitle: "Pasar por detrás arriba",
        label: "2. Pasa el chicote por detrás del arco azul superior hacia el centro.",
        detail:
          "Al rodear por detrás aseguras el primer enganche que evita que los cabos se separen.",
        segmentCmd: "Q 254 114 210 92",
      },
      {
        x: 134,
        y: 154,
        shortTitle: "Formar el segundo cruce",
        label: "3. Cruza izquierdo sobre derecho formando el segundo lazo enfrentado.",
        detail:
          "Este segundo cruce en sentido inverso convierte el amarre en un Rizo real y no en un nudo falso.",
        segmentCmd: "Q 162 96 134 154",
      },
      {
        x: 378,
        y: 94,
        shortTitle: "Salir paralelo al firme",
        label: "4. Saca el chicote paralelo a su firme derecho para cerrar el Rizo.",
        detail:
          "Comprueba que el chicote salga junto a su propia cuerda: así el nudo queda plano y fácil de desatar.",
        segmentCmd: "C 192 226 286 184 328 124 Q 350 98 378 94",
      },
    ],
    tightenTips: [
      { id: "left", x: 52, y: 150, label: "Apretar Firme Izq.", arrow: "←" },
      { id: "right", x: 368, y: 150, label: "Apretar Chicote Der.", arrow: "→" },
    ],
  },
  {
    id: "as_de_guia",
    name: "As de Guía",
    badge: "Gaza fija de rescate",
    usage: "Crea una gaza fija que nunca se corre ni se aprieta de más.",
    mnemonic: "El conejo sale de la madriguera, rodea el árbol y vuelve a entrar.",
    structureSummary:
      "Un collar rodea el firme (árbol) y muerde el chicote dentro de la madriguera dejando una gaza inferior fija.",
    structureChecks: [
      "El collar abraza el árbol por detrás y traba el chicote.",
      "La gaza inferior conserva su tamaño sin estrangular.",
    ],
    tightenGuide:
      "Sujeta la gaza fija hacia abajo y tira del firme (árbol) hacia arriba para asentar el collar sin cerrar el lazo.",
    ropeAColor: "#f59e0b",
    ropeBColor: "#fbbf24",
    pole: null,
    boardTags: [
      { x: 236, y: 34, text: "ÁRBOL (FIRME)" },
      { x: 54, y: 150, text: "MADRIGUERA" },
      { x: 242, y: 278, text: "GAZA FIJA" },
    ],
    basePaths: [
      "M 154 26 L 154 132 C 154 184, 96 184, 96 138 C 96 96, 158 94, 176 134 C 194 176, 172 252, 240 254 C 296 256, 326 222, 334 186",
    ],
    overBasePaths: [
      "M 154 58 L 154 102",
      "M 128 104 C 154 100, 168 114, 176 134",
    ],
    startPoint: { x: 336, y: 184 },
    waypoints: [
      {
        x: 134,
        y: 146,
        shortTitle: "Salir de la madriguera",
        label: "1. Sube el chicote saliendo desde abajo por el centro de la madriguera.",
        detail:
          "El ojal funciona como cerradura: el chicote (conejo) siempre entra desde abajo hacia arriba.",
        segmentCmd: "Q 246 202 134 146",
      },
      {
        x: 102,
        y: 74,
        shortTitle: "Subir hacia el árbol",
        label: "2. Lleva el chicote hacia arriba y a la izquierda para rodear el árbol.",
        detail:
          "Acercar el chicote al costado del firme prepara la vuelta completa que fijará la cuerda.",
        segmentCmd: "Q 86 112 102 74",
      },
      {
        x: 204,
        y: 76,
        shortTitle: "Rodear el árbol por detrás",
        label: "3. Pasa por detrás del firme superior rodeando el árbol por completo.",
        detail:
          "Esta vuelta trasera forma el collar que absorbe toda la tensión cuando se aplica carga.",
        segmentCmd: "Q 154 44 204 76",
      },
      {
        x: 146,
        y: 204,
        shortTitle: "Volver a la madriguera",
        label: "4. Baja el chicote entrando de nuevo en la madriguera para fijar la gaza.",
        detail:
          "El chicote sale junto al cabo con el que entró; así la madriguera muerde ambos y bloquea el nudo.",
        segmentCmd: "Q 214 146 146 204",
      },
    ],
    tightenTips: [
      { id: "top", x: 154, y: 44, label: "Tirar Firme (Árbol)", arrow: "↑" },
      { id: "loop", x: 288, y: 242, label: "Asentar Gaza Fija", arrow: "↘" },
    ],
  },
  {
    id: "ballestrinque",
    name: "Ballestrinque",
    badge: "Inicio de amarre",
    usage: "Fija firmemente la cuerda a un bordón o tronco para iniciar amarres.",
    mnemonic: "Primera vuelta alrededor del bordón, cruza en X y muerde por debajo.",
    structureSummary:
      "Dos vueltas abrazan el bordón y una diagonal en X aprisiona el chicote saliendo en dirección opuesta al firme.",
    structureChecks: [
      "Se distingue una X limpia cruzando el frente del bordón.",
      "El firme y el chicote salen en lados opuestos y bajo tensión.",
    ],
    tightenGuide:
      "Jala el firme hacia la izquierda y el chicote hacia la derecha a la vez para que la X muerda la cuerda contra el bordón.",
    ropeAColor: "#f59e0b",
    ropeBColor: "#d97706",
    pole: { x: 184, y: 22, w: 52, h: 252, label: "BORDÓN" },
    boardTags: [
      { x: 76, y: 236, text: "FIRME" },
      { x: 358, y: 72, text: "SALIDA" },
    ],
    basePaths: [
      "M 44 206 L 184 206",
      "M 184 206 C 206 206, 220 202, 238 194",
    ],
    overBasePaths: [],
    startPoint: { x: 240, y: 194 },
    waypoints: [
      {
        x: 300,
        y: 154,
        shortTitle: "Primera vuelta trasera",
        label: "1. Rodea el bordón por detrás llevando el chicote hacia la derecha.",
        detail:
          "La primera vuelta abraza la parte trasera del bordón para crear fricción contra la madera.",
        segmentCmd: "Q 288 184 300 154",
      },
      {
        x: 210,
        y: 138,
        shortTitle: "Cruzar en X al frente",
        label: "2. Cruza en diagonal (X) por delante del bordón hacia arriba.",
        detail:
          "Esta diagonal frontal servirá de puente para presionar y bloquear el chicote al cerrar.",
        segmentCmd: "Q 266 128 210 138",
      },
      {
        x: 124,
        y: 102,
        shortTitle: "Segunda vuelta izquierda",
        label: "3. Da la segunda vuelta alrededor del lado izquierdo del bordón.",
        detail:
          "Rodeando de nuevo por detrás preparas el canal por donde entrará el chicote debajo de la X.",
        segmentCmd: "Q 154 142 124 102",
      },
      {
        x: 326,
        y: 102,
        shortTitle: "Morder debajo de la X",
        label: "4. Mete el chicote por debajo del cruce en X y sácalo firme a la derecha.",
        detail:
          "Al quedar mordido bajo la diagonal, cuanto mayor sea la tensión más firme se sujeta el bordón.",
        segmentCmd: "Q 210 68 326 102",
      },
    ],
    tightenTips: [
      { id: "standing", x: 56, y: 206, label: "Azocar Firme Izq.", arrow: "←" },
      { id: "working", x: 364, y: 102, label: "Azocar Chicote Der.", arrow: "→" },
    ],
  },
];

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function clientToSvgPoint(svgEl, clientX, clientY) {
  if (typeof svgEl.getScreenCTM === "function" && typeof svgEl.createSVGPoint === "function") {
    const ctm = svgEl.getScreenCTM();
    if (ctm) {
      const pt = svgEl.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      return { x: svgPt.x, y: svgPt.y };
    }
  }
  const rect = svgEl.getBoundingClientRect();
  const vb = svgEl.viewBox.baseVal;
  const w = rect.width || 1;
  const h = rect.height || 1;
  const scale = Math.min(w / vb.width, h / vb.height);
  const offsetX = (w - vb.width * scale) / 2;
  const offsetY = (h - vb.height * scale) / 2;
  return {
    x: vb.x + (clientX - rect.left - offsetX) / scale,
    y: vb.y + (clientY - rect.top - offsetY) / scale,
  };
}

export function scoreKimSlots(slots, targetIds) {
  const uniquePlaced = new Set(slots.filter(Boolean));
  let hits = 0;
  uniquePlaced.forEach((id) => {
    if (targetIds.has(id)) hits++;
  });
  return hits;
}

export function getFullGuidePath(knot) {
  return (
    `M ${knot.startPoint.x} ${knot.startPoint.y} ` +
    knot.waypoints.map((wp) => wp.segmentCmd).join(" ")
  );
}

export function buildActiveGuideSegment(knot, stepIdx) {
  if (stepIdx < 0 || stepIdx >= knot.waypoints.length) return "";
  const anchor = stepIdx === 0 ? knot.startPoint : knot.waypoints[stepIdx - 1];
  return `M ${anchor.x} ${anchor.y} ${knot.waypoints[stepIdx].segmentCmd}`;
}

export function buildUserRopePath(knot, stepIdx, phase, handlePos) {
  let d = `M ${knot.startPoint.x.toFixed(1)} ${knot.startPoint.y.toFixed(1)}`;
  for (let i = 0; i < stepIdx; i++) {
    d += ` ${knot.waypoints[i].segmentCmd}`;
  }
  if (phase === "weave") {
    const anchor = stepIdx === 0 ? knot.startPoint : knot.waypoints[stepIdx - 1];
    const dist = Math.hypot(handlePos.x - anchor.x, handlePos.y - anchor.y);
    if (dist > 3) {
      const mx = ((anchor.x + handlePos.x) / 2).toFixed(1);
      const my = ((anchor.y + handlePos.y) / 2 - Math.min(18, dist * 0.12)).toFixed(1);
      d += ` Q ${mx} ${my} ${handlePos.x.toFixed(1)} ${handlePos.y.toFixed(1)}`;
    }
  }
  return d;
}

function buildFinishedPreviewSvg(knot) {
  const fullPath = getFullGuidePath(knot);
  const poleSvg = knot.pole
    ? `
      <rect
        x="${knot.pole.x}"
        y="${knot.pole.y}"
        width="${knot.pole.w}"
        height="${knot.pole.h}"
        rx="14"
        fill="url(#knot-preview-pole-grad)"
        stroke="#fde68a"
        stroke-opacity="0.34"
        stroke-width="1.5"
      />
      <text
        x="${knot.pole.x + knot.pole.w / 2}"
        y="${knot.pole.y + 20}"
        text-anchor="middle"
        class="knot-prop-label"
      >${escapeHtml(knot.pole.label)}</text>
    `
    : "";

  const baseSvg = knot.basePaths
    .map(
      (d) => `
        <path d="${d}" fill="none" stroke="#06120c" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
        <path d="${d}" fill="none" stroke="${knot.ropeBColor}" stroke-width="10.5" stroke-linecap="round" stroke-linejoin="round" />
        <path d="${d}" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="3" stroke-dasharray="4 7" stroke-linecap="round" />
      `
    )
    .join("");

  const finishedRopeSvg = `
    <path d="${fullPath}" fill="none" stroke="#06120c" stroke-width="16.5" stroke-linecap="round" stroke-linejoin="round" />
    <path d="${fullPath}" fill="none" stroke="${knot.ropeAColor}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" />
    <path d="${fullPath}" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="3" stroke-dasharray="5 6" stroke-linecap="round" />
  `;

  const overSvg = knot.overBasePaths
    .map(
      (d) => `
        <path d="${d}" fill="none" stroke="#06120c" stroke-width="16" stroke-linecap="round" />
        <path d="${d}" fill="none" stroke="${knot.ropeBColor}" stroke-width="10.5" stroke-linecap="round" />
      `
    )
    .join("");

  const tipsSvg = knot.tightenTips
    .map(
      (tip) => `
        <g>
          <circle cx="${tip.x}" cy="${tip.y}" r="14" fill="rgba(34, 197, 94, 0.25)" stroke="#4ade80" stroke-width="2" />
          <text x="${tip.x}" y="${tip.y + 5}" text-anchor="middle" class="knot-preview-arrow">${escapeHtml(tip.arrow)}</text>
        </g>
      `
    )
    .join("");

  return `
    <svg
      class="knot-preview-svg"
      viewBox="0 0 420 295"
      role="img"
      aria-label="Vista previa de cómo queda terminado el ${escapeHtml(knot.name)}"
    >
      <defs>
        <pattern id="knot-preview-grid" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(167,243,208,0.05)" stroke-width="1" />
        </pattern>
        <linearGradient id="knot-preview-pole-grad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#78350f" />
          <stop offset="45%" stop-color="#b45309" />
          <stop offset="100%" stop-color="#451a03" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="420" height="295" fill="#091811" />
      <rect x="0" y="0" width="420" height="295" fill="url(#knot-preview-grid)" />
      <g transform="translate(210 148) scale(0.94, 0.91) translate(-210 -148)">
        ${poleSvg}
        ${baseSvg}
        ${finishedRopeSvg}
        ${overSvg}
        ${tipsSvg}
      </g>
      <rect x="12" y="12" width="128" height="24" rx="12" fill="rgba(22, 163, 74, 0.26)" stroke="rgba(74, 222, 128, 0.65)" />
      <text x="76" y="28" text-anchor="middle" class="knot-preview-badge-text">✓ NUDO TERMINADO</text>
    </svg>
  `;
}

export function createKimAndKnots({
  challengeModal,
  chIconEl,
  chTitleEl,
  chSubtitleEl,
  chBodyEl,
  showMapToast,
  onAwardReward,
}) {
  const activeIntervals = new Set();
  const activeTimeouts = new Set();
  const activeCleanups = new Set();
  let modalObserver = null;
  let sessionId = 0;

  function getModalCardEl() {
    return challengeModal ? challengeModal.querySelector(".entry-card") : null;
  }

  function setWideModalMode(enabled) {
    const card = getModalCardEl();
    if (card) {
      card.classList.toggle("knot-modal-wide", Boolean(enabled));
    }
  }

  function addTrackedInterval(fn, ms) {
    const id = setInterval(fn, ms);
    activeIntervals.add(id);
    return id;
  }

  function addTrackedTimeout(fn, ms) {
    const id = setTimeout(() => {
      activeTimeouts.delete(id);
      fn();
    }, ms);
    activeTimeouts.add(id);
    return id;
  }

  function addTrackedListener(target, type, handler, options) {
    if (!target) return;
    target.addEventListener(type, handler, options);
    activeCleanups.add(() => target.removeEventListener(type, handler, options));
  }

  function addTrackedCleanup(fn) {
    if (typeof fn === "function") {
      activeCleanups.add(fn);
    }
  }

  function clearPhaseResources() {
    activeIntervals.forEach((id) => clearInterval(id));
    activeIntervals.clear();
    activeTimeouts.forEach((id) => clearTimeout(id));
    activeTimeouts.clear();
    activeCleanups.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
    activeCleanups.clear();
  }

  function disconnectModalObserver() {
    if (modalObserver) {
      modalObserver.disconnect();
      modalObserver = null;
    }
  }

  function stopKimAndKnots() {
    sessionId++;
    clearPhaseResources();
    disconnectModalObserver();
    setWideModalMode(false);
  }

  function watchModalClose(currentSession) {
    disconnectModalObserver();
    if (typeof MutationObserver === "undefined" || !challengeModal) return;
    modalObserver = new MutationObserver(() => {
      if (currentSession !== sessionId) return;
      if (challengeModal.classList.contains("hidden")) {
        stopKimAndKnots();
      }
    });
    modalObserver.observe(challengeModal, {
      attributes: true,
      attributeFilter: ["class"],
    });
  }

  function startKimAndKnots() {
    stopKimAndKnots();
    const mySession = sessionId;

    const shuffled = [...KIM_ITEMS].sort(() => Math.random() - 0.5);
    const targetItems = shuffled.slice(0, KIM_SLOT_COUNT);
    const targetIds = new Set(targetItems.map((item) => item.id));

    setWideModalMode(true);
    chIconEl.textContent = "👁️";
    chTitleEl.textContent = "Juego de Kim y Taller de Nudos";
    chSubtitleEl.textContent = "Ronda 1: ¡Memoriza estos 5 objetos Guías y Scouts en 6 segundos!";
    challengeModal.classList.remove("hidden");
    watchModalClose(mySession);

    let countdown = 6;
    chBodyEl.innerHTML = `
      <div class="knot-stage-wrap">
        <div class="knot-tutorial-card is-guide">
          <div class="knot-tutorial-head">
            <span class="knot-step-tag">Ronda 1 • Observación</span>
            <span class="knot-step-mini-status">6 segundos</span>
          </div>
          <p class="knot-tutorial-text">
            Observa bien los <strong>5 objetos</strong> sobre la bandeja. Cuando se cubra, podrás
            <strong>arrastrarlos o tocarlos</strong> para colocarlos en las 5 ranuras de memoria.
          </p>
        </div>

        <div class="kim-tray knot-kim-tray">
          ${targetItems
            .map(
              (item) =>
                `<div class="kim-chip knot-kim-chip"><span>${item.icon}</span><small>${escapeHtml(item.name)}</small></div>`
            )
            .join("")}
        </div>

        <div class="knot-kim-countdown-bar" aria-hidden="true">
          <div id="knot-kim-fill" class="knot-kim-countdown-fill" style="width:100%;"></div>
        </div>

        <div class="knot-kim-footer">
          <p id="kim-timer" class="knot-helper-text">Tapando bandeja en <strong>${countdown}s</strong>...</p>
          <button type="button" id="knot-kim-skip-btn" class="btn-mini knot-tap-btn">¡Ya los memoricé!</button>
        </div>
      </div>
    `;

    const skipBtn = document.getElementById("knot-kim-skip-btn");
    addTrackedListener(skipBtn, "click", () => {
      if (mySession !== sessionId) return;
      clearPhaseResources();
      renderKimRecallPhase(targetIds, mySession);
    });

    addTrackedInterval(() => {
      if (mySession !== sessionId || challengeModal.classList.contains("hidden")) {
        stopKimAndKnots();
        return;
      }
      countdown--;
      const timerEl = document.getElementById("kim-timer");
      const fillEl = document.getElementById("knot-kim-fill");
      if (timerEl) {
        timerEl.innerHTML = `Tapando bandeja en <strong>${Math.max(0, countdown)}s</strong>...`;
      }
      if (fillEl) {
        fillEl.style.width = `${Math.max(0, (countdown / 6) * 100)}%`;
      }
      if (countdown <= 0) {
        clearPhaseResources();
        renderKimRecallPhase(targetIds, mySession);
      }
    }, 1000);
  }

  function renderKimRecallPhase(targetIds, mySession) {
    if (mySession !== sessionId) return;
    clearPhaseResources();

    chSubtitleEl.textContent = "Ronda 1: Coloca o arrastra los 5 objetos recordados hacia las ranuras";
    const slots = Array(KIM_SLOT_COUNT).fill(null);

    let dragState = null;

    chBodyEl.innerHTML = `
      <div class="knot-stage-wrap">
        <div class="knot-tutorial-card is-guide">
          <div class="knot-tutorial-head">
            <span class="knot-step-tag">Ronda 1 • Memoria Kim</span>
            <strong id="knot-kim-count" class="knot-step-mini-status">0 / 5 ranuras</strong>
          </div>
          <p class="knot-tutorial-text">
            <strong>Arrastra</strong> cada objeto recordado hacia una ranura o <strong>tócalo</strong> para colocarlo en la primera libre. Toca una ranura ocupada para devolver el objeto.
          </p>
        </div>

        <div class="knot-kim-slots-head">
          <span>Ranuras de tu bandeja (toca una ocupada para quitar)</span>
          <button type="button" id="knot-kim-clear-btn" class="btn-mini knot-tap-btn knot-clear-slots-btn">
            ↺ Vaciar
          </button>
        </div>

        <div id="knot-kim-slots" class="knot-kim-slots" role="list" aria-label="Ranuras de selección Kim">
          ${slots
            .map(
              (_, idx) => `
                <button
                  type="button"
                  class="knot-kim-slot"
                  data-kim-slot="${idx}"
                  aria-label="Ranura ${idx + 1} vacía"
                >
                  <span class="knot-kim-slot-num">${idx + 1}</span>
                  <span class="knot-kim-slot-icon">＋</span>
                  <small class="knot-kim-slot-label">Vacía</small>
                </button>
              `
            )
            .join("")}
        </div>

        <div class="knot-kim-bank-head">
          <span>Objetos disponibles (arrastra o toca)</span>
        </div>

        <div id="knot-kim-bank" class="kim-grid knot-kim-bank">
          ${KIM_ITEMS.map(
            (item) => `
              <button
                type="button"
                class="kim-pick-btn knot-pick-touch knot-kim-draggable"
                data-kim-item="${item.id}"
                aria-pressed="false"
              >
                <span>${item.icon}</span>
                <small>${escapeHtml(item.name)}</small>
              </button>
            `
          ).join("")}
        </div>

        <button type="button" id="kim-check-btn" class="btn-primary knot-primary-cta">
          Verificar Memoria y Pasar al Tablero de Nudos 🪢
        </button>
      </div>
    `;

    const countEl = document.getElementById("knot-kim-count");
    const slotsContainer = document.getElementById("knot-kim-slots");
    const bankContainer = document.getElementById("knot-kim-bank");
    const clearBtn = document.getElementById("knot-kim-clear-btn");
    const checkBtn = document.getElementById("kim-check-btn");

    function getFilledCount() {
      return slots.filter(Boolean).length;
    }

    function clearDragArtifacts() {
      if (dragState && dragState.ghostEl) {
        dragState.ghostEl.remove();
      }
      if (dragState && dragState.sourceEl) {
        dragState.sourceEl.classList.remove("is-dragging");
      }
      if (slotsContainer) {
        slotsContainer.querySelectorAll(".knot-kim-slot").forEach((el) => {
          el.classList.remove("is-drop-target");
        });
      }
      dragState = null;
    }

    addTrackedCleanup(clearDragArtifacts);

    function syncKimRecallUI() {
      const placedSet = new Set(slots.filter(Boolean));
      const filledCount = placedSet.size;

      if (countEl) {
        countEl.textContent = `${filledCount} / ${KIM_SLOT_COUNT} ranuras`;
      }

      if (slotsContainer) {
        slotsContainer.querySelectorAll("[data-kim-slot]").forEach((slotEl) => {
          const slotIdx = Number(slotEl.dataset.kimSlot);
          const itemId = slots[slotIdx];
          const item = itemId ? KIM_ITEM_MAP.get(itemId) : null;
          const isOccupied = Boolean(item);
          slotEl.classList.toggle("is-occupied", isOccupied);
          if (item) {
            slotEl.setAttribute(
              "aria-label",
              `Ranura ${slotIdx + 1}: ${item.name}. Toca para devolver.`
            );
            slotEl.innerHTML = `
              <span class="knot-kim-slot-remove" aria-hidden="true">✕</span>
              <span class="knot-kim-slot-icon">${item.icon}</span>
              <small class="knot-kim-slot-label">${escapeHtml(item.name)}</small>
            `;
          } else {
            slotEl.setAttribute("aria-label", `Ranura ${slotIdx + 1} vacía`);
            slotEl.innerHTML = `
              <span class="knot-kim-slot-num">${slotIdx + 1}</span>
              <span class="knot-kim-slot-icon">＋</span>
              <small class="knot-kim-slot-label">Vacía</small>
            `;
          }
        });
      }

      if (bankContainer) {
        bankContainer.querySelectorAll("[data-kim-item]").forEach((btn) => {
          const id = btn.dataset.kimItem;
          const isPlaced = placedSet.has(id);
          btn.classList.toggle("selected", isPlaced);
          btn.classList.toggle("is-placed", isPlaced);
          btn.setAttribute("aria-pressed", String(isPlaced));
        });
      }
    }

    function placeItemInSlot(itemId, targetSlotIdx) {
      const existingIdx = slots.indexOf(itemId);
      if (existingIdx !== -1) {
        if (existingIdx === targetSlotIdx) return;
        const displaced = slots[targetSlotIdx];
        slots[targetSlotIdx] = itemId;
        slots[existingIdx] = displaced;
        syncKimRecallUI();
        return;
      }
      slots[targetSlotIdx] = itemId;
      syncKimRecallUI();
    }

    function toggleItemByTap(itemId) {
      const existingIdx = slots.indexOf(itemId);
      if (existingIdx !== -1) {
        slots[existingIdx] = null;
        syncKimRecallUI();
        return;
      }
      const emptyIdx = slots.indexOf(null);
      if (emptyIdx === -1) {
        showMapToast("Las 5 ranuras están llenas. Toca una ranura ocupada para quitarla.", 1600);
        return;
      }
      slots[emptyIdx] = itemId;
      syncKimRecallUI();
    }

    function findSlotAtPoint(clientX, clientY) {
      if (!slotsContainer) return null;
      const slotEls = slotsContainer.querySelectorAll("[data-kim-slot]");
      for (const el of slotEls) {
        const rect = el.getBoundingClientRect();
        if (
          clientX >= rect.left - 8 &&
          clientX <= rect.right + 8 &&
          clientY >= rect.top - 8 &&
          clientY <= rect.bottom + 8
        ) {
          return el;
        }
      }
      return null;
    }

    if (slotsContainer) {
      slotsContainer.querySelectorAll("[data-kim-slot]").forEach((slotEl) => {
        addTrackedListener(slotEl, "click", () => {
          if (mySession !== sessionId) return;
          const slotIdx = Number(slotEl.dataset.kimSlot);
          if (slots[slotIdx]) {
            slots[slotIdx] = null;
            syncKimRecallUI();
          }
        });
      });
    }

    if (bankContainer) {
      bankContainer.querySelectorAll("[data-kim-item]").forEach((btn) => {
        addTrackedListener(btn, "pointerdown", (ev) => {
          if (mySession !== sessionId) return;
          if (ev.button !== undefined && ev.button !== 0) return;
          const itemId = btn.dataset.kimItem;
          const item = KIM_ITEM_MAP.get(itemId);
          if (!item) return;

          clearDragArtifacts();
          dragState = {
            itemId,
            item,
            pointerId: ev.pointerId,
            startX: ev.clientX,
            startY: ev.clientY,
            moved: false,
            sourceEl: btn,
            ghostEl: null,
            hoveredSlotEl: null,
          };
        });

        addTrackedListener(btn, "keydown", (ev) => {
          if (mySession !== sessionId) return;
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            toggleItemByTap(btn.dataset.kimItem);
          }
        });
      });
    }

    addTrackedListener(window, "pointermove", (ev) => {
      if (mySession !== sessionId || !dragState || ev.pointerId !== dragState.pointerId) return;
      const dist = Math.hypot(ev.clientX - dragState.startX, ev.clientY - dragState.startY);

      if (!dragState.moved && dist >= 8) {
        dragState.moved = true;
        dragState.sourceEl.classList.add("is-dragging");
        const ghost = document.createElement("div");
        ghost.className = "knot-kim-drag-ghost";
        ghost.innerHTML = `<span>${dragState.item.icon}</span><small>${escapeHtml(dragState.item.name)}</small>`;
        document.body.appendChild(ghost);
        dragState.ghostEl = ghost;
      }

      if (!dragState.moved || !dragState.ghostEl) return;
      ev.preventDefault();
      dragState.ghostEl.style.left = `${ev.clientX}px`;
      dragState.ghostEl.style.top = `${ev.clientY}px`;

      const hitSlot = findSlotAtPoint(ev.clientX, ev.clientY);
      if (dragState.hoveredSlotEl && dragState.hoveredSlotEl !== hitSlot) {
        dragState.hoveredSlotEl.classList.remove("is-drop-target");
      }
      if (hitSlot) {
        hitSlot.classList.add("is-drop-target");
      }
      dragState.hoveredSlotEl = hitSlot;
    });

    function finishKimPointer(ev, cancelled = false) {
      if (mySession !== sessionId || !dragState || ev.pointerId !== dragState.pointerId) return;
      const state = dragState;
      clearDragArtifacts();

      if (cancelled) return;

      if (!state.moved) {
        toggleItemByTap(state.itemId);
        return;
      }

      const dropSlot = findSlotAtPoint(ev.clientX, ev.clientY);
      if (dropSlot) {
        const targetIdx = Number(dropSlot.dataset.kimSlot);
        placeItemInSlot(state.itemId, targetIdx);
      }
    }

    addTrackedListener(window, "pointerup", (ev) => finishKimPointer(ev, false));
    addTrackedListener(window, "pointercancel", (ev) => finishKimPointer(ev, true));

    addTrackedListener(clearBtn, "click", () => {
      if (mySession !== sessionId) return;
      for (let i = 0; i < slots.length; i++) slots[i] = null;
      syncKimRecallUI();
    });

    addTrackedListener(checkBtn, "click", () => {
      if (mySession !== sessionId) return;
      const kimHits = scoreKimSlots(slots, targetIds);
      showMapToast(
        `👁️ Memoria Kim: ${kimHits}/${KIM_SLOT_COUNT} aciertos (${getFilledCount()} ranuras usadas). ¡Vamos al taller de nudos!`,
        1900
      );
      renderInteractiveKnotPhase(kimHits, 0, 0, mySession);
    });

    syncKimRecallUI();
  }

  function renderInteractiveKnotPhase(kimHits, knotIdx, knotMastered, mySession) {
    if (mySession !== sessionId) return;
    clearPhaseResources();

    if (knotIdx >= KNOT_CHALLENGES.length) {
      renderFinalSummary(kimHits, knotMastered, mySession);
      return;
    }

    const knot = KNOT_CHALLENGES[knotIdx];
    const fullGuidePath = getFullGuidePath(knot);
    let stepIdx = 0;
    let phase = "weave";
    let pulledTips = new Set();
    let isDragging = false;
    let activePointerId = null;
    let handlePos = { ...knot.startPoint };
    let showPreview = false;

    chIconEl.textContent = "🪢";
    chTitleEl.textContent = `Taller de Nudos (${knotIdx + 1}/${KNOT_CHALLENGES.length})`;
    chSubtitleEl.textContent = `${knot.name} — Tutorial práctico paso a paso`;

    chBodyEl.innerHTML = `
      <div class="knot-stage-wrap knot-workshop-stage">
        <div class="knot-progress-strip" role="list" aria-label="Progreso de nudos">
          ${KNOT_CHALLENGES.map((k, idx) => {
            const cls =
              idx < knotIdx ? "is-done" : idx === knotIdx ? "is-current" : "";
            const prefix = idx < knotIdx ? "✓ " : `${idx + 1}. `;
            return `<div class="knot-pill ${cls}" role="listitem">${prefix}${escapeHtml(k.name.split(" / ")[0])}</div>`;
          }).join("")}
        </div>

        <div class="knot-info-box">
          <div class="knot-info-head">
            <div class="knot-info-title-group">
              <strong>🪢 ${escapeHtml(knot.name)}</strong>
              <span class="knot-badge-tag">${escapeHtml(knot.badge)}</span>
            </div>
            <div class="knot-info-actions">
              <button
                type="button"
                id="knot-preview-toggle-btn"
                class="btn-mini knot-preview-toggle-btn"
                aria-expanded="false"
                aria-controls="knot-preview-panel"
              >
                👁️ Ver resultado final
              </button>
              <button type="button" id="knot-reset-btn" class="btn-mini knot-reset-btn">
                ↺ Reiniciar
              </button>
            </div>
          </div>
          <p class="knot-mnemonic">${escapeHtml(knot.usage)} <em>(${escapeHtml(knot.mnemonic)})</em></p>
        </div>

        <div id="knot-preview-panel" class="knot-preview-panel hidden">
          <div class="knot-preview-media">
            ${buildFinishedPreviewSvg(knot)}
          </div>
          <div class="knot-preview-copy">
            <div class="knot-preview-heading">🎯 Resultado final (cómo debe quedar)</div>
            <p class="knot-preview-summary">${escapeHtml(knot.structureSummary)}</p>
            <ul class="knot-preview-checks">
              ${knot.structureChecks
                .map((chk) => `<li>✓ ${escapeHtml(chk)}</li>`)
                .join("")}
            </ul>
          </div>
        </div>

        <div id="knot-step-banner" class="knot-step-banner knot-tutorial-card is-guide" role="status" aria-live="polite">
          <div class="knot-tutorial-head">
            <span id="knot-step-badge" class="knot-step-tag">Paso 1 de ${knot.waypoints.length}</span>
            <span id="knot-step-short" class="knot-step-mini-status">${escapeHtml(knot.waypoints[0].shortTitle)}</span>
          </div>
          <div id="knot-step-main" class="knot-step-main">${escapeHtml(knot.waypoints[0].label)}</div>
          <p id="knot-step-detail" class="knot-step-detail">${escapeHtml(knot.waypoints[0].detail)}</p>
          <div id="knot-step-dots" class="knot-step-dots" aria-hidden="true">
            ${knot.waypoints
              .map(
                (_, i) =>
                  `<span class="knot-step-dot ${i === 0 ? "is-active" : ""}" data-step-dot="${i}">${i + 1}</span>`
              )
              .join("")}
            <span class="knot-step-dot is-tighten-dot" data-step-dot="tighten">↔</span>
          </div>
        </div>

        <div class="knot-board-shell">
          <svg
            id="knot-svg-board"
            class="knot-svg-board"
            viewBox="0 0 420 295"
            role="application"
            aria-label="Tablero interactivo de cuerda para ${escapeHtml(knot.name)}"
          >
            <defs>
              <pattern id="knot-wood-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(167,243,208,0.055)" stroke-width="1" />
              </pattern>
              <linearGradient id="knot-pole-grad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#78350f" />
                <stop offset="45%" stop-color="#b45309" />
                <stop offset="100%" stop-color="#451a03" />
              </linearGradient>
              <marker
                id="knot-arrow-active"
                viewBox="0 0 12 12"
                refX="9"
                refY="6"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 1 1 L 11 6 L 1 11 z" fill="#fde047" />
              </marker>
            </defs>

            <rect x="0" y="0" width="420" height="295" fill="#0b1d14" />
            <rect x="0" y="0" width="420" height="295" fill="url(#knot-wood-grid)" />

            <g id="knot-scene-group">
              ${
                knot.pole
                  ? `
                    <rect
                      x="${knot.pole.x}"
                      y="${knot.pole.y}"
                      width="${knot.pole.w}"
                      height="${knot.pole.h}"
                      rx="14"
                      fill="url(#knot-pole-grad)"
                      stroke="#fde68a"
                      stroke-opacity="0.34"
                      stroke-width="1.5"
                    />
                    <text
                      x="${knot.pole.x + knot.pole.w / 2}"
                      y="${knot.pole.y + 20}"
                      text-anchor="middle"
                      class="knot-prop-label"
                    >${escapeHtml(knot.pole.label)}</text>
                  `
                  : ""
              }

              ${knot.boardTags
                .map(
                  (tag) => `
                    <text x="${tag.x}" y="${tag.y}" text-anchor="middle" class="knot-board-tag">${escapeHtml(tag.text)}</text>
                  `
                )
                .join("")}

              <path
                id="knot-guide-path"
                class="knot-guide-full"
                d="${fullGuidePath}"
                fill="none"
                stroke="rgba(250, 204, 21, 0.22)"
                stroke-width="6"
                stroke-dasharray="7 7"
                stroke-linecap="round"
              />

              <path
                id="knot-active-segment"
                class="knot-guide-active-seg"
                d="${buildActiveGuideSegment(knot, 0)}"
                fill="none"
                stroke="#fde047"
                stroke-width="5.5"
                stroke-dasharray="9 7"
                stroke-linecap="round"
                marker-end="url(#knot-arrow-active)"
              />

              ${knot.basePaths
                .map(
                  (d) => `
                    <path d="${d}" fill="none" stroke="#06120c" stroke-width="17" stroke-linecap="round" stroke-linejoin="round" />
                    <path d="${d}" fill="none" stroke="${knot.ropeBColor}" stroke-width="11.5" stroke-linecap="round" stroke-linejoin="round" />
                    <path d="${d}" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="3.2" stroke-dasharray="4 7" stroke-linecap="round" />
                  `
                )
                .join("")}

              <path id="knot-user-casing" d="" fill="none" stroke="#06120c" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" />
              <path id="knot-user-rope" d="" fill="none" stroke="${knot.ropeAColor}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" />
              <path id="knot-user-texture" d="" fill="none" stroke="rgba(255,255,255,0.36)" stroke-width="3.2" stroke-dasharray="5 6" stroke-linecap="round" />

              ${knot.overBasePaths
                .map(
                  (d) => `
                    <path d="${d}" fill="none" stroke="#06120c" stroke-width="17" stroke-linecap="round" />
                    <path d="${d}" fill="none" stroke="${knot.ropeBColor}" stroke-width="11.5" stroke-linecap="round" />
                  `
                )
                .join("")}

              <g id="knot-waypoints-layer">
                ${knot.waypoints
                  .map(
                    (wp, i) => `
                      <g class="knot-node ${i === 0 ? "is-active" : ""}" data-wp-index="${i}">
                        <circle class="knot-node-hit" cx="${wp.x}" cy="${wp.y}" r="32" fill="transparent" />
                        <circle class="knot-node-pulse ${i === 0 ? "" : "hidden"}" cx="${wp.x}" cy="${wp.y}" r="24" />
                        <circle class="knot-node-core" cx="${wp.x}" cy="${wp.y}" r="16" />
                        <text class="knot-node-num" x="${wp.x}" y="${wp.y + 5}" text-anchor="middle">${i + 1}</text>
                      </g>
                    `
                  )
                  .join("")}
              </g>

              <g id="knot-handle" class="knot-handle" transform="translate(${handlePos.x}, ${handlePos.y})">
                <circle cx="0" cy="0" r="34" fill="transparent" />
                <circle class="knot-node-pulse" cx="0" cy="0" r="24" />
                <circle cx="0" cy="0" r="16" fill="#fef08a" stroke="#b45309" stroke-width="3.2" />
                <circle cx="0" cy="0" r="6" fill="#78350f" />
                <text x="0" y="-23" text-anchor="middle" class="knot-handle-tag">CHICOTE</text>
              </g>

              <g id="knot-tips-layer" class="hidden">
                ${knot.tightenTips
                  .map(
                    (tip) => `
                      <g class="knot-tip-node" data-tip-id="${tip.id}">
                        <circle cx="${tip.x}" cy="${tip.y}" r="32" fill="transparent" />
                        <circle class="knot-tip-pulse" cx="${tip.x}" cy="${tip.y}" r="25" />
                        <circle class="knot-tip-core" cx="${tip.x}" cy="${tip.y}" r="18" fill="#f59e0b" stroke="#fef3c7" stroke-width="2.8" />
                        <text class="knot-tip-icon" x="${tip.x}" y="${tip.y + 5.5}" text-anchor="middle">${escapeHtml(tip.arrow)}</text>
                      </g>
                    `
                  )
                  .join("")}
              </g>
            </g>
          </svg>
        </div>

        <div class="knot-controls-row">
          <span id="knot-hint-mini">Arrastra el <strong>CHICOTE</strong> siguiendo la flecha dorada o toca el cruce iluminado.</span>
          <span id="knot-step-counter" class="knot-step-counter">Cruces: 0 / ${knot.waypoints.length}</span>
        </div>

        <div id="knot-tighten-bar" class="knot-tighten-bar hidden">
          ${knot.tightenTips
            .map(
              (tip) => `
                <button type="button" class="knot-tighten-btn" data-tighten-btn="${tip.id}">
                  ${escapeHtml(tip.arrow)} ${escapeHtml(tip.label)}
                </button>
              `
            )
            .join("")}
        </div>
      </div>
    `;

    const svgEl = document.getElementById("knot-svg-board");
    const sceneGroupEl = document.getElementById("knot-scene-group");
    const casingEl = document.getElementById("knot-user-casing");
    const ropeEl = document.getElementById("knot-user-rope");
    const textureEl = document.getElementById("knot-user-texture");
    const handleEl = document.getElementById("knot-handle");
    const guidePathEl = document.getElementById("knot-guide-path");
    const activeSegmentEl = document.getElementById("knot-active-segment");
    const tipsLayerEl = document.getElementById("knot-tips-layer");
    const tightenBarEl = document.getElementById("knot-tighten-bar");
    const bannerEl = document.getElementById("knot-step-banner");
    const stepBadgeEl = document.getElementById("knot-step-badge");
    const stepShortEl = document.getElementById("knot-step-short");
    const stepMainEl = document.getElementById("knot-step-main");
    const stepDetailEl = document.getElementById("knot-step-detail");
    const stepDotsEl = document.getElementById("knot-step-dots");
    const hintMiniEl = document.getElementById("knot-hint-mini");
    const counterEl = document.getElementById("knot-step-counter");
    const resetBtn = document.getElementById("knot-reset-btn");
    const previewToggleBtn = document.getElementById("knot-preview-toggle-btn");
    const previewPanelEl = document.getElementById("knot-preview-panel");

    function updateTutorialBanner({ badge, shortTitle, main, detail, toneClass }) {
      if (bannerEl) {
        bannerEl.className = `knot-step-banner knot-tutorial-card ${toneClass}`;
      }
      if (stepBadgeEl) stepBadgeEl.textContent = badge;
      if (stepShortEl) stepShortEl.textContent = shortTitle;
      if (stepMainEl) stepMainEl.textContent = main;
      if (stepDetailEl) stepDetailEl.textContent = detail;
    }

    function syncStepDots() {
      if (!stepDotsEl) return;
      stepDotsEl.querySelectorAll("[data-step-dot]").forEach((dotEl) => {
        const val = dotEl.dataset.stepDot;
        if (val === "tighten") {
          dotEl.classList.toggle("is-active", phase === "tighten");
          dotEl.classList.toggle("is-done", phase === "done");
        } else {
          const idx = Number(val);
          dotEl.classList.toggle("is-done", idx < stepIdx || phase !== "weave");
          dotEl.classList.toggle("is-active", phase === "weave" && idx === stepIdx);
        }
      });
    }

    function updateRopeGraphics() {
      const d = buildUserRopePath(knot, stepIdx, phase, handlePos);
      casingEl.setAttribute("d", d);
      ropeEl.setAttribute("d", d);
      textureEl.setAttribute("d", d);
      handleEl.setAttribute(
        "transform",
        `translate(${handlePos.x.toFixed(1)}, ${handlePos.y.toFixed(1)})`
      );
    }

    function syncWaypointVisuals() {
      svgEl.querySelectorAll("[data-wp-index]").forEach((nodeEl) => {
        const idx = Number(nodeEl.getAttribute("data-wp-index"));
        const pulseEl = nodeEl.querySelector(".knot-node-pulse");
        const numEl = nodeEl.querySelector(".knot-node-num");
        const isDone = idx < stepIdx || phase !== "weave";
        const isCurrent = phase === "weave" && idx === stepIdx;
        nodeEl.classList.toggle("is-done", isDone);
        nodeEl.classList.toggle("is-active", isCurrent);
        if (pulseEl) pulseEl.classList.toggle("hidden", !isCurrent);
        if (numEl) numEl.textContent = isDone ? "✓" : String(idx + 1);
      });

      if (activeSegmentEl) {
        if (phase === "weave" && stepIdx < knot.waypoints.length) {
          activeSegmentEl.setAttribute("d", buildActiveGuideSegment(knot, stepIdx));
          activeSegmentEl.classList.remove("hidden");
        } else {
          activeSegmentEl.setAttribute("d", "");
          activeSegmentEl.classList.add("hidden");
        }
      }

      if (counterEl) {
        if (phase === "weave") {
          counterEl.textContent = `Cruces: ${stepIdx} / ${knot.waypoints.length}`;
        } else if (phase === "tighten") {
          counterEl.textContent = `Azocado: ${pulledTips.size} / ${knot.tightenTips.length}`;
        } else {
          counterEl.textContent = "¡Nudo azocado!";
        }
      }

      syncStepDots();
    }

    function enterTightenPhase() {
      phase = "tighten";
      isDragging = false;
      activePointerId = null;
      handleEl.classList.add("hidden");
      if (guidePathEl) guidePathEl.setAttribute("stroke", "rgba(34, 197, 94, 0.25)");
      tipsLayerEl.classList.remove("hidden");
      tightenBarEl.classList.remove("hidden");
      try {
        tightenBarEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      } catch {}
      if (hintMiniEl) {
        hintMiniEl.innerHTML =
          "Toca las <strong>dos puntas iluminadas</strong> en el tablero o usa los botones de azocado.";
      }
      updateTutorialBanner({
        badge: "Paso final • Azocar",
        shortTitle: "Apretar y asentar",
        main: "¡Cruces listos! Ahora azoca ambas puntas para fijar el nudo.",
        detail: knot.tightenGuide,
        toneClass: "is-tighten",
      });
      syncWaypointVisuals();
      updateRopeGraphics();
    }

    function advanceWaypoint(idx) {
      if (phase !== "weave") return;
      if (idx !== stepIdx) {
        const expected = knot.waypoints[stepIdx];
        updateTutorialBanner({
          badge: `Paso ${stepIdx + 1} de ${knot.waypoints.length}`,
          shortTitle: "Sigue el orden",
          main: `Primero lleva el chicote al cruce #${stepIdx + 1} (${expected.shortTitle}).`,
          detail: expected.detail,
          toneClass: "is-warn",
        });
        return;
      }

      const wp = knot.waypoints[stepIdx];
      stepIdx++;
      handlePos = { x: wp.x, y: wp.y };

      if (stepIdx >= knot.waypoints.length) {
        enterTightenPhase();
      } else {
        const nextWp = knot.waypoints[stepIdx];
        updateTutorialBanner({
          badge: `Paso ${stepIdx + 1} de ${knot.waypoints.length}`,
          shortTitle: nextWp.shortTitle,
          main: nextWp.label,
          detail: nextWp.detail,
          toneClass: "is-guide",
        });
        syncWaypointVisuals();
        updateRopeGraphics();
      }
    }

    function pullTightenTip(tipId) {
      if (phase !== "tighten" || pulledTips.has(tipId)) return;
      pulledTips.add(tipId);

      const svgTip = svgEl.querySelector(`[data-tip-id="${tipId}"]`);
      if (svgTip) {
        const core = svgTip.querySelector(".knot-tip-core");
        const pulse = svgTip.querySelector(".knot-tip-pulse");
        const icon = svgTip.querySelector(".knot-tip-icon");
        if (core) {
          core.setAttribute("fill", "#16a34a");
          core.setAttribute("stroke", "#bbf7d0");
        }
        if (pulse) pulse.classList.add("hidden");
        if (icon) icon.textContent = "✓";
      }

      const btnTip = tightenBarEl.querySelector(`[data-tighten-btn="${tipId}"]`);
      if (btnTip) {
        btnTip.classList.add("is-pulled");
        btnTip.disabled = true;
        btnTip.textContent = "✓ Punta azocada";
      }

      if (sceneGroupEl) {
        const tensionScale = pulledTips.size === 1 ? "scale(0.97, 0.95)" : "scale(0.93, 0.90)";
        sceneGroupEl.style.transformOrigin = "210px 148px";
        sceneGroupEl.style.transition = "transform 0.22s ease";
        sceneGroupEl.style.transform = tensionScale;
      }

      syncWaypointVisuals();

      if (pulledTips.size >= knot.tightenTips.length) {
        phase = "done";
        syncWaypointVisuals();
        updateTutorialBanner({
          badge: "Completado",
          shortTitle: "Nudo firme",
          main: `✅ ¡${knot.name} perfectamente azocado!`,
          detail: knot.structureSummary,
          toneClass: "is-ok",
        });
        showMapToast(`🪢 ¡${knot.name} completado!`, 1500);
        addTrackedTimeout(() => {
          if (mySession !== sessionId) return;
          renderInteractiveKnotPhase(kimHits, knotIdx + 1, knotMastered + 1, mySession);
        }, 1050);
      } else {
        updateTutorialBanner({
          badge: "Paso final • Azocar (1/2)",
          shortTitle: "Falta 1 punta",
          main: "¡Muy bien! Ahora aprieta la otra punta iluminada para equilibrar la tensión.",
          detail: knot.tightenGuide,
          toneClass: "is-tighten",
        });
      }
    }

    addTrackedListener(previewToggleBtn, "click", () => {
      if (mySession !== sessionId) return;
      showPreview = !showPreview;
      if (previewPanelEl) {
        previewPanelEl.classList.toggle("hidden", !showPreview);
      }
      previewToggleBtn.classList.toggle("is-open", showPreview);
      previewToggleBtn.setAttribute("aria-expanded", String(showPreview));
      previewToggleBtn.textContent = showPreview
        ? "👁️ Ocultar resultado"
        : "👁️ Ver resultado final";
    });

    addTrackedListener(svgEl, "pointerdown", (ev) => {
      if (mySession !== sessionId) return;
      const pt = clientToSvgPoint(svgEl, ev.clientX, ev.clientY);

      if (phase === "tighten") {
        const hitTip = knot.tightenTips.find(
          (tip) => !pulledTips.has(tip.id) && Math.hypot(pt.x - tip.x, pt.y - tip.y) <= 36
        );
        if (hitTip) {
          ev.preventDefault();
          pullTightenTip(hitTip.id);
        }
        return;
      }

      if (phase !== "weave") return;

      const distHandle = Math.hypot(pt.x - handlePos.x, pt.y - handlePos.y);
      if (distHandle <= 40) {
        ev.preventDefault();
        isDragging = true;
        activePointerId = ev.pointerId;
        handleEl.classList.add("is-grabbed");
        try {
          svgEl.setPointerCapture(ev.pointerId);
        } catch {}
        return;
      }

      const hitWpIdx = knot.waypoints.findIndex(
        (wp) => Math.hypot(pt.x - wp.x, pt.y - wp.y) <= 34
      );
      if (hitWpIdx !== -1) {
        ev.preventDefault();
        advanceWaypoint(hitWpIdx);
      }
    });

    addTrackedListener(svgEl, "pointermove", (ev) => {
      if (!isDragging || ev.pointerId !== activePointerId || phase !== "weave") return;
      ev.preventDefault();
      const pt = clientToSvgPoint(svgEl, ev.clientX, ev.clientY);
      handlePos = {
        x: Math.max(22, Math.min(398, pt.x)),
        y: Math.max(24, Math.min(272, pt.y)),
      };

      const targetWp = knot.waypoints[stepIdx];
      if (targetWp && Math.hypot(handlePos.x - targetWp.x, handlePos.y - targetWp.y) <= 34) {
        advanceWaypoint(stepIdx);
      } else {
        updateRopeGraphics();
      }
    });

    function releaseDrag(ev) {
      if (!isDragging) return;
      if (ev && activePointerId !== null && ev.pointerId !== activePointerId) return;
      isDragging = false;
      activePointerId = null;
      handleEl.classList.remove("is-grabbed");
      if (phase === "weave") {
        const anchor = stepIdx === 0 ? knot.startPoint : knot.waypoints[stepIdx - 1];
        handlePos = { x: anchor.x, y: anchor.y };
        updateRopeGraphics();
      }
    }

    addTrackedListener(svgEl, "pointerup", releaseDrag);
    addTrackedListener(svgEl, "pointercancel", releaseDrag);

    tightenBarEl.querySelectorAll("[data-tighten-btn]").forEach((btn) => {
      addTrackedListener(btn, "click", () => {
        if (mySession !== sessionId) return;
        pullTightenTip(btn.dataset.tightenBtn);
      });
    });

    addTrackedListener(resetBtn, "click", () => {
      if (mySession !== sessionId) return;
      renderInteractiveKnotPhase(kimHits, knotIdx, knotMastered, mySession);
    });

    syncWaypointVisuals();
    updateRopeGraphics();
  }

  function renderFinalSummary(kimHits, knotMastered, mySession) {
    if (mySession !== sessionId) return;
    clearPhaseResources();

    const totalScore = kimHits + knotMastered;
    const xp = 90 + totalScore * 15;

    chIconEl.textContent = "🏅";
    chTitleEl.textContent = "Juego de Kim y Taller de Nudos";
    chSubtitleEl.textContent = "¡Reto Guía y Scout Completado!";
    chBodyEl.innerHTML = `
      <div class="knot-stage-wrap">
        <div class="ev-mode-banner is-media knot-summary-card">
          <strong>Resultado Final:</strong><br/>
          👁️ Juego de Kim: <strong>${kimHits} / ${KIM_SLOT_COUNT}</strong> objetos recordados<br/>
          🪢 Nudos Azocados: <strong>${knotMastered} / ${KNOT_CHALLENGES.length}</strong> (Llano, As de Guía y Ballestrinque)<br/>
          🎉 Recompensa: <strong>+${xp} XP</strong> y +30 pts Comunidad
        </div>
        <button type="button" id="kim-finish-btn" class="btn-primary knot-primary-cta">
          Guardar en Bitácora y Cerrar
        </button>
      </div>
    `;

    const finishBtn = document.getElementById("kim-finish-btn");
    addTrackedListener(finishBtn, "click", () => {
      if (mySession !== sessionId) return;
      stopKimAndKnots();
      challengeModal.classList.add("hidden");
      onAwardReward(
        xp,
        30,
        "🪢",
        "Juego de Kim y Taller de Nudos",
        `Lograste ${kimHits}/${KIM_SLOT_COUNT} en Juego de Kim y azocaste ${knotMastered}/${KNOT_CHALLENGES.length} nudos Scout reales.`
      );
    });
  }

  return { startKimAndKnots, stopKimAndKnots };
}
