/* v11 extras.js
   Canonical progressive enhancement only.
   Keeps scaffolding singular, readable, and calm.
*/
(function () {
  "use strict";

  const KAZ = (window.KAZ = window.KAZ || {});
  KAZ.extras = KAZ.extras || {};

  function qs(selector, root) {
    return (root || document).querySelector(selector);
  }

  function qsa(selector, root) {
    return Array.from((root || document).querySelectorAll(selector));
  }

  function slugify(raw) {
    return String(raw || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function autoYear() {
    const year = document.getElementById("year");
    if (year) year.textContent = String(new Date().getFullYear());
  }

  function dedupe(selector) {
    const nodes = qsa(selector);
    nodes.slice(1).forEach(function (node) {
      node.remove();
    });
  }

  function removeLegacyPagesCrumbs() {
    qsa('nav[aria-label="Breadcrumb"] li, .breadcrumbs li, .breadcrumb li').forEach(function (item) {
      if (String(item.textContent || "").trim().toLowerCase() === "pages") {
        item.remove();
      }
    });
  }

  function cleanModeLabels() {
    qsa("[data-site-mode-label]").forEach(function (node) {
      node.textContent = "Canonical";
    });
    qsa(".site-mode-line").forEach(function (node) {
      node.remove();
    });
  }

  function enhanceHeadings() {
    qsa(".section-title").forEach(function (node) {
      node.classList.add("forerunner-title");
    });
    qsa("main h2").forEach(function (node) {
      node.classList.add("forerunner-heading");
    });
    qsa("main h3").forEach(function (node) {
      node.classList.add("forerunner-subheading");
    });
    qsa("main .hero, main .page-header, main .post-header").forEach(function (node) {
      node.classList.add("forerunner-frame");
    });
  }

  function linkHeadings() {
    const main = qs("main");
    if (!main) return;

    qsa("h2, h3", main).forEach(function (heading, index) {
      if (!heading.id) {
        heading.id = slugify(heading.textContent || "") || "section-" + String(index + 1);
      }
      if (heading.querySelector(".heading-anchor")) return;

      const anchor = document.createElement("a");
      anchor.className = "heading-anchor muted";
      anchor.href = "#" + heading.id;
      anchor.textContent = "";
      anchor.setAttribute("aria-label", "Link to section");
      anchor.innerHTML = "&nbsp;<span aria-hidden=\"true\">#</span>";
      heading.appendChild(anchor);
    });
  }

  function buildToc() {
    const mount = qs("[data-toc]");
    const main = qs("main");
    if (!mount || !main) return;

    const headings = qsa("h2, h3", main).filter(function (heading) {
      return !heading.closest("#footer-cta") && !heading.closest("footer");
    });

    if (headings.length < 3) {
      mount.remove();
      return;
    }

    mount.innerHTML = [
      '<h2 class="toc-title">On this page</h2>',
      '<nav aria-label="On this page"><ol class="toc-list"></ol></nav>'
    ].join("");

    const list = mount.querySelector(".toc-list");
    headings.forEach(function (heading) {
      if (!heading.id) return;
      const item = document.createElement("li");
      item.className = "toc-item toc-item--" + heading.tagName.toLowerCase();
      const link = document.createElement("a");
      link.setAttribute("href", "#" + encodeURIComponent(heading.id));
      link.textContent = String(heading.textContent || "").replace(/\s+#$/, "");
      item.appendChild(link);
      list.appendChild(item);
    });
  }

  const INTERFACE_PROFILES = ["balanced", "resident", "forerunner"];
  const PROFILE_STORAGE_KEY = "kaz_interface_profile";
  const PROFILE_THEME_COLORS = {
    balanced: "#07060b",
    resident: "#110708",
    forerunner: "#06101a"
  };

  const PROTOTYPE_SEARCH_INDEX = [
    {
      title: "Main landing page",
      page: "home",
      group: "Site",
      description: "High-level entry point with system feed and grouped track overview."
    },
    {
      title: "C# learning track",
      page: "learning",
      group: "Learning",
      description: "Canonical learning track with posts, blog content, projects, and resources."
    },
    {
      title: "Misc writing",
      page: "misc",
      group: "Personal",
      description: "Personal writing, reviews, setup notes, and hobbies."
    },
    {
      title: "Start here and site systems",
      page: "site",
      group: "Site",
      description: "Navigation, onboarding, manifest direction, and system pages."
    },
    {
      title: "Recent projects",
      page: "home",
      group: "Projects",
      description: "Operational and portfolio project highlights."
    },
    {
      title: "Learning map",
      page: "site",
      group: "Site",
      description: "Grouped language and framework route structure."
    }
  ];

  function normaliseProfile(value) {
    const profile = String(value || "").trim().toLowerCase();
    return INTERFACE_PROFILES.includes(profile) ? profile : "balanced";
  }

  function applyInterfaceProfile(rawProfile, options) {
    const opts = options || {};
    const profile = normaliseProfile(rawProfile);
    const root = document.documentElement;
    const body = document.body;
    root.setAttribute("data-interface-theme", profile);
    if (body) body.setAttribute("data-interface-theme", profile);

    qsa("[data-interface-profile]").forEach(function (button) {
      const isActive = normaliseProfile(button.getAttribute("data-interface-profile")) === profile;
      button.setAttribute("aria-pressed", String(isActive));
    });

    const themeMeta = qs('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute("content", PROFILE_THEME_COLORS[profile] || PROFILE_THEME_COLORS.balanced);

    if (opts.persist) {
      try {
        window.localStorage.setItem(PROFILE_STORAGE_KEY, profile);
      } catch (err) {
        // Ignore storage failures.
      }
    }

    if (KAZ.events && typeof KAZ.events.emit === "function") {
      KAZ.events.emit("interface:profile", { profile: profile });
    }

    if (KAZ.prototypePreview && typeof KAZ.prototypePreview.pushLog === "function" && opts.log !== false) {
      KAZ.prototypePreview.pushLog("Theme profile updated", "Profile changed to " + profile + ".");
    }
  }

  function initInterfaceProfiles() {
    let saved = "";
    try {
      saved = window.localStorage.getItem(PROFILE_STORAGE_KEY) || "";
    } catch (err) {
      saved = "";
    }

    const bodyProfile = document.body ? document.body.getAttribute("data-interface-theme") : "";
    applyInterfaceProfile(saved || bodyProfile || "balanced", { persist: false, log: false });

    document.addEventListener("click", function (event) {
      const button = event.target && event.target.closest
        ? event.target.closest("[data-interface-profile]")
        : null;
      if (!button) return;
      applyInterfaceProfile(button.getAttribute("data-interface-profile"), { persist: true });
    });
  }

  function setPressed(buttons, activeValue, attrName) {
    buttons.forEach(function (button) {
      const value = String(button.getAttribute(attrName) || "");
      const active = value === activeValue;
      button.setAttribute("aria-pressed", String(active));
      button.setAttribute("aria-selected", String(active));
    });
  }

  function pushPrototypeLogFactory(mount) {
    const entries = [
      { label: "Iteration 1 armed", detail: "Ambient shell motion initialised." },
      { label: "Iteration 2 armed", detail: "Reactive panel spotlight engaged." }
    ];

    function render() {
      if (!mount) return;
      mount.innerHTML = "";
      entries.slice(0, 7).forEach(function (entry) {
        const item = document.createElement("div");
        item.className = "activity-log__item";
        const label = document.createElement("strong");
        const detail = document.createElement("span");
        label.textContent = entry.label;
        detail.textContent = entry.detail;
        item.appendChild(label);
        item.appendChild(detail);
        mount.appendChild(item);
      });
    }

    render();

    return function pushLog(label, detail) {
      entries.unshift({
        label: String(label || "Activity"),
        detail: String(detail || "Interface updated.")
      });
      entries.length = Math.min(entries.length, 7);
      render();
    };
  }

  function initSpotlights(root) {
    qsa("[data-spotlight]", root).forEach(function (node) {
      node.addEventListener("pointermove", function (event) {
        const rect = node.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
        const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
        node.style.setProperty("--spot-x", x.toFixed(2) + "%");
        node.style.setProperty("--spot-y", y.toFixed(2) + "%");
        node.classList.add("is-spotlit");
      });
      node.addEventListener("pointerleave", function () {
        node.classList.remove("is-spotlit");
      });
    });
  }

  function initReveals(root) {
    const items = qsa(".interface-reveal", root);
    if (!items.length) return;
    if ((KAZ.prefersReducedMotion && KAZ.prefersReducedMotion()) || typeof IntersectionObserver !== "function") {
      items.forEach(function (item) {
        item.classList.add("is-visible");
      });
      return;
    }

    const observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.14 });

    items.forEach(function (item) {
      observer.observe(item);
    });
  }

  function initPrototypePreview() {
    const root = qs("[data-site-prototype]");
    if (!root) return;

    const pushLog = pushPrototypeLogFactory(qs("[data-activity-log]", root));
    KAZ.prototypePreview = { pushLog: pushLog };

    let currentPage = "home";
    let learningPanel = "posts";
    let miscFilter = "latest";

    function setPreview(page) {
      const next = ["home", "learning", "misc", "site"].includes(page) ? page : "home";
      currentPage = next;
      qsa("[data-prototype-page]", root).forEach(function (panel) {
        const active = panel.getAttribute("data-prototype-page") === next;
        panel.hidden = !active;
        panel.classList.toggle("is-active", active);
      });

      qsa("[data-preview-page]", root).forEach(function (button) {
        const active = button.getAttribute("data-preview-page") === next;
        button.setAttribute("aria-selected", String(active));
      });

      const label = qs("[data-current-preview]", root);
      if (label) {
        label.textContent = next === "home"
          ? "main landing page"
          : next === "learning"
            ? "learning track page"
            : next === "misc"
              ? "misc blogs page"
              : "site systems page";
      }
      pushLog("Preview route changed", "Showing " + next + " view.");
    }

    function setLearningPanel(panel) {
      learningPanel = ["posts", "blog", "projects", "resources"].includes(panel) ? panel : "posts";
      setPressed(qsa("[data-learning-panel]", root), learningPanel, "data-learning-panel");
      qsa("[data-learning-content]", root).forEach(function (node) {
        const active = node.getAttribute("data-learning-content") === learningPanel;
        node.hidden = !active;
        node.classList.toggle("is-active", active);
      });
      const title = qs("[data-learning-title]", root);
      if (title) title.textContent = learningPanel.charAt(0).toUpperCase() + learningPanel.slice(1);
      pushLog("Learning sub-panel", "Focused panel: " + learningPanel + ".");
    }

    function setMiscFilter(filter) {
      miscFilter = ["latest", "reviews", "hobbies", "all"].includes(filter) ? filter : "latest";
      setPressed(qsa("[data-misc-filter]", root), miscFilter, "data-misc-filter");
      qsa("[data-misc-content]", root).forEach(function (node) {
        const active = node.getAttribute("data-misc-content") === miscFilter;
        node.hidden = !active;
        node.classList.toggle("is-active", active);
      });
      const title = qs("[data-misc-title]", root);
      if (title) title.textContent = miscFilter.charAt(0).toUpperCase() + miscFilter.slice(1);
      pushLog("Misc filter updated", "Filter set to " + miscFilter + ".");
    }

    qsa("[data-preview-page]", root).forEach(function (button) {
      button.addEventListener("click", function () {
        setPreview(button.getAttribute("data-preview-page"));
      });
    });

    qsa("[data-preview-jump]", root).forEach(function (button) {
      button.addEventListener("click", function () {
        setPreview(button.getAttribute("data-preview-jump"));
      });
    });

    qsa("[data-learning-panel]", root).forEach(function (button) {
      button.addEventListener("click", function () {
        setLearningPanel(button.getAttribute("data-learning-panel"));
      });
    });

    qsa("[data-misc-filter]", root).forEach(function (button) {
      button.addEventListener("click", function () {
        setMiscFilter(button.getAttribute("data-misc-filter"));
      });
    });

    const metrics = qsa("[data-metric]", root).map(function (node) {
      return {
        node: node,
        value: Number(node.getAttribute("data-value") || 0)
      };
    });

    function renderMetric(metric) {
      const value = Math.max(18, Math.min(98, Math.round(metric.value)));
      const readout = qs("[data-metric-readout]", metric.node);
      const fill = qs("[data-metric-fill]", metric.node);
      metric.value = value;
      metric.node.setAttribute("data-value", String(value));
      if (readout) readout.textContent = value + "%";
      if (fill) fill.style.width = value + "%";
    }

    metrics.forEach(renderMetric);
    if (!(KAZ.prefersReducedMotion && KAZ.prefersReducedMotion())) {
      let tick = 0;
      window.setInterval(function () {
        tick += 1;
        metrics.forEach(function (metric, index) {
          const direction = (tick + index) % 2 === 0 ? 1 : -1;
          metric.value += direction * (2 + index);
          renderMetric(metric);
        });
      }, 1400);
    }

    const drawer = qs("[data-search-drawer]", root);
    const input = qs("[data-search-query]", root);
    const results = qs("[data-search-results]", root);

    function renderSearch(query) {
      if (!results) return;
      const needle = String(query || "").trim().toLowerCase();
      const matches = needle
        ? PROTOTYPE_SEARCH_INDEX.filter(function (item) {
            return [item.title, item.group, item.description].join(" ").toLowerCase().includes(needle);
          })
        : PROTOTYPE_SEARCH_INDEX;

      results.innerHTML = "";
      if (!matches.length) {
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = "No matching routes in the prototype index.";
        results.appendChild(empty);
        return;
      }

      matches.forEach(function (item) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "search-result";
        button.setAttribute("data-search-page", item.page);

        const title = document.createElement("strong");
        const description = document.createElement("span");
        const group = document.createElement("span");
        title.textContent = item.title;
        description.textContent = item.description;
        group.textContent = item.group;
        button.appendChild(title);
        button.appendChild(description);
        button.appendChild(group);
        results.appendChild(button);
      });
    }

    function setSearchState(isOpen) {
      if (!drawer) return;
      const open = Boolean(isOpen);
      drawer.hidden = !open;
      drawer.setAttribute("aria-hidden", String(!open));
      document.body.classList.toggle("has-search-drawer-open", open);
    }

    function openSearch() {
      if (!drawer) return;
      setSearchState(true);
      renderSearch(input ? input.value : "");
      pushLog("Search opened", "Command-style search drawer engaged.");
      window.setTimeout(function () {
        if (input) input.focus();
      }, 0);
    }

    function closeSearch() {
      if (!drawer) return;
      setSearchState(false);
    }

    qsa("[data-search-open]", root).forEach(function (button) {
      button.addEventListener("click", openSearch);
    });
    qsa("[data-search-close]", root).forEach(function (button) {
      button.addEventListener("click", closeSearch);
    });
    if (input) {
      input.addEventListener("input", function () {
        renderSearch(input.value);
      });
    }
    if (results) {
      results.addEventListener("click", function (event) {
        const button = event.target.closest("[data-search-page]");
        if (!button) return;
        setPreview(button.getAttribute("data-search-page"));
        closeSearch();
      });
    }
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeSearch();
    });

    initSpotlights(root);
    initReveals(root);
    setPreview(currentPage);
    setLearningPanel(learningPanel);
    setMiscFilter(miscFilter);
  }

  function normaliseScaffold() {
    dedupe(".skip-link");
    dedupe("[data-toc]");
    dedupe("#footer-cta");
    dedupe(".noscript-note");
  }

  function init() {
    autoYear();
    normaliseScaffold();
    removeLegacyPagesCrumbs();
    initInterfaceProfiles();
    initPrototypePreview();
    cleanModeLabels();
    enhanceHeadings();
    linkHeadings();
    buildToc();
  }

  KAZ.extras.init = init;

  if (KAZ.site && typeof KAZ.site.register === "function") {
    KAZ.site.register("extras", KAZ.extras.init, { featureFlag: "extras", order: 30 });
  } else {
    document.addEventListener("DOMContentLoaded", KAZ.extras.init, { once: true });
  }
})();


