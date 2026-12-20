const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

function getCliFlagValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefixed = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : null;
}

const cliPort = Number(getCliFlagValue("--port"));
const PORT =
  (Number.isInteger(cliPort) && cliPort > 0 && cliPort <= 65535 ? cliPort : null) ||
  Number(process.env.PORT) ||
  3000;
const HOST = getCliFlagValue("--host") || "0.0.0.0";
const IS_DEV = process.env.NODE_ENV !== "production" && process.argv.includes("--dev");
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data", "groups");

fs.mkdirSync(DATA_DIR, { recursive: true });

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".obj": "text/plain; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
};

// Live Multiplayer Rooms by Group Number: Map<groupNum, { clients: Map<id, res>, players: Map<id, data> }>
const rooms = new Map();
// Persistent Group States cached in memory + flushed atomically to disk
const groupStates = new Map();
const pendingSaves = new Map();

function normalizeGroupId(raw) {
  const cleaned = String(raw || "10").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16);
  return cleaned || "10";
}

function createDefaultGroupState() {
  return {
    version: 1,
    updatedAt: Date.now(),
    xp: 0,
    communityPoints: 0,
    completedZones: [],
    completedEvents: [],
    completedLandmarks: [],
    collectedSecrets: [],
    patrolScores: {
      aguilas: 0,
      jaguares: 0,
      quetzales: 0,
      tucanes: 0,
    },
    eventCooldowns: {},
    completedBranchMissions: [],
    groupMissionProgress: {},
    checkedSteps: {},
    bitacora: [],
    fogReveals: [], // Array of [x, z, r] quantized world points
    treeState: {
      stage: 0, // 0: Brote, 1: Limpio, 2: Regado, 3: Protegido, 4: Florecido 🌸
      lastCareDate: null, // "YYYY-MM-DD"
      treesBloomed: 0,
    },
    groupConfig: {
      scarfPrimary: "#16a34a",
      scarfBorder: "#facc15",
      leaderPin: "1915",
    },
  };
}

function sanitizeStateForClient(state) {
  const cfg = state.groupConfig || {};
  return {
    ...state,
    groupConfig: {
      scarfPrimary: cfg.scarfPrimary || "#16a34a",
      scarfBorder: cfg.scarfBorder || "#facc15",
    },
  };
}

function computeImpactMetrics(groupNum, state) {
  const entries = Array.isArray(state.bitacora) ? state.bitacora : [];
  const approvedCount = entries.filter((e) => e.status === "approved").length;
  const pendingCount = entries.filter((e) => !e.status || e.status === "pending").length;
  const realPhotoCount = entries.filter((e) => Boolean(e.thumb)).length;
  const honorCount = entries.filter((e) => (e.mode || "").includes("Honor")).length;
  const minigameCount = entries.filter((e) => (e.mode || "").includes("Minijuego")).length;
  const uniqueAuthors = new Set(entries.map((e) => e.author).filter(Boolean)).size;
  const byBranch = {};
  entries.forEach((e) => {
    const b = e.branch || "General";
    byBranch[b] = (byBranch[b] || 0) + 1;
  });
  const estimatedServiceHours = Math.round(((entries.length - minigameCount) * 0.5 + (state.communityPoints || 0) / 40) * 10) / 10;
  return {
    group: normalizeGroupId(groupNum),
    xp: state.xp || 0,
    communityPoints: state.communityPoints || 0,
    totalEntries: entries.length,
    approvedCount,
    pendingCount,
    realPhotoCount,
    honorCount,
    minigameCount,
    uniqueParticipants: uniqueAuthors,
    completedZonesCount: (state.completedZones || []).length,
    completedEventsCount: (state.completedEvents || []).length,
    fogCellsExplored: (state.fogReveals || []).length,
    estimatedServiceHours: Math.max(0, estimatedServiceHours),
    byBranch,
    updatedAt: state.updatedAt || Date.now(),
  };
}

function groupFilePath(groupNum) {
  return path.join(DATA_DIR, `group_${normalizeGroupId(groupNum)}.json`);
}

function getGroupState(groupNum) {
  const key = normalizeGroupId(groupNum);
  if (groupStates.has(key)) return groupStates.get(key);

  const filePath = groupFilePath(key);
  let loaded = createDefaultGroupState();
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(raw);
      loaded = { ...createDefaultGroupState(), ...parsed };
      if (!Array.isArray(loaded.fogReveals)) loaded.fogReveals = [];
      if (!Array.isArray(loaded.bitacora)) loaded.bitacora = [];
    }
  } catch (err) {
    console.warn(`Could not read group state for ${key}:`, err.message);
  }
  groupStates.set(key, loaded);
  return loaded;
}

