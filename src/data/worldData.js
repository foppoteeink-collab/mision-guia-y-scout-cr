export const BRANCH_LABELS = {
  manada: "Manada (Lobatos / Vesnas)",
  tropa: "Tropa (Guías y Scouts)",
  caminantes: "Comunidad (Tsúri)",
  rovers: "Rovers / Dirigentes",
};

export const BRANCH_COLORS = {
  manada: 0xfacc15,     // Amarillo Manada
  tropa: 0x22c55e,      // Verde Tropa
  caminantes: 0x3b82f6, // Azul Comunidad Tsuri
  rovers: 0xef4444,     // Rojo Rover
};

export const SIMULATED_PEERS = [
  { name: "Sofía M.", branch: "manada", posRatio: { x: -0.075, z: -0.01 } },
  { name: "Mateo R.", branch: "tropa", posRatio: { x: -0.035, z: -0.045 } },
  { name: "Valeria C.", branch: "caminantes", posRatio: { x: -0.08, z: -0.055 } },
];

export const ERAS = [
  {
    id: "era1",
    name: "Era I: Explorador",
    minXp: 0,
    unlocks: "Acceso a Nudos Básicos y Fogón Inicial.",
  },
  {
    id: "era2",
    name: "Era II: Pionero",
    minXp: 150,
    unlocks: "Desbloquea Orientación con Brújula y Primeros Auxilios.",
  },
  {
    id: "era3",
    name: "Era III: Guardián del Bosque",
    minXp: 350,
    unlocks: "Desbloquea Cocina Rústica sin Utensilios y Servicio Comunitario.",
  },
];

