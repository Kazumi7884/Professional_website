/* v10 content.js
   Manifest-driven content rendering for posts, hubs, courses, related items, and search.
*/
(function () {
  "use strict";

  const KAZ = (window.KAZ = window.KAZ || {});
  KAZ.content = KAZ.content || {};

  const state = { cache: Object.create(null) };
  const EMPTY_GROUP = Object.freeze([]);

  function esc(value) {
    return String(value || "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function toHref(raw) {
    const value = String(raw || "").trim();
    if (!value || value === "#" || /^javascript:/i.test(value)) return "";
    if (/^https?:\/\//i.test(value) || value.startsWith("#")) return value;
    return value.startsWith("/") ? value : "/" + value.replace(/^\/+/, "");
  }

  function currentPath() {
    let path = String(location.pathname || "").trim();
    if (!path) return "/index.html";
    return path === "/" ? "/index.html" : path;
  }

  function sortByUpdated(items) {
    return (Array.isArray(items) ? items : []).slice().sort(function (a, b) {
      const ao = Number(a && a.order);
      const bo = Number(b && b.order);
      if (Number.isFinite(ao) && Number.isFinite(bo) && ao !== bo) return ao - bo;
      const ad = String((a && (a.updated || a.date)) || "");
      const bd = String((b && (b.updated || b.date)) || "");
      return bd.localeCompare(ad);
    });
  }

  function fetchJson(path, cacheKey) {
    const key = cacheKey || path;
    if (state.cache[key]) return Promise.resolve(state.cache[key]);
    return KAZ.fetchJsonCached(path, { cacheKey: key, timeoutMs: 10000, forceRefresh: true }).then(function (data) {
      state.cache[key] = data;
      return data;
    });
  }

  function loadRegistry() {
    return fetchJson("/data/content_registry.json", "content-registry").then(function (data) {
      return data && Array.isArray(data.routes) ? data : { routes: [], counts: {} };
    });
  }

  function loadPostsMap() {
    return fetchJson("/data/posts.json", "posts-map").then(function (data) {
      return data && typeof data === "object" && !Array.isArray(data) ? data : {};
    });
  }

  function loadPostsIndex() {
    return fetchJson("/data/posts_index.json", "posts-index").then(function (data) {
      return Array.isArray(data) ? data : [];
    });
  }

  function loadSearchIndex() {
    return fetchJson("/data/search_index.json", "search-index").then(function (data) {
      return Array.isArray(data) ? data : [];
    });
  }

  function loadHubs() {
    return fetchJson("/data/hubs.json", "hubs").then(function (data) {
      return data && typeof data === "object" && !Array.isArray(data) ? data : {};
    });
  }

  function loadCourses() {
    return fetchJson("/data/courses.json", "courses").then(function (data) {
      return data && typeof data === "object" && !Array.isArray(data) ? data : {};
    });
  }

  function pill(text, className) {
    if (!text) return "";
    return '<span class="' + esc(className || "tag tag--lang") + '">' + esc(text) + "</span>";
  }

  function renderCard(item, options) {
    const opts = options || {};
    const href = toHref(item.href || item.canonical_path || item.path);
    const kind = String(item.kind || item.type || "page");
    const tags = Array.isArray(item.tags) ? item.tags.slice(0, 4) : [];
    const meta = [];
    if (item.updated) meta.push("Updated: " + String(item.updated));
    if (item.owner_topic && opts.showOwner) meta.push(String(item.owner_topic));
    const title = esc(item.title || "Untitled");
    return (
      '<article class="card post-card">'
      + '<h3 class="post-title">' + (href ? '<a href="' + esc(href) + '">' + title + "</a>" : "<span>" + title + "</span>") + "</h3>"
      + '<p class="muted post-summary">' + esc(item.summary || "No summary available.") + "</p>"
      + (meta.length ? '<p class="muted meta-row">' + esc(meta.join(" | ")) + "</p>" : "")
      + '<div class="pill-row">'
      + pill(kind, "tag tag--framework")
      + tags.map(function (tag) { return pill(tag, "tag tag--lang"); }).join("")
      + "</div>"
      + "</article>"
    );
  }

  function renderEmpty(mount, message) {
    mount.innerHTML = '<article class="card empty-state"><p class="muted">' + esc(message) + "</p></article>";
  }

  function writeCards(mount, items, options) {
    const list = sortByUpdated(items);
    if (!list.length) {
      renderEmpty(mount, (options && options.emptyMessage) || "Nothing to show here yet.");
      return;
    }
    const count = Number(mount.getAttribute("data-count") || 0);
    const visible = count > 0 ? list.slice(0, count) : list;
    mount.innerHTML = visible.map(function (item) {
      return renderCard(item, options);
    }).join("");
  }

  function renderCourseCard(course) {
    const sections = Array.isArray(course.sections) ? course.sections : [];
    const completed = sections.filter(function (section) {
      return Boolean(section && section.completed);
    }).length;
    const progress = sections.length ? completed + "/" + sections.length + " sections" : "Course planned";
    return (
      '<article class="card post-card">'
      + '<h3 class="post-title">' + esc(course.title || course.id || "Course") + "</h3>"
      + '<p class="muted post-summary">' + esc(course.provider || "Course") + "</p>"
      + '<div class="pill-row">'
      + pill(progress, "tag tag--framework")
      + (course.level ? pill(course.level, "tag tag--lang") : "")
      + "</div>"
      + "</article>"
    );
  }

  KAZ.content.initRecentPosts = function initRecentPosts() {
    const mount = KAZ.qs(KAZ.selectors.recentPosts);
    if (!mount) return Promise.resolve();
    return loadPostsIndex().then(function (items) {
      writeCards(mount, items, { emptyMessage: "No posts published yet." });
    });
  };

  KAZ.content.initPostLists = function initPostLists() {
    const mounts = KAZ.qsa(KAZ.selectors.postList);
    if (!mounts.length) return Promise.resolve();
    return loadPostsMap().then(function (groups) {
      mounts.forEach(function (mount) {
        const key = String(mount.getAttribute("data-post-list") || "").trim().toLowerCase();
        writeCards(mount, groups[key] || EMPTY_GROUP, { emptyMessage: "No posts published here yet." });
      });
    });
  };

  KAZ.content.initHubLists = function initHubLists() {
    const mounts = KAZ.qsa(KAZ.selectors.hubList);
    if (!mounts.length) return Promise.resolve();
    return loadHubs().then(function (groups) {
      mounts.forEach(function (mount) {
        const key = String(mount.getAttribute("data-hub-list") || "").trim();
        writeCards(mount, groups[key] || EMPTY_GROUP, { emptyMessage: "Linked content will appear here once available.", showOwner: true });
      });
    });
  };

  KAZ.content.initCourseLists = function initCourseLists() {
    const mounts = KAZ.qsa(KAZ.selectors.courseList);
    if (!mounts.length) return Promise.resolve();
    return loadCourses().then(function (courses) {
      mounts.forEach(function (mount) {
        const key = String(mount.getAttribute("data-course-list") || "").trim().toLowerCase();
        const group = Array.isArray(courses[key]) ? courses[key] : EMPTY_GROUP;
        if (!group.length) {
          renderEmpty(mount, "No course tracking has been added here yet.");
          return;
        }
        mount.innerHTML = group.map(renderCourseCard).join("");
      });
    });
  };

  KAZ.content.initRelatedPosts = function initRelatedPosts() {
    const mounts = KAZ.qsa(KAZ.selectors.relatedPosts);
    if (!mounts.length) return Promise.resolve();
    return loadRegistry().then(function (registry) {
      const routes = Array.isArray(registry.routes) ? registry.routes : [];
      const current = routes.find(function (item) {
        return item.canonical_path === currentPath();
      });
      mounts.forEach(function (mount) {
        if (!current) {
          renderEmpty(mount, "Related content will appear once this page is in the registry.");
          return;
        }
        const relatedIds = Array.isArray(current.related_ids) ? current.related_ids : [];
        let items = routes.filter(function (item) {
          return relatedIds.includes(item.id);
        });
        if (!items.length) {
          items = routes.filter(function (item) {
            return item.id !== current.id && item.owner_topic === current.owner_topic && item.searchable;
          });
        }
        writeCards(mount, items, { emptyMessage: "No related content has been linked yet.", showOwner: true });
      });
    });
  };

  function renderSearchResults(mount, items) {
    if (!items.length) {
      renderEmpty(mount, "No matches. Try a different term.");
      return;
    }
    mount.innerHTML = items.slice(0, 80).map(function (item) {
      return renderCard(item, { showOwner: true });
    }).join("");
  }

  KAZ.content.initSearchPage = function initSearchPage() {
    if (!KAZ.isFeatureEnabled("searchPage")) return Promise.resolve();
    const input = KAZ.qs("#searchInput");
    const results = KAZ.qs("#searchResults");
    const chips = KAZ.qs("#searchChips");
    if (!input || !results) return Promise.resolve();

    return loadSearchIndex().then(function (items) {
      function render(query) {
        const needle = String(query || "").trim().toLowerCase();
        const filtered = needle
          ? items.filter(function (item) {
              const hay = [item.title, item.summary, (item.tags || []).join(" "), item.owner_topic, item.kind].join(" ").toLowerCase();
              return hay.includes(needle);
            })
          : items;
        renderSearchResults(results, filtered);
        KAZ.announce(filtered.length + " search results updated");
      }

      input.addEventListener("input", KAZ.debounce(function () {
        render(input.value);
      }, 120));

      if (chips) {
        const counts = Object.create(null);
        items.forEach(function (item) {
          (item.tags || []).forEach(function (tag) {
            const key = String(tag || "").trim().toLowerCase();
            if (!key) return;
            counts[key] = (counts[key] || 0) + 1;
          });
        });
        chips.innerHTML = Object.entries(counts)
          .sort(function (a, b) { return b[1] - a[1]; })
          .slice(0, 10)
          .map(function (entry) {
            return '<button class="pill" type="button" data-search-chip="' + esc(entry[0]) + '">' + esc(entry[0]) + "</button>";
          }).join("");
        chips.addEventListener("click", function (event) {
          const chip = event.target.closest("[data-search-chip]");
          if (!chip) return;
          input.value = chip.getAttribute("data-search-chip") || "";
          render(input.value);
        });
      }

      render(input.value);
    });
  };

  KAZ.content.init = function initContent() {
    return Promise.all([
      KAZ.content.initRecentPosts(),
      KAZ.content.initPostLists(),
      KAZ.content.initHubLists(),
      KAZ.content.initCourseLists(),
      KAZ.content.initRelatedPosts(),
      KAZ.content.initSearchPage()
    ]);
  };

  if (KAZ.site && typeof KAZ.site.register === "function") {
    KAZ.site.register("content", KAZ.content.init, { featureFlag: "content", order: 20 });
  } else {
    document.addEventListener("DOMContentLoaded", KAZ.content.init, { once: true });
  }
})();
