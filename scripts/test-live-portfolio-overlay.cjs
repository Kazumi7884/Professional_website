// Checks the V1 overlay with the same jsdom dependency used for site tests.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM, ResourceLoader, VirtualConsole } = require("jsdom");

const [source, overlay] = process.argv.slice(2).map(p => path.resolve(p));
const origin = "https://kazumi7884.co.uk";
const read = rel => {
  for (const dir of [overlay, source]) {
    const file = path.resolve(dir, rel);
    if (file.startsWith(dir + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      return fs.readFileSync(file);
    }
  }
  throw new Error("Missing public path: " + rel);
};
const relFor = url => {
  const u = new URL(url, origin);
  return u.origin === origin ? decodeURIComponent(u.pathname).slice(1) || "index.html" : null;
};
class LocalResources extends ResourceLoader {
  fetch(url) {
    const rel = relFor(url);
    if (!rel || !rel.endsWith(".js")) return null;
    return Promise.resolve(read(rel));
  }
}
async function page(rel) {
  const dom = new JSDOM(read(rel).toString(), {
    url: origin + "/" + rel,
    runScripts: "dangerously",
    resources: new LocalResources(),
    virtualConsole: new VirtualConsole(),
    pretendToBeVisual: true,
    beforeParse(w) {
      w.fetch = async url => {
        const file = relFor(url);
        if (!file || !file.startsWith("data/")) throw new Error("Network disabled in fixture");
        return new Response(read(file), { headers: { "Content-Type": "application/json" } });
      };
    }
  });
  await until(() => dom.window.document.readyState === "complete", "document load");
  return dom;
}
async function until(f, name) {
  for (let i = 0; i < 150; ++i) {
    if (f()) return;
    await new Promise(r => setTimeout(r, 25));
  }
  throw new Error("Timed out: " + name);
}
function sha(blob) { return crypto.createHash("sha256").update(blob).digest("hex"); }

(async () => {
  const manifest = JSON.parse(fs.readFileSync(overlay + ".manifest.json"));
  for (const [rel, hash] of Object.entries(manifest)) {
    assert.equal(sha(fs.readFileSync(path.join(source, rel))), hash.before, "Verified source " + rel);
    assert.equal(sha(read(rel)), hash.after, "Verified overlay " + rel);
  }

  const h = await page("index.html");
  const hd = h.window.document;
  assert.equal(hd.querySelector("h1").textContent, "Hi, I’m Kaz.");
  assert.equal(hd.querySelector(".prototype-actions .btn-primary").getAttribute("href"), "/projects/index.html");
  assert.equal(hd.querySelector(".prototype-actions a[href='/search.html']").textContent, "Search the site");
  assert.equal(hd.querySelectorAll("#selected-work-title").length, 1);
  assert.equal(hd.querySelector("#site-lab").open, false);
  assert.ok(hd.querySelector("#site-lab #systems-rack-title"));
  assert.ok(hd.querySelector("#site-lab button[data-preview-page='learning']"));
  assert.equal(hd.querySelectorAll(".route-grid a[aria-labelledby='learning-groups-title']").length, 0);
  assert.equal(hd.querySelector("h2#learning-groups-title").closest("a"), null);
  assert.equal(hd.querySelector("#route-grid-title + .route-grid").querySelectorAll(":scope > a").length, 4);
  assert.equal(hd.querySelector("[data-toc] a[href='#systems-rack-title']"), null);
  assert.equal(hd.querySelector("[data-toc] a[href='#prototype-search-title']"), null);
  const originalCss = [...new JSDOM(fs.readFileSync(path.join(source, "index.html"))).window.document.querySelectorAll("link[rel='stylesheet']")].map(x=>x.href);
  assert.deepEqual([...hd.querySelectorAll("link[rel='stylesheet']")].map(x=>x.getAttribute("href")), originalCss);
  h.window.close();

  const project = await page("projects/index.html");
  const pd = project.window.document;
  assert.equal(pd.querySelector("#space-invaders a.btn").href, "https://github.com/Kazumi7884/space-invaders-0.1-coursework-upload");
  assert.ok(pd.querySelector("#steam-study a.btn").getAttribute("href").endsWith("/steam-viz.html"));
  assert.ok(pd.querySelector("#selected-work-title"));
  project.window.close();

  const contact = await page("about.html");
  const cd = contact.window.document;
  assert.equal(cd.querySelector("#contact a.btn").href, "https://github.com/Kazumi7884");
  assert.equal(cd.querySelector("h1").textContent, "About Kaz");
  assert.equal(cd.querySelectorAll("a[href^='mailto:']").length, 0);
  contact.window.close();

  for (const rel of Object.keys(manifest).filter(x => x.startsWith("learning/"))) {
    const dom = await page(rel);
    const d = dom.window.document;
    assert.ok(d.querySelector("#project-status-title"), rel);
    assert.equal(d.querySelector("#project-links"), null, rel);
    assert.equal(d.querySelector("#evidence-gallery"), null, rel);
    assert.equal(d.querySelector("#downloadables"), null, rel);
    dom.window.close();
  }

  const search = await page("search.html");
  const sd = search.window.document;
  const input = sd.querySelector("input[type=search]");
  assert.ok(input);
  for (const [term, dest] of [
    ["Space Invaders", "/projects/index.html#space-invaders"],
    ["Steam visualisation", "/personal/misc-blogs/posts/steam-viz.html"]
  ]) {
    input.value = term;
    input.dispatchEvent(new search.window.Event("input", { bubbles: true }));
    await until(() => sd.querySelector("main a[href='" + dest + "']"), "live JS search for " + term);
  }
  search.window.close();
  console.log("Passed V1 overlay navigation, theme, project, contact and live-JavaScript search checks.");
})().catch(e => { console.error(e); process.exit(1); });
