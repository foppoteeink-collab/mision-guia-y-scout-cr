export function createFirstAidMinigame(shared) {
  const {
    showMapToast, playClickPop, playSuccessFanfare, getActiveQuest,
    faModal, faCanvas, faCtx, faStepIcon, faSubtitle, faToolBadge,
    faProgressBar, faProgressPct, faStepsBar, finishEventQuest,
  } = shared;
  let firstAidState = null;


  // =========================================================================
  // FEATURE 2: INTERACTIVE 3-STEP TOUCH/MOUSE FIRST AID MINIGAME (CYCLIST)
  // =========================================================================
  function openFirstAidMinigame() {
    if (!faModal || !faCanvas || !faCtx) return;

    // Step 0: 18 dirt/gravel particles over the scrape
    const dirtSpots = [];
    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const rx = (Math.random() * 0.85 + 0.1) * 58;
      const ry = (Math.random() * 0.85 + 0.1) * 32;
      dirtSpots.push({
        x: 170 + Math.cos(angle) * rx,
        y: 118 + Math.sin(angle) * ry,
        r: 4 + Math.random() * 4.5,
        cleaned: false,
      });
    }

    // Step 1: 16 antiseptic target zones across the wound
    const antiSpots = [];
    for (let i = 0; i < 16; i++) {
      const row = Math.floor(i / 4);
      const col = i % 4;
      antiSpots.push({
        x: 122 + col * 32 + (row % 2 ? 6 : -4),
        y: 94 + row * 16,
        applied: false,
      });
    }

    // Step 2: Bandage unroll progress (0..1 across x: 85 -> 255)
    firstAidState = {
      step: 0, // 0 = clean, 1 = disinfect, 2 = bandage
      dirtSpots,
      antiSpots,
      bandageProgress: 0,
      pointerDown: false,
      cursorX: 170,
      cursorY: 115,
      splashParticles: [],
      completed: false,
    };

    faModal.classList.remove("hidden");
    updateFirstAidHeader();
    drawFirstAidCanvas();
  }

  function updateFirstAidHeader() {
    if (!firstAidState) return;
    const step = firstAidState.step;
    const meta = [
      {
        icon: "💧",
        sub: "Paso 1 de 3: Frota con el dedo o mouse para limpiar la tierra del raspón",
        badge: "💧 Limpiando con agua y gasa",
      },
      {
        icon: "🧴",
        sub: "Paso 2 de 3: Aplica el antiséptico cubriendo toda la herida",
        badge: "🧴 Aplicando antiséptico",
      },
      {
        icon: "🩹",
        sub: "Paso 3 de 3: Desliza de izquierda a derecha para colocar la venda estéril",
        badge: "🩹 Desliza para vendar",
      },
    ][step];

    if (faStepIcon) faStepIcon.textContent = meta.icon;
    if (faSubtitle) faSubtitle.textContent = meta.sub;
    if (faToolBadge) faToolBadge.textContent = meta.badge;
    if (faStepsBar) {
      faStepsBar.querySelectorAll("[data-fa-step]").forEach((pill) => {
        const idx = Number(pill.dataset.faStep);
        pill.classList.toggle("active", idx === step);
        pill.classList.toggle("done", idx < step);
      });
    }
  }

  function getFirstAidStepPct() {
    if (!firstAidState) return 0;
    if (firstAidState.step === 0) {
      const done = firstAidState.dirtSpots.filter((s) => s.cleaned).length;
      return Math.round((done / firstAidState.dirtSpots.length) * 100);
    }
    if (firstAidState.step === 1) {
      const done = firstAidState.antiSpots.filter((s) => s.applied).length;
      return Math.round((done / firstAidState.antiSpots.length) * 100);
    }
    return Math.min(100, Math.round(firstAidState.bandageProgress * 100));
  }

  function drawFirstAidCanvas() {
    if (!faCtx || !faCanvas || !firstAidState) return;
    const w = faCanvas.width;
    const h = faCanvas.height;
    const ctx2 = faCtx;
    ctx2.clearRect(0, 0, w, h);

    // Background mat
    const bgGrad = ctx2.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, "#132a1e");
    bgGrad.addColorStop(1, "#0b1912");
    ctx2.fillStyle = bgGrad;
    ctx2.fillRect(0, 0, w, h);

    // Illustrated cyclist knee / leg
    ctx2.save();
    const skinGrad = ctx2.createLinearGradient(0, 40, 0, 195);
    skinGrad.addColorStop(0, "#f3c699");
    skinGrad.addColorStop(0.5, "#e6b07e");
    skinGrad.addColorStop(1, "#cc915f");
    ctx2.fillStyle = skinGrad;
    ctx2.beginPath();
    ctx2.roundRect(18, 56, w - 36, 122, 58);
    ctx2.fill();

    // Knee cap subtle highlight
    ctx2.fillStyle = "rgba(255,255,255,0.16)";
    ctx2.beginPath();
    ctx2.ellipse(170, 96, 66, 26, 0, 0, Math.PI * 2);
    ctx2.fill();

    // Scrape / wound base
    ctx2.fillStyle = firstAidState.step >= 1 ? "rgba(220, 68, 68, 0.72)" : "rgba(185, 28, 28, 0.85)";
    ctx2.beginPath();
    ctx2.ellipse(170, 118, 64, 34, -0.06, 0, Math.PI * 2);
    ctx2.fill();

    ctx2.fillStyle = "rgba(248, 113, 113, 0.55)";
    ctx2.beginPath();
    ctx2.ellipse(170, 118, 50, 24, -0.06, 0, Math.PI * 2);
    ctx2.fill();

    // Step 0: Dirt & gravel specks
    if (firstAidState.step === 0) {
      firstAidState.dirtSpots.forEach((s) => {
        if (s.cleaned) return;
        ctx2.fillStyle = "#451a03";
        ctx2.beginPath();
        ctx2.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx2.fill();
        ctx2.fillStyle = "#78350f";
        ctx2.beginPath();
        ctx2.arc(s.x - 1, s.y - 1, s.r * 0.55, 0, Math.PI * 2);
        ctx2.fill();
      });
    }

    // Step 1 & 2: Antiseptic soothing glow
    if (firstAidState.step >= 1) {
      firstAidState.antiSpots.forEach((s) => {
        if (s.applied) {
          ctx2.fillStyle = "rgba(56, 189, 248, 0.34)";
          ctx2.beginPath();
          ctx2.arc(s.x, s.y, 18, 0, Math.PI * 2);
          ctx2.fill();
        } else if (firstAidState.step === 1) {
          ctx2.strokeStyle = "rgba(253, 224, 71, 0.75)";
          ctx2.lineWidth = 1.5;
          ctx2.setLineDash([3, 3]);
          ctx2.beginPath();
          ctx2.arc(s.x, s.y, 9, 0, Math.PI * 2);
          ctx2.stroke();
          ctx2.setLineDash([]);
        }
      });
    }

    // Step 2: Bandage unrolling across the wound
    if (firstAidState.step === 2) {
      // Guide arrow
      if (firstAidState.bandageProgress < 0.95) {
        ctx2.strokeStyle = "rgba(255,255,255,0.45)";
        ctx2.lineWidth = 2;
        ctx2.setLineDash([6, 6]);
        ctx2.beginPath();
        ctx2.moveTo(85, 118);
        ctx2.lineTo(255, 118);
        ctx2.stroke();
        ctx2.setLineDash([]);
      }

      const bWidth = Math.max(0, firstAidState.bandageProgress * 184);
      if (bWidth > 4) {
        ctx2.fillStyle = "#f8fafc";
        ctx2.strokeStyle = "#cbd5e1";
        ctx2.lineWidth = 2;
        ctx2.beginPath();
        ctx2.roundRect(78, 86, bWidth, 64, 12);
        ctx2.fill();
        ctx2.stroke();

        // Sterile gauze center pad
        if (bWidth > 44) {
          ctx2.fillStyle = "#e2e8f0";
          ctx2.fillRect(114, 96, Math.min(112, bWidth - 40), 44);
        }
        // Green scout cross on bandage once mostly wrapped
        if (firstAidState.bandageProgress > 0.7) {
          ctx2.fillStyle = "#16a34a";
          ctx2.fillRect(166, 106, 8, 24);
          ctx2.fillRect(158, 114, 24, 8);
        }
      }
    }

    // Active tool cursor indicator
    if (firstAidState.pointerDown) {
      ctx2.fillStyle =
        firstAidState.step === 0
          ? "rgba(56, 189, 248, 0.35)"
          : firstAidState.step === 1
          ? "rgba(250, 204, 21, 0.35)"
          : "rgba(248, 250, 252, 0.45)";
      ctx2.beginPath();
      ctx2.arc(firstAidState.cursorX, firstAidState.cursorY, 22, 0, Math.PI * 2);
      ctx2.fill();
    }

    ctx2.restore();

    const pct = getFirstAidStepPct();
    if (faProgressBar) faProgressBar.style.width = `${pct}%`;
    if (faProgressPct) faProgressPct.textContent = `${pct}%`;
  }

  function applyFirstAidStroke(clientX, clientY) {
    if (!firstAidState || firstAidState.completed || !faCanvas) return;
    const rect = faCanvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * faCanvas.width;
    const y = ((clientY - rect.top) / rect.height) * faCanvas.height;
    firstAidState.cursorX = x;
    firstAidState.cursorY = y;

    if (firstAidState.step === 0) {
      firstAidState.dirtSpots.forEach((s) => {
        if (!s.cleaned && Math.hypot(s.x - x, s.y - y) < 26) {
          s.cleaned = true;
        }
      });
      if (getFirstAidStepPct() >= 100) {
        firstAidState.step = 1;
        playClickPop();
        showMapToast("💧 ¡Herida limpia! Ahora aplica el antiséptico 🧴", 2000);
        updateFirstAidHeader();
      }
    } else if (firstAidState.step === 1) {
      firstAidState.antiSpots.forEach((s) => {
        if (!s.applied && Math.hypot(s.x - x, s.y - y) < 26) {
          s.applied = true;
        }
      });
      if (getFirstAidStepPct() >= 100) {
        firstAidState.step = 2;
        playClickPop();
        showMapToast("🧴 ¡Desinfectada! Ahora desliza para colocar la venda 🩹", 2000);
        updateFirstAidHeader();
      }
    } else if (firstAidState.step === 2) {
      if (y > 68 && y < 168 && x > 70 && x < 275) {
        const norm = (x - 80) / 175;
        if (norm > firstAidState.bandageProgress) {
          firstAidState.bandageProgress = Math.min(1, Math.max(firstAidState.bandageProgress, norm));
        } else {
          // Also reward gentle back-and-forth wrapping motion
          firstAidState.bandageProgress = Math.min(1, firstAidState.bandageProgress + 0.025);
        }
      }
      if (firstAidState.bandageProgress >= 0.98) {
        firstAidState.bandageProgress = 1;
        firstAidState.completed = true;
        drawFirstAidCanvas();
        playSuccessFanfare();
        setTimeout(() => {
          if (faModal) faModal.classList.add("hidden");
          if (getActiveQuest() && getActiveQuest().type === "cyclist") {
            showMapToast("🩹 ¡Excelente auxilio! El ciclista ya está estable y agradecido.", 3200);
            finishEventQuest(getActiveQuest().actor, "Primeros Auxilios Completos al Ciclista (3 Pasos)");
          }
        }, 420);
        return;
      }
    }

    drawFirstAidCanvas();
  }

  if (faCanvas) {
    faCanvas.addEventListener("pointerdown", (e) => {
      if (!firstAidState) return;
      faCanvas.setPointerCapture(e.pointerId);
      firstAidState.pointerDown = true;
      applyFirstAidStroke(e.clientX, e.clientY);
    });
    faCanvas.addEventListener("pointermove", (e) => {
      if (!firstAidState || !firstAidState.pointerDown) return;
      applyFirstAidStroke(e.clientX, e.clientY);
    });
    const endStroke = () => {
      if (!firstAidState) return;
      firstAidState.pointerDown = false;
      drawFirstAidCanvas();
    };
    faCanvas.addEventListener("pointerup", endStroke);
    faCanvas.addEventListener("pointercancel", endStroke);
  }

  function stop() {
    if (faModal) faModal.classList.add("hidden");
    firstAidState = null;
  }

  return { open: openFirstAidMinigame, stop };
}
