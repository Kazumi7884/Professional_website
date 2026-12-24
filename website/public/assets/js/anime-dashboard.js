/*
  Anime Dashboard
  - Keeps the page maintainable: edit the source anime JSON data
  - Renders a compact watch-status dashboard from /data/anime.json
*/

(function () {
  "use strict";

  const DATA_PATH = "/data/anime.json";
  const mount = document.getElementById("animeDashboard");

  if (!mount) return;

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function normaliseItems(data) {
    if (Array.isArray(data)) return data;
    if (Array.isArray(data.items)) return data.items;
    return [];
  }

  function progressPercent(item) {
    const watched = Number(item.episodesWatched || item.watched || 0);
    const total = Number(item.episodesTotal || item.total || 0);
    if (!total || watched <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((watched / total) * 100)));
  }

  function countByStatus(items) {
    return items.reduce(
      (counts, item) => {
        const status = String(item.status || "Planned");
        counts[status] = (counts[status] || 0) + 1;
        return counts;
      },
      { Total: items.length }
    );
  }

  function renderStats(items) {
    const counts = countByStatus(items);
    return Object.entries(counts)
      .map(
        ([label, value]) => `
          <div class="dash-stat">
            <strong>${escapeHtml(value)}</strong>
            <span>${escapeHtml(label)}</span>
          </div>
        `
      )
      .join("");
  }

  function renderFilters(statuses) {
    if (statuses.length <= 1) return "";
    return `
      <div class="dash-filters" aria-label="Filter anime by status">
        <button class="dash-filter is-active" type="button" aria-pressed="true" data-filter="All">All</button>
        ${statuses
          .map(
            (status) =>
              `<button class="dash-filter" type="button" aria-pressed="false" data-filter="${escapeHtml(status)}">${escapeHtml(status)}</button>`
          )
          .join("")}
      </div>
    `;
  }

  function renderCard(item) {
    const percent = progressPercent(item);
    const watched = item.episodesWatched ?? item.watched ?? 0;
    const total = item.episodesTotal ?? item.total ?? "?";
    const status = item.status || "Planned";
    const format = item.format || "Anime";
    const note = item.note || item.summary || "";

    return `
      <article class="anime-card" data-status="${escapeHtml(status)}">
        <h2 class="anime-card__title">${escapeHtml(item.title || "Untitled anime")}</h2>
        <div class="anime-card__meta">
          <span class="tag">${escapeHtml(status)}</span>
          <span class="tag">${escapeHtml(format)}</span>
          <span class="tag">${escapeHtml(watched)} / ${escapeHtml(total)} eps</span>
        </div>
        <div class="anime-progress" aria-label="${escapeHtml(percent)} percent watched">
          <span style="width: ${percent}%"></span>
        </div>
        ${note ? `<p class="muted">${escapeHtml(note)}</p>` : ""}
      </article>
    `;
  }

  function renderEmpty(nextActions) {
    const actions = Array.isArray(nextActions) ? nextActions : [];
    return `
      <section class="anime-card" aria-label="Anime dashboard setup">
        <h2 class="anime-card__title">Tracker ready for entries</h2>
        <p class="muted">Add shows to the anime JSON data file and the dashboard will render status, episode progress, and notes here.</p>
        ${
          actions.length
            ? `<ul class="resource-list">${actions.map((action) => `<li>${escapeHtml(action)}</li>`).join("")}</ul>`
            : ""
        }
      </section>
    `;
  }

  function attachFilters() {
    const filters = Array.from(mount.querySelectorAll("[data-filter]"));
    const cards = Array.from(mount.querySelectorAll("[data-status]"));
    filters.forEach((filter) => {
      filter.addEventListener("click", () => {
        const active = filter.getAttribute("data-filter") || "All";
        filters.forEach((item) => {
          const selected = item === filter;
          item.classList.toggle("is-active", selected);
          item.setAttribute("aria-pressed", String(selected));
        });
        cards.forEach((card) => {
          const status = card.getAttribute("data-status") || "";
          card.hidden = active !== "All" && status !== active;
        });
      });
    });
  }

  async function loadDashboard() {
    try {
      const res = await fetch(DATA_PATH, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load anime JSON");

      const data = await res.json();
      const items = normaliseItems(data);
      const statuses = Array.from(new Set(items.map((item) => String(item.status || "Planned")))).sort();

      mount.innerHTML = `
        <section class="dash-hero" aria-label="Anime dashboard summary">
          <div>
            <h2>${escapeHtml(data.title || "Anime dashboard")}</h2>
            <p class="muted">${escapeHtml(data.intro || "A lightweight watch-progress dashboard.")}</p>
          </div>
          <div class="dash-stats">${renderStats(items)}</div>
          ${renderFilters(statuses)}
        </section>
        <section class="anime-grid" aria-label="Anime entries">
          ${items.length ? items.map(renderCard).join("") : renderEmpty(data.next_actions)}
        </section>
      `;
      attachFilters();
    } catch (err) {
      mount.innerHTML = '<p class="muted">Could not load anime dashboard data. Check that the JSON file exists in the runtime data folder.</p>';
      console.error(err);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadDashboard);
  } else {
    loadDashboard();
  }
})();
