/**
 * El-Batoul Scalable Architectural CMS Server (Node.js v26 + Native SQLite)
 * Mirrors api.php 1:1 so local testing on Windows matches Hostinger Business Hosting!
 * - SQLite storage for 500–5,000+ Projects (Max 4 photos + 1 video <= 50s)
 * - Paginated /api/projects endpoint (instant search, category filter, pinned-first sorting)
 * - Chunked 2MB upload (/api/upload-chunk) + direct upload (/api/upload)
 * - Customer Leads Inbox (/api/leads)
 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;
const STORAGE_DIR = path.join(ROOT_DIR, "storage");
const UPLOADS_DIR = path.join(ROOT_DIR, "assets", "uploads");
const CHUNKS_DIR = path.join(STORAGE_DIR, "chunks");
const DB_PATH = path.join(STORAGE_DIR, "elbatoul.sqlite");
const DATA_JS_PATH = path.join(ROOT_DIR, "data.js");

for (const dir of [STORAGE_DIR, UPLOADS_DIR, CHUNKS_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS kv_store (
    k TEXT PRIMARY KEY,
    v TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title_ar TEXT NOT NULL,
    title_en TEXT DEFAULT '',
    location_ar TEXT DEFAULT '',
    location_en TEXT DEFAULT '',
    category TEXT DEFAULT 'residential',
    sector_ar TEXT DEFAULT '',
    sector_en TEXT DEFAULT '',
    divisions_ar TEXT DEFAULT '',
    divisions_en TEXT DEFAULT '',
    desc_ar TEXT DEFAULT '',
    desc_en TEXT DEFAULT '',
    images_json TEXT DEFAULT '[]',
    video TEXT DEFAULT '',
    video_duration REAL DEFAULT 0,
    start_date TEXT DEFAULT '',
    end_date TEXT DEFAULT '',
    completed INTEGER DEFAULT 1,
    pinned INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_proj_cat ON projects(category);
  CREATE INDEX IF NOT EXISTS idx_proj_pin ON projects(pinned DESC, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_proj_sort ON projects(sort_order ASC, pinned DESC, created_at DESC);
  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT DEFAULT '',
    division TEXT DEFAULT '',
    location TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    admin_note TEXT DEFAULT '',
    channel TEXT DEFAULT 'whatsapp',
    status TEXT DEFAULT 'new',
    ip_hash TEXT DEFAULT '',
    updated_at TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    username TEXT DEFAULT 'admin',
    role TEXT DEFAULT 'superadmin',
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_username TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    actor_role TEXT DEFAULT 'editor',
    action_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

// Safe SQLite migrations for existing databases
(function ensureSchemaMigrations() {
  const projCols = new Set(db.prepare("PRAGMA table_info(projects)").all().map((c) => c.name));
  if (!projCols.has("start_date")) db.exec("ALTER TABLE projects ADD COLUMN start_date TEXT DEFAULT ''");
  if (!projCols.has("end_date")) db.exec("ALTER TABLE projects ADD COLUMN end_date TEXT DEFAULT ''");

  const leadCols = new Set(db.prepare("PRAGMA table_info(leads)").all().map((c) => c.name));
  if (!leadCols.has("email")) db.exec("ALTER TABLE leads ADD COLUMN email TEXT DEFAULT ''");
  if (!leadCols.has("channel")) db.exec("ALTER TABLE leads ADD COLUMN channel TEXT DEFAULT 'whatsapp'");
  if (!leadCols.has("admin_note")) db.exec("ALTER TABLE leads ADD COLUMN admin_note TEXT DEFAULT ''");
  if (!leadCols.has("updated_at")) db.exec("ALTER TABLE leads ADD COLUMN updated_at TEXT DEFAULT ''");
  if (!leadCols.has("ip_hash")) db.exec("ALTER TABLE leads ADD COLUMN ip_hash TEXT DEFAULT ''");

  const sessCols = new Set(db.prepare("PRAGMA table_info(sessions)").all().map((c) => c.name));
  if (!sessCols.has("username")) db.exec("ALTER TABLE sessions ADD COLUMN username TEXT DEFAULT 'admin'");
  if (!sessCols.has("role")) db.exec("ALTER TABLE sessions ADD COLUMN role TEXT DEFAULT 'superadmin'");
})();

function logActivity(user, actionType, summary) {
  try {
    const uname = (user && user.username) || "admin";
    const dname = (user && (user.displayName || user.username)) || uname;
    const role = (user && user.role) || "editor";
    db.prepare(`
      INSERT INTO activity_log (actor_username, actor_name, actor_role, action_type, summary, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(uname, dname, role, String(actionType || "action"), String(summary || "").slice(0, 300), new Date().toISOString());
    db.exec("DELETE FROM activity_log WHERE id NOT IN (SELECT id FROM activity_log ORDER BY id DESC LIMIT 200)");
  } catch (e) {
    console.error("Activity log error:", e.message);
  }
}

function extractUploadBasename(urlStr) {
  const raw = String(urlStr || "").trim().replace(/^\/+/, "");
  if (!raw.startsWith("assets/uploads/")) return "";
  const name = raw.slice("assets/uploads/".length).split("?")[0].split("#")[0];
  if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) return "";
  return /^[a-zA-Z0-9._-]+$/.test(name) ? name : "";
}

function collectMetaUploadUrls(meta) {
  const urls = [];
  if (!meta || typeof meta !== "object") return urls;
  if (meta.about && meta.about.image) urls.push(meta.about.image);
  if (Array.isArray(meta.heroSlides)) {
    meta.heroSlides.forEach((s) => { if (s && s.image) urls.push(s.image); });
  }
  if (Array.isArray(meta.divisions)) {
    meta.divisions.forEach((d) => {
      if (!d) return;
      if (d.cover) urls.push(d.cover);
      if (Array.isArray(d.works)) {
        d.works.forEach((w) => { if (w && w.image) urls.push(w.image); });
      }
    });
  }
  return urls;
}

function getReferencedUploadFiles() {
  const active = new Set();
  const addUrl = (u) => {
    const base = extractUploadBasename(u);
    if (base) active.add(base);
  };
  collectMetaUploadUrls(getKv("site_meta")).forEach(addUrl);
  const rows = db.prepare("SELECT images_json, video FROM projects").all();
  rows.forEach((r) => {
    try {
      const imgs = JSON.parse(r.images_json || "[]");
      if (Array.isArray(imgs)) imgs.forEach(addUrl);
    } catch (_) {}
    if (r.video) addUrl(r.video);
  });
  return active;
}

function cleanupUnreferencedCandidates(candidateUrls) {
  const bases = new Set();
  (candidateUrls || []).forEach((u) => {
    const base = extractUploadBasename(u);
    if (base) bases.add(base);
  });
  if (!bases.size) return 0;
  const activeSet = getReferencedUploadFiles();
  let deleted = 0;
  bases.forEach((name) => {
    if (activeSet.has(name)) return;
    const fp = path.join(UPLOADS_DIR, name);
    try {
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
        fs.unlinkSync(fp);
        deleted++;
      }
    } catch (_) {}
  });
  return deleted;
}

function hashPbkdf2(pw, salt) {
  return crypto.pbkdf2Sync(String(pw), salt, 100000, 32, "sha256").toString("hex");
}

function hashScryptLegacy(pw, salt) {
  return crypto.scryptSync(String(pw), salt, 64).toString("hex");
}

function verifyPasswordRecord(pw, rec) {
  if (!rec || !rec.hash || !rec.salt) return false;
  const attempt = rec.algo === "scrypt"
    ? hashScryptLegacy(pw, rec.salt)
    : hashPbkdf2(pw, rec.salt);
  const aBuf = Buffer.from(attempt, "hex");
  const bBuf = Buffer.from(rec.hash, "hex");
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function getKv(key) {
  const row = db.prepare("SELECT v FROM kv_store WHERE k = ?").get(key);
  return row ? JSON.parse(row.v) : null;
}

function setKv(key, obj) {
  db.prepare("INSERT INTO kv_store (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v")
    .run(key, JSON.stringify(obj));
}

// Seed SQLite from data.js on first run
(function seedIfEmpty() {
  if (!getKv("admins_v2")) {
    const oldAuth = getKv("auth");
    if (oldAuth && oldAuth.salt && oldAuth.hash && !verifyPasswordRecord("elbatoul2026", { algo: "scrypt", salt: oldAuth.salt, hash: oldAuth.hash })) {
      setKv("admins_v2", [{
        id: "admin-1",
        username: "admin",
        displayName: "الأدمن الرئيسي",
        role: "superadmin",
        algo: "scrypt",
        salt: oldAuth.salt,
        hash: oldAuth.hash,
        createdAt: new Date().toISOString()
      }]);
    } else {
      const salt = crypto.randomBytes(16).toString("hex");
      setKv("admins_v2", [{
        id: "admin-1",
        username: "admin",
        displayName: "الأدمن الرئيسي",
        role: "superadmin",
        algo: "pbkdf2",
        salt,
        hash: hashPbkdf2("elbatoul2026", salt),
        createdAt: new Date().toISOString()
      }]);
    }
  }

  let initial = null;
  if (fs.existsSync(DATA_JS_PATH)) {
    try {
      const code = fs.readFileSync(DATA_JS_PATH, "utf8");
      const fn = new Function("window", code + "\nreturn window.ELBATOUL_DATA;");
      initial = fn({});
    } catch (e) {
      console.error("Seed parse error:", e.message);
    }
  }

  if (!getKv("site_meta") && initial) {
    const divisions = initial.divisions || [];
    const meta = {
      brand: initial.brand || {},
      about: initial.about || {},
      contact: initial.contact || {},
      ui: initial.ui || {},
      heroSlides: divisions.slice(0, 5).map((d, i) => ({
        id: `slide-${i + 1}`,
        image: d.cover || "",
        titleAr: d.titleAr || "",
        titleEn: d.titleEn || ""
      })),
      marqueeItems: divisions.map((d, i) => ({
        id: `mq-${i + 1}`,
        textAr: d.titleAr || "",
        textEn: d.titleEn || d.titleAr || ""
      })),
      divisions,
      services: initial.services || [],
      projectCategories: initial.projectCategories || []
    };
    setKv("site_meta", meta);
  } else {
    const existingMeta = getKv("site_meta");
    if (existingMeta) {
      let dirty = false;
      const divs = Array.isArray(existingMeta.divisions) ? existingMeta.divisions : [];
      if (!Array.isArray(existingMeta.heroSlides) || existingMeta.heroSlides.length === 0) {
        existingMeta.heroSlides = divs.slice(0, 5).map((d, i) => ({
          id: `slide-${i + 1}`,
          image: d.cover || "",
          titleAr: d.titleAr || "",
          titleEn: d.titleEn || ""
        }));
        dirty = true;
      }
      if (!Array.isArray(existingMeta.marqueeItems) || existingMeta.marqueeItems.length === 0) {
        existingMeta.marqueeItems = divs.map((d, i) => ({
          id: `mq-${i + 1}`,
          textAr: d.titleAr || "",
          textEn: d.titleEn || d.titleAr || ""
        }));
        dirty = true;
      }
      if (dirty) setKv("site_meta", existingMeta);
    }
  }

  const countRow = db.prepare("SELECT COUNT(*) AS cnt FROM projects").get();
  if (countRow.cnt === 0 && initial && Array.isArray(initial.projects)) {
    const ins = db.prepare(`
      INSERT INTO projects (
        id, title_ar, title_en, location_ar, location_en, category,
        sector_ar, sector_en, divisions_ar, divisions_en, desc_ar, desc_en,
        images_json, video, video_duration, completed, pinned, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const now = Date.now();
    initial.projects.forEach((p, idx) => {
      const imgs = Array.isArray(p.images) ? p.images.filter(Boolean).slice(0, 4) : [];
      ins.run(
        p.id || `proj-${now}-${idx}`,
        p.titleAr || "مشروع منفذ",
        p.titleEn || "",
        p.locationAr || "",
        p.locationEn || "",
        p.category || "residential",
        p.sectorAr || "",
        p.sectorEn || "",
        p.divisionsAr || "",
        p.divisionsEn || "",
        p.descAr || "",
        p.descEn || "",
        JSON.stringify(imgs),
        p.video || "",
        Number(p.videoDuration || 0),
        p.completed === false ? 0 : 1,
        idx < 3 ? 1 : 0,
        now - idx * 1000
      );
    });
  }
})();

function rowToProject(r) {
  let imgs = [];
  try { imgs = JSON.parse(r.images_json || "[]"); } catch (_) {}
  return {
    id: r.id,
    titleAr: r.title_ar,
    titleEn: r.title_en || r.title_ar,
    rawTitleEn: r.title_en || "",
    locationAr: r.location_ar,
    locationEn: r.location_en || r.location_ar,
    rawLocationEn: r.location_en || "",
    category: r.category,
    sectorAr: r.sector_ar,
    sectorEn: r.sector_en || r.sector_ar,
    rawSectorEn: r.sector_en || "",
    divisionsAr: r.divisions_ar,
    divisionsEn: r.divisions_en || r.divisions_ar,
    rawDivisionsEn: r.divisions_en || "",
    descAr: r.desc_ar,
    descEn: r.desc_en || r.desc_ar,
    rawDescEn: r.desc_en || "",
    images: Array.isArray(imgs) ? imgs.filter(Boolean).slice(0, 4) : [],
    video: r.video || "",
    videoDuration: Number(r.video_duration || 0),
    startDate: r.start_date || "",
    endDate: r.end_date || "",
    completed: r.completed === 1,
    pinned: r.pinned === 1,
    sortOrder: Number(r.sort_order || 0),
    createdAt: r.created_at
  };
}

function getCompletedCount() {
  const r = db.prepare("SELECT COUNT(*) AS cnt FROM projects WHERE completed = 1").get();
  return Number(r.cnt || 0);
}

function getTotalProjectsCount() {
  const r = db.prepare("SELECT COUNT(*) AS cnt FROM projects").get();
  return Number(r.cnt || 0);
}

function getAdmins() {
  const list = getKv("admins_v2");
  return Array.isArray(list) ? list : [];
}

function getBearerToken(req) {
  const h = req.headers["authorization"] || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

function createSession(adminUser) {
  const tok = crypto.randomBytes(32).toString("hex");
  const expiresAt = Math.floor(Date.now() / 1000) + 86400 * 14;
  db.prepare("INSERT INTO sessions (token, username, role, expires_at) VALUES (?, ?, ?, ?)")
    .run(tok, adminUser.username, adminUser.role || "editor", expiresAt);
  return tok;
}

function getSessionUser(req) {
  const tok = getBearerToken(req);
  if (!tok) return null;
  const row = db.prepare("SELECT token, username, role, expires_at FROM sessions WHERE token = ?").get(tok);
  if (!row) return null;
  if (Math.floor(Date.now() / 1000) > Number(row.expires_at)) {
    db.prepare("DELETE FROM sessions WHERE token = ?").run(tok);
    return null;
  }
  const admins = getAdmins();
  const found = admins.find((a) => a.username === row.username);
  return found
    ? { token: tok, id: found.id, username: found.username, displayName: found.displayName || found.username, role: found.role || "editor" }
    : { token: tok, id: "", username: row.username, displayName: row.username, role: row.role || "editor" };
}

function isAuthorized(req) {
  return Boolean(getSessionUser(req));
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".ogg": "video/ogg"
};

const IMG_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".svg"]);
const VID_EXT = new Set([".mp4", ".webm", ".mov", ".ogg"]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Upload-Id, X-Chunk-Index, X-Total-Chunks, X-Filename"
};

function sendJson(res, code, obj) {
  res.writeHead(code, Object.assign({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  }, CORS_HEADERS));
  res.end(JSON.stringify(obj));
}

function readRawBuffer(req, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error("Payload exceeds chunk limit"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req, maxBytes = 10 * 1024 * 1024) {
  const buf = await readRawBuffer(req, maxBytes);
  const str = buf.toString("utf8");
  return str ? JSON.parse(str) : {};
}

function serveStatic(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME_TYPES[ext] || "application/octet-stream";

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404 Not Found");
      return;
    }

    const range = req.headers.range;
    if (range && VID_EXT.has(ext)) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
      if (start >= stat.size || end >= stat.size) {
        res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        "Content-Type": type
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": stat.size,
      "Accept-Ranges": "bytes",
      "Cache-Control": ext === ".html" || ext === ".js" || ext === ".css" ? "no-store, no-cache, must-revalidate" : "public, max-age=86400"
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }
  const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  try {
    // 1. Server Status
    if (pathname === "/api/status" && req.method === "GET") {
      const user = getSessionUser(req);
      const newLeads = db.prepare("SELECT COUNT(*) AS cnt FROM leads WHERE status = 'new'").get().cnt;
      return sendJson(res, 200, {
        ok: true,
        engine: "sqlite",
        authenticated: Boolean(user),
        user: user ? { id: user.id, username: user.username, displayName: user.displayName, role: user.role } : null,
        totalProjects: getTotalProjectsCount(),
        completedProjects: getCompletedCount(),
        newLeads: Number(newLeads || 0)
      });
    }

    // 2. Login, Logout, Profile/Password & Multi-Admin Management
    if (pathname === "/api/login" && req.method === "POST") {
      const body = await readJson(req);
      const username = (String(body.username || "admin").trim().toLowerCase()) || "admin";
      const password = String(body.password || "");
      const admins = getAdmins();
      const user = admins.find((a) => String(a.username || "").toLowerCase() === username);
      if (user && verifyPasswordRecord(password, user)) {
        const token = createSession(user);
        logActivity({ username: user.username, displayName: user.displayName || user.username, role: user.role || "editor" }, "login", "تسجيل دخول إلى لوحة الإدارة");
        return sendJson(res, 200, {
          ok: true,
          token,
          user: { id: user.id, username: user.username, displayName: user.displayName || user.username, role: user.role || "editor" }
        });
      }
      return sendJson(res, 401, { ok: false, error: "اسم المستخدم أو كلمة المرور غير صحيحة" });
    }

    if (pathname === "/api/logout" && req.method === "POST") {
      const tok = getBearerToken(req);
      if (tok) db.prepare("DELETE FROM sessions WHERE token = ?").run(tok);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/api/password" && req.method === "POST") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      const body = await readJson(req);
      const admins = getAdmins();
      const idx = admins.findIndex((a) => a.id === session.id || a.username === session.username);
      if (idx === -1) return sendJson(res, 404, { ok: false, error: "لم يتم العثور على الحساب" });

      const curPw = String(body.currentPassword || "");
      const newPw = String(body.newPassword || "").trim();
      const newUsername = body.username !== undefined ? String(body.username || "").trim().toLowerCase() : admins[idx].username;
      const newDisplay = body.displayName !== undefined ? String(body.displayName || "").trim() : admins[idx].displayName;

      if (!verifyPasswordRecord(curPw, admins[idx])) {
        return sendJson(res, 400, { ok: false, error: "كلمة المرور الحالية غير صحيحة" });
      }
      if (!newDisplay) {
        return sendJson(res, 400, { ok: false, error: "يرجى كتابة الاسم المعروض" });
      }
      if (newUsername.length < 3 || !/^[a-z0-9_.-]+$/.test(newUsername)) {
        return sendJson(res, 400, { ok: false, error: "اسم المستخدم يجب أن يكون 3 أحرف إنجليزية أو أرقام على الأقل" });
      }
      if (admins.some((a, i) => i !== idx && String(a.username || "").toLowerCase() === newUsername)) {
        return sendJson(res, 400, { ok: false, error: "اسم المستخدم مستخدم بالفعل لحساب آخر" });
      }
      if (newPw && newPw.length < 4) {
        return sendJson(res, 400, { ok: false, error: "كلمة المرور الجديدة يجب أن تكون 4 خانات على الأقل" });
      }

      const oldUsername = admins[idx].username;
      admins[idx].displayName = newDisplay;
      admins[idx].username = newUsername;
      if (newPw) {
        const salt = crypto.randomBytes(16).toString("hex");
        admins[idx].algo = "pbkdf2";
        admins[idx].salt = salt;
        admins[idx].hash = hashPbkdf2(newPw, salt);
      }
      setKv("admins_v2", admins);
      if (oldUsername !== newUsername) {
        db.prepare("UPDATE sessions SET username = ? WHERE username = ?").run(newUsername, oldUsername);
      }
      logActivity({ username: newUsername, displayName: newDisplay, role: admins[idx].role || "editor" }, "profile", "تحديث بيانات الحساب الشخصي");
      return sendJson(res, 200, {
        ok: true,
        user: { id: admins[idx].id, username: admins[idx].username, displayName: admins[idx].displayName, role: admins[idx].role }
      });
    }

    if (pathname === "/api/admins" && req.method === "GET") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      if (session.role !== "superadmin") return sendJson(res, 403, { ok: false, error: "هذا القسم مخصص للأدمن الرئيسي فقط" });
      const items = getAdmins().map((a) => ({
        id: a.id,
        username: a.username,
        displayName: a.displayName || a.username,
        role: a.role || "editor",
        createdAt: a.createdAt || ""
      }));
      return sendJson(res, 200, { ok: true, items });
    }

    if (pathname === "/api/admins" && req.method === "POST") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      if (session.role !== "superadmin") return sendJson(res, 403, { ok: false, error: "هذا القسم مخصص للأدمن الرئيسي فقط" });
      const body = await readJson(req);
      const admins = getAdmins();

      if (body.action === "create") {
        const username = String(body.username || "").trim().toLowerCase();
        const displayName = String(body.displayName || "").trim();
        const password = String(body.password || "");
        const role = body.role === "superadmin" ? "superadmin" : "editor";
        if (!displayName) return sendJson(res, 400, { ok: false, error: "الاسم المعروض مطلوب" });
        if (username.length < 3 || !/^[a-z0-9_.-]+$/.test(username)) {
          return sendJson(res, 400, { ok: false, error: "اسم المستخدم يجب أن يكون 3 أحرف إنجليزية/أرقام على الأقل" });
        }
        if (password.length < 4) return sendJson(res, 400, { ok: false, error: "كلمة المرور يجب أن تكون 4 خانات على الأقل" });
        if (admins.some((a) => String(a.username || "").toLowerCase() === username)) {
          return sendJson(res, 400, { ok: false, error: "اسم المستخدم مسجل مسبقاً" });
        }
        const salt = crypto.randomBytes(16).toString("hex");
        admins.push({
          id: "admin-" + Date.now() + "-" + crypto.randomBytes(2).toString("hex"),
          username,
          displayName,
          role,
          algo: "pbkdf2",
          salt,
          hash: hashPbkdf2(password, salt),
          createdAt: new Date().toISOString()
        });
        setKv("admins_v2", admins);
        logActivity(session, "admin_create", "إضافة حساب مشرف: " + displayName + " (@" + username + ")");
        return sendJson(res, 200, { ok: true });
      }

      if (body.action === "delete") {
        const targetId = String(body.id || "");
        if (targetId === session.id) {
          return sendJson(res, 400, { ok: false, error: "لا يمكنك حذف حسابك الحالي أثناء تسجيل الدخول" });
        }
        const target = admins.find((a) => a.id === targetId);
        if (!target) return sendJson(res, 404, { ok: false, error: "الحساب غير موجود" });
        const superCount = admins.filter((a) => a.role === "superadmin").length;
        if (target.role === "superadmin" && superCount <= 1) {
          return sendJson(res, 400, { ok: false, error: "لا يمكن حذف آخر حساب أدمن رئيسي" });
        }
        const next = admins.filter((a) => a.id !== targetId);
        setKv("admins_v2", next);
        db.prepare("DELETE FROM sessions WHERE username = ?").run(target.username);
        logActivity(session, "admin_delete", "حذف حساب مشرف: @" + target.username);
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 400, { ok: false, error: "عملية غير معروفة" });
    }

    // 3. Site Metadata (Brand, About, Contact, 12 Divisions, Services + First Page of Projects)
    if (pathname === "/api/bootstrap" && req.method === "GET") {
      const meta = getKv("site_meta") || {};
      const limit = Math.min(48, Math.max(1, parseInt(urlObj.searchParams.get("limit") || "9", 10)));
      const rows = db.prepare("SELECT * FROM projects ORDER BY sort_order ASC, pinned DESC, created_at DESC LIMIT ?").all(limit);
      const catRows = db.prepare("SELECT category, COUNT(*) AS cnt FROM projects GROUP BY category").all();
      const categoryCounts = { all: getTotalProjectsCount() };
      catRows.forEach((r) => { categoryCounts[r.category] = Number(r.cnt); });

      return sendJson(res, 200, {
        ok: true,
        meta,
        stats: {
          totalProjects: categoryCounts.all,
          completedProjects: getCompletedCount()
        },
        categoryCounts,
        projectsPage: {
          items: rows.map(rowToProject),
          page: 1,
          limit,
          total: categoryCounts.all,
          hasMore: categoryCounts.all > rows.length
        }
      });
    }

    // Full site data for the main website (meta + all projects)
    if (pathname === "/api/data" && req.method === "GET") {
      const meta = getKv("site_meta") || {};
      const rows = db.prepare("SELECT * FROM projects ORDER BY sort_order ASC, pinned DESC, created_at DESC").all();
      return sendJson(res, 200, { ok: true, data: Object.assign({}, meta, { projects: rows.map(rowToProject) }) });
    }

    // Save Site Metadata (Brand, About, Contact, Divisions, Services)
    if (pathname === "/api/meta" && req.method === "POST") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "يرجى تسجيل الدخول" });
      const body = await readJson(req, 15 * 1024 * 1024);
      const current = getKv("site_meta") || {};
      const oldMetaUrls = collectMetaUploadUrls(current);
      const updated = {
        brand: body.brand !== undefined ? body.brand : current.brand,
        about: body.about !== undefined ? body.about : current.about,
        contact: body.contact !== undefined ? body.contact : current.contact,
        ui: (body.ui && typeof body.ui === "object") ? body.ui : (current.ui || {}),
        heroSlides: (Array.isArray(body.heroSlides) ? body.heroSlides : (current.heroSlides || [])).slice(0, 6),
        marqueeItems: Array.isArray(body.marqueeItems) ? body.marqueeItems : (current.marqueeItems || []),
        divisions: Array.isArray(body.divisions) ? body.divisions : current.divisions,
        services: Array.isArray(body.services) ? body.services : current.services,
        projectCategories: Array.isArray(body.projectCategories) ? body.projectCategories : current.projectCategories
      };
      if (updated.brand && typeof updated.brand === "object") {
        updated.brand.previousProjectsOffset = 0;
        updated.brand.customDivisionsCount = "";
        updated.brand.customYearsExperience = "";
      }
      (updated.divisions || []).forEach((d, idx) => {
        d.num = String(idx + 1).padStart(2, "0");
      });
      setKv("site_meta", updated);
      cleanupUnreferencedCandidates(oldMetaUrls);
      logActivity(session, "meta_update", "تحديث إعدادات الموقع والأقسام");
      return sendJson(res, 200, {
        ok: true,
        meta: updated,
        stats: {
          totalProjects: getTotalProjectsCount(),
          completedProjects: getCompletedCount()
        }
      });
    }

    // 4. Paginated Projects Query (Supports 500–5,000+ Projects cleanly!)
    if (pathname === "/api/projects" && req.method === "GET") {
      const page = Math.max(1, parseInt(urlObj.searchParams.get("page") || "1", 10));
      const limit = Math.min(60, Math.max(1, parseInt(urlObj.searchParams.get("limit") || "9", 10)));
      const cat = (urlObj.searchParams.get("category") || "all").trim();
      const q = (urlObj.searchParams.get("q") || "").trim();

      const where = [];
      const params = [];

      if (cat && cat !== "all") {
        where.push("category = ?");
        params.push(cat);
      }
      if (q) {
        where.push("(title_ar LIKE ? OR title_en LIKE ? OR location_ar LIKE ? OR location_en LIKE ? OR divisions_ar LIKE ? OR sector_ar LIKE ?)");
        const like = `%${q}%`;
        params.push(like, like, like, like, like, like);
      }

      const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
      const totalRow = db.prepare(`SELECT COUNT(*) AS cnt FROM projects ${whereSql}`).get(...params);
      const total = Number(totalRow.cnt || 0);
      const offset = (page - 1) * limit;

      const rows = db.prepare(
        `SELECT * FROM projects ${whereSql} ORDER BY sort_order ASC, pinned DESC, created_at DESC LIMIT ? OFFSET ?`
      ).all(...params, limit, offset);

      return sendJson(res, 200, {
        ok: true,
        items: rows.map(rowToProject),
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        hasMore: offset + rows.length < total,
        completedTotal: getCompletedCount()
      });
    }

    // Create or Update Single Project (Max 4 Photos + 1 Video <= 50s)
    if (pathname === "/api/projects" && req.method === "POST") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "يرجى تسجيل الدخول" });
      const p = await readJson(req);

      const id = String(p.id || ("proj-" + Date.now() + "-" + crypto.randomBytes(2).toString("hex"))).trim();
      const titleAr = String(p.titleAr || "").trim();
      if (!titleAr) return sendJson(res, 400, { ok: false, error: "اسم المشروع بالعربي مطلوب" });

      // Strictly enforce Max 4 Photos & Max 50.5s Video Duration
      const images = Array.isArray(p.images) ? p.images.filter(Boolean).slice(0, 4) : [];
      const video = String(p.video || "").trim();
      const videoDuration = Number(p.videoDuration || 0);
      if (video && videoDuration > 50.5) {
        return sendJson(res, 400, { ok: false, error: "مدة الفيديو تتجاوز الحد المسموح (50 ثانية كحد أقصى)" });
      }

      const startDate = String(p.startDate || "").trim();
      const endDate = String(p.endDate || "").trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate < startDate) {
        return sendJson(res, 400, { ok: false, error: "تاريخ الانتهاء لا يمكن أن يكون قبل تاريخ البدء" });
      }

      const existing = db.prepare("SELECT created_at, sort_order, pinned, images_json, video FROM projects WHERE id = ?").get(id);
      const createdAt = existing ? existing.created_at : Date.now();
      let sortOrder = 0;
      if (typeof p.sortOrder === "number" && Number.isFinite(p.sortOrder)) {
        sortOrder = Math.trunc(p.sortOrder);
      } else if (!existing || (p.pinned && Number(existing.pinned) !== 1)) {
        const minRow = db.prepare("SELECT COALESCE(MIN(sort_order), 1) AS m FROM projects").get();
        sortOrder = Number(minRow.m) - 1;
      } else {
        sortOrder = Number(existing.sort_order || 0);
      }

      const oldMediaUrls = [];
      if (existing) {
        try {
          const oldImgs = JSON.parse(existing.images_json || "[]");
          if (Array.isArray(oldImgs)) oldImgs.forEach((u) => oldMediaUrls.push(u));
        } catch (_) {}
        if (existing.video) oldMediaUrls.push(existing.video);
      }

      db.prepare(`
        INSERT INTO projects (
          id, title_ar, title_en, location_ar, location_en, category,
          sector_ar, sector_en, divisions_ar, divisions_en, desc_ar, desc_en,
          images_json, video, video_duration, start_date, end_date, completed, pinned, sort_order, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title_ar = excluded.title_ar,
          title_en = excluded.title_en,
          location_ar = excluded.location_ar,
          location_en = excluded.location_en,
          category = excluded.category,
          sector_ar = excluded.sector_ar,
          sector_en = excluded.sector_en,
          divisions_ar = excluded.divisions_ar,
          divisions_en = excluded.divisions_en,
          desc_ar = excluded.desc_ar,
          desc_en = excluded.desc_en,
          images_json = excluded.images_json,
          video = excluded.video,
          video_duration = excluded.video_duration,
          start_date = excluded.start_date,
          end_date = excluded.end_date,
          completed = excluded.completed,
          pinned = excluded.pinned,
          sort_order = excluded.sort_order
      `).run(
        id,
        titleAr,
        String(p.rawTitleEn !== undefined ? p.rawTitleEn : (p.titleEn || "")).trim(),
        String(p.locationAr || "").trim(),
        String(p.rawLocationEn !== undefined ? p.rawLocationEn : (p.locationEn || "")).trim(),
        String(p.category || "residential").trim(),
        String(p.sectorAr || "").trim(),
        String(p.rawSectorEn !== undefined ? p.rawSectorEn : (p.sectorEn || "")).trim(),
        String(p.divisionsAr || "").trim(),
        String(p.rawDivisionsEn !== undefined ? p.rawDivisionsEn : (p.divisionsEn || "")).trim(),
        String(p.descAr || "").trim(),
        String(p.rawDescEn !== undefined ? p.rawDescEn : (p.descEn || "")).trim(),
        JSON.stringify(images),
        video,
        videoDuration,
        startDate,
        endDate,
        p.completed === false ? 0 : 1,
        p.pinned ? 1 : 0,
        sortOrder,
        createdAt
      );

      if (oldMediaUrls.length) cleanupUnreferencedCandidates(oldMediaUrls);
      logActivity(session, "project_save", (existing ? "تعديل مشروع: " : "إضافة مشروع جديد: ") + titleAr);

      const savedRow = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
      return sendJson(res, 200, {
        ok: true,
        project: rowToProject(savedRow),
        totalProjects: getTotalProjectsCount(),
        completedProjects: getCompletedCount()
      });
    }

    // Reorder Projects (Drag & Drop)
    if (pathname === "/api/projects/reorder" && req.method === "POST") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "يرجى تسجيل الدخول" });
      const body = await readJson(req);
      const orderedIds = Array.isArray(body.orderedIds) ? body.orderedIds.map((x) => String(x || "").trim()).filter(Boolean) : [];
      const startOrder = Number.isFinite(Number(body.startOrder)) ? Math.trunc(Number(body.startOrder)) : 0;
      if (!orderedIds.length) return sendJson(res, 400, { ok: false, error: "قائمة الترتيب فارغة" });
      const upd = db.prepare("UPDATE projects SET sort_order = ? WHERE id = ?");
      db.exec("BEGIN");
      try {
        orderedIds.forEach((pid, idx) => upd.run(startOrder + idx, pid));
        db.exec("COMMIT");
      } catch (txErr) {
        db.exec("ROLLBACK");
        throw txErr;
      }
      logActivity(session, "project_reorder", "إعادة ترتيب عرض المشاريع المنفذة");
      return sendJson(res, 200, { ok: true });
    }

    // Delete Project (+ auto-cleanup orphaned uploaded media)
    if (pathname === "/api/projects/delete" && req.method === "POST") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "يرجى تسجيل الدخول" });
      const body = await readJson(req);
      const targetId = String(body.id || "");
      const oldRow = db.prepare("SELECT title_ar, images_json, video FROM projects WHERE id = ?").get(targetId);
      const oldMediaUrls = [];
      if (oldRow) {
        try {
          const oldImgs = JSON.parse(oldRow.images_json || "[]");
          if (Array.isArray(oldImgs)) oldImgs.forEach((u) => oldMediaUrls.push(u));
        } catch (_) {}
        if (oldRow.video) oldMediaUrls.push(oldRow.video);
      }
      db.prepare("DELETE FROM projects WHERE id = ?").run(targetId);
      if (oldMediaUrls.length) cleanupUnreferencedCandidates(oldMediaUrls);
      logActivity(session, "project_delete", "حذف مشروع: " + (oldRow ? oldRow.title_ar : targetId));
      return sendJson(res, 200, {
        ok: true,
        totalProjects: getTotalProjectsCount(),
        completedProjects: getCompletedCount()
      });
    }

    // 5. Chunked File Upload (2MB chunks — 100% compatible with Hostinger shared hosting!)
    if (pathname === "/api/upload-chunk" && req.method === "POST") {
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: "يرجى تسجيل الدخول" });

      const uploadId = String(req.headers["x-upload-id"] || "").replace(/[^a-zA-Z0-9_-]/g, "");
      const chunkIndex = parseInt(req.headers["x-chunk-index"] || "0", 10);
      const totalChunks = parseInt(req.headers["x-total-chunks"] || "1", 10);
      const origName = decodeURIComponent(req.headers["x-filename"] || "media.bin");
      const ext = path.extname(origName).toLowerCase();

      const isImg = IMG_EXT.has(ext);
      const isVid = VID_EXT.has(ext);
      if (!isImg && !isVid) {
        return sendJson(res, 400, { ok: false, error: "صيغة الملف غير مدعومة" });
      }
      if (!uploadId) return sendJson(res, 400, { ok: false, error: "Missing upload ID" });

      const tempFile = path.join(CHUNKS_DIR, `${uploadId}.part`);
      const chunkBuf = await readRawBuffer(req, 8 * 1024 * 1024);

      if (chunkIndex === 0 && fs.existsSync(tempFile)) {
        fs.unlinkSync(tempFile);
      }
      fs.appendFileSync(tempFile, chunkBuf);

      if (chunkIndex + 1 < totalChunks) {
        return sendJson(res, 200, { ok: true, partial: true, chunkIndex });
      }

      // Final chunk received -> move into assets/uploads/
      const safeBase = path.basename(origName, ext).replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-").slice(0, 36) || (isVid ? "vid" : "img");
      const finalName = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${safeBase}${ext}`;
      const finalPath = path.join(UPLOADS_DIR, finalName);
      fs.renameSync(tempFile, finalPath);

      return sendJson(res, 200, {
        ok: true,
        partial: false,
        type: isVid ? "video" : "image",
        url: `assets/uploads/${finalName}`
      });
    }

    // 6. Customer Leads / Quote Requests Inbox (+ Anti-Spam Rate Limit & CRM Notes)
    if (pathname === "/api/leads" && req.method === "POST") {
      const b = await readJson(req);
      if (b.website_hp) return sendJson(res, 200, { ok: true });
      const name = String(b.name || "").trim().slice(0, 120);
      const phone = String(b.phone || "").trim().slice(0, 40);
      if (!name || !phone) return sendJson(res, 400, { ok: false, error: "الاسم ورقم الهاتف مطلوبان" });

      const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
      const rawIp = forwarded || (req.socket && req.socket.remoteAddress) || "local";
      const ipHash = crypto.createHash("sha256").update(rawIp + ":elbatoul_rl").digest("hex").slice(0, 24);
      const sinceIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      const rlRow = db.prepare("SELECT COUNT(*) AS cnt FROM leads WHERE ip_hash = ? AND created_at >= ?").get(ipHash, sinceIso);
      if (Number((rlRow && rlRow.cnt) || 0) >= 5) {
        return sendJson(res, 429, { ok: false, error: "تم إرسال عدة طلبات متتالية، يرجى الانتظار قليلاً أو التواصل معنا هاتفياً" });
      }

      const channel = ["whatsapp", "gmail", "direct"].includes(b.channel) ? b.channel : "whatsapp";
      db.prepare(`
        INSERT INTO leads (name, phone, email, division, location, notes, admin_note, channel, status, ip_hash, updated_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, '', ?, 'new', ?, '', ?)
      `).run(
        name,
        phone,
        String(b.email || "").trim().slice(0, 120),
        String(b.division || "").trim().slice(0, 120),
        String(b.location || "").trim().slice(0, 160),
        String(b.notes || "").trim().slice(0, 2000),
        channel,
        ipHash,
        new Date().toISOString()
      );
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/api/leads" && req.method === "GET") {
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      const rows = db.prepare("SELECT * FROM leads ORDER BY id DESC LIMIT 200").all();
      return sendJson(res, 200, { ok: true, items: rows });
    }

    if (pathname === "/api/leads/status" && req.method === "POST") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      const b = await readJson(req);
      const id = Number(b.id);
      if (!id) return sendJson(res, 400, { ok: false, error: "معرف الرسالة غير صالح" });
      if (b.action === "delete") {
        db.prepare("DELETE FROM leads WHERE id = ?").run(id);
        logActivity(session, "lead_delete", "حذف رسالة العميل #" + id);
      } else {
        const curRow = db.prepare("SELECT status, admin_note FROM leads WHERE id = ?").get(id);
        if (!curRow) return sendJson(res, 404, { ok: false, error: "الرسالة غير موجودة" });
        const allowedStatuses = ["new", "contacted", "inspection", "contracted"];
        const nextStatus = b.status !== undefined && allowedStatuses.includes(String(b.status))
          ? String(b.status)
          : (curRow.status || "new");
        const nextNote = b.adminNote !== undefined
          ? String(b.adminNote || "").trim().slice(0, 1000)
          : (curRow.admin_note || "");
        db.prepare("UPDATE leads SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?")
          .run(nextStatus, nextNote, new Date().toISOString(), id);
        logActivity(session, "lead_update", "تحديث متابعة طلب العميل #" + id);
      }
      return sendJson(res, 200, { ok: true });
    }

    // 7. Superadmin System Info, Orphan Cleanup, Activity Log & Hot SQLite Backup
    if (pathname === "/api/system" && req.method === "GET") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      if (session.role !== "superadmin") return sendJson(res, 403, { ok: false, error: "هذا القسم مخصص للأدمن الرئيسي فقط" });

      const activeSet = getReferencedUploadFiles();
      let uploadsBytes = 0;
      let imageCount = 0;
      let videoCount = 0;
      let orphanCount = 0;
      let orphanBytes = 0;

      if (fs.existsSync(UPLOADS_DIR)) {
        for (const name of fs.readdirSync(UPLOADS_DIR)) {
          const fp = path.join(UPLOADS_DIR, name);
          let st;
          try { st = fs.statSync(fp); } catch (_) { continue; }
          if (!st.isFile()) continue;
          const ext = path.extname(name).toLowerCase();
          uploadsBytes += st.size;
          if (IMG_EXT.has(ext)) imageCount++;
          else if (VID_EXT.has(ext)) videoCount++;
          if (!activeSet.has(name)) {
            orphanCount++;
            orphanBytes += st.size;
          }
        }
      }

      let dbBytes = 0;
      for (const dbp of [DB_PATH, DB_PATH + "-wal"]) {
        try { if (fs.existsSync(dbp)) dbBytes += fs.statSync(dbp).size; } catch (_) {}
      }

      const logs = db.prepare("SELECT * FROM activity_log ORDER BY id DESC LIMIT 60").all();
      return sendJson(res, 200, {
        ok: true,
        storage: {
          totalBytes: dbBytes + uploadsBytes,
          dbBytes,
          uploadsBytes,
          imageCount,
          videoCount,
          orphanCount,
          orphanBytes
        },
        logs
      });
    }

    if (pathname === "/api/system" && req.method === "POST") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      if (session.role !== "superadmin") return sendJson(res, 403, { ok: false, error: "هذا القسم مخصص للأدمن الرئيسي فقط" });
      const body = await readJson(req);
      if (body.action === "clean_orphans") {
        const activeSet = getReferencedUploadFiles();
        const force = Boolean(body.force);
        const nowMs = Date.now();
        let deletedCount = 0;
        let freedBytes = 0;
        if (fs.existsSync(UPLOADS_DIR)) {
          for (const name of fs.readdirSync(UPLOADS_DIR)) {
            if (activeSet.has(name)) continue;
            const fp = path.join(UPLOADS_DIR, name);
            let st;
            try { st = fs.statSync(fp); } catch (_) { continue; }
            if (!st.isFile()) continue;
            if (!force && (nowMs - st.mtimeMs) < 60000) continue;
            try {
              fs.unlinkSync(fp);
              deletedCount++;
              freedBytes += st.size;
            } catch (_) {}
          }
        }
        logActivity(session, "storage_clean", "تنظيف الملفات غير المستخدمة (" + deletedCount + " ملف)");
        return sendJson(res, 200, { ok: true, deletedCount, freedBytes });
      }
      return sendJson(res, 400, { ok: false, error: "عملية غير معروفة" });
    }

    if (pathname === "/api/backup" && req.method === "GET") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      if (session.role !== "superadmin") return sendJson(res, 403, { ok: false, error: "هذا القسم مخصص للأدمن الرئيسي فقط" });

      logActivity(session, "backup_download", "تحميل نسخة احتياطية لقاعدة البيانات");
      const snapPath = path.join(STORAGE_DIR, "backup-" + Date.now() + "-" + crypto.randomBytes(2).toString("hex") + ".sqlite");
      let usedSnap = false;
      try {
        db.exec("VACUUM INTO '" + snapPath.replace(/'/g, "''") + "'");
        usedSnap = fs.existsSync(snapPath);
      } catch (e) {
        console.error("VACUUM INTO fallback:", e.message);
      }

      let dataBuf;
      if (usedSnap) {
        dataBuf = fs.readFileSync(snapPath);
        try { fs.unlinkSync(snapPath); } catch (_) {}
      } else {
        try { db.exec("PRAGMA wal_checkpoint(PASSIVE)"); } catch (_) {}
        dataBuf = fs.readFileSync(DB_PATH);
      }

      const dStamp = new Date().toISOString().slice(0, 10);
      res.writeHead(200, Object.assign({
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="elbatoul-backup-${dStamp}.sqlite"`,
        "Content-Length": dataBuf.length,
        "Cache-Control": "no-store"
      }, CORS_HEADERS));
      res.end(dataBuf);
      return;
    }

    // Enterprise Workspace CRM / Calendar / Kanban / Tasks / Calls Persistence
    if (pathname === "/api/workspace" && req.method === "GET") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      return sendJson(res, 200, { ok: true, workspace: getKv("admin_workspace") || null });
    }

    if (pathname === "/api/workspace" && req.method === "POST") {
      const session = getSessionUser(req);
      if (!session) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      const body = await readJson(req);
      if (!body || typeof body !== "object") {
        return sendJson(res, 400, { ok: false, error: "بيانات غير صالحة" });
      }
      setKv("admin_workspace", body);
      return sendJson(res, 200, { ok: true });
    }
  } catch (err) {
    console.error("API Error:", err);
    return sendJson(res, 500, { ok: false, error: err.message || "Internal error" });
  }

  // Block hidden files & storage database directory from direct public download
  const cleanRel = pathname === "/" ? "/index.html" : pathname === "/admin" ? "/admin.html" : pathname;
  if (path.basename(cleanRel).startsWith(".") || cleanRel.startsWith("/storage")) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("403 Forbidden");
    return;
  }

  const resolved = path.resolve(ROOT_DIR, "." + cleanRel);
  if (!resolved.startsWith(ROOT_DIR)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("403 Forbidden");
    return;
  }

  serveStatic(req, res, resolved);
});

server.listen(PORT, () => {
  console.log(`\n=======================================================`);
  console.log(`  El-Batoul SQLite CMS Server Running (500+ Projects)!`);
  console.log(`  Website : http://localhost:${PORT}`);
  console.log(`  Admin   : http://localhost:${PORT}/admin.html`);
  console.log(`=======================================================\n`);
});
