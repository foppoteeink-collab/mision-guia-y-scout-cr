import * as THREE from "three";
import {
  getAsphaltDetailMaps,
  getRoofCorrugatedMaps,
  getStuccoFacadeMaps,
} from "./proceduralTextures.js";

// =========================================================================
// ART DIRECTION — "Diorama Tico Profesional" (Hybrid A + B + D + 10% C)
// Single source of truth for palette + cached PBR materials + contact plinths.
// Rules: no pure white / pure black, matte stucco/roofs/wood, glass-only gloss,
// controlled saturation on commercial accents, singleton material caches.
// =========================================================================

export const MAX_ALBEDO_HEX = 0xded8ce; // Brightest allowed white
export const MIN_ALBEDO_HEX = 0x1c2128; // Darkest allowed black (slate, never #000000)

export const ROUGHNESS = Object.freeze({
  stucco: 0.92,
  wood: 0.90,
  roof: 0.92,
  road: 0.90,
  accent: 0.78, // painted signage, slightly satin (still matte-ish)
  glass: 0.20,
});

/**
 * Subtle per-surface roughness variation within the stylized matte band [0.88, 0.95].
 * Differentiates warm stucco, stone/concrete, corrugated zinc vs clay tile roofs,
 * and worn asphalt vs brushed sidewalks without losing diorama cohesion.
 */
export const SURFACE_ROUGHNESS = Object.freeze({
  walls: Object.freeze({
    cream: 0.93,
    sand: 0.93,
    ochre: 0.91,
    peach: 0.93,
    mint: 0.91,
    sky: 0.91,
    stone: 0.95,
    slate: 0.94,
  }),
  roofs: Object.freeze({
    terracotta: 0.94, // porous clay tile
    brick: 0.94,
    zinc: 0.88,       // corrugated metal zinc (paired with subtle metalness)
    olive: 0.91,      // painted corrugated / fiber-cement
    brown: 0.91,
    graphite: 0.90,   // architectural dark metal / membrane
  }),
  roads: Object.freeze({
    asphalt: 0.89,    // worn bitumen
    asphaltLot: 0.91, // coarser parking lot aggregate
    curb: 0.94,       // brushed matte concrete
    sidewalk: 0.94,   // brushed matte concrete
    lineYellow: 0.88, // thermoplastic road paint
    lineWhite: 0.88,
  }),
});

/**
 * Resolves a surface-specific roughness value within the category's matte band [0.88, 0.95].
 * Falls back to ROUGHNESS defaults when `key` is a raw hex or unmapped key.
 */
export function getSurfaceRoughness(category, key, override) {
  if (typeof override === "number" && Number.isFinite(override)) {
    return clampRough(override, 0.88, 0.95);
  }
  const group = SURFACE_ROUGHNESS[category];
  if (group && typeof key === "string" && key in group) {
    return clampRough(group[key], 0.88, 0.95);
  }
  const fallback =
    category === "walls"
      ? ROUGHNESS.stucco
      : category === "roofs"
        ? ROUGHNESS.roof
        : category === "roads"
          ? ROUGHNESS.road
          : ROUGHNESS.stucco;
  return clampRough(fallback, 0.88, 0.95);
}

export const WORLD_PALETTE = Object.freeze({
  walls: Object.freeze({
    cream: 0xded8ce,
    sand: 0xd6c9ad,
    ochre: 0xd1ae6a,
    peach: 0xd9b59c,
    mint: 0xb9ccb4,
    sky: 0xb8c7d1,
    stone: 0x8e949a,
    slate: 0x5b646d,
  }),
  roofs: Object.freeze({
    terracotta: 0xa94a2b,
    brick: 0x8a3a28,
    zinc: 0x7d868d,
    olive: 0x4d6a50,
    brown: 0x6e4a33,
    graphite: 0x3d444c,
  }),
  commercialAccents: Object.freeze({
    periRed: 0xb53c38,
    popsPink: 0xb85f83,
    papaGreen: 0x357e4e,
    acuarioBlue: 0x357da6,
    sodaYellow: 0xd4ad42,
    impactNavy: 0x25384f,
    signFrame: 0x20262e,
    awningOrange: 0xc97336,
  }),
  roads: Object.freeze({
    asphalt: 0x434c56,
    asphaltLot: 0x49525c,
    curb: 0xa49f95,
    sidewalk: 0xbdb8ae,
    lineYellow: 0xe0b73a,
    lineWhite: 0xd8d4cb,
  }),
  nature: Object.freeze({
    grassDark: 0x2a5a2c,
    grassLight: 0x4b8a38,
    foliage: 0x2f6a35,
    soil: 0x4a3a28,
    bark: 0x5c4630,
    water: 0x2d6b63,
  }),
  plinths: Object.freeze({
    concrete: 0xa9a49a,
    darkConcrete: 0x6f6e67,
    shadowSkirt: 0x10141a,
  }),
  glass: Object.freeze({
    day: 0x5c8098,
    night: 0xf2d58a,
  }),
  camp: Object.freeze({
    canvas: 0xd2c29c,
    wood: 0x8b5a2b,
    rope: 0xd6c39c,
    scarf: 0x2f6aa8,
    fire: 0xe0752a,
  }),
});

