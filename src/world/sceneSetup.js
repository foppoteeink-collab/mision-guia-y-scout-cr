import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { DEFAULT_GROUND_Y } from "../config/constants.js";

import { getTimeOfDayPreset, MOBILE_HEMI_MULTIPLIER } from "./lightingPresets.js";

// Closer default isometric camera zoom + rotatable azimuth (World -Z = True North!)
export const DEFAULT_AZIMUTH = Math.atan2(9.5, 11.0); // ~40.8 deg -> North = upper-right, East = lower-right, South = lower-left, West = upper-left
export const ISO_HORIZ_DIST = Math.hypot(9.5, 11.0);
export const ISO_HEIGHT = 11.5;

export const QUALITY_STORAGE_KEY = "escultismocraft_cr_quality_v1";
export const QUALITY_PROFILES = ["fast", "balanced", "high"];
export const GOVERNOR_DPR_STEPS_MOBILE = [1.5, 1.35, 1.15, 1.0];
export const GOVERNOR_DPR_STEPS_DESKTOP = [2.0, 1.5, 1.25, 1.0];
export const SHADOW_EXTENT_TIGHT = 8.5;
export const SHADOW_EXTENT_WIDE = 22.0;

export function getNextLowerPixelRatioStep(currentPixelRatio, isCoarsePointer = false) {
  const current = Number(currentPixelRatio) || 1.0;
  const steps = isCoarsePointer ? GOVERNOR_DPR_STEPS_MOBILE : GOVERNOR_DPR_STEPS_DESKTOP;
  for (let i = 0; i < steps.length; i++) {
    if (current - steps[i] >= 0.02) {
      return steps[i];
    }
  }
  return current - 1.0 >= 0.02 ? 1.0 : null;
}

function renderSyncSafe(renderer, scene, camera) {
  if (!renderer || !scene || !camera || typeof renderer.render !== "function") return;
  const gl = renderer.getContext?.();
  if (!gl || !gl.isContextLost?.()) {
    renderer.render(scene, camera);
  }
}

const _sunForward = new THREE.Vector3();
const _sunUpRef = new THREE.Vector3();
const _sunRight = new THREE.Vector3();
const _sunUp = new THREE.Vector3();
const _snappedTarget = new THREE.Vector3();

export function getDefaultQualityProfile({ isCoarsePointer = false, isSoftwareGl = false } = {}) {
  if (isSoftwareGl) return "fast";
  return isCoarsePointer ? "balanced" : "high";
}

export function loadSavedQualityProfile({ isCoarsePointer = false, isSoftwareGl = false } = {}) {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(QUALITY_STORAGE_KEY) : null;
    if (raw && QUALITY_PROFILES.includes(raw)) return raw;
  } catch {
    // ignore storage restrictions
  }
  return getDefaultQualityProfile({ isCoarsePointer, isSoftwareGl });
}

export function saveQualityProfile(profile) {
  if (!QUALITY_PROFILES.includes(profile)) return;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(QUALITY_STORAGE_KEY, profile);
    }
  } catch {
    // ignore storage restrictions
  }
}

export function resolveQualitySettings(
  profile,
  {
    isCoarsePointer = false,
    isSoftwareGl = false,
    maxTextureSize = 2048,
    devicePixelRatio = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
  } = {}
) {
  const safeProfile = QUALITY_PROFILES.includes(profile)
    ? profile
    : getDefaultQualityProfile({ isCoarsePointer, isSoftwareGl });
  const dpr = Math.max(1, Number(devicePixelRatio) || 1);
  const desktopShadowRes = Math.min(2048, maxTextureSize || 2048);
  const mobileShadowRes = Math.min(1024, maxTextureSize || 1024);

  if (isSoftwareGl) {
    return {
      profile: safeProfile,
      pixelRatio: 0.7,
      maxPixelRatio: 0.7,
      shadowsEnabled: false,
      shadowMapSize: mobileShadowRes,
    };
  }

  if (safeProfile === "fast") {
    return {
      profile: "fast",
      pixelRatio: Math.min(dpr, 1.0),
      maxPixelRatio: 1.0,
      shadowsEnabled: false,
      shadowMapSize: mobileShadowRes,
    };
  }

  if (safeProfile === "balanced") {
    const maxPixelRatio = isCoarsePointer ? 1.35 : 1.5;
    return {
      profile: "balanced",
      pixelRatio: Math.min(dpr, maxPixelRatio),
      maxPixelRatio,
      shadowsEnabled: true,
      shadowMapSize: isCoarsePointer ? mobileShadowRes : desktopShadowRes,
    };
  }

  // "high"
  const maxPixelRatio = isCoarsePointer ? 1.5 : 2.0;
  return {
    profile: "high",
    pixelRatio: Math.min(dpr, maxPixelRatio),
    maxPixelRatio,
    shadowsEnabled: true,
    shadowMapSize: isCoarsePointer ? mobileShadowRes : desktopShadowRes,
  };
}

