import * as THREE from "three";
import { DEFAULT_GROUND_Y } from "../config/constants.js";

// Closer default isometric camera zoom + rotatable azimuth (World -Z = True North!)
export const DEFAULT_AZIMUTH = Math.atan2(9.5, 11.0); // ~40.8 deg -> North = upper-right, East = lower-right, South = lower-left, West = upper-left
export const ISO_HORIZ_DIST = Math.hypot(9.5, 11.0);
export const ISO_HEIGHT = 11.5;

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

// --- THREE.JS SCENE SETUP (CRISP COSTA RICAN DAYLIGHT + ISOMETRIC AOE CAMERA) ---
export function createSceneSetup({
  canvasContainer = null,
  defaultGroundY = DEFAULT_GROUND_Y,
  compassDialEl = null,
  width = window.innerWidth,
  height = window.innerHeight,
} = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xcbe5f6);
  scene.fog = new THREE.FogExp2(0xd9ebf7, 0.0058);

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
  };

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  if (canvasContainer) {
    canvasContainer.appendChild(renderer.domElement);
  }

  // Daylight lighting
  const hemiLight = new THREE.HemisphereLight(0xf0f9ff, 0x3b593f, 1.05);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff6e0, 1.65);
  sunLight.position.set(22, 38, 18);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 110;
  const shadowExtent = 28;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  const resize = (nextWidth = window.innerWidth, nextHeight = window.innerHeight) => {
    handleViewportResize(camera, renderer, nextWidth, nextHeight);
  };

  return {
    scene,
    camera,
    renderer,
    hemiLight,
    sunLight,
    cameraState,
    camTarget: cameraState.target,
    resize,
  };
}
