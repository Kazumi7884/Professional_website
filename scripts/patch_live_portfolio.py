"""Build a reviewable HTML/JS overlay for the currently published V1 portfolio."""
import argparse
import hashlib
import json
import re
from pathlib import Path

HOME = "index.html"
PROJECTS = "projects/index.html"
ABOUT = "about.html"
START = "start-here.html"
EXTRAS = "assets/js/extras.js"
GITHUB = "https://github.com/Kazumi7884"
GAME = GITHUB + "/space-invaders-0.1-coursework-upload"
STEAM = "/personal/misc-blogs/posts/steam-viz.html"
SPACE_CARD = "/projects/index.html#space-invaders"
KEY = "project-space-invaders-coursework"
AS_OF = "2026-12-04"
MARKER = "data-portfolio-live-fixes"
INDEX = "data/search_index.json"
REGISTRY = "data/content_registry.json"

FEATURED = """
      <section class="prototype-section interface-reveal" aria-labelledby="selected-work-title">
        <h2 id="selected-work-title" class="section-title">Selected work</h2>
        <div class="route-grid route-grid--two">
          <a class="route-panel route-panel--signal" href="{space}" data-spotlight>
            <h3>Space Invaders coursework</h3>
            <p>C# game with screen transitions and scoring. Read the case study and source.</p>
          </a>
          <a class="route-panel" href="{steam}" data-spotlight>
            <h3>Steam library data visualisation</h3>
            <p>Python analysis of playtime and library trends. See the original write-up and saved charts.</p>
          </a>
        </div>
      </section>
""".format(space=SPACE_CARD, steam=STEAM)

EVIDENCE = """
      <section class="content-section prose section" aria-labelledby="selected-work-title">
        <h2 id="selected-work-title">Selected work</h2>
        <div class="card-grid">
          <article class="card" id="space-invaders">
            <h3>Space Invaders coursework (C#)</h3>
            <p><strong>What I built:</strong> A coursework game on a supplied framework, with a playable main loop, screen transitions and basic scoring.</p>
            <p><strong>What you can verify:</strong> The public source and README explain the scope. Full game functionality was outside the brief; there is no hosted demo linked here.</p>
            <a class="btn" href="{game}">Read the C# source and README</a>
          </article>
          <article class="card" id="steam-study">
            <h3>Steam library visualisation (Python)</h3>
            <p><strong>What I made:</strong> Charts for my Steam library using Python, Pandas, Matplotlib and Seaborn to examine playtime, ratings, genres and platform support.</p>
            <p><strong>What you can verify:</strong> The original post contains the approach and published charts. It is a saved analysis, not a live Steam dashboard.</p>
            <a class="btn" href="{steam}">Read the study and see the charts</a>
          </article>
        </div>
      </section>
""".format(game=GAME, steam=STEAM)


def swap(text, old, new):
    if text.count(old) != 1:
        raise ValueError("Expected exactly one original marker: " + old[:90])
    return text.replace(old, new, 1)


def cut(text, start, end, replacement):
    first = text.index(start)
    last = text.index(end, first + len(start))
    return text[:first] + replacement + text[last:]


