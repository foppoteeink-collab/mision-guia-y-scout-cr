import * as THREE from "three";

// --- 3D VOLUMETRIC WHITE FOG OF WAR (PERMANENT PER GROUP) ---
export const FOG_RES = 256;

export const volumetricFogVertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const volumetricFogFragmentShader = `
  uniform sampler2D uFogMask;
  uniform float uTime;
  uniform vec2 uDrift;
  uniform float uOpacity;
  uniform float uNoiseScale;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.04 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    // Only alpha from persistent fog mask matters (compatible with any saved mask)
    float maskAlpha = texture2D(uFogMask, vUv).a;
    if (maskAlpha < 0.02) discard;

    // Circular soft edge around map perimeter
    float edgeDist = length(vUv - 0.5) * 2.0;
    float circleFade = 1.0 - smoothstep(0.86, 1.02, edgeDist);

    vec2 cloudUv = vUv * uNoiseScale + uDrift * uTime;
    float n1 = fbm(cloudUv);
    float n2 = fbm(cloudUv * 1.8 - uDrift * uTime * 0.6);
    float billow = smoothstep(0.22, 0.85, n1 * 0.65 + n2 * 0.35);

    // Sunlit cloud white with gentle cool mountain-mist shading
    vec3 shadowMist = vec3(0.84, 0.90, 0.96);
    vec3 sunlitWhite = vec3(0.99, 0.995, 1.0);
    vec3 col = mix(shadowMist, sunlitWhite, billow);

    float finalAlpha = maskAlpha * circleFade * uOpacity * (0.68 + 0.32 * billow);
    gl_FragColor = vec4(col, finalAlpha);
  }
`;

export function fogCellKeyLocal(x, z) {
  return `${Math.round(x * 2)},${Math.round(z * 2)}`;
}

