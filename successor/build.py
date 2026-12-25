"""Build Kaz's static successor from authored content and reviewed snapshots."""
from __future__ import annotations

import argparse
from datetime import date
import hashlib
from html import escape
from io import BytesIO
import json
from pathlib import Path
import re
import shutil
import tempfile
from urllib.parse import unquote, urlsplit
import xml.etree.ElementTree as ET

from bs4 import BeautifulSoup
import markdown
from PIL import Image
import yaml

ROOT = Path(__file__).resolve().parents[1]
HERE = Path(__file__).resolve().parent
RASTER_FORMATS = {'.png': 'PNG', '.webp': 'WEBP', '.jpg': 'JPEG', '.jpeg': 'JPEG',
                  '.gif': 'GIF', '.ico': 'ICO', '.avif': 'AVIF', '.bmp': 'BMP'}
SUBJECT_GROUPS = [
    ("Web foundations", [
        ("html", "HTML", "Structure accessible pages and documents."),
        ("css", "CSS", "Style layouts, themes and responsive interfaces."),
        ("javascript", "JavaScript", "Add browser behaviour and learn programming fundamentals."),
    ]),
    ("Languages and scripting", [
        ("c-sharp", "C#", "Practise .NET, console applications and object-oriented programming."),
        ("python", "Python", "Learn scripting, automation and working with data."),
        ("ruby", "Ruby", "Learn the language before building Rails applications."),
        ("powershell", "PowerShell", "Practise Windows administration and repeatable tasks."),
        ("bash", "Bash", "Learn Linux shell commands and scripting."),
    ]),
    ("Frameworks and platforms", [
        ("angular", "Angular", "Learn component-based web application development."),
        ("asp-net", "ASP.NET", "Study web applications and APIs on .NET."),
        ("react", "React", "Learn reusable UI components and application state."),
        ("ruby-on-rails", "Ruby on Rails", "Learn MVC, routing and database-backed applications."),
    ]),
    ("Data and analysis", [
        ("data-analytics", "Data Analytics", "Practise preparing, interpreting and presenting data, including Excel."),
        ("r", "R", "Learn statistical computing and visualisation with R and RStudio."),
        ("sql", "SQL", "Learn relational data, queries and database design."),
    ]),
    ("Security", [
        ("cybersecurity", "Cybersecurity", "Learn defensive security and ethical hacking in authorised environments."),
    ]),
]
TRACKS = {slug: title for _, subjects in SUBJECT_GROUPS for slug, title, _ in subjects}
NAV = [("Home", "/"), ("Learning", "/learning/"), ("Personal", "/personal/"), ("About", "/about/"), ("Site", "/start-here/")]
STYLE_SOURCES = ('theme-tokens.css', 'site.css', 'themes.css', 'sections.css')


def e(value):
    return escape(str(value), quote=True)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def validate_public_assets(directory):
    for parent in [directory, *directory.parents]:
        if parent == ROOT:
            break
        if parent.is_symlink():
            raise ValueError('Public asset directories cannot contain symlink ancestors')
    for path in [directory, *directory.rglob('*')]:
        if path.is_symlink() or not path.resolve().is_relative_to(ROOT.resolve()):
            raise ValueError('Public assets must be ordinary files inside the repository')


def prepare_images(staging):
    images = staging / 'assets/images'
    for path in sorted(images.rglob('*.webp')):
        with Image.open(path, formats=['WEBP']) as current:
            png = path.with_suffix('.png')
            with Image.open(png if png.is_file() else path, formats=['PNG'] if png.is_file() else ['WEBP']) as source:
                if png.is_file() and source.size == current.size:
                    encoded = BytesIO()
                    source.save(encoded, format='WEBP', lossless=True, method=6)
                    if encoded.tell() < path.stat().st_size:
                        path.write_bytes(encoded.getvalue())
            for width in (480, 800, 1200):
                if width >= current.width:
                    continue
                resized = current.resize((width, round(current.height * width / current.width)), Image.Resampling.LANCZOS)
                encoded = BytesIO()
                resized.save(encoded, format='WEBP', quality=90, method=6)
                if encoded.tell() < path.stat().st_size:
                    path.with_name(path.stem + f'-{width}w.webp').write_bytes(encoded.getvalue())


def responsive_images(html, staging, route):
    soup = BeautifulSoup(html, 'html.parser')
    descriptions = read_json(HERE / 'chart-descriptions.json')
    for number, image in enumerate(soup.select('img[src^="/assets/images/"]')):
        source = staging / image['src'].lstrip('/')
        if route == '/personal/games/' and number == 0:
            # Hosted Lighthouse identifies this visible chart as the LCP element.
            image['loading'] = 'eager'
            image['fetchpriority'] = 'high'
        if source.name in descriptions:
            description = soup.new_tag('details', attrs={'class': 'chart-description', 'id': f'chart-description-{number}'})
            summary = soup.new_tag('summary')
            summary.string = 'Read the chart description'
            description.append(summary)
            text = soup.new_tag('p')
            text.string = descriptions[source.name]
            description.append(text)
            note = soup.new_tag('p', attrs={'class': 'meta'})
            note.string = 'Ranges are approximate. Exact values are not printed in the saved chart; the original data would be needed for an exact table.'
            description.append(note)
            image['aria-describedby'] = description['id']
            if source.name == '03-steam-deck-status.webp':
                image['alt'] = 'Steam Deck compatibility counts shown as horizontal bars'
            image.parent.insert_after(description)
        variants = []
        for width in (480, 800, 1200):
            variant = source.with_name(source.stem + f'-{width}w.webp')
            if variant.is_file():
                variants.append('/' + variant.relative_to(staging).as_posix() + f' {width}w')
        if variants:
            width = image.get('width')
            if width is not None:
                variants.append(image['src'] + ' ' + str(width) + 'w')
            image['srcset'] = ', '.join(variants)
            image['sizes'] = ('(max-width: 480px) calc(100vw - 4.2rem), (max-width: 1360px) calc((100vw - 8rem) / 2), 600px'
                              if route == '/personal/games/' else '(max-width: 760px) calc(100vw - 2rem), 760px')
    return str(soup)


def safe_route(route):
    decoded = unquote(route)
    if not route.startswith("/") or route.startswith("//") or any(c in decoded for c in "\\?#:\x00") or any(part in (".", "..") for part in decoded.split("/")):
        raise ValueError(f"Unsafe route: {route!r}")
    return route


def taxonomy_route(taxonomy, term):
    slug = re.sub(r'[^a-z0-9]+', '-', term.lower()).strip('-')
    if not slug:
        raise ValueError(f"Taxonomy term has no usable URL: {term!r}")
    return f'/{taxonomy}/{slug}/'


