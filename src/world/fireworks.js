import * as THREE from "three";
import { getSoftSparkTexture } from "./proceduralTextures.js";

// =========================================================================
// RCT3-INSPIRED SCOUT FIREWORKS SYSTEM (Zero-GC Points Pool + Pure Spec)
// =========================================================================

export const FIREWORK_PALETTES = [
  0xfacc15, // Scout gold
  0x22c55e, // Costa Rica emerald
  0x38bdf8, // Valle Central sky blue
  0xfb7185, // Coral hibiscus
  0xc084fc, // Jacaranda purple
  0xf97316, // Campfire amber
];

/**
 * Pure deterministic starburst trajectory generator (testable under node:test).
 * Produces `count` outward velocity vectors and tinted RGB colors on a sphere.
 */
export function createFireworkBurstSpec(origin = { x: 0, y: 2.8, z: 0 }, paletteHex = 0xfacc15, seed = 1, count = 48) {
  let s = (Math.floor(seed) || 1) >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const baseR = ((paletteHex >> 16) & 255) / 255;
  const baseG = ((paletteHex >> 8) & 255) / 255;
  const baseB = (paletteHex & 255) / 255;

  const specs = [];
  for (let i = 0; i < count; i++) {
    // Fibonacci-ish jittered spherical distribution for even RCT3 starburst shell
    const u = (i + 0.5) / count;
    const phi = Math.acos(1 - 2 * u) + (rand() - 0.5) * 0.14;
    const theta = Math.PI * (1 + Math.sqrt(5)) * i + (rand() - 0.5) * 0.2;
    const speed = 1.05 + rand() * 0.65;
    const isCoreSpark = i % 5 === 0;

    specs.push({
      x: origin.x,
      y: origin.y,
      z: origin.z,
      vx: Math.sin(phi) * Math.cos(theta) * speed,
      vy: Math.cos(phi) * speed * 0.92 + 0.35,
      vz: Math.sin(phi) * Math.sin(theta) * speed,
      r: isCoreSpark ? Math.min(1, baseR + 0.45) : baseR,
      g: isCoreSpark ? Math.min(1, baseG + 0.45) : baseG,
      b: isCoreSpark ? Math.min(1, baseB + 0.45) : baseB,
      lifetime: 1.15 + rand() * 0.55,
    });
  }
  return specs;
}