// ---------- Luminance guard ----------
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function unpack(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function pack(r, g, b) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (c(r) << 16) | (c(g) << 8) | c(b);
}

function normalizeHex(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value & 0xffffff;
  }
  if (value && typeof value.getHex === "function") {
    return value.getHex() & 0xffffff;
  }
  if (typeof value === "string") {
    const cleaned = value.trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
      const r = cleaned[0] + cleaned[0];
      const g = cleaned[1] + cleaned[1];
      const b = cleaned[2] + cleaned[2];
      return parseInt(r + g + b, 16);
    }
    if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
      return parseInt(cleaned, 16);
    }
  }
  return MIN_ALBEDO_HEX;
}

/**
 * Clamps an sRGB hex color into the allowed albedo band:
 * luminance <= luminance(#ded8ce) and >= luminance(#1c2128). Hue is preserved.
 */
export function clampAlbedoHex(hex, maxHex = MAX_ALBEDO_HEX, minHex = MIN_ALBEDO_HEX) {
  const safeHex = normalizeHex(hex);
  const safeMax = normalizeHex(maxHex);
  const safeMin = normalizeHex(minHex);
  const [r, g, b] = unpack(safeHex);
  const maxL = lum(...unpack(safeMax));
  const minL = lum(...unpack(safeMin));
  const l = lum(r, g, b);
  if (l > maxL) {
    const k = maxL / l;
    return pack(r * k, g * k, b * k);
  }
  if (l < minL) {
    if (l < 1e-3) return safeMin;
    const k = minL / l;
    return pack(r * k, g * k, b * k);
  }
  return pack(r, g, b);
}

// ---------- Singleton caches ----------
const materialCache = new Map();
const geometryCache = new Map();
const textureCache = new Map();

function cachedMaterial(key, factory) {
  let mat = materialCache.get(key);
  if (!mat) {
    mat = factory();
    materialCache.set(key, mat);
  }
  return mat;
}

function cachedGeometry(key, factory) {
  let geo = geometryCache.get(key);
  if (!geo) {
    geo = factory();
    geometryCache.set(key, geo);
  }
  return geo;
}

const resolveHex = (category, key) => {
  const group = WORLD_PALETTE[category];
  if (typeof key === "number") return key;
  if (group && key in group) return group[key];
  throw new Error(`artDirection: unknown ${category} color "${String(key)}"`);
};

const clampRough = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Matte stucco / wood walls. `key` = walls palette key or raw hex. roughness clamped to [0.88, 0.95]. */
export function getUnifiedWallMat(key = "cream", options = {}) {
  const hex = clampAlbedoHex(resolveHex("walls", key));
  const rough = getSurfaceRoughness("walls", key, options.roughness);
  const useTex = options.textured !== false;
  const maps = useTex ? getStuccoFacadeMaps() : { map: null, bumpMap: null };
  const texTag = maps.map ? "stucco" : "flat";
  return cachedMaterial(`wall:${hex}:${rough}:${texTag}`, () =>
    new THREE.MeshStandardMaterial({
      color: hex,
      map: maps.map || null,
      bumpMap: maps.bumpMap || null,
      bumpScale: maps.bumpMap ? 0.0045 : 0,
      roughness: rough,
      metalness: 0.0,
    })
  );
}

