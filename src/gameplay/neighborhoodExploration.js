// Pure data & logic for Barrio El Bosque Landmark Quests, Hidden Block Collectibles,
// Patrol Leaderboard, and Avatar Customization rules (100% testable under node:test).

export const PATROLS = [
  { id: "aguilas", name: "Patrulla Águilas", icon: "🦅", color: "#f59e0b" },
  { id: "jaguares", name: "Patrulla Jaguares", icon: "🐆", color: "#22c55e" },
  { id: "quetzales", name: "Patrulla Quetzales", icon: "🦜", color: "#06b6d4" },
  { id: "tucanes", name: "Patrulla Tucanes", icon: "🐦", color: "#a855f7" },
];

export const LANDMARK_QUESTS = [
  {
    id: "lm_okayama",
    icon: "⛩️",
    name: "Parque Okayama",
    title: "Puente de la Amistad en Parque Okayama",
    sector: "San Francisco de Dos Ríos • Este",
    worldPos: { x: 13.4, z: 3.1 },
    xpReward: 130,
    communityPoints: 30,
    patrolPoints: 45,
    story:
      "Parque Okayama celebra la hermandad entre San José y la ciudad de Okayama (Japón) con jardines de paz, espejos de agua y senderos tranquilos.",
    challengePrompt:
      "Como Guía o Scout visitante en un parque de hermandad cultural, ¿cuál es el principio más importante de No Dejar Rastro al compartir el espacio?",
    options: [
      {
        text: "Respetar jardines, fauna y silencio del lugar, llevándote todos tus residuos.",
        correct: true,
        feedback: "¡Exacto! Cuidar el entorno y respetar a los demás visitantes honra la Ley Guía y Scout.",
      },
      {
        text: "Dejar restos de comida en el estanque para alimentar peces y aves.",
        correct: false,
        feedback: "Los alimentos procesados dañan el agua y la salud de la fauna local.",
      },
      {
        text: "Arrancar flores del jardín como recuerdo de la excursión de patrulla.",
        correct: false,
        feedback: "Un explorador observa y fotografía, pero nunca arranca flora de un parque.",
      },
    ],
  },
  {
    id: "lm_grafitti",
    icon: "🎨",
    name: "Parque del Grafitti",
    title: "Mural de Valores en Parque del Grafitti",
    sector: "Av. 66 entre C. 45 y C. 45A",
    worldPos: { x: 8.65, z: 2.35 },
    xpReward: 120,
    communityPoints: 30,
    patrolPoints: 40,
    story:
      "El mural comunitario y las mesas de Parque del Grafitti reúnen a jóvenes y familias del barrio para convivir y cuidar su espacio público.",
    challengePrompt:
      "Tu patrulla organiza una tarde de arte comunitario en Parque del Grafitti. ¿Qué acción demuestra mejor el servicio scout sostenible?",
    options: [
      {
        text: "Coordinar con la asociación vecinal, limpiar los alrededores y cuidar las zonas verdes.",
        correct: true,
        feedback: "¡Excelente liderazgo! El servicio real siempre se construye junto con la comunidad.",
      },
      {
        text: "Pintar sin avisar sobre señales de seguridad comunitaria para ahorrar tiempo.",
        correct: false,
        feedback: "Las señales comunitarias protegen al barrio y deben respetarse siempre.",
      },
      {
        text: "Dejar brochas y envases junto a las bancas para recogerlos otro día.",
        correct: false,
        feedback: "Siempre dejamos el sitio aún más limpio de como lo encontramos.",
      },
    ],
  },
  {
    id: "lm_iglesia",
    icon: "⛪",
    name: "Iglesia El Bosque",
    title: "Memoria y Solidaridad en Iglesia El Bosque",
    sector: "Capilla Santa María • Av. 66 y C. 43",
    worldPos: { x: 6.1, z: 2.65 },
    xpReward: 115,
    communityPoints: 25,
    patrolPoints: 40,
    story:
      "El Templo Católico de El Bosque y la Capilla Santa María son punto de encuentro histórico para campañas solidarias y ayudas vecinales.",
    challengePrompt:
      "Durante una campaña solidaria frente a la Capilla Santa María, llegan familias y adultos mayores. ¿Cómo apoya mejor tu patrulla?",
    options: [
      {
        text: "Organizar turnos respetuosos, ayudar con bolsas y mantener las aceras despejadas.",
        correct: true,
        feedback: "¡Bien hecho! Orden, amabilidad y accesibilidad en las aceras hacen la diferencia.",
      },
      {
        text: "Estacionar bicicletas sobre la acera frente al portón para entrar más rápido.",
        correct: false,
        feedback: "Bloquear aceras dificulta el paso de personas mayores y sillas de ruedas.",
      },
      {
        text: "Tomar fotos cercanas de quienes reciben ayuda para subirlas sin permiso.",
        correct: false,
        feedback: "La dignidad y privacidad de los vecinos siempre va primero.",
      },
    ],
  },
  {
    id: "lm_tiribi",
    icon: "🌊",
    name: "Mirador Río Tiribí",
    title: "Guardianes de la Cuenca del Río Tiribí",
    sector: "Final Sur Bulevar C. 39 y Av. 68",
    worldPos: { x: -0.95, z: 10.65 },
    xpReward: 140,
    communityPoints: 35,
    patrolPoints: 50,
    story:
      "Al final del Bulevar C. 39 se abre el sendero hacia el cañón del Río Tiribí, un corredor biológico clave del Valle Central que depende del barrio.",
    challengePrompt:
      "Encuentras residuos plásticos arrastrados hacia la ladera del Río Tiribí. ¿Cuál es el protocolo seguro de patrulla?",
    options: [
      {
        text: "Recoger solo en zona firme con guantes, separar reciclables y reportar puntos críticos.",
        correct: true,
        feedback: "¡Guardián del agua! Seguridad primero en laderas y acción efectiva para proteger la cuenca.",
      },
      {
        text: "Bajar solo corriendo hasta el cauce resbaloso sin avisar al dirigente.",
        correct: false,
        feedback: "En ríos y laderas nunca se baja solo ni sin supervisión y equipo seguro.",
      },
      {
        text: "Empujar los residuos con un palo para que la corriente se los lleve lejos.",
        correct: false,
        feedback: "Eso contamina aguas abajo y daña todo el ecosistema del río.",
      },
    ],
  },
];

