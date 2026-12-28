#!/usr/bin/env python3
"""Copy the files the site serves into one folder (run by deploy.yml).

    build-site.py <out-dir> [root]

FILES is the whole list: the pages, and what they load or link. A new page,
script, style or picture folder is published only once it is added here. The
result is then read back: every local address in a page's src/href must be
among the copied files, else the build fails. Addresses put together in
JavaScript (the animals, the stickers, the mock's clip, a set's printable)
cannot be seen that way, so their folders are listed whole.
Python standard library only.
"""
import pathlib
import re
import shutil
import sys
import urllib.parse

FILES = [
    # the trainer: H's page, L's page
    "index.html",
    "l/uzduotys/index.html",
    "l/uzduotys/learner.js",
    "styles.css",
    "config.js",  # written by the workflow
    "svg.js",
    "links.js",
    "games.js",
    "test-mode.js",
    "app.js",
    # the shared look, a copy (tests/look.test.js): its styles, scripts, pictures
    # and the pictures' licence
    "look/*.css",
    "look/*.js",
    "look/animals/*.svg",
    "look/animals/LICENSE.txt",
    # the old timetable addresses: they only lead to the plan page
    "h/index.html",
    "l/index.html",
    "to-plan.js",
    # the plan page (it also loads config.js and svg.js)
    "planas/index.html",
    "planas/plan.css",
    "planas/plan-core.js",
    "planas/plan.js",
    "planas/mock-media.mp4",
    # pictures of the plan page, chosen by name in its script
    "planas/stickers/*.png",
    # worksheets that sets link to (data.url of a `printable` item)
    "printables/*.html",
]

SCRIPT_BODY = re.compile(r"(<script\b[^>]*>).*?</script>", re.I | re.S)
ADDRESS = re.compile(r"<[a-z][^>]*?\s(?:src|href)=([\"'])(.*?)\1", re.I | re.S)
EXTERNAL = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|//)", re.I)


def copy_site(root: pathlib.Path, out: pathlib.Path):
    """Copies FILES; returns (copied relative paths, problems)."""
    copied, problems = [], []
    for pattern in FILES:
        found = sorted(p for p in root.glob(pattern) if p.is_file())
        if not found:
            problems.append(f"{pattern}: no such file")
        for p in found:
            rel = p.relative_to(root)
            (out / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, out / rel)
            copied.append(rel.as_posix())
    return copied, problems


def local_addresses(html: str):
    """Every src/href in the markup that points into this site."""
    for m in ADDRESS.finditer(SCRIPT_BODY.sub(r"\1</script>", html)):
        url = m.group(2).strip()
        if url and not url.startswith("#") and not EXTERNAL.match(url):
            yield url


def missing_addresses(out: pathlib.Path):
    problems = []
    top = out.resolve()
    for page in sorted(out.rglob("*.html")):
        for url in local_addresses(page.read_text(encoding="utf-8")):
            path = urllib.parse.unquote(urllib.parse.urlsplit(url).path)
            target = (page.parent / path).resolve() if path else page.resolve()
            if target.is_dir():
                target = target / "index.html"
            if not target.is_relative_to(top) or not target.is_file():
                problems.append(f"{page.relative_to(out).as_posix()}: {url} is not published")
    return problems


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    if not 1 <= len(args) <= 2:
        sys.exit("usage: build-site.py <out-dir> [root]")
    out = pathlib.Path(args[0])
    root = pathlib.Path(args[1] if len(args) > 1 else ".")
    if out.exists() and any(out.iterdir()):
        sys.exit(f"build-site: {out} is not empty")
    copied, problems = copy_site(root, out)
    problems += missing_addresses(out)
    if problems:
        print("build-site FAILED:\n  " + "\n  ".join(problems))
        return 1
    print("\n".join(copied))
    print(f"build-site: {len(copied)} file(s) in {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
