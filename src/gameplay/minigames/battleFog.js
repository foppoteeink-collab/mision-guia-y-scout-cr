import * as THREE from "three";

// --- TACTICAL BATTLE FOG FOR "ROBANDO LA CAZA" (ISOLATED, PUFFLESS VOLUMETRIC CLOUD LAYERS) ---
export const BATTLE_FOG_RES = 128;
export const DEFAULT_REVEAL_RADIUS = 1.6;

const BATTLE_FOG_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BATTLE_FOG_FRAGMENT_SHADER_DESKTOP = `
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
    float r = 0.012 + uEdgeExpand;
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

    // Soft rectangular perimeter feather so the tactical cloud layer blends into the park
    float fadeX = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));
    float fadeY = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.86, 1.0, vUv.y));
    float borderFade = fadeX * fadeY;

    // Domain-warped puffless mountain cloud billows
    vec2 cloudUv = vUv * uNoiseScale + uDrift * uTime;
    vec2 warp = vec2(fbm(cloudUv * 0.65), fbm(cloudUv * 0.65 + vec2(4.3, 1.9))) * 0.38;
    float n1 = fbm(cloudUv + warp);
    float n2 = fbm(cloudUv * 1.95 - uDrift * uTime * 0.65);
    float cloudDensity = n1 * 0.64 + n2 * 0.36;
    float billow = smoothstep(0.18, 0.86, cloudDensity);

    float wispEdge = (cloudDensity - 0.5) * 0.26 * (1.0 - smoothstep(0.55, 0.95, maskAlpha));
    float softMask = smoothstep(0.04, 0.96, clamp(maskAlpha + wispEdge, 0.0, 1.0));

    vec3 shadowMist = vec3(0.76, 0.84, 0.91);
    vec3 sunlitWhite = vec3(0.95, 0.98, 1.0);
    vec3 col = mix(shadowMist, sunlitWhite, billow);

    float finalAlpha = softMask * borderFade * uOpacity * (0.74 + 0.26 * billow);
    gl_FragColor = vec4(col, clamp(finalAlpha, 0.0, 0.92));
  }
`;

const BATTLE_FOG_FRAGMENT_SHADER_MOBILE = `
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
    float r = 0.012 + uEdgeExpand;
    float mCenter = texture2D(uFogMask, vUv).a;
    float mRing =
      texture2D(uFogMask, vUv + vec2(r, 0.0)).a +
      texture2D(uFogMask, vUv + vec2(-r, 0.0)).a +
      texture2D(uFogMask, vUv + vec2(0.0, r)).a +
      texture2D(uFogMask, vUv + vec2(0.0, -r)).a;
    float maskAlpha = mCenter * 0.36 + (mRing / 4.0) * 0.64;
    if (maskAlpha < 0.012) discard;

    float fadeX = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));
    float fadeY = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.86, 1.0, vUv.y));
    float borderFade = fadeX * fadeY;

    vec2 cloudUv = vUv * uNoiseScale + uDrift * uTime;
    float n1 = fbm(cloudUv);
    float n2 = noise(cloudUv * 1.9 - uDrift * uTime * 0.6);
    float cloudDensity = n1 * 0.68 + n2 * 0.32;
    float billow = smoothstep(0.18, 0.86, cloudDensity);

    float wispEdge = (cloudDensity - 0.5) * 0.24 * (1.0 - smoothstep(0.55, 0.95, maskAlpha));
    float softMask = smoothstep(0.04, 0.96, clamp(maskAlpha + wispEdge, 0.0, 1.0));

    vec3 shadowMist = vec3(0.76, 0.84, 0.91);
    vec3 sunlitWhite = vec3(0.95, 0.98, 1.0);
    vec3 col = mix(shadowMist, sunlitWhite, billow);

    float finalAlpha = softMask * borderFade * uOpacity * (0.74 + 0.26 * billow);
    gl_FragColor = vec4(col, clamp(finalAlpha, 0.0, 0.92));
  }
`;