def homepage(text):
    text = swap(text, 'class="container site-prototype" data-site-prototype', 'class="container site-prototype" data-site-prototype ' + MARKER)
    text = text.replace("Kaz Professional Website | Kazumi7884", "Kaz | Projects and learning")
    text = swap(text, '<p class="prototype-kicker">Kaz Professional Website</p>', '<p class="prototype-kicker">Portfolio and learning notebook</p>')
    text = swap(text, '<h1 id="prototype-title">Kaz Professional Website</h1>', '<h1 id="prototype-title">Hi, I’m Kaz.</h1>')
    text = swap(text, "Resident Evil atmosphere with Halo-grade navigation systems.", "I build practical software and write about what I learn.")
    text = cut(text, '            A static HTML, CSS, and JavaScript version', '          </p>',
               '            Explore my C# coursework and Python data visualisations, or browse my notes on development and systems.\n')
    text = swap(text, '<a class="btn btn-primary" href="/learning/index.html">Start with learning</a>',
                '<a class="btn btn-primary" href="/projects/index.html">See my work</a>')
    text = swap(text, '<a class="btn btn-ghost" href="/start-here.html">Enter Start Here</a>',
                '<a class="btn btn-ghost" href="/learning/index.html">Browse learning notes</a>\n            <a class="btn btn-ghost" href="/about.html#contact">Find me on GitHub</a>')
    text, n = re.subn(r'<button class="btn" type="button" data-search-open>\s*<span[^>]*></span>\s*Search\s*</button>', '<a class="btn" href="/search.html">Search the site</a>', text)
    if n != 1:
        raise ValueError("Missing primary search action")
    text = swap(text, '/assets/js/extras.js?v=20260214b', '/assets/js/extras.js?v=20261204-portfolio')
    start = '      <section class="prototype-section interface-reveal" aria-labelledby="systems-rack-title">'
    text = swap(text, start, FEATURED + '      <details class="prototype-section" id="site-lab" data-toc-exclude>\n        <summary>Site lab: interface experiments</summary>\n' + start)
    text = swap(text, '      <footer class="section prototype-footer"', '      </details>\n\n      <footer class="section prototype-footer"')
    # Make anchor boundaries explicit before the browser reparses headings.
    first = text.index('id="route-grid-title"')
    last = text.index('id="learning-groups-title"', first)
    block = text[first:last]
    block, count = re.subn(r'(<p>[^\n]*</p>)\n(?=\s*(?:<a class="route-panel|</div>))', r'\1\n                </a>\n', block)
    if count != 4:
        raise ValueError("Expected four unclosed route cards")
    return text[:first] + block + text[last:]


def project_hub(text):
    text = swap(text, '<h1>Projects hub</h1>', '<h1>Projects</h1>')
    text = swap(text, '<p class="page-subtitle">Quick links to portfolio project write-ups.</p>',
                '<p class="page-subtitle">Start with two projects you can inspect. Learning ideas are listed separately below.</p>')
    text = cut(text, '      <!-- v9:content-scaffold:start -->',
               '      <section class="content-section prose section" aria-label="Project links">', EVIDENCE + "\n")
    text = swap(text, "<h2>Project pages</h2>", "<h2>Learning projects and ideas</h2>")
    text = swap(text, "<h2>Framework projects</h2>", "<h2>Framework learning projects and ideas</h2>")
    return text


def about(text):
    text = swap(text, "<h1>Welcome to My Learning Journey Blog</h1>", "<h1>About Kaz</h1>")
    target = '      <!-- v9:content-scaffold:start -->'
    contact = ('      <section class="section section-panel" id="contact" aria-labelledby="contact-title">\n'
               '        <h2 id="contact-title">Find me on GitHub</h2>\n'
               '        <p>See my public programming work on GitHub.</p>\n'
               f'        <a class="btn btn-primary" href="{GITHUB}">Open Kaz’s GitHub profile</a>\n'
               '      </section>\n')
    text = swap(text, target, contact + target)
    # Remove the three malformed validator anchors; don't carry an unverified
    # validation badge through to the corrected page.
    return cut(text, "        <div>\n          <p>\n            This website via validation through",
               "      </section>      <!-- v9:footer-cta:start -->", "")


def start_here(text):
    for path, label in ((ABOUT, "Read my background"), ("skills-matrix.html", "See skills and evidence"),
                        (PROJECTS, "See selected projects")):
        text = swap(text, f'<a class="btn" href="/{path}">Open</a>',
                    f'<a class="btn" href="/{path}">{label}</a>')
    return text


def project_draft(text):
    if not all(x in text for x in ('href="/projects/index.html">Repo</a>',
                                   'href="/projects/index.html">Demo</a>',
                                   'href="/resources.html">Docs</a>',
                                   'Replace with project screenshot and short context.')):
        raise ValueError("Unexpected project evidence: review it rather than overwriting")
    return cut(text, '      <!-- v9:content-scaffold:start -->', '      <!-- v9:content-scaffold:end -->',
               '      <section class="section section-panel" aria-labelledby="project-status-title">\n'
               '        <h2 id="project-status-title">Project status</h2>\n'
               '        <p>This is a learning project outline. No public source, demo or download is linked for it yet.</p>\n'
               '        <a class="btn" href="/projects/index.html#selected-work-title">See work with public evidence</a>\n'
               '      </section>\n')


