import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  computeParqueGrafittiLayout,
  createParqueDelGrafitti,
  PARQUE_GRAFITTI_SIDEWALK_INSET,
} from "../src/world/parqueDelGrafitti.js";
import {
  AV66_EAST_SLOPE,
  CALLE_45_SLOPE,
  CALLE_45A_SLOPE,
  getAv66EastCenterZ,
  getCalle45CenterX,
  getCalle45ACenterX,
  isInChurchMiniPark,
} from "../src/world/geometry.js";
import { SATELLITE_MAP_LABELS } from "../src/ui/satelliteLabels.js";

test("Parque del Grafitti layout fits strictly inside expanded mini-park with uniform sidewalk clearance", () => {
  const layout = computeParqueGrafittiLayout();
  const { corners, center, localToWorld, worldToLocal } = layout;

  // Center and all 4 corners must lie strictly inside isInChurchMiniPark
  assert.equal(isInChurchMiniPark(center.x, center.z, 0), true, "Park center must lie inside Parque del Grafitti");
  for (const [name, pt] of Object.entries(corners)) {
    assert.equal(isInChurchMiniPark(pt.x, pt.z, 0), true, `Corner ${name} must lie inside Parque del Grafitti`);
    const loc = worldToLocal(pt.x, pt.z);
    const back = localToWorld(loc.lx, loc.lz);
    assert.ok(Math.hypot(back.x - pt.x, back.z - pt.z) < 1e-6, `Roundtrip for ${name} must be exact`);
  }

  // Verify perpendicular distance to all 3 bordering street curbs matches uniform sidewalk inset
  const av66Norm = 1 / Math.hypot(1, AV66_EAST_SLOPE);
  const c45Norm = 1 / Math.hypot(1, CALLE_45_SLOPE);
  const c45aNorm = 1 / Math.hypot(1, CALLE_45A_SLOPE);

  const distAv66SW = (getAv66EastCenterZ(corners.sw.x) - corners.sw.z) * av66Norm - 0.245;
  const distAv66SE = (getAv66EastCenterZ(corners.se.x) - corners.se.z) * av66Norm - 0.245;
  const distC45SW = (corners.sw.x - getCalle45CenterX(corners.sw.z)) * c45Norm - 0.245;
  const distC45ASE = (getCalle45ACenterX(corners.se.z) - corners.se.x) * c45aNorm - 0.245;

  assert.ok(
    Math.abs(distAv66SW - PARQUE_GRAFITTI_SIDEWALK_INSET) < 0.01 &&
      Math.abs(distAv66SE - PARQUE_GRAFITTI_SIDEWALK_INSET) < 0.01,
    `South edge must stay cleanly behind Av. 66 sidewalk (got ${distAv66SW.toFixed(3)}, ${distAv66SE.toFixed(3)})`
  );
  assert.ok(
    Math.abs(distC45SW - PARQUE_GRAFITTI_SIDEWALK_INSET) < 0.01,
    `West edge must stay cleanly behind C. 45 sidewalk (got ${distC45SW.toFixed(3)})`
  );
  assert.ok(
    Math.abs(distC45ASE - PARQUE_GRAFITTI_SIDEWALK_INSET) < 0.01,
    `East edge must stay cleanly behind C. 45A sidewalk (got ${distC45ASE.toFixed(3)})`
  );

  // Expanded north depth should give at least 1.50 units of usable north-south park depth
  const depthNS = Math.hypot(corners.sw.x - corners.nw.x, corners.sw.z - corners.nw.z);
  assert.ok(depthNS >= 1.50, `Expanded park depth should be >= 1.50 (got ${depthNS.toFixed(3)})`);
});

test("createParqueDelGrafitti builds grounded 3D mural, picnic tables, painted poles, shade trees & night lighting", () => {
  const scene = new THREE.Scene();
  const res = createParqueDelGrafitti({ scene, sidewalkY: 1.148 });

  assert.ok(res.parkGroup instanceof THREE.Group);
  assert.equal(res.parkGroup.name, "ParqueDelGrafitti");
  assert.ok(scene.children.includes(res.parkGroup), "Park group must be added to scene");

  res.parkGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(res.parkGroup);
  assert.ok(Number.isFinite(box.min.x) && Number.isFinite(box.max.x), "Bounding box must be finite");
  assert.ok(box.min.y >= 1.13 && box.min.y <= 1.16, `Park must sit grounded at sidewalkY (minY=${box.min.y.toFixed(3)})`);
  assert.ok(box.max.y > 1.65 && box.max.y < 2.15, `Shade trees & utility poles height must stay realistic (maxY=${box.max.y.toFixed(3)})`);

  // Verify day / dusk / night lighting cycle
  res.setTimeOfDay("day");
  assert.equal(res.parkLight.intensity, 0);
  assert.equal(res.muralMat.emissiveIntensity, 0);

  res.setTimeOfDay("dusk");
  assert.ok(res.parkLight.intensity > 0.5 && res.lampBulbMat.emissiveIntensity > 0.8);

  res.setTimeOfDay("night");
  assert.ok(res.parkLight.intensity > 1.0 && res.lampBulbMat.emissiveIntensity > 1.4 && res.muralMat.emissiveIntensity > 0.15);
});

test("Parque del Grafitti satellite label sits centered inside the expanded park", () => {
  const label = SATELLITE_MAP_LABELS.find((l) => l.id === "poi-parque-del-grafitti");
  assert.ok(label, "Parque del Grafitti label must exist");
  assert.equal(isInChurchMiniPark(label.x, label.z, 0), true, "Label must sit inside expanded Parque del Grafitti");
});
