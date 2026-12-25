/* phasmophobia.js
  Keeps phasmophobia pages scalable using JSON files.
  - Renders map lists (grouped by size)
  - Renders a single map detail page via query string (?id=map-id)
  - Renders a searchable ghost list

  Skill-level friendly: vanilla JS + simple DOM building.
*/
(function () {
  "use strict";
  const KAZ = (window.KAZ = window.KAZ || {});
  KAZ.content = KAZ.content || {};
  KAZ.phasmophobia = KAZ.phasmophobia || {};

  const jsonCache = new Map();

  function escapeHtml(str) {
    return String(str)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  /**
   * Resolve a site file path reliably from the canonical public root.
   */
  function resolveUrl(path) {
    if (/^https?:\/\//i.test(path)) return path;
    if (window.KAZ && typeof KAZ.url === "function") return KAZ.url(path);
    return path.startsWith("/") ? path : "/" + path.replace(/^\/+/, "");
  }

  /**
   * Fetch JSON from one path (or first existing path when an array is provided).
   */
  async function loadJsonAny(paths, options) {
    const opts = options || {};
    const list = Array.isArray(paths) ? paths : [paths];
    let lastErr = null;

    for (const p of list) {
      const url = resolveUrl(p);
      const cacheKey = "phasmophobia:" + url;
      try {
        if (!jsonCache.has(cacheKey)) {
          jsonCache.set(
            cacheKey,
            KAZ.fetchJson(url, {
              cache: "no-store",
              timeoutMs: 10000,
              signal: opts.signal,
            }),
          );
        }
        return await jsonCache.get(cacheKey);
      } catch (err) {
        jsonCache.delete(cacheKey);
        lastErr = err;
        KAZ.log.warn("[phasmophobia] JSON load failed:", p, "->", url, err);
      }
    }

    throw lastErr || new Error("Failed to load JSON (no paths provided)");
  }

  function renderGhostCard(ghost) {
    const evid = (ghost.evidence || [])
      .map((e) => `<li>${escapeHtml(e)}</li>`)
      .join("");
    const summary = ghost.summary ? `<p>${escapeHtml(ghost.summary)}</p>` : "";

    const nightmare = (ghost.nightmareTips || [])
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join("");
    const insanity = (ghost.insanityTips || [])
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join("");

    const nightmareBlock = nightmare
      ? `
        <details class="ghost-details">
          <summary>Nightmare tips (2 evidence)</summary>
          <ul>${nightmare}</ul>
        </details>
      `
      : "";

    const insanityBlock = insanity
      ? `
        <details class="ghost-details">
          <summary>Insanity tips (1 evidence)</summary>
          <ul>${insanity}</ul>
        </details>
      `
      : "";

    return `
      <article class="card">
        <h2>${escapeHtml(ghost.name)}</h2>
        ${summary}
        <h3>Evidence</h3>
        <ul>${evid}</ul>
        ${nightmareBlock}
        ${insanityBlock}
      </article>
    `;
  }

  async function initGhosts() {
    const host = document.querySelector("[data-ghosts-list]");
    if (!host) return;

    const search = document.querySelector("[data-ghosts-search]");
    const ghostsRaw = await loadJsonAny("/data/phasmophobia/ghosts.json");
    const ghosts = Array.isArray(ghostsRaw) ? ghostsRaw : [];

    const render = (query) => {
      const q = (query || "").trim().toLowerCase();
      const filtered = ghosts.filter((g) => {
        if (!q) return true;
        const hay = (
          g.name +
          " " +
          (g.evidence || []).join(" ") +
          " " +
          (g.summary || "")
        ).toLowerCase();
        return hay.includes(q);
      });

      host.innerHTML =
        filtered.map(renderGhostCard).join("") ||
        `
        <div class="card">
          <p>No matches. Try a different search term.</p>
        </div>
      `;
    };

    if (search) {
      search.addEventListener("input", () => render(search.value));
    }

    render("");
  }

  function mapMetaLine(map) {
    const floors = map.floors
      ? `${map.floors} floor${map.floors === 1 ? "" : "s"}`
      : "Floors vary";
    const roomsTotal =
      typeof map.roomsTotal === "number"
        ? `${map.roomsTotal} rooms`
        : "Rooms vary";
    return `${escapeHtml(map.size)} • ${escapeHtml(floors)} • ${escapeHtml(roomsTotal)}`;
  }

  function renderMapCard(map) {
    const mapUrl = resolveUrl(
      "/phasmophobia/map.html?id=" + encodeURIComponent(map.id));
    return `
      <article class="card">
        <h2>
          <a href="${mapUrl}">
            ${escapeHtml(map.name)}
          </a>
        </h2>
        <p class="muted">${mapMetaLine(map)}</p>
        <p>${escapeHtml(map.summary || "")}</p>
      </article>
    `;
  }

  function renderMapDetail(map) {
    const mapsUrl = resolveUrl("/phasmophobia/maps.html");
    const guideUrl = resolveUrl("/phasmophobia/index.html");
    const roomsLines = (map.roomsByFloor || [])
      .map((x) => {
        const rooms = typeof x.rooms === "number" ? x.rooms : x.rooms;
        return `<li><strong>${escapeHtml(x.label)}:</strong> ${escapeHtml(rooms)}</li>`;
      })
      .join("");

    const tips = (map.tips || [])
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join("");
    const challenges = (map.challenges || [])
      .map((c) => `<li>${escapeHtml(c)}</li>`)
      .join("");

    const nightmare = (map.nightmareTips || [])
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join("");
    const insanity = (map.insanityTips || [])
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join("");

    const nightmareBlock = nightmare
      ? `
        <details class="tip-details">
          <summary>Nightmare tips (2 evidence)</summary>
          <ul>${nightmare}</ul>
        </details>
      `
      : "";

    const insanityBlock = insanity
      ? `
        <details class="tip-details">
          <summary>Insanity tips (1 evidence)</summary>
          <ul>${insanity}</ul>
        </details>
      `
      : "";

    const variants = (map.variants || []).length
      ? `
        <section class="content-section">
          <h2>Restricted variants</h2>
          <div class="card-container">
            ${(map.variants || [])
              .map(
                (v) => `
              <article class="card">
                <h3>${escapeHtml(v.name)}</h3>
                <p class="muted">${escapeHtml(String(v.floors))} floors • ${escapeHtml(String(v.rooms))} rooms</p>
              </article>
            `,
              )
              .join("")}
          </div>
        </section>
      `
      : "";

    return `
      <header class="page-header">
        <h1>${escapeHtml(map.name)}</h1>
        <p class="muted">${mapMetaLine(map)}</p>
      </header>

      <section class="content-section prose">
        <p>${escapeHtml(map.summary || "")}</p>
      </section>

      <section class="content-section">
        <div class="section-block">
          <h2>Room count</h2>
          <ul>${roomsLines}</ul>
        </div>

        <div class="section-block">
          <h2>Tips and tricks</h2>
          <ul>${tips}</ul>
          ${nightmareBlock}
          ${insanityBlock}
        </div>

        <div class="section-block">
          <h2>Challenges</h2>
          <ul>${challenges}</ul>
        </div>
      </section>

      ${variants}

      <nav class="post-nav" aria-label="Map navigation">
        <a class="nav-link" href="${mapsUrl}">Back to Maps</a>
        <a class="nav-link" href="${guideUrl}">Back to phasmophobia Guide</a>
      </nav>
    `;
  }

  async function initMapsList() {
    const hostSmall = document.querySelector("[data-maps-list='small']");
    const hostMedium = document.querySelector("[data-maps-list='medium']");
    const hostLarge = document.querySelector("[data-maps-list='large']");
    if (!hostSmall && !hostMedium && !hostLarge) return;

    const mapsRaw = await loadJsonAny("/data/phasmophobia/maps.json");
    const maps = Array.isArray(mapsRaw) ? mapsRaw : [];

    const by = (g) =>
      maps.filter((m) => (m.sizeGroup || "").toLowerCase() === g);

    if (hostSmall)
      hostSmall.innerHTML = by("small").map(renderMapCard).join("");
    if (hostMedium)
      hostMedium.innerHTML = by("medium").map(renderMapCard).join("");
    if (hostLarge)
      hostLarge.innerHTML = by("large").map(renderMapCard).join("");
  }

  async function initMapDetail() {
    const host = document.querySelector("[data-map-detail]");
    if (!host) return;

    const params = new URLSearchParams(window.location.search);
    const id = (params.get("id") || "").trim();
    const mapsRaw = await loadJsonAny("/data/phasmophobia/maps.json");
    const maps = Array.isArray(mapsRaw) ? mapsRaw : [];

    const map = maps.find((m) => m.id === id) || null;

    if (!map) {
      const mapsUrl = resolveUrl("/phasmophobia/maps.html");
      host.innerHTML = `
        <header class="page-header">
          <h1>Map not found</h1>
        </header>
        <section class="content-section prose">
          <p>I couldn't find that map ID. Go back to the maps list and pick one from there.</p>
        </section>
        <nav class="post-nav" aria-label="Map navigation">
          <a class="nav-link" href="${mapsUrl}">Back to Maps</a>
        </nav>
      `;
      return;
    }

    host.innerHTML = renderMapDetail(map);
  }

  function renderTipsDetails(title, items) {
    const list = (items || []).map((t) => `<li>${escapeHtml(t)}</li>`).join("");
    if (!list) return "";
    return `
      <details class="tip-details">
        <summary>${escapeHtml(title)}</summary>
        <ul>${list}</ul>
      </details>
    `;
  }

  function renderItemCard(item) {
    const tips = (item.tips || [])
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join("");
    const tipsBlock = tips ? `<ul>${tips}</ul>` : "";

    const nightmareBlock = renderTipsDetails(
      "Nightmare tips (2 evidence)",
      item.nightmareTips);
    const insanityBlock = renderTipsDetails(
      "Insanity tips (1 evidence)",
      item.insanityTips);
    const mistakesBlock = renderTipsDetails(
      "Common mistakes",
      item.commonMistakes);

    return `
      <article class="card">
        <h2>${escapeHtml(item.name)}</h2>
        ${item.summary ? `<p>${escapeHtml(item.summary)}</p>` : ""}
        ${tipsBlock}
        ${mistakesBlock}
        ${nightmareBlock}
        ${insanityBlock}
      </article>
    `;
  }

  async function initItems() {
    const host = document.querySelector("[data-items-list]");
    if (!host) return;

    const search = document.querySelector("[data-items-search]");
    const data = await loadJsonAny("/data/phasmophobia/items.json");
    const categories = Array.isArray(data && data.categories) ? data.categories : [];

    // Flatten categories for search
    const flat = [];
    categories.forEach((cat) => {
      (cat.items || []).forEach((item) => {
        flat.push({
          categoryTitle: cat.title,
          ...item,
        });
      });
    });

    const render = (query) => {
      const q = (query || "").trim().toLowerCase();
      const filtered = flat.filter((it) => {
        if (!q) return true;
        const hay = (
          it.name +
          " " +
          it.categoryTitle +
          " " +
          (it.summary || "") +
          " " +
          (it.tips || []).join(" ") +
          " " +
          (it.commonMistakes || []).join(" ")
        ).toLowerCase();
        return hay.includes(q);
      });

      // Group back by category for display
      const byCat = new Map();
      filtered.forEach((it) => {
        if (!byCat.has(it.categoryTitle)) byCat.set(it.categoryTitle, []);
        byCat.get(it.categoryTitle).push(it);
      });

      const html = [...byCat.entries()]
        .map(([catTitle, items]) => {
          return `
          <section class="section-block">
            <h2>${escapeHtml(catTitle)}</h2>
            <div class="card-container">${items.map(renderItemCard).join("")}</div>
          </section>
        `;
        })
        .join("");

      host.innerHTML =
        html ||
        `
        <div class="card">
          <p>No matches. Try a different search term.</p>
        </div>
      `;
    };

    if (search) search.addEventListener("input", () => render(search.value));
    render("");
  }

  function renderGeneralSection(sec) {
    const bullets = (sec.bullets || [])
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join("");
    const bulletsBlock = bullets ? `<ul>${bullets}</ul>` : "";

    const nightmareBlock = renderTipsDetails(
      "Nightmare notes (2 evidence)",
      sec.nightmareNotes);
    const insanityBlock = renderTipsDetails(
      "Insanity notes (1 evidence)",
      sec.insanityNotes);
    const extrasBlock = renderTipsDetails("Quick checks", sec.quickChecks);

    return `
      <article class="card">
        <h2>${escapeHtml(sec.title)}</h2>
        ${sec.paragraph ? `<p>${escapeHtml(sec.paragraph)}</p>` : ""}
        ${bulletsBlock}
        ${extrasBlock}
        ${nightmareBlock}
        ${insanityBlock}
      </article>
    `;
  }

  async function initGeneralInfo() {
    const host = document.querySelector("[data-general-sections]");
    if (!host) return;

    const data = await loadJsonAny("/data/phasmophobia/general.json");
    const sections = Array.isArray(data && data.sections) ? data.sections : [];
    host.innerHTML = sections.map(renderGeneralSection).join("");
  }

  KAZ.phasmophobia.init = function initphasmophobia() {
    const jobs = [
      initGhosts(),
      initMapsList(),
      initMapDetail(),
      initItems(),
      initGeneralInfo(),
    ];

    return Promise.allSettled(jobs).then(function (results) {
      const failed = results.filter(function (r) {
        return r.status === "rejected";
      });
      if (!failed.length) return;
      KAZ.log.warn("phasmophobia enhancements partially failed", failed);
      KAZ.showContentHealth("Some phasmophobia data could not be loaded.");
    });
  };

  if (KAZ.site && typeof KAZ.site.register === "function") {
    KAZ.site.register("phasmophobia", KAZ.phasmophobia.init, {
      featureFlag: "phasmophobia",
      order: 50,
    });
  } else {
    KAZ.onReady(KAZ.phasmophobia.init);
  }
})();
