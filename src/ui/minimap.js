import { NAV_RES } from "../config/constants.js";

/**
 * Pure coordinate transforms between world (wx, wz) and minimap canvas pixels (px, py).
 * North = -Z (top of minimap), East = +X (right of minimap).
 */
export function worldToMinimapPixel(wx, wz, { mapCenter, mapRadius, size }) {
  const span = Math.max(1, (mapRadius || 21) * 1.95);
  const cx = mapCenter ? mapCenter.x : 0;
  const cz = mapCenter ? mapCenter.z : 0;
  const u = (wx - cx) / span + 0.5;
  const v = (wz - cz) / span + 0.5;
  return {
    x: u * size,
    y: v * size,
  };
}

export function minimapPixelToWorld(px, py, { mapCenter, mapRadius, size }) {
  const span = Math.max(1, (mapRadius || 21) * 1.95);
  const cx = mapCenter ? mapCenter.x : 0;
  const cz = mapCenter ? mapCenter.z : 0;
  const u = px / Math.max(1, size) - 0.5;
  const v = py / Math.max(1, size) - 0.5;
  return {
    x: cx + u * span,
    z: cz + v * span,
  };
}

/**
 * Interactive tactile minimap rendered over Barrio El Bosque's real road & park grids.
 * Tapping or clicking anywhere navigates the Scout smoothly to that spot.
 */
