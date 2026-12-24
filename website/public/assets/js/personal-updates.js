/*
  Personal Updates
  - Keeps the page maintainable: edit /data/personal-updates.json
  - Renders simple cards with date + title + summary
*/

(function () {
  "use strict";

  const DATA_PATH = "/data/personal-updates.json";

  const elTitle = document.getElementById("updatesTitle") || document.getElementById("page-title");
  const elIntro = document.getElementById("updatesIntro") || document.getElementById("updates-intro");
  const elList = document.getElementById("updatesList") || document.getElementById("updates-list");

  if (!elList) return;

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  async function loadUpdates() {
    try {
      const res = await fetch(DATA_PATH, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load updates JSON");

      const data = await res.json();

      if (elTitle && data.title) elTitle.textContent = data.title;

      if (elIntro && Array.isArray(data.intro)) {
        elIntro.innerHTML = data.intro
          .map((p) => `<p>${escapeHtml(p)}</p>`)
          .join("");
      }

      const updates = Array.isArray(data.updates) ? data.updates : [];

      if (updates.length === 0) {
        elList.innerHTML = "<p class=\"muted\">No updates yet. I’ll add some soon.</p>";
        return;
      }

      elList.innerHTML = updates
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
        .map((u) => {
          const date = escapeHtml(u.date || "");
          const title = escapeHtml(u.title || "Update");
          const summary = escapeHtml(u.summary || "");

          return `
            <article class="card">
              <p class="card__meta">${date}</p>
              <h2 class="card__title">${title}</h2>
              <p>${summary}</p>
            </article>
          `;
        })
        .join("");
    } catch (err) {
      elList.innerHTML = "<p class=\"muted\">Couldn’t load updates. Check that Live Server is running and the JSON file exists.</p>";
      console.error(err);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadUpdates);
  } else {
    loadUpdates();
  }
})();