export const HIDDEN_COLLECTIBLES = [
  {
    id: "col_flor_lis_bosque",
    icon: "⚜️",
    name: "Flor de Lis de Bronce",
    hint: "Escondida junto a los senderos del sector norte de Parque El Bosque",
    worldPos: { x: -4.6, z: -4.2 },
    color: 0xfacc15,
    xpReward: 45,
    patrolPoints: 20,
  },
  {
    id: "col_brujula_bulevar",
    icon: "🧭",
    name: "Brújula del Bulevar",
    hint: "Brilla cerca de la isleta verde del Bulevar C. 39",
    worldPos: { x: -0.85, z: 3.15 },
    color: 0x38bdf8,
    xpReward: 45,
    patrolPoints: 20,
  },
  {
    id: "col_silbato_av66",
    icon: "📯",
    name: "Silbato de Patrulla",
    hint: "En una esquina tranquila de Av. 66 cerca de la Capilla Santa María",
    worldPos: { x: 4.95, z: 2.85 },
    color: 0xf97316,
    xpReward: 45,
    patrolPoints: 20,
  },
  {
    id: "col_pincel_grafitti",
    icon: "🖌️",
    name: "Emblema del Mural",
    hint: "Cerca de las bancas coloridas de Parque del Grafitti",
    worldPos: { x: 9.25, z: 2.15 },
    color: 0xec4899,
    xpReward: 50,
    patrolPoints: 25,
  },
  {
    id: "col_origami_okayama",
    icon: "🕊️",
    name: "Grulla de la Paz",
    hint: "Junto a los jardines del Parque Okayama al este del barrio",
    worldPos: { x: 14.3, z: 3.85 },
    color: 0x22d3ee,
    xpReward: 55,
    patrolPoints: 25,
  },
  {
    id: "col_hoja_tiribi",
    icon: "🌿",
    name: "Semilla de Roble Tiribí",
    hint: "Cerca del gran árbol al final sur de Bulevar C. 39",
    worldPos: { x: -1.35, z: 10.35 },
    color: 0x4ade80,
    xpReward: 50,
    patrolPoints: 25,
  },
  {
    id: "col_nudo_saucitos",
    icon: "🪢",
    name: "Nudo Dorado de Saucitos",
    hint: "En el sector sur por Av. 68 rumbo a Parque Los Saucitos",
    worldPos: { x: 4.5, z: 10.85 },
    color: 0xfbbf24,
    xpReward: 50,
    patrolPoints: 25,
  },
  {
    id: "col_linterna_c47",
    icon: "🔦",
    name: "Farol del Explorador",
    hint: "En la cuadra residencial tranquila entre Calle 47 y Vía 207",
    worldPos: { x: 10.6, z: 5.55 },
    color: 0xa78bfa,
    xpReward: 55,
    patrolPoints: 25,
  },
];

