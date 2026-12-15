// --- SESSION & IDENTITY CONSTANTS ---
export const SESSION_KEY = "escultismocraft_cr_session_v1";
export const CLIENT_ID = `sc_${Math.random().toString(36).slice(2, 10)}`;

// --- WORLD & REAL-SCALE CONSTANTS (~700m x 700m = 42 world units -> 1 unit ≈ 16.67 m) ---
export const MAP_WORLD_SIZE = 42;
export const AVATAR_SCALE = 0.088; // Real human proportion (~1.5m-2.5m readable scale vs 6-10m trees & houses)
export const WALK_SPEED = 0.52; // Calibrated brisk walk for 700m x 700m scale
export const SPRINT_SPEED = 1.05; // Shift or double-click sprint
export const NAV_RES = 256;

// TerraPrinter OBJ exact height bands:
// Base ground / park footpaths: 0.90 - 1.11 | Raised streets & park lawns: 1.12 - 1.31 | Buildings & trees: > 1.32
export const ROAD_MIN_Y = 1.12;
export const OBSTACLE_HEIGHT_THRESHOLD = 1.32;
export const DEFAULT_GROUND_Y = 1.08;

// Primary Central Park (Parque El Bosque) + Mini Planché de Fútbol (future Argolla India court)
export const CENTRAL_PARK_BOUNDS = { minX: -6.05, maxX: 0.1, minZ: -4.9, maxZ: 1.55 };
export const MINI_PLANCHE = { x: -3.55, z: -0.25, w: 1.15, d: 0.72 };