/**
 * Gildrook-style camera-following shadow frustum with light-space texel snapping.
 * Keeps shadows crisp around `targetPos` without edge shimmer while walking/biking,
 * and smoothly widens in Satellite view or high-altitude angles to avoid shadow cutoffs.
 */
export function updateSunShadowFrustum({
  sunLight,
  targetPos,
  cameraPos = null,
  viewMode = "strategy",
  inMinigameArena = false,
  mapCenterPos = null,
  dt = 0.016,
} = {}) {
  if (!sunLight || !sunLight.castShadow || !sunLight.shadow?.camera) return;

  const presetPos = sunLight.userData?.presetSunPos || [29, 22, 16];
  _sunForward.set(presetPos[0], presetPos[1], presetPos[2]);
  const sunDist = Math.max(10, _sunForward.length());
  _sunForward.divideScalar(sunDist);

  const isWideView =
    viewMode === "satellite" ||
    inMinigameArena ||
    Boolean(cameraPos && cameraPos.y >= 14.5);
  const desiredExtent = isWideView ? SHADOW_EXTENT_WIDE : SHADOW_EXTENT_TIGHT;
  const curExtent =
    typeof sunLight.userData.shadowExtent === "number"
      ? sunLight.userData.shadowExtent
      : SHADOW_EXTENT_TIGHT;
  const nextExtent =
    Math.abs(desiredExtent - curExtent) < 0.04
      ? desiredExtent
      : THREE.MathUtils.lerp(curExtent, desiredExtent, 1 - Math.exp(-8.5 * Math.max(dt, 0.001)));

  if (Math.abs(nextExtent - curExtent) > 0.005) {
    sunLight.userData.shadowExtent = nextExtent;
    const sc = sunLight.shadow.camera;
    sc.left = -nextExtent;
    sc.right = nextExtent;
    sc.top = nextExtent;
    sc.bottom = -nextExtent;
    sc.updateProjectionMatrix();
  }

  const centerSource =
    viewMode === "satellite" && !inMinigameArena && mapCenterPos
      ? mapCenterPos
      : targetPos;
  if (!centerSource) return;

  // Orthonormal light-space basis for texel snapping
  if (Math.abs(_sunForward.y) > 0.98) {
    _sunUpRef.set(1, 0, 0);
  } else {
    _sunUpRef.set(0, 1, 0);
  }
  _sunRight.crossVectors(_sunUpRef, _sunForward).normalize();
  _sunUp.crossVectors(_sunForward, _sunRight).normalize();

  const shadowRes = sunLight.shadow.mapSize?.x || 1024;
  const texelSize = (2 * nextExtent) / Math.max(1, shadowRes);
  const u = centerSource.dot(_sunRight);
  const v = centerSource.dot(_sunUp);
  const w = centerSource.dot(_sunForward);
  const snappedU = Math.round(u / texelSize) * texelSize;
  const snappedV = Math.round(v / texelSize) * texelSize;

  _snappedTarget
    .set(0, 0, 0)
    .addScaledVector(_sunRight, snappedU)
    .addScaledVector(_sunUp, snappedV)
    .addScaledVector(_sunForward, w);

  sunLight.target.position.copy(_snappedTarget);
  sunLight.position.copy(_snappedTarget).addScaledVector(_sunForward, sunDist);
  sunLight.target.updateMatrixWorld();
  sunLight.updateMatrixWorld();
}

export function isCoarsePointerDevice() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  );
}

export function probeSoftwareWebGL() {
  try {
    const probeCanvas = document.createElement("canvas");
    const gl = probeCanvas.getContext("webgl2") || probeCanvas.getContext("webgl");
    if (!gl) return true;
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const gpuStr = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext?.();
    return /swiftshader|llvmpipe|softpipe|microsoft basic render|software/i.test(gpuStr);
  } catch {
    return false;
  }
}

export function detectSoftwareRenderer(renderer) {
  try {
    const gl = renderer?.getContext?.();
    if (!gl) return false;
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (!dbg) return false;
    const gpuStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "");
    return /swiftshader|llvmpipe|softpipe|microsoft basic render|software/i.test(gpuStr);
  } catch {
    return false;
  }
}

