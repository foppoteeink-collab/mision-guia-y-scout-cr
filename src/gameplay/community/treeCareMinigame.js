export function createTreeCareMinigame(shared) {
  const {
    showMapToast, playSuccessFanfare, getTreeState, setTreeState,
    onOpenValidationModal, onStateChanged, getActiveQuest,
    tcModal, tcCanvas, tcCtx, tcIcon, tcSubtitle, tcToolBadge,
    tcProgressBar, tcProgressPct, tcDaysBar, todayDateKey,
    cleanupActiveQuestObjects,
  } = shared;
  let treeCareState = null;


  // =========================================================================
  // FEATURE 5: 4-DAY REAL-TIME ROBLE DE SABANA TREE CARE MINIGAME
  // =========================================================================
  function openTreeCareMinigame(stageIndex) {
    if (!tcModal || !tcCanvas || !tcCtx) return;
    // Generate 14 interactive target zones for the current day's care task
    const targets = [];
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      const rad = 28 + (i % 3) * 18;
      targets.push({
        x: 170 + Math.cos(ang) * rad * 1.15,
        y: stageIndex === 3 ? 95 + Math.sin(ang) * rad * 0.7 : 158 + Math.sin(ang) * rad * 0.45,
        done: false,
      });
    }

    treeCareState = {
      stageIndex, // 0 = Day 1 weeds, 1 = Day 2 water, 2 = Day 3 guard/compost, 3 = Day 4 final bloom water
      targets,
      pointerDown: false,
      cursorX: 170,
      cursorY: 150,
      completed: false,
    };

    const meta = [
      { icon: "🌱", sub: "Día 1 de 4: Pasa el dedo o mouse para quitar la maleza del brote", badge: "🌿 Quitando maleza" },
      { icon: "💧", sub: "Día 2 de 4: Riega toda la base del Roble joven con el agua del campamento", badge: "💧 Regando raíz" },
      { icon: "🪵", sub: "Día 3 de 4: Coloca abono orgánico y el protector de madera alrededor", badge: "🪵 Protegiendo tronco" },
      { icon: "🌸", sub: "Día 4 de 4: ¡Riego final! Pasa el dedo sobre la copa para verlo florecer", badge: "🌸 Activando floración" },
    ][stageIndex] || { icon: "🌿", sub: "Cuida el Roble de Sabana", badge: "🌿 Cuidando" };

    if (tcIcon) tcIcon.textContent = meta.icon;
    if (tcSubtitle) tcSubtitle.textContent = meta.sub;
    if (tcToolBadge) tcToolBadge.textContent = meta.badge;
    if (tcDaysBar) {
      tcDaysBar.querySelectorAll("[data-tc-day]").forEach((pill) => {
        const idx = Number(pill.dataset.tcDay);
        pill.classList.toggle("active", idx === stageIndex);
        pill.classList.toggle("done", idx < stageIndex);
      });
    }

    tcModal.classList.remove("hidden");
    drawTreeCareCanvas();
  }

  function getTreeCarePct() {
    if (!treeCareState) return 0;
    const done = treeCareState.targets.filter((t) => t.done).length;
    return Math.round((done / treeCareState.targets.length) * 100);
  }

  function drawTreeCareCanvas() {
    if (!tcCtx || !tcCanvas || !treeCareState) return;
    const w = tcCanvas.width;
    const h = tcCanvas.height;
    const c = tcCtx;
    const st = treeCareState.stageIndex;
    const pct = getTreeCarePct() / 100;

    c.clearRect(0, 0, w, h);

    // Sky + soil background
    const sky = c.createLinearGradient(0, 0, 0, 150);
    sky.addColorStop(0, "#0f291e");
    sky.addColorStop(1, "#1e3a2f");
    c.fillStyle = sky;
    c.fillRect(0, 0, w, 155);

    c.fillStyle = st === 1 || st === 3 ? "#5c3a21" : "#6b4423";
    c.fillRect(0, 145, w, h - 145);

    // Trunk & Canopy growing with stageIndex
    const trunkH = 44 + st * 18;
    const trunkW = 12 + st * 5;
    c.fillStyle = "#7c4a26";
    c.fillRect(170 - trunkW / 2, 160 - trunkH, trunkW, trunkH);

    // Canopy
    const canopyR = 26 + st * 14;
    c.fillStyle = "#22c55e";
    c.beginPath();
    c.arc(170, 152 - trunkH, canopyR, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#4ade80";
    c.beginPath();
    c.arc(154, 146 - trunkH, canopyR * 0.72, 0, Math.PI * 2);
    c.arc(188, 148 - trunkH, canopyR * 0.68, 0, Math.PI * 2);
    c.fill();

    // Wooden guard if Day 3+
    if (st >= 2) {
      const alpha = st === 2 ? Math.max(0.2, pct) : 1;
      c.fillStyle = `rgba(180, 115, 45, ${alpha})`;
      c.fillRect(136, 132, 8, 36);
      c.fillRect(196, 132, 8, 36);
      c.fillRect(136, 144, 68, 6);
    }

    // Target visuals per day
    treeCareState.targets.forEach((t) => {
      if (st === 0) {
        if (!t.done) {
          c.fillStyle = "#84cc16";
          c.beginPath();
          c.moveTo(t.x - 8, t.y + 8);
          c.lineTo(t.x, t.y - 10);
          c.lineTo(t.x + 8, t.y + 8);
          c.fill();
        }
      } else if (st === 1) {
        if (t.done) {
          c.fillStyle = "rgba(56, 189, 248, 0.45)";
          c.beginPath();
          c.arc(t.x, t.y, 11, 0, Math.PI * 2);
          c.fill();
        } else {
          c.strokeStyle = "rgba(56, 189, 248, 0.7)";
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(t.x, t.y, 7, 0, Math.PI * 2);
          c.stroke();
        }
      } else if (st === 2) {
        if (t.done) {
          c.fillStyle = "rgba(217, 119, 6, 0.55)";
          c.beginPath();
          c.arc(t.x, t.y, 10, 0, Math.PI * 2);
          c.fill();
        } else {
          c.strokeStyle = "rgba(250, 204, 21, 0.7)";
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(t.x, t.y, 7, 0, Math.PI * 2);
          c.stroke();
        }
      } else if (st === 3) {
        if (t.done) {
          c.fillStyle = "#f472b6";
          c.beginPath();
          c.arc(t.x, t.y, 11, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = "#fbcfe8";
          c.beginPath();
          c.arc(t.x - 2, t.y - 2, 4, 0, Math.PI * 2);
          c.fill();
        } else {
          c.strokeStyle = "rgba(244, 114, 182, 0.75)";
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(t.x, t.y, 7, 0, Math.PI * 2);
          c.stroke();
        }
      }
    });

    if (treeCareState.pointerDown) {
      c.fillStyle = "rgba(255,255,255,0.28)";
      c.beginPath();
      c.arc(treeCareState.cursorX, treeCareState.cursorY, 22, 0, Math.PI * 2);
      c.fill();
    }

    const pctInt = Math.round(pct * 100);
    if (tcProgressBar) tcProgressBar.style.width = `${pctInt}%`;
    if (tcProgressPct) tcProgressPct.textContent = `${pctInt}%`;
  }

  function applyTreeCareStroke(clientX, clientY) {
    if (!treeCareState || treeCareState.completed || !tcCanvas) return;
    const rect = tcCanvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * tcCanvas.width;
    const y = ((clientY - rect.top) / rect.height) * tcCanvas.height;
    treeCareState.cursorX = x;
    treeCareState.cursorY = y;

    treeCareState.targets.forEach((t) => {
      if (!t.done && Math.hypot(t.x - x, t.y - y) < 26) {
        t.done = true;
      }
    });

    if (getTreeCarePct() >= 100) {
      treeCareState.completed = true;
      drawTreeCareCanvas();
      playSuccessFanfare();

      const cur = getTreeState() || { stage: 0, lastCareDate: null, treesBloomed: 0 };
      const nextStage = Math.min(4, (treeCareState.stageIndex || 0) + 1);
      const bloomedNow = nextStage === 4;
      const nextTreeState = {
        stage: nextStage,
        lastCareDate: todayDateKey(),
        treesBloomed: (cur.treesBloomed || 0) + (bloomedNow ? 1 : 0),
      };
      setTreeState(nextTreeState, false);
      syncTreeGrowthVisuals();

      setTimeout(() => {
        if (tcModal) tcModal.classList.add("hidden");
        const dayTitles = [
          "Día 1/4: Limpieza de Maleza del Roble de Sabana",
          "Día 2/4: Riego del Roble de Sabana Joven",
          "Día 3/4: Protector de Madera y Abono al Roble",
          "Día 4/4: 🌸 ¡Roble de Sabana en Plena Floración!",
        ];
        if (getActiveQuest() && getActiveQuest().type === "sapling") {
          const actor = getActiveQuest().actor;
          showMapToast(
            bloomedNow
              ? "🌸 ¡El Roble de Sabana del grupo floreció por completo tras 4 días de cuidado!"
              : `🌿 ¡Cuidado del Día ${nextStage}/4 completado! Vuelve mañana para ver cómo sigue creciendo.`,
            4000
          );
          cleanupActiveQuestObjects();
          onStateChanged();
          onOpenValidationModal(actor.evt, actor.displayName, dayTitles[nextStage - 1]);
        }
      }, 420);
      return;
    }

    drawTreeCareCanvas();
  }

  if (tcCanvas) {
    tcCanvas.addEventListener("pointerdown", (e) => {
      if (!treeCareState) return;
      tcCanvas.setPointerCapture(e.pointerId);
      treeCareState.pointerDown = true;
      applyTreeCareStroke(e.clientX, e.clientY);
    });
    tcCanvas.addEventListener("pointermove", (e) => {
      if (!treeCareState || !treeCareState.pointerDown) return;
      applyTreeCareStroke(e.clientX, e.clientY);
    });
    const endTreeStroke = () => {
      if (!treeCareState) return;
      treeCareState.pointerDown = false;
      drawTreeCareCanvas();
    };
    tcCanvas.addEventListener("pointerup", endTreeStroke);
    tcCanvas.addEventListener("pointercancel", endTreeStroke);
  }


  function stop() {
    if (tcModal) tcModal.classList.add("hidden");
    treeCareState = null;
  }

  return { open: openTreeCareMinigame, stop };
}
