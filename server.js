const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 8765;
const ROOT = __dirname;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".obj": "text/plain; charset=utf-8",
};

// Live Multiplayer Rooms by Group Number: Map<groupNum, { clients: Map<id, res>, players: Map<id, data> }>
const rooms = new Map();

function getRoom(groupNum) {
  const key = String(groupNum || "10");
  if (!rooms.has(key)) {
    rooms.set(key, { clients: new Map(), players: new Map() });
  }
  return rooms.get(key);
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
  }
}, 5000);

function readJsonBody(req, cb) {
  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
    if (body.length > 64 * 1024) req.destroy();
  });
  req.on("end", () => {
    try {
      cb(JSON.parse(body || "{}"));
    } catch {
      cb(null);
    }
  });
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host}`);
  const pathname = urlObj.pathname;

  // --- LIVE MULTIPLAYER SSE STREAM ---
  if (pathname === "/api/events" && req.method === "GET") {
    const groupNum = urlObj.searchParams.get("group") || "10";
    const clientId = urlObj.searchParams.get("id") || `c_${Date.now()}`;
    const room = getRoom(groupNum);

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });
    res.write(`event: roster\ndata: ${JSON.stringify(Array.from(room.players.values()))}\n\n`);
    room.clients.set(clientId, res);

    req.on("close", () => {
      room.clients.delete(clientId);
      room.players.delete(clientId);
      broadcast(groupNum, "roster", Array.from(room.players.values()));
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
      const groupNum = String(data.group || "10");
      const room = getRoom(groupNum);
      room.players.set(data.id, {
        id: data.id,
        name: String(data.name || "Scout").slice(0, 24),
        branch: data.branch || "tropa",
        x: Number(data.x) || 0,
        y: Number(data.y) || 1.05,
        z: Number(data.z) || 0,
        rotY: Number(data.rotY) || 0,
        moving: Boolean(data.moving),
        lastSeen: Date.now(),
      });
      broadcast(groupNum, "roster", Array.from(room.players.values()));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, count: room.players.size }));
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
      const groupNum = String(data.group || "10");
      broadcast(groupNum, "signal", {
        fromId: data.id,
        name: String(data.name || "Scout").slice(0, 24),
        text: String(data.text).slice(0, 120),
        x: Number(data.x) || 0,
        z: Number(data.z) || 0,
        ts: Date.now(),
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    return;
  }

  // --- STATIC FILE SERVER ---
  let safePath = decodeURIComponent(pathname);
  if (safePath === "/") safePath = "/index.html";
  const filePath = path.join(ROOT, path.normalize(safePath).replace(/^(\.\.(\/|\\|$))+/, ""));

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || "application/octet-stream";
    const cacheHeader = ext === ".obj" ? "public, max-age=86400" : "no-cache";
    res.writeHead(200, {
      "Content-Type": mime,
      "Content-Length": stat.size,
      "Cache-Control": cacheHeader,
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Misión Guía y Scout CR Live Server running on http://0.0.0.0:${PORT}`);
});
