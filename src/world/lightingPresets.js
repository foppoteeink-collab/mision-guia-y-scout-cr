// Pure calibrated lighting & atmosphere presets for Day, Dusk, and Night.
// Synthesis: Base A ("Diorama Tico Profesional") + The Witness warm sun / cool shadow split + clean seamless horizon.
// Single DirectionalLight (warm sun) + cool-sky / earthy-ground HemisphereLight carve crisp 3D volume
// on both desktop and mobile without extra fragment-shader directional lights.

export const MOBILE_HEMI_MULTIPLIER = 1.45;
export const MOBILE_AMBIENT_INTENSITY = 0.13;

export const TIME_OF_DAY_PRESETS = {
  day: {
    mode: "day",
    backgroundHex: 0xb4d8ee,
    fogHex: 0xb4d8ee,
    fogDensity: 0.0036,
    environmentIntensity: 0.18,
    hemiSkyHex: 0x93c8f8,
    hemiGroundHex: 0x6c5746,
    hemiIntensity: 0.70,
    mobileAmbientIntensity: MOBILE_AMBIENT_INTENSITY,
    sunHex: 0xffe7b8,
    sunIntensity: 2.10,
    sunPosition: [26, 26, 16],
    toneMappingExposure: 1.00,
    windowEmissiveHex: 0x000000,
    windowEmissiveIntensity: 0,
    lampBulbEmissiveIntensity: 0.35,
    lampHaloOpacity: 0,
    lampBulbHaloOpacity: 0,
    nightLightIntensity: 0,
    cloudColorHex: 0xf2f7fc,
    cloudEmissiveHex: 0xb4d8ee,
    cloudEmissiveIntensity: 0.14,
    cloudOpacity: 0.54,
  },
  dusk: {
    mode: "dusk",
    backgroundHex: 0xbf7862,
    fogHex: 0xbf7862,
    fogDensity: 0.0046,
    environmentIntensity: 0.14,
    hemiSkyHex: 0x8fa4d4,
    hemiGroundHex: 0x4a3438,
    hemiIntensity: 0.50,
    mobileAmbientIntensity: 0.12,
    sunHex: 0xff8e42,
    sunIntensity: 1.52,
    sunPosition: [-30, 11.5, 19],
    toneMappingExposure: 0.90,
    windowEmissiveHex: 0xffa73b,
    windowEmissiveIntensity: 0.96,
    lampBulbEmissiveIntensity: 2.3,
    lampHaloOpacity: 0.34,
    lampBulbHaloOpacity: 0.18,
    nightLightIntensity: 1.35,
    cloudColorHex: 0xebb18f,
    cloudEmissiveHex: 0x9e5144,
    cloudEmissiveIntensity: 0.20,
    cloudOpacity: 0.50,
  },
  night: {
    mode: "night",
    backgroundHex: 0x0d172c,
    fogHex: 0x0d172c,
    fogDensity: 0.0054,
    environmentIntensity: 0.08,
    hemiSkyHex: 0x3c5f99,
    hemiGroundHex: 0x1b2233,
    hemiIntensity: 0.38,
    mobileAmbientIntensity: 0.10,
    sunHex: 0x88bbf5,
    sunIntensity: 0.56,
    sunPosition: [-18, 28, -20],
    toneMappingExposure: 0.84,
    windowEmissiveHex: 0xffc259,
    windowEmissiveIntensity: 1.55,
    lampBulbEmissiveIntensity: 3.1,
    lampHaloOpacity: 0.62,
    lampBulbHaloOpacity: 0.26,
    nightLightIntensity: 2.6,
    cloudColorHex: 0x2a3f63,
    cloudEmissiveHex: 0x13203b,
    cloudEmissiveIntensity: 0.12,
    cloudOpacity: 0.38,
  },
};

export function getTimeOfDayPreset(mode) {
  return TIME_OF_DAY_PRESETS[mode] || TIME_OF_DAY_PRESETS.day;
}