/** Matte roofs. `key` = roofs palette key or raw hex. roughness clamped to [0.88, 0.95]; low metalness for zinc/graphite. */
export function getUnifiedRoofMat(key = "terracotta", options = {}) {
  const hex = clampAlbedoHex(resolveHex("roofs", key));
  const rough = getSurfaceRoughness("roofs", key, options.roughness);
  const defaultMetal = key === "zinc" ? 0.12 : key === "graphite" ? 0.06 : 0.0;
  const metal = clampRough(options.metalness ?? defaultMetal, 0, 0.15);
  const useTex = options.textured !== false;
  const maps = useTex ? getRoofCorrugatedMaps() : { map: null, bumpMap: null };
  const texTag = maps.map ? "roof" : "flat";
  return cachedMaterial(`roof:${hex}:${rough}:${metal}:${texTag}`, () =>
    new THREE.MeshStandardMaterial({
      color: hex,
      map: maps.map || null,
      bumpMap: maps.bumpMap || null,
      bumpScale: maps.bumpMap ? 0.007 : 0,
      roughness: rough,
      metalness: metal,
    })
  );
}

/**
 * Controlled-saturation commercial accent (signs, awnings, logos).
 * `key` = commercialAccents key or raw hex. Optional `emissive` (0..1.4) for night glow.
 */
export function getUnifiedAccentMat(key = "periRed", options = {}) {
  const hex = clampAlbedoHex(resolveHex("commercialAccents", key));
  const rough = clampRough(options.roughness ?? ROUGHNESS.accent, 0.7, 0.95);
  const emissive = clampRough(options.emissive ?? 0, 0, 1.4);
  const map = options.map || null;
  const mapId = map ? map.uuid : "none";
  return cachedMaterial(`accent:${hex}:${rough}:${emissive}:${mapId}`, () =>
    new THREE.MeshStandardMaterial({
      color: map ? 0xffffff : hex,
      map,
      roughness: rough,
      metalness: 0.0,
      emissive: emissive > 0 ? hex : 0x000000,
      emissiveIntensity: emissive,
    })
  );
}

/** Glass: the ONLY gloss allowed (roughness 0.18–0.25). `tone` = "day" | "night". */
export function getUnifiedGlassMat(tone = "day") {
  const isNight = tone === "night";
  return cachedMaterial(`glass:${tone}`, () =>
    new THREE.MeshStandardMaterial({
      color: isNight ? WORLD_PALETTE.glass.night : WORLD_PALETTE.glass.day,
      roughness: ROUGHNESS.glass,
      metalness: 0.2,
      transparent: true,
      opacity: isNight ? 0.9 : 0.72,
      emissive: isNight ? WORLD_PALETTE.glass.night : 0x000000,
      emissiveIntensity: isNight ? 0.55 : 0,
    })
  );
}

/** Slate asphalt / curb / sidewalk / road paint. `key` = roads palette key or raw hex. Never pure black. */
export function getUnifiedRoadMat(key = "asphalt", options = {}) {
  const hex = clampAlbedoHex(resolveHex("roads", key));
  const rough = getSurfaceRoughness("roads", key, options.roughness);
  const isAsphalt = key === "asphalt" || key === "asphaltLot";
  const maps = isAsphalt && options.textured !== false ? getAsphaltDetailMaps() : { map: null, bumpMap: null };
  const texTag = maps.map ? "asphalt" : "flat";
  return cachedMaterial(`road:${hex}:${rough}:${texTag}`, () =>
    new THREE.MeshStandardMaterial({
      color: hex,
      map: maps.map || null,
      bumpMap: maps.bumpMap || null,
      bumpScale: maps.bumpMap ? 0.004 : 0,
      roughness: rough,
      metalness: 0.0,
    })
  );
}

// ---------- Shared Contact Shadow Texture, Geometry & Material ----------
/**
 * Single shared 64x64 soft radial contact-shadow CanvasTexture for the entire scene
 * (buildings, vehicles, trees, camp props, avatars). Node-safe: returns null when
 * `document` or 2D canvas context is unavailable.
 */
export function getContactShadowTexture() {
  if (textureCache.has("contactShadow")) return textureCache.get("contactShadow");
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, 64, 64);
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
  grad.addColorStop(0, "rgba(10, 15, 25, 0.68)");
  grad.addColorStop(0.55, "rgba(10, 15, 25, 0.34)");
  grad.addColorStop(1, "rgba(10, 15, 25, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  textureCache.set("contactShadow", tex);
  return tex;
}

/** Shared horizontal 1x1 unit plane (Y-up) for instanced or scaled contact shadows. */
export function getContactShadowPlaneGeo() {
  return cachedGeometry("unitFloorPlane", () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5));
}

