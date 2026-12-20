import { NAV_RES } from "../config/constants.js";

/**
 * Local radar visible radius in world units (configurable ~10–14 units).
 */
export const RADAR_LOCAL_RADIUS = 12;

/**
 * Pure coordinate transforms between world (wx, wz) and global minimap canvas pixels (px, py).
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
 * Pure coordinate transform from world (wx, wz) to player-centered, camera-aligned
 * local radar canvas pixels with optional circular magnetic edge clamping.
 *
 * Camera convention (matching inputController.js):
 *   camFwd   = (-sin(cameraYaw), -cos(cameraYaw)) -> Radar UP (-Y)
 *   camRight = ( cos(cameraYaw), -sin(cameraYaw)) -> Radar RIGHT (+X)
 */
export function worldToRadarPixel(
  wx,
  wz,
  { playerPos, cameraYaw = 0, radarRadius = RADAR_LOCAL_RADIUS, size = 152, clampRadius = null }
) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const px = playerPos ? playerPos.x : 0;
  const pz = playerPos ? playerPos.z : 0;

  const dx = wx - px;
  const dz = wz - pz;

  const cosA = Math.cos(cameraYaw);
  const sinA = Math.sin(cameraYaw);
  const rx = dx * cosA - dz * sinA;
  const ry = dx * sinA + dz * cosA;

  const scale = (size * 0.5) / Math.max(1, radarRadius);
  const ox = rx * scale;
  const oy = ry * scale;
  const dist = Math.hypot(ox, oy);
  const angle = Math.atan2(oy, ox);
  const maxR = clampRadius != null ? clampRadius : size * 0.5 - 7;

  if (dist > maxR && dist > 1e-6) {
    const factor = maxR / dist;
    return {
      x: cx + ox * factor,
      y: cy + oy * factor,
      clamped: true,
      angle,
      dist,
    };
  }

  return {
    x: cx + ox,
    y: cy + oy,
    clamped: false,
    angle,
    dist,
  };
}

/**
 * Interactive GTA-style local radar + full-map modal over Barrio El Bosque's real road & park grids.
 * Tapping the circular radar opens the full Barrio El Bosque map modal where clicking navigates the Scout.
 */
