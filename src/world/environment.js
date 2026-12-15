import * as THREE from "three";
import { MINI_PLANCHE, NAV_RES } from "../config/constants.js";
import { createSeededRng, getBoulevardCenterX, isInMiniPlanche } from "./geometry.js";

// --- MINI PLANCHÉ DE FÚTBOL (GRAY CONCRETE COURT IN PARQUE EL BOSQUE, READY FOR ARGOLLA INDIA) ---
export function createMiniPlancheCourt({ scene, getWalkableGroundY }) {
  const baseY = getWalkableGroundY(MINI_PLANCHE.x, MINI_PLANCHE.z) + 0.015;
  const courtGroup = new THREE.Group();
  courtGroup.position.set(MINI_PLANCHE.x, baseY, MINI_PLANCHE.z);

  // Gray concrete slab
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(MINI_PLANCHE.w, 0.03, MINI_PLANCHE.d),
    new THREE.MeshStandardMaterial({ color: 0x7c8691, roughness: 0.92 })
  );
  slab.receiveShadow = true;
  courtGroup.add(slab);

  // Crisp white painted court lines (outer border, halfway line, center circle)
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, side: THREE.DoubleSide });
  const lw = 0.02;
  const innerW = MINI_PLANCHE.w - 0.1;
  const innerD = MINI_PLANCHE.d - 0.1;

  const topLine = new THREE.Mesh(new THREE.PlaneGeometry(innerW, lw), lineMat);
  topLine.rotation.x = -Math.PI / 2;
  topLine.position.set(0, 0.018, -innerD * 0.5);

  const botLine = topLine.clone();
  botLine.position.z = innerD * 0.5;

  const leftLine = new THREE.Mesh(new THREE.PlaneGeometry(lw, innerD), lineMat);
  leftLine.rotation.x = -Math.PI / 2;
  leftLine.position.set(-innerW * 0.5, 0.018, 0);

  const rightLine = leftLine.clone();
  rightLine.position.x = innerW * 0.5;

  const midLine = leftLine.clone();
  midLine.position.x = 0;

  const centerCircle = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.13, 24), lineMat);
  centerCircle.rotation.x = -Math.PI / 2;
  centerCircle.position.set(0, 0.018, 0);

  courtGroup.add(topLine, botLine, leftLine, rightLine, midLine, centerCircle);
  scene.add(courtGroup);
  return courtGroup;
}

