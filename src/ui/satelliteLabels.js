import * as THREE from "three";
import { MINI_PLANCHE, NORTH_PLAYGROUND, DEFAULT_GROUND_Y, NAV_RES } from "../config/constants.js";
import {
  ARPOZA_PARK_CENTER,
  AV62_SLOPE,
  AV62A_SLOPE,
  AV66B_POCKET_CENTER,
  AV66_EAST_SLOPE,
  BOSQUE_TRES_PARK_CENTER,
  CALLE_47_SLOPE,
  CLAVELONES_PARK_CENTER,
  OKAYAMA_PARK_CENTER,
  PARQUE_BAMBOO_CENTER,
  PARQUE_LOS_DORADOS_CENTER,
  PERI_SAN_ANTONIO_CENTER,
  SALON_COMUNAL_LOS_DORADOS_CENTER,
  SAUCITOS_PARK_CENTER,
  WEST_POCKET_CENTERS,
  getAv11CenterZ,
  getAv56NeCenterZ,
  getAv58NeCenterZ,
  getAv58ANeCenterZ,
  getAv60EastCenterZ,
  getAv62CenterZ,
  getAv62ACenterZ,
  getAv68CenterZ,
  getBoulevardCenterX,
  getCalle35CenterX,
  getAv66EastCenterZ,
  getAv66AEastCenterZ,
  getAv66BEastCenterZ,
  getAv66CEastCenterZ,
  getAv66OkayamaCenterZ,
  getAv68ACenterZ,
  getCalle41NorthCenterX,
  getCalle43CenterX,
  getCalle45CenterX,
  getCalle45ACenterX,
  getCalle45ANorthCenterX,
  getCalle47CenterX,
  getCalle49CenterX,
  getCalle49ACenterX,
  getRioTiribiCenterZ,
  getRuta207SectorCenterX,
  getDiag66CenterX,
} from "../world/geometry.js";

/**
 * Curated cartographic labels for El Bosque (San Francisco de Dos Ríos, San José, CR),
 * shown exclusively in 90° Satellite View with clean, subtle Google-Maps-inspired typography.
 *
 * Tiers control progressive reveal by camera zoom (smaller zoom = closer to ground):
 *  - tier 1: Primary arteries & main landmarks (visible from full-map overview down to street level)
 *  - tier 2: Secondary neighborhood streets & avenues (fade in at medium/close zoom)
 *  - tier 3: Fine park sub-areas (fade in only when zoomed close into Parque El Bosque)
 */