export function createFogOfWarSystem({
  scene,
  state = null,
  getState = null,
  playerPos = null,
  getPlayerPos = null,
  getMapBounds = null,
  exploreDisplayEl = null,
  onExplorePercentChange = null,
  onSaveGroupState = null,
  onSendFogReveals = null,
  getGroupNumber = null,
  clientId = null,
  onOfflineSyncNeeded = null,
} = {}) {
  const fogCanvas = document.createElement("canvas");
  fogCanvas.width = FOG_RES;
  fogCanvas.height = FOG_RES;
  const fogCtx = fogCanvas.getContext("2d", { willReadFrequently: true });

  let fogTexture = null;
  let fogLoaded = true;
  let fogVisible = true;
  let inBattleFogMode = false;

  const fogLayerMeshes = [];
  const fogLayerMaterials = [];
  let cloudPuffMesh = null;
  const cloudPuffs = [];
  const dummyObj = new THREE.Object3D();

  let appliedFogCells = new Set();
  let pendingFogReveals = [];
  let fogSyncTimer = null;
  let lastRevealPos = null;
  let lastFogSaveTime = 0;

  let storedBounds = {
    terrainBounds: null,
    mapCenter: new THREE.Vector3(),
    mapSize: new THREE.Vector3(),
    mapRadius: 21,
  };

  function resolveBounds() {
    if (typeof getMapBounds === "function") {
      const b = getMapBounds();
      if (b) return b;
    }
    return storedBounds;
  }

  function resolveState() {
    return typeof getState === "function" ? getState() : state;
  }

  function resolvePlayerPos() {
    return typeof getPlayerPos === "function" ? getPlayerPos() : playerPos;
  }

  function resetFogCanvas() {
    fogCtx.globalCompositeOperation = "source-over";
    fogCtx.clearRect(0, 0, FOG_RES, FOG_RES);
    fogCtx.fillStyle = "rgba(255, 255, 255, 1.0)";
    fogCtx.fillRect(0, 0, FOG_RES, FOG_RES);
    if (fogTexture) fogTexture.needsUpdate = true;
  }

  function worldToFogPixel(worldX, worldZ) {
    const { mapCenter, mapSize } = resolveBounds();
    if (!mapSize || !(mapSize.x > 0) || !(mapSize.z > 0)) {
      return { px: 0, py: 0 };
    }
    const u = (worldX - (mapCenter.x - mapSize.x * 0.575)) / (mapSize.x * 1.15);
    const v = (worldZ - (mapCenter.z - mapSize.z * 0.575)) / (mapSize.z * 1.15);
    if (!Number.isFinite(u) || !Number.isFinite(v)) {
      return { px: 0, py: 0 };
    }
    return {
      px: THREE.MathUtils.clamp(Math.floor(u * FOG_RES), 0, FOG_RES - 1),
      py: THREE.MathUtils.clamp(Math.floor(v * FOG_RES), 0, FOG_RES - 1),
    };
  }

  function initVolumetricCloudPuffs() {
    const { mapCenter, mapRadius } = resolveBounds();
    cloudPuffs.length = 0;
    const safeRadius = Number.isFinite(mapRadius) && mapRadius > 0.5 ? mapRadius : 21;
    const spacing = 1.25;
    const maxR = safeRadius * 1.02;

    for (let wx = mapCenter.x - maxR; wx <= mapCenter.x + maxR; wx += spacing) {
      for (let wz = mapCenter.z - maxR; wz <= mapCenter.z + maxR; wz += spacing) {
        const jx = wx + (Math.random() - 0.5) * spacing * 0.65;
        const jz = wz + (Math.random() - 0.5) * spacing * 0.65;
        if (Math.hypot(jx - mapCenter.x, jz - mapCenter.z) > maxR) continue;

        const baseScale = 0.55 + Math.random() * 0.38;
        cloudPuffs.push({
          x: jx,
          y: 1.54 + Math.random() * 0.34,
          z: jz,
          baseScale,
          currentScale: baseScale,
          targetScale: baseScale,
          rotY: Math.random() * Math.PI * 2,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    const puffGeom = new THREE.SphereGeometry(0.72, 10, 8);
    puffGeom.scale(1.18, 0.38, 1.12); // Smooth, soft 3D cumulus cloud pillows
    const puffMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe0f2fe,
      emissiveIntensity: 0.22,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });

    cloudPuffMesh = new THREE.InstancedMesh(puffGeom, puffMat, cloudPuffs.length);
    cloudPuffMesh.renderOrder = 6;
    if (scene) {
      scene.add(cloudPuffMesh);
    }
  }

  function syncCloudPuffsFromFogCanvas(instant = false) {
    if (!cloudPuffMesh || cloudPuffs.length === 0) return;
    const imgData = fogCtx.getImageData(0, 0, FOG_RES, FOG_RES).data;
    for (let i = 0; i < cloudPuffs.length; i++) {
      const p = cloudPuffs[i];
      const { px, py } = worldToFogPixel(p.x, p.z);
      const alpha = imgData[(py * FOG_RES + px) * 4 + 3];
      const fogFactor = THREE.MathUtils.clamp((alpha - 70) / 140, 0, 1);
      p.targetScale = p.baseScale * fogFactor;
      if (instant) p.currentScale = p.targetScale;
    }
  }

  function paintFogReveal(worldX, worldZ, radiusPx = 20) {
    const { terrainBounds, mapCenter, mapSize } = resolveBounds();
    if (!terrainBounds || !mapSize || !(mapSize.x > 0) || !(mapSize.z > 0)) return;
    if (!Number.isFinite(worldX) || !Number.isFinite(worldZ) || !Number.isFinite(radiusPx) || radiusPx <= 0) {
      return;
    }
    const u = (worldX - (mapCenter.x - mapSize.x * 0.575)) / (mapSize.x * 1.15);
    const v = (worldZ - (mapCenter.z - mapSize.z * 0.575)) / (mapSize.z * 1.15);
    const px = u * FOG_RES;
    const py = v * FOG_RES;
    if (!Number.isFinite(px) || !Number.isFinite(py)) return;

    fogCtx.save();
    fogCtx.globalCompositeOperation = "destination-out";
    const grad = fogCtx.createRadialGradient(px, py, radiusPx * 0.4, px, py, radiusPx);
    grad.addColorStop(0, "rgba(0,0,0,1)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    fogCtx.fillStyle = grad;
    fogCtx.beginPath();
    fogCtx.arc(px, py, radiusPx, 0, Math.PI * 2);
    fogCtx.fill();
    fogCtx.restore();

    if (fogTexture) fogTexture.needsUpdate = true;

    // Quickly clear nearby 3D cloud puffs with generous sightline clearance
    const clearWorldRadius = (radiusPx / FOG_RES) * mapSize.x * 1.15 * 1.12;
    for (let i = 0; i < cloudPuffs.length; i++) {
      const p = cloudPuffs[i];
      if (p.targetScale <= 0.001) continue;
      const d = Math.hypot(p.x - worldX, p.z - worldZ);
      if (d < clearWorldRadius) {
        p.targetScale = 0;
      }
    }
  }

  function updateExplorePercentage() {
    try {
      const imgData = fogCtx.getImageData(0, 0, FOG_RES, FOG_RES).data;
      let cleared = 0;
      const total = FOG_RES * FOG_RES;
      for (let i = 3; i < imgData.length; i += 16) {
        if (imgData[i] < 120) cleared++;
      }
      const pct = Math.min(100, Math.max(1, Math.round((cleared / (total / 4)) * 100)));
      const text = `${pct}%`;
      if (exploreDisplayEl) exploreDisplayEl.textContent = text;
      if (typeof onExplorePercentChange === "function") onExplorePercentChange(text, pct);
    } catch {
      if (exploreDisplayEl) exploreDisplayEl.textContent = "—";
      if (typeof onExplorePercentChange === "function") onExplorePercentChange("—", null);
    }
  }

  function applyFogReveals(reveals, syncCloudsNow = false) {
    const { terrainBounds } = resolveBounds();
    if (!terrainBounds || inBattleFogMode || !Array.isArray(reveals) || reveals.length === 0) return;
    let changed = false;
    for (let i = 0; i < reveals.length; i++) {
      const pt = reveals[i];
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const x = Number(pt[0]);
      const z = Number(pt[1]);
      const r = Number(pt[2]) || 20;
      if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
      const key = fogCellKeyLocal(x, z);
      if (!appliedFogCells.has(key)) {
        appliedFogCells.add(key);
        paintFogReveal(x, z, r);
        changed = true;
      }
    }
    if (changed) {
      if (syncCloudsNow) syncCloudPuffsFromFogCanvas(true);
      updateExplorePercentage();
    }
  }

  function loadFogFromDataUrl(dataUrl, onDone = null) {
    fogLoaded = false;
    const img = new Image();
    img.onload = () => {
      fogCtx.globalCompositeOperation = "source-over";
      fogCtx.clearRect(0, 0, FOG_RES, FOG_RES);
      fogCtx.drawImage(img, 0, 0, FOG_RES, FOG_RES);
      fogLoaded = true;
      const activeState = resolveState();
      if (activeState && Array.isArray(activeState.fogReveals) && activeState.fogReveals.length > 0) {
        applyFogReveals(activeState.fogReveals, true);
      }
      const pos = resolvePlayerPos();
      if (pos) {
        paintFogReveal(pos.x, pos.z, 20);
      }
      if (fogTexture) fogTexture.needsUpdate = true;
      syncCloudPuffsFromFogCanvas(true);
      updateExplorePercentage();
      if (onDone) onDone();
    };
    img.src = dataUrl;
  }

  function flushPendingFogReveals() {
    if (fogSyncTimer) {
      clearTimeout(fogSyncTimer);
      fogSyncTimer = null;
    }
    if (pendingFogReveals.length === 0) return;
    const batch = pendingFogReveals.splice(0, pendingFogReveals.length);
    if (typeof onSendFogReveals === "function") {
      Promise.resolve(onSendFogReveals(batch)).catch(() => {
        if (typeof onOfflineSyncNeeded === "function") onOfflineSyncNeeded();
      });
      return;
    }
    fetch("/api/group/fog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        group: typeof getGroupNumber === "function" ? getGroupNumber() : undefined,
        clientId,
        reveals: batch,
      }),
    }).catch(() => {
      if (typeof onOfflineSyncNeeded === "function") onOfflineSyncNeeded();
    });
  }

  function queueFogRevealForServer(worldX, worldZ, radiusPx = 20, immediate = false) {
    const x = Math.round(worldX * 100) / 100;
    const z = Math.round(worldZ * 100) / 100;
    const key = fogCellKeyLocal(x, z);
    const activeState = resolveState();
    if (activeState) {
      activeState.fogReveals = Array.isArray(activeState.fogReveals) ? activeState.fogReveals : [];
    }
    if (!appliedFogCells.has(key)) {
      appliedFogCells.add(key);
      const entry = [x, z, radiusPx];
      if (activeState && activeState.fogReveals.length < 6000) {
        activeState.fogReveals.push(entry);
      }
      pendingFogReveals.push(entry);
    }
    if (immediate) {
      flushPendingFogReveals();
    } else if (!fogSyncTimer && pendingFogReveals.length > 0) {
      fogSyncTimer = setTimeout(flushPendingFogReveals, 700);
    }
  }

  function revealAtWorldPos(worldX, worldZ, forceSave = false) {
    if (!fogLoaded) return;
    if (inBattleFogMode) {
      // In battle mode (Robando la Caza), reveal ONLY the battle fog circle without overwriting saved group exploration!
      paintFogReveal(worldX, worldZ, 13);
      return;
    }
    paintFogReveal(worldX, worldZ, 20);
    const dist = lastRevealPos
      ? Math.hypot(lastRevealPos.x - worldX, lastRevealPos.z - worldZ)
      : 999;
    const now = performance.now();
    if (forceSave || (dist > 0.55 && now - lastFogSaveTime > 350)) {
      lastRevealPos = { x: worldX, z: worldZ };
      lastFogSaveTime = now;
      queueFogRevealForServer(worldX, worldZ, 20, forceSave);
      const activeState = resolveState();
      if (activeState) {
        activeState.fogDataUrl = fogCanvas.toDataURL("image/png");
      }
      if (typeof onSaveGroupState === "function") onSaveGroupState();
      updateExplorePercentage();
    }
  }

  function reloadGroupFogVisuals() {
    const { terrainBounds } = resolveBounds();
    if (!terrainBounds || inBattleFogMode) return;
    appliedFogCells.clear();
    resetFogCanvas();
    const activeState = resolveState();
    if (activeState && activeState.fogDataUrl) {
      loadFogFromDataUrl(activeState.fogDataUrl);
    } else {
      fogLoaded = true;
      if (activeState && Array.isArray(activeState.fogReveals) && activeState.fogReveals.length > 0) {
        applyFogReveals(activeState.fogReveals, true);
      }
      const pos = resolvePlayerPos();
      if (pos) {
        revealAtWorldPos(pos.x, pos.z, true);
      }
      syncCloudPuffsFromFogCanvas(true);
      updateExplorePercentage();
    }
  }

  function initFogOfWar(bounds = null) {
    if (bounds) {
      storedBounds = {
        terrainBounds: bounds.terrainBounds ?? storedBounds.terrainBounds,
        mapCenter: bounds.mapCenter || storedBounds.mapCenter,
        mapSize: bounds.mapSize || storedBounds.mapSize,
        mapRadius: typeof bounds.mapRadius === "number" ? bounds.mapRadius : storedBounds.mapRadius,
      };
    }

    const { terrainBounds, mapCenter, mapSize } = resolveBounds();
    if (!terrainBounds || !mapSize || !(mapSize.x > 0) || !(mapSize.z > 0)) return;

    fogTexture = new THREE.CanvasTexture(fogCanvas);
    fogTexture.minFilter = THREE.LinearFilter;
    fogTexture.magFilter = THREE.LinearFilter;
    resetFogCanvas();

    // 1) Three stacked parallax white volumetric mist layers hugging rooftops/treetops
    const planeW = mapSize.x * 1.15;
    const planeD = mapSize.z * 1.15;
    const layerConfigs = [
      { y: 1.42, opacity: 0.72, scale: 9.0, drift: new THREE.Vector2(0.014, 0.008) },
      { y: 1.66, opacity: 0.56, scale: 6.5, drift: new THREE.Vector2(-0.011, 0.012) },
      { y: 1.90, opacity: 0.40, scale: 4.5, drift: new THREE.Vector2(0.009, -0.010) },
    ];

    layerConfigs.forEach((cfg, idx) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uFogMask: { value: fogTexture },
          uTime: { value: 0 },
          uDrift: { value: cfg.drift },
          uOpacity: { value: cfg.opacity },
          uNoiseScale: { value: cfg.scale },
        },
        vertexShader: volumetricFogVertexShader,
        fragmentShader: volumetricFogFragmentShader,
        transparent: true,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeD), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(mapCenter.x, cfg.y, mapCenter.z);
      mesh.renderOrder = 2 + idx;
      if (scene) {
        scene.add(mesh);
      }
      fogLayerMeshes.push(mesh);
      fogLayerMaterials.push(mat);
    });

    // 2) Instanced 3D white cumulus cloud puffs across the circular map
    initVolumetricCloudPuffs();

    reloadGroupFogVisuals();
  }

  function updateFogVisuals(dt, elapsed) {
    // Update 3D white volumetric mist shaders
    for (let i = 0; i < fogLayerMaterials.length; i++) {
      fogLayerMaterials[i].uniforms.uTime.value = elapsed;
    }

    // Update 3D instanced cloud puffs (smooth dissolve as map is explored)
    if (cloudPuffMesh && cloudPuffs.length > 0) {
      for (let i = 0; i < cloudPuffs.length; i++) {
        const p = cloudPuffs[i];
        p.currentScale = THREE.MathUtils.lerp(p.currentScale, p.targetScale, Math.min(1, dt * 4.5));
        if (p.currentScale < 0.01) {
          dummyObj.scale.set(0, 0, 0);
          dummyObj.position.set(p.x, -50, p.z);
        } else {
          const driftX = Math.sin(elapsed * 0.25 + p.phase) * 0.14;
          const driftY = Math.cos(elapsed * 0.45 + p.phase) * 0.06;
          dummyObj.position.set(p.x + driftX, p.y + driftY, p.z);
          dummyObj.rotation.set(0, p.rotY + elapsed * 0.04, 0);
          dummyObj.scale.setScalar(p.currentScale);
        }
        dummyObj.updateMatrix();
        cloudPuffMesh.setMatrixAt(i, dummyObj.matrix);
      }
      cloudPuffMesh.instanceMatrix.needsUpdate = true;
    }
  }

  function setFogVisible(visible) {
    fogVisible = Boolean(visible);
    fogLayerMeshes.forEach((m) => {
      m.visible = fogVisible;
    });
    if (cloudPuffMesh) cloudPuffMesh.visible = fogVisible;
    return fogVisible;
  }

  function toggleFogVisible() {
    return setFogVisible(!fogVisible);
  }

  function enterBattleFog(sx, sz) {
    inBattleFogMode = true;
    setFogVisible(true);
    resetFogCanvas();
    paintFogReveal(sx, sz, 13); // ONLY the starting circle around player is revealed!
    syncCloudPuffsFromFogCanvas(true);
  }

  function revealBattleFog(wx, wz) {
    if (inBattleFogMode) paintFogReveal(wx, wz, 13);
  }

  function exitBattleFog() {
    inBattleFogMode = false;
    reloadGroupFogVisuals();
  }

  function isFogVisible() {
    return fogVisible;
  }

  function isInBattleFogMode() {
    return inBattleFogMode;
  }

  function isFogLoaded() {
    return fogLoaded;
  }

  function getFogState() {
    return {
      fogCanvas,
      fogCtx,
      fogTexture,
      fogLayerMeshes,
      fogLayerMaterials,
      cloudPuffMesh,
      cloudPuffs,
      fogLoaded,
      fogVisible,
      inBattleFogMode,
    };
  }

  return {
    initFogOfWar,
    initVolumetricCloudPuffs,
    worldToFogPixel,
    syncCloudPuffsFromFogCanvas,
    loadFogFromDataUrl,
    fogCellKeyLocal,
    applyFogReveals,
    reloadGroupFogVisuals,
    flushPendingFogReveals,
    queueFogRevealForServer,
    resetFogCanvas,
    paintFogReveal,
    revealAtWorldPos,
    updateExplorePercentage,
    updateFogVisuals,
    setFogVisible,
    toggleFogVisible,
    enterBattleFog,
    revealBattleFog,
    exitBattleFog,
    isFogVisible,
    isInBattleFogMode,
    isFogLoaded,
    getFogState,
  };
}