export function createScoutFireworksSystem({ scene } = {}) {
  const MAX_PARTICLES = 360;
  const positions = new Float32Array(MAX_PARTICLES * 3);
  const velocities = new Float32Array(MAX_PARTICLES * 3);
  const colors = new Float32Array(MAX_PARTICLES * 3);
  const baseColors = new Float32Array(MAX_PARTICLES * 3);
  const ages = new Float32Array(MAX_PARTICLES);
  const lifetimes = new Float32Array(MAX_PARTICLES);

  for (let i = 0; i < MAX_PARTICLES; i++) {
    positions[i * 3 + 1] = -999;
    lifetimes[i] = 0;
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", posAttr);
  geometry.setAttribute("color", colAttr);

  const material = new THREE.PointsMaterial({
    size: 0.22,
    map: getSoftSparkTexture(),
    vertexColors: true,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 6;
  if (scene) scene.add(points);

  const flashLight = new THREE.PointLight(0xfff3c4, 0, 14, 1.4);
  flashLight.position.set(-2.95, 3.2, -2.1);
  flashLight.visible = false;
  if (scene) scene.add(flashLight);

  let writeCursor = 0;
  let burstCounter = 1;
  let nightShowEnabled = false;
  let nextNightLaunchAt = 1.2;
  const queuedLaunches = [];

  function spawnBurstAt(wx, wy, wz, paletteHex) {
    burstCounter += 1;
    const specs = createFireworkBurstSpec({ x: wx, y: wy, z: wz }, paletteHex, burstCounter * 7919, 48);
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const idx = writeCursor;
      writeCursor = (writeCursor + 1) % MAX_PARTICLES;
      const idx3 = idx * 3;
      positions[idx3] = sp.x;
      positions[idx3 + 1] = sp.y;
      positions[idx3 + 2] = sp.z;
      velocities[idx3] = sp.vx;
      velocities[idx3 + 1] = sp.vy;
      velocities[idx3 + 2] = sp.vz;
      baseColors[idx3] = sp.r;
      baseColors[idx3 + 1] = sp.g;
      baseColors[idx3 + 2] = sp.b;
      colors[idx3] = sp.r;
      colors[idx3 + 1] = sp.g;
      colors[idx3 + 2] = sp.b;
      ages[idx] = 0;
      lifetimes[idx] = sp.lifetime;
    }
    flashLight.position.set(wx, wy, wz);
    flashLight.color.setHex(paletteHex);
    flashLight.intensity = 2.8;
    flashLight.visible = true;
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  function launchBurst(wx = -2.95, wz = -2.15, paletteHex = null) {
    const chosen = paletteHex ?? FIREWORK_PALETTES[burstCounter % FIREWORK_PALETTES.length];
    const wy = 2.75 + ((burstCounter * 17) % 10) * 0.08;
    spawnBurstAt(wx, wy, wz, chosen);
  }

  function launchCelebrationSalvo(cx = -2.95, cz = -2.15, count = 4) {
    for (let i = 0; i < count; i++) {
      const ang = (i / Math.max(1, count)) * Math.PI * 2 + burstCounter * 0.4;
      const rad = 0.75 + (i % 2) * 0.65;
      queuedLaunches.push({
        delay: i * 0.28,
        wx: cx + Math.cos(ang) * rad,
        wz: cz + Math.sin(ang) * rad,
        hex: FIREWORK_PALETTES[(burstCounter + i) % FIREWORK_PALETTES.length],
      });
    }
  }

  function setNightShowEnabled(flag) {
    nightShowEnabled = Boolean(flag);
    if (nightShowEnabled) {
      nextNightLaunchAt = 0.8;
    }
  }

  function update(dt) {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);

    if (nightShowEnabled) {
      nextNightLaunchAt -= safeDt;
      if (nextNightLaunchAt <= 0) {
        const ang = (burstCounter * 2.39996) % (Math.PI * 2);
        launchBurst(-2.95 + Math.cos(ang) * 1.15, -2.15 + Math.sin(ang) * 1.15);
        nextNightLaunchAt = 3.8;
      }
    }

    for (let q = queuedLaunches.length - 1; q >= 0; q--) {
      queuedLaunches[q].delay -= safeDt;
      if (queuedLaunches[q].delay <= 0) {
        const item = queuedLaunches.splice(q, 1)[0];
        launchBurst(item.wx, item.wz, item.hex);
      }
    }

    if (flashLight.intensity > 0.01) {
      flashLight.intensity *= Math.exp(-6.5 * safeDt);
      flashLight.visible = flashLight.intensity > 0.001;
    } else if (flashLight.intensity !== 0 || flashLight.visible) {
      flashLight.intensity = 0;
      flashLight.visible = false;
    }

    let dirty = false;
    const drag = Math.exp(-1.7 * safeDt);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const life = lifetimes[i];
      if (life <= 0) continue;
      ages[i] += safeDt;
      if (ages[i] >= life) {
        lifetimes[i] = 0;
        positions[i * 3 + 1] = -999;
        colors[i * 3] = 0;
        colors[i * 3 + 1] = 0;
        colors[i * 3 + 2] = 0;
        dirty = true;
        continue;
      }

      const idx3 = i * 3;
      velocities[idx3] *= drag;
      velocities[idx3 + 1] = (velocities[idx3 + 1] - 1.55 * safeDt) * drag;
      velocities[idx3 + 2] *= drag;

      positions[idx3] += velocities[idx3] * safeDt;
      positions[idx3 + 1] += velocities[idx3 + 1] * safeDt;
      positions[idx3 + 2] += velocities[idx3 + 2] * safeDt;

      const fade = Math.max(0, 1 - ages[i] / life);
      const glow = fade * fade;
      colors[idx3] = baseColors[idx3] * glow;
      colors[idx3 + 1] = baseColors[idx3 + 1] * glow;
      colors[idx3 + 2] = baseColors[idx3 + 2] * glow;
      dirty = true;
    }

    if (dirty) {
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }
  }

  return {
    points,
    launchBurst,
    launchCelebrationSalvo,
    setNightShowEnabled,
    update,
  };
}