def output_path(root, route):
    safe_route(route)
    path = root / route.lstrip("/")
    if route.endswith("/"):
        path /= "index.html"
    if not path.resolve().is_relative_to(root.resolve()):
        raise ValueError("Route outside output")
    return path


def content_pages(root=ROOT):
    pages = {}
    for path in sorted((root / "content").rglob("*.md")):
        raw = path.read_text(encoding="utf-8-sig")
        parts = re.split(r"^---\s*$", raw, maxsplit=2, flags=re.M)
        if len(parts) != 3:
            raise ValueError(f"Missing front matter: {path}")
        meta = yaml.safe_load(parts[1])
        if not isinstance(meta, dict) or not isinstance(meta.get("title"), str) or not meta["title"].strip():
            raise ValueError(f"Invalid metadata: {path}")
        if "draft" in meta and not isinstance(meta["draft"], bool):
            raise ValueError(f"Draft must be boolean: {path}")
        if meta.get("draft"):
            continue
        rel = path.relative_to(root / "content").with_suffix("")
        route = "/" + rel.as_posix() + "/"
        if rel.name == "_index":
            route = "/" + rel.parent.as_posix().strip(".") + "/"
            route = route.replace("//", "/")
        safe_route(route)
        if route in pages:
            raise ValueError(f"Duplicate route: {route}")
        pages[route] = {"title": meta["title"], "description": meta.get("description", ""), "body": parts[2].strip(), "meta": meta, "source": path.relative_to(root).as_posix()}
    return pages


def render_markdown(body):
    # Raw authored HTML is treated as text; only Markdown generates elements.
    renderer = markdown.Markdown(extensions=["fenced_code", "tables", "toc", "sane_lists"])
    renderer.preprocessors.deregister('html_block')
    renderer.inlinePatterns.deregister('html')
    rendered = renderer.convert(body)
    soup = BeautifulSoup(rendered, "html.parser")
    for node in soup.select('[style]'):
        del node['style']
    for tag in soup.find_all(["a", "img"]):
        attr = "href" if tag.name == "a" else "src"
        url = tag.get(attr, "")
        if urlsplit(url).scheme not in ("", "https", "http", "mailto") or url.startswith("//"):
            del tag[attr]
        if tag.name == "img":
            tag["loading"] = "lazy"
            tag["decoding"] = "async"
            candidate = ROOT / "static" / url.lstrip("/")
            fmt = RASTER_FORMATS.get(candidate.suffix.lower())
            if fmt and candidate.is_file() and candidate.resolve().is_relative_to((ROOT / "static").resolve()):
                with Image.open(candidate, formats=[fmt]) as image:
                    tag["width"], tag["height"] = image.size
    for block in soup.select("pre"):
        # Horizontally scrollable code must also be reachable without a mouse.
        block["tabindex"] = "0"
        block["role"] = "region"
        block["aria-label"] = "Code example (scroll for long lines)"
    for table in soup.find_all("table"):
        wrapper = soup.new_tag("div", attrs={"class": "table-wrap", "tabindex": "0", "role": "region", "aria-label": "Scrollable table"})
        table.wrap(wrapper)
    return str(soup)


def article_outline(body):
    """Generate a small, no-JavaScript section index for longer authored entries."""
    headings = [
        heading for heading in BeautifulSoup(body, "html.parser").select("h2[id], h3[id]")
        if heading.get_text(" ", strip=True)
    ]
    if len(headings) < 3:
        return ""
    entries = []
    for heading in headings:
        depth = ' class="article-outline-subsection"' if heading.name == "h3" else ""
        entries.append(
            '<li' + depth + '><a href="#' + e(heading["id"]) + '">'
            + e(heading.get_text(" ", strip=True)) + '</a></li>'
        )
    long = " article-outline-long" if len(headings) >= 6 else ""
    return '<nav class="article-outline' + long + '" aria-label="Sections in this entry">' + (
        '<p class="article-outline-title">In this entry</p><ol>'
        + "".join(entries) + '</ol></nav>'
    )


def link(route, title, cls=""):
    parsed = urlsplit(str(route))
    if parsed.scheme not in ('', 'https', 'http', 'mailto') or (parsed.netloc and not parsed.scheme) or any(c in str(route) for c in '\\\r\n\x00'):
        raise ValueError('Unsafe public link')
    return f'<a href="{e(route)}"' + (f' class="{e(cls)}"' if cls else "") + f'>{e(title)}</a>'


def section(title, number=""):
    return f'<div class="section-head"><h2>{e(title)}</h2><span>{e(number)}</span></div>'


def topic(route, page):
    stamp = str(page.get("meta", {}).get("date", ""))
    return f'<li class="topic"><div class="meta">{e(stamp or "Workshop")}</div><div><h3>{link(route, page["title"])}</h3><p>{e(page.get("description", ""))}</p></div></li>'


def topic_list(items):
    return '<ul class="topics">' + "".join(topic(route, page) for route, page in items) + "</ul>"


def project_route(project):
    return '/learning/' + project['track'] + '/projects/' + project['slug'] + '/'


def subject_directory(groups=SUBJECT_GROUPS):
    return '<nav class="subject-directory" aria-label="Learning subjects">' + ''.join(
        '<section class="subject-group" id="' + e(re.sub(r'[^a-z0-9]+', '-', group.lower()).strip('-')) + '"><h2>' + e(group) + '</h2><ul>' + ''.join(
            '<li>' + link('/learning/' + slug + '/', title) + '<p>' + e(description) + '</p></li>'
            for slug, title, description in subjects
        ) + '</ul></section>' for group, subjects in groups
    ) + '</nav>'


def progress(course):
    value = course["progress"]
    if value is None:
        return '<div class="progress">Not started<span class="status"><br>Udemy: Start course</span></div>'
    return f'<div class="progress"><b>{value}% complete</b><progress max="100" value="{value}" aria-label="{e(course["title"])} completion">{value}%</progress><span class="status">Udemy snapshot</span></div>'


def course_rows(courses):
    return '<ul class="course-list">' + "".join(f'<li class="course"><div><h3>{link("/learning/courses/" + c["slug"] + "/", c["title"])}</h3><p>{e(c["instructors"])}</p><p class="meta">{e(" · ".join(c["topics"]))}</p></div>{progress(c)}</li>' for c in courses) + '</ul>'


def board(title, body, route=None, label=None):
    heading = link(route, title) if route else e(title)
    return '<section class="board"' + (' aria-label="' + e(label) + '"' if label else '') + '><h2 class="board-title">' + heading + '</h2>' + body + '</section>'


def link_rows(items):
    return '<ul class="link-rows">' + ''.join('<li>' + link(route, label) + '</li>' for route, label in items) + '</ul>'


