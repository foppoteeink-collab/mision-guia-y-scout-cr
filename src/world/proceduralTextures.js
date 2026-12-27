import * as THREE from "three";
import { getContactShadowTexture } from "./artDirection.js";

// Pure deterministic hash noise (0..1) reusable in both browser textures and Node unit tests
export function deterministicHash2D(ix, iy, seed = 1337) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function generateTileableNoiseGrid(size = 64, seed = 101) {
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const coarse = deterministicHash2D(x >> 2, y >> 2, seed);
      const fine = deterministicHash2D(x & (size - 1), y & (size - 1), seed + 17);
      out[y * size + x] = coarse * 0.62 + fine * 0.38;
    }
  }
  return out;
}

function makeCanvas(width, height) {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function configureRepeatTexture(tex, repeatX, repeatY, isColor, maxAnisotropy = 4) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

// Cache created procedural textures so materials share GPU textures efficiently
const texCache = new Map();

export function getGrassDetailMaps(maxAnisotropy = 4) {
  if (texCache.has("grass")) return texCache.get("grass");
  const size = 128;
  const cCol = makeCanvas(size, size);
  const cBump = makeCanvas(size, size);
  if (!cCol || !cBump) return { map: null, bumpMap: null };

  const ctx = cCol.getContext("2d");
  const bctx = cBump.getContext("2d");
  const noise = generateTileableNoiseGrid(size, 404);

  // Neutral near-white base with crisp organic grass speckles so vertex/material tinting shines
  ctx.fillStyle = "#ebf3e8";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const v = noise[y * size + x];
      const shade = Math.round(220 + (v - 0.5) * 44);
      ctx.fillStyle = `rgb(${shade - 6}, ${Math.min(255, shade + 4)}, ${shade - 8})`;
      ctx.fillRect(x, y, 2, 2);

      const bVal = Math.round(110 + v * 70);
      bctx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bctx.fillRect(x, y, 2, 2);
    }
  }

  // Tiny subtle sunlit grass blade flecks & occasional clover accents
  for (let i = 0; i < 140; i++) {
    const bx = Math.floor(deterministicHash2D(i, 1, 77) * size);
    const by = Math.floor(deterministicHash2D(i, 2, 77) * size);
    ctx.fillStyle = i % 9 === 0 ? "rgba(255, 250, 210, 0.28)" : "rgba(40, 95, 45, 0.14)";
    ctx.fillRect(bx, by, 1, 3);
    bctx.fillStyle = "rgba(220,220,220,0.45)";
    bctx.fillRect(bx, by, 1, 3);
  }

  const map = configureRepeatTexture(new THREE.CanvasTexture(cCol), 18, 18, true, maxAnisotropy);
  const bumpMap = configureRepeatTexture(new THREE.CanvasTexture(cBump), 18, 18, false, maxAnisotropy);
  const res = { map, bumpMap };
  texCache.set("grass", res);
  return res;
}

export function getStoneMasonryMaps(maxAnisotropy = 4) {
  if (texCache.has("stone")) return texCache.get("stone");
  const size = 128;
  const cCol = makeCanvas(size, size);
  const cBump = makeCanvas(size, size);
  if (!cCol || !cBump) return { map: null, bumpMap: null };

  const ctx = cCol.getContext("2d");
  const bctx = cBump.getContext("2d");
  ctx.fillStyle = "#b8b2a6";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#484848";
  bctx.fillRect(0, 0, size, size);

  const rows = 4;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 4;
    const colW = size / cols;
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const h = deterministicHash2D(c + 10, r + 10, 909);
      const tone = Math.round(205 + (h - 0.5) * 34);
      const rx = c * colW + offset + 2;
      const ry = r * rowH + 2;
      const rw = colW - 4;
      const rh = rowH - 4;

      ctx.fillStyle = `rgb(${tone}, ${tone - 4}, ${tone - 10})`;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.fillStyle = "rgba(255,255,255,0.16)";
      ctx.fillRect(rx, ry, rw, 2);

      const bv = Math.round(165 + h * 65);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(rx, ry, rw, rh);
    }
  }

  const map = configureRepeatTexture(new THREE.CanvasTexture(cCol), 2, 2, true, maxAnisotropy);
  const bumpMap = configureRepeatTexture(new THREE.CanvasTexture(cBump), 2, 2, false, maxAnisotropy);
  const res = { map, bumpMap };
  texCache.set("stone", res);
  return res;
}