export function handleViewportResize(
  camera,
  renderer,
  width = window.innerWidth,
  height = window.innerHeight,
  scene = null
) {
  if (!camera || !renderer || height <= 0) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
  renderSyncSafe(renderer, scene, camera);
}

const SKY_DOME_VERTEX = `
  varying vec3 vSkyDir;
  void main() {
    vSkyDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_DOME_FRAGMENT = `
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunGlowColor;
  uniform vec3 uSunDir;
  uniform float uSunGlowStrength;
  varying vec3 vSkyDir;

  void main() {
    vec3 dir = normalize(vSkyDir);
    float up = clamp(dir.y, 0.0, 1.0);
    float down = clamp(-dir.y, 0.0, 1.0);

    vec3 sky = mix(uHorizonColor, uZenithColor, pow(up, 0.56));
    sky = mix(sky, uGroundColor, smoothstep(0.0, 0.32, down));

    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float horizonMask = smoothstep(-0.14, 0.22, dir.y);
    float wideHalo = pow(sunDot, 5.0) * 0.34;
    float tightGlow = pow(sunDot, 38.0) * 0.66;
    sky += uSunGlowColor * (wideHalo + tightGlow) * uSunGlowStrength * horizonMask;

    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createProceduralSkyDome(preset = getTimeOfDayPreset("day")) {
  const sunPos = preset.sunPosition || [29, 22, 16];
  const sunDir = new THREE.Vector3(sunPos[0], sunPos[1], sunPos[2]).normalize();
  const skyGeo = new THREE.SphereGeometry(220, 16, 12);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uZenithColor: { value: new THREE.Color(preset.skyZenithHex ?? 0x3b96e0) },
      uHorizonColor: { value: new THREE.Color(preset.skyHorizonHex ?? preset.fogHex ?? 0xbfe4f5) },
      uGroundColor: { value: new THREE.Color(preset.skyGroundHex ?? 0x7ca6b8) },
      uSunGlowColor: { value: new THREE.Color(preset.skySunGlowHex ?? 0xfff1c4) },
      uSunDir: { value: sunDir },
      uSunGlowStrength: { value: preset.skySunGlowStrength ?? 0.42 },
    },
    vertexShader: SKY_DOME_VERTEX,
    fragmentShader: SKY_DOME_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: true,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.name = "proceduralSkyDome";
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -10;
  skyDome.raycast = () => {};
  return skyDome;
}

export function updateSkyDomeFromPreset(target, preset) {
  if (!target || !preset) return;
  const skyDome = target.isMesh ? target : target.getObjectByName?.("proceduralSkyDome");
  const u = skyDome?.material?.uniforms;
  if (!u) return;
  u.uZenithColor.value.setHex(preset.skyZenithHex ?? preset.backgroundHex ?? 0x3b96e0);
  u.uHorizonColor.value.setHex(preset.skyHorizonHex ?? preset.fogHex ?? 0xbfe4f5);
  u.uGroundColor.value.setHex(preset.skyGroundHex ?? preset.hemiGroundHex ?? 0x7ca6b8);
  u.uSunGlowColor.value.setHex(preset.skySunGlowHex ?? preset.sunHex ?? 0xfff1c4);
  if (Array.isArray(preset.sunPosition) && preset.sunPosition.length === 3) {
    u.uSunDir.value.set(preset.sunPosition[0], preset.sunPosition[1], preset.sunPosition[2]).normalize();
  }
  u.uSunGlowStrength.value = preset.skySunGlowStrength ?? 0.42;
}

