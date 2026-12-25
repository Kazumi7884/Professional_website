# Public website source

This tree is the complete, reproducible source for the existing V1 site, not a
patch against a separate export. Every HTML route is composed by one document
shell; shared head elements, navigation mounts, scripts and footer CTA live in
`partials/`. `pages/` holds the actual per-route content and `heads/` its SEO,
structured data and page-specific stylesheet/script metadata. `pages.json`
chooses the exact shell variants. `public/` contains the original external
CSS, JS modules, published JSON and PHP visitor API. `assets.json` deliberately
reuses byte-identical legacy images and the existing audio asset from `static/`
instead of duplicating them. No new media is included.

## Commands

- `python website/build.py build` generates `public-build/` from source.
- `python website/build.py check` also verifies every file against the frozen
  24 December parity reference, including original whitespace and mixed line endings.
- `python -m unittest discover -s website -p "test_*.py" -v` checks reference
  coverage, rendering, package contents, JSON and path safety.
- `python website/build.py package` produces `deploy/website-upload.zip`.
- `python -m http.server 8765 --bind 127.0.0.1 --directory public-build` previews
  the static pages. Preview the visitor API with a supported PHP server instead.

Edit source, not generated output. For deliberate future changes, review the
rendered diff, validate changed routes, then update the affected reference
hashes explicitly. Keep `pages.json`, navigation/search/content registry JSON
and sitemap in sync if adding a route. Do not change hashes to hide failures.

## Rebuild acceptance

On 24 December 2026, 114 public HTML/CSS/JS/data/XML/text requests matched the
owner's local V1 `public/` source byte-for-byte. The remaining reference files
are existing local assets, Apache rules and PHP endpoint source. The build
reproduces all 138 reference files (82 HTML pages, 56 other files). The package
contains no visitor-counter state, source templates or development scripts.
The existing PHP visitor code is retained; do not copy counter state over a
live deployment. No live upload or DNS change is part of a source push.

Browser test: install Playwright in an isolated cache:

```powershell
npm install --prefix .cache/website-browser playwright@1.58.2 --ignore-scripts --no-audit --no-fund
$env:KAZ_REFERENCE_ROOT = "<unchanged V1 public directory>"
# Optional: set KAZ_CHROMIUM to a compatible installed Chromium executable.
node website/browser-check.cjs
```

The comparison intercepts site requests with local reference and candidate
files at the same origin, blocks external network and audio, fixes time, and
uses a synthetic visitor response. It compares DOM and screenshots without
incrementing the production counter. Without a separate reference directory,
only run it as a smoke test. The acceptance run returned 22/22 pixel-identical
captures across 390, 1440, 2560 and 5120 CSS pixels, plus search and menu checks.
This is not a claim that every legacy accessibility issue has been fixed.

Earlier successor/V5 builds are retained for recovery and remain tested, but
are not the canonical public package.

## Security parity exception (25 December 2026)

The original V1 table of contents inserted heading text and IDs as HTML. The
updated asset constructs a link through DOM attributes and text nodes, so literal
markup remains text. Only the extras.js reference hash changes; normal page
content, appearance and routes remain untouched. Run `node website/toc.test.cjs`
using the isolated runtime test helper after installing jsdom as specified in CI.