function detectCoarsePointer() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(pointer: coarse)").matches;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function createBattleFog({ resolution = BATTLE_FOG_RES } = {}) {
  const res = Math.max(16, Math.floor(resolution));

  let mountedScene = null;
  let fogGroup = null;
  let fogBounds = null;
  let maskData = null;
  let maskTexture = null;
  let layerMeshes = [];
  let layerMaterials = [];
  let elapsed = 0;

  function mount(scene, bounds) {
    if (!scene || !bounds) return false;

    // Ensure any previous mount is cleanly torn down first
    if (fogGroup || mountedScene) {
      dispose();
    }

    const minX = Number(bounds.minX);
    const maxX = Number(bounds.maxX);
    const minZ = Number(bounds.minZ);
    const maxZ = Number(bounds.maxZ);
    if (
      !Number.isFinite(minX) ||
      !Number.isFinite(maxX) ||
      !Number.isFinite(minZ) ||
      !Number.isFinite(maxZ) ||
      maxX <= minX ||
      maxZ <= minZ
    ) {
      return false;
    }

    const baseY = Number.isFinite(bounds.baseY) ? bounds.baseY : 0.06;
    const width = maxX - minX;
    const depth = maxZ - minZ;
    const centerX = (minX + maxX) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;

    fogBounds = { minX, maxX, minZ, maxZ, width, depth, centerX, centerZ, baseY };
    elapsed = 0;

    // Fully opaque initial mask (RGBA: 255, 255, 255, 255)
    maskData = new Uint8Array(res * res * 4);
    maskData.fill(255);

    maskTexture = new THREE.DataTexture(maskData, res, res, THREE.RGBAFormat);
    maskTexture.minFilter = THREE.LinearFilter;
    maskTexture.magFilter = THREE.LinearFilter;
    maskTexture.wrapS = THREE.ClampToEdgeWrapping;
    maskTexture.wrapT = THREE.ClampToEdgeWrapping;
    maskTexture.flipY = false;
    maskTexture.needsUpdate = true;

    const isMobile = detectCoarsePointer();
    const fragmentShader = isMobile
      ? BATTLE_FOG_FRAGMENT_SHADER_MOBILE
      : BATTLE_FOG_FRAGMENT_SHADER_DESKTOP;

    // 3 staggered low-altitude volumetric mist layers (ground, waist, mid-body) on desktop & mobile
    const layerConfigs = [
      {
        yOffset: 0.0,
        opacity: isMobile ? 0.58 : 0.62,
        scale: isMobile ? 5.2 : 5.8,
        drift: new THREE.Vector2(0.011, 0.006),
        edgeExpand: 0.0,
      },
      {
        yOffset: 0.20,
        opacity: isMobile ? 0.44 : 0.48,
        scale: isMobile ? 3.8 : 4.1,
        drift: new THREE.Vector2(-0.009, 0.009),
        edgeExpand: 0.008,
      },
      {
        yOffset: 0.44,
        opacity: isMobile ? 0.30 : 0.34,
        scale: isMobile ? 2.5 : 2.7,
        drift: new THREE.Vector2(0.007, -0.008),
        edgeExpand: 0.016,
      },
    ];

    fogGroup = new THREE.Group();
    fogGroup.name = "robando-la-caza-battle-fog";
    fogGroup.userData.isBattleFog = true;

    layerMeshes = [];
    layerMaterials = [];

    layerConfigs.forEach((cfg, idx) => {
      const geometry = new THREE.PlaneGeometry(width, depth);
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uFogMask: { value: maskTexture },
          uTime: { value: 0 },
          uDrift: { value: cfg.drift },
          uOpacity: { value: cfg.opacity },
          uNoiseScale: { value: cfg.scale },
          uEdgeExpand: { value: cfg.edgeExpand },
        },
        vertexShader: BATTLE_FOG_VERTEX_SHADER,
        fragmentShader,
        transparent: true,
        depthWrite: false,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(centerX, baseY + cfg.yOffset, centerZ);
      mesh.renderOrder = 2 + idx;

      fogGroup.add(mesh);
      layerMeshes.push(mesh);
      layerMaterials.push(material);
    });

    mountedScene = scene;
    mountedScene.add(fogGroup);
    return true;
  }

  function revealAt(worldX, worldZ, radius = DEFAULT_REVEAL_RADIUS) {
    if (!maskData || !maskTexture || !fogBounds) return false;
    if (!Number.isFinite(worldX) || !Number.isFinite(worldZ) || !Number.isFinite(radius) || radius <= 0) {
      return false;
    }

    const { minX, maxZ, width, depth } = fogBounds;
    const uCenter = (worldX - minX) / width;
    const vCenter = (maxZ - worldZ) / depth;

    const pxRadius = Math.ceil((radius / width) * res) + 1;
    const pyRadius = Math.ceil((radius / depth) * res) + 1;
    const cx = Math.round(uCenter * (res - 1));
    const cy = Math.round(vCenter * (res - 1));

    const x0 = Math.max(0, cx - pxRadius);
    const x1 = Math.min(res - 1, cx + pxRadius);
    const y0 = Math.max(0, cy - pyRadius);
    const y1 = Math.min(res - 1, cy + pyRadius);

    if (x0 > x1 || y0 > y1) return false;

    const invMaxIdx = 1 / (res - 1);
    let changed = false;

    for (let py = y0; py <= y1; py++) {
      const sampleZ = maxZ - py * invMaxIdx * depth;
      const dz = sampleZ - worldZ;
      const rowOffset = py * res;

      for (let px = x0; px <= x1; px++) {
        const sampleX = minX + px * invMaxIdx * width;
        const dx = sampleX - worldX;
        const dist = Math.hypot(dx, dz);
        if (dist >= radius) continue;

        const normDist = dist / radius;
        const targetAlpha = Math.round(smoothstep(0.38, 1.0, normDist) * 255);
        const alphaIdx = (rowOffset + px) * 4 + 3;

        if (targetAlpha < maskData[alphaIdx]) {
          maskData[alphaIdx] = targetAlpha;
          changed = true;
        }
      }
    }

    if (changed) {
      maskTexture.needsUpdate = true;
    }
    return changed;
  }

  function reset() {
    if (!maskData || !maskTexture) return false;
    maskData.fill(255);
    maskTexture.needsUpdate = true;
    return true;
  }

  function update(dt) {
    if (!fogGroup || layerMaterials.length === 0) return;
    if (!Number.isFinite(dt) || dt <= 0) return;

    elapsed += dt;
    for (let i = 0; i < layerMaterials.length; i++) {
      layerMaterials[i].uniforms.uTime.value = elapsed;
    }
  }

  function dispose() {
    if (fogGroup && mountedScene) {
      mountedScene.remove(fogGroup);
    }

    for (let i = 0; i < layerMeshes.length; i++) {
      const mesh = layerMeshes[i];
      if (fogGroup) fogGroup.remove(mesh);
      if (mesh.geometry && typeof mesh.geometry.dispose === "function") {
        mesh.geometry.dispose();
      }
      if (mesh.material && typeof mesh.material.dispose === "function") {
        mesh.material.dispose();
      }
    }

    if (maskTexture && typeof maskTexture.dispose === "function") {
      maskTexture.dispose();
    }

    layerMeshes = [];
    layerMaterials = [];
    maskTexture = null;
    maskData = null;
    fogGroup = null;
    mountedScene = null;
    fogBounds = null;
    elapsed = 0;
  }

  return {
    mount,
    revealAt,
    reset,
    update,
    dispose,
  };
}