function flushGroupToDisk(groupNum) {
  const key = normalizeGroupId(groupNum);
  const state = groupStates.get(key);
  if (!state) return;
  const filePath = groupFilePath(key);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(state), "utf8");
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.error(`Failed saving group ${key}:`, err.message);
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
  }
}

function scheduleSaveGroup(groupNum, immediate = false) {
  const key = normalizeGroupId(groupNum);
  if (pendingSaves.has(key)) {
    clearTimeout(pendingSaves.get(key));
    pendingSaves.delete(key);
  }
  if (immediate) {
    flushGroupToDisk(key);
    return;
  }
  const timer = setTimeout(() => {
    pendingSaves.delete(key);
    flushGroupToDisk(key);
  }, 250);
  pendingSaves.set(key, timer);
}

function fogCellKey(x, z) {
  return `${Math.round(x * 2)},${Math.round(z * 2)}`;
}

function appendFogReveals(state, reveals) {
  if (!Array.isArray(reveals) || reveals.length === 0) return [];
  const existing = new Set();
  for (let i = 0; i < state.fogReveals.length; i++) {
    const pt = state.fogReveals[i];
    existing.add(fogCellKey(pt[0], pt[1]));
  }
  const added = [];
  for (let i = 0; i < reveals.length; i++) {
    const pt = reveals[i];
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const x = Math.round(Number(pt[0]) * 100) / 100;
    const z = Math.round(Number(pt[1]) * 100) / 100;
    const r = Math.min(40, Math.max(8, Math.round(Number(pt[2]) || 20)));
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const k = fogCellKey(x, z);
    if (!existing.has(k) && state.fogReveals.length < 6000) {
      existing.add(k);
      const entry = [x, z, r];
      state.fogReveals.push(entry);
      added.push(entry);
    }
  }
  return added;
}

