import * as THREE from "three";
import {
  HIDDEN_COLLECTIBLES,
  LANDMARK_QUESTS,
} from "../gameplay/neighborhoodExploration.js";

/**
 * 3D World controller for Barrio El Bosque Landmark Quests & Hidden Collectibles.
 * Spawns walkable beacons at Parque Okayama, Parque del Grafitti, Iglesia El Bosque,
 * and Mirador Río Tiribí, plus 8 spinning hidden Scout collectibles across neighborhood blocks.
 */
export function createExplorationWorldController({
  scene,
  getWalkableGroundY,
  findNearestWalkable,
  markersLayer,
  projectToScreen,
  walkPlayerTo,
  getCompletedLandmarks,
  getCollectedSecrets,
  onOpenLandmarkQuest,
  onCollectSecret,
}) {
  const rootGroup = new THREE.Group();
  rootGroup.name = "neighborhoodExplorationGroup";
  scene.add(rootGroup);

  const landmarkNodes = [];
  const collectibleNodes = [];
  const pickupCooldown = new Set();

  // Build 4 glowing landmark totems & clickable map labels
  for (const lm of LANDMARK_QUESTS) {
    const snapped = findNearestWalkable(lm.worldPos.x, lm.worldPos.z, 3.2);
    const wy = getWalkableGroundY(snapped.x, snapped.z);

    const group = new THREE.Group();
    group.position.set(snapped.x, wy, snapped.z);

    // Ground ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.16, 24), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.025;
    group.add(ring);

    // Floating crystalline emblem above a subtle wooden post
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.022, 0.17, 8),
      new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 })
    );
    post.position.y = 0.085;
    post.castShadow = false;
    group.add(post);

    const gemMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x059669,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.3,
    });
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), gemMat);
    gem.position.y = 0.24;
    gem.castShadow = false;
    group.add(gem);

    rootGroup.add(group);

    let labelEl = null;
    if (markersLayer) {
      labelEl = document.createElement("button");
      labelEl.type = "button";
      labelEl.className = "zone-marker landmark-marker";
      labelEl.innerHTML = `<span class="marker-icon">${lm.icon}</span><span class="marker-text">${lm.name}</span>`;
      labelEl.title = `Caminar a ${lm.name} para iniciar misión`;
      labelEl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (typeof walkPlayerTo === "function") {
          walkPlayerTo(snapped.x, snapped.z, false);
        }
        if (typeof onOpenLandmarkQuest === "function") {
          onOpenLandmarkQuest(lm, { walkedFromMarker: true, worldPos: snapped });
        }
      });
      markersLayer.appendChild(labelEl);
    }

    landmarkNodes.push({
      quest: lm,
      worldPos: snapped.clone(),
      group,
      ring,
      ringMat,
      gem,
      gemMat,
      labelEl,
      promptedNear: false,
    });
  }

  // Build 8 spinning hidden Scout collectibles across Barrio El Bosque blocks
  const colRingGeo = new THREE.RingGeometry(0.11, 0.16, 18);
  const colCoreGeo = new THREE.OctahedronGeometry(0.085, 0);
  const colHaloGeo = new THREE.TorusGeometry(0.11, 0.014, 8, 18);

  for (const item of HIDDEN_COLLECTIBLES) {
    const snapped = findNearestWalkable(item.worldPos.x, item.worldPos.z, 3.0);
    const wy = getWalkableGroundY(snapped.x, snapped.z);

    const group = new THREE.Group();
    group.position.set(snapped.x, wy, snapped.z);

    const ring = new THREE.Mesh(
      colRingGeo,
      new THREE.MeshBasicMaterial({
        color: item.color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.025;
    group.add(ring);

    const core = new THREE.Mesh(
      colCoreGeo,
      new THREE.MeshStandardMaterial({
        color: item.color,
        emissive: item.color,
        emissiveIntensity: 0.48,
        metalness: 0.55,
        roughness: 0.22,
      })
    );
    core.position.y = 0.22;
    core.castShadow = true;
    group.add(core);

    const halo = new THREE.Mesh(
      colHaloGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.7,
      })
    );
    halo.position.y = 0.22;
    group.add(halo);

    rootGroup.add(group);

    let labelEl = null;
    if (markersLayer) {
      labelEl = document.createElement("button");
      labelEl.type = "button";
      labelEl.className = "peer-label collectible-label";
      labelEl.innerHTML = `<span class="marker-icon">${item.icon}</span><span class="marker-text">Tesoro</span>`;
      labelEl.style.display = "none";
      labelEl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (typeof walkPlayerTo === "function") {
          walkPlayerTo(snapped.x, snapped.z, false);
        }
      });
      markersLayer.appendChild(labelEl);
    }

    collectibleNodes.push({
      item,
      worldPos: snapped.clone(),
      group,
      ring,
      core,
      halo,
      labelEl,
    });
  }

  function syncFromState() {
    const doneLandmarks = new Set(getCompletedLandmarks ? getCompletedLandmarks() : []);
    const doneSecrets = new Set(getCollectedSecrets ? getCollectedSecrets() : []);

    for (const node of landmarkNodes) {
      const done = doneLandmarks.has(node.quest.id);
      node.gemMat.color.setHex(done ? 0xfacc15 : 0x34d399);
      node.gemMat.emissive.setHex(done ? 0xb45309 : 0x059669);
      node.ringMat.color.setHex(done ? 0xfacc15 : 0x10b981);
      if (node.labelEl) {
        node.labelEl.innerHTML = `<span class="marker-icon">${node.quest.icon}</span><span class="marker-text">${node.quest.name}${done ? " ✓" : ""}</span>`;
        node.labelEl.classList.toggle("completed", done);
      }
    }

    for (const node of collectibleNodes) {
      const collected = doneSecrets.has(node.item.id);
      node.group.visible = !collected;
      if (collected && node.labelEl) {
        node.labelEl.style.display = "none";
      }
    }
  }

  function update(dt, elapsed, playerPos, showGameLabels = true) {
    const doneLandmarks = new Set(getCompletedLandmarks ? getCompletedLandmarks() : []);
    const doneSecrets = new Set(getCollectedSecrets ? getCollectedSecrets() : []);

    for (let i = 0; i < landmarkNodes.length; i++) {
      const node = landmarkNodes[i];
      const bob = Math.sin(elapsed * 2.6 + i * 1.1) * 0.045;
      node.gem.position.y = 0.24 + bob * 0.7;
      node.gem.rotation.y = elapsed * 1.4 + i;
      const pulse = 1 + Math.sin(elapsed * 3.0 + i) * 0.09;
      node.ring.scale.set(pulse, pulse, 1);

      if (node.labelEl) {
        if (!showGameLabels) {
          if (node.labelEl.style.display !== "none") {
            node.labelEl.style.display = "none";
          }
        } else {
          projectToScreen(node.worldPos, node.labelEl, 0.56, {
            kind: "landmark",
            clickable: true,
            isMajorLandmark: true,
          });
        }
      }

      if (playerPos && !doneLandmarks.has(node.quest.id)) {
        const dist = Math.hypot(playerPos.x - node.worldPos.x, playerPos.z - node.worldPos.z);
        if (dist < 0.95 && !node.promptedNear) {
          node.promptedNear = true;
          if (typeof onOpenLandmarkQuest === "function") {
            onOpenLandmarkQuest(node.quest, { walkedFromMarker: false, worldPos: node.worldPos });
          }
        } else if (dist > 1.75) {
          node.promptedNear = false;
        }
      }
    }

    for (let i = 0; i < collectibleNodes.length; i++) {
      const node = collectibleNodes[i];
      const collected = doneSecrets.has(node.item.id);
      if (collected) {
        node.group.visible = false;
        if (node.labelEl) node.labelEl.style.display = "none";
        continue;
      }
      node.group.visible = true;
      const bob = Math.sin(elapsed * 3.3 + i * 0.9) * 0.04;
      node.core.position.y = 0.22 + bob;
      node.core.rotation.y = elapsed * 2.2 + i;
      node.halo.position.y = 0.22 + bob;
      node.halo.rotation.x = elapsed * 1.7 + i;
      node.halo.rotation.y = -elapsed * 1.4;
      const pulse = 1 + Math.sin(elapsed * 3.8 + i) * 0.14;
      node.ring.scale.set(pulse, pulse, 1);

      if (playerPos) {
        const dist = Math.hypot(playerPos.x - node.worldPos.x, playerPos.z - node.worldPos.z);
        if (node.labelEl) {
          if (showGameLabels && dist < 4.8) {
            projectToScreen(node.worldPos, node.labelEl, 0.42, {
              kind: "collectible",
              clickable: true,
            });
          } else if (node.labelEl.style.display !== "none") {
            node.labelEl.style.display = "none";
          }
        }
        if (dist < 0.72 && !pickupCooldown.has(node.item.id)) {
          pickupCooldown.add(node.item.id);
          node.group.visible = false;
          if (node.labelEl) node.labelEl.style.display = "none";
          if (typeof onCollectSecret === "function") {
            onCollectSecret(node.item, node.worldPos);
          }
        }
      }
    }
  }

  function getLandmarkPosition(id) {
    const found = landmarkNodes.find((n) => n.quest.id === id);
    return found ? found.worldPos.clone() : null;
  }

  function getCollectiblePosition(id) {
    const found = collectibleNodes.find((n) => n.item.id === id);
    return found ? found.worldPos.clone() : null;
  }

  function getMinimapPoints() {
    const doneLandmarks = new Set(getCompletedLandmarks ? getCompletedLandmarks() : []);
    const doneSecrets = new Set(getCollectedSecrets ? getCollectedSecrets() : []);
    return {
      landmarks: landmarkNodes.map((n) => ({
        id: n.quest.id,
        name: n.quest.name,
        x: n.worldPos.x,
        z: n.worldPos.z,
        done: doneLandmarks.has(n.quest.id),
      })),
      collectibles: collectibleNodes
        .filter((n) => !doneSecrets.has(n.item.id))
        .map((n) => ({
          id: n.item.id,
          x: n.worldPos.x,
          z: n.worldPos.z,
        })),
    };
  }

  function setVisible(visible) {
    rootGroup.visible = Boolean(visible);
    for (const node of landmarkNodes) {
      if (node.labelEl && !visible) node.labelEl.style.display = "none";
    }
    for (const node of collectibleNodes) {
      if (node.labelEl && !visible) node.labelEl.style.display = "none";
    }
  }

  syncFromState();

  return {
    rootGroup,
    syncFromState,
    update,
    getLandmarkPosition,
    getCollectiblePosition,
    getMinimapPoints,
    setVisible,
  };
}
