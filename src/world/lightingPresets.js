// Pure calibrated lighting & atmosphere presets for Day, Dusk, and Night.
// Synthesis: Base A ("Diorama Tico Profesional") + The Witness warm sun / cool shadow split + clean seamless horizon.
// Single DirectionalLight (warm sun) + cool-sky / earthy-ground HemisphereLight carve crisp 3D volume
// on both desktop and mobile without extra fragment-shader directional lights.

export const MOBILE_HEMI_MULTIPLIER = 1.45;
export const MOBILE_AMBIENT_INTENSITY = 0.16;

export const TIME_OF_DAY_PRESETS = {
  day: {
    mode: "day",
    backgroundHex: 0xb4d8ee,
    fogHex: 0xb4d8ee,
    fogDensity: 0.0036,
    environmentIntensity: 0.18,
    hemiSkyHex: 0x93c8f8,
    hemiGroundHex: 0x7a6654,
    hemiIntensity: 0.74,
    mobileAmbientIntensity: MOBILE_AMBIENT_INTENSITY,
    sunHex: 0xffe7b8,
    sunIntensity: 2.24,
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
    hemiSkyHex: 0x9bb0df,
    hemiGroundHex: 0x594248,
    hemiIntensity: 0.56,
    mobileAmbientIntensity: 0.17,
    sunHex: 0xff8e42,
    sunIntensity: 1.70,
    sunPosition: [-30, 11.5, 19],
    toneMappingExposure: 0.93,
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
    hemiSkyHex: 0x5680c4,
    hemiGroundHex: 0x2f3c54,
    hemiIntensity: 0.48,
    mobileAmbientIntensity: 0.20,
    sunHex: 0x88bbf5,
    sunIntensity: 0.62,
    sunPosition: [-18, 28, -20],
    toneMappingExposure: 0.88,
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