def profile():
    return '<aside class="profile" aria-label="About Kaz"><h2 class="board-title">About the author</h2><div class="profile-body"><div class="identity"><span class="monogram" aria-hidden="true">K</span><div><b>Kaz</b><p>Computing graduate</p></div></div><p>MSc Computing &amp; Information Systems</p><p class="meta">Programming, games and hardware.</p>' + link_rows([('/about/', 'About me'), ('/education/', 'Education'), ('/experience/', 'Experience'), ('https://github.com/Kazumi7884', 'GitHub')]) + '</div></aside>'


def utilities():
    return board('Site utilities', '<ul class="link-rows"><li><a href="/music/" target="_blank" rel="noopener">Music player (new tab)</a></li><li>' + link('/changelog/', 'Changelog') + '</li><li>' + link('/feed.xml', 'RSS feed') + '</li><li>' + link('/start-here/', 'Site guide') + '</li></ul><p class="board-note">Theme and motion controls are in the header.</p>')


def subject_nav(base, name, current):
    items = [('', 'Overview'), ('posts/', 'Posts & lessons'), ('projects/', 'Projects'), ('resources/', 'Resources')]
    active = next((base + suffix for suffix, _ in reversed(items) if current.startswith(base + suffix)), base)
    return '<nav class="track-nav" aria-label="' + e(name) + ' notebook">' + ''.join(
        '<a href="' + e(base + suffix) + '"' + (' aria-current="page"' if base + suffix == active else '') + '>' + e(label) + '</a>'
        for suffix, label in items) + '</nav>'


def subject_layout(main, sidebar):
    return '<div class="notebook-grid"><div>' + main + '</div><aside class="notebook-sidebar" aria-label="Related notebook resources">' + sidebar + '</aside></div>'


def subject_sidebar(base, courses, projects):
    resources = [(base + 'resources/', 'All resources')]
    resources += [('/learning/courses/' + c['slug'] + '/', c['title']) for c in courses]
    practice = [(base + 'projects/', 'All projects')]
    practice += [(project_route(p), p['title']) for p in projects]
    return board('Related resources', link_rows(resources)) + board('Practical work', link_rows(practice)) + board('Notebook tools', link_rows([('/roadmap/', 'Learning roadmap'), ('/glossary/', 'Glossary'), ('/learning/', 'All subjects')]))


def ordered_posts(items):
    return sorted(items, key=lambda item: (str(item[1]['meta'].get('date', '')), item[0]), reverse=True)


def post_navigation(route, owner, items):
    routes = [r for r, _ in ordered_posts(items)]
    links = [link(owner, 'Return to this section')]
    if route in routes:
        index = routes.index(route)
        if index + 1 < len(routes):
            links.append(link(routes[index + 1], 'Older entry'))
        if index:
            links.append(link(routes[index - 1], 'Newer entry'))
    return '<nav class="post-navigation" aria-label="Related entries">' + ''.join(links) + '</nav>'


def filters(label, count):
    return f'<div class="filter"><label for="filter-input">{e(label)}</label><input id="filter-input" type="search" data-filter placeholder="Type to filter"><p class="meta" data-filter-status role="status">{count} of {count} entries shown</p></div>'


def record_count(data):
    return sum(len(category['items']) for category in data['categories']) if isinstance(data, dict) and 'categories' in data else len(data)


def records(data):
    if isinstance(data, dict) and 'categories' in data:
        data = [item for category in data['categories'] for item in category['items']]
    out = []
    for item in data:
        title = item.get("name", item.get("title", "Reference"))
        pieces = [f'<article class="record" data-record><h3>{e(title)}</h3>']
        for key, value in item.items():
            if key in {"name", "title", "id", "image", "url"} or value in (None, "", [], {}):
                continue
            label = re.sub(r"([a-z])([A-Z])", r"\1 \2", key).replace("_", " ").capitalize()
            if isinstance(value, list):
                pieces.append(f'<details><summary>{e(label)}</summary><ul>' + ''.join(f'<li>{e(v if not isinstance(v, dict) else json.dumps(v, ensure_ascii=False))}</li>' for v in value) + '</ul></details>')
            elif not isinstance(value, dict):
                pieces.append(f'<p><b>{e(label)}:</b> {e(value)}</p>')
        if item.get("url", "").startswith("https://"):
            pieces.append(link(item["url"], 'Source page'))
        pieces.append('</article>')
        out.append(''.join(pieces))
    return '<div class="records">' + ''.join(out) + '</div><p class="empty" data-filter-empty hidden>No entries match. Try a shorter term or clear the filter.</p>'


def anime_catalogue(items):
    rows = []
    for item in items:
        title = item.get('title', 'Untitled')
        status = str(item.get('status', 'Not recorded')).replace('_', ' ').title()
        watched = item.get('episodesWatched')
        total = item.get('episodesTotal')
        episodes = f'{watched if watched is not None else "?"} / {total if total else "?"}'
        score = item.get('score')
        score_label = f'{score}/10' if isinstance(score, (int, float)) and score > 0 else 'Not rated'
        name = link(item['url'], title) if str(item.get('url', '')).startswith('https://') else e(title)
        rows.append('<article class="anime-entry" data-record><h3>' + name + '</h3><dl><div><dt>Watch status</dt><dd>' + e(status) + '</dd></div><div><dt>Format</dt><dd>' + e(str(item.get('format', '')).upper() or 'Not recorded') + '</dd></div><div><dt>Episodes</dt><dd>' + e(episodes) + '</dd></div><div><dt>My score</dt><dd>' + e(score_label) + '</dd></div><div><dt>Community score</dt><dd>' + e(item.get('communityScore') or 'Not recorded') + '</dd></div></dl><p class="meta">Series: ' + e(str(item.get('seriesStatus', 'Not recorded')).replace('_', ' ')) + ' · Updated ' + e(str(item.get('updatedAt', ''))[:10] or 'not recorded') + '</p></article>')
    return '<div class="anime-catalogue">' + ''.join(rows) + '</div><p class="empty" data-filter-empty hidden>No entries match. Try a shorter term or clear the filter.</p>'


def steam_chart(chart):
    caption = f'<figcaption><h2>{e(chart["title"])}</h2><p>{e(chart["description"])}</p></figcaption>'
    image = render_markdown('![' + chart['alt'] + '](' + chart['image'] + ')')
    return '<figure class="record" data-record>' + caption + image + link(chart['image'], 'Open full-size chart', 'chart-link') + '</figure>'


