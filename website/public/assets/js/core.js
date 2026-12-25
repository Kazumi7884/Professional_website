/* v9 core.js
   Shared helpers + deterministic site runtime.
*/
(function () {
  "use strict";

  const KAZ = (window.KAZ = window.KAZ || {});
  const runtime = {
    modules: [],
    started: false,
    failures: [],
    qaMode: new URLSearchParams(window.location.search).get("qa") === "1",
    config: {},
  };

  const DEFAULT_FEATURE_FLAGS = {
    navbar: true,
    content: true,
    extras: true,
    visitors: true,
    phasmophobia: true,
    separators: true,
    terminalEnhancements: true,
    copyCode: true,
    toc: true,
    readingProgress: true,
    lightbox: false,
    themeToggle: false,
    breadcrumbs: true,
    backToTop: true,
    metaInjection: true,
    footerStamp: true,
    prefetchLinks: true,
    searchPage: true,
  };

  KAZ.featureFlags = Object.assign(
    {},
    DEFAULT_FEATURE_FLAGS,
    KAZ.featureFlags || {},
    window.KAZ_FEATURES || {},
  );

  KAZ.selectors = Object.assign(
    {
      main: "#main-content",
      navbarMount: "#navbarMount",
      navRoot: "[data-navbar], .site-header",
      navToggle: "[data-nav-toggle], .nav-toggle",
      navMenu: "[data-nav-menu], .nav",
      navItem: "[data-nav-item], .nav-item",
      navButton: "[data-nav-button], .nav-btn",
      navDropdown: "[data-nav-dropdown], .nav-dropdown",
      navLink: ".nav-link, .nav-drop-link",
      recentPosts: "#recentPosts",
      postList: "[data-post-list]",
      hubList: "[data-hub-list]",
      courseList: "[data-course-list]",
      visitorCount: "#visitorCount, .visitor-count",
      tocMount: "[data-toc]",
      relatedPosts: "[data-related-posts]",
      themeToggle: "[data-theme-toggle]",
      backToTop: ".back-to-top, [data-back-to-top]",
      qaPanel: "[data-qa-panel]",
    },
    KAZ.selectors || {},
  );

  const bus = document.createDocumentFragment();

  function emit(eventName, detail) {
    try {
      bus.dispatchEvent(new CustomEvent(eventName, { detail: detail || {} }));
      window.dispatchEvent(new CustomEvent(eventName, { detail: detail || {} }));
    } catch (err) {
      // Ignore event dispatch failures.
    }
  }

  function on(eventName, handler, options) {
    bus.addEventListener(eventName, handler, options);
    return function off() {
      bus.removeEventListener(eventName, handler, options);
    };
  }

  function logLine(level, args) {
    const fn = console[level] || console.info || function noop() {};
    fn.call(console, "[V9]", ...args);
  }

  const log = {
    info: function info(...args) {
      logLine("info", args);
    },
    warn: function warn(...args) {
      logLine("warn", args);
    },
    error: function error(...args) {
      logLine("error", args);
    },
    groupStart: function groupStart(title) {
      if (console.groupCollapsed) {
        console.groupCollapsed("[V9] " + title);
      } else {
        logLine("info", [title]);
      }
    },
    groupEnd: function groupEnd() {
      if (console.groupEnd) {
        console.groupEnd();
      }
    },
  };

  function qs(sel, root) {
    return (root || document).querySelector(sel);
  }

  function qsa(sel, root) {
    return Array.from((root || document).querySelectorAll(sel));
  }

  function onReady(fn) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", fn, { once: true });
      return;
    }
    fn();
  }

  function requestIdle(fn, timeoutMs) {
    const timeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : 700;
    if (typeof window.requestIdleCallback === "function") {
      return window.requestIdleCallback(fn, { timeout });
    }
    return window.setTimeout(fn, 1);
  }

  function throttle(fn, waitMs) {
    let last = 0;
    let timer = null;
    const wait = Math.max(0, Number(waitMs) || 100);
    return function throttled(...args) {
      const now = Date.now();
      const remaining = wait - (now - last);
      if (remaining <= 0) {
        last = now;
        fn.apply(this, args);
        return;
      }
      if (timer) return;
      timer = window.setTimeout(() => {
        timer = null;
        last = Date.now();
        fn.apply(this, args);
      }, remaining);
    };
  }

  function debounce(fn, waitMs) {
    let timer = null;
    const wait = Math.max(0, Number(waitMs) || 150);
    return function debounced(...args) {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        fn.apply(this, args);
      }, wait);
    };
  }

  function prefersReducedMotion() {
    return Boolean(
      window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
  }

  function isFeatureEnabled(name) {
    return Boolean(KAZ.featureFlags[String(name || "").trim()]);
  }

  function normaliseBase(value) {
    let v = String(value || "").trim();
    if (!v) return "/";
    if (/^https?:\/\//i.test(v)) return v.endsWith("/") ? v : v + "/";
    if (!v.startsWith("/")) v = "/" + v;
    if (!v.endsWith("/")) v = v + "/";
    return v;
  }

  function pathOnly(base) {
    if (!base) return "/";
    if (/^https?:\/\//i.test(base)) {
      try {
        const u = new URL(base);
        return normaliseBase(u.pathname || "/").replace(/\/+$/, "") || "/";
      } catch (err) {
        return "/";
      }
    }
    return normaliseBase(base).replace(/\/+$/, "") || "/";
  }

  function inferBasePathFromCoreScript() {
    const scripts = qsa("script[src]");
    for (let i = scripts.length - 1; i >= 0; i -= 1) {
      const src = scripts[i].getAttribute("src");
      if (!src) continue;
      let pathname = src;
      try {
        pathname = new URL(src, window.location.href).pathname || src;
      } catch (err) {
        // Keep raw src if URL parsing fails.
      }
      const marker = "/assets/js/core.js";
      if (!pathname.endsWith(marker)) continue;
      const prefix = pathname.slice(0, -marker.length);
      return normaliseBase(prefix || "/");
    }
    return null;
  }

  function getBasePath() {
    const meta = document.querySelector('meta[name="kaz:base"]');
    if (meta && meta.content) return normaliseBase(meta.content);

    const baseTag = document.querySelector("base[href]");
    if (baseTag && baseTag.getAttribute("href")) {
      return normaliseBase(baseTag.getAttribute("href"));
    }

    const inferred = inferBasePathFromCoreScript();
    if (inferred) return inferred;
    return "/";
  }

  function strictRootPath(path) {
    const raw = String(path || "").trim();
    if (!raw) return "/";
    if (/^https?:\/\//i.test(raw)) return raw;
    if (raw.startsWith("/")) return raw;
    return "/" + raw.replace(/^\/+/, "");
  }

  function url(path) {
    const base = getBasePath();
    const raw = String(path || "").trim();
    if (!raw) return base;
    if (/^https?:\/\//i.test(raw)) return raw;

    const rootPath = strictRootPath(raw);
    if (base === "/") return rootPath;

    const basePath = pathOnly(base);
    if (basePath === "/" || rootPath.startsWith(basePath)) return rootPath;
    return basePath.replace(/\/+$/, "") + rootPath;
  }

  function isPublicPreviewPath() {
    return /^\/public(?:\/|$)/i.test(String(location.pathname || ""));
  }

  function shouldRewritePublicHref(href) {
    if (!href || !href.startsWith("/")) return false;
    if (/^\/public(?:\/|$)/i.test(href)) return false;
    if (/^\/api(?:\/|$)/i.test(href)) return false;

    return (
      /^\/(?:pages|assets|data|partials)(?:\/|$)/i.test(href) ||
      /^\/(?:index\.html|404\.html|maintenance\.html|setup\.html|robots\.txt|rss\.xml|sitemap\.xml|favicon\.ico)$/i.test(
        href,
      )
    );
  }

  function rewritePublicPreviewLinks(root) {
    if (!isPublicPreviewPath()) return;
    const scope = root && root.querySelectorAll ? root : document;
    const links = scope.querySelectorAll("a[href]");

    links.forEach(function (link) {
      const href = String(link.getAttribute("href") || "").trim();
      if (!href) return;
      if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(href)) return;
      if (
        href.startsWith("#") ||
        href.startsWith("mailto:") ||
        href.startsWith("tel:")
      ) {
        return;
      }

      if (shouldRewritePublicHref(href)) {
        link.setAttribute("href", "/public" + href);
        return;
      }

      if (
        /^(?:pages|assets|data|partials)(?:\/|$)/i.test(href) ||
        /^(?:index\.html|404\.html|maintenance\.html|setup\.html|robots\.txt|rss\.xml|sitemap\.xml|favicon\.ico)$/i.test(
          href,
        )
      ) {
        link.setAttribute("href", "/" + href.replace(/^\/+/, ""));
      }
    });
  }

  function fetchWithTimeout(rawUrl, options, timeoutMs) {
    const target = String(rawUrl || "");
    const requestOptions = Object.assign({}, options || {});
    const timeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : 10000;
    const controller = new AbortController();
    const externalSignal = requestOptions.signal;
    delete requestOptions.signal;

    if (
      externalSignal &&
      typeof externalSignal.addEventListener === "function"
    ) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener(
          "abort",
          function () {
            controller.abort();
          },
          { once: true },
        );
      }
    }

    const timer = window.setTimeout(function () {
      controller.abort();
    }, timeout);

    return fetch(
      target,
      Object.assign({}, requestOptions, { signal: controller.signal }),
    ).finally(function () {
      window.clearTimeout(timer);
    });
  }

  const fetchCache = new Map();

  function fetchJson(rawPath, options) {
    const opts = options || {};
    const target = /^https?:\/\//i.test(String(rawPath || ""))
      ? String(rawPath)
      : url(strictRootPath(rawPath));
    const timeout = Number(opts.timeoutMs) || 10000;

    return fetchWithTimeout(
      target,
      {
        cache: opts.cache || "no-store",
        method: opts.method || "GET",
        headers: opts.headers,
        signal: opts.signal,
      },
      timeout,
    ).then(function (res) {
      if (!res.ok)
        throw new Error("Fetch failed (" + res.status + "): " + target);
      return res.json();
    });
  }

  function fetchText(rawPath, options) {
    const opts = options || {};
    const target = /^https?:\/\//i.test(String(rawPath || ""))
      ? String(rawPath)
      : url(strictRootPath(rawPath));
    const timeout = Number(opts.timeoutMs) || 10000;

    return fetchWithTimeout(
      target,
      {
        cache: opts.cache || "no-store",
        method: opts.method || "GET",
        headers: opts.headers,
        signal: opts.signal,
      },
      timeout,
    ).then(function (res) {
      if (!res.ok)
        throw new Error("Fetch failed (" + res.status + "): " + target);
      return res.text();
    });
  }

  function fetchJsonCached(rawPath, options) {
    const opts = Object.assign({ cacheKey: rawPath }, options || {});
    const key = String(opts.cacheKey || rawPath || "");
    if (opts.forceRefresh) fetchCache.delete(key);
    if (fetchCache.has(key)) return fetchCache.get(key);

    const request = fetchJson(rawPath, opts).catch(function (err) {
      fetchCache.delete(key);
      throw err;
    });
    fetchCache.set(key, request);
    return request;
  }

  function clearFetchCache(key) {
    if (typeof key === "string" && key) {
      fetchCache.delete(key);
      return;
    }
    fetchCache.clear();
  }

  function validateRequiredFields(item, fields) {
    if (!item || typeof item !== "object") return false;
    return fields.every(function (field) {
      const value = item[field];
      if (value === null || value === undefined) return false;
      if (typeof value === "string") return value.trim().length > 0;
      return true;
    });
  }

  function validateArrayItems(items, fields, label) {
    if (!Array.isArray(items)) {
      log.warn(label + " must be an array");
      return false;
    }
    const bad = [];
    items.forEach(function (item, index) {
      if (!validateRequiredFields(item, fields)) {
        bad.push(index);
      }
    });
    if (!bad.length) return true;
    log.warn(label + " has invalid items at indices:", bad.join(", "));
    return false;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function showEnhancementWarning(text) {
    const message = String(text || "").trim();
    if (!message) return;

    let node = qs("[data-enhancement-warning]");
    if (!node) {
      node = document.createElement("div");
      node.className = "enhancement-warning";
      node.setAttribute("data-enhancement-warning", "1");
      node.innerHTML = '<span class="badge">Some enhancements failed</span>';
      document.body.appendChild(node);
    }
    node.setAttribute("title", message);
  }

  function showContentHealth(message) {
    const main = qs(KAZ.selectors.main);
    if (!main) return;
    const id = "content-health-banner";
    if (document.getElementById(id)) return;
    const banner = document.createElement("div");
    banner.id = id;
    banner.className = "card card--warning";
    banner.setAttribute("role", "status");
    banner.innerHTML =
      '<p class="m0"><strong>Content notice:</strong> ' +
      escapeHtml(String(message || "Some content could not be loaded.")) +
      "</p>";
    main.insertBefore(banner, main.firstElementChild || null);
  }

  function announce(message) {
    const text = String(message || "").trim();
    if (!text) return;

    let live = document.getElementById("kaz-live-region");
    if (!live) {
      live = document.createElement("div");
      live.id = "kaz-live-region";
      live.className = "sr-only";
      live.setAttribute("aria-live", "polite");
      live.setAttribute("aria-atomic", "true");
      document.body.appendChild(live);
    }
    live.textContent = text;
  }

  function parseFeatureMap(raw) {
    const out = {};
    const text = String(raw || "").trim();
    if (!text) return out;
    text.split(",").forEach(function (row) {
      const part = String(row || "").trim();
      if (!part) return;
      const pair = part.split("=");
      if (!pair[0]) return;
      const key = pair[0].trim();
      const value = pair.length > 1 ? pair[1].trim().toLowerCase() : "true";
      out[key] = value === "true" || value === "1" || value === "on";
    });
    return out;
  }

  function applyThemeClass(nextTheme) {
    const next = String(nextTheme || "").trim();
    if (!next) return;
    const root = document.documentElement;
    const body = document.body;
    const themes = ["theme-minimal", "theme-accents", "theme-high-contrast"];
    root.classList.remove(...themes);
    root.classList.add(next);
    if (body) {
      body.classList.remove(...themes);
      body.classList.add(next);
    }
  }

  function applyPageFeatureOverrides() {
    const body = document.body;
    if (!body) return;
    const map = parseFeatureMap(body.getAttribute("data-feature"));
    Object.keys(map).forEach(function (key) {
      KAZ.featureFlags[key] = Boolean(map[key]);
    });
  }

  function applyPageThemeOverride() {
    const body = document.body;
    if (!body) return;
    const explicit = String(body.getAttribute("data-theme-mode") || "").trim();
    if (explicit) {
      applyThemeClass(explicit);
      return;
    }
    const configTheme =
      runtime.config &&
      runtime.config.theme &&
      typeof runtime.config.theme.default_mode === "string"
        ? runtime.config.theme.default_mode
        : "";
    if (configTheme) {
      applyThemeClass(configTheme);
    }
  }

  function loadRuntimeConfig() {
    return fetchJsonCached("/data/site.json", {
      cacheKey: "site-config",
      timeoutMs: 6000,
    })
      .then(function (config) {
        runtime.config = config || {};
        const cfgFeatures =
          config && config.features && typeof config.features === "object"
            ? config.features
            : {};
        KAZ.featureFlags = Object.assign({}, KAZ.featureFlags, cfgFeatures);
        KAZ.siteConfig = runtime.config;
      })
      .catch(function (err) {
        log.warn("site.json not loaded, using defaults", err);
        runtime.config = {};
        KAZ.siteConfig = {};
      });
  }

  function withModuleBoundary(name, fn) {
    const title = name + ".init";
    log.groupStart(title);
    const markBase = "kaz:" + name;
    if (window.performance && performance.mark) {
      performance.mark(markBase + ":start");
    }

    try {
      const result = fn();
      if (result && typeof result.then === "function") {
        return result
          .then(function () {
            log.info(name + " ready");
            emit(name + ":ready", { name });
          })
          .catch(function (err) {
            runtime.failures.push({ name, err });
            log.error(name + " failed:", err);
            showEnhancementWarning(
              name + ": " + (err && err.message ? err.message : "unknown error"),
            );
          })
          .finally(function () {
            if (window.performance && performance.mark && performance.measure) {
              performance.mark(markBase + ":end");
              try {
                performance.measure(markBase, markBase + ":start", markBase + ":end");
              } catch (err) {
                // Ignore duplicate mark/measure errors.
              }
            }
            log.groupEnd();
          });
      }

      log.info(name + " ready");
      emit(name + ":ready", { name });
    } catch (err) {
      runtime.failures.push({ name, err });
      log.error(name + " failed:", err);
      showEnhancementWarning(
        name + ": " + (err && err.message ? err.message : "unknown error"),
      );
    }

    if (window.performance && performance.mark && performance.measure) {
      performance.mark(markBase + ":end");
      try {
        performance.measure(markBase, markBase + ":start", markBase + ":end");
      } catch (err) {
        // Ignore duplicate mark/measure errors.
      }
    }
    log.groupEnd();
    return Promise.resolve();
  }

  function registerModule(name, init, options) {
    const moduleName = String(name || "").trim();
    if (!moduleName || typeof init !== "function") return;
    const entry = {
      name: moduleName,
      init,
      options: Object.assign(
        {
          idle: false,
          featureFlag: moduleName,
          order: 100,
        },
        options || {},
      ),
    };
    runtime.modules.push(entry);

    if (runtime.started) {
      if (!isFeatureEnabled(entry.options.featureFlag)) return;
      if (entry.options.idle) {
        requestIdle(function () {
          withModuleBoundary(entry.name, entry.init);
        });
      } else {
        withModuleBoundary(entry.name, entry.init);
      }
    }
  }

  function initModules() {
    runtime.started = true;
    runtime.modules
      .slice()
      .sort(function (a, b) {
        return Number(a.options.order || 100) - Number(b.options.order || 100);
      })
      .forEach(function (entry) {
        if (!isFeatureEnabled(entry.options.featureFlag)) {
          log.info("Feature disabled:", entry.name);
          return;
        }

        if (entry.options.idle) {
          requestIdle(function () {
            withModuleBoundary(entry.name, entry.init);
          });
        } else {
          withModuleBoundary(entry.name, entry.init);
        }
      });
  }

  function initSmoothAnchors() {
    document.addEventListener("click", function (event) {
      const trigger =
        event.target && event.target.closest
          ? event.target.closest('a[href^="#"]')
          : null;
      if (!trigger) return;

      const href = String(trigger.getAttribute("href") || "");
      if (!href || href === "#") return;
      const id = href.slice(1);
      const target = document.getElementById(id);
      if (!target) return;

      event.preventDefault();
      const navHeight =
        Number.parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue("--nav-h"),
        ) || 0;
      const top = target.getBoundingClientRect().top + window.scrollY - navHeight - 12;
      window.scrollTo({
        top,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
      history.replaceState(null, "", "#" + id);
    });
  }

  function initInternalPrefetch() {
    if (!isFeatureEnabled("prefetchLinks")) return;
    const seen = new Set();
    const handler = function (event) {
      const link =
        event.target && event.target.closest
          ? event.target.closest("a[href]")
          : null;
      if (!link) return;
      const href = String(link.getAttribute("href") || "");
      if (!href || href.startsWith("#") || /^https?:\/\//i.test(href)) return;
      const u = new URL(href, location.origin);
      if (u.origin !== location.origin) return;
      const key = u.pathname;
      if (seen.has(key)) return;
      seen.add(key);

      const preload = document.createElement("link");
      preload.rel = "prefetch";
      preload.href = u.pathname;
      document.head.appendChild(preload);
    };
    document.addEventListener("mouseenter", handler, true);
    document.addEventListener("focusin", handler, true);
  }

  function runQaChecks() {
    const checks = [];
    const main = qs(KAZ.selectors.main);
    checks.push({ label: "main#main-content exists", ok: Boolean(main) });
    checks.push({ label: "exactly one h1", ok: qsa("h1").length === 1 });
    checks.push({
      label: "navbar mount exists",
      ok: Boolean(qs(KAZ.selectors.navbarMount)),
    });

    const canonical = document.querySelector('link[rel="canonical"]');
    checks.push({ label: "canonical present", ok: Boolean(canonical) });
    const description = document.querySelector('meta[name="description"]');
    checks.push({ label: "meta description present", ok: Boolean(description) });

    const idMap = new Map();
    qsa("[id]").forEach(function (el) {
      const id = String(el.id || "");
      if (!id) return;
      idMap.set(id, (idMap.get(id) || 0) + 1);
    });
    const duplicates = Array.from(idMap.entries())
      .filter(function (row) {
        return row[1] > 1;
      })
      .map(function (row) {
        return row[0];
      });
    checks.push({ label: "no duplicate ids", ok: duplicates.length === 0 });
    if (duplicates.length) {
      log.warn("Duplicate IDs:", duplicates.join(", "));
    }

    const brokenAnchors = [];
    qsa('a[href^="#"]').forEach(function (a) {
      const href = String(a.getAttribute("href") || "");
      if (href.length < 2) return;
      const id = href.slice(1);
      if (!document.getElementById(id)) {
        brokenAnchors.push(id);
      }
    });
    checks.push({
      label: "anchor links resolve",
      ok: brokenAnchors.length === 0,
    });

    const panel = document.createElement("aside");
    panel.className = "card enhancement-warning";
    panel.setAttribute("data-qa-panel", "1");

    const list = checks
      .map(function (check) {
        return (
          '<div class="badge" style="margin:0 0 6px;">' +
          (check.ok ? "PASS" : "WARN") +
          " " +
          escapeHtml(check.label) +
          "</div>"
        );
      })
      .join("");

    panel.innerHTML =
      '<div class="stack" data-gap="sm">' +
      "<strong>QA mode</strong>" +
      list +
      "</div>";
    document.body.appendChild(panel);
  }

  function initThemeToggle() {
    if (!isFeatureEnabled("themeToggle")) return;
    const storageKey = "kaz_theme";
    const root = document.documentElement;
    let saved = "";
    try {
      saved = localStorage.getItem(storageKey) || "";
    } catch (err) {
      saved = "";
    }

    if (
      saved === "theme-minimal" ||
      saved === "theme-accents" ||
      saved === "theme-high-contrast"
    ) {
      applyThemeClass(saved);
    }

    document.addEventListener("click", function (event) {
      const btn =
        event.target && event.target.closest
          ? event.target.closest(KAZ.selectors.themeToggle)
          : null;
      if (!btn) return;
      const next = String(btn.getAttribute("data-theme-toggle") || "").trim();
      if (!next) return;
      applyThemeClass(next);
      try {
        localStorage.setItem(storageKey, next);
      } catch (err) {
        // Ignore storage failures.
      }
      emit("theme:changed", { theme: next });
      announce("Theme changed to " + next.replace("theme-", ""));
    });
  }

  KAZ.qs = qs;
  KAZ.qsa = qsa;
  KAZ.onReady = onReady;
  KAZ.url = url;
  KAZ.strictRootPath = strictRootPath;
  KAZ.log = log;
  KAZ.fetchJson = fetchJson;
  KAZ.fetchText = fetchText;
  KAZ.fetchJsonCached = fetchJsonCached;
  KAZ.fetchWithTimeout = fetchWithTimeout;
  KAZ.clearFetchCache = clearFetchCache;
  KAZ.requestIdle = requestIdle;
  KAZ.prefersReducedMotion = prefersReducedMotion;
  KAZ.isFeatureEnabled = isFeatureEnabled;
  KAZ.isPublicPreviewPath = isPublicPreviewPath;
  KAZ.rewritePublicPreviewLinks = rewritePublicPreviewLinks;
  KAZ.validateArrayItems = validateArrayItems;
  KAZ.validateRequiredFields = validateRequiredFields;
  KAZ.withModuleBoundary = withModuleBoundary;
  KAZ.showContentHealth = showContentHealth;
  KAZ.escapeHtml = escapeHtml;
  KAZ.throttle = throttle;
  KAZ.debounce = debounce;
  KAZ.announce = announce;

  KAZ.events = KAZ.events || {};
  KAZ.events.on = on;
  KAZ.events.emit = emit;

  KAZ.content = KAZ.content || {};
  KAZ.nav = KAZ.nav || {};
  KAZ.extras = KAZ.extras || {};
  KAZ.visitors = KAZ.visitors || {};
  KAZ.site = KAZ.site || {};

  KAZ.site.register = registerModule;
  KAZ.site.init = initModules;
  KAZ.site.runtime = runtime;

  onReady(function () {
    rewritePublicPreviewLinks(document);
    initSmoothAnchors();

    loadRuntimeConfig().finally(function () {
      applyPageFeatureOverrides();
      applyPageThemeOverride();
      initThemeToggle();
      initInternalPrefetch();
      initModules();
      emit("runtime:ready", { featureFlags: KAZ.featureFlags });
      if (runtime.qaMode) {
        requestIdle(runQaChecks, 900);
      }
    });
  });
})();