export const ZONES = [
  {
    id: "fogon",
    icon: "🔥",
    title: "Zona de Fogón y Cocina",
    badgeName: "Cocina de Fogón",
    wslzRef: "Outdoor Cooking",
    evidenceType: "media",
    evidencePrompt: "Sube una foto o video corto de tu fogón, preparación segura o receta scout.",
    xpReward: 120,
    requiredXp: 0,
    // Normalized coordinates relative to terrain bounding box (-0.5..0.5)
    posRatio: { x: -0.055, y: 0.35, z: -0.028 },
    desc: "Aprende tipos de fogatas y cocina rústica según tu etapa.",
    missionsByBranch: {
      manada: {
        title: "Fogata Segura de Manada",
        summary: "Identifica los materiales secos y el círculo de seguridad alrededor del fogón.",
        steps: [
          "Limpiar un radio de 2 metros de hojas secas",
          "Clasificar yesca, leña fina y leña gruesa",
          "Preparar malvaviscos o pan en palo bajo supervisión",
        ],
      },
      tropa: {
        title: "Fogón en Estrella y Cocina de Patrulla",
        summary: "Construye una fogata en estrella y prepara un almuerzo sencillo en equipo.",
        steps: [
          "Armar base de piedras y fogón en estrella",
          "Encender fuego con un máximo de 2 fósforos",
          "Cocinar arroz con pollo o gallo pinto de patrulla",
        ],
      },
      caminantes: {
        title: "Cocina Rústica sin Utensilios",
        summary: "Domina técnicas de cocción directa usando barro, hojas de plátano y brasas.",
        steps: [
          "Construir horno reflector con troncos verdes",
          "Preparar pescado o vegetales envueltos en hoja de plátano",
          "Apagar y restaurar el terreno sin dejar rastro",
        ],
      },
      rovers: {
        title: "Gestión de Fogón para Campamento Nacional",
        summary: "Planifica la logística de cocina sostenible y bajo impacto para 40 personas.",
        steps: [
          "Diseñar menú balanceado y presupuesto por patrulla",
          "Supervisar normas de seguridad contra incendios",
          "Evaluar manejo de residuos orgánicos y compostaje",
        ],
      },
    },
  },
  {
    id: "nudos",
    icon: "🪢",
    title: "Taller de Nudos y Amarres",
    badgeName: "Nudo Básico",
    wslzRef: "Fundamental Knot Badge",
    evidenceType: "media",
    evidencePrompt: "Sube una foto o video corto haciendo el nudo o amarre con tu propia cuerda.",
    xpReward: 100,
    requiredXp: 0,
    posRatio: { x: -0.14, y: 0.45, z: -0.06 },
    desc: "Pionería práctica: desde el nudo cuadrado hasta estructuras de campamento.",
    missionsByBranch: {
      manada: {
        title: "El Nudo Cuadrado de la Amistad",
        summary: "Aprende a unir dos cuerdas del mismo grosor y explica para qué sirve.",
        steps: [
          "Practicar izquierda sobre derecha, derecha sobre izquierda",
          "Verificar que el nudo no se deslice al jalar",
          "Usarlo para cerrar tu pañoleta o botiquín",
        ],
      },
      tropa: {
        title: "As de Guía y Ballestrinque",
        summary: "Domina los nudos esenciales para levantar una tienda y asegurar cargas.",
        steps: [
          "Hacer un As de Guía en menos de 15 segundos",
          "Fijar un bordón con Ballestrinque",
          "Construir un amarre cuadrado para mesa de patrulla",
        ],
      },
      caminantes: {
        title: "Puente de Cuerdas y Pionería",
        summary: "Diseña y tensa un sistema de amarres diagonales y redondos.",
        steps: [
          "Calcular tensión de anclajes naturales sin dañar árboles",
          "Ejecutar amarre redondo y diagonal en trípode",
          "Probar resistencia de la estructura con la unidad",
        ],
      },
      rovers: {
        title: "Instructor de Pionería Segura",
        summary: "Guía a jóvenes de Tropa en la construcción de portadas de campamento.",
        steps: [
          "Revisar estado y carga límite de cuerdas",
          "Enseñar inspección de seguridad en amarres",
          "Documentar plano técnico de la construcción",
        ],
      },
    },
  },
  {
    id: "orientacion",
    icon: "🧭",
    title: "Mirador de Orientación",
    badgeName: "Orientación",
    wslzRef: "Navigation – Basic",
    evidenceType: "media",
    evidencePrompt: "Sube una foto de tu brújula, croquis del recorrido o pista natural encontrada.",
    xpReward: 130,
    requiredXp: 150,
    posRatio: { x: 0.14, y: 0.65, z: -0.06 },
    desc: "Lectura de mapa, brújula y rutas por los senderos de El Bosque.",
    missionsByBranch: {
      manada: {
        title: "Los 4 Puntos Cardinales",
        summary: "Ubica Norte, Sur, Este y Oeste usando el sol y referencias del bosque.",
        steps: [
          "Identificar por dónde sale el sol en el campamento",
          "Seguir pistas naturales de 50 metros",
          "Encontrar el tótem escondido en el sendero",
        ],
      },
      tropa: {
        title: "Ruta por Azimut",
        summary: "Navega 3 puntos de control usando brújula y conteo de pasos.",
        steps: [
          "Medir tu paso doble en 100 metros planos",
          "Tomar rumbo en grados hacia el punto de control",
          "Registrar código de cada baliza en el mapa",
        ],
      },
      caminantes: {
        title: "Cartografía Topográfica de Costa Rica",
        summary: "Interpreta curvas de nivel y planifica una caminata de travesía.",
        steps: [
          "Identificar crestas, valles y quebradas en mapa IGN",
          "Calcular desnivel acumulado de la ruta",
          "Definir puntos de evacuación y agua potable",
        ],
      },
      rovers: {
        title: "Trazado de Rally Regional",
        summary: "Diseña un circuito de orientación offline para un evento distrital.",
        steps: [
          "Georreferenciar 8 estaciones en terreno",
          "Validar accesibilidad y seguridad del recorrido",
          "Generar hoja de control para dirigentes",
        ],
      },
    },
  },
  {
    id: "auxilios",
    icon: "🩹",
    title: "Puesto de Primeros Auxilios",
    badgeName: "Primeros Auxilios I",
    wslzRef: "First Aid – Level 1",
    evidenceType: "media",
    evidencePrompt: "Sube una foto de tu botiquín armado o práctica de vendaje con tu patrulla.",
    xpReward: 140,
    requiredXp: 150,
    posRatio: { x: -0.2, y: 0.4, z: 0.22 },
    desc: "Prevención de accidentes, armado de botiquín y respuesta en montaña.",
    missionsByBranch: {
      manada: {
        title: "Mi Primer Botiquín",
        summary: "Conoce qué lleva un botiquín básico y cómo pedir ayuda a un adulto.",
        steps: [
          "Identificar gasas, curitas, alcohol y suero",
          "Simular limpieza básica de un raspón",
          "Memorizar el número de emergencias 9-1-1",
        ],
      },
      tropa: {
        title: "Atención en Sendero",
        summary: "Actúa ante esguinces, insolación o heridas leves durante una caminata.",
        steps: [
          "Aplicar vendaje funcional en tobillo",
          "Reconocer signos de deshidratación",
          "Improvisar camilla con bordones y chaquetas",
        ],
      },
      caminantes: {
        title: "Protocolo PAS y RCP Básico",
        summary: "Aplica Proteger, Avisar y Socorrer en un simulacro de emergencia.",
        steps: [
          "Evaluar seguridad de la escena antes de acercarse",
          "Practicar posición lateral de seguridad",
          "Ejecutar ciclo básico de RCP en maniquí",
        ],
      },
      rovers: {
        title: "Plan de Emergencias de Campamento",
        summary: "Coordina el puesto de salud y rutas de traslado en zonas remotas.",
        steps: [
          "Auditar inventario médico completo del grupo",
          "Establecer protocolo de comunicación sin señal",
          "Dirigir simulacro de evacuación con patrullas",
        ],
      },
    },
  },
  {
    id: "servicio",
    icon: "🌱",
    title: "Bosque y Servicio Comunitario",
    badgeName: "Servicio Comunitario",
    wslzRef: "Community Service",
    evidenceType: "media",
    evidencePrompt: "Sube una foto antes/después del área limpia, estación de reciclaje o árbol sembrado.",
    xpReward: 160,
    requiredXp: 350,
    posRatio: { x: 0.2, y: 0.5, z: 0.22 },
    desc: "Dejar el mundo en mejores condiciones: reforestación y acción social.",
    missionsByBranch: {
      manada: {
        title: "Guardianes del Agua y Árboles",
        summary: "Adopta un árbol nativo y aprende por qué protege los ríos de Costa Rica.",
        steps: [
          "Identificar 3 especies de árboles del bosque",
          "Recoger residuos plásticos del área común",
          "Registrar compromiso diario de ahorro de agua",
        ],
      },
      tropa: {
        title: "Brigada de Reciclaje y Sendero",
        summary: "Organiza una jornada de limpieza y separación de residuos con tu patrulla.",
        steps: [
          "Instalar estación de separación (orgánico, plástico, aluminio)",
          "Pesar y registrar material recuperado",
          "Compartir reporte fotográfico con la comunidad",
        ],
      },
      caminantes: {
        title: "Proyecto de Reforestación Local",
        summary: "Planifica la siembra de árboles nativos en alianza con la comunidad.",
        steps: [
          "Seleccionar especies autóctonas de la zona",
          "Preparar abono orgánico y hoyos de siembra",
          "Asignar plan de riego y seguimiento por 6 meses",
        ],
      },
      rovers: {
        title: "Impacto Social Sostenible",
        summary: "Lidera una alianza comunitaria alineada con los ODS y Guías y Scouts CR.",
        steps: [
          "Diagnosticar necesidad real en la comunidad vecina",
          "Convocar voluntarios y gestionar recursos locales",
          "Medir impacto y entregar memoria al grupo",
        ],
      },
    },
  },
];

