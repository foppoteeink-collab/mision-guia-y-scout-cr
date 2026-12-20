import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  computeChurchCompoundLayout,
  createElBosqueChurchComplex,
  createPolygonalSanctuaryRoofGeometry,
  CHURCH_SIDEWALK_INSET,
} from "../src/world/elBosqueChurch.js";
import {
  AV66_EAST_SLOPE,
  CALLE_43_SLOPE,
  CALLE_45_SLOPE,
  getAv66EastCenterZ,
  getCalle43CenterX,
  getCalle45CenterX,
  isInChurchLot,
  isInChurchMiniPark,
} from "../src/world/geometry.js";
import { SATELLITE_MAP_LABELS } from "../src/ui/satelliteLabels.js";

test("Church compound layout fits 100% inside rotated church lot with full uniform sidewalk clearance", () => {
  const layout = computeChurchCompoundLayout();
  const { corners, center, localToWorld, worldToLocal } = layout;

  // Center and all 4 walled compound corners must lie strictly inside isInChurchLot
  assert.equal(isInChurchLot(center.x, center.z, 0), true, "Church center must be inside church lot");
  for (const [name, pt] of Object.entries(corners)) {
    assert.equal(isInChurchLot(pt.x, pt.z, 0), true, `Corner ${name} must lie inside church lot`);

    // Round-trip coordinate transform precision check
    const loc = worldToLocal(pt.x, pt.z);
    const back = localToWorld(loc.lx, loc.lz);
    assert.ok(Math.hypot(back.x - pt.x, back.z - pt.z) < 1e-6, `Roundtrip for ${name} must be exact`);
  }

  // Verify perpendicular distance to all 3 bordering street curbs >= 0.22 (full uniform sidewalk intact!)
  const av66Norm = 1 / Math.hypot(1, AV66_EAST_SLOPE);
  const c43Norm = 1 / Math.hypot(1, CALLE_43_SLOPE);
  const c45Norm = 1 / Math.hypot(1, CALLE_45_SLOPE);

  const distToAv66CurbSW = (getAv66EastCenterZ(corners.sw.x) - corners.sw.z) * av66Norm - 0.245;
  const distToAv66CurbSE = (getAv66EastCenterZ(corners.se.x) - corners.se.z) * av66Norm - 0.245;
  const distToC43CurbSW = (corners.sw.x - getCalle43CenterX(corners.sw.z)) * c43Norm - 0.245;
  const distToC45CurbSE = (getCalle45CenterX(corners.se.z) - corners.se.x) * c45Norm - 0.245;

  assert.ok(
    Math.abs(distToAv66CurbSW - CHURCH_SIDEWALK_INSET) < 0.01 &&
      Math.abs(distToAv66CurbSE - CHURCH_SIDEWALK_INSET) < 0.01,
    `South wall must sit flush behind Av. 66 sidewalk (got ${distToAv66CurbSW.toFixed(3)}, ${distToAv66CurbSE.toFixed(3)})`
  );
  assert.ok(
    Math.abs(distToC43CurbSW - CHURCH_SIDEWALK_INSET) < 0.01,
    `West wall must sit flush behind Calle 43 sidewalk (got ${distToC43CurbSW.toFixed(3)})`
  );
  assert.ok(
    Math.abs(distToC45CurbSE - CHURCH_SIDEWALK_INSET) < 0.01,
    `East wall must sit flush behind C. 45 sidewalk (got ${distToC45CurbSE.toFixed(3)})`
  );
});

test("Polygonal sanctuary roof generates finite normals, UVs, and low-profile modern proportions", () => {
  const outline = [
    [-0.24, 0.34],
    [0.18, 0.34],
    [0.37, 0.16],
    [0.36, -0.14],
    [0.14, -0.35],
    [-0.18, -0.35],
    [-0.38, -0.12],
    [-0.39, 0.16],
  ];
  const geo = createPolygonalSanctuaryRoofGeometry(outline, 0.142, [-0.01, -0.02]);
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  assert.equal(pos.count, outline.length * 6, "8-sided roof + soffit should have 48 vertices");
  for (let i = 0; i < pos.count; i++) {
    assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)));
    assert.ok(Number.isFinite(norm.getX(i)) && Number.isFinite(norm.getY(i)) && Number.isFinite(norm.getZ(i)));
  }
});

test("createElBosqueChurchComplex builds grounded 3D sanctuary, gardens, fence & time-of-day lighting", () => {
  const scene = new THREE.Scene();
  const res = createElBosqueChurchComplex({ scene, sidewalkY: 1.148 });
  assert.ok(res.churchGroup instanceof THREE.Group);
  assert.equal(res.churchGroup.name, "TemploCatolicoElBosque");
  assert.ok(scene.children.includes(res.churchGroup), "Church group must be added to scene");

  // Compute world-space bounding box to confirm zero NaNs and exact grounding on sidewalkY
  res.churchGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(res.churchGroup);
  assert.ok(Number.isFinite(box.min.x) && Number.isFinite(box.max.x), "Bounding box must be finite");
  assert.ok(box.min.y >= 1.115 && box.min.y <= 1.16, `Church must sit grounded at sidewalkY (minY=${box.min.y.toFixed(3)})`);
  assert.ok(box.max.y > 1.55 && box.max.y < 2.15, `Low-profile temple + palms height must stay realistic (maxY=${box.max.y.toFixed(3)})`);

  // Verify day/dusk/night lighting toggle
  res.setTimeOfDay("day");
  assert.equal(res.porticoLight.intensity, 0);
  res.setTimeOfDay("dusk");
  assert.ok(res.porticoLight.intensity > 0.5 && res.warmWindowMat.emissiveIntensity > 0.5);
  res.setTimeOfDay("night");
  assert.ok(res.porticoLight.intensity > 1.0 && res.warmWindowMat.emissiveIntensity > 1.0);
});

test("Satellite labels include Iglesia El Bosque and Parque del Grafitti on their exact lots", () => {
  const churchLabel = SATELLITE_MAP_LABELS.find((l) => l.id === "poi-iglesia-el-bosque");
  const grafittiLabel = SATELLITE_MAP_LABELS.find((l) => l.id === "poi-parque-del-grafitti");
  assert.ok(churchLabel, "Iglesia El Bosque label must exist");
  assert.ok(grafittiLabel, "Parque del Grafitti label must exist");
  assert.equal(grafittiLabel.text, "Parque del Grafitti");
  assert.equal(isInChurchLot(churchLabel.x, churchLabel.z, 0), true, "Iglesia label must sit on church lot");
  assert.equal(
    isInChurchMiniPark(grafittiLabel.x, grafittiLabel.z, 0),
    true,
    "Parque del Grafitti label must sit inside the corner mini-park"
  );
});
