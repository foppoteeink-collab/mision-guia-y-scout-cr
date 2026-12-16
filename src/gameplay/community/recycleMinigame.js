export function createRecycleMinigame(shared) {
  const {
    showMapToast, playClickPop, playSuccessFanfare, getActiveQuest,
    rcModal, rcItemIcon, rcItemName, rcItemCount, rcBinsGrid, rcFeedback,
    finishEventQuest,
  } = shared;
  const RECYCLE_ITEMS = [
    { icon: "🧴", name: "Botella Plástica", bin: "plastic", tip: "Las botellas plásticas van al contenedor Azul (Plástico / Aluminio)." },
    { icon: "🥫", name: "Lata de Aluminio", bin: "plastic", tip: "Las latas de aluminio se reciclan en el contenedor Azul." },
    { icon: "📦", name: "Caja de Cartón Limpia", bin: "paper", tip: "El cartón y papel limpio van al contenedor Gris." },
    { icon: "🍌", name: "Cáscara de Banano", bin: "organic", tip: "Los restos de frutas son compostables: contenedor Café (Orgánico)." },
    { icon: "🧻", name: "Servilleta Sucia", bin: "ordinary", tip: "El papel sucio con grasa o comida no se recicla: contenedor Negro (Ordinario)." },
  ];
  let recycleState = null;


  // =========================================================================
  // FEATURE 4: RECYCLING SORT MINIGAME (AFTER COLLECTING 5 3D TRASH PIECES)
  // =========================================================================
  function openRecycleSortMinigame() {
    if (!rcModal) return;
    recycleState = {
      items: [...RECYCLE_ITEMS].sort(() => Math.random() - 0.5),
      idx: 0,
      mistakes: 0,
    };
    if (rcFeedback) rcFeedback.classList.add("hidden");
    renderRecycleItem();
    rcModal.classList.remove("hidden");
  }

  function renderRecycleItem() {
    if (!recycleState) return;
    const item = recycleState.items[recycleState.idx];
    if (!item) return;
    if (rcItemIcon) rcItemIcon.textContent = item.icon;
    if (rcItemName) rcItemName.textContent = item.name;
    if (rcItemCount) rcItemCount.textContent = `Residuo ${recycleState.idx + 1} de ${recycleState.items.length}`;
  }

  if (rcBinsGrid) {
    rcBinsGrid.querySelectorAll("[data-bin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!recycleState) return;
        const item = recycleState.items[recycleState.idx];
        if (!item) return;
        const chosen = btn.dataset.bin;
        if (chosen === item.bin) {
          playClickPop();
          if (rcFeedback) {
            rcFeedback.className = "ev-mode-banner is-honor";
            rcFeedback.textContent = `✅ ¡Correcto! ${item.name} clasificado.`;
            rcFeedback.classList.remove("hidden");
          }
          recycleState.idx++;
          if (recycleState.idx >= recycleState.items.length) {
            playSuccessFanfare();
            setTimeout(() => {
              if (rcModal) rcModal.classList.add("hidden");
              if (getActiveQuest() && getActiveQuest().type === "trash") {
                showMapToast("♻️ ¡Excelente clasificación! El lote quedó limpio y con estación de reciclaje.", 3200);
                finishEventQuest(getActiveQuest().actor, "Limpieza y Clasificación de Reciclaje (5 Residuos)");
              }
            }, 420);
          } else {
            renderRecycleItem();
          }
        } else {
          recycleState.mistakes++;
          if (rcFeedback) {
            rcFeedback.className = "ev-mode-banner is-media";
            rcFeedback.textContent = `💡 ${item.tip}`;
            rcFeedback.classList.remove("hidden");
          }
        }
      });
    });
  }

  function stop() {
    if (rcModal) rcModal.classList.add("hidden");
    recycleState = null;
  }

  return { open: openRecycleSortMinigame, stop };
}