// --- FASE 2: COMUNIDAD VIVA (EVENTOS Y VECINOS 3D EN EL BARRIO EL BOSQUE) ---
export const COMMUNITY_EVENTS = [
  {
    id: "evt_abuelita",
    icon: "👵",
    label: "Ayudar a Doña Marta",
    title: "Cruce Seguro con Doña Marta",
    npcType: "elder",
    // Near the Boulevard intersection right outside Parque El Bosque
    worldPos: { x: 0.9, z: 1.55 },
    xpReward: 90,
    communityPoints: 25,
    evidenceType: "honor",
    story:
      "Doña Marta viene de la pulpería con sus bolsas y necesita ayuda para cruzar el bulevar con seguridad.",
    honorNote:
      "Por respeto y dignidad hacia las personas, NUNCA pedimos fotos de vecinos ni adultos mayores. Esta buena acción se valida con tu Honor Guía y Scout y bitácora.",
    actionLabel: "Acompañar a Doña Marta y Registrar Buena Acción",
  },
  {
    id: "evt_perrito",
    icon: "🐶",
    label: "Perrito Perdido",
    title: "Rescatar a Canela cerca de la Pulpería",
    npcType: "dog",
    worldPos: { x: 2.35, z: -0.6 },
    xpReward: 100,
    communityPoints: 30,
    evidenceType: "honor",
    story:
      "Canela se soltó de su correa y anda desorientada cerca de las casas del bloque este. Tiene collar con el nombre de la familia.",
    honorNote:
      "Cuida siempre a las mascotas con calma y respeto. Registra cómo ayudaste a devolver a Canela mediante Honor Guía y Scout.",
    actionLabel: "Guiar a Canela a Casa (Honor Guía y Scout)",
  },
  {
    id: "evt_lote",
    icon: "♻️",
    label: "Limpiar Acera / Lote",
    title: "Jornada de Limpieza y Reciclaje",
    npcType: "trash",
    worldPos: { x: -2.1, z: 2.35 },
    xpReward: 130,
    communityPoints: 40,
    evidenceType: "media",
    story:
      "Se acumularon botellas plásticas y empaques junto a la esquina sur del parque. ¡Dejemos el barrio más limpio de lo que lo encontramos!",
    evidencePrompt:
      "Para el puente vida real, sube una foto antes/después de un espacio que hayas limpiado o separado para reciclaje (opcional para probar, +50 XP extra si subes evidencia real).",
    actionLabel: "Limpiar y Separar Residuos",
  },
  {
    id: "evt_ciclista",
    icon: "🩹",
    label: "Auxiliar Ciclista",
    title: "Botiquín Rápido en el Bulevar",
    npcType: "cyclist",
    worldPos: { x: 1.45, z: -3.2 },
    xpReward: 110,
    communityPoints: 35,
    evidenceType: "honor",
    story:
      "Un vecino se raspó la rodilla al esquivar un hueco en bicicleta. Necesita calma, agua limpia y una gasa del botiquín.",
    honorNote:
      "En auxilios a personas priorizamos su privacidad y bienestar: valida esta acción mediante tu compromiso de Honor Guía y Scout.",
    actionLabel: "Brindar Primeros Auxilios (Honor Guía y Scout)",
  },
  {
    id: "evt_arbol",
    icon: "🌿",
    label: "Cuidar Árbol Joven",
    title: "Riego de Roble de Sabana",
    npcType: "sapling",
    worldPos: { x: -4.2, z: -3.2 },
    xpReward: 95,
    communityPoints: 25,
    evidenceType: "media",
    story:
      "Este joven Roble de Sabana recién sembrado en Parque El Bosque necesita agua y protección en su base.",
    evidencePrompt:
      "Sube una foto cuidando una planta o árbol real en tu casa, escuela o parque (+50 XP extra con evidencia real).",
    actionLabel: "Regar y Proteger el Árbol",
  },
];

