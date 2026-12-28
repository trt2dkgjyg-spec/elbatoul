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
    completed INTEGER DEFAULT 1,
    pinned INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_proj_cat ON projects(category);
  CREATE INDEX IF NOT EXISTS idx_proj_pin ON projects(pinned DESC, created_at DESC);
  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    division TEXT DEFAULT '',
    location TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    status TEXT DEFAULT 'new',
    created_at TEXT NOT NULL
  );
`);

function hashPw(pw, salt) {
  return crypto.scryptSync(String(pw), salt, 64).toString("hex");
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
  if (!getKv("auth")) {
    const salt = crypto.randomBytes(16).toString("hex");
    setKv("auth", { salt, hash: hashPw("elbatoul2026", salt) });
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
    const meta = {
      brand: initial.brand || {},
      about: initial.about || {},
      contact: initial.contact || {},
      ui: initial.ui || {},
      divisions: initial.divisions || [],
      services: initial.services || [],
      projectCategories: initial.projectCategories || []
    };
    setKv("site_meta", meta);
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
    completed: r.completed === 1,
    pinned: r.pinned === 1,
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

const activeTokens = new Map();
function createToken() {
  const t = crypto.randomBytes(32).toString("hex");
  activeTokens.set(t, Date.now() + 1000 * 60 * 60 * 24 * 14);
  return t;
}

function isAuthorized(req) {
  const h = req.headers["authorization"] || "";
  const tok = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (!tok || !activeTokens.has(tok)) return false;
  if (Date.now() > activeTokens.get(tok)) {
    activeTokens.delete(tok);
    return false;
  }
  return true;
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

function sendJson(res, code, obj) {
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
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
      "Cache-Control": ext === ".html" || ext === ".js" || ext === ".css" ? "no-cache" : "public, max-age=86400"
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  try {
    // 1. Server Status
    if (pathname === "/api/status" && req.method === "GET") {
      const newLeads = db.prepare("SELECT COUNT(*) AS cnt FROM leads WHERE status = 'new'").get().cnt;
      return sendJson(res, 200, {
        ok: true,
        engine: "sqlite",
        authenticated: isAuthorized(req),
        totalProjects: getTotalProjectsCount(),
        completedProjects: getCompletedCount(),
        newLeads: Number(newLeads || 0)
      });
    }

    // 2. Login & Password
    if (pathname === "/api/login" && req.method === "POST") {
      const body = await readJson(req);
      const auth = getKv("auth");
      const attempt = hashPw(body.password || "", auth.salt);
      if (
        attempt.length === auth.hash.length &&
        crypto.timingSafeEqual(Buffer.from(attempt, "hex"), Buffer.from(auth.hash, "hex"))
      ) {
        return sendJson(res, 200, { ok: true, token: createToken() });
      }
      return sendJson(res, 401, { ok: false, error: "كلمة المرور غير صحيحة" });
    }

    if (pathname === "/api/password" && req.method === "POST") {
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      const body = await readJson(req);
      const nw = String(body.newPassword || "").trim();
      if (nw.length < 4) return sendJson(res, 400, { ok: false, error: "كلمة المرور قصيرة جداً" });
      const salt = crypto.randomBytes(16).toString("hex");
      setKv("auth", { salt, hash: hashPw(nw, salt) });
      return sendJson(res, 200, { ok: true });
    }

    // 3. Site Metadata (Brand, About, Contact, 12 Divisions, Services + First Page of Projects)
    if (pathname === "/api/bootstrap" && req.method === "GET") {
      const meta = getKv("site_meta") || {};
      const limit = Math.min(48, Math.max(1, parseInt(urlObj.searchParams.get("limit") || "9", 10)));
      const rows = db.prepare("SELECT * FROM projects ORDER BY pinned DESC, created_at DESC LIMIT ?").all(limit);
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
      const rows = db.prepare("SELECT * FROM projects ORDER BY pinned DESC, created_at DESC").all();
      return sendJson(res, 200, { ok: true, data: Object.assign({}, meta, { projects: rows.map(rowToProject) }) });
    }

    // Save Site Metadata (Brand, About, Contact, Divisions, Services)
    if (pathname === "/api/meta" && req.method === "POST") {
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: "يرجى تسجيل الدخول" });
      const body = await readJson(req, 15 * 1024 * 1024);
      const current = getKv("site_meta") || {};
      const updated = {
        brand: body.brand !== undefined ? body.brand : current.brand,
        about: body.about !== undefined ? body.about : current.about,
        contact: body.contact !== undefined ? body.contact : current.contact,
        ui: current.ui || {},
        divisions: Array.isArray(body.divisions) ? body.divisions : current.divisions,
        services: Array.isArray(body.services) ? body.services : current.services,
        projectCategories: Array.isArray(body.projectCategories) ? body.projectCategories : current.projectCategories
      };
      (updated.divisions || []).forEach((d, idx) => {
        d.num = String(idx + 1).padStart(2, "0");
      });
      setKv("site_meta", updated);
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
        `SELECT * FROM projects ${whereSql} ORDER BY pinned DESC, created_at DESC LIMIT ? OFFSET ?`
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
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: "يرجى تسجيل الدخول" });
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

      const existing = db.prepare("SELECT created_at FROM projects WHERE id = ?").get(id);
      const createdAt = existing ? existing.created_at : Date.now();

      db.prepare(`
        INSERT INTO projects (
          id, title_ar, title_en, location_ar, location_en, category,
          sector_ar, sector_en, divisions_ar, divisions_en, desc_ar, desc_en,
          images_json, video, video_duration, completed, pinned, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
          completed = excluded.completed,
          pinned = excluded.pinned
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
        p.completed === false ? 0 : 1,
        p.pinned ? 1 : 0,
        createdAt
      );

      const savedRow = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
      return sendJson(res, 200, {
        ok: true,
        project: rowToProject(savedRow),
        totalProjects: getTotalProjectsCount(),
        completedProjects: getCompletedCount()
      });
    }

    // Delete Project
    if (pathname === "/api/projects/delete" && req.method === "POST") {
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: "يرجى تسجيل الدخول" });
      const body = await readJson(req);
      db.prepare("DELETE FROM projects WHERE id = ?").run(String(body.id || ""));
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

    // 6. Customer Leads / Quote Requests Inbox
    if (pathname === "/api/leads" && req.method === "POST") {
      const b = await readJson(req);
      const name = String(b.name || "").trim();
      const phone = String(b.phone || "").trim();
      if (!name || !phone) return sendJson(res, 400, { ok: false, error: "الاسم ورقم الهاتف مطلوبان" });

      db.prepare(`
        INSERT INTO leads (name, phone, division, location, notes, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'new', ?)
      `).run(
        name,
        phone,
        String(b.division || "").trim(),
        String(b.location || "").trim(),
        String(b.notes || "").trim(),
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
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: "غير مصرح" });
      const b = await readJson(req);
      if (b.action === "delete") {
        db.prepare("DELETE FROM leads WHERE id = ?").run(Number(b.id));
      } else {
        db.prepare("UPDATE leads SET status = ? WHERE id = ?").run(String(b.status || "contacted"), Number(b.id));
      }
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
