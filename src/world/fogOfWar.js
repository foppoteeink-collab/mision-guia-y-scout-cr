import * as THREE from "three";
import { isCoarsePointerDevice } from "./sceneSetup.js";

// --- 3D VOLUMETRIC MOUNTAIN-CLOUD FOG OF WAR (PUFFLESS & SMOOTH DISSIPATION) ---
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
  uniform float uEdgeExpand;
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
    // 9-tap soft spatial filter for wide cloud-feather edge dissipation
    float r = 0.011 + uEdgeExpand;
    float mCenter = texture2D(uFogMask, vUv).a;
    float mRing =
      texture2D(uFogMask, vUv + vec2(r, 0.0)).a +
      texture2D(uFogMask, vUv + vec2(-r, 0.0)).a +
      texture2D(uFogMask, vUv + vec2(0.0, r)).a +
      texture2D(uFogMask, vUv + vec2(0.0, -r)).a +
      texture2D(uFogMask, vUv + vec2(r * 0.72, r * 0.72)).a +
      texture2D(uFogMask, vUv + vec2(-r * 0.72, r * 0.72)).a +
      texture2D(uFogMask, vUv + vec2(r * 0.72, -r * 0.72)).a +
      texture2D(uFogMask, vUv + vec2(-r * 0.72, -r * 0.72)).a;
    float maskAlpha = mCenter * 0.36 + (mRing / 8.0) * 0.64;
    if (maskAlpha < 0.012) discard;

    // Circular soft edge around map perimeter
    float edgeDist = length(vUv - 0.5) * 2.0;
    float circleFade = 1.0 - smoothstep(0.84, 1.02, edgeDist);

    // Domain-warped dense mountain cloud billows
    vec2 cloudUv = vUv * uNoiseScale + uDrift * uTime;
    vec2 warp = vec2(fbm(cloudUv * 0.65), fbm(cloudUv * 0.65 + vec2(4.3, 1.9))) * 0.42;
    float n1 = fbm(cloudUv + warp);
    float n2 = fbm(cloudUv * 1.95 - uDrift * uTime * 0.65);
    float cloudDensity = n1 * 0.64 + n2 * 0.36;
    float billow = smoothstep(0.16, 0.86, cloudDensity);

    // Soft wispy dissipation along clearing borders instead of a sharp geometric ring
    float wispEdge = (cloudDensity - 0.5) * 0.28 * (1.0 - smoothstep(0.55, 0.95, maskAlpha));
    float softMask = smoothstep(0.02, 0.92, clamp(maskAlpha + wispEdge, 0.0, 1.0));

    // Sunlit mountain cloud tops over cool atmospheric mist depth
    vec3 shadowMist = vec3(0.82, 0.89, 0.95);
    vec3 sunlitWhite = vec3(0.99, 0.996, 1.0);
    vec3 col = mix(shadowMist, sunlitWhite, billow);

    float finalAlpha = softMask * circleFade * uOpacity * (0.74 + 0.26 * billow);
    gl_FragColor = vec4(col, clamp(finalAlpha, 0.0, 0.94));
  }