export function getWoodPlankMaps(maxAnisotropy = 4) {
  if (texCache.has("wood")) return texCache.get("wood");
  const size = 128;
  const cCol = makeCanvas(size, size);
  const cBump = makeCanvas(size, size);
  if (!cCol || !cBump) return { map: null, bumpMap: null };

  const ctx = cCol.getContext("2d");
  const bctx = cBump.getContext("2d");
  ctx.fillStyle = "#e8d6be";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#969696";
  bctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const streak = deterministicHash2D(0, y, 312);
    const v = Math.round(220 + (streak - 0.5) * 32);
    ctx.fillStyle = `rgb(${v}, ${v - 14}, ${v - 30})`;
    ctx.fillRect(0, y, size, 2);
    const bv = Math.round(128 + (streak - 0.5) * 48);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(0, y, size, 2);
  }

  // Plank seam lines
  for (let py = 32; py < size; py += 32) {
    ctx.fillStyle = "rgba(45, 25, 12, 0.28)";
    ctx.fillRect(0, py - 1, size, 2);
    bctx.fillStyle = "#282828";
    bctx.fillRect(0, py - 1, size, 2);
  }

  const map = configureRepeatTexture(new THREE.CanvasTexture(cCol), 1, 1, true, maxAnisotropy);
  const bumpMap = configureRepeatTexture(new THREE.CanvasTexture(cBump), 1, 1, false, maxAnisotropy);
  const res = { map, bumpMap };
  texCache.set("wood", res);
  return res;
}

export function getBarkMaps(maxAnisotropy = 4) {
  if (texCache.has("bark")) return texCache.get("bark");
  const size = 64;
  const cCol = makeCanvas(size, size);
  const cBump = makeCanvas(size, size);
  if (!cCol || !cBump) return { map: null, bumpMap: null };

  const ctx = cCol.getContext("2d");
  const bctx = cBump.getContext("2d");
  ctx.fillStyle = "#d9c7b8";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#888888";
  bctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 2) {
    const v = deterministicHash2D(x, 3, 555);
    const tone = Math.round(198 + (v - 0.5) * 48);
    ctx.fillStyle = `rgb(${tone}, ${tone - 12}, ${tone - 22})`;
    ctx.fillRect(x, 0, 2, size);
    const bv = Math.round(90 + v * 120);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, 0, 2, size);
  }

  const map = configureRepeatTexture(new THREE.CanvasTexture(cCol), 2, 2, true, maxAnisotropy);
  const bumpMap = configureRepeatTexture(new THREE.CanvasTexture(cBump), 2, 2, false, maxAnisotropy);
  const res = { map, bumpMap };
  texCache.set("bark", res);
  return res;
}

export function getAsphaltDetailMaps(maxAnisotropy = 4) {
  if (texCache.has("asphalt")) return texCache.get("asphalt");
  const size = 256;
  const bumpSize = 128;
  const cCol = makeCanvas(size, size);
  const cBump = makeCanvas(bumpSize, bumpSize);
  if (!cCol || !cBump) return { map: null, bumpMap: null };

  const ctx = cCol.getContext("2d");
  const bctx = cBump.getContext("2d");
  if (!ctx || !bctx) return { map: null, bumpMap: null };

  // Neutral near-white bitumen base so material color (WORLD_PALETTE.roads.asphalt) stays calibrated
  ctx.fillStyle = "#e6e8ec";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, bumpSize, bumpSize);

  const coarseSize = 16;
  const cell = size / coarseSize;
  // Subtle tileable low-frequency aggregate / weathering tonal variation
  for (let cy = 0; cy < coarseSize; cy++) {
    for (let cx = 0; cx < coarseSize; cx++) {
      const h = deterministicHash2D(cx, cy, 811);
      const delta = Math.round((h - 0.5) * 22);
      const v = Math.max(202, Math.min(248, 230 + delta));
      ctx.fillStyle = `rgb(${v}, ${v + 1}, ${Math.min(255, v + 3)})`;
      ctx.fillRect(cx * cell, cy * cell, cell, cell);
    }
  }

  // Subtle tileable longitudinal tire-wear tracks (tactile street read in Scout Cam & Vert)
  for (const trackCenter of [size * 0.28, size * 0.72]) {
    const trackW = size * 0.16;
    const tGrad = ctx.createLinearGradient(trackCenter - trackW, 0, trackCenter + trackW, 0);
    tGrad.addColorStop(0.0, "rgba(22, 28, 38, 0.0)");
    tGrad.addColorStop(0.5, "rgba(22, 28, 38, 0.085)");
    tGrad.addColorStop(1.0, "rgba(22, 28, 38, 0.0)");
    ctx.fillStyle = tGrad;
    ctx.fillRect(trackCenter - trackW, 0, trackW * 2, size);
  }

  // Fine mineral grit speckles (removes smooth plastic sheen)
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const f = deterministicHash2D(x >> 1, y >> 1, 823);
      if (f < 0.28) {
        ctx.fillStyle = "rgba(18, 22, 30, 0.105)";
        ctx.fillRect(x, y, 2, 2);
      } else if (f > 0.77) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.095)";
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  // Matching fine aggregate bump map
  for (let y = 0; y < bumpSize; y += 2) {
    for (let x = 0; x < bumpSize; x += 2) {
      const f = deterministicHash2D(x >> 1, y >> 1, 823);
      const bv = Math.round(102 + f * 52);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, 2, 2);
    }
  }

  const map = configureRepeatTexture(new THREE.CanvasTexture(cCol), 6, 6, true, maxAnisotropy);
  const bumpMap = configureRepeatTexture(new THREE.CanvasTexture(cBump), 6, 6, false, maxAnisotropy);
  const res = { map, bumpMap };
  texCache.set("asphalt", res);
  return res;
}