export const SATELLITE_MAP_LABELS = [
  // --- TIER 1: PRIMARY LANDMARKS & MAIN ARTERIES ---
  {
    id: "poi-parque-el-bosque",
    text: "Parque El Bosque",
    kind: "park",
    tier: 1,
    x: -2.95,
    z: -2.35,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-iglesia-el-bosque",
    text: "Iglesia El Bosque",
    kind: "landmark",
    tier: 1,
    x: 5.95,
    z: 1.45,
    maxZoom: 2.1,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-capilla-santa-maria",
    text: "Capilla Católica Santa María",
    kind: "landmark",
    tier: 3,
    x: 6.26,
    z: 2.68,
    maxZoom: 0.36,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-parque-del-grafitti",
    text: "Parque del Grafitti",
    kind: "park",
    tier: 2,
    x: 8.65,
    z: 2.45,
    maxZoom: 1.15,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-parque-el-bosque-2",
    text: "Parque El Bosque 2",
    kind: "park",
    tier: 3,
    x: 8.55,
    z: 3.05,
    maxZoom: 0.72,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-parque-villa-peperonni",
    text: "Parque Villa Peperonni",
    kind: "park",
    tier: 2,
    x: BOSQUE_TRES_PARK_CENTER.x,
    z: BOSQUE_TRES_PARK_CENTER.z,
    maxZoom: 1.85,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-parque-okayama",
    text: "Parque Okayama",
    kind: "park",
    tier: 1,
    x: OKAYAMA_PARK_CENTER.x,
    z: OKAYAMA_PARK_CENTER.z,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-parque-clavelones",
    text: "Parque Clavelones",
    kind: "park",
    tier: 1,
    x: CLAVELONES_PARK_CENTER.x,
    z: CLAVELONES_PARK_CENTER.z,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-parque-los-saucitos",
    text: "Parque Los Saucitos",
    kind: "park",
    tier: 1,
    x: SAUCITOS_PARK_CENTER.x,
    z: SAUCITOS_PARK_CENTER.z,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-peri-san-antonio",
    text: "Peri • San Antonio",
    kind: "market",
    tier: 1,
    x: PERI_SAN_ANTONIO_CENTER.x,
    z: PERI_SAN_ANTONIO_CENTER.z,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-impact-global",
    text: "Impact Global",
    kind: "landmark",
    tier: 1,
    x: -2.55,
    z: 16.10,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-salon-comunal-los-dorados",
    text: "Salón Comunal Los Dorados",
    kind: "landmark",
    tier: 1,
    x: SALON_COMUNAL_LOS_DORADOS_CENTER.x,
    z: SALON_COMUNAL_LOS_DORADOS_CENTER.z,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-parque-los-dorados",
    text: "Parque Los Dorados",
    kind: "park",
    tier: 1,
    x: PARQUE_LOS_DORADOS_CENTER.x,
    z: PARQUE_LOS_DORADOS_CENTER.z,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-parque-bamboo",
    text: "Parque Bamboo",
    kind: "park",
    tier: 1,
    x: PARQUE_BAMBOO_CENTER.x,
    z: PARQUE_BAMBOO_CENTER.z,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-residencial-el-bosque",
    text: "Residencial El Bosque",
    kind: "neighborhood",
    tier: 2,
    x: 2.35,
    z: 5.55,
    maxZoom: 1.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-parque-arpoza",
    text: "Parque Arpoza",
    kind: "park",
    tier: 1,
    x: ARPOZA_PARK_CENTER.x,
    z: ARPOZA_PARK_CENTER.z,
    maxZoom: 2.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-parque-c29a",
    text: "Parque C. 29A",
    kind: "park",
    tier: 2,
    x: -14.2,
    z: -14.6,
    maxZoom: 1.65,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-parque-c31",
    text: "Parque C. 31",
    kind: "park",
    tier: 2,
    x: WEST_POCKET_CENTERS[0].x,
    z: WEST_POCKET_CENTERS[0].z,
    maxZoom: 1.45,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-area-verde-av66b",
    text: "Área Verde Av. 66B",
    kind: "park",
    tier: 3,
    x: AV66B_POCKET_CENTER.x,
    z: AV66B_POCKET_CENTER.z,
    maxZoom: 0.95,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-rio-tiribi",
    text: "Río Tiribí",
    kind: "water",
    tier: 1,
    x: -4.0,
    z: getRioTiribiCenterZ(-4.0),
    dx: 1.0,
    dz: 0.18,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c39-park",
    text: "Bulevar C. 39",
    kind: "boulevard",
    tier: 1,
    x: getBoulevardCenterX(-2.2),
    z: -2.2,
    dx: -0.11,
    dz: 1.0,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c39-north",
    text: "C. 39",
    kind: "boulevard",
    tier: 2,
    x: getBoulevardCenterX(-11.2),
    z: -11.2,
    dx: 0.02,
    dz: 1.0,
    maxZoom: 1.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c39-south",
    text: "C. 39",
    kind: "boulevard",
    tier: 2,
    x: getBoulevardCenterX(6.2),
    z: 6.2,
    dx: -0.23,
    dz: 1.0,
    maxZoom: 1.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av60-park",
    text: "Av. 60",
    kind: "road",
    tier: 1,
    x: -2.6,
    z: -6.0,
    dx: 1.0,
    dz: 0.0,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-av60-east",
    text: "Av. 60",
    kind: "road",
    tier: 2,
    x: 13.8,
    z: getAv60EastCenterZ(13.8),
    dx: 1.0,
    dz: 0.0,
    maxZoom: 1.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av60-west",
    text: "Av. 60",
    kind: "road",
    tier: 2,
    x: -11.4,
    z: -6.5,
    dx: 1.0,
    dz: 0.1,
    maxZoom: 1.3,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-av66-park",
    text: "Av. 66",
    kind: "road",
    tier: 1,
    x: -3.2,
    z: 1.78,
    dx: 1.0,
    dz: 0.115,
    maxZoom: 2.35,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-av66-east",
    text: "Av. 66",
    kind: "road",
    tier: 2,
    x: 8.2,
    z: getAv66EastCenterZ(8.2),
    dx: 1.0,
    dz: AV66_EAST_SLOPE,
    maxZoom: 1.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av66-okayama",
    text: "Av. 66",
    kind: "road",
    tier: 2,
    x: 15.5,
    z: getAv66OkayamaCenterZ(15.5),
    dx: 1.0,
    dz: 0.495,
    maxZoom: 1.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-via-207-north",
    text: "Vía 207",
    kind: "boulevard",
    tier: 1,
    x: getRuta207SectorCenterX(-0.15),
    z: -0.15,
    dx: -0.52,
    dz: 1.0,
    maxZoom: 2.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-ruta-207-south",
    text: "Ruta Nacional Secundaria 207",
    kind: "boulevard",
    tier: 1,
    x: getRuta207SectorCenterX(7.15),
    z: 7.15,
    dx: -0.803,
    dz: 1.0,
    maxZoom: 2.05,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-diag-66-upper",
    text: "Diag. 66",
    kind: "road",
    tier: 3,
    x: getDiag66CenterX(5.75),
    z: 5.75,
    dx: -0.28,
    dz: 1.0,
    maxZoom: 0.65,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-diag-66-lower",
    text: "Diag. 66",
    kind: "road",
    tier: 2,
    x: getDiag66CenterX(11.40),
    z: 11.40,
    dx: -0.26,
    dz: 1.0,
    maxZoom: 1.65,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c35-park",
    text: "C. 35",
    kind: "road",
    tier: 1,
    x: getCalle35CenterX(-2.2),
    z: -2.2,
    dx: -0.116,
    dz: 1.0,
    maxZoom: 2.2,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c35-north",
    text: "C. 35",
    kind: "road",
    tier: 2,
    x: getCalle35CenterX(-8.6),
    z: -8.6,
    dx: -0.116,
    dz: 1.0,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c35-south",
    text: "C. 35",
    kind: "road",
    tier: 2,
    x: getCalle35CenterX(5.8),
    z: 5.8,
    dx: -0.233,
    dz: 1.0,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c43-mid",
    text: "Calle 43",
    kind: "road",
    tier: 1,
    x: getCalle43CenterX(-1.0),
    z: -1.0,
    dx: -0.275,
    dz: 1.0,
    maxZoom: 2.1,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c43-south",
    text: "Calle 43",
    kind: "road",
    tier: 2,
    x: getCalle43CenterX(6.4),
    z: 6.4,
    dx: -0.275,
    dz: 1.0,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: false,
  },

  // --- TIER 2: SECONDARY AVENUES & STREETS ---
  {
    id: "poi-parque-la-copa",
    text: "Parque La Copa",
    kind: "park",
    tier: 3,
    x: ARPOZA_PARK_CENTER.x,
    z: ARPOZA_PARK_CENTER.z + 0.56,
    maxZoom: 0.95,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av56-east",
    text: "Av. 56",
    kind: "road",
    tier: 2,
    x: 3.45,
    z: getAv56NeCenterZ(3.45),
    dx: 1.0,
    dz: 0.082,
    maxZoom: 1.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av56-ne",
    text: "Av. 56",
    kind: "road",
    tier: 2,
    x: 8.15,
    z: getAv56NeCenterZ(8.15),
    dx: 1.0,
    dz: 0.082,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av58-west",
    text: "Av. 58",
    kind: "road",
    tier: 2,
    x: -5.4,
    z: -13.0,
    dx: 1.0,
    dz: 0.06,
    maxZoom: 1.35,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-av58-east",
    text: "Av. 58",
    kind: "road",
    tier: 2,
    x: 6.85,
    z: getAv58NeCenterZ(6.85),
    dx: 1.0,
    dz: 0.067,
    maxZoom: 1.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av58a-west",
    text: "Av. 58A",
    kind: "road",
    tier: 2,
    x: -3.2,
    z: -9.5,
    dx: 1.0,
    dz: 0.06,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-av58a-east",
    text: "Av. 58A",
    kind: "road",
    tier: 2,
    x: 5.4,
    z: getAv58ANeCenterZ(5.4),
    dx: 1.0,
    dz: -0.052,
    maxZoom: 1.3,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av58a-ne",
    text: "Av. 58A",
    kind: "road",
    tier: 2,
    x: 15.2,
    z: getAv58ANeCenterZ(15.2),
    dx: 1.0,
    dz: -0.026,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c41-north",
    text: "C. 41",
    kind: "road",
    tier: 2,
    x: getCalle41NorthCenterX(-13.8),
    z: -13.8,
    dx: -0.194,
    dz: 1.0,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c43-north",
    text: "Calle 43",
    kind: "road",
    tier: 2,
    x: getCalle43CenterX(-13.6),
    z: -13.6,
    dx: -0.275,
    dz: 1.0,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c45-north",
    text: "C. 45",
    kind: "road",
    tier: 2,
    x: getCalle45CenterX(-13.6),
    z: -13.6,
    dx: -0.295,
    dz: 1.0,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c45a-north",
    text: "C. 45A",
    kind: "road",
    tier: 2,
    x: getCalle45ANorthCenterX(-11.3),
    z: -11.3,
    dx: -0.378,
    dz: 1.0,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av62-okayama",
    text: "Av. 62",
    kind: "road",
    tier: 2,
    x: 18.20,
    z: getAv62CenterZ(18.20),
    dx: 1.0,
    dz: AV62_SLOPE,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av62-west",
    text: "Av. 62",
    kind: "road",
    tier: 2,
    x: 13.00,
    z: getAv62CenterZ(13.00),
    dx: 1.0,
    dz: AV62_SLOPE,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av62a",
    text: "Av. 62A",
    kind: "road",
    tier: 2,
    x: 14.90,
    z: getAv62ACenterZ(14.90),
    dx: 1.0,
    dz: AV62A_SLOPE,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av62a-west",
    text: "Av. 62A",
    kind: "road",
    tier: 2,
    x: 9.85,
    z: getAv62ACenterZ(9.85),
    dx: 1.0,
    dz: AV62A_SLOPE,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av64a",
    text: "Av. 64A",
    kind: "road",
    tier: 2,
    x: 18.26,
    z: 1.68,
    dx: 1.0,
    dz: 0.26,
    maxZoom: 1.15,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av66a-west",
    text: "Av. 66A",
    kind: "road",
    tier: 2,
    x: -12.6,
    z: 6.3,
    dx: 1.0,
    dz: 0.48,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-av66a-east",
    text: "Av. 66A",
    kind: "road",
    tier: 2,
    x: 9.4,
    z: getAv66AEastCenterZ(9.4),
    dx: 1.0,
    dz: AV66_EAST_SLOPE,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av66b",
    text: "Av. 66B",
    kind: "road",
    tier: 2,
    x: 7.05,
    z: getAv66BEastCenterZ(7.05),
    dx: 1.0,
    dz: AV66_EAST_SLOPE,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av66c",
    text: "Av. 66C",
    kind: "road",
    tier: 2,
    x: 6.25,
    z: getAv66CEastCenterZ(6.25),
    dx: 1.0,
    dz: AV66_EAST_SLOPE,
    maxZoom: 1.15,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av68a",
    text: "Av. 68A",
    kind: "road",
    tier: 2,
    x: 15.65,
    z: getAv68ACenterZ(15.65),
    dx: 1.0,
    dz: 0.22,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av68-west",
    text: "Av. 68",
    kind: "road",
    tier: 1,
    x: -5.2,
    z: getAv68CenterZ(-5.2),
    dx: 1.0,
    dz: 0.20,
    maxZoom: 2.15,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av68-east",
    text: "Av. 68",
    kind: "road",
    tier: 2,
    x: 2.0,
    z: getAv68CenterZ(2.0),
    dx: 1.0,
    dz: 0.203,
    maxZoom: 1.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av11-south",
    text: "Av. 11",
    kind: "road",
    tier: 1,
    x: -2.05,
    z: getAv11CenterZ(-2.05),
    dx: 1.0,
    dz: -0.084,
    maxZoom: 2.15,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av17-los-dorados",
    text: "Av. 17",
    kind: "road",
    tier: 1,
    x: -9.55,
    z: 13.41,
    dx: 1.0,
    dz: 0.16,
    maxZoom: 2.15,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av17-curve",
    text: "Av. 17",
    kind: "road",
    tier: 2,
    x: -7.15,
    z: 13.90,
    dx: 1.0,
    dz: 0.25,
    maxZoom: 1.35,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-av15-los-dorados",
    text: "Av. 15",
    kind: "road",
    tier: 1,
    x: -8.80,
    z: 15.25,
    dx: 1.0,
    dz: 0.19,
    maxZoom: 2.15,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c2-los-dorados",
    text: "C. 2",
    kind: "road",
    tier: 1,
    x: -6.35,
    z: 16.45,
    dx: 0.0,
    dz: 1.0,
    maxZoom: 2.15,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-calle-damas",
    text: "Calle Damas",
    kind: "road",
    tier: 2,
    x: -1.26,
    z: 16.40,
    dx: -0.02,
    dz: 1.0,
    maxZoom: 1.55,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-calle-pomez",
    text: "C. Pómez",
    kind: "road",
    tier: 1,
    x: 6.26,
    z: 16.95,
    dx: 0.16,
    dz: -1.0,
    maxZoom: 2.15,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-residencial-los-dorados",
    text: "Residencial Los Dorados",
    kind: "neighborhood",
    tier: 1,
    x: -7.90,
    z: 14.95,
    maxZoom: 2.05,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c31",
    text: "C. 31",
    kind: "road",
    tier: 2,
    x: -14.8,
    z: -7.2,
    dx: -0.15,
    dz: 1.0,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-c31a",
    text: "C. 31A",
    kind: "road",
    tier: 2,
    x: -12.4,
    z: -2.0,
    dx: -0.16,
    dz: 1.0,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-c33",
    text: "C. 33",
    kind: "road",
    tier: 2,
    x: -10.5,
    z: -2.2,
    dx: -0.17,
    dz: 1.0,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-c33a",
    text: "C. 33A",
    kind: "road",
    tier: 2,
    x: -8.35,
    z: -2.0,
    dx: -0.17,
    dz: 1.0,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-c35a",
    text: "C. 35A",
    kind: "road",
    tier: 2,
    x: -5.85,
    z: 5.4,
    dx: -0.21,
    dz: 1.0,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-c37",
    text: "C. 37",
    kind: "road",
    tier: 2,
    x: -4.25,
    z: 5.7,
    dx: -0.21,
    dz: 1.0,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-c37a",
    text: "C. 37A",
    kind: "road",
    tier: 2,
    x: -2.15,
    z: 6.1,
    dx: -0.22,
    dz: 1.0,
    maxZoom: 1.2,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-c41-mid",
    text: "C. 41",
    kind: "road",
    tier: 2,
    x: 3.55,
    z: -2.2,
    dx: -0.16,
    dz: 1.0,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-c41-south",
    text: "C. 41",
    kind: "road",
    tier: 2,
    x: 2.1,
    z: 7.8,
    dx: -0.23,
    dz: 1.0,
    maxZoom: 1.15,
    minZoom: 0.12,
    snapToRoad: true,
  },
  {
    id: "road-c45-mid",
    text: "C. 45",
    kind: "road",
    tier: 2,
    x: getCalle45CenterX(-0.6),
    z: -0.6,
    dx: -0.295,
    dz: 1.0,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c45-south",
    text: "C. 45",
    kind: "road",
    tier: 2,
    x: getCalle45CenterX(6.6),
    z: 6.6,
    dx: -0.295,
    dz: 1.0,
    maxZoom: 1.15,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c45a",
    text: "C. 45A",
    kind: "road",
    tier: 2,
    x: getCalle45ACenterX(-0.35),
    z: -0.35,
    dx: -0.365,
    dz: 1.0,
    maxZoom: 1.05,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c47",
    text: "Calle 47",
    kind: "road",
    tier: 2,
    x: getCalle47CenterX(1.10),
    z: 1.10,
    dx: CALLE_47_SLOPE,
    dz: 1.0,
    maxZoom: 1.05,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c49",
    text: "C. 49",
    kind: "road",
    tier: 2,
    x: getCalle49CenterX(5.75),
    z: 5.75,
    dx: -0.498,
    dz: 1.0,
    maxZoom: 1.25,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "road-c49a",
    text: "C. 49A",
    kind: "road",
    tier: 2,
    x: getCalle49ACenterX(6.15),
    z: 6.15,
    dx: -0.302,
    dz: 1.0,
    maxZoom: 1.15,
    minZoom: 0.12,
    snapToRoad: false,
  },

  // --- TIER 3: CLOSE-ZOOM PARK DETAILS ---
  {
    id: "poi-cancha",
    text: "Cancha El Bosque",
    kind: "park-detail",
    tier: 3,
    x: MINI_PLANCHE.x,
    z: MINI_PLANCHE.z,
    maxZoom: 0.72,
    minZoom: 0.12,
    snapToRoad: false,
  },
  {
    id: "poi-zona-infantil",
    text: "Zona Infantil",
    kind: "park-detail",
    tier: 3,
    x: NORTH_PLAYGROUND.x,
    z: NORTH_PLAYGROUND.z,
    maxZoom: 0.72,
    minZoom: 0.12,
    snapToRoad: false,
  },
];