export function createTactileMinimapController({
  widgetEl,
  canvasEl,
  toggleBtnEl,
  fullMapModalEl,
  fullMapCanvasEl,
  fullMapCloseBtnEl,
  getMapBounds,
  getNavData,
  getPlayerPos,
  getPlayerYaw,
  getCameraYaw,
  getWalkTarget,
  getRemotePlayers,
  getExplorationPoints,
  getActivePings,
  getActiveMission,
  onTapWorld,
  radarRadius = RADAR_LOCAL_RADIUS,
  rotateWithCamera = true,
}) {
  if (!canvasEl) {
    return {
      bakeBaseMap() {},
      update() {},
      setVisible() {},
      openFullMap() {},
      closeFullMap() {},
      isFullMapOpen() {
        return false;
      },
      setRotateWithCamera() {},
    };
  }

  const SIZE = 152;
  const FULL_MAP_SIZE = 380;
  const BASE_MAP_SIZE = 384;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvasEl.width = SIZE * dpr;
  canvasEl.height = SIZE * dpr;
  canvasEl.style.width = `${SIZE}px`;
  canvasEl.style.height = `${SIZE}px`;
  const ctx = canvasEl.getContext("2d");

  let fullCtx = null;
  if (fullMapCanvasEl) {
    fullMapCanvasEl.width = FULL_MAP_SIZE * dpr;
    fullMapCanvasEl.height = FULL_MAP_SIZE * dpr;
    fullCtx = fullMapCanvasEl.getContext("2d");
  }

  let baseCanvas = null;
  let collapsed = false;
  let fullMapOpen = false;
  let rotateSync = Boolean(rotateWithCamera);
  let lastDrawMs = 0;
  let lastElapsed = 0;

  if (toggleBtnEl && widgetEl) {
    toggleBtnEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      collapsed = !collapsed;
      widgetEl.classList.toggle("collapsed", collapsed);
      toggleBtnEl.textContent = collapsed ? "🗺️ Mapa" : "✕";
      toggleBtnEl.title = collapsed ? "Mostrar radar local" : "Ocultar radar";
    });
  }

  function bakeBaseMap() {
    const navData = getNavData ? getNavData() : null;
    if (!navData || !navData.roadGrid) return;

    const off = document.createElement("canvas");
    off.width = BASE_MAP_SIZE;
    off.height = BASE_MAP_SIZE;
    const octx = off.getContext("2d");

    // Deep botanical dark background
    octx.fillStyle = "#102419";
    octx.fillRect(0, 0, BASE_MAP_SIZE, BASE_MAP_SIZE);

    const { mapCenter, mapSize, mapRadius } = getMapBounds();
    const res = NAV_RES;
    const imgData = octx.createImageData(BASE_MAP_SIZE, BASE_MAP_SIZE);
    const data = imgData.data;

    const minX = mapCenter.x - mapSize.x * 0.5;
    const minZ = mapCenter.z - mapSize.z * 0.5;

    for (let py = 0; py < BASE_MAP_SIZE; py++) {
      for (let px = 0; px < BASE_MAP_SIZE; px++) {
        const w = minimapPixelToWorld(px + 0.5, py + 0.5, {
          mapCenter,
          mapRadius,
          size: BASE_MAP_SIZE,
        });
        const distFromCenter = Math.hypot(w.x - mapCenter.x, w.z - mapCenter.z);
        const idx4 = (py * BASE_MAP_SIZE + px) * 4;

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
          data[idx4] = 52;
          data[idx4 + 1] = 66;
          data[idx4 + 2] = 78;
          data[idx4 + 3] = 255;
        } else if (isPark) {
          data[idx4] = 34;
          data[idx4 + 1] = 122;
          data[idx4 + 2] = 56;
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

    // Subtle map perimeter ring
    octx.strokeStyle = "rgba(250, 204, 21, 0.32)";
    octx.lineWidth = 2.2;
    octx.beginPath();
    octx.arc(BASE_MAP_SIZE / 2, BASE_MAP_SIZE / 2, BASE_MAP_SIZE * 0.485, 0, Math.PI * 2);
    octx.stroke();

    baseCanvas = off;
  }

  function collectSnapshot() {
    return {
      pPos: getPlayerPos ? getPlayerPos() : null,
      playerYaw: getPlayerYaw ? getPlayerYaw() : 0,
      cameraYaw: getCameraYaw ? getCameraYaw() : 0,
      exp: getExplorationPoints ? getExplorationPoints() : null,
      pings: getActivePings ? getActivePings() : [],
      remotes: getRemotePlayers ? getRemotePlayers() : null,
      walkTarget: getWalkTarget ? getWalkTarget() : null,
      activeMission: getActiveMission ? getActiveMission() : null,
    };
  }

  /**
   * Shared overlay renderer used by both the circular local radar and the full-map modal.
   */
  function renderMapOverlays(
    targetCtx,
    { size, elapsed, projectPoint, isRadar, radarYaw, snapshot }
  ) {
    const { pPos, playerYaw, exp, pings, remotes, walkTarget, activeMission } = snapshot;
    const s = isRadar ? 1 : 1.35;

    // 1. Hidden collectibles (warm pulsing golden dots; edge-clamped on radar)
    if (exp && exp.collectibles) {
      for (const c of exp.collectibles) {
        const pt = projectPoint(c.x, c.z);
        const pulseBase = pt.clamped ? 1.85 : 2.3 * s;
        const pulse = pulseBase + Math.sin(elapsed * 4.5 + c.x * 1.7) * (pt.clamped ? 0.45 : 0.65);
        targetCtx.fillStyle = pt.clamped
          ? "rgba(250, 204, 21, 0.82)"
          : "rgba(250, 204, 21, 0.94)";
        targetCtx.beginPath();
        targetCtx.arc(pt.x, pt.y, pulse, 0, Math.PI * 2);
        targetCtx.fill();
        if (pt.clamped) {
          targetCtx.strokeStyle = "rgba(28, 25, 23, 0.85)";
          targetCtx.lineWidth = 0.9;
          targetCtx.stroke();
        }
      }
    }

    // 2. Main landmarks (diamonds; edge-clamped on radar)
    if (exp && exp.landmarks) {
      for (const lm of exp.landmarks) {
        const pt = projectPoint(lm.x, lm.z);
        const half = pt.clamped ? 2.8 : 3.4 * s;
        targetCtx.save();
        targetCtx.translate(pt.x, pt.y);
        targetCtx.rotate(Math.PI / 4);
        targetCtx.globalAlpha = pt.clamped ? (lm.done ? 0.72 : 0.94) : 1;
        targetCtx.fillStyle = lm.done ? "#facc15" : "#34d399";
        targetCtx.strokeStyle = "#052e16";
        targetCtx.lineWidth = 1.1;
        targetCtx.fillRect(-half, -half, half * 2, half * 2);
        targetCtx.strokeRect(-half, -half, half * 2, half * 2);
        targetCtx.restore();
      }
    }

    // 3. Active live group alert pings (sonar rings; edge-clamped on radar)
    const nowMs = Date.now();
    for (const ping of pings) {
      const age = (nowMs - ping.ts) / 1000;
      if (age < 0 || age > 18) continue;
      const pt = projectPoint(ping.x, ping.z);
      const r = (pt.clamped ? 3.5 : 4 * s) + ((age * 16) % (pt.clamped ? 9 : 16 * s));
      const maxSpan = pt.clamped ? 9 : 16 * s;
      const alpha = Math.max(0, 1 - (r - (pt.clamped ? 3.5 : 4 * s)) / maxSpan);
      targetCtx.strokeStyle = `rgba(249, 115, 22, ${alpha.toFixed(2)})`;
      targetCtx.lineWidth = 1.8;
      targetCtx.beginPath();
      targetCtx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      targetCtx.stroke();

      targetCtx.fillStyle = "#fb923c";
      targetCtx.beginPath();
      targetCtx.arc(pt.x, pt.y, pt.clamped ? 2.8 : 3.2 * s, 0, Math.PI * 2);
      targetCtx.fill();
    }

    // 4. Remote live teammates (cyan dots; edge-clamped on radar)
    if (remotes && typeof remotes.forEach === "function") {
      remotes.forEach((rp) => {
        if (!rp || !rp.mesh) return;
        const pt = projectPoint(rp.mesh.position.x, rp.mesh.position.z);
        targetCtx.fillStyle = "#38bdf8";
        targetCtx.strokeStyle = "#082f49";
        targetCtx.lineWidth = 1.2;
        targetCtx.beginPath();
        targetCtx.arc(pt.x, pt.y, pt.clamped ? 2.9 : 3.5 * s, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.stroke();
      });
    }

    // 5. Active walk destination crosshair
    if (walkTarget) {
      const pt = projectPoint(walkTarget.x, walkTarget.z);
      targetCtx.strokeStyle = "#4ade80";
      targetCtx.lineWidth = 1.6;
      targetCtx.beginPath();
      targetCtx.arc(pt.x, pt.y, pt.clamped ? 3.4 : 4.4 * s, 0, Math.PI * 2);
      targetCtx.stroke();
      if (!pt.clamped) {
        targetCtx.fillStyle = "rgba(74, 222, 128, 0.3)";
        targetCtx.fill();
      }
    }

    // 6. Active Mission waypoint (prominently highlighted & magnetically clamped to rim)
    if (activeMission && Number.isFinite(activeMission.x) && Number.isFinite(activeMission.z)) {
      const pt = projectPoint(activeMission.x, activeMission.z);
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.2);

      // Pulsing outer halo
      targetCtx.save();
      targetCtx.strokeStyle = `rgba(251, 146, 60, ${(0.45 + pulse * 0.5).toFixed(2)})`;
      targetCtx.lineWidth = 1.8;
      targetCtx.beginPath();
      targetCtx.arc(pt.x, pt.y, (pt.clamped ? 5.6 : 6.2 * s) + pulse * 2.2, 0, Math.PI * 2);
      targetCtx.stroke();

      if (pt.clamped) {
        // Directional magnetic rim pointer aimed toward off-radar active mission
        targetCtx.translate(pt.x, pt.y);
        targetCtx.rotate(pt.angle);
        targetCtx.fillStyle = "#f97316";
        targetCtx.strokeStyle = "#fef08a";
        targetCtx.lineWidth = 1.25;
        targetCtx.beginPath();
        targetCtx.moveTo(5.8, 0);
        targetCtx.lineTo(-3.6, -4.2);
        targetCtx.lineTo(-1.8, 0);
        targetCtx.lineTo(-3.6, 4.2);
        targetCtx.closePath();
        targetCtx.fill();
        targetCtx.stroke();
      } else {
        // On-map glowing mission beacon
        targetCtx.fillStyle = "#f97316";
        targetCtx.strokeStyle = "#fef08a";
        targetCtx.lineWidth = 1.5;
        targetCtx.beginPath();
        targetCtx.arc(pt.x, pt.y, 4.2 * s, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.stroke();

        targetCtx.fillStyle = "#fef9c3";
        targetCtx.beginPath();
        targetCtx.arc(pt.x, pt.y, 1.7 * s, 0, Math.PI * 2);
        targetCtx.fill();
      }
      targetCtx.restore();
    }

    // 7. Local player directional arrow (golden chevron)
    if (pPos) {
      const pt = isRadar ? { x: size * 0.5, y: size * 0.5 } : projectPoint(pPos.x, pPos.z);
      targetCtx.save();
      targetCtx.translate(pt.x, pt.y);
      // In world: forward +Z is south (+Y on north-up map), heading vector is (sin(yaw), cos(yaw))
      // With radar rotated by radarYaw, chevron rotation is radarYaw - playerYaw.
      targetCtx.rotate((isRadar ? radarYaw : 0) - playerYaw);
      const chevronScale = isRadar ? 1.05 : 1.25;
      targetCtx.scale(chevronScale, chevronScale);
      targetCtx.fillStyle = "#facc15";
      targetCtx.strokeStyle = "#1c1917";
      targetCtx.lineWidth = 1.3;
      targetCtx.beginPath();
      targetCtx.moveTo(0, 6.4);
      targetCtx.lineTo(-4.5, -4.5);
      targetCtx.lineTo(0, -2.0);
      targetCtx.lineTo(4.5, -4.5);
      targetCtx.closePath();
      targetCtx.fill();
      targetCtx.stroke();
      targetCtx.restore();
    }
  }

  function drawLocalRadar(elapsed, bounds, snapshot) {
    if (!ctx) return;
    const cx = SIZE * 0.5;
    const cy = SIZE * 0.5;
    const pPos = snapshot.pPos || bounds.mapCenter || { x: 0, z: 0 };
    const radarYaw = rotateSync ? snapshot.cameraYaw : 0;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, SIZE, SIZE);

    // Circular radar mask
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, SIZE * 0.5, 0, Math.PI * 2);
    ctx.clip();

    // Base fill for areas beyond map perimeter
    ctx.fillStyle = "#0b1d14";
    ctx.fillRect(0, 0, SIZE, SIZE);

    // Draw zoomed, player-centered, camera-rotated base terrain map
    if (baseCanvas) {
      const span = Math.max(1, (bounds.mapRadius || 21) * 1.95);
      const basePxPerUnit = BASE_MAP_SIZE / span;
      const radarPxPerUnit = (SIZE * 0.5) / Math.max(1, radarRadius);
      const imgScale = radarPxPerUnit / basePxPerUnit;
      const pBase = worldToMinimapPixel(pPos.x, pPos.z, {
        mapCenter: bounds.mapCenter,
        mapRadius: bounds.mapRadius,
        size: BASE_MAP_SIZE,
      });

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(radarYaw);
      ctx.scale(imgScale, imgScale);
      ctx.drawImage(baseCanvas, -pBase.x, -pBase.y, BASE_MAP_SIZE, BASE_MAP_SIZE);
      ctx.restore();
    }

    // Subtle GTA-style concentric range ring
    ctx.strokeStyle = "rgba(250, 204, 21, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, SIZE * 0.26, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle camera vision cone always centered on player
    // Points straight UP (-PI/2) when synced with camera; rotates with camera when north-up.
    const coneCenterAngle = -Math.PI / 2 + (radarYaw - snapshot.cameraYaw);
    const coneHalfAngle = 0.46; // ~26 deg half-FOV
    const coneRadius = SIZE * 0.42;
    const coneGrad = ctx.createRadialGradient(cx, cy, 3, cx, cy, coneRadius);
    coneGrad.addColorStop(0, "rgba(250, 204, 21, 0.24)");
    coneGrad.addColorStop(0.65, "rgba(250, 204, 21, 0.08)");
    coneGrad.addColorStop(1, "rgba(250, 204, 21, 0)");
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, coneRadius, coneCenterAngle - coneHalfAngle, coneCenterAngle + coneHalfAngle);
    ctx.closePath();
    ctx.fill();

    // Shared map overlays with magnetic edge clamping on the circular rim
    const clampRadius = SIZE * 0.5 - 8.5;
    renderMapOverlays(ctx, {
      size: SIZE,
      elapsed,
      isRadar: true,
      radarYaw,
      snapshot,
      projectPoint: (wx, wz) =>
        worldToRadarPixel(wx, wz, {
          playerPos: pPos,
          cameraYaw: radarYaw,
          radarRadius,
          size: SIZE,
          clampRadius,
        }),
    });

    // Subtle vignette around circular rim for polish & icon legibility
    const rimGrad = ctx.createRadialGradient(cx, cy, SIZE * 0.34, cx, cy, SIZE * 0.5);
    rimGrad.addColorStop(0, "rgba(0, 0, 0, 0)");
    rimGrad.addColorStop(1, "rgba(4, 14, 9, 0.42)");
    ctx.fillStyle = rimGrad;
    ctx.fillRect(0, 0, SIZE, SIZE);

    // Rotating North ("N") badge orbiting the inner radar border
    const nOrbit = SIZE * 0.5 - 10;
    const nx = cx + Math.sin(radarYaw) * nOrbit;
    const ny = cy - Math.cos(radarYaw) * nOrbit;

    ctx.fillStyle = "rgba(10, 26, 18, 0.92)";
    ctx.strokeStyle = "rgba(250, 204, 21, 0.78)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(nx, ny, 7.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#fef08a";
    ctx.font = "bold 9px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", nx, ny + 0.4);

    ctx.restore();
    ctx.restore();
  }

  function drawFullMap(elapsed, bounds, snapshot) {
    if (!fullCtx || !fullMapOpen) return;

    fullCtx.save();
    fullCtx.scale(dpr, dpr);
    fullCtx.clearRect(0, 0, FULL_MAP_SIZE, FULL_MAP_SIZE);

    if (baseCanvas) {
      fullCtx.drawImage(baseCanvas, 0, 0, FULL_MAP_SIZE, FULL_MAP_SIZE);
    } else {
      fullCtx.fillStyle = "#102419";
      fullCtx.fillRect(0, 0, FULL_MAP_SIZE, FULL_MAP_SIZE);
    }

    renderMapOverlays(fullCtx, {
      size: FULL_MAP_SIZE,
      elapsed,
      isRadar: false,
      radarYaw: 0,
      snapshot,
      projectPoint: (wx, wz) => ({
        ...worldToMinimapPixel(wx, wz, {
          mapCenter: bounds.mapCenter,
          mapRadius: bounds.mapRadius,
          size: FULL_MAP_SIZE,
        }),
        clamped: false,
      }),
    });

    // Static North badge at top center of the full map
    const nx = FULL_MAP_SIZE * 0.5;
    const ny = 15;
    fullCtx.fillStyle = "rgba(10, 26, 18, 0.9)";
    fullCtx.strokeStyle = "rgba(250, 204, 21, 0.75)";
    fullCtx.lineWidth = 1.2;
    fullCtx.beginPath();
    fullCtx.arc(nx, ny, 9.5, 0, Math.PI * 2);
    fullCtx.fill();
    fullCtx.stroke();

    fullCtx.fillStyle = "#fef08a";
    fullCtx.font = "bold 11px sans-serif";
    fullCtx.textAlign = "center";
    fullCtx.textBaseline = "middle";
    fullCtx.fillText("N", nx, ny + 0.5);

    fullCtx.restore();
  }

  function openFullMap() {
    if (!fullMapModalEl) return;
    fullMapOpen = true;
    fullMapModalEl.classList.remove("hidden");
    const bounds = getMapBounds ? getMapBounds() : null;
    if (bounds && bounds.mapRadius) {
      drawFullMap(lastElapsed, bounds, collectSnapshot());
    }
  }

  function closeFullMap() {
    if (!fullMapModalEl) return;
    fullMapOpen = false;
    fullMapModalEl.classList.add("hidden");
  }

  function handleFullMapTap(clientX, clientY) {
    if (!fullMapCanvasEl || typeof onTapWorld !== "function") return;
    const rect = fullMapCanvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = ((clientX - rect.left) / rect.width) * FULL_MAP_SIZE;
    const py = ((clientY - rect.top) / rect.height) * FULL_MAP_SIZE;
    const bounds = getMapBounds();
    const world = minimapPixelToWorld(px, py, {
      mapCenter: bounds.mapCenter,
      mapRadius: bounds.mapRadius,
      size: FULL_MAP_SIZE,
    });
    onTapWorld(world.x, world.z);
    drawFullMap(lastElapsed, bounds, collectSnapshot());
  }

  // Clicking or tapping the circular radar opens the Full Map modal
  canvasEl.addEventListener("pointerdown", (ev) => {
    ev.stopPropagation();
    if (collapsed) return;
    if (fullMapModalEl) {
      openFullMap();
    } else if (typeof onTapWorld === "function") {
      // Fallback if modal element is absent
      const rect = canvasEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = ((ev.clientX - rect.left) / rect.width) * SIZE;
      const py = ((ev.clientY - rect.top) / rect.height) * SIZE;
      const { mapCenter, mapRadius } = getMapBounds();
      const world = minimapPixelToWorld(px, py, { mapCenter, mapRadius, size: SIZE });
      onTapWorld(world.x, world.z);
    }
  });

  if (fullMapCanvasEl) {
    fullMapCanvasEl.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation();
      handleFullMapTap(ev.clientX, ev.clientY);
    });
  }

  if (fullMapCloseBtnEl) {
    fullMapCloseBtnEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      closeFullMap();
    });
  }

  if (fullMapModalEl) {
    fullMapModalEl.addEventListener("click", (ev) => {
      if (ev.target === fullMapModalEl) {
        closeFullMap();
      }
    });
  }

  window.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && fullMapOpen) {
      ev.stopPropagation();
      closeFullMap();
    }
  });

  function update(elapsed) {
    lastElapsed = elapsed;
    if ((collapsed && !fullMapOpen) || !ctx) return;
    const now = performance.now();
    if (now - lastDrawMs < 65) return; // ~15fps is super crisp and light on mobile
    lastDrawMs = now;

    const bounds = getMapBounds();
    if (!bounds || !bounds.mapRadius) return;

    const snapshot = collectSnapshot();
    if (!collapsed) {
      drawLocalRadar(elapsed, bounds, snapshot);
    }
    if (fullMapOpen) {
      drawFullMap(elapsed, bounds, snapshot);
    }
  }

  function setVisible(visible) {
    if (widgetEl) widgetEl.classList.toggle("hidden", !visible);
    if (!visible && fullMapOpen) {
      closeFullMap();
    }
  }

  function setRotateWithCamera(enabled) {
    rotateSync = Boolean(enabled);
  }

  return {
    bakeBaseMap,
    update,
    setVisible,
    openFullMap,
    closeFullMap,
    isFullMapOpen: () => fullMapOpen,
    setRotateWithCamera,
  };
}
