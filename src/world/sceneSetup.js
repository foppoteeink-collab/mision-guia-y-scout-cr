import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { DEFAULT_GROUND_Y } from "../config/constants.js";

import { getTimeOfDayPreset, MOBILE_HEMI_MULTIPLIER } from "./lightingPresets.js";

// Closer default isometric camera zoom + rotatable azimuth (World -Z = True North!)
export const DEFAULT_AZIMUTH = Math.atan2(9.5, 11.0); // ~40.8 deg -> North = upper-right, East = lower-right, South = lower-left, West = upper-left
export const ISO_HORIZ_DIST = Math.hypot(9.5, 11.0);
export const ISO_HEIGHT = 11.5;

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
  height = window.innerHeight
) {
  if (!camera || !renderer || height <= 0) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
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
  renderer.setSize(width, height);
  const maxPixelRatio = isCoarsePointer ? 1.0 : 2;
  renderer.setPixelRatio(
    isSoftwareGl ? 0.7 : Math.min(window.devicePixelRatio || 1, maxPixelRatio)
  );
  renderer.shadowMap.enabled = !isCoarsePointer;
  renderer.shadowMap.type = isSoftwareGl ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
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
  const hemiLight = new THREE.HemisphereLight(
    dayPreset.hemiSkyHex,
    dayPreset.hemiGroundHex,
    isCoarsePointer ? dayPreset.hemiIntensity * MOBILE_HEMI_MULTIPLIER : dayPreset.hemiIntensity
  );
  scene.add(hemiLight);

  // Subtle cool shadow-floor lift on mobile (replaces flat 0.22 wash while preserving 3D volume)
  let ambientLight = null;
  if (isCoarsePointer) {
    ambientLight = new THREE.AmbientLight(dayPreset.hemiSkyHex, dayPreset.mobileAmbientIntensity);
    ambientLight.name = "mobileAmbientFill";
    scene.add(ambientLight);
  }

  const sunLight = new THREE.DirectionalLight(dayPreset.sunHex, dayPreset.sunIntensity);
  sunLight.position.set(...dayPreset.sunPosition);
  sunLight.castShadow = !isCoarsePointer;
  const maxTex = renderer.capabilities?.maxTextureSize || 2048;
  const shadowRes = isSoftwareGl ? 1024 : Math.min(2048, maxTex);
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 110;
  const shadowExtent = 22;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.012;
  sunLight.shadow.radius = 2.2;
  scene.add(sunLight);

  const resize = (nextWidth = window.innerWidth, nextHeight = window.innerHeight) => {
    handleViewportResize(camera, renderer, nextWidth, nextHeight);
  };

  return {
    scene,
    camera,
    renderer,
    hemiLight,
    ambientLight,
    sunLight,
    cameraState,
    camTarget: cameraState.target,
    isSoftwareGl,
    envTarget,
    resize,
  };
}
