/* ==========================================================================
   EL-BATOUL BOLD DUAL-TONE 3D KINETIC CONTROLLER (v5)
   - Paginated SQLite/PHP API Integration for 500+ Executed Projects
   - Strictly Max 4 Photos + 1 Video (<= 50s) per Project
   - Real-Time 3D Perspective Tilt & Cursor Spotlight Glare on Cards & Hero
   - Saves Customer Quote Requests Directly into Admin Leads Inbox + WhatsApp
   ========================================================================== */
(function () {
  "use strict";

  let META = window.ELBATOUL_DATA || {};
  let serverConnected = false;

  const HERO_MS = 5800;
  const PAGE_SIZE = 9; // 3 rows of 3 projects side-by-side!

  const state = {
    lang: (function () {
      try {
        const q = new URLSearchParams(window.location.search).get("lang");
        if (q === "ar" || q === "en") return q;
        return localStorage.getItem("elbatoul_lang") === "en" ? "en" : "ar";
      } catch (_) {
        return "ar";
      }
    })(),
    heroIdx: 0,
    heroTimer: null,
    completedProjectsTotal: 0,
    totalProjectsInDb: 0,
    loadedProjects: [],
    projPage: 1,
    projTotalMatching: 0,
    projHasMore: false,
    projCat: "all",
    projQuery: "",
    searchDebounce: null,
    activeDivId: null,
    activeProj: null,
    pmMode: "photos",
    pmIdx: 0
  };

  function isAr() { return state.lang === "ar"; }

  function t(path) {
    if (!META || !META.ui || !META.ui[state.lang]) return "";
    return path.split(".").reduce(function (acc, k) {
      return acc && acc[k] !== undefined ? acc[k] : "";
    }, META.ui[state.lang]);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normalizeUrl(u) {
    const raw = String(u || "").trim();
    if (!raw) return "";
    if (/^(https?:\/\/|mailto:|tel:|assets\/|\/|data:|blob:)/i.test(raw)) return raw;
    return "https://" + raw;
  }

  function cleanTel(p) { return String(p || "").replace(/[^\d+]/g, ""); }
  function cleanWa(p) { return String(p || "").replace(/[^\d]/g, ""); }

  function formatDuration(sec) {
    const s = Math.round(Number(sec || 0));
    if (!s || s <= 0) return "";
    const m = Math.floor(s / 60);
    const rem = String(s % 60).padStart(2, "0");
    return m + ":" + rem;
  }

  function fallbackSvg(label, code) {
    const safeL = esc(label || "EL-BATOUL").slice(0, 28);
    const safeC = esc(code || "01");
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 640">' +
      '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#112645"/><stop offset="100%" stop-color="#060E1B"/></linearGradient></defs>' +
      '<rect width="900" height="640" fill="url(#bg)"/>' +
      '<rect x="40" y="40" width="820" height="560" rx="20" fill="none" stroke="#F0BC5E" stroke-opacity="0.32" stroke-width="1.5"/>' +
      '<text x="72" y="124" fill="#F0BC5E" font-family="sans-serif" font-weight="800" font-size="38">' + safeC + "</text>" +
      '<text x="72" y="556" fill="#FFFFFF" font-family="sans-serif" font-weight="800" font-size="28">' + safeL + "</text>" +
      "</svg>";
    return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
  }

  window.__fb = function (img, label, code) {
    if (!img || img.dataset.fb) return;
    img.dataset.fb = "1";
    img.src = fallbackSvg(label, code);
  };

  /* ================= AUTOMATIC LIVE METRICS ================= */
  function computeMetrics() {
    const b = META.brand || {};
    const ab = META.about || {};
    const divisions = Array.isArray(META.divisions) ? META.divisions : [];

    const completedDb = serverConnected
      ? state.completedProjectsTotal
      : (Array.isArray(META.projects) ? META.projects.filter(function (p) { return p && p.completed !== false; }).length : 0);

    const offset = Number(b.previousProjectsOffset != null ? b.previousProjectsOffset : 0) || 0;
    const totalExecuted = completedDb + Math.max(0, offset);

    const rawClients = String(b.happyClientsCount != null ? b.happyClientsCount : "573").trim();
    const clientsNum = parseInt(rawClients.replace(/[^\d]/g, ""), 10) || 0;
    const clientsPlus = b.clientsPlus !== false || rawClients.indexOf("+") !== -1;

    const fYear = parseInt(String(ab.foundedYear || "2015").replace(/[^\d]/g, ""), 10) || 2015;
    let yearsNum = parseInt(String(b.yearsExperience || "11").replace(/[^\d]/g, ""), 10) || 11;
    if (b.autoYearsFromFounding !== false && fYear >= 1950 && fYear <= new Date().getFullYear()) {
      yearsNum = Math.max(1, new Date().getFullYear() - fYear);
    }

    return {
      foundedYear: ab.foundedYear || "2015",
      yearsNum: yearsNum,
      executedNum: totalExecuted,
      divisionsNum: divisions.length,
      clientsNum: clientsNum,
      clientsPlus: clientsPlus
    };
  }

  function animateNumbers(container) {
    (container || document).querySelectorAll("[data-count]").forEach(function (el) {
      const target = parseInt(el.getAttribute("data-count"), 10) || 0;
      const prefix = el.getAttribute("data-prefix") || "";
      const dur = 850;
      const t0 = performance.now();
      function tick(now) {
        const p = Math.min(1, (now - t0) / dur);
        const eased = 1 - Math.pow(1 - p, 3);
        const cur = Math.round(target * eased);
        el.innerHTML = (prefix ? "<em>" + esc(prefix) + "</em>" : "") + cur;
        if (p < 1) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  }

  /* ================= 3D INTERACTIVE TILT & GLARE ENGINE ================= */
  function attach3DTiltCards(root) {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    (root || document).querySelectorAll(".div-3d-card, .proj-3d-card").forEach(function (card) {
      if (card.dataset.tiltBound) return;
      card.dataset.tiltBound = "1";

      card.addEventListener("mousemove", function (e) {
        if (window.innerWidth < 1080) return;
        const rect = card.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const rx = ((y / rect.height) - 0.5) * -9;
        const ry = ((x / rect.width) - 0.5) * 9;
        card.style.setProperty("--mx", x.toFixed(0) + "px");
        card.style.setProperty("--my", y.toFixed(0) + "px");
        card.style.transform = "perspective(900px) rotateX(" + rx.toFixed(2) + "deg) rotateY(" + ry.toFixed(2) + "deg) translateY(-6px)";
      });

      card.addEventListener("mouseleave", function () {
        card.style.transform = "";
      });
    });
  }

  function bindHero3DRig() {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const hero = document.getElementById("hero-banner");
    const rig = document.getElementById("hero-3d-rig");
    if (!hero || !rig) return;

    hero.addEventListener("mousemove", function (e) {
      if (window.innerWidth < 1080) return;
      const r = hero.getBoundingClientRect();
      const nx = ((e.clientX - r.left) / r.width) - 0.5;
      const ny = ((e.clientY - r.top) / r.height) - 0.5;
      rig.style.transform = "rotateY(" + (nx * 10).toFixed(2) + "deg) rotateX(" + (-ny * 8).toFixed(2) + "deg)";
    });
    hero.addEventListener("mouseleave", function () {
      rig.style.transform = "";
    });
  }

  /* ================= STATIC LABELS ================= */
  function applyStaticLabels() {
    const html = document.documentElement;
    html.lang = state.lang;
    html.dir = isAr() ? "rtl" : "ltr";

    const b = META.brand || {};
    const brandName = (isAr() ? b.nameAr : b.nameEn) || "البتول لأعمال الألوميتال";
    const slogan = (isAr() ? b.sloganAr : b.sloganEn) || "";
    document.title = brandName + " | " + slogan;

    document.getElementById("header-brand-name").textContent = brandName;
    document.getElementById("header-brand-sub").textContent = isAr()
      ? "أنظمة الألومنيوم والواجهات المعمارية"
      : "ARCHITECTURAL SYSTEMS";

    document.getElementById("lang-toggle").textContent = isAr() ? "EN" : "عربي";
    document.getElementById("mobile-lang-btn").textContent = isAr() ? "Switch to English" : "التبديل إلى العربية";

    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      const key = el.getAttribute("data-i18n");
      let val = t(key);
      if (key === "nav.divisions") val = isAr() ? "الأقسام" : "Divisions";
      else if (key === "nav.projects") val = isAr() ? "المشاريع المنفذة" : "Executed Projects";
      else if (key === "nav.showroom") val = isAr() ? "تواصل معنا" : "Contact Us";
      else if (key === "nav.about" && !val) val = isAr() ? "عن الشركة" : "About Us";
      if (val) el.textContent = val;
    });

    document.getElementById("hero-btn-primary").textContent = isAr() ? "استعراض الأقسام" : "Explore Divisions";
    document.getElementById("hero-btn-secondary").textContent = isAr() ? "المشاريع المنفذة" : "Executed Projects";
    document.getElementById("div-tag-label").textContent = isAr() ? "أقسام الشركة المتخصصة" : "SPECIALIZED DIVISIONS";
    document.getElementById("projects-sub-dynamic").textContent = isAr()
      ? "تصفح مشاريعنا المنفذة بالصور التوثيقية (4 صور لكل مشروع) والفيديو الميداني."
      : "Browse our executed developments documented with photo galleries (4 photos) and site video.";

    const searchInput = document.getElementById("project-search");
    if (searchInput) searchInput.placeholder = isAr() ? "ابحث في المشاريع بالاسم أو المنطقة..." : "Search projects by name or city...";

    document.getElementById("load-more-txt").textContent = isAr()
      ? "عرض المزيد من المشاريع المنفذة"
      : "Load More Executed Projects";

    document.getElementById("uf-kicker").textContent = isAr()
      ? "جميع قنوات التواصل الرسمية في مكان واحد"
      : "ALL OFFICIAL CONTACT CHANNELS IN ONE PLACE";
    document.getElementById("uf-sub").textContent = isAr()
      ? "تواصل معنا مباشرة عبر الواتساب، الموبايل، الخط الأرضي، الجيميل، أو تابعنا على منصات السوشيال ميديا"
      : "Connect directly via WhatsApp, mobile lines, landline, Gmail, or follow our official platforms";

    document.getElementById("footer-name").textContent = brandName;
    document.getElementById("footer-slogan").textContent = slogan;
    document.getElementById("footer-copy-brand").textContent = brandName;
  }

  /* ================= 1. HERO & OVERLAPPING STATS ================= */
  function getHeroSlides() {
    return (META.divisions || []).slice(0, 6);
  }

  function restartLaser() {
    const laser = document.getElementById("hero-laser");
    if (!laser) return;
    laser.style.transition = "none";
    laser.style.width = "0%";
    void laser.offsetWidth;
    laser.style.transition = "width " + HERO_MS + "ms linear";
    laser.style.width = "100%";
  }

  function updateHeroCaption() {
    const slides = getHeroSlides();
    if (!slides.length) return;
    const d = slides[state.heroIdx] || slides[0];
    const total = String((META.divisions || []).length).padStart(2, "0");
    document.getElementById("hero-active-num").textContent = (d.num || "01") + " / " + total;
    document.getElementById("hero-active-title").textContent = isAr() ? d.titleAr : (d.titleEn || d.titleAr);
    document.getElementById("hero-open-div").setAttribute("data-div", d.id);
    restartLaser();
  }

  function renderHeroAndStats() {
    const m = computeMetrics();
    document.getElementById("hero-overline").textContent = isAr()
      ? "تأسست عام " + m.foundedYear + "  •  القاهرة، مصر"
      : "ESTABLISHED " + m.foundedYear + "  •  CAIRO, EGYPT";

    document.getElementById("hero-float-clients").textContent = (m.clientsPlus ? "+" : "") + m.clientsNum;
    document.getElementById("hero-float-clients-lbl").textContent = isAr() ? "عميل يثق بنا" : "Trusted Clients";

    const slides = getHeroSlides();
    if (state.heroIdx >= slides.length) state.heroIdx = 0;

    document.getElementById("hero-slides").innerHTML = slides
      .map(function (s, idx) {
        const title = isAr() ? s.titleAr : (s.titleEn || s.titleAr);
        const src = s.cover || fallbackSvg(title, s.num);
        const act = idx === state.heroIdx ? " is-active" : "";
        return (
          '<div class="hero-slide-item' + act + '">' +
            '<img src="' + esc(src) + '" alt="' + esc(title) + '" onerror="window.__fb(this,\'' + esc(title) + '\',\'' + esc(s.num) + '\')" />' +
          "</div>"
        );
      })
      .join("");

    document.getElementById("hero-dots").innerHTML = slides
      .map(function (_, idx) {
        const act = idx === state.heroIdx ? " is-active" : "";
        return '<button type="button" class="s-dot' + act + '" data-hdot="' + idx + '" aria-label="Slide ' + (idx + 1) + '"></button>';
      })
      .join("");

    updateHeroCaption();

    const statsItems = [
      { n: m.executedNum, p: "+", lbl: isAr() ? "مشروع منفذ" : "Executed Projects" },
      { n: m.clientsNum, p: m.clientsPlus ? "+" : "", lbl: isAr() ? "عميل يثق بنا" : "Trusted Clients" },
      { n: m.divisionsNum, p: "", lbl: isAr() ? "قسم متخصص" : "Specialized Divisions" },
      { n: m.yearsNum, p: "+", lbl: isAr() ? "عاماً من الخبرة" : "Years of Experience" }
    ];

    const bar = document.getElementById("hero-stats-bar");
    bar.innerHTML = statsItems
      .map(function (it) {
        return (
          '<div class="stat-cell">' +
            '<strong class="stat-val" data-count="' + it.n + '" data-prefix="' + esc(it.p) + '">' +
              (it.p ? "<em>" + esc(it.p) + "</em>" : "") + it.n +
            "</strong>" +
            '<span class="stat-name">' + esc(it.lbl) + "</span>" +
          "</div>"
        );
      })
      .join("");

    animateNumbers(bar);
  }

  function switchHeroSlide(nextIdx) {
    const slides = getHeroSlides();
    if (!slides.length) return;
    state.heroIdx = (nextIdx + slides.length) % slides.length;

    document.querySelectorAll("#hero-slides .hero-slide-item").forEach(function (el, i) {
      el.classList.toggle("is-active", i === state.heroIdx);
    });
    document.querySelectorAll("#hero-dots .s-dot").forEach(function (el, i) {
      el.classList.toggle("is-active", i === state.heroIdx);
    });
    updateHeroCaption();
  }

  function startHeroAutoplay() {
    clearInterval(state.heroTimer);
    state.heroTimer = setInterval(function () {
      switchHeroSlide(state.heroIdx + 1);
    }, HERO_MS);
  }

  function renderRibbon() {
    const list = META.divisions || [];
    const doubled = list.concat(list);
    document.getElementById("ribbon-track").innerHTML = doubled
      .map(function (d) {
        const title = isAr() ? d.titleAr : (d.titleEn || d.titleAr);
        return '<span class="ribbon-item">' + esc(title) + '</span><span class="ribbon-dot"></span>';
      })
      .join("");
  }

  /* ================= 2. ABOUT ================= */
  function renderAbout() {
    const ab = META.about || {};
    const title = (isAr() ? ab.titleAr : (ab.titleEn || ab.titleAr)) || "عن شركة البتول";

    document.getElementById("about-founded-badge").textContent = isAr()
      ? (ab.foundedBadgeAr || "تأسست الشركة عام")
      : (ab.foundedBadgeEn || "ESTABLISHED IN");
    document.getElementById("about-founded-year").textContent = ab.foundedYear || "2015";
    document.getElementById("about-title").textContent = title;

    const bio = isAr() ? ab.bioAr : (ab.bioEn || ab.bioAr);
    const lines = String(bio || "").split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
    document.getElementById("about-bio").innerHTML = lines.map(function (p) { return "<p>" + esc(p) + "</p>"; }).join("");

    const vBody = isAr() ? ab.visionAr : (ab.visionEn || ab.visionAr);
    const vWrap = document.getElementById("about-vision-wrap");
    if (vBody && String(vBody).trim()) {
      vWrap.classList.remove("hidden");
      document.getElementById("about-vision-title").textContent = isAr() ? ab.visionTitleAr : (ab.visionTitleEn || ab.visionTitleAr);
      document.getElementById("about-vision-body").textContent = vBody;
    } else {
      vWrap.classList.add("hidden");
    }

    const img = document.getElementById("about-img");
    img.dataset.fb = "";
    img.onerror = function () { window.__fb(img, title, ab.foundedYear || "2015"); };
    img.src = ab.image || fallbackSvg(title, ab.foundedYear || "2015");
    img.alt = title;
  }

  /* ================= 3. 12 3D-TILT DIVISIONS ================= */
  function renderDivisions() {
    const list = META.divisions || [];
    const exploreTxt = isAr() ? "استعراض الأعمال" : "View Works";
    const unitTxt = isAr() ? "أعمال" : "Works";
    const arrowSvg = '<svg class="dir-flip" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';

    const grid = document.getElementById("divisions-grid");
    grid.innerHTML = list
      .map(function (d, idx) {
        const num = d.num || String(idx + 1).padStart(2, "0");
        const title = isAr() ? d.titleAr : (d.titleEn || d.titleAr);
        const tag = isAr() ? d.tagAr : (d.tagEn || d.tagAr);
        const count = Array.isArray(d.works) ? d.works.length : 0;
        const cover = d.cover || fallbackSvg(title, num);

        return (
          '<article class="div-3d-card reveal is-visible" data-div-id="' + esc(d.id) + '" tabindex="0" role="button">' +
            '<img src="' + esc(cover) + '" alt="' + esc(title) + '" loading="lazy" decoding="async" onerror="window.__fb(this,\'' + esc(title) + '\',\'' + esc(num) + '\')" />' +
            '<div class="div-top-badges">' +
              '<span class="div-idx-gold">' + esc(num) + "</span>" +
              '<span class="div-cnt-glass">' + count + " " + esc(unitTxt) + "</span>" +
            "</div>" +
            '<div class="div-caption">' +
              "<small>" + esc(tag) + "</small>" +
              "<h3>" + esc(title) + "</h3>" +
              '<span class="div-cta-line"><span>' + esc(exploreTxt) + "</span>" + arrowSvg + "</span>" +
            "</div>" +
          "</article>"
        );
      })
      .join("");

    attach3DTiltCards(grid);
  }

  function openDivisionAlbum(divId) {
    const d = (META.divisions || []).find(function (x) { return x.id === divId; }) || META.divisions[0];
    if (!d) return;
    state.activeDivId = d.id;

    document.getElementById("dm-pills").innerHTML = (META.divisions || [])
      .map(function (item, i) {
        const num = item.num || String(i + 1).padStart(2, "0");
        const nm = isAr() ? item.titleAr : (item.titleEn || item.titleAr);
        const act = item.id === d.id ? " is-active" : "";
        return '<button type="button" class="album-tab' + act + '" data-dm-switch="' + esc(item.id) + '">' + esc(num + " • " + nm) + "</button>";
      })
      .join("");

    document.getElementById("dm-tag").textContent = (d.num || "01") + " — " + (isAr() ? d.tagAr : (d.tagEn || d.tagAr));
    document.getElementById("dm-title").textContent = isAr() ? d.titleAr : (d.titleEn || d.titleAr);
    document.getElementById("dm-summary").textContent = isAr() ? d.summaryAr : (d.summaryEn || d.summaryAr);

    const works = Array.isArray(d.works) ? d.works : [];
    document.getElementById("dm-count").textContent = works.length + " " + (isAr() ? "أعمال معروضة" : "Works");

    const grid = document.getElementById("dm-works");
    if (!works.length) {
      grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">' + esc(t("divisions.drawerEmpty")) + "</div>";
    } else {
      grid.innerHTML = works
        .map(function (w, idx) {
          const wt = isAr() ? w.titleAr : (w.titleEn || w.titleAr);
          const wl = isAr() ? w.locAr : (w.locEn || w.locAr);
          const ws = isAr() ? w.specAr : (w.specEn || w.specAr);
          const src = w.image || d.cover || fallbackSvg(wt, String(idx + 1).padStart(2, "0"));
          return (
            '<article class="work-card">' +
              '<div class="work-photo" data-zoom="' + esc(src) + '" data-cap="' + esc(wt) + '">' +
                '<img src="' + esc(src) + '" alt="' + esc(wt) + '" loading="lazy" onerror="window.__fb(this,\'' + esc(wt) + '\',\'W\')" />' +
              "</div>" +
              '<div class="work-meta">' +
                (wl ? "<small>" + esc(wl) + "</small>" : "") +
                "<h4>" + esc(wt) + "</h4>" +
                "<p>" + esc(ws) + "</p>" +
              "</div>" +
            "</article>"
          );
        })
        .join("");
    }

    document.getElementById("division-modal").classList.remove("hidden");
    document.body.classList.add("no-scroll");
  }

  function closeDivisionAlbum() {
    document.getElementById("division-modal").classList.add("hidden");
    document.body.classList.remove("no-scroll");
  }

  /* ================= 4. SERVICES ================= */
  function renderServices() {
    const list = META.services || [];
    document.getElementById("services-grid").innerHTML = list
      .map(function (s, idx) {
        const num = s.num || String(idx + 1).padStart(2, "0");
        const title = isAr() ? s.titleAr : (s.titleEn || s.titleAr);
        const desc = isAr() ? s.descAr : (s.descEn || s.descAr);
        return (
          '<article class="svc-3d-card reveal is-visible">' +
            '<span class="svc-num-badge">' + esc(num) + "</span>" +
            "<h3>" + esc(title) + "</h3>" +
            "<p>" + esc(desc) + "</p>" +
          "</article>"
        );
      })
      .join("");
  }

  /* ================= 5. PAGINATED 500+ PROJECTS (4 PHOTOS + <=50S VIDEO) ================= */
  function getSafeImages(p) {
    const arr = Array.isArray(p.images) ? p.images.filter(Boolean).slice(0, 4) : [];
    if (!arr.length) arr.push(fallbackSvg(isAr() ? p.titleAr : p.titleEn, "P"));
    return arr;
  }

  function renderProjectFilters() {
    const cats = META.projectCategories || [{ id: "all", labelAr: "كل المشاريع", labelEn: "All Projects" }];
    document.getElementById("project-filters").innerHTML = cats
      .map(function (c) {
        const act = c.id === state.projCat ? " is-active" : "";
        const lbl = isAr() ? c.labelAr : c.labelEn;
        return '<button type="button" class="f-pill' + act + '" data-pcat="' + esc(c.id) + '">' + esc(lbl) + "</button>";
      })
      .join("");
  }

  async function queryProjectsPage(page, append) {
    state.projPage = page;

    if (serverConnected) {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(PAGE_SIZE),
          category: state.projCat,
          q: state.projQuery
        });
        const res = await fetch("/api/projects?" + params.toString(), { cache: "no-store" });
        if (res.ok) {
          const out = await res.json();
          if (out && out.ok) {
            state.loadedProjects = append ? state.loadedProjects.concat(out.items) : out.items;
            state.projTotalMatching = out.total;
            state.projHasMore = out.hasMore;
            if (typeof out.completedTotal === "number") {
              state.completedProjectsTotal = out.completedTotal;
            }
            renderLoadedProjectsDom();
            return;
          }
        }
      } catch (_) {}
    }

    // Fallback static pagination on META.projects
    const all = Array.isArray(META.projects) ? META.projects : [];
    const q = state.projQuery.trim().toLowerCase();
    const filtered = all.filter(function (p) {
      if (state.projCat !== "all" && p.category !== state.projCat) return false;
      if (!q) return true;
      return [p.titleAr, p.titleEn, p.locationAr, p.locationEn, p.divisionsAr, p.sectorAr].join(" ").toLowerCase().indexOf(q) !== -1;
    });
    state.projTotalMatching = filtered.length;
    state.loadedProjects = filtered.slice(0, page * PAGE_SIZE);
    state.projHasMore = state.loadedProjects.length < filtered.length;
    renderLoadedProjectsDom();
  }

  function renderLoadedProjectsDom() {
    renderProjectFilters();
    const grid = document.getElementById("projects-grid");
    const empty = document.getElementById("projects-empty");
    const moreWrap = document.getElementById("projects-more-wrap");
    const showLbl = document.getElementById("projects-showing-lbl");

    if (!state.loadedProjects.length) {
      grid.innerHTML = "";
      moreWrap.classList.add("hidden");
      empty.textContent = isAr() ? "لا توجد مشاريع مطابقة لبحثك الحالي." : "No matching projects found.";
      empty.classList.remove("hidden");
      return;
    }
    empty.classList.add("hidden");

    const openTxt = isAr() ? "مشاهدة التفاصيل والفيديو" : "View Photos & Video";
    const photosTxt = isAr() ? "صور" : "Photos";
    const vidTxt = isAr() ? "فيديو" : "Video";
    const pinTxt = isAr() ? "★ مشروع مميز" : "★ Featured";
    const arrowSvg = '<svg class="dir-flip" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';

    grid.innerHTML = state.loadedProjects
      .map(function (p, i) {
        const imgs = getSafeImages(p);
        const hasVid = Boolean(p.video && String(p.video).trim());
        const durTxt = formatDuration(p.videoDuration);
        const title = isAr() ? p.titleAr : (p.titleEn || p.titleAr);
        const loc = isAr() ? p.locationAr : (p.locationEn || p.locationAr);
        const scope = isAr() ? p.divisionsAr : (p.divisionsEn || p.divisionsAr);

        return (
          '<article class="proj-3d-card reveal is-visible" data-proj-idx="' + i + '" tabindex="0" role="button">' +
            '<div class="proj-media">' +
              '<img src="' + esc(imgs[0]) + '" alt="' + esc(title) + '" loading="lazy" decoding="async" onerror="window.__fb(this,\'' + esc(title) + '\',\'P\')" />' +
              (p.pinned ? '<span class="proj-pinned-tag">' + esc(pinTxt) + "</span>" : "") +
              '<div class="proj-badges-row">' +
                '<span class="p-badge">' + imgs.length + " " + esc(photosTxt) + "</span>" +
                (hasVid ? '<span class="p-badge vid">▶ ' + esc(vidTxt) + (durTxt ? " • " + durTxt : "") + "</span>" : "") +
              "</div>" +
            "</div>" +
            '<div class="proj-content">' +
              '<span class="proj-city">' + esc(loc) + "</span>" +
              "<h3>" + esc(title) + "</h3>" +
              '<p class="proj-divs">' + esc(scope) + "</p>" +
              '<div class="proj-foot"><span>' + esc(openTxt) + "</span>" + arrowSvg + "</div>" +
            "</div>" +
          "</article>"
        );
      })
      .join("");

    attach3DTiltCards(grid);

    showLbl.textContent = isAr()
      ? "يتم عرض " + state.loadedProjects.length + " من إجمالي " + state.projTotalMatching + " مشروع"
      : "Showing " + state.loadedProjects.length + " of " + state.projTotalMatching + " projects";

    if (state.projHasMore) {
      moreWrap.classList.remove("hidden");
    } else {
      moreWrap.classList.toggle("hidden", state.projTotalMatching <= PAGE_SIZE);
      document.getElementById("projects-load-more-btn").classList.toggle("hidden", !state.projHasMore);
    }
    if (state.projHasMore) {
      document.getElementById("projects-load-more-btn").classList.remove("hidden");
    }
  }

  function buildVideoPlayer(url) {
    const raw = String(url || "").trim();
    if (!raw) return "";
    const yt = raw.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (yt) {
      return '<iframe src="https://www.youtube.com/embed/' + yt[1] + '?autoplay=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>';
    }
    return '<video controls autoplay playsinline preload="metadata"><source src="' + esc(raw) + '" /></video>';
  }

  function updateProjectModal() {
    const p = state.activeProj;
    if (!p) return;
    const imgs = getSafeImages(p);
    const hasVid = Boolean(p.video && String(p.video).trim());

    if (state.pmIdx >= imgs.length) state.pmIdx = 0;
    if (state.pmIdx < 0) state.pmIdx = imgs.length - 1;

    const tabP = document.getElementById("pm-tab-photos");
    const tabV = document.getElementById("pm-tab-video");
    const stageP = document.getElementById("pm-photo-stage");
    const stageV = document.getElementById("pm-video-stage");
    const thumbs = document.getElementById("pm-thumbs");

    tabP.textContent = (isAr() ? "معرض الصور" : "Photos") + " (" + imgs.length + "/4)";
    const dur = formatDuration(p.videoDuration);
    tabV.textContent = (isAr() ? "فيديو المشروع" : "Video") + (dur ? " (" + dur + ")" : "");

    if (hasVid) tabV.classList.remove("hidden");
    else {
      tabV.classList.add("hidden");
      state.pmMode = "photos";
    }

    tabP.classList.toggle("is-active", state.pmMode === "photos");
    tabV.classList.toggle("is-active", state.pmMode === "video");

    if (state.pmMode === "video" && hasVid) {
      stageP.classList.add("hidden");
      thumbs.classList.add("hidden");
      stageV.classList.remove("hidden");
      document.getElementById("pm-counter").textContent = dur || "VIDEO";
      stageV.innerHTML = buildVideoPlayer(p.video);
    } else {
      stageV.innerHTML = "";
      stageV.classList.add("hidden");
      stageP.classList.remove("hidden");
      thumbs.classList.remove("hidden");

      const title = isAr() ? p.titleAr : (p.titleEn || p.titleAr);
      const img = document.getElementById("pm-img");
      img.dataset.fb = "";
      img.onerror = function () { window.__fb(img, title, "P"); };
      img.src = imgs[state.pmIdx];
      img.alt = title;

      document.getElementById("pm-counter").textContent = (state.pmIdx + 1) + " / " + imgs.length;
      document.getElementById("pm-prev").classList.toggle("hidden", imgs.length <= 1);
      document.getElementById("pm-next").classList.toggle("hidden", imgs.length <= 1);

      thumbs.innerHTML = imgs
        .map(function (u, idx) {
          const act = idx === state.pmIdx ? " is-active" : "";
          return '<button type="button" class="pm-thumb' + act + '" data-pm-idx="' + idx + '"><img src="' + esc(u) + '" alt="" /></button>';
        })
        .join("");
    }
  }

  function openProjectModalByIndex(idx) {
    const p = state.loadedProjects[idx];
    if (!p) return;
    state.activeProj = p;
    state.pmMode = "photos";
    state.pmIdx = 0;

    document.getElementById("pm-sector").textContent = isAr() ? p.sectorAr : (p.sectorEn || p.sectorAr);
    document.getElementById("pm-title").textContent = isAr() ? p.titleAr : (p.titleEn || p.titleAr);
    document.getElementById("pm-loc").textContent = isAr() ? p.locationAr : (p.locationEn || p.locationAr);
    document.getElementById("pm-divs").textContent = isAr() ? p.divisionsAr : (p.divisionsEn || p.divisionsAr);
    document.getElementById("pm-desc").textContent = isAr() ? p.descAr : (p.descEn || p.descAr);

    updateProjectModal();
    document.getElementById("project-modal").classList.remove("hidden");
    document.body.classList.add("no-scroll");
  }

  function closeProjectModal() {
    document.getElementById("pm-video-stage").innerHTML = "";
    document.getElementById("project-modal").classList.add("hidden");
    state.activeProj = null;
    document.body.classList.remove("no-scroll");
  }

  /* ================= 6. SHOWROOM + UNIFIED FOOTER ================= */
  function resolveMapEmbed(rawInput) {
    const raw = String(rawInput || "").trim();
    if (!raw) return "";
    const ifr = raw.match(/src=["']([^"']+)["']/i);
    if (ifr) return ifr[1];
    if (raw.indexOf("/maps/embed") !== -1 || raw.indexOf("output=embed") !== -1) return raw;
    const coord = raw.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    if (coord) return "https://maps.google.com/maps?q=" + coord[1] + "," + coord[2] + "&z=16&output=embed";
    return raw;
  }

  function renderShowroomAndFooter() {
    const c = META.contact || {};

    document.getElementById("showroom-title").textContent = isAr()
      ? (c.showroomTitleAr || "المعرض والمقر الرئيسي")
      : (c.showroomTitleEn || "Main Showroom & Headquarters");
    document.getElementById("showroom-address").textContent = isAr()
      ? (c.showroomAddressAr || "")
      : (c.showroomAddressEn || "");
    document.getElementById("showroom-hours").textContent = isAr()
      ? (c.showroomHoursAr || "")
      : (c.showroomHoursEn || "");

    document.getElementById("showroom-map-btn").href = normalizeUrl(c.mapDirectUrl || "https://maps.google.com");
    const mapIframe = document.getElementById("showroom-map-iframe");
    const embedSrc = resolveMapEmbed(c.mapEmbedUrl);
    if (embedSrc && mapIframe.getAttribute("src") !== embedSrc) {
      mapIframe.setAttribute("src", embedSrc);
    }

    const sel = document.getElementById("inq-division");
    const prev = sel.value;
    sel.innerHTML = (META.divisions || [])
      .map(function (d) {
        return '<option value="' + esc(d.id) + '">' + esc((d.num || "") + " — " + (isAr() ? d.titleAr : (d.titleEn || d.titleAr))) + "</option>";
      })
      .join("");
    if (prev) sel.value = prev;

    const waDigits = cleanWa(c.whatsapp || c.mobile1);
    const waBtn = document.getElementById("uf-wa-btn");
    if (waDigits) {
      waBtn.href = "https://wa.me/" + waDigits;
      waBtn.classList.remove("hidden");
    } else {
      waBtn.classList.add("hidden");
    }

    const mobileSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg>';
    const phoneSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
    const mailSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>';

    const numItems = [];
    if (c.mobile1 && String(c.mobile1).trim()) numItems.push({ icon: mobileSvg, lbl: isAr() ? "موبايل 1" : "Mobile 1", val: c.mobile1, href: "tel:" + cleanTel(c.mobile1) });
    if (c.mobile2 && String(c.mobile2).trim()) numItems.push({ icon: mobileSvg, lbl: isAr() ? "موبايل 2" : "Mobile 2", val: c.mobile2, href: "tel:" + cleanTel(c.mobile2) });
    if (c.landline && String(c.landline).trim()) numItems.push({ icon: phoneSvg, lbl: isAr() ? "الخط الأرضي" : "Landline", val: c.landline, href: "tel:" + cleanTel(c.landline) });
    if (c.gmail && String(c.gmail).trim()) numItems.push({ icon: mailSvg, lbl: "Gmail", val: c.gmail.trim(), href: "mailto:" + c.gmail.trim() });

    document.getElementById("uf-numbers-grid").innerHTML = numItems
      .map(function (it) {
        return (
          '<a class="uf-num-item" href="' + esc(it.href) + '">' +
            '<span class="uf-num-icon">' + it.icon + "</span>" +
            '<span class="uf-num-text"><small>' + esc(it.lbl) + '</small><strong dir="ltr">' + esc(it.val) + "</strong></span>" +
          "</a>"
        );
      })
      .join("");

    const socials = [];
    if (waDigits) {
      socials.push({
        label: "WhatsApp",
        href: "https://wa.me/" + waDigits,
        icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12.03 2a9.95 9.95 0 0 0-8.49 15.17L2 22l4.98-1.49A9.96 9.96 0 1 0 12.03 2Zm5.8 14.12c-.24.68-1.42 1.3-1.97 1.38-.52.08-1.18.11-1.91-.12-.44-.14-1-.33-1.72-.64-3.02-1.31-4.99-4.37-5.14-4.57-.15-.2-1.23-1.64-1.23-3.12 0-1.49.78-2.22 1.06-2.52.27-.3.6-.38.8-.38h.58c.19 0 .44-.07.69.53.26.62.88 2.13.95 2.28.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.32.4-.45.54-.15.15-.31.32-.13.62.18.3.78 1.29 1.68 2.09 1.16 1.03 2.13 1.35 2.43 1.5.3.15.48.13.66-.08.18-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.28.1 1.74.82 2.04.97.3.15.5.22.58.35.07.12.07.72-.17 1.4Z"/></svg>'
      });
    }
    if (c.facebook && String(c.facebook).trim()) {
      socials.push({ label: "Facebook", href: normalizeUrl(c.facebook), icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 9H16V6h-2.5C11.57 6 10 7.57 10 9.5V11H8v3h2v7h3v-7h2.3l.7-3h-3V9.5c0-.28.22-.5.5-.5Z"/></svg>' });
    }
    if (c.instagram && String(c.instagram).trim()) {
      socials.push({ label: "Instagram", href: normalizeUrl(c.instagram), icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>' });
    }
    if (c.tiktok && String(c.tiktok).trim()) {
      socials.push({ label: "TikTok", href: normalizeUrl(c.tiktok), icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5c-1.42 0-2.6-1.16-2.6-2.6 0-1.72 1.66-3.01 3.37-2.48V9.66c-3.45-.46-6.47 2.22-6.47 5.64 0 3.33 2.76 5.7 5.69 5.7 3.14 0 5.69-2.55 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3s-1.88.09-3.24-1.48Z"/></svg>' });
    }
    if (c.gmail && String(c.gmail).trim()) {
      socials.push({ label: "Gmail", href: "mailto:" + c.gmail.trim(), mail: true, icon: mailSvg });
    }

    document.getElementById("uf-socials-list").innerHTML = socials
      .map(function (s) {
        const tgt = s.mail ? "" : ' target="_blank" rel="noopener noreferrer"';
        return '<a class="uf-soc-btn" href="' + esc(s.href) + '"' + tgt + ">" + s.icon + "<span>" + esc(s.label) + "</span></a>";
      })
      .join("");
  }

  /* ================= ZOOM ================= */
  function openZoom(src, cap) {
    document.getElementById("zoom-img").src = src;
    document.getElementById("zoom-caption").textContent = cap || "";
    document.getElementById("zoom-modal").classList.remove("hidden");
  }
  function closeZoom() {
    document.getElementById("zoom-modal").classList.add("hidden");
    document.getElementById("zoom-img").src = "";
  }

  function bindSwipe(el, onLeft, onRight) {
    if (!el) return;
    let sx = 0, sy = 0;
    el.addEventListener("touchstart", function (e) {
      if (!e.touches || !e.touches[0]) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
    }, { passive: true });
    el.addEventListener("touchend", function (e) {
      if (!e.changedTouches || !e.changedTouches[0]) return;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        if (dx < 0) onLeft();
        else onRight();
      }
    }, { passive: true });
  }

  function renderAllStaticAndLoaded() {
    applyStaticLabels();
    renderHeroAndStats();
    renderRibbon();
    renderAbout();
    renderDivisions();
    renderServices();
    renderLoadedProjectsDom();
    renderShowroomAndFooter();
  }

  function toggleLang() {
    state.lang = state.lang === "ar" ? "en" : "ar";
    try { localStorage.setItem("elbatoul_lang", state.lang); } catch (_) {}
    renderAllStaticAndLoaded();
  }

  async function saveLeadToInbox() {
    const name = document.getElementById("inq-name").value.trim();
    const phone = document.getElementById("inq-phone").value.trim();
    const divId = document.getElementById("inq-division").value;
    const divObj = (META.divisions || []).find(function (x) { return x.id === divId; });
    const division = divObj ? divObj.titleAr : "";
    const location = document.getElementById("inq-location").value.trim();
    const notes = document.getElementById("inq-notes").value.trim();

    if (serverConnected && name && phone) {
      try {
        await fetch("/api/leads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, phone, division, location, notes })
        });
        const msgEl = document.getElementById("lead-saved-msg");
        msgEl.textContent = isAr()
          ? "✓ تم تسجيل طلبك لدى قسم الهندسة والمبيعات بنجاح!"
          : "✓ Your request has been logged with our engineering desk!";
        msgEl.classList.remove("hidden");
      } catch (_) {}
    }

    return isAr()
      ? ["مرحباً شركة البتول، طلب معاينة / مقايسة:", "• الاسم: " + (name || "-"), "• الموبايل: " + (phone || "-"), "• القسم: " + (division || "-"), "• المنطقة: " + (location || "-"), "• التفاصيل: " + (notes || "-")].join("\n")
      : ["Hello El-Batoul, Site Survey / Quote:", "• Name: " + (name || "-"), "• Phone: " + (phone || "-"), "• Division: " + (division || "-"), "• Location: " + (location || "-"), "• Details: " + (notes || "-")].join("\n");
  }

  /* ================= BIND EVENTS ================= */
  function bindEvents() {
    const header = document.getElementById("site-header");
    const drawer = document.getElementById("mobile-drawer");
    const progress = document.getElementById("scroll-progress");

    function setDrawer(open) {
      drawer.classList.toggle("is-open", open);
      drawer.setAttribute("aria-hidden", open ? "false" : "true");
      document.body.classList.toggle("no-scroll", open);
    }

    document.getElementById("mobile-open-btn").addEventListener("click", function () { setDrawer(true); });
    document.getElementById("mobile-close-btn").addEventListener("click", function () { setDrawer(false); });
    document.getElementById("drawer-backdrop").addEventListener("click", function () { setDrawer(false); });
    drawer.querySelectorAll("a").forEach(function (a) { a.addEventListener("click", function () { setDrawer(false); }); });

    document.getElementById("lang-toggle").addEventListener("click", toggleLang);
    document.getElementById("mobile-lang-btn").addEventListener("click", function () { toggleLang(); setDrawer(false); });

    let ticking = false;
    window.addEventListener("scroll", function () {
      header.classList.toggle("is-scrolled", window.scrollY > 40);
      if (!ticking) {
        requestAnimationFrame(function () {
          const max = document.documentElement.scrollHeight - window.innerHeight;
          const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
          progress.style.transform = "scaleX(" + ratio.toFixed(4) + ")";
          ticking = false;
        });
        ticking = true;
      }
    }, { passive: true });

    // Hero Controls & 3D Rig
    bindHero3DRig();
    document.getElementById("hero-prev").addEventListener("click", function () { switchHeroSlide(state.heroIdx - 1); startHeroAutoplay(); });
    document.getElementById("hero-next").addEventListener("click", function () { switchHeroSlide(state.heroIdx + 1); startHeroAutoplay(); });
    document.getElementById("hero-dots").addEventListener("click", function (e) {
      const d = e.target.closest("[data-hdot]");
      if (d) { switchHeroSlide(parseInt(d.getAttribute("data-hdot"), 10) || 0); startHeroAutoplay(); }
    });
    document.getElementById("hero-open-div").addEventListener("click", function (e) {
      const id = e.currentTarget.getAttribute("data-div");
      if (id) openDivisionAlbum(id);
    });
    bindSwipe(
      document.getElementById("hero-banner"),
      function () { switchHeroSlide(state.heroIdx + 1); startHeroAutoplay(); },
      function () { switchHeroSlide(state.heroIdx - 1); startHeroAutoplay(); }
    );

    // Divisions
    document.getElementById("divisions-grid").addEventListener("click", function (e) {
      const c = e.target.closest("[data-div-id]");
      if (c) openDivisionAlbum(c.getAttribute("data-div-id"));
    });
    document.getElementById("dm-pills").addEventListener("click", function (e) {
      const tBtn = e.target.closest("[data-dm-switch]");
      if (tBtn) openDivisionAlbum(tBtn.getAttribute("data-dm-switch"));
    });
    document.getElementById("dm-close").addEventListener("click", closeDivisionAlbum);
    document.getElementById("dm-backdrop").addEventListener("click", closeDivisionAlbum);
    document.getElementById("dm-inquire").addEventListener("click", function () {
      const id = state.activeDivId;
      closeDivisionAlbum();
      if (id) document.getElementById("inq-division").value = id;
      document.getElementById("contact").scrollIntoView({ behavior: "smooth" });
    });
    document.getElementById("dm-works").addEventListener("click", function (e) {
      const z = e.target.closest("[data-zoom]");
      if (z) openZoom(z.getAttribute("data-zoom"), z.getAttribute("data-cap"));
    });

    // Paginated Projects Filter, Debounced Search & Load More
    document.getElementById("project-filters").addEventListener("click", function (e) {
      const b = e.target.closest("[data-pcat]");
      if (!b) return;
      state.projCat = b.getAttribute("data-pcat");
      queryProjectsPage(1, false);
    });

    document.getElementById("project-search").addEventListener("input", function (e) {
      state.projQuery = e.target.value;
      clearTimeout(state.searchDebounce);
      state.searchDebounce = setTimeout(function () {
        queryProjectsPage(1, false);
      }, 220);
    });

    document.getElementById("projects-load-more-btn").addEventListener("click", function () {
      queryProjectsPage(state.projPage + 1, true);
    });

    document.getElementById("projects-grid").addEventListener("click", function (e) {
      const c = e.target.closest("[data-proj-idx]");
      if (c) openProjectModalByIndex(parseInt(c.getAttribute("data-proj-idx"), 10));
    });

    // Project Cinema Modal
    document.getElementById("pm-close").addEventListener("click", closeProjectModal);
    document.getElementById("pm-backdrop").addEventListener("click", closeProjectModal);
    document.getElementById("pm-tab-photos").addEventListener("click", function () { state.pmMode = "photos"; updateProjectModal(); });
    document.getElementById("pm-tab-video").addEventListener("click", function () { state.pmMode = "video"; updateProjectModal(); });
    document.getElementById("pm-prev").addEventListener("click", function () { state.pmIdx -= 1; updateProjectModal(); });
    document.getElementById("pm-next").addEventListener("click", function () { state.pmIdx += 1; updateProjectModal(); });
    document.getElementById("pm-thumbs").addEventListener("click", function (e) {
      const th = e.target.closest("[data-pm-idx]");
      if (th) { state.pmIdx = parseInt(th.getAttribute("data-pm-idx"), 10) || 0; state.pmMode = "photos"; updateProjectModal(); }
    });
    document.getElementById("pm-img").addEventListener("click", function (e) {
      if (e.currentTarget.src && state.activeProj) openZoom(e.currentTarget.src, isAr() ? state.activeProj.titleAr : state.activeProj.titleEn);
    });
    document.getElementById("pm-inquire").addEventListener("click", closeProjectModal);

    bindSwipe(
      document.getElementById("pm-photo-stage"),
      function () { if (state.activeProj && state.pmMode === "photos") { state.pmIdx += 1; updateProjectModal(); } },
      function () { if (state.activeProj && state.pmMode === "photos") { state.pmIdx -= 1; updateProjectModal(); } }
    );

    document.getElementById("zoom-close").addEventListener("click", closeZoom);
    document.getElementById("zoom-modal").addEventListener("click", function (e) { if (e.target.id === "zoom-modal") closeZoom(); });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (!document.getElementById("zoom-modal").classList.contains("hidden")) { closeZoom(); return; }
        if (!document.getElementById("project-modal").classList.contains("hidden")) { closeProjectModal(); return; }
        if (!document.getElementById("division-modal").classList.contains("hidden")) { closeDivisionAlbum(); return; }
        setDrawer(false);
      } else if (state.activeProj && state.pmMode === "photos") {
        if (e.key === "ArrowRight") { state.pmIdx += isAr() ? -1 : 1; updateProjectModal(); }
        else if (e.key === "ArrowLeft") { state.pmIdx += isAr() ? 1 : -1; updateProjectModal(); }
      }
    });

    // Inquiry Submit -> Save to DB Inbox + Open WhatsApp / Email
    document.getElementById("inquiry-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const text = await saveLeadToInbox();
      const wa = cleanWa((META.contact && (META.contact.whatsapp || META.contact.mobile1)) || "");
      if (wa) window.open("https://wa.me/" + wa + "?text=" + encodeURIComponent(text), "_blank", "noopener,noreferrer");
    });

    document.getElementById("inq-mail-btn").addEventListener("click", async function () {
      const text = await saveLeadToInbox();
      const mail = (META.contact && META.contact.gmail) ? META.contact.gmail.trim() : "";
      if (mail) {
        const subj = isAr() ? "طلب مقايسة ومعاينة — موقع البتول" : "Quotation Request — El-Batoul";
        window.location.href = "mailto:" + mail + "?subject=" + encodeURIComponent(subj) + "&body=" + encodeURIComponent(text);
      }
    });

    // Live Real-Time Sync with Admin Studio
    if ("BroadcastChannel" in window) {
      const bc = new BroadcastChannel("elbatoul_live_sync");
      bc.onmessage = function () {
        refreshFromServer();
      };
    }

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && serverConnected) refreshFromServer();
    });
  }

  function observeReveals() {
    const items = document.querySelectorAll(".reveal:not(.is-visible)");
    if (!("IntersectionObserver" in window)) {
      items.forEach(function (el) { el.classList.add("is-visible"); });
      return;
    }
    const io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add("is-visible");
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.06, rootMargin: "50px 0px" });
    items.forEach(function (el) { io.observe(el); });

    const navLinks = document.querySelectorAll("#desktop-nav .nav-item");
    const secIo = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          const id = "#" + en.target.id;
          navLinks.forEach(function (a) { a.classList.toggle("is-active", a.getAttribute("href") === id); });
        }
      });
    }, { rootMargin: "-35% 0px -55% 0px" });
    document.querySelectorAll("main section[id]").forEach(function (s) { secIo.observe(s); });
  }

  async function refreshFromServer() {
    try {
      const res = await fetch("/api/bootstrap?limit=" + PAGE_SIZE, { cache: "no-store" });
      if (res.ok) {
        const out = await res.json();
        if (out && out.ok) {
          serverConnected = true;
          META = Object.assign({}, META, out.meta);
          state.completedProjectsTotal = out.stats.completedProjects;
          state.totalProjectsInDb = out.stats.totalProjects;
          if (state.projCat === "all" && !state.projQuery && state.projPage === 1) {
            state.loadedProjects = out.projectsPage.items;
            state.projTotalMatching = out.projectsPage.total;
            state.projHasMore = out.projectsPage.hasMore;
          } else {
            await queryProjectsPage(1, false);
          }
          renderAllStaticAndLoaded();
          observeReveals();
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  async function init() {
    document.getElementById("year-num").textContent = String(new Date().getFullYear());

    let ok = false;
    if (window.location.protocol.startsWith("http")) {
      ok = await refreshFromServer();
    }
    if (!ok) {
      const all = Array.isArray(META.projects) ? META.projects : [];
      state.projTotalMatching = all.length;
      state.loadedProjects = all.slice(0, PAGE_SIZE);
      state.projHasMore = state.loadedProjects.length < all.length;
      renderAllStaticAndLoaded();
      observeReveals();
    }

    bindEvents();
    startHeroAutoplay();
  }

  init();
})();