def make_site():
    pages = content_pages()
    courses = read_json(HERE / "courses.json")
    projects = read_json(HERE / "projects.json")["projects"]
    repository_snapshot = read_json(HERE / 'repositories.json')
    for c in courses["courses"]:
        if c["progress"] is not None and (type(c["progress"]) is not int or not 0 <= c["progress"] <= 100):
            raise ValueError("Invalid progress")
    posts = [(r, p) for r, p in pages.items() if p["meta"].get("entryType") == "post"]
    notes = [(r, p) for r, p in posts if r.startswith('/learning/')]
    journal = [(r, p) for r, p in posts if r.startswith('/personal/')]
    bodies = {}

    def add(route, title, description, body):
        pages[route] = {"title": title, "description": description, "body": "", "meta": {}}
        bodies[route] = body

    def related(routes):
        return topic_list([(r, pages[r]) for r in routes]) if routes else '<p class="empty">No authored notes published for this course yet.</p>'

    def project_list(items):
        return topic_list([(project_route(p), {'title': p['title'], 'description': p['summary']}) for p in items])

    def repository_updates():
        rows = []
        for fact in repository_snapshot['repositories']:
            pushed = fact.get('pushed_at') or 'not recorded'
            rows.append('<li class="topic"><div class="meta">last push<br>' + e(pushed[:10]) + '</div><div><h3>' + link(fact['html_url'], fact['full_name']) + '</h3><p>' + e(fact.get('description') or 'No description recorded.') + '</p><p class="meta">' + e(fact.get('language') or 'Language not recorded') + ' · licence: ' + e(fact.get('license') or 'unknown') + '</p></div></li>')
        return '<p class="snapshot">Repository facts last checked ' + e(repository_snapshot['observed_at'][:10]) + '. This is a dated public snapshot, not a live activity feed.</p><ul class="topics">' + ''.join(rows) + '</ul>'

    for taxonomy in ('tags', 'categories'):
        terms = sorted({str(term) for p in pages.values() for term in (p['meta'].get(taxonomy) or [])})
        term_pages = []
        routes = {}
        for term in terms:
            route = taxonomy_route(taxonomy, term)
            if route in routes:
                raise ValueError(f"Taxonomy URL collision: {routes[route]!r} and {term!r} both use {route}")
            routes[route] = term
            matches = [(r, p) for r, p in pages.items() if term in (p['meta'].get(taxonomy) or [])]
            add(route, term, 'Entries filed under ' + term + '.', '<h1>' + e(term) + '</h1>' + topic_list(matches))
            term_pages.append((route, pages[route]))
        add('/' + taxonomy + '/', taxonomy.title(), 'Browse the notebook by ' + taxonomy + '.', '<h1>' + taxonomy.title() + '</h1>' + topic_list(term_pages))

    learning_links = [( '/learning/#' + re.sub(r'[^a-z0-9]+', '-', group.lower()).strip('-'), group) for group, _ in SUBJECT_GROUPS]
    personal_links = [('/personal/games/', 'Games & Steam'), ('/personal/anime/', 'Anime shelf'), ('/personal/reviews/', 'Reviews'), ('/setup/', 'PC hardware & setup'), ('/personal/misc/phasmophobia/', 'Phasmophobia'), ('/personal/misc/writing/', 'Miscellaneous blogs')]
    home = '<div class="home-grid"><div><header class="welcome"><p class="eyebrow">My corner of the internet</p><h1>Welcome to my website.</h1><p>Learning, programming, games, hardware and everything in between. A personal record of what I learn, build and enjoy.</p></header><div class="split-door home-boards">' + board('Learning notebook', link_rows(learning_links), '/learning/') + board('Personal interests', link_rows(personal_links), '/personal/') + '</div><div class="recent-boards">' + board('Recent learning entries', topic_list(ordered_posts(notes)[:3])) + board('Recent personal posts', topic_list(ordered_posts(journal)[:3])) + '</div></div><div class="home-sidebar">' + profile() + utilities() + '</div></div>'

    add('/', 'Kaz · personal site and learning notes', 'Learning notes, practical work and personal posts by Kaz.', home)
    add('/work/projects/', 'Projects and evidence', 'Authored project write-ups with links to evidence and known limitations.', '<div class="intro"><h1>Projects and evidence</h1><p>Practical work I can explain, including the source material and what still needs improving.</p></div>' + project_list(projects))
    add('/work/', 'Work and learning', 'Practical work, source evidence and learning context.', '<div class="intro"><p class="eyebrow">the professional side</p><h1>Work and learning</h1><p>This is the part where I keep the source, what I did, and what I still need to work on in the same place.</p></div><div class="work-grid"><div>' + section('Things I have made', 'evidence') + project_list(projects) + section('Learning notebook') + '<p>Technical notes are organised under their own subjects.</p>' + link('/learning/', 'Browse learning subjects') + '</div><aside class="aside"><h2>What I’m focusing on</h2><p>C# is where I have the most written work so far. I am also working through Python, web development and security courses.</p>' + link('/work/skills/', 'Skills and evidence') + '<h2>Repository updates</h2><p>Public repository facts are checked separately from the write-ups.</p>' + link('/work/repository-updates/', 'See the latest snapshot') + '<h2>Background</h2><p>MSc Computing and Information Systems, completed in 2024.</p>' + link('/experience/', 'Experience') + ' · ' + link('/education/', 'Education') + ' · ' + link('/contact/', 'Contact') + '</aside></div>')
    snapshot = f'<p class="snapshot">Owned Udemy courses, observed {e(courses["observed_at"])}. Completion is course progress, not a skill rating. This is a saved snapshot.</p>'
    bodies['/learning/'] = '<div class="intro"><h1>Learning notebook</h1><p>Choose a subject to find its own notes, projects and resources. A subject without authored work is clearly marked rather than presented as a completed skill.</p></div>' + subject_directory() + section('Notebook tools') + '<div class="actions">' + link('/learning/software-development/', 'Software development overview') + link('/learning/courses/', 'Course shelf') + link('/roadmap/', 'Learning roadmap') + link('/glossary/', 'Glossary') + link('/changelog/', 'Changelog') + '</div>'
    for group, subjects in SUBJECT_GROUPS:
        for key, name, description in subjects:
            base = '/learning/' + key + '/'
            relevant = [c for c in courses['courses'] if c['track'] == key]
            authored = [(r, p) for r, p in notes if r.startswith(base)]
            owned_projects = [p for p in projects if p['track'] == key]
            authored_projects = [(r, p) for r, p in pages.items()
                                 if r.startswith(base + 'projects/') and r != base + 'projects/']
            authored_resources = [(r, p) for r, p in pages.items()
                                  if r.startswith(base + 'resources/') and r != base + 'resources/']
            local_nav = subject_nav(base, name, base)
            sidebar = subject_sidebar(base, relevant, owned_projects)
            intro = render_markdown(pages[base]['body']) if base in pages else '<p>' + e(description) + '</p>'
            body = '<header class="subject-heading"><p class="meta">' + e(group) + '</p><h1>' + e(name) + '</h1><p>' + e(description) + '</p></header>' + local_nav
            entries = topic_list(ordered_posts(authored)) if authored else '<p class="empty">No authored posts or lessons published yet.</p>'
            main = board('Published learning entries', entries) + board('Notebook introduction', '<div class="board-copy">' + intro + '</div>')
            body += subject_layout(main, sidebar)
            if base in pages:
                bodies[base] = body
            else:
                add(base, name, description, body)
            for suffix, label, entries, listing, empty in [
                ('posts/', 'Posts & lessons', authored, topic_list(authored), 'No authored posts or lessons published yet.'),
                ('projects/', 'Projects', owned_projects + authored_projects, project_list(owned_projects) + topic_list(authored_projects), 'No verified project records published yet.'),
                ('resources/', 'Resources', relevant + authored_resources, (snapshot + course_rows(relevant) if relevant else '') + topic_list(authored_resources), 'No reviewed resources published yet.'),
            ]:
                route = base + suffix
                local_nav = subject_nav(base, name, route)
                if route in pages:
                    original = render_markdown(pages[route]['body'])
                    if suffix == 'posts/':
                        existing_links = {a.get('href') for a in BeautifulSoup(original, 'html.parser').select('a[href]')}
                        additional = [(r, p) for r, p in authored if r not in existing_links]
                        listing = original + (topic_list(additional) if additional else '')
                    else:
                        listing = original + listing
                    bodies[route] = '<header class="subject-heading"><h1>' + e(name + ' ' + label.lower()) + '</h1></header>' + local_nav + subject_layout(board(label, '<div class="board-copy">' + listing + '</div>'), sidebar)
                else:
                    add(route, name + ' ' + label.lower(), description,
                        '<header class="subject-heading"><h1>' + e(name + ' ' + label.lower()) + '</h1></header>' + local_nav + subject_layout(board(label, listing if entries else '<p class="empty">' + e(empty) + '</p>'), sidebar))
                    if not entries:
                        pages[route]['meta']['noindex'] = True
                        pages[route]['meta']['searchable'] = False
    add('/learning/web/', 'Web development', 'Web foundations and frameworks.', '<h1>Web development</h1>' + subject_directory([g for g in SUBJECT_GROUPS if g[0] in ('Web foundations', 'Frameworks and platforms')]))
    pages['/learning/cybersecurity/']['meta']['aliases'] = ['/learning/security/']
    add('/learning/software-development/', 'Software development', 'A signpost to the language and framework notebooks.', '<h1>Software development</h1><p>Posts and projects live under their own learning subjects.</p>' + subject_directory())
    add('/learning/courses/', 'Course shelf', 'Verified owned courses and dated Udemy progress.', '<h1>Course shelf</h1>' + snapshot + course_rows(courses['courses']) + link('/learning/', 'Back to learning subjects'))
    for c in courses['courses']:
        work = [p for p in projects if p['slug'] in c['projects']]
        body = f'<div class="intro"><p class="meta">Owned course · {e(TRACKS[c["track"]])}</p><h1>{e(c["title"])}</h1><p>{e(c["instructors"])}</p></div>' + progress(c) + snapshot + f'<p>{e(c["relationship"])}</p><div class="actions">' + link('https://www.udemy.com/course-dashboard-redirect/?course_id=' + c['id'], 'Open this course on Udemy', 'button') + link('/learning/' + c['track'] + '/', 'Back to ' + TRACKS[c['track']]) + '</div>' + section('Connected notes') + related(c['notes'])
        if work:
            body += section('Related practice') + project_list(work)
        body += '<p class="meta">Connections describe shared topics. They do not certify mastery or claim this work was submitted for the course.</p>'
        add('/learning/courses/' + c['slug'] + '/', c['title'], c['relationship'], body)
    for p in projects:
        body = f'<div class="intro"><p class="meta">{e(p["kind"])}</p><h1>{e(p["title"])}</h1><p>{e(p["summary"])}</p></div><div class="work-grid"><div><h2>What the evidence shows</h2><p>{e(p["contribution"])}</p><h2>Scope & limitations</h2><p>{e(p["limitations"])}</p><div class="actions">' + link(p['source'], 'Read the source evidence', 'button') + '</div>' + section('Related notebook entries') + related(p['evidence']) + '</div><aside class="aside"><h2>Study connections</h2><p>Related subjects, not a claim that the work came from a course.</p>' + course_rows([c for c in courses['courses'] if c['slug'] in p['courses']]) + '</aside></div>'
        fact = next((row for row in repository_snapshot['repositories'] if row['full_name'] == p.get('repo')), None)
        if fact:
            body += '<p class="snapshot">GitHub facts observed ' + e(repository_snapshot['observed_at'][:10]) + ': primary language ' + e(fact['language']) + '; last repository push ' + e(fact['pushed_at'][:10]) + '. This date is repository activity, not a measure of current proficiency.</p>'
        route = project_route(p)
        add(route, p['title'], p['summary'], body)
        pages[route]['meta']['aliases'] = ['/work/projects/' + p['slug'] + '/']
    add('/work/skills/', 'Skills & evidence', 'Documented practice separated from course study.', '<h1>Skills &amp; evidence</h1><p>Follow the written work to see what has been practised. Course ownership and progress are shown separately.</p>' + section('Documented practice') + topic_list([('/learning/c-sharp/', {'title': 'C# console input, output & strings', 'description': 'Two lessons and a console-app overview, plus separate object-oriented coursework.'}), ('/learning/python/projects/steam-study/', {'title': 'Python & data visualisation', 'description': 'An authored Steam study with saved charts; reproducibility is not verified.'})]) + section('Course study') + link('/learning/courses/', 'Browse the course shelf'))
    add('/work/repository-updates/', 'Repository updates', 'Reviewed public repository facts.', '<div class="intro"><p class="eyebrow">public repository snapshot</p><h1>Repository updates</h1><p>This is the practical record of what the selected public repositories have done recently. It does not try to turn a push date into a skill claim.</p></div>' + repository_updates() + '<div class="actions">' + link('https://github.com/Kazumi7884', 'Open my GitHub', 'button') + link('/work/', 'Back to work and learning') + '</div>')
    other_posts = [(r, p) for r, p in posts if r not in {route for route, _ in notes + journal}]
    bodies['/blog/'] = '<h1>Blog directory</h1><p>Technical writing belongs to its learning subject. Personal blogs are kept separately.</p><div class="split-door"><section><h2>Technical notes</h2><p>Lessons, posts and projects filed by language or framework.</p>' + link('/learning/', 'Learning notebook') + '</section><section><h2>Personal writing</h2><p>Miscellaneous blogs and personal interests.</p>' + link('/personal/misc/writing/', 'Personal blogs') + '</section></div>' + (section('Earlier technical entries') + topic_list(other_posts) if other_posts else '')
    bodies['/start-here/'] = '<article class="article"><h1>Site guide</h1>' + render_markdown(pages['/start-here/']['body']) + section('Site pages') + topic_list([(r, pages[r]) for r in ['/about/', '/contact/', '/education/', '/experience/', '/skills/', '/roadmap/', '/changelog/', '/glossary/', '/writing/', '/sitemap/']]) + '</article>'
    bodies['/about/'] = '<article class="article"><h1>About</h1>' + render_markdown(pages['/about/']['body']) + section('Professional background') + topic_list([(r, pages[r]) for r in ['/education/', '/experience/', '/skills/', '/contact/', '/work/projects/', '/work/repository-updates/']]) + '</article>'
    bodies['/personal/'] = '<div class="home-grid"><div><header class="welcome"><p class="eyebrow">Away from the notebook</p><h1>Personal interests</h1><p>Games, anime, hardware, reviews and personal writing.</p></header>' + board('The shelves', topic_list([(r, pages[r]) for r, _ in personal_links])) + board('Recent journal entries', topic_list(ordered_posts(journal))) + '</div><div class="home-sidebar">' + profile() + utilities() + '</div></div>'
    bodies['/personal/misc/writing/'] = '<header class="subject-heading"><h1>Personal writing</h1><p>Miscellaneous blogs and reflections, in date order.</p></header>' + subject_layout(board('Journal entries', topic_list(ordered_posts(journal))), profile())
    add('/personal/misc/writing/posts/', 'Personal posts', 'All authored personal posts.', '<h1>Personal posts</h1>' + board('Journal entries', topic_list(ordered_posts(journal))))
    steam = read_json(ROOT / 'data/steam.json')
    bodies['/personal/games/'] = '<h1>Games &amp; Steam</h1><p>Saved charts from my Steam library. The original article explains the data and tools.</p><p class="snapshot">Offline snapshot carried forward from V5. No live Steam connection.</p>' + link('/personal/misc/writing/posts/steam-viz/', 'Read the full Steam study') + filters('Find a chart', len(steam['charts'])) + '<div class="records">' + ''.join(steam_chart(c) for c in steam['charts']) + '</div><p class="empty" data-filter-empty hidden>No charts match. Clear the filter to show all charts.</p>'
    anime = read_json(ROOT / 'static/data/anime.json')
    bodies['/personal/anime/'] = '<h1>The anime shelf</h1><p class="snapshot">MyAnimeList snapshot from ' + e(anime['syncedAt'][:10]) + '. This list is not live.</p>' + filters('Find an anime or status', len(anime['items'])) + anime_catalogue(anime['items'])
    for kind in ['ghosts', 'items', 'maps']:
        route = '/personal/misc/phasmophobia/' + kind + '/'
        data = read_json(ROOT / ('data/phasmophobia/' + kind + '.json'))
        bodies[route] = '<h1>' + e(pages[route]['title']) + '</h1>' + render_markdown(pages[route]['body']) + '<p class="snapshot">Saved personal reference from V5. Game updates may change these details.</p>' + filters('Filter ' + kind + ' and notes', record_count(data)) + records(data)
    guide = '/personal/misc/phasmophobia/'
    bodies[guide] = '<h1>Phasmophobia field notes</h1>' + render_markdown(pages[guide]['body']) + topic_list([(guide + k + '/', pages[guide + k + '/']) for k in ['ghosts', 'items', 'maps', 'general-info', 'cursed-possessions']])
    general = read_json(ROOT / 'data/phasmophobia/general.json')
    bodies[guide + 'general-info/'] = '<h1>General investigation notes</h1>' + render_markdown(pages[guide + 'general-info/']['body']) + '<p class="snapshot">Saved V5 reference; not checked against the current game version.</p>' + records(general['sections'])
    add('/offline.html', 'You are offline', 'Saved pages remain available offline.', '<h1>You’re offline.</h1><p>Pages you have already visited may be available. Reconnect to load an unsaved page.</p>' + link('/', 'Try the saved home page', 'button'))
    add('/search/', 'Search the notebook', 'Search published pages and authored notes.', '<h1>Search the notebook</h1><form class="search-form" id="search-form" role="search"><label class="sr-only" for="query">Search published pages</label><input id="query" name="q" type="search" placeholder="Try C#, strings or Steam"><button type="submit">Search</button><button type="reset">Clear</button></form><p id="search-status" role="status">Enter a word or topic to search.</p><button id="search-retry" hidden>Retry loading search</button><ul class="search-results" id="search-results"></ul><noscript><p>Interactive search needs JavaScript. You can browse every page in the <a href="/sitemap/">site directory</a>.</p></noscript>')
    add('/404.html', 'Page not found', 'Find your way back to the notebook.', '<h1>This page isn’t here.</h1><p>The address may have changed. The directory and search can help you find the original entry.</p><div class="actions">' + link('/', 'Back to home', 'button') + link('/search/', 'Search the notebook') + link('/sitemap/', 'Browse all pages') + '</div>')
    add('/music/', 'Music player', 'Optional local music player.', '<h1>Music player</h1><p>Keep this tab open while browsing the site in another tab. Playback starts only when you choose Play.</p><audio controls preload="none" src="/assets/audio/veritas.mp3">Your browser does not support the audio player.</audio><p class="meta">Original site audio: Veritas.</p>' + link('/start-here/', 'Back to the site guide'))
    bodies['/sitemap/'] = '<h1>Site directory</h1>' + topic_list([(r, p) for r, p in pages.items() if r not in ['/sitemap/', '/404.html'] and not p['meta'].get('noindex')])
    for route, page in pages.items():
        if route in bodies:
            continue
        body = render_markdown(page['body'])
        if page['meta'].get('entryType') == 'post':
            owner = '/learning/' + route.split('/')[2] + '/' if route.startswith('/learning/') else '/personal/misc/writing/' if route.startswith('/personal/') else '/blog/technical/'
            siblings = [(r, p) for r, p in notes if r.startswith(owner)] if route.startswith('/learning/') else journal if route.startswith('/personal/') else other_posts
            bodies[route] = '<div class="article-frame"><header class="post-header"><p class="meta">' + link(owner, 'Back to notebook' if route.startswith('/learning/') else 'Back to writing') + '</p><h1>' + e(page['title']) + '</h1></header><aside class="author-gutter"><span class="monogram" aria-hidden="true">K</span><b>Kaz</b><p>Author</p><p>' + e(page['meta'].get('date', '')) + '</p>' + link('/about/', 'Author profile') + '</aside><article class="article">' + article_outline(body) + body + '</article>' + post_navigation(route, owner, siblings) + '</div>'
        else:
            note = ''
            if route == '/setup/':
                stamp = str(page['meta'].get('lastmod') or page['meta'].get('date') or 'not recorded')
                note = '<p class="snapshot">Hardware notes last recorded ' + e(stamp) + '. This is an authored snapshot, not a live hardware inventory.</p>'
            bodies[route] = '<article class="article"><h1>' + e(page['title']) + '</h1>' + note + article_outline(body) + body + '</article>'
    return pages, bodies