/**
 * Pure zoom-based smooth opacity curve for progressive label disclosure.
 * Returns 0 when outside [minZoom, maxZoom], fading smoothly near maxZoom.
 */
export function computeSatelliteLabelOpacity({ zoom, minZoom = 0.12, maxZoom = 2.2 }) {
  if (!Number.isFinite(zoom) || zoom < minZoom || zoom > maxZoom) return 0;
  const fadeBand = Math.max(0.14, (maxZoom - minZoom) * 0.18);
  if (zoom > maxZoom - fadeBand) {
    return Math.max(0, Math.min(1, (maxZoom - zoom) / fadeBand));
  }
  return 1;
}

/**
 * Normalize a screen-space rotation angle into (-90, 90] degrees so rotated
 * street labels always read upright from left to right regardless of compass azimuth.
 */
export function normalizeUprightLabelAngleDeg(rawDeg) {
  if (!Number.isFinite(rawDeg)) return 0;
  let deg = ((rawDeg + 180) % 360 + 360) % 360 - 180;
  if (deg > 90) deg -= 180;
  if (deg <= -90) deg += 180;
  return deg;
}

/**
 * Pure screen-space transform helper for a satellite label.
 * For road/boulevard/water labels, projects two tangent points along (dx, dz) so
 * the text tracks the exact asphalt orientation even as the camera rotates.
 */