export function getStuccoFacadeMaps(maxAnisotropy = 4) {
  if (texCache.has("stucco")) return texCache.get("stucco");
  const size = 256;
  const bumpSize = 128;
  const cCol = makeCanvas(size, size);
  const cBump = makeCanvas(bumpSize, bumpSize);
  if (!cCol || !cBump) return { map: null, bumpMap: null };

  const ctx = cCol.getContext("2d");
  const bctx = cBump.getContext("2d");
  if (!ctx || !bctx) return { map: null, bumpMap: null };

  // Clean neutral alabaster stucco base so instanceColor / palette tint stays crisp
  ctx.fillStyle = "#f6f5f2";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#848484";
  bctx.fillRect(0, 0, bumpSize, bumpSize);

  // Painterly plaster trowel mottling (low-frequency warm/cool tonal softness)
  const patchCells = 8;
  const pSize = size / patchCells;
  for (let py = 0; py < patchCells; py++) {
    for (let px = 0; px < patchCells; px++) {
      const h = deterministicHash2D(px, py, 619);
      const tone = Math.round(240 + (h - 0.5) * 14);
      ctx.fillStyle = `rgba(${tone}, ${tone - 1}, ${tone - 3}, 0.42)`;
      ctx.fillRect(px * pSize, py * pSize, pSize, pSize);
    }
  }

  // Subtle horizontal-tileable mineral repello / plaster micro-grain
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const n = deterministicHash2D((x >> 1) & 127, (y >> 1) & 127, 613);
      if (n < 0.24) {
        ctx.fillStyle = "rgba(20, 26, 36, 0.052)";
        ctx.fillRect(x, y, 2, 2);
      } else if (n > 0.80) {
        ctx.fillStyle = "rgba(255, 253, 248, 0.048)";
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  for (let y = 0; y < bumpSize; y += 2) {
    for (let x = 0; x < bumpSize; x += 2) {
      const n = deterministicHash2D(x >> 1, y >> 1, 613);
      const bv = Math.round(112 + n * 42);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, 2, 2);
    }
  }

  // Cool-tinted ambient occlusion band right below the roof eaves (top 14% — carves depth even without shadows on mobile)
  const topH = Math.round(size * 0.14);
  const topGrad = ctx.createLinearGradient(0, 0, 0, topH);
  topGrad.addColorStop(0.0, "rgba(18, 28, 46, 0.30)");
  topGrad.addColorStop(0.55, "rgba(18, 28, 46, 0.11)");
  topGrad.addColorStop(1.0, "rgba(18, 28, 46, 0.0)");
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, size, topH);

  // Ground-contact plinth / moisture AO dark gradient (bottom 24% anchors walls firmly to sidewalks)
  const baseStart = Math.round(size * 0.76);
  const baseGrad = ctx.createLinearGradient(0, baseStart, 0, size);
  baseGrad.addColorStop(0.0, "rgba(20, 26, 36, 0.0)");
  baseGrad.addColorStop(0.50, "rgba(20, 26, 36, 0.14)");
  baseGrad.addColorStop(1.0, "rgba(16, 22, 32, 0.34)");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, baseStart, size, size - baseStart);

  // Subtle horizontal damp/plinth reveal line + top highlight near bottom 15%
  const plinthY = Math.round(size * 0.85);
  ctx.fillStyle = "rgba(255, 252, 245, 0.16)";
  ctx.fillRect(0, plinthY - 2, size, 2);
  ctx.fillStyle = "rgba(16, 22, 32, 0.16)";
  ctx.fillRect(0, plinthY, size, 2);

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  bumpMap.needsUpdate = true;

  const res = { map, bumpMap };
  texCache.set("stucco", res);
  return res;
}