def page_kind(route):
    if route == '/':
        return 'home'
    if route.startswith('/learning/'):
        return 'learning'
    if route == '/setup/':
        return 'hardware'
    if route.startswith('/personal/anime/'):
        return 'anime'
    if route.startswith('/personal/games/'):
        return 'games'
    if route.startswith('/personal/misc/phasmophobia/'):
        return 'field-guide'
    if route.startswith('/personal/misc/writing/'):
        return 'journal'
    if route.startswith('/personal/'):
        return 'personal'
    return 'general'


def breadcrumbs(route, title):
    if route == '/':
        return ''
    crumbs = [link('/', 'Home')]
    if route.startswith('/learning/') and route != '/learning/':
        crumbs.append(link('/learning/', 'Learning'))
        subject = route.split('/')[2]
        base = '/learning/' + subject + '/'
        if subject in TRACKS and route != base:
            crumbs.append(link(base, TRACKS[subject]))
    elif route.startswith('/personal/') and route != '/personal/':
        crumbs.append(link('/personal/', 'Personal'))
    elif route == '/setup/':
        crumbs.append(link('/personal/', 'Personal'))
    return '<nav class="breadcrumb" aria-label="Breadcrumb">' + ' / '.join(crumbs + ['<span aria-current="page">' + e(title) + '</span>']) + '</nav>'