/* content-helper local tool */
(function () {
  "use strict";

  var helperRoot = document.querySelector("[data-content-helper='true']");
  if (!helperRoot) {
    return;
  }

  function toTags(value) {
    return String(value || "")
      .split(",")
      .map(function (tag) {
        return tag.trim();
      })
      .filter(Boolean);
  }

  function esc(text) {
    return String(text || "").trim();
  }

  function setVisible(id, show) {
    var el = document.getElementById(id);
    if (!el) return;
    el.hidden = !show;
  }

  var typeEl = document.getElementById("type");
  if (!typeEl) {
    return;
  }

  function updateVisibility(type) {
    var isLearning = type === "learningPost";
    setVisible("courseWrap", isLearning);
    setVisible("sectionWrap", isLearning);
  }

  function build() {
    var type = esc(typeEl.value);
    var title = esc(document.getElementById("title").value);
    var slug = esc(document.getElementById("slug").value);
    var summary = esc(document.getElementById("summary").value);
    var order = Number(document.getElementById("order").value || 1);
    var tags = toTags(document.getElementById("tags").value);
    var group = esc(document.getElementById("group").value);

    var course = esc(document.getElementById("course").value);
    var sectionId = esc(document.getElementById("section").value);

    var pathOut = document.getElementById("pathOut");
    var jsonOut = document.getElementById("jsonOut");
    var hintOut = document.getElementById("hintOut");

    var entry = {};
    var path = "";
    var hint = "";

    if (type === "learningPost") {
      path = "learning/" + course + "/posts/" + slug + ".html";
      entry = {
        id: slug,
        title: title || slug,
        href: path,
        summary: summary || "",
        order: order,
        courseId: course,
        sectionId: sectionId || course + "-s01",
        status: "In progress",
        tags: tags
      };
      hint = "Use this object as a starting point for the matching `data/src/routes.json` record.";
    } else if (type === "personalPost") {
      var postGroup = (group || "miscblogs").toLowerCase();
      if (postGroup !== "reviews" && postGroup !== "miscblogs") {
        postGroup = "miscblogs";
      }

      path = postGroup === "reviews"
        ? "personal/reviews/posts/" + slug + ".html"
        : "personal/misc-blogs/posts/" + slug + ".html";

      entry = {
        id: slug,
        title: title || slug,
        href: path,
        summary: summary || "",
        order: order,
        updated: new Date().toISOString().slice(0, 10),
        minutes: 5,
        tags: tags
      };
      hint = "Use this object as a starting point for the matching `data/src/routes.json` record.";
    } else if (type === "phasMap") {
      path = "phasmophobia/" + slug + ".html";
      entry = {
        title: title || slug,
        href: path,
        summary: summary || "",
        group: group || "Small",
        order: order,
        tags: tags
      };
      hint = "Use this object as a starting point for the matching `data/src/routes.json` record.";
    } else if (type === "phasGhost") {
      path = "phasmophobia/" + slug + ".html";
      entry = {
        title: title || slug,
        href: path,
        summary: summary || "",
        order: order,
        tags: tags
      };
      hint = "Use this object as a starting point for the matching `data/src/routes.json` record.";
    } else if (type === "personalPage") {
      path = slug + ".html";
      entry = {
        label: title || slug,
        href: path,
        order: order
      };
      hint = "Use this object as a starting point for the matching `data/src/routes.json` record.";
    }

    pathOut.textContent = path || "—";
    jsonOut.value = JSON.stringify(entry, null, 2);
    hintOut.textContent = hint;
  }

  updateVisibility(typeEl.value);
  typeEl.addEventListener("change", function () {
    updateVisibility(typeEl.value);
  });

  document.getElementById("generate").addEventListener("click", build);
  document.getElementById("copy").addEventListener("click", async function () {
    var jsonText = document.getElementById("jsonOut").value;
    if (!jsonText) return;
    try {
      await navigator.clipboard.writeText(jsonText);
      document.getElementById("hintOut").textContent = "Copied JSON to clipboard.";
    } catch (err) {
      document.getElementById("hintOut").textContent = "Copy failed. Select the text and copy manually.";
    }
  });
})();