// --- FASE 2: MISIONES POR RAMA (ADAPTADAS A CADA EDAD CR) ---
export const BRANCH_MISSIONS = {
  manada: [
    {
      id: "br_manada_nudo",
      icon: "🐾",
      title: "Desafío de Seisena: Nudo Cuadrado Real",
      desc: "Practica el nudo cuadrado en casa con un cordón y enséñaselo a alguien de tu familia.",
      xpReward: 110,
      evidenceType: "media",
      evidencePrompt: "Sube una foto o video corto de tu nudo cuadrado real.",
    },
    {
      id: "br_manada_buena_accion",
      icon: "💛",
      title: "La Buena Acción Diaria de la Manada",
      desc: "Ayuda en casa o a un vecino sin esperar recompensa (sin fotos invasivas, por Honor Guía y Scout).",
      xpReward: 90,
      evidenceType: "honor",
      honorNote: "Cuéntanos en tu bitácora cuál fue tu buena acción de hoy.",
    },
  ],
  tropa: [
    {
      id: "br_tropa_pioneria",
      icon: "🏕️",
      title: "Reto de Patrulla: Amarre Cuadrado y Trípode",
      desc: "Arma un mini trípode con 3 palos o bordones usando amarre redondo/trípode firme.",
      xpReward: 135,
      evidenceType: "media",
      evidencePrompt: "Sube una foto de tu trípode o amarre de patrulla.",
    },
    {
      id: "br_tropa_vecino",
      icon: "🤝",
      title: "Servicio de Patrulla en el Barrio",
      desc: "Acompaña o apoya a un vecino o adulto mayor de tu comunidad siguiendo la Ley Guía y Scout.",
      xpReward: 115,
      evidenceType: "honor",
      honorNote: "Por dignidad y privacidad, valida este servicio con tu palabra de Honor Guía y Scout.",
    },
  ],
  caminantes: [
    {
      id: "br_tsuri_mapa",
      icon: "🧭",
      title: "Expedición Tsúri: Diagnóstico Ambiental",
      desc: "Identifica un punto crítico de residuos o reciclaje en tu comunidad y documenta cómo mejorarlo.",
      xpReward: 150,
      evidenceType: "media",
      evidencePrompt: "Sube una foto del punto ambiental o acción de reciclaje realizada.",
    },
    {
      id: "br_tsuri_mentoria",
      icon: "🔥",
      title: "Mentoría a Menores de Manada o Tropa",
      desc: "Dedica 15 minutos a enseñar una habilidad Guía y Scout (nudos, brújula o fogón) a un compañero menor.",
      xpReward: 130,
      evidenceType: "honor",
      honorNote: "Registra en tu bitácora qué enseñaste y cómo le fue a tu compañero.",
    },
  ],
  rovers: [
    {
      id: "br_rover_proyecto",
      icon: "🌍",
      title: "Proyecto de Servicio Sostenible",
      desc: "Coordina una micro-jornada de limpieza, reciclaje o donación en tu comunidad.",
      xpReward: 170,
      evidenceType: "media",
      evidencePrompt: "Sube una foto del resultado de tu jornada (sin exponer rostros sin permiso).",
    },
    {
      id: "br_rover_dirigente",
      icon: "⚜️",
      title: "Acompañamiento y Liderazgo de Grupo",
      desc: "Revisa y apoya el progreso de al menos dos jóvenes del grupo en sus retos semanales.",
      xpReward: 140,
      evidenceType: "honor",
      honorNote: "Valida tu acompañamiento en la bitácora de Honor Guía y Scout.",
    },
  ],
};