def frame(route, page, body, origin):
    def nav():
        active = next((dest for _, dest in sorted(NAV, key=lambda item: len(item[1]), reverse=True)
                       if route == dest or (dest != '/' and route.startswith(dest))), None)
        return ''.join(f'<a href="{dest}"' + (' aria-current="page"' if dest == active else '') + f'>{label}</a>' for label, dest in NAV)
    canonical = origin.rstrip('/') + route
    robots = '<meta name="robots" content="noindex">' if page.get('meta', {}).get('noindex') or route in ('/404.html', '/offline.html') else ''
    return f'''<!doctype html>
<html lang="en" data-theme="balanced"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{e(page['title'])} | Kaz</title><meta name="description" content="{e(page['description'])}">{robots}<link rel="canonical" href="{e(canonical)}"><link rel="icon" href="/favicon.ico"><link rel="stylesheet" href="/v6/site.css"><script src="/v6/theme.js"></script><script src="/v6/site.js" defer></script><link rel="alternate" type="application/rss+xml" title="Kaz’s journal" href="/feed.xml"></head>
<body class="room-{page_kind(route)}"><a class="skip" href="#main">Skip to content</a><div class="ambient-field" aria-hidden="true"><span class="glyph-stream">◇<br>⌬<br>⌁<br>◈<br>⟐<br>◇<br>⌬<br>⌁<br>◈</span><span class="glyph-stream">⟐<br>◇<br>◈<br>⌁<br>⌬<br>⟐<br>◇<br>◈<br>⌁</span><span class="glyph-stream">⌬<br>◈<br>⟐<br>◇<br>⌁<br>⌬<br>◈<br>⟐<br>◇</span><span class="glyph-stream">⌁<br>⟐<br>◇<br>⌬<br>◈<br>⌁<br>⟐<br>◇<br>⌬</span></div><header class="masthead"><div class="shell"><div class="mastrow"><a href="/" class="brand"><b>KAZ</b><span>My corner of the internet</span></a><div class="theme-control"><label for="theme">Theme</label><select id="theme"><option value="balanced">Balanced</option><option value="forerunner">Halo / Forerunner</option><option value="resident">Resident Evil</option></select><button id="motion-toggle" type="button" aria-pressed="false" hidden>Motion effects</button></div></div><div class="navrow"><nav class="primary" aria-label="Main navigation">{nav()}</nav><details class="mobile-nav"><summary>Menu</summary><nav aria-label="Mobile navigation">{nav()}</nav></details><a class="search-link" href="/search/">Search</a></div></div><div class="signal-strip" aria-hidden="true"><span></span><span></span><span></span></div></header><div class="shell">{breadcrumbs(route, page['title'])}<main class="page" id="main" tabindex="-1">{body}</main></div><footer class="footer"><div class="shell"><div>Kaz’s site<br>Personal posts. Learning notes. Work I can point to.</div><div>{link('/sitemap/', 'Site directory')}{link('/about/', 'About')}<a href="/music/" target="_blank" rel="noopener">Music player (new tab)</a>{link('/feed.xml', 'RSS feed')}{link('https://github.com/Kazumi7884', 'GitHub')}</div></div></footer></body></html>'''