export function computeSatelliteLabelScreenTransform({
  x,
  z,
  dx = 1,
  dz = 0,
  kind = "road",
  projectPoint,
  viewportWidth = 1280,
  viewportHeight = 800,
  marginPx = 80,
}) {
  const c = projectPoint(x, z);
  if (!c || c.behind) return { visible: false, sx: 0, sy: 0, angleDeg: 0 };
  if (
    c.sx < -marginPx ||
    c.sx > viewportWidth + marginPx ||
    c.sy < -marginPx ||
    c.sy > viewportHeight + marginPx
  ) {
    return { visible: false, sx: c.sx, sy: c.sy, angleDeg: 0 };
  }

  const alignToTangent = kind === "road" || kind === "boulevard" || kind === "water";
  if (!alignToTangent) {
    return { visible: true, sx: c.sx, sy: c.sy, angleDeg: 0 };
  }

  const len = Math.hypot(dx, dz) || 1;
  const tx = (dx / len) * 0.45;
  const tz = (dz / len) * 0.45;
  const p0 = projectPoint(x - tx, z - tz);
  const p1 = projectPoint(x + tx, z + tz);
  let angleDeg = 0;
  if (p0 && p1 && !p0.behind && !p1.behind) {
    const rawDeg = (Math.atan2(p1.sy - p0.sy, p1.sx - p0.sx) * 180) / Math.PI;
    angleDeg = normalizeUprightLabelAngleDeg(rawDeg);
  }
  return { visible: true, sx: c.sx, sy: c.sy, angleDeg };
}

/**
 * Snaps road labels perpendicular to their tangent (dx, dz) onto the exact geometric
 * center of the nearest painted asphalt lane in roadGrid, preventing sidewalk drift.
 */
