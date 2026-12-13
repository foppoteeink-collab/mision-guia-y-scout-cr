# Misión Guía y Scout CR — Hoja de Ruta y Contexto Maestro (Guías y Scouts de Costa Rica)

## 1. Estado actual del proyecto
- **Ubicación del prototipo web:** `/Users/creativeproduction3/Proyectos/Guia y Scou Rush/web-prototype/`
- **Archivos principales:** `index.html`, `styles.css`, `data.js`, `app.js`, `assets/el_bosque_terraprinter.com.obj`
- **Tecnología:** HTML + CSS + JavaScript (Three.js vía CDN, sin Unity).
- **Servidor local:** `cd "/Users/creativeproduction3/Proyectos/Guia y Scou Rush/web-prototype" && python3 -m http.server 8765` → `http://localhost:8765`
- **Qué ya funciona:**
  - Terreno 3D `el_bosque_terraprinter.com.obj` acostado horizontalmente y coloreado por elevación.
  - Entrada por **Número de Grupo** (ej. Grupo 10) y **Rama** (Manada, Tropa, Comunidad Tsúri, Rovers), con progreso independiente por grupo en `localStorage`.
  - Cámara isométrica fija estilo *Age of Empires*, personaje Scout caminando con clic o `WASD`/flechas, compañeros simulados y Niebla de Guerra persistente.

## 2. Decisiones de diseño aterrizadas
- **Escala real del mapa:** ~**700 m × 700 m**. El **Parque Central** (zona arbolada en el centro) es el punto de inicio y base scout; alrededor están las cuadras con casas y edificios.
- **Movimiento y colisiones:** velocidad realista a esa escala, mayor zoom cercano y bloqueo de techos/edificios para caminar solo por calles, aceras y parque.
- **Niebla Blanca 3D permanente:** reemplazar la capa oscura plana por **nubes/neblina blanca 3D** que se disipan al explorar y **nunca se vuelven a tapar** para ese grupo.
- **Estructura Guías y Scouts de Costa Rica:**
  - Mapa privado por **Número de Grupo** (ej. Grupo 10).
  - **4 Ramas:** Manada (Lobatos/Vesnas), Tropa (Guías y Scouts), Comunidad (Tsúri) y Rovers/Dirigentes.
  - **3 tipos de misiones:** Individuales, por Rama y colectivas de Grupo (con habilidades base como nudos adaptadas a cada edad).
- **Comunidad Viva:** habitantes y eventos dinámicos en las cuadras alrededor del parque (adultos mayores que necesitan ayuda, mascotas perdidas, lotes por limpiar, reciclaje, primeros auxilios).
- **Puente Vida Real ↔ Juego:**
  - Evidencias con **foto o video corto** para logros tangibles (nudos reales, antes/después de limpiar un lote, fogón, botiquín).
  - Buenas acciones con personas (ej. ayudar a un adulto mayor) **sin fotos invasivas**, validadas por **Honor Scout** / bitácora / dirigente.
  - Cada avance real hace crecer visualmente el campamento virtual.
- **Juegos Guías y Scouts estilo Roblox dentro del mapa (construidos poco a poco, primero vs Bot y luego multijugador en vivo):**
  1. **Robando la Caza (Modo Batalla 1v1 o equipos):** niebla blanca por equipo, fase de esconder banderín en el mapa, búsqueda y **duelo 🔥 Fuego / 🪵 Madera / 💧 Agua** al cruzarse.
  2. **Duelo de Nudos y Juego de Kim** (contrarreloj).
  3. **Rally de Claves y Pistas Scout** (Morse, Semáforo, Clave Murciélago por las cuadras).
  4. **Argolla India** (cancha con bordonero, máx. 3 pasos, 3 pases seguidos para encestar en el bordón) y **Robar el Pañuelo / Bandera**.

## 3. Orden de ejecución por fases
- **Fase 1 — Base Realista 700×700 + Niebla Blanca 3D:** calibrar velocidad, zoom cercano, colisiones contra edificios/techos, inicio en Parque Central y Niebla Blanca 3D permanente.
- **Fase 2 — Comunidad Viva + Misiones (Individual / Rama / Grupo) + Evidencia Real:** NPCs/eventos en cuadras, 3 tipos de misión y módulo de foto/video real + Honor Scout.
- **Fase 3 — Minijuego 1: "Robando la Caza" (vs Bot):** Modo Batalla sobre el mapa, niebla por equipo, esconder banderín y duelo **🔥 Fuego / 🪵 Madera / 💧 Agua**.
- **Fase 4 — Minijuegos 2 y 3 (vs Bot / Solitario):** *Duelo de Nudos / Juego de Kim* y *Rally de Claves Scout* en el parque y cuadras.
- **Fase 5 — Minijuegos 4 y 5 (Canchas del Parque):** *Argolla India* y *Robar el Pañuelo / Bandera*.
- **Fase 6 — Multijugador Real en Tiempo Real (Firebase / WebSockets):** conectar salas por Número de Grupo (ej. Grupo 10) para explorar y jugar todos los minijuegos en vivo desde distintos dispositivos.