// --- THREE.JS SCENE SETUP (CINEMATIC DIORAMA PBR LIGHTING + STUDIO IBL) ---
export function createSceneSetup({
  canvasContainer = null,
  defaultGroundY = DEFAULT_GROUND_Y,
  compassDialEl = null,
  width = window.innerWidth,
  height = window.innerHeight,
} = {}) {
  const dayPreset = getTimeOfDayPreset("day");
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(dayPreset.backgroundHex);
  scene.fog = new THREE.FogExp2(dayPreset.fogHex, dayPreset.fogDensity);

  // Single lightweight procedural Sky Dome (1 draw call, BackSide, depthWrite: false)
  const skyDome = createProceduralSkyDome(dayPreset);
  scene.add(skyDome);

  const camera = new THREE.PerspectiveCamera(40, width / height, 0.08, 360);

  const cameraState = {
    zoom: 0.27,
    defaultAzimuth: DEFAULT_AZIMUTH,
    targetAzimuth: DEFAULT_AZIMUTH,
    currentAzimuth: DEFAULT_AZIMUTH,
    isoHorizDist: ISO_HORIZ_DIST,
    isoHeight: ISO_HEIGHT,
    target: new THREE.Vector3(-2.2, defaultGroundY, -1.2),
    compassDialEl,
    viewMode: "strategy", // "strategy" | "scout_cam"
    scoutPitch: -0.14,
  };

  const isCoarsePointer = isCoarsePointerDevice();
  const probeSoft = probeSoftwareWebGL();
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !probeSoft && !isCoarsePointer,
      powerPreference: probeSoft ? "default" : "high-performance",
    });
  } catch (primaryErr) {
    console.warn("[sceneSetup] Primary WebGLRenderer failed, retrying safe fallback:", primaryErr);
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: "default",
      });
    } catch (fallbackErr) {
      throw new Error(
        `WebGL no está disponible en este navegador o vista previa (${fallbackErr?.message || primaryErr?.message || "context error"}).`
      );
    }
  }
  const isSoftwareGl = probeSoft || detectSoftwareRenderer(renderer);
  const maxTex = renderer.capabilities?.maxTextureSize || 2048;
  const initialProfile = loadSavedQualityProfile({ isCoarsePointer, isSoftwareGl });
  const initialQuality = resolveQualitySettings(initialProfile, {
    isCoarsePointer,
    isSoftwareGl,
    maxTextureSize: maxTex,
    devicePixelRatio: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
  });

  renderer.setSize(width, height);
  renderer.setPixelRatio(initialQuality.pixelRatio);
  renderer.shadowMap.enabled = initialQuality.shadowsEnabled;
  renderer.shadowMap.type = isSoftwareGl
    ? THREE.BasicShadowMap
    : isCoarsePointer
      ? THREE.PCFShadowMap
      : THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = dayPreset.toneMappingExposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  renderer.domElement.addEventListener("webglcontextlost", (ev) => {
    ev.preventDefault();
  });

  // Baked RoomEnvironment PMREM so water, glass, brass & car bodies reflect crisply without washing matte roofs
  let envTarget = null;
  const gl = renderer.getContext?.();
  if (!isCoarsePointer && gl && !gl.isContextLost()) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const roomEnv = new RoomEnvironment();
      envTarget = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = dayPreset.environmentIntensity;
      roomEnv.dispose();
      pmrem.dispose();
    } catch (envErr) {
      console.warn("[sceneSetup] Skipping PMREM environment map:", envErr);
    }
  }

  if (canvasContainer) {
    canvasContainer.appendChild(renderer.domElement);
  }

  // High-contrast Key-to-Fill rig: warm sunlight vs cool sky / earthy ground bounce (single DirectionalLight)
  const useMobileShadowCompensation = isCoarsePointer && !initialQuality.shadowsEnabled;
  const hemiLight = new THREE.HemisphereLight(
    dayPreset.hemiSkyHex,
    dayPreset.hemiGroundHex,
    useMobileShadowCompensation
      ? dayPreset.hemiIntensity * MOBILE_HEMI_MULTIPLIER
      : dayPreset.hemiIntensity
  );
  scene.add(hemiLight);

  // Subtle cool shadow-floor lift on mobile (only active when shadows are OFF, preserving 3D volume & contrast)
  let ambientLight = null;
  if (isCoarsePointer) {
    ambientLight = new THREE.AmbientLight(dayPreset.hemiSkyHex, dayPreset.mobileAmbientIntensity);
    ambientLight.name = "mobileAmbientFill";
    ambientLight.visible = useMobileShadowCompensation;
    scene.add(ambientLight);
  }

  const sunLight = new THREE.DirectionalLight(dayPreset.sunHex, dayPreset.sunIntensity);
  sunLight.position.set(...dayPreset.sunPosition);
  sunLight.userData.presetSunPos = dayPreset.sunPosition;
  sunLight.userData.shadowExtent = SHADOW_EXTENT_TIGHT;
  sunLight.castShadow = initialQuality.shadowsEnabled;
  sunLight.shadow.mapSize.set(initialQuality.shadowMapSize, initialQuality.shadowMapSize);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 110;
  sunLight.shadow.camera.left = -SHADOW_EXTENT_TIGHT;
  sunLight.shadow.camera.right = SHADOW_EXTENT_TIGHT;
  sunLight.shadow.camera.top = SHADOW_EXTENT_TIGHT;
  sunLight.shadow.camera.bottom = -SHADOW_EXTENT_TIGHT;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.012;
  sunLight.shadow.radius = isCoarsePointer ? 1.5 : 2.2;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const qualityState = {
    profile: initialQuality.profile,
    pixelRatio: initialQuality.pixelRatio,
    maxPixelRatio: initialQuality.maxPixelRatio,
    shadowsEnabled: initialQuality.shadowsEnabled,
    shadowMapSize: initialQuality.shadowMapSize,
    isCoarsePointer,
    isSoftwareGl,
    governorAdjusted: false,
  };

  function markMaterialsForShadowChange() {
    scene.traverse((obj) => {
      if (!obj || !obj.material) return;
      if (Array.isArray(obj.material)) {
        for (let i = 0; i < obj.material.length; i++) {
          if (obj.material[i]) obj.material[i].needsUpdate = true;
        }
      } else {
        obj.material.needsUpdate = true;
      }
    });
  }

  function syncMobileShadowLighting(timeOfDayMode = "day") {
    const preset = getTimeOfDayPreset(timeOfDayMode);
    const compensate = isCoarsePointer && !qualityState.shadowsEnabled;
    hemiLight.intensity = compensate
      ? preset.hemiIntensity * MOBILE_HEMI_MULTIPLIER
      : preset.hemiIntensity;
    if (ambientLight) {
      ambientLight.color.setHex(preset.hemiSkyHex);
      ambientLight.intensity = preset.mobileAmbientIntensity;
      ambientLight.visible = compensate;
    }
  }

  function applyQualityRuntime({
    profile = qualityState.profile,
    pixelRatio = null,
    shadowsEnabled = null,
    timeOfDayMode = "day",
    persist = false,
    governorAdjusted = false,
  } = {}) {
    const resolved = resolveQualitySettings(profile, {
      isCoarsePointer,
      isSoftwareGl,
      maxTextureSize: maxTex,
      devicePixelRatio: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
    });
    const nextPixelRatio =
      typeof pixelRatio === "number"
        ? Math.max(isSoftwareGl ? 0.7 : 1.0, Math.min(resolved.maxPixelRatio, pixelRatio))
        : resolved.pixelRatio;
    const nextShadows =
      typeof shadowsEnabled === "boolean"
        ? shadowsEnabled && !isSoftwareGl
        : resolved.shadowsEnabled;
    const prevShadows = renderer.shadowMap.enabled;

    qualityState.profile = resolved.profile;
    qualityState.maxPixelRatio = resolved.maxPixelRatio;
    qualityState.pixelRatio = Number(nextPixelRatio.toFixed(2));
    qualityState.shadowsEnabled = nextShadows;
    qualityState.shadowMapSize = resolved.shadowMapSize;
    qualityState.governorAdjusted = Boolean(governorAdjusted);

    const prevPixelRatio = renderer.getPixelRatio();
    const shouldChangePixelRatio = Math.abs(qualityState.pixelRatio - prevPixelRatio) >= 0.02;
    if (shouldChangePixelRatio) {
      renderer.setPixelRatio(qualityState.pixelRatio);
    } else {
      qualityState.pixelRatio = Number(prevPixelRatio.toFixed(2));
    }

    if (
      sunLight.shadow.mapSize.x !== resolved.shadowMapSize ||
      sunLight.shadow.mapSize.y !== resolved.shadowMapSize
    ) {
      if (sunLight.shadow.map) {
        sunLight.shadow.map.dispose();
        sunLight.shadow.map = null;
      }
      sunLight.shadow.mapSize.set(resolved.shadowMapSize, resolved.shadowMapSize);
    }

    renderer.shadowMap.enabled = nextShadows;
    sunLight.castShadow = nextShadows;
    if (prevShadows !== nextShadows) {
      markMaterialsForShadowChange();
      renderer.shadowMap.needsUpdate = true;
    }

    syncMobileShadowLighting(timeOfDayMode);
    if (shouldChangePixelRatio) {
      renderSyncSafe(renderer, scene, camera);
    }
    if (persist) {
      saveQualityProfile(resolved.profile);
    }
    return { ...qualityState };
  }

  const resize = (nextWidth = window.innerWidth, nextHeight = window.innerHeight) => {
    handleViewportResize(camera, renderer, nextWidth, nextHeight, scene);
  };

  return {
    scene,
    camera,
    renderer,
    skyDome,
    hemiLight,
    ambientLight,
    sunLight,
    cameraState,
    camTarget: cameraState.target,
    isSoftwareGl,
    isCoarsePointer,
    qualityState,
    applyQualityRuntime,
    envTarget,
    resize,
  };
}