// --- FASE 2: MISIONES COLECTIVAS DE GRUPO (HACEN CRECER EL CAMPAMENTO 3D EN PARQUE EL BOSQUE) ---
export const GROUP_MISSIONS = [
  {
    id: "grp_porton",
    icon: "🪵",
    title: "Construir el Portón Pionero del Grupo",
    desc: "Aporta evidencia de nudos/amarres reales para levantar el portón de entrada 3D en Parque El Bosque.",
    targetContributions: 3,
    xpReward: 150,
    communityPoints: 50,
    campUpgrade: "gate",
    campUpgradeLabel: "Portón Pionero 3D en Parque El Bosque",
    evidenceType: "media",
    evidencePrompt: "Sube una foto de un nudo o amarre que aporte al Portón Pionero del grupo.",
  },
  {
    id: "grp_tiendas",
    icon: "⛺",
    title: "Levantar Zona de Tiendas del Grupo",
    desc: "Completa preparativos de campamento junto a tus compañeros para instalar tiendas 3D junto a la fogata.",
    targetContributions: 3,
    xpReward: 160,
    communityPoints: 55,
    campUpgrade: "tents",
    campUpgradeLabel: "Tiendas de Campaña 3D en Parque El Bosque",
    evidenceType: "media",
    evidencePrompt: "Sube una foto de tu mochila lista, tienda o equipo de campamento.",
  },
  {
    id: "grp_reciclaje",
    icon: "♻️",
    title: "Estación de Reciclaje Comunitario",
    desc: "Registra acciones ecológicas del grupo para instalar la estación verde 3D en el parque.",
    targetContributions: 2,
    xpReward: 140,
    communityPoints: 60,
    campUpgrade: "recycling",
    campUpgradeLabel: "Estación de Reciclaje 3D en Parque El Bosque",
    evidenceType: "honor",
    honorNote: "Describe tu aporte de reciclaje o ahorro de agua para el grupo.",
  },
];
