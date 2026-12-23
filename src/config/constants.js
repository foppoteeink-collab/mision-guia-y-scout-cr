// --- SESSION & IDENTITY CONSTANTS ---
export const SESSION_KEY = "escultismocraft_cr_session_v1";
export const CLIENT_ID = `sc_${Math.random().toString(36).slice(2, 10)}`;

// --- WORLD & REAL-SCALE CONSTANTS (~700m x 700m = 42 world units -> 1 unit ≈ 16.67 m) ---
export const MAP_WORLD_SIZE = 42;
export const AVATAR_SCALE = 0.072; // Balanced human proportion (~1.24× legibility vs houses, curbs & vehicles)
export const CURB_HEIGHT = 0.014; // Realistic ~20-23cm curb (~12% of avatar height, down from 0.026)
export const DEFAULT_SIDEWALK_Y = 1.136; // avgRoadY (1.122) + CURB_HEIGHT (0.014)
export const WALK_SPEED = 0.38; // Relaxed natural neighborhood walk
export const SPRINT_SPEED = 0.65; // Gentle trot/sprint
export const BIKE_SPEED = 0.98; // Scout Bike exploration speed (faster than trot, slower than cars)
export const NAV_RES = 256;

// TerraPrinter OBJ exact height bands:
// Base ground / park footpaths: 0.90 - 1.11 | Raised streets & park lawns: 1.12 - 1.31 | Buildings & trees: > 1.32
export const ROAD_MIN_Y = 1.12;
export const OBSTACLE_HEIGHT_THRESHOLD = 1.32;
export const DEFAULT_GROUND_Y = 1.08;

// Primary Central Park (Parque El Bosque) + Relocated Planché de Papifútbol & Parque Infantil Norte
export const CENTRAL_PARK_BOUNDS = { minX: -6.05, maxX: 0.85, minZ: -5.75, maxZ: 1.85 };
export const MINI_PLANCHE = { x: -4.585, z: -1.665, w: 0.62, d: 1.04 };
export const NORTH_PLAYGROUND = { x: -2.62, z: -3.98, w: 1.32, d: 0.92 };

