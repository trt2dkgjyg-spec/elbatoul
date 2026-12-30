/* ==========================================================================
   EL-BATOUL CALM BRAND ADMIN CONTROLLER (v7)
   - Sub-tabbed calm Home (Stats | Hero & Slides | Marquee | About & Services)
   - Instant Auto-Save on Hero Slides, Marquee Chips, About Photo, Division Cover & Works Upload
   - Clean 1-Click Category Pills for Projects Gallery & Editor
   - Full Multi-Admin Role Auth + Live Inbox Sync
   ========================================================================== */
(function () {
  "use strict";

  const CHUNK_SIZE = 2 * 1024 * 1024;
  const MAX_PHOTOS_PER_PROJECT = 4;
  const MAX_HERO_SLIDES = 6;
  const MAX_VIDEO_SECONDS = 50.5;
  const ADMIN_PAGE_LIMIT = 12;

  let metaData = JSON.parse(JSON.stringify(window.ELBATOUL_DATA || {}));
  const API_BASE = window.location.protocol.startsWith("http") ? "" : "http://localhost:3000";
  function apiUrl(p) { return API_BASE + p; }
  let serverOnline = false;
  let authToken = localStorage.getItem("elbatoul_admin_token") || "";
  let currentUser = null;

  let projItems = [];
  let allLocalProjects = [];
  let activeProject = null;
  let projPage = 1;
  let projTotalPages = 1;
  let projTotalMatching = 0;
  let projSearchQuery = "";
  let projCatFilter = "all";
  let searchTimer = null;
  let categoryCounts = {};

  let dbTotalProjects = 0;
  let dbCompletedProjects = 0;

  let leadsList = [];
  let leadsFilter = "all";
  let leadsSearchQuery = "";
  let unreadLeadsCount = 0;

  let selectedDivIndex = 0;
  let divSearchQuery = "";
  let openSvcIndex = 0;

  let dragProjId = null;
  let dragPimgIdx = null;
  let dragHslideIdx = null;

  let activeTab = "home";
  let isDirty = false;

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function makeThumbSvg(code) {
    const c = esc(code || "01");
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">' +
      '<rect width="640" height="400" fill="#0D1B2A"/>' +
      '<text x="50%" y="52%" dominant-baseline="middle" text-anchor="middle" fill="#D4B475" font-family="sans-serif" font-weight="800" font-size="68">' + c + "</text>" +
      "</svg>";
    return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
  }

  function setSaveState(state) {
    const pill = document.getElementById("save-status-pill");
    if (!pill) return;
    pill.classList.remove("is-dirty", "is-saving");
    if (state === "saving") {
      pill.classList.add("is-saving");
      pill.textContent = "جاري الحفظ...";
    } else if (state === "dirty") {
      isDirty = true;
      pill.classList.add("is-dirty");
      pill.textContent = "تعديلات غير محفوظة";
    } else {
      isDirty = false;
      pill.textContent = "كل التعديلات محفوظة";
    }
  }

  function showToast(msg, isError) {
    const t = document.getElementById("save-toast");
    t.textContent = msg;
    t.classList.toggle("is-err", Boolean(isError));
    t.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { t.classList.add("hidden"); }, 3400);
  }

  function broadcastLiveUpdate() {
    try {
      if ("BroadcastChannel" in window) {
        const bc = new BroadcastChannel("elbatoul_live_sync");
        bc.postMessage({ type: "CMS_UPDATED", ts: Date.now() });
        bc.close();
      }
    } catch (_) {}
  }

  function authHeaders(extra) {
    const h = Object.assign({}, extra || {});
    if (authToken) h["Authorization"] = "Bearer " + authToken;
    return h;
  }

  /* ================= WEBP COMPRESSION & VIDEO DURATION CHECK ================= */
  async function compressImageToWebP(file) {
    if (!file || !file.type.startsWith("image/") || /svg|gif/i.test(file.type)) return file;
    return new Promise(function (resolve) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        const MAX_DIM = 1600;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (!w || !h) { resolve(file); return; }
        if (w > MAX_DIM || h > MAX_DIM) {
          if (w >= h) { h = Math.round((h * MAX_DIM) / w); w = MAX_DIM; }
          else { w = Math.round((w * MAX_DIM) / h); h = MAX_DIM; }
        }
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        c.getContext("2d").drawImage(img, 0, 0, w, h);
        c.toBlob(function (blob) {
          if (!blob || blob.size >= file.size) { resolve(file); return; }
          resolve(new File([blob], (file.name.replace(/\.[^.]+$/, "") || "photo") + ".webp", { type: "image/webp" }));
        }, "image/webp", 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  function getVideoDurationSeconds(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const v = document.createElement("video");
      v.preload = "metadata"; v.muted = true;
      const done = function () { URL.revokeObjectURL(url); v.removeAttribute("src"); v.load(); };
      const timer = setTimeout(function () { done(); reject(new Error("تعذر قراءة بيانات الفيديو")); }, 12000);
      v.onloadedmetadata = function () {
        clearTimeout(timer);
        const dur = Number(v.duration);
        done();
        if (!isFinite(dur) || dur <= 0) { reject(new Error("تعذر تحديد مدة الفيديو")); return; }
        resolve(Math.round(dur * 10) / 10);
      };
      v.onerror = function () { clearTimeout(timer); done(); reject(new Error("ملف الفيديو غير مدعوم")); };
      v.src = url;
    });
  }

  async function uploadMediaChunked(rawFile, onProgress) {
    const isImg = rawFile.type && rawFile.type.startsWith("image/");
    const file = isImg ? await compressImageToWebP(rawFile) : rawFile;
    if (!serverOnline) {
      if (isImg && file.size <= 2.5 * 1024 * 1024) {
        return new Promise(function (resolve, reject) {
          const r = new FileReader();
          r.onload = function () { resolve(r.result); };
          r.onerror = function () { reject(new Error("فشل قراءة الصورة")); };
          r.readAsDataURL(file);
        });
      }
      throw new Error("شغّل السيرفر المحلي (start-server.bat) لرفع الملفات");
    }
    const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
    const uploadId = "up_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);
    let finalUrl = "";
    for (let i = 0; i < totalChunks; i++) {
      const slice = file.slice(i * CHUNK_SIZE, Math.min(file.size, (i + 1) * CHUNK_SIZE));
      const res = await fetch(apiUrl("/api/upload-chunk"), {
        method: "POST",
        headers: authHeaders({
          "X-Upload-Id": uploadId,
          "X-Chunk-Index": String(i),
          "X-Total-Chunks": String(totalChunks),
          "X-Filename": encodeURIComponent(file.name),
          "Content-Type": "application/octet-stream"
        }),
        body: slice
      });
      const out = await res.json();
      if (!res.ok || !out.ok) {
        if (res.status === 401) showLoginGate();
        throw new Error((out && out.error) || "فشل رفع الملف");
      }
      if (typeof onProgress === "function") onProgress(Math.round(((i + 1) / totalChunks) * 100));
      if (!out.partial && out.url) finalUrl = out.url;
    }
    return finalUrl;
  }

  /* ================= AUTH & USER ROLE ================= */
  function showLoginGate() { document.getElementById("login-screen").classList.remove("hidden"); }

  function applyUserRoleUI() {
    const dispName = currentUser ? (currentUser.displayName || currentUser.username) : "الأدمن الرئيسي";
    document.getElementById("sb-user-name").textContent = dispName;
    const isEditor = currentUser && currentUser.role === "editor";
    const roleEl = document.getElementById("sb-user-role");
    if (roleEl) roleEl.textContent = isEditor ? "محرر محتوى • صلاحية التحرير" : "أدمن رئيسي • صلاحية كاملة";
    const avEl = document.getElementById("sb-user-avatar");
    if (avEl) avEl.textContent = (String(dispName).trim().charAt(0) || "أ").toUpperCase();
    const adminBtn = document.getElementById("sb-admin-only-btn");
    const adminGrpLbl = document.getElementById("sb-admin-group-lbl");
    adminBtn.classList.toggle("hidden", Boolean(isEditor));
    if (adminGrpLbl) adminGrpLbl.classList.toggle("hidden", Boolean(isEditor));
    if (isEditor && activeTab === "admin-only") switchTab("home");
    if (currentUser) {
      document.getElementById("my-admin-display").value = currentUser.displayName || "";
      document.getElementById("my-admin-username").value = currentUser.username || "";
    }
  }

  /* ================= LOAD DATA ================= */
  async function checkServerAndLoad() {
    const badge = document.getElementById("server-mode-badge");
    let statusOk = false;
    let st = null;
    try {
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, window.location.protocol.startsWith("http") ? 5000 : 1600) : null;
      const res = await fetch(apiUrl("/api/status"), { headers: authHeaders(), cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      if (timer) clearTimeout(timer);
      if (res.ok) {
        st = await res.json();
        statusOk = true;
      }
    } catch (_) {}

    if (statusOk && st) {
      serverOnline = true;
      document.getElementById("static-alert").classList.add("hidden");
      badge.textContent = "متصل بالسيرفر";
      badge.style.color = "#15803D";
      dbTotalProjects = Number(st.totalProjects || 0);
      dbCompletedProjects = Number(st.completedProjects || 0);
      unreadLeadsCount = Number(st.newLeads || 0);
      currentUser = st.user || null;
      if (!st.authenticated) showLoginGate();
      else document.getElementById("login-screen").classList.add("hidden");
      applyUserRoleUI();
      try { await loadBootstrapAndProjects(); } catch (err) { console.error("Bootstrap load error:", err); }
      if (st.authenticated) {
        try { await loadLeadsInbox(true); } catch (err) { console.error("Leads load error:", err); }
        if (currentUser && currentUser.role === "superadmin") {
          try { await loadAdminsList(); } catch (err) { console.error("Admins load error:", err); }
          try { await loadSystemPanel(true); } catch (err) { console.error("System panel error:", err); }
        }
      }
      return;
    }

    serverOnline = false;
    badge.textContent = "وضع محلي";
    badge.style.color = "#B45309";
    document.getElementById("static-alert").classList.remove("hidden");
    try {
      const draft = localStorage.getItem("elbatoul_cms_local");
      if (draft) {
        const parsed = JSON.parse(draft);
        const base = window.ELBATOUL_DATA || {};
        metaData = Object.assign({}, base, parsed, {
          ui: Object.assign({}, base.ui || {}, (parsed && parsed.ui) || {})
        });
      }
    } catch (_) {}
    allLocalProjects = (metaData.projects || []).map(normalizeProjectObj).filter(Boolean);
    dbTotalProjects = allLocalProjects.length;
    dbCompletedProjects = allLocalProjects.filter(function (p) { return p.completed !== false; }).length;
    renderAdminAll();
    fetchProjectsPage(1);
  }

  function normalizeProjectObj(p) {
    if (!p) return null;
    return {
      id: p.id || ("proj-" + Date.now()),
      titleAr: p.titleAr || "",
      rawTitleEn: p.rawTitleEn !== undefined ? p.rawTitleEn : (p.titleEn && p.titleEn !== p.titleAr ? p.titleEn : ""),
      locationAr: p.locationAr || "",
      rawLocationEn: p.rawLocationEn !== undefined ? p.rawLocationEn : (p.locationEn && p.locationEn !== p.locationAr ? p.locationEn : ""),
      category: p.category || "residential",
      sectorAr: p.sectorAr || "",
      rawSectorEn: p.rawSectorEn !== undefined ? p.rawSectorEn : (p.sectorEn && p.sectorEn !== p.sectorAr ? p.sectorEn : ""),
      divisionsAr: p.divisionsAr || "",
      rawDivisionsEn: p.rawDivisionsEn !== undefined ? p.rawDivisionsEn : (p.divisionsEn && p.divisionsEn !== p.divisionsAr ? p.divisionsEn : ""),
      descAr: p.descAr || "",
      rawDescEn: p.rawDescEn !== undefined ? p.rawDescEn : (p.descEn && p.descEn !== p.descAr ? p.descEn : ""),
      images: Array.isArray(p.images) ? p.images.filter(Boolean).slice(0, MAX_PHOTOS_PER_PROJECT) : [],
      video: p.video || "",
      videoDuration: Number(p.videoDuration || 0),
      startDate: p.startDate || "",
      endDate: p.endDate || "",
      completed: p.completed !== false,
      pinned: Boolean(p.pinned)
    };
  }

  function ensureHeroSlidesInitialized() {
    if (!Array.isArray(metaData.heroSlides) || !metaData.heroSlides.length) {
      metaData.heroSlides = (metaData.divisions || []).slice(0, 5).map(function (d, i) {
        return { id: "slide-" + (i + 1) + "-" + Date.now(), image: d.cover || "", titleAr: d.titleAr || "", titleEn: d.titleEn || "" };
      });
    }
    if (metaData.heroSlides.length > MAX_HERO_SLIDES) {
      metaData.heroSlides = metaData.heroSlides.slice(0, MAX_HERO_SLIDES);
    }
  }

  function ensureMarqueeInitialized() {
    if (!Array.isArray(metaData.marqueeItems) || !metaData.marqueeItems.length) {
      metaData.marqueeItems = (metaData.divisions || []).map(function (d, i) {
        return { id: "mq-" + (i + 1), textAr: d.titleAr || "", textEn: d.titleEn || "" };
      });
    }
  }

  function extractMapEmbedFromUrl(rawInput) {
    const raw = String(rawInput || "").trim();
    if (!raw) return "";
    const ifr = raw.match(/src=["']([^"']+)["']/i);
    if (ifr) return ifr[1];
    if (raw.indexOf("/maps/embed") !== -1 || raw.indexOf("output=embed") !== -1) return raw;
    const pin3d = raw.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    if (pin3d) return "https://maps.google.com/maps?q=" + pin3d[1] + "," + pin3d[2] + "&z=16&output=embed";
    const atCoord = raw.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (atCoord) return "https://maps.google.com/maps?q=" + atCoord[1] + "," + atCoord[2] + "&z=16&output=embed";
    const qCoord = raw.match(/[?&](?:q|ll|query|center)=(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/i);
    if (qCoord) return "https://maps.google.com/maps?q=" + qCoord[1] + "," + qCoord[2] + "&z=16&output=embed";
    const coord = raw.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    if (coord) return "https://maps.google.com/maps?q=" + coord[1] + "," + coord[2] + "&z=16&output=embed";
    const place = raw.match(/\/maps\/place\/([^/?#]+)/i);
    if (place) return "https://maps.google.com/maps?q=" + place[1] + "&z=16&output=embed";
    return "";
  }

  function resolveMapEmbed(directInput, fallbackEmbed) {
    return extractMapEmbedFromUrl(directInput) || extractMapEmbedFromUrl(fallbackEmbed) || String(fallbackEmbed || "").trim();
  }

  function updateAdminMapPreview() {
    const ifr = document.getElementById("admin-map-iframe");
    const socialPane = document.getElementById("pane-social");
    const directVal = (document.getElementById("c-mapDirectUrl") || {}).value || "";
    const fallbackEmbed = (metaData.contact && metaData.contact.mapEmbedUrl) || "";
    const url = resolveMapEmbed(directVal, fallbackEmbed);
    if (!ifr || !url) return;
    if (socialPane && socialPane.classList.contains("hidden")) return;
    if (ifr.getAttribute("data-loaded-src") !== url) {
      ifr.setAttribute("data-loaded-src", url);
      ifr.src = url;
    }
  }

  async function loadBootstrapAndProjects() {
    const res = await fetch(apiUrl("/api/bootstrap?limit=" + ADMIN_PAGE_LIMIT), { cache: "no-store" });
    if (res.ok) {
      const out = await res.json();
      if (out && out.ok) {
        metaData = Object.assign({}, metaData, out.meta);
        dbTotalProjects = Number(out.stats.totalProjects || 0);
        dbCompletedProjects = Number(out.stats.completedProjects || 0);
        categoryCounts = out.categoryCounts || {};
      }
    }
    ensureHeroSlidesInitialized();
    ensureMarqueeInitialized();
    await fetchProjectsPage(1);
    renderAdminAll();
  }

  function recomputeLocalCounts() {
    const counts = { all: allLocalProjects.length };
    allLocalProjects.forEach(function (p) {
      const cat = p.category || "residential";
      counts[cat] = (counts[cat] || 0) + 1;
    });
    categoryCounts = counts;
    dbTotalProjects = allLocalProjects.length;
    dbCompletedProjects = allLocalProjects.filter(function (p) { return p.completed !== false; }).length;
  }

  async function fetchProjectsPage(page) {
    projPage = Math.max(1, page || 1);
    if (!serverOnline) {
      recomputeLocalCounts();
      const q = projSearchQuery.trim().toLowerCase();
      const filtered = allLocalProjects.filter(function (p) {
        if (projCatFilter && projCatFilter !== "all" && p.category !== projCatFilter) return false;
        if (!q) return true;
        return [p.titleAr, p.rawTitleEn, p.locationAr, p.rawLocationEn, p.divisionsAr, p.sectorAr].join(" ").toLowerCase().indexOf(q) !== -1;
      });
      projTotalMatching = filtered.length;
      projTotalPages = Math.max(1, Math.ceil(filtered.length / ADMIN_PAGE_LIMIT));
      if (projPage > projTotalPages) projPage = projTotalPages;
      const offset = (projPage - 1) * ADMIN_PAGE_LIMIT;
      projItems = filtered.slice(offset, offset + ADMIN_PAGE_LIMIT);
      renderProjectCatPills();
      renderProjectsGallery();
      refreshKpis();
      return;
    }
    const qs = "?page=" + projPage + "&limit=" + ADMIN_PAGE_LIMIT + "&category=" + encodeURIComponent(projCatFilter) + "&q=" + encodeURIComponent(projSearchQuery);
    const res = await fetch(apiUrl("/api/projects" + qs), { cache: "no-store" });
    if (res.ok) {
      const out = await res.json();
      if (out && out.ok) {
        projItems = (out.items || []).map(normalizeProjectObj);
        projPage = out.page || 1;
        projTotalPages = out.totalPages || 1;
        projTotalMatching = out.total || 0;
        if (typeof out.completedTotal === "number") dbCompletedProjects = out.completedTotal;
      }
    }
    renderProjectCatPills();
    renderProjectsGallery();
    refreshKpis();
  }

  /* ================= KPI STRIP ================= */
  function refreshKpis() {
    const divisions = metaData.divisions || [];
    const services = metaData.services || [];
    const totalExec = dbCompletedProjects;
    const clients = (document.getElementById("b-clients").value || (metaData.brand && metaData.brand.happyClientsCount) || "573").toString().replace(/[^\d]/g, "") || "0";
    const shownDivs = divisions.length;
    const fYearStr = (document.getElementById("ab-foundedYear").value || (metaData.about && metaData.about.foundedYear) || "2015").trim();
    const fYearNum = parseInt(fYearStr.replace(/[^\d]/g, ""), 10) || 2015;
    const years = Math.max(1, new Date().getFullYear() - fYearNum);
    const works = divisions.reduce(function (s, d) { return s + (Array.isArray(d.works) ? d.works.length : 0); }, 0);

    document.getElementById("count-projects").textContent = String(dbTotalProjects);
    document.getElementById("count-divisions").textContent = String(divisions.length);
    document.getElementById("count-services").textContent = String(services.length);

    const leadsBadge = document.getElementById("count-leads");
    leadsBadge.textContent = String(unreadLeadsCount);
    leadsBadge.classList.toggle("is-alert", unreadLeadsCount > 0);
    leadsBadge.classList.remove("hidden");
    document.title = (unreadLeadsCount > 0 ? "(" + unreadLeadsCount + ") " : "") + "لوحة إدارة البتول لأعمال الألوميتال";

    const sbProj = document.getElementById("sb-live-projects");
    const sbWorks = document.getElementById("sb-live-works");
    const sbSlides = document.getElementById("sb-live-slides");
    if (sbProj) sbProj.textContent = String(totalExec);
    if (sbWorks) sbWorks.textContent = String(works);
    if (sbSlides) sbSlides.textContent = Math.min(MAX_HERO_SLIDES, (metaData.heroSlides || []).length) + "/" + MAX_HERO_SLIDES;

    document.getElementById("kpi-executed").textContent = String(totalExec);
    document.getElementById("kpi-executed-detail").textContent = "عدد المشاريع المنفذة فعلياً";
    document.getElementById("kpi-clients").textContent = "+" + clients;
    document.getElementById("kpi-divisions").textContent = String(shownDivs);
    document.getElementById("kpi-works-total").textContent = works + " صورة شغل";
    document.getElementById("kpi-leads").textContent = String(unreadLeadsCount);
    document.getElementById("kpi-founded-sub").textContent = "تأسست " + fYearStr + " (+" + years + " سنة)";
    document.getElementById("b-auto-projects-preview").textContent = String(totalExec);
  }

  /* ================= SAVE FUNCTIONS ================= */
  async function saveMetaOnly(silent) {
    collectHomeForm();
    collectSocialForm();
    (metaData.divisions || []).forEach(function (d, i) { d.num = String(i + 1).padStart(2, "0"); });
    setSaveState("saving");
    if (!serverOnline) {
      localStorage.setItem("elbatoul_cms_local", JSON.stringify(metaData));
      setSaveState("saved"); refreshKpis(); broadcastLiveUpdate();
      if (!silent) showToast("تم الحفظ محلياً ✓");
      return true;
    }
    try {
      const res = await fetch(apiUrl("/api/meta"), {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          brand: metaData.brand, about: metaData.about, contact: metaData.contact,
          ui: metaData.ui, heroSlides: metaData.heroSlides, marqueeItems: metaData.marqueeItems,
          divisions: metaData.divisions, services: metaData.services, projectCategories: metaData.projectCategories
        })
      });
      const out = await res.json();
      if (!res.ok || !out.ok) {
        if (res.status === 401) showLoginGate();
        throw new Error((out && out.error) || "تعذر الحفظ");
      }
      metaData = Object.assign({}, metaData, out.meta);
      dbTotalProjects = Number(out.stats.totalProjects || dbTotalProjects);
      dbCompletedProjects = Number(out.stats.completedProjects || dbCompletedProjects);
      setSaveState("saved"); refreshKpis(); broadcastLiveUpdate();
      if (!silent) showToast("تم الحفظ والنشر بنجاح ✓");
      return true;
    } catch (err) {
      setSaveState("dirty");
      showToast("خطأ: " + err.message, true);
      return false;
    }
  }

  async function saveActiveProjectOnly(silent) {
    if (!activeProject) return true;
    if (!String(activeProject.titleAr || "").trim()) { showToast("اكتب اسم المشروع أولاً", true); return false; }
    if (activeProject.video && Number(activeProject.videoDuration || 0) > MAX_VIDEO_SECONDS) { showToast("مدة الفيديو تتجاوز 50 ثانية", true); return false; }
    if (activeProject.startDate && activeProject.endDate && activeProject.endDate < activeProject.startDate) { showToast("تاريخ الانتهاء قبل تاريخ البدء", true); return false; }
    activeProject.images = (activeProject.images || []).filter(Boolean).slice(0, MAX_PHOTOS_PER_PROJECT);

    setSaveState("saving");
    if (!serverOnline) {
      const idx = allLocalProjects.findIndex(function (x) { return x.id === activeProject.id; });
      if (idx >= 0) allLocalProjects[idx] = JSON.parse(JSON.stringify(activeProject));
      else allLocalProjects.unshift(JSON.parse(JSON.stringify(activeProject)));
      metaData.projects = allLocalProjects;
      localStorage.setItem("elbatoul_cms_local", JSON.stringify(metaData));
      setSaveState("saved"); await fetchProjectsPage(projPage); broadcastLiveUpdate();
      if (!silent) showToast("تم حفظ المشروع محلياً ✓");
      return true;
    }
    try {
      const res = await fetch(apiUrl("/api/projects"), {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(activeProject)
      });
      const out = await res.json();
      if (!res.ok || !out.ok) {
        if (res.status === 401) showLoginGate();
        throw new Error((out && out.error) || "تعذر حفظ المشروع");
      }
      activeProject = normalizeProjectObj(out.project);
      dbTotalProjects = Number(out.totalProjects || 0);
      dbCompletedProjects = Number(out.completedProjects || 0);
      setSaveState("saved");
      await fetchProjectsPage(projPage);
      broadcastLiveUpdate();
      if (!silent) showToast("تم حفظ ونشر المشروع بنجاح ✓");
      return true;
    } catch (err) {
      setSaveState("dirty");
      showToast("خطأ: " + err.message, true);
      return false;
    }
  }

  /* ================= HOME RENDERS ================= */
  function renderHeroSlidesManager() {
    ensureHeroSlidesInitialized();
    const grid = document.getElementById("hero-slides-grid");
    const slides = metaData.heroSlides || [];
    const cntLbl = document.getElementById("hero-slides-count-lbl");
    const dz = document.getElementById("hero-dropzone");
    const dzTitle = document.getElementById("hero-dropzone-title");
    const dzSub = document.getElementById("hero-dropzone-sub");
    const inp = document.getElementById("upload-hero-slides");
    const rem = Math.max(0, MAX_HERO_SLIDES - slides.length);

    if (cntLbl) cntLbl.textContent = slides.length + " / " + MAX_HERO_SLIDES;
    const sbSlides = document.getElementById("sb-live-slides");
    if (sbSlides) sbSlides.textContent = Math.min(MAX_HERO_SLIDES, slides.length) + "/" + MAX_HERO_SLIDES;
    if (dz && dzTitle && dzSub && inp) {
      if (rem <= 0) {
        dz.classList.add("is-disabled");
        inp.disabled = true;
        dzTitle.textContent = "اكتمل الحد الأقصى (6 / 6 صور متحركة)";
        dzSub.textContent = "احذف إحدى الصور بالأسفل إذا أردت إضافة صورة جديدة";
      } else {
        dz.classList.remove("is-disabled");
        inp.disabled = false;
        dzTitle.textContent = "اسحب الصور وأفلتها هنا أو اضغط لإضافة صور متحركة (متبقي " + rem + " من 6)";
        dzSub.textContent = "يتم ضغط الصور تلقائياً وحفظها فوراً بجودة عالية";
      }
    }

    if (!slides.length) {
      grid.innerHTML = '<p style="grid-column:1/-1;text-align:center;color:var(--muted);padding:16px;">لا توجد صور متحركة حالياً — اسحب الصور أو اضغط بالأعلى لإضافة حتى 6 صور.</p>';
      return;
    }
    grid.innerHTML = slides.map(function (s, i) {
      const img = s.image || makeThumbSvg(String(i + 1).padStart(2, "0"));
      return (
        '<div class="hero-slide-admin-card" draggable="true" data-drag-hslide="' + i + '">' +
          '<div class="hsa-photo">' +
            '<img draggable="false" src="' + esc(img) + '" alt="" onerror="this.src=\'' + makeThumbSvg("0" + (i + 1)) + '\'" />' +
            '<span class="hsa-badge' + (i === 0 ? " is-first" : "") + '">' + (i === 0 ? "الصورة الأولى" : "صورة " + (i + 1) + " من 6") + "</span>" +
            '<div class="hsa-controls">' +
              (i > 0 ? '<button type="button" class="slot-mini-btn" data-slide-first="' + i + '">خليها الأولى</button>' : "<span></span>") +
              '<button type="button" class="slot-mini-btn del" data-slide-del="' + i + '">×</button>' +
            "</div>" +
          "</div>" +
          '<div class="hsa-meta"><input type="text" placeholder="عنوان قصير (اختياري)" data-slide-idx="' + i + '" value="' + esc(s.titleAr || "") + '" /></div>' +
        "</div>"
      );
    }).join("");
  }

  function renderMarqueeManager() {
    ensureMarqueeInitialized();
    const box = document.getElementById("marquee-items-list");
    const items = metaData.marqueeItems || [];
    if (!items.length) {
      box.innerHTML = '<p style="color:var(--muted);font-size:0.86rem;">الشريط فارغ — أضف أول اسم بالأعلى.</p>';
      return;
    }
    box.innerHTML = items.map(function (m, i) {
      const rawEn = (m.textEn && m.textEn !== m.textAr) ? m.textEn : "";
      return (
        '<div class="mq-chip">' +
          '<input type="text" data-mq-idx="' + i + '" value="' + esc(m.textAr || "") + '" placeholder="الاسم بالعربي" />' +
          '<input type="text" class="mq-en-inp" dir="ltr" data-mq-en-idx="' + i + '" value="' + esc(rawEn) + '" placeholder="EN (اختياري)" />' +
          '<button type="button" class="mq-chip-del" data-mq-del="' + i + '" title="حذف">×</button>' +
        "</div>"
      );
    }).join("");
  }

  function populateHomeForm() {
    const ab = metaData.about || {};
    const b = metaData.brand || {};
    const hAr = (metaData.ui && metaData.ui.ar && metaData.ui.ar.hero) || {};
    const hEn = (metaData.ui && metaData.ui.en && metaData.ui.en.hero) || {};

    document.getElementById("ab-foundedYear").value = ab.foundedYear || "2015";
    document.getElementById("b-clients").value = String(b.happyClientsCount != null ? b.happyClientsCount : "573").replace(/[^\d]/g, "") || "573";

    document.getElementById("b-nameAr").value = b.nameAr || "";
    document.getElementById("b-nameEn").value = b.nameEn || "";
    document.getElementById("b-sloganAr").value = b.sloganAr || "";
    document.getElementById("b-sloganEn").value = b.sloganEn || "";
    document.getElementById("h-titleLine1-ar").value = hAr.titleLine1 || "";
    document.getElementById("h-titleAccent-ar").value = hAr.titleAccent || "";
    document.getElementById("h-titleLine2-ar").value = hAr.titleLine2 || "";
    document.getElementById("h-subtitle-ar").value = hAr.subtitle || "";
    document.getElementById("h-titleLine1-en").value = hEn.titleLine1 || "";
    document.getElementById("h-titleAccent-en").value = hEn.titleAccent || "";
    document.getElementById("h-titleLine2-en").value = hEn.titleLine2 || "";
    document.getElementById("h-subtitle-en").value = hEn.subtitle || "";

    document.getElementById("ab-image").value = ab.image || "";
    document.getElementById("ab-image-preview").src = ab.image || makeThumbSvg(ab.foundedYear || "2015");
    document.getElementById("ab-titleAr").value = ab.titleAr || "";
    document.getElementById("ab-titleEn").value = ab.titleEn || "";
    document.getElementById("ab-bioAr").value = ab.bioAr || "";
    document.getElementById("ab-bioEn").value = ab.bioEn || "";
    document.getElementById("ab-visionTitleAr").value = ab.visionTitleAr || "";
    document.getElementById("ab-visionTitleEn").value = ab.visionTitleEn || "";
    document.getElementById("ab-visionAr").value = ab.visionAr || "";
    document.getElementById("ab-visionEn").value = ab.visionEn || "";
  }

  function collectHomeForm() {
    if (!metaData.about) metaData.about = {};
    if (!metaData.brand) metaData.brand = {};
    if (!metaData.ui) metaData.ui = {};
    if (!metaData.ui.ar) metaData.ui.ar = {};
    if (!metaData.ui.en) metaData.ui.en = {};
    if (!metaData.ui.ar.hero) metaData.ui.ar.hero = {};
    if (!metaData.ui.en.hero) metaData.ui.en.hero = {};

    metaData.brand.nameAr = document.getElementById("b-nameAr").value.trim();
    metaData.brand.nameEn = document.getElementById("b-nameEn").value.trim();
    metaData.brand.sloganAr = document.getElementById("b-sloganAr").value.trim();
    metaData.brand.sloganEn = document.getElementById("b-sloganEn").value.trim();

    metaData.ui.ar.hero.titleLine1 = document.getElementById("h-titleLine1-ar").value.trim();
    metaData.ui.ar.hero.titleAccent = document.getElementById("h-titleAccent-ar").value.trim();
    metaData.ui.ar.hero.titleLine2 = document.getElementById("h-titleLine2-ar").value.trim();
    metaData.ui.ar.hero.subtitle = document.getElementById("h-subtitle-ar").value.trim();

    metaData.ui.en.hero.titleLine1 = document.getElementById("h-titleLine1-en").value.trim();
    metaData.ui.en.hero.titleAccent = document.getElementById("h-titleAccent-en").value.trim();
    metaData.ui.en.hero.titleLine2 = document.getElementById("h-titleLine2-en").value.trim();
    metaData.ui.en.hero.subtitle = document.getElementById("h-subtitle-en").value.trim();

    const ab = metaData.about;
    ab.foundedYear = document.getElementById("ab-foundedYear").value.trim() || "2015";
    ab.foundedBadgeAr = ab.foundedBadgeAr || "تأسست الشركة عام";
    ab.foundedBadgeEn = ab.foundedBadgeEn || "ESTABLISHED IN";
    ab.image = document.getElementById("ab-image").value.trim();
    ab.titleAr = document.getElementById("ab-titleAr").value.trim();
    ab.titleEn = document.getElementById("ab-titleEn").value.trim();
    ab.bioAr = document.getElementById("ab-bioAr").value.trim();
    ab.bioEn = document.getElementById("ab-bioEn").value.trim();
    ab.visionTitleAr = document.getElementById("ab-visionTitleAr").value.trim();
    ab.visionTitleEn = document.getElementById("ab-visionTitleEn").value.trim();
    ab.visionAr = document.getElementById("ab-visionAr").value.trim();
    ab.visionEn = document.getElementById("ab-visionEn").value.trim();

    metaData.brand.previousProjectsOffset = 0;
    metaData.brand.happyClientsCount = document.getElementById("b-clients").value.trim() || "0";
    metaData.brand.clientsPlus = true;
    metaData.brand.customDivisionsCount = "";
    metaData.brand.customYearsExperience = "";
    metaData.brand.autoYearsFromFounding = true;
    metaData.brand.divisionsCount = String((metaData.divisions || []).length);
    if (Array.isArray(metaData.heroSlides) && metaData.heroSlides.length > MAX_HERO_SLIDES) {
      metaData.heroSlides = metaData.heroSlides.slice(0, MAX_HERO_SLIDES);
    }
  }

  function renderServicesPane() {
    const list = metaData.services || [];
    if (openSvcIndex >= list.length) openSvcIndex = 0;
    document.getElementById("services-editor-list").innerHTML = list.map(function (s, i) {
      return (
        '<div class="svc-acc-item' + (i === openSvcIndex ? " is-open" : "") + '">' +
          '<div class="svc-acc-head" data-toggle-svc="' + i + '">' +
            '<div class="svc-acc-title"><span class="svc-acc-num">' + String(i + 1).padStart(2, "0") + '</span><span id="svc-head-lbl-' + i + '">' + esc(s.titleAr || "خدمة جديدة") + "</span></div>" +
            '<button type="button" class="btn btn-danger-soft btn-sm" data-del-svc="' + i + '">حذف</button>' +
          "</div>" +
          '<div class="svc-acc-body">' +
            '<div class="f-field" style="margin-bottom:10px;"><label>اسم الخدمة</label><input type="text" data-sfield="titleAr" data-sidx="' + i + '" value="' + esc(s.titleAr) + '" /></div>' +
            '<div class="f-field"><label>وصف الخدمة</label><textarea rows="2" data-sfield="descAr" data-sidx="' + i + '">' + esc(s.descAr) + "</textarea></div>" +
            '<details class="opt-drawer"><summary>English (اختياري)</summary><div class="fields-row-2"><div class="f-field"><input type="text" dir="ltr" placeholder="Title (EN)" data-sfield="titleEn" data-sidx="' + i + '" value="' + esc(s.titleEn) + '" /></div><div class="f-field"><input type="text" dir="ltr" placeholder="Description (EN)" data-sfield="descEn" data-sidx="' + i + '" value="' + esc(s.descEn) + '" /></div></div></details>' +
          "</div>" +
        "</div>"
      );
    }).join("");
  }

  /* ================= PROJECTS GALLERY & CLEAN EDITOR ================= */
  function ensureProjectCategories() {
    if (!Array.isArray(metaData.projectCategories) || !metaData.projectCategories.length) {
      metaData.projectCategories = [
        { id: "all", labelAr: "كل المشاريع", labelEn: "All Projects" },
        { id: "residential", labelAr: "كمبوندات وفلل سكنية", labelEn: "Residential & Villas" },
        { id: "commercial", labelAr: "مولات ومباني تجارية", labelEn: "Commercial & Malls" },
        { id: "clubs", labelAr: "أندية رياضية واجتماعية", labelEn: "Sports & Social Clubs" },
        { id: "coastal", labelAr: "منتجعات ساحلية", labelEn: "Coastal Resorts" },
        { id: "institutional", labelAr: "جامعات ومؤسسات", labelEn: "Universities & Institutions" }
      ];
    }
    const allIdx = metaData.projectCategories.findIndex(function (c) { return c && c.id === "all"; });
    if (allIdx === -1) {
      metaData.projectCategories.unshift({ id: "all", labelAr: "كل المشاريع", labelEn: "All Projects" });
    } else {
      metaData.projectCategories[allIdx].labelAr = "كل المشاريع";
      metaData.projectCategories[allIdx].labelEn = "All Projects";
      if (allIdx > 0) metaData.projectCategories.unshift(metaData.projectCategories.splice(allIdx, 1)[0]);
    }
  }

  function renderProjectCatPills() {
    ensureProjectCategories();
    const cats = metaData.projectCategories;
    const cm = document.getElementById("proj-cats-manager");
    const isMgrOpen = cm && !cm.classList.contains("hidden");
    document.getElementById("proj-cat-pills").innerHTML = cats.map(function (c) {
      return '<button type="button" class="cat-pill' + (c.id === projCatFilter ? " is-active" : "") + '" data-pcat-pill="' + esc(c.id) + '">' + esc(c.labelAr) + "</button>";
    }).join("") + '<button type="button" class="cat-pill cat-pill-manage' + (isMgrOpen ? " is-active" : "") + '" data-open-cats-mgr="1">' + (isMgrOpen ? "✓ إغلاق التعديل" : "+ تعديل التصنيفات") + "</button>";
    renderProjectCatsManager();
  }

  function renderProjectCatsManager() {
    const box = document.getElementById("proj-cats-manager");
    if (!box) return;
    ensureProjectCategories();
    const editableCats = metaData.projectCategories
      .map(function (c, i) { return { c: c, i: i }; })
      .filter(function (x) { return x.c && x.c.id !== "all"; });
    box.innerHTML =
      '<div class="cats-mgr-head">' +
        '<div><span>تصنيفات المشاريع</span><small>اكتب أي تصنيف جديد واضغط إضافة — يظهر فوراً في الأدمن والموقع الرئيسي</small></div>' +
        '<button type="button" class="btn btn-outline btn-sm" id="close-cats-mgr-btn">إغلاق</button>' +
      "</div>" +
      '<div class="cat-add-row">' +
        '<input type="text" id="new-cat-ar" placeholder="اكتب اسم التصنيف الجديد (مثال: فنادق ومنتجعات)..." />' +
        '<button type="button" class="btn btn-gold btn-sm" id="add-proj-cat-btn">+ إضافة</button>' +
      "</div>" +
      '<div class="cats-edit-list">' +
      (editableCats.length ? editableCats.map(function (x) {
        return (
          '<div class="cat-simple-chip">' +
            '<input type="text" data-cat-idx="' + x.i + '" value="' + esc(x.c.labelAr || "") + '" placeholder="اسم التصنيف" aria-label="اسم التصنيف" />' +
            '<button type="button" class="mq-chip-del" data-cat-del="' + x.i + '" title="حذف التصنيف">×</button>' +
          "</div>"
        );
      }).join("") : '<p style="margin:6px 0 0;font-size:0.82rem;color:var(--muted);">لا توجد تصنيفات فرعية بعد — أضف أول تصنيف بالأعلى.</p>') +
      "</div>";
  }

  function showProjectsGallery() {
    document.getElementById("project-editor-view").classList.add("hidden");
    document.getElementById("projects-gallery-view").classList.remove("hidden");
  }

  function showProjectEditorView(proj) {
    activeProject = proj;
    document.getElementById("projects-gallery-view").classList.add("hidden");
    document.getElementById("project-editor-view").classList.remove("hidden");
    document.getElementById("ebb-proj-title").textContent = proj.titleAr ? ("تعديل: " + proj.titleAr) : "مشروع جديد";
    renderProjectEditor();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderProjectsGallery() {
    document.getElementById("rail-proj-total").textContent = String(projTotalMatching);
    document.getElementById("proj-page-info").textContent = "صفحة " + projPage + " من " + Math.max(1, projTotalPages);
    document.getElementById("proj-prev-page").disabled = projPage <= 1;
    document.getElementById("proj-next-page").disabled = projPage >= projTotalPages;

    const grid = document.getElementById("projects-cards-grid");
    if (!projItems.length) {
      grid.innerHTML =
        '<div class="studio-card" style="grid-column:1/-1;text-align:center;color:var(--muted);padding:38px;">' +
          '<p style="margin:0 0 14px;font-weight:700;color:var(--navy);">لا توجد مشاريع في هذا التصنيف حالياً</p>' +
          '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">' +
            (projCatFilter !== "all" ? '<button type="button" class="btn btn-outline btn-sm" data-reset-proj-filter="1">عرض كل المشاريع</button>' : "") +
            '<button type="button" class="btn btn-gold btn-sm" data-empty-add-proj="1">+ إضافة مشروع هنا</button>' +
          "</div>" +
        "</div>";
      return;
    }
    grid.innerHTML = projItems.map(function (p, i) {
      const imgs = (p.images || []).filter(Boolean).slice(0, MAX_PHOTOS_PER_PROJECT);
      const cover = imgs[0] || makeThumbSvg(String((projPage - 1) * ADMIN_PAGE_LIMIT + i + 1).padStart(2, "0"));
      const rankNum = (projPage - 1) * ADMIN_PAGE_LIMIT + i + 1;
      const isPin = Boolean(p.pinned);
      const isDone = p.completed !== false;
      const dateStr = p.startDate || p.endDate ? ((p.startDate || "") + (p.startDate && p.endDate ? " ← " : "") + (p.endDate || "")) : "";
      const gripSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';
      const prevSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m9 18 6-6-6-6"/></svg>';
      const nextSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m15 18-6-6 6-6"/></svg>';
      return (
        '<article class="media-card" draggable="true" data-drag-proj-id="' + esc(p.id) + '">' +
          '<div class="mc-cover" data-open-proj="' + esc(p.id) + '">' +
            '<img draggable="false" src="' + esc(cover) + '" alt="' + esc(p.titleAr) + '" loading="lazy" onerror="this.src=\'' + makeThumbSvg("P") + '\'" />' +
            '<div class="mc-top-badges">' +
              '<span class="mc-badge ' + (isDone ? "is-green" : "") + '">' + (isDone ? "✓ منفذ" : "مسودة") + "</span>" +
              (isPin ? '<span class="mc-badge is-gold">★ مثبت</span>' : '<span class="mc-badge">' + imgs.length + "/4 صور" + (p.video ? " • فيديو" : "") + "</span>") +
            "</div>" +
            '<div class="drag-grip-bar">' +
              '<span class="order-rank-badge">#' + rankNum + "</span>" +
              '<span class="drag-grip-pill">' + gripSvg + "<span>اسحب للترتيب</span></span>" +
            "</div>" +
          "</div>" +
          '<div class="mc-body">' +
            '<span class="mc-kicker">' + esc(p.locationAr || "مشروع منفذ") + "</span>" +
            '<h3 class="mc-title" data-open-proj="' + esc(p.id) + '">' + esc(p.titleAr || "بدون عنوان") + "</h3>" +
            (dateStr ? '<span class="mc-meta">' + esc(dateStr) + "</span>" : "") +
            '<div class="mc-actions">' +
              '<button type="button" class="btn btn-navy btn-sm btn-flex" data-open-proj="' + esc(p.id) + '">تعديل</button>' +
              (i > 0 ? '<button type="button" class="first-btn" data-move-proj-first="' + esc(p.id) + '" title="وضع في أول الصف">الأول</button>' : "") +
              '<span class="card-move-btns">' +
                '<button type="button" class="move-ico-btn" data-move-proj="-1" data-move-proj-id="' + esc(p.id) + '" title="تقديم"' + (i === 0 ? " disabled" : "") + ">" + prevSvg + "</button>" +
                '<button type="button" class="move-ico-btn" data-move-proj="1" data-move-proj-id="' + esc(p.id) + '" title="تأخير"' + (i === projItems.length - 1 ? " disabled" : "") + ">" + nextSvg + "</button>" +
              "</span>" +
              '<button type="button" class="btn btn-outline btn-sm" data-quick-pin="' + esc(p.id) + '" title="تثبيت">' + (isPin ? "★" : "☆") + "</button>" +
              '<button type="button" class="btn btn-danger-soft btn-sm" data-quick-del-proj="' + esc(p.id) + '">حذف</button>' +
            "</div>" +
          "</div>" +
        "</article>"
      );
    }).join("");
  }

  function renderProjectEditor() {
    const stage = document.getElementById("project-editor");
    const p = activeProject;
    if (!p) { stage.innerHTML = ""; return; }
    p.images = (p.images || []).filter(Boolean).slice(0, MAX_PHOTOS_PER_PROJECT);
    const cats = (metaData.projectCategories || []).filter(function (c) { return c.id !== "all"; });

    const slotGripSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.8"/><circle cx="15" cy="6" r="1.8"/><circle cx="9" cy="12" r="1.8"/><circle cx="15" cy="12" r="1.8"/><circle cx="9" cy="18" r="1.8"/><circle cx="15" cy="18" r="1.8"/></svg>';
    let slots = "";
    for (let s = 0; s < MAX_PHOTOS_PER_PROJECT; s++) {
      if (s < p.images.length) {
        slots +=
          '<div class="ps-slot" draggable="true" data-drag-pimg="' + s + '">' +
            '<img draggable="false" src="' + esc(p.images[s]) + '" alt="" />' +
            '<span class="ps-slot-badge' + (s === 0 ? " is-cover" : "") + '">' + (s === 0 ? "★ الغلاف الرئيسي" : "صورة " + (s + 1)) + "</span>" +
            '<span class="slot-drag-tag">' + slotGripSvg + "<span>اسحب</span></span>" +
            '<div class="ps-slot-controls">' +
              (s > 0 ? '<button type="button" class="slot-mini-btn" data-make-cover="' + s + '">كغلاف</button>' : "<span></span>") +
              '<button type="button" class="slot-mini-btn del" data-del-pimg="' + s + '">×</button>' +
            "</div>" +
          "</div>";
      } else {
        slots +=
          '<label class="ps-slot ps-slot-empty"><span>+ صورة ' + (s + 1) + '</span><input type="file" accept="image/*" multiple class="slot-upload-input" /></label>';
      }
    }

    stage.innerHTML =
      '<div class="studio-card">' +
        '<div class="card-head"><div><h2>صور وفيديو المشروع</h2><p>حد أقصى 4 صور + فيديو واحد (≤ 50 ثانية)</p></div></div>' +
        (p.images.length < MAX_PHOTOS_PER_PROJECT
          ? '<label class="bulk-upload-banner"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg><strong>اختر صور المشروع دفعة واحدة (متبقي ' + (MAX_PHOTOS_PER_PROJECT - p.images.length) + ' صور)</strong><small>يتم ضغطها تلقائياً لسرعة العرض</small><input type="file" accept="image/*" multiple class="slot-upload-input" /></label>'
          : "") +
        '<div class="photo-drag-tip">' + slotGripSvg + '<span>اسحب أي صورة وضعها في الخانة رقم 1 لتصبح هي الصورة الرئيسية (الغلاف) للمشروع — أو اضغط زر «كغلاف»</span></div>' +
        '<div class="photo-strip-4">' + slots + "</div>" +
        '<div class="video-box">' +
          '<div class="vid-rule-badge' + (p.videoDuration > 0 ? " is-valid" : "") + '" id="vid-duration-badge">' + (p.videoDuration > 0 ? ("المدة: " + p.videoDuration + " ثانية ✓") : "فيديو المشروع (حتى 50 ثانية فقط)") + "</div>" +
          (p.video && !/youtube\.com|youtu\.be/i.test(p.video) ? '<video controls preload="metadata" poster="' + esc(p.images[0] || "") + '" src="' + esc(p.video) + '"></video>' : (p.video ? '<p style="color:var(--green);font-weight:700;margin:0 0 10px;">✓ رابط فيديو مضاف</p>' : "")) +
          '<div class="upload-progress-box hidden" id="vid-progress-box"><div class="up-head"><span>جاري رفع الفيديو...</span><span id="vid-progress-pct">0%</span></div><div class="up-track"><div class="up-fill" id="vid-progress-fill"></div></div></div>' +
          '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">' +
            '<label class="btn btn-navy btn-sm" style="cursor:pointer;"><span>' + (p.video ? "استبدال الفيديو" : "رفع فيديو من جهازك") + '</span><input type="file" accept="video/mp4,video/webm,video/quicktime,video/ogg" id="upload-proj-video" style="display:none;" /></label>' +
            (p.video ? '<button type="button" class="btn btn-danger-soft btn-sm" id="clear-proj-video-btn">إزالة الفيديو</button>' : "") +
          "</div>" +
        "</div>" +
      "</div>" +

      '<div class="studio-card">' +
        '<div class="card-head"><div><h2>بيانات المشروع</h2><p>املأ البيانات الأساسية فقط — باقي التفاصيل اختيارية</p></div></div>' +
        '<div class="fields-row-2">' +
          '<div class="f-field"><label>اسم المشروع *</label><input type="text" data-pfield="titleAr" placeholder="مثال: فيلا خاصة — التجمع الخامس" value="' + esc(p.titleAr) + '" /></div>' +
          '<div class="f-field"><label>المنطقة / الموقع</label><input type="text" data-pfield="locationAr" placeholder="القاهرة الجديدة" value="' + esc(p.locationAr) + '" /></div>' +
          '<div class="f-field"><label>تاريخ البدء <em>(اختياري)</em></label><input type="date" dir="ltr" data-pfield="startDate" value="' + esc(p.startDate || "") + '" /></div>' +
          '<div class="f-field"><label>تاريخ الانتهاء <em>(اختياري)</em></label><input type="date" dir="ltr" data-pfield="endDate" value="' + esc(p.endDate || "") + '" /></div>' +
        "</div>" +
        '<div class="f-field" style="margin-top:14px;"><label>التصنيف</label><div class="cat-pills-row">' +
          cats.map(function (c) { return '<button type="button" class="cat-pill' + (c.id === p.category ? " is-active" : "") + '" data-edit-cat-pill="' + esc(c.id) + '">' + esc(c.labelAr) + "</button>"; }).join("") +
          '<button type="button" class="cat-pill cat-pill-manage" id="editor-quick-add-cat">+ تصنيف جديد</button>' +
        '</div><div class="inline-cat-creator hidden" id="editor-new-cat-row">' +
          '<input type="text" id="editor-new-cat-ar" placeholder="اسم التصنيف الجديد (مثال: مستشفيات وجامعات)" />' +
          '<input type="text" id="editor-new-cat-en" dir="ltr" placeholder="English (optional)" />' +
          '<button type="button" class="btn btn-gold btn-sm" id="editor-save-new-cat-btn">إضافة واختيار</button>' +
        "</div></div>" +
        '<div class="f-field" style="margin-top:14px;"><label>وصف المشروع والأعمال المنفذة</label><textarea rows="3" data-pfield="descAr" placeholder="اكتب وصف مختصر للمشروع...">' + esc(p.descAr) + "</textarea></div>" +
        '<div class="check-pills-row">' +
          '<label class="check-pill' + (p.completed !== false ? " is-on" : "") + '"><input type="checkbox" id="proj-completed-chk" ' + (p.completed !== false ? "checked" : "") + " /><span>تم التنفيذ (يُحسب في العداد)</span></label>" +
          '<label class="check-pill' + (p.pinned ? " is-pin-on" : "") + '"><input type="checkbox" id="proj-pinned-chk" ' + (p.pinned ? "checked" : "") + " /><span>★ تثبيت بأول الصفحة الرئيسية</span></label>" +
        "</div>" +
        '<details class="opt-drawer">' +
          "<summary>تفاصيل إضافية وترجمة إنجليزية وروابط خارجية (اختياري)</summary>" +
          '<div class="fields-row-2">' +
            '<div class="f-field"><label>الأقسام المنفذة تفصيلياً</label><input type="text" data-pfield="divisionsAr" value="' + esc(p.divisionsAr) + '" /></div>' +
            '<div class="f-field"><label>مسمى القطاع</label><input type="text" data-pfield="sectorAr" value="' + esc(p.sectorAr) + '" /></div>' +
            '<div class="f-field"><label>Project Name (EN)</label><input type="text" dir="ltr" data-pfield="rawTitleEn" value="' + esc(p.rawTitleEn) + '" /></div>' +
            '<div class="f-field"><label>Location (EN)</label><input type="text" dir="ltr" data-pfield="rawLocationEn" value="' + esc(p.rawLocationEn) + '" /></div>' +
            '<div class="f-field"><label>رابط فيديو مباشر (MP4 / YouTube)</label><input type="text" dir="ltr" data-pfield="video" value="' + esc(p.video) + '" /></div>' +
            '<div class="f-field"><label>إضافة صورة عبر رابط</label><div style="display:flex;gap:6px;"><input type="text" dir="ltr" id="proj-img-url-input" placeholder="https://..." /><button type="button" class="btn btn-outline btn-sm" id="add-proj-img-url-btn">إضافة</button></div></div>' +
          "</div>" +
        "</details>" +
        '<div class="card-footer-save">' +
          '<button type="button" class="btn btn-danger-soft btn-sm" id="del-proj-btn">حذف المشروع</button>' +
          '<button type="button" class="btn btn-gold" id="save-single-proj-btn">حفظ ونشر المشروع</button>' +
        "</div>" +
      "</div>";
  }

  /* ================= DIVISIONS GALLERY & BULK-UPLOAD ALBUM ================= */
  function showDivisionsGallery() {
    document.getElementById("division-editor-view").classList.add("hidden");
    document.getElementById("divisions-gallery-view").classList.remove("hidden");
  }

  function showDivisionEditorView(index) {
    const list = metaData.divisions || [];
    if (index < 0 || index >= list.length) return;
    selectedDivIndex = index;
    document.getElementById("divisions-gallery-view").classList.add("hidden");
    document.getElementById("division-editor-view").classList.remove("hidden");
    renderDivisionEditor();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderDivisionsGallery() {
    const list = metaData.divisions || [];
    document.getElementById("div-total-lbl").textContent = String(list.length);
    const q = divSearchQuery.trim().toLowerCase();
    const filtered = list.map(function (d, i) { return { d: d, i: i }; }).filter(function (x) {
      return !q || [x.d.titleAr, x.d.titleEn, x.d.tagAr].join(" ").toLowerCase().indexOf(q) !== -1;
    });
    document.getElementById("divisions-cards-grid").innerHTML = filtered.map(function (x) {
      const d = x.d; const i = x.i;
      const num = String(i + 1).padStart(2, "0");
      const wc = Array.isArray(d.works) ? d.works.length : 0;
      return (
        '<article class="media-card">' +
          '<div class="mc-cover" data-open-div="' + i + '">' +
            '<img src="' + esc(d.cover || makeThumbSvg(num)) + '" alt="' + esc(d.titleAr) + '" loading="lazy" onerror="this.src=\'' + makeThumbSvg(num) + '\'" />' +
            '<div class="mc-top-badges"><span class="mc-badge is-gold">قسم ' + esc(num) + '</span><span class="mc-badge">' + wc + " صور شغل</span></div>" +
          "</div>" +
          '<div class="mc-body">' +
            '<h3 class="mc-title" data-open-div="' + i + '">' + esc(d.titleAr) + "</h3>" +
            '<span class="mc-meta">' + (wc > 0 ? ("يحتوي على " + wc + " صور أعمال معروضة") : "لا توجد صور شغل مضافة بعد") + "</span>" +
            '<div class="mc-actions"><button type="button" class="btn btn-navy btn-sm btn-flex" data-open-div="' + i + '">تعديل القسم وصور الشغل</button></div>' +
          "</div>" +
        "</article>"
      );
    }).join("");
  }

  function renderDivisionEditor() {
    const list = metaData.divisions || [];
    document.getElementById("quick-div-select").innerHTML = list.map(function (it, idx) {
      return '<option value="' + idx + '"' + (idx === selectedDivIndex ? " selected" : "") + ">" + esc(String(idx + 1).padStart(2, "0") + " — " + (it.titleAr || "قسم")) + "</option>";
    }).join("");
    const pillsBox = document.getElementById("div-quick-pills");
    if (pillsBox) {
      pillsBox.innerHTML = list.map(function (it, idx) {
        const nm = String(idx + 1).padStart(2, "0");
        const shortT = String(it.titleAr || "قسم").slice(0, 22);
        return '<button type="button" class="div-q-pill' + (idx === selectedDivIndex ? " is-active" : "") + '" data-qdiv-idx="' + idx + '">' + esc(nm + " • " + shortT) + "</button>";
      }).join("");
    }
    const d = list[selectedDivIndex];
    const stage = document.getElementById("division-editor");
    if (!d) { stage.innerHTML = ""; return; }
    const numStr = String(selectedDivIndex + 1).padStart(2, "0");
    const works = Array.isArray(d.works) ? d.works : [];

    stage.innerHTML =
      '<div class="studio-card">' +
        '<div class="card-head">' +
          '<div><span class="step-kicker">الخطوة 1 — شكل القسم من الخارج</span><h2>اسم القسم رقم (' + numStr + ') وصورته الخارجية</h2><p>هذا الاسم والصورة هما ما يراه الزائر في كروت الأقسام بالصفحة الرئيسية</p></div>' +
          '<button type="button" class="btn btn-danger-soft btn-sm" id="del-div-btn">حذف القسم</button>' +
        "</div>" +
        '<div class="studio-grid-2" style="margin-bottom:0;">' +
          '<div>' +
            '<div class="f-field" style="margin-bottom:12px;"><label>اسم القسم</label><input type="text" data-dfield="titleAr" placeholder="مثال: واجهات الكيرتن وول والكلادينج" value="' + esc(d.titleAr) + '" /></div>' +
            '<div class="f-field"><label>نبذة قصيرة عن القسم</label><textarea rows="3" data-dfield="summaryAr" placeholder="سطر بسيط يشرح تخصص القسم...">' + esc(d.summaryAr) + "</textarea></div>" +
          "</div>" +
          '<div>' +
            '<label style="display:block;font-size:0.82rem;font-weight:700;color:var(--ink-2);margin-bottom:6px;">الصورة الخارجية للقسم (اضغط أو اسحب صورة هنا)</label>' +
            '<div class="cover-dropzone" id="div-cover-dropzone"><img src="' + esc(d.cover || makeThumbSvg(numStr)) + '" alt="" /><div class="dz-overlay"><label class="dz-btn"><span>تغيير الصورة الخارجية</span><input type="file" accept="image/*" id="upload-div-cover" /></label></div></div>' +
          "</div>" +
        "</div>" +
        '<details class="opt-drawer"><summary>خيارات إضافية والترجمة الإنجليزية (اختياري)</summary><div class="fields-row-2"><div class="f-field"><label>عنوان فرعي قصير</label><input type="text" data-dfield="tagAr" value="' + esc(d.tagAr) + '" /></div><div class="f-field"><label>Division Name (EN)</label><input type="text" dir="ltr" placeholder="Name (EN)" data-dfield="titleEn" value="' + esc(d.titleEn) + '" /></div><div class="f-field"><label>Subtitle (EN)</label><input type="text" dir="ltr" placeholder="Tag (EN)" data-dfield="tagEn" value="' + esc(d.tagEn) + '" /></div><div class="f-field"><label>Summary (EN)</label><input type="text" dir="ltr" placeholder="Summary (EN)" data-dfield="summaryEn" value="' + esc(d.summaryEn) + '" /></div></div></details>' +
        '<div class="card-footer-save"><small>تغيير الصورة يُحفظ تلقائياً — اضغط حفظ بعد تعديل الاسم أو النبذة</small><button type="button" class="btn btn-gold js-save-meta">حفظ اسم ونبذة القسم</button></div>' +
      "</div>" +

      '<div class="studio-card">' +
        '<div class="card-head"><div><span class="step-kicker">الخطوة 2 — الشغل المعروض جوه القسم</span><h2>صور أعمال القسم (' + works.length + ' صورة)</h2><p>هذه الصور تفتح للعميل كألبوم أعمال عندما يضغط على هذا القسم في الموقع</p></div></div>' +
        '<label class="bulk-upload-banner" id="div-works-dropzone"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg><strong>اسحب صور الشغل وأفلتها هنا أو اضغط لاختيار عدة صور معاً</strong><small>يتم ضغط ورفع وحفظ كل الصور تلقائياً فوراً بدون أي خطوة إضافية</small><input type="file" accept="image/*" multiple id="bulk-upload-works-input" /></label>' +
        '<div class="works-grid-admin">' +
          (works.length ? works.map(function (w, wi) {
            return (
              '<div class="work-card-admin">' +
                '<div class="wca-photo"><img src="' + esc(w.image || d.cover || makeThumbSvg(String(wi + 1))) + '" alt="" /><div class="wca-photo-bar"><label class="slot-mini-btn" style="cursor:pointer;">تغيير الصورة<input type="file" accept="image/*" data-upload-work="' + wi + '" style="display:none;" /></label><button type="button" class="slot-mini-btn del" data-del-work="' + wi + '" title="حذف الصورة">×</button></div></div>' +
                '<div class="wca-fields">' +
                  '<div class="f-field"><input type="text" placeholder="عنوان قصير للصورة (اختياري)..." data-wfield="titleAr" data-widx="' + wi + '" value="' + esc(w.titleAr) + '" /></div>' +
                "</div>" +
              "</div>"
            );
          }).join("") : '<p style="grid-column:1/-1;text-align:center;color:var(--muted);padding:18px;">لا توجد صور شغل مضافة في هذا القسم بعد — اسحب الصور أو اضغط على المربع الذهبي بالأعلى.</p>') +
        "</div>" +
      "</div>";
  }

  /* ================= SOCIAL & LOCATION ================= */
  function populateSocialForm() {
    const c = metaData.contact || {};
    ["mobile1","mobile2","landline","whatsapp","gmail","facebook","instagram","tiktok","showroomTitleAr","showroomTitleEn","showroomAddressAr","showroomAddressEn","showroomHoursAr","showroomHoursEn","mapDirectUrl"].forEach(function (k) {
      const el = document.getElementById("c-" + k);
      if (el) el.value = c[k] || "";
    });
    updateAdminMapPreview();
  }
  function collectSocialForm() {
    if (!metaData.contact) metaData.contact = {};
    ["mobile1","mobile2","landline","whatsapp","gmail","facebook","instagram","tiktok","showroomTitleAr","showroomTitleEn","showroomAddressAr","showroomAddressEn","showroomHoursAr","showroomHoursEn","mapDirectUrl"].forEach(function (k) {
      const el = document.getElementById("c-" + k);
      if (el) metaData.contact[k] = el.value.trim();
    });
    const derivedEmbed = extractMapEmbedFromUrl(metaData.contact.mapDirectUrl);
    if (derivedEmbed) {
      metaData.contact.mapEmbedUrl = derivedEmbed;
    }
  }

  /* ================= INBOX ================= */
  async function loadLeadsInbox(silent) {
    if (!serverOnline || !authToken) { renderInboxPane(); return; }
    try {
      const res = await fetch(apiUrl("/api/leads"), { headers: authHeaders(), cache: "no-store" });
      if (res.ok) {
        const out = await res.json();
        if (out && out.ok) {
          leadsList = out.items || [];
          unreadLeadsCount = leadsList.filter(function (l) { return l.status === "new"; }).length;
          refreshKpis(); renderInboxPane();
          if (!silent) showToast("تم تحديث Inbox ✓");
        }
      }
    } catch (_) {}
  }

  function getLeadStatusMeta(status) {
    if (status === "contacted") return { key: "contacted", label: "تم التواصل" };
    if (status === "inspection") return { key: "inspection", label: "جاري المعاينة" };
    if (status === "contracted") return { key: "contracted", label: "تم التعاقد" };
    return { key: "new", label: "جديد" };
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(2) + " MB";
    return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  }

  async function persistProjectsOrder() {
    renderProjectsGallery();
    if (!serverOnline) {
      const idsInPage = new Set(projItems.map(function (p) { return p.id; }));
      const rest = allLocalProjects.filter(function (p) { return !idsInPage.has(p.id); });
      allLocalProjects = projItems.concat(rest);
      metaData.projects = allLocalProjects;
      localStorage.setItem("elbatoul_cms_local", JSON.stringify(metaData));
      broadcastLiveUpdate();
      showToast("تم تحديث ترتيب المشاريع ✓");
      return;
    }
    try {
      const res = await fetch(apiUrl("/api/projects/reorder"), {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          orderedIds: projItems.map(function (p) { return p.id; }),
          startOrder: (projPage - 1) * ADMIN_PAGE_LIMIT
        })
      });
      const out = await res.json();
      if (!res.ok || !out.ok) throw new Error((out && out.error) || "تعذر حفظ الترتيب");
      broadcastLiveUpdate();
      showToast("تم تحديث ترتيب المشاريع ✓");
    } catch (err) {
      showToast(err.message, true);
    }
  }

  function exportLeadsToCsv() {
    if (!leadsList.length) { showToast("لا توجد بيانات لتصديرها", true); return; }
    const headers = ["الاسم", "رقم الهاتف", "البريد الإلكتروني", "القسم", "المنطقة", "القناة", "الحالة", "تفاصيل العميل", "ملاحظة المتابعة", "التاريخ"];
    const csvEsc = function (v) {
      const s = String(v == null ? "" : v).replace(/\r?\n/g, " ");
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const rows = leadsList.map(function (l) {
      const st = getLeadStatusMeta(l.status).label;
      const ch = l.channel === "gmail" ? "جيميل" : "واتساب";
      return [
        l.name,
        "\t" + String(l.phone || ""),
        l.email || "",
        l.division || "",
        l.location || "",
        ch,
        st,
        l.notes || "",
        l.admin_note || "",
        l.created_at ? new Date(l.created_at).toLocaleString("ar-EG") : ""
      ].map(csvEsc).join(",");
    });
    const csv = "\uFEFF" + headers.map(csvEsc).join(",") + "\r\n" + rows.join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "elbatoul-leads-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showToast("تم تصدير بيانات العملاء إلى Excel ✓");
  }

  function renderInboxPane() {
    const box = document.getElementById("leads-list-container");
    const q = leadsSearchQuery.trim().toLowerCase();
    const filtered = leadsList.filter(function (l) {
      const st = l.status || "new";
      if (leadsFilter !== "all" && st !== leadsFilter) return false;
      return !q || [l.name, l.phone, l.email, l.division, l.location, l.notes, l.admin_note].join(" ").toLowerCase().indexOf(q) !== -1;
    });
    if (!filtered.length) {
      box.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:36px;color:var(--muted);">لا توجد رسائل مطابقة حالياً.</div>';
      return;
    }
    box.innerHTML = filtered.map(function (l) {
      const st = getLeadStatusMeta(l.status);
      const isNew = st.key === "new";
      const ch = l.channel === "gmail" ? "gmail" : "whatsapp";
      const cp = String(l.phone || "").replace(/[^\d]/g, "");
      const wa = cp.startsWith("0") ? "2" + cp : cp;
      return (
        '<article class="lead-card' + (isNew ? " is-new" : "") + '">' +
          '<div class="lead-top"><div><h3 class="lead-name">' + esc(l.name) + '</h3><span class="lead-time">' + esc(l.created_at ? new Date(l.created_at).toLocaleString("ar-EG") : "") + '</span></div>' +
          '<div class="lead-badges"><span class="lead-channel-pill ' + ch + '">' + (ch === "gmail" ? "جيميل" : "واتساب") + '</span><span class="lead-badge ' + st.key + '">' + esc(st.label) + "</span></div></div>" +
          '<div class="lead-meta-pills"><span class="lead-pill" dir="ltr">' + esc(l.phone) + "</span>" + (l.email ? '<span class="lead-pill" dir="ltr">' + esc(l.email) + "</span>" : "") + (l.division ? '<span class="lead-pill">' + esc(l.division) + "</span>" : "") + (l.location ? '<span class="lead-pill">' + esc(l.location) + "</span>" : "") + "</div>" +
          (l.notes ? '<p class="lead-notes">' + esc(l.notes) + "</p>" : "") +
          '<div class="lead-crm-bar">' +
            '<select class="lead-status-select" data-lead-status-sel="' + l.id + '" aria-label="حالة الطلب">' +
              '<option value="new"' + (st.key === "new" ? " selected" : "") + ">جديد</option>" +
              '<option value="contacted"' + (st.key === "contacted" ? " selected" : "") + ">تم التواصل</option>" +
              '<option value="inspection"' + (st.key === "inspection" ? " selected" : "") + ">جاري المعاينة</option>" +
              '<option value="contracted"' + (st.key === "contracted" ? " selected" : "") + ">تم التعاقد</option>" +
            "</select>" +
          "</div>" +
          '<div class="lead-admin-note-row">' +
            '<input type="text" data-lead-note-input="' + l.id + '" value="' + esc(l.admin_note || "") + '" placeholder="ملاحظة داخلية للمتابعة (مثال: موعد المعاينة الخميس)..." />' +
            '<button type="button" class="btn btn-navy btn-sm" data-lead-note-save="' + l.id + '">حفظ الملاحظة</button>' +
          "</div>" +
          '<div class="lead-actions">' +
            (wa ? '<a class="btn btn-whatsapp btn-sm" target="_blank" rel="noopener" href="https://wa.me/' + esc(wa) + '">واتساب</a>' : "") +
            (l.email ? '<a class="btn btn-navy btn-sm" href="mailto:' + esc(l.email) + '">جيميل</a>' : "") +
            '<a class="btn btn-outline btn-sm" href="tel:' + esc(l.phone) + '">اتصال</a>' +
            '<button type="button" class="btn btn-danger-soft btn-sm" data-lead-del="' + l.id + '">حذف</button>' +
          "</div>" +
        "</article>"
      );
    }).join("");
  }

  /* ================= ADMIN ONLY & SYSTEM PANEL ================= */
  async function loadSystemPanel(silent) {
    const logBox = document.getElementById("activity-log-box");
    const totalEl = document.getElementById("sys-storage-total");
    if (!logBox || !totalEl) return;
    if (!serverOnline || !authToken || !currentUser || currentUser.role !== "superadmin") {
      totalEl.textContent = "—";
      logBox.innerHTML = '<p style="color:var(--muted);margin:0;">متاح للأدمن الرئيسي فقط.</p>';
      return;
    }
    try {
      const res = await fetch(apiUrl("/api/system"), { headers: authHeaders(), cache: "no-store" });
      if (!res.ok) return;
      const out = await res.json();
      if (!out || !out.ok) return;
      const st = out.storage || {};
      totalEl.textContent = formatBytes(st.totalBytes || 0);
      document.getElementById("sys-db-size").textContent = formatBytes(st.dbBytes || 0);
      document.getElementById("sys-img-count").textContent = String(st.imageCount || 0) + " صورة";
      document.getElementById("sys-vid-count").textContent = String(st.videoCount || 0) + " فيديو";
      document.getElementById("sys-orphan-info").textContent = (st.orphanCount || 0) > 0
        ? (st.orphanCount + " (" + formatBytes(st.orphanBytes || 0) + ")")
        : "0 (نظيف)";
      const logs = out.logs || [];
      if (!logs.length) {
        logBox.innerHTML = '<p style="color:var(--muted);margin:0;">لا توجد عمليات مسجلة بعد.</p>';
      } else {
        logBox.innerHTML = logs.map(function (lg) {
          return (
            '<div class="act-row">' +
              '<div class="act-top">' +
                '<span class="act-actor">' + esc(lg.actor_name || lg.actor_username) +
                ' <span class="role-pill ' + (lg.actor_role === "superadmin" ? "" : "editor") + '">' + (lg.actor_role === "superadmin" ? "رئيسي" : "محرر") + "</span></span>" +
                '<span class="act-time">' + esc(lg.created_at ? new Date(lg.created_at).toLocaleString("ar-EG") : "") + "</span>" +
              "</div>" +
              '<span class="act-summary">' + esc(lg.summary || lg.action_type) + "</span>" +
            "</div>"
          );
        }).join("");
      }
      if (!silent) showToast("تم تحديث بيانات المساحة والسجل ✓");
    } catch (_) {}
  }

  async function loadAdminsList() {
    const box = document.getElementById("admins-list-box");
    if (!serverOnline || !authToken || !currentUser || currentUser.role !== "superadmin") {
      box.innerHTML = '<p style="color:var(--muted);">متاح للأدمن الرئيسي فقط.</p>';
      return;
    }
    try {
      const res = await fetch(apiUrl("/api/admins"), { headers: authHeaders(), cache: "no-store" });
      if (!res.ok) return;
      const out = await res.json();
      if (!out.ok) return;
      box.innerHTML = (out.items || []).map(function (a) {
        const isMe = currentUser && a.id === currentUser.id;
        return (
          '<div class="admin-acc-row"><div class="admin-acc-info"><strong>' + esc(a.displayName) + (isMe ? " (أنت)" : "") + '</strong><small dir="ltr">@' + esc(a.username) + '</small></div>' +
          '<div style="display:flex;gap:8px;align-items:center;"><span class="role-pill ' + (a.role === "superadmin" ? "" : "editor") + '">' + (a.role === "superadmin" ? "أدمن رئيسي" : "محرر") + "</span>" +
          (!isMe ? '<button type="button" class="btn btn-danger-soft btn-sm" data-del-admin="' + esc(a.id) + '">حذف</button>' : "") + "</div></div>"
        );
      }).join("");
    } catch (_) {}
  }

  function renderAdminAll() {
    ensureHeroSlidesInitialized();
    ensureMarqueeInitialized();
    renderHeroSlidesManager();
    renderMarqueeManager();
    populateHomeForm();
    populateSocialForm();
    renderProjectCatPills();
    renderProjectsGallery();
    renderDivisionsGallery();
    renderServicesPane();
    renderInboxPane();
    refreshKpis();
    setSaveState("saved");
  }

  /* ================= NAVIGATION ================= */
  const HEADERS = {
    home: ["Home", "اختر القسم اللي عايز تعدّله من الأزرار بالأعلى"],
    projects: ["المشاريع المنفذة", "اضغط على أي مشروع لتعديله أو أضف مشروعاً جديداً"],
    divisions: ["الأقسام", "افتح أي قسم لإضافة صور الشغل الجديدة دفعة واحدة"],
    social: ["السوشيال ميديا", "روابط التواصل الاجتماعي والأرقام ولوكيشن المعرض"],
    inbox: ["Inbox", "كل رسائل وطلبات العملاء من واتساب وجيميل"],
    "admin-only": ["الأدمن فقط", "حسابك وكلمة المرور وإدارة فريق العمل"]
  };

  function switchTab(tabId) {
    if (isDirty && activeTab === "projects" && activeProject && tabId !== "projects") {
      if (!confirm("لديك تعديلات غير محفوظة في المشروع الحالي، هل تريد المغادرة بدون حفظ؟")) return;
      activeProject = null;
      setSaveState("saved");
    }
    activeTab = tabId;
    document.querySelectorAll("#sidebar-nav .sb-link[data-tab]").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-tab") === tabId);
    });
    document.querySelectorAll(".cms-pane").forEach(function (p) { p.classList.toggle("hidden", p.id !== "pane-" + tabId); });
    const h = HEADERS[tabId] || HEADERS.home;
    document.getElementById("topbar-title").textContent = h[0];
    document.getElementById("topbar-sub").textContent = h[1];
    if (tabId === "projects") showProjectsGallery();
    if (tabId === "divisions") showDivisionsGallery();
    if (tabId === "social") updateAdminMapPreview();
    if (tabId === "inbox") loadLeadsInbox(true);
    if (tabId === "admin-only") { applyUserRoleUI(); loadAdminsList(); loadSystemPanel(true); }
  }

  /* ================= EVENTS ================= */
  function bindEvents() {
    document.getElementById("toggle-pw-eye").addEventListener("click", function () {
      const inp = document.getElementById("admin-pw");
      inp.type = inp.type === "password" ? "text" : "password";
    });

    document.getElementById("login-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const errEl = document.getElementById("login-err");
      errEl.classList.add("hidden");
      try {
        const res = await fetch(apiUrl("/api/login"), {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: document.getElementById("admin-user").value.trim() || "admin", password: document.getElementById("admin-pw").value })
        });
        const out = await res.json();
        if (!res.ok || !out.ok) throw new Error((out && out.error) || "بيانات الدخول غير صحيحة");
        authToken = out.token; currentUser = out.user || null;
        localStorage.setItem("elbatoul_admin_token", authToken);
        document.getElementById("login-screen").classList.add("hidden");
        document.getElementById("admin-pw").value = "";
        applyUserRoleUI(); await loadLeadsInbox(true);
        if (currentUser && currentUser.role === "superadmin") {
          await loadAdminsList();
          await loadSystemPanel(true);
        }
      } catch (err) { errEl.textContent = err.message; errEl.classList.remove("hidden"); }
    });

    document.getElementById("sidebar-logout-btn").addEventListener("click", async function () {
      if (!confirm("هل تريد تسجيل الخروج؟")) return;
      try { if (serverOnline && authToken) await fetch(apiUrl("/api/logout"), { method: "POST", headers: authHeaders() }); } catch (_) {}
      localStorage.removeItem("elbatoul_admin_token");
      authToken = ""; currentUser = null; showLoginGate();
    });

    document.getElementById("sidebar-nav").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-tab]");
      if (btn) {
        switchTab(btn.getAttribute("data-tab"));
        if (window.innerWidth < 1040) closeMobileSidebar();
      }
    });

    // Collapsible Floating Glass Sidebar (Show / Hide on Desktop & Mobile)
    const sbToggleBtn = document.getElementById("sidebar-toggle-btn");
    const sbCloseBtn = document.getElementById("sidebar-close-btn");
    const sbBackdrop = document.getElementById("sidebar-backdrop");

    function syncSidebarAria() {
      const isOpen = window.innerWidth >= 1040
        ? !document.body.classList.contains("sb-collapsed")
        : document.body.classList.contains("sb-mobile-open");
      if (sbToggleBtn) sbToggleBtn.setAttribute("aria-expanded", String(isOpen));
    }

    function closeMobileSidebar() {
      document.body.classList.remove("sb-mobile-open");
      syncSidebarAria();
    }

    function toggleSidebar() {
      if (window.innerWidth >= 1040) {
        document.body.classList.toggle("sb-collapsed");
      } else {
        document.body.classList.toggle("sb-mobile-open");
      }
      syncSidebarAria();
    }

    // Clear any previously saved collapsed state so sidebar always starts visible
    try { localStorage.removeItem("elbatoul_sb_collapsed"); } catch (_) {}
    document.body.classList.remove("sb-collapsed");
    syncSidebarAria();

    if (sbToggleBtn) sbToggleBtn.addEventListener("click", toggleSidebar);
    if (sbCloseBtn) {
      sbCloseBtn.addEventListener("click", function () {
        if (window.innerWidth >= 1040) {
          document.body.classList.add("sb-collapsed");
        } else {
          document.body.classList.remove("sb-mobile-open");
        }
        syncSidebarAria();
      });
    }
    if (sbBackdrop) sbBackdrop.addEventListener("click", closeMobileSidebar);
    window.addEventListener("resize", syncSidebarAria);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && document.body.classList.contains("sb-mobile-open")) {
        closeMobileSidebar();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      }
    });

    // Home Sub-Tabs
    document.getElementById("home-subtabs").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-hsub]");
      if (!btn) return;
      const target = btn.getAttribute("data-hsub");
      document.querySelectorAll("#home-subtabs .subtab-btn").forEach(function (b) { b.classList.toggle("is-active", b === btn); });
      document.querySelectorAll(".home-subpane").forEach(function (p) { p.classList.toggle("hidden", p.id !== "hsub-" + target); });
    });

    // All inline section Save buttons + Ctrl+S
    document.addEventListener("click", function (e) {
      if (e.target.closest(".js-save-meta")) saveMetaOnly(false);
    });
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (activeTab === "projects" && activeProject) saveActiveProjectOnly(false);
        else if (activeTab !== "inbox" && activeTab !== "admin-only") saveMetaOnly(false);
      }
    });

    // Mark dirty on form input
    ["pane-home", "pane-social", "pane-divisions"].forEach(function (pid) {
      document.getElementById(pid).addEventListener("input", function (e) {
        if (["div-admin-search","mq-text-ar","mq-text-en"].includes(e.target.id)) return;
        setSaveState("dirty");
        if (["b-clients","ab-foundedYear"].includes(e.target.id)) refreshKpis();
        if (e.target.id === "c-mapDirectUrl") updateAdminMapPreview();
      });
    });

    // Hero Moving Slides (Max 6 + Click OR File Drag & Drop + AUTO-SAVE!)
    async function handleHeroSlideFiles(rawFileList) {
      const allFiles = Array.from(rawFileList || []).filter(function (f) { return f && f.type && f.type.startsWith("image/"); });
      if (!allFiles.length) return;
      ensureHeroSlidesInitialized();
      const rem = MAX_HERO_SLIDES - metaData.heroSlides.length;
      if (rem <= 0) {
        showToast("الحد الأقصى هو 6 صور متحركة فقط — احذف صورة أولاً", true);
        return;
      }
      const files = allFiles.slice(0, rem);
      if (allFiles.length > rem) {
        showToast("سيتم إضافة " + rem + " صور فقط لإكمال الحد الأقصى (6 صور)");
      }
      try {
        for (let i = 0; i < files.length; i++) {
          showToast("جاري ضغط ورفع الصورة (" + (i + 1) + "/" + files.length + ")...");
          metaData.heroSlides.push({ id: "slide-" + Date.now() + "-" + i, image: await uploadMediaChunked(files[i]), titleAr: "", titleEn: "" });
        }
        renderHeroSlidesManager();
        await saveMetaOnly(true);
        showToast("تم رفع وحفظ الصور المتحركة (" + metaData.heroSlides.length + "/6) ✓");
      } catch (err) { showToast(err.message, true); }
    }

    document.getElementById("upload-hero-slides").addEventListener("change", async function (e) {
      await handleHeroSlideFiles(e.target.files);
      e.target.value = "";
    });

    const heroDz = document.getElementById("hero-dropzone");
    ["dragenter", "dragover"].forEach(function (evt) {
      heroDz.addEventListener(evt, function (e) {
        if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
        e.preventDefault();
        heroDz.classList.add("is-file-dragover");
      });
    });
    ["dragleave", "drop"].forEach(function (evt) {
      heroDz.addEventListener(evt, function () { heroDz.classList.remove("is-file-dragover"); });
    });
    heroDz.addEventListener("drop", async function (e) {
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      e.preventDefault();
      await handleHeroSlideFiles(e.dataTransfer.files);
    });
    document.getElementById("hero-slides-grid").addEventListener("input", function (e) {
      const idx = parseInt(e.target.getAttribute("data-slide-idx"), 10);
      if (!isNaN(idx) && metaData.heroSlides[idx]) { metaData.heroSlides[idx].titleAr = e.target.value; setSaveState("dirty"); }
    });
    document.getElementById("hero-slides-grid").addEventListener("click", async function (e) {
      const first = e.target.closest("[data-slide-first]");
      if (first) {
        const idx = parseInt(first.getAttribute("data-slide-first"), 10);
        if (idx > 0) { metaData.heroSlides.unshift(metaData.heroSlides.splice(idx, 1)[0]); renderHeroSlidesManager(); await saveMetaOnly(true); showToast("تم تعيينها كأول صورة ✓"); }
        return;
      }
      const del = e.target.closest("[data-slide-del]");
      if (del && confirm("حذف هذه الصورة؟")) {
        metaData.heroSlides.splice(parseInt(del.getAttribute("data-slide-del"), 10), 1);
        renderHeroSlidesManager(); await saveMetaOnly(true); showToast("تم الحذف والحفظ ✓");
      }
    });
    // Hero Slides Drag & Drop Reorder
    const hGrid = document.getElementById("hero-slides-grid");
    hGrid.addEventListener("dragstart", function (e) {
      const card = e.target.closest("[data-drag-hslide]");
      if (!card) return;
      dragHslideIdx = parseInt(card.getAttribute("data-drag-hslide"), 10);
      card.classList.add("is-dragging");
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(dragHslideIdx)); }
    });
    hGrid.addEventListener("dragover", function (e) {
      const card = e.target.closest("[data-drag-hslide]");
      if (!card || dragHslideIdx === null) return;
      e.preventDefault();
      hGrid.querySelectorAll(".is-drop-target").forEach(function (x) { x.classList.remove("is-drop-target"); });
      card.classList.add("is-drop-target");
    });
    hGrid.addEventListener("drop", async function (e) {
      const card = e.target.closest("[data-drag-hslide]");
      if (!card || dragHslideIdx === null) return;
      e.preventDefault();
      const targetIdx = parseInt(card.getAttribute("data-drag-hslide"), 10);
      const fromIdx = dragHslideIdx;
      dragHslideIdx = null;
      hGrid.querySelectorAll(".is-dragging, .is-drop-target").forEach(function (x) { x.classList.remove("is-dragging", "is-drop-target"); });
      if (!isNaN(fromIdx) && !isNaN(targetIdx) && fromIdx !== targetIdx && metaData.heroSlides[fromIdx]) {
        const moved = metaData.heroSlides.splice(fromIdx, 1)[0];
        metaData.heroSlides.splice(targetIdx, 0, moved);
        renderHeroSlidesManager();
        await saveMetaOnly(true);
        showToast("تم تحديث ترتيب الصور المتحركة ✓");
      }
    });
    hGrid.addEventListener("dragend", function () {
      dragHslideIdx = null;
      hGrid.querySelectorAll(".is-dragging, .is-drop-target").forEach(function (x) { x.classList.remove("is-dragging", "is-drop-target"); });
    });

    // Marquee Ribbon Chips (AUTO-SAVE on add, Enter key on AR or EN, delete, reset!)
    async function addMarqueeChip() {
      const ar = document.getElementById("mq-text-ar").value.trim();
      const en = document.getElementById("mq-text-en").value.trim();
      if (!ar && !en) { showToast("اكتب الاسم المراد إضافته للشريط أولاً", true); return; }
      ensureMarqueeInitialized();
      metaData.marqueeItems.unshift({ id: "mq-" + Date.now(), textAr: ar || en, textEn: en || "" });
      document.getElementById("mq-text-ar").value = ""; document.getElementById("mq-text-en").value = "";
      renderMarqueeManager();
      await saveMetaOnly(true);
      showToast("تمت الإضافة والحفظ في الشريط المتحرك ✓");
    }
    document.getElementById("add-marquee-btn").addEventListener("click", addMarqueeChip);
    document.getElementById("mq-text-ar").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); addMarqueeChip(); } });
    document.getElementById("mq-text-en").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); addMarqueeChip(); } });
    document.getElementById("reset-marquee-divs-btn").addEventListener("click", async function () {
      if (!confirm("استعادة أسماء الأقسام الـ 12 في الشريط المتحرك؟")) return;
      metaData.marqueeItems = (metaData.divisions || []).map(function (d, i) { return { id: "mq-" + (i + 1), textAr: d.titleAr || "", textEn: d.titleEn || "" }; });
      renderMarqueeManager(); await saveMetaOnly(true); showToast("تمت الاستعادة والحفظ ✓");
    });
    document.getElementById("marquee-items-list").addEventListener("input", function (e) {
      const idx = parseInt(e.target.getAttribute("data-mq-idx"), 10);
      if (!isNaN(idx) && metaData.marqueeItems[idx]) { metaData.marqueeItems[idx].textAr = e.target.value; setSaveState("dirty"); return; }
      const enIdx = parseInt(e.target.getAttribute("data-mq-en-idx"), 10);
      if (!isNaN(enIdx) && metaData.marqueeItems[enIdx]) { metaData.marqueeItems[enIdx].textEn = e.target.value; setSaveState("dirty"); }
    });
    document.getElementById("marquee-items-list").addEventListener("click", async function (e) {
      const del = e.target.closest("[data-mq-del]");
      if (del) { metaData.marqueeItems.splice(parseInt(del.getAttribute("data-mq-del"), 10), 1); renderMarqueeManager(); await saveMetaOnly(true); showToast("تم الحذف والحفظ ✓"); }
    });

    // About Photo (AUTO-SAVE on upload!)
    document.getElementById("ab-image").addEventListener("input", function (e) { document.getElementById("ab-image-preview").src = e.target.value.trim() || makeThumbSvg("2015"); });
    document.getElementById("upload-about-img").addEventListener("change", async function (e) {
      if (!e.target.files[0]) return;
      try {
        showToast("جاري ضغط ورفع صورة الشركة...");
        const url = await uploadMediaChunked(e.target.files[0]);
        document.getElementById("ab-image").value = url;
        document.getElementById("ab-image-preview").src = url;
        await saveMetaOnly(true);
        showToast("تم تغيير وحفظ صورة الشركة بنجاح ✓");
      } catch (err) { showToast(err.message, true); }
      e.target.value = "";
    });

    // Services Accordion
    document.getElementById("add-service-btn").addEventListener("click", function () {
      if (!Array.isArray(metaData.services)) metaData.services = [];
      metaData.services.push({ id: "svc-" + Date.now(), num: String(metaData.services.length + 1).padStart(2, "0"), titleAr: "خدمة جديدة", titleEn: "", descAr: "", descEn: "" });
      openSvcIndex = metaData.services.length - 1;
      setSaveState("dirty"); refreshKpis(); renderServicesPane();
    });
    document.getElementById("services-editor-list").addEventListener("click", function (e) {
      const del = e.target.closest("[data-del-svc]");
      if (del) { e.stopPropagation(); metaData.services.splice(parseInt(del.getAttribute("data-del-svc"), 10), 1); setSaveState("dirty"); refreshKpis(); renderServicesPane(); return; }
      const hd = e.target.closest("[data-toggle-svc]");
      if (hd) { const idx = parseInt(hd.getAttribute("data-toggle-svc"), 10); openSvcIndex = openSvcIndex === idx ? -1 : idx; renderServicesPane(); }
    });
    document.getElementById("services-editor-list").addEventListener("input", function (e) {
      const si = parseInt(e.target.getAttribute("data-sidx"), 10);
      const sf = e.target.getAttribute("data-sfield");
      if (!isNaN(si) && sf && metaData.services[si]) {
        metaData.services[si][sf] = e.target.value;
        if (sf === "titleAr") { const lbl = document.getElementById("svc-head-lbl-" + si); if (lbl) lbl.textContent = e.target.value || "خدمة"; }
      }
    });

    // Projects Gallery & Editor
    document.getElementById("proj-admin-search").addEventListener("input", function (e) {
      projSearchQuery = e.target.value.trim();
      clearTimeout(searchTimer); searchTimer = setTimeout(function () { fetchProjectsPage(1); }, 220);
    });
    document.getElementById("proj-cat-pills").addEventListener("click", function (e) {
      if (e.target.closest("[data-open-cats-mgr]")) {
        const cm = document.getElementById("proj-cats-manager");
        cm.classList.toggle("hidden");
        renderProjectCatPills();
        if (!cm.classList.contains("hidden")) {
          const inp = document.getElementById("new-cat-ar");
          if (inp) inp.focus();
        }
        return;
      }
      const pill = e.target.closest("[data-pcat-pill]"); if (!pill) return;
      projCatFilter = pill.getAttribute("data-pcat-pill");
      fetchProjectsPage(1);
    });
    // Simplified Dynamic Project Categories Manager (auto-save!)
    const catsMgr = document.getElementById("proj-cats-manager");
    let catRenameTimer = null;
    async function addProjectCategoryFromManager() {
      const inp = document.getElementById("new-cat-ar");
      const ar = inp ? (inp.value || "").trim() : "";
      if (!ar) { showToast("اكتب اسم التصنيف أولاً", true); return; }
      ensureProjectCategories();
      if (metaData.projectCategories.some(function (c) { return c.labelAr === ar; })) {
        showToast("هذا التصنيف موجود بالفعل", true);
        return;
      }
      metaData.projectCategories.push({ id: "cat-" + Date.now(), labelAr: ar, labelEn: ar });
      renderProjectCatPills();
      await saveMetaOnly(true);
      showToast("تمت إضافة التصنيف: " + ar + " ✓");
    }
    catsMgr.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && e.target.id === "new-cat-ar") {
        e.preventDefault();
        addProjectCategoryFromManager();
      }
    });
    catsMgr.addEventListener("input", function (e) {
      const idx = parseInt(e.target.getAttribute("data-cat-idx"), 10);
      if (!isNaN(idx) && metaData.projectCategories && metaData.projectCategories[idx] && metaData.projectCategories[idx].id !== "all") {
        const val = e.target.value;
        metaData.projectCategories[idx].labelAr = val;
        metaData.projectCategories[idx].labelEn = val;
        const pillBtn = document.querySelector('#proj-cat-pills [data-pcat-pill="' + metaData.projectCategories[idx].id + '"]');
        if (pillBtn) pillBtn.textContent = val || "تصنيف";
        clearTimeout(catRenameTimer);
        catRenameTimer = setTimeout(function () { saveMetaOnly(true); }, 550);
      }
    });
    catsMgr.addEventListener("click", async function (e) {
      if (e.target.closest("#close-cats-mgr-btn")) {
        catsMgr.classList.add("hidden");
        renderProjectCatPills();
        return;
      }
      if (e.target.closest("#add-proj-cat-btn")) {
        await addProjectCategoryFromManager();
        return;
      }
      const del = e.target.closest("[data-cat-del]");
      if (del && confirm("حذف هذا التصنيف؟")) {
        const idx = parseInt(del.getAttribute("data-cat-del"), 10);
        const removed = metaData.projectCategories[idx];
        if (removed && removed.id !== "all") {
          metaData.projectCategories.splice(idx, 1);
          if (projCatFilter === removed.id) projCatFilter = "all";
          renderProjectCatPills();
          await saveMetaOnly(true);
          fetchProjectsPage(1);
          showToast("تم حذف التصنيف ✓");
        }
      }
    });
    document.getElementById("proj-prev-page").addEventListener("click", function () { if (projPage > 1) fetchProjectsPage(projPage - 1); });
    document.getElementById("proj-next-page").addEventListener("click", function () { if (projPage < projTotalPages) fetchProjectsPage(projPage + 1); });
    document.getElementById("add-project-btn").addEventListener("click", function () {
      showProjectEditorView({
        id: "proj-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        completed: true, pinned: false, titleAr: "", rawTitleEn: "", locationAr: "", rawLocationEn: "",
        category: projCatFilter !== "all" ? projCatFilter : "residential", sectorAr: "", rawSectorEn: "",
        divisionsAr: "", rawDivisionsEn: "", descAr: "", rawDescEn: "", video: "", videoDuration: 0, startDate: "", endDate: "", images: []
      });
      setSaveState("dirty");
    });
    document.getElementById("top-save-proj-btn").addEventListener("click", async function () {
      if (await saveActiveProjectOnly(false)) showProjectsGallery();
    });
    document.getElementById("back-to-projects-btn").addEventListener("click", async function () {
      if (isDirty && activeProject && confirm("حفظ المشروع قبل الرجوع؟")) {
        if (!(await saveActiveProjectOnly(false))) return;
      } else { setSaveState("saved"); }
      activeProject = null; showProjectsGallery();
    });
    document.getElementById("projects-cards-grid").addEventListener("click", async function (e) {
      if (e.target.closest("[data-reset-proj-filter]")) {
        projCatFilter = "all";
        projSearchQuery = "";
        document.getElementById("proj-admin-search").value = "";
        await fetchProjectsPage(1);
        return;
      }
      if (e.target.closest("[data-empty-add-proj]")) {
        document.getElementById("add-project-btn").click();
        return;
      }
      const mf = e.target.closest("[data-move-proj-first]");
      if (mf) {
        const id = mf.getAttribute("data-move-proj-first");
        const idx = projItems.findIndex(function (x) { return x.id === id; });
        if (idx > 0) {
          projItems.unshift(projItems.splice(idx, 1)[0]);
          await persistProjectsOrder();
        }
        return;
      }
      const mv = e.target.closest("[data-move-proj]");
      if (mv) {
        const id = mv.getAttribute("data-move-proj-id");
        const dir = parseInt(mv.getAttribute("data-move-proj"), 10);
        const idx = projItems.findIndex(function (x) { return x.id === id; });
        const nextIdx = idx + dir;
        if (idx >= 0 && nextIdx >= 0 && nextIdx < projItems.length) {
          const item = projItems.splice(idx, 1)[0];
          projItems.splice(nextIdx, 0, item);
          await persistProjectsOrder();
        }
        return;
      }
      const op = e.target.closest("[data-open-proj]");
      if (op) {
        const found = projItems.find(function (x) { return x.id === op.getAttribute("data-open-proj"); });
        if (found) showProjectEditorView(JSON.parse(JSON.stringify(found)));
        return;
      }
      const pin = e.target.closest("[data-quick-pin]");
      if (pin) {
        const pid = pin.getAttribute("data-quick-pin");
        const p = projItems.find(function (x) { return x.id === pid; });
        if (p) {
          if (serverOnline) {
            await fetch(apiUrl("/api/projects"), { method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify(Object.assign({}, p, { pinned: !p.pinned })) });
          } else {
            const lp = allLocalProjects.find(function (x) { return x.id === pid; });
            if (lp) lp.pinned = !lp.pinned;
            metaData.projects = allLocalProjects;
            localStorage.setItem("elbatoul_cms_local", JSON.stringify(metaData));
          }
          await fetchProjectsPage(projPage); broadcastLiveUpdate(); showToast(!p.pinned ? "تم التثبيت ★" : "تم إلغاء التثبيت");
        }
        return;
      }
      const del = e.target.closest("[data-quick-del-proj]");
      if (del && confirm("حذف هذا المشروع نهائياً؟")) {
        const id = del.getAttribute("data-quick-del-proj");
        if (serverOnline) {
          const out = await (await fetch(apiUrl("/api/projects/delete"), { method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ id: id }) })).json();
          if (out && out.ok) { dbTotalProjects = Number(out.totalProjects || 0); dbCompletedProjects = Number(out.completedProjects || 0); }
        } else {
          allLocalProjects = allLocalProjects.filter(function (x) { return x.id !== id; });
          metaData.projects = allLocalProjects;
          localStorage.setItem("elbatoul_cms_local", JSON.stringify(metaData));
        }
        await fetchProjectsPage(projPage); broadcastLiveUpdate(); showToast("تم حذف المشروع ✓");
      }
    });
    // Projects Gallery Drag & Drop Reorder
    const pGrid = document.getElementById("projects-cards-grid");
    pGrid.addEventListener("dragstart", function (e) {
      const card = e.target.closest("[data-drag-proj-id]");
      if (!card) return;
      dragProjId = card.getAttribute("data-drag-proj-id");
      card.classList.add("is-dragging");
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragProjId); }
    });
    pGrid.addEventListener("dragover", function (e) {
      const card = e.target.closest("[data-drag-proj-id]");
      if (!card || !dragProjId) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      pGrid.querySelectorAll(".is-drop-target").forEach(function (x) { x.classList.remove("is-drop-target"); });
      card.classList.add("is-drop-target");
    });
    pGrid.addEventListener("dragleave", function (e) {
      const card = e.target.closest("[data-drag-proj-id]");
      if (card && !card.contains(e.relatedTarget)) card.classList.remove("is-drop-target");
    });
    pGrid.addEventListener("drop", async function (e) {
      const card = e.target.closest("[data-drag-proj-id]");
      if (!card || !dragProjId) return;
      e.preventDefault();
      const targetId = card.getAttribute("data-drag-proj-id");
      const fromId = dragProjId;
      dragProjId = null;
      pGrid.querySelectorAll(".is-dragging, .is-drop-target").forEach(function (x) { x.classList.remove("is-dragging", "is-drop-target"); });
      if (fromId === targetId) return;
      const fromIdx = projItems.findIndex(function (x) { return x.id === fromId; });
      const toIdx = projItems.findIndex(function (x) { return x.id === targetId; });
      if (fromIdx >= 0 && toIdx >= 0) {
        const moved = projItems.splice(fromIdx, 1)[0];
        projItems.splice(toIdx, 0, moved);
        await persistProjectsOrder();
      }
    });
    pGrid.addEventListener("dragend", function () {
      dragProjId = null;
      pGrid.querySelectorAll(".is-dragging, .is-drop-target").forEach(function (x) { x.classList.remove("is-dragging", "is-drop-target"); });
    });

    const pe = document.getElementById("project-editor");
    // Project 4-Photo Strip Drag & Drop Reorder
    pe.addEventListener("dragstart", function (e) {
      const slot = e.target.closest("[data-drag-pimg]");
      if (!slot || !activeProject) return;
      dragPimgIdx = parseInt(slot.getAttribute("data-drag-pimg"), 10);
      slot.classList.add("is-dragging");
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(dragPimgIdx)); }
    });
    pe.addEventListener("dragover", function (e) {
      const slot = e.target.closest("[data-drag-pimg]");
      if (!slot || dragPimgIdx === null) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      pe.querySelectorAll(".is-drop-target").forEach(function (x) { x.classList.remove("is-drop-target"); });
      slot.classList.add("is-drop-target");
    });
    pe.addEventListener("drop", function (e) {
      const slot = e.target.closest("[data-drag-pimg]");
      if (!slot || dragPimgIdx === null || !activeProject) return;
      e.preventDefault();
      const targetIdx = parseInt(slot.getAttribute("data-drag-pimg"), 10);
      const fromIdx = dragPimgIdx;
      dragPimgIdx = null;
      if (!isNaN(fromIdx) && !isNaN(targetIdx) && fromIdx !== targetIdx && activeProject.images[fromIdx]) {
        const moved = activeProject.images.splice(fromIdx, 1)[0];
        activeProject.images.splice(targetIdx, 0, moved);
        setSaveState("dirty");
        renderProjectEditor();
        showToast(targetIdx === 0 ? "تم وضع الصورة في الأول كغلاف رئيسي ✓" : "تم تحديث ترتيب صور المشروع ✓");
      }
    });
    pe.addEventListener("dragend", function () {
      dragPimgIdx = null;
      pe.querySelectorAll(".is-dragging, .is-drop-target").forEach(function (x) { x.classList.remove("is-dragging", "is-drop-target"); });
    });
    pe.addEventListener("input", function (e) {
      if (!activeProject) return;
      const pf = e.target.getAttribute("data-pfield");
      if (pf) {
        activeProject[pf] = e.target.value; setSaveState("dirty");
        if (pf === "titleAr") document.getElementById("ebb-proj-title").textContent = e.target.value ? ("تعديل: " + e.target.value) : "مشروع جديد";
      }
    });
    pe.addEventListener("click", async function (e) {
      if (!activeProject) return;
      const cp = e.target.closest("[data-edit-cat-pill]");
      if (cp) { activeProject.category = cp.getAttribute("data-edit-cat-pill"); setSaveState("dirty"); pe.querySelectorAll("[data-edit-cat-pill]").forEach(function (b) { b.classList.toggle("is-active", b === cp); }); return; }
      if (e.target.closest("#editor-quick-add-cat")) {
        const row = document.getElementById("editor-new-cat-row");
        if (row) { row.classList.toggle("hidden"); const i = document.getElementById("editor-new-cat-ar"); if (i && !row.classList.contains("hidden")) i.focus(); }
        return;
      }
      if (e.target.closest("#editor-save-new-cat-btn")) {
        const ar = (document.getElementById("editor-new-cat-ar").value || "").trim();
        const en = (document.getElementById("editor-new-cat-en").value || "").trim();
        if (!ar) { showToast("اكتب اسم التصنيف أولاً", true); return; }
        ensureProjectCategories();
        const newId = "cat-" + Date.now();
        metaData.projectCategories.push({ id: newId, labelAr: ar, labelEn: en || ar });
        activeProject.category = newId;
        await saveMetaOnly(true);
        renderProjectCatPills();
        renderProjectEditor();
        showToast("تمت إضافة التصنيف واختياره للمشروع ✓");
        return;
      }
      if (e.target.closest("#save-single-proj-btn")) { if (await saveActiveProjectOnly(false)) showProjectsGallery(); return; }
      if (e.target.closest("#del-proj-btn") && confirm("حذف هذا المشروع نهائياً؟")) {
        if (serverOnline) {
          const out = await (await fetch(apiUrl("/api/projects/delete"), { method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ id: activeProject.id }) })).json();
          if (out && out.ok) { dbTotalProjects = Number(out.totalProjects || 0); dbCompletedProjects = Number(out.completedProjects || 0); }
        } else {
          allLocalProjects = allLocalProjects.filter(function (x) { return x.id !== activeProject.id; });
          metaData.projects = allLocalProjects;
          localStorage.setItem("elbatoul_cms_local", JSON.stringify(metaData));
        }
        activeProject = null; setSaveState("saved"); await fetchProjectsPage(1); broadcastLiveUpdate(); showProjectsGallery(); showToast("تم حذف المشروع ✓"); return;
      }
      const mk = e.target.closest("[data-make-cover]");
      if (mk) { const i = parseInt(mk.getAttribute("data-make-cover"), 10); activeProject.images.unshift(activeProject.images.splice(i, 1)[0]); setSaveState("dirty"); renderProjectEditor(); return; }
      const di = e.target.closest("[data-del-pimg]");
      if (di) { activeProject.images.splice(parseInt(di.getAttribute("data-del-pimg"), 10), 1); setSaveState("dirty"); renderProjectEditor(); return; }
      if (e.target.closest("#add-proj-img-url-btn")) {
        const v = document.getElementById("proj-img-url-input").value.trim();
        if (v && activeProject.images.length < MAX_PHOTOS_PER_PROJECT) { activeProject.images.push(v); setSaveState("dirty"); renderProjectEditor(); }
        return;
      }
      if (e.target.closest("#clear-proj-video-btn")) { activeProject.video = ""; activeProject.videoDuration = 0; setSaveState("dirty"); renderProjectEditor(); }
    });
    pe.addEventListener("change", async function (e) {
      if (!activeProject) return;
      if (e.target.id === "proj-completed-chk") { activeProject.completed = e.target.checked; setSaveState("dirty"); renderProjectEditor(); return; }
      if (e.target.id === "proj-pinned-chk") { activeProject.pinned = e.target.checked; setSaveState("dirty"); renderProjectEditor(); return; }
      if (e.target.classList.contains("slot-upload-input") && e.target.files.length) {
        const files = Array.from(e.target.files).slice(0, MAX_PHOTOS_PER_PROJECT - activeProject.images.length);
        try {
          for (let i = 0; i < files.length; i++) { showToast("جاري ضغط ورفع الصورة (" + (i + 1) + "/" + files.length + ")..."); activeProject.images.push(await uploadMediaChunked(files[i])); }
          setSaveState("dirty"); renderProjectEditor(); showToast("تم رفع الصور (" + activeProject.images.length + "/4) ✓");
        } catch (err) { showToast(err.message, true); }
        return;
      }
      if (e.target.id === "upload-proj-video" && e.target.files[0]) {
        const f = e.target.files[0];
        const badge = document.getElementById("vid-duration-badge");
        const box = document.getElementById("vid-progress-box");
        try {
          showToast("جاري فحص مدة الفيديو...");
          const dur = await getVideoDurationSeconds(f);
          if (dur > MAX_VIDEO_SECONDS) {
            badge.className = "vid-rule-badge is-err"; badge.textContent = "مرفوض: " + dur + " ثانية (الحد الأقصى 50ث)";
            e.target.value = ""; showToast("مدة الفيديو تتجاوز 50 ثانية", true); return;
          }
          box.classList.remove("hidden");
          const url = await uploadMediaChunked(f, function (pct) {
            document.getElementById("vid-progress-fill").style.width = pct + "%";
            document.getElementById("vid-progress-pct").textContent = pct + "%";
          });
          activeProject.video = url; activeProject.videoDuration = dur;
          setSaveState("dirty"); renderProjectEditor(); showToast("تم رفع الفيديو (" + dur + "ث) ✓");
        } catch (err) { box.classList.add("hidden"); showToast(err.message, true); }
      }
    });

    // Divisions Gallery, Quick Strip & Drag-Drop Bulk-Upload Works (AUTO-SAVE!)
    let workCaptionTimer = null;
    async function uploadDivisionWorkFiles(rawFiles) {
      const d = metaData.divisions[selectedDivIndex]; if (!d) return;
      const files = Array.from(rawFiles || []).filter(function (f) { return f && f.type && f.type.startsWith("image/"); });
      if (!files.length) return;
      if (!Array.isArray(d.works)) d.works = [];
      try {
        for (let i = 0; i < files.length; i++) {
          showToast("جاري ضغط ورفع صورة الشغل (" + (i + 1) + "/" + files.length + ")...");
          const url = await uploadMediaChunked(files[i]);
          d.works.unshift({ id: "w-" + Date.now() + "-" + i, titleAr: "", titleEn: "", locAr: "", locEn: "", specAr: "", specEn: "", image: url });
        }
        renderDivisionEditor(); await saveMetaOnly(true); showToast("تم رفع وحفظ " + files.length + " صور شغل في القسم ✓");
      } catch (err) { showToast(err.message, true); }
    }

    document.getElementById("div-admin-search").addEventListener("input", function (e) { divSearchQuery = e.target.value; renderDivisionsGallery(); });
    document.getElementById("add-division-btn").addEventListener("click", function () {
      if (!Array.isArray(metaData.divisions)) metaData.divisions = [];
      const n = String(metaData.divisions.length + 1).padStart(2, "0");
      metaData.divisions.push({ id: "div-" + Date.now(), num: n, tagAr: "قسم متخصص", tagEn: "", titleAr: "قسم جديد " + n, titleEn: "", summaryAr: "", summaryEn: "", cover: "", works: [] });
      setSaveState("dirty"); renderDivisionsGallery(); showDivisionEditorView(metaData.divisions.length - 1);
    });
    document.getElementById("divisions-cards-grid").addEventListener("click", function (e) {
      const op = e.target.closest("[data-open-div]");
      if (op) showDivisionEditorView(parseInt(op.getAttribute("data-open-div"), 10) || 0);
    });
    document.getElementById("div-quick-pills").addEventListener("click", function (e) {
      const qp = e.target.closest("[data-qdiv-idx]");
      if (qp) showDivisionEditorView(parseInt(qp.getAttribute("data-qdiv-idx"), 10) || 0);
    });
    document.getElementById("back-to-divisions-btn").addEventListener("click", function () { renderDivisionsGallery(); showDivisionsGallery(); });
    document.getElementById("quick-div-select").addEventListener("change", function (e) { showDivisionEditorView(parseInt(e.target.value, 10) || 0); });
    document.getElementById("save-div-now-btn").addEventListener("click", async function () { await saveMetaOnly(false); renderDivisionsGallery(); renderDivisionEditor(); });

    const de = document.getElementById("division-editor");
    de.addEventListener("input", function (e) {
      const d = metaData.divisions[selectedDivIndex]; if (!d) return;
      const df = e.target.getAttribute("data-dfield");
      if (df) { d[df] = e.target.value; setSaveState("dirty"); return; }
      const wf = e.target.getAttribute("data-wfield");
      if (wf && d.works) {
        const wi = parseInt(e.target.getAttribute("data-widx"), 10);
        if (d.works[wi]) {
          d.works[wi][wf] = e.target.value;
          clearTimeout(workCaptionTimer);
          workCaptionTimer = setTimeout(function () { saveMetaOnly(true); }, 600);
        }
      }
    });
    de.addEventListener("click", async function (e) {
      const d = metaData.divisions[selectedDivIndex]; if (!d) return;
      if (e.target.closest("#del-div-btn") && confirm("حذف هذا القسم؟")) {
        metaData.divisions.splice(selectedDivIndex, 1); await saveMetaOnly(true); renderDivisionsGallery(); showDivisionsGallery(); showToast("تم حذف القسم ✓"); return;
      }
      const dw = e.target.closest("[data-del-work]");
      if (dw && d.works && confirm("حذف هذه الصورة من القسم؟")) {
        d.works.splice(parseInt(dw.getAttribute("data-del-work"), 10), 1);
        renderDivisionEditor(); await saveMetaOnly(true); showToast("تم الحذف والحفظ ✓");
      }
    });
    de.addEventListener("dragover", function (e) {
      const dz = e.target.closest("#div-works-dropzone, #div-cover-dropzone");
      if (!dz || !e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
      e.preventDefault();
      dz.classList.add("is-file-dragover");
    });
    de.addEventListener("dragleave", function (e) {
      const dz = e.target.closest("#div-works-dropzone, #div-cover-dropzone");
      if (dz && !dz.contains(e.relatedTarget)) dz.classList.remove("is-file-dragover");
    });
    de.addEventListener("drop", async function (e) {
      const dz = e.target.closest("#div-works-dropzone, #div-cover-dropzone");
      if (!dz || !e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      e.preventDefault();
      dz.classList.remove("is-file-dragover");
      const d = metaData.divisions[selectedDivIndex]; if (!d) return;
      if (dz.id === "div-cover-dropzone") {
        const f = Array.from(e.dataTransfer.files).find(function (x) { return x.type && x.type.startsWith("image/"); });
        if (!f) return;
        try { showToast("جاري رفع الصورة الخارجية..."); d.cover = await uploadMediaChunked(f); renderDivisionEditor(); await saveMetaOnly(true); showToast("تم تغيير وحفظ الصورة الخارجية ✓"); } catch (err) { showToast(err.message, true); }
      } else {
        await uploadDivisionWorkFiles(e.dataTransfer.files);
      }
    });
    de.addEventListener("change", async function (e) {
      const d = metaData.divisions[selectedDivIndex]; if (!d) return;
      if (e.target.id === "upload-div-cover" && e.target.files[0]) {
        try { showToast("جاري رفع الصورة الخارجية..."); d.cover = await uploadMediaChunked(e.target.files[0]); renderDivisionEditor(); await saveMetaOnly(true); showToast("تم تغيير وحفظ الصورة الخارجية ✓"); } catch (err) { showToast(err.message, true); }
        return;
      }
      if (e.target.id === "bulk-upload-works-input" && e.target.files.length) {
        await uploadDivisionWorkFiles(e.target.files);
        e.target.value = "";
        return;
      }
      const wa = e.target.getAttribute("data-upload-work");
      if (wa !== null && e.target.files[0] && d.works) {
        const wi = parseInt(wa, 10);
        try { showToast("جاري رفع الصورة..."); const url = await uploadMediaChunked(e.target.files[0]); if (d.works[wi]) d.works[wi].image = url; renderDivisionEditor(); await saveMetaOnly(true); showToast("تم التغيير والحفظ ✓"); } catch (err) { showToast(err.message, true); }
      }
    });

    // Inbox Events (4-Stage Sales CRM + Internal Notes + CSV Export)
    document.getElementById("inbox-search").addEventListener("input", function (e) { leadsSearchQuery = e.target.value; renderInboxPane(); });
    document.getElementById("leads-filter-bar").addEventListener("click", function (e) {
      const b = e.target.closest("[data-lfilter]"); if (!b) return;
      leadsFilter = b.getAttribute("data-lfilter");
      document.querySelectorAll("#leads-filter-bar .cat-pill").forEach(function (x) { x.classList.toggle("is-active", x === b); });
      renderInboxPane();
    });
    document.getElementById("refresh-leads-btn").addEventListener("click", function () { loadLeadsInbox(false); });
    document.getElementById("export-leads-csv-btn").addEventListener("click", exportLeadsToCsv);
    const leadsBox = document.getElementById("leads-list-container");
    leadsBox.addEventListener("change", async function (e) {
      const sel = e.target.closest("[data-lead-status-sel]");
      if (!sel) return;
      const id = Number(sel.getAttribute("data-lead-status-sel"));
      const nextStatus = sel.value;
      const res = await fetch(apiUrl("/api/leads/status"), {
        method: "POST", headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ id: id, status: nextStatus })
      });
      if (res.ok) { await loadLeadsInbox(true); showToast("تم تحديث حالة الطلب ✓"); }
    });
    leadsBox.addEventListener("keydown", async function (e) {
      const inp = e.target.closest("[data-lead-note-input]");
      if (!inp || e.key !== "Enter") return;
      e.preventDefault();
      const id = Number(inp.getAttribute("data-lead-note-input"));
      const res = await fetch(apiUrl("/api/leads/status"), {
        method: "POST", headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ id: id, adminNote: inp.value.trim() })
      });
      if (res.ok) { await loadLeadsInbox(true); showToast("تم حفظ ملاحظة المتابعة ✓"); }
    });
    leadsBox.addEventListener("click", async function (e) {
      const ns = e.target.closest("[data-lead-note-save]");
      if (ns) {
        const id = Number(ns.getAttribute("data-lead-note-save"));
        const inp = leadsBox.querySelector('[data-lead-note-input="' + id + '"]');
        const res = await fetch(apiUrl("/api/leads/status"), {
          method: "POST", headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ id: id, adminNote: inp ? inp.value.trim() : "" })
        });
        if (res.ok) { await loadLeadsInbox(true); showToast("تم حفظ ملاحظة المتابعة ✓"); }
        return;
      }
      const db = e.target.closest("[data-lead-del]");
      if (db && confirm("حذف هذه الرسالة؟")) {
        await fetch(apiUrl("/api/leads/status"), { method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ id: Number(db.getAttribute("data-lead-del")), action: "delete" }) });
        await loadLeadsInbox(true); showToast("تم الحذف ✓");
      }
    });

    // System Panel (Storage Meter, Orphan Cleanup, Backup Download & Activity Log)
    document.getElementById("refresh-system-btn").addEventListener("click", function () { loadSystemPanel(false); });
    document.getElementById("clean-orphans-btn").addEventListener("click", async function () {
      if (!confirm("تنظيف وحذف الملفات غير المرتبطة بأي مشروع أو قسم من الاستضافة؟")) return;
      try {
        const res = await fetch(apiUrl("/api/system"), {
          method: "POST", headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ action: "clean_orphans", force: true })
        });
        const out = await res.json();
        if (!res.ok || !out.ok) throw new Error((out && out.error) || "تعذر التنظيف");
        showToast("تم تنظيف " + (out.deletedCount || 0) + " ملف (" + formatBytes(out.freedBytes || 0) + ") ✓");
        loadSystemPanel(true);
      } catch (err) { showToast(err.message, true); }
    });
    document.getElementById("download-db-backup-btn").addEventListener("click", async function () {
      try {
        showToast("جاري تجهيز النسخة الاحتياطية...");
        const res = await fetch(apiUrl("/api/backup"), { headers: authHeaders(), cache: "no-store" });
        if (!res.ok) throw new Error("تعذر تحميل النسخة الاحتياطية");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "elbatoul-backup-" + new Date().toISOString().slice(0, 10) + ".sqlite";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        showToast("تم تحميل النسخة الاحتياطية بنجاح ✓");
        loadSystemPanel(true);
      } catch (err) { showToast(err.message, true); }
    });

    // Unsaved Changes Guard
    window.addEventListener("beforeunload", function (e) {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    });

    // Admin Only Events
    document.getElementById("save-my-admin-btn").addEventListener("click", async function () {
      const cur = document.getElementById("cur-admin-pw").value;
      const nw = document.getElementById("new-admin-pw").value.trim();
      const cf = document.getElementById("confirm-admin-pw").value.trim();
      if (!cur) { showToast("أدخل كلمة المرور الحالية", true); return; }
      if (nw && nw !== cf) { showToast("كلمتا المرور غير متطابقتين", true); return; }
      try {
        const res = await fetch(apiUrl("/api/password"), {
          method: "POST", headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ displayName: document.getElementById("my-admin-display").value.trim(), username: document.getElementById("my-admin-username").value.trim(), currentPassword: cur, newPassword: nw })
        });
        const out = await res.json();
        if (!res.ok || !out.ok) throw new Error(out.error || "فشل التحديث");
        currentUser = out.user;
        document.getElementById("cur-admin-pw").value = ""; document.getElementById("new-admin-pw").value = ""; document.getElementById("confirm-admin-pw").value = "";
        applyUserRoleUI(); await loadAdminsList(); showToast("تم تحديث بيانات حسابك ✓");
      } catch (err) { showToast(err.message, true); }
    });

    document.getElementById("create-admin-btn").addEventListener("click", async function () {
      try {
        const res = await fetch(apiUrl("/api/admins"), {
          method: "POST", headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            action: "create",
            displayName: document.getElementById("add-adm-display").value.trim(),
            username: document.getElementById("add-adm-user").value.trim(),
            password: document.getElementById("add-adm-pw").value,
            role: document.getElementById("add-adm-role").value
          })
        });
        const out = await res.json();
        if (!res.ok || !out.ok) throw new Error(out.error || "تعذر إضافة الحساب");
        document.getElementById("add-adm-display").value = ""; document.getElementById("add-adm-user").value = ""; document.getElementById("add-adm-pw").value = "";
        await loadAdminsList(); showToast("تمت إضافة الحساب ✓");
      } catch (err) { showToast(err.message, true); }
    });

    document.getElementById("admins-list-box").addEventListener("click", async function (e) {
      const del = e.target.closest("[data-del-admin]");
      if (!del || !confirm("حذف هذا الحساب نهائياً؟")) return;
      try {
        const res = await fetch(apiUrl("/api/admins"), { method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ action: "delete", id: del.getAttribute("data-del-admin") }) });
        const out = await res.json();
        if (!res.ok || !out.ok) throw new Error(out.error || "تعذر الحذف");
        await loadAdminsList(); showToast("تم حذف الحساب ✓");
      } catch (err) { showToast(err.message, true); }
    });

    if ("BroadcastChannel" in window) {
      const bc = new BroadcastChannel("elbatoul_live_sync");
      bc.onmessage = function (ev) {
        if (ev.data && ev.data.type === "NEW_LEAD" && serverOnline && authToken) { loadLeadsInbox(true); showToast("رسالة جديدة في Inbox!"); }
      };
    }
  }

  bindEvents();
  checkServerAndLoad();
})();
