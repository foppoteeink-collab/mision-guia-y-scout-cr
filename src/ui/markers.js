import { ZONES } from "../data/worldData.js";
import { camera, rt, markerElements, zoneWorldPositions, playerPos } from "../state/runtime.js";
import { state } from "../state/groupStore.js";

export function projectToScreen(worldPos, labelEl, yOffset = 0) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const p = worldPos.clone();
  p.y += yOffset;
  p.project(camera);
  if (p.z > 1) {
    labelEl.style.display = "none";
    return;
  }
  labelEl.style.display = "flex";
  labelEl.style.left = `${(p.x * 0.5 + 0.5) * w}px`;
  labelEl.style.top = `${(-p.y * 0.5 + 0.5) * h}px`;
}

// Per-frame floating labels: player tag + zone station markers
export function updateFloatingMarkers() {
    if (rt.playerLabelEl) {
      projectToScreen(playerPos, rt.playerLabelEl, 0.25);
    }

    ZONES.forEach((zone) => {
      const el = markerElements.get(zone.id);
      const pos = zoneWorldPositions.get(zone.id);
      if (!el || !pos) return;
      projectToScreen(pos, el, 0.22);
      const isDone = state.completedZones.includes(zone.id);
      const isLocked = state.xp < zone.requiredXp;
      el.classList.toggle("active", zone.id === rt.selectedZoneId);
      el.classList.toggle("completed", isDone);
      el.classList.toggle("locked", isLocked && !isDone);
    });
}