export function getRoofCorrugatedMaps(maxAnisotropy = 4) {
  if (texCache.has("roof")) return texCache.get("roof");
  const size = 256;
  const bumpSize = 128;
  const cCol = makeCanvas(size, size);
  const cBump = makeCanvas(bumpSize, bumpSize);
  if (!cCol || !cBump) return { map: null, bumpMap: null };

  const ctx = cCol.getContext("2d");
  const bctx = cBump.getContext("2d");
  if (!ctx || !bctx) return { map: null, bumpMap: null };

  // Neutral warm-light base so terracotta, zinc, olive, brown & graphite tint cleanly
  ctx.fillStyle = "#e2ddd6";
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, bumpSize, bumpSize);

  // Crisp sculpted corrugated zinc / clay-tile ribs running down slope (high readability in Vert & Scout Cam)
  const ribPitch = 16;
  for (let x = 0; x < size; x += ribPitch) {
    ctx.fillStyle = "rgba(18, 24, 36, 0.27)";
    ctx.fillRect(x, 0, 3, size);
    ctx.fillStyle = "rgba(255, 250, 238, 0.22)";
    ctx.fillRect(x + 3, 0, 4, size);
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fillRect(x + 7, 0, 3, size);
    ctx.fillStyle = "rgba(18, 22, 32, 0.09)";
    ctx.fillRect(x + 11, 0, 3, size);
  }
  // Horizontal sheet / clay-tile course overlap lines with warm sunlit lip
  for (let y = 0; y < size; y += 32) {
    ctx.fillStyle = "rgba(16, 22, 34, 0.20)";
    ctx.fillRect(0, y, size, 2);
    ctx.fillStyle = "rgba(255, 250, 236, 0.14)";
    ctx.fillRect(0, y + 2, size, 2);
  }
  // Subtle sunlit ridge-to-eave tonal gradient for tactile roof depth
  const slopeGrad = ctx.createLinearGradient(0, 0, 0, size);
  slopeGrad.addColorStop(0.0, "rgba(255, 248, 228, 0.09)");
  slopeGrad.addColorStop(0.65, "rgba(255, 255, 255, 0.0)");
  slopeGrad.addColorStop(1.0, "rgba(16, 24, 38, 0.14)");
  ctx.fillStyle = slopeGrad;
  ctx.fillRect(0, 0, size, size);

  // Very subtle weathering grain
  for (let i = 0; i < 180; i++) {
    const gx = Math.floor(deterministicHash2D(i, 1, 941) * size);
    const gy = Math.floor(deterministicHash2D(i, 2, 941) * size);
    ctx.fillStyle = i % 2 === 0 ? "rgba(20, 24, 32, 0.06)" : "rgba(255, 252, 244, 0.06)";
    ctx.fillRect(gx, gy, 3, 3);
  }

  // Matching sculpted corrugated bump map
  for (let x = 0; x < bumpSize; x += 8) {
    bctx.fillStyle = "#3c3c3c";
    bctx.fillRect(x, 0, 2, bumpSize);
    bctx.fillStyle = "#d4d4d4";
    bctx.fillRect(x + 2, 0, 3, bumpSize);
    bctx.fillStyle = "#949494";
    bctx.fillRect(x + 5, 0, 2, bumpSize);
  }
  for (let y = 0; y < bumpSize; y += 16) {
    bctx.fillStyle = "#484848";
    bctx.fillRect(0, y, bumpSize, 1);
  }

  const map = configureRepeatTexture(new THREE.CanvasTexture(cCol), 2, 2, true, maxAnisotropy);
  const bumpMap = configureRepeatTexture(new THREE.CanvasTexture(cBump), 2, 2, false, maxAnisotropy);
  const res = { map, bumpMap };
  texCache.set("roof", res);
  return res;
}

export function getSoftContactShadowTexture() {
  return getContactShadowTexture();
}

export function getSoftSparkTexture() {
  if (texCache.has("spark")) return texCache.get("spark");
  const canvas = makeCanvas(64, 64);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  grad.addColorStop(0, "rgba(255, 255, 255, 1.0)");
  grad.addColorStop(0.35, "rgba(255, 224, 150, 0.85)");
  grad.addColorStop(0.75, "rgba(255, 140, 40, 0.28)");
  grad.addColorStop(1, "rgba(255, 100, 20, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  texCache.set("spark", tex);
  return tex;
}