def extras(text):
    text = swap(text, 'return !heading.closest("#footer-cta") && !heading.closest("footer");',
                'return !heading.closest("#footer-cta, footer, [hidden], [data-toc-exclude]");')
    return text


def search_record():
    return dict(id=KEY, kind="project", owner_topic="c-sharp", title="Space Invaders coursework",
                summary="C# coursework game with public source, screen transitions and scoring.",
                canonical_path=SPACE_CARD, href=SPACE_CARD, nav_group="projects", nav_label="Space Invaders coursework",
                breadcrumbs=[{"label": "Projects", "path": "/" + PROJECTS}],
                related_ids=[], searchable=True, indexable=False, feed=False, protected=False, updated=AS_OF,
                tags=["C#", "coursework", "game", "portfolio"], section="projects", hub_group=None,
                post_group=None, order=0, url="https://kazumi7884.co.uk" + SPACE_CARD)


def edits(root):
    changes = {}
    originals = {}

    def replace(path, transform):
        file = (root / path).resolve(strict=True)
        if not file.is_relative_to(root):
            raise ValueError("Source escaped the V1 checkout")
        old = file.read_bytes()
        text = old.decode("utf-8")
        crlf = "\r\n" in text
        cleaned = text.replace("\r\n", "\n")
        try:
            new = transform(cleaned)
        except (ValueError, KeyError) as exc:
            raise ValueError(f"{path}: {exc}") from exc
        if new == cleaned:
            raise ValueError("No change: " + path)
        changes[path] = (new.replace("\n", "\r\n") if crlf else new).encode("utf-8")
        originals[path] = hashlib.sha256(old).hexdigest()

    home = (root / HOME).read_text(encoding="utf-8")
    if "Resident Evil atmosphere with Halo-grade navigation systems." not in home or MARKER in home:
        raise ValueError("Not the April 2026 live V1 baseline; do not patch another layout")
    if not (root / STEAM.lstrip("/")).is_file():
        raise ValueError("Existing Steam evidence is missing")
    hub = (root / PROJECTS).read_text(encoding="utf-8")
    outlines = re.findall(r'href="/(learning/[a-z-]+/projects/[a-z-]+\.html)"', hub)
    if len(set(outlines)) != 14:
        raise ValueError("Unexpected set of public project outlines")
    for path, transform in [(HOME, homepage), (PROJECTS, project_hub), (ABOUT, about),
                            (START, start_here), (EXTRAS, extras)]:
        replace(path, transform)
    for path in sorted(set(outlines)):
        outline = (root / path).read_text(encoding="utf-8")
        if "Replace with project screenshot and short context." in outline and all(x in outline for x in ('href="/projects/index.html">Repo</a>', 'href="/projects/index.html">Demo</a>', 'href="/resources.html">Docs</a>')):
            replace(path, project_draft)

    def add_record(text, is_registry=False):
        data = json.loads(text)
        items = data["routes"] if is_registry else data
        if not isinstance(items, list) or any(x.get("id") == KEY for x in items):
            raise ValueError("Unexpected project search data")
        items.append(search_record())
        return json.dumps(data, ensure_ascii=False, indent=2) + "\n"

    replace(INDEX, add_record)
    replace(REGISTRY, lambda t: add_record(t, True))
    return changes, originals


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True, help="unmodified live V1 public folder")
    parser.add_argument("--output", type=Path, required=True, help="new directory for only the changed files")
    args = parser.parse_args()
    source = args.source.resolve(strict=True)
    output = args.output.resolve()
    if output.exists() or output.is_relative_to(source):
        parser.error("use a new output directory outside the source tree")
    changed, originals = edits(source)
    output.mkdir(parents=True)
    for path, content in changed.items():
        target = output / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    report = {path: {"before": originals[path], "after": hashlib.sha256(content).hexdigest()}
              for path, content in changed.items()}
    output.with_suffix(".manifest.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"Built {len(changed)} changed files in {output}; source untouched.")


if __name__ == "__main__":
    main()
