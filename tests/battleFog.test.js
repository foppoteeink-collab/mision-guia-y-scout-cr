import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createBattleFog } from "../src/gameplay/minigames/battleFog.js";

function sampleMaskAlphaAt(maskTexture, bounds, worldX, worldZ) {
  const { width: res, data } = maskTexture.image;
  const u = (worldX - bounds.minX) / (bounds.maxX - bounds.minX);
  const v = (bounds.maxZ - worldZ) / (bounds.maxZ - bounds.minZ);
  const px = Math.max(0, Math.min(res - 1, Math.round(u * (res - 1))));
  const py = Math.max(0, Math.min(res - 1, Math.round(v * (res - 1))));
  return data[(py * res + px) * 4 + 3];
}

test("battleFog mounts bounded puffless layers, reveals at world coordinates, and animates drift without touching scene.fog", () => {
  const scene = new THREE.Scene();
  const atmosphericFog = new THREE.Fog(0xdbeafe, 12, 42);
  scene.fog = atmosphericFog;

  const bounds = { minX: -6.0, maxX: 1.1, minZ: -5.3, maxZ: 2.4, baseY: 1.3 };
  const battleFog = createBattleFog({ resolution: 64 });

  assert.equal(battleFog.mount(scene, bounds), true);
  assert.equal(scene.fog, atmosphericFog);
  assert.equal(scene.children.length, 1);

  const fogGroup = scene.children[0];
  assert.equal(fogGroup.userData.isBattleFog, true);
  assert.ok(fogGroup.children.length >= 2);

  const expectedWidth = bounds.maxX - bounds.minX;
  const expectedDepth = bounds.maxZ - bounds.minZ;
  const expectedCenterX = (bounds.minX + bounds.maxX) * 0.5;
  const expectedCenterZ = (bounds.minZ + bounds.maxZ) * 0.5;

  for (const mesh of fogGroup.children) {
    assert.equal(mesh.geometry.type, "PlaneGeometry");
    assert.ok(Math.abs(mesh.geometry.parameters.width - expectedWidth) < 1e-6);
    assert.ok(Math.abs(mesh.geometry.parameters.height - expectedDepth) < 1e-6);
    assert.ok(Math.abs(mesh.position.x - expectedCenterX) < 1e-6);
    assert.ok(Math.abs(mesh.position.z - expectedCenterZ) < 1e-6);
    assert.ok(mesh.position.y >= bounds.baseY);
  }

  const maskTexture = fogGroup.children[0].material.uniforms.uFogMask.value;
  assert.equal(sampleMaskAlphaAt(maskTexture, bounds, -4.4, 0.85), 255);
  assert.equal(sampleMaskAlphaAt(maskTexture, bounds, -0.75, -3.75), 255);

  // Reveal around Blue Base; Red Base should remain fogged
  assert.equal(battleFog.revealAt(-4.4, 0.85, 1.4), true);
  assert.equal(sampleMaskAlphaAt(maskTexture, bounds, -4.4, 0.85), 0);
  assert.equal(sampleMaskAlphaAt(maskTexture, bounds, -0.75, -3.75), 255);

  // Subtle drift animation advances uTime on all cloud layers
  battleFog.update(0.25);
  battleFog.update(0.5);
  for (const mesh of fogGroup.children) {
    assert.ok(Math.abs(mesh.material.uniforms.uTime.value - 0.75) < 1e-6);
  }

  battleFog.dispose();
});

test("battleFog dispose removes group from scene and disposes all geometries, materials, and mask texture", () => {
  const scene = new THREE.Scene();
  const bounds = { minX: -5.5, maxX: 0.6, minZ: -4.8, maxZ: 1.9 };
  const battleFog = createBattleFog({ resolution: 32 });

  battleFog.mount(scene, bounds);
  const fogGroup = scene.children[0];
  const meshes = [...fogGroup.children];
  const maskTexture = meshes[0].material.uniforms.uFogMask.value;

  let disposedGeometries = 0;
  let disposedMaterials = 0;
  let disposedTextures = 0;

  for (const mesh of meshes) {
    const origGeoDispose = mesh.geometry.dispose.bind(mesh.geometry);
    mesh.geometry.dispose = () => {
      disposedGeometries++;
      origGeoDispose();
    };
    const origMatDispose = mesh.material.dispose.bind(mesh.material);
    mesh.material.dispose = () => {
      disposedMaterials++;
      origMatDispose();
    };
  }

  const origTexDispose = maskTexture.dispose.bind(maskTexture);
  maskTexture.dispose = () => {
    disposedTextures++;
    origTexDispose();
  };

  battleFog.dispose();

  assert.equal(scene.children.length, 0);
  assert.equal(disposedGeometries, meshes.length);
  assert.equal(disposedMaterials, meshes.length);
  assert.equal(disposedTextures, 1);

  // Post-dispose calls are safe no-ops
  assert.equal(battleFog.revealAt(-2.0, -1.5, 1.2), false);
  assert.equal(battleFog.reset(), false);
  assert.doesNotThrow(() => {
    battleFog.update(0.16);
    battleFog.dispose();
  });
});

test("battleFog reset re-covers previously revealed areas without altering scene meshes or materials", () => {
  const scene = new THREE.Scene();
  const bounds = { minX: -6.0, maxX: 1.1, minZ: -5.3, maxZ: 2.4, baseY: 1.3 };
  const battleFog = createBattleFog({ resolution: 64 });

  assert.equal(battleFog.mount(scene, bounds), true);

  const fogGroupBefore = scene.children[0];
  const meshesBefore = [...fogGroupBefore.children];
  const geometriesBefore = meshesBefore.map((m) => m.geometry);
  const materialsBefore = meshesBefore.map((m) => m.material);
  const maskTextureBefore = meshesBefore[0].material.uniforms.uFogMask.value;

  // Reveal two separate areas
  assert.equal(battleFog.revealAt(-4.4, 0.85, 1.45), true);
  assert.equal(battleFog.revealAt(-1.2, -3.1, 1.45), true);
  assert.equal(sampleMaskAlphaAt(maskTextureBefore, bounds, -4.4, 0.85), 0);
  assert.equal(sampleMaskAlphaAt(maskTextureBefore, bounds, -1.2, -3.1), 0);

  const versionBeforeReset = maskTextureBefore.version;
  assert.equal(battleFog.reset(), true);

  // Scene hierarchy, geometries, materials, and texture instance remain unchanged
  assert.equal(scene.children.length, 1);
  assert.equal(scene.children[0], fogGroupBefore);
  assert.equal(fogGroupBefore.children.length, meshesBefore.length);
  for (let i = 0; i < meshesBefore.length; i++) {
    assert.equal(fogGroupBefore.children[i], meshesBefore[i]);
    assert.equal(fogGroupBefore.children[i].geometry, geometriesBefore[i]);
    assert.equal(fogGroupBefore.children[i].material, materialsBefore[i]);
  }
  assert.equal(meshesBefore[0].material.uniforms.uFogMask.value, maskTextureBefore);
  assert.ok(maskTextureBefore.version > versionBeforeReset);

  // Previously revealed areas are fully fogged again
  assert.equal(sampleMaskAlphaAt(maskTextureBefore, bounds, -4.4, 0.85), 255);
  assert.equal(sampleMaskAlphaAt(maskTextureBefore, bounds, -1.2, -3.1), 255);

  battleFog.dispose();
});
