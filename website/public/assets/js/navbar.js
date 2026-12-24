/* v10 navbar.js
   Renders the canonical navigation from generated navigation data.
*/
(function () {
  "use strict";

  const KAZ = (window.KAZ = window.KAZ || {});
  KAZ.nav = KAZ.nav || {};

  const FALLBACK_NAV = {
    items: [
      { label: "Home", href: "/index.html" },
      { label: "Learning", href: "/learning/index.html" },
      { label: "Projects", href: "/projects/index.html" },
      { label: "Personal", href: "/personal/index.html" },
      { label: "Resources", href: "/resources.html" },
      { label: "Search", href: "/search.html" },
      { label: "About", href: "/about.html" }
    ]
  };

  function normalisePath(value) {
    let path = String(value || "").trim();
    if (!path) return "/index.html";
    path = path.replace(/\/+/g, "/");
    if (path === "/") return "/index.html";
    return path.endsWith("/") ? path + "index.html" : path;
  }

  function isCurrent(href) {
    const target = normalisePath(new URL(href, location.origin).pathname);
    const current = normalisePath(location.pathname);
    return target === current;
  }

  function makeLink(item, className) {
    const link = document.createElement("a");
    link.className = className;
    link.href = item.href || "/index.html";
    link.textContent = item.label || "Untitled";
    if (isCurrent(link.href)) {
      link.classList.add("active");
      link.setAttribute("aria-current", "page");
    }
    return link;
  }

  function renderNavItem(item, index) {
    if (!Array.isArray(item.children) || !item.children.length) {
      return makeLink(item, "nav-link");
    }

    const wrapper = document.createElement("div");
    wrapper.className = "nav-item";
    wrapper.setAttribute("data-nav-item", "1");

    const button = document.createElement("button");
    button.type = "button";
    button.className = "nav-btn";
    button.setAttribute("data-nav-button", "1");
    button.setAttribute("aria-expanded", "false");
    button.textContent = item.label || "Menu";
    button.appendChild(document.createTextNode(" "));

    const chev = document.createElement("span");
    chev.className = "chev";
    chev.setAttribute("aria-hidden", "true");
    button.appendChild(chev);

    const dropdown = document.createElement("div");
    dropdown.className = "nav-dropdown";
    dropdown.setAttribute("data-nav-dropdown", "1");
    dropdown.setAttribute("role", "menu");
    dropdown.setAttribute("aria-label", item.label || "Navigation");
    dropdown.id = "nav-dropdown-" + String(index + 1);
    button.setAttribute("aria-controls", dropdown.id);

    item.children.forEach(function (child) {
      dropdown.appendChild(makeLink(child, "nav-drop-link"));
    });

    wrapper.appendChild(button);
    wrapper.appendChild(dropdown);
    return wrapper;
  }

  function renderHeader(navData) {
    const header = document.createElement("header");
    header.className = "site-header";
    header.setAttribute("data-navbar", "1");

    const shell = document.createElement("div");
    shell.className = "nav-shell";

    const brand = document.createElement("a");
    brand.className = "nav-brand";
    brand.href = "/index.html";
    brand.setAttribute("aria-label", "Home");
    brand.innerHTML = '<span class="brand-glyph" aria-hidden="true"></span><span class="brand-text">Kaz</span>';

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "nav-toggle";
    toggle.setAttribute("data-nav-toggle", "1");
    toggle.setAttribute("aria-label", "Open menu");
    toggle.setAttribute("aria-expanded", "false");
    toggle.innerHTML = '<span class="burger" aria-hidden="true"></span>';

    const nav = document.createElement("nav");
    nav.className = "nav";
    nav.setAttribute("data-nav-menu", "1");
    nav.setAttribute("aria-label", "Primary navigation");

    (navData.items || []).forEach(function (item, index) {
      nav.appendChild(renderNavItem(item, index));
    });

    shell.appendChild(brand);
    shell.appendChild(toggle);
    shell.appendChild(nav);
    header.appendChild(shell);
    return header;
  }

  function closeDropdowns(header, except) {
    KAZ.qsa("[data-nav-item]", header).forEach(function (item) {
      if (except && item === except) return;
      item.classList.remove("is-open");
      const button = item.querySelector("[data-nav-button]");
      if (button) button.setAttribute("aria-expanded", "false");
    });
  }

  function setDrawer(header, open) {
    const isOpen = Boolean(open);
    header.classList.toggle("is-open", isOpen);
    const button = header.querySelector("[data-nav-toggle]");
    if (button) button.setAttribute("aria-expanded", String(isOpen));
    if (document.body) document.body.classList.toggle("nav-open-lock", isOpen);
    if (!isOpen) closeDropdowns(header);
  }

  function wireInteractions(header) {
    header.addEventListener("click", function (event) {
      const toggle = event.target.closest("[data-nav-toggle]");
      if (toggle) {
        event.preventDefault();
        setDrawer(header, !header.classList.contains("is-open"));
        return;
      }

      const button = event.target.closest("[data-nav-button]");
      if (button) {
        event.preventDefault();
        const item = button.closest("[data-nav-item]");
        const willOpen = item && !item.classList.contains("is-open");
        closeDropdowns(header, item || null);
        if (item) {
          item.classList.toggle("is-open", willOpen);
          button.setAttribute("aria-expanded", String(Boolean(willOpen)));
        }
        return;
      }

      const link = event.target.closest("a[href]");
      if (!link || !header.contains(link)) return;
      closeDropdowns(header);
      setDrawer(header, false);
    });

    document.addEventListener("click", function (event) {
      if (header.contains(event.target)) return;
      closeDropdowns(header);
      setDrawer(header, false);
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        closeDropdowns(header);
        setDrawer(header, false);
      }
    });
  }

  function mount(navData) {
    const mountNode = KAZ.qs(KAZ.selectors.navbarMount);
    if (!mountNode) return;
    mountNode.innerHTML = "";
    const header = renderHeader(navData || FALLBACK_NAV);
    mountNode.appendChild(header);
    wireInteractions(header);
    document.dispatchEvent(new CustomEvent("kaz:navbar-ready", { detail: navData }));
    KAZ.navReady = true;
  }

  KAZ.nav.init = function initNavbar() {
    return KAZ.fetchJsonCached("/data/navigation.json", {
      cacheKey: "navigation",
      timeoutMs: 8000,
      forceRefresh: true
    })
      .catch(function () {
        return FALLBACK_NAV;
      })
      .then(function (data) {
        mount(data);
      });
  };

  if (KAZ.site && typeof KAZ.site.register === "function") {
    KAZ.site.register("navbar", KAZ.nav.init, { featureFlag: "navbar", order: 10 });
  } else {
    document.addEventListener("DOMContentLoaded", KAZ.nav.init, { once: true });
  }
})();