/**
 * Shared cached contact-shadow MeshBasicMaterial using the single VRAM texture.
 * Falls back cleanly to a subtle dark translucent material in headless Node environments.
 */
export function getContactShadowMaterial(options = {}) {
  const opacity = Number(clampRough(options.opacity ?? 0.42, 0.05, 0.95).toFixed(2));
  const polygonOffset = options.polygonOffset !== false;
  const tex = getContactShadowTexture();
  const key = `contactShadowMat:${tex ? "tex" : "flat"}:${opacity}:${polygonOffset ? 1 : 0}`;
  return cachedMaterial(key, () =>
    tex
      ? new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          opacity,
          depthWrite: false,
          polygonOffset,
          polygonOffsetFactor: polygonOffset ? -2 : 0,
          polygonOffsetUnits: polygonOffset ? -2 : 0,
        })
      : new THREE.MeshBasicMaterial({
          color: WORLD_PALETTE.plinths.shadowSkirt,
          transparent: true,
          opacity: Number((opacity * 0.55).toFixed(2)),
          depthWrite: false,
          polygonOffset,
          polygonOffsetFactor: polygonOffset ? -2 : 0,
          polygonOffsetUnits: polygonOffset ? -2 : 0,
        })
  );
}

// ---------- Contact plinth (physical base + cheap contact AO skirt) ----------
const plinthSkirtMat = () =>
  cachedMaterial("plinth:skirt", () =>
    new THREE.MeshBasicMaterial({
      color: WORLD_PALETTE.plinths.shadowSkirt,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

/**
 * Builds a ground-contact base: a thin concrete plinth box + a dark semi-transparent
 * contact-AO skirt plane slightly larger than the footprint (no SSAO).
 * Origin is at ground level (y = 0), centered on XZ. Geometries/materials are shared.
 *
 * @param {number} width  footprint X
 * @param {number} depth  footprint Z
 * @param {number} height plinth height (default 0.03)
 * @param {{ colorKey?: string|number, skirtMargin?: number, skirtOpacity?: number, castShadow?: boolean }} options
 * @returns {THREE.Group} group named "contactPlinth" (children: plinth mesh, contact skirt)
 */
export function createContactPlinth(width, depth, height = 0.03, options = {}) {
  const { colorKey = "concrete", skirtMargin = 0.08, skirtOpacity = 0.28, castShadow = false } = options;
  const group = new THREE.Group();
  group.name = "contactPlinth";

  const hex = clampAlbedoHex(resolveHex("plinths", colorKey));
  const plinthMat = cachedMaterial(`plinth:${hex}`, () =>
    new THREE.MeshStandardMaterial({ color: hex, roughness: 0.93, metalness: 0.0 })
  );
  const boxGeo = cachedGeometry("unitBox", () => new THREE.BoxGeometry(1, 1, 1));
  const planeGeo = cachedGeometry("unitFloorPlane", () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5));

  const plinth = new THREE.Mesh(boxGeo, plinthMat);
  plinth.name = "plinthBody";
  plinth.scale.set(width, height, depth);
  plinth.position.y = height * 0.5;
  plinth.castShadow = castShadow;
  plinth.receiveShadow = true;
  group.add(plinth);

  let skirtMat = plinthSkirtMat();
  if (Math.abs(skirtOpacity - 0.28) > 1e-4) {
    const o = clampRough(skirtOpacity, 0.05, 0.6);
    skirtMat = cachedMaterial(`plinth:skirt:${o}`, () => {
      const m = plinthSkirtMat().clone();
      m.opacity = o;
      return m;
    });
  }
  const skirt = new THREE.Mesh(planeGeo, skirtMat);
  skirt.name = "contactSkirt";
  skirt.scale.set(width + skirtMargin * 2, 1, depth + skirtMargin * 2);
  skirt.position.y = 0.0025; // tiny Y offset + polygonOffset => no z-fighting
  skirt.renderOrder = 1;
  skirt.receiveShadow = false;
  skirt.raycast = () => {};
  group.add(skirt);

  return group;
}

/** Disposes every cached material/geometry/texture (tests / hot reload only). */
export function disposeArtDirectionCaches() {
  materialCache.forEach((m) => m.dispose());
  geometryCache.forEach((g) => g.dispose());
  textureCache.forEach((t) => t.dispose());
  materialCache.clear();
  geometryCache.clear();
  textureCache.clear();
}