export const AVATAR_CUSTOM_OPTIONS = {
  uniformStyles: [
    { id: "clasico", label: "Azul Oficial CR", desc: "Uniforme institucional clásico" },
    { id: "rama", label: "Insignias de Rama", desc: "Charreteras y detalles de tu rama" },
    { id: "expedicion", label: "Expedición", desc: "Chaleco táctico de campo sobre uniforme" },
  ],
  headgear: [
    { id: "default", label: "Oficial", desc: "Sombrero Scout o Boina Guía" },
    { id: "gorra", label: "Gorra Campo", desc: "Gorra liviana con emblema dorado" },
    { id: "safari", label: "Safari", desc: "Sombrero ancho de expedición" },
  ],
  accessories: [
    { id: "ninguno", label: "Sin accesorio", minCollectibles: 0 },
    { id: "bordon", label: "Bordón Scout", minCollectibles: 0 },
    { id: "cantimplora", label: "Cantimplora", minCollectibles: 0 },
    { id: "linterna", label: "Linterna Campo", minCollectibles: 1 },
    { id: "brujula", label: "Brújula Dorada", minCollectibles: 2 },
  ],
  packColors: [
    { id: "oliva", label: "Bosque", hex: "#3f6212" },
    { id: "azul", label: "Azul CR", hex: "#1d4ed8" },
    { id: "terracota", label: "Volcán", hex: "#b45309" },
    { id: "rojo", label: "Rover", hex: "#991b1b" },
  ],
};

export function normalizePatrolId(id) {
  return PATROLS.some((p) => p.id === id) ? id : PATROLS[0].id;
}

export function getPatrolById(id) {
  return PATROLS.find((p) => p.id === id) || PATROLS[0];
}

export function isAccessoryUnlocked(accessoryId, collectedCount = 0, earnedBadgesCount = 0) {
  const item = AVATAR_CUSTOM_OPTIONS.accessories.find((a) => a.id === accessoryId);
  if (!item) return false;
  return collectedCount >= item.minCollectibles || earnedBadgesCount >= item.minCollectibles;
}

export function normalizeAvatarCustomization(raw = {}, collectedCount = 0, earnedBadgesCount = 0) {
  const uniformStyle = AVATAR_CUSTOM_OPTIONS.uniformStyles.some((u) => u.id === raw?.uniformStyle)
    ? raw.uniformStyle
    : "rama";
  const headgear = AVATAR_CUSTOM_OPTIONS.headgear.some((h) => h.id === raw?.headgear)
    ? raw.headgear
    : "default";
  const rawAcc = raw?.accessory || "bordon";
  const accessory = isAccessoryUnlocked(rawAcc, collectedCount, earnedBadgesCount)
    ? rawAcc
    : "ninguno";
  const packColor = AVATAR_CUSTOM_OPTIONS.packColors.some((p) => p.id === raw?.packColor)
    ? raw.packColor
    : "oliva";
  const showSash = raw?.showSash !== false;
  return { uniformStyle, headgear, accessory, packColor, showSash };
}

export function getPackHexColor(packColorId, avatarType = "scout") {
  const found = AVATAR_CUSTOM_OPTIONS.packColors.find((p) => p.id === packColorId);
  if (found) return found.hex;
  return avatarType === "guia" ? "#1d4ed8" : "#3f6212";
}

export function computePatrolLeaderboard(patrolScores = {}, currentPatrolId = "aguilas") {
  const safeScores = patrolScores && typeof patrolScores === "object" ? patrolScores : {};
  const rows = PATROLS.map((p) => ({
    ...p,
    points: Math.max(0, Math.round(Number(safeScores[p.id]) || 0)),
    isCurrent: p.id === currentPatrolId,
  }));
  rows.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (a.isCurrent && !b.isCurrent) return -1;
    if (!a.isCurrent && b.isCurrent) return 1;
    return a.name.localeCompare(b.name);
  });
  return rows.map((row, idx) => ({
    ...row,
    rank: idx + 1,
    medal: idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "⚜️",
  }));
}

export function findNearestUncollectedSecret(playerX, playerZ, collectedIds = []) {
  const doneSet = new Set(Array.isArray(collectedIds) ? collectedIds : []);
  let best = null;
  let bestDist = Infinity;
  for (const item of HIDDEN_COLLECTIBLES) {
    if (doneSet.has(item.id)) continue;
    const d = Math.hypot(playerX - item.worldPos.x, playerZ - item.worldPos.z);
    if (d < bestDist) {
      bestDist = d;
      best = { item, dist: d };
    }
  }
  return best;
}