export function createTactileMinimapController({
  widgetEl,
  canvasEl,
  toggleBtnEl,
  getMapBounds,
  getNavData,
  getPlayerPos,
  getPlayerYaw,
  getWalkTarget,
  getRemotePlayers,
  getExplorationPoints,
  getActivePings,
  onTapWorld,
}) {
  if (!canvasEl) {
    return { bakeBaseMap() {}, update() {}, setVisible() {} };
  }

  const SIZE = 152;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvasEl.width = SIZE * dpr;
  canvasEl.height = SIZE * dpr;
  canvasEl.style.width = `${SIZE}px`;
  canvasEl.style.height = `${SIZE}px`;
  const ctx = canvasEl.getContext("2d");

  let baseCanvas = null;
  let collapsed = false;
  let lastDrawMs = 0;

  if (toggleBtnEl && widgetEl) {
    toggleBtnEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      collapsed = !collapsed;
      widgetEl.classList.toggle("collapsed", collapsed);
      toggleBtnEl.textContent = collapsed ? "🗺️ Mapa" : "✕";
      toggleBtnEl.title = collapsed ? "Mostrar minimapa táctil" : "Ocultar minimapa";
    });
  }

  function bakeBaseMap() {
    const navData = getNavData ? getNavData() : null;
    if (!navData || !navData.roadGrid) return;

    const off = document.createElement("canvas");
    off.width = SIZE;
    off.height = SIZE;
    const octx = off.getContext("2d");

    // Deep botanical dark background
    octx.fillStyle = "#102419";
    octx.fillRect(0, 0, SIZE, SIZE);

    const { mapCenter, mapSize, mapRadius } = getMapBounds();
    const res = NAV_RES;
    const imgData = octx.createImageData(SIZE, SIZE);
    const data = imgData.data;

    const minX = mapCenter.x - mapSize.x * 0.5;
    const minZ = mapCenter.z - mapSize.z * 0.5;

    for (let py = 0; py < SIZE; py++) {
      for (let px = 0; px < SIZE; px++) {
        const w = minimapPixelToWorld(px + 0.5, py + 0.5, { mapCenter, mapRadius, size: SIZE });
        const distFromCenter = Math.hypot(w.x - mapCenter.x, w.z - mapCenter.z);
        const idx4 = (py * SIZE + px) * 4;

        if (distFromCenter > mapRadius * 0.99) {
          data[idx4] = 10;
          data[idx4 + 1] = 24;
          data[idx4 + 2] = 17;
          data[idx4 + 3] = 255;
          continue;
        }

        const gx = Math.floor(((w.x - minX) / Math.max(0.001, mapSize.x)) * (res - 1));
        const gz = Math.floor(((w.z - minZ) / Math.max(0.001, mapSize.z)) * (res - 1));
        const clampedX = Math.max(0, Math.min(res - 1, gx));
        const clampedZ = Math.max(0, Math.min(res - 1, gz));
        const gIdx = clampedZ * res + clampedX;

        const isRoad = navData.roadGrid[gIdx] === 1;
        const isPark = navData.parkGrid && navData.parkGrid[gIdx] === 1;
        const isObs = navData.obstacleGrid && navData.obstacleGrid[gIdx] === 1;

        if (isRoad) {
          data[idx4] = 45;
          data[idx4 + 1] = 57;
          data[idx4 + 2] = 68;
          data[idx4 + 3] = 255;
        } else if (isPark) {
          data[idx4] = 34;
          data[idx4 + 2] = 56;
          data[idx4 + 1] = 122;
          data[idx4 + 3] = 255;
        } else if (isObs) {
          data[idx4] = 62;
          data[idx4 + 1] = 82;
          data[idx4 + 2] = 74;
          data[idx4 + 3] = 255;
        } else {
          data[idx4] = 24;
          data[idx4 + 1] = 62;
          data[idx4 + 2] = 43;
          data[idx4 + 3] = 255;
        }
      }
    }

    octx.putImageData(imgData, 0, 0);

    // Subtle map perimeter ring & compass N indicator
    octx.strokeStyle = "rgba(250, 204, 21, 0.35)";
    octx.lineWidth = 1.25;
    octx.beginPath();
    octx.arc(SIZE / 2, SIZE / 2, SIZE * 0.48, 0, Math.PI * 2);
    octx.stroke();

    baseCanvas = off;
  }

  function handlePointerTap(clientX, clientY) {
    if (collapsed || typeof onTapWorld !== "function") return;
    const rect = canvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = ((clientX - rect.left) / rect.width) * SIZE;
    const py = ((clientY - rect.top) / rect.height) * SIZE;
    const { mapCenter, mapRadius } = getMapBounds();
    const world = minimapPixelToWorld(px, py, { mapCenter, mapRadius, size: SIZE });
    onTapWorld(world.x, world.z);
  }

  canvasEl.addEventListener("pointerdown", (ev) => {
    ev.stopPropagation();
    handlePointerTap(ev.clientX, ev.clientY);
  });

  function update(elapsed) {
    if (collapsed || !ctx) return;
    const now = performance.now();
    if (now - lastDrawMs < 65) return; // ~15fps is super crisp and light on mobile
    lastDrawMs = now;

    const bounds = getMapBounds();
    if (!bounds || !bounds.mapRadius) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, SIZE, SIZE);

    if (baseCanvas) {
      ctx.drawImage(baseCanvas, 0, 0, SIZE, SIZE);
    } else {
      ctx.fillStyle = "#102419";
      ctx.fillRect(0, 0, SIZE, SIZE);
    }

    const toPx = (wx, wz) =>
      worldToMinimapPixel(wx, wz, {
        mapCenter: bounds.mapCenter,
        mapRadius: bounds.mapRadius,
        size: SIZE,
      });

    // Exploration points: Landmarks (diamonds) & Hidden Collectibles (warm pulsing dots)
    const exp = getExplorationPoints ? getExplorationPoints() : null;
    if (exp) {
      for (const c of exp.collectibles || []) {
        const pt = toPx(c.x, c.z);
        const pulse = 2.1 + Math.sin(elapsed * 4.5 + pt.x) * 0.65;
        ctx.fillStyle = "rgba(250, 204, 21, 0.92)";
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pulse, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const lm of exp.landmarks || []) {
        const pt = toPx(lm.x, lm.z);
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = lm.done ? "#facc15" : "#34d399";
        ctx.strokeStyle = "#052e16";
        ctx.lineWidth = 1;
        ctx.fillRect(-3.4, -3.4, 6.8, 6.8);
        ctx.strokeRect(-3.4, -3.4, 6.8, 6.8);
        ctx.restore();
      }
    }

    // Active live group alert pings (sonar rings)
    const pings = getActivePings ? getActivePings() : [];
    const nowMs = Date.now();
    for (const ping of pings) {
      const age = (nowMs - ping.ts) / 1000;
      if (age < 0 || age > 18) continue;
      const pt = toPx(ping.x, ping.z);
      const r = 4 + ((age * 16) % 16);
      const alpha = Math.max(0, 1 - (r - 4) / 16);
      ctx.strokeStyle = `rgba(249, 115, 22, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "#fb923c";
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Remote live teammates (cyan dots)
    const remotes = getRemotePlayers ? getRemotePlayers() : null;
    if (remotes && typeof remotes.forEach === "function") {
      remotes.forEach((rp) => {
        if (!rp || !rp.mesh) return;
        const pt = toPx(rp.mesh.position.x, rp.mesh.position.z);
        ctx.fillStyle = "#38bdf8";
        ctx.strokeStyle = "#082f49";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    }

    // Active walk destination crosshair
    const walkTarget = getWalkTarget ? getWalkTarget() : null;
    if (walkTarget) {
      const pt = toPx(walkTarget.x, walkTarget.z);
      ctx.strokeStyle = "#4ade80";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Local player directional arrow (golden chevron)
    const pPos = getPlayerPos ? getPlayerPos() : null;
    if (pPos) {
      const pt = toPx(pPos.x, pPos.z);
      const yaw = getPlayerYaw ? getPlayerYaw() : 0;
      ctx.save();
      ctx.translate(pt.x, pt.y);
      // In world: forward +Z is south (+Y on minimap), yaw rotates around Y so heading vector is (sin(yaw), cos(yaw))
      ctx.rotate(-yaw);
      ctx.fillStyle = "#facc15";
      ctx.strokeStyle = "#1c1917";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(0, 6.2);
      ctx.lineTo(-4.4, -4.4);
      ctx.lineTo(0, -2.0);
      ctx.lineTo(4.4, -4.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Subtle North tag at top center
    ctx.fillStyle = "rgba(254, 243, 199, 0.85)";
    ctx.font = "bold 9px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("N", SIZE / 2, 11);

    ctx.restore();
  }

  function setVisible(visible) {
    if (widgetEl) widgetEl.classList.toggle("hidden", !visible);
  }

  return {
    bakeBaseMap,
    update,
    setVisible,
  };
}