export function snapStreetLabelsToRoadGrid(labels, { roadGrid, worldToNavGrid, maxOffset = 1.35 }) {
  if (!Array.isArray(labels) || !roadGrid || typeof worldToNavGrid !== "function") {
    return labels;
  }

  const isRoadAt = (wx, wz) => {
    const cell = worldToNavGrid(wx, wz);
    if (!cell) return false;
    const { gx, gz } = cell;
    if (gx < 0 || gx >= NAV_RES || gz < 0 || gz >= NAV_RES) return false;
    return roadGrid[gz * NAV_RES + gx] === 1;
  };

  const step = 0.06;
  const steps = Math.round(maxOffset / step);

  return labels.map((item) => {
    if (!item.snapToRoad || item.kind !== "road") return { ...item };

    const len = Math.hypot(item.dx || 1, item.dz || 0) || 1;
    const tx = (item.dx || 1) / len;
    const tz = (item.dz || 0) / len;
    // Unit normal perpendicular to street tangent
    const nx = -tz;
    const nz = tx;

    // Collect contiguous road runs along the perpendicular sweep
    const runs = [];
    let runStart = null;
    for (let i = -steps; i <= steps; i++) {
      const off = i * step;
      const sx = item.x + nx * off;
      const sz = item.z + nz * off;
      const hit = isRoadAt(sx, sz);
      if (hit && runStart === null) {
        runStart = off;
      } else if (!hit && runStart !== null) {
        const runEnd = (i - 1) * step;
        const width = runEnd - runStart;
        if (width >= 0.12 && width <= 1.25) {
          const mid = (runStart + runEnd) * 0.5;
          runs.push({ mid, absMid: Math.abs(mid) });
        }
        runStart = null;
      }
    }
    if (runStart !== null) {
      const runEnd = steps * step;
      const width = runEnd - runStart;
      if (width >= 0.12 && width <= 1.25) {
        const mid = (runStart + runEnd) * 0.5;
        runs.push({ mid, absMid: Math.abs(mid) });
      }
    }

    if (runs.length === 0) return { ...item };
    runs.sort((a, b) => a.absMid - b.absMid);
    const bestOff = runs[0].mid;

    return {
      ...item,
      x: Number((item.x + nx * bestOff).toFixed(3)),
      z: Number((item.z + nz * bestOff).toFixed(3)),
    };
  });
}

function buildPoiSvg(kind) {
  if (kind === "park") {
    return `<svg class="sat-poi-glyph" viewBox="0 0 14 14" width="11" height="11" aria-hidden="true"><path d="M7 1.4L3.2 6.8h2.1L2.6 10.6h3.6V13h1.6v-2.4h3.6L8.7 6.8h2.1L7 1.4z" fill="currentColor"/></svg>`;
  }
  if (kind === "landmark") {
    return `<svg class="sat-poi-glyph" viewBox="0 0 14 14" width="11" height="11" aria-hidden="true"><path d="M6.2 1.2h1.6v2.3h2.1v1.5H7.8v2.2h3.4V13H2.8V7.2h3.4V5H4.1V3.5h2.1V1.2z" fill="currentColor"/></svg>`;
  }
  if (kind === "market") {
    return `<svg class="sat-poi-glyph" viewBox="0 0 14 14" width="11" height="11" aria-hidden="true"><path d="M1.2 2h1.8l1.2 6h6.4l1.1-4.5H3.9M5 11.4a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8zm5 0a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  if (kind === "neighborhood") {
    return `<svg class="sat-poi-glyph" viewBox="0 0 14 14" width="10" height="10" aria-hidden="true"><circle cx="7" cy="7" r="4.2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="7" cy="7" r="1.6" fill="currentColor"/></svg>`;
  }
  if (kind === "park-detail") {
    return `<svg class="sat-poi-glyph" viewBox="0 0 10 10" width="7" height="7" aria-hidden="true"><circle cx="5" cy="5" r="3.2" fill="currentColor"/></svg>`;
  }
  return "";
}

const isCoarsePointerDevice = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

const COARSE_UPDATE_INTERVAL_MS = 66; // ~15 Hz throttle during pan/zoom on touch devices
const COARSE_TIER2_ZOOM_THRESHOLD = 0.65;

/**
 * DOM controller for subtle Google-Maps-style street & landmark labels shown only in Satellite View.
 * Pre-allocates a single THREE.Vector3 to keep the per-frame animation loop 100% GC-free.
 */
