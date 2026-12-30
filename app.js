/* ==========================================================================
   EL-BATOUL LUXURY ARCHITECTURAL SHOWROOM CONTROLLER (AR / EN)
   - Smooth Crossfade Ken-Burns Hero Slider + Overlapping Auto-Updated Stats Bar
   - 12 Luxury Photo Division Cards + Executed Works Album Modal
   - 3-Column Executed Projects Grid + 6-Photo & 1-Video Viewer
   - Unified Deep-Navy & Champagne-Gold Contact & Brand Identity Footer
   ========================================================================== */
(function () {
  "use strict";

  let DATA = window.ELBATOUL_DATA || null;
  const API_BASE = window.location.protocol.startsWith("http") ? "" : "http://localhost:3000";
  function apiUrl(p) { return API_BASE + p; }
  async function fetchApiJson(p, ms) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 1600) : null;
    try {
      const r = await fetch(apiUrl(p), { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      if (!r.ok) return null;
      return await r.json();
    } catch (_) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const DEFAULT_ABOUT = {
    foundedYear: "2015",
    foundedBadgeAr: "تأسست الشركة عام",
    foundedBadgeEn: "ESTABLISHED IN",
    titleAr: "تعريف بشركة البتول ومسيرة التأسيس",
    titleEn: "About El-Batoul & Our Founding Story",
    bioAr: "نشأت شركة البتول لأعمال الألوميتال والأنظمة الزجاجية برؤية هندسية واضحة تهدف إلى الارتقاء بمعايير الواجهات المعمارية، قطاعات الألومنيوم والـ UPVC، البرجولات الذكية، والزجاج السيكوريت في السوق المصري.",
    bioEn: "Founded with a clear architectural engineering vision, El-Batoul for Aluminum Works emerged to redefine structural glazing, architectural aluminum, smart bioclimatic pergolas, and tempered Securit glass across Egypt.",
    visionTitleAr: "رؤيتنا ومعاييرنا الهندسية",
    visionTitleEn: "Our Engineering Vision & Standards",
    visionAr: "الالتزام التام بالدقة الهندسية من مرحلة الرفع المساحي بالليزر وحتى التركيب والضمان.",
    visionEn: "Uncompromising precision from laser site survey to certified installation and warranty.",
    image: "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1200&q=80"
  };

  const PROJECTS_PAGE_STEP = 9;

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
    projCat: "all",
    projQuery: "",
    projLimit: PROJECTS_PAGE_STEP,
    activeDivId: null,
    activeProj: null,
    pmMode: "photos",
    pmIdx: 0
  };

  function isAr() {
    return state.lang === "ar";
  }

  function t(path) {
    if (!DATA || !DATA.ui || !DATA.ui[state.lang]) return "";
    return path.split(".").reduce(function (acc, k) {
      return acc && acc[k] !== undefined ? acc[k] : "";
    }, DATA.ui[state.lang]);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizeUrl(u) {
    const raw = String(u || "").trim();
    if (!raw) return "";
    if (/^(https?:\/\/|mailto:|tel:|assets\/|\/|data:|blob:)/i.test(raw)) return raw;
    return "https://" + raw;
  }

  function cleanTel(p) {
    return String(p || "").replace(/[^\d+]/g, "");
  }

  function cleanWa(p) {
    return String(p || "").replace(/[^\d]/g, "");
  }

  function fallbackSvg(label, code) {
    const safeL = esc(label || "EL-BATOUL").slice(0, 28);
    const safeC = esc(code || "01");
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 640">' +
      '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#13253A"/><stop offset="100%" stop-color="#0D1B2A"/></linearGradient></defs>' +
      '<rect width="900" height="640" fill="url(#bg)"/>' +
      '<rect x="40" y="40" width="820" height="560" rx="18" fill="none" stroke="#B89352" stroke-opacity="0.3" stroke-width="1.5"/>' +
      '<text x="72" y="120" fill="#D1AE6E" font-family="sans-serif" font-weight="700" font-size="36">' + safeC + "</text>" +
      '<text x="72" y="556" fill="#FFFFFF" font-family="sans-serif" font-weight="700" font-size="28">' + safeL + "</text>" +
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
    const b = DATA.brand || {};
    const ab = Object.assign({}, DEFAULT_ABOUT, DATA.about || {});
    const projects = Array.isArray(DATA.projects) ? DATA.projects : [];
    const divisions = Array.isArray(DATA.divisions) ? DATA.divisions : [];

    const completedInSite = projects.filter(function (p) { return p && p.completed !== false; }).length;
    const totalExecuted = completedInSite;

    const rawClients = String(b.happyClientsCount != null ? b.happyClientsCount : "573").trim();
    const clientsNum = parseInt(rawClients.replace(/[^\d]/g, ""), 10) || 0;
    const clientsPlus = b.clientsPlus !== false || rawClients.indexOf("+") !== -1;

    const fYear = parseInt(String(ab.foundedYear || "2015").replace(/[^\d]/g, ""), 10) || 2015;
    let yearsNum = parseInt(String(b.yearsExperience || "11").replace(/[^\d]/g, ""), 10) || 11;
    if (fYear >= 1950 && fYear <= new Date().getFullYear()) {
      yearsNum = Math.max(1, new Date().getFullYear() - fYear);
    }

    const divsOverride = divisions.length;

    return {
      foundedYear: ab.foundedYear || "2015",
      yearsNum: yearsNum,
      executedNum: totalExecuted,
      divisionsNum: divsOverride,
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

  /* ================= STATIC TRANSLATIONS ================= */
  function applyStaticLabels() {
    const html = document.documentElement;
    html.lang = state.lang;
    html.dir = isAr() ? "rtl" : "ltr";

    const brandName = isAr() ? DATA.brand.nameAr : DATA.brand.nameEn;
    const slogan = isAr() ? DATA.brand.sloganAr : DATA.brand.sloganEn;
    document.title = brandName + " | " + slogan;

    document.getElementById("header-brand-name").textContent = brandName;
    document.getElementById("header-brand-sub").textContent = isAr()
      ? "أنظمة الألومنيوم والواجهات المعمارية"
      : "EL-BATOUL ARCHITECTURAL";

    document.getElementById("lang-toggle").textContent = isAr() ? "EN" : "عربي";
    document.getElementById("mobile-lang-btn").textContent = isAr() ? "Switch to English" : "التبديل إلى العربية";

    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      const key = el.getAttribute("data-i18n");
      let val = t(key);
      if (key === "nav.home") val = isAr() ? "الرئيسية" : "Home";
      else if (key === "nav.projects") val = isAr() ? "المشاريع" : "Projects";
      else if (key === "nav.services") val = isAr() ? "خدماتنا" : "Services";
      else if (key === "nav.divisions") val = isAr() ? "الأقسام المتخصصة" : "Specialized Divisions";
      else if (key === "nav.showroom") val = isAr() ? "تواصل معنا" : "Contact Us";
      else if (key === "nav.about") val = isAr() ? "عن الشركة" : "About Us";
      else if (key === "contact.formEmail") val = isAr() ? "البريد الإلكتروني (اختياري)" : "Email Address (Optional)";
      if (val) el.textContent = val;
    });

    document.getElementById("hero-btn-primary").textContent = isAr() ? "استعراض الأقسام" : "Explore Divisions";
    document.getElementById("hero-btn-secondary").textContent = isAr() ? "المشاريع المنفذة" : "Executed Projects";
    document.getElementById("div-tag-label").textContent = isAr() ? "أقسام الشركة المتخصصة" : "SPECIALIZED DIVISIONS";

    const searchInput = document.getElementById("project-search");
    if (searchInput) searchInput.placeholder = t("projects.searchPlaceholder");

    document.getElementById("uf-kicker").textContent = isAr()
      ? "جميع قنوات التواصل الرسمية في مكان واحد"
      : "ALL OFFICIAL CONTACT CHANNELS IN ONE PLACE";
    document.getElementById("uf-sub").textContent = isAr()
      ? "تواصل معنا مباشرة عبر الواتساب، الموبايل، الخط الأرضي، الجيميل، أو تابعنا على منصات السوشيال ميديا"
      : "Reach us directly via WhatsApp, mobile lines, landline, Gmail, or follow our official social platforms";

    document.getElementById("footer-name").textContent = brandName;
    document.getElementById("footer-slogan").textContent = slogan;
    document.getElementById("footer-copy-brand").textContent = brandName;
  }

  /* ================= 1. HERO SLIDER & OVERLAPPING STATS ================= */
  function getHeroSlides() {
    if (Array.isArray(DATA.heroSlides) && DATA.heroSlides.length > 0) {
      return DATA.heroSlides
        .filter(function (s) { return s && (s.image || s.cover); })
        .slice(0, 6)
        .map(function (s, idx) {
          return {
            cover: s.image || s.cover || "",
            titleAr: s.titleAr || (DATA.brand && DATA.brand.nameAr) || "البتول لأعمال الألوميتال",
            titleEn: s.titleEn || (DATA.brand && DATA.brand.nameEn) || "El-Batoul",
            num: String(idx + 1).padStart(2, "0")
          };
        });
    }
    return (DATA.divisions || []).slice(0, 5);
  }

  function formatSingleDate(val) {
    const raw = String(val || "").trim();
    if (!raw) return "";
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return raw;
    try {
      const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      return dt.toLocaleDateString(isAr() ? "ar-EG" : "en-US", { year: "numeric", month: "short", day: "numeric" });
    } catch (_) {
      return raw;
    }
  }

  function formatProjectTimeline(startDate, endDate) {
    const s = formatSingleDate(startDate);
    const e = formatSingleDate(endDate);
    if (s && e) return isAr() ? ("من " + s + " إلى " + e) : (s + " – " + e);
    if (s) return isAr() ? ("تاريخ البدء: " + s) : ("Started: " + s);
    if (e) return isAr() ? ("تاريخ الانتهاء: " + e) : ("Completed: " + e);
    return "";
  }

  function renderHeroAndStats() {
    const m = computeMetrics();
    document.getElementById("hero-overline").textContent = isAr()
      ? "تأسست عام " + m.foundedYear + "  •  القاهرة، مصر"
      : "ESTABLISHED " + m.foundedYear + "  •  CAIRO, EGYPT";

    const slides = getHeroSlides();
    if (state.heroIdx >= slides.length) state.heroIdx = 0;

    document.getElementById("hero-slides").innerHTML = slides
      .map(function (s, idx) {
        const title = isAr() ? s.titleAr : s.titleEn;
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

    const statsItems = [
      { n: m.executedNum, p: "", lbl: isAr() ? "مشروع منفذ" : "Executed Projects" },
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
  }

  function startHeroAutoplay() {
    clearInterval(state.heroTimer);
    state.heroTimer = setInterval(function () {
      switchHeroSlide(state.heroIdx + 1);
    }, 5800);
  }

  /* ================= SOFT MOVING RIBBON (PARTNERS / COMPANIES / PROJECTS) ================= */
  function renderRibbon() {
    const source = Array.isArray(DATA.marqueeItems) && DATA.marqueeItems.length > 0
      ? DATA.marqueeItems
      : (DATA.divisions || []);
    const labels = source
      .map(function (item) {
        if (!item) return "";
        if (typeof item === "string") return item.trim();
        return isAr()
          ? String(item.textAr || item.titleAr || "").trim()
          : String(item.textEn || item.textAr || item.titleEn || item.titleAr || "").trim();
      })
      .filter(Boolean);
    if (!labels.length) {
      document.getElementById("ribbon-track").innerHTML = "";
      return;
    }
    let repeated = labels.slice();
    while (repeated.length < 10) {
      repeated = repeated.concat(labels);
    }
    const doubled = repeated.concat(repeated);
    document.getElementById("ribbon-track").innerHTML = doubled
      .map(function (title) {
        return '<span class="ribbon-item">' + esc(title) + '</span><span class="ribbon-dot"></span>';
      })
      .join("");
  }

  /* ================= 2. ABOUT SECTION ================= */
  function renderAbout() {
    const ab = Object.assign({}, DEFAULT_ABOUT, DATA.about || {});
    const title = isAr() ? ab.titleAr : ab.titleEn;

    document.getElementById("about-founded-badge").textContent = isAr()
      ? (ab.foundedBadgeAr || "تأسست الشركة عام")
      : (ab.foundedBadgeEn || "ESTABLISHED IN");
    document.getElementById("about-founded-year").textContent = ab.foundedYear || "2015";
    document.getElementById("about-title").textContent = title;

    const lines = String((isAr() ? ab.bioAr : ab.bioEn) || "")
      .split(/\n+/)
      .map(function (x) { return x.trim(); })
      .filter(Boolean);
    document.getElementById("about-bio").innerHTML = lines
      .map(function (p) { return "<p>" + esc(p) + "</p>"; })
      .join("");

    const vBody = isAr() ? ab.visionAr : ab.visionEn;
    const vWrap = document.getElementById("about-vision-wrap");
    if (vBody && String(vBody).trim()) {
      vWrap.classList.remove("hidden");
      document.getElementById("about-vision-title").textContent = isAr() ? ab.visionTitleAr : ab.visionTitleEn;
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

  /* ================= 3. THE 12 DIVISIONS PHOTO CARDS & ALBUM MODAL ================= */
  function renderDivisions() {
    const list = DATA.divisions || [];
    const exploreTxt = isAr() ? "استعراض الأعمال" : "View Works";
    const unitTxt = isAr() ? "أعمال" : "Works";
    const arrowSvg = '<svg class="dir-flip" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';

    document.getElementById("divisions-grid").innerHTML = list
      .map(function (d, idx) {
        const num = d.num || String(idx + 1).padStart(2, "0");
        const title = isAr() ? d.titleAr : d.titleEn;
        const tag = isAr() ? d.tagAr : d.tagEn;
        const count = Array.isArray(d.works) ? d.works.length : 0;
        const cover = d.cover || fallbackSvg(title, num);

        return (
          '<article class="div-photo-card reveal is-visible" data-div-id="' + esc(d.id) + '" tabindex="0" role="button">' +
            '<img src="' + esc(cover) + '" alt="' + esc(title) + '" loading="lazy" decoding="async" onerror="window.__fb(this,\'' + esc(title) + '\',\'' + esc(num) + '\')" />' +
            '<div class="div-top-row">' +
              '<span class="div-num">' + esc(num) + "</span>" +
              '<span class="div-count-tag">' + count + " " + esc(unitTxt) + "</span>" +
            "</div>" +
            '<div class="div-bottom-info">' +
              "<small>" + esc(tag) + "</small>" +
              "<h3>" + esc(title) + "</h3>" +
              '<span class="div-explore"><span>' + esc(exploreTxt) + "</span>" + arrowSvg + "</span>" +
            "</div>" +
          "</article>"
        );
      })
      .join("");
  }

  function openDivisionAlbum(divId) {
    const d = (DATA.divisions || []).find(function (x) { return x.id === divId; }) || DATA.divisions[0];
    if (!d) return;
    state.activeDivId = d.id;

    document.getElementById("dm-pills").innerHTML = (DATA.divisions || [])
      .map(function (item, i) {
        const num = item.num || String(i + 1).padStart(2, "0");
        const nm = isAr() ? item.titleAr : item.titleEn;
        const act = item.id === d.id ? " is-active" : "";
        return '<button type="button" class="album-tab' + act + '" data-dm-switch="' + esc(item.id) + '">' + esc(num + " • " + nm) + "</button>";
      })
      .join("");

    document.getElementById("dm-tag").textContent = (d.num || "01") + " — " + (isAr() ? d.tagAr : d.tagEn);
    document.getElementById("dm-title").textContent = isAr() ? d.titleAr : d.titleEn;
    document.getElementById("dm-summary").textContent = isAr() ? d.summaryAr : d.summaryEn;

    const works = Array.isArray(d.works) ? d.works : [];
    document.getElementById("dm-count").textContent = works.length + " " + (t("divisions.worksCountUnit") || "");

    const grid = document.getElementById("dm-works");
    if (!works.length) {
      grid.innerHTML = '<div class="empty-box" style="grid-column:1/-1;">' + esc(t("divisions.drawerEmpty")) + "</div>";
    } else {
      grid.innerHTML = works
        .map(function (w, idx) {
          const wt = isAr() ? w.titleAr : w.titleEn;
          const wl = isAr() ? w.locAr : w.locEn;
          const ws = isAr() ? w.specAr : w.specEn;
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

    setTimeout(function () {
      const act = document.querySelector("#dm-pills .is-active");
      if (act && act.scrollIntoView) act.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }, 50);
  }

  function closeDivisionAlbum() {
    document.getElementById("division-modal").classList.add("hidden");
    document.body.classList.remove("no-scroll");
  }

  /* ================= 4. SERVICES ================= */
  function renderServices() {
    const list = DATA.services || [];
    document.getElementById("services-grid").innerHTML = list
      .map(function (s, idx) {
        const num = s.num || String(idx + 1).padStart(2, "0");
        const title = isAr() ? s.titleAr : s.titleEn;
        const desc = isAr() ? s.descAr : s.descEn;
        return (
          '<article class="service-box reveal is-visible">' +
            '<span class="service-num">' + esc(num) + "</span>" +
            "<h3>" + esc(title) + "</h3>" +
            "<p>" + esc(desc) + "</p>" +
          "</article>"
        );
      })
      .join("");
  }

  /* ================= 5. EXECUTED PROJECTS (3 SIDE-BY-SIDE ON DESKTOP) ================= */
  function getSafeImages(p) {
    const arr = Array.isArray(p.images) ? p.images.filter(Boolean).slice(0, 4) : [];
    if (!arr.length) arr.push(fallbackSvg(isAr() ? p.titleAr : p.titleEn, "P"));
    return arr;
  }

  function renderProjects() {
    const all = DATA.projects || [];
    const cats = DATA.projectCategories || [{ id: "all", labelAr: "كل المشاريع", labelEn: "All Projects" }];

    document.getElementById("project-filters").innerHTML = cats
      .map(function (c) {
        const act = c.id === state.projCat ? " is-active" : "";
        const lbl = isAr() ? c.labelAr : c.labelEn;
        return '<button type="button" class="filter-tab' + act + '" data-pcat="' + esc(c.id) + '">' + esc(lbl) + "</button>";
      })
      .join("");

    const q = state.projQuery.trim().toLowerCase();
    const filtered = all.filter(function (p) {
      if (state.projCat !== "all" && p.category !== state.projCat) return false;
      if (!q) return true;
      return [p.titleAr, p.titleEn, p.locationAr, p.locationEn, p.sectorAr, p.sectorEn, p.divisionsAr, p.divisionsEn]
        .join(" ")
        .toLowerCase()
        .indexOf(q) !== -1;
    });

    const grid = document.getElementById("projects-grid");
    const empty = document.getElementById("projects-empty");
    const moreWrap = document.getElementById("projects-more-wrap");
    const moreBtn = document.getElementById("projects-load-more-btn");
    if (!filtered.length) {
      grid.innerHTML = "";
      empty.textContent = t("projects.emptyMsg");
      empty.classList.remove("hidden");
      if (moreWrap) moreWrap.classList.add("hidden");
      return;
    }
    empty.classList.add("hidden");

    const visible = filtered.slice(0, state.projLimit);

    const openTxt = isAr() ? "مشاهدة المشروع" : "View Project";
    const photosTxt = isAr() ? "صور" : "Photos";
    const videoTxt = isAr() ? "فيديو" : "Video";
    const arrowSvg = '<svg class="dir-flip" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';

    grid.innerHTML = visible
      .map(function (p, i) {
        const imgs = getSafeImages(p);
        const hasVid = Boolean(p.video && String(p.video).trim());
        const title = isAr() ? p.titleAr : p.titleEn;
        const loc = isAr() ? p.locationAr : p.locationEn;
        const scope = isAr() ? p.divisionsAr : p.divisionsEn;
        const timeline = formatProjectTimeline(p.startDate, p.endDate);
        const badge = imgs.length + " " + photosTxt + (hasVid ? " • " + videoTxt : "");

        return (
          '<article class="project-card reveal is-visible" data-proj-id="' + esc(p.id) + '" tabindex="0" role="button">' +
            '<div class="project-thumb">' +
              '<img src="' + esc(imgs[0]) + '" alt="' + esc(title) + '" loading="lazy" decoding="async" onerror="window.__fb(this,\'' + esc(title) + '\',\'0' + (i + 1) + '\')" />' +
              '<span class="project-media-pill">' + esc(badge) + "</span>" +
            "</div>" +
            '<div class="project-body">' +
              '<span class="project-loc">' + esc(loc) + "</span>" +
              (timeline ? '<span class="project-dates">' + esc(timeline) + "</span>" : "") +
              "<h3>" + esc(title) + "</h3>" +
              '<p class="project-scope">' + esc(scope) + "</p>" +
              '<div class="project-link"><span>' + esc(openTxt) + "</span>" + arrowSvg + "</div>" +
            "</div>" +
          "</article>"
        );
      })
      .join("");

    if (moreWrap && moreBtn) {
      if (filtered.length > visible.length) {
        const rem = filtered.length - visible.length;
        moreBtn.dataset.mode = "more";
        moreBtn.textContent = isAr()
          ? ("عرض المزيد من المشاريع (متبقي " + rem + " من " + filtered.length + ")")
          : ("Load More Projects (" + rem + " of " + filtered.length + " remaining)");
        moreWrap.classList.remove("hidden");
      } else if (filtered.length > PROJECTS_PAGE_STEP) {
        moreBtn.dataset.mode = "less";
        moreBtn.textContent = isAr()
          ? "عرض عدد أقل من المشاريع"
          : "Show Fewer Projects";
        moreWrap.classList.remove("hidden");
      } else {
        moreWrap.classList.add("hidden");
      }
    }
  }

  function buildVideoEmbed(url, posterUrl) {
    const raw = String(url || "").trim();
    if (!raw) return "";
    const yt = raw.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (yt) {
      return '<iframe src="https://www.youtube.com/embed/' + yt[1] + '?autoplay=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>';
    }
    const posterAttr = posterUrl ? ' poster="' + esc(posterUrl) + '"' : "";
    return '<video controls autoplay playsinline preload="metadata"' + posterAttr + '><source src="' + esc(raw) + '" /></video>';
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
    tabV.textContent = (isAr() ? "فيديو المشروع" : "Video") + " (1)";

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
      document.getElementById("pm-counter").textContent = "1 / 1";
      stageV.innerHTML = buildVideoEmbed(p.video, imgs[0]);
    } else {
      stageV.innerHTML = "";
      stageV.classList.add("hidden");
      stageP.classList.remove("hidden");
      thumbs.classList.remove("hidden");

      const title = isAr() ? p.titleAr : p.titleEn;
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

  function openProjectModal(projId) {
    const p = (DATA.projects || []).find(function (x) { return x.id === projId; });
    if (!p) return;
    state.activeProj = p;
    state.pmMode = "photos";
    state.pmIdx = 0;

    document.getElementById("pm-sector").textContent = isAr() ? p.sectorAr : p.sectorEn;
    document.getElementById("pm-title").textContent = isAr() ? p.titleAr : p.titleEn;
    document.getElementById("pm-loc").textContent = isAr() ? p.locationAr : p.locationEn;
    document.getElementById("pm-divs").textContent = isAr() ? p.divisionsAr : p.divisionsEn;
    const timeline = formatProjectTimeline(p.startDate, p.endDate);
    const datesWrap = document.getElementById("pm-dates-wrap");
    if (datesWrap) {
      if (timeline) {
        datesWrap.classList.remove("hidden");
        document.getElementById("pm-dates-label").textContent = isAr() ? "فترة تنفيذ المشروع" : "Project Timeline";
        document.getElementById("pm-dates").textContent = timeline;
      } else {
        datesWrap.classList.add("hidden");
      }
    }
    document.getElementById("pm-desc").textContent = isAr() ? p.descAr : p.descEn;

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

  /* ================= 6. SHOWROOM + UNIFIED LUXURY CONTACT FOOTER ================= */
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

  function resolveMapEmbed(directUrl, fallbackEmbed) {
    return extractMapEmbedFromUrl(directUrl) || extractMapEmbedFromUrl(fallbackEmbed) || String(fallbackEmbed || "").trim();
  }

  function renderShowroomAndFooter() {
    const c = DATA.contact || {};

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
    const embedSrc = resolveMapEmbed(c.mapDirectUrl, c.mapEmbedUrl);
    if (embedSrc && mapIframe.getAttribute("src") !== embedSrc) {
      mapIframe.setAttribute("src", embedSrc);
    }

    const sel = document.getElementById("inq-division");
    const prev = sel.value;
    sel.innerHTML = (DATA.divisions || [])
      .map(function (d) {
        return '<option value="' + esc(d.id) + '">' + esc((d.num || "") + " — " + (isAr() ? d.titleAr : d.titleEn)) + "</option>";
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

    // Unified Numbers Grid
    const mobileSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg>';
    const phoneSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
    const mailSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>';

    const numItems = [];
    if (c.mobile1 && String(c.mobile1).trim()) {
      numItems.push({ icon: mobileSvg, lbl: isAr() ? "موبايل 1" : "Mobile 1", val: c.mobile1, href: "tel:" + cleanTel(c.mobile1) });
    }
    if (c.mobile2 && String(c.mobile2).trim()) {
      numItems.push({ icon: mobileSvg, lbl: isAr() ? "موبايل 2" : "Mobile 2", val: c.mobile2, href: "tel:" + cleanTel(c.mobile2) });
    }
    if (c.landline && String(c.landline).trim()) {
      numItems.push({ icon: phoneSvg, lbl: isAr() ? "الخط الأرضي" : "Landline", val: c.landline, href: "tel:" + cleanTel(c.landline) });
    }
    if (c.gmail && String(c.gmail).trim()) {
      numItems.push({ icon: mailSvg, lbl: "Gmail", val: c.gmail.trim(), href: "mailto:" + c.gmail.trim() });
    }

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

    // Unified Socials Buttons with Clean Vector Icons
    const socials = [];
    if (waDigits) {
      socials.push({
        label: "WhatsApp",
        href: "https://wa.me/" + waDigits,
        icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12.03 2a9.95 9.95 0 0 0-8.49 15.17L2 22l4.98-1.49A9.96 9.96 0 1 0 12.03 2Zm5.8 14.12c-.24.68-1.42 1.3-1.97 1.38-.52.08-1.18.11-1.91-.12-.44-.14-1-.33-1.72-.64-3.02-1.31-4.99-4.37-5.14-4.57-.15-.2-1.23-1.64-1.23-3.12 0-1.49.78-2.22 1.06-2.52.27-.3.6-.38.8-.38h.58c.19 0 .44-.07.69.53.26.62.88 2.13.95 2.28.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.32.4-.45.54-.15.15-.31.32-.13.62.18.3.78 1.29 1.68 2.09 1.16 1.03 2.13 1.35 2.43 1.5.3.15.48.13.66-.08.18-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.28.1 1.74.82 2.04.97.3.15.5.22.58.35.07.12.07.72-.17 1.4Z"/></svg>'
      });
    }
    if (c.facebook && String(c.facebook).trim()) {
      socials.push({
        label: "Facebook",
        href: normalizeUrl(c.facebook),
        icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 9H16V6h-2.5C11.57 6 10 7.57 10 9.5V11H8v3h2v7h3v-7h2.3l.7-3h-3V9.5c0-.28.22-.5.5-.5Z"/></svg>'
      });
    }
    if (c.instagram && String(c.instagram).trim()) {
      socials.push({
        label: "Instagram",
        href: normalizeUrl(c.instagram),
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>'
      });
    }
    if (c.tiktok && String(c.tiktok).trim()) {
      socials.push({
        label: "TikTok",
        href: normalizeUrl(c.tiktok),
        icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5c-1.42 0-2.6-1.16-2.6-2.6 0-1.72 1.66-3.01 3.37-2.48V9.66c-3.45-.46-6.47 2.22-6.47 5.64 0 3.33 2.76 5.7 5.69 5.7 3.14 0 5.69-2.55 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3s-1.88.09-3.24-1.48Z"/></svg>'
      });
    }
    if (c.gmail && String(c.gmail).trim()) {
      socials.push({
        label: "Gmail",
        href: "mailto:" + c.gmail.trim(),
        mail: true,
        icon: mailSvg
      });
    }

    document.getElementById("uf-socials-list").innerHTML = socials
      .map(function (s) {
        const tgt = s.mail ? "" : ' target="_blank" rel="noopener noreferrer"';
        return '<a class="uf-soc-btn" href="' + esc(s.href) + '"' + tgt + ">" + s.icon + "<span>" + esc(s.label) + "</span></a>";
      })
      .join("");
  }

  /* ================= FULLSCREEN ZOOM ================= */
  function openZoom(src, cap) {
    document.getElementById("zoom-img").src = src;
    document.getElementById("zoom-caption").textContent = cap || "";
    document.getElementById("zoom-modal").classList.remove("hidden");
  }

  function closeZoom() {
    document.getElementById("zoom-modal").classList.add("hidden");
    document.getElementById("zoom-img").src = "";
  }

  /* ================= TOUCH SWIPE ================= */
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

  /* ================= RENDER ALL ================= */
  function safeRun(fn, label) {
    try {
      fn();
    } catch (err) {
      console.error("El-Batoul render error [" + label + "]:", err);
    }
  }

  function renderAll() {
    if (!DATA) return;
    safeRun(applyStaticLabels, "labels");
    safeRun(renderHeroAndStats, "hero");
    safeRun(renderRibbon, "ribbon");
    safeRun(renderAbout, "about");
    safeRun(renderDivisions, "divisions");
    safeRun(renderServices, "services");
    safeRun(renderProjects, "projects");
    safeRun(renderShowroomAndFooter, "footer");

    if (!document.getElementById("division-modal").classList.contains("hidden") && state.activeDivId) {
      safeRun(function () { openDivisionAlbum(state.activeDivId); }, "division-modal");
    }
  }

  function toggleLang() {
    state.lang = state.lang === "ar" ? "en" : "ar";
    try { localStorage.setItem("elbatoul_lang", state.lang); } catch (_) {}
    renderAll();
  }

  /* ================= EVENTS ================= */
  function bindEvents() {
    const header = document.getElementById("site-header");
    const drawer = document.getElementById("mobile-drawer");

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
    document.getElementById("mobile-lang-btn").addEventListener("click", function () {
      toggleLang();
      setDrawer(false);
    });

    window.addEventListener("scroll", function () {
      header.classList.toggle("is-scrolled", window.scrollY > 40);
    }, { passive: true });

    // Hero Slider Controls
    document.getElementById("hero-prev").addEventListener("click", function () {
      switchHeroSlide(state.heroIdx - 1);
      startHeroAutoplay();
    });
    document.getElementById("hero-next").addEventListener("click", function () {
      switchHeroSlide(state.heroIdx + 1);
      startHeroAutoplay();
    });
    document.getElementById("hero-dots").addEventListener("click", function (e) {
      const d = e.target.closest("[data-hdot]");
      if (!d) return;
      switchHeroSlide(parseInt(d.getAttribute("data-hdot"), 10) || 0);
      startHeroAutoplay();
    });
    bindSwipe(
      document.getElementById("hero-banner"),
      function () { switchHeroSlide(state.heroIdx + 1); startHeroAutoplay(); },
      function () { switchHeroSlide(state.heroIdx - 1); startHeroAutoplay(); }
    );

    // Divisions Cards & Album Modal
    document.getElementById("divisions-grid").addEventListener("click", function (e) {
      const card = e.target.closest("[data-div-id]");
      if (card) openDivisionAlbum(card.getAttribute("data-div-id"));
    });
    document.getElementById("dm-pills").addEventListener("click", function (e) {
      const tab = e.target.closest("[data-dm-switch]");
      if (tab) openDivisionAlbum(tab.getAttribute("data-dm-switch"));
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

    // Projects Filter, Search & Modal
    document.getElementById("project-filters").addEventListener("click", function (e) {
      const tab = e.target.closest("[data-pcat]");
      if (!tab) return;
      state.projCat = tab.getAttribute("data-pcat");
      state.projLimit = PROJECTS_PAGE_STEP;
      renderProjects();
    });
    document.getElementById("project-search").addEventListener("input", function (e) {
      state.projQuery = e.target.value;
      state.projLimit = PROJECTS_PAGE_STEP;
      renderProjects();
    });
    const loadMoreBtn = document.getElementById("projects-load-more-btn");
    if (loadMoreBtn) {
      loadMoreBtn.addEventListener("click", function () {
        if (loadMoreBtn.dataset.mode === "less") {
          state.projLimit = PROJECTS_PAGE_STEP;
          renderProjects();
          const sec = document.getElementById("projects");
          if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: "smooth" });
        } else {
          state.projLimit += PROJECTS_PAGE_STEP;
          renderProjects();
        }
      });
    }
    document.getElementById("projects-grid").addEventListener("click", function (e) {
      const card = e.target.closest("[data-proj-id]");
      if (card) openProjectModal(card.getAttribute("data-proj-id"));
    });

    document.getElementById("pm-close").addEventListener("click", closeProjectModal);
    document.getElementById("pm-backdrop").addEventListener("click", closeProjectModal);
    document.getElementById("pm-tab-photos").addEventListener("click", function () {
      state.pmMode = "photos";
      updateProjectModal();
    });
    document.getElementById("pm-tab-video").addEventListener("click", function () {
      state.pmMode = "video";
      updateProjectModal();
    });
    document.getElementById("pm-prev").addEventListener("click", function () {
      state.pmIdx -= 1;
      updateProjectModal();
    });
    document.getElementById("pm-next").addEventListener("click", function () {
      state.pmIdx += 1;
      updateProjectModal();
    });
    document.getElementById("pm-thumbs").addEventListener("click", function (e) {
      const th = e.target.closest("[data-pm-idx]");
      if (!th) return;
      state.pmIdx = parseInt(th.getAttribute("data-pm-idx"), 10) || 0;
      state.pmMode = "photos";
      updateProjectModal();
    });
    document.getElementById("pm-img").addEventListener("click", function (e) {
      if (e.currentTarget.src && state.activeProj) {
        openZoom(e.currentTarget.src, isAr() ? state.activeProj.titleAr : state.activeProj.titleEn);
      }
    });
    document.getElementById("pm-inquire").addEventListener("click", closeProjectModal);

    bindSwipe(
      document.getElementById("pm-photo-stage"),
      function () { if (state.activeProj && state.pmMode === "photos") { state.pmIdx += 1; updateProjectModal(); } },
      function () { if (state.activeProj && state.pmMode === "photos") { state.pmIdx -= 1; updateProjectModal(); } }
    );

    // Zoom
    document.getElementById("zoom-close").addEventListener("click", closeZoom);
    document.getElementById("zoom-modal").addEventListener("click", function (e) {
      if (e.target.id === "zoom-modal") closeZoom();
    });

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

    // Quote / Contact Form -> Always Saves into Admin Inbox (WhatsApp or Gmail)
    function getInquiryPayload(channel) {
      const name = document.getElementById("inq-name").value.trim();
      const phone = document.getElementById("inq-phone").value.trim();
      const emailEl = document.getElementById("inq-email");
      const email = emailEl ? emailEl.value.trim() : "";
      const divId = document.getElementById("inq-division").value;
      const divObj = (DATA.divisions || []).find(function (x) { return x.id === divId; });
      const division = divObj ? (isAr() ? divObj.titleAr : divObj.titleEn) : "";
      const location = document.getElementById("inq-location").value.trim();
      const notes = document.getElementById("inq-notes").value.trim();
      return { name: name, phone: phone, email: email, division: division, location: location, notes: notes, channel: channel || "whatsapp" };
    }

    function buildQuoteMsg() {
      const d = getInquiryPayload();
      return isAr()
        ? ["مرحباً شركة البتول، طلب معاينة / تواصل:", "• الاسم: " + (d.name || "-"), "• الموبايل: " + (d.phone || "-"), d.email ? "• البريد: " + d.email : "", "• القسم: " + (d.division || "-"), "• المنطقة: " + (d.location || "-"), "• التفاصيل: " + (d.notes || "-")].filter(Boolean).join("\n")
        : ["Hello El-Batoul, Inquiry / Agreement Request:", "• Name: " + (d.name || "-"), "• Phone: " + (d.phone || "-"), d.email ? "• Email: " + d.email : "", "• Division: " + (d.division || "-"), "• Location: " + (d.location || "-"), "• Details: " + (d.notes || "-")].filter(Boolean).join("\n");
    }

    function showInquiryFeedback(text) {
      const fb = document.getElementById("inq-feedback");
      if (!fb) return;
      fb.textContent = text;
      fb.classList.remove("hidden");
      clearTimeout(showInquiryFeedback._t);
      showInquiryFeedback._t = setTimeout(function () { fb.classList.add("hidden"); }, 5500);
    }

    async function recordLeadInInbox(channel) {
      const payload = getInquiryPayload(channel);
      if (!payload.name || !payload.phone) return;
      try {
        const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 1800) : null;
        const res = await fetch(apiUrl("/api/leads"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          keepalive: true,
          signal: ctrl ? ctrl.signal : undefined
        });
        if (timer) clearTimeout(timer);
        if (res.ok) {
          showInquiryFeedback(
            isAr()
              ? "✓ تم تسجيل رسالتك بنجاح في صندوق رسائل الشركة (Inbox)"
              : "✓ Your request has been saved to our Inbox successfully"
          );
          try {
            if ("BroadcastChannel" in window) {
              const bc = new BroadcastChannel("elbatoul_live_sync");
              bc.postMessage({ type: "NEW_LEAD", ts: Date.now() });
              bc.close();
            }
          } catch (_) {}
        }
      } catch (_) {}
    }

    document.getElementById("inquiry-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      if (!e.currentTarget.reportValidity()) return;
      await recordLeadInInbox("whatsapp");
      const wa = cleanWa((DATA.contact && (DATA.contact.whatsapp || DATA.contact.mobile1)) || "");
      if (!wa) return;
      window.open("https://wa.me/" + wa + "?text=" + encodeURIComponent(buildQuoteMsg()), "_blank", "noopener,noreferrer");
    });

    document.getElementById("inq-mail-btn").addEventListener("click", async function () {
      const form = document.getElementById("inquiry-form");
      if (!form.reportValidity()) return;
      await recordLeadInInbox("gmail");
      const mail = (DATA.contact && DATA.contact.gmail) ? DATA.contact.gmail.trim() : "";
      if (!mail) return;
      const subj = isAr() ? "طلب مقايسة ومعاينة — موقع البتول" : "Quotation Request — El-Batoul";
      window.location.href = "mailto:" + mail + "?subject=" + encodeURIComponent(subj) + "&body=" + encodeURIComponent(buildQuoteMsg());
    });

    // Live Sync from Admin Dashboard
    if ("BroadcastChannel" in window) {
      const bc = new BroadcastChannel("elbatoul_live_sync");
      bc.onmessage = function (ev) {
        if (ev.data && ev.data.type === "CMS_UPDATED" && ev.data.data) {
          DATA = ev.data.data;
          renderAll();
          observeReveals();
        } else {
          fetchApiJson("/api/data", 1800).then(function (out) {
            if (out && out.ok && out.data) {
              DATA = out.data;
              renderAll();
              observeReveals();
            }
          });
        }
      };
    }

    document.addEventListener("visibilitychange", async function () {
      if (document.visibilityState === "visible") {
        const out = await fetchApiJson("/api/data", 1800);
        if (out && out.ok && out.data) {
          DATA = out.data;
          renderAll();
          observeReveals();
        }
      }
    });
  }

  function observeReveals() {
    const items = document.querySelectorAll(".reveal:not(.is-visible)");
    if (!("IntersectionObserver" in window)) {
      items.forEach(function (el) { el.classList.add("is-visible"); });
      return;
    }
    try {
      const io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            en.target.classList.add("is-visible");
            io.unobserve(en.target);
          }
        });
      }, { threshold: 0.04, rootMargin: "80px 0px" });
      items.forEach(function (el) { io.observe(el); });
    } catch (_) {
      items.forEach(function (el) { el.classList.add("is-visible"); });
    }

    setTimeout(function () {
      const vh = window.innerHeight || document.documentElement.clientHeight || 900;
      document.querySelectorAll(".reveal:not(.is-visible)").forEach(function (el) {
        const rect = el.getBoundingClientRect();
        if (rect.top < vh + 120) el.classList.add("is-visible");
      });
    }, 900);

    try {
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
    } catch (_) {}
  }

  async function init() {
    const out = await fetchApiJson("/api/data", window.location.protocol.startsWith("http") ? 5000 : 1600);
    if (out && out.ok && out.data) {
      DATA = out.data;
    } else if (!window.location.protocol.startsWith("http")) {
      try {
        const draft = localStorage.getItem("elbatoul_cms_local");
        if (draft) {
          const parsed = JSON.parse(draft);
          const base = window.ELBATOUL_DATA || {};
          DATA = Object.assign({}, base, parsed, {
            ui: Object.assign({}, base.ui || {}, (parsed && parsed.ui) || {})
          });
        }
      } catch (_) {}
    }

    document.getElementById("year-num").textContent = String(new Date().getFullYear());
    renderAll();
    bindEvents();
    observeReveals();
    startHeroAutoplay();
  }

  init();
})();
