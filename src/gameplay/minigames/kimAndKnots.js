// =========================================================================
// MINIJUEGO 3 (FASE 4): JUEGO DE KIM & DUELO DE NUDOS CONTRARRELOJ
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

const KNOT_QUESTIONS = [
  {
    q: "Necesitas una gaza fija que NO se corra para rescate o amarrar una carga segura:",
    options: ["As de Guía", "Nudo Corredizo", "Nudo Simple"],
    correct: 0,
  },
  {
    q: "Vas a iniciar un amarre cuadrado fijando la cuerda a un bordón o tronco:",
    options: ["Nudo Cuadrado", "Ballestrinque", "Margarita"],
    correct: 1,
  },
  {
    q: "Quieres unir dos cuerdas del MISMO grosor para cerrar un vendaje o paquete:",
    options: ["Vuelta de Escota", "As de Guía", "Nudo Cuadrado"],
    correct: 2,
  },
];

export function createKimAndKnots({
  challengeModal,
  chIconEl,
  chTitleEl,
  chSubtitleEl,
  chBodyEl,
  showMapToast,
  onAwardReward,
}) {
  let kimTimerInterval = null;

  function clearKimTimer() {
    if (kimTimerInterval) {
      clearInterval(kimTimerInterval);
      kimTimerInterval = null;
    }
  }

  function startKimAndKnots() {
    clearKimTimer();
    const shuffled = [...KIM_ITEMS].sort(() => Math.random() - 0.5);
    const targetItems = shuffled.slice(0, 5);
    const targetIds = new Set(targetItems.map((i) => i.id));

    chIconEl.textContent = "👁️";
    chTitleEl.textContent = "Juego de Kim y Duelo de Nudos";
    chSubtitleEl.textContent = "Ronda 1: ¡Memoriza estos 5 objetos Guías y Scouts en 6 segundos!";
    challengeModal.classList.remove("hidden");

    let countdown = 6;
    chBodyEl.innerHTML = `
      <div class="kim-tray">
        ${targetItems.map((i) => `<div class="kim-chip"><span>${i.icon}</span><small>${i.name}</small></div>`).join("")}
      </div>
      <p id="kim-timer" class="duel-rules" style="margin-top:10px;">Tapando bandeja en <strong>${countdown}s</strong>...</p>
    `;

    kimTimerInterval = setInterval(() => {
      if (challengeModal.classList.contains("hidden")) {
        clearKimTimer();
        return;
      }
      countdown--;
      const tEl = document.getElementById("kim-timer");
      if (tEl) tEl.innerHTML = `Tapando bandeja en <strong>${countdown}s</strong>...`;
      if (countdown <= 0) {
        clearKimTimer();
        renderKimRecallPhase(targetIds);
      }
    }, 1000);
  }

  function renderKimRecallPhase(targetIds) {
    chSubtitleEl.textContent = "Ronda 1: Selecciona los 5 objetos que estaban en la bandeja";
    const selected = new Set();
    chBodyEl.innerHTML = `
      <div class="kim-grid">
        ${KIM_ITEMS.map(
          (i) => `<button class="kim-pick-btn" data-kim="${i.id}"><span>${i.icon}</span><small>${i.name}</small></button>`
        ).join("")}
      </div>
      <button id="kim-check-btn" class="btn-primary" style="margin-top:12px;">Verificar Memoria y Pasar a Nudos</button>
    `;

    chBodyEl.querySelectorAll("[data-kim]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.kim;
        if (selected.has(id)) selected.delete(id);
        else if (selected.size < 5) selected.add(id);
        btn.classList.toggle("selected", selected.has(id));
      });
    });

    document.getElementById("kim-check-btn")?.addEventListener("click", () => {
      let kimHits = 0;
      selected.forEach((id) => {
        if (targetIds.has(id)) kimHits++;
      });
      renderKnotsQuizPhase(kimHits, 0, 0);
    });
  }

  function renderKnotsQuizPhase(kimHits, qIdx, knotHits) {
    if (qIdx >= KNOT_QUESTIONS.length) {
      const totalScore = kimHits + knotHits;
      const xp = 90 + totalScore * 15;
      chIconEl.textContent = "🏅";
      chSubtitleEl.textContent = "¡Reto Completado!";
      chBodyEl.innerHTML = `
        <div class="ev-mode-banner is-media">
          <strong>Resultado Final:</strong><br/>
          👁️ Juego de Kim: <strong>${kimHits} / 5</strong> aciertos<br/>
          🪢 Duelo de Nudos: <strong>${knotHits} / ${KNOT_QUESTIONS.length}</strong> aciertos<br/>
          🎉 Recompensa: <strong>+${xp} XP</strong> y +30 pts Comunidad
        </div>
        <button id="kim-finish-btn" class="btn-primary">Guardar en Bitácora y Cerrar</button>
      `;
      document.getElementById("kim-finish-btn")?.addEventListener("click", () => {
        challengeModal.classList.add("hidden");
        onAwardReward(
          xp,
          30,
          "🪢",
          "Juego de Kim y Duelo de Nudos",
          `Lograste ${kimHits}/5 en Juego de Kim y ${knotHits}/${KNOT_QUESTIONS.length} en Duelo de Nudos.`
        );
      });
      return;
    }

    const item = KNOT_QUESTIONS[qIdx];
    chIconEl.textContent = "🪢";
    chSubtitleEl.textContent = `Ronda 2 — Duelo de Nudos (${qIdx + 1}/${KNOT_QUESTIONS.length})`;
    chBodyEl.innerHTML = `
      <p class="mission-desc">${item.q}</p>
      <div class="mission-list-stack">
        ${item.options
          .map((opt, idx) => `<button class="btn-mini quiz-opt-btn" data-opt="${idx}">${opt}</button>`)
          .join("")}
      </div>
    `;
    chBodyEl.querySelectorAll("[data-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const picked = Number(btn.dataset.opt);
        const ok = picked === item.correct;
        showMapToast(ok ? "✅ ¡Nudo correcto!" : `❌ Era: ${item.options[item.correct]}`, 1600);
        renderKnotsQuizPhase(kimHits, qIdx + 1, knotHits + (ok ? 1 : 0));
      });
    });
  }

  return { startKimAndKnots, stopKimAndKnots: clearKimTimer };
}
