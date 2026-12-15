// --- FASE C: MINI-RETOS TÁCTILES INTERACTIVOS PARA LAS 5 ZONAS INDIVIDUALES ---
// Reuses #challenge-modal so mobile & desktop stay crisp and lightweight:
// 1) fogon: Build campfire layers in safe Scout order + ignite spark
// 2) nudos: Trace numbered rope checkpoints on canvas with finger/mouse
// 3) orientacion: Rotate interactive compass to 2 target azimuth bearings
// 4) auxilios: Pack the 5 correct First Aid kit items (avoid distractors)
// 5) servicio: Match 3 Costa Rican sustainability / community actions

export function createZoneChallengesController(ctx) {
  const { showMapToast, playClickPop = () => {}, playSuccessFanfare = () => {} } = ctx;

  const modal = document.getElementById("challenge-modal");
  const iconEl = document.getElementById("ch-icon");
  const titleEl = document.getElementById("ch-title");
  const subEl = document.getElementById("ch-subtitle");
  const bodyEl = document.getElementById("ch-body");

  function openModal(icon, title, subtitle) {
    if (!modal || !bodyEl) return false;
    if (iconEl) iconEl.textContent = icon;
    if (titleEl) titleEl.textContent = title;
    if (subEl) subEl.textContent = subtitle;
    modal.classList.remove("hidden");
    return true;
  }

  function finishChallenge(zone, onComplete) {
    playSuccessFanfare();
    showMapToast(`🎉 ¡Reto práctico de ${zone.badgeName} superado! Registra tu evidencia.`, 3200);
    setTimeout(() => {
      if (modal) modal.classList.add("hidden");
      if (onComplete) onComplete();
    }, 450);
  }

  // --- 1. 🔥 FOGÓN: Armar capas en orden seguro + encender chispa ---
  function runFogonChallenge(zone, onComplete) {
    if (!openModal("🔥", "Práctica: Armado Seguro de Fogón", "Toca los materiales en el orden correcto (1 → 4)")) return;

    const correctOrder = [
      { id: "piedras", icon: "🪨", label: "Círculo de piedras" },
      { id: "yesca", icon: "🍂", label: "Yesca seca" },
      { id: "fina", icon: "🌿", label: "Leña fina" },
      { id: "gruesa", icon: "🪵", label: "Leña gruesa" },
    ];
    const shuffled = [...correctOrder].sort(() => Math.random() - 0.5);
    let step = 0;
    let sparks = 0;

    function render() {
      const builtHtml = correctOrder
        .map((c, idx) => {
          const placed = idx < step;
          return `<div class="zc-layer ${placed ? "placed" : ""}">${placed ? `✅ ${c.icon} ${c.label}` : `⬜ Capa ${idx + 1}`}</div>`;
        })
        .join("");

      if (step < correctOrder.length) {
        bodyEl.innerHTML = `
          <div class="zc-stack">${builtHtml}</div>
          <p class="section-hint" style="margin:8px 0;">Elige la <strong>Capa ${step + 1}</strong>:</p>
          <div class="zc-grid-2">
            ${shuffled
              .map((item) => {
                const used = correctOrder.findIndex((c) => c.id === item.id) < step;
                return `<button class="zc-choice-btn" data-fogon="${item.id}" ${used ? "disabled" : ""}><span>${item.icon}</span><strong>${item.label}</strong></button>`;
              })
              .join("")}
          </div>
          <div id="zc-msg" class="ev-mode-banner is-media hidden" style="margin-top:8px;"></div>
        `;
        bodyEl.querySelectorAll("[data-fogon]").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (btn.dataset.fogon === correctOrder[step].id) {
              playClickPop();
              step++;
              render();
            } else {
              const msg = bodyEl.querySelector("#zc-msg");
              if (msg) {
                msg.textContent = `💡 Recuerda el orden seguro: primero Piedras → Yesca → Leña fina → Leña gruesa.`;
                msg.classList.remove("hidden");
              }
            }
          });
        });
      } else {
        bodyEl.innerHTML = `
          <div class="zc-stack">${builtHtml}</div>
          <div class="rc-item-stage" style="margin-top:10px;">
            <span class="rc-item-icon">${sparks >= 3 ? "🔥" : "✨"}</span>
            <strong>${sparks >= 3 ? "¡Fogón Encendido!" : `Toca ${3 - sparks} veces para encender la chispa`}</strong>
          </div>
          <button id="zc-spark-btn" class="btn-primary">🔥 Encender Chispa (${sparks}/3)</button>
        `;
        bodyEl.querySelector("#zc-spark-btn")?.addEventListener("click", () => {
          sparks++;
          playClickPop();
          render();
          if (sparks >= 3) finishChallenge(zone, onComplete);
        });
      }
    }
    render();
  }

  // --- 2. 🪢 NUDOS: Trazado guiado de cuerda en Canvas ---
  function runNudosChallenge(zone, onComplete) {
    if (!openModal("🪢", "Práctica: Trazado de Nudo As de Guía", "Pasa tu dedo o mouse siguiendo los puntos 1 → 6")) return;

    bodyEl.innerHTML = `
      <div class="fa-canvas-wrap">
        <canvas id="zc-knot-canvas" width="320" height="200"></canvas>
        <div class="fa-tool-badge">🪢 Traza la cuerda en orden del 1 al 6</div>
      </div>
      <div class="fa-progress-row">
        <div class="progress-track" style="flex:1;"><div id="zc-knot-bar" class="progress-fill" style="width:0%;"></div></div>
        <strong id="zc-knot-pct">0 / 6</strong>
      </div>
    `;

    const canvas = bodyEl.querySelector("#zc-knot-canvas");
    const c = canvas.getContext("2d");
    const bar = bodyEl.querySelector("#zc-knot-bar");
    const pctEl = bodyEl.querySelector("#zc-knot-pct");

    // Bowline / As de Guía stylized loop checkpoints
    const pts = [
      { x: 60, y: 165 },
      { x: 115, y: 115 },
      { x: 165, y: 55 },
      { x: 235, y: 85 },
      { x: 205, y: 145 },
      { x: 130, y: 155 },
    ];
    let nextIdx = 0;
    let dragging = false;
    let done = false;

    function draw() {
      c.clearRect(0, 0, 320, 200);
      c.fillStyle = "#0f2419";
      c.fillRect(0, 0, 320, 200);

      // Dashed guide rope
      c.strokeStyle = "rgba(255,255,255,0.22)";
      c.lineWidth = 8;
      c.lineCap = "round";
      c.lineJoin = "round";
      c.setLineDash([8, 8]);
      c.beginPath();
      pts.forEach((p, i) => (i === 0 ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y)));
      c.stroke();
      c.setLineDash([]);

      // Drawn golden scout rope
      if (nextIdx > 1) {
        c.strokeStyle = "#f59e0b";
        c.lineWidth = 9;
        c.beginPath();
        for (let i = 0; i < nextIdx; i++) {
          if (i === 0) c.moveTo(pts[i].x, pts[i].y);
          else c.lineTo(pts[i].x, pts[i].y);
        }
        c.stroke();
      }

      // Checkpoints
      pts.forEach((p, i) => {
        const passed = i < nextIdx;
        const isCurrent = i === nextIdx;
        c.fillStyle = passed ? "#22c55e" : isCurrent ? "#38bdf8" : "#334155";
        c.beginPath();
        c.arc(p.x, p.y, isCurrent ? 16 : 13, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#ffffff";
        c.font = "bold 12px sans-serif";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(passed ? "✓" : String(i + 1), p.x, p.y);
      });

      const pct = Math.round((nextIdx / pts.length) * 100);
      if (bar) bar.style.width = `${pct}%`;
      if (pctEl) pctEl.textContent = `${nextIdx} / ${pts.length}`;
    }

    function checkPoint(clientX, clientY) {
      if (done || nextIdx >= pts.length) return;
      const rect = canvas.getBoundingClientRect();
      const x = ((clientX - rect.left) / rect.width) * canvas.width;
      const y = ((clientY - rect.top) / rect.height) * canvas.height;
      const target = pts[nextIdx];
      if (Math.hypot(x - target.x, y - target.y) < 26) {
        nextIdx++;
        playClickPop();
        draw();
        if (nextIdx >= pts.length) {
          done = true;
          finishChallenge(zone, onComplete);
        }
      }
    }

    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      dragging = true;
      checkPoint(e.clientX, e.clientY);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (dragging) checkPoint(e.clientX, e.clientY);
    });
    canvas.addEventListener("pointerup", () => { dragging = false; });
    canvas.addEventListener("pointercancel", () => { dragging = false; });
    draw();
  }

  // --- 3. 🧭 ORIENTACIÓN: Calibrar brújula a 2 azimuts reales ---
  function runOrientacionChallenge(zone, onComplete) {
    if (!openModal("🧭", "Práctica: Navegación por Azimut", "Gira la brújula hasta alinear el rumbo exacto")) return;

    const targets = [
      { deg: 45, label: "45° Noreste (NE)" },
      { deg: 225, label: "225° Suroeste (SO)" },
    ];
    let round = 0;
    let currentDeg = 0;

    function render() {
      const t = targets[round];
      bodyEl.innerHTML = `
        <div class="rc-item-stage" style="padding:12px;">
          <small>Rumbo ${round + 1} de ${targets.length}</small>
          <strong style="font-size:16px;color:#38bdf8;">🎯 Objetivo: ${t.label}</strong>
          <div class="zc-compass-face">
            <span class="zc-c-n">N 0°</span>
            <span class="zc-c-e">E 90°</span>
            <span class="zc-c-s">S 180°</span>
            <span class="zc-c-o">O 270°</span>
            <div id="zc-needle" class="zc-needle" style="transform:rotate(${currentDeg}deg);"></div>
          </div>
          <strong id="zc-deg-readout" style="font-size:15px;">${currentDeg}°</strong>
        </div>
        <input id="zc-deg-slider" type="range" min="0" max="355" step="5" value="${currentDeg}" style="width:100%;margin:8px 0;" />
        <div id="zc-comp-msg" class="ev-mode-banner is-media hidden" style="margin-bottom:8px;"></div>
        <button id="zc-lock-deg-btn" class="btn-primary">📍 Fijar Rumbo</button>
      `;

      const slider = bodyEl.querySelector("#zc-deg-slider");
      const needle = bodyEl.querySelector("#zc-needle");
      const readout = bodyEl.querySelector("#zc-deg-readout");
      const msg = bodyEl.querySelector("#zc-comp-msg");

      slider.addEventListener("input", () => {
        currentDeg = Number(slider.value);
        needle.style.transform = `rotate(${currentDeg}deg)`;
        readout.textContent = `${currentDeg}°`;
      });

      bodyEl.querySelector("#zc-lock-deg-btn").addEventListener("click", () => {
        const diff = Math.min(Math.abs(currentDeg - t.deg), 360 - Math.abs(currentDeg - t.deg));
        if (diff <= 10) {
          playClickPop();
          round++;
          if (round >= targets.length) {
            finishChallenge(zone, onComplete);
          } else {
            currentDeg = 0;
            render();
          }
        } else {
          msg.textContent = `🧭 Estás en ${currentDeg}° — ajusta la aguja cerca de ${t.deg}° (±10°).`;
          msg.classList.remove("hidden");
        }
      });
    }
    render();
  }

  // --- 4. 🩹 PRIMEROS AUXILIOS: Armar el Botiquín Scout correcto ---
  function runAuxiliosChallenge(zone, onComplete) {
    if (!openModal("🩹", "Práctica: Armar el Botiquín Scout", "Selecciona los 5 implementos esenciales (evita distractores)")) return;

    const items = [
      { id: "gasas", icon: "🩹", label: "Gasas estériles", ok: true },
      { id: "suero", icon: "💧", label: "Suero / Agua limpia", ok: true },
      { id: "antiseptico", icon: "🧴", label: "Antiséptico", ok: true },
      { id: "guantes", icon: "🧤", label: "Guantes limpios", ok: true },
      { id: "tijera", icon: "✂️", label: "Tijera punta roma", ok: true },
      { id: "confites", icon: "🍬", label: "Confites", ok: false, tip: "Los confites no son equipo médico de botiquín." },
      { id: "fosforos", icon: "🔥", label: "Fósforos", ok: false, tip: "Los fósforos van en equipo de fogón, no en el botiquín." },
      { id: "cargador", icon: "🔌", label: "Cargador USB", ok: false, tip: "Un cargador no atiende heridas; elige implementos médicos." },
    ].sort(() => Math.random() - 0.5);

    const selected = new Set();

    function render(feedbackText = "") {
      bodyEl.innerHTML = `
        <p class="section-hint" style="margin-bottom:8px;">Implementos correctos: <strong>${selected.size} / 5</strong></p>
        <div class="zc-grid-2">
          ${items
            .map(
              (it) => `
              <button class="zc-choice-btn ${selected.has(it.id) ? "selected" : ""}" data-kit="${it.id}" ${selected.has(it.id) ? "disabled" : ""}>
                <span>${it.icon}</span>
                <strong>${it.label}</strong>
              </button>`
            )
            .join("")}
        </div>
        ${feedbackText ? `<div class="ev-mode-banner is-media" style="margin-top:8px;">💡 ${feedbackText}</div>` : ""}
      `;

      bodyEl.querySelectorAll("[data-kit]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const item = items.find((x) => x.id === btn.dataset.kit);
          if (!item) return;
          if (item.ok) {
            selected.add(item.id);
            playClickPop();
            render();
            if (selected.size >= 5) finishChallenge(zone, onComplete);
          } else {
            render(item.tip);
          }
        });
      });
    }
    render();
  }

  // --- 5. 🌱 SERVICIO COMUNITARIO: 3 Decisiones Sostenibles CR ---
  function runServicioChallenge(zone, onComplete) {
    if (!openModal("🌱", "Práctica: Servicio y Sostenibilidad CR", "Elige la mejor acción Guía y Scout en cada escenario")) return;

    const scenarios = [
      {
        q: "Ves botellas plásticas y latas tiradas cerca de la quebrada del parque. ¿Qué haces primero?",
        opts: [
          { text: "♻️ Recogerlas con guantes y separarlas en reciclaje Azul", ok: true },
          { text: "🔥 Quemarlas en un rincón para que desaparezcan", ok: false },
        ],
      },
      {
        q: "Tu grupo va a reforestar Parque El Bosque. ¿Qué especie conviene sembrar?",
        opts: [
          { text: "🌸 Árbol nativo de Costa Rica (como Roble de Sabana)", ok: true },
          { text: "🌵 Cualquier planta ornamental sin revisar el suelo", ok: false },
        ],
      },
      {
        q: "Ayudaste a un adulto mayor del barrio con sus bolsas. ¿Cómo lo validas en la app?",
        opts: [
          { text: "⚜️ Por Honor Guía y Scout y bitácora (sin fotos invasivas)", ok: true },
          { text: "📸 Tomándole una selfie sin permiso para redes sociales", ok: false },
        ],
      },
    ];
    let idx = 0;

    function render(err = "") {
      const sc = scenarios[idx];
      const opts = [...sc.opts].sort(() => Math.random() - 0.5);
      bodyEl.innerHTML = `
        <div class="rc-item-stage" style="text-align:center;">
          <small>Escenario ${idx + 1} de ${scenarios.length}</small>
          <strong style="font-size:13.5px;">${sc.q}</strong>
        </div>
        <div class="settings-btn-stack">
          ${opts.map((o, i) => `<button class="zc-choice-btn" data-opt="${i}" style="text-align:left;"><strong>${o.text}</strong></button>`).join("")}
        </div>
        ${err ? `<div class="ev-mode-banner is-media" style="margin-top:8px;">💡 ${err}</div>` : ""}
      `;
      bodyEl.querySelectorAll("[data-opt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const picked = opts[Number(btn.dataset.opt)];
          if (picked.ok) {
            playClickPop();
            idx++;
            if (idx >= scenarios.length) finishChallenge(zone, onComplete);
            else render();
          } else {
            render("Piensa en la Ley Guía y Scout y el cuidado responsable de la comunidad.");
          }
        });
      });
    }
    render();
  }

  function startZoneChallenge(zone, onComplete) {
    if (!zone) return;
    if (zone.id === "fogon") return runFogonChallenge(zone, onComplete);
    if (zone.id === "nudos") return runNudosChallenge(zone, onComplete);
    if (zone.id === "orientacion") return runOrientacionChallenge(zone, onComplete);
    if (zone.id === "auxilios") return runAuxiliosChallenge(zone, onComplete);
    if (zone.id === "servicio") return runServicioChallenge(zone, onComplete);
    if (onComplete) onComplete();
  }

  return { startZoneChallenge };
}
