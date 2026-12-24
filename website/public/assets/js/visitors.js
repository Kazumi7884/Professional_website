/* v8 visitors.js
   Visitor counter with resilient fallback.
*/
(function () {
  "use strict";

  const KAZ = (window.KAZ = window.KAZ || {});
  KAZ.visitors = KAZ.visitors || {};

  KAZ.visitors.init = function initVisitorCounter() {
    const countEl = KAZ.qs(KAZ.selectors.visitorCount);
    if (!countEl) {
      KAZ.log.info("visitor count element not found");
      return Promise.resolve();
    }

    const LS_KEY = "kaz_visitor_count_local";
    const SS_KEY = "kaz_visitor_hit_this_session";
    const DEFAULT_COUNT = 0;

    function safeCount(n) {
      const value = Number(n);
      if (!Number.isFinite(value)) return DEFAULT_COUNT;
      return Math.max(DEFAULT_COUNT, Math.floor(value));
    }

    function readStorage(store, key) {
      try {
        return store.getItem(key);
      } catch (err) {
        return null;
      }
    }

    function writeStorage(store, key, value) {
      try {
        store.setItem(key, value);
      } catch (err) {
        // Ignore storage failures.
      }
    }

    function getLocal() {
      const raw = readStorage(localStorage, LS_KEY);
      return safeCount(raw);
    }

    function setLocal(n) {
      writeStorage(localStorage, LS_KEY, String(safeCount(n)));
    }

    function hasHitThisSession() {
      return readStorage(sessionStorage, SS_KEY) === "1";
    }

    function markHit() {
      writeStorage(sessionStorage, SS_KEY, "1");
    }

    function renderCount(n) {
      const value = Number(n);
      if (!Number.isFinite(value)) {
        countEl.textContent = "—";
        return;
      }
      countEl.textContent = String(safeCount(value));
    }

    function getReadEndpoints() {
      const candidates = [];
      candidates.push(KAZ.url("/api/visitors/index.php"));
      candidates.push("/api/visitors/index.php");
      const seen = Object.create(null);
      return candidates.filter(function (item) {
        const key = String(item || "");
        if (!key || seen[key]) return false;
        seen[key] = true;
        return true;
      });
    }

    function requestJson(endpoint, options) {
      return KAZ.fetchWithTimeout(endpoint, options || {}, 10000).then(function (res) {
        if (!res.ok) {
          throw new Error("Visitor API error: " + res.status);
        }
        return res.json();
      });
    }

    function readRemoteCount() {
      const endpoints = getReadEndpoints();
      let chain = Promise.reject(new Error("No visitor read endpoint"));

      endpoints.forEach(function (endpoint) {
        chain = chain.catch(function () {
          return requestJson(endpoint, { method: "GET", cache: "no-store" });
        });
      });

      return chain.then(function (json) {
        return safeCount(json && json.count);
      });
    }

    function getHitEndpoints() {
      const candidates = [];
      candidates.push(KAZ.url("/api/visitors/hit/index.php"));
      candidates.push("/api/visitors/hit/index.php");
      const seen = Object.create(null);
      return candidates.filter(function (item) {
        const key = String(item || "");
        if (!key || seen[key]) return false;
        seen[key] = true;
        return true;
      });
    }

    function hitRemoteCount() {
      const endpoints = getHitEndpoints();
      let chain = Promise.reject(new Error("No visitor hit endpoint"));

      endpoints.forEach(function (endpoint) {
        chain = chain.catch(function () {
          return requestJson(endpoint, {
            method: "POST",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
          });
        });
      });

      return chain.then(function (json) {
        return safeCount(json && json.count);
      });
    }

    if (!hasHitThisSession()) {
      return hitRemoteCount()
        .then(function (count) {
          markHit();
          setLocal(count);
          renderCount(count);
        })
        .catch(function () {
          const local = getLocal();
          if (Number.isFinite(local) && local > 0) {
            const fallback = safeCount(local + 1);
            markHit();
            setLocal(fallback);
            renderCount(fallback);
            return;
          }
          renderCount(Number.NaN);
        });
    }

    return readRemoteCount()
      .then(function (count) {
        setLocal(count);
        renderCount(count);
      })
      .catch(function () {
        const local = getLocal();
        if (Number.isFinite(local) && local > 0) {
          renderCount(local);
          return;
        }
        renderCount(Number.NaN);
      });
  };

  if (KAZ.site && typeof KAZ.site.register === "function") {
    KAZ.site.register("visitors", KAZ.visitors.init, {
      featureFlag: "visitors",
      idle: true,
      order: 40,
    });
  } else {
    KAZ.onReady(KAZ.visitors.init);
  }
})();