function mergeGroupState(groupNum, payload) {
  const current = getGroupState(groupNum);
  const incoming = payload.state || payload.patch || {};

  // XP & Community Points: support additive deltas for concurrent completions,
  // or monotonic max when syncing offline local state.
  if (typeof payload.xpDelta === "number" && payload.xpDelta > 0) {
    current.xp += Math.round(payload.xpDelta);
  } else if (typeof incoming.xp === "number") {
    current.xp = Math.max(current.xp, Math.round(incoming.xp));
  }

  if (typeof payload.communityPointsDelta === "number" && payload.communityPointsDelta > 0) {
    current.communityPoints += Math.round(payload.communityPointsDelta);
  } else if (typeof incoming.communityPoints === "number") {
    current.communityPoints = Math.max(current.communityPoints, Math.round(incoming.communityPoints));
  }

  // Union arrays
  const unionStrings = (baseArr, addArr) => {
    if (!Array.isArray(addArr)) return baseArr;
    const set = new Set(Array.isArray(baseArr) ? baseArr : []);
    addArr.forEach((v) => {
      if (typeof v === "string" && v.length > 0 && v.length <= 80) set.add(v);
    });
    return Array.from(set);
  };

  current.completedZones = unionStrings(current.completedZones, incoming.completedZones);
  current.completedEvents = unionStrings(current.completedEvents, incoming.completedEvents);
  current.completedLandmarks = unionStrings(current.completedLandmarks, incoming.completedLandmarks);
  current.collectedSecrets = unionStrings(current.collectedSecrets, incoming.collectedSecrets);
  current.completedBranchMissions = unionStrings(
    current.completedBranchMissions,
    incoming.completedBranchMissions
  );

  // Patrol leaderboard scores (additive deltas or monotonic max)
  current.patrolScores = current.patrolScores || { aguilas: 0, jaguares: 0, quetzales: 0, tucanes: 0 };
  const validPatrols = new Set(["aguilas", "jaguares", "quetzales", "tucanes"]);
  if (payload.patrolPointsDelta && typeof payload.patrolPointsDelta === "object") {
    for (const [pId, delta] of Object.entries(payload.patrolPointsDelta)) {
      if (!validPatrols.has(pId)) continue;
      const d = Math.max(0, Math.round(Number(delta) || 0));
      if (d > 0) current.patrolScores[pId] = (current.patrolScores[pId] || 0) + d;
    }
  } else if (incoming.patrolScores && typeof incoming.patrolScores === "object") {
    for (const [pId, pts] of Object.entries(incoming.patrolScores)) {
      if (!validPatrols.has(pId)) continue;
      const n = Math.max(0, Math.round(Number(pts) || 0));
      current.patrolScores[pId] = Math.max(current.patrolScores[pId] || 0, n);
    }
  }

  // Event cooldowns (keep latest timestamp per event, or clear in Demo Mode)
  if (payload.clearCooldowns) {
    current.eventCooldowns = {};
  } else if (incoming.eventCooldowns && typeof incoming.eventCooldowns === "object") {
    for (const [evtId, ts] of Object.entries(incoming.eventCooldowns)) {
      const n = Number(ts);
      if (Number.isFinite(n)) {
        current.eventCooldowns[evtId] = Math.max(current.eventCooldowns[evtId] || 0, n);
      }
    }
  }

  // Shared 4-day Roble de Sabana Tree State
  if (incoming.treeState && typeof incoming.treeState === "object") {
    current.treeState = current.treeState || { stage: 0, lastCareDate: null, treesBloomed: 0 };
    const inc = incoming.treeState;
    if (payload.replaceTreeState) {
      current.treeState = {
        stage: Math.max(0, Math.min(4, Math.round(Number(inc.stage) || 0))),
        lastCareDate: inc.lastCareDate ? String(inc.lastCareDate).slice(0, 16) : null,
        treesBloomed: Math.max(current.treeState.treesBloomed || 0, Math.round(Number(inc.treesBloomed) || 0)),
      };
    } else {
      current.treeState.treesBloomed = Math.max(
        current.treeState.treesBloomed || 0,
        Math.round(Number(inc.treesBloomed) || 0)
      );
      if (typeof inc.stage === "number" && inc.stage > (current.treeState.stage || 0)) {
        current.treeState.stage = Math.min(4, Math.round(inc.stage));
      }
      if (inc.lastCareDate && (!current.treeState.lastCareDate || inc.lastCareDate > current.treeState.lastCareDate)) {
        current.treeState.lastCareDate = String(inc.lastCareDate).slice(0, 16);
      }
    }
  }

  // Group mission progress (support additive deltas or monotonic max)
  if (payload.groupMissionDeltas && typeof payload.groupMissionDeltas === "object") {
    for (const [mId, delta] of Object.entries(payload.groupMissionDeltas)) {
      const d = Math.max(0, Math.round(Number(delta) || 0));
      if (d > 0) {
        current.groupMissionProgress[mId] = (current.groupMissionProgress[mId] || 0) + d;
      }
    }
  } else if (incoming.groupMissionProgress && typeof incoming.groupMissionProgress === "object") {
    for (const [mId, count] of Object.entries(incoming.groupMissionProgress)) {
      const c = Math.max(0, Math.round(Number(count) || 0));
      current.groupMissionProgress[mId] = Math.max(current.groupMissionProgress[mId] || 0, c);
    }
  }

  // Checked steps (replace per key if explicit update, otherwise union)
  if (incoming.checkedSteps && typeof incoming.checkedSteps === "object") {
    for (const [stepKey, steps] of Object.entries(incoming.checkedSteps)) {
      if (!Array.isArray(steps)) continue;
      if (payload.replaceCheckedSteps) {
        current.checkedSteps[stepKey] = steps.map(Number).filter(Number.isFinite);
      } else {
        const merged = new Set([...(current.checkedSteps[stepKey] || []), ...steps.map(Number)]);
        current.checkedSteps[stepKey] = Array.from(merged).filter(Number.isFinite);
      }
    }
  }

  // Bitácora entries (deduplicated by id or signature, newest first, capped at 40)
  const incomingEntries = Array.isArray(payload.bitacoraEntries)
    ? payload.bitacoraEntries
    : Array.isArray(incoming.bitacora)
    ? incoming.bitacora
    : [];

  if (incomingEntries.length > 0) {
    const byKey = new Map();
    const entryKey = (item) =>
      item.id || `${item.title || ""}|${item.author || ""}|${item.date || ""}|${item.xp || 0}|${(item.note || "").slice(0, 32)}`;

    current.bitacora.forEach((item) => byKey.set(entryKey(item), item));
    incomingEntries.forEach((item) => {
      if (!item || typeof item !== "object") return;
      const sanitized = {
        id: String(item.id || `b_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 48),
        ts: Number(item.ts) || Date.now(),
        icon: String(item.icon || "⚜️").slice(0, 8),
        title: String(item.title || "Actividad Guía y Scout").slice(0, 120),
        author: String(item.author || "Scout").slice(0, 32),
        branch: String(item.branch || "").slice(0, 48),
        mode: String(item.mode || "⚜️ Honor Guía y Scout").slice(0, 48),
        note: String(item.note || "").slice(0, 400),
        thumb:
          typeof item.thumb === "string" && item.thumb.startsWith("data:image/") && item.thumb.length < 180000
            ? item.thumb
            : null,
        xp: Math.max(0, Math.round(Number(item.xp) || 0)),
        date: String(item.date || new Date().toLocaleDateString("es-CR")).slice(0, 24),
        status: ["pending", "approved", "needs_review"].includes(item.status) ? item.status : "pending",
        reviewedBy: item.reviewedBy ? String(item.reviewedBy).slice(0, 32) : null,
        reviewedAt: item.reviewedAt ? Number(item.reviewedAt) : null,
        reviewNote: item.reviewNote ? String(item.reviewNote).slice(0, 160) : null,
      };
      const k = entryKey(sanitized);
      if (!byKey.has(k)) {
        byKey.set(k, sanitized);
      }
    });

    current.bitacora = Array.from(byKey.values())
      .sort((a, b) => (b.ts || 0) - (a.ts || 0))
      .slice(0, 40);
  }

  // Fog reveals
  if (Array.isArray(payload.fogReveals)) {
    appendFogReveals(current, payload.fogReveals);
  } else if (Array.isArray(incoming.fogReveals)) {
    appendFogReveals(current, incoming.fogReveals);
  }

  current.version = (current.version || 1) + 1;
  current.updatedAt = Date.now();
  scheduleSaveGroup(groupNum);
  return current;
}

const VALID_PATROLS = ["aguilas", "jaguares", "quetzales", "tucanes"];
const GROUP_ID_PATTERN = /^[a-zA-Z0-9_-]{1,16}$/;
const DEFAULT_GROUP_ID = "10";
const MAX_ROOMS = 200;
const ROOM_IDLE_TTL_MS = 10 * 60 * 1000;

function sanitizeFromId(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().slice(0, 64);
  return trimmed || null;
}

function sanitizePatrol(raw) {
  return VALID_PATROLS.includes(raw) ? raw : "aguilas";
}

function getRoom(groupNum) {
  // Invalid group ids (or a full room table) never allocate a new room: they share the default room.
  let key = String(groupNum === undefined || groupNum === null ? DEFAULT_GROUP_ID : groupNum);
  if (!GROUP_ID_PATTERN.test(key)) key = DEFAULT_GROUP_ID;
  if (!rooms.has(key) && key !== DEFAULT_GROUP_ID && rooms.size >= MAX_ROOMS) {
    key = DEFAULT_GROUP_ID;
  }
  if (!rooms.has(key)) {
    rooms.set(key, {
      clients: new Map(),
      players: new Map(),
      chatHistory: [],
      lastActivity: Date.now(),
    });
  }
  const room = rooms.get(key);
  room.lastActivity = Date.now();
  return room;
}

// Simple in-memory fixed-window rate limiter for POST /api/chat (per client IP)
const CHAT_RATE_WINDOW_MS = 10 * 1000;
const CHAT_RATE_MAX = 15;
const chatRateBuckets = new Map();

function getClientIp(req) {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return fwd || (req.socket && req.socket.remoteAddress) || "unknown";
}

function checkChatRateLimit(req) {
  const now = Date.now();
  const ip = getClientIp(req);
  let bucket = chatRateBuckets.get(ip);
  if (!bucket || now - bucket.start >= CHAT_RATE_WINDOW_MS) {
    bucket = { start: now, count: 0 };
    chatRateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  if (bucket.count > CHAT_RATE_MAX) {
    return Math.max(1, Math.ceil((bucket.start + CHAT_RATE_WINDOW_MS - now) / 1000));
  }
  return 0;
}

function appendRoomChat(groupNum, entry) {
  const room = getRoom(groupNum);
  room.chatHistory.push(entry);
  if (room.chatHistory.length > 30) {
    room.chatHistory.shift();
  }
  return entry;
}

function broadcast(groupNum, eventName, payload) {
  const room = getRoom(groupNum);
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [id, res] of room.clients.entries()) {
    try {
      res.write(frame);
    } catch {
      room.clients.delete(id);
      room.players.delete(id);
    }
  }
}

// Cleanup stale players every 5s
setInterval(() => {
  const now = Date.now();
  for (const [ip, bucket] of chatRateBuckets.entries()) {
    if (now - bucket.start >= CHAT_RATE_WINDOW_MS) chatRateBuckets.delete(ip);
  }
  for (const [groupNum, room] of rooms.entries()) {
    let removed = false;
    for (const [id, p] of room.players.entries()) {
      if (now - p.lastSeen > 12000) {
        room.players.delete(id);
        removed = true;
      }
    }
    if (removed) {
      broadcast(groupNum, "roster", Array.from(room.players.values()));
    }
    // Purge empty & inactive rooms (never the default room) to keep the Map bounded
    if (
      groupNum !== DEFAULT_GROUP_ID &&
      room.clients.size === 0 &&
      room.players.size === 0 &&
      now - (room.lastActivity || 0) > ROOM_IDLE_TTL_MS
    ) {
      rooms.delete(groupNum);
    }
  }
}, 5000);

function readJsonBody(req, cb, maxBytes = 64 * 1024) {
  let body = "";
  let aborted = false;
  req.on("data", (chunk) => {
    if (aborted) return;
    body += chunk;
    if (body.length > maxBytes) {
      aborted = true;
      cb(null, "Payload too large");
      // Let the 400 response flush before tearing down the socket
      const res = req._res;
      if (res && !res.writableFinished) {
        res.once("finish", () => req.destroy());
        setTimeout(() => req.destroy(), 1500).unref();
      } else {
        req.destroy();
      }
    }
  });
  req.on("end", () => {
    if (aborted) return;
    try {
      cb(JSON.parse(body || "{}"));
    } catch {
      cb(null, "Invalid JSON");
    }
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(obj));
}

let viteServer = null;

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = urlObj.pathname;
  req._res = res;

  // --- LIVE MULTIPLAYER SSE STREAM ---
  if (pathname === "/api/events" && req.method === "GET") {
    const groupNum = normalizeGroupId(urlObj.searchParams.get("group"));
    const clientId = urlObj.searchParams.get("id") || `c_${Date.now()}`;
    const room = getRoom(groupNum);
    const sharedState = getGroupState(groupNum);

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write(`event: roster\ndata: ${JSON.stringify(Array.from(room.players.values()))}\n\n`);
    res.write(
      `event: group_state\ndata: ${JSON.stringify({
        group: groupNum,
        fromClientId: null,
        state: sanitizeStateForClient(sharedState),
      })}\n\n`
    );
    res.write(`event: chat_history\ndata: ${JSON.stringify(room.chatHistory || [])}\n\n`);
    room.clients.set(clientId, res);

    req.on("close", () => {
      room.clients.delete(clientId);
      room.players.delete(clientId);
      broadcast(groupNum, "roster", Array.from(room.players.values()));
    });
    return;
  }

  // --- SHARED PERSISTENT GROUP STATE: GET ---
  if (pathname === "/api/group/state" && req.method === "GET") {
    const groupNum = normalizeGroupId(urlObj.searchParams.get("group"));
    const sharedState = getGroupState(groupNum);
    sendJson(res, 200, { ok: true, group: groupNum, state: sanitizeStateForClient(sharedState) });
    return;
  }

  // --- IMPACT METRICS REPORT FOR DIRIGENTES & RSE ---
  if (pathname === "/api/group/impact" && req.method === "GET") {
    const groupNum = normalizeGroupId(urlObj.searchParams.get("group"));
    const sharedState = getGroupState(groupNum);
    sendJson(res, 200, { ok: true, impact: computeImpactMetrics(groupNum, sharedState) });
    return;
  }

  // --- DIRIGENTE PIN CHECK & EVIDENCE REVIEW ---
  if (pathname === "/api/group/review" && req.method === "POST") {
    readJsonBody(req, (data, err) => {
      if (err || !data || !data.entryId) {
        sendJson(res, 400, { ok: false, error: err || "Missing entryId" });
        return;
      }
      const groupNum = normalizeGroupId(data.group);
      const current = getGroupState(groupNum);
      const expectedPin = (current.groupConfig && current.groupConfig.leaderPin) || "1915";
      if (String(data.pin || "").trim() !== expectedPin) {
        sendJson(res, 403, { ok: false, error: "PIN de Dirigente incorrecto" });
        return;
      }
      const target = (current.bitacora || []).find((e) => e.id === data.entryId);
      if (!target) {
        sendJson(res, 404, { ok: false, error: "Registro no encontrado en la bitácora" });
        return;
      }
      const nextStatus = data.status === "needs_review" ? "needs_review" : "approved";
      const wasApproved = target.status === "approved";
      target.status = nextStatus;
      target.reviewedBy = String(data.reviewer || "Dirigente").slice(0, 32);
      target.reviewedAt = Date.now();
      target.reviewNote = data.reviewNote ? String(data.reviewNote).slice(0, 160) : null;

      let bonusXp = 0;
      if (nextStatus === "approved" && !wasApproved) {
        bonusXp = 25;
        current.xp += bonusXp;
      }

      current.version = (current.version || 1) + 1;
      current.updatedAt = Date.now();
      scheduleSaveGroup(groupNum);

      const safeState = sanitizeStateForClient(current);
      broadcast(groupNum, "group_state", {
        group: groupNum,
        fromClientId: data.clientId || null,
        author: target.reviewedBy,
        summary:
          nextStatus === "approved"
            ? `✅ Aprobó "${target.title}" de ${target.author}${bonusXp ? ` (+${bonusXp} XP)` : ""}`
            : `🔄 Pidió mejorar "${target.title}" de ${target.author}`,
        state: safeState,
      });
      sendJson(res, 200, { ok: true, group: groupNum, bonusXp, state: safeState });
    });
    return;
  }

  // --- OFFICIAL GROUP NECKERCHIEF / CONFIG UPDATE ---
  if (pathname === "/api/group/config" && req.method === "POST") {
    readJsonBody(req, (data, err) => {
      if (err || !data) {
        sendJson(res, 400, { ok: false, error: err || "Bad request" });
        return;
      }
      const groupNum = normalizeGroupId(data.group);
      const current = getGroupState(groupNum);
      current.groupConfig = current.groupConfig || {
        scarfPrimary: "#16a34a",
        scarfBorder: "#facc15",
        leaderPin: "1915",
      };
      const hexRe = /^#[0-9a-fA-F]{6}$/;
      if (typeof data.scarfPrimary === "string" && hexRe.test(data.scarfPrimary)) {
        current.groupConfig.scarfPrimary = data.scarfPrimary;
      }
      if (typeof data.scarfBorder === "string" && hexRe.test(data.scarfBorder)) {
        current.groupConfig.scarfBorder = data.scarfBorder;
      }
      current.version = (current.version || 1) + 1;
      current.updatedAt = Date.now();
      scheduleSaveGroup(groupNum);

      const safeState = sanitizeStateForClient(current);
      broadcast(groupNum, "group_state", {
        group: groupNum,
        fromClientId: data.clientId || null,
        author: data.author ? String(data.author).slice(0, 32) : "Grupo",
        summary: `🧣 Actualizó los colores oficiales de la pañoleta del Grupo ${groupNum}`,
        state: safeState,
      });
      sendJson(res, 200, { ok: true, group: groupNum, state: safeState });
    });
    return;
  }

  // --- SHARED PERSISTENT GROUP STATE: MERGE & BROADCAST ---
  if (pathname === "/api/group/state" && req.method === "POST") {
    readJsonBody(
      req,
      (data, err) => {
        if (err || !data) {
          sendJson(res, 400, { ok: false, error: err || "Bad request" });
          return;
        }
        const groupNum = normalizeGroupId(data.group);
        const updated = mergeGroupState(groupNum, data);
        const safeState = sanitizeStateForClient(updated);
        broadcast(groupNum, "group_state", {
          group: groupNum,
          fromClientId: data.clientId || null,
          author: data.author ? String(data.author).slice(0, 32) : null,
          summary: data.summary ? String(data.summary).slice(0, 140) : null,
          state: safeState,
        });
        sendJson(res, 200, { ok: true, group: groupNum, state: safeState });
      },
      2 * 1024 * 1024
    );
    return;
  }

  // --- SHARED FOG OF WAR INCREMENTAL REVEAL ---
  if (pathname === "/api/group/fog" && req.method === "POST") {
    readJsonBody(
      req,
      (data, err) => {
        if (err || !data || !Array.isArray(data.reveals)) {
          sendJson(res, 400, { ok: false, error: err || "Bad request" });
          return;
        }
        const groupNum = normalizeGroupId(data.group);
        const current = getGroupState(groupNum);
        const added = appendFogReveals(current, data.reveals);
        if (added.length > 0) {
          current.version = (current.version || 1) + 1;
          current.updatedAt = Date.now();
          scheduleSaveGroup(groupNum);
          broadcast(groupNum, "fog_reveal", {
            group: groupNum,
            fromClientId: data.clientId || null,
            reveals: added,
          });
        }
        sendJson(res, 200, { ok: true, added: added.length, total: current.fogReveals.length });
      },
      256 * 1024
    );
    return;
  }

  // --- SHARED GROUP STATE RESET ---
  if (pathname === "/api/group/reset" && req.method === "POST") {
    readJsonBody(req, (data, err) => {
      if (err || !data) {
        sendJson(res, 400, { ok: false, error: err || "Bad request" });
        return;
      }
      const groupNum = normalizeGroupId(data.group);
      const fresh = createDefaultGroupState();
      groupStates.set(groupNum, fresh);
      scheduleSaveGroup(groupNum, true);
      const safeFresh = sanitizeStateForClient(fresh);
      broadcast(groupNum, "group_reset", {
        group: groupNum,
        fromClientId: data.clientId || null,
        author: data.author ? String(data.author).slice(0, 32) : "Dirigente",
        state: safeFresh,
      });
      sendJson(res, 200, { ok: true, group: groupNum, state: safeFresh });
    });
    return;
  }

  // --- LIVE PLAYER POSITION & STATE SYNC ---
  if (pathname === "/api/sync" && req.method === "POST") {
    readJsonBody(req, (data) => {
      if (!data || !data.id) {
        res.writeHead(400);
        res.end("Bad request");
        return;
      }
      const groupNum = normalizeGroupId(data.group);
      const room = getRoom(groupNum);
      room.players.set(data.id, {
        id: data.id,
        name: String(data.name || "Scout").slice(0, 24),
        branch: data.branch || "tropa",
        patrol: sanitizePatrol(data.patrol),
        avatarType: data.avatarType === "guia" ? "guia" : "scout",
        role: data.role === "dirigente" ? "dirigente" : "joven",
        avatarCustom: data.avatarCustom && typeof data.avatarCustom === "object" ? {
          uniformStyle: String(data.avatarCustom.uniformStyle || "rama").slice(0, 16),
          headgear: String(data.avatarCustom.headgear || "default").slice(0, 16),
          accessory: String(data.avatarCustom.accessory || "ninguno").slice(0, 16),
          packColor: String(data.avatarCustom.packColor || "oliva").slice(0, 16),
          showSash: data.avatarCustom.showSash !== false,
          badgeCount: Math.max(0, Math.min(12, Math.round(Number(data.avatarCustom.badgeCount) || 0))),
        } : null,
        x: Number(data.x) || 0,
        y: Number(data.y) || 1.05,
        z: Number(data.z) || 0,
        rotY: Number(data.rotY) || 0,
        moving: Boolean(data.moving),
        lastSeen: Date.now(),
      });
      broadcast(groupNum, "roster", Array.from(room.players.values()));
      sendJson(res, 200, { ok: true, count: room.players.size });
    });
    return;
  }

  // --- SCOUT WHISTLE / QUICK SIGNAL BROADCAST ---
  if (pathname === "/api/signal" && req.method === "POST") {
    readJsonBody(req, (data) => {
      if (!data || !data.text) {
        res.writeHead(400);
        res.end("Bad request");
        return;
      }
      const groupNum = normalizeGroupId(data.group);
      const sigPayload = {
        id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fromId: sanitizeFromId(data.id),
        name: String(data.name || "Scout").slice(0, 24),
        patrol: sanitizePatrol(data.patrol),
        kind: "alert",
        text: String(data.text).slice(0, 140),
        x: Number.isFinite(Number(data.x)) ? Number(data.x) : null,
        z: Number.isFinite(Number(data.z)) ? Number(data.z) : null,
        ts: Date.now(),
      };
      appendRoomChat(groupNum, sigPayload);
      broadcast(groupNum, "signal", sigPayload);
      broadcast(groupNum, "chat", sigPayload);
      sendJson(res, 200, { ok: true, message: sigPayload });
    });
    return;
  }

  // --- LIVE GROUP QUICK-CHAT & MAP PING ---
  if (pathname === "/api/chat" && req.method === "POST") {
    const retryAfter = checkChatRateLimit(req);
    if (retryAfter > 0) {
      res.writeHead(429, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Retry-After": String(retryAfter),
      });
      res.end(JSON.stringify({ ok: false, error: "Too many messages, slow down" }));
      req.resume();
      return;
    }
    readJsonBody(req, (data, err) => {
      if (err || !data || !data.text) {
        sendJson(res, 400, { ok: false, error: err || "Missing text" });
        return;
      }
      const text = String(data.text).trim().slice(0, 140);
      if (!text) {
        sendJson(res, 400, { ok: false, error: "Empty message" });
        return;
      }
      const groupNum = normalizeGroupId(data.group);
      const hasCoords =
        data.x !== null &&
        data.x !== undefined &&
        data.z !== null &&
        data.z !== undefined &&
        Number.isFinite(Number(data.x)) &&
        Number.isFinite(Number(data.z));
      const msg = {
        id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fromId: sanitizeFromId(data.id),
        name: String(data.name || "Scout").slice(0, 24),
        patrol: sanitizePatrol(data.patrol),
        kind: ["chat", "alert", "discovery", "ping"].includes(data.kind) ? data.kind : "chat",
        text,
        x: hasCoords ? Number(data.x) : null,
        z: hasCoords ? Number(data.z) : null,
        ts: Date.now(),
      };
      appendRoomChat(groupNum, msg);
      broadcast(groupNum, "chat", msg);
      sendJson(res, 200, { ok: true, message: msg });
    });
    return;
  }

  // --- UNKNOWN API ROUTE ---
  if (pathname.startsWith("/api/")) {
    sendJson(res, 404, { ok: false, error: "API route not found" });
    return;
  }

  // --- FAST PRE-GZIPPED & ETAG-CACHED GLB ASSET ROUTE (BOTH DEV & PROD) ---
  if (req.method === "GET" && /^\/assets\/[a-zA-Z0-9._-]+\.glb$/i.test(pathname)) {
    const fileName = path.basename(pathname);
    const candidates = [
      path.join(ROOT, "public", "assets", fileName),
      path.join(ROOT, "dist", "assets", fileName),
    ];
    const resolvedGlb = candidates.find((p) => fs.existsSync(p));
    if (resolvedGlb) {
      try {
        const stat = fs.statSync(resolvedGlb);
        const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
        if (req.headers["if-none-match"] === etag) {
          res.writeHead(304, {
            ETag: etag,
            "Cache-Control": "public, max-age=3600",
          });
          res.end();
          return;
        }
        const acceptEncoding = String(req.headers["accept-encoding"] || "");
        const wantsGzip = /\bgzip\b/i.test(acceptEncoding);
        if (!global.__glbAssetCache) global.__glbAssetCache = new Map();
        let entry = global.__glbAssetCache.get(resolvedGlb);
        if (!entry || entry.etag !== etag) {
          const rawBuf = fs.readFileSync(resolvedGlb);
          const gzBuf = zlib.gzipSync(rawBuf, { level: 6 });
          entry = { etag, rawBuf, gzBuf };
          global.__glbAssetCache.set(resolvedGlb, entry);
        }
        if (wantsGzip) {
          res.writeHead(200, {
            "Content-Type": "model/gltf-binary",
            "Content-Encoding": "gzip",
            "Content-Length": entry.gzBuf.length,
            Vary: "Accept-Encoding",
            ETag: etag,
            "Cache-Control": "public, max-age=3600",
          });
          res.end(entry.gzBuf);
        } else {
          res.writeHead(200, {
            "Content-Type": "model/gltf-binary",
            "Content-Length": entry.rawBuf.length,
            ETag: etag,
            "Cache-Control": "public, max-age=3600",
          });
          res.end(entry.rawBuf);
        }
        return;
      } catch {
        // Fall through to standard middleware/static handler
      }
    }
  }

  // --- DEV MODE: VITE MIDDLEWARE ---
  if (viteServer) {
    viteServer.middlewares(req, res, () => {
      if (!res.writableEnded) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not found");
      }
    });
    return;
  }

  // --- PRODUCTION STATIC FILE SERVER ---
  let safePath;
  try {
    safePath = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad request");
    return;
  }

  const normalizedUrlPath = path.posix.normalize(safePath.replace(/\\/g, "/"));
  const lowerPath = normalizedUrlPath.toLowerCase();
  const isBlockedStatic =
    safePath.includes("\0") ||
    normalizedUrlPath.includes("/.") ||
    lowerPath === "/data" ||
    lowerPath.startsWith("/data/") ||
    lowerPath === "/server.js" ||
    lowerPath === "/package.json" ||
    lowerPath === "/package-lock.json" ||
    lowerPath === "/render.yaml" ||
    lowerPath === "/vite.config.js" ||
    lowerPath === "/.git" ||
    lowerPath.startsWith("/.git/");

  if (isBlockedStatic) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  if (safePath === "/") safePath = "/index.html";
  const distDir = path.join(ROOT, "dist");
  const staticBase = fs.existsSync(path.join(distDir, "index.html")) ? distDir : ROOT;
  const relPath = path.normalize(safePath).replace(/^([/\\])+/, "").replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = path.resolve(staticBase, relPath);

  if (filePath !== staticBase && !filePath.startsWith(staticBase + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || "application/octet-stream";
    const cacheHeader = ext === ".obj" ? "public, max-age=86400" : "no-cache";
    const acceptEncoding = String(req.headers["accept-encoding"] || "");
    const compressible =
      stat.size > 1024 &&
      (ext === ".js" ||
        ext === ".mjs" ||
        ext === ".css" ||
        ext === ".html" ||
        ext === ".json" ||
        ext === ".svg" ||
        ext === ".glb" ||
        ext === ".gltf" ||
        ext === ".wasm");
    if (compressible && /\bgzip\b/i.test(acceptEncoding)) {
      res.writeHead(200, {
        "Content-Type": mime,
        "Content-Encoding": "gzip",
        Vary: "Accept-Encoding",
        "Cache-Control": cacheHeader,
      });
      const gz = zlib.createGzip({ level: 6 });
      fs.createReadStream(filePath).on("error", () => res.end()).pipe(gz).pipe(res);
      return;
    }
    res.writeHead(200, {
      "Content-Type": mime,
      "Content-Length": stat.size,
      "Cache-Control": cacheHeader,
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

async function startServer() {
  if (IS_DEV) {
    const { createServer: createViteServer } = await import("vite");
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
      },
      appType: "spa",
    });
  }

  server.listen(PORT, HOST, () => {
    const modeLabel = IS_DEV ? "Dev (Vite + API)" : "Production (Static + API)";
    console.log(`Misión Guía y Scout CR Live Server [${modeLabel}] running on http://${HOST}:${PORT}`);
    console.log(`Persistent Group Data Dir: ${DATA_DIR}`);
  });
}

function shutdown() {
  server.close(async () => {
    if (viteServer) {
      try {
        await viteServer.close();
      } catch {
        // ignore close errors
      }
    }
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
