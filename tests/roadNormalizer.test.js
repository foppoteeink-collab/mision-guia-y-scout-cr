import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  sealSmallRoadPinholes,
  zhangSuenThinning,
  pruneSkeletonSpurs,
  extractCenterlineSegments,
  normalizeUrbanRoadNetwork,
  UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH,
  BOULEVARD_ROAD_HALF_WIDTH,
} from "../src/world/roadNormalizer.js";

describe("Phase 2 — Uniform Urban Road Normalizer", () => {
  it("seals small interior pinholes without filling large city blocks", () => {
    const res = 40;
    const mask = new Uint8Array(res * res).fill(1);
    // Border must remain non-road so interior detection works
    for (let i = 0; i < res; i++) {
      mask[i] = 0;
      mask[(res - 1) * res + i] = 0;
      mask[i * res] = 0;
      mask[i * res + (res - 1)] = 0;
    }
    // Small 2x2 pinhole (4 px <= 10)
    mask[10 * res + 10] = 0;
    mask[10 * res + 11] = 0;
    mask[11 * res + 10] = 0;
    mask[11 * res + 11] = 0;
    // Large 6x6 city block (36 px > 10)
    for (let z = 20; z < 26; z++) {
      for (let x = 20; x < 26; x++) {
        mask[z * res + x] = 0;
      }
    }

    const sealed = sealSmallRoadPinholes(mask, res, 10);
    assert.equal(sealed[10 * res + 10], 1, "small 2x2 pinhole must be sealed");
    assert.equal(sealed[22 * res + 22], 0, "large city block must remain intact");
  });

  it("extracts a 1-pixel connected medial skeleton via Zhang-Suen thinning", () => {
    const res = 64;
    const mask = new Uint8Array(res * res);
    // Horizontal road (width 9 px) crossing vertical road (width 7 px)
    for (let z = 28; z <= 36; z++) {
      for (let x = 8; x <= 56; x++) mask[z * res + x] = 1;
    }
    for (let z = 8; z <= 56; z++) {
      for (let x = 29; x <= 35; x++) mask[z * res + x] = 1;
    }

    const skel = zhangSuenThinning(mask, res);
    // Check that each vertical slice of the horizontal road has 1-2 skeleton pixels near z=32
    let colCount = 0;
    for (let z = 25; z <= 39; z++) {
      if (skel[z * res + 16] === 1) colCount++;
    }
    assert.ok(colCount >= 1 && colCount <= 2, `expected 1-pixel skeleton along horizontal street, got ${colCount}`);
    // Check vertical arm near z=16
    let rowCount = 0;
    for (let x = 25; x <= 39; x++) {
      if (skel[16 * res + x] === 1) rowCount++;
    }
    assert.ok(rowCount >= 1 && rowCount <= 2, `expected 1-pixel skeleton along vertical street, got ${rowCount}`);
  });

  it("prunes short junction spurs while preserving long genuine cul-de-sacs", () => {
    const res = 64;
    const skel = new Uint8Array(res * res);
    // Main horizontal line z = 32, x = 6..58
    for (let x = 6; x <= 58; x++) skel[32 * res + x] = 1;
    // Short 4-pixel noise spur going up at x = 20
    for (let z = 28; z < 32; z++) skel[z * res + 20] = 1;
    // Long 16-pixel genuine cul-de-sac going down at x = 40
    for (let z = 33; z <= 48; z++) skel[z * res + 40] = 1;
    // Curved U-hook dead-end spur wrapping around a single lot from x = 30
    for (let z = 25; z < 32; z++) skel[z * res + 30] = 1;
    for (let x = 22; x <= 30; x++) skel[25 * res + x] = 1;
    for (let z = 25; z <= 30; z++) skel[z * res + 22] = 1;

    const pruned = pruneSkeletonSpurs(skel, res, 7, 4, 46);
    assert.equal(pruned[29 * res + 20], 0, "short 4px corner spur must be pruned");
    assert.equal(pruned[25 * res + 26], 0, "curved U-hook dead-end loop around single house must be pruned");
    assert.equal(pruned[48 * res + 40], 1, "genuine 16px straight cul-de-sac must keep its full length");
    assert.equal(pruned[32 * res + 20], 1, "main street junction pixel must stay connected");
  });

  it("normalizes both skinny streets and bloated asphalt-invaded lots to one uniform residential width while preserving Boulevard, Parque El Bosque, and Church lot", () => {
    const res = 256;
    const mapCenter = { x: 0, z: 0 };
    const mapSize = { x: 42, z: 42 };
    const mapRadius = 21;
    const minX = -21;
    const minZ = -21;
    const rawHiRoad = new Uint8Array(res * res);

    // Paint:
    // 1) Skinny horizontal street at z = -9.0 (only 0.24 wide -> half 0.12)
    // 2) Bloated horizontal street at z = 4.0 (0.95 wide -> half 0.475) in SW residential sector north of Av. 68 / Río Tiribí,
    //    with a 1.8x1.5 asphalt-invaded corner lot around (-12.5, 4.0)
    // 3) Vertical street at x = -12.5 from z = 1.0 to 6.8
    for (let gz = 0; gz < res; gz++) {
      const wz = minZ + (gz / (res - 1)) * mapSize.z;
      for (let gx = 0; gx < res; gx++) {
        const wx = minX + (gx / (res - 1)) * mapSize.x;
        const idx = gz * res + gx;
        // Skinny residential street
        if (Math.abs(wz - -9.0) <= 0.13 && wx >= -12 && wx <= -3) {
          rawHiRoad[idx] = 1;
        }
        // Bloated residential street + flooded corner lot
        if (Math.abs(wz - 4.0) <= 0.48 && wx >= -15.5 && wx <= -9.5) {
          rawHiRoad[idx] = 1;
        }
        if (Math.abs(wx - -12.5) <= 0.20 && wz >= 1.0 && wz <= 6.8) {
          rawHiRoad[idx] = 1;
        }
        if (wx >= -12.7 && wx <= -10.9 && wz >= 2.7 && wz <= 4.2) {
          rawHiRoad[idx] = 1;
        }
      }
    }

    const result = normalizeUrbanRoadNetwork(rawHiRoad, {
      res,
      mapCenter,
      mapSize,
      mapRadius,
      workRes: 256,
    });

    const sampleIdx = (wx, wz) => {
      const gx = Math.round(((wx - minX) / mapSize.x) * (res - 1));
      const gz = Math.round(((wz - minZ) / mapSize.z) * (res - 1));
      return gz * res + gx;
    };

    // Measure normalized width of the formerly skinny street at x = -7.5, z around -9.0
    let skinnyRoadPx = 0;
    for (let gz = 0; gz < res; gz++) {
      const wz = minZ + (gz / (res - 1)) * mapSize.z;
      if (wz < -10.5 || wz > -7.5) continue;
      const gx = Math.round(((-7.5 - minX) / mapSize.x) * (res - 1));
      if (result.hiRoad[gz * res + gx] === 1) skinnyRoadPx++;
    }
    const skinnyWidth = skinnyRoadPx * (mapSize.z / (res - 1));
    assert.ok(
      Math.abs(skinnyWidth - UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH * 2) < 0.18,
      `formerly skinny street should normalize near ${(UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH * 2).toFixed(2)}, got ${skinnyWidth.toFixed(2)}`
    );

    // Measure normalized width of the formerly bloated street at x = -14.0, z around 4.0
    let bloatedRoadPx = 0;
    for (let gz = 0; gz < res; gz++) {
      const wz = minZ + (gz / (res - 1)) * mapSize.z;
      if (wz < 3.1 || wz > 4.9) continue;
      const gx = Math.round(((-14.0 - minX) / mapSize.x) * (res - 1));
      if (result.hiRoad[gz * res + gx] === 1) bloatedRoadPx++;
    }
    const bloatedWidth = bloatedRoadPx * (mapSize.z / (res - 1));
    assert.ok(
      Math.abs(bloatedWidth - UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH * 2) < 0.18,
      `formerly bloated street should shrink near ${(UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH * 2).toFixed(2)}, got ${bloatedWidth.toFixed(2)}`
    );

    // Flooded corner lot at (-11.4, 3.1) must be reclaimed (no longer road!)
    assert.equal(result.hiRoad[sampleIdx(-11.4, 3.1)], 0, "flooded corner lot must be reclaimed from asphalt");
    assert.equal(result.reclaimedMask[sampleIdx(-11.4, 3.1)], 1, "reclaimedMask must flag reclaimed corner lot");

    // Boulevard Calle 39 stays wide (full ~1.28)
    assert.equal(result.hiRoad[sampleIdx(1.14, -2.0)], 1, "Boulevard Calle 39 center must remain road");
    assert.equal(result.hiRoad[sampleIdx(1.14 + BOULEVARD_ROAD_HALF_WIDTH - 0.06, -2.0)], 1, "Boulevard Calle 39 full width must be preserved");

    // Parque El Bosque & cleared Church lot must NEVER become road
    assert.equal(result.hiRoad[sampleIdx(-2.5, -2.5)], 0, "Parque El Bosque must never become road");
    assert.equal(result.hiRoad[sampleIdx(6.2, 2.2)], 0, "Church lot must never become road");

    assert.ok(result.centerlineSegments.length >= 2, "must extract clean vector centerline segments");
  });

  it("keeps Calle 35 ruler-straight with zero step-jump across Av. 60 and Av. 66 from Av. 58 to Av. 68", async () => {
    const { getCalle35CenterX, getParkWestEdgeX, CALLE_35_AV66_Z } = await import("../src/world/geometry.js");

    // 1) Continuity at Av. 66 transition (zero step jump)
    const xBefore = getCalle35CenterX(CALLE_35_AV66_Z - 1e-4);
    const xAfter = getCalle35CenterX(CALLE_35_AV66_Z + 1e-4);
    assert.ok(Math.abs(xAfter - xBefore) < 0.001, `Calle 35 must be continuous at Av. 66 (before=${xBefore}, after=${xAfter})`);

    // 2) Strictly collinear north of Av. 66 (Av. 58 -> Av. 60 -> Parque El Bosque -> Av. 66)
    const xAv58 = getCalle35CenterX(-12.0);
    const xAv60 = getCalle35CenterX(-6.45);
    const xPark = getCalle35CenterX(-2.0);
    const xAv66 = getCalle35CenterX(CALLE_35_AV66_Z);
    const slope1 = (xAv60 - xAv58) / (-6.45 - -12.0);
    const slope2 = (xPark - xAv60) / (-2.0 - -6.45);
    const slope3 = (xAv66 - xPark) / (CALLE_35_AV66_Z - -2.0);
    assert.ok(Math.abs(slope1 - slope2) < 1e-6 && Math.abs(slope2 - slope3) < 1e-6, "Calle 35 must be strictly collinear across Av. 58, Av. 60, and Parque El Bosque");

    // 3) Park west curb is flush with Calle 35 east edge (~0.2466 world X offset)
    const parkEdge = getParkWestEdgeX(-3.0);
    const c35Center = getCalle35CenterX(-3.0);
    assert.ok(
      Math.abs((parkEdge - c35Center) - UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH) < 0.01,
      `Park west edge must align flush with Calle 35 east curb`
    );

    // 4) Normalized mask around Av. 60 & C. 35 has uniform width and zero sideways notch
    const res = 256;
    const mapCenter = { x: 0, z: 0 };
    const mapSize = { x: 42, z: 42 };
    const mapRadius = 21;
    const minX = -21;
    const minZ = -21;
    const rawHiRoad = new Uint8Array(res * res);
    for (let gz = 0; gz < res; gz++) {
      const wz = minZ + (gz / (res - 1)) * mapSize.z;
      for (let gx = 0; gx < res; gx++) {
        const wx = minX + (gx / (res - 1)) * mapSize.x;
        // Paint Av. 60 crossing Calle 35 + crooked raw Calle 35 wiggle
        if (Math.abs(wz - (-6.45)) <= 0.25 && wx >= -10 && wx <= -3) {
          rawHiRoad[gz * res + gx] = 1;
        }
        const crookedX = getCalle35CenterX(wz) + Math.sin(wz * 1.4) * 0.28;
        if (wz >= -13 && wz <= 7 && Math.abs(wx - crookedX) <= 0.22) {
          rawHiRoad[gz * res + gx] = 1;
        }
      }
    }

    const result = normalizeUrbanRoadNetwork(rawHiRoad, {
      res,
      mapCenter,
      mapSize,
      mapRadius,
      workRes: 256,
    });

    // Verify Calle 35 center is road and symmetric width holds both north and south of Av. 60
    for (const wz of [-8.0, -6.45, -4.0, -1.5, 4.0]) {
      const cx = getCalle35CenterX(wz);
      const gz = Math.round(((wz - minZ) / mapSize.z) * (res - 1));
      const gx = Math.round(((cx - minX) / mapSize.x) * (res - 1));
      assert.equal(result.hiRoad[gz * res + gx], 1, `Calle 35 centerline at z=${wz} must be continuous asphalt`);
    }
  });

  it("aligns Av. 66 east, Calle 43, C. 45, C. 45A straight around the rotated Church lot and adjacent Mini-Parque", async () => {
    const {
      getAv66EastCenterZ,
      getCalle43CenterX,
      getCalle45CenterX,
      getCalle45ACenterX,
      isInChurchLot,
      isInChurchMiniPark,
      isInAnyNeighborhoodPark,
    } = await import("../src/world/geometry.js");

    // Rotated church lot center (6.25, 2.25) & corner mini-park center (8.05, 3.05)
    assert.equal(isInChurchLot(6.25, 2.25), true, "Church lot center must be inside rotated church lot");
    assert.equal(isInChurchMiniPark(8.05, 3.05), true, "Mini-park center must be inside corner mini-park");
    assert.equal(isInAnyNeighborhoodPark(8.05, 3.05), true, "Mini-park must be protected as a neighborhood park");
    assert.equal(isInChurchLot(8.05, 3.05), false, "Mini-park must stay distinct from church lot");

    // Street centers must NEVER be inside church lot or mini-park
    assert.equal(isInChurchLot(6.25, getAv66EastCenterZ(6.25)), false, "Av. 66 centerline must stay outside church lot");
    assert.equal(isInChurchMiniPark(8.05, getAv66EastCenterZ(8.05)), false, "Av. 66 centerline must stay outside mini-park");
    assert.equal(isInChurchLot(getCalle43CenterX(2.2), 2.2), false, "Calle 43 centerline must stay outside church lot");
    assert.equal(isInChurchLot(getCalle45CenterX(2.5), 2.5), false, "C. 45 centerline must stay outside church lot");
    assert.equal(isInChurchMiniPark(getCalle45CenterX(2.9), 2.9), false, "C. 45 centerline must stay outside mini-park");
    assert.equal(isInChurchMiniPark(getCalle45ACenterX(3.0), 3.0), false, "C. 45A centerline must stay outside mini-park");

    const res = 256;
    const mapCenter = { x: 0, z: 0 };
    const mapSize = { x: 42, z: 42 };
    const mapRadius = 21;
    const minX = -21;
    const minZ = -21;
    const rawHiRoad = new Uint8Array(res * res);

    const result = normalizeUrbanRoadNetwork(rawHiRoad, {
      res,
      mapCenter,
      mapSize,
      mapRadius,
      workRes: 256,
    });

    const sampleRoad = (wx, wz) => {
      const gx = Math.round(((wx - minX) / mapSize.x) * (res - 1));
      const gz = Math.round(((wz - minZ) / mapSize.z) * (res - 1));
      return result.hiRoad[gz * res + gx];
    };

    // Av. 66 east is unbroken straight asphalt from C. 41 past Iglesia & Mini-Parque to Calle 47
    for (const wx of [2.5, 4.9, 6.25, 7.1, 8.2, 10.5, 12.2]) {
      assert.equal(sampleRoad(wx, getAv66EastCenterZ(wx)), 1, `Av. 66 at x=${wx} must be continuous straight asphalt`);
    }
    // Calle 43, C. 45, C. 45A are continuous straight asphalt
    for (const wz of [-1.0, 2.2, 5.5]) {
      assert.equal(sampleRoad(getCalle43CenterX(wz), wz), 1, `Calle 43 at z=${wz} must be continuous asphalt`);
      assert.equal(sampleRoad(getCalle45CenterX(wz), wz), 1, `C. 45 at z=${wz} must be continuous asphalt`);
    }
    assert.equal(sampleRoad(getCalle45ACenterX(2.5), 2.5), 1, "C. 45A must be continuous asphalt");
    // Church lot & Mini-Parque interiors remain 100% road-free
    assert.equal(sampleRoad(6.25, 2.25), 0, "Church lot interior must never become road");
    assert.equal(sampleRoad(8.05, 3.05), 0, "Mini-park interior must never become road");
  });

  it("keeps Av. 66A, Av. 66B parallel, aligns Vía 207 / Diag. 66 / C. 49 / Av. 68A cleanly, and protects Parque Okayama", async () => {
    const {
      RUTA_207_AV66_X,
      RUTA_207_AV66_Z,
      OKAYAMA_PARK_CENTER,
      isInOkayamaPark,
      isInAnyNeighborhoodPark,
      getAv66EastCenterZ,
      getAv66AEastCenterZ,
      getAv66BEastCenterZ,
      getAv66OkayamaCenterZ,
      getCalle49CenterX,
      getDiag66CenterX,
      getAv68ACenterZ,
      getRuta207SectorCenterX,
    } = await import("../src/world/geometry.js");

    // Exact parallel spacing between Av. 66 and Av. 66A everywhere across the residential block
    for (const wx of [6.5, 8.0, 10.0, 11.2]) {
      const dz = getAv66AEastCenterZ(wx) - getAv66EastCenterZ(wx);
      assert.ok(Math.abs(dz - 2.07) < 1e-6, `Av. 66A must stay strictly parallel to Av. 66 at x=${wx}`);
    }
    // Exact junction of Av. 66 with Ruta 207
    assert.ok(
      Math.abs(getRuta207SectorCenterX(RUTA_207_AV66_Z) - RUTA_207_AV66_X) < 0.02,
      "Av. 66 east endpoint must land dead-center on Ruta 207"
    );
    // Authentic Parque Okayama center protected
    assert.equal(isInOkayamaPark(OKAYAMA_PARK_CENTER.x, OKAYAMA_PARK_CENTER.z), true, "OKAYAMA_PARK_CENTER must be inside Parque Okayama");
    assert.equal(isInAnyNeighborhoodPark(OKAYAMA_PARK_CENTER.x, OKAYAMA_PARK_CENTER.z), true, "Parque Okayama must be protected in isInAnyNeighborhoodPark");

    const res = 256;
    const mapCenter = { x: 0, z: 0 };
    const mapSize = { x: 42, z: 42 };
    const mapRadius = 21;
    const minX = -21;
    const minZ = -21;
    const rawHiRoad = new Uint8Array(res * res);

    const result = normalizeUrbanRoadNetwork(rawHiRoad, {
      res,
      mapCenter,
      mapSize,
      mapRadius,
      workRes: 256,
    });

    const sampleRoad = (wx, wz) => {
      const gx = Math.round(((wx - minX) / mapSize.x) * (res - 1));
      const gz = Math.round(((wz - minZ) / mapSize.z) * (res - 1));
      return result.hiRoad[gz * res + gx];
    };

    // Av. 66 west reaches Ruta 207 unbroken
    for (const wx of [11.8, 12.4, RUTA_207_AV66_X]) {
      assert.equal(sampleRoad(wx, getAv66EastCenterZ(wx)), 1, `Av. 66 must reach Ruta 207 cleanly at x=${wx}`);
    }
    // Av. 66A is unbroken from C. 45 to Ruta 207
    for (const wx of [6.6, 8.2, 10.0, 11.2]) {
      assert.equal(sampleRoad(wx, getAv66AEastCenterZ(wx)), 1, `Av. 66A must be continuous straight asphalt at x=${wx}`);
    }
    // Av. 66B cul-de-sac runs straight into a solid asphalt turnaround bulb (no roundabout island!)
    const {
      AV66B_CUL_DE_SAC,
      BOULEVARD_END_Z,
      DIAG_66_MALEZA_MAX_WIDTH,
      RUTA_207_HALF_WIDTH,
      getBoulevardCenterX,
      isInDiag66MedianIsland,
      isInDiag66UrbanWedge,
      isInRuta207WestMaleza,
    } = await import("../src/world/geometry.js");
    for (const wx of [6.2, 7.2, 8.0]) {
      assert.equal(sampleRoad(wx, getAv66BEastCenterZ(wx)), 1, `Av. 66B stem must be continuous asphalt at x=${wx}`);
    }
    assert.equal(sampleRoad(AV66B_CUL_DE_SAC.x, AV66B_CUL_DE_SAC.z), 1, "Av. 66B cul-de-sac center must be solid asphalt (no roundabout island)");
    assert.equal(sampleRoad(9.18, getAv66BEastCenterZ(9.18)), 0, "Shortened Av. 66B must leave room east of cul-de-sac for houses");
    const westMalezaX = getRuta207SectorCenterX(8.4) - RUTA_207_HALF_WIDTH - 0.22;
    assert.equal(isInRuta207WestMaleza(westMalezaX, 8.4), true, "West-side Ruta 207 maleza embankment must register between Av. 66A and Av. 68");
    assert.equal(sampleRoad(westMalezaX, 8.4), 0, "West-side Ruta 207 maleza embankment must stay road-free");

    // Bulevar C. 39 ends cleanly at the REAL Av. 68 T-junction (no infinite extension past BOULEVARD_END_Z)
    assert.equal(sampleRoad(getBoulevardCenterX(8.2), 8.2), 1, "Bulevar C. 39 must remain open north of Av. 68");
    assert.equal(sampleRoad(getBoulevardCenterX(11.6), 11.6), 0, "Bulevar C. 39 entrance plaza must stop before Río Tiribí canyon");
    assert.ok(BOULEVARD_END_Z >= 9.0 && BOULEVARD_END_Z <= 10.0, "BOULEVARD_END_Z should terminate right at real Av. 68");

    // Authentic Av. 68 continuous asphalt from Parque Los Clavelones past C.35, Bulevar C.39, C.43, C.45 into Ruta 207
    const {
      AV68_BOULEVARD_JUNCTION,
      CLAVELONES_PARK_CENTER,
      SAUCITOS_PARK_CENTER,
      BULEVAR_END_LANDMARK_CENTER,
      PERI_SAN_ANTONIO_CENTER,
      getAv68CenterZ,
      getRioTiribiCenterZ,
      isInClavelonesPark,
      isInSauquitosPark,
      isInBulevarEndLandmark,
      isInPeriSanAntonio,
      isInScoutRiverAccessTrail,
      isInTiribiClearedZone,
      isInTiribiWater,
    } = await import("../src/world/geometry.js");
    for (const wx of [-9.5, -6.2, -3.2, AV68_BOULEVARD_JUNCTION.x, 1.5, 4.0, 6.2]) {
      assert.equal(sampleRoad(wx, getAv68CenterZ(wx)), 1, `Av. 68 must be continuous asphalt at x=${wx}`);
    }
    assert.equal(isInClavelonesPark(CLAVELONES_PARK_CENTER.x, CLAVELONES_PARK_CENTER.z), true, "Clavelones park center must be inside park");
    assert.equal(isInSauquitosPark(SAUCITOS_PARK_CENTER.x, SAUCITOS_PARK_CENTER.z), true, "Saucitos park center must be inside park");
    assert.equal(isInAnyNeighborhoodPark(CLAVELONES_PARK_CENTER.x, CLAVELONES_PARK_CENTER.z), true, "Clavelones must be protected as a neighborhood park");
    assert.equal(isInAnyNeighborhoodPark(SAUCITOS_PARK_CENTER.x, SAUCITOS_PARK_CENTER.z), true, "Saucitos must be protected as a neighborhood park");
    assert.equal(sampleRoad(CLAVELONES_PARK_CENTER.x, CLAVELONES_PARK_CENTER.z), 0, "Clavelones interior must stay road-free");
    assert.equal(sampleRoad(SAUCITOS_PARK_CENTER.x, SAUCITOS_PARK_CENTER.z), 0, "Saucitos interior must stay road-free");
    assert.equal(isInBulevarEndLandmark(BULEVAR_END_LANDMARK_CENTER.x, BULEVAR_END_LANDMARK_CENTER.z), true, "Bulevar end landmark center must be inside footprint");
    assert.equal(sampleRoad(BULEVAR_END_LANDMARK_CENTER.x, BULEVAR_END_LANDMARK_CENTER.z), 1, "Bulevar end entrance plaza center must be flush asphalt with Av. 68");
    assert.equal(isInScoutRiverAccessTrail(-1.36, 10.65), true, "Scout river access trail beside center tree must be walkable");
    assert.equal(isInPeriSanAntonio(PERI_SAN_ANTONIO_CENTER.x, PERI_SAN_ANTONIO_CENTER.z), true, "Peri • San Antonio center must be inside supermarket footprint");
    assert.equal(sampleRoad(PERI_SAN_ANTONIO_CENTER.x, PERI_SAN_ANTONIO_CENTER.z), 0, "Peri • San Antonio supermarket must stay road-free");
    assert.equal(isInTiribiWater(-1.03, getRioTiribiCenterZ(-1.03)), true, "Río Tiribí water centerline must register south of superhero building");
    assert.ok(getRioTiribiCenterZ(-1.03) >= 12.8, "Río Tiribí must be shifted south behind Bulevar C. 39");
    assert.equal(isInTiribiClearedZone(-1.03, 13.5), true, "Dense brown-roof houses south of Río Tiribí must be cleared");
    assert.equal(isInTiribiClearedZone(-1.03, 10.1), false, "Thin single house row south of Av. 68 must stay preserved");
    assert.equal(isInTiribiClearedZone(9.2, getRioTiribiCenterZ(9.2)), true, "Houses overlapping Río Tiribí near Diag. 66 must be cleared");
    assert.equal(isInClavelonesPark(-8.82, 8.45), true, "Former C. 35 dead-end stub must belong to Parque Clavelones");
    assert.equal(sampleRoad(-8.82, 8.45), 0, "Former C. 35 dead-end stub south of Av. 68 must be road-free");

    // Interior of residential house block midway between Av. 66 and Av. 66A stays 100% road-free
    for (const wx of [7.5, 9.5, 11.0]) {
      const midZ = (getAv66EastCenterZ(wx) + getAv66AEastCenterZ(wx)) * 0.5;
      assert.equal(sampleRoad(wx, midZ), 0, `House block between Av. 66 and Av. 66A must stay road-free at x=${wx}`);
    }
    // South-bending Diag. 66 with narrow maleza strip hugging Ruta 207 -> widening buildable urban wedge (Opción 2A)
    for (const wz of [6.0, 7.2, 8.6, 10.5, 12.5, 14.2]) {
      const r207x = getRuta207SectorCenterX(wz);
      const diagX = getDiag66CenterX(wz);
      const malezaX = r207x + RUTA_207_HALF_WIDTH + 0.04 + Math.min(0.45, DIAG_66_MALEZA_MAX_WIDTH * 0.5);
      assert.equal(sampleRoad(r207x, wz), 1, `Ruta 207 must be continuous asphalt at z=${wz}`);
      assert.equal(sampleRoad(diagX, wz), 1, `Diag. 66 must be continuous asphalt at z=${wz}`);
      assert.equal(isInDiag66MedianIsland(malezaX, wz), true, `Maleza embankment hugging Ruta 207 must be protected at z=${wz}`);
      assert.equal(sampleRoad(malezaX, wz), 0, `Maleza embankment between Ruta 207 and Diag. 66 must remain open at z=${wz}`);
    }
    assert.equal(isInDiag66UrbanWedge(9.22, 11.95, 0.2), true, "Widening Diag. 66 wedge must allow Option 2A houses & comercios");
    assert.equal(sampleRoad(9.22, 11.95), 0, "Diag. 66 urban wedge interior must stay road-free");
    assert.ok(RUTA_207_HALF_WIDTH >= 0.36 && RUTA_207_HALF_WIDTH > UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH, "Vía 207 widened arterial width must exceed residential side streets");
    assert.equal(isInDiag66MedianIsland(getRuta207SectorCenterX(8.0) + RUTA_207_HALF_WIDTH + 0.03, 8.0), true, "East Diag. 66 sidewalk-free bank must sit flush outside widened Vía 207");
    assert.equal(isInRuta207WestMaleza(getRuta207SectorCenterX(8.4) - RUTA_207_HALF_WIDTH - 0.03, 8.4), true, "West Av. 66A–68 sidewalk-free bank must sit flush outside widened Vía 207");
    // Opción A: no forced phantom diagonal asphalt cut across the house block between C. 45A and Vía 207
    assert.equal(sampleRoad(11.1, 1.0), 0, "House block east of C. 45A must not be sliced by forced phantom cuts");
    // Av. 66 East (south of Parque Okayama), C. 49, and Av. 68A are unbroken asphalt
    for (const wx of [14.5, 15.6]) {
      assert.equal(sampleRoad(wx, getAv66OkayamaCenterZ(wx)), 1, `Av. 66 East south of Parque Okayama must be asphalt at x=${wx}`);
    }
    for (const wz of [-1.5, 0.5, 3.0, 6.0]) {
      assert.equal(sampleRoad(getCalle49CenterX(wz), wz), 1, `C. 49 must be continuous asphalt at z=${wz}`);
    }
    assert.equal(sampleRoad(14.5, getAv68ACenterZ(14.5)), 1, "Av. 68A must be continuous asphalt");
    // Parque Okayama interior remains 100% road-free & north-edge strip stays free of park/road overlap
    assert.equal(sampleRoad(OKAYAMA_PARK_CENTER.x, OKAYAMA_PARK_CENTER.z), 0, "Parque Okayama interior must never become asphalt");
    const {
      getAv62CenterZ,
      getAv62ACenterZ,
      getCalle45ACenterX,
      getCalle47CenterX,
      isInOkayamaNorthRow,
      isInCalle47Via207Block,
    } = await import("../src/world/geometry.js");
    for (const wx of [12.0, 14.5, 16.0, 17.5, 18.6]) {
      assert.equal(sampleRoad(wx, getAv62CenterZ(wx)), 1, `Av. 62 must run continuously from dead-end across Parque Okayama north edge at x=${wx}`);
    }
    for (const wx of [9.5, 12.0, 14.9]) {
      assert.equal(sampleRoad(wx, getAv62ACenterZ(wx)), 1, `Av. 62A must stay straight continuous asphalt at x=${wx}`);
    }
    for (const wz of [-5.8, -4.5, -2.8, -0.5, 1.0, 3.0]) {
      assert.equal(sampleRoad(getCalle47CenterX(wz), wz), 1, `Aligned Calle 47 must run continuously north to Av. 60 at z=${wz}`);
    }
    for (const wz of [-5.8, -4.8, -3.2]) {
      assert.equal(sampleRoad(getCalle45ACenterX(wz), wz), 1, `C. 45A must run continuously north to Av. 60 at z=${wz}`);
      assert.equal(sampleRoad(getRuta207SectorCenterX(wz), wz), 1, `Vía 207 must extend continuously north to Av. 60 at z=${wz}`);
    }
    const {
      getAv56NeCenterZ,
      getAv58NeCenterZ,
      getAv58ANeCenterZ,
      getAv60EastCenterZ,
      getCalle41NorthCenterX,
      getCalle45ANorthCenterX,
    } = await import("../src/world/geometry.js");
    for (const wx of [1.48, 3.88, 7.56, 9.85, 12.30, 15.74, 18.25]) {
      assert.equal(sampleRoad(wx, getAv60EastCenterZ(wx)), 1, `Av. 60 east must stay straight and unbroken at x=${wx}`);
    }
    const expectedAv60 = (wx) => -6.00 + -0.094 * (wx - 1.48);
    for (const wx of [1.48, 7.56, 12.30, 16.31, 18.35]) {
      assert.ok(Math.abs(getAv60EastCenterZ(wx) - expectedAv60(wx)) < 0.005, `Av. 60 east must remain collinear at x=${wx}`);
    }
    for (const wz of [-6.20, -6.00, -5.85, -5.60, -5.20, -4.60]) {
      assert.equal(sampleRoad(3.87, wz), 1, `C. 41 south must connect cleanly into Av. 60 without sidewalk gap at z=${wz}`);
    }
    assert.equal(sampleRoad(getBoulevardCenterX(-18.8), -18.8), 1, "Bulevar C. 39 must extend north to the circular map rim");
    for (const wx of [4.0, 8.0, 11.5]) {
      assert.equal(sampleRoad(wx, getAv56NeCenterZ(wx)), 1, `Av. 56 NE must be continuous asphalt at x=${wx}`);
    }
    for (const wx of [4.0, 7.0, 10.0]) {
      assert.equal(sampleRoad(wx, getAv58NeCenterZ(wx)), 1, `Av. 58 NE must be continuous asphalt at x=${wx}`);
    }
    for (const wx of [5.0, 12.0, 15.5]) {
      assert.equal(sampleRoad(wx, getAv58ANeCenterZ(wx)), 1, `Av. 58A NE must be continuous asphalt at x=${wx}`);
    }
    for (const wz of [-14.0, -17.5]) {
      assert.equal(sampleRoad(getCalle41NorthCenterX(wz), wz), 1, `C. 41 north must be continuous asphalt at z=${wz}`);
    }
    assert.equal(sampleRoad(getCalle45ANorthCenterX(-11.5), -11.5), 1, "C. 45A north must be continuous asphalt");

    // Verify uniform residential road width (~0.49 full) across NE avenues
    const measureVertWidth = (wx, cz) => {
      let px = 0;
      for (let gz = 0; gz < res; gz++) {
        const wz = minZ + (gz / (res - 1)) * mapSize.z;
        if (Math.abs(wz - cz) > 0.85) continue;
        const gx = Math.round(((wx - minX) / mapSize.x) * (res - 1));
        if (result.hiRoad[gz * res + gx] === 1) px++;
      }
      return px * (mapSize.z / (res - 1));
    };
    for (const [name, wx, cz] of [
      ["Av. 56", 3.2, getAv56NeCenterZ(3.2)],
      ["Av. 58", 7.0, getAv58NeCenterZ(7.0)],
      ["Av. 58A", 12.0, getAv58ANeCenterZ(12.0)],
      ["Av. 60 east", 15.0, getAv60EastCenterZ(15.0)],
    ]) {
      const w = measureVertWidth(wx, cz);
      assert.ok(
        Math.abs(w - UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH * 2) < 0.22,
        `${name} width should match uniform residential width (~${(UNIFORM_RESIDENTIAL_ROAD_HALF_WIDTH * 2).toFixed(2)}), got ${w.toFixed(2)}`
      );
    }

    assert.equal(isInOkayamaNorthRow(17.92, -2.50), true, "Shifted north-edge house strip behind aligned Av. 62 must be buildable");
    assert.equal(isInOkayamaPark(17.92, -2.50), false, "Parque Okayama lawn must stop south of north-edge house row");
    assert.equal(sampleRoad(17.92, -2.50), 0, "North-edge house strip must stay road-free");
    assert.equal(isInOkayamaPark(17.20, -1.60), true, "Extended Parque Okayama lawn must now cover the shifted northern zone");
    assert.equal(isInCalle47Via207Block(14.02, 1.30), true, "Calle 47 <-> Vía 207 corridor must be reserved for street-aligned houses");

    // Compacted Río Tiribí corridor & newly restored TerraPrinter parks (Arpoza, Villa Peperonni, Av. 66B pocket, West pockets)
    const {
      ARPOZA_PARK_CENTER,
      BOSQUE_TRES_PARK_CENTER,
      AV66B_POCKET_CENTER,
      WEST_POCKET_CENTERS,
      RIO_TIRIBI_HALF_WIDTH,
      isInArpozaPark,
      isInBosqueTresPark,
      isInAv66bPocketPark,
      isInWestPocketParks,
      isInTiribiRiverCorridor,
      isPointOnArpozaWalkway,
    } = await import("../src/world/geometry.js");

    const rzMid = getRioTiribiCenterZ(-5.0);
    assert.equal(isInTiribiRiverCorridor(-5.0, rzMid + RIO_TIRIBI_HALF_WIDTH + 0.40), true, "Narrowed south riparian bank remains inside corridor");
    assert.equal(isInTiribiRiverCorridor(-5.0, rzMid + RIO_TIRIBI_HALF_WIDTH + 0.55), false, "Southern corridor must stop ~0.48u beyond water edge without spilling into Los Dorados");

    assert.equal(isInArpozaPark(ARPOZA_PARK_CENTER.x, ARPOZA_PARK_CENTER.z), true, "Parque Arpoza center must register inside park");
    assert.equal(isInAnyNeighborhoodPark(ARPOZA_PARK_CENTER.x, ARPOZA_PARK_CENTER.z), true, "Parque Arpoza must be protected");
    assert.equal(isPointOnArpozaWalkway(-3.20, -14.48), true, "Arpoza central walkway junction must register");
    assert.equal(sampleRoad(ARPOZA_PARK_CENTER.x, ARPOZA_PARK_CENTER.z), 0, "Parque Arpoza must stay road-free");

    assert.equal(isInBosqueTresPark(BOSQUE_TRES_PARK_CENTER.x, BOSQUE_TRES_PARK_CENTER.z), true, "Parque Villa Peperonni center must register");
    assert.equal(isInAnyNeighborhoodPark(BOSQUE_TRES_PARK_CENTER.x, BOSQUE_TRES_PARK_CENTER.z), true, "Parque Villa Peperonni must be protected");
    assert.equal(sampleRoad(BOSQUE_TRES_PARK_CENTER.x, BOSQUE_TRES_PARK_CENTER.z), 0, "Parque Villa Peperonni must stay road-free");

    assert.equal(isInAv66bPocketPark(AV66B_POCKET_CENTER.x, AV66B_POCKET_CENTER.z), true, "Av. 66B pocket center must register");
    assert.equal(isInAnyNeighborhoodPark(AV66B_POCKET_CENTER.x, AV66B_POCKET_CENTER.z), true, "Av. 66B pocket must be protected");
    assert.equal(sampleRoad(AV66B_POCKET_CENTER.x, AV66B_POCKET_CENTER.z), 0, "Av. 66B pocket must stay road-free");

    for (const wp of WEST_POCKET_CENTERS) {
      assert.equal(isInWestPocketParks(wp.x, wp.z), true, `West green pocket ${wp.id} must register`);
      assert.equal(isInAnyNeighborhoodPark(wp.x, wp.z), true, `West green pocket ${wp.id} must be protected`);
      assert.equal(sampleRoad(wp.x, wp.z), 0, `West green pocket ${wp.id} must stay road-free`);
    }
  });

  it("Bulevar C. 39 entrance matches boulevard width and median islands break cleanly at cross-streets", async () => {
    const {
      BOULEVARD_END_ENTRANCE_HALF_WIDTH,
      BOULEVARD_MEDIAN_HALF_WIDTH,
      computeBoulevardMedianSegments,
    } = await import("../src/world/geometry.js");
    assert.equal(
      BOULEVARD_END_ENTRANCE_HALF_WIDTH,
      BOULEVARD_ROAD_HALF_WIDTH,
      "Río Tiribí dead-end entrance half-width must match Bulevar C. 39 exactly"
    );
    assert.ok(
      BOULEVARD_MEDIAN_HALF_WIDTH > 0.05 && BOULEVARD_MEDIAN_HALF_WIDTH < 0.088,
      "Bulevar median half-width must be slightly narrower than old 0.088 painted strip"
    );

    const fakeAvenues = [-6.0, 2.0, 4.0];
    const segs = computeBoulevardMedianSegments(
      (_bx, wz) => fakeAvenues.some((az) => Math.abs(wz - az) < 0.2),
      { startZ: -10.0, endZ: 8.8, step: 0.08, gapPad: 0.4, minLen: 0.5 }
    );
    assert.equal(segs.length, 4, "Three avenue crossings must break the boulevard median into four segments");
    for (const seg of segs) {
      assert.ok(seg.len >= 0.5);
      for (const az of fakeAvenues) {
        assert.ok(
          seg.zEnd <= az - 0.35 || seg.zStart >= az + 0.35,
          `Median segment [${seg.zStart.toFixed(2)}, ${seg.zEnd.toFixed(2)}] must stay clear of avenue at z=${az}`
        );
      }
    }

    const { sampleBoulevardMedianCapsulePoints } = await import("../src/world/geometry.js");
    const capPts = sampleBoulevardMedianCapsulePoints(-2.0, 2.0, BOULEVARD_MEDIAN_HALF_WIDTH, 16);
    const minZ = Math.min(...capPts.map((p) => p.z));
    const maxZ = Math.max(...capPts.map((p) => p.z));
    assert.ok(
      minZ < -2.0 - BOULEVARD_MEDIAN_HALF_WIDTH * 0.9,
      `North semicircular cap must protrude strictly outward past zStart (-2.0); got minZ=${minZ.toFixed(3)}`
    );
    assert.ok(
      maxZ > 2.0 + BOULEVARD_MEDIAN_HALF_WIDTH * 0.9,
      `South semicircular cap must protrude strictly outward past zEnd (2.0); got maxZ=${maxZ.toFixed(3)}`
    );
  });

  it("keeps Av. 68 strictly ruler-straight from C. 35 to Vía 207 with uniform width and open north T-junctions", async () => {
    const { AV68_POLYLINE, AV68_SLOPE, getAv68CenterZ, getCalle35CenterX, getCalle43CenterX, getCalle45CenterX } =
      await import("../src/world/geometry.js");

    // 1) Every polyline vertex on Av. 68 must be strictly collinear (zero bends/dog-legs!)
    for (const [vx, vz] of AV68_POLYLINE) {
      assert.ok(
        Math.abs(vz - getAv68CenterZ(vx)) < 1e-5,
        `Av. 68 vertex (${vx}, ${vz}) drifted from ruler-straight line (expected ${getAv68CenterZ(vx).toFixed(5)})`
      );
    }

    // 2) Normalized road network removes crooked legacy Av. 68 bends while keeping C. 35A, C. 37, C. 37A, C. 41, C. 43, C. 45 open
    const res = 256;
    const mapCenter = { x: 0, z: 0 };
    const mapSize = { x: 42, z: 42 };
    const mapRadius = 21;
    const minX = -21;
    const minZ = -21;
    const rawHiRoad = new Uint8Array(res * res);
    for (let gz = 0; gz < res; gz++) {
      const wz = minZ + (gz / (res - 1)) * mapSize.z;
      for (let gx = 0; gx < res; gx++) {
        const wx = minX + (gx / (res - 1)) * mapSize.x;
        // Simulate old crooked Av. 68 S-bend north of true line + C. 35A / C. 37 / C. 37A residential cross-streets
        if (wx >= -10.5 && wx <= 7.5 && Math.abs(wz - (getAv68CenterZ(wx) - 0.35 * Math.sin((wx + 1) * 0.5))) <= 0.25) {
          rawHiRoad[gz * res + gx] = 1;
        }
        // Synthetic C. 35A, C. 37, C. 37A descending from Av. 66 toward Av. 68 along -0.215 slope
        if (wz >= 2.0 && wz <= getAv68CenterZ(wx) + 0.1) {
          for (const baseX of [-5.85, -4.25, -2.15]) {
            const cx = baseX + -0.215 * (wz - 5.6);
            if (Math.abs(wx - cx) <= 0.24) rawHiRoad[gz * res + gx] = 1;
          }
        }
      }
    }

    const result = normalizeUrbanRoadNetwork(rawHiRoad, {
      res,
      mapCenter,
      mapSize,
      mapRadius,
      workRes: 256,
    });
    const sampleRoad = (wx, wz) => {
      const gx = Math.round(((wx - minX) / mapSize.x) * (res - 1));
      const gz = Math.round(((wz - minZ) / mapSize.z) * (res - 1));
      return result.hiRoad[gz * res + gx];
    };

    const invNorm = 1 / Math.hypot(1, AV68_SLOPE);
    const nx = AV68_SLOPE * invNorm;
    const nz = -invNorm;

    // Centerline asphalt continuous all the way from C. 35 (-8.78) to Vía 207 (7.64)
    for (const wx of [-8.78, -7.2, -5.5, -3.5, -1.03, 0.86, 2.0, 2.93, 3.9, 4.87, 6.2, 7.4]) {
      const wz = getAv68CenterZ(wx);
      assert.equal(sampleRoad(wx, wz), 1, `Av. 68 centerline at x=${wx} must be continuous asphalt`);
    }

    // Mid-block curbs strictly uniform (outside roadHalfWidth + 0.18 must be sidewalk/lot, NOT crooked asphalt!)
    for (const wx of [-7.8, 1.9, 3.9, 6.1]) {
      const wz = getAv68CenterZ(wx);
      assert.equal(
        sampleRoad(wx + nx * 0.48, wz + nz * 0.48),
        0,
        `North curb at mid-block x=${wx} must be clean non-asphalt`
      );
      assert.equal(
        sampleRoad(wx - nx * 0.48, wz - nz * 0.48),
        0,
        `South curb at mid-block x=${wx} must be clean non-asphalt`
      );
    }

    // C. 35, C. 35A, C. 37, C. 37A, C. 41, Calle 43, C. 45 all open cleanly into Av. 68's north edge
    const c35AtAv68 = getCalle35CenterX(7.88);
    assert.equal(sampleRoad(c35AtAv68, 7.88 - 0.35), 1, "C. 35 must open cleanly into Av. 68");
    for (const baseX of [-5.85, -4.25, -2.15]) {
      const approxZ = getAv68CenterZ(baseX - 0.5);
      const cx = baseX + -0.215 * (approxZ - 0.35 - 5.6);
      assert.equal(sampleRoad(cx, approxZ - 0.35), 1, `West cross-street near x=${cx.toFixed(2)} must stay open into Av. 68`);
    }
    assert.equal(sampleRoad(getCalle43CenterX(9.9), 9.9), 1, "Calle 43 must open cleanly into Av. 68");
    assert.equal(sampleRoad(getCalle45CenterX(10.3), 10.3), 1, "C. 45 must open cleanly into Av. 68");
  });

  it("carves the Bulevar C. 39 south entrance plaza flush into the road SDF while keeping flanking buildings protected", async () => {
    const {
      AV68_BOULEVARD_JUNCTION,
      AV68_SLOPE,
      getAv68CenterZ,
      getBulevarEndPlazaSignedDist,
    } = await import("../src/world/geometry.js");

    const ox = AV68_BOULEVARD_JUNCTION.x;
    const oz = getAv68CenterZ(ox) + 0.34;
    const avRotY = -Math.atan2(AV68_SLOPE, 1.0);
    const cosR = Math.cos(avRotY);
    const sinR = Math.sin(avRotY);
    const toWorld = (lx, lz) => [ox + lx * cosR + lz * sinR, oz - lx * sinR + lz * cosR];

    // Inside plaza entrance (right south of Av. 68 & beside center tree island)
    const [cx, cz] = toWorld(0.0, 0.30);
    assert.ok(getBulevarEndPlazaSignedDist(cx, cz) < -0.5, "Center of Bulevar south entrance plaza must be strictly inside road carve");

    // Flanking buildings (SuperHungry at lx=+1.2, yellow corner house at lx=-1.2) must stay outside road carve
    const [shX, shZ] = toWorld(1.2, 0.5);
    const [yhX, yhZ] = toWorld(-1.2, 0.5);
    assert.ok(getBulevarEndPlazaSignedDist(shX, shZ) > 0.4, "SuperHungry footprint must stay outside plaza road carve");
    assert.ok(getBulevarEndPlazaSignedDist(yhX, yhZ) > 0.4, "Yellow corner house footprint must stay outside plaza road carve");

    // Verify normalizeUrbanRoadNetwork produces continuous asphalt from Av. 68 into the plaza
    const res = 256;
    const mapCenter = { x: 0, z: 0 };
    const mapSize = { x: 42, z: 42 };
    const mapRadius = 21;
    const minX = -21;
    const minZ = -21;
    const rawHiRoad = new Uint8Array(res * res);
    const result = normalizeUrbanRoadNetwork(rawHiRoad, { res, mapCenter, mapSize, mapRadius, workRes: 256 });
    const sampleRoad = (wx, wz) => {
      const gx = Math.round(((wx - minX) / mapSize.x) * (res - 1));
      const gz = Math.round(((wz - minZ) / mapSize.z) * (res - 1));
      return result.hiRoad[gz * res + gx];
    };

    const [pMidX, pMidZ] = toWorld(0.0, 0.5);
    assert.equal(sampleRoad(pMidX, pMidZ), 1, "Bulevar south entrance plaza must be real asphalt (avgRoadY) in normalized road mask");
    assert.equal(sampleRoad(shX, shZ), 0, "SuperHungry building lot must remain sidewalk/non-road");
    assert.equal(sampleRoad(yhX, yhZ), 0, "Yellow corner house lot must remain sidewalk/non-road");
  });
});