def check(output):
    errors = []
    documents = {p: BeautifulSoup(p.read_text(encoding='utf-8'), 'html.parser') for p in output.rglob('*.html')}
    checked = 0
    for path, soup in documents.items():
        for node in soup.select('[href], [src]'):
            url = node.get('href', node.get('src', ''))
            parsed = urlsplit(url)
            if parsed.scheme or parsed.netloc:
                continue
            target = output_path(output, parsed.path) if parsed.path.startswith('/') else (path if not parsed.path else path.parent / parsed.path)
            if target.is_dir():
                target /= 'index.html'
            checked += 1
            if not target.exists():
                errors.append(f'{path.relative_to(output)}: missing {url}')
            elif parsed.fragment and target in documents and not documents[target].find(id=unquote(parsed.fragment)):
                errors.append(f'{path.relative_to(output)}: missing anchor {url}')
        if soup.select('[style],script:not([src])'):
            errors.append(f'{path}: inline CSS/JS')
        for image in soup.select('img[srcset]'):
            for item in image['srcset'].split(','):
                url = item.strip().rsplit(' ', 1)[0]
                checked += 1
                if not (output / url.lstrip('/')).is_file():
                    errors.append(f'{path.relative_to(output)}: missing responsive image {url}')
    if errors:
        raise ValueError('\n'.join(errors))
    return {'html_documents': len(documents), 'internal_references_checked': checked}