export function createSatelliteLabelsController({ containerEl, labels = SATELLITE_MAP_LABELS }) {
  const _projVec = new THREE.Vector3();
  const _vpMatrix = new THREE.Matrix4();
  const _lastVpElements = new Float32Array(16);
  let activeLabels = labels.map((l) => ({ ...l }));
  const nodeMap = new Map();
  const styleCache = new Map();
  let layerVisible = false;
  let hasLastVp = false;
  let lastZoom = NaN;
  let lastVw = 0;
  let lastVh = 0;
  let lastGroundY = NaN;
  let lastCoarseUpdateMs = -Infinity;
  let forceDirty = true;

  function buildDom() {
    if (!containerEl) return;
    containerEl.innerHTML = "";
    nodeMap.clear();
    styleCache.clear();
    for (const item of activeLabels) {
      const el = document.createElement("div");
      el.className = `sat-map-label sat-kind-${item.kind} sat-tier-${item.tier}`;
      el.dataset.labelId = item.id;
      const glyph = buildPoiSvg(item.kind);
      if (glyph) {
        el.innerHTML = `${glyph}<span>${item.text}</span>`;
      } else {
        el.textContent = item.text;
      }
      containerEl.appendChild(el);
      nodeMap.set(item.id, el);
      styleCache.set(item.id, { display: "", opacity: "", transform: "" });
    }
    forceDirty = true;
  }

  buildDom();

  function calibrateToRoadGrid(roadGrid, worldToNavGrid) {
    activeLabels = snapStreetLabelsToRoadGrid(labels, { roadGrid, worldToNavGrid });
    forceDirty = true;
  }

  function update({
    camera,
    isSatelliteView = false,
    showSatelliteLabels = true,
    zoom = 0.4,
    groundY = DEFAULT_GROUND_Y,
  }) {
    if (!containerEl || !camera) return;
    const shouldShow = isSatelliteView && showSatelliteLabels;
    if (!shouldShow) {
      if (layerVisible) {
        containerEl.classList.remove("is-visible");
        layerVisible = false;
        forceDirty = true;
      }
      return;
    }
    if (!layerVisible) {
      containerEl.classList.add("is-visible");
      layerVisible = true;
      forceDirty = true;
    }

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const isCoarse = isCoarsePointerDevice();

    if (isCoarse) {
      const hasMatrices = Boolean(
        camera.projectionMatrix?.elements && camera.matrixWorldInverse?.elements
      );
      let isDirty =
        forceDirty ||
        !hasLastVp ||
        !hasMatrices ||
        Math.abs(zoom - lastZoom) > 1e-4 ||
        vw !== lastVw ||
        vh !== lastVh ||
        Math.abs(groundY - lastGroundY) > 1e-4;

      if (hasMatrices) {
        _vpMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        if (!isDirty) {
          const els = _vpMatrix.elements;
          for (let k = 0; k < 16; k++) {
            if (Math.abs(els[k] - _lastVpElements[k]) > 1e-5) {
              isDirty = true;
              break;
            }
          }
        }
      }

      if (!isDirty) return;

      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (!forceDirty && now - lastCoarseUpdateMs < COARSE_UPDATE_INTERVAL_MS) {
        return;
      }

      lastCoarseUpdateMs = now;
      forceDirty = false;
      lastZoom = zoom;
      lastVw = vw;
      lastVh = vh;
      lastGroundY = groundY;
      if (hasMatrices) {
        _lastVpElements.set(_vpMatrix.elements);
        hasLastVp = true;
      } else {
        hasLastVp = false;
      }
    }

    const yWorld = groundY + 0.08;
    const maxVisibleTier = isCoarse ? (zoom <= COARSE_TIER2_ZOOM_THRESHOLD ? 2 : 1) : Infinity;

    const projectPoint = (wx, wz) => {
      _projVec.set(wx, yWorld, wz);
      _projVec.project(camera);
      if (_projVec.z > 1) return { behind: true, sx: 0, sy: 0 };
      return {
        behind: false,
        sx: (_projVec.x * 0.5 + 0.5) * vw,
        sy: (-_projVec.y * 0.5 + 0.5) * vh,
      };
    };

    const setHidden = (el, cache) => {
      if (cache) {
        if (cache.display !== "none") {
          el.style.display = "none";
          cache.display = "none";
        }
      } else if (el.style.display !== "none") {
        el.style.display = "none";
      }
    };

    // Pass 1: project visible candidates and sort by cartographic priority (tier 1 POIs first)
    const visibleCandidates = [];
    for (let i = 0; i < activeLabels.length; i++) {
      const item = activeLabels[i];
      const el = nodeMap.get(item.id);
      if (!el) continue;
      const cache = isCoarse ? styleCache.get(item.id) : null;

      if (isCoarse && (item.tier || 1) > maxVisibleTier) {
        setHidden(el, cache);
        continue;
      }

      const opacity = computeSatelliteLabelOpacity({
        zoom,
        minZoom: item.minZoom,
        maxZoom: item.maxZoom,
      });
      if (opacity <= 0.02) {
        setHidden(el, cache);
        continue;
      }

      const tf = computeSatelliteLabelScreenTransform({
        x: item.x,
        z: item.z,
        dx: item.dx,
        dz: item.dz,
        kind: item.kind,
        projectPoint,
        viewportWidth: vw,
        viewportHeight: vh,
      });

      if (!tf.visible) {
        setHidden(el, cache);
        continue;
      }

      const isPoi = item.kind !== "road" && item.kind !== "boulevard";
      const priority = (item.tier || 1) * 10 + (isPoi ? 0 : 2);
      visibleCandidates.push({ item, el, cache, opacity, tf, priority });
    }

    visibleCandidates.sort((a, b) => a.priority - b.priority);

    // Pass 2: lightweight 2D AABB anti-collision before applying DOM styles
    const placedCartoBoxes = [];
    const padX = isCoarse ? 10 : 8;
    const padY = isCoarse ? 8 : 6;

    for (let i = 0; i < visibleCandidates.length; i++) {
      const { item, el, cache, opacity, tf } = visibleCandidates[i];
      const textLen = item.text ? item.text.length : 6;
      const halfW = Math.min(110, Math.max(24, textLen * 3.4 + 10)) + padX;
      const halfH = (item.tier === 1 ? 11 : 9) + padY;

      let overlaps = false;
      for (let j = 0; j < placedCartoBoxes.length; j++) {
        const b = placedCartoBoxes[j];
        if (Math.abs(tf.sx - b.sx) < halfW + b.halfW && Math.abs(tf.sy - b.sy) < halfH + b.halfH) {
          overlaps = true;
          break;
        }
      }

      if (overlaps) {
        setHidden(el, cache);
        continue;
      }

      placedCartoBoxes.push({ sx: tf.sx, sy: tf.sy, halfW, halfH });

      const nextOpacity = opacity.toFixed(2);
      const rx = isCoarse ? Math.round(tf.sx) : tf.sx.toFixed(1);
      const ry = isCoarse ? Math.round(tf.sy) : tf.sy.toFixed(1);
      const nextTransform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%) rotate(${tf.angleDeg.toFixed(1)}deg)`;

      if (isCoarse) {
        if (cache.display !== "inline-flex") {
          el.style.display = "inline-flex";
          cache.display = "inline-flex";
        }
        if (cache.opacity !== nextOpacity) {
          el.style.opacity = nextOpacity;
          cache.opacity = nextOpacity;
        }
        if (cache.transform !== nextTransform) {
          el.style.transform = nextTransform;
          cache.transform = nextTransform;
        }
      } else {
        if (el.style.display !== "inline-flex") el.style.display = "inline-flex";
        if (el.style.opacity !== nextOpacity) el.style.opacity = nextOpacity;
        if (el.style.transform !== nextTransform) el.style.transform = nextTransform;
      }
    }
  }

  return {
    calibrateToRoadGrid,
    update,
    getLabels: () => activeLabels,
  };
}

/**
 * Distance, priority, and anti-stacking LOD configuration for 3D floating labels
 * when the player is in Scout Cam (3rd-person perspective).
 */
export const SCOUT_LABEL_LOD_CONFIG = {
  peerTextRadius: 15,
  playerDotMaxRadius: 26,
  landmarkFullRadius: 16,
  landmarkPinMaxRadius: 32,
  maxTextLabelsDesktop: 5,
  maxTextLabelsCoarse: 3,
  stackMinDxDesktop: 126,
  stackMinDyDesktop: 34,
  stackMinDxCoarse: 108,
  stackMinDyCoarse: 30,
  pinMinDx: 26,
  pinMinDy: 24,
  fadeStartRatio: 0.72,
};

function computeDistanceFade(dist, maxDist, fadeStartRatio, minOpacity) {
  if (!Number.isFinite(dist) || !Number.isFinite(maxDist) || maxDist <= 0) return 1;
  const start = maxDist * fadeStartRatio;
  if (dist <= start) return 1;
  if (dist >= maxDist) return minOpacity;
  const t = (dist - start) / Math.max(0.001, maxDist - start);
  return Number((1 - t * (1 - minOpacity)).toFixed(2));
}

function collidesScreenBox(placed, sx, sy, minDx, minDy) {
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    if (Math.abs(p.sx - sx) < minDx && Math.abs(p.sy - sy) < minDy) {
      return true;
    }
  }
  return false;
}

/**
 * Pure Scout Cam LOD resolver for 3D floating markers:
 * - Always hides the player's own ("self") overhead label in Scout Cam.
 * - Always prioritizes the active mission target ("mission") as full text.
 * - Highlights the nearest landmark ("landmark") within ~16 units and downgrades
 *   farther or crowded landmarks to compact pins without text ("pin").
 * - Restricts other players & NPCs to short names within ~15 units, hiding text
 *   outside that radius (subtle "dot" for distant teammates, "hidden" for NPCs).
 * - Enforces a simultaneous full-text label cap and screen-space anti-stacking.
 */
export function resolveScoutMarkersLod(entries, { isCoarse = false, config = SCOUT_LABEL_LOD_CONFIG } = {}) {
  const count = Array.isArray(entries) ? entries.length : 0;
  const results = new Array(count);
  for (let i = 0; i < count; i++) {
    results[i] = { mode: "hidden", opacity: 0 };
  }
  if (count === 0) return results;

  // Locate the nearest on-screen landmark within full-text range
  let nearestLandmarkIdx = -1;
  let nearestLandmarkDist = Infinity;
  for (let i = 0; i < count; i++) {
    const e = entries[i];
    if (!e || !e.onScreen || e.kind !== "landmark") continue;
    if (e.dist <= config.landmarkFullRadius && e.dist < nearestLandmarkDist) {
      nearestLandmarkDist = e.dist;
      nearestLandmarkIdx = i;
    }
  }

  const candidates = [];
  for (let i = 0; i < count; i++) {
    const e = entries[i];
    if (!e || !e.onScreen) continue;
    if (e.kind === "self") continue; // Never show self "Tú" label in Scout Cam

    let priority = 4;
    if (e.kind === "mission") {
      priority = 0;
    } else if (i === nearestLandmarkIdx) {
      priority = 1;
    } else if (e.kind === "collectible" || e.kind === "player") {
      priority = 2;
    } else if (e.kind === "npc" && e.priorityBoost) {
      priority = 2.5;
    } else if (e.kind === "landmark") {
      priority = 3;
    }

    candidates.push({ idx: i, entry: e, priority });
  }

  candidates.sort((a, b) => a.priority - b.priority || a.entry.dist - b.entry.dist);

  const maxTextLabels = isCoarse ? config.maxTextLabelsCoarse : config.maxTextLabelsDesktop;
  const minDx = isCoarse ? config.stackMinDxCoarse : config.stackMinDxDesktop;
  const minDy = isCoarse ? config.stackMinDyCoarse : config.stackMinDyDesktop;
  const placedText = [];
  const placedPins = [];
  let fullCount = 0;

  for (let c = 0; c < candidates.length; c++) {
    const { idx, entry } = candidates[c];
    const { kind, dist, sx, sy, clickable } = entry;

    if (kind === "mission") {
      results[idx] = { mode: "full", opacity: 1 };
      placedText.push({ sx, sy });
      fullCount++;
      continue;
    }

    if (kind === "landmark") {
      if (dist > config.landmarkPinMaxRadius) continue;
      if (dist <= config.landmarkFullRadius) {
        const isNearest = idx === nearestLandmarkIdx;
        const canPlaceNearest =
          isNearest &&
          fullCount < maxTextLabels &&
          !collidesScreenBox(placedText, sx, sy, minDx * 0.68, minDy * 0.68);
        if (canPlaceNearest) {
          results[idx] = {
            mode: "full",
            opacity: computeDistanceFade(dist, config.landmarkFullRadius, config.fadeStartRatio, 0.78),
          };
          placedText.push({ sx, sy });
          fullCount++;
          continue;
        }
        if (!collidesScreenBox(placedPins, sx, sy, config.pinMinDx, config.pinMinDy)) {
          results[idx] = { mode: "pin", opacity: 0.86 };
          placedPins.push({ sx, sy });
        }
      } else {
        if (!collidesScreenBox(placedPins, sx, sy, config.pinMinDx, config.pinMinDy)) {
          results[idx] = {
            mode: "pin",
            opacity: computeDistanceFade(dist, config.landmarkPinMaxRadius, 0.5, 0.56),
          };
          placedPins.push({ sx, sy });
        }
      }
      continue;
    }

    if (kind === "player") {
      if (dist <= config.peerTextRadius) {
        if (fullCount < maxTextLabels && !collidesScreenBox(placedText, sx, sy, minDx, minDy)) {
          results[idx] = {
            mode: "full",
            opacity: computeDistanceFade(dist, config.peerTextRadius, config.fadeStartRatio, 0.75),
          };
          placedText.push({ sx, sy });
          fullCount++;
          continue;
        }
        if (!collidesScreenBox(placedPins, sx, sy, config.pinMinDx, config.pinMinDy)) {
          results[idx] = { mode: "dot", opacity: 0.85 };
          placedPins.push({ sx, sy });
        }
      } else if (dist <= config.playerDotMaxRadius) {
        if (!collidesScreenBox(placedPins, sx, sy, config.pinMinDx, config.pinMinDy)) {
          results[idx] = {
            mode: "dot",
            opacity: computeDistanceFade(dist, config.playerDotMaxRadius, 0.55, 0.48),
          };
          placedPins.push({ sx, sy });
        }
      }
      continue;
    }

    if (kind === "npc") {
      if (dist <= config.peerTextRadius) {
        if (fullCount < maxTextLabels && !collidesScreenBox(placedText, sx, sy, minDx, minDy)) {
          results[idx] = {
            mode: "full",
            opacity: computeDistanceFade(dist, config.peerTextRadius, config.fadeStartRatio, 0.72),
          };
          placedText.push({ sx, sy });
          fullCount++;
          continue;
        }
        if (clickable && !collidesScreenBox(placedPins, sx, sy, config.pinMinDx, config.pinMinDy)) {
          results[idx] = { mode: "pin", opacity: 0.82 };
          placedPins.push({ sx, sy });
        }
      }
      continue;
    }

    if (kind === "collectible") {
      if (fullCount < maxTextLabels && !collidesScreenBox(placedText, sx, sy, minDx, minDy)) {
        results[idx] = { mode: "full", opacity: 1 };
        placedText.push({ sx, sy });
        fullCount++;
      } else if (!collidesScreenBox(placedPins, sx, sy, config.pinMinDx, config.pinMinDy)) {
        results[idx] = { mode: "pin", opacity: 0.85 };
        placedPins.push({ sx, sy });
      }
    }
  }

  return results;
}

/**
 * Zoom-aware priority and 2D anti-collision LOD configuration for 3D floating markers
 * in Satellite / Vertical (strategy) overview views.
 */
export const SATELLITE_LABEL_LOD_CONFIG = {
  zoomInRevealThresholdDesktop: 0.72,
  zoomInRevealThresholdCoarse: 0.56,
  maxTextLabelsDesktop: 10,
  maxTextLabelsCoarse: 6,
  stackMinDxDesktop: 118,
  stackMinDyDesktop: 28,
  stackMinDxCoarse: 98,
  stackMinDyCoarse: 26,
  pinMinDx: 22,
  pinMinDy: 22,
};

/**
 * Pure Satellite / Vertical view LOD resolver for 3D floating markers:
 * - Local player ("self") renders as a compact minimal indicator ("self-compact")
 *   so it never obstructs the map.
 * - Active mission ("mission") and major landmarks ("isMajorLandmark": Iglesia, Parques,
 *   Mirador) keep full text labels across zoom levels (falling back to compact "pin"
 *   only if colliding with a higher-priority label).
 * - Secondary landmarks, collectibles, other players, and NPCs turn into compact pins
 *   without text when zoomed out, revealing text on zoom-in (or PC hover) while respecting
 *   2D bounding-box anti-collision and simultaneous text caps.
 */
export function resolveSatelliteMarkersLod(
  entries,
  { zoom = 0.45, isCoarse = false, config = SATELLITE_LABEL_LOD_CONFIG } = {}
) {
  const count = Array.isArray(entries) ? entries.length : 0;
  const results = new Array(count);
  for (let i = 0; i < count; i++) {
    results[i] = { mode: "hidden", opacity: 0 };
  }
  if (count === 0) return results;

  const zoomThreshold = isCoarse
    ? config.zoomInRevealThresholdCoarse
    : config.zoomInRevealThresholdDesktop;
  const isZoomedIn = Number.isFinite(zoom) && zoom <= zoomThreshold;

  const candidates = [];
  for (let i = 0; i < count; i++) {
    const e = entries[i];
    if (!e || !e.onScreen) continue;

    if (e.kind === "self") {
      results[i] = { mode: "self-compact", opacity: 0.94 };
      continue;
    }

    let priority = 5;
    if (e.kind === "mission") {
      priority = 0;
    } else if (e.kind === "landmark" && e.isMajorLandmark) {
      priority = 1;
    } else if (e.kind === "landmark") {
      priority = 2;
    } else if (e.kind === "collectible") {
      priority = 3;
    } else if (e.kind === "player") {
      priority = 3.5;
    } else if (e.kind === "npc" && e.priorityBoost) {
      priority = 3.2;
    } else if (e.kind === "npc") {
      priority = 4;
    }

    candidates.push({ idx: i, entry: e, priority });
  }

  candidates.sort((a, b) => a.priority - b.priority || (a.entry.dist || 0) - (b.entry.dist || 0));

  const maxTextLabels = isCoarse ? config.maxTextLabelsCoarse : config.maxTextLabelsDesktop;
  const minDx = isCoarse ? config.stackMinDxCoarse : config.stackMinDxDesktop;
  const minDy = isCoarse ? config.stackMinDyCoarse : config.stackMinDyDesktop;
  const placedText = [];
  const placedPins = [];
  let fullCount = 0;

  for (let c = 0; c < candidates.length; c++) {
    const { idx, entry } = candidates[c];
    const { kind, sx, sy, clickable, isMajorLandmark } = entry;

    if (kind === "mission") {
      results[idx] = { mode: "full", opacity: 1 };
      placedText.push({ sx, sy });
      fullCount++;
      continue;
    }

    if (kind === "landmark" && isMajorLandmark) {
      if (!collidesScreenBox(placedText, sx, sy, minDx * 0.85, minDy * 0.85)) {
        results[idx] = { mode: "full", opacity: 1 };
        placedText.push({ sx, sy });
        fullCount++;
      } else if (!collidesScreenBox(placedPins, sx, sy, config.pinMinDx, config.pinMinDy)) {
        results[idx] = { mode: "pin", opacity: 0.92 };
        placedPins.push({ sx, sy });
      }
      continue;
    }

    const compactFallback =
      kind === "landmark" || kind === "collectible" || clickable ? "pin" : "dot";

    if (isZoomedIn) {
      if (fullCount < maxTextLabels && !collidesScreenBox(placedText, sx, sy, minDx, minDy)) {
        results[idx] = { mode: "full", opacity: 0.96 };
        placedText.push({ sx, sy });
        fullCount++;
        continue;
      }
    }

    if (!collidesScreenBox(placedPins, sx, sy, config.pinMinDx, config.pinMinDy)) {
      results[idx] = { mode: compactFallback, opacity: isZoomedIn ? 0.88 : 0.84 };
      placedPins.push({ sx, sy });
    }
  }

  return results;
}