`;

export const volumetricFogFragmentShaderMobile = `
  uniform sampler2D uFogMask;
  uniform float uTime;
  uniform vec2 uDrift;
  uniform float uOpacity;
  uniform float uNoiseScale;
  uniform float uEdgeExpand;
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
    float a = 0.64;
    for (int i = 0; i < 2; i++) {
      v += a * noise(p);
      p = p * 2.04 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    // 5-tap soft spatial filter for mobile GPUs
    float r = 0.011 + uEdgeExpand;
    float mCenter = texture2D(uFogMask, vUv).a;
    float mRing =
      texture2D(uFogMask, vUv + vec2(r, 0.0)).a +
      texture2D(uFogMask, vUv + vec2(-r, 0.0)).a +
      texture2D(uFogMask, vUv + vec2(0.0, r)).a +
      texture2D(uFogMask, vUv + vec2(0.0, -r)).a;
    float maskAlpha = mCenter * 0.36 + (mRing / 4.0) * 0.64;
    if (maskAlpha < 0.012) discard;

    // Circular soft edge around map perimeter
    float edgeDist = length(vUv - 0.5) * 2.0;
    float circleFade = 1.0 - smoothstep(0.84, 1.02, edgeDist);

    // Lightweight 2-octave mountain cloud billows without double domain warp
    vec2 cloudUv = vUv * uNoiseScale + uDrift * uTime;
    float n1 = fbm(cloudUv);
    float n2 = fbm(cloudUv * 1.85 - uDrift * uTime * 0.65);
    float cloudDensity = n1 * 0.64 + n2 * 0.36;
    float billow = smoothstep(0.16, 0.86, cloudDensity);

    // Soft wispy dissipation along clearing borders
    float wispEdge = (cloudDensity - 0.5) * 0.28 * (1.0 - smoothstep(0.55, 0.95, maskAlpha));
    float softMask = smoothstep(0.02, 0.92, clamp(maskAlpha + wispEdge, 0.0, 1.0));

    // Sunlit mountain cloud tops over cool atmospheric mist depth
    vec3 shadowMist = vec3(0.82, 0.89, 0.95);
    vec3 sunlitWhite = vec3(0.99, 0.996, 1.0);
    vec3 col = mix(shadowMist, sunlitWhite, billow);

    float finalAlpha = softMask * circleFade * uOpacity * (0.74 + 0.26 * billow);
    gl_FragColor = vec4(col, clamp(finalAlpha, 0.0, 0.94));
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

  // Smoothed GPU display canvas so revealed cloud edges fade away progressively as the player moves
  const displayCanvas = document.createElement("canvas");
  displayCanvas.width = FOG_RES;
  displayCanvas.height = FOG_RES;
  const displayCtx = displayCanvas.getContext("2d", { willReadFrequently: true });
  const displayAlphaF = new Float32Array(FOG_RES * FOG_RES).fill(255);
  let targetDirty = false;
  let cachedTargetData = null;

  let fogTexture = null;
  let fogLoaded = true;
  let fogVisible = true;
  let inBattleFogMode = false;

  const fogLayerMeshes = [];
  const fogLayerMaterials = [];
  const cloudPuffMesh = null;
  const cloudPuffs = [];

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

  function syncDisplayImmediate() {
    try {
      const targetImg = fogCtx.getImageData(0, 0, FOG_RES, FOG_RES);
      const data = targetImg.data;
      for (let i = 0, p = 3; i < displayAlphaF.length; i++, p += 4) {
        displayAlphaF[i] = data[p];
      }
      displayCtx.putImageData(targetImg, 0, 0);
      cachedTargetData = null;
      targetDirty = false;
      if (fogTexture) fogTexture.needsUpdate = true;
    } catch {
      // Headless / test environment guard
    }
  }

  function resetFogCanvas() {
    fogCtx.globalCompositeOperation = "source-over";
    fogCtx.clearRect(0, 0, FOG_RES, FOG_RES);
    fogCtx.fillStyle = "rgba(255, 255, 255, 1.0)";
    fogCtx.fillRect(0, 0, FOG_RES, FOG_RES);
    syncDisplayImmediate();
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

  // Puffless volumetric fog: discrete sphere meshes intentionally omitted ("sin bolitas")
  function initVolumetricCloudPuffs() {
    cloudPuffs.length = 0;
  }

  function syncCloudPuffsFromFogCanvas(instant = false) {
    if (instant) syncDisplayImmediate();
  }

  function paintFogReveal(worldX, worldZ, radiusPx = 28) {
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

    // Wide multi-stop Gaussian dissipation brush so edges dissipate softly over a broad halo
    fogCtx.save();
    fogCtx.globalCompositeOperation = "destination-out";
    const grad = fogCtx.createRadialGradient(px, py, radiusPx * 0.14, px, py, radiusPx);
    grad.addColorStop(0.0, "rgba(0,0,0,1.0)");
    grad.addColorStop(0.42, "rgba(0,0,0,0.84)");
    grad.addColorStop(0.74, "rgba(0,0,0,0.34)");
    grad.addColorStop(1.0, "rgba(0,0,0,0.0)");
    fogCtx.fillStyle = grad;
    fogCtx.beginPath();
    fogCtx.arc(px, py, radiusPx, 0, Math.PI * 2);
    fogCtx.fill();
    fogCtx.restore();

    targetDirty = true;
    cachedTargetData = null;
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
      const r = Number(pt[2]) || 28;
      if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
      const key = fogCellKeyLocal(x, z);
      if (!appliedFogCells.has(key)) {
        appliedFogCells.add(key);
        paintFogReveal(x, z, r);
        changed = true;
      }
    }
    if (changed) {
      if (syncCloudsNow) syncDisplayImmediate();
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
        paintFogReveal(pos.x, pos.z, 28);
      }
      syncDisplayImmediate();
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

  function queueFogRevealForServer(worldX, worldZ, radiusPx = 28, immediate = false) {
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
      paintFogReveal(worldX, worldZ, 16);
      return;
    }
    paintFogReveal(worldX, worldZ, 28);
    if (forceSave) {
      syncDisplayImmediate();
    }
    const dist = lastRevealPos
      ? Math.hypot(lastRevealPos.x - worldX, lastRevealPos.z - worldZ)
      : 999;
    const now = performance.now();
    if (forceSave || (dist > 0.55 && now - lastFogSaveTime > 350)) {
      lastRevealPos = { x: worldX, z: worldZ };
      lastFogSaveTime = now;
      queueFogRevealForServer(worldX, worldZ, 28, forceSave);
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
      syncDisplayImmediate();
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

    fogTexture = new THREE.CanvasTexture(displayCanvas);
    fogTexture.minFilter = THREE.LinearFilter;
    fogTexture.magFilter = THREE.LinearFilter;
    resetFogCanvas();

    // Five dense parallax mountain-cloud mist layers on desktop; reduced to 2 lightweight layers on touch devices
    const isCoarsePointer = isCoarsePointerDevice();
    const planeW = mapSize.x * 1.15;
    const planeD = mapSize.z * 1.15;
    const layerConfigs = isCoarsePointer
      ? [
          { y: 1.36, opacity: 0.88, scale: 8.2, drift: new THREE.Vector2(0.010, 0.006), edgeExpand: 0.0 },
          { y: 1.84, opacity: 0.72, scale: 4.4, drift: new THREE.Vector2(-0.007, -0.008), edgeExpand: 0.010 },
        ]
      : [
          { y: 1.28, opacity: 0.78, scale: 9.8, drift: new THREE.Vector2(0.010, 0.006), edgeExpand: 0.0 },
          { y: 1.46, opacity: 0.72, scale: 7.2, drift: new THREE.Vector2(-0.009, 0.009), edgeExpand: 0.004 },
          { y: 1.64, opacity: 0.66, scale: 5.2, drift: new THREE.Vector2(0.007, -0.008), edgeExpand: 0.008 },
          { y: 1.84, opacity: 0.56, scale: 3.8, drift: new THREE.Vector2(-0.006, -0.007), edgeExpand: 0.012 },
          { y: 2.04, opacity: 0.42, scale: 2.7, drift: new THREE.Vector2(0.005, 0.005), edgeExpand: 0.016 },
        ];
    const fragmentShader = isCoarsePointer
      ? volumetricFogFragmentShaderMobile
      : volumetricFogFragmentShader;

    layerConfigs.forEach((cfg, idx) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uFogMask: { value: fogTexture },
          uTime: { value: 0 },
          uDrift: { value: cfg.drift },
          uOpacity: { value: cfg.opacity },
          uNoiseScale: { value: cfg.scale },
          uEdgeExpand: { value: cfg.edgeExpand },
        },
        vertexShader: volumetricFogVertexShader,
        fragmentShader,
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

    initVolumetricCloudPuffs();
    reloadGroupFogVisuals();
  }

  function updateFogVisuals(dt, elapsed) {
    for (let i = 0; i < fogLayerMaterials.length; i++) {
      fogLayerMaterials[i].uniforms.uTime.value = elapsed;
    }

    // Smooth temporal dissipation of fog mask as user walks
    if (targetDirty && fogTexture) {
      if (!cachedTargetData) {
        cachedTargetData = fogCtx.getImageData(0, 0, FOG_RES, FOG_RES);
      }
      const targetData = cachedTargetData.data;
      const dispImg = displayCtx.getImageData(0, 0, FOG_RES, FOG_RES);
      const dispData = dispImg.data;
      const rate = Math.min(1, Math.max(0.08, dt * 4.4));
      let maxDiff = 0;

      for (let i = 0, p = 0; i < displayAlphaF.length; i++, p += 4) {
        const tgt = targetData[p + 3];
        const cur = displayAlphaF[i];
        const diff = Math.abs(tgt - cur);
        if (diff > 0.35) {
          const next = cur + (tgt - cur) * rate;
          displayAlphaF[i] = next;
          dispData[p] = 255;
          dispData[p + 1] = 255;
          dispData[p + 2] = 255;
          dispData[p + 3] = Math.round(next);
          if (diff > maxDiff) maxDiff = diff;
        } else if (cur !== tgt) {
          displayAlphaF[i] = tgt;
          dispData[p] = 255;
          dispData[p + 1] = 255;
          dispData[p + 2] = 255;
          dispData[p + 3] = tgt;
        }
      }

      displayCtx.putImageData(dispImg, 0, 0);
      fogTexture.needsUpdate = true;
      if (maxDiff <= 0.5) {
        targetDirty = false;
        cachedTargetData = null;
      }
    }
  }

  function setFogVisible(visible) {
    fogVisible = Boolean(visible);
    fogLayerMeshes.forEach((m) => {
      m.visible = fogVisible;
    });
    return fogVisible;
  }

  function toggleFogVisible() {
    return setFogVisible(!fogVisible);
  }

  function enterBattleFog(sx, sz) {
    inBattleFogMode = true;
    setFogVisible(true);
    resetFogCanvas();
    paintFogReveal(sx, sz, 16); // ONLY the starting circle around player is revealed!
    syncDisplayImmediate();
  }

  function revealBattleFog(wx, wz) {
    if (inBattleFogMode) paintFogReveal(wx, wz, 16);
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
