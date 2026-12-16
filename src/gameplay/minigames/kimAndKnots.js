// =========================================================================
// MINIJUEGO 3 (FASE 4): JUEGO DE KIM & TABLERO INTERACTIVO DE NUDOS SCOUT
// =========================================================================
const KIM_ITEMS = [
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

const KNOT_CHALLENGES = [
  {
    id: "llano",
    name: "Nudo Llano / Rizo",
    badge: "Unión de cuerdas",
    usage: "Une dos cuerdas del mismo grosor para vendajes o paquetes.",
    mnemonic: "Derecho sobre izquierdo, pasa por debajo; luego izquierdo sobre derecho.",
    ropeAColor: "#f59e0b",
    ropeBColor: "#38bdf8",
    pole: null,
    basePaths: [
      "M 34 156 C 84 156, 114 148, 148 124 C 176 104, 198 86, 224 88 C 254 90, 260 132, 226 144 C 192 156, 134 142, 86 92 C 66 72, 48 68, 34 68",
    ],
    overBasePaths: [
      "M 132 134 C 154 120, 174 102, 194 92",
    ],
    startPoint: { x: 326, y: 156 },
    waypoints: [
      { x: 244, y: 122, label: "1. Lleva el chicote dorado sobre el cabo azul derecho." },
      { x: 180, y: 78, label: "2. Pasa el chicote por detrás y súbelo por el cruce central." },
      { x: 118, y: 118, label: "3. Cruza izquierdo sobre derecho formando el segundo lazo." },
      { x: 322, y: 72, label: "4. Saca el chicote paralelo a su firme para cerrar el Rizo." },
    ],
    guidePath:
      "M 326 156 Q 288 148 244 122 Q 212 88 180 78 Q 146 76 118 118 Q 176 178 248 118 Q 284 82 322 72",
    tightenTips: [
      { id: "left", x: 44, y: 112, label: "Apretar Firme Izq." },
      { id: "right", x: 316, y: 112, label: "Apretar Chicote Der." },
    ],
  },
  {
    id: "as_de_guia",
    name: "As de Guía",
    badge: "Gaza fija de rescate",
    usage: "Crea una gaza fija que nunca se corre ni se aprieta de más.",
    mnemonic: "El conejo sale de la madriguera, rodea el árbol y vuelve a entrar.",
    ropeAColor: "#f59e0b",
    ropeBColor: "#fbbf24",
    pole: null,
    basePaths: [
      "M 132 22 L 132 108 C 132 152, 86 150, 86 112 C 86 78, 138 76, 152 108 C 166 142, 146 196, 198 198 C 242 200, 266 174, 272 146",
    ],
    overBasePaths: [
      "M 116 84 C 136 82, 148 94, 154 112",
    ],
    startPoint: { x: 278, y: 144 },
    waypoints: [
      { x: 116, y: 116, label: "1. Sube el chicote desde abajo saliendo por la madriguera." },
      { x: 92, y: 54, label: "2. Lleva el chicote hacia la izquierda para rodear el árbol (firme)." },
      { x: 168, y: 58, label: "3. Pasa por detrás del firme superior rodeándolo por completo." },
      { x: 122, y: 146, label: "4. Vuelve a bajar el chicote dentro de la madriguera para fijar la gaza." },
    ],
    guidePath:
      "M 278 144 Q 214 156 116 116 Q 76 92 92 54 Q 130 28 168 58 Q 170 112 122 146",
    tightenTips: [
      { id: "top", x: 132, y: 34, label: "Tirar Firme (Árbol)" },
      { id: "loop", x: 244, y: 184, label: "Asentar Gaza Fija" },
    ],
  },
  {
    id: "ballestrinque",
    name: "Ballestrinque",
    badge: "Inicio de amarre",
    usage: "Fija firmemente la cuerda a un bordón o tronco para iniciar amarres.",
    mnemonic: "Primera vuelta alrededor del bordón, cruza en X y muerde por debajo.",
    ropeAColor: "#f59e0b",
    ropeBColor: "#d97706",
    pole: { x: 158, y: 18, w: 44, h: 194, label: "BORDÓN" },
    basePaths: [
      "M 42 154 L 158 154",
      "M 158 154 C 176 154, 186 150, 202 144",
    ],
    overBasePaths: [],
    startPoint: { x: 204, y: 144 },
    waypoints: [
      { x: 246, y: 116, label: "1. Rodea el bordón por detrás llevando el chicote hacia la derecha." },
      { x: 180, y: 102, label: "2. Cruza en diagonal (X) por delante del bordón hacia arriba." },
      { x: 114, y: 78, label: "3. Da la segunda vuelta alrededor del lado izquierdo del bordón." },
      { x: 266, y: 80, label: "4. Mete el chicote por debajo del cruce en X y sácalo a la derecha." },
    ],
    guidePath:
      "M 204 144 Q 250 138 246 116 Q 224 94 180 102 Q 132 108 114 78 Q 168 56 266 80",
    tightenTips: [
      { id: "standing", x: 54, y: 154, label: "Azocar Firme Izq." },
      { id: "working", x: 306, y: 80, label: "Azocar Chicote Der." },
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
  const rect = svgEl.getBoundingClientRect();
  const vb = svgEl.viewBox.baseVal;
  const w = rect.width || 1;
  const h = rect.height || 1;
  return {
    x: vb.x + ((clientX - rect.left) / w) * vb.width,
    y: vb.y + ((clientY - rect.top) / h) * vb.height,
  };
}

function buildRopePathD(points) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const mx = ((prev.x + curr.x) / 2).toFixed(1);
    const my = ((prev.y + curr.y) / 2).toFixed(1);
    if (i === 1) {
      d += ` Q ${prev.x.toFixed(1)} ${prev.y.toFixed(1)} ${mx} ${my}`;
    } else {
      d += ` T ${mx} ${my}`;
    }
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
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
    const targetItems = shuffled.slice(0, 5);
    const targetIds = new Set(targetItems.map((item) => item.id));

    chIconEl.textContent = "👁️";
    chTitleEl.textContent = "Juego de Kim y Taller de Nudos";
    chSubtitleEl.textContent = "Ronda 1: ¡Memoriza estos 5 objetos Guías y Scouts en 6 segundos!";
    challengeModal.classList.remove("hidden");
    watchModalClose(mySession);

    let countdown = 6;
    chBodyEl.innerHTML = `
      <div class="knot-stage-wrap">
        <div class="kim-tray">
          ${targetItems
            .map(
              (item) =>
                `<div class="kim-chip"><span>${item.icon}</span><small>${escapeHtml(item.name)}</small></div>`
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

    chSubtitleEl.textContent = "Ronda 1: Toca los 5 objetos que estaban en la bandeja";
    const selected = new Set();

    chBodyEl.innerHTML = `
      <div class="knot-stage-wrap">
        <div class="knot-recall-meta">
          <span>Selecciona exactamente 5 objetos</span>
          <strong id="knot-kim-count">0 / 5</strong>
        </div>
        <div class="kim-grid">
          ${KIM_ITEMS.map(
            (item) => `
              <button type="button" class="kim-pick-btn knot-pick-touch" data-kim="${item.id}" aria-pressed="false">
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

    chBodyEl.querySelectorAll("[data-kim]").forEach((btn) => {
      addTrackedListener(btn, "click", () => {
        if (mySession !== sessionId) return;
        const id = btn.dataset.kim;
        if (selected.has(id)) {
          selected.delete(id);
        } else if (selected.size < 5) {
          selected.add(id);
        } else {
          showMapToast("Ya elegiste 5 objetos. Desmarca uno para cambiar.", 1400);
          return;
        }
        const active = selected.has(id);
        btn.classList.toggle("selected", active);
        btn.setAttribute("aria-pressed", String(active));
        if (countEl) countEl.textContent = `${selected.size} / 5`;
      });
    });

    const checkBtn = document.getElementById("kim-check-btn");
    addTrackedListener(checkBtn, "click", () => {
      if (mySession !== sessionId) return;
      let kimHits = 0;
      selected.forEach((id) => {
        if (targetIds.has(id)) kimHits++;
      });
      showMapToast(`👁️ Memoria Kim: ${kimHits}/5 aciertos. ¡Ahora a los nudos!`, 1800);
      renderInteractiveKnotPhase(kimHits, 0, 0, mySession);
    });
  }

  function renderInteractiveKnotPhase(kimHits, knotIdx, knotMastered, mySession) {
    if (mySession !== sessionId) return;
    clearPhaseResources();

    if (knotIdx >= KNOT_CHALLENGES.length) {
      renderFinalSummary(kimHits, knotMastered, mySession);
      return;
    }

    const knot = KNOT_CHALLENGES[knotIdx];
    let stepIdx = 0;
    let phase = "weave";
    let pulledTips = new Set();
    let isDragging = false;
    let activePointerId = null;
    let handlePos = { ...knot.startPoint };

    chIconEl.textContent = "🪢";
    chTitleEl.textContent = `Taller de Nudos (${knotIdx + 1}/${KNOT_CHALLENGES.length})`;
    chSubtitleEl.textContent = `${knot.name} — Arrastra el chicote por los cruces y azoca las puntas`;

    chBodyEl.innerHTML = `
      <div class="knot-stage-wrap">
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
            <strong>🪢 ${escapeHtml(knot.name)}</strong>
            <button type="button" id="knot-reset-btn" class="btn-mini knot-reset-btn">↺ Reiniciar</button>
          </div>
          <p class="knot-mnemonic">${escapeHtml(knot.usage)} <em>(${escapeHtml(knot.mnemonic)})</em></p>
        </div>

        <div id="knot-step-banner" class="knot-step-banner is-guide" role="status" aria-live="polite">
          ${escapeHtml(knot.waypoints[0].label)}
        </div>

        <div class="knot-board-shell">
          <svg
            id="knot-svg-board"
            class="knot-svg-board"
            viewBox="0 0 360 230"
            role="application"
            aria-label="Tablero interactivo de cuerda para ${escapeHtml(knot.name)}"
          >
            <defs>
              <pattern id="knot-wood-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(167,243,208,0.05)" stroke-width="1" />
              </pattern>
              <linearGradient id="knot-pole-grad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#78350f" />
                <stop offset="45%" stop-color="#b45309" />
                <stop offset="100%" stop-color="#451a03" />
              </linearGradient>
            </defs>

            <rect x="0" y="0" width="360" height="230" fill="#0b1d14" />
            <rect x="0" y="0" width="360" height="230" fill="url(#knot-wood-grid)" />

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
                      stroke-opacity="0.32"
                      stroke-width="1.5"
                    />
                    <text
                      x="${knot.pole.x + knot.pole.w / 2}"
                      y="${knot.pole.y + 18}"
                      text-anchor="middle"
                      class="knot-prop-label"
                    >${escapeHtml(knot.pole.label)}</text>
                  `
                  : ""
              }

              <path
                id="knot-guide-path"
                class="knot-guide-dash"
                d="${knot.guidePath}"
                fill="none"
                stroke="rgba(250, 204, 21, 0.34)"
                stroke-width="5"
                stroke-dasharray="7 6"
                stroke-linecap="round"
              />

              ${knot.basePaths
                .map(
                  (d) => `
                    <path d="${d}" fill="none" stroke="#06120c" stroke-width="15" stroke-linecap="round" stroke-linejoin="round" />
                    <path d="${d}" fill="none" stroke="${knot.ropeBColor}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
                    <path d="${d}" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="3" stroke-dasharray="4 7" stroke-linecap="round" />
                  `
                )
                .join("")}

              <path id="knot-user-casing" d="" fill="none" stroke="#06120c" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" />
              <path id="knot-user-rope" d="" fill="none" stroke="${knot.ropeAColor}" stroke-width="10.5" stroke-linecap="round" stroke-linejoin="round" />
              <path id="knot-user-texture" d="" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="3" stroke-dasharray="5 6" stroke-linecap="round" />

              ${knot.overBasePaths
                .map(
                  (d) => `
                    <path d="${d}" fill="none" stroke="#06120c" stroke-width="15" stroke-linecap="round" />
                    <path d="${d}" fill="none" stroke="${knot.ropeBColor}" stroke-width="10" stroke-linecap="round" />
                  `
                )
                .join("")}

              <g id="knot-waypoints-layer">
                ${knot.waypoints
                  .map(
                    (wp, i) => `
                      <g class="knot-node ${i === 0 ? "is-active" : ""}" data-wp-index="${i}">
                        <circle class="knot-node-hit" cx="${wp.x}" cy="${wp.y}" r="26" fill="transparent" />
                        <circle class="knot-node-pulse ${i === 0 ? "" : "hidden"}" cx="${wp.x}" cy="${wp.y}" r="20" />
                        <circle class="knot-node-core" cx="${wp.x}" cy="${wp.y}" r="14" />
                        <text class="knot-node-num" x="${wp.x}" y="${wp.y + 4.5}" text-anchor="middle">${i + 1}</text>
                      </g>
                    `
                  )
                  .join("")}
              </g>

              <g id="knot-handle" class="knot-handle" transform="translate(${handlePos.x}, ${handlePos.y})">
                <circle cx="0" cy="0" r="28" fill="transparent" />
                <circle class="knot-node-pulse" cx="0" cy="0" r="20" />
                <circle cx="0" cy="0" r="14" fill="#fef08a" stroke="#b45309" stroke-width="3" />
                <circle cx="0" cy="0" r="5" fill="#78350f" />
                <text x="0" y="-19" text-anchor="middle" class="knot-handle-tag">CHICOTE</text>
              </g>

              <g id="knot-tips-layer" class="hidden">
                ${knot.tightenTips
                  .map(
                    (tip) => `
                      <g class="knot-tip-node" data-tip-id="${tip.id}">
                        <circle cx="${tip.x}" cy="${tip.y}" r="27" fill="transparent" />
                        <circle class="knot-tip-pulse" cx="${tip.x}" cy="${tip.y}" r="21" />
                        <circle class="knot-tip-core" cx="${tip.x}" cy="${tip.y}" r="16" fill="#f59e0b" stroke="#fef3c7" stroke-width="2.5" />
                        <text class="knot-tip-icon" x="${tip.x}" y="${tip.y + 5}" text-anchor="middle">↔</text>
                      </g>
                    `
                  )
                  .join("")}
              </g>
            </g>
          </svg>
        </div>

        <div class="knot-controls-row">
          <span id="knot-hint-mini">Arrastra el <strong>CHICOTE</strong> o toca el cruce iluminado en orden.</span>
          <span id="knot-step-counter" class="knot-step-counter">Cruces: 0 / ${knot.waypoints.length}</span>
        </div>

        <div id="knot-tighten-bar" class="knot-tighten-bar hidden">
          ${knot.tightenTips
            .map(
              (tip) => `
                <button type="button" class="knot-tighten-btn" data-tighten-btn="${tip.id}">
                  🪢 ${escapeHtml(tip.label)}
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
    const tipsLayerEl = document.getElementById("knot-tips-layer");
    const tightenBarEl = document.getElementById("knot-tighten-bar");
    const bannerEl = document.getElementById("knot-step-banner");
    const counterEl = document.getElementById("knot-step-counter");
    const resetBtn = document.getElementById("knot-reset-btn");

    function setBanner(text, toneClass) {
      if (!bannerEl) return;
      bannerEl.textContent = text;
      bannerEl.className = `knot-step-banner ${toneClass}`;
    }

    function updateRopeGraphics() {
      const pts = [knot.startPoint];
      for (let i = 0; i < stepIdx; i++) {
        pts.push(knot.waypoints[i]);
      }
      if (phase === "weave") {
        const last = pts[pts.length - 1];
        if (Math.hypot(handlePos.x - last.x, handlePos.y - last.y) > 3) {
          pts.push(handlePos);
        }
      }
      const d = buildRopePathD(pts);
      casingEl.setAttribute("d", d);
      ropeEl.setAttribute("d", d);
      textureEl.setAttribute("d", d);
      handleEl.setAttribute("transform", `translate(${handlePos.x.toFixed(1)}, ${handlePos.y.toFixed(1)})`);
    }

    function syncWaypointVisuals() {
      svgEl.querySelectorAll("[data-wp-index]").forEach((nodeEl) => {
        const idx = Number(nodeEl.getAttribute("data-wp-index"));
        const pulseEl = nodeEl.querySelector(".knot-node-pulse");
        const numEl = nodeEl.querySelector(".knot-node-num");
        const isDone = idx < stepIdx;
        const isCurrent = phase === "weave" && idx === stepIdx;
        nodeEl.classList.toggle("is-done", isDone);
        nodeEl.classList.toggle("is-active", isCurrent);
        if (pulseEl) pulseEl.classList.toggle("hidden", !isCurrent);
        if (numEl) numEl.textContent = isDone ? "✓" : String(idx + 1);
      });

      if (counterEl) {
        if (phase === "weave") {
          counterEl.textContent = `Cruces: ${stepIdx} / ${knot.waypoints.length}`;
        } else if (phase === "tighten") {
          counterEl.textContent = `Azocado: ${pulledTips.size} / ${knot.tightenTips.length}`;
        } else {
          counterEl.textContent = "¡Nudo azocado!";
        }
      }
    }

    function enterTightenPhase() {
      phase = "tighten";
      isDragging = false;
      activePointerId = null;
      handleEl.classList.add("hidden");
      if (guidePathEl) guidePathEl.setAttribute("stroke", "rgba(34, 197, 94, 0.25)");
      tipsLayerEl.classList.remove("hidden");
      tightenBarEl.classList.remove("hidden");
      setBanner(
        "¡Cruces listos! Toca ambas puntas iluminadas (o los botones) para azocar y apretar el nudo.",
        "is-tighten"
      );
      syncWaypointVisuals();
      updateRopeGraphics();
    }

    function advanceWaypoint(idx) {
      if (phase !== "weave") return;
      if (idx !== stepIdx) {
        setBanner(
          `Orden incorrecto: primero lleva el chicote al cruce #${stepIdx + 1}.`,
          "is-warn"
        );
        return;
      }
      const wp = knot.waypoints[stepIdx];
      stepIdx++;
      handlePos = { x: wp.x, y: wp.y };

      if (stepIdx >= knot.waypoints.length) {
        enterTightenPhase();
      } else {
        setBanner(knot.waypoints[stepIdx].label, "is-guide");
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
        sceneGroupEl.style.transformOrigin = "180px 115px";
        sceneGroupEl.style.transition = "transform 0.22s ease";
        sceneGroupEl.style.transform = tensionScale;
      }

      syncWaypointVisuals();

      if (pulledTips.size >= knot.tightenTips.length) {
        phase = "done";
        syncWaypointVisuals();
        setBanner(`✅ ¡${knot.name} perfectamente azocado!`, "is-ok");
        showMapToast(`🪢 ¡${knot.name} completado!`, 1500);
        addTrackedTimeout(() => {
          if (mySession !== sessionId) return;
          renderInteractiveKnotPhase(kimHits, knotIdx + 1, knotMastered + 1, mySession);
        }, 950);
      } else {
        setBanner("¡Bien! Ahora toca la otra punta para terminar de azocar el nudo.", "is-tighten");
      }
    }

    addTrackedListener(svgEl, "pointerdown", (ev) => {
      if (mySession !== sessionId) return;
      const pt = clientToSvgPoint(svgEl, ev.clientX, ev.clientY);

      if (phase === "tighten") {
        const hitTip = knot.tightenTips.find(
          (tip) => !pulledTips.has(tip.id) && Math.hypot(pt.x - tip.x, pt.y - tip.y) <= 30
        );
        if (hitTip) {
          ev.preventDefault();
          pullTightenTip(hitTip.id);
        }
        return;
      }

      if (phase !== "weave") return;

      const distHandle = Math.hypot(pt.x - handlePos.x, pt.y - handlePos.y);
      if (distHandle <= 34) {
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
        (wp) => Math.hypot(pt.x - wp.x, pt.y - wp.y) <= 28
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
        x: Math.max(18, Math.min(342, pt.x)),
        y: Math.max(18, Math.min(212, pt.y)),
      };

      const targetWp = knot.waypoints[stepIdx];
      if (targetWp && Math.hypot(handlePos.x - targetWp.x, handlePos.y - targetWp.y) <= 28) {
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
          👁️ Juego de Kim: <strong>${kimHits} / 5</strong> objetos recordados<br/>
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
        `Lograste ${kimHits}/5 en Juego de Kim y azocaste ${knotMastered}/${KNOT_CHALLENGES.length} nudos Scout reales.`
      );
    });
  }

  return { startKimAndKnots, stopKimAndKnots };
}