// --- COSTA RICAN URBAN TREES (EL BOSQUE, SAN FRANCISCO DE DOS RÍOS) ---
// Species: Roble de Sabana (Tabebuia rosea), Poró (Erythrina), Higuerón/Ficus, Ciprés (Cupressus lusitanica)
export function populateCostaRicanTrees({
  scene,
  mapCenter,
  mapRadius,
  obstacleGrid,
  roadGrid,
  worldToNavGrid,
  getWalkableGroundY,
  isInAnyPark,
  isNearRoad,
}) {
  const rng = createSeededRng(77105);
  const trees = [];

  // 1) Boulevard tall spaced-out trees (ONLY on grass/median, NEVER on gray asphalt streets!)
  for (let wz = -16.5; wz <= 16.5; wz += 1.55) {
    const bx = getBoulevardCenterX(wz);
    if (Math.hypot(bx - mapCenter.x, wz - mapCenter.z) > mapRadius * 0.88) continue;
    // Skip any spot that lands on or too close to an asphalt street
    if (isNearRoad(bx, wz, 0.24)) continue;
    const speciesRoll = rng();
    const species =
      speciesRoll < 0.42
        ? "roble_sabana"
        : speciesRoll < 0.68
        ? "poro"
        : speciesRoll < 0.85
        ? "ficus"
        : "cipres";
    trees.push({
      x: bx,
      y: getWalkableGroundY(bx, wz),
      z: wz,
      species,
      scale: 1.05 + rng() * 0.32,
    });
  }

  // 2) Trees distributed across Parque El Bosque AND all other auto-detected parks (never on roads)
  const step = 1.15;
  const maxR = mapRadius * 0.86;
  for (let wx = mapCenter.x - maxR; wx <= mapCenter.x + maxR; wx += step) {
    for (let wz = mapCenter.z - maxR; wz <= mapCenter.z + maxR; wz += step) {
      const jx = wx + (rng() - 0.5) * 0.65;
      const jz = wz + (rng() - 0.5) * 0.65;
      if (Math.hypot(jx - mapCenter.x, jz - mapCenter.z) > maxR) continue;
      if (!isInAnyPark(jx, jz)) continue;
      if (isNearRoad(jx, jz, 0.28)) continue;
      if (isInMiniPlanche(jx, jz, 0.35)) continue; // Keep mini soccer court clear
      if (Math.hypot(jx - -2.2, jz - -1.2) < 0.85) continue; // Keep Central Park campfire clearing open
      if (rng() > 0.58) continue;

      const speciesRoll = rng();
      const species =
        speciesRoll < 0.34
          ? "roble_sabana"
          : speciesRoll < 0.56
          ? "ficus"
          : speciesRoll < 0.78
          ? "poro"
          : "cipres";
      trees.push({
        x: jx,
        y: getWalkableGroundY(jx, jz),
        z: jz,
        species,
        scale: 0.9 + rng() * 0.42,
      });
    }
  }

  // 3) Lush green corridor along Río Tiribí / Quebrada Méndez (southwest & outer green rim)
  const rimStep = 1.25;
  for (let wx = mapCenter.x - mapRadius * 0.94; wx <= mapCenter.x + mapRadius * 0.94; wx += rimStep) {
    for (let wz = mapCenter.z - mapRadius * 0.94; wz <= mapCenter.z + mapRadius * 0.94; wz += rimStep) {
      const jx = wx + (rng() - 0.5) * 0.7;
      const jz = wz + (rng() - 0.5) * 0.7;
      const dist = Math.hypot(jx - mapCenter.x, jz - mapCenter.z);
      if (dist < mapRadius * 0.80 || dist > mapRadius * 0.94) continue;
      if (isInAnyPark(jx, jz) || isNearRoad(jx, jz, 0.34)) continue;

      const { gx, gz } = worldToNavGrid(jx, jz);
      if (gx < 1 || gx >= NAV_RES - 1 || gz < 1 || gz >= NAV_RES - 1) continue;
      const idx = gz * NAV_RES + gx;
      if (obstacleGrid[idx] === 1 || roadGrid[idx] === 1) continue;

      // Extra lush density on the south/west Río Tiribí & Quebrada Méndez side
      const isRiverSide = jz > mapCenter.z + 2.0 || jx < mapCenter.x - 4.0;
      if (rng() > (isRiverSide ? 0.62 : 0.28)) continue;

      const speciesRoll = rng();
      const species =
        speciesRoll < 0.38
          ? "ficus"
          : speciesRoll < 0.68
            ? "roble_sabana"
            : speciesRoll < 0.88
              ? "poro"
              : "cipres";
      trees.push({
        x: jx,
        y: getWalkableGroundY(jx, jz),
        z: jz,
        species,
        scale: 0.95 + rng() * 0.45,
      });
    }
  }

  if (trees.length === 0) {
    return {
      trees: [],
      trunkMesh: null,
      canopyMesh: null,
      cipresMesh: null,
      blossomMesh: null,
    };
  }

  // Realistic Costa Rican tree scale: taller than 1-story houses (~0.30), framing 2-story (~0.55),
  // with clean trunk headroom so the player avatar (~0.17) walks comfortably underneath canopies!
  const trunkGeo = new THREE.CylinderGeometry(0.022, 0.036, 0.34, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.92 });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  trunkMesh.castShadow = true;

  const broadTrees = trees.filter((t) => t.species !== "cipres");
  const cipresTrees = trees.filter((t) => t.species === "cipres");
  const floweringTrees = trees.filter((t) => t.species === "roble_sabana" || t.species === "poro");

  const canopyGeo = new THREE.DodecahedronGeometry(0.19, 1);
  const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02 });
  const canopyMesh =
    broadTrees.length > 0 ? new THREE.InstancedMesh(canopyGeo, canopyMat, broadTrees.length) : null;
  if (canopyMesh) canopyMesh.castShadow = true;

  const cipresGeo = new THREE.ConeGeometry(0.12, 0.42, 8);
  const cipresMat = new THREE.MeshStandardMaterial({ color: 0x1e5631, roughness: 0.88 });
  const cipresMesh =
    cipresTrees.length > 0 ? new THREE.InstancedMesh(cipresGeo, cipresMat, cipresTrees.length) : null;
  if (cipresMesh) cipresMesh.castShadow = true;

  // Blossom crown accents for Roble de Sabana (pink/white) and Poró (coral-orange)
  const blossomGeo = new THREE.DodecahedronGeometry(0.13, 0);
  const blossomMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  const blossomMesh =
    floweringTrees.length > 0
      ? new THREE.InstancedMesh(blossomGeo, blossomMat, floweringTrees.length)
      : null;

  const tDummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  let bIdx = 0;
  let cIdx = 0;
  let fIdx = 0;

  trees.forEach((t, i) => {
    const s = t.scale * 0.9;
    const h = 0.34 * s;
    tDummy.position.set(t.x, t.y + h * 0.5, t.z);
    tDummy.rotation.set(0, rng() * Math.PI * 2, 0);
    tDummy.scale.set(s, s, s);
    tDummy.updateMatrix();
    trunkMesh.setMatrixAt(i, tDummy.matrix);

    if (t.species === "cipres" && cipresMesh) {
      tDummy.position.set(t.x, t.y + h * 0.95, t.z);
      tDummy.scale.set(s, s * 1.12, s);
      tDummy.updateMatrix();
      cipresMesh.setMatrixAt(cIdx++, tDummy.matrix);
    } else if (canopyMesh) {
      const widen = t.species === "ficus" ? 1.25 : 1.04;
      tDummy.position.set(t.x, t.y + h + 0.08 * s, t.z);
      tDummy.scale.set(s * widen, s * 0.78, s * widen);
      tDummy.updateMatrix();
      canopyMesh.setMatrixAt(bIdx, tDummy.matrix);

      if (t.species === "ficus") cTmp.setHex(0x23632e);
      else if (t.species === "roble_sabana") cTmp.setHex(0x3f8c46);
      else cTmp.setHex(0x357d3b);
      canopyMesh.setColorAt(bIdx, cTmp);
      bIdx++;

      if (blossomMesh && (t.species === "roble_sabana" || t.species === "poro")) {
        tDummy.position.set(t.x + 0.025 * s, t.y + h + 0.19 * s, t.z - 0.02 * s);
        tDummy.scale.set(s * 1.12, s * 0.68, s * 1.12);
        tDummy.updateMatrix();
        blossomMesh.setMatrixAt(fIdx, tDummy.matrix);
        // Roble de Sabana: vibrant pink/white blossoms; Poró: bright coral-red blossoms
        cTmp.setHex(t.species === "roble_sabana" ? (rng() > 0.25 ? 0xf472b6 : 0xfce7f3) : 0xf97316);
        blossomMesh.setColorAt(fIdx, cTmp);
        fIdx++;
      }
    }
  });

  trunkMesh.instanceMatrix.needsUpdate = true;
  if (canopyMesh) {
    canopyMesh.instanceMatrix.needsUpdate = true;
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
  }
  if (cipresMesh) cipresMesh.instanceMatrix.needsUpdate = true;
  if (blossomMesh) {
    blossomMesh.instanceMatrix.needsUpdate = true;
    if (blossomMesh.instanceColor) blossomMesh.instanceColor.needsUpdate = true;
  }

  scene.add(trunkMesh);
  if (canopyMesh) scene.add(canopyMesh);
  if (cipresMesh) scene.add(cipresMesh);
  if (blossomMesh) scene.add(blossomMesh);

  return {
    trees,
    trunkMesh,
    canopyMesh,
    cipresMesh,
    blossomMesh,
  };
}
