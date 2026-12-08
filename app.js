/* El-Batoul for Aluminum Works — Ultra-Fast Vanilla Interactive Controller */
(function () {
  "use strict";

  const DATA = window.ELBATOUL_DATA;
  if (!DATA) return;

  const state = {
    lang: (function () {
      try {
        const param = new URLSearchParams(window.location.search).get("lang");
        if (param === "ar" || param === "en") return param;
        const saved = localStorage.getItem("elbatoul_lang");
        return saved === "ar" ? "ar" : "en";
      } catch (_) {
        return "en";
      }
    })(),
    activeHotspot: "curtain",
    activeMvgTab: "mission",
    serviceDivision: "all",
    serviceQuery: "",
    projectRegion: "all",
    projectQuery: "",
    projectView: "grid",
    countersAnimated: false,
    modalServiceId: null
  };

  /* Crisp Architectural SVG Icon Library */
  const SERVICE_ICONS = {
    facade: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></svg>',
    outdoor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 10h18M5 10V6l7-3 7 3v4M6 10v10M18 10v10M3 20h18M10 14h4"/></svg>',
    pool: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M2 16c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5M2 20c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5"/><path d="M4 11V7a8 8 0 0 1 16 0v4M8 4.8V11M16 4.8V11"/></svg>',
    window: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="3" width="16" height="18" rx="1"/><path d="M12 3v18M4 12h16"/></svg>',
    shutter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="3" width="16" height="18" rx="1"/><path d="M4 7h16M4 11h16M4 15h16"/></svg>',
    blinds: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 5h18M5 5v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V5"/><path d="M8 5v13M16 5v13M12 18v3"/></svg>',
    shower: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M5 3v18M5 5h10a4 4 0 0 1 4 4v12M3 21h18"/><path d="M12 8v2M10 12v1M14 12v1M12 15v1"/></svg>',
    matte: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M8 8l3-2M12 13l5-3M8 17l4-2.5"/></svg>',
    tempered: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="3" width="16" height="18" rx="1"/><path d="M8 7l4-4M8 14l8-8"/></svg>',
    sliding: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="16" rx="1"/><path d="M12 4v16M7 12h3m-1.5-1.5L10 12l-1.5 1.5"/></svg>',
    folding: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 5l4.5 2v10L3 19V5zM7.5 7l4.5-2v14l-4.5-2V7zM12 5l4.5 2v10L12 19V5zM16.5 7L21 5v14l-4.5-2V7z"/></svg>',
    guillotine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="3" width="16" height="18" rx="1"/><path d="M4 10h16M4 15h16M12 6v2M10 7l2-2 2 2"/></svg>',
    skylight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><polygon points="2,18 12,5 22,18"/><path d="M12 5v13M7 11.5L12 18M17 11.5L12 18"/></svg>',
    motorRoof: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 10l9-6 9 6"/><path d="M5 10v10M19 10v10M8 13h8M10 17h4"/></svg>',
    revolving: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16M3 20h18"/></svg>',
    handrail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 10h18M4 10v10M20 10v10M8 10v10M16 10v10M3 19h18"/></svg>',
    pergola: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M2 7h20M4 7v13M20 7v13M7 4v3M12 4v3M17 4v3M2 20h20"/></svg>',
    louver: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 6h18M5 6v14M19 6v14"/><path d="M7 9l3-3M11 9l3-3M15 9l3-3"/></svg>',
    tent: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 10c4-4 14-4 18 0M4 10v10M20 10v10M8 8.5v4M12 8v4.5M16 8.5v4"/></svg>',
    parasol: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 3L3 11h18L12 3z"/><path d="M12 11v10M8 21h8"/></svg>'
  };

  const SOCIAL_ICONS = {
    facebook: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 9H16V6h-2.5C11.57 6 10 7.57 10 9.5V11H8v3h2v7h3v-7h2.3l.7-3h-3V9.5c0-.28.22-.5.5-.5Z"/></svg>',
    instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>',
    youtube: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21.58 7.19a2.75 2.75 0 0 0-1.94-1.95C17.93 4.78 12 4.78 12 4.78s-5.93 0-7.64.46A2.75 2.75 0 0 0 2.42 7.2 28.6 28.6 0 0 0 2 12a28.6 28.6 0 0 0 .42 4.81 2.75 2.75 0 0 0 1.94 1.95c1.71.46 7.64.46 7.64.46s5.93 0 7.64-.46a2.75 2.75 0 0 0 1.94-1.95A28.6 28.6 0 0 0 22 12a28.6 28.6 0 0 0-.42-4.81ZM10 15V9l5.2 3-5.2 3Z"/></svg>',
    tiktok: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.6 5.82s.51.5 0 0A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5c-1.42 0-2.6-1.16-2.6-2.6 0-1.72 1.66-3.01 3.37-2.48V9.66c-3.45-.46-6.47 2.22-6.47 5.64 0 3.33 2.76 5.7 5.69 5.7 3.14 0 5.69-2.55 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3s-1.88.09-3.24-1.48Z"/></svg>',
    linkedin: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5a1.96 1.96 0 1 0 0 3.92 1.96 1.96 0 0 0 0-3.92ZM20.44 13.02c0-3.03-1.62-4.44-3.78-4.44-1.74 0-2.52.96-2.96 1.63V8.5h-3.37c.04.95 0 11 0 11h3.37v-6.14c0-.33.02-.66.12-.9.26-.66.86-1.34 1.86-1.34 1.31 0 1.84 1 1.84 2.47v5.91h3.38v-6.48Z"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.24 3H21l-6.56 7.5L22 21h-6.06l-4.74-6.2L5.78 21H3l7.02-8.02L2.72 3h6.21l4.29 5.67L18.24 3Zm-1.06 16.2h1.68L8.02 4.7H6.22l10.96 14.5Z"/></svg>'
  };

  function getByPath(obj, path) {
    return path.split(".").reduce(function (acc, key) {
      return acc && acc[key] !== undefined ? acc[key] : null;
    }, obj);
  }

  function t(path) {
    return getByPath(DATA.ui[state.lang], path) || "";
  }

  function isAr() {
    return state.lang === "ar";
  }

  function applyStaticTranslations() {
    const html = document.documentElement;
    html.lang = state.lang;
    html.dir = isAr() ? "rtl" : "ltr";

    document.title = isAr()
      ? "البتول لأعمال الألوميتال | الواجهات الزجاجية، البرجولات الذكية والسيكوريت"
      : "El-Batoul for Aluminum Works | Aluminum, Glass Facades & Smart Pergolas";

    const langLabel = isAr() ? "English" : "العربية";
    document.getElementById("lang-label").textContent = langLabel;
    document.getElementById("mobile-lang-toggle").textContent = langLabel;

    document.getElementById("topbar-address").textContent = isAr() ? DATA.brand.addressShortAr : DATA.brand.addressShortEn;
    document.getElementById("contact-address-full").textContent = isAr() ? DATA.brand.addressAr : DATA.brand.addressEn;
    document.getElementById("footer-address").textContent = isAr() ? DATA.brand.addressAr : DATA.brand.addressEn;
    document.getElementById("footer-brand-name").textContent = isAr() ? DATA.brand.nameAr : DATA.brand.nameEn;
    document.getElementById("footer-bio").textContent = DATA.ui[state.lang].about.description;

    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      const val = t(el.getAttribute("data-i18n"));
      if (val) el.textContent = val;
    });

    document.getElementById("service-search").placeholder = t("servicesSection.searchPlaceholder");
    document.getElementById("project-search").placeholder = t("projectsSection.searchPlaceholder");
    document.getElementById("newsletter-email").placeholder = t("contactSection.newsletterPlaceholder");
    document.getElementById("about-years-num").textContent = t("about.yearsNum");
  }

  function renderSocials() {
    const html = DATA.brand.socials
      .map(function (s) {
        return '<a href="' + s.url + '" target="_blank" rel="noopener noreferrer" class="social-link" aria-label="' + s.label + '" title="' + s.label + '">' + (SOCIAL_ICONS[s.id] || "") + "</a>";
      })
      .join("");
    document.getElementById("topbar-socials").innerHTML = html;
    document.getElementById("footer-socials").innerHTML = html;
  }

  function renderHeroBlueprint() {
    const hotspots = DATA.ui[state.lang].hero.hotspots;
    const tabsEl = document.getElementById("hero-blueprint-tabs");

    tabsEl.innerHTML = hotspots
      .map(function (h) {
        const active = h.id === state.activeHotspot ? " is-active" : "";
        return '<button type="button" class="blueprint-tab' + active + '" data-hotspot="' + h.id + '" role="tab">' + h.tab + "</button>";
      })
      .join("");

    const current = hotspots.find(function (h) { return h.id === state.activeHotspot; }) || hotspots[0];
    document.getElementById("readout-code").textContent = current.code;
    document.getElementById("readout-title").textContent = current.title;
    document.getElementById("readout-spec").textContent = current.spec;

    document.querySelectorAll(".cad-layer").forEach(function (layer) {
      layer.classList.toggle("is-active", layer.getAttribute("data-layer") === state.activeHotspot);
    });
  }

  function renderAbout() {
    const pillars = DATA.ui[state.lang].about.pillars;
    document.getElementById("about-pillars").innerHTML = pillars
      .map(function (p, i) {
        return '<div class="pillar-card"><div class="pillar-num">0' + (i + 1) + "</div><h3>" + p.title + "</h3><p>" + p.desc + "</p></div>";
      })
      .join("");

    const standards = DATA.ui[state.lang].about.standards;
    document.getElementById("about-standards").innerHTML = standards
      .map(function (item) { return "<li><span>" + item + "</span></li>"; })
      .join("");
  }

  function renderDivisions() {
    const btnText = t("divisionsSection.exploreBtn");
    document.getElementById("divisions-grid").innerHTML = DATA.divisions
      .map(function (d) {
        const title = isAr() ? d.titleAr : d.titleEn;
        const summary = isAr() ? d.summaryAr : d.summaryEn;
        const count = isAr() ? d.countLabelAr : d.countLabelEn;
        return (
          '<button type="button" class="division-card" data-division="' + d.id + '">' +
            '<div class="division-top">' +
              '<span class="division-num">' + d.num + "</span>" +
              '<span class="division-count">' + count + "</span>" +
            "</div>" +
            "<h3>" + title + "</h3>" +
            "<p>" + summary + "</p>" +
            '<span class="division-link">' + btnText + ' <svg class="icon-sm dir-flip" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></span>' +
          "</button>"
        );
      })
      .join("");
  }

  function renderMetrics() {
    const stats = DATA.ui[state.lang].stats;
    document.getElementById("metrics-grid").innerHTML = stats
      .map(function (s, idx) {
        return (
          '<div class="metric-item">' +
            '<div class="metric-value"><span class="counter-num" data-target="' + s.value + '" data-idx="' + idx + '">' + s.value + '</span><span>' + s.suffix + "</span></div>" +
            '<div class="metric-label">' + s.label + "</div>" +
          "</div>"
        );
      })
      .join("");
  }

  function animateCounters() {
    if (state.countersAnimated) return;
    state.countersAnimated = true;

    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelectorAll(".counter-num").forEach(function (el) {
      const target = parseInt(el.getAttribute("data-target"), 10) || 0;
      if (reduced) {
        el.textContent = String(target);
        return;
      }
      const startVal = Math.max(0, Math.floor(target * 0.45));
      const duration = 700;
      const start = performance.now();
      function tick(now) {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        el.textContent = String(Math.round(startVal + (target - startVal) * eased));
        if (progress < 1) {
          requestAnimationFrame(tick);
        }
      }
      requestAnimationFrame(tick);
    });
  }

  function renderFeatures() {
    const reasons = DATA.ui[state.lang].features.reasons;
    document.getElementById("reasons-list").innerHTML = reasons
      .map(function (r) {
        return (
          '<li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg><span>' +
          r +
          "</span></li>"
        );
      })
      .join("");

    const tabs = DATA.ui[state.lang].features.tabs;
    const keys = ["mission", "vision", "goals"];
    document.getElementById("mvg-tabs").innerHTML = keys
      .map(function (k) {
        const active = k === state.activeMvgTab ? " is-active" : "";
        return '<button type="button" class="mvg-tab' + active + '" data-mvg="' + k + '">' + tabs[k].label + "</button>";
      })
      .join("");

    const activeTab = tabs[state.activeMvgTab];
    let bodyHtml = "<h3>" + activeTab.title + "</h3>";
    if (activeTab.items) {
      bodyHtml += '<ul class="mvg-goals-list">' + activeTab.items.map(function (i) { return "<li><span>" + i + "</span></li>"; }).join("") + "</ul>";
    } else {
      bodyHtml += "<p>" + activeTab.body + "</p>";
    }
    document.getElementById("mvg-body").innerHTML = bodyHtml;
  }

  function getDivisionName(divId) {
    const d = DATA.divisions.find(function (item) { return item.id === divId; });
    if (!d) return "";
    return isAr() ? d.titleAr : d.titleEn;
  }

  function renderServiceFilters() {
    const pills = [{ id: "all", label: t("servicesSection.allLabel") + " (" + DATA.services.length + ")" }];
    DATA.divisions.forEach(function (d) {
      const count = DATA.services.filter(function (s) { return s.division === d.id; }).length;
      pills.push({ id: d.id, label: (isAr() ? d.titleAr : d.titleEn) + " (" + count + ")" });
    });

    document.getElementById("service-filters").innerHTML = pills
      .map(function (p) {
        const active = p.id === state.serviceDivision ? " is-active" : "";
        return '<button type="button" class="filter-pill' + active + '" data-sdiv="' + p.id + '">' + p.label + "</button>";
      })
      .join("");
  }

  function renderServices() {
    renderServiceFilters();

    const q = state.serviceQuery.trim().toLowerCase();
    const list = DATA.services.filter(function (s) {
      if (state.serviceDivision !== "all" && s.division !== state.serviceDivision) return false;
      if (!q) return true;
      const haystack = (s.nameEn + " " + s.nameAr + " " + s.briefEn + " " + s.briefAr).toLowerCase();
      return haystack.indexOf(q) !== -1;
    });

    const grid = document.getElementById("services-grid");
    const empty = document.getElementById("services-empty");

    if (list.length === 0) {
      grid.innerHTML = "";
      empty.textContent = t("servicesSection.emptyMsg");
      empty.classList.remove("hidden");
      return;
    }

    empty.classList.add("hidden");
    const detailsBtn = t("servicesSection.detailsBtn");
    const quoteBtn = t("servicesSection.quoteBtn");

    grid.innerHTML = list
      .map(function (s) {
        const name = isAr() ? s.nameAr : s.nameEn;
        const brief = isAr() ? s.briefAr : s.briefEn;
        const divName = getDivisionName(s.division);
        const iconSvg = SERVICE_ICONS[s.icon] || SERVICE_ICONS.facade;
        return (
          '<article class="service-card">' +
            '<div class="service-card-head">' +
              '<div class="service-icon-box" aria-hidden="true">' + iconSvg + "</div>" +
              '<span class="service-div-tag">' + divName + "</span>" +
            "</div>" +
            "<h3>" + name + "</h3>" +
            "<p>" + brief + "</p>" +
            '<div class="service-card-actions">' +
              '<button type="button" class="btn btn-outline" data-service-detail="' + s.id + '">' + detailsBtn + "</button>" +
              '<button type="button" class="btn btn-primary" data-service-quote="' + s.id + '">' + quoteBtn + "</button>" +
            "</div>" +
          "</article>"
        );
      })
      .join("");
  }

  function renderProjectFilters() {
    document.getElementById("project-filters").innerHTML = DATA.projectFilters
      .map(function (f) {
        const active = f.id === state.projectRegion ? " is-active" : "";
        const label = isAr() ? f.labelAr : f.labelEn;
        return '<button type="button" class="filter-pill' + active + '" data-pregion="' + f.id + '">' + label + "</button>";
      })
      .join("");
  }

  function renderProjects() {
    renderProjectFilters();

    const q = state.projectQuery.trim().toLowerCase();
    const list = DATA.projects.filter(function (p) {
      if (state.projectRegion !== "all" && p.region !== state.projectRegion) return false;
      if (!q) return true;
      const haystack = (p.nameEn + " " + p.nameAr + " " + p.regionEn + " " + p.regionAr + " " + p.sectorEn + " " + p.sectorAr).toLowerCase();
      return haystack.indexOf(q) !== -1;
    });

    const container = document.getElementById("projects-container");
    const empty = document.getElementById("projects-empty");

    if (list.length === 0) {
      container.innerHTML = "";
      empty.textContent = t("projectsSection.emptyMsg");
      empty.classList.remove("hidden");
      return;
    }

    empty.classList.add("hidden");

    if (state.projectView === "list") {
      container.className = "projects-table-wrap";
      const hNum = "#";
      const hName = isAr() ? "اسم المشروع" : "Project Name";
      const hLoc = isAr() ? "المنطقة / المدينة" : "Location";
      const hSec = isAr() ? "القطاع" : "Sector";

      container.innerHTML =
        '<table class="projects-table"><thead><tr><th>' + hNum + "</th><th>" + hName + "</th><th>" + hLoc + "</th><th>" + hSec + "</th></tr></thead><tbody>" +
        list
          .map(function (p, i) {
            const idx = String(i + 1).padStart(2, "0");
            const name = isAr() ? p.nameAr : p.nameEn;
            const loc = isAr() ? p.regionAr : p.regionEn;
            const sec = isAr() ? p.sectorAr : p.sectorEn;
            return "<tr><td><strong>" + idx + "</strong></td><td><strong>" + name + "</strong></td><td>" + loc + "</td><td>" + sec + "</td></tr>";
          })
          .join("") +
        "</tbody></table>";
      return;
    }

    container.className = "projects-grid";
    container.innerHTML = list
      .map(function (p, i) {
        const idx = String(i + 1).padStart(2, "0");
        const name = isAr() ? p.nameAr : p.nameEn;
        const loc = isAr() ? p.regionAr : p.regionEn;
        const sec = isAr() ? p.sectorAr : p.sectorEn;
        return (
          '<article class="project-card">' +
            '<div class="project-meta-top">' +
              '<span class="project-idx">PRJ-' + idx + "</span>" +
              '<span class="project-sector">' + sec + "</span>" +
            "</div>" +
            "<h3>" + name + "</h3>" +
            '<div class="project-location">' +
              '<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>' +
              "<span>" + loc + "</span>" +
            "</div>" +
          "</article>"
        );
      })
      .join("");
  }

  function renderPartnersAndHighlights() {
    document.getElementById("partners-strip").innerHTML = DATA.partners
      .map(function (p) { return '<div class="partner-badge">' + p + "</div>"; })
      .join("");

    const readMore = t("clientsSection.readMore");
    document.getElementById("highlights-grid").innerHTML = DATA.highlights
      .map(function (h) {
        const date = isAr() ? h.dateAr : h.dateEn;
        const tag = isAr() ? h.tagAr : h.tagEn;
        const title = isAr() ? h.titleAr : h.titleEn;
        const summary = isAr() ? h.summaryAr : h.summaryEn;
        return (
          '<article class="highlight-card">' +
            '<div class="highlight-meta">' +
              '<span class="highlight-date">' + date + "</span>" +
              '<span class="highlight-tag">' + tag + "</span>" +
            "</div>" +
            "<h4>" + title + "</h4>" +
            "<p>" + summary + "</p>" +
            '<div><button type="button" class="btn btn-outline btn-sm" data-highlight="' + h.id + '">' + readMore + "</button></div>" +
          "</article>"
        );
      })
      .join("");
  }

  function populateServiceSelectAndFooter() {
    const select = document.getElementById("f-service");
    const prev = select.value;
    select.innerHTML = DATA.services
      .map(function (s) {
        const name = isAr() ? s.nameAr : s.nameEn;
        return '<option value="' + s.id + '">' + name + "</option>";
      })
      .join("");
    if (prev) select.value = prev;

    const topIds = [129, 122, 113, 116, 117, 111];
    document.getElementById("footer-top-services").innerHTML = topIds
      .map(function (id) {
        const s = DATA.services.find(function (item) { return item.id === id; });
        if (!s) return "";
        const name = isAr() ? s.nameAr : s.nameEn;
        return '<li><a href="#services" data-footer-svc="' + s.id + '">' + name + "</a></li>";
      })
      .join("");
  }

  function openServiceModal(serviceId) {
    const s = DATA.services.find(function (item) { return item.id === serviceId; });
    if (!s) return;
    state.modalServiceId = serviceId;

    document.getElementById("modal-tag").textContent = getDivisionName(s.division);
    document.getElementById("modal-title").textContent = isAr() ? s.nameAr : s.nameEn;

    const brief = isAr() ? s.briefAr : s.briefEn;
    const specs = isAr() ? s.specsAr : s.specsEn;
    const apps = isAr() ? s.appsAr : s.appsEn;

    document.getElementById("modal-body").innerHTML =
      "<p>" + brief + "</p>" +
      "<h4>" + t("modal.scopeTitle") + "</h4>" +
      '<ul class="modal-spec-list">' + specs.map(function (item) { return "<li>" + item + "</li>"; }).join("") + "</ul>" +
      "<h4>" + t("modal.appsTitle") + "</h4>" +
      '<div class="modal-apps-row">' + apps.map(function (a) { return '<span class="app-chip">' + a + "</span>"; }).join("") + "</div>";

    const quoteBtn = document.getElementById("modal-quote-btn");
    quoteBtn.textContent = t("modal.requestBtn");
    quoteBtn.classList.remove("hidden");
    document.getElementById("modal-dismiss-btn").textContent = t("modal.closeBtn");

    document.getElementById("detail-modal").classList.remove("hidden");
  }

  function openHighlightModal(highlightId) {
    const h = DATA.highlights.find(function (item) { return item.id === highlightId; });
    if (!h) return;
    state.modalServiceId = null;

    document.getElementById("modal-tag").textContent = (isAr() ? h.dateAr : h.dateEn) + " • " + (isAr() ? h.tagAr : h.tagEn);
    document.getElementById("modal-title").textContent = isAr() ? h.titleAr : h.titleEn;
    document.getElementById("modal-body").innerHTML = "<p>" + (isAr() ? h.summaryAr : h.summaryEn) + "</p>";

    document.getElementById("modal-quote-btn").classList.add("hidden");
    document.getElementById("modal-dismiss-btn").textContent = t("modal.closeBtn");
    document.getElementById("detail-modal").classList.remove("hidden");
  }

  function closeModal() {
    document.getElementById("detail-modal").classList.add("hidden");
  }

  function jumpToQuoteForService(serviceId) {
    closeModal();
    const select = document.getElementById("f-service");
    select.value = String(serviceId);
    const s = DATA.services.find(function (item) { return item.id === serviceId; });
    if (s) {
      document.getElementById("f-subject").value = isAr() ? "طلب تسعير: " + s.nameAr : "Quote Request: " + s.nameEn;
    }
    document.getElementById("contact").scrollIntoView({ behavior: "smooth" });
    setTimeout(function () {
      document.getElementById("f-name").focus();
    }, 450);
  }

  function renderAll() {
    applyStaticTranslations();
    renderSocials();
    renderHeroBlueprint();
    renderAbout();
    renderDivisions();
    renderMetrics();
    renderFeatures();
    renderServices();
    renderProjects();
    renderPartnersAndHighlights();
    populateServiceSelectAndFooter();
  }

  function toggleLanguage() {
    state.lang = state.lang === "en" ? "ar" : "en";
    try {
      localStorage.setItem("elbatoul_lang", state.lang);
    } catch (_) {}
    renderAll();
  }

  function bindEvents() {
    document.getElementById("lang-toggle").addEventListener("click", toggleLanguage);
    document.getElementById("mobile-lang-toggle").addEventListener("click", function () {
      toggleLanguage();
      closeMobileDrawer();
    });

    /* Mobile Drawer */
    const drawer = document.getElementById("mobile-drawer");
    const openBtn = document.getElementById("mobile-menu-open");
    function openMobileDrawer() {
      drawer.classList.add("is-open");
      drawer.setAttribute("aria-hidden", "false");
      openBtn.setAttribute("aria-expanded", "true");
    }
    function closeMobileDrawer() {
      drawer.classList.remove("is-open");
      drawer.setAttribute("aria-hidden", "true");
      openBtn.setAttribute("aria-expanded", "false");
    }
    openBtn.addEventListener("click", openMobileDrawer);
    document.getElementById("mobile-menu-close").addEventListener("click", closeMobileDrawer);
    document.getElementById("mobile-drawer-backdrop").addEventListener("click", closeMobileDrawer);
    drawer.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", closeMobileDrawer);
    });

    /* Hero Blueprint Tabs */
    document.getElementById("hero-blueprint-tabs").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-hotspot]");
      if (!btn) return;
      state.activeHotspot = btn.getAttribute("data-hotspot");
      renderHeroBlueprint();
    });

    /* Divisions -> filter Services & scroll */
    document.getElementById("divisions-grid").addEventListener("click", function (e) {
      const card = e.target.closest("[data-division]");
      if (!card) return;
      state.serviceDivision = card.getAttribute("data-division");
      renderServices();
      document.getElementById("services").scrollIntoView({ behavior: "smooth" });
    });

    /* Mission / Vision / Goals Tabs */
    document.getElementById("mvg-tabs").addEventListener("click", function (e) {
      const tab = e.target.closest("[data-mvg]");
      if (!tab) return;
      state.activeMvgTab = tab.getAttribute("data-mvg");
      renderFeatures();
    });

    /* Services Filters & Search */
    document.getElementById("service-filters").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-sdiv]");
      if (!btn) return;
      state.serviceDivision = btn.getAttribute("data-sdiv");
      renderServices();
    });
    document.getElementById("service-search").addEventListener("input", function (e) {
      state.serviceQuery = e.target.value;
      renderServices();
    });
    document.getElementById("services-grid").addEventListener("click", function (e) {
      const det = e.target.closest("[data-service-detail]");
      if (det) {
        openServiceModal(parseInt(det.getAttribute("data-service-detail"), 10));
        return;
      }
      const qBtn = e.target.closest("[data-service-quote]");
      if (qBtn) {
        jumpToQuoteForService(parseInt(qBtn.getAttribute("data-service-quote"), 10));
      }
    });

    /* Projects Filters, Search & View Toggle */
    document.getElementById("project-filters").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-pregion]");
      if (!btn) return;
      state.projectRegion = btn.getAttribute("data-pregion");
      renderProjects();
    });
    document.getElementById("project-search").addEventListener("input", function (e) {
      state.projectQuery = e.target.value;
      renderProjects();
    });
    document.getElementById("view-grid-btn").addEventListener("click", function () {
      state.projectView = "grid";
      document.getElementById("view-grid-btn").classList.add("is-active");
      document.getElementById("view-list-btn").classList.remove("is-active");
      renderProjects();
    });
    document.getElementById("view-list-btn").addEventListener("click", function () {
      state.projectView = "list";
      document.getElementById("view-list-btn").classList.add("is-active");
      document.getElementById("view-grid-btn").classList.remove("is-active");
      renderProjects();
    });

    /* Highlights Read More */
    document.getElementById("highlights-grid").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-highlight]");
      if (!btn) return;
      openHighlightModal(parseInt(btn.getAttribute("data-highlight"), 10));
    });

    /* Footer top services shortcut */
    document.getElementById("footer-top-services").addEventListener("click", function (e) {
      const link = e.target.closest("[data-footer-svc]");
      if (!link) return;
      e.preventDefault();
      openServiceModal(parseInt(link.getAttribute("data-footer-svc"), 10));
    });

    /* Modal Controls */
    document.getElementById("modal-close-btn").addEventListener("click", closeModal);
    document.getElementById("modal-dismiss-btn").addEventListener("click", closeModal);
    document.getElementById("detail-modal").addEventListener("click", function (e) {
      if (e.target.id === "detail-modal") closeModal();
    });
    document.getElementById("modal-quote-btn").addEventListener("click", function () {
      if (state.modalServiceId) jumpToQuoteForService(state.modalServiceId);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        closeModal();
        closeMobileDrawer();
      }
    });

    /* Quote Form -> Live API + Graceful Confirmation */
    document.getElementById("quote-form").addEventListener("submit", function (e) {
      e.preventDefault();
      const form = e.target;
      const btn = document.getElementById("submit-inquiry-btn");
      const feedback = document.getElementById("form-feedback");
      const svcId = parseInt(document.getElementById("f-service").value, 10);
      const svc = DATA.services.find(function (item) { return item.id === svcId; });
      const svcLabel = svc ? (isAr() ? svc.nameAr : svc.nameEn) : "";

      const payload = {
        name: document.getElementById("f-name").value.trim(),
        email: document.getElementById("f-email").value.trim(),
        phone: document.getElementById("f-phone").value.trim(),
        subject: document.getElementById("f-subject").value.trim(),
        message: (svcLabel ? "[" + svcLabel + "] " : "") + document.getElementById("f-message").value.trim()
      };

      btn.disabled = true;
      fetch("https://elbatoul-eg.com/api/message", {
        method: "POST",
        headers: { "Content-Type": "application/json", "lang": state.lang },
        body: JSON.stringify(payload)
      })
        .catch(function () { return null; })
        .finally(function () {
          btn.disabled = false;
          feedback.textContent = t("contactSection.successMsg");
          feedback.classList.remove("hidden");
          form.reset();
        });
    });

    /* WhatsApp Formatted Quote Shortcut */
    document.getElementById("whatsapp-inquiry-btn").addEventListener("click", function () {
      const name = document.getElementById("f-name").value.trim() || "-";
      const phone = document.getElementById("f-phone").value.trim() || "-";
      const svcId = parseInt(document.getElementById("f-service").value, 10);
      const svc = DATA.services.find(function (item) { return item.id === svcId; });
      const svcName = svc ? (isAr() ? svc.nameAr : svc.nameEn) : "";
      const subject = document.getElementById("f-subject").value.trim() || "-";
      const msg = document.getElementById("f-message").value.trim() || "-";

      const text = [
        isAr() ? "طلب تسعير من موقع البتول" : "El-Batoul Quote Inquiry",
        (isAr() ? "الاسم: " : "Name: ") + name,
        (isAr() ? "الهاتف: " : "Phone: ") + phone,
        (isAr() ? "الخدمة: " : "Service: ") + svcName,
        (isAr() ? "الموضوع: " : "Subject: ") + subject,
        (isAr() ? "التفاصيل: " : "Details: ") + msg
      ].join("\n");

      window.open("https://wa.me/" + DATA.brand.whatsappNumber + "?text=" + encodeURIComponent(text), "_blank", "noopener,noreferrer");
    });

    /* Newsletter Form */
    document.getElementById("newsletter-form").addEventListener("submit", function (e) {
      e.preventDefault();
      const emailInput = document.getElementById("newsletter-email");
      const feedback = document.getElementById("newsletter-feedback");
      fetch("https://elbatoul-eg.com/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", "lang": state.lang },
        body: JSON.stringify({ email: emailInput.value.trim() })
      })
        .catch(function () { return null; })
        .finally(function () {
          feedback.textContent = t("contactSection.subSuccessMsg");
          feedback.classList.remove("hidden");
          emailInput.value = "";
        });
    });

    /* Sticky Header & Scroll-to-Top */
    const header = document.getElementById("site-header");
    const topBtn = document.getElementById("scroll-top-btn");
    window.addEventListener("scroll", function () {
      const y = window.scrollY;
      header.classList.toggle("is-scrolled", y > 24);
      topBtn.classList.toggle("hidden", y < 480);
    }, { passive: true });
    topBtn.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  function initObservers() {
    if (!("IntersectionObserver" in window)) {
      document.querySelectorAll(".reveal").forEach(function (el) { el.classList.add("is-visible"); });
      animateCounters();
      return;
    }

    const revealObs = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            revealObs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    document.querySelectorAll(".reveal").forEach(function (el) { revealObs.observe(el); });

    const metricsEl = document.getElementById("metrics");
    const metricObs = new IntersectionObserver(
      function (entries) {
        if (entries[0] && entries[0].isIntersecting) {
          animateCounters();
          metricObs.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    metricObs.observe(metricsEl);
  }

  /* Boot */
  document.getElementById("copyright-year").textContent = String(new Date().getFullYear());
  renderAll();
  bindEvents();
  initObservers();
})();