def build(output=ROOT / 'build', origin=None):
    origin = origin or read_json(ROOT / 'site.json')['url']
    if urlsplit(origin).scheme not in ('https', 'http') or not urlsplit(origin).netloc:
        raise ValueError('Origin must be an absolute HTTP(S) URL')
    pages, bodies = make_site()
    output = Path(output).resolve()
    if output in (ROOT.resolve(), HERE.resolve()) or not output.is_relative_to(ROOT.resolve()):
        raise ValueError('Output must be a build directory inside the repository')
    output.parent.mkdir(parents=True, exist_ok=True)
    validate_public_assets(ROOT / 'static/assets/images')
    validate_public_assets(ROOT / 'static/assets/audio/veritas.mp3')
    validate_public_assets(ROOT / 'static/favicon.ico')
    with tempfile.TemporaryDirectory(prefix='.v6-build-', dir=output.parent) as temp:
        staging = Path(temp)
        shutil.copytree(ROOT / 'static/assets/images', staging / 'assets/images')
        prepare_images(staging)
        (staging / 'assets/audio').mkdir()
        shutil.copy2(ROOT / 'static/assets/audio/veritas.mp3', staging / 'assets/audio/veritas.mp3')
        shutil.copy2(ROOT / 'static/favicon.ico', staging / 'favicon.ico')
        (staging / 'v6').mkdir()
        # Keep authoring concerns separate, with one external runtime stylesheet.
        stylesheet = '\n'.join((HERE / name).read_text(encoding='utf-8') for name in STYLE_SOURCES)
        (staging / 'v6/site.css').write_text(stylesheet, encoding='utf-8')
        for name in ['site.js', 'theme.js']:
            shutil.copy2(HERE / name, staging / 'v6' / name)
        index = []
        aliases = read_json(ROOT / 'data/legacy-routes.json')
        aliases['/search.html'] = '/search/'
        aliases.setdefault('/projects/', '/work/projects/')
        for route, page in pages.items():
            path = output_path(staging, route)
            path.parent.mkdir(parents=True, exist_ok=True)
            html = responsive_images(frame(route, page, bodies[route], origin), staging, route)
            path.write_text(html, encoding='utf-8')
            if route not in ('/404.html', '/offline.html', '/search/', '/sitemap/') and not page['meta'].get('noindex') and page['meta'].get('searchable', True):
                text = BeautifulSoup(html, 'html.parser').find('main').get_text(' ', strip=True)
                index.append({'title': page['title'], 'url': route, 'summary': page['description'], 'text': text, 'tags': page['meta'].get('tags') or []})
            for alias in page['meta'].get('aliases') or []:
                if alias != route and alias not in pages:
                    aliases[alias] = route
        redirects = []
        for alias, target in aliases.items():
            if target not in pages:
                raise ValueError('Alias target missing: ' + target)
            if alias in pages or output_path(staging, alias).exists():
                continue
            path = output_path(staging, alias)
            path.parent.mkdir(parents=True, exist_ok=True)
            page = {'title': 'Page moved', 'description': 'This entry has a new address.'}
            path.write_text(frame(target, page, '<h1>This entry has moved.</h1>' + link(target, 'Read the entry at its current address', 'button'), origin), encoding='utf-8')
            redirects.append(f'{alias} {target} 301')
        (staging / '_redirects').write_text('\n'.join(redirects), encoding='utf-8')
        base_htaccess = (ROOT / 'static' / '.htaccess').read_text(encoding='utf-8').rstrip()
        generated_redirects = '\n'.join('Redirect 301 ' + row.rsplit(' ', 1)[0] for row in redirects)
        (staging / '.htaccess').write_text(base_htaccess + ('\n' + generated_redirects if generated_redirects else '') + '\n', encoding='utf-8')
        (staging / 'search-index.json').write_text(json.dumps(index, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        rss = ET.Element('rss', version='2.0'); channel = ET.SubElement(rss, 'channel')
        for key, value in [('title', 'Kaz’s journal'), ('link', origin), ('description', 'Authored learning and personal notes')]:
            ET.SubElement(channel, key).text = value
        for route, page in pages.items():
            if page['meta'].get('entryType') == 'post':
                item = ET.SubElement(channel, 'item')
                for key, value in [('title', page['title']), ('link', origin.rstrip('/') + route), ('guid', origin.rstrip('/') + route), ('description', page['description'])]:
                    ET.SubElement(item, key).text = value
        ET.ElementTree(rss).write(staging / 'feed.xml', encoding='utf-8', xml_declaration=True)
        sitemap = ET.Element('urlset', xmlns='http://www.sitemaps.org/schemas/sitemap/0.9')
        for route in pages:
            if route not in ('/404.html', '/offline.html') and not pages[route]['meta'].get('noindex'):
                ET.SubElement(ET.SubElement(sitemap, 'url'), 'loc').text = origin.rstrip('/') + route
        ET.ElementTree(sitemap).write(staging / 'sitemap.xml', encoding='utf-8', xml_declaration=True)
        (staging / 'robots.txt').write_text('User-agent: *\nAllow: /\nSitemap: ' + origin.rstrip('/') + '/sitemap.xml\n', encoding='utf-8')
        digest_input = hashlib.sha256()
        for asset in sorted(staging.rglob('*')):
            if asset.is_file():
                digest_input.update(asset.relative_to(staging).as_posix().encode())
                digest_input.update(asset.read_bytes())
        digest_input.update((HERE / 'worker.js').read_bytes())
        digest = digest_input.hexdigest()[:16]
        public_paths = []
        for asset in sorted(staging.rglob('*')):
            if asset.is_file() and not asset.name.startswith('.') and asset.name != '_redirects' and asset.suffix != '.mp3':
                route = '/' + asset.relative_to(staging).as_posix()
                public_paths.append(route)
                if route.endswith('/index.html'):
                    public_paths.append(route[:-len('index.html')])
        worker = (HERE / 'worker.js').read_text(encoding='utf-8').replace('__BUILD__', digest).replace('__PUBLIC_PATHS__', json.dumps(public_paths))
        (staging / 'sw.js').write_text(worker, encoding='utf-8')
        report = check(staging)
        if output.exists() and not (output / 'build-info.json').is_file():
            raise ValueError('Refusing to replace an unmarked directory')
        if output.exists():
            shutil.rmtree(output)
        shutil.copytree(staging, output)
    report['canonical_pages'] = len(pages)
    report['canonical_routes'] = sorted(pages)
    report['css_js_bytes'] = (output / 'v6/site.css').stat().st_size + sum((output / 'v6' / n).stat().st_size for n in ('site.js', 'theme.js'))
    (output / 'build-info.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, default=ROOT / 'build')
    parser.add_argument('--origin')
    args = parser.parse_args()
    print(json.dumps(build(args.output, args.origin), indent=2))

