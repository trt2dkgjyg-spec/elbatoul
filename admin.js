/* ==========================================================================
   EL-BATOUL ENTERPRISE ARCHITECTURAL CMS CONTROLLER (v5 — 500+ PROJECTS)
   - Connects to SQLite/PHP endpoints: /api/bootstrap, /api/meta, /api/projects,
     /api/projects/delete, /api/upload-chunk, /api/leads, /api/leads/status
   - Paginated Searchable Projects Rail (12/page — smooth for 500–5,000+ projects)
   - Strict 4-Slot Photo Storyboard with Automatic Client-Side WebP Compression
   - 1-Video Studio Uploader with Strict <= 50s Duration Validation & 2MB Chunked Progress Bar
   - Customer Quote & Survey Leads Inbox with 1-Click WhatsApp Reply
   ========================================================================== */
(function () {
  "use strict";

  const CHUNK_SIZE = 2 * 1024 * 1024; // 2MB chunks — 100% safe for Hostinger shared PHP limits
  const MAX_PHOTOS_PER_PROJECT = 4;
  const MAX_VIDEO_SECONDS = 50.5;
  const ADMIN_PAGE_LIMIT = 12;

  let metaData = JSON.parse(JSON.stringify(window.ELBATOUL_DATA || {}));
  let serverOnline = false;
  let authToken = localStorage.getItem("elbatoul_admin_token") || "";

  // Paginated Projects State
  let projItems = [];
  let activeProject = null;
  let projPage = 1;
  let projTotalPages = 1;
  let projTotalMatching = 0;
  let projSearchQuery = "";
  let projCatFilter = "all";
  let searchTimer = null;

  // Global DB Counters
  let dbTotalProjects = 0;
  let dbCompletedProjects = 0;

  // Leads State
  let leadsList = [];
  let leadsFilter = "all";
  let unreadLeadsCount = 0;

  // Divisions & Services Selection
  let selectedDivIndex = 0;
  let openSvcIndex = 0;

  // Dirty flags
  let metaDirty = false;
  let projectDirty = false;

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function makeThumbSvg(code) {
    const c = esc(code || "01");
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">' +
      '<rect width="200" height="200" fill="#0C1B33"/>' +
      '<text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#F0BC5E" font-family="sans-serif" font-weight="800" font-size="44">' + c + "</text>" +
      "</svg>";
    return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
  }

  function updateUnsavedBar() {
    const bar = document.getElementById("unsaved-bar");
    if (metaDirty || projectDirty) bar.classList.remove("hidden");
    else bar.classList.add("hidden");
  }

  function markMetaDirty() {
    metaDirty = true;
    updateUnsavedBar();
  }

  function markProjectDirty() {
    projectDirty = true;
    updateUnsavedBar();
  }

  function clearAllDirty() {
    metaDirty = false;
    projectDirty = false;
    updateUnsavedBar();
  }

  function showToast(msg, isError) {
    const toast = document.getElementById("save-toast");
    toast.textContent = msg;
    toast.classList.toggle("is-err", Boolean(isError));
    toast.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () {
      toast.classList.add("hidden");
    }, 3800);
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

  /* ================= CLIENT-SIDE WEBP IMAGE COMPRESSION ================= */
  async function compressImageToWebP(file) {
    if (!file || !file.type.startsWith("image/") || /svg|gif/i.test(file.type)) {
      return file;
    }
    return new Promise(function (resolve) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        const MAX_DIM = 1600;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(file);
          return;
        }
        if (w > MAX_DIM || h > MAX_DIM) {
          if (w >= h) {
            h = Math.round((h * MAX_DIM) / w);
            w = MAX_DIM;
          } else {
            w = Math.round((w * MAX_DIM) / h);
            h = MAX_DIM;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          function (blob) {
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
            const webpFile = new File([blob], baseName + ".webp", { type: "image/webp" });
            resolve(webpFile);
          },
          "image/webp",
          0.85
        );
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    });
  }

  /* ================= VIDEO DURATION INSPECTOR (STRICT <= 50s) ================= */
  function getVideoDurationSeconds(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const v = document.createElement("video");
      v.preload = "metadata";
      v.muted = true;
      const cleanup = function () {
        URL.revokeObjectURL(url);
        v.removeAttribute("src");
        v.load();
      };
      const timer = setTimeout(function () {
        cleanup();
        reject(new Error("تعذر قراءة بيانات الفيديو، تأكد من أن الملف بصيغة MP4 أو WebM سليمة"));
      }, 12000);

      v.onloadedmetadata = function () {
        clearTimeout(timer);
        const dur = Number(v.duration);
        cleanup();
        if (!isFinite(dur) || dur <= 0) {
          reject(new Error("تعذر تحديد مدة الفيديو"));
          return;
        }
        resolve(Math.round(dur * 10) / 10);
      };
      v.onerror = function () {
        clearTimeout(timer);
        cleanup();
        reject(new Error("ملف الفيديو غير مدعوم أو تالف"));
      };
      v.src = url;
    });
  }

  /* ================= 2MB CHUNKED MEDIA UPLOADER (HOSTINGER READY) ================= */
  async function uploadMediaChunked(rawFile, onProgress) {
    const isImage = rawFile.type && rawFile.type.startsWith("image/");
    const file = isImage ? await compressImageToWebP(rawFile) : rawFile;

    if (!serverOnline) {
      if (isImage && file.size <= 2.5 * 1024 * 1024) {
        return new Promise(function (resolve, reject) {
          const reader = new FileReader();
          reader.onload = function () { resolve(reader.result); };
          reader.onerror = function () { reject(new Error("فشل قراءة الصورة")); };
          reader.readAsDataURL(file);
        });
      }
      throw new Error("لرفع الفيديو أو الصور شغّل السيرفر المحلي (start-server.bat) أولاً");
    }

    const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
    const uploadId = "up_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);
    let finalUrl = "";

    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_SIZE;
      const end = Math.min(file.size, start + CHUNK_SIZE);
      const slice = file.slice(start, end);

      const res = await fetch("/api/upload-chunk", {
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
        if (res.status === 401) document.getElementById("login-screen").classList.remove("hidden");
        throw new Error((out && out.error) || "فشل رفع الملف");
      }

      if (typeof onProgress === "function") {
        onProgress(Math.round(((i + 1) / totalChunks) * 100));
      }
      if (!out.partial && out.url) {
        finalUrl = out.url;
      }
    }

    if (!finalUrl) throw new Error("لم يكتمل استلام رابط الملف من السيرفر");
    return finalUrl;
  }

  /* ================= INITIALIZE & LOAD DATA FROM SERVER ================= */
  async function checkServerAndLoad() {
    const badge = document.getElementById("server-mode-badge");
    try {
      if (window.location.protocol.startsWith("http")) {
        const res = await fetch("/api/status", { headers: authHeaders(), cache: "no-store" });
        if (res.ok) {
          const st = await res.json();
          serverOnline = true;
          badge.textContent = "SQLite متصل";
          badge.style.color = "#6EE7B7";
          dbTotalProjects = Number(st.totalProjects || 0);
          dbCompletedProjects = Number(st.completedProjects || 0);
          unreadLeadsCount = Number(st.newLeads || 0);

          if (!st.authenticated) {
            document.getElementById("login-screen").classList.remove("hidden");
          } else {
            document.getElementById("login-screen").classList.add("hidden");
          }

          await loadBootstrapAndProjects(true);
          if (st.authenticated) await loadLeadsInbox(true);
          return;
        }
      }
    } catch (_) {}

    // Offline fallback
    serverOnline = false;
    badge.textContent = "وضع محلي";
    badge.style.color = "#FCD34D";
    document.getElementById("static-alert").classList.remove("hidden");
    try {
      const draft = localStorage.getItem("elbatoul_cms_local");
      if (draft) metaData = JSON.parse(draft);
    } catch (_) {}
    projItems = (metaData.projects || []).map(normalizeProjectObj);
    dbTotalProjects = projItems.length;
    dbCompletedProjects = projItems.filter(function (p) { return p.completed !== false; }).length;
    activeProject = projItems[0] || null;
    renderAdminAll();
  }

  function normalizeProjectObj(p) {
    if (!p) return null;
    const imgs = Array.isArray(p.images) ? p.images.filter(Boolean).slice(0, MAX_PHOTOS_PER_PROJECT) : [];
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
      images: imgs,
      video: p.video || "",
      videoDuration: Number(p.videoDuration || 0),
      completed: p.completed !== false,
      pinned: Boolean(p.pinned)
    };
  }

  async function loadBootstrapAndProjects(selectFirst) {
    const res = await fetch("/api/bootstrap?limit=" + ADMIN_PAGE_LIMIT, { cache: "no-store" });
    if (res.ok) {
      const out = await res.json();
      if (out && out.ok) {
        metaData = Object.assign({}, metaData, out.meta);
        dbTotalProjects = Number(out.stats.totalProjects || 0);
        dbCompletedProjects = Number(out.stats.completedProjects || 0);
      }
    }
    populateCategoryFilterDropdown();
    await fetchProjectsPage(projPage, selectFirst);
    populateAboutForm();
    populateContactForm();
    renderDivisionsPane();
    renderServicesPane();
    refreshKpis();
    clearAllDirty();
  }

  function populateCategoryFilterDropdown() {
    const sel = document.getElementById("proj-admin-cat");
    const cats = (metaData.projectCategories || []).filter(function (c) { return c.id !== "all"; });
    sel.innerHTML =
      '<option value="all">كل التصنيفات</option>' +
      cats.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (c.id === projCatFilter ? " selected" : "") + ">" + esc(c.labelAr) + "</option>";
      }).join("");
  }

  async function fetchProjectsPage(page, selectFirst) {
    projPage = Math.max(1, page || 1);
    if (!serverOnline) {
      projTotalMatching = projItems.length;
      projTotalPages = 1;
      renderProjectsRail();
      renderProjectEditor();
      return;
    }

    const qs =
      "?page=" + projPage +
      "&limit=" + ADMIN_PAGE_LIMIT +
      "&category=" + encodeURIComponent(projCatFilter) +
      "&q=" + encodeURIComponent(projSearchQuery);

    const res = await fetch("/api/projects" + qs, { cache: "no-store" });
    if (res.ok) {
      const out = await res.json();
      if (out && out.ok) {
        projItems = (out.items || []).map(normalizeProjectObj);
        projPage = out.page || 1;
        projTotalPages = out.totalPages || 1;
        projTotalMatching = out.total || 0;
        if (typeof out.completedTotal === "number") {
          dbCompletedProjects = out.completedTotal;
        }
        if (selectFirst || !activeProject) {
          activeProject = projItems[0] ? JSON.parse(JSON.stringify(projItems[0])) : null;
          projectDirty = false;
          updateUnsavedBar();
        } else if (activeProject) {
          const match = projItems.find(function (x) { return x.id === activeProject.id; });
          if (match && !projectDirty) {
            activeProject = JSON.parse(JSON.stringify(match));
          }
        }
      }
    }
    renderProjectsRail();
    renderProjectEditor();
    refreshKpis();
  }

  /* ================= LIVE KPI & CAPACITY BAR ================= */
  function refreshKpis() {
    const divisions = metaData.divisions || [];
    const services = metaData.services || [];

    const offsetEl = document.getElementById("b-prev-offset");
    const offset = offsetEl && offsetEl.value !== ""
      ? (parseInt(offsetEl.value, 10) || 0)
      : (Number(metaData.brand && metaData.brand.previousProjectsOffset) || 0);

    const totalExecuted = Math.max(0, offset) + dbCompletedProjects;

    const clientsEl = document.getElementById("b-clients");
    const clientsVal = (clientsEl && clientsEl.value !== "" ? clientsEl.value : (metaData.brand && metaData.brand.happyClientsCount) || "573")
      .toString()
      .replace(/[^\d]/g, "") || "0";

    const yearEl = document.getElementById("ab-foundedYear");
    const fYearStr = (yearEl && yearEl.value ? yearEl.value : (metaData.about && metaData.about.foundedYear) || "2015").trim();
    const fYearNum = parseInt(fYearStr.replace(/[^\d]/g, ""), 10) || 2015;
    const yearsExp = Math.max(1, new Date().getFullYear() - fYearNum);

    const totalWorks = divisions.reduce(function (sum, d) {
      return sum + (Array.isArray(d.works) ? d.works.length : 0);
    }, 0);

    document.getElementById("count-projects").textContent = String(dbTotalProjects);
    document.getElementById("count-divisions").textContent = String(divisions.length);
    document.getElementById("count-services").textContent = String(services.length);

    const leadsBadge = document.getElementById("count-leads");
    leadsBadge.textContent = String(unreadLeadsCount);
    leadsBadge.classList.toggle("hidden", unreadLeadsCount <= 0);

    document.getElementById("kpi-executed").textContent = "+" + totalExecuted;
    document.getElementById("kpi-executed-detail").textContent = dbCompletedProjects + " باللوحة + " + Math.max(0, offset) + " سابق";
    document.getElementById("kpi-clients").textContent = "+" + clientsVal;
    document.getElementById("kpi-divisions").textContent = String(divisions.length);
    document.getElementById("kpi-works-total").textContent = totalWorks + " نموذج عمل بالأقسام";
    document.getElementById("kpi-leads").textContent = String(unreadLeadsCount);
    document.getElementById("kpi-founded-sub").textContent = "تأسست " + fYearStr + " (+" + yearsExp + " سنة)";

    const bannerPreview = document.getElementById("b-auto-projects-preview");
    if (bannerPreview) bannerPreview.textContent = "+" + totalExecuted;

    // Sidebar 500-project capacity bar
    const capLbl = document.getElementById("sb-cap-label");
    const capFill = document.getElementById("sb-cap-fill");
    if (capLbl) capLbl.textContent = dbTotalProjects + " / 500+";
    if (capFill) capFill.style.width = Math.min(100, Math.max(3, Math.round((dbTotalProjects / 500) * 100))) + "%";
  }

  /* ================= SAVE METADATA & ACTIVE PROJECT ================= */
  async function saveActiveProjectOnly(silent) {
    if (!activeProject) return true;
    const titleAr = String(activeProject.titleAr || "").trim();
    if (!titleAr) {
      showToast("يرجى كتابة اسم المشروع بالعربي أولاً", true);
      return false;
    }

    activeProject.images = Array.isArray(activeProject.images)
      ? activeProject.images.filter(Boolean).slice(0, MAX_PHOTOS_PER_PROJECT)
      : [];

    if (activeProject.video && Number(activeProject.videoDuration || 0) > MAX_VIDEO_SECONDS) {
      showToast("مدة الفيديو تتجاوز 50 ثانية — يرجى استبداله بفيديو 50 ثانية أو أقل", true);
      return false;
    }

    if (!serverOnline) {
      const idx = projItems.findIndex(function (x) { return x.id === activeProject.id; });
      if (idx >= 0) projItems[idx] = JSON.parse(JSON.stringify(activeProject));
      else projItems.unshift(JSON.parse(JSON.stringify(activeProject)));
      metaData.projects = projItems;
      localStorage.setItem("elbatoul_cms_local", JSON.stringify(metaData));
      projectDirty = false;
      updateUnsavedBar();
      renderProjectsRail();
      broadcastLiveUpdate();
      if (!silent) showToast("تم حفظ المشروع محلياً");
      return true;
    }

    const res = await fetch("/api/projects", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(activeProject)
    });
    const out = await res.json();
    if (!res.ok || !out.ok) {
      if (res.status === 401) document.getElementById("login-screen").classList.remove("hidden");
      throw new Error((out && out.error) || "تعذر حفظ المشروع");
    }

    activeProject = normalizeProjectObj(out.project);
    dbTotalProjects = Number(out.totalProjects || 0);
    dbCompletedProjects = Number(out.completedProjects || 0);
    projectDirty = false;
    updateUnsavedBar();

    await fetchProjectsPage(projPage, false);
    broadcastLiveUpdate();
    if (!silent) showToast("تم حفظ ونشر المشروع في الموقع فوراً");
    return true;
  }

  async function saveMetaOnly(silent) {
    collectAboutForm();
    collectContactForm();

    (metaData.divisions || []).forEach(function (d, i) {
      d.num = String(i + 1).padStart(2, "0");
    });

    if (!serverOnline) {
      localStorage.setItem("elbatoul_cms_local", JSON.stringify(metaData));
      metaDirty = false;
      updateUnsavedBar();
      refreshKpis();
      broadcastLiveUpdate();
      if (!silent) showToast("تم الحفظ محلياً");
      return true;
    }

    const res = await fetch("/api/meta", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        brand: metaData.brand,
        about: metaData.about,
        contact: metaData.contact,
        divisions: metaData.divisions,
        services: metaData.services,
        projectCategories: metaData.projectCategories
      })
    });
    const out = await res.json();
    if (!res.ok || !out.ok) {
      if (res.status === 401) document.getElementById("login-screen").classList.remove("hidden");
      throw new Error((out && out.error) || "تعذر حفظ بيانات الموقع");
    }

    metaData = Object.assign({}, metaData, out.meta);
    dbTotalProjects = Number(out.stats.totalProjects || dbTotalProjects);
    dbCompletedProjects = Number(out.stats.completedProjects || dbCompletedProjects);
    metaDirty = false;
    updateUnsavedBar();
    refreshKpis();
    broadcastLiveUpdate();
    if (!silent) showToast("تم حفظ ونشر التعديلات في الموقع بنجاح");
    return true;
  }

  async function saveEverything() {
    try {
      if (projectDirty && activeProject) {
        const okProj = await saveActiveProjectOnly(true);
        if (!okProj) return;
      }
      await saveMetaOnly(true);
      showToast("تم حفظ ونشر كافة التعديلات في الموقع بنجاح");
    } catch (err) {
      showToast("خطأ: " + err.message, true);
    }
  }

  /* ================= PANE 1: 500+ PROJECTS PAGINATED RAIL & 4-PHOTO + <=50s VIDEO STUDIO ================= */
  function renderProjectsRail() {
    document.getElementById("rail-proj-total").textContent = String(projTotalMatching);
    document.getElementById("proj-page-info").textContent = "صفحة " + projPage + " من " + Math.max(1, projTotalPages);
    document.getElementById("proj-prev-page").disabled = projPage <= 1;
    document.getElementById("proj-next-page").disabled = projPage >= projTotalPages;

    const listEl = document.getElementById("projects-list");
    if (!projItems.length) {
      listEl.innerHTML = '<p style="color:var(--muted);font-size:0.82rem;text-align:center;padding:18px 8px;width:100%;">لا توجد مشاريع مطابقة للبحث حالياً.</p>';
      return;
    }

    listEl.innerHTML = projItems
      .map(function (p, i) {
        const isSel = activeProject && activeProject.id === p.id ? " is-selected" : "";
        const imgs = Array.isArray(p.images) ? p.images.filter(Boolean).slice(0, MAX_PHOTOS_PER_PROJECT) : [];
        const thumb = imgs[0] || makeThumbSvg(String((projPage - 1) * ADMIN_PAGE_LIMIT + i + 1).padStart(2, "0"));
        const hasVid = p.video ? " • فيديو" : "";
        const statusTxt = p.completed !== false ? "✓ منفذ" : "مسودة";
        const pinIcon = p.pinned ? '<span class="rail-pin" title="مثبت في المقدمة">★</span>' : "";
        return (
          '<button type="button" class="rail-card' + isSel + '" data-sel-proj-id="' + esc(p.id) + '">' +
            '<img class="rail-thumb" src="' + esc(thumb) + '" alt="" onerror="this.src=\'' + makeThumbSvg("P") + '\'" />' +
            '<div class="rail-meta">' +
              '<span class="rail-title">' + pinIcon + "<span>" + esc(p.titleAr || "مشروع جديد") + "</span></span>" +
              '<span class="rail-sub">' + statusTxt + " • " + imgs.length + "/4 صور" + hasVid + "</span>" +
            "</div>" +
          "</button>"
        );
      })
      .join("");
  }

  function renderProjectEditor() {
    const stage = document.getElementById("project-editor");
    const p = activeProject;
    if (!p) {
      stage.innerHTML =
        '<div style="text-align:center;padding:42px 20px;color:var(--muted);">' +
          "<p>لا يوجد مشروع محدد حالياً. اضغط على <strong>(مشروع جديد)</strong> لإضافة مشروع منفذ.</p>" +
        "</div>";
      return;
    }

    p.images = Array.isArray(p.images) ? p.images.filter(Boolean).slice(0, MAX_PHOTOS_PER_PROJECT) : [];
    const cats = (metaData.projectCategories || []).filter(function (c) { return c.id !== "all"; });
    const isDone = p.completed !== false;
    const isPinned = Boolean(p.pinned);

    // Strictly 4 Photo Storyboard Slots
    let slotsHtml = "";
    for (let s = 0; s < MAX_PHOTOS_PER_PROJECT; s++) {
      if (s < p.images.length) {
        const imgUrl = p.images[s];
        slotsHtml +=
          '<div class="sb-slot">' +
            '<img src="' + esc(imgUrl) + '" alt="" />' +
            '<span class="sb-slot-badge' + (s === 0 ? " is-cover" : "") + '">' + (s === 0 ? "1 • صورة الغلاف" : "صورة " + (s + 1)) + "</span>" +
            '<div class="sb-slot-controls">' +
              (s > 0 ? '<button type="button" class="slot-mini-btn" data-make-cover="' + s + '">تعيين كغلاف</button>' : "") +
              '<button type="button" class="slot-mini-btn del" data-del-pimg="' + s + '">حذف</button>' +
            "</div>" +
          "</div>";
      } else {
        slotsHtml +=
          '<label class="sb-slot sb-slot-empty">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 5v14M5 12h14"/></svg>' +
            "<span>إضافة صورة " + (s + 1) + "</span>" +
            "<small>ضغط WebP تلقائي</small>" +
            '<input type="file" accept="image/*" multiple class="slot-upload-input" />' +
          "</label>";
      }
    }

    const durLabel = p.videoDuration > 0
      ? "المدة المسجلة: " + p.videoDuration + " ثانية ✓ (ضمن الحد ≤ 50ث)"
      : "الحد الأقصى المسموح للفيديو: 45 إلى 50 ثانية فقط";

    stage.innerHTML =
      '<div class="card-head">' +
        "<div>" +
          '<h2 id="active-proj-heading">' + esc(p.titleAr || "مشروع منفذ جديد") + "</h2>" +
          "<p>ارفع حتى 4 صور للمشروع + فيديو توثيقي واحد (لا يتجاوز 50 ثانية)</p>" +
        "</div>" +
        '<div class="proj-toggles-bar">' +
          '<label class="status-toggle is-pin' + (isPinned ? "" : " is-off") + '" title="يثبت المشروع في أول الصفحة الرئيسية">' +
            '<input type="checkbox" id="proj-pinned-chk" ' + (isPinned ? "checked" : "") + " />" +
            "<span>★ " + (isPinned ? "مثبت في المقدمة" : "تثبيت في المقدمة") + "</span>" +
          "</label>" +
          '<label class="status-toggle' + (isDone ? "" : " is-off") + '">' +
            '<input type="checkbox" id="proj-completed-chk" ' + (isDone ? "checked" : "") + " />" +
            '<span class="toggle-dot"></span>' +
            "<span>" + (isDone ? "تم التنفيذ (مُحتسب بالعداد)" : "مسودة غير محتسبة") + "</span>" +
          "</label>" +
          '<button type="button" class="btn btn-danger-soft btn-sm" id="del-proj-btn">حذف المشروع</button>' +
        "</div>" +
      "</div>" +

      '<div class="fields-row-2">' +
        '<div class="f-field" data-lang-box="ar"><label>اسم المشروع (عربي) *</label><input type="text" data-pfield="titleAr" placeholder="مثال: فيلا خاصة — التجمع الخامس" value="' + esc(p.titleAr) + '" /></div>' +
        '<div class="f-field" data-lang-box="en"><label>Project Name (EN) <em>(اختياري)</em></label><input type="text" dir="ltr" data-pfield="rawTitleEn" placeholder="Optional — falls back to Arabic" value="' + esc(p.rawTitleEn) + '" /></div>' +
        '<div class="f-field" data-lang-box="ar"><label>الموقع / المنطقة (عربي)</label><input type="text" data-pfield="locationAr" placeholder="القاهرة الجديدة" value="' + esc(p.locationAr) + '" /></div>' +
        '<div class="f-field" data-lang-box="en"><label>Location (EN) <em>(اختياري)</em></label><input type="text" dir="ltr" data-pfield="rawLocationEn" placeholder="Optional" value="' + esc(p.rawLocationEn) + '" /></div>' +
        '<div class="f-field"><label>تصنيف المشروع في الفلتر</label><select data-pfield="category">' +
          cats.map(function (c) {
            return '<option value="' + esc(c.id) + '"' + (c.id === p.category ? " selected" : "") + ">" + esc(c.labelAr) + "</option>";
          }).join("") +
        "</select></div>" +
        '<div class="f-field"><label>مسمى القطاع</label>' +
          '<div style="display:grid;grid-template-columns:1fr;gap:8px;">' +
            '<input type="text" placeholder="مثال: مشروع سكني / فيلا خاصة" data-pfield="sectorAr" value="' + esc(p.sectorAr) + '" />' +
          "</div>" +
        "</div>" +
        '<div class="f-field" data-lang-box="ar"><label>الأقسام المنفذة بالمشروع (عربي)</label><input type="text" data-pfield="divisionsAr" placeholder="واجهات زجاجية • شبابيك ألوميتال • برجولات" value="' + esc(p.divisionsAr) + '" /></div>' +
        '<div class="f-field" data-lang-box="en"><label>Executed Scope (EN) <em>(اختياري)</em></label><input type="text" dir="ltr" data-pfield="rawDivisionsEn" placeholder="Optional" value="' + esc(p.rawDivisionsEn) + '" /></div>' +
        '<div class="f-field" data-lang-box="ar"><label>تفاصيل ومواصفات المشروع (عربي)</label><textarea rows="3" data-pfield="descAr" placeholder="اكتب تفاصيل القطاعات والزجاج والأعمال المنفذة...">' + esc(p.descAr) + "</textarea></div>" +
        '<div class="f-field" data-lang-box="en"><label>Project Overview (EN) <em>(اختياري)</em></label><textarea rows="3" dir="ltr" data-pfield="rawDescEn" placeholder="Optional">' + esc(p.rawDescEn) + "</textarea></div>" +
      "</div>" +

      '<div class="media-studio-grid">' +
        // Strictly 4-Slot Photo Storyboard
        '<div class="media-box">' +
          '<div class="media-box-head">' +
            "<h4>صور المشروع (4 صور بحد أقصى)</h4>" +
            '<span class="slot-pill">' + p.images.length + " / 4 صور</span>" +
          "</div>" +
          '<div class="storyboard-4">' + slotsHtml + "</div>" +
          (p.images.length < MAX_PHOTOS_PER_PROJECT
            ? '<details class="url-collapse"><summary>أو إضافة رابط صورة خارجي</summary>' +
                '<div style="display:flex;gap:8px;margin-top:8px;">' +
                  '<input type="text" id="proj-img-url-input" dir="ltr" placeholder="https://..." style="flex:1;min-height:38px;padding:6px 12px;border-radius:9px;border:1px solid var(--border-strong);" />' +
                  '<button type="button" class="btn btn-outline btn-sm" id="add-proj-img-url-btn">إضافة</button>' +
                "</div>" +
              "</details>"
            : "") +
        "</div>" +

        // 1-Video Studio Box with <=50s Check & Progress Bar
        '<div class="media-box">' +
          '<div class="media-box-head">' +
            "<h4>فيديو المشروع (فيديو واحد ≤ 50 ثانية)</h4>" +
            '<span class="slot-pill">' + (p.video ? "1 / 1" : "0 / 1") + "</span>" +
          "</div>" +
          '<div class="video-drop-card">' +
            '<div class="vid-rule-badge' + (p.videoDuration > 0 ? " is-valid" : "") + '" id="vid-duration-badge">' + esc(durLabel) + "</div>" +
            (p.video && !/youtube\.com|youtu\.be/i.test(p.video)
              ? '<video controls preload="metadata" src="' + esc(p.video) + '"></video>'
              : (p.video
                  ? '<p style="font-size:0.82rem;color:var(--green);font-weight:800;margin:0 0 12px;">✓ تم ربط رابط فيديو خارجي بنجاح</p>'
                  : '<p style="font-size:0.82rem;color:var(--muted);margin:6px 0 14px;">ارفع فيديو قصير للمشروع بعد التنفيذ (45 إلى 50 ثانية كحد أقصى)</p>')) +

            '<div class="upload-progress-box hidden" id="vid-progress-box">' +
              '<div class="up-head"><span id="vid-progress-lbl">جاري رفع الفيديو...</span><span id="vid-progress-pct">0%</span></div>' +
              '<div class="up-track"><div class="up-fill" id="vid-progress-fill"></div></div>' +
            "</div>" +

            '<div class="video-actions-row">' +
              '<label class="btn btn-navy btn-sm" style="cursor:pointer;">' +
                "<span>" + (p.video ? "استبدال ملف الفيديو" : "اختيار ورفع فيديو (≤ 50ث)") + "</span>" +
                '<input type="file" accept="video/mp4,video/webm,video/quicktime,video/ogg" id="upload-proj-video" style="display:none;" />' +
              "</label>" +
              (p.video ? '<button type="button" class="btn btn-danger-soft btn-sm" id="clear-proj-video-btn">إزالة الفيديو</button>' : "") +
            "</div>" +

            '<details class="url-collapse" style="text-align:start;">' +
              "<summary>أو وضع رابط فيديو مباشر (MP4 / YouTube)</summary>" +
              '<div class="f-field" style="margin-top:8px;">' +
                '<input type="text" dir="ltr" data-pfield="video" placeholder="https://..." value="' + esc(p.video) + '" />' +
              "</div>" +
            "</details>" +
          "</div>" +
        "</div>" +
      "</div>" +

      '<div class="proj-save-footer">' +
        "<small>يظهر المشروع فوراً في الصفحة الرئيسية ويتحدث عداد المشاريع المنفذة تلقائياً</small>" +
        '<button type="button" class="btn btn-gold" id="save-single-proj-btn">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M20 6 9 17l-5-5"/></svg>' +
          "<span>حفظ ونشر هذا المشروع الآن</span>" +
        "</button>" +
      "</div>";
  }

  /* ================= PANE 2: CUSTOMER LEADS INBOX ================= */
  async function loadLeadsInbox(silent) {
    if (!serverOnline || !authToken) {
      renderLeadsPane();
      return;
    }
    try {
      const res = await fetch("/api/leads", { headers: authHeaders(), cache: "no-store" });
      if (res.ok) {
        const out = await res.json();
        if (out && out.ok) {
          leadsList = out.items || [];
          unreadLeadsCount = leadsList.filter(function (l) { return l.status === "new"; }).length;
          refreshKpis();
          renderLeadsPane();
          if (!silent) showToast("تم تحديث قائمة طلبات العملاء");
        }
      }
    } catch (_) {}
  }

  function renderLeadsPane() {
    const box = document.getElementById("leads-list-container");
    const filtered = leadsList.filter(function (l) {
      if (leadsFilter === "new") return l.status === "new";
      if (leadsFilter === "contacted") return l.status !== "new";
      return true;
    });

    if (!filtered.length) {
      box.innerHTML =
        '<div style="grid-column:1/-1;text-align:center;padding:38px 20px;color:var(--muted);">' +
          "<strong>لا توجد طلبات معاينة في هذا التصنيف حالياً</strong>" +
          '<p style="margin:6px 0 0;font-size:0.82rem;">عندما يرسل أي عميل طلب مقايسة من الموقع الرئيسي سيظهر هنا فوراً مع زر الرد عبر واتساب.</p>' +
        "</div>";
      return;
    }

    box.innerHTML = filtered
      .map(function (l) {
        const isNew = l.status === "new";
        const cleanPhone = String(l.phone || "").replace(/[^\d]/g, "");
        const waPhone = cleanPhone.startsWith("0") ? "2" + cleanPhone : cleanPhone;
        const waGreeting = encodeURIComponent(
          "أهلاً بك أستاذ " + (l.name || "") + "، معك شركة البتول لأعمال الألوميتال بخصوص طلب المعاينة والمقايسة" +
          (l.division ? " لقسم (" + l.division + ")" : "") + "."
        );
        const dateStr = l.created_at ? new Date(l.created_at).toLocaleString("ar-EG") : "";

        return (
          '<article class="lead-card' + (isNew ? " is-new" : "") + '">' +
            '<div class="lead-top">' +
              "<div>" +
                '<h3 class="lead-name">' + esc(l.name) + "</h3>" +
                '<span class="lead-time">' + esc(dateStr) + "</span>" +
              "</div>" +
              '<span class="lead-badge ' + (isNew ? "new" : "contacted") + '">' + (isNew ? "طلب جديد" : "تم التواصل") + "</span>" +
            "</div>" +
            '<div class="lead-meta-pills">' +
              '<span class="lead-pill" dir="ltr">' + esc(l.phone) + "</span>" +
              (l.division ? '<span class="lead-pill">القسم: ' + esc(l.division) + "</span>" : "") +
              (l.location ? '<span class="lead-pill">المنطقة: ' + esc(l.location) + "</span>" : "") +
            "</div>" +
            (l.notes ? '<p class="lead-notes">' + esc(l.notes) + "</p>" : "") +
            '<div class="lead-actions">' +
              (waPhone
                ? '<a class="btn btn-whatsapp btn-sm" target="_blank" rel="noopener" href="https://wa.me/' + esc(waPhone) + "?text=" + waGreeting + '">رد عبر واتساب</a>'
                : "") +
              '<a class="btn btn-outline btn-sm" href="tel:' + esc(l.phone) + '">اتصال هاتفي</a>' +
              '<button type="button" class="btn btn-outline btn-sm" data-lead-toggle="' + l.id + '" data-lead-next="' + (isNew ? "contacted" : "new") + '">' +
                (isNew ? "تحديد كـ تم التواصل ✓" : "إعادة كطلب جديد") +
              "</button>" +
              '<button type="button" class="btn btn-danger-soft btn-sm" data-lead-del="' + l.id + '">حذف</button>' +
            "</div>" +
          "</article>"
        );
      })
      .join("");
  }

  /* ================= PANE 3: ABOUT & STATS ================= */
  function populateAboutForm() {
    const ab = metaData.about || {};
    const b = metaData.brand || {};

    document.getElementById("ab-foundedYear").value = ab.foundedYear || "2015";
    document.getElementById("ab-foundedBadgeAr").value = ab.foundedBadgeAr || "تأسست الشركة عام";
    document.getElementById("ab-foundedBadgeEn").value = ab.foundedBadgeEn || "ESTABLISHED IN";

    document.getElementById("ab-titleAr").value = ab.titleAr || "";
    document.getElementById("ab-titleEn").value = ab.titleEn || "";
    document.getElementById("ab-bioAr").value = ab.bioAr || "";
    document.getElementById("ab-bioEn").value = ab.bioEn || "";

    document.getElementById("ab-visionTitleAr").value = ab.visionTitleAr || "";
    document.getElementById("ab-visionTitleEn").value = ab.visionTitleEn || "";
    document.getElementById("ab-visionAr").value = ab.visionAr || "";
    document.getElementById("ab-visionEn").value = ab.visionEn || "";
    document.getElementById("ab-image").value = ab.image || "";

    const prev = document.getElementById("ab-image-preview");
    prev.src = ab.image || makeThumbSvg(ab.foundedYear || "2015");

    const rawClients = String(b.happyClientsCount != null ? b.happyClientsCount : "573").replace(/[^\d]/g, "");
    document.getElementById("b-clients").value = rawClients || "573";
    document.getElementById("b-prev-offset").value = b.previousProjectsOffset != null ? b.previousProjectsOffset : 90;
  }

  function collectAboutForm() {
    if (!metaData.about) metaData.about = {};
    if (!metaData.brand) metaData.brand = {};

    const ab = metaData.about;
    ab.foundedYear = document.getElementById("ab-foundedYear").value.trim() || "2015";
    ab.foundedBadgeAr = document.getElementById("ab-foundedBadgeAr").value.trim();
    ab.foundedBadgeEn = document.getElementById("ab-foundedBadgeEn").value.trim();
    ab.titleAr = document.getElementById("ab-titleAr").value.trim();
    ab.titleEn = document.getElementById("ab-titleEn").value.trim();
    ab.bioAr = document.getElementById("ab-bioAr").value.trim();
    ab.bioEn = document.getElementById("ab-bioEn").value.trim();
    ab.visionTitleAr = document.getElementById("ab-visionTitleAr").value.trim();
    ab.visionTitleEn = document.getElementById("ab-visionTitleEn").value.trim();
    ab.visionAr = document.getElementById("ab-visionAr").value.trim();
    ab.visionEn = document.getElementById("ab-visionEn").value.trim();
    ab.image = document.getElementById("ab-image").value.trim();

    const offsetVal = parseInt(document.getElementById("b-prev-offset").value, 10);
    metaData.brand.previousProjectsOffset = isNaN(offsetVal) ? 0 : Math.max(0, offsetVal);
    metaData.brand.autoYearsFromFounding = true;
    metaData.brand.happyClientsCount = document.getElementById("b-clients").value.trim() || "0";
    metaData.brand.clientsPlus = true;
    metaData.brand.divisionsCount = String((metaData.divisions || []).length);
  }

  /* ================= PANE 4: 12 DIVISIONS & WORKS GALLERY ================= */
  function renderDivisionsPane() {
    const list = metaData.divisions || [];
    document.getElementById("div-total-lbl").textContent = String(list.length);
    if (selectedDivIndex >= list.length) selectedDivIndex = Math.max(0, list.length - 1);

    document.getElementById("divisions-list").innerHTML = list
      .map(function (d, i) {
        const sel = i === selectedDivIndex ? " is-selected" : "";
        const num = String(i + 1).padStart(2, "0");
        const wCount = Array.isArray(d.works) ? d.works.length : 0;
        const thumb = d.cover || makeThumbSvg(num);
        return (
          '<button type="button" class="rail-card' + sel + '" data-sel-div="' + i + '">' +
            '<img class="rail-thumb" src="' + esc(thumb) + '" alt="" onerror="this.src=\'' + makeThumbSvg(num) + '\'" />' +
            '<div class="rail-meta">' +
              '<span class="rail-title"><span>' + esc(num + " — " + (d.titleAr || "قسم جديد")) + "</span></span>" +
              '<span class="rail-sub">' + wCount + " أعمال داخل الألبوم</span>" +
            "</div>" +
          "</button>"
        );
      })
      .join("");

    const stage = document.getElementById("division-editor");
    const d = list[selectedDivIndex];
    if (!d) {
      stage.innerHTML = '<p style="color:var(--muted);text-align:center;padding:30px;">لا توجد أقسام. اضغط (قسم جديد) للإضافة.</p>';
      return;
    }

    const numStr = String(selectedDivIndex + 1).padStart(2, "0");
    const works = Array.isArray(d.works) ? d.works : [];

    stage.innerHTML =
      '<div class="card-head">' +
        "<div>" +
          "<h2>القسم " + numStr + " — " + esc(d.titleAr) + "</h2>" +
          "<p>تعديل بيانات القسم وصورة الغلاف وألبوم الشغل المعروض بداخله</p>" +
        "</div>" +
        '<button type="button" class="btn btn-danger-soft btn-sm" id="del-div-btn">حذف القسم</button>' +
      "</div>" +

      '<div class="studio-grid-2" style="margin-bottom:20px;">' +
        "<div>" +
          '<div class="fields-row-2">' +
            '<div class="f-field" data-lang-box="ar"><label>اسم القسم (عربي)</label><input type="text" data-dfield="titleAr" value="' + esc(d.titleAr) + '" /></div>' +
            '<div class="f-field" data-lang-box="en"><label>Division Name (EN)</label><input type="text" dir="ltr" data-dfield="titleEn" value="' + esc(d.titleEn) + '" /></div>' +
            '<div class="f-field" data-lang-box="ar"><label>تصنيف فرعي (عربي)</label><input type="text" data-dfield="tagAr" value="' + esc(d.tagAr) + '" /></div>' +
            '<div class="f-field" data-lang-box="en"><label>Category Tag (EN)</label><input type="text" dir="ltr" data-dfield="tagEn" value="' + esc(d.tagEn) + '" /></div>' +
          "</div>" +
          '<div class="fields-row-2" style="margin-top:12px;">' +
            '<div class="f-field" data-lang-box="ar"><label>وصف القسم (عربي)</label><textarea rows="3" data-dfield="summaryAr">' + esc(d.summaryAr) + "</textarea></div>" +
            '<div class="f-field" data-lang-box="en"><label>Division Summary (EN)</label><textarea rows="3" dir="ltr" data-dfield="summaryEn">' + esc(d.summaryEn) + "</textarea></div>" +
          "</div>" +
        "</div>" +

        "<div>" +
          '<label style="display:block;font-size:0.81rem;font-weight:700;color:var(--ink-2);margin-bottom:6px;">صورة كارت القسم الرئيسية</label>' +
          '<div class="hero-photo-dropzone">' +
            '<img src="' + esc(d.cover || makeThumbSvg(numStr)) + '" alt="" />' +
            '<div class="dz-overlay">' +
              '<label class="dz-btn">' +
                "<span>تغيير صورة الغلاف</span>" +
                '<input type="file" accept="image/*" id="upload-div-cover" />' +
              "</label>" +
            "</div>" +
          "</div>" +
          '<details class="url-collapse"><summary>أو رابط صورة غلاف</summary>' +
            '<div class="f-field" style="margin-top:8px;"><input type="text" dir="ltr" data-dfield="cover" value="' + esc(d.cover) + '" /></div>' +
          "</details>" +
        "</div>" +
      "</div>" +

      '<div class="divider-line"></div>' +

      '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">' +
        "<div>" +
          '<h3 style="margin:0;font-size:1rem;color:var(--navy);">ألبوم أعمال القسم (' + works.length + ")</h3>" +
          '<small style="color:var(--muted);font-size:0.78rem;">الصور التي تظهر للزائر عند فتح هذا القسم</small>' +
        "</div>" +
        '<button type="button" class="btn btn-gold btn-sm" id="add-work-btn">+ إضافة شغل جديد للقسم</button>' +
      "</div>" +

      '<div class="works-gallery-admin">' +
        (works.length === 0
          ? '<p style="grid-column:1/-1;text-align:center;color:var(--muted);padding:24px;">لا توجد صور أعمال داخل هذا القسم حالياً.</p>'
          : works.map(function (w, wi) {
              const wImg = w.image || d.cover || makeThumbSvg(String(wi + 1));
              return (
                '<div class="work-studio-card">' +
                  '<div class="wsc-photo">' +
                    '<img src="' + esc(wImg) + '" alt="" />' +
                    '<div class="wsc-photo-bar">' +
                      '<label class="slot-mini-btn" style="cursor:pointer;">تغيير الصورة<input type="file" accept="image/*" data-upload-work="' + wi + '" style="display:none;" /></label>' +
                      '<button type="button" class="slot-mini-btn del" data-del-work="' + wi + '">حذف</button>' +
                    "</div>" +
                  "</div>" +
                  '<div class="wsc-fields">' +
                    '<div class="fields-row-2">' +
                      '<div class="f-field" data-lang-box="ar"><label>اسم العمل (عربي)</label><input type="text" data-wfield="titleAr" data-widx="' + wi + '" value="' + esc(w.titleAr) + '" /></div>' +
                      '<div class="f-field" data-lang-box="en"><label>Work Title (EN)</label><input type="text" dir="ltr" data-wfield="titleEn" data-widx="' + wi + '" value="' + esc(w.titleEn) + '" /></div>' +
                      '<div class="f-field" data-lang-box="ar"><label>المنطقة (عربي)</label><input type="text" data-wfield="locAr" data-widx="' + wi + '" value="' + esc(w.locAr) + '" /></div>' +
                      '<div class="f-field" data-lang-box="en"><label>Area (EN)</label><input type="text" dir="ltr" data-wfield="locEn" data-widx="' + wi + '" value="' + esc(w.locEn) + '" /></div>' +
                    "</div>" +
                    '<div class="f-field" data-lang-box="ar"><label>مواصفات مختصرة (عربي)</label><input type="text" data-wfield="specAr" data-widx="' + wi + '" value="' + esc(w.specAr) + '" /></div>' +
                    '<div class="f-field" data-lang-box="en"><label>Specs (EN)</label><input type="text" dir="ltr" data-wfield="specEn" data-widx="' + wi + '" value="' + esc(w.specEn) + '" /></div>' +
                  "</div>" +
                "</div>"
              );
            }).join("")) +
      "</div>";
  }

  /* ================= PANE 5: COLLAPSIBLE SERVICES ACCORDION ================= */
  function renderServicesPane() {
    const list = metaData.services || [];
    if (openSvcIndex >= list.length) openSvcIndex = 0;

    document.getElementById("services-editor-list").innerHTML = list
      .map(function (s, i) {
        const isOpen = i === openSvcIndex ? " is-open" : "";
        const num = String(i + 1).padStart(2, "0");
        return (
          '<div class="svc-acc-item' + isOpen + '">' +
            '<div class="svc-acc-head" data-toggle-svc="' + i + '">' +
              '<div class="svc-acc-title">' +
                '<span class="svc-acc-num">' + num + "</span>" +
                '<span id="svc-head-lbl-' + i + '">' + esc(s.titleAr || "خدمة جديدة") + "</span>" +
              "</div>" +
              '<button type="button" class="btn btn-danger-soft btn-sm" data-del-svc="' + i + '">حذف</button>' +
            "</div>" +
            '<div class="svc-acc-body">' +
              '<div class="fields-row-2">' +
                '<div class="f-field" data-lang-box="ar"><label>اسم الخدمة (عربي)</label><input type="text" data-sfield="titleAr" data-sidx="' + i + '" value="' + esc(s.titleAr) + '" /></div>' +
                '<div class="f-field" data-lang-box="en"><label>Service Title (EN)</label><input type="text" dir="ltr" data-sfield="titleEn" data-sidx="' + i + '" value="' + esc(s.titleEn) + '" /></div>' +
                '<div class="f-field" data-lang-box="ar"><label>وصف الخدمة (عربي)</label><textarea rows="2" data-sfield="descAr" data-sidx="' + i + '">' + esc(s.descAr) + "</textarea></div>" +
                '<div class="f-field" data-lang-box="en"><label>Description (EN)</label><textarea rows="2" dir="ltr" data-sfield="descEn" data-sidx="' + i + '">' + esc(s.descEn) + "</textarea></div>" +
              "</div>" +
            "</div>" +
          "</div>"
        );
      })
      .join("");
  }

  /* ================= PANE 6: CONTACT & SHOWROOM ================= */
  function populateContactForm() {
    const c = metaData.contact || {};
    document.getElementById("c-mobile1").value = c.mobile1 || "";
    document.getElementById("c-mobile2").value = c.mobile2 || "";
    document.getElementById("c-landline").value = c.landline || "";
    document.getElementById("c-whatsapp").value = c.whatsapp || "";
    document.getElementById("c-gmail").value = c.gmail || "";

    document.getElementById("c-facebook").value = c.facebook || "";
    document.getElementById("c-instagram").value = c.instagram || "";
    document.getElementById("c-tiktok").value = c.tiktok || "";

    document.getElementById("c-showroomTitleAr").value = c.showroomTitleAr || "";
    document.getElementById("c-showroomTitleEn").value = c.showroomTitleEn || "";
    document.getElementById("c-showroomAddressAr").value = c.showroomAddressAr || "";
    document.getElementById("c-showroomAddressEn").value = c.showroomAddressEn || "";
    document.getElementById("c-showroomHoursAr").value = c.showroomHoursAr || "";
    document.getElementById("c-showroomHoursEn").value = c.showroomHoursEn || "";
    document.getElementById("c-mapDirectUrl").value = c.mapDirectUrl || "";
    document.getElementById("c-mapEmbedUrl").value = c.mapEmbedUrl || "";
  }

  function collectContactForm() {
    if (!metaData.contact) metaData.contact = {};
    const c = metaData.contact;
    c.mobile1 = document.getElementById("c-mobile1").value.trim();
    c.mobile2 = document.getElementById("c-mobile2").value.trim();
    c.landline = document.getElementById("c-landline").value.trim();
    c.whatsapp = document.getElementById("c-whatsapp").value.trim();
    c.gmail = document.getElementById("c-gmail").value.trim();

    c.facebook = document.getElementById("c-facebook").value.trim();
    c.instagram = document.getElementById("c-instagram").value.trim();
    c.tiktok = document.getElementById("c-tiktok").value.trim();

    c.showroomTitleAr = document.getElementById("c-showroomTitleAr").value.trim();
    c.showroomTitleEn = document.getElementById("c-showroomTitleEn").value.trim();
    c.showroomAddressAr = document.getElementById("c-showroomAddressAr").value.trim();
    c.showroomAddressEn = document.getElementById("c-showroomAddressEn").value.trim();
    c.showroomHoursAr = document.getElementById("c-showroomHoursAr").value.trim();
    c.showroomHoursEn = document.getElementById("c-showroomHoursEn").value.trim();
    c.mapDirectUrl = document.getElementById("c-mapDirectUrl").value.trim();
    c.mapEmbedUrl = document.getElementById("c-mapEmbedUrl").value.trim();
  }

  function renderAdminAll() {
    populateCategoryFilterDropdown();
    populateAboutForm();
    populateContactForm();
    renderProjectsRail();
    renderProjectEditor();
    renderLeadsPane();
    renderDivisionsPane();
    renderServicesPane();
    refreshKpis();
    clearAllDirty();
  }

  /* ================= TAB NAVIGATION ================= */
  const HEADERS = {
    projects: ["إدارة المشاريع المنفذة (سعة +500 مشروع)", "أضف مشاريعك بسهولة: حتى 4 صور مضغوطة تلقائياً + فيديو واحد بحد أقصى 50 ثانية"],
    leads: ["طلبات العملاء والمعاينات", "تواصل بضغطة واحدة عبر واتساب مع العملاء الذين طلبوا مقايسة من الموقع"],
    about: ["عن الشركة والعدادات التلقائية", "إدارة تعريف الشركة وسنة التأسيس وأرقام الإنجازات المعروضة في واجهة الموقع"],
    divisions: ["إدارة الأقسام وألبوم الشغل", "تحكم في الـ 12 قسماً المعمارية وصور الأعمال المعروضة داخل كل قسم"],
    services: ["الخدمات الهندسية", "إدارة خطوات العمل والخدمات الهندسية المعروضة للعملاء"],
    contact: ["الأرقام واللينكات ولوكيشن المعرض", "تحديث أرقام الموبايل والأرضي والواتساب والسوشيال وخريطة المعرض"],
    settings: ["الأمان والنسخ الاحتياطي واستضافة Hostinger", "تغيير كلمة مرور لوحة التحكم وتنزيل نسخة احتياطية شاملة"]
  };

  function switchTab(tabId) {
    document.querySelectorAll("#sidebar-nav .sb-link").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-tab") === tabId);
    });
    document.querySelectorAll(".cms-pane").forEach(function (p) {
      p.classList.toggle("hidden", p.id !== "pane-" + tabId);
    });
    const h = HEADERS[tabId] || HEADERS.projects;
    document.getElementById("topbar-title").textContent = h[0];
    document.getElementById("topbar-sub").textContent = h[1];
    if (tabId === "leads") loadLeadsInbox(true);
  }

  /* ================= BIND EVENTS ================= */
  function bindEvents() {
    // Password eye toggle
    document.getElementById("toggle-pw-eye").addEventListener("click", function () {
      const inp = document.getElementById("admin-pw");
      inp.type = inp.type === "password" ? "text" : "password";
    });

    // Login submit
    document.getElementById("login-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const pw = document.getElementById("admin-pw").value;
      const errEl = document.getElementById("login-err");
      errEl.classList.add("hidden");
      try {
        const res = await fetch("/api/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: pw })
        });
        const out = await res.json();
        if (!res.ok || !out.ok) throw new Error((out && out.error) || "كلمة المرور غير صحيحة");
        authToken = out.token;
        localStorage.setItem("elbatoul_admin_token", authToken);
        document.getElementById("login-screen").classList.add("hidden");
        document.getElementById("admin-pw").value = "";
        await loadLeadsInbox(true);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      }
    });

    // Sidebar nav
    document.getElementById("sidebar-nav").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-tab]");
      if (btn) switchTab(btn.getAttribute("data-tab"));
    });

    // Language filter switcher
    document.getElementById("editor-lang-filter").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-elang]");
      if (!btn) return;
      const mode = btn.getAttribute("data-elang");
      document.body.setAttribute("data-edit-lang", mode);
      document.querySelectorAll("#editor-lang-filter .lf-btn").forEach(function (b) {
        b.classList.toggle("is-active", b === btn);
      });
    });

    // Save buttons & Ctrl+S shortcut
    document.getElementById("global-save-btn").addEventListener("click", saveEverything);
    document.getElementById("unsaved-save-btn").addEventListener("click", saveEverything);
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveEverything();
      }
    });

    // Detect meta dirty state on About/Contact/Divisions/Services inputs
    ["pane-about", "pane-divisions", "pane-services", "pane-contact"].forEach(function (pid) {
      const el = document.getElementById(pid);
      if (!el) return;
      el.addEventListener("input", function (e) {
        markMetaDirty();
        if (e.target.id === "b-clients" || e.target.id === "b-prev-offset" || e.target.id === "ab-foundedYear") {
          refreshKpis();
        }
      });
    });

    // About image upload (with automatic WebP compression + chunked upload)
    document.getElementById("ab-image").addEventListener("input", function (e) {
      document.getElementById("ab-image-preview").src = e.target.value.trim() || makeThumbSvg("2015");
    });
    document.getElementById("upload-about-img").addEventListener("change", async function (e) {
      if (!e.target.files[0]) return;
      try {
        showToast("جاري ضغط ورفع الصورة...");
        const url = await uploadMediaChunked(e.target.files[0]);
        document.getElementById("ab-image").value = url;
        document.getElementById("ab-image-preview").src = url;
        markMetaDirty();
        showToast("تم رفع صورة الشركة بنجاح");
      } catch (err) {
        showToast(err.message, true);
      }
    });

    /* ================= PROJECTS SEARCH, PAGINATION & EDITOR EVENTS ================= */
    document.getElementById("proj-admin-search").addEventListener("input", function (e) {
      projSearchQuery = e.target.value.trim();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        fetchProjectsPage(1, true);
      }, 240);
    });

    document.getElementById("proj-admin-cat").addEventListener("change", function (e) {
      projCatFilter = e.target.value;
      fetchProjectsPage(1, true);
    });

    document.getElementById("proj-prev-page").addEventListener("click", function () {
      if (projPage > 1) fetchProjectsPage(projPage - 1, true);
    });

    document.getElementById("proj-next-page").addEventListener("click", function () {
      if (projPage < projTotalPages) fetchProjectsPage(projPage + 1, true);
    });

    document.getElementById("projects-list").addEventListener("click", async function (e) {
      const card = e.target.closest("[data-sel-proj-id]");
      if (!card) return;
      const id = card.getAttribute("data-sel-proj-id");
      if (activeProject && activeProject.id === id) return;
      if (projectDirty && activeProject) {
        if (confirm("لديك تعديلات غير محفوظة في المشروع الحالي — هل تريد حفظها قبل الانتقال؟")) {
          await saveActiveProjectOnly(true);
        } else {
          projectDirty = false;
          updateUnsavedBar();
        }
      }
      const found = projItems.find(function (x) { return x.id === id; });
      if (found) {
        activeProject = JSON.parse(JSON.stringify(found));
        renderProjectsRail();
        renderProjectEditor();
      }
    });

    document.getElementById("add-project-btn").addEventListener("click", async function () {
      if (projectDirty && activeProject) {
        await saveActiveProjectOnly(true);
      }
      const newProj = {
        id: "proj-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        completed: true,
        pinned: false,
        titleAr: "",
        rawTitleEn: "",
        locationAr: "القاهرة الجديدة",
        rawLocationEn: "",
        category: projCatFilter !== "all" ? projCatFilter : "residential",
        sectorAr: "مشروع سكني",
        rawSectorEn: "",
        divisionsAr: "واجهات زجاجية • شبابيك ألوميتال",
        rawDivisionsEn: "",
        descAr: "",
        rawDescEn: "",
        video: "",
        videoDuration: 0,
        images: []
      };
      activeProject = newProj;
      markProjectDirty();
      renderProjectsRail();
      renderProjectEditor();
      const titleInput = document.querySelector('#project-editor [data-pfield="titleAr"]');
      if (titleInput) titleInput.focus();
      showToast("أدخل اسم المشروع وارفع حتى 4 صور وفيديو ≤ 50 ثانية ثم اضغط حفظ");
    });

    const projEditor = document.getElementById("project-editor");
    projEditor.addEventListener("input", function (e) {
      if (!activeProject) return;
      const pf = e.target.getAttribute("data-pfield");
      if (pf) {
        activeProject[pf] = e.target.value;
        markProjectDirty();
        if (pf === "titleAr") {
          const h2 = document.getElementById("active-proj-heading");
          if (h2) h2.textContent = activeProject.titleAr || "مشروع منفذ جديد";
        }
      }
    });

    projEditor.addEventListener("click", async function (e) {
      if (!activeProject) return;

      if (e.target.closest("#save-single-proj-btn")) {
        try {
          await saveActiveProjectOnly(false);
        } catch (err) {
          showToast("خطأ: " + err.message, true);
        }
        return;
      }

      if (e.target.closest("#del-proj-btn")) {
        if (!confirm("هل تريد حذف هذا المشروع نهائياً من قاعدة البيانات؟")) return;
        const delId = activeProject.id;
        if (serverOnline) {
          try {
            const res = await fetch("/api/projects/delete", {
              method: "POST",
              headers: authHeaders({ "Content-Type": "application/json" }),
              body: JSON.stringify({ id: delId })
            });
            const out = await res.json();
            if (!res.ok || !out.ok) throw new Error((out && out.error) || "فشل الحذف");
            dbTotalProjects = Number(out.totalProjects || 0);
            dbCompletedProjects = Number(out.completedProjects || 0);
          } catch (err) {
            showToast(err.message, true);
            return;
          }
        } else {
          projItems = projItems.filter(function (x) { return x.id !== delId; });
        }
        activeProject = null;
        projectDirty = false;
        updateUnsavedBar();
        await fetchProjectsPage(1, true);
        broadcastLiveUpdate();
        showToast("تم حذف المشروع وتحديث عداد المشاريع المنفذة");
        return;
      }

      const coverBtn = e.target.closest("[data-make-cover]");
      if (coverBtn && Array.isArray(activeProject.images)) {
        const idx = parseInt(coverBtn.getAttribute("data-make-cover"), 10);
        if (idx > 0 && idx < activeProject.images.length) {
          const chosen = activeProject.images.splice(idx, 1)[0];
          activeProject.images.unshift(chosen);
          markProjectDirty();
          renderProjectEditor();
        }
        return;
      }

      const delImg = e.target.closest("[data-del-pimg]");
      if (delImg && Array.isArray(activeProject.images)) {
        const idx = parseInt(delImg.getAttribute("data-del-pimg"), 10);
        activeProject.images.splice(idx, 1);
        markProjectDirty();
        renderProjectEditor();
        return;
      }

      if (e.target.closest("#add-proj-img-url-btn")) {
        const inp = document.getElementById("proj-img-url-input");
        const val = inp ? inp.value.trim() : "";
        if (!val) return;
        if (activeProject.images.length >= MAX_PHOTOS_PER_PROJECT) {
          showToast("الحد الأقصى هو 4 صور فقط لكل مشروع", true);
          return;
        }
        activeProject.images.push(val);
        markProjectDirty();
        renderProjectEditor();
        return;
      }

      if (e.target.closest("#clear-proj-video-btn")) {
        activeProject.video = "";
        activeProject.videoDuration = 0;
        markProjectDirty();
        renderProjectEditor();
      }
    });

    projEditor.addEventListener("change", async function (e) {
      if (!activeProject) return;

      if (e.target.id === "proj-completed-chk") {
        activeProject.completed = Boolean(e.target.checked);
        markProjectDirty();
        renderProjectEditor();
        return;
      }

      if (e.target.id === "proj-pinned-chk") {
        activeProject.pinned = Boolean(e.target.checked);
        markProjectDirty();
        renderProjectEditor();
        return;
      }

      // Upload up to 4 Photos (auto-compressed to WebP!)
      if (e.target.classList.contains("slot-upload-input") && e.target.files.length) {
        const remaining = MAX_PHOTOS_PER_PROJECT - activeProject.images.length;
        if (remaining <= 0) {
          showToast("الحد الأقصى 4 صور لكل مشروع", true);
          return;
        }
        const selectedFiles = Array.from(e.target.files);
        if (selectedFiles.length > remaining) {
          showToast("سيتم رفع أول " + remaining + " صور فقط (الحد الأقصى 4 صور للمشروع)");
        }
        const files = selectedFiles.slice(0, remaining);
        try {
          for (let i = 0; i < files.length; i++) {
            showToast("جاري ضغط ورفع الصورة (" + (i + 1) + "/" + files.length + ")...");
            const url = await uploadMediaChunked(files[i]);
            if (activeProject.images.length < MAX_PHOTOS_PER_PROJECT) {
              activeProject.images.push(url);
            }
          }
          markProjectDirty();
          renderProjectEditor();
          showToast("تم رفع الصور بنجاح (" + activeProject.images.length + "/4)");
        } catch (err) {
          showToast(err.message, true);
        }
        return;
      }

      // Upload 1 Video with Strict <= 50s Duration Check + Real Progress Bar!
      if (e.target.id === "upload-proj-video" && e.target.files[0]) {
        const vidFile = e.target.files[0];
        const badge = document.getElementById("vid-duration-badge");
        const progBox = document.getElementById("vid-progress-box");
        const progFill = document.getElementById("vid-progress-fill");
        const progPct = document.getElementById("vid-progress-pct");

        try {
          showToast("جاري فحص مدة الفيديو...");
          const durationSec = await getVideoDurationSeconds(vidFile);

          if (durationSec > MAX_VIDEO_SECONDS) {
            if (badge) {
              badge.className = "vid-rule-badge is-err";
              badge.textContent = "مرفوض: مدة الفيديو " + durationSec + " ثانية — الحد الأقصى 50 ثانية فقط!";
            }
            e.target.value = "";
            showToast("عفواً، مدة الفيديو (" + durationSec + " ثانية) تتجاوز الحد المسموح (50 ثانية كحد أقصى)", true);
            return;
          }

          if (progBox) progBox.classList.remove("hidden");
          const url = await uploadMediaChunked(vidFile, function (pct) {
            if (progFill) progFill.style.width = pct + "%";
            if (progPct) progPct.textContent = pct + "%";
          });

          activeProject.video = url;
          activeProject.videoDuration = durationSec;
          markProjectDirty();
          renderProjectEditor();
          showToast("تم رفع فيديو المشروع (" + durationSec + " ثانية) بنجاح ✓");
        } catch (err) {
          if (progBox) progBox.classList.add("hidden");
          showToast(err.message, true);
        }
      }
    });

    /* ================= CUSTOMER LEADS INBOX EVENTS ================= */
    document.getElementById("leads-filter-bar").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-lfilter]");
      if (!btn) return;
      leadsFilter = btn.getAttribute("data-lfilter");
      document.querySelectorAll("#leads-filter-bar .lf-btn").forEach(function (b) {
        b.classList.toggle("is-active", b === btn);
      });
      renderLeadsPane();
    });

    document.getElementById("refresh-leads-btn").addEventListener("click", function () {
      loadLeadsInbox(false);
    });

    document.getElementById("leads-list-container").addEventListener("click", async function (e) {
      const toggleBtn = e.target.closest("[data-lead-toggle]");
      if (toggleBtn) {
        const id = Number(toggleBtn.getAttribute("data-lead-toggle"));
        const nextStatus = toggleBtn.getAttribute("data-lead-next");
        try {
          await fetch("/api/leads/status", {
            method: "POST",
            headers: authHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ id: id, status: nextStatus })
          });
          await loadLeadsInbox(true);
        } catch (_) {}
        return;
      }

      const delBtn = e.target.closest("[data-lead-del]");
      if (delBtn) {
        if (!confirm("هل تريد حذف هذا الطلب؟")) return;
        const id = Number(delBtn.getAttribute("data-lead-del"));
        try {
          await fetch("/api/leads/status", {
            method: "POST",
            headers: authHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ id: id, action: "delete" })
          });
          await loadLeadsInbox(true);
          showToast("تم حذف الطلب");
        } catch (_) {}
      }
    });

    /* ================= DIVISIONS & WORKS GALLERY EVENTS ================= */
    document.getElementById("divisions-list").addEventListener("click", function (e) {
      const card = e.target.closest("[data-sel-div]");
      if (!card) return;
      selectedDivIndex = parseInt(card.getAttribute("data-sel-div"), 10) || 0;
      renderDivisionsPane();
    });

    document.getElementById("add-division-btn").addEventListener("click", function () {
      if (!Array.isArray(metaData.divisions)) metaData.divisions = [];
      const num = String(metaData.divisions.length + 1).padStart(2, "0");
      metaData.divisions.push({
        id: "div-" + Date.now(),
        num: num,
        tagAr: "قسم متخصص",
        tagEn: "Specialized Division",
        titleAr: "قسم جديد " + num,
        titleEn: "New Division " + num,
        summaryAr: "وصف مختصر لأعمال القسم...",
        summaryEn: "Brief overview of division works...",
        cover: "",
        works: []
      });
      selectedDivIndex = metaData.divisions.length - 1;
      markMetaDirty();
      refreshKpis();
      renderDivisionsPane();
    });

    const divEditor = document.getElementById("division-editor");
    divEditor.addEventListener("input", function (e) {
      const d = metaData.divisions[selectedDivIndex];
      if (!d) return;
      const df = e.target.getAttribute("data-dfield");
      if (df) {
        d[df] = e.target.value;
        if (df === "titleAr") {
          const num = String(selectedDivIndex + 1).padStart(2, "0");
          const h2 = divEditor.querySelector(".card-head h2");
          if (h2) h2.textContent = "القسم " + num + " — " + d.titleAr;
          const rt = document.querySelector("#divisions-list .rail-card.is-selected .rail-title span");
          if (rt) rt.textContent = num + " — " + d.titleAr;
        }
        return;
      }
      const wf = e.target.getAttribute("data-wfield");
      if (wf && d.works) {
        const wi = parseInt(e.target.getAttribute("data-widx"), 10);
        if (d.works[wi]) d.works[wi][wf] = e.target.value;
      }
    });

    divEditor.addEventListener("click", function (e) {
      const d = metaData.divisions[selectedDivIndex];
      if (!d) return;

      if (e.target.closest("#del-div-btn")) {
        if (!confirm("هل تريد حذف هذا القسم؟")) return;
        metaData.divisions.splice(selectedDivIndex, 1);
        selectedDivIndex = Math.max(0, selectedDivIndex - 1);
        markMetaDirty();
        refreshKpis();
        renderDivisionsPane();
        return;
      }

      if (e.target.closest("#add-work-btn")) {
        if (!Array.isArray(d.works)) d.works = [];
        d.works.unshift({
          id: "w-" + Date.now(),
          titleAr: "نموذج عمل منفذ",
          titleEn: "Executed Work Sample",
          locAr: "القاهرة",
          locEn: "Cairo",
          specAr: "تفاصيل الخامات والقطاعات",
          specEn: "Profile & glazing specifications",
          image: d.cover || ""
        });
        markMetaDirty();
        refreshKpis();
        renderDivisionsPane();
        return;
      }

      const delW = e.target.closest("[data-del-work]");
      if (delW && d.works) {
        const wi = parseInt(delW.getAttribute("data-del-work"), 10);
        d.works.splice(wi, 1);
        markMetaDirty();
        refreshKpis();
        renderDivisionsPane();
      }
    });

    divEditor.addEventListener("change", async function (e) {
      const d = metaData.divisions[selectedDivIndex];
      if (!d) return;

      if (e.target.id === "upload-div-cover" && e.target.files[0]) {
        try {
          showToast("جاري ضغط ورفع صورة الغلاف...");
          d.cover = await uploadMediaChunked(e.target.files[0]);
          markMetaDirty();
          renderDivisionsPane();
          showToast("تم رفع صورة الغلاف بنجاح");
        } catch (err) {
          showToast(err.message, true);
        }
        return;
      }

      const wAttr = e.target.getAttribute("data-upload-work");
      if (wAttr !== null && e.target.files[0] && d.works) {
        const wi = parseInt(wAttr, 10);
        try {
          showToast("جاري ضغط ورفع صورة العمل...");
          const url = await uploadMediaChunked(e.target.files[0]);
          if (d.works[wi]) d.works[wi].image = url;
          markMetaDirty();
          renderDivisionsPane();
          showToast("تم رفع صورة العمل بنجاح");
        } catch (err) {
          showToast(err.message, true);
        }
      }
    });

    /* ================= SERVICES ACCORDION EVENTS ================= */
    document.getElementById("add-service-btn").addEventListener("click", function () {
      if (!Array.isArray(metaData.services)) metaData.services = [];
      const num = String(metaData.services.length + 1).padStart(2, "0");
      metaData.services.push({
        id: "svc-" + Date.now(),
        num: num,
        titleAr: "خدمة هندسية جديدة",
        titleEn: "New Engineering Service",
        descAr: "وصف تفصيلي للخدمة...",
        descEn: "Detailed service description..."
      });
      openSvcIndex = metaData.services.length - 1;
      markMetaDirty();
      refreshKpis();
      renderServicesPane();
    });

    const svcList = document.getElementById("services-editor-list");
    svcList.addEventListener("click", function (e) {
      const delBtn = e.target.closest("[data-del-svc]");
      if (delBtn) {
        e.stopPropagation();
        const si = parseInt(delBtn.getAttribute("data-del-svc"), 10);
        metaData.services.splice(si, 1);
        metaData.services.forEach(function (s, idx) { s.num = String(idx + 1).padStart(2, "0"); });
        markMetaDirty();
        refreshKpis();
        renderServicesPane();
        return;
      }
      const head = e.target.closest("[data-toggle-svc]");
      if (head) {
        const idx = parseInt(head.getAttribute("data-toggle-svc"), 10);
        openSvcIndex = openSvcIndex === idx ? -1 : idx;
        renderServicesPane();
      }
    });

    svcList.addEventListener("input", function (e) {
      const si = parseInt(e.target.getAttribute("data-sidx"), 10);
      const sf = e.target.getAttribute("data-sfield");
      if (!isNaN(si) && sf && metaData.services[si]) {
        metaData.services[si][sf] = e.target.value;
        if (sf === "titleAr") {
          const lbl = document.getElementById("svc-head-lbl-" + si);
          if (lbl) lbl.textContent = e.target.value || "خدمة جديدة";
        }
      }
    });

    /* ================= SECURITY & FULL BACKUP EXPORT ================= */
    document.getElementById("change-pw-btn").addEventListener("click", async function () {
      const newPassword = document.getElementById("new-admin-pw").value.trim();
      if (newPassword.length < 4) {
        showToast("أدخل كلمة مرور من 4 خانات على الأقل", true);
        return;
      }
      if (!serverOnline) {
        showToast("تغيير كلمة المرور يتطلب الاتصال بالسيرفر", true);
        return;
      }
      try {
        const res = await fetch("/api/password", {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ newPassword: newPassword })
        });
        const out = await res.json();
        if (!res.ok || !out.ok) throw new Error(out.error || "فشل التحديث");
        document.getElementById("new-admin-pw").value = "";
        showToast("تم تحديث كلمة المرور بنجاح");
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.getElementById("export-datajs-btn").addEventListener("click", async function () {
      collectAboutForm();
      collectContactForm();
      let allProjects = projItems;
      if (serverOnline) {
        try {
          const all = [];
          let pg = 1;
          while (pg <= 100) {
            const r = await fetch("/api/projects?page=" + pg + "&limit=60");
            if (!r.ok) break;
            const d = await r.json();
            if (!d.ok || !d.items || !d.items.length) break;
            all.push.apply(all, d.items);
            if (!d.hasMore) break;
            pg++;
          }
          if (all.length) allProjects = all;
        } catch (_) {}
      }
      const backupObj = Object.assign({}, metaData, {
        exportedAt: new Date().toISOString(),
        projectsCount: allProjects.length,
        projects: allProjects
      });
      const blob = new Blob([JSON.stringify(backupObj, null, 2)], { type: "application/json;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "elbatoul-backup-" + new Date().toISOString().slice(0, 10) + ".json";
      a.click();
      URL.revokeObjectURL(a.href);
      showToast("تم تنزيل النسخة الاحتياطية بنجاح (" + allProjects.length + " مشروع)");
    });

    document.getElementById("logout-btn").addEventListener("click", function () {
      localStorage.removeItem("elbatoul_admin_token");
      authToken = "";
      if (serverOnline) document.getElementById("login-screen").classList.remove("hidden");
      else showToast("تم مسح جلسة الدخول");
    });
  }

  bindEvents();
  checkServerAndLoad();
})();
